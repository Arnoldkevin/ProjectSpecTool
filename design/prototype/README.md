# 项目规范助手 · 界面原型 v3

按 `app/renderer`（v3.0.0-rc.3）的真实信息架构做，覆盖到功能层，不是静态图。
直接用浏览器打开 `index.html`，下面列的东西都能点。

## 能点的东西

**最近改动**
- 搜索（工程名 / 路径 / 备注）、按 AE / C4D / BL / PR 筛选、「只看当前项目」
- 点一行 → 右侧展开工程检查器；点行里的**项目徽章** → 进入该项目的详情
- 双击一行 → 用对应软件打开工程（原型里是提示）
- 键盘 ↑↓ 切换、回车打开、Esc 收起检查器

**工程检查器**
- 打开工程 / 打开文件夹
- 标记：主工程 / 重点 / 测试，再点一次取消，列表里的标记同步变
- 备注：失焦或 Ctrl+Enter 保存，列表里的备注首行同步更新
- 工程改名：输入内容名即时预览 `_v09` 新文件名，确认后写回列表
- 完整路径、复制、所在目录 / 工程类型 / 所属项目（可点进详情）

**全部项目**
- 列表 / 卡片两种模式，搜索编号 / 项目名 / 路径
- 行或卡片进入项目详情；状态条显示当前激活项目

**项目详情**（下钻页，不在导航里）
- 头部：工程 / 产出 / 标准目录三个计数，路径可点
- 工程：搜索、标记、所在目录、大小；点一行出检查器
- 产出：文件名、用途（最终交付高亮）、修改时间、大小
- 结构：逐条检查标准目录，正常 / 空 / 缺失，缺的标红并汇总「缺 N 个」
- 返回回到全部项目

**设置（六节都实现了）**
- 项目根目录：当前路径、存在状态、更改目录、重新扫描、加载示例项目（带「已存在 → 覆盖」确认）、配置文件定位、命名规则
- 默认值：默认制作人、默认分辨率、保存
- 当前激活项目：项目卡片、打开项目、清除 → 空状态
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
index.html?view=detail&sel=1     详情，预选第一个工程（带检查器）
index.html?view=detail-out
index.html?view=detail-struct
index.html?view=settings-root | settings-defaults | settings-active
index.html?view=settings-plugins | settings-rules | settings-about
index.html?view=onboarding&step=1 … 4
```

`detail` 还支持 `&proj=PRJ-2026-011` 指定项目。

## 截图

| 文件 | 页面 |
| --- | --- |
| `shots/1-最近改动.png` | 今天/昨天/本周/更早分组，每行带工程备注首行；右栏是工程检查器 |
| `shots/2-全部项目-列表.png` | 编号 / 项目名 / 工程 / 主·重 / 最后改动 / 当前激活 |
| `shots/3-全部项目-卡片.png` | 同一批项目的卡片视图 |
| `shots/4-项目详情-工程.png` | 头部三个计数，工程列表 + 检查器 |
| `shots/5-项目详情-产出.png` | 文件名 / 用途 / 修改时间 / 大小，最终交付高亮 |
| `shots/6-项目详情-结构.png` | 12 个标准目录逐条检查，缺 1 个标红 |
| `shots/7-设置-项目根目录.png` | 当前路径、配置文件、命名规则、示例项目 |
| `shots/8-设置-默认值.png` | 默认制作人 / 分辨率 |
| `shots/9-设置-当前激活项目.png` | 激活卡片 + 打开 / 清除 |
| `shots/10-设置-软件与插件.png` | AE / C4D / Blender 部署状态与记录 |
| `shots/11-设置-规则模板.png` | 只读规则 9 项 + 标准目录树 |
| `shots/12-设置-关于.png` | 版本、更新源、检查与「下载并安装」 |
| `shots/13-引导-欢迎.png` | 首次启动第 1 步 |
| `shots/14-引导-根目录.png` | 第 2 步，选择根目录与命名规则 |
| `shots/15-引导-开始.png` | 第 3 步，示例项目 / 自有目录 |
| `shots/16-引导-完成.png` | 第 4 步，汇总后进入主界面 |

## 与真实逻辑的对应

| 原型里的东西 | 代码里的出处 |
| --- | --- |
| 导航只有 最近改动 / 全部项目 / 设置，且在标题栏里 | `renderer/index.html` 的 `#tb-nav` |
| 项目详情是下钻页，有「返回」 | `renderApp` 的 `page === 'detail'`，`data-act="back"` |
| 最近改动里的项目徽章进详情 | `recentRowHtml` 的 `data-proj` |
| 详情里没选工程时不出检查器 | `renderDetail`：`S.detailView !== 'struct' && S.detailSelected` |
| 备注属于**工程**，不属于项目 | `inspectorHtml` 的 `#note-edit` + `saveNoteFrom` |
| 备注显示首行，没写显示「无备注」 | `recentRowHtml` / `viewEng` 的 `row-note` |
| 标记只有 主工程 / 重点 / 测试，可点两次取消 | `MARK_LABEL`、`markPick` |
| 改名有输入框与实时预览 | `renamePanelHtml` + `previewRename` |
| 详情三个视图：工程 / 产出 / 结构 | `S.detailView`、`viewEng` / `viewOut` / `viewStruct` |
| 产出「用途」，最终交付单独高亮 | `viewOut` 的 `o.use` / `use-final` |
| 结构按目录给 正常 / 空 / 缺失 | `viewStruct` 的 `status` |
| 全部项目有列表 / 卡片两种 | `S.wallMode`、`wallRowHtml` / `wallCardHtml` |
| 设置六个分节与内容 | `SET_SECTIONS`、`settings*Html()` |
| 加载示例项目的覆盖确认 | `S.settingsDemoConfirm` |
| 关于页的更新状态、下载进度 | `UPDATE_STATUS_TITLES`、`updateStatusLine` |
| 四步引导与「重新查看引导」 | `OB_STEPS`、`renderOnboarding`、`data-act="ob-reopen"` |
| 空状态文案 | `emptyState()` |

## 数据

示例数据是自洽的：项目行里的工程数等于详情里列出的工程数，主 / 重 / 测试由每个工程的标记实时统计，
标准目录的「已有 / 缺失」由规则的 12 个目录减去项目缺的目录算出。
改一个工程的标记或备注，最近改动、详情、检查器三处会同时变。

项目名、工程名、备注、产出文件名沿用现有目录的写法；
规则和目录名（`05_剪辑与包装工程`、`07_导出与成片`、`.aep/.prproj/.c4d/.blend`）来自项目本身。

样式沿用项目既有的令牌：纸白画布 + 玉青强调，Geist / Noto Sans SC，44px 标题栏，52–54px 行高。
