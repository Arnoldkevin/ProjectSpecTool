# RC15 收尾报告（2026-12-12）

提交：`91994a0 fix(v3.0): hide empty update badge, add update-state evidence (RC15)`（仅本地，未 push）
基线：`5f80239 feat(v3.0): RC15 rebuild on v4 prototype shell`

## 1. 修复点与同类扫描

- `app/renderer/styles.css:68` `.tb-update{display:inline-flex}` 覆盖了 HTML `hidden` 属性，导致无更新时按钮仍渲染为一个空心琥珀小圆点。
- 修复：在 `.tb-update:hover` 之后新增 `.tb-update[hidden]{display:none}`（`styles.css:73`）。
- 同类扫描（渲染层全部 `hidden` 用法）：
  - `#tb-update`（`index.html:22`）：本次修复，无更新时 `display:none`、尺寸 0×0。
  - `#ob-layer.ob-overlay`（`index.html:64`）：已有 `.ob-overlay[hidden]{display:none}`，确认无遗漏。
  - `#rename-prev-name`（`app.js:422`，纯 `<span hidden>`）：没有任何作者样式设置 display，UA `[hidden]` 规则生效，无需补规则。
  - 其余 `hidden` 引用均为 `aria-hidden` 或 JS 对上述元素的 `.hidden` 赋值，无新增风险。

## 2. 更新四态证据（注入状态，零网络请求）

目录：`screenshots/v3.0-rc.15/update-states/`

| 文件 | 状态 | 断言结果 |
| --- | --- | --- |
| `01-无更新.png` | up-to-date | 胶囊 `hidden=true`、`display:none`、0×0、无文字 |
| `02-发现新版本.png` | available（v3.0.0-rc.16） | 琥珀胶囊（#F8EDDF / #A55A08）+「发现新版本 v3.0.0-rc.16」 |
| `03-下载中.png` | downloading 42% | 「正在下载更新 42%」 |
| `04-已下载.png` | downloaded 100% | 「更新已下载，重启安装」 |

- 注入方式：渲染进程已有接口 `window.__pst.setUpdateState()`；新增 `app/update-states-capture.js` 与 `app/scripts/run-update-states-shots.js`，参考 `app/update-e2e.js` 的临时根目录 / 快照 / 报告写法。
- 检查项 19/19 通过（额外确认 idle / checking / error 三态同样不显示胶囊）。
- 全程不访问 GitHub、不读取 latest.yml、不下载安装包。

## 3. 重建安装包

- 路径：`D:\orca\workspaces\ProjectSpecTool\v3.0-app\dist\ProjectSpecTool_v3.0_RC15_Setup.exe`
- 字节数：84,222,654
- SHA-256：`B443B82BB50B0DB35F1532880BDF365BE851317DA0211143075EB9F4571CF6D2`
- 打包内版本核对：`dist/win-unpacked/resources/app.asar` → `package.json` version = `3.0.0-rc.15`；asar 内含 `renderer/styles.css` 的 `.tb-update[hidden]{display:none}` 与 `update-states-capture.js`。
- `dist/latest.yml` version = `3.0.0-rc.15`，size = 84222654，与应用包一致。

## 4. 回归真实数字

| 套件 | 结果 | 说明 |
| --- | --- | --- |
| 视觉 16 张 + 量化检查 | 39/39 PASS | `screenshots/v3.0-rc.15/01..16`、`rc15-checks.json` |
| compare 并排图 | 16/16 生成 | `screenshots/v3.0-rc.15/compare/` |
| 写操作 / 引导 / 空目录 / 老用户 | 108/108 PASS | write 37/37、onboarding 52/52、empty 10/10、olduser 9/9 |
| 插件部署 | 47/47 PASS | `screenshots/v3.0-rc.15/plugin-e2e/` |
| 更新三态 E2E | 58/58 PASS | unreachable 19/19、uptodate 18/18、available 21/21 |
| 更新四态截图 | 19/19 PASS | 见上 |

所有 Electron 运行均使用临时 userData / 临时项目根目录 / `PST_PLUGIN_TARGET_OVERRIDE`。

## 5. 真实目录零写入

- 真实项目目录 `D:\Project\2026`：
  - 运行前：28,189 个文件，max mtime = 1796798332354.6794 ms（2026-12-09T06:38:52.354Z）
  - 运行后：28,189 个文件，max mtime = 1796798332354.6794 ms（完全一致）
  - 结论：未变化（视觉、回归、更新三态、更新四态、插件各套件运行前后均一致）。
- 真实插件目录（Adobe AE 2025/2026、Maxon C4D、Blender）：
  - 运行前 9 个文件，运行后 9 个，文件、大小、mtime 全一致。
  - 结论：未变化。
