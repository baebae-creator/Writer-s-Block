// 편지 전용 흐름의 자료 — 받는 사람·말투·둘만 아는 재료.
// 책(books.letter_profile)에 그대로 저장되고, 편지 프롬프트의 유일한 재료가 된다.
export type LetterTone = 'banmal' | 'jondae';
export type LetterRelation = 'lover' | 'parent' | 'friend' | 'other';

export type LetterProfile = {
  relation?: LetterRelation;
  relationLabel?: string;
  recipient?: string; // 호칭 (예: 지우, 엄마)
  nickname?: string; // 애칭
  tone?: LetterTone;
  purpose?: string;
  occasion?: string;
  places?: string;
  habits?: string;
  gratitude?: string;
  apology?: string;
  unsaid?: string;
  length?: 'short' | 'normal';
  customTitle?: string;
};

// 1순위 연인, 2순위 부모님. 그 뒤 친구·기타.
export const RELATIONS: { key: LetterRelation; label: string; hint: string; placeholder: string }[] = [
  { key: 'lover', label: '연인', hint: '가장 자주 쓰는 편지', placeholder: '예: 지우, 자기' },
  { key: 'parent', label: '부모님', hint: '말 못 했던 것', placeholder: '예: 엄마, 아빠' },
  { key: 'friend', label: '친구', hint: '오래된 사이', placeholder: '예: 민호' },
  { key: 'other', label: '기타', hint: '그 밖의 사람', placeholder: '예: 선생님' },
];

export const PURPOSES = ['고마움', '미안함', '사랑', '안부', '응원', '생일·기념일'];

export const relationLabel = (key?: string) => RELATIONS.find((r) => r.key === key)?.label ?? '그 사람';

export const whoOf = (p: LetterProfile | null | undefined) =>
  (p?.recipient || p?.nickname || '그대').trim().slice(0, 20);

// 편지 재료 폼: 비워도 되는 것만. 비우면 AI가 그 장면을 지어내지 않고 생략한다.
export const LETTER_FIELDS: { key: keyof LetterProfile; label: string; placeholder: string }[] = [
  {
    key: 'places',
    label: '둘만 아는 장소나 사건',
    placeholder: '예: 매주 목요일 그 골목 포차, 작년 첫눈 오던 날 버스 정류장',
  },
  {
    key: 'habits',
    label: '그 사람의 작은 습관·말투',
    placeholder: '예: 웃기 전에 꼭 한 번 “아 진짜”라고 말함. 손톱을 자꾸 뜯음',
  },
  {
    key: 'gratitude',
    label: '고마웠던 순간',
    placeholder: '예: 내가 아무 말도 안 했는데 새벽에 라면을 끓여 준 날',
  },
  {
    key: 'apology',
    label: '미안했던 순간',
    placeholder: '예: 약속 시간에 한 시간 늦었는데 변명만 했던 날',
  },
  {
    key: 'unsaid',
    label: '쑥스러워서 못 했던 말',
    placeholder: '예: 사실 그때 나도 무서웠다고',
  },
];
