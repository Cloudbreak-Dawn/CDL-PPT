#!/usr/bin/env node
/**
 * lint_deck.mjs — slidehtml 出稿的静态闸门（零依赖）
 *
 * 用法：
 *   node lint_deck.mjs <deck.html>              严格模式（新稿默认）
 *   node lint_deck.mjs <deck.html> --legacy     宽松模式（老稿体检，版式/节奏降为警告）
 *   node lint_deck.mjs <deck.html> --json       机读输出
 *
 * 为什么要有这个文件：
 *   以前「有没有溢出、字号够不够、是不是又写了裸 hex」全靠肉眼和记忆。
 *   能落到脚本的规则就不该靠「我看过了」。
 *
 * 设计取舍（借 guizang 的思路，不借它的代码）：
 *   - 版式用**白名单**，不在名单里就是错 —— 防止每次排版重新发明结构；
 *   - 规则只覆盖**可静态判定**的部分；溢出/间距要靠 measure_deck.mjs 实测。
 */

import { readFileSync } from 'node:fs';

// ── 8 个版式：覆盖我 90% 场景，够用就好，不许再扩 ──────────────────
const LAYOUTS = {
  C1: '封面',
  C2: '章节分隔',
  C3: '观点大字',
  C4: '三卡要点',
  C5: '双栏对比',
  C6: '横向时间线',
  C7: '数据面板',
  C8: '收束',
};
const THEMES = ['light', 'dark', 'accent'];
const RATIOS = ['r-21x9', 'r-16x9', 'r-16x10', 'r-4x3', 'r-3x2', 'r-1x1'];
const MIN_FONT = 14;   // 小于 14px 直接算错（投屏看不清）
const WARN_FONT = 16;  // 14–15px 只警告
const CLEAN_EMOJI = /[\u{1F300}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2600}-\u{27BF}\u{FE0F}]/u;

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const legacy = args.includes('--legacy');
const asJson = args.includes('--json');

if (!file) {
  console.error('用法: node lint_deck.mjs <deck.html> [--legacy] [--json]');
  process.exit(2);
}

const raw = readFileSync(file, 'utf8');
const errors = [];
const warnings = [];

/** 去掉 HTML 注释，避免注释里的示例代码被误判 */
const html = raw.replace(/<!--[\s\S]*?-->/g, '');

/** 切出 <style> 块：块内允许写 hex（变量定义就在这），只对 inline style 查裸色 */
const styleBlocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
const bodyHtml = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

/** 按 slide 起点切片，保持每页独立上下文
 *  注意：必须按 class 的**完整 token** 判断，不能用 \bslide\b ——
 *  否则 slide-counter / slide-title / nav-dots 这些会被误判成页面（踩过）。 */
const openTags = [...bodyHtml.matchAll(/<(section|div)\b[^>]*>/g)].filter((m) => {
  const cls = m[0].match(/\bclass="([^"]*)"/)?.[1] ?? '';
  return cls.split(/\s+/).filter(Boolean).includes('slide');
});
const slides = openTags.map((m, i) => {
  const start = m.index;
  const end = i + 1 < openTags.length ? openTags[i + 1].index : bodyHtml.length;
  return { idx: i + 1, tag: m[0], html: bodyHtml.slice(start, end) };
});

if (slides.length < 2) {
  errors.push('没找到 2 页以上的 .slide（框架是不是被改坏了？）');
}

const push = (level, msg) => (level === 'e' ? errors : warnings).push(msg);
const check = (ok, level, msg) => { if (!ok) push(level, msg); };

// ── 1. 框架骨架：slidehtml 的 9 件套里，这 4 项缺一不可 ─────────────
[
  ['nav-arrow', '左右箭头'],
  ['nav-dot', '底部圆点'],
  ['slide-counter', '右上计数器'],
  ['fade-up', '入场动画类'],
].forEach(([cls, label]) => {
  check(new RegExp(cls).test(bodyHtml) || styleBlocks.some((s) => s.includes(cls)), 'e', `框架缺 ${cls}（${label}）`);
});

// ── 2. 逐页检查 ────────────────────────────────────────────────
let prevTheme = null;
let streak = 0;

slides.forEach((s) => {
  const p = `第 ${s.idx} 页`;
  const layout = s.tag.match(/\bdata-layout="([^"]+)"/)?.[1];
  const theme = s.tag.match(/\bdata-theme="([^"]+)"/)?.[1];

  if (!layout) push(legacy ? 'w' : 'e', `${p}: 缺 data-layout（必须是 ${Object.keys(LAYOUTS).join('/')} 之一）`);
  else if (!LAYOUTS[layout]) push('e', `${p}: data-layout="${layout}" 不在白名单（可用 ${Object.keys(LAYOUTS).join('/')}）`);

  if (!theme) push(legacy ? 'w' : 'e', `${p}: 缺 data-theme（light / dark / accent）`);
  else if (!THEMES.includes(theme)) push('e', `${p}: data-theme="${theme}" 非法`);

  // 节奏：连续 3 页同主题 = 视觉疲劳
  if (theme) {
    streak = theme === prevTheme ? streak + 1 : 1;
    prevTheme = theme;
    if (streak >= 3) push(legacy ? 'w' : 'e', `${p}: 连续 ${streak} 页都是 ${theme}，中间插一页对比主题`);
  }

  // emoji 当图标：正式稿一律不许
  const m = s.html.match(CLEAN_EMOJI);
  if (m) push('e', `${p}: 出现 emoji「${m[0]}」，改用文字符号或 SVG`);

  // 裸 hex：只查 inline style（<style> 里定义变量是正常的）
  for (const attr of s.html.matchAll(/style="([^"]*)"/g)) {
    const hex = attr[1].match(/#[0-9a-fA-F]{3,8}\b/);
    if (hex) {
      push('e', `${p}: inline style 写了裸色值 ${hex[0]}，必须走 var(--xxx)`);
      break;
    }
  }

  // 图片：必须绑槽位 + 标准比例
  for (const img of s.html.matchAll(/<img\b[^>]*>/g)) {
    const t = img[0];
    if (!/data-image-slot="/.test(t)) push('e', `${p}: <img> 缺 data-image-slot（例如 s4-card-16x9）`);
    const cls = t.match(/class="([^"]*)"/)?.[1] ?? '';
    const sized = /width="\d+"/.test(t) || RATIOS.some((r) => cls.includes(r));
    if (!sized) push('w', `${p}: <img> 没定比例（加 ${RATIOS[0]} 这类类名或 width/height）`);
  }

  // 字号下限：解析 inline font-size:Npx
  for (const fs of s.html.matchAll(/font-size\s*:\s*([\d.]+)px/g)) {
    const n = parseFloat(fs[1]);
    if (n < MIN_FONT) push('e', `${p}: 字号 ${n}px 低于下限 ${MIN_FONT}px，先删文案不要缩字`);
    else if (n < WARN_FONT) push('w', `${p}: 字号 ${n}px 偏小，正文建议 ≥${WARN_FONT}px`);
  }

  // 字重与字号成反比：小字配细体 = 投屏糊成一团（借 guizang 的阶梯，阈值用我的）
  for (const attr of s.html.matchAll(/style="([^"]*)"/g)) {
    const st = attr[1];
    const size = parseFloat(st.match(/font-size\s*:\s*([\d.]+)px/)?.[1] || '0');
    const weight = parseInt(st.match(/font-weight\s*:\s*(\d{3})/)?.[1] || '0', 10);
    if (size && size < 20 && weight && weight <= 300) {
      push('e', `${p}: ${size}px 文字配了 font-weight ${weight}，小字必须 ≥400，否则看不清`);
    }
  }

  // SVG 只负责几何：里面写 <text> 会在缩放/导出时错位
  if (/<svg\b[\s\S]*?<text\b/i.test(s.html)) {
    push('e', `${p}: SVG 里有 <text>，文字标签必须用 HTML 元素`);
  }

  // 页面得有标题，否则听众不知道这页在讲什么
  if (!/<h[1-3]\b|class="[^"]*(slide-title|quote)/.test(s.html)) {
    push('w', `${p}: 没找到标题（h1–h3），确认这是刻意设计的纯图页`);
  }

  // 空页
  const text = s.html.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  if (text.length < 12) push('w', `${p}: 文字量 <12 字，可能是空页或只剩图片`);
});

// ── 3. 输出 ───────────────────────────────────────────────────
if (asJson) {
  console.log(JSON.stringify({ file, slides: slides.length, errors, warnings }, null, 2));
} else {
  if (warnings.length) {
    console.log(`警告 ${warnings.length} 条：`);
    warnings.forEach((w) => console.log(`  - ${w}`));
  }
  if (errors.length) {
    console.log(`错误 ${errors.length} 条：`);
    errors.forEach((e) => console.log(`  × ${e}`));
  }
  console.log(errors.length ? `✗ 未通过（${slides.length} 页）` : `✓ 通过（${slides.length} 页）`);
}
process.exit(errors.length ? 1 : 0);
