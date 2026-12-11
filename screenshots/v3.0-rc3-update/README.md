# ProjectSpecTool v3.0.0-rc.3 自动更新验收报告

生成时间：2026-12-11
分支：`feat/v3.0-app`（未 push、未创建 release）

## 本次改动文件

| 文件 | 说明 |
| --- | --- |
| `app/updater.js` | 新增：electron-updater 封装（启动静默检查、手动检查、下载、下载完成自动静默安装、错误友好化、状态广播） |
| `app/update-e2e.js` | 新增：更新三态 E2E 场景（在真实 Electron 应用内执行） |
| `app/scripts/run-update-e2e.js` | 新增：本地 generic 更新源 + 三态 E2E 启动器，前后快照真实项目/插件目录 |
| `app/main.js` | 初始化 updater、启动静默检查、更新 IPC、buildState 增加 update 状态、E2E 分支 |
| `app/preload.js` | 暴露 getUpdateState / checkForUpdates / downloadUpdate / onUpdateState |
| `app/renderer/index.html` | 标题栏版本占位改为 rc.3，新增更新提示按钮 |
| `app/renderer/app.js` | 关于页版本号/最近检查/检查更新/下载并安装/更新状态；顶部新版本提示；更新状态订阅与测试钩子 |
| `app/renderer/styles.css` | 顶部更新提示、更新状态颜色样式 |
| `app/package.json` | 版本 3.0.0-rc.3；electron-updater 依赖；publish=github Arnoldkevin/ProjectSpecTool；NSIS 产物名 RC3；perMachine=false、deleteAppDataOnUninstall=false |
| `app/package-lock.json` | 同步版本与新依赖 |
| `README.md` | 自动更新说明、RC 发布策略、发版步骤、E2E 说明 |

## 更新策略

- 更新源：GitHub Releases `Arnoldkevin/ProjectSpecTool`（公开仓库，读取 `latest.yml` 无需 token）。
- 预发布策略：**RC 也作为正式 release 发布**（`gh release create` 不加 `--prerelease`），应用显式 `allowPrerelease = false`，只读 GitHub latest release。
- 启动后静默检查一次；失败不弹窗，只在「设置 → 关于」显示最近检查时间与失败原因。
- 检查到新版本只提示；用户点击「下载并安装」后才下载；下载完成 1.5 秒后 `quitAndInstall(true, true)` 静默安装并重启。
- 更新只替换程序文件；不修改 userData 的 `config.json`，不写入任何项目目录。

## 测试结果（真实运行）

| 套件 | 结果 |
| --- | --- |
| 自动更新三态 E2E（`npm run e2e:update`） | 58/58 应用内检查通过；另 5 项更新源断言通过（共 63/63） |
| — 更新源不可达 | 19/19 |
| — 已是最新 | 18/18 |
| — 发现新版本（3.0.0-rc.4） | 21/21 |
| 原有 RC2 回归（`npm run e2e:rc2`） | 137/137：写入 43、首次引导 51、空目录 38、老用户升级 5 |
| 插件部署回归（`npm run e2e:plugins`） | 47/47 |
| 打包版冒烟（win-unpacked，已是最新场景） | 18/18 |

安全校验：

- 真实项目目录 `D:\Project\2026` 运行前后未变化（28189 个文件，mtime 最大值一致）。
- 真实插件文件运行前后未变化（9 个）。
- E2E 临时项目根目录检查前后文件数一致；userData `config.json` 字节级一致。
- E2E 更新源日志：只请求 `latest.yml`，未请求 exe/blockmap（未触发真实下载）。

未自动化：

- **真实下载与安装**需要联网访问 GitHub Releases 并拉起 NSIS 安装器，自动化只验证检查、提示与「下载并安装」入口接通；未实际执行下载/安装/重启。

## 安装包

| 项目 | 值 |
| --- | --- |
| 路径 | `dist/ProjectSpecTool_v3.0_RC3_Setup.exe` |
| 大小 | 79,485,486 字节（约 75.80 MiB） |
| SHA-256 | `e21ea275553f29dc8fe833fd4d11ac66fe070c25ad402114b5afe94abf9c8ffc` |
| blockmap | `dist/ProjectSpecTool_v3.0_RC3_Setup.exe.blockmap`（83,695 字节） |
| latest.yml | `dist/latest.yml`（版本 3.0.0-rc.3，sha512/size 与实际 exe 一致） |

## 发版步骤

1. `cd app && npm version 3.0.0-rc.4 --no-git-tag-version`
2. `npm run dist`
3. 确认 `dist/ProjectSpecTool_v3.0_RC4_Setup.exe`、`.exe.blockmap`、`latest.yml`
4. `gh release create v3.0.0-rc.4 <exe> <exe.blockmap> latest.yml --repo Arnoldkevin/ProjectSpecTool --title "v3.0.0-rc.4" --notes "..."`
   - **不要加 `--prerelease`**
5. 家里电脑「设置 → 关于 → 检查更新 → 下载并安装」

## 遗留问题

1. `v3.0.0-rc.2` 没有更新能力，家里需要手动安装一次 rc.3；之后可一直点更新。
2. 安装包未做代码签名，Windows SmartScreen 可能提示未知发布者。
3. 真实下载/安装/自动重启需要发布首个正式 release 后在真机验证一次。
4. 若误把 GitHub release 标记为 pre-release，客户端（allowPrerelease=false）不会看到该版本。
