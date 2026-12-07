"""표지 디자인 (Pillow).

- 앞표지 PNG: 전자책용 1600x2400px (유통사 대부분이 쓰는 2:3 비율)
- 앞표지 PNG: 인쇄용, 판형 실제 크기 300dpi + 사방 3mm 재단 여백(도련)
- 펼침 표지(뒤표지+책등+앞표지) PNG/PDF: POD·인쇄소 제출용
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

from .fonts import font_path

STYLES = {
    "minimal": "여백 많은 밝은 배경 + 왼쪽 정렬 명조 제목. 에세이·철학에 잘 맞음",
    "classic": "어두운 배경 + 이중 테두리 + 가운데 정렬. 소설·회고록에 잘 맞음",
    "bold": "큰 색면 + 굵은 고딕 제목. 실용·투자·자기계발에 잘 맞음",
    "poetry": "흰 여백 + 세로쓰기 제목. 시집에 잘 맞음",
    "gradient": "두 색 그라데이션 + 가운데 제목. 여행기·에세이에 잘 맞음",
    "photo": "내 사진(또는 AI 생성 이미지)을 배경으로 + 하단 제목. 모든 장르",
}

DEFAULT_STYLE = {
    "novel": "classic", "essay": "minimal", "poetry": "poetry", "philosophy": "minimal",
    "memoir": "classic", "practical": "bold", "travel": "gradient", "children": "gradient", "screenplay": "bold",
    "lyrics": "bold", "letter": "minimal",
}

# 판형(mm): (가로, 세로)
TRIMS = {
    "a5": (148, 210),
    "shinkook": (152, 225),  # 신국판
    "46pan": (128, 188),  # 46판
    "ebook": (148, 222),  # 전자책 PDF용(2:3에 가까운 비율)
}
BLEED_MM = 3
DPI = 300


def mm2px(mm: float, dpi: int = DPI) -> int:
    return round(mm / 25.4 * dpi)


def _hex(c: str) -> tuple[int, int, int]:
    c = c.lstrip("#")
    return tuple(int(c[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore


def _font(key: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(font_path(key), size)


def wrap(draw: ImageDraw.ImageDraw, text: str, font, max_w: int) -> list[str]:
    """한글 줄바꿈: 띄어쓰기 단위로 자르고, 한 단어가 너무 길면 글자 단위로 자른다."""
    lines: list[str] = []
    for para in text.split("\n"):
        cur = ""
        for word in para.split(" "):
            trial = (cur + " " + word).strip()
            if draw.textlength(trial, font=font) <= max_w:
                cur = trial
                continue
            if cur:
                lines.append(cur)
            if draw.textlength(word, font=font) <= max_w:
                cur = word
            else:
                cur = ""
                for ch in word:
                    if draw.textlength(cur + ch, font=font) > max_w:
                        lines.append(cur)
                        cur = ch
                    else:
                        cur += ch
        lines.append(cur)
    return [l for l in lines if l]


def fit_title(draw, text, key, max_w, max_lines, start, min_size):
    size = start
    while size > min_size:
        f = _font(key, size)
        lines = wrap(draw, text, f, max_w)
        if len(lines) <= max_lines:
            return f, lines
        size -= 4
    f = _font(key, min_size)
    return f, wrap(draw, text, f, max_w)


def draw_lines(draw, lines, font, x, y, fill, spacing=1.25, align="left", width=None):
    lh = font.size * spacing
    for i, line in enumerate(lines):
        lx = x
        if align == "center" and width:
            lx = x + (width - draw.textlength(line, font=font)) / 2
        draw.text((lx, y + i * lh), line, font=font, fill=fill)
    return y + len(lines) * lh


def _gradient(size, c1, c2):
    w, h = size
    base = Image.new("RGB", size, c1)
    top = Image.new("RGB", size, c2)
    mask = Image.linear_gradient("L").resize((w, h))
    return Image.composite(top, base, mask)


def render_front(info: dict, style: str, colors: tuple[str, str], size: tuple[int, int], bg_image: str | None = None) -> Image.Image:
    W, H = size
    c_bg, c_fg = _hex(colors[0]), _hex(colors[1])
    title = info.get("title") or "제목 없음"
    subtitle = info.get("subtitle") or ""
    author = info.get("author") or ""
    publisher = info.get("publisher") or ""
    m = int(W * 0.1)  # 바깥 여백
    u = W / 1600  # 크기 단위(1600px 기준)

    if style == "photo" and bg_image:
        img = ImageOps.fit(Image.open(bg_image).convert("RGB"), (W, H))
        shade = Image.linear_gradient("L").resize((W, H)).point(lambda v: int(v * 0.85))
        img = Image.composite(Image.new("RGB", (W, H), (0, 0, 0)), img, shade)
        d = ImageDraw.Draw(img)
        f, lines = fit_title(d, title, "gothic_xbold", W - 2 * m, 3, int(150 * u), int(70 * u))
        y = H * 0.62
        y = draw_lines(d, lines, f, m, y, (255, 255, 255))
        if subtitle:
            sf = _font("gothic", int(46 * u))
            draw_lines(d, wrap(d, subtitle, sf, W - 2 * m), sf, m, y + 30 * u, (230, 230, 230))
        af = _font("gothic_bold", int(48 * u))
        d.text((m, H - m - 48 * u), author, font=af, fill=(255, 255, 255))
        return img

    if style == "gradient" or (style == "photo" and not bg_image):
        # 글자가 흰색이므로 어두운 색(c_fg)에서 조금 밝아지는 그라데이션으로 대비를 지킨다
        dark, light = (c_fg, c_bg) if sum(c_fg) < sum(c_bg) else (c_bg, c_fg)
        mid = tuple(int(d * 0.6 + l * 0.4) for d, l in zip(dark, light))
        img = _gradient((W, H), mid, dark)
        d = ImageDraw.Draw(img)
        f, lines = fit_title(d, title, "gothic_xbold", W - 2 * m, 3, int(150 * u), int(70 * u))
        block_h = len(lines) * f.size * 1.25
        y = (H - block_h) / 2 - 60 * u
        y = draw_lines(d, lines, f, m, y, (255, 255, 255), align="center", width=W - 2 * m)
        if subtitle:
            sf = _font("gothic", int(46 * u))
            draw_lines(d, wrap(d, subtitle, sf, W - 2 * m), sf, m, y + 40 * u, (255, 255, 255), align="center", width=W - 2 * m)
        af = _font("gothic_bold", int(50 * u))
        aw = d.textlength(author, font=af)
        d.text(((W - aw) / 2, H - m - 60 * u), author, font=af, fill=(255, 255, 255))
        return img

    img = Image.new("RGB", (W, H), c_bg)
    d = ImageDraw.Draw(img)

    if style == "minimal":
        d.rectangle([m, H * 0.30, m + 120 * u, H * 0.30 + 8 * u], fill=c_fg)
        f, lines = fit_title(d, title, "myeongjo_xbold", W - 2 * m, 4, int(140 * u), int(64 * u))
        y = draw_lines(d, lines, f, m, H * 0.30 + 60 * u, c_fg, spacing=1.3)
        if subtitle:
            sf = _font("gothic", int(44 * u))
            draw_lines(d, wrap(d, subtitle, sf, W - 2 * m), sf, m, y + 40 * u, c_fg)
        af = _font("myeongjo_bold", int(50 * u))
        d.text((m, H - m - 50 * u), author, font=af, fill=c_fg)
        if publisher and publisher != author:
            pf = _font("gothic", int(32 * u))
            pw = d.textlength(publisher, font=pf)
            d.text((W - m - pw, H - m - 38 * u), publisher, font=pf, fill=c_fg)

    elif style == "classic":
        for inset, wdt in ((m * 0.5, 6 * u), (m * 0.5 + 22 * u, 2 * u)):
            d.rectangle([inset, inset, W - inset, H - inset], outline=c_fg, width=max(1, int(wdt)))
        cx = W / 2
        dm = 18 * u
        d.polygon([(cx, H * 0.24 - dm), (cx + dm, H * 0.24), (cx, H * 0.24 + dm), (cx - dm, H * 0.24)], fill=c_fg)
        f, lines = fit_title(d, title, "myeongjo_xbold", W - 2.4 * m, 4, int(140 * u), int(64 * u))
        y = draw_lines(d, lines, f, 1.2 * m, H * 0.32, c_fg, spacing=1.3, align="center", width=W - 2.4 * m)
        if subtitle:
            sf = _font("myeongjo", int(44 * u))
            y = draw_lines(d, wrap(d, subtitle, sf, W - 2.4 * m), sf, 1.2 * m, y + 40 * u, c_fg, align="center", width=W - 2.4 * m)
        d.line([cx - 80 * u, H * 0.78, cx + 80 * u, H * 0.78], fill=c_fg, width=max(1, int(3 * u)))
        af = _font("myeongjo_bold", int(52 * u))
        aw = d.textlength(author, font=af)
        d.text((cx - aw / 2, H * 0.80), author, font=af, fill=c_fg)

    elif style == "bold":
        split = int(H * 0.64)
        d.rectangle([0, 0, W, split], fill=c_bg)
        d.rectangle([0, split, W, H], fill=c_fg)
        f, lines = fit_title(d, title, "gothic_xbold", W - 2 * m, 4, int(170 * u), int(70 * u))
        block_h = len(lines) * f.size * 1.15
        draw_lines(d, lines, f, m, split - block_h - 50 * u, c_fg, spacing=1.15)
        y = split + 60 * u
        if subtitle:
            sf = _font("gothic_bold", int(46 * u))
            y = draw_lines(d, wrap(d, subtitle, sf, W - 2 * m), sf, m, y, c_bg)
        af = _font("gothic_xbold", int(54 * u))
        d.text((m, H - m - 54 * u), author, font=af, fill=c_bg)

    elif style == "poetry":
        f = _font("myeongjo_bold", int(110 * u))
        x = W - m - f.size
        y0 = H * 0.14
        step = f.size * 1.12
        col_x, col_y = x, y0
        for ch in title:
            if ch == " ":
                col_y += step * 0.5
                continue
            if col_y + step > H * 0.78:
                col_x -= f.size * 1.4
                col_y = y0
            cw = d.textlength(ch, font=f)
            d.text((col_x + (f.size - cw) / 2, col_y), ch, font=f, fill=c_fg)
            col_y += step
        af = _font("myeongjo", int(48 * u))
        ax = col_x - f.size * 1.2
        ay = y0 + step * 0.5
        for ch in author:
            cw = d.textlength(ch, font=af)
            d.text((ax + (af.size - cw) / 2, ay), ch, font=af, fill=c_fg)
            ay += af.size * 1.15
        r = 46 * u
        d.ellipse([m, H - m - 2 * r, m + 2 * r, H - m], outline=c_fg, width=max(1, int(3 * u)))
        if subtitle:
            sf = _font("myeongjo", int(36 * u))
            d.text((m, H - m - 2 * r - 70 * u), subtitle, font=sf, fill=c_fg)
    else:
        raise ValueError(f"알 수 없는 스타일: {style}")
    return img


def render_wrap(front: Image.Image, info: dict, colors: tuple[str, str], trim: str, page_count: int,
                paper_mm_per_page: float, blurb: str) -> tuple[Image.Image, dict]:
    tw, th = TRIMS[trim]
    spine_mm = round(page_count * paper_mm_per_page, 1)
    W = mm2px(tw * 2 + spine_mm + BLEED_MM * 2)
    H = mm2px(th + BLEED_MM * 2)
    fw = mm2px(tw + BLEED_MM)  # 앞·뒤표지 한쪽(도련 포함)
    sw = mm2px(spine_mm)
    c_bg, c_fg = _hex(colors[0]), _hex(colors[1])
    canvas = Image.new("RGB", (W, H), c_bg)
    canvas.paste(front.resize((fw, H)), (W - fw, 0))
    d = ImageDraw.Draw(canvas)
    u = fw / 1600
    # 뒤표지
    m = int(fw * 0.12)
    bf = _font("myeongjo", int(44 * u))
    lines = wrap(d, blurb or info.get("title", ""), bf, fw - 2 * m)[:18]
    draw_lines(d, lines, bf, m, H * 0.16, c_fg, spacing=1.6)
    bw, bh = mm2px(40), mm2px(25)
    bx, by = fw - m - bw, H - mm2px(BLEED_MM + 15) - bh
    d.rectangle([bx, by, bx + bw, by + bh], fill=(255, 255, 255), outline=(0, 0, 0), width=2)
    lf = _font("gothic", int(28 * u))
    d.text((bx + 20, by + 20), "ISBN 바코드 자리", font=lf, fill=(0, 0, 0))
    if info.get("price"):
        d.text((m, by + bh - 40 * u), f"값 {info['price']}", font=_font("gothic_bold", int(40 * u)), fill=c_fg)
    # 책등
    sx = fw
    d.rectangle([sx, 0, sx + sw, H], fill=c_fg)
    if spine_mm >= 5:
        size = min(int(sw * 0.55), int(60 * u))
        sf = _font("myeongjo_bold", size)
        txt = f"{info.get('title','')}   {info.get('author','')}"
        tmp = Image.new("RGBA", (int(d.textlength(txt, font=sf)) + 20, size + 20), (0, 0, 0, 0))
        ImageDraw.Draw(tmp).text((10, 5), txt, font=sf, fill=c_bg)
        rot = tmp.rotate(-90, expand=True)
        canvas.paste(rot, (int(sx + (sw - rot.width) / 2), int(H * 0.08)), rot)
    meta = {"spine_mm": spine_mm, "total_mm": (round(tw * 2 + spine_mm + BLEED_MM * 2, 1), th + BLEED_MM * 2),
            "bleed_mm": BLEED_MM, "dpi": DPI}
    return canvas, meta


def concept_prompts(info: dict, genre_name: str, core: str) -> list[dict]:
    """AI 이미지 생성 도구(Canva, Higgsfield 등)에 넣을 표지 배경 프롬프트 3안."""
    t = info.get("title", "")
    theme = core or t
    return [
        {"안": "A. 상징 사물", "prompt": f"Minimal book cover background for a Korean {genre_name} titled '{t}'. A single symbolic object representing '{theme}', centered, soft natural light, lots of negative space at the top for the title, muted film color palette, no text, no letters, portrait 2:3."},
        {"안": "B. 장면", "prompt": f"Cinematic still for a book cover, Korean {genre_name}, mood of '{theme}', a lone figure seen from behind in a quiet Korean street at dusk, 35mm film grain, Lee Chang-dong style restraint, empty sky area for title, no text, portrait 2:3."},
        {"안": "C. 추상", "prompt": f"Abstract textured paper art for a book cover about '{theme}', two-tone color field, subtle brush strokes, elegant and modern, generous empty area for typography, no text, portrait 2:3."},
    ]


def save_pdf_from_image(img: Image.Image, path: Path, width_mm: float, height_mm: float) -> None:
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas as rl_canvas

    pt_w, pt_h = width_mm / 25.4 * 72, height_mm / 25.4 * 72
    c = rl_canvas.Canvas(str(path), pagesize=(pt_w, pt_h))
    c.drawImage(ImageReader(img), 0, 0, width=pt_w, height=pt_h)
    c.showPage()
    c.save()
