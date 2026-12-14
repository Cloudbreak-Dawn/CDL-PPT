---
name: ppt-image-to-editable
description: 把"整页图片"的 PPTX / PDF / 图片转成文字可编辑的原生 PPT。单页或少量页走本技能的单页重建；≥3 页统一走 slidemuse 自带的 editppt 编排（本技能提供抹字引擎、质量 gate 与踩坑清单）。用户说"这个 PPT 是图片型的想改字""把图片 PPT 转成可编辑""图片里的文字拿不出来""照原样重做一版可编辑的"时使用。
---

# 图片型 PPT → 可编辑 PPT（工作流 v3，2026-12-13）

## 0. 开工前先问两句（都用选项控件）

### 0.1 要不要转（单选题，先问这句）

**「这份要不要转换成可编辑？」**：是（还原原生文本框，走本技能）／ **否（保留图片版，到此为止）**。

- 选**否** → 立刻收工，不要跑 editppt、不要跑 `clean_bg.py`、不要「先试一页看看」；
- 选**是** → 先报估算：约 **¥1.1/页**、10–20 分钟/页（11 页 3 并发 2.5–4 小时），用户确认后再进第 1 步；
- 用户没答 → 按「否」处理并说明；这是重活，默认不开。

> 判据：改字需求会持续（还会二改三改）才值得转；一次性的成品图，转完只是白白花钱。

### 0.2 跑图模式

**「跑图模式」**：最高效（默认，用满 CPU，单页约 20–27s）／低影响（后台跑，进程降为 BelowNormal + 限 2 线程，单页约 40s，不影响你同时打游戏/看视频）。

选低影响时，所有 `clean_bg.py` 调用都加 `--mode low-impact`；或设环境变量 `PPT_CLEAN_MODE=low-impact` 让 worker 统一继承。

## 0.1 先做路径判断（这一步做错，后面全是白工）

**先查本机有没有 `slidemuse` 技能**：`<SKILLS>\slidemuse\`。它是本机做"内容/图片 → 视觉统一多页 PPT + 按需可编辑还原"的完整编排器，**自带 `editppt` 可编辑重建流水线**（在 `vendor\image-to-editable\` 下）。

| 输入规模 | 走哪条 |
|---|---|
| **≥ 3 页**（一份完整 deck） | **必须**用 slidemuse 的 `editppt` 编排：`prepare → run hints → run dispatch（每页一个 worker 子 agent）→ run record → run finalize`。本技能只负责提供抹字引擎、质量红线、验收 gate |
| 1–2 页 / 只需换一张图 | 用本技能的单页路径（下面 §2） |
| 需要重排版式、不是还原 | 不要用本技能，用 `ppt` / `slidemuse` 的新建流程 |

**教训（真实翻车）**：2026-12-13 我因为没先读 `slidemuse/SKILL.md`，自己手搓了一套 build/排版/逐页试错流水线，11 页做了一下午产出全是重影与错位，**而 slidemuse 第 3 行 description 就写着"按需还原可编辑 PPTX"**。先查已有技能，再决定要不要写代码。

---

## 1. 多页路径：editppt 编排（推荐）

### 1.1 安装与自检

```powershell
$py = "<PYTHON>"
& $py -m pip install -e "<SKILLS>\slidemuse\vendor\image-to-editable\skills\image-to-editable-ppt\cli"
& $py -m pip install jsonschema opencv-python-headless onnxruntime   # editppt 依赖 + 抹字引擎
```
CLI 入口：`<python 目录>\Scripts\editppt.exe`（不在 PATH，用全路径调）。

### 1.2 prepare（输入用页面图，不要喂含原生文本的 pptx）

```powershell
editppt prepare <p01.png> <p02.png> ... --out-root <ASCII路径>\editppt_run
```
- **输入必须是纯图片页**。拿原生 pptx 喂会报 `Unsupported PPTX for the lightweight path`（含原生文本的 slide 不接受）。先从 pptx 导出每页 PNG（PowerPoint COM 或 pdf 渲染）。
- **工作目录必须是纯 ASCII**（如 `C:\Users\<你>\Desktop\draft\`）。中文路径会让内层 subprocess 的 GBK 解码炸掉，报 `'NoneType' object has no attribute 'splitlines'`。
- 记下 `run_id`（形如 `20261213-193131-p01`）。

### 1.3 文字提示（text hints）

```powershell
editppt config --paddle-ocr-token <token>   # https://aistudio.baidu.com/account/accessToken 免费
editppt run hints <run_dir>
```
**CLI 的 OCR 轮询有 bug**：服务返回 200 且有识别结果，它却报 `OCR服务请求失败，状态码 500` 并回退到 builtin-ink。绕法：用本技能 `scripts/paddle_hints_fix.py`，自己提交/轮询/取 jsonl，再复用 CLI 的 `build_page_hints()` 写同一 schema：

```powershell
& $py "<skill>/scripts/paddle_hints_fix.py" <run_dir>
```
它的产物 `text_hints.json` 里 `box_px` 是 `[x, y, w, h]`（**不是 x0y0x1y1**），`font_pt_if_cjk` 是按墨迹高反算的参考值，框位仍要 worker 对照原图核。

### 1.4 派页

```powershell
# 1) 生成 worker 任务书
& $py "<slidemuse>/vendor/image-to-editable/skills/image-to-editable-ppt/scripts/build-page-worker-prompt.py" `
      <run_dir> --page page_001 --out <run_dir>\pages\page_001\worker-prompt.md
# 2) 用 subagent 起一个 worker（把 worker-prompt.md 路径 + 本机情况告诉它）
# 3) 立刻登记（不登记，后面 run record 会拒绝）
editppt run dispatch <run_dir> --page page_001 --agent-id <子agent id> --prompt-file <...\worker-prompt.md>
editppt run status <run_dir>      # 确认 active / recorded
```

**并发纪律**：`max_concurrent_pages=6`，但每个 worker 会用 **PowerPoint COM** 导图复核，同时跑太多会抢文件锁 → 限到 **3–4 个**；子 agent 上限 8。每次派完**立即 dispatch 登记**（我漏登记过 P4/P5，白跑）。

**worker 必须拿到这三条本机信息**（否则它会去找不存在的云端图像后端）：
1. 本机无 `image_gen`、无 Codex OAuth/OpenAI 图像 API → **不许调 `editppt image generate/edit`**；
2. 抹字用 `scripts/clean_bg.py --backend lama|opencv`（见 §2）；
3. `text_hints.json` 已是 PaddleOCR-VL 结果，文字内容直接用，几何以原图为准。

### 1.5 验收与组装

```powershell
editppt page validate <run>\pages\page_00N        # passed 必须 true
editppt run record <run_dir> --page page_00N --agent-id <id>
editppt run finalize <run_dir>                    # 输出 final/*.pptx
```

**finalize 会按 manifest 重建，丢掉 run 级样式**（文字渐变/描边/投影在 manifest 契约里没有字段）。带金属渐变标题的页，finalize 后要跑一次样式补丁（`restyle_titles.py` 未随公开仓库分发，需按自己 deck 的标题匹配逻辑实现）。

---

## 2. 抹字引擎（两条路径共用）

`scripts/clean_bg.py`，三种掩膜 × 三种后端：

| 掩膜 | 用在哪 |
|---|---|
| `diff`（**首选**） | 大核中值滤波估局部底色，取"偏离底色"的像素 —— **文字和它的投影一起吃掉**，渐变底也稳 |
| `color` | 平色区（奶油卡内、纯红条内），给定底色 + 阈值 |
| `lum` | 白字压深底、且周边无浅色干扰 |

```powershell
& $py "<skill>/scripts/clean_bg.py" <source.png> --plan plan.json --out clean.png --backend lama --mode efficient
# plan.json: {"regions":[{"name":"标题","box":[x0,y0,x1,y1],"mode":"diff","threshold":26,"dilate":4,"blur":41}]}
```

后端选择：
- **`lama`（复杂纹理：笔触条、山峦、渐变封面、插画边缘）**：ONNX 512 模型，**按原生分辨率切 512 方砖**（重叠 64px）逐砖修补再羽化拼回。单页约 20–27 s（CPU 满线程）/ 约 40 s（低影响模式）。
- **`opencv`（平色区）**：`cv2.inpaint(TELEA)`，毫秒级。
- `interp`：无依赖兜底。

**LaMa 三条硬规则**：① 绝不能把宽条压成 512 方图（字被压扁→糊块）；② 输出值域可能是 0–1 或 0–255，用 `max()<=1.5` 自适应；③ 跨色块区域（引文条上奶油下红）必须按底色拆成两个 region。

**运行模式（已定型：只用 CPU）**：`--mode efficient`（默认，满线程，单页 ~20–27s）／`--mode low-impact`（BelowNormal + 2 线程，单页 ~40s，不打扰用户）。

> 2026-12-13 结论：本机 **GPU 路线已弃用**。ONNX 的 CUDA provider 要 cuDNN 9 + CUDA 13，而 torch 自带的是 CUDA 12.4，版本对不上；torch 版 LaMa 的模型文件下载不完整（152MB/200MB，zip 损坏）。为 11 页规模省 15 秒/页不值得。已卸载 torch / torchvision / onnxruntime-gpu / simple-lama，只留 `onnxruntime`(CPU) + `lama_fp32.onnx`。批量做几十页以上再考虑重装。

**Seedream / 图像大模型不适合擦字**：实测同一位置，LaMa 保住笔触毛边，Seedream 把整条笔触重画成另一条渐变带（它是"重绘"不是"擦除"）。它真正的用途是"透明背景 + 元素拆分"，不是抹字。

---

## 3. 质量 gate（不过不 record）

1. **残留**：`scripts/verify_clean.py <原图> <底图>` 逐区看残留比；`clean_bg.py` 自己也会打印每区 `残留`，目标 < 0.01（跨色块区例外，要人眼）。
2. **区域外零改动**：`底图` 与 `原图` 逐像素差，必须 100% 落在抹字框内（区域外 max 通道差 = 0）。
3. **实渲染复核**：PowerPoint COM 导 1792 宽 PNG，量与源的 ink bbox：**位置误差 ≤ 2px、宽度误差 ≤ 3%**。
4. **2 倍放大看三处**：笔触条（有没有字痕/色块）、引文条（边缘有没有被卷进奶油底）、页脚（小字有没有漏抹）。
5. **字号**：按目标墨迹宽反算，容器内宽取 **×0.92**，CJK 再留 8%（PIL 量出的宽度比 PowerPoint 实际渲染窄 5–8%）。

---

## 4. 单页路径（1–2 页）

1. `scripts/probe.py` 摸底 → `scripts/grid.py` 打网格 → `scripts/measure.py` 量文字带（**别目测**，目测误差常有 20–70px）。
2. `scripts/clean_bg.py --backend lama` 抹字 + `scripts/verify_clean.py` 校验。
3. `scripts/build.py` 建页（`max_width_px` / `max_height_px` 自动钳字号；rPr 顺序 ln→fill→effectLst→latin→ea 已内置）。
4. `scripts/render.ps1` 实渲染 → `scripts/compare.py` 出上下对比图。

---

## 5. 坑表（每条都翻过车）

| 现象 | 真因 / 解法 |
|---|---|
| 旧字压在新字下（重影） | 抹字框是目测的，没盖住；用 `detect_bands`/`measure` 量，框比文字外扩 20–30px |
| 抹出直角色块 | 掩膜把框边界的异色也吃进去了；改 `diff` 或把框收进条内 |
| 字比底色框大 | 字号只按"应有宽度"算，没受容器约束；用 ×0.92 容器宽 + CJK 8% 余量 |
| 正文二次折行出残句 | `wrap=true` 又写了显式换行；改 `wrap=false` |
| 渐变/描边不生效 | rPr 子元素顺序错（必须 ln→fill→effectLst→latin→ea→cs，`cs` 常被 builder 放前面） |
| finalize 后标题变纯色 | finalize 从 manifest 重建，run 级样式丢失；自己写一次样式补丁脚本 |
| 渲染出旧图 | 残留 `POWERPNT` 进程锁着文件；先 `Stop-Process -Name POWERPNT -Force`，并用**新文件名**渲染 |
| `run record` 报未派发 | 起 worker 后忘了 `run dispatch` |
| CLI 报 OCR 500 | 它的轮询 bug；用 `paddle_hints_fix.py` |
| manifest 写坏 | 别手写 json.dump 覆盖；写临时文件再 `os.replace`（我因此毁过一次页面 manifest） |

---

## 6. 成本参考（实测）

| 环节 | 耗时 |
|---|---|
| `prepare`（11 页） | ~10 s |
| `run hints`（PaddleOCR，11 页） | ~3–5 min（每页一个异步 job） |
| 单页 worker（抹字 + 排版 + COM 复核） | **10–20 min**，取决于该页结构复杂度 |
| 11 页整份（3–4 并发） | **2.5–4 小时** |
| 单页抹字 LaMa | 20–27 s（CPU 满线程）/ 40 s（低影响） |

---

## 7. 脚本清单

| 脚本 | 用途 |
|---|---|
| `clean_bg.py` | 抹字主引擎（diff/color/lum × lama/opencv/interp，自带残留自检） |
| `paddle_hints_fix.py` | 绕过 editppt OCR 轮询 bug，生成 paddleocr-vl 版 text_hints |
| `verify_clean.py` | 逐带残留校验（原图 vs 无字底图） |
| `annotate.py` | 把 regions/items 框画到原图上，一眼看偏没偏 |
| `detect_bands.py` | 自动找文字带（横幅/正文/引文/页脚） |
| `measure.py` / `grid.py` / `probe.py` | 单页量测三件套 |
| `build.py` | 单页建 pptx（字号闭环 + rPr 顺序正确） |
| `assemble.py` | 多页配置合并成一个 pptx |
| `run_page.py` | 单页流水线（抹字→建页→渲染→对比） |
| `render.ps1` / `compare.py` | PowerPoint COM 实渲染 / 出对比图 |
| `restyle_titles.py` | finalize 后补回标题渐变/描边（按文本匹配，幂等） |

## 何时不要用本技能

- 已有可编辑 PPT 只是改内容 → 直接 `python-pptx` 改。
- 要重新设计版式 → `ppt` / `slidemuse` 新建。
- 需要"连插画都能单独移动" → 那是前景资产分离，需要图像后端（Seedream 透明背景），本技能不做。
