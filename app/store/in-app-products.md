# 글로(GLOW) 인앱 상품 · Play Console 등록표

앱 코드에 박힌 상품 id와 Play Console·RevenueCat에 똑같이 등록해야 하는 값이다.
(`src/lib/purchases.ts`의 `PRODUCT`, `supabase/functions/revenuecat-webhook`의 `BOOK_EXPORT_PRODUCT`)

## 1. 상품

| 상품 id | 유형 | 이름(Play) | 가격 | 설명(Play) |
|---|---|---|---|---|
| `glow_pro_monthly_3000` | 구독(월) | 글로 Pro · 월 구독 | 3,000원 | 모든 책 무제한 PDF·EPUB·표지·투고 + 서재의 모든 책 읽기 |
| `glow_pro_yearly_30000` | 구독(연) | 글로 Pro · 연 구독 | 30,000원 | 월 구독과 같은 혜택, 두 달 무료 |
| `glow_book_export_4900` | 인앱 상품(소모성) | 이 책만 정식 출판 패키지 | 4,900원 | 책 1권의 정식 PDF·EPUB·표지 파일 + 유페이퍼·출판사 투고 |

- 같은 상품 id를 App Store Connect에도 만든다(플랫폼마다 따로 등록, id는 동일).
- `glow_book_export_4900`은 **소모성(consumable)**로 둔다. 책마다 한 번씩 살 수 있어야 하기 때문이다.
- 구독 상품은 하나의 구독 그룹(`glow_pro`)에 월·연을 넣어 업/다운그레이드가 되게 한다.

## 2. RevenueCat

1. 프로젝트 → Products에 위 3개를 플랫폼별로 추가.
2. Entitlement `pro` 를 만들고 월·연 구독 상품을 붙인다(단건 상품은 entitlement 없음).
3. Offering `default` 에 패키지 3개를 넣는다 — `$rc_monthly`, `$rc_annual`, 그리고 **Custom 패키지에 `glow_book_export_4900`**(앱이 `availablePackages`에서 product id로 찾는다).
4. Integrations → Webhooks: `https://zmqxjaqiugnsqllqwcps.supabase.co/functions/v1/revenuecat-webhook`, Authorization 값은 Edge Function secret `REVENUECAT_WEBHOOK_AUTH`와 같게.
5. 앱 빌드 env에 공개 SDK 키(`EXPO_PUBLIC_RC_IOS_KEY`, `EXPO_PUBLIC_RC_ANDROID_KEY`)를 넣는다. 키가 없으면 앱은 "결제 준비 중"으로 표시하고 가격만 보여 준다.

## 3. 결제가 들어오면 DB에서 일어나는 일

- 구독(월·연): 웹훅 → `subscriptions.expires_at` 갱신 → `private.has_active_subscription()` → 모든 책의 `export_access.allowed = true`, 서재 전체 읽기 허용.
- 단건(4,900원): 앱이 결제 직전 `prepare_book_export_purchase(book_id)`로 '구매 의도'를 남긴다 → 웹훅이 `pending_book_purchase_intent`로 그 책을 찾아 `book_unlocks`에 한 줄 넣고 의도를 지운다 → 그 책만 `allowed = true`.

## 4. 테스트

- 결제 상품 등록 전 화면 확인: `preview`·`development` 빌드는 `EXPO_PUBLIC_EXPORT_BYPASS=true` 라서 내보내기 결제 시트에 **'테스트로 열기(결제 없이 확인)'** 가 보인다. `production` 빌드에는 이 스위치가 없다.
- 서버 권한만 따로 확인: `scratch/test-unlock2.mjs`(잠김 → 단건 → Pro 순서로 `export_access` 확인).
