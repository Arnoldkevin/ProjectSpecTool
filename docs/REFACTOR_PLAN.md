# ProjectSpecTool 整体改造执行计划

- 制定日期：2026-12-30
- 代码基线：`main` @ `77bf8b5`，版本 `3.0.0-rc.46`
- 当前状态：**第一至四阶段已完成。** 第三阶段已发布 `v3.0.0-rc.48`。进度见第 11 章。后续阶段开工前仍需主人确认。
- 读者：接手本项目的任何 AI 或开发者。本文档自成一体，不依赖此前的聊天记录。

---

## 0. 接手者先读这里

### 0.1 接手步骤

1. 读仓库根目录 `AGENTS.md`，执行 `git fetch origin`，读 `docs/HANDOFF.md` 的最新部分。
2. 读本文第 1–4 章，再看第 11 章「进度记录」，找到第一个未完成的任务。
3. 检查 `git status`、`git branch -a`、`git log --oneline -15`，确认上一位执行者留下的分支和未提交改动。不要丢弃它们。
4. 如果任务状态是「进行中」，先对照该任务的验收标准检查已有代码，判断做到哪一步，再继续。
5. 本文中的行号只对应基线 `77bf8b5`。**定位代码以函数名为准**，用 `rg -n "函数名"` 查找。
6. 优先级：主人当次指令 > 本文档 > `docs/HANDOFF.md` 中的旧建议。代码现状与本文描述不符时，以实际代码为准，并在第 11.3 节记录差异。

### 0.2 执行者可以和不可以改动的内容

| 类别 | 规则 |
| --- | --- |
| 第 1.2 节「已确定的决定」 | 不可更改，除非主人重新决定 |
| 每个任务的「要求」和「验收」 | 必须全部满足。可以做得更严，不能删减 |
| 阶段顺序和任务依赖 | 按本文执行。没有依赖关系的同阶段任务可以调换顺序 |
| 模块名、函数名、内部实现 | 是推荐方案。有更好的做法可以替换，但要在第 11.3 节写明原因，并证明验收仍然通过 |
| 第 1.3 节「待决定事项」 | 到对应任务前必须问主人，不能自行拍板 |

### 0.3 遇到以下情况必须停下来问主人

- 需要提交、推送、合并 `main`、发版、安装软件、修改系统设置。
- 需要改变已有的用户可见行为，而本文没有写明。
- 需要删除用户数据，或引入旧版插件读不懂的数据格式。
- 第二阶段的实测结果不满足通过条件。
- 同一问题连续三次修复失败。

### 0.4 汇报方式

用简体中文，分条，简洁。先说结果，再说验证情况和需要主人决定的事。没有实际跑过的验证，要明确写“未验证”。

---

## 1. 目标、决定与范围

### 1.1 最终目标

改造完成后，本工具应达到：

1. **数据安全**：崩溃、文件损坏、升级都不会悄悄清掉备注、配置和工程；出问题能从备份恢复。
2. **各处一致**：桌面端主窗口、悬浮球、AE 插件看到相同的项目、命名、备注和产出。一处修改，其他地方很快同步。
3. **跟随稳定**：AE 切换工程后，悬浮球通常在 5 秒内跟上；不需要重开面板，不弹脚本错误。识别不了时明确提示，并允许手动选择。
4. **产出可追溯**：产出能查到来源工程，工程在桌面端改名后关联仍在。
5. **好维护**：业务规则只在桌面端核心实现一份，错误有日志可查。

### 1.2 已确定的决定

| 编号 | 决定 | 含义 |
| --- | --- | --- |
| D1 | 保留 Electron，渐进改造 | 不换 Tauri/WPF，不整体重写 |
| D2 | **继续使用 JSON，不引入 SQLite** | 项目目录内的 JSON/NDJSON 仍是唯一正本。允许内存缓存。存储访问集中到一个模块，为以后可能的替换留余地 |
| D3 | 桌面端核心统一管理数据 | 项目识别、命名、备注、台账、配置、备份都由核心负责。主窗口、悬浮球、AE 插件通过核心读写 |
| D4 | 桌面端未运行时，插件自动在后台启动它 | 后台启动不弹出主窗口 |
| D5 | **AE 插件保留「查看工程」页签** | 保存、渲染、备注、浏览、查找全部保留，只把背后的逻辑移到桌面端。以后新增的复杂功能优先放桌面端 |
| D6 | 项目识别规则 | ① 带 `.project_spec.json` 的老项目各端都显示；② 编号相同的不同项目都显示，并提示编号重复；③ 完全相同的备份副本继续隐藏，但在设置里可见 |
| D7 | 只考虑单人使用 | 一人、多台电脑。不做多人协作和服务端 |
| D8 | **本轮只改 AE** | C4D、Blender 不改代码、不做真机测试。它们的旧插件继续直接读写 JSON，核心必须兼容 |
| D9 | 执行者可以自己做 AE 真机验证 | 遵守第 3.4 节的限制 |
| D10 | AE 工程识别优先由桌面端读窗口标题 | 最终方案以第二阶段实测为准 |
| D11 | 界面暂不换框架 | 继续用原生 JS |

### 1.3 待决定事项

| 编号 | 问题 | 最晚决定时间 | 建议 |
| --- | --- | --- | --- |
| Q1 | 保存或输出会覆盖已有文件时怎么处理？ | **已决定** | 工程文件选 C（二次确认 + 自动备份旧文件）；渲染输出选 A（二次确认） |
| Q2 | 是否购买代码签名证书 | T5.3 开工前 | 不购买时用内置公钥校验更新包 |
| Q3 | T5.2 的可选功能做哪些 | T5.2 开工前 | 由主人挑选 |
| Q4 | 正式版前试用多久 | T5.5 开工前 | 至少 7 天日常使用 |

### 1.4 本轮不做

- `c4d/`、`blender/` 下的任何修改，以及这两个宿主的真机测试。
- SQLite 或其他数据库；多人协作。
- 主人此前决定暂缓的事项：另存新版本时的备注迁移规则、主工程唯一规则、C4D/Blender 核心部署与状态检测。**迁移逻辑到核心时保持现有行为原样。**
- 旧 v2.1 文件（`ProjectSpecTool.ps1`、`core/`、旧 bat/exe、`build/` 等）原样保留。
- 与本计划无关的新功能。

---

## 2. 项目现状速览

### 2.1 结构

| 路径 | 作用 |
| --- | --- |
| `app/main.js`（约 7300 行） | Electron 主进程：配置、扫描、备注、台账、IPC、内嵌 e2e |
| `app/renderer/app.js`（约 8800 行） | 主窗口界面，原生 JS，整页重绘 |
| `app/quicknote-ball.js`、`app/quicknote-core.js`、`app/renderer/quicknote*.js` | 悬浮球。RC46 起球窗口和面板窗口分离 |
| `app/naming-core.js` | 简洁命名纯逻辑 |
| `app/ledger-core.js` | 台账读写与折叠 |
| `app/recent-outputs-core.js`、`app/thumbnail-cache.js` | 最近产出、缩略图 |
| `app/open-engineering-status.js` | 读取插件上报的当前工程状态 |
| `app/ae-revive.js` | AE 面板失联看门狗，含窗口探测和标题解析 |
| `app/tray-quickopen.js`、`app/updater.js` | 托盘与快捷键、自动更新 |
| `app/plugin-deploy.js`、`app/plugin-autosync.js` | 插件部署与启动时自动同步 |
| `app/sample-projects.js` | 示例项目 |
| `ae/项目规范助手.jsx`（约 7300 行） | AE ScriptUI 面板，ExtendScript（ES3） |
| `app/design/design.md` | 设计与各版本变更记录 |

### 2.2 数据文件

| 文件 | 内容 | 谁在写 |
| --- | --- | --- |
| `<项目>/.project_spec.json` | `projectId, startDate, clientName, projectName, filePrefix, defaultAuthor` | 桌面端新建项目时；旧版工具 |
| `<项目>/.project_notes.json` | `{version:1, items:[{relPath, kind, star, note, updatedAt, noteUpdatedAt?}]}`。`relPath` 用反斜杠；`star` 为 `main/key/test/''` | 桌面端和三个插件 |
| `<项目>/工程备忘.txt` | 由备注生成的可读文本 | 桌面端和三个插件 |
| `<项目>/.project_ledger.ndjson` | 只追加的事件：`save`、`output`、`update`。`update` 只能改 `note/status/source/linkedBy/state/produced`，多余字段被丢弃 | 桌面端和三个插件 |
| `%APPDATA%\项目规范助手\config.json` | 根目录、当前项目、外观、`outputNotes` 等 | 桌面端和三个插件 |
| `%APPDATA%\项目规范助手\pending_unsaved_notes.json` | 未保存工程的暂存备注 | 桌面端 |
| `%APPDATA%\项目规范助手\current_engineering_<host>[.<instance>].json` | 当前打开的工程 | 三个插件 |

### 2.3 必须知道的约定

- 命名有两种模式：`simple`（默认，`内容名_MMDD[_n]`）和 `standard`（`rules.json` 模板）。工程和输出分别由 `namingModeEngineering`、`namingModeOutput` 控制。
- 桌面端读 `app/rules.json`；插件读工具根目录的 `rules.json`（安装后是 `resources/plugin-src/rules.json`，来自仓库根）。改规则时两份同步。
- 任意 `PST_*` 环境变量都会让桌面端进入测试模式：不启动 AE 看门狗，不自动同步插件，写入限制在 `PST_TEST_ROOT` 内。`PST_USER_DATA` 重定向用户数据目录。
- `app/` 下新增的运行时代码必须加入 `app/package.json` 的 `build.files`，否则安装包里没有。
- 升级版本号时同步修改：`app/package.json`（`version`、`description`、`artifactName`）、`app/package-lock.json`、`app/regression-rc23.js` 中的版本断言、`app/design/design.md`。
- AE 插件是单个 JSX 文件。两套模拟测试靠文件末尾的 `buildUI(thisObj);\n})(this);` 注入测试代码，这个结尾要保留。

### 2.4 已知问题与任务对照

| 问题 | 位置 | 任务 |
| --- | --- | --- |
| AE 用 `eval` 解析 JSON | `parseJsonSafe` | T1.2 |
| 配置、暂存备注读失败后被空内容覆盖 | `readConfigObject`、`readPendingUnsavedStore`、`loadGlobalConfig` | T1.3、T1.4 |
| AE 备注读失败后被清空，写入非原子 | `loadProjectNotes`、`writeTextFile` | T1.4 |
| 示例目录在安装目录内，升级被删 | `demoDestInfo` | T1.6 |
| 连续加入渲染队列撞名 | `getNextSimpleSeqInDir`、`queueRender` | T1.7 |
| AE 刷新后丢失冲突基线 | `refreshState` 中 `keepNoteUi` 段 | T1.9 |
| 改名后台账断链 | `app:renameProjectFile` | T3.6 |
| 相关产出沿用旧详情 | `ensureProjectOutputs`、`relatedOutputsFor` | T3.7 |
| 刷新打断编辑、悬浮球清草稿 | `refreshRecentOutputsView`、`quicknote.js` 中 `resetTextarea()` | T3.7 |
| 台账超过 5000 行后忽略新记录 | `readLedger` | T3.5 |
| 两端项目识别不一致 | `scanProjects`、`scanProjectsUnderRoot` | T3.4 |
| AE 跟随依赖不可靠的定时器 | JSX 约 1071–4723 行、`ae-revive.js` | T2.1、T4.6 |
| Electron 31 停止维护；更新包无签名 | `app/package.json`、`updater.js` | T3.1、T5.3 |

---

## 3. 通用工程规范

### 3.1 每个任务的固定流程

1. 在第 11 章把任务标为「进行中」。
2. 读相关代码和现有测试，确认问题仍然存在。
3. **先写能复现问题的测试**，确认它在修改前失败。
4. 实现。只改本任务相关的文件。
5. 跑本任务测试和相关的现有测试（见第 10 章）。
6. 自查 diff：有没有调试残留、无关改动、隐私信息、漏加的打包文件。
7. 更新第 11 章：状态、改动文件、测试命令和通过数、遗留问题。
8. 每个阶段结束时跑完整回归，向主人汇报，等确认后再进入下一阶段。

### 3.2 分支

- 每个阶段一个分支：`refactor/p1-data-safety`、`refactor/p2-poc`、`refactor/p3-core`、`refactor/p4-ae`、`refactor/p5-release`。
- 上一阶段已合并则从 `main` 拉出，否则从上一阶段分支拉出。
- 提交需主人同意。建议开工时一次性询问：“本阶段能否在本地开发分支上按任务提交？”得到同意后每个任务提交一次。推送、合并、发版仍逐次询问。
- 提交信息沿用现有风格，如 `fix(notes): 拒绝覆盖损坏的备注文件`。
- 工作区里原有的未跟踪文件（如 `.workbuddy/`、`rules.backup.json`）不要动，也不要提交。

### 3.3 代码要求

- 桌面端：CommonJS，风格跟随现有 `*-core.js`。新核心模块**不得 `require('electron')`**，路径、时钟、日志通过参数注入，保证能用纯 Node 测试。
- 不新增运行时 npm 依赖，确有必要先问主人。
- AE：只用 ES3。禁止 `let/const`、箭头函数、模板字符串、`Array.prototype.forEach/map/filter/indexOf`、`String.prototype.trim/includes`、`Object.keys`、`JSON`、`Date.now`。`app.cancelTask` 只传 `scheduleTask` 返回的数字 ID。
- 新代码不得静默吞掉影响数据的错误。要么返回错误给调用方，要么写日志。
- 界面改动遵循 `app/design/design.md`，并实际打开界面验证。
- 现有测试失败时先判断原因。只有当旧断言保护的正是本计划要改变的行为时，才允许修改断言，并记录原因。**禁止为了通过而删除或放宽无关断言。**

### 3.4 安全边界

- 不读写主人的真实项目目录。测试数据放在仓库外的临时目录，优先 D 盘（下文记作 `<TMP>`）。
- 本仓库公开。文档、测试、日志样例中不出现用户名、私人路径、密钥、真实项目名。
- 真机验证规则：
  1. 只用专门创建的测试工程和独立的测试配置。
  2. 开始前检查 AE 是否已在运行。若是主人开着的，不要操作或关闭，先询问。
  3. 优先临时加载测试脚本。必须替换已部署插件时，先备份并记录哈希，结束后恢复并核对。
  4. 需要改 AE 首选项（如允许脚本写文件）时先问主人，结束后恢复。
  5. 结束时只关闭自己启动的进程。
  6. 不要在未隔离的情况下启动开发版桌面端，它会读写真实配置并可能自动覆盖已部署插件。

### 3.5 兼容旧插件的硬性约束（贯穿全程）

C4D、Blender 和未升级的 AE 插件会继续直接读写第 2.2 节的文件，因此：

1. 不改名、不移动这些文件，不改变已有字段的名称、类型和含义。
2. 台账保持 `v: 1`，不依赖新增事件类型或新增字段。
3. 备注条目上新增的字段可能被旧插件重写时丢掉，所以**正确性不能依赖新增字段**。
4. 核心每次写入前都重新从磁盘读取，不能拿缓存直接写回。
5. 核心必须能发现外部对这些文件的修改。
6. 继续接受旧格式的状态文件。
7. 旧插件不认文件锁，所以锁只能降低冲突概率。写入前比对内容是否变化、保留备份，这两道保护不能省。

---

## 4. 目标架构与阶段总览

```
主窗口 ──IPC──┐
悬浮球 ──IPC──┼──> 桌面端核心 app/core/ ──> JSON 存储层 ──> 项目内 JSON / NDJSON
AE 插件 ─本机接口─┘        │                                   ▲
                           ├─ 变更事件 ──> 各界面                │
AE 窗口标题 ──> 工程识别 ───┘                    C4D / Blender 旧插件直接读写
```

| 阶段 | 内容 | 规模 | 结束时可交付 |
| --- | --- | --- | --- |
| 一 | 保护数据 | 小 | 更安全的 RC 版本 |
| 二 | 真机验证识别与通信 | 小 | 验证报告和技术选型 |
| 三 | 整理桌面端核心 | 大 | 数据一致、更流畅的桌面端 |
| 四 | AE 插件接入核心，替换识别方式 | 大 | 新 AE 插件 |
| 五 | 完善与正式版 | 中 | `3.0.0` |

第一、二阶段互不依赖。第三阶段可以在第二阶段结论出来前开始 T3.1–T3.5。第四阶段依赖第二、三阶段。

---

## 5. 第一阶段：保护数据

原则：不改整体架构，不改数据格式。本阶段新增的桌面端模块直接放进 `app/core/`，第三阶段沿用。

### T1.0 准备与基线

- 确认 Node 可用。`app/node_modules` 不存在时在 `app/` 下执行 `npm ci`。
- 在 `app/package.json` 的 `build.files` 加入 `"core/**/*"`。
- 跑第 10 章的单元测试，记录基线通过数。条件允许时也跑一遍主要 Electron 回归。

### T1.1 统一日志 `app/core/logger.js`

要求：
- 输出到 `<userData>/logs/app.log`，每行一条 JSON：`{t, level, scope, msg, code?, detail?}`。
- 级别 `debug/info/warn/error`，默认 `info`。单文件 2MB，保留 3 个历史文件。
- 同一 `scope+msg` 60 秒内最多记 5 条，之后记一条被抑制的数量。
- 日志本身出错不得影响业务。
- 不记录备注正文和任何令牌。
- 在 `main.js` 注册 `uncaughtException`、`unhandledRejection` 的日志记录，不改变原有退出行为。
- 把备注、配置、台账、暂存备注、监听器相关的空 `catch` 和 `console.error` 接入日志。其余位置随后续任务逐步接入。

验收：单测覆盖轮转、限流、目录不可写时不抛错。

### T1.2 AE 安全 JSON 解析

位置：`ae/项目规范助手.jsx` 的 `parseJsonSafe`。

要求：
- 用纯 ES3 递归下降解析器替换 `eval`，整个文件不再出现 `eval(` 和 `new Function`。
- 支持完整 JSON 语法：对象、数组、字符串全部转义（含 `\uXXXX`）、数字、`true/false/null`。
- 拒绝尾随内容、单引号、注释、函数调用等非 JSON 内容。嵌套深度上限 64。
- 键名为 `__proto__`、`constructor`、`prototype` 时跳过该键。
- 保留 `parseJsonSafe` 的签名和“失败返回 `null`”的行为，另加 `parseJsonStrict(raw)` 返回 `{ok, value, error}`。
- 兼容桌面端已有的容错：首次解析失败时，把非法的单反斜杠转义补成双反斜杠再试一次（同 `readJsonSafe`）。
- 检查 `jsonEscape`/`serializeJson` 能无损往返。

验收：新增测试，对一组样例与 `JSON.parse` 结果逐一比对；`(function(){ globalFlag=1 })()` 之类的输入返回失败且不执行；两套 AE 模拟测试通过。

### T1.3 桌面端安全存储 `app/core/json-store.js`

**读取** `readJson(file, {validate})` 返回 `{status, data, raw, hash, hadBom, error}`：

| status | 条件 |
| --- | --- |
| `missing` | 文件不存在（`ENOENT`） |
| `ok` | 解析和校验都通过 |
| `corrupt` | 空文件、解析失败或校验失败 |
| `unreadable` | 其他读取错误（占用、无权限） |

- `EBUSY/EPERM/EACCES` 重试 3 次，间隔约 50ms。
- 保留现有的 BOM 处理和反斜杠容错。

**原子写入**：沿用 `writeFileAtomic`，临时文件名加随机后缀；`rename` 遇到 `EBUSY/EPERM/EACCES` 重试最多 5 次、总计不超过 1 秒。仍失败则抛错并清理临时文件，**不得退化为直接覆盖**。

**修改** `updateJson(file, mutator, opts)`，全程在同一同步调用内完成：
1. 取锁（见下）。
2. 读取。`corrupt` 或 `unreadable` 时返回错误，不写。`missing` 时用默认值。
3. 执行 `mutator`。
4. 备份旧内容。
5. 替换前再读一次比对哈希。内容被外部改动则从第 2 步重来，最多 3 次，仍冲突则返回 `CONFLICT_BUSY`。
6. 原子写入，释放锁。

**文件锁**：
- 锁是与目标同目录的 `<文件名>.lock` **目录**（如 `.project_notes.json.lock`），用非递归 `mkdir` 原子创建。选目录是因为 ExtendScript 没有独占创建文件的能力。
- 目录内写 `owner.json`：`{owner, pid, at}`。
- 等待上限 1.5 秒。锁的修改时间超过 15 秒视为残留，可清除。
- 拿不到锁返回 `LOCKED`，提示“文件正被其他程序写入，请稍后重试”。

**备份**：
- 位置 `<userData>/backups/<类别>/<键>/`。项目文件的键用“文件夹名 + 路径哈希前 8 位”，并在目录里放 `origin.json` 记录原路径。不往项目目录里放备份。
- 文件名 `YYYYMMDD-HHmmss-SSS.json`，内容是写入前的有效原文。
- 每个文件保留最近 20 份，另外 30 天内每天保留最后一份。内容相同不重复备份。
- `config.json` 写入频繁（如悬浮球位置），同一文件 10 分钟内最多备份一次；但 `projectsRoot` 变化时必须备份。
- 备份失败记 `warn` 日志，不阻断写入。
- 发现 `corrupt` 时把坏文件复制一份为 `*.corrupt`，原文件不动。
- 提供 `listBackups(file)` 和 `restoreBackup(file, backupId)`。恢复前先保留当前文件。

**接入 `main.js`**：
- `saveConfigObject`：写前检查磁盘上的配置。损坏或不可读时抛出带 `code` 的错误。逐个检查约 26 处调用，确保后台调用（如 `saveQuicknoteBallPos`）不会因抛错崩溃，用户触发的调用能看到错误。
- `readConfigObject` 在损坏时可以继续返回 `{}` 供只读展示，但 `buildState()` 要带上 `configError`，界面显示横幅：“配置文件已损坏，已暂停保存设置”，并提供「从最近备份恢复」和「打开所在文件夹」。此状态下不要进入会覆盖配置的新手引导。
- 把 `readConfigObject()+saveConfigObject()` 逐步换成 `updateConfig(mutator)`。凡是读写之间有 `await` 的调用，本任务内必须改掉。
- `readNotesForWrite`：`items` 存在但不是数组时拒绝写入；`items` 缺失时保持按空数组处理。
- `readPendingUnsavedStore`/`writePendingUnsavedStore` 同样拒绝覆盖坏文件，并保留未知的顶层字段。
- `mutateNotes` 和改名中的备注写入改走 `updateJson`。

验收（新增 `app/scripts/run-json-store-unit.js`）：
- 截断的 JSON、空文件、只读或被占用的文件：写入被拒绝，原文件字节不变。
- 模拟 `rename` 失败：原文件完好，无临时文件残留。
- 在读取和写入之间注入外部修改：重试后两边的修改都在。
- 两个子进程各追加 100 次：最终 200 条。
- 残留锁可清除；备份轮转和恢复正确。
- 现有回归通过。

### T1.4 AE 端安全读写

位置：`readTextFile`、`writeTextFile`、`loadProjectNotes`、`saveProjectNotes`、`upsertProjectNote`、`clearStarForRel`、`clearMainExcept`、`loadGlobalConfig`、`saveGlobalConfig`。

要求：
- 新增 `readJsonFileChecked(path)`，状态划分同 T1.3。
- 新增 `writeTextFileAtomic(path, text)`：写同目录临时文件 → 读回校验长度 → 把原文件改名为 `.bak-swap` → 临时文件改名为目标 → 删除 `.bak-swap`。第三步后失败要把原文件改回。读取时若目标不存在而 `.bak-swap` 存在，先恢复它。
- 锁协议与 T1.3 完全一致。ExtendScript 用 `$.sleep` 等待。
- `upsertProjectNote`、`clearStarForRel`、`clearMainExcept` 的“读-改-写”放在同一把锁内。读到坏文件时抛出中文错误，不写 `.project_notes.json`，也不写 `工程备忘.txt`。
- `upsertProjectNote` 在原条目上修改，保留未知字段。条目的删除条件和排序保持现状。
- 只读展示仍可返回空列表，但面板状态栏要提示“备注文件损坏，已停止写入”。
- 备份写到 `<状态目录>/backups/` 下，规则可简化为每个文件保留最近 10 份。
- 配置：v3 配置存在但损坏时，**禁止写入**。可以只读回退到旧配置用于显示。
- 新增 `patchGlobalConfig(patch)`，在锁内重读磁盘配置，只改指定键。替换 `saveGlobalConfig` 的三处调用。
- 删除三处写死的 `D:\Project\2026`。没有根目录时列表为空，提示“请先在桌面端设置项目根目录”。
- `saveAep` 中备注写入失败（原 `catch (eNote) {}`）要提示：“工程已保存，但备注未写入：原因”，并把用户输入留在输入框里。
- 状态文件和 `工程备忘.txt` 属于可再生成文件，写入失败不打断操作。
- 给两套模拟测试的 `File`/`Folder` 补上 `copy`、`rename`、`remove` 等所需方法，行为贴近真实 ExtendScript（目标已存在时 `rename` 失败）。

验收：模拟测试覆盖坏备注、坏配置、写入中途失败、锁被占用、配置只改指定键；现有模拟测试通过。**在真实 AE 中至少验证一次**中文路径下的保存备注和原子替换。

### T1.5 外部异常修改保护

目的：旧版 C4D/Blender 插件仍可能把备注清空，桌面端要能发现并补救。

- 核心观察到某项目备注文件变化时，与该项目最近一次有效快照比较。
- 若条目数从 ≥3 骤降为 0，或一次减少超过一半且至少减少 3 条，并且不是桌面端自己写的：把旧快照存为受保护备份 `*.guard.json`（不参与常规轮转），并在主窗口提示，提供「恢复」和「忽略」。
- 不自动恢复。
- 快照机制在 T3.3 接入全局监听；本阶段先覆盖已监听的项目和启动时的检查。

验收：模拟外部清空后出现提示，恢复后内容一致；正常删除单条不触发。

### T1.6 示例目录移出安装目录

位置：`app/sample-projects.js`、`app/main.js` 的 `app:loadSampleProjects` 和 `setBeforeInstall`。

要求：
- 默认位置改为 `<userData>/demo-projects`。`PST_DEMO_DEST` 覆盖继续有效。任何情况下目标都不得位于安装目录内。
- `allowedDemoDest` 收紧为与允许目录**完全相等**，不再接受其子目录。
- 覆盖已有示例时，先把旧目录改名为 `demo-projects.bak-YYYYMMDD-HHmmss`，再复制新内容；复制失败则改回。只保留最近 2 份这类备份。
- 旧位置迁移 `migrateLegacyDemo()`：若 `<安装目录>\DemoProjects` 存在且非空，复制到新位置（新位置已有内容则放到 `demo-projects-legacy-<时间>`），核对文件数和总字节数一致后，更新 `config.json` 中指向旧位置的 `projectsRoot` 和 `lastProjectPath`。核对失败则保留原样并报错。
- 安装更新前（`beforeInstall` 钩子）再执行一次迁移。迁移失败则取消本次自动安装并告知用户。
- **从 RC46 及更早版本升级的特殊风险**：执行那一次安装的是旧代码，新代码来不及运行。处理办法：
  1. 在 electron-builder 的 NSIS 脚本（`nsis.include`）里，于删除旧安装目录**之前**把 `$INSTDIR\DemoProjects` 移到 `$APPDATA\项目规范助手\demo-projects-legacy`。需要查当前 electron-builder 版本的模板，确认所选宏确实早于旧版卸载。
  2. 新版首次启动时接管该目录并修正配置路径。
  3. 发布说明中写明：升级前请手动备份安装目录下的 `DemoProjects`。
- 若无法在不触碰本机已安装版本的前提下验证 NSIS 迁移，就如实标注未验证，并在发版前请主人先手动备份。

验收：单测覆盖位置选择、覆盖备份、失败回滚、迁移和路径改写；已有示例相关回归同步更新。

### T1.7 AE 渲染队列防撞名

位置：`getNextSimpleSeqInDir`、`resolveSimpleTargetInDir`、`getNextDateSeqInDir`、`queueRender`、`computeRenderInfo`。

要求：
- 新增 `collectQueuedOutputs(excludeItem)`，遍历渲染队列所有项的所有输出模块，收集 `QUEUED`、`RENDERING`、`NEEDS_OUTPUT`、`WILL_CONTINUE` 状态的输出路径。读取失败的单项跳过。
- 上述命名函数增加可选参数 `reserved`。同目录下被队列占用的名字与磁盘文件同等对待。
- 简洁模式比较内容名时不区分大小写，`app/naming-core.js` 的 `nextSimpleSeqFromNames` 同步修改。
- 序列帧名（含 `[####]`）按其前缀参与占名判断。
- 在 `queueRender` 中拿到输出模块的真实扩展名后、写入路径前，用真实扩展名重新计算一次，并排除刚添加的这一项。
- 标准模式下没有 `{SEQ}` 可用且目标已被占用时，按 T1.8 的决定处理。
- 同一次 AE 会话中，若走了“复制到剪贴板”的兜底分支，把该路径记入会话内占名表，避免下一次又给同一个名字。

验收：连续入队两次得到 `_MMDD` 和 `_MMDD_2`；磁盘已有 `.mov` 而默认扩展名是 `.mp4`、实际输出为 `.mov` 时不撞名；标准模式 `{SEQ}` 同样避让；真机连续入队两次确认。

### T1.8 覆盖已有文件的处理（需先确认 Q1）

位置：`saveAep` 中 `app.project.save` 之前；`queueRender` 写入路径之前。

按主人的选择实现：
- 二次确认：对话框写明完整路径和文件修改时间，默认结果为不覆盖。
- 自动备份：工程文件复制到 `<AE 工程根>/05_工程备份/<原名>_<YYYYMMDD-HHmmss>.aep`（该目录已被扫描排除）。备份失败则中止保存。
- 无论选哪种，目标路径在用户确认之后发生变化的，要重新判断。

### T1.9 AE 刷新时保留冲突基线

位置：`refreshState` 中 `preserveEditor` 分支。现在 `refreshBookmarksUI()` 会把基线更新成磁盘新值，随后又把用户未保存的输入填回去，导致保存时检测不到冲突。

- 对保留了用户输入的字段，恢复刷新前的基线（`currentLoadedNote`/`currentLoadedStar`）。未修改的字段照常采用新值。
- 列表编辑区同理：为正在编辑的行单独保存基线，`syncListNoteBeforeSave` 使用该基线。

验收：输入未保存 → 外部修改同一备注 → 触发保留编辑的刷新 → 保存时出现冲突确认。

### 第一阶段完成标准

T1.0–T1.9 全部完成（T1.8 可因 Q1 未决而单独挂起，需注明）；完整回归通过；AE 真机完成保存工程、保存备注、连续入队。向主人汇报并询问是否发布 RC。

---

## 6. 第二阶段：真机验证

本阶段只产出结论和实验代码。实验代码放 `experiments/p2/`，不进入安装包。报告写到 `docs/refactor/P2_REPORT.md`，样例中的路径一律脱敏。

### T2.1 AE 窗口标题识别验证

先看 `app/ae-revive.js` 的 `extractTitleAep` 和 `PROBE_PS`，复用其中的思路。写一个只读探测脚本，每 500ms 记录 AE 进程号、启动时间、主窗口标题、是否响应、前台窗口所属进程。

逐项记录实际标题：

| 场景 | 要回答的问题 |
| --- | --- |
| 英文短路径、中文路径、含空格和括号的路径 | 标题是否含完整路径 |
| 长度 100、150、200、260 字符以上的路径 | 从多长开始省略，省略形式是什么 |
| 映射盘符、UNC 路径（有条件时） | 显示形式 |
| 新建未保存工程；修改后未保存 | 标题和脏标记 |
| 打开、切换、另存为 | 标题多久更新，中间有哪些过渡标题 |
| 大工程加载、渲染进行中、模态对话框 | 标题是否可读，窗口是否无响应 |
| 最小化、面板浮动 | 能否取到主窗口标题 |
| `AfterFX.exe -m` 多开 | 能否分别取到，前台切换能否区分 |
| 中文和英文界面（有条件时） | 前缀和“无标题”文案 |

通过条件：在非加载、非模态的已保存工程场景中，都能从标题得到完整路径，或得到文件名加部分路径；标题在工程打开完成后 2 秒内稳定。只能得到文件名的情况单独列出比例，交给主人判断。

### T2.2 插件通信验证

候选 A：ExtendScript `Socket` 直连 `127.0.0.1` 上的 HTTP 服务。
候选 B：文件信箱。插件把请求写入 `<userData>/bridge/req/`，桌面端处理后写 `bridge/res/`。

对两种方式各测：
- 连续 200 次请求的成功率和 P50/P95 延迟。
- 100KB 中文及特殊字符负载往返是否一致（`Socket` 要特别检查编码和二进制长度）。
- 服务不存在、服务卡住时，AE 界面被阻塞多久。
- 请求是否能在 1 秒超时内返回。

选择规则：A 的成功率 100%、P95 < 100ms、中文无损且超时可控，则选 A；否则选 B。B 要求 P95 < 300ms。两者都不达标则停下来报告。

### T2.3 后台启动桌面端验证

- 验证从 AE 启动一个后台进程且不阻塞 AE、不弹窗的方法。`File.execute` 不能带参数，可比较 `system.callSystem` 启动一个预先生成的启动脚本等方式。
- 确认被启动的进程在 AE 关闭后仍然存活，且不继承 AE 的异常环境。
- 测量冷启动到服务可用的时间。

### T2.4 扫描性能基线

- 在 `<TMP>` 生成模拟项目库：50 个项目 × 200 个工程文件，以及 200 个项目的规模。
- 记录 `buildState`、`buildProjectDetail`、最近产出首次扫描的耗时。
- 如需真实规模数据，只能请主人同意后只读统计，且不把明细写入仓库。

### T2.5 结论

报告给出：识别方案、通信方案、后台启动方案、各项实测数字、未覆盖的 AE 版本。

- T2.1 通过：第四阶段采用“标题为主、插件上报为辅”。
- T2.1 不通过：保留现有识别机制，向主人提出替代选项（例如很薄的 CEP 后台扩展），**得到同意前不开始 T4.6**。T4.1–T4.5 仍可进行。

---

## 7. 第三阶段：整理桌面端核心

### T3.1 升级 Electron

放在本阶段最前面单独做，便于区分问题来源。

- 选当时仍在维护期内的稳定大版本，`electron-builder` 和 `electron-updater` 升到与之兼容的版本。版本号写精确值。
- 逐条阅读跨越版本的 breaking changes，重点检查 `console-message` 事件签名、透明窗口、`setIgnoreMouseEvents`、全局快捷键、托盘、`nativeImage`、单实例、NSIS。
- 不改 `appId`、`productName`，保证用户数据目录不变。
- 验收：完整回归通过；能打出安装包；用本地更新源跑通更新 e2e。条件允许并经主人同意时，验证一次从旧版覆盖升级。

### T3.2 拆分 `main.js`

目标模块（`app/core/`）：

| 模块 | 职责 | 来源 |
| --- | --- | --- |
| `paths.js` | 路径规范化、包含判断、相对路径 | `isInsideOrEqual`、`resolveFileInProject`、`sameRelPath` 等 |
| `json-store.js`、`logger.js` | 第一阶段成果 | — |
| `config-store.js` | 配置读取、规范化、修改 | `loadConfig`、各 `normal*` |
| `rules.js` | 规则加载 | `loadRules` |
| `projects.js` | 项目发现、身份、新建 | `scanProjects*`、`planProjectCreate`、`createProjectFromTemplate` |
| `scanner.js` | 工程、产出、结构扫描 | `scanEngineering*`、`scanOutputs`、`scanStructure*` 等 |
| `notes.js` | 备注读写、备忘、暂存备注 | `readNotes`、`mutateNotes`、`syncProjectMemo`、pending 系列 |
| `ledger.js` | 台账缓存、确认、合并、关联 | `readLedgerFoldCached` 至 `resolveLinkSource` |
| `naming.js` | 工程与输出命名、改名计划 | `computeRenamePlan` 及从 AE 移植的命名逻辑 |
| `events.js` | 变更事件总线 | 新建 |
| `store.js` | 内存状态、缓存失效、对外查询 | 新建 |
| `index.js` | `createCore(options)` 组装以上模块 | 新建 |

做法：
1. 先给要搬的函数补“特征测试”，固定当前输入输出。
2. 一次搬一个模块。搬移和改行为分开提交。`main.js` 里保留同名薄封装，减少改动面。
3. 现有 `app/*-core.js` 原地保留，由 `app/core/` 引用，不必搬动。
4. `runCapture` 是所有 Electron 回归的分发入口，必须保留。它和内嵌的 `runOnboardingScenarios`、`runWriteScenarios` 可以移到单独文件（记得加入打包列表）。
5. 现有 IPC 通道名和返回结构保持兼容。

验收：每搬完一个模块回归通过。全部完成后 `app/core/` 可在纯 Node 中创建实例并完成查询和写入。

### T3.3 统一状态、后台扫描与变更事件

**扫描**
- 同步和异步两套扫描合并为一套实现，放进 `worker_threads` 工作线程。工作线程文件需确认被打包且能从 asar 加载。
- 工作线程只做只读扫描。**所有写入留在主进程的核心里**，保持单一写入者。
- 工作线程崩溃时自动重启一次；再失败则退回主进程异步扫描并记日志。

**状态**
- `store` 在内存中保存项目列表、每个项目的工程、产出、备注、台账。
- `getState`、`getProjectDetail`、最近产出、悬浮球快照都从 `store` 读取。删除 `latestProjectsSnapshot`、`allEngineering` 缓存等重复缓存。
- 首次启动尚无数据时，界面显示加载状态，不阻塞窗口。
- 依赖 `buildState()` 同步返回最新结果的调用点（例如新建项目后立即返回 state），改为等待对应刷新完成。

**失效**
- 核心自己的写入：立即更新对应项目并递增版本号 `rev`。
- 外部修改：对当前查看、激活、悬浮球聚焦的项目用 `fs.watch`；对其余项目每 15 秒比对备注和台账文件的 `mtime+size`。监听器出错后自动重建。
- 工程和产出文件的变化：窗口获得焦点时、以及每 60 秒在后台增量检查。同一项目的并发扫描合并为一次。
- 根目录切换时丢弃旧根的全部在途结果。

**事件**
- 格式 `{rev, type, projectPath?, origin}`。`type` 取 `projects | notes | ledger | files | config | active | status`。`origin` 取 `desktop | quicknote | plugin:<host> | external`。
- 100ms 内的事件合并推送。原有 `notes:changed` 等通道由事件总线转发。

验收：
- 用 T2.4 的 200 项目模拟库，后台全量扫描期间主进程事件循环延迟 P95 < 100ms。
- 主窗口改备注后悬浮球 1 秒内更新，反之亦然。
- 外部修改未聚焦项目的备注，20 秒内反映到界面。
- 项目目录移走再移回后，监听自动恢复。

### T3.4 统一项目识别

**识别条件**（满足其一即为项目）：
1. 文件夹名匹配 `/^P(\d+)_(\d{8})_(.+)$/`；
2. 文件夹内存在 `.project_spec.json`。

扫描深度和跳过规则沿用 `PROJECT_SCAN_MAX_DEPTH`、`PROJECT_SCAN_SKIP_RE`。命中项目后不再深入。

**身份**
- 内部唯一键 `key` = 规范化后的小写绝对路径。
- `code` = 显示用编号：标准名取文件夹编号；老项目取 `meta.projectId`，没有则为空。
- 为兼容大量按 `id` 索引的界面代码和测试，`id` 字段这样生成：编号在可见项目中唯一时 `id = code`（与现在完全相同）；编号重复或为空时 `id = code + '~' + 路径哈希前 6 位`（无编号时为 `L~xxxxxx`）。
- 界面上凡是**显示**编号的地方改用 `code`；凡是**索引、比较**的地方用 `id` 或路径。全局搜索 `.id`、`projId`、`projectId`、`activeId`、`data-proj` 逐一核对。
- `nextProjectId` 和新建查重使用全部项目（含隐藏副本）的 `code`。
- 老项目字段：`client = meta.clientName || ''`，`name = meta.projectName || 文件夹名`，`date = meta.startDate`（8 位数字）或空。按日期分组和排序的代码要能处理空日期。

**重复处理**（仅针对 `code` 相同的一组）
- 组内排序：层级浅者在前，其次按路径字典序。排第一的作为主副本。若 `config.projectPrimary[code]` 指定了某个仍存在的路径，以它为主。
- 其余成员同时满足以下条件才算“完全相同的备份副本”：文件夹名相同（忽略大小写）；`.project_spec.json` 内容相同或都缺失；工程文件的相对路径和大小清单相同。
- 备份副本默认隐藏。其他成员正常显示，并带 `duplicateCode: true`。
- 判定为副本所需的文件清单只对重复组计算。

**界面**
- 重复编号的项目卡片和详情页显示“编号重复”标记，悬停显示另一个项目的路径。
- 设置 →「项目根目录」分区增加“已隐藏的副本”列表，可打开文件夹、可“改为显示这一份”。
- 不自动修改任何项目文件。

**老项目的工程扫描**：老项目若不含任何标准扫描目录，则在项目内递归扫描工程文件（深度 ≤4，沿用排除规则）。标准项目行为不变。

验收：单测覆盖标准项目、老项目、不同名同编号、相同副本、指定主副本、空日期；无重复时所有 `id` 与改动前一致；回归中验证两个同编号项目可以分别打开、设为当前、写备注且互不影响。

### T3.5 台账读取上限

位置：`app/ledger-core.js` 的 `readLedger`。

- 默认完整读取。安全上限提高到 50MB / 200000 行；显式传入的 `maxBytes`/`maxLines` 仍然有效。
- 超过安全上限时保留**最新**部分：从文件尾部读取，丢弃第一段残行，并标记 `truncated`。被截掉的早期事件对应的 `update` 计入 `orphanUpdates`。
- 核心缓存支持增量读取：文件只是变长且已读部分末尾 256 字节未变时，只解析新增行。
- 本轮**不做**压缩或重写台账文件，因为旧插件会同时追加。
- 界面在 `truncated` 时给出提示。

验收：6000 行台账的最后一条修改可见；增量读取与全量读取结果一致；更新 `run-ledger-unit.js` 中锁定旧上限的断言。

### T3.6 改名保持关联

位置：`app:renameProjectFile`，逻辑移入核心。

1. 改名前预检：备注文件可读、台账可写。不满足则不改名并说明原因。
2. 在 `<userData>/ops/rename-<id>.json` 记录操作意图 `{projectPath, oldRel, newRel, steps}`。
3. 重命名文件。
4. 更新备注路径并同步 `工程备忘.txt`。
5. 对折叠后的每条台账：`source.relPath` 等于旧路径则追加 `update` 改 `source`；`save` 事件的 `produced.relPath` 等于旧路径则追加 `update` 改 `produced`。`contentName`、`version` 按新文件名重算。所有 `update` 一次追加。
6. 清除操作意图，发出变更事件。
7. 第 4、5 步失败时保留意图文件并提示。启动时检查遗留意图：新文件在、旧文件不在则补做（必须幂等）；否则丢弃意图。

验收：改名后相关产出、来源显示、版本来源链都指向新文件；在每一步后模拟中断，重启后结果一致且无重复。

### T3.7 界面数据新鲜度与草稿保护

**相关产出过期**（`app/renderer/app.js`）
- `ensureProjectOutputs` 和 `relatedOutputsFor` 只在 `S.page === 'detail'` 时直接使用 `S.detail`。
- 离开详情页时，把 `S.detail.outputs` 作为带当前版本号的缓存写入 `S.projOutsCache`。
- `applyExternalNotesRefresh` 中跳过 `detailKey0` 的条件同样限定为当前在详情页。
- 全局搜索其他在非详情页读取 `S.detail` 的地方，一并检查。

**后台刷新不打断输入**
- `refreshRecentOutputsView` 改用 `renderPreservingDrafts()`。
- 检查所有由后台事件触发的 `render()`，统一走草稿保护。
- 中文输入法组字期间（`compositionstart` 到 `compositionend`）推迟后台重绘。

**草稿库**
- 新增 `<userData>/drafts.json`，由核心读写。键为 `项目路径|相对路径|字段`，值为 `{text, base, at}`。输入停止 500ms 后保存。
- 主窗口工程备注、产出备注和悬浮球输入框都接入。保存成功或用户明确放弃后删除。超过 30 天自动清理。
- 恢复草稿时沿用草稿自己的 `base` 做冲突检测。

**悬浮球**（`app/renderer/quicknote.js`）
- 项目或聚焦对象变化时，先把当前输入存入原对象的草稿，再载入新对象的草稿。
- 若切走时有未保存内容，提示“上一个工程的草稿已保留”，并提供返回该草稿的入口。
- 提交时使用开始输入时绑定的目标，防止内容写到切换后的工程。

验收（加入回归）：打开详情 → 回到最近改动 → 外部追加台账 → 相关产出更新；编辑产出备注时触发推送，文字、焦点、光标不丢；悬浮球输入中切换工程再切回，草稿还在；重启应用后草稿还在。

### T3.8 核心命名服务

把 AE 插件中的命名逻辑移植到 `app/core/naming.js`：`buildAepTarget`、`computeRenderInfo`、`getNextVersionInDir`、`getNextDateSeqInDir`、`expandSpecTemplate`、`getVersionPrefixFromTemplate`、`simplePrefixesForProject`。

- 接口：`planSave({projectPath, host, mode, content, prefix, author})` 和 `planOutput({projectPath, host, action, content, prefix, author, reviewVersion, resTag, ext, reserved[]})`，返回 `{ok, fileName, dir, fullPath, relPath, exists, content, warnings}`。
- 先在模拟环境里用旧 JSX 对各种模式、命名方式、已有文件组合生成一批期望结果，存为固定样例，再让新实现逐条对齐。T1.7 的防撞名规则包含在内。
- 输出路径必须位于项目内。

### T3.9 清理

- 列出 `app/regression-rc*.js`、`app/shot-capture*.js` 中已无入口或无法运行的文件，交主人确认后删除。
- `run-quicknote-regression.js` 默认超时按实测调整。
- 在 `app/package.json` 增加 `test:unit`，一条命令跑完全部单元测试。

### 第三阶段完成标准

现有功能全部可用；T3.1–T3.9 验收通过；完整回归通过；安装包内包含全部新模块并能正常启动。

---

## 8. 第四阶段：AE 插件接入核心

### T4.1 本机接口服务 `app/core/bridge/`

**传输**：采用 T2.2 选定的方式。业务处理与传输层分开，下面的协议对两种传输通用。

**发现文件** `<userData>/bridge/endpoint.json`：`{protocol:1, pid, port?, token, appVersion, startedAt}`。服务就绪后写入，正常退出时删除。

**安全**
- HTTP 只监听 `127.0.0.1` 的随机端口。
- 每次启动生成 32 字节随机令牌。请求必须携带，比较用 `crypto.timingSafeEqual`。
- 拒绝带 `Origin` 头或 `Host` 不是本机地址的请求，不返回 CORS 头。
- 请求体上限 1MB。只暴露下表列出的方法，不提供任意文件读写或执行命令的能力。
- 所有路径参数经过 `assertProjectPath` 和 `resolveFileInProject`。
- 文件信箱方式：目录放在用户数据目录内，请求同样校验令牌；响应用原子写入；启动时清理超过 10 分钟的残留。

**协议**
- 请求 `{v:1, id, token, client:{host, instanceId, pluginVersion}, method, params}`
- 成功 `{v:1, id, ok:true, rev, result}`
- 失败 `{v:1, id, ok:false, code, message, data?}`，`message` 为可直接展示的中文。
- 错误码：`UNAUTHORIZED`、`BAD_REQUEST`、`UNSUPPORTED_VERSION`、`NOT_FOUND`、`FORBIDDEN_PATH`、`CONFLICT`、`DATA_CORRUPT`、`LOCKED`、`IO_ERROR`、`INTERNAL`。
- 写操作按 `id` 幂等：核心记住最近 10 分钟的结果，重复请求直接返回原结果。

**方法**

| 方法 | 参数 | 结果 |
| --- | --- | --- |
| `hello` | — | 协议版本、应用版本、能力列表 |
| `state.get` | `{filePath?, docId?}` | 配置摘要、项目列表、当前文件所属项目、`rev` |
| `changes.since` | `{rev}` | 变更列表；`rev` 过旧时返回 `{reset:true}` |
| `project.resolve` | `{filePath, previousRoot?}` | 所属项目、是否重映射 |
| `project.activate` | `{projectPath}` | 设为当前项目 |
| `config.patch` | 仅允许 `defaultAuthor` | 新配置摘要 |
| `files.list` | `{projectPath, kind:'AE'}` | 与 `scanAeFiles` 相同字段的列表 |
| `notes.get` | `{projectPath, relPath}` | `{star, note, updatedAt}` |
| `notes.set` | `{projectPath, relPath, star?, note?, baseStar?, baseNote?, force?}` | 新值或 `CONFLICT` |
| `save.plan` | 见 T3.8 | 目标路径和 `planId` |
| `save.commit` | `{planId, savedPath, sourcePath?, docId?, star?, note?}` | 记录台账并按现有 AE 规则处理标记和备注 |
| `output.plan` | 见 T3.8 | 目标路径和 `planId` |
| `output.commit` | `{planId, finalPath, sourcePath?}` | 记录待渲染台账 |
| `plan.cancel` | `{planId}` | 释放占名 |
| `ledger.append` | `{projectPath, events[]}` | 供原生渲染跟踪使用，`host` 强制为调用方 |
| `status.report` | 与现有状态文件相同的字段 | — |
| `app.open` | `{page?, projectPath?}` | 显示主窗口 |

补充规则：
- `plan` 产生的占名 2 分钟过期，`commit` 或 `cancel` 后释放。占名参与其他请求的命名计算。
- `notes.set` 和 `save.commit` 对 AE 保持旧插件语义：`star` 和 `note` 都为空时删除条目；另存时摘掉旧文件的标记；设 `main` 时清除其他 `main`。这些作为该调用的显式选项实现，**不改变桌面端自身的现有行为**。
- 桌面端 `EXCLUDE_RE` 与 AE `skipRe` 的排除范围不同。`files.list` 对 AE 沿用 AE 原来的范围，避免列表内容突然变化。
- 根目录之外的项目：旧 AE 插件允许操作当前工程所属的根外项目。`assertProjectPath` 会拒绝它。处理方式为：仅当该路径是通过 `project.resolve` 由当前打开文件向上找到、且符合项目识别条件时，才在本次会话内对该客户端放行。测试模式下仍受 `PST_TEST_ROOT` 限制。
- 根目录切换后的重映射（`findProjectInRootMatching`）收紧为：只在本次会话确实发生了根目录切换、且文件位于**上一个**根目录内时生效；匹配到多个候选时不自动选择。
- 测试模式下默认不启动接口服务，除非设置 `PST_BRIDGE=1`。

验收：单测覆盖鉴权、越界路径、超大请求、幂等、冲突、占名过期、每个方法的正常和失败路径。

### T4.2 后台启动

- 桌面端每次正常启动时写 `<userData>/bridge/launcher.json`：`{exePath, args, appVersion}`。
- 新增启动参数 `--background`：创建但不显示主窗口，托盘、悬浮球、接口服务照常启动。
- 已在运行时再次收到 `--background` 启动，`second-instance` 不弹出窗口。
- 插件发现服务不可用时，用 T2.3 选定的方法启动桌面端，最多等待 15 秒。同一面板 60 秒内最多自动拉起一次。
- 启动失败时面板显示“无法连接项目规范助手”和「重试」按钮。**新插件不回退到直接写文件。**

### T4.3 改造 AE 插件

保留面板布局、控件和文案。建议在原文件上分步替换，每步都能运行：

1. 加入通信客户端 `bridgeCall(method, params, timeoutMs)`。普通调用超时 2 秒。
2. 项目列表、识别、配置改用 `state.get`、`project.resolve`、`project.activate`、`config.patch`。
3. 「查看工程」列表改用 `files.list`。搜索和筛选留在插件内对已取回的列表进行。
4. 备注读写改用 `notes.get`/`notes.set`，冲突时沿用现有确认对话框，用户确认覆盖后带 `force:true` 重发。
5. 保存和输出改为 `plan → 宿主内执行 → commit`。用户取消或执行失败时调用 `plan.cancel`。
6. 删除插件内已被取代的命名、扫描、读写实现。

细节：
- 输入时的实时预览（`onChanging`）不得每个字符都同步请求。停止输入 300ms 后再请求，或只在打开命名对话框和确认时请求。对话框内若无法使用延时，就在失去焦点或点击确认时计算，并保证最终路径以核心结果为准。
- 输出的真实扩展名确定后，若与计划不同，重新 `plan` 一次。
- 工程已保存但 `commit` 失败：把该请求（含原 `id`）存入 `<userData>/bridge/outbox/`，提示用户，连接恢复后自动重发。
- 面板原有的定时检查改为调用 `changes.since`，间隔不小于 3 秒，失败时退避到 30 秒。任何宿主操作前都重新取一次最新状态。
- 插件文件头部写入版本常量和所需协议版本。

### T4.4 兼容与部署

- 接口服务对协议版本 1 保持向后兼容。插件要求的版本过高时提示升级桌面端。
- 未升级的 AE 插件以及 C4D、Blender 插件照旧工作，其写入由 T3.3 的外部变更检测捕获。
- 检查 `plugin-deploy.js` 和 `plugin-autosync.js`：新插件仍是单文件；自动同步只在内容变化时替换。
- 若 AE 正在运行导致无法替换，设置页提示重启 AE。

### T4.5 更新 AE 测试

- 为模拟测试提供一个假的 `bridge`，并对同一组用例在真实核心上跑契约测试，防止两边行为漂移。
- 旧模拟测试中针对已迁移逻辑的用例，迁移为核心单测；针对界面交互的用例保留并改为断言发出的请求。在第 11 章记录迁移对照，确保覆盖面不减少。
- 增加一个集成测试：模拟插件 ↔ 真实接口服务 ↔ 临时项目库。

### T4.6 替换 AE 工程识别（以 T2.5 结论为前提）

新建 `app/core/host-watch/`。

**探测**
- 用一个常驻的隐藏 PowerShell 子进程（或同等的低开销方式）每秒输出一行 JSON：各 AE 进程的 `pid`、启动时间、主窗口标题、是否响应、是否前台。不要每秒新开进程。
- 没有 AE 进程时降为每 5 秒检查一次。子进程退出后按退避重启，桌面端退出时一并结束。
- 只读，不向 AE 发送任何按键、点击或脚本。

**解析与匹配**，结果为 `{state, filePath?, confidence, candidates?}`：
1. 标题含完整路径且文件存在 → 确定。
2. 标题是省略路径或只有文件名 → 在已扫描工程中按文件名和可见路径片段匹配。唯一命中则采用。
3. 多个候选 → 若该进程最近一次插件上报的路径在候选中，采用上报；否则状态为“无法确定”。
4. 未保存工程 → 状态 `unsaved`。
5. 加载中或无响应 → 保持上一个结果，超过 30 秒显示“AE 正忙”。
- 新结果连续两次一致才生效。

**与插件上报合并**
- 输出结构与 `quicknote-core.parseStatusRaw` 的结果一致，`pickEffectiveStatus`、`pickFocusedDoc` 继续使用。
- 按进程维护稳定的 `docId`。同一进程从 `unsaved` 变为已保存、且该文件创建时间晚于进入 `unsaved` 的时间，则沿用 `docId`，使暂存备注能自动迁移。插件通过 `save.commit` 报告的保存同样触发迁移。
- 无法可靠关联的暂存备注继续保留，并在悬浮球里提供“移到当前工程”的手动操作。
- 多开时以前台 AE 为准。
- C4D、Blender 的状态处理不变。

**无法确定时**：悬浮球显示“未能识别当前 AE 工程”，列出候选并允许手动选择。不得悄悄沿用上一个工程。

**移除旧机制**（新识别通过真机验收之后）
- 插件中约 2377–4723 行的定时器自愈代码替换为一个简单的周期任务加面板事件触发。
- 停止使用 `AfterFX.exe -r` 外部唤醒。`ae-revive.js` 中可复用的解析函数迁入 `host-watch`，其余移除。
- 原生渲染队列跟踪（约 1467–2375 行）保留，改为通过 `ledger.append` 上报，并在每次用户操作面板和 `commit` 时补查一次。定时器停摆期间完成的渲染，在下一次补查时登记。向主人说明这一限制。

### T4.7 AE 真机验收清单

每项记录 AE 版本、结果、耗时：
1. 桌面端未运行时打开 AE 面板，桌面端在后台启动，主窗口不弹出。
2. 面板停靠状态下重启 AE。
3. 连续切换工程 20 次，悬浮球每次 5 秒内跟上。
4. 打开较大的工程；打开期间有提示框。
5. 未保存工程记一条速记，保存后速记出现在该工程上。
6. 简洁、标准两种模式下各保存一次；覆盖场景符合 T1.8。
7. 连续两次加入渲染队列，文件名不同；完成一次短渲染后台账和最近产出出现记录。
8. 「查看工程」中搜索、筛选、修改备注和标记、打开工程。
9. 桌面端与 AE 同时编辑同一备注，出现冲突提示。
10. 桌面端重启后，面板能自动恢复连接。
11. 挂机 30 分钟后切换工程仍能跟随。
12. 多开 AE（环境允许时）。
13. 全程无脚本错误弹窗。

本机没有的 AE 版本（以往问题多出在 AE 2026）列为未验证，请主人在对应电脑上抽查第 2、3、6、7 项。

### 第四阶段完成标准

T4.1–T4.7 通过；新 AE 插件源码中不再有直接写 `.project_notes.json`、`config.json`、`.project_ledger.ndjson` 的代码；`git diff` 确认 `c4d/`、`blender/` 无改动。

---

## 9. 第五阶段：完善与正式版

### T5.1 数据恢复界面与诊断

- 设置中新增“数据与备份”：查看各项目和配置的备份，预览条目数与时间，确认后恢复；“立即备份全部”。
- “导出诊断包”：打包日志、版本、配置结构摘要。默认把路径替换为占位符，不含备注内容和令牌。

### T5.2 可选改进（需先确认 Q3）

候选：台账时间线；按交付状态筛选产出；在资源管理器里改名后，依据台账中的文件指纹提示恢复关联；回退布局下悬浮球遮挡内容；产出备注统一存入项目内（目前无台账的产出备注存在 `config.outputNotes`）。每项单独立任务、单独验收。

### T5.3 更新包校验（需先确认 Q2）

- 有证书：配置 Authenticode 签名并校验发布者。
- 无证书：生成 Ed25519 密钥对。公钥内置在应用里，私钥由主人离线保管，**绝不进入仓库或安装包**。发布时对 `{version, 文件名, sha512}` 签名并随更新发布 `.sig` 文件。应用下载完成后、安装前校验，失败则拒绝安装并提示。
- 国内源和 GitHub 源都要带签名。把签名步骤写进发布流程。
- 验收：被篡改的安装包、缺失签名、版本不符均被拒绝。

### T5.4 界面代码整理与文档

- 把 `app/renderer/app.js` 按页面拆成若干普通脚本文件，保持现有全局接口和测试钩子可用。只搬移，不改行为。
- 更新 `README.md`、`ROADMAP.md`、`app/design/design.md`，新增 `docs/ARCHITECTURE.md` 说明核心模块、接口协议和数据文件。

### T5.5 发布 `3.0.0`

1. 发布候选版，主人日常试用达到 Q4 约定的时长。
2. 试用期内没有数据丢失和阻断性问题。
3. 经主人批准后更新版本号、合并、打标签、发布，并同步国内更新源。流程参照 `docs/HANDOFF.md` 中 RC46 的发布记录。

**后续**（不在本轮）：C4D、Blender 按第四阶段的方式接入，共用一份 Python 客户端。全部插件接入后，可以再评估是否收紧外部直写兼容，以及是否需要 SQLite 索引。

---

## 10. 测试手册

在 `app/` 目录下执行。先把 `TEMP`、`TMP` 和对应变量指向 `<TMP>` 并创建目录，跑完恢复环境变量。

```powershell
$env:PST_NAMING_TEST_TMP = "<TMP>\naming"   # 其余变量同理，先创建目录
node scripts/run-naming-unit.js
```

**单元测试（纯 Node）**

`npm run test:unit` 一次跑完全部单元测试，自动准备临时目录。

| 脚本 | 环境变量 | RC46 参考 |
| --- | --- | --- |
| `scripts/run-naming-unit.js` | `PST_NAMING_TEST_TMP` | 12 |
| `scripts/run-ledger-unit.js` | `PST_LEDGER_TEST_TMP` | 20 |
| `scripts/run-recent-outputs-unit.js` | `PST_RECENT_OUTS_TMP` | 7 |
| `scripts/run-tray-unit.js` | `PST_TRAY_OUT`（不设会写进仓库的 `screenshots/`） | 131 |
| `scripts/run-thumbnail-unit.js` | `PST_THUMB_TMP` | 25 |
| `scripts/run-plugin-ae-stub.js` | `PST_PLUGIN_TEST_TMP` | 63（T4.6 后 38） |
| `scripts/plugin_ae_quicknote_stub_test.js` | 使用系统临时目录 | 84（T4.6 后 72） |
| `scripts/run-json-store-unit.js` | `PST_STORE_TEST_TMP`（可选） | 第一阶段新增，19 |
| `scripts/run-ae-safety-unit.js` | 使用系统临时目录 | 第一阶段新增，29 |
| `scripts/run-demo-unit.js` | 使用系统临时目录 | 第一阶段新增，8 |
| `scripts/run-core-unit.js` | 使用系统临时目录 | 第三阶段新增，15 |
| `scripts/run-store-unit.js` | 使用系统临时目录 | 第三阶段新增，14 |
| `scripts/run-projects-unit.js` | 使用系统临时目录 | 第三阶段新增，6 |
| `scripts/run-rename-unit.js` | 使用系统临时目录 | 第三阶段新增，10 |
| `scripts/run-drafts-unit.js` | 使用系统临时目录 | 第三阶段新增，3 |
| `scripts/run-naming-service-unit.js` | 使用系统临时目录 | 第三阶段新增，13 |
| `scripts/run-bridge-unit.js` | 使用系统临时目录 | 第四阶段新增，21 |
| `scripts/run-compat-unit.js` | 使用系统临时目录 | 第四阶段新增，4 |
| `scripts/run-ae-bridge-unit.js` | 使用系统临时目录 | 第四阶段新增，26 |
| `scripts/run-ae-integration.js` | 使用系统临时目录 | 第四阶段新增，6 |
| `scripts/run-host-watch-unit.js` | 使用系统临时目录 | 第四阶段新增，21 |

**Electron 回归**（逐个运行，不要并行；运行时会占用窗口和焦点）

| 脚本 | 环境变量 | 何时必跑 |
| --- | --- | --- |
| `scripts/run-data-safety-e2e.js` | 使用系统临时目录 | 改存储、备份、异常保护或示例迁移（第一阶段新增） |
| `scripts/run-core-e2e.js` | 使用系统临时目录 | 改核心状态、事件、项目识别或草稿（第三阶段新增） |
| `scripts/run-bridge-e2e.js` | 使用系统临时目录 | 改接口服务或后台启动（第四阶段新增） |
| `scripts/run-rc23-regression.js` | `PST_RC23_REG_TEMP`、`PST_RC23_REG_OUT` | 改主进程或主界面 |
| `scripts/run-quicknote-regression.js` | `PST_QUICKNOTE_TEMP`、`PST_QUICKNOTE_OUT` | 改悬浮球、备注、状态 |
| `scripts/run-tray-regression.js` | `PST_TRAY_REG_TEMP`、`PST_TRAY_OUT` | 改托盘、启动、窗口 |
| `scripts/run-quicklocate-regression.js` | `PST_QUICKLOCATE_TEMP`、`PST_QUICKLOCATE_OUT` | 阶段结束 |
| `scripts/run-cards-group-regression.js` | `PST_CARDS_GROUP_TEMP`、`PST_CARDS_GROUP_OUT` | 改项目列表 |
| `scripts/run-plugin-e2e.js` | `PST_PLUGIN_E2E_TARGETS`、`PST_PLUGIN_E2E_SHOTS` | 改插件或部署 |
| `scripts/run-update-e2e.js` | `PST_UPDATE_E2E_TEMP`、`PST_UPDATE_E2E_SHOTS` | 改更新或升级 Electron |
| `scripts/run-update-source-e2e.js` | `PST_UPDATE_SOURCE_E2E_TEMP`、`PST_UPDATE_SOURCE_E2E_OUT` | 改更新 |

- 首次运行某个回归前，先读脚本开头，确认它使用隔离数据。
- “完整回归”= 全部单元测试 + data-safety-e2e + core-e2e + rc23、quicknote、tray、plugin-e2e + 上表中其他与本阶段相关的回归。
- 语法检查：改过的 JS 跑 `node --check`；JSX 复制为 `.js` 后检查，并搜索 ES3 禁用语法。
- 回归偶发失败时，在未改动的基线上用同样条件复跑对照，再下结论。

---

## 11. 进度记录

> 执行者每完成一个任务就更新本章。中途停下时，写清楚停在哪里。

### 11.1 当前指针

- 当前阶段：第四阶段（AE 插件接入核心）已完成，待主人确认是否开始第五阶段
- 当前分支：`refactor/p4-ae`（从 `refactor/p3-core` 拉出，主人已同意本阶段在本地按任务提交）
- 下一步：等主人确认是否开始第五阶段
- 阻塞：无

### 11.2 任务状态

状态取值：未开始 / 进行中 / 待验收 / 完成 / 阻塞 / 跳过

| 任务 | 状态 | 日期 | 分支/提交 | 验证结果与备注 |
| --- | --- | --- | --- | --- |
| T1.0 准备与基线 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | 8 组单测全部通过：naming 12、ledger 20、recent 7、tray 131、thumb 25、revive 305、ae-stub 63、ae-quicknote 84 |
| T1.1 统一日志 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | app/core/logger.js；run-json-store-unit 5/5 |
| T1.2 AE 安全 JSON 解析 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | run-ae-safety-unit 6/6；两套 AE 模拟测试通过 |
| T1.3 桌面端安全存储 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | app/core/json-store.js、main.js、preload.js、renderer；run-json-store-unit 15/15，run-data-safety-e2e 15/15，rc23 967/967 |
| T1.4 AE 端安全读写 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | ae/项目规范助手.jsx 与两套模拟宿主；run-ae-safety-unit 14/14，ae-stub 63/63，ae-quicknote 84/84；AE 2025 真机验证中文路径保存备注、原子替换、锁和恢复 |
| T1.5 外部异常修改保护 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | app/core/notes-guard.js、main.js、preload.js、app.js；run-json-store-unit 19/19，run-data-safety-e2e 23/23 |
| T1.6 示例目录迁移 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | app/core/demo-storage.js、sample-projects.js、updater.js、main.js、installer/installer.nsh；run-demo-unit 8/8，run-data-safety-e2e 24/24；NSIS 迁移逻辑在隔离脚本中验证了同盘和跨盘，并确认可随 electron-builder 编译；未做真实覆盖安装验证，发版前请先手动备份 |
| T1.7 渲染队列防撞名 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | ae/项目规范助手.jsx、app/naming-core.js；run-ae-safety-unit 20/20，naming 12/12，ae-stub 63/63；AE 2025 真机连续入队两次得到 `_1230` 和 `_1230_2` |
| T1.8 覆盖处理 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | ae/项目规范助手.jsx；工程覆盖前确认并备份，输出覆盖前确认；run-ae-safety-unit 25/25，ae-stub 63/63；AE 2025 真机验证取消输出覆盖和工程覆盖前备份（确认框在测试副本中自动应答） |
| T1.9 保留冲突基线 | 完成 | 2026-12-30 | `refactor/p1-data-safety` | ae/项目规范助手.jsx；run-ae-safety-unit 28/28，ae-stub 63/63 |
| T2.1 标题识别验证 | 完成 | 2026-12-30 | `refactor/p2-poc` | AE 2025 通过；路径超过 100 字符时保留前 22 和后 73 字符；标题 0.6 秒内稳定 |
| T2.2 通信验证 | 完成 | 2026-12-30 | `refactor/p2-poc` | 选 A（HTTP）：200/200，P95 3ms；B（文件信箱）200/200，P95 20ms |
| T2.3 后台启动验证 | 完成 | 2026-12-30 | `refactor/p2-poc` | explorer.exe 打开快捷方式；完整主进程 1.8–1.9 秒可用，AE 退出后存活 |
| T2.4 性能基线 | 完成 | 2026-12-30 | `refactor/p2-poc` | buildState 中位数：50×200 为 1.2 秒，200×200 为 5.5 秒 |
| T2.5 结论 | 完成 | 2026-12-30 | `refactor/p2-poc` | docs/refactor/P2_REPORT.md |
| T3.1 升级 Electron | 完成 | 2026-12-30 | `refactor/p3-core` | Electron 45.8.3、electron-builder 26.18.0、electron-updater 6.8.11；单测 702/702，data-safety-e2e 通过，rc23 967、quicknote 852、tray 230、plugin 65、quicklocate 230、cards 138、update 58、update-source 338 全部通过；NSIS 安装包构建成功；旧版覆盖升级未验证 |
| T3.2 拆分 main.js | 完成 | 2026-12-30 | `refactor/p3-core` | 拆出 app/core/ 下 10 个模块和 createCore 入口；特征测试 run-core-unit 15/15，data-safety-e2e 通过，rc23 967、quicknote 852、tray 230 全部通过 |
| T3.3 统一状态与事件 | 完成 | 2026-12-30 | `refactor/p3-core` | run-store-unit 14/14，run-core-e2e 同步检查通过；200 项目库后台扫描 1.7 秒，事件循环延迟 P95 16ms；data-safety-e2e、tray 230 通过；rc23 首轮 3 项、quicknote 首轮 1 项失败已修复，修复后与 T3.4–T3.8 合并复跑，结果见 11.4 |
| T3.4 统一项目识别 | 完成 | 2026-12-30 | `refactor/p3-core` | run-projects-unit 6/6，run-core-unit 15/15，run-core-e2e dup 通过 |
| T3.5 台账上限 | 完成 | 2026-12-30 | `refactor/p3-core` | run-ledger-unit 21/21 |
| T3.6 改名保持关联 | 完成 | 2026-12-30 | `refactor/p3-core` | run-rename-unit 10/10 |
| T3.7 新鲜度与草稿 | 完成 | 2026-12-30 | `refactor/p3-core` | run-drafts-unit 3/3，run-core-e2e drafts 通过 |
| T3.8 核心命名服务 | 完成 | 2026-12-30 | `refactor/p3-core` | run-naming-service-unit 13/13，与旧 JSX 生成的 465 条样例一致 |
| T3.9 清理 | 完成 | 2026-12-31 | `refactor/p3-core` | 新增 npm run test:unit；quicknote 默认超时由 360 秒调到 900 秒（实测约 430 秒）；删除 22 个失效的旧回归和截图脚本及其入口；清理后单测 764/764、rc23 967/967、update-e2e 58/58 |
| T4.1 本机接口 | 完成 | 2026-12-31 | `refactor/p4-ae` | app/core/bridge/；run-bridge-unit 20/20，run-bridge-e2e 13/13 |
| T4.2 后台启动 | 完成 | 2026-12-31 | `refactor/p4-ae` | --background、launcher.json、launch.lnk；run-bridge-unit 21/21，run-bridge-e2e 26/26；插件侧随 T4.3 |
| T4.3 改造 AE 插件 | 完成 | 2026-12-31 | `refactor/p4-ae` | 插件改为经接口读写，删除内置命名、扫描和存储；run-plugin-ae-stub 63/63，run-ae-safety-unit 29/29，quicknote 84/84 |
| T4.4 兼容与部署 | 完成 | 2026-12-31 | `refactor/p4-ae` | 协议兼容列表、占用时提示重启 AE；run-compat-unit 4/4，plugin-autosync 80/80，plugin-e2e 66/66 |
| T4.5 更新 AE 测试 | 完成 | 2026-12-31 | `refactor/p4-ae` | 假服务与契约测试、真实 HTTP 集成测试；run-ae-bridge-unit 21/21，run-ae-integration 6/6；对照见 11.5 |
| T4.6 替换工程识别 | 完成 | 2026-12-31 | `refactor/p4-ae` | app/core/host-watch/；移除定时器自愈和 ae-revive；run-host-watch-unit 21/21，run-ae-bridge-unit 26/26，run-plugin-ae-stub 38/38，quicknote 72/72；AE 2025 不加载插件初验 13/13，跟随 1.4–1.8 秒 |
| T4.7 真机验收 | 完成 | 2026-12-31 | `refactor/p4-ae` | AE 2025 真机 13/13 通过，含停靠面板重启；完整回归通过。见 docs/refactor/P4_ACCEPTANCE.md |
| T5.1 恢复界面与诊断 | 未开始 | | | |
| T5.2 可选改进 | 未开始 | | | 等待 Q3 |
| T5.3 更新包校验 | 未开始 | | | 等待 Q2 |
| T5.4 整理与文档 | 未开始 | | | |
| T5.5 发布 3.0.0 | 未开始 | | | 等待 Q4 |

### 11.3 决策与偏差记录

| 日期 | 关联项 | 决定或偏差 | 原因 | 主人已确认 |
| --- | --- | --- | --- | --- |
| 2026-12-30 | D2、D4–D9 | 见第 1.2 节 | 方案讨论结论 | 是 |
| 2026-12-30 | D1、D3、D10、D11 | 见第 1.2 节 | 整体方案的技术路线，讨论中主人未提出异议 | 随开工确认 |
| 2026-12-30 | 第一阶段 | 开工，允许在本地开发分支按任务提交 | 主人选择 | 是 |
| 2026-12-30 | Q1 | 工程文件覆盖前二次确认并自动备份；渲染输出覆盖前二次确认 | 主人选择 | 是 |
| 2026-12-30 | T1.3 | `saveConfigObject` 记录读取时的快照，保存时在锁内只合并改动过的键，以此替代逐个改写调用点 | 效果等同 `updateConfig`，改动面更小 | 否（实现细节） |
| 2026-12-30 | T1.5 | 除已监听项目外，每次 `buildState` 都按文件指纹检查全部项目；恢复时保留骤减后新增的条目 | 覆盖更全，避免恢复时丢掉新备注 | 否（实现细节） |
| 2026-12-30 | T1.6 | 下一次发布说明必须写明：“升级前请手动备份安装目录下的 DemoProjects” | 从 RC46 及更早版本升级的保护 | 是，已写入 RC47 发布说明 |
| 2026-12-30 | 第一阶段完成标准 | quicknote 回归 11 项失败按环境问题处理，未修改测试断言 | 未改动的基线在同样条件下复现相同的 11 项；本阶段未改悬浮球窗口与交互代码 | 是，知悉后同意发布 RC47 |
| 2026-12-30 | 第 10 章 quicknote | 修改测试脚本以排除鼠标环境干扰：位置采样期间屏蔽球的悬停；面板点击未送达且独立探测窗口也收不到时改用回退点击，并在汇总中注明 | 消除与产品无关的失败；独立窗口能收到而面板收不到时仍判失败 | 是 |
| 2026-12-30 | 第二阶段 | 开工 | 主人指示 | 是 |
| 2026-12-30 | T2.1 | 文件名超过 73 字符时标题中的文件名不完整，仍判为通过，T4.6 改为按首尾片段匹配 | 仍有路径开头和文件名结尾可用于匹配 | 是 |
| 2026-12-30 | T2.2 | 选 A。连接失效端口固定阻塞约 2 秒，T4.1 用心跳时间避开 | 读取超时可控在 1 秒；失效端口只在异常退出后出现 | 是 |
| 2026-12-30 | T2.3 | T4.2 额外生成带 `--background` 的快捷方式，由 explorer.exe 打开 | 无弹窗且不继承 AE 环境 | 是 |
| 2026-12-30 | 第 3.1 节 | 第二阶段结束只跑单元测试 | 本阶段未改产品代码和现有测试 | 否 |
| 2026-12-30 | 第三阶段 | 开工，允许在本地开发分支按任务提交 | 主人选择 | 是 |
| 2026-12-30 | T3.1 | 测试钩子在 outlineStyle 为 none 时把 outlineWidth 归一为 0px，quicklocate 断言保持原样 | 新版 Chromium 对无描边元素返回计算宽度 3px，实际仍无描边 | 否（实现细节） |
| 2026-12-30 | T3.1 | installer.nsh 在复用 _CHECK_APP_RUNNING 前补调 IS_POWERSHELL_AVAILABLE | electron-builder 26 的模板要求自定义宏自行调用 | 否（实现细节） |
| 2026-12-30 | T3.1 | npm ci 后 Electron 二进制在首次运行时下载，也可手动执行 npx install-electron；需要 Node 22.12 以上 | 新版 Electron 取消了 postinstall 下载 | 否（实现细节） |
| 2026-12-30 | T3.2 | 每个模块搬完后跑特征测试和 data-safety-e2e，全部搬完后再跑 rc23、quicknote、tray | 逐模块跑完整回归耗时过长；特征测试固定了被搬函数的输入输出 | 否（实现细节） |
| 2026-12-30 | T3.2 | runCapture 及其内嵌场景仍留在 main.js | 计划中为可选项，保留可减少对回归入口的改动 | 否（实现细节） |
| 2026-12-30 | T3.3 | 小规模项目库在 getState 时等待最新扫描（全量 ≤600ms），悬浮球同步读取在 ≤150ms 内就地复核；更大规模直接读内存并后台复核。本机写入后直接读内存 | 保持小库下与原先一致的即时性，大库不阻塞 | 否（实现细节） |
| 2026-12-30 | T3.3 | T3.3–T3.8 各自跑对应单测和专项回归，rc23、quicknote 等长回归在合并后的代码上统一跑 | 逐任务跑长回归耗时过长 | 否（实现细节） |
| 2026-12-30 | T3.3 | regression-quicknote 中“全部项目扫描”一项：总耗时 <200ms 时不再要求采样次数 >5 | 扫描移入工作线程后约 34ms 完成，凑不够采样；卡顿上限不变 | 否（实现细节） |
| 2026-12-30 | T3.4 | run-core-unit 比对基线时略去新增的 key、code、projectCode、hiddenCopies，并断言无重复时 id 等于 code | 基线录制于新增字段之前 | 否（实现细节） |
| 2026-12-30 | T3.4 | 切换显示的副本时，若原副本是当前项目，则当前项目随之切到新显示的一份 | 避免当前项目指向被隐藏的目录 | 否（实现细节） |
| 2026-12-30 | T3.5 | run-ledger-unit 中锁定旧上限和“只读前 N 行”的断言改为新上限和“只读最后 N 行” | 计划要求 | 否（实现细节） |
| 2026-12-30 | T3.6 | 仅在该工程有备注或已存在工程备忘.txt 时同步备忘；项目暂不可访问时保留改名记录；同一项目有未完成的改名记录时拒绝新的改名 | 避免凭空生成备忘文件和关联错乱 | 否（实现细节） |
| 2026-12-30 | T3.7 | 悬浮球手动改选下拉工程时，正在写的内容跟随新选择（新工程已有草稿除外）；重开面板时保留有未保存内容的手选工程 | 保留“先写后选”的用法，并避免重开后内容被写到别的工程 | 否（实现细节） |
| 2026-12-30 | T3.7 | 悬浮球详情子页主动返回或切页签视为放弃草稿；收起面板或项目切换时保留 | 沿用原有的主动离开即放弃 | 否（实现细节） |
| 2026-12-30 | T3.7 | 产出备注保存增加可选的 baseNote 冲突检测 | 让恢复的产出备注草稿也能沿用原基线 | 否（实现细节） |
| 2026-12-30 | T3.7 | regression-quicknote 中“状态刷新保留草稿”一组：先验证手选工程的草稿留在原工程并可返回，再在默认工程上执行原有断言；另有 3 处断言只改描述，把“清空/丢弃草稿”改为“输入框为空” | 计划要求草稿按工程分别保留，原用例期望手选工程的内容跟着出现在另一个工程上 | 否（实现细节） |
| 2026-12-31 | T3.3 | 根目录失效再恢复（如配置损坏后从备份恢复）时，由核心重新挂上原先登记的项目监听 | 完整回归发现此时监听丢失，外部修改要等 15 秒轮询才被发现 | 否（实现细节） |
| 2026-12-31 | T3.9 | 在 package.json 同时增加 e2e:core，用于运行本阶段新增的核心端到端测试 | 方便复跑 | 否（实现细节） |
| 2026-12-31 | T3.9 | 删除 22 个已失效的旧回归和截图脚本（清单见 11.4），连同 main.js 入口、package.json 条目和对应启动脚本 | 这些脚本已无法通过，现由 rc23 等回归覆盖 | 是 |
| 2026-12-31 | 第四阶段 | 开工，允许在本地开发分支按任务提交 | 主人选择 | 是 |
| 2026-12-31 | T4.1 | “设 main 时清除其他 main”只在 save.commit 生效，notes.set 不清除 | 旧插件只在另存时这样做，按 1.4 节保持原样 | 否（实现细节） |
| 2026-12-31 | T4.1 | planId 自带计划内容并签名，已提交记录存于 bridge/commits.json；补发的提交在重启或切根后仍落到原项目 | 保证 outbox 中的提交跨重启可重发且不重复 | 否（实现细节） |
| 2026-12-31 | T4.1 | 增加可选参数：plan 的 preview（不占名）和 replacePlanId；state.get 的 previousProject；ledger.append 的 sourcePath、frames、fallbackMinMtime | 预览不占用名字；保留切根后沿用原项目和原生渲染去重的旧行为 | 否（实现细节） |
| 2026-12-31 | T4.1 | status.report 的路径只校验格式；ledger.append 继续接受项目外产出路径；commit 内台账或备注写入失败以 ledgerError、noteError 返回 | 沿用旧插件行为；这些路径只作记录，工程已落盘后不把整次提交判为失败 | 否（实现细节） |
| 2026-12-31 | T4.1 | 重映射按同名、同编号字段、同编号前缀逐级匹配，某一级有多个候选即视为歧义并保留原项目；project.activate 只接受根内项目 | 保留旧的匹配优先级；桌面端无法把根外项目设为当前项目 | 否（实现细节） |
| 2026-12-31 | T4.2 | 测试模式下只在指定 PST_BRIDGE_LAUNCH_SCRIPT 时生成快捷方式；插件侧的拉起、等待和重试随 T4.3 实现 | 资源管理器启动不继承隔离环境，避免误开真实数据 | 否（实现细节） |
| 2026-12-31 | T4.3 | 离线时把右上角「刷新」按钮临时改为「重试」 | 保留面板布局，不新增控件 | 否（实现细节） |
| 2026-12-31 | T4.3 | 只在打开面板和用户操作时自动拉起桌面端，定时器只尝试重连 | 用户主动退出桌面端后不被反复拉起，也不在后台阻塞 AE | 否（实现细节） |
| 2026-12-31 | T4.3 | 轮询只对配置和当前项目变化刷新面板 | 沿用旧面板的刷新范围，避免打断编辑；备注在操作前重读 | 否（实现细节） |
| 2026-12-31 | T4.3 | 原生渲染事件也进入 outbox；无法再提交的记录改名 .failed 保留；超过 1000 帧改用紧凑格式 framePack 并分批发送 | 不丢记录，也不让单条坏记录或超大请求阻塞后续补发 | 否（实现细节） |
| 2026-12-31 | T4.3 | 配置损坏期间面板沿用上一次正常的配置，不再回退旧工具目录配置 | 新插件只依赖桌面端 | 否（实现细节） |
| 2026-12-31 | T4.4 | AE 运行中仍按原决定跳过自动同步，只在提示中补充重启 AE；文件被占用时给出单独提示 | 不改变 RC39 已确认的自动同步策略 | 否（实现细节） |
| 2026-12-31 | T4.5 | 旧模拟用例保留在原文件，改为驱动真实核心；请求断言集中在 run-ae-bridge-unit | 逐条改写 63 组旧用例收益小，保留原断言更能保证覆盖面不减少 | 否（实现细节） |
| 2026-12-31 | T4.6 | 常见语言的“无标题项目”标题直接判为未保存；其他不带路径的文件名先按名称匹配，匹配不到视为未保存 | 兼容其他语言界面的 AE | 否（实现细节） |
| 2026-12-31 | T4.6 | 只有无响应、出现“打开项目”进度框，或主窗口被禁用且标题为空时才保持上一个结果；标题持续为空 5 秒后清除 | 真机上缺失效果提示框出现时标题已是新工程，普通弹窗不应阻止跟随 | 否（实现细节） |
| 2026-12-31 | T4.6 | 各 AE 进程的 docId 存入 userData/host-watch.json，桌面端重启后同一进程、同一工程沿用 | 重启后暂存备注仍能自动迁移 | 否（实现细节） |
| 2026-12-31 | T4.6 | 插件确认保存前后是同一 docId 时也沿用跟踪中的 docId | 覆盖已有文件等创建时间不满足条件的保存仍能迁移 | 否（实现细节） |
| 2026-12-31 | T4.6 | 无法确定且没有任何匹配时，列出当前项目最近修改的 6 个工程供手动选择 | 否则用户无从选择 | 否（实现细节） |
| 2026-12-31 | T4.6 | 探测中断超过 20 秒时回退到插件上报；测试模式下仅在 PST_HOST_WATCH=1 时启用 | 探测失效时保留旧能力，并避免回归测试读到本机 AE | 否（实现细节） |
| 2026-12-31 | T4.6 | 周期任务超过 10 秒未运行时，由面板事件或用户操作重新挂上；两次检查间隔超过 10 秒时，渲染补查范围放宽到上一次检查 | 让停摆期间完成的渲染能在补查时登记 | 否（实现细节） |
| 2026-12-31 | T4.6 | 删除针对定时器自愈和外部唤醒的旧用例（run-plugin-ae-stub 25 组、quicknote 相关断言、run-ae-revive-unit）；保留的标题解析用例迁入 run-host-watch-unit；RC43 一处断言改为检查新的日志格式 | 被测机制已按计划移除 | 否（实现细节） |
| 2026-12-31 | T4.7 | 修复桌面端备注冲突选择“取消”后，排队中的重复保存仍覆盖别处内容的问题 | 验收第 9 项发现的既有缺陷，修复后行为与确认框的说明一致 | 否（修复缺陷） |
| 2026-12-31 | T4.7 | 第 2 项暂未验证，只用浮动副本做了重启检查 | 停靠测试需要替换已部署插件，等待主人同意 | 否 |
| 2026-12-31 | T4.7 | rc23 的 ledger 段和 quicknote 的 DPI 段只单独复跑失败段 | 前者因测试窗口失焦弹出原生冲突框而阻塞 26 分钟，连带使依赖时间的断言失败；后者因光标停在屏幕中心触发悬停。复跑均通过 | 否 |
| 2026-12-31 | T4.7 | 主人同意后临时替换已部署插件，补测停靠面板重启并通过；测完恢复原插件并核对哈希 | 停靠测试需要 AE 从 ScriptUI Panels 加载插件；测试副本只改数据目录到隔离位置 | 否 |

### 11.4 交接日志模板

每次收工在此追加一段，并按 `AGENTS.md` 同步更新 `docs/HANDOFF.md` 的摘要：

```
### YYYY-MM-DD <任务编号>
- 做了什么：
- 改动文件：
- 验证（命令 + 通过数）：
- 未验证：
- 停在哪里 / 下一步：
```

### 2026-12-30 第一阶段（T1.0–T1.9）
- 做了什么：完成第一阶段全部任务。统一日志、AE 安全 JSON 解析、桌面端与 AE 端安全读写和备份、备注被外部骤减时的保护、示例目录移出安装目录、渲染队列防撞名、覆盖前确认（工程文件另做备份）、刷新时保留冲突基线。
- 改动文件：`app/core/`、`app/installer/installer.nsh`、`app/main.js`、`app/preload.js`、`app/sample-projects.js`、`app/updater.js`、`app/naming-core.js`、`app/package.json`、`app/renderer/`、`ae/项目规范助手.jsx`、`app/scripts/` 下的测试。代码提交 `ae994dc`–`a445dc0`。
- 验证（命令 + 通过数）：
  - `node --check` 17/17；JSX 语法检查和新增代码 ES3 禁用语法扫描通过。
  - 11 组单元测试 702/702：原有 8 组与基线一致，json-store 19、ae-safety 28、demo 8。
  - Electron 回归：data-safety-e2e 24/24、rc23 967/967、tray 230/230、plugin-e2e 65/65、quicklocate 230/230、cards-group 138/138、update-e2e 58/58、update-source-e2e 338/338。
  - quicknote 830/842。主流程 732/743，DPI 三档 89/89，备注与配置相关检查全部通过。失败的 11 项都是 RC46 悬浮球用例：7 项因光标停在屏幕中心触发悬停上移 1.5px，4 项因系统注入的鼠标点击没有送达任何窗口（独立的测试窗口同样收不到）。另一项“临时状态目录”是主流程失败的连带结果，隔离检查本身通过。
  - quicknote 补充验证：被跳过的 persist 单独补跑 10/10。在仓库外的副本中只跑 RC46 段：基线 `479317c` 复现相同 11 项失败；当前代码把光标移开并改用测试自带的回退点击后 42/42。
  - AE 2025 真机：中文路径下的 JSON 解析、原子替换、锁与恢复、保存工程、保存备注、连续入队两次、取消输出覆盖、工程覆盖前备份。
- 未验证：NSIS 真实覆盖安装；quicknote 中 4 项真实系统鼠标点击；AE 中人工点击确认框；AE 2025 以外的版本。
- 停在哪里 / 下一步：`refactor/p1-data-safety` 已推送到 GitHub，未合并 `main`。等主人确认发布 RC 和开始第二阶段。发版前在鼠标输入正常的环境重跑完整 quicknote，并在发布说明中提醒备份 `DemoProjects`。

### 2026-12-30 发布 RC47
- 做了什么：版本号升到 `3.0.0-rc.47`（`c66415a`），发布 GitHub Release `v3.0.0-rc.47`。
- 改动文件：`app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js`。
- 验证（命令 + 通过数）：升级版本号后 rc23 967/967、update-e2e 58/58、data-safety-e2e 24/24。安装包内 169 个程序文件和 7 个插件相关文件与源码一致。发版前重跑完整 quicknote 仍为 830/842，失败项与基线复现的 11 项相同。
- 未验证：同上一节。
- 停在哪里 / 下一步：RC47 已上传国内静态源；分支未合并 `main`。等主人确认是否开始第二阶段。

### 2026-12-30 修正 quicknote 环境性失败
- 做了什么：见第 11.3 节。只改测试，产品代码未变。
- 改动文件：`app/regression-quicknote.js`、`app/scripts/run-quicknote-regression.js`。
- 验证（命令 + 通过数）：完整 quicknote 852/852，其中 6 处面板点击因本机拦截系统注入点击而走回退。在副本中让光标一直停在球上：模拟环境拦截 42/42，模拟正常送达 42/42，模拟仅面板收不到点击时对应 4 项按预期失败。
- 未验证：最终版本下完整走一遍真实系统点击路径（中途一版曾有 5 处真实点击通过）。
- 停在哪里 / 下一步：等主人确认是否合并 `main`、是否开始第二阶段。

### 2026-12-30 第二阶段（T2.1–T2.5）
- 做了什么：在 AE 2025 上验证标题识别、插件通信和后台启动，测量扫描性能基线，结论写入报告。
- 改动文件：`experiments/p2/`、`docs/refactor/P2_REPORT.md`、`docs/REFACTOR_PLAN.md`。
- 验证（命令 + 通过数）：`experiments/p2/` 下各脚本实际运行，数字见报告；11 组单元测试 702/702。
- 未验证：见报告“未覆盖”一节；本阶段未重跑 Electron 回归。
- 停在哪里 / 下一步：主人已确认结论，等确认是否开始第三阶段。T4.1、T4.2、T4.6 开工前先读报告中的补充要求。

### 2026-12-31 第三阶段（T3.1–T3.9）
- 做了什么：升级 Electron；把业务逻辑拆到 `app/core/`；统一内存状态、后台扫描和变更事件；统一项目识别；提高台账上限；改名时同步关联；修复界面数据过期并持久化草稿；移植核心命名服务；增加 `test:unit`。
- 改动文件：`app/core/`、`app/main.js`、`app/preload.js`、`app/quicknote-*.js`、`app/ledger-core.js`、`app/renderer/`、`app/installer/installer.nsh`、`app/package.json`、`app/package-lock.json`、`app/regression-quicknote.js`、`app/scripts/` 下的测试。代码提交 `a84269d`–`60e7477`。AE、C4D、Blender 插件未改。
- 验证（命令 + 通过数）：
  - `node --check` 38/38；`npm run test:unit` 17 组 764/764。
  - core-e2e 60/60；200 项目、4 万工程的模拟库后台全量扫描 1.8 秒，事件循环延迟 P95 17ms。
  - data-safety-e2e 23/23（修复监听问题后连续 3 次）、rc23 967/967、quicknote 853/853、tray 230/230、quicklocate 230/230。
  - plugin-e2e 65/65、cards-group 138/138、update-e2e 58/58、update-source-e2e 338/338（在最后一处监听修复之前运行）。
  - NSIS 安装包构建成功，包内 187 个程序文件和 7 个插件文件与源码一致；打包后的程序在隔离目录启动，主窗口、悬浮球和扫描工作线程正常。
- 未验证：NSIS 真实覆盖安装；真实 AE 环境下的桌面端联动；4 万工程时通过 IPC 读取完整状态约 3.5 秒（核心内组装约 80ms），本阶段未优化。
- 已删除的旧脚本（均在 `main.js` 有入口，但已无法通过）：
  - 调用了已删除的界面测试接口：`regression-rc21.js`、`shot-capture-rc8.js`、`shot-capture-rc9.js`、`shot-capture-rc10.js`、`shot-capture-rc14.js`、`shot-capture-rc21.js`。
  - 隔离试跑失败：`regression-rc15/16/17/18/22.js`；`shot-capture.js`、`shot-capture-rc6/7/11/12/13/15/16/17/22.js`。
  - 未试跑：`shot-capture-rc18.js`（会真实拖动鼠标）。
  - 保留 `regression-rc23.js`、`shot-capture-rc23.js`。已一并清理 `main.js` 入口、`package.json` 条目和 `scripts/run-rc*` 对应启动脚本。清理后复跑单测、rc23、update-e2e 全部通过。
- 停在哪里 / 下一步：`refactor/p3-core` 已推送到 GitHub，未合并 `main`、未发版。等主人确认第三阶段结果，以及是否开始第四阶段。

### 2026-12-31 发布 RC48
- 做了什么：版本号升到 `3.0.0-rc.48`（`d3ab2e1`），发布 GitHub Release `v3.0.0-rc.48`，并同步国内静态源。
- 改动文件：`app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js`。
- 验证（命令 + 通过数）：发版前在隔离环境模拟界面操作 46/46，AE 2025 真机联动 25/25（保存、备注同步、切换工程与项目、草稿保留、真实渲染后的产出关联、改名后关联保持）。升级版本号后 `npm run test:unit` 17/17 组、core-e2e 60/60、data-safety-e2e 23/23、rc23 967/967、update-e2e 58/58、plugin-e2e 65/65、cards-group 138/138。安装包内 185 个程序文件和 7 个插件相关文件与源码一致，打包后的程序可在隔离目录启动。
- 未验证：NSIS 真实覆盖安装；AE 中人工点击面板；AE 2025 以外的版本。
- 停在哪里 / 下一步：分支未合并 `main`。主人已同意开始第四阶段。

### 2026-12-31 第四阶段（T4.1–T4.7）
- 做了什么：新增本机接口服务和后台启动；AE 插件改为经接口访问核心；明确协议兼容范围；更新 AE 测试；改为以窗口标题识别 AE 工程，移除定时器自愈和外部唤醒；修复桌面端取消备注冲突后仍覆盖的问题。
- 改动文件：`ae/项目规范助手.jsx`、`app/core/`、`app/main.js`、`app/quicknote-*.js`、`app/open-engineering-status.js`、`app/plugin-*.js`、`app/renderer/`、`app/package.json`、`app/scripts/`、`docs/refactor/P4_ACCEPTANCE.md`；删除 `app/ae-revive.js`。代码提交 `fa80e7a` 起。`c4d/`、`blender/` 无改动。
- 验证（命令 + 通过数）：
  - `node --check` 43/43；`npm run test:unit` 21 组 501/501；plugin-autosync 80/80。
  - core-e2e 65/65、bridge-e2e 26/26、data-safety-e2e 23/23、tray 230/230、quicklocate 230/230、plugin-e2e 66/66。
  - rc23 首轮 966/967，ledger 段单独复跑 291/291；quicknote 主流程 744/744、persist 10/10，DPI 三档首轮受光标悬停干扰，移开光标后复跑 89/89。
  - AE 2025 真机验收 13 项通过，明细见 `docs/refactor/P4_ACCEPTANCE.md`。第 2 项在临时替换已部署插件后补测：停靠面板随 AE 重启自动加载并连接，切换工程 1.3 秒跟随；测完恢复原插件，哈希与替换前一致。
  - 插件源码中已无 `config.json`、`.project_notes.json`、`.project_ledger.ndjson` 字样，写文件只剩 outbox、诊断日志和剪贴板临时文件。
- 未验证：AE 2025 以外的版本；人工点击 AE 面板；安装包构建与安装版后台启动；cards-group、update、update-source 回归（本阶段未改相关功能）。
- 停在哪里 / 下一步：第四阶段完成。改动在 `refactor/p4-ae`，未合并 `main`、未发版。等主人确认是否开始第五阶段。

### 11.5 AE 测试迁移对照（T4.5）

T4.5 时原有用例全部保留（T4.6 的删减见表末）。`run-plugin-ae-stub.js` 接到同进程的真实核心，继续按最终结果断言；新增的 `run-ae-bridge-unit.js` 断言插件发出的请求，其中契约和界面用例在假服务与真实核心上各跑一遍。

| 原覆盖内容 | 原位置 | 现在的位置 |
| --- | --- | --- |
| 命名规则、序号递增、跨天、两种模式 | run-plugin-ae-stub | 原用例保留；另有 run-naming-service-unit、run-naming-unit |
| 保存与输出台账、非标准项目不写 | run-plugin-ae-stub | 原用例保留；run-bridge-unit 的 save.commit、output.commit |
| 原生渲染去重、序列帧基线 | run-plugin-ae-stub | 原用例保留；run-bridge-unit 的 ledger.append；run-ae-bridge-unit 的大批量帧 |
| 切根重映射、根外项目 | run-plugin-ae-stub | 原用例保留；run-bridge-unit 的重映射与根外放行 |
| 工程列表范围与排序 | run-plugin-ae-stub | 原用例保留；run-bridge-unit 的 files.list |
| JSON 解析 | run-ae-safety-unit | 原位保留，序列化改测紧凑格式 |
| 损坏文件、未知字段、备份、中断恢复、锁 | run-ae-safety-unit | 原位改为经接口调用；底层细节在 run-json-store-unit。备份保留数按核心的 20 份；写入中途失败在接口层模拟 |
| 队列避让序号 | run-ae-safety-unit | 原位改为经 output.plan 断言 |
| 备注冲突基线 | run-ae-safety-unit | 原位保留；run-bridge-unit 的 notes.set |
| 状态文件、多实例、镜像 | plugin_ae_quicknote_stub_test | 原位保留；run-bridge-unit 的 status.report |
| 回退旧工具目录写状态 | plugin_ae_quicknote_stub_test | 行为已取消，改为断言离线不写文件、恢复后重新上报 |
| noteUpdatedAt、摘标记、主工程唯一 | plugin_ae_quicknote_stub_test | 原位改调核心；run-bridge-unit 的 save.commit |
| 对话框计算失败、状态写入失败 | run-plugin-ae-stub | 原位改为由接口注入失败 |
| 连接、拉起、轮询退避、预览防抖、outbox | 无 | run-ae-bridge-unit、run-ae-integration |
| 定时器自愈、看门狗、外部唤醒（T4.6） | run-plugin-ae-stub、plugin_ae_quicknote_stub_test、run-ae-revive-unit | 机制已移除；周期任务与补查在 run-ae-bridge-unit，工程识别和标题解析在 run-host-watch-unit |
