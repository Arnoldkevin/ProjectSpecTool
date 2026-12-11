# v3.0 写入功能验证证据（2026-12-11）

本目录由 `feat/v3.0-app` 上的真实 Electron 应用（`cd app && npm start`）自动驱动 UI 后截取，
保留原有 `screenshots/v3.0-write/` 不动。

## 验证方式

- 测试根目录为 `%TEMP%\pst-verify-<ts>\projects`，由 `sample-projects` 的数据结构在临时目录重建；
- 运行前把 `userData/config.json` 指向该临时根目录，运行结束后恢复为 `D:/Project/2026`；
- 内置 E2E 守卫 `PST_E2E_ROOT` 会拒绝在非临时根目录执行任何写入（`main.js:runWriteScenarios`）；
- 已用 `find D:/Project/2026 -newermt 2026-12-11` 复核：真实项目目录当天 **0 个文件 / 0 个目录被修改**；
- 结果：`e2e-report.json` 共 **43 项检查全部通过**。

## 截图索引

| 文件 | 验证内容 |
| --- | --- |
| `1-recent.png` ~ `5-settings.png` | 写功能改动后的浅色 A 版基础视图 |
| `6-inspector-write.png` | 检查器：标记已写入、备注已保存 |
| `7-rename-preview.png` | 工程名输入 + 实时文件名预览 |
| `8-renamed.png` | 确认后文件已改名、列表刷新并保持选中、备注随行 |
| `8b-detail-mark.png` | 项目详情页检查器同样可写标记 |
| `9-settings-config.png` | 设置页显示项目根目录与配置文件路径 |
| `10-settings-root-changed.png` | 更改根目录后立即重扫刷新 |
| `11-root-missing.png` | 根目录缺失时的明确空状态 |
| `12-config-migrated.png` | 旧 `app/config.json` 已迁移到 userData |
| `13-note-error.png` | `.project_notes.json` 损坏时备注保存失败提示，且原文件未被破坏 |
| `13b-seed-from-example.png` | 首次运行从 `config.example.json` 播种（独立受控运行） |

## 规则覆盖

AE / C4D / PR / 草稿目录的改名预览规则均与 v2.2 `rules.json` 模板一致；
非法字符、空名称、同名冲突、只读/占用文件都会给出明确错误并禁用确认按钮。
