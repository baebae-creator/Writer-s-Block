"""원고 간玹 통일 규칙 테스트 — 앱(`app/src/lib/manuscript.ts`)과 같은 결과가 나와야 한다.

실행: python tests/test_manuscript.py
"""
import sys
import tempfile
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from book_publisher_mcp import manuscript as M  # noqa: E402
from book_publisher_mcp.epub_builder import build_epub  # noqa: E402
from book_publisher_mcp.pdf_builder import build_pdf  # noqa: E402

PROSE = (
    "첫 문단입니다.  같은 줄에 이어 씁니다.\n"
    "줄이 바뀌었지만 같은 문단입니다.\n\n\n"
    "둘째 문단입니다.\n\n"
    "## 소제목\n\n"
    "  > 인용 줄입니다.\n"
    "> 인용 둘째 줄\n\n"
    "***\n\n"
    "끝 문단."
)

failures: list[str] = []


def check(name: str, got, want) -> None:
    if got != want:
        failures.append(f"{name}\n  got : {got!r}\n  want: {want!r}")


# 1) 산문: 문단 안 줄바꿈은 잇고, 빈 줄은 하나로, 앞 공백은 지운다.
check(
    "prose normalize",
    M.normalize(PROSE, "essay"),
    "첫 문단입니다. 같은 줄에 이어 씁니다. 줄이 바뀌었지만 같은 문단입니다.\n\n둘째 문단입니다.\n\n"
    "## 소제목\n\n> 인용 줄입니다.\n\n> 인용 둘째 줄\n\n***\n\n끝 문단.",
)
check(
    "prose blocks",
    [k for k, _ in M.blocks(PROSE, "essay")],
    ["para", "para", "h2", "quote", "quote", "break", "para"],
)

# 2) 빈 줄이 하나도 없으면 줄마다 문단(저자가 줄 단위로 쓴 원고).
check("no blank lines", M.normalize("한 줄.\n두 줄.\n세 줄.", "essay"), "한 줄.\n\n두 줄.\n\n세 줄.")

# 3) 시: 행을 잇지 않고, 빈 줄은 연 구분 하나로만.
poem = "창문에 서리가 앉는다\n손끝으로 한 줄을 긋는다\n\n\n그 너머로 아버지의 밭이 보인다\n나는 오래 서 있다\n"
check("poetry normalize", M.normalize(poem, "poetry"), "창문에 서리가 앉는다\n손끝으로 한 줄을 긋는다\n\n그 너머로 아버지의 밭이 보인다\n나는 오래 서 있다")
check("poetry stanza count", len(M.blocks(poem, "poetry")), 2)

# 4) 장 번호가 건너뛰어도(1·5·9) 파일에는 1·2·3으로 들어간다.
proj = {
    "id": "test-book",
    "genre": "essay",
    "info": {"title": "간격 시험", "subtitle": "", "author": "테스트", "publisher": "테스트", "author_bio": ""},
    "chapters": {
        "1": {"title": "첫 장", "content": "첫 문단.\n\n둘째 문단."},
        "5": {"title": "건너뛴 장", "content": "내용"},
        "9": {"title": "마지막 장", "content": "마지막"},
    },
}
out = Path(tempfile.mkdtemp())
build_pdf(proj, out / "t.pdf", "ebook", "myeongjo")
build_epub(proj, out / "t.epub", None)
with zipfile.ZipFile(out / "t.epub") as z:
    names = sorted(n for n in z.namelist() if n.startswith("OEBPS/ch"))
    check("epub chapter files", names, ["OEBPS/ch01.xhtml", "OEBPS/ch02.xhtml", "OEBPS/ch03.xhtml"])
    body = z.read("OEBPS/ch02.xhtml").decode()
    check("epub renumbered label", "2장" in body, True)
    check("epub no skipped label", "5장" in body, False)
    first = z.read("OEBPS/ch01.xhtml").decode()
    check("epub paragraph count", first.count("<p>"), 2)

# 5) to_project는 본문이 있는 장만 1..N으로 다시 매긴다.
from book_publisher_mcp import cloud_export as C  # noqa: E402

book = {
    "id": "b",
    "genre": "essay",
    "title": "제목",
    "chapters": [
        {"no": 9, "title": "셋", "content": "본문"},
        {"no": 1, "title": "하나", "content": "본문"},
        {"no": 3, "title": "빈 장", "content": "   "},
    ],
    "profiles": {"nickname": "저자"},
}
chapter_map = C.to_project(book)["chapters"]
check("to_project keys", list(chapter_map.keys()), ["1", "2"])
check("to_project order", [chapter_map["1"]["title"], chapter_map["2"]["title"]], ["하나", "셋"])

if failures:
    print("\n\n".join(failures))
    print(f"\n{len(failures)}개 실패")
    sys.exit(1)
print("manuscript: 모두 통과")
