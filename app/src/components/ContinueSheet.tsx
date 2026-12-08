import { useEffect, useState } from 'react';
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
import { countPhrase, lengthGroups, unitOf } from '../lib/lengths';
import { continueBookInBatches, type WriteProgress } from '../lib/ai';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 작품 이어 쓰기 — 이미 쓴 작품의 말투·시점·흐름을 그대로 이어 새 장을 뒤에 붙인다.
// 분량은 새 작품과 같은 짧게(1~2) / 중간(4~5) / 길게(20)에서 고른다.
export default function ContinueSheet({
  visible,
  bookId,
  bookTitle,
  genre,
  existingCount,
  onClose,
  onDone,
}: {
  visible: boolean;
  bookId: string;
  bookTitle: string;
  genre: string;
  existingCount: number;
  onClose: () => void;
  onDone: (firstNo: number) => void;
}) {
  const groups = lengthGroups(genre);
  const [groupKey, setGroupKey] = useState<'short' | 'mid' | 'long'>('short');
  const [count, setCount] = useState(2);
  const [direction, setDirection] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<WriteProgress | null>(null);

  // 열 때마다 처음 상태로. (count는 항상 지금 고른 묶음 안에 있게 맞춘다)
  // 시트가 열리는 '외부 상태(visible)'에 맞춰 입력값을 되돌리는 자리라 effect가 맞다.
  useEffect(() => {
    if (!visible) return;
    const first = groups[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGroupKey(first.key);
    setCount(first.counts[0]);
    setDirection('');
    setError(null);
    setNotice(null);
    setProgress(null);
    setBusy(false);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const group = groups.find((g) => g.key === groupKey) ?? groups[0];
  const unit = unitOf(genre);

  const pickGroup = (key: 'short' | 'mid' | 'long') => {
    const g = groups.find((x) => x.key === key);
    if (!g) return;
    setGroupKey(key);
    if (!g.counts.includes(count)) setCount(g.counts[0]);
  };

  const write = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress({ written: 0, total: count, writing: [1, 2] });
    try {
      const result = await continueBookInBatches(bookId, {
        addCount: count,
        direction: direction.trim() || undefined,
        genre,
        existingCount,
        onProgress: setProgress,
      });
      if (result.first_no && result.written >= count) {
        onDone(result.first_no);
        setBusy(false);
        return;
      }
      if (result.first_no && result.written > 0) {
        setNotice(`${result.written}${unit}까지 썼어요. ${result.notice ?? '잠시 후 다시 이어 쓰면 남은 장을 마저 쓸 수 있어요.'}`);
      } else {
        setNotice(result.notice ?? '이어 쓰지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
      setBusy(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '이어 쓰지 못했어요. 잠시 후 다시 시도해 주세요.');
      setBusy(false);
    }
  };

  const writtenInSpan = Math.max(0, (progress?.written ?? 0));
  const pct = count ? Math.min(100, Math.round((writtenInSpan / count) * 100)) : 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'flex-end' }}
      >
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
            maxHeight: '88%',
          }}
        >
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[type.brand]}>GLOW · 이어 쓰기</Text>
              <Pressable accessibilityRole="button" onPress={busy ? undefined : onClose} hitSlop={10}>
                <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.muted }}>닫기</Text>
              </Pressable>
            </View>

            <Text style={[type.title, { fontSize: 22, lineHeight: 30, marginTop: space.xs }]} numberOfLines={2}>
              {bookTitle}
            </Text>
            <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>
              지금 {existingCount}{unit}까지 썼어요. 같은 말투·시점·흐름으로 이어 씁니다.
            </Text>

            {busy ? (
              <View style={{ paddingVertical: space.lg }}>
                <ActivityIndicator color={colors.accent} size="large" />
                <Text style={[type.label, { textAlign: 'center', marginTop: space.lg }]}>
                  {count}{unit} 중 {writtenInSpan}{unit} 완료
                </Text>
                <Text style={[type.small, { textAlign: 'center', marginTop: space.xs }]}>
                  {progress?.writing
                    ? `${existingCount + progress.writing[0]}~${existingCount + progress.writing[1]}${unit} 쓰는 중…`
                    : '마무리하고 있어요…'}
                </Text>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.line, marginTop: space.lg, overflow: 'hidden' }}>
                  <View style={{ width: `${pct}%`, height: 6, backgroundColor: colors.accent }} />
                </View>
                {progress?.title ? (
                  <Text style={[type.small, { textAlign: 'center', marginTop: space.md }]} numberOfLines={2}>
                    「{progress.title}」
                  </Text>
                ) : null}
              </View>
            ) : (
              <>
                <Text style={[type.label, { fontFamily: fonts.sansBold, marginBottom: space.sm }]}>분량</Text>
                <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.sm }}>
                  {groups.map((g) => {
                    const on = g.key === groupKey;
                    return (
                      <Pressable
                        key={g.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        onPress={() => pickGroup(g.key)}
                        style={{
                          flex: 1,
                          paddingVertical: space.md,
                          paddingHorizontal: space.xs,
                          borderRadius: radius.md,
                          borderWidth: 1,
                          borderColor: on ? colors.ink : colors.line,
                          backgroundColor: on ? colors.ink : colors.white,
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: on ? colors.white : colors.ink }}>
                          {g.label}
                        </Text>
                        <Text
                          style={{
                            fontFamily: fonts.sans,
                            fontSize: 11,
                            marginTop: 2,
                            textAlign: 'center',
                            color: on ? colors.line : colors.muted,
                          }}
                        >
                          {g.sub}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {group.counts.length > 1 ? (
                  <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
                    {group.counts.map((n) => {
                      const on = n === count;
                      return (
                        <Pressable
                          key={n}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          onPress={() => setCount(n)}
                          style={{
                            flex: 1,
                            paddingVertical: space.sm,
                            borderRadius: radius.pill,
                            borderWidth: 1,
                            borderColor: on ? colors.accent : colors.line,
                            backgroundColor: on ? colors.tint : colors.white,
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: on ? colors.accent : colors.ink }}>
                            {countPhrase(genre, n)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <View style={{ marginBottom: space.md }} />
                )}

                <Text style={[type.label, { fontFamily: fonts.sansBold, marginBottom: space.sm }]}>방향 (선택)</Text>
                <View
                  style={{
                    backgroundColor: colors.white,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: radius.md,
                    paddingHorizontal: space.md,
                    marginBottom: space.md,
                  }}
                >
                  <TextInput
                    value={direction}
                    onChangeText={setDirection}
                    placeholder="다음 전개나 추가할 내용 (비우면 자연스럽게 이어집니다)"
                    placeholderTextColor={colors.muted}
                    maxLength={200}
                    multiline
                    style={{
                      minHeight: 64,
                      paddingVertical: 14,
                      fontFamily: fonts.sans,
                      fontSize: 14,
                      lineHeight: 20,
                      color: colors.ink,
                      textAlignVertical: 'center',
                    }}
                  />
                </View>

                {error ? (
                  <Text style={[type.small, { color: colors.danger, marginBottom: space.sm }]}>{error}</Text>
                ) : null}
                {notice ? (
                  <Text style={[type.small, { marginBottom: space.sm }]}>{notice}</Text>
                ) : null}
              </>
            )}

            {!busy ? (
              <Pressable
                accessibilityRole="button"
                onPress={write}
                style={({ pressed }) => ({
                  height: 54,
                  borderRadius: radius.pill,
                  backgroundColor: colors.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: colors.white }}>
                  ✍️ {countPhrase(genre, count)} 이어 쓰기
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
