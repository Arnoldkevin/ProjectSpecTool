# ProjectSpecTool 交接进度（公司电脑 ↔ 家里电脑）

这份文件是两台电脑之间的共享进度记录：**任何一台电脑上的 AI（负责人、开发、审查）开始工作前先读它，完成阶段工作后更新它并推送到 GitHub。** 这样换电脑时不需要主人重新讲一遍进度。

- 只写项目进度、决定、验证结果和下一步；**不要写密码、token、私人聊天原文或其他隐私**（本仓库是公开仓库）。
- 代码和安装包以 GitHub 提交 / Release 为准；群聊只做通知，不代替本文件和提交记录。
- 换电脑前没有推送到 GitHub 的改动不算同步。

## 最后更新

- 日期：2026-12-21（北京时间）
- 更新位置：公司电脑
- 更新角色：ProjectSpecTool负责人

## 当前状态

- 当前版本：`3.0.0-rc.36`（最新 GitHub Release，测试版；公司电脑已升级 RC35 并完成一轮实测，RC36 待升级验收；家里电脑当前安装为 RC34，RC35 / RC36 待升级实测）
- 代码分支：`main` 已合并 `feat/tray-quickopen`（合并提交 `5064796`），`main` 现含 RC28–RC35 全部代码（`app/package.json` = `3.0.0-rc.35`）；`feat/v3.0-app` 停在 `b5e3ac2`；开发分支 `feat/tray-quickopen` 已到 `ce94bdd`（`a05529d` 托盘功能、`5f7d5de` 卡片分组修复、`68444cd` RC28、`dfda7b0`/`47c6eb9` RC29、`a1961b9` 工程标记筛选 + 激活项目强调、`a81e09e` 回归截图、`ee24a1f` 修复 2P1+3P2、`158ae3c` 修复焦点 P2、`7d4adb6` 文档措辞、`5d0e30c` RC30 版本号、`57c95a3` 全部项目点击不再误设激活、`d78b343` 快速打开全局快捷键自定义、`6902db5` 快捷键损坏配置与关闭/录制态反馈修复、`c95f95c` 激活项目「墨玉反相」正式实现、`3608a6c` 深色石墨激活卡角标对比度修复、`7322310` RC31 版本号、`3170d78` 三端插件保存闭环修复、`f169fd2` 独立验证 P2/P3 修复、`f19a49d` 筛选栏布局调整、`5fb104e` 今天/昨天具体修改时间、`32c9d11` RC32 版本号、`2f01d5b` 合并 `quicknote-ball` 悬浮球面板 v3（含 `0dfefef`/`68878e9`/`37fa1ec`/`32d000c`/`ed20020`/`d57d787`）、`a299b0e` rc23 回归退出崩溃修复、`8a8ae57` RC33 版本号、`082fe65` 命名双模式（合并 `a633f40`）、`b90f5ff`/`633b29d`/`6a4fb54` 输出关联与台账 2A（合并 `0c75539`，复核修复 `81beab2`/`b35148d`）、`72875cf` 悬浮球六种样式与外观设置（合并 `c620888`）、`df6caac` RC34 版本号、`374f3a3` AE 三项修复（合并 `8c6102d`）、`61a4e04` AE 复核修复、`cf758e1` C4D/Blender 根目录切换刷新与重映射（合并 `73b4094`）、`59a3c54` C4D/Blender 复核修复（测试 `f914bba`，合并 `ec23ff2`）、`ce94bdd` RC35 版本号），已推送并发布 `v3.0.0-rc.35`；`feat/tray-quickopen` 与 `main` 代码一致（`ce94bdd` 为 RC35 版本提交，是 `main` 的祖先），后续小改动从 `main` 拉短分支；RC36 在短分支 `Arnoldkevin/rc36-feedback`（从 `main` `a3137c2` 拉出，tip `24834f5`，已推送并发布 `v3.0.0-rc.36`，**未合并 `main`**，待主人决定）
- 最新发布：GitHub Release `v3.0.0-rc.36`（Latest，非 draft、非 prerelease；tag 指向短分支 `Arnoldkevin/rc36-feedback` 提交 `24834f5243a9f8f98baa758f01bfa6dd23b0a31a`，**未合并 `main`**）
  - 链接：https://github.com/Arnoldkevin/ProjectSpecTool/releases/tag/v3.0.0-rc.36
  - 目标提交：`24834f5243a9f8f98baa758f01bfa6dd23b0a31a`
  - 资产：`ProjectSpecTool_v3.0_RC36_Setup.exe`（84,641,717 字节，SHA256 `f7169f456be6ac86f2bff05665fbb1c6971f51e1fe1615d79a675037b305fe80`）、`ProjectSpecTool_v3.0_RC36_Setup.exe.blockmap`（88,952 字节，SHA256 `7d728cc078138546c9f2a972cf109d63f53a1a87d9b440b55f0f0fefdbad6e94`）、`latest.yml`（372 字节，SHA256 `f0aa69c66bee703468cb6e32a2588df922450833024c264a16a52860ac44daaa`）
  - `latest.yml` 摘要：version `3.0.0-rc.36`、path `ProjectSpecTool_v3.0_RC36_Setup.exe`、size 84,641,717、sha512 `71alG266jz3CmC4esUoNavcDcv0ah+0Wrqa01PjqW2XeIsrw1NjSMPRvfzVZagF3eYsD1+d/GbOtYfAbiRFaJg==`、releaseDate `2026-12-21T07:53:06.240Z`
- 上一发布：GitHub Release `v3.0.0-rc.35`（tag 指向 `ce94bdd671aa9cb29666c821f13c5cfd1026745e`，已合并进 `main`；资产 `ProjectSpecTool_v3.0_RC35_Setup.exe` 84,622,026 字节，SHA256 `e01a7333d51581c6986b7b6fa9e8875c9d69a23cf0796334db38dd8e33dfccb4`）；`v3.0.0-rc.34`（资产 `ProjectSpecTool_v3.0_RC34_Setup.exe` 84,605,680 字节，SHA256 `303d035fc43fdcbaefd2244d39fa83039c754ecbead53a4470337c193055f0fc`）；`v3.0.0-rc.33`（资产 `ProjectSpecTool_v3.0_RC33_Setup.exe` 84,567,895 字节，SHA256 `3e6f6ae817f6bb461b024647885eda80d589947120bd93303a7b8075ba4accf2`）；`v3.0.0-rc.32`（资产 `ProjectSpecTool_v3.0_RC32_Setup.exe` 84,460,858 字节，SHA256 `d5439dd57fd2c53935054c316eb85ee39dcedf25aceededf1c42727e1de64567`）；`v3.0.0-rc.31`（资产 `ProjectSpecTool_v3.0_RC31_Setup.exe` 84,444,721 字节，SHA256 `662e485d6a4d4052f2619e549e0807d9e576460bea9b2ce9540f86f5ea9a9b1d`）；`v3.0.0-rc.30`（`ProjectSpecTool_v3.0_RC30_Setup.exe` 84,420,370 字节，SHA256 `45ad646b790563efe2f6742f2836efad60c36060f7ffa1f4479ec6e8d4f65cbc`）；`v3.0.0-rc.29`（`ProjectSpecTool_v3.0_RC29_Setup.exe` 84,391,215 字节，SHA256 `3dda7fac01ba3965b55c168b9e9923deee8d06ddecf95f739b089a51f19c2c1f`）；`v3.0.0-rc.28`（`ProjectSpecTool_v3.0_RC28_Setup.exe` 84,384,313 字节，SHA256 `0888889af182f53d6c195f7267f900fd841511154288f57c77e097885d00cb3d`）；`v3.0.0-rc.27`（`ProjectSpecTool_v3.0_RC27_Setup.exe` 84,371,296 字节）
- 桌面端安装情况：公司电脑已升级并运行 `3.0.0-rc.35`（2026-12-21 主人实测 RC35，发现悬浮球阴影切割线 / 任务栏两个图标与误关丢失 / 检查器项目图标 / 相关产出 / 主页面按钮五项反馈，已由 RC36 修复；RC36 待升级验收；本机插件暂未在真实宿主重新部署验收）。家里电脑当前安装 `3.0.0-rc.34`（2026-12-20 19:35 安装；exe 文件版本与 `app.asar` 内版本 `3.0.0-rc.34` 一致，真实配置 `projectsRoot` 已从演示工程切到工作目录；RC35 / RC36 待升级实测），插件已部署且与包内 `plugin-src` 哈希一致：AE 2025（AE 2023 未部署）、C4D 2023/2024/R25/R26、Blender 3.1/3.2/3.4。
- 更新源（2026-12-21 傍晚，主人选 C：国内静态源做日常更新 + GitHub Release 保留备份 / 公开下载）：**国内静态源已上线** `https://www.notionreminder.fun/projectspectool-updates/`（阿里云 ECS，Ubuntu 22.04；更新文件目录 `/var/www/projectspectool-updates/`，在现有站点 443 server 块加 `location ^~ /projectspectool-updates/`，复用现有 Let's Encrypt 证书，有效期至 2027-03-05）。RC36 三件套已上传（`latest.yml` / `ProjectSpecTool_v3.0_RC36_Setup.exe` / 同名 `.blockmap`）。**公司电脑公钥已加入服务器 root 的 `authorized_keys`**，公司电脑现可直接 `ssh`/`rsync` 上传到 `/var/www/projectspectool-updates/`（不需要经过家里；服务器未装 Tailscale，暂不需要）。**桌面端 `app/updater.js` 目前仍走 GitHub，尚未改为使用国内源（下一步代码工作）**。服务器登录方式只记在负责人本机记忆 / 家里 Mac `~/.ssh/config`（公开仓库不写 IP、密钥路径）。注意：服务器根分区已用 82%（剩 7.1G）；`certbot renew --dry-run` 因等 Let's Encrypt 接口超时被中止（证书有效至 2027-03-05，webroot 续期配置未动）；`auto-a1-2c12g`（Tailscale 节点）实为 Oracle Cloud、另有公网地址的 443 返回 github.com 证书（像代理），均不是阿里云服务器。
- 仓库策略：旧 v2.1 遗留文件（`ProjectSpecTool.ps1`、`core/`、旧 bat/exe、`build/` 等）按主人决定原样保留，不要顺手删除。

## RC27 已包含的内容

- 桌面端备注自动同步与防覆盖：监听当前项目、项目详情和「最近改动」中选中工程的 `.project_notes.json`，外部修改后自动重读并保留未保存草稿；保存备注/标记时比对基线，冲突时确认，不静默覆盖。
- 三端插件（AE / C4D / Blender）动作前轻量重读：保存备注/标记、保存工程、写渲染输出前读取磁盘最新值；干净字段采用最新值，已修改字段保留；冲突时 AE/C4D 弹确认，Blender 第一次点击提示、再点一次覆盖（「刷新」载入最新）；保存工程和渲染只做被动合并。
- 插件以 v2.2 为稳定底并保留 v3 适配：去掉 RC26 引入的 AE 每 800ms 定时轮询监听和按钮前整面板刷新，改为动作前只读识别当前工程所属项目；保留可编辑命名弹窗、文件名预览、v3 配置读写与 v3 项目识别。
- RC27 版本号与安装包名更新；`feat/v3.0-app` 合并进 `main` 并推送。

## 家里电脑新增进度（2026-12-20，分支 `feat/tray-quickopen` / `df6caac`，已发布 `v3.0.0-rc.34`，未合并 `main`）

- 命名双模式（工程 / 产出独立开关，默认简洁）（`082fe65`，合并 `a633f40`）：设置 → 规则模板 新增「工程命名」「产出命名」两个独立开关，默认「简洁」= `内容名_MMDD[_序号]`（本地日期 MMDD、不带项目 / 客户前缀、不套标准目录模板，保留手改内容名与非法字符清理），「标准」= 沿用 RC33 规则模板；新增 `app/naming-core.js` 供主程序 / 悬浮球 / 测试共用；AE / C4D / Blender 的工程保存读工程开关、渲染 / 输出读产出开关（C4D / Blender 渲染输出为 `内容名_MMDD[_序号]` 子目录 + 前缀，AE 在规则输出目录内使用简洁文件名）；桌面改名读工程开关；悬浮球识别简洁命名；插件角标显示 简洁 / 测试草稿 / Vxx；旧配置单开关 `namingMode` 兼容回落简洁；不改已有文件名。
- 输出关联与项目台账 2A（`b90f5ff` / `633b29d` / `6a4fb54`，合并 `0c75539`；复核修复 `81beab2`、`b35148d`）：每个项目根目录新增追加式台账 `.project_ledger.ndjson`（UTF-8 JSONL，容错 / 折叠 / 去重 / 路径校验 / 坏行跳过）；AE / C4D / Blender 在版本化保存与渲染输出成功时写入 save / output pending（原生 Ctrl+S 不记台账；写入失败不影响保存 / 渲染）；桌面详情产出页合并台账显示来源工程 / 版本，未归属产出给出提示并可手动关联（搜索 + 键盘选择）、状态下拉（进行中 / 定稿 / 已交付）、备注双写（台账 + 本地配置）、pending 由扫描确认；复核修复同路径重复确认产出合并重复行、Blender `source.kind` 别名、symlink 断言、关联选择器 IME 组合态、路径型查找取最新记录等。
- 悬浮球六种样式（默认 H 小助手）（`72875cf`，合并 `c620888`）：悬浮球去掉「项目首字 + 圆底」，默认 H 小助手（圆角方 + 两只眼睛；亮色主题白底墨眼、暗色主题炭底白眼；无激活工程时眼睛变淡、绿点隐藏；悬停轻抬 + 眨眼，减少动效时关闭）；设置 → 外观 新增「悬浮球样式」：小助手（默认）/ 墨章笔尖（A）/ 白瓷笔尖（B）/ 应用印记（C）/ 状态环（D）/ 便签（E），带小球预览，点击立即生效并写入 `config.ui.ballStyle`，重启保持，旧配置缺失或非法值回落小助手；面板、拖动、快捷键、窗口尺寸不变。
- 版本与发布：`df6caac` 更新 `app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js` 至 `3.0.0-rc.34` / `RC34` / `ProjectSpecTool_v3.0_RC34_Setup.${ext}`；推送 `feat/tray-quickopen`（`8a8ae57..df6caac`，未 force）并发布 `v3.0.0-rc.34` 到 GitHub Release（Latest，非 draft、非 prerelease，tag 指向 `df6caacdec0b537e11dba131e20ffa3aa582129f`，**未合并 `main`**）；上传 exe 时 `gh release upload` 默认网络连接被对端重置，改用直连网卡 `curl --interface` 兜底成功（HTTP 201），远端 3 个资产大小与 digest（SHA256）与本地一致，远端 `latest.yml` 与本地一致。
- 主人决策（2026-12-20）：明确要求「先发 RC34 测试版」；本版为测试版，**未合并 `main`**（也未合并 `main` 到功能分支，仅通过临时分支快进推送 `docs/HANDOFF.md` 记账），不含黑匣子 `spec-journal` 等其它分支功能。
- 已知残余（不影响发布）：本机无真实 AE / C4D / Blender 宿主，三端插件仅经 stub / fake-host 与桌面回归验证，需在真实宿主重新部署插件后验收；`screenshots/quicknote-regression/` 其余 26 张旧截图仍显示旧「星」球、移除首字后少量死代码（`main.js` firstChar、`quicknote.css` `--qn-fs-char`）；设置页预览为无阴影扁平近似（实际悬浮球保留阴影）。
- 家里电脑升级方式：设置 → 关于 → 检查更新，或从 GitHub Release 页面下载 `ProjectSpecTool_v3.0_RC34_Setup.exe` 手动安装。

## 公司电脑新增进度（2026-12-21，RC36：主人 RC35 实测反馈五项修复，已发布 `v3.0.0-rc.36`，短分支 `Arnoldkevin/rc36-feedback` 未合并 `main`）

- 背景：公司电脑升级 RC35 后主人实测反馈五项：① 白底上悬浮球/速记面板背后有阴影切割线；② 任务栏出现两个本软件图标、关掉其一后悬浮球消失，且软件内没有开关；③ 点击工程后右侧工程检查器「所属项目」前的图标仍是首字块「企」；④ 产出已有来源工程，工程侧缺反向「相关产出」；⑤ 速记面板缺少直接打开主界面的按钮（要求放在速记页签本身，不能藏在快捷打开页底部）。
- 修复内容（分支 `Arnoldkevin/rc36-feedback`，从 `main` `a3137c2` 拉出；提交 `508c60e` 悬浮球与速记面板、`1c64a7e` 主窗口、`08a3324` design.md、`075be64` 第一轮复核 P3 收尾、`583de4b` 回归截图、`3074a20` 第二轮复核 P2/P3 修复、`679bcfe` 回归截图、`24834f5` RC36 版本号）：
  - 阴影留白（`508c60e`）：球窗口 108×108（60+24×2）；面板不对称留边左右 38 / 上 24 / 下 52；`.qn-panel` overflow visible；窗口取球窗口与面板外扩矩形的并集；白底 28 张截图四边像素核对无硬切边（`shadowNotClipped`）。
  - 任务栏 / 关闭兜底 / 「显示悬浮球」开关（`508c60e`）：quicknote 窗口 `type: 'toolbar'`（Electron 31.7.7 实测扩展样式 0x88，WS_EX_TOOLWINDOW 且无 APPWINDOW）；`close` 拦截改为收起不销毁、`before-quit` 放行真正退出（独立 WM_CLOSE 探针 268ms 正常退出）；`config.ui.showBall` 默认 true、即时生效、重启保持，关闭时隐藏窗口（全局快捷键仍可唤起/收起面板，收起后隐藏），重新开启恢复记忆位置；设置 → 外观 新增开关行（外观共 13 项），搜索「悬浮球」多命中同时高亮「悬浮球样式」与「显示悬浮球」两行。
  - 工程检查器项目图标（`1c64a7e`）：`.insp-proj` 由 `avatar()` 首字块改为 `projectMarkHtml`（20px，客户色 + 固定母题），数据补 `projClient`；删除不再使用的 `avatar()` 与 `.avatar` 样式。
  - 相关产出（`1c64a7e`，`075be64`/`3074a20` 加固）：工程检查器「完整路径 / 所属项目」之后新增「相关产出」区块：类型图标 + 文件名 + 仅已标状态，按修改时间倒序，同路径合并，仅已确认关联（台账自动 + 手动）；点击切到所属项目详情「产出」页签并选中打开产出检查器（目标行滚动进视口并高亮）；最近改动跨项目检查器同样显示（按项目路径 + 数据版本缓存；外部 `notes:changed` 与台账同批变化会可靠定向失效并重读、保留备注草稿；读取中失效完成后重读）；失败有独立错误态 + 重试，有旧结果时刷新失败保留旧列表 + `.ro-stale` 过期提示，成功才清除；空态「暂无相关产出」+ 提示；工程列表行不加数量标记；不改台账 / 备注格式。
  - 面板「打开主页面」按钮（`508c60e`）：面板 header 操作区（切换激活项目与关闭按钮之间）新增主页图标按钮，速记 / 快捷打开 / 工程详情三页签常驻可见，复用 `quicknote:openHome`（显示主窗口主页并收起面板）。
- 主人决策（2026-12-21）：「直接发 RC36」；「相关产出放在右侧工程检查器区块（完整路径 / 所属项目之后）」；「打开主页面按钮要放在速记页签本身就能看到」。RC36 已发布测试版；**未合并 `main`**，是否合并待主人决定。
- 独立只读复核 3 轮（另开干净 worktree，只读审 diff 并独立运行回归/探针）：第 1 轮 PASS（0 阻断，7 条 P3；复核员自跑 quicknote 512/512、rc23 773/773，探针验证 toolbar 0x88、showBall=false 隐藏与面板唤起、WM_CLOSE 268ms 退出、白底像素四边 ≥254）→ 开发修 7 条 P3（`075be64`）→ 第 2 轮 FAIL（2 条 P2 + 5 条 P3：相关产出失败重试状态机卡在「正在读取相关产出…」/过期提示消失、备注与台账签名同批变化跳过定向失效导致整会话过期，另有 loading 竞态、高亮定时器未取消、pending 单槽、watcher 恢复未重新登记、`.ro-stale` 无回归）→ 开发修 2 P2 + 5 P3 并补回归（`3074a20`）→ 第 3 轮 PASS（无 P0–P2，余 1 条 P3 残留；复核员独立复跑 quicknote 512/512、tray 单元 131/131、rc23 806/806）。
- 验证结果（真实数字，版本号 bump 前开发态）：开发 worker 回归 quicknote 512/512（主 474、persist 7、dpi125 11、dpi150 11）、rc23 806/806（write 357 / persist 40 / notesSync 19 / onboarding 88 / empty 21 / olduser 49 / migrate 18 / migratePersist 12 / migrateWeek 14 / migrateUserMonth 13 / ledger 175）、tray 单元 131/131、tray 真实 Electron 229/229；真实项目目录（28,585 文件）、插件目录（9 文件）、真实 `%APPDATA%` 用户配置均未变动。版本号更新至 `3.0.0-rc.36`（`24834f5`）后发布机复跑 rc23 806/806（版本断言 3.0.0-rc.36 通过）、quicknote 512/512、tray 单元 131/131 全过。
- 构建与发布（`24834f5`）：`electron-builder --win nsis --x64 --publish never` 构建成功；`app.asar` 内版本 `3.0.0-rc.36`、包内 464 条目（非 node_modules 158）；包内 `resources/plugin-src` 7 个文件与仓库源码哈希一致、无 `__pycache__` / `*.pyc` / `*.pyo`；`dist/win-unpacked` 主程序 exe 180,925,440 字节；推送分支 `Arnoldkevin/rc36-feedback`（`24834f5`）；发布 GitHub Release `v3.0.0-rc.36`（Latest，非 draft、非 prerelease，tag 指向 `24834f5`，三资产大小 / SHA256 与远端 digest 一致，远端 `latest.yml` 与本地 `cmp` 一致，远端 `main` 仍为 `a3137c2`）。
- 已知残余（不影响发布）：已登记监听的工程目录被移走导致主进程移除 watcher 后，若监听列表 key 不变，目录恢复后需切换选中项才会重新登记（在此之前该工程外部备注 / 台账写入不会自动发现）；若干 nit（`watchNotesProjects` 同步异常时误标 synced、外部刷新路径仅小写未归一化分隔符、渲染层保留测试注入钩子）。
- 公司电脑升级方式：设置 → 关于 → 检查更新，或从 GitHub Release 页面下载 `ProjectSpecTool_v3.0_RC36_Setup.exe` 手动安装；本版未改三端插件源码，插件无需重新部署。

## 公司电脑新增进度（2026-12-21 傍晚，更新源：阿里云国内静态源上线，应用代码尚未切换）

- 主人决定：更新源用 C 方案——国内静态源做日常更新，GitHub Release 保留备份 / 公开下载；主人在公司电脑上确认有阿里云 Linux 服务器（有公网域名）且家里 Mac 有 SSH 密钥；希望公司电脑直接登录服务器上传（不必每次经过家里）。
- 过程：公司电脑用本机原钥匙直连阿里云公网 SSH 均 Permission denied；通过家里 Orca 环境 Home-Mac（Tailscale 链路不稳，多次重试才连上）派 worker `dispatch:ctx_1c0cb3ce1813`（claude / claude-opus-5-5 / xhigh，workspace `/Users/zhaoxu`）在 Mac 上执行：查本机 SSH 配置 → 登录阿里云 ECS → 备份并追加公司电脑公钥 → 下载校验 RC36 三件套 → 上传 → nginx 配置 → 校验 → 回报。worker 已成功（`worker_done`，succeeded）。
- 服务器情况：阿里云 ECS，Ubuntu 22.04，域名 `www.notionreminder.fun`（原站点与另一 app 的 nginx 配置均保留，app 配置 sha256 与备份一致；现有站点 200）。新目录 `/var/www/projectspectool-updates/`（755，3 个文件 644，root:root）；在现有站点 443 server 块插入 `location ^~ /projectspectool-updates/`（root /var/www、autoindex off、try_files $uri =404、gzip off、Cache-Control no-cache），`nginx -t` 通过后 reload；80 端口自动 301 到 https。服务器登录方式与备份位置只记在负责人本机 / 家里 Mac（本仓库是公开仓库，不写 IP、密钥路径、备份目录等细节）。
- 公钥与登录：服务器 root 的 `authorized_keys` 原内容已备份并保留，已追加公司电脑公钥（注释 `7384796@qq.com`）；sshd 允许 `PubkeyAuthentication` 与 `PermitRootLogin`。服务器未安装 tailscale（按要求未装；公司电脑可直接连公网 22 端口，暂不需要）。
- 校验（家里 Mac 侧）：公网 `https://www.notionreminder.fun/projectspectool-updates/latest.yml` 含 `version: 3.0.0-rc.36`；exe HEAD 200、Content-Length 84,641,717、`Accept-Ranges: bytes`；`curl -r 0-99` 返回 206 与 `Content-Range: bytes 0-99/84641717`（blockmap 同样 206）；blockmap HEAD 200、88,952；整文件下载 sha256 与预期一致（exe `f7169f45…fe80`、blockmap `7d728cc0…6e94`、latest.yml `f0aa69c6…daaa`）；http 301→https；不存在路径与目录列表 404；原站 `https://www.notionreminder.fun/` 200。
- 校验（公司电脑 2026-12-21 17:40 左右实测）：用公司电脑本地私钥 `ssh` 登录服务器成功（公司公钥生效），服务器 `/var/www/projectspectool-updates/` 三个文件齐全；`curl` 公网 latest.yml 内容与本地一致（version `3.0.0-rc.36`、exe 名、sha512、size 84,641,717）；exe HEAD 200 84,641,717 + `Accept-Ranges: bytes`；Range 请求 206；blockmap HEAD 200 88,952。公司电脑整包下载测速：150 秒下到 62.4 MB（约 430 KB/s，未跑完即超时中止，非文件问题）——整包 84.6 MB 约需 3 分钟，能下但偏慢，后续可评估服务器带宽 / 换 OSS 或 CDN。
- 已知注意：服务器根分区已用 82%（剩 7.1G）；`certbot renew --dry-run` 因等 Let's Encrypt 接口超时被 worker 终止（证书有效至 2027-03-05，webroot 续期配置未受影响）；网络背景修正：Tailscale 节点 `auto-a1-2c12g` 实为 Oracle Cloud（不是阿里云），另有地址的 443 返回 github.com 证书（像代理），均不是阿里云服务器。
- 下一步（未做）：公司电脑代码 `app/updater.js` 切到自定义静态更新源（generic，默认 `https://www.notionreminder.fun/projectspectool-updates/`，设置里可切回 GitHub）；发版流程加一步上传三件套到阿里云（公司电脑已可直接 ssh/scp/rsync 上传到 `/var/www/projectspectool-updates/`）；改完跑回归 + 独立复核后发 RC37。每次覆盖上传 3 个同名文件（latest.yml、exe、blockmap）。

## 家里电脑新增进度（2026-12-20，RC35：三端插件根目录切换刷新与重映射 + AE 三项修复，已发布 `v3.0.0-rc.35` 并合并进 `main`）

- AE 插件三项实测问题修复与复核修复（`374f3a3`，合并 `8c6102d`；复核修复 `61a4e04`）：
  - 保存与输出页：去掉顶部 56px 空白预留区（不再为说明预留）；底部状态栏改为多行统一反馈区（成功绿色 / 失败红色 / 提示琥珀色）。
  - 首次保存反馈：未保存新工程首次保存成功后，底部明确显示「【已保存工程 · 版本】文件名 / 目录 … · 时间」，且心跳 / 配置刷新不丢失（绑定本次保存的文档）；切换文档后清除。
  - 根目录切换刷新与重映射：面板心跳与所有动作前检测 `config.json` 签名变化并自动刷新状态；当前已打开工程在旧根时，按 新根目录名 → `.project_spec.json` 的 projectId → P 编号 在新根匹配同名项目，保存工程 / 渲染队列 / 备注都走新根；新根无匹配保留原行为；列表不再带入根外 `lastProjectPath`；根目录确实变化且匹配到才沿用原选中项目，根未变仅清空 `lastProjectPath` 不误报。
  - 复核修复（`61a4e04`）：ExtendScript ES3 兼容（`trimStr` 替代 ES5 `String.trim`，ES3 严格环境测试）；配置变化刷新保留未保存的备注 / 星标编辑（真正切换文档 / 项目才重置）；重映射时备注相对路径按物理文档所属旧根项目计算，新根项目不产生孤立备注条目。
- C4D 与 Blender 插件同类问题修复（`cf758e1`，合并 `73b4094`）：
  - 自动 / 动作前刷新：C4D 对话框 Timer、Blender 心跳检测配置签名变化刷新状态；保存工程 / 渲染输出 / 设全局 / 存备注 / 打开 / 弹窗确认等所有动作前确保配置最新。
  - 根目录切换重映射：旧根已保存工程在新根按 目录名 → projectId → P 编号 匹配同名项目，保存工程、渲染输出目录、备注写入都落新根；未保存新工程 + 切根按原选中 / 全局激活项目匹配新根 P 编号；新根无匹配保留原行为；两插件 `list_managed_projects` 不再纳入根外 `lastProjectPath`；根确实变化且匹配成功才沿用原选中项目，根未变只清空 `lastProjectPath` 不误报。
  - 不丢编辑 / 备注不孤立：配置变化刷新保留备注框、星标与树备注框未保存编辑（真实切换文档 / 项目才重置）；重映射备注相对路径按物理旧根项目计算，保存进新根后按新相对路径写入并清理旧条目避免孤儿。
  - 复核修复（`59a3c54`，测试 `f914bba`，合并 `ec23ff2`）：C4D 树备注框选中非当前文档行时配置刷新保留该行与未保存输入，根切换映射到新根同 rel 行（新根无对应行时保留输入、不顶替选中当前文档行、不写错文件），大窗弹窗打开时记住目标行、确认只写记住的目标（失效时明确拒绝）；C4D / Blender 手动切换项目后配置变化刷新保留手动所选项目（根未变保持；根切换按 目录名 → projectId → P 编号 重映射；新根无匹配保留为外部项目），未保存备注 / 星标只跟随原归属项目（仅同项目或根切换重映射迁移），保存守卫防写无关项目；Blender 心跳在无 window_manager 时不推进已应用配置签名（恢复后下一次心跳 / 动作刷新），C4D 仅在实际完成刷新后推进签名；C4D 树刷新 / 双击先确保配置最新、保存署名等窄窗口不吞根切换签名、模态确认后重读命名模式。
- 版本、构建与发布（`ce94bdd`）：更新 `app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js` 至 `3.0.0-rc.35` / `RC35` / `ProjectSpecTool_v3.0_RC35_Setup.${ext}`；推送 `feat/tray-quickopen`（`df6caac..ce94bdd`，未 force）；`electron-builder --win nsis --x64 --publish never` 构建成功，`app.asar` 内版本 `3.0.0-rc.35`、包内 464 个应用条目（含 quicknote / 命名 / 台账相关文件）；包内 `resources/plugin-src` 7 个文件齐全且与仓库源码哈希一致，内部无 `__pycache__` / `*.pyc` / `*.pyo`；`dist/win-unpacked` 主程序 exe 180,925,440 字节；发布 GitHub Release `v3.0.0-rc.35`（Latest，非 draft、非 prerelease，tag 指向 `ce94bdd`；三资产大小 / SHA256 与远端 digest 一致，远端 `latest.yml` 与本地完全一致）。
- 合并 `main`：RC35 发布并远端核验全部通过后，按主人决定把 `feat/tray-quickopen` 合并进 `main`（`--no-ff`，合并提交 `5064796`，父提交 `3163db6` + `ce94bdd`；合并无冲突，`docs/HANDOFF.md` 保留 `main` 版本）；`main` 现含 RC28–RC35 全部代码，`git diff 5064796 ce94bdd -- . ':(exclude)docs/HANDOFF.md'` 为空（代码树与 RC35 完全一致，仅 HANDOFF 不同）；推送 `main`（非 force），并在 `5064796` 之上追加本 HANDOFF 记账提交（`docs: HANDOFF 记账 RC35 并记录合并 main（feat/tray-quickopen → main）`）。
- 验证结果（独立只读复核，真实数字）：`run-plugin-ae-stub.js` 20/20（新增 4 个用例：ES3 严格环境 trim 缺失重映射、配置刷新保备注编辑、同根清空 lastProjectPath 不误报、重映射备注 relPath 不孤立）；`plugin_ae_quicknote_stub_test.js` 31/31；`run-plugin-python-stub.py` 22/22（新增 C4D/Blender 根切换用例 2 个 + 第 2 轮复核修复用例 5 个；旧版 `73b4094` 代码上 17/22、5 个新用例均 AssertionError）；`plugin_quicknote_fake_test.py` 56/56；`run-plugin-e2e.js` 48/48（全新空 targets 目录）；`run-tray-unit.js` 131/131；独立只读复核：AE 第 1 轮 FAIL（抓出 ES3 trim 阻断）→ 第 2 轮 PASS；C4D/Blender 第 1 轮 FAIL（核心链路 PASS，抓出 C4D 树备注非当前行编辑丢失/错行、手动切换项目后备注改归属两处）→ 第 2 轮 PASS（旧探针重跑已消除、F1–F4 新探针全 PASS、5 套测试独立复跑全绿）。
- 已知残余（不影响发布）：
  - 本机无真实 AE / C4D / Blender 宿主，三端插件仅经 stub / fake-host 验证，需在真实宿主重新部署插件后验收；
  - AE 插件 `_rootRemapActive` 在同一会话发生过重映射后不复位：根未再变化时打开另一个根外工程，若其目录名 / 编号 / projectId 能匹配当前根内项目仍会重映射（对「切根后继续打开旧根工程」正是期望行为，仅在外部工程同名巧合时偏宽）；
  - C4D `refresh_state` 末尾重读签名与 `_save_cfg_field_and_mark_applied` 读改写存在极窄 TOCTOU 窗口（复核 monkeypatch 复现，低）；C4D 树备注处于「原选中文件在新根未找到（保留未保存备注）」pending 状态时点「刷新列表」会清掉未保存列表备注；新根无匹配时弹窗保留仍存在的旧外部目标并写入原项目（行为观察，不写新根 / 错误项目）；根切换后原选中树行在新根不存在时 UI 选择为空并保留输入，需用户重新点选目标再保存；
  - AE 备注冲突取舍：用户有未保存备注且外部同时修改磁盘备注时，配置变化刷新保留用户编辑，随后「存备忘」会以用户编辑覆盖外部最新值（修复前是配置刷新直接丢弃用户编辑）。
- 真机验收提醒：请主人在测试版中重点验收（三端插件需重新部署）① AE 面板保存与输出页无空白预留区、首次保存有清晰成功反馈、切换项目根目录后自动刷新且保存 / 渲染写新根；② C4D 与 Blender 切换项目根目录后刷新与旧工程重映射（保存 / 输出写新根）；③ 回归检查：命名双模式、输出关联台账、悬浮球六种样式仍正常。
- 主人决策（2026-12-20）：「发 RC35 测试版，C4D 和 Blender 一起修复」「等 RC35 发完再合并吧。也弄成 main 吧」→ RC35 完整发布并核验成功后已合并 `main`（仍不含黑匣子 `spec-journal` 等其它分支功能），后续小改动从 `main` 拉短分支。
- 家里电脑升级方式：设置 → 关于 → 检查更新，或从 GitHub Release 页面下载 `ProjectSpecTool_v3.0_RC35_Setup.exe` 手动安装；安装后三端插件需重新部署。

## 家里电脑新增进度（2026-12-20，分支 `feat/tray-quickopen` / `8a8ae57`，已发布 `v3.0.0-rc.33`，未合并 `main`）

- 悬浮球与当前工程速记面板 v3 并入开发主线（合并提交 `2f01d5b`，合并 `quicknote-ball` 分支 `d57d787`，含 `0dfefef`、`68878e9`、`37fa1ec`、`32d000c`、`ed20020`）：悬浮球 + 「速记 / 快捷打开」双页签面板，共用头部与当前工程提示；关闭态保持 76×76 悬浮球、移除旧悬停卡；全局快捷键（默认 `Ctrl+Alt+P`）改为唤起 / 收起速记面板；速记页输入框 112–200px 自动增高、字数统计、`Enter` / `Shift+Enter` 换行、`Ctrl+Enter` 保存、打开同步聚焦与 IME / 组合结束守卫、页签切换 / 刷新 / 重开保留草稿；最近备注卡片显示简化工程名、修改时间、软件图标与标记图标，摘要与工程名左对齐，按实际存在的工程校验并保持 `noteUpdatedAt` 倒序去重；备忘同步失败给出中文原因。
- 快捷打开与面板内详情：全部工程按修改时间从新到旧（`修改时间 ↓`）+ 固定筛选行（全部 / 主工程 / 重点 / 测试 / 普通）与计数、当前打开工程高亮、项目目录与固定底栏（打开项目主页 / 全部项目）；点工程进入面板内工程详情（元信息：修改时间 / 工程类型 / 相对路径；备注合一卡片追加保存），不直接启动工程；底部 2×2 固定操作区（打开工程 / 打开所在目录 / 复制路径 / 在主窗口查看），`Esc` 逐级安全退出。
- 三端插件（AE / C4D / Blender）上报当前打开工程并对齐 `noteUpdatedAt`（`37fa1ec`）：新增 `current_engineering_<host>.json` 状态上报（原子写入，运行期心跳与打开 / 切换 / 保存事件上报，关闭清理）；三端备注写入仅在备注文本变化时更新秒级 `noteUpdatedAt`，只改星标保留 / 回填旧值。
- rc23 回归退出崩溃修复（`a299b0e`）：合并后主窗口与悬浮球启动时并发读取软件图标，重复调用 `app.getFileIcon` 在 Electron 回归退出 `app.exit()` 时偶发 `0xC0000005`；修复为软件图标扫描共享进行中的 Promise、新增 `whenIdle()`，回归退出前最多等待 3 秒；修复后 rc23 回归（历史脚本名，不代表当前版本）连续 5 次通过且退出码 0。已知残余（不影响发布）：生产环境 `app.quit()` 路径未等待软件图标扫描完成、回归 `force` 扫描与进行中扫描共享、部分截图启动分支仍用 `app.quit()`。
- 版本与发布：`8a8ae57` 更新 `app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js` 至 `3.0.0-rc.33` / `RC33` / `ProjectSpecTool_v3.0_RC33_Setup.${ext}`；推送 `feat/tray-quickopen`（`32c9d11..8a8ae57`，未 force）并发布 `v3.0.0-rc.33` 到 GitHub Release（Latest，非 draft、非 prerelease，tag 指向 `8a8ae57780520541d02d89c27832c0a6fa418b66`，**未合并 `main`**）；上传 exe 时默认网络连接被重置，改用直连网卡 curl 兜底成功，远端资产大小与 digest（SHA256）与本地一致。
- 主人决策（2026-12-20）：明确要求「现在发 RC33，先排查 rc23 退出码问题再发」；本版为测试版，**未合并 `main`**，不含黑匣子 `spec-journal` 等其它分支功能；`quicknote-ball` 已合并进 `feat/tray-quickopen` 并随本版发布，仍未合并 `main`。
- 家里电脑升级方式：设置 → 关于 → 检查更新，或从 GitHub Release 页面下载 `ProjectSpecTool_v3.0_RC33_Setup.exe` 手动安装。

## 家里电脑新增进度（2026-12-19，分支 `feat/tray-quickopen` / `32c9d11`，已发布 `v3.0.0-rc.32`，未合并 `main`）

- 三端插件（AE / C4D / Blender）保存闭环修复（`3170d78`）：手填工程名 / 渲染名不再被刷新覆盖；命名弹窗默认带入当前名称并被实际采用；保存 / 输出的成功与失败改为持久可见的状态反馈（带文本状态前缀）；60 秒内重复保存先确认；防止双击重复触发；顶部显示当前工程 / 版本提示。
- 独立验证 P2 / P3 修复（`f169fd2`）：F1 AE 当前工程角标 / 操作反馈高度 34/36 → 52/56，C4D 多行角标 / 反馈 34/34 → 56/60，适配 3 行内容；F2 AE 角标与反馈统一显式文本状态前缀（颜色仅 best-effort）；F4 Blender 保存 / 写入渲染路径后按实际落盘规则规范化名称并回写（非法字符转 `_`，空 / 空白回退默认名）；F5 Blender 60 秒防重仅在当前文档路径与上次保存目标一致时触发；O1 AE `decodeURI` 统一安全封装，兼容已解码文件名中的字面 `%`；F6 electron-builder `extraResources` 为 ae / c4d / blender 增加过滤，排除 `__pycache__` 与 `*.pyc` / `*.pyo`。
- 筛选栏布局调整（`f19a49d`）：最近改动与项目详情页的「类型」筛选靠左，「标记」筛选与搜索框成组靠右，窄屏换行并保持右对齐；筛选语义与计数不变。
- 今天 / 昨天工程与产出显示具体修改时间（`5fb104e`）：渲染层与主进程统一按本地自然日判定，显示为 `今天 HH:MM` / `昨天 HH:MM`，更早日期格式不变，悬停保留完整日期时间；覆盖最近改动、全部项目列表 / 卡片、详情工程 / 产出表、工程 / 产出检查器与详情头辅助行；无效时间仍显示 `—`；分组 / 排序 / 布局不变。
- 版本与发布：`32c9d11` 更新 `app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js` 至 `3.0.0-rc.32` / `RC32` / `ProjectSpecTool_v3.0_RC32_Setup.${ext}`；推送 `feat/tray-quickopen` 并发布 `v3.0.0-rc.32` 到 GitHub Release（Latest，非 draft、非 prerelease，tag 指向 `32c9d11066be346bb6268ffc0aab9358c57b167e`，**未合并 `main`**）。
- 主人决策（2026-12-19，Item 23）：明确答复「推送并发布 RC32 测试版（不合并 main）」；本版仍为测试版，未合并 `main`，不含其它分支（黑匣子 `spec-journal`、悬浮球 `quicknote-ball` 等）功能。
- 家里电脑升级方式：设置 → 关于 → 检查更新，或从 GitHub Release 页面下载 `ProjectSpecTool_v3.0_RC32_Setup.exe` 手动安装。

## 家里电脑新增进度（2026-12-19，分支 `feat/tray-quickopen` / `7322310`，已发布 `v3.0.0-rc.31`，未合并 `main`）

- 「全部项目」当前激活项目视觉重设计为「墨玉反相」：列表 / 卡片统一反色强调，浅色 / 深色镜像配色（jade / indigo / graphite）；卡片保留整卡反色 + 强调环 + 实心「✓ 当前激活」角标与白底胶囊，列表行反色 + 加粗 + 当前激活胶囊，行高 58px / 卡片 186px / 封面 96px 几何不变。
- P3 修复（`3608a6c`）：深色 graphite 激活卡空项目 / 缺目录角标对比度不足（底 / 封面 2.49 / 2.46:1）→ 激活卡专项改为浅底深字（空项目底 / 封面 5.37:1、文字 / 底 11.19:1；缺目录 5.26:1、5.58:1）；6 个主题 × 强调色组合的两类角标全部满足底 / 封面 ≥3:1、文字 / 底 ≥4.5:1，浅色与深色 jade / indigo 数值不变。
- 全部项目点击修正（`57c95a3`）：点击项目行 / 卡片只进入详情查看，不再误设为当前激活项目；改为详情页显式「设为当前项目」按钮（鼠标与键盘均可，卡片内部按钮不抢键盘事件）。
- 快速打开全局快捷键自定义（`d78b343`、`6902db5`）：设置 → 关于 → 「后台与快速打开」支持录制自定义快捷键（录制临时注销原快捷键、取消 / 恢复默认）；无修饰键等非法组合、被占用冲突时提示并保持 / 恢复原快捷键不变；关闭开关保留配置、重新开启按自定义值注册；持久化 `config.json`；托盘提示 / 右键菜单 / 首次隐藏气泡文案跟随当前快捷键；修复配置快捷键损坏时启动回退默认并提示无效，以及关闭 / 录制态反馈问题。
- 版本与发布：`7322310` 更新 `app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js` 至 `3.0.0-rc.31` / `RC31` / `ProjectSpecTool_v3.0_RC31_Setup.${ext}`；推送 `feat/tray-quickopen` 并发布 `v3.0.0-rc.31` 到 GitHub Release（Latest，非 draft、非 prerelease，tag 指向 `7322310f5a28abf594817bce4f164e52a1ea4913`，**未合并 `main`**）。
- 主人决策（2026-12-19）：先修 P3 再推送并发布 RC31 测试版；仍未合并 `main`，等主人测试确认后再合并；另一个聊天的「黑匣子」说明保持不动。
- 并行开发（Item 16，2026-12-19 记录）：`Arnoldkevin/quicknote-ball` 仍是独立开发分支，未合并 `main`、未发布。
- 家里电脑升级方式：设置 → 关于 → 检查更新，或从 GitHub Release 页面下载 `ProjectSpecTool_v3.0_RC31_Setup.exe` 手动安装。

## 家里电脑新增进度（2026-12-19，分支 `feat/tray-quickopen` / `5d0e30c`，已发布 `v3.0.0-rc.30`，未合并 `main`）

- 「最近改动」「项目详情」按工程标记筛选：新增「标记」筛选（全部 / 主工程 / 重点 / 测试），与类型、仅当前项目、搜索组合生效；纯筛选语义，同一项目多个主工程 / 多个重点工程 / 多个测试工程同时列出（不做滚动定位或单个高亮）；标记计数按类型 / 仅当前 / 搜索范围、类型计数按标记 / 搜索范围对称实时重算，任何组合下选中胶囊数量 = 当前结果数、分组头显示可见条数；筛选后选中行被筛掉清空检查器，仍可见则保留；空状态按原因区分并给「查看全部工程」/「清除筛选」。
- 键盘焦点恢复：类型 / 标记 / 产出分类胶囊、视图页签、最近改动「只看当前项目」开关与空状态按钮在点击或键盘激活重绘后恢复到同一功能控件（胶囊 / 开关 / 页签 / 空态按钮用 `focus({ preventScroll: true })`，搜索框走既有 `S.focusQ` 的普通 `focus()`），不触发滚动定位或高亮。
- 「全部项目」当前激活项目强调：列表行浅玉青底 + 2px 内强调环 + 项目名 / 编号加粗 + 实心「✓ 当前激活」胶囊（行高仍 58px、不加 border-left、不改列宽）；卡片整卡强调边框 + 2px 内强调环 + 浅底 + 封面 / 脚注强调线 + 实心「✓ 当前激活」角标与白底胶囊（高仍 186px、封面 96px，几何不变）；暗色主题与其它强调色跟随令牌切换，1100 窄窗下角标 / 时间 / 脚注胶囊不截断不重叠，超长客户名单行省略。
- 设计文档与回归：`app/design/design.md` 补入筛选 / 激活强调 / 焦点恢复设计说明（`7d4adb6` 修正措辞：搜索框走 `focusQ` 普通 `focus()`，胶囊 / 开关 / 页签 / 空态按钮用 `preventScroll`）；新增 `app/regression-quicklocate.js` 与 `app/scripts/run-quicklocate-regression.js`（已纳入 `build.files`）；独立复核两轮发现的 2P1+3P2（`ee24a1f`）与残留焦点 P2（`158ae3c`）已修复并补真实回归。
- 版本与发布：`a1961b9` 工程标记筛选 + 激活项目强调、`a81e09e` 真实回归与截图、`ee24a1f` 修复 2P1+3P2、`158ae3c` 修复焦点 P2、`7d4adb6` 文档措辞；版本号升至 `3.0.0-rc.30`（`5d0e30c` 更新 `app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js`），已推送 `feat/tray-quickopen` 并发布 `v3.0.0-rc.30` 到 GitHub Release（Latest，tag 指向 `5d0e30c8d3a2d5904e7892b07e02322e70c2bcb4`，**未合并 `main`**）。
- 主人决策（2026-12-19）：开发分支先发 Release 测试版，**未合并 `main`**，等主人测试确认后再合并；另一个聊天的「黑匣子」说明保持不动。
- 家里电脑升级方式：设置 → 关于 → 检查更新，或从 GitHub Release 页面下载 `ProjectSpecTool_v3.0_RC30_Setup.exe` 手动安装。

## 家里电脑新增进度（2026-12-18，分支 `feat/tray-quickopen` / `47c6eb9`，已发布 `v3.0.0-rc.29`，未合并 `main`）

- 关闭驻留后台：桌面端点右上角关闭（X）隐藏到 Windows 系统托盘，进程继续后台运行；托盘菜单有「显示 / 隐藏主窗口」「退出」，只有托盘「退出」才真正结束；更新重启、`before-quit` 等真正退出流程不被拦截。
- 快速打开：托盘图标单击/双击显示或隐藏窗口；全局快捷键默认 `Ctrl+Alt+P`，被其他程序占用时自动改用 `Ctrl+Alt+Shift+P` 并在设置页提示；再次启动 exe / 快捷方式触发单实例 `second-instance`，唤回并聚焦已有窗口；首次隐藏到托盘气泡提示一次。
- 设置：设置 → 关于页新增「后台与快速打开」卡片，含「关闭按钮最小化到托盘」「全局快捷键」两个开关，写入 `config.json` 持久化（`closeToTray`、`globalShortcut`，默认开启）；改动 11 个文件（`app/main.js`、`app/tray-quickopen.js`、`app/renderer/app.js`、`app/preload.js`、`app/updater.js`、回归脚本与 `package.json` 等）。
- 全部项目卡片模式分组修复（提交 `5f7d5de`）：原因是从 RC23 起卡片视图为连续扁平网格，切换「分组」（相对/按周/按月）只改封面小角标和顺序、没有组头可折叠，看起来分组调整不管用。现卡片视图按时间分组：每组可折叠组头（标题 + 项目数 + ▾/▸）+ 组内自适应卡片网格（保留 186px 卡片 / 96px 封面 / 角标）；卡片内切换分组即时重排并写入 `ui.timeGroup` + `timeGroupExplicit`；折叠状态写 `wallCollapsedMonths`，与列表共用状态，切换模式与重启保持；新增 `app/regression-all-cards-group.js` 与 `app/scripts/run-cards-group-regression.js`，同步更新 `app/design/design.md` 与 `app/regression-rc23.js` 断言。
- 版本与发布：`v3.0.0-rc.28` 在 `68444cd`；版本号升至 `3.0.0-rc.29`（`dfda7b0` 更新 `app/package.json`、`app/package-lock.json`、`app/design/design.md`、`app/regression-rc23.js`；`47c6eb9` 把 `regression-all-cards-group.js` 补入 `build.files`），已构建并发布 `v3.0.0-rc.29` 到 GitHub Release（Latest，tag 指向 `47c6eb9`，**未合并 `main`**）。

## 已完成的验证

- 桌面端完整 Electron 回归：**560/560 通过**（write 317、persist 34、notesSync 19、onboarding 88、empty 21、olduser 24、migrate 18、migratePersist 12、migrateWeek 14、migrateUserMonth 13）；真实项目目录（28,531 个文件）与真实插件目录（9 个文件）未变化。
- 插件部署 E2E：48/48 通过（仅临时目标，未碰真实插件目录）。
- 不启动真实 AE 的模拟脚本通过（`scheduleTask` 调用 0 次）；C4D / Blender 同步逻辑单元测试通过。
- RC27 安装包构建成功，打包版启动冒烟通过，`app.asar` 版本为 `3.0.0-rc.27`，包内 7 个插件/配置文件与仓库源码哈希一致。
- 托盘驻留与快速打开（`feat/tray-quickopen` / `a05529d`）：新增纯 Node 单元 **77/77** 通过；真实 Electron + 临时 userData 冒烟 **135/135** 通过（smoke 34、persist 26+27、beforeQuit 13、closeDisabled 12、singleInstance 16），真实用户配置未改动；既有 RC23 回归 **560/560**、更新 E2E **58/58** 通过。
- RC28 打包与发布验证（`68444cd`）：版本号提交后复跑 RC23 回归 **560/560**、更新 E2E **58/58**（19+18+21）、托盘单元 **77/77**、Electron 托盘冒烟 **135/135** 通过；安装包 `ProjectSpecTool_v3.0_RC28_Setup.exe`（84,384,313 字节，SHA256 `0888889af182f53d6c195f7267f900fd841511154288f57c77e097885d00cb3d`）构建成功；打包版 exe 用临时 userData 冒烟 **34/34** 通过；`app.asar` 内版本 `3.0.0-rc.28`，包内 140 个应用文件、`resources/plugin-src` 7 个文件、demo-projects 307 个文件哈希与源码一致；真实用户 `config.json` 未变动；GitHub Release 三个资产大小与本地一致，远端 `latest.yml` 含 `3.0.0-rc.28`、正确 exe 名与 sha512。
- RC29 打包与发布验证（`47c6eb9`）：`app.asar` 内版本 `3.0.0-rc.29`，包内 142 个应用文件（含 `tray-quickopen.js`、`regression-tray.js`、`regression-all-cards-group.js`）、`app.asar.unpacked/deploy-helper.ps1`、`resources/plugin-src` 7 个文件、demo-projects 307 个文件哈希与源码一致（25/25 检查通过）；卡片分组回归 **124/124**（write 80 / persist 44）、RC23 回归 **560/560**、更新 E2E **58/58**（19+18+21）、托盘单元 **77/77**；`e2e:tray` **122/134**、打包版 exe 冒烟 **30/33**——失败项全部是本机已运行的 RC28 占用了全局快捷键（`Ctrl+Alt+P` 与 `Ctrl+Alt+Shift+P` 均注册失败）造成的环境性失败，真实用户 `config.json` 未变化；安装包 `ProjectSpecTool_v3.0_RC29_Setup.exe`（84,391,215 字节，SHA256 `3dda7fac01ba3965b55c168b9e9923deee8d06ddecf95f739b089a51f19c2c1f`）、`.blockmap`（88,493 字节）、`latest.yml`（372 字节）；GitHub Release 三个资产大小与本地一致，远端 `latest.yml` 含 `3.0.0-rc.29`、正确 exe 名与 sha512。
- RC30 回归与发布验证（`5d0e30c`）：版本号更新后复跑 quicklocate 回归 **147/147**、RC23 完整回归 **560/560**（运行版本断言为 `3.0.0-rc.30`，真实项目目录与真实插件文件未变化）；独立复核两轮通过（quicklocate 147/147、卡片分组 124/124、托盘 135/135、RC23 560/560）；安装包构建成功，`app.asar` 内版本 `3.0.0-rc.30`，包内 143 个应用文件（含 `regression-quicklocate.js`）、`resources/plugin-src` 7 个文件、demo-projects 307 个文件哈希与源码一致；安装包 `ProjectSpecTool_v3.0_RC30_Setup.exe`（84,420,370 字节，SHA256 `45ad646b790563efe2f6742f2836efad60c36060f7ffa1f4479ec6e8d4f65cbc`）、`.blockmap`（88,627 字节，SHA256 `4b4c6effd2b28b0e51f21bbb7ca3638b21f69b86b447a4438f9232754e0dcb4f`）、`latest.yml`（372 字节，SHA256 `3c131ef565cea2d63dfe5017a76cfdd56a2cb25929399efdc7dd1663ad8b242a`）；远端 3 个资产下载 SHA256 与本地一致，远端 `latest.yml` 含 `3.0.0-rc.30`、正确 exe 名、sha512 与 size 一致。
- RC31 回归与发布验证（`7322310`）：五套回归通过——quicklocate **205/205**（含 P3 新增 17 条对比度断言与 6 组合真实回归）、托盘单元 **121/121**、托盘 Electron **226/226**（smoke 33、persist 26+27、beforeQuit 13、closeDisabled 12、singleInstance 16、shortcut 46、shortcutRestart 27、shortcutCorrupt 17，附加检查 9 项）、卡片分组 **124/124**（write 80 / persist 44）、RC23 **560/560**（运行版本断言 `3.0.0-rc.31`，真实项目目录与真实插件文件未变化）；版本号更新后复跑托盘单元 **121/121**、RC23 **560/560** 通过；安装包 `ProjectSpecTool_v3.0_RC31_Setup.exe`（84,444,721 字节，SHA256 `662e485d6a4d4052f2619e549e0807d9e576460bea9b2ce9540f86f5ea9a9b1d`）、`.blockmap`（88,748 字节，SHA256 `62144132024582081d10c3fcea03da44e302fd30b6cb155f45ffd63fc743aa1b`）、`latest.yml`（372 字节，SHA256 `8477b74d6ad5900dd48e0cff910fc457164e493e747d19f43aabc95119c8b6d5`）；远端 3 个资产大小与 digest（SHA256）与本地一致，远端 `latest.yml` 含 `3.0.0-rc.31`、正确 exe 名、size 与 sha512 一致，`releases/latest` 为 `v3.0.0-rc.31`，远端分支 `feat/tray-quickopen` = `7322310`。
- RC32 回归与发布验证（`32c9d11`）：整合回归通过——tray-unit **121/121**、tray Electron **226/226**、quicklocate **214/214**、cards-group **128/128**、rc23 **564/564**、AE stub **5/5**、Python stub **8/8**、插件 E2E **48/48**（真实项目目录与真实插件文件未变化，真实用户 `config.json` 未改动）；安装包构建成功（`electron-builder --win nsis --x64 --publish never`），`app.asar` 内版本 `3.0.0-rc.32`、包内 454 个应用文件；包内 `resources/plugin-src` 7 个文件齐全（AE `项目规范助手.jsx`、C4D `ProjectSpecHelper.pyp` / `c4d_spec_core.py`、Blender `blender_spec_core.py` / `project_spec_helper.py`、`config.example.json`、`rules.json`），与源码哈希一致，内部无 `__pycache__` / `*.pyc` / `*.pyo`；`dist/win-unpacked` 主程序 exe 存在（约 173 MB 量级）；安装包 `ProjectSpecTool_v3.0_RC32_Setup.exe`（84,460,858 字节，SHA256 `d5439dd57fd2c53935054c316eb85ee39dcedf25aceededf1c42727e1de64567`）、`.blockmap`（88,663 字节，SHA256 `4a863f134a80a4fff5c2728b2010f7f2b1efc5ca9d042fc7511ff6692838adad`）、`latest.yml`（372 字节，SHA256 `61e47b9a684f6cb63d7aa1f27d501edbb80edf2c3da6b84ac2c3f2b17dd72c9f`）；远端 3 个资产大小与 digest（SHA256）与本地一致，远端 `latest.yml` 与本地完全一致（含 `3.0.0-rc.32`、正确 exe 名、size 与 sha512），`releases/latest` 为 `v3.0.0-rc.32`，远端分支 `feat/tray-quickopen` = `32c9d11`；`main` 仅新增交接文档提交，功能提交未进入 `main`。
- RC33 回归与发布验证（`8a8ae57`）：合并 + 修复后主线与悬浮球两套回归全部通过、退出码 0——quicklocate **214/214**、cards-group **128/128**、rc23 **564/564**（独立复核连续 5 次）、tray-unit **131/131**、tray Electron **229/229**、插件 E2E **48/48**、AE stub **5/5**、Python stub **8/8**；悬浮球 quicknote **389/389**、AE quicknote stub **31/31**、quicknote fake Python **56/56**；回归使用临时 userData / 临时目录，真实用户 `config.json` 前后 SHA256 一致；安装包构建成功（`electron-builder --win nsis --x64 --publish never`），`app.asar` 内版本 `3.0.0-rc.33`、包内 462 个应用条目包含 quicknote 相关文件；包内 `resources/plugin-src` 7 个文件齐全（AE `项目规范助手.jsx`、C4D `ProjectSpecHelper.pyp` / `c4d_spec_core.py`、Blender `blender_spec_core.py` / `project_spec_helper.py`、`config.example.json`、`rules.json`），与源码哈希一致，内部无 `__pycache__` / `*.pyc` / `*.pyo`；`dist/win-unpacked` 主程序 exe 存在（约 173 MB 量级）；安装包 `ProjectSpecTool_v3.0_RC33_Setup.exe`（84,567,895 字节，SHA256 `3e6f6ae817f6bb461b024647885eda80d589947120bd93303a7b8075ba4accf2`）、`.blockmap`（88,737 字节，SHA256 `597b7b264ac7492bc52e82cc008094b6d60802ed7ae2522b3d7e995a9bdfb18d`）、`latest.yml`（372 字节，SHA256 `b6f50beb90869e1ac76a2680366abf8a6190383e301a67bc3ded9755828ce9ae`，含 `3.0.0-rc.33`、正确 exe 名、size 与 sha512）；远端 3 个资产大小与 digest（SHA256）与本地一致，远端 `latest.yml` 与本地完全一致，`releases/latest` 为 `v3.0.0-rc.33`，远端分支 `feat/tray-quickopen` = `8a8ae57`；`main` 仅新增交接文档提交，功能提交未进入 `main`。
- RC34 回归与发布验证（`df6caac`，内容提交 `082fe65`/`a633f40`、`b90f5ff`/`633b29d`/`6a4fb54`/`0c75539`、`81beab2`/`b35148d`、`72875cf`/`c620888`）：独立只读复核结果（发布机未重复跑功能回归，仅执行版本号更新、构建、打包检查与远端核验）——命名双模式 12 套回归 **1850/1850** 通过；输出关联 / 台账 2A 复核修复后 rc23 **731/731**（ledger 118/118）、ledger-unit **19/19**、naming-unit **12/12**、quicklocate **214/214**、cards-group **128/128**、tray-unit **131/131**、tray Electron **229/229**、plugin-ae-stub **13/13**、plugin-python-stub **15/15**、plugin-e2e **48/48**、plugin AE quicknote stub **31/31**、plugin quicknote fake **56/56** 通过；悬浮球六种样式 quicknote **456/457**（唯一失败为本机真实 AE 插件心跳写 `%APPDATA%` 状态文件触发「真实 appdata 未变化」环境守卫，`config.json` 哈希未变，非代码缺陷），其余主线套件全绿；独立复核无 P0–P2 问题；安装包构建成功（`electron-builder --win nsis --x64 --publish never`），`app.asar` 内版本 `3.0.0-rc.34`、包内 464 个应用条目（含 21/21 必备文件）包含 quicknote / 命名 / 台账相关文件；包内 `resources/plugin-src` 7 个文件齐全（AE `项目规范助手.jsx`、C4D `ProjectSpecHelper.pyp` / `c4d_spec_core.py`、Blender `blender_spec_core.py` / `project_spec_helper.py`、`config.example.json`、`rules.json`），与源码哈希一致，内部无 `__pycache__` / `*.pyc` / `*.pyo`；`dist/win-unpacked` 主程序 exe 存在（180,925,440 字节，约 173 MB 量级）；安装包 `ProjectSpecTool_v3.0_RC34_Setup.exe`（84,605,680 字节，SHA256 `303d035fc43fdcbaefd2244d39fa83039c754ecbead53a4470337c193055f0fc`）、`.blockmap`（88,788 字节，SHA256 `92b7a152f87d75dfe7948597a371ed4b4e3674a920c9389a2f60c36b72c2e4e6`）、`latest.yml`（372 字节，SHA256 `1b51eacf70cb8f922d510ec237ebcaa78ca3951ec752485cd6de468e9365962a`，含 `3.0.0-rc.34`、正确 exe 名、size 与 sha512）；远端 3 个资产大小与 digest（SHA256）与本地一致，远端 `latest.yml` 与本地完全一致，`releases/latest` 为 `v3.0.0-rc.34`，远端分支 `feat/tray-quickopen` = `df6caac`；`main` 仅新增交接文档提交，功能提交未进入 `main`。
- RC35 回归与发布验证（`ce94bdd`，内容提交 `374f3a3`/`8c6102d`/`61a4e04`、`cf758e1`/`73b4094`/`59a3c54`/`f914bba`/`ec23ff2`）：独立只读复核结果（发布机未重复跑功能回归，仅执行版本号更新、构建、打包检查与远端核验）——`run-plugin-ae-stub.js` **20/20**（新增 4 个用例：ES3 严格环境 trim 缺失重映射、配置刷新保备注编辑、同根清空 lastProjectPath 不误报、重映射备注 relPath 不孤立）；`plugin_ae_quicknote_stub_test.js` **31/31**；`run-plugin-python-stub.py` **22/22**（新增 C4D/Blender 根切换用例 2 个 + 第 2 轮复核修复用例 5 个；旧版 `73b4094` 代码上 17/22、5 个新用例均 AssertionError）；`plugin_quicknote_fake_test.py` **56/56**；`run-plugin-e2e.js` **48/48**（全新空 targets 目录）；`run-tray-unit.js` **131/131**；独立只读复核：AE 第 1 轮 FAIL（抓出 ES3 trim 阻断）→ 第 2 轮 PASS；C4D/Blender 第 1 轮 FAIL（核心链路 PASS，抓出 C4D 树备注非当前行编辑丢失/错行、手动切换项目后备注改归属两处）→ 第 2 轮 PASS（旧探针重跑已消除、F1–F4 新探针全 PASS、5 套测试独立复跑全绿）；安装包构建成功（`electron-builder --win nsis --x64 --publish never`），`app.asar` 内版本 `3.0.0-rc.35`、包内 464 个应用条目（含 quicknote / 命名 / 台账相关文件）；包内 `resources/plugin-src` 7 个文件齐全（AE `项目规范助手.jsx`、C4D `ProjectSpecHelper.pyp` / `c4d_spec_core.py`、Blender `blender_spec_core.py` / `project_spec_helper.py`、`config.example.json`、`rules.json`），与仓库源码哈希一致，内部无 `__pycache__` / `*.pyc` / `*.pyo`；`dist/win-unpacked` 主程序 exe 存在（180,925,440 字节）；安装包 `ProjectSpecTool_v3.0_RC35_Setup.exe`（84,622,026 字节，SHA256 `e01a7333d51581c6986b7b6fa9e8875c9d69a23cf0796334db38dd8e33dfccb4`）、`.blockmap`（88,819 字节，SHA256 `6e945025c53c269e3cbe546274f113d6db4fcb6b208de5052ea9d3e6e35ef7a3`）、`latest.yml`（372 字节，SHA256 `0fead03c13558282e67a1f7abe1a9f74f19af5930d90efa43cb3ca4b5632d752`，含 `3.0.0-rc.35`、正确 exe 名、size 与 sha512）；远端 3 个资产大小与 digest（SHA256）与本地一致，远端 `latest.yml` 与本地完全一致，`releases/latest` 为 `v3.0.0-rc.35`，远端分支 `feat/tray-quickopen` = `ce94bdd`；合并 `main`：合并提交 `5064796`（`--no-ff`，无冲突，HANDOFF 保留 main 版本），`ce94bdd` 为 `main` 祖先，`git diff 5064796 ce94bdd -- . ':(exclude)docs/HANDOFF.md'` 为空（main 与 RC35 代码树一致，仅 HANDOFF 不同）。
- RC36 回归与发布验证（`24834f5`，内容提交 `508c60e`/`1c64a7e`/`08a3324`/`075be64`/`583de4b`/`3074a20`/`679bcfe`）：独立只读复核 3 轮 PASS → FAIL（2 P2 + 5 P3）→ PASS（无 P0–P2，余 1 条 P3 残留 + nit），详见 RC36 小节；开发态回归 quicknote **512/512**（主 474、persist 7、dpi125 11、dpi150 11）、rc23 **806/806**（write 357 / persist 40 / notesSync 19 / onboarding 88 / empty 21 / olduser 49 / migrate 18 / migratePersist 12 / migrateWeek 14 / migrateUserMonth 13 / ledger 175）、tray 单元 **131/131**、tray 真实 Electron **229/229**；真实项目目录（28,585 文件）、插件目录（9 文件）、真实 `%APPDATA%` 用户配置未变化；版本号更新至 `3.0.0-rc.36` 后复跑 rc23 **806/806**（运行版本断言 `3.0.0-rc.36`）、quicknote **512/512**、tray 单元 **131/131** 全过；安装包构建成功（`electron-builder --win nsis --x64 --publish never`），`app.asar` 内版本 `3.0.0-rc.36`、包内 464 个条目（非 node_modules 158），包内 `resources/plugin-src` 7 个文件与仓库源码哈希一致、无 `__pycache__` / `*.pyc` / `*.pyo`；`dist/win-unpacked` 主程序 exe 180,925,440 字节；安装包 `ProjectSpecTool_v3.0_RC36_Setup.exe`（84,641,717 字节，SHA256 `f7169f456be6ac86f2bff05665fbb1c6971f51e1fe1615d79a675037b305fe80`）、`.blockmap`（88,952 字节，SHA256 `7d728cc078138546c9f2a972cf109d63f53a1a87d9b440b55f0f0fefdbad6e94`）、`latest.yml`（372 字节，SHA256 `f0aa69c66bee703468cb6e32a2588df922450833024c264a16a52860ac44daaa`，含 `3.0.0-rc.36`、`ProjectSpecTool_v3.0_RC36_Setup.exe`、size 84,641,717、sha512 `71alG266jz3CmC4esUoNavcDcv0ah+0Wrqa01PjqW2XeIsrw1NjSMPRvfzVZagF3eYsD1+d/GbOtYfAbiRFaJg==`）；远端 3 个资产大小与 digest（SHA256）与本地一致，远端 `latest.yml` 与本地 `cmp` 一致，`releases/latest` 为 `v3.0.0-rc.36`，远端分支 `Arnoldkevin/rc36-feedback` = `24834f5`、tag 指向 `24834f5`；远端 `main` 仍为 `a3137c2`（RC36 未合并 `main`）。
- 更新源（阿里云国内静态源）上线验证（2026-12-21）：家里 Mac worker（`dispatch:ctx_1c0cb3ce1813`，Home-Mac）登录阿里云服务器 → 上传 RC36 三件套到 `/var/www/projectspectool-updates/` → 备份并修改 nginx → `nginx -t` 通过并 reload → 公网校验 latest.yml 含 `version: 3.0.0-rc.36`、exe HEAD 200 Content-Length 84,641,717、Range 0-99 返回 206、blockmap HEAD 200 88,952、整文件 sha256 与预期一致、http 301→https、现有站点 200；公司电脑实测用公司私钥 ssh 登录服务器成功、公网 latest.yml 内容一致、exe HEAD 200 84,641,717 + `Accept-Ranges: bytes` + Range 返回 206、blockmap HEAD 200 88,952；服务器 app 配置 sha256 与备份一致（现有站点未受影响）。
- **尚未做**：没有打开真实的 AE / C4D / Blender 宿主点击实测（按主人要求）；打包后托盘图标/气泡视觉与系统通知、从 RC27/RC28 自动更新并重启安装的完整流程、真实快捷键按键触发、工程标记筛选与激活项目强调的实机人工体验也尚未实测（单测/冒烟覆盖逻辑与自动回退；测试机 `Ctrl+Alt+P` 被占用时实测自动回退到 `Ctrl+Alt+Shift+P` 并在设置页提示），等家里电脑升级实测。
- **尚未做（RC31）**：真实宿主 AE / C4D / Blender 点击实测；托盘图标 / 气泡视觉与系统通知、从旧版本自动更新并重启安装的完整流程、真实快捷键按键触发与录制体验（含损坏配置回退提示实机观感）、墨玉反相激活卡与点击「设为当前项目」的实机人工体验，均等家里电脑升级 RC31 实测。
- **尚未做（RC32）**：本机无真实 AE / C4D / Blender 宿主，需在真实宿主重新部署插件后验收：多行控件高度与字体截断、AE 状态颜色（可能为默认色，以文本前缀为准）、真实保存 / 回调时序与防重复保存体验；已知残余风险：无跨实例保存锁、版本号非原子、写盘非原子、Windows 保留名 / 路径长度未校验。
- **尚未做（RC33）**：本机无真实 AE / C4D / Blender 宿主，需在真实宿主重新部署插件后验收三端插件上报当前打开工程与保存闭环；悬浮球 / 面板交互（速记、快捷打开筛选 / 排序 / 计数、面板内工程详情与备注续写、`Esc` 逐级退出、快捷键唤起 / 收起）、最近备注简化工程名与软件 / 标记图标、保存失败与备忘同步失败提示、125% / 150% DPI 与深浅色主题均待实机验收；已知残余（不影响发布）：生产环境 `app.quit()` 路径未等待软件图标扫描完成、回归 `force` 扫描与进行中扫描共享、部分截图启动分支仍用 `app.quit()`。
- **尚未做（RC34）**：本机无真实 AE / C4D / Blender 宿主，三端插件仅经 stub / fake-host 与桌面回归验证，需在真实宿主重新部署插件后验收命名双模式（工程 / 产出独立开关，简洁 vs 标准）与输出关联 / 台账（保存 / 渲染写入、桌面来源显示、手动关联、状态、备注）；悬浮球六种样式与「设置 → 外观」切换需实机验收亮 / 暗主题、悬停 / 眨眼与减少动效；已知残余（不影响发布）：`screenshots/quicknote-regression/` 其余 26 张旧截图仍显示旧「星」球、移除首字后少量死代码（`main.js` firstChar、`quicknote.css` `--qn-fs-char`）、设置页预览为无阴影扁平近似（实际悬浮球保留阴影）。
- **尚未做（RC35）**：本机无真实 AE / C4D / Blender 宿主，三端插件仅经 stub / fake-host 验证，需在家里电脑升级 RC35 并在真实宿主重新部署插件后验收 AE 保存与输出页（无空白预留区、首次保存清晰反馈、切根自动刷新写新根）与 C4D / Blender 切根刷新与重映射；已知残余见 RC35 小节（AE `_rootRemapActive` 同一会话内不复位、C4D 极窄 TOCTOU 窗口与树备注 pending 刷新清未保存备注、新根无匹配时旧外部目标保留并写原项目、根切换后原树行不存在需重新点选、AE 未保存备注覆盖外部最新值等，均不影响发布）。
- **尚未做（RC36）**：未在打包后的 RC36 安装包上单独做启动冒烟（发布机只做包内容校验 + 真实 Electron 开发态回归 / 探针 / 白底 28 张截图像素核对）；待公司电脑升级 RC36 真机验收五项反馈及回归检查；本版未改三端插件源码，三端插件真实宿主验收仍见 RC35 / 待办条目。

## 当前待办 / 下一步

1. **RC36 真机验收（等主人操作，最高优先）**：`v3.0.0-rc.36` 已发布（https://github.com/Arnoldkevin/ProjectSpecTool/releases/tag/v3.0.0-rc.36，短分支 `Arnoldkevin/rc36-feedback` `24834f5`，**未合并 `main`**）；公司电脑当前装 RC35，升级 RC36（设置 → 关于 → 检查更新，或从 Release 页面下载 `ProjectSpecTool_v3.0_RC36_Setup.exe`；本版未改三端插件源码，插件无需重新部署）后重点验收：
   - 白色背景上悬浮球 / 速记面板背后四边阴影完整，无阴影切割线（浅色 / 深色主题，展开 / 收起都看）；
   - 任务栏只有一个本软件图标（主窗口），不再出现第二个速记窗口；误关悬浮球不再永久消失；
   - 设置 → 外观 →「显示悬浮球」开关：关掉立即隐藏、打开恢复（回到记忆位置）、重启后保持；关闭时 `Ctrl+Alt+P` / 托盘仍可唤起 / 收起速记面板；
   - 点击工程后右侧工程检查器「所属项目」前显示客户色几何标识（不再是「企」首字块）；
   - 工程检查器「完整路径 / 所属项目」下出现「相关产出」区块：有产出时列出（点击跳到对应项目的产出页并选中），无产出时显示「暂无相关产出」；在「最近改动」里选中跨项目工程时同样显示；
   - 速记页签顶部（关闭按钮旁）有「打开主页面」按钮，一键打开主界面并收起面板（快捷打开、工程详情页签也在）；
   - 回归检查：RC35 及之前功能（托盘驻留与快速打开、悬浮球六种样式、命名双模式、台账与来源工程等）仍正常；
   - 把结果（成功或具体现象）反馈给负责人；并决定 RC36 是否合并 `main`。
2. **更新源切到国内静态源（下一步，待做）**：国内静态源已上线 `https://www.notionreminder.fun/projectspectool-updates/`（RC36 三件套已上传，公网校验通过；公司电脑已可直接 ssh 上传）；但软件 `app/updater.js` 目前仍走 GitHub。下一步改 `app/updater.js` 支持自定义静态更新源（generic，默认用该国内源，设置里可切回 GitHub / 自定义地址），发版流程加一步上传 `latest.yml` + exe + `.blockmap` 到 `/var/www/projectspectool-updates/`；改完跑回归 + 独立复核后发 RC37（并在 RC37 上实测「设置 → 关于 → 检查更新」不走代理）。另：公司→服务器单连接下载约 430 KB/s（84.6 MB 约 3 分钟），后续可评估服务器带宽或换 OSS/CDN；服务器根分区已用 82%，注意容量。
3. **RC35 / 三端插件真实宿主验收（等主人操作）**：打开「设置 → 软件与插件」点「一键部署全部」（Blender 还需在偏好设置里启用插件），在真实 AE / C4D / Blender 中实测 RC35 的三端插件改动：
   - AE 面板：保存与输出页无顶部空白预留区、底部多行统一反馈区；未保存新工程首次保存成功后底部清晰显示「【已保存工程 · 版本】…」且心跳 / 配置刷新不丢失；切换项目根目录后心跳与动作前自动刷新，已打开旧根工程重映射到新根，保存工程 / 渲染队列 / 备注写入新根；新根无匹配保留原行为。
   - C4D 与 Blender：配置签名变化自动 / 动作前刷新；切根后旧根已保存工程 / 未保存新工程按 目录名 → projectId → P 编号 重映射到新根（保存 / 渲染输出 / 备注写新根）；配置刷新保留未保存备注 / 星标 / 树备注编辑；手动切换项目后刷新保留手动所选项目。
   - 并在桌面端与插件之间改备注或标记，确认自动同步且不会互相覆盖。把结果（成功或具体现象）反馈给负责人。
4. **仍待主人决定 / 未做（RC36 之后）**：
   - 是否把 RC36（短分支 `Arnoldkevin/rc36-feedback`，`24834f5`）合并进 `main`；是否把 `3.0.0-rc.36` 定为正式版 `3.0.0`，等真机验收通过后由主人决定；
   - RC36 已知残余：已登记监听的工程目录被移走导致主进程移除 watcher 后、若监听列表 key 不变，目录恢复后需切换选中项才重新登记（在此之前该工程外部备注 / 台账写入不会自动发现）；若干 nit（`watchNotesProjects` 同步异常误标 synced、外部刷新路径仅小写未归一化分隔符、渲染层保留测试注入钩子）；
   - 示例项目 / 自建工程更新被删的根治方案（A 持久化示例目录 + 自动恢复 / 迁移、B、C 尚未定），当前主人用工作目录规避，勿点「加载示例项目」；
   - 零侵入登记与默认行为驱动待做；
   - 悬浮球两处 P3 遗留（`screenshots/quicknote-regression/` 其余 26 张旧截图仍显示旧「星」球；移除首字后少量死代码 `main.js` `firstChar`、`quicknote.css` `--qn-fs-char`）；
   - 台账后续阶段（2B）；
   - 已知残余：AE `_rootRemapActive` 同一会话重映射后不复位（外部工程同名巧合时偏宽）、C4D 极窄 TOCTOU 窗口 / 树备注 pending 刷新清未保存备注等（详见 RC35 小节）。
5. **并行开发（黑匣子 `spec-journal`，另一个聊天，主人 2026-12-18 说明）**：「项目自动变更记录（黑匣子）」由另一个聊天长期独立开发（当前做了第一层文件级自动流水账，独立工作区 `spec-journal` / 分支 `Arnoldkevin/spec-journal`，基于 `68444cd`）。该功能可能不好用、开发周期很长，也可能重构，**可能很长一段时间不会合并**；当前暂停中，等主人明确要求再合并，不要因为某一层做完就催着重基、合并或联合回归。届时注意它与 `main` 都会改 `app/main.js`、`app/renderer/app.js`（还涉及 `preload.js`、`index.html`、`styles.css`），再处理冲突、重基和联合回归。
6. **并行开发（`quicknote-ball`，Item 16，2026-12-19 记录）**：`Arnoldkevin/quicknote-ball` 曾是独立开发分支（未合并 `main`、未发布）；2026-12-20 已合并进 `feat/tray-quickopen`（合并提交 `2f01d5b`），并随 RC33 测试版发布、随 RC35 进入 `main`（合并提交 `5064796`）。
7. **跨电脑进度同步**：采用本文件 + GitHub 作为正式同步方式；两台电脑各自在本地开发/审查，不依赖跨电脑 Orca 远程连接（当前远程连接不稳定，经常断开）。
8. **公司电脑开工 checklist**：
   - `git fetch origin` → 读 `AGENTS.md` 与 `main:docs/HANDOFF.md` → `git checkout main && git pull`（或从 `main` 拉短分支）；
   - 确认 `gh` 已登录；Node / Python / Electron 依赖按需 `npm ci`；
   - 测试临时目录放 D 盘；不要把本机用户名路径写进仓库（公开仓库）。
9. **暂缓、未经主人同意不要动的事项**：
   - 另存新版本时的备注迁移、主工程唯一、C4D/Blender 核心部署与状态检测（此前主人选择暂不修）。
10. **主人偏好提醒（手机 / 公司电脑看不到本机 bot 记忆，写在这里）**：中文简洁分条汇报；不擅自合并 / 发版 / 装软件 / 改系统设置；测试版发布走 GitHub Release；真实项目目录与宿主不可擅动；公开仓库不写隐私 / 本机路径。

## 时间检查与同步确认（主人 2026-12-18 确认）

- 每次开工及每完成一个阶段，先查看本机当前时间。
- **默认确认时间点**：
  - 每天（含周六日在家开发时）**17:30 起临近 18:00**：主动向主人确认“要不要现在做同步？”；主人继续做则每隔约 30 分钟或下个阶段再提醒，直到确认或明确不需要同步。
  - **周五 17:30 后 / 准备从公司回家前**：确认一次收工同步，确保家里电脑能接上。
  - **周六日在家**：由家里本地 agent 执行同一规则；**周日 18:00 后**第一次交互时确认一次“周末收工 / 回公司前同步”，**周一早上离家前**或主人说“准备走了 / 换电脑”时再确认一次。周末没有开发则无需同步。
  - **周一早上到公司**：公司 ProjectSpecTool负责人先拉取 `main`、本文件和近期提交，自动接上周末进度（只读，不需确认）；如发现本文件最后更新仍停在公司，会提醒主人家里进度可能没有同步成功。
- **只有主人确认后才执行同步**：
  1. 检查仓库状态；对本次改动跑匹配的真实验证；
  2. 提交并推送当前开发分支到 GitHub；
  3. 更新本文件（日期/时间、所在电脑、分支/提交、做了什么、验证结果、未完成项、下一步），把交接更新提交到 `main` 并推送；
  4. 核对 GitHub 远程状态没有漏推，向主人简短汇报同步了哪个提交、下一步、是否可换电脑。
- 同步**不会**自动把未完成代码合并进 `main`，也不会自动发版、安装软件或改系统设置；这些仍需主人单独同意。
- 普通本地 agent 只在活跃开发回合/阶段中查看时间，不能在无对话时主动弹提醒；需要到点主动提醒时，需在打开着 Orca 的电脑上配定时任务或本地项目 bot（可选）。

## 两台电脑接续规则

1. **开工前**：从 GitHub `main` 拉取最新代码和本文件并阅读；确认当前要做什么、上次验证到哪、有没有未完成项。
2. **开发时**：在当前所在电脑本地开工作区 / worktree 开发和验证，不远程连另一台电脑跑日常开发；只改当前任务相关文件。
3. **同一时间只在一处开发 / 发版同一分支**；需要换电脑时，先收尾再走。
4. **收工或换电脑前**：
   - 提交并推送代码分支到 GitHub，并把本文件的更新提交到 `main` 后推送（只推分支不算完成交接）；
   - 更新本文件：日期、所在电脑、分支/提交、做了什么、验证结果、未完成项、下一步建议；
   - 如有跨电脑群聊，在群里发一段摘要通知（本文件仍是最终依据）。
5. **回到另一台电脑 / 公司负责人同步**：先拉取并读本文件，直接接着做；公司 ProjectSpecTool负责人每次上线、开工或主人询问进度时，先拉取 `main` 的 `docs/HANDOFF.md` 和最近提交，把家里的进度同步进待办，再回答或安排下一步。

## 变更记录

| 日期 | 电脑 | 版本/提交 | 摘要 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-21 | 公司电脑 | 更新源上线（无代码提交） | 主人选 C 方案：阿里云 ECS（域名 `www.notionreminder.fun`）新增国内静态更新源 `https://www.notionreminder.fun/projectspectool-updates/`（`/var/www/projectspectool-updates/` + nginx location，复用现有 HTTPS 证书；原配置已备份），上传 RC36 三件套（latest.yml / exe / blockmap）；公司电脑公钥加入服务器 root `authorized_keys`（原文件已备份），公司电脑现可直接 ssh/rsync 上传；GitHub Release 保留作备份；`app/updater.js` 尚未切源（下一步 RC37） | 家里 Mac worker（Home-Mac，dispatch ctx_1c0cb3ce1813）执行并校验：公网 latest.yml 含 3.0.0-rc.36、exe HEAD 200 / 84,641,717、Range 206、blockmap 200 / 88,952、整文件 sha256 与预期一致、http 301→https、现有站点未受影响；公司电脑实测 ssh 登录成功、latest.yml 一致、exe HEAD 200 84,641,717 + Accept-Ranges + Range 206、blockmap HEAD 200 88,952；整包下载约 430 KB/s（150 秒下到 62.4 MB 超时中止，非文件错误） |
| 2026-12-21 | 公司电脑 | `v3.0.0-rc.36` / `24834f5` | 发布 RC36 测试版（短分支 `Arnoldkevin/rc36-feedback`，**未合并 `main`**）：修复主人 RC35 实测五项反馈——白底悬浮球 / 面板阴影切割线（窗口留边与并集尺寸、`overflow: visible`）、速记窗口 `type: 'toolbar'` 不进任务栏 + 关闭拦截收起不销毁 + 外观「显示悬浮球」开关、工程检查器「所属项目」改客户色几何标识、工程检查器新增「相关产出」反向关联区块（点击跳转 / 空态 / 失败重试 / 过期提示 / 同批失效与草稿保留）、速记页签顶部「打开主页面」按钮；含三轮独立只读复核修复（`508c60e`/`1c64a7e`/`08a3324`/`075be64`/`583de4b`/`3074a20`/`679bcfe`/`24834f5`） | 独立只读复核 3 轮 PASS → FAIL（2 P2 + 5 P3）→ PASS（余 1 P3 残留 + nit）；quicknote 512/512、rc23 806/806（ledger 175/175）、tray 单元 131/131、tray Electron 229/229；版本号更新后复跑 rc23 806/806（版本断言 3.0.0-rc.36）、quicknote 512/512、tray 单元 131/131；打包 `app.asar` 3.0.0-rc.36 / 464 条目、`plugin-src` 7 文件哈希一致、无 `__pycache__`；远端资产 digest / `latest.yml` / Latest / tag / 分支 SHA 校验一致 |
| 2026-12-20 | 家里电脑 | `v3.0.0-rc.35` / `ce94bdd` | 发布 RC35 测试版并合并进 `main`（合并提交 `5064796`，tag 指向 `ce94bdd`）：AE 插件三项修复（保存与输出页去 56px 空白预留区、底部多行统一反馈区；首次保存成功清晰反馈；根目录切换自动刷新与重映射）与复核修复（`374f3a3`/`8c6102d`/`61a4e04`）；C4D 与 Blender 插件根目录切换自动刷新与重映射（`cf758e1`/`73b4094`）与复核修复（`59a3c54`/`f914bba`/`ec23ff2`）；含 RC28~RC34 功能 | 独立只读复核：AE stub 20/20、AE quicknote stub 31/31、Python stub 22/22、quicknote fake 56/56、plugin E2E 48/48、tray-unit 131/131；AE / C4D / Blender 两轮独立复核 PASS；打包 `plugin-src` 7 文件与仓库源码哈希一致、无 `__pycache__`；`app.asar` 版本 `3.0.0-rc.35`；远端资产 digest / `latest.yml` / Latest / 分支 SHA 校验一致；`main` 合并后与 RC35 代码树一致（仅 HANDOFF 不同） |
| 2026-12-20 | 家里电脑 | `v3.0.0-rc.34` / `df6caac` | 发布 RC34 测试版（`feat/tray-quickopen`，**未合并 `main`**）：命名双模式（工程 / 产出独立开关，默认简洁，`082fe65`/`a633f40`）；输出关联与项目台账 2A（`.project_ledger.ndjson` 追加台账、三端插件 save / output pending、桌面来源显示 / 手动关联 / 状态 / 备注双写，`b90f5ff`/`633b29d`/`6a4fb54`/`0c75539`，复核修复 `81beab2`/`b35148d`）；悬浮球六种样式（默认 H 小助手 + 设置 → 外观切换与预览，`72875cf`/`c620888`）；含 RC28~RC33 功能 | 独立只读复核：命名双模式 12 套 1850/1850、rc23 731/731（ledger 118/118）、ledger-unit 19/19、naming-unit 12/12、quicklocate 214/214、cards-group 128/128、tray-unit 131/131、tray Electron 229/229、plugin-ae-stub 13/13、plugin-python-stub 15/15、plugin-e2e 48/48、AE quicknote stub 31/31、quicknote fake 56/56；quicknote 456/457（唯一失败为真实 AE 插件心跳写 `%APPDATA%` 状态文件触发「真实 appdata 未变化」环境守卫，`config.json` 哈希未变，非代码缺陷）；无 P0–P2；打包 `plugin-src` 7 文件无 `__pycache__`；远端资产 digest / `latest.yml` / Latest / 分支 SHA 校验一致 |
| 2026-12-20 | 家里电脑 | `v3.0.0-rc.33` / `8a8ae57` | 发布 RC33 测试版（`feat/tray-quickopen`，**未合并 `main`**）：悬浮球面板 v3 并入开发主线（合并 `quicknote-ball` 分支 `d57d787`，合并 `2f01d5b`：速记 / 快捷打开双页签、简化工程名 / 修改时间 / 软件与标记图标、快捷打开筛选排序计数、面板内工程详情与备注合一、三端插件上报当前打开工程并对齐 `noteUpdatedAt`）；修复 rc23 回归退出阶段软件图标并发扫描导致的 `0xC0000005`（`a299b0e`）；含 RC28~RC32 功能 | 主线与悬浮球两套回归全部通过、退出码 0：quicklocate 214/214、cards-group 128/128、rc23 564/564（独立复核连续 5 次）、tray-unit 131/131、tray Electron 229/229、插件 E2E 48/48、AE stub 5/5、Python stub 8/8；quicknote 389/389、AE quicknote stub 31/31、quicknote fake Python 56/56；打包 `plugin-src` 7 文件无 `__pycache__`；远端资产 digest / `latest.yml` / Latest / 分支 SHA 校验一致 |
| 2026-12-19 | 家里电脑 | `v3.0.0-rc.32` / `32c9d11` | 发布 RC32 测试版（`feat/tray-quickopen`，**未合并 `main`**）：三端插件保存闭环修复（手填名称保留、弹窗采用、持久状态反馈、60 秒防重、防双击、当前工程提示）与独立验证 P2/P3 修复（控件加高、文本状态前缀、Blender 名称回写与防重、decodeURI 封装、打包排除 `__pycache__`）；筛选栏布局调整；今天/昨天显示具体修改时间；含 RC28~RC31 功能 | 整合回归 tray-unit 121/121、tray Electron 226/226、quicklocate 214/214、cards-group 128/128、rc23 564/564、AE stub 5/5、Python stub 8/8、插件 E2E 48/48；打包 `plugin-src` 7 文件无 `__pycache__`；远端资产 digest / `latest.yml` / Latest / 分支 SHA 校验一致 |
| 2026-12-19 | 家里电脑 | `v3.0.0-rc.31` / `7322310` | 发布 RC31 测试版（`feat/tray-quickopen`，**未合并 `main`**）：全部项目激活项目「墨玉反相」正式实现并修复深色石墨激活卡角标对比度（P3）；点击项目不再误设当前激活、改为显式「设为当前项目」；快速打开全局快捷键自定义与损坏配置回退提示；含 RC28~RC30 功能 | quicklocate 205/205；托盘单元 121/121；托盘 Electron 226/226；卡片分组 124/124；RC23 560/560（版本断言 3.0.0-rc.31）；远端资产 digest / latest.yml / Latest / 分支 SHA 校验一致 |
| 2026-12-19 | 家里电脑 | `v3.0.0-rc.30` / `5d0e30c` | 发布 RC30 测试版（`feat/tray-quickopen`，**未合并 `main`**）：最近改动 / 项目详情按工程标记筛选；全部项目激活项目列表 / 卡片强调；筛选辅助控件与空态焦点恢复；含 RC28 托盘与 RC29 卡片分组；主人决策先发 Release 测试、等确认后再合并 | quicklocate 147/147；RC23 560/560；卡片分组 124/124；托盘 135/135；独立复核两轮；安装包 asar 版本 / 文件哈希一致，远端资产与 `latest.yml` 校验一致 |
| 2026-12-18 | 家里电脑 | `v3.0.0-rc.29` / `47c6eb9` | 发布 RC29 测试版（`feat/tray-quickopen`，**未合并 `main`**）：全部项目卡片模式按时间分组并支持折叠调整；含 RC28 托盘驻留与快速打开；修复打包缺 `regression-all-cards-group.js` | 卡片分组回归 124/124；RC23 回归 560/560；更新 E2E 58/58；托盘单元 77/77；e2e:tray 122/134、打包版冒烟 30/33（失败均为本机已运行 RC28 占用快捷键）；未实测真实按键/自动更新重启 |
| 2026-12-18 | 家里电脑 | `feat/tray-quickopen` / `5f7d5de` | 修复全部项目卡片模式分组调整失效：卡片按时间分组显示 + 可折叠组头 + 组内自适应卡片网格，切分组即时重排并持久化 | 卡片分组回归 124/124；RC23 回归 560/560 |
| 2026-12-18 | 家里电脑 | `v3.0.0-rc.28` / `68444cd` | 发布 RC28 测试版（`feat/tray-quickopen` 分支，**未合并 `main`**）：关闭驻留系统托盘与快速打开；tag 指向分支提交 | 托盘单元 77/77；Electron 冒烟 135/135；打包版冒烟 34/34；RC23 回归 560/560；更新 E2E 58/58；未实测打包后托盘视觉、真实快捷键按键与自动更新重启 |
| 2026-12-18 | 家里电脑 | `feat/tray-quickopen` / `a05529d` | 新增桌面端关闭驻留系统托盘 + 快速打开（托盘图标/菜单、全局快捷键默认 Ctrl+Alt+P 并可回退、单实例唤回、首次气泡提示、设置→关于页开关与持久化）；推送开发分支并更新交接（未合并 `main`、未发版） | 单元 77/77；Electron 冒烟 135/135；RC23 回归 560/560；更新 E2E 58/58；未做打包后实测 |
| 2026-12-18 | 公司电脑 | `3.0.0-rc.27` / `d6a693a` | 发布 RC27（备注自动同步与防覆盖、插件动作前轻量重读、v2.2 插件稳定底）；合并 `feat/v3.0-app` 到 `main` 并推送 | 桌面端回归 560/560；插件 E2E 48/48；打包冒烟通过；未做真实宿主点击 |
| 2026-12-18 | 公司电脑 | 文档约定 | 写入工作日/周末时间确认与同步规则（17:30 起确认；周五回家前、周日 18:00 后、周一离家前再确认；确认后同步范围与边界） | 文档校验 |
| 2026-12-18 | 公司电脑 | 文档约定 | 新增 `docs/HANDOFF.md`、`AGENTS.md`、`CLAUDE.md`，建立两台电脑共享交接规则 | 文档校验，仓库无代码改动 |
