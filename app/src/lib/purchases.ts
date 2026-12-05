// 앱스토어·구글플레이 구독(RevenueCat). 결제 결과는 RevenueCat 웹훅 → Supabase subscriptions에 저장되고,
// 읽기 권한은 DB가 판단한다. Expo Go에서는 SDK가 미리보기 모드(가짜 응답)로 동작한다.
import { Platform } from 'react-native';
import Purchases, { type PurchasesPackage } from 'react-native-purchases';
import { fetchAccess } from './access';

const KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_RC_IOS_KEY,
  android: process.env.EXPO_PUBLIC_RC_ANDROID_KEY,
  default: undefined,
});

// 약관·개인정보 처리방침 주소(스토어 심사에서 결제 화면에 꼭 필요). 배포 전에 실제 주소로 바꾼다.
export const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL ?? '';
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL ?? '';

let configuredFor: string | null = null;

export const paymentsReady = () => !!KEY && Platform.OS !== 'web';

/** 로그인한 사용자 id로 RevenueCat을 연결한다(웹훅의 app_user_id = Supabase 사용자 id). */
export async function initPurchases(userId: string | null) {
  if (!paymentsReady()) return;
  try {
    if (!configuredFor && userId) {
      Purchases.configure({ apiKey: KEY!, appUserID: userId });
      configuredFor = userId;
    } else if (configuredFor && userId && configuredFor !== userId) {
      await Purchases.logIn(userId);
      configuredFor = userId;
    } else if (configuredFor && !userId) {
      await Purchases.logOut().catch(() => undefined);
      configuredFor = null;
    }
  } catch (e) {
    console.warn('purchases init', e);
  }
}

export type Plan = { id: 'monthly' | 'yearly'; title: string; price: string; note: string; pkg: PurchasesPackage | null };

/** 스토어에 등록된 상품 가격을 받아 온다. 아직 등록 전이면 기본 표시 가격만 보여 준다. */
export async function loadPlans(): Promise<Plan[]> {
  const fallback: Plan[] = [
    { id: 'monthly', title: '월 구독', price: '₩3,000', note: '매달 자동 갱신', pkg: null },
    { id: 'yearly', title: '연 구독', price: '₩30,000', note: '두 달 무료 · 매년 자동 갱신', pkg: null },
  ];
  if (!paymentsReady() || !configuredFor) return fallback;
  try {
    const current = (await Purchases.getOfferings()).current;
    if (!current) return fallback;
    return [
      { ...fallback[0], pkg: current.monthly, price: current.monthly?.product.priceString ?? fallback[0].price },
      { ...fallback[1], pkg: current.annual, price: current.annual?.product.priceString ?? fallback[1].price },
    ];
  } catch {
    return fallback;
  }
}

/** 구매 후 웹훅이 DB에 반영될 때까지 잠깐 기다린다(보통 몇 초). */
async function waitForAccess(tries = 8): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const a = await fetchAccess();
    if (a?.subscribed) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

export async function buy(plan: Plan): Promise<'done' | 'pending' | 'cancelled'> {
  if (!plan.pkg) throw new Error('결제 준비 중입니다. 스토어 상품 등록 후 열립니다.');
  try {
    await Purchases.purchasePackage(plan.pkg);
  } catch (e) {
    const err = e as { userCancelled?: boolean | null; code?: string };
    if (err.userCancelled || err.code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelled';
    throw new Error('결제를 마치지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
  return (await waitForAccess()) ? 'done' : 'pending';
}

export async function restore(): Promise<boolean> {
  if (!paymentsReady() || !configuredFor) throw new Error('결제 준비 중입니다.');
  await Purchases.restorePurchases();
  return waitForAccess(4);
}

export async function manageSubscription() {
  if (!paymentsReady() || !configuredFor) return;
  await Purchases.showManageSubscriptions().catch(() => undefined);
}
