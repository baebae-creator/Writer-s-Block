import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../../components/ui';
import { useAccess } from '../../lib/access';
import { useAuth } from '../../lib/auth';
import { genreName } from '../../lib/genres';
import { unitOf } from '../../lib/lengths';
import { linkSocialIdentity, socialProviderLabel, type SocialProvider } from '../../lib/socialAuth';
import { supabase } from '../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../lib/theme';

type MyBook = { id: string; title: string; genre: string; status: string; one_liner: string; updated_at: string };
type Progress = { total: number; written: number };

const STATUS: Record<string, string> = { writing: '쓰는 중', done: '완성', published: '서재에 공개' };

// 책장 — 카드는 제목·진행·상태만. 누르면 그 책의 '지금 단계'로 바로 들어간다.
export default function Shelf() {
  const { session, anonymous } = useAuth();
  const [books, setBooks] = useState<MyBook[] | null>(null);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState<SocialProvider | null>(null);
  // 카드 안에서 바로 제목 짓기 · 삭제
  const [menuId, setMenuId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const { access } = useAccess();
  // 운영자 메뉴는 DB가 관리자로 확인한 계정에만 보인다(마이그레이션 0015 적용 전에는 항상 숨김)
  const [isAdmin, setIsAdmin] = useState(false);

  const link = async (provider: SocialProvider) => {
    setLinking(provider);
    try {
      const result = await linkSocialIdentity(provider);
      if (result === 'success') {
        Alert.alert('연결됐어요', `이제 같은 ${socialProviderLabel[provider]} 계정으로 어디서든 이어 쓸 수 있어요.`);
      }
    } catch (e) {
      Alert.alert('연결하지 못했어요', e instanceof Error ? e.message : '잠시 후 다시 시도해 주세요.');
    } finally {
      setLinking(null);
    }
  };
  useFocusEffect(
    useCallback(() => {
      supabase.rpc('am_i_admin').then(({ data }) => setIsAdmin(data === true));
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      (async () => {
        const { data, error: e } = await supabase
          .from('books')
          .select('id,title,genre,status,one_liner,updated_at')
          .eq('author_id', session.user.id)
          .order('updated_at', { ascending: false });
        if (e) return setError(e.message);
        const list = (data ?? []) as MyBook[];
        setBooks(list);
        if (!list.length) return;
        // 장 수와 쓴 장 수 — 카드에서 어느 단계로 들어갈지 정한다.
        const { data: chs } = await supabase
          .from('chapters')
          .select('book_id,content')
          .in('book_id', list.map((b) => b.id));
        const map: Record<string, Progress> = {};
        for (const c of (chs ?? []) as { book_id: string; content: string | null }[]) {
          const p = map[c.book_id] ?? { total: 0, written: 0 };
          p.total += 1;
          if ((c.content ?? '').trim()) p.written += 1;
          map[c.book_id] = p;
        }
        setProgress(map);
      })();
    }, [session]),
  );

  // 지금 해야 할 단계: 덜 썼으면 쓰기, 다 썼으면 엮기, 공개했으면 내보내기.
  const stepOf = (b: MyBook) => {
    // 편지는 목차·장 흐름이 없다. 책 홈(편지 화면)으로 간다.
    if (b.genre === 'letter') return '/book/[id]';
    if (b.status === 'published' || b.status === 'done') return '/book/[id]/publish';
    const p = progress[b.id];
    if (!p || p.written < p.total) return '/book/[id]/toc';
    return '/book/[id]/cover';
  };

  return (
    <Screen>
      <Title sub="내가 만들고 있는 책">내 책장</Title>
      <ErrorText message={error} />
      {anonymous ? (
        <Card style={{ borderColor: colors.accent }}>
          <Text style={type.label}>지금은 익명 계정이에요</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            만든 책은 이 기기에 남습니다. 구글·카카오·페이스북 계정을 연결하면 기기를 바꿔도 이어서 쓸 수 있어요.
          </Text>
          {(['google', 'kakao', 'facebook'] as SocialProvider[]).map((provider) => (
            <Button
              key={provider}
              variant="secondary"
              label={`${socialProviderLabel[provider]} 계정 연결`}
              loading={linking === provider}
              disabled={linking !== null && linking !== provider}
              style={{ marginTop: space.md }}
              onPress={() => link(provider)}
            />
          ))}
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
        const p = progress[b.id];
        const unit = unitOf(b.genre);
        const progressText = p
          ? p.written >= p.total
            ? `${p.total}${unit} 다 씀`
            : `${p.total}${unit} 중 ${p.written}${unit} 씀`
          : null;
        const status = STATUS[b.status] ?? b.status;
        const meta = [genreName(b.genre), progressText, status === '쓰는 중' ? null : status].filter(Boolean).join(' · ');

        const openTitle = () => {
          setEditingId(b.id);
          setMenuId(null);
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
          setMenuId(null);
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
          <Card key={b.id} style={{ paddingVertical: space.md }}>
            {editing ? (
              <View>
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
                    minHeight: 44,
                    paddingVertical: 9,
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
                  <Pressable accessibilityRole="button" onPress={cancel} hitSlop={10} style={{ paddingHorizontal: space.md, paddingVertical: 6 }}>
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>취소</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityState={{ disabled: savingTitle }} onPress={save} hitSlop={10}>
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.accent }}>
                      {savingTitle ? '저장 중…' : '저장'}
                    </Text>
                  </Pressable>
                </View>
                <ErrorText message={titleError} />
              </View>
            ) : (
              <Pressable
                accessibilityRole="link"
                onPress={() => router.navigate({ pathname: stepOf(b), params: { id: b.id } } as Href)}
                onLongPress={() => setMenuId(menuId === b.id ? null : b.id)}
                style={{ flexDirection: 'row', alignItems: 'center' }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={type.heading} numberOfLines={2} ellipsizeMode="tail">
                    {b.title}
                  </Text>
                  <Text style={[type.small, { marginTop: 2 }]}>{meta}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="더 보기"
                  onPress={() => setMenuId(menuId === b.id ? null : b.id)}
                  hitSlop={10}
                  style={{ paddingLeft: space.md, paddingVertical: space.xs }}
                >
                  <Ionicons name="ellipsis-horizontal" size={18} color={colors.muted} />
                </Pressable>
              </Pressable>
            )}

            {menuId === b.id && !editing ? (
              <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.sm, paddingLeft: 2 }}>
                <Pressable accessibilityRole="button" onPress={openTitle} hitSlop={6}>
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink }}>제목 바꾸기</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={remove} hitSlop={6}>
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.danger }}>삭제</Text>
                </Pressable>
              </View>
            ) : null}
          </Card>
        );
      })}
      <Button label="📚 소스 묶어 한 권으로" onPress={() => router.push('/compile')} style={{ marginTop: space.md }} />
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
      {isAdmin ? <Button label="운영 화면" onPress={() => router.push('/admin')} style={{ marginTop: space.md }} /> : null}
      <Button
        variant="secondary"
        label="알림 설정 · 이어쓰기 알림 받기"
        onPress={() => router.push('/notifications')}
        style={{ marginTop: space.md }}
      />
      <Button
        variant="secondary"
        label="튜토리얼 다시 보기"
        onPress={() => router.push('/onboarding?replay=1')}
        style={{ marginTop: space.sm }}
      />
      <Button
        variant="secondary"
        label="의견 보내기 · 오류 신고"
        onPress={() => router.push('/feedback')}
        style={{ marginTop: space.sm }}
      />
      <Button variant="secondary" label="로그아웃" style={{ marginTop: space.xl }} onPress={() => supabase.auth.signOut()} />
      <Text
        onPress={() => router.push('/delete-account')}
        style={[type.small, { marginTop: space.lg, textAlign: 'center', textDecorationLine: 'underline' }]}
      >
        계정 삭제
      </Text>
    </Screen>
  );
}
