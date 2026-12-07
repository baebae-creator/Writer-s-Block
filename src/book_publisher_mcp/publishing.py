"""유통·투고·마케팅.

- distribution_plan: 목표(전자책/종이책 POD/기획출판 투고/독립출판)별 경로와 체크리스트
- submission_package: 출간기획서(MD+PDF), 샘플 원고 PDF, 출판사별 투고 이메일
- marketing_kit: 책 소개문, 카드뉴스 이미지, 스레드 글, 릴스 대본, 4주 런칭 캘린더, 보도자료
수수료·정산 비율·정책은 자주 바뀌므로 숫자는 넣지 않고 '확인할 항목'으로 안내한다.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

from PIL import Image, ImageDraw

from . import analysis, store
from .cover import _font, _hex, draw_lines, wrap
from .genres import GENRES

CHANNELS = {
    "ebook": {
        "name": "전자책 자가출판",
        "why": "인쇄비·재고 없이 가장 빨리 출간할 수 있다. 첫 책 검증용으로 좋다.",
        "where": [
            "유페이퍼: EPUB·PDF를 올리면 여러 온라인 서점으로 유통을 대행해 주는 플랫폼",
            "교보문고 퍼플(PubPle): 교보 자가출판 플랫폼, 전자책과 POD 모두 가능",
            "크몽·탈잉 등 재능마켓의 PDF 전자책: 실용서라면 고려(서점 유통과 별개)",
        ],
        "files": ["EPUB(build_book_files 결과)", "전자책 표지 1600x2400 PNG", "책 소개문·저자 소개(마케팅 키트)"],
        "steps": [
            "플랫폼 가입 → 저자(판매자) 정보·정산 계좌 등록",
            "EPUB 업로드 → 미리보기에서 줄바꿈·목차 확인",
            "표지·소개문·분류(장르)·키워드·가격 입력",
            "ISBN: 플랫폼이 발급을 대행하는지, 직접 받아야 하는지 확인",
            "심사 통과 후 서점별 노출 날짜 확인 → 출간일에 맞춰 홍보 시작",
        ],
        "check": ["정산 비율과 정산 주기", "유통되는 서점 목록", "가격 변경·판매 중지 방법", "독점 계약 여부"],
    },
    "pod": {
        "name": "종이책 POD(주문형 인쇄)",
        "why": "주문이 들어올 때마다 1권씩 인쇄해 재고 부담 없이 종이책을 낼 수 있다.",
        "where": [
            "부크크(BOOKK): 개인 POD 출판 플랫폼, ISBN 발급 대행 및 온라인 서점 유통 옵션",
            "교보문고 퍼플 POD",
        ],
        "files": ["내지 PDF(판형 맞춤, 표지 제외)", "펼침 표지 PDF(뒤표지+책등+앞표지, 도련 3mm)"],
        "steps": [
            "플랫폼의 판형·종이 선택 → 책등 두께 계산값 확인",
            "design_cover를 wrap=True, 실제 쪽수·종이 두께로 다시 실행",
            "내지 PDF·표지 PDF 업로드 → 샘플 1권 주문해서 실물 확인",
            "가격 설정(인쇄 원가 + 유통 수수료 확인) → 유통 신청",
        ],
        "check": ["판형별 최소·최대 쪽수", "종이별 책등 두께", "인쇄 원가", "서점 유통 수수료", "색상(흑백/컬러) 비용 차이"],
    },
    "traditional": {
        "name": "기획출판 투고",
        "why": "출판사가 편집·디자인·유통·홍보를 맡고 인세를 받는다. 대신 채택까지 시간이 걸린다.",
        "where": [
            "같은 분야 책을 낸 출판사를 서점에서 찾아 판권면의 이메일·투고 안내를 확인",
            "출판사 홈페이지의 '원고 투고' 메뉴",
        ],
        "files": ["출간기획서 PDF", "샘플 원고 PDF(앞 2~3장)", "투고 이메일(출판사별 맞춤)"],
        "steps": [
            "투고할 출판사 20~40곳 목록 작성(최근 1~2년 내 비슷한 책을 낸 곳 우선)",
            "create_submission_package에 출판사 목록 입력 → 맞춤 이메일 생성",
            "한 번에 보내지 말고 5~10곳씩 나눠 보내며 반응 보고 기획서 수정",
            "답변 대기 기간을 기록(보통 수주~수개월). 거절 사유가 오면 기획서에 반영",
        ],
        "check": ["출판사의 투고 형식(파일 형식·분량)", "동시 투고 허용 여부", "계약 시 인세율·선인세·2차 저작권 조항"],
    },
    "screenplay": {
        "name": "시나리오: 공모전·제작사·직접 제작",
        "why": "시나리오는 책처럼 '출간'하기보다 공모전·제작사 투고로 팔거나, 직접 숏폼·웹드라마로 만들어 반응을 증명한다.",
        "where": [
            "시나리오 공모전: 영화·드라마·웹드라마 분야 공모(주최 기관 공고에서 분량·형식 확인)",
            "제작사·플랫폼 투고: 같은 장르 작품을 만든 제작사의 투고 안내",
            "직접 제작: build_storyboard → 이미지·영상 생성 도구 → 숏폼·예고편으로 반응 검증",
        ],
        "files": ["대본 PDF(build_book_files)", "시놉시스·기획서(create_submission_package)", "콘티 PDF·CSV(build_storyboard)", "예고편 영상"],
        "steps": [
            "투고·공모 전에 저작권 등록 등 창작 시점을 증명할 방법을 확인",
            "공모전 요강의 분량·파일 형식·개인정보 표기 규정에 맞춰 대본 PDF를 다시 만든다",
            "제작사 투고는 시놉시스 1쪽 + 대본 앞 10~15쪽이 기본. 전체는 요청받으면 보낸다",
            "직접 제작한 예고편이 있으면 함께 링크한다(반응 수치가 있으면 더 좋다)",
        ],
        "check": ["공모전 응모 자격·저작권 귀속 조항", "투고작 권리 조항", "AI 생성 이미지·영상 사용 허용 여부", "음악·목소리 사용권"],
    },
    "indie": {
        "name": "독립출판",
        "why": "디자인·형식을 완전히 내 마음대로. 소량 인쇄 후 독립서점·북페어·펀딩으로 판매.",
        "where": [
            "텀블벅 등 크라우드펀딩: 선주문으로 인쇄비 확보",
            "독립서점 입고: 서점별 입고 신청 메일",
            "북페어 참가",
        ],
        "files": ["인쇄소용 내지·표지 PDF", "펀딩 상세페이지 이미지(카드뉴스 재활용)", "입고 제안 메일"],
        "steps": [
            "인쇄소 견적(부수·종이·제본) → 펀딩 목표 금액 계산",
            "펀딩 페이지: 책 소개 + 샘플 + 리워드",
            "펀딩 성공 → 인쇄 → 후원자 배송 → 남은 부수 독립서점 입고",
        ],
        "check": ["인쇄 단가와 최소 부수", "ISBN 필요 여부(독립서점은 없어도 가능한 곳 있음)", "배송·포장 비용"],
    },
}

ISBN_NOTE = (
    "ISBN은 국립중앙도서관 서지정보유통지원시스템에서 발급합니다. 개인이 직접 받으려면 보통 출판사(발행처) 신고가 "
    "먼저 필요하므로, 첫 책은 POD·전자책 플랫폼의 발급 대행을 쓰는 경우가 많습니다. ISBN이 있는 책은 납본 의무가 "
    "있는지도 함께 확인하세요. 세부 요건은 바뀔 수 있으니 신청 전에 공식 안내를 확인하세요."
)

HASHTAGS = {
    "novel": ["#소설", "#신간소설", "#한국소설", "#책추천", "#북스타그램"],
    "essay": ["#에세이", "#에세이추천", "#신간에세이", "#글귀", "#북스타그램"],
    "poetry": ["#시집", "#시", "#시추천", "#글귀", "#북스타그램"],
    "philosophy": ["#철학", "#인문학", "#사유", "#책추천", "#북스타그램"],
    "memoir": ["#회고록", "#자전에세이", "#인생이야기", "#책추천", "#북스타그램"],
    "practical": ["#자기계발", "#재테크책", "#투자공부", "#책추천", "#북스타그램"],
    "travel": ["#여행에세이", "#여행책", "#해외살이", "#책추천", "#북스타그램"],
    "letter": ["#편지", "#편지글", "#손편지", "#글귀", "#북스타그램"],
    "screenplay": ["#숏폼드라마", "#웹드라마", "#시나리오", "#단편영화", "#AI영화"],
    "children": ["#그림책", "#동화책", "#그림책추천", "#육아", "#아이책"],
}


def distribution_plan(proj: dict, goal: str) -> dict:
    keys = list(CHANNELS) if goal == "all" else [goal]
    for k in keys:
        if k not in CHANNELS:
            raise ValueError(f"goal은 {', '.join(CHANNELS)} 또는 all 중 하나")
    outputs = proj.get("outputs", {})
    ready = {
        "EPUB": bool(outputs.get("epub")),
        "내지 PDF": bool(outputs.get("pdf")),
        "전자책 표지": bool(outputs.get("cover_ebook_png")),
        "펼침 표지": bool(outputs.get("cover_wrap_pdf")),
        "마케팅 키트": bool(outputs.get("marketing_md")),
    }
    return {
        "준비된_파일": ready,
        "경로": {k: CHANNELS[k] for k in keys},
        "ISBN": ISBN_NOTE,
        "추천": _recommend(proj),
        "주의": "정산 비율·수수료·정책은 자주 바뀝니다. 위 '확인할 항목'을 각 플랫폼 최신 공지로 확인하세요.",
    }


def _recommend(proj: dict) -> str:
    g = proj["genre"]
    if g in ("poetry", "essay"):
        return "첫 책이라면 전자책으로 빠르게 출간 → 반응이 오면 POD 종이책 → 독립서점·북페어 순서를 추천합니다."
    if g == "practical":
        return "전자책으로 먼저 내고 SNS로 독자를 모은 뒤, 판매 실적을 근거로 기획출판 투고를 하면 채택 확률이 올라갑니다."
    if g == "screenplay":
        return "숏폼으로 첫 회차를 직접 만들어 반응을 확인하고(build_storyboard), 반응을 근거로 공모전·제작사 투고를 하세요."
    if g == "children":
        return "그림 작가와 협업이 필요하면 기획출판 투고가, 직접 그린다면 독립출판·펀딩이 잘 맞습니다."
    return "완성 원고가 있다면 기획출판 투고와 전자책 자가출판을 동시에 준비하고, 투고 결과에 따라 결정하세요."


# --------------------------------------------------------------------------- 투고

def proposal_markdown(proj: dict) -> str:
    info = proj["info"]
    g = GENRES[proj["genre"]]
    outline = proj.get("outline") or {}
    text = "\n\n".join(c.get("content", "") for _, c in store.ordered_chapters(proj))
    st = analysis.stats(text) if text else {}
    lines = [
        f"# 출간기획서: 『{info['title']}』",
        f"부제: {info.get('subtitle') or '-'}",
        "",
        "## 1. 개요",
        f"- 분야: {g['name']}" + (f" ({g['cases'].get(proj.get('case'), '')})" if proj.get("case") else ""),
        f"- 현재 원고 분량: 약 {st.get('글자수_공백포함', 0):,}자 (원고지 약 {st.get('원고지_매수(200자)', 0):,}매)",
        f"- 원고 상태: {len(proj['chapters'])}개 장 집필 완료" + (f" / 전체 {len(outline.get('chapters', []))}개 장 계획" if outline else ""),
        "",
        "## 2. 한 줄 소개",
        outline.get("logline") or info.get("core_message") or "(한 줄 소개를 입력하세요)",
        "",
        "## 3. 기획 의도",
        info.get("core_message") or "(왜 지금 이 책이 필요한가)",
        "",
        "## 4. 타깃 독자",
        info.get("reader") or "(구체적인 독자 한 사람을 묘사)",
        "",
        "## 5. 차별점과 유사 도서",
        "- 이 책만의 차별점: " + (proj["interview"].get("c16", {}).get("answer") or "(입력)"),
        "- 유사 도서와 비교: (최근 2년 내 비슷한 책 2~3권과 무엇이 다른지)",
        "",
        "## 6. 목차",
    ]
    for c in outline.get("chapters", []):
        lines.append(f"{c.get('no')}. {c.get('title')} — {c.get('summary', '')}")
    if not outline.get("chapters"):
        for no, c in store.ordered_chapters(proj):
            lines.append(f"{no}. {c.get('title')}")
    lines += [
        "",
        "## 7. 저자 소개",
        info.get("author_bio") or f"{info.get('author')} (저자 소개 입력)",
        "",
        "## 8. 저자가 할 수 있는 홍보",
        "- SNS 채널 운영 계획(카드뉴스·스레드·릴스 주간 업로드)",
        "- 강연·모임·커뮤니티 네트워크",
        "- 사전 독자(베타리더) 확보 현황",
        "",
        f"## 9. 연락처\n{info.get('author')} / (이메일) / (전화)",
    ]
    return "\n".join(lines)


def submission_emails(proj: dict, publishers: list[dict]) -> list[dict]:
    info = proj["info"]
    g = GENRES[proj["genre"]]["name"]
    outline = proj.get("outline") or {}
    logline = outline.get("logline") or info.get("core_message") or ""
    out = []
    for p in publishers:
        name = p.get("name", "출판사")
        editor = p.get("editor")
        hook = p.get("note")
        greet = f"{name} {editor} 편집자님께" if editor else f"{name} 편집부 담당자님께"
        why = (f"{name}에서 펴낸 {hook}을(를) 인상 깊게 읽었고, 이번 원고가 그 결과 잘 맞는다고 생각해 연락드립니다."
               if hook else f"{name}의 {g} 출간 목록을 보고 이번 원고가 잘 어울린다고 생각해 연락드립니다.")
        body = f"""{greet},

안녕하세요. {g} 원고 『{info['title']}』를 투고하는 {info.get('author')}입니다.

{why}

[한 줄 소개]
{logline}

[이 원고를 쓴 사람]
{(info.get('author_bio') or '').strip()[:300] or '(저자 소개 2~3문장)'}

출간기획서와 샘플 원고를 첨부합니다. 전체 원고가 필요하시면 바로 보내드리겠습니다.
검토해 주셔서 감사합니다.

{info.get('author')} 드림
(연락처)"""
        out.append({
            "publisher": name,
            "to": p.get("email", "(출판사 투고 이메일을 확인해 입력)"),
            "subject": f"[원고 투고] {g} 『{info['title']}』 - {info.get('author')}",
            "body": body,
            "attachments": ["출간기획서.pdf", "샘플원고.pdf"],
        })
    return out


def markdown_to_simple_pdf(md: str, path: Path) -> None:
    from xml.sax.saxutils import escape

    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

    from .pdf_builder import _register

    _register()
    h1 = ParagraphStyle("h1", fontName="Gothic-Bold", fontSize=17, leading=24, spaceAfter=10)
    h2 = ParagraphStyle("h2", fontName="Gothic-Bold", fontSize=12.5, leading=18, spaceBefore=12, spaceAfter=4)
    p = ParagraphStyle("p", fontName="Myeongjo", fontSize=10, leading=17)
    story = []
    for line in md.split("\n"):
        s = line.strip()
        if not s:
            story.append(Spacer(1, 5))
        elif s.startswith("# "):
            story.append(Paragraph(escape(s[2:]), h1))
        elif s.startswith("## "):
            story.append(Paragraph(escape(s[3:]), h2))
        else:
            story.append(Paragraph(escape(s), p))
    SimpleDocTemplate(str(path), pagesize=A4, leftMargin=50, rightMargin=50, topMargin=50, bottomMargin=50,
                      title="출간기획서").build(story)


# --------------------------------------------------------------------------- 마케팅

def _card(text: str, sub: str, colors: tuple[str, str], path: Path, page: str, invert: bool = False,
          cover_png: str | None = None, book: str = "") -> None:
    W, H = 1080, 1350  # 인스타그램 세로형 4:5
    bg, fg = _hex(colors[0]), _hex(colors[1])
    if invert:
        bg, fg = fg, bg
    img = Image.new("RGB", (W, H), bg)
    d = ImageDraw.Draw(img)
    m = 110
    if cover_png:  # 1장: 표지를 가운데 크게
        cv = Image.open(cover_png).convert("RGB")
        cv.thumbnail((int(W * 0.56), int(H * 0.62)))
        sh = Image.new("RGB", (cv.width, cv.height), tuple(max(0, c - 40) for c in bg))
        x, y = (W - cv.width) // 2, int(H * 0.12)
        img.paste(sh, (x + 14, y + 18))
        img.paste(cv, (x, y))
        f = _font("myeongjo_bold", 52)
        tw = d.textlength(text, font=f)
        d.text(((W - tw) / 2, y + cv.height + 70), text, font=f, fill=fg)
        sf = _font("gothic", 32)
        d.text(((W - d.textlength(sub, font=sf)) / 2, y + cv.height + 145), sub, font=sf, fill=fg)
        img.save(path)
        return
    d.rectangle([m, 150, m + 70, 156], fill=fg)
    f = _font("myeongjo_bold", 64)
    lines = wrap(d, text, f, W - 2 * m)
    while len(lines) > 8 and f.size > 38:
        f = _font("myeongjo_bold", f.size - 4)
        lines = wrap(d, text, f, W - 2 * m)
    block = len(lines) * f.size * 1.5
    y = draw_lines(d, lines, f, m, (H - block) / 2 - 40, fg, spacing=1.5)
    if sub:
        sf = _font("gothic", 32)
        draw_lines(d, wrap(d, sub, sf, W - 2 * m), sf, m, y + 50, fg)
    pf = _font("gothic", 26)
    d.text((W - m - d.textlength(page, font=pf), H - 90), page, font=pf, fill=fg)
    if book:
        d.text((m, H - 90), book, font=pf, fill=fg)
    img.save(path)


def marketing_kit(proj: dict, out: Path, launch: date, colors: tuple[str, str], cover_png: str | None = None) -> dict:
    info = proj["info"]
    gkey = proj["genre"]
    g = GENRES[gkey]
    outline = proj.get("outline") or {}
    text = "\n\n".join(c.get("content", "") for _, c in store.ordered_chapters(proj))
    quotes = analysis.quote_candidates(text, 12) if text else []
    logline = outline.get("logline") or info.get("core_message") or info["title"]
    reader = info.get("reader") or "이 이야기가 필요한 사람"
    title = info["title"]
    author = info.get("author", "")
    tags = HASHTAGS.get(gkey, ["#책추천"]) + [f"#{title.replace(' ', '')}", f"#{author.replace(' ', '')}"]

    intro_short = f"{logline}"
    intro_long = (f"『{title}』는 {author}의 {g['name']}입니다. {logline}\n\n"
                  f"이 책은 {reader}에게 건네는 이야기입니다. " + (info.get("core_message") or ""))

    # 카드뉴스 8장
    cards_dir = out / "cardnews"
    cards_dir.mkdir(exist_ok=True)
    q = (quotes + [logline] * 8)[:3]
    card_texts = [
        (f"『{title}』", f"{author} {g['name']}"),
        (logline, "이 책을 쓴 이유"),
        (q[0], "본문 중에서"),
        (q[1], "본문 중에서"),
        (q[2], "본문 중에서"),
        (f"이런 분께 권합니다\n{reader}", ""),
        ((info.get("author_bio") or f"지은이 {author}")[:120], "지은이"),
        (f"{launch.month}월 {launch.day}일 출간", "프로필 링크에서 만나보세요"),
    ]
    card_files = []
    for i, (t, s) in enumerate(card_texts, 1):
        pth = cards_dir / f"card_{i:02d}.png"
        _card(t, s, colors, pth, f"{i}/8", invert=i in (1, 3, 5, 8),
              cover_png=cover_png if i == 1 else None, book=f"『{title}』" if i > 1 else "")
        card_files.append(str(pth))

    threads = [f"{qq}\n\n— 『{title}』 중에서" for qq in quotes[:7]]
    threads += [
        f"책을 쓰기로 한 건 이 질문 때문이었다.\n{logline}\n당신이라면 어떻게 답하겠어요?",
        f"{launch.month}월 {launch.day}일, 첫 책 『{title}』가 나옵니다. 원고를 쓰며 가장 오래 붙잡고 있던 문장을 하나씩 올려볼게요.",
        f"『{title}』를 미리 읽어 줄 분을 찾습니다. 댓글 남겨 주시면 샘플 원고를 보내드릴게요.",
    ]
    reels = [
        {"제목": "15초 훅", "대본": [f"(0-3초) 화면 가득 문장: \"{q[0]}\"", "(3-10초) 원고를 넘기는 손, 책상 위 노트", f"(10-15초) 표지 + '{launch.month}월 {launch.day}일 출간'"]},
        {"제목": "왜 이 책을 썼나 (30초)", "대본": ["(0-3초) '이 이야기는 아무에게도 다 말하지 못했다'", f"(3-20초) 저자 목소리로 한 줄 소개: {logline}", "(20-30초) 표지, 출간일, 프로필 링크"]},
        {"제목": "한 장면 낭독 (45초)", "대본": ["(0-5초) 장면 배경 영상", f"(5-40초) 본문 한 대목 낭독: \"{q[1]}\"", "(40-45초) 표지와 제목"]},
    ]
    calendar = []
    plan = [
        (-14, "티저: 표지 일부 공개 + 출간 예고 스레드"), (-12, "카드뉴스 1: 책을 쓴 이유"), (-10, "베타리더 모집 글"),
        (-7, "표지 전체 공개 릴스"), (-5, "카드뉴스 2: 본문 문장 3개"), (-3, "저자 소개 + 비하인드"),
        (-1, "내일 출간 알림 + 구매 링크 준비"), (0, "출간 당일: 릴스 + 스레드 + 카드뉴스 동시 게시, 지인 단체 공유"),
        (2, "첫 독자 후기 리포스트"), (5, "한 장면 낭독 릴스"), (7, "독자 질문 답변 스레드"),
        (10, "서평단 후기 모음 카드뉴스"), (14, "2주 회고: 반응 좋은 문장으로 광고 소재 테스트"),
    ]
    for off, task in plan:
        dd = launch + timedelta(days=off)
        calendar.append({"날짜": dd.isoformat(), "D": f"D{off:+d}" if off else "D-day", "할 일": task})
    press = f"""[보도자료] {author}, {g['name']} 『{title}』 출간

{logline}

{author}가 첫 {g['name']} 『{title}』를 {launch.year}년 {launch.month}월 {launch.day}일 펴냈다.
{intro_long}

책 속 문장
"{q[0]}"

지은이 {author}
{info.get('author_bio') or ''}

문의: (이메일) / (연락처)"""

    md = [f"# 마케팅 키트: 『{title}』", "", "## 책 소개", f"**한 줄**: {intro_short}", "", f"**긴 소개**\n{intro_long}", "",
          "## 인용 후보 문장 (카드뉴스·광고 소재)"] + [f"- {qq}" for qq in quotes]
    md += ["", "## 카드뉴스 8장 (이미지 생성 완료)"] + [f"{i}. {t.splitlines()[0]} / {s}" for i, (t, s) in enumerate(card_texts, 1)]
    md += ["", "## 스레드 글 10개"] + [f"### {i}\n{t}" for i, t in enumerate(threads, 1)]
    md += ["", "## 릴스 대본 3개"]
    for r in reels:
        md += [f"### {r['제목']}"] + [f"- {x}" for x in r["대본"]]
    md += ["", "## 4주 런칭 캘린더", "| 날짜 | D | 할 일 |", "|---|---|---|"] + [f"| {c['날짜']} | {c['D']} | {c['할 일']} |" for c in calendar]
    md += ["", "## 해시태그", " ".join(tags), "", "## 보도자료", press, "",
           "## 연결된 도구로 이어가기",
           "- Canva: 카드뉴스 이미지를 업로드해 브랜드 키트로 다듬기",
           "- Metricool: 캘린더의 날짜대로 인스타·스레드 예약 게시",
           "- vidIQ: 릴스 제목·해시태그 점검"]
    md_path = out / "marketing_kit.md"
    md_path.write_text("\n".join(md), encoding="utf-8")
    return {"markdown": str(md_path), "cardnews": card_files, "threads": threads, "reels": reels,
            "calendar": calendar, "hashtags": tags, "quotes": quotes, "intro_short": intro_short, "intro_long": intro_long}
