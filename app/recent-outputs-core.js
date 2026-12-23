'use strict';

/* 最近产出数据层（纯 Node，无 Electron 依赖，可复用）：
 *  - 输入：主窗口「扫描产出 + 台账合并」结果（buildProjectDetail / mergeLedgerIntoOutputs 同口径）
 *    或任意 {fileName/name, fullPath, relPath, kind, mtime/mtimeMs, ext, source, ledgerId, note, ...} 行；
 *  - 统一归一化：类型图标分类（视频 / 图片 / 序列 / 音频 / 文件）、来源工程、时间、大小；
 *  - 去重（同路径文件 / 同目录前缀序列合并，优先保留台账来源/备注字段）；
 *  - 按 mtime 倒序取最近 limit 条（默认 20），逐行检查存在性并标记 missing（UI 置灰提示，不悄悄消失）；
 *  - 供悬浮球「最近产出」快捷打开与后续「最近改动页 / 原生 Ctrl+M 输出」复用。
 */

var path = require('path');
var core = require('./quicknote-core');

var RECENT_OUTPUT_LIMIT = 20;
// RC39 P2-2：跨项目「最近产出」行数上限（每项目 Top N + 全局 Top M）
var RECENT_OUTPUT_PROJECT_LIMIT = 100;
var RECENT_OUTPUT_GLOBAL_LIMIT = 300;

var VIDEO_EXTS = ['mp4', 'mov', 'avi', 'mkv', 'm4v', 'webm', 'wmv', 'flv', 'mxf', 'mpg', 'mpeg'];
var IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'exr', 'psd', 'tga', 'bmp', 'webp', 'gif', 'heic'];
var AUDIO_EXTS = ['wav', 'mp3', 'aac', 'm4a', 'flac', 'ogg', 'aif', 'aiff'];

function _extOf(row) {
  var raw = row && row.ext != null ? String(row.ext) : '';
  raw = raw.replace(/^\./, '').toLowerCase();
  if (raw) return raw;
  var name = (row && (row.fileName || row.name)) || (row && row.fullPath) || '';
  return path.extname(String(name)).replace(/^\./, '').toLowerCase();
}

function classifyOutputType(row) {
  if (row && String(row.kind || '').toLowerCase() === 'sequence') {
    return { typeKey: 'sequence', typeLabel: '序列' };
  }
  var ext = _extOf(row);
  if (VIDEO_EXTS.indexOf(ext) >= 0) return { typeKey: 'video', typeLabel: '视频' };
  if (IMAGE_EXTS.indexOf(ext) >= 0) return { typeKey: 'image', typeLabel: '图片' };
  if (AUDIO_EXTS.indexOf(ext) >= 0) return { typeKey: 'audio', typeLabel: '音频' };
  if (ext === 'aep' || ext === 'c4d' || ext === 'blend' || ext === 'prproj') return { typeKey: 'project', typeLabel: '工程' };
  return { typeKey: 'file', typeLabel: '文件' };
}

function sourceLabelForOutput(row) {
  if (!row) return '';
  var src = row.source;
  if (!src || typeof src !== 'object') {
    return typeof row.sourceLabel === 'string' ? row.sourceLabel : '';
  }
  var name = String(src.displayName || src.name || src.fileName || '').trim();
  var version = String(src.version || '').trim();
  if (!name) return version || String(src.kindLabel || '').trim();
  if (version && name.indexOf(version) < 0) return name + ' · ' + version;
  return name;
}

function _pathKey(p) {
  return core.normPathKey(p || '');
}

function recentOutputRowIdentity(row) {
  if (!row) return '';
  var kind = String(row.kind || '').toLowerCase() === 'sequence' ? 'sequence' : 'file';
  if (kind === 'sequence') {
    var prefix = String(row.prefix || row.fileName || row.name || '').toLowerCase();
    return 'seq|' + _pathKey(row.fullPath || row.relPath || '') + '|' + prefix;
  }
  return 'file|' + _pathKey(row.fullPath || row.relPath || row.fileName || row.name || '');
}

function _formatSize(n) {
  var v = Number(n) || 0;
  if (v <= 0) return '';
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(v < 10240 ? 1 : 0) + ' KB';
  if (v < 1024 * 1024 * 1024) return (v / (1024 * 1024)).toFixed(v < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
  return (v / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

function _normalizeRow(row, nowMs) {
  if (!row || typeof row !== 'object') return null;
  var fullPath = String(row.fullPath || row.path || '').trim();
  var fileName = String(row.fileName || row.name || (fullPath ? core.baseName(fullPath) : '') || '').trim();
  if (!fullPath && !fileName) return null;
  if (!fileName) fileName = core.baseName(fullPath);
  var kind = String(row.kind || '').toLowerCase() === 'sequence' ? 'sequence' : 'file';
  var rawMtime = row.mtimeMs != null ? Number(row.mtimeMs) : Number(row.mtime);
  var mtimeMs = Number.isFinite(rawMtime) && rawMtime > 0 ? rawMtime : 0;
  var typeInfo = classifyOutputType(row);
  var source = row.source && typeof row.source === 'object' ? row.source : null;
  var sourceLabel = sourceLabelForOutput(row);
  var size = Number(row.size) || 0;
  var rawIdentity = recentOutputRowIdentity(row);
  // 跨项目汇总（RC39 Step 4）：以 crossKey 区分不同项目里的同名路径；悬浮球单项目不传 crossKey，行为不变。
  var crossKey = String(row.crossKey || '');
  var identity = crossKey || rawIdentity;
  var external = !!row.external;
  var outsideProject = external ? row.outsideProject !== false : false;
  return {
    key: identity,
    identity: rawIdentity,
    outputKey: String(row.outputKey != null ? row.outputKey : rawIdentity),
    crossKey: crossKey,
    projId: String(row.projId || ''),
    projName: String(row.projName || ''),
    projClient: String(row.projClient || ''),
    projFullName: String(row.projFullName || ''),
    projPath: String(row.projPath || ''),
    id: String(row.ledgerId || row.id || identity),
    ledgerId: String(row.ledgerId || ''),
    kind: kind,
    typeKey: typeInfo.typeKey,
    typeLabel: typeInfo.typeLabel,
    fileName: fileName,
    name: fileName,
    displayName: String(row.displayName || fileName),
    fullPath: fullPath,
    relPath: String(row.relPath || ''),
    relDir: String(row.relDir || ''),
    ext: _extOf(row),
    category: String(row.category || ''),
    use: String(row.use || ''),
    mtimeMs: mtimeMs,
    mtimeLabel: String(row.mtimeLabel || (mtimeMs > 0 ? core.formatTimeLabel(mtimeMs, nowMs) : '')),
    size: size,
    sizeLabel: String(row.sizeLabel || _formatSize(size)),
    source: source,
    sourceLabel: sourceLabel,
    sourceKindLabel: source ? String(source.kindLabel || '') : '',
    sourceHostLabel: source ? String(source.hostLabel || '') : '',
    hasSource: !!sourceLabel,
    note: String(row.note || ''),
    frameCount: Number(row.frameCount) || 0,
    first: String(row.first || ''),
    last: String(row.last || ''),
    prefix: String(row.prefix || ''),
    firstMtimeMs: Number(row.firstMtimeMs) || Number(row.firstFrameMtimeMs) || 0,
    firstSize: Number(row.firstSize) || Number(row.firstFrameSize) || 0,
    exists: row.exists === false ? false : true,
    missing: false,
    external: external,
    outsideProject: outsideProject,
    host: String(row.host || ''),
    action: String(row.action || ''),
    actionLabel: String(row.actionLabel || ''),
    status: String(row.status || ''),
    linkedBy: String(row.linkedBy || '')
  };
}

function _mergeRows(a, b) {
  // 合并重复行：优先保留带台账来源 / 备注 / 更完整字段的一侧，并保留较新的 mtime
  var pref = b;
  var prefScore = (b.ledgerId ? 2 : 0) + (b.hasSource ? 2 : 0) + (b.note ? 1 : 0) + (b.size ? 1 : 0);
  var aScore = (a.ledgerId ? 2 : 0) + (a.hasSource ? 2 : 0) + (a.note ? 1 : 0) + (a.size ? 1 : 0);
  if (b.mtimeMs < a.mtimeMs) {
    pref = a;
    prefScore = aScore;
  } else if (b.mtimeMs === a.mtimeMs && aScore > prefScore) {
    pref = a;
  }
  var other = pref === a ? b : a;
  var merged = Object.assign({}, pref);
  if (!merged.sourceLabel && other.sourceLabel) merged.sourceLabel = other.sourceLabel;
  if (!merged.source && other.source) merged.source = other.source;
  if (!merged.note && other.note) merged.note = other.note;
  if (!merged.ledgerId && other.ledgerId) merged.ledgerId = other.ledgerId;
  if (!merged.size && other.size) { merged.size = other.size; merged.sizeLabel = other.sizeLabel; }
  if (!merged.mtimeMs && other.mtimeMs) { merged.mtimeMs = other.mtimeMs; merged.mtimeLabel = other.mtimeLabel; }
  if (other.exists === false) merged.exists = false;
  if (other.external) {
    merged.external = true;
    if (other.outsideProject) merged.outsideProject = true;
  }
  if (!merged.host && other.host) merged.host = other.host;
  if (!merged.action && other.action) merged.action = other.action;
  if (!merged.actionLabel && other.actionLabel) merged.actionLabel = other.actionLabel;
  if (!merged.status && other.status) merged.status = other.status;
  if (!merged.linkedBy && other.linkedBy) merged.linkedBy = other.linkedBy;
  if (!merged.projId && other.projId) merged.projId = other.projId;
  if (!merged.projName && other.projName) merged.projName = other.projName;
  if (!merged.projClient && other.projClient) merged.projClient = other.projClient;
  if (!merged.projFullName && other.projFullName) merged.projFullName = other.projFullName;
  if (!merged.projPath && other.projPath) merged.projPath = other.projPath;
  if (!merged.outputKey && other.outputKey) merged.outputKey = other.outputKey;
  if (!merged.crossKey && other.crossKey) merged.crossKey = other.crossKey;
  if (!merged.firstMtimeMs && other.firstMtimeMs) merged.firstMtimeMs = other.firstMtimeMs;
  if (!merged.firstSize && other.firstSize) merged.firstSize = other.firstSize;
  merged.hasSource = !!merged.sourceLabel;
  return merged;
}

/* 同目录同前缀连续帧折叠（RC39 P2-2）：
 * entries: [{name, size, mtimeMs}]（调用方已 stat）；返回
 *   { kind:'sequence', prefix, ext, first, last, frameCount, size, mtimeMs, frames:[name...] }
 *   { kind:'file', name, ext, size, mtimeMs }
 * 仅同目录、同前缀（文件名去掉结尾纯数字及扩展名前缀）、同扩展名且 >=2 帧才折为序列；
 * 单帧保持文件行。音频不折叠（避免多条配音被误并为序列）。 */
var SEQ_FRAME_RE = /^(.*?)(\d+)(\.[^.]+)$/;
var NON_FOLD_EXTS = ['wav', 'mp3', 'aac', 'm4a', 'flac', 'ogg', 'aif', 'aiff'];

function _cmpFrame(a, b) {
  var da = String(a.digits || '').replace(/^0+/, '') || '0';
  var db = String(b.digits || '').replace(/^0+/, '') || '0';
  if (da.length !== db.length) return da.length - db.length;
  if (da !== db) return da < db ? -1 : 1;
  var na = String(a.name || ''), nb = String(b.name || '');
  return na < nb ? -1 : na > nb ? 1 : 0;
}

function foldRecentMediaEntries(entries, opts) {
  var o = opts || {};
  var extList = Array.isArray(o.extList) && o.extList.length ? o.extList.map(function (x) { return String(x).toLowerCase().replace(/^\./, ''); }) : null;
  var noFold = Array.isArray(o.noFoldExts) ? o.noFoldExts.map(function (x) { return String(x).toLowerCase().replace(/^\./, ''); }) : NON_FOLD_EXTS;
  var list = Array.isArray(entries) ? entries : [];
  var groups = {};
  var groupKeys = [];
  var singles = [];
  for (var i = 0; i < list.length; i++) {
    var ent = list[i];
    if (!ent || !ent.name) continue;
    var name = String(ent.name);
    var ext = path.extname(name).toLowerCase().replace(/^\./, '');
    if (!ext) continue;
    if (extList && extList.indexOf(ext) < 0) continue;
    var info = { name: name, ext: ext, size: Number(ent.size) || 0, mtimeMs: Number(ent.mtimeMs) || 0 };
    var m = noFold.indexOf(ext) >= 0 ? null : SEQ_FRAME_RE.exec(name);
    if (m && m[1]) {
      var gk = m[1].toLowerCase() + '|' + ext;
      if (!groups[gk]) { groups[gk] = { prefix: m[1], ext: ext, frames: [] }; groupKeys.push(gk); }
      groups[gk].frames.push({ name: name, digits: m[2], size: info.size, mtimeMs: info.mtimeMs });
    } else {
      singles.push(info);
    }
  }
  var out = [];
  for (var gi = 0; gi < groupKeys.length; gi++) {
    var g = groups[groupKeys[gi]];
    if (g.frames.length < 2) {
      for (var fi = 0; fi < g.frames.length; fi++) {
        var fr = g.frames[fi];
        singles.push({ name: fr.name, ext: g.ext, size: fr.size, mtimeMs: fr.mtimeMs });
      }
      continue;
    }
    g.frames.sort(_cmpFrame);
    var size = 0;
    var maxMtime = 0;
    var names = [];
    for (var j = 0; j < g.frames.length; j++) {
      size += g.frames[j].size;
      if (g.frames[j].mtimeMs > maxMtime) maxMtime = g.frames[j].mtimeMs;
      names.push(g.frames[j].name);
    }
    var firstFrame = g.frames[0];
    out.push({
      kind: 'sequence',
      prefix: g.prefix,
      ext: g.ext,
      first: names[0],
      last: names[names.length - 1],
      frameCount: names.length,
      size: size,
      mtimeMs: maxMtime,
      firstMtimeMs: Number(firstFrame.mtimeMs) || 0,
      firstSize: Number(firstFrame.size) || 0,
      frames: names
    });
  }
  for (var si = 0; si < singles.length; si++) {
    var s = singles[si];
    out.push({ kind: 'file', name: s.name, ext: s.ext, size: s.size, mtimeMs: s.mtimeMs });
  }
  return out;
}

/* buildRecentOutputs(rows, opts):
 *   opts.limit (默认 20；<=0 表示全部)
 *   opts.nowMs
 *   opts.pathExists(fullPath, row) 或 opts.fileExists(fullPath) 逐行检查存在性（优先 pathExists）
 * 返回行数组（mtime 倒序，最多 limit 条）；缺失文件保留并标记 exists=false / missing=true。
 */
function _sortRecentRows(out) {
  out.sort(function (a, b) {
    if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs;
    var c = String(a.fileName || '').localeCompare(String(b.fileName || ''), 'zh-CN');
    if (c) return c;
    return String(a.key).localeCompare(String(b.key));
  });
  return out;
}

/* 归一化去重 + 排序 + 每项目 Top N / 全局 Top M 截断 + 存在性检查。
 * 先截断再对保留行做 stat/存在性检查，避免大项目库扫描后逐项 stat 被截掉的行。
 * 返回 { rows, stats: { total, capped, projectCapped, globalCapped, perProjectLimit, globalLimit } }。 */
function buildRecentOutputsReport(rows, opts) {
  var o = opts || {};
  var nowMs = o.nowMs == null ? Date.now() : Number(o.nowMs);
  var limit = o.limit == null ? RECENT_OUTPUT_LIMIT : Number(o.limit);
  if (!Number.isFinite(limit) || limit < 0) limit = RECENT_OUTPUT_LIMIT;
  var projectLimit = o.projectLimit == null ? 0 : Number(o.projectLimit);
  if (!Number.isFinite(projectLimit) || projectLimit < 0) projectLimit = 0;
  var existsFn = null;
  if (typeof o.pathExists === 'function') existsFn = o.pathExists;
  else if (typeof o.fileExists === 'function') existsFn = function (p) { return o.fileExists(p); };
  var byKey = {};
  var list = Array.isArray(rows) ? rows : [];
  for (var i = 0; i < list.length; i++) {
    var row = _normalizeRow(list[i], nowMs);
    if (!row) continue;
    var prev = byKey[row.key];
    byKey[row.key] = prev ? _mergeRows(prev, row) : row;
  }
  var all = [];
  for (var k in byKey) {
    if (Object.prototype.hasOwnProperty.call(byKey, k)) all.push(byKey[k]);
  }
  _sortRecentRows(all);
  var total = all.length;
  var out = all;
  var projectCapped = false;
  var globalCapped = false;
  if (projectLimit > 0) {
    var byProj = {};
    var projKey = function (r) { return String(r.projId || r.projPath || ''); };
    for (var pi = 0; pi < all.length; pi++) {
      var pk = projKey(all[pi]);
      if (!byProj[pk]) byProj[pk] = [];
      byProj[pk].push(all[pi]);
    }
    var evenOut = [];
    for (var pk2 in byProj) {
      if (!Object.prototype.hasOwnProperty.call(byProj, pk2)) continue;
      var arr = byProj[pk2]; // 已按全局顺序（mtime 倒序）排列，直接切前 N
      if (arr.length > projectLimit) { projectCapped = true; arr = arr.slice(0, projectLimit); }
      for (var ai = 0; ai < arr.length; ai++) evenOut.push(arr[ai]);
    }
    out = _sortRecentRows(evenOut);
  }
  if (limit > 0 && out.length > limit) {
    out = out.slice(0, limit);
    globalCapped = true;
  }
  for (var j = 0; j < out.length; j++) {
    var r = out[j];
    var exists = r.exists !== false;
    if (exists && existsFn) {
      try { exists = !!existsFn(r.fullPath, r); } catch (e) { exists = false; }
    }
    r.exists = !!exists;
    r.missing = !r.exists;
  }
  return {
    rows: out,
    stats: {
      total: total,
      capped: projectCapped || globalCapped,
      projectCapped: projectCapped,
      globalCapped: globalCapped,
      perProjectLimit: projectLimit,
      globalLimit: limit > 0 ? limit : 0
    }
  };
}

function buildRecentOutputs(rows, opts) {
  return buildRecentOutputsReport(rows, opts).rows;
}

module.exports = {
  RECENT_OUTPUT_LIMIT: RECENT_OUTPUT_LIMIT,
  RECENT_OUTPUT_PROJECT_LIMIT: RECENT_OUTPUT_PROJECT_LIMIT,
  RECENT_OUTPUT_GLOBAL_LIMIT: RECENT_OUTPUT_GLOBAL_LIMIT,
  foldRecentMediaEntries: foldRecentMediaEntries,
  classifyOutputType: classifyOutputType,
  sourceLabelForOutput: sourceLabelForOutput,
  recentOutputRowIdentity: recentOutputRowIdentity,
  buildRecentOutputs: buildRecentOutputs,
  buildRecentOutputsReport: buildRecentOutputsReport
};
