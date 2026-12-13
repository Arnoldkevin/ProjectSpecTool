'use strict';

/* plugin-e2e.js — 内置插件部署 E2E。
 *
 * 仅在同时设置以下环境变量时启用：
 *   PST_PLUGIN_E2E=1
 *   PST_PLUGIN_TARGET_OVERRIDE=<临时目录>
 *
 * prepareFixture() 在窗口创建前构造假的 AE / C4D / Blender 安装树；
 * runPluginScenarios() 驱动真实渲染进程点击设置页按钮，覆盖：
 *   全新安装、旧版更新、已是最新、目标被占用、UAC 取消（打桩）、
 *   SHA-256 校验、越界路径拒绝。
 *
 * 整个过程只写 PST_PLUGIN_TARGET_OVERRIDE 指定的临时树。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const AE_FILE = '项目规范助手.jsx';
const C4D_FILE = 'ProjectSpecHelper.pyp';
const BL_FILE = 'project_spec_helper.py';

function overrideRoot() {
  const raw = String(process.env.PST_PLUGIN_TARGET_OVERRIDE || '').trim();
  return raw ? path.resolve(raw) : '';
}

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function touch(file) {
  mkdirp(path.dirname(file));
  if (!fs.existsSync(file)) fs.writeFileSync(file, '');
}

function write(file, text) {
  mkdirp(path.dirname(file));
  fs.writeFileSync(file, text, 'utf8');
}

function sha256File(file) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch (e) { return null; }
}

function isInside(parent, child) {
  if (!parent || !child) return false;
  const p = path.resolve(parent).replace(/[\\/]+$/, '').toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.startsWith(p + path.sep) || c.startsWith(p + '/');
}

function fixturePaths(override) {
  const aeBase = path.join(override, 'ae');
  const c4dBase = path.join(override, 'c4d', 'maxon-appdata');
  const blBase = path.join(override, 'blender', 'appdata');
  return {
    ae2025Dir: path.join(aeBase, 'Adobe After Effects 2025'),
    ae2026Dir: path.join(aeBase, 'Adobe After Effects 2026'),
    ae2025Target: path.join(aeBase, 'Adobe After Effects 2025', 'Support Files', 'Scripts', 'ScriptUI Panels', AE_FILE),
    ae2026Target: path.join(aeBase, 'Adobe After Effects 2026', 'Support Files', 'Scripts', 'ScriptUI Panels', AE_FILE),
    c4dBase,
    c4d2025Target: path.join(c4dBase, 'Maxon Cinema 4D 2025_0A1B2C3D', 'plugins', 'ProjectSpecHelper', C4D_FILE),
    c4d2026Target: path.join(c4dBase, 'Maxon Cinema 4D 2026_11223344', 'plugins', 'ProjectSpecHelper', C4D_FILE),
    bl42Target: path.join(blBase, '4.2', 'scripts', 'addons', BL_FILE),
    bl45Target: path.join(blBase, '4.5', 'scripts', 'addons', BL_FILE)
  };
}

function makeInstallTree(dir) {
  touch(path.join(dir, 'Support Files', 'AfterFX.exe'));
  mkdirp(path.join(dir, 'Support Files', 'Scripts'));
}

/* 在窗口创建之前调用：构造假的安装目录树。 */
function prepareFixture(overrideDir) {
  const override = overrideDir ? path.resolve(String(overrideDir)) : overrideRoot();
  if (!override) return { ok: false, error: 'PST_PLUGIN_TARGET_OVERRIDE 未设置' };
  const f = fixturePaths(override);
  mkdirp(override);

  // AE 2025：全新（无插件目标）
  makeInstallTree(f.ae2025Dir);
  // AE 2026：旧版
  makeInstallTree(f.ae2026Dir);
  write(f.ae2026Target, '// OLD AE PLUGIN build 1\n// fixture: outdated\n');

  // C4D 2025：已是最新（内容与源文件一致）
  const state = require('./plugin-deploy').getPluginState(true);
  const src = {};
  for (const g of state.groups) src[g.app] = g.source.path;
  if (src.C4D && fs.existsSync(src.C4D)) {
    write(f.c4d2025Target, fs.readFileSync(src.C4D));
    // 同时放一个安装目录副本，但同版本会被 AppData 覆盖，不参与部署
    touch(path.join(override, 'c4d', 'program-files', 'Maxon Cinema 4D 2025', 'Cinema 4D.exe'));
  }
  // C4D 2026：旧版
  write(f.c4d2026Target, '# OLD C4D PLUGIN build 1\n# fixture: outdated\n');

  // Blender 4.2：全新；4.5：已是最新
  mkdirp(path.join(override, 'blender', 'appdata', '4.2', 'scripts', 'addons'));
  if (src.Blender && fs.existsSync(src.Blender)) {
    write(f.bl45Target, fs.readFileSync(src.Blender));
  } else {
    write(f.bl45Target, '# source missing\n');
  }

  // 截图专用：再补 3 个旧版 C4D（R 系列），覆盖 5 个版本的徽标展示。
  // 只在 PST_PLUGIN_E2E_C4D_EXTRA=1 时生效，常规回归仍保持 2 个 C4D 目标。
  if (process.env.PST_PLUGIN_E2E_C4D_EXTRA === '1') {
    const extras = [
      ['Maxon Cinema 4D R23_AA11BB22', 'missing'],
      ['Maxon Cinema 4D R25_CC33DD44', 'outdated'],
      ['Maxon Cinema 4D R26_EE55FF66', 'current']
    ];
    for (const [name, kind] of extras) {
      const dir = path.join(f.c4dBase, name, 'plugins', 'ProjectSpecHelper');
      const file = path.join(dir, C4D_FILE);
      if (kind === 'current' && src.C4D && fs.existsSync(src.C4D)) write(file, fs.readFileSync(src.C4D));
      else if (kind === 'outdated') write(file, '# OLD C4D PLUGIN build 1\n# fixture: extra\n');
      else mkdirp(dir);
    }
  }

  return { ok: true, override, paths: f };
}

async function runPluginScenarios({ win, dir, pluginDeploy }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[plugin-e2e] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const shot = async name => {
    await sleep(280);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const js = code => win.webContents.executeJavaScript(code);
  const scrollTo = async sel => {
    try {
      await js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(e)e.scrollIntoView({block:"start"});return !!e;})()');
      await sleep(160);
    } catch (e) {}
  };
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 10000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(120);
    }
    return false;
  };

  const override = overrideRoot();
  let locker = null;

  try {
    if (!override) throw new Error('PST_PLUGIN_TARGET_OVERRIDE 未设置，拒绝运行插件部署 E2E');
    const f = fixturePaths(override);
    const state0 = pluginDeploy.getPluginState(true);
    const srcPaths = {};
    for (const g of state0.groups) srcPaths[g.app] = g.source.path;

    check(state0.overrideEnabled && path.resolve(state0.override).toLowerCase() === override.toLowerCase(),
      '部署目标已重定向到临时目录', state0.override);
    check(state0.groups.every(g => g.source.exists), '插件源文件齐全',
      state0.groups.map(g => g.app + '=' + (g.source.exists ? 'ok' : 'missing')).join(' '));

    const groupOf = app => state0.groups.find(g => g.app === app);
    check(groupOf('AE').targets.length === 2, '检测到 2 个 AE 安装', groupOf('AE').targets.length);
    check(groupOf('C4D').targets.length === 2, '检测到 2 个 C4D 安装', groupOf('C4D').targets.length);
    check(groupOf('Blender').targets.length === 2, '检测到 2 个 Blender 安装', groupOf('Blender').targets.length);

    const statusOf = (app, re) => {
      const t = groupOf(app).targets.find(x => re.test(x.name));
      return t ? t.status : 'not-found';
    };
    check(statusOf('AE', /2025/) === 'missing', 'AE 2025 初始状态：未安装', statusOf('AE', /2025/));
    check(statusOf('AE', /2026/) === 'outdated', 'AE 2026 初始状态：已安装旧版', statusOf('AE', /2026/));
    check(statusOf('C4D', /2025/) === 'current', 'C4D 2025 初始状态：已是最新', statusOf('C4D', /2025/));
    check(statusOf('C4D', /2026/) === 'outdated', 'C4D 2026 初始状态：已安装旧版', statusOf('C4D', /2026/));
    check(statusOf('Blender', /4\.2/) === 'missing', 'Blender 4.2 初始状态：未安装', statusOf('Blender', /4\.2/));
    check(statusOf('Blender', /4\.5/) === 'current', 'Blender 4.5 初始状态：已是最新', statusOf('Blender', /4\.5/));
    // 「在文件夹中显示」：未安装目标必须回退到真实存在的目录，避免点击后弹「路径不存在」
    check(state0.groups.every(g => g.targets.every(t => t.status !== 'missing' || (t.openPath && fs.existsSync(t.openPath)))),
      '未安装目标的定位路径回退到已存在目录',
      JSON.stringify(state0.groups.flatMap(g => g.targets.filter(t => t.status === 'missing').map(t => ({ app: t.app, name: t.name, openPath: t.openPath, kind: t.openKind })))));

    // -------- UI 初始状态 --------
    await js('window.__pst.reloadState()');
    await js('window.__pst.apply({ page: "settings", settingsSection: "plugins" })');
    const cardOk = await waitJs('!!document.querySelector("[data-plugin-card]")', 8000);
    check(cardOk, '设置页渲染「软件与插件」卡片');
    const domStatuses = await js('(function(){var o={};document.querySelectorAll("[data-plugin-id]").forEach(function(el){o[el.getAttribute("data-plugin-id")]=el.getAttribute("data-plugin-status");});return o;})()');
    const map0 = await js('window.__pst.pluginMap()');
    check(Object.keys(domStatuses).length === 6, 'UI 列出 6 个插件目标', Object.keys(domStatuses).length);
    check(Object.keys(map0).every(id => domStatuses[id] === map0[id]), 'UI 状态与检测结果一致');
    const btnAll = await js('!!document.querySelector(\'[data-key="deploy-all"]\')');
    check(btnAll, '存在「一键部署全部」按钮');
    await scrollTo('[data-plugin-card]');
    await shot('13-plugin-status.png');
    await scrollTo('.plist .pgroup:last-child');
    await shot('13b-plugin-status-bottom.png');

    // -------- 一键部署全部 --------
    await js('document.querySelector(\'[data-key="deploy-all"]\').click(); true');
    const doneAll = await waitJs('window.__pst.pluginIdle() && !!window.__pst.pluginResults()', 60000);
    check(doneAll, '一键部署全部执行完成');
    const resAll = await js('window.__pst.pluginResults()');
    check(resAll && resAll.ok === true, '一键部署整体成功', resAll && resAll.error);
    const map1 = await js('window.__pst.pluginMap()');
    check(Object.keys(map1).every(id => map1[id] === 'current'), '部署后所有目标均为已是最新',
      JSON.stringify(map1));

    // 文件与哈希
    const aeHash = sha256File(srcPaths.AE);
    const c4dHash = sha256File(srcPaths.C4D);
    const blHash = sha256File(srcPaths.Blender);
    check(sha256File(f.ae2025Target) === aeHash, '全新安装：AE 2025 文件 SHA-256 与源一致');
    check(sha256File(f.c4d2025Target) === c4dHash, '已是最新：C4D 2025 未被改写且哈希一致');
    check(sha256File(f.bl45Target) === blHash, '已是最新：Blender 4.5 未被改写且哈希一致');
    check(sha256File(f.ae2026Target) === aeHash, '旧版更新：AE 2026 更新后哈希一致');
    check(sha256File(f.c4d2026Target) === c4dHash, '旧版更新：C4D 2026 更新后哈希一致');
    check(sha256File(f.bl42Target) === blHash, '全新安装：Blender 4.2 文件哈希一致');

    // 备份
    const backups = p => {
      try { return fs.readdirSync(path.dirname(p)).filter(n => n.startsWith(path.basename(p) + '.bak-')); } catch (e) { return []; }
    };
    const aeBackups = backups(f.ae2026Target);
    const c4dBackups = backups(f.c4d2026Target);
    check(aeBackups.length >= 1, 'AE 覆盖前已备份 .bak-<时间戳>', aeBackups.join(', '));
    check(c4dBackups.length >= 1, 'C4D 覆盖前已备份 .bak-<时间戳>', c4dBackups.join(', '));
    const aeBackupText = aeBackups.length ? fs.readFileSync(path.join(path.dirname(f.ae2026Target), aeBackups[0]), 'utf8') : '';
    check(/OLD AE PLUGIN/.test(aeBackupText), '备份内容为旧版文件');
    check(!backups(f.ae2025Target).length, '全新安装不产生备份');

    const results = (resAll && resAll.results) || [];
    const okResults = results.filter(r => r.status === 'ok');
    const skipResults = results.filter(r => r.status === 'skipped');
    check(okResults.length === 4, '安装/更新 4 个目标', okResults.length);
    check(skipResults.length === 2, '已是最新 2 个目标被跳过', skipResults.length);
    check(okResults.every(r => r.verified === true), '部署结果标记 SHA-256 校验通过');
    const allInside = results.every(r => isInside(override, r.targetFile));
    check(allInside, '所有写入均位于 override 临时树内');
    const marker = resAll && resAll.markerPath;
    check(marker && isInside(override, marker), 'tool_root 标记写入临时树（未污染 LOCALAPPDATA）', marker);
    const domResults = await js('!!document.querySelector("[data-plugin-results]")');
    check(domResults, 'UI 显示每个目标的部署结果');
    await scrollTo('[data-plugin-results]');
    await shot('14-plugin-deployed.png');
    await scrollTo('[data-plugin-card]');
    await shot('14b-plugin-current.png');

    // -------- 目标被占用 --------
    write(f.ae2026Target, '// LOCKED OLD AE content\n');
    pluginDeploy.invalidate();
    await js('window.__pst.refreshPlugins()');
    await js('window.__pst.apply({ page: "settings", settingsSection: "plugins" })');
    const lockedTarget = pluginDeploy.getPluginState(true).groups.find(g => g.app === 'AE')
      .targets.find(t => /2026/.test(t.name));
    const lockReady = path.join(override, '.lock-ready.txt');
    try { fs.unlinkSync(lockReady); } catch (e) {}
    const lockedOldHash = sha256File(f.ae2026Target);
    const psQuote = s => "'" + String(s).replace(/'/g, "''") + "'";
    const lockScript = '$p=' + psQuote(f.ae2026Target) + '; ' +
      '$fs=[System.IO.File]::Open($p,[System.IO.FileMode]::Open,[System.IO.FileAccess]::ReadWrite,[System.IO.FileShare]::None); ' +
      '[System.IO.File]::WriteAllText(' + psQuote(lockReady) + ', "locked"); ' +
      'Start-Sleep -Seconds 30; $fs.Close()';
    locker = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', lockScript], { windowsHide: true });
    let lockHeld = false;
    for (let i = 0; i < 60; i++) {
      if (fs.existsSync(lockReady)) { lockHeld = true; break; }
      await sleep(100);
    }
    check(lockHeld, '已模拟 AE 占用目标文件');
    await js('(function(){var b=document.querySelector(\'[data-deploy-id="' + lockedTarget.id + '"]\');if(b)b.click();return !!b;})()');
    const lockDone = await waitJs('window.__pst.pluginIdle() && !!window.__pst.pluginResults()', 30000);
    const lockRes = await js('window.__pst.pluginResults()');
    check(lockDone, '占用目标的部署请求返回');
    const lockItem = lockRes && lockRes.results && lockRes.results[0];
    check(lockItem && lockItem.status === 'error', '占用目标部署失败', lockItem && lockItem.status);
    check(lockItem && /请先关闭 After Effects/.test(lockItem.message || ''), '占用错误提示「请先关闭 After Effects」', lockItem && lockItem.message);
    await scrollTo('[data-plugin-results]');
    await shot('15-plugin-locked.png');
    if (locker) { try { locker.kill(); } catch (e) {} locker = null; }
    await sleep(700);
    check(sha256File(f.ae2026Target) === lockedOldHash, '占用失败时旧文件未被破坏');
    try { fs.unlinkSync(lockReady); } catch (e) {}

    // -------- UAC 取消（打桩） --------
    write(f.bl42Target, '# UAC CANCELLED OLD BLENDER\n');
    pluginDeploy.invalidate();
    await js('window.__pst.refreshPlugins()');
    await js('window.__pst.apply({ page: "settings", settingsSection: "plugins" })');
    const blTarget = pluginDeploy.getPluginState(true).groups.find(g => g.app === 'Blender')
      .targets.find(t => /4\.2/.test(t.name));
    process.env.PST_PLUGIN_FORCE_ELEVATE = '1';
    process.env.PST_PLUGIN_ELEVATION_STUB = 'cancel';
    const beforeUac = sha256File(f.bl42Target);
    try {
      await js('(function(){var b=document.querySelector(\'[data-deploy-id="' + blTarget.id + '"]\');if(b)b.click();return !!b;})()');
      const uacDone = await waitJs('window.__pst.pluginIdle() && !!window.__pst.pluginResults()', 30000);
      const uacRes = await js('window.__pst.pluginResults()');
      check(uacDone, 'UAC 取消场景返回');
      check(uacRes && uacRes.cancelled === true, 'UAC 取消被明确标记为 cancelled');
      check(uacRes && /已取消/.test(uacRes.error || '') && /未做任何修改/.test(uacRes.error || ''),
        'UAC 取消提示「已取消，未做任何修改」', uacRes && uacRes.error);
      check(sha256File(f.bl42Target) === beforeUac, 'UAC 取消后目标文件未被修改');
      await scrollTo('[data-plugin-results]');
      await shot('16-plugin-uac-cancel.png');
    } finally {
      delete process.env.PST_PLUGIN_FORCE_ELEVATE;
      delete process.env.PST_PLUGIN_ELEVATION_STUB;
    }

    // -------- 路径越界拒绝 --------
    const dotdot = path.join(override, 'evil') + path.sep + '..' + path.sep + '..' + path.sep + 'evil.jsx';
    const dotdotRes = await js('window.api.pluginSelfTest(' + JSON.stringify({
      app: 'AE', targetFile: dotdot, allowedRoots: [path.join(override, 'ae')]
    }) + ')');
    check(dotdotRes && dotdotRes.ok === false && /\.\.|越界/.test(dotdotRes.error || ''),
      '拒绝包含 ".." 的越界路径', dotdotRes && dotdotRes.error);

    const outside = path.join(override, 'outside', 'Support Files', 'Scripts', 'ScriptUI Panels', AE_FILE);
    const outsideRes = await js('window.api.pluginSelfTest(' + JSON.stringify({
      app: 'AE', targetFile: outside, allowedRoots: [path.join(override, 'ae')]
    }) + ')');
    check(outsideRes && outsideRes.ok === false && /不在允许的安装目录内/.test(outsideRes.error || ''),
      '拒绝白名单目录之外的路径', outsideRes && outsideRes.error);

    const inside = path.join(override, 'ae', 'Adobe After Effects 2025', 'Support Files', 'Scripts', 'ScriptUI Panels', AE_FILE);
    const insideRes = await js('window.api.pluginSelfTest(' + JSON.stringify({
      app: 'AE', targetFile: inside, allowedRoots: [path.join(override, 'ae')]
    }) + ')');
    check(insideRes && insideRes.ok === true, '允许白名单目录内的合法路径', insideRes && insideRes.error);

    const badId = await js('window.api.deployPlugins({ ids: ["../../etc"] })');
    check(badId && badId.ok === false && /未找到部署目标/.test(badId.error || ''),
      '未知/伪造目标 id 被拒绝', badId && badId.error);
  } catch (e) {
    check(false, '插件部署 E2E 执行异常', e && e.message || e);
  } finally {
    if (locker) { try { locker.kill(); } catch (e) {} }
    delete process.env.PST_PLUGIN_FORCE_ELEVATE;
    delete process.env.PST_PLUGIN_ELEVATION_STUB;
  }

  const failed = checks.filter(c => !c.pass);
  console.log('[plugin-e2e] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, 'e2e-plugin-report.json'), JSON.stringify({
      pass: failed.length === 0,
      override,
      checks,
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
}

module.exports = { prepareFixture, runPluginScenarios, fixturePaths };
