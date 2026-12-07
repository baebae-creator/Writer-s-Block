"""책 내지 PDF 조판 (reportlab).

구성: [앞표지] → 속표지 → 판권면 → 목차 → 본문(장마다 새 쪽) → 저자 소개
- 인쇄용 판형은 홀수·짝수 쪽 안쪽 여백을 다르게(제본 여백) 잡는다.
- 쪽 위에는 책 제목(짝수 쪽)과 장 제목(홀수 쪽), 아래에는 쪽 번호.
- 원고 표기: '## 소제목', '### 시 제목'(시집), '> 인용', '***' 장면 전환, '---' 쪽 넘김(그림책)
"""

from __future__ import annotations

import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    Image as RLImage,
    NextPageTemplate,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
)
from reportlab.platypus.tableofcontents import TableOfContents

from .cover import TRIMS
from .fonts import font_path

_REGISTERED = False


def _register() -> None:
    global _REGISTERED
    if _REGISTERED:
        return
    for name, key in [("Myeongjo", "myeongjo"), ("Myeongjo-Bold", "myeongjo_bold"),
                      ("Gothic", "gothic"), ("Gothic-Bold", "gothic_bold")]:
        pdfmetrics.registerFont(TTFont(name, font_path(key)))
    pdfmetrics.registerFontFamily("Myeongjo", normal="Myeongjo", bold="Myeongjo-Bold", italic="Myeongjo", boldItalic="Myeongjo-Bold")
    pdfmetrics.registerFontFamily("Gothic", normal="Gothic", bold="Gothic-Bold", italic="Gothic", boldItalic="Gothic-Bold")
    _REGISTERED = True


class ChapterTitle(Paragraph):
    def __init__(self, text, style, toc_text, level=0, toc_label=None):
        super().__init__(text, style)
        self.toc_text = toc_text
        self.toc_level = level
        self.toc_label = toc_label or toc_text  # 목차에 보일 글(매거진형은 번호를 붙인다)


class BookDoc(BaseDocTemplate):
    def __init__(self, filename, book_title, mirror, **kw):
        super().__init__(filename, **kw)
        self.book_title = book_title
        self.mirror = mirror
        self.current_chapter = ""
        self.chapter_start_page = -1

    def afterFlowable(self, flowable):
        if isinstance(flowable, ChapterTitle):
            if flowable.toc_level == 0:
                self.current_chapter = flowable.toc_text
                self.chapter_start_page = self.page
            self.notify("TOCEntry", (flowable.toc_level, flowable.toc_label, self.page))

    def afterPage(self):
        if not self.mirror:
            return
        idx = getattr(self, "_nextPageTemplateIndex", None)
        nxt = self.pageTemplates[idx].id if idx is not None else self.pageTemplate.id
        if nxt.startswith("body"):
            self.handle_nextPageTemplate("body_even" if (self.page + 1) % 2 == 0 else "body_odd")


def _inline(text: str) -> str:
    t = escape(text)
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)


def build_pdf(proj: dict, out_path: Path, trim: str = "a5", font: str = "myeongjo",
              cover_png: str | None = None, sample_chapters: int | None = None, theme: str | None = None) -> dict:
    """theme: 책 디자인 테마 키(themes.THEMES). 목차 모양·장 시작 쪽·본문 글꼴이 테마를 따른다."""
    _register()
    from .themes import THEMES

    th = THEMES.get(theme or "")
    if th:
        font = th["body"]
    toc_kind = th["toc"] if th else "essay"
    opener = th["opener"] if th else "plain"
    accent = th["accent"] if th and th["accent"] not in ("#111111", "#FFFFFF") else "#8A6A4F"
    from . import store

    info = proj["info"]
    genre = proj["genre"]
    tw, th = TRIMS[trim]
    page = (tw * mm, th * mm)
    is_ebook = trim == "ebook"
    mirror = not is_ebook
    body_font = "Myeongjo" if font == "myeongjo" else "Gothic"
    bold_font = body_font + "-Bold"
    scale = tw / 148

    base_size = 10.5 * scale if genre != "children" else 15 * scale
    S = {
        "body": ParagraphStyle("body", fontName=body_font, fontSize=base_size, leading=base_size * 1.75,
                               alignment=TA_JUSTIFY, firstLineIndent=base_size, spaceAfter=base_size * 0.35, wordWrap=None),
        "poem": ParagraphStyle("poem", fontName=body_font, fontSize=base_size, leading=base_size * 1.9, alignment=TA_LEFT),
        "kids": ParagraphStyle("kids", fontName=bold_font, fontSize=base_size, leading=base_size * 1.7, alignment=TA_CENTER),
        "chapter": ParagraphStyle("chapter", fontName=bold_font, fontSize=17 * scale, leading=24 * scale,
                                  alignment=TA_LEFT, spaceBefore=30 * scale, spaceAfter=22 * scale),
        "chapno": ParagraphStyle("chapno", fontName="Gothic", fontSize=9 * scale, leading=12 * scale, textColor="#888888"),
        "h2": ParagraphStyle("h2", fontName=bold_font, fontSize=12.5 * scale, leading=18 * scale, spaceBefore=14 * scale, spaceAfter=8 * scale),
        "poemtitle": ParagraphStyle("poemtitle", fontName=bold_font, fontSize=13 * scale, leading=18 * scale, spaceBefore=20 * scale, spaceAfter=18 * scale),
        "quote": ParagraphStyle("quote", fontName="Gothic", fontSize=base_size * 0.92, leading=base_size * 1.7,
                                leftIndent=12 * scale, rightIndent=8 * scale, textColor="#444444", spaceBefore=6, spaceAfter=10),
        "break": ParagraphStyle("break", fontName="Gothic", fontSize=base_size, alignment=TA_CENTER, spaceBefore=10, spaceAfter=14),
        "title": ParagraphStyle("title", fontName=bold_font, fontSize=24 * scale, leading=32 * scale, alignment=TA_CENTER),
        "subtitle": ParagraphStyle("subtitle", fontName=body_font, fontSize=11 * scale, leading=16 * scale, alignment=TA_CENTER),
        "author": ParagraphStyle("author", fontName=body_font, fontSize=12 * scale, leading=16 * scale, alignment=TA_CENTER),
        "small": ParagraphStyle("small", fontName="Gothic", fontSize=7.5 * scale, leading=12 * scale),
        "sc_head": ParagraphStyle("sc_head", fontName="Gothic-Bold", fontSize=base_size * 1.02, leading=base_size * 1.6,
                                  spaceBefore=base_size * 1.4, spaceAfter=base_size * 0.5, backColor="#EFEFEF", borderPadding=(3, 4, 3, 4)),
        "sc_action": ParagraphStyle("sc_action", fontName=body_font, fontSize=base_size, leading=base_size * 1.7, spaceAfter=base_size * 0.4),
        "sc_dialogue": ParagraphStyle("sc_dialogue", fontName=body_font, fontSize=base_size, leading=base_size * 1.65,
                                      leftIndent=base_size * 5.5, firstLineIndent=-base_size * 5.5, spaceAfter=base_size * 0.3),
        "sc_na": ParagraphStyle("sc_na", fontName="Gothic", fontSize=base_size * 0.95, leading=base_size * 1.65,
                                leftIndent=base_size * 5.5, firstLineIndent=-base_size * 5.5, textColor="#444444", spaceAfter=base_size * 0.3),
        "sc_trans": ParagraphStyle("sc_trans", fontName="Gothic-Bold", fontSize=base_size * 0.9, alignment=2, spaceAfter=base_size * 0.6),
        "tochead": ParagraphStyle("tochead", fontName=bold_font, fontSize=15 * scale, leading=20 * scale, spaceAfter=18 * scale),
        # 장 시작 쪽 3종(테마): classic 가운데 정렬, modern 큰 번호, minimal 위쪽을 비운다
        "op_cl_no": ParagraphStyle("op_cl_no", fontName=body_font, fontSize=9 * scale, leading=13 * scale, alignment=TA_CENTER,
                                   textColor=accent, spaceBefore=40 * scale),
        "op_cl_title": ParagraphStyle("op_cl_title", fontName=bold_font, fontSize=17 * scale, leading=24 * scale, alignment=TA_CENTER,
                                      spaceBefore=6 * scale, spaceAfter=26 * scale),
        "op_mo_no": ParagraphStyle("op_mo_no", fontName="Gothic-Bold", fontSize=44 * scale, leading=46 * scale, textColor="#E2DCD2"),
        "op_mo_title": ParagraphStyle("op_mo_title", fontName="Gothic-Bold", fontSize=17 * scale, leading=23 * scale,
                                      spaceBefore=2 * scale, spaceAfter=22 * scale),
        "op_mi_title": ParagraphStyle("op_mi_title", fontName=body_font, fontSize=14 * scale, leading=20 * scale, spaceAfter=10 * scale),
    }

    # 여백(mm): 안쪽(제본), 바깥, 위, 아래
    inner, outer, top, bottom = (20, 15, 20, 20) if not is_ebook else (16, 16, 18, 18)
    inner, outer, top, bottom = (v * scale for v in (inner, outer, top, bottom))
    fw = page[0] - (inner + outer) * mm
    fh = page[1] - (top + bottom) * mm

    def frame(left_mm):
        return Frame(left_mm * mm, bottom * mm, fw, fh, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)

    def deco(canv, doc):
        if not doc.pageTemplate.id.startswith("body"):
            return
        canv.saveState()
        canv.setFont("Gothic", 7.5 * scale)
        canv.setFillColorRGB(0.45, 0.45, 0.45)
        pg = doc.page
        canv.drawCentredString(page[0] / 2, (bottom * mm) / 2, str(pg))
        if pg != doc.chapter_start_page:
            y = page[1] - (top * mm) / 2
            if pg % 2 == 0:
                canv.drawString((outer if mirror else inner) * mm, y, info["title"])
            else:
                canv.drawRightString(page[0] - (outer if mirror else inner) * mm, y, doc.current_chapter)
        canv.restoreState()

    def draw_cover(canv, doc):
        if cover_png:
            canv.drawImage(cover_png, 0, 0, width=page[0], height=page[1])

    doc = BookDoc(str(out_path), info["title"], mirror, pagesize=page, title=info["title"], author=info.get("author", ""),
                  leftMargin=0, rightMargin=0, topMargin=0, bottomMargin=0)
    templates = [
        PageTemplate("cover", [Frame(0, 0, page[0], page[1])], onPage=draw_cover),
        PageTemplate("front", [frame(inner)]),
        PageTemplate("body_odd", [frame(inner)], onPageEnd=deco),
        PageTemplate("body_even", [frame(outer if mirror else inner)], onPageEnd=deco),
    ]
    doc.addPageTemplates(templates)

    story: list = []
    if cover_png:
        story += [NextPageTemplate("front"), Spacer(1, 1), PageBreak()]
    else:
        doc.pageTemplates.insert(0, doc.pageTemplates.pop(1))  # 'front'로 시작

    # 속표지
    story += [Spacer(1, fh * 0.3), Paragraph(_inline(info["title"]), S["title"])]
    if info.get("subtitle"):
        story += [Spacer(1, 10), Paragraph(_inline(info["subtitle"]), S["subtitle"])]
    story += [Spacer(1, fh * 0.25), Paragraph(_inline(info.get("author", "")), S["author"]), PageBreak()]

    # 판권면
    colophon = [
        f"<b>{_inline(info['title'])}</b>",
        f"초판 1쇄 펴낸날 {escape(info.get('pub_date') or '____년 __월 __일')}",
        f"지은이 {_inline(info.get('author', ''))}",
        f"펴낸곳 {_inline(info.get('publisher') or info.get('author', ''))}",
        f"ISBN {escape(info.get('isbn') or '(발급 후 기입)')}",
    ]
    if info.get("price"):
        colophon.append(f"값 {escape(str(info['price']))}")
    colophon += ["", "이 책의 저작권은 지은이에게 있습니다.", "저작권자의 허락 없이 내용의 전부 또는 일부를 복제·전재할 수 없습니다."]
    story += [Spacer(1, fh * 0.58)] + [Paragraph(c or "&nbsp;", S["small"]) for c in colophon] + [PageBreak()]

    # 목차
    toc = TableOfContents()
    toc.levelStyles = [
        ParagraphStyle("toc0", fontName=bold_font, fontSize=10 * scale, leading=17 * scale, leftIndent=0, firstLineIndent=0),
        ParagraphStyle("toc1", fontName=body_font, fontSize=9 * scale, leading=14 * scale, leftIndent=10 * scale, firstLineIndent=0),
    ]
    toc.dotsMinLevel = 0
    toc_head = Paragraph("차례", S["tochead"])
    if toc_kind == "essay" and th:
        toc_head = Paragraph("차&nbsp;&nbsp;례", ParagraphStyle("tochead_e", parent=S["tochead"], alignment=TA_CENTER, spaceAfter=26 * scale))
    elif toc_kind == "poetry":
        toc.dotsMinLevel = 9  # 점선 없이 제목만, 넓은 행간
        toc.levelStyles[0] = ParagraphStyle("toc0p", fontName=body_font, fontSize=10 * scale, leading=22 * scale)
        toc_head = Spacer(1, fh * 0.18)
    elif toc_kind == "magazine":
        toc.dotsMinLevel = 9
        toc.levelStyles[0] = ParagraphStyle("toc0m", fontName="Gothic-Bold", fontSize=10.5 * scale, leading=22 * scale)
        toc_head = Paragraph("CONTENTS", ParagraphStyle("tochead_m", fontName="Gothic-Bold", fontSize=20 * scale, leading=26 * scale, spaceAfter=20 * scale))
    story += [toc_head, toc, NextPageTemplate("body_odd"), PageBreak()]

    chapters = store.ordered_chapters(proj)
    if sample_chapters:
        chapters = chapters[:sample_chapters]
    unit = {"poetry": "부", "screenplay": "화"}.get(genre, "장")
    for idx, (_no, ch) in enumerate(chapters):
        if idx > 0:
            story.append(PageBreak())
        # 장 번호는 원고에 건너뛴 번호가 있어도 1, 2, 3…으로 다시 매긴다(간격이 들쭉날쭉해지지 않게).
        no = idx + 1
        title = ch.get("title") or f"{no}{unit}"
        roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]
        label = (f"{no:02d}   {title}" if toc_kind == "magazine"
                 else f"{roman[no - 1]}. {title}" if (toc_kind == "essay" and th and no <= 10) else title)
        if opener == "classic":
            story.append(Paragraph(f"제 {no} {unit}", S["op_cl_no"]))
            story.append(ChapterTitle(_inline(title), S["op_cl_title"], title, 0, label))
        elif opener == "modern":
            story.append(Paragraph(f"{no:02d}", S["op_mo_no"]))
            story.append(ChapterTitle(_inline(title), S["op_mo_title"], title, 0, label))
        elif opener == "minimal":
            story.append(Spacer(1, fh * 0.28))
            story.append(ChapterTitle(_inline(title), S["op_mi_title"], title, 0, label))
            story.append(Paragraph("—", S["chapno"]))
            story.append(Spacer(1, 10 * scale))
        else:
            story.append(Paragraph(f"{no}{unit}" if genre not in ("children",) else "&nbsp;", S["chapno"]))
            story.append(ChapterTitle(_inline(title), S["chapter"], title, 0))
        story += _content_flowables(ch.get("content", ""), genre, S)

    if info.get("author_bio"):
        story += [NextPageTemplate("front"), PageBreak(), Paragraph("지은이 소개", S["h2"])]
        story += [Paragraph(_inline(p), S["body"]) for p in info["author_bio"].split("\n") if p.strip()]

    doc.multiBuild(story)
    return {"path": str(out_path), "pages": doc.page, "trim_mm": (tw, th)}


def _screenplay_flowables(content: str, S: dict) -> list:
    from .screenplay import parse

    out: list = []
    for b in parse(content):
        t = b["type"]
        if t == "scene":
            out.append(Paragraph(_inline(b["raw"]), S["sc_head"]))
        elif t == "action":
            txt = _inline(b["text"])
            out.append(Paragraph(f"({txt})" if b.get("short") else txt, S["sc_action"]))
        elif t == "dialogue":
            paren = f"({_inline(b['paren'])}) " if b["paren"] else ""
            name = _inline(b["name"]) + (" (E)" if b.get("offscreen") else "")
            out.append(Paragraph(f"<b>{name}</b>&nbsp;&nbsp;&nbsp;{paren}{_inline(b['text'])}", S["sc_dialogue"]))
        elif t == "narration":
            out.append(Paragraph(f"<b>NA</b>&nbsp;&nbsp;&nbsp;{_inline(b['text'])}", S["sc_na"]))
        elif t == "transition":
            out.append(Paragraph(_inline(b["text"]), S["sc_trans"]))
    return out


def _content_flowables(content: str, genre: str, S: dict) -> list:
    from . import manuscript

    if genre == "screenplay":
        return _screenplay_flowables(content, S)
    out: list = []
    poem_mode = genre == "poetry"
    kids = genre == "children"
    first_para = True
    for kind, text in manuscript.blocks(content, genre):
        if kind == "pagebreak":
            out.append(PageBreak())
            continue
        if kind == "break":
            out.append(Paragraph("*&nbsp;&nbsp;&nbsp;*&nbsp;&nbsp;&nbsp;*", S["break"]))
            continue
        if kind == "h3":
            if poem_mode:
                if not first_para:
                    out.append(PageBreak())
                first_para = False
                out.append(ChapterTitle(_inline(text), S["poemtitle"], text, 1))
            else:
                out.append(Paragraph(_inline(text), S["h2"]))
            continue
        if kind == "h2":
            out.append(Paragraph(_inline(text), S["h2"]))
            continue
        if kind == "quote":
            out.append(Paragraph(_inline(text).replace("\n", "<br/>"), S["quote"]))
            continue
        style = S["poem"] if poem_mode else S["kids"] if kids else S["body"]
        if (poem_mode or kids) and out and not first_para:
            # 연 사이는 한 줄만 띄운다(문단마다 같은 간격).
            out.append(Spacer(1, style.leading * 0.6))
        first_para = False
        out.append(Paragraph(_inline(text).replace("\n", "<br/>"), style))
    return out
