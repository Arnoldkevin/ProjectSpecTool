# RC21 前置：主菜单导航两版静态稿（A / B）

以 RC20 成品为唯一视觉基线（纸色 `#F5F5F2`、Jade `#0F766E`、Geist / Noto Sans SC、13px 正文、标准行高 58、44px 可拖动标题栏）。
只做设计文件与截图，`app/renderer` 未改动；未构建、未发布、未 push。

## 文件

| 概念 | HTML |
| --- | --- |
| A · 标题栏下四格导航带 | `design/nav-concepts/a-top-four-cell.html` |
| B · 44px 标题栏内标签 | `design/nav-concepts/b-titlebar-tabs.html` |

两个 HTML 各自内联全部版式 CSS（自包含），仅引用仓库内 `app/renderer/fonts.css` 解决 Geist / Noto Sans SC / Geist Mono 字体。

查看状态：在文件名后加查询参数（同一 HTML 内切换，无额外 UI）：

- `?page=recent` / `?page=detail`
- `?theme=light` / `?theme=dark`
- 例：`a-top-four-cell.html?page=detail&theme=dark`

## 截图（真实 Electron 渲染，非手工拼图）

`design/nav-concepts/shots/`：

| 1280×800 | 1100×800 |
| --- | --- |
| `a-recent-light-1280.png` | `a-recent-light-1100.png` |
| `a-recent-dark-1280.png` | |
| `a-detail-light-1280.png` | |
| `b-recent-light-1280.png` | `b-recent-light-1100.png` |
| `b-recent-dark-1280.png` | |
| `b-detail-light-1280.png` | |

深色使用 `app/renderer/styles.css` 的 `[data-theme="dark"]` 令牌（含深色 Jade 变体）。
截图中的「行悬停态」由与 `:hover` 同款的 `.is-hover` 静态类呈现在「昨天」第一条（华为企业行），其余交互仍由真实 `:hover` 驱动。

## 实测

- A 导航带高度：**64.0px**（目标 64，允许 60–68）；标题栏 44.0px。
- B 标题栏保持 **44.0px**，不新增高度；三个标签总宽 **232px**。
  - 1280：标签区 `scrollWidth = clientWidth = 232`，最后一个标签右缘 366，齿轮左缘 1023，**拖动空白 657px**，无溢出。
  - 1100：标签区仍 `232 = 232`，齿轮左缘 843，**拖动空白 477px**，无溢出、无挤压。
- 8 个状态均无页面横向溢出；详情 8 个 chips 单行；详情工程表无横向滚动。
- 字体实际加载：Geist ✓ / Noto Sans SC ✓（48 个分片）/ Geist Mono ✓，`document.fonts.status = loaded`。
- 自查（DOM 审计）：侧栏 / 左侧导航 / 左侧竖条 / `.ph-sub` 副标题 / 路径行 / 设置抽屉 / 检查器 DOM 均为 **0**；全部关键文本节点无裁切（`scrollWidth <= clientWidth`），导航带内序号/页名/摘要无重叠。

## 取舍

### A · 四格导航带

- 信息密度最高：每格「01 / 页名 / 一行实时摘要」，不打开页面也能看到今天 5 条、8 个项目 3 个缺目录、当前项目名。
- 激活态用浅 Jade 底 + 底部 2px Jade 线 + 页名转 Jade 深色，不用全黑反白块；格间 1px 分隔线，hover 为底色微变 + 1px 细边框。
- 代价：固定多占 64px 垂直空间；三格等分在窄窗口下摘要会省略（1100 仍完整，见截图）。
- 顺序取「01 最近改动 / 02 全部项目 / 03 项目详情」，与 RC20 侧栏和 B 版一致；摘要文案按此顺序映射。

### B · 标题栏标签

- 零高度成本：标签直接放进 44px 标题栏，内容区比 A 多 64px；1100 窄窗仍不挤，标签右侧留出 477px 拖动空白。
- 激活标签选「纸色底 + 1px 边框」而非 Jade 下划线：RC20 现有控件（`.seg` 选中胶囊、`.choice` 按下态）都是浅底填充 + 描边/阴影语言，全站没有下划线式控件，前者更像现版控件。
- 代价：标签只能放页名，不能带实时摘要；信息量低于 A。
- B 未保留独立版本文本（`v3.0.0-rc.20`），以保证右侧严格按「齿轮 → 更新胶囊 → 窗口按钮」排列、标题栏不拥挤；实现时版本可并入品牌区或「设置 → 关于」。

## 复现

```bash
node design/nav-concepts/tools/build.js
./app/node_modules/.bin/electron design/nav-concepts/tools/capture.js
```

- 生成器：`design/nav-concepts/tools/build.js`（两个 HTML 共用 RC20 令牌与页面结构，仅导航不同）。
- 截图器：`design/nav-concepts/tools/capture.js`（workspace 内 Electron，`force-device-scale-factor=1`，`capturePage` 输出精确 1280×800 / 1100×800）。
- 截图指标：`design/nav-concepts/tools/capture-metrics.json`。
- 依赖全部来自 `app/node_modules`，未安装新依赖、未改系统。

---

# 第二轮：A2 工作台顶栏 / C 项目栏

针对第一轮「两版都差点意思」的反馈：不动 RC20 视觉令牌，重做信息层级与工作流。
诊断：A 只是把三个入口搬了位置，顶部仍在重复页名，三格空、摘要只是灰字摆设；B 标签太轻，放不下信息。
第二轮两版都按「有设计、有活干」处理：A2 让导航带本身承担页名与状态，C 让左栏变成随时可切项目的项目栏。

仍只做设计文件与截图：`app/renderer` 未改动；未构建、未发布、未 push。

## 文件

| 概念 | HTML | 说明 |
| --- | --- | --- |
| A2 · 工作台顶栏 | `design/nav-concepts/a2-workbench-top.html` | 68px 三格 × 三层信息 + 右侧 64px 齿轮格；内容区不再重复页名 |
| C · 项目栏 | `design/nav-concepts/c-project-rail.html` | 248px 左栏：三导航 + 8 个项目快速切换；主内容保持 RC20 |

查看参数（同一 HTML 内切换）：

- `?page=recent` / `?page=detail`
- `?theme=light` / `?theme=dark`
- A2 对比用：`?active=recent|all|detail`（强制哪一格激活）、`?navstyle=split`（备选激活态）、`?hover=recent|all|detail`（摘要悬停演示）

## 截图（真实 Electron 渲染，非手工拼图）

`design/nav-concepts/shots/`：

### 交付

| A2 | C |
| --- | --- |
| `a2-recent-light-1280.png` | `c-recent-light-1280.png` |
| `a2-detail-light-1280.png` | `c-detail-light-1280.png` |
| `a2-recent-dark-1280.png` | `c-recent-dark-1280.png` |
| `a2-recent-light-1100.png` | `c-recent-light-1100.png` |

### 对比 / 自查补充

- `a2-all-active-light-1280.png` — 全部项目格激活（与 recent / detail 激活对比）
- `a2-all-from-detail-light-1280.png` — 详情页内容 + 全部项目格激活（跨页对比）
- `a2-recent-split-light-1280.png` / `a2-recent-split-dark-1280.png` — 备选激活态「墨黑仅页名区 + 下方 Jade 2px 线」
- `a2-hover-summary-light-1280.png` — 「全部项目」摘要 hover：下划线 + 箭头，说明摘要可操作
- `a2-detail-dark-1280.png` — 详情深色自查
- `c-detail-dark-1280.png` — 项目栏详情深色自查
- `c-nav-detail-active-light-1280.png` — 项目栏「项目详情」选中态对比

## A2 实测

- 导航带高度：**68.0px**（目标 68，在允许的 64–72 内取值）；标题栏保持 **44.0px** 可拖动；导航格内容高 67px（导航带含 1px 下边框）。
- 三格宽度（1280）：**405.3px**；1100：**345.3px**；右侧齿轮格固定 64px。
- 三层信息：序号 **9.5px** mono（弱化）、页名 **17px / 650**、摘要 **11.5px**；三格无重叠、无裁切。
- 摘要状态化：最近改动「● 今天 **5 条** · 共 279 个工程」（Jade 强调）；全部项目「8 个项目 · **3 个缺目录**」（琥珀）；项目详情「当前 P2026-018 · 品牌片头_春季战役」。
- 摘要可操作感：hover 时下划线 + 右侧箭头浮现（见 `a2-hover-summary-light-1280.png`），静态稿不接功能。
- **激活态最终选择：墨黑整块反白**。激活格底色 `#17181C`、文字 `#F5F5F2`、摘要 62% 纸色、序号 48% 纸色；hover 提亮为 `#24262B` + 1px 内描边。recent / all / detail 三种激活位置都出图对比，三格均成立。
  - 备选「墨黑仅页名区 + 下方 Jade 2px 线」也实现并截图（`?navstyle=split`）。不选原因：激活格失去块面重量，导航带又退回「三个标签」；黑色页名胶囊与 Jade 线同时出现，两个信号互相稀释。整块反白更接近要求的「v7 那种底气」。
- 深色：`--ink` 翻转为 `#ECEEF1`，激活格成为浅色块、文字用深色 `--paper`，仍保持「墨黑反白」的语义；见 `a2-recent-dark-1280.png`。
- 内容区：导航带已承担页名，最近改动不再出现 `ph-title`；「当前项目 chip + 搜索 + 软件筛选 + 只看当前项目 + 重新扫描 + 分组」合并为一层工具条。首行 top **234.6px**，第一轮 A 为 **278.6px**，提前 **44px（约 0.76 行）**；1280 首屏第 9 条露出大部分。
- 1100：工具条仍单行（≤1180 时隐藏「当前项目」前缀与「分组」label，搜索框 220px），无换行、无横向溢出；三格摘要无裁切。

## C 实测

- 项目栏宽度：**248px**（允许 240–256）；项目行高 **46px**（8 行全部可见，列表可滚动）；导航项 34px；设置入口 34px。
- 项目行：状态点（进行中 Jade / 待审 琥珀 / 已交付 灰）+ mono 编号 + 13px/600 项目名（省略）+ 缺目录琥珀警示三角；当前项目行浅 Jade 底（`#E4F0ED`）+ 实心 Jade「当前」徽标，**无左侧竖条**。
- 主内容完全保持 RC20：最近改动仍有页头大标题；详情页 8 个 chips 单行（高 20.6px）；内容宽 1280 下 1032px、1100 下 852px。
- 首行 top **214.6px**，1280 首屏 9 条完整工程（比 A2 多一条，因为没有顶部导航带）。
- 1100：无横向溢出；页头、工具条均单行；表格与详情 chips 正常。

## 自查（DOM 审计，16 张截图）

- 左侧竖条：`border-left > 0` 的导航项 / 项目行 = **0**（A2、C 全部状态）。
- 解释性副标题 `.ph-sub` = **0**；路径行 `.side-root` = **0**；设置抽屉 = **0**。
- 文字裁切（`scrollWidth > clientWidth`）：全部关键文本 **0**；A2 导航三格序号 / 页名 / 摘要无重叠；详情 8 chips 单行。
- 页面横向溢出：16 张截图全部 **false**。
- 字体：Geist ✓ / Noto Sans SC ✓ / Geist Mono ✓，`document.fonts.status = loaded`。
- 浅色与深色均已打开检查（截图见上）。
- `app/renderer` 未改动；未构建、未发布、未 push。

## 取舍与说明

- A2 的黑色激活块在深色下会翻成浅色块，是 token 语义的正确结果；若觉得深色下过亮，可只对深色退回「raised + Jade 底线」，但浅色主方案建议保留整块反白。
- C 的项目栏与「全部项目」页在概念上都列项目：按要求未绘制全部项目页，截图无法呈现两处冲突。当前取舍是左栏只保留编号 / 项目名 / 状态 / 缺目录警示，行高 46px、信息量低于全部项目页；两处都用 Jade 表示当前项目，快速切换语义一致。
- C 详情页顶部仍保留 RC20 的「切换项目」下拉，与左栏快速切换有功能重叠；本轮按「主内容完全 RC20」保留，实现时可评估是否合并。
- 第一轮文件 `a-top-four-cell.html` / `b-titlebar-tabs.html` 及旧截图保留，未覆盖。

## 复现（第二轮）

```bash
node design/nav-concepts/tools/build2.js
./app/node_modules/.bin/electron design/nav-concepts/tools/capture2.js
```

- 生成器：`tools/build2.js`；截图器：`tools/capture2.js`；指标：`tools/capture-metrics-2.json`；补充测量脚本：`tools/measure2.js`。
- 依赖仍全部来自 `app/node_modules`，未安装新依赖。
