// 글로 푸시 (Supabase Edge Function, Deno)
//
// 보내는 세 가지 — 모두 '실제로 쓴 것'을 재료로 만든다.
//   1) 이어쓰기 한 줄 질문: 마지막 장의 끝문장과 마지막 인터뷰 답에서 질문 하나를 만든다.
//   2) 원고 완성도 마일스톤: 25·50·75%에서 "앞으로 N장만 더"를 알린다.
//   3) 주간 회고: 지난 7일에 쓴 장과 답을 엮어 한 줄 남긴다.
//
// 부르는 곳
//   - pg_cron → POST /functions/v1/push  (헤더 x-push-secret: PUSH_CRON_SECRET)
//   - 앱 '테스트 알림' → 로그인 토큰과 함께 { mode: 'test' }
//   - 점검 → { mode: 'dry' } 로 실제 발송 없이 만들어진 문구만 확인
//
// 필요한 비밀값
//   PUSH_CRON_SECRET  cron이 부를 때 쓰는 비밀 문구(없으면 cron 호출은 503)
//   GEMINI_API_KEY    있으면 질문 문장을 AI로 만든다(없으면 마지막 문장을 그대로 인용)
//   AI_CHEAP_MODEL    기본 gemini-3.5-flash-lite
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CRON_SECRET = Deno.env.get('PUSH_CRON_SECRET') ?? '';
const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const GEMINI_MODEL = Deno.env.get('AI_CHEAP_MODEL') ?? 'gemini-3.5-flash-lite';
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const KST_OFFSET_MS = 9 * 3600 * 1000;
const MILESTONES = [25, 50, 75];
const MAX_USERS_PER_RUN = 40;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

type TokenRow = {
  id: string; user_id: string; token: string; platform: string; hour: number;
  chapter: boolean; milestone: boolean; weekly: boolean; last_sent_at: string | null;
};
type BookRow = {
  id: string; title: string; genre: string; status: string; goal_chapters: number | null;
  one_liner: string; updated_at: string;
};
type ChapterRow = { book_id: string; no: number; title: string; content: string; updated_at: string };
type AnswerRow = { book_id: string; question: string; answer: string; created_at: string };
type Job = {
  user_id: string; token: TokenRow; kind: 'chapter' | 'milestone' | 'weekly' | 'test';
  book_id: string | null; title: string; body: string; data: Record<string, unknown>;
  dedupe_key: string;
};

const kst = (d: Date) => new Date(d.getTime() + KST_OFFSET_MS);
const kstDate = (d: Date) => kst(d).toISOString().slice(0, 10);
const kstHour = (d: Date) => kst(d).getUTCHours();
const kstWeekday = (d: Date) => kst(d).getUTCDay(); // 0=일
const weekKey = (d: Date) => {
  const local = kst(d);
  const day = local.getUTCDay();
  const monday = new Date(local.getTime() - ((day + 6) % 7) * 86400000);
  return monday.toISOString().slice(0, 10);
};

/** 마지막 장의 끝문장. 문단·문장 경계에서 잘라 온다. */
function tailSentence(text: string, max = 46): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const parts = clean.split(/(?<=[.!?…])\s/).filter(Boolean);
  const last = parts.slice(-1)[0] ?? clean;
  const cut = last.length > max ? last.slice(-max) : last;
  return cut.replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '');
}

async function askOneLine(system: string, user: string): Promise<string | null> {
  if (!GEMINI_KEY) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { maxOutputTokens: 160, temperature: 0.8 },
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return null;
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts ?? [])
      .map((p: { text?: string }) => p.text ?? '').join('').trim();
    const line = text.split('\n')[0].replace(/^["'“”\s-]+|["'“”\s]+$/g, '').slice(0, 70);
    return line || null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ 문구 만들기
async function chapterJob(
  token: TokenRow, book: BookRow, last: ChapterRow, answer: AnswerRow | undefined,
  aiBudget: boolean,
): Promise<Job> {
  const tail = tailSentence(last.content);
  let question: string | null = null;
  if (aiBudget) {
    question = await askOneLine(
      [
        '너는 사용자가 앱을 다시 열어 한 줄만 이어 쓰고 싶게 만드는 편집자다.',
        '아래 마지막 장면에서, 다음에 무슨 일이 있었는지 스스로 떠올리게 하는 질문 하나를 만든다.',
        '40자 이내, 존댓말, 질문 한 문장. 조언·칭찬·요약 금지. 새 인물·사건을 지어내지 않는다.',
        '출력은 질문 한 문장만.',
      ].join('\n'),
      [
        `책: ${book.title} (${book.genre})`,
        `마지막 장(${last.no}장 ${last.title}) 끝부분: ${last.content.replace(/\s+/g, ' ').slice(-500)}`,
        answer ? `최근에 남긴 말: ${answer.answer.slice(0, 300)}` : '',
      ].filter(Boolean).join('\n'),
    );
  }
  const body = question
    ?? (tail ? `“${tail}” — 그다음엔 어떻게 됐나요?` : `${last.no}장 다음에 올 한 줄을 적어 볼까요?`);
  return {
    user_id: token.user_id,
    token,
    kind: 'chapter',
    book_id: book.id,
    title: `「${book.title}」 ${last.no}장에서 멈춰 있어요`,
    body,
    data: { path: `/book/${book.id}`, book_id: book.id, kind: 'chapter' },
    dedupe_key: `chapter:${book.id}:${last.no}:${kstDate(new Date())}`,
  };
}

function milestoneJob(token: TokenRow, book: BookRow, written: number, total: number, pct: number): Job {
  const threshold = MILESTONES.filter((m) => pct >= m).pop() ?? 0;
  const remain = Math.max(0, total - written);
  return {
    user_id: token.user_id,
    token,
    kind: 'milestone',
    book_id: book.id,
    title: `${pct}% 완성!`,
    body: `「${book.title}」 ${written}/${total}장. 앞으로 ${remain}장만 더 쓰면 책 한 권 분량이에요.`,
    data: { path: `/book/${book.id}`, book_id: book.id, kind: 'milestone' },
    dedupe_key: `milestone:${book.id}:${threshold}`,
  };
}

function weeklyJob(token: TokenRow, book: BookRow, chapters: ChapterRow[], answer: AnswerRow | undefined): Job {
  const tail = tailSentence(chapters.slice(-1)[0]?.content ?? '');
  const questions = answer ? ` 남긴 말 “${answer.answer.replace(/\s+/g, ' ').slice(0, 40)}”도 여기 있었어요.` : '';
  return {
    user_id: token.user_id,
    token,
    kind: 'weekly',
    book_id: book.id,
    title: `이번 주 ${chapters.length}장 썼어요`,
    body: `「${book.title}」${tail ? ` 마지막은 “${tail}”에서 멈췄어요.` : ''}${questions} 이번 주는 여기까지, 다음 한 줄은?`,
    data: { path: `/book/${book.id}`, book_id: book.id, kind: 'weekly' },
    dedupe_key: `weekly:${token.user_id}:${weekKey(new Date())}`,
  };
}

// ------------------------------------------------------------------ 발송
async function sendExpo(messages: { to: string; title: string; body: string; data: Record<string, unknown> }[]) {
  const chunks: typeof messages[] = [];
  for (let i = 0; i < messages.length; i += 100) chunks.push(messages.slice(i, i + 100));
  const tickets: { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } }[] = [];
  for (const chunk of chunks) {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(chunk.map((m) => ({
        to: m.to,
        title: m.title,
        body: m.body,
        sound: 'default',
        channelId: 'default',
        data: m.data,
      }))),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`expo push ${res.status}: ${text.slice(0, 200)}`);
    }
    const data = await res.json();
    const list = Array.isArray(data?.data) ? data.data : [data];
    for (const t of list) tickets.push(t);
  }
  return tickets;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST만 받습니다.' }, 405);

  const body = await req.json().catch(() => ({})) as { mode?: 'auto' | 'test' | 'dry'; book_id?: string };
  const mode = body.mode ?? 'auto';
  const cronHeader = req.headers.get('x-push-secret') ?? '';
  const isCron = !!CRON_SECRET && cronHeader === CRON_SECRET;

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // 사용자 요청(테스트 알림)은 로그인 토큰으로 사용자를 확인한다.
  let userId: string | null = null;
  const auth = req.headers.get('Authorization');
  if (!isCron) {
    if (!auth) return json({ error: '로그인이 필요합니다.' }, 401);
    const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } },
    });
    const { data } = await asUser.auth.getUser(auth.replace('Bearer ', ''));
    userId = data.user?.id ?? null;
    if (!userId) return json({ error: '로그인이 필요합니다.' }, 401);
  }

  // 운영 스위치
  const { data: settings } = await db.from('app_settings').select('key,value')
    .in('key', ['push_enabled', 'push_daily_cap']);
  const setting = (k: string) => (settings ?? []).find((r: { key: string }) => r.key === k)?.value;
  const enabled = setting('push_enabled') === true || setting('push_enabled') === 'true';
  const dailyCap = Number(setting('push_daily_cap') ?? 2) || 2;
  if (!enabled && mode !== 'dry' && mode !== 'test') return json({ ok: true, skipped: 'push_disabled' });

  // -------------------------------------------------- 테스트 알림
  if (mode === 'test') {
    const { data: tokens } = await db.from('push_tokens').select('*').eq('user_id', userId).eq('enabled', true);
    if (!tokens?.length) return json({ ok: false, error: '이 기기에 알림 권한과 토큰이 없어요.', code: 'no_token' });
    const { data: book } = await db.from('books').select('id,title').eq('author_id', userId)
      .order('updated_at', { ascending: false }).limit(1).maybeSingle();
    const message = {
      to: (tokens[0] as TokenRow).token,
      title: '글로 알림이 잘 도착했어요',
      body: book
        ? `「${book.title}」 오늘 한 줄만 이어 써 볼까요?`
        : '오늘 한 줄만 적어 볼까요? 새 작품은 한 줄이면 시작해요.',
      data: { path: book ? `/book/${book.id}` : '/(tabs)/create', kind: 'test' },
    };
    try {
      const tickets = await sendExpo([message]);
      const failed = tickets.find((t) => t.status === 'error');
      if (failed) {
        if (failed.details?.error === 'DeviceNotRegistered') {
          await db.from('push_tokens').update({ enabled: false }).eq('user_id', userId);
        }
        return json({ ok: false, error: failed.message ?? '발송하지 못했어요.', detail: failed.details }, 502);
      }
      await db.from('notification_queue').insert({
        user_id: userId, kind: 'test', title: message.title, body: message.body,
        data: message.data, sent_at: new Date().toISOString(), dedupe_key: `test:${userId}:${Date.now()}`,
      });
      return json({ ok: true, sent: 1, token_count: tokens?.length ?? 0 });
    } catch (e) {
      return json({ ok: false, error: e instanceof Error ? e.message : '발송하지 못했어요.' }, 502);
    }
  }

  // -------------------------------------------------- 대상 모으기
  let tokenQuery = db.from('push_tokens').select('*').eq('enabled', true);
  if (userId) tokenQuery = tokenQuery.eq('user_id', userId);
  const { data: tokenRows, error: tokenError } = await tokenQuery.limit(500);
  if (tokenError) return json({ error: tokenError.message }, 500);
  const tokens = (tokenRows ?? []) as TokenRow[];
  if (!tokens.length) return json({ ok: true, sent: 0, reason: 'no_tokens' });

  const userIds = [...new Set(tokens.map((t) => t.user_id))].slice(0, MAX_USERS_PER_RUN);
  const { data: bookRows } = await db.from('books')
    .select('id,author_id,title,genre,status,goal_chapters,one_liner,updated_at')
    .in('author_id', userIds).order('updated_at', { ascending: false });
  const books = (bookRows ?? []) as (BookRow & { author_id: string })[];
  const bookIds = books.map((b) => b.id);
  if (!bookIds.length) return json({ ok: true, sent: 0, reason: 'no_books' });

  const [{ data: chapterRows }, { data: answerRows }] = await Promise.all([
    db.from('chapters').select('book_id,no,title,content,updated_at').in('book_id', bookIds).order('no'),
    db.from('interview_answers').select('book_id,question,answer,created_at')
      .in('book_id', bookIds).order('created_at', { ascending: false }).limit(200),
  ]);
  const chapters = (chapterRows ?? []) as ChapterRow[];
  const answers = (answerRows ?? []) as AnswerRow[];
  const recent = chapters.filter((c) => new Date(c.updated_at).getTime() >= Date.now() - 7 * 86400000);
  const chaptersByBook: Record<string, ChapterRow[]> = {};
  for (const c of chapters) (chaptersByBook[c.book_id] ??= []).push(c);
  const lastAnswer = (bookId: string) => answers.find((a) => a.book_id === bookId);
  const weekCount: Record<string, number> = {};
  for (const c of recent) if (c.content?.trim()) weekCount[c.book_id] = (weekCount[c.book_id] ?? 0) + 1;

  const now = new Date();
  const hour = kstHour(now);
  const sunday = kstWeekday(now) === 0;
  const today = kstDate(now);

  // 오늘 이미 보낸 수(사람당 하루 상한)
  const { data: sentToday } = await db.from('notification_queue')
    .select('user_id').eq('kind', 'chapter')
    .gte('sent_at', `${today}T00:00:00+09:00`);
  const sentCount: Record<string, number> = {};
  for (const r of (sentToday ?? []) as { user_id: string }[]) sentCount[r.user_id] = (sentCount[r.user_id] ?? 0) + 1;

  const jobs: Job[] = [];
  const missing: string[] = [];
  const explain: Record<string, unknown>[] = [];
  let aiBudget = userIds.length <= 10;

  for (const token of tokens) {
    if (!userIds.includes(token.user_id)) continue;
    const mine = books.filter((b) => b.author_id === token.user_id);
    if (!mine.length) { missing.push(token.user_id); continue; }
    // 아직 쓰는 중인 책만 알린다(완성·공개한 책은 마무리된 일이다).
    const book = mine.find((b) => b.status === 'writing');
    if (!book) { missing.push(token.user_id); continue; }
    const chs = (chaptersByBook[book.id] ?? []).filter((c) => c.content.trim()).sort((a, b) => a.no - b.no);
    const last = chs.slice(-1)[0];
    if (!last) { missing.push(token.user_id); continue; }
    const quiet = (now.getTime() - new Date(last.updated_at).getTime()) / 3600000;
    if (mode === 'dry') {
      explain.push({
        user: token.user_id.slice(0, 8), book: book.id.slice(0, 8), status: book.status,
        tokenHour: token.hour, hour, lastNo: last.no, quietHours: Math.round(quiet),
        sentToday: sentCount[token.user_id] ?? 0, chapter: token.chapter,
      });
    }

    // 1) 이어쓰기 한 줄 질문 — 하루 한 번, 설정한 시각에
    if (token.chapter && hour === token.hour && (sentCount[token.user_id] ?? 0) < dailyCap) {
      const lastWrite = new Date(last.updated_at).getTime();
      const quietHours = (now.getTime() - lastWrite) / 3600000;
      if (lastWrite < now.getTime() && quietHours >= 6) {
        jobs.push(await chapterJob(token, book, last, lastAnswer(book.id), aiBudget));
        aiBudget = false;
      }
    }

    // 2) 마일스톤 — 25·50·75%, 한 단계에 한 번
    if (token.milestone && hour === token.hour) {
      const total = Math.max(book.goal_chapters ?? 0, chs.length, 1);
      const pct = Math.min(100, Math.round((chs.length / total) * 100));
      if (MILESTONES.some((m) => pct >= m) && pct < 100) {
        jobs.push(milestoneJob(token, book, chs.length, total, pct));
      }
    }

    // 3) 주간 회고 — 일요일 저녁
    if (token.weekly && sunday && hour === token.hour && (weekCount[book.id] ?? 0) > 0) {
      const weekChs = chs.filter((c) => new Date(c.updated_at).getTime() >= now.getTime() - 7 * 86400000);
      if (weekChs.length) jobs.push(weeklyJob(token, book, weekChs, lastAnswer(book.id)));
    }
  }

  // 점검 모드: 보낼 것이 없어도 왜 없는지 함께 돌려준다.
  if (mode === 'dry') {
    return json({
      ok: true, dry: true, hour, sunday, users: userIds.length, missing, explain,
      messages: jobs.map((j) => ({ kind: j.kind, to: `${j.token.token.slice(0, 18)}…`, title: j.title, body: j.body, dedupe_key: j.dedupe_key })),
    });
  }

  if (!jobs.length) {
    return json({ ok: true, sent: 0, reason: 'nothing_due', hour, sunday, users: userIds.length, missing });
  }

  // 중복 방지 키로 큐에 넣고, 새로 들어간 것만 보낸다.
  let sent = 0;
  const errors: string[] = [];
  for (const job of jobs) {
    const { data: row, error } = await db.from('notification_queue').insert({
      user_id: job.user_id, book_id: job.book_id, kind: job.kind,
      title: job.title, body: job.body, data: job.data, dedupe_key: job.dedupe_key,
    }).select('id').maybeSingle();
    if (error) {
      if (!String(error.message).includes('duplicate')) errors.push(`queue: ${error.message}`);
      continue;
    }
    if (!row) continue;
    try {
      const tickets = await sendExpo([{ to: job.token.token, title: job.title, body: job.body, data: job.data }]);
      const failed = tickets.find((t) => t.status === 'error');
      if (failed) throw new Error(failed.message ?? failed.details?.error ?? 'send failed');
      await db.from('notification_queue').update({ sent_at: new Date().toISOString() }).eq('id', row.id);
      await db.from('push_tokens').update({ last_sent_at: new Date().toISOString() }).eq('id', job.token.id);
      sent += 1;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await db.from('notification_queue').update({ error: message }).eq('id', row.id);
      if (message.includes('DeviceNotRegistered')) {
        await db.from('push_tokens').update({ enabled: false }).eq('id', job.token.id);
      }
      errors.push(message);
    }
  }

  return json({ ok: true, sent, candidates: jobs.length, errors: errors.slice(0, 5), hour, sunday });
});
