'use strict';
/* 路径规范化与包含判断（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const ledgerCore = require('../ledger-core');

function createPaths(ctx) {
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    isTestMode, testWriteRoot, loadConfig,
  } = ctx.lazy;

  function relPath(root, full) {
    const r = path.resolve(root);
    const f = path.resolve(full);
    if (f === r) return '';
    if (f.startsWith(r + path.sep)) return f.slice(r.length + 1);
    return f;
  }

  // 产出备注：key 为相对 projectsRoot 的路径（项目目录移动后仍能命中），值限制 500 字。
  function outputNoteKeyNorm(k) {
    return String(k || '').replace(/\//g, '\\').toLowerCase();
  }
  function outputNoteRelKey(root, fullPath) {
    if (!root || !fullPath) return '';
    const rel = path.relative(path.resolve(root), path.resolve(fullPath));
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return '';
    return rel.replace(/\//g, '\\');
  }

  // Windows 路径大小写不敏感，比较前统一小写。
  function isInsideOrEqual(parent, child) {
    const p = path.resolve(parent);
    const c = path.resolve(child);
    const pl = p.toLowerCase();
    const cl = c.toLowerCase();
    return cl === pl || cl.startsWith(pl.endsWith(path.sep) ? pl : pl + path.sep);
  }

  /* 仅供接口服务在一次同步调用内放行已核验的根外项目。 */
  let grantedProject = '';
  function withGrantedProject(project, fn) {
    const prev = grantedProject;
    grantedProject = project ? path.resolve(project).toLowerCase() : '';
    try { return fn(); } finally { grantedProject = prev; }
  }

  function assertProjectPath(projectPath) {
    if (grantedProject && projectPath && path.resolve(projectPath).toLowerCase() === grantedProject) {
      const project = path.resolve(projectPath);
      if (isTestMode() && !(testWriteRoot() && isInsideOrEqual(testWriteRoot(), project))) return { ok: false, error: '测试模式：拒绝写入测试根目录之外' };
      let st = null;
      try { st = fs.statSync(project); } catch (e) { return { ok: false, error: '项目文件夹不存在' }; }
      return st.isDirectory() ? { ok: true, project } : { ok: false, error: '项目路径不是文件夹' };
    }
    const cfg = loadConfig();
    const root = cfg.projectsRoot;
    if (!root || !fs.existsSync(root)) return { ok: false, error: '项目根目录不存在，请先在设置里选择项目根目录' };
    if (!projectPath) return { ok: false, error: '缺少项目路径' };
    const project = path.resolve(projectPath);
    if (!isInsideOrEqual(root, project) || path.resolve(root).toLowerCase() === project.toLowerCase()) {
      return { ok: false, error: '拒绝越界操作：项目不在当前项目根目录内' };
    }
    // 测试模式统一防线：标记 / 备注 / 产出备注 / 改名 / 详情等所有调用点都经过这里。
    // 即使测试 userData 的 config 指向真实根或测试根之外的目录，也一律拒绝，绝不落盘。
    if (isTestMode() && !(testWriteRoot() && isInsideOrEqual(testWriteRoot(), project))) {
      return {
        ok: false,
        error: '测试模式：拒绝写入测试根目录之外' + (testWriteRoot() ? '（' + project + '）' : '（未设置 PST_TEST_ROOT / PST_E2E_ROOT）')
      };
    }
    let st = null;
    try { st = fs.statSync(project); } catch (e) { return { ok: false, error: '项目文件夹不存在' }; }
    if (!st.isDirectory()) return { ok: false, error: '项目路径不是文件夹' };
    return { ok: true, project };
  }

  function resolveFileInProject(project, relPath) {
    if (!relPath || typeof relPath !== 'string') return null;
    const full = path.resolve(project, relPath.replace(/\//g, path.sep));
    if (!isInsideOrEqual(project, full) || full.toLowerCase() === project.toLowerCase()) return null;
    return full;
  }

  function notesFilePath(projectPath) {
    return path.join(projectPath, '.project_notes.json');
  }

  function ledgerFilePath(projectPath) {
    return path.join(projectPath, ledgerCore.LEDGER_FILE);
  }


  function sameRelPath(a, b) {
    const na = String(a || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
    const nb = String(b || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
    return na === nb;
  }

  return {
    relPath, outputNoteKeyNorm, outputNoteRelKey, isInsideOrEqual, assertProjectPath, withGrantedProject,
    resolveFileInProject, notesFilePath, ledgerFilePath, sameRelPath,
  };
}

module.exports = { createPaths };
