import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BookCover } from '../../components/BookCover';
import { Button, Card, Chip, ErrorText, Field, Loading, Screen } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import type { CoverStyle } from '../../lib/genreData';
import { genreName } from '../../lib/genres';
import { supabase } from '../../lib/supabase';
import { colors, space, type } from '../../lib/theme';

type LibBook = {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  logline: string;
  author_name: string;
  author_share: number;
  visibility: string;
  rating: number;
  review_count: number;
  cover_style: CoverStyle;
  cover_primary: string;
  cover_secondary: string;
};
type Review = { id: string; user_id: string; rating: number; comment: string; profiles: { nickname: string } | null };

// 서재의 책 한 권: 표지·소개·차례·리뷰. 읽을 수 있는 장은 공개 범위(RLS)가 정한다.
export default function LibraryBook() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const [book, setBook] = useState<LibBook | null>(null);
  const [toc, setToc] = useState<{ no: number; title: string }[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: b, error: e }, { data: chs }, { data: rv }, { data: pr }] = await Promise.all([
      supabase.from('library_books').select('*').eq('id', id).single(),
      supabase.from('chapters').select('no,title').eq('book_id', id).order('no'),
      supabase
        .from('reviews')
        .select('id,user_id,rating,comment,profiles(nickname)')
        .eq('book_id', id)
        .order('created_at', { ascending: false })
        .limit(20),
      session
        ? supabase.from('reading_progress').select('chapter_no').eq('book_id', id).eq('user_id', session.user.id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    if (e || !b) return setError(e?.message ?? '책을 찾을 수 없습니다.');
    setBook(b as LibBook);
    setToc(chs ?? []);
    setReviews((rv ?? []) as unknown as Review[]);
    setProgress(pr?.chapter_no ?? null);
    const mine = (rv ?? []).find((r) => r.user_id === session?.user.id);
    if (mine) {
      setRating(mine.rating);
      setComment(mine.comment);
    }
  }, [id, session]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const saveReview = async () => {
    if (!session) return;
    const { error: e } = await supabase
      .from('reviews')
      .upsert(
        { book_id: id, user_id: session.user.id, rating, comment: comment.trim().slice(0, 300) },
        { onConflict: 'book_id,user_id' },
      );
    if (e) return setError(e.message);
    load();
  };

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  const read = (no: number) => router.push({ pathname: '/read/[id]/[no]', params: { id, no: String(no) } });

  return (
    <Screen>
      <View style={{ alignItems: 'center', marginBottom: space.lg }}>
        <BookCover
          title={book.title}
          subtitle={book.subtitle}
          author={book.author_name}
          style={book.cover_style}
          primary={book.cover_primary}
          secondary={book.cover_secondary}
          width={180}
        />
      </View>
      <Text style={[type.title, { textAlign: 'center' }]}>{book.title}</Text>
      <Text style={[type.small, { textAlign: 'center', marginBottom: space.md }]}>
        {genreName(book.genre)} · {book.author_name} · ★ {book.rating} ({book.review_count}) · 저자가 쓴 문장{' '}
        {Math.round(Number(book.author_share) * 100)}%
      </Text>
      {book.logline ? <Text style={[type.body, { marginBottom: space.lg }]}>{book.logline}</Text> : null}

      {toc.length ? (
        <Button label={progress ? `${progress}장부터 이어 읽기` : '읽기 시작'} onPress={() => read(progress ?? toc[0].no)} />
      ) : null}

      <Text style={[type.heading, { marginTop: space.xl, marginBottom: space.sm }]}>차례</Text>
      {toc.map((c) => (
        <Pressable key={c.no} onPress={() => read(c.no)} accessibilityRole="link">
          <Text style={[type.body, { paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.line }]}>
            {c.no}. {c.title}
          </Text>
        </Pressable>
      ))}
      {book.visibility === 'first_chapter' ? (
        <Text style={[type.small, { marginTop: space.sm }]}>이 책은 1장만 미리 볼 수 있습니다.</Text>
      ) : null}

      <Text style={[type.heading, { marginTop: space.xl, marginBottom: space.sm }]}>리뷰</Text>
      <Card>
        <View style={{ flexDirection: 'row', marginBottom: space.sm }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Chip key={n} label={'★'.repeat(n)} selected={rating === n} onPress={() => setRating(n)} />
          ))}
        </View>
        <Field value={comment} onChangeText={setComment} placeholder="한 줄 감상 (300자 이내)" maxLength={300} multiline />
        <Button variant="secondary" label="리뷰 남기기" onPress={saveReview} />
      </Card>
      <ErrorText message={error} />
      {reviews.map((r) => (
        <Card key={r.id}>
          <Text style={type.small}>
            {'★'.repeat(r.rating)} · {r.profiles?.nickname ?? '독자'}
          </Text>
          {r.comment ? <Text style={[type.body, { marginTop: space.xs }]}>{r.comment}</Text> : null}
        </Card>
      ))}
    </Screen>
  );
}
