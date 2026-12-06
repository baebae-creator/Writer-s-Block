import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import ContinueSheet from '../../../components/ContinueSheet';
import { Button, ErrorText, Loading, Screen } from '../../../components/ui';
import { useAuth } from '../../../lib/auth';
import { blocksOf } from '../../../lib/manuscript';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

type Ch = { id: string; no: number; title: string; content: string };

// 읽기: 명조체, 넉넉한 줄 간격. 원고 표기(## 소제목, > 인용, *** 장면 전환)를 그대로 살린다.
// 내가 쓴 작품이면 읽던 자리에서 바로 제목·본문을 고칠 수 있다(별도 쓰기 화면으로 가지 않는다).
export default function Reader() {
  const { id, no } = useLocalSearchParams<{ id: string; no: string }>();
  const { session } = useAuth();
  const [ch, setCh] = useState<Ch | null>(null);
  const [book, setBook] = useState<{ title: string; author_id: string; subtitle: string | null; genre: string } | null>(null);
  const [nextNo, setNextNo] = useState<number | null>(null);
  const [writtenCount, setWrittenCount] = useState(0);
  const [order, setOrder] = useState<number[]>([]);
  const [showContinue, setShowContinue] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);

  // 직접 수정
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const n = Number(no);
      // 차례(books.toc)는 누구나 볼 수 있고, 본문은 권한(1장 무료·체험권·구독)이 있을 때만 DB가 내준다
      const [{ data, error: e }, { data: b }] = await Promise.all([
        supabase.from('chapters').select('id,no,title,content').eq('book_id', id).eq('no', n).maybeSingle(),
        supabase.from('books').select('toc,title,author_id,subtitle,genre').eq('id', id).single(),
      ]);
      const toc = ((b?.toc ?? []) as { no: number }[]).map((t) => t.no);
      const next = toc.find((x) => x > n) ?? null;
      if (b) {
        setBook({
          title: b.title as string,
          author_id: b.author_id as string,
          subtitle: (b.subtitle ?? null) as string | null,
          genre: (b.genre ?? 'essay') as string,
        });
        setWrittenCount(toc.length);
        setOrder(toc);
      }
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
  // 합본(여러 소스를 묶은 책)인지: 표지 디자인을 권하는 시점이 다릅니다.
  const compiled = !!book?.subtitle && book.subtitle.includes('합본');
  const body = { fontFamily: fonts.serifRegular, fontSize: 17, lineHeight: 31, color: colors.ink };
  // 문단·소제목·인용·장면 전환을 한 가지 규칙으로 나쉀다(합본·PDF·EPUB과 같은 규칙).
  const blocks = blocksOf(ch.content, book?.genre);
  const unit = book?.genre === 'lyrics' ? '파트' : book?.genre === 'poetry' ? '편' : '장';
  // 실제 번호(no)에 빈 번호가 있어도 '몇 번째'인지 1부터 센다.
  const shownNo = order.length && order.includes(ch.no) ? order.indexOf(ch.no) + 1 : ch.no;

  const startEdit = () => {
    setTitleDraft(ch.title);
    setContentDraft(ch.content);
    setEditError(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!ch || saving) return;
    const title = titleDraft.trim().slice(0, 80) || ch.title;
    const content = contentDraft.replace(/\r/g, '').trim();
    if (!content) {
      setEditError('본문이 비어 있습니다. 한 줄이라도 남겨 주세요.');
      return;
    }
    setSaving(true);
    setEditError(null);
    // RLS: 내 책의 장만 고칠 수 있다. 서버(0017 트리거)가 저자 문장 비율과 차례(제목)를 다시 계산한다.
    const { error: e } = await supabase.from('chapters').update({ title, content }).eq('id', ch.id);
    setSaving(false);
    if (e) {
      setEditError(e.message);
      return;
    }
    setCh({ ...ch, title, content });
    setEditing(false);
  };

  return (
    <Screen>
      {book?.title ? <Text style={[type.small, { marginTop: space.lg }]}>{book.title}</Text> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: book?.title ? space.xs : space.lg }}>
        <Text style={type.small}>
          {ch.title === '목차' ? '목차' : /^제\d+부\s*·/.test(ch.title) ? '' : `${shownNo}${unit}`}
        </Text>
        {mine && !editing ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowContinue(true)}
              hitSlop={6}
              style={({ pressed }) => ({
                paddingHorizontal: space.md,
                paddingVertical: 6,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: colors.accent,
                backgroundColor: colors.tint,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.accent }}>✍️ 이어 쓰기</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={startEdit}
              hitSlop={6}
              style={({ pressed }) => ({
                paddingHorizontal: space.md,
                paddingVertical: 6,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: colors.line,
                backgroundColor: colors.white,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink }}>✏️ 직접 수정하기</Text>
            </Pressable>
          </View>
        ) : null}
        {mine && editing ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable accessibilityRole="button" onPress={cancelEdit} hitSlop={8} style={{ paddingHorizontal: space.md, paddingVertical: 6 }}>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>취소</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              onPress={saveEdit}
              hitSlop={8}
              style={{
                paddingHorizontal: space.lg,
                paddingVertical: 6,
                borderRadius: radius.pill,
                backgroundColor: colors.ink,
                opacity: saving ? 0.5 : 1,
                marginLeft: space.xs,
              }}
            >
              <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.white }}>{saving ? '저장 중…' : '저장'}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {editing ? (
        <View style={{ marginBottom: space.lg }}>
          <TextInput
            value={titleDraft}
            onChangeText={setTitleDraft}
            placeholder="제목"
            placeholderTextColor={colors.muted}
            maxLength={80}
            style={[
              type.title,
              {
                marginTop: space.xs,
                marginBottom: space.md,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
                paddingVertical: space.sm,
              },
            ]}
          />
          <TextInput
            value={contentDraft}
            onChangeText={setContentDraft}
            placeholder="본문"
            placeholderTextColor={colors.muted}
            multiline
            textAlignVertical="top"
            style={[
              body,
              {
                minHeight: 320,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.line,
                backgroundColor: colors.white,
                padding: space.md,
              },
            ]}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xs }}>
            <Text style={[type.small]}>{contentDraft.trim().length}자</Text>
            <Text style={[type.small]}>고친 내용은 저장하면 바로 반영됩니다</Text>
          </View>
          <ErrorText message={editError} />
        </View>
      ) : (
        <>
          <Text style={[type.title, { marginBottom: space.xl }]}>{ch.title}</Text>
          {blocks.map((block, i) => {
            if (block.kind === 'pagebreak') return null;
            if (block.kind === 'break')
              return (
                <Text key={i} style={[type.small, { textAlign: 'center', marginVertical: space.lg }]}>
                  * * *
                </Text>
              );
            if (block.kind === 'h2' || block.kind === 'h3')
              return (
                <Text key={i} style={[type.heading, { marginTop: space.lg, marginBottom: space.sm }]}>
                  {block.text}
                </Text>
              );
            if (block.kind === 'quote')
              return (
                <View key={i} style={{ borderLeftWidth: 2, borderLeftColor: colors.accent, paddingLeft: space.md, marginBottom: space.lg }}>
                  <Text style={[body, { color: colors.muted }]}>{block.text}</Text>
                </View>
              );
            return (
              <Text key={i} style={[body, { marginBottom: space.lg }]}>
                {block.text}
              </Text>
            );
          })}
        </>
      )}

      {!editing ? (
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

          {/* 내가 만든 작품이면: 이 한 편은 '소스'다. 고치거나, 책으로 묶는 쪽을 앞세운다.
              표지는 매 편마다 만들 것이 아니라 한 권으로 묶은 뒤에 한 번만 잡으면 된다. */}
          {mine ? (
            <View style={{ marginTop: space.xl }}>
              <Text style={[type.heading, { marginBottom: space.sm }]}>이 작품으로 더 하기</Text>
              <Button label="✍️ 이 작품 이어 쓰기" onPress={() => setShowContinue(true)} />
              <Button
                variant="secondary"
                label="📚 책으로 묶으러 가기"
                onPress={() => router.push('/compile')}
                style={{ marginTop: space.sm }}
              />
              <Button
                variant="secondary"
                label="더 다듬기 · 질문으로 살 붙이기"
                onPress={() => router.replace({ pathname: '/book/[id]/interview', params: { id } })}
                style={{ marginTop: space.sm }}
              />
              <Button
                variant="secondary"
                label="PDF·EPUB 내보내기 · 투고"
                onPress={() => router.replace({ pathname: '/book/[id]/publish', params: { id } })}
                style={{ marginTop: space.sm }}
              />
              <View style={{ marginTop: space.lg }}>
                {compiled ? (
                  <Button
                    variant="secondary"
                    label="표지 디자인 · 이 책 한 권"
                    onPress={() => router.replace({ pathname: '/book/[id]/cover', params: { id } })}
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.replace({ pathname: '/book/[id]/cover', params: { id } })}
                    hitSlop={8}
                    style={{ paddingVertical: space.sm }}
                  >
                    <Text style={[type.small, { textDecorationLine: 'underline', textAlign: 'center' }]}>
                      표지 디자인 · 묶은 뒤에 한 번만 해도 됩니다
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
      {mine && book ? (
        <ContinueSheet
          visible={showContinue}
          bookId={id as string}
          bookTitle={book.title}
          genre={book.genre}
          existingCount={writtenCount}
          onClose={() => setShowContinue(false)}
          onDone={(no) => {
            setShowContinue(false);
            router.replace({ pathname: '/read/[id]/[no]', params: { id, no: String(no) } });
          }}
        />
      ) : null}
    </Screen>
  );
}
