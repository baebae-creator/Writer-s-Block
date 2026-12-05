# 경험서재 앱

## 목적
경험으로 짧은 책을 만들고(저자가 쓰고 AI는 저자 문체에 맞춰 돕는다) 서재에서 읽는 앱.
구독 월 3,000원 / 연 30,000원(읽기). 음성(TTS) 기능은 넣지 않는다.

## 스택
- Expo SDK 58, Expo Router (라우트는 src/app/), TypeScript strict
- Supabase: 인증, Postgres(RLS), Storage(covers 버킷). 마이그레이션은 supabase/migrations/
- 집필 엔진 원본: 상위 폴더의 출판 MCP(src/book_publisher_mcp). 문체 규칙·장르 정의를 맞춘다.

## 폴더
- src/app/        화면(라우트). (tabs) = 서재·만들기·내 책장, book/[id]/ = 책 만들기 단계
- src/components/ 공용 UI
- src/lib/        supabase 클라이언트, 테마, 장르, 문체 라이브러리, AI 기록

## 규칙
- 패키지는 `npx expo install`로만 추가한다. Expo API는 v58 문서를 확인하고 쓴다.
- 작업 끝에 `npx tsc --noEmit`, `npx expo lint`를 통과시킨다.
- 색·폰트는 src/lib/theme.ts만 쓴다(Figma '경험서재 MVP 화면'과 같은 값).
- AI가 만든 결과물은 반드시 src/lib/style.ts의 logGeneration으로 기록하고, 저자 반응은 updateOutcome으로 남긴다.

- 새 테이블·뷰를 만들면 마이그레이션에 grant를 함께 쓴다. 이 프로젝트는 API 권한이 자동으로 붙지 않는다(0010_api_grants.sql 참고).
- 저자 문장 비율(chapters.author_retention → books.author_share)은 서버 트리거가 ai_generations 기록으로 계산한다. 앱이 보내는 값은 덮어쓴다(0017).
- 읽기 권한(구독·무료 체험권·1장 미리보기)은 앱이 아니라 DB(RLS)가 판단한다. 앱은 public.reading_access()로 상태만 보여 준다.

## 금지
- service_role 키를 앱 코드나 .env에 넣지 않는다(공개 키만).
- 참고 작가 원문을 저장·표시하지 않는다. 작가는 기법 태그로만 쓴다. "○○처럼 써 줘" 프롬프트 금지.
- AI가 저자 대신 책을 다 써 주는 흐름을 기본값으로 만들지 않는다(기본 도움 단계는 coach).
- 스토어 제출·유료 리소스 생성은 사용자 확인 없이 하지 않는다.
