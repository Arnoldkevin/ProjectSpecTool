# ProjectSpecTool v3.0 RC2 验证证据（2026-12-11）

本目录由 `app/scripts/run-rc2-e2e.js` 驱动**真实 Electron 应用**生成：共启动 4 次，
每次使用独立的临时 `userData` 与临时项目根目录；全程设置
`PST_PLUGIN_TARGET_OVERRIDE`，未读写真实 Adobe / Maxon / Blender 安装目录。

## 本版改动

1. **首次启动引导**：4 步向导（欢迎 → 选择项目根目录 → 示例项目 / 自有目录 → 完成），
   可跳过且跳过也写入 `firstRunCompleted`；设置 → 关于可「重新查看引导」，不覆盖已有配置；
   已配置根目录的老用户升级后不弹引导。
2. **内置示例项目**：8 个（P001–P008），含 `rules.json` 完整标准目录树、
   `.aep/.c4d/.prproj/.blend` 工程与 DRAFT/REVIEW/FINAL 成片、`.project_notes.json` 备注；
   标记仅 `main / key / test`。源目录 `demo-projects/` 随包进入 `resources/demo-projects`，
   一键复制到 `userData/demo-projects`（已存在先询问覆盖）。
3. **设置页重构**：左侧 6 个分项独立页面 —— 项目根目录、默认值、当前激活项目、
   软件与插件、规则模板、关于；主界面 3 个页签保持不变。
4. **RC2 打包**：`3.0.0-rc.2`，NSIS 安装包
   `dist/ProjectSpecTool_v3.0_RC2_Setup.exe`。

## 验证结果（真实运行）

| 场景 | 检查项 | 结果 | 报告 |
| --- | --- | --- | --- |
| 原有写操作 E2E（标记 / 备注 / 改名 / 越界 / 换根 / 迁移） | 43 | **43/43 PASS** | `e2e-report.json` |
| 完整首次引导 + 加载示例 + 设置 6 分项 + 重新引导 + 跳过 | 51 | **51/51 PASS** | `e2e-onboarding-report.json` |
| 空目录首次启动（不写真实项目 / 插件目录） | 38 | **38/38 PASS** | `e2e-firstrun-report.json` |
| 老用户升级（已有根目录不弹引导） | 5 | **5/5 PASS** | `e2e-olduser-report.json` |
| **合计** | **137** | **137/137 PASS** | `rc2-run-summary.json` |

补充回归：

- 原有插件部署 E2E（`npm run e2e:plugins`）：**47/47 PASS**（设置页重构后仍通过）。
- 打包后的 `dist/win-unpacked/项目规范助手.exe` 再跑完整引导：**51/51 PASS**，
  确认 `process.resourcesPath/demo-projects` 解析正确、示例目录树完整。
- 示例项目实测：**8 个**，总体积 **2.22MB**，扫描到 **65 个**工程/成片文件，
  单文件 **20.0–45.1KB**；每个项目标准目录 **36/36** 存在。
- 真实目录未被触碰：`D:\Project\2026` 运行前后 **28189 个文件未变化**；
  真实插件文件 **9 个未变化**；插件重定向目录 **0 个文件**；空测试根目录保持 **0 个文件**。

## 截图索引

### 首次启动引导

| 文件 | 内容 |
| --- | --- |
| `onboarding-1-welcome.png` | 第 1 步：欢迎 + 软件用途说明 |
| `onboarding-2-root.png` | 第 2 步：选择项目根目录 + 命名规则说明（未选择） |
| `onboarding-2b-root-picked.png` | 第 2 步：已选择临时根目录 |
| `onboarding-3-choice.png` | 第 3 步：加载示例 / 自有目录二选一 |
| `onboarding-3-demo-loaded.png` | 第 3 步：示例已加载（8 个项目） |
| `onboarding-4-done.png` | 第 4 步：完成摘要 |
| `onboarding-reopen.png` | 设置 → 关于「重新查看引导」再次打开 |
| `onboarding-skip.png` | 重置完成标记后再次出现，可跳过 |
| `after-load-recent.png` | 加载示例后的「最近改动」 |
| `after-load-all-cards.png` | 加载示例后的「全部项目 · 卡片」 |

### 设置页 6 个分项（加载示例后）

| 文件 | 内容 |
| --- | --- |
| `settings-1-root.png` | 项目根目录：路径、更改、重新扫描、加载示例、命名规则 |
| `settings-2-defaults.png` | 默认值：默认制作人、默认分辨率 |
| `settings-2b-defaults-saved.png` | 默认值保存成功 |
| `settings-3-active.png` | 当前激活项目 |
| `settings-3b-active-cleared.png` | 清除当前激活项目 |
| `settings-4-plugins.png` | 软件与插件（AE / C4D / Blender 检测与一键部署） |
| `settings-5-rules.png` | 规则模板：来源、目录模板、标准目录树 |
| `settings-6-about.png` | 关于：版本、配置文件完整路径、重新查看引导 |

### 空目录首次启动（独立临时 userData + 临时根目录）

| 文件 | 内容 |
| --- | --- |
| `firstrun-empty-1-welcome.png` | 空目录首次启动仍显示引导 |
| `firstrun-empty-2-root.png` / `2b` | 选择空临时根目录 |
| `firstrun-empty-3-choice.png` | 第 3 步 |
| `firstrun-empty-skip.png` | 跳过后空状态，根目录仍为 0 个文件 |
| `firstrun-empty-settings-*.png` | 空状态下设置 6 分项 |
| `firstrun-empty-onboarding-reopen.png` | 空状态下重新查看引导 |

### 原有功能回归

| 文件 | 内容 |
| --- | --- |
| `1-recent.png` ~ `5-settings.png` | 主界面基础视图 |
| `6-inspector-write.png` | 标记 / 备注写入 |
| `7-rename-preview.png` / `8-renamed.png` | 工程改名预览与结果 |
| `8b-detail-mark.png` | 详情页标记 |
| `9-settings-config.png` / `10-settings-root-changed.png` | 配置路径、更改根目录 |
| `11-root-missing.png` / `12-config-migrated.png` | 根目录缺失、旧配置迁移 |
| `13-note-error.png` | 备注文件损坏时的失败提示 |
| `olduser-upgrade-recent.png` | 老用户升级直接进入主界面 |

## 复现方式

```bash
cd app

# 1) 完整 RC2 验收（4 次真实启动，截图与报告写入本目录）
npm run e2e:rc2

# 2) 原有插件部署回归（输出到临时目录）
npm run e2e:plugins

# 3) 打包
npm run dist
# 产物：../dist/ProjectSpecTool_v3.0_RC2_Setup.exe
```

可选环境变量：`PST_RC2_SHOTS`（输出目录）、`PST_RC2_TEMP`（临时工作目录）、
`PST_USER_DATA`（隔离 userData）、`PST_PLUGIN_TARGET_OVERRIDE`（隔离插件目标）。

## 安装包

| 项 | 值 |
| --- | --- |
| 路径 | `dist/ProjectSpecTool_v3.0_RC2_Setup.exe`（Git 忽略，不提交） |
| 大小 | **79,150,864 字节（75.48 MiB / 79.15 MB）** |
| SHA-256 | `0438bcb150df05ff1a93aacad1ee20a55e45924b20574835b3b67697bafe37af` |
| 内置示例 | `resources/demo-projects`：8 个项目、369 个目录、225 个空目录占位文件 |
| 打包后复测 | 运行 `win-unpacked/项目规范助手.exe` 完整引导 **51/51 PASS** |

详见 `rc2-build.json`。
