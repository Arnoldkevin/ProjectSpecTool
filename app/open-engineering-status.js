'use strict';

/* 当前打开工程上报状态监听（三端插件写 %APPDATA%\项目规范助手\current_engineering_<host>[.<instance>].json）：
 *  - 新插件每实例一个文件 current_engineering_<host>.<instanceId>.json，避免同宿主多实例互相覆盖；
 *    同时保留旧固定名 current_engineering_<host>.json 镜像（带 instanceId）供旧桌面端读取；
 *  - 仍读取旧插件无 instanceId 的固定名文件；优先使用实例文件，忽略同一实例的旧名镜像避免重复；
 *  - fs.watch（目录）即时响应 + 低频轮询回退（目录晚创建 / 文件被删 / 心跳过期）；TTL 过期清理失效实例文件；
 *  - TTL 内 + 上报路径文件存在才视为有效；多宿主按真实激活时间取最近，心跳只更新时间戳；
 *  - 仅当文档集合/激活状态变化时通知上层刷新，心跳不触发重扫。
 */

var fs = require('fs');
var path = require('path');
var core = require('./quicknote-core');

var STATUS_FILE_RE = /^current_engineering_(ae|c4d|blender)(?:\.([A-Za-z0-9_-]+))?\.json$/i;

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
    var all = [];
    if (!dir) return all;
    var names = [];
    try { names = fsMod.readdirSync(dir); } catch (err) { return all; }
    names.sort();
    for (var i = 0; i < names.length; i++) {
      var m = STATUS_FILE_RE.exec(names[i]);
      if (!m) continue;
      var hostFromName = m[1].toLowerCase();
      var instanceToken = m[2] || '';
      var full = path.join(dir, names[i]);
      var raw = null;
      try { raw = fsMod.readFileSync(full, 'utf8'); } catch (err) { continue; }
      var parsed = core.parseStatusRaw(raw, hostFromName);
      if (!parsed) continue;
      if (parsed.host !== hostFromName) parsed.host = hostFromName;
      parsed.sourceFile = full;
      parsed._instanceFile = !!instanceToken;
      parsed._fileInstanceToken = instanceToken;
      all.push(parsed);
    }
    // 新插件实例文件优先；旧固定名镜像若带 instanceId 且同实例文件已读到则跳过，避免同一状态重复入聚合
    var instanceKeys = {};
    for (var a = 0; a < all.length; a++) {
      var ea = all[a];
      if (!ea._instanceFile) continue;
      var tok = String(ea.instanceId || ea._fileInstanceToken || '').trim();
      if (tok) instanceKeys[ea.host + '|' + tok] = true;
    }
    var out = [];
    for (var b = 0; b < all.length; b++) {
      var eb = all[b];
      if (!eb._instanceFile) {
        var mirrorOwner = typeof eb.instanceId === 'string' ? eb.instanceId.trim() : '';
        if (mirrorOwner && instanceKeys[eb.host + '|' + mirrorOwner]) continue;
      }
      out.push(eb);
    }
    return out;
  }

  function cleanupStaleInstanceFiles(list, nowMs) {
    if (!(ttlMs >= 0)) return;
    for (var i = 0; i < (list || []).length; i++) {
      var e = list[i];
      if (!e || !e._instanceFile || !e.sourceFile) continue;
      var ts = Number(e.updatedAtMs) || 0;
      if (!(ts > 0) || nowMs - ts <= ttlMs) continue;
      try { fsMod.unlinkSync(e.sourceFile); } catch (err) {}
    }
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
    cleanupStaleInstanceFiles(entries, nowMs);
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
    // docs 协议：聚焦/内容完全由 openDocsSignature（docKey + active + 真实激活时间）决定；
    // 新协议不再把按心跳排序的 effective host 拼进签名（旧无 docs 插件仍保留 baseSig 以兼容其按心跳切换宿主）。
    var hasLegacyDoc = false;
    for (var di = 0; di < docs.length; di++) {
      if (docs[di] && docs[di]._legacyActiveAt) { hasLegacyDoc = true; break; }
    }
    var baseSig = (docs.length && !hasLegacyDoc) ? '' : effectiveSignature(eff);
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
