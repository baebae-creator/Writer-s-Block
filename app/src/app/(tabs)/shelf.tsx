import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../components/ui';
import { useAccess } from '../../lib/access';
import { useAuth } from '../../lib/auth';
import { genreName } from '../../lib/genres';
import { linkSocialIdentity } from '../../lib/socialAuth';
import { supabase } from '../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../lib/theme';

type MyBook = { id: string; title: string; genre: string; status: string; one_liner: string; updated_at: string };

const STATUS: Record<string, string> = { writing: '쓰는 중', done: '완성', published: '서재에 공개' };

export default function Shelf() {
  const { session, anonymous } = useAuth();
  const [books, setBooks] = useState<MyBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  // 카드 안에서 바로 제목 짓기
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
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
      {/* 소스를 모아 한 권으로 묶는 곳 — 언제나 맨 위에서 바로 들어간다. */}
      <Button label="📚 소스 묶어 책 만들기" onPress={() => router.push('/compile')} style={{ marginBottom: space.lg }} />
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
      {books?.map((b) => {
        const editing = editingId === b.id;
        const openTitle = () => {
          setEditingId(b.id);
          setTitleDraft(b.title);
          setTitleError(null);
        };
        const cancel = () => {
          setEditingId(null);
          setTitleError(null);
        };
        const save = async () => {
          const next = titleDraft.trim().slice(0, 80);
          if (!next) {
            setTitleError('제목을 한 글자 이상 적어 주세요.');
            return;
          }
          setSavingTitle(true);
          setTitleError(null);
          const { error: e } = await supabase.from('books').update({ title: next }).eq('id', b.id);
          setSavingTitle(false);
          if (e) {
            setTitleError(e.message);
            return;
          }
          setBooks((prev) => prev?.map((x) => (x.id === b.id ? { ...x, title: next } : x)) ?? prev);
          setEditingId(null);
        };
        const remove = () => {
          Alert.alert('작품 삭제', '이 작품을 삭제할까요? 되돌릴 수 없습니다.', [
            { text: '취소', style: 'cancel' },
            {
              text: '삭제',
              style: 'destructive',
              onPress: async () => {
                const { error: e } = await supabase.from('books').delete().eq('id', b.id);
                if (e) {
                  Alert.alert('삭제하지 못했어요', e.message);
                  return;
                }
                // 장·AI 기록·리뷰는 books를 따라 함께 지워진다(외래키 cascade).
                setBooks((prev) => prev?.filter((x) => x.id !== b.id) ?? prev);
                if (editingId === b.id) setEditingId(null);
              },
            },
          ]);
        };
        return (
          <Card key={b.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={type.small}>
                {genreName(b.genre)} · {STATUS[b.status] ?? b.status}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                {!editing ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="제목 짓기"
                    onPress={openTitle}
                    hitSlop={8}
                    style={({ pressed }) => ({
                      paddingHorizontal: space.sm,
                      paddingVertical: 3,
                      borderRadius: radius.pill,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.white,
                      opacity: pressed ? 0.6 : 1,
                    })}
                  >
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: colors.ink }}>✏️ 제목</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="작품 삭제"
                  onPress={remove}
                  hitSlop={8}
                  style={({ pressed }) => ({
                    paddingHorizontal: space.sm,
                    paddingVertical: 3,
                    marginLeft: space.xs,
                    borderRadius: radius.pill,
                    borderWidth: 1,
                    borderColor: colors.line,
                    backgroundColor: colors.white,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: colors.danger }}>🗑️ 삭제</Text>
                </Pressable>
              </View>
            </View>

            {editing ? (
              <View style={{ marginTop: space.xs }}>
                <TextInput
                  value={titleDraft}
                  onChangeText={(v) => {
                    setTitleDraft(v);
                    if (titleError) setTitleError(null);
                  }}
                  placeholder="책 제목"
                  placeholderTextColor={colors.muted}
                  maxLength={80}
                  autoFocus
                  style={{
                    minHeight: 46,
                    paddingVertical: 10,
                    paddingHorizontal: space.sm,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: radius.md,
                    backgroundColor: colors.white,
                    fontFamily: fonts.sans,
                    fontSize: 15,
                    lineHeight: 21,
                    color: colors.ink,
                    textAlignVertical: 'center',
                  }}
                />
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: space.sm }}>
                  <Pressable accessibilityRole="button" onPress={cancel} hitSlop={8} style={{ paddingHorizontal: space.md, paddingVertical: 6 }}>
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>취소</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: savingTitle }}
                    onPress={save}
                    hitSlop={8}
                    style={{
                      paddingHorizontal: space.lg,
                      paddingVertical: 6,
                      borderRadius: radius.pill,
                      backgroundColor: colors.ink,
                      opacity: savingTitle ? 0.5 : 1,
                      marginLeft: space.xs,
                    }}
                  >
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.white }}>
                      {savingTitle ? '저장 중…' : '저장'}
                    </Text>
                  </Pressable>
                </View>
                <ErrorText message={titleError} />
              </View>
            ) : (
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push({ pathname: '/book/[id]', params: { id: b.id } })}
              >
                <Text style={[type.heading, { marginTop: space.xs }]} numberOfLines={2} ellipsizeMode="tail">
                  {b.title}
                </Text>
              </Pressable>
            )}
          </Card>
        );
      })}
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
