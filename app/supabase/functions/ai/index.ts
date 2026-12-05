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
//   AI_DAILY_LIMIT        사용자당 하루 AI 호출 수, 기본 60
// 입력 데이터로 학습하지 않는 API 조건의 모델만 쓴다(무료 체험 등급처럼 학습에 쓰는 모델은 쓰지 않는다).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { stagesFor, type Question } from './interviewBank.ts';
import {
  aiChapterSystem, aiChapterUser, aiPlanSystem, aiPlanUser,
  cleanChapter, composeDraft, parsePlan, type Draft,
} from './oneShot.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Mode = 'interview' | 'material' | 'coach' | 'continue' | 'polish' | 'one_shot';
type Body = {
  mode: Mode; book_id: string; text?: string; chapter_id?: string; genre?: string;
  chapter_count?: number; style_prompt?: string;
};
const MODES: Mode[] = ['interview', 'material', 'coach', 'continue', 'polish', 'one_shot'];

const CHEAP = Deno.env.get('AI_CHEAP_MODEL') ?? 'claude-haiku-5-5';
const PREMIUM = Deno.env.get('AI_PREMIUM_MODEL') ?? 'claude-sonnet-5-5';
const GEMINI_MODEL = Deno.env.get('AI_GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';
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
    .select('id,genre,title,one_liner,assist_level,voice_profile,style_prompt_id,style_ref_ids')
    .eq('id', body.book_id)
    .maybeSingle();
  if (!book) return json({ error: '책을 찾을 수 없습니다.' }, 404);

  const style = await loadStyle(db, book);

  try {
    if (body.mode === 'interview') return json(await interview(db, user.id, book, style));
    if (body.mode === 'material') return json(await materials(db, user.id, book, style));
    if (body.mode === 'one_shot') return json(await oneShot(db, user.id, book, style, body));
    return json(await writingHelp(db, user.id, book, style, body));
  } catch (e) {
    console.error(e);
    if (body.mode === 'one_shot') {
      // 한 방 생성은 어떤 경우에도 멈추지 않는다: 남은 문장으로 책을 엮어 돌려준다.
      try {
        const fallback = composeDraft(
          (body.text ?? book.one_liner ?? '').trim() || '나의 기록',
          body.genre ?? book.genre,
          chapterCount(body.chapter_count),
        );
        const saved = await saveDraft(db, user.id, book, style, fallback, 'rule-based', body.text ?? '');
        return json({ ...payload(fallback, saved, 'rule-based', false), notice: 'AI를 쓰지 못해 적어 주신 문장으로 책을 엮었습니다.' });
      } catch (inner) {
        console.error(inner);
      }
    }
    return json({ error: 'AI 처리 중 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.' }, 500);
  }
});

// ------------------------------------------------------------------ 문체
type Book = {
  id: string; genre: string; title: string; one_liner: string; assist_level: string;
  voice_profile: { rules?: string[]; sample_sentences?: string[] } | null;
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
async function callGemini(model: string, system: string, user: string, maxTokens: number, jsonOut: boolean): Promise<string | null> {
  if (!GEMINI_KEY) return null;
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          maxOutputTokens: maxTokens,
          temperature: 0.9,
          ...(jsonOut ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    },
  );
  if (!res.ok) {
    console.error('gemini error', res.status, await res.text());
    return null;
  }
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p: { text?: string }) => p.text ?? '').join('').trim();
  if (!text) {
    console.error('gemini empty', JSON.stringify(data?.candidates?.[0]?.finishReason ?? data?.promptFeedback ?? {}));
    return null;
  }
  return text;
}

// 키가 있는 제공자를 골라 글을 받아온다. 둘 다 없거나 실패하면 null(부르는 쪽이 규칙 기반으로 대신한다).
async function callLLM(
  tier: 'cheap' | 'premium', system: string, user: string, maxTokens: number, jsonOut = false,
): Promise<{ text: string; model: string } | null> {
  if (ANTHROPIC_KEY) {
    const model = tier === 'cheap' ? CHEAP : PREMIUM;
    const text = await callModel(model, system, user, maxTokens);
    return text ? { text, model } : null;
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

// ------------------------------------------------------------------ 한 방에 책 한 권
// 입력: { mode: 'one_shot', book_id, text(프롬프트 한 줄 또는 경험 6문장), genre }
// 하는 일: 제목·부제·한 줄 소개·표지·4장을 만들고 books/chapters에 저장한다. 모델이 없거나 실패해도 멈추지 않는다.
type SaveResult = { saved: boolean; notice?: string };

const payload = (draft: Draft, saved: SaveResult, model: string, aiUsed: boolean) => ({
  title: draft.title,
  subtitle: draft.subtitle,
  logline: draft.logline,
  chapters: draft.chapters.map((c, i) => ({ no: i + 1, title: c.title, summary: c.summary, content: c.content })),
  cover: { style: draft.coverStyle, primary: draft.primary, secondary: draft.secondary },
  model,
  saved: saved.saved,
  notice: saved.notice,
  ai: aiUsed ? 'on' : 'off',
});

async function saveDraft(
  db: SupabaseClient, userId: string, book: Book, style: Style,
  draft: Draft, model: string, text: string,
): Promise<SaveResult> {
  const { error: bookError } = await db.from('books').update({
    title: draft.title,
    subtitle: draft.subtitle,
    logline: draft.logline,
    status: 'done',
    assist_level: 'draft',
    cover_style: draft.coverStyle,
    cover_primary: draft.primary,
    cover_secondary: draft.secondary,
  }).eq('id', book.id);
  if (bookError) {
    console.error('one_shot book', bookError);
    return { saved: false, notice: '책 정보를 저장하지 못했습니다.' };
  }

  // 다시 만들면 앞서 만든 장을 지우고 새로 놓는다(저자가 고쳐 둔 장은 이 요청에서만 사라진다).
  await db.from('chapters').delete().eq('book_id', book.id);

  let wrote = 0;
  for (let i = 0; i < draft.chapters.length; i++) {
    const c = draft.chapters[i];
    // 내용을 비운 채 먼저 넣어 장 id를 얻고, AI 기록을 남긴 뒤 본문을 채운다.
    // 그래야 서버(0017 트리거)가 '이 장은 AI가 썼다'를 알고 저자 문장 비율을 0으로 계산한다.
    const { data: row, error: insertError } = await db.from('chapters').insert({
      book_id: book.id, no: i + 1, title: c.title, summary: c.summary, content: '', source: 'ai_draft',
    }).select('id').single();
    if (insertError || !row) {
      console.error('one_shot chapter', insertError);
      continue;
    }
    await logGeneration(db, {
      userId, book, mode: 'draft', style, prompt: aiChapterSystem(book.genre),
      inputText: text, output: c.content, model, chapterId: row.id,
    });
    const { error: contentError } = await db.from('chapters').update({ content: c.content }).eq('id', row.id);
    if (contentError) {
      console.error('one_shot content', contentError);
      continue;
    }
    wrote++;
  }
  if (wrote !== draft.chapters.length) return { saved: wrote > 0, notice: '일부 장을 저장하지 못했습니다.' };
  return { saved: true };
}

// 사용자가 고른 분량(2·4·6장). 그 밖의 값은 4장으로 본다.
const chapterCount = (value?: number) => (value === 2 || value === 6 ? value : 4);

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

async function oneShot(db: SupabaseClient, userId: string, book: Book, style: Style, body: Body) {
  const text = (body.text ?? '').trim();
  if (text.length < 5) return { error: '만들 내용을 다섯 자 이상 적어 주세요.' };
  const genre = body.genre ?? book.genre;
  const count = chapterCount(body.chapter_count);
  const stylePrompt = (body.style_prompt ?? '').trim().slice(0, 300);
  const isLyrics = genre === 'lyrics';
  const isPoetry = genre === 'poetry';
  const minChars = isLyrics ? 2 : 300; // 이보다 짧으면 한 번 더 쓴다
  const keepChars = isLyrics ? 2 : 200; // 이보다 짧으면 버린다
  // 가사·시는 행 단위로 분량을 본다(짧은 행이 정상). 시는 5행 미만이면 한 번 더 쓰고, 3행 미만은 버린다.
  const enough = (content: string) =>
    isLyrics ? lineCount(content) >= 4 : isPoetry ? lineCount(content) >= 5 : content.replace(/\s/g, '').length >= minChars;
  const keep = (content: string) =>
    isLyrics ? lineCount(content) >= keepChars : isPoetry ? lineCount(content) >= 3 : content.replace(/\s/g, '').length >= keepChars;

  // 규칙 기반 초안은 언제나 먼저 만들어 둔다: 설계도(AI)가 실패해도 제목·표지·장 이름은 여기서 가져온다.
  const base = composeDraft(text, genre, count);

  const allowed = AI_ON ? await underLimit(db, userId) : false;
  let draft: Draft | null = null;
  let notice: string | undefined;
  let model = 'rule-based';

  if (allowed) {
    // 1) 설계도: 제목·부제·한 줄 소개·장(파트) 제목 — 사용자가 고른 장수만큼. 실패하면 한 번 더.
    let plan: ReturnType<typeof parsePlan> = null;
    for (let attempt = 0; attempt < 2 && !plan; attempt++) {
      const planResult = await callLLM(
        'cheap',
        `너는 경험서재의 기획 편집자다.\n${aiPlanSystem(count, genre)}`,
        aiPlanUser(text, genre, stylePrompt),
        1800,
        true,
      );
      if (planResult) {
        plan = parsePlan(planResult.text, count, isPoetry ? '편' : '장');
        if (plan) model = planResult.model;
      }
    }

    // 설계도를 못 받으면 규칙 기반 초안의 장 이름으로 대신한다. 그래도 본문은 AI가 쓴다.
    const outline = plan?.chapters?.length ? plan.chapters : base.chapters.map((c) => ({ title: c.title, summary: c.summary }));
    const outlineFull = Array.from({ length: count }, (_, i) => outline[i] ?? base.chapters[i] ?? { title: `${i + 1}장`, summary: '' });

    const writeChapter = (no: number, extra = '') =>
      callLLM(
        'premium',
        aiChapterSystem(genre),
        `${aiChapterUser({
          text, genre, title: plan?.title || base.title, subtitle: plan?.subtitle || base.subtitle,
          logline: plan?.logline || base.logline, outline: outlineFull, no, style: stylePrompt,
        })}${extra ? `\n\n${extra}` : ''}`,
        isLyrics ? 1200 : isPoetry ? 1400 : 2000,
      );

    const first = await mapLimit(outlineFull, 2, (_, i) => writeChapter(i + 1));
    // 설계도를 못 받았어도 본문을 AI가 썼으면 모델 이름은 AI로 표시한다.
    if (!plan) {
      const writer = first.find((r) => r);
      if (writer) model = writer.model;
    }
    const written = await mapLimit(first, 2, async (r, i) => {
      const content = r ? cleanChapter(r.text, genre) : '';
      if (enough(content)) return content;
      const again = await writeChapter(
        i + 1,
        isLyrics
          ? '지금 쓴 가사는 행이 너무 적다. 이 파트를 6~8행으로 다시 쓴다. 행 끝 라임을 맞추고, 후렴이면 훅을 반복한다.'
          : isPoetry
            ? '지금 쓴 시는 행이 너무 적다. 이 시를 8~12행으로 다시 쓴다. 연을 2~3개로 나누고 여백을 살리며, 행 끝 소리를 살려 운율을 만든다.'
            : '지금 쓴 글은 너무 짧다. 문단을 네 개로 늘려 550~700자로 다시 쓴다. 마지막 문단까지 반드시 쓴다.',
      );
      return again ? cleanChapter(again.text, genre) : content;
    });

    const chapters = written
      .map((content, i) => ({ title: outlineFull[i]?.title ?? `${i + 1}${isPoetry ? '편' : '장'}`, summary: outlineFull[i]?.summary ?? '', content }))
      .filter((c) => keep(c.content));

    const need = count <= 2 ? count : count - 1;
    if (chapters.length >= need) {
      draft = {
        title: plan?.title || base.title,
        subtitle: plan?.subtitle || base.subtitle,
        logline: plan?.logline || base.logline,
        chapters,
        coverStyle: base.coverStyle,
        primary: base.primary,
        secondary: base.secondary,
      };
    }
    if (!draft) notice = 'AI 응답을 쓰지 못해 적어 주신 문장으로 엮었습니다.';
  } else if (AI_ON) {
    notice = '오늘 AI 사용 한도를 다 써서 적어 주신 문장으로 엮었습니다.';
  }

  if (!draft) {
    draft = base;
    model = 'rule-based';
  }

  const saved = await saveDraft(db, userId, book, style, draft, model, text);
  return { ...payload(draft, saved, model, AI_ON), notice: notice ?? saved.notice };
}
