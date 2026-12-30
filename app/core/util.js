'use strict';
/* 通用格式化与容错读取（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    try {
      return JSON.parse(text);
    } catch (e) {
      // 容错：Windows 路径常写成单反斜杠（非法 JSON 转义），把未转义的 \ 补成 \\
      const repaired = text.replace(/\\([^"\\/bfnrtu])/g, '\\\\$1');
      return JSON.parse(repaired);
    }
  } catch (e) {
    return null;
  }
}

function formatSize(bytes) {
  if (bytes == null || isNaN(bytes)) return '—';
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = -1;
  do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
  return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i];
}

function pad2(n) { return String(n).padStart(2, '0'); }

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function todayStamp(d) {
  const x = d || new Date();
  return x.getFullYear() + pad2(x.getMonth() + 1) + pad2(x.getDate());
}

function formatNow() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function formatNowSec() {
  const d = new Date();
  return formatNow() + ':' + pad2(d.getSeconds());
}

/* ------------------------------------------------------------------ */
/* 时间分组                                                            */
/* ------------------------------------------------------------------ */

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfWeek(d) {
  const x = startOfDay(d);
  const day = (x.getDay() + 6) % 7; // 周一=0
  x.setDate(x.getDate() - day);
  return x;
}

function groupKey(mtimeMs, now) {
  const today = startOfDay(now).getTime();
  const m = new Date(mtimeMs);
  const mday = startOfDay(m).getTime();
  if (mday >= today) return 'today';
  if (mday >= today - 86400000) return 'yesterday';
  if (mday >= startOfWeek(now).getTime()) return 'week';
  return 'older';
}

/* 相对时间：今天 / 昨天附具体时分（今天 14:32 / 昨天 09:18）；超过两天显示具体日期
   （同年 月-日 时:分，跨年 年-月-日）。今天/昨天按本地自然日判定，与 groupKey 分组
   同一判定基准。无效时间（0 / 非有限值）统一显示 —。 */
function fmtRelative(mtimeMs, now) {
  const n = now == null ? Date.now() : now;
  const t = Number(mtimeMs);
  if (!isFinite(t) || t <= 0) return '—';
  const d = new Date(t);
  const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const today = startOfDay(n).getTime();
  const mday = startOfDay(d).getTime();
  if (mday >= today) return '今天 ' + hm;
  if (mday >= today - 86400000) return '昨天 ' + hm;
  if (d.getFullYear() === new Date(n).getFullYear()) {
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hm;
  }
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function fmtFull(mtimeMs) {
  const d = new Date(mtimeMs);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

module.exports = {
  readJsonSafe, formatSize, pad2, escapeRegExp, todayStamp, formatNow, formatNowSec, startOfDay,
  startOfWeek, groupKey, fmtRelative, fmtFull,
};
