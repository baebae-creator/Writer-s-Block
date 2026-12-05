// 문체 라이브러리: 참고 작가 카드, 장르별 문체 프롬프트, AI 결과물 기록.
// 원칙: 저자 문체가 1순위. 참고 작가는 기법 태그로만 빌리고 이름으로 흉내 내지 않는다.
import { supabase } from './supabase';

export type StyleRef = {
  id: string;
  genre: string;
  author_name: string;
  country: string | null;
  era: string | null;
  region: 'domestic' | 'foreign';
  region_rank: number | null;
  copyright: 'public_domain' | 'copyrighted';
  technique_tags: string[];
  summary: string | null;
  total_score: number | null;
  score_status: 'estimated' | 'verified';
};

export type StylePrompt = {
  id: string;
  owner_id: string | null;
  genre: string;
  title: string;
  prompt: string;
  style_ref_ids: string[];
  version: number;
};

export type GenerationMode = 'coach' | 'continue' | 'polish' | 'draft' | 'interview' | 'material';
export type Outcome = 'accepted' | 'edited' | 'rejected';

export const MAX_REFS = 5;

export const USAGE_RULES = [
  '저자 문체 프로필이 항상 1순위다. 참고 기법은 구조·리듬 제안에만 쓴다.',
  "참고 작가의 이름을 대며 '○○처럼' 쓰지 않는다. 기법 태그만 빌린다.",
  '참고 작가의 문장을 인용하거나 흉내 내지 않는다.',
];

const REF_FIELDS =
  'id,genre,author_name,country,era,region,region_rank,copyright,technique_tags,summary,total_score,score_status';

export async function fetchStyleRefs(opts: {
  genre: string;
  region?: 'domestic' | 'foreign';
  query?: string;
  limit?: number;
}): Promise<StyleRef[]> {
  let q = supabase
    .from('style_refs')
    .select(REF_FIELDS)
    .eq('genre', opts.genre)
    .order('region_rank', { ascending: true })
    .limit(opts.limit ?? 50);
  if (opts.region) q = q.eq('region', opts.region);
  const query = opts.query?.trim();
  if (query) {
    // 이름 또는 기법 태그로 찾는다
    // PostgREST 필터 문법을 깨는 문자(쉼표·괄호·따옴표 등)는 지우고, 배열 값은 따옴표로 감싼다(공백 있는 기법명 대비)
    const safe = query.replace(/[,()%"\\{}*]/g, ' ').trim();
    if (safe) q = q.or(`author_name.ilike.*${safe}*,technique_tags.cs.{"${safe}"}`);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as StyleRef[];
}

export async function fetchRefsByIds(ids: string[]): Promise<StyleRef[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from('style_refs').select(REF_FIELDS).in('id', ids);
  if (error) throw error;
  return (data ?? []) as StyleRef[];
}

/** 장르의 시스템 기본 프롬프트 + 내 프롬프트(활성 버전만). */
export async function fetchPrompts(genre: string): Promise<StylePrompt[]> {
  const { data, error } = await supabase
    .from('style_prompts')
    .select('id,owner_id,genre,title,prompt,style_ref_ids,version')
    .eq('genre', genre)
    .eq('is_active', true)
    .order('owner_id', { ascending: true, nullsFirst: true })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as StylePrompt[];
}

/** 내 프롬프트 저장. 같은 장르·제목이 있으면 이전 버전을 끄고 버전을 올린다. */
export async function savePrompt(input: {
  genre: string;
  title: string;
  prompt: string;
  refIds: string[];
}): Promise<StylePrompt> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error('로그인이 필요합니다.');
  const { data: prev } = await supabase
    .from('style_prompts')
    .select('id,version')
    .eq('owner_id', uid)
    .eq('genre', input.genre)
    .eq('title', input.title.trim());
  const version = Math.max(0, ...(prev ?? []).map((p) => p.version)) + 1;
  if (prev?.length) {
    await supabase.from('style_prompts').update({ is_active: false }).in('id', prev.map((p) => p.id));
  }
  const { data, error } = await supabase
    .from('style_prompts')
    .insert({
      owner_id: uid,
      genre: input.genre,
      title: input.title.trim(),
      prompt: input.prompt.trim(),
      style_ref_ids: input.refIds.slice(0, MAX_REFS),
      version,
    })
    .select('id,owner_id,genre,title,prompt,style_ref_ids,version')
    .single();
  if (error) throw error;
  return data as StylePrompt;
}

export async function applyStyleToBook(bookId: string, promptId: string | null, refIds: string[]) {
  const { error } = await supabase
    .from('books')
    .update({ style_prompt_id: promptId, style_ref_ids: refIds.slice(0, MAX_REFS) })
    .eq('id', bookId);
  if (error) throw error;
}

/** AI 요청에 붙일 문체 지시문. 작가 이름은 넣지 않고 기법 태그만 넣는다. */
export function buildStyleInstruction(prompt: StylePrompt | null, refs: StyleRef[]): string {
  const techniques = [...new Set(refs.flatMap((r) => r.technique_tags))];
  return [
    prompt?.prompt ?? '',
    techniques.length ? `빌려 올 기법: ${techniques.join(', ')}` : '',
    ...USAGE_RULES,
  ]
    .filter(Boolean)
    .join('\n');
}

/** AI 결과물을 기록한다. 반환된 id로 저자의 반응을 updateOutcome에 남긴다. */
export async function logGeneration(input: {
  bookId: string;
  chapterId?: string | null;
  genre: string;
  mode: GenerationMode;
  outputText: string;
  inputText?: string | null;
  promptId: string | null;
  refIds: string[];
  promptSnapshot: string;
  model?: string | null;
  shareForImprovement?: boolean;
}): Promise<string> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error('로그인이 필요합니다.');
  const { data, error } = await supabase
    .from('ai_generations')
    .insert({
      user_id: uid,
      book_id: input.bookId,
      chapter_id: input.chapterId ?? null,
      genre: input.genre,
      mode: input.mode,
      style_prompt_id: input.promptId?.startsWith('default-') ? null : input.promptId,
      style_ref_ids: input.refIds,
      prompt_snapshot: input.promptSnapshot,
      input_text: input.inputText ?? null,
      output_text: input.outputText,
      model: input.model ?? null,
      share_for_improvement: input.shareForImprovement ?? false,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}

/** 최종본 중 AI 출력과 겹치는 비율(문장 단위 근사). 출판 MCP의 retention과 같은 생각. */
export const splitSentences = (t: string) =>
  t.split(/(?<=[.!?。])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

export function aiKeptRatio(aiText: string, finalText: string): number {
  const ai = new Set(splitSentences(aiText));
  const fin = splitSentences(finalText);
  const total = fin.reduce((n, s) => n + s.length, 0);
  if (!total) return 0;
  const kept = fin.filter((s) => ai.has(s)).reduce((n, s) => n + s.length, 0);
  return Math.round((kept / total) * 1000) / 1000;
}

export async function updateOutcome(input: {
  generationId: string;
  outcome: Outcome;
  aiText: string;
  finalText?: string;
  rating?: number;
}) {
  const aiKept =
    input.outcome === 'rejected' ? 0 : input.finalText ? aiKeptRatio(input.aiText, input.finalText) : 1;
  const { error } = await supabase
    .from('ai_generations')
    .update({
      outcome: input.outcome,
      final_text: input.finalText ?? null,
      author_retention: Math.round((1 - aiKept) * 10000) / 100, // % 단위
      rating: input.rating ?? null,
    })
    .eq('id', input.generationId);
  if (error) throw error;
}
