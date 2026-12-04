import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { genreName } from '../../lib/genres';
import { supabase } from '../../lib/supabase';
import { space, type } from '../../lib/theme';

type MyBook = { id: string; title: string; genre: string; status: string; one_liner: string; updated_at: string };

const STATUS: Record<string, string> = { writing: '쓰는 중', done: '완성', published: '서재에 공개' };

export default function Shelf() {
  const { session } = useAuth();
  const [books, setBooks] = useState<MyBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      supabase
        .from('books')
        .select('id,title,genre,status,one_liner,updated_at')
        .eq('author_id', session.user.id)
        .order('updated_at', { ascending: false })
        .then(({ data, error: e }) => {
          if (e) setError(e.message);
          else setBooks((data ?? []) as MyBook[]);
        });
    }, [session]),
  );

  return (
    <Screen>
      <Title sub="내가 만들고 있는 책">내 책장</Title>
      <ErrorText message={error} />
      {books === null && !error ? <Loading /> : null}
      {books?.length === 0 ? (
        <Card>
          <Text style={type.body}>아직 만든 책이 없습니다.</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>‘만들기’ 탭에서 한 줄로 시작하세요.</Text>
        </Card>
      ) : null}
      {books?.map((b) => (
        <Link key={b.id} href={{ pathname: '/book/[id]', params: { id: b.id } }} asChild>
          <Pressable accessibilityRole="link">
            <Card>
              <Text style={type.small}>
                {genreName(b.genre)} · {STATUS[b.status] ?? b.status}
              </Text>
              <Text style={[type.heading, { marginTop: space.xs }]}>{b.title}</Text>
            </Card>
          </Pressable>
        </Link>
      ))}
      <Button
        variant="secondary"
        label="로그아웃"
        style={{ marginTop: space.xl }}
        onPress={() => supabase.auth.signOut()}
      />
    </Screen>
  );
}
