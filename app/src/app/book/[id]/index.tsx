import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BookStepBar } from '../../../components/BookStepBar';
import ContinueSheet from '../../../components/ContinueSheet';
import { ParagraphSheet, type SheetTarget } from '../../../components/ParagraphSheet';
import { TocSheet } from '../../../components/TocSheet';
import { ErrorText, Loading, Screen } from '../../../components/ui';
import { genreName } from '../../../lib/genres';
import { unitOf } from '../../../lib/lengths';
import {
  charCount,
  deleteChapter,
  insertChapterAfter,
  joinParagraphs,
  saveChapter,
  splitChapterAt,
  splitParagraphs,
  swapChapters,
  type MsChapter,
} from '../../../lib/msEdit';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

type Book = { id: string; title: string; genre: string; one_liner: string; status: string };

// 원고 — 책 한 권이 처음부터 끝까지 한 흐름으로 보인다. 장 제목은 본문 사이의 소제목이다.
// 읽다가 문단을 누르면 그 자리에서 고치고(AI 다듬기·늘리기·다시 쓰기), 목차는 저절로 생긴다.
export default function Manuscript() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [chapters, setChapters] = useState<MsChapter[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<SheetTarget | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const [continueOpen, setContinueOpen] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offsets = useRef<Record<number, number>>({});

  const load = useCallback(async () => {
    const [{ data: b, error: e }, { data: cs, error: ce }] = await Promise.all([
      supabase.from('books').select('id,title,genre,one_liner,status').eq('id', id).single(),
      supabase.from('chapters').select('id,no,title,content,author_retention').eq('book_id', id).order('no'),
    ]);
    if (e || !b) return setError(e?.message ?? '책을 찾을 수 없습니다.');
    if (ce) return setError(ce.message);
    setBook(b as Book);
    setChapters((cs ?? []) as MsChapter[]);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!book) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const unit = unitOf(book.genre);
  const total = chapters.reduce((n, c) => n + charCount(c.content), 0);
  const mine = total ? chapters.reduce((n, c) => n + charCount(c.content) * Number(c.author_retention), 0) / total : 1;
  const written = chapters.some((c) => c.content.trim());
  const chapterOf = (chapterId: string) => chapters.find((c) => c.id === chapterId)!;
  const tail = (c: MsChapter, upTo: number) => splitParagraphs(c.content).slice(Math.max(0, upTo - 2), upTo).join('\n\n');

  const openPara = (c: MsChapter, index: number) => {
    const paras = splitParagraphs(c.content);
    setTarget({ kind: 'para', chapterId: c.id, chapterNo: c.no, index, text: paras[index], context: tail(c, index) });
  };
  const openNew = (c: MsChapter) => {
    const n = splitParagraphs(c.content).length;
    setTarget({ kind: 'new', chapterId: c.id, chapterNo: c.no, index: n, text: '', context: tail(c, n) });
  };

  // 시트에서 저장: 문단을 바꾸거나(빈 글이면 지우고), 새 문단을 끝에 붙인다.
  const saveTarget = async (text: string) => {
    if (!target) return;
    const c = chapterOf(target.chapterId);
    if (target.kind === 'title') {
      await saveChapter(c.id, { title: text.trim() || `${c.no}${unit}` });
    } else {
      const paras = splitParagraphs(c.content);
      const pieces = splitParagraphs(text);
      if (target.kind === 'para') paras.splice(target.index, 1, ...pieces);
      else paras.push(...pieces);
      await saveChapter(c.id, { content: joinParagraphs(paras) });
    }
    setTarget(null);
    await load();
  };

  const deleteTarget = async () => {
    if (!target || target.kind !== 'para') return;
    const c = chapterOf(target.chapterId);
    const paras = splitParagraphs(c.content);
    paras.splice(target.index, 1);
    await saveChapter(c.id, { content: joinParagraphs(paras) });
    setTarget(null);
    await load();
  };

  const splitAtTarget = async () => {
    if (!target || target.kind !== 'para') return;
    const c = chapterOf(target.chapterId);
    await splitChapterAt(book.id, chapters, c, target.index, `${c.no + 1}${unit}`);
    setTarget(null);
    await load();
  };

  const addChapter = async () => {
    const last = chapters[chapters.length - 1];
    const no = last ? last.no : 0;
    await insertChapterAfter(book.id, chapters, no, `${no + 1}${unit}`);
    setTocOpen(false);
    await load();
  };

  const removeChapter = (c: MsChapter) => {
    Alert.alert(`「${c.title}」을 지울까요?`, c.content.trim() ? '이 장의 글도 함께 지워져요. 되돌릴 수 없어요.' : '빈 장을 지워요.', [
      { text: '취소', style: 'cancel' },
      {
        text: '지우기',
        style: 'destructive',
        onPress: async () => {
          await deleteChapter(chapters, c);
          await load();
        },
      },
    ]);
  };

  const jump = (no: number) => {
    setTocOpen(false);
    const y = offsets.current[no];
    if (y !== undefined) setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: true }), 150);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top', 'left', 'right']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingVertical: space.xs, borderBottomWidth: 1, borderColor: colors.line }}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 22, color: colors.ink }}>‹</Text>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontFamily: fonts.serif, fontSize: 17, color: colors.ink }}>{book.title}</Text>
          <Text numberOfLines={1} style={type.small}>
            {genreName(book.genre)} · {total.toLocaleString()}자 · 내가 쓴 문장 {Math.round(mine * 100)}%
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="목차" onPress={() => setTocOpen(true)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 20, color: colors.ink }}>☰</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!written}
          onPress={() => router.push({ pathname: '/book/[id]/cover', params: { id: book.id } })}
          style={{ height: 36, paddingHorizontal: space.md, borderRadius: 18, backgroundColor: written ? colors.ink : colors.line, justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.white }}>완성</Text>
        </Pressable>
      </View>

      <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
        <BookStepBar bookId={book.id} active="write" />

        {!chapters.length ? (
          <View style={{ paddingVertical: space.xxl }}>
            <Text style={type.body}>아직 원고가 없어요. 첫 {unit}을 만들어 시작해요.</Text>
            <Pressable accessibilityRole="button" onPress={addChapter} style={{ marginTop: space.md, height: 48, borderRadius: radius.md, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: colors.white }}>첫 {unit} 시작하기</Text>
            </Pressable>
          </View>
        ) : null}

        {chapters.map((c, ci) => {
          const paras = splitParagraphs(c.content);
          return (
            <View key={c.id} onLayout={(e) => (offsets.current[c.no] = e.nativeEvent.layout.y)} style={{ marginTop: ci === 0 ? space.md : space.xxl }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ flex: 1, fontFamily: fonts.sansBold, fontSize: 12, letterSpacing: 1, color: colors.accent }}>
                  {ci + 1}{unit}
                </Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`${c.title} 지우기`} onPress={() => removeChapter(c)} style={{ height: 32, justifyContent: 'center', paddingHorizontal: space.xs }}>
                  <Text style={[type.small, { fontSize: 12 }]}>지우기</Text>
                </Pressable>
              </View>
              <Pressable accessibilityRole="button" accessibilityHint="눌러서 장 제목 고치기" onPress={() => setTarget({ kind: 'title', chapterId: c.id, chapterNo: ci + 1, text: c.title })}>
                <Text style={{ fontFamily: fonts.serif, fontSize: 22, lineHeight: 31, color: colors.ink, marginTop: 2, marginBottom: space.md }}>{c.title}</Text>
              </Pressable>

              {paras.map((p, pi) => (
                <Pressable key={pi} accessibilityRole="button" accessibilityHint="눌러서 이 문단 고치기" onPress={() => openPara(c, pi)} style={({ pressed }) => ({ marginHorizontal: -space.sm, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: pressed ? colors.tint : 'transparent', marginBottom: space.md })}>
                  <Text style={{ fontFamily: fonts.serifRegular, fontSize: 16, lineHeight: 30, color: colors.ink }}>
                    {book.genre === 'poetry' || book.genre === 'lyrics' ? p : `  ${p}`}
                  </Text>
                </Pressable>
              ))}

              <Pressable accessibilityRole="button" onPress={() => openNew(c)} style={{ paddingVertical: space.sm }}>
                <Text style={{ fontFamily: fonts.serifRegular, fontSize: 15, color: colors.muted }}>
                  {paras.length ? '+ 이어서 쓰기…' : '여기에 써 보세요…'}
                </Text>
              </Pressable>
            </View>
          );
        })}

        {chapters.length ? (
          <Pressable accessibilityRole="button" onPress={addChapter} style={{ marginTop: space.xl, height: 48, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={[type.small, { color: colors.ink }]}>+ 새 {unit} 추가 · 긴 장은 목차에서 나누기 제안</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xl, backgroundColor: colors.paper, borderTopWidth: 1, borderColor: colors.line }}>
        <Pressable accessibilityRole="button" disabled={!written} onPress={() => setContinueOpen(true)} style={{ flex: 1, height: 50, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', opacity: written ? 1 : 0.4 }}>
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.ink }}>AI로 {unit} 더 쓰기</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/book/[id]/interview', params: { id: book.id } })} style={{ flex: 1, height: 50, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.ink }}>질문 받기</Text>
        </Pressable>
      </View>

      <ParagraphSheet
        key={target ? `${target.kind}-${target.chapterId}-${target.kind === 'title' ? 't' : target.index}` : 'none'}
        bookId={book.id}
        target={target}
        onClose={() => setTarget(null)}
        onSave={saveTarget}
        onDelete={deleteTarget}
        onSplitHere={splitAtTarget}
      />
      <TocSheet
        visible={tocOpen}
        chapters={chapters}
        unit={unit}
        onClose={() => setTocOpen(false)}
        onJump={jump}
        onMove={async (c, dir) => {
          const i = chapters.findIndex((x) => x.id === c.id);
          const other = chapters[i + dir];
          if (other) await swapChapters(c, other);
          await load();
        }}
        onSplit={async (c, at) => {
          await splitChapterAt(book.id, chapters, c, at, `${c.title} (2)`);
          await load();
        }}
        onAdd={addChapter}
      />
      {continueOpen ? (
        <ContinueSheet
          visible
          bookId={book.id}
          bookTitle={book.title}
          genre={book.genre}
          existingCount={chapters.length}
          onClose={() => setContinueOpen(false)}
          onDone={() => {
            setContinueOpen(false);
            load();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}
