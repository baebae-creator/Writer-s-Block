import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BookCover } from '../../../components/BookCover';
import { BookStepBar } from '../../../components/BookStepBar';
import { Button, Chip, ErrorText, Field, Loading, Screen } from '../../../components/ui';
import { GENRE_DATA, type CoverStyle } from '../../../lib/genreData';
import { supabase } from '../../../lib/supabase';
import { colors, radius, space, type } from '../../../lib/theme';

const STYLE_NAME: Record<CoverStyle, string> = {
  minimal: '여백',
  classic: '클래식',
  bold: '굵게',
  poetry: '세로쓰기',
  gradient: '그라데이션',
};

// 엮기(②) — 표지. 출판 MCP와 같은 5가지 스타일과 장르별 색 조합을 미리 보며 고른다.
export default function Cover() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [genre, setGenre] = useState<string | null>(null);
  const [author, setAuthor] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [style, setStyle] = useState<CoverStyle>('minimal');
  const [pair, setPair] = useState<[string, string]>(['#F4EFE6', '#2E3A3F']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: b, error: e } = await supabase
        .from('books')
        .select('genre,title,subtitle,cover_style,cover_primary,cover_secondary,author_id,profiles!books_author_id_fkey(nickname)')
        .eq('id', id)
        .single();
      if (e || !b) return setError(e?.message ?? '책을 찾을 수 없습니다.');
      const prof = b.profiles as unknown as { nickname: string } | null;
      setGenre(b.genre);
      setTitle(b.title);
      setSubtitle(b.subtitle ?? '');
      setAuthor(prof?.nickname ?? '');
      const known = (Object.keys(STYLE_NAME) as CoverStyle[]).includes(b.cover_style as CoverStyle);
      setStyle(known && b.cover_style !== 'minimal' ? (b.cover_style as CoverStyle) : GENRE_DATA.defaultCover[b.genre] ?? 'minimal');
      // 저장된 색이 기본값이면 장르 첫 색 조합으로 시작
      const p = GENRE_DATA.palettes[b.genre]?.[0];
      setPair(b.cover_primary && b.cover_primary !== '#F4EFE6' ? [b.cover_primary, b.cover_secondary] : p ?? ['#F4EFE6', '#2E3A3F']);
    })();
  }, [id]);

  const save = async () => {
    if (!title.trim()) return setError('제목을 적어 주세요.');
    setBusy(true);
    const { error: e } = await supabase
      .from('books')
      .update({
        title: title.trim(),
        subtitle: subtitle.trim(),
        cover_style: style,
        cover_primary: pair[0],
        cover_secondary: pair[1],
      })
      .eq('id', id);
    setBusy(false);
    if (e) return setError(e.message);
    router.replace({ pathname: '/book/[id]/publish', params: { id } });
  };

  if (!genre) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  return (
    <Screen>
      <BookStepBar bookId={String(id)} active="weave" />

      <View style={{ alignItems: 'center', marginBottom: space.lg }}>
        <BookCover title={title || '제목'} subtitle={subtitle} author={author} style={style} primary={pair[0]} secondary={pair[1]} width={200} />
      </View>

      <Field label="제목" value={title} onChangeText={setTitle} maxLength={40} />
      <Field label="부제 (선택)" value={subtitle} onChangeText={setSubtitle} maxLength={40} />

      <Text style={[type.label, { marginBottom: space.sm }]}>스타일</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm }}>
        {(Object.keys(STYLE_NAME) as CoverStyle[]).map((k) => (
          <Chip key={k} label={STYLE_NAME[k]} selected={style === k} onPress={() => setStyle(k)} />
        ))}
      </View>
      <Text style={[type.small, { marginBottom: space.md }]}>{GENRE_DATA.coverStyles[style]}</Text>

      <Text style={[type.label, { marginBottom: space.sm }]}>색 조합</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.lg }}>
        {Object.values(GENRE_DATA.palettes)
          .flat()
          .filter((p, i, all) => all.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i)
          .map(([a, b]) => {
            const on = pair[0] === a && pair[1] === b;
            return (
              <Pressable
                key={a + b}
                onPress={() => setPair([a, b])}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                style={{
                  flexDirection: 'row',
                  borderRadius: radius.sm,
                  overflow: 'hidden',
                  marginRight: space.sm,
                  marginBottom: space.sm,
                  borderWidth: on ? 2 : 1,
                  borderColor: on ? colors.accent : colors.line,
                }}
              >
                <View style={{ width: 22, height: 30, backgroundColor: a }} />
                <View style={{ width: 22, height: 30, backgroundColor: b }} />
              </Pressable>
            );
          })}
      </View>

      <ErrorText message={error} />
      <Button label="표지 저장하고 내보내기 →" onPress={save} loading={busy} />
    </Screen>
  );
}
