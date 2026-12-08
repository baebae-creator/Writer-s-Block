import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import RevisionSheet, { QUICK_REVISIONS } from '../../../components/RevisionSheet';
import { ErrorText } from '../../../components/ui';
import { writeLetter, type LetterResult } from '../../../lib/ai';
import {
  LETTER_FIELDS,
  PURPOSES,
  RELATIONS,
  whoOf,
  type LetterProfile,
  type LetterTone,
} from '../../../lib/letter';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

type Book = { id: string; title: string; genre: string; subtitle: string; letter_profile: LetterProfile | null };

type Step = 'who' | 'data' | 'write';

const STEPS: { key: Step; label: string }[] = [
  { key: 'who', label: '받는 사람' },
  { key: 'data', label: '기억' },
  { key: 'write', label: '편지' },
];

// 편지 전용 흐름 — 목차도 장도 없다. 받는 사람을 정하고, 둘만 아는 것과 못 했던 말을 모아,
// 한 통의 편지로 완성한다. 상투적인 AI 문구는 서버가 금지 목록으로 걸러 낸다.
export default function Letter() {
  // 키보드가 뜨면 내비게이션 바 여백을 빼서 입력창이 키보드에 딱 붙게 한다.
  const keyboardOpen = useKeyboardOpen();
  const { id, step: initialStep } = useLocalSearchParams<{ id: string; step?: string }>();
  const bookId = String(id);
  const [book, setBook] = useState<Book | null>(null);
  const [profile, setProfile] = useState<LetterProfile>({ relation: 'lover', tone: 'banmal', length: 'normal' });
  const [step, setStep] = useState<Step>(
    initialStep === 'write' || initialStep === 'data' ? (initialStep as Step) : 'who',
  );
  const [content, setContent] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'write' | null>(null);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionSeed, setRevisionSeed] = useState<string | undefined>(undefined);
  const [revisionNote, setRevisionNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: b }, { data: ch }] = await Promise.all([
      supabase.from('books').select('id,title,genre,subtitle,letter_profile').eq('id', bookId).single(),
      supabase.from('chapters').select('content').eq('book_id', bookId).eq('no', 1).maybeSingle(),
    ]);
    if (b) {
      const bk = b as Book;
      setBook(bk);
      if (bk.letter_profile) {
        setProfile({ relation: 'lover', tone: 'banmal', length: 'normal', ...bk.letter_profile });
      }
    }
    if (ch?.content) {
      setContent(ch.content);
      if (!initialStep) setStep('write');
    }
  }, [bookId, initialStep]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const patch = (next: Partial<LetterProfile>) => setProfile((p) => ({ ...p, ...next }));

  const persist = async (next: LetterProfile = profile) => {
    const { error: e } = await supabase.from('books').update({ letter_profile: next }).eq('id', bookId);
    if (e) throw new Error(e.message);
  };

  const goData = async () => {
    if (!profile.recipient?.trim() && !profile.nickname?.trim()) {
      setError('뭐라고 부르는지 적어 주세요. 예: 지우, 엄마');
      return;
    }
    setBusy('save');
    setError(null);
    try {
      const label = RELATIONS.find((r) => r.key === profile.relation)?.label;
      const next = { ...profile, recipient: profile.recipient?.trim(), relationLabel: label };
      setProfile(next);
      await persist(next);
      setStep('data');
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  const goQuestions = async () => {
    setBusy('save');
    setError(null);
    try {
      await persist(profile);
      router.push({ pathname: '/book/[id]/talk', params: { id: bookId } });
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  const compose = async (overwrite = false) => {
    if (busy) return;
    if (overwrite) {
      const ok = await new Promise<boolean>((resolve) =>
        Alert.alert('편지를 다시 쓸까요?', '지금 편지 내용이 새로 쓴 편지로 바뀝니다. 되돌릴 수 없어요.', [
          { text: '취소', style: 'cancel', onPress: () => resolve(false) },
          { text: '다시 쓰기', style: 'destructive', onPress: () => resolve(true) },
        ]),
      );
      if (!ok) return;
    }
    setBusy('write');
    setError(null);
    setNotice(null);
    try {
      await persist(profile);
      const res: LetterResult = await writeLetter(bookId);
      setContent(res.content);
      setNotice(res.notice ?? null);
      setStep('write');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '편지를 쓰지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  const saveEdit = async () => {
    if (!content.trim()) return;
    setBusy('save');
    setError(null);
    try {
      const { error: e } = await supabase
        .from('chapters')
        .update({ content, source: 'ai_assisted' })
        .eq('book_id', bookId)
        .eq('no', 1);
      if (e) throw e;
      setNotice('편지를 저장했어요.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  if (!book) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.accent} />
        </View>
      </SafeAreaView>
    );
  }

  const who = whoOf(profile);
  const chars = content.replace(/\s/g, '').length;
  const stepIndex = STEPS.findIndex((s) => s.key === step);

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
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.ink }}>편지 쓰기</Text>
          <Text style={type.small}>{who}에게 · {profile.tone === 'jondae' ? '존댓말' : '반말'}</Text>
        </View>
        {step === 'write' && content ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/book/[id]/cover', params: { id: bookId } })}
            style={{ height: 34, paddingHorizontal: space.md, borderRadius: 17, backgroundColor: colors.ink, justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.white }}>표지</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap: space.xs, paddingHorizontal: space.lg, paddingTop: space.md }}>
        {STEPS.map((s, i) => (
          <Pressable
            key={s.key}
            accessibilityRole="button"
            accessibilityState={{ selected: i === stepIndex }}
            onPress={() => {
              if (i <= stepIndex || content) setStep(s.key);
            }}
            style={{
              flex: 1,
              height: 30,
              borderRadius: radius.pill,
              backgroundColor: i === stepIndex ? colors.ink : i < stepIndex ? colors.tint : colors.white,
              borderWidth: 1,
              borderColor: i === stepIndex ? colors.ink : colors.line,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              style={{
                fontFamily: fonts.sansMedium,
                fontSize: 12,
                color: i === stepIndex ? colors.white : i < stepIndex ? colors.accent : colors.muted,
              }}
            >
              {i + 1}. {s.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">
          {step === 'who' ? (
            <View>
              <Text style={type.title}>누구에게 쓰나요?</Text>
              <Text style={[type.small, { marginTop: space.xs, marginBottom: space.lg }]}>
                받는 사람과 말투만 정하면, 나머지는 질문이 이끌어요.
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm }}>
                {RELATIONS.map((r) => {
                  const on = profile.relation === r.key;
                  return (
                    <Pressable
                      key={r.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => patch({ relation: r.key })}
                      style={{
                        width: '48%',
                        marginRight: '2%',
                        marginBottom: space.sm,
                        paddingVertical: space.md,
                        paddingHorizontal: space.sm,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: on ? colors.accent : colors.line,
                        backgroundColor: on ? colors.tint : colors.white,
                      }}
                    >
                      <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: on ? colors.accent : colors.ink }}>{r.label}</Text>
                      <Text style={[type.small, { fontSize: 11, marginTop: 2 }]}>{r.hint}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Field
                label="뭐라고 부르나요?"
                value={profile.recipient ?? ''}
                onChangeText={(v) => patch({ recipient: v })}
                placeholder={RELATIONS.find((r) => r.key === profile.relation)?.placeholder ?? '예: 지우'}
                maxLength={20}
              />
              <Field
                label="둘만 쓰는 애칭 (없어도 됩니다)"
                value={profile.nickname ?? ''}
                onChangeText={(v) => patch({ nickname: v })}
                placeholder="예: 곰돌이, 우리 딸"
                maxLength={20}
              />

              <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.sm, marginBottom: space.sm }]}>말투</Text>
              <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
                {(
                  [
                    { key: 'banmal' as LetterTone, label: '반말', sub: '너에게' },
                    { key: 'jondae' as LetterTone, label: '존댓말', sub: '당신에게' },
                  ]
                ).map((t) => {
                  const on = profile.tone === t.key;
                  return (
                    <Pressable
                      key={t.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => patch({ tone: t.key })}
                      style={{
                        flex: 1,
                        height: 48,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: on ? colors.ink : colors.line,
                        backgroundColor: on ? colors.ink : colors.white,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: on ? colors.white : colors.ink }}>
                        {t.label} <Text style={{ fontSize: 11, fontFamily: fonts.sans }}>({t.sub})</Text>
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[type.label, { fontFamily: fonts.sansBold, marginBottom: space.sm }]}>무엇을 전하나요?</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.md }}>
                {PURPOSES.map((p) => {
                  const on = profile.purpose === p;
                  return (
                    <Pressable
                      key={p}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => patch({ purpose: on ? undefined : p })}
                      style={{
                        paddingHorizontal: space.md,
                        paddingVertical: 7,
                        borderRadius: radius.pill,
                        borderWidth: 1,
                        borderColor: on ? colors.accent : colors.line,
                        backgroundColor: on ? colors.accent : colors.white,
                        marginRight: space.sm,
                        marginBottom: space.sm,
                      }}
                    >
                      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.white : colors.ink }}>{p}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
                {(
                  [
                    { key: 'short' as const, label: '짧게', sub: '350~500자' },
                    { key: 'normal' as const, label: '보통', sub: '650~900자' },
                  ]
                ).map((l) => {
                  const on = (profile.length ?? 'normal') === l.key;
                  return (
                    <Pressable
                      key={l.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => patch({ length: l.key })}
                      style={{
                        flex: 1,
                        paddingVertical: space.sm,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: on ? colors.accent : colors.line,
                        backgroundColor: on ? colors.tint : colors.white,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: on ? colors.accent : colors.ink }}>{l.label}</Text>
                      <Text style={[type.small, { fontSize: 11 }]}>{l.sub}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <ErrorText message={error} />
              <Button label="다음 · 기억 꺼내기" onPress={goData} loading={busy === 'save'} />
            </View>
          ) : null}

          {step === 'data' ? (
            <View>
              <Text style={type.title}>{who}와의 기억</Text>
              <Text style={[type.small, { marginTop: space.xs, marginBottom: space.lg }]}>
                하나만 적어도 좋아요. 적은 것만 편지에 씁니다. 없는 일은 지어내지 않아요.
              </Text>
              {LETTER_FIELDS.map((f) => (
                <Field
                  key={f.key}
                  label={f.label}
                  value={String(profile[f.key] ?? '')}
                  onChangeText={(v) => patch({ [f.key]: v } as Partial<LetterProfile>)}
                  placeholder={f.placeholder}
                  multiline
                  maxLength={600}
                />
              ))}
              <Field
                label="편지 제목 (선택)"
                value={profile.customTitle ?? ''}
                onChangeText={(v) => patch({ customTitle: v })}
                placeholder={`비우면 “${who}에게 보내는 편지”`}
                maxLength={60}
              />

              <ErrorText message={error} />
              <Button
                variant="secondary"
                label="질문에 답하며 더 꺼내기 (추천)"
                onPress={goQuestions}
                loading={busy === 'save'}
                style={{ marginBottom: space.sm }}
              />
              <Button label={busy === 'write' ? '편지를 쓰고 있어요…' : '이 기억으로 편지 쓰기'} onPress={() => compose()} loading={busy === 'write'} />
            </View>
          ) : null}

          {step === 'write' ? (
            <View>
              {content ? (
                <>
                  <View
                    style={{
                      backgroundColor: colors.tint,
                      borderRadius: radius.lg,
                      padding: space.md,
                      marginBottom: space.md,
                    }}
                  >
                    <Text style={[type.label, { fontFamily: fonts.sansBold }]}>방금 쓴 편지, 어떻게 다듬을까요?</Text>
                    <Text style={[type.small, { marginTop: 2, marginBottom: space.sm }]}>
                      고른 부분만 고쳐요. 나머지 문장은 그대로 두고, 결과를 보고 반영합니다.
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                      {QUICK_REVISIONS.map((label) => (
                        <Pressable
                          key={label}
                          accessibilityRole="button"
                          onPress={() => {
                            setRevisionSeed(label);
                            setRevisionOpen(true);
                          }}
                          style={{
                            paddingHorizontal: space.md,
                            paddingVertical: 6,
                            borderRadius: radius.pill,
                            borderWidth: 1,
                            borderColor: colors.line,
                            backgroundColor: colors.white,
                            marginRight: space.sm,
                            marginBottom: space.sm,
                          }}
                        >
                          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, color: colors.ink }}>{label}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: colors.white,
                        borderWidth: 1,
                        borderColor: colors.line,
                        borderRadius: radius.md,
                        paddingLeft: space.md,
                      }}
                    >
                      <TextInput
                        value={revisionNote}
                        onChangeText={setRevisionNote}
                        placeholder="예: 셋째 문단이 뻔해 / 더 다정하게"
                        placeholderTextColor={colors.muted}
                        maxLength={200}
                        style={{ flex: 1, minHeight: 42, fontFamily: fonts.sans, fontSize: 13, color: colors.ink, paddingVertical: 8 }}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={!revisionNote.trim()}
                        onPress={() => {
                          setRevisionSeed(revisionNote.trim());
                          setRevisionOpen(true);
                        }}
                        style={{ paddingHorizontal: space.md }}
                      >
                        <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: revisionNote.trim() ? colors.accent : colors.line }}>다듬기</Text>
                      </Pressable>
                    </View>
                  </View>

                  <Text style={[type.small, { marginBottom: space.sm }]}>
                    {chars.toLocaleString()}자 · 마음에 안 드는 문장은 직접 고쳐 주세요
                  </Text>
                  <View
                    style={{
                      backgroundColor: colors.white,
                      borderWidth: 1,
                      borderColor: colors.line,
                      borderRadius: radius.lg,
                      paddingHorizontal: space.md,
                      paddingVertical: space.sm,
                    }}
                  >
                    <TextInput
                      value={content}
                      onChangeText={(v) => {
                        setContent(v);
                        setNotice(null);
                      }}
                      multiline
                      textAlignVertical="top"
                      style={{
                        minHeight: 420,
                        fontFamily: fonts.serifRegular,
                        fontSize: 16,
                        lineHeight: 30,
                        color: colors.ink,
                        paddingVertical: space.sm,
                      }}
                    />
                  </View>
                  {notice ? <Text style={[type.small, { marginTop: space.sm }]}>{notice}</Text> : null}
                  <ErrorText message={error} />
                  <Button label="편지 저장" onPress={saveEdit} loading={busy === 'save'} style={{ marginTop: space.sm }} />
                  <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.lg, paddingVertical: space.md }}>
                    <Pressable accessibilityRole="button" onPress={() => compose(true)} hitSlop={8}>
                      <Text style={[type.small, { textDecorationLine: 'underline' }]}>처음부터 다시 쓰기</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push({ pathname: '/read/[id]/[no]', params: { id: bookId, no: '1' } })}
                      hitSlop={8}
                    >
                      <Text style={[type.small, { textDecorationLine: 'underline' }]}>편지 읽기</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <View>
                  <Text style={type.title}>{who}에게</Text>
                  <Text style={[type.small, { marginTop: space.xs, marginBottom: space.lg }]}>
                    지금까지 적은 기억과 답으로 한 통을 씁니다. 다 쓴 뒤에 직접 고칠 수 있어요.
                  </Text>
                  {profile.places || profile.habits || profile.gratitude || profile.apology || profile.unsaid ? (
                    <View style={{ backgroundColor: colors.tint, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
                      <Text style={[type.small, { color: colors.accent }]}>편지에 들어갈 재료</Text>
                      {[
                        profile.places && `· ${profile.places}`,
                        profile.habits && `· ${profile.habits}`,
                        profile.gratitude && `· ${profile.gratitude}`,
                        profile.apology && `· ${profile.apology}`,
                        profile.unsaid && `· ${profile.unsaid}`,
                      ]
                        .filter(Boolean)
                        .map((line, i) => (
                          <Text key={i} style={[type.small, { marginTop: 2 }]} numberOfLines={2}>
                            {line}
                          </Text>
                        ))}
                    </View>
                  ) : (
                    <Text style={[type.small, { marginBottom: space.md }]}>
                      기억을 적지 않았어요. 질문에 답하면 편지가 훨씬 구체적으로 써집니다.
                    </Text>
                  )}
                  <ErrorText message={error} />
                  <Button label={busy === 'write' ? '쓰고 있어요…' : '편지 완성하기'} onPress={() => compose()} loading={busy === 'write'} />
                  <Button
                    variant="secondary"
                    label="질문에 답하며 더 꺼내기"
                    onPress={goQuestions}
                    style={{ marginTop: space.sm }}
                  />
                </View>
              )}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {content ? (
        <RevisionSheet
          key={`rev-letter-${revisionSeed ?? 'free'}`}
          visible={revisionOpen}
          bookId={bookId}
          chapterNo={1}
          initialInstruction={revisionSeed}
          onClose={() => {
            setRevisionOpen(false);
            setRevisionSeed(undefined);
            setRevisionNote('');
            load();
          }}
          onSaved={(next) => {
            setContent(next);
            setRevisionSeed(undefined);
            setRevisionNote('');
            setNotice('다듬은 편지를 반영했어요.');
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
  maxLength,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  maxLength?: number;
}) {
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { fontFamily: fonts.sansBold, marginBottom: space.xs }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        multiline={multiline}
        maxLength={maxLength}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={{
          minHeight: multiline ? 76 : 48,
          backgroundColor: colors.white,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: radius.md,
          paddingHorizontal: space.md,
          paddingVertical: multiline ? 12 : 10,
          fontFamily: fonts.sans,
          fontSize: 15,
          lineHeight: 22,
          color: colors.ink,
        }}
      />
    </View>
  );
}

function Button({
  label,
  onPress,
  loading,
  variant = 'primary',
  style,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  variant?: 'primary' | 'secondary';
  style?: object;
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!loading }}
      onPress={onPress}
      disabled={loading}
      style={({ pressed }) => ({
        minHeight: 50,
        borderRadius: radius.pill,
        backgroundColor: primary ? colors.accent : colors.white,
        borderWidth: primary ? 0 : 1,
        borderColor: colors.line,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: loading ? 0.6 : pressed ? 0.85 : 1,
        ...(style ?? {}),
      })}
    >
      {loading ? (
        <ActivityIndicator color={primary ? colors.white : colors.ink} />
      ) : (
        <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: primary ? colors.white : colors.ink }}>{label}</Text>
      )}
    </Pressable>
  );
}
