// 가격은 여기 한 곳에서만 바꾼다. 화면 문구·기본 표시가·스토어 상품 id가 모두 이 값을 따른다.
// 상품 id는 Play Console(App Store Connect)에 등록한 id와 반드시 같아야 한다.
// 가격을 바꾸면 상품 id도 바뀌므로, 스토어에 새 상품을 등록하고 RevenueCat 오퍼링에 붙여야 한다.
export const BOOK_EXPORT_PRICE_KRW = 3_900;
export const PRO_MONTHLY_PRICE_KRW = 4_900;

/** 화면에 쓰는 표기: '4,900원' */
export const plainWon = (n: number) => `${n.toLocaleString('ko-KR')}원`;
/** 스토어가 돌려주는 표기와 맞춘 기본값: '₩4,900' */
export const storeWon = (n: number) => `₩${n.toLocaleString('ko-KR')}`;

export const BOOK_EXPORT_PRICE = plainWon(BOOK_EXPORT_PRICE_KRW);
export const PRO_MONTHLY_PRICE = plainWon(PRO_MONTHLY_PRICE_KRW);

export const PRODUCT = {
  proMonthly: `glow_pro_monthly_${PRO_MONTHLY_PRICE_KRW}`,
  bookExport: `glow_book_export_${BOOK_EXPORT_PRICE_KRW}`,
} as const;
