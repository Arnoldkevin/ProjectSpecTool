# ProjectSpecTool（视频后期项目规范助手）

面向 **After Effects**、**Cinema 4D**、**Premiere Pro** 与日常后期交付归档的轻量规范工具套件。支持任意盘符便携运行、一键扫描安装三端插件、自定义项目目录树与文件命名规范，并在桌面端、AE、C4D 之间实时同步重点工程标注与多行备忘。

---

## 版本演进与核心能力

### `v2.0`（通用可分发 + 规则自定义版）
- **零硬编码、任意盘符运行**：桌面端（`$PSScriptRoot`）、无黑框启动器（`项目规范助手.exe`）、AE 面板与 C4D 插件通过动态定位机制自动发现工具目录，解压或克隆到任意路径即可使用。
- **一键扫描安装与同步部署**：运行 `一键安装部署.bat`（或点击桌面端第 4 页签「一键安装 / 更新 AE & C4D 插件」），自动扫描全盘与注册表中的 After Effects 及 Cinema 4D (2023~2026 / R23+) 版本并部署/更新插件、初始化 `config.json` 与 `rules.json`，生成指向无黑框 `项目规范助手.exe` 的桌面快捷方式。
- **可编辑规则模板（`rules.json` + 规则管理界面）**：新增【5. 规则模板管理】页签，无需修改源码即可自定义项目编号规则、根文件夹模板、子目录树、工程扫描目录与 13 套文件/渲染输出命名模板，支持团队方案导入、导出与一键恢复默认（`rules.default.json`）。

### `v1.1` ~ `v1.2.0`（三端联动与防误触打磨）
- **零侵入工程备忘**：不改原工程文件名、不搬移旧工程位置，所有等级标注（`★ 主工程` / `☆ 重点` / `测试`）与多行 `1. 2. 3.` 备注以相对路径存储在项目根目录 `.project_notes.json`，并自动同步生成可读文本 `工程备忘.txt`。
- **多软件独立切换与手动全局**：AE 与 C4D 支持自动识别当前工程所属项目，也支持在面板顶部独立临时切换项目，或点击「设为全局」同步给桌面端及其他软件（支持取消全局激活项目）。
- **未保存防误存确认**：新建或未归档工程在保存或设置渲染输出前，自动弹窗二次核对目标项目，避免误存到上一个项目目录。
- **列表精简显示与高效检索**：AE 与 C4D 工程列表默认隐藏重复的项目前缀与扩展名（可勾选显示全名），展示修改时间与备注预览，支持关键词实时搜索、筛选与双栏/弹窗长备注编辑。

---

## 包含组件

1. **桌面助手（Windows WPF）**：`项目规范助手.exe` / `ProjectSpecTool.ps1` / `core/ProjectSpecCore.ps1`
   - **1. 新建 / 关联项目**：按模板一键生成项目目录树与 `README项目说明.txt`；支持关联老项目（仅写入 `.project_spec.json` 标签，绝不改动原有文件）。
   - **2. 工程总览与备忘(★)**：自动扫描 PR / AE / C4D 工程（排除自动保存与缓存备份），支持筛选、搜索、星标、多行备注与双击调用默认软件打开。
   - **3. 文件改名与归档**：支持拖拽文件按规范改名归位（默认勾选保留源文件仅复制）、一键复制规范文件名给 PR 导出粘贴。
   - **4. 软件插件状态 & 全局设置**：设置项目总根目录与默认制作人署名，实时检测本机 AE / C4D 插件状态并支持一键安装/更新与创建桌面快捷方式。
   - **5. 规则模板管理**：可视化编辑 `rules.json` 并支持导入/导出/恢复默认。
2. **After Effects 停靠面板**：`ae/项目规范助手.jsx`（ES3 语法，支持 AE CC ~ 2026）
   - 锁定模块名保存版本（`存小版(+0.1)` / `存正式(V+1)` / `存终版(VF)` / `存测试草稿`）。
   - 5 个输出用途（AE 过程小样、交付同事/剪辑、整片草稿、审片、最终交付）一键写入渲染队列并跳转核对（含中英文 Output Module 兼容与剪贴板兜底）。
3. **Cinema 4D 停靠插件**：`c4d/ProjectSpecHelper.pyp` + `c4d/c4d_spec_core.py`（支持 C4D 2023 ~ 2026 / Python 3）
   - `QuickTab` + `TreeView` 紧凑可停靠面板（切换文档标签实时识别项目）。
   - 一键按规范保存 `.c4d` 工程，按 `YYYYMMDD_内容名_序号` 生成渲染目录并同步写入常规保存、Multi-Pass 与 Octane 通道路径，自动打开渲染设置核对。

---

## 快速安装与使用

1. **获取工具**：下载或克隆本仓库到任意本地目录（如 `D:\Tools\ProjectSpecTool` 或 `E:\Apps\ProjectSpecTool`）。
2. **一键部署**：双击运行根目录下的 **`一键安装部署.bat`**。
   - 若 After Effects 安装在 `C:\Program Files\...` 下，脚本会自动弹窗请求管理员权限（UAC）以复制面板文件。
   - 安装完成后会自动初始化 `config.json`（不覆盖已有配置）并在桌面生成 `项目规范助手` 快捷方式。
3. **开启 AE 脚本写文件权限**（首次使用 AE 面板必做）：
   - 打开 After Effects → `编辑(Edit)` → `首选项(Preferences)` → `脚本和表达式(Scripting & Expressions)` → 勾选 **`允许脚本写入文件和访问网络`**。
4. **打开面板**：
   - **AE**：顶部菜单 `窗口(Window)` 最下方 → `项目规范助手.jsx`，可停靠到工作区。
   - **C4D**：顶部菜单 `扩展(Extensions)` → `项目规范助手`，可停靠到工作区布局。

---

## 自动更新（v3.0 RC3 起；RC37 起默认国内静态源）

从 `v3.0.0-rc.3` 开始，安装版内置 **electron-updater**。**RC37 起默认更新源为国内静态源**（generic）：
`https://www.notionreminder.fun/projectspectool-updates/`，该目录下放置 `latest.yml`、安装包（exe）与 `.blockmap`。
GitHub Releases（`Arnoldkevin/ProjectSpecTool`，仓库公开，读取 `latest.yml` 不需要 token）保留为官方备用 / 公开下载源。

- **更新源可切换（设置 → 关于 → 更新源设置）**：
  - **国内源（默认）**：`https://www.notionreminder.fun/projectspectool-updates/`（显示为 `国内源 · notionreminder.fun`），日常自动更新走这里。
  - **GitHub**：GitHub Releases（显示为 `GitHub · Arnoldkevin/ProjectSpecTool`），官方备用源。
  - **自定义地址**：仅接受合法 `https://` 地址（generic 源，目录下同样需要 `latest.yml` 与安装包）；拒绝 `http://`、空白 / 控制字符、不可见字符、含用户名或密码（`@`）、非法主机名与本机回环地址（`localhost` / `127.x` / `::1`），内网私有地址允许。
  - 国内源 / GitHub 点选即写入 `config.json` 的 `updateSource`（`domestic` / `github` / `custom`）并立即生效；自定义地址需填写后按回车或点「保存地址」才保存（`updateCustomUrl` 仅 `custom` 使用）；重启保持。旧配置缺少字段或值非法时回落国内源，不自动回退 GitHub。非法自定义地址会给出错误提示且不保存；正在检查 / 下载 / 已下载待安装时暂不允许切换。
- **启动时静默检查一次**：检查失败不会弹窗、不会打断工作，只在「设置 → 关于」记录最近检查时间与失败原因。
- **设置 → 关于**：显示当前版本号、最近检查时间、当前更新源（feedLabel）、更新源设置、「检查更新」按钮；发现新版本时显示版本号与「下载并安装」。
- **下载完成后自动重启安装**：只替换程序文件，**不修改 userData 里的 `config.json`，也不会写入任何项目目录**。
- **安装方式保持 NSIS**（可选择安装目录、创建桌面快捷方式）。自动更新沿用同一个安装器，无需重新下载完整安装包。

### 预发布（RC）策略

本项目统一采用「**RC 也作为正式 release 发布**」：

- `app/package.json` 的 `build.publish` 指定 GitHub 源与 `releaseType: "release"`；`app/updater.js` 中显式设置 `allowPrerelease = false`：GitHub 更新源只读取 **latest release**，国内静态源直接读取更新目录下的 `latest.yml`。
- 因此发布 RC 时 **不要** 把 release 标记为 pre-release（`gh release create` 不要加 `--prerelease`，网页端不要勾选「Set as a pre-release」）。
- 如果误标为 pre-release，`allowPrerelease=false` 的客户端将看不到 GitHub 上的该版本。

> 一次性说明：`v3.0.0-rc.2` 及更早版本没有更新功能，家里电脑需要**手动安装一次 `v3.0.0-rc.3`**；之后都可在「设置 → 关于」点「检查更新 → 下载并安装」完成升级。

### 发版步骤（每次升级版本）

1. 修改版本号（会同时更新 `package.json` 与 `package-lock.json`，不产生 git tag）：
   ```bash
   cd app
   npm version 3.0.0-rc.4 --no-git-tag-version
   ```
2. 构建 NSIS 安装包（自动产出 `latest.yml` 与 `.blockmap`）：
   ```bash
   npm run dist
   ```
3. 确认产物齐全：
   ```text
   dist/ProjectSpecTool_v3.0_RC4_Setup.exe
   dist/ProjectSpecTool_v3.0_RC4_Setup.exe.blockmap
   dist/latest.yml
   ```
4. 计算安装包 SHA-256（可选，用于发布说明留档）：
   ```bash
   sha256sum dist/ProjectSpecTool_v3.0_RC4_Setup.exe
   ```
5. **上传三件套到国内静态源更新目录**（RC37 起为默认更新源，必须）：
   把构建产出的 `latest.yml`、安装包 `ProjectSpecTool_v3.0_RC4_Setup.exe` 与 `ProjectSpecTool_v3.0_RC4_Setup.exe.blockmap`
   上传到 `https://www.notionreminder.fun/projectspectool-updates/` 目录根下（与旧版本文件同目录、覆盖 `latest.yml`）。
   上传后核对 `https://www.notionreminder.fun/projectspectool-updates/latest.yml` 可访问，且 `version` 为新版本号。
   > 上传方式与凭据由维护者单独保管，不写入本仓库。静态源需保持 HTTPS；若服务器支持 Range 请求，客户端会走 `.blockmap` 增量下载，否则自动改为整包下载。
6. 创建 **正式** GitHub Release（官方备用 / 公开下载），并同时上传 exe、blockmap、latest.yml：
   ```bash
   gh release create v3.0.0-rc.4 \
     "dist/ProjectSpecTool_v3.0_RC4_Setup.exe" \
     "dist/ProjectSpecTool_v3.0_RC4_Setup.exe.blockmap" \
     "dist/latest.yml" \
     --repo Arnoldkevin/ProjectSpecTool \
     --title "v3.0.0-rc.4" \
     --notes "本次更新内容……"
   ```
   > 注意：`latest.yml` 必须上传，且不要加 `--prerelease`。缺少 `latest.yml` 时客户端会提示「更新源缺少 latest.yml」。
7. 家里电脑打开「设置 → 关于」→「检查更新」→「下载并安装」，程序会自动重启完成升级；如需改走 GitHub 或自定义 https 地址，在同一页「更新源设置」切换并保存。

### 自动更新验收

```bash
cd app
npm run e2e:update
npm run e2e:update-source
```

- `e2e:update` 覆盖三种状态：更新源不可达、已是最新、发现新版本（本地 generic 更新源，真实走 electron-updater 检查流程）。
- `e2e:update-source` 覆盖 RC37 更新源：默认国内源（state + 实际 setFeedURL 参数）、切换 GitHub / 自定义地址（写 config、重启保持）、非法自定义地址被拒、非法配置回落、`PST_UPDATE_FEED_URL` 测试源仍覆盖设置。
- **真实下载与安装需要访问真实更新源并拉起 NSIS 安装器，未纳入自动化**；E2E 会验证「下载并安装」入口已接通。
原有写入 / 引导回归与插件部署回归分别用 `npm run e2e:rc2`、`npm run e2e:plugins` 执行。

---

## 自定义规范模板（`rules.json`）

可在桌面端 **【5. 规则模板管理】** 直接修改并保存，也可直接编辑根目录下的 `rules.json`：

- **项目根文件夹占位符**：
  - `{ID}` 项目编号（前缀与位数可在规则管理中配置，如 `P001`）
  - `{DATE}` 启动日期（`YYYYMMDD`）
  - `{CLIENT}` 客户名称
  - `{PROJECT}` 项目类型/名称
- **文件与输出命名占位符**：
  - `{P}` 项目文件前缀（短名）
  - `{O}` 内容 / 模块 / 场景名（为空时使用规则默认内容名）
  - `{_O}` 有内容名时自动拼接 `_内容名`，为空时省略（避免多余下划线）
  - `{V}` 版本号（如 `V01`、`V01_01`、`VF`）
  - `{D}` 当天日期（`YYYYMMDD`）
  - `{A}` 制作人署名
  - `{R}` 分辨率标签（如 `1080p`、`4K`）
  - `{SEQ}` 当天两位递增序号（`01`、`02`...）

> 提示：`config.json` 已被 `.gitignore` 忽略，存放本机私人目录与默认署名；`rules.json` 可通过界面【导出方案】分享给团队成员，【恢复默认】会从 `rules.default.json` 还原出厂配置。

---

## 常见问题（FAQ）

- **移动了工具所在盘符或文件夹怎么办？**
  - 直接在新位置双击运行一次 `项目规范助手.exe`（或再次运行 `一键安装部署.bat`），工具会自动更新路径登记，AE 与 C4D 插件会自动切换到新目录。
- **为什么某个旧版 C4D（如 R19 / R20 / R21）没有被安装插件？**
  - 本工具 C4D 插件基于 Python 3 编写，支持 Cinema 4D 2023 ~ 2026（R23+）；旧版 Python 2.7 环境与命令行/TeamRender 辅助配置目录（`_x` / `_w` / `_s`）会自动跳过。
- **桌面端图标启动有黑框吗？**
  - 不会。桌面快捷方式直接指向 `Launcher.cs` 编译的无窗口启动器 `项目规范助手.exe`。
