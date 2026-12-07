import { Text, View } from 'react-native';
import type { BookTheme } from '../lib/bookThemes';
import { fonts } from '../lib/theme';

// 테마의 목차·장 시작 쪽을 실제 책 한 쪽처럼 미리 보여 준다(PDF 조판과 같은 규칙).
type Chapter = { no: number; title: string; content: string };

const PAGE_BG = '#FFFDF8';

export function TocPreview({ theme, chapters, width }: { theme: BookTheme; chapters: Chapter[]; width: number }) {
  const h = Math.round(width * 1.45);
  const k = width / 240;
  const list = chapters.slice(0, 6);
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI'];
  return (
    <View style={{ width, height: h, backgroundColor: PAGE_BG, padding: 26 * k, borderRadius: 4 }}>
      {theme.toc === 'magazine' ? (
        <>
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 20 * k, color: '#111111' }}>CONTENTS</Text>
          <View style={{ marginTop: 16 * k, gap: 10 * k }}>
            {list.map((c, i) => (
              <View key={c.no} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 * k }}>
                <View style={{ width: 26 * k, height: 26 * k, backgroundColor: '#111111', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 11 * k, color: theme.accent === '#111111' ? theme.bg : theme.accent }}>{String(i + 1).padStart(2, '0')}</Text>
                </View>
                <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.sansBold, fontSize: 11 * k, color: '#1B1B1B' }}>{c.title}</Text>
              </View>
            ))}
          </View>
        </>
      ) : theme.toc === 'poetry' ? (
        <View style={{ marginTop: 60 * k, gap: 13 * k }}>
          {list.map((c, i) => (
            <Text key={c.no} numberOfLines={1} style={{ fontFamily: fonts.serifRegular, fontSize: 11 * k, color: '#2B2B2B', paddingLeft: i % 3 === 2 ? 18 * k : 0 }}>
              {c.title}
            </Text>
          ))}
        </View>
      ) : (
        <>
          <Text style={{ fontFamily: fonts.serif, fontSize: 13 * k, letterSpacing: 6 * k, textAlign: 'center', color: '#1F1D1A' }}>차 례</Text>
          <View style={{ marginTop: 22 * k, gap: 12 * k }}>
            {list.map((c, i) => (
              <View key={c.no} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 * k }}>
                <Text numberOfLines={1} style={{ maxWidth: '78%', fontFamily: fonts.serifRegular, fontSize: 10.5 * k, color: '#1F1D1A' }}>
                  {roman[i] ?? i + 1}. {c.title}
                </Text>
                <View style={{ flex: 1, borderBottomWidth: 1, borderStyle: 'dotted', borderColor: '#B3AA9E', marginBottom: 3 * k }} />
                <Text style={{ fontFamily: fonts.serifRegular, fontSize: 10 * k, color: '#1F1D1A' }}>{9 + i * 12}</Text>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

export function OpenerPreview({ theme, chapter, width }: { theme: BookTheme; chapter: Chapter | undefined; width: number }) {
  const h = Math.round(width * 1.45);
  const k = width / 240;
  const body = (chapter?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 150);
  const title = chapter?.title ?? '1장';
  const bodyFont = theme.body === 'sans' ? fonts.sans : fonts.serifRegular;
  const firstLine = body.match(/^[^.!?。]*[.!?。]?/)?.[0] ?? '';
  return (
    <View style={{ width, height: h, backgroundColor: PAGE_BG, borderRadius: 4, padding: 24 * k }}>
      {theme.opener === 'classic' ? (
        <View style={{ marginTop: 44 * k }}>
          <Text style={{ textAlign: 'center', fontFamily: fonts.serifRegular, fontSize: 9 * k, letterSpacing: 3 * k, color: '#8A6A4F' }}>제 {chapter?.no ?? 1} 장</Text>
          <Text style={{ textAlign: 'center', marginTop: 6 * k, marginBottom: 18 * k, fontFamily: fonts.serif, fontSize: 15 * k, color: '#1F1D1A' }}>{title}</Text>
          <Text style={{ fontFamily: bodyFont, fontSize: 9 * k, lineHeight: 16.5 * k, color: '#1F1D1A' }}>
            <Text style={{ fontFamily: fonts.serif, fontSize: 20 * k }}>{body.slice(0, 1)}</Text>
            {body.slice(1)}
          </Text>
        </View>
      ) : theme.opener === 'modern' ? (
        <View>
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 56 * k, lineHeight: 60 * k, color: '#E6E1D8' }}>{String(chapter?.no ?? 1).padStart(2, '0')}</Text>
          <Text style={{ marginTop: -14 * k, marginBottom: 14 * k, fontFamily: fonts.sansBold, fontSize: 15 * k, color: '#1F1D1A' }}>{title}</Text>
          <Text style={{ fontFamily: bodyFont, fontSize: 9 * k, lineHeight: 16.5 * k, color: '#1F1D1A' }}>{body}</Text>
          {firstLine ? (
            <View style={{ marginTop: 12 * k, borderLeftWidth: 3 * k, borderColor: theme.accent === '#111111' ? '#D85A3A' : theme.accent, paddingLeft: 8 * k }}>
              <Text style={{ fontFamily: fonts.serif, fontSize: 10.5 * k, lineHeight: 16 * k, color: '#1F1D1A' }}>“{firstLine}”</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ marginTop: h * 0.3 }}>
          <Text style={{ fontFamily: fonts.serifRegular, fontSize: 12 * k, color: '#2B2B2B' }}>{title}</Text>
          <View style={{ width: 18 * k, height: 1, backgroundColor: '#2B2B2B', marginVertical: 12 * k }} />
          <Text style={{ fontFamily: bodyFont, fontSize: 9 * k, lineHeight: 17 * k, color: '#2B2B2B' }}>{body.slice(0, 90)}</Text>
        </View>
      )}
    </View>
  );
}
