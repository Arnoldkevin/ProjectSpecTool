# ProjectSpecTool 开发规划文档（Roadmap）

> 本文档记录已完成的版本基线与演进路线，便于团队协作或后续迭代延续上下文。

---

## 一、已完成基线：`v1.0` ~ `v1.2.0`

- **桌面助手**：标准项目建项、零侵入关联老项目（`.project_spec.json`）、工程星标与多行备忘（`.project_notes.json` / `工程备忘.txt`）、工程扫描（含搜索/筛选/分隔条）、拖拽改名归档与 `Launcher.cs` 无黑框启动器。
- **AE 停靠面板**（`ae/项目规范助手.jsx`）：锁定模块名保存版本，输出按钮写入渲染队列。
- **C4D 停靠插件**（`c4d/ProjectSpecHelper.pyp` + `c4d/c4d_spec_core.py`）：`QuickTab` + `TreeView` 紧凑面板，同步写入常规、Multi-Pass 与 Octane 渲染路径。

---

## 二、已完成迭代：`v2.0` ~ `v2.1`

1. **通用路径定位与全盘一键安装（`v2.0`）**：
   - `$PSScriptRoot` / `tool_root.txt` 动态定位工具目录，任意盘符便携运行；`install.ps1` 自动探测软件路径、UAC 提权与创建桌面快捷方式。
2. **规则外置化（`rules.json` / `rules.default.json`）**：
   - 项目编号、根命名模板、目录树、扫描目录与命名规则外置成配置文件。
3. **Blender 插件与发布打包（`v2.1`）**：
   - 新增 `blender/project_spec_helper.py` + `blender/blender_spec_core.py`（支持 Blender 2.80 ~ 4.x+），补充 `scanApps` 多扩展名支持与 `build/build_release.ps1` 一键打包绿色 ZIP + 单文件 `Setup.exe`。

---

## 三、当前探索版：`explore/universal-rules`（通用规范引擎 + AI 架构师）

1. **四端通用引擎对齐**：
   - 新增 `project.categories`（商业/个人/自媒体大类分流）、`{_CLIENT}` 可选段与 `cleanEmptySeparators` 消空；
   - 支持动态 `scanRoots.excludeDirs`、`C4D` 与 `BLENDER` 规则独立或共用、渲染路径读取工程版本号 `{V}`、以及动态 `contentLabel`；
   - 新增 [tests/test_cross_runtime.py](tests/test_cross_runtime.py) 自动化跨五端（Desktop PS1 / AE JSX / C4D / Blender / Validator）格式、模板与版本递增对拍测试。
2. **内置 AI 规范架构师 Skill（`skills/project-spec-architect/`）**：
   - 确立两段式共创流程 + 增量修改入口，配备行业参考骨架与 5 大命名流派（[industry-presets.md](skills/project-spec-architect/references/industry-presets.md)）、内部引用一致性校验（[validate_rules.py](skills/project-spec-architect/scripts/validate_rules.py)）与树形预览脚手架（[preview_structure.py](skills/project-spec-architect/scripts/preview_structure.py)）；
   - `install.ps1` 自动同步 Skill 到本机 WorkBuddy 技能目录。
3. **独立宿主与桌面端工作台重构**：
   - [Launcher.cs](Launcher.cs) 升级为宿主型 EXE（直接托管 PowerShell STA Runspace，任务栏永久显示应用图标）；
   - 重构 `ProjectSpecTool.ps1` 左侧固定导航栏与卡片布局；【5. 规范中心 / AI 定制】提供 5 套内置实战预设的树形预览、安全备份切换与撤销恢复，默认路径缺盘符自动兜底。

---

## 四、后续规划

- 待内测验证稳定后，决定 `rules.json` / `项目规范手册.md` 的版本跟踪策略并合并回 `main` 发布正式版本。
- 评估将桌面前端升级为 C# + WebView2 现代界面、桌面端版本建议联动与 PR 导出助手面板。
