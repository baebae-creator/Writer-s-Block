import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ErrorText, Loading } from '../../../components/ui';
import { emptySheet, normalizeSheet, type NovelSheet, type SheetCharacter, type SheetThread } from '../../../lib/novelSheet';
import { supabase } from '../../../lib/supabase';
import { colors, fonts, radius, space, type } from '../../../lib/theme';

// 소설 설정 시트 — 세계관·등장인물·떡밥. 여기 적은 것은 매 장 생성 프롬프트에 그대로 들어가고,
// 장을 쓸 때마다 AI가 새 인물·새 떡밥·회수한 떡밥을 반영해 이 시트를 갱신한다.
export default function Sheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const bookId = String(id);
  const [title, setTitle] = useState('');
  const [sheet, setSheet] = useState<NovelSheet>(emptySheet());
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('books')
      .select('title,novel_sheet,genre')
      .eq('id', bookId)
      .single();
    if (e || !data) {
      setError(e?.message ?? '책을 찾을 수 없어요.');
      setReady(true);
      return;
    }
    setTitle(data.title);
    setSheet(normalizeSheet(data.novel_sheet ?? emptySheet()));
    setReady(true);
  }, [bookId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const patchSheet = (next: Partial<NovelSheet>) => {
    setSheet((s) => ({ ...s, ...next }));
    setSaved(null);
  };

  const patchCharacter = (i: number, next: Partial<SheetCharacter>) => {
    setSheet((s) => ({
      ...s,
      characters: (s.characters ?? []).map((c, idx) => (idx === i ? { ...c, ...next } : c)),
    }));
    setSaved(null);
  };

  const patchThread = (i: number, next: Partial<SheetThread>) => {
    setSheet((s) => ({
      ...s,
      threads: (s.threads ?? []).map((t, idx) => (idx === i ? { ...t, ...next } : t)),
    }));
    setSaved(null);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const clean: NovelSheet = {
      world: (sheet.world ?? '').trim(),
      notes: (sheet.notes ?? '').trim(),
      characters: (sheet.characters ?? []).filter((c) => c.name.trim()),
      threads: (sheet.threads ?? []).filter((t) => t.text.trim()),
    };
    const { error: e } = await supabase.from('books').update({ novel_sheet: clean }).eq('id', bookId);
    setBusy(false);
    if (e) {
      setError(e.message);
      return;
    }
    setSheet(clean);
    setSaved('설정 시트를 저장했어요. 다음 장부터 이 설정으로 씁니다.');
  };

  if (!ready) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
        <Loading />
      </SafeAreaView>
    );
  }

  const characters = sheet.characters ?? [];
  const threads = sheet.threads ?? [];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top', 'left', 'right', 'bottom']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.line }}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => router.back()} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 22, color: colors.ink }}>‹</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.ink }}>설정 시트</Text>
          <Text numberOfLines={1} style={type.small}>{title} · 20장이 지나도 이 설정을 지킵니다</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={save}
          disabled={busy}
          style={{ height: 34, paddingHorizontal: space.md, borderRadius: 17, backgroundColor: colors.ink, justifyContent: 'center', opacity: busy ? 0.6 : 1 }}
        >
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.white }}>저장</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">
        <Text style={[type.label, { fontFamily: fonts.sansBold, marginBottom: space.xs }]}>세계관·배경</Text>
        <Area value={sheet.world ?? ''} onChangeText={(v) => patchSheet({ world: v })} placeholder="시대, 장소, 이 세계에서 지켜지는 규칙" minHeight={96} />
        <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.lg }]}>
          예: 2026년 여름, 바닷가 마을. 밤 12시가 지나면 편의점 불이 꺼진다.
        </Text>

        <Text style={[type.label, { fontFamily: fonts.sansBold, marginBottom: space.sm }]}>등장인물</Text>
        {characters.map((c, i) => (
          <View key={i} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space.md, marginBottom: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Input value={c.name} onChangeText={(v) => patchCharacter(i, { name: v })} placeholder="이름 (없으면 역할)" bold />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="인물 지우기"
                onPress={() => patchSheet({ characters: characters.filter((_, idx) => idx !== i) })}
                hitSlop={8}
                style={{ paddingHorizontal: space.sm }}
              >
                <Text style={[type.small, { fontSize: 12 }]}>지우기</Text>
              </Pressable>
            </View>
            <Input value={c.role} onChangeText={(v) => patchCharacter(i, { role: v })} placeholder="역할 (예: 주인공의 형)" />
            <Input value={c.want} onChangeText={(v) => patchCharacter(i, { want: v })} placeholder="원하는 것 / 두려워하는 것" />
            <Input value={c.speech} onChangeText={(v) => patchCharacter(i, { speech: v })} placeholder="말투 (예: 반말, 말 끝에 '~잖아'를 붙임)" />
          </View>
        ))}
        <AddButton
          label="+ 인물 추가"
          onPress={() => patchSheet({ characters: [...characters, { name: '', role: '', want: '', speech: '' }] })}
        />

        <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.md, marginBottom: space.sm }]}>떡밥 · 플롯</Text>
        {threads.map((t, i) => (
          <View key={i} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space.md, marginBottom: space.sm }}>
            <Area value={t.text} onChangeText={(v) => patchThread(i, { text: v })} placeholder="심어 둔 것 / 회수해야 할 것" minHeight={56} />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.xs }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: t.status === 'open' }}
                onPress={() => patchThread(i, { status: t.status === 'open' ? 'paid' : 'open' })}
                style={{
                  paddingHorizontal: space.md,
                  paddingVertical: 6,
                  borderRadius: radius.pill,
                  borderWidth: 1,
                  borderColor: t.status === 'open' ? colors.accent : colors.line,
                  backgroundColor: t.status === 'open' ? colors.tint : colors.paper,
                }}
              >
                <Text style={{ fontFamily: fonts.sansBold, fontSize: 12, color: t.status === 'open' ? colors.accent : colors.muted }}>
                  {t.status === 'open' ? '미회수' : '회수됨'}
                </Text>
              </Pressable>
              <View style={{ flex: 1, marginLeft: space.sm }}>
                <Input value={t.planted} onChangeText={(v) => patchThread(i, { planted: v })} placeholder="심은 장 (예: 3장)" />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="떡밥 지우기"
                onPress={() => patchSheet({ threads: threads.filter((_, idx) => idx !== i) })}
                hitSlop={8}
                style={{ paddingLeft: space.sm }}
              >
                <Text style={[type.small, { fontSize: 12 }]}>지우기</Text>
              </Pressable>
            </View>
          </View>
        ))}
        <AddButton label="+ 떡밥 추가" onPress={() => patchSheet({ threads: [...threads, { text: '', status: 'open', planted: '' }] })} />

        <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.md, marginBottom: space.xs }]}>메모</Text>
        <Area value={sheet.notes ?? ''} onChangeText={(v) => patchSheet({ notes: v })} placeholder="잊지 말아야 할 것 (예: 7장에서 비 온 뒤 냄새)" minHeight={64} />

        <ErrorText message={error} />
        {saved ? <Text style={[type.small, { marginVertical: space.sm }]}>{saved}</Text> : null}
        <Pressable
          accessibilityRole="button"
          onPress={save}
          disabled={busy}
          style={({ pressed }) => ({
            height: 52,
            borderRadius: radius.pill,
            backgroundColor: colors.accent,
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: space.sm,
            opacity: busy ? 0.6 : pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: colors.white }}>{busy ? '저장 중…' : '설정 시트 저장'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/book/[id]/toc', params: { id: bookId } })}
          style={{ paddingVertical: space.md, alignItems: 'center' }}
        >
          <Text style={[type.small, { textDecorationLine: 'underline' }]}>목차·장 쓰기로</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Area({
  value,
  onChangeText,
  placeholder,
  minHeight,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  minHeight: number;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      multiline
      textAlignVertical="top"
      style={{
        minHeight,
        backgroundColor: colors.white,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.md,
        paddingHorizontal: space.md,
        paddingVertical: 12,
        fontFamily: fonts.sans,
        fontSize: 14,
        lineHeight: 21,
        color: colors.ink,
        marginBottom: space.xs,
      }}
    />
  );
}

function Input({
  value,
  onChangeText,
  placeholder,
  bold,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  bold?: boolean;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      style={{
        flex: 1,
        minHeight: 40,
        fontFamily: bold ? fonts.sansBold : fonts.sans,
        fontSize: 14,
        color: colors.ink,
        paddingVertical: 6,
      }}
    />
  );
}

function AddButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.line,
        borderRadius: radius.md,
        paddingVertical: space.sm,
        alignItems: 'center',
        marginBottom: space.sm,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted }}>{label}</Text>
    </Pressable>
  );
}
