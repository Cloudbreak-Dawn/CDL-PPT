# -*- coding: utf-8 -*-
"""PPT 混合版生成器：背景可选，文字/形状/页码全部原生可编辑。

    python build_mixed.py deck.json out.pptx

deck.json:
{
  "style": "gov|bold|min",
  "palette": {"bg","bg_dark","ink","muted","primary","accent","card","on_dark"},
  "fonts": {"title","body"},
  "pages": [{"type":"cover|agenda|content|compare|process|quote|end", ...}]
}
"""
import json
import re
import sys
from pathlib import Path

from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.ns import qn

# ---------- 网格 ----------
W, H = 13.333, 7.5
M = 0.85                    # 左右边距
CW = W - M * 2              # 内容宽度
TITLE_Y, SUB_Y, RULE_Y = 0.95, 1.78, 2.16
BODY_TOP = 2.40
BODY_BOTTOM_Q = 6.15        # 有引用条
BODY_BOTTOM = 6.75          # 无引用条
QUOTE_Y = 6.32
FOOT_Y = 7.12

DEFAULT_PALETTE = {
    "bg": "#FFFFFF", "bg_dark": "#111111", "ink": "#111111", "muted": "#777777",
    "primary": "#111111", "accent": "#999999", "card": "#F5F5F5", "on_dark": "#FFFFFF",
}

STYLES = {
    "gov": dict(title_font="仿宋", body_font="仿宋", title=34, sub=15, card_head=16,
                body=12.5, foot=9, radius=0.04, decor="line"),
    "bold": dict(title_font="宋体", body_font="仿宋", title=34, sub=15, card_head=16,
                 body=12.5, foot=9, radius=0.06, decor="line"),
    "min": dict(title_font="思源宋体 CN", body_font="思源黑体 CN", title=30, sub=14, card_head=15,
                body=12, foot=9, radius=0.03, decor="line"),
}


def rgb(h):
    h = str(h).lstrip("#")
    return RGBColor(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def resolve(spec):
    st = dict(STYLES.get(spec.get("style", "gov"), STYLES["gov"]))
    pal = dict(DEFAULT_PALETTE)
    pal.update({k: v for k, v in (spec.get("palette") or {}).items() if v})
    st.update({k: rgb(v) for k, v in pal.items()})
    for k in ("title", "body"):
        v = (spec.get("fonts") or {}).get(k)
        if v:
            st[k + "_font"] = v
    return st


def gold_fill(run, stops=("F8E7A0", "D9B44A", "FFF3C4")):
    """给文字加金色渐变填充（烫金效果）。"""
    rPr = run._r.get_or_add_rPr()
    for tag in ("a:solidFill", "a:gradFill"):
        for el in rPr.findall(qn(tag)):
            rPr.remove(el)
    grad = rPr.makeelement(qn("a:gradFill"), {"flip": "none", "rotWithShape": "1"})
    gs_lst = grad.makeelement(qn("a:gsLst"), {})
    for i, c in enumerate(stops):
        gs = grad.makeelement(qn("a:gs"), {"pos": str(int(i * 100000 / (len(stops) - 1)))})
        clr = grad.makeelement(qn("a:srgbClr"), {"val": c})
        gs.append(clr)
        gs_lst.append(gs)
    grad.append(gs_lst)
    lin = grad.makeelement(qn("a:lin"), {"ang": "5400000", "scaled": "0"})
    grad.append(lin)
    # 必须排在 a:latin 之前，否则 PowerPoint 忽略填充
    latin = rPr.find(qn("a:latin"))
    if latin is not None:
        latin.addprevious(grad)
    else:
        rPr.append(grad)


# ---------- 基础绘制 ----------
def alpha(shape, pct):
    srgb = shape.fill.fore_color._xFill.find(qn("a:srgbClr"))
    if srgb is not None:
        srgb.append(srgb.makeelement(qn("a:alpha"), {"val": str(int(pct * 1000))}))


def rect(slide, x, y, w, h, color, pct=None, shape=MSO_SHAPE.RECTANGLE):
    sp = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    sp.fill.solid()
    sp.fill.fore_color.rgb = color
    sp.line.fill.background()
    sp.shadow.inherit = False
    if pct is not None:
        alpha(sp, pct)
    return sp


def text(slide, s, x, y, w, h, size, color, bold=False, font=None, align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, spacing=1.2, gold=False):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    for attr in ("margin_left", "margin_right", "margin_top", "margin_bottom"):
        setattr(tf, attr, 0)
    p = tf.paragraphs[0]
    p.alignment = align
    p.line_spacing = spacing
    r = p.add_run()
    r.text = s
    r.font.size = Pt(size)
    r.font.bold = bold
    r.font.color.rgb = color
    if font:
        r.font.name = font
    if gold:
        gold_fill(r)
    return box


def bg(slide, st, page):
    dark = page.get("dark", page.get("type") in ("cover", "section", "quote"))
    img = page.get("bg")
    if img and Path(img).exists():
        slide.shapes.add_picture(img, 0, 0, width=Inches(W), height=Inches(H))
        rect(slide, 0, 0, W, H, st["bg_dark"] if dark else st["bg"], pct=55 if dark else 88)
    else:
        rect(slide, 0, 0, W, H, st["bg_dark"] if dark else st["bg"])
    return dark


def header(slide, st, page, dark):
    ink = st["on_dark"] if dark else st["ink"]
    text(slide, page.get("kicker", ""), M, 0.50, CW, 0.3, st["foot"] + 1.5,
         st["primary"], bold=True, font=st["body_font"])
    text(slide, page.get("title", ""), M, TITLE_Y, CW, 0.8, st["title"],
         ink, bold=True, font=st["title_font"], spacing=1.1, gold=True)
    if page.get("subtitle"):
        text(slide, page["subtitle"], M, SUB_Y, CW, 0.4, st["sub"],
             st["muted"], font=st["body_font"])
    if st["decor"] == "line":
        rect(slide, M, RULE_Y, 1.1, 0.03, st["primary"])


def footer(slide, st, page, pg, total, dark):
    color = st["muted"]
    text(slide, page.get("footer", ""), M, FOOT_Y, 6.0, 0.25, st["foot"], color,
         font=st["body_font"])
    text(slide, "%02d / %02d" % (pg, total), W - M - 1.0, FOOT_Y, 1.0, 0.25, st["foot"],
         color, align=PP_ALIGN.RIGHT, font=st["body_font"])


def quote(slide, st, s):
    rect(slide, M, QUOTE_Y, CW, 0.66, st["card"], pct=70)
    rect(slide, M, QUOTE_Y, 0.06, 0.66, st["primary"])
    text(slide, s, M + 0.26, QUOTE_Y + 0.03, CW - 0.55, 0.6, st["body"],
         st["ink"], font=st["body_font"], anchor=MSO_ANCHOR.MIDDLE)


def card(slide, st, x, y, w, h, num, head, body):
    rect(slide, x, y, w, h, st["card"], pct=62)
    rect(slide, x, y, 0.055, h, st["primary"])
    if num:
        text(slide, num, x + 0.24, y + 0.18, 0.8, 0.4, 20, st["primary"], bold=True,
             font=st["title_font"])
    ty = y + 0.62 if num else y + 0.24
    text(slide, head, x + 0.24, ty, w - 0.48, 0.35, st["card_head"], st["primary"],
         bold=True, font=st["title_font"])
    if body:
        text(slide, body, x + 0.24, ty + 0.40, w - 0.48, h - (ty - y) - 0.55,
             st["body"], st["ink"], font=st["body_font"], spacing=1.35)


def grid(n):
    """卡片列数：2→2，3→3，4→2x2，5-6→3x2。"""
    if n <= 3:
        return n
    if n == 4:
        return 2
    return 3


def cards_block(slide, st, items, top, bottom, gap=0.2):
    n = max(len(items), 1)
    cols = grid(n)
    rows = (n + cols - 1) // cols
    cw = (CW - gap * (cols - 1)) / cols
    avail_h = bottom - top - gap * (rows - 1)
    # 卡片高度按文字量定，不强行填满，整块垂直居中
    maxlen = max((len(it.get("p", "")) for it in items), default=0)
    if rows == 1:
        ch = min(avail_h, 3.30 if n <= 3 else 2.75)
    else:
        per_row = maxlen
        ch = min(avail_h / rows, max(2.0, 0.95 + per_row / 30.0))
    block_h = ch * rows + gap * (rows - 1)
    y0 = top + max(0.0, (bottom - top - block_h) * 0.42)
    for i, it in enumerate(items):
        r, c = divmod(i, cols)
        card(slide, st, M + c * (cw + gap), y0 + r * (ch + gap), cw, ch,
             "%02d" % (i + 1), it.get("h", ""), it.get("p", ""))


# ---------- 页型 ----------
def p_cover(slide, st, page, pg, total):
    dark = bg(slide, st, page)
    text(slide, page.get("kicker", ""), M, 2.05, CW, 0.35, st["foot"] + 3, st["primary"],
         bold=True, font=st["body_font"])
    text(slide, page.get("title", ""), M, 2.55, CW, 1.5, st["title"] + 18,
         st["on_dark"], bold=True, font=st["title_font"], spacing=1.15, gold=True)
    if page.get("subtitle"):
        text(slide, page["subtitle"], M, 4.25, CW, 0.45, st["sub"] + 3, st["muted"],
             font=st["body_font"])
    rect(slide, M, 4.95, 1.4, 0.035, st["primary"])
    if page.get("meta"):
        text(slide, page["meta"], M, 6.55, CW, 0.3, st["foot"], st["muted"], font=st["body_font"])


def p_agenda(slide, st, page, pg, total):
    dark = bg(slide, st, page)
    header(slide, st, page, dark)
    items = page.get("items", [])
    n = max(len(items), 1)
    top, bottom = BODY_TOP, BODY_BOTTOM
    row = (bottom - top) / n
    for i, it in enumerate(items):
        s = (it if isinstance(it, str) else it.get("t", ""))
        s = re.sub(r"^[一二三四五六七八九十]+、\s*", "", s)
        y = top + i * row
        text(slide, "%02d" % (i + 1), M, y + 0.05, 0.9, 0.8, 40, st["primary"],
             bold=True, font=st["title_font"])
        text(slide, s, M + 1.0, y + 0.16, CW - 1.1, row - 0.3, st["sub"] + 5,
             st["ink"] if not dark else st["on_dark"], font=st["body_font"])
        rect(slide, M + 1.0, y + row - 0.06, CW - 1.1, 0.012, st["muted"], pct=45)
    footer(slide, st, page, pg, total, dark)


def p_content(slide, st, page, pg, total):
    dark = bg(slide, st, page)
    header(slide, st, page, dark)
    bottom = BODY_BOTTOM_Q if page.get("quote") else BODY_BOTTOM
    cards_block(slide, st, page.get("items", []), BODY_TOP, bottom)
    if page.get("quote"):
        quote(slide, st, page["quote"])
    footer(slide, st, page, pg, total, dark)


def p_compare(slide, st, page, pg, total):
    dark = bg(slide, st, page)
    header(slide, st, page, dark)
    bottom = BODY_BOTTOM_Q if page.get("quote") else BODY_BOTTOM
    gap = 0.24
    cw = (CW - gap) / 2
    for i, side in enumerate((page.get("left", {}), page.get("right", {}))):
        x = M + i * (cw + gap)
        h = bottom - BODY_TOP
        rect(slide, x, BODY_TOP, cw, h, st["card"], pct=62)
        rect(slide, x, BODY_TOP, cw, 0.03, st["primary"])
        text(slide, side.get("h", ""), x + 0.26, BODY_TOP + 0.22, cw - 0.5, 0.35,
             st["card_head"], st["primary"], bold=True, font=st["title_font"])
        y = BODY_TOP + 0.72
        for line in side.get("items", []):
            text(slide, "· " + line, x + 0.26, y, cw - 0.5, 0.34, st["body"], st["ink"],
                 font=st["body_font"], spacing=1.3)
            y += 0.42
    if page.get("quote"):
        quote(slide, st, page["quote"])
    footer(slide, st, page, pg, total, dark)


def p_process(slide, st, page, pg, total):
    dark = bg(slide, st, page)
    header(slide, st, page, dark)
    steps = page.get("steps", [])
    n = max(len(steps), 1)
    bottom = BODY_BOTTOM_Q if page.get("quote") else BODY_BOTTOM
    aw = 0.26 if n > 1 else 0
    cw = (CW - aw * (n - 1)) / n
    h = bottom - BODY_TOP
    for i, s in enumerate(steps):
        x = M + i * (cw + aw)
        rect(slide, x, BODY_TOP, cw, h, st["card"], pct=62)
        rect(slide, x, BODY_TOP, cw, 0.03, st["primary"])
        text(slide, s.get("h", ""), x + 0.24, BODY_TOP + 0.24, cw - 0.48, 0.35,
             st["card_head"], st["primary"], bold=True, font=st["title_font"])
        text(slide, s.get("p", ""), x + 0.24, BODY_TOP + 0.78, cw - 0.48, h - 1.0,
             st["body"], st["ink"], font=st["body_font"], spacing=1.35)
        if i < n - 1:
            ar = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Inches(x + cw + 0.02),
                                        Inches(BODY_TOP + h / 2 - 0.1), Inches(aw - 0.04), Inches(0.2))
            ar.fill.solid(); ar.fill.fore_color.rgb = st["primary"]; ar.line.fill.background()
    if page.get("quote"):
        quote(slide, st, page["quote"])
    footer(slide, st, page, pg, total, dark)


def p_quote(slide, st, page, pg, total):
    dark = bg(slide, st, page)
    text(slide, page.get("title", ""), M, 2.4, CW, 2.0, st["title"] - 2, st["on_dark"],
         bold=True, font=st["title_font"], spacing=1.4)
    if page.get("source"):
        text(slide, page["source"], M, 5.4, CW, 0.35, st["foot"] + 1, st["muted"],
             font=st["body_font"])
    footer(slide, st, page, pg, total, dark)


def p_end(slide, st, page, pg, total):
    dark = bg(slide, st, page)
    header(slide, st, page, dark)
    bottom = BODY_BOTTOM_Q if page.get("quote") else BODY_BOTTOM - 0.35
    cards_block(slide, st, page.get("items", []), BODY_TOP, bottom)
    if page.get("quote"):
        quote(slide, st, page["quote"])
    if page.get("footnote"):
        text(slide, page["footnote"], M, H - 0.62, CW, 0.26, st["foot"], st["muted"],
             font=st["body_font"], align=PP_ALIGN.CENTER)
    footer(slide, st, page, pg, total, dark)


HANDLERS = {"cover": p_cover, "agenda": p_agenda, "section": p_quote,
            "content": p_content, "compare": p_compare, "process": p_process,
            "quote": p_quote, "end": p_end}


def build(spec_path, out_path):
    spec = json.loads(Path(spec_path).read_text(encoding="utf-8"))
    st = resolve(spec)
    pages = spec.get("pages", [])
    prs = Presentation()
    prs.slide_width = Inches(W)
    prs.slide_height = Inches(H)
    blank = prs.slide_layouts[6]
    for i, page in enumerate(pages, 1):
        HANDLERS.get(page.get("type", "content"), p_content)(
            prs.slides.add_slide(blank), st, page, i, len(pages))
    prs.save(out_path)
    print("saved:", out_path, "pages:", len(pages), "style:", spec.get("style"))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("usage: build_mixed.py deck.json out.pptx")
        sys.exit(2)
    build(sys.argv[1], sys.argv[2])
