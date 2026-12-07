import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { themeOf, type ThemeKey } from '../lib/bookThemes';
import type { CoverStyle } from '../lib/genreData';
import { ThemeCover } from './ThemeCover';
import { fonts } from '../lib/theme';

// 앱 안에서 그리는 표지. 출판 MCP(cover.py)의 스타일 5종과 같은 규칙을 따른다(사진 표지는 다음 단계).
// 비율 2:3. width만 주면 높이는 자동.

// 한글 제목은 낱말 단위로 줄을 바꾼다(‘아침’이 ‘아/침’으로 갈라지지 않게).
const keepWords = (Platform.OS === 'web' ? { wordBreak: 'keep-all' } : {}) as TextStyle;
const KR = { lineBreakStrategyIOS: 'hangul-word' as const };
export type CoverProps = {
  title: string;
  subtitle?: string;
  author?: string;
  style: CoverStyle | ThemeKey | string;
  primary: string;
  secondary: string;
  width: number;
  photo?: string | null; // 사진 양식이면 저자 사진(books.cover_url)
};

export function BookCover({ title, subtitle, author, style, primary, secondary, width, photo }: CoverProps) {
  // 새 테마 12종이면 테마 표지로 그린다(색은 저장된 값, 없으면 테마 기본값).
  const theme = themeOf(style);
  if (theme) {
    const custom = primary && secondary && primary !== '#F4EFE6' ? ([primary, secondary] as [string, string]) : undefined;
    return <ThemeCover theme={theme.key} title={title} subtitle={subtitle} author={author} width={width} colors={custom} photo={photo} />;
  }
  const height = Math.round(width * 1.5);
  const k = width / 300; // 300px 기준 크기 비율
  const small = width < 120;
  const titleSize = Math.max(11, Math.round((title.length > 14 ? 26 : 32) * k));
  const base = { width, height, borderRadius: Math.max(3, 6 * k), overflow: 'hidden' as const };

  const a = small ? undefined : author;
  const sub = small ? undefined : subtitle;

  if (style === 'classic') {
    // 어두운 배경 + 이중 테두리 + 가운데 정렬
    return (
      <View style={[base, { backgroundColor: primary, padding: 14 * k }]}>
        <View style={[s.fill, { borderWidth: Math.max(1, 2 * k), borderColor: secondary, padding: 4 * k }]}>
          <View style={[s.fill, s.center, { borderWidth: 1, borderColor: secondary, padding: 16 * k }]}>
            <Text {...KR} style={[keepWords, { fontFamily: fonts.serif, fontSize: titleSize, lineHeight: titleSize * 1.35, color: secondary, textAlign: 'center' }]}>
              {title}
            </Text>
            <Line text={sub} k={k} top={8 * k} color={secondary} align="center" />
            <View style={{ position: 'absolute', bottom: 16 * k, left: 0, right: 0 }}>
              <Line text={a} k={k} color={secondary} align="center" />
            </View>
          </View>
        </View>
      </View>
    );
  }

  if (style === 'bold') {
    // 큰 색면 + 굵은 고딕 제목
    return (
      <View style={[base, { backgroundColor: primary }]}>
        <View style={{ flex: 1, padding: 22 * k, justifyContent: 'flex-end' }}>
          <Text {...KR} style={[keepWords, { fontFamily: fonts.sansBold, fontSize: titleSize * 1.15, lineHeight: titleSize * 1.35, color: secondary }]}>
            {title}
          </Text>
          <Line text={sub} k={k} top={8 * k} color={secondary} />
        </View>
        <View style={{ height: height * 0.18, backgroundColor: secondary, padding: 14 * k, justifyContent: 'center' }}>
          <Line text={a} k={k} color={primary} />
        </View>
      </View>
    );
  }

  if (style === 'poetry') {
    // 흰 여백 + 세로쓰기 제목(글자를 한 줄씩 세워 쓴다)
    const chars = [...title.replace(/\s+/g, ' ')].slice(0, 14);
    return (
      <View style={[base, { backgroundColor: primary, padding: 24 * k, flexDirection: 'row', justifyContent: 'flex-end' }]}>
        <View style={{ alignItems: 'center' }}>
          {chars.map((c, i) => (
            <Text key={i} style={{ fontFamily: fonts.serif, fontSize: titleSize * 0.85, lineHeight: titleSize * 1.05, color: secondary }}>
              {c === ' ' ? '' : c}
            </Text>
          ))}
        </View>
        <View style={{ position: 'absolute', left: 24 * k, bottom: 24 * k }}>
          <Line text={a} k={k} color={secondary} />
        </View>
      </View>
    );
  }

  if (style === 'gradient') {
    return (
      <LinearGradient colors={[primary, secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[base, s.center, { padding: 24 * k }]}>
        <Text {...KR} style={[keepWords, { fontFamily: fonts.serif, fontSize: titleSize, lineHeight: titleSize * 1.35, color: '#FFFFFF', textAlign: 'center' }]}>
          {title}
        </Text>
        <Line text={sub} k={k} top={8 * k} color="#FFFFFF" align="center" />
        <View style={{ position: 'absolute', bottom: 22 * k, left: 0, right: 0 }}>
          <Line text={a} k={k} color="#FFFFFF" align="center" />
        </View>
      </LinearGradient>
    );
  }

  // minimal: 여백 많은 밝은 배경 + 왼쪽 정렬 명조 제목
  return (
    <View style={[base, { backgroundColor: primary, padding: 26 * k }]}>
      <View style={{ height: Math.max(1, 2 * k), width: 28 * k, backgroundColor: secondary, marginTop: height * 0.18, marginBottom: 14 * k }} />
      <Text {...KR} style={[keepWords, { fontFamily: fonts.serif, fontSize: titleSize, lineHeight: titleSize * 1.35, color: secondary }]}>{title}</Text>
      <Line text={sub} k={k} top={8 * k} color={secondary} />
      <View style={{ position: 'absolute', left: 26 * k, bottom: 24 * k }}>
        <Line text={a} k={k} color={secondary} />
      </View>
    </View>
  );
}

function Line({
  text,
  k,
  color,
  align = 'left',
  top = 0,
}: {
  text?: string;
  k: number;
  color: string;
  align?: 'left' | 'center';
  top?: number;
}) {
  if (!text) return null;
  return (
    <Text style={{ fontFamily: fonts.sans, fontSize: Math.round(13 * k), color, textAlign: align, marginTop: top }}>
      {text}
    </Text>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
