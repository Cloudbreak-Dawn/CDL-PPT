#!/usr/bin/env node
/**
 * measure_deck.mjs — slidehtml 出稿的「实测闸门」
 *
 * 静态 lint 判不了「这页溢出 20px」「底部空了一大片」。本机没有 playwright npm 包
 * （只有 playwright MCP），所以拆两步：
 *
 *   ① node measure_deck.mjs --emit            → 打印浏览器内该怎么调（一行）
 *   ② playwright MCP 打开 deck → evaluate 那一行 → 把返回 JSON 存成 measure.json
 *   ③ node measure_deck.mjs --analyze measure.json → 出结论 + 按溢出量给修法
 *
 * 装了 playwright 也可以一步到位：node measure_deck.mjs --run <deck.html>
 *
 * 测量逻辑在同目录 measure_page.js（唯一源，浏览器里直接 import 它）。
 *
 * 指标（对齐 guizang 的 M1/M2，阈值用我的口径）：
 *   top/bottom      有效内容相对页面上下边界（px）
 *   bottomGap       内容底部到页面底边的空白
 *   activeRatio     内容高度占页面高度
 *   navSafe         导航安全线 0.93H，超过会被圆点压住
 *   titleGaps       h1–h3 到下个内容的间距（大标题 ≥32，局部 ≥14）
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

// 用 fileURLToPath，不要手抠 import.meta.url.pathname —— 中文路径会被百分号编码，读不到文件（踩过）
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE_JS = path.join(HERE, 'measure_page.js');

const args = process.argv.slice(2);
const mode = args.includes('--emit') ? 'emit'
  : args.includes('--analyze') ? 'analyze'
  : args.includes('--run') ? 'run'
  : null;
const target = args.find((a) => !a.startsWith('--'));

// ── 溢出修正阶梯：改多少要看溢出多少，别一上来就删内容 ─────────────
function ladder(px) {
  const n = Math.round(px);
  if (n <= 40) return `${n}px：只微调，上移内容组或收紧一个 gap/padding，别删内容`;
  if (n <= 90) return `${n}px：局部压间距或降一个模块高度，仍优先保留内容`;
  if (n <= 160) return `${n}px：先轻微压标题或压缩一段正文，再考虑拆页`;
  return `${n}px+：换版式、合并模块或明确删内容`;
}

// ── 测量值 → 结论 + 怎么改 ───────────────────────────────────────
// 封面 C1 / 章节 C2 / 收束 C8 本来就是「大面积留白」，不报空白警告
const AIRY = new Set(['C1', 'C2', 'C8']);

function analyze(rows) {
  const out = [];
  const gapGroups = new Map(); // 同一类间距问题合并成一条，避免 11 页刷 11 行同样的字
  rows.forEach((r, i) => {
    const p = `第 ${r.page || i + 1} 页${r.layout ? `（${r.layout}）` : ''}`;
    if (!r.visible || r.height === 0) {
      out.push(['E', `${p} 量不到尺寸：这页可能被 CSS 藏死了（display:none / 高度 0）`]);
      return;
    }
    if (r.scrollOverflow > 4) out.push(['E', `${p} 原文档溢出 ${r.scrollOverflow}px → ${ladder(r.scrollOverflow)}`]);
    if (r.bottomOverflow > 4) out.push(['E', `${p} 内容超出底边 ${r.bottomOverflow}px（最低是 ${r.bottomNode}）→ ${ladder(r.bottomOverflow)}`]);
    if (r.topOverflow > 4) out.push(['E', `${p} 内容顶出上边 ${r.topOverflow}px（最高是 ${r.topNode}），整组下移 ${r.topOverflow + 16}px`]);
    const bodyBottom = r.bottomNoFooter ?? r.bottom;
    if (bodyBottom > r.navSafe) {
      out.push(['W', `${p} 正文最低到 ${bodyBottom}px，导航安全线 ${r.navSafe}px，会被圆点压住`]);
    }
    if (!AIRY.has(r.layout) && r.bottomGap > 170 && r.activeRatio < 0.74) {
      out.push(['W', `${p} 底部空 ${r.bottomGap}px，内容只占 ${Math.round(r.activeRatio * 100)}%，像修溢出修过头了`]);
    }
    for (const g of r.titleGaps) {
      const key = `${g.gap}/${g.minGap}`;
      if (!gapGroups.has(key)) gapGroups.set(key, { pages: [], sample: g });
      gapGroups.get(key).pages.push(r.page || i + 1);
    }
  });
  for (const { pages, sample } of gapGroups.values()) {
    const where = pages.length > 2 ? `第 ${pages[0]}–${pages[pages.length - 1]} 页（共 ${pages.length} 处）` : `第 ${pages.join('、')} 页`;
    out.push(['W', `${where} 标题到下个内容只 ${sample.gap}px（应 ≥${sample.minGap}px），如「${sample.title}」`]);
  }
  return out;
}

function report(rows) {
  const findings = analyze(rows);
  const E = findings.filter(([l]) => l === 'E');
  const W = findings.filter(([l]) => l === 'W');
  if (W.length) { console.log(`警告 ${W.length} 条：`); W.forEach(([, m]) => console.log(`  - ${m}`)); }
  if (E.length) { console.log(`错误 ${E.length} 条：`); E.forEach(([, m]) => console.log(`  × ${m}`)); }
  const worst = rows.reduce((a, r) => Math.max(a, r.topOverflow || 0, r.bottomOverflow || 0, r.scrollOverflow || 0), 0);
  console.log(E.length
    ? `✗ 未通过（${rows.length} 页，最严重溢出 ${worst}px）`
    : `✓ 通过（${rows.length} 页，最大溢出 ${worst}px）`);
  return E.length;
}

// ── 入口 ────────────────────────────────────────────────────────
if (mode === 'emit') {
  const src = readFileSync(PAGE_JS, 'utf8').replace(/export\s+default\s+/, '');
  if (args.includes('--check')) {
    // 自检：内联出去的那段必须能被浏览器当表达式解析
    try {
      new Function(`return (${src})()`);
      console.log('✓ measure_page.js 可内联执行');
      process.exit(0);
    } catch (e) {
      console.error(`× 内联语法错误：${e.message}`);
      process.exit(1);
    }
  }
  if (args.includes('--module')) {
    // 模块方式：deck 和脚本由同一个静态服务托管时用这个，一行就够
    const rel = path.relative(process.cwd(), PAGE_JS).replace(/\\/g, '/');
    if (/^[A-Za-z]:/.test(rel)) {
      console.error('measure_page.js 不在当前目录下，浏览器没法 import。二选一：');
      console.error('  ① 去掉 --module，用默认的内联模式；');
      console.error(`  ② 把 ${PAGE_JS} 复制到 deck 同级目录，再从那个目录跑本命令。`);
      process.exit(2);
    }
    console.log(`async () => (await import('./${rel.replace(/^\.\//, '')}')).default()`);
  } else {
    // 默认：直接打印完整函数（不受静态服务根目录限制，粘进 browser_evaluate 即可）
    console.log('把下面整段作为 playwright MCP browser_evaluate 的 function 参数：\n');
    console.log(`(${src})()`);
  }
  process.exit(0);
}

if (mode === 'analyze') {
  if (!target) { console.error('用法: node measure_deck.mjs --analyze <measure.json>'); process.exit(2); }
  const data = JSON.parse(readFileSync(target, 'utf8'));
  const rows = Array.isArray(data) ? data : data.pages || data.result;
  process.exit(report(rows) ? 1 : 0);
}

if (mode === 'run') {
  if (!target) { console.error('用法: node measure_deck.mjs --run <deck.html>'); process.exit(2); }
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('本机没有 playwright 包，用 emit + MCP 两步法（见 --emit）');
    process.exit(2);
  }
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.goto(pathToFileURL(path.resolve(target)).href, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const mod = await import(pathToFileURL(PAGE_JS).href);
    const rows = await page.evaluate(`(${mod.default.toString()})()`);
    process.exit(report(rows) ? 1 : 0);
  } finally {
    await browser.close();
  }
}

console.error(`用法:
  node measure_deck.mjs --emit                   打印浏览器内调用方式
  node measure_deck.mjs --analyze <measure.json> 分析测量结果
  node measure_deck.mjs --run <deck.html>        直接跑（需 playwright 包）`);
process.exit(2);
