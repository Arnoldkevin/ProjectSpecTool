'use strict';
/* 示例目录的安全替换与旧位置迁移。路径和配置读写由调用方注入。 */
const fs = require('fs');
const path = require('path');

const KEEP_BACKUPS = 2;
const LEGACY_NAME = 'demo-projects-legacy';
const MARKER = 'demo-migration.json';

const norm = (p) => path.resolve(p).toLowerCase();
function inside(parent, child) {
  const p = norm(parent), c = norm(child);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}
function nonEmpty(dir) {
  try { return fs.readdirSync(dir).length > 0; } catch (e) { return false; }
}
function stamp(ms) {
  const d = new Date(ms == null ? Date.now() : ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
/* 同一秒内多次操作时顺延时间戳，保证按名称排序即时间顺序。 */
function uniqueDir(prefix) {
  const parent = path.dirname(prefix), base = path.basename(prefix);
  const taken = fs.existsSync(parent) ? fs.readdirSync(parent).filter((n) => n.startsWith(base)).sort() : [];
  let t = Date.now();
  const m = taken.length && /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(taken[taken.length - 1].slice(base.length));
  if (m) t = Math.max(t, new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() + 1000);
  return prefix + stamp(t);
}

/* 把旧目录改名为备份后执行 fill；失败则恢复旧目录。返回备份目录（没有旧内容时为空）。 */
function replaceDir(target, fill) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let backup = '';
  if (nonEmpty(target)) {
    backup = uniqueDir(target + '.bak-');
    fs.renameSync(target, backup);
  }
  try { fill(); }
  catch (e) {
    fs.rmSync(target, { recursive: true, force: true });
    if (backup) fs.renameSync(backup, target);
    throw e;
  }
  if (backup) {
    const base = path.basename(target) + '.bak-';
    const all = fs.readdirSync(path.dirname(target)).filter((n) => n.startsWith(base) && /^\d{8}-\d{6}$/.test(n.slice(base.length))).sort();
    for (const n of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) {
      try { fs.rmSync(path.join(path.dirname(target), n), { recursive: true, force: true }); } catch (e) { /* 下次再清理 */ }
    }
  }
  return backup;
}

function measure(dir) {
  const out = { files: 0, bytes: 0 };
  (function walk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else { out.files++; out.bytes += fs.lstatSync(full).size; }
    }
  })(dir);
  return out;
}

function readOrigin(file) {
  try {
    const buf = fs.readFileSync(file);
    const s = (buf[0] === 0xff && buf[1] === 0xfe) ? buf.toString('utf16le').slice(1) : buf.toString('utf8');
    return s.replace(/\0/g, '').trim();
  } catch (e) { return ''; }
}

/* opts: {installDir, userData, readConfig, updateConfig, copy?} */
function migrateLegacyDemo(opts) {
  const ud = opts.userData;
  const dest = path.join(ud, 'demo-projects');
  const oldDir = opts.installDir ? path.join(opts.installDir, 'DemoProjects') : '';
  const copy = opts.copy || ((s, d) => fs.cpSync(s, d, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false }));
  const pickTarget = () => {
    if (nonEmpty(dest)) return uniqueDir(path.join(ud, LEGACY_NAME + '-'));
    if (fs.existsSync(dest)) fs.rmdirSync(dest);
    return dest;
  };
  const rewrite = (from, to) => {
    const hit = (v) => typeof v === 'string' && v && inside(from, v);
    const cfg = opts.readConfig();
    if (!hit(cfg.projectsRoot) && !hit(cfg.lastProjectPath)) return;
    opts.updateConfig((c) => {
      for (const k of ['projectsRoot', 'lastProjectPath']) if (hit(c[k])) c[k] = path.join(to, path.relative(from, c[k]));
    });
  };
  let result = { ok: true, migrated: false, target: '' };
  try {
    // 1. 安装器在卸载旧版前移出来的目录
    const moved = path.join(ud, LEGACY_NAME);
    if (nonEmpty(moved)) {
      opts.readConfig(); // 配置不可用时提前失败，不移动目录
      const from = readOrigin(moved + '.origin') || oldDir;
      const to = pickTarget();
      fs.renameSync(moved, to);
      try { if (from) rewrite(from, to); }
      catch (e) { fs.renameSync(to, moved); throw e; }
      fs.rmSync(moved + '.origin', { force: true });
      result = { ok: true, migrated: true, target: to };
    }
    // 2. 仍留在安装目录里的旧目录
    if (oldDir && nonEmpty(oldDir) && !inside(opts.installDir, ud)) {
      const markerFile = path.join(ud, MARKER);
      let marker = null;
      try { marker = JSON.parse(fs.readFileSync(markerFile, 'utf8')); } catch (e) {}
      const before = measure(oldDir);
      const sig = before.files + ':' + before.bytes;
      if (marker && marker.from === norm(oldDir) && marker.sig === sig) {
        if (fs.existsSync(marker.to)) rewrite(oldDir, marker.to);
        return result;
      }
      opts.readConfig();
      fs.mkdirSync(ud, { recursive: true });
      const to = pickTarget();
      try {
        copy(oldDir, to);
        const after = measure(to);
        if (after.files !== before.files || after.bytes !== before.bytes) throw new Error('复制后的文件数或大小不一致');
        rewrite(oldDir, to);
      } catch (e) {
        fs.rmSync(to, { recursive: true, force: true });
        throw e;
      }
      // 旧目录留在原处，记下已迁移，避免每次启动重复复制
      fs.writeFileSync(markerFile, JSON.stringify({ from: norm(oldDir), to, sig }));
      result = { ok: true, migrated: true, target: to };
    }
    return result;
  } catch (e) {
    return { ok: false, migrated: false, error: '迁移旧示例目录失败：' + (e && e.message || e) };
  }
}

module.exports = { replaceDir, migrateLegacyDemo, measure };
