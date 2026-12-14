#!/usr/bin/env node
/**
 * palette_check.mjs — 配色的对比度闸门（零依赖）
 *
 * 为什么要有这个：凭手感调色最常见的两种翻车是
 *   ① 浅灰正文放到米白底上（看着还行，投屏一片糊）；
 *   ② 金色当正文色压在红底上（色相接近，人眼几乎看不见）。
 * 这两个都不能靠眼睛发现，只能算。
 *
 * 用法：
 *   # 单个配对
 *   node palette_check.mjs --fg "#7d7466" --bg "#fbf8f2" --size 16
 *
 *   # 扫一份调色板文件（.css / .md 都行，抓 `--name: #hex` 这种行）
 *   node palette_check.mjs --file palette.md --bg "#fbf8f2"
 *
 * 阈值（WCAG 2.x）：
 *   正文 body  ≥ 4.5
 *   大字 large ≥ 3.0（≥24px，或 ≥19px 且加粗）
 *   图形 ui    ≥ 3.0（线条、图标、色块边界）
 */

import { readFileSync } from 'node:fs';

const ROLE = { body: 4.5, large: 3.0, ui: 3.0 };

function parseHex(v) {
  const s = String(v).trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(s)) return null;
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
}

// WCAG 相对亮度（sRGB → 线性）
function luminance([r, g, b]) {
  const f = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function judge(ratio, role, size) {
  // 大字自动放宽：≥24px，或 ≥19px 且加粗（这里按 ≥24px 保守判定）
  const need = role === 'large' ? ROLE.large : size && size >= 24 ? ROLE.large : ROLE[role] ?? ROLE.body;
  return { need, pass: ratio >= need };
}

function fmt(n) { return n.toFixed(2); }

const args = process.argv.slice(2);
const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const file = get('--file');
const bgArg = get('--bg');
const fgArg = get('--fg');
const size = Number(get('--size')) || 0;
const role = get('--role') || 'body';

if (!file && !(fgArg && bgArg)) {
  console.error('用法：');
  console.error('  node palette_check.mjs --fg "#7d7466" --bg "#fbf8f2" [--size 16] [--role body|large|ui]');
  console.error('  node palette_check.mjs --file palette.md --bg "#fbf8f2"');
  process.exit(2);
}

// ── 单配对模式 ───────────────────────────────────────────────
if (!file) {
  const fg = parseHex(fgArg), bg = parseHex(bgArg);
  if (!fg || !bg) { console.error('色值要写成 #fff 或 #ffffff'); process.exit(2); }
  const ratio = contrast(fg, bg);
  const { need, pass } = judge(ratio, role, size);
  console.log(`${fgArg} on ${bgArg}：${fmt(ratio)}:1（${role} 需 ≥${need}）${pass ? ' ✓' : ' ×'}`);
  process.exit(pass ? 0 : 1);
}

// ── 按变量名判角色：表面色不参与文字对比度判定 ───────────────
// 依据：--card-bg / --accent-light 是「面」，不是「字」；拿它们比 4.5 只会刷假失败。
const SURFACE = /^--(bg|background|paper|card-bg|card|surface|accent-light|accent-soft|line|border|rule|shadow|muted)$/;
const UI_ONLY = /^--(accent|accent-ink)$/;

function roleOf(name) {
  if (SURFACE.test(name)) return 'surface';
  if (UI_ONLY.test(name)) return 'accent';
  return 'text';
}

// 给不达标的文字色找一个「变深后能过」的近似值（只调明度，不动色相）
function suggest(fg, bg, need) {
  const [r, g, b] = fg;
  for (let f = 0.95; f >= 0.4; f -= 0.01) {
    const cand = [Math.round(r * f), Math.round(g * f), Math.round(b * f)];
    if (contrast(cand, bg) >= need) {
      const hex = '#' + cand.map((c) => c.toString(16).padStart(2, '0')).join('');
      return { hex, ratio: contrast(cand, bg) };
    }
  }
  return null;
}

// ── 扫文件模式 ───────────────────────────────────────────────
const text = readFileSync(file, 'utf8');
// 支持两种写法：CSS 的 `--bg:#fbf8f2;` 和 markdown 表格的 `| \`--bg\` | \`#fbf8f2\` |`
const found = [];
const seen = new Set();
for (const m of text.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\b/g)) {
  const rgb = parseHex(m[2]);
  if (rgb && !seen.has(m[1])) { seen.add(m[1]); found.push({ name: m[1], hex: m[2], rgb }); }
}
for (const m of text.matchAll(/\|\s*`?(--[a-z0-9-]+)`?\s*\|\s*`?(#[0-9a-fA-F]{3,6})`?\s*\|/g)) {
  const rgb = parseHex(m[2]);
  if (rgb && !seen.has(m[1])) { seen.add(m[1]); found.push({ name: m[1], hex: m[2], rgb }); }
}

if (!found.length) { console.error(`没在 ${file} 里找到 --变量: #hex`); process.exit(2); }

const bgItem = bgArg ? { name: 'bg(指定)', rgb: parseHex(bgArg), hex: bgArg } : null;
const bgFromFile = found.find((x) => /--(bg|paper|background)$/.test(x.name));
const bg = bgItem || bgFromFile;

if (!bg) { console.error('找不到底色：用 --bg "#fbf8f2" 指定'); process.exit(2); }

console.log(`底色：${bg.name} ${bg.hex}\n`);
console.log('变量                 色值        对比度   判定');
console.log('─'.repeat(58));
let fails = 0;
for (const v of found) {
  if (v.name === bg.name) continue;
  const role = roleOf(v.name);
  const ratio = contrast(v.rgb, bg.rgb);

  if (role === 'surface') {
    console.log(`${v.name.padEnd(20)} ${v.hex.padEnd(10)} ${fmt(ratio).padStart(6)}  – 表面色，不判文字`);
    continue;
  }
  if (role === 'accent') {
    // 强调色两用：当正文必须 4.5，当色块/线条 3.0
    const asText = judge(ratio, 'body', 0);
    if (asText.pass) {
      console.log(`${v.name.padEnd(20)} ${v.hex.padEnd(10)} ${fmt(ratio).padStart(6)}  ✓ 可当正文`);
    } else {
      const asUi = judge(ratio, 'ui', 0);
      console.log(`${v.name.padEnd(20)} ${v.hex.padEnd(10)} ${fmt(ratio).padStart(6)}  ${asUi.pass ? '△ 只能当图形（禁当正文）' : '× 连图形都不够'}`);
      if (!asUi.pass) fails++;
    }
    continue;
  }

  const { need, pass } = judge(ratio, 'body', 0);
  if (pass) {
    console.log(`${v.name.padEnd(20)} ${v.hex.padEnd(10)} ${fmt(ratio).padStart(6)}  ✓ 正文`);
  } else {
    fails++;
    const alt = suggest(v.rgb, bg.rgb, need);
    console.log(`${v.name.padEnd(20)} ${v.hex.padEnd(10)} ${fmt(ratio).padStart(6)}  × 需≥${need}${alt ? `  改用 ${alt.hex}（${fmt(alt.ratio)}）` : ''}`);
  }
}
console.log('─'.repeat(58));
console.log(fails ? `× ${fails} 项不达标` : '✓ 全部达标');
process.exit(fails ? 1 : 0);
