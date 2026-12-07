import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { BookStepBar } from '../../../components/BookStepBar';
import { OpenerPreview, TocPreview } from '../../../components/PagePreview';
import { ThemeCover } from '../../../components/ThemeCover';
import { Button, ErrorText, Field, Loading, Screen } from '../../../components/ui';
import { suggestTheme, themeOf, THEMES, type ThemeKey } from '../../../lib/bookThemes';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

type Chapter = { no: number; title: string; content: string };
type Tab = 'cover' | 'toc' | 'body';

// 엮기(②) — 책 디자인. 원고를 읽고 12가지 테마 중 하나를 추천하고,
// 표지·목차·본문 첫 쪽을 한 세트로 미리 보며 바꾼다. 고른 테마가 PDF·EPUB에도 그대로 쓰인다.
export default function Cover() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [genre, setGenre] = useState<string | null>(null);
  const [author, setAuthor] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [theme, setTheme] = useState<ThemeKey>('line_art');
  const [recommended, setRecommended] = useState<ThemeKey>('line_art');
  const [tab, setTab] = useState<Tab>('cover');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data: b, error: e }, { data: cs }] = await Promise.all([
        supabase
          .from('books')
          .select('genre,title,subtitle,logline,cover_style,profiles!books_author_id_fkey(nickname)')
          .eq('id', id)
          .single(),
        supabase.from('chapters').select('no,title,content').eq('book_id', id).order('no'),
      ]);
      if (e || !b) return setError(e?.message ?? '책을 찾을 수 없습니다.');
      const prof = b.profiles as unknown as { nickname: string } | null;
      const list = ((cs ?? []) as Chapter[]).filter((c) => c.content.trim());
      const rec = suggestTheme(b.genre, [b.title, b.logline ?? '', ...list.map((c) => c.content)].join('\n'));
      setGenre(b.genre);
      setTitle(b.title);
      setSubtitle(b.subtitle ?? '');
      setAuthor(prof?.nickname ?? '');
      setChapters(list);
      setRecommended(rec);
      setTheme(themeOf(b.cover_style) ? (b.cover_style as ThemeKey) : rec);
    })();
  }, [id]);

  const t = useMemo(() => themeOf(theme)!, [theme]);

  const save = async () => {
    if (!title.trim()) return setError('제목을 적어 주세요.');
    setBusy(true);
    const { error: e } = await supabase
      .from('books')
      .update({ title: title.trim(), subtitle: subtitle.trim(), cover_style: theme, cover_primary: t.bg, cover_secondary: t.fg })
      .eq('id', id);
    setBusy(false);
    if (e) return setError(e.message);
    router.replace({ pathname: '/book/[id]/publish', params: { id } });
  };

  if (!genre) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const PREVIEW = 220;
  return (
    <Screen>
      <BookStepBar bookId={String(id)} active="weave" />
      <Text style={type.small}>
        원고를 읽고 <Text style={{ fontFamily: fonts.sansBold, color: colors.ink }}>{themeOf(recommended)?.name}</Text> 테마를 골랐어요. 아래에서 바꿔 보세요.
      </Text>

      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: '#EFE7DA', borderRadius: radius.md, padding: 4, marginTop: space.md }}>
        {(
          [
            ['cover', '표지'],
            ['toc', '목차'],
            ['body', '본문 첫 쪽'],
          ] as [Tab, string][]
        ).map(([key, label]) => {
          const on = key === tab;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setTab(key)}
              style={{ flex: 1, height: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.white : 'transparent' }}
            >
              <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: on ? colors.ink : colors.muted }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ alignItems: 'center', marginVertical: space.lg }}>
        <View style={{ shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 }}>
          {tab === 'cover' ? (
            <ThemeCover theme={theme} title={title || '제목'} subtitle={subtitle} author={author} width={PREVIEW} />
          ) : tab === 'toc' ? (
            <TocPreview theme={t} chapters={chapters} width={PREVIEW} />
          ) : (
            <OpenerPreview theme={t} chapter={chapters[0]} width={PREVIEW} />
          )}
        </View>
        <Text style={[type.label, { marginTop: space.md }]}>{t.name}</Text>
        <Text style={[type.small, { textAlign: 'center' }]}>{t.fit} · {t.rule}</Text>
      </View>

      <Text style={[type.label, { marginBottom: space.sm }]}>테마 12종</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingBottom: space.sm }}>
        {THEMES.map((th) => {
          const on = th.key === theme;
          return (
            <Pressable
              key={th.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={th.name}
              onPress={() => setTheme(th.key)}
              style={{ alignItems: 'center', width: 78 }}
            >
              <View style={{ borderWidth: on ? 2 : 0, borderColor: colors.accent, borderRadius: 6, padding: on ? 2 : 4 }}>
                <ThemeCover theme={th.key} title={title || '제목'} width={66} />
              </View>
              <Text numberOfLines={2} style={{ marginTop: 4, fontFamily: on ? fonts.sansBold : fonts.sans, fontSize: 11, lineHeight: 14, color: on ? colors.ink : colors.muted, textAlign: 'center' }}>
                {th.key === recommended ? '추천 · ' : ''}
                {th.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={{ marginTop: space.md }}>
        <Field label="제목" value={title} onChangeText={setTitle} maxLength={40} />
        <Field label={t.key === 'photo_year' ? '연도 (예: 1958 — 2026)' : '부제 (선택)'} value={subtitle} onChangeText={setSubtitle} maxLength={40} />
      </View>

      <ErrorText message={error} />
      <Button label="이 디자인으로 내보내기 →" onPress={save} loading={busy} />
    </Screen>
  );
}
