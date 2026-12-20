'use strict';

/* software-icons.js — 读取本机已安装软件的真实图标（只读）。
 *
 * 设计：
 *   - 只扫描 Windows 常见安装根目录（Program Files / Program Files (x86) / 各盘符），
 *     命中固定可执行文件名后才调用 app.getFileIcon；
 *   - 结果缓存为 PNG data URL（48px，界面按 28px 显示，缩放下仍清晰）；
 *   - 找不到或读取失败时不返回图标，渲染层回退到随包 SVG，并在 fallbacks 里记录原因；
 *   - 本模块不写任何文件，也不读取项目目录。
 */

const fs = require('fs');
const path = require('path');

const APP_KEYS = ['AE', 'C4D', 'Blender', 'PR'];
const LABELS = {
  AE: 'After Effects',
  C4D: 'Cinema 4D',
  Blender: 'Blender',
  PR: 'Premiere Pro'
};

const cache = new Map();       // exePath -> { dataUrl, path, width, height, bytes }
const lastScan = { at: 0, result: null };
let inflightScan = null;       // 同一时刻只允许一次扫描：主窗口与悬浮球启动时都会请求图标
const SCAN_TTL_MS = 60 * 1000;

function exists(p) {
  try { return fs.existsSync(p); } catch (e) { return false; }
}

function listDirs(parent) {
  try {
    return fs.readdirSync(parent, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => path.join(parent, d.name));
  } catch (e) { return []; }
}

function driveRoots() {
  const roots = [];
  for (const letter of ['C', 'D', 'E', 'F', 'G', 'H']) {
    const root = letter + ':\\';
    try { if (fs.existsSync(root)) roots.push(root); } catch (e) {}
  }
  return roots;
}

function uniqueDirs(list) {
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (!item) continue;
    let key;
    try { key = path.resolve(item).toLowerCase(); } catch (e) { continue; }
    if (seen.has(key)) continue;
    seen.add(key);
    if (exists(item)) out.push(path.resolve(item));
  }
  return out;
}

function versionScore(name) {
  const tokens = String(name).match(/\d+(?:\.\d+)?/g) || [];
  let score = 0;
  for (const t of tokens) {
    const n = Number(t);
    if (!Number.isFinite(n)) continue;
    score = Math.max(score, n >= 1000 ? n : n * 10);
  }
  return score;
}

function sortNewestFirst(items) {
  return items.slice().sort((a, b) => versionScore(b.exe) - versionScore(a.exe));
}

/* 各软件的安装目录候选。返回 [{ app, dir, exe }]，按版本从新到旧。 */
function collectInstalls() {
  const programRoots = [];
  for (const env of ['ProgramFiles', 'ProgramFiles(x86)']) {
    if (process.env[env]) programRoots.push(process.env[env]);
  }
  for (const drive of driveRoots()) {
    programRoots.push(path.join(drive, 'Program Files'));
    programRoots.push(path.join(drive, 'Program Files (x86)'));
  }
  if (process.env.LOCALAPPDATA) {
    programRoots.push(path.join(process.env.LOCALAPPDATA, 'Programs'));
  }
  const roots = uniqueDirs(programRoots);

  const found = { AE: [], C4D: [], Blender: [], PR: [] };

  const pushIf = (app, dir, exeName) => {
    const exe = path.join(dir, exeName);
    if (exists(exe)) found[app].push({ app, dir, exe });
  };

  for (const root of roots) {
    // Adobe：<root>\Adobe\Adobe After Effects 2026 与 <root>\Adobe After Effects 2026
    const adobeDirs = [];
    const adobeRoot = path.join(root, 'Adobe');
    if (exists(adobeRoot)) adobeDirs.push(...listDirs(adobeRoot));
    adobeDirs.push(...listDirs(root));
    for (const dir of adobeDirs) {
      const name = path.basename(dir);
      if (/^Adobe After Effects/i.test(name)) pushIf('AE', path.join(dir, 'Support Files'), 'AfterFX.exe');
      if (/^Adobe Premiere Pro/i.test(name)) pushIf('PR', dir, 'Adobe Premiere Pro.exe');
    }

    // Maxon Cinema 4D：<root>\Maxon Cinema 4D 2026 与 <root>\Maxon\Cinema 4D 2026
    const maxonDirs = [];
    if (exists(path.join(root, 'Maxon'))) maxonDirs.push(...listDirs(path.join(root, 'Maxon')));
    maxonDirs.push(...listDirs(root));
    for (const dir of maxonDirs) {
      if (!/(^Maxon\s+)?Cinema 4D/i.test(path.basename(dir))) continue;
      pushIf('C4D', dir, 'Cinema 4D.exe');
    }

    // Blender：<root>\Blender Foundation\Blender 5.2、<root>\Blender 5.2、<root>\Blender Foundation
    const blenderDirs = [];
    if (exists(path.join(root, 'Blender Foundation'))) {
      const bf = path.join(root, 'Blender Foundation');
      blenderDirs.push(...listDirs(bf));
      blenderDirs.push(bf);
    }
    blenderDirs.push(...listDirs(root));
    for (const dir of blenderDirs) {
      const name = path.basename(dir);
      if (!/^Blender/i.test(name)) continue;
      pushIf('Blender', dir, 'blender.exe');
      for (const sub of listDirs(dir)) {
        if (/^\d+\.\d+$/.test(path.basename(sub))) pushIf('Blender', sub, 'blender.exe');
      }
    }
  }

  // 去重并按版本从新到旧
  const out = {};
  for (const app of APP_KEYS) {
    const seen = new Set();
    const items = [];
    for (const item of found[app]) {
      const key = item.exe.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
    out[app] = sortNewestFirst(items);
  }
  return out;
}

async function iconFor(app, exe, stat) {
  const key = exe.toLowerCase() + '|' + stat.size + '|' + Math.round(stat.mtimeMs);
  if (cache.has(key)) return cache.get(key);
  const { app: electronApp } = require('electron');
  const image = await electronApp.getFileIcon(exe, { size: 'large' });
  if (!image || (typeof image.isEmpty === 'function' && image.isEmpty())) {
    throw new Error('系统返回空图标');
  }
  const size = typeof image.getSize === 'function' ? image.getSize() : { width: 0, height: 0 };
  if (!size.width || !size.height) throw new Error('图标尺寸为 0');
  /* Windows 对没有图标资源的 exe 只返回 32×32 的通用程序图标；
     app.getFileIcon({ size: 'large' }) 对真实图标返回 48×48。
     C4D 2026 的 exe 属于前者，尺寸不足时交给随包 SVG；其他软件保留
     系统真实图标（有的软件只内嵌 32×32 的小图标，不能一概拒绝）。 */
  if (app === 'C4D' && (size.width < 48 || size.height < 48)) {
    throw new Error('C4D 只返回 ' + size.width + '×' + size.height + ' 通用图标，改用随包图标');
  }
  const png = image.toPNG();
  if (!png || png.length < 64) throw new Error('图标 PNG 数据为空');
  const rec = {
    dataUrl: 'data:image/png;base64,' + png.toString('base64'),
    path: exe,
    width: size.width,
    height: size.height,
    bytes: png.length
  };
  cache.set(key, rec);
  return rec;
}

/* 读取四个软件的真实图标。force=true 时忽略 60 秒扫描缓存（图标缓存仍按 exe 复用）。
 * 并发调用共享同一次扫描：主窗口与悬浮球窗口启动时都会读取图标，分别扫描会重复调用
 * app.getFileIcon（系统 Shell 图标提取），既拖慢首屏，也会让未完成的原生调用延续到进程退出阶段。 */
async function getSoftwareIcons(opts) {
  opts = opts || {};
  const force = !!opts.force;
  if (!force && lastScan.result && Date.now() - lastScan.at < SCAN_TTL_MS) return lastScan.result;
  if (inflightScan) return await inflightScan;
  const run = scanSoftwareIcons();
  inflightScan = run;
  try {
    return await run;
  } finally {
    if (inflightScan === run) inflightScan = null;
  }
}

/* 等待正在进行的图标扫描结束（当前没有扫描时立即完成），供退出前收尾使用。 */
function whenIdle() {
  if (!inflightScan) return Promise.resolve();
  return inflightScan.then(function () {}, function () {});
}

async function scanSoftwareIcons() {
  const installs = collectInstalls();
  const icons = {};
  const sources = {};
  const fallbacks = [];
  const scannedAt = new Date().toISOString();

  for (const app of APP_KEYS) {
    const list = installs[app] || [];
    if (!list.length) {
      fallbacks.push({ app, label: LABELS[app], reason: '未找到本机安装路径', fallback: 'bundled-svg' });
      continue;
    }
    const chosen = list[0];
    sources[app] = { label: LABELS[app], exe: chosen.exe, installDir: chosen.dir, candidates: list.length };
    try {
      const stat = fs.statSync(chosen.exe);
      const rec = await iconFor(app, chosen.exe, stat);
      icons[app] = rec;
    } catch (e) {
      fallbacks.push({
        app,
        label: LABELS[app],
        exe: chosen.exe,
        reason: String(e && e.message || e),
        fallback: 'bundled-svg'
      });
    }
  }

  const result = {
    ok: true,
    icons,
    sources,
    fallbacks,
    apps: APP_KEYS.map(app => ({
      app,
      label: LABELS[app],
      native: !!icons[app],
      exe: sources[app] ? sources[app].exe : '',
      installDir: sources[app] ? sources[app].installDir : ''
    })),
    scannedAt
  };
  lastScan.at = Date.now();
  lastScan.result = result;
  return result;
}

module.exports = { APP_KEYS, LABELS, getSoftwareIcons, whenIdle, collectInstalls };
