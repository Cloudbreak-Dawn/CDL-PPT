# CDL-PPT

[![doctor](https://github.com/Cloudbreak-Dawn/CDL-PPT/actions/workflows/doctor.yml/badge.svg)](https://github.com/Cloudbreak-Dawn/CDL-PPT/actions/workflows/doctor.yml)

**把做 PPT 的经验固化成几条命令，交付前跑一遍，少返工。**

## 它解决什么问题

做完一份 PPT，最怕临门一脚发现：

- 正文字太小，投屏后看不清；
- 标题太长，一行只放得下一两个字；
- 内容压到页面最底部，被翻页圆点挡住；
- 深色底配深色字，自己屏幕上看得见，投影上糊成一片；
- 交出去才发现整页是张图，对方改不了字。

这些都不是"审美问题"，全都是**能算出来的数字**。这个项目就是把这些数字写成检查，跑一遍就知道哪页要改。

## 怎么开始

```bash
git clone https://github.com/Cloudbreak-Dawn/CDL-PPT.git
cd CDL-PPT
python -m pip install -r requirements.txt
node tools/ppt_doctor.mjs
```

最后一条命令会自检 8 项，**全绿就说明装好了**，可以开始用。装不上或换新电脑，看 [docs/DEPLOY.md](docs/DEPLOY.md)（三档体积、分步命令）。

日常就三条命令：

```bash
node tools/lint_deck.mjs deck.html          # HTML 幻灯片：版式、字号、颜色有没有乱来
python tools/pptx_check.py deck.pptx        # PPT 文件：有没有空页、越界、字太小、整页是图
node tools/palette_check.mjs --file 配色.md  # 配色：文字和底色对比度够不够
```

## 里面其实是三块东西

**一、内容规范化**
先定一句话结论，再搭叙事链，最后才排页面。配套 8 个固定版式（封面 / 章节 / 观点 / 三卡 / 对比 / 时间线 / 数据 / 收束），避免每次重新发明结构。细则见 [docs/SKILL-narrative.md](docs/SKILL-narrative.md) 和 [docs/SKILL-ppt.md](docs/SKILL-ppt.md)。

**二、验收闸门**
就是上面那三条命令，外加一条"渲染后实测"——量出这页到底溢出多少像素、底部空了多少、标题离正文多近：`node tools/measure_deck.mjs`。阈值和修法写在 [docs/WORKFLOW.md](docs/WORKFLOW.md)，踩过的坑在 [docs/PITFALLS.md](docs/PITFALLS.md)。

**三、图片转可编辑**
整页是图片的 PPT（比如别人发来的成品），用 `slidemuse` 的 editppt 流水线拆成原生文字：先用 LaMa 把底图上的字抹掉，再按原位置叠上可编辑文本框。抹字工具是 `tools/clean_bg.py`，操作说明在 [docs/SKILL-image-to-editable.md](docs/SKILL-image-to-editable.md)。

> 抹字要额外装 `numpy / pillow / onnxruntime`，还要自备 LaMa 模型（约 200 MB，不随仓库分发）。只用前两块的话不用装这些。

## 它不是什么

- 不是排版软件，不生成设计稿——它只告诉你"哪页有问题"；
- 不联网、不上传你的文件，全部在本机跑；
- 没有 AI 生图，图该你自己准备。

## 它是怎么来的

不是从零发明：内容部分来自自己的汇报流程沉淀；验收阈值参考了开源项目 [guizang-ppt-skill](https://github.com/op7418/guizang-ppt-skill) 的思路（**只借鉴方法，没有复制代码**，它是 AGPL-3.0，本项目是 MIT）；图片转可编辑借用 `slidemuse`（MIT，作者风清云影）的编排能力。出处与许可边界见 [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)。

## 已知限制

1. `pptx_check.py` 只看文件结构（字号、位置、长度），**不能替代导出图片后亲眼检查**——文字实际怎么换行、有没有遮挡，还得看一眼。
2. "渲染后实测"要开浏览器，没装 Playwright 时走"复制一段代码到浏览器控制台"的两步法。
3. 字体用的是系统宋体/仿宋，macOS/Linux 上会回退，观感需要实机确认。

## 许可

MIT © 2026 Cloudbreak-Dawn。第三方出处见 [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)。
