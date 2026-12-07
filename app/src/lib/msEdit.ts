// 원고 화면(책 한 권 = 한 흐름) 도우미.
// DB에는 지금처럼 장별로 저장하고, 화면에서만 이어 보여 준다. 장 번호(no)는 (book_id, no) 유일이라
// 번호를 밀 때는 큰 번호부터 바꾼다.
import { supabase } from './supabase';

export type MsChapter = { id: string; no: number; title: string; content: string; author_retention: number };

export const splitParagraphs = (content: string) =>
  content
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

export const joinParagraphs = (paras: string[]) => paras.map((p) => p.trim()).filter(Boolean).join('\n\n');

export const charCount = (t: string) => t.replace(/\s/g, '').length;

// 한 장이 이보다 길면 나누기를 제안한다(단행본 한 장이 보통 이 정도 안팎).
export const LONG_CHAPTER = 2500;

async function check<T extends { error: { message: string } | null }>(p: PromiseLike<T>): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(r.error.message);
  return r;
}

export async function saveChapter(id: string, patch: { title?: string; content?: string }) {
  await check(supabase.from('chapters').update(patch).eq('id', id));
}

/** afterNo 뒤에 새 장을 끼워 넣는다. 뒤쪽 장 번호를 하나씩 민다. */
export async function insertChapterAfter(bookId: string, chapters: MsChapter[], afterNo: number, title: string, content = '') {
  const later = chapters.filter((c) => c.no > afterNo).sort((a, b) => b.no - a.no);
  for (const c of later) await check(supabase.from('chapters').update({ no: c.no + 1 }).eq('id', c.id));
  const r = await check(
    supabase.from('chapters').insert({ book_id: bookId, no: afterNo + 1, title, content, source: 'author' }).select('id').single(),
  );
  return (r.data as { id: string }).id;
}

/** 문단 index부터 끝까지를 떼어 바로 다음 장으로 옮긴다(여기서 새 장 시작). */
export async function splitChapterAt(bookId: string, chapters: MsChapter[], ch: MsChapter, paraIndex: number, newTitle: string) {
  const paras = splitParagraphs(ch.content);
  if (paraIndex <= 0 || paraIndex >= paras.length) throw new Error('나눌 자리가 없어요.');
  await saveChapter(ch.id, { content: joinParagraphs(paras.slice(0, paraIndex)) });
  await insertChapterAfter(bookId, chapters, ch.no, newTitle, joinParagraphs(paras.slice(paraIndex)));
}

/** 긴 장의 가운데쯤 문단 경계를 찾는다(나누기 제안). */
export function splitSuggestion(ch: MsChapter): number | null {
  if (charCount(ch.content) < LONG_CHAPTER) return null;
  const paras = splitParagraphs(ch.content);
  if (paras.length < 2) return null;
  const half = charCount(ch.content) / 2;
  let acc = 0;
  let best = 1;
  let bestGap = Infinity;
  paras.forEach((p, i) => {
    if (i > 0) {
      const gap = Math.abs(acc - half);
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    }
    acc += charCount(p);
  });
  return best;
}

/** 두 장의 순서를 바꾼다(임시 번호를 거쳐 유일 조건을 피한다). */
export async function swapChapters(a: MsChapter, b: MsChapter) {
  await check(supabase.from('chapters').update({ no: -1 }).eq('id', a.id));
  await check(supabase.from('chapters').update({ no: a.no }).eq('id', b.id));
  await check(supabase.from('chapters').update({ no: b.no }).eq('id', a.id));
}

/** 장을 지우고 뒤쪽 번호를 당긴다. */
export async function deleteChapter(chapters: MsChapter[], ch: MsChapter) {
  await check(supabase.from('chapters').delete().eq('id', ch.id));
  const later = chapters.filter((c) => c.no > ch.no).sort((a, b) => a.no - b.no);
  for (const c of later) await check(supabase.from('chapters').update({ no: c.no - 1 }).eq('id', c.id));
}
