// 책 디자인 테마 12종 — 잘 팔리는 책 표지를 장르별로 나눠 정리한 케이스.
// 표지·목차·장 시작 쪽·본문 글꼴이 한 세트로 움직인다. 출판 MCP(book_publisher_mcp/themes.py)와 키·색이 같다.
// AI가 새 디자인을 지어내지 않고, 이 12종 가운데 하나를 고른다(품질이 들쭉날쭉하지 않게).

export type ThemeKey =
  | 'line_art'
  | 'white_type'
  | 'lit_space'
  | 'series_frame'
  | 'painterly'
  | 'letter'
  | 'type_bold'
  | 'number'
  | 'grid_check'
  | 'noir'
  | 'photo_year'
  | 'round_kids';

export type BookTheme = {
  key: ThemeKey;
  name: string;
  fit: string; // 맞는 글
  rule: string; // 한 줄 규칙
  bg: string; // 표지 바탕
  fg: string; // 표지 글자
  accent: string; // 포인트 색
  toc: 'essay' | 'poetry' | 'magazine';
  opener: 'classic' | 'modern' | 'minimal';
  body: 'serif' | 'sans';
};

export const THEMES: BookTheme[] = [
  { key: 'line_art', name: '감성 라인 일러스트', fit: '일상·여행·위로 에세이', rule: '크림 바탕에 한 색 선 그림, 제목은 아래쪽 명조', bg: '#F4ECDF', fg: '#2F3A3D', accent: '#3E6B7A', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'white_type', name: '여백 타이포', fit: '사색·짧은 산문·단상', rule: '흰 바탕, 세로쓰기 제목 하나', bg: '#FFFFFF', fg: '#222222', accent: '#8A8278', toc: 'poetry', opener: 'minimal', body: 'serif' },
  { key: 'lit_space', name: '불 켜진 공간', fit: '따뜻한 옴니버스·힐링 소설', rule: '밤하늘 아래 불 켜진 가게 하나', bg: '#22304A', fg: '#F6EBD2', accent: '#F5C76A', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'series_frame', name: '시리즈 프레임', fit: '시·짧은 글 모음', rule: '테두리 틀 + 작은 컷 + 번호', bg: '#F0E9DA', fg: '#2E3324', accent: '#D9894A', toc: 'poetry', opener: 'minimal', body: 'serif' },
  { key: 'painterly', name: '회화·질감', fit: '장편·가족사·시대 소설', rule: '그림 70%, 아래 제목 띠 30%', bg: '#8E3A2C', fg: '#3B1F1A', accent: '#E8B04A', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'letter', name: '봉투와 우표', fit: '편지·축사·기념 문집', rule: '봉투·우표 모티프, 받는 사람을 제목에', bg: '#F7E3E0', fg: '#5A3A44', accent: '#C77C8A', toc: 'essay', opener: 'minimal', body: 'serif' },
  { key: 'type_bold', name: '타이포가 곧 그림', fit: '습관·동기부여·성장', rule: '아주 굵은 제목이 표지를 채움, 원색 하나', bg: '#F6E04B', fg: '#111111', accent: '#111111', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'number', name: '숫자 하나로 승부', fit: '재테크·경제·커리어', rule: '짙은 남색, 핵심 숫자 하나 크게', bg: '#0F2A44', fg: '#FFFFFF', accent: '#3DD9A4', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'grid_check', name: '격자와 체크', fit: '방법서·가이드·교재', rule: '흰 바탕, 대상 띠지, 항목 격자', bg: '#FFFFFF', fg: '#1B1B1B', accent: '#E5483B', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'noir', name: '검정과 한 점의 빨강', fit: '추리·범죄·공포', rule: '어두운 바탕, 굵은 고딕, 빨강은 한 곳', bg: '#0E0E10', fg: '#F2F2F2', accent: '#D7262E', toc: 'magazine', opener: 'modern', body: 'serif' },
  { key: 'photo_year', name: '사진 한 장 + 연도', fit: '자서전·회고록·가족사', rule: '흑백 사진 자리, 연도, 묵직한 명조', bg: '#ECE6DA', fg: '#2A2622', accent: '#7A6F60', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'round_kids', name: '둥근 캐릭터', fit: '동화·그림책', rule: '밝은 원색, 크고 둥근 주인공', bg: '#8ECAE6', fg: '#073B4C', accent: '#FFD166', toc: 'essay', opener: 'minimal', body: 'sans' },
];

export const themeOf = (key?: string | null): BookTheme | null => THEMES.find((t) => t.key === key) ?? null;

const GENRE_DEFAULT: Record<string, ThemeKey> = {
  essay: 'line_art',
  memoir: 'photo_year',
  letter: 'letter',
  novel: 'painterly',
  poetry: 'series_frame',
  travel: 'line_art',
  practical: 'grid_check',
  philosophy: 'white_type',
  lyrics: 'type_bold',
  children: 'round_kids',
  screenplay: 'noir',
};

// 원고를 읽고 테마를 고른다: 장르 기본값에서 출발해, 내용에 뚜렷한 신호가 있으면 바꾼다.
export function suggestTheme(genre: string, text: string): ThemeKey {
  const t = text.slice(0, 4000);
  const has = (words: string[]) => words.filter((w) => t.includes(w)).length;
  if (genre === 'novel' || genre === 'screenplay') {
    if (has(['살인', '범인', '형사', '사건', '시체', '실종', '추리', '용의자']) >= 2) return 'noir';
    if (has(['편의점', '가게', '식당', '서점', '카페', '골목', '불빛', '단골']) >= 2) return 'lit_space';
  }
  if (genre === 'practical' || genre === 'essay' || genre === 'philosophy') {
    if (has(['투자', '주식', '수익', '월급', '저축', '부동산', '자산', '%']) >= 2) return 'number';
    if (has(['습관', '성장', '루틴', '목표', '동기', '실행']) >= 2) return 'type_bold';
  }
  if (has(['엄마에게', '아빠에게', '당신에게', '보고 싶은', '사랑하는']) >= 2 && genre !== 'poetry') return 'letter';
  return GENRE_DEFAULT[genre] ?? 'line_art';
}
