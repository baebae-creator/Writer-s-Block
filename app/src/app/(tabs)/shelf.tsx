import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Text } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../components/ui';
import { useAccess } from '../../lib/access';
import { useAuth } from '../../lib/auth';
import { genreName } from '../../lib/genres';
import { linkSocialIdentity } from '../../lib/socialAuth';
import { supabase } from '../../lib/supabase';
import { colors, space, type } from '../../lib/theme';

type MyBook = { id: string; title: string; genre: string; status: string; one_liner: string; updated_at: string };

const STATUS: Record<string, string> = { writing: '쓰는 중', done: '완성', published: '서재에 공개' };

export default function Shelf() {
  const { session, anonymous } = useAuth();
  const [books, setBooks] = useState<MyBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const { access } = useAccess();
  // 운영자 메뉴는 DB가 관리자로 확인한 계정에만 보인다(마이그레이션 0015 적용 전에는 항상 숨김)
  const [isAdmin, setIsAdmin] = useState(false);
  useFocusEffect(
    useCallback(() => {
      supabase.rpc('am_i_admin').then(({ data }) => setIsAdmin(data === true));
    }, []),
  );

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
      {anonymous ? (
        <Card style={{ borderColor: colors.accent }}>
          <Text style={type.label}>지금은 익명 계정이에요</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            만든 책은 이 기기에 남습니다. 구글 계정을 연결하면 기기를 바꿔도 이어서 쓸 수 있어요.
          </Text>
          <Button
            variant="secondary"
            label="구글 계정 연결"
            loading={linking}
            style={{ marginTop: space.md }}
            onPress={async () => {
              setLinking(true);
              try {
                const result = await linkSocialIdentity('google');
                if (result === 'success') Alert.alert('연결됐어요', '이제 같은 계정으로 어디서든 이어 쓸 수 있어요.');
              } catch (e) {
                Alert.alert('연결하지 못했어요', e instanceof Error ? e.message : '잠시 후 다시 시도해 주세요.');
              } finally {
                setLinking(false);
              }
            }}
          />
        </Card>
      ) : null}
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
      {books && books.length >= 2 ? (
        <Button
          label="📚 여러 작품 묶어 책 만들기"
          onPress={() => router.push('/compile')}
          style={{ marginTop: space.lg }}
        />
      ) : null}
      {access ? (
        <Card style={{ marginTop: space.xl }}>
          <Text style={type.label}>{access.subscribed ? '서재 구독 중' : '무료 체험'}</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            {access.subscribed
              ? `${access.expires_at ? new Date(access.expires_at).toLocaleDateString('ko-KR') : ''}까지 모든 책을 읽을 수 있습니다.`
              : `30일마다 책 ${access.free_total}권 무료 · 이번 달 ${access.free_left}권 남음`}
          </Text>
          <Button
            variant="secondary"
            label={access.subscribed ? '구독 관리' : '구독 알아보기'}
            onPress={() => router.push('/subscribe')}
            style={{ marginTop: space.md }}
          />
        </Card>
      ) : null}
      {isAdmin ? (
        <Button label="운영 화면" onPress={() => router.push('/admin')} style={{ marginTop: space.md }} />
      ) : null}
      <Button
        variant="secondary"
        label="의견 보내기 · 오류 신고"
        onPress={() => router.push('/feedback')}
        style={{ marginTop: space.md }}
      />
      <Button
        variant="secondary"
        label="로그아웃"
        style={{ marginTop: space.xl }}
        onPress={() => supabase.auth.signOut()}
      />
      <Text
        onPress={() => router.push('/delete-account')}
        style={[type.small, { marginTop: space.lg, textAlign: 'center', textDecorationLine: 'underline' }]}
      >
        계정 삭제
      </Text>
    </Screen>
  );
}
