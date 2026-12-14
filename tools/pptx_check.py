#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
pptx_check.py — pptx 交付物的静态闸门（python-pptx，不渲染、不调视觉模型）

为什么要有这个：
    pptx 这条路径以前只有「导出 PNG 逐页看」，等于没有可复现的验收。
    PITFALLS 里的字号、标题长度、页码、图片页冒充可编辑，全都能用对象模型直接判。

用法：
    python pptx_check.py <deck.pptx>
    python pptx_check.py <deck.pptx> --json
    python pptx_check.py <deck.pptx> --strict     # 警告也算失败（重要场合用）

判定（全部可复现，不依赖人眼）：
    E1 空页（无文字也无图）
    E2 形状越出页面边界（left+width > 页宽 或 top+height > 页高，容差 0.05in）
    E3 正文字号 < 9pt（连页脚都不该这么小）
    E4 最大字号文本块 > 24 字（标题换行难看，PITFALLS #2）
    W1 出现 9–12.4pt 且长度 > 20 字的文本 → 疑似正文偏小（PITFALLS #1）
    W2 整页被一张图覆盖 ≥90% 面积 → 图片页，文字不可编辑
    W3 页面里没有文本框（只有图/形状）

输出末尾给「页数 / 原生文本框数 / 图片页数」，交付时直接引用这三个数。
"""

import json
import sys
from pathlib import Path

from pptx import Presentation
from pptx.util import Emu

# Windows 控制台默认 GBK，打印 ✓/× 会直接崩；统一转 UTF-8，失败就算了
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

TOL_IN = 0.05          # 边界容差（英寸）
MIN_BODY_PT = 9.0      # 绝对下限
BODY_PT = 12.5         # 正文期望下限
TITLE_MAX_CHARS = 24   # 最大字号文本块的字符上限
PIC_PAGE_RATIO = 0.90  # 单图覆盖面积占比 → 判为图片页（且该页无文字框）

EMU_PER_IN = 914400


def run(args):
    path = Path(args[0])
    as_json = "--json" in args
    strict = "--strict" in args
    if not path.exists():
        print(f"找不到文件：{path}")
        return 2

    prs = Presentation(str(path))
    sw, sh = prs.slide_width, prs.slide_height
    tol = int(TOL_IN * EMU_PER_IN)

    rows = []
    errors, warnings = [], []
    total_boxes = 0
    pic_pages = 0

    for idx, slide in enumerate(prs.slides, 1):
        boxes = 0
        texts = []          # (text, size_pt)
        has_pic = False
        full_cover_pics = 0
        page_area = sw * sh

        for shape in slide.shapes:
            # 越界：位置/尺寸是否落在页面内
            try:
                if shape.left is not None and shape.width is not None:
                    if shape.left + shape.width > sw + tol or shape.top + shape.height > sh + tol:
                        errors.append(f"第 {idx} 页：形状越出页面（{shape.shape_type}）")
                    if shape.left < -tol or shape.top < -tol:
                        errors.append(f"第 {idx} 页：形状超出左上边界（{shape.shape_type}）")
            except TypeError:
                pass

            if shape.shape_type == 13 and shape.width and shape.height:  # PICTURE
                has_pic = True
                # 只记录「满页大图」，是否算图片页要等看完文字框再判：
                # 「无字底图 + 原生文字」是正常做法，有底图不等于不可编辑。
                if shape.width * shape.height >= page_area * PIC_PAGE_RATIO:
                    full_cover_pics += 1

            if not shape.has_text_frame:
                continue
            text = shape.text_frame.text.strip()
            if not text:
                continue
            boxes += 1
            total_boxes += 1
            for para in shape.text_frame.paragraphs:
                for run_ in para.runs:
                    if run_.text.strip():
                        size = run_.font.size.pt if run_.font.size else None
                        texts.append((run_.text.strip(), size))
            # 段落级字号兜底（run 未显式设字号时取段落）
            if not any(r_.font.size for p in shape.text_frame.paragraphs for r_ in p.runs):
                for para in shape.text_frame.paragraphs:
                    if para.font.size and para.text.strip():
                        texts.append((para.text.strip(), para.font.size.pt))

        if not texts and not has_pic:
            errors.append(f"第 {idx} 页：空页（无文字、无图）")
        if texts and boxes == 0:
            warnings.append(f"第 {idx} 页：没有文本框，文字可能全是图片或图形")

        # 满页大图 + 一个文字框都没有 = 图片页（交成这种就不叫可编辑）
        if full_cover_pics and boxes == 0:
            pic_pages += 1
            warnings.append(f"第 {idx} 页：整页是一张图且无文本框，文字不可编辑")

        # 字号判定
        for text, size in texts:
            if size is None:
                continue
            if size < MIN_BODY_PT:
                errors.append(f"第 {idx} 页：'{text[:12]}' 字号 {size}pt < {MIN_BODY_PT}pt")
            elif size < BODY_PT and len(text) > 20:
                warnings.append(f"第 {idx} 页：'{text[:12]}' {size}pt 且 {len(text)} 字，疑似正文偏小")

        # 标题长度：取本页最大字号那段
        sized = [(t, s) for t, s in texts if s]
        if sized:
            biggest = max(sized, key=lambda x: x[1])
            if len(biggest[0]) > TITLE_MAX_CHARS:
                errors.append(
                    f"第 {idx} 页：最大字号文本 {len(biggest[0])} 字（上限 {TITLE_MAX_CHARS}）：{biggest[0][:20]}…"
                )

        rows.append({"page": idx, "text_boxes": boxes, "has_picture": has_pic})

    summary = {
        "file": str(path),
        "slides": len(prs.slides),
        "text_boxes": total_boxes,
        "image_pages": pic_pages,
        "errors": errors,
        "warnings": warnings,
    }

    if as_json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        if warnings:
            print(f"警告 {len(warnings)} 条：")
            for w in warnings:
                print(f"  - {w}")
        if errors:
            print(f"错误 {len(errors)} 条：")
            for e in errors:
                print(f"  × {e}")
        print(f"页数 {summary['slides']}｜原生文本框 {total_boxes}｜图片页 {pic_pages}")
        ok = not errors and (not strict or not warnings)
        print("✓ 通过" if ok else "✗ 未通过")
        if not ok:
            return 1

    failed = bool(errors) or (strict and bool(warnings))
    return 1 if failed else 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(run(sys.argv[1:]))
