'use strict';

/* update-e2e.js — 自动更新三态验收（在真实 Electron 应用内运行）
 *
 * 由 main.js 的 runCapture 在 PST_UPDATE_E2E 模式下调用。
 * 三种模式均通过本地 generic 更新源真实走 electron-updater 的检查流程：
 *   unreachable — 更新源端口不可达，验证静默失败、不弹窗、界面不崩溃
 *   uptodate    — latest.yml 版本与当前版本一致，验证「已是最新版本」
 *   available   — latest.yml 版本为 nextVersion（由 PST_UPDATE_NEXT_VERSION 传入），验证版本号与「下载并安装」入口
 *
 * 不执行真实下载/安装（需要联网访问 GitHub 且会拉起 NSIS 安装器），
 * 该步骤在报告中明确标注为未自动化。
 */

const fs = require('fs');
const path = require('path');

const NEXT_VERSION = String(process.env.PST_UPDATE_NEXT_VERSION || '').trim();

function snapshotDir(root) {
  const out = { dir: root, exists: false, count: 0, maxMtimeMs: 0 };
  if (!root || !fs.existsSync(root)) return out;
  out.exists = true;
  (function walk(dir, depth) {
    if (depth > 8) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(full, depth + 1); continue; }
      if (!ent.isFile()) continue;
      try {
        const st = fs.statSync(full);
        out.count++;
        if (st.mtimeMs > out.maxMtimeMs) out.maxMtimeMs = st.mtimeMs;
      } catch (e) {}
    }
  })(root, 0);
  return out;
}

function sameSnapshot(a, b) {
  return a.exists === b.exists && a.count === b.count && a.maxMtimeMs === b.maxMtimeMs;
}

async function runUpdateScenarios(ctx) {
  const win = ctx.win;
  const dir = ctx.dir;
  const updater = ctx.updater;
  const mode = String(process.env.PST_UPDATE_E2E || '');
  const expectedVersion = String(process.env.PST_UPDATE_EXPECT_CURRENT || '3.0.0-rc.17');

  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[update-e2e] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => {
    await sleep(260);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const js = (code) => win.webContents.executeJavaScript(code);
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 12000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(120);
    }
    return false;
  };
  const click = (sel) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const textOf = (sel) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?e.textContent:"";})()');
  const updateState = () => js('window.__pst && window.__pst.updateState ? window.__pst.updateState() : null');

  const root = process.env.PST_E2E_ROOT;
  const cfgFile = process.env.PST_USER_DATA ? path.join(process.env.PST_USER_DATA, 'config.json') : '';
  const beforeRoot = snapshotDir(root);
  const beforeCfg = cfgFile && fs.existsSync(cfgFile) ? fs.readFileSync(cfgFile) : null;

  try {
    const loaded = await waitJs('!!window.__pst && window.__pst.hasState()', 15000);
    check(loaded, '应用启动并加载主界面');
    const current = await js('window.__pst.stateVersion()');
    check(current === expectedVersion, '当前版本号为 ' + expectedVersion, current);

    // 启动静默检查：不点任何按钮，等待状态出现
    const startupDone = await waitJs(
      '(function(){var u=window.__pst.updateState&&window.__pst.updateState();return !!u && !!u.lastCheckedAt && u.status!=="checking" && u.status!=="idle";})()',
      40000
    );
    const afterStartup = await updateState();
    check(startupDone, '启动后已自动静默检查更新（无需用户点击）', JSON.stringify(afterStartup));
    check(!!afterStartup && !!afterStartup.lastCheckedLabel, '记录最近检查时间', afterStartup && afterStartup.lastCheckedLabel);

    // 静默失败不能弹错误 toast
    const toastText = await textOf('.toast');
    check(!/检查更新失败|更新源|更新失败/.test(toastText), '启动静默检查不弹错误提示', toastText);

    // 打开 设置 → 关于
    await js('window.__pst.apply({ page: "settings", settingsSection: "about" })');
    const aboutShown = await waitJs('!!document.querySelector(\'[data-set-panel="about"]\')', 8000);
    check(aboutShown, '设置 → 关于页可打开');
    const aboutText = await textOf('[data-set-panel="about"]');
    check(aboutText.indexOf('v' + current) >= 0, '关于页显示当前版本号', current);
    const checkedText = await textOf('[data-update-checked]');
    check(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})|(\d{4}-\d{2}-\d{2})|(\d{2}-\d{2} \d{2}:\d{2})|(刚刚|分钟前|小时前|今天|昨天|天前)/.test(checkedText), '关于页显示最近检查时间（跟随相对/绝对设置）', checkedText);
    check(await js('!!document.querySelector(\'[data-act="check-update"]\')'), '关于页提供「检查更新」按钮');
    check(await js('!!document.querySelector(\'[data-update-feed]\')'), '关于页显示更新源');

    if (mode === 'unreachable') {
      const u = await updateState();
      check(u && u.status === 'error', '更新源不可达时状态为检查失败', u && u.status);
      check(u && /无法连接|更新源|失败/.test(u.error || ''), '不可达错误信息可读', u && u.error);
      check(aboutText.indexOf('检查更新失败') >= 0, '关于页展示检查失败状态');
      const r = await js('window.__pst.checkUpdate()');
      check(r && r.ok && r.state && r.state.status === 'error', '手动检查不可达源返回失败而不崩溃', r && r.state && r.state.status);
      const buttonUsable = await js('(function(){var b=document.querySelector(\'[data-act="check-update"]\');return !!b && !b.disabled;})()');
      check(buttonUsable, '失败后仍可再次点击检查更新');
      check(await js('!!document.querySelector("#settings-shell")'), '检查失败后界面保持可用');
      await shot('update-unreachable-about.png');
    } else if (mode === 'uptodate') {
      let u = await updateState();
      check(u && u.status === 'up-to-date', '版本一致时状态为已是最新', u && u.status);
      check(u && u.latestVersion === current, '最新版本号等于当前版本号', u && u.latestVersion);
      check(aboutText.indexOf('已是最新版本') >= 0, '关于页显示「已是最新版本」');
      // 通过界面按钮再检查一次
      const clicked = await click('[data-act="check-update"]');
      const redone = await waitJs('(function(){var u=window.__pst.updateState();return !!u && u.status==="up-to-date";})()', 20000);
      u = await updateState();
      check(clicked && redone, '点击「检查更新」后仍然是最新版本', u && u.status);
      check(!!(u && u.lastCheckedLabel), '手动检查会刷新最近检查时间', u && u.lastCheckedLabel);
      await shot('update-uptodate-about.png');
    } else if (mode === 'available') {
      let u = await updateState();
      check(u && u.status === 'available', '发现新版本时状态为 available', u && u.status);
      check(u && u.latestVersion === NEXT_VERSION, '识别到新版本号 ' + NEXT_VERSION, u && u.latestVersion);
      check(aboutText.indexOf(NEXT_VERSION) >= 0, '关于页显示新版本号');
      check(await js('!!document.querySelector(\'[data-act="download-update"]\')'), '关于页提供「下载并安装」按钮');
      const badge = await js('(function(){var b=document.getElementById("tb-update");return b&&!b.hidden?b.textContent:"";})()');
      check(/新版本/.test(badge) && badge.indexOf(NEXT_VERSION) >= 0, '顶部提示发现新版本', badge);
      // 通过界面按钮再检查一次
      await click('[data-act="check-update"]');
      const redone = await waitJs('(function(){var u=window.__pst.updateState();return !!u && u.status==="available";})()', 20000);
      u = await updateState();
      check(redone && u && u.latestVersion === NEXT_VERSION, '手动检查仍能发现同一新版本', u && u.latestVersion);
      check(await js('typeof window.api.downloadUpdate === "function"'), '「下载并安装」IPC 已接通（真实下载/安装在自动化中未执行）');
      await shot('update-available-about.png');
      await js('window.__pst.apply({ page: "recent" })');
      await sleep(300);
      const badgeOnMain = await js('(function(){var b=document.getElementById("tb-update");return b&&!b.hidden?b.textContent:"";})()');
      check(/新版本/.test(badgeOnMain), '主界面顶部同样显示新版本提示', badgeOnMain);
    } else {
      check(false, '未知的 PST_UPDATE_E2E 模式', mode);
    }

    // 更新检查不能写项目目录，也不能改用户配置
    const afterRoot = snapshotDir(root);
    check(sameSnapshot(beforeRoot, afterRoot), '检查更新未写入项目根目录', beforeRoot.count + ' -> ' + afterRoot.count + ' 个文件');
    const afterCfg = cfgFile && fs.existsSync(cfgFile) ? fs.readFileSync(cfgFile) : null;
    check(!!beforeCfg && !!afterCfg && beforeCfg.equals(afterCfg), '检查更新未修改 userData 中的 config.json');
    const finalState = updater.getState();
    check(finalState.currentVersion === expectedVersion, '主进程更新状态与当前版本一致', finalState.currentVersion);
  } catch (e) {
    check(false, '自动更新 E2E 执行异常', e && e.message || e);
  }

  const failed = checks.filter((c) => !c.pass);
  console.log('[update-e2e] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, 'e2e-update-report.json'), JSON.stringify({
      pass: failed.length === 0,
      mode,
      checks,
      notAutomated: '真实下载与安装需要访问 GitHub Releases 并拉起 NSIS 安装器，本 E2E 只验证检查/提示/入口，不执行下载与安装。',
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
}

module.exports = { runUpdateScenarios };
