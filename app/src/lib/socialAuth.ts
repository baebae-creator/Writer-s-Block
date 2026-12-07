import type { Provider } from '@supabase/supabase-js';
import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { supabase } from './supabase';

// 웹에서는 리디렉션 결과를 supabase-js가 직접 처리한다.
WebBrowser.maybeCompleteAuthSession();

export type SocialProvider = Extract<Provider, 'google' | 'kakao' | 'facebook'>;

/**
 * 로그인 창이 돌아올 주소. 앱 스킴(gyeongheom)으로 열리므로
 * Supabase Auth > URL Configuration 의 Redirect URLs 에 gyeongheom://** 가 있어야 한다.
 */
export const socialRedirectTo = makeRedirectUri({ scheme: 'gyeongheom', path: 'auth/callback' });

export const socialProviderLabel: Record<SocialProvider, string> = {
  google: '구글',
  kakao: '카카오',
  facebook: '페이스북',
};

/** Supabase·제공자 오류를 사용자가 읽을 수 있는 말로 바꾼다. */
function friendlySocialError(provider: SocialProvider, message: string): string {
  const lower = message.toLowerCase();
  const label = socialProviderLabel[provider];
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return `${label} 로그인이 아직 준비되지 않았어요. 다른 방법으로 로그인해 주세요.`;
  }
  if (lower.includes('koe205') || lower.includes('account_email')) {
    return `${label} 계정의 이메일 제공에 동의하지 않아 로그인하지 못했어요. ${label} 로그인 설정에서 이메일 동의 항목을 확인해 주세요.`;
  }
  return message;
}

function readParams(url: string) {
  const [beforeHash, ...hashParts] = url.split('#');
  const query = beforeHash.split('?')[1] ?? '';
  const hash = hashParts.join('#');
  const params = new URLSearchParams(query);
  new URLSearchParams(hash).forEach((value, key) => params.set(key, value));
  return params;
}

/**
 * 로그인 창이 돌려준 주소에서 세션을 만든다.
 * PKCE(?code=)와 암묵적 흐름(#access_token=) 둘 다 처리한다.
 */
export async function completeSocialLogin(url: string): Promise<void> {
  const params = readParams(url);
  const providerError = params.get('error_description') ?? params.get('error');
  if (providerError) throw new Error(providerError);

  const code = params.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return;
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
    return;
  }

  throw new Error('로그인 응답을 확인하지 못했습니다. 다시 시도해 주세요.');
}

/**
 * 구글·카카오·페이스북 로그인. 성공하면 supabase 세션이 저장되고,
 * AuthProvider 가 세션 변화를 감지해 화면을 넘긴다.
 */
export async function signInWithSocial(provider: SocialProvider): Promise<'success' | 'cancelled'> {
  // 웹에서는 페이지를 그대로 넘겨 supabase-js 가 콜백을 처리하게 둔다.
  if (Platform.OS === 'web') {
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: socialRedirectTo },
    });
    if (error) throw error;
    return 'success';
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: socialRedirectTo, skipBrowserRedirect: true },
  });
  if (error) throw new Error(friendlySocialError(provider, error.message));
  if (!data.url) throw new Error('로그인 주소를 받지 못했습니다. 잠시 후 다시 시도해 주세요.');

  const result = await WebBrowser.openAuthSessionAsync(data.url, socialRedirectTo);
  if (result.type === 'cancel' || result.type === 'dismiss') return 'cancelled';
  if (result.type !== 'success') throw new Error('로그인 창을 여는 데 실패했습니다.');

  await completeSocialLogin(result.url);
  return 'success';
}

/**
 * 익명으로 시작한 사용자에게 계정을 붙인다(같은 사용자 id라서 만든 책이 그대로 남는다).
 * Supabase Authentication > Sign In / Providers 의 'Allow manual linking' 이 켜져 있어야 한다.
 */
export async function linkSocialIdentity(provider: SocialProvider): Promise<'success' | 'cancelled'> {
  if (Platform.OS === 'web') {
    const { error } = await supabase.auth.linkIdentity({
      provider,
      options: { redirectTo: socialRedirectTo },
    });
    if (error) throw error;
    return 'success';
  }

  const { data, error } = await supabase.auth.linkIdentity({
    provider,
    options: { redirectTo: socialRedirectTo, skipBrowserRedirect: true },
  });
  if (error) throw new Error(friendlySocialError(provider, error.message));
  if (!data.url) throw new Error('계정 연결 주소를 받지 못했습니다. 잠시 후 다시 시도해 주세요.');

  const result = await WebBrowser.openAuthSessionAsync(data.url, socialRedirectTo);
  if (result.type === 'cancel' || result.type === 'dismiss') return 'cancelled';
  if (result.type !== 'success') throw new Error('계정 연결 창을 여는 데 실패했습니다.');

  await completeSocialLogin(result.url);
  return 'success';
}
