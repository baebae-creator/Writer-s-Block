// 글로 알림 — 기기 토큰 등록과 알림 설정.
// 발송은 서버(Edge Function 'push')가 하고, 앱은 '어떤 알림을 언제 받을지'만 정한다.
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from './supabase';

export type PushSettings = {
  enabled: boolean;
  hour: number;
  chapter: boolean;
  milestone: boolean;
  weekly: boolean;
};

export const DEFAULT_SETTINGS: PushSettings = {
  enabled: true,
  hour: 20,
  chapter: true,
  milestone: true,
  weekly: true,
};

const projectId =
  (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
  'dfac42bf-1d85-4ec8-b01d-0c1d979fb307';

// 앱이 앞에 떠 있을 때도 알림을 보여 준다(예전 API의 shouldShowAlert는 SDK 53에서 나뉘었다).
export function configureNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: '글로 알림',
    importance: AndroidImportance.DEFAULT,
    vibrationPattern: [0, 200, 120, 200],
    lightColor: '#D85A3A',
  });
}

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export async function permissionState(): Promise<PermissionState> {
  const { status } = await Notifications.getPermissionsAsync();
  return status as PermissionState;
}

/** 권한을 물어보고, 허용되면 Expo 푸시 토큰을 받아 서버에 저장한다. */
export async function registerPush(userId: string): Promise<{ token: string | null; reason?: string }> {
  if (Platform.OS === 'web') return { token: null, reason: '웹에서는 앱 알림을 쓰지 않아요.' };
  await ensureAndroidChannel();
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') {
    const asked = await Notifications.requestPermissionsAsync();
    status = asked.status;
  }
  if (status !== 'granted') {
    return { token: null, reason: '알림 권한이 꺼져 있어요. 휴대폰 설정에서 글로 알림을 켜 주세요.' };
  }
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!data) return { token: null, reason: '알림 토큰을 받지 못했어요.' };
    const { error } = await supabase.from('push_tokens').upsert(
      {
        user_id: userId,
        token: data,
        platform: Platform.OS,
        enabled: true,
      },
      { onConflict: 'token' },
    );
    if (error) return { token: null, reason: error.message };
    return { token: data };
  } catch (e) {
    // 안드로이드에서 FCM(Firebase) 설정이 없는 빌드면 여기로 온다.
    const message = e instanceof Error ? e.message : String(e);
    return { token: null, reason: `알림을 준비하지 못했어요. (${message.slice(0, 80)})` };
  }
}

export async function loadSettings(userId: string): Promise<PushSettings & { token: string | null }> {
  const { data } = await supabase
    .from('push_tokens')
    .select('token,enabled,hour,chapter,milestone,weekly')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return { ...DEFAULT_SETTINGS, token: null };
  return {
    token: data.token as string,
    enabled: !!data.enabled,
    hour: Number(data.hour ?? 20),
    chapter: !!data.chapter,
    milestone: !!data.milestone,
    weekly: !!data.weekly,
  };
}

export async function saveSettings(userId: string, patch: Partial<PushSettings>) {
  const { error } = await supabase
    .from('push_tokens')
    .update(patch)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function sendTestPush() {
  const { data, error } = await supabase.functions.invoke('push', { body: { mode: 'test' } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.clone === 'function') {
      try {
        const payload = (await ctx.clone().json()) as { error?: string; code?: string };
        throw new Error(payload.error ?? '알림을 보내지 못했어요.');
      } catch (inner) {
        if (inner instanceof Error && inner.message !== 'Unexpected end of JSON input') throw inner;
      }
    }
    throw new Error(error.message ?? '알림을 보내지 못했어요.');
  }
  if (data?.error) throw new Error(data.error);
  return data as { ok: boolean; sent: number };
}
