# 이어쓰기 푸시 알림 — 구성과 남은 빌드 조건

## 지금 서버에 있는 것 (2026-12-08 반영)

- **표**: `push_tokens`(기기별 토큰·시각·종류 설정, 본인만 접근), `notification_queue`(발송 큐·중복 방지 키, 서버 전용)
- **Edge Function `push`** (`verify_jwt: false`)
  - `{mode:'auto'}` — cron이 부름. 시각이 맞는 사람에게 이어쓰기 질문·마일스톤·주간 회고를 만든다.
  - `{mode:'dry'}` — 실제 발송 없이 만들어질 문구와 판단 근거(`explain`)를 돌려준다.
  - `{mode:'test'}` — 로그인한 본인 기기로 테스트 알림 1건.
  - 인증: `x-push-secret: PUSH_CRON_SECRET`(cron) 또는 로그인 토큰(앱).
- **cron**: `glow-push-hourly` — 매시 0분(UTC) = 매시 정각(KST). `pg_cron` + `pg_net`으로 `push`를 호출한다. 비밀값은 Vault(`glow_push_url`, `glow_push_secret`)에 있다.
- **메시지**
  - 이어쓰기: 마지막 장의 끝문장 + 최근 인터뷰 답으로 질문 1개(Gemini, 40자 이내). 6시간 이상 손대지 않았고, 그날 아직 안 보냈을 때만.
  - 마일스톤: 25·50·75%에서 한 번. `42% 완성! 앞으로 N장만 더 쓰면 책 한 권 분량이에요.`
  - 주간 회고: 일요일, 설정한 시각. 지난 7일에 쓴 장이 있을 때만.
- **운영 스위치** (`app_settings`)
  - `push_enabled`: `false`면 cron 발송을 통째로 멈춘다.
  - `push_daily_cap`: 사람당 하루 이어쓰기 알림 수(기본 2).

## 앱 쪽

- `expo-notifications` 추가(`app.json` 플러그인, 알림 아이콘 `assets/notification-icon.png`, versionCode 10).
- 서재 → **알림 설정**: 권한 요청, 시각(오전 8·12·오후 6·8·10), 세 종류 켜고 끄기, 테스트 알림.
- 알림을 누르면 `data.path`의 책 화면으로 이동한다.
- 앱을 열 때는 **이미 권한을 허용한 기기만** 토큰을 조용히 갱신한다(첫 실행에 권한 창을 띄우지 않음).

## ⚠️ 남은 빌드 조건 — Android FCM V1

`expo-notifications`는 네이티브 모듈이라 **OTA 업데이트로는 들어가지 않는다. 새 빌드가 필요하다.**
그리고 Android에서 Expo 푸시 토큰을 받으려면 **FCM V1 자격 증명**이 EAS 프로젝트에 등록되어 있어야 한다. 현재 저장소에는 `google-services.json`이 없고, EAS 자격 증명도 확인되지 않았다. 없으면 앱의 알림 설정에서 “알림을 준비하지 못했어요”로 안내된다(앱은 죽지 않는다).

준비 순서:

1. Firebase 콘솔 → 프로젝트 추가 → Android 앱 등록
   - 패키지 이름: `com.baebae.gyeongheomseojae`
2. 프로젝트 설정 → 서비스 계정 → **새 비공개 키 생성(JSON)** (FCM V1용)
3. EAS에 등록
   ```bash
   cd app
   eas credentials --platform android
   # → production → Push Notifications → FCM V1 → 서비스 계정 JSON 업로드
   ```
4. `google-services.json`은 EAS가 자격 증명으로부터 넣어 준다. 로컬 `expo run:android`로 시험할 때만 `app/google-services.json`에 내려받아 둔다(저장소에 커밋하지 않는다).
5. 새 빌드: `eas build --platform android --profile production`
6. 실제 기기에서 앱 → 서재 → 알림 설정 → **알림 켜기** → **테스트 알림 받기**로 확인.

## 점검 방법

- 서버만 확인(발송 없음):
  ```bash
  curl -s -X POST "https://zmqxjaqiugnsqllqwcps.supabase.co/functions/v1/push" \
    -H "Content-Type: application/json" \
    -H "x-push-secret: $PUSH_CRON_SECRET" \
    -d '{"mode":"dry"}'
  ```
  `messages`(보낼 문구)와 `explain`(사람별 판단: 시각·마지막 장·조용한 시간·오늘 보낸 수)이 나온다.
- cron이 도는지: `select * from cron.job;`, 최근 실행 `select * from cron.job_run_details order by start_time desc limit 10;`
- 발송 기록: `select kind, title, left(body, 40), sent_at, error from notification_queue order by created_at desc limit 20;`

## 비밀값

- `PUSH_CRON_SECRET` — Supabase Edge Function Secrets에 있음. 값은 저장소에 두지 않는다.
- 로컬 사본: `/workspace/.secrets/push-cron-secret` (작업 환경 전용).
