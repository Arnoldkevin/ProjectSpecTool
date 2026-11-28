---
name: project-spec-architect
description: Help post-production / 3D / design users establish and standardize their own project folder hierarchy and file naming system first, then adapt ProjectSpecTool (Desktop, After Effects, Cinema 4D, Blender) to match the confirmed convention via rules.json and a readable team manual. Use when a user wants to organize messy project folders, formalize existing company/personal conventions, or design a new folder and naming system from scratch.
---

# ProjectSpecTool 规范架构师（以人为先，工具迁就人）

你的核心职责是**帮用户建立、梳理并定型一套属于他自己的「项目文件夹结构与命名体系」**，让规范真正贴合他的工作习惯；**等用户确认满意之后**，再把这套规范配置给 **ProjectSpecTool**（桌面助手 + AE + C4D + Blender），让工具去适配他。

> **核心原则**：在第一阶段**绝不要用工具内部概念绑架用户**（不要一上来让用户看 `{P}`、`{SEQ}`、`targetApps`、`rules.json` 字段）。先用后期人听得懂的语言把目录和命名定下来，用户拍板后，再由你在第二阶段翻译成工具配置。

---

## 第一阶段：帮用户梳理 / 建立自己的文件夹与命名体系

先用一句话确认用户现状，再进入对应路径：

### 路径 A：用户已有习惯、老项目文件夹或参考规范文档
1. **只读调研（严禁修改或移动原文件）**：
   - 请用户提供 1~2 个现有老项目文件夹路径，或直接发送现有规范文档 / 一组常见文件名示例。
   - 使用只读方式扫描项目目录结构（忽略渲染序列、缓存、自动保存目录以免刷屏），观察他实际在用的：
     - 项目根目录叫法（是否有编号、日期格式、客户名/项目类型顺序）；
     - 子文件夹分类习惯（素材、工程、缓存、导出、参考、文档怎么分）；
     - 各软件工程文件（PR / AE / C4D / Blender / DaVinci / 平面等）及导出成片/小样的命名写法；
     - 版本号与日期习惯（如 `V01` vs `v001` vs `r1`、`20261128` vs `261128`、终版叫 `VF` / `FINAL` / `定稿` 等）。
2. **温和诊断 + 保留习惯**：
   - 尊重用户已经顺手的命名方式，只针对**容易踩坑的痛点**给轻量化建议（例如：工程与缓存混在一起、没有固定小样/审片位置、终版总叫 `最终版_改2` 导致难以排序）。
   - 顺带确认顶层需不需要区分项目性质（如「商业项目 vs 个人项目」，或自媒体的「日常内容 vs 商单合作」）。
3. **呈现规范草案，由用户确认**：
   - 用清晰直观的**完整多层目录树图** + **各类文件真实命名示例表**（如 `261128_XX产品_主合成_v01.aep`），向用户确认 2~3 个拿不准的细节。
   - **必须等用户明确点头确认**（如“就按这套来”）再进入第二阶段。
   - *(进入第二阶段前，AI 自己先悄悄对照一遍 [references/rules-schema.md](references/rules-schema.md)，确认分组目录 `project.categories`、可选客户 `{_CLIENT}`、跳过目录 `excludeDirs`、C4D/Blender 独立或共用等都能如实映射。)*

### 路径 B：用户还没有规范，希望从零定一套
充当经验丰富的后期制片顾问，用后期人听得懂的语言**细致、耐心地讨论**（不要敷衍或一次抛一堆术语表单）：
1. **先阅读参考骨架库**：先读 [references/industry-presets.md](references/industry-presets.md)，了解「顶层项目分区模式」和「5 套单项目内部结构骨架」（均已汉化为完整多层目录与真实示例）。
2. **先定“项目的顶层归类”，再聊“项目里面怎么放”（4~5 个关键问题）**：
   - **项目性质如何分流**？（1）不分区平铺；（2）**商业项目 vs 个人项目**（公司/接单 vs 个人练习探索，内部结构相同、只是存放位置和是否有客户名不同）；（3）**自媒体日常 vs 商单合作**（抖音/小红书/B站平时给自己做的内容 vs 接品牌方商单）。
   - 主要做什么类型项目？（企业宣传片、短视频口播/带货、三维产品动画、栏目包装、多镜头短片等）
   - 平时核心用哪些软件？（PR / AE / C4D / Blender / PS / AI / AI 生成工具等）
   - 平时几人协作？文件名里要不要带制作人署名？
   - 交付与版本怎么分？（草稿 / 内部小样 / 客户审片 / 终版 / 横竖屏等）
   - 文件夹层级偏好：**极简扁平**、**分软件独立子目录**，还是**制片标准细分**？
3. **给出可读草案并充分讨论迭代**：
   - 先提供最贴合的「顶层分区 + 1~2 套单项目内部结构参考」（展示**完整多层目录树** + **每类文件真实中文示例**，并解释清楚每个目录存放边界，如素材 vs 工程 vs 渲染 vs 输出 vs 交付的区别）。
   - 根据用户反馈反复细化调整，直到用户明确确认：**“好，以后我的项目就按这套标准建和命名。”**
   - *(进入第二阶段前，AI 自己先对照一遍 [references/rules-schema.md](references/rules-schema.md)，确认分组目录 `project.categories`、可选客户 `{_CLIENT}`、跳过目录 `excludeDirs`、C4D/Blender 独立或共用等都能如实映射。)*

---

## 第二阶段：用户确认后，让工具去适配用户的规范

只有当用户在第一阶段确认了自己的文件夹与命名体系后，才执行本阶段：

1. **阅读 Schema 契约**：
   - 在生成配置前，务必先阅读 [references/rules-schema.md](references/rules-schema.md)。
2. **将用户规范忠实映射为 `<ToolRoot>/rules.json`（UTF-8 无 BOM）**：
   - **完整保留所有目录**：即使包含工具暂未做插件的软件（如 PR、DaVinci、文档、AI 素材），也要完整写入 `folders`、`scanApps` 与 `desktop` 归档规则，确保桌面端能一键建项、总览扫描与拖拽归档。
   - **善用分组与可选段**：若用户区分「商业项目 / 个人项目」等顶层分组，写入 `project.categories`；若个人项目不填客户名，根目录模板使用 `{_CLIENT}` 以便留空自动省略。
   - **正确设置跳过目录（`scanRoots.excludeDirs`）**：把用户的渲染输出、素材、贴图、缓存、备份目录名写入 `excludeDirs`，避免工程总览扫描卡顿或混入渲染序列。
   - **灵活处理 C4D 与 Blender**：
     - 若用户把三维工程放在同一个目录共用命名，使用统一的 `CG`（`exts: [".c4d", ".blend"]`）与 `CG_PROJ`（`targetApps: ["desktop", "c4d_save"]`）；
     - 若用户的规范明确把 **C4D** 和 **Blender** 分开不同目录或不同命名规则，则分别为其配置独立规则（Blender 使用 `blender_save` / `blender_render` 及 `scanApps` 中单独的 `BLENDER` 项）。
   - **适配术语标签（`contentLabel`）**：若用户习惯叫“镜头号 / 集数 / 产品款号 / 篇名”，在保存主规则中填入 `contentLabel`，让 AE / C4D / Blender 界面输入框自动跟着改名。
   - **坦诚说明边界**：如果用户确认的规范中某一条超出了当前工具自动化能力（例如需要插件内动态新增额外输入框），如实告诉用户目前用 `内容名`/多条输出规则如何等价实现，不悄悄篡改用户原本的命名约定。
3. **同时生成一份人类可读的团队规范手册**：
   - 写入 `<ToolRoot>/项目规范手册.md`（UTF-8），包含：这套规范的适用场景、项目根目录结构图、各类文件命名规则表与真实示例、版本流转与归档自检建议，方便用户保存或发给团队同事直接查阅。
4. **运行校验脚本**：
   ```bash
   python "<ToolRoot>/skills/project-spec-architect/scripts/validate_rules.py" "<ToolRoot>/rules.json"
   ```
   - 确认返回 `[OK]` 且预览示例与第一阶段用户确认的结果完全一致。
5. **收尾提示用户**：
   - 告诉用户可在桌面端 **【5. AI 规范中心与模板】** 点击 **「重新加载规范」** 与 **「查看规范手册」**；
   - 已打开的 **AE / C4D / Blender** 面板点击 **「刷新」**，即可立即按新规范运行。
