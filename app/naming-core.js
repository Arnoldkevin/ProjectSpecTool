'use strict';

/*
 * 命名双模式共享纯函数：
 * - 简洁（默认）：内容名_MMDD[_序号]（例如 基地边缘测试_1201.aep / 基地边缘测试_1201_2.aep）
 * - 标准：沿用 rules.json 的命名模板与版本规则（现有行为）
 *
 * 这里不依赖 Electron，主进程、quicknote 解析与单元测试共用。
 */

const fs = require('fs');
const path = require('path');

const ILLEGAL_CHARS_RE = /[\\/:*?"<>|\u0000-\u001f]/g;
const SIMPLE_NAME_RE = /^(.*)_((?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?:_([1-9]\d*))?$/;

function normalizeNamingMode(value) {
  return value === 'standard' ? 'standard' : 'simple';
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function getTodayMmdd(date) {
  const d = date instanceof Date ? date : new Date();
  return pad2(d.getMonth() + 1) + pad2(d.getDate());
}

function sanitizeContent(raw) {
  let s = String(raw == null ? '' : raw);
  s = s.replace(ILLEGAL_CHARS_RE, '_');
  s = s.replace(/^[\s.]+|[\s.]+$/g, '');
  return s;
}

function prefixList(prefixes) {
  const list = [];
  const push = (v) => {
    if (v == null) return;
    const s = sanitizeContent(v);
    if (s) list.push(s);
  };
  if (Array.isArray(prefixes)) prefixes.forEach(push);
  else push(prefixes);
  // 长前缀优先，避免短前缀先剥离后留下残段。
  const seen = Object.create(null);
  return list
    .sort((a, b) => b.length - a.length)
    .filter((p) => {
      const k = p.toLowerCase();
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    });
}

function stripTrailingStandardParts(input) {
  let s = String(input || '');
  for (let i = 0; i < 4; i++) {
    const before = s;
    // 标准后缀：_V01 / _V01_02 / _VF / _20261203_01 及其后的作者、分辨率等段。
    s = s.replace(/_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$/i, '');
    s = s.replace(/_\d{8}_\d{2,3}(?:_.*)?$/, '');
    s = s.replace(/[. ]+$/g, '');
    if (s === before) break;
  }
  return s;
}

/**
 * 从可编辑名称字段 / 文件名内容中提取简洁模式内容名：
 * - 处理非法字符
 * - 剥离标准文件名模板部件（类型标记、版本、日期序号、作者/分辨率后缀）与项目/客户前缀
 * - 结果为空时回退到 fallback（再为空时回退到清理后的原始输入）
 */
function simpleContentName(raw, prefixes, fallback) {
  let s = sanitizeContent(raw);
  const original = s;
  if (!s) return sanitizeContent(fallback);

  // 完整标准工程名：{P}_AE_{O}_{V}_{A} / {P}_CG_{O}_{V}_{A} / {P}_BL_{O}_{V}_{A}
  const full = /^.+?_(?:AE|CG|BL)_(.+)_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$/i.exec(s);
  if (full && sanitizeContent(full[1])) s = sanitizeContent(full[1]);
  // 标准草稿名：{O}_{YYYYMMDD}_{SEQ}
  const draft = /^(.+)_\d{8}_\d{2,3}$/.exec(s);
  if (draft && sanitizeContent(draft[1])) s = sanitizeContent(draft[1]);

  s = stripTrailingStandardParts(s);

  // 单独的类型标记：{P}_AE_{O}
  const marked = /^.+?_(?:AE|CG|BL)_(.+)$/i.exec(s);
  if (marked && sanitizeContent(marked[1])) s = sanitizeContent(marked[1]);

  // 去除项目/客户前缀（可重复去除，例如 项目_客户_内容）。
  const list = prefixList(prefixes);
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    let guard = 0;
    while (guard++ < 3) {
      if (s.length > p.length && s.slice(0, p.length).toLowerCase() === p.toLowerCase() && s.charAt(p.length) === '_') {
        s = sanitizeContent(s.slice(p.length + 1));
      } else {
        break;
      }
    }
  }

  s = stripTrailingStandardParts(s);
  s = sanitizeContent(s);
  if (s) return s;
  const fb = sanitizeContent(fallback);
  if (fb) return fb;
  return original;
}

function isValidSimpleMmdd(mmdd) {
  const s = String(mmdd || '');
  if (!/^(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(s)) return false;
  const month = parseInt(s.slice(0, 2), 10);
  const day = parseInt(s.slice(2, 4), 10);
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}

function parseSimpleName(stem) {
  const s = String(stem == null ? '' : stem);
  const m = SIMPLE_NAME_RE.exec(s);
  if (!m) return null;
  if (!isValidSimpleMmdd(m[2])) return null;
  const content = m[1];
  if (!content || !content.trim()) return null;
  const seq = m[3] ? parseInt(m[3], 10) : 1;
  if (!Number.isFinite(seq) || seq < 1) return null;
  return { content, mmdd: m[2], seq, bare: !m[3] };
}

function formatSimpleStem(content, mmdd, seq) {
  const n = Number(seq) || 1;
  return n <= 1 ? content + '_' + mmdd : content + '_' + mmdd + '_' + n;
}

function formatSimpleFileName(content, mmdd, seq, ext) {
  return formatSimpleStem(content, mmdd, seq) + (ext ? String(ext) : '');
}

function nameToStem(name) {
  const s = String(name == null ? '' : name);
  const base = s.replace(/^.*[\\/]/, '');
  const dot = base.lastIndexOf('.');
  if (dot > 0) return base.slice(0, dot);
  return base;
}

function nextSimpleSeqFromNames(names, content, mmdd) {
  let max = 0;
  const list = Array.isArray(names) ? names : [];
  const want = String(content == null ? '' : content).toLowerCase();
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    const nm = entry && typeof entry === 'object' ? entry.name : entry;
    const stem = nameToStem(nm);
    const p = parseSimpleName(stem);
    if (!p) continue;
    if (p.content.toLowerCase() === want && p.mmdd === mmdd && p.seq > max) max = p.seq;
  }
  return max + 1;
}

function readDirNamesSafe(dirPath) {
  try {
    return fs.readdirSync(dirPath);
  } catch (e) {
    return [];
  }
}

/**
 * 在指定目录内为 简洁文件名 选择下一个不冲突序号；绝不返回已存在路径。
 * excludePath 用于桌面端改名时排除旧文件自身。
 */
function resolveSimpleTargetInDir(dirPath, content, mmdd, ext, excludePath) {
  const names = readDirNamesSafe(dirPath);
  let seq = nextSimpleSeqFromNames(names, content, mmdd);
  let exclude = '';
  if (excludePath) exclude = path.resolve(excludePath).toLowerCase();
  for (let guard = 0; guard < 10000; guard++) {
    const stem = formatSimpleStem(content, mmdd, seq);
    const fileName = stem + (ext ? String(ext) : '');
    const fullPath = path.join(dirPath, fileName);
    const sameAsExcluded = exclude && path.resolve(fullPath).toLowerCase() === exclude;
    if (!sameAsExcluded && !fs.existsSync(fullPath)) {
      return { seq, stem, fileName, fullPath };
    }
    seq++;
  }
  // 理论上不可达（目录内不可能有上万同内容文件）；仍返回一个带时间戳的兜底名称避免覆盖。
  const stem = formatSimpleStem(content, mmdd, seq);
  const fileName = stem + (ext ? String(ext) : '');
  return { seq, stem, fileName, fullPath: path.join(dirPath, fileName) };
}

/**
 * 渲染序列目录：在父目录下创建 内容名_MMDD[_序号] 子目录，返回目录与序列前缀。
 */
function resolveSimpleDirInParent(parentDir, content, mmdd) {
  const resolved = resolveSimpleTargetInDir(parentDir, content, mmdd, '');
  return {
    seq: resolved.seq,
    stem: resolved.stem,
    dirPath: resolved.fullPath,
    prefix: resolved.fullPath + path.sep
  };
}

module.exports = {
  ILLEGAL_CHARS_RE,
  SIMPLE_NAME_RE,
  isValidSimpleMmdd,
  normalizeNamingMode,
  getTodayMmdd,
  sanitizeContent,
  simpleContentName,
  parseSimpleName,
  formatSimpleStem,
  formatSimpleFileName,
  nameToStem,
  nextSimpleSeqFromNames,
  resolveSimpleTargetInDir,
  resolveSimpleDirInParent
};
