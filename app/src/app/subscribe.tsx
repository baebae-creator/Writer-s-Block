import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, ErrorText, Loading, Screen, Title } from '../components/ui';
import { useAccess } from '../lib/access';
import { BOOK_EXPORT_PRICE, PRO_MONTHLY_PRICE } from '../lib/exportAccess';
import {
  buy,
  buyBookExport,
  loadBookExportProduct,
  loadPlans,
  manageSubscription,
  paymentsReady,
  PRIVACY_URL,
  restore,
  TERMS_URL,
  type BookExportProduct,
  type Plan,
} from '../lib/purchases';
import { colors, fonts, radius, space, type } from '../lib/theme';

// 결제 화면. 글 쓰기·읽기는 무료이고, 돈을 받는 곳은 '정식 출판(내보내기)'이다.
//   ① 이 책만 정식 패키지 4,900원   ② 글로 Pro 월 3,000원(모든 책 무제한 + 서재 모든 책 읽기)
type Pick = 'single' | 'monthly' | 'yearly';

export default function Subscribe() {
  const { access, reload } = useAccess();
  const { reason, bookId, pick: pickParam } = useLocalSearchParams<{ reason?: string; bookId?: string; pick?: string }>();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [single, setSingle] = useState<BookExportProduct | null>(null);
  const [pick, setPick] = useState<Pick>(pickParam === 'single' ? 'single' : pickParam === 'yearly' ? 'yearly' : 'monthly');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadPlans().then(setPlans);
    loadBookExportProduct().then(setSingle);
  }, []);

  const plan = plans?.find((p) => (pick === 'single' ? false : p.id === pick)) ?? null;
  const singleReady = !!single?.pkg;

  const purchase = async () => {
    setError(null);
    setMessage(null);
    // ① 이 책만(단건)
    if (pick === 'single') {
      if (!bookId) {
        setError('책을 다시 열어 결제해 주세요.');
        return;
      }
      setBusy(true);
      try {
        const r = await buyBookExport(bookId);
        if (r === 'done') {
          await reload();
          router.back();
        } else if (r === 'pending') {
          setMessage('결제는 끝났고 권한을 반영하는 중이에요. 잠시 뒤 내보내기를 다시 눌러 주세요.');
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    // ② 글로 Pro(구독)
    if (!plan) return;
    setBusy(true);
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

  if (!plans || !access || !single) return <Screen><Loading /></Screen>;

  if (access.subscribed) {
    return (
      <Screen>
        <Title sub={access.expires_at ? `${new Date(access.expires_at).toLocaleDateString('ko-KR')}까지 이용` : undefined}>
          글로 Pro 구독 중
        </Title>
        <Card>
          <Text style={type.body}>서재의 모든 책을 끝까지 읽고, 모든 책을 정식 패키지로 내보낼 수 있습니다.</Text>
        </Card>
        <Button variant="secondary" label="구독 관리 · 해지" onPress={manageSubscription} />
      </Screen>
    );
  }

  const proPrice = pick === 'yearly' ? (plans.find((p) => p.id === 'yearly')?.price ?? '₩30,000') : (plans.find((p) => p.id === 'monthly')?.price ?? '₩3,000');
  const buyLabel =
    pick === 'single'
      ? paymentsReady() && singleReady
        ? `이 책만 결제 · ${single.price}`
        : '결제 준비 중'
      : paymentsReady() && plan?.pkg
        ? `글로 Pro 시작 · ${proPrice}`
        : '결제 준비 중';

  return (
    <Screen>
      <Text style={[type.brand, { marginBottom: space.sm }]}>GLOW · 글로</Text>
      <Title sub="글 쓰기·읽기는 무료 · 내보낼 때만 결제">정식 출판</Title>

      {reason === 'export' ? (
        <Card style={{ backgroundColor: colors.tint, borderColor: colors.accent }}>
          <Text style={type.label}>이 책을 내보내려면 하나만 고르면 돼요</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            이 책 한 권만 열거나, 글로 Pro로 모든 책을 계속 내보낼 수 있어요.
          </Text>
        </Card>
      ) : null}

      {/* 두 선택지를 나란히 */}
      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
        <PickCard
          on={pick === 'single'}
          label="이 책만"
          price={BOOK_EXPORT_PRICE}
          note="1권 · 정식 패키지"
          onPress={() => setPick('single')}
        />
        <PickCard
          on={pick !== 'single'}
          label="글로 Pro"
          price={`월 ${PRO_MONTHLY_PRICE}`}
          note="모든 책 무제한"
          badge="추천"
          onPress={() => setPick(pick === 'single' ? 'monthly' : pick)}
        />
      </View>

      {pick !== 'single' ? (
        <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
          <PriceChip on={pick === 'monthly'} label="월 3,000원" onPress={() => setPick('monthly')} />
          <PriceChip on={pick === 'yearly'} label="연 30,000원 · 두 달 무료" onPress={() => setPick('yearly')} />
        </View>
      ) : null}

      <Card>
        <Text style={[type.label, { marginBottom: space.sm }]}>
          {pick === 'single' ? '이 책만 패키지에 들어가는 것' : '글로 Pro에 들어가는 것'}
        </Text>
        {(pick === 'single'
          ? ['이 책 1권의 정식 PDF·EPUB·표지 파일', '유페이퍼 올리기용 책 정보·EPUB', '출판사 투고 메일 주소·본문 자동 작성']
          : ['모든 책 무제한 PDF·EPUB·표지·투고', '서재의 모든 책 끝까지 읽기', '새 작품 무제한 만들기']
        ).map((line) => (
          <Text key={line} style={[type.body, { marginBottom: space.xs }]}>
            · {line}
          </Text>
        ))}
      </Card>

      <Card style={{ backgroundColor: colors.tint, borderColor: colors.tint }}>
        <Text style={type.label}>읽기는 이렇게 무료</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>
          내가 쓴 책은 언제나 무료로 끝까지 읽을 수 있어요. 다른 사람이 공개한 책도 모든 책의 1장은 무료이고,
          30일마다 책 {access.free_total}권까지는 무료 체험으로 끝까지 읽을 수 있어요(이번 달 {access.free_left}/{access.free_total}권 남음).
        </Text>
      </Card>

      <ErrorText message={error} />
      {message ? <Text style={[type.small, { marginBottom: space.md }]}>{message}</Text> : null}
      <Button label={buyLabel} onPress={purchase} loading={busy} disabled={!paymentsReady() || (pick === 'single' ? !singleReady : !plan?.pkg)} />
      <Button variant="secondary" label="구매 복원" onPress={doRestore} style={{ marginTop: space.md }} disabled={!paymentsReady()} />

      <Text style={[type.small, { marginTop: space.lg }]}>
        {pick === 'single'
          ? '이 책만 패키지는 한 권에 한 번 결제합니다(구독 아님). 결제는 구글플레이·앱스토어 계정으로 청구됩니다.'
          : '구독은 기간이 끝나기 24시간 전까지 해지하지 않으면 같은 가격으로 자동 갱신되며, 결제는 앱스토어·구글플레이 계정으로 청구됩니다. 해지는 스토어의 구독 관리에서 언제든 할 수 있습니다.'}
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

function PickCard({
  on,
  label,
  price,
  note,
  badge,
  onPress,
}: {
  on: boolean;
  label: string;
  price: string;
  note: string;
  badge?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        borderWidth: on ? 2 : 1,
        borderColor: on ? colors.accent : colors.line,
        backgroundColor: on ? colors.tint : colors.white,
        borderRadius: radius.lg,
        paddingVertical: space.md,
        paddingHorizontal: space.md,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontFamily: fonts.sansBold, fontSize: 13, color: colors.ink }}>{label}</Text>
        {badge ? (
          <Text style={{ fontFamily: fonts.sansBold, fontSize: 10, color: colors.white, backgroundColor: colors.accent, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill }}>
            {badge}
          </Text>
        ) : null}
      </View>
      <Text style={{ fontFamily: fonts.serif, fontSize: 16, color: on ? colors.accent : colors.ink, marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>
        {price}
      </Text>
      <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.muted, marginTop: 2 }} numberOfLines={1}>
        {note}
      </Text>
    </Pressable>
  );
}

function PriceChip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 36,
        paddingVertical: space.sm,
        paddingHorizontal: space.sm,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: on ? colors.accent : colors.line,
        backgroundColor: on ? colors.tint : colors.white,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12, lineHeight: 16, textAlign: 'center', color: on ? colors.accent : colors.muted }}>
        {label}
      </Text>
    </Pressable>
  );
}
