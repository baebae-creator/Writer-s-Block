"""문체 라이브러리: 장르별 참고 작가 문체 카드 + 장르별 문체 프롬프트 + AI 결과물 기록.

데이터 출처
- 참고 작가 문체 카드(style_refs, 장르별 국내 50 + 해외 50)와 시스템 기본 프롬프트는
  경험서재 Supabase DB가 원본이다. 공개 읽기 키로 받아 와 <BOOK_MCP_HOME>/cache/에 하루 동안 캐시한다.
  인터넷이 안 되면 마지막 캐시를, 캐시도 없으면 이 파일에 들어 있는 기본 프롬프트만 쓴다.
- 사용자가 만든 문체 프롬프트와 AI 결과물 기록은 <BOOK_MCP_HOME>/style/ 에 쌓인다.

원칙
- 원문은 저장하지 않는다. 작가는 '기법 태그'로만 프롬프트에 들어간다.
- "○○처럼 써 줘" 같은 이름 기반 모방을 하지 않는다. 저자 문체 프로필이 항상 1순위다.
"""

from __future__ import annotations

import json
import os
import time
import urllib.parse
import urllib.request
import uuid
from collections import defaultdict
from pathlib import Path

from . import store, voice

SUPABASE_URL = os.environ.get("STYLE_DB_URL", "https://zmqxjaqiugnsqllqwcps.supabase.co")
# 공개(publishable) 키: 읽기 전용 공개 데이터에만 쓰인다. 비밀 키가 아니다.
SUPABASE_KEY = os.environ.get("STYLE_DB_KEY", "sb_publishable_YY9sJsiDQL0qYBUwZx5o2Q_76ylShVt")
CACHE_TTL = 24 * 3600
RETRY_AFTER = 600  # 연결 실패 후 10분 동안은 다시 시도하지 않는다
_last_fail: dict[str, float] = {}

CRITERIA = {
    "문학사 평가": 30, "교과서·교육과정": 20, "판매·독자 규모": 20, "영향력·지속성": 15, "문체 학습 가치": 15,
}
CRITERIA_NOTE = ("장르별 정원 100명 = 국내 50 + 해외 50. 순위는 국내·해외 따로 매긴다. "
                 "해외 작가의 교과서 점수는 자국 교육과정 + 세계문학 정전 + 한국 교과서 수록을 합쳐 본다. "
                 "점수 상태가 estimated면 1차 추정, verified면 출처 확인 완료.")

USAGE_RULES = [
    "저자 문체 프로필(voice_rules)이 항상 1순위다. 참고 기법은 구조·리듬 제안에만 쓴다.",
    "참고 작가의 이름을 대며 '○○처럼' 쓰지 않는다. 기법 태그만 빌린다.",
    "참고 작가의 문장을 인용하거나 흉내 내지 않는다(저작권이 있는 작가는 특히).",
]

DEFAULT_PROMPTS = {
    "essay": "저자의 문체 프로필(문장 길이, 종결어미, 1인칭 표현)을 먼저 따른다. 구체적 장면 하나에서 시작해 생각으로 넓히고, 결론을 단정하지 않는다. 형용사보다 동사와 사물로 말한다. 참고 작가의 기법은 구조에만 쓰고 표현을 흉내 내지 않는다.",
    "novel": "저자의 문장 호흡을 유지한다. 설명 대신 장면과 행동으로 보여 준다. 시점을 장면 안에서 바꾸지 않는다. 대사는 짧게, 인물마다 말버릇을 다르게 한다.",
    "poetry": "저자가 쓴 행과 연을 고치지 않고 제안만 한다. 하나의 중심 이미지를 끝까지 밀고 간다. 설명하는 행을 줄이고 리듬(반복, 음보)을 살핀다.",
    "philosophy": "저자의 질문을 한 문장으로 다시 세우고, 반론을 스스로 제기한 뒤 답한다. 경험 사례 하나를 논증의 축으로 삼는다. 전문 용어는 처음 나올 때 풀어 쓴다.",
    "memoir": "시간 순서보다 전환점 순서로 배치한다. 그때의 나와 지금의 나를 구분해 쓴다. 실명과 사실관계는 저자가 확인한 것만 쓴다.",
    "practical": "한 장에 한 가지 행동만 남긴다. 저자의 실패 사례를 먼저 보여 주고 방법을 제시한다. 숫자와 단계는 저자가 준 자료에서만 가져온다.",
    "travel": "장소 정보보다 그곳에서 달라진 감각을 쓴다. 오감 중 두 가지 이상을 한 장면에 넣는다. 현지 정보는 저자가 직접 겪은 것만 쓴다.",
    "screenplay": "S#번호. 장소 / 시간 형식을 지킨다. 지문은 현재형, 카메라에 보이는 것만 쓴다. 대사는 저자 경험 속 실제 말투를 살린다.",
    "children": "짧은 문장과 반복 구조를 쓴다. 어려운 낱말은 쉬운 말로 바꾸되 저자의 따뜻한 말투를 유지한다. 교훈을 직접 말하지 않는다.",
}

MODES = ("coach", "continue", "polish", "draft", "interview", "material")
OUTCOMES = ("pending", "accepted", "edited", "rejected")


# ---------------------------------------------------------------- 저장 위치
def _dir() -> Path:
    d = store.home() / "style"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _cache_dir() -> Path:
    d = store.home() / "cache"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _write_json(path: Path, data) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


# ---------------------------------------------------------------- 원격 DB (공개 읽기)
def _fetch(table: str, params: dict) -> list[dict]:
    url = f"{SUPABASE_URL}/rest/v1/{table}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"apikey": SUPABASE_KEY, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310 (고정된 https 주소)
        return json.loads(r.read().decode("utf-8"))


def _cached(name: str, loader, refresh: bool = False) -> tuple[list[dict], str]:
    """(데이터, 출처) — 출처: live / cache / stale_cache / none"""
    path = _cache_dir() / f"{name}.json"
    cached = _read_json(path, None)
    fresh = cached and time.time() - cached.get("fetched_at", 0) < CACHE_TTL
    if cached and fresh and not refresh:
        return cached["rows"], "cache"
    if not refresh and time.time() - _last_fail.get(name, 0) < RETRY_AFTER:
        return (cached["rows"], "stale_cache") if cached else ([], "none")
    try:
        rows = loader()
        _write_json(path, {"fetched_at": time.time(), "rows": rows})
        return rows, "live"
    except Exception:  # 네트워크 오류 → 오래된 캐시라도 쓴다
        _last_fail[name] = time.time()
        if cached:
            return cached["rows"], "stale_cache"
        return [], "none"


_REF_FIELDS = ("id,genre,rank,region,region_rank,author_name,era,country,copyright,technique_tags,"
               "summary,traits,total_score,score_literary,score_textbook,score_sales,score_influence,"
               "score_style,score_status")


def refs(refresh: bool = False) -> tuple[list[dict], str]:
    def load():
        out, offset = [], 0
        while True:  # PostgREST 기본 페이지 한도를 넘지 않게 나눠 받는다
            page = _fetch("style_refs", {"select": _REF_FIELDS, "order": "genre,rank", "limit": 500, "offset": offset})
            out += page
            if len(page) < 500:
                return out
            offset += 500
    return _cached("style_refs", load, refresh)


def system_prompts(refresh: bool = False) -> list[dict]:
    rows, _ = _cached("style_prompts", lambda: _fetch(
        "style_prompts", {"select": "id,genre,title,prompt,version", "owner_id": "is.null", "is_active": "eq.true"}), refresh)
    if rows:
        return [{**r, "owner": "system"} for r in rows]
    return [{"id": f"default-{g}", "genre": g, "title": "기본", "prompt": p, "version": 1, "owner": "system"}
            for g, p in DEFAULT_PROMPTS.items()]


# ---------------------------------------------------------------- 문체 카드 조회
def browse(genre: str | None = None, region: str | None = None, query: str | None = None,
           copyright: str | None = None, limit: int = 20, offset: int = 0, refresh: bool = False) -> dict:
    rows, source = refs(refresh)
    if genre:
        rows = [r for r in rows if r["genre"] == genre]
    if region:
        rows = [r for r in rows if r.get("region") == region]
    if copyright:
        rows = [r for r in rows if r["copyright"] == copyright]
    if query:
        q = query.strip().lower()
        rows = [r for r in rows if q in r["author_name"].lower() or any(q in t.lower() for t in r.get("technique_tags") or [])
                or q in (r.get("summary") or "").lower()]
    rows = sorted(rows, key=lambda r: (r["genre"], r.get("region") or "", r.get("region_rank") or 999))
    counts = defaultdict(lambda: {"domestic": 0, "foreign": 0})
    for r in refs()[0]:
        counts[r["genre"]][r.get("region", "foreign")] += 1
    return {
        "source": source, "total": len(rows), "criteria": CRITERIA, "criteria_note": CRITERIA_NOTE,
        "counts_by_genre": dict(counts),
        "items": [_card(r) for r in rows[offset: offset + max(1, min(limit, 100))]],
        **({"warning": "문체 카드 DB에 연결하지 못했고 캐시도 없습니다. 인터넷 연결 후 refresh=True로 다시 시도하세요."}
           if source == "none" else {}),
    }


def _card(r: dict) -> dict:
    return {
        "id": r["id"], "genre": r["genre"], "author": r["author_name"], "country": r.get("country"),
        "era": r.get("era"), "region": "국내" if r.get("region") == "domestic" else "해외",
        "region_rank": r.get("region_rank"), "rank": r.get("rank"), "score": r.get("total_score"),
        "score_status": r.get("score_status"),
        "copyright": "저작권 만료" if r["copyright"] == "public_domain" else "저작권 있음(기법만 참고)",
        "techniques": r.get("technique_tags") or [], "summary": r.get("summary"),
    }


def resolve(genre: str, names_or_ids: list[str]) -> tuple[list[dict], list[str]]:
    rows, _ = refs()
    found, missing = [], []
    for key in names_or_ids:
        k = key.strip()
        hit = next((r for r in rows if r["id"] == k), None) or next(
            (r for r in rows if r["genre"] == genre and r["author_name"] == k), None) or next(
            (r for r in rows if r["author_name"] == k), None) or next(
            (r for r in rows if r["genre"] == genre and k in r["author_name"]), None) or next(
            (r for r in rows if k in r["author_name"]), None)
        (found.append(hit) if hit else missing.append(k))
    return found, missing


# ---------------------------------------------------------------- 문체 프롬프트
def _prompts_path() -> Path:
    return _dir() / "prompts.json"


def user_prompts() -> list[dict]:
    return _read_json(_prompts_path(), [])


def list_prompts(genre: str | None = None) -> dict:
    sysp = [p for p in system_prompts() if not genre or p["genre"] == genre]
    mine = [p for p in user_prompts() if (not genre or p["genre"] == genre) and p.get("is_active", True)]
    return {"system": sysp, "mine": mine,
            "how_to": "save_style_prompt로 장르별 내 프롬프트를 만들고, set_project_style로 책에 적용한다. 같은 제목으로 다시 저장하면 버전이 올라간다."}


def save_prompt(genre: str, title: str, prompt: str, ref_ids: list[str]) -> dict:
    if len(prompt) > 4000:
        raise ValueError("프롬프트는 4,000자 이하")
    items = user_prompts()
    prev = [p for p in items if p["genre"] == genre and p["title"] == title]
    for p in prev:
        p["is_active"] = False
    rec = {"id": f"up-{uuid.uuid4().hex[:10]}", "genre": genre, "title": title, "prompt": prompt.strip(),
           "style_ref_ids": ref_ids, "version": (max((p["version"] for p in prev), default=0) + 1),
           "is_active": True, "owner": "me", "created_at": store.now()}
    items.append(rec)
    _write_json(_prompts_path(), items)
    return rec


def get_prompt(prompt_id: str | None, genre: str) -> dict:
    if prompt_id:
        for p in user_prompts() + system_prompts():
            if p["id"] == prompt_id:
                return p
        raise ValueError(f"프롬프트를 찾을 수 없습니다: {prompt_id}")
    return next((p for p in system_prompts() if p["genre"] == genre),
                {"id": f"default-{genre}", "genre": genre, "title": "기본", "prompt": DEFAULT_PROMPTS.get(genre, ""), "version": 1})


def brief_section(p: dict) -> dict:
    """get_writing_brief에 들어가는 문체 섹션."""
    st = p.get("style") or {}
    pr = get_prompt(st.get("prompt_id"), p["genre"])
    cards = st.get("refs") or []
    techniques = sorted({t for c in cards for t in c.get("techniques", [])})
    return {
        "prompt_id": pr["id"], "prompt_title": pr.get("title"), "prompt_version": pr.get("version"),
        "prompt": pr["prompt"],
        "borrow_techniques": techniques,
        "reference_cards": [{"id": c["id"], "techniques": c.get("techniques", [])} for c in cards],
        "usage_rules": USAGE_RULES,
        "log_rule": "AI가 만든 결과(제안·수정·초안)는 record_generation으로 기록하고, 저자의 반응은 update_generation_outcome으로 남긴다.",
    }


# ---------------------------------------------------------------- AI 결과물 기록
def _gen_path() -> Path:
    return _dir() / "generations.jsonl"


def _all_generations() -> list[dict]:
    path = _gen_path()
    if not path.exists():
        return []
    latest: dict[str, dict] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rec = json.loads(line)
            latest[rec["id"]] = rec  # 같은 id의 마지막 줄이 최신 상태
    return list(latest.values())


def _append(rec: dict) -> None:
    with _gen_path().open("a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def record(p: dict, mode: str, output_text: str, input_text: str | None, chapter_no: int | None,
           model: str | None, share: bool) -> dict:
    if mode not in MODES:
        raise ValueError(f"mode: {', '.join(MODES)}")
    sec = brief_section(p)
    rec = {
        "id": f"gen-{uuid.uuid4().hex[:12]}", "project_id": p["id"], "genre": p["genre"], "chapter_no": chapter_no,
        "mode": mode, "style_prompt_id": sec["prompt_id"], "style_prompt_version": sec["prompt_version"],
        "style_ref_ids": [c["id"] for c in sec["reference_cards"]],
        "prompt_snapshot": sec["prompt"], "input_text": input_text, "output_text": output_text,
        "model": model, "outcome": "pending", "final_text": None, "ai_kept": None, "author_share": None,
        "rating": None, "share_for_improvement": bool(share), "created_at": store.now(), "updated_at": store.now(),
    }
    _append(rec)
    return rec


def update_outcome(generation_id: str, outcome: str, final_text: str | None, rating: int | None,
                   share: bool | None) -> dict:
    if outcome not in OUTCOMES:
        raise ValueError(f"outcome: {', '.join(OUTCOMES)}")
    if rating is not None and not 1 <= rating <= 5:
        raise ValueError("rating은 1~5")
    rec = next((g for g in _all_generations() if g["id"] == generation_id), None)
    if not rec:
        raise ValueError(f"기록을 찾을 수 없습니다: {generation_id}")
    rec = dict(rec)
    rec["outcome"] = outcome
    if final_text is not None:
        rec["final_text"] = final_text
    if outcome == "rejected":
        rec["ai_kept"], rec["author_share"] = 0.0, 1.0
    elif outcome == "accepted" and final_text is None:
        rec["ai_kept"], rec["author_share"] = 1.0, 0.0
    elif rec.get("final_text"):
        kept = voice.retention(rec["output_text"], rec["final_text"])  # 최종본 중 AI 출력에서 온 비율
        rec["ai_kept"], rec["author_share"] = kept, round(1 - kept, 3)
    if rating is not None:
        rec["rating"] = rating
    if share is not None:
        rec["share_for_improvement"] = share
    rec["updated_at"] = store.now()
    _append(rec)
    return rec


def list_generations(project_id: str | None = None, limit: int = 20) -> list[dict]:
    gens = [g for g in _all_generations() if not project_id or g["project_id"] == project_id]
    gens.sort(key=lambda g: g["created_at"], reverse=True)
    return [{k: (v[:300] + "…" if isinstance(v, str) and len(v) > 300 else v) for k, v in g.items()} for g in gens[:limit]]


def stats(genre: str | None = None, only_shared: bool = False) -> dict:
    """프롬프트별 성과: 채택률, 저자 몫, 평점. 어떤 문체 프롬프트가 실제로 잘 맞는지 데이터로 본다."""
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for g in _all_generations():
        if genre and g["genre"] != genre:
            continue
        if only_shared and not g.get("share_for_improvement"):
            continue
        groups[(g["genre"], g["style_prompt_id"], g.get("style_prompt_version"), g["mode"])].append(g)
    out = []
    for (gen, pid, ver, mode), items in groups.items():
        decided = [x for x in items if x["outcome"] != "pending"]
        adopted = [x for x in decided if x["outcome"] in ("accepted", "edited")]
        shares = [x["author_share"] for x in decided if x.get("author_share") is not None]
        ratings = [x["rating"] for x in items if x.get("rating")]
        out.append({"genre": gen, "prompt_id": pid, "prompt_version": ver, "mode": mode, "n": len(items),
                    "decided": len(decided),
                    "adopt_rate": round(len(adopted) / len(decided), 3) if decided else None,
                    "avg_author_share": round(sum(shares) / len(shares), 3) if shares else None,
                    "avg_rating": round(sum(ratings) / len(ratings), 2) if ratings else None})
    out.sort(key=lambda x: (x["genre"], -(x["adopt_rate"] or 0)))
    return {"rows": out, "note": "adopt_rate=채택(그대로+수정) 비율, avg_author_share=최종본 중 저자가 직접 쓴 몫. "
                                 "저자 몫이 높으면서 채택률도 높은 프롬프트가 '문체를 돕는' 좋은 프롬프트다."}
