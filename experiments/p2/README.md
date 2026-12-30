# 第二阶段实验脚本

只用于真机验证，不进入安装包。结论见 `docs/refactor/P2_REPORT.md`。

`<work>` 必须是仓库外的临时目录。只操作自己启动的 AE 进程。

1. 启动只读探测：`powershell -File ae-probe.ps1 -Out <work>\probe.jsonl`（创建 `<work>\probe.jsonl.stop` 停止）。
2. 启动 AE 并记下进程号。
3. `node t21-titles.js <AfterFX.exe> <work> <work>\probe.jsonl <pid>`：标题识别主流程。
4. `node t21-extra.js <AfterFX.exe> <work> <work>\probe.jsonl <pid> [UNC 目录]`：省略阈值、超长文件名、UNC、多开。UNC 目录需指向 `<work>\t21x`。
5. `node t22-bridge.js <AfterFX.exe> <work>`：HTTP 与文件信箱对比，客户端在 `bridge-client.jsx`。
6. `node t23-launch.js <AfterFX.exe> <work> <pid> [方法,...]`：后台启动对比，结束时关闭 AE。`file-execute` 和 `cmd-start` 会卡住 AE，默认不跑。
7. `node t24-scan.js <work> [50x200 200x200]`：生成模拟项目库并测量扫描耗时。生成的 `<work>\scan200x200\root` 可供 T3.3 验收复用。

结果写在 `<work>` 下的 `t21.json`、`t21x.json`、`t22.json`、`t23.json`、`t24.json`。
