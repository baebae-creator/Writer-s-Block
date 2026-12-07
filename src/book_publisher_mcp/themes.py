"""책 디자인 테마 42종 (앱 app/src/lib/bookThemes.ts 와 키·색이 같다). 기본 12종 + 배치형 30종.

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
    "photo_year": {"name": "사진 한 장 + 연도", "bg": "#ECE6DA", "fg": "#2A2622", "accent": "#7A6F60", "toc": "essay", "opener": "classic", "body": "myeongjo", "photo": True, "mono": True},
    "round_kids": {"name": "둥근 캐릭터", "bg": "#8ECAE6", "fg": "#073B4C", "accent": "#FFD166", "toc": "essay", "opener": "minimal", "body": "gothic"},
}


def _L(layout, name, bg, fg, ac, toc, opener, body, photo=False, mono=False):
    return {"layout": layout, "name": name, "bg": bg, "fg": fg, "accent": ac, "toc": toc, "opener": opener,
            "body": "gothic" if body == "sans" else "myeongjo", "photo": photo, "mono": mono}


# 배치형 30종: 같은 뼈대(layout)에 색·글꼴만 달리한다. 앱 LayoutCover.tsx와 배치가 같다.
THEMES.update({
    "band_ink": _L("band", "먹색 띠", "#F2EEE6", "#1E1E1E", "#1E1E1E", "poetry", "minimal", "serif"),
    "band_coral": _L("band", "코랄 띠", "#FFF6F0", "#3A2A28", "#E76F51", "essay", "classic", "serif"),
    "split_forest": _L("split", "숲색 반쪽", "#F4F1E8", "#23331F", "#3F5E3A", "essay", "classic", "serif"),
    "split_navy": _L("split", "남색 반쪽", "#FFFFFF", "#10213A", "#1F3A60", "magazine", "modern", "sans"),
    "frame_photo_cream": _L("frame_photo", "액자 속 사진", "#F3EDE2", "#2B2520", "#8C7B64", "essay", "classic", "serif", True),
    "frame_photo_black": _L("frame_photo", "검은 액자 사진", "#141414", "#F5F5F5", "#BFA46F", "essay", "classic", "serif", True),
    "full_photo_dusk": _L("full_photo", "사진 가득", "#1C2230", "#FFFFFF", "#F2B880", "magazine", "modern", "sans", True),
    "full_photo_mono": _L("full_photo", "흑백 사진 가득", "#111111", "#FFFFFF", "#DDDDDD", "essay", "classic", "serif", True, True),
    "circle_photo_pastel": _L("circle_photo", "동그란 사진", "#FCE8D8", "#4A3B35", "#F4A582", "essay", "minimal", "sans", True),
    "circle_photo_sage": _L("circle_photo", "세이지 동그란 사진", "#E3EBDD", "#2E3B2C", "#8DA67C", "essay", "minimal", "serif", True),
    "polaroid_red": _L("polaroid", "폴라로이드", "#E9D8C4", "#3B2F2A", "#C0392B", "essay", "minimal", "sans", True),
    "polaroid_blue": _L("polaroid", "하늘색 폴라로이드", "#CFE3EE", "#1D3557", "#E63946", "essay", "minimal", "sans", True),
    "arch_photo": _L("arch", "아치 창 사진", "#EFE4D6", "#3D2C24", "#C26A3D", "essay", "classic", "serif", True),
    "arch_moon": _L("arch", "아치와 달", "#1D2340", "#F1E9D2", "#E9D8A6", "poetry", "minimal", "serif"),
    "stripes_retro": _L("stripes", "레트로 줄무늬", "#FFF3DC", "#3B2A1A", "#E07A2E", "magazine", "modern", "sans"),
    "stripes_mono": _L("stripes", "검정 줄무늬", "#FFFFFF", "#111111", "#111111", "magazine", "modern", "sans"),
    "initial_red": _L("initial", "큰 첫 글자", "#F5EFE6", "#2A1D1A", "#B23A2E", "essay", "classic", "serif"),
    "initial_ink": _L("initial", "흐린 첫 글자", "#ECE9E2", "#1B1B1B", "#C9C3B6", "poetry", "minimal", "serif"),
    "corner_mint": _L("corner", "민트 모서리", "#FFFFFF", "#0D1B2A", "#2EC4B6", "magazine", "modern", "sans"),
    "corner_orange": _L("corner", "주황 모서리", "#FAF7F2", "#1A1A1A", "#F77F00", "magazine", "modern", "sans"),
    "vertical_sans": _L("vertical", "세로 고딕", "#E8EEF2", "#16222E", "#4A7FA7", "essay", "modern", "sans"),
    "dots_kids": _L("dots", "물방울 무늬", "#FFF1C1", "#2B2D42", "#EF476F", "essay", "minimal", "sans"),
    "dots_quiet": _L("dots", "점 격자 노트", "#FAFAF7", "#222222", "#9AA5B1", "magazine", "modern", "sans"),
    "horizon_sunset": _L("horizon", "노을 수평선", "#F9D9B8", "#4A2C2A", "#E76F51", "essay", "classic", "serif"),
    "horizon_sea": _L("horizon", "바다 수평선", "#DCEFF5", "#0B3954", "#087E8B", "essay", "classic", "serif"),
    "stamp_violet": _L("stamp", "보라 우표", "#F6F1E7", "#3E2F5B", "#7D5BA6", "essay", "minimal", "serif"),
    "stamp_green": _L("stamp", "초록 인지", "#EEF3E8", "#26412D", "#5B8C5A", "poetry", "minimal", "serif"),
    "diagonal_red": _L("diagonal", "빨강 사선", "#FFFFFF", "#111111", "#E63946", "magazine", "modern", "sans"),
    "diagonal_night": _L("diagonal", "밤 사선", "#0B132B", "#E0E1DD", "#5BC0BE", "magazine", "modern", "sans"),
    "noir_photo": _L("full_photo", "흑백 사진과 빨강", "#0E0E10", "#FFFFFF", "#D7262E", "magazine", "modern", "serif", True, True),
})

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
    if th.get("layout"):
        return _render_layout(img, d, th, info, P, W, H, bg, fg, ac, title_block, small)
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

            pic = ImageOps.grayscale(ImageOps.fit(ImageOps.exif_transpose(Image.open(photo)).convert("RGB"), (int(W - 2 * P(20)), int(ph)))).convert("RGB")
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


def _photo_img(info: dict, th: dict, w: int, h: int, ac) -> Image.Image:
    """저자 사진을 (w, h)에 맞춰 잘라 준다. 사진이 없으면 사람 윤곽 자리 표시."""
    from PIL import ImageOps

    path = info.get("photo")
    if path:
        try:
            pic = ImageOps.fit(ImageOps.exif_transpose(Image.open(path)).convert("RGB"), (max(1, w), max(1, h)))
            return ImageOps.grayscale(pic).convert("RGB") if th.get("mono") else pic
        except Exception:  # noqa: BLE001 — 깨진 사진이면 자리 표시로
            pass
    base = (126, 126, 126) if th.get("mono") else ac
    ph = Image.new("RGB", (max(1, w), max(1, h)), base)
    pd = ImageDraw.Draw(ph)
    shade = tuple(int(c * 0.82) for c in base)
    r = w * 0.15
    pd.ellipse([w / 2 - r, h - h * 0.3 - r * 2 - w * 0.02, w / 2 + r, h - h * 0.3 - w * 0.02], fill=shade)
    pd.pieslice([w * 0.2, h - h * 0.3, w * 0.8, h + h * 0.3], 180, 360, fill=shade)
    return ph


def _mask(size, shape: str, radius: float = 0) -> Image.Image:
    w, h = size
    m = Image.new("L", size, 0)
    md = ImageDraw.Draw(m)
    if shape == "circle":
        md.ellipse([0, 0, w - 1, h - 1], fill=255)
    elif shape == "arch":
        md.rectangle([0, w / 2, w, h], fill=255)
        md.ellipse([0, 0, w - 1, w - 1], fill=255)
    else:
        md.rectangle([0, 0, w, h], fill=255)
    return m


def _render_layout(img, d, th, info, P, W, H, bg, fg, ac, title_block, small):
    """배치형 30종. 앱 LayoutCover.tsx와 같은 자리(300×450 단위)에 그린다."""
    lay = th["layout"]
    title = info.get("title") or "제목 없음"
    sub = info.get("subtitle") or ""
    author = info.get("author") or ""
    tkey = "gothic_xbold" if th["body"] == "gothic" else "myeongjo_xbold"
    long_ = len(title) > 12
    sp = 1.15 if th["body"] == "gothic" else 1.3
    lw = max(1, int(P(1.5)))

    def centered(text, y, color, key="gothic", size=12):
        if text:
            f = _font(key, int(P(size)))
            d.text(((W - d.textlength(text, font=f)) / 2, y), text, font=f, fill=color)

    if lay == "band":
        top, bh = H * 0.36, H * 0.28
        d.rectangle([0, top, W, top + bh], fill=ac)
        title_block(tkey, P(24), top + bh * 0.28, W - P(48), 24 if long_ else 30, 16, color=bg, lines=3, spacing=sp)
        small(sub, P(24), H * 0.68, fg, "gothic", 12)
        small(author, P(24), H - P(34), fg, "gothic", 12)
    elif lay == "split":
        d.rectangle([0, 0, W * 0.34, H], fill=ac)
        x = W * 0.34 + P(18)
        y = title_block(tkey, x, P(30), W - x - P(18), 20 if long_ else 26, 13, lines=5, spacing=sp)
        small(sub, x, y + P(6), fg, "gothic", 12)
        small(author, x, H - P(34), fg, "gothic", 12)
    elif lay == "frame_photo":
        fw, fh = int(W - P(52)), int(H * 0.5 + P(17))
        x0, y0 = int(P(26)), int(P(26))
        d.rectangle([x0, y0, x0 + fw, y0 + fh], outline=ac, width=lw)
        pw, ph = int(fw - P(17)), int(H * 0.5)
        img.paste(_photo_img(info, th, pw, ph, ac), (int(x0 + P(8.5)), int(y0 + P(8.5))))
        y = title_block(tkey, P(26), y0 + fh + P(16), W - P(52), 20 if long_ else 24, 13, lines=2, align="center", spacing=sp)
        centered(sub, y + P(6), ac)
        centered(author, H - P(36), fg)
    elif lay == "full_photo":
        img.paste(_photo_img(info, th, W, H, ac), (0, 0))
        bar = int(H * 0.34)
        overlay = Image.new("RGBA", (W, bar), (0, 0, 0, 166))
        img.paste(overlay, (0, H - bar), overlay)
        d2 = ImageDraw.Draw(img)
        d2.rectangle([P(22), H - bar + P(22), P(50), H - bar + P(25)], fill=ac)
        y = title_block(tkey, P(22), H - bar + P(36), W - P(44), 24 if long_ else 28, 15, lines=2, spacing=sp)
        if sub:
            small(sub, P(22), y + P(6), fg, "gothic", 12)
            y += P(22)
        small(author, P(22), max(y + P(10), H - P(34)), fg, "gothic", 12)
    elif lay == "circle_photo":
        dd = int(W * 0.6)
        cx, top = W / 2, P(40)
        d.ellipse([cx - dd / 2 - P(7), top - P(7), cx + dd / 2 + P(7), top + dd + P(7)], outline=ac, width=max(1, int(P(2))))
        img.paste(_photo_img(info, th, dd, dd, ac), (int(cx - dd / 2), int(top)), _mask((dd, dd), "circle"))
        y = title_block(tkey, P(22), top + dd + P(24), W - P(44), 20 if long_ else 26, 13, lines=2, align="center", spacing=sp)
        centered(sub, y + P(6), fg)
        centered(author, H - P(36), fg)
    elif lay == "polaroid":
        cw = int(W * 0.7)
        card = Image.new("RGB", (cw, int(cw + P(24))), (255, 255, 255))
        card.paste(_photo_img(info, th, int(cw - P(20)), int(cw - P(20)), ac), (int(P(10)), int(P(10))))
        card = card.rotate(4, expand=True, fillcolor=bg, resample=Image.BICUBIC)
        img.paste(card, (int((W - card.width) / 2), int(P(30))))
        d2 = ImageDraw.Draw(img)
        tape = Image.new("RGBA", (int(P(46)), int(P(14))), ac + (180,)).rotate(-8, expand=True)
        img.paste(tape, (int(W * 0.54), int(P(20))), tape)
        y = title_block(tkey, P(24), P(30) + card.height + P(18), W - P(48), 20 if long_ else 26, 13, lines=2, spacing=sp)
        small(sub, P(24), y + P(6), fg, "gothic", 12)
        small(author, P(24), H - P(34), fg, "gothic", 12)
        del d2
    elif lay == "arch":
        aw, ah = int(W * 0.62), int(H * 0.48)
        x0, y0 = int((W - aw) / 2), int(P(36))
        if th.get("photo"):
            img.paste(_photo_img(info, th, aw, ah, ac), (x0, y0), _mask((aw, ah), "arch"))
        else:
            glow = Image.new("RGB", (aw, ah), tuple(min(255, c + 22) for c in bg))
            img.paste(glow, (x0, y0), _mask((aw, ah), "arch"))
            r = aw * 0.2
            d.ellipse([W / 2 - r, y0 + ah / 2 - r, W / 2 + r, y0 + ah / 2 + r], fill=ac)
        y = title_block(tkey, P(22), y0 + ah + P(18), W - P(44), 20 if long_ else 26, 13, lines=2, align="center", spacing=sp)
        centered(sub, y + P(6), fg)
        centered(author, H - P(36), fg)
    elif lay == "stripes":
        sh = H * 0.44 / 6
        for i in range(6):
            if i % 2 == 0:
                a = 1 - i * 0.12
                col = tuple(int(bg[j] + (ac[j] - bg[j]) * a) for j in range(3))
                d.rectangle([0, i * sh, W, (i + 1) * sh], fill=col)
        y = title_block(tkey, P(22), H * 0.44 + P(22), W - P(44), 26 if long_ else 34, 16, lines=3, spacing=sp)
        small(sub, P(22), y + P(6), fg, "gothic", 12)
        small(author, P(22), H - P(34), fg, "gothic", 12)
    elif lay == "initial":
        first = title.strip()[:1]
        f = _font("myeongjo_xbold", int(P(300)))
        d.text((-P(12), -P(70)), first, font=f, fill=ac)
        # 제목은 아래에서 위로 쌓는다(긴 제목도 바닥 여백 안에).
        f2, ls = fit_title(d, title, tkey, int(W - P(48)), 2, int(P(22 if long_ else 28)), int(P(13)))
        lh = f2.size * sp
        y0 = H - P(54) - lh * len(ls) - (P(20) if sub else 0)
        draw_lines(d, ls, f2, P(24), y0, fg, spacing=sp)
        small(sub, P(24), H - P(54) - P(14), fg, "gothic", 12)
        small(author, P(24), H - P(34), fg, "gothic", 12)
    elif lay == "corner":
        y = title_block(tkey, P(24), P(24), W - P(48), 34 if long_ else 44, 18, lines=4, spacing=1.12)
        small(sub, P(24), y + P(8), fg, "gothic", 12)
        s_ = W * 0.46
        d.rectangle([W - s_, H - s_, W, H], fill=ac)
        small(author, P(24), H - P(36), fg, "gothic", 12)
    elif lay == "vertical":
        d.rectangle([P(26), P(26), P(26) + max(2, P(4)), P(26) + H * 0.4], fill=ac)
        f = _font("gothic_xbold", int(P(30)))
        y = P(30)
        for ch in title.replace("  ", " ")[:11]:
            if ch == " ":
                y += P(18)
                continue
            d.text((W - P(26) - f.size + (f.size - d.textlength(ch, font=f)) / 2, y), ch, font=f, fill=fg)
            y += P(36)
        small(author, P(26), H - P(38), fg, "gothic", 12)
    elif lay == "dots":
        big = th is THEMES.get("dots_kids")
        r = P(9 if big else 3)
        cols, rows = 6, 5
        for i in range(rows):
            for j in range(cols):
                cx = P(22) + (W - P(44)) * (j + 0.5) / cols
                cy = P(22) + H * 0.5 * (i + 0.5) / rows
                d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=ac)
        y = title_block(tkey, P(22), P(22) + H * 0.5 + P(14), W - P(44), 24 if long_ else 30, 15, lines=3, spacing=sp)
        small(sub, P(22), y + P(6), fg, "gothic", 12)
        small(author, P(22), H - P(34), fg, "gothic", 12)
    elif lay == "horizon":
        sun = W * 0.34
        hy = H * 0.56
        d.ellipse([(W - sun) / 2, hy - sun / 2, (W + sun) / 2, hy + sun / 2], fill=ac)
        d.rectangle([0, hy, W, H], fill=fg)
        y = title_block(tkey, P(22), hy + P(22), W - P(44), 22 if long_ else 28, 14, color=bg, lines=3, spacing=sp)
        small(sub, P(22), y + P(6), bg, "gothic", 12)
        small(author, P(22), H - P(34), bg, "gothic", 12)
    elif lay == "stamp":
        sw, shh = W * 0.56, W * 0.68
        x0, y0 = (W - sw) / 2, P(40)
        tint = tuple(int(bg[j] + (ac[j] - bg[j]) * 0.2) for j in range(3))
        d.rectangle([x0 + P(10), y0 + P(10), x0 + sw - P(10), y0 + shh - P(10)], fill=tint)
        r = P(3)
        step = P(9)
        for edge in range(2):
            n = int(sw / step)
            for k in range(n + 1):
                x = x0 + k * sw / n
                yy = y0 if edge == 0 else y0 + shh
                d.ellipse([x - r, yy - r, x + r, yy + r], fill=ac)
            n = int(shh / step)
            for k in range(n + 1):
                yy = y0 + k * shh / n
                x = x0 if edge == 0 else x0 + sw
                d.ellipse([x - r, yy - r, x + r, yy + r], fill=ac)
        c = P(23)
        d.ellipse([W / 2 - c, y0 + shh / 2 - c, W / 2 + c, y0 + shh / 2 + c], outline=ac, width=max(1, int(P(2))))
        y = title_block(tkey, P(30), y0 + shh + P(20), W - P(60), 20 if long_ else 26, 13, lines=2, align="center", spacing=sp)
        centered(sub, y + P(6), fg)
        centered(author, H - P(36), fg)
    elif lay == "diagonal":
        import math

        a = math.radians(18)
        y_left, y_right = H * 0.5 + W * math.tan(a) * 0.5 + P(30), H * 0.5 - W * math.tan(a) * 0.5 + P(30)
        d.polygon([(0, y_left), (W, y_right), (W, H), (0, H)], fill=ac)
        y = title_block(tkey, P(24), P(24), W - P(48), 30 if long_ else 40, 16, lines=3, spacing=1.12)
        small(sub, P(24), y + P(8), fg, "gothic", 12)
        if author:
            af = _font("gothic", int(P(12)))
            d.text((W - P(24) - d.textlength(author, font=af), H - P(36)), author, font=af, fill=bg)
    else:
        raise ValueError(f"알 수 없는 배치: {lay}")
    return img


__all__ = ["THEMES", "GENRE_DEFAULT", "suggest", "render_front", "wrap"]
