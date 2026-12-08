// 소설 설정 시트 — 세계관·등장인물·떡밥. books.novel_sheet에 저장되고
// 매 장 프롬프트에 그대로 들어가 20장을 넘어도 설정이 흔들리지 않게 한다.
export type SheetCharacter = { name: string; role: string; want: string; speech: string };
export type SheetThread = { text: string; status: 'open' | 'paid'; planted: string };
export type NovelSheet = {
  world?: string;
  characters?: SheetCharacter[];
  threads?: SheetThread[];
  notes?: string;
};

export const emptySheet = (): NovelSheet => ({ world: '', characters: [], threads: [], notes: '' });

export const normalizeSheet = (raw: unknown): NovelSheet => {
  const s = (raw ?? {}) as NovelSheet;
  return {
    world: typeof s.world === 'string' ? s.world : '',
    notes: typeof s.notes === 'string' ? s.notes : '',
    characters: (Array.isArray(s.characters) ? s.characters : []).map((c) => ({
      name: String(c?.name ?? ''),
      role: String(c?.role ?? ''),
      want: String(c?.want ?? ''),
      speech: String(c?.speech ?? ''),
    })),
    threads: (Array.isArray(s.threads) ? s.threads : []).map((t) => ({
      text: String(t?.text ?? ''),
      status: t?.status === 'paid' ? 'paid' : 'open',
      planted: String(t?.planted ?? ''),
    })),
  };
};

export const sheetSummary = (raw: unknown) => {
  const s = normalizeSheet(raw);
  const open = (s.threads ?? []).filter((t) => t.status === 'open' && t.text.trim()).length;
  const people = (s.characters ?? []).filter((c) => c.name.trim()).length;
  if (!people && !open && !s.world?.trim()) return null;
  return `인물 ${people} · 미회수 떡밥 ${open}`;
};
