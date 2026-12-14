# CDL-PPT

[![doctor](https://github.com/Cloudbreak-Dawn/CDL-PPT/actions/workflows/doctor.yml/badge.svg)](https://github.com/Cloudbreak-Dawn/CDL-PPT/actions/workflows/doctor.yml)

**一套可复现的 PPT 质量工作流**：把「做得好不好」从人眼判断，换成带阈值的脚本。

做 PPT 最贵的不是排版，是返工——字太小、标题换行难看、图溢出、深底配深字、图片页冒充可编辑。这些都能在交付前用脚本拦下，不需要靠「我觉得还行」。

```
┌─────────────────────────────────────────────┐
│  ppt_doctor.mjs   ← 一条命令自检整套工具链    │
│  ├─ lint_deck.mjs        HTML deck 静态闸门   │
│  ├─ measure_deck.mjs     HTML deck 渲染测量   │
│  ├─ palette_check.mjs    配色对比度闸门       │
│  └─ pptx_check.py        pptx 静态闸门        │
└─────────────────────────────────────────────┘
```

## 快速开始

```bash
git clone https://github.com/Cloudbreak-Dawn/CDL-PPT.git
cd CDL-PPT
node tools/ppt_doctor.mjs
```

期望最后一行 `✓ 全部通过`。任一项 × 说明环境缺东西（详见输出里的提示）。

依赖：

| 工具 | 需要 | 说明 |
|---|---|---|
| 全部 `node` 脚本 | Node ≥ 18 | **零第三方依赖**，不需要 `npm install` |
| `pptx_check.py` / `build_mixed.py` | Python ≥ 3.9 + `python-pptx` | `pip install -r requirements.txt` |
| `clean_bg.py` | `numpy` `pillow` `onnxruntime` + LaMa ONNX 模型 | `pip install -r requirements-clean-bg.txt`；模型不随仓库分发 |

### 跨平台

| 平台 | 状态 | 说明 |
|---|---|---|
| Windows | 主力验证 | 路径、控制台编码（GBK→UTF-8）都已处理 |
| Linux / macOS | **CI 每次跑** | GitHub Actions 在 ubuntu + windows 双平台跑 `ppt_doctor`，红了就是移植性坏了 |

- Python 寻找顺序：`PPT_PYTHON` 环境变量 → `python` → `python3` → `py`，且要求能 `import pptx`；
- 非 Windows 上 `clean_bg.py` 用 `nice(10)` 降优先级，Windows 用 `SetPriorityClass`；
- 字体（仿宋/宋体）是 Windows 自带的，非 Windows 生成 pptx 时会走字体回退，**排版观感需实机确认**。

## 四条闸门分别管什么

### 1. `pptx_check.py` — pptx 交付前必跑

```bash
python tools/pptx_check.py deck.pptx
python tools/pptx_check.py deck.pptx --json
python tools/pptx_check.py deck.pptx --strict     # 警告也算失败
```

| 代号 | 判据 | 阈值 |
|---|---|---|
| E1 | 空页（无字无图） | 0 容忍 |
| E2 | 形状越出页面边界 | 容差 0.05 in |
| E3 | 字号 | <9pt 错；9–12.4pt 且 >20 字告警 |
| E4 | 最大字号文本块长度 | >24 字 报错 |
| W2 | 满页大图 **且** 零文本框 | 判为「图片页，文字不可编辑」 |

输出末尾固定给「页数｜原生文本框数｜图片页数」——交付说明里的数字直接引用，不要手数。

> 有底图不等于图片页：本工作流正常形态是「无字底图 + 原生文字」。只有满页大图且一个文本框都没有，才判图片页。

### 2. `lint_deck.mjs` — HTML 幻灯片静态检查

```bash
node tools/lint_deck.mjs deck.html
node tools/lint_deck.mjs deck.html --legacy    # 老稿体检，版式/节奏降为警告
node tools/lint_deck.mjs deck.html --json
```

- 每页必须标 `data-layout`（C1–C8 白名单）与 `data-theme`（light/dark/accent），连续 3 页同主题算错；
- 拦：emoji 当图标、inline 裸 hex、图片缺 `data-image-slot`、SVG 里写 `<text>`、<20px 配 `font-weight ≤300`、字号 <14px、导航四件套缺失。

| ID | 版式 | ID | 版式 |
|---|---|---|---|
| C1 | 封面 | C5 | 双栏对比 |
| C2 | 章节分隔 | C6 | 横向时间线 |
| C3 | 观点大字/引用 | C7 | 数据面板 |
| C4 | 三卡要点 | C8 | 收束 |

### 3. `measure_deck.mjs` — 渲染后实测（静态查不出的部分）

本机没有 Playwright 包也能用，拆两步：

```bash
node tools/measure_deck.mjs --emit            # 打印一段可直接粘进浏览器 console 的函数
node tools/measure_deck.mjs --analyze measure.json
```

| 指标 | 红线 |
|---|---|
| 溢出（top/bottom/scroll） | >4px 即错；1–40 微量修 / 40–90 压间距 / 90–160 压标题 / 160+ 换版式 |
| 正文最低处 vs 导航安全线 | 不得超页高 ×0.93（页脚类不计） |
| 底部空白 | >170px 且内容占比 <74% 告警（封面/章节/收束豁免） |
| 标题到下个内容 | 大标题 ≥32px、局部 ≥14px |

装了 `playwright` 的话可以一步跑：`node tools/measure_deck.mjs --run deck.html`。

### 4. `palette_check.mjs` — 配色对比度

```bash
node tools/palette_check.mjs --fg "#c3a063" --bg "#fbf8f2" --role text
node tools/palette_check.mjs --file docs/palette.md --bg "#fbf8f2"
```

WCAG 2.x：正文 ≥4.5、大字/图形 ≥3.0。按变量名自动判角色（`--bg/--card-bg/--accent-light` 这类表面色不参与文字判定），不达标会给「变深到能过」的近似值。

`docs/palette.md` 里有一套实测过的红金配色（含金色只有 2.32:1、禁止当正文的结论）。

## 目录

```
CDL-PPT/
├── tools/          四个闸门 + doctor + build_mixed.py（pptx 生成器）+ clean_bg.py（抹字）
├── fixtures/       lint 阳性/阴性对照、示例 deck.json
├── docs/           工作流说明、配色、坑表、设计笔记、各环节操作手册
└── package.json    只有 scripts，无依赖
```

新电脑从零部署看 [docs/DEPLOY.md](docs/DEPLOY.md)（三档体积、分步命令、离线包清单）。

推荐阅读顺序：`docs/WORKFLOW.md`（判断树 + 命令 + 期望数字）→ `docs/PITFALLS.md`（踩过的坑）→ `docs/DESIGN-NOTES.md`（为什么这样设计）。

## build_mixed.py：从 JSON 生成原生 pptx

```bash
python tools/build_mixed.py fixtures/example_deck.json out.pptx
```

文字、形状、页码全部原生对象，改字改色随时能改。`example_deck.json` 是页面结构的示例。

## clean_bg.py：把底图上的字抹掉

```bash
export LAMA_MODEL=/path/to/lama_fp32.onnx
python tools/clean_bg.py src.png --plan plan.json --out clean.png --backend lama
```

用于「图片型 PPT → 可编辑」：保留边框/插画/笔触，只吃掉文字，再叠原生文本框。模型权重不随仓库分发（体积与许可原因），请自备 LaMa ONNX；`--backend opencv|interp` 可无模型运行。

## 已知限制

1. `pptx_check.py` 只算对象模型（字号/边界/长度），**不能替代实渲染目视**：文字实际换行与遮挡仍需导出 PNG 检查。
2. `measure_deck.mjs` 的渲染测量需要浏览器（Playwright 或 DevTools console），默认两步法；`--run` 需自行 `npm i playwright`。
3. 配色分两种编码：HTML 用 CSS 变量，pptx 用 RGB 直填；改色时两处同步（见 `docs/palette.md` 边界说明）。
4. 阈值写死在脚本头部常量里，改完请重跑 `ppt_doctor.mjs`。

## 许可

代码 MIT © 2026 Cloudbreak-Dawn。第三方项目与素材的出处见 [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)。
