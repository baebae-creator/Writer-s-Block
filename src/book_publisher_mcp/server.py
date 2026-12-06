"""출판 MCP 서버.

경험 → 인터뷰 → 소재 카드 → 목차 → 원고 → 검토 → 표지 → PDF·EPUB → 유통·투고 → 마케팅 → 공개 서재.

글을 '생각해서 쓰는' 일은 연결된 AI(Claude)가 하고, 이 서버는
1) 장르별 방법론과 질문을 주고, 2) 모든 재료와 원고를 저장하고,
3) 표지·PDF·EPUB·카드뉴스 같은 실제 파일을 만들고, 4) 공개 서재를 운영한다.

실행
  book-publisher-mcp                 # 내 컴퓨터(stdio) - Claude Desktop/Claude Code
  book-publisher-mcp --http          # 서버(HTTP) - 여러 사람이 함께 쓰고 /library 웹페이지 제공
"""

from __future__ import annotations

import argparse
import os
import tempfile
import traceback
import urllib.request
from datetime import date, timedelta
from pathlib import Path

try:  # mcp 2.x
    from mcp.server.mcpserver import MCPServer as _Server
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as _Server  # type: ignore

from . import analysis, cover, library, publishing, screenplay, store, storyboard, style_library, voice
from .genres import GENRES, all_interview_questions, book_types_overview, genre_or_raise, target_range

INSTRUCTIONS = """이 서버는 사용자의 실제 경험으로 책을 만들어 출간·홍보까지 돕는다.
진행 순서: list_book_types → create_book_project → (get_interview_questions ↔ save_interview_answers 반복)
→ get_material_extraction_guide → save_material_cards → suggest_structures → save_outline
→ (get_writing_brief → 집필 → save_chapter)를 장마다 반복 → review_manuscript → design_cover
→ build_book_files → get_distribution_plan / create_submission_package → create_marketing_kit → publish_to_library.
가장 중요한 원칙: 저자가 쓰고, AI는 저자 문체에 맞춰 돕는다. AI가 책을 대신 써 주는 도구가 아니다.
- 인터뷰가 끝나면 analyze_voice로 저자 문체 프로필을 만들고, 모든 도움은 그 프로필에 맞춘다.
- 도움 단계(set_assist_level)는 기본 coach(질문·방향만). continue(짧은 이어쓰기 제안), polish(최소 수정), draft(초안)는 저자가 원할 때만.
- save_chapter의 source는 정직하게 적는다(author / ai_polish / ai_assisted / ai_draft). 저자 문장 유지율이 공개 서재에 표시된다.
- 검토 때 check_voice로 저자 문체에서 벗어난 문장과 'AI 같은 표현'을 찾아 저자가 직접 고치게 한다.
인터뷰 질문은 한 번에 2~3개만 대화하듯 묻는다. 사용자의 실제 말투와 표현을 원고에 살린다.
사실·숫자·인용은 지어내지 않는다. 모를 때는 사용자에게 묻는다. 항상 get_project_status로 다음 단계를 안내한다.
문체 라이브러리: browse_style_refs로 장르별 참고 작가(국내 50 + 해외 50) 기법을 보고, save_style_prompt로 장르별 내 문체 프롬프트를 만들고,
set_project_style로 책에 적용한다. 참고 작가는 기법만 빌리고 이름으로 흉내 내지 않는다.
AI가 만든 결과물은 record_generation으로 남기고, 저자가 채택·수정·거절하면 update_generation_outcome으로 기록한다(데이터로 쌓인다).
다른 사람의 책은 browse_library / get_library_book으로 보여 주고, 리뷰는 review_library_book으로 남긴다."""

mcp = _Server("book-publisher", instructions=INSTRUCTIONS)


def _public_url(path: str) -> str | None:
    base = os.environ.get("PUBLIC_BASE_URL", "").rstrip("/")
    return f"{base}{path}" if base else None


def _file_info(pid: str, p: str | Path) -> dict:
    p = Path(p)
    out = {"path": str(p)}
    rel = p.relative_to(store.output_dir(pid)).as_posix()
    url = _public_url(f"/files/projects/{pid}/{rel}")
    if url:
        out["url"] = url
    return out


def _colors(proj: dict, primary: str | None, secondary: str | None) -> tuple[str, str]:
    c = proj.get("cover", {}).get("colors")
    if primary and secondary:
        return (primary, secondary)
    if c:
        return tuple(c)  # type: ignore
    return GENRES[proj["genre"]]["palette"][0]


def _next_step(proj: dict) -> dict:
    g = proj["genre"]
    answered = len([a for a in proj["interview"].values() if a.get("answer")])
    total = sum(len(s["questions"]) for s in all_interview_questions(g))
    planned = len((proj.get("outline") or {}).get("chapters", []))
    written = len(proj["chapters"])
    out = proj.get("outputs", {})
    if answered < min(10, total):
        return {"next": "get_interview_questions", "why": f"인터뷰 {answered}/{total}개 답변. 최소 10개 이상 답해야 재료가 충분합니다."}
    if not proj["materials"]:
        return {"next": "get_material_extraction_guide → save_material_cards", "why": "답변에서 장면·감정·통찰을 소재 카드로 뽑을 차례입니다."}
    if not planned:
        return {"next": "suggest_structures → save_outline", "why": "소재 카드로 목차를 설계할 차례입니다."}
    if not (proj.get("voice") or {}).get("ok"):
        return {"next": "analyze_voice", "why": "원고를 쓰기 전에 저자 문체 프로필을 만들어야 AI가 저자 문체에 맞춰 도울 수 있습니다."}
    if written < planned:
        nxt = next(i for i in range(1, planned + 1) if str(i) not in proj["chapters"])
        return {"next": f"get_writing_brief(chapter_no={nxt}) → save_chapter", "why": f"원고 {written}/{planned}장 완료. {nxt}장을 쓸 차례입니다."}
    if not proj["reviews"]:
        return {"next": "review_manuscript", "why": "전체 원고를 검토할 차례입니다."}
    if not out.get("cover_ebook_png"):
        return {"next": "design_cover", "why": "표지를 만들 차례입니다."}
    if not (out.get("pdf") or out.get("epub")):
        return {"next": "build_book_files", "why": "PDF·EPUB 파일을 만들 차례입니다."}
    if not out.get("marketing_md"):
        return {"next": "get_distribution_plan → create_marketing_kit", "why": "유통 경로를 고르고 마케팅 키트를 만들 차례입니다."}
    if not out.get("library"):
        return {"next": "publish_to_library", "why": "공개 서재에 올려 다른 사람들이 볼 수 있게 할 수 있습니다."}
    return {"next": "완료", "why": "출간 준비가 모두 끝났습니다. 캘린더대로 홍보를 진행하세요."}


# =========================================================================== 1. 장르·프로젝트

@mcp.tool()
def list_book_types() -> list[dict]:
    """책 유형(소설, 수필·에세이, 시집, 철학·사유, 회고록, 실용·노하우, 여행기, 동화, 시나리오·대본)별
    세부 케이스, 구성 템플릿, 권장 분량, 어떤 사람에게 맞는지를 보여 준다. 프로젝트를 만들기 전에 호출."""
    return book_types_overview()


@mcp.tool()
def create_book_project(genre: str, working_title: str, author_name: str, case: str | None = None,
                        reader: str = "", core_message: str = "") -> dict:
    """새 책 프로젝트를 만든다.
    genre: novel, essay, poetry, philosophy, memoir, practical, travel, children, screenplay(시나리오) 중 하나
    case: 장르 안의 세부 케이스 키(list_book_types의 cases). 모르면 비워 둔다.
    reader: 이 책을 가장 필요로 할 독자 / core_message: 책의 핵심 메시지(가제 수준이어도 됨)"""
    g = genre_or_raise(genre)
    if case and case not in g["cases"]:
        raise ValueError(f"{g['name']}의 케이스: {', '.join(g['cases'])}")
    p = store.new_project(genre, case, working_title, author_name)
    p["info"]["reader"] = reader
    p["info"]["core_message"] = core_message
    p["assist_level"] = "coach"
    p["voice"] = None
    store.log(p, "프로젝트 생성")
    store.save(p)
    lo, hi = target_range(genre, case)
    return {"project_id": p["id"], "genre": g["name"], "case": g["cases"].get(case) if case else None,
            "target_chars": f"{lo:,}~{hi:,}자", "next": "get_interview_questions로 경험 인터뷰를 시작하세요."}


@mcp.tool()
def list_book_projects() -> list[dict]:
    """저장된 책 프로젝트 목록."""
    return store.list_all()


@mcp.tool()
def get_project_status(project_id: str) -> dict:
    """프로젝트의 현재 단계, 진행률, 분량, 만들어진 파일, 그리고 다음에 할 일을 알려 준다."""
    p = store.load(project_id)
    text = "\n\n".join(c.get("content", "") for _, c in store.ordered_chapters(p))
    lo, hi = target_range(p["genre"], p.get("case"))
    st = analysis.stats(text) if text else {"글자수_공백포함": 0}
    return {
        "project_id": p["id"], "title": p["info"]["title"], "genre": GENRES[p["genre"]]["name"],
        "stage": dict(store.STAGES)[p["stage"]],
        "interview_answered": len([a for a in p["interview"].values() if a.get("answer")]),
        "materials": len(p["materials"]),
        "chapters_planned": len((p.get("outline") or {}).get("chapters", [])),
        "chapters_written": len(p["chapters"]),
        "length": st, "target_chars": f"{lo:,}~{hi:,}자",
        "progress_pct": min(100, round(st["글자수_공백포함"] / lo * 100)) if lo else 0,
        "assist_level": voice.ASSIST_LEVELS[p.get("assist_level", "coach")],
        "voice_profile_ready": bool((p.get("voice") or {}).get("ok")),
        "authorship": voice.book_authorship(p["chapters"]),
        "outputs": p.get("outputs", {}),
        "next_step": _next_step(p),
    }


@mcp.tool()
def update_book_info(project_id: str, title: str | None = None, subtitle: str | None = None, author: str | None = None,
                     author_bio: str | None = None, publisher: str | None = None, isbn: str | None = None,
                     price: str | None = None, pub_date: str | None = None, reader: str | None = None,
                     core_message: str | None = None, tone: str | None = None, keywords: list[str] | None = None) -> dict:
    """제목·부제·저자 소개·펴낸곳·ISBN·가격·출간일·독자·핵심 메시지·문체·키워드를 수정한다.
    표지·판권면·마케팅 문구에 그대로 쓰인다."""
    p = store.load(project_id)
    for k, v in dict(title=title, subtitle=subtitle, author=author, author_bio=author_bio, publisher=publisher, isbn=isbn,
                     price=price, pub_date=pub_date, reader=reader, core_message=core_message, tone=tone, keywords=keywords).items():
        if v is not None:
            p["info"][k] = v
    store.save(p)
    return p["info"]


# =========================================================================== 2. 인터뷰

@mcp.tool()
def get_interview_questions(project_id: str, stage: str | None = None, count: int = 3) -> dict:
    """아직 답하지 않은 인터뷰 질문을 count개 돌려준다(기본 3개).
    공통 5단계(원점→장면→감정→의미→보편화) 다음에 장르 전용 질문이 이어진다.
    사용자에게는 한 번에 2~3개만, 대화하듯 묻고, 답이 짧으면 꼬리 질문으로 더 끌어낸다."""
    p = store.load(project_id)
    stages = all_interview_questions(p["genre"])
    for s in stages:
        if stage and s["stage"] != stage:
            continue
        todo = [{"question_id": qid, "question": q} for qid, q in s["questions"] if not p["interview"].get(qid, {}).get("answer")]
        if todo:
            done = sum(1 for st in stages for qid, _ in st["questions"] if p["interview"].get(qid, {}).get("answer"))
            return {"stage": s["stage"], "purpose": s["purpose"], "questions": todo[:count],
                    "answered_total": done, "all_total": sum(len(st["questions"]) for st in stages),
                    "how_to_ask": "질문을 그대로 읽지 말고 사용자의 앞선 답을 이어받아 자연스럽게 묻는다. "
                                  "답이 추상적이면 '그때 구체적으로 어떤 장면이었나요?'처럼 한 번 더 파고든다. "
                                  "꼬리 질문의 답은 question_id를 'free_원래ID_번호'로 저장한다."}
    return {"stage": "done", "questions": [], "message": "모든 인터뷰 질문에 답했습니다. get_material_extraction_guide로 넘어가세요."}


@mcp.tool()
def save_interview_answers(project_id: str, answers: list[dict]) -> dict:
    """인터뷰 답변을 저장한다. answers = [{"question_id": "c1", "answer": "...", "question": "(꼬리 질문일 때만)"}]
    사용자 답은 다듬지 말고 말투 그대로 저장한다(원고에 저자 목소리를 살리는 재료)."""
    p = store.load(project_id)
    bank = {qid: (s["stage"], q) for s in all_interview_questions(p["genre"]) for qid, q in s["questions"]}
    saved = []
    for a in answers:
        qid, ans = a.get("question_id"), (a.get("answer") or "").strip()
        if not qid or not ans:
            continue
        stage, q = bank.get(qid, ("free", a.get("question", "추가 질문")))
        prev = p["interview"].get(qid, {}).get("answer")
        p["interview"][qid] = {"question": q, "answer": (prev + "\n" + ans) if prev and a.get("append") else ans,
                               "stage": stage, "at": store.now()}
        saved.append(qid)
    store.advance(p, "interview")
    store.log(p, f"인터뷰 저장 {saved}")
    store.save(p)
    return {"saved": saved, "next_step": _next_step(p)}


# =========================================================================== 3. 소재 카드

MATERIAL_TYPES = {
    "scene": "장면: 특정 시간·장소에서 일어난 구체적 사건(감각 디테일 포함)",
    "person": "인물: 이야기 속 사람과 그 사람의 말버릇·행동",
    "emotion": "감정: 그때와 지금의 감정, 그 사이의 거리",
    "insight": "통찰: 경험이 남긴 원칙·믿음·질문",
    "quote": "말: 실제로 들은 말, 저자가 한 인상적인 표현(원문 그대로)",
    "object": "사물·장소: 상징이 될 수 있는 물건이나 공간",
    "fact": "사실·숫자: 날짜, 금액, 통계 등 확인이 필요한 정보",
}


@mcp.tool()
def get_material_extraction_guide(project_id: str) -> dict:
    """인터뷰 답변 전체와 '소재 카드' 추출 방법을 돌려준다.
    AI는 이 답변들을 읽고 장면·인물·감정·통찰·말·사물·사실 카드로 나눈 뒤 save_material_cards로 저장한다."""
    p = store.load(project_id)
    g = GENRES[p["genre"]]
    return {
        "answers": [{"question_id": k, "stage": v["stage"], "question": v["question"], "answer": v["answer"]} for k, v in p["interview"].items()],
        "card_types": MATERIAL_TYPES,
        "method": [
            "1. 답변 하나에서 여러 장의 카드가 나올 수 있다. 장면은 가능한 한 잘게 나눈다.",
            "2. 저자의 실제 표현은 quote 카드에 원문 그대로 옮긴다(나중에 문체 샘플로 쓴다).",
            "3. 카드마다 '어디에 쓰면 좋을지'(usable_as: 도입부, 전환점, 결말, 독립된 한 편 등)를 적는다.",
            "4. 숫자·날짜·고유명사는 fact 카드로 따로 빼고 verified=false로 둔다. 사용자 확인 후 true.",
            "5. 서로 연결되는 카드는 tags를 같게 붙인다(나중에 장 묶기에 사용).",
            f"6. 이 책은 {g['name']}이므로 다음을 특히 찾는다: " + " / ".join(g["style"][:2]),
            "7. 카드가 부족한 영역(예: 감정 카드 0장)이 보이면 사용자에게 꼬리 질문을 한다.",
        ],
        "card_schema": {"type": "scene|person|emotion|insight|quote|object|fact", "title": "짧은 이름", "content": "내용",
                        "source": "근거 question_id", "tags": ["주제"], "usable_as": "도입부 등", "verified": "fact만"},
    }


@mcp.tool()
def save_material_cards(project_id: str, cards: list[dict], replace: bool = False) -> dict:
    """소재 카드를 저장한다. replace=True면 기존 카드를 모두 지우고 새로 저장.
    각 카드: {type, title, content, source, tags, usable_as, verified}"""
    p = store.load(project_id)
    if replace:
        p["materials"] = []
    start = max([int(m["id"][1:]) for m in p["materials"]] or [0]) + 1
    for i, c in enumerate(cards):
        if c.get("type") not in MATERIAL_TYPES:
            raise ValueError(f"카드 type은 {', '.join(MATERIAL_TYPES)} 중 하나")
        p["materials"].append({"id": f"m{start + i}", **{k: c.get(k) for k in ("type", "title", "content", "source", "tags", "usable_as", "verified")}})
    store.advance(p, "material")
    store.save(p)
    counts: dict = {}
    for m in p["materials"]:
        counts[m["type"]] = counts.get(m["type"], 0) + 1
    gaps = [MATERIAL_TYPES[t].split(":")[0] for t in ("scene", "emotion", "insight", "quote") if not counts.get(t)]
    return {"total": len(p["materials"]), "by_type": counts,
            "gaps": gaps and f"부족한 소재: {', '.join(gaps)} → 꼬리 질문 추천", "next_step": _next_step(p)}


# =========================================================================== 4. 목차

@mcp.tool()
def suggest_structures(project_id: str) -> dict:
    """장르별 구성 템플릿과 현재 소재 카드 목록을 함께 돌려준다.
    AI는 소재를 템플릿에 배치해 2~3개 목차안을 사용자에게 제안하고, 고른 안을 save_outline으로 저장한다."""
    p = store.load(project_id)
    g = GENRES[p["genre"]]
    lo, hi = target_range(p["genre"], p.get("case"))
    return {
        "genre": g["name"], "case": g["cases"].get(p.get("case") or "", ""),
        "chapter_unit": g["chapter_unit"], "structures": g["structures"], "target_chars": [lo, hi],
        "materials": [{"id": m["id"], "type": m["type"], "title": m["title"], "tags": m.get("tags"), "usable_as": m.get("usable_as")} for m in p["materials"]],
        "how": ["각 장(편)에 소재 카드 id를 2~6개씩 배정한다. 쓰이지 않은 카드가 많으면 장을 추가하거나 단편으로 뺀다.",
                "장 제목은 내용 요약보다 궁금증을 만드는 문장으로.",
                "목차 전체를 한 문장(logline)으로 요약할 수 있어야 한다.",
                f"장당 목표 분량 = 전체 목표 {lo:,}~{hi:,}자 ÷ 장 수"],
    }


@mcp.tool()
def save_outline(project_id: str, logline: str, structure: str, chapters: list[dict]) -> dict:
    """목차를 저장한다. chapters = [{"title": "...", "summary": "...", "material_ids": ["m1","m4"], "target_chars": 4000}]
    logline: 책 전체를 한 문장으로 / structure: 고른 구성 템플릿 이름"""
    p = store.load(project_id)
    lo, hi = target_range(p["genre"], p.get("case"))
    per = round((lo + hi) / 2 / max(len(chapters), 1), -2)
    p["outline"] = {"logline": logline, "structure": structure,
                    "chapters": [{"no": i, "title": c.get("title", f"{i}장"), "summary": c.get("summary", ""),
                                  "material_ids": c.get("material_ids", []), "target_chars": c.get("target_chars") or per}
                                 for i, c in enumerate(chapters, 1)]}
    used = {mid for c in chapters for mid in c.get("material_ids", [])}
    unused = [m["id"] for m in p["materials"] if m["id"] not in used]
    store.advance(p, "outline")
    store.save(p)
    return {"chapters": len(chapters), "per_chapter_target": per, "unused_materials": unused, "next_step": _next_step(p)}


# =========================================================================== 5. 원고

@mcp.tool()
def set_assist_level(project_id: str, assist_level: str) -> dict:
    """AI가 얼마나 도울지 정한다(저자가 고른다).
    coach(기본): 질문·장면 순서·방향만, 문장은 저자가 씀
    continue: 저자가 쓴 다음 1~2문단만 제안
    polish: 저자 초고를 최소 수정
    draft: 저자가 명시적으로 원할 때만 초안 작성"""
    if assist_level not in voice.ASSIST_LEVELS:
        raise ValueError(f"assist_level: {', '.join(voice.ASSIST_LEVELS)}")
    p = store.load(project_id)
    p["assist_level"] = assist_level
    store.save(p)
    return {"assist_level": voice.ASSIST_LEVELS[assist_level]}


@mcp.tool()
def analyze_voice(project_id: str, samples: list[str] | None = None, use_interview: bool = True) -> dict:
    """저자 문체 프로필을 만든다: 평균 문장 길이, 종결어미(~다/~요/~니다), 1인칭, 쉼표·질문·대화 비율,
    자주 쓰는 표현, 본보기 문장, 그리고 AI가 지켜야 할 문체 규칙.
    samples: 저자가 직접 쓴 글(블로그·일기·메모·SNS 글 등)을 그대로 붙여 넣는다. 많을수록 정확하다.
    use_interview: 인터뷰 답변(저자 말투 그대로 저장됨)도 분석에 포함."""
    p = store.load(project_id)
    texts = list(samples or [])
    if use_interview:
        texts += [v["answer"] for v in p["interview"].values() if v.get("answer")]
    texts += [c["author_text"] for c in p["chapters"].values() if c.get("author_text")]
    prof = voice.profile(texts)
    if prof.get("ok"):
        p["voice"] = prof
        p.setdefault("voice_samples", [])
        p["voice_samples"] = (p["voice_samples"] + list(samples or []))[-50:]
        store.save(p)
    prof["next_step"] = _next_step(p)
    return prof


@mcp.tool()
def get_writing_brief(project_id: str, chapter_no: int, mode: str | None = None) -> dict:
    """한 장을 쓸 때 AI가 '어떻게 도울지'를 담은 브리프. 저자가 쓰고 AI는 돕는다.
    mode: coach / continue / polish / draft (비우면 프로젝트의 assist_level)
    포함: 장 계획, 소재 카드 전문, 저자 문체 프로필과 규칙, 저자가 이미 쓴 글, 앞 장의 끝, 모드별 행동 지침."""
    p = store.load(project_id)
    ol = p.get("outline") or {}
    chs = ol.get("chapters", [])
    if not 1 <= chapter_no <= len(chs):
        raise ValueError(f"chapter_no는 1~{len(chs)}")
    mode = mode or p.get("assist_level", "coach")
    if mode not in voice.ASSIST_LEVELS:
        raise ValueError(f"mode: {', '.join(voice.ASSIST_LEVELS)}")
    plan = chs[chapter_no - 1]
    mats = [m for m in p["materials"] if m["id"] in plan["material_ids"]]
    own_words = [m["content"] for m in p["materials"] if m["type"] == "quote"]
    own_words += [v["answer"] for v in p["interview"].values() if v.get("answer")]
    prof = p.get("voice") or {}
    cur = p["chapters"].get(str(chapter_no), {})
    prev = p["chapters"].get(str(chapter_no - 1), {}).get("content", "")
    g = GENRES[p["genre"]]
    guide = {
        "coach": [
            "문장을 대신 쓰지 않는다.",
            "이 장의 장면 순서를 소재 카드 id로 제안한다(3~6개 장면).",
            "장면마다 저자에게 던질 질문을 1~2개씩 준다. 저자가 기억을 떠올리면 그대로 쓰게 한다.",
            "첫 문장 후보는 저자 자신의 인터뷰 답변에서 그대로 골라 보여 준다(새로 짓지 않는다).",
            "저자가 쓴 글을 받으면 save_chapter(source='author')로 저장하고, check_voice 대신 칭찬 1개 + 질문 1개로 다음 장면을 이끈다.",
        ],
        "continue": [
            "저자가 쓴 마지막 부분(author_draft의 끝) 다음에 올 1~2문단, 300자 이내만 제안한다.",
            "voice_rules를 지키고, 저자의 본보기 문장(sample_sentences)의 리듬을 따른다.",
            "제안은 [제안]으로 표시하고 2가지 방향을 준다. 저자가 고르거나 고쳐 쓴다.",
            "채택된 내용을 합쳐 저장할 때 source='ai_assisted'.",
        ],
        "polish": [
            "저자 초고(author_draft)를 최소한만 고친다: 맞춤법, 띄어쓰기, 중복, 모호한 지시어, 사실 확인 필요 표시.",
            "문장 구조, 어휘, 종결어미, 문단 순서는 바꾸지 않는다. 문장을 새로 추가하지 않는다.",
            "바꾼 곳을 '원문 → 수정' 목록으로 보여 주고 저자 동의를 받은 뒤 source='ai_polish'로 저장한다.",
            "목표: 저자 문장 유지율 90% 이상.",
        ],
        "draft": [
            "저자가 명시적으로 초안을 원했을 때만 쓴다.",
            "저자 인터뷰 답변(author_own_words)의 문장을 최대한 그대로 살려 엮는다. 새 표현은 최소로.",
            "voice_rules를 지키고 AI 같은 표현을 쓰지 않는다. 사실·숫자·실명은 소재 카드에 있는 것만.",
            "저장은 source='ai_draft'. 저장 후 저자에게 직접 고쳐 쓰기를 권한다(고친 글은 source='author'로 다시 저장).",
        ],
    }[mode]
    return {
        "mode": voice.ASSIST_LEVELS[mode],
        "how_to_help": guide,
        "book": {"title": p["info"]["title"], "logline": ol.get("logline"), "reader": p["info"]["reader"], "tone": p["info"].get("tone")},
        "chapter": plan, "materials": mats,
        "voice_rules": prof.get("rules") or ["문체 프로필이 없습니다. 먼저 analyze_voice를 실행하세요."],
        "sample_sentences": prof.get("sample_sentences", []),
        "author_own_words": own_words[:12],
        "author_draft": cur.get("author_text") or None,
        "current_content": cur.get("content") or None,
        "previous_chapter_ending": prev[-800:] if prev else None,
        "next_chapter_plan": chs[chapter_no] if chapter_no < len(chs) else None,
        "genre_style": g["style"],
        "style": style_library.brief_section(p),
        "format_rules": ["'## 소제목', '> 인용', '***' 장면 전환을 쓸 수 있다.",
                         "시집은 시마다 '### 시 제목'으로 시작한다.", "그림책은 장면 사이를 '---'로 구분한다.",
                         "시나리오는 'S#1. 장소 / 시간', '인물: 대사', 'NA: 내레이션', 괄호 지문을 쓴다."],
        "rules": ["소재 카드에 없는 사실·숫자·실명을 지어내지 않는다. 필요하면 [확인 필요: ...]로 표시한다.",
                  f"목표 분량 약 {plan['target_chars']:,}자."],
    }


@mcp.tool()
def save_chapter(project_id: str, chapter_no: int, content: str, source: str,
                 title: str | None = None, append: bool = False) -> dict:
    """원고 한 장을 저장한다. source는 정직하게 적는다(공개 서재에 저자 문장 유지율로 표시됨):
    author = 저자가 직접 쓴 글 그대로 / ai_polish = 저자 글을 AI가 최소 수정 /
    ai_assisted = 저자 글 + AI 이어쓰기 제안 일부 채택 / ai_draft = AI 초안
    append=True면 기존 내용 뒤에 이어 붙인다(긴 장을 나눠 쓸 때)."""
    if source not in voice.SOURCES:
        raise ValueError(f"source: {', '.join(voice.SOURCES)}")
    p = store.load(project_id)
    key = str(chapter_no)
    old = p["chapters"].get(key, {})
    plan = next((c for c in (p.get("outline") or {}).get("chapters", []) if c["no"] == chapter_no), {})
    new_content = (old.get("content", "") + "\n" + content) if append and old else content
    author_text = old.get("author_text", "")
    if source == "author":
        author_text = (author_text + "\n" + content) if append and author_text else content
    ch = {"title": title or old.get("title") or plan.get("title") or f"{chapter_no}장",
          "content": new_content, "updated": store.now(), "version": old.get("version", 0) + 1,
          "source": source, "author_text": author_text,
          "history": (old.get("history", []) + [{"version": old.get("version", 0) + 1, "source": source,
                                                 "chars": len(new_content), "at": store.now()}])[-30:]}
    ch["author_retention"] = 1.0 if source == "author" else voice.retention(author_text, new_content)
    p["chapters"][key] = ch
    store.advance(p, "draft")
    store.save(p)
    st = analysis.stats(new_content)
    res = {"chapter": chapter_no, "chars": st["글자수_공백포함"], "target": plan.get("target_chars"),
           "version": ch["version"], "source": voice.SOURCES[source],
           "author_retention": ch["author_retention"], "book_author_share": voice.book_authorship(p["chapters"])["author_share"],
           "next_step": _next_step(p)}
    if source != "author" and ch["author_retention"] < 0.6:
        res["warning"] = "저자 문장 유지율이 60% 미만입니다. 저자가 직접 고쳐 쓰도록 권하세요."
    return res


@mcp.tool()
def check_voice(project_id: str, chapter_no: int | None = None) -> dict:
    """원고가 저자 문체에서 벗어난 곳을 찾는다: 문장 길이·종결어미 차이, 'AI 같은 표현', 그리고 문체 일치 점수.
    표시된 문장은 저자에게 보여 주고 저자가 직접 고치게 한다."""
    p = store.load(project_id)
    chs = store.ordered_chapters(p)
    if chapter_no is not None:
        chs = [(n, c) for n, c in chs if n == chapter_no]
    text = "\n".join(c["content"] for _, c in chs)
    res = voice.compare(p.get("voice") or {}, text)
    res["authorship"] = voice.book_authorship(dict((str(n), c) for n, c in chs))
    if not (p.get("voice") or {}).get("ok"):
        res["note"] = "문체 프로필이 없어 'AI 같은 표현'만 검사했습니다. analyze_voice를 먼저 실행하세요."
    return res


@mcp.tool()
def get_manuscript(project_id: str, chapter_no: int | None = None, max_chars: int = 30000) -> dict:
    """원고를 읽는다. chapter_no를 주면 그 장만, 없으면 전체(앞에서부터 max_chars까지)."""
    p = store.load(project_id)
    chs = store.ordered_chapters(p)
    if chapter_no is not None:
        chs = [(n, c) for n, c in chs if n == chapter_no]
    text, cut = "", False
    for n, c in chs:
        block = f"\n\n# {n}. {c['title']}\n\n{c['content']}"
        if len(text) + len(block) > max_chars:
            text += block[: max_chars - len(text)]
            cut = True
            break
        text += block
    return {"title": p["info"]["title"], "text": text.strip(), "truncated": cut}


@mcp.tool()
def review_manuscript(project_id: str, chapter_no: int | None = None, trim: str = "a5") -> dict:
    """원고를 자동 검토한다: 분량(글자수·원고지 매수·예상 쪽수), 목표 대비 진행률, 긴 문장, 반복 단어,
    상투어, 같은 말로 시작하는 문장, 장르 체크리스트. AI는 결과를 바탕으로 구체적 수정안을 제안한다."""
    p = store.load(project_id)
    chs = store.ordered_chapters(p)
    if chapter_no is not None:
        chs = [(n, c) for n, c in chs if n == chapter_no]
    text = "\n\n".join(c["content"] for _, c in chs)
    if not text:
        raise ValueError("검토할 원고가 없습니다.")
    lo, hi = target_range(p["genre"], p.get("case"))
    st = analysis.stats(text, trim)
    rv = analysis.review(text, GENRES[p["genre"]]["checklist"])
    per_ch = [{"no": n, "title": c["title"], "chars": len(c["content"]), "source": c.get("source"), "author_retention": c.get("author_retention")} for n, c in chs]
    result = {"stats": st, "target": f"{lo:,}~{hi:,}자", "progress_pct": round(st["글자수_공백포함"] / lo * 100),
              "chapters": per_ch, "review": rv, "voice": voice.compare(p.get("voice") or {}, text),
              "authorship": voice.book_authorship(dict((str(n), c) for n, c in chs))}
    if p["genre"] == "screenplay":
        result["screenplay"] = screenplay.stats(text)
    if chapter_no is None:
        p["reviews"].append({"at": store.now(), "stats": st, "issues": rv["자동_진단"]})
        store.advance(p, "review")
        store.save(p)
    result["next_step"] = _next_step(p)
    return result


# =========================================================================== 6. 표지

@mcp.tool()
def design_cover(project_id: str, style: str | None = None, primary_color: str | None = None,
                 secondary_color: str | None = None, background_image: str | None = None,
                 wrap: bool = False, trim: str = "a5", page_count: int | None = None,
                 paper_mm_per_page: float = 0.06, blurb: str | None = None) -> dict:
    """표지를 만든다.
    style: minimal, classic, bold, poetry, gradient, photo (비우면 장르 기본값)
    primary/secondary_color: '#RRGGBB'. 비우면 장르 기본 배색
    background_image: photo 스타일용 이미지 경로 또는 https URL(Canva·Higgsfield 등으로 만든 이미지)
    wrap=True: POD·인쇄용 펼침 표지(뒤표지+책등+앞표지)도 만든다. page_count와 종이 두께로 책등 폭 계산.
    결과: 전자책용 PNG(1600x2400), 인쇄용 앞표지 PNG/PDF(300dpi, 도련 3mm), 펼침 표지, AI 이미지 프롬프트 3안"""
    p = store.load(project_id)
    style = style or cover.DEFAULT_STYLE.get(p["genre"], "minimal")
    if style not in cover.STYLES:
        raise ValueError(f"style: {', '.join(cover.STYLES)}")
    if trim not in cover.TRIMS:
        raise ValueError(f"trim: {', '.join(cover.TRIMS)}")
    colors = _colors(p, primary_color, secondary_color)
    out = store.output_dir(project_id)
    bg = background_image
    if bg and bg.startswith(("http://", "https://")):
        tmp = Path(tempfile.mkdtemp()) / "bg"
        urllib.request.urlretrieve(bg, tmp)
        bg = str(tmp)
    if style == "photo" and not bg:
        raise ValueError("photo 스타일은 background_image가 필요합니다. 아래 concept_prompts로 이미지를 먼저 만들어 보세요.")

    ebook = cover.render_front(p["info"], style, colors, (1600, 2400), bg)
    ep = out / "cover_ebook.png"
    ebook.save(ep)
    tw, th = cover.TRIMS[trim]
    pw, ph = tw + 2 * cover.BLEED_MM, th + 2 * cover.BLEED_MM
    printf = cover.render_front(p["info"], style, colors, (cover.mm2px(pw), cover.mm2px(ph)), bg)
    pp = out / f"cover_front_{trim}.png"
    printf.save(pp, dpi=(300, 300))
    ppdf = out / f"cover_front_{trim}.pdf"
    cover.save_pdf_from_image(printf, ppdf, pw, ph)
    res = {"style": style, "colors": colors, "ebook_png": _file_info(project_id, ep),
           "print_front_png": _file_info(project_id, pp), "print_front_pdf": _file_info(project_id, ppdf)}
    p["outputs"]["cover_ebook_png"] = str(ep)
    p["outputs"]["cover_print_png"] = str(pp)

    if wrap:
        if not page_count:
            pdf_pages = p.get("outputs", {}).get("pdf_pages")
            page_count = pdf_pages or max(48, round(len("".join(c["content"] for c in p["chapters"].values())) / analysis.CHARS_PER_PAGE.get(trim, 650)))
        blurb = blurb or p.get("marketing", {}).get("intro_long") or (p.get("outline") or {}).get("logline") or p["info"].get("core_message", "")
        wimg, meta = cover.render_wrap(printf, p["info"], colors, trim, page_count, paper_mm_per_page, blurb)
        wp = out / f"cover_wrap_{trim}.png"
        wimg.save(wp, dpi=(300, 300))
        wpdf = out / f"cover_wrap_{trim}.pdf"
        cover.save_pdf_from_image(wimg, wpdf, *meta["total_mm"])
        res["wrap"] = {"png": _file_info(project_id, wp), "pdf": _file_info(project_id, wpdf), **meta, "page_count": page_count,
                       "note": "책등 두께는 종이마다 다릅니다. POD 플랫폼·인쇄소가 알려 준 책등 값으로 paper_mm_per_page를 맞추세요."}
        p["outputs"]["cover_wrap_pdf"] = str(wpdf)

    g = GENRES[p["genre"]]
    res["concept_prompts"] = cover.concept_prompts(p["info"], g["name"], p["info"].get("core_message", ""))
    res["styles"] = cover.STYLES
    p["cover"] = {"style": style, "colors": list(colors), "background_image": bg}
    store.advance(p, "cover")
    store.save(p)
    res["next_step"] = _next_step(p)
    return res


# =========================================================================== 7. PDF·EPUB

@mcp.tool()
def build_book_files(project_id: str, trim: str = "a5", font: str = "myeongjo", formats: list[str] | None = None,
                     include_cover_in_pdf: bool | None = None) -> dict:
    """책 파일을 만든다.
    trim: a5(148x210), shinkook(신국판 152x225), 46pan(128x188), ebook(전자책용 PDF)
    font: myeongjo(나눔명조) 또는 gothic(나눔고딕)
    formats: ["pdf", "epub"] 기본 둘 다
    include_cover_in_pdf: 비우면 ebook 판형일 때만 표지 포함(인쇄용 내지에는 표지를 넣지 않는 것이 원칙)
    PDF 구성: 속표지 → 판권면 → 차례 → 본문(장마다 새 쪽, 쪽 번호·머리글) → 지은이 소개"""
    from .epub_builder import build_epub
    from .pdf_builder import build_pdf

    p = store.load(project_id)
    if not p["chapters"]:
        raise ValueError("원고가 없습니다. save_chapter로 원고를 먼저 저장하세요.")
    if trim not in cover.TRIMS:
        raise ValueError(f"trim: {', '.join(cover.TRIMS)}")
    formats = formats or ["pdf", "epub"]
    out = store.output_dir(project_id)
    cov = p["outputs"].get("cover_ebook_png")
    if cov and not Path(cov).exists():
        cov = None
    res: dict = {}
    if "pdf" in formats:
        inc = include_cover_in_pdf if include_cover_in_pdf is not None else trim == "ebook"
        pdf_path = out / f"book_{trim}.pdf"
        r = build_pdf(p, pdf_path, trim, font, cov if inc else None)
        res["pdf"] = {**_file_info(project_id, pdf_path), "pages": r["pages"], "trim_mm": r["trim_mm"]}
        p["outputs"]["pdf"] = str(pdf_path)
        p["outputs"]["pdf_pages"] = r["pages"]
    if "epub" in formats:
        ep = out / "book.epub"
        build_epub(p, ep, cov)
        res["epub"] = _file_info(project_id, ep)
        p["outputs"]["epub"] = str(ep)
    store.advance(p, "build")
    store.save(p)
    if not cov:
        res["note"] = "표지가 아직 없어 표지 없이 만들었습니다. design_cover 후 다시 실행하면 전자책에 표지가 들어갑니다."
    if "pdf" in res and p["outputs"].get("cover_wrap_pdf"):
        res["note_wrap"] = f"내지가 {res['pdf']['pages']}쪽입니다. 펼침 표지 책등을 이 쪽수로 맞추려면 design_cover(wrap=True, page_count={res['pdf']['pages']})를 다시 실행하세요."
    res["next_step"] = _next_step(p)
    return res


# =========================================================================== 8. 유통·투고

@mcp.tool()
def get_distribution_plan(project_id: str, goal: str = "all") -> dict:
    """출간 경로별 방법과 체크리스트. goal: ebook(전자책 자가출판), pod(종이책 주문형 인쇄),
    traditional(출판사 투고), indie(독립출판·펀딩), screenplay(시나리오 공모전·제작사·직접 제작), all. ISBN 안내와 이 책에 맞는 추천 경로 포함."""
    p = store.load(project_id)
    store.advance(p, "distribution")
    store.save(p)
    return publishing.distribution_plan(p, goal)


@mcp.tool()
def create_submission_package(project_id: str, publishers: list[dict] | None = None, sample_chapters: int = 2) -> dict:
    """출판사 투고 패키지를 만든다: 출간기획서(MD+PDF), 샘플 원고 PDF(앞 sample_chapters장), 출판사별 맞춤 투고 이메일.
    publishers = [{"name": "출판사명", "email": "투고 주소", "editor": "편집자(선택)", "note": "그 출판사에서 낸 비슷한 책(선택)"}]
    이메일 주소는 지어내지 말고, 사용자가 확인한 주소만 넣는다. 실제 발송은 사용자가 확인 후 직접(또는 Gmail 도구로) 한다."""
    from .pdf_builder import build_pdf

    p = store.load(project_id)
    out = store.output_dir(project_id) / "submission"
    out.mkdir(exist_ok=True)
    md = publishing.proposal_markdown(p)
    (out / "출간기획서.md").write_text(md, encoding="utf-8")
    publishing.markdown_to_simple_pdf(md, out / "출간기획서.pdf")
    build_pdf(p, out / "샘플원고.pdf", "a5", "myeongjo", None, sample_chapters=sample_chapters)
    emails = publishing.submission_emails(p, publishers or [{"name": "(출판사명)"}])
    em = "\n\n".join(f"## {e['publisher']}\n받는 사람: {e['to']}\n제목: {e['subject']}\n\n{e['body']}" for e in emails)
    (out / "투고이메일.md").write_text(em, encoding="utf-8")
    p["outputs"]["submission"] = str(out)
    store.advance(p, "distribution")
    store.save(p)
    return {"proposal_md": _file_info(project_id, out / "출간기획서.md"), "proposal_pdf": _file_info(project_id, out / "출간기획서.pdf"),
            "sample_pdf": _file_info(project_id, out / "샘플원고.pdf"), "emails": emails,
            "tip": "기획서의 '(입력)' 표시 칸(유사 도서, 연락처 등)을 채운 뒤 보내세요. 5~10곳씩 나눠 보내며 반응을 보세요."}


# =========================================================================== 9. 마케팅

@mcp.tool()
def create_marketing_kit(project_id: str, launch_date: str | None = None) -> dict:
    """마케팅 키트를 만든다: 한 줄·긴 책 소개, 인용 후보 문장, 인스타 카드뉴스 8장(PNG, 1080x1350),
    스레드 글 10개, 릴스 대본 3개, 출간일 기준 D-14~D+14 캘린더, 해시태그, 보도자료.
    launch_date: 'YYYY-MM-DD'(비우면 info.pub_date, 그것도 없으면 2주 뒤)
    이후 Canva(디자인 다듬기), Metricool(예약 게시), vidIQ(릴스 점검) 같은 연결 도구로 이어서 실행할 수 있다."""
    p = store.load(project_id)
    ld = launch_date or p["info"].get("pub_date")
    try:
        launch = date.fromisoformat(ld) if ld else date.today() + timedelta(days=14)
    except ValueError:
        raise ValueError("launch_date는 YYYY-MM-DD 형식")
    out = store.output_dir(project_id) / "marketing"
    out.mkdir(exist_ok=True)
    cov = p["outputs"].get("cover_ebook_png")
    kit = publishing.marketing_kit(p, out, launch, _colors(p, None, None), cov if cov and Path(cov).exists() else None)
    p["marketing"] = {k: kit[k] for k in ("intro_short", "intro_long", "hashtags", "quotes")}
    p["outputs"]["marketing_md"] = kit["markdown"]
    store.advance(p, "marketing")
    store.save(p)
    kit["markdown"] = _file_info(project_id, kit["markdown"])
    kit["cardnews"] = [_file_info(project_id, c) for c in kit["cardnews"]]
    kit["next_step"] = _next_step(p)
    return kit



# =========================================================================== 9-2. 콘티·영상

ASPECTS = {"16:9": "가로(유튜브·영화)", "9:16": "세로(쇼츠·릴스·틱톡)", "1:1": "정사각", "4:5": "인스타 피드"}


# ---------------------------------------------------------------- 문체 라이브러리
_REGION = {"국내": "domestic", "해외": "foreign", "domestic": "domestic", "foreign": "foreign"}


@mcp.tool()
def browse_style_refs(genre: str | None = None, region: str | None = None, query: str | None = None,
                      copyright: str | None = None, limit: int = 20, offset: int = 0, refresh: bool = False) -> dict:
    """장르별 참고 작가 문체 카드를 본다(장르마다 국내 50 + 해외 50, 100점 기준 순위).
    genre: essay/novel/poetry/philosophy/memoir/practical/travel/screenplay/children
    region: 국내 / 해외, copyright: public_domain / copyrighted, query: 작가 이름·기법 태그 검색.
    카드는 원문 없이 기법 태그와 설명만 담는다."""
    if genre:
        genre_or_raise(genre)
    if region and region not in _REGION:
        raise ValueError("region: 국내 / 해외")
    return style_library.browse(genre, _REGION.get(region) if region else None, query, copyright, limit, offset, refresh)


@mcp.tool()
def list_style_prompts(genre: str | None = None) -> dict:
    """장르별 문체 프롬프트 목록: 시스템 기본 프롬프트 + 내가 만든 프롬프트(최신 버전)."""
    if genre:
        genre_or_raise(genre)
    return style_library.list_prompts(genre)


@mcp.tool()
def save_style_prompt(genre: str, title: str, prompt: str, reference_authors: list[str] | None = None) -> dict:
    """장르별 내 문체 프롬프트를 저장한다. 같은 장르·제목으로 다시 저장하면 버전이 올라간다.
    reference_authors: 기법을 빌릴 참고 작가 이름 또는 카드 id(최대 5명). 이름 모방이 아니라 기법만 쓴다."""
    genre_or_raise(genre)
    found, missing = style_library.resolve(genre, (reference_authors or [])[:5])
    rec = style_library.save_prompt(genre, title, prompt, [r["id"] for r in found])
    return {"saved": rec, "references": [style_library._card(r) for r in found],
            **({"not_found": missing} if missing else {})}


@mcp.tool()
def set_project_style(project_id: str, prompt_id: str | None = None, reference_authors: list[str] | None = None) -> dict:
    """책에 문체 프롬프트와 참고 기법을 적용한다. 이후 get_writing_brief의 style 항목에 들어간다.
    prompt_id를 비우면 장르 기본 프롬프트. reference_authors는 최대 5명(비우면 프롬프트에 저장된 참고 작가)."""
    p = store.load(project_id)
    pr = style_library.get_prompt(prompt_id, p["genre"])
    names = reference_authors if reference_authors is not None else pr.get("style_ref_ids", [])
    found, missing = style_library.resolve(p["genre"], (names or [])[:5])
    p["style"] = {"prompt_id": pr["id"], "refs": [style_library._card(r) for r in found], "updated": store.now()}
    store.save(p)
    res = {"project_id": project_id, "style": style_library.brief_section(p)}
    other = [r["author_name"] for r in found if r["genre"] != p["genre"]]
    if other:
        res["note"] = f"다른 장르 카드도 포함됨: {', '.join(other)} (기법만 빌리므로 사용 가능)"
    if missing:
        res["not_found"] = missing
    return res


@mcp.tool()
def record_generation(project_id: str, mode: str, output_text: str, input_text: str | None = None,
                      chapter_no: int | None = None, model: str | None = None,
                      share_for_improvement: bool = False) -> dict:
    """AI가 만든 결과물(코치 질문, 이어쓰기 제안, 수정안, 초안, 인터뷰 질문, 소재 카드)을 기록한다.
    mode: coach / continue / polish / draft / interview / material
    어떤 문체 프롬프트·참고 기법으로 만들었는지 함께 저장된다. 반환된 id로 update_generation_outcome을 호출한다.
    share_for_improvement: 저자가 서비스 개선용 집계에 동의했을 때만 True."""
    p = store.load(project_id)
    rec = style_library.record(p, mode, output_text, input_text, chapter_no, model, share_for_improvement)
    return {"generation_id": rec["id"], "style_prompt_id": rec["style_prompt_id"],
            "next": "저자가 채택·수정·거절하면 update_generation_outcome(generation_id, outcome, final_text)"}


@mcp.tool()
def update_generation_outcome(generation_id: str, outcome: str, final_text: str | None = None,
                              rating: int | None = None, share_for_improvement: bool | None = None) -> dict:
    """AI 결과물에 대한 저자의 반응을 기록한다.
    outcome: accepted(그대로 채택) / edited(고쳐서 채택) / rejected(버림)
    final_text: 저자가 고친 최종본(edited일 때). 최종본 중 저자가 직접 쓴 몫(author_share)을 계산한다.
    rating: 1~5"""
    rec = style_library.update_outcome(generation_id, outcome, final_text, rating, share_for_improvement)
    return {k: rec[k] for k in ("id", "outcome", "ai_kept", "author_share", "rating", "share_for_improvement")}


@mcp.tool()
def list_generations(project_id: str | None = None, limit: int = 20) -> list[dict]:
    """쌓인 AI 결과물 기록을 최신순으로 본다(project_id를 비우면 전체)."""
    return style_library.list_generations(project_id, max(1, min(limit, 100)))


@mcp.tool()
def style_prompt_stats(genre: str | None = None, only_shared: bool = False) -> dict:
    """문체 프롬프트별 성과(채택률, 저자 몫, 평점). 어떤 프롬프트가 저자 문체를 잘 돕는지 데이터로 비교한다.
    only_shared=True면 개선용 집계에 동의한 기록만."""
    return style_library.stats(genre, only_shared)


def _board(p: dict) -> dict:
    b = p.get("storyboard")
    if not b:
        raise ValueError("콘티가 없습니다. build_storyboard를 먼저 실행하세요.")
    return b


def _export_board(project_id: str, p: dict) -> dict:
    files = storyboard.export(p, p["storyboard"], store.output_dir(project_id) / "storyboard")
    p["outputs"]["storyboard"] = files["pdf"]
    return {k: (_file_info(project_id, v) if k != "total_seconds" else v) for k, v in files.items()}


@mcp.tool()
def build_storyboard(project_id: str, chapter_no: int | None = None, visual_style: str = "",
                     aspect: str = "9:16") -> dict:
    """원고로 콘티(컷 목록)를 만든다. 영상 제작으로 이어지는 출발점.
    시나리오 장르: 씬마다 설정 컷 → 행동 컷 → 대사 클로즈업(최대 2개). chapter_no로 회차 하나만 만들 수 있다.
    다른 장르: 소재 카드 장면과 책 속 문장으로 북트레일러 콘티(6컷 안팎).
    visual_style: 예) 'Korean indie film, 35mm film grain, muted colors' (비우면 저자에게 물어 정한다)
    aspect: 9:16(쇼츠·릴스), 16:9(유튜브·영화), 1:1, 4:5
    결과: 컷마다 이미지 프롬프트·영상 프롬프트·자막·길이, 인물 레퍼런스, 콘티 PDF·CSV·MD.
    프롬프트는 한국어가 섞인 초안이다. AI가 영어로 다듬어 save_storyboard로 저장한 뒤 이미지·영상 생성 도구에 넣는다."""
    if aspect not in ASPECTS:
        raise ValueError(f"aspect: {', '.join(ASPECTS)}")
    p = store.load(project_id)
    style = visual_style or "cinematic still, natural light, film grain, muted colors"
    if p["genre"] == "screenplay":
        chs = store.ordered_chapters(p)
        if chapter_no is not None:
            chs = [(n, c) for n, c in chs if n == chapter_no]
        if not chs:
            raise ValueError("대본이 없습니다.")
        content = "\n".join(c["content"] for _, c in chs)
        shots = storyboard.from_screenplay(content, style, aspect)
        kind = "screenplay"
    else:
        shots = storyboard.trailer(p, style, aspect)
        kind = "book_trailer"
    if not shots:
        raise ValueError("컷을 만들 장면이 없습니다. 시나리오는 'S#1. 장소 / 시간' 씬 머리가 필요하고, 책은 장면(scene) 소재 카드가 필요합니다.")
    p["storyboard"] = {"kind": kind, "style": style, "aspect": aspect, "chapter_no": chapter_no,
                       "characters": storyboard.character_refs(p, shots), "shots": shots, "updated": store.now()}
    files = _export_board(project_id, p)
    store.save(p)
    return {"kind": kind, "shots": len(shots), "total_seconds": files["total_seconds"],
            "characters": p["storyboard"]["characters"], "preview": shots[:4], "files": files,
            "next": ["1) 저자와 화면 분위기(visual_style)를 확인한다.",
                     "2) 각 컷의 image_prompt·video_prompt를 영어로 다듬어 save_storyboard로 저장한다(prompt_status='refined').",
                     "3) 인물 레퍼런스 이미지부터 만들고, 컷 이미지 → 컷 영상 순서로 연결된 생성 도구를 쓴다.",
                     "4) 만든 결과를 update_shot으로 컷마다 기록한다."]}


@mcp.tool()
def get_storyboard(project_id: str) -> dict:
    """현재 콘티 전체(컷, 인물 레퍼런스, 진행 상태)를 본다."""
    p = store.load(project_id)
    b = _board(p)
    done = sum(1 for s in b["shots"] if s["status"] == "video_done")
    return {**b, "progress": f"영상 완료 {done}/{len(b['shots'])}컷"}


@mcp.tool()
def save_storyboard(project_id: str, shots: list[dict] | None = None, characters: list[dict] | None = None,
                    visual_style: str | None = None) -> dict:
    """다듬은 콘티를 저장한다. shots는 id 기준으로 기존 컷을 덮어쓰고, 새 id는 추가된다.
    컷 필드: id, description_ko, shot_size, subtitle, narration, duration_s, image_prompt, video_prompt, prompt_status.
    characters: [{name, description_ko, ref_prompt}] / delete: 컷에 "delete": true를 주면 삭제."""
    p = store.load(project_id)
    b = _board(p)
    idx = {s["id"]: s for s in b["shots"]}
    for s in shots or []:
        sid = s.get("id")
        if not sid:
            continue
        if s.get("delete"):
            b["shots"] = [x for x in b["shots"] if x["id"] != sid]
            idx.pop(sid, None)
            continue
        if sid in idx:
            idx[sid].update({k: v for k, v in s.items() if k not in ("image", "video", "audio")})
        else:
            new = {"scene_no": 0, "heading": "", "shot_size": "행동", "description_ko": "", "characters": [], "subtitle": "",
                   "narration": "", "duration_s": 4, "image_prompt": "", "video_prompt": "", "prompt_status": "refined",
                   "image": None, "video": None, "audio": None, "status": "todo", **s}
            b["shots"].append(new)
            idx[sid] = new
    if characters is not None:
        old = {c["name"]: c for c in b.get("characters", [])}
        for c in characters:
            old[c["name"]] = {**old.get(c["name"], {"ref_image": None}), **c}
        b["characters"] = list(old.values())
    if visual_style:
        b["style"] = visual_style
    b["updated"] = store.now()
    files = _export_board(project_id, p)
    store.save(p)
    return {"shots": len(b["shots"]), "total_seconds": files["total_seconds"], "files": files}


@mcp.tool()
def update_shot(project_id: str, shot_id: str, image_url: str | None = None, video_url: str | None = None,
                audio_url: str | None = None, status: str | None = None, note: str | None = None) -> dict:
    """이미지·영상 생성 도구로 만든 결과를 컷에 기록한다. 이미지 URL은 받아 두어 콘티 PDF에 썸네일로 들어간다.
    shot_id: 컷 id(예: S3-2) 또는 인물 레퍼런스는 'char:이름'
    status: todo / image_done / video_done / approved / redo"""
    p = store.load(project_id)
    b = _board(p)
    out = store.output_dir(project_id) / "storyboard" / "media"
    out.mkdir(parents=True, exist_ok=True)

    def _fetch(url: str, name: str) -> dict:
        info = {"url": url}
        if url.startswith(("http://", "https://")) and name.endswith((".png", ".jpg")):
            try:
                dst = out / name
                urllib.request.urlretrieve(url, dst)
                from PIL import Image as _I

                _I.open(dst).verify()
                info["path"] = str(dst)
            except Exception as e:  # 이미지 저장 실패는 기록만
                info["download_error"] = str(e)[:120]
        return info

    if shot_id.startswith("char:"):
        name = shot_id[5:]
        c = next((c for c in b.get("characters", []) if c["name"] == name), None)
        if not c:
            raise ValueError(f"인물 레퍼런스 없음: {name}")
        if image_url:
            c["ref_image"] = _fetch(image_url, f"char_{len(b['characters'])}_{abs(hash(name)) % 10000}.png")
        store.save(p)
        return {"character": c}
    s = next((x for x in b["shots"] if x["id"] == shot_id), None)
    if not s:
        raise ValueError(f"컷 없음: {shot_id}")
    if image_url:
        s["image"] = _fetch(image_url, f"{shot_id}.png")
        s["status"] = "image_done"
    if video_url:
        s["video"] = {"url": video_url}
        s["status"] = "video_done"
    if audio_url:
        s["audio"] = {"url": audio_url}
    if status:
        if status not in ("todo", "image_done", "video_done", "approved", "redo"):
            raise ValueError("status: todo, image_done, video_done, approved, redo")
        s["status"] = status
    if note:
        s["note"] = note
    files = _export_board(project_id, p)
    store.save(p)
    done = sum(1 for x in b["shots"] if x["status"] in ("video_done", "approved"))
    return {"shot": s, "progress": f"영상 완료 {done}/{len(b['shots'])}컷", "storyboard_pdf": files["pdf"]}

# =========================================================================== 10. 공개 서재

@mcp.tool()
def publish_to_library(project_id: str, access: str = "sample", buy_links: dict | None = None, sample_chapters: int = 1) -> dict:
    """완성한 책을 공개 서재에 올려 다른 사람들이 볼 수 있게 한다.
    access: sample(표지·소개·차례·앞부분 미리 읽기·샘플 PDF만) 또는 full(EPUB·PDF 전체 다운로드 허용)
    buy_links: {"교보문고": "https://...", "유페이퍼": "https://..."} 구매 링크
    올리기 전에 사용자에게 공개 범위를 꼭 확인받는다. 다시 실행하면 최신 원고로 갱신된다."""
    from .pdf_builder import build_pdf

    p = store.load(project_id)
    if not p["chapters"]:
        raise ValueError("원고가 없습니다.")
    out = store.output_dir(project_id)
    sample = out / "library_sample.pdf"
    build_pdf(p, sample, "ebook", "myeongjo", p["outputs"].get("cover_ebook_png"), sample_chapters=sample_chapters)
    meta = library.publish(p, access, buy_links or {}, str(sample), p["outputs"].get("cover_ebook_png"),
                           p["outputs"].get("epub"), p["outputs"].get("pdf"))
    p["outputs"]["library"] = meta["book_id"]
    store.save(p)
    url = _public_url(f"/library/{meta['book_id']}")
    return {"book_id": meta["book_id"], "access": access, "files": meta["files"],
            "web_page": url or "HTTP 모드로 서버를 띄우고 PUBLIC_BASE_URL을 설정하면 웹 주소가 생깁니다.",
            "message": "서재에 올렸습니다. browse_library로 확인할 수 있습니다."}


@mcp.tool()
def browse_library(genre: str | None = None, query: str | None = None, sort: str = "new", limit: int = 20) -> dict:
    """공개 서재에서 다른 사람들이 출판한 책을 둘러본다.
    genre: novel, essay, poetry, philosophy, memoir, practical, travel, children (비우면 전체)
    query: 제목·저자·소개·키워드 검색 / sort: new(최신), popular(조회수), rating(별점)"""
    books = library.browse(genre, query, sort, limit)
    return {"count": len(books), "books": books, "web": _public_url("/library")}


@mcp.tool()
def get_library_book(book_id: str) -> dict:
    """서재의 책 한 권 상세: 소개, 차례, 책 속 문장, 앞부분 미리 읽기, 리뷰, 다운로드·구매 링크."""
    m = library.get(book_id, count_view=True)
    links = {f: _public_url(f"/library/files/{book_id}/{f}") for f in m["files"]}
    m["download_links"] = {k: v for k, v in links.items() if v} or "HTTP 모드에서 PUBLIC_BASE_URL 설정 시 링크 제공"
    m["web_page"] = _public_url(f"/library/{book_id}")
    return m


@mcp.tool()
def review_library_book(book_id: str, rating: int, comment: str, nickname: str = "익명") -> dict:
    """서재의 책에 별점(1~5)과 한줄 리뷰(300자 이내)를 남긴다. 사용자가 직접 원할 때만 호출."""
    return library.add_review(book_id, nickname, rating, comment)


@mcp.tool()
def unpublish_from_library(project_id: str) -> dict:
    """내 책을 공개 서재에서 내린다(프로젝트 원본은 그대로). 책 주인만 아는 project_id가 있어야 한다."""
    p = store.load(project_id)
    library.unpublish(p["id"])
    p["outputs"].pop("library", None)
    store.save(p)
    return {"removed": p["id"]}


# =========================================================================== 프롬프트

@mcp.prompt()
def start_book() -> str:
    """'책을 쓰고 싶다'로 시작하는 전체 진행 안내."""
    return ("나는 내 경험으로 책을 쓰고 싶어. list_book_types로 책 유형을 보여 주고, 내 경험을 몇 가지 물어본 뒤 "
            "어울리는 유형과 케이스를 추천해 줘. 그다음 create_book_project로 시작해서 인터뷰는 한 번에 2~3개씩만 물어봐 줘. "
            "단계가 끝날 때마다 get_project_status로 다음 할 일을 알려 줘.")


@mcp.prompt()
def browse_books() -> str:
    """공개 서재 둘러보기."""
    return "browse_library로 공개 서재의 최신 책과 인기 책을 보여 주고, 내가 고른 책은 get_library_book으로 미리 읽게 해 줘."


# =========================================================================== 웹 라우트(HTTP 모드)

def _register_routes() -> None:
    try:
        from starlette.requests import Request
        from starlette.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse
    except ImportError:  # pragma: no cover
        return

    @mcp.custom_route("/", methods=["GET"])
    async def root(request: Request):
        return RedirectResponse("/library")

    # ---- 경험서재 앱 연동: 앱 로그인 토큰으로 책 파일(PDF·EPUB·표지) 만들기
    cors = {
        "Access-Control-Allow-Origin": os.environ.get("EXPORT_ALLOW_ORIGIN", "*"),
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
    }

    @mcp.custom_route("/api/export", methods=["POST", "OPTIONS"])
    async def api_export(request: Request):
        from starlette.concurrency import run_in_threadpool

        from . import cloud_export

        if request.method == "OPTIONS":
            return PlainTextResponse("ok", headers=cors)
        auth = request.headers.get("authorization", "")
        if not auth.lower().startswith("bearer "):
            return JSONResponse({"error": "로그인이 필요합니다."}, status_code=401, headers=cors)
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "잘못된 요청입니다."}, status_code=400, headers=cors)
        book_id = str(body.get("book_id") or "")
        if len(book_id) != 36:
            return JSONResponse({"error": "book_id가 필요합니다."}, status_code=400, headers=cors)
        try:
            res = await run_in_threadpool(cloud_export.export_book, auth[7:], book_id,
                                          body.get("formats"), body.get("trim") or "ebook")
            return JSONResponse(res, headers=cors)
        except cloud_export.ExportError as e:
            return JSONResponse({"error": str(e)}, status_code=e.status, headers=cors)
        except Exception:  # noqa: BLE001 — 어떤 오류든 앱에는 JSON으로 알린다(빈 응답·HTML 대신)
            traceback.print_exc()
            return JSONResponse({"error": "파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요."}, status_code=500, headers=cors)

    # ---- 경험서재 앱 로그인 보조 페이지(가입 확인·비밀번호 재설정 메일 링크가 열리는 곳)
    @mcp.custom_route("/auth/confirmed", methods=["GET"])
    async def auth_confirmed(request: Request):
        from . import auth_pages

        return HTMLResponse(auth_pages.confirmed())

    @mcp.custom_route("/auth/reset", methods=["GET"])
    async def auth_reset(request: Request):
        from . import auth_pages

        return HTMLResponse(auth_pages.reset(), headers={"Referrer-Policy": "no-referrer", "Cache-Control": "no-store"})

    # ---- 경험서재 앱 공개 문서(스토어 등록용 주소)
    @mcp.custom_route("/legal/{name}", methods=["GET"])
    async def legal_page(request: Request):
        from . import legal_pages

        try:
            return HTMLResponse(legal_pages.render(request.path_params["name"]))
        except ValueError as e:
            return PlainTextResponse(str(e), status_code=404)

    @mcp.custom_route("/health", methods=["GET"])
    async def health(request: Request):
        return JSONResponse({"ok": True})

    @mcp.custom_route("/library", methods=["GET"])
    async def lib_index(request: Request):
        q = request.query_params
        genre = q.get("genre") if q.get("genre") in GENRES else None
        return HTMLResponse(library.render_index("/library", genre, q.get("q"), q.get("sort", "new")))

    @mcp.custom_route("/library/{book_id}", methods=["GET"])
    async def lib_book(request: Request):
        try:
            return HTMLResponse(library.render_book("/library", request.path_params["book_id"]))
        except ValueError as e:
            return PlainTextResponse(str(e), status_code=404)

    @mcp.custom_route("/library/files/{book_id}/{name}", methods=["GET"])
    async def lib_file(request: Request):
        try:
            return FileResponse(library.file_path(request.path_params["book_id"], request.path_params["name"]))
        except ValueError as e:
            return PlainTextResponse(str(e), status_code=404)

    @mcp.custom_route("/files/projects/{pid}/{path:path}", methods=["GET"])
    async def proj_file(request: Request):
        try:
            base = store.output_dir(request.path_params["pid"]).resolve()
            f = (base / request.path_params["path"]).resolve()
            if base not in f.parents or not f.is_file():
                raise ValueError("파일 없음")
            return FileResponse(f)
        except ValueError as e:
            return PlainTextResponse(str(e), status_code=404)


_register_routes()


def main() -> None:
    ap = argparse.ArgumentParser(description="출판 MCP 서버")
    ap.add_argument("--http", action="store_true", help="streamable-http로 실행(여러 사람이 함께 쓰는 서버, /library 웹 제공)")
    ap.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")))
    a = ap.parse_args()
    if a.http:
        try:
            mcp.run("streamable-http", host=a.host, port=a.port)
        except TypeError:  # mcp 1.x: host/port는 settings로
            mcp.settings.host, mcp.settings.port = a.host, a.port  # type: ignore[attr-defined]
            mcp.run("streamable-http")
    else:
        mcp.run()


if __name__ == "__main__":
    main()
