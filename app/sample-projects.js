'use strict';

/* sample-projects.js — 内置示例项目的定位与「一键加载」。
 *
 * 源目录：
 *   - 打包后：process.resourcesPath/demo-projects（electron-builder extraResources）
 *   - 开发期：仓库根目录 demo-projects/
 *   - 测试可用 PST_DEMO_SRC 覆盖
 *
 * 复制目标（按顺序回退，规则见 v3.0 RC4）：
 *   1) PST_DEMO_DEST（仅自动化测试使用，避免写入真实目录）
 *   2) 安装目录\DemoProjects（安装目录可写时）
 *   3) D:\ProjectSpecTool\DemoProjects（安装目录不可写、D 盘存在时）
 *   4) userData\demo-projects（最后兜底，用户目录始终可写）
 * 绝不写入 Program Files / Windows 等受保护目录。
 * 目标已存在时默认不覆盖，由界面询问后再以 overwrite:true 调用。
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const PROJECT_RE = /^P(\d+)_(\d{8})_(.+)$/;

function isInsideOrEqual(parent, child) {
  const p = path.resolve(parent);
  const c = path.resolve(child);
  const pl = p.toLowerCase();
  const cl = c.toLowerCase();
  return cl === pl || cl.startsWith(pl.endsWith(path.sep) ? pl : pl + path.sep);
}

function isForbiddenDir(dir) {
  const d = path.resolve(dir).toLowerCase().replace(/\//g, '\\');
  return /\\program files( \(x86\))?(\\|$)/.test(d) || /\\windows(\\|$)/.test(d);
}

function demoSourceDir() {
  const candidates = [];
  const explicit = String(process.env.PST_DEMO_SRC || '').trim();
  if (explicit) candidates.push(path.resolve(explicit));
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'demo-projects'));
  candidates.push(path.resolve(__dirname, '..', 'demo-projects'));
  candidates.push(path.join(__dirname, 'demo-projects'));

  const probe = p => {
    try { return fs.existsSync(p) && fs.statSync(p).isDirectory(); } catch (e) { return false; }
  };
  for (const c of candidates) {
    if (c && probe(c)) return c;
  }
  return candidates[candidates.length - 1] || '';
}

function installDir() {
  // 仅截图演示可指定模拟安装目录；正常运行始终使用真实 exe 所在目录。
  const override = String(process.env.PST_INSTALL_DIR_OVERRIDE || '').trim();
  if (override) return path.resolve(override);
  try { return path.dirname(app.getPath('exe')); } catch (e) { return ''; }
}

// 真实写入探测：Windows 上 access(W_OK) 对 Program Files 不一定可靠。
function canWriteDir(dir) {
  if (!dir) return false;
  let probe = '';
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    probe = path.join(dir, '.pst-write-probe-' + process.pid + '-' + Date.now());
    fs.writeFileSync(probe, 'pst');
    fs.unlinkSync(probe);
    return true;
  } catch (e) {
    try { if (probe) fs.unlinkSync(probe); } catch (_) {}
    return false;
  }
}

/* 加载示例后按「今天 / 昨天 / 本周 / 更早」重新计算 mtime，
 * 保证无论哪一天安装，都能在界面上看到四个时间分组。
 * 分组定义写在 demo-projects/.demo_times.json（由生成脚本产出）。 */
function freshenDemoTimes(targetDir) {
  let manifest = null;
  try {
    const raw = fs.readFileSync(path.join(targetDir, '.demo_times.json'), 'utf8');
    manifest = JSON.parse(raw);
  } catch (e) { return; }
  if (!manifest || !Array.isArray(manifest.projects)) return;

  const now = new Date();
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
  const monday = new Date(startToday);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

  function baseFor(bucket, hour, minute) {
    const d = new Date(now);
    if (bucket === 'today') {
      d.setHours(hour, minute, 0, 0);
      if (d.getTime() > now.getTime()) {
        // 凌晨安装时示例时间可能还没到，压到「今天 00:00 ~ 1 分钟前」，
        // 不能减 1 小时跨到昨天，否则四个时间分组会少一组。
        d.setTime(Math.max(startToday.getTime(), now.getTime() - 60000));
      }
      return d;
    }
    if (bucket === 'yesterday') {
      d.setDate(d.getDate() - 1); d.setHours(hour, minute, 0, 0); return d;
    }
    if (bucket === 'week') {
      const w = new Date(monday);
      w.setDate(w.getDate() + 1); w.setHours(hour, minute, 0, 0);
      if (w.getTime() >= startToday.getTime()) {
        // 周一/周二安装时「本周」与今天重叠，退到最近 2 天前
        w.setTime(now.getTime() - 2 * 86400000);
        w.setHours(hour, minute, 0, 0);
      }
      return w;
    }
    d.setDate(d.getDate() - (Number(manifest.olderDays) || 30));
    d.setHours(hour, minute, 0, 0);
    return d;
  }

  function pad(n) { return String(n).padStart(2, '0'); }
  function stamp(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  for (const p of manifest.projects) {
    const root = path.join(targetDir, p.name);
    if (!fs.existsSync(root)) continue;
    const base = baseFor(p.bucket, p.hour == null ? 10 : p.hour, p.minute == null ? 0 : p.minute);
    if (p.bucket === 'older' && p.offsetDays) {
      base.setDate(base.getDate() - (Number(p.offsetDays) - (Number(manifest.olderDays) || 30)));
    }
    // 备注 updatedAt 与文件时间保持一致
    try {
      const notesPath = path.join(root, '.project_notes.json');
      const notes = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
      if (notes && Array.isArray(notes.items)) {
        for (const it of notes.items) it.updatedAt = stamp(base);
        fs.writeFileSync(notesPath, JSON.stringify(notes, null, 2) + '\n', 'utf8');
      }
    } catch (e) {}
    let i = 0;
    (function walk(dir) {
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) { walk(full); continue; }
        const t = new Date(base.getTime() + (i++ % 40) * 60000);
        try { fs.utimesSync(full, t, t); } catch (e) {}
      }
    })(root);
    try { fs.utimesSync(root, base, base); } catch (e) {}
  }
}

function demoDestInfo() {
  const explicit = String(process.env.PST_DEMO_DEST || '').trim();
  if (explicit) {
    const dir = path.resolve(explicit);
    return { dir, source: 'override', sourceLabel: '测试重定向目录（PST_DEMO_DEST）', installDir: installDir() };
  }
  const inst = installDir();
  const installTarget = inst ? path.join(inst, 'DemoProjects') : '';
  if (installTarget && canWriteDir(inst)) {
    return { dir: installTarget, source: 'install', sourceLabel: '安装目录可写', installDir: inst };
  }
  let dDrive = false;
  try { dDrive = fs.existsSync('D:\\'); } catch (e) { dDrive = false; }
  if (dDrive) {
    return { dir: 'D:\\ProjectSpecTool\\DemoProjects', source: 'd-drive', sourceLabel: '安装目录不可写，回退 D 盘', installDir: inst };
  }
  return { dir: path.join(app.getPath('userData'), 'demo-projects'), source: 'userdata', sourceLabel: '安装目录与 D 盘均不可用，回退用户目录', installDir: inst };
}

function demoDestDir() {
  return demoDestInfo().dir;
}

function allowedDemoDest(dir) {
  const target = path.resolve(dir);
  const allowed = [];
  const explicit = String(process.env.PST_DEMO_DEST || '').trim();
  if (explicit) allowed.push(path.resolve(explicit));
  const inst = installDir();
  if (inst) allowed.push(path.join(inst, 'DemoProjects'));
  allowed.push('D:\\ProjectSpecTool\\DemoProjects');
  try { allowed.push(path.join(app.getPath('userData'), 'demo-projects')); } catch (e) {}
  try { allowed.push(path.join(app.getPath('documents'), 'demo-projects')); } catch (e) {}
  return allowed.some(a => isInsideOrEqual(a, target)) && !isForbiddenDir(target);
}


function listProjectDirs(dir) {
  if (!dir) return [];
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; }
  return entries
    .filter(ent => ent.isDirectory() && PROJECT_RE.test(ent.name))
    .map(ent => ent.name)
    .sort();
}

function dirSize(dir) {
  let total = 0;
  (function walk(d) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else { try { total += fs.statSync(full).size; } catch (e) {} }
    }
  })(dir);
  return total;
}

function getDemoInfo() {
  const sourceDir = demoSourceDir();
  const dest = demoDestInfo();
  const targetDir = dest.dir;
  const sourceProjects = listProjectDirs(sourceDir);
  const targetProjects = listProjectDirs(targetDir);
  let targetExists = false;
  try { targetExists = fs.existsSync(targetDir) && fs.statSync(targetDir).isDirectory(); } catch (e) {}
  return {
    sourceDir,
    sourceExists: !!sourceDir && fs.existsSync(sourceDir),
    sourceProjects,
    sourceCount: sourceProjects.length,
    targetDir,
    destSource: dest.source,
    destLabel: dest.sourceLabel,
    installDir: dest.installDir,
    targetExists,
    targetProjects,
    targetCount: targetProjects.length,
    targetSize: targetExists ? dirSize(targetDir) : 0
  };
}

/* 把内置示例复制到 demoDestDir()。
 * overwrite=false 且目标已有内容时返回 exists:true，界面确认后再覆盖。 */
function loadSampleProjects(opts) {
  const overwrite = !!(opts && opts.overwrite);
  const sourceDir = demoSourceDir();
  const targetDir = demoDestDir();

  if (!sourceDir || !fs.existsSync(sourceDir)) {
    return { ok: false, error: '未找到内置示例项目，安装包可能不完整' };
  }

  // 写路径白名单：安装目录\DemoProjects / D:\ProjectSpecTool\DemoProjects /
  // userData\demo-projects / PST_DEMO_DEST 测试目录。
  if (!allowedDemoDest(targetDir)) {
    return { ok: false, error: '拒绝写入非示例目录：' + targetDir };
  }

  const sourceProjects = listProjectDirs(sourceDir);
  if (!sourceProjects.length) return { ok: false, error: '内置示例目录中没有符合命名规则的项目' };

  let existing = [];
  try {
    existing = fs.existsSync(targetDir) ? fs.readdirSync(targetDir) : [];
  } catch (e) {
    return { ok: false, error: '无法读取示例目标目录：' + (e && e.message || e) };
  }
  if (existing.length > 0 && !overwrite) {
    return {
      ok: false,
      exists: true,
      error: '示例项目已存在',
      targetDir,
      projects: listProjectDirs(targetDir)
    };
  }

  try {
    if (existing.length > 0) fs.rmSync(targetDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    fs.cpSync(sourceDir, targetDir, { recursive: true, force: true });
    freshenDemoTimes(targetDir);
  } catch (e) {
    return { ok: false, error: '复制示例项目失败：' + (e && e.message || e) };
  }

  const projects = listProjectDirs(targetDir);
  if (projects.length !== sourceProjects.length) {
    return {
      ok: false,
      error: '示例项目复制不完整：期望 ' + sourceProjects.length + ' 个，实际 ' + projects.length + ' 个',
      targetDir,
      projects
    };
  }

  return {
    ok: true,
    targetDir,
    projects,
    count: projects.length,
    size: dirSize(targetDir)
  };
}

module.exports = { demoSourceDir, demoDestDir, demoDestInfo, getDemoInfo, loadSampleProjects, listProjectDirs, freshenDemoTimes };
