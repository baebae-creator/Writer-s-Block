import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BookCover } from '../../components/BookCover';
import { ReportButton } from '../../components/ReportButton';
import { Button, Card, ErrorText, Field, Loading, Screen } from '../../components/ui';
import { canReadAll, unlockWithFreePass, useAccess } from '../../lib/access';
import { useAuth } from '../../lib/auth';
import type { CoverStyle } from '../../lib/genreData';
import { genreName } from '../../lib/genres';
import { PRO_MONTHLY_PRICE } from '../../lib/pricing';
import { supabase } from '../../lib/supabase';
import { colors, space, type } from '../../lib/theme';

type LibBook = {
  cover_url?: string | null;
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
  const [toc, setToc] = useState<{ no: number; title: string; chars: number }[]>([]);
  const [authorId, setAuthorId] = useState<string | null>(null);
  const { access, reload: reloadAccess } = useAccess();
  const [unlocking, setUnlocking] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: b, error: e }, { data: chs }, { data: rv }, { data: pr }] = await Promise.all([
      supabase.from('library_books').select('*').eq('id', id).single(),
      supabase.from('books').select('toc,author_id').eq('id', id).single(),
      supabase
        .from('reviews')
        .select('id,user_id,rating,comment,profiles!reviews_user_id_fkey(nickname)')
        .eq('book_id', id)
        .order('created_at', { ascending: false })
        .limit(20),
      session
        ? supabase.from('reading_progress').select('chapter_no').eq('book_id', id).eq('user_id', session.user.id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    if (e || !b) return setError(e?.message ?? '책을 찾을 수 없습니다.');
    setBook(b as LibBook);
    setToc((chs?.toc ?? []) as { no: number; title: string; chars: number }[]);
    setAuthorId(chs?.author_id ?? null);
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
  const isAuthor = !!session && authorId === session.user.id;
  const full = isAuthor || canReadAll(access, id);
  const previewOnly = book.visibility === 'first_chapter';
  const open = (no: number) => full || no === 1;
  const read = (no: number) =>
    open(no)
      ? router.push({ pathname: '/read/[id]/[no]', params: { id, no: String(no) } })
      : router.push('/subscribe');

  const unlockFree = async () => {
    setUnlocking(true);
    setError(null);
    try {
      await unlockWithFreePass(id);
      await reloadAccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', marginBottom: space.lg }}>
        <BookCover
          title={book.title}
          subtitle={book.subtitle}
          author={book.author_name}
          style={book.cover_style}
          photo={book.cover_url}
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
      {!isAuthor ? (
        <View style={{ alignItems: 'flex-end', marginBottom: space.md }}>
          <ReportButton bookId={id} label="이 책 신고" />
        </View>
      ) : null}

      {toc.length ? (
        <Button
          label={progress && open(progress) ? `${progress}장부터 이어 읽기` : full ? '읽기 시작' : '1장 무료로 읽기'}
          onPress={() => read(progress && open(progress) ? progress : toc[0].no)}
        />
      ) : null}

      {!full && !previewOnly && toc.length > 1 && access ? (
        <Card style={{ marginTop: space.md, backgroundColor: colors.tint, borderColor: colors.tint }}>
          <Text style={type.label}>끝까지 읽으려면</Text>
          <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
            무료 체험으로 이 책을 30일 동안 열 수 있습니다. 이번 달 {access.free_left}/{access.free_total}권 남음.
          </Text>
          {access.free_left > 0 ? (
            <Button label="무료 체험으로 이 책 열기" onPress={unlockFree} loading={unlocking} />
          ) : null}
          <Button
            variant={access.free_left > 0 ? 'secondary' : 'primary'}
            label={`구독하고 모든 책 읽기 · 월 ${PRO_MONTHLY_PRICE}`}
            onPress={() => router.push('/subscribe')}
            style={{ marginTop: space.sm }}
          />
        </Card>
      ) : null}

      <Text style={[type.heading, { marginTop: space.xl, marginBottom: space.sm }]}>차례</Text>
      {toc.map((c) => (
        <Pressable key={c.no} onPress={() => read(c.no)} accessibilityRole="link">
          <Text style={[type.body, { paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.line }]}>
            {open(c.no) ? '' : '🔒 '}
            {c.no}. {c.title}
            <Text style={type.small}>  {c.chars?.toLocaleString()}자</Text>
          </Text>
        </Pressable>
      ))}
      {book.visibility === 'first_chapter' ? (
        <Text style={[type.small, { marginTop: space.sm }]}>이 책은 1장만 미리 볼 수 있습니다.</Text>
      ) : null}

      <Text style={[type.heading, { marginTop: space.xl, marginBottom: space.sm }]}>리뷰</Text>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: space.sm }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable
              key={n}
              accessibilityRole="radio"
              accessibilityLabel={`${n}점`}
              accessibilityState={{ checked: rating === n }}
              onPress={() => setRating(n)}
              hitSlop={4}
              style={{ paddingVertical: 4, paddingRight: 4 }}
            >
              <Text style={{ fontSize: 26, color: n <= rating ? colors.accent : colors.line }}>★</Text>
            </Pressable>
          ))}
          <Text style={[type.small, { marginLeft: space.xs }]}>{rating}점</Text>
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
          {r.user_id !== session?.user.id ? (
            <View style={{ marginTop: space.xs }}>
              <ReportButton reviewId={r.id} />
            </View>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
