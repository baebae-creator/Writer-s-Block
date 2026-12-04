import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// 공개(publishable) 키만 쓴다. 비밀 키는 앱에 넣지 않는다.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://zmqxjaqiugnsqllqwcps.supabase.co';
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? 'sb_publishable_YY9sJsiDQL0qYBUwZx5o2Q_76ylShVt';

export const supabase = createClient(url, key, {
  auth: {
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});

// 앱이 앞으로 나올 때만 토큰을 자동 갱신한다(배터리·네트워크 절약).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
