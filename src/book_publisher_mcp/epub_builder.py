"""EPUB 3 만들기 (외부 라이브러리 없이 zip으로 직접 구성).

유페이퍼, 리디, 교보 등 전자책 유통사에 올릴 수 있는 기본 구조:
mimetype / META-INF/container.xml / OEBPS/{content.opf, nav.xhtml, toc.ncx, style.css, cover.jpg, chXX.xhtml}
"""

from __future__ import annotations

import re
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from xml.sax.saxutils import escape

from PIL import Image

CSS = """
body { font-family: serif; line-height: 1.8; margin: 0 5%; word-break: keep-all; }
h1 { font-size: 1.4em; margin: 2.5em 0 1.5em; }
h2 { font-size: 1.15em; margin: 1.8em 0 0.8em; }
p { text-indent: 1em; margin: 0 0 0.4em; text-align: justify; }
p.poem { text-indent: 0; text-align: left; margin: 0; }
p.kids { text-indent: 0; text-align: center; font-size: 1.3em; }
p.break { text-indent: 0; text-align: center; margin: 1.2em 0; }
p.sc-head { text-indent: 0; font-family: sans-serif; font-weight: bold; background: #eee; padding: 0.2em 0.4em; margin-top: 1.4em; }
p.sc-act { text-indent: 0; }
p.sc-dlg { text-indent: -5em; padding-left: 5em; }
p.sc-trans { text-indent: 0; text-align: right; font-family: sans-serif; font-weight: bold; }
blockquote { margin: 1em 1.5em; color: #444; font-family: sans-serif; }
.chapno { color: #888; font-size: 0.8em; margin-top: 3em; }
.title { text-align: center; margin-top: 30%; }
.cover { text-align: center; margin: 0; padding: 0; }
.cover img { max-width: 100%; max-height: 100%; }
"""


def _x(t: str) -> str:
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escape(t))


def _page(title: str, body: str) -> str:
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko">
<head><meta charset="utf-8"/><title>{escape(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
{body}
</body>
</html>"""


def _screenplay_html(content: str) -> str:
    from .screenplay import parse

    out = []
    for b in parse(content):
        t = b["type"]
        if t == "scene":
            out.append(f'<p class="sc-head">{_x(b["raw"])}</p>')
        elif t == "action":
            out.append(f'<p class="sc-act">{"(" + _x(b["text"]) + ")" if b.get("short") else _x(b["text"])}</p>')
        elif t == "dialogue":
            paren = f"({_x(b['paren'])}) " if b["paren"] else ""
            out.append(f'<p class="sc-dlg"><b>{_x(b["name"])}</b>&#160;&#160;{paren}{_x(b["text"])}</p>')
        elif t == "narration":
            out.append(f'<p class="sc-dlg"><b>NA</b>&#160;&#160;{_x(b["text"])}</p>')
        else:
            out.append(f'<p class="sc-trans">{_x(b["text"])}</p>')
    return "\n".join(out)


def _content_html(content: str, genre: str) -> str:
    if genre == "screenplay":
        return _screenplay_html(content)
    out = []
    poem = genre == "poetry"
    kids = genre == "children"
    for raw in content.replace("\r\n", "\n").split("\n"):
        s = raw.strip()
        if not s:
            if poem or kids:
                out.append('<p class="poem">&#160;</p>')
            continue
        if s == "---":
            out.append('<p class="break">&#160;</p>')
        elif s in ("***", "* * *"):
            out.append('<p class="break">*   *   *</p>')
        elif s.startswith("### "):
            out.append(f"<h2>{_x(s[4:])}</h2>")
        elif s.startswith("## "):
            out.append(f"<h2>{_x(s[3:])}</h2>")
        elif s.startswith(">"):
            out.append(f"<blockquote>{_x(s.lstrip('> '))}</blockquote>")
        else:
            cls = ' class="poem"' if poem else ' class="kids"' if kids else ""
            out.append(f"<p{cls}>{_x(s)}</p>")
    return "\n".join(out)


def build_epub(proj: dict, out_path: Path, cover_png: str | None) -> dict:
    from . import store

    info = proj["info"]
    genre = proj["genre"]
    book_id = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, proj['id'])}"
    modified = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    unit = {"poetry": "부", "screenplay": "화"}.get(genre, "장")
    chapters = store.ordered_chapters(proj)

    files: list[tuple[str, str, str]] = []  # (id, href, media-type)
    spine: list[str] = []
    nav_items: list[tuple[str, str]] = []

    with zipfile.ZipFile(out_path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", """<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>""", compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/style.css", CSS, compress_type=zipfile.ZIP_DEFLATED)
        files.append(("css", "style.css", "text/css"))

        if cover_png:
            from io import BytesIO

            buf = BytesIO()
            Image.open(cover_png).convert("RGB").save(buf, "JPEG", quality=90)
            z.writestr("OEBPS/cover.jpg", buf.getvalue())
            files.append(("cover-image", "cover.jpg", "image/jpeg"))
            z.writestr("OEBPS/cover.xhtml", _page("표지", '<div class="cover"><img src="cover.jpg" alt="표지"/></div>'), compress_type=zipfile.ZIP_DEFLATED)
            files.append(("cover", "cover.xhtml", "application/xhtml+xml"))
            spine.append("cover")

        title_body = f'<div class="title"><h1>{escape(info["title"])}</h1>'
        if info.get("subtitle"):
            title_body += f"<p>{escape(info['subtitle'])}</p>"
        title_body += f"<p>{escape(info.get('author', ''))}</p></div>"
        title_body += f"<p style='margin-top:4em;font-size:0.8em'>© {datetime.now().year} {escape(info.get('author',''))}. 무단 전재와 복제를 금합니다.</p>"
        z.writestr("OEBPS/title.xhtml", _page(info["title"], title_body), compress_type=zipfile.ZIP_DEFLATED)
        files.append(("titlepage", "title.xhtml", "application/xhtml+xml"))
        spine.append("titlepage")

        for no, ch in chapters:
            t = ch.get("title") or f"{no}{unit}"
            href = f"ch{no:02d}.xhtml"
            body = f'<p class="chapno">{no}{unit}</p><h1>{escape(t)}</h1>\n' + _content_html(ch.get("content", ""), genre)
            z.writestr(f"OEBPS/{href}", _page(t, body), compress_type=zipfile.ZIP_DEFLATED)
            files.append((f"ch{no:02d}", href, "application/xhtml+xml"))
            spine.append(f"ch{no:02d}")
            nav_items.append((href, t))

        if info.get("author_bio"):
            bio = "<h1>지은이 소개</h1>" + "".join(f"<p>{escape(p)}</p>" for p in info["author_bio"].split("\n") if p.strip())
            z.writestr("OEBPS/author.xhtml", _page("지은이 소개", bio), compress_type=zipfile.ZIP_DEFLATED)
            files.append(("author", "author.xhtml", "application/xhtml+xml"))
            spine.append("author")
            nav_items.append(("author.xhtml", "지은이 소개"))

        nav = "<nav epub:type=\"toc\" id=\"toc\"><h1>차례</h1><ol>" + "".join(
            f'<li><a href="{h}">{escape(t)}</a></li>' for h, t in nav_items) + "</ol></nav>"
        z.writestr("OEBPS/nav.xhtml", _page("차례", nav), compress_type=zipfile.ZIP_DEFLATED)

        ncx_points = "".join(
            f'<navPoint id="np{i}" playOrder="{i}"><navLabel><text>{escape(t)}</text></navLabel><content src="{h}"/></navPoint>'
            for i, (h, t) in enumerate(nav_items, 1))
        z.writestr("OEBPS/toc.ncx", f"""<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="{book_id}"/></head>
<docTitle><text>{escape(info['title'])}</text></docTitle>
<navMap>{ncx_points}</navMap></ncx>""", compress_type=zipfile.ZIP_DEFLATED)

        manifest = "\n".join(
            f'<item id="{i}" href="{h}" media-type="{m}"{" properties=\"cover-image\"" if i == "cover-image" else ""}/>'
            for i, h, m in files)
        manifest += '\n<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
        manifest += '\n<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
        spine_xml = "\n".join(f'<itemref idref="{i}"/>' for i in spine)
        isbn = info.get("isbn")
        opf = f"""<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="ko">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">{escape(isbn) if isbn else book_id}</dc:identifier>
<dc:title>{escape(info['title'])}</dc:title>
<dc:creator>{escape(info.get('author', ''))}</dc:creator>
<dc:publisher>{escape(info.get('publisher') or info.get('author', ''))}</dc:publisher>
<dc:language>ko</dc:language>
<meta property="dcterms:modified">{modified}</meta>
{'<meta name="cover" content="cover-image"/>' if cover_png else ''}
</metadata>
<manifest>
{manifest}
</manifest>
<spine toc="ncx">
{spine_xml}
</spine>
</package>"""
        z.writestr("OEBPS/content.opf", opf, compress_type=zipfile.ZIP_DEFLATED)

    return {"path": str(out_path), "chapters": len(chapters)}
