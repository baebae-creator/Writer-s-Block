"""경험서재 앱 → 출판 MCP 파일 만들기(/api/export) 테스트. Supabase는 가짜 응답으로 대신한다.

실행: python tests/test_cloud_export.py
"""
import io
import json
import os
import sys
import tempfile
import zipfile
from pathlib import Path

os.environ["BOOK_MCP_HOME"] = tempfile.mkdtemp(prefix="bookmcp-export-")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from book_publisher_mcp import cloud_export as C  # noqa: E402

UID, OTHER, BOOK = "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333"
uploads: dict[str, bytes] = {}
patched: list[dict] = []
state = {"me": UID}


def fake_request(method, path, jwt, body=None, headers=None):
    assert jwt == "user-jwt"
    if path == "/auth/v1/user":
        return 200, json.dumps({"id": state["me"]}).encode()
    if path.startswith("/rest/v1/books") and method == "GET":
        return 200, json.dumps([{
            "id": BOOK, "author_id": UID, "title": "파병지의 새해 아침", "subtitle": "경험으로 쓴 짧은 책",
            "genre": "essay", "logline": "아무도 말하지 않던 새해 아침", "cover_style": "classic",
            "cover_primary": "#1F2A44", "cover_secondary": "#E8D9B5",
            "profiles": {"nickname": "배영대", "bio": "해군 대위로 전역했다."},
        }]).encode()
    if path.startswith("/rest/v1/chapters"):
        return 200, json.dumps([
            {"no": 1, "title": "새해 아침", "content": "그날 아침 바다는 조용했다.\n\n## 첫 번째 장면\n\n> 아무도 말하지 않았다.\n\n" + "나는 갑판에 서 있었다. " * 80},
            {"no": 2, "title": "돌아온 뒤", "content": "돌아와서야 그 침묵의 의미를 알았다. " * 60},
            {"no": 3, "title": "쓰지 않은 장", "content": ""},
        ]).encode()
    if path.startswith("/storage/v1/object/sign/"):
        name = path.split("/exports/", 1)[1]
        return 200, json.dumps({"signedURL": f"/object/sign/exports/{name}?token=t"}).encode()
    if path.startswith("/storage/v1/object/exports/") and method == "POST":
        uploads[path.split("/exports/", 1)[1]] = body
        return 200, b"{}"
    if path.startswith("/rest/v1/books") and method == "PATCH":
        patched.append(json.loads(body))
        return 204, b""
    raise AssertionError(f"unexpected {method} {path}")


C._request = fake_request

res = C.export_book("user-jwt", BOOK, ["pdf", "epub", "cover"])
folder = f"{UID}/{BOOK}"
assert set(uploads) == {f"{folder}/cover.png", f"{folder}/book_ebook.pdf", f"{folder}/book.epub"}, uploads.keys()
assert uploads[f"{folder}/book_ebook.pdf"][:4] == b"%PDF"
assert uploads[f"{folder}/cover.png"][:4] == b"\x89PNG"
z = zipfile.ZipFile(io.BytesIO(uploads[f"{folder}/book.epub"]))
assert z.read("mimetype") == b"application/epub+zip"
assert res["chapters"] == 2, res  # 빈 장은 빠진다
assert res["files"]["pdf"]["pages"] >= 4 and res["files"]["pdf"]["url"].startswith(C.SUPABASE_URL + "/storage/v1/object/sign/")
assert patched == [{"pdf_url": f"exports/{folder}/book_ebook.pdf"}]
Path("/tmp/export_test.pdf").write_bytes(uploads[f"{folder}/book_ebook.pdf"])
Path("/tmp/export_cover.png").write_bytes(uploads[f"{folder}/cover.png"])

# 연속 요청은 잠시 막는다
try:
    C.export_book("user-jwt", BOOK)
    raise AssertionError("cooldown")
except C.ExportError as e:
    assert e.status == 429

# 저자가 아니면 거절
C._last_call.clear()
state["me"] = OTHER
try:
    C.export_book("user-jwt", BOOK)
    raise AssertionError("must reject non-author")
except C.ExportError as e:
    assert e.status == 403
print("OK cloud export", {k: v.get("pages", "") for k, v in res["files"].items()})
