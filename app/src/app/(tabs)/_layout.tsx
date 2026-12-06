import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../../lib/theme';

// 앱을 열면 바로 '만들기'가 먼저 보인다(서재를 읽으러 온 사람이 아니면 대개 만들러 온다).
export const unstable_settings = { initialRouteName: 'create' };

export default function TabsLayout() {
  // 안드로이드 3버튼 내비게이션에 이름표가 가리지 않도록 아래 여백을 기기에서 받아 온다.
  // 높이는 아이콘+이름표가 들어가고도 남게(58 → 66) 잡고, 아래 여백을 한 번 더 둔다.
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
          height: 64 + bottom,
          paddingTop: 8,
          paddingBottom: bottom + 4,
        },
        tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: 11, marginBottom: 2 },
        tabBarItemStyle: { paddingVertical: 4 },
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
