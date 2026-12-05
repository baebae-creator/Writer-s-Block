import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BookCover } from '../../../components/BookCover';
import { ExportPanel } from '../../../components/ExportPanel';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../../components/ui';
import type { CoverStyle } from '../../../lib/genreData';
import { supabase } from '../../../lib/supabase';
import { colors, space, type } from '../../../lib/theme';

type Book = {
  title: string;
  subtitle: string;
  status: string;
  visibility: string;
  cover_style: CoverStyle;
  cover_primary: string;
  cover_secondary: string;
  profiles: { nickname: string } | null;
};
type Ch = { no: number; title: string; content: string; author_retention: number };

const VISIBILITY = [
  { key: 'public', name: '전체 공개', hint: '구독자가 모든 장을 읽을 수 있습니다.' },
  { key: 'first_chapter', name: '1장 미리보기', hint: '1장만 공개하고 나머지는 나만 봅니다.' },
  { key: 'private', name: '완성만 (비공개)', hint: '서재에 올리지 않고 내 책장에만 둡니다.' },
] as const;

// 완성·공개: 점검표 → 공개 범위 → 공개. 쓴 장이 없으면 서버가 공개를 막는다.
export default function Publish() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [chapters, setChapters] = useState<Ch[]>([]);
  const [visibility, setVisibility] = useState<'public' | 'first_chapter' | 'private'>('public');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data: b, error: e }, { data: c }] = await Promise.all([
        supabase
          .from('books')
          .select('title,subtitle,status,visibility,cover_style,cover_primary,cover_secondary,profiles!books_author_id_fkey(nickname)')
          .eq('id', id)
          .single(),
        supabase.from('chapters').select('no,title,content,author_retention').eq('book_id', id).order('no'),
      ]);
      if (e || !b) return setError(e?.message ?? '책을 찾을 수 없습니다.');
      setBook(b as unknown as Book);
      if (b.visibility !== 'private') setVisibility(b.visibility as 'public' | 'first_chapter');
      setChapters((c ?? []) as Ch[]);
    })();
  }, [id]);

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const len = (t: string) => t.replace(/\s/g, '').length;
  const written = chapters.filter((c) => c.content.trim());
  const empty = chapters.filter((c) => !c.content.trim());
  const total = written.reduce((n, c) => n + len(c.content), 0);
  const share = total ? written.reduce((n, c) => n + len(c.content) * Number(c.author_retention), 0) / total : 1;
  const checks = [
    { ok: written.length > 0, text: `쓴 장 ${written.length}/${chapters.length}` },
    { ok: empty.length === 0, text: empty.length ? `비어 있는 장: ${empty.map((c) => c.no).join(', ')}장` : '빈 장 없음' },
    { ok: total >= 3000, text: `분량 ${total.toLocaleString()}자 (짧은 책 권장 3,000자 이상)` },
    { ok: share >= 0.6, text: `저자가 쓴 문장 ${Math.round(share * 100)}% (서재에 표시됩니다)` },
  ];
  const published = book.status === 'published';

  const publish = async () => {
    setBusy(true);
    setError(null);
    const status = visibility === 'private' ? 'done' : 'published';
    const { error: e } = await supabase.from('books').update({ status, visibility }).eq('id', id);
    setBusy(false);
    if (e) return setError(e.message);
    router.replace({ pathname: '/book/[id]', params: { id } });
  };

  const unpublish = async () => {
    setBusy(true);
    const { error: e } = await supabase.from('books').update({ status: 'done', visibility: 'private' }).eq('id', id);
    setBusy(false);
    if (e) return setError(e.message);
    router.replace({ pathname: '/book/[id]', params: { id } });
  };

  return (
    <Screen>
      <Title sub={published ? '서재에 공개된 책입니다' : '마지막 점검'}>완성 · 공개</Title>
      <View style={{ alignItems: 'center', marginBottom: space.lg }}>
        <BookCover
          title={book.title}
          subtitle={book.subtitle}
          author={book.profiles?.nickname}
          style={book.cover_style}
          primary={book.cover_primary}
          secondary={book.cover_secondary}
          width={160}
        />
      </View>

      <Card>
        {checks.map((c) => (
          <Text key={c.text} style={[type.body, { color: c.ok ? colors.ink : colors.danger, marginBottom: space.xs }]}>
            {c.ok ? '✓' : '!'} {c.text}
          </Text>
        ))}
      </Card>

      {written.length ? <ExportPanel bookId={id} /> : null}

      {published ? (
        <Button variant="secondary" label="서재에서 내리기" onPress={unpublish} loading={busy} />
      ) : (
        <>
          <Text style={[type.label, { marginBottom: space.sm }]}>공개 범위</Text>
          {VISIBILITY.map((v) => (
            <Pressable key={v.key} onPress={() => setVisibility(v.key)} accessibilityRole="radio"
              accessibilityState={{ checked: visibility === v.key }}>
              <Card style={visibility === v.key ? { borderColor: colors.accent, borderWidth: 2 } : undefined}>
                <Text style={type.label}>{v.name}</Text>
                <Text style={type.small}>{v.hint}</Text>
              </Card>
            </Pressable>
          ))}
          <ErrorText message={error} />
          <Button
            label={visibility === 'private' ? '완성으로 표시' : '서재에 공개하기'}
            onPress={publish}
            loading={busy}
            disabled={!written.length}
          />
          <Text style={[type.small, { marginTop: space.md }]}>
            공개 후에도 내용을 고칠 수 있고, 언제든 서재에서 내릴 수 있습니다.
          </Text>
        </>
      )}
    </Screen>
  );
}
