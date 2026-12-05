import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorText, Loading, Screen } from '../../../components/ui';
import { useAuth } from '../../../lib/auth';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, space, type } from '../../../lib/theme';

type Ch = { no: number; title: string; content: string };

// 읽기: 명조체, 넉넉한 줄 간격. 원고 표기(## 소제목, > 인용, *** 장면 전환)를 그대로 살린다.
export default function Reader() {
  const { id, no } = useLocalSearchParams<{ id: string; no: string }>();
  const { session } = useAuth();
  const [ch, setCh] = useState<Ch | null>(null);
  const [book, setBook] = useState<{ title: string; author_id: string } | null>(null);
  const [nextNo, setNextNo] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    (async () => {
      const n = Number(no);
      // 차례(books.toc)는 누구나 볼 수 있고, 본문은 권한(1장 무료·체험권·구독)이 있을 때만 DB가 내준다
      const [{ data, error: e }, { data: b }] = await Promise.all([
        supabase.from('chapters').select('no,title,content').eq('book_id', id).eq('no', n).maybeSingle(),
        supabase.from('books').select('toc,title,author_id').eq('id', id).single(),
      ]);
      const toc = ((b?.toc ?? []) as { no: number }[]).map((t) => t.no);
      const next = toc.find((x) => x > n) ?? null;
      if (b) setBook({ title: b.title as string, author_id: b.author_id as string });
      if (e) return setError(e.message);
      if (!data) {
        if (toc.includes(n)) setLocked(true);
        else setError('없는 장입니다.');
        return;
      }
      setCh(data as Ch);
      setNextNo(next);
      if (session) {
        await supabase.from('reading_progress').upsert(
          { user_id: session.user.id, book_id: id, chapter_no: n, finished: next === null, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,book_id' },
        );
      }
    })();
  }, [id, no, session]);

  if (locked) {
    return (
      <Screen>
        <Text style={[type.title, { marginTop: space.xl }]}>여기부터는 구독 또는 무료 체험으로</Text>
        <Text style={[type.body, { marginVertical: space.lg }]}>
          1장은 누구나 무료입니다. 이 책을 끝까지 읽으려면 무료 체험(30일마다 책 3권)이나 구독을 이용해 주세요.
        </Text>
        <Button label="책 소개로 돌아가 무료 체험 쓰기" onPress={() => router.replace({ pathname: '/library/[id]', params: { id } })} />
        <Button variant="secondary" label="구독하기 · 월 3,000원" onPress={() => router.push('/subscribe')} style={{ marginTop: space.md }} />
      </Screen>
    );
  }
  if (!ch) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const mine = !!session && book?.author_id === session.user.id;
  const body = { fontFamily: fonts.serifRegular, fontSize: 17, lineHeight: 31, color: colors.ink };
  const blocks = ch.content.split(/\n{2,}|\n(?=## |> |\*\*\*)/);

  return (
    <Screen>
      {book?.title ? <Text style={[type.small, { marginTop: space.lg }]}>{book.title}</Text> : null}
      <Text style={[type.small, { marginTop: book?.title ? space.xs : space.lg }]}>{ch.no}장</Text>
      <Text style={[type.title, { marginBottom: space.xl }]}>{ch.title}</Text>
      {blocks.map((raw, i) => {
        const b = raw.trim();
        if (!b) return null;
        if (b === '***' || b === '---')
          return <Text key={i} style={[type.small, { textAlign: 'center', marginVertical: space.lg }]}>* * *</Text>;
        if (b.startsWith('## ') || b.startsWith('### '))
          return <Text key={i} style={[type.heading, { marginTop: space.lg, marginBottom: space.sm }]}>{b.replace(/^#+\s/, '')}</Text>;
        if (b.startsWith('> '))
          return (
            <View key={i} style={{ borderLeftWidth: 2, borderLeftColor: colors.accent, paddingLeft: space.md, marginBottom: space.lg }}>
              <Text style={[body, { color: colors.muted }]}>{b.replace(/^>\s?/gm, '')}</Text>
            </View>
          );
        return <Text key={i} style={[body, { marginBottom: space.lg }]}>{b}</Text>;
      })}
      <View style={{ marginTop: space.xl }}>
        {nextNo ? (
          <Button label="다음 장" onPress={() => router.replace({ pathname: '/read/[id]/[no]', params: { id, no: String(nextNo) } })} />
        ) : mine ? (
          <Button label="내 책 다듬기" onPress={() => router.replace({ pathname: '/book/[id]', params: { id } })} />
        ) : (
          <>
            <Text style={[type.body, { textAlign: 'center', marginBottom: space.md }]}>끝까지 읽었습니다.</Text>
            <Button variant="secondary" label="리뷰 남기러 가기" onPress={() => router.back()} />
          </>
        )}

        {/* 내가 만든 책이면 읽던 자리에서 바로 이어 간다: 질문으로 살 붙이기 → 표지 → 내보내기·투고 */}
        {mine ? (
          <View style={{ marginTop: space.xl }}>
            <Text style={[type.heading, { marginBottom: space.sm }]}>이 책으로 더 하기</Text>
            <Button
              variant="secondary"
              label="더 다듬기 · 질문으로 살 붙이기"
              onPress={() => router.replace({ pathname: '/book/[id]/interview', params: { id } })}
            />
            <Button
              variant="secondary"
              label="표지 디자인"
              onPress={() => router.replace({ pathname: '/book/[id]/cover', params: { id } })}
              style={{ marginTop: space.sm }}
            />
            <Button
              variant="secondary"
              label="PDF·EPUB 내보내기 · 투고"
              onPress={() => router.replace({ pathname: '/book/[id]/publish', params: { id } })}
              style={{ marginTop: space.sm }}
            />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
