# 交接：PPT 工作流（2026-12-13）

> 读者：接手的人，或下一次开新会话的 AI。
> 目标：**照着跑，能拿到同样的数字**。本文所有数字都是实测，不是估计。
> 前置：不需要读别的文档；读完本文 + 跑一次自检即可开工。

---

## 一、30 秒确认环境（必须先做）

```powershell
node "<WORKSPACE>\ppt_doctor.mjs"
```

期望（缺一项都不要开工）：

```
✓ D1  五个 PPT 技能存在                5/5
✓ D2  lint 阳性样例通过                exit 0
✓ D3  lint 阴性样例被拦（≥5 错）          5 条
✓ D4  palette 实测数字复现             正文 16.17｜不达标 2 项
✓ D5  measure 内联函数可执行            ok
✓ D6  measure_page.js 可解析         5 KB
✓ D7  pptx_check.py 可编译            ok
✓ 全部通过（8 项）                      exit 0
```

- D8 需要加 `--deck "某份.pptx"` 才会跑，输出形如 `11 页｜文本框 192｜图片页 0`。
- 任一项 ×：说明工具链被改坏或被换环境，先修再干活（见第六节故障表）。

---

## 二、第一步：判断走哪条路（不要跳）

### 先选路线：Kimi / CDL-PPT / 只用 DeepSeek（单选题，最先问）

| 选项 | 定位 | 什么情况选它 |
|---|---|---|
| **Kimi（官方 PPT 助手）** | **日常用** | 云端 Hosted Agents 跑官方 PPT 技能，给一句话需求就出原生可编辑 pptx，省事快；常规汇报、赶时间、要联网查资料 |
| **CDL-PPT（这套工作流）** | **做帅的** | 本地逐页控版式，字号/配色/版式都有实测闸门；要好看、要严格控版式、要套自己模板 |
| **只用 DeepSeek 制作** | **自由直接做** | 不调 Kimi、也不套这套版式/闸门，当前模型按材料直接写内容 + 排版；小稿、临时改几页、随聊随改最轻 |

- 选 **Kimi** → 转 Kimi 官方 PPT 助手工作流（`kha` CLI），后面的「可编辑」「交付形态」两问都**不用再问**。
- 选 **CDL-PPT** → 继续本节下面的判断。
- 选 **只用 DeepSeek** → 跳过固定问法和闸门，只确认页数/受众/风格，直接做；交付前仍建议跑一次 `pptx_check.py`。
- 用户没答 → **默认 Kimi**（日常优先），并说明可随时换。

### 再答一个单选题：要不要转换为可编辑？

| 选 | 含义 | 后果 |
|---|---|---|
| **否**（默认） | 交付到图片版/成品为止 | **禁止**跑 `editppt`、`clean_bg.py`，也不要「试一页」；省 ¥1.1/页 与 10–20 分钟/页 |
| **是** | 要还原成原生文本框，以后能改字 | 先报估算（页数 × ¥1.1、10–20 分钟/页；11 页 3 并发 2.5–4 小时），用户点头才开工 |

- 这一问和「要图片版还是原生版」**不是一回事**：那一问定**生成形态**，这一问定**图片成品要不要反解**。
- 用户没答 → 按「否」处理并说明；这是重活，不能默认开。
- 判据：**还会二改三改**才值得转；一次性成品图转完只是白花钱。

### 再按交付形态分流

| 你要的交付 | 走哪条 | 产物 | 验收工具 |
|---|---|---|---|
| **别人能改的 pptx** | `ppt` → `build_mixed.py` | `.pptx` | `pptx_check.py` + COM 导 PNG |
| **网页演示 / 要好看 / 自己讲** | `slidehtml` | 单文件 `.html` | `lint_deck` + `measure_deck` + `palette_check` |
| **视觉要求极高、只要图** | `slidemuse` | 图片版 pptx | 人眼 + `pptx_check` 看页数 |
| **图片型 PPT 要能改字**（上一问选「是」） | `slidemuse` 的 editppt + `ppt-image-to-editable` | 原生文本 pptx | `pptx_check.py`（看文本框数） |

**三条铁律**（`AGENTS.md` 24 / 30 / 31 条）：
1. 先走 `ppt-narrative` 出「一句话结论 + 叙事链 + 逐页七要素」，**大纲定了才允许排版**；
2. 5 个可加载技能之外不准再加（第 32 条），能力只靠加规则文件和校验器；
3. 生图只在用户点名时用，且图里绝不写正文。

---

## 三、路线 A：pptx（最常用）

```powershell
# 1) 生成（deck.json 由 ppt-narrative 的七要素表转成）
python "<SKILLS>\ppt\templates\build_mixed.py" deck.json out.pptx

# 2) 静态闸门（秒级，不渲染）
& "<PYTHON>" `
  "<SKILLS>\ppt\scripts\pptx_check.py" out.pptx

# 3) 实渲染（PowerPoint COM 导 PDF + 逐页 PNG），逐页看
# 4) 至少修一轮，重跑 2) 直到 ✓
```

`pptx_check.py` 判什么（全可复现）：

| 代号 | 判据 | 阈值 |
|---|---|---|
| E1 | 空页（无字无图） | 0 容忍 |
| E2 | 形状越出页面边界 | 容差 0.05 in |
| E3 | 字号 | <9pt 错；9–12.4pt 且 >20 字告警 |
| E4 | 最大字号文本块长度 | >24 字 报错（标题会难看） |
| W2 | 满页大图 + 零文本框 | 判为「图片页，文字不可编辑」 |

> 注意：**「无字底图 + 原生文字」是本工作流的正常形态**，有底图不算图片页；判图片页要同时满足「满页大图」且「一个文本框都没有」。
> 实测基准（`sample-editable.pptx`）：11 页、**192 个原生文本框**、0 图片页、1 条 12pt 正文告警。

---

## 四、路线 B：HTML deck

```powershell
# 1) 生成后先静态检查（版式白名单 / 主题 / 裸 hex / 字号 / 图片槽位）
node "<SKILLS>\slidehtml\scripts\lint_deck.mjs" deck.html
# 老稿体检加 --legacy（版式与节奏降为警告）

# 2) 渲染测量（本机没有 playwright 包，走 MCP）
node "<SKILLS>\slidehtml\scripts\measure_deck.mjs" --emit
#    → 起个临时静态服务（MCP 禁 file://），browser_evaluate 粘上去，存 measure.json
node "<SKILLS>\slidehtml\scripts\measure_deck.mjs" --analyze measure.json

# 3) 配色（落色前必跑）
node "<SKILLS>\slidehtml\scripts\palette_check.mjs" --file palette.md --bg "#fbf8f2"
```

| 检查 | 判据 |
|---|---|
| `data-layout` | 必须 ∈ C1–C8；不在白名单 = 未登记版式 |
| `data-theme` | light / dark / accent；**连续 3 页同主题算错** |
| 禁止项 | emoji 当图标、inline 裸 hex、SVG 内 `<text>`、<20px 配 weight ≤300 |
| 字号 | <14px 错，14–15px 告警 |
| 溢出 | top/bottom/scroll >4px 即错；修正阶梯 1–40 微调 / 40–90 压间距 / 90–160 压标题 / 160+ 换版式 |
| 导航安全线 | 正文最低处不得超页面高 ×0.93（页脚类不计） |
| 底部空白 | >170px 且内容占比 <74% 告警（C1/C2/C8 豁免） |
| 标题间距 | 大标题 ≥32px、局部 ≥14px |

**三个可复现的坑**（写进脚本了，别改回去）：
1. 页面判定必须按 class 的**完整 token**，用 `\bslide\b` 会把 `slide-counter`、`slide-title` 当页面；
2. 一次只显示一页的框架，非当前页 `display:none` → 测量前必须逐页 `go(i)`，否则量出 0×0；
3. 中文路径禁止用 `import.meta.url.pathname`（会变 `%E5…`），一律 `fileURLToPath`。

---

## 五、路线 C：图片型 PPT → 可编辑

**进这条路的前提：第二节那道单选题已经选了「是」。** 选「否」就不该出现在这里——直接交付图片版。

见 `skills\ppt-image-to-editable\SKILL.md` 与 `4-common\任务归档_2026\示例任务\交接_图片PPT转可编辑_20261213.md`（另一份文档，讲的是 editppt 编排与 LaMa 抹字）。
两条补充：
- 交付时必须报「页数 / 原生文本框数 / 图片页数」，用 `pptx_check.py` 出，别手数；
- 「有底图」是正常的，别被 W2 吓到（它只在零文本框时触发）。

---

## 六、故障表（都是真踩过的）

| 现象 | 真因 | 处理 |
|---|---|---|
| doctor 报 `%E5%B7%A5…` 找不到文件 | 中文路径用了 `URL.pathname` | 改 `fileURLToPath`（已内置，别手改） |
| 控制台输出乱码 / `UnicodeEncodeError` | Windows 控制台 GBK | 脚本已 `reconfigure(encoding='utf-8')`；PowerShell 侧先 `[Console]::OutputEncoding=[Text.Encoding]::UTF8` |
| lint 把 `slide-counter` 当页面 | `\bslide\b` 在连字符前也算边界 | 已改为 class token 匹配 |
| 测量全是 0×0 | 非当前页 `display:none` | 已改为逐页驱动 `go(i)` 后量 |
| doctor D4 报「不达标 0 个」 | 数 × 的方式不对 | 只数「行内 × 且不含汇总句」的那几行 |
| MCP 打不开本地 html | MCP 禁 `file://` | 起临时静态服务（`node -e` 一行 http server），注意补 `.js` 的 MIME |
| pptx 里字是图 | 整页图片冒充可编辑 | `pptx_check` 的 W2 会报；真图片版请用 `slidemuse` 明示 |

---

## 七、已知限制（交付时必须说清）

1. **pptx 无编译期排版能力**：`pptx_check` 只能算对象模型（字号/边界/长度），文字实际换行与遮挡仍需 COM 导 PNG 目视；两者不可互相替代。
2. **HTML 测量的 Playwright 依赖**：本机没装 playwright 包，走 MCP + 临时静态服务；D5/D6 只验证函数可执行，不验证真实渲染（真实渲染要人工跑一次）。
3. **配色两套编码**：HTML 用 CSS 变量（`palette.md` 管），pptx 用 RGB 直填（`skills\ppt\REFERENCE.md` 第一节管）——同一设计两种产物，**改色两边一起改**。
4. **字体**：机关场景优先仿宋/宋体/楷体；图片型还原时原图毛笔字无同款字体，只能用方正小标宋等近似。
5. **阈值是硬编码**：要调就改脚本头部常量，并重跑 doctor（D2/D3 会告诉你有没有改坏）。

---

## 八、变更记录

| 日期 | 变更 |
|---|---|
| 2026-12-13 | 建工作区；新增 `pptx_check.py`、`palette_check.mjs`、`measure_deck.mjs`、`lint_deck.mjs`、`ppt_doctor.mjs`；配色实测并收口到 `palette.md`；`AGENTS.md` 第 32 条定「不靠加技能扩能力」 |
