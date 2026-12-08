// AI 라우터(Edge Function 'ai') 호출. 모델 선택·한도·기록은 서버가 한다.
import type { MaterialType } from './genreData';
import type { Question } from './interviewBank';
import type { NovelSheet } from './novelSheet';
import { supabase } from './supabase';

export type InterviewStep = {
  stage: { name: string; purpose: string } | null;
  questions: Question[];
  follow_up: { id: string; text: string; generation_id: string | null; model: string } | null;
  progress: { answered: number; total: number };
  done: boolean;
  ai: 'on' | 'off';
};

export type WritingHelp = { output: string; generation_id: string | null; model: string; notice?: string };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('ai', { body });
  if (error) {
    // 서버가 돌려준 코드(안전 정책·AI 한도)를 살려서 던진다(앱이 그대로 안내한다).
    const coded = await codeFrom(error);
    if (coded) throw coded;
    throw new Error(error.message ?? 'AI 요청에 실패했습니다.');
  }
  if (data?.error) {
    const e = new Error(data.error) as Error & { code?: string };
    if (data.code) e.code = data.code;
    throw e;
  }
  return data as T;
}

/** 서버가 안전 정책으로 막았는지(민감한 단어를 순화해 다시 시도하면 된다). */
export const isSafetyBlockedError = (e: unknown): boolean =>
  !!e && typeof e === 'object' && (e as { code?: string }).code === 'safety_blocked';

/** 오늘 AI 글쓰기 한도(서버 AI_DAILY_LIMIT)에 닿았는지. */
export const isAiLimitError = (e: unknown): boolean =>
  !!e && typeof e === 'object' && (e as { code?: string }).code === 'ai_daily_limit';

/** functions.invoke가 non-2xx를 돌려줄 때 본문의 code·error를 읽어 전용 오류로 바꾼다. */
async function codeFrom(error: unknown): Promise<(Error & { code: string }) | null> {
  const ctx = (error as { context?: Response }).context;
  if (!ctx || typeof ctx.clone !== 'function') return null;
  try {
    const payload = (await ctx.clone().json()) as { code?: string; error?: string };
    if (!payload?.code) return null;
    const e = new Error(payload.error ?? 'AI 요청에 실패했습니다.') as Error & { code: string };
    e.code = payload.code;
    return e;
  } catch {
    return null;
  }
}

export const nextInterviewStep = (bookId: string) =>
  call<InterviewStep>({ mode: 'interview', book_id: bookId });

// 관심법 인터뷰: 한 번에 질문 하나. 답장을 보내면 그 답을 읽고 다음 질문 하나를 만든다.
export type TalkQuestion = { id: string; no: number; text: string; focus: string; generation_id?: string | null; model?: string };
export type TalkStep = {
  question: TalkQuestion | null;
  progress: { answered: number; target: number };
  done: boolean;
  ai: 'on' | 'off';
  closing?: string;
  notice?: string;
};

export const talkStep = (
  bookId: string,
  options: { answer?: string; questionId?: string; question?: string; more?: boolean } = {},
) =>
  call<TalkStep>({
    mode: 'talk',
    book_id: bookId,
    answer: options.answer,
    question_id: options.questionId,
    question: options.question,
    more: options.more,
  });

// 편지: 인터뷰에서 모은 실제 기억만으로 한 통을 쓴다(상투적 AI 문구 금지).
export type LetterResult = {
  content: string;
  title: string;
  chapter_no: number;
  model: string;
  saved: boolean;
  notice?: string;
  ai: 'on' | 'off';
};

export const writeLetter = (bookId: string) =>
  call<LetterResult>({ mode: 'letter', book_id: bookId });

export const writingHelp = (bookId: string, mode: 'coach' | 'continue' | 'polish', text: string, chapterId?: string) =>
  call<WritingHelp>({ mode, book_id: bookId, text, chapter_id: chapterId });

// 원고 화면의 문단 도구. 결과는 '바꿔 넣을 문단 하나'만 돌아온다(목록·설명 없이).
// para_polish 다듬기, para_expand 늘리기, para_rewrite 다시 쓰기, para_continue 이어 쓰기(다음 문단 하나).
export type ParagraphAction = 'para_polish' | 'para_expand' | 'para_rewrite' | 'para_continue';

export const paragraphHelp = (bookId: string, action: ParagraphAction, text: string, chapterId: string, context = '') =>
  call<WritingHelp>({ mode: action, book_id: bookId, text, chapter_id: chapterId, context });

// 방금 쓴 부분 다듬기: 전체를 다시 쓰지 않고, 지시가 닿은 부분만 고친 수정본을 받는다.
export const reviseText = (bookId: string, chapterId: string | undefined, text: string, instruction: string) =>
  call<WritingHelp>({ mode: 'revise', book_id: bookId, chapter_id: chapterId, text, direction: instruction });

export type DraftCard = { type: MaterialType; title: string; content: string; tags: string[]; source: string };

export const extractMaterials = (bookId: string) =>
  call<{ cards: DraftCard[]; generation_id: string | null; model: string; notice?: string }>({
    mode: 'material',
    book_id: bookId,
  });

// 한 방에 책 한 권: 제목·부제·표지·장들을 서버가 만들고 저장한다.
// 20장처럼 길면 서버가 한 번에 다 쓰지 못하므로, 앱이 4장씩 나눠 부른다(start_chapter로 이어 받는다).
export type OneShotChapter = { no: number; title: string; summary: string; content: string };
export type BookOutline = { title: string; summary: string }[];
export type OneShotResult = {
  title: string;
  subtitle: string;
  logline: string;
  chapters: OneShotChapter[];
  outline?: BookOutline;
  cover?: { style: string; primary: string; secondary: string };
  written?: number;
  last_no?: number;
  total?: number;
  next_start?: number | null;
  model: string;
  saved: boolean;
  notice?: string;
  ai: 'on' | 'off';
};

type BookMeta = { title: string; subtitle: string; logline: string };

export const oneShotBook = (
  bookId: string,
  text: string,
  genre: string,
  options: {
    chapterCount?: number;
    stylePrompt?: string;
    startChapter?: number;
    batchSize?: number;
    outline?: BookOutline;
    bookMeta?: BookMeta;
    source?: 'talk'; // 관심법 인터뷰 대화를 재료로 엮을 때(서버가 대화 전체를 읽어 장면으로 다시 짓는다)
  } = {},
) =>
  call<OneShotResult>({
    mode: 'one_shot',
    source: options.source,
    book_id: bookId,
    text,
    genre,
    chapter_count: options.chapterCount,
    style_prompt: options.stylePrompt,
    start_chapter: options.startChapter,
    batch_size: options.batchSize,
    outline: options.outline,
    book_meta: options.bookMeta,
  });

// 이미 쓴 작품 이어 쓰기: 마지막 장 뒤에 새 장을 붙인다(말투·시점은 서버가 앞 장에서 맞춘다).
export const continueBook = (
  bookId: string,
  options: {
    addCount: number;
    direction?: string;
    genre?: string;
    startChapter?: number;
    totalNo?: number;
    batchSize?: number;
    outline?: BookOutline;
  },
) =>
  call<OneShotResult>({
    mode: 'continue_book',
    book_id: bookId,
    chapter_count: options.addCount,
    direction: options.direction,
    genre: options.genre,
    start_chapter: options.startChapter,
    total_no: options.totalNo,
    batch_size: options.batchSize,
    outline: options.outline,
  });

// 목차만 먼저 짜기: 긴 글은 장 본문을 한꺼번에 쓰지 않고, 제목·한 줄 줄거리만 받아 함께 다듬는다.
export type TocChapter = { no: number; title: string; summary: string };
export type TocPlan = {
  title: string;
  subtitle: string;
  logline: string;
  chapters: TocChapter[];
  count: number;
  model: string;
  saved: boolean;
  notice?: string;
  ai: 'on' | 'off';
};

export const planToc = (
  bookId: string,
  text: string,
  genre: string,
  options: { chapterCount: number; stylePrompt?: string; feedback?: string },
) =>
  call<TocPlan>({
    mode: 'plan_toc',
    book_id: bookId,
    text,
    genre,
    chapter_count: options.chapterCount,
    style_prompt: options.stylePrompt,
    direction: options.feedback,
  });

// 목차에서 한 장만 쓴다. 앞 장들의 문체 지문과 마지막 장 끝부분을 그대로 이어받는다.
export type ChapterWrite = {
  chapter: { no: number; title: string; summary: string; content: string } | null;
  written: number;
  total: number;
  next_no: number | null;
  next_title?: string | null;
  done: boolean;
  model: string;
  ai: 'on' | 'off';
  notice?: string;
  sheet?: NovelSheet | null;
};

export const writeChapter = (
  bookId: string,
  chapterNo: number,
  options: { stylePrompt?: string; direction?: string } = {},
) =>
  call<ChapterWrite>({
    mode: 'write_chapter',
    book_id: bookId,
    chapter_no: chapterNo,
    style_prompt: options.stylePrompt,
    direction: options.direction,
  });

export type WriteProgress = { written: number; total: number; writing?: [number, number]; title?: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const BATCH = 4;

// 한 묶음(최대 5장)씩 부르며 끝까지 쓴다. 중간에 실패해도 이미 저장된 장은 남고,
// next_start가 가리키는 장부터 다시 부른다. 두 번 연속 진전이 없으면 멈추고 지금까지를 돌려준다.
async function runBatches(
  total: number,
  callOnce: (state: { start?: number; outline?: BookOutline; meta?: BookMeta }) => Promise<OneShotResult>,
  onProgress?: (p: WriteProgress) => void,
  offset = 0,
): Promise<OneShotResult & { written: number; first_no?: number }> {
  let start: number | undefined;
  let outline: BookOutline | undefined;
  let meta: BookMeta | undefined;
  let last: OneShotResult | null = null;
  let written = 0;
  let firstNo: number | undefined;
  let notice: string | undefined;
  let saved = false;
  let model = 'rule-based';
  let stall = 0;

  for (let guard = 0; guard < 10; guard++) {
    let res: OneShotResult | null = null;
    for (let attempt = 0; attempt < 2 && !res; attempt++) {
      try {
        res = await callOnce({ start, outline, meta });
      } catch (e) {
        if (attempt === 1) throw e;
        await sleep(2500);
      }
    }
    if (!res) break;
    last = res;
    if (res.outline?.length) outline = res.outline;
    if (res.title) meta = { title: res.title, subtitle: res.subtitle, logline: res.logline };
    if (res.model) model = res.model;
    if (res.notice) notice = res.notice;
    saved = saved || res.saved;
    if (firstNo === undefined && res.chapters.length) firstNo = res.chapters[0].no;

    const before = written;
    const bookWritten = typeof res.written === 'number' ? res.written : written + offset + res.chapters.length;
    written = Math.max(0, bookWritten - offset);
    const from = written + 1;
    onProgress?.({
      written,
      total,
      writing: written < total ? [from, Math.min(total, from + BATCH - 1)] : undefined,
      title: res.chapters[res.chapters.length - 1]?.title,
    });

    if (res.next_start == null) break;
    if (written <= before) stall += 1; else stall = 0;
    if (stall >= 2) break;
    start = res.next_start;
    // 무료 등급은 연속 호출에 429를 낸다. 다음 묶음을 부르기 전에 숨을 잠깐 돌린다.
    await sleep(1200);
  }

  return {
    ...(last ?? { title: '', subtitle: '', logline: '', model: 'rule-based', saved: false, ai: 'on' as const }),
    chapters: last?.chapters ?? [],
    outline,
    written,
    model,
    saved,
    notice,
    first_no: firstNo,
  };
}

// 새 작품을 고른 장수만큼 쓴다(앱이 나눠 부른다).
export const writeNewBook = (
  bookId: string,
  text: string,
  genre: string,
  options: { count: number; stylePrompt?: string; source?: 'talk'; onProgress?: (p: WriteProgress) => void },
) =>
  runBatches(
    options.count,
    ({ start, outline, meta }) =>
      oneShotBook(bookId, text, genre, {
        chapterCount: options.count,
        stylePrompt: options.stylePrompt,
        source: options.source,
        startChapter: start ?? 1,
        batchSize: BATCH,
        outline,
        bookMeta: meta,
      }),
    options.onProgress,
  );

// 이미 쓴 작품에 새 장을 더한다(앱이 나눠 부른다).
// 이 작업이 더할 마지막 장 번호를 처음에 정해 매 요청에 같이 보낸다(서버가 묶음마다 다시 계산하면 어긋난다).
export const continueBookInBatches = (
  bookId: string,
  options: {
    addCount: number; direction?: string; genre?: string; existingCount?: number;
    onProgress?: (p: WriteProgress) => void;
  },
) => {
  const existing = options.existingCount ?? 0;
  const target = existing + options.addCount;
  return runBatches(
    options.addCount,
    ({ start, outline }) =>
      continueBook(bookId, {
        addCount: options.addCount,
        direction: options.direction,
        genre: options.genre,
        startChapter: start,
        totalNo: target,
        batchSize: BATCH,
        outline,
      }),
    options.onProgress,
    existing,
  );
};
