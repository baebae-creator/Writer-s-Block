# 카카오 · 페이스북 로그인 연결 안내 (글로 GLOW)

앱 코드는 이미 세 제공자(구글·카카오·페이스북)를 지원한다. 남은 일은 **제공자 콘솔에서 앱을 만들고
키를 Supabase Auth에 넣는 것**이다. 키를 넣기 전까지 카카오·페이스북 버튼은 "로그인이 아직 준비되지
않았어요"로 끝난다.

## 0. 공통 값 (모든 콘솔에 그대로 넣는다)

| 항목 | 값 |
|---|---|
| Supabase 프로젝트 | `zmqxjaqiugnsqllqwcps` (`https://zmqxjaqiugnsqllqwcps.supabase.co`) |
| **제공자 콜백(리디렉션) URI** | `https://zmqxjaqiugnsqllqwcps.supabase.co/auth/v1/callback` |
| 앱으로 돌아오는 주소 | `gyeongheom://auth/callback` (Supabase URL Configuration에 이미 있음) |
| 앱 스킴 | `gyeongheom` |

Supabase Auth → URL Configuration의 Redirect URLs에는 `gyeongheom://**`와
`gyeongheom://auth/callback`이 이미 등록되어 있다(확인 완료, 2026-12-07).
`security_manual_linking_enabled`(계정 연결 허용)도 켜져 있다.

## 1. 카카오

1. https://developers.kakao.com → 내 애플리케이션 → **애플리케이션 추가하기**
   - 앱 이름: `글로 (GLOW)`, 사업자명: 개인 이름 또는 상호
2. **앱 키**에서 **REST API 키**를 복사한다. (JavaScript 키가 아니다)
3. **카카오 로그인 → 일반**에서 **카카오 로그인 사용**을 `ON`으로 바꾼다.
4. **카카오 로그인 → Redirect URI**에 위 콜백 URI를 등록한다.
5. **카카오 로그인 → 동의항목**
   - `닉네임`(profile_nickname), `프로필 사진`(profile_image): 사용
   - `카카오계정(이메일)`(account_email): **비즈 앱 전환 + 검수**가 필요하다.
     개인 앱 상태에서는 이 항목을 켤 수 없으므로, Supabase에서 이메일을 필수로 받지 않게 한다
     (아래 4번의 `external_kakao_email_optional = true`).
6. **보안 → Client Secret**을 `사용함`으로 바꾸고 코드를 복사한다(카카오 로그인용).
7. Supabase → Authentication → Providers → **Kakao**를 켜고 넣는다.
   - Client ID: REST API 키
   - Client Secret: 6번의 코드

## 2. 페이스북

1. https://developers.facebook.com → 내 앱 → **앱 만들기**
   - 사용 사례: **"Facebook 로그인으로 사용자 인증"**
2. **Facebook 로그인 → 설정 → 유효한 OAuth 리디렉션 URI**에 위 콜백 URI를 넣는다.
3. **앱 설정 → 기본 설정**에서 **앱 ID / 앱 시크릿 코드**를 복사한다.
4. Supabase → Authentication → Providers → **Facebook**을 켜고 넣는다.
   - Client ID: 앱 ID
   - Client Secret: 앱 시크릿 코드
   - 권한은 `email`, `public_profile`만 쓴다(검수 없이 사용 가능한 기본 권한).
5. 출시 전 **앱을 라이브 모드**로 바꾸고, 개인정보 처리방침 URL
   (`https://book-publisher-mcp.onrender.com/legal/privacy`)과 데이터 삭제 안내 URL
   (`https://book-publisher-mcp.onrender.com/legal/delete-account`)을 넣는다.
   개발 모드에서는 앱 역할에 등록한 테스터만 로그인된다.

## 3. 앱 쪽에서 확인할 것

- 로그인 화면: 구글·카카오·페이스북 버튼이 모두 있다(`src/app/sign-in.tsx`).
- 익명으로 시작한 사용자는 **내 책장 → 지금은 익명 계정이에요** 카드에서 세 제공자 중 하나를 골라
  계정을 연결한다(`src/app/(tabs)/shelf.tsx`). 연결해도 사용자 id가 그대로라 만든 책이 남는다.
- 앱이 꺼진 상태에서 링크로 돌아오는 경우는 `src/app/auth/callback.tsx`가 세션을 만든다.
- 딥링크 복귀 주소는 `src/lib/socialAuth.ts`의 `socialRedirectTo`가 만든다(`gyeongheom://auth/callback`).

## 4. Supabase 설정 (키를 넣은 뒤)

Management API로 한 번에 바꿀 수 있다.

```bash
TOKEN=$(cat /workspace/.secrets/supabase-token)
curl -X PATCH "https://api.supabase.com/v1/projects/zmqxjaqiugnsqllqwcps/config/auth" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
    "external_kakao_enabled": true,
    "external_kakao_client_id": "<REST API 키>",
    "external_kakao_secret": "<Client Secret 코드>",
    "external_kakao_email_optional": true,
    "external_facebook_enabled": true,
    "external_facebook_client_id": "<앱 ID>",
    "external_facebook_secret": "<앱 시크릿 코드>"
  }'
```

대시보드에서 바꾼다면 Authentication → Sign In / Providers에서 같은 값을 넣고 켜면 된다.

## 5. 확인

1. 카카오·페이스북 각각 앱(또는 개발 빌드)에서 로그인 → 권한 동의 → 앱으로 돌아오면 로그인 완료.
2. 실패하면 Supabase → Authentication → Logs에서 `provider`, `error`를 확인한다.
   - `Provider is not enabled` → Supabase에서 해당 제공자가 꺼져 있음.
   - `KOE205` / `account_email` → 카카오 동의항목에 이메일이 없는데 Supabase가 이메일을 요구함
     (`external_kakao_email_optional = true`).
   - `redirect_uri_mismatch` → 콘솔에 넣은 콜백 URI가 위 값과 다름.
