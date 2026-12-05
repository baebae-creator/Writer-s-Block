// AI 라우터(Edge Function 'ai') 호출. 모델 선택·한도·기록은 서버가 한다.
import type { MaterialType } from './genreData';
import type { Question } from './interviewBank';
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
  if (error) throw new Error(error.message ?? 'AI 요청에 실패했습니다.');
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export const nextInterviewStep = (bookId: string) =>
  call<InterviewStep>({ mode: 'interview', book_id: bookId });

export const writingHelp = (bookId: string, mode: 'coach' | 'continue' | 'polish', text: string, chapterId?: string) =>
  call<WritingHelp>({ mode, book_id: bookId, text, chapter_id: chapterId });

export type DraftCard = { type: MaterialType; title: string; content: string; tags: string[]; source: string };

export const extractMaterials = (bookId: string) =>
  call<{ cards: DraftCard[]; generation_id: string | null; model: string; notice?: string }>({
    mode: 'material',
    book_id: bookId,
  });

// 한 방에 책 한 권: 제목·부제·표지·네 장을 서버가 만들고 저장한다.
export type OneShotChapter = { no: number; title: string; summary: string; content: string };
export type OneShotResult = {
  title: string;
  subtitle: string;
  logline: string;
  chapters: OneShotChapter[];
  cover?: { style: string; primary: string; secondary: string };
  model: string;
  saved: boolean;
  notice?: string;
  ai: 'on' | 'off';
};

export const oneShotBook = (
  bookId: string,
  text: string,
  genre: string,
  options: { chapterCount?: number; stylePrompt?: string } = {},
) =>
  call<OneShotResult>({
    mode: 'one_shot',
    book_id: bookId,
    text,
    genre,
    chapter_count: options.chapterCount,
    style_prompt: options.stylePrompt,
  });
