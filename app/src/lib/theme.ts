// 글로(GLOW) — 크림 & 테라코타 매거진. 색과 글꼴은 여기서만 정한다.
// 로고(글로 2번 시안)의 크림 종이 바탕과 테라코타 붓터치에서 가져온 값.
export const colors = {
  paper: '#FBF8F3', // 따뜻한 크림 바탕
  ink: '#1A1816', // 먹빛 본문
  muted: '#7C736A', // 보조 글자
  line: '#E8DFD3', // 가느다란 실선
  accent: '#D85A3A', // 테라코타 코랄
  tint: '#F7E7DE', // 강조 카드 바탕
  white: '#FFFFFF',
  danger: '#A23B2C',
} as const;

export const fonts = {
  serif: 'NotoSerifKR_700Bold',
  serifRegular: 'NotoSerifKR_400Regular',
  sans: 'NotoSansKR_400Regular',
  sansMedium: 'NotoSansKR_500Medium',
  sansBold: 'NotoSansKR_700Bold',
} as const;

// 여백은 넉넉하게(매거진 지면처럼), 모서리는 부드럽게.
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;

export const type = {
  title: { fontFamily: fonts.serif, fontSize: 26, lineHeight: 36, color: colors.ink, letterSpacing: -0.3 },
  heading: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 26, color: colors.ink },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 24, color: colors.ink },
  small: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 19, color: colors.muted },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, lineHeight: 20, color: colors.ink },
  // 표지 브랜드 라인: GLOW · 글로
  brand: { fontFamily: fonts.sansBold, fontSize: 11, letterSpacing: 2.4, color: colors.accent },
} as const;
