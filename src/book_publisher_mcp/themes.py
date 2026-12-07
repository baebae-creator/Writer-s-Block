"""책 디자인 테마 12종 (앱 app/src/lib/bookThemes.ts 와 키·색이 같다).

잘 팔리는 책 표지를 장르별로 나눠 정리한 케이스다. 표지·목차·장 시작 쪽·본문 글꼴이 한 세트로 움직인다.
AI는 새 디자인을 지어내지 않고 이 가운데 하나를 고른다. 그림은 도형만 쓴다(특정 책·캐릭터를 흉내 내지 않는다).
"""

from __future__ import annotations

import re

from PIL import Image, ImageDraw

from .cover import _font, _hex, draw_lines, fit_title, wrap

# toc: essay(로마숫자·점선) | poetry(제목만·넓은 여백) | magazine(번호 박스)
# opener: classic(가운데·장 번호) | modern(큰 숫자·굵은 고딕) | minimal(위쪽 ⅓ 비움)
THEMES: dict[str, dict] = {
    "line_art": {"name": "감성 라인 일러스트", "bg": "#F4ECDF", "fg": "#2F3A3D", "accent": "#3E6B7A", "toc": "essay", "opener": "classic", "body": "myeongjo"},
    "white_type": {"name": "여백 타이포", "bg": "#FFFFFF", "fg": "#222222", "accent": "#8A8278", "toc": "poetry", "opener": "minimal", "body": "myeongjo"},
    "lit_space": {"name": "불 켜진 공간", "bg": "#22304A", "fg": "#F6EBD2", "accent": "#F5C76A", "toc": "essay", "opener": "classic", "body": "myeongjo"},
    "series_frame": {"name": "시리즈 프레임", "bg": "#F0E9DA", "fg": "#2E3324", "accent": "#D9894A", "toc": "poetry", "opener": "minimal", "body": "myeongjo"},
    "painterly": {"name": "회화·질감", "bg": "#8E3A2C", "fg": "#3B1F1A", "accent": "#E8B04A", "toc": "essay", "opener": "classic", "body": "myeongjo"},
    "letter": {"name": "봉투와 우표", "bg": "#F7E3E0", "fg": "#5A3A44", "accent": "#C77C8A", "toc": "essay", "opener": "minimal", "body": "myeongjo"},
    "type_bold": {"name": "타이포가 곧 그림", "bg": "#F6E04B", "fg": "#111111", "accent": "#111111", "toc": "magazine", "opener": "modern", "body": "gothic"},
    "number": {"name": "숫자 하나로 승부", "bg": "#0F2A44", "fg": "#FFFFFF", "accent": "#3DD9A4", "toc": "magazine", "opener": "modern", "body": "gothic"},
    "grid_check": {"name": "격자와 체크", "bg": "#FFFFFF", "fg": "#1B1B1B", "accent": "#E5483B", "toc": "magazine", "opener": "modern", "body": "gothic"},
    "noir": {"name": "검정과 한 점의 빨강", "bg": "#0E0E10", "fg": "#F2F2F2", "accent": "#D7262E", "toc": "magazine", "opener": "modern", "body": "myeongjo"},
    "photo_year": {"name": "사진 한 장 + 연도", "bg": "#ECE6DA", "fg": "#2A2622", "accent": "#7A6F60", "toc": "essay", "opener": "classic", "body": "myeongjo"},
    "round_kids": {"name": "둥근 캐릭터", "bg": "#8ECAE6", "fg": "#073B4C", "accent": "#FFD166", "toc": "essay", "opener": "minimal", "body": "gothic"},
}

GENRE_DEFAULT = {
    "essay": "line_art", "memoir": "photo_year", "letter": "letter", "novel": "painterly", "poetry": "series_frame",
    "travel": "line_art", "practical": "grid_check", "philosophy": "white_type", "lyrics": "type_bold",
    "children": "round_kids", "screenplay": "noir",
}


def suggest(genre: str, text: str) -> str:
    """앱의 suggestTheme와 같은 규칙: 장르 기본값에서 출발해 내용 신호가 뚜렷하면 바꾼다."""
    t = text[:4000]
    has = lambda words: sum(1 for w in words if w in t)  # noqa: E731
    if genre in ("novel", "screenplay"):
        if has(["살인", "범인", "형사", "사건", "시체", "실종", "추리", "용의자"]) >= 2:
            return "noir"
        if has(["편의점", "가게", "식당", "서점", "카페", "골목", "불빛", "단골"]) >= 2:
            return "lit_space"
    if genre in ("practical", "essay", "philosophy"):
        if has(["투자", "주식", "수익", "월급", "저축", "부동산", "자산", "%"]) >= 2:
            return "number"
        if has(["습관", "성장", "루틴", "목표", "동기", "실행"]) >= 2:
            return "type_bold"
    if genre != "poetry" and has(["엄마에게", "아빠에게", "당신에게", "보고 싶은", "사랑하는"]) >= 2:
        return "letter"
    return GENRE_DEFAULT.get(genre, "line_art")


def render_front(info: dict, key: str, size: tuple[int, int], colors: tuple[str, str] | None = None) -> Image.Image:
    """테마 표지(앞면). size는 (가로, 세로) px, 비율 2:3 기준으로 배치한다."""
    th = THEMES[key]
    W, H = size
    u = W / 300  # 앱(ThemeCover)과 같은 300px 기준 단위
    bg = _hex(colors[0] if colors else th["bg"])
    fg = _hex(colors[1] if colors else th["fg"])
    ac = _hex(th["accent"])
    title = info.get("title") or "제목 없음"
    sub = info.get("subtitle") or ""
    author = info.get("author") or ""
    img = Image.new("RGB", (W, H), bg)
    d = ImageDraw.Draw(img)
    P = lambda n: n * u  # noqa: E731
    lw = max(1, int(P(2)))

    def title_block(font_key, x, y, w, start, min_size, color=fg, lines=4, align="left", spacing=1.25):
        # 낱말이 줄 끝에서 갈라지지 않는 가장 큰 크기를 고른다(‘사우나에/서’처럼 끊기지 않게).
        words = title.split()
        size = int(start * u)
        while size > int(min_size * u):
            f = _font(font_key, size)
            ls = wrap(d, title, f, int(w))
            if len(ls) <= lines and all(any(wd in ln.split() for ln in ls) for wd in words):
                return draw_lines(d, ls, f, x, y, color, spacing=spacing, align=align, width=int(w))
            size = int(size * 0.92)
        f, ls = fit_title(d, title, font_key, int(w), lines, int(start * u), int(min_size * u))
        return draw_lines(d, ls, f, x, y, color, spacing=spacing, align=align, width=int(w))

    def small(text, x, y, color=fg, key="gothic", size=12):
        if text:
            d.text((x, y), text, font=_font(key, int(P(size))), fill=color)

    m = P(24)
    if key == "line_art":
        d.ellipse([W - P(76), P(40), W - P(30), P(86)], outline=ac, width=lw)
        for i in range(2):
            y = P(130 + i * 22)
            d.arc([P(20), y, W / 2, y + P(60)], 200, 340, fill=ac, width=lw)
            d.arc([W / 2, y, W - P(20), y + P(60)], 200, 340, fill=ac, width=lw)
        y = title_block("myeongjo_xbold", m, H * 0.62, W - 2 * m, 28, 16)
        small(sub, m, y + P(6), fg, "gothic", 12)
        small(author, m, H - m - P(14), fg, "myeongjo", 12)
    elif key == "white_type":
        f = _font("myeongjo_xbold", int(P(26)))
        x, y0 = W - m - f.size, P(34)
        y = y0
        for ch in title.replace("  ", " ")[:14]:
            if ch == " ":
                y += f.size * 0.5
                continue
            cw = d.textlength(ch, font=f)
            d.text((x + (f.size - cw) / 2, y), ch, font=f, fill=fg)
            y += f.size * 1.22
        small(author, m, H - m - P(14), (138, 130, 120), "myeongjo", 12)
    elif key == "lit_space":
        title_block("myeongjo_xbold", m, P(26), W - 2 * m, 28, 16, align="center")
        bx, by, bw, bh = W / 2 - P(80), H - P(70) - P(120), P(160), P(120)
        d.polygon([(bx - P(12), by + P(4)), (W / 2, by - P(40)), (bx + bw + P(12), by + P(4))], fill=_hex("#B8553A"))
        d.rectangle([bx, by, bx + bw, by + bh], fill=_hex("#3A4A68"))
        d.rectangle([bx + P(14), by + P(30), bx + P(90), by + P(80)], fill=ac)
        d.rectangle([bx + P(104), by + P(28), bx + P(146), by + bh], fill=ac)
        if author:
            af = _font("gothic", int(P(12)))
            d.text(((W - d.textlength(author, font=af)) / 2, H - P(36)), author, font=af, fill=fg)
    elif key == "series_frame":
        d.rectangle([P(16), P(16), W - P(16), H - P(16)], outline=_hex("#6D7A4F"), width=lw)
        small("글로 시선", P(38), P(38), _hex("#6D7A4F"), "gothic", 11)
        title_block("myeongjo_xbold", P(38), P(66), W - P(76), 24, 14)
        r = P(32)
        d.ellipse([W / 2 - r, H * 0.58 - r, W / 2 + r, H * 0.58 + r], fill=ac)
        small(author, P(38), H - P(56), fg, "myeongjo", 12)
    elif key == "painterly":
        band = H * 0.7
        d.rectangle([0, 0, W, band], fill=_hex("#C9603B"))
        d.ellipse([-P(40), band - P(150), P(220), band + P(30)], fill=_hex("#6E2F2A"))
        d.ellipse([P(60), P(60), P(140), P(140)], fill=ac)
        d.ellipse([W - P(130), P(140), W + P(30), P(260)], fill=bg)
        d.rectangle([0, band, W, H], fill=_hex("#F3E6D2"))
        y = title_block("myeongjo_xbold", P(22), band + P(20), W - P(44), 30, 16, lines=2)
        small(author, P(22), H - P(30), fg, "gothic", 11)
    elif key == "letter":
        d.rectangle([W - m - P(52), m, W - m, m + P(64)], outline=ac, width=lw)
        top = m + P(82)
        d.rectangle([m, top, W - m, top + P(130)], fill=(255, 255, 255))
        d.line([(m, top), (W / 2, top + P(70)), (W - m, top)], fill=ac, width=lw)
        y = title_block("myeongjo_xbold", m, H * 0.66, W - 2 * m, 26, 15, lines=3)
        small(author, m, H - m - P(14), fg, "myeongjo", 12)
    elif key == "type_bold":
        small(sub, P(22), P(22), fg, "gothic_bold", 12)
        title_block("gothic_xbold", P(22), P(44), W - P(44), 58, 30, lines=4, spacing=1.08)
        d.rectangle([P(22), H - P(52), W - P(22), H - P(44)], fill=fg)
        small(author, P(22), H - P(36), fg, "gothic_bold", 12)
    elif key == "number":
        num = re.search(r"\d[\d,.]*\s?(%|원|만|억|년|일)?", f"{title} {sub}")
        y = P(22)
        if num:
            nf = _font("gothic_xbold", int(P(64)))
            d.text((P(22), y), num.group(0), font=nf, fill=ac)
            y += P(76)
        y = title_block("gothic_xbold", P(22), y, W - P(44), 30, 18, lines=3, spacing=1.2)
        small(sub, P(22), y + P(4), fg, "gothic", 12)
        heights = [22, 34, 28, 48, 40, 62, 70]
        gw = (W - P(44) - 6 * P(6)) / 7
        for i, v in enumerate(heights):
            x0 = P(22) + i * (gw + P(6))
            shade = tuple(int(bg[j] + (ac[j] - bg[j]) * (0.4 + i * 0.09)) for j in range(3))
            d.rectangle([x0, H - P(50) - P(v), x0 + gw, H - P(50)], fill=shade)
        small(author, P(22), H - P(36), fg, "gothic", 11)
    elif key == "grid_check":
        tag = sub or "처음 하는 사람을 위한"
        tf = _font("gothic_bold", int(P(11)))
        d.rectangle([P(22), P(22), P(22) + d.textlength(tag, font=tf) + P(16), P(22) + P(22)], fill=ac)
        d.text((P(30), P(25)), tag, font=tf, fill=(255, 255, 255))
        y = title_block("gothic_xbold", P(22), P(58), W - P(44), 32, 18, lines=3, spacing=1.2)
        cw = (W - P(44) - P(6)) / 2
        for i in range(4):
            x0 = P(22) + (i % 2) * (cw + P(6))
            y0 = y + P(16) + (i // 2) * P(40)
            d.rectangle([x0, y0, x0 + cw, y0 + P(34)], fill=(242, 242, 242))
            d.line([(x0 + P(9), y0 + P(17)), (x0 + P(14), y0 + P(23)), (x0 + P(24), y0 + P(11))], fill=ac, width=max(2, int(P(2.5))))
        small(author, P(22), H - P(36), fg, "gothic", 11)
    elif key == "noir":
        d.rectangle([0, H * 0.5 - P(1.5), W, H * 0.5 + P(1.5)], fill=ac)
        r = P(22)
        d.ellipse([W / 2 - r, H / 2 - r, W / 2 + r, H / 2 + r], fill=ac)
        title_block("gothic_xbold", P(22), P(22), W - P(44), 46, 26, lines=3, spacing=1.1)
        small(author, P(22), H - P(36), fg, "gothic", 11)
    elif key == "photo_year":
        photo = info.get("photo")
        ph = H * 0.5
        if photo:
            from PIL import ImageOps

            pic = ImageOps.grayscale(ImageOps.fit(Image.open(photo), (int(W - 2 * P(20)), int(ph)))).convert("RGB")
            img.paste(pic, (int(P(20)), int(P(20))))
        else:
            d.rectangle([P(20), P(20), W - P(20), P(20) + ph], fill=_hex("#7E776D"))
            cx = W / 2
            d.ellipse([cx - P(35), P(20) + ph * 0.25, cx + P(35), P(20) + ph * 0.25 + P(70)], fill=_hex("#5E5850"))
            d.pieslice([cx - P(65), P(20) + ph * 0.25 + P(78), cx + P(65), P(20) + ph * 0.25 + P(208)], 180, 360, fill=_hex("#5E5850"))
        y = P(20) + ph + P(14)
        if sub:
            small(sub, P(20), y, ac, "gothic", 12)
            y += P(22)
        title_block("myeongjo_xbold", P(20), y, W - P(40), 28, 16, lines=2)
        small(author, P(20), H - P(34), fg, "myeongjo", 12)
    elif key == "round_kids":
        title_block("gothic_xbold", P(20), P(20), W - P(40), 34, 20, lines=2, align="center", spacing=1.15)
        cx, cy = W / 2, H * 0.6
        for dx in (-P(50), P(50)):
            d.polygon([(cx + dx - P(18), cy - P(50)), (cx + dx, cy - P(86)), (cx + dx + P(18), cy - P(50))], fill=ac)
        d.ellipse([cx - P(85), cy - P(62), cx + P(85), cy + P(62)], fill=ac)
        for dx in (-P(23), P(23)):
            d.ellipse([cx + dx - P(6), cy - P(6), cx + dx + P(6), cy + P(6)], fill=fg)
        if author:
            af = _font("gothic", int(P(12)))
            d.text(((W - d.textlength(author, font=af)) / 2, H - P(34)), author, font=af, fill=fg)
    else:
        raise ValueError(f"알 수 없는 테마: {key}")
    return img


__all__ = ["THEMES", "GENRE_DEFAULT", "suggest", "render_front", "wrap"]
