// 문체 조합 칩 — 처음 작품을 만들 때 '내 글'보다 먼저 문체를 고른다.
// 칩을 누르면 그 결이 스타일 프롬프트에 더해지고, 여러 개를 겹쳐 조합할 수 있다.
export type StylePreset = { key: string; label: string; text: string };

const TONE: StylePreset[] = [
  { key: 'calm', label: '담담한 수필', text: '담담한 수필 톤으로, 감정을 앞세우지 않고 사실과 장면을 먼저 쓴다' },
  { key: 'dry', label: '건조한 관찰', text: '건조한 관찰자의 시선으로, 형용사를 줄이고 보이는 것만 적는다' },
  { key: 'romantic', label: '낭만적', text: '낭만적인 결로, 빛과 온도 같은 감각을 살린다' },
  { key: 'satire', label: '풍자·블랙코미디', text: '풍자와 블랙코미디의 결로, 웃프게 비튼다' },
  { key: 'surreal', label: '초현실', text: '초현실적인 이미지로, 일상의 장면을 낯설게 비튼다' },
  { key: 'poetic', label: '시적 여백', text: '시적인 여백을 두고, 짧은 문장과 이미지로 남긴다' },
  { key: 'spoken', label: '구어체·대화', text: '구어체 대화를 섞어, 실제로 말하는 것처럼 쓴다' },
  { key: 'short', label: '짧은 호흡', text: '짧은 문장으로 호흡을 끊어 빠르게 읽힌다' },
];

const VIEW: StylePreset[] = [
  { key: 'first', label: '1인칭 고백', text: '1인칭으로, 내가 겪은 일처럼 고백한다' },
  { key: 'third', label: '3인칭 관찰', text: '3인칭 관찰자 시점으로, 인물을 밖에서 바라본다' },
  { key: 'present', label: '현재형', text: '현재형으로 쓴다' },
  { key: 'plain', label: '쉬운 말', text: '어려운 말 없이 중학생도 읽는 쉬운 말로 쓴다' },
];

const LYRICS: StylePreset[] = [
  { key: 'ly-rhyme', label: '행 끝 라임', text: '행 끝 소리를 규칙적으로 맞춘 각운 중심으로 쓴다' },
  { key: 'ly-hook', label: '중독성 후렴', text: '한 줄을 훅으로 삼아 후렴에서 반복한다' },
  { key: 'ly-dawn', label: '새벽 감성', text: '새벽의 감성으로, 조용하고 쓸쓸하게 쓴다' },
  { key: 'ly-boom', label: '붐뱁 라임', text: '타이트한 붐뱁 리듬으로, 라임을 촘촘히 깐다' },
  { key: 'ly-talk', label: '말하듯', text: '말하듯 자연스러운 구어로 쓴다' },
  { key: 'ly-short', label: '짧은 행', text: '한 행을 8음절 안팎으로 짧게 끊는다' },
];

const LETTER: StylePreset[] = [
  { key: 'lt-warm', label: '다정한 말투', text: '다정하고 천천히 말하듯 쓴다. 상대를 탓하지 않고 내 마음을 먼저 적는다' },
  { key: 'lt-formal', label: '격식 있는 편지', text: '격식을 갖춘 편지체로, 존중하는 말투를 유지한다' },
  { key: 'lt-quiet', label: '담담한 안부', text: '안부를 묻는 담담한 말로 시작해, 감정은 사건 뒤에 조용히 놓는다' },
  { key: 'lt-hand', label: '손편지체', text: '짧은 문장과 말하듯 끊는 호흡으로, 종이에 직접 쓴 손편지처럼 쓴다' },
  { key: 'lt-miss', label: '그리움', text: '그리움을 앞세우되 과장하지 않고, 그때의 장면과 지금의 거리로 보여 준다' },
  { key: 'lt-sorry', label: '사과와 고백', text: '변명을 줄이고 미안했던 일을 구체적으로 적는다. 상대의 입장을 먼저 헤아린다' },
  { key: 'lt-future', label: '미래의 나에게', text: '미래의 나에게 말을 건네듯, 지금의 선택과 두려움을 솔직하게 적는다' },
  { key: 'lt-unsent', label: '보내지 못한 편지', text: '끝내 보내지 못할 편지처럼, 전하지 못한 말을 있는 그대로 남긴다' },
];

const POETRY: StylePreset[] = [
  { key: 'po-image', label: '이미지 중심', text: '설명 대신 이미지로만 보여 준다' },
  { key: 'po-blank', label: '여백 많은', text: '행 사이를 넉넉히 비우고, 말을 줄인다' },
  { key: 'po-daily', label: '일상의 말', text: '일상에서 쓰는 쉽고 담백한 말로 쓴다' },
  { key: 'po-short', label: '짧은 행', text: '한 행을 짧게 끊어 호흡을 만든다' },
  { key: 'po-rhythm', label: '운율', text: '행 끝 소리를 반복해 운율을 만든다' },
  { key: 'po-quiet', label: '조용한 어조', text: '감정을 이름 붙이지 않고 조용히 남긴다' },
];

export function stylePresetsFor(genre: string): StylePreset[] {
  if (genre === 'lyrics') return [...LYRICS, ...VIEW.filter((p) => p.key !== 'third')];
  if (genre === 'letter') return [...LETTER, ...VIEW.filter((p) => p.key !== 'third')];
  if (genre === 'poetry') return [...POETRY, ...TONE.filter((p) => p.key === 'poetic' || p.key === 'dry')];
  if (genre === 'practical') {
    return [
      { key: 'pr-clear', label: '명확한 설명', text: '결론부터 말하고 근거를 붙인다' },
      { key: 'pr-example', label: '실제 사례', text: '실제로 해 본 사례와 숫자를 넣는다' },
      { key: 'pr-step', label: '단계별', text: '오늘 할 수 있는 일을 단계로 나눠 쓴다' },
      { key: 'pr-short', label: '짧은 호흡', text: '짧은 문장으로 끊어 읽기 쉽게 쓴다' },
      ...VIEW.filter((p) => p.key === 'plain'),
    ];
  }
  return [...TONE, ...VIEW];
}

// 고른 칩 + 직접 쓴 지시를 서버가 읽는 한 줄로 만든다.
export function composeStylePrompt(picked: string[], custom: string): string {
  return [picked.join(', '), custom.trim()].filter(Boolean).join(' / ').slice(0, 280);
}
