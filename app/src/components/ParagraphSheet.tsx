import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { isAiLimitError, isSafetyBlockedError, paragraphHelp, type ParagraphAction } from '../lib/ai';
import { updateOutcome } from '../lib/style';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 문단 고치기 — 원고를 읽다가 누른 그 자리에서 고친다.
// AI 도구는 '바꿔 넣을 문단 하나'만 제안하고, 저자가 '이걸로 바꾸기'를 눌러야 들어간다.
export type SheetTarget =
  | { kind: 'para'; chapterId: string; chapterNo: number; index: number; text: string; context: string }
  | { kind: 'new'; chapterId: string; chapterNo: number; index: number; text: string; context: string }
  | { kind: 'title'; chapterId: string; chapterNo: number; text: string };

type Props = {
  bookId: string;
  target: SheetTarget | null;
  onClose: () => void;
  onSave: (text: string) => Promise<void>;
  onDelete?: () => Promise<void>;
  onSplitHere?: () => Promise<void>;
};

const ACTIONS: { key: ParagraphAction; label: string; hint: string }[] = [
  { key: 'para_polish', label: '다듬기', hint: '맞춤법·군더더기만' },
  { key: 'para_expand', label: '늘리기', hint: '장면을 조금 더' },
  { key: 'para_rewrite', label: '다시 쓰기', hint: '같은 뜻, 다른 문장' },
  { key: 'para_continue', label: '다음 문단', hint: '이어질 한 문단' },
];

export function ParagraphSheet({ bookId, target, onClose, onSave, onDelete, onSplitHere }: Props) {
  // 시트는 대상이 바뀔 때마다 새로 그린다(key). 그래서 처음 값만 받아 두면 된다.
  const [text, setText] = useState(target?.text ?? '');
  const [busy, setBusy] = useState<ParagraphAction | 'save' | 'delete' | 'split' | null>(null);
  const [suggestion, setSuggestion] = useState<{ action: ParagraphAction; text: string; generationId: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!target) return null;
  const isTitle = target.kind === 'title';

  const ask = async (action: ParagraphAction) => {
    const src = action === 'para_continue' ? text || (target.kind !== 'title' ? target.context : '') : text;
    if (!src.trim()) return setNotice('먼저 한 줄이라도 적어 주세요.');
    setBusy(action);
    setNotice(null);
    try {
      const r = await paragraphHelp(bookId, action, src, target.chapterId, target.kind !== 'title' ? target.context : '');
      if (r.model === 'rule-based') setNotice(r.notice ?? '지금은 AI를 쓸 수 없어요. 잠시 후 다시 눌러 주세요.');
      else setSuggestion({ action, text: r.output.trim(), generationId: r.generation_id });
    } catch (e) {
      setNotice(
        isSafetyBlockedError(e)
          ? '안전 정책에 걸렸어요. 표현을 조금 순화해서 다시 시도해 주세요.'
          : isAiLimitError(e)
            ? '오늘 AI 사용 한도에 닿았어요. 내일 다시 쓸 수 있어요.'
            : e instanceof Error
              ? e.message
              : 'AI가 응답하지 않았어요.',
      );
    } finally {
      setBusy(null);
    }
  };

  const apply = () => {
    if (!suggestion) return;
    // 다음 문단은 지금 문단 뒤에 붙이고, 나머지는 바꿔 넣는다.
    const next = suggestion.action === 'para_continue' && text.trim() ? `${text.trim()}\n\n${suggestion.text}` : suggestion.text;
    setText(next);
    if (suggestion.generationId) updateOutcome({ generationId: suggestion.generationId, outcome: 'accepted', aiText: suggestion.text }).catch(() => undefined);
    setSuggestion(null);
  };

  const dismiss = () => {
    if (suggestion?.generationId) updateOutcome({ generationId: suggestion.generationId, outcome: 'rejected', aiText: suggestion.text }).catch(() => undefined);
    setSuggestion(null);
  };

  const run = async (kind: 'save' | 'delete' | 'split', fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '저장하지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="닫기" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(26,24,22,0.32)' }} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xl, maxHeight: 640 }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.line, alignSelf: 'center', marginBottom: space.md }} />
          <ScrollView keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={type.label}>{isTitle ? `${target.chapterNo}장 제목` : target.kind === 'new' ? '새 문단 쓰기' : '이 문단 고치기'}</Text>
              <Pressable accessibilityRole="button" onPress={onClose} style={{ height: 44, justifyContent: 'center' }}>
                <Text style={type.small}>닫기</Text>
              </Pressable>
            </View>

            <TextInput
              accessibilityLabel={isTitle ? '장 제목' : '문단 내용'}
              value={text}
              onChangeText={setText}
              multiline={!isTitle}
              autoFocus={target.kind !== 'para'}
              placeholder={isTitle ? '장 제목' : '여기에 써 보세요'}
              placeholderTextColor={colors.muted}
              style={{
                marginTop: space.xs,
                minHeight: isTitle ? 48 : 110,
                maxHeight: 240,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.md,
                padding: space.md,
                fontFamily: fonts.serifRegular,
                fontSize: 16,
                lineHeight: 26,
                color: colors.ink,
                textAlignVertical: 'top',
                backgroundColor: '#FFFDF9',
              }}
            />

            {!isTitle ? (
              <>
                <Text style={[type.small, { marginTop: space.md }]}>
                  <Text style={{ fontFamily: fonts.sansBold, color: colors.ink }}>AI에게 맡기기</Text> · 내 문체를 지켜요
                </Text>
                <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
                  {ACTIONS.map((a) => {
                    const on = busy === a.key || suggestion?.action === a.key;
                    return (
                      <Pressable
                        key={a.key}
                        accessibilityRole="button"
                        accessibilityHint={a.hint}
                        disabled={!!busy}
                        onPress={() => ask(a.key)}
                        style={{
                          flex: 1,
                          height: 44,
                          borderRadius: radius.md,
                          borderWidth: 1,
                          borderColor: on ? colors.accent : colors.line,
                          backgroundColor: on ? colors.accent : colors.white,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {busy === a.key ? (
                          <ActivityIndicator color={colors.white} />
                        ) : (
                          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.white : colors.ink }}>{a.label}</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {suggestion ? (
              <View style={{ marginTop: space.md, borderRadius: radius.md, backgroundColor: colors.tint, padding: space.md }}>
                <Text style={{ fontFamily: fonts.sansBold, fontSize: 12, color: colors.danger }}>
                  {ACTIONS.find((a) => a.key === suggestion.action)?.label} · 제안
                </Text>
                <Text style={{ marginTop: 6, fontFamily: fonts.serifRegular, fontSize: 15, lineHeight: 25, color: colors.ink }}>{suggestion.text}</Text>
                <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
                  <Pressable accessibilityRole="button" onPress={apply} style={{ flex: 1, height: 44, borderRadius: radius.md, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.white }}>
                      {suggestion.action === 'para_continue' ? '뒤에 붙이기' : '이걸로 바꾸기'}
                    </Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={dismiss} style={{ flex: 1, height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: fonts.sans, fontSize: 14, color: colors.ink }}>그대로 두기</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {notice ? <Text style={[type.small, { marginTop: space.sm, color: colors.danger }]}>{notice}</Text> : null}

            <Pressable
              accessibilityRole="button"
              disabled={!!busy}
              onPress={() => run('save', () => onSave(text))}
              style={{ marginTop: space.md, height: 50, borderRadius: radius.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}
            >
              {busy === 'save' ? <ActivityIndicator color={colors.white} /> : <Text style={{ fontFamily: fonts.sansBold, fontSize: 15, color: colors.white }}>저장</Text>}
            </Pressable>

            {target.kind === 'para' ? (
              <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.sm }}>
                {onSplitHere && target.index > 0 ? (
                  <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => run('split', onSplitHere)} style={{ height: 44, justifyContent: 'center' }}>
                    <Text style={[type.small, { color: colors.ink }]}>여기서 새 장 시작</Text>
                  </Pressable>
                ) : null}
                {onDelete ? (
                  <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => run('delete', onDelete)} style={{ height: 44, justifyContent: 'center' }}>
                    <Text style={[type.small, { color: colors.danger }]}>문단 지우기</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
