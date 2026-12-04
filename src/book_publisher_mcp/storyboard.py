"""콘티(스토리보드)와 영상 제작 연결.

- 시나리오: 씬마다 컷 1~3개(설정 컷 → 행동 컷 → 대사 클로즈업)를 뽑는다.
- 다른 장르: 소재 카드(장면)와 책 속 문장으로 북트레일러 컷 6~8개를 만든다.
컷마다 이미지 프롬프트·영상(움직임) 프롬프트·자막/내레이션·길이·상태를 갖고,
연결된 이미지·영상 생성 도구(Higgsfield 등)로 만든 결과를 update_shot으로 기록한다.
프롬프트는 한국어 내용이 섞인 '초안'이므로 AI가 영어로 다듬어 save_storyboard로 다시 저장한다.
"""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

from . import analysis, screenplay, store

SHOT_EN = {"설정": "wide establishing", "행동": "medium", "대사": "close-up", "인서트": "insert detail", "감정": "medium close-up"}
STATUS_KO = {"todo": "할 일", "image_done": "이미지 완료", "video_done": "영상 완료", "approved": "확정", "redo": "다시"}
MOVES = ["slow push-in", "static locked-off", "gentle handheld", "slow lateral pan", "slow pull-back"]


def _time_en(t: str) -> str:
    for k, v in screenplay.TIME_WORDS.items():
        if k in (t or ""):
            return v
    return "natural light"


def _shot(sid, scene_no, heading, kind, desc, place, time, chars, style, aspect, subtitle="", narration="", dur=4, move=0):
    return {
        "id": sid, "scene_no": scene_no, "heading": heading, "shot_size": kind,
        "description_ko": desc, "characters": chars, "subtitle": subtitle, "narration": narration,
        "duration_s": dur,
        "image_prompt": (f"{style}. {SHOT_EN[kind]} shot. Location: {place or 'unspecified'}, {_time_en(time)}. "
                         f"Action: {desc}. " + (f"Characters: {', '.join(chars)} (keep consistent with character refs). " if chars else "")
                         + f"Aspect ratio {aspect}. No text, no subtitles, no watermark."),
        "video_prompt": f"{MOVES[move % len(MOVES)]}, subtle natural motion matching: {desc}. {dur} seconds.",
        "prompt_status": "draft_ko_mixed",
        "image": None, "video": None, "audio": None, "status": "todo",
    }


def from_screenplay(content: str, style: str, aspect: str, start_scene: int = 1) -> list[dict]:
    shots = []
    for i, sc in enumerate(screenplay.scenes(content)):
        n = sc["no"] or i + start_scene
        head = sc["heading"]
        acts = sc["actions"]
        first_act = acts[0] if acts else sc["place"]
        k = 1
        shots.append(_shot(f"S{n}-{k}", n, head, "설정", f"{sc['place']} 전경. {first_act}", sc["place"], sc["time"],
                           [], style, aspect, narration=" ".join(sc["narration"][:1]), dur=4, move=i))
        if len(acts) > 1:
            k += 1
            shots.append(_shot(f"S{n}-{k}", n, head, "행동", " ".join(acts[1:3]), sc["place"], sc["time"],
                               sc["characters"][:2], style, aspect, dur=5, move=i + 1))
        for d in sc["dialogues"][:2]:
            k += 1
            silent = re.fullmatch(r"[.…\s]+", d["text"]) is not None
            dur = 3 if silent else max(3, min(8, round(len(d["text"]) / 7)))
            if silent:
                desc = f"{d['name']}의 얼굴. 말없이 반응한다" + (f", {d['paren']}" if d["paren"] else "")
                shots.append(_shot(f"S{n}-{k}", n, head, "감정", desc, sc["place"], sc["time"], [d["name"]], style, aspect,
                                   dur=dur, move=i + k))
                continue
            desc = f"{d['name']}의 얼굴" + (f", {d['paren']}" if d["paren"] else "") + f". 대사 중: \"{d['text']}\""
            shots.append(_shot(f"S{n}-{k}", n, head, "대사", desc, sc["place"], sc["time"], [d["name"]], style, aspect,
                               subtitle=f"{d['name']}: {d['text']}", dur=dur, move=i + k))
    return shots


def trailer(proj: dict, style: str, aspect: str) -> list[dict]:
    """책·에세이 등은 소재 카드의 장면과 책 속 문장으로 북트레일러 콘티를 만든다."""
    text = "\n".join(c.get("content", "") for _, c in store.ordered_chapters(proj))
    quotes = analysis.quote_candidates(text, 6) if text else []
    scenes_ = [m for m in proj["materials"] if m["type"] in ("scene", "object")][:5]
    shots = []
    for i, m in enumerate(scenes_, 1):
        sub = quotes[i - 1] if i - 1 < len(quotes) else ""
        shots.append(_shot(f"T{i}", i, m.get("title", ""), "설정" if i == 1 else "인서트", m.get("content", ""), m.get("title", ""), "",
                           [], style, aspect, subtitle=sub, dur=4, move=i))
    shots.append(_shot(f"T{len(shots) + 1}", len(shots) + 1, "표지", "인서트",
                       f"책 표지 『{proj['info']['title']}』가 천천히 드러난다", "", "", [], style, aspect,
                       subtitle=f"『{proj['info']['title']}』 {proj['info'].get('author', '')}", dur=4, move=0))
    return shots


def character_refs(proj: dict, shots: list[dict]) -> list[dict]:
    names = []
    for s in shots:
        for c in s["characters"]:
            if c not in names:
                names.append(c)
    persons = [m for m in proj["materials"] if m["type"] == "person"]
    desc_answer = (proj["interview"].get("s3") or {}).get("answer", "")
    refs = []
    for n in names:
        hint = next((m["content"] for m in persons if n in (m.get("title") or "") or n in (m.get("content") or "")), "")
        refs.append({
            "name": n,
            "description_ko": hint or (desc_answer[:200] if desc_answer else "(외모·옷차림·나이를 저자에게 물어 채우기)"),
            "ref_prompt": f"Character reference sheet of {n}: front, side and 3/4 views, neutral background, consistent outfit. "
                          f"Details: {hint or desc_answer[:120] or 'TBD'}. No text.",
            "ref_image": None,
        })
    return refs


def export(proj: dict, board: dict, out: Path) -> dict:
    out.mkdir(exist_ok=True)
    (out / "storyboard.json").write_text(json.dumps(board, ensure_ascii=False, indent=2), encoding="utf-8")
    with open(out / "storyboard.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["컷", "씬", "크기", "내용", "자막/대사", "내레이션", "길이(초)", "이미지 프롬프트", "영상 프롬프트", "상태"])
        for s in board["shots"]:
            w.writerow([s["id"], s["heading"], s["shot_size"], s["description_ko"], s["subtitle"], s["narration"],
                        s["duration_s"], s["image_prompt"], s["video_prompt"], s["status"]])
    total = sum(s["duration_s"] for s in board["shots"])
    md = [f"# 콘티: 『{proj['info']['title']}』", f"화면비 {board['aspect']} · 스타일: {board['style']} · 컷 {len(board['shots'])}개 · 약 {total}초", ""]
    if board.get("characters"):
        md.append("## 인물 레퍼런스 (먼저 만들어 모든 컷에 같은 얼굴로)")
        for c in board["characters"]:
            md.append(f"- **{c['name']}**: {c['description_ko']}")
        md.append("")
    cur = None
    for s in board["shots"]:
        if s["heading"] != cur:
            cur = s["heading"]
            md += ["", f"## {cur}"]
        md.append(f"- **{s['id']}** [{s['shot_size']} · {s['duration_s']}초 · {STATUS_KO.get(s['status'], s['status'])}] {s['description_ko']}"
                  + (f"\n  - 자막: {s['subtitle']}" if s["subtitle"] else "") + (f"\n  - 내레이션: {s['narration']}" if s["narration"] else ""))
    md += ["", "## 영상 만들기 순서",
           "1. 인물 레퍼런스 이미지 → 2. 컷별 이미지(image_prompt) → 3. 이미지로 컷 영상(video_prompt)",
           "4. 대사·내레이션 음성(ElevenLabs 등) → 5. 음악(Suno 등) → 6. 편집·자막 → 7. 게시(Metricool)",
           "만든 결과는 update_shot으로 컷마다 기록하면 진행 상황이 콘티에 남는다."]
    (out / "storyboard.md").write_text("\n".join(md), encoding="utf-8")
    _pdf(proj, board, out / "storyboard.pdf")
    return {"json": str(out / "storyboard.json"), "csv": str(out / "storyboard.csv"),
            "md": str(out / "storyboard.md"), "pdf": str(out / "storyboard.pdf"), "total_seconds": total}


def _pdf(proj: dict, board: dict, path: Path) -> None:
    from xml.sax.saxutils import escape

    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.platypus import Paragraph

    from .pdf_builder import _register

    _register()
    W, H = landscape(A4)
    c = rl_canvas.Canvas(str(path), pagesize=(W, H))
    vertical = board["aspect"] in ("9:16", "4:5")
    cols, rows = (4, 1) if vertical else (3, 2)
    m, gap = 30, 18
    cw = (W - 2 * m - gap * (cols - 1)) / cols
    fh = cw * (16 / 9 if vertical else 9 / 16)
    if vertical:
        fh = min(fh, H - 230)
        cw_frame = fh * 9 / 16
    else:
        cw_frame = cw
    st = ParagraphStyle("s", fontName="Gothic", fontSize=8, leading=11)
    per = cols * rows
    shots = board["shots"]
    for pi in range(0, max(len(shots), 1), per):
        c.setFont("Gothic-Bold", 13)
        c.drawString(m, H - 30, f"콘티 · {proj['info']['title']}  ({pi // per + 1}/{(len(shots) - 1) // per + 1})")
        for i, s in enumerate(shots[pi: pi + per]):
            col, row = i % cols, i // cols
            x = m + col * (cw + gap)
            top = H - 55 - row * (fh + 120)
            fx = x + (cw - cw_frame) / 2
            c.setStrokeColorRGB(0.3, 0.3, 0.3)
            c.rect(fx, top - fh, cw_frame, fh)
            img = (s.get("image") or {}).get("path")
            if img and Path(img).exists():
                try:
                    c.drawImage(img, fx, top - fh, cw_frame, fh, preserveAspectRatio=True, anchor="c")
                except Exception:
                    pass
            c.setFont("Gothic-Bold", 9)
            c.drawString(x, top - fh - 13, f"{s['id']}  {s['shot_size']} · {s['duration_s']}초 · {STATUS_KO.get(s['status'], s['status'])}")
            body = escape(s["description_ko"][:110])
            if s["subtitle"]:
                body += "<br/><b>자막</b> " + escape(s["subtitle"][:60])
            p = Paragraph(body, st)
            _, ph = p.wrap(cw, 90)
            p.drawOn(c, x, top - fh - 18 - ph)
        c.showPage()
    c.save()
