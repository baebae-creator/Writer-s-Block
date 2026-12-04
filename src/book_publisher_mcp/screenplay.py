"""시나리오(대본) 표기 해석.

표기법
  S#1. 부두 / 낮            씬 머리(장소 / 시간). 'S#1', '#1', '씬1'도 인식
  비가 내린다.               지문(현재형)
  영대: (작게) 밥은?        대사  '인물: (연기 지시) 대사'
  NA: 그날 나는 몰랐다.      내레이션   E: 화면 밖 목소리
  (침묵이 길어진다)          괄호만 있는 줄 = 짧은 지문
  CUT TO. / F.O. / 디졸브   전환
"""

from __future__ import annotations

import re

SCENE_RX = re.compile(r"^(?:S#|#|씬\s*)\s*(\d+)\s*[\.\):]?\s*(.*)$", re.I)
DIALOGUE_RX = re.compile(r"^([가-힣A-Za-z0-9·\s]{1,12}?)\s*[:：]\s*(\([^)]*\))?\s*(.+)$")
TRANSITION_RX = re.compile(r"^(CUT TO\.?|컷\.?|F\.O\.?|F\.I\.?|페이드 ?아웃\.?|페이드 ?인\.?|디졸브\.?|DISSOLVE TO\.?)$", re.I)
NARRATION_NAMES = {"NA", "N", "내레이션", "나레이션"}
OFFSCREEN_NAMES = {"E", "OS", "V.O", "VO"}

TIME_WORDS = {
    "새벽": "pre-dawn blue hour", "아침": "soft morning light", "낮": "daylight", "오후": "afternoon light",
    "저녁": "golden hour dusk", "밤": "night, practical lights", "심야": "late night, dim light",
}


def parse_heading(rest: str) -> tuple[str, str]:
    parts = [x.strip() for x in re.split(r"\s*[/\-–|]\s*", rest) if x.strip()]
    place = parts[0] if parts else rest.strip()
    time = ""
    for x in parts[1:]:
        for k in TIME_WORDS:
            if k in x:
                time = x
                break
    return place, time


def parse(content: str) -> list[dict]:
    blocks: list[dict] = []
    for raw in content.replace("\r\n", "\n").split("\n"):
        s = raw.strip()
        if not s:
            continue
        m = SCENE_RX.match(s)
        if m:
            place, time = parse_heading(m.group(2))
            blocks.append({"type": "scene", "no": int(m.group(1)), "place": place, "time": time, "raw": s})
            continue
        if TRANSITION_RX.match(s):
            blocks.append({"type": "transition", "text": s})
            continue
        if s.startswith("(") and s.endswith(")"):
            blocks.append({"type": "action", "text": s.strip("()").strip(), "short": True})
            continue
        m = DIALOGUE_RX.match(s)
        if m and not s.startswith(("##", ">")):
            name = m.group(1).strip()
            if name.upper() in NARRATION_NAMES:
                blocks.append({"type": "narration", "text": m.group(3).strip()})
            else:
                blocks.append({"type": "dialogue", "name": name, "paren": (m.group(2) or "").strip("()"),
                               "text": m.group(3).strip(), "offscreen": name.upper() in OFFSCREEN_NAMES})
            continue
        blocks.append({"type": "action", "text": s})
    return blocks


def scenes(content: str) -> list[dict]:
    out: list[dict] = []
    cur = None
    for b in parse(content):
        if b["type"] == "scene":
            cur = {"no": b["no"], "place": b["place"], "time": b["time"], "heading": b["raw"],
                   "actions": [], "dialogues": [], "narration": [], "characters": []}
            out.append(cur)
            continue
        if cur is None:
            cur = {"no": 0, "place": "", "time": "", "heading": "(씬 머리 없음)", "actions": [], "dialogues": [], "narration": [], "characters": []}
            out.append(cur)
        if b["type"] == "action":
            cur["actions"].append(b["text"])
        elif b["type"] == "dialogue":
            cur["dialogues"].append(b)
            if b["name"] not in cur["characters"] and not b["offscreen"]:
                cur["characters"].append(b["name"])
        elif b["type"] == "narration":
            cur["narration"].append(b["text"])
    return out


def stats(content: str) -> dict:
    sc = scenes(content)
    lines: dict[str, int] = {}
    dlg_chars = act_chars = 0
    for s in sc:
        for d in s["dialogues"]:
            lines[d["name"]] = lines.get(d["name"], 0) + 1
            dlg_chars += len(d["text"])
        act_chars += sum(len(a) for a in s["actions"])
    total = dlg_chars + act_chars or 1
    # 한국 시나리오 관행상 대략 1쪽 ≈ 1분. 여기서는 600자 ≈ 1분으로 어림
    minutes = round((dlg_chars + act_chars) / 600, 1)
    return {
        "씬_수": len([s for s in sc if s["no"]]),
        "씬_머리_없는_부분": any(s["no"] == 0 for s in sc),
        "인물별_대사_수": dict(sorted(lines.items(), key=lambda x: -x[1])),
        "대사_비율": round(dlg_chars / total, 2),
        "예상_러닝타임_분(어림)": minutes,
        "장소_목록": sorted({s["place"] for s in sc if s["place"]}),
    }
