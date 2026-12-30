'use strict';
/* 统一日志：<dir>/app.log，每行一条 JSON。日志自身的任何错误都被吞掉，不影响业务。 */
const fs = require('fs');
const path = require('path');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY_RE = /token|secret|password|passwd|authorization|cookie|^note$|^text$|baseNote|currentNote|appendNote/i;

function redactText(s) {
  return String(s)
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[redacted]')
    .replace(/((?:token|secret|password)["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, '$1[redacted]')
    .slice(0, 2000);
}

function sanitize(v, depth) {
  if (v == null || typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return redactText(v);
  if (v instanceof Error) return redactText(v.message || String(v));
  if (depth > 3) return '[…]';
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => sanitize(x, depth + 1));
  if (typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).slice(0, 30)) {
      out[k] = SECRET_KEY_RE.test(k) ? '[redacted]' : sanitize(v[k], depth + 1);
    }
    return out;
  }
  return redactText(v);
}

function createLogger(opts) {
  const o = opts || {};
  const dir = o.dir || '';
  const minLevel = LEVELS[o.level] || LEVELS.info;
  const maxBytes = o.maxBytes || 2 * 1024 * 1024;
  const keep = o.keep != null ? o.keep : 3;
  const windowMs = o.windowMs || 60000;
  const burst = o.burst || 5;
  const now = o.now || Date.now;
  const file = dir ? path.join(dir, 'app.log') : '';
  const limits = new Map();
  let ready = false;

  function rotateIfNeeded(incoming) {
    let size = 0;
    try { size = fs.statSync(file).size; } catch (e) { return; }
    if (size === 0 || size + incoming <= maxBytes) return;
    const hist = (i) => path.join(dir, 'app.' + i + '.log');
    try { fs.unlinkSync(hist(keep)); } catch (e) {}
    for (let i = keep - 1; i >= 1; i--) {
      try { fs.renameSync(hist(i), hist(i + 1)); } catch (e) {}
    }
    if (keep > 0) fs.renameSync(file, hist(1));
    else fs.unlinkSync(file);
  }

  function emit(rec) {
    const line = JSON.stringify(rec) + '\n';
    if (!ready) { fs.mkdirSync(dir, { recursive: true }); ready = true; }
    rotateIfNeeded(Buffer.byteLength(line));
    fs.appendFileSync(file, line);
  }

  function flushSuppressed(entry) {
    if (!entry.suppressed) return;
    emit({ t: new Date(now()).toISOString(), level: entry.level, scope: entry.scope, msg: entry.msg, suppressed: entry.suppressed });
    entry.suppressed = 0;
  }

  function log(level, scope, msg, extra) {
    try {
      if (!file || (LEVELS[level] || 0) < minLevel) return;
      const t = now();
      const sc = String(scope || 'app');
      const m = redactText(msg == null ? '' : msg);
      for (const [k, e] of limits) {
        if (t - e.start >= windowMs) { flushSuppressed(e); limits.delete(k); }
      }
      const key = sc + '\u0000' + m;
      let e = limits.get(key);
      if (!e) { e = { start: t, count: 0, suppressed: 0, level, scope: sc, msg: m }; limits.set(key, e); }
      e.count++;
      if (e.count > burst) { e.suppressed++; return; }
      const rec = { t: new Date(t).toISOString(), level, scope: sc, msg: m };
      if (extra instanceof Error) {
        if (extra.code) rec.code = String(extra.code);
        rec.detail = redactText(extra.message || String(extra));
      } else if (extra && typeof extra === 'object') {
        if (extra.code) rec.code = String(extra.code);
        const rest = Object.assign({}, extra);
        delete rest.code;
        if (rest.detail !== undefined && Object.keys(rest).length === 1) rec.detail = sanitize(rest.detail, 0);
        else if (Object.keys(rest).length) rec.detail = sanitize(rest, 0);
      } else if (extra !== undefined) {
        rec.detail = sanitize(extra, 0);
      }
      emit(rec);
    } catch (err) {
      ready = false;
    }
  }

  return {
    file,
    debug: (s, m, x) => log('debug', s, m, x),
    info: (s, m, x) => log('info', s, m, x),
    warn: (s, m, x) => log('warn', s, m, x),
    error: (s, m, x) => log('error', s, m, x),
    flush() { try { for (const e of limits.values()) flushSuppressed(e); } catch (err) {} }
  };
}

module.exports = { createLogger, LEVELS };
