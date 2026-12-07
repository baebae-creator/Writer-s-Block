import { Image, Platform, Text, View, type TextStyle } from 'react-native';
import { LayoutCover } from './LayoutCover';
import { themeOf, type ThemeKey } from '../lib/bookThemes';
import { fonts } from '../lib/theme';

// 테마 12종 표지(앱 안 미리보기). 그림은 도형만 쓴다(특정 책·캐릭터를 흉내 내지 않는다).
// 출판 MCP(themes.py)가 같은 배치로 PNG·PDF 표지를 그린다. 비율 2:3.
const keepWords = (Platform.OS === 'web' ? { wordBreak: 'keep-all' } : {}) as TextStyle;
const KR = { lineBreakStrategyIOS: 'hangul-word' as const };

type Props = {
  theme: ThemeKey; title: string; subtitle?: string; author?: string; width: number; colors?: [string, string];
  photo?: string | null; // 사진 양식에 넣을 저자 사진(books.cover_url)
};

export function ThemeCover({ theme, title, subtitle, author, width, colors, photo }: Props) {
  const t = themeOf(theme)!;
  if (t.layout) return <LayoutCover t={t} title={title} subtitle={subtitle} author={author} width={width} colors={colors} photo={photo} />;
  const bg = colors?.[0] ?? t.bg;
  const fg = colors?.[1] ?? t.fg;
  const ac = t.accent;
  const h = Math.round(width * 1.5);
  const k = width / 300;
  const small = width < 120;
  const long = title.length > 12;
  const base = { width, height: h, borderRadius: Math.max(3, 6 * k), overflow: 'hidden' as const, backgroundColor: bg };
  const serif = (size: number, color = fg, extra: TextStyle = {}) =>
    [keepWords, { fontFamily: fonts.serif, fontSize: size * k, lineHeight: size * k * 1.32, color }, extra] as TextStyle[];
  const sans = (size: number, color = fg, extra: TextStyle = {}) =>
    [keepWords, { fontFamily: fonts.sansBold, fontSize: size * k, lineHeight: size * k * 1.12, color }, extra] as TextStyle[];
  const by = (color = fg, extra: TextStyle = {}) =>
    small || !author ? null : <Text style={[{ fontFamily: fonts.sans, fontSize: 12 * k, color }, extra]}>{author}</Text>;
  const sub = (color = fg) => (small || !subtitle ? null : <Text style={{ fontFamily: fonts.sans, fontSize: 12 * k, color, marginTop: 6 * k }}>{subtitle}</Text>);
  const P = (n: number) => n * k;

  switch (theme) {
    case 'line_art':
      return (
        <View style={[base, { padding: P(26) }]}>
          <View style={{ height: h * 0.45 }}>
            <View style={{ position: 'absolute', right: P(30), top: P(20), width: P(46), height: P(46), borderRadius: P(23), borderWidth: Math.max(1, P(2)), borderColor: ac }} />
            {[0, 1].map((i) => (
              <View key={i} style={{ position: 'absolute', left: 0, right: 0, top: P(110 + i * 22), height: P(30), borderTopWidth: Math.max(1, P(2)), borderColor: ac, borderTopLeftRadius: P(60), borderTopRightRadius: P(60) }} />
            ))}
          </View>
          <View style={{ flex: 1 }} />
          <Text {...KR} style={serif(long ? 24 : 28)}>{title}</Text>
          {sub()}
          <View style={{ marginTop: P(10) }}>{by()}</View>
        </View>
      );
    case 'white_type': {
      const chars = [...title.replace(/\s+/g, ' ')].slice(0, 12);
      return (
        <View style={[base, { padding: P(30), flexDirection: 'row', justifyContent: 'space-between' }]}>
          <View style={{ justifyContent: 'flex-end' }}>{by('#8A8278')}</View>
          <View style={{ alignItems: 'center' }}>
            {chars.map((c, i) => (
              <Text key={i} style={{ fontFamily: fonts.serif, fontSize: P(26), lineHeight: P(32), color: fg }}>{c === ' ' ? '' : c}</Text>
            ))}
          </View>
        </View>
      );
    }
    case 'lit_space':
      return (
        <View style={[base, { padding: P(24), alignItems: 'center' }]}>
          <Text {...KR} style={serif(long ? 24 : 28, fg, { textAlign: 'center' })}>{title}</Text>
          {sub()}
          <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
            <View style={{ width: 0, height: 0, borderLeftWidth: P(92), borderRightWidth: P(92), borderBottomWidth: P(44), borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#B8553A' }} />
            <View style={{ width: P(160), height: P(120), backgroundColor: '#3A4A68', flexDirection: 'row', padding: P(14), gap: P(14), alignItems: 'flex-end' }}>
              <View style={{ flex: 1, height: P(50), backgroundColor: ac, marginBottom: P(30) }} />
              <View style={{ width: P(44), height: P(92), backgroundColor: ac, opacity: 0.85, marginBottom: -P(14) }} />
            </View>
          </View>
          <View style={{ marginTop: P(12) }}>{by()}</View>
        </View>
      );
    case 'series_frame':
      return (
        <View style={[base, { padding: P(16) }]}>
          <View style={{ flex: 1, borderWidth: Math.max(1, P(2)), borderColor: '#6D7A4F', padding: P(22) }}>
            <Text style={{ fontFamily: fonts.sans, fontSize: P(11), color: '#6D7A4F' }}>글로 시선</Text>
            <Text {...KR} style={serif(long ? 20 : 24, fg, { marginTop: P(14) })}>{title}</Text>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: P(64), height: P(64), borderRadius: P(32), backgroundColor: ac }} />
            </View>
            {by()}
          </View>
        </View>
      );
    case 'painterly':
      return (
        <View style={[base]}>
          <View style={{ flex: 1, backgroundColor: '#C9603B' }}>
            <View style={{ position: 'absolute', left: -P(40), bottom: -P(30), width: P(260), height: P(180), borderRadius: P(130), backgroundColor: '#6E2F2A' }} />
            <View style={{ position: 'absolute', left: P(60), top: P(60), width: P(80), height: P(80), borderRadius: P(40), backgroundColor: ac }} />
            <View style={{ position: 'absolute', right: -P(30), top: P(140), width: P(160), height: P(120), borderRadius: P(80), backgroundColor: bg, opacity: 0.7 }} />
          </View>
          <View style={{ backgroundColor: '#F3E6D2', padding: P(22), minHeight: h * 0.3 }}>
            <Text {...KR} style={serif(long ? 24 : 30, fg)}>{title}</Text>
            {sub(fg)}
            <View style={{ marginTop: P(6) }}>{by()}</View>
          </View>
        </View>
      );
    case 'letter':
      return (
        <View style={[base, { padding: P(24) }]}>
          <View style={{ alignSelf: 'flex-end', width: P(52), height: P(64), borderWidth: Math.max(1, P(2)), borderStyle: 'dashed', borderColor: ac }} />
          <View style={{ marginTop: P(18), height: P(130), backgroundColor: '#FFFFFF', overflow: 'hidden', alignItems: 'center' }}>
            <View style={{ width: P(180), height: P(180), borderWidth: Math.max(1, P(2)), borderColor: ac, transform: [{ rotate: '45deg' }], marginTop: -P(128) }} />
          </View>
          <View style={{ flex: 1 }} />
          <Text {...KR} style={serif(long ? 22 : 26, fg)}>{title}</Text>
          {sub()}
          <View style={{ marginTop: P(6) }}>{by()}</View>
        </View>
      );
    case 'type_bold':
      return (
        <View style={[base, { padding: P(22) }]}>
          {subtitle && !small ? <Text style={{ fontFamily: fonts.sansBold, fontSize: P(12), color: fg }}>{subtitle}</Text> : null}
          <Text {...KR} style={sans(long ? 44 : 58, fg, { marginTop: P(10) })}>{title}</Text>
          <View style={{ flex: 1 }} />
          <View style={{ height: P(8), backgroundColor: fg }} />
          <View style={{ marginTop: P(8) }}>{by(fg, { fontFamily: fonts.sansBold })}</View>
        </View>
      );
    case 'number': {
      const num = (title + ' ' + (subtitle ?? '')).match(/\d[\d,.]*\s?(%|원|만|억|년|일)?/)?.[0];
      return (
        <View style={[base, { padding: P(22) }]}>
          {num ? <Text style={{ fontFamily: fonts.sansBold, fontSize: P(66), lineHeight: P(72), color: ac }}>{num}</Text> : null}
          <Text {...KR} style={sans(long ? 24 : 30, fg, { marginTop: P(8), lineHeight: P(long ? 31 : 38) })}>{title}</Text>
          {sub(fg)}
          <View style={{ flex: 1, justifyContent: 'flex-end' }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: P(6), height: P(70) }}>
              {[22, 34, 28, 48, 40, 62, 70].map((v, i) => (
                <View key={i} style={{ flex: 1, height: P(v), backgroundColor: ac, opacity: 0.35 + i * 0.09 }} />
              ))}
            </View>
          </View>
          <View style={{ marginTop: P(10) }}>{by()}</View>
        </View>
      );
    }
    case 'grid_check':
      return (
        <View style={[base, { padding: P(22) }]}>
          <View style={{ alignSelf: 'flex-start', backgroundColor: ac, paddingHorizontal: P(8), paddingVertical: P(3) }}>
            <Text style={{ fontFamily: fonts.sansBold, fontSize: P(11), color: '#FFFFFF' }}>{subtitle && !small ? subtitle : '처음 하는 사람을 위한'}</Text>
          </View>
          <Text {...KR} style={sans(long ? 26 : 32, fg, { marginTop: P(12), lineHeight: P(long ? 33 : 40) })}>{title}</Text>
          <View style={{ marginTop: P(16), flexDirection: 'row', flexWrap: 'wrap', gap: P(6) }}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={{ width: '48%', height: P(34), backgroundColor: '#F2F2F2', justifyContent: 'center', paddingLeft: P(8) }}>
                <Text style={{ fontFamily: fonts.sansBold, fontSize: P(12), color: ac }}>✓</Text>
              </View>
            ))}
          </View>
          <View style={{ flex: 1 }} />
          {by()}
        </View>
      );
    case 'noir':
      return (
        <View style={[base]}>
          <View style={{ position: 'absolute', left: 0, right: 0, top: h * 0.5, height: Math.max(1, P(3)), backgroundColor: ac }} />
          <View style={{ position: 'absolute', left: width * 0.5 - P(22), top: h * 0.5 - P(22), width: P(44), height: P(44), borderRadius: P(22), backgroundColor: ac }} />
          <View style={{ padding: P(22) }}>
            <Text {...KR} style={sans(long ? 36 : 46, fg, { lineHeight: P(long ? 40 : 50) })}>{title}</Text>
            {sub(fg)}
          </View>
          <View style={{ position: 'absolute', left: P(22), bottom: P(22) }}>{by()}</View>
        </View>
      );
    case 'photo_year':
      return (
        <View style={[base, { padding: P(20) }]}>
          <View style={{ height: h * 0.5, backgroundColor: '#7E776D', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {photo ? (
              <Image source={{ uri: photo }} style={[{ width: '100%', height: '100%' }, { filter: 'grayscale(1)' } as unknown as object]} resizeMode="cover" />
            ) : (
              <>
                <View style={{ width: P(70), height: P(70), borderRadius: P(35), backgroundColor: '#5E5850' }} />
                <View style={{ width: P(130), height: P(60), borderTopLeftRadius: P(65), borderTopRightRadius: P(65), backgroundColor: '#5E5850', marginTop: P(8) }} />
              </>
            )}
          </View>
          {subtitle && !small ? <Text style={{ marginTop: P(14), fontFamily: fonts.sans, fontSize: P(12), letterSpacing: P(2), color: ac }}>{subtitle}</Text> : null}
          <Text {...KR} style={serif(long ? 24 : 28, fg, { marginTop: P(6) })}>{title}</Text>
          <View style={{ flex: 1 }} />
          {by()}
        </View>
      );
    case 'round_kids':
    default:
      return (
        <View style={[base, { padding: P(20), alignItems: 'center' }]}>
          <Text {...KR} style={sans(long ? 28 : 34, fg, { textAlign: 'center', lineHeight: P(long ? 34 : 40) })}>{title}</Text>
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', gap: P(60), marginBottom: -P(18), zIndex: 1 }}>
              <View style={{ width: P(34), height: P(34), borderRadius: P(8), backgroundColor: ac, transform: [{ rotate: '45deg' }] }} />
              <View style={{ width: P(34), height: P(34), borderRadius: P(8), backgroundColor: ac, transform: [{ rotate: '45deg' }] }} />
            </View>
            <View style={{ width: P(170), height: P(124), borderRadius: P(70), backgroundColor: ac, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: P(34) }}>
              <View style={{ width: P(12), height: P(12), borderRadius: P(6), backgroundColor: fg }} />
              <View style={{ width: P(12), height: P(12), borderRadius: P(6), backgroundColor: fg }} />
            </View>
          </View>
          {by()}
        </View>
      );
  }
}
