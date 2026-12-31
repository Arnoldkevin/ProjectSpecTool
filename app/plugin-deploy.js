'use strict';

/* plugin-deploy.js — AE / C4D / Blender 插件检测与部署。
 *
 * 目标路径与文件清单严格沿用仓库根目录 install.ps1 / core/ProjectSpecCore.ps1：
 *   AE      -> <AE 安装目录>\Support Files\Scripts\ScriptUI Panels\项目规范助手.jsx
 *   C4D     -> <用户配置>\Maxon Cinema 4D <ver>_<hash>\plugins\ProjectSpecHelper\ProjectSpecHelper.pyp
 *              或 <C4D 安装目录>\plugins\ProjectSpecHelper\ProjectSpecHelper.pyp
 *   Blender -> <用户配置>\<x.y>\scripts\addons\project_spec_helper.py
 *              或 <Blender 安装目录>\<x.y>\scripts\addons\project_spec_helper.py
 *
 * 安全约束：
 *   - 只写检测得到的目录，路径必须命中固定后缀白名单且位于允许根目录内；
 *   - 拒绝含 ".." 段、相对路径、空字节的路径；
 *   - RC39 免备份事务：写同目录 .pst-deploy-*.tmp → SHA-256 校验 → 同目录
 *     .pst-deploy-*.rb.tmp 回滚副本 / rename 替换 → 最终校验 → 删除回滚副本；
 *     失败用回滚副本还原旧文件。不再生成永久的 目标文件.bak-<时间戳>。
 *     成功/失败都不在宿主目录留下 .bak-* / .pst-deploy-*.tmp 残留
 *     （异常中断遗留的临时文件在下次部署该目录时清理）。
 *   - 每次成功部署 / 跳过（已是最新）后 best-effort 清理该目标目录内本软件
 *     三个入口文件自己的旧 .bak-YYYYMMDD-HHMMSS(-N) 备份，其它文件绝不碰。
 *   - 目标在 Program Files 等不可写目录时，通过 PowerShell Start-Process -Verb RunAs
 *     运行 deploy-helper.ps1（自提权），结果写入结果文件再由主进程读取。
 *
 * 自动化测试：
 *   设置 PST_PLUGIN_TARGET_OVERRIDE=<临时目录> 后，检测与部署只在该临时树内进行，
 *   绝不读写真实 Program Files / Adobe / Maxon / Blender 目录。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const ORDER = ['AE', 'C4D', 'Blender'];

/* 本软件自己的旧备份文件名：严格匹配三个入口文件 + .bak-YYYYMMDD-HHMMSS(-N)。
 * 其它文件（FX Console 等同目录插件、以及它们自己的 .bak）绝不匹配。 */
const LEGACY_BACKUP_RE = /^(项目规范助手\.jsx|ProjectSpecHelper\.pyp|project_spec_helper\.py)\.bak-\d{8}-\d{6}(-\d+)?$/;
/* 部署事务临时文件（含回滚副本 .rb.tmp）：只清理本软件前缀。 */
const DEPLOY_TMP_RE = /^\.pst-deploy-[A-Za-z0-9-]+(?:\.rb)?\.tmp$/i;
/* 仅清理超过该年龄的部署事务临时文件，避免第二次部署 / 并发调用删掉进行中部署的 tmp / 回滚副本。 */
const DEPLOY_TEMP_STALE_MS = 10 * 60 * 1000;

const DEFS = {
  AE: {
    app: 'AE',
    label: 'After Effects',
    versionRange: '2025 – 2026',
    sourceRel: ['ae', '项目规范助手.jsx'],
    targetName: '项目规范助手.jsx',
    closeHint: '请先关闭 After Effects 后重试，更新完成后重启 AE',
    targetPattern: /[\\/]Support Files[\\/]Scripts[\\/]ScriptUI Panels[\\/]项目规范助手\.jsx$/i
  },
  C4D: {
    app: 'C4D',
    label: 'Cinema 4D',
    versionRange: '2023 – 2026',
    sourceRel: ['c4d', 'ProjectSpecHelper.pyp'],
    targetName: 'ProjectSpecHelper.pyp',
    closeHint: '请先关闭 Cinema 4D 后重试',
    targetPattern: /[\\/]plugins[\\/]ProjectSpecHelper[\\/]ProjectSpecHelper\.pyp$/i
  },
  Blender: {
    app: 'Blender',
    label: 'Blender',
    versionRange: '2.80 – 5.x',
    sourceRel: ['blender', 'project_spec_helper.py'],
    targetName: 'project_spec_helper.py',
    closeHint: '请先关闭 Blender 后重试',
    targetPattern: /[\\/]scripts[\\/]addons[\\/]project_spec_helper\.py$/i
  }
};

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

function envValue(name) {
  const v = process.env[name];
  return v == null ? '' : String(v);
}

function getOverrideRoot() {
  const raw = envValue('PST_PLUGIN_TARGET_OVERRIDE').trim();
  if (!raw) return '';
  try {
    const resolved = path.resolve(raw);
    if (!path.isAbsolute(resolved)) return '';
    return resolved;
  } catch (e) {
    return '';
  }
}

function isInside(parent, child) {
  if (!parent || !child) return false;
  const p = path.resolve(parent).replace(/[\\/]+$/, '').toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.startsWith(p + path.sep) || c.startsWith(p + '/');
}

function hasDotDot(p) {
  return String(p).split(/[\\/]+/).some(seg => seg === '..');
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

const hashCache = new Map();
function sha256File(filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
  } catch (e) {
    return null;
  }
  const key = filePath.toLowerCase() + '|' + stat.size + '|' + stat.mtimeMs;
  if (hashCache.has(key)) return hashCache.get(key);
  try {
    const hash = sha256Buffer(fs.readFileSync(filePath));
    hashCache.set(key, hash);
    return hash;
  } catch (e) {
    return null;
  }
}

function sha256FileFresh(filePath) {
  try {
    if (!fs.statSync(filePath).isFile()) return null;
    return sha256Buffer(fs.readFileSync(filePath));
  } catch (e) {
    return null;
  }
}

function listDirs(parent) {
  try {
    return fs.readdirSync(parent, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => path.join(parent, d.name));
  } catch (e) {
    return [];
  }
}

function listFiles(parent) {
  try {
    return fs.readdirSync(parent, { withFileTypes: true })
      .filter(d => d.isFile())
      .map(d => path.join(parent, d.name));
  } catch (e) {
    return [];
  }
}

function exists(p) {
  try { return fs.existsSync(p); } catch (e) { return false; }
}

function driveRoots() {
  const roots = [];
  for (const letter of ['C', 'D', 'E', 'F', 'G', 'H']) {
    const root = letter + ':\\';
    try { if (fs.existsSync(root)) roots.push(root); } catch (e) {}
  }
  return roots;
}

function uniqueExistingDirs(list) {
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (!item) continue;
    let key;
    try { key = path.resolve(item).toLowerCase(); } catch (e) { continue; }
    if (seen.has(key)) continue;
    seen.add(key);
    if (exists(item)) out.push(item);
  }
  return out;
}

/* 与 install.ps1 的 Test-DirectoryWritable 等价：向目标目录（或最近存在的父目录）写探针。 */
function probeWritable(dirPath) {
  let checkDir = dirPath;
  for (let i = 0; i < 40 && checkDir && !exists(checkDir); i++) {
    const parent = path.dirname(checkDir);
    if (parent === checkDir) break;
    checkDir = parent;
  }
  if (!checkDir || !exists(checkDir)) return false;
  const probe = path.join(checkDir, '.pst_probe_' + crypto.randomBytes(8).toString('hex') + '.tmp');
  try {
    fs.writeFileSync(probe, '1');
    try { fs.unlinkSync(probe); } catch (e) {}
    return true;
  } catch (e) {
    try { fs.unlinkSync(probe); } catch (e2) {}
    return false;
  }
}

/* 自动化测试期间绝不向真实安装目录写探针文件：
 * 直接用系统目录白名单判断是否为需要提权的目标。 */
function isTestMode() {
  return envValue('PST_E2E') === '1' || envValue('PST_PLUGIN_E2E') === '1';
}

function resolveNeedsAdmin(dirPath) {
  if (isTestMode()) {
    const p = String(dirPath || '').replace(/\//g, '\\').toLowerCase();
    return /\\program files( \(x86\))?\\/.test(p) || /\\windows(\\|$)/.test(p);
  }
  return !probeWritable(dirPath);
}

/* ------------------------------------------------------------------ */
/* 插件源文件定位                                                      */
/* ------------------------------------------------------------------ */

function resolveSourceRoot() {
  const explicit = envValue('PST_PLUGIN_SRC_ROOT').trim();
  const candidates = [];
  if (explicit) candidates.push(path.resolve(explicit));
  // 打包后 electron-builder extraResources -> resources/plugin-src
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'plugin-src'));
  // 开发期 APP_DIR/plugin-src（如存在）
  candidates.push(path.join(__dirname, 'plugin-src'));
  // 开发期仓库根目录（app/ 的上一级）
  candidates.push(path.resolve(__dirname, '..'));

  const probe = p => {
    try { return fs.existsSync(path.join(p, 'ae', '项目规范助手.jsx')); } catch (e) { return false; }
  };
  for (const c of candidates) {
    if (c && probe(c)) return c;
  }
  return candidates[candidates.length - 1] || '';
}

function helperScriptPath() {
  const candidates = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'deploy-helper.ps1'));
    candidates.push(path.join(process.resourcesPath, 'deploy-helper.ps1'));
  }
  candidates.push(path.join(__dirname, 'deploy-helper.ps1'));
  const asarDir = String(__dirname).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  if (asarDir !== __dirname) candidates.push(path.join(asarDir, 'deploy-helper.ps1'));
  for (const c of candidates) {
    if (c && exists(c)) return c;
  }
  return candidates[0] || path.join(__dirname, 'deploy-helper.ps1');
}

/* ------------------------------------------------------------------ */
/* 目标检测                                                            */
/* ------------------------------------------------------------------ */

/* install.ps1 还会读注册表定位 AE；这里做同样的尽力而为查询（失败时忽略）。 */
let aeRegistryCache = null;
function aeRegistryInstallPaths() {
  if (process.platform !== 'win32') return [];
  if (aeRegistryCache) return aeRegistryCache;
  const out = [];
  const keys = [
    'HKLM\\SOFTWARE\\Adobe\\After Effects',
    'HKLM\\SOFTWARE\\WOW6432Node\\Adobe\\After Effects'
  ];
  for (const key of keys) {
    try {
      const r = spawnSync('reg.exe', ['query', key, '/s', '/v', 'InstallPath'], {
        windowsHide: true, timeout: 5000
      });
      if (!r || r.status !== 0 || !r.stdout) continue;
      const text = Buffer.isBuffer(r.stdout) ? r.stdout.toString('utf8') : String(r.stdout);
      for (const line of text.split(/\r?\n/)) {
        const m = /\s+InstallPath\s+REG_[A-Z_]+\s+(.+)$/.exec(line);
        if (!m) continue;
        let p = m[1].trim().replace(/^"|"$/g, '');
        if (/[\\/]Support Files$/i.test(p)) p = path.dirname(p);
        if (p) out.push(p);
      }
    } catch (e) {}
  }
  aeRegistryCache = out;
  return out;
}

function findAeTargets(ctx) {
  const roots = [];
  const direct = [];
  if (ctx.override) {
    roots.push(path.join(ctx.override, 'ae'));
  } else {
    const pfs = [
      envValue('ProgramFiles'),
      envValue('ProgramFiles(x86)')
    ].filter(Boolean);
    for (const pf of pfs) {
      roots.push(path.join(pf, 'Adobe'));
      roots.push(pf); // install.ps1 也会直接在 Program Files 下找 Adobe After Effects*
    }
    for (const drive of driveRoots()) {
      roots.push(path.join(drive, 'Adobe'));
      roots.push(path.join(drive, 'Program Files', 'Adobe'));
      roots.push(path.join(drive, 'Program Files (x86)', 'Adobe'));
      roots.push(path.join(drive, 'Program Files'));
      roots.push(path.join(drive, 'Program Files (x86)'));
    }
    for (const p of aeRegistryInstallPaths()) direct.push(p);
  }

  const candidateDirs = [];
  for (const root of uniqueExistingDirs(roots)) {
    for (const dir of listDirs(root)) {
      if (/^Adobe After Effects/i.test(path.basename(dir))) candidateDirs.push(dir);
    }
  }
  for (const dir of direct) {
    if (exists(dir)) candidateDirs.push(dir);
  }

  const results = [];
  const seen = new Set();
  for (const dir of candidateDirs) {
    const name = path.basename(dir);
    if (!/^Adobe After Effects/i.test(name)) continue;
    const supportDir = path.join(dir, 'Support Files');
    if (!exists(path.join(supportDir, 'AfterFX.exe')) || !exists(path.join(supportDir, 'Scripts'))) continue;
    const panelDir = path.join(supportDir, 'Scripts', 'ScriptUI Panels');
    const key = panelDir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      app: 'AE',
      name,
      version: name.replace(/^Adobe After Effects\s*/i, '') || name,
      installPath: dir,
      targetDir: panelDir,
      targetFile: path.join(panelDir, DEFS.AE.targetName)
    });
  }
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

function findC4dTargets(ctx) {
  const results = [];
  const seen = new Set();
  const covered = new Set();

  const add = (dir, name, version) => {
    const key = dir.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      app: 'C4D',
      name,
      version: version || '',
      installPath: path.dirname(path.dirname(dir)),
      targetDir: dir,
      targetFile: path.join(dir, DEFS.C4D.targetName)
    });
  };

  const appDataRoots = ctx.override
    ? [path.join(ctx.override, 'c4d', 'maxon-appdata')]
    : [path.join(envValue('APPDATA'), 'Maxon')].filter(p => p && exists(p));

  for (const root of appDataRoots) {
    for (const dir of listDirs(root)) {
      const name = path.basename(dir);
      const m = /^Maxon Cinema 4D (R2[3-9]|20[2-9]\d)_[0-9A-Fa-f]{8}$/.exec(name);
      if (!m) continue;
      covered.add(m[1].toUpperCase());
      add(path.join(dir, 'plugins', 'ProjectSpecHelper'), name, m[1]);
    }
  }

  let progRoots;
  if (ctx.override) {
    progRoots = [path.join(ctx.override, 'c4d', 'program-files')];
  } else {
    progRoots = [];
    const pfs = [envValue('ProgramFiles'), envValue('ProgramFiles(x86)')].filter(Boolean);
    for (const pf of pfs) {
      progRoots.push(pf);
      progRoots.push(path.join(pf, 'Maxon'));
      progRoots.push(path.join(pf, 'MAXON'));
    }
    for (const drive of driveRoots()) {
      progRoots.push(path.join(drive, 'Program Files'));
      progRoots.push(path.join(drive, 'Program Files (x86)'));
      progRoots.push(drive);
    }
  }

  for (const root of uniqueExistingDirs(progRoots)) {
    for (const dir of listDirs(root)) {
      const name = path.basename(dir);
      // install.ps1: Maxon Cinema 4D*；同时兼容 C:\Program Files\Maxon\Cinema 4D 2026
      if (!/^(Maxon (\s+)?)?Cinema 4D/i.test(name)) continue;
      if (!exists(path.join(dir, 'Cinema 4D.exe'))) continue;
      const m = /(R2[3-9]|20[2-9]\d)/.exec(name);
      const token = m ? m[1] : '';
      if (token && covered.has(token.toUpperCase())) continue;
      add(path.join(dir, 'plugins', 'ProjectSpecHelper'), name + ' (安装目录)', token);
    }
  }

  return results;
}

function findBlenderTargets(ctx) {
  const results = [];
  const seen = new Set();
  const covered = new Set();

  const add = (dir, name, version) => {
    const key = dir.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      app: 'Blender',
      name,
      version: version || '',
      installPath: dir,
      targetDir: dir,
      targetFile: path.join(dir, DEFS.Blender.targetName)
    });
  };

  const appDataRoots = ctx.override
    ? [path.join(ctx.override, 'blender', 'appdata')]
    : [path.join(envValue('APPDATA'), 'Blender Foundation', 'Blender')].filter(p => p && exists(p));

  for (const root of appDataRoots) {
    for (const dir of listDirs(root)) {
      const name = path.basename(dir);
      if (!/^\d+\.\d+$/.test(name)) continue;
      covered.add(name);
      add(path.join(dir, 'scripts', 'addons'), 'Blender ' + name, name);
    }
  }

  let progRoots;
  if (ctx.override) {
    const base = path.join(ctx.override, 'blender', 'program-files');
    progRoots = [path.join(base, 'Blender Foundation'), base];
  } else {
    progRoots = [];
    const pfs = [envValue('ProgramFiles'), envValue('ProgramFiles(x86)')].filter(Boolean);
    for (const pf of pfs) {
      progRoots.push(path.join(pf, 'Blender Foundation'));
      progRoots.push(path.join(pf, 'Blender'));
    }
    const localPrograms = envValue('LOCALAPPDATA');
    if (localPrograms) progRoots.push(path.join(localPrograms, 'Programs', 'Blender Foundation'));
    for (const drive of driveRoots()) progRoots.push(path.join(drive, 'Blender Foundation'));
  }

  for (const root of uniqueExistingDirs(progRoots)) {
    for (const installDir of listDirs(root)) {
      const name = path.basename(installDir);
      if (!/^Blender/i.test(name)) continue;
      if (!exists(path.join(installDir, 'blender.exe'))) continue;
      const verDir = listDirs(installDir).find(d => /^\d+\.\d+$/.test(path.basename(d)));
      if (!verDir) continue;
      const ver = path.basename(verDir);
      if (covered.has(ver)) continue;
      add(path.join(verDir, 'scripts', 'addons'), name + ' (安装目录)', ver);
    }
  }

  return results;
}

const DETECTORS = {
  AE: findAeTargets,
  C4D: findC4dTargets,
  Blender: findBlenderTargets
};

/* ------------------------------------------------------------------ */
/* 状态                                                                */
/* ------------------------------------------------------------------ */

let stateCache = { at: 0, key: '', value: null };
const STATE_TTL_MS = 12000;

function invalidate() {
  stateCache = { at: 0, key: '', value: null };
}

function makeTargetId(app, targetFile) {
  const h = crypto.createHash('sha1').update(app + '|' + targetFile.toLowerCase()).digest('hex').slice(0, 16);
  return app + ':' + h;
}

function targetOpenInfo(raw, installed) {
  // 「在文件夹中显示」优先定位已安装的插件文件；未安装时退回存在的目标目录 / 安装目录；
  // 两者都不存在则不给按钮，避免点击后弹「路径不存在」。
  if (installed && raw.targetFile && fs.existsSync(raw.targetFile)) return { openPath: raw.targetFile, openKind: 'file' };
  for (const cand of [raw.targetDir, raw.installPath]) {
    if (cand && fs.existsSync(cand)) return { openPath: cand, openKind: 'dir' };
  }
  return { openPath: '', openKind: '' };
}

function finalizeTarget(def, raw, sourceHash, sourcePath) {
  let installed = false;
  try { installed = fs.statSync(raw.targetFile).isFile(); } catch (e) { installed = false; }
  const targetHash = installed ? sha256File(raw.targetFile) : null;
  let status;
  let statusText;
  if (!installed) {
    status = 'missing';
    statusText = '未安装';
  } else if (targetHash && sourceHash && targetHash === sourceHash) {
    status = 'current';
    statusText = '已是最新';
  } else if (!targetHash) {
    status = 'outdated';
    statusText = '无法读取（可能被占用）';
  } else {
    status = 'outdated';
    statusText = '已安装旧版';
  }
  return {
    id: makeTargetId(def.app, raw.targetFile),
    app: def.app,
    appLabel: def.label,
    name: raw.name,
    version: raw.version || '',
    installPath: raw.installPath,
    targetDir: raw.targetDir,
    targetFile: raw.targetFile,
    installed,
    upToDate: status === 'current',
    status,
    statusText,
    sourcePath,
    sourceHash: sourceHash || null,
    targetHash: targetHash || null,
    needsAdmin: resolveNeedsAdmin(raw.targetDir),
    ...targetOpenInfo(raw, installed)
  };
}

function buildPluginState() {
  const override = getOverrideRoot();
  const sourceRoot = resolveSourceRoot();
  const ctx = { override, sourceRoot };

  const groups = ORDER.map(app => {
    const def = DEFS[app];
    const sourcePath = path.join(sourceRoot, ...def.sourceRel);
    const sourceExists = exists(sourcePath);
    const sourceHash = sourceExists ? sha256File(sourcePath) : null;
    let rawTargets = [];
    try { rawTargets = DETECTORS[app](ctx) || []; } catch (e) { rawTargets = []; }
    const targets = rawTargets.map(t => finalizeTarget(def, t, sourceHash, sourcePath));
    return {
      app,
      label: def.label,
      versionRange: def.versionRange,
      detected: targets.length > 0,
      source: {
        path: sourcePath,
        exists: sourceExists,
        hash: sourceHash,
        size: sourceExists ? (() => { try { return fs.statSync(sourcePath).size; } catch (e) { return 0; } })() : 0
      },
      targets
    };
  });

  return {
    overrideEnabled: !!override,
    override,
    sourceRoot,
    generatedAt: new Date().toISOString(),
    groups
  };
}

function getPluginState(force) {
  const override = getOverrideRoot();
  const now = Date.now();
  if (!force && stateCache.value && stateCache.key === override && now - stateCache.at < STATE_TTL_MS) {
    return stateCache.value;
  }
  const value = buildPluginState();
  stateCache = { at: now, key: override, value };
  return value;
}

/* ------------------------------------------------------------------ */
/* 路径白名单校验                                                      */
/* ------------------------------------------------------------------ */

function validateTarget(app, targetFile, allowedRoots) {
  const def = DEFS[app];
  if (!def) return { ok: false, error: '未知的插件类型：' + app };
  if (!targetFile || typeof targetFile !== 'string') return { ok: false, error: '目标路径为空' };
  if (targetFile.indexOf('\0') >= 0) return { ok: false, error: '拒绝非法路径：包含空字节' };
  if (!path.isAbsolute(targetFile)) return { ok: false, error: '拒绝非法路径：必须是绝对路径' };
  if (hasDotDot(targetFile)) return { ok: false, error: '拒绝越界路径：目标路径包含 ".."' };
  if (path.basename(targetFile).toLowerCase() !== def.targetName.toLowerCase()) {
    return { ok: false, error: '拒绝写入未知文件名：' + path.basename(targetFile) };
  }
  if (!def.targetPattern.test(targetFile)) {
    return { ok: false, error: '拒绝写入未知插件目录：' + targetFile };
  }
  const roots = Array.isArray(allowedRoots) ? allowedRoots : [allowedRoots];
  if (!roots.some(r => r && isInside(r, targetFile))) {
    return { ok: false, error: '拒绝越界路径：目标不在允许的安装目录内' };
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* 部署（直接写，当前用户权限足够时）                                  */
/* ------------------------------------------------------------------ */

function isLegacyBackupName(name) {
  return LEGACY_BACKUP_RE.test(String(name || ''));
}

/* 清理某目标目录里本软件入口文件自己的旧 .bak-*（严格匹配，best-effort）。
 * 绝不碰同目录其它文件或其它插件自己的备份。 */
function cleanupLegacyBackups(targetDir) {
  const removed = [];
  const failed = [];
  if (!targetDir) return { removed, failed };
  let entries;
  try { entries = fs.readdirSync(targetDir, { withFileTypes: true }); } catch (e) { return { removed, failed }; }
  for (const ent of entries) {
    if (!ent || !ent.isFile()) continue;
    if (!isLegacyBackupName(ent.name)) continue;
    const full = path.join(targetDir, ent.name);
    try { fs.unlinkSync(full); removed.push(full); }
    catch (e) { failed.push(full); }
  }
  return { removed, failed };
}

/* 清理本软件部署事务遗留的 .pst-deploy-*.tmp / *.rb.tmp（崩溃残留，best-effort）。 */
function cleanupStaleDeployTemps(targetDir, nowMs) {
  const removed = [];
  const now = nowMs == null ? Date.now() : Number(nowMs);
  let entries;
  try { entries = fs.readdirSync(targetDir, { withFileTypes: true }); } catch (e) { return removed; }
  for (const ent of entries) {
    if (!ent || !ent.isFile()) continue;
    if (!DEPLOY_TMP_RE.test(ent.name)) continue;
    const full = path.join(targetDir, ent.name);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      // 只删除已过期的崩溃残留；进行中部署刚创建的临时文件 / 回滚副本不碰
      if (now - st.mtimeMs <= DEPLOY_TEMP_STALE_MS) continue;
      fs.unlinkSync(full);
      removed.push(full);
    } catch (e) {}
  }
  return removed;
}

function busyMessage(app, err) {
  const code = err && (err.code || '');
  const msg = String(err && err.message || err || '');
  const isBusy = ['EBUSY', 'EPERM', 'EACCES', 'ETXTBSY'].includes(code)
    || /EBUSY|EPERM|EACCES|being used|另一个程序|拒绝访问|Access is denied/i.test(msg);
  if (isBusy) return DEFS[app].closeHint + '（文件被占用或没有权限）';
  return '部署失败：' + msg;
}

function deployOneDirect(target) {
  const def = DEFS[target.app];
  const sourcePath = target.sourcePath;
  const targetFile = target.targetFile;
  const targetDir = path.dirname(targetFile);

  const v = validateTarget(target.app, targetFile, [target.targetDir]);
  if (!v.ok) return { status: 'error', message: v.error };

  let sourceBuf;
  try {
    sourceBuf = fs.readFileSync(sourcePath);
  } catch (e) {
    return { status: 'error', message: '插件源文件缺失或不可读：' + sourcePath };
  }
  const sourceHash = sha256Buffer(sourceBuf);

  let existed = false;
  let currentHash = null;
  try {
    existed = fs.statSync(targetFile).isFile();
  } catch (e) {
    existed = false;
  }

  if (existed) {
    currentHash = sha256FileFresh(targetFile);
    if (currentHash === null) {
      return { status: 'error', message: def.closeHint + '（文件被占用或没有权限）' };
    }
    if (currentHash === sourceHash) {
      return { status: 'skipped', message: '已是最新，无需更新', verified: true, backupPath: '', targetHash: currentHash };
    }
  }

  let tmpPath = '';
  let rollbackPath = '';
  let rollbackReady = false;
  const drop = p => { if (p) { try { fs.unlinkSync(p); } catch (e) {} } };
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    cleanupStaleDeployTemps(targetDir);
    const token = process.pid + '-' + crypto.randomBytes(6).toString('hex');
    tmpPath = path.join(targetDir, '.pst-deploy-' + token + '.tmp');
    fs.writeFileSync(tmpPath, sourceBuf);
    if (sha256FileFresh(tmpPath) !== sourceHash) throw new Error('临时文件 SHA-256 校验失败');
    if (existed) {
      // 同目录临时回滚副本（名字不以 .bak- 开头；成功或失败都会删除）
      rollbackPath = path.join(targetDir, '.pst-deploy-' + token + '.rb.tmp');
      try { fs.copyFileSync(targetFile, rollbackPath); }
      catch (e) {
        const err = new Error('rollback_copy: ' + String(e && e.message || e));
        err.pstCode = 'rollback_copy';
        throw err;
      }
      if (sha256FileFresh(rollbackPath) !== currentHash) {
        const err = new Error('rollback_copy: 回滚副本 SHA-256 校验不一致');
        err.pstCode = 'rollback_copy';
        throw err;
      }
      rollbackReady = true;
    }
    // rename 在 Windows 上是替换式移动；目标被占用时失败，旧文件保持不动。
    fs.renameSync(tmpPath, targetFile);
    tmpPath = '';
  } catch (e) {
    drop(tmpPath);
    if (rollbackReady && rollbackPath) {
      try {
        const nowHash = sha256FileFresh(targetFile);
        if (nowHash !== currentHash) fs.copyFileSync(rollbackPath, targetFile);
      } catch (e2) {}
    }
    drop(rollbackPath);
    if (e && e.pstCode === 'rollback_copy') {
      return { status: 'error', message: def.closeHint + '（创建回滚副本失败，未做任何修改）', backupPath: '' };
    }
    return { status: 'error', message: busyMessage(target.app, e), backupPath: '' };
  }

  const finalHash = sha256FileFresh(targetFile);
  if (finalHash !== sourceHash) {
    let restored = false;
    if (rollbackReady && rollbackPath) {
      try {
        fs.copyFileSync(rollbackPath, targetFile);
        restored = sha256FileFresh(targetFile) === currentHash;
      } catch (e) { restored = false; }
    } else if (!existed) {
      try { fs.unlinkSync(targetFile); restored = true; } catch (e) {}
    }
    drop(rollbackPath);
    return {
      status: 'error',
      message: '复制后 SHA-256 校验不一致' + (restored ? '，已恢复旧文件' : '，旧文件恢复失败'),
      backupPath: ''
    };
  }

  drop(rollbackPath);
  return { status: 'ok', message: existed ? '已更新' : '已安装', verified: true, backupPath: '', targetHash: finalHash };
}

/* ------------------------------------------------------------------ */
/* 部署（提权）                                                        */
/* ------------------------------------------------------------------ */

function readJsonSafeFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

/* 异步提权部署：不阻塞主进程事件循环（启动自动同步弹 UAC 时窗口仍可响应）。 */
function runElevated(targets) {
  return new Promise((resolve) => {
    const helper = helperScriptPath();
    if (!exists(helper)) {
      resolve({
        status: 'error',
        message: '未找到部署助手脚本 deploy-helper.ps1，请重新安装应用'
      });
      return;
    }
    let tmpDir = '';
    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-deploy-'));
    } catch (e) {
      resolve({ status: 'error', message: '启动部署助手失败：' + String(e && e.message || e) });
      return;
    }
    const jobPath = path.join(tmpDir, 'job.json');
    const resultPath = path.join(tmpDir, 'result.json');
    const payload = {
      version: 1,
      resultPath,
      sourceRoot: resolveSourceRoot(),
      targets: targets.map(t => ({
        id: t.id,
        app: t.app,
        appLabel: t.appLabel,
        name: t.name,
        source: t.sourcePath,
        targetFile: t.targetFile,
        targetDir: t.targetDir
      }))
    };

    let done = false;
    let child = null;
    let timer = null;
    const finish = (r) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
      resolve(r);
    };

    try {
      fs.writeFileSync(jobPath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (e) {
      finish({ status: 'error', message: '启动部署助手失败：' + String(e && e.message || e) });
      return;
    }

    const readResult = () => {
      const result = readJsonSafeFile(resultPath);
      if (!result) return null;
      if (result.status === 'cancelled') return { status: 'cancelled', message: '已取消，未做任何修改' };
      return { status: 'elevated', message: result.message || '', results: Array.isArray(result.results) ? result.results : [] };
    };

    try {
      child = spawn('powershell.exe', [
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-File', helper,
        '-JobPath', jobPath
      ], { windowsHide: true, stdio: 'ignore' });
    } catch (e) {
      finish({ status: 'error', message: '启动部署助手失败：' + String(e && e.message || e) });
      return;
    }

    timer = setTimeout(() => {
      try { child.kill(); } catch (e) {}
      finish({ status: 'error', message: '部署助手超时，结果未知，请稍后核对插件状态' });
    }, 180000);

    child.on('error', (err) => {
      const detail = err && err.message ? String(err.message) : '';
      finish({
        status: 'error',
        message: '部署助手未返回结果' + (detail ? '：' + detail : '（可能已取消管理员授权）')
      });
    });
    child.on('close', (code) => {
      const result = readResult();
      if (!result) {
        if (code === 4) {
          finish({ status: 'cancelled', message: '已取消，未做任何修改' });
          return;
        }
        finish({
          status: 'error',
          message: '部署助手未返回结果（可能已取消管理员授权）'
        });
        return;
      }
      finish(result);
    });
  });
}

/* ------------------------------------------------------------------ */
/* tool_root 标记（插件运行期依赖，install.ps1 同样会写）              */
/* ------------------------------------------------------------------ */

function markerPath() {
  const explicit = envValue('PST_PLUGIN_MARKER_OVERRIDE').trim();
  if (explicit) return path.resolve(explicit);
  const override = getOverrideRoot();
  if (override) return path.join(override, '.pst-tool-root.txt');
  const localApp = envValue('LOCALAPPDATA') || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localApp, 'ProjectSpecTool', 'tool_root.txt');
}

function writeToolRootMarker(sourceRoot) {
  if (!sourceRoot) return { ok: false, path: '' };
  const mp = markerPath();
  try {
    fs.mkdirSync(path.dirname(mp), { recursive: true });
    fs.writeFileSync(mp, String(sourceRoot).trim(), 'utf8');
    return { ok: true, path: mp };
  } catch (e) {
    return { ok: false, path: mp, error: String(e && e.message || e) };
  }
}

function ensureSourceConfig(sourceRoot) {
  if (!sourceRoot) return;
  const cfg = path.join(sourceRoot, 'config.json');
  const example = path.join(sourceRoot, 'config.example.json');
  try {
    if (!exists(cfg) && exists(example)) fs.copyFileSync(example, cfg);
  } catch (e) {
    // 安装目录只读时忽略（插件仍可从 env / 默认值工作）
  }
}

/* ------------------------------------------------------------------ */
/* 对外部署入口                                                        */
/* ------------------------------------------------------------------ */

function resultFor(target, r) {
  return {
    id: target.id,
    app: target.app,
    appLabel: target.appLabel,
    name: target.name,
    targetFile: target.targetFile,
    status: r.status,
    message: r.message,
    backupPath: r.backupPath || '',
    verified: !!r.verified,
    needsAdmin: !!target.needsAdmin
  };
}

/* 提权助手返回的是语言无关的 code，这里统一翻译成中文可读原因。 */
function elevatedMessage(target, r) {
  const def = DEFS[target.app] || {};
  const code = String(r && r.code || '');
  switch (code) {
    case 'busy':
      return (def.closeHint || '请先关闭对应软件后重试') + '（文件被占用或没有权限）';
    case 'source_missing':
      return '插件源文件缺失或不可读：' + target.sourcePath;
    case 'backup_failed':
      return (def.closeHint || '请先关闭对应软件后重试') + '（创建回滚副本失败，未做任何修改）';
    case 'hash_mismatch':
      return '复制后 SHA-256 校验不一致，已尝试恢复旧文件';
    case 'invalid_target':
      return '安全校验未通过：' + (r.message || '未知目标');
    case 'copy_failed':
      return '复制失败：' + (r.message || '未知错误');
    case '':
      if (r && r.status === 'ok') return r.message === 'installed' ? '已安装' : '已更新';
      if (r && r.status === 'skipped') return '已是最新，无需更新';
      return (r && r.message) || '部署失败';
    default:
      return (r && r.message) || '部署失败';
  }
}

function cancelledResults(targets, message) {
  return targets.map(t => resultFor(t, { status: 'cancelled', message }));
}

let deployInFlight = false;
function isDeployInFlight() { return deployInFlight; }

async function deployPlugins(opts) {
  // 主进程部署互斥：自动同步 / 手动部署 / 重复点击同一时间只允许一个部署事务，避免互相清理临时文件与回滚副本
  if (deployInFlight) {
    return { ok: false, code: 'busy', error: '正在部署插件，请稍候再试', results: [], state: getPluginState(true) };
  }
  deployInFlight = true;
  try {
    return await deployPluginsInner(opts);
  } finally {
    deployInFlight = false;
  }
}

async function deployPluginsInner(opts) {
  const options = opts || {};
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const ids = options.ids;

  const state = getPluginState(true);
  const all = state.groups.reduce((acc, g) => acc.concat(g.targets), []);
  let selected;
  if (!ids || ids === 'all' || (Array.isArray(ids) && ids.indexOf('all') >= 0)) {
    selected = all.slice();
  } else {
    const wanted = Array.isArray(ids) ? ids : [ids];
    selected = [];
    const missing = [];
    for (const id of wanted) {
      const t = all.find(x => x.id === id);
      if (t) selected.push(t); else missing.push(id);
    }
    if (!selected.length) {
      return {
        ok: false,
        error: '未找到部署目标（' + missing.join(', ') + '），请重新检测后重试',
        results: [],
        state: getPluginState(true)
      };
    }
  }

  if (!selected.length) {
    return { ok: true, results: [], state, message: '没有需要部署的插件目标' };
  }

  // 路径白名单：目标必须来自检测结果，且再次通过固定目录模式校验。
  for (const t of selected) {
    const v = validateTarget(t.app, t.targetFile, [t.targetDir]);
    if (!v.ok) {
      return { ok: false, error: v.error, results: [], state };
    }
  }

  const forceElevate = envValue('PST_PLUGIN_FORCE_ELEVATE') === '1' || options.forceElevate === true;
  const needsElevation = selected.some(t => forceElevate || t.needsAdmin);

  const finish = (results, extra) => {
    invalidate();
    const anyOk = results.some(r => r.status === 'ok' || r.status === 'skipped');
    let marker = null;
    if (anyOk) {
      const m = writeToolRootMarker(state.sourceRoot || resolveSourceRoot());
      ensureSourceConfig(state.sourceRoot || resolveSourceRoot());
      marker = m.ok ? m.path : '';
    }
    // RC39：每个成功 / 跳过的目标部署后，顺带 best-effort 清理该目录里本软件自己的旧 .bak-* 与遗留临时文件。
    const cleanup = [];
    for (const t of selected) {
      const r = results.find(x => x && x.id === t.id);
      if (!r || (r.status !== 'ok' && r.status !== 'skipped')) continue;
      try {
        const c = cleanupLegacyBackups(t.targetDir);
        const staleTemps = cleanupStaleDeployTemps(t.targetDir);
        if (c.removed.length || c.failed.length || staleTemps.length) {
          cleanup.push({ id: t.id, targetDir: t.targetDir, removed: c.removed, failed: c.failed, staleTemps });
        }
      } catch (e) {}
    }
    const failed = results.filter(r => r.status !== 'ok' && r.status !== 'skipped' && r.status !== 'cancelled');
    const out = Object.assign({
      ok: results.every(r => r.status === 'ok' || r.status === 'skipped'),
      results,
      markerPath: marker,
      cleanup,
      error: failed.length ? ('部分目标部署失败（' + failed.length + ' 个），请查看下方原因') : '',
      state: getPluginState(true)
    }, extra || {});
    return out;
  };

  if (needsElevation) {
    const stub = envValue('PST_PLUGIN_ELEVATION_STUB').trim();
    onProgress({ phase: 'elevate', done: 0, total: selected.length, label: '正在请求管理员权限…' });
    if (stub === 'cancel') {
      const results = cancelledResults(selected, '已取消，未做任何修改');
      onProgress({ phase: 'done', done: 0, total: selected.length, results });
      return finish(results, { cancelled: true, error: '已取消，未做任何修改' });
    }
    if (stub === 'fail' || stub === 'deny') {
      const results = selected.map(t => resultFor(t, { status: 'error', message: '管理员授权失败，未做任何修改' }));
      onProgress({ phase: 'done', done: 0, total: selected.length, results });
      return finish(results, { cancelled: false, error: '管理员授权失败，未做任何修改' });
    }
    // 仅测试重定向模式可用的提权成功桩：直接落到 override 临时树，不触发真实 UAC。
    if (stub === 'success' && getOverrideRoot()) {
      const results = selected.map(t => {
        let r;
        try { r = deployOneDirect(t); } catch (e) { r = { status: 'error', message: '部署失败：' + String(e && e.message || e) }; }
        return resultFor(t, r);
      });
      onProgress({ phase: 'done', done: results.length, total: selected.length, results });
      return finish(results, { elevatedStub: true });
    }

    const elevated = await runElevated(selected);
    if (elevated.status === 'cancelled') {
      const results = cancelledResults(selected, elevated.message);
      onProgress({ phase: 'done', done: 0, total: selected.length, results });
      return finish(results, { cancelled: true, error: elevated.message });
    }
    if (elevated.status === 'error') {
      const results = selected.map(t => resultFor(t, { status: 'error', message: elevated.message }));
      onProgress({ phase: 'done', done: 0, total: selected.length, results });
      return finish(results, { cancelled: false, error: elevated.message });
    }

    const byId = new Map(elevated.results.map(r => [r.id, r]));
    const results = selected.map(t => {
      const r = byId.get(t.id);
      if (!r) return resultFor(t, { status: 'error', message: '部署助手未返回该目标的结果' });
      return resultFor(t, {
        status: r.status,
        message: elevatedMessage(t, r),
        backupPath: r.backupPath,
        verified: r.verified
      });
    });
    onProgress({ phase: 'done', done: results.length, total: selected.length, results });
    return finish(results);
  }

  const results = [];
  onProgress({ phase: 'start', done: 0, total: selected.length, label: '开始部署' });
  selected.forEach((t, index) => {
    onProgress({
      phase: 'target',
      done: index,
      total: selected.length,
      id: t.id,
      label: t.appLabel + ' · ' + t.name
    });
    let r;
    try {
      r = deployOneDirect(t);
    } catch (e) {
      r = { status: 'error', message: '部署失败：' + String(e && e.message || e) };
    }
    results.push(resultFor(t, r));
    onProgress({ phase: 'progress', done: index + 1, total: selected.length, id: t.id, result: results[results.length - 1] });
  });
  onProgress({ phase: 'done', done: results.length, total: selected.length, results });
  return finish(results);
}

/* ------------------------------------------------------------------ */
/* 测试辅助（仅在 override 模式下可用）                                */
/* ------------------------------------------------------------------ */

function selfTest(payload) {
  if (!getOverrideRoot()) {
    return { ok: false, error: '路径自检仅在 PST_PLUGIN_TARGET_OVERRIDE 测试模式下可用' };
  }
  const { app, targetFile, allowedRoots } = payload || {};
  return validateTarget(app, targetFile, allowedRoots);
}

module.exports = {
  DEFS,
  getPluginState,
  invalidate,
  deployPlugins,
  validateTarget,
  selfTest,
  markerPath,
  resolveSourceRoot,
  helperScriptPath,
  cleanupLegacyBackups,
  cleanupStaleDeployTemps,
  isDeployInFlight,
  isLegacyBackupName,
  LEGACY_BACKUP_RE,
  DEPLOY_TEMP_STALE_MS
};
