"""원고 분석: 분량, 문장, 반복어, 상투어, 인용 후보 문장."""

from __future__ import annotations

import re
from collections import Counter

# 판형별 1쪽당 대략 글자수(공백 포함, 본문 10~11pt 기준의 흔한 조판)
CHARS_PER_PAGE = {"a5": 650, "shinkook": 750, "46pan": 550, "ebook": 600}

CLICHES = [
    "어느 날", "문득", "그러던 어느 날", "말로 표현할 수 없", "눈물이 앞을 가렸",
    "가슴이 먹먹", "세상이 무너지는", "시간이 멈춘 듯", "마치 영화처럼", "하늘이 무너지",
    "이루 말할 수 없", "새삼 느꼈", "깨닫게 되었다", "소중함을 알게", "결국 중요한 것은",
    "인생은 ", "누구나 한 번쯤", "그 누구보다", "진정한 의미", "행복은 멀리 있지 않",
]

STOPWORDS = set(
    "그리고 그러나 하지만 그래서 그런데 나는 내가 나의 우리는 우리 그는 그녀는 것이 것은 것을 수 있다 있는 없는 "
    "이 그 저 것 수 등 더 또 및 때 한 할 하는 했다 했던 하고 했고 있었다 없었다 되었다 된다 이다 였다 아니라 그것은 "
    "때문에 정말 너무 아주 가장 다시 모든 어떤 지금 이제 오늘 그때 이런 그런 저런".split()
)

SENT_SPLIT = re.compile(r"(?<=[\.\?\!。…])\s+|\n+")
WORD_RE = re.compile(r"[가-힣A-Za-z0-9]{2,}")


def sentences(text: str) -> list[str]:
    return [s.strip() for s in SENT_SPLIT.split(text) if len(s.strip()) > 1]


def strip_markup(text: str) -> str:
    return re.sub(r"^(#{1,6}\s+|>\s?)", "", text, flags=re.M)


def stats(text: str, trim: str = "a5") -> dict:
    plain = strip_markup(text)
    with_space = len(plain)
    no_space = len(re.sub(r"\s", "", plain))
    sents = sentences(plain)
    lens = [len(s) for s in sents] or [0]
    paras = [p for p in re.split(r"\n\s*\n", plain) if p.strip()]
    return {
        "글자수_공백포함": with_space,
        "글자수_공백제외": no_space,
        "원고지_매수(200자)": round(with_space / 200),
        "예상_쪽수": round(with_space / CHARS_PER_PAGE.get(trim, 650)),
        "문장수": len(sents),
        "평균_문장길이": round(sum(lens) / max(len(lens), 1), 1),
        "문단수": len(paras),
    }


def review(text: str, checklist: list[str]) -> dict:
    plain = strip_markup(text)
    sents = sentences(plain)
    long_sents = [s for s in sents if len(s) >= 90]
    words = [w for w in WORD_RE.findall(plain) if w not in STOPWORDS]
    # 조사 붙은 형태를 대충 줄여서 반복어 계산
    roots = [re.sub(r"(은|는|이|가|을|를|에|의|로|으로|와|과|도|만|에서|에게|까지|부터)$", "", w) for w in words]
    common = [(w, c) for w, c in Counter(r for r in roots if len(r) >= 2).most_common(15) if c >= 5]
    cliche_hits = {c: plain.count(c) for c in CLICHES if plain.count(c)}
    starts = Counter(s.split()[0] for s in sents if s.split())
    repeated_starts = [(w, c) for w, c in starts.most_common(5) if c >= 4]
    issues = []
    if sents and len(long_sents) / len(sents) > 0.15:
        issues.append("90자 이상 긴 문장이 15%를 넘습니다. 둘로 나누면 읽기 쉬워집니다.")
    if cliche_hits:
        issues.append("상투적인 표현이 보입니다. 구체적인 장면이나 사물로 바꿔 보세요.")
    if repeated_starts:
        issues.append("같은 단어로 시작하는 문장이 반복됩니다. 문장 시작을 다양하게 해 보세요.")
    return {
        "긴_문장(90자+)": long_sents[:10],
        "긴_문장_개수": len(long_sents),
        "자주_쓴_단어": common,
        "상투어": cliche_hits,
        "반복되는_문장_시작": repeated_starts,
        "자동_진단": issues or ["눈에 띄는 기계적 문제는 없습니다. 이제 내용(체크리스트) 중심으로 보세요."],
        "장르_체크리스트(직접 판단)": checklist,
    }


def quote_candidates(text: str, n: int = 12) -> list[str]:
    """마케팅용 인용 후보: 너무 짧지도 길지도 않고, 대구·대비·단정형인 문장."""
    plain = strip_markup(text)
    scored = []
    for s in sentences(plain):
        L = len(s)
        if not (18 <= L <= 70) or s.startswith(('"', "“", "'")):
            continue
        score = 0
        if re.search(r"(지만|아니라|대신|보다)", s):
            score += 2
        if s.endswith(("다.", "다", "이다.", "었다.")):
            score += 1
        if re.search(r"(모두|아무도|언제나|결코|가장|처음|마지막)", s):
            score += 1
        if 25 <= L <= 50:
            score += 1
        scored.append((score, s))
    scored.sort(key=lambda x: -x[0])
    seen, out = set(), []
    for _, s in scored:
        if s not in seen:
            out.append(s)
            seen.add(s)
        if len(out) >= n:
            break
    return out
