# 致谢与第三方说明（ACKNOWLEDGEMENTS）

本仓库的代码除特别注明外均为原创（MIT，见 LICENSE）。以下项目影响过设计或在使用链路中被间接调用，**均不随本仓库分发**。

## 1. guizang-ppt-skill（AGPL-3.0）

- 仓库：https://github.com/op7418/guizang-ppt-skill
- 许可：**AGPL-3.0**
- 关系：**只借鉴设计思想，未复制任何代码或模板文件**。具体借鉴点：
  - 版式白名单 + `data-layout` 标记（本仓库砍到 8 个，C1–C8）；
  - 渲染后的定量测量思路（溢出 / 底部空白 / 导航安全线 / 标题间距）；
  - 溢出修正阶梯（1–40 / 40–90 / 90–160 / 160+）；
  - 主题只能从受约束的集合里选、按对比度校验的做法。
- 说明：阈值、判定规则、实现代码均为独立编写（`tools/lint_deck.mjs`、`tools/measure_deck.mjs`、`tools/palette_check.mjs`）。
- **注意**：如果今后要把该项目的模板、版式骨架或 CSS 搬进本仓库，本仓库必须整体改为 AGPL-3.0 —— 请不要在未改许可的情况下混入其文件。

## 2. slidemuse（MIT）

- 作者：风清云影（Copyright (c) 2026）
- 许可：MIT
- 关系：本仓库**不分发**其任何代码。`docs/SKILL-image-to-editable.md` 仅在操作说明里提到它的 `editppt` 编排器；需要时可另行安装，按其 MIT 许可使用。

## 3. LaMa（图像修复模型）

- 关系：`tools/clean_bg.py` 支持 `--backend lama`，通过 `onnxruntime` 调用 ONNX 模型。
- **模型权重不随仓库分发**（体积与许可原因），请自行获取并按原项目许可使用。无模型时可用 `--backend opencv` 或 `--backend interp`。

## 4. PaddleOCR（服务）

- 关系：图片型 PPT 还原流程中可选地用其服务生成文字提示。仓库内**不含任何密钥**；使用时请通过官方渠道申请 token，并放在环境变量或本地配置里，不要提交进版本库。

## 5. 字体

- 文档示例使用宋体 / 仿宋 / 黑体等系统字体，不分发字体文件。商用字体请自行取得授权。

---

如果你发现本仓库有内容侵犯了你的权益，请开 issue，会立即处理。
