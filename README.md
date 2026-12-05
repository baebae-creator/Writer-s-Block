# 출판 MCP (book-publisher-mcp)

내 경험 하나로 책 한 권을 끝까지 만드는 MCP 서버입니다. 이 서버를 Claude에 연결하면 아래 과정을 대화로 진행할 수 있습니다.

1. 책 유형 고르기
2. 경험 인터뷰
3. 원고 쓰기
4. 표지 만들기
5. PDF·EPUB 파일 만들기
6. 유통·투고 준비
7. 마케팅 자료 만들기
8. 공개 서재에 올리기

```
경험 → 인터뷰 → 소재 카드 → 목차 → 원고 → 검토 → 표지 → PDF·EPUB → 유통·투고 → 마케팅 → 공개 서재
```

**원칙: 저자가 쓰고, AI는 저자 문체에 맞춰 돕습니다.** AI가 책을 대신 써 주는 도구가 아닙니다.

**역할 분담**
- **저자:** 문장을 씁니다.
- **Claude:** 질문하고, 소재를 정리하고, 저자 문체에 맞춰 돕습니다. 얼마나 도울지는 저자가 고릅니다.
- **이 서버:** 나머지를 맡습니다.
  - 장르별 방법론과 질문을 제공합니다.
  - 모든 재료와 원고를 저장합니다.
  - 실제 파일(표지, PDF, EPUB, 카드뉴스)을 만듭니다.
  - 공개 서재를 운영합니다.

---

## 1. 책 유형(케이스)

| genre | 이름 | 세부 케이스 | 권장 분량 |
|---|---|---|---|
| novel | 소설 | 자전적 소설 / 장편 / 단편집 | 10만~26만 자 |
| essay | 수필·에세이 | 생활 / 직업 / 위로 / 포토에세이 | 9만~14만 자 |
| poetry | 시집 | 서정시 / 서사시 / 산문시 | 시 50~70편 |
| philosophy | 철학·사유 | 삶의 철학 / 잠언집 / 대화편 | 10만~16만 자 |
| memoir | 회고록·자서전 | 자서전 / 시기 회고록 / 가족사 | 12만~20만 자 |
| practical | 실용·노하우 | 투자·경제 / 자기계발 / 직업 | 10만~16만 자 |
| travel | 여행기·체류기 | 여정형 / 체류형 / 가이드형 | 8만~14만 자 |
| children | 동화·그림책 | 그림책 / 동화 | 그림책 2천 자 내외 |
| screenplay | 시나리오·대본 | 숏폼 / 웹드라마 / 단편 / 장편 | 숏폼 1.5만~4만 자 |

장르마다 다음 네 가지가 따로 들어 있습니다.
- 구성 템플릿: 예를 들어 소설은 3막·영웅의 여정, 에세이는 주제별·계절별·시간순
- 문체 가이드
- 장르 전용 인터뷰 질문
- 검토 체크리스트

## 1-2. 저자 문체 지키기

| 무엇 | 하는 일 | 이유 |
|---|---|---|
| 문체 프로필 `analyze_voice` | 인터뷰 답변과 저자가 직접 쓴 글로 평균 문장 길이, 종결어미(~다/~요/~니다), 1인칭, 쉼표·질문 비율, 자주 쓰는 표현, 본보기 문장을 뽑아 규칙으로 만듦 | AI가 도울 때 저자처럼 쓰게 하는 기준 |
| 도움 단계 `set_assist_level` | **coach**(기본: 질문·방향만) / **continue**(다음 1~2문단 제안) / **polish**(최소 수정) / **draft**(원할 때만 초안) | 저자가 쓰는 비중을 저자가 정함 |
| 출처 기록 `save_chapter(source=…)` | author / ai_polish / ai_assisted / ai_draft를 반드시 적음 | 누가 썼는지 정직하게 남김 |
| 저자 문장 유지율 | 최종 원고 중 저자가 쓴 문장에서 온 비율을 문장 단위로 계산해서 공개 서재에 표시 | '경험 인증 책'의 근거 |
| 문체 지킴이 `check_voice` | 저자 문체와 다른 문장, 'AI 같은 표현'(여정, 진정한, 돌이켜보면…)을 찾아 저자가 고치게 함 | 개성 없는 AI 문장이 섞이는 것을 막음 |

## 1-3. 시나리오와 영상 연결

- **시나리오 장르(`screenplay`):** 숏폼 드라마, 웹드라마, 단편영화, 장편영화
- **표기법**
  - 씬 머리: `S#1. 장소 / 시간`
  - 대사: `인물: (연기 지시) 대사`
  - 내레이션: `NA:`
  - 전환: `CUT TO.`
- **결과물:** PDF와 EPUB이 대본 형식으로 조판됩니다(씬 머리 강조, 인물·대사 정렬). 검토할 때 씬 수, 인물별 대사 수, 예상 러닝타임도 함께 나옵니다.
- **`build_storyboard`: 원고에서 콘티를 만듭니다**
  - 시나리오: 씬마다 설정 컷 → 행동 컷 → 대사 클로즈업을 뽑습니다.
  - 책: 소재 카드의 장면으로 북트레일러 컷을 만듭니다.
  - 컷마다 담기는 것: 이미지 프롬프트, 영상(움직임) 프롬프트, 자막·내레이션, 길이
  - 인물 레퍼런스: 모든 컷에서 같은 얼굴이 나오게 하는 기준 이미지 프롬프트도 줍니다.
  - 파일: 콘티 PDF(9:16 / 16:9 프레임), CSV, MD
- **`save_storyboard` / `update_shot`:** 다듬은 프롬프트를 저장하고, 이미지·영상 생성 도구(Higgsfield 등)로 만든 결과 URL을 컷마다 기록합니다. 이미지는 콘티 PDF에 썸네일로 들어가고, 진행률도 함께 관리됩니다.

## 1-4. 문체 라이브러리와 결과물 데이터

- **참고 작가 문체 카드**: 9개 장르에 장르마다 국내 50명 + 해외 50명씩 둡니다. 순위는 100점 기준으로 매깁니다.
  - 배점: 문학사 평가 30, 교과서·교육과정 20, 판매·독자 규모 20, 영향력·지속성 15, 문체 학습 가치 15.
  - 순위는 국내와 해외를 따로 매깁니다.
  - 원본 데이터는 경험서재 Supabase에 있고, MCP가 하루 단위로 받아 와 캐시합니다.
- **원문은 저장하지 않습니다**: 카드에는 기법 태그와 설명만 들어 있습니다. 참고 작가는 기법만 빌리며, "○○처럼 써 줘" 같은 모방은 하지 않습니다.
- **장르별 문체 프롬프트**: 시스템 기본 프롬프트 9개가 있고, 직접 만든 프롬프트도 쓸 수 있습니다. 같은 제목으로 다시 저장하면 버전이 하나 올라갑니다.
  - 사용 흐름: `set_project_style`로 책에 적용하면 `get_writing_brief`의 `style` 항목에 들어갑니다.
- **결과물 데이터**: AI가 만든 제안·수정안·초안을 `record_generation`으로 기록합니다.
  - 저자가 채택했는지, 고쳤는지, 버렸는지와 최종본, 평점은 `update_generation_outcome`으로 남깁니다.
  - `style_prompt_stats`로 프롬프트별 채택률과 저자 몫을 비교할 수 있습니다.
  - 기록은 `<BOOK_MCP_HOME>/style/generations.jsonl`에 쌓입니다.

## 1-5. 경험서재 앱 연동: PDF·EPUB 만들기 (`POST /api/export`)

- **무엇:** 경험서재 앱(Supabase)에 저장된 책을 출판 MCP 엔진으로 표지 PNG·PDF·EPUB으로 만듭니다.
- **보관:** 만든 파일은 저자 전용 비공개 저장소(`exports/<사용자 id>/<책 id>/`)에 올리고, 1시간짜리 링크를 돌려줍니다.
- **권한:** 앱의 로그인 토큰으로만 동작합니다. 비밀 키 없이 RLS가 그대로 적용되어, 저자 본인만 자기 책의 파일을 만들 수 있습니다.
- **요청 예시:**
  - 헤더: `Authorization: Bearer <앱 로그인 토큰>`
  - 본문: `{"book_id": "...", "formats": ["pdf","epub","cover"], "trim": "ebook"}`
- **앱 설정:** 앱의 `.env`에 `EXPO_PUBLIC_EXPORT_URL=https://<배포 주소>`를 넣습니다.
- **테스트:** `python tests/test_cloud_export.py`

## 1-6. 경험서재 공개 문서 (`/legal/privacy`, `/legal/terms`, `/legal/delete-account`)

스토어 등록에 필요한 개인정보 처리방침·이용약관·계정 삭제 안내를 웹 페이지로 보여 줍니다. 원본은 `src/book_publisher_mcp/legal/*.md`이고, 운영자 이름과 연락처는 환경 변수 `LEGAL_OWNER_NAME`, `LEGAL_CONTACT_EMAIL`로 채웁니다.

## 1-7. 경험서재 로그인 보조 페이지 (`/auth/confirmed`, `/auth/reset`)

가입 확인 메일과 비밀번호 재설정 메일의 링크가 열리는 페이지입니다. Supabase 대시보드 → Authentication → URL Configuration의 Redirect URLs에 `https://<배포 주소>/auth/*`를 추가하세요.

## 2. 도구 41개

| 단계 | 도구 | 하는 일 |
|---|---|---|
| 시작 | `list_book_types` | 책 유형과 케이스를 비교해서 보여 줌 |
| | `create_book_project` | 프로젝트 생성(장르, 가제, 저자, 독자, 핵심 메시지) |
| | `get_project_status` | 진행률과 **다음에 할 일** 안내 |
| | `update_book_info` | 제목·부제·저자 소개·ISBN·가격·출간일 수정 |
| 경험 끄집어내기 | `get_interview_questions` | 질문을 2~3개씩 제공(원점→장면→감정→의미→보편화→장르) |
| | `save_interview_answers` | 답을 말투 그대로 저장(저자 목소리 재료), 꼬리 질문도 저장 |
| 발전시키기 | `get_material_extraction_guide` | 답변 전체와 소재 카드 추출 방법 |
| | `save_material_cards` | 장면·인물·감정·통찰·말·사물·사실 카드 저장, 부족한 소재 알림 |
| | `suggest_structures` | 장르 템플릿 + 소재 목록 → 목차안 설계 |
| | `save_outline` | 목차 저장(장마다 소재 배정, 장당 목표 분량 자동 계산) |
| 문체 | `analyze_voice` / `set_assist_level` / `check_voice` | 문체 프로필, 도움 단계 선택, 문체 이탈·AI 같은 표현 검사 |
| 원고 | `get_writing_brief` | 모드별(코치·이어쓰기·다듬기·초안) 도움 지침 + 소재 + 문체 규칙 + 저자 초고 |
| | `save_chapter` / `get_manuscript` | 원고 저장(출처 필수, 저자 문장 유지율 계산)과 읽기 |
| | `review_manuscript` | 글자수·원고지 매수·예상 쪽수, 긴 문장, 반복어, 상투어, 장르 체크리스트 |
| 표지 | `design_cover` | 6가지 스타일 표지와 AI 이미지 프롬프트 3안(아래 설명) |
| 파일 | `build_book_files` | 판형별 내지 PDF와 EPUB 3(아래 설명) |
| 유통·투고 | `get_distribution_plan` | 전자책 / POD 종이책 / 기획출판 투고 / 독립출판 경로별 단계와 체크리스트, ISBN 안내 |
| | `create_submission_package` | 출간기획서(MD·PDF), 샘플 원고 PDF, 출판사별 맞춤 투고 이메일 |
| 콘티·영상 | `build_storyboard` / `get_storyboard` / `save_storyboard` / `update_shot` | 원고 → 컷 목록·프롬프트·인물 레퍼런스 → 생성 결과 기록 |
| 마케팅 | `create_marketing_kit` | 책 소개, 카드뉴스, 스레드 글, 릴스 대본, 캘린더, 보도자료(아래 설명) |
| 공개 서재 | `publish_to_library` | 내 책을 서재에 올림(샘플만 / 전체 공개 선택, 구매 링크) |
| | `browse_library` | 다른 사람 책 둘러보기(장르·검색·최신/인기/별점순) |
| | `get_library_book` | 소개·차례·책 속 문장·미리 읽기·리뷰 |
| | `review_library_book` | 별점과 한줄 리뷰 |
| | `unpublish_from_library` | 서재에서 내리기 |

**표지 (`design_cover`)**
- 스타일 6가지: minimal, classic, bold, poetry(세로쓰기), gradient, photo(내 사진·AI 이미지 배경)
- 전자책 표지: 1600x2400 PNG
- 인쇄용 앞표지: 300dpi, 도련 3mm 포함
- `wrap=True`로 실행하면 POD·인쇄소에 내는 **펼침 표지**도 만듭니다. 뒤표지·책등·앞표지가 한 장이고, 책등 폭은 쪽수로 자동 계산합니다.
- AI 이미지 도구(Canva·Higgsfield 등)에 넣을 표지 배경 프롬프트 3안도 함께 줍니다.

**PDF·EPUB (`build_book_files`)**
- 판형: A5, 신국판, 46판, 전자책
- PDF 구성: 속표지 → 판권면 → 차례(쪽 번호 자동) → 본문
- 본문: 홀짝 제본 여백, 머리글, 쪽 번호
- EPUB 3: 유페이퍼 등 전자책 유통사 등록용

**마케팅 (`create_marketing_kit`)**
- 책 소개: 한 줄 소개, 긴 소개
- 본문에서 고른 인용 후보 문장
- 인스타 카드뉴스 8장(PNG)
- 스레드 글 10개
- 릴스 대본 3개
- D-14~D+14 런칭 캘린더
- 해시태그, 보도자료

### 원고 표기법
- `## 소제목`, `> 인용`, `***`(장면 전환)
- 시집: 시마다 `### 시 제목`으로 시작합니다. 시마다 새 쪽으로 넘어가고 차례에도 들어갑니다.
- 그림책: 장면 사이에 `---`를 넣습니다. 그 자리에서 쪽이 넘어갑니다.

---

### 문체 라이브러리 (8개)
| 도구 | 하는 일 |
|---|---|
| `browse_style_refs` | 장르·국내/해외·저작권·검색어로 참고 작가 문체 카드 보기 |
| `list_style_prompts` | 장르별 시스템 기본 + 내 문체 프롬프트 |
| `save_style_prompt` | 내 문체 프롬프트 저장(버전 관리, 참고 작가 최대 5명) |
| `set_project_style` | 책에 문체 프롬프트·참고 기법 적용 |
| `record_generation` | AI 결과물 기록 |
| `update_generation_outcome` | 채택/수정/거절, 최종본, 평점 기록 |
| `list_generations` | 쌓인 결과물 보기 |
| `style_prompt_stats` | 프롬프트별 채택률·저자 몫·평점 |

## 3. 설치와 실행

### A. 내 컴퓨터에서 혼자 쓰기 (Claude Desktop / Claude Code)
- **무엇인지:** 이 서버를 내 컴퓨터에서 Claude 앱과 직접 연결하는 방식입니다(stdio).
- **언제 쓰나:** 공개 서재를 다른 사람과 나눌 필요 없이 책만 만들 때 가장 간단합니다.

```bash
cd book-publisher-mcp
pip install -e .          # 또는: uv tool install .
```

Claude Desktop 설정 파일(`claude_desktop_config.json`)에 아래를 추가합니다.
```json
{
  "mcpServers": {
    "book-publisher": {
      "command": "book-publisher-mcp",
      "env": { "BOOK_MCP_HOME": "/Users/나/Documents/내책들" }
    }
  }
}
```
Claude Code를 쓴다면 아래 한 줄이면 됩니다.
```bash
claude mcp add book-publisher book-publisher-mcp
```

### B. 서버에 올려 여러 사람이 함께 쓰기 (공개 서재 웹 포함)
- **무엇인지:** 클라우드 서버 한 곳에 올려 두는 방식입니다(HTTP).
- **왜 필요한가:** 모든 사람이 같은 서재를 봐야 하기 때문입니다. claude.ai 웹이나 모바일 앱에서 연결하려면 이 방식만 됩니다.

```bash
docker build -t book-publisher-mcp .
docker run -p 8000:8000 -v $(pwd)/data:/data \
  -e PUBLIC_BASE_URL=https://내도메인 book-publisher-mcp
```

| 주소 | 역할 |
|---|---|
| `https://내도메인/mcp` | claude.ai **설정 → 커넥터 → 커스텀 커넥터 추가**에 넣는 MCP 주소 |
| `https://내도메인/library` | 공개 서재 웹페이지(표지 그리드, 장르 필터, 검색, 미리 읽기, 리뷰) |
| `https://내도메인/health` | 서버 상태 확인 |

Render, Railway, Fly.io 같은 서비스에 Dockerfile 그대로 배포할 수 있습니다.
**`/data`는 꼭 영구 디스크(볼륨)로 연결하세요.** 연결하지 않으면 재배포할 때 원고와 서재가 사라집니다.

**환경 변수**
- `BOOK_MCP_HOME`: 데이터 폴더(기본값 `~/book-publisher-mcp-data`, Docker에서는 `/data`)
- `PUBLIC_BASE_URL`: 이 값이 있으면 도구 결과에 PDF·표지·서재의 다운로드 링크가 붙습니다.
- `PORT`, `HOST`

### ⚠️ 공개 운영 전에 알아 둘 것
- **로그인(인증)이 아직 없습니다.**
  - 프로젝트는 추측하기 어려운 ID(무작위 10자리 포함)로만 보호됩니다.
  - 서재와 리뷰는 누구나 볼 수 있습니다.
  - 지인 테스트 단계에서는 괜찮지만, 널리 공개하기 전에는 MCP 인증(OAuth)이나 사용자별 토큰을 붙이세요.
- 리뷰는 300자로 제한하고 HTML을 이스케이프합니다. 신고·삭제 같은 관리 기능은 아직 없습니다.

---

## 4. 이렇게 말하면 됩니다

- "책을 쓰고 싶어" → `start_book` 프롬프트로 시작합니다. 유형 추천부터 인터뷰까지 진행됩니다.
- "다음엔 뭐 해?" → `get_project_status`
- "2장 써 줘" → `get_writing_brief(2)` → 초고 → 피드백 → `save_chapter`
- "표지 세 가지 스타일로 보여 줘" → `design_cover`
- "유페이퍼에 올릴 파일 만들어 줘" → `build_book_files(trim="ebook")` + `get_distribution_plan("ebook")`
- "출판사 10곳 투고 메일 만들어 줘" → `create_submission_package` (이메일 주소는 직접 확인한 것만 넣으세요)
- "다른 사람들이 낸 시집 보여 줘" → `browse_library(genre="poetry")`

**다른 커넥터와 함께 쓰기**
- 카드뉴스 → Canva로 다듬기 → Metricool로 캘린더대로 예약 게시
- 투고 메일 → Gmail 도구로 초안 만들기

## 5. 테스트

`python tests/test_style.py` — 문체 라이브러리(네트워크 없이 캐시로 검증)


```bash
BOOK_MCP_HOME=/tmp/bookmcp-test python tests/test_e2e.py
```
에세이 한 권과 시집 한 권으로 전체 흐름을 검사합니다: 인터뷰 → 원고 → 표지 → PDF·EPUB → 투고 → 마케팅 → 서재 → 웹페이지

## 6. 폰트·라이선스
- 나눔명조와 나눔고딕(SIL Open Font License, `fonts/OFL.txt`)이 들어 있습니다. 폰트 파일이 없으면 GitHub(google/fonts)에서 자동으로 받습니다.
- 수수료·정산 비율·플랫폼 정책은 자주 바뀌므로, 유통 가이드는 숫자 대신 **확인할 항목**으로 안내합니다. 등록 전에 각 플랫폼 공지를 확인하세요.
