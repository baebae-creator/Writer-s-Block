import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../../lib/theme';

// 앱을 열면 바로 '만들기'가 먼저 보인다(서재를 읽으러 온 사람이 아니면 대개 만들러 온다).
export const unstable_settings = { initialRouteName: 'create' };

export default function TabsLayout() {
  // 안드로이드 3버튼 내비게이션에 이름표가 가리지 않도록 아래 여백을 기기에서 받아 온다.
  // 아이콘+이름표 위아래로 숨 쉴 자리를 넉넉히 준다(라벨이 아래 테두리에 붙지 않게).
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 12);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.paper,
          borderTopColor: colors.line,
          height: 68 + bottom,
          paddingTop: 10,
          paddingBottom: bottom + 8,
        },
        tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: 11, marginBottom: 0 },
        tabBarItemStyle: { paddingVertical: 2 },
        sceneStyle: { backgroundColor: colors.paper },
      }}
    >
      <Tabs.Screen
        name="create"
        options={{
          title: '만들기',
          tabBarIcon: ({ focused, size }) => <Ionicons name="sparkles-outline" color={focused ? colors.accent : colors.muted} size={size} />,
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: '서재',
          tabBarIcon: ({ focused, size }) => <Ionicons name="library-outline" color={focused ? colors.accent : colors.muted} size={size} />,
        }}
      />
      <Tabs.Screen
        name="shelf"
        options={{
          title: '내 책장',
          tabBarIcon: ({ focused, size }) => <Ionicons name="book-outline" color={focused ? colors.accent : colors.muted} size={size} />,
        }}
      />
    </Tabs>
  );
}
