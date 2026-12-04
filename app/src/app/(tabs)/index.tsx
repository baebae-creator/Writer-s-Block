import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { Card, ErrorText, Loading, Screen, Title } from '../../components/ui';
import { genreName } from '../../lib/genres';
import { supabase } from '../../lib/supabase';
import { space, type } from '../../lib/theme';

type LibraryBook = {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  logline: string;
  author_name: string;
  author_share: number;
  rating: number;
  review_count: number;
};

export default function Library() {
  const [books, setBooks] = useState<LibraryBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('library_books')
        .select('id,title,subtitle,genre,logline,author_name,author_share,rating,review_count')
        .order('published_at', { ascending: false })
        .limit(30)
        .then(({ data, error: e }) => {
          if (e) setError(e.message);
          else setBooks((data ?? []) as LibraryBook[]);
        });
    }, []),
  );

  return (
    <Screen>
      <Title sub="경험으로 쓴 짧은 책들">서재</Title>
      <ErrorText message={error} />
      {books === null && !error ? <Loading /> : null}
      {books?.length === 0 ? (
        <Card>
          <Text style={type.body}>아직 공개된 책이 없습니다.</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            ‘만들기’에서 첫 책을 시작해 보세요. 완성하면 이곳에 꽂힙니다.
          </Text>
        </Card>
      ) : null}
      {books?.map((b) => (
        <Card key={b.id}>
          <Text style={type.small}>
            {genreName(b.genre)} · {b.author_name}
          </Text>
          <Text style={[type.heading, { marginTop: space.xs }]}>{b.title}</Text>
          {b.logline ? <Text style={[type.body, { marginTop: space.xs }]}>{b.logline}</Text> : null}
          <View style={{ flexDirection: 'row', marginTop: space.sm }}>
            <Text style={type.small}>
              저자가 쓴 문장 {Math.round(b.author_share * 100)}% · 별점 {b.rating} ({b.review_count})
            </Text>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
