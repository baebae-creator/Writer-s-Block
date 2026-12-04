import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/tabs';
import { colors, fonts } from '../../lib/theme';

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
        name="index"
        options={{
          title: '서재',
          tabBarIcon: ({ focused, size }) => <Ionicons name="library-outline" color={focused ? colors.accent : colors.muted} size={size} />,
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: '만들기',
          tabBarIcon: ({ focused, size }) => <Ionicons name="create-outline" color={focused ? colors.accent : colors.muted} size={size} />,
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
