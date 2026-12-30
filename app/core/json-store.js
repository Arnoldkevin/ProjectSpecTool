'use strict';
/* JSON 安全存储：区分缺失 / 损坏 / 不可读，原子写入，目录锁，自动备份。
 * 锁协议与备份目录命名需与 ae/项目规范助手.jsx 保持一致。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RETRYABLE = ['EBUSY', 'EPERM', 'EACCES'];
const BACKUP_RE = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})(\.guard)?\.json$/;
const DAY_MS = 24 * 3600 * 1000;
const noopLog = { debug() {}, info() {}, warn() {}, error() {} };

const sleepCell = new Int32Array(new SharedArrayBuffer(4));
function sleepSync(ms) { if (ms > 0) Atomics.wait(sleepCell, 0, 0, ms); }

function hashOf(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }

/* FNV-1a 32 位，按 UTF-16 码元计算，便于 ExtendScript 复现。 */
function shortKey(p) {
  const s = String(p).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function stamp(ms) {
  const d = new Date(ms);
  const p = (n, w) => String(n).padStart(w || 2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
}
function stampMs(name) {
  const m = BACKUP_RE.exec(name);
  if (!m) return 0;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]).getTime();
}

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasItemsArray = (v) => isPlainObject(v) && (v.items === undefined || Array.isArray(v.items));

function parseTolerant(text) {
  try { return JSON.parse(text); }
  catch (e) {
    // 容错：Windows 路径常写成单反斜杠
    return JSON.parse(text.replace(/\\([^"\\/bfnrtu])/g, '\\\\$1'));
  }
}

function createJsonStore(options) {
  const o = options || {};
  const backupRoot = o.backupRoot || '';
  const log = o.logger || noopLog;
  const now = o.now || Date.now;
  const sleep = o.sleep || sleepSync;
  const rename = o.rename || fs.renameSync;
  const readFile = o.readFile || fs.readFileSync;
  const lockWaitMs = o.lockWaitMs != null ? o.lockWaitMs : 1500;
  const staleMs = o.staleMs || 15000;
  const keepRecent = o.keepRecent || 20;
  const keepDays = o.keepDays || 30;
  const owner = o.owner || 'desktop';
  const held = new Set();
  const corruptSeen = new Set();

  function readRaw(file) {
    for (let i = 0; ; i++) {
      try { return { buf: readFile(file) }; }
      catch (e) {
        if (e && RETRYABLE.includes(e.code) && i < 3) { sleep(50); continue; }
        return { err: e };
      }
    }
  }

  function decode(buf, validate) {
    const raw = buf.toString('utf8');
    const hadBom = raw.charCodeAt(0) === 0xfeff;
    const text = hadBom ? raw.slice(1) : raw;
    const base = { data: null, raw, hash: hashOf(buf), hadBom, error: '' };
    if (!text.trim()) return Object.assign(base, { status: 'corrupt', error: '文件为空' });
    let data;
    try { data = parseTolerant(text); }
    catch (e) { return Object.assign(base, { status: 'corrupt', error: '不是合法 JSON' }); }
    if (validate && !validate(data)) return Object.assign(base, { status: 'corrupt', invalid: true, error: '内容格式异常' });
    return Object.assign(base, { status: 'ok', data });
  }

  /* AE 端替换文件分两步，中途崩溃会留下 .bak-swap。 */
  function recoverSwap(file) {
    const swap = file + '.bak-swap';
    try {
      if (!fs.existsSync(file) && fs.existsSync(swap)) {
        fs.renameSync(swap, file);
        log.warn('store', '已从中断的替换中恢复文件', { detail: file });
      }
    } catch (e) { log.error('store', '恢复中断的替换失败', e); }
  }

  function readJson(file, opts) {
    const r = readRaw(file);
    if (r.err) {
      const missing = r.err.code === 'ENOENT';
      if (missing && !(opts && opts.noRecover) && fs.existsSync(file + '.bak-swap')) {
        if (withLock(file, () => { recoverSwap(file); return { ok: true }; }).ok) return readJson(file, Object.assign({}, opts, { noRecover: true }));
        return { status: 'unreadable', data: null, raw: '', hash: '', hadBom: false, error: '文件正在被替换' };
      }
      return { status: missing ? 'missing' : 'unreadable', data: null, raw: '', hash: '', hadBom: false, code: r.err.code, error: String(r.err.message || r.err) };
    }
    return decode(r.buf, opts && opts.validate);
  }

  function writeFileAtomic(file, data) {
    const tmp = path.join(path.dirname(file), '.' + path.basename(file) + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex'));
    let fd = null;
    try {
      fd = fs.openSync(tmp, 'wx');
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = null;
      const delays = [50, 100, 150, 250, 400];
      for (let i = 0; ; i++) {
        try { rename(tmp, file); break; }
        catch (e) {
          if (!e || !RETRYABLE.includes(e.code) || i >= delays.length) throw e;
          sleep(delays[i]);
        }
      }
    } catch (e) {
      if (fd != null) { try { fs.closeSync(fd); } catch (_) {} }
      try { fs.unlinkSync(tmp); } catch (_) {}
      throw e;
    }
  }

  /* ---------- 锁 ---------- */
  function withLock(file, fn) {
    const lock = path.resolve(file) + '.lock';
    const key = lock.toLowerCase();
    if (held.has(key)) return fn();
    const start = Date.now();
    let waited = 0;
    for (;;) {
      try { fs.mkdirSync(lock); break; }
      catch (e) {
        if (e.code !== 'EEXIST' && !RETRYABLE.includes(e.code)) return { ok: false, code: e.code || 'IO_ERROR', error: String(e.message || e) };
        if (e.code !== 'EEXIST' && !fs.existsSync(lock) && waited > 200) return { ok: false, code: e.code, error: String(e.message || e) };
        try {
          if (Date.now() - fs.statSync(lock).mtimeMs > staleMs) {
            fs.rmSync(lock, { recursive: true, force: true });
            log.warn('store', '清除残留文件锁', { detail: lock });
            continue;
          }
        } catch (_) { /* 锁刚被释放 */ }
        if (Math.max(waited, Date.now() - start) >= lockWaitMs) {
          log.warn('store', '等待文件锁超时', { detail: lock });
          return { ok: false, code: 'LOCKED', error: '文件正被其他程序写入，请稍后重试' };
        }
        sleep(25); waited += 25;
      }
    }
    held.add(key);
    try {
      try { fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ owner, pid: process.pid, at: Date.now() })); } catch (_) {}
      return fn();
    } finally {
      held.delete(key);
      try { fs.rmSync(lock, { recursive: true, force: true, maxRetries: 3 }); }
      catch (e) { log.warn('store', '释放文件锁失败', e); }
    }
  }

  /* ---------- 备份 ---------- */
  function backupDir(file, category) {
    const abs = path.resolve(file);
    const cat = category || 'misc';
    const dir = path.dirname(abs);
    const key = cat === 'notes' ? path.basename(dir) + '-' + shortKey(dir) : path.basename(abs).replace(/\.json$/i, '');
    return path.join(backupRoot, cat, key);
  }

  function ensureBackupDir(file, category) {
    const d = backupDir(file, category);
    fs.mkdirSync(d, { recursive: true });
    const origin = path.join(d, 'origin.json');
    if (!fs.existsSync(origin)) fs.writeFileSync(origin, JSON.stringify({ path: path.resolve(file) }, null, 2));
    return d;
  }

  function backupNames(d) {
    try { return fs.readdirSync(d).filter((n) => BACKUP_RE.test(n)).sort().reverse(); }
    catch (e) { return []; }
  }

  function listBackups(file, category) {
    if (!backupRoot) return [];
    const d = backupDir(file, category);
    return backupNames(d).map((n) => ({ id: n, path: path.join(d, n), at: stampMs(n), guarded: n.endsWith('.guard.json') }));
  }

  function rotate(d) {
    const names = backupNames(d).filter((n) => !n.endsWith('.guard.json'));
    const days = new Set();
    names.forEach((n, i) => {
      const day = n.slice(0, 8);
      const firstOfDay = !days.has(day);
      days.add(day);
      if (i < keepRecent) return;
      if (firstOfDay && now() - stampMs(n) <= keepDays * DAY_MS) return;
      try { fs.unlinkSync(path.join(d, n)); } catch (_) {}
    });
  }

  function uniqueName(d, suffix) {
    let t = now();
    const latest = backupNames(d)[0];
    if (latest && stampMs(latest) >= t) t = stampMs(latest) + 1;
    return stamp(t) + suffix;
  }

  /* 保存一份有效内容。opts: {minIntervalMs, force, guarded} */
  function backup(file, content, category, opts) {
    if (!backupRoot) return null;
    const b = opts || {};
    try {
      const d = ensureBackupDir(file, category);
      const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
      const latest = backupNames(d).find((n) => n.endsWith('.guard.json') === !!b.guarded);
      if (latest) {
        if (!b.force && b.minIntervalMs && now() - stampMs(latest) < b.minIntervalMs) return null;
        if (fs.readFileSync(path.join(d, latest)).equals(buf)) return latest;
      }
      const name = uniqueName(d, b.guarded ? '.guard.json' : '.json');
      writeFileAtomic(path.join(d, name), buf);
      if (!b.guarded) rotate(d);
      return name;
    } catch (e) {
      log.warn('store', '备份失败', e);
      return null;
    }
  }

  function keepCorrupt(file, category) {
    if (!backupRoot) return;
    try {
      const buf = fs.readFileSync(file);
      const h = hashOf(buf);
      if (corruptSeen.has(file + h)) return;
      corruptSeen.add(file + h);
      const d = ensureBackupDir(file, category);
      const olds = fs.readdirSync(d).filter((n) => n.endsWith('.corrupt')).sort();
      if (olds.some((n) => fs.readFileSync(path.join(d, n)).equals(buf))) return;
      fs.writeFileSync(path.join(d, stamp(now()) + '.corrupt'), buf);
      for (const n of olds.slice(0, Math.max(0, olds.length - 9))) fs.unlinkSync(path.join(d, n));
      log.error('store', '发现损坏的数据文件', { detail: file });
    } catch (e) { log.warn('store', '保留损坏文件副本失败', e); }
  }

  function refusal(file, r, opts) {
    const label = (opts && opts.label) || path.basename(file);
    if (r.status === 'corrupt') {
      keepCorrupt(file, opts && opts.category);
      return { ok: false, code: 'DATA_CORRUPT', error: r.invalid ? `${label} 内容格式异常，已停止写入` : `${label} 不是合法 JSON，为避免丢数据已停止写入` };
    }
    log.error('store', '无法读取数据文件', { code: r.code, detail: file });
    return { ok: false, code: 'UNREADABLE', error: `无法读取 ${label}：${r.error}` };
  }

  /* mutator(data, info) 原地修改 data；可返回 {abort: 结果} 放弃写入，或 {data: 新对象}。 */
  function updateJson(file, mutator, opts) {
    const op = opts || {};
    const validate = op.validate || isPlainObject;
    return withLock(file, () => {
      recoverSwap(file);
      for (let attempt = 0; attempt <= 3; attempt++) {
        const r = readJson(file, { validate, noRecover: true });
        if (r.status === 'corrupt' || r.status === 'unreadable') return refusal(file, r, op);
        const exists = r.status === 'ok';
        let data = exists ? r.data : (op.defaults ? op.defaults() : {});
        const before = op.forceBackupIf ? JSON.parse(JSON.stringify(data)) : null;
        const out = mutator(data, { exists }) || {};
        if (out.abort) return out.abort;
        if (out.data !== undefined) data = out.data;
        const text = (op.preserveBom && r.hadBom ? '\uFEFF' : '') + JSON.stringify(data, null, 2) + '\n';
        if (exists) {
          const force = op.forceBackupIf ? !!op.forceBackupIf(before, data) : false;
          backup(file, r.raw, op.category, { minIntervalMs: op.minBackupIntervalMs, force });
        }
        if (o.beforeCommit) o.beforeCommit(file, attempt);
        const again = readRaw(file);
        const againHash = again.err ? (again.err.code === 'ENOENT' ? '' : '!') : hashOf(again.buf);
        if (againHash !== r.hash) { log.info('store', '写入前发现外部修改，重试', { detail: file }); continue; }
        try { writeFileAtomic(file, text); }
        catch (e) {
          log.error('store', '写入数据文件失败', e);
          return { ok: false, code: e.code || 'IO_ERROR', writeFailed: true, error: `写入 ${op.label || path.basename(file)} 失败：${e.message || e}` };
        }
        return { ok: true, data, existed: exists, result: out.result };
      }
      return { ok: false, code: 'CONFLICT_BUSY', error: '文件正被其他程序频繁修改，请稍后重试' };
    });
  }

  function restoreBackup(file, backupId, opts) {
    const op = opts || {};
    const validate = op.validate || isPlainObject;
    if (!BACKUP_RE.test(String(backupId || ''))) return { ok: false, code: 'BAD_REQUEST', error: '备份编号无效' };
    const src = path.join(backupDir(file, op.category), backupId);
    const b = readJson(src, { validate, noRecover: true });
    if (b.status !== 'ok') return { ok: false, code: 'NOT_FOUND', error: '备份不存在或已损坏' };
    return withLock(file, () => {
      const cur = readJson(file, { validate, noRecover: true });
      if (cur.status === 'unreadable') return refusal(file, cur, op);
      if (cur.status === 'corrupt') keepCorrupt(file, op.category);
      if (cur.status === 'ok' && !backup(file, cur.raw, op.category, { force: true })) {
        return { ok: false, code: 'IO_ERROR', error: '无法备份当前内容，已取消恢复' };
      }
      try { writeFileAtomic(file, b.raw); }
      catch (e) { return { ok: false, code: e.code || 'IO_ERROR', error: '恢复失败：' + (e.message || e) }; }
      log.info('store', '已从备份恢复', { detail: file + ' <- ' + backupId });
      return { ok: true, data: b.data };
    });
  }

  return { readJson, updateJson, writeFileAtomic, withLock, listBackups, restoreBackup, backup, backupDir, keepCorrupt, refusal, recoverSwap };
}

module.exports = { createJsonStore, isPlainObject, hasItemsArray, shortKey, parseTolerant };
