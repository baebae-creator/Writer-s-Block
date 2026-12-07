# 글로(GLOW) 인앱 상품 · Play Console 등록표

앱 코드에 박힌 상품 id와 Play Console·RevenueCat에 똑같이 등록해야 하는 값이다.
가격·상품 id는 `src/lib/pricing.ts` 한 곳에서 만든다(`PRODUCT`). 웹훅의 단건 상품 id는
`supabase/functions/revenuecat-webhook`의 `BOOK_EXPORT_PRODUCT`와 같아야 한다(접두사 `glow_book_export_`로도 판별한다).

## 0. 현재 상태 (2026-12-07)

- Play Console에 상품이 **아직 0개**다. 서비스 계정으로 생성을 시도했지만 개발자 계정에 **결제 프로필(판매자 등록)이 없어** 400으로 막혔다. 결제 프로필 등록 후 `scratch/glow_create_products.py`를 실행하면 두 상품이 만들어진다.
- RevenueCat 계정/프로젝트와 공개 SDK 키(`EXPO_PUBLIC_RC_ANDROID_KEY` 등)가 아직 없다. 그때까지 앱은 "결제 준비 중"으로 표시된다.

## 1. 상품 (2026-12-07 확정가)

| 상품 id | 유형 | 이름(Play) | 가격 | 설명(Play) |
|---|---|---|---|---|
| `glow_pro_monthly_4900` | 구독(월) | 글로 Pro · 월 구독 | 4,900원 | 모든 책 무제한 PDF·EPUB·표지·투고 + 서재의 모든 책 읽기 |
| `glow_book_export_3900` | 인앱 상품(소모성) | 이 책만 정식 출판 패키지 | 3,900원 | 책 1권의 정식 PDF·EPUB·표지 파일 + 유페이퍼·출판사 투고 |

- 같은 상품 id를 App Store Connect에도 만든다(플랫폼마다 따로 등록, id는 동일).
- `glow_book_export_3900`은 **소모성(consumable)**로 둔다. 책마다 한 번씩 살 수 있어야 하기 때문이다.
- 구독은 **월 4,900원 단일 상품**이다. 연 구독은 두지 않는다(가격을 바꾸면 상품 id도 새로 만든다).
- "첫 달 1,500원" 같은 프로모션은 앱 정가를 낮추지 않고 **Play Console → 구독 → 기본 플랜 → Intro Offer(첫 결제 할인)**로 건다. 앱 화면·스토어 문구는 정가 4,900원 / 단건 3,900원만 표기한다.
- 이전에 등록했던 `glow_pro_monthly_3000`·`glow_pro_yearly_30000`·`glow_book_export_4900` 상품이 있으면
  삭제하지 말고 비활성화만 한다. 웹훅은 구독 상품 id와 무관하게 상태를 갱신하므로 기존 구독자는 만료까지 유지된다.

## 2. RevenueCat

1. 프로젝트 → Products에 위 2개를 플랫폼별로 추가.
2. Entitlement `pro` 를 만들고 월 구독 상품을 붙인다(단건 상품은 entitlement 없음).
3. Offering `default` 에 패키지를 넣는다 — `$rc_monthly`, 그리고 **Custom 패키지에 `glow_book_export_3900`**(앱이 `availablePackages`에서 product id로 찾는다).
4. Integrations → Webhooks: `https://zmqxjaqiugnsqllqwcps.supabase.co/functions/v1/revenuecat-webhook`, Authorization 값은 Edge Function secret `REVENUECAT_WEBHOOK_AUTH`와 같게.
5. 앱 빌드 env에 공개 SDK 키(`EXPO_PUBLIC_RC_IOS_KEY`, `EXPO_PUBLIC_RC_ANDROID_KEY`)를 넣는다. 키가 없으면 앱은 "결제 준비 중"으로 표시하고 가격만 보여 준다.

## 3. 결제가 들어오면 DB에서 일어나는 일

- 구독(월): 웹훅 → `subscriptions.expires_at` 갱신 → `private.has_active_subscription()` → 모든 책의 `export_access.allowed = true`, 서재 전체 읽기 허용.
- 단건(3,900원): 앱이 결제 직전 `prepare_book_export_purchase(book_id)`로 '구매 의도'를 남긴다(마이그레이션 `0021_export_price_3900.sql`) → 웹훅이 `pending_book_purchase_intent`로 그 책을 찾아 `book_unlocks`에 한 줄 넣고 의도를 지운다 → 그 책만 `allowed = true`.

## 4. 테스트

- 결제 상품 등록 전 화면 확인: `preview` 빌드는 `EXPO_PUBLIC_EXPORT_BYPASS=true` 라서 내보내기 결제 시트에 **'테스트로 열기(결제 없이 확인)'** 가 보인다. `production` 빌드에는 이 스위치가 없다.
- 서버 권한만 따로 확인: `scratch/test-unlock2.mjs`(잠김 → 단건 → Pro 순서로 `export_access` 확인).
