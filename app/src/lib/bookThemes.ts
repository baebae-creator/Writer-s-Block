// 책 디자인 테마 42종 — 잘 팔리는 책 표지를 장르별로 나눠 정리한 케이스(기본 12종 + 배치형 30종).
// 표지·목차·장 시작 쪽·본문 글꼴이 한 세트로 움직인다. 출판 MCP(book_publisher_mcp/themes.py)와 키·색이 같다.
// AI가 새 디자인을 지어내지 않고, 이 가운데 하나를 고른다(품질이 들쭉날쭉하지 않게).
// photo: true 인 양식은 저자 사진을 넣을 수 있다(없으면 자리 표시 도형). mono: 사진을 흑백으로.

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
  | 'round_kids'
  | 'band_ink' | 'band_coral' | 'split_forest' | 'split_navy'
  | 'frame_photo_cream' | 'frame_photo_black' | 'full_photo_dusk' | 'full_photo_mono'
  | 'circle_photo_pastel' | 'circle_photo_sage' | 'polaroid_red' | 'polaroid_blue'
  | 'arch_photo' | 'arch_moon' | 'stripes_retro' | 'stripes_mono'
  | 'initial_red' | 'initial_ink' | 'corner_mint' | 'corner_orange'
  | 'vertical_sans' | 'dots_kids' | 'dots_quiet' | 'horizon_sunset'
  | 'horizon_sea' | 'stamp_violet' | 'stamp_green' | 'diagonal_red'
  | 'diagonal_night' | 'noir_photo';

/** 배치형 양식(30종)의 뼈대. 같은 뼈대에 색·글꼴만 달리해 여러 양식을 만든다. */
export type Layout =
  | 'band' | 'split' | 'frame_photo' | 'full_photo' | 'circle_photo' | 'polaroid' | 'arch'
  | 'stripes' | 'initial' | 'corner' | 'vertical' | 'dots' | 'horizon' | 'stamp' | 'diagonal';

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
  layout?: Layout; // 배치형 양식만
  photo?: boolean; // 저자 사진을 넣을 수 있는 양식
  mono?: boolean; // 사진을 흑백으로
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
  { key: 'photo_year', name: '사진 한 장 + 연도', fit: '자서전·회고록·가족사', rule: '흑백 사진 자리, 연도, 묵직한 명조', bg: '#ECE6DA', fg: '#2A2622', accent: '#7A6F60', toc: 'essay', opener: 'classic', body: 'serif', photo: true, mono: true },
  { key: 'round_kids', name: '둥근 캐릭터', fit: '동화·그림책', rule: '밝은 원색, 크고 둥근 주인공', bg: '#8ECAE6', fg: '#073B4C', accent: '#FFD166', toc: 'essay', opener: 'minimal', body: 'sans' },
  // ---- 배치형 30종
  { key: 'band_ink', layout: 'band', name: '먹색 띠', fit: '인문·사색·강연록', rule: '가운데 먹색 띠 안에 흰 제목', bg: '#F2EEE6', fg: '#1E1E1E', accent: '#1E1E1E', toc: 'poetry', opener: 'minimal', body: 'serif' },
  { key: 'band_coral', layout: 'band', name: '코랄 띠', fit: '연애·관계 에세이', rule: '밝은 바탕, 코랄 띠에 제목', bg: '#FFF6F0', fg: '#3A2A28', accent: '#E76F51', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'split_forest', layout: 'split', name: '숲색 반쪽', fit: '자연·산책·귀촌 에세이', rule: '왼쪽 ⅓ 숲색 기둥, 오른쪽 제목', bg: '#F4F1E8', fg: '#23331F', accent: '#3F5E3A', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'split_navy', layout: 'split', name: '남색 반쪽', fit: '커리어·비즈니스·리더십', rule: '남색 기둥 + 굵은 고딕 제목', bg: '#FFFFFF', fg: '#10213A', accent: '#1F3A60', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'frame_photo_cream', layout: 'frame_photo', photo: true, name: '액자 속 사진', fit: '회고록·가족 이야기', rule: '크림 바탕, 가는 액자 안 사진 한 장', bg: '#F3EDE2', fg: '#2B2520', accent: '#8C7B64', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'frame_photo_black', layout: 'frame_photo', photo: true, name: '검은 액자 사진', fit: '인물 에세이·인터뷰집', rule: '검정 바탕, 금빛 테 액자 사진', bg: '#141414', fg: '#F5F5F5', accent: '#BFA46F', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'full_photo_dusk', layout: 'full_photo', photo: true, name: '사진 가득', fit: '여행·사진 에세이', rule: '사진이 표지를 채우고 아래 띠에 제목', bg: '#1C2230', fg: '#FFFFFF', accent: '#F2B880', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'full_photo_mono', layout: 'full_photo', photo: true, mono: true, name: '흑백 사진 가득', fit: '자서전·평전', rule: '흑백 사진 전면, 묵직한 명조 제목', bg: '#111111', fg: '#FFFFFF', accent: '#DDDDDD', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'circle_photo_pastel', layout: 'circle_photo', photo: true, name: '동그란 사진', fit: '육아·성장 기록', rule: '파스텔 바탕, 둥근 사진과 둥근 고딕', bg: '#FCE8D8', fg: '#4A3B35', accent: '#F4A582', toc: 'essay', opener: 'minimal', body: 'sans' },
  { key: 'circle_photo_sage', layout: 'circle_photo', photo: true, name: '세이지 동그란 사진', fit: '반려동물·일상 기록', rule: '세이지 바탕, 테 두른 둥근 사진', bg: '#E3EBDD', fg: '#2E3B2C', accent: '#8DA67C', toc: 'essay', opener: 'minimal', body: 'serif' },
  { key: 'polaroid_red', layout: 'polaroid', photo: true, name: '폴라로이드', fit: '커플·친구 기념책', rule: '살짝 기운 폴라로이드 한 장', bg: '#E9D8C4', fg: '#3B2F2A', accent: '#C0392B', toc: 'essay', opener: 'minimal', body: 'sans' },
  { key: 'polaroid_blue', layout: 'polaroid', photo: true, name: '하늘색 폴라로이드', fit: '여행 일기·가족 여행', rule: '하늘색 바탕에 폴라로이드', bg: '#CFE3EE', fg: '#1D3557', accent: '#E63946', toc: 'essay', opener: 'minimal', body: 'sans' },
  { key: 'arch_photo', layout: 'arch', photo: true, name: '아치 창 사진', fit: '집·공간·도시 에세이', rule: '아치 모양 창 안에 사진', bg: '#EFE4D6', fg: '#3D2C24', accent: '#C26A3D', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'arch_moon', layout: 'arch', name: '아치와 달', fit: '시·밤의 산문', rule: '밤색 바탕, 아치 안에 달', bg: '#1D2340', fg: '#F1E9D2', accent: '#E9D8A6', toc: 'poetry', opener: 'minimal', body: 'serif' },
  { key: 'stripes_retro', layout: 'stripes', name: '레트로 줄무늬', fit: '음식·레시피·취향', rule: '위쪽 따뜻한 줄무늬, 아래 굵은 제목', bg: '#FFF3DC', fg: '#3B2A1A', accent: '#E07A2E', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'stripes_mono', layout: 'stripes', name: '검정 줄무늬', fit: '디자인·예술·건축', rule: '흰 바탕에 검정 줄, 작은 제목', bg: '#FFFFFF', fg: '#111111', accent: '#111111', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'initial_red', layout: 'initial', name: '큰 첫 글자', fit: '문학 소설·단편집', rule: '제목 첫 글자를 표지만큼 크게', bg: '#F5EFE6', fg: '#2A1D1A', accent: '#B23A2E', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'initial_ink', layout: 'initial', name: '흐린 첫 글자', fit: '철학·고전 해설', rule: '옅은 회색 큰 글자 위에 제목', bg: '#ECE9E2', fg: '#1B1B1B', accent: '#C9C3B6', toc: 'poetry', opener: 'minimal', body: 'serif' },
  { key: 'corner_mint', layout: 'corner', name: '민트 모서리', fit: '자기계발·공부법', rule: '큰 고딕 제목, 오른쪽 아래 민트 사각', bg: '#FFFFFF', fg: '#0D1B2A', accent: '#2EC4B6', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'corner_orange', layout: 'corner', name: '주황 모서리', fit: '창업·마케팅·브랜딩', rule: '주황 사각이 시선을 잡는 표지', bg: '#FAF7F2', fg: '#1A1A1A', accent: '#F77F00', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'vertical_sans', layout: 'vertical', name: '세로 고딕', fit: '청춘 소설·짧은 이야기', rule: '세로로 선 굵은 제목과 파란 선', bg: '#E8EEF2', fg: '#16222E', accent: '#4A7FA7', toc: 'essay', opener: 'modern', body: 'sans' },
  { key: 'dots_kids', layout: 'dots', name: '물방울 무늬', fit: '동화·동시·그림책', rule: '노랑 바탕에 분홍 물방울', bg: '#FFF1C1', fg: '#2B2D42', accent: '#EF476F', toc: 'essay', opener: 'minimal', body: 'sans' },
  { key: 'dots_quiet', layout: 'dots', name: '점 격자 노트', fit: '공부·기록법·노트', rule: '모눈 노트 같은 점 격자', bg: '#FAFAF7', fg: '#222222', accent: '#9AA5B1', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'horizon_sunset', layout: 'horizon', name: '노을 수평선', fit: '위로·힐링 에세이', rule: '노을빛 하늘에 지는 해, 아래 제목', bg: '#F9D9B8', fg: '#4A2C2A', accent: '#E76F51', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'horizon_sea', layout: 'horizon', name: '바다 수평선', fit: '여행·섬·바다 이야기', rule: '옅은 하늘, 바다 띠, 해 하나', bg: '#DCEFF5', fg: '#0B3954', accent: '#087E8B', toc: 'essay', opener: 'classic', body: 'serif' },
  { key: 'stamp_violet', layout: 'stamp', name: '보라 우표', fit: '편지·안부·기념 문집', rule: '톱니 테두리 우표 한 장', bg: '#F6F1E7', fg: '#3E2F5B', accent: '#7D5BA6', toc: 'essay', opener: 'minimal', body: 'serif' },
  { key: 'stamp_green', layout: 'stamp', name: '초록 인지', fit: '시집·소품집', rule: '초록 인지 같은 작은 사각', bg: '#EEF3E8', fg: '#26412D', accent: '#5B8C5A', toc: 'poetry', opener: 'minimal', body: 'serif' },
  { key: 'diagonal_red', layout: 'diagonal', name: '빨강 사선', fit: '도전기·스포츠·여행기', rule: '빨강이 사선으로 표지를 가름', bg: '#FFFFFF', fg: '#111111', accent: '#E63946', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'diagonal_night', layout: 'diagonal', name: '밤 사선', fit: 'SF·판타지·미래', rule: '짙은 밤색에 청록 사선', bg: '#0B132B', fg: '#E0E1DD', accent: '#5BC0BE', toc: 'magazine', opener: 'modern', body: 'sans' },
  { key: 'noir_photo', layout: 'full_photo', photo: true, mono: true, name: '흑백 사진과 빨강', fit: '르포·사건 논픽션', rule: '흑백 사진 전면 + 빨강 한 줄', bg: '#0E0E10', fg: '#FFFFFF', accent: '#D7262E', toc: 'magazine', opener: 'modern', body: 'serif' },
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
