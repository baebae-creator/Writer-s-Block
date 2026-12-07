import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BookCover } from '../../components/BookCover';
import { Card, ErrorText, Loading, Screen, Title } from '../../components/ui';
import type { CoverStyle } from '../../lib/genreData';
import { genreName } from '../../lib/genres';
import { supabase } from '../../lib/supabase';
import { space, type } from '../../lib/theme';

type LibraryBook = {
  cover_url?: string | null;
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  logline: string;
  author_name: string;
  author_share: number;
  rating: number;
  review_count: number;
  cover_style: CoverStyle;
  cover_primary: string;
  cover_secondary: string;
};

export default function Library() {
  const [books, setBooks] = useState<LibraryBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('library_books')
        .select('id,title,subtitle,genre,logline,author_name,author_share,rating,review_count,cover_style,cover_primary,cover_secondary,cover_url')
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
        <Pressable
          key={b.id}
          accessibilityRole="link"
          onPress={() => router.push({ pathname: '/library/[id]', params: { id: b.id } })}
        >
          <Card style={{ flexDirection: 'row' }}>
            <BookCover
              title={b.title}
              style={b.cover_style}
              photo={b.cover_url}
              primary={b.cover_primary}
              secondary={b.cover_secondary}
              width={72}
            />
            <View style={{ flex: 1, marginLeft: space.md }}>
              <Text style={type.small}>
                {genreName(b.genre)} · {b.author_name}
              </Text>
              <Text style={[type.heading, { marginTop: space.xs }]}>{b.title}</Text>
              {b.logline ? (
                <Text style={[type.small, { marginTop: space.xs }]} numberOfLines={2}>
                  {b.logline}
                </Text>
              ) : null}
              <Text style={[type.small, { marginTop: space.xs }]}>
                ★ {b.rating} ({b.review_count}) · 저자 문장 {Math.round(Number(b.author_share) * 100)}%
              </Text>
            </View>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
