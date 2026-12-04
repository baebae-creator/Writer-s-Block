"""책 프로젝트 저장소.

프로젝트 하나 = 폴더 하나.
  <BOOK_MCP_HOME>/projects/<project_id>/project.json   모든 상태
  <BOOK_MCP_HOME>/projects/<project_id>/output/        표지, PDF, EPUB, 마케팅 파일
"""

from __future__ import annotations

import json
import os
import re
import uuid
from datetime import datetime
from pathlib import Path

STAGES = [
    ("genre", "장르·케이스 선택"),
    ("interview", "경험 인터뷰"),
    ("material", "소재 카드 정리"),
    ("outline", "목차 설계"),
    ("draft", "원고 집필"),
    ("review", "원고 검토"),
    ("cover", "표지 디자인"),
    ("build", "PDF·EPUB 제작"),
    ("distribution", "유통·투고"),
    ("marketing", "마케팅"),
]
STAGE_KEYS = [s[0] for s in STAGES]


def home() -> Path:
    base = os.environ.get("BOOK_MCP_HOME") or str(Path.home() / "book-publisher-mcp-data")
    p = Path(base).expanduser()
    (p / "projects").mkdir(parents=True, exist_ok=True)
    return p


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _slug(text: str) -> str:
    s = re.sub(r"[^0-9A-Za-z가-힣]+", "-", text).strip("-")
    return s[:24] or "book"


def project_dir(pid: str) -> Path:
    if not re.fullmatch(r"[0-9A-Za-z가-힣\-]+", pid):
        raise ValueError("project_id 형식이 올바르지 않습니다.")
    d = home() / "projects" / pid
    if not d.exists():
        raise ValueError(f"프로젝트를 찾을 수 없습니다: {pid}")
    return d


def output_dir(pid: str) -> Path:
    d = project_dir(pid) / "output"
    d.mkdir(exist_ok=True)
    return d


def new_project(genre: str, case: str | None, title: str, author: str) -> dict:
    pid = f"{_slug(title)}-{uuid.uuid4().hex[:10]}"
    d = home() / "projects" / pid
    (d / "output").mkdir(parents=True)
    proj = {
        "id": pid,
        "created": now(),
        "updated": now(),
        "stage": "interview",
        "genre": genre,
        "case": case,
        "info": {
            "title": title,
            "subtitle": "",
            "author": author,
            "author_bio": "",
            "publisher": author,  # 자가출판 기본값: 저자명을 펴낸곳으로
            "isbn": "",
            "price": "",
            "pub_date": "",
            "reader": "",
            "core_message": "",
            "tone": "",
            "keywords": [],
        },
        "interview": {},  # question_id -> {question, answer, stage, at}
        "materials": [],  # 소재 카드
        "outline": None,
        "chapters": {},  # "1" -> {title, content, updated, version}
        "reviews": [],
        "cover": {},
        "outputs": {},
        "publishing": {},
        "marketing": {},
        "log": [],
    }
    save(proj)
    return proj


def load(pid: str) -> dict:
    return json.loads((project_dir(pid) / "project.json").read_text(encoding="utf-8"))


def save(proj: dict) -> None:
    proj["updated"] = now()
    d = home() / "projects" / proj["id"]
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / "project.json.tmp"
    tmp.write_text(json.dumps(proj, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(d / "project.json")


def advance(proj: dict, stage: str) -> None:
    """현재 단계보다 뒤 단계일 때만 앞으로 이동."""
    if STAGE_KEYS.index(stage) > STAGE_KEYS.index(proj["stage"]):
        proj["stage"] = stage


def log(proj: dict, msg: str) -> None:
    proj["log"].append({"at": now(), "msg": msg})
    proj["log"] = proj["log"][-200:]


def list_all() -> list[dict]:
    out = []
    for d in sorted((home() / "projects").iterdir()):
        f = d / "project.json"
        if f.exists():
            p = json.loads(f.read_text(encoding="utf-8"))
            out.append(
                {
                    "project_id": p["id"],
                    "title": p["info"]["title"],
                    "genre": p["genre"],
                    "stage": p["stage"],
                    "updated": p["updated"],
                }
            )
    return out


def ordered_chapters(proj: dict) -> list[tuple[int, dict]]:
    return sorted(((int(k), v) for k, v in proj["chapters"].items()), key=lambda x: x[0])
