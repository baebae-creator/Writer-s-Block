// 출판 MCP(genres.py)와 같은 장르 키. MVP는 에세이부터 열고 나머지는 '곧 열림'으로 보여 준다.
export type GenreKey =
  | 'essay' | 'novel' | 'poetry' | 'philosophy' | 'memoir'
  | 'practical' | 'travel' | 'letter' | 'screenplay' | 'children' | 'lyrics';

export const GENRES: { key: GenreKey; name: string; hint: string; open: boolean }[] = [
  { key: 'essay', name: '에세이', hint: '경험 한 장면에서 생각을 넓히는 글', open: true },
  { key: 'memoir', name: '회고록', hint: '삶의 전환점을 따라가는 기록', open: true },
  { key: 'novel', name: '소설', hint: '경험을 인물과 사건으로 바꾼 이야기', open: true },
  { key: 'poetry', name: '시', hint: '한 이미지로 압축한 순간', open: true },
  { key: 'travel', name: '여행기', hint: '그곳에서 달라진 감각', open: true },
  { key: 'letter', name: '편지', hint: '한 사람에게 보내는 말', open: true },
  { key: 'practical', name: '실용서', hint: '내가 겪고 알아낸 방법', open: true },
  { key: 'philosophy', name: '철학', hint: '경험에서 나온 질문 하나', open: true },
  { key: 'lyrics', name: '작사', hint: '라임과 리듬으로 쓰는 노래 가사', open: true },
  { key: 'children', name: '동화', hint: '아이에게 들려주는 이야기', open: true },
  { key: 'screenplay', name: '시나리오', hint: '장면과 대사로, 영상까지', open: true },
];

export const genreName = (key: string) => GENRES.find((g) => g.key === key)?.name ?? key;
