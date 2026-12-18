#!/usr/bin/env node
/**
 * ppt_doctor.mjs — PPT 工作流一键自检（可复现）
 *
 * 目的：把「这套流程还能用吗」从口头判断变成一条命令。
 *      交接时对方只需要跑它，全绿就说明工具链完整、阈值没被人手改坏。
 *
 * 用法：
 *   node ppt_doctor.mjs
 *   node ppt_doctor.mjs --json
 *   node ppt_doctor.mjs --deck "E:\path\to\deck.pptx"     # 额外校验一份真实成品
 *   node ppt_doctor.mjs --skills "D:\other\skills"        # 换技能目录（默认 <HOME>\.codex\skills）
 *
 * 判定项（每条都有期望值，不是「看起来没问题」）：
 *   D1 五个 PPT 技能都在（ppt / ppt-narrative / slidehtml / slidemuse / ppt-image-to-editable）
 *   D2 lint_deck 对阳性样例 → 通过（防止有人把规则改死）
 *   D3 lint_deck 对阴性样例 → 失败且错误数 ≥5（防止规则被改松）
 *   D4 palette_check 对 palette.md → 能算出正文 16.17:1、并报出 2 项不达标
 *   D5 measure_deck --emit --check → 内联函数可执行
 *   D6 measure_page.js 存在且能被 parse
 *   D7 pptx_check.py 可编译（python -m py_compile）
 *   D8 「要不要转换为可编辑」这道单选题三处齐备\n *   D9 指定 deck 时：pptx_check 跑通
 */

import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 必须用 fileURLToPath：中文路径用 pathname 会变成 %E5…，文件直接找不到（这个坑踩过两次）
// 本项目里 doctor 放在 tools/ 下，所以仓库根要往上退一级
const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.basename(SELF_DIR) === 'tools' ? path.dirname(SELF_DIR) : SELF_DIR;
const REPO_TOOLS = path.join(ROOT, 'tools');

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const deck = args.includes('--deck') ? args[args.indexOf('--deck') + 1] : null;
const SKILLS = args.includes('--skills')
  ? args[args.indexOf('--skills') + 1]
  : (process.env.PPT_SKILLS_DIR || path.join(os.homedir(), '.codex', 'skills'));

// 不写死个人路径：依次试 环境变量 → PATH 上的 python / py，能 import pptx 才算数
const PY = (() => {
  const cands = [process.env.PPT_PYTHON, 'python', 'python3', 'py'].filter(Boolean);
  for (const c of cands) {
    try {
      execFileSync(c, ['-c', 'import pptx'], { stdio: 'ignore' });
      return c;
    } catch { /* 试下一个 */ }
  }
  return null;
})();

const results = [];
function check(id, name, fn) {
  try {
    const detail = fn();
    results.push({ id, name, ok: true, detail: detail || '' });
  } catch (e) {
    results.push({ id, name, ok: false, detail: e.message.split('\n')[0] });
  }
}

function run(cmd, cmdArgs, opts = {}) {
  return execFileSync(cmd, cmdArgs, { encoding: 'utf8', stdio: 'pipe', ...opts });
}

const sh = (f) => path.join(SKILLS, f);

// 两种布局：仓库自带 tools/ 优先（公开分发、CI 用），其次才是本机技能目录
const REPO_MODE = existsSync(path.join(REPO_TOOLS, 'lint_deck.mjs'));
function pick(skillPath, repoFile) {
  const cands = REPO_MODE
    ? [path.join(REPO_TOOLS, repoFile), skillPath]
    : [skillPath, path.join(REPO_TOOLS, repoFile)];
  return cands.find((c) => existsSync(c)) || cands[0];
}
const lint = pick(sh('slidehtml\\scripts\\lint_deck.mjs'), 'lint_deck.mjs');
const palette = pick(sh('slidehtml\\scripts\\palette_check.mjs'), 'palette_check.mjs');
const measure = pick(sh('slidehtml\\scripts\\measure_deck.mjs'), 'measure_deck.mjs');
const pageJs = pick(sh('slidehtml\\scripts\\measure_page.js'), 'measure_page.js');
const pptxChk = pick(sh('ppt\\scripts\\pptx_check.py'), 'pptx_check.py');
const fixtureOk = path.join(ROOT, 'fixtures', 'lint_ok.html');
const fixtureBad = path.join(ROOT, 'fixtures', 'lint_bad.html');
const paletteDoc = [path.join(ROOT, 'palette.md'), path.join(ROOT, 'docs', 'palette.md')]
  .find((f) => existsSync(f)) || path.join(ROOT, 'docs', 'palette.md');

// D1 工具链就位（仓库布局或技能布局，二者其一）
check('D1', '工具链就位', () => {
  if (REPO_MODE) {
    const tools = ['lint_deck.mjs', 'measure_deck.mjs', 'measure_page.js', 'palette_check.mjs', 'pptx_check.py']
      .filter((f) => existsSync(path.join(REPO_TOOLS, f)));
    if (tools.length >= 5) return `仓库布局 tools/ ${tools.length}/5`;
  }
  const need = ['ppt', 'ppt-narrative', 'slidehtml', 'slidemuse', 'ppt-image-to-editable'];
  const skills = need.filter((n) => existsSync(sh(`${n}\\SKILL.md`)));
  if (skills.length === need.length) return '技能布局 5/5';
  throw new Error(`仓库 tools 不全（${REPO_MODE ? '有目录' : '无'}），技能也只有 ${skills.length}/5`);
});

// D2 阳性样例必须过
check('D2', 'lint 阳性样例通过', () => {
  run(process.execPath, [lint, fixtureOk]);
  return 'exit 0';
});

// D3 阴性样例必须被拦
check('D3', 'lint 阴性样例被拦（≥5 错）', () => {
  let out = '';
  try {
    out = run(process.execPath, [lint, fixtureBad]);
    throw new Error('居然通过了，规则被改松了');
  } catch (e) {
    out = (e.stdout || '') + (e.stderr || '');
  }
  const n = (out.match(/^\s+×/gm) || []).length;
  if (n < 5) throw new Error(`只拦到 ${n} 条，应 ≥5`);
  return `${n} 条`;
});

// D4 配色数字必须可复现
check('D4', 'palette 实测数字复现', () => {
  let out = '';
  try {
    out = run(process.execPath, [palette, '--file', paletteDoc, '--bg', '#fbf8f2']);
    throw new Error('全部达标了？红金套里金色本来就不过');
  } catch (e) {
    out = (e.stdout || '') + (e.stderr || '');
  }
  if (!out.includes('16.17')) throw new Error('正文对比度不是预期的 16.17，色值被人动过');
  // palette 的 × 在行中间（`--accent  #c3a063  2.32  × ...`），只排除末尾的汇总句
  const fails = out.split('\n').filter((l) => l.includes('×') && !l.includes('项不达标')).length;
  if (fails !== 2) throw new Error(`不达标项是 ${fails} 个，预期 2 个（金色 + 次要文字）`);
  return `正文 16.17｜不达标 2 项`;
});

// D5 测量函数可执行
check('D5', 'measure 内联函数可执行', () => {
  run(process.execPath, [measure, '--emit', '--check']);
  return 'ok';
});

// D6 页面函数存在
check('D6', 'measure_page.js 可解析', () => {
  const src = readFileSync(pageJs, 'utf8');
  if (!src.includes('export default')) throw new Error('缺 export default');
  new Function(`return (${src.replace(/export\s+default\s+/, '')})()`);
  return `${Math.round(src.length / 1024)} KB`;
});

// D7 pptx 校验器可编译（内存编译，不写 __pycache__，避免污染技能目录）
check('D7', 'pptx_check.py 可编译', () => {
  if (!PY) throw new Error('找不到能 import pptx 的 python（装 python-pptx 或设 PPT_PYTHON）');
  run(PY, ['-c', `p=r'${pptxChk}';compile(open(p,encoding='utf-8').read(),p,'exec')`]);
  return `ok (${PY})`;
});

// D8 「要不要转换为可编辑」这道单选题必须还在（防止文档改着改着把这道闸门弄丢）
check('D8', '路线+可编辑闸门齐备', () => {
  // 技能布局读 skills/，仓库布局读 docs/ —— 两种路径都给，别用 basename 拼（会拼成 SKILL-SKILL.md）
  const spots = [
    [[sh('ppt\\SKILL.md'), path.join(ROOT, 'docs', 'SKILL-ppt.md')], '要不要转换为可编辑'],
    [[sh('ppt-image-to-editable\\SKILL.md'), path.join(ROOT, 'docs', 'SKILL-image-to-editable.md')], '这份要不要转换成可编辑'],
  ];
  const miss = [];
  for (const [cands, needle] of spots) {
    const hit = cands.find((f) => existsSync(f) && readFileSync(f, 'utf8').includes(needle));
    if (!hit) miss.push(path.basename(cands[1]));
  }
  const flowCands = [path.join(ROOT, 'docs', 'WORKFLOW.md'), path.join(ROOT, '交接_PPT工作流_20261213.md')];
  const flow = flowCands.find((f) => existsSync(f) && readFileSync(f, 'utf8').includes('要不要转换为可编辑'));
  if (!flow) miss.push('WORKFLOW.md');

  // 第 0 问：路线选择（Kimi / CDL-PPT）也必须在，否则新人又直接进流程
  const routeChecks = [
    [[sh('ppt\\SKILL.md'), path.join(ROOT, 'docs', 'SKILL-ppt.md')], '只用 DeepSeek'],
    [[path.join(ROOT, 'docs', 'WORKFLOW.md'), path.join(ROOT, '交接_PPT工作流_20261213.md')], '只用 DeepSeek'],
  ];
  for (const [cands, needle] of routeChecks) {
    const hit = cands.find((f) => existsSync(f) && readFileSync(f, 'utf8').includes(needle));
    if (!hit) miss.push(`路线选择:${needle}`);
  }
  if (miss.length) throw new Error(`找不到该问句：${miss.join('、')}`);
  return `${spots.length + 1 + routeChecks.length} 处`;
});

if (deck) {
  check('D9', `成品校验 ${path.basename(deck)}`, () => {
    const out = run(PY, [pptxChk, deck, '--json']);
    const s = JSON.parse(out);
    if (s.errors.length) throw new Error(`${s.errors.length} 条错误`);
    return `${s.slides} 页｜文本框 ${s.text_boxes}｜图片页 ${s.image_pages}`;
  });
}

// D9 真实成品（可选，给 --deck 才跑）

// ── 输出 ────────────────────────────────────────────────────
const bad = results.filter((r) => !r.ok);
if (asJson) {
  console.log(JSON.stringify({ skillsDir: SKILLS, results, ok: !bad.length }, null, 2));
} else {
  console.log(`技能目录：${SKILLS}`);
  console.log('─'.repeat(76));
  for (const r of results) {
    console.log(`${r.ok ? '✓' : '×'} ${r.id}  ${r.name.padEnd(26)} ${r.detail}`);
  }
  console.log('─'.repeat(76));
  console.log(bad.length ? `✗ ${bad.length} 项失败（见上）` : `✓ 全部通过（${results.length} 项）`);
}
process.exit(bad.length ? 1 : 0);
