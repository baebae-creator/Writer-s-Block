"""전체 흐름 테스트: 에세이 한 권 + 시집 한 권을 만들어 서재에 올리고 웹 페이지까지 확인.

실행: BOOK_MCP_HOME=/tmp/bookmcp-test python tests/test_e2e.py
"""

import os
import sys
import tempfile
import zipfile
from pathlib import Path

os.environ.setdefault("BOOK_MCP_HOME", tempfile.mkdtemp(prefix="bookmcp-"))
os.environ.setdefault("PUBLIC_BASE_URL", "http://localhost:8000")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from book_publisher_mcp import server as S  # noqa: E402

CH1 = """3월 둘째 주 화요일, 부두에는 비가 내렸다.
배낭 끈을 고쳐 매는 손이 자꾸 미끄러졌다. 어머니는 우산을 접은 채로 서 있었다. 젖는 줄도 모르는 사람처럼.
"밥은 꼭 챙겨 먹어라." 그 말이 전부였다. 나는 고개를 끄덕였지만 대답은 하지 않았다. 대답을 하면 목소리가 떨릴 것 같았다.
배가 떠나고 나서야 알았다. 떠나는 사람보다 남는 사람이 더 오래 그 자리에 서 있다는 것을.
***
## 첫 번째 밤
선실의 철제 침대는 생각보다 좁았다. 엔진 소리가 등뼈를 타고 올라왔다. 잠들지 못한 채 천장의 녹슨 나사를 세었다. 열두 개였다.
두려움은 크게 오지 않는다. 그것은 나사 열두 개처럼 작고 정확한 모양으로 온다.
> 견딘다는 것은 버티는 것이 아니라, 매일 같은 일을 다시 시작하는 것이다.
그날 밤 나는 처음으로 일기를 썼다. 첫 문장은 이랬다. 오늘은 아무 일도 일어나지 않았다. 그런데 모든 것이 달라졌다."""

CH2 = """바다 위에서는 시간이 다르게 흐른다. 하루는 길고 한 달은 짧다.
아침 여섯 시 점호, 일곱 시 식사, 여덟 시 정비. 같은 하루가 반복될수록 나는 작은 차이를 찾는 사람이 되었다.
갑판장 김 상사는 말수가 적었다. 대신 매일 아침 갑판 끝에서 담배 대신 사탕을 하나 꺼내 물었다. "끊는 중이야. 십 년째." 그가 웃지도 않고 말했다.
나는 그 말을 오래 생각했다. 십 년 동안 끊는 중이라는 것은, 십 년 동안 매일 다시 결심했다는 뜻이었다.
## 숫자의 위로
출항 후 47일째 되던 날, 처음으로 고향 바다와 같은 색의 물을 보았다. 아무도 눈치채지 못했지만 나는 그날을 달력에 표시했다.
견디는 날들은 숫자로 기억되고, 살아낸 날들은 장면으로 기억된다."""

CH3 = """돌아오는 날에도 비가 왔다. 출발하던 날과 같은 부두, 같은 비였다.
어머니는 이번에는 우산을 쓰고 있었다. 그리고 내가 다가가자 우산을 접었다. 같이 젖으려는 사람처럼.
"밥은 잘 먹었냐." 이번에는 대답할 수 있었다. 네, 잘 먹었어요. 목소리가 떨리지 않았다.
떠나기 전의 나는 강해지고 싶었다. 돌아온 나는 강해지는 것보다 다시 시작하는 법을 배웠다.
그것이 바다가 내게 준 유일한 선물이었고, 가장 큰 선물이었다."""


def main():
    types = S.list_book_types()
    assert len(types) == 8, types
    r = S.create_book_project("essay", "바다 위의 일 년", "배영대", case="career_essay",
                              reader="낯선 곳으로 떠나야 하는 20대", core_message="견딘다는 것은 매일 다시 시작하는 것")
    pid = r["project_id"]
    print("project", pid, r["target_chars"])

    # 인터뷰: 질문을 받고 답하기를 반복
    n = 0
    while True:
        q = S.get_interview_questions(pid, count=3)
        if not q["questions"]:
            break
        S.save_interview_answers(pid, [{"question_id": x["question_id"], "answer": f"테스트 답변 {x['question_id']}: 부두, 비, 어머니의 말"} for x in q["questions"]])
        n += len(q["questions"])
    print("interview answered", n)
    S.save_interview_answers(pid, [{"question_id": "free_c7_1", "question": "어머니가 한 말을 더 기억하나요?", "answer": "밥은 꼭 챙겨 먹어라"}])

    g = S.get_material_extraction_guide(pid)
    assert len(g["answers"]) == n + 1
    cards = [
        {"type": "scene", "title": "출항날 부두", "content": "비, 접은 우산, 어머니", "source": "c5", "tags": ["떠남"], "usable_as": "도입부"},
        {"type": "quote", "title": "어머니의 말", "content": "밥은 꼭 챙겨 먹어라", "source": "free_c7_1", "tags": ["떠남", "귀환"]},
        {"type": "person", "title": "김 상사", "content": "십 년째 담배 끊는 중", "source": "c7", "tags": ["바다"]},
        {"type": "insight", "title": "다시 시작", "content": "견딘다는 것은 매일 다시 시작하는 것", "source": "c11", "tags": ["귀환"]},
        {"type": "fact", "title": "47일째", "content": "출항 후 47일째 고향 바다색", "source": "c6", "verified": False},
    ]
    print("cards", S.save_material_cards(pid, cards)["by_type"])
    st = S.suggest_structures(pid)
    assert "시간순" in st["structures"]
    S.save_outline(pid, "떠나는 날과 돌아오는 날 사이, 바다가 가르쳐 준 다시 시작하는 법", "시간순", [
        {"title": "떠나는 사람보다 남는 사람이", "summary": "출항날", "material_ids": ["m1", "m2"]},
        {"title": "십 년째 끊는 중", "summary": "바다 위의 반복", "material_ids": ["m3", "m5"]},
        {"title": "같이 젖으려는 사람처럼", "summary": "귀환", "material_ids": ["m2", "m4"]},
    ])
    b = S.get_writing_brief(pid, 2)
    assert b["materials"] and b["previous_chapter_ending"] is None
    for i, c in enumerate([CH1, CH2, CH3], 1):
        S.save_chapter(pid, i, c)
    assert S.get_writing_brief(pid, 2)["previous_chapter_ending"]
    rv = S.review_manuscript(pid)
    print("review", rv["stats"], rv["review"]["자동_진단"])

    S.update_book_info(pid, subtitle="견딘다는 것은 매일 다시 시작하는 것", author_bio="해군 장교로 복무하며 바다 위에서 1년을 보냈다.\n지금은 경험을 글로 옮기는 일을 한다.",
                       price="12,000원", pub_date="2026-12-24")
    for style in ["minimal", "classic", "bold", "poetry", "gradient"]:
        c = S.design_cover(pid, style=style)
        Path(c["ebook_png"]["path"]).rename(Path(c["ebook_png"]["path"]).with_name(f"cover_{style}.png"))
    c = S.design_cover(pid, style="minimal", wrap=True, page_count=180)
    print("cover", c["style"], c["wrap"]["spine_mm"], c["wrap"]["total_mm"])

    files = S.build_book_files(pid, trim="a5")
    print("pdf pages", files["pdf"]["pages"], files["pdf"].get("url"))
    eb = S.build_book_files(pid, trim="ebook", formats=["pdf"])
    with zipfile.ZipFile(files["epub"]["path"]) as z:
        names = z.namelist()
        assert names[0] == "mimetype" and z.getinfo("mimetype").compress_type == zipfile.ZIP_STORED
        assert "OEBPS/cover.jpg" in names and "OEBPS/ch03.xhtml" in names
    print("epub ok", len(names))

    d = S.get_distribution_plan(pid, "all")
    assert d["준비된_파일"]["EPUB"]
    sub = S.create_submission_package(pid, [{"name": "가나다출판", "email": "submit@example.com", "note": "『바다의 문장』"}])
    print("submission", sub["emails"][0]["subject"])
    kit = S.create_marketing_kit(pid)
    print("marketing", len(kit["cardnews"]), "cards,", len(kit["threads"]), "threads, quotes:", kit["quotes"][:2])

    lib = S.publish_to_library(pid, access="full", buy_links={"유페이퍼": "https://www.upaper.net/"})
    print("library", lib)

    # 시집 한 권 더
    r2 = S.create_book_project("poetry", "진악산", "배재용")
    p2 = r2["project_id"]
    S.save_interview_answers(p2, [{"question_id": f"c{i}", "answer": "산, 안개, 아버지의 등"} for i in range(1, 12)])
    S.save_material_cards(p2, [{"type": "object", "title": "안개", "content": "새벽 산의 안개"}])
    S.save_outline(p2, "산과 안개 사이에서 부르는 이름들", "4부", [{"title": "1부 새벽"}, {"title": "2부 능선"}])
    S.save_chapter(p2, 1, "### 진악산\n안개가 먼저 산을 오른다\n나는 그 뒤를 따라\n이름을 부른다\n\n돌아보지 않는 등이\n산이 되었다\n### 새벽\n첫 새가 운다\n아무도 깨우지 않으려고")
    S.save_chapter(p2, 2, "### 능선\n바람이 길을 지운다\n그래도 걷는다")
    S.review_manuscript(p2)
    S.design_cover(p2)
    pf = S.build_book_files(p2, trim="46pan")
    print("poetry pdf pages", pf["pdf"]["pages"])
    S.publish_to_library(p2, access="sample")
    S.review_library_book(lib["book_id"], 5, "부두 장면에서 울컥했어요.", "독자1")
    S.review_library_book(lib["book_id"], 4, "짧지만 오래 남는 책.", "독자2")

    br = S.browse_library(sort="rating")
    assert br["count"] == 2 and br["books"][0]["rating"] == 4.5, br
    assert S.browse_library(genre="poetry")["count"] == 1
    assert S.browse_library(query="바다")["count"] == 1
    det = S.get_library_book(lib["book_id"])
    assert det["review_count"] == 2 and "book.epub" in det["files"]
    print("status", S.get_project_status(pid)["next_step"])

    # 웹 라우트
    from starlette.testclient import TestClient

    app = S.mcp.streamable_http_app()
    with TestClient(app) as cl:
        h = cl.get("/library")
        assert h.status_code == 200 and "바다 위의 일 년" in h.text and "진악산" in h.text
        Path(os.environ["BOOK_MCP_HOME"], "library_index.html").write_text(h.text, encoding="utf-8")
        dp = cl.get(f"/library/{lib['book_id']}")
        assert dp.status_code == 200 and "독자1" in dp.text
        Path(os.environ["BOOK_MCP_HOME"], "library_book.html").write_text(dp.text, encoding="utf-8")
        assert cl.get(f"/library/files/{lib['book_id']}/cover.png").status_code == 200
        assert cl.get(f"/library/files/{lib['book_id']}/../meta.json").status_code == 404
        assert cl.get(f"/files/projects/{pid}/book_a5.pdf").status_code == 200
        assert cl.get(f"/files/projects/{pid}/../project.json").status_code == 404
        assert cl.get("/library?genre=poetry").text.count('class="book"') == 1
    print("web ok")
    S.unpublish_from_library(p2)
    assert S.browse_library()["count"] == 1
    print("ALL OK", os.environ["BOOK_MCP_HOME"], pid)


if __name__ == "__main__":
    main()
