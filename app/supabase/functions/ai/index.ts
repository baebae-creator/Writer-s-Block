// 경험서재 AI 라우터 (Supabase Edge Function, Deno)
//
// 하는 일
// 1) 로그인한 사용자 권한으로 책·인터뷰·문체 설정을 읽는다(RLS 그대로 적용).
// 2) 작업 종류(mode)에 맞는 모델로 보낸다: 가벼운 일(인터뷰 꼬리 질문)은 저렴한 모델, 글 다듬기는 상위 모델.
// 3) API 키가 없거나, 하루 한도를 넘었거나, 모델이 실패하면 규칙 기반으로 대신 답한다(서비스가 멈추지 않게).
// 4) AI가 만든 결과는 모두 ai_generations에 기록한다.
//
// 비밀값(Supabase 대시보드 → Edge Functions → Secrets)
//   ANTHROPIC_API_KEY     있으면 Claude로 쓴다(가장 좋은 문장)
//   GEMINI_API_KEY        Anthropic 키가 없을 때 Gemini로 쓴다(무료 등급으로 충분)
//   AI_CHEAP_MODEL        기본 claude-haiku-5-5  (인터뷰 꼬리 질문, 소재 카드 뽑기)
//   AI_PREMIUM_MODEL      기본 claude-sonnet-5-5 (코치·이어쓰기·다듬기·한 방 생성)
//   AI_GEMINI_MODEL       기본 gemini-3.5-flash-lite (Gemini로 쓸 때)
//   AI_GEMINI_PRO_MODEL   기본 gemini-pro-latest (글맛이 중요한 본문·문단 도구. 한도는 app_settings가 정한다)
//   AI_DAILY_LIMIT        사용자당 하루 AI 호출 수, 기본 60 (운영은 400 — 남용 방지용)
// 입력 데이터로 학습하지 않는 API 조건의 모델만 쓴다(무료 체험 등급처럼 학습에 쓰는 모델은 쓰지 않는다).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { stagesFor, type Question } from './interviewBank.ts';
import {
  aiChapterSystem, aiChapterUser, aiContinueChapterSystem, aiContinueChapterUser,
  aiContinuePlanSystem, aiContinuePlanUser, aiPlanSystem, aiPlanUser,
  aiToneSystem, aiToneUser, aiReviseSystem, aiReviseUser, clicheHits, CRAFT,
  cleanChapter, composeDraft, outlineFromText, parsePlan, type Draft,
} from './oneShot.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Mode = 'interview' | 'material' | 'coach' | 'continue' | 'polish' | 'one_shot' | 'continue_book' | 'plan_toc' | 'write_chapter'
  | 'para_polish' | 'para_expand' | 'para_rewrite' | 'para_continue';
type BookMetaBody = { title?: string; subtitle?: string; logline?: string };
type Body = {
  mode: Mode; book_id: string; text?: string; chapter_id?: string; genre?: string;
  chapter_count?: number; style_prompt?: string;
  // 여러 번 나눠 쓸 때(20장): 이어 받을 장 번호, 한 번에 쓸 장수, 앞서 받은 설계도·책 정보
  start_chapter?: number; batch_size?: number; direction?: string; total_no?: number;
  outline?: { title: string; summary: string }[]; book_meta?: BookMetaBody;
  chapter_no?: number;
  // 문단 도구: 고칠 문단 앞에 오는 글(말투·흐름을 잇는 데만 쓴다)
  context?: string;
};
const MODES: Mode[] = ['interview', 'material', 'coach', 'continue', 'polish', 'one_shot', 'continue_book', 'plan_toc', 'write_chapter',
  'para_polish', 'para_expand', 'para_rewrite', 'para_continue'];

const CHEAP = Deno.env.get('AI_CHEAP_MODEL') ?? 'claude-haiku-5-5';
const PREMIUM = Deno.env.get('AI_PREMIUM_MODEL') ?? 'claude-sonnet-5-5';
const GEMINI_MODEL = Deno.env.get('AI_GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';
const GEMINI_PRO = Deno.env.get('AI_GEMINI_PRO_MODEL') ?? 'gemini-pro-latest';
const DAILY_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') ?? '60');
const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY');
const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY');
// 쓸 수 있는 AI가 하나라도 있으면 on. 없으면 규칙 기반으로만 동작한다.
const AI_ON = !!(ANTHROPIC_KEY || GEMINI_KEY);

const USAGE_RULES = [
  '저자 문체가 항상 1순위다. 참고 기법은 구조·리듬 제안에만 쓴다.',
  "참고 작가의 이름을 대며 '○○처럼' 쓰지 않는다. 작가 문장을 인용하거나 흉내 내지 않는다.",
  '사실·숫자·실명을 지어내지 않는다. 모르면 저자에게 묻는다.',
];

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST만 받습니다.' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: '로그인이 필요합니다.' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: userData } = await db.auth.getUser(auth.replace('Bearer ', ''));
  const user = userData.user;
  if (!user) return json({ error: '로그인이 필요합니다.' }, 401);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400);
  }
  if (!body.book_id || !MODES.includes(body.mode)) {
    return json({ error: 'mode와 book_id가 필요합니다.' }, 400);
  }

  // RLS 덕분에 본인 책만 읽힌다
  const { data: book } = await db
    .from('books')
    .select('id,genre,title,subtitle,logline,one_liner,assist_level,voice_profile,style_prompt_id,style_ref_ids,cover_style,cover_primary,cover_secondary')
    .eq('id', body.book_id)
    .maybeSingle();
  if (!book) return json({ error: '책을 찾을 수 없습니다.' }, 404);

  // 글 쓰기·이어 쓰기는 무제한 무료다. 한도는 AI 호출 수(AI_DAILY_LIMIT)로만 막는다(남용 방지).
  const style = await loadStyle(db, book);

  try {
    if (body.mode === 'interview') return json(await interview(db, user.id, book, style));
    if (body.mode === 'material') return json(await materials(db, user.id, book, style));
    if (body.mode === 'one_shot') return json(await oneShot(db, user.id, book, style, body));
    if (body.mode === 'continue_book') return json(await continueBook(db, user.id, book, style, body));
    if (body.mode === 'plan_toc') return json(await planToc(db, user.id, book, style, body));
    if (body.mode === 'write_chapter') return json(await writeOneChapter(db, user.id, book, style, body));
    if (body.mode.startsWith('para_')) return json(await paragraphHelp(db, user.id, book, style, body));
    return json(await writingHelp(db, user.id, book, style, body));
  } catch (e) {
    // 안전 필터로 막힌 경우: 원문을 그대로 붙여 넣지 않고, 왜 막혔는지 분명히 알린다.
    if (e instanceof SafetyBlockError) {
      console.error('safety blocked', e.detail ?? '');
      return json({
        error: '안전 정책에 걸려 작품을 쓰지 못했어요. 민감한 단어를 조금 순화해서 다시 시도해 주세요.',
        code: 'safety_blocked',
      });
    }
    console.error(e);
    if (body.mode === 'one_shot' && (body.start_chapter ?? 1) <= 1) {
      // 예상하지 못한 오류가 나도 첫 장은 남긴다: 적어 준 문장으로 한 장짜리 책을 엮어 돌려준다.
      try {
        const text = (body.text ?? book.one_liner ?? '').trim() || '나의 기록';
        const genre = body.genre ?? book.genre;
        const draft = composeDraft(text, genre, chapterCount(body.chapter_count));
        const first = draft.chapters[0];
        const { data: row } = await db.from('chapters').upsert({
          book_id: book.id, no: 1, title: first?.title ?? '1장', summary: first?.summary ?? '',
          content: first?.content ?? text, source: 'ai_draft',
        }, { onConflict: 'book_id,no' }).select('id').single();
        await db.from('books').update({
          title: draft.title, subtitle: draft.subtitle, logline: draft.logline, status: 'done',
          cover_style: draft.coverStyle, cover_primary: draft.primary, cover_secondary: draft.secondary,
        }).eq('id', book.id);
        return json({
          title: draft.title, subtitle: draft.subtitle, logline: draft.logline,
          chapters: [{ no: 1, title: first?.title ?? '1장', summary: first?.summary ?? '', content: first?.content ?? text }],
          outline: [], written: row ? 1 : 0, total: chapterCount(body.chapter_count), next_start: null,
          cover: { style: draft.coverStyle, primary: draft.primary, secondary: draft.secondary },
          model: 'rule-based', saved: !!row,
          notice: 'AI를 쓰지 못해 적어 주신 문장으로 책을 엮었습니다.', ai: 'off',
        });
      } catch (inner) {
        console.error(inner);
      }
    }
    return json({ error: 'AI 처리 중 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.' }, 500);
  }
});

// ---------------------------------------------------------------- 문체
type Book = {
  id: string; genre: string; title: string; one_liner: string; assist_level: string;
  subtitle: string | null; logline: string | null;
  cover_style: string | null; cover_primary: string | null; cover_secondary: string | null;
  voice_profile: { rules?: string[]; sample_sentences?: string[]; style_brief?: string } | null;
  style_prompt_id: string | null; style_ref_ids: string[];
};
type Style = { promptId: string | null; instruction: string; refIds: string[] };

async function loadStyle(db: SupabaseClient, book: Book): Promise<Style> {
  let promptRow: { id: string; prompt: string } | null = null;
  if (book.style_prompt_id) {
    const { data } = await db.from('style_prompts').select('id,prompt').eq('id', book.style_prompt_id).maybeSingle();
    promptRow = data;
  }
  if (!promptRow) {
    const { data } = await db.from('style_prompts').select('id,prompt')
      .eq('genre', book.genre).is('owner_id', null).eq('is_active', true).limit(1).maybeSingle();
    promptRow = data;
  }
  let techniques: string[] = [];
  if (book.style_ref_ids?.length) {
    const { data } = await db.from('style_refs').select('technique_tags').in('id', book.style_ref_ids);
    techniques = [...new Set((data ?? []).flatMap((r: { technique_tags: string[] }) => r.technique_tags))];
  }
  const voice = book.voice_profile?.rules ?? [];
  const instruction = [
    voice.length ? `[저자 문체 규칙]\n${voice.join('\n')}` : '',
    promptRow ? `[문체 프롬프트]\n${promptRow.prompt}` : '',
    techniques.length ? `[빌려 올 기법]\n${techniques.join(', ')}` : '',
    `[규칙]\n${USAGE_RULES.join('\n')}`,
  ].filter(Boolean).join('\n\n');
  return { promptId: promptRow?.id ?? null, instruction, refIds: book.style_ref_ids ?? [] };
}

// ------------------------------------------------------------------ 모델 호출
async function underLimit(db: SupabaseClient, userId: string): Promise<boolean> {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from('ai_generations').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).gte('created_at', since);
  return (count ?? 0) < DAILY_LIMIT;
}

// 글맛 좋은 모델(Pro)을 쓸 수 있는가. app_settings로 운영 중에 바꾼다(코드 배포 없이).
//   ai_premium_mode: 'all'(출시 전 시험: 모두) | 'subscribers'(구독자만) | 'off'
//   ai_premium_monthly_chapters(기본 30) · ai_premium_monthly_paragraphs(기본 100): 한 사람의 한 달 Pro 사용량
// 한도를 넘거나 대상이 아니면 가벼운 모델로 쓴다(글쓰기는 멈추지 않는다).
async function proAllowed(db: SupabaseClient, userId: string, kind: 'chapter' | 'paragraph', need = 1): Promise<boolean> {
  if (!GEMINI_KEY || ANTHROPIC_KEY) return false;
  const { data: rows } = await db.from('app_settings').select('key,value')
    .in('key', ['ai_premium_mode', 'ai_premium_monthly_chapters', 'ai_premium_monthly_paragraphs']);
  const get = (k: string) => (rows ?? []).find((r: { key: string }) => r.key === k)?.value;
  const mode = String(get('ai_premium_mode') ?? 'subscribers');
  if (mode === 'off') return false;
  if (mode !== 'all') {
    const { data: access } = await db.rpc('reading_access');
    if (!(access as { subscribed?: boolean } | null)?.subscribed) return false;
  }
  const cap = Number(get(kind === 'chapter' ? 'ai_premium_monthly_chapters' : 'ai_premium_monthly_paragraphs') ?? (kind === 'chapter' ? 30 : 100));
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const { count } = await db.from('ai_generations').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('model', GEMINI_PRO).gte('created_at', start.toISOString())
    .in('mode', kind === 'chapter' ? ['draft'] : ['polish', 'continue']);
  return (count ?? 0) + need <= cap;
}

async function callModel(model: string, system: string, user: string, maxTokens: number): Promise<string | null> {
  if (!ANTHROPIC_KEY) return null;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!res.ok) {
    console.error('model error', res.status, await res.text());
    return null;
  }
  const data = await res.json();
  const text = (data.content ?? []).filter((c: { type: string }) => c.type === 'text')
    .map((c: { text: string }) => c.text).join('').trim();
  return text || null;
}

// Gemini(Google AI Studio 키). Anthropic 키가 없을 때 같은 일을 한다.
// 문학·회고록은 거친 경험(폭력·성·차별)을 다루는 일이 많아 기본 안전 임계값에 걸리면 글이 통째로 막힌다.
// 그래서 네 범주를 '높은 위험만 막기(BLOCK_ONLY_HIGH)'로 낮춰 두고, 그래도 막히면 솔직하게 알린다.
const SAFETY_SETTINGS = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' },
];

/** 안전 정책으로 막혔을 때. 규칙 기반으로 얼버무리지 않고 저자에게 그대로 알린다. */
export class SafetyBlockError extends Error {
  constructor(public detail?: string) {
    super('safety_blocked');
    this.name = 'SafetyBlockError';
  }
}

async function callGemini(model: string, system: string, user: string, maxTokens: number, jsonOut: boolean, tries = 3): Promise<string | null> {
  if (!GEMINI_KEY) return null;
  // 무료 등급은 짧은 사이에 여러 번 부르면 429·503을 돌려준다. 잠깐 쉬었다 다시 부른다.
  for (let attempt = 0; attempt < tries; attempt++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          safetySettings: SAFETY_SETTINGS,
          generationConfig: {
            maxOutputTokens: maxTokens,
            temperature: 0.9,
            ...(jsonOut ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      },
    );
    if (!res.ok) {
      const body = await res.text();
      console.error('gemini error', res.status, body.slice(0, 300));
      // 'quota'(요금제 한도 없음)는 기다려도 풀리지 않는다 — 바로 포기해 대체 모델로 넘긴다.
      if (res.status === 429 && body.includes('check your plan')) return null;
      if ([429, 500, 502, 503, 504].includes(res.status) && attempt < tries - 1) {
        await new Promise((r) => setTimeout(r, 1200 + attempt * 1500));
        continue;
      }
      return null;
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p: { text?: string }) => p.text ?? '').join('').trim();
    if (!text) {
      const finish = data?.candidates?.[0]?.finishReason as string | undefined;
      const blockReason = data?.promptFeedback?.blockReason as string | undefined;
      console.error('gemini empty', JSON.stringify(finish ?? blockReason ?? {}));
      const blocked = !!blockReason || (!!finish && ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(finish));
      if (blocked) throw new SafetyBlockError(blockReason ?? finish);
      // 토큰 한도로 잘린 경우 등 — 한 번 더 시도해 본다.
      if (attempt < tries - 1) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      return null;
    }
    return text;
  }
  return null;
}

// 키가 있는 제공자를 골라 글을 받아온다. 둘 다 없거나 실패하면 null(부르는 쪽이 규칙 기반으로 대신한다).
async function callLLM(
  tier: 'cheap' | 'premium' | 'pro', system: string, user: string, maxTokens: number, jsonOut = false,
): Promise<{ text: string; model: string } | null> {
  if (ANTHROPIC_KEY) {
    const model = tier === 'cheap' ? CHEAP : PREMIUM;
    const text = await callModel(model, system, user, maxTokens);
    return text ? { text, model } : null;
  }
  if (GEMINI_KEY && tier === 'pro') {
    // Pro는 생각(thinking)에도 토큰을 쓴다. 본문이 잘리지 않게 넉넉히 주고, 실패하면 가벼운 모델로 한 번 더.
    const text = await callGemini(GEMINI_PRO, system, user, maxTokens + 6000, jsonOut, 2);
    if (text) return { text, model: GEMINI_PRO };
    console.error('pro model failed, falling back', GEMINI_PRO);
  }
  if (GEMINI_KEY) {
    const text = await callGemini(GEMINI_MODEL, system, user, maxTokens, jsonOut);
    return text ? { text, model: GEMINI_MODEL } : null;
  }
  return null;
}

async function logGeneration(db: SupabaseClient, input: {
  userId: string; book: Book; mode: string; style: Style; prompt: string;
  inputText: string | null; output: string; model: string; chapterId?: string;
}): Promise<string | null> {
  const { data, error } = await db.from('ai_generations').insert({
    user_id: input.userId, book_id: input.book.id, chapter_id: input.chapterId ?? null,
    genre: input.book.genre, mode: input.mode, style_prompt_id: input.style.promptId,
    style_ref_ids: input.style.refIds, prompt_snapshot: input.prompt,
    input_text: input.inputText, output_text: input.output, model: input.model,
  }).select('id').single();
  if (error) console.error('log error', error);
  return data?.id ?? null;
}

// ------------------------------------------------------------------ 인터뷰
// 질문 은행은 고정(무료). AI는 직전 답변에 맞춘 '꼬리 질문' 1개만 만든다(저렴한 모델).
async function interview(db: SupabaseClient, userId: string, book: Book, style: Style) {
  const { data: answers } = await db.from('interview_answers')
    .select('question_id,question,answer,created_at').eq('book_id', book.id).order('created_at');
  const done = new Set((answers ?? []).map((a) => a.question_id));
  const stages = stagesFor(book.genre);
  const total = stages.reduce((n, s) => n + s.questions.length, 0);
  const answeredBank = stages.flatMap((s) => s.questions).filter((q) => done.has(q.id)).length;

  const stage = stages.find((s) => s.questions.some((q) => !done.has(q.id)));
  const next: Question[] = stage ? stage.questions.filter((q) => !done.has(q.id)).slice(0, 3) : [];

  // 직전 답변이 충분히 길고, 아직 그 답에 대한 꼬리 질문이 없을 때만 AI를 부른다
  const last = [...(answers ?? [])].reverse().find((a) => a.answer.trim().length >= 40 && !a.question_id.startsWith('f-'));
  const followed = (answers ?? []).some((a) => last && a.question_id === `f-${last.question_id}`);
  let followUp: { id: string; text: string; generation_id: string | null; model: string } | null = null;

  if (stage && last && !followed && (await underLimit(db, userId))) {
    const system = [
      '너는 경험서재의 인터뷰어다. 저자가 자기 경험을 더 구체적으로 떠올리도록 돕는다.',
      '직전 답변을 읽고 꼬리 질문을 정확히 1개만 한국어로 쓴다. 60자 이내, 존댓말, 질문 한 문장만 출력한다.',
      '저자가 쓴 단어를 그대로 써서 묻는다. 감각(장면·소리·말투)이나 그때와 지금의 차이를 묻는다.',
      '조언·평가·요약을 하지 않는다. 답을 대신 지어내지 않는다.',
    ].join('\n');
    const prompt = `책: ${book.title}\n시작한 한 줄: ${book.one_liner}\n질문: ${last.question}\n저자의 답: ${last.answer}`;
    const result = await callLLM('cheap', system, prompt, 200);
    if (result) {
      const clean = result.text.split('\n')[0].replace(/^["'“”\s-]+|["'“”\s]+$/g, '').slice(0, 120);
      const generationId = await logGeneration(db, {
        userId, book, mode: 'interview', style, prompt: system, inputText: last.answer, output: clean, model: result.model,
      });
      followUp = { id: `f-${last.question_id}`, text: clean, generation_id: generationId, model: result.model };
    }
  }

  return {
    stage: stage ? { name: stage.stage, purpose: stage.purpose } : null,
    questions: next,
    follow_up: followUp,
    progress: { answered: answeredBank, total },
    done: !stage,
    ai: AI_ON ? 'on' : 'off',
  };
}

// ------------------------------------------------------------------ 소재 카드
// 인터뷰 답변을 카드(장면·인물·감정·통찰·말·사물·사실)로 나눈다. 저장은 저자가 검토한 뒤 앱에서 한다.
const CARD_TYPES = ['scene', 'person', 'emotion', 'insight', 'quote', 'object', 'fact'];
const STAGE_TYPE: Record<string, string> = { '1_원점': 'scene', '2_장면': 'scene', '3_감정': 'emotion', '4_의미': 'insight', '5_보편화': 'insight', '6_장르': 'insight' };
const QUESTION_TYPE: Record<string, string> = { c4: 'fact', c6: 'object', c7: 'quote' };
type Card = { type: string; title: string; content: string; tags: string[]; source: string };

function ruleCards(book: Book, answers: { question_id: string; answer: string }[]): Card[] {
  const stageOf: Record<string, string> = {};
  for (const s of stagesFor(book.genre)) for (const q of s.questions) stageOf[q.id] = s.stage;
  return answers.map((a) => {
    const type = QUESTION_TYPE[a.question_id] ?? (a.question_id.startsWith('f-') ? 'scene' : STAGE_TYPE[stageOf[a.question_id]] ?? 'insight');
    const first = a.answer.split(/[.!?\n]/)[0].trim();
    return { type, title: first.slice(0, 24), content: a.answer, tags: [], source: a.question_id };
  });
}

async function materials(db: SupabaseClient, userId: string, book: Book, style: Style) {
  const { data } = await db.from('interview_answers').select('question_id,question,answer').eq('book_id', book.id).order('created_at');
  const answers = (data ?? []).filter((a) => a.answer.trim().length > 0);
  if (!answers.length) return { cards: [], generation_id: null, model: 'rule-based', notice: '먼저 인터뷰에 답해 주세요.' };

  const fallback = { cards: ruleCards(book, answers), generation_id: null, model: 'rule-based' };
  if (!(await underLimit(db, userId))) return { ...fallback, notice: '오늘 AI 사용 한도를 다 써서 답변을 그대로 카드로 만들었습니다.' };

  const system = [
    '너는 경험서재의 편집자다. 저자의 인터뷰 답변을 책의 재료인 소재 카드로 나눈다.',
    `카드 type은 ${CARD_TYPES.join(', ')} 중 하나다. scene=구체적 장면, person=인물, emotion=감정, insight=통찰, quote=실제로 한/들은 말, object=사물·장소, fact=날짜·숫자.`,
    'content는 저자의 문장을 최대한 그대로 옮긴다. 요약할 때도 저자가 쓴 단어를 쓴다. 없는 사실을 보태지 않는다.',
    'quote는 원문 그대로. 한 답변에서 여러 장의 카드가 나올 수 있다. 카드는 최대 30장.',
    '출력은 JSON 배열만: [{"type":"scene","title":"12자 이내","content":"...","tags":["..."],"source":"질문 id"}]',
  ].join('\n');
  const input = answers.map((a) => `[${a.question_id}] ${a.question}\n${a.answer}`).join('\n\n').slice(0, 12000);
  const result = await callLLM('cheap', system, input, 3000);
  let cards: Card[] | null = null;
  if (result) {
    try {
      const parsed = JSON.parse(result.text.slice(result.text.indexOf('['), result.text.lastIndexOf(']') + 1));
      cards = (parsed as Card[]).filter((c) => CARD_TYPES.includes(c.type) && c.content?.trim())
        .slice(0, 30).map((c) => ({ type: c.type, title: String(c.title ?? '').slice(0, 30), content: String(c.content),
          tags: Array.isArray(c.tags) ? c.tags.slice(0, 5).map(String) : [], source: String(c.source ?? '') }));
    } catch {
      cards = null;
    }
  }
  if (!cards?.length) return { ...fallback, notice: AI_ON ? 'AI 응답을 읽지 못해 답변을 그대로 카드로 만들었습니다.' : undefined };
  const generationId = await logGeneration(db, {
    userId, book, mode: 'material', style, prompt: system, inputText: input, output: JSON.stringify(cards), model: result?.model ?? 'rule-based',
  });
  return { cards, generation_id: generationId, model: result?.model ?? 'rule-based' };
}

// ------------------------------------------------------------------ 집필 돕기 (코치·이어쓰기·다듬기)
async function writingHelp(db: SupabaseClient, userId: string, book: Book, style: Style, body: Body) {
  const text = (body.text ?? '').trim();
  if (!text) return { error: '저자가 쓴 글(text)이 필요합니다.' };
  const guide: Record<string, string> = {
    coach: '문장을 대신 쓰지 않는다. 저자의 글을 읽고 칭찬 1가지와 다음 장면을 떠올리게 하는 질문 2개만 준다.',
    continue: '저자 글의 마지막 다음에 올 내용을 2가지 방향으로 각각 300자 이내로 제안한다. [제안 1], [제안 2]로 표시한다.',
    polish: '맞춤법·띄어쓰기·중복만 최소로 고친다. 문장 구조·어휘·어미·순서는 바꾸지 않는다. "원문 → 수정" 목록으로만 출력한다.',
  };
  const fallback: Record<string, string> = {
    coach: '좋은 출발입니다. 이 장면에서 가장 먼저 눈에 들어온 것은 무엇이었나요? 그때 누가 무슨 말을 했나요?',
    continue: '지금은 AI 제안을 쓸 수 없습니다. 마지막 문장 다음에 "그때 들린 소리"를 한 문장 적어 보세요.',
    polish: '지금은 AI 다듬기를 쓸 수 없습니다. 소리 내어 읽으며 걸리는 곳에 표시해 보세요.',
  };
  const system = `너는 저자의 글쓰기를 돕는 편집자다. 책을 대신 쓰지 않는다.\n${guide[body.mode]}\n\n${style.instruction}`;
  const allowed = await underLimit(db, userId);
  const result = allowed ? await callLLM('premium', system, text.slice(0, 8000), 1200) : null;
  if (!result) {
    return { output: fallback[body.mode], generation_id: null, model: 'rule-based',
             notice: allowed ? 'AI를 쓸 수 없어 기본 안내를 보여 줍니다.' : '오늘 AI 사용 한도를 다 썼습니다.' };
  }
  const generationId = await logGeneration(db, {
    userId, book, mode: body.mode, style, prompt: system, inputText: text, output: result.text, model: result.model,
    chapterId: body.chapter_id,
  });
  return { output: result.text, generation_id: generationId, model: result.model };
}
// ------------------------------------------------------------------ 한 방에 책 한 권 · 이어 쓰기
//
// 입력(새 작품):  { mode:'one_shot', book_id, text, genre, chapter_count, start_chapter?, batch_size?, outline?, book_meta? }
// 입력(이어 쓰기): { mode:'continue_book', book_id, genre?, chapter_count(더할 장수), start_chapter?, batch_size?, direction?, outline? }
//
// 장수는 사용자가 고른 1·2·4·5·20장을 그대로 지킨다.
// 20장을 한 번에 부르면 함수 제한 시간(장마다 모델을 부르므로 60~150초)에 걸리므로,
// 앱이 4장씩 나눠 여러 번 부른다. 이미 저장한 장은 지우지 않으므로 중간에 실패해도 쓴 만큼은 남고,
// 다음 요청(start_chapter)이 빠진 장부터 이어 받는다.
// 이어 쓰기는 이미 저장된 작품의 문체 지문(aiToneSystem)과 마지막 장 본문을 장마다 넣어 말투·시점을 고정한다.

type SaveResult = { saved: boolean; notice?: string };
type OutlineItem = { title: string; summary: string };
type BookMeta = { title: string; subtitle: string; logline: string; coverStyle: string; primary: string; secondary: string };
type Prepared = { no: number; title: string; summary: string; content: string; model: string };

// 사용자가 고른 분량(1·2·4·5·20장). 그 밖의 값은 4장으로 본다.
const chapterCount = (value?: number) => {
  const n = Math.round(Number(value ?? 4));
  if (!Number.isFinite(n)) return 4;
  return Math.max(1, Math.min(20, n));
};

// 한 요청에서 쓰는 장수. 모델 호출 수와 함수 시간 안에 들어오게 5장을 넘기지 않는다.
const batchSize = (value?: number) => {
  const n = Math.round(Number(value ?? 4));
  if (!Number.isFinite(n)) return 4;
  return Math.max(1, Math.min(5, n));
};

const unitOf = (genre: string) => (genre === 'lyrics' ? '파트' : genre === 'poetry' ? '편' : '장');

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};

const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

// 가사는 '행 수'로 분량을 본다(짧은 행이 정상).
const lineCount = (content: string) => content.split('\n').map((l) => l.trim()).filter(Boolean).length;

// 동시 호출 수를 제한한다(무료 등급 모델은 한꺼번에 여러 번 부르면 429가 난다).
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

type ChapterRow = { id: string; no: number; title: string; summary: string; content: string };

async function chaptersOf(db: SupabaseClient, bookId: string): Promise<ChapterRow[]> {
  const { data } = await db.from('chapters').select('id,no,title,summary,content').eq('book_id', bookId).order('no');
  return (data ?? []) as ChapterRow[];
}

// 앱이 다시 보낸 설계도(JSON). 두 번째 묶음부터는 설계도를 새로 짜지 않고 이걸 그대로 쓴다.
function outlineFromBody(raw: unknown): OutlineItem[] | null {
  if (!Array.isArray(raw)) return null;
  const out: OutlineItem[] = [];
  for (const row of raw) {
    const r = row as { title?: unknown; summary?: unknown };
    const title = String(r?.title ?? '').trim().slice(0, 40);
    if (!title) continue;
    out.push({ title, summary: String(r?.summary ?? '').trim().slice(0, 100) });
  }
  return out.length ? out : null;
}

// 설계도가 모자란 장은 규칙 기반 장 이름으로 채워 장수를 정확히 지킨다.
function padOutline(outline: OutlineItem[], count: number, fallback: ChapterRow[] | { title: string; summary: string }[]): OutlineItem[] {
  return Array.from({ length: count }, (_, i) => outline[i] ?? {
    title: (fallback[i] as { title?: string })?.title ?? `${i + 1}장`,
    summary: (fallback[i] as { summary?: string })?.summary ?? '',
  });
}

// 새 작품의 설계도(제목·부제·한 줄 소개·장 제목). 실패하면 null.
async function planNew(genre: string, count: number, text: string, stylePrompt: string, feedback = '') {
  const unit = unitOf(genre);
  // 장이 많으면 JSON이 길어져 중간에 잘리곤 했다(잘리면 읽지 못해 규칙 기반 목차로 떨어졌다). 넉넉히 준다.
  const maxTokens = Math.min(8000, 1200 + count * 160);
  for (let attempt = 0; attempt < 2; attempt++) {
    const user = [
      aiPlanUser(text, genre, stylePrompt),
      feedback.trim() ? `저자의 요청(이번에는 이 점을 반드시 반영한다): ${feedback.trim()}` : '',
    ].filter(Boolean).join('\n\n');
    const r = await callLLM(
      'cheap',
      `너는 경험서재의 기획 편집자다.\n${aiPlanSystem(count, genre)}`,
      user,
      maxTokens,
      true,
    );
    if (!r) continue;
    const plan = parsePlan(r.text, count, unit);
    if (plan?.chapters?.length) return { plan, model: r.model };
    console.error('plan parse failed', count, r.text.length, r.text.slice(-120));
  }
  return null;
}

// 이어 붙일 장들의 제목·한 줄 요약. 실패하면 마지막 장의 문장에서 제목만 빌려 온다(새 사건을 지어내지 않는다).
async function planContinuation(
  genre: string, count: number,
  input: { genre: string; title: string; logline: string; tone: string; tail: string; existingTitles: string[]; direction: string },
): Promise<OutlineItem[]> {
  const unit = unitOf(genre);
  const maxTokens = Math.min(4000, 700 + count * 90);
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await callLLM('cheap', aiContinuePlanSystem(count, genre), aiContinuePlanUser(input), maxTokens, true);
    if (!r) continue;
    const plan = parsePlan(r.text, count, unit);
    if (plan?.chapters?.length) return plan.chapters;
  }
  return outlineFromText(input.tail, count, unit);
}

// 이어 쓸 장의 문체 지문. 실패하면 빈 문자열(그래도 마지막 장 본문을 프롬프트에 넣어 이어 쓴다).
async function toneOf(genre: string, title: string, body: string): Promise<{ tone: string; model: string }> {
  const r = await callLLM('cheap', aiToneSystem, aiToneUser({ genre, title, body }), 500);
  return { tone: r ? r.text.trim().slice(0, 700) : '', model: r?.model ?? 'rule-based' };
}

// 장 본문을 쓴다. 2장씩 동시에 부르고, 짧으면 한 번 더 부른다.
async function writeChapters(
  db: SupabaseClient, userId: string, book: Book, style: Style,
  args: {
    genre: string;
    mode: 'new' | 'continue';
    items: { no: number; title: string; summary: string }[];
    meta: BookMeta;
    sourceText: string;
    stylePrompt: string;
    tone: string;
    tail: string;
    existingTitles: string[];
    direction?: string;
    allowTemplateFill: boolean;
    pro?: boolean;
  },
): Promise<{ prepared: Prepared[]; model: string; notice?: string }> {
  const { genre } = args;
  const isLyrics = genre === 'lyrics';
  const isPoetry = genre === 'poetry';
  const minChars = isLyrics ? 2 : 300; // 이보다 짧으면 한 번 더 쓴다
  const enough = (content: string) =>
    isLyrics ? lineCount(content) >= 4 : isPoetry ? lineCount(content) >= 5 : content.replace(/\s/g, '').length >= minChars;
  const usable = (content: string) =>
    content.trim().length >= (isLyrics || isPoetry ? 10 : 40);

  const system = args.mode === 'new' ? aiChapterSystem(genre) : aiContinueChapterSystem(genre);
  const maxTokens = isLyrics ? 1200 : isPoetry ? 1400 : 2000;
  const hint = isLyrics
    ? '지금 쓴 가사는 행이 너무 적다. 이 파트를 6~8행으로 다시 쓴다. 행 끝 라임을 맞추고, 후렴이면 훅을 반복한다.'
    : isPoetry
      ? '지금 쓴 시는 행이 너무 적다. 이 시를 8~12행으로 다시 쓴다. 연을 2~3개로 나누고 여백을 살리며, 행 끝 소리를 살려 운율을 만든다.'
      : '지금 쓴 글은 너무 짧다. 문단을 네 개로 늘려 550~700자로 다시 쓴다. 마지막 문단까지 반드시 쓴다.';
  const promptFor = (no: number, extra = '') => {
    const base = args.mode === 'new'
      ? aiChapterUser({
          text: args.sourceText, genre, title: args.meta.title, subtitle: args.meta.subtitle, logline: args.meta.logline,
          items: args.items, no, style: args.stylePrompt,
        })
      : aiContinueChapterUser({
          genre, title: args.meta.title, subtitle: args.meta.subtitle, logline: args.meta.logline,
          tone: args.tone, tail: args.tail, existingTitles: args.existingTitles,
          items: args.items, no, direction: args.direction, style: args.stylePrompt,
        });
    return extra ? `${base}\n\n${extra}` : base;
  };

  const tier = args.pro ? 'pro' : 'premium';
  const first = await mapLimit(args.items, 2, async (item) => {
    const r = await callLLM(tier, system, promptFor(item.no), maxTokens);
    return r ? { no: item.no, content: cleanChapter(r.text, genre), model: r.model } : null;
  });
  const second = await mapLimit(first, 2, async (r, i) => {
    const item = args.items[i];
    if (r && enough(r.content)) return r;
    // 무료 등급은 연속 호출에 429를 낸다. 잠깐 쉬었다가 한 번 더 부른다.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const r2 = await callLLM(tier, system, promptFor(item.no, hint), maxTokens);
    const again = r2 ? { no: item.no, content: cleanChapter(r2.text, genre), model: r2.model } : null;
    const best = [r, again].filter(Boolean) as { no: number; content: string; model: string }[];
    if (!best.length) return null;
    return best.sort((a, b) => b.content.length - a.content.length)[0];
  });

  // 퇴고: 가벼운 모델이 쓴 글에 상투 표현이 두 번 이상 보이면 한 번 더 다듬는다(사실은 더하지 않는다).
  // 저자가 직접 쓴 낱말은 상투로 치지 않는다. Pro는 속으로 퇴고하므로 건너뛴다.
  if (!isLyrics) {
    const own = clicheHits(args.sourceText);
    await mapLimit(second, 2, async (r, i) => {
      if (!r || r.model === GEMINI_PRO || clicheHits(r.content) - own < 2) return;
      const v = await callLLM('premium', aiReviseSystem(genre), aiReviseUser({ genre, source: args.sourceText || args.tail, draft: r.content }), maxTokens);
      if (!v) return;
      const revised = cleanChapter(v.text, genre);
      if (usable(revised) && revised.length >= r.content.length * 0.7) second[i] = { ...r, content: revised };
    });
  }

  // AI가 비운 칸: 키 없는 규칙 기반으로 장수를 채울 수 있으면 채운다(짧은 책에서만).
  let template: Draft['chapters'] | null = null;
  const prepared: Prepared[] = [];
  let failed = 0;
  for (let i = 0; i < args.items.length; i++) {
    const item = args.items[i];
    const r = second[i];
    if (r && usable(r.content)) {
      prepared.push({ no: item.no, title: item.title, summary: item.summary, content: r.content, model: r.model });
      continue;
    }
    if (args.allowTemplateFill) {
      if (!template) template = composeDraft(args.sourceText || args.meta.logline, genre, item.no).chapters;
      const t = template[item.no - 1] ?? template[0];
      if (t) {
        prepared.push({ no: item.no, title: item.title || t.title, summary: item.summary, content: t.content, model: 'rule-based' });
        continue;
      }
    }
    failed++;
  }
  const model = prepared.find((p) => p.model !== 'rule-based')?.model ?? 'rule-based';
  const notice = failed && !args.allowTemplateFill
    ? '일부 장은 AI가 쓰지 못했어요. 잠시 후 이어 쓰기로 마저 쓸 수 있어요.'
    : undefined;
  return { prepared, model, notice };
}

// 장을 저장한다. 앞서 쓴 장은 지우지 않고, 이번에 쓴 번호만 넣는다(다시 부르면 그 번호만 덮어쓴다).
async function saveChapters(
  db: SupabaseClient, userId: string, book: Book, style: Style,
  prepared: Prepared[],
  opts: { meta: BookMeta; text: string; styleBrief: string; genre: string; first: boolean; finalize: boolean },
): Promise<SaveResult> {
  if (opts.first) {
    const { error: bookError } = await db.from('books').update({
      title: opts.meta.title,
      subtitle: opts.meta.subtitle,
      logline: opts.meta.logline,
      assist_level: 'draft',
      cover_style: opts.meta.coverStyle,
      cover_primary: opts.meta.primary,
      cover_secondary: opts.meta.secondary,
      status: opts.finalize ? 'done' : 'writing',
      voice_profile: { ...(book.voice_profile ?? {}), style_brief: opts.styleBrief },
    }).eq('id', book.id);
    if (bookError) {
      console.error('one_shot book', bookError);
      return { saved: false, notice: '책 정보를 저장하지 못했습니다.' };
    }
  } else if (opts.finalize) {
    await db.from('books').update({ status: 'done' }).eq('id', book.id);
  }

  let wrote = 0;
  for (const c of prepared) {
    // 내용을 비운 채 먼저 넣어 장 id를 얻고, AI 기록을 남긴 뒤 본문을 채운다.
    // 그래야 서버(0017·0018 트리거)가 '이 장은 AI가 썼다'를 알고 저자 문장 비율을 0으로 계산한다.
    const { data: row, error: insertError } = await db.from('chapters').upsert({
      book_id: book.id, no: c.no, title: c.title, summary: c.summary, content: '', source: 'ai_draft',
    }, { onConflict: 'book_id,no' }).select('id').single();
    if (insertError || !row) {
      console.error('chapter upsert', insertError);
      continue;
    }
    await logGeneration(db, {
      userId, book, mode: 'draft', style, prompt: aiChapterSystem(opts.genre),
      inputText: opts.text, output: c.content, model: c.model, chapterId: row.id,
    });
    const { error: contentError } = await db.from('chapters').update({ content: c.content }).eq('id', row.id);
    if (contentError) {
      console.error('chapter content', contentError);
      continue;
    }
    wrote++;
  }
  if (!prepared.length) return { saved: false, notice: '장을 쓰지 못했습니다.' };
  if (wrote !== prepared.length) return { saved: wrote > 0, notice: '일부 장을 저장하지 못했습니다.' };
  return { saved: true };
}

const coverOf = (meta: BookMeta) => ({ style: meta.coverStyle, primary: meta.primary, secondary: meta.secondary });

// 저장된 뒤의 실제 상태로 응답을 만든다(몇 장까지 썼는지, 다음에 쓸 번호가 무엇인지).
async function batchPayload(
  db: SupabaseClient, bookId: string,
  base: {
    meta: BookMeta; outline: OutlineItem[]; chapters: Prepared[]; startNo: number; total: number;
    model: string; saved: boolean; notice?: string; aiUsed: boolean;
  },
) {
  const rows = await chaptersOf(db, bookId);
  const have = new Set(rows.filter((c) => c.content.trim()).map((c) => c.no));
  const next = range(base.startNo, base.total).find((n) => !have.has(n)) ?? null;
  // 책 상태는 실제로 저장된 장을 기준으로 정한다(빠진 장이 있으면 '쓰는 중'으로 남긴다).
  if (base.chapters.length || base.saved) {
    await db.from('books').update({ status: next === null ? 'done' : 'writing' }).eq('id', bookId);
  }
  const lastWritten = rows.reduce((m, c) => Math.max(m, c.content.trim() ? c.no : 0), 0);
  return {
    title: base.meta.title,
    subtitle: base.meta.subtitle,
    logline: base.meta.logline,
    cover: coverOf(base.meta),
    outline: base.outline,
    chapters: base.chapters.map((c) => ({ no: c.no, title: c.title, summary: c.summary, content: c.content })),
    written: have.size,
    last_no: lastWritten,
    total: base.total,
    next_start: next,
    model: base.model,
    saved: base.saved,
    notice: base.notice,
    ai: base.aiUsed ? 'on' : 'off',
  };
}

// 새 작품: 설계도 → 고른 장수만큼 장 쓰기(한 요청에 batch_size장).
async function oneShot(db: SupabaseClient, userId: string, book: Book, style: Style, body: Body) {
  const text = (body.text ?? '').trim() || book.one_liner.trim();
  if (text.length < 5) return { error: '만들 내용을 다섯 자 이상 적어 주세요.' };
  const genre = body.genre ?? book.genre;
  const total = chapterCount(body.chapter_count);
  // Pro는 한 장에 시간이 더 걸린다. 함수 제한 시간 안에 들어오게 한 번에 2장씩만 쓴다(앱은 next_start로 이어 부른다).
  const pro = AI_ON ? await proAllowed(db, userId, 'chapter', 2) : false;
  const batch = Math.min(batchSize(body.batch_size), pro ? 2 : 5);
  const startNo = clampInt(body.start_chapter, 1, total, 1);
  const endNo = Math.min(total, startNo + batch - 1);
  const stylePrompt = (body.style_prompt ?? '').trim().slice(0, 300);
  const unit = unitOf(genre);

  const base = composeDraft(text, genre, total);
  let meta: BookMeta = {
    title: base.title, subtitle: base.subtitle, logline: base.logline,
    coverStyle: base.coverStyle, primary: base.primary, secondary: base.secondary,
  };
  let outline: OutlineItem[] = base.chapters.map((c) => ({ title: c.title, summary: c.summary }));
  const sent = outlineFromBody(body.outline);
  if (sent && sent.length >= total) outline = sent.slice(0, total);
  if (body.book_meta?.title) {
    meta = {
      ...meta,
      title: String(body.book_meta.title).trim().slice(0, 80) || meta.title,
      subtitle: String(body.book_meta.subtitle ?? '').trim().slice(0, 120),
      logline: String(body.book_meta.logline ?? '').trim().slice(0, 200),
    };
  }

  const existing = startNo > 1 ? await chaptersOf(db, book.id) : [];
  const aiAllowed = AI_ON ? await underLimit(db, userId) : false;
  let prepared: Prepared[] = [];
  let model = 'rule-based';
  let notice: string | undefined;

  if (!AI_ON) {
    // 모델 키가 아예 없을 때: 예전처럼 규칙 기반으로 고른 장수만큼 엮는다(멈추지 않는다).
    prepared = base.chapters
      .map((c, i) => ({ no: i + 1, title: c.title, summary: c.summary, content: c.content, model: 'rule-based' }))
      .filter((c) => c.no >= startNo && c.no <= endNo);
    notice = 'AI를 쓰지 못해 적어 주신 문장으로 책을 엮었습니다.';
  } else if (!aiAllowed) {
    return {
      error: '오늘 AI 글쓰기 한도에 닿았어요. 내일 다시 시도해 주세요.',
      code: 'ai_daily_limit',
    };
  } else {
    if (!sent || sent.length < total) {
      const planned = await planNew(genre, total, text, stylePrompt);
      if (planned) {
        const p = planned.plan;
        meta = {
          ...meta,
          title: (p.title || meta.title).slice(0, 80),
          subtitle: p.subtitle.slice(0, 120),
          logline: (p.logline || meta.logline).slice(0, 200),
        };
        outline = padOutline(p.chapters, total, base.chapters);
        model = planned.model;
      } else {
        notice = '구성을 짜지 못해 장 제목은 기본 구성으로 잡았어요.';
      }
    }

    const items = range(startNo, endNo).map((no) => ({
      no,
      title: outline[no - 1]?.title ?? `${no}${unit}`,
      summary: outline[no - 1]?.summary ?? '',
    }));
    const tailChapters = existing.slice(-2);
    const tail = tailChapters.map((c) => c.content).join('\n\n').trim();
    let tone = '';
    if (startNo > 1 && tail) {
      const t = await toneOf(genre, meta.title, tail);
      tone = t.tone;
      if (t.model !== 'rule-based') model = t.model;
    }
    const wrote = await writeChapters(db, userId, book, style, {
      genre,
      mode: startNo > 1 ? 'continue' : 'new',
      items,
      meta,
      sourceText: text,
      stylePrompt,
      tone,
      tail,
      existingTitles: existing.map((c) => `${c.no}${unit}. ${c.title}`),
      // 처음 묶음에서만 규칙 기반으로 빈 칸을 채운다(나중 묶음은 말통이 달라지므로 채우지 않고 다시 부른다).
      // 단, AI가 켜져 있는데 실패한 경우에는 채우지 않는다 — 적어 준 문장을 그대로 붙이면 안 되니까.
      allowTemplateFill: !AI_ON && startNo === 1 && total <= 6,
      pro,
    });
    prepared = wrote.prepared;
    if (wrote.model !== 'rule-based') model = wrote.model;
    notice = notice ?? wrote.notice;
  }

  const allWritten = prepared.length >= itemsLength(startNo, endNo);
  const saved = await saveChapters(db, userId, book, style, prepared, {
    meta, text, styleBrief: stylePrompt, genre, first: startNo === 1, finalize: allWritten && endNo >= total,
  });
  const payload = await batchPayload(db, book.id, {
    meta, outline, chapters: prepared, startNo, total, model, saved: saved.saved, aiUsed: AI_ON,
    notice: notice ?? saved.notice,
  });
  return payload;
}

const itemsLength = (from: number, to: number) => Math.max(0, to - from + 1);

// 이어 쓰기: 이미 있는 작품의 말투·시점·흐름을 그대로 이어 새 장을 뒤에 붙인다.
async function continueBook(db: SupabaseClient, userId: string, book: Book, style: Style, body: Body) {
  const genre = body.genre ?? book.genre;
  const add = chapterCount(body.chapter_count);
  const pro = AI_ON ? await proAllowed(db, userId, 'chapter', 2) : false;
  const batch = Math.min(batchSize(body.batch_size), pro ? 2 : 5);
  const unit = unitOf(genre);
  const existing = await chaptersOf(db, book.id);
  const withContent = existing.filter((c) => c.content.trim());
  if (!withContent.length) return { error: '이어 쓸 본문이 없습니다. 먼저 한 장을 써 주세요.' };

  const base = existing.reduce((m, c) => Math.max(m, c.no), 0);
  // 이 작업이 더할 마지막 장 번호. 앱이 처음에 한 번 정해 계속 보낸다(묶음을 쓸수록 base가 늘어나므로).
  // 없으면 '지금 마지막 장 + 이번에 더할 장수'로 본다.
  const total = Math.min(base + add, Math.max(base + 1, clampInt(body.total_no, base + 1, base + add, base + add)));
  const spanBase = Math.max(0, total - add); // 이 작업의 첫 장 바로 앞 번호
  const startNo = clampInt(body.start_chapter, base + 1, total, base + 1);
  const endNo = Math.min(total, startNo + batch - 1);
  const direction = (body.direction ?? '').trim().slice(0, 300);
  const stylePrompt = (body.style_prompt ?? '').trim().slice(0, 300) || (book.voice_profile?.style_brief ?? '').slice(0, 300);
  const tail = withContent.slice(-2).map((c) => c.content).join('\n\n').trim().slice(-3500);
  const existingTitles = existing.map((c) => `${c.no}${unit}. ${c.title}`);
  const meta: BookMeta = {
    title: book.title,
    subtitle: book.subtitle ?? '',
    logline: book.logline || book.one_liner,
    coverStyle: book.cover_style || 'minimal',
    primary: book.cover_primary || '#F4EFE6',
    secondary: book.cover_secondary || '#2E3A3F',
  };

  const aiAllowed = AI_ON ? await underLimit(db, userId) : false;
  if (!AI_ON) {
    return batchPayload(db, book.id, {
      meta, outline: [], chapters: [], startNo, total, model: 'rule-based', saved: false, aiUsed: false,
      notice: '지금은 AI가 없어 이어 쓰지 못해요. AI를 켜면 같은 말투로 이어 쓸 수 있어요.',
    });
  }
  if (!aiAllowed) {
    return {
      error: '오늘 AI 글쓰기 한도에 닿았어요. 내일 다시 이어 쓸 수 있어요.',
      code: 'ai_daily_limit',
    };
  }

  // 1) 문체 지문 — 이미 쓴 마지막 두 장에서 시점·어미·호흡·반복 표현을 뽑는다.
  const { tone, model: toneModel } = await toneOf(genre, book.title, tail);
  let model = toneModel;

  // 2) 이어 붙일 장들의 제목·요약(앱이 보낸 설계도가 있으면 그대로 쓴다).
  const sent = outlineFromBody(body.outline);
  const outline = sent && sent.length >= add
    ? sent.slice(0, add)
    : await planContinuation(genre, add, { genre, title: book.title, logline: meta.logline, tone, tail, existingTitles, direction });

  // 3) 이번 묶음의 장을 쓴다. 이 작업의 첫 장(spanBase+1) 기준으로 설계도에서 잘라 온다.
  const offset = Math.max(0, startNo - spanBase - 1);
  const items = range(startNo, endNo).map((no, i) => ({
    no,
    title: outline[offset + i]?.title ?? `${no}${unit}`,
    summary: outline[offset + i]?.summary ?? '',
  }));
  const wrote = await writeChapters(db, userId, book, style, {
    genre, mode: 'continue', items, meta, sourceText: tail, stylePrompt, tone, tail,
    existingTitles, direction, allowTemplateFill: false, pro,
  });
  if (wrote.model !== 'rule-based') model = wrote.model;

  const saved = await saveChapters(db, userId, book, style, wrote.prepared, {
    meta, text: tail, styleBrief: stylePrompt, genre, first: false, finalize: endNo >= total,
  });
  return batchPayload(db, book.id, {
    meta, outline, chapters: wrote.prepared, startNo, total, model, saved: saved.saved, aiUsed: true,
    notice: wrote.notice ?? saved.notice,
  });
}

// ------------------------------------------------------------------ 목차 먼저 · 1장씩 쓰기
//
// 긴 글(예: 20장)은 본문을 한꺼번에 쓰지 않는다.
//  1) plan_toc: 제목·부제·한 줄 소개와 '장 제목 + 한 줄 줄거리'만 받아 책에 저장한다(본문은 비워 둔다).
//     저자는 그 목차를 고치고, 순서를 바꾸고, '목차 다시 짜기'로 AI에게 다시 맡길 수 있다.
//  2) write_chapter: 그 목차의 한 장만 쓴다. 앞 장들의 문체 지문과 마지막 장 끝부분을 그대로 이어받는다.
//     같은 장을 다시 부르면 그 장만 덮어쓴다(이미 쓴 다른 장은 건드리지 않는다).

const bookMetaOf = (book: Book): BookMeta => ({
  title: book.title,
  subtitle: book.subtitle ?? '',
  logline: book.logline || book.one_liner,
  coverStyle: book.cover_style || 'minimal',
  primary: book.cover_primary || '#F4EFE6',
  secondary: book.cover_secondary || '#2E3A3F',
});

async function planToc(db: SupabaseClient, userId: string, book: Book, style: Style, body: Body) {
  const genre = body.genre ?? book.genre;
  const unit = unitOf(genre);
  const total = chapterCount(body.chapter_count);
  const text = (body.text ?? '').trim() || book.one_liner.trim() || book.title;
  const stylePrompt = (body.style_prompt ?? '').trim().slice(0, 300);
  const feedback = (body.direction ?? '').trim().slice(0, 300);

  const base = composeDraft(text, genre, total);
  let meta: BookMeta = {
    title: base.title, subtitle: base.subtitle, logline: base.logline,
    coverStyle: base.coverStyle, primary: base.primary, secondary: base.secondary,
  };
  let outline: OutlineItem[] = base.chapters.map((c) => ({ title: c.title, summary: c.summary }));
  let model = 'rule-based';
  let notice: string | undefined;
  let aiUsed = false;

  const aiAllowed = AI_ON ? await underLimit(db, userId) : false;
  if (!AI_ON) {
    notice = '지금은 AI가 없어 기본 구성으로 목차를 잡았어요. 제목과 줄거리를 직접 고쳐 주세요.';
  } else if (!aiAllowed) {
    notice = '오늘 AI 사용 한도를 다 써서 기본 구성으로 목차를 잡았어요. 내일 다시 짜면 AI가 새로 짭니다.';
  } else {
    const planned = await planNew(genre, total, text, stylePrompt, feedback);
    if (planned) {
      aiUsed = true;
      model = planned.model;
      const p = planned.plan;
      meta = {
        title: (p.title || meta.title).slice(0, 80),
        subtitle: p.subtitle.slice(0, 120),
        logline: (p.logline || meta.logline).slice(0, 200),
        coverStyle: meta.coverStyle,
        primary: meta.primary,
        secondary: meta.secondary,
      };
      outline = padOutline(p.chapters, total, base.chapters);
    } else {
      // 예전에는 여기서 기본 틀 제목 + 적어 준 문장 한 줄씩으로 목차를 채웠다(장마다 문장 하나로 쪼개지는 문제).
      // 이제는 아무것도 저장하지 않고 솔직하게 알린다. 앱은 '다시 짜기'를 보여 준다.
      return { error: 'AI가 목차를 짜지 못했어요. 잠시 후 다시 눌러 주세요.', code: 'toc_failed' };
    }
  }

  // 책 정보를 먼저 저장한다(제목·부제·소개·고른 문체).
  const { error: bookError } = await db.from('books').update({
    title: meta.title,
    subtitle: meta.subtitle,
    logline: meta.logline,
    assist_level: 'draft',
    status: 'writing',
    voice_profile: { ...(book.voice_profile ?? {}), style_brief: stylePrompt },
  }).eq('id', book.id);
  if (bookError) {
    console.error('plan_toc book', bookError);
    return { error: '목차를 저장하지 못했습니다.' };
  }

  // 장은 제목·줄거리만 넣는다(본문은 비워 둔다). 이미 쓴 장의 본문은 건드리지 않는다.
  const existing = await chaptersOf(db, book.id);
  for (const row of existing.filter((c) => c.no > total && !c.content.trim())) {
    await db.from('chapters').delete().eq('id', row.id);
  }
  const rows: { no: number; title: string; summary: string }[] = [];
  for (let no = 1; no <= total; no++) {
    const item = outline[no - 1];
    const title = (item?.title ?? `${no}${unit}`).slice(0, 60);
    const summary = (item?.summary ?? '').slice(0, 120);
    const { error } = await db.from('chapters').upsert(
      { book_id: book.id, no, title, summary, source: 'author' },
      { onConflict: 'book_id,no' },
    );
    if (error) {
      console.error('plan_toc chapter', error);
      continue;
    }
    rows.push({ no, title, summary });
  }

  return {
    title: meta.title,
    subtitle: meta.subtitle,
    logline: meta.logline,
    chapters: rows,
    count: total,
    model,
    saved: rows.length === total,
    notice,
    ai: aiUsed ? 'on' : 'off',
  };
}

async function writeOneChapter(db: SupabaseClient, userId: string, book: Book, style: Style, body: Body) {
  const genre = body.genre ?? book.genre;
  const unit = unitOf(genre);
  const rows = await chaptersOf(db, book.id);
  if (!rows.length) return { error: '목차가 없습니다. 먼저 목차를 짜 주세요.' };
  const target = rows.find((c) => c.no === clampInt(body.chapter_no, 1, 999, 0));
  if (!target) return { error: '그 장이 목차에 없습니다.' };

  const meta = bookMetaOf(book);
  const stylePrompt = (body.style_prompt ?? '').trim().slice(0, 300) || (book.voice_profile?.style_brief ?? '').slice(0, 300);
  const direction = (body.direction ?? '').trim().slice(0, 300);
  const before = rows.filter((c) => c.no < target.no && c.content.trim());
  const tail = before.slice(-2).map((c) => c.content).join('\n\n').trim().slice(-3500);
  const writtenBefore = rows.filter((c) => c.content.trim()).length;
  const base = { written: writtenBefore, total: rows.length, next_no: null as number | null };

  const aiAllowed = AI_ON ? await underLimit(db, userId) : false;
  if (!AI_ON || !aiAllowed) {
    return {
      chapter: target.content.trim() ? { no: target.no, title: target.title, summary: target.summary, content: target.content } : null,
      ...base,
      done: false,
      model: 'rule-based',
      ai: AI_ON ? 'on' : 'off',
      notice: !AI_ON
        ? '지금은 AI를 쓸 수 없어 장을 쓰지 못해요.'
        : '오늘 AI 사용 한도를 다 써서 지금은 장을 쓸 수 없어요. 내일 이어 쓰면 됩니다.',
    };
  }

  // 앞 장이 있으면 그 문체 지문을 뽑아 같은 말투로 쓴다.
  let tone = '';
  if (tail) tone = (await toneOf(genre, meta.title, tail)).tone;
  const wrote = await writeChapters(db, userId, book, style, {
    genre,
    mode: tail ? 'continue' : 'new',
    items: [{ no: target.no, title: target.title, summary: target.summary }],
    meta,
    sourceText: tail || book.one_liner,
    stylePrompt,
    tone,
    tail,
    existingTitles: rows.map((c) => `${c.no}${unit}. ${c.title}`),
    direction,
    allowTemplateFill: false,
    pro: await proAllowed(db, userId, 'chapter'),
  });

  const prepared = wrote.prepared[0];
  if (!prepared) {
    return {
      chapter: target.content.trim() ? { no: target.no, title: target.title, summary: target.summary, content: target.content } : null,
      ...base,
      done: false,
      model: 'rule-based',
      ai: 'on',
      notice: wrote.notice ?? 'AI가 이 장을 쓰지 못했어요. 잠시 후 다시 눌러 주세요.',
    };
  }

  // 이번 장만 저장하고, 남은 빈 장이 없으면 책을 '완성'으로 둔다.
  const after = rows.filter((c) => c.no !== target.no && c.content.trim()).length + 1;
  const saved = await saveChapters(db, userId, book, style, [prepared], {
    meta,
    text: tail || book.one_liner,
    styleBrief: stylePrompt,
    genre,
    first: false,
    finalize: after >= rows.length,
  });
  if (!saved.saved) {
    return {
      chapter: null,
      ...base,
      done: false,
      model: wrote.model,
      ai: 'on',
      notice: saved.notice ?? '이 장을 저장하지 못했어요.',
    };
  }

  const next = rows.find((c) => c.no !== target.no && !c.content.trim() && c.no > target.no)
    ?? rows.find((c) => !c.content.trim() && c.no !== target.no)
    ?? null;

  return {
    chapter: { no: prepared.no, title: prepared.title, summary: prepared.summary, content: prepared.content },
    written: after,
    total: rows.length,
    next_no: next?.no ?? null,
    done: after >= rows.length,
    model: wrote.model,
    ai: 'on',
    notice: wrote.notice,
  };
}

// ------------------------------------------------------------------ 원고 화면 문단 도구
// 저자가 고른 문단 하나만 다룬다. 결과는 '바꿔 넣을 문단 하나'(설명·목록·따옴표 없이).
// 기록은 저자 문장 비율 계산에 들어가도록 para_continue→continue, 나머지→polish로 남긴다.
async function paragraphHelp(db: SupabaseClient, userId: string, book: Book, style: Style, body: Body) {
  const text = (body.text ?? '').trim();
  if (!text) return { error: '고칠 문단이 필요합니다.' };
  const context = (body.context ?? '').trim().slice(-1500);
  const task: Record<string, string> = {
    para_polish: '이 문단의 맞춤법·띄어쓰기·어색한 군더더기만 고친다. 문장 구조·어휘·어미·순서는 그대로 둔다. 길이는 거의 같게.',
    para_expand: '이 문단을 1.5~2배로 늘린다. 저자가 쓴 사실 안에서 장면(보이는 것·들리는 것·손에 닿는 것)과 그때의 마음을 조금 더 보여 준다. 새 사건·인물·숫자를 지어내지 않는다.',
    para_rewrite: '이 문단을 같은 뜻으로, 더 구체적이고 맛있게 다시 쓴다(상투 표현을 장면·사물·말로 바꾼다). 저자의 시점·시제·어미(말투)는 그대로 지킨다. 길이는 비슷하게.',
    para_continue: '이 문단 바로 다음에 올 한 문단(200~350자)을 쓴다. 앞 문단의 말투·시점·시제를 그대로 잇고, 새 인물·새 사건을 만들지 않는다.',
  };
  const fallback = '지금은 AI를 쓸 수 없어요. 잠시 후 다시 눌러 주세요.';
  const system = [
    '너는 저자의 글쓰기를 돕는 편집자다. 책을 대신 쓰지 않는다. 맡은 문단 하나만 다룬다.',
    task[body.mode] ?? task.para_polish,
    body.mode === 'para_polish' ? '' : CRAFT,
    '출력은 결과 문단 하나만. 제목·설명·목록·따옴표·"수정:" 같은 머리말을 붙이지 않는다.',
    style.instruction,
  ].filter(Boolean).join('\n\n');
  const user = [
    `장르: ${book.genre}`,
    context ? `[앞 문단들 — 말투와 흐름을 잇는 데만 쓴다]\n${context}` : '',
    `[${body.mode === 'para_continue' ? '이 문단 뒤에 이어 쓴다' : '다룰 문단'}]\n${text.slice(0, 3000)}`,
  ].filter(Boolean).join('\n\n');
  const allowed = await underLimit(db, userId);
  if (!allowed) return { output: fallback, generation_id: null, model: 'rule-based', notice: '오늘 AI 사용 한도를 다 썼어요. 내일 다시 쓸 수 있어요.' };
  const pro = await proAllowed(db, userId, 'paragraph');
  const result = await callLLM(pro ? 'pro' : 'premium', system, user, body.mode === 'para_expand' ? 1400 : 900);
  if (!result) return { output: fallback, generation_id: null, model: 'rule-based', notice: fallback };
  const output = result.text.replace(/^```[a-z]*\n?|\n?```$/g, '').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  const generationId = await logGeneration(db, {
    userId, book, mode: body.mode === 'para_continue' ? 'continue' : 'polish', style, prompt: system,
    inputText: text, output, model: result.model, chapterId: body.chapter_id,
  });
  return { output, generation_id: generationId, model: result.model };
}
