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
  const [nextNo, setNextNo] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const n = Number(no);
      const [{ data, error: e }, { data: next }] = await Promise.all([
        supabase.from('chapters').select('no,title,content').eq('book_id', id).eq('no', n).maybeSingle(),
        supabase.from('chapters').select('no').eq('book_id', id).gt('no', n).order('no').limit(1).maybeSingle(),
      ]);
      if (e) return setError(e.message);
      if (!data) return setError('이 장은 공개 범위 밖이거나 없는 장입니다.');
      setCh(data as Ch);
      setNextNo(next?.no ?? null);
      if (session) {
        await supabase.from('reading_progress').upsert(
          { user_id: session.user.id, book_id: id, chapter_no: n, finished: !next, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,book_id' },
        );
      }
    })();
  }, [id, no, session]);

  if (!ch) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const body = { fontFamily: fonts.serifRegular, fontSize: 17, lineHeight: 31, color: colors.ink };
  const blocks = ch.content.split(/\n{2,}|\n(?=## |> |\*\*\*)/);

  return (
    <Screen>
      <Text style={[type.small, { marginTop: space.lg }]}>{ch.no}장</Text>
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
        ) : (
          <>
            <Text style={[type.body, { textAlign: 'center', marginBottom: space.md }]}>끝까지 읽었습니다.</Text>
            <Button variant="secondary" label="리뷰 남기러 가기" onPress={() => router.back()} />
          </>
        )}
      </View>
    </Screen>
  );
}
