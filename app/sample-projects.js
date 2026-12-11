'use strict';

/* sample-projects.js — 内置示例项目的定位与「一键加载」。
 *
 * 源目录：
 *   - 打包后：process.resourcesPath/demo-projects（electron-builder extraResources）
 *   - 开发期：仓库根目录 demo-projects/
 *   - 测试可用 PST_DEMO_SRC 覆盖
 *
 * 复制目标：userData/demo-projects（用户可写），绝不写入 Program Files 等程序目录。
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

function demoDestDir() {
  return path.join(app.getPath('userData'), 'demo-projects');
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
  const targetDir = demoDestDir();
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
    targetExists,
    targetProjects,
    targetCount: targetProjects.length,
    targetSize: targetExists ? dirSize(targetDir) : 0
  };
}

/* 把内置示例复制到 userData/demo-projects。
 * overwrite=false 且目标已有内容时返回 exists:true，界面确认后再覆盖。 */
function loadSampleProjects(opts) {
  const overwrite = !!(opts && opts.overwrite);
  const sourceDir = demoSourceDir();
  const targetDir = demoDestDir();

  if (!sourceDir || !fs.existsSync(sourceDir)) {
    return { ok: false, error: '未找到内置示例项目，安装包可能不完整' };
  }

  // 写路径白名单：仅允许 userData / Documents 下的 demo-projects。
  const userData = app.getPath('userData');
  const documents = app.getPath('documents');
  const allowed = isInsideOrEqual(userData, targetDir) || isInsideOrEqual(documents, targetDir);
  if (!allowed || isForbiddenDir(targetDir) || path.basename(targetDir).toLowerCase() !== 'demo-projects') {
    return { ok: false, error: '拒绝写入非用户目录：' + targetDir };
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

module.exports = { demoSourceDir, demoDestDir, getDemoInfo, loadSampleProjects, listProjectDirs };
