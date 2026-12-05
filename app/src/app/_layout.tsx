import {
  NotoSansKR_400Regular,
  NotoSansKR_500Medium,
  NotoSansKR_700Bold,
} from '@expo-google-fonts/noto-sans-kr';
import { NotoSerifKR_400Regular, NotoSerifKR_700Bold } from '@expo-google-fonts/noto-serif-kr';
import { useFonts } from 'expo-font';
import { SplashScreen, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AuthProvider, useAuth } from '../lib/auth';
import { initPurchases } from '../lib/purchases';
import { colors, fonts } from '../lib/theme';

SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { session, loading } = useAuth();
  const [fontsLoaded] = useFonts({
    NotoSerifKR_400Regular,
    NotoSerifKR_700Bold,
    NotoSansKR_400Regular,
    NotoSansKR_500Medium,
    NotoSansKR_700Bold,
  });
  const ready = fontsLoaded && !loading;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // 결제 계정을 로그인 사용자와 연결(로그아웃하면 해제)
  const userId = session?.user.id ?? null;
  useEffect(() => {
    initPurchases(userId);
  }, [userId]);

  if (!ready) return null;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.paper },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: fonts.sansMedium },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.paper },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      {/* 로그인한 사람만 들어갈 수 있는 화면 */}
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="book/[id]/index" options={{ title: '책 만들기' }} />
        <Stack.Screen name="book/[id]/style" options={{ title: '문체 정하기' }} />
        <Stack.Screen name="book/[id]/interview" options={{ title: '인터뷰' }} />
        <Stack.Screen name="book/[id]/materials" options={{ title: '소재 카드' }} />
        <Stack.Screen name="book/[id]/outline" options={{ title: '목차' }} />
        <Stack.Screen name="book/[id]/write/[no]" options={{ title: '쓰기' }} />
        <Stack.Screen name="book/[id]/cover" options={{ title: '표지' }} />
        <Stack.Screen name="book/[id]/publish" options={{ title: '완성 · 공개' }} />
        <Stack.Screen name="library/[id]" options={{ title: '' }} />
        <Stack.Screen name="read/[id]/[no]" options={{ title: '' }} />
        <Stack.Screen name="subscribe" options={{ title: '구독', presentation: 'modal' }} />
        <Stack.Screen name="delete-account" options={{ title: '계정 삭제' }} />
        <Stack.Screen name="feedback" options={{ title: '의견 보내기', presentation: 'modal' }} />
        <Stack.Screen name="admin" options={{ title: '운영' }} />
      </Stack.Protected>
      {/* 로그인하지 않은 사람만 보는 화면 */}
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <RootStack />
    </AuthProvider>
  );
}
