import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, View } from 'react-native';
import { Button, ErrorText, Screen, Title, Card } from '../components/ui';
import { useAuth } from '../lib/auth';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  permissionState,
  registerPush,
  saveSettings,
  sendTestPush,
  type PermissionState,
  type PushSettings,
} from '../lib/push';
import { colors, fonts, radius, space, type } from '../lib/theme';

const HOURS = [8, 12, 18, 20, 22];

// 알림 설정 — 무엇을 언제 받을지 사용자가 정한다. 기본은 저녁 8시, 세 가지 모두 켬.
export default function NotificationsSettings() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const [settings, setSettings] = useState<PushSettings>({ ...DEFAULT_SETTINGS });
  const [token, setToken] = useState<string | null>(null);
  const [permission, setPermission] = useState<PermissionState>('undetermined');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<'permission' | 'test' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setPermission(await permissionState());
    const saved = await loadSettings(userId);
    setSettings({
      enabled: saved.enabled,
      hour: saved.hour,
      chapter: saved.chapter,
      milestone: saved.milestone,
      weekly: saved.weekly,
    });
    setToken(saved.token);
    setReady(true);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // 권한을 준 뒤 휴대폰 설정에서 돌아오면 상태를 다시 읽는다.
  useFocusEffect(
    useCallback(() => {
      permissionState().then(setPermission);
    }, []),
  );

  const patch = async (next: Partial<PushSettings>) => {
    const merged = { ...settings, ...next };
    setSettings(merged);
    setMessage(null);
    setError(null);
    try {
      await saveSettings(userId, next);
    } catch (e) {
      setSettings(settings);
      setError(e instanceof Error ? e.message : '설정을 저장하지 못했어요.');
    }
  };

  const turnOn = async () => {
    if (!userId) return;
    setBusy('permission');
    setError(null);
    setMessage(null);
    try {
      const result = await registerPush(userId);
      setPermission(await permissionState());
      if (!result.token) {
        setError(result.reason ?? '알림을 켜지 못했어요.');
        return;
      }
      setToken(result.token);
      setSettings((s) => ({ ...s, enabled: true }));
      setMessage('알림을 켰어요. 이 기기로 글로가 한 줄씩 보내 드릴게요.');
    } catch (e) {
      setError(e instanceof Error ? e.message : '알림을 켜지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    setError(null);
    setMessage(null);
    try {
      await sendTestPush();
      setMessage('테스트 알림을 보냈어요. 잠시 뒤 알림창을 확인해 주세요.');
    } catch (e) {
      setError(e instanceof Error ? e.message : '테스트 알림을 보내지 못했어요.');
    } finally {
      setBusy(null);
    }
  };

  if (!ready) {
    return (
      <Screen>
        <Title>알림</Title>
        <View style={{ paddingVertical: space.xxl, alignItems: 'center' }}>
          <ActivityIndicator color={colors.accent} />
        </View>
      </Screen>
    );
  }

  const active = token && permission === 'granted';

  return (
    <Screen>
      <Title sub="앱을 닫아 둬도, 이어 쓸 한 줄을 잊지 않게">알림</Title>

      <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
        <Text style={[type.label, { fontFamily: fonts.sansBold }]}>글로가 보내는 것</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          · 마지막 장면에서 이어지는 한 줄 질문{'\n'}
          · 완성도 마일스톤 (25·50·75%){'\n'}
          · 일요일 저녁, 이번 주에 쓴 것 돌아보기
        </Text>
        <Text style={[type.small, { marginTop: space.xs }]}>광고는 보내지 않아요.</Text>
      </Card>

      {!active ? (
        <View>
          <Text style={[type.body, { marginBottom: space.sm }]}>
            {permission === 'denied'
              ? '휴대폰 설정에서 글로 알림이 꺼져 있어요. 설정 > 애플리케이션 > 글로 > 알림에서 켜 주세요.'
              : '알림을 켜면 이어 쓸 타이밍에만 한 번씩 알려 드려요.'}
          </Text>
          <Button label={busy === 'permission' ? '켜는 중…' : '알림 켜기'} onPress={turnOn} loading={busy === 'permission'} />
        </View>
      ) : (
        <>
          <Row label="알림 받기" sub="끄면 아래 알림도 모두 멈춰요">
            <Switch
              value={settings.enabled}
              onValueChange={(v) => patch({ enabled: v })}
              trackColor={{ true: colors.accent, false: colors.line }}
              thumbColor={colors.white}
            />
          </Row>

          <Text style={[type.label, { fontFamily: fonts.sansBold, marginTop: space.md, marginBottom: space.sm }]}>보낼 시각</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
            {HOURS.map((h) => {
              const on = settings.hour === h;
              return (
                <Pressable
                  key={h}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => patch({ hour: h })}
                  style={{
                    paddingHorizontal: space.lg,
                    height: 38,
                    borderRadius: radius.pill,
                    borderWidth: 1,
                    borderColor: on ? colors.ink : colors.line,
                    backgroundColor: on ? colors.ink : colors.white,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: on ? colors.white : colors.ink }}>
                    {h < 12 ? `오전 ${h}시` : `오후 ${h === 12 ? 12 : h - 12}시`}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Row label="이어쓰기 한 줄 질문" sub="마지막 장면과 남긴 말로 만든 질문">
            <Switch
              value={settings.chapter}
              onValueChange={(v) => patch({ chapter: v })}
              disabled={!settings.enabled}
              trackColor={{ true: colors.accent, false: colors.line }}
              thumbColor={colors.white}
            />
          </Row>
          <Row label="완성도 마일스톤" sub="25·50·75%에서 한 번">
            <Switch
              value={settings.milestone}
              onValueChange={(v) => patch({ milestone: v })}
              disabled={!settings.enabled}
              trackColor={{ true: colors.accent, false: colors.line }}
              thumbColor={colors.white}
            />
          </Row>
          <Row label="주간 회고" sub="일요일 저녁, 이번 주 기록">
            <Switch
              value={settings.weekly}
              onValueChange={(v) => patch({ weekly: v })}
              disabled={!settings.enabled}
              trackColor={{ true: colors.accent, false: colors.line }}
              thumbColor={colors.white}
            />
          </Row>

          <ErrorText message={error} />
          {message ? <Text style={[type.small, { marginBottom: space.md }]}>{message}</Text> : null}
          <Button
            variant="secondary"
            label={busy === 'test' ? '보내는 중…' : '테스트 알림 받기'}
            onPress={test}
            loading={busy === 'test'}
          />
          <Text style={[type.small, { marginTop: space.md }]}>
            알림이 안 오면 휴대폰 설정 › 애플리케이션 › 글로 › 알림에서 허용되어 있는지 확인해 주세요.
          </Text>
        </>
      )}

      <Pressable accessibilityRole="button" onPress={() => router.back()} style={{ paddingVertical: space.lg, alignItems: 'center' }}>
        <Text style={[type.small, { textDecorationLine: 'underline' }]}>돌아가기</Text>
      </Pressable>
    </Screen>
  );
}

function Row({ label, sub, children }: { label: string; sub?: string; children: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.white,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.md,
        paddingHorizontal: space.md,
        paddingVertical: space.md,
        marginBottom: space.sm,
      }}
    >
      <View style={{ flex: 1, paddingRight: space.sm }}>
        <Text style={type.label}>{label}</Text>
        {sub ? <Text style={[type.small, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      {children}
    </View>
  );
}
