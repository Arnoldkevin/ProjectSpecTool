# v3.0 插件部署验证证据（2026-12-11）

本目录由 `feat/v3.0-app` 上真实 Electron 应用（`cd app && npm start`）自动驱动设置页
「软件与插件」按钮后截取；部署目标全部重定向到临时目录，**未写入任何真实
Program Files / Adobe / Maxon / Blender 目录**。

## 运行方式

```bash
cd app

# 方式 A：现场点按钮（截图 + 报告输出到本目录）
PST_CAPTURE_DIR="<repo>/screenshots/v3.0-plugin-deploy" \
PST_PLUGIN_E2E=1 \
PST_PLUGIN_TARGET_OVERRIDE="%TEMP%\\pst-plugin-targets" \
npm start

# 方式 B：可重复脚本（自动建临时树与截图目录）
npm run e2e:plugins
# 可选：PST_PLUGIN_E2E_SHOTS=<截图目录>  PST_PLUGIN_E2E_TARGETS=<目标临时树>
```

说明：

- `PST_PLUGIN_TARGET_OVERRIDE` 设置后，检测与部署只在
  `<override>\ae|_c4d|blender` 的假安装树中进行；界面会显示「测试重定向模式」提示。
- `PST_PLUGIN_ELEVATION_STUB=cancel`（配合 `PST_PLUGIN_FORCE_ELEVATE=1`）用于在不弹
  真实 UAC 的前提下验证「用户取消授权」分支。
- `prepareFixture()` 在窗口创建前构造 6 个目标：AE 2025/2026、C4D 2025/2026、
  Blender 4.2/4.5，分别处于未安装 / 旧版 / 已是最新状态。

## 测试矩阵（47 项全部通过，见 `e2e-plugin-report.json`）

| 场景 | 覆盖点 |
| --- | --- |
| 检测与状态 | override 生效；AE/C4D/Blender 各检出 2 个安装；未安装 / 已安装旧版 / 已是最新（SHA-256 比较） |
| 设置页 UI | 插件卡片、6 个目标行、状态与检测一致、「一键部署全部」按钮、结果列表 |
| 全新安装 | AE 2025、Blender 4.2 安装后 SHA-256 与源文件一致；不产生 `.bak` |
| 旧版更新 | AE 2026、C4D 2026 更新后哈希一致；覆盖前生成 `.bak-<时间戳>`，备份内容为旧版 |
| 已是最新 | C4D 2025、Blender 4.5 不改写、哈希不变、结果为 skipped |
| 目标被占用 | 用 PowerShell `FileShare.None` 真实锁定 AE 2026 目标；部署失败并提示「请先关闭 After Effects」；旧文件未被破坏 |
| UAC 取消（打桩） | 明确返回 `cancelled`，提示「已取消，未做任何修改」，目标文件哈希不变 |
| 越界路径 | 含 `..` 的路径、白名单目录外的路径被拒绝；白名单内合法路径通过；伪造目标 id 被拒绝 |
| 写入范围 | 所有成功写入与 `tool_root` 标记均位于 override 临时树内 |

## 截图索引

| 文件 | 内容 |
| --- | --- |
| `13-plugin-status.png` | 设置页插件卡片：AE 未安装/旧版、C4D 已是最新/旧版（初始状态） |
| `13b-plugin-status-bottom.png` | 向下滚动：Blender 4.2 未安装、4.5 已是最新，共 6 个目标 |
| `14-plugin-deployed.png` | 一键部署全部后的逐目标结果：4 成功、2 已是最新、目标与备份路径 |
| `14b-plugin-current.png` | 部署后所有目标均为「已是最新」 |
| `15-plugin-locked.png` | AE 2026 被占用：失败原因「请先关闭 After Effects 后重试」 |
| `16-plugin-uac-cancel.png` | UAC 取消：横幅与结果均提示「已取消，未做任何修改」 |
| `1-recent.png` ~ `5-settings.png` | 常规视图回归截图 |

## 真实目录未被触碰

- 测试期间对 `D:\Project\2026` 执行 `find -newermt 2026-12-11 19:50`：**0 个文件/目录被修改**；
- 真实 AE / C4D / Blender 插件目录中未发现本次运行产生的 `.pst_probe_*` 或 `*.bak-*`；
- 自动化测试期间 `isTestMode()` 会跳过可写性探针，避免向真实安装目录写临时文件。

## 打包验证

- `cd app && npx electron-builder --dir` 成功；
- 安装包内 `resources/plugin-src/{ae,c4d,blender,config.example.json}` 存在，
  `resources/app.asar.unpacked/deploy-helper.ps1` 存在，`app.asar` 内含
  `plugin-deploy.js` / `plugin-e2e.js`；
- 直接运行 `dist/win-unpacked/项目规范助手.exe`（同一套 override E2E）：47/47 通过。

## 未覆盖的风险

- **真实 UAC 提权部署未自动化**：自动化只验证了取消分支与部署助手脚本的直跑路径；
  管理员授权后的 `Start-Process -Verb RunAs` 成功分支需主人在自己机器上点按钮验证。
- AE 注册表发现为尽力而为（`reg.exe`），非注册表安装（绿色版/自定义路径）可能检测不到。
- 插件运行期依赖 `tool_root` 标记定位 `c4d_spec_core.py` / `blender_spec_core.py`；
  应用部署时会写该标记，但未在真实 AE/C4D/Blender 中启动插件做端到端验证。
- 目标被占用测试使用 PowerShell 独占锁模拟；真实软件占用时的错误码可能略有差异，
  但均会落到「文件被占用 → 请先关闭对应软件」的统一提示。
