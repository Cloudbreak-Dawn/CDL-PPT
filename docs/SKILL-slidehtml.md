---
name: slidehtml
description: 把任意内容源（PPTX、DOCX、Markdown 或从零构思）转成单文件自包含 HTML 幻灯片：固定导航框架（方向键/点击左右区/触摸滑动/圆点/计数器/全屏）、fade-up 与 d1-d6 递进动画、卡片/双栏/时间轴/数据面板/引言块组件库。用户说"做成幻灯片""转成 HTML 演示""做个展示页""把这些内容做成报告"时使用。
---

# SlideHTML — 多源幻灯片制作 Skill

将任意内容源（PPTX、DOCX、Markdown、或从零构思）转换为单文件自包含 HTML 展示文件——全屏翻页、风格可定制。

## 输入源 × 处理策略

| 输入 | 策略 | 说明 |
|------|------|------|
| **PPTX** | A) 脚本直转 或 B) 提取重做 | 图片→base64，版式还原或手工重排 |
| **DOCX** | A) 脚本直转 或 B) 提取重做 | `python-docx` 提取文字/表格，保留层级 |
| **Markdown** | A) 脚本解析 或 B) 手工编排 | `#`→新幻灯片，`##`→标题，列表→要点卡片 |
| **从零构思** | C) AI 生成内容 | 用户给主题，我构思内容+设计+编码一体输出 |

### 策略选择默认值
- 用户说"转换"/"转成HTML" → 策略 A（脚本，保留原格式）
- 用户说"重做"/"重新设计" → 策略 B（提取文字后手工编排）
- 用户说"帮我做一个关于XXX的展示" → 策略 C（从零构思）
- 用户指定了风格 → 直接用指定风格，不再询问

## 固定不变的展示框架

无论输入源和视觉风格，以下**必须严格遵循**：

### 核心要素（不可删减）
1. **HTML 骨架**：`<!DOCTYPE html>` + `lang="zh-CN"` + UTF-8 + viewport
2. **CSS 变量**：`:root` 中定义 `--primary/--primary-dark/--accent/--accent-light/--bg/--card-bg/--text/--text-light`，切换风格只改变量值
3. **幻灯片结构**：`.slides-wrapper` > `.slide.slide-cover`（封面）+ `.slide.slide-content`（内容页），`data-index` 从 0 递增，第一页加 `active`
4. **导航组件（9 种全部必须）**：
   - 左右箭头按钮 `◀ ▶`（`.nav-arrows` > `.nav-arrow`，onclick prevSlide/nextSlide）
   - 点击屏幕左右区（左 35% 上一页，右 35% 下一页）
   - 键盘 ← → ↓ ↑ / 空格 / Home / End / F 全屏
   - 触摸滑动（移动端）
   - 底部圆点 `.nav-dots`（激活态拉长+光晕）
   - 右上角计数器 `.slide-counter`（`01 / NN` 格式）
5. **动画**：`.fade-up` + `.d1`~`.d6` 延迟必须保留
6. **移动端**：768px 断点媒体查询

### JavaScript 核心逻辑（go/nextSlide/prevSlide/update + 事件绑定）

```js
let current=0;const slides=document.querySelectorAll('.slide');const total=slides.length;const dots=document.getElementById('navDots');const counter=document.getElementById('slideCounter');
for(let i=0;i<total;i++){let d=document.createElement('div');d.className='nav-dot'+(i===0?' active':'');d.onclick=()=>go(i);dots.appendChild(d);}
function update(){document.querySelectorAll('.nav-dot').forEach((d,i)=>d.classList.toggle('active',i===current));counter.textContent=String(current+1).padStart(2,'0')+' / '+String(total).padStart(2,'0');}
function go(i){if(i===current)return;slides[current].classList.remove('active');slides[current].classList.add('exit-left');current=i;if(current<0)current=0;if(current>=total)current=total-1;slides.forEach(s=>s.classList.remove('exit-left'));slides[current].classList.add('active');update();}
function nextSlide(){go(current+1)}function prevSlide(){go(current-1)}
// 键盘 + 触摸滑动 + 点击区域事件（含 content-body 滚动保护：scrollHeight>clientHeight+10 时不触发翻页）
```

### 移动端触摸/滚动保护（必须）
- `touchstart` 记录 X/Y，`touchmove` 超过 8px 置 `swipeLock=true`，`touchend` 仅非滚动且横滑 >40px 时翻页
- 点击区域翻页前检查 `content-body` 是否可滚动，可滚动则不触发翻页
- `-webkit-overflow-scrolling:touch` 加到 `.slide` 和 `.content-body`

## 组件库

| 组件 | 用途 |
|------|------|
| `.card-row` > `.card-2/.card-3` > `.card`（`.card-num` 水印） | 要点罗列 2-3 列卡片 |
| `.two-col` > `.col-card`（`.good`/`.warn` 顶边色） | 对比分析双栏 |
| `.deploy-grid` > `.deploy-item`（`.deploy-num` 圆编号 + `toggleDeploy`） | 层级详解点击展开 |
| `.timeline` > `.timeline-item`（`.date` 标签） | 时间轴 |
| `.quote-box` | 重点引言 |
| `.stat-grid` > `.stat-item`（`.stat-val` + `.stat-label`） | 数据统计面板 |
| `.highlight-box`（`.big-num`） | 大数字强调块 |
| `.slide-cover` | 封面/章节分隔（深色渐变 + `.cover-sparkle` 浮动装饰） |

## 风格设计

**配色值只有一个出处**：`<WORKSPACE>\palette.md`
本文件只保留**变量名**（接口）与**选哪一套**的判断规则，**不再抄色值**——抄一份就是埋一个分歧。

### 变量名（固定 8 个，不许改名）

`--primary` `--primary-dark` `--accent` `--accent-light` `--bg` `--card-bg` `--text` `--text-light`

换风格 = 只改这 8 个值，结构一行不动。

### 选哪一套

| 场景 | 用哪套 | 备注 |
|---|---|---|
| 汇报 / 公文 / 学习材料 | 党政红金 | 默认。金色**只做线不做字**（2.32:1） |
| 藏青米白、黑白灰单色 | 现场生成 | 先跑 `palette_check.mjs`，不达标按脚本给的值改 |
| 历史项目（生理记录类）等历史项目 | 马卡龙（仅回看） | 对比度不达标，**禁止用于新稿** |

### 落色前必做

```powershell
node "<SKILLS>\slidehtml\scripts\palette_check.mjs" --file <你的 palette> --bg "#fbf8f2"
```

正文 ≥4.5、大字/图形 ≥3.0；不达标不许上屏。给 2–3 个具体选项时也一并给实测对比度，不要只说「这个颜色好看」。

## 参考实现

完整的可直接复用的参考文件：
- 完整版（14页，五大模块分析）：`<WORKSPACE>`
- 追踪版（5页模板）：`<WORKSPACE>`（同款已部署到 `<WORKSPACE>`）

## 注意事项

- 框架代码不可删减（nav-arrows、nav-dots、slide-counter 必须存在）
- CSS 变量统一命名，切换风格只改变量值
- `.d1`~`.d6` 动画延迟必须保留
- 移动端 768px 断点
- python-pptx / python-docx 如未安装先 `pip install`
- base64 图片导致文件变大是正常现象
- HTML 文件一律自包含（CSS/JS 内嵌，无外部依赖）

---

## 交付前闸门（2026-12-13 新增，硬性）

出稿后**必须**跑这两步，不许只靠「我看过了」。判据全部是数字，不看图。

### 1. 静态检查 `scripts/lint_deck.mjs`

```powershell
node "<SKILLS>\slidehtml\scripts\lint_deck.mjs" <deck.html>            # 新稿，严格
node "<SKILLS>\slidehtml\scripts\lint_deck.mjs" <deck.html> --legacy   # 老稿体检
```

**每页必须标两个属性**（缺一即报错）：

| 属性 | 取值 |
|---|---|
| `data-layout` | `C1`–`C8`，见下表；不在白名单里 = 未登记版式 |
| `data-theme` | `light` / `dark` / `accent`；连续 3 页同主题算错 |

**8 个版式（不许再扩，扩了就等于每次重新发明）**

| ID | 用途 | ID | 用途 |
|---|---|---|---|
| C1 | 封面 | C5 | 双栏对比 |
| C2 | 章节分隔 | C6 | 横向时间线 |
| C3 | 观点大字/引用 | C7 | 数据面板 |
| C4 | 三卡要点 | C8 | 收束 |

还会拦：emoji 当图标、inline 裸 hex（必须 `var(--)`）、图片缺 `data-image-slot`、字号 <14px、导航四件套缺失。

### 2. 渲染测量 `scripts/measure_deck.mjs`

```powershell
# ① 取测量函数（内联版，不挑服务根目录）
node "<SKILLS>\slidehtml\scripts\measure_deck.mjs" --emit
# ② playwright MCP 打开 deck（起个临时静态服务，MCP 禁 file://）→ browser_evaluate 粘贴那段
# ③ 结果存 measure.json 后分析
node "<SKILLS>\slidehtml\scripts\measure_deck.mjs" --analyze measure.json
```

**阈值（超过就是错，不是感觉）**

| 指标 | 红线 |
|---|---|
| 溢出（top / bottom / scroll） | >4px 即错，按阶梯修：1–40 只微调、40–90 压间距、90–160 压标题、160+ 换版式 |
| 正文最低处 vs 导航安全线 | 不得超页面高 ×0.93（页脚类不计） |
| 底部空白 | >170px 且内容占比 <74% 报警（C1/C2/C8 豁免） |
| 标题到下个内容 | 大标题 ≥32px、局部标题 ≥14px |

> 两个脚本都是一次性写死的工具，**不要为了某份 deck 改阈值**；阈值要变就改这里一处，两边同步。
