// Figma '경험서재 MVP 화면'과 같은 값. 색과 글꼴은 여기서만 정한다.
export const colors = {
  paper: '#F6F1E8',
  ink: '#22201C',
  muted: '#7A746B',
  line: '#E4DED4',
  accent: '#8A5A2B',
  tint: '#EFE4D6',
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

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const type = {
  title: { fontFamily: fonts.serif, fontSize: 24, lineHeight: 34, color: colors.ink },
  heading: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 26, color: colors.ink },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 24, color: colors.ink },
  small: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 19, color: colors.muted },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, lineHeight: 20, color: colors.ink },
} as const;
