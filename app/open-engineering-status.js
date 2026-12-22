'use strict';

/* 当前打开工程上报状态监听（三端插件写 %APPDATA%\项目规范助手\current_engineering_<host>.json）：
 *  - 每宿主一个文件，避免 AE / C4D / Blender 同时打开时互相覆盖；
 *  - fs.watch（目录）即时响应 + 低频轮询回退（目录晚创建 / 文件被删 / 心跳过期）；
 *  - TTL 内 + 上报路径文件存在才视为有效；多宿主取最近活动；
 *  - 仅当「命中的宿主或路径」变化时通知上层刷新，心跳只更新时间戳不触发重扫。
 */

var fs = require('fs');
var path = require('path');
var core = require('./quicknote-core');

var STATUS_FILE_RE = /^current_engineering_(ae|c4d|blender)\.json$/i;

function statusDirFor(app, env) {
  var e = env || process.env;
  if (e.PST_QUICKNOTE_STATUS_DIR) return path.resolve(String(e.PST_QUICKNOTE_STATUS_DIR));
  try { return app.getPath('userData'); } catch (err) { return ''; }
}
function envNumber(env, key) {
  var raw = env && env[key];
  if (raw == null || raw === '') return null;
  var n = Number(raw);
  return isFinite(n) && n > 0 ? n : null;
}

function createEngineeringStatusWatcher(opts) {
  var o = opts || {};
  var fsMod = o.fs || fs;
  var dir = o.dir ? path.resolve(String(o.dir)) : '';
  var env = o.env || process.env;
  var ttlMs = o.ttlMs != null ? Number(o.ttlMs) : (envNumber(env, 'PST_QUICKNOTE_STATUS_TTL_MS') || core.STATUS_TTL_MS);
  var pollMs = o.pollMs != null ? Number(o.pollMs) : (envNumber(env, 'PST_QUICKNOTE_STATUS_POLL_MS') || 1000);
  var watchDebounceMs = o.watchDebounceMs != null ? Number(o.watchDebounceMs) : 60;
  var now = typeof o.now === 'function' ? o.now : function () { return Date.now(); };
  var log = typeof o.logger === 'function' ? o.logger : null;
  var fileExists = typeof o.fileExists === 'function' ? o.fileExists : function (p) {
    try { return fsMod.statSync(p).isFile(); } catch (err) { return false; }
  };
  var onChange = typeof o.onChange === 'function' ? o.onChange : function () {};

  var dirWatcher = null;
  var pollTimer = null;
  var debounceTimer = null;
  var closed = false;
  var started = false;
  var entries = [];
  var effective = null;
  var openDocs = [];
  var effectiveSig = '';
  var lastReadSig = '';

  function readEntries() {
    var out = [];
    if (!dir) return out;
    var names = [];
    try { names = fsMod.readdirSync(dir); } catch (err) { return out; }
    names.sort();
    for (var i = 0; i < names.length; i++) {
      var m = STATUS_FILE_RE.exec(names[i]);
      if (!m) continue;
      var hostFromName = m[1].toLowerCase();
      var full = path.join(dir, names[i]);
      var raw = null;
      try { raw = fsMod.readFileSync(full, 'utf8'); } catch (err) { continue; }
      var parsed = core.parseStatusRaw(raw, hostFromName);
      if (!parsed) continue;
      if (parsed.host !== hostFromName) parsed.host = hostFromName;
      parsed.sourceFile = full;
      out.push(parsed);
    }
    return out;
  }

  function effectiveSignature(e) {
    if (!e) return '';
    if (e.unsaved) {
      return 'unsaved|' + e.host + '|' + (e.docId || '') + '|' + (e.title || '') + '|' +
        core.normPathKey(e.projectPath || '') + '|' + (e.projectName || '');
    }
    return 'file|' + e.host + '|' + core.normPathKey(e.filePath || '');
  }

  function scan() {
    if (closed) return effective;
    entries = readEntries();
    var nowMs = now();
    var eff = core.pickEffectiveStatus(entries, {
      nowMs: nowMs,
      ttlMs: ttlMs,
      fileExists: fileExists
    });
    var docs = core.collectOpenDocs(entries, {
      nowMs: nowMs,
      ttlMs: ttlMs,
      fileExists: fileExists
    });
    effective = eff;
    openDocs = docs;
    var baseSig = effectiveSignature(eff);
    var docsSig = core.openDocsSignature(docs);
    var sig = baseSig + (docsSig ? ('||docs||' + docsSig) : '');
    // 记录原始有效集签名，便于测试/调试观察心跳变化（未保存工程含 docId/title/projectPath 身份）
    var readSig = entries.map(function (e) {
      if (e.unsaved) {
        return e.host + ':' + Math.round(e.updatedAtMs) + ':' + effectiveSignature(e);
      }
      return e.host + ':' + Math.round(e.updatedAtMs) + ':' + core.normPathKey(e.filePath);
    }).join('|');
    lastReadSig = readSig;
    if (sig !== effectiveSig) {
      effectiveSig = sig;
      try { onChange(eff, entries.slice()); } catch (err) { if (log) log('[quicknote-status] onChange 失败：' + (err && err.message || err)); }
    }
    return effective;
  }

  function scheduleScan() {
    if (closed) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () { debounceTimer = null; ensureDirWatch(); scan(); }, watchDebounceMs);
  }

  function closeDirWatcher() {
    var w = dirWatcher;
    dirWatcher = null;
    if (!w) return;
    try { w.close(); } catch (err) {}
  }

  function ensureDirWatch() {
    if (closed || dirWatcher || !dir) return;
    var exists = false;
    try { exists = fsMod.statSync(dir).isDirectory(); } catch (err) { exists = false; }
    if (!exists) return;
    try {
      var w = fsMod.watch(dir, { persistent: false }, function (_event, filename) {
        if (closed) return;
        var nm = filename ? String(filename) : '';
        if (nm && !STATUS_FILE_RE.test(nm)) return;
        scheduleScan();
      });
      if (w && typeof w.on === 'function') {
        w.on('error', function () { closeDirWatcher(); });
      }
      dirWatcher = w;
    } catch (err) {
      dirWatcher = null;
    }
  }

  function start() {
    if (started) return effective;
    started = true;
    ensureDirWatch();
    scan();
    pollTimer = setInterval(function () {
      if (closed) return;
      ensureDirWatch();
      if (!dirWatcher) ensureDirWatch();
      scan();
    }, Math.max(50, pollMs));
    if (pollTimer && typeof pollTimer.unref === 'function') pollTimer.unref();
    return effective;
  }

  function close() {
    closed = true;
    clearInterval(pollTimer);
    pollTimer = null;
    clearTimeout(debounceTimer);
    debounceTimer = null;
    closeDirWatcher();
  }

  return {
    start: start,
    scan: scan,
    refresh: scan,
    close: close,
    getDir: function () { return dir; },
    getTtlMs: function () { return ttlMs; },
    getEffective: function () { return effective; },
    getOpenDocs: function () { return openDocs.slice(); },
    getEntries: function () { return entries.slice(); },
    getLastReadSig: function () { return lastReadSig; },
    isWatchingDir: function () { return !!dirWatcher; }
  };
}

module.exports = {
  STATUS_FILE_RE: STATUS_FILE_RE,
  statusDirFor: statusDirFor,
  createEngineeringStatusWatcher: createEngineeringStatusWatcher
};
