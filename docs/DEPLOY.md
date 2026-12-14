# 新电脑部署流程（预测流）

> 目标：从一台**空机器**到 `node tools/ppt_doctor.mjs` 全绿。
> 文中体积都是实测值（2026-12-14 取自 npm/PyPI 官方分发包与仓库本体），时间按带宽换算，**不含安装程序自身耗时**。

## 0. 先选档位（决定下载量）

| 档位 | 能干什么 | 额外下载 | 合计 | 10 Mbps | 50 Mbps | 100 Mbps |
|---|---|---|---:|---:|---:|---:|
| **A 最小** | pptx 检查、HTML lint、配色、自检 | — | **≈ 73 MB** | ~1 min | ~15 s | ~8 s |
| **B 标准**（推荐） | A + 图片抹字（`clean_bg.py`） | 依赖 74 MB + 模型 198 MB | **≈ 345 MB** | ~4.6 min | ~55 s | ~28 s |
| **C 全量** | B + 渲染测量一步跑（`measure --run`） | Playwright + Chromium ≈ 135 MB | **≈ 480 MB** | ~6.7 min | ~80 s | ~40 s |

安装程序本身还要花 2–4 分钟（Node/Python 各点几下），这部分与带宽无关。

## 1. 下载清单（实测体积）

| 项目 | 版本/来源 | 体积 |
|---|---|---|
| Node.js LTS | `node-v26.15.0-x64.msi`（官网 LTS） | **34.9 MB** |
| Python | `python-3.12.10-amd64.exe` | **25.7 MB** |
| 本仓库 | GitHub zip / clone | **0.2 MB** |
| `python-pptx` 及其依赖 | pptx 0.5 + lxml 3.9 + Pillow 6.9 + XlsxWriter 0.2 + typing-extensions 0.1 | **≈ 11.6 MB** |
| `numpy` | 2.5.x win_amd64 wheel | **12.0 MB** |
| `onnxruntime` | 1.32.x win_amd64 wheel | **15.9 MB** |
| `opencv-python-headless` | 5.1.x wheel（可选，`--backend opencv`） | **45.6 MB** |
| LaMa ONNX 模型 | `lama_fp32.onnx`（**不随仓库分发**） | **198.4 MB** |
| Playwright + Chromium | 包本体 4.9 MB（unpacked）+ Chromium ≈ 130 MB | **≈ 135 MB** |

> Git 不是必需：不装 git 就用 GitHub 的 **Code → Download ZIP**（仓库本体只有 0.2 MB）。

## 2. 分步流程（每步都有「通过标志」）

### S1 装 Node（必选，34.9 MB）

```powershell
winget install --id OpenJS.NodeJS.LTS --accept-source-agreements
```

通过标志：新开一个终端，`node -v` 输出 `v20+`（本仓库 `engines: node >= 18`）。

### S2 装 Python（必选，25.7 MB）

```powershell
winget install --id Python.Python.3.12 --accept-source-agreements
```

通过标志：`python -c "import sys; print(sys.version)"` 能输出 3.9+。
（安装时勾选 **Add python.exe to PATH**，否则后一步会找不到。）

### S3 取仓库（必选，0.2 MB）

```powershell
git clone https://github.com/Cloudbreak-Dawn/CDL-PPT.git
cd CDL-PPT
```

没有 git 就在仓库页点 **Code → Download ZIP** 解压。
通过标志：目录里有 `tools/ppt_doctor.mjs`。

### S4 装 Python 依赖（必选，≈ 11.5 MB）

```powershell
python -m pip install -r requirements.txt
```

通过标志：`python -c "import pptx; print(pptx.__version__)"` 有版本号。

### S5 第一次自检（0 下载）

```powershell
node tools/ppt_doctor.mjs
```

通过标志：**8 项全绿**，退出码 0。此时已经可以干活（pptx 检查 + HTML lint + 配色）。

### S6 抹字能力（B 档，74 MB 依赖 + 198 MB 模型）

```powershell
python -m pip install -r requirements-clean-bg.txt
# 把 lama_fp32.onnx 放到任意位置，然后：
$env:LAMA_MODEL = "D:\models\lama_fp32.onnx"
python tools/clean_bg.py --help
```

通过标志：`clean_bg.py --help` 正常打印用法（缺依赖时会给一句 `pip install ...` 的提示，而不是 traceback）。
模型来源：LaMa 官方仓库导出的 ONNX（fp32, 512×512 输入）。**许可与体积原因不随仓库分发。**

### S7 渲染测量一步跑（C 档，≈ 135 MB）

```powershell
npm i -D playwright
npx playwright install chromium
node tools/measure_deck.mjs --run path/to/deck.html
```

通过标志：输出每页的溢出/底部空白/标题间距表格。
不装也行：用默认两步法 `--emit` → 浏览器 console 粘贴 → `--analyze measure.json`。

### S8 复跑自检

```powershell
node tools/ppt_doctor.mjs
```

通过标志：仍 8 项全绿（装新东西不该把工具链弄坏）。

## 3. 其他系统

| 系统 | Node | Python | 备注 |
|---|---|---|---|
| macOS | `brew install node` | `brew install python@3.12` | 无仿宋/宋体，`build_mixed.py` 会走字体回退，观感需实机确认 |
| Ubuntu/Debian | `sudo apt install nodejs npm` | `sudo apt install python3 python3-pip` | CI 已在 ubuntu-latest 上跑通同一套自检 |

## 4. 离线部署（不能上外网时）

按这个顺序拷进 U 盘，体积同上：

1. `node-v26.x-x64.msi`、`python-3.12.x-amd64.exe`；
2. 仓库 zip；
3. `pip download -r requirements.txt -d wheels`（在有网机器上执行，把 `wheels/` 整个带走）；
4. 目标机 `python -m pip install --no-index --find-links wheels -r requirements.txt`；
5. 需要抹字再拷 `requirements-clean-bg` 的 wheels + `lama_fp32.onnx`。

## 5. 常见失败与判断

| 现象 | 真因 | 处理 |
|---|---|---|
| `D7 pptx_check.py 可编译` 红 | PATH 里没有能 `import pptx` 的 python | 重装勾 PATH，或 `set PPT_PYTHON=C:\path\python.exe` |
| `D1 工具链就位` 红 | 不在仓库根目录跑，或 `tools/` 缺文件 | `cd` 到仓库根；确认 5 个脚本都在 `tools/` |
| `clean_bg.py` 报缺模块 | 没装 B 档依赖 | `pip install -r requirements-clean-bg.txt` |
| 中文路径下脚本读不到文件 | 历史坑：`URL.pathname` 会百分号编码 | 已修（用 `fileURLToPath`），若报错说明拿到的是旧版本 |
| 控制台中文乱码 | Windows GBK 控制台 | `[Console]::OutputEncoding=[Text.Encoding]::UTF8`，脚本内部已转 UTF-8 |

## 6. 验收清单（全绿才算部署完成）

```
□ node -v            ≥ v18
□ python -c "import pptx"   有版本号
□ node tools/ppt_doctor.mjs  8 项全绿
□ （B 档）clean_bg.py --help 正常
□ （C 档）measure_deck --run 能出表格
```
