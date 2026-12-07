// 한 방에 책 한 권(제목·부제·표지·1~20장)을 만드는 작가 + 이어 쓰기 지시문.
//
// 세 갈래로 쓴다.
// 1) aiPlanSystem·aiChapterSystem: AI(Claude 또는 Gemini)가 쓸 때 보내는 지시문.
//    설계도(제목·부제·장 제목)를 먼저 받고, 장마다 따로 450~700자를 쓴다. 장수는 1·2·4·5·20을 그대로 따른다.
// 2) aiContinue* / aiToneSystem: 이미 쓴 작품을 '같은 말투·같은 시점'으로 이어 쓰는 지시문.
//    앞 장 본문에서 문체 지문을 뽑아(aiToneSystem) 장마다 그 지문과 마지막 장의 문장을 함께 보낸다.
// 3) composeDraft(): 키가 없거나 AI가 실패했을 때 쓰는 규칙 기반 편집. 저자가 적은 문장을 그대로 살리고
//    장르별 뼈대 문장 사이에 놓아 장을 엮는다. 저자 문장 밖의 사건·인물·숫자를 지어내지 않는다.
//
// 이 파일은 Deno 전용 API를 쓰지 않는다(node에서 그대로 돌려 검사할 수 있게).

export type DraftChapter = { title: string; summary: string; content: string };
export type Draft = {
  title: string;
  subtitle: string;
  logline: string;
  chapters: DraftChapter[];
  coverStyle: string;
  primary: string;
  secondary: string;
};

// ---------------------------------------------------------------- 장르별 표지·이름
type Palette = [string, string];
const PALETTES: Record<string, Palette[]> = {
  essay: [['#F4EFE6', '#2E3A3F'], ['#E9EFE6', '#33402F'], ['#F6E7E1', '#5A3A31']],
  memoir: [['#2F3E46', '#E9E4D4'], ['#4A3F35', '#F3EBDD'], ['#1B3A4B', '#F0E8D8']],
  novel: [['#1F2A44', '#E8D9B5'], ['#3B1F2B', '#F2E6D8'], ['#0F3D3E', '#F1EDE4']],
  practical: [['#0B3C5D', '#F2F2F2'], ['#111111', '#F5C518'], ['#FFFFFF', '#C0392B']],
  travel: [['#1D4E89', '#F7F3E9'], ['#E07A5F', '#FFFFFF'], ['#264653', '#E9C46A']],
  letter: [['#F7F1E3', '#5A4632'], ['#EFE6D8', '#3D3A34'], ['#F2E8DC', '#7A4E3B']],
  philosophy: [['#1C1C1C', '#D9C9A3'], ['#2D2A26', '#EAE3D2'], ['#F0EDE6', '#1C1C1C']],
  children: [['#FFD166', '#073B4C'], ['#8ECAE6', '#023047'], ['#F4ACB7', '#5A189A']],
  poetry: [['#FFFFFF', '#222222'], ['#EDEBE6', '#3D3D3D'], ['#E6ECEF', '#2B3A45']],
  screenplay: [['#101418', '#E9E4DA'], ['#1B1B2F', '#F4C95D'], ['#2B2D42', '#EDF2F4']],
  lyrics: [['#111111', '#F5C518'], ['#1B1B2F', '#F4C95D'], ['#F2EFE6', '#1F1F1F']],
};
const COVER_STYLE: Record<string, string> = {
  novel: 'classic', memoir: 'classic', practical: 'bold', screenplay: 'bold',
  travel: 'gradient', children: 'gradient', poetry: 'poetry', lyrics: 'bold', letter: 'minimal',
};
const GENRE_LABEL: Record<string, string> = {
  essay: '에세이', memoir: '회고록', novel: '소설', poetry: '시', travel: '여행기',
  practical: '실용서', philosophy: '철학', children: '동화', screenplay: '시나리오', lyrics: '작사·가사',
  letter: '편지',
};

export const genreLabel = (genre: string) => GENRE_LABEL[genre] ?? '에세이';

// ---------------------------------------------------------------- 장르별 뼈대
type Frame = { title: string; lead: string[]; ask: string[]; body: string[]; close: string[] };

const ESSAY: Frame[] = [
  {
    title: '그 일이 있던 자리',
    lead: [
      '이야기는 늘 문장 하나에서 시작된다. 그 문장을 오래 들여다보면 문장 뒤에 서 있던 하루가 따라 나온다. 그날의 공기와 누군가의 목소리, 내가 삼킨 말이 한꺼번에 돌아온다.',
      '먼저 그 자리부터 적는다. 잘 정리된 설명보다 그때 눈에 들어온 것 하나가 더 정확할 때가 있다. 기억은 늘 사소한 것부터 남긴다.',
    ],
    ask: [
      '그 자리를 다시 세워 보면 순서가 먼저 떠오른다. 무엇이 먼저였는지, 무엇이 나중이었는지. 기억은 그 순서를 오래 붙잡고 있다.',
      '그때의 자리에 서면 지금의 말이 잘 나오지 않는다. 그때의 말이 나온다. 그 말을 그대로 옮겨 적는다.',
    ],
    body: [
      '그때는 그 일이 오래 남을 줄 몰랐다. 지나가고 나면 잊히는 종류의 일이라고 생각했다. 잊히지 않았다. 지금도 같은 자리에 서서 같은 문장을 다시 쓴다.',
      '문장을 쓰면 기억이 조금 정리된다. 정리된 만큼 흐려지기도 한다. 그래서 이 장에서는 설명을 미루고 장면부터 남긴다.',
    ],
    close: [
      '기억은 장면을 고를 때가 있다. 수많은 장면 가운데 몇 개만 남기고 나머지는 소리 없이 지운다. 남는 것은 대개 그때 내가 이해하지 못한 것들이다. 그래서 이 책은 이해하지 못한 것부터 적는다.',
      '설명을 붙이면 기억은 조금 편해진다. 편해진 만큼 정확해지지는 않는다. 편한 문장과 정확한 문장이 다를 때는 정확한 쪽을 남긴다.',
    ],
  },
  {
    title: '그 사이에 흐른 것',
    lead: [
      '그 일이 있은 뒤에도 시간은 아무 일 없다는 듯 흘렀다. 아침이 오고, 밥을 먹고, 사람을 만나고, 다시 잠들었다. 달라진 것은 없어 보였다.',
      '사건과 사건 사이에는 늘 아무 일도 없는 시간이 있다. 그 시간이 사실은 대부분이다. 이 장은 그 대부분에 대한 기록이다.',
    ],
    ask: [
      '그 뒤로 지나간 날들을 세어 보면 크게 달라진 날보다 그냥 지나간 날이 더 많다. 대부분은 그런 날들이다.',
      '그 사이에 무엇을 했는지 물으면 대답이 잘 나오지 않는다. 대신 무엇을 참았는지 물으면 대답이 나온다.',
    ],
    body: [
      '그런데 어떤 일들은 그 자리에서 끝나지 않는다. 한참 뒤에 다른 모습으로 돌아온다. 남의 말투로, 낯선 선택으로, 문득 멈춰 선 밤으로.',
      '그 사이에 나는 조금씩 달라졌다. 달라졌다는 사실은 늘 나중에 안다. 그때는 그냥 하루였고, 지나고 보니 방향이었다.',
    ],
    close: [
      '시간이 지나며 알게 되는 것이 있다. 그 자리에 있었을 때는 보이지 않던 것들이 한 발짝 멀어지고 나서야 모양을 갖춘다. 이 장은 그 모양을 적어 두는 자리다.',
      '그래서 이 장에는 결론이 없다. 결론을 서두르면 그 사이의 날들이 사라진다. 사라진 날들 위에 세운 결론은 오래가지 않는다.',
    ],
  },
  {
    title: '지금 다시 읽는 문장',
    lead: [
      '지금 와서 그 문장을 다시 읽으면 다른 것이 보인다. 그때 보였던 것과 지금 보이는 것 사이의 거리가 이 책의 분량이다.',
      '같은 사실을 두 번 쓰면 두 개의 글이 된다. 처음 쓸 때는 사건을 쓰고, 다시 쓸 때는 그 사건을 견딘 사람을 쓴다.',
    ],
    ask: [
      '그 문장을 오늘의 눈으로 다시 읽으면 달라진 것이 보인다. 달라진 것은 문장이 아니라 문장을 읽는 자리다.',
      '그때의 나에게 지금의 말을 건네면 조금 어긋난다. 그 어긋남을 지우지 않고 그대로 적는다.',
    ],
    body: [
      '두 번째 글이 더 정확할 때가 많다. 처음에는 놀라서 쓰고, 두 번째에는 이해하려고 쓰기 때문이다. 이해하려고 쓴 문장은 조금 느리다.',
      '지금의 나는 그때의 나를 심판하지 않으려 한다. 심판은 기록이 아니라 재판이다. 그때 알 수 있었던 것만 적으면 글이 조금 정직해진다.',
    ],
    close: [
      '그래서 여기서 한 번 더 적는다. 잘 정리된 문장보다 정확한 문장을 쓰고 싶다. 정확한 문장은 대개 조금 못생겼다.',
      '이 장을 쓰고 나서야 알았다. 그때의 일은 끝난 일이 아니라 계속 읽히는 문장이었다. 읽는 동안 조금씩 뜻이 바뀐다.',
    ],
  },
  {
    title: '남겨 두고 싶은 말',
    lead: [
      '이 경험에서 무엇을 가져갈 수 있을까. 답을 정해 두고 쓰면 글이 아니라 주장이 된다. 그래서 답은 마지막까지 미뤄 둔다.',
      '마지막 장에서 하고 싶은 말은 하나다. 이 일을 겪은 뒤로 내가 조금 조심해졌다는 것.',
    ],
    ask: [
      '이 책을 덮기 전에 남는 말은 하나다. 남에게 권하고 싶은 말이 아니라 나에게 남기고 싶은 말.',
      '누군가 이 책을 읽는다면 가장 마지막 문장을 오래 보게 될 것이다. 그 문장부터 정한다.',
    ],
    body: [
      '대신 남겨 두고 싶은 말이 하나 있다. 그날의 나는 아무것도 몰랐지만, 몰랐다는 사실을 의심하지도 않았다. 이제는 조금 안다. 아는 만큼 더 조심하게 된다.',
      '조심해졌다는 것은 겁이 많아졌다는 뜻이 아니다. 같은 일이 다른 사람에게도 일어난다는 것을 알게 되었다는 뜻이다.',
    ],
    close: [
      '책은 경험을 정리해서 닫는 일이 아니라 다시 열어 두는 일이다. 이 글을 덮은 뒤에도 이 문장은 조금씩 달라질 것이다. 달라지면 다시 쓴다.',
      '그래서 이 책의 마지막 문장은 인사에 가깝다. 잘 지내라는 말 대신, 이 문장을 남겨 둔다. 필요할 때 다시 펼치면 된다.',
    ],
  },
];

const MEMOIR: Frame[] = [
  {
    title: '기억의 첫 장면',
    lead: [
      '내 기억의 첫 장면은 늘 같은 곳에서 시작한다. 정확한 날짜는 사라지고 장면만 남는다. 남은 장면이 사실보다 오래간다.',
      '기록은 대개 늦게 시작된다. 한참 지나서야 그때의 일을 쓰기 시작한다. 늦게 시작한 만큼 오래 남은 것부터 적는다.',
    ],
    ask: [
      '그 장면을 다시 세우면 소리가 먼저 돌아온다. 그다음에 사람의 얼굴, 마지막에 내 마음.',
      '그때의 하루를 시간 순서로 놓아 본다. 아침에 무엇을 했는지부터 시작하면 장면이 살아난다.',
    ],
    body: [
      '그때의 나는 지금의 나와 다른 사람이다. 다른 사람이 겪은 일을 지금의 자리에서 다시 적는다. 그래서 기록은 언제나 조금 늦는다.',
      '그 장면에 이름을 붙이면 기억이 흐려진다. 이름을 붙이지 않고 그대로 둔다. 대신 그때의 표정과 손의 움직임을 적는다.',
    ],
    close: [
      '이 책은 자랑도 반성도 아니다. 있었던 일을 있던 자리에 두는 일이다. 순서를 바꾸지 않고, 없던 것을 보태지 않는다.',
    ],
  },
  {
    title: '그때의 나',
    lead: [
      '그때 나는 무엇을 원하고 있었을까. 지금의 눈으로 보면 답이 뻔해 보이지만, 그 자리에서는 하나도 뻔하지 않았다.',
      '그 시절의 나를 설명하는 말은 늘 조금 틀린다. 틀린 채로 두고, 대신 그때 했던 선택을 적는다.',
    ],
    ask: [
      '그때 알 수 있었던 것만 남긴다. 지금 알게 된 것을 그때로 가져다 놓으면 기록이 아니라 재판이 된다.',
      '그때의 하루를 한 장면만 골라 적는다. 가장 평범했던 날이 대개 가장 정확하다.',
    ],
    body: [
      '사람은 늘 지금 가진 정보로 과거를 심판한다. 그건 기록이 아니라 재판이다. 재판을 걷어 내면 남는 것이 있다. 망설임, 우회, 늦은 결심 같은 것.',
      '그때의 판단을 지금의 기준으로 재면 늘 부족하다. 기준을 그때로 옮겨 놓으면 판단이 조금 관대해진다. 관대한 기록이 오래 간다.',
    ],
    close: [
      '그래서 문장이 느려진다. 느린 문장이 그 시절에 어울린다. 서두르지 않고 한 장면씩 지나간다.',
    ],
  },
  {
    title: '돌아보니 보이는 것',
    lead: [
      '한참 뒤에 돌아보면 보이는 것이 있다. 그때는 사건이었던 것이 지금은 방향이 된다. 방향은 사건보다 조용하다.',
      '시간이 지나야 보이는 것이 있다. 그때는 그냥 지나간 일이었는데, 지금은 그 일 이후로 모든 것이 조금씩 달라졌다는 것을 안다.',
    ],
    ask: [
      '지나온 길을 한 번에 놓고 보면 길이 갈라진 지점이 보인다. 그 지점에 표시를 해 둔다.',
      '그때의 선택이 지금의 어디로 이어졌는지 한 줄로 이어 본다. 이어지지 않는 곳도 남겨 둔다.',
    ],
    body: [
      '돌아보는 일은 바꾸는 일이 아니다. 다만 같은 일을 두 번 겪는 셈이다. 한 번은 살아서, 한 번은 글로.',
      '돌아보면 우연처럼 보이는 일들이 있었다. 우연이라고 적어 두면 나중에 다시 읽을 때 다르게 보인다.',
    ],
    close: [
      '이 장에서 가장 오래 머문 문장은 지우고 싶었던 문장이다. 지우지 않았다. 그것까지 있어야 이 기록이 온전해진다.',
    ],
  },
  {
    title: '지금의 나에게',
    lead: [
      '이 기록을 누구에게 보여 줄 것인가. 처음에는 아무에게도 보여 주지 않으려 했다. 지금은 누군가 읽기를 바란다.',
      '마지막 장은 지금의 나를 위해 쓴다. 과거를 정리하는 대신, 앞으로의 나에게 남길 것을 적는다.',
    ],
    ask: [
      '이 책을 읽을 사람을 한 명 떠올린다. 그 사람에게 필요한 문장이 이 안에 있는지 살핀다.',
      '지금의 나에게 한 문장만 남긴다면 무엇을 남길지 정한다. 그 문장으로 이 책을 닫는다.',
    ],
    body: [
      '같은 경험을 가진 사람이 이 문장에서 자기 자리를 찾는다면, 그걸로 충분하다. 위로라는 말은 쓰지 않겠다. 대신 정확하게 쓰겠다.',
      '지금의 나에게 필요한 것은 조언이 아니라 확인이다. 그때 버텼다는 사실 하나로 충분할 때가 있다.',
    ],
    close: [
      '끝까지 쓴 뒤에야 알았다. 이 책은 과거를 정리한 것이 아니라 지금의 나에게 보내는 편지였다.',
    ],
  },
];

const NOVEL: Frame[] = [
  {
    title: '첫 장면',
    lead: [
      '모든 이야기는 한 장면에서 시작된다. 설명보다 먼저 오는 것이 있다. 소리, 빛, 누가 두고 간 말.',
      '이야기의 첫 문장은 독자와 맺는 약속이다. 어떤 세계로 들어가는지, 어떤 목소리로 말할지를 첫 장면에서 정한다.',
    ],
    ask: [
      '그 장면을 다시 세우면 시간이 조금 느려진다. 느려진 시간에 처음 보이지 않던 것이 들어온다.',
      '그 자리에 누가 있었는지, 무엇이 놓여 있었는지부터 놓는다. 사람보다 사물이 먼저 보일 때도 있다.',
    ],
    body: [
      '이야기는 여기서부터 시작된다. 아직 아무 일도 일어나지 않았고, 그래서 모든 일이 일어날 수 있다.',
      '첫 장면에서 인물의 하루를 다 보여 주지 않는다. 한 장면만 보여 주고 나머지는 독자가 짐작하게 둔다.',
    ],
    close: [
      '독자는 이 장면 하나로 책을 계속 읽을지 정한다. 그래서 이 장면은 천천히, 정확하게 놓는다.',
    ],
  },
  {
    title: '균열',
    lead: [
      '한 번의 사건으로 사람이 바뀌지는 않는다. 대신 금이 간다. 금은 소리 없이 번지고, 어느 날 문장이 된다.',
      '이야기가 움직이려면 어긋남이 필요하다. 어긋남은 대개 사소한 곳에서 시작된다. 말 한마디, 늦은 귀가, 다른 표정.',
    ],
    ask: [
      '그날 이후로 사소한 것들이 다르게 보인다. 같은 길인데 걸음이 다르고, 같은 말인데 대답이 다르다.',
      '인물이 처음으로 자기 처지를 의심하는 순간을 찾는다. 그 순간이 이야기의 경첩이다.',
    ],
    body: [
      '이야기가 움직이는 곳은 늘 이런 작은 틈이다. 크게 부서지는 대신 조금씩 어긋난다. 어긋남이 쌓여서 선택이 된다.',
      '금이 간 사람은 말이 줄어든다. 줄어든 말 사이에서 다른 사람들이 이야기를 시작한다.',
    ],
    close: [
      '여기서 인물은 아직 자기 처지를 모른다. 모르는 채로 걷는 장면이 오래 남는다.',
    ],
  },
  {
    title: '선택',
    lead: [
      '결정의 순간은 길지 않다. 대개 몇 초 안에 끝나고, 그 뒤로 오래 설명이 붙는다.',
      '인물이 무언가를 고르는 장면에서 이야기는 한 번 꺾인다. 고른 것보다 고르지 않은 것이 오래 남는다.',
    ],
    ask: [
      '그때 무엇을 골랐는지보다 무엇을 포기했는지가 오래 남는다. 포기한 쪽이 더 길게 남는다.',
      '선택의 순간을 짧게 쓴다. 짧게 쓸수록 독자가 그 자리에 서게 된다.',
    ],
    body: [
      '포기한 것들은 말없이 이야기 안에 남아 다른 얼굴로 돌아온다. 그래서 이 장면을 지우지 않는다. 고르지 않은 것까지 있어야 이야기가 된다.',
      '고른 뒤에 인물은 잠시 멈춘다. 그 멈춤을 길게 쓰면 독자도 그 자리에 선다.',
    ],
    close: [
      '선택 뒤에 오는 것은 대개 후회가 아니라 정리다. 정리하는 동안 인물은 조금 자란다.',
    ],
  },
  {
    title: '그 후',
    lead: [
      '이야기에는 늘 그 뒤가 있다. 마지막 문장 뒤에서 인물은 계속 살고, 작가는 거기서 손을 뗀다.',
      '마지막 장의 일은 정리다. 설명이 아니라 배치다. 무엇을 어디에 두고 나갈지 정한다.',
    ],
    ask: [
      '마지막 장면에서는 답을 다 말하지 않는다. 한 가지만 남기고 나머지는 읽는 사람에게 넘긴다.',
      '마지막 문장을 먼저 쓴다. 그 문장에 맞춰 앞의 장면을 조금 고친다.',
    ],
    body: [
      '손을 떼는 일이 결말을 쓰는 일보다 어렵다. 다만 여기서 멈추면 다음 문장은 읽는 사람의 몫이 된다.',
      '마지막에 남는 것은 사건이 아니라 장면이다. 그래서 마지막 문장은 장면으로 끝낸다.',
    ],
    close: [
      '이야기는 여기서 닫히고, 그 뒤는 열린 채로 둔다. 그것이 이 이야기의 마지막 문장이다.',
    ],
  },
];

const PRACTICAL: Frame[] = [
  {
    title: '왜 이 일을 시작했나',
    lead: [
      '이 책은 방법을 알려 주기 전에, 그 방법이 필요했던 자리부터 적는다. 방법만 남으면 왜 그 방법인지가 사라진다.',
    ],
    ask: [
      '처음 이 일을 시작한 날이 있다. 그때 무엇이 문제였는지, 무엇을 몰랐는지가 지금의 순서를 만들었다.',
    ],
    body: [
      '처음에는 잘 몰랐다. 아는 것과 할 수 있는 것은 다르고, 해 본 것과 남에게 권할 수 있는 것은 또 다르다.',
      '이 책을 쓰는 이유도 같다. 설명을 남겨 두면 나중의 내가 같은 자리에서 덜 헤맨다.',
    ],
    close: [
      '그래서 순서를 이렇게 잡았다. 내가 겪은 일, 내가 해 본 것, 실제로 달라진 것, 오늘 할 수 있는 일.',
    ],
  },
  {
    title: '내가 해 본 것',
    lead: [
      '이 장에는 내가 실제로 해 본 것만 적는다. 해 보지 않은 것은 권하지 않는다.',
    ],
    ask: [
      '해 보고 나서 알게 된 것은 대개 예상과 달랐다. 그 어긋남이 이 장의 재료다.',
    ],
    body: [
      '해 보면 알게 되는 것이 있다. 이론에서는 보이지 않던 마찰, 예상보다 오래 걸리는 구간, 중간에 포기하고 싶어지는 지점.',
      '실패한 시도도 적어 둔다. 실패는 방법이 아니라 지도다. 어디로 가면 안 되는지 알려 준다.',
    ],
    close: [
      '방법은 대개 단순하다. 어려운 것은 단순한 것을 오래 하는 일이다.',
    ],
  },
  {
    title: '실제로 달라진 것',
    lead: [
      '무엇이 달라졌는지 적는 일은 어렵다. 달라진 것이 작아서가 아니라, 기대만큼 크지 않아서다.',
    ],
    ask: [
      '측정할 수 있는 것부터 본다. 숫자가 먼저고 느낌은 나중이다. 순서를 바꾸면 글이 과장된다.',
    ],
    body: [
      '큰 변화를 기대하면 작은 변화를 놓친다. 한 달에 한 번 하던 일을 매주 하게 된 것, 그 정도의 변화가 오래 간다.',
      '좋았던 점만 적으면 다음에 다시 하기 어렵다. 불편했던 지점까지 적어야 재현이 된다.',
    ],
    close: [
      '측정할 수 있는 것만 적었다. 느낌은 뒤에 붙였다. 숫자가 먼저고 느낌이 나중이다.',
    ],
  },
  {
    title: '오늘부터 할 일',
    lead: [
      '여기까지 읽었다면 오늘 할 일은 하나만 정한다. 계획이 길어지면 시작이 늦어진다.',
    ],
    ask: [
      '오늘 할 수 있는 일은 하나면 충분하다. 하루에 하나, 일주일에 한 번처럼 셀 수 있는 단위로.',
    ],
    body: [
      '작게 시작한다. 못 지켰을 때를 미리 정해 두면 계획이 오래 간다. 계획은 의지보다 구조에 기대는 편이 낫다.',
      '계획표를 길게 만들지 않는다. 한 줄이면 충분하다. 그 한 줄을 오늘 지키면 된다.',
    ],
    close: [
      '이 책의 마지막 문장은 조언이 아니라 부탁이다. 오늘 한 번만 해 보자.',
    ],
  },
];

const TRAVEL: Frame[] = [
  {
    title: '떠나던 날',
    lead: [
      '떠나는 날 아침은 늘 어수선하다. 짐은 생각보다 적고, 미련은 생각보다 많다.',
    ],
    ask: [
      '문을 닫는 순간이 오래 남는다. 그때 마지막으로 뒤돌아본 것이 무엇이었는지 기억한다.',
    ],
    body: [
      '출발하는 순간에야 알게 된다. 이 집을 다시 볼 수 있다는 보장은 없다는 것.',
      '짐을 줄이는 일은 미련을 줄이는 일과 다르다. 미련은 그대로 두고 짐만 줄인다.',
    ],
    close: [
      '여행기는 도착에서 시작하지 않는다. 문을 닫는 순간부터 시작된다.',
    ],
  },
  {
    title: '그곳에서 본 것',
    lead: [
      '낯선 곳에서 가장 먼저 눈에 들어오는 것은 풍경이 아니라 시선이다. 나를 바라보는 사람들의 눈.',
    ],
    ask: [
      '그곳에서 처음 걸었던 길은 걸음부터 달랐다. 서두르지 않는 하루가 이렇게 길다는 것을 그때 알았다.',
    ],
    body: [
      '같은 거리를 걸어도 걸음이 다르다. 서두르지 않는 하루를 처음 겪으면, 하루가 이렇게 길었는지 알게 된다.',
      '낯선 곳에서의 식사는 늘 조금 어색하다. 어색한 시간이 지나면 그 집의 리듬이 보인다.',
    ],
    close: [
      '여행에서 가져오는 것은 사진이 아니다. 대개는 시간 감각이다.',
    ],
  },
  {
    title: '돌아오는 길',
    lead: [
      '돌아오는 길에는 다른 것이 보인다. 떠날 때는 보이지 않던 것들이 창밖에 걸린다.',
    ],
    ask: [
      '돌아오는 길에 떠오른 생각은 오래 간다. 도착하기 전까지의 시간은 생각이 길어지는 시간이다.',
    ],
    body: [
      '여행은 오는 순간 끝나지 않는다. 집에 도착하고 며칠이 지나야 끝난다.',
      '돌아오는 비행기에서 창밖을 보면 지나온 시간이 짧게 정리된다. 정리된 만큼만 적는다.',
    ],
    close: [
      '돌아와서야 여행이 하나의 이야기가 된다. 그때 처음으로 순서가 생긴다.',
    ],
  },
  {
    title: '지금 남은 감각',
    lead: [
      '지금 남은 것은 장소가 아니라 감각이다. 어떤 빛, 어떤 소리, 어떤 걸음.',
    ],
    ask: [
      '지금도 떠오르는 감각이 하나 있다. 사진보다 오래가는 것은 대개 감각이다.',
    ],
    body: [
      '남은 감각은 오래 간다. 사진은 잊히지만 감각은 몸에 남아 문장이 된다.',
      '감각은 오래 남지만 정확하지는 않다. 정확하지 않은 채로 남는 것이 오히려 오래 간다.',
    ],
    close: [
      '그래서 이 기록을 남긴다. 언젠가 다시 떠날 나를 위해.',
    ],
  },
];

const PHILOSOPHY: Frame[] = [
  {
    title: '질문이 생긴 자리',
    lead: [
      '질문은 책상 위에서 생기지 않는다. 늘 어떤 경험의 한가운데서 생긴다.',
    ],
    ask: [
      '그 질문이 처음 생긴 자리가 있다. 답은 아직 없다. 없는 채로 오래 들고 다녔다.',
    ],
    body: [
      '그 자리에서 나는 답을 찾지 못했다. 대신 같은 질문을 오래 들고 다녔다. 질문은 들고 다니는 동안 조금씩 모양이 바뀐다.',
      '그 질문을 처음 꺼낸 사람은 나였다. 꺼내 놓고 한동안 들여다보기만 했다.',
    ],
    close: [
      '이 책은 답을 정리한 책이 아니다. 질문을 정확하게 만드는 과정이다.',
    ],
  },
  {
    title: '익숙한 답들',
    lead: [
      '익숙한 답은 편하다. 대개 들어 본 말이고, 대개 틀리지 않는다. 다만 내 경험과는 잘 맞지 않는다.',
    ],
    ask: [
      '남에게 들었던 답을 내 자리에 놓으면 조금 어긋난다. 그 어긋남이 실마리다.',
    ],
    body: [
      '남의 답을 내 자리에 놓으면 조금 어긋난다. 어긋난 자리를 살피면 내 질문이 조금 더 선명해진다.',
      '익숙한 답에는 늘 전제가 숨어 있다. 전제를 하나씩 걷어 내면 답이 조금 달라진다.',
    ],
    close: [
      '그래서 익숙한 답부터 지운다. 지우고 나면 남는 것이 있다. 그것이 내 질문이다.',
    ],
  },
  {
    title: '다시 묻기',
    lead: [
      '같은 질문을 다르게 묻는 일. 그것이 생각을 하는 방식이다.',
    ],
    ask: [
      '같은 질문을 세 번 다시 쓰면 보이는 것이 달라진다. 말이 바뀌면 답도 바뀐다.',
    ],
    body: [
      '말을 바꾸면 답도 바뀐다. 무엇을 물었는지에 따라 무엇이 보이는지가 달라진다.',
      '질문을 세 번 다시 쓰면 처음의 질문이 무엇이었는지 흐려진다. 흐려진 자리에 더 정확한 질문이 남는다.',
    ],
    close: [
      '이 장에서는 결론을 내리지 않는다. 대신 질문을 더 정확하게 만든다.',
    ],
  },
  {
    title: '남는 질문',
    lead: [
      '답은 시간이 지나면 낡는다. 질문은 오래 간다.',
    ],
    ask: [
      '이 책을 덮은 뒤에도 남을 질문이 하나 있다. 그것으로 충분하다.',
    ],
    body: [
      '좋은 질문은 답을 얻고도 남는다. 남은 만큼이 다음 생각의 시작이다.',
      '남는 질문이 있다는 것은 아직 생각이 끝나지 않았다는 뜻이다. 끝나지 않은 채로 두는 것도 하나의 답이다.',
    ],
    close: [
      '그래서 이 책의 마지막도 질문이다. 언젠가 이 질문에 답하게 되면, 그때 다시 쓴다.',
    ],
  },
];

// 편지: 한 장이 곧 한 통의 편지다. 받는 사람을 부르는 첫 줄과, 서명 대신 남는 한 문장으로 닫는다.
const LETTER: Frame[] = [
  {
    title: '첫 줄',
    lead: [
      '편지의 첫 줄은 늘 어렵다. 무엇부터 말해야 할지 몰라 몇 번을 지웠다. 그래도 첫 줄을 쓰면 나머지는 따라온다.',
      '받는 사람의 이름을 적고 나면 말이 조금씩 나온다. 이름 하나가 편지의 문을 연다.',
    ],
    ask: [
      '받는 사람을 어떻게 부를지 먼저 정한다. 그 호칭 하나에 우리 사이가 담긴다.',
      '왜 지금 이 편지를 쓰는지 한 줄로 적어 본다. 계기가 분명하면 편지가 흔들리지 않는다.',
    ],
    body: [
      '안부부터 묻는다. 잘 지내는지, 요즘 무엇을 하는지. 대답을 들을 수 없어도 묻는 일은 그대로 남는다.',
      '오래된 일부터 꺼내지 않는다. 요즘의 이야기에서 시작해 천천히 그때로 돌아간다.',
    ],
    close: [
      '그래서 이 편지는 인사로 시작한다. 오래 걸린 인사다.',
      '첫 장을 접으며 다음 장에 쓸 말을 하나 정해 둔다. 편지는 그렇게 이어진다.',
    ],
  },
  {
    title: '그때 하지 못한 말',
    lead: [
      '그 자리에서 하지 못한 말이 있다. 하지 못한 말은 사라지지 않고 오래 남아, 이제야 편지가 되었다.',
      '말하지 못한 것은 대개 상대가 아니라 나를 향한 것이었다. 그 방향을 확인하고 적는다.',
    ],
    ask: [
      '미안했던 일 하나를 구체적으로 적는다. 변명을 붙이지 않고, 그때 상대가 어땠을지 먼저 생각한다.',
      '고마웠는데 말하지 못한 일도 하나 떠올린다. 그 일이 언제였는지까지 적는다.',
    ],
    body: [
      '고마웠던 일도 함께 적는다. 미안함만 남기면 편지가 무거워진다. 고마움은 같은 편지 안에서 균형을 잡아 준다.',
      '상대의 잘못을 따지고 싶어질 때는 한 문장 쉬어 간다. 편지는 이기려고 쓰는 글이 아니다.',
    ],
    close: [
      '이 장은 늦은 사과다. 늦었다는 것을 알면서도 적는다.',
      '하지 못한 말을 다 쓰지 못해도 괜찮다. 한 문장이라도 닿으면 된다.',
    ],
  },
  {
    title: '그 장면',
    lead: [
      '기억나는 장면이 하나 있다. 설명보다 그 장면 하나가 그때를 더 정확하게 전한다.',
      '편지에 장면을 넣으면 상대도 같은 자리에 서게 된다. 그래서 장면을 적는다.',
    ],
    ask: [
      '그날의 빛, 소리, 손에 닿던 것을 적는다. 그 사람이 입었던 옷이나 말버릇도 떠올려 본다.',
      '그 장면에서 내가 한 행동과 상대가 한 행동을 나눠 적는다. 둘 다 있어야 장면이 산다.',
    ],
    body: [
      '장면을 적다 보면 잊고 있던 것이 따라온다. 따라온 것을 지우지 않고 옆에 둔다.',
      '장면은 짧아도 된다. 한 줄이면 충분할 때가 있다. 길게 설명하면 오히려 흐려진다.',
    ],
    close: [
      '편지는 이 장면에서 오래 머문다. 머무는 만큼 마음이 전해진다.',
      '장면을 다 적었으면 그때의 공기를 한 문장으로 남긴다.',
    ],
  },
  {
    title: '지금의 나',
    lead: [
      '그때의 나와 지금의 나는 다르다. 무엇이 달라졌는지 적는 일이 이 편지의 마지막 몫이다.',
      '달라진 것을 적으면 편지가 안부로만 끝나지 않는다. 상대는 지금의 나를 만나게 된다.',
    ],
    ask: [
      '그 일 이후로 바뀐 습관이나 생각 하나를 적는다. 상대가 알았으면 하는 변화다.',
      '아직 달라지지 않은 것도 솔직하게 적는다. 다 적을 수 없어서 미안하다는 말도 괜찮다.',
    ],
    body: [
      '달라졌다고 해서 다 잊은 것은 아니다. 잊지 않았지만 이제는 다르게 말할 수 있다.',
      '지금의 나를 설명하다 보면 상대에게 바라는 것이 드러난다. 바람은 명령이 아니게 적는다.',
    ],
    close: [
      '편지를 접기 전에 한 문장만 남긴다. 서명 대신 남는 문장이 이 편지의 얼굴이 된다.',
      '마지막 문장은 짧게 둔다. 짧은 문장이 오래 남는다.',
    ],
  },
];

const TEMPLATES: Record<string, Frame[]> = {
  essay: ESSAY, memoir: MEMOIR, novel: NOVEL,
  practical: PRACTICAL, travel: TRAVEL, philosophy: PHILOSOPHY, letter: LETTER,
};

// 네 장 뒤에 붙는 장들(5·6장). 장르마다 결이 다르다.
const EXTRA: Record<string, Frame[]> = {
  essay: [
    { title: '그때 하지 못한 말', lead: ['그 자리에서 하지 못한 말이 있다. 하지 못한 말은 사라지지 않고 다른 문장으로 돌아온다.'], ask: ['그때 삼킨 말을 지금의 말로 옮겨 적으면 조금 어색해진다. 어색한 채로 적는다.'], body: ['말하지 못한 것은 대개 상대가 아니라 나를 향한 것이었다. 그 방향을 확인하고 적는다.'], close: ['이 장은 그 말을 위한 자리다. 보내지 못한 편지처럼 남겨 둔다.'] },
    { title: '다시 그 자리', lead: ['한 번 더 그 자리에 가 본다. 두 번째 걸음은 늘 조금 다르다.'], ask: ['같은 자리인데 눈에 들어오는 것이 달라졌다면, 달라진 것은 자리가 아니라 나다.'], body: ['두 번째로 쓴 문장은 첫 번째보다 조금 느리다. 느린 문장이 오래 남는다.'], close: ['그래서 이 책은 한 번 더 그 자리로 돌아간다. 돌아가는 일이 곧 쓰는 일이다.'] },
  ],
  memoir: [
    { title: '그때 함께 있던 사람', lead: ['내 기억에는 늘 누군가 함께 있다. 그 사람의 기억은 내 것과 다를 것이다.'], ask: ['그 사람은 그날을 어떻게 기억할까. 다르게 기억한다는 사실을 인정하고 적는다.'], body: ['내 기록이 틀렸다는 뜻은 아니다. 다만 하나의 기록일 뿐이다.'], close: ['그래서 이 장에는 내 자리에서 본 것만 적는다.'] },
    { title: '지나온 시간의 값', lead: ['시간은 지나가면서 값을 매긴다. 무엇을 오래 했는지가 남는다.'], ask: ['가장 오래 붙잡고 있던 것은 무엇이었나. 오래 붙잡은 만큼 지금의 내가 되었다.'], body: ['포기한 시간도 값이 있다. 포기하고 나서 알게 된 것이 있다.'], close: ['시간을 세는 대신 무엇에 썼는지 적는다. 그게 기록이다.'] },
  ],
  novel: [
    { title: '다른 사람의 시선', lead: ['같은 사건을 다른 인물의 눈으로 다시 본다. 시선이 바뀌면 사실도 바뀐다.'], ask: ['그 장면을 다른 사람이 보고 있었다면 무엇이 보였을까. 그가 본 것만 적는다.'], body: ['한 사람의 시선으로 다 말할 수 없는 것이 있다. 그래서 시선을 옮긴다.'], close: ['이야기는 이렇게 조금씩 다른 얼굴을 갖는다.'] },
    { title: '남겨진 물건', lead: ['사람은 떠나도 물건은 남는다. 남은 물건이 이야기를 이어 받는다.'], ask: ['그 자리에 남은 물건 하나를 골라 본다. 누가 무엇을 두고 갔는지 적는다.'], body: ['물건은 말이 없다. 대신 오래 있다. 오래 있는 것이 이야기를 만든다.'], close: ['마지막 장면은 물건 하나로 닫는다.'] },
  ],
  practical: [
    { title: '자주 하는 실수', lead: ['잘못된 방법도 적어 둔다. 어디서 미끄러지는지 알면 다음에 덜 넘어진다.'], ask: ['내가 가장 오래 반복한 실수는 무엇이었나. 그 실수에는 늘 이유가 있었다.'], body: ['실수는 의지가 아니라 환경에서 온다. 환경을 바꾸면 실수가 줄어든다.'], close: ['그래서 이 장은 경고가 아니라 지도다.'] },
    { title: '함께 쓰는 사람에게', lead: ['혼자 하던 일을 함께 하게 되면 방법이 달라진다. 설명할 수 있어야 방법이 된다.'], ask: ['누군가에게 이 방법을 설명한다면 어디서부터 말할까. 그 순서가 곧 요약이다.'], body: ['설명하다 막히는 곳이 내가 아직 모르는 곳이다. 그곳을 적어 둔다.'], close: ['방법은 나누는 순간 조금 더 정확해진다.'] },
  ],
  letter: [
    { title: '답장이 온다면', lead: ['답장은 오지 않을 수도 있다. 그래도 답장이 온다면 어떤 말이 올지 상상하며 쓴다.'], ask: ['상대가 이 편지를 읽고 어떤 얼굴을 할지 떠올려 본다. 그 얼굴을 한 줄로 적는다.'], body: ['답을 요구하지 않는다. 읽어 주는 것만으로 충분하다고 적는다.'], close: ['그래서 이 편지에는 주소를 적지 않는다. 마음이 먼저 도착하면 된다.'] },
    { title: '다음에 만나면', lead: ['다음에 만나면 이 말부터 하겠다고 정해 둔다. 약속은 편지의 마지막을 가볍게 만든다.'], ask: ['만나면 함께 하고 싶은 일 하나를 적는다. 멀리 있는 일보다 가까운 일이 좋다.'], body: ['만나지 못한 시간도 우리 사이의 일부였다고 적는다. 빠진 시간을 탓하지 않는다.'], close: ['편지의 끝은 인사가 아니라 약속이 된다. 그 약속 하나로 충분하다.'] },
  ],
  travel: [
    { title: '지도에 없는 길', lead: ['계획에 없던 길이 여행의 절반이다. 그 길에서 만난 것을 적는다.'], ask: ['길을 잃었던 시간에 무엇을 보았나. 그때의 걸음은 어땠나.'], body: ['모르는 길을 걷는 동안 감각이 달라진다. 낯섦이 감각을 깨운다.'], close: ['그래서 계획표에는 늘 빈 칸을 하나 남긴다.'] },
    { title: '다시 그곳에 간다면', lead: ['다시 간다면 무엇을 먼저 볼까. 두 번째 여행은 처음과 다르다.'], ask: ['다시 가면 꼭 다시 보고 싶은 것 하나를 정한다. 그것이 그곳의 핵심이다.'], body: ['두 번째 방문에서 처음 보이는 것은 대개 사람이다. 풍경은 그대로인데 사람이 다르다.'], close: ['돌아온 뒤에 정한 것이 다음 여행의 시작이다.'] },
  ],
  philosophy: [
    { title: '반대편에서', lead: ['내 생각과 정반대의 자리에 서 본다. 서 보면 내 논리가 어디서 흔들리는지 보인다.'], ask: ['나와 가장 다르게 생각하는 사람은 무엇이라고 말할까. 그의 말을 최대한 정확하게 옮겨 적는다.'], body: ['반대를 정확하게 이해하면 내 주장도 조금 달라진다. 달라지는 것을 두려워하지 않는다.'], close: ['이 장은 반박문이 아니라 거울이다.'] },
    { title: '그럼에도', lead: ['모든 것을 따져 보고도 남는 것이 있다. 그것이 내가 믿는 것이다.'], ask: ['의심하고 또 의심한 뒤에도 남는 믿음은 무엇인가. 하나만 적는다.'], body: ['믿음은 증명되지 않지만 근거는 있다. 근거는 경험에서 온다.'], close: ['그래서 이 책은 확신이 아니라 근거의 기록이다.'] },
  ],
};

// 장을 하나도 안 버리고 원하는 만큼(1~20) 엮는다. 장르 뼈대가 모자라면 EXTRA를 붙인다.
const framesFor = (genre: string, count: number): Frame[] => {
  const base = TEMPLATES[genre] ?? TEMPLATES.essay;
  const extra = EXTRA[genre] ?? [];
  const all = [...base, ...extra];
  if (count <= all.length) return all.slice(0, count);
  return Array.from({ length: count }, (_, i) => all[i % all.length]);
};

// 장마다 하나씩 끼워 넣는 문단(분량을 채우고 리듬을 만든다).
const BRIDGE: Record<string, string[]> = {
  essay: [
    '글을 쓰는 동안 기억은 조금씩 달라진다. 달라지는 것을 막지 않는다. 대신 달라진 자리를 표시해 둔다.',
    '짧게 쓰는 연습을 오래 했다. 짧게 쓰면 남는 것이 보인다. 남는 것이 이 글의 뼈다.',
    '이야기를 남에게 하면 조금 달라진다. 달라진 부분이 내가 아직 정리하지 못한 부분이다.',
  ],
  memoir: [
    '기록은 늘 조금 늦는다. 늦게 쓰는 만큼 보이는 것이 있다. 그래서 서두르지 않는다.',
    '같은 시절을 두 번 살 수는 없다. 대신 두 번 쓸 수는 있다. 두 번째가 더 정확하다.',
    '기억을 믿지 않으면서도 기억에 기대어 쓴다. 그 모순을 안고 가는 것이 기록이다.',
  ],
  novel: [
    '이야기는 설명을 줄일수록 선명해진다. 독자가 채울 자리를 남겨 두는 것이 쓰는 사람의 일이다.',
    '장면과 장면 사이의 빈 곳을 독자가 걷는다. 그 빈 곳을 너무 좁히지 않는다.',
    '인물은 말보다 행동으로 드러난다. 무엇을 했는지 적으면 무엇을 느꼈는지는 따라온다.',
  ],
  practical: [
    '방법을 글로 쓰면 빠뜨린 것이 드러난다. 머릿속에서는 매끄럽던 순서가 종이 위에서 끊긴다.',
    '모든 사람에게 맞는 방법은 없다. 다만 내 자리에서 통한 방법은 있다. 그것부터 적는다.',
    '좋은 방법은 오래 쓰는 방법이다. 화려한 방법은 대개 오래가지 않는다.',
  ],
  letter: [
    '편지는 상대의 시간에 도착한다. 지금 내 시간이 아니라, 그 사람이 읽을 시간에 맞춰 쓴다.',
    '말로 하면 흘러가 버리는 것이 글로는 남는다. 남는 만큼 조심스러워진다.',
    '보내지 못한 편지도 편지다. 봉투에 넣지 않아도 마음은 이미 그쪽으로 가 있다.',
  ],
  travel: [
    '낯선 곳에서의 하루는 길다. 길다는 것을 알면 돌아와서도 하루를 조금 더 길게 쓸 수 있다.',
    '지도에 없는 것들이 여행의 절반이다. 길을 잃은 시간도 기록의 일부다.',
    '여행에서 잘한 일은 대개 계획에 없던 일이다. 계획은 그 일이 일어나도록 자리를 비워 두는 것이다.',
  ],
  philosophy: [
    '생각은 혼자 완성되지 않는다. 다른 사람의 질문을 거쳐야 모양이 잡힌다.',
    '답을 서두르면 질문이 좁아진다. 질문을 넓게 두고 오래 걷는다.',
    '확신이 생기면 질문이 멈춘다. 질문이 멈추면 생각도 멈춘다. 그래서 확신을 조금 미뤄 둔다.',
  ],
};

const SUBTITLES: Record<string, string[]> = {
  essay: ['지나간 일에 남은 문장', '내 하루의 기록', '경험으로 쓴 네 개의 장'],
  memoir: ['한 사람의 시간을 따라가는 기록', '돌아보는 일에 대하여', '내가 지나온 자리들'],
  novel: ['한 장면에서 시작된 이야기', '틈에서 시작되는 이야기', '네 장으로 된 짧은 소설'],
  practical: ['해 본 것만 적은 방법', '경험에서 나온 원칙', '오늘부터 할 수 있는 일'],
  travel: ['떠난 자리에서 남은 감각', '길 위에서 쓴 네 개의 장', '돌아와서야 알게 된 것'],
  letter: ['한 사람에게 보내는 편지들', '부치지 못한 말들', '너에게 쓰는 네 통의 편지'],
  philosophy: ['답 대신 질문을 남기는 책', '경험에서 시작된 질문 하나', '다시 묻는 일에 대하여'],
  poetry: ['한 이미지에서 시작된 시', '여백에 남긴 말들', '짧은 시 몇 편'],
  lyrics: ['라임으로 쓴 한 곡', '새벽에 적은 가사', '한 장면으로 만든 노래'],
};

const TITLE_FORMS: Record<string, string[]> = {
  essay: ['{w}에 대하여', '{w}의 자리', '{w}에서 시작된 일', '{w}, 그 뒤의 문장'],
  memoir: ['{w}의 시간', '{w}에 대하여', '{w}가 있던 자리'],
  novel: ['{w}의 밤', '마지막 {w}', '{w}{cop} 이름', '{w}의 방'],
  practical: ['{w}의 기술', '{w}부터 시작하는 법', '{w} 하나로 달라지는 것'],
  travel: ['{w}에서 보낸 시간', '{w}까지의 거리', '{w}의 지도'],
  letter: ['{w}에게', '{w}에게 쓰는 편지', '{w}, 잘 지내니', '{w}에게 보내지 못한 편지'],
  philosophy: ['{w}{cop} 질문', '{w}에 대한 답 대신', '{w}, 다시 묻다'],
  poetry: ['{w}의 자리', '{w}처럼', '{w}, 그 곁', '{w}에게'],
  lyrics: ['{w}의 밤', '{w}, 다시', '{w} 라임', '{w}의 후렴'],
};

// ---------------------------------------------------------------- 도구
const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
};

const pick = <T>(arr: T[], seed: number): T => arr[Math.abs(seed) % arr.length];

// 두 문단을 (순서만 바꿔) 모두 쓴다. 문단이 하나뿐이면 한 번만 쓴다.
const pair = (arr: string[], seed: number): string[] => {
  if (arr.length === 0) return [];
  if (arr.length === 1) return [arr[0]];
  const first = Math.abs(seed) % arr.length;
  const second = (first + 1) % arr.length;
  return [arr[first], arr[second]];
};

const BATCHIM_SAFE = (word: string): boolean => {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return true; // 한글이 아니면 받침 있는 것으로 본다
  return (code - 0xac00) % 28 !== 0;
};
const copula = (word: string): string => (BATCHIM_SAFE(word) ? '이라는' : '라는');

const STOP = new Set([
  '그때', '지금', '이제', '우리', '나는', '내가', '네가', '그날', '오늘', '어제', '내일', '사람', '생각',
  '이야기', '문장', '기억', '시간', '마음', '정도', '때문', '그것', '이것', '저것', '거기', '여기', '저기',
  '정말', '너무', '조금', '아주', '많이', '다시', '그냥', '이런', '그런', '저런', '어떤', '무슨', '하나',
  '모두', '서로', '가장', '제일', '하지만', '그리고', '그래서', '그러나', '또는', '동안', '사이', '자리',
]);

const PARTICLES = [
  '에게서', '이라고', '이라는', '에서는', '으로서', '한테서', '에서', '에게', '으로', '라고', '라는',
  '부터', '까지', '보다', '처럼', '만큼', '대로', '밖에', '조차', '마저', '한테', '께서', '이랑',
  '은', '는', '이', '가', '을', '를', '의', '에', '와', '과', '도', '만', '로',
].sort((a, b) => b.length - a.length);

export function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?。])\s+/))
    .map((s) => s.trim().replace(/^[-•*>]\s*/, ''))
    .filter((s) => s.length > 0);
}

function keyword(sentences: string[]): string | null {
  const score = new Map<string, number>();
  sentences.forEach((sentence, i) => {
    for (const raw of sentence.split(/[\s,.!?。·:;"'()[\]]+/)) {
      if (!raw) continue;
      let word = raw;
      const particle = PARTICLES.find((p) => word.length >= p.length + 1 && word.endsWith(p));
      if (particle) word = word.slice(0, -particle.length);
      if (word.length < 2 || word.length > 6) continue;
      if (STOP.has(word)) continue;
      if (/(했|됐|있|없|같|하|되|보|받|싶|않|못|었|았|겠|습|니다|다|면|면서|니까|는데|지만|다가|려고|도록|질|될|할|갈|올)$/.test(word)) continue;
      score.set(word, (score.get(word) ?? 0) + 2 + (particle ? 1 : 0) + (i === 0 ? 1 : 0));
    }
  });
  let best: string | null = null;
  let bestScore = 0;
  for (const [word, value] of score) {
    if (value > bestScore) { best = word; bestScore = value; }
  }
  return best;
}

function shortTitle(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ').replace(/[.!?。]+$/, '');
  if (clean.length <= 20) return clean;
  const cut = clean.slice(0, 20);
  const space = cut.lastIndexOf(' ');
  return (space > 8 ? cut.slice(0, space) : cut).trim();
}

// ---------------------------------------------------------------- 규칙 기반 책
export function composeDraft(text: string, genre: string, count = 4): Draft {
  const n = Math.max(1, Math.min(20, Math.round(Number(count) || 4)));
  if (genre === 'lyrics') return composeLyricsDraft(text, n);
  if (genre === 'poetry') return composePoetryDraft(text, n);
  const g = TEMPLATES[genre] ? genre : 'essay';
  const frames = framesFor(g, n);
  const sentences = splitSentences(text);
  const seed = hash(`${g}:${text}`);
  const word = keyword(sentences);

  const title = word
    ? pick(TITLE_FORMS[g] ?? TITLE_FORMS.essay, seed).replace('{w}', word).replace('{cop}', copula(word))
    : shortTitle(sentences[0] ?? '나의 기록');

  // 저자의 문장을 모든 장에 순서대로 나눠 놓는다(한 장에 몰리지 않게).
  const groups: string[][] = Array.from({ length: n }, () => []);
  const total = sentences.length;
  sentences.forEach((s, i) => {
    const slot = total <= 1 ? 0 : Math.min(n - 1, Math.floor((i * n) / total));
    groups[slot].push(s);
  });

  const bridge = BRIDGE[g] ?? BRIDGE.essay;
  const chapters: DraftChapter[] = frames.map((frame, i) => {
    const quotes = groups[i] ?? [];
    const quoted = quotes.map((q) => `> ${q}`).join('\n\n');
    const parts = [
      ...pair(frame.lead, seed + i * 7),
      quoted,
      pick(frame.ask, seed + i * 11),
      ...pair(frame.body, seed + i * 13),
      ...pair(bridge, seed + i * 5),
      ...pair(frame.close, seed + i * 17),
    ].filter((p) => p && p.trim().length > 0);
    return {
      title: frame.title,
      summary: quotes[0] ? quotes[0].slice(0, 60) : frame.title,
      content: parts.join('\n\n'),
    };
  });

  const palette = PALETTES[g] ?? PALETTES.essay;
  const [primary, secondary] = pick(palette, seed + 3);
  const first = sentences[0] ?? text.trim();

  return {
    title,
    subtitle: pick(SUBTITLES[g] ?? SUBTITLES.essay, seed + 5),
    logline: first
      ? `${first.replace(/\s+/g, ' ').slice(0, 90)} — 여기서 시작한 ${n}개의 장.`
      : `경험 하나에서 시작한 ${n}개의 장.`,
    chapters,
    coverStyle: COVER_STYLE[g] ?? 'minimal',
    primary,
    secondary,
  };
}

// 가사(작사). 규칙 기반으로도 '가사처럼' 나오게: 파트 이름 아래 짧은 행으로 끊고,
// 후렴은 저자의 첫 문장을 훅으로 반복한다(라임·리듬의 정교함은 AI가 맡는다).
const LYRIC_PARTS: Record<number, string[]> = {
  1: ['Chorus'],
  2: ['Verse 1', 'Chorus'],
  4: ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'],
  6: ['Verse 1', 'Pre-Chorus', 'Chorus', 'Verse 2', 'Bridge', 'Outro'],
};

// 위에 없는 파트 수(1·3·5·7…)는 4개를 한 주기로 만들어 낸다(가사에서는 20파트를 쓰지 않는다).
const lyricParts = (count: number): string[] => {
  const fixed = LYRIC_PARTS[count];
  if (fixed) return fixed;
  const out: string[] = [];
  let verse = 1;
  for (let i = 0; i < Math.max(1, count); i++) {
    const step = i % 4;
    if (step === 1) out.push('Chorus');
    else if (step === 3) out.push('Bridge');
    else out.push(`Verse ${verse++}`);
  }
  return out;
};

const lyricLines = (sentence: string): string[] => {
  const clean = sentence.replace(/\s+/g, ' ').replace(/[.!?。]+$/, '').trim();
  if (clean.length <= 18) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 16 && line) {
      lines.push(line.trim());
      line = w;
    } else {
      line = `${line} ${w}`;
    }
  }
  if (line.trim()) lines.push(line.trim());
  // 한 글자짜리 말(내·그)로 줄을 끝내면 어색하다. 다음 줄 앞으로 옮긴다.
  return lines.slice(0, 4).map((l, i, arr) => {
    if (i === arr.length - 1) return l;
    const parts = l.split(' ');
    if (parts.length > 1 && parts[parts.length - 1].length <= 1) {
      const tail = parts.pop() as string;
      arr[i + 1] = `${tail} ${arr[i + 1]}`;
      return parts.join(' ');
    }
    return l;
  });
};

function composeLyricsDraft(text: string, count: number): Draft {
  const parts = lyricParts(count);
  const sentences = splitSentences(text);
  const seed = hash(`lyrics:${text}`);
  const hook = (sentences[0] ?? text.trim().split('\n')[0] ?? '나의 노래').replace(/\s+/g, ' ').slice(0, 40);
  const rest = sentences.slice(1);
  const verseParts = parts.filter((p) => !p.startsWith('Chorus'));
  const per = Math.max(1, Math.ceil(rest.length / Math.max(1, verseParts.length)));
  let cursor = 0;

  const chapters: DraftChapter[] = parts.map((part) => {
    if (part === 'Chorus') {
      const lines = [`${hook}`, `${hook}`, rest.length ? lyricLines(rest[0])[0] : hook].filter(Boolean);
      return { title: part, summary: hook.slice(0, 60), content: lines.join('\n') };
    }
    const chunk = rest.length ? rest.slice(cursor, cursor + 2) : [hook];
    cursor += 2;
    const lines = (chunk.length ? chunk : [hook]).flatMap(lyricLines).slice(0, 4);
    return { title: part, summary: (chunk[0] ?? hook).slice(0, 60), content: lines.join('\n') };
  });

  const word = keyword(sentences);
  const title = word ? pick(TITLE_FORMS.lyrics, seed).replace('{w}', word) : shortTitle(sentences[0] ?? '나의 노래');
  const palette = PALETTES.lyrics;
  const [primary, secondary] = pick(palette, seed + 3);

  return {
    title,
    subtitle: pick(SUBTITLES.lyrics, seed + 5),
    logline: `${hook} — 여기서 시작한 한 곡.`,
    chapters,
    coverStyle: COVER_STYLE.lyrics,
    primary,
    secondary,
  };
}

// 시. 규칙 기반으로도 '시처럼' 나오게: 저자의 문장을 짧은 행으로 끊고, 중간에 한 번 여백(연)을 둔다.
// AI를 쓸 수 없어도 산문이 아니라 행으로 끊긴 글이 나오게 하는 것이 목적이다.
const poemLines = (sentence: string): string[] => {
  const clean = sentence.replace(/\s+/g, ' ').replace(/[.!?。]+$/, '').trim();
  if (!clean) return [];
  if (clean.length <= 20) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 18 && line) {
      lines.push(line.trim());
      line = w;
    } else {
      line = `${line} ${w}`;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines.slice(0, 4);
};

function composePoetryDraft(text: string, count: number): Draft {
  const n = count;
  const sentences = splitSentences(text);
  const seed = hash(`poetry:${text}`);
  const groups: string[][] = Array.from({ length: n }, () => []);
  const total = sentences.length;
  sentences.forEach((s, i) => {
    const slot = total <= 1 ? 0 : Math.min(n - 1, Math.floor((i * n) / total));
    groups[slot].push(s);
  });
  // 저자 문장이 모자라면 입력한 줄을 그대로 나눠 쓴다(없는 사건을 지어내지 않는다).
  const rawLines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const seen = new Set<string>();

  const chapters: DraftChapter[] = groups.map((group, i) => {
    const chunk = group.length ? group : rawLines.length ? rawLines : [text.trim()];
    // 한 편이 한두 행으로 끝나지 않도록, 저자의 다른 문장을 이어 붙인다(문장을 새로 지어내지는 않는다).
    const pool = [...chunk];
    let cursor = 0;
    while (pool.flatMap(poemLines).length < 4 && cursor < sentences.length) {
      const extra = sentences[(i + cursor) % sentences.length];
      if (!pool.includes(extra)) pool.push(extra);
      cursor += 1;
    }
    const lines = pool.flatMap(poemLines).slice(0, 8);
    // 다섯 행이 넘으면 가운데에서 한 번 띄우는다(두 연).
    const content = lines.length >= 5
      ? [...lines.slice(0, Math.ceil(lines.length / 2)), '', ...lines.slice(Math.ceil(lines.length / 2))].join('\n')
      : lines.join('\n');
    const word = keyword(chunk) ?? keyword(sentences);
    let title = word
      ? pick(TITLE_FORMS.poetry, seed + i * 13).replace('{w}', word)
      : shortTitle(chunk[0] ?? '시');
    if (seen.has(title)) title = shortTitle(chunk[0] ?? `${title} ${i + 1}`);
    seen.add(title);
    return { title, summary: (lines[0] ?? '').slice(0, 60), content };
  });

  const word = keyword(sentences);
  const bookTitle = word ? pick(TITLE_FORMS.poetry, seed).replace('{w}', word) : shortTitle(sentences[0] ?? '시');
  const [primary, secondary] = pick(PALETTES.poetry, seed + 3);

  return {
    title: bookTitle,
    subtitle: pick(SUBTITLES.poetry, seed + 5),
    logline: `${(sentences[0] ?? text.trim()).replace(/\s+/g, ' ').slice(0, 90)} — 여기서 시작한 시 ${n}편.`,
    chapters,
    coverStyle: COVER_STYLE.poetry,
    primary,
    secondary,
  };
}

// ---------------------------------------------------------------- 모델 지시문
// 한 번에 다 쓰라고 하면 모델이 장을 짧게 끊는다. 그래서 설계도(제목·부제·장 제목)와
// 장 쓰기를 나눠 부르고, 장마다 한 번씩 분량을 채운다.
// 장수(1·2·4·5·20)와 스타일 요청은 사용자가 첫 화면에서 고른 값이다.
export const aiPlanSystem = (count = 4, genre = 'essay') => {
  if (genre === 'lyrics') {
    return [
      '너는 한국어 노래 가사를 기획하는 작사가다. 독자가 적어 준 경험(또는 프롬프트)으로 한 곡의 설계도를 만든다.',
      `곡 제목·부제·한 줄 소개를 짓고, 정확히 ${count}개 파트의 이름과 한 줄 설명을 정한다. 가사는 쓰지 않는다.`,
      `파트는 다음 순서에서 앞에서부터: ${lyricParts(count).join(', ')}.`,
      '제목은 18자 이내, 부제는 22자 이내, 한 줄 소개는 60자 이내.',
      '독자가 쓴 낱말과 사실을 살린다. 독자가 쓰지 않은 사건·인물·숫자를 지어내지 않는다.',
      '출력은 JSON 하나만. 설명·머리말·코드블록 없이 다음 형식:',
      '{"title":"...","subtitle":"...","logline":"...","chapters":[{"title":"Verse 1","summary":"한 줄 설명"}]}',
    ].join('\n');
  }
  if (genre === 'letter') {
    return [
      '너는 한국어 편지집을 기획하는 편집자다. 독자가 적어 준 경험(또는 프롬프트)으로 편지집 한 권의 설계도를 만든다.',
      `편지집 제목·부제·한 줄 소개를 짓고, 정확히 ${count}통의 편지 제목과 각 편지에 담을 한 줄 요약을 정한다. 편지 본문은 쓰지 않는다.`,
      '편지 제목은 받는 사람과 계기가 드러나게 짓는다(예: "○○에게", "그날 이후의 너에게"). 독자가 쓴 사람만 쓰고, 이름이 없으면 "너에게" 같은 호칭을 쓴다.',
      '제목은 18자 이내, 부제는 22자 이내, 한 줄 소개는 60자 이내. 편지 제목은 서로 달라야 한다.',
      '독자가 쓴 낱말과 사실을 살린다. 독자가 쓰지 않은 사건·인물·숫자·장소를 지어내지 않는다.',
      '출력은 JSON 하나만. 설명·머리말·코드블록 없이 다음 형식:',
      '{"title":"...","subtitle":"...","logline":"...","chapters":[{"title":"○○에게","summary":"한 줄 요약"}]}',
    ].join('\n');
  }
  if (genre === 'poetry') {
    return [
      '너는 한국어 시집을 기획하는 시인이다. 독자가 적어 준 경험(또는 프롬프트)으로 시집 한 권의 설계도를 만든다.',
      `시집 제목·부제·한 줄 소개를 짓고, 정확히 ${count}편의 시 제목과 그 시에 담을 이미지 한 줄을 정한다. 시는 쓰지 않는다.`,
      '시 제목은 12자 이내. 서로 다른 제목이어야 하고, 제목만 읽어도 장면이 떠오르게 짓는다.',
      '부제는 22자 이내, 한 줄 소개는 60자 이내.',
      '독자가 쓴 낱말과 사실을 살린다. 독자가 쓰지 않은 사건·인물·숫자를 지어내지 않는다.',
      '출력은 JSON 하나만. 설명·머리말·코드블록 없이 다음 형식:',
      '{"title":"...","subtitle":"...","logline":"...","chapters":[{"title":"시 제목","summary":"이 시에 담을 이미지 한 줄"}]}',
    ].join('\n');
  }
  return [
    '너는 한국어 단행본을 기획하는 편집자다. 독자가 적어 준 경험(또는 프롬프트)으로 책 한 권의 설계도를 만든다.',
    `장르에 맞는 제목·부제·한 줄 소개를 짓고, 정확히 ${count}장의 제목과 한 줄 요약을 정한다. 본문은 쓰지 않는다.`,
    '독자가 쓴 낱말과 사실을 살린다. 독자가 쓰지 않은 사건·인물·숫자·장소를 지어내지 않는다.',
    '제목은 18자 이내, 부제는 22자 이내, 한 줄 소개는 60자 이내. 장 제목은 서로 달라야 한다.',
    '출력은 JSON 하나만. 설명·머리말·코드블록 없이 다음 형식:',
    '{"title":"...","subtitle":"...","logline":"...","chapters":[{"title":"...","summary":"한 줄 요약"}]}',
  ].join('\n');
};

export const aiPlanUser = (text: string, genre: string, style?: string) =>
  [
    `장르: ${genreLabel(genre)}`,
    style?.trim() ? `스타일 요청(이 결을 따를 것): ${style.trim()}` : '',
    `독자가 적은 글:\n${text.slice(0, 3000)}`,
  ].filter(Boolean).join('\n');

// 편지: 한 장이 한 통의 편지다. 받는 사람을 부르는 첫 줄과 말하듯 쓰는 문장이 핵심이다.
const LETTER_SYSTEM = [
  '너는 한국어로 편지를 쓰는 사람이다. 맡은 편지 한 통만 쓴다.',
  '본문만 출력한다. 제목·번호·설명·인용부호·JSON을 붙이지 않는다.',
  '첫 줄은 받는 사람을 부르는 말이나 안부로 시작한다("○○에게", "잘 지내?" 같은 한 줄). 그 한 줄은 지우지 않는다.',
  '말하듯 쓴다. 1인칭으로, 상대를 "너" 또는 "당신"으로 부른다. 문어체 설명이 아니라 편지의 말투다.',
  '분량은 공백 포함 500~700자다. 문단은 3~4개, 문단마다 문장 2~4개.',
  '마지막은 서명 대신 남기고 싶은 한 문장으로 닫는다.',
  '독자가 쓴 사실·인물·장면을 그대로 살린다. 독자가 쓰지 않은 사건·인물·숫자·장소를 지어내지 않는다.',
  '비유는 한 편에 한 번까지만. "여러분", "우리 모두", "결국" 같은 상투어를 쓰지 않는다.',
  '앞 편지의 말투를 이어받고, 다음 편지를 예고하지 않는다. 이 편지 안에서 시작해 이 편지 안에서 머문다.',
].join('\n');

const CHAPTER_SYSTEM = [
  '너는 한국어 단행본을 쓰는 작가다. 맡은 장 하나만 쓴다.',
  '본문만 출력한다. 제목·번호·설명·인용부호·JSON을 붙이지 않는다.',
  '분량은 공백 포함 500~700자다. 문단은 4개, 문단마다 문장 3~4개. 아주 짧은 문장만으로 문단을 끝내지 않는다.',
  '글을 200자에서 끊으면 안 된다. 마지막 문단까지 반드시 쓴다.',
  '독자가 쓴 표현과 사실을 그대로 살린다. 독자가 쓰지 않은 사건·인물·숫자·장소를 지어내지 않는다.',
  '비유는 한 장에 한 번까지만. "여러분", "우리 모두", "결국" 같은 상투어를 쓰지 않는다.',
  '앞 장의 마지막 분위기를 이어받고, 다음 장을 예고하지 않는다. 장 안에서 시작해 장 안에서 머문다.',
].join('\n');

// 가사: 라임(각운)과 리듬이 이 장르의 핵심이다.
const LYRICS_SYSTEM = [
  '너는 한국어로 가사를 쓰는 작사가다. 맡은 파트 하나만 쓴다.',
  '첫 줄에 파트 이름(Verse 1, Pre-Chorus, Chorus, Verse 2, Bridge, Outro 중 하나)을 쓰지 않는다. 맡은 파트의 가사 행만 쓴다.',
  '한 행은 짧게, 6~14음절. 한 파트는 4~8행.',
  '라임을 가장 중요하게 본다. 행 끝 소리가 규칙적으로 겁치게(각운), 필요하면 행 안에서도 소리를 맞춘다(내부 각운·유사 라임). 라임을 위해 어색한 말을 만들지는 않는다.',
  'Chorus는 가장 중독성 있게. 한 줄을 훅으로 삼아 반복하고, 듣는 사람이 따라 부를 수 있게 짧게 쓴다.',
  'Verse는 장면을 구체적으로: 보이는 것, 들리는 것, 손에 닿는 것.',
  'Bridge는 지금까지와 다른 소리로 한 번 꿍는다. Outro는 훅을 남기고 끍는다.',
  '독자가 준 사실·인물·지명만 쓴다. 새로운 사건을 지어내지 않는다.',
  '가사만 출력한다. 해설·설명·따옴표·제목을 붙이지 않는다.',
].join('\n');

// 시: 행과 연, 함축과 여백이 이 장르의 핵심이다. 산문처럼 쓰면 시가 아니다.
const POETRY_SYSTEM = [
  '너는 한국어로 시를 쓰는 시인이다. 맡은 시 한 편만 쓴다.',
  '시의 행만 출력한다. 제목·번호·설명·따옴표·JSON을 붙이지 않는다.',
  '한 행은 4~14음절로 짧게. 한 편은 6~14행. 연(stanza)은 2~4개로 나누고 연 사이는 빈 줄 하나로 띄운다.',
  '설명하지 않고 보여 준다. 감정을 직접 이름 붙이지 않고, 이미지와 여백으로 남긴다.',
  '명사와 동사를 살린다. 형용사·부사는 꼭 필요한 곳에만 쓴다.',
  '운율을 살린다. 행 끝 소리를 반복하거나 같은 문장 구조를 되풀이해 리듬을 만든다.',
  '"여러분", "우리 모두", "결국" 같은 상투어와, 인생은 여행이다 같은 상투적 비유를 쓰지 않는다.',
  '독자가 준 사실·인물·지명·사물만 쓴다. 새로운 사건을 지어내지 않는다.',
  '앞 시의 마지막 이미지를 이어받되, 다음 시를 예고하지 않는다. 한 편 안에서 시작해 한 편 안에서 머문다.',
].join('\n');

export const aiChapterSystem = (genre = 'essay') =>
  genre === 'lyrics' ? LYRICS_SYSTEM
    : genre === 'poetry' ? POETRY_SYSTEM
      : genre === 'letter' ? LETTER_SYSTEM
        : CHAPTER_SYSTEM;

export function aiChapterUser(input: {
  text: string; genre: string; title: string; subtitle: string; logline: string;
  items: { no: number; title: string; summary: string }[]; no: number; style?: string;
}): string {
  const poetry = input.genre === 'poetry';
  const lyrics = input.genre === 'lyrics';
  const unit = lyrics ? '파트' : poetry ? '편' : '장';
  const list = input.items.map((c) => `${c.no}${unit}. ${c.title} — ${c.summary}`).join('\n');
  const item = input.items.find((c) => c.no === input.no) ?? input.items[0];
  const task = `이번에 쓸 ${unit}: ${input.no}${unit}. ${item?.title ?? ''} — ${item?.summary ?? ''}`;
  const ask = lyrics
    ? '이 파트의 가사만 4~8행으로 쓴다. 행 끝 라임을 맞춘다.'
    : poetry
      ? '이 시 한 편만 6~14행으로 쓴다. 연은 2~4개, 연 사이는 빈 줄 하나. 행 끝 소리를 살려 운율을 만든다.'
      : input.genre === 'letter'
        ? '이 편지 한 통만 500~700자로 쓴다. 받는 사람을 부르는 말로 시작하고, 끝은 서명 대신 한 문장으로 닫는다.'
        : '이 장의 본문만 500~700자로 쓴다.';
  return [
    `장르: ${genreLabel(input.genre)}`,
    `작품 제목: ${input.title}`,
    input.subtitle ? `부제: ${input.subtitle}` : '',
    input.logline ? `한 줄 소개: ${input.logline}` : '',
    input.style?.trim() ? `스타일 요청(이 결을 따를 것): ${input.style.trim()}` : '',
    `전체 구성:\n${list}`,
    `독자가 적은 글:\n${input.text.slice(0, 3000)}`,
    task,
    ask,
  ].filter(Boolean).join('\n\n');
}

export type BookPlan = { title: string; subtitle: string; logline: string; chapters: { title: string; summary: string }[] };

// ---------------------------------------------------------------- 이어 쓰기
// 이미 쓴 장의 본문에서 '이 작품의 문체 지문'을 뽑는다. 장마다 같은 지문을 넣어야 말투·시점이 달라지지 않는다.
export const aiToneSystem = [
  '너는 문체를 읽어 내는 편집자다. 주어진 작품의 이미 쓰인 본문만 읽는다.',
  '이어 쓸 사람이 그대로 따라야 할 "문체 지문"을 한국어 한 단락(6줄 이내)으로 적는다.',
  '반드시 담을 것: 서술 인칭(1인칭/3인칭)과 서술자, 시제(과거/현재), 어미·말통(해라체/해요체/합쇼체/문어체), 문장 길이와 호흡, 문단 구성, 자주 쓰는 접속·부사·비유, 인물을 부르는 방식.',
  '본문에 실제로 나온 것만 쓴다. 추측하거나 평가하지 않고, 새 문장을 쓰지 않는다.',
  '출력은 그 지문만. 머리말·목록 기호·인사말을 붙이지 않는다.',
].join('\n');

export const aiToneUser = (input: { genre: string; title: string; body: string }) =>
  [`장르: ${genreLabel(input.genre)}`, `작품: ${input.title}`, `이미 쓴 본문:\n${input.body.slice(0, 4500)}`].join('\n\n');

// 이어 붙일 장들의 제목·한 줄 요약만 정한다(이미 쓴 장과 겹치지 않게).
export const aiContinuePlanSystem = (count: number, genre = 'essay') => {
  const unit = genre === 'lyrics' ? '파트' : genre === 'poetry' ? '편' : '장';
  return [
    '너는 이어 쓰는 책의 편집자다. 이미 쓰인 작품에 뒤이어 붙일 장들의 제목과 한 줄 요약만 정한다. 본문은 쓰지 않는다.',
    `정확히 ${count}${unit}의 제목과 한 줄 요약을 낸다.`,
    '이미 있는 장 제목과 겹치지 않는다. 앞 장에서 연 흐름을 이어받아 자연스럽게 다음으로 넘어간다.',
    '작품의 말투·시점·소재를 그대로 유지한다. 새 인물·새 사건을 함부로 만들지 않는다.',
    '출력은 JSON 하나만. 설명·머리말·코드블록 없이 다음 형식:',
    '{"chapters":[{"title":"...","summary":"한 줄 요약"}]}',
  ].join('\n');
};

export const aiContinuePlanUser = (input: {
  genre: string; title: string; logline: string; tone?: string; tail: string;
  existingTitles: string[]; direction?: string;
}) =>
  [
    `장르: ${genreLabel(input.genre)}`,
    `작품 제목: ${input.title}`,
    input.logline ? `한 줄 소개: ${input.logline}` : '',
    input.tone?.trim() ? `[문체 지문]\n${input.tone.trim()}` : '',
    input.existingTitles.length ? `이미 쓴 장:\n${input.existingTitles.join(' / ')}` : '',
    input.tail ? `마지막 장 본문(끝부분):\n${input.tail.slice(-1200)}` : '',
    input.direction?.trim() ? `이어 쓸 방향(저자 요청): ${input.direction.trim()}` : '',
  ].filter(Boolean).join('\n\n');

const CONTINUE_LOCK = [
  '너는 이미 쓰인 작품을 이어 쓰는 작가다. 앞 장과 같은 작품의 다음 장 하나만 쓴다.',
  '문체 지문과 앞 장 본문을 그대로 따른다. 시점·인물 호칭·시제·어미·문장 길이·문단 호흡을 바꾸지 않는다.',
  '앞 장이 끝난 자리에서 시작한다. 앞 장을 요약하거나 되풀이하지 않고, 새로 시작하지도 않는다.',
  '인물·사물·장소·고유명사는 앞 장에 나온 그대로 쓴다. 새 인물·새 사건을 만들지 않는다.',
  '방향이 주어지면 그 방향으로 전개하되 말투는 그대로 둔다.',
  '다음 장을 예고하지 않는다. 이 장 안에서 시작해 이 장 안에서 머문다.',
].join('\n');

export const aiContinueChapterSystem = (genre = 'essay') => [aiChapterSystem(genre), CONTINUE_LOCK].join('\n\n');

export function aiContinueChapterUser(input: {
  genre: string; title: string; subtitle: string; logline: string; tone?: string; tail: string;
  existingTitles: string[]; items: { no: number; title: string; summary: string }[];
  no: number; direction?: string; style?: string;
}): string {
  const poetry = input.genre === 'poetry';
  const lyrics = input.genre === 'lyrics';
  const unit = lyrics ? '파트' : poetry ? '편' : '장';
  const list = input.items.map((c) => `${c.no}${unit}. ${c.title} — ${c.summary}`).join('\n');
  const item = input.items.find((c) => c.no === input.no) ?? input.items[0];
  const task = `이번에 쓸 ${unit}: ${input.no}${unit}. ${item?.title ?? ''} — ${item?.summary ?? ''} (이번에 이어 쓰는 ${input.items.length}${unit} 중 ${input.items.findIndex((c) => c.no === input.no) + 1}번째)`;
  const ask = lyrics
    ? '이 파트의 가사만 4~8행으로 쓴다. 앞 파트의 행 끝 라임과 리듬을 그대로 잇는다.'
    : poetry
      ? '이 시 한 편만 6~14행으로 쓴다. 앞 시의 이미지와 목소리를 이어받고, 연은 2~4개로 나눈다.'
      : input.genre === 'letter'
        ? '이 편지 한 통만 500~700자로 쓴다. 받는 사람을 부르는 말로 시작하고, 앞 편지의 말투를 잇되 같은 인사로 반복하지 않는다.'
        : '이 장의 본문만 500~700자로 쓴다. 첫 문장은 앞 장의 마지막 문장에서 자연스럽게 이어지게 쓴다.';
  return [
    `장르: ${genreLabel(input.genre)}`,
    `작품 제목: ${input.title}`,
    input.subtitle ? `부제: ${input.subtitle}` : '',
    input.logline ? `한 줄 소개: ${input.logline}` : '',
    input.style?.trim() ? `저자가 처음 고른 스타일: ${input.style.trim()}` : '',
    input.tone?.trim() ? `[이 작품의 문체 지문 — 그대로 따른다]\n${input.tone.trim()}` : '',
    input.existingTitles.length ? `[이미 쓴 ${unit}]\n${input.existingTitles.join(' / ')}` : '',
    input.tail ? `[앞 장 본문의 끝부분 — 이 문장들에 이어 쓴다]\n${input.tail.slice(-1600)}` : '',
    `[이어 붙일 ${unit}]\n${list}`,
    input.direction?.trim() ? `저자가 원한 이어질 방향: ${input.direction.trim()}` : '',
    task,
    ask,
  ].filter(Boolean).join('\n\n');
}

// 설계도를 못 받았을 때: 이미 있는 문장에서 제목만 빌려 온다(새 사건을 지어내지 않는다).
export function outlineFromText(text: string, count: number, unit = '장'): { title: string; summary: string }[] {
  const sentences = splitSentences(text).filter((s) => s.length >= 2);
  const seen = new Set<string>();
  return Array.from({ length: count }, (_, i) => {
    const seed = sentences[i % Math.max(1, sentences.length)] ?? '';
    let title = shortTitle(seed) || `${i + 1}${unit}`;
    if (seen.has(title)) title = `${title} ${i + 1}`;
    seen.add(title);
    return { title, summary: '' };
  });
}

// 설계도 JSON을 읽는다. 배열이 겹겹이 온 경우(모델이 자주 그러는)도 펴서 받는다.
// count는 사용자가 고른 장수(2·4·6). 그만큼만 받고, 한 장 모자라면 받아 준다(나머지는 규칙 기반이 붙인다).
export function parsePlan(raw: string, count = 4, unit = '장'): BookPlan | null {
  try {
    const body = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
    const data = JSON.parse(body) as Record<string, unknown>;
    const flat: { title?: string; summary?: string }[] = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) { value.forEach(walk); return; }
      if (value && typeof value === 'object') {
        const row = value as { title?: string; summary?: string };
        if (row.title) flat.push(row);
      }
    };
    walk(data.chapters);
    const chapters = flat.slice(0, count).map((c, i) => ({
      // 모델이 붙이는 번호·마침표('3장. ', '3. ', '- ')를 걺어 낸다.
      title: String(c.title ?? '')
        .replace(/^\s*\d+\s*(장|편|파트|\.|\)|:)\s*/, '')
        .replace(/^[\s.·\-–—:)\]]+/, '')
        .trim().slice(0, 30) || `${i + 1}${unit}`,
      summary: String(c.summary ?? '').trim().slice(0, 80),
    }));
    // 설계도가 조금 모자라도 받는다(모자란 장은 부르는 쪽이 규칙 기반 제목으로 채운다).
    if (chapters.length < Math.min(count, 2)) return null;
    const seen = new Set<string>();
    chapters.forEach((c, i) => {
      if (seen.has(c.title)) c.title = `${i + 1}${unit}`;
      seen.add(c.title);
    });
    return {
      title: String(data.title ?? '').trim().slice(0, 40),
      subtitle: String(data.subtitle ?? '').trim().slice(0, 60),
      logline: String(data.logline ?? '').trim().slice(0, 120),
      chapters,
    };
  } catch {
    return null;
  }
}

// 모델이 쓴 장 본문에서 군더더기(코드블록, 제목 줄, 따옴표)를 걷어 낸다.
// 가사는 행이 짧아서 '짧은 첫 줄 지우기'를 건너뛰다(버스 행이 지워지지 않게).
export function cleanChapter(raw: string, genre = 'essay'): string {
  let text = raw.trim();
  text = text.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '');
  const lines = text.split('\n');
  if (genre === 'poetry') {
    // 시에서는 짧은 첫 행이 곧 시의 시작이다. 어떤 행도 지우지 않는다(연 사이 빈 줄만 정리).
  } else if (genre === 'letter') {
    // 편지의 첫 줄은 받는 사람을 부르는 말('○○에게')일 수 있다. 짧다고 지우지 않는다.
    while (lines.length > 1) {
      const first = lines[0].trim();
      if (!first) { lines.shift(); continue; }
      if (/^(\*\*)?\s*\d+\s*장[.:)]?/.test(first) || /^#{1,3}\s/.test(first)) { lines.shift(); continue; }
      break;
    }
  } else if (genre !== 'lyrics') {
    while (lines.length > 1) {
      const first = lines[0].trim();
      if (!first) { lines.shift(); continue; }
      if (/^(#|\*\*)?\s*\d+\s*장[.:)]?/.test(first) || /^#{1,3}\s/.test(first) || first.length <= 12) {
        lines.shift();
        continue;
      }
      break;
    }
  } else {
    // 가사에서는 파트 이름만 따로 쓴 첫 줄을 지우다(화면이 이미 파트 제목을 보여 준다).
    while (lines.length > 1 && /^\s*(verse|pre-chorus|chorus|bridge|outro|후렴|벗스|브릿지)\s*\d*\s*[:.]?\s*$/i.test(lines[0])) lines.shift();
  }
  text = lines.join('\n').trim();
  text = text.replace(/^["'“”]+|["'“”]+$/g, '').trim();
  // 문단 사이 빈 줄을 정리한다(한 줄 띄우기).
  text = text.replace(/\n{3,}/g, '\n\n');
  return text;
}
