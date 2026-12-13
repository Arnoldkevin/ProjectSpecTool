# RC19c 独立审查修复说明与证据

审查结论：修完再发。本轮保留「页头固定 + 主体收缩」分栏，不回覆盖式；其余 7 条逐项修复。

## 结果

- 截图验收：PASS，full 95/95，restart 4/4
- RC19 回归：PASS，349/349（write 178 / persist 25 / onboarding 80 / empty 14 / olduser 17 / migrate 11 / migrate-persist 7 / migrate-week 9 / migrate-user-month 8）
- 插件部署 E2E：48/48；更新 E2E：58/58；更新四态：19/19
- 真实目录只读：D:\Project\2026 共 28189 个文件未变化；真实插件文件 9 个未变化
- 安装包：`dist/ProjectSpecTool_v3.0_RC19_Setup.exe`，84,283,716 字节，
  SHA-256 `c26e2538d364011b8b1a03fe35d10f1433935146b8dc312f5404c2c4a859d866`
  （打包版 restart 冒烟 4/4 PASS）

## 1）分栏方案保留，证据改为真实主体宽度

- 断言改测 `.page[data-page="recent"] .splitrow > .scroll` 与 `.page-detail .splitrow > .pagebody`：
  打开检查器后 1040 → 658（收缩 382px，约 380±4），不再使用恒定的 `.page .content`。
- 1280 打开检查器：工程表 / 产出表 `clientWidth === scrollWidth`，无横向滚动；
  主体新增 `@container body (max-width:660px)` 压缩列宽，名称/目录用既有省略号 + `title`。
- 证据：`07-项目详情-检查器-打开后.png`、`08-产出检查器-用途说明.png`、
  `rc19-checks.json` 中「…主体实际收缩约 380px」「…表无横向滚动」；
  `regression/rc19-reg-write.json` 同名断言。

## 2）「在文件夹中显示」回退与禁用

- `plugin-deploy.js` 新增 `openPath / openKind`：已安装文件 → 存在的 targetDir → 存在的 installPath；
  都不存在时渲染禁用按钮。
- missing 行现在指向真实存在的目录（open-folder），不会再弹「路径不存在」。
- 证据：`rc19-checks.json`「未安装行的定位按钮回退到已存在目录」；
  `run-plugin-e2e`「未安装目标的定位路径回退到已存在目录」（48/48）。

## 3）迁移只回正 RC18 自动写入的 month

- 规则：显式选择保留；week 保留并视为显式；month + 老配置 `wallGroupMode=month` 且无 explicit → day；
  其它 month 保留并补记 explicit。
- 新增套件：`migrate-week`（week 保留）、`migrate-user-month`（显式 month 保留）。
- 证据：`regression/rc19-reg-migrate*.json`、`rc19-migrate-week.png`、`rc19-migrate-user-month.png`。

## 4）≤900px 检查器相对视口

- `@media (max-width:900px)` 下详情 `.content{container-type:normal}`，消除 container-type 对 fixed 包含块的影响。
- 900px 与 125% 缩放实测最近改动 / 详情：`position:fixed`、`top:44`、`right` 与页面右边缘一致。
- 证据：`17-最近改动-900-检查器.png`、`18-项目详情-900-检查器.png`、
  `19-最近改动-125%-检查器.png`、`20-项目详情-125%-检查器.png`。

## 5）C4D 品牌图标 28px 可辨

- C/4 字标由白色改为深蓝 `#0B3B8C`，保留浅蓝球体；浅色 / 深色截图复核清楚。
- 证据：`11-插件-品牌图标-浅色.png`、`12-插件-品牌图标-深色.png`、
  `16-C4D-版本徽标-640.png`。

## 6）C4D 旧版本徽标

- 版本优先 `target.version`，`pluginVersion` 支持 `R\d+`，`.pver` 增加 max-width + ellipsis。
- 截图 fixture 增加 3 个 C4D（R23/R25/R26），共 5 个版本；640 窄窗徽标完整不裁切。
- 证据：`16-C4D-版本徽标-640.png`；`rc19-checks.json`「C4D 5 个版本（含 R 系列）版本徽标正确」
  「640 窄窗下 C4D 5 个版本徽标完整」「版本徽标超长时省略而非撑破行」。

## 7）证据与断言补强

- 深色：`21-最近改动-深色-页头.png`（当前项目 chip / 「当前」徽标 / 分组控件）、
  `22-最近改动-深色-检查器.png`、`23-项目详情-深色-检查器.png`、
  `24-产出-深色-用途说明.png`（用途小字）。
- 无激活项目：`25-最近改动-未激活项目-灰色chip.png`，断言 grey/off 且不可点。
- 统计口径：搜索、AE/C4D/BL/PR、只看当前项目、项目去重均有断言
  （见 `rc19-checks.json` 与 `regression/rc19-reg-write.json`）。
- 删除恒真断言；「覆盖层打开」改为分栏位置 + 主体宽度断言。
- RC15–RC18 回归脚本已在文件头标记为历史留档，验收以 `regression-rc19.js` 为准。
