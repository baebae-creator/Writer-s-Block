import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { colors, fonts } from '../lib/theme';

// 하위 화면 왼쪽 위의 '←'.
// 실제 기기에서 인터뷰 화면에 들어갔다가 나올 길이 없어 막혔다는 피드백을 받아 만들었다.
// 히스토리가 있으면 그대로 돌아가고, 없으면(알림·딥링크로 바로 열림) 서재로 보낸다.
// 그래서 어떤 경로로 들어와도 화면에 갇히지 않는다.
export function BackButton({ fallback = '/(tabs)/shelf' }: { fallback?: '/(tabs)/shelf' | '/(tabs)' }) {
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(fallback);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="뒤로"
      hitSlop={12}
      onPress={goBack}
      style={({ pressed }) => ({
        minWidth: 44,
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Text style={{ fontFamily: fonts.sans, fontSize: 26, lineHeight: 30, color: colors.ink }}>←</Text>
    </Pressable>
  );
}
