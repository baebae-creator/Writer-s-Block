"""원고 간격 통일 — 앱(읽기 화면)과 같은 규칙으로 문단을 나눈다.

규칙은 앱의 `src/lib/manuscript.ts`와 같다.
1) 줄바꿈을 '\\n'으로 맞추고 줄 앞뒤 공백을 지운다.
2) 빈 줄이 여러 개면 한 개로 줄인다.
3) 산문은 한 문단 안의 줄바꿈을 공백으로 잇는다(빈 줄이 하나도 없으면 줄마다 문단).
4) 시·가사는 줄바꿈이 행이다. 잇지 않고, 빈 줄은 연 구분으로 둔다.
5) '#', '>', '***', '---' 표기 줄은 언제나 따로 한 블록이다.

블록 종류: para / h2 / h3 / quote / break / pagebreak
"""

from __future__ import annotations

import re

LINE_GENRES = {"poetry", "lyrics"}

_MARKER = re.compile(r"^(#{1,6}\s|>\s?|\*{3}$|-{3}$)")


def normalize(text: str, genre: str = "") -> str:
    if not text:
        return ""
    raw = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [re.sub(r"^[ \t]+(?=\S)", "", line.rstrip(" \t")) for line in raw.split("\n")]
    line_based = genre in LINE_GENRES

    if line_based:
        out: list[str] = []
        blank = False
        for line in lines:
            if not line.strip():
                if out and not blank:
                    out.append("")
                    blank = True
                continue
            out.append(line)
            blank = False
        while out and out[-1] == "":
            out.pop()
        while out and out[0] == "":
            out.pop(0)
        return "\n".join(out)

    has_blank = bool(re.search(r"\n[ \t]*\n", raw))
    one_per_line = not has_blank

    blocks: list[str] = []
    current: list[str] = []

    def flush() -> None:
        joined = re.sub(r"\s+", " ", " ".join(current)).strip()
        if joined:
            blocks.append(joined)
        current.clear()

    for line in lines:
        stripped = line.strip()
        if not stripped:
            flush()
            continue
        if _MARKER.match(stripped):
            flush()
            blocks.append(stripped)
            continue
        if one_per_line:
            flush()
            blocks.append(stripped)
            continue
        current.append(stripped)
    flush()
    return "\n\n".join(blocks)


def blocks(text: str, genre: str = "") -> list[tuple[str, str]]:
    """(종류, 글) 목록. 화면·PDF·EPUB이 같은 문단 수를 갖게 한다."""
    out: list[tuple[str, str]] = []
    for chunk in re.split(r"\n{2,}", normalize(text, genre)):
        chunk = chunk.strip()
        if not chunk:
            continue
        if chunk in ("***", "* * *"):
            out.append(("break", "***"))
        elif chunk == "---":
            out.append(("pagebreak", "---"))
        elif chunk.startswith("### "):
            out.append(("h3", re.sub(r"^#+\s*", "", chunk)))
        elif chunk.startswith("## "):
            out.append(("h2", re.sub(r"^#+\s*", "", chunk)))
        elif chunk.startswith(">"):
            out.append(("quote", re.sub(r"^>\s?", "", chunk, flags=re.MULTILINE)))
        else:
            out.append(("para", chunk))
    return out
