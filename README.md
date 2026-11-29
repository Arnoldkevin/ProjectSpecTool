# ProjectSpecTool（视频后期项目规范助手）

面向 **After Effects**、**Cinema 4D**、**Blender**、**Premiere Pro** 与日常后期交付归档的轻量规范工具套件。支持任意盘符便携运行、一键扫描安装多端插件；内置 **AI 规范架构师 Skill**，先帮你按个人或团队习惯定型目录与命名体系，再生成 `rules.json` 让桌面端、AE、C4D、Blender 同步适配。

---

## 核心能力与版本亮点

### 探索版（通用规则引擎 + 独立宿主 + AI 规范中心）
- **独立应用宿主 + 现代侧边栏工作台**：`项目规范助手.exe`（[Launcher.cs](Launcher.cs)）直接托管 PowerShell STA Runspace 运行，具备独立应用图标与高分屏感知，改 `.ps1` 源码仍即时生效无需重编；左侧固定导航栏彻底告别页签折行。
- **人话规范预览 & 5 套实战内置预设**：在【5. 规范中心 / AI 定制】可直接以**树形目录 + 真实文件名示例**预览 5 套内置实战规范（标准后期全流程 / 多软件三维后期综合版 / 轻剪辑快节奏自媒体与商单版 / 三维动效工作室版 / 多镜头动画特效管线版），支持安全预览对比、一键备份切换、随时撤销、导入/导出分享。
- **正交大类分组与可选客户**：支持在总目录下区分 `商业项目 / 个人项目` 或 `自媒体日常 / 商单合作`（`project.categories`），配合 `{_CLIENT}` 实现个人或自制内容留空自动省略。
- **跨软件渲染与扫描增强**：支持 C4D 与 Blender 独立或共用规则、三维渲染路径 `{V}` 读取当前工程版本号、动态跳过缓存/渲染/备份目录（`excludeDirs`）、以及界面术语标签动态替换（如将 `模块名` 改成 `镜头号`）。
- **AI 规范架构师 Skill（`skills/project-spec-architect/`）**：内置行业参考骨架、5 大命名流派、语义一致性校验脚本与无工具命令行树形预览器（`preview_structure.py`），安装脚本自动同步给本机 WorkBuddy，也支持一键复制指令给 Cursor / Claude Code / Antigravity 使用。

### `v2.1`（Blender 插件 & 多扩展名支持）
- 新增 **Blender 2.80 ~ 4.x+** 插件（`blender/project_spec_helper.py` + `blender/blender_spec_core.py`），在 3D 视图侧边栏（`N` 键 → 项目规范）按规范保存 `.blend`、设置渲染输出路径并同步工程备忘。

---

## 包含组件

1. **桌面助手（Windows WPF）**：`项目规范助手.exe` / `ProjectSpecTool.ps1` / `core/ProjectSpecCore.ps1`
   - **1. 新建 / 关联项目**：按当前规范一键生成项目大类、目录树与 `README项目说明.txt`；支持关联老项目（仅写入 `.project_spec.json` 门牌标签，绝不改动原有文件）。
   - **2. 工程总览与备忘(★)**：自动扫描 PR / AE / C4D / Blender 工程（跳过自动保存与缓存目录），支持关键词筛选、星标等级标注、多行备注与直接打开。
   - **3. 文件改名与归档**：拖拽文件按规范改名归位（默认保留源文件仅复制），一键复制规范文件名给 PR / 剪映导出粘贴。
   - **4. 插件与全局设置**：设置项目总根目录（缺盘符自动兜底到可用盘/文档目录）与默认制作人署名，一键安装或更新 AE / C4D / Blender 插件。
   - **5. 规范中心 / AI 定制**：树形目录与真实文件名预览、5 套内置预设安全预览/切换/撤销、打开规范手册、导入导出与复制 AI 定制指令。
2. **After Effects 停靠面板**：`ae/项目规范助手.jsx`（ES3 语法，支持 AE CC ~ 2026）
   - 锁定模块名保存版本（小版本 / 正式版 / 终版 / 草稿），输出按钮数量与规则完全随 `rules.json` 动态生成。
3. **Cinema 4D 停靠插件**：`c4d/ProjectSpecHelper.pyp` + `c4d/c4d_spec_core.py`（支持 C4D 2023 ~ 2026 / Python 3）
   - `QuickTab` + `TreeView` 紧凑面板，一键按规范保存 `.c4d` 并同步写入常规、Multi-Pass 与 Octane 渲染输出路径（支持读取工程版本号 `{V}`）。
4. **Blender 侧边栏插件**：`blender/project_spec_helper.py` + `blender/blender_spec_core.py`（支持 Blender 2.80 ~ 4.x+）
   - 支持独立 `blender_save` / `blender_render` 规则或与 C4D 共用 CG 规则。

---

## 快速安装与使用（发给测试者看这一段）

1. **获取与解压**：解压到任意本地文件夹（路径建议不要放进临时目录；若遇到 Windows SmartScreen 蓝框拦截提示，点击「更多信息 → 仍要运行」）。
2. **一键部署**：双击运行根目录下的 **`一键安装部署.bat`**。
   - 若 After Effects 安装在 `C:\Program Files\...` 下，脚本会弹窗请求管理员权限（UAC）以复制面板文件。
   - 自动初始化 `config.json`（不覆盖已有配置）、在桌面创建 `项目规范助手` 快捷方式，并在检测到本机 WorkBuddy 时同步内置 Skill。
3. **首次使用软件内插件必做两件事**：
   - **After Effects**：顶部菜单 `编辑(Edit)` → `首选项(Preferences)` → `脚本和表达式(Scripting & Expressions)` → 勾选 **`允许脚本写入文件和访问网络`**；之后在 `窗口(Window)` 最下方打开 `项目规范助手.jsx`。
   - **Cinema 4D (2023~2026)**：顶部菜单 `扩展(Extensions)` → 打开 `项目规范助手`。
   - **Blender (2.80~4.x+)**：首次需在 `编辑 → 偏好设置 → 插件(Add-ons)` 搜索并勾选启用 **`ProjectSpecTool`**，然后在 3D 视图按 `N` 键找到「项目规范」面板。
4. **测试多套预设的小贴士**：
   - 在桌面端【4. 插件与全局设置】先指定一个**专门用于测试的项目根目录**（比如 `E:\测试规范专用`），不要混入平时干活的真实目录。
   - 在【5. 规范中心 / AI 定制】先切换下拉看预设树形预览，满意再点「应用此预设」；**每测试一套新预设，新建一个独立测试项目来保存和扫描**，不要用上一套预设建的旧目录混着测。
   - 已打开的 AE / C4D 面板切换预设后点一次面板上的「刷新」即可同步按钮与版本号。

---

## 让 AI 帮你建立专属规范（内置 Skill）

仓库内置 **`skills/project-spec-architect/SKILL.md`**（含 [industry-presets.md](skills/project-spec-architect/references/industry-presets.md)、[rules-schema.md](skills/project-spec-architect/references/rules-schema.md)、[validate_rules.py](skills/project-spec-architect/scripts/validate_rules.py) 与 [preview_structure.py](skills/project-spec-architect/scripts/preview_structure.py)），按两段式工作：

1. **第一阶段（只聊习惯，一起分析利弊）**：提供 1~2 个老项目路径或从零开始聊你的业务大类、所用软件（含 PR / 剪映等无插件软件边界）与找文件习惯，定好完整目录树、真实示例与差异清单。
2. **第二阶段（确认后再适配工具）**：AI 生成 `rules.json` 与 `项目规范手册.md`，运行校验脚本并通过五端规范对拍；桌面端点击「重新加载规范」即可生效。

---

## 常见问题（FAQ）

- **剪映（Jianying）可以用这套工具吗？**
  - 可以用桌面端自动创建包含剪映导出的项目目录、按规范给音频/封面/成片命名和归档；但剪映电脑版草稿默认锁在软件统一草稿库内，软件内无弹出保存面板。
- **为什么某个旧版 C4D（如 R19 / R20 / R21）没有被安装插件？**
  - C4D 插件基于 Python 3 编写，支持 Cinema 4D 2023 ~ 2026（R23+）；旧版 Python 2.7 环境与命令行/TeamRender 辅助配置目录（`_x` / `_w` / `_s`）会自动跳过。
- **移动了工具所在盘符或文件夹怎么办？**
  - 在新位置双击运行一次 `项目规范助手.exe` 或重新运行 `一键安装部署.bat`，AE / C4D / Blender 插件会自动切换到新目录。
