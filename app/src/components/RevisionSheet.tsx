import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { reviseText } from '../lib/ai';
import { supabase } from '../lib/supabase';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 방금 쓴 부분 다듬기 — 전체를 다시 쓰지 않고, 고른 지시가 닿은 부분만 고친다.
// 결과를 먼저 보여 주고, [이걸로 반영]을 눌러야 저장한다.
export const QUICK_REVISIONS = [
  '더 담백하게',
  '감정 더 깊게',
  '이 장면 더 자세히',
  '말투 바꾸기',
  '짧고 단단하게',
  '결말에 여운',
];

const chipInstruction = (label: string) => {
  switch (label) {
    case '더 담백하게':
      return '과한 수식과 감정 표현을 덜어 내고 더 담백하게. 사실과 장면은 그대로.';
    case '감정 더 깊게':
      return '인물이 그 순간 실제로 느낀 것을 행동과 속마음으로 조금 더 드러나게. 감정 이름을 붙이지 말고.';
    case '이 장면 더 자세히':
      return '지금 장면을 조금 더 자세히: 보이는 것, 들리는 것, 손에 닿는 것 하나씩. 새 사건은 만들지 않는다.';
    case '말투 바꾸기':
      return '말투를 조금 더 말하듯 편하게(같은 시점·시제). 문장 길이를 섞고 딱딱한 설명을 풀어 준다.';
    case '짧고 단단하게':
      return '같은 내용을 더 짧고 단단하게. 군더더기와 반복을 덜어 낸다.';
    case '결말에 여운':
      return '마지막 문단만 고쳐, 교훈 대신 장면이나 대답 없는 한 문장으로 여운을 남긴다.';
    default:
      return label;
  }
};

export default function RevisionSheet({
  visible,
  bookId,
  chapterNo,
  content,
  initialInstruction,
  onClose,
  onSaved,
}: {
  visible: boolean;
  bookId: string;
  chapterNo: number;
  content?: string;
  initialInstruction?: string;
  onClose: () => void;
  onSaved?: (content: string) => void;
}) {
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [original, setOriginal] = useState('');
  const [instruction, setInstruction] = useState('');
  const [revised, setRevised] = useState<string | null>(null);
  const [busy, setBusy] = useState<'load' | 'revise' | 'save' | null>('load');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // effect가 오래된 값을 붙잡지 않게, 지금 값을 ref로도 들고 있는다.
  const latest = useRef({ chapterId: null as string | null, original: '', instruction: '', busy: null as string | null });
  useEffect(() => {
    latest.current = { chapterId, original, instruction, busy };
  }, [chapterId, original, instruction, busy]);

  const run = useCallback(
    async (label?: string) => {
      const now = latest.current;
      const asked = (label ? chipInstruction(label) : now.instruction).trim();
      if (!asked || !now.original || now.busy) return;
      setBusy('revise');
      setError(null);
      setNotice(null);
      try {
        const res = await reviseText(bookId, now.chapterId ?? undefined, now.original, asked);
        setRevised(res.output);
        if (res.notice) setNotice(res.notice);
      } catch (e) {
        setError(e instanceof Error ? e.message : '다듬지 못했어요.');
      } finally {
        setBusy(null);
      }
    },
    [bookId],
  );

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    (async () => {
      setBusy('load');
      setError(null);
      setNotice(null);
      setRevised(null);
      const seed = initialInstruction ? chipInstruction(initialInstruction) : '';
      setInstruction(seed);
      const { data, error: e } = await supabase
        .from('chapters')
        .select('id,content')
        .eq('book_id', bookId)
        .eq('no', chapterNo)
        .maybeSingle();
      if (!alive) return;
      if (e) {
        setError(e.message);
        setBusy(null);
        return;
      }
      const id = (data?.id as string) ?? null;
      const body = ((data?.content as string) ?? content ?? '').trim();
      setChapterId(id);
      setOriginal(body);
      setBusy(null);
      if (initialInstruction && body) {
        latest.current = { chapterId: id, original: body, instruction: seed, busy: null };
        void run(initialInstruction);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, bookId, chapterNo]);

  const accept = async () => {
    if (!revised || !chapterId || busy) return;
    setBusy('save');
    setError(null);
    try {
      const { error: e } = await supabase
        .from('chapters')
        .update({ content: revised, source: 'ai_polish' })
        .eq('id', chapterId);
      if (e) throw e;
      onSaved?.(revised);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy ? () => {} : onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="닫기"
          onPress={busy ? undefined : onClose}
          style={{ flex: 1, backgroundColor: 'rgba(26,24,22,0.42)' }}
        />
        <View
          style={{
            backgroundColor: colors.paper,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            paddingHorizontal: space.lg,
            paddingTop: space.lg,
            paddingBottom: space.xl,
            maxHeight: '90%',
          }}
        >
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={type.brand}>GLOW · 방금 쓴 부분</Text>
              <Pressable accessibilityRole="button" onPress={busy ? undefined : onClose} hitSlop={10}>
                <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.muted }}>닫기</Text>
              </Pressable>
            </View>
            <Text style={[type.title, { fontSize: 22, lineHeight: 30, marginTop: space.xs }]}>어떻게 다듬을까요?</Text>
            <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
              고른 부분만 고칩니다. 나머지 문장은 그대로 두고, 결과를 보고 나서 반영해요.
            </Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm }}>
              {QUICK_REVISIONS.map((label) => {
                const on = instruction === chipInstruction(label);
                return (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    disabled={!!busy}
                    onPress={() => {
                      setInstruction(chipInstruction(label));
                      setNotice(null);
                    }}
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
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.white : colors.ink }}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View
              style={{
                backgroundColor: colors.white,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.md,
                paddingHorizontal: space.md,
                marginBottom: space.sm,
              }}
            >
              <TextInput
                value={instruction}
                onChangeText={(v) => {
                  setInstruction(v);
                  setNotice(null);
                }}
                placeholder="예: 둘째 문단 대화가 어색해 / 결말을 여운 남게 고쳐 줘"
                placeholderTextColor={colors.muted}
                multiline
                maxLength={200}
                style={{
                  minHeight: 58,
                  paddingVertical: 12,
                  fontFamily: fonts.sans,
                  fontSize: 14,
                  lineHeight: 20,
                  color: colors.ink,
                  textAlignVertical: 'center',
                }}
              />
            </View>

            {busy === 'load' ? (
              <View style={{ paddingVertical: space.lg, alignItems: 'center' }}>
                <ActivityIndicator color={colors.accent} />
              </View>
            ) : null}

            {!revised && busy !== 'revise' ? (
              <Pressable
                accessibilityRole="button"
                disabled={!instruction.trim() || !!busy || !original}
                onPress={() => run()}
                style={{
                  height: 50,
                  borderRadius: radius.pill,
                  backgroundColor: instruction.trim() && original ? colors.accent : colors.line,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: colors.white }}>이 부분 다듬기</Text>
              </Pressable>
            ) : null}

            {busy === 'revise' ? (
              <View style={{ paddingVertical: space.lg, alignItems: 'center' }}>
                <ActivityIndicator color={colors.accent} />
                <Text style={[type.small, { marginTop: space.xs }]}>고른 부분만 다듬고 있어요…</Text>
              </View>
            ) : null}

            {revised ? (
              <View style={{ marginTop: space.sm }}>
                <Text style={[type.small, { color: colors.accent, marginBottom: space.xs }]}>다듬은 본문</Text>
                <ScrollView style={{ maxHeight: 300, backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space.md }}>
                  <Text style={{ fontFamily: fonts.serifRegular, fontSize: 15, lineHeight: 26, color: colors.ink }}>{revised}</Text>
                </ScrollView>
                <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={accept}
                    disabled={!!busy}
                    style={{ flex: 1, height: 50, borderRadius: radius.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}
                  >
                    {busy === 'save' ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: colors.white }}>이걸로 반영</Text>
                    )}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setRevised(null)}
                    style={{ flex: 1, height: 50, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: colors.ink }}>다시 요청</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {notice ? <Text style={[type.small, { marginTop: space.sm }]}>{notice}</Text> : null}
            {error ? <Text style={[type.small, { color: colors.danger, marginTop: space.sm }]}>{error}</Text> : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
