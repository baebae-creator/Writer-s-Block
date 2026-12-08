// 글맛 평가 생성기 (Supabase Edge Function, Deno)
//
// 고정 재료(eval_cases)로 같은 장을 버전별로 써서 eval_outputs에 남긴다. 사람은 블라인드 비교 페이지에서 고른다.
// - 앱에서는 부르지 않는다. DB(pg_net)에서 eval_secret의 토큰을 실어 부른다(verify_jwt 끔, 토큰으로 막음).
// - 버전(variant)
//     plain : 글맛 규칙(CRAFT) 없이 — 규칙을 넣기 전과 같은 지시
//     craft : 지금 서비스와 같은 지시(글맛 규칙 포함)
//   인터뷰 재료(kind=talk)는 두 버전 모두 '인터뷰로 엮기' 규칙(WEAVE_CHAPTER)을 붙인다.
// - 요청: { run: 'r1', variants: ['plain','craft'], case_ids?: ['c01',...] } → 바로 202를 돌려주고 뒤에서 쓴다.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  aiChapterSystem, aiChapterUser, cleanChapter, CRAFT, WEAVE_CHAPTER,
} from '../ai/oneShot.ts';

const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY');
const MODEL = Deno.env.get('AI_GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';
const SAFETY = ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT']
  .map((c) => ({ category: `HARM_CATEGORY_${c}`, threshold: 'BLOCK_ONLY_HIGH' }));

type Case = { id: string; genre: string; kind: string; title: string; material: string };

async function gemini(system: string, user: string): Promise<string> {
  if (!GEMINI_KEY) throw new Error('GEMINI_API_KEY 없음');
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          safetySettings: SAFETY,
          generationConfig: { maxOutputTokens: 2000, temperature: 0.9 },
        }),
      },
    );
    if (res.ok) {
      const data = await res.json();
      const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('').trim();
      if (text) return text;
    } else if (![429, 500, 502, 503, 504].includes(res.status)) {
      throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    await new Promise((r) => setTimeout(r, 6000 + attempt * 8000));
  }
  throw new Error('gemini: 빈 응답');
}

function prompts(c: Case, variant: string) {
  let system = aiChapterSystem(c.genre);
  if (variant === 'plain') system = system.replace(`\n\n${CRAFT}`, '');
  const user = [
    aiChapterUser({
      text: c.material, genre: c.genre, title: c.title, subtitle: '', logline: '',
      items: [{ no: 1, title: c.title, summary: '' }], no: 1,
    }),
    c.kind === 'talk' ? WEAVE_CHAPTER : '',
  ].filter(Boolean).join('\n\n');
  return { system, user };
}

async function runAll(run: string, variants: string[], ids: string[] | null) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let q = db.from('eval_cases').select('*').order('id');
  if (ids?.length) q = q.in('id', ids);
  const { data: cases, error } = await q;
  if (error) throw error;
  // 이미 쓴 칸은 건너뛴다(무료 등급 속도 제한으로 빠진 칸만 다시 채울 수 있게).
  const { data: done } = await db.from('eval_outputs').select('case_id,variant').eq('run', run).not('output', 'is', null);
  const have = new Set((done ?? []).map((d: { case_id: string; variant: string }) => `${d.case_id}:${d.variant}`));
  const jobs = (cases as Case[]).flatMap((c) => variants.map((v) => ({ c, v }))).filter((j) => !have.has(`${j.c.id}:${j.v}`));
  let cursor = 0;
  const worker = async () => {
    while (cursor < jobs.length) {
      const { c, v } = jobs[cursor++];
      const { system, user } = prompts(c, v);
      let output: string | null = null;
      let err: string | null = null;
      try {
        output = cleanChapter(await gemini(system, user), c.genre);
      } catch (e) {
        err = String(e).slice(0, 300);
      }
      await new Promise((r) => setTimeout(r, 4000));
      await db.from('eval_outputs').upsert(
        { run, variant: v, case_id: c.id, output, model: MODEL, error: err },
        { onConflict: 'run,variant,case_id' },
      );
    }
  };
  // 무료 등급은 분당 호출 수가 적다: 하나씩, 사이사이 쉬며 쓴다.
  await worker();
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: secret } = await db.from('eval_secret').select('token').eq('id', 1).maybeSingle();
  if (!secret?.token || req.headers.get('x-eval-token') !== secret.token) {
    return new Response('forbidden', { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const run = String(body.run ?? '').trim();
  const variants = Array.isArray(body.variants) ? body.variants.map(String).filter((v: string) => ['plain', 'craft'].includes(v)) : [];
  if (!run || !variants.length) return new Response('run and variants required', { status: 400 });
  const ids = Array.isArray(body.case_ids) ? body.case_ids.map(String) : null;
  // 오래 걸리므로 응답은 바로 하고 뒤에서 쓴다.
  // @ts-ignore EdgeRuntime는 Supabase 런타임 전역
  EdgeRuntime.waitUntil(runAll(run, variants, ids).catch((e) => console.error('eval run failed', e)));
  return new Response(JSON.stringify({ started: true, run, variants, cases: ids ?? 'all' }), {
    status: 202, headers: { 'content-type': 'application/json' },
  });
});
