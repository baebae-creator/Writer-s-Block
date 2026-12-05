"""출판 MCP의 인터뷰 질문 은행(genres.py)을 앱과 Edge Function용 TypeScript로 내보낸다.
질문을 고칠 때는 genres.py만 고치고 이 스크립트를 다시 실행한다.
실행: python scripts/gen_interview_bank.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from book_publisher_mcp.genres import COMMON_INTERVIEW, GENRES  # noqa: E402

bank = {
    "common": [{"stage": s["stage"], "purpose": s["purpose"],
                "questions": [{"id": q[0], "text": q[1]} for q in s["questions"]]} for s in COMMON_INTERVIEW],
    "genre": {k: [{"id": q[0], "text": q[1]} for q in g["interview"]] for k, g in GENRES.items()},
}
ts = ("// 자동 생성 파일: scripts/gen_interview_bank.py (원본: src/book_publisher_mcp/genres.py). 직접 고치지 마세요.\n"
      "export type Question = { id: string; text: string };\n"
      "export type Stage = { stage: string; purpose: string; questions: Question[] };\n"
      f"export const BANK: {{ common: Stage[]; genre: Record<string, Question[]> }} = {json.dumps(bank, ensure_ascii=False, separators=(",", ":"))};\n\n"
      "/** 장르별 전체 질문 순서: 공통 5단계 + 장르 단계 */\n"
      "export function stagesFor(genre: string): Stage[] {\n"
      "  return [...BANK.common, { stage: '6_장르', purpose: '장르에 맞게 재료를 다듬는 질문', questions: BANK.genre[genre] ?? [] }];\n"
      "}\n")
for out in [ROOT / "app/src/lib/interviewBank.ts", ROOT / "app/supabase/functions/ai/interviewBank.ts"]:
    out.write_text(ts, encoding="utf-8")
    print("wrote", out.relative_to(ROOT))

# ---- 앱 전용: 장르별 목차 구조·장 단위 (원본 genres.py)
try:
    from book_publisher_mcp.server import MATERIAL_TYPES  # noqa: E402
except ModuleNotFoundError:  # MCP 서버 패키지 없이도 생성되도록(값은 server.py와 같다)
    MATERIAL_TYPES = {
        "scene": "장면: 특정 시간·장소에서 일어난 구체적 사건(감각 디테일 포함)",
        "person": "인물: 이야기 속 사람과 그 사람의 말버릇·행동",
        "emotion": "감정: 그때와 지금의 감정, 그 사이의 거리",
        "insight": "통찰: 경험이 남긴 원칙·믿음·질문",
        "quote": "말: 실제로 들은 말, 저자가 한 인상적인 표현(원문 그대로)",
        "object": "사물·장소: 상징이 될 수 있는 물건이나 공간",
        "fact": "사실·숫자: 날짜, 금액, 통계 등 확인이 필요한 정보",
    }
from book_publisher_mcp.cover import DEFAULT_STYLE as COVER_DEFAULT, STYLES as COVER_STYLES  # noqa: E402

data = {
    "structures": {k: g["structures"] for k, g in GENRES.items()},
    "chapterUnit": {k: g["chapter_unit"] for k, g in GENRES.items()},
    "materialTypes": {k: {"name": v.split(":")[0], "hint": v.split(":", 1)[1].strip()} for k, v in MATERIAL_TYPES.items()},
    "palettes": {k: [list(p) for p in g["palette"]] for k, g in GENRES.items()},
    "coverStyles": {k: v for k, v in COVER_STYLES.items() if k != "photo"},
    "defaultCover": COVER_DEFAULT,
}
out = ROOT / "app/src/lib/genreData.ts"
out.write_text(
    "// 자동 생성 파일: scripts/gen_interview_bank.py (원본: 출판 MCP genres.py, server.py). 직접 고치지 마세요.\n"
    "export type MaterialType = 'scene' | 'person' | 'emotion' | 'insight' | 'quote' | 'object' | 'fact';\n"
    "export type CoverStyle = 'minimal' | 'classic' | 'bold' | 'poetry' | 'gradient';\n"
    "export const GENRE_DATA: {\n  structures: Record<string, Record<string, string[]>>;\n"
    "  chapterUnit: Record<string, string>;\n  materialTypes: Record<MaterialType, { name: string; hint: string }>;\n"
    "  palettes: Record<string, [string, string][]>;\n  coverStyles: Record<CoverStyle, string>;\n  defaultCover: Record<string, CoverStyle>;\n} = "
    + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
    encoding="utf-8",
)
print("wrote", out.relative_to(ROOT))
