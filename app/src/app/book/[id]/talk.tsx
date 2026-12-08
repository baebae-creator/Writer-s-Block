import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useKeyboardOpen } from '../../../lib/useKeyboardOpen';
import { ErrorText } from '../../../components/ui';
import { talkStep, writeNewBook, type TalkStep } from '../../../lib/ai';
import { autoCount } from '../../../lib/lengths';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

type Exchange = { id: string; question: string; answer: string };
type Book = { id: string; title: string; genre: string; one_liner: string };

// 관심법 인터뷰 — 질문 하나, 답장 하나. 톡 하듯 답하면 AI가 그 답의 감정·명사·행간을 읽어
// 다음 질문을 만들고, 다 모이면 그 재료로 작품을 엮는다.
export default function Talk() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const bookId = String(id);
  const [book, setBook] = useState<Book | null>(null);
  const [step, setStep] = useState<TalkStep | null>(null);
  const [history, setHistory] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    const [{ data: b }, { data: rows }] = await Promise.all([
      supabase.from('books').select('id,title,genre,one_liner').eq('id', bookId).single(),
      supabase
        .from('interview_answers')
        .select('question_id,question,answer')
        .eq('book_id', bookId)
        .like('question_id', 't-%')
        .order('created_at'),
    ]);
    if (b) setBook(b as Book);
    const list = ((rows ?? []) as { question_id: string; question: string; answer: string }[])
      .filter((r) => r.answer.trim())
      .map((r) => ({ id: r.question_id, question: r.question, answer: r.answer }));
    setHistory(list);
    try {
      const next = await talkStep(bookId);
      setStep(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [bookId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 120);
    return () => clearTimeout(t);
  }, [history.length, step?.question?.id, step?.done]);

  const send = async () => {
    const q = step?.question;
    const answer = draft.trim();
    if (!q || !answer || busy) return;
    setBusy(true);
    setError(null);
    const optimistic: Exchange = { id: q.id, question: q.text, answer };
    setHistory((h) => [...h, optimistic]);
    setDraft('');
    try {
      const next = await talkStep(bookId, { answer, questionId: q.id, question: q.text });
      setStep(next);
    } catch (e) {
      // 저장은 서버에서 이미 됐을 수 있으니 화면만 되돌린다.
      setHistory((h) => h.filter((x) => x !== optimistic));
      setDraft(answer);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const keepGoing = async () => {
    if (!book) return;
    setBusy(true);
    try {
      const next = await talkStep(bookId, { more: true });
      setStep(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // 대화 전체를 재료로 원고를 엮는다. 답을 이어 붙이지 않는다: 서버가 질문·답을 함께 읽고
  // 이 이야기의 중심과 흐름을 먼저 설계한 뒤, 장마다 장면 하나로 다시 짓는다(source: 'talk').
  // 장수는 모은 말의 양으로 정한다(3~5).
  const weave = async () => {
    if (!book || writing) return;
    const text = history.map((h) => `Q. ${h.question}\nA. ${h.answer}`).join('\n\n');
    const count = autoCount(book.genre, history.map((h) => h.answer).join('\n'));
    setWriting({ done: 0, total: count });
    setError(null);
    try {
      const result = await writeNewBook(bookId, text, book.genre, {
        count,
        source: 'talk',
        onProgress: (p) => setWriting({ done: p.written, total: count }),
      });
      if (!result.chapters.length) throw new Error(result.notice ?? '지금은 원고를 쓰지 못했어요.');
      router.replace({ pathname: '/book/[id]', params: { id: bookId } });
    } catch (e) {
      setError(e instanceof Error ? e.message : '원고를 엮지 못했어요.');
    } finally {
      setWriting(null);
    }
  };

  const isLetter = book?.genre === 'letter';
  const progress = step?.progress;

  // 키보드가 뜨면 내비게이션 바 여백을 빼서 입력창이 키보드에 딱 붙게 한다.
  const keyboardOpen = useKeyboardOpen();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={keyboardOpen ? ['top', 'left', 'right'] : ['top', 'left', 'right', 'bottom']}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: space.md,
          paddingVertical: space.sm,
          borderBottomWidth: 1,
          borderColor: colors.line,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="뒤로"
          onPress={() => (router.canGoBack() ? router.back() : router.replace({ pathname: '/book/[id]', params: { id: bookId } }))}
          style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontSize: 22, color: colors.ink }}>‹</Text>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.ink }}>관심법 인터뷰</Text>
          <Text numberOfLines={1} style={type.small}>
            {progress ? `${progress.answered}/${progress.target} · ` : ''}
            {isLetter ? '그 사람과 둘만 아는 것부터' : '말하다 보면 원고가 됩니다'}
          </Text>
        </View>
      </View>

      {progress ? (
        <View style={{ height: 3, backgroundColor: colors.line }}>
          <View
            style={{
              height: 3,
              width: `${Math.min(100, Math.round((progress.answered / Math.max(1, progress.target)) * 100))}%`,
              backgroundColor: colors.accent,
            }}
          />
        </View>
      ) : null}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={{ padding: space.lg, paddingBottom: space.xl }}
          keyboardShouldPersistTaps="handled"
        >
          {!history.length && !step ? (
            <View style={{ paddingVertical: space.xxl, alignItems: 'center' }}>
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : null}

          {!history.length && step?.question ? (
            <View style={{ marginBottom: space.lg }}>
              <Text style={[type.small, { textAlign: 'center' }]}>
                {isLetter ? '편지로 쓸 이야기를 하나씩 꺼내 볼게요.' : '한두 문장이면 충분해요. 톡 답장하듯 적어 주세요.'}
              </Text>
            </View>
          ) : null}

          {history.map((h, i) => (
            <View key={`${h.id}-${i}`} style={{ marginBottom: space.lg }}>
              <View
                style={{
                  alignSelf: 'flex-start',
                  maxWidth: '88%',
                  backgroundColor: colors.white,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: radius.lg,
                  borderBottomLeftRadius: 6,
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                }}
              >
                <Text style={[type.small, { color: colors.accent, marginBottom: 2 }]}>글로</Text>
                <Text style={{ fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink }}>{h.question}</Text>
              </View>
              <View
                style={{
                  alignSelf: 'flex-end',
                  maxWidth: '88%',
                  backgroundColor: colors.tint,
                  borderRadius: radius.lg,
                  borderBottomRightRadius: 6,
                  paddingHorizontal: space.md,
                  paddingVertical: space.sm,
                  marginTop: space.xs,
                }}
              >
                <Text style={{ fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink }}>{h.answer}</Text>
              </View>
            </View>
          ))}

          {step?.question && !step.done ? (
            <View
              style={{
                alignSelf: 'flex-start',
                maxWidth: '90%',
                backgroundColor: colors.white,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.lg,
                borderBottomLeftRadius: 6,
                paddingHorizontal: space.md,
                paddingVertical: space.sm,
              }}
            >
              <Text style={[type.small, { color: colors.accent, marginBottom: 2 }]}>글로 · {step.question.focus}</Text>
              <Text style={{ fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink }}>{step.question.text}</Text>
            </View>
          ) : null}

          {step?.done ? (
            <View style={{ marginTop: space.md }}>
              <View
                style={{
                  backgroundColor: colors.white,
                  borderRadius: radius.lg,
                  borderWidth: 1,
                  borderColor: colors.accent,
                  padding: space.lg,
                }}
              >
                <Text style={[type.label, { fontFamily: fonts.sansBold }]}>재료가 충분히 모였어요</Text>
                <Text style={[type.small, { marginTop: space.xs }]}>{step.closing}</Text>
                {isLetter ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/book/[id]/letter', params: { id: bookId, step: 'write' } })}
                    style={{
                      height: 50,
                      marginTop: space.md,
                      borderRadius: radius.pill,
                      backgroundColor: colors.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: colors.white }}>편지 완성하기</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={weave}
                    style={{
                      height: 50,
                      marginTop: space.md,
                      borderRadius: radius.pill,
                      backgroundColor: colors.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: colors.white }}>
                      {writing ? `${writing.done}/${writing.total}장 쓰는 중…` : '이 이야기로 원고 엮기'}
                    </Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" onPress={keepGoing} disabled={busy} style={{ paddingVertical: space.md }}>
                  <Text style={[type.small, { textAlign: 'center', textDecorationLine: 'underline' }]}>조금 더 이야기하기</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {step?.notice ? <Text style={[type.small, { marginTop: space.md }]}>{step.notice}</Text> : null}
          {writing ? (
            <View style={{ marginTop: space.lg, alignItems: 'center' }}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[type.small, { marginTop: space.xs }]}>
                {writing.done}/{writing.total}장 · 그동안 한 말로 쓰고 있어요
              </Text>
            </View>
          ) : null}
          <ErrorText message={error} />
        </ScrollView>

        {!step?.done ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              gap: space.sm,
              paddingHorizontal: space.md,
              paddingTop: space.sm,
              paddingBottom: space.lg,
              borderTopWidth: 1,
              borderColor: colors.line,
              backgroundColor: colors.paper,
            }}
          >
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="답장하듯 적어 주세요"
              placeholderTextColor={colors.muted}
              multiline
              maxLength={2000}
              style={{
                flex: 1,
                maxHeight: 140,
                minHeight: 46,
                backgroundColor: colors.white,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.lg,
                paddingHorizontal: space.md,
                paddingTop: 12,
                paddingBottom: 12,
                fontFamily: fonts.sans,
                fontSize: 15,
                lineHeight: 21,
                color: colors.ink,
              }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="답장 보내기"
              disabled={!draft.trim() || busy || !step?.question}
              onPress={send}
              style={{
                width: 46,
                height: 46,
                borderRadius: 23,
                backgroundColor: draft.trim() && step?.question ? colors.accent : colors.line,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {busy ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: colors.white }}>↑</Text>
              )}
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
