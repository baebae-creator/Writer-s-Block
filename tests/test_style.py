"""문체 라이브러리 테스트 (네트워크 없이 캐시로 검증).

실행: python tests/test_style.py
"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

os.environ["BOOK_MCP_HOME"] = tempfile.mkdtemp(prefix="bookmcp-style-")
os.environ["STYLE_DB_URL"] = "https://invalid.example"  # 원격 실패 → 캐시 사용 경로 검증
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from book_publisher_mcp import server as S  # noqa: E402

home = Path(os.environ["BOOK_MCP_HOME"])
(home / "cache").mkdir(parents=True, exist_ok=True)
rows = [
    {"id": "r1", "genre": "essay", "rank": 1, "region": "domestic", "region_rank": 1, "author_name": "피천득",
     "era": "20세기", "country": "한국", "copyright": "copyrighted", "technique_tags": ["짧은 문장", "회상"],
     "summary": "짧고 맑은 문장", "total_score": 90, "score_status": "estimated"},
    {"id": "r2", "genre": "essay", "rank": 2, "region": "foreign", "region_rank": 1, "author_name": "미셸 드 몽테뉴",
     "era": "16세기", "country": "프랑스", "copyright": "public_domain", "technique_tags": ["자기 탐구", "결론 유보"],
     "summary": None, "total_score": 89, "score_status": "estimated"},
    {"id": "r3", "genre": "novel", "rank": 1, "region": "foreign", "region_rank": 1, "author_name": "어니스트 헤밍웨이",
     "era": "20세기", "country": "미국", "copyright": "public_domain", "technique_tags": ["빙산 이론", "단문"],
     "summary": None, "total_score": 91, "score_status": "estimated"},
]
# 오래된 캐시(만료) → 원격 실패 시 stale_cache로 사용돼야 함
(home / "cache" / "style_refs.json").write_text(json.dumps({"fetched_at": time.time() - 99999, "rows": rows}, ensure_ascii=False))

b = S.browse_style_refs(genre="essay")
assert b["source"] == "stale_cache" and b["total"] == 2, b
assert b["items"][0]["region"] == "국내"
assert S.browse_style_refs(genre="essay", region="해외")["items"][0]["author"] == "미셸 드 몽테뉴"
assert S.browse_style_refs(query="빙산")["total"] == 1

lp = S.list_style_prompts("essay")
assert lp["system"][0]["prompt"].startswith("저자의 문체"), lp  # 원격·캐시 없음 → 내장 기본 프롬프트

sp = S.save_style_prompt("essay", "담백하게", "짧은 문장으로, 장면 하나에서 시작한다.", ["피천득", "몽테뉴", "없는작가"])
assert sp["saved"]["version"] == 1 and len(sp["references"]) == 2 and sp["not_found"] == ["없는작가"], sp
sp2 = S.save_style_prompt("essay", "담백하게", "짧은 문장으로 쓴다. 결론은 열어 둔다.", ["피천득"])
assert sp2["saved"]["version"] == 2
assert len(S.list_style_prompts("essay")["mine"]) == 1  # 최신 버전만

proj = S.create_book_project("essay", "테스트 수필", "배영대")
pid = proj["project_id"] if "project_id" in proj else proj["id"]
st = S.set_project_style(pid, sp2["saved"]["id"], ["피천득", "헤밍웨이"])
assert st["style"]["prompt_version"] == 2 and "단문" in st["style"]["borrow_techniques"], st
assert "note" in st  # 다른 장르 카드

g = S.record_generation(pid, "continue", "그날 바람이 불었다. 나는 창을 닫았다.", input_text="나는 창가에 앉아 있었다.", chapter_no=1)
r = S.update_generation_outcome(g["generation_id"], "edited", final_text="그날 바람이 세게 불었다. 나는 창가를 떠나 오래 서 있었다.", rating=4, share_for_improvement=True)
assert 0 <= r["author_share"] <= 1 and r["rating"] == 4, r
g2 = S.record_generation(pid, "continue", "다른 제안")
S.update_generation_outcome(g2["generation_id"], "rejected")
stats = S.style_prompt_stats("essay")["rows"]
assert stats[0]["n"] == 2 and stats[0]["adopt_rate"] == 0.5, stats
assert S.style_prompt_stats("essay", only_shared=True)["rows"][0]["n"] == 1
assert len(S.list_generations(pid)) == 2
print("OK style library", r)
