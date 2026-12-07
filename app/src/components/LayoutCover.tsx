import { Image, Platform, Text, View, type TextStyle } from 'react-native';
import type { BookTheme } from '../lib/bookThemes';
import { fonts } from '../lib/theme';

// 배치형 표지 30종(앱 안 미리보기). 같은 뼈대(layout)에 색·글꼴만 달리한다.
// 출판 MCP(themes.py의 render_layout)가 같은 배치로 PNG·PDF 표지를 그린다. 비율 2:3, 300px 기준 단위.
// 사진 양식(photo)은 저자 사진을 넣고, 사진이 없으면 자리 표시 도형을 그린다.
const keepWords = (Platform.OS === 'web' ? { wordBreak: 'keep-all' } : {}) as TextStyle;
const KR = { lineBreakStrategyIOS: 'hangul-word' as const };
// 흑백 양식: RN 0.76+의 CSS filter(새 아키텍처)를 쓴다. 지원하지 않는 기기에서는 컬러로 보이고, 파일(PDF)은 서버가 흑백으로 만든다.
const GRAY = { filter: 'grayscale(1)' } as unknown as object;

type Props = {
  t: BookTheme;
  title: string;
  subtitle?: string;
  author?: string;
  width: number;
  colors?: [string, string];
  photo?: string | null;
};

export function LayoutCover({ t, title, subtitle, author, width, colors, photo }: Props) {
  const bg = colors?.[0] ?? t.bg;
  const fg = colors?.[1] ?? t.fg;
  const ac = t.accent;
  const h = Math.round(width * 1.5);
  const k = width / 300;
  const P = (n: number) => n * k;
  const small = width < 120;
  const long = title.length > 12;
  const sansTitle = t.body === 'sans';
  const base = { width, height: h, borderRadius: Math.max(3, 6 * k), overflow: 'hidden' as const, backgroundColor: bg };

  const T = (size: number, color = fg, extra: TextStyle = {}) => (
    <Text
      {...KR}
      style={[
        keepWords,
        {
          fontFamily: sansTitle ? fonts.sansBold : fonts.serif,
          fontSize: P(size),
          lineHeight: P(size) * (sansTitle ? 1.15 : 1.3),
          color,
        },
        extra,
      ]}
    >
      {title}
    </Text>
  );
  const sub = (color = fg, extra: TextStyle = {}) =>
    small || !subtitle ? null : <Text style={[{ fontFamily: fonts.sans, fontSize: P(12), color, marginTop: P(6) }, extra]}>{subtitle}</Text>;
  const by = (color = fg, extra: TextStyle = {}) =>
    small || !author ? null : <Text style={[{ fontFamily: fonts.sans, fontSize: P(12), color }, extra]}>{author}</Text>;

  // 사진 칸: 사진이 있으면 사진, 없으면 사람 윤곽 자리 표시.
  const pic = (w: number, hh: number, radius = 0) => (
    <View style={{ width: w, height: hh, borderRadius: radius, overflow: 'hidden', backgroundColor: t.mono ? '#7E7E7E' : ac, opacity: photo ? 1 : 0.85 }}>
      {photo ? (
        <Image source={{ uri: photo }} style={[{ width: '100%', height: '100%' }, t.mono ? GRAY : null]} resizeMode="cover" />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
          <View style={{ width: w * 0.3, height: w * 0.3, borderRadius: w * 0.15, backgroundColor: '#00000022' }} />
          <View style={{ width: w * 0.6, height: hh * 0.3, borderTopLeftRadius: w * 0.3, borderTopRightRadius: w * 0.3, backgroundColor: '#00000022', marginTop: P(6) }} />
        </View>
      )}
    </View>
  );

  switch (t.layout) {
    case 'band':
      return (
        <View style={base}>
          <View style={{ position: 'absolute', left: 0, right: 0, top: h * 0.36, height: h * 0.28, backgroundColor: ac, justifyContent: 'center', paddingHorizontal: P(24) }}>
            {T(long ? 24 : 30, bg)}
          </View>
          <View style={{ position: 'absolute', left: P(24), right: P(24), top: h * 0.68 }}>{sub(fg)}</View>
          <View style={{ position: 'absolute', left: P(24), bottom: P(22) }}>{by(fg)}</View>
        </View>
      );
    case 'split':
      return (
        <View style={[base, { flexDirection: 'row' }]}>
          <View style={{ width: width * 0.34, backgroundColor: ac }} />
          <View style={{ flex: 1, padding: P(18), paddingTop: P(30) }}>
            {T(long ? 20 : 26)}
            {sub()}
            <View style={{ flex: 1 }} />
            {by()}
          </View>
        </View>
      );
    case 'frame_photo':
      return (
        <View style={[base, { padding: P(26), alignItems: 'center' }]}>
          <View style={{ borderWidth: Math.max(1, P(1.5)), borderColor: ac, padding: P(8) }}>{pic(width - P(52) - P(17), h * 0.5)}</View>
          <View style={{ marginTop: P(16), alignItems: 'center' }}>
            {T(long ? 20 : 24, fg, { textAlign: 'center' })}
            {sub(ac, { textAlign: 'center' })}
          </View>
          <View style={{ flex: 1 }} />
          {by(fg)}
        </View>
      );
    case 'full_photo':
      return (
        <View style={base}>
          <View style={{ position: 'absolute', left: 0, top: 0 }}>{pic(width, h)}</View>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: h * 0.34, backgroundColor: '#000000A6', padding: P(22) }}>
            <View style={{ width: P(28), height: Math.max(2, P(3)), backgroundColor: ac, marginBottom: P(10) }} />
            {T(long ? 24 : 30, fg)}
            {sub(fg)}
            <View style={{ marginTop: P(10) }}>{by(fg)}</View>
          </View>
        </View>
      );
    case 'circle_photo': {
      const d = width * 0.6;
      return (
        <View style={[base, { alignItems: 'center', padding: P(22) }]}>
          <View style={{ marginTop: P(18), padding: P(5), borderRadius: d, borderWidth: Math.max(1, P(2)), borderColor: ac }}>{pic(d, d, d / 2)}</View>
          <View style={{ marginTop: P(18), alignItems: 'center' }}>
            {T(long ? 20 : 26, fg, { textAlign: 'center' })}
            {sub(fg, { textAlign: 'center' })}
          </View>
          <View style={{ flex: 1 }} />
          {by(fg)}
        </View>
      );
    }
    case 'polaroid': {
      const cw = width * 0.7;
      return (
        <View style={[base, { padding: P(24) }]}>
          <View style={{ alignSelf: 'center', marginTop: P(12), width: cw, backgroundColor: '#FFFFFF', padding: P(10), paddingBottom: P(34), transform: [{ rotate: '-4deg' }] }}>
            {pic(cw - P(20), cw - P(20))}
          </View>
          <View style={{ position: 'absolute', right: width * 0.24, top: P(20), width: P(46), height: P(14), backgroundColor: ac, opacity: 0.7, transform: [{ rotate: '8deg' }] }} />
          <View style={{ marginTop: P(26) }}>
            {T(long ? 20 : 26)}
            {sub()}
          </View>
          <View style={{ flex: 1 }} />
          {by()}
        </View>
      );
    }
    case 'arch': {
      const aw = width * 0.62;
      return (
        <View style={[base, { alignItems: 'center', padding: P(22) }]}>
          <View style={{ marginTop: P(14), width: aw, height: h * 0.48, borderTopLeftRadius: aw / 2, borderTopRightRadius: aw / 2, overflow: 'hidden', backgroundColor: t.photo ? ac : '#FFFFFF14' }}>
            {t.photo ? (
              pic(aw, h * 0.48)
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: aw * 0.4, height: aw * 0.4, borderRadius: aw * 0.2, backgroundColor: ac }} />
              </View>
            )}
          </View>
          <View style={{ marginTop: P(18), alignItems: 'center' }}>
            {T(long ? 20 : 26, fg, { textAlign: 'center' })}
            {sub(fg, { textAlign: 'center' })}
          </View>
          <View style={{ flex: 1 }} />
          {by(fg)}
        </View>
      );
    }
    case 'stripes':
      return (
        <View style={base}>
          <View style={{ height: h * 0.44 }}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <View key={i} style={{ height: h * 0.44 / 6, backgroundColor: i % 2 === 0 ? ac : bg, opacity: i % 2 === 0 ? 1 - i * 0.12 : 1 }} />
            ))}
          </View>
          <View style={{ padding: P(22), flex: 1 }}>
            {T(long ? 26 : 34)}
            {sub()}
            <View style={{ flex: 1 }} />
            {by()}
          </View>
        </View>
      );
    case 'initial': {
      const first = [...title.trim()][0] ?? '';
      return (
        <View style={base}>
          <Text style={{ position: 'absolute', left: -P(12), top: -P(40), fontFamily: fonts.serif, fontSize: P(300), lineHeight: P(360), color: ac }}>{first}</Text>
          <View style={{ position: 'absolute', left: P(24), right: P(24), bottom: P(54) }}>
            {T(long ? 22 : 28)}
            {sub()}
          </View>
          <View style={{ position: 'absolute', left: P(24), bottom: P(24) }}>{by()}</View>
        </View>
      );
    }
    case 'corner':
      return (
        <View style={[base, { padding: P(24) }]}>
          {T(long ? 34 : 44, fg, { lineHeight: P(long ? 39 : 50) })}
          {sub()}
          <View style={{ position: 'absolute', right: 0, bottom: 0, width: width * 0.46, height: width * 0.46, backgroundColor: ac }} />
          <View style={{ position: 'absolute', left: P(24), bottom: P(24) }}>{by()}</View>
        </View>
      );
    case 'vertical': {
      const chars = [...title.replace(/\s+/g, ' ')].slice(0, 11);
      return (
        <View style={[base, { padding: P(26), flexDirection: 'row', justifyContent: 'space-between' }]}>
          <View style={{ justifyContent: 'space-between' }}>
            <View style={{ width: Math.max(2, P(4)), height: h * 0.4, backgroundColor: ac }} />
            {by(fg)}
          </View>
          <View style={{ alignItems: 'center' }}>
            {chars.map((c, i) => (
              <Text key={i} style={{ fontFamily: fonts.sansBold, fontSize: P(30), lineHeight: P(36), color: fg }}>{c === ' ' ? '' : c}</Text>
            ))}
          </View>
        </View>
      );
    }
    case 'dots':
      return (
        <View style={[base, { padding: P(22) }]}>
          <View style={{ height: h * 0.5, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'space-around', justifyContent: 'space-around' }}>
            {Array.from({ length: 30 }, (_, i) => (
              <View key={i} style={{ width: '16%', alignItems: 'center', marginVertical: P(4) }}>
                <View style={{ width: P(t.key === 'dots_kids' ? 18 : 6), height: P(t.key === 'dots_kids' ? 18 : 6), borderRadius: P(9), backgroundColor: ac }} />
              </View>
            ))}
          </View>
          <View style={{ marginTop: P(14) }}>
            {T(long ? 24 : 30)}
            {sub()}
          </View>
          <View style={{ flex: 1 }} />
          {by()}
        </View>
      );
    case 'horizon': {
      const sun = width * 0.34;
      return (
        <View style={base}>
          <View style={{ position: 'absolute', left: (width - sun) / 2, top: h * 0.56 - sun / 2, width: sun, height: sun, borderRadius: sun / 2, backgroundColor: ac }} />
          <View style={{ position: 'absolute', left: 0, right: 0, top: h * 0.56, bottom: 0, backgroundColor: fg, padding: P(22) }}>
            {T(long ? 22 : 28, bg)}
            {sub(bg)}
            <View style={{ flex: 1 }} />
            {by(bg)}
          </View>
        </View>
      );
    }
    case 'stamp':
      return (
        <View style={[base, { padding: P(30), alignItems: 'center' }]}>
          <View style={{ marginTop: P(10), width: width * 0.56, height: width * 0.68, borderWidth: Math.max(2, P(4)), borderStyle: 'dotted', borderColor: ac, padding: P(10) }}>
            <View style={{ flex: 1, backgroundColor: ac, opacity: 0.2, alignItems: 'center', justifyContent: 'center' }} />
            <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: P(46), height: P(46), borderRadius: P(23), borderWidth: Math.max(1, P(2)), borderColor: ac }} />
            </View>
          </View>
          <View style={{ marginTop: P(20), alignItems: 'center' }}>
            {T(long ? 20 : 26, fg, { textAlign: 'center' })}
            {sub(fg, { textAlign: 'center' })}
          </View>
          <View style={{ flex: 1 }} />
          {by(fg)}
        </View>
      );
    case 'diagonal':
    default:
      return (
        <View style={base}>
          <View style={{ position: 'absolute', left: -width * 0.5, top: h * 0.5, width: width * 2, height: h, backgroundColor: ac, transform: [{ rotate: '-18deg' }] }} />
          <View style={{ padding: P(24) }}>
            {T(long ? 30 : 40, fg, { lineHeight: P(long ? 35 : 46) })}
            {sub()}
          </View>
          <View style={{ position: 'absolute', right: P(24), bottom: P(24) }}>{by(bg)}</View>
        </View>
      );
  }
}
