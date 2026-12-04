"""공개 서재: 이 MCP로 출판한 책을 모두가 둘러보는 공간.

<BOOK_MCP_HOME>/library/<book_id>/
  meta.json      책 정보(제목, 저자, 장르, 소개, 목차, 인용, 샘플 텍스트, 링크, 조회수)
  cover.png      표지
  sample.pdf     샘플 원고(앞 N장)
  book.epub      전체 공개를 고른 경우만
  reviews.json   별점·한줄 리뷰

서버를 클라우드 한 곳에 올려 두면(HTTP 모드) 접속한 모든 사람이 같은 서재를 보고,
웹 브라우저로는 /library 주소에서 표지 그리드와 샘플 읽기 페이지를 볼 수 있다.
"""

from __future__ import annotations

import json
import re
import shutil
from html import escape
from pathlib import Path

from . import analysis, store, voice
from .genres import GENRES

ALLOWED_FILES = {"cover.png", "sample.pdf", "book.epub", "book.pdf"}


def lib_dir() -> Path:
    d = store.home() / "library"
    d.mkdir(exist_ok=True)
    return d


def _book_dir(book_id: str) -> Path:
    if not re.fullmatch(r"[0-9A-Za-z가-힣\-]+", book_id):
        raise ValueError("book_id 형식이 올바르지 않습니다.")
    d = lib_dir() / book_id
    if not (d / "meta.json").exists():
        raise ValueError(f"서재에 없는 책입니다: {book_id}")
    return d


def _read(p: Path, default):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def _write(p: Path, data) -> None:
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(p)


def publish(proj: dict, access: str, buy_links: dict, sample_pdf: str, cover_png: str | None,
            epub: str | None, pdf: str | None, sample_chars: int = 4000) -> dict:
    if access not in ("sample", "full"):
        raise ValueError("access는 sample(샘플만) 또는 full(전체 공개)")
    info = proj["info"]
    d = lib_dir() / proj["id"]
    d.mkdir(exist_ok=True)
    chapters = store.ordered_chapters(proj)
    full_text = "\n\n".join(c.get("content", "") for _, c in chapters)
    first = chapters[0][1].get("content", "") if chapters else ""
    sample = first[:sample_chars]
    if len(first) > sample_chars:
        sample = sample[: sample.rfind("\n") if "\n" in sample[-500:] else sample_chars] + "\n…"
    outline = proj.get("outline") or {}
    old = _read(d / "meta.json", {})
    meta = {
        "book_id": proj["id"],
        "title": info["title"],
        "subtitle": info.get("subtitle", ""),
        "author": info.get("author", ""),
        "author_bio": info.get("author_bio", ""),
        "genre": proj["genre"],
        "genre_name": GENRES[proj["genre"]]["name"],
        "logline": outline.get("logline") or info.get("core_message", ""),
        "intro": proj.get("marketing", {}).get("intro_long") or info.get("core_message", ""),
        "toc": [c.get("title") or f"{n}장" for n, c in chapters],
        "quotes": analysis.quote_candidates(full_text, 5),
        "sample_title": chapters[0][1].get("title", "") if chapters else "",
        "sample_text": sample,
        "chars": len(full_text),
        "authorship": voice.book_authorship(proj["chapters"]),
        "access": access,
        "buy_links": buy_links or {},
        "keywords": info.get("keywords", []),
        "published_at": old.get("published_at") or store.now(),
        "updated_at": store.now(),
        "views": old.get("views", 0),
        "files": [],
    }
    for f in ALLOWED_FILES:
        (d / f).unlink(missing_ok=True)
    if cover_png:
        shutil.copy(cover_png, d / "cover.png")
        meta["files"].append("cover.png")
    shutil.copy(sample_pdf, d / "sample.pdf")
    meta["files"].append("sample.pdf")
    if access == "full":
        if epub:
            shutil.copy(epub, d / "book.epub")
            meta["files"].append("book.epub")
        if pdf:
            shutil.copy(pdf, d / "book.pdf")
            meta["files"].append("book.pdf")
    _write(d / "meta.json", meta)
    return meta


def unpublish(book_id: str) -> None:
    shutil.rmtree(_book_dir(book_id))


def _rating(book_id: str) -> tuple[float, int]:
    r = _read(lib_dir() / book_id / "reviews.json", [])
    if not r:
        return 0.0, 0
    return round(sum(x["rating"] for x in r) / len(r), 1), len(r)


def browse(genre: str | None = None, query: str | None = None, sort: str = "new", limit: int = 30) -> list[dict]:
    books = []
    for d in lib_dir().iterdir():
        m = _read(d / "meta.json", None)
        if not m:
            continue
        if genre and m["genre"] != genre:
            continue
        if query:
            hay = " ".join([m["title"], m.get("subtitle", ""), m["author"], m.get("logline", ""), " ".join(m.get("keywords", []))]).lower()
            if query.lower() not in hay:
                continue
        avg, cnt = _rating(m["book_id"])
        books.append({"book_id": m["book_id"], "title": m["title"], "author": m["author"], "genre": m["genre_name"],
                      "logline": m.get("logline", ""), "access": m["access"], "rating": avg, "reviews": cnt,
                      "views": m.get("views", 0), "published_at": m["published_at"],
                      "author_share": (m.get("authorship") or {}).get("author_share")})
    key = {"new": lambda b: b["published_at"], "popular": lambda b: b["views"], "rating": lambda b: (b["rating"], b["reviews"])}.get(sort)
    if key is None:
        raise ValueError("sort는 new, popular, rating 중 하나")
    books.sort(key=key, reverse=True)
    return books[:limit]


def get(book_id: str, count_view: bool = True) -> dict:
    d = _book_dir(book_id)
    m = _read(d / "meta.json", {})
    if count_view:
        m["views"] = m.get("views", 0) + 1
        _write(d / "meta.json", m)
    avg, cnt = _rating(book_id)
    m["rating"], m["review_count"] = avg, cnt
    m["reviews"] = _read(d / "reviews.json", [])[-20:]
    return m


def add_review(book_id: str, nickname: str, rating: int, comment: str) -> dict:
    d = _book_dir(book_id)
    if not 1 <= int(rating) <= 5:
        raise ValueError("별점은 1~5")
    nickname = (nickname or "익명").strip()[:20]
    comment = (comment or "").strip()[:300]
    r = _read(d / "reviews.json", [])
    item = {"nickname": nickname, "rating": int(rating), "comment": comment, "at": store.now()}
    r.append(item)
    _write(d / "reviews.json", r[-1000:])
    return item


def file_path(book_id: str, name: str) -> Path:
    if name not in ALLOWED_FILES:
        raise ValueError("허용되지 않은 파일")
    p = _book_dir(book_id) / name
    if not p.exists():
        raise ValueError("파일 없음")
    return p


# --------------------------------------------------------------------------- 웹 페이지

_CSS = """
:root{--bg:#f6f3ee;--ink:#1d1d1f;--mute:#77736c;--card:#fff;--line:#e4ded4;--accent:#8a5a2b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:'Noto Serif KR','Nanum Myeongjo',serif;word-break:keep-all}
a{color:inherit;text-decoration:none}
header{padding:40px 24px 8px;max-width:1100px;margin:auto}
header h1{font-size:30px;margin:0 0 6px;letter-spacing:-.5px}header p{color:var(--mute);margin:0;font-family:sans-serif;font-size:14px}
.bar{max-width:1100px;margin:18px auto 0;padding:0 24px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-family:sans-serif}
.chip{padding:6px 12px;border:1px solid var(--line);border-radius:20px;font-size:13px;background:var(--card)}
.chip.on{background:var(--ink);color:#fff;border-color:var(--ink)}
form{margin-left:auto;display:flex;gap:6px}input{padding:8px 12px;border:1px solid var(--line);border-radius:20px;font-size:13px;width:180px}
select{padding:7px;border:1px solid var(--line);border-radius:20px;font-size:13px;background:#fff}
.grid{max-width:1100px;margin:24px auto 60px;padding:0 24px;display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:28px 22px}
.book img,.book .ph{width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:3px;box-shadow:0 8px 20px rgba(0,0,0,.15);background:#ddd}
.book .ph{display:flex;align-items:center;justify-content:center;padding:16px;text-align:center;font-weight:700}
.book h3{font-size:15px;margin:12px 0 2px}.book .a{font-size:13px;color:var(--mute);font-family:sans-serif}
.book .r{font-size:12px;color:var(--accent);font-family:sans-serif;margin-top:3px}
.empty{grid-column:1/-1;text-align:center;color:var(--mute);padding:80px 0;font-family:sans-serif}
.detail{max-width:900px;margin:30px auto 80px;padding:0 24px}
.top{display:grid;grid-template-columns:240px 1fr;gap:36px}@media(max-width:640px){.top{grid-template-columns:1fr}.top img{max-width:220px}}
.top img{width:100%;border-radius:3px;box-shadow:0 12px 28px rgba(0,0,0,.2)}
.meta{font-family:sans-serif;color:var(--mute);font-size:13px}.meta b{color:var(--ink)}
h2.t{font-size:28px;margin:6px 0}.sub{color:var(--mute);margin:0 0 14px}
.btns{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0;font-family:sans-serif}
.btn{padding:10px 16px;border-radius:6px;background:var(--ink);color:#fff;font-size:14px}.btn.o{background:#fff;color:var(--ink);border:1px solid var(--ink)}
section{margin-top:40px}section h4{font-family:sans-serif;font-size:13px;letter-spacing:1px;color:var(--mute);border-bottom:1px solid var(--line);padding-bottom:8px}
blockquote{margin:14px 0;padding-left:14px;border-left:3px solid var(--accent);font-size:17px;line-height:1.7}
.sample{background:var(--card);padding:36px 40px;border-radius:6px;line-height:2;font-size:16.5px;white-space:pre-wrap}
.rv{padding:12px 0;border-bottom:1px solid var(--line);font-family:sans-serif;font-size:14px}.rv .s{color:var(--accent)}
.badge{display:inline-flex;flex-direction:column;gap:2px;margin-top:12px;padding:10px 14px;border:1px solid var(--accent);border-radius:8px;font-family:sans-serif;font-size:12px;color:var(--mute)}.badge b{color:var(--accent);font-size:15px}.badge .src{font-size:11px}
footer{text-align:center;color:var(--mute);font-family:sans-serif;font-size:12px;padding:30px}
"""

_PAGE = """<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><style>{css}</style></head><body>{body}<footer>출판 MCP 공개 서재 · 책을 쓰고 싶다면 Claude에게 "책을 쓰고 싶어"라고 말해 보세요</footer></body></html>"""


def _stars(avg: float) -> str:
    full = int(round(avg))
    return "★" * full + "☆" * (5 - full)


def render_index(base: str, genre: str | None, q: str | None, sort: str) -> str:
    books = browse(genre, q, sort if sort in ("new", "popular", "rating") else "new", 200)
    chips = [f'<a class="chip{" on" if not genre else ""}" href="{base}?sort={sort}">전체</a>']
    for k, g in GENRES.items():
        chips.append(f'<a class="chip{" on" if genre == k else ""}" href="{base}?genre={k}&sort={sort}">{escape(g["name"])}</a>')
    sel = "".join(f'<option value="{v}"{" selected" if sort == v else ""}>{n}</option>' for v, n in (("new", "최신순"), ("popular", "많이 본 순"), ("rating", "별점순")))
    form = (f'<form action="{base}"><input name="q" placeholder="제목·저자·키워드" value="{escape(q or "")}">'
            f'{f"<input type=hidden name=genre value={escape(genre)}>" if genre else ""}<select name="sort" onchange="this.form.submit()">{sel}</select></form>')
    cards = []
    for b in books:
        bid = escape(b["book_id"])
        meta = _read(lib_dir() / b["book_id"] / "meta.json", {})
        img = (f'<img src="{base}/files/{bid}/cover.png" alt="{escape(b["title"])} 표지">'
               if "cover.png" in meta.get("files", []) else f'<div class="ph">{escape(b["title"])}</div>')
        rate = f'{_stars(b["rating"])} {b["rating"]} ({b["reviews"]})' if b["reviews"] else "아직 리뷰 없음"
        if b.get("author_share") is not None:
            rate += f' · 저자 문장 {round(b["author_share"] * 100)}%' 
        cards.append(f'<a class="book" href="{base}/{bid}">{img}<h3>{escape(b["title"])}</h3>'
                     f'<div class="a">{escape(b["author"])} · {escape(b["genre"])}</div><div class="r">{rate}</div></a>')
    if not cards:
        cards = ['<div class="empty">아직 서재에 올라온 책이 없습니다.</div>']
    body = (f'<header><h1>공개 서재</h1><p>각자의 경험으로 쓴 책들 · {len(books)}권</p></header>'
            f'<div class="bar">{"".join(chips)}{form}</div><div class="grid">{"".join(cards)}</div>')
    return _PAGE.format(title="공개 서재", css=_CSS, body=body)


def _auth_badge(m: dict) -> str:
    a = m.get("authorship") or {}
    if not a:
        return ""
    share = round(a.get("author_share", 0) * 100)
    parts = " · ".join(f"{escape(voice.SOURCES.get(k, k))} {round(v * 100)}%" for k, v in a.get("by_source", {}).items())
    return (f'<div class="badge"><b>저자 문장 유지율 {share}%</b><span>최종 원고 중 저자가 직접 쓴 문장에서 온 비율</span>'
            f'<span class="src">{parts}</span></div>')


def render_book(base: str, book_id: str) -> str:
    m = get(book_id, count_view=True)
    bid = escape(m["book_id"])
    img = f'<img src="{base}/files/{bid}/cover.png" alt="표지">' if "cover.png" in m["files"] else ""
    btns = [f'<a class="btn" href="{base}/files/{bid}/sample.pdf">샘플 PDF 읽기</a>']
    if "book.epub" in m["files"]:
        btns.append(f'<a class="btn o" href="{base}/files/{bid}/book.epub">전체 EPUB 받기</a>')
    if "book.pdf" in m["files"]:
        btns.append(f'<a class="btn o" href="{base}/files/{bid}/book.pdf">전체 PDF 받기</a>')
    for name, url in (m.get("buy_links") or {}).items():
        if str(url).startswith(("http://", "https://")):
            btns.append(f'<a class="btn o" href="{escape(url)}" target="_blank" rel="noopener">{escape(name)}에서 구매</a>')
    rating = f'{_stars(m["rating"])} {m["rating"]} · 리뷰 {m["review_count"]}개' if m["review_count"] else "아직 리뷰 없음"
    quotes = "".join(f"<blockquote>{escape(q)}</blockquote>" for q in m.get("quotes", [])[:3])
    toc = "".join(f"<li>{escape(t)}</li>" for t in m.get("toc", []))
    reviews = "".join(f'<div class="rv"><span class="s">{_stars(r["rating"])}</span> <b>{escape(r["nickname"])}</b> · {escape(r["comment"])}</div>'
                      for r in reversed(m.get("reviews", []))) or '<div class="rv">첫 리뷰를 남겨 주세요. (Claude에서 "이 책에 리뷰 남겨줘")</div>'
    body = f"""<div class="detail"><a class="meta" href="{base}">← 서재로</a>
<div class="top" style="margin-top:20px">{img}<div>
<div class="meta">{escape(m['genre_name'])}</div><h2 class="t">{escape(m['title'])}</h2>
<p class="sub">{escape(m.get('subtitle') or '')}</p>
<div class="meta"><b>{escape(m['author'])}</b> · 약 {m['chars']:,}자 · 조회 {m['views']} · {rating}</div>
{_auth_badge(m)}
<p style="font-size:17px;line-height:1.8">{escape(m.get('logline') or '')}</p>
<div class="btns">{''.join(btns)}</div></div></div>
{f'<section><h4>책 소개</h4><p style="line-height:1.9;white-space:pre-wrap">{escape(m["intro"])}</p></section>' if m.get('intro') else ''}
{f'<section><h4>책 속 문장</h4>{quotes}</section>' if quotes else ''}
<section><h4>차례</h4><ol style="line-height:2">{toc}</ol></section>
<section><h4>미리 읽기 · {escape(m.get('sample_title') or '')}</h4><div class="sample">{escape(m.get('sample_text') or '')}</div></section>
{f'<section><h4>지은이</h4><p style="line-height:1.9">{escape(m["author_bio"])}</p></section>' if m.get('author_bio') else ''}
<section><h4>독자 리뷰</h4>{reviews}</section></div>"""
    return _PAGE.format(title=f"{m['title']} - 공개 서재", css=_CSS, body=body)
