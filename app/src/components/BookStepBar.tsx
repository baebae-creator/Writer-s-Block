import { router, type Href } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { colors, fonts, space } from '../lib/theme';

// 책 한 권의 세 단계 — ① 쓰기 → ② 엮기 → ③ 내보내기.
// 어느 화면에 있든 맨 위에 같은 막대를 두어, 지금 어디이고 다음이 무엇인지 바로 보이게 한다.
export type BookStep = 'write' | 'weave' | 'export';

const STEPS: { key: BookStep; no: string; label: string; path: string }[] = [
  { key: 'write', no: '①', label: '쓰기', path: '/book/[id]/toc' },
  { key: 'weave', no: '②', label: '엮기', path: '/book/[id]/cover' },
  { key: 'export', no: '③', label: '내보내기', path: '/book/[id]/publish' },
];

export function BookStepBar({ bookId, active }: { bookId: string; active: BookStep }) {
  return (
    // 안드로이드에서 아주 큰 borderRadius(999)+테두리+안쪽 여백이 만나면 위 모서리가 잘려 보인다.
    // 한 줄 알약은 높이의 절반(24)으로 반지름을 주고, 위아래로 숨 쉴 여백을 둔다.
    <View style={{ paddingTop: space.xs, marginTop: space.xs, marginBottom: space.md }}>
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.white,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 24,
          padding: 3,
        }}
      >
        {STEPS.map((s) => {
          const on = s.key === active;
          return (
            <Pressable
              key={s.key}
              accessibilityRole="tab"
              accessibilityLabel={`${s.no} ${s.label}`}
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (on) return;
                router.navigate({ pathname: s.path, params: { id: bookId } } as Href);
              }}
              style={{
                flex: 1,
                height: 36,
                borderRadius: 18,
                backgroundColor: on ? colors.ink : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: on ? fonts.sansBold : fonts.sansMedium,
                  fontSize: 13,
                  color: on ? colors.white : colors.muted,
                }}
              >
                {s.no} {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
