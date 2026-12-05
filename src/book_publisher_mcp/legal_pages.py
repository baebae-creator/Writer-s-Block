"""경험서재 앱의 공개 문서(개인정보 처리방침·이용약관·계정 삭제 안내)를 웹 페이지로 보여 준다.
스토어는 누구나 열 수 있는 주소를 요구한다: /legal/privacy, /legal/terms, /legal/delete-account
원본은 legal/*.md. 운영자 이름·연락처는 환경 변수 LEGAL_OWNER_NAME, LEGAL_CONTACT_EMAIL로 채운다.
"""

from __future__ import annotations

import html
import os
import re
from pathlib import Path

DOCS = {"privacy": "privacy.md", "terms": "terms.md", "delete-account": "delete-account.md"}
_DIR = Path(__file__).parent / "legal"
_LIST = re.compile(r"^\s*(?:- |\d+\. )")


def _inline(t: str) -> str:
    t = html.escape(t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    return re.sub(r"\(([a-z0-9.-]+\.(?:or\.kr|go\.kr))", r'(<a href="https://\1">\1</a>', t)


def md_to_html(md: str) -> str:
    out: list[str] = []
    lines = md.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i].rstrip()
        if not line:
            i += 1
            continue
        if line.startswith("|"):  # 표
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                if not all(set(c) <= {"-", ":"} for c in cells):
                    rows.append(cells)
                i += 1
            head, *body = rows
            out.append("<table><thead><tr>" + "".join(f"<th>{_inline(c)}</th>" for c in head) + "</tr></thead><tbody>"
                       + "".join("<tr>" + "".join(f"<td>{_inline(c)}</td>" for c in r) + "</tr>" for r in body)
                       + "</tbody></table>")
            continue
        m = re.match(r"^(#{1,3})\s+(.*)", line)
        if m:
            n = len(m.group(1))
            out.append(f"<h{n}>{_inline(m.group(2))}</h{n}>")
            i += 1
            continue
        if _LIST.match(line):  # 목록(들여쓴 하위 항목 포함)
            tag = "ol" if re.match(r"^\d+\. ", line) else "ul"
            out.append(f"<{tag}>")
            while i < len(lines) and _LIST.match(lines[i]):
                item = _LIST.sub("", lines[i])
                cls = ' class="sub"' if lines[i].startswith("  ") else ""
                out.append(f"<li{cls}>{_inline(item)}</li>")
                i += 1
            out.append(f"</{tag}>")
            continue
        para = [line]
        i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r"^(#|\|)", lines[i]) and not _LIST.match(lines[i]):
            para.append(lines[i].strip())
            i += 1
        out.append(f"<p>{_inline(' '.join(para))}</p>")
    return "\n".join(out)


def render(name: str) -> str:
    if name not in DOCS:
        raise ValueError("문서를 찾을 수 없습니다.")
    md = (_DIR / DOCS[name]).read_text(encoding="utf-8")
    md = md.replace("[운영자 이름]", os.environ.get("LEGAL_OWNER_NAME", "[운영자 이름]"))
    md = md.replace("[연락 이메일]", os.environ.get("LEGAL_CONTACT_EMAIL", "[연락 이메일]"))
    title = md.splitlines()[0].lstrip("# ").strip()
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{html.escape(title)}</title>
<style>
body{{max-width:760px;margin:0 auto;padding:32px 20px 64px;background:#F6F1E8;color:#22201C;
font-family:"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.75;font-size:16px}}
h1{{font-size:26px;margin:0 0 8px}} h2{{font-size:19px;margin:32px 0 8px;border-top:1px solid #E4DED4;padding-top:20px}}
table{{border-collapse:collapse;width:100%;font-size:14px;margin:12px 0;background:#fff}}
th,td{{border:1px solid #E4DED4;padding:8px;text-align:left;vertical-align:top}} th{{background:#EFE4D6}}
li.sub{{margin-left:20px;list-style:circle}} a{{color:#8A5A2B}} p,li,td{{word-break:keep-all}}
nav{{margin-top:40px;font-size:14px}} nav a{{margin-right:16px}}
</style></head><body>{md_to_html(md)}
<nav><a href="/legal/privacy">개인정보 처리방침</a><a href="/legal/terms">이용약관</a><a href="/legal/delete-account">계정 삭제</a></nav>
</body></html>"""
