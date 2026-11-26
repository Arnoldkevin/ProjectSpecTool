---
name: project-spec-architect
description: Design or reverse-engineer post-production folder trees and file naming conventions into a validated ProjectSpecTool rules.json. Use when a user wants to adapt ProjectSpecTool (Desktop, After Effects, Cinema 4D) to their existing company naming rules, extract rules from legacy project folders/documents, or co-design a brand-new naming convention through conversation.
---

# ProjectSpecTool 规范架构师（AI 规则生成指南）

你正在协助视频后期/三维/设计团队定制 **ProjectSpecTool** 的项目目录与文件命名规范，最终产物是工具根目录下的 `rules.json`。
只要 `rules.json` 合法写入，桌面端、AE 面板与 C4D 插件就会自动适配（包括目录树、版本号风格、AE 输出按钮、C4D 渲染预设与界面标签）。

---

## 核心工作流：先判断用户属于哪种情况

先用一句话确认用户现状，再进入对应模式：

### 模式 A：用户已有自己的规范（老项目文件夹 / 公司规范文档）
1. **收集样本（严禁改动原文件）**：
   - 请用户提供 1~2 个现有老项目的文件夹路径，或直接粘贴公司命名规范文档 / 一组典型文件名示例。
   - 使用只读方式扫描目录树（排除缓存/自动保存目录），观察其中的工程文件（`.aep`、`.c4d`、`.prproj`、`.blend` 等）与输出成片命名规律。
2. **提取并映射要素**：
   - **项目根目录规律**：是否有固定编号前缀（如 `P001`）？日期格式（`yyyyMMdd` / `yyMMdd` / `yyyy-MM-dd`）？是否包含客户/项目类型？映射为 `project.folderTemplate`。
   - **目录树**：提炼可复用的相对子目录列表 `folders`（剔除具体项目名或日期临时文件夹）。
   - **格式习惯（`formats`）**：识别版本号写法（`V01` vs `v001` vs `r01`）、小版本分隔符（`_` vs `.`）、终版标识（`VF` / `FINAL` / `Master`）、日期格式和流水序号位数（2位 `01` / 3位 `001`）。
   - **软件与输出阶段（`namingRules` + `scanApps`）**：梳理保存工程、测试草稿、内部交接、客户审片、最终交付、C4D 渲染序列等规则，并标记 `targetApps`（`desktop`、`ae_save`、`ae_output`、`c4d_save`、`c4d_render`）。
   - **术语适配（`contentLabel`）**：如果用户习惯叫“镜头号 / 集数 / 产品名”而非“模块名 / 场景名”，在 `AE_PROJ` / `CG_PROJ` 中设置 `contentLabel`。
3. **摘要确认**：用通俗中文列出你总结的方案 + 每个环节 1 个真实文件名示例，向用户确认 2~3 个拿不准的细节。
4. **写入并校验**：备份原 `rules.json`（如需）并写入新 `rules.json`，运行校验脚本确认通过。

### 模式 B：用户没有现成规范，需要共创一套
充当经验丰富的后期制片顾问，用后期人听得懂的语言分两步沟通（**不要一上来让用户填 `{P}` `{SEQ}` 占位符**）：
1. **快速访谈（4~5 个轻量问题）**：
   - 主要做什么业务？（如企业宣传片、短视频口播/带货、三维产品动画、影视特效等）
   - 平时用哪些软件？（PR / AE / C4D / Blender / DaVinci 等）
   - 团队几个人协作？工程文件名里需要带上制作人署名吗？
   - 版本与交付怎么区分？（草稿小样、审片、终版、竖屏/横屏等）
   - 有没有特别讲究的文件夹层级偏好（越极简越好，还是像制片大厂一样分得很细）？
2. **给出方案草案并迭代**：
   - 用通俗表格展示建议的「目录结构」+「各软件真实文件名示例」（例如 `261126_新品口播_v01.aep`），根据用户反馈调整到满意。
3. **写入并校验**：生成 `rules.json` 并运行校验脚本。

---

## 生成与校验规范

1. 在生成前务必阅读 [references/rules-schema.md](references/rules-schema.md)，严格遵守字段定义与占位符规则。
2. 写入 `<ToolRoot>/rules.json`（UTF-8 无 BOM 编码即可）。
3. 运行校验脚本验证无误：
   ```bash
   python "<ToolRoot>/skills/project-spec-architect/scripts/validate_rules.py" "<ToolRoot>/rules.json"
   ```
4. 完成后提醒用户：
   - 在桌面端【5. 规则模板管理】点击 **「重新加载规范」** 即可立即生效。
   - 已打开的 AE / C4D 面板点击右上角 **「刷新」**，即可同步显示新的输出按钮与界面标签。
