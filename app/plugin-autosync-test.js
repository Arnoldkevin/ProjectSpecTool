'use strict';

/* plugin-autosync-test.js — RC39 启动自动同步 / 免备份事务部署 / 旧备份清理 单元测试。
 *
 *   cd app
 *   npm run e2e:plugins-autosync
 *
 * 全程只使用临时 override 目标树与临时源副本，绝不读写真实插件目录 / 用户配置。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const REPO_ROOT = path.resolve(__dirname, '..');
const SRC = {
  AE: path.join(REPO_ROOT, 'ae', '项目规范助手.jsx'),
  C4D: path.join(REPO_ROOT, 'c4d', 'ProjectSpecHelper.pyp'),
  Blender: path.join(REPO_ROOT, 'blender', 'project_spec_helper.py')
};
const FILE_NAMES = {
  AE: '项目规范助手.jsx',
  C4D: 'ProjectSpecHelper.pyp',
  Blender: 'project_spec_helper.py'
};

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-autosync-test-'));
let seq = 0;
const checks = [];
function check(pass, name, detail) {
  checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail == null ? '' : '  ::  ' + detail));
}

function sha256File(file) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch (e) { return null; }
}
function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
function writeSourceCopy(dest, source) {
  writeFile(dest, fs.readFileSync(source));
}
function freshOverride(name) {
  const ov = path.join(tempRoot, String(++seq).padStart(2, '0') + '-' + name);
  fs.mkdirSync(ov, { recursive: true });
  process.env.PST_PLUGIN_TARGET_OVERRIDE = ov;
  delete process.env.PST_PLUGIN_ELEVATION_STUB;
  delete process.env.PST_PLUGIN_FORCE_ELEVATE;
  delete process.env.PST_PLUGIN_SRC_ROOT;
  pluginDeploy.invalidate();
  return ov;
}

const pluginDeploy = require('./plugin-deploy');
const autosync = require('./plugin-autosync');

function aeTarget(ov, version) {
  const dir = path.join(ov, 'ae', 'Adobe After Effects ' + version);
  const td = path.join(dir, 'Support Files', 'Scripts', 'ScriptUI Panels');
  const target = path.join(td, FILE_NAMES.AE);
  return { dir, targetDir: td, target };
}
function addAe(ov, version, state) {
  const t = aeTarget(ov, version);
  writeFile(path.join(t.dir, 'Support Files', 'AfterFX.exe'), 'exe');
  fs.mkdirSync(path.join(t.dir, 'Support Files', 'Scripts'), { recursive: true });
  fs.mkdirSync(t.targetDir, { recursive: true });
  if (state === 'current') writeSourceCopy(t.target, SRC.AE);
  else if (state === 'outdated') writeFile(t.target, '// OLD AE PLUGIN ' + version + '\n');
  return t;
}
function c4dTarget(ov, profile) {
  const dir = path.join(ov, 'c4d', 'maxon-appdata', profile, 'plugins', 'ProjectSpecHelper');
  return { dir, targetDir: dir, target: path.join(dir, FILE_NAMES.C4D) };
}
function addC4d(ov, profile, state) {
  const t = c4dTarget(ov, profile);
  fs.mkdirSync(t.targetDir, { recursive: true });
  if (state === 'current') writeSourceCopy(t.target, SRC.C4D);
  else if (state === 'outdated') writeFile(t.target, '# OLD C4D PLUGIN ' + profile + '\n');
  return t;
}
function blenderTarget(ov, ver) {
  const dir = path.join(ov, 'blender', 'appdata', ver, 'scripts', 'addons');
  return { dir, targetDir: dir, target: path.join(dir, FILE_NAMES.Blender) };
}
function addBlender(ov, ver, state) {
  const t = blenderTarget(ov, ver);
  fs.mkdirSync(t.targetDir, { recursive: true });
  if (state === 'current') writeSourceCopy(t.target, SRC.Blender);
  else if (state === 'outdated') writeFile(t.target, '# OLD BLENDER PLUGIN ' + ver + '\n');
  return t;
}

function listDir(dir) {
  try { return fs.readdirSync(dir); } catch (e) { return []; }
}
function ownBaks(dir) {
  return listDir(dir).filter(n => /^(项目规范助手\.jsx|ProjectSpecHelper\.pyp|project_spec_helper\.py)\.bak-\d{8}-\d{6}(-\d+)?$/.test(n));
}
function deployTemps(dir) {
  return listDir(dir).filter(n => /^\.pst-deploy-/.test(n));
}
function noticeTexts(result) {
  return ((result && result.notices) || []).map(n => n.text);
}
function actionsOf(result, app) {
  return ((result && result.actions) || []).filter(a => a.app === app).map(a => a.action);
}

const run = (opts) => autosync.runStartupAutoSync(Object.assign({ force: true, isHostRunning: async () => false }, opts || {}));

(async () => {
  try {
    check(fs.existsSync(SRC.AE) && fs.existsSync(SRC.C4D) && fs.existsSync(SRC.Blender), '测试源文件齐全');

    /* ---------------- 0. 环境跳过判定 ---------------- */
    check(autosync.shouldAutoSyncOnStartup({ PATH: 'x' }) === true, '无 PST_* 时允许启动自动同步');
    check(autosync.shouldAutoSyncOnStartup({ PATH: 'x', PST_PLUGIN_TARGET_OVERRIDE: 'C:\\tmp' }) === false,
      'PST_PLUGIN_TARGET_OVERRIDE 时禁止启动自动同步');
    check(autosync.shouldAutoSyncOnStartup({ PST_USER_DATA: 'C:\\tmp' }) === false, '其它 PST_* 测试变量也禁止启动自动同步');
    const parsed = autosync.parseTasklistCsv('"AfterFX.exe","1234","Console","1","100,000 K"\r\n"blender.exe","22","Console","1","9 K"\r\n');
    check(parsed.has('afterfx.exe') && parsed.has('blender.exe') && !parsed.has('cinema 4d.exe'),
      'tasklist CSV 解析出宿主映像名', Array.from(parsed).join(','));

    /* ---------------- 1. C4D / Blender outdated 静默自动同步成功 ---------------- */
    {
      const ov = freshOverride('direct-silent');
      const c4dOld = addC4d(ov, 'Maxon Cinema 4D 2026_11223344', 'outdated');
      const c4dCur = addC4d(ov, 'Maxon Cinema 4D 2025_0A1B2C3D', 'current');
      const blOld = addBlender(ov, '4.5', 'outdated');
      const blMiss = addBlender(ov, '4.2', 'missing');
      writeFile(path.join(c4dOld.targetDir, FILE_NAMES.C4D + '.bak-20261221-101504'), '# old own backup\n');
      writeFile(path.join(c4dOld.targetDir, 'OtherAddon.pyp.bak-20261221-101504'), '# other plugin\n');
      writeFile(path.join(c4dOld.targetDir, 'FX Console.jsx'), '// third party\n');
      writeFile(path.join(blOld.targetDir, FILE_NAMES.Blender + '.bak-20261221-101504'), '# old own backup\n');
      writeFile(path.join(blOld.targetDir, 'project_spec_helper.py.bak-2026121-000000'), '# malformed name keep\n');

      let calls = 0;
      const res = await run({ deployFn: async (ids, extra) => { calls++; return pluginDeploy.deployPlugins(Object.assign({ ids }, extra)); } });
      check(res.skipped === false && res.ok === true, 'C4D/Blender 自动同步成功', JSON.stringify({ ok: res.ok, notices: noticeTexts(res) }));
      check(calls === 1, 'C4D/Blender 一次批量部署完成', calls);
      const texts = noticeTexts(res);
      check(texts.length === 1 && texts[0] === '插件已更新，重启 C4D / Blender 生效',
        '成功提示「插件已更新，重启 C4D / Blender 生效」', JSON.stringify(texts));
      check(sha256File(c4dOld.target) === sha256File(SRC.C4D), 'C4D 旧版已更新为源文件哈希');
      check(sha256File(blOld.target) === sha256File(SRC.Blender), 'Blender 旧版已更新为源文件哈希');
      check(sha256File(c4dCur.target) === sha256File(SRC.C4D), 'C4D 已是最新目标未被改写');
      check(!fs.existsSync(blMiss.target), 'missing 目标未被自动首次安装');
      check(ownBaks(c4dOld.targetDir).length === 0 && ownBaks(blOld.targetDir).length === 0, '自动同步后清理本软件旧 .bak-*');
      check(listDir(c4dOld.targetDir).includes('OtherAddon.pyp.bak-20261221-101504') &&
        listDir(c4dOld.targetDir).includes('FX Console.jsx'), '同目录其它插件文件 / 备份未被触碰');
      check(listDir(blOld.targetDir).includes('project_spec_helper.py.bak-2026121-000000'), '文件名不符合规则的备份未被误删');
      check(deployTemps(c4dOld.targetDir).length === 0 && deployTemps(blOld.targetDir).length === 0, '部署后无 .pst-deploy-* 临时残留');
      check(actionsOf(res, 'C4D').includes('updated') && actionsOf(res, 'Blender').includes('updated'), '动作记录含 C4D/Blender updated');
      check(res.state && res.state.groups.every(g => g.targets.every(t => t.status !== 'outdated')), '返回最新插件状态（旧版均已更新）');
      // 再次运行：无 outdated，不再部署
      const res2 = await run({ deployFn: async () => { calls++; return { ok: true, results: [] }; } });
      check(calls === 1 && res2.notices.length === 0, '已全部最新后再次启动不再部署 / 不提示');
    }

    /* ---------------- 2. 宿主运行中跳过并提示 ---------------- */
    {
      const ov = freshOverride('host-running');
      const c4dOld = addC4d(ov, 'Maxon Cinema 4D 2026_11223344', 'outdated');
      const blOld = addBlender(ov, '4.5', 'outdated');
      const c4dHash0 = sha256File(c4dOld.target);
      const res = await run({ isHostRunning: async app => app === 'C4D' });
      const texts = noticeTexts(res);
      check(texts.includes('检测到 Cinema 4D 正在运行，关闭后重新打开本软件可自动更新插件'),
        'C4D 运行中跳过并提示', JSON.stringify(texts));
      check(texts.includes('插件已更新，重启 Blender 生效'), '未运行的 Blender 仍静默更新', JSON.stringify(texts));
      check(sha256File(c4dOld.target) === c4dHash0, 'C4D 运行中目标文件未被改写');
      check(sha256File(blOld.target) === sha256File(SRC.Blender), 'Blender 目标已更新');
      check(actionsOf(res, 'C4D').includes('skipped-running'), 'C4D 动作记录为 skipped-running');
    }
    {
      const ov = freshOverride('both-running');
      const c4dOld = addC4d(ov, 'Maxon Cinema 4D 2026_11223344', 'outdated');
      const blOld = addBlender(ov, '4.5', 'outdated');
      let calls = 0;
      const res = await run({ isHostRunning: async () => true, deployFn: async () => { calls++; return { ok: true, results: [] }; } });
      check(calls === 0 && res.results.length === 0, '宿主运行中不调用部署');
      check(sha256File(c4dOld.target) !== sha256File(SRC.C4D) && sha256File(blOld.target) !== sha256File(SRC.Blender), '宿主运行中目标保持旧版');
      check(noticeTexts(res).length === 2 && noticeTexts(res).every(t => /正在运行/.test(t)), '两个宿主运行各给跳过提示', JSON.stringify(noticeTexts(res)));
    }

    /* ---------------- 3. AE outdated 触发提权（stub 成功，一次处理所有 AE 目标） ---------------- */
    {
      const ov = freshOverride('ae-success');
      const ae25 = addAe(ov, '2025', 'outdated');
      const ae26 = addAe(ov, '2026', 'outdated');
      writeFile(path.join(ae26.targetDir, FILE_NAMES.AE + '.bak-20261215-103013'), '// old own backup\n');
      writeFile(path.join(ae26.targetDir, 'FX Console.jsx.bak-20261221-101504'), '// third party backup\n');
      process.env.PST_PLUGIN_ELEVATION_STUB = 'success';
      const calls = [];
      const res = await run({ deployFn: async (ids, extra) => { calls.push({ ids, extra }); return pluginDeploy.deployPlugins(Object.assign({ ids }, extra)); } });
      const texts = noticeTexts(res);
      check(calls.length === 1 && calls[0].extra && calls[0].extra.forceElevate === true, 'AE 走提权路径（forceElevate）');
      check(calls.length === 1 && calls[0].ids.length === 2, '一次提权处理全部 outdated AE 目标', calls[0] && calls[0].ids.length);
      check(texts.length === 1 && texts[0] === 'AE 插件已更新，重启 AE 生效', 'AE 更新成功提示', JSON.stringify(texts));
      check(sha256File(ae25.target) === sha256File(SRC.AE) && sha256File(ae26.target) === sha256File(SRC.AE), '两个 AE 目标均已更新且哈希正确');
      check(ownBaks(ae26.targetDir).length === 0 && listDir(ae26.targetDir).includes('FX Console.jsx.bak-20261221-101504'),
        'AE 目标目录清理本软件旧备份且保留第三方备份');
      check(deployTemps(ae25.targetDir).length === 0 && deployTemps(ae26.targetDir).length === 0, 'AE 部署后无临时文件残留');
      delete process.env.PST_PLUGIN_ELEVATION_STUB;
    }

    /* ---------------- 4. AE UAC 取消 -> 提示 + 记住拒绝；同一新版不再弹；源码变化后允许重试 ---------------- */
    {
      const ov = freshOverride('ae-cancel');
      const ae26 = addAe(ov, '2026', 'outdated');
      const oldHash = sha256File(ae26.target);
      process.env.PST_PLUGIN_ELEVATION_STUB = 'cancel';
      let calls = 0;
      const deployFn = async (ids, extra) => { calls++; return pluginDeploy.deployPlugins(Object.assign({ ids }, extra)); };
      const res1 = await run({ deployFn });
      const texts1 = noticeTexts(res1);
      check(calls === 1, 'AE 取消场景触发一次提权');
      check(texts1.length === 1 && texts1[0] === 'AE 插件仍为旧版，可在 设置 → 软件与插件 更新',
        'UAC 取消提示指向 设置 → 软件与插件', JSON.stringify(texts1));
      check(sha256File(ae26.target) === oldHash, 'UAC 取消后目标文件保持旧版未改');
      check(actionsOf(res1, 'AE').includes('skipped-cancelled'), 'AE 动作记录为 skipped-cancelled');
      const statePath = autosync.autoSyncStatePath();
      const st = autosync.readAutoSyncState(statePath);
      check(st.aeRejectedSourceHash === sha256File(SRC.AE), '已记住被拒绝的 AE 源哈希', JSON.stringify(st));

      // 同一新版再次启动（即使 UAC 桩改为成功）不再弹 UAC / 不再提示
      process.env.PST_PLUGIN_ELEVATION_STUB = 'success';
      const res2 = await run({ deployFn });
      check(calls === 1, '同一新版再次启动不重复触发 AE 提权', calls);
      check(res2.notices.length === 0 && actionsOf(res2, 'AE').includes('skipped-rejected'), '拒绝后再次启动静默跳过');
      check(sha256File(ae26.target) === oldHash, '拒绝后目标保持旧版');

      // 插件源码变化（新哈希）后重新允许尝试
      const srcCopy = path.join(tempRoot, 'src-changed');
      for (const app of ['AE', 'C4D', 'Blender']) {
        const rel = app === 'AE' ? ['ae', FILE_NAMES.AE] : app === 'C4D' ? ['c4d', FILE_NAMES.C4D] : ['blender', FILE_NAMES.Blender];
        const dst = path.join(srcCopy, ...rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, fs.readFileSync(SRC[app], 'utf8') + (app === 'AE' ? '\n// RC39 source changed\n' : ''));
      }
      process.env.PST_PLUGIN_SRC_ROOT = srcCopy;
      process.env.PST_PLUGIN_ELEVATION_STUB = 'cancel';
      pluginDeploy.invalidate();
      const res3 = await run({ deployFn });
      check(calls === 2, 'AE 插件源码变化后重新允许触发提权', calls);
      check(noticeTexts(res3)[0] === 'AE 插件仍为旧版，可在 设置 → 软件与插件 更新', '源码变化后再次取消仍给提示');
      const st3 = autosync.readAutoSyncState(statePath);
      check(st3.aeRejectedSourceHash === sha256File(path.join(srcCopy, 'ae', FILE_NAMES.AE)) &&
        st3.aeRejectedSourceHash !== sha256File(SRC.AE), '拒绝记录更新为新版源哈希');
      delete process.env.PST_PLUGIN_SRC_ROOT;
      delete process.env.PST_PLUGIN_ELEVATION_STUB;
      pluginDeploy.invalidate();
    }

    /* ---------------- 5. AE 提权失败 -> 提示 + 记录失败但不记拒绝，下次启动重试；手动部署成功清除 ---------------- */
    {
      const ov = freshOverride('ae-fail');
      const ae26 = addAe(ov, '2026', 'outdated');
      const oldHash = sha256File(ae26.target);
      process.env.PST_PLUGIN_ELEVATION_STUB = 'fail';
      const res = await run();
      delete process.env.PST_PLUGIN_ELEVATION_STUB;
      const texts = noticeTexts(res);
      check(texts.length === 1 && texts[0] === 'AE 插件仍为旧版，可在 设置 → 软件与插件 更新',
        'AE 提权失败提示指向 设置 → 软件与插件', JSON.stringify(texts));
      check(sha256File(ae26.target) === oldHash, 'AE 提权失败目标文件未被改写');
      const statePath = autosync.autoSyncStatePath();
      const st = autosync.readAutoSyncState(statePath);
      const srcHash = sha256File(SRC.AE);
      check(!st.aeRejectedSourceHash && !st.aeRejectedAt, 'AE 提权失败不写入拒绝记忆（下次启动允许重试）', JSON.stringify(st));
      check(st.aeLastFailedSourceHash === srcHash && Number(st.aeLastFailedCount) === 1 && !!st.aeLastFailedAt,
        'AE 提权失败仅记录失败哈希 / 时间 / 次数', JSON.stringify(st));
      check(actionsOf(res, 'AE').includes('failed'), 'AE 动作记录为 failed');

      // 下一次启动（提权桩成功）自动重试成功，并清除失败记录
      process.env.PST_PLUGIN_ELEVATION_STUB = 'success';
      let retryCalls = 0;
      const res2 = await run({ deployFn: async (ids, extra) => { retryCalls++; return pluginDeploy.deployPlugins(Object.assign({ ids }, extra)); } });
      delete process.env.PST_PLUGIN_ELEVATION_STUB;
      const st2 = autosync.readAutoSyncState(statePath);
      check(retryCalls === 1 && actionsOf(res2, 'AE').includes('updated') && noticeTexts(res2).indexOf('AE 插件已更新，重启 AE 生效') >= 0,
        '提权失败后下次启动自动重试并更新成功', JSON.stringify({ calls: retryCalls, acts: actionsOf(res2, 'AE'), notices: noticeTexts(res2) }));
      check(sha256File(ae26.target) === srcHash, '重试成功后目标文件哈希正确');
      check(!st2.aeRejectedSourceHash && !st2.aeLastFailedSourceHash && !st2.aeLastFailedAt && !st2.aeLastFailedCount,
        '重试成功后失败记录已清除', JSON.stringify(st2));

      // 手动部署成功 / 状态清理辅助：清除拒绝与失败记录
      autosync.writeAutoSyncState(statePath, Object.assign({}, st2, {
        aeRejectedSourceHash: 'old-rejected', aeRejectedAt: '2026-12-20T00:00:00.000Z',
        aeLastFailedSourceHash: 'old-failed', aeLastFailedAt: '2026-12-20T00:00:00.000Z', aeLastFailedCount: 2
      }));
      const cleared = autosync.clearAeRejectedState(statePath);
      const st3 = autosync.readAutoSyncState(statePath);
      check(cleared === true && !st3.aeRejectedSourceHash && !st3.aeRejectedAt && !st3.aeLastFailedSourceHash && !st3.aeLastFailedAt && !st3.aeLastFailedCount,
        '手动部署成功清理拒绝 / 失败记录（clearAeRejectedState）', JSON.stringify(st3));
      check(autosync.clearAeRejectedState(statePath) === false, '无拒绝 / 失败记录时清理为空操作');
    }

    /* ---------------- 6. AE 运行中跳过（不记为拒绝），下次启动重试 ---------------- */
    {
      const ov = freshOverride('ae-running');
      const ae26 = addAe(ov, '2026', 'outdated');
      const oldHash = sha256File(ae26.target);
      process.env.PST_PLUGIN_ELEVATION_STUB = 'success';
      let calls = 0;
      const deployFn = async (ids, extra) => { calls++; return pluginDeploy.deployPlugins(Object.assign({ ids }, extra)); };
      const res1 = await run({ isHostRunning: async app => app === 'AE', deployFn });
      check(calls === 0, 'AE 运行中不触发提权部署');
      check(sha256File(ae26.target) === oldHash, 'AE 运行中目标文件保持旧版');
      const texts1 = noticeTexts(res1);
      check(texts1.length === 1 && texts1[0] === '检测到 After Effects 正在运行，请先关闭 AE 并在 设置 → 软件与插件 更新插件，完成后重启 AE',
        'AE 运行中提示关闭后重试', JSON.stringify(texts1));
      let st = autosync.readAutoSyncState(autosync.autoSyncStatePath());
      check(!st.aeRejectedSourceHash, 'AE 运行中跳过不记为拒绝');

      const res2 = await run({ deployFn });
      check(calls === 1, '关闭 AE 后下次启动重新尝试自动更新', calls);
      check(noticeTexts(res2)[0] === 'AE 插件已更新，重启 AE 生效', '重试成功提示 AE 已更新');
      check(sha256File(ae26.target) === sha256File(SRC.AE), '重试后 AE 目标已更新为源文件哈希');
      delete process.env.PST_PLUGIN_ELEVATION_STUB;
    }

    /* ---------------- 7. missing 不自动首次安装；手动一键部署全部仍正常 ---------------- */
    {
      const ov = freshOverride('missing');
      const ae = addAe(ov, '2025', 'missing');
      const c4d = addC4d(ov, 'Maxon Cinema 4D 2025_0A1B2C3D', 'missing');
      const bl = addBlender(ov, '4.2', 'missing');
      let calls = 0;
      const res = await run({ deployFn: async () => { calls++; return { ok: true, results: [] }; } });
      check(calls === 0 && res.notices.length === 0 && res.results.length === 0, '全部 missing 时不自动部署 / 不提示');
      check(!fs.existsSync(ae.target) && !fs.existsSync(c4d.target) && !fs.existsSync(bl.target), 'missing 目标保持未安装');

      const manual = await pluginDeploy.deployPlugins({ ids: 'all' });
      check(manual && manual.ok === true, '手动一键部署全部仍正常', manual && manual.error);
      check(sha256File(ae.target) === sha256File(SRC.AE) && sha256File(c4d.target) === sha256File(SRC.C4D) &&
        sha256File(bl.target) === sha256File(SRC.Blender), '手动部署后全部目标哈希正确');
      check(ownBaks(ae.targetDir).length === 0 && ownBaks(c4d.targetDir).length === 0 && ownBaks(bl.targetDir).length === 0,
        '手动部署后无 .bak-* 生成');
    }

    /* ---------------- 8. 任意 PST_* 测试环境下 runStartupAutoSync 也跳过 ---------------- */
    {
      const ov = freshOverride('pst-skip');
      const c4dOld = addC4d(ov, 'Maxon Cinema 4D 2026_11223344', 'outdated');
      const oldHash = sha256File(c4dOld.target);
      process.env.PST_PLUGIN_E2E = '1';
      let calls = 0;
      const res = await autosync.runStartupAutoSync({ isHostRunning: async () => false, deployFn: async () => { calls++; return { ok: true, results: [] }; } });
      delete process.env.PST_PLUGIN_E2E;
      check(res.skipped === true && res.reason === 'test-env' && calls === 0, 'PST_* 环境下不触发自动同步');
      check(sha256File(c4dOld.target) === oldHash, 'PST_* 环境下旧版目标未被改写');
    }

    /* ---------------- 9. 事务替换失败回滚旧文件（模拟最终哈希不一致） ---------------- */
    {
      const ov = freshOverride('rollback');
      const c4dOld = addC4d(ov, 'Maxon Cinema 4D 2026_11223344', 'outdated');
      const oldContent = fs.readFileSync(c4dOld.target, 'utf8');
      const oldHash = sha256File(c4dOld.target);
      const staleTmpFile = path.join(c4dOld.targetDir, '.pst-deploy-old-stale.tmp');
      writeFile(staleTmpFile, 'stale');
      // P3-8：只清理超过 10 分钟的崩溃残留；把夹具 mtime 设到 15 分钟前
      const staleDate = new Date(Date.now() - 15 * 60 * 1000);
      fs.utimesSync(staleTmpFile, staleDate, staleDate);
      const state = pluginDeploy.getPluginState(true);
      const target = state.groups.find(g => g.app === 'C4D').targets[0];

      const realRename = fs.renameSync;
      fs.renameSync = function (src, dst) {
        if (/\.pst-deploy-.*\.tmp$/i.test(String(src)) && !/\.rb\.tmp$/i.test(String(src)) &&
          String(dst).toLowerCase() === c4dOld.target.toLowerCase()) {
          // 模拟替换后内容损坏：写入坏内容并移除临时文件，触发最终 SHA-256 校验失败 -> 用回滚副本还原
          fs.writeFileSync(dst, 'CORRUPTED REPLACEMENT CONTENT');
          fs.unlinkSync(src);
          return;
        }
        return realRename.apply(fs, arguments);
      };
      let res;
      try {
        res = await pluginDeploy.deployPlugins({ ids: [target.id] });
      } finally {
        fs.renameSync = realRename;
      }
      const r0 = res && res.results && res.results[0];
      check(r0 && r0.status === 'error' && /SHA-256 校验不一致/.test(r0.message || '') && /已恢复旧文件/.test(r0.message || ''),
        '最终校验失败时明确报错并恢复旧文件', r0 && r0.message);
      check(fs.readFileSync(c4dOld.target, 'utf8') === oldContent && sha256File(c4dOld.target) === oldHash,
        '回滚后旧文件内容与哈希完全一致');
      check(deployTemps(c4dOld.targetDir).length === 0 && ownBaks(c4dOld.targetDir).length === 0,
        '回滚后无临时文件 / .bak-* 残留', listDir(c4dOld.targetDir).join(', '));
      check(listDir(c4dOld.targetDir).every(n => !/\.pst-deploy-old-stale\.tmp/.test(n)), '遗留旧事务临时文件已清理');
    }

    /* ---------------- 10. 遗留临时文件按 mtime 过期清理，新鲜临时文件不误删 ---------------- */
    {
      const ov = freshOverride('temp-age');
      const dir = path.join(ov, 'target');
      fs.mkdirSync(dir, { recursive: true });
      const fresh = path.join(dir, '.pst-deploy-fresh-active.tmp');
      const old = path.join(dir, '.pst-deploy-old-stale.tmp');
      const rb = path.join(dir, '.pst-deploy-old-stale.rb.tmp');
      const unrelated = path.join(dir, 'other.tmp');
      writeFile(fresh, 'fresh'); writeFile(old, 'old'); writeFile(rb, 'rb'); writeFile(unrelated, 'keep');
      const oldDate = new Date(Date.now() - (pluginDeploy.DEPLOY_TEMP_STALE_MS + 60 * 1000));
      fs.utimesSync(old, oldDate, oldDate);
      fs.utimesSync(rb, oldDate, oldDate);
      const removed = pluginDeploy.cleanupStaleDeployTemps(dir);
      const left = listDir(dir);
      check(pluginDeploy.DEPLOY_TEMP_STALE_MS === 10 * 60 * 1000 && /DEPLOY_TEMP_STALE_MS/.test(require('fs').readFileSync(path.join(REPO_ROOT, 'app', 'plugin-deploy.js'), 'utf8')),
        '临时文件过期阈值为 10 分钟', pluginDeploy.DEPLOY_TEMP_STALE_MS);
      check(removed.length === 2 && removed.indexOf(old) >= 0 && removed.indexOf(rb) >= 0 && left.indexOf('.pst-deploy-old-stale.tmp') < 0 && left.indexOf('.pst-deploy-old-stale.rb.tmp') < 0,
        '超过阈值的 .pst-deploy-*.tmp / *.rb.tmp 被清理', JSON.stringify({ removed: removed.map(p => path.basename(p)), left }));
      check(left.indexOf('.pst-deploy-fresh-active.tmp') >= 0, '未过期的临时文件（可能正在部署）不被删除', left.join(','));
      check(left.indexOf('other.tmp') >= 0, '非本软件前缀的临时文件不被触碰');
    }

    /* ---------------- 11. 主进程部署互斥：并发部署返回 busy，完成后释放 ---------------- */
    {
      const ov = freshOverride('deploy-busy');
      const c4dOld = addC4d(ov, 'Maxon Cinema 4D 2026_11223344', 'outdated');
      const target = pluginDeploy.getPluginState(true).groups.find(g => g.app === 'C4D').targets[0];
      check(pluginDeploy.isDeployInFlight() === false, '部署前互斥状态为空闲');
      const p1 = pluginDeploy.deployPlugins({ ids: [target.id] });
      const inFlightDuring = pluginDeploy.isDeployInFlight();
      const p2 = await pluginDeploy.deployPlugins({ ids: [target.id] });
      const r1 = await p1;
      const inFlightAfter = pluginDeploy.isDeployInFlight();
      check(inFlightDuring === true && p2 && p2.ok === false && p2.code === 'busy' && /正在部署插件/.test(p2.error || '') && Array.isArray(p2.results) && p2.results.length === 0,
        '部署进行中的并发调用立即返回 busy 而不并发改动目标', JSON.stringify({ inFlightDuring, p2: p2 && { ok: p2.ok, code: p2.code, error: p2.error } }));
      check(r1 && r1.ok === true && sha256File(c4dOld.target) === sha256File(SRC.C4D) && inFlightAfter === false,
        '首个部署正常完成，互斥在结束后释放', JSON.stringify({ ok: r1 && r1.ok, inFlightAfter }));
      const p3 = await pluginDeploy.deployPlugins({ ids: [target.id] });
      check(p3 && p3.ok === true, '互斥释放后可再次部署（已最新 skipped）', JSON.stringify({ ok: p3 && p3.ok, err: p3 && p3.error }));
    }
  } catch (e) {
    check(false, '测试执行异常', e && (e.stack || e.message || e));
  } finally {
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (e) {}
  }

  const failed = checks.filter(c => !c.pass);
  console.log('--------------------------------------------------');
  console.log('插件自动同步 / 事务部署测试：' + (checks.length - failed.length) + '/' + checks.length + (failed.length ? ' FAIL' : ' PASS'));
  process.exit(failed.length ? 1 : 0);
})();
