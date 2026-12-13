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
