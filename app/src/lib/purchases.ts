// 앱스토어·구글플레이 결제(RevenueCat). 결제 결과는 RevenueCat 웹훅 → Supabase에 저장되고,
// 권한(읽기·내보내기)은 DB가 판단한다. Expo Go에서는 SDK가 미리보기 모드(가짜 응답)로 동작한다.
//
// 상품 (Play Console·App Store Connect에 같은 id로 등록한다)
//   glow_pro_monthly_3000  글로 Pro · 월 3,000원 (구독)
//   glow_pro_yearly_30000  글로 Pro · 연 30,000원 (구독)
//   glow_book_export_4900  이 책만 정식 출판 패키지 · 4,900원 (소모성/비갱신)
// 스토어에 상품이 아직 없으면 가격만 보여 주고 결제 버튼은 '결제 준비 중'이 된다.
import { Platform } from 'react-native';
import Purchases, { type PurchasesPackage } from 'react-native-purchases';
import { fetchAccess } from './access';
import { fetchExportAccess } from './exportAccess';
import { supabase } from './supabase';

const KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_RC_IOS_KEY,
  android: process.env.EXPO_PUBLIC_RC_ANDROID_KEY,
  default: undefined,
});

// 약관·개인정보 처리방침 주소(스토어 심사에서 결제 화면에 꼭 필요). 배포 전에 실제 주소로 바꾼다.
export const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL ?? '';
export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL ?? '';

/** 스토어 상품 id. Play Console·App Store Connect 등록 id와 반드시 같아야 한다. */
export const PRODUCT = {
  proMonthly: 'glow_pro_monthly_3000',
  proYearly: 'glow_pro_yearly_30000',
  bookExport: 'glow_book_export_4900',
} as const;

/**
 * 개발·테스트용 스위치. 스토어 상품이 등록되기 전에도 내보내기 화면을 끝까지 확인할 수 있게
 * 결제 화면에 '테스트로 열기'를 보여 준다. production 빌드에는 넣지 않는다(eas.json preview에만 켠다).
 */
export const EXPORT_TEST_BYPASS = process.env.EXPO_PUBLIC_EXPORT_BYPASS === 'true';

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

export type BookExportProduct = { title: string; price: string; note: string; pkg: PurchasesPackage | null };

/** '이 책만 정식 패키지 4,900원' 상품. 오퍼링 안에서 product id로 찾는다(Play Console 등록 전이면 null). */
export async function loadBookExportProduct(): Promise<BookExportProduct> {
  const fallback: BookExportProduct = { title: '이 책만', price: '₩4,900', note: '1권 · 정식 패키지', pkg: null };
  if (!paymentsReady() || !configuredFor) return fallback;
  try {
    const current = (await Purchases.getOfferings()).current;
    const available = current?.availablePackages ?? [];
    const pkg = available.find((p) => p.product.identifier === PRODUCT.bookExport) ?? null;
    return { ...fallback, pkg, price: pkg?.product.priceString ?? fallback.price };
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

/** 단건 구매 후 그 책의 잠금이 풀릴 때까지 기다린다. */
async function waitForExport(bookId: string, tries = 8): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if ((await fetchExportAccess(bookId))?.allowed) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

const CANCELLED = () => Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR;

export async function buy(plan: Plan): Promise<'done' | 'pending' | 'cancelled'> {
  if (!plan.pkg) throw new Error('결제 준비 중입니다. 스토어 상품 등록 후 열립니다.');
  try {
    await Purchases.purchasePackage(plan.pkg);
  } catch (e) {
    const err = e as { userCancelled?: boolean | null; code?: string };
    if (err.userCancelled || err.code === CANCELLED()) return 'cancelled';
    throw new Error('결제를 마치지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
  return (await waitForAccess()) ? 'done' : 'pending';
}

/**
 * 이 책 한 권 내보내기(4,900원) 결제.
 * 웹훅에는 책 id가 실려 오지 않으므로, 결제 직전에 어느 책인지 DB에 남긴다(pending intent).
 */
export async function buyBookExport(bookId: string): Promise<'done' | 'pending' | 'cancelled'> {
  const product = await loadBookExportProduct();
  if (!product.pkg) throw new Error('결제 준비 중입니다. 스토어 상품 등록 후 열립니다.');
  const { data: prepared, error } = await supabase.rpc('prepare_book_export_purchase', { p_book_id: bookId });
  if (error || prepared === false) throw new Error('이 책의 결제를 준비하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  try {
    await Purchases.purchasePackage(product.pkg);
  } catch (e) {
    const err = e as { userCancelled?: boolean | null; code?: string };
    if (err.userCancelled || err.code === CANCELLED()) return 'cancelled';
    throw new Error('결제를 마치지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
  return (await waitForExport(bookId)) ? 'done' : 'pending';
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
