# 项目规范助手 v3.0.0-rc.6 交付报告

> 基线：`2d4d4b2` 的一行一条列表样式；RC5 的卡片化最近改动已回退。
> 版本：`3.0.0-rc.6`；本地提交，不 push、不发布。
> 截图目录：`screenshots/v3.0-rc6/`

## 逐项对应

### 一、引导（重做）

1. **全窗口遮罩 + 居中卡片**：`#ob-layer.ob-overlay` 固定覆盖整个窗口（`position:fixed; inset:0`），半透明底色 `rgba(12,18,32,.46)` + `backdrop-filter: blur(5px)`；中间一张 720px 卡片，一次只显示一步；`main` 设置 `inert`，主界面不可操作。截图：`01-onboarding-1-welcome.png`。
2. **底部控件**：底部左侧「跳过引导」、中间 4 个步骤点（当前步高亮、已完成打勾）、右侧「上一步 / 下一步 / 进入主界面」；右上角关闭按钮等同跳过。截图：`02-onboarding-2-root.png`、`03-onboarding-3-choice.png`、`04-onboarding-4-done.png`。
3. **四步内容保持**：欢迎（软件做什么）/ 选择项目根目录 / 开始使用（加载示例或使用现有目录）/ 完成。
4. **老用户升级也弹**：沿用 `onboardingCompleted` 规则；配置里已有 `projectsRoot`、`firstRunCompleted=true` 但没有 `onboardingCompleted` 时，第一次启动仍弹出。老用户升级 E2E 7/7 通过。
5. **不再有左侧四步菜单**：引导 DOM 中已移除 `.ob-side` / `.ob-steps`；引导期间 `#app.is-onboarding .tb-nav { display:none }`，顶部导航不显示。RC6 截图验收明确检查 `.ob-side, .ob-steps` 不存在、`.tb-nav` 不显示。

### 二、最近改动列表（回到行样式）

6. **行不是卡片**：以 `2d4d4b2` 的列表为准，`.erow` 圆角 `0px`、无背景块、无阴影、无卡片间距，行与行之间仅 `border-bottom: 1px solid var(--line-soft)`；实测 `border-radius: 0px`、`margin-bottom: 0px`、`box-shadow: none`、上下边框 `0px / 1px`。
7. **行内布局**：左标记固定 76px；中工程名 + 下一行灰色小字备注；右侧项目名（项目色点 + 固定项目色）+ 类型（AE/C4D/BL/PR）+ 时间。DOM 检查确认 `.pchip` 位于 `.erow-side`，`.erow-main` 内不再有项目名。
8. **间距**：每行上下 `padding: 14px`，内容垂直居中；实测 `padding-top: 14px / padding-bottom: 14px`。
9. **标题明显**：工程名 `16px / 600 / #0e1420`；备注 `12px` 灰色 `rgb(122,132,148)`。实测通过。截图：`05-recent-rows.png`。

### 三、时间分组（照 V14 骨架）

10. **分组标题**：大号粗体「今天/昨天/本周/更早」（`20px / 750`）+ 右侧数量 + 下方 1px 细分隔线，`position: sticky; top: 0` 滚动吸顶；无圆角、无阴影、无背景块（底色仅跟随页面背景用于遮挡滚动内容）。截图：`06-recent-two-groups.png`（同时可见「今天」「昨天」两个分组标题）。
11. **四处统一**：最近改动、全部项目、项目详情-工程、项目详情-产出都调用同一个 `groupHeadHtml()`，实测四处均渲染 `.gh` / `.gh-t` / `.gh-line`。

### 四、全部项目

12. **项目卡片保留**：8 张卡片、当前激活蓝框 + 角标保留；分组标题换成第三部分同一套。截图：`09-all-projects.png`。实测 8 张卡片、4 个分组标题、至少 1 个当前激活标识。

### 五、其它

13. **项目详情行样式**：工程行与产出行均改为分隔线行样式，使用同一套分组标题；工程行的项目名在右侧，不再出现在工程名下面。截图：`07-detail-eng.png`、`08-detail-outputs.png`。实测行圆角 `0px`、底边框 `1px`、工程行 `padding-top: 14px`、项目名在 `.erow-side`。
14. **RC5 已通过功能未破坏**：产出分类点选、检查器拖宽/记忆/双击恢复、设置 5 个分项、插件分块部署、自动更新均通过全量 E2E 回归。
15. **E2E 全回归 + 新截图**：见下方测试数字与截图清单；截图使用 `D:\ProjectSpecTool\DemoProjects` 的 8 个干净示例项目，不含测试造数据文件、测试重定向横幅或 Temp 路径。
16. **版本与安装包**：`3.0.0-rc.6`，已打 NSIS 安装包但未发布：
    - 路径：`D:\orca\workspaces\ProjectSpecTool\v3.0-app\dist\ProjectSpecTool_v3.0_RC6_Setup.exe`
    - 大小：`79,524,588` 字节（约 75.84 MiB）
    - SHA-256：`348301e461c15ad878adf4211f9ca8b33b1908eb3d79e18c5006df4c804ae9fa`

## 测试数字

| 测试 | 结果 |
| --- | --- |
| RC2 全量 E2E · 写入 | 43/43 PASS |
| RC2 全量 E2E · 首次引导 | 76/76 PASS |
| RC2 全量 E2E · 空目录首次启动 | 45/45 PASS |
| RC2 全量 E2E · 老用户升级 | 7/7 PASS |
| 插件部署 E2E | 47/47 PASS |
| 自动更新 E2E | unreachable 19/19、uptodate 18/18、available 21/21，共 58/58 PASS |
| RC6 截图与结构验收 | 49/49 PASS |
| **合计** | **325/325 PASS** |

RC2 四场景运行前后真实项目目录 `D:\Project\2026`（28,189 个文件）与真实插件文件（9 个）均无变化；插件测试重定向目录为空；空目录保持为空。

## 截图清单（`screenshots/v3.0-rc6/`）

- `01-onboarding-1-welcome.png` — 引导第 1 步（欢迎）
- `02-onboarding-2-root.png` — 引导第 2 步（选择项目根目录）
- `03-onboarding-3-choice.png` — 引导第 3 步（示例项目 / 自有目录）
- `04-onboarding-4-done.png` — 引导第 4 步（完成）
- `05-recent-rows.png` — 最近改动整页行样式
- `06-recent-two-groups.png` — 最近改动同时可见「今天」「昨天」两个分组标题
- `07-detail-eng.png` — 项目详情-工程
- `08-detail-outputs.png` — 项目详情-产出
- `09-all-projects.png` — 全部项目（卡片保留、统一分组标题）
- `10-inspector.png` — 检查器（选中标记 + 拖拽分隔条）
- `rc6-shots-report.json` / `rc6-shots-summary.json` — 49 项截图验收明细与汇总

## 结论

最近改动现在是**行样式不是卡片**，**项目名在右侧**，**分组标题按 V14 骨架**（大号粗体 + 数量 + 下方细分隔线 + 滚动吸顶，不做卡片/背景块）；引导为**全窗口遮罩 + 居中卡片、一次一步**，不再有左侧四步菜单。
