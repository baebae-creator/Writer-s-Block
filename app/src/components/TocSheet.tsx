import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { charCount, splitSuggestion, type MsChapter } from '../lib/msEdit';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 목차 — 원고의 장 제목이 저절로 목차가 된다. 누르면 그 장으로 가고, ↑↓로 순서를 바꾼다.
// 긴 장은 가운데쯤 문단에서 나누자고 제안한다(장마다 목차로 쪼개지는 일 없이, 필요한 곳만).
type Props = {
  visible: boolean;
  chapters: MsChapter[];
  unit: string;
  onClose: () => void;
  onJump: (no: number) => void;
  onMove: (ch: MsChapter, dir: -1 | 1) => Promise<void>;
  onSplit: (ch: MsChapter, paraIndex: number) => Promise<void>;
  onAdd: () => Promise<void>;
};

export function TocSheet({ visible, chapters, unit, onClose, onJump, onMove, onSplit, onAdd }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const long = chapters.map((c) => ({ c, at: splitSuggestion(c) })).find((x) => x.at !== null);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <Pressable accessibilityLabel="닫기" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(26,24,22,0.32)' }} />
        <View style={{ width: 320, backgroundColor: colors.white, paddingTop: space.xxl, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={type.title}>목차</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={onClose} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 20, color: colors.ink }}>✕</Text>
            </Pressable>
          </View>
          <Text style={[type.small, { marginBottom: space.md }]}>원고의 장 제목이 그대로 목차가 돼요. 누르면 그 장으로 가요.</Text>

          <ScrollView style={{ flex: 1 }}>
            {chapters.map((c, i) => (
              <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.paper, borderRadius: radius.md, marginBottom: 6, minHeight: 56 }}>
                <Pressable accessibilityRole="button" onPress={() => onJump(c.no)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: space.sm }}>
                  <Text style={{ width: 24, fontFamily: fonts.sansBold, fontSize: 13, color: colors.accent }}>{i + 1}</Text>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontFamily: fonts.serif, fontSize: 15, color: colors.ink }}>{c.title}</Text>
                    <Text style={type.small}>{c.content.trim() ? `${charCount(c.content).toLocaleString()}자` : '아직 비어 있어요'}</Text>
                  </View>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`${c.title} 위로`} disabled={i === 0 || !!busy} onPress={() => run(`u${c.id}`, () => onMove(c, -1))} style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center', opacity: i === 0 ? 0.25 : 1 }}>
                  <Text style={{ fontSize: 16, color: colors.ink }}>↑</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`${c.title} 아래로`} disabled={i === chapters.length - 1 || !!busy} onPress={() => run(`d${c.id}`, () => onMove(c, 1))} style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center', opacity: i === chapters.length - 1 ? 0.25 : 1 }}>
                  <Text style={{ fontSize: 16, color: colors.ink }}>↓</Text>
                </Pressable>
              </View>
            ))}

            {long ? (
              <View style={{ marginTop: space.md, borderWidth: 1, borderColor: '#F0D6C8', backgroundColor: colors.tint, borderRadius: radius.md, padding: space.md }}>
                <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.danger }}>{unit} 나누기 제안</Text>
                <Text style={[type.small, { color: colors.ink, marginTop: 4 }]}>
                  「{long.c.title}」이 {charCount(long.c.content).toLocaleString()}자로 길어요. 가운데쯤 문단에서 나누면 읽기 편해져요.
                </Text>
                <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => run('split', () => onSplit(long.c, long.at as number))} style={{ marginTop: space.sm, height: 44, borderRadius: radius.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
                  {busy === 'split' ? <ActivityIndicator color={colors.white} /> : <Text style={{ fontFamily: fonts.sansBold, fontSize: 14, color: colors.white }}>나누기</Text>}
                </Pressable>
              </View>
            ) : null}
          </ScrollView>

          <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => run('add', onAdd)} style={{ marginTop: space.md, height: 48, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
            {busy === 'add' ? <ActivityIndicator color={colors.accent} /> : <Text style={[type.small, { color: colors.ink }]}>+ 새 {unit} 추가</Text>}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
