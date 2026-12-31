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
/* RC39 P3-8：崩溃遗留临时文件按 mtime 过期清理（>10 分钟），夹具需把 mtime 拨旧 */
function ageFile(file, minutes) {
  const t = new Date(Date.now() - (minutes || 15) * 60 * 1000);
  fs.utimesSync(file, t, t);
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
  // AE 2026：旧版（同时放本软件旧备份 / 遗留临时文件 / 同目录第三方插件，验证清理只清本软件旧备份）
  makeInstallTree(f.ae2026Dir);
  write(f.ae2026Target, '// OLD AE PLUGIN build 1\n// fixture: outdated\n');
  const ae2026Dir = path.dirname(f.ae2026Target);
  write(path.join(ae2026Dir, AE_FILE + '.bak-20261215-103013'), '// LEGACY AE BACKUP 1\n');
  write(path.join(ae2026Dir, AE_FILE + '.bak-20261221-101504-1'), '// LEGACY AE BACKUP 2\n');
  write(path.join(ae2026Dir, 'FX Console.jsx'), '// third party plugin\n');
  write(path.join(ae2026Dir, 'FX Console.jsx.bak-20261221-101504'), '// third party backup\n');
  write(path.join(ae2026Dir, '.pst-deploy-old-deadbeef.tmp'), 'stale tmp');
  write(path.join(ae2026Dir, '.pst-deploy-old-cafebabe.rb.tmp'), 'stale rb tmp');
  ageFile(path.join(ae2026Dir, '.pst-deploy-old-deadbeef.tmp'), 15);
  ageFile(path.join(ae2026Dir, '.pst-deploy-old-cafebabe.rb.tmp'), 15);

  // C4D 2025：已是最新（内容与源文件一致）
  const state = require('./plugin-deploy').getPluginState(true);
  const src = {};
  for (const g of state.groups) src[g.app] = g.source.path;
  if (src.C4D && fs.existsSync(src.C4D)) {
    write(f.c4d2025Target, fs.readFileSync(src.C4D));
    // 同时放一个安装目录副本，但同版本会被 AppData 覆盖，不参与部署
    touch(path.join(override, 'c4d', 'program-files', 'Maxon Cinema 4D 2025', 'Cinema 4D.exe'));
  }
  // C4D 2026：旧版（含本软件旧备份 / 同目录其它插件版本备份）
  write(f.c4d2026Target, '# OLD C4D PLUGIN build 1\n# fixture: outdated\n');
  write(path.join(path.dirname(f.c4d2026Target), C4D_FILE + '.bak-20261221-101504'), '# LEGACY C4D BACKUP\n');
  write(path.join(path.dirname(f.c4d2026Target), 'OtherAddon.pyp.bak-20261221-101504'), '# third party backup\n');

  // Blender 4.2：全新；4.5：已是最新（放本软件旧备份 / 遗留临时文件，验证跳过时也会清理）
  mkdirp(path.join(override, 'blender', 'appdata', '4.2', 'scripts', 'addons'));
  if (src.Blender && fs.existsSync(src.Blender)) {
    write(f.bl45Target, fs.readFileSync(src.Blender));
    write(path.join(path.dirname(f.bl45Target), BL_FILE + '.bak-20261221-101504'), '# LEGACY BLENDER BACKUP\n');
    write(path.join(path.dirname(f.bl45Target), '.pst-deploy-old-1122.tmp'), 'stale tmp');
    ageFile(path.join(path.dirname(f.bl45Target), '.pst-deploy-old-1122.tmp'), 15);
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

    // RC39：覆盖不再生成 .bak-*；顺带清理本软件旧 .bak-* / 遗留临时文件；第三方文件不动
    const dirListing = p => { try { return fs.readdirSync(path.dirname(p)); } catch (e) { return []; } };
    const baksOf = p => dirListing(p).filter(n => /^(项目规范助手\.jsx|ProjectSpecHelper\.pyp|project_spec_helper\.py)\.bak-/.test(n));
    const allOwnBackups = [
      ...baksOf(f.ae2025Target), ...baksOf(f.ae2026Target),
      ...baksOf(f.c4d2025Target), ...baksOf(f.c4d2026Target),
      ...baksOf(f.bl42Target), ...baksOf(f.bl45Target)
    ];
    check(allOwnBackups.length === 0, '部署后不生成且已清理本软件旧 .bak-*', allOwnBackups.join(', '));
    const aeDirNames = dirListing(f.ae2026Target);
    check(aeDirNames.includes('FX Console.jsx') && aeDirNames.includes('FX Console.jsx.bak-20261221-101504'),
      'AE 同目录第三方插件及其备份未被触碰', aeDirNames.join(', '));
    const c4dDirNames = dirListing(f.c4d2026Target);
    check(c4dDirNames.includes('OtherAddon.pyp.bak-20261221-101504'),
      'C4D 同目录非本软件备份未被触碰', c4dDirNames.join(', '));
    const leftoverTemps = [f.ae2026Target, f.bl45Target].flatMap(p => dirListing(p).filter(n => /^\.pst-deploy-/.test(n)));
    check(leftoverTemps.length === 0, '部署后无 .pst-deploy-*.tmp 临时文件残留', leftoverTemps.join(', '));
    check(!baksOf(f.ae2025Target).length, '全新安装不产生备份');

    const results = (resAll && resAll.results) || [];
    const okResults = results.filter(r => r.status === 'ok');
    const skipResults = results.filter(r => r.status === 'skipped');
    check(okResults.length === 4, '安装/更新 4 个目标', okResults.length);
    check(skipResults.length === 2, '已是最新 2 个目标被跳过', skipResults.length);
    check(okResults.every(r => r.verified === true), '部署结果标记 SHA-256 校验通过');
    check(results.every(r => !r.backupPath), '部署结果不返回 .bak 备份路径');

    // RC39：重复部署幂等（第二次全部 skipped，不改写、不产生备份/临时文件）
    const beforeHashes = {
      ae2026: sha256File(f.ae2026Target),
      c4d2026: sha256File(f.c4d2026Target),
      bl42: sha256File(f.bl42Target)
    };
    const secondRes = await js('window.api.deployPlugins({ ids: "all" })');
    check(secondRes && secondRes.ok === true, '重复部署整体成功（幂等）', secondRes && secondRes.error);
    const secondResults = (secondRes && secondRes.results) || [];
    check(secondResults.length === 6 && secondResults.every(r => r.status === 'skipped'),
      '重复部署 6 个目标全部 skipped', JSON.stringify(secondResults.map(r => r.status)));
    check(sha256File(f.ae2026Target) === beforeHashes.ae2026 &&
      sha256File(f.c4d2026Target) === beforeHashes.c4d2026 &&
      sha256File(f.bl42Target) === beforeHashes.bl42, '重复部署不改写已是最新文件');
    const secondLeftovers = [f.ae2025Target, f.ae2026Target, f.c4d2025Target, f.c4d2026Target, f.bl42Target, f.bl45Target]
      .flatMap(p => dirListing(p).filter(n => /\.bak-/.test(n) && /^(项目规范助手\.jsx|ProjectSpecHelper\.pyp|project_spec_helper\.py)\.bak-/.test(n) || /^\.pst-deploy-/.test(n)));
    check(secondLeftovers.length === 0, '重复部署后无 .bak-* / 临时文件残留', secondLeftovers.join(', '));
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
    check(await js("(document.querySelector('[data-plugin-results]')||{}).textContent.indexOf('重启 AE')>=0"), '设置页提示重启 AE');
    await shot('15-plugin-locked.png');
    if (locker) { try { locker.kill(); } catch (e) {} locker = null; }
    await sleep(700);
    check(sha256File(f.ae2026Target) === lockedOldHash, '占用失败时旧文件未被破坏');
    const afterLockNames = fs.readdirSync(path.dirname(f.ae2026Target));
    check(!afterLockNames.some(n => /^(项目规范助手\.jsx)\.bak-/.test(n) || /^\.pst-deploy-/.test(n)),
      '占用失败后无 .bak-* / 临时文件残留', afterLockNames.join(', '));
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

    // -------- RC39 覆盖失败还原旧文件（模拟替换后哈希不一致 -> 回滚副本还原） --------
    {
      const c4dDir = path.dirname(f.c4d2026Target);
      write(f.c4d2026Target, '# FAILED REPLACE OLD CONTENT\n');
      const oldText = fs.readFileSync(f.c4d2026Target, 'utf8');
      const oldHash = sha256File(f.c4d2026Target);
      pluginDeploy.invalidate();
      const st = pluginDeploy.getPluginState(true);
      const c4dTarget = st.groups.find(g => g.app === 'C4D').targets.find(t => /2026/.test(t.name));
      write(path.join(c4dDir, '.pst-deploy-old-stale.tmp'), 'stale tmp');
      ageFile(path.join(c4dDir, '.pst-deploy-old-stale.tmp'), 15);
      const realRenameSync = fs.renameSync;
      fs.renameSync = function (src, dst) {
        if (/\.pst-deploy-.*\.tmp$/i.test(String(src)) && !/\.rb\.tmp$/i.test(String(src)) &&
          String(dst).toLowerCase() === f.c4d2026Target.toLowerCase()) {
          fs.writeFileSync(dst, 'CORRUPTED REPLACEMENT CONTENT');
          fs.unlinkSync(src);
          return;
        }
        return realRenameSync.apply(fs, arguments);
      };
      let rbRes;
      try {
        rbRes = await pluginDeploy.deployPlugins({ ids: [c4dTarget.id] });
      } finally {
        fs.renameSync = realRenameSync;
      }
      const rbItem = rbRes && rbRes.results && rbRes.results[0];
      check(rbItem && rbItem.status === 'error' && /SHA-256 校验不一致/.test(rbItem.message || '') && /已恢复旧文件/.test(rbItem.message || ''),
        '最终校验失败时恢复旧文件并报错', rbItem && rbItem.message);
      check(fs.readFileSync(f.c4d2026Target, 'utf8') === oldText && sha256File(f.c4d2026Target) === oldHash,
        '回滚后旧文件内容与哈希未变');
      const rbDirNames = fs.readdirSync(c4dDir);
      check(!rbDirNames.some(n => /^\.pst-deploy-/.test(n) || /^ProjectSpecHelper\.pyp\.bak-/.test(n)),
        '回滚后无临时文件 / .bak-* 残留', rbDirNames.join(', '));
      // 还原为最新源文件，避免影响后续状态
      fs.copyFileSync(srcPaths.C4D, f.c4d2026Target);
      pluginDeploy.invalidate();
      pluginDeploy.getPluginState(true);
    }

    // -------- RC39 测试环境不触发启动自动同步 --------
    const autosync = require('./plugin-autosync');
    check(autosync.shouldAutoSyncOnStartup() === false, 'RC39 任意 PST_* 测试环境下启动自动同步跳过');
    const autoRes = await js('window.api.getPluginAutoSync()');
    check(autoRes && autoRes.ok === true && autoRes.result === null,
      'E2E 环境中主进程未执行启动自动同步', JSON.stringify(autoRes));
    check((await js('window.__pst.pluginAutoSync()')) === null, '测试环境启动后无自动同步通知');

    // -------- RC39 自动同步提示渲染（注入结果，不触发真实部署） --------
    const fakeRun = {
      runId: 'e2e-autosync-render-1', skipped: false, ok: true,
      notices: [{ code: 'updated', apps: ['C4D', 'Blender'], text: '插件已更新，重启 C4D / Blender 生效' }],
      results: [], actions: [], state: null
    };
    const applied = await js('window.__pst.applyPluginAutoSync(' + JSON.stringify(fakeRun) + ')');
    check(applied === true, '自动同步结果应用到渲染层');
    const autoToast = await js('window.__pst.toastText()');
    check(autoToast === '插件已更新，重启 C4D / Blender 生效', '自动同步成功后轻量提示文案正确', autoToast);
    const dupApplied = await js('window.__pst.applyPluginAutoSync(' + JSON.stringify(fakeRun) + ')');
    check(dupApplied === false, '同一 runId 自动同步结果不重复处理');
    await js('window.__pst.apply({ page: "settings", settingsSection: "plugins" })');
    const autoDomText = await js('(function(){var e=document.querySelector("[data-plugin-autosync]");return e?e.textContent:"";})()');
    check(autoDomText.indexOf('插件已更新，重启 C4D / Blender 生效') >= 0,
      '设置→软件与插件页保留自动同步提示条', autoDomText);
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
