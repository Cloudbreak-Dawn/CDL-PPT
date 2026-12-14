# PPT 流程优化与防冗余方案（2026-12-13）

> **本文是「为什么这么设计」的记录。要做活请直接看交接文档：**
> `4-common\工具与驱动\PPT工作区\交接_PPT工作流_20261213.md`（判断树 + 命令 + 期望数字 + 故障表）
> 环境自检：`node 4-common\工具与驱动\PPT工作区\ppt_doctor.mjs`

> 起因：评估 GitHub `op7418/guizang-ppt-skill`（歸藏 PPT Skill）能否优化现有 PPT 生产流程。
> 原则：**只吸收机制，不新增并列技能；每条规则只能有一个归属文件。**

---

## 一、一句话结论

它有三样东西值得拿走（**版式白名单 + 定量渲染测量 + 受约束配色**），但**不能作为第 6 个技能装进来**——
装进来就会和我现有的红金公文体系、自包含离线要求、pt 字号体系正面冲突，变成「三套规则各听一半」。

---

## 二、现状体检（我这边有什么、冗余在哪）

| 技能 | 体量 | 职责 | 问题 |
|---|---|---|---|
| `ppt` | 30 KB（SKILL 5 / REFERENCE 4 / PITFALLS 4 / build_mixed.py 14） | 唯一入口 + pptx 原生生成 | 验收靠 COM 导图人眼看，无定量指标 |
| `ppt-narrative` | 5 KB | 内容层（结论→叙事链→七要素） | 干净，无冗余 |
| `slidehtml` | 7 KB | HTML deck 自包含框架 + 组件库 | **无任何校验器**；默认风格写死「蓝粉马卡龙」（某历史项目特例污染了默认）；配色与 `ppt/REFERENCE` 重复 |
| `slidemuse` | 165 MB（含 .venv/vendor） | 图片版 PPT + editppt 编排 | 体量大但职责清晰，不动 |
| `ppt-image-to-editable` | 80 KB | 图片→可编辑（LaMa 抹字等） | 干净 |

**已识别 4 处冗余源：**

1. **配色出现三份**：`ppt/REFERENCE.md`（红金）、`slidehtml/SKILL.md`（红金 + 蓝粉马卡龙）、`AGENTS.md` 第 24 条（红金 8 变量）。
2. **字号阈值两套口径混用**：PITFALLS 用 pt（pptx），slidehtml 用 vw/px（html），没有标注适用形态。
3. **验收标准分散**：PITFALLS 24 条 + 6 条快检；slidehtml 只有「框架不可删」；AGENTS 第 31 条又复述一遍「按 24 条自查」。
4. **内容层被重复要求**：AGENTS 第 30、31 条、`ppt/SKILL.md` 第 2 步、`ppt-narrative/SKILL.md` 三处都在讲「必须先走 ppt-narrative」。

---

## 三、它值得拿的三样（以及为什么不是四样）

### ✅ 要拿 1：版式白名单（治「每次排版都重新发明」）
它是 22 个锁定版式 + `data-layout="Sxx"` 标记，校验器直接拦未登记版式。
**移植方案：砍到 8 个**，覆盖我 90% 场景（封面 / 章节 / 观点大字 / 三卡 / 双栏对比 / 横向时间线 / 数据面板 / 收束）。
公文和数据场景用不到它的 Six Cells、Tech Spec、Loop Form 这类。

### ✅ 要拿 2：定量渲染测量 M1/M2（治「靠肉眼验收」）
它的 `validate-swiss-deck.mjs` 里有一段 `$$eval` 真实渲染测量，输出：
- `M1` 每页 top / bottom / activeRatio / bottomGap / overflow / nav 安全线
- `M2` 标题到下一块的间距（大标题 min 32px、局部标题 min 14px）
- 还有「溢出修正阶梯」：1–40px 只微调、40–90px 压间距、90–160px 压标题、160px+ 才换版式/删内容。

这是它**唯一我完全没有的能力**。我现在是「导 PNG 逐页看」，主观且不可复现。
**本机没有 playwright npm 包**（已确认），但有 playwright MCP —— 所以做成「浏览器内执行的函数体」，零安装。

> 注意：**借方法与阈值，不借代码**。它的静态校验（`data-layout`、`data-image-slot`、SVG 禁文字）全是它模板的类名契约，
> 直接跑在我的 deck 上只会报一堆「未登记版式」。测量那段（`isMeaningful` + 边界计算 + 标题间距）是通用的，可以照着重写。

### ✅ 要拿 3：受约束配色（治「凭手感写 hex」）
它的原则是：主题只能从预设选 + 品牌色走脚本按对比度算，不达标直接拒绝。
我这边 `AGENTS.md` 第 24 条写的是「换风格只改 8 个变量」，但**没有对比度闸门**——深底浅字、金压红这类问题只能靠眼睛发现。
**移植方案：把 8 变量扩成 12 个角色变量**（正文/次要/辅助三级文字色、两级线条、accent 的三种用法、accent-on），每个变量带对比度下限。

### ⚠️ 只用一次、不吸收：演讲者模式
双屏同步约 500 行 JS + BroadcastChannel 心跳 + 断线恢复，工程量大、我场景少。
它的 `validate-presenter-mode.mjs` 硬编码了 **29 个模板专属 DOM id**（`ppt-presenter-btn`、`ppt-frame-viewport`、`__guizangPptSync`…）
和逐字中文按钮文案——**校验器与模板是焊死的**，抄过来只能校验它自己的模板，对我的 deck 一文不值。
**只抄 3 条验收**：备注按稳定 ID 存、观众屏断线必须显式提示「未连接」、计时器不自动开始。
真要做双屏，另开任务评估，不进主流程。

### ❌ 明确不要
| 不要 | 理由 |
|---|---|
| 装成可加载技能 | 6 个 PPT 技能 description 互相争抢，规则打架（同 AGENTS 第 21 条 hallmark/frontend-design 的坑） |
| 22 个瑞士版式 | 我的主场是公文/数据汇报，瑞士网格 + 直角 + 无衬线是反方向 |
| WebGL / ASCII 背景 | 机关汇报明确禁止渐变、大图、炫技 |
| CDN 依赖（Google Fonts / Lucide / Motion One） | 我要求单文件自包含、断网可开 |
| 它的 5+4 套主题 | 没有一套适配党政红金；红金要自己算对比度 |
| 拷贝式模板工作流 | 见下面的成本测算 |

---

## 四、成本对比：为什么不能整体搬

它要求「写任何 slide 之前先读完模板的 `<style>` 块」——模板 148 KB（A）/ 204 KB（B）。
也就是说**每做一份 deck，开工前先烧 50–70k input tokens**，且每页要复制粘贴骨架、改文案。

我现在的路子是**代码生成**：`build_mixed.py` 14 KB 一次到位，`slidehtml` 框架 7 KB。
token 成本差 5–10 倍，且生成式不会出现「漏改某个类名导致整页样式塌」的问题（它 P0 第一条就是这个坑）。

> 结论：**模板拷贝式适合一次性重活（视觉要求极高），代码生成式适合高频常规活。我 90% 是后者。**

---

## 五、目标架构（分层，每层只有一个归属）

```
L0 路由    ppt/SKILL.md              七问 → 决定交付形态（pptx / html / 图片版）
L1 内容    ppt-narrative/            唯一内容层，结论→叙事链→七要素
L2 渲染    ├ build_mixed.py          pptx 原生（高频主力）
           ├ slidehtml/              HTML deck（分享/路演/网页交付）
           └ slidemuse + ppt-image-to-editable   图片版 / 图片转可编辑
L3 资产    PPT工作区/palette.md        配色 12 变量 + 字号阶梯（pt 列 / px 列）+ 对比度下限
           PPT工作区/layouts.md        8 个版式 ID + 各自 data-layout 标记
L4 质量    PITFALLS.md               P0–P3 分级，每条标注适用形态 [pptx]/[html]/[both]
           scripts/lint_deck.mjs     静态校验（零依赖 node）
           scripts/measure_deck.mjs  渲染测量（浏览器内执行，走 MCP）
```

**新增文件只有 3 个**（2 脚本 + 1 资产目录），**不新增技能**。
这就是「避免越来越冗余」的核心：加能力靠加**规则文件和校验器**，不靠加技能。

---

## 六、落地动作（按性价比排序）

### P0 · 今天就能做完（约 2 小时）✅ 已完成 2026-12-13
1. **`slidehtml/scripts/lint_deck.mjs`**（7 KB，零依赖，已装）
   - 每页必须有 `data-layout`（∈ C1–C8）、`data-theme`（light/dark/accent）
   - 禁止 emoji 当图标；禁止 inline 裸 hex（必须 `var(--)`）
   - 图片必须有 `data-image-slot` 且比例在标准集内
   - 字号下限：正文 <14px 算错、14–15px 警告
   - 导航四件套（箭头/圆点/计数器/fade-up）缺失报错
   - 参数：`--legacy`（老稿降级为警告）、`--json`
2. **`slidehtml/scripts/measure_deck.mjs` + `measure_page.js`**（6.9 + 5.7 KB，已装）
   - `--emit` 打印可直接粘进 browser_evaluate 的函数；`--emit --module` 用于同源托管；`--emit --check` 自检
   - `--analyze <json>` 按阈值出结论；同类间距问题自动聚合成一条
   - 实测通路：临时静态服务 + playwright MCP（本机没有 playwright 包，MCP 禁 `file://`）
   - 实测发现并修掉的 3 个坑：① `slide-counter`/`slide-title` 被 `\bslide\b` 误判成页面；② 非当前页 `display:none` 量出 0×0（改成逐页驱动 `go(i)`）；③ 中文路径 `import.meta.url.pathname` 百分号编码读不到文件（改 `fileURLToPath`）

**实测结果（拿 `sample-deck.html` 11 页真稿验证）**
- lint 严格模式：11 页全部缺 `data-layout`/`data-theme`，另有 3 处 12.5px / 13px 字号低于下限 → 真问题；
- measure：11 页溢出 0px，但标题到下个内容只有 8px（10 处）→ 聚合为 1 条警告；
- 人造异常（溢出 63px / 压线 / 空 589px）三类全部按预期报错，退出码 1。

### P1 · 已完成（2026-12-13，方案按最优解调整过）
3. **`palette_check.mjs`**（新增，零依赖）——**先写检查器，再建表**，不是手搓 4×12 个色值
   - 支持单对检查与整份扫描（CSS 或 markdown 表格两种写法都认）
   - 按变量名判角色：表面色（bg/card-bg/accent-light/line…）不参与文字对比度判定
   - 不达标时自动给「变深到能过」的近似值
4. **`PPT工作区/palette.md`**（新建，单一事实源）——红金套**实测数据**：正文 16.17、主色 7.62、次要 4.34（差 0.16，改用 `#776e61`=4.73）、金色 2.32（**只能做线不能做字**）、红底白字 8.08；马卡龙套实测 4 项不达标，标注「仅历史项目可用」
5. **`slidehtml/SKILL.md` 瘦身**——删掉两套内嵌色值表，只留 8 个变量名（接口）+ 选哪套的规则 + 落色前必跑命令；`AGENTS.md` 第 24 条同步改成引用
6. **`lint_deck.mjs` 增强**——新增两条只存在于文字里的规则改成脚本：SVG 内写 `<text>`、<20px 小字配 font-weight ≤300
7. 自检用阴性对照 `PPT工作区/fixtures/lint_bad.html`（5 类错误应全中）

**明确不做**：把 `PITFALLS.md` 重组成 P0–P3。只有格式价值、没有验收价值，属于 churn；其中真正重要的 3 条已经写成脚本检查，散文版不再复制一份。

### P2 · 有空再做
6. **`AGENTS.md` 新增第 32 条「PPT 防冗余条款」**（见第七节）。
7. 图库：把它的 `screenshot-framing.md`（截图留边/背景托底）思路抄进 PITFALLS 的 `[both]` 段，不搬资产。

---

## 七、防冗余机制（写进 AGENTS.md 第 32 条）

1. **可加载的 PPT 技能上限 5 个**（ppt / ppt-narrative / slidehtml / slidemuse / ppt-image-to-editable）。
   新增前必须回答两句：**替代谁？合并谁？** 答不出就只准进 `skills\_参考\`（不扫描、不进模型目录）。
2. **单一事实来源**：配色→`palette.md`；版式→`layouts.md`；踩坑→`PITFALLS.md`；流程→`ppt/SKILL.md`。
   其他文件**只许引用，不许复述**。发现第二份就删。
3. **每次改完跑一次冗余体检**：同一句话在 2 个以上文件出现 → 合并；技能 description > 150 字 → 拆或删。
4. **验收必须可复现**：能落到脚本的（结构、字号、溢出、间距）不许靠「我看过了」。
5. **形态标签强制**：所有 PPT 规则除 `[both]` 外必须标 `[pptx]` 或 `[html]`，防止 pt/px 阈值互相污染。

---

## 八、需要你拍板的两件事

1. **guizang 仓库怎么放**：
   - A（推荐）：`skills\_参考\guizang-ppt-skill\`（不加载，需要时显式读它的 references 抄骨架）
   - B：装进技能目录限量使用（会多一个竞争触发，且它与红金体系冲突）
   - C：不落地，只留本方案里的结论

2. **P0 的两个校验器现在做还是等下次真做 PPT 时顺手做**：
   - 现在做：约 2 小时，做完你可以立刻拿历史 deck 试跑
   - 顺手做：不额外占时间，但下次交付前才有闸门

---

## 附录 A · 12 份参考文件核验（全部读取成功）

| 文件 | 实际内容 | 可复用度 |
|---|---|---|
| `layouts.md`（29 KB） | Style A：10 个 layout**完整骨架**（18–55 行/个），含 `data-animate` 动效标记 | 高（骨架可参考） |
| `layouts-swiss.md`（53 KB） | Style B：22 个版式，但**只有 P1/P2/P9/P22/P23/P24 给完整 HTML**，P3–P21 只有「用途+骨架一句+关键类」 | **低**（号称可粘贴，实际不能） |
| `components.md`（16 KB） | Style A 类手册 12 组（字体/chrome/callout/stat/figure/icons/motion） | 中 |
| `gz-components.md`（9.6 KB） | 9 个 `gz-*` BEM 组件，号称由 `scripts/docs.mjs` 生成 | **零**（生成链不存在） |
| `swiss-map-component.md`（13.5 KB） | S08 地图组件：MapLibre + 点位/连线/fallback | 低（我不用地图） |
| `image-prompts.md`（12.4 KB） | A 7 类 + B 5 类配图提示词、比例后缀 | 中（我很少生图） |
| `screenshot-framing.md`（8.3 KB） | 截图程序化适配 7 参数 + 9 张内置背景 | 中（截图托底思路可抄） |
| `themes.md` / `themes-swiss.md` | 5 套杂志 / 4 套瑞士变量表 | 低（无红金） |
| `validate-presenter-mode.mjs` | 29 个模板专属 DOM needle + 逐字中文按钮 | 低（焊死模板） |
| `gz-theme.mjs`（21 KB） | OKLab/OKLCH 品牌色派生，WCAG + APCA 双卡，零依赖 | **高**（算法可抄） |
| `check-presenter-runtime-sync.mjs` | 两模板演讲者块逐字节比对 | 零（防漂移工具） |

## 附录 B · 它自己内部就有 6 处矛盾（整体搬会把坑一起搬进来）

1. **同一组件三套类名**：`layouts.md` 用 `h-hero/stat-card/img-cap`，`components.md` 用 `.display/.stat/.frame-cap`，`image-prompts` 又用 `.frame-img.r-21x9`。
2. **figure 嵌套冲突**：`layouts.md` 是 `<figure class="frame-img"><img>`，`components.md` 是 `<figure class="tile"><div class="frame-img">`。
3. **`gz-components.md` 指向不存在的代码**：说由 `scripts/docs.mjs` 从 `components/render.mjs` 生成、要引 3 个 `.css`——仓库里**没有 `components/` 目录、没有 `docs.mjs`、没有任何 .css**。
4. **版式编号自相矛盾**：`swiss-layout-lock.md` 强制 `data-layout="S01–S22"`，`layouts-swiss.md` 正文全用 P1–P24、且示例**一个都没写 `data-layout`**；P23/P24 在「默认禁用」和「推荐索引」里各出现一次。
5. **契约断层**：`data-slide-id` 与 `SPEAKER_NOTES` 在两份 layouts 里**零出现**，直接粘骨架必然被演讲者校验器判死。
6. **主题机制只说了一半**：`themes*.md` 说改 `guizang-design/tokens/palettes.json` 后跑 `sync-skill.mjs`——这两个都不在本仓库；`gz-theme.mjs` 里 `swissFromBrand` 有一段算完不用的死代码。

> **意义**：这不是「质量问题」，而是「**它是一条高度定制的一体化流水线**」。
> 它的文档、类名、校验器、模板是互相咬合的，拆一件出来用都要改写；
> 这也正好解释了为什么它坚持「写之前先读完模板 `<style>`」——不读完，类名对不上就塌。
> 反过来，这也证明我坚持**代码生成式**（`build_mixed.py` / slidehtml 框架）是对的：那是自洽的，不需要靠「先读 200 KB 模板」来保证正确。
