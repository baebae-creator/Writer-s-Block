// 분량 고르기 — 짧게(1~2) / 중간(4~5) / 길게(20).
// 가사는 파트, 시는 편, 나머지는 장으로 부른다. 가사는 20파트가 없으므로 '길게'를 감춘다.
export type LengthKey = 'short' | 'mid' | 'long';
export type LengthGroup = { key: LengthKey; label: string; sub: string; counts: number[] };

export const unitOf = (genre: string) => (genre === 'lyrics' ? '파트' : genre === 'poetry' ? '편' : '장');

export const countPhrase = (genre: string, count: number) => {
  const unit = unitOf(genre);
  return genre === 'poetry' ? `시 ${count}편` : `${count}${unit}`;
};

export const countObject = (genre: string, count: number) => {
  const phrase = countPhrase(genre, count);
  const last = (phrase.split(' ').pop() ?? phrase).slice(-1);
  const code = last.charCodeAt(0);
  const batchim = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
  return `${phrase}${batchim ? '을' : '를'}`;
};

export const lengthGroups = (genre: string): LengthGroup[] => {
  const unit = unitOf(genre);
  const shortSub = genre === 'lyrics' ? `1~2파트 · 스케치` : genre === 'poetry' ? `1~2편 · 짧게` : `1~2${unit} · 가볍게`;
  const midSub = genre === 'lyrics' ? `4~5파트 · 한 곡` : genre === 'poetry' ? `4~5편 · 연작` : `4~5${unit} · 단편`;
  const groups: LengthGroup[] = [
    { key: 'short', label: '짧게', sub: shortSub, counts: [1, 2] },
    { key: 'mid', label: '중간', sub: midSub, counts: [4, 5] },
  ];
  if (genre !== 'lyrics') groups.push({ key: 'long', label: '길게', sub: genre === 'poetry' ? '20편 · 시집' : `20${unit} · 한 권`, counts: [20] });
  return groups;
};

export const groupOf = (genre: string, count: number): LengthKey =>
  lengthGroups(genre).find((g) => g.counts.includes(count))?.key ?? 'mid';

// 고른 분량을 한 줄로: "4장 · 단편"
export const lengthSummary = (genre: string, count: number) => {
  const unit = unitOf(genre);
  return genre === 'poetry' ? `시 ${count}편` : `${count}${unit}`;
};

// 새 흐름: 장수를 묻지 않는다. 적은 글의 길이로 시작 분량을 정한다(나중에 원고 화면에서 늘리고 나눈다).
// 짧은 메모 한 줄을 20장으로 쪼개는 일이 없게, 시작은 3~5장 안에서만 고른다.
export const autoCount = (genre: string, text: string) => {
  if (genre === 'lyrics') return 4;
  if (genre === 'poetry') return 5;
  const n = text.replace(/\s/g, '').length;
  if (n < 200) return 3;
  if (n < 800) return 4;
  return 5;
};
