import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../components/ui';
import { useAccess } from '../lib/access';
import { fetchCreationStatus, type CreationStatus } from '../lib/creation';
import { buy, loadPlans, manageSubscription, paymentsReady, PRIVACY_URL, restore, TERMS_URL, type Plan } from '../lib/purchases';
import { colors, space, type } from '../lib/theme';

// 구독 화면: 글로 Pro · 월 3,000원(연 30,000원). 무료는 하루 작품 1개까지, Pro는 무제한.
export default function Subscribe() {
  const { access, reload } = useAccess();
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const [daily, setDaily] = useState<CreationStatus | null>(null);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [pick, setPick] = useState<'monthly' | 'yearly'>('monthly');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadPlans().then(setPlans);
    fetchCreationStatus().then(setDaily);
  }, []);

  const purchase = async () => {
    const plan = plans?.find((p) => p.id === pick);
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const r = await buy(plan);
      if (r === 'done') {
        await reload();
        router.back();
      } else if (r === 'pending') {
        setMessage('결제는 완료됐고 반영 중입니다. 잠시 뒤 다시 열어 주세요.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const doRestore = async () => {
    setBusy(true);
    setError(null);
    try {
      setMessage((await restore()) ? '구독을 복원했습니다.' : '복원할 구독이 없습니다.');
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!plans || !access) return <Screen><Loading /></Screen>;

  if (access.subscribed) {
    return (
      <Screen>
        <Title sub={access.expires_at ? `${new Date(access.expires_at).toLocaleDateString('ko-KR')}까지 이용` : undefined}>
          글로 Pro 구독 중
        </Title>
        <Card>
          <Text style={type.body}>서재의 모든 책을 끝까지 읽을 수 있습니다.</Text>
        </Card>
        <Button variant="secondary" label="구독 관리 · 해지" onPress={manageSubscription} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={[type.brand, { marginBottom: space.sm }]}>GLOW · 글로</Text>
      <Title sub="월 3,000원 · 무료는 하루 1작품, Pro는 무제한">글로 Pro</Title>

      {reason === 'daily' ? (
        <Card style={{ backgroundColor: colors.tint, borderColor: colors.accent }}>
          <Text style={type.label}>오늘 무료 작품을 다 만들었어요</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            글로 Pro는 작품을 무제한으로 만들 수 있어요. 내일 다시 무료로 하나 더 만들 수도 있습니다.
          </Text>
        </Card>
      ) : null}

      <Card>
        <Text style={[type.label, { marginBottom: space.sm }]}>글로 Pro에 포함되는 것</Text>
        <Text style={[type.body, { marginBottom: space.xs }]}>
          · <Text style={{ color: colors.accent, fontFamily: type.label.fontFamily }}>무제한 작품 생성</Text>
          <Text style={{ color: colors.accent }}> (무료는 하루 1회)</Text>
        </Text>
        {['분량·스타일 그대로 쓸 수 있어요', '스타일·장르 전체 열림', 'PDF·EPUB 내보내기 · 투고'].map((line) => (
          <Text key={line} style={[type.body, { marginBottom: space.xs }]}>
            · {line}
          </Text>
        ))}
      </Card>

      <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
        <Text style={type.label}>무료 체험 · 이번 달 {access.free_left}/{access.free_total}권 남음</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          구독하지 않아도 30일마다 책 {access.free_total}권을 끝까지 읽을 수 있고, 모든 책의 1장은 언제나 무료입니다.
        </Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          작품 만들기: 오늘 무료 {daily ? daily.used : 0}/{daily ? daily.limit : 1} 사용 · 구독하면 무제한
        </Text>
      </Card>

      {plans.map((p) => (
        <Pressable key={p.id} onPress={() => setPick(p.id)} accessibilityRole="radio" accessibilityState={{ checked: pick === p.id }}>
          <Card style={pick === p.id ? { borderColor: colors.accent, borderWidth: 2 } : undefined}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={type.heading}>{p.title}</Text>
              <Text style={type.heading}>{p.price}</Text>
            </View>
            <Text style={type.small}>{p.note}</Text>
          </Card>
        </Pressable>
      ))}

      <ErrorText message={error} />
      {message ? <Text style={[type.small, { marginBottom: space.md }]}>{message}</Text> : null}
      <Button
        label={paymentsReady() ? '구독 시작' : '결제 준비 중'}
        onPress={purchase}
        loading={busy}
        disabled={!paymentsReady() || !plans.find((p) => p.id === pick)?.pkg}
      />
      <Button variant="secondary" label="구매 복원" onPress={doRestore} style={{ marginTop: space.md }} disabled={!paymentsReady()} />

      <Text style={[type.small, { marginTop: space.lg }]}>
        구독은 기간이 끝나기 24시간 전까지 해지하지 않으면 같은 가격으로 자동 갱신되며, 결제는 앱스토어·구글플레이 계정으로
        청구됩니다. 해지는 스토어의 구독 관리에서 언제든 할 수 있습니다.
      </Text>
      <View style={{ flexDirection: 'row', marginTop: space.sm }}>
        {TERMS_URL ? (
          <Text onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)} style={[type.small, { textDecorationLine: 'underline', marginRight: space.md }]}>
            이용약관
          </Text>
        ) : null}
        {PRIVACY_URL ? (
          <Text onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)} style={[type.small, { textDecorationLine: 'underline' }]}>
            개인정보 처리방침
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}
