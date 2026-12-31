'use strict';

/* 速记面板纯逻辑模块（无 Electron 依赖，主进程与单元测试共用）：
 *  - 插件上报状态文件解析 / 心跳 TTL / 多宿主取最近；
 *  - 上报工程路径到受管项目 / 当前激活项目 / 其他项目的归属判断；
 *  - 备注追加（保留原多行，\n 另起一行、不带时间戳）与 2000 字上限；
 *  - 最近备注（noteUpdatedAt 优先、同一工程一条、最多 3 条、摘要取最后一个非空行）；
 *  - 工程备忘.txt 文本生成（与三端插件格式一致）；
 *  - 悬浮球位置夹取（多显示器可见区域）与面板展开布局计算。
 */

var pathMod = require('path');
var namingCore = require('./naming-core');

function simpleParseForQuicknote(stem) {
  var sp = namingCore.parseSimpleName(stem);
  if (!sp) return null;
  return {
    matched: true,
    simple: true,
    content: sp.content,
    contentStart: 0,
    contentEnd: sp.content.length,
    version: '',
    date: sp.mmdd,
    mmdd: sp.mmdd,
    author: '',
    prefix: '',
    seq: sp.seq
  };
}

var NOTE_LIMIT = 2000;
var RECENT_LIMIT = 3;
// RC41 补充2：状态 TTL 按宿主区分——AE 心跳 60s，AE TTL 180s（约 3 次心跳）；C4D/Blender 心跳 8s，TTL 60s。
// 过期状态（含旧固定名文件）一律忽略，避免悬浮球显示过期工程。
var STATUS_TTL_MS = 180000;
var STATUS_TTL_BY_HOST = { ae: 180000, c4d: 60000, blender: 60000 };

/* 取某宿主的状态有效期（毫秒）；opts.ttlMs 显式标量优先（测试/环境变量覆盖全部宿主），其次 opts.ttlForHost(host)。 */
function statusTtlMs(host, opts) {
  var o = opts || {};
  if (o.ttlMs != null && o.ttlMs !== '') {
    var n = Number(o.ttlMs);
    if (isFinite(n)) return n;
  }
  if (typeof o.ttlForHost === 'function') {
    try {
      var v = Number(o.ttlForHost(host));
      if (isFinite(v)) return v;
    } catch (err) {}
  }
  var h = normalizeHost(host) || String(host || '').trim().toLowerCase();
  if (STATUS_TTL_BY_HOST[h] != null) return STATUS_TTL_BY_HOST[h];
  return STATUS_TTL_MS;
}
var STATUS_HOSTS = ['ae', 'c4d', 'blender'];
var HOST_LABELS = { ae: 'AE', c4d: 'C4D', blender: 'Blender' };
var HOST_ORDER = { ae: 0, c4d: 1, blender: 2 };

var BALL_VISUAL_SIZE = 60;
/* 阴影留边：透明窗口没有合成器投影，所有 box-shadow 必须完整落在窗口内，否则会被窗口边界硬裁成一条竖线/横线。
 * 留边按实测 alpha 衰减距离取值（chromium 透明窗口 capturePage 逐像素读取）：
 *   球：暗色悬停阴影 0 6px 15px 底部≈20px、左右≈17px、顶≈12px（悬停再上浮 1.5px）→ 四边留边 24px 足够；
 *   面板：亮色阴影 0 12px 30px 左右 25 / 顶 13 / 底 37；暗色 0 12px 28px 左右 29 / 顶 17 / 底 41
 *        → 左右 38 / 上 24 / 下 52（各多留 7–11px 余量）。参数与 renderer/quicknote.css 的 token 一一对应。 */
var BALL_SHADOW_PAD = 24;
var BALL_PAD = BALL_SHADOW_PAD;
var BALL_WINDOW_SIZE = BALL_VISUAL_SIZE + BALL_PAD * 2;
var PANEL_W = 360;
var PANEL_H = 620;
/* RC46 复核 N-1：面板内容可用下限。垂直摆放只在单侧剩余高度 ≥ 该值时采用（紧凑层下 chrome 196 + noteBox 最小 63+81=144 →
 * textarea 可用 ≥ ~80px、保存行可见）；两侧都不足（如 819×574 / 853×480 / 768×432）则回退水平摆放，面板高度取
 * min(PANEL_H, wa.height - padTop - padBottom)（≥ 340 只要 wa.height ≥ 416），短高度内容由渲染层紧凑层 + 速记页纵向滚动自适应。 */
var PANEL_MIN_H = 340;
/* 面板可视边与球可视边间距：沿用旧版可视间距 18px（旧 8px 球留边 + 10px 间隙）。 */
var PANEL_GAP = 18;
var PANEL_SHADOW_PAD_X = 38;
var PANEL_SHADOW_PAD_TOP = 24;
var PANEL_SHADOW_PAD_BOTTOM = 52;
/* RC44 产出条：悬浮球正上方/下方的紧凑新产出提醒（独立透明无框窗口，不抢焦点）。
 * 可视卡片 432×64、四边 12px 阴影留边 → 窗口 456×88；圆角 12px 与面板阴影 token 一致。 */
var STRIP_VISUAL_W = 432;
var STRIP_VISUAL_H = 64;
var STRIP_SHADOW_PAD = 12;
var STRIP_WINDOW_W = STRIP_VISUAL_W + STRIP_SHADOW_PAD * 2;
var STRIP_WINDOW_H = STRIP_VISUAL_H + STRIP_SHADOW_PAD * 2;
var STRIP_GAP = 8;
var STRIP_EDGE_MARGIN = 8;
var STRIP_AUTO_HIDE_MS = 8000;

function pad2(n) { return String(n).padStart(2, '0'); }
function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
function round(n) { return Math.round(Number(n) || 0); }

function normalizeHost(h) {
  var s = String(h == null ? '' : h).trim().toLowerCase();
  if (s === 'ae' || s === 'aftereffects' || s === 'after_effects') return 'ae';
  if (s === 'c4d' || s === 'cinema4d' || s === 'cinema_4d') return 'c4d';
  if (s === 'blender' || s === 'bl') return 'blender';
  return '';
}
function hostLabel(host) { return HOST_LABELS[normalizeHost(host)] || ''; }

/* 时间解析：插件写 ISO / epoch；桌面端读旧值 "YYYY-MM-DD HH:mm" 也接受（按本地时间）。 */
function parseTimestampMs(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') {
    if (!isFinite(v) || v <= 0) return 0;
    return v >= 1e11 ? v : v * 1000;
  }
  var s = String(v).trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) {
    var n = Number(s);
    if (!isFinite(n) || n <= 0) return 0;
    return n >= 1e11 ? n : n * 1000;
  }
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/.exec(s);
  if (m) {
    var ms = m[7] ? Number((m[7] + '00').slice(0, 3)) : 0;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0), ms);
    var t = d.getTime();
    return isFinite(t) ? t : 0;
  }
  var parsed = Date.parse(s);
  return isFinite(parsed) ? parsed : 0;
}

function formatTimeLabel(ms, nowMs) {
  if (!ms || !isFinite(ms)) return '';
  var d = new Date(ms);
  if (isNaN(d.getTime())) return '';
  var now = new Date(nowMs == null ? Date.now() : nowMs);
  var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  if (d.getFullYear() === now.getFullYear()) return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm;
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm;
}

function _isTruthyFlag(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'TRUE' || v === 'True';
}

function _baseOpenDocFromStatus(base) {
  var isUnsaved = _isTruthyFlag(base.unsaved);
  return {
    host: base.host,
    hostLabel: base.hostLabel || hostLabel(base.host),
    docId: typeof base.docId === 'string' ? base.docId.trim() : '',
    filePath: isUnsaved ? '' : (base.filePath || ''),
    unsaved: isUnsaved,
    title: isUnsaved ? (base.title || '无标题项目') : baseName(base.filePath || ''),
    projectPath: base.projectPath || '',
    projectName: base.projectName || '',
    active: true,
    updatedAtMs: Number(base.updatedAtMs) || 0,
    activeAtMs: parseTimestampMs(base.activeAtMs) || 0
  };
}

function _parseOpenDocItem(item, fallbackHost, defaults) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  var host = normalizeHost(item.host || fallbackHost);
  if (!host) return null;
  var filePath = typeof item.filePath === 'string' ? item.filePath.trim() : '';
  var docId = typeof item.docId === 'string' ? item.docId.trim() : '';
  var title = (typeof item.title === 'string' && item.title.trim()) ? item.title.trim()
    : ((typeof item.projectTitle === 'string' && item.projectTitle.trim()) ? item.projectTitle.trim() : '');
  var projectPath = typeof item.projectPath === 'string' ? item.projectPath.trim() : '';
  var projectName = typeof item.projectName === 'string' ? item.projectName.trim() : '';
  var isUnsaved = _isTruthyFlag(item.unsaved) || (!filePath && !!(docId || title || projectPath || projectName));
  if (!filePath && !isUnsaved) return null;
  var updatedAtMs = 0;
  if (item.updatedAtMs != null && item.updatedAtMs !== '') updatedAtMs = parseTimestampMs(item.updatedAtMs);
  if (!updatedAtMs && item.updatedAt != null) updatedAtMs = parseTimestampMs(item.updatedAt);
  if (!updatedAtMs && defaults) updatedAtMs = Number(defaults.updatedAtMs) || 0;
  // 激活时间只取显式 activeAtMs；不得用心跳 updatedAtMs 兜底（否则每次心跳都会改变聚焦排序）
  var activeAtMs = parseTimestampMs(item.activeAtMs) || 0;
  var active = _isTruthyFlag(item.active);
  return {
    host: host,
    hostLabel: hostLabel(host),
    docId: docId,
    filePath: isUnsaved ? '' : filePath,
    unsaved: isUnsaved,
    title: isUnsaved ? (title || '无标题项目') : (title || baseName(filePath)),
    projectPath: projectPath,
    projectName: projectName,
    active: active,
    updatedAtMs: updatedAtMs,
    activeAtMs: activeAtMs
  };
}

function _normalizeStatusDocs(obj, host, base) {
  var docs = [];
  var hasDocsField = Object.prototype.hasOwnProperty.call(obj, 'docs');
  var topUpdatedAtMs = Number(base.updatedAtMs) || 0;
  var topActiveAtMs = parseTimestampMs(obj.activeAtMs) || 0;
  var activeDocId = typeof obj.activeDocId === 'string' ? obj.activeDocId.trim() : '';
  if (Array.isArray(obj.docs)) {
    for (var i = 0; i < obj.docs.length; i++) {
      var d = _parseOpenDocItem(obj.docs[i], host, { updatedAtMs: topUpdatedAtMs });
      if (d) docs.push(d);
    }
  }
  var topDoc = _baseOpenDocFromStatus(base);
  // 仅兼容旧插件（状态里完全没有 docs 字段且无 activeAtMs）：旧插件只有 updatedAtMs 能表达「最近上报/打开」。
  // 新 docs 协议绝不把心跳 updatedAtMs 折进 activeAtMs。
  if (!hasDocsField && topActiveAtMs <= 0) {
    topDoc.activeAtMs = topUpdatedAtMs;
    topDoc._legacyActiveAt = true;
    base._legacyActiveAtFallback = true;
  }
  var topIdx = -1;
  for (var j = 0; j < docs.length; j++) {
    if (topDoc.docId && docs[j].docId === topDoc.docId) { topIdx = j; break; }
    if (!topDoc.docId && ((topDoc.unsaved && docs[j].unsaved && docs[j].title === topDoc.title) ||
      (!topDoc.unsaved && docs[j].filePath && normPathKey(docs[j].filePath) === normPathKey(topDoc.filePath)))) {
      topIdx = j;
      break;
    }
  }
  if (topIdx < 0) {
    docs.unshift(topDoc);
    topIdx = 0;
  }
  // 激活标记：activeDocId 优先；否则沿用 docs.active；再否则激活顶层状态对应文档
  var chosen = -1;
  if (activeDocId) {
    for (var k = 0; k < docs.length; k++) {
      if (docs[k].docId === activeDocId) { chosen = k; break; }
    }
  }
  if (chosen < 0) {
    for (var a = 0; a < docs.length; a++) {
      if (docs[a].active) { chosen = a; break; }
    }
  }
  if (chosen < 0) chosen = topIdx;
  for (var m = 0; m < docs.length; m++) {
    docs[m].active = (m === chosen);
  }
  if (chosen >= 0) {
    // 顶层 activeAtMs 是活动文档的激活时间（显式）；仅在显式存在时补齐/更新选中文档
    if (topActiveAtMs > 0 && topActiveAtMs > (docs[chosen].activeAtMs || 0) &&
        (chosen === topIdx || (topDoc.docId && docs[chosen].docId === topDoc.docId))) {
      docs[chosen].activeAtMs = topActiveAtMs;
    }
    if (docs[chosen]._legacyActiveAt) base._legacyActiveAtFallback = true;
  }
  base.activeDocId = docs[chosen].docId || activeDocId || '';
  base.activeAtMs = docs[chosen].activeAtMs || topActiveAtMs || 0;
  base.docs = docs;
  return base;
}

function parseStatusRaw(raw, fallbackHost) {
  if (raw == null) return null;
  var text = String(raw);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  var obj;
  try { obj = JSON.parse(text); } catch (e) { return null; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  var host = normalizeHost(obj.host || fallbackHost);
  if (!host) return null;
  var filePath = typeof obj.filePath === 'string' ? obj.filePath.trim() : '';
  var docId = typeof obj.docId === 'string' ? obj.docId.trim() : '';
  var projectPath = typeof obj.projectPath === 'string' ? obj.projectPath.trim() : '';
  var projectName = typeof obj.projectName === 'string' ? obj.projectName.trim() : '';
  var rawTitle = (typeof obj.title === 'string' && obj.title.trim()) ? obj.title.trim()
    : ((typeof obj.projectTitle === 'string' && obj.projectTitle.trim()) ? obj.projectTitle.trim() : '');
  // 未保存新工程：unsaved:true 且 filePath 为空；兼容仅带 docId/title/projectPath 的未保存状态
  var isUnsaved = _isTruthyFlag(obj.unsaved) || (!filePath && !!(docId || rawTitle || projectPath || projectName));
  if (!filePath && !isUnsaved) return null;
  var updatedAtMs = 0;
  if (obj.updatedAtMs != null && obj.updatedAtMs !== '') updatedAtMs = parseTimestampMs(obj.updatedAtMs);
  if (!updatedAtMs && obj.updatedAt != null) updatedAtMs = parseTimestampMs(obj.updatedAt);
  if (!updatedAtMs || !isFinite(updatedAtMs)) return null;
  var parsed;
  if (isUnsaved) {
    parsed = {
      host: host,
      hostLabel: hostLabel(host),
      filePath: '',
      unsaved: true,
      title: rawTitle || '无标题项目',
      projectPath: projectPath,
      projectName: projectName,
      docId: docId,
      updatedAtMs: updatedAtMs,
      activeAtMs: parseTimestampMs(obj.activeAtMs) || 0,
      updatedAtRaw: obj.updatedAt != null ? String(obj.updatedAt) : String(updatedAtMs)
    };
  } else {
    parsed = {
      host: host,
      hostLabel: hostLabel(host),
      filePath: filePath,
      unsaved: false,
      title: '',
      projectPath: projectPath,
      projectName: projectName,
      docId: docId,
      updatedAtMs: updatedAtMs,
      activeAtMs: parseTimestampMs(obj.activeAtMs) || 0,
      updatedAtRaw: obj.updatedAt != null ? String(obj.updatedAt) : String(updatedAtMs)
    };
  }
  // 实例标识（新插件实例文件 / 带 instanceId 的旧名镜像）：供监听端去重与诊断
  parsed.instanceId = typeof obj.instanceId === 'string' ? obj.instanceId.trim() : '';
  // 兼容旧插件（无 docs）：单文档合成，桌面端多开聚合统一走 docs 协议
  return _normalizeStatusDocs(obj, host, parsed);
}

/* 条目真实激活时间：显式 activeAtMs / 激活文档 activeAtMs；仅旧协议（无 docs 无 activeAtMs）回退心跳 updatedAtMs。 */
function _entryActivationMs(e, updatedAtMs) {
  var topActive = parseTimestampMs(e.activeAtMs) || 0;
  if (topActive > 0) return topActive;
  if (Array.isArray(e.docs) && e.docs.length) {
    var activeDocId = typeof e.activeDocId === 'string' ? e.activeDocId.trim() : '';
    var fallback = 0;
    for (var i = 0; i < e.docs.length; i++) {
      var d = e.docs[i];
      if (!d || typeof d !== 'object') continue;
      var isActive = activeDocId ? (String(d.docId || '').trim() === activeDocId) : _isTruthyFlag(d.active);
      if (!isActive) continue;
      var at = parseTimestampMs(d.activeAtMs) || 0;
      if (at > 0 && !_isTruthyFlag(d._legacyActiveAt)) return at;
      if (_isTruthyFlag(d._legacyActiveAt)) fallback = Math.max(fallback, parseTimestampMs(d.updatedAtMs) || updatedAtMs);
    }
    if (fallback > 0) return fallback;
    if (_isTruthyFlag(e._legacyActiveAtFallback)) return updatedAtMs;
    return 0;
  }
  if (_isTruthyFlag(e._legacyActiveAtFallback)) return updatedAtMs;
  return 0;
}

/* 从各宿主状态条目里取「仍有效（TTL 内 + 已保存文件存在 / 未保存新工程依赖心跳）」且最近激活的一条。
 * 排序按真实激活时间（不按心跳 updatedAtMs），同一批心跳不会造成有效宿主翻转。 */
function pickEffectiveStatus(entries, opts) {
  var o = opts || {};
  var nowMs = o.nowMs == null ? Date.now() : Number(o.nowMs);
  var ttlOpts = { ttlMs: o.ttlMs, ttlForHost: o.ttlForHost };
  var fileExists = typeof o.fileExists === 'function' ? o.fileExists : null;
  var valid = [];
  for (var i = 0; i < (entries || []).length; i++) {
    var e = entries[i];
    if (!e || !e.host) continue;
    var isUnsaved = _isTruthyFlag(e.unsaved);
    var unresolved = e.unresolved === true; // 窗口标题无法确定的 AE 工程，仍参与焦点排序
    if (!isUnsaved && !e.filePath && !unresolved) continue;
    var ts = e.updatedAtMs != null ? Number(e.updatedAtMs) : parseTimestampMs(e.updatedAt);
    if (!isFinite(ts) || ts <= 0) continue;
    var ttlMs = statusTtlMs(e.host, ttlOpts);
    if (ttlMs >= 0 && nowMs - ts > ttlMs) continue;
    // 允许少量时钟偏差；未来太远视为坏数据
    if (ts - nowMs > 5 * 60 * 1000) continue;
    if (fileExists && !isUnsaved && !unresolved) {
      var exists = false;
      try { exists = !!fileExists(e.filePath); } catch (err) { exists = false; }
      if (!exists) continue;
    }
    var activeAtMs = _entryActivationMs(e, ts);
    if (isUnsaved) {
      valid.push({
        host: e.host,
        hostLabel: hostLabel(e.host),
        filePath: '',
        unsaved: true,
        title: e.title || e.projectTitle || '无标题项目',
        projectPath: e.projectPath || '',
        projectName: e.projectName || '',
        docId: e.docId || '',
        updatedAt: e.updatedAt,
        updatedAtMs: ts,
        activeAtMs: activeAtMs
      });
    } else {
      valid.push({
        host: e.host,
        hostLabel: hostLabel(e.host),
        filePath: e.filePath,
        unsaved: false,
        title: '',
        projectPath: e.projectPath || '',
        projectName: e.projectName || '',
        docId: e.docId || '',
        updatedAt: e.updatedAt,
        updatedAtMs: ts,
        activeAtMs: activeAtMs
      });
      if (unresolved) valid[valid.length - 1].unresolved = true;
    }
  }
  valid.sort(function (a, b) {
    if (b.activeAtMs !== a.activeAtMs) return b.activeAtMs - a.activeAtMs;
    var ha = HOST_ORDER[a.host] == null ? 99 : HOST_ORDER[a.host];
    var hb = HOST_ORDER[b.host] == null ? 99 : HOST_ORDER[b.host];
    if (ha !== hb) return ha - hb;
    return String(openDocKey(a)).localeCompare(String(openDocKey(b)));
  });
  return valid[0] || null;
}

/* 打开文档唯一键：同宿主优先 docId（未保存 -> 保存沿用同一 docId 时聚焦不跳）；旧插件无 docId 时按路径/标题回退。 */
function openDocKey(doc) {
  if (!doc) return '';
  var host = normalizeHost(doc.host) || String(doc.host || '');
  var docId = typeof doc.docId === 'string' ? doc.docId.trim() : '';
  if (docId) return host + '|doc|' + docId;
  if (_isTruthyFlag(doc.unsaved)) {
    return host + '|unsaved|' + (doc.title || '无标题项目') + '|' + normPathKey(doc.projectPath || '');
  }
  return host + '|file|' + normPathKey(doc.filePath || '');
}

/* 聚合当前上报的全部打开文档（跨宿主多开 / C4D 多文档）：
 *  - 每个宿主状态文件先按 TTL + 顶层心跳时间校验；docs 内已保存文档还要求文件存在；
 *  - 按 host + docId（无 docId 回退路径/标题）去重；合并 active/最近活动时间；
 *  - 排序：激活优先 -> 最近激活 -> 最近上报 -> 宿主固定顺序。 */
function collectOpenDocs(entries, opts) {
  var o = opts || {};
  var nowMs = o.nowMs == null ? Date.now() : Number(o.nowMs);
  var ttlOpts = { ttlMs: o.ttlMs, ttlForHost: o.ttlForHost };
  var fileExists = typeof o.fileExists === 'function' ? o.fileExists : null;
  var byKey = {};
  var list = (entries || []);
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    if (!e || !e.host) continue;
    var entryTs = e.updatedAtMs != null ? Number(e.updatedAtMs) : parseTimestampMs(e.updatedAt);
    if (!isFinite(entryTs) || entryTs <= 0) continue;
    var ttlMs = statusTtlMs(e.host, ttlOpts);
    if (ttlMs >= 0 && nowMs - entryTs > ttlMs) continue;
    if (entryTs - nowMs > 5 * 60 * 1000) continue;
    var rawDocs = (Array.isArray(e.docs) && e.docs.length) ? e.docs : [_baseOpenDocFromStatus(e)];
    for (var j = 0; j < rawDocs.length; j++) {
      var d = rawDocs[j];
      if (!d || typeof d !== 'object') continue;
      var host = normalizeHost(d.host || e.host);
      if (!host) continue;
      var filePath = typeof d.filePath === 'string' ? d.filePath.trim() : '';
      var unresolved = d.unresolved === true;
      var unsaved = !unresolved && (_isTruthyFlag(d.unsaved) || (!filePath && !!d.title));
      if (!unsaved && !filePath && !unresolved) continue;
      if (!unsaved && fileExists && !unresolved) {
        var exists = false;
        try { exists = !!fileExists(filePath); } catch (err) { exists = false; }
        if (!exists) continue;
      }
      var updatedAtMs = (d.updatedAtMs != null && parseTimestampMs(d.updatedAtMs)) || entryTs;
      var active = _isTruthyFlag(d.active);
      var activeAtMs = parseTimestampMs(d.activeAtMs) || 0;
      var legacyActive = _isTruthyFlag(d._legacyActiveAt);
      // 旧插件（无 activeAtMs）兼容：心跳代表其活动时间；新 docs 协议心跳绝不出现在 activeAtMs
      if (!activeAtMs && (legacyActive || _isTruthyFlag(e._legacyActiveAtFallback))) {
        activeAtMs = Math.max(updatedAtMs, entryTs);
        legacyActive = true;
      }
      var doc = {
        host: host,
        hostLabel: hostLabel(host),
        docId: typeof d.docId === 'string' ? d.docId.trim() : '',
        filePath: unsaved ? '' : filePath,
        unsaved: unsaved,
        title: unsaved ? (String(d.title || '').trim() || '无标题项目')
          : (String(d.title || '').trim() || baseName(filePath)),
        projectPath: d.projectPath || '',
        projectName: d.projectName || '',
        active: active,
        updatedAtMs: updatedAtMs,
        activeAtMs: activeAtMs || 0,
        _legacyActiveAt: legacyActive
      };
      if (unresolved) doc.unresolved = true;
      doc.docKey = openDocKey(doc);
      var prev = byKey[doc.docKey];
      if (!prev) {
        byKey[doc.docKey] = doc;
      } else {
        var keepDoc = (doc.updatedAtMs > prev.updatedAtMs || (doc.updatedAtMs === prev.updatedAtMs && doc.active && !prev.active)) ? doc : prev;
        var dropDoc = keepDoc === doc ? prev : doc;
        var bothLegacyActive = !!prev._legacyActiveAt && !!doc._legacyActiveAt;
        keepDoc.active = !!(prev.active || doc.active);
        keepDoc.activeAtMs = Math.max(prev.activeAtMs || 0, doc.activeAtMs || 0);
        keepDoc.updatedAtMs = Math.max(prev.updatedAtMs || 0, doc.updatedAtMs || 0);
        keepDoc._legacyActiveAt = bothLegacyActive;
        if (!keepDoc.projectPath && dropDoc.projectPath) keepDoc.projectPath = dropDoc.projectPath;
        if (!keepDoc.projectName && dropDoc.projectName) keepDoc.projectName = dropDoc.projectName;
        byKey[doc.docKey] = keepDoc;
      }
    }
  }
  var out = [];
  for (var k in byKey) {
    if (Object.prototype.hasOwnProperty.call(byKey, k)) out.push(byKey[k]);
  }
  out.sort(function (a, b) {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (b.activeAtMs !== a.activeAtMs) return b.activeAtMs - a.activeAtMs;
    var ha = HOST_ORDER[a.host] == null ? 99 : HOST_ORDER[a.host];
    var hb = HOST_ORDER[b.host] == null ? 99 : HOST_ORDER[b.host];
    if (ha !== hb) return ha - hb;
    return String(a.docKey).localeCompare(String(b.docKey));
  });
  return out;
}

/* 跟随活动工程：默认取激活文档（多宿主同时激活取最近激活/上报）；无激活标记取最近活动；pinnedDocKey 匹配时固定该文档。 */
function pickFocusedDoc(openDocs, opts) {
  var o = opts || {};
  var docs = openDocs || [];
  if (o.pinnedDocKey) {
    for (var p = 0; p < docs.length; p++) {
      if (openDocKey(docs[p]) === o.pinnedDocKey) return docs[p];
    }
  }
  var pool = [];
  var i;
  for (i = 0; i < docs.length; i++) {
    if (docs[i] && docs[i].active) pool.push(docs[i]);
  }
  if (!pool.length) pool = docs.slice();
  var best = null;
  for (i = 0; i < pool.length; i++) {
    var c = pool[i];
    if (!c) continue;
    if (!best) { best = c; continue; }
    if ((c.activeAtMs || 0) !== (best.activeAtMs || 0)) {
      if ((c.activeAtMs || 0) > (best.activeAtMs || 0)) best = c;
      continue;
    }
    // 激活时间相同：固定按宿主顺序 + docKey 排序，不使用心跳 updatedAtMs（避免心跳互换焦点）
    var hc = HOST_ORDER[c.host] == null ? 99 : HOST_ORDER[c.host];
    var hb = HOST_ORDER[best.host] == null ? 99 : HOST_ORDER[best.host];
    if (hc !== hb) { if (hc < hb) best = c; continue; }
    if (String(openDocKey(c)).localeCompare(String(openDocKey(best))) < 0) best = c;
  }
  return best || null;
}

/* 文档集合稳定签名（不含心跳时间戳/活动时间）：集合增删、激活切换、保存路径/标题/归属变化才触发刷新。 */
function openDocsSignature(openDocs) {
  var docs = openDocs || [];
  var parts = [];
  for (var i = 0; i < docs.length; i++) {
    var d = docs[i];
    if (!d) continue;
    var activeAtSig = '';
    if (!_isTruthyFlag(d._legacyActiveAt) && d.activeAtMs) activeAtSig = String(Math.round(Number(d.activeAtMs) || 0));
    parts.push([
      openDocKey(d),
      d.active ? '1' : '0',
      activeAtSig,
      _isTruthyFlag(d.unsaved) ? '1' : '0',
      normPathKey(d.filePath || ''),
      d.title || '',
      normPathKey(d.projectPath || ''),
      d.projectName || '',
      normalizeHost(d.host)
    ].join('~'));
  }
  parts.sort();
  return parts.join('||');
}

function normPathKey(p) {
  return String(p == null ? '' : p).trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}
function cleanRelPath(p) {
  return String(p == null ? '' : p).replace(/\//g, '\\').replace(/^\\+/, '');
}
function relativeInProject(projectPath, filePath) {
  var rel = '';
  try { rel = pathMod.relative(pathMod.resolve(projectPath), pathMod.resolve(filePath)); } catch (e) { rel = ''; }
  if (!rel || rel === '..' || rel.indexOf('..\\') === 0 || rel.indexOf('../') === 0 || pathMod.isAbsolute(rel)) return '';
  return cleanRelPath(rel);
}
function isInsideOrEqual(parent, child) {
  var p = normPathKey(parent);
  var c = normPathKey(child);
  if (!p || !c) return false;
  return c === p || c.indexOf(p + '\\') === 0;
}
function findProjectForPath(projects, filePath) {
  var best = null;
  var bestLen = -1;
  for (var i = 0; i < (projects || []).length; i++) {
    var p = projects[i];
    if (!p || !p.path) continue;
    if (!isInsideOrEqual(p.path, filePath)) continue;
    var len = normPathKey(p.path).length;
    if (len > bestLen) { best = p; bestLen = len; }
  }
  return best;
}
function baseName(p) {
  var s = String(p == null ? '' : p).replace(/[\\/]+$/, '');
  var i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  return i >= 0 ? s.slice(i + 1) : s;
}

/* 上报状态 → 当前激活项目 / 其他项目 / 未保存新工程 / 未检测到。
 * 已保存工程：路径不属于任何受管项目或文件不存在均视为未检测到。
 * 未保存新工程：不要求 filePath 存在；按 projectPath 归属受管/激活项目，无 projectPath 也保留展示与待迁移备注。 */
function resolveCurrentOpen(status, projects, activeProject, opts) {
  var o = opts || {};
  var none = { status: 'none' };
  if (!status) return none;
  var isUnsaved = _isTruthyFlag(status.unsaved);
  if (isUnsaved) {
    var repProjPath = typeof status.projectPath === 'string' ? status.projectPath.trim() : '';
    var owner = repProjPath ? findProjectForPath(projects, repProjPath) : null;
    var isActive = !!(activeProject && owner && normPathKey(activeProject.path) === normPathKey(owner.path));
    var title = (typeof status.title === 'string' && status.title.trim())
      ? status.title.trim()
      : ((typeof status.projectTitle === 'string' && status.projectTitle.trim()) ? status.projectTitle.trim() : '无标题项目');
    var projectPath = owner ? owner.path : repProjPath;
    var projectName = owner ? (owner.name || '') : (status.projectName || (repProjPath ? baseName(repProjPath) : ''));
    return {
      status: 'unsaved',
      unsaved: true,
      host: status.host || '',
      hostLabel: status.hostLabel || hostLabel(status.host),
      docId: typeof status.docId === 'string' ? status.docId.trim() : '',
      title: title,
      filePath: '',
      fileName: '',
      relPath: '',
      projectId: owner ? (owner.id || '') : '',
      projectName: projectName,
      projectPath: projectPath,
      projectStatus: owner ? (isActive ? 'active' : 'other') : 'none',
      engRelPath: '',
      matchedEngineering: false
    };
  }
  if (!status.filePath) return none;
  if (typeof o.fileExists === 'function') {
    var ok = false;
    try { ok = !!o.fileExists(status.filePath); } catch (e) { ok = false; }
    if (!ok) return none;
  }
  var ownerSaved = findProjectForPath(projects, status.filePath);
  if (!ownerSaved) return none;
  var rel = relativeInProject(ownerSaved.path, status.filePath);
  if (!rel) return none;
  var isActiveSaved = !!(activeProject && normPathKey(activeProject.path) === normPathKey(ownerSaved.path));
  return {
    status: isActiveSaved ? 'active' : 'other',
    unsaved: false,
    host: status.host || '',
    hostLabel: status.hostLabel || hostLabel(status.host),
    docId: typeof status.docId === 'string' ? status.docId.trim() : '',
    title: '',
    filePath: status.filePath,
    fileName: baseName(status.filePath),
    relPath: rel,
    projectId: ownerSaved.id || '',
    projectName: ownerSaved.name || '',
    projectPath: ownerSaved.path,
    engRelPath: '',
    matchedEngineering: false
  };
}

function sameRelPath(a, b) {
  return cleanRelPath(a).toLowerCase() === cleanRelPath(b).toLowerCase();
}

/* 从现有文件名解析出 P / O / V / D / A，并记录 O 在文件名中的位置。
 * 主窗口改名与悬浮球简写显示共用同一口径，保证行为一致。 */
function parseEngineeringName(stem, kind, opts) {
  var out = { matched: false, content: '', contentStart: 0, contentEnd: 0, version: '', date: '', author: '', prefix: '' };
  var verPat = '(V(?:F|\\d{2}(?:_\\d{2})?))';
  var m = null;

  if (opts && opts.draft) {
    m = stem.match(/^(.*)_(\d{8})_(\d{2,3})$/);
    if (m) {
      out.matched = true;
      out.content = m[1];
      out.contentStart = 0;
      out.contentEnd = m[1].length;
      out.date = m[2];
      out.seq = m[3];
      return out;
    }
    var draftSimple = simpleParseForQuicknote(stem);
    if (draftSimple) return draftSimple;
    out.content = stem;
    out.contentStart = 0;
    out.contentEnd = stem.length;
    return out;
  }

  if (kind === 'AE' || kind === 'C4D' || kind === 'BL') {
    var tag = kind === 'AE' ? 'AE' : 'CG';
    m = stem.match(new RegExp('^(.*?)_' + tag + '_(.+)' + '_' + verPat + '_([^_\\\\/]+)$'));
    if (m) {
      out.matched = true;
      out.prefix = m[1];
      out.content = m[2];
      out.contentStart = m[1].length + tag.length + 2; // _AE_ / _CG_
      out.contentEnd = out.contentStart + m[2].length;
      out.version = m[3];
      out.author = m[4];
      return out;
    }
  }

  if (kind === 'PR') {
    // 完整 PR 模板：{P}{_O}_{V}_{D}_{A}
    m = stem.match(new RegExp('^(.*?)_' + verPat + '_(\\d{8})_([^_\\\\/]+)$'));
    if (m) {
      out.matched = true;
      out.prefix = m[1];
      out.version = m[2];
      out.date = m[3];
      out.author = m[4];
      var pre = m[1];
      var idx = pre.indexOf('_');
      if (idx >= 0) {
        out.content = pre.slice(idx + 1);
        out.contentStart = idx + 1;
      } else {
        out.content = '';
        out.contentStart = pre.length;
      }
      out.contentEnd = out.contentStart + out.content.length;
      return out;
    }
    // 旧文件缺少日期：{P}_(O_)_{V}_{A}
    m = stem.match(new RegExp('^(.*?)_' + verPat + '_([^_\\\\/]+)$'));
    if (m) {
      out.matched = true;
      out.prefix = m[1];
      out.version = m[2];
      out.author = m[3];
      var preOld = m[1];
      var idxOld = preOld.indexOf('_');
      if (idxOld >= 0) {
        out.content = preOld.slice(idxOld + 1);
        out.contentStart = idxOld + 1;
      } else {
        out.content = '';
        out.contentStart = preOld.length;
      }
      out.contentEnd = out.contentStart + out.content.length;
      return out;
    }
  }

  /* 简洁命名兼容：内容名_MMDD[_序号]；标准模板匹配优先，不会把标准名误判为简洁名。 */
  var simpleRes = simpleParseForQuicknote(stem);
  if (simpleRes) return simpleRes;

  out.content = stem.replace(/_V(?:F|\d{2}(?:_\d{2})?)(?:_.*)?$/i, '');
  out.contentStart = 0;
  out.contentEnd = out.content.length;
  return out;
}

/* 工程显示名：标准命名显示「{O} · {V}」，其余原样去掉最后一个扩展名（path.extname 语义）。 */
function engineeringDisplayName(fileName, kind) {
  var name = String(fileName == null ? '' : fileName);
  if (!name) return '';
  var k = String(kind == null ? '' : kind).toUpperCase();
  var ext = pathMod.extname(name);
  var stem = ext ? name.slice(0, name.length - ext.length) : name;
  var parsed = parseEngineeringName(stem, k);
  if (parsed.matched && parsed.content) {
    return parsed.version ? (parsed.content + ' · ' + parsed.version) : parsed.content;
  }
  return stem;
}

/* 追加速记：原备注末尾另起一行 \n + 新文本；不添加时间戳、不改动原有多行文本。 */
function appendQuickNote(existingNote, input, limit) {
  var max = limit == null ? NOTE_LIMIT : Number(limit);
  var base = existingNote == null ? '' : String(existingNote);
  var text = input == null ? '' : String(input);
  text = text.replace(/\r\n?/g, '\n').trim();
  if (!text) return { ok: false, code: 'empty', error: '请输入备注内容' };
  var baseNorm = base.replace(/\r\n?/g, '\n');
  var combined = baseNorm ? (baseNorm + '\n' + text) : text;
  if (combined.length > max) {
    return {
      ok: false,
      code: 'too_long',
      error: '该工程备注超过 ' + max + ' 字上限，请到主窗口整理后再添加'
    };
  }
  return { ok: true, note: combined, appended: text };
}

function noteSummary(note) {
  var raw = String(note == null ? '' : note).replace(/\r\n?/g, '\n');
  var lines = raw.split('\n');
  for (var i = lines.length - 1; i >= 0; i--) {
    var s = lines[i].trim();
    if (s) return s;
  }
  return '';
}

function resolveProjectRelFull(projectPath, relPath) {
  var clean = cleanRelPath(relPath);
  if (!clean) return '';
  var segs = clean.split('\\');
  for (var i = 0; i < segs.length; i++) {
    if (!segs[i] || segs[i] === '.' || segs[i] === '..') return '';
  }
  var full = pathMod.resolve(projectPath, segs.join(pathMod.sep));
  if (!isInsideOrEqual(projectPath, full)) return '';
  if (normPathKey(projectPath) === normPathKey(full)) return '';
  return full;
}

/* 最近备注：仅 note 非空；若提供 projectPath + fileExists，则按工程根实际校验 relPath
 * 仍是存在的文件（排除已删除/目录；已扫描到的工程文件直接视为存在，减少重复 stat）。
 * noteUpdatedAt 优先（缺失时回退旧 updatedAt，兼容旧数据）；
 * 按 noteUpdatedAt 倒序，同一工程只占 1 条，最多 3 条；只改星标不会改 noteUpdatedAt。 */
function buildRecentNotes(noteItems, engRows, limit, nowMs, opts) {
  var max = limit == null ? RECENT_LIMIT : Number(limit);
  var o = opts || {};
  var projectPath = o.projectPath ? String(o.projectPath) : '';
  var fileExistsFn = typeof o.fileExists === 'function' ? o.fileExists : null;
  var checkExists = !!(projectPath && fileExistsFn);
  var existsCache = new Map();
  function noteRelExists(cleanRel, key) {
    if (!checkExists) return true;
    if (existsCache.has(key)) return existsCache.get(key);
    var full = resolveProjectRelFull(projectPath, cleanRel);
    var ok = false;
    if (full) {
      try { ok = !!fileExistsFn(full); } catch (e) { ok = false; }
    }
    existsCache.set(key, ok);
    return ok;
  }
  var engByRel = new Map();
  for (var i = 0; i < (engRows || []).length; i++) {
    var er = engRows[i];
    if (er && er.relPath) engByRel.set(cleanRelPath(er.relPath).toLowerCase(), er);
  }
  var byKey = new Map();
  var seq = 0;
  for (var j = 0; j < (noteItems || []).length; j++) {
    var it = noteItems[j];
    if (!it || !it.relPath) continue;
    var full = String(it.note == null ? '' : it.note);
    if (!full.trim()) continue;
    var cleanRel = cleanRelPath(it.relPath);
    if (!cleanRel) continue;
    var key = cleanRel.toLowerCase();
    // 扫描结果里的工程文件本轮刚从磁盘确认存在；其余路径按项目根实际 stat（isFile）校验
    if (checkExists && !engByRel.has(key) && !noteRelExists(cleanRel, key)) continue;
    var rawTime = it.noteUpdatedAt ? it.noteUpdatedAt : (it.updatedAt ? it.updatedAt : '');
    var timeMs = parseTimestampMs(rawTime);
    var eng = engByRel.get(key) || null;
    var row = {
      relPath: eng && eng.relPath ? eng.relPath : cleanRel,
      fileName: eng && (eng.fileName || eng.name) ? (eng.fileName || eng.name) : baseName(it.relPath),
      kind: eng && eng.kind ? eng.kind : (it.kind || ''),
      mark: eng ? (eng.mark || '') : (it.star || ''),
      displayName: eng && eng.displayName ? eng.displayName : '',
      mtimeMs: eng && Number.isFinite(Number(eng.mtimeMs)) ? Number(eng.mtimeMs) : 0,
      mtimeLabel: eng && typeof eng.mtimeLabel === 'string' ? eng.mtimeLabel : '',
      summary: noteSummary(full),
      fullNote: full,
      timeRaw: rawTime,
      timeMs: timeMs,
      timeLabel: formatTimeLabel(timeMs, nowMs) || String(rawTime || ''),
      _seq: seq++
    };
    var prev = byKey.get(key);
    if (!prev) { byKey.set(key, row); continue; }
    if (timeMs > prev.timeMs || (timeMs === prev.timeMs && row._seq > prev._seq)) byKey.set(key, row);
  }
  var list = Array.from(byKey.values()).filter(function (r) { return !!r.summary; });
  list.sort(function (a, b) {
    if (b.timeMs !== a.timeMs) return b.timeMs - a.timeMs;
    return a._seq - b._seq;
  });
  return list.slice(0, max).map(function (r) {
    var displayName = r.displayName || engineeringDisplayName(r.fileName, r.kind);
    var mtimeLabel = r.mtimeLabel || (r.mtimeMs > 0 ? formatTimeLabel(r.mtimeMs, nowMs) : '');
    return {
      relPath: r.relPath,
      fileName: r.fileName,
      kind: r.kind,
      mark: r.mark,
      displayName: displayName,
      mtimeMs: r.mtimeMs,
      mtimeLabel: mtimeLabel,
      summary: r.summary,
      fullNote: r.fullNote,
      timeRaw: r.timeRaw,
      timeLabel: r.timeLabel
    };
  });
}

/* 工程备忘.txt：与 ae/c4d/blender 插件写入格式保持一致（插件原有 updatedAt 排序不变）。 */
function buildMemoText(items) {
  var rankOf = function (star) { return star === 'main' ? 0 : (star === 'key' ? 1 : (star === 'test' ? 3 : 2)); };
  var arr = Array.isArray(items) ? items.slice() : [];
  arr.sort(function (a, b) {
    var sa = a && a.updatedAt != null ? String(a.updatedAt) : '';
    var sb = b && b.updatedAt != null ? String(b.updatedAt) : '';
    if (sa === sb) return 0;
    return sa > sb ? -1 : 1;
  });
  arr.sort(function (a, b) { return rankOf(a && a.star) - rankOf(b && b.star); });
  var lines = [
    '项目重点工程与版本备忘（由《项目规范助手》自动同步）',
    '================================================'
  ];
  for (var i = 0; i < arr.length; i++) {
    var it = arr[i] || {};
    var star = it.star || '';
    var tag = star === 'main' ? '[★主工程]' : (star === 'key' ? '[☆重点]' : (star === 'test' ? '[测试]' : '[备注]'));
    var rel = cleanRelPath(it.relPath || '');
    var fn = baseName(rel);
    var rawNote = String(it.note == null ? '' : it.note).replace(/\r\n?/g, '\n');
    var noteLines = [];
    var split = rawNote.split('\n');
    for (var j = 0; j < split.length; j++) {
      if (split[j].trim()) noteLines.push(split[j].replace(/\s+$/, ''));
    }
    if (noteLines.length <= 1) {
      var tail = noteLines.length === 1 ? (' —— ' + noteLines[0]) : '';
      lines.push(tag + ' [' + (it.kind || '') + '] ' + fn + tail);
    } else {
      lines.push(tag + ' [' + (it.kind || '') + '] ' + fn);
      for (var k = 0; k < noteLines.length; k++) lines.push('   ' + noteLines[k]);
    }
    lines.push('   路径: ' + rel + '  (更新: ' + (it.updatedAt || '') + ')');
  }
  if (!arr.length) lines.push('（暂无重点工程标注或备注）');
  return lines.join('\n') + '\n';
}

/* ------------------------------------------------------------------ */
/* 悬浮球位置与面板布局（多显示器工作区）                          */
/* ------------------------------------------------------------------ */

function normalizeAreas(workAreas) {
  var out = [];
  for (var i = 0; i < (workAreas || []).length; i++) {
    var w = workAreas[i];
    if (!w) continue;
    var x = Number(w.x), y = Number(w.y), width = Number(w.width), height = Number(w.height);
    if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) continue;
    out.push({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
  }
  return out;
}
function rectOverlapArea(a, b) {
  var x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  var x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}
function rectDistance(a, b) {
  var dx = 0, dy = 0;
  if (a.x + a.w < b.x) dx = b.x - (a.x + a.w);
  else if (b.x + b.w < a.x) dx = a.x - (b.x + b.w);
  if (a.y + a.h < b.y) dy = b.y - (a.y + a.h);
  else if (b.y + b.h < a.y) dy = a.y - (b.y + b.h);
  return dx * dx + dy * dy;
}
function workAreaRect(w) { return { x: w.x, y: w.y, w: w.width, h: w.height }; }

function pickWorkAreaForBall(ballPos, workAreas, primaryWorkArea) {
  var areas = normalizeAreas(workAreas);
  if (!areas.length) return null;
  var ballRect = { x: ballPos.x, y: ballPos.y, w: BALL_WINDOW_SIZE, h: BALL_WINDOW_SIZE };
  var primaryKey = primaryWorkArea ? normAreaKey(primaryWorkArea) : '';
  var best = null, bestArea = -1, bestDist = Infinity;
  for (var i = 0; i < areas.length; i++) {
    var w = areas[i];
    var ov = rectOverlapArea(ballRect, workAreaRect(w));
    var dist = rectDistance(ballRect, workAreaRect(w));
    if (ov > bestArea || (ov === bestArea && ov > 0 && !best) || (ov === bestArea && ov > 0 && primaryKey && normAreaKey(w) === primaryKey)) {
      best = w; bestArea = ov; bestDist = dist;
    } else if (ov === 0 && bestArea <= 0 && (dist < bestDist || (dist === bestDist && primaryKey && normAreaKey(w) === primaryKey))) {
      best = w; bestDist = dist;
    }
  }
  return best || areas[0];
}
function normAreaKey(w) {
  return [round(w.x), round(w.y), round(w.width), round(w.height)].join(',');
}
function pickWorkAreaForPoint(x, y, workAreas, primaryWorkArea) {
  var areas = normalizeAreas(workAreas);
  if (!areas.length) return null;
  var primaryKey = primaryWorkArea ? normAreaKey(primaryWorkArea) : '';
  for (var i = 0; i < areas.length; i++) {
    var w = areas[i];
    if (x >= w.x && x < w.x + w.width && y >= w.y && y < w.y + w.height) return w;
  }
  if (primaryKey) {
    for (var j = 0; j < areas.length; j++) if (normAreaKey(areas[j]) === primaryKey) return areas[j];
  }
  return areas[0];
}

function defaultBallPos(workAreas, primaryWorkArea) {
  var w = primaryWorkArea ? normalizeAreas([primaryWorkArea])[0] : null;
  if (!w) w = normalizeAreas(workAreas)[0];
  if (!w) return { x: 40, y: 40 };
  var maxX = w.x + Math.max(0, w.width - BALL_WINDOW_SIZE);
  var maxY = w.y + Math.max(0, w.height - BALL_WINDOW_SIZE);
  return {
    x: clamp(Math.round(w.x + w.width - BALL_WINDOW_SIZE - 24), w.x, maxX),
    y: clamp(Math.round(w.y + w.height - BALL_WINDOW_SIZE - 24), w.y, maxY)
  };
}

function clampBallPos(pos, workAreas, primaryWorkArea) {
  var areas = normalizeAreas(workAreas);
  if (!areas.length) {
    var p0 = pos && isFinite(Number(pos.x)) && isFinite(Number(pos.y)) ? { x: round(pos.x), y: round(pos.y) } : { x: 40, y: 40 };
    return p0;
  }
  var fallback = defaultBallPos(areas, primaryWorkArea);
  var candidate = (pos && isFinite(Number(pos.x)) && isFinite(Number(pos.y))) ? { x: round(pos.x), y: round(pos.y) } : fallback;
  var wa = pickWorkAreaForBall(candidate, areas, primaryWorkArea);
  var maxX = wa.x + Math.max(0, wa.width - BALL_WINDOW_SIZE);
  var maxY = wa.y + Math.max(0, wa.height - BALL_WINDOW_SIZE);
  return { x: clamp(candidate.x, wa.x, maxX), y: clamp(candidate.y, wa.y, maxY) };
}

function unionRects(rects) {
  var x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (var i = 0; i < rects.length; i++) {
    var r = rects[i];
    if (!r) continue;
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
}
function localRect(rect, win) {
  return { left: Math.round(rect.x - win.x), top: Math.round(rect.y - win.y), width: Math.round(rect.w), height: Math.round(rect.h) };
}

/* mode: 'closed' | 'open'。RC46 两窗口布局：球窗口与面板窗口完全独立，各自只承载自己的视觉。
 *  - 球窗口：固定 BALL_WINDOW_SIZE×BALL_WINDOW_SIZE（60px 球 + 四边 BALL_PAD 阴影留边），关闭/展开都位于 ballPos，
 *    不随面板开合移动（打开/关闭/切页签/进详情/改面板尺寸都不改球窗口 bounds）；
 *  - 面板窗口（仅 open）：加不对称阴影留边（左右 PANEL_SHADOW_PAD_X / 顶 PANEL_SHADOW_PAD_TOP / 底 PANEL_SHADOW_PAD_BOTTOM）
 *    作为窗口尺寸；panel 为面板可视矩形在面板窗口内的局部矩形，panelVisual 为面板可视矩形屏幕坐标。
 *    摆放规则：
 *      1) 水平展开（side 'right' | 'left'）：球可视区左/右空间足够（need = PANEL_W + PANEL_GAP + padX - BALL_PAD）时，
 *         面板可视区顶对齐球可视顶、与球可视边相距 PANEL_GAP（18px）、按工作区夹取并左右换边。
 *         此布局下 panelVisual 与球窗口 24px 阴影留边有 6px 重叠（40 => 102..108），属面板 12px 内边距、无控件；
 *         球窗口（moveTop）在面板窗口之上，透明区不可点（见 design.md RC46 说明）。
 *      2) 垂直摆放（side 'top' | 'bottom'，RC46 复核 P2-1/P2-3 窄工作区）：两侧空间都不足时改为面板放在球窗口正上方或正下方
 *         （按工作区剩余高度选较大侧），水平居中于球可视区并夹在工作区内；高度 panelH 按该侧剩余高度收缩（≤ PANEL_H），
 *         保证 panelVisual 与 ballWindow 完全不相交（球窗口透明区不会盖住面板内容/吞掉真实点击），面板窗口仍完整位于工作区内。
 *         RC46 复核 N-1：垂直摆放要求该侧剩余高度 ≥ PANEL_MIN_H（340，面板内容可用下限）；不足时不采用垂直（否则 tab-body /
 *         输入框 / 保存行坍缩为 0）。
 *      3) 水平回退（branch 'fallback'，RC46 复核 N-1）：两侧剩余高度都 < PANEL_MIN_H 时回到水平摆放，panelH =
 *         min(PANEL_H, wa.height - padTop - padBottom)（≥ 340 需 wa.height ≥ 416），左右都试选与球窗口重叠面积更小的一侧。
 *         回退摆放下 panelVisual/panelWindow 与球窗口矩形仍可能重叠（窄工作区无法在 360 宽面板两侧都容下球窗口），
 *         由主进程球窗口动态点击穿透（仅球可视 60×60 接收鼠标，透明留边不吞点击；见 quicknote-ball.js）保证面板控件真实可点。
 *  - branch: 'horizontal'（标准水平）| 'vertical'（垂直）| 'fallback'（水平回退）| 'closed'（收起态），供回归网格自检区分。
 *  - window 保留为两窗口并集（仅兼容旧断言/调试，不再作为任何真实窗口的 bounds）。 */
function computeLayout(opts) {
  var o = opts || {};
  var areas = normalizeAreas(o.workAreas);
  var primary = o.primaryWorkArea || null;
  var rawPos = o.ballPos && isFinite(Number(o.ballPos.x)) && isFinite(Number(o.ballPos.y))
    ? o.ballPos : defaultBallPos(areas, primary);
  var ballPos = clampBallPos(rawPos, areas, primary);
  var wa = pickWorkAreaForBall(ballPos, areas, primary) || { x: 0, y: 0, width: 1920, height: 1040 };
  var ballOuter = { x: ballPos.x, y: ballPos.y, w: BALL_WINDOW_SIZE, h: BALL_WINDOW_SIZE };
  var ballVisual = { x: ballPos.x + BALL_PAD, y: ballPos.y + BALL_PAD, w: BALL_VISUAL_SIZE, h: BALL_VISUAL_SIZE };
  var mode = o.mode === 'open' ? 'open' : 'closed';
  var ballWindow = { x: ballPos.x, y: ballPos.y, width: BALL_WINDOW_SIZE, height: BALL_WINDOW_SIZE };
  var win = { x: ballPos.x, y: ballPos.y, w: BALL_WINDOW_SIZE, h: BALL_WINDOW_SIZE };
  var side = 'right';
  var branch = mode === 'open' ? 'horizontal' : 'closed';
  var panelWindow = null;
  var panelLocal = null;
  var panelVisualOut = null;

  if (mode === 'open') {
    var padX = PANEL_SHADOW_PAD_X, padTop = PANEL_SHADOW_PAD_TOP, padBottom = PANEL_SHADOW_PAD_BOTTOM;
    var maxPanelH = Math.max(180, wa.height - padTop - padBottom);
    var panelH = Math.min(PANEL_H, maxPanelH);
    /* 从球可视区右/左边缘算起，容纳面板可视宽 + 可视间距 + 面板阴影留边（面板窗口与球窗口重叠部分由两层各自透明留边承载）。 */
    var need = PANEL_W + PANEL_GAP + padX - BALL_PAD;
    var spaceRight = (wa.x + wa.width) - (ballOuter.x + ballOuter.w);
    var spaceLeft = ballOuter.x - wa.x;
    var minX = wa.x + padX;
    var maxX = wa.x + wa.width - PANEL_W - padX;
    var minY = wa.y + padTop;
    var maxY = wa.y + wa.height - panelH - padBottom;
    var panelX, panelY;
    if (spaceRight >= need || spaceLeft >= need) {
      /* 标准水平展开（side right/left）：保持不变（18px 可视间距；与球窗口 24px 阴影留边重叠 6px 属面板内边距）。 */
      side = spaceRight >= need ? 'right' : 'left';
      panelX = side === 'right' ? ballVisual.x + ballVisual.w + PANEL_GAP : ballVisual.x - PANEL_GAP - PANEL_W;
      panelX = maxX >= minX ? clamp(panelX, minX, maxX) : wa.x;
      panelY = maxY >= minY ? clamp(ballVisual.y, minY, maxY) : wa.y;
      panelX = Math.round(panelX);
      panelY = Math.round(panelY);
    } else {
      /* RC46 复核 P2-1：窄工作区（两侧空间都 < need）→ 垂直摆放，面板放在球窗口正上方或正下方（按剩余高度选较大侧），
       * 高度按剩余空间收缩，保证 panelVisual 与 ballWindow 不相交（面板可视区不得被球窗口透明区盖住/吞点击），
       * 面板窗口（可视区 + 阴影留边）仍完整位于工作区内。 */
      var vertTop = wa.y + padTop;                       /* 面板窗口顶 = 可视顶 - padTop ≥ wa.y */
      var vertBottom = wa.y + wa.height - padBottom;     /* 面板窗口底 = 可视底 + padBottom ≤ wa.y + wa.height */
      var availAbove = ballOuter.y - vertTop;            /* 球窗口上方可用高度（面板可视区 + padBottom 以上可占） */
      var availBelow = vertBottom - (ballOuter.y + ballOuter.h);
      var maxAvail = Math.max(availAbove, availBelow);
      if (maxAvail >= PANEL_MIN_H) {
        /* RC46 复核 N-1：仅当单侧剩余高度 ≥ PANEL_MIN_H（340，面板内容可用下限）才用垂直摆放；
         * 否则 tab-body / 输入框 / 保存行会坍缩（旧实现 819×574 → panelH 209 → tab-body 0）。 */
        branch = 'vertical';
        var useAbove = availAbove >= availBelow;
        panelH = Math.min(PANEL_H, maxAvail);
        side = useAbove ? 'top' : 'bottom';
        panelY = useAbove ? (ballOuter.y - panelH) : (ballOuter.y + ballOuter.h);
        panelX = Math.round(ballVisual.x + (ballVisual.w - PANEL_W) / 2);
        panelX = maxX >= minX ? clamp(panelX, minX, maxX) : Math.round(wa.x);
        panelY = Math.round(panelY);
        /* 兜底：四舍五入后若仍与球窗口相交（正常不会发生），推到球窗口外侧，保证不相交优先 */
        var pvBottom = panelY + panelH, pvRight = panelX + PANEL_W;
        if (panelX < ballOuter.x + ballOuter.w && pvRight > ballOuter.x && panelY < ballOuter.y + ballOuter.h && pvBottom > ballOuter.y) {
          if (useAbove) panelY = ballOuter.y - panelH; else panelY = ballOuter.y + ballOuter.h;
        }
      } else {
        /* RC46 复核 N-1：两侧剩余高度都 < PANEL_MIN_H → 水平回退摆放（标准水平夹取公式，panelH 取工作区可用最大高度）。
         * 左右都试选，取与球窗口（108×108 含留边）重叠面积更小的一侧（并列取空间较大侧）；与球窗口的重叠由主进程
         * 球窗口动态点击穿透兜底（球窗口仅 60×60 球可视区命中，透明留边不吞点击；见 quicknote-ball.js）。 */
        branch = 'fallback';
        var horizTry = function (sd) {
          var hx = sd === 'right' ? ballVisual.x + ballVisual.w + PANEL_GAP : ballVisual.x - PANEL_GAP - PANEL_W;
          hx = maxX >= minX ? clamp(hx, minX, maxX) : wa.x;
          var hy = maxY >= minY ? clamp(ballVisual.y, minY, maxY) : wa.y;
          hx = Math.round(hx); hy = Math.round(hy);
          var ox = Math.min(hx + PANEL_W, ballOuter.x + ballOuter.w) - Math.max(hx, ballOuter.x);
          var oy = Math.min(hy + panelH, ballOuter.y + ballOuter.h) - Math.max(hy, ballOuter.y);
          return { side: sd, x: hx, y: hy, ov: (ox > 0 && oy > 0) ? ox * oy : 0 };
        };
        var tryR = horizTry('right'), tryL = horizTry('left');
        var pick = tryL.ov < tryR.ov ? tryL : (tryR.ov < tryL.ov ? tryR : (spaceRight >= spaceLeft ? tryR : tryL));
        side = pick.side;
        panelX = pick.x;
        panelY = pick.y;
      }
    }
    panelX = Math.round(panelX);
    panelY = Math.round(panelY);
    panelVisualOut = { x: panelX, y: panelY, w: PANEL_W, h: panelH };
    var panelExpanded = { x: panelX - padX, y: panelY - padTop, w: PANEL_W + padX * 2, h: panelH + padTop + padBottom };
    panelWindow = {
      x: Math.round(panelExpanded.x),
      y: Math.round(panelExpanded.y),
      width: Math.round(panelExpanded.w),
      height: Math.round(panelExpanded.h)
    };
    panelLocal = localRect(panelVisualOut, panelExpanded);
    win = unionRects([ballOuter, panelExpanded]);
  }

  return {
    mode: mode,
    side: side,
    branch: branch,
    ballPos: { x: ballPos.x, y: ballPos.y },
    workArea: { x: wa.x, y: wa.y, width: wa.width, height: wa.height },
    ballWindow: ballWindow,
    ball: localRect(ballOuter, ballOuter),
    panelWindow: panelWindow,
    panel: panelLocal,
    panelVisual: panelVisualOut,
    window: { x: Math.round(win.x), y: Math.round(win.y), width: Math.round(win.w), height: Math.round(win.h) }
  };
}

/* 产出条布局：以球可视矩形为基准，默认水平居中于球、放在球正上方；
 * 上方放不下（贴屏幕顶）自动落到球下方；始终限制在球所在显示器的工作区内（多屏/DPI 用 DIP 坐标）；
 * 面板打开时若卡片与面板可视区重叠，依次尝试另一侧、面板左/右、面板上/下，尽量不遮挡面板。 */
function computeStripLayout(opts) {
  var o = opts || {};
  var areas = normalizeAreas(o.workAreas);
  var primary = o.primaryWorkArea || null;
  var rawPos = o.ballPos && isFinite(Number(o.ballPos.x)) && isFinite(Number(o.ballPos.y))
    ? o.ballPos : defaultBallPos(areas, primary);
  var ballPos = clampBallPos(rawPos, areas, primary);
  var wa = pickWorkAreaForBall(ballPos, areas, primary) || { x: 0, y: 0, width: 1920, height: 1040 };
  var margin = STRIP_EDGE_MARGIN;
  var ballVisual = { x: ballPos.x + BALL_PAD, y: ballPos.y + BALL_PAD, w: BALL_VISUAL_SIZE, h: BALL_VISUAL_SIZE };
  var cardW = Math.min(STRIP_VISUAL_W, Math.max(160, wa.width - margin * 2));
  var cardH = Math.min(STRIP_VISUAL_H, Math.max(48, wa.height - margin * 2));
  var minX = wa.x + margin;
  var maxX = Math.max(minX, wa.x + wa.width - cardW - margin);
  var minY = wa.y + margin;
  var maxY = Math.max(minY, wa.y + wa.height - cardH - margin);
  var clampX = function (x) { return clamp(Math.round(x), minX, maxX); };
  var clampY = function (y) { return clamp(Math.round(y), minY, maxY); };
  var centerX = clampX(ballVisual.x + (ballVisual.w - cardW) / 2);
  var aboveY = ballVisual.y - STRIP_GAP - cardH;
  var belowY = ballVisual.y + ballVisual.h + STRIP_GAP;
  var fitsAbove = aboveY >= minY && aboveY <= maxY;
  var fitsBelow = belowY >= minY && belowY <= maxY;
  var pr = null;
  if (o.panelOpen && o.panelRect && typeof o.panelRect === 'object') {
    var px = Number(o.panelRect.x), py = Number(o.panelRect.y);
    var pw = Number(o.panelRect.w != null ? o.panelRect.w : o.panelRect.width);
    var ph = Number(o.panelRect.h != null ? o.panelRect.h : o.panelRect.height);
    if (isFinite(px) && isFinite(py) && isFinite(pw) && isFinite(ph) && pw > 0 && ph > 0) {
      pr = { x: px, y: py, w: pw, h: ph };
    }
  }
  /* 默认在球上方居中；球贴近屏幕顶部放不下时改到球下方（不再把上方候选项强制夹回顶部压住球） */
  var candidates = [];
  if (fitsAbove) candidates.push({ x: centerX, y: clampY(aboveY), placement: 'above' });
  if (fitsBelow) candidates.push({ x: centerX, y: clampY(belowY), placement: 'below' });
  if (!candidates.length) {
    candidates.push({ x: centerX, y: clampY(aboveY), placement: 'above' });
    candidates.push({ x: centerX, y: clampY(belowY), placement: 'below' });
  }
  if (pr) {
    var alignY = clampY(ballVisual.y + (ballVisual.h - cardH) / 2);
    candidates.push({ x: clampX(pr.x - STRIP_GAP - cardW), y: alignY, placement: 'left-of-panel' });
    candidates.push({ x: clampX(pr.x + pr.w + STRIP_GAP), y: alignY, placement: 'right-of-panel' });
    candidates.push({ x: centerX, y: clampY(pr.y - STRIP_GAP - cardH), placement: 'above-panel' });
    candidates.push({ x: centerX, y: clampY(pr.y + pr.h + STRIP_GAP), placement: 'below-panel' });
  }
  var ballCx = ballVisual.x + ballVisual.w / 2;
  var ballCy = ballVisual.y + ballVisual.h / 2;
  var ballRect = { x: ballVisual.x, y: ballVisual.y, w: ballVisual.w, h: ballVisual.h };
  var best = null;
  for (var i = 0; i < candidates.length; i++) {
    var c = candidates[i];
    var rect = { x: c.x, y: c.y, w: cardW, h: cardH };
    var overlap = pr ? rectOverlapArea(rect, pr) : 0;
    var overlapBall = rectOverlapArea(rect, ballRect);
    var dx = (rect.x + cardW / 2) - ballCx;
    var dy = (rect.y + cardH / 2) - ballCy;
    var dist = dx * dx + dy * dy;
    /* 避让面板优先，其次不遮挡悬浮球，再取离球最近且默认上方优先 */
    var score = overlap * 1e6 + overlapBall * 1e4 + dist + i * 0.01;
    if (!best || score < best.score) best = { x: c.x, y: c.y, placement: c.placement, overlap: overlap, overlapBall: overlapBall, score: score };
  }
  var card = { x: best.x, y: best.y, w: cardW, h: cardH };
  var win = { x: card.x - STRIP_SHADOW_PAD, y: card.y - STRIP_SHADOW_PAD, w: cardW + STRIP_SHADOW_PAD * 2, h: cardH + STRIP_SHADOW_PAD * 2 };
  return {
    mode: 'strip',
    placement: best.placement,
    ballPos: { x: ballPos.x, y: ballPos.y },
    workArea: { x: wa.x, y: wa.y, width: wa.width, height: wa.height },
    panelRect: pr,
    card: card,
    overlapPanel: best.overlap > 0,
    overlapBall: best.overlapBall > 0,
    window: { x: Math.round(win.x), y: Math.round(win.y), width: Math.round(win.w), height: Math.round(win.h) },
    local: { left: STRIP_SHADOW_PAD, top: STRIP_SHADOW_PAD, width: Math.round(cardW), height: Math.round(cardH) }
  };
}

function isBallPosVisible(pos, workAreas) {
  var areas = normalizeAreas(workAreas);
  if (!areas.length) return true;
  var rect = { x: pos.x, y: pos.y, w: BALL_WINDOW_SIZE, h: BALL_WINDOW_SIZE };
  for (var i = 0; i < areas.length; i++) {
    var wa = workAreaRect(areas[i]);
    if (rect.x >= wa.x && rect.y >= wa.y && rect.x + rect.w <= wa.x + wa.w && rect.y + rect.h <= wa.y + wa.h) return true;
  }
  return false;
}

module.exports = {
  NOTE_LIMIT: NOTE_LIMIT,
  RECENT_LIMIT: RECENT_LIMIT,
  STATUS_TTL_MS: STATUS_TTL_MS,
  STATUS_TTL_BY_HOST: STATUS_TTL_BY_HOST,
  statusTtlMs: statusTtlMs,
  STATUS_HOSTS: STATUS_HOSTS,
  HOST_LABELS: HOST_LABELS,
  BALL_VISUAL_SIZE: BALL_VISUAL_SIZE,
  BALL_WINDOW_SIZE: BALL_WINDOW_SIZE,
  BALL_PAD: BALL_PAD,
  BALL_SHADOW_PAD: BALL_SHADOW_PAD,
  PANEL_W: PANEL_W,
  PANEL_H: PANEL_H,
  PANEL_MIN_H: PANEL_MIN_H,
  PANEL_GAP: PANEL_GAP,
  PANEL_SHADOW_PAD_X: PANEL_SHADOW_PAD_X,
  PANEL_SHADOW_PAD_TOP: PANEL_SHADOW_PAD_TOP,
  PANEL_SHADOW_PAD_BOTTOM: PANEL_SHADOW_PAD_BOTTOM,
  STRIP_VISUAL_W: STRIP_VISUAL_W,
  STRIP_VISUAL_H: STRIP_VISUAL_H,
  STRIP_SHADOW_PAD: STRIP_SHADOW_PAD,
  STRIP_WINDOW_W: STRIP_WINDOW_W,
  STRIP_WINDOW_H: STRIP_WINDOW_H,
  STRIP_GAP: STRIP_GAP,
  STRIP_EDGE_MARGIN: STRIP_EDGE_MARGIN,
  STRIP_AUTO_HIDE_MS: STRIP_AUTO_HIDE_MS,
  normalizeHost: normalizeHost,
  hostLabel: hostLabel,
  parseTimestampMs: parseTimestampMs,
  formatTimeLabel: formatTimeLabel,
  parseStatusRaw: parseStatusRaw,
  pickEffectiveStatus: pickEffectiveStatus,
  openDocKey: openDocKey,
  collectOpenDocs: collectOpenDocs,
  pickFocusedDoc: pickFocusedDoc,
  openDocsSignature: openDocsSignature,
  normPathKey: normPathKey,
  cleanRelPath: cleanRelPath,
  resolveProjectRelFull: resolveProjectRelFull,
  relativeInProject: relativeInProject,
  isInsideOrEqual: isInsideOrEqual,
  findProjectForPath: findProjectForPath,
  baseName: baseName,
  resolveCurrentOpen: resolveCurrentOpen,
  sameRelPath: sameRelPath,
  parseEngineeringName: parseEngineeringName,
  engineeringDisplayName: engineeringDisplayName,
  parseSimpleName: namingCore.parseSimpleName,
  appendQuickNote: appendQuickNote,
  noteSummary: noteSummary,
  buildRecentNotes: buildRecentNotes,
  buildMemoText: buildMemoText,
  normalizeAreas: normalizeAreas,
  pickWorkAreaForBall: pickWorkAreaForBall,
  pickWorkAreaForPoint: pickWorkAreaForPoint,
  defaultBallPos: defaultBallPos,
  clampBallPos: clampBallPos,
  computeLayout: computeLayout,
  computeStripLayout: computeStripLayout,
  isBallPosVisible: isBallPosVisible
};
