"""경험서재 앱 연동: 앱(Supabase)에 저장된 책을 받아 표지·PDF·EPUB을 만들고 저자 전용 저장소에 올린다.

흐름
1) 앱이 로그인 토큰(JWT)과 book_id를 POST /api/export 로 보낸다.
2) 그 토큰으로 Supabase를 읽는다 → RLS가 그대로 적용되어 본인 책만 읽힌다. 저자 본인이 아니면 거절한다.
3) 출판 MCP의 표지(cover.py)·PDF(pdf_builder)·EPUB(epub_builder) 엔진으로 파일을 만든다.
4) Supabase Storage의 비공개 버킷 exports/<사용자 id>/<책 id>/ 에 올리고, 1시간짜리 서명 링크를 돌려준다.

비밀 키(service_role)는 쓰지 않는다. 모든 접근은 사용자 본인 권한으로만 한다.
"""

from __future__ import annotations

import json
import os
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import cover

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://zmqxjaqiugnsqllqwcps.supabase.co").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_YY9sJsiDQL0qYBUwZx5o2Q_76ylShVt")
BUCKET = "exports"
LINK_SECONDS = 3600
FORMATS = ("pdf", "epub", "cover")
COOLDOWN = 5  # 같은 사용자의 연속 요청 간격(초) — 서버가 절전에서 깨어나는 동안 두 번 눌리는 것만 막는다
_last_call: dict[str, float] = {}


class ExportError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


# ------------------------------------------------------------------ Supabase 호출 (사용자 권한)
def _request(method: str, path: str, jwt: str, body: bytes | None = None,
             headers: dict | None = None) -> tuple[int, bytes]:
    h = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {jwt}", **(headers or {})}
    req = urllib.request.Request(f"{SUPABASE_URL}{path}", data=body, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:  # noqa: S310 (고정된 https 주소)
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def _json(method: str, path: str, jwt: str, payload=None, prefer: str | None = None):
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if prefer:
        headers["Prefer"] = prefer
    status, raw = _request(method, path, jwt, json.dumps(payload).encode() if payload is not None else None, headers)
    # 3xx(예: PostgREST 300 PGRST201 'which relationship?')는 성공이 아니다. 본문을 오류로 올린다.
    if status >= 300:
        raise ExportError(f"Supabase 오류({status}): {raw[:300].decode('utf-8', 'replace')}", 502 if status >= 500 else 400)
    return json.loads(raw) if raw else None


def current_user(jwt: str) -> str:
    status, raw = _request("GET", "/auth/v1/user", jwt)
    if status != 200:
        raise ExportError("로그인이 만료되었습니다. 다시 로그인해 주세요.", 401)
    return json.loads(raw)["id"]


def load_book(jwt: str, book_id: str) -> dict:
    q = urllib.parse.quote
    # books↔profiles 임베드는 FK를 반드시 지정한다. 지정하지 않으면 read_passes·reading_progress까지
    # 다대다 관계로 보여 PostgREST가 300(PGRST201)을 돌려주고, 그 응답이 dict라 rows[0]에서 터졌다.
    rows = _json("GET", f"/rest/v1/books?id=eq.{q(book_id)}&select=id,author_id,title,subtitle,genre,logline,"
                        f"cover_style,cover_primary,cover_secondary,cover_url,profiles!books_author_id_fkey(nickname,bio)", jwt)
    if not isinstance(rows, list) or not rows:
        raise ExportError("책을 찾을 수 없습니다.", 404)
    chapters = _json("GET", f"/rest/v1/chapters?book_id=eq.{q(book_id)}&select=no,title,content&order=no", jwt)
    return {**rows[0], "chapters": chapters or []}


def to_project(book: dict) -> dict:
    """앱의 책 데이터를 출판 MCP 엔진이 읽는 프로젝트 형식으로 바꾼다.

    장 번호는 여기서 1, 2, 3…으로 다시 매긴다. 앱에서 장을 지우거나 어떤 장을 쓰지 못해
    번호가 건너뛰어도(예: 15, 16, 18장) 책에는 빈 번호 없이 차례대로 들어간다.
    """
    prof = book.get("profiles") or {}
    written = sorted(
        [c for c in book["chapters"] if (c.get("content") or "").strip()],
        key=lambda c: c.get("no") or 0,
    )
    chapters = {str(i): {"title": c["title"], "content": c["content"]} for i, c in enumerate(written, start=1)}
    return {
        "id": book["id"],
        "genre": book["genre"],
        "info": {
            "title": book["title"],
            "subtitle": book.get("subtitle") or "",
            "author": prof.get("nickname") or "",
            "author_bio": prof.get("bio") or "",
            "publisher": "경험서재",
            "core_message": book.get("logline") or "",
        },
        "chapters": chapters,
        "outputs": {},
    }


# ------------------------------------------------------------------ 저장소
def upload(jwt: str, path: str, data: bytes, content_type: str) -> None:
    status, raw = _request("POST", f"/storage/v1/object/{BUCKET}/{path}", jwt, data,
                           {"Content-Type": content_type, "x-upsert": "true"})
    if status >= 400:
        raise ExportError(f"파일 업로드 실패({status}): {raw[:200].decode('utf-8', 'replace')}", 502)


def signed_url(jwt: str, path: str) -> str:
    res = _json("POST", f"/storage/v1/object/sign/{BUCKET}/{path}", jwt, {"expiresIn": LINK_SECONDS})
    link = res.get("signedURL") or res.get("signedUrl")
    return f"{SUPABASE_URL}/storage/v1{link}" if link.startswith("/") else link


def _fetch_cover_photo(url: str, out: Path) -> Path | None:
    """저자가 올린 표지 사진(우리 Supabase covers 버킷의 공개 주소만)을 내려받는다. 실패하면 None(자리 표시로 그린다)."""
    prefix = f"{SUPABASE_URL}/storage/v1/object/public/covers/"
    if not url.startswith(prefix) or ".." in url:
        return None
    try:
        with urllib.request.urlopen(url, timeout=20) as r:  # noqa: S310 — 우리 버킷 주소만 받는다
            data = r.read(12 * 1024 * 1024 + 1)
        if len(data) > 12 * 1024 * 1024:
            return None
        path = out / "photo"
        path.write_bytes(data)
        return path
    except Exception:  # noqa: BLE001
        return None


# ------------------------------------------------------------------ 만들기
def export_book(jwt: str, book_id: str, formats: list[str] | None = None, trim: str = "ebook") -> dict:
    formats = [f for f in (formats or ["pdf", "epub"]) if f in FORMATS] or ["pdf", "epub"]
    if trim not in cover.TRIMS:
        raise ExportError(f"trim: {', '.join(cover.TRIMS)}")
    uid = current_user(jwt)
    now = time.time()
    if now - _last_call.get(uid, 0) < COOLDOWN:
        raise ExportError("방금 파일을 만들었습니다. 잠시 후 다시 시도해 주세요.", 429)
    # 쿨다운은 '성공한 뒤'에만 시작한다. 실패하거나 두 번 눌러도 사용자가 잠기지 않게 한다.
    try:
        result = _export_book_body(jwt, book_id, formats, trim, uid)
    except Exception:
        _last_call.pop(uid, None)  # 실패한 요청은 사용자를 잠그지 않는다
        raise
    _last_call[uid] = time.time()
    return result


def _export_book_body(jwt: str, book_id: str, formats: list[str], trim: str, uid: str) -> dict:
    from .epub_builder import build_epub
    from .pdf_builder import build_pdf

    book = load_book(jwt, book_id)
    if book["author_id"] != uid:
        raise ExportError("저자 본인만 파일을 만들 수 있습니다.", 403)
    proj = to_project(book)
    if not proj["chapters"]:
        raise ExportError("쓴 장이 없습니다. 한 장 이상 쓴 뒤 다시 시도해 주세요.")

    from . import themes

    style = book.get("cover_style") or ""
    theme = style if style in themes.THEMES else None
    if not theme and style not in cover.STYLES:
        # 표지를 고르지 않은 책: 원고를 읽고 테마 12종 가운데 하나를 고른다(앱의 추천과 같은 규칙).
        text = "\n".join([proj["info"].get("title", "")] + [c.get("content", "") for c in proj["chapters"].values()])
        theme = themes.suggest(book["genre"], text)
        style = theme
    if not theme and style == "photo":
        style = cover.DEFAULT_STYLE.get(book["genre"], "minimal")
    colors = (book.get("cover_primary") or "#F4EFE6", book.get("cover_secondary") or "#2E3A3F")

    out = Path(tempfile.mkdtemp(prefix="gs-export-"))
    cover_path = out / "cover.png"
    if theme and themes.THEMES[theme].get("photo"):
        photo = _fetch_cover_photo(book.get("cover_url") or "", out)
        if photo:
            proj["info"]["photo"] = str(photo)
    if theme:
        custom = colors if colors[0] != "#F4EFE6" else None
        themes.render_front(proj["info"], theme, (1600, 2400), custom).save(cover_path)
    else:
        cover.render_front(proj["info"], style, colors, (1600, 2400)).save(cover_path)

    folder = f"{uid}/{book_id}"
    files: dict[str, dict] = {}
    if "cover" in formats:
        upload(jwt, f"{folder}/cover.png", cover_path.read_bytes(), "image/png")
        files["cover"] = {"url": signed_url(jwt, f"{folder}/cover.png"), "name": "cover.png"}
    if "pdf" in formats:
        pdf_path = out / f"book_{trim}.pdf"
        r = build_pdf(proj, pdf_path, trim, "myeongjo", str(cover_path) if trim == "ebook" else None, theme=theme)
        upload(jwt, f"{folder}/{pdf_path.name}", pdf_path.read_bytes(), "application/pdf")
        files["pdf"] = {"url": signed_url(jwt, f"{folder}/{pdf_path.name}"), "name": pdf_path.name, "pages": r["pages"]}
    if "epub" in formats:
        epub_path = out / "book.epub"
        build_epub(proj, epub_path, str(cover_path))
        upload(jwt, f"{folder}/book.epub", epub_path.read_bytes(), "application/epub+zip")
        files["epub"] = {"url": signed_url(jwt, f"{folder}/book.epub"), "name": "book.epub"}

    # 책에 파일 위치를 남긴다(경로만 저장, 링크는 매번 새로 발급)
    if "pdf" in files:
        _json("PATCH", f"/rest/v1/books?id=eq.{urllib.parse.quote(book_id)}", jwt,
              {"pdf_url": f"{BUCKET}/{folder}/{files['pdf']['name']}"}, prefer="return=minimal")
    return {"book_id": book_id, "trim": trim, "cover_style": style, "files": files,
            "expires_in": LINK_SECONDS, "chapters": len(proj["chapters"])}
