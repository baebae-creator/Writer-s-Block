import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/tabs';
import { colors, fonts } from '../../lib/theme';

// 앱을 열면 바로 '만들기'가 먼저 보인다(서재를 읽으러 온 사람이 아니면 대개 만들러 온다).
export const unstable_settings = { initialRouteName: 'create' };

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.paper, borderTopColor: colors.line },
        tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: 11 },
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
