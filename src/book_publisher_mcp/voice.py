"""저자 문체 지키기.

원칙: 저자가 쓰고, AI는 저자 문체에 맞춰 돕는다.
- profile(): 저자가 직접 쓴 글(인터뷰 답변·샘플)에서 문체 지표를 뽑는다.
- compare(): 원고가 저자 문체에서 얼마나 벗어났는지, 'AI 같은 표현'이 있는지 찾는다.
- retention(): 최종 원고에 저자가 쓴 문장이 얼마나 남아 있는지(저자 문장 유지율) 계산한다.
"""

from __future__ import annotations

import difflib
import re
import statistics
from collections import Counter

from .analysis import STOPWORDS, WORD_RE, sentences, strip_markup

ASSIST_LEVELS = {
    "coach": "코치: 질문·장면 순서·방향만 제시하고 문장은 저자가 쓴다 (기본값)",
    "continue": "이어쓰기 제안: 저자가 쓴 글 다음 1~2문단(300자 이내)만 문체에 맞춰 제안한다",
    "polish": "다듬기: 저자 초고를 맞춤법·중복·모호한 표현 위주로 최소 수정한다",
    "draft": "초안: 저자가 명시적으로 원할 때만, 인터뷰 답변 문장을 최대한 살려 초안을 쓴다",
}

SOURCES = {
    "author": "저자가 직접 쓴 글 그대로",
    "ai_polish": "저자 글을 AI가 최소 수정",
    "ai_assisted": "저자 글 + AI 이어쓰기 제안 일부 채택",
    "ai_draft": "AI 초안(저자 인터뷰 기반)",
}

# AI가 쓴 글에 자주 나오는, 개성 없는 표현들(경고용이지 금지어는 아님)
AI_PHRASES = [
    "여정", "진정한", "깊은 울림", "소중한 깨달음", "그 무엇보다", "결국 중요한 것은", "한 걸음 더",
    "새로운 시작", "가슴 깊이", "잊지 못할", "특별한 순간", "법을 배웠다", "임을 깨달았다", "깨닫게 되었다",
    "우리는 모두", "삶이란", "것은 아닐까", "그렇게 나는", "마음 한편", "되새기게", "의미를 되새",
    "성장의 밑거름", "값진 경험", "돌이켜보면", "비로소", "묵묵히", "어쩌면 우리는",
]

ENDING_RULES = [
    ("니다체", re.compile(r"(니다|니까)[\.\?\!…]*$")),
    ("요체", re.compile(r"요[\.\?\!…]*$")),
    ("다체", re.compile(r"(다|라|까|지|네|군)[\.\?\!…]*$")),
]


def _ending(s: str) -> str:
    s = s.strip().strip("\"'”’)")
    for name, rx in ENDING_RULES:
        if rx.search(s):
            return name
    return "기타"


def profile(texts: list[str]) -> dict:
    text = "\n".join(strip_markup(t) for t in texts if t and t.strip())
    sents = sentences(text)
    if len(sents) < 5:
        return {"ok": False, "message": "문체를 분석하려면 저자가 쓴 문장이 5개 이상 필요합니다. 인터뷰에 더 답하거나 직접 쓴 글을 샘플로 주세요."}
    lens = [len(s) for s in sents]
    endings = Counter(_ending(s) for s in sents)
    total = sum(endings.values())
    main_ending = endings.most_common(1)[0][0]
    words = [w for w in WORD_RE.findall(text) if w not in STOPWORDS]
    bigrams = Counter(f"{a} {b}" for a, b in zip(words, words[1:]))
    sig = [b for b, c in bigrams.most_common(30) if c >= 2][:8]
    first_person = {k: len(re.findall(k, text)) for k in ("나는", "내가", "나의", "저는", "제가", "우리는")}
    commas = text.count(",") / max(len(sents), 1)
    questions = sum(1 for s in sents if s.endswith("?")) / len(sents)
    dialogue = sum(1 for s in sents if re.match(r'^["“]', s)) / len(sents)
    p = {
        "ok": True,
        "sentences_analyzed": len(sents),
        "avg_sentence_len": round(statistics.mean(lens), 1),
        "sd_sentence_len": round(statistics.pstdev(lens), 1),
        "short_sentence_ratio": round(sum(1 for l in lens if l <= 20) / len(lens), 2),
        "endings": {k: round(v / total, 2) for k, v in endings.most_common()},
        "main_ending": main_ending,
        "commas_per_sentence": round(commas, 2),
        "question_ratio": round(questions, 2),
        "dialogue_ratio": round(dialogue, 2),
        "first_person": max(first_person, key=first_person.get) if any(first_person.values()) else None,
        "signature_phrases": sig,
        "sample_sentences": sorted(set(s for s in sents if 15 <= len(s) <= 60), key=len)[:8],
    }
    p["rules"] = _rules(p)
    return p


def _rules(p: dict) -> list[str]:
    r = []
    a = p["avg_sentence_len"]
    if a < 25:
        r.append(f"문장을 짧게 끊는다(평균 {a}자). 긴 문장은 둘로 나눈다.")
    elif a > 45:
        r.append(f"문장이 길고 호흡이 길다(평균 {a}자). 짧게 자르지 말고 저자의 긴 호흡을 살린다.")
    else:
        r.append(f"문장 길이는 중간(평균 {a}자)을 유지한다.")
    share = p["endings"].get(p["main_ending"], 0)
    r.append(f"종결어미는 '{p['main_ending']}'를 쓴다(저자 문장의 {int(share * 100)}%). 섞지 않는다.")
    if p["first_person"]:
        r.append(f"1인칭은 '{p['first_person'][:1]}'로 쓴다.")
    if p["commas_per_sentence"] < 0.3:
        r.append("쉼표를 거의 쓰지 않는다.")
    if p["question_ratio"] > 0.08:
        r.append("독자나 자신에게 묻는 질문형 문장을 자주 쓴다.")
    if p["signature_phrases"]:
        r.append("저자가 자주 쓰는 표현: " + ", ".join(p["signature_phrases"][:5]))
    r.append("다음 'AI 같은 표현'은 저자가 쓰지 않았다면 피한다: " + ", ".join(AI_PHRASES[:10]) + " 등")
    return r


def compare(prof: dict, text: str) -> dict:
    """원고를 저자 문체 프로필과 비교한다."""
    plain = strip_markup(text)
    sents = sentences(plain)
    if not sents:
        return {"ok": False}
    lens = [len(s) for s in sents]
    avg = statistics.mean(lens)
    endings = Counter(_ending(s) for s in sents)
    main_share = endings.get(prof.get("main_ending"), 0) / len(sents)
    issues, flagged = [], []
    if prof.get("ok"):
        base = prof["avg_sentence_len"]
        if abs(avg - base) / base > 0.35:
            issues.append(f"평균 문장 길이 {avg:.0f}자: 저자 평소({base:.0f}자)와 차이가 큽니다.")
        if main_share < prof["endings"].get(prof["main_ending"], 1) - 0.25:
            issues.append(f"저자의 주 종결어미('{prof['main_ending']}') 비율이 {int(main_share * 100)}%로 낮습니다. 문체가 섞였을 수 있습니다.")
        limit = base + 2.5 * max(prof["sd_sentence_len"], 8)
        for s in sents:
            reasons = []
            if len(s) > limit:
                reasons.append("저자보다 훨씬 긴 문장")
            if _ending(s) not in (prof["main_ending"], "기타") and not re.match(r'^["“]', s):
                reasons.append(f"종결어미 {_ending(s)}")
            hits = [ph for ph in AI_PHRASES if ph in s]
            if hits:
                reasons.append("AI 같은 표현: " + ", ".join(hits))
            if reasons:
                flagged.append({"sentence": s, "why": reasons})
    else:
        for s in sents:
            hits = [ph for ph in AI_PHRASES if ph in s]
            if hits:
                flagged.append({"sentence": s, "why": ["AI 같은 표현: " + ", ".join(hits)]})
    ai_hits = sum(1 for f in flagged for w in f["why"] if w.startswith("AI"))
    score = 100 - min(60, len(issues) * 15 + round(len(flagged) / len(sents) * 100))
    return {
        "ok": True, "voice_match_score": max(0, score),
        "avg_sentence_len": round(avg, 1), "main_ending_share": round(main_share, 2),
        "issues": issues or ["전체 지표는 저자 문체와 비슷합니다."],
        "flagged_sentences": flagged[:20], "ai_phrase_count": ai_hits,
        "how_to_fix": "표시된 문장은 저자에게 보여 주고, 저자가 직접 고쳐 쓰게 한다. AI가 고칠 때는 저자의 실제 문장(sample_sentences)을 본보기로 삼는다.",
    }


def retention(author_text: str, final_text: str) -> float:
    """최종 원고 중 저자가 쓴 문장에서 온 비율(0~1). 문장 단위로 가장 가까운 저자 문장과 비교한다."""
    if not final_text.strip():
        return 0.0
    if not author_text.strip():
        return 0.0
    a_sents = sentences(strip_markup(author_text))
    f_sents = sentences(strip_markup(final_text))
    a_set = set(a_sents)
    kept = 0.0
    total = 0
    for s in f_sents:
        total += len(s)
        if s in a_set:
            kept += len(s)
            continue
        best = difflib.get_close_matches(s, a_sents, n=1, cutoff=0.5)
        if best:
            kept += len(s) * difflib.SequenceMatcher(None, s, best[0]).ratio()
    return round(kept / total, 3) if total else 0.0


def book_authorship(chapters: dict) -> dict:
    total = kept = 0.0
    by_source: Counter = Counter()
    for ch in chapters.values():
        n = len(ch.get("content", ""))
        total += n
        kept += n * ch.get("author_retention", 0)
        by_source[ch.get("source", "unknown")] += n
    return {
        "author_share": round(kept / total, 3) if total else 0.0,
        "by_source": {k: round(v / total, 3) for k, v in by_source.items()} if total else {},
        "label": SOURCES,
    }
