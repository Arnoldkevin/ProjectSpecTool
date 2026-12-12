# 项目规范助手 · 界面原型 v4

按 GitHub 上最新的 `v3.0.0-rc.7`（commit `614c2fa`，分支 `feat/v3.0-app`）的真实信息架构重做，
视觉仍用之前那套纸白 + 玉青的令牌，没有换成别的风格。

> 说明：GitHub 目前最新的 tag / Release 是 **v3.0.0-rc.7**，没有 rc.8；
> 如果 rc.8 在你本地或别的仓库，给我 tag / commit，我再对齐。

直接用浏览器打开 `index.html`，下面列的东西都能点。

## 相对上一版原型的变化

- **外壳**：240px 侧边栏，导航四项「最近改动 / 全部项目 / 项目详情 / 设置」；标题栏中间是搜索入口（`Ctrl K`），右侧版本号与更新提示；侧栏底部显示当前项目根目录与可访问状态。
- **最近改动**：页头合并了统计（条改动 / 主工程 / 重点 / 测试）与「重新扫描」；列表加回表头列（标记 / 工程 / 项目 / 类型 / 修改时间）；时间分组带说明。
- **全部项目**：按今天 / 昨天 / 本周 / 更早分组；新增客户列；底部状态条显示当前激活项目；列表 / 卡片两种模式都按时间分组。
- **项目详情**：从下钻页改成一级页面；没有选中项目时是空状态；页头可以下拉切换项目、打开项目目录；工程类型筛选带数量；产出按 DRAFT / REVIEW / FINAL / POSTER 分类；结构页保留统计与逐目录状态。
- **设置**：改为 5 节（项目根目录 / 默认值 / 软件与插件 / 规则模板 / 关于），当前激活项目并入项目列表的状态条。
- **首次引导**：改成覆盖整个窗口的卡片层，主界面照常渲染但不可操作；四步、可跳过。
- **检查器**：右侧宽度可拖动（320–560px），双击分隔条恢复 380px。

## 能点的东西

**最近改动**
- 搜索（工程名 / 路径 / 备注）、按 AE / C4D / BL / PR 筛选、「只看当前项目」
- 点一行 → 右侧展开工程检查器；点行里的项目徽章 → 进入该项目详情
- 双击一行 → 用对应软件打开工程（原型里是提示）
- 键盘 ↑↓ 切换、回车打开、Esc 收起检查器；`Ctrl K` 聚焦搜索

**工程检查器**
- 打开工程 / 打开所在文件夹
- 标记：主工程 / 重点 / 测试，再点一次取消，列表里的标记同步变
- 备注：失焦或 Ctrl+Enter 保存，列表里的备注首行同步更新
- 工程改名：输入内容名即时预览 `_v09` 新文件名，确认后写回列表
- 完整路径、复制、所在目录 / 工程类型 / 所属项目（可点进详情）
- 拖动左侧分隔条调整宽度，双击恢复

**全部项目**
- 列表 / 卡片两种模式，搜索编号 / 项目名 / 路径
- 行或卡片进入项目详情；行双击打开项目目录（原型里是提示）
- 状态条显示当前激活项目与项目 / 工程总数

**项目详情**
- 页头：工程 / 产出 / 标准目录三个计数，主 / 重 / 测统计，最后改动与工程占用
- 切换项目下拉、打开项目目录、路径复制
- 工程：类型筛选（带数量）、搜索、标记、所在目录、大小；点一行出检查器
- 产出：全部 / DRAFT / REVIEW / FINAL / POSTER 分类，文件名、用途、修改时间、大小，逐行打开 / 在文件夹中显示
- 结构：12 个标准目录逐条检查，正常 / 空 / 缺失，缺的标红并汇总「缺 N 个」
- 没有选中项目时显示空状态，可直接去全部项目

**设置（五节都实现了）**
- 项目根目录：当前路径、存在状态、更改目录、重新扫描、加载示例项目（带「已存在 → 覆盖」确认）、配置文件定位、命名规则
- 默认值：默认制作人、默认分辨率、保存
- 软件与插件：AE / C4D / Blender 检测、部署状态、目标路径、重新部署、部署记录
- 规则模板：只读展示 9 项规则 + 标准目录树
- 关于：检查更新 → 发现新版本 → 下载进度 → 下载完成；重新查看引导

**首次启动引导**
- 四步：欢迎 / 项目根目录 / 开始使用 / 完成
- 从「设置 → 关于 → 重新查看引导」进入，或直接开 `index.html?view=onboarding`

## 直达某一页

```
index.html?view=recent
index.html?view=all              列表
index.html?view=all&mode=cards   卡片
index.html?view=detail           当前项目
index.html?view=detail&proj=PRJ-2026-011&sel=1
index.html?view=detail-out       产出
index.html?view=detail-struct    结构
index.html?view=detail-empty     未选项目
index.html?view=settings-root | settings-defaults | settings-plugins
index.html?view=settings-rules | settings-about
index.html?view=onboarding&step=1 … 4
```

## 截图

| 文件 | 页面 |
| --- | --- |
| `shots/1-最近改动.png` | 今天/昨天/本周/更早分组，表头列与统计；右栏是工程检查器 |
| `shots/2-全部项目-列表.png` | 编号 / 项目名 / 客户 / 工程 / 主·重 / 最后改动 / 状态 |
| `shots/3-全部项目-卡片.png` | 同一批项目按时间分组的卡片视图 |
| `shots/4-项目详情-工程.png` | 页头统计、切换项目、类型筛选、工程列表 + 检查器 |
| `shots/5-项目详情-产出.png` | DRAFT / REVIEW / FINAL / POSTER 分类与逐行操作 |
| `shots/6-项目详情-结构.png` | 12 个标准目录逐条检查，缺 1 个标红 |
| `shots/7-设置-项目根目录.png` | 当前路径、配置文件、命名规则、示例项目 |
| `shots/8-设置-默认值.png` | 默认制作人 / 分辨率 |
| `shots/9-设置-软件与插件.png` | AE / C4D / Blender 部署状态与记录 |
| `shots/10-设置-规则模板.png` | 只读规则 9 项 + 标准目录树 |
| `shots/11-设置-关于.png` | 版本、更新源、检查与「下载并安装」 |
| `shots/12-项目详情-未选项目.png` | 项目详情空状态 |
| `shots/13-引导-欢迎.png` | 首次启动第 1 步（覆盖层） |
| `shots/14-引导-根目录.png` | 第 2 步，选择根目录与命名规则 |
| `shots/15-引导-开始.png` | 第 3 步，示例项目 / 自有目录 |
| `shots/16-引导-完成.png` | 第 4 步，汇总后进入主界面 |

## 与 rc.7 代码的对应

| 原型里的东西 | rc.7 里的出处 |
| --- | --- |
| 240px 侧边栏 + 四项导航 | `index.html` 的 `.sidebar` 与 `#tb-nav` |
| 标题栏搜索入口、`Ctrl K` | `#tb-search`、`focusPageSearch()` |
| 标题栏更新提示 | `#tb-update`、`renderUpdateBadge()` |
| 侧栏的根目录与状态 | `renderSidebar()` |
| 最近改动页头统计、重新扫描 | `renderRecent()` 的 `.pagehead` |
| 时间分组与分组说明 | `groupedRecent()`、`groupKeyOf()`、`groupHint()` |
| 最近改动的表头 | `renderRecent()` 的 `.thead-er` |
| 检查器拖动宽度 | `S.inspWidth`、`.insp-split`、`setInspectorDomWidth()` |
| 全部项目按时间分组 | `wallGroups()`、`wallGroupHint()` |
| 全部项目的客户列与状态条 | `wallRowHtml()`、`renderWall()` 的 `.statusbar` |
| 项目详情是导航页，未选项目有空状态 | `openDetailPage()`、`renderDetailEmpty()` |
| 项目详情切换项目 | `#detail-proj-switch`、`openProjectDetail()` |
| 工程类型筛选与数量 | `engFilterHtml()`、`engTypeCounts()` |
| 产出分类 | `OUT_CATS`、`categoryForOutput()`、`viewOut()` |
| 结构统计与逐目录状态 | `viewStruct()` |
| 设置五节 | `SET_SECTIONS` |
| 关于页的更新状态、下载进度 | `settingsAboutHtml()`、`updateStatusLine()` |
| 覆盖式引导与「重新查看引导」 | `.ob-overlay`、`renderOnboarding()`、`openOnboarding()` |
| 备注 / 标记 / 改名 | `saveNoteFrom()`、`toggleMark()`、`renamePanelHtml()` |
| 空状态文案 | `emptyState()` |

## 数据

示例数据是自洽的：项目行里的工程数等于详情里列出的工程数，主 / 重 / 测试由每个工程的标记实时统计，
标准目录的「已有 / 缺失」由规则的 12 个目录减去项目缺的目录算出。
改一个工程的标记或备注，最近改动、详情、检查器三处会同时变。

项目名、工程名、备注、产出文件名沿用现有目录的写法；
规则和目录名（`05_剪辑与包装工程`、`07_导出与成片`、`.aep/.prproj/.c4d/.blend`）来自项目本身。

样式沿用之前的令牌：纸白画布 + 玉青强调，Geist / Noto Sans SC，44px 标题栏，52–54px 行高。
