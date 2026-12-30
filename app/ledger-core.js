'use strict';

/* 项目产出关联 / 台账 2A：纯 Node 核心（主进程与单元测试共用，不依赖 Electron）。
 *
 * 台账文件：<项目根>/.project_ledger.ndjson，UTF-8 无 BOM、LF、每行一条紧凑 JSON 事件。
 * - save   : 工程保存成功（含命名模式 / 旧工程来源 / 新工程文件）
 * - output : 渲染/输出意图（pending）或桌面手动补记（confirmed）
 * - update : 按 targetId 对已有事件打补丁（白名单字段，按文件顺序最后写入者胜）
 *
 * 本模块只做：常量 / 事件构造与校验 / 路径规范化 / 追加 / 读取容错 / 去重 / 折叠 /
 * pending 确认匹配。不读 config，不依赖 Electron。 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LEDGER_FILE = '.project_ledger.ndjson';
const SCHEMA_VERSION = 1;

const HOSTS = ['ae', 'c4d', 'blender', 'desktop'];
const EVENT_TYPES = ['save', 'output', 'update'];
const SAVE_MODES = ['major', 'minor', 'vf', 'draft'];
const NAMING_MODES = ['simple', 'standard'];
const OUTPUT_ACTIONS = [
  'ae_draft', 'ae_handoff', 'ae_render', 'film_draft', 'film_review', 'film_final',
  'cg_render', 'blender_render', 'manual'
];
const OUTPUT_STATES = ['pending', 'confirmed'];
const OUTPUT_STATUSES = ['', 'in_progress', 'final', 'delivered'];
const LINKED_BY = ['', 'auto', 'manual'];
const UPDATE_PATCH_FIELDS = ['note', 'status', 'source', 'linkedBy', 'state', 'produced'];
const SOURCE_KINDS = ['AE', 'C4D', 'BL', 'PR'];
// 兼容 Blender 插件历史写入的 source.kind:"Blender"（原始台账行只追加不改写）。
const SOURCE_KIND_ALIASES = { BLENDER: 'BL' };

const MAX_LINE_BYTES = 16 * 1024;
const MAX_READ_BYTES = 50 * 1024 * 1024;
const MAX_LINES = 200000;
const DEDUP_WINDOW_MS = 60 * 1000;
const PENDING_SLACK_MS = 5000;
const NOTE_MAX = 500;

const ACTION_LABELS = {
  ae_draft: 'AE 小样',
  ae_handoff: 'AE 交付',
  ae_render: 'AE 原生渲染',
  film_draft: '成片草稿',
  film_review: '成片审片',
  film_final: '成片终稿',
  cg_render: 'CG 渲染',
  blender_render: 'Blender 渲染',
  manual: '手动补记'
};
const HOST_LABELS = {
  ae: 'After Effects',
  c4d: 'Cinema 4D',
  blender: 'Blender',
  desktop: '项目规范助手'
};
const STATUS_LABELS = {
  '': '未标记',
  in_progress: '进行中',
  final: '定稿',
  delivered: '已交付'
};
const STATUS_CHOICES = [
  { key: '', label: '未标记' },
  { key: 'in_progress', label: '进行中' },
  { key: 'final', label: '定稿' },
  { key: 'delivered', label: '已交付' }
];

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function toFiniteNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function cleanText(raw, max) {
  if (raw == null) return '';
  let s = String(raw);
  s = s.replace(/\u0000/g, '');
  if (max && s.length > max) s = s.slice(0, max);
  return s;
}
function cleanNote(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.replace(/\r\n?/g, '\n');
  s = s.replace(/\u0000/g, '');
  if (s.length > NOTE_MAX) s = s.slice(0, NOTE_MAX);
  return s;
}
function normalizeExt(raw) {
  if (raw == null) return '';
  let s = String(raw).trim().toLowerCase().replace(/^\.+/, '');
  if (!/^[a-z0-9]{1,12}$/.test(s)) return '';
  return s;
}
function extFromPath(p) {
  const s = String(p || '');
  const base = s.split(/[\\/]/).pop() || '';
  const i = base.lastIndexOf('.');
  if (i <= 0 || i === base.length - 1) return '';
  return normalizeExt(base.slice(i + 1));
}

/* 相对项目根的路径规范化：统一 `/`，保留大小写；拒绝绝对路径 / 盘符 / `..` / 空段 / 控制字符。
 * 返回规范化后的路径；非法返回 null。比较时由调用方统一小写（Windows 大小写不敏感）。 */
function validateRelPath(raw) {
  if (typeof raw !== 'string') return null;
  if (!raw || raw.length > 2048) return null;
  let s = raw.replace(/\\/g, '/');
  if (s.charAt(0) === '/') return null;
  if (/^[A-Za-z]:/.test(s)) return null;
  if (s.indexOf(':') >= 0) return null;
  if (/[\u0000-\u001f]/.test(s)) return null;
  const segs = s.split('/');
  const out = [];
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..') return null;
    if (/[. ]$/.test(seg)) return null;
    out.push(seg);
  }
  if (!out.length) return null;
  return out.join('/');
}
const normalizeRelPath = validateRelPath;

/* 序列前缀：必须是不含路径分隔符的文件名前缀（可带下划线），非空。 */
function isSafePrefix(raw) {
  if (typeof raw !== 'string') return false;
  if (!raw || raw.length > 240) return false;
  if (/[\\/:]/.test(raw)) return false;
  if (/[\u0000-\u001f]/.test(raw)) return false;
  if (raw === '.' || raw === '..') return false;
  return true;
}
function normalizeBasename(raw, max) {
  if (typeof raw !== 'string') return '';
  if (!raw || raw.length > (max || 260)) return '';
  if (/[\\/:]/.test(raw)) return '';
  if (/[\u0000-\u001f]/.test(raw)) return '';
  return raw;
}

/* 绝对路径（项目外原生产出）：只规范化保存，不做存在性检查；统一正斜杠。 */
function normalizeAbsPath(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (!s || s.length > 2048) return null;
  if (/[\u0000-\u001f]/.test(s)) return null;
  const winAbs = /^[A-Za-z]:[\\/]/.test(s) || /^\\\\/.test(s);
  let out;
  if (winAbs) {
    out = path.win32.normalize(s.replace(/\//g, '\\')).replace(/\\/g, '/');
  } else if (s.charAt(0) === '/') {
    out = path.posix.normalize(s);
  } else {
    return null;
  }
  if (out.length > 1 && out.charAt(out.length - 1) === '/') out = out.slice(0, -1);
  if (!out || out === '/' || /^[A-Za-z]:\/?$/.test(out)) return null;
  if (/[\u0000-\u001f]/.test(out)) return null;
  return out;
}

function normalizeProducedStat(out, raw) {
  if (raw.size != null) {
    const size = toFiniteNumber(raw.size);
    if (size == null || size < 0) return false;
    out.size = Math.floor(size);
  }
  if (raw.mtimeMs != null) {
    const mt = toFiniteNumber(raw.mtimeMs);
    if (mt == null || mt <= 0) return false;
    out.mtimeMs = Math.round(mt);
  }
  if (raw.fp != null) {
    const fp = normalizeFp(raw.fp);
    if (!fp) return false;
    out.fp = fp;
  }
  return true;
}

function normalizeSource(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const relPath = validateRelPath(raw.relPath);
  if (!relPath) return undefined;
  const kindRaw = typeof raw.kind === 'string' ? raw.kind.trim().toUpperCase() : '';
  const kind = Object.prototype.hasOwnProperty.call(SOURCE_KIND_ALIASES, kindRaw)
    ? SOURCE_KIND_ALIASES[kindRaw]
    : (SOURCE_KINDS.indexOf(kindRaw) >= 0 ? kindRaw : '');
  return {
    relPath,
    kind,
    contentName: cleanText(raw.contentName, 200),
    version: cleanText(raw.version, 60)
  };
}

function normalizeFp(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const size = toFiniteNumber(raw.size);
  const mtimeMs = toFiniteNumber(raw.mtimeMs);
  if (size == null || size < 0 || mtimeMs == null || mtimeMs <= 0) return null;
  const fp = { size: Math.floor(size), mtimeMs: Math.round(mtimeMs) };
  if (raw.birthMs != null) {
    const b = toFiniteNumber(raw.birthMs);
    if (b != null && b > 0) fp.birthMs = Math.round(b);
  }
  return fp;
}

function normalizeProduced(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = raw.kind;
  const external = raw.external === true;
  if (kind === 'file') {
    let out;
    let pathForExt;
    if (external) {
      const absPath = normalizeAbsPath(raw.absPath);
      if (!absPath) return null;
      out = { kind: 'file', external: true, absPath };
      pathForExt = absPath;
    } else {
      const relPath = validateRelPath(raw.relPath);
      if (!relPath) return null;
      out = { kind: 'file', relPath };
      pathForExt = relPath;
    }
    const ext = raw.ext != null ? normalizeExt(raw.ext) : extFromPath(pathForExt);
    if (ext) out.ext = ext;
    if (!normalizeProducedStat(out, raw)) return null;
    return out;
  }
  if (kind === 'sequence') {
    let out;
    if (!isSafePrefix(raw.prefix)) return null;
    if (external) {
      const absDir = normalizeAbsPath(raw.absDir);
      if (!absDir) return null;
      out = { kind: 'sequence', external: true, absDir, prefix: raw.prefix };
    } else {
      const dir = validateRelPath(raw.dir);
      if (!dir) return null;
      out = { kind: 'sequence', dir, prefix: raw.prefix };
    }
    if (raw.ext != null) {
      const e = normalizeExt(raw.ext);
      if (e) out.ext = e;
    }
    if (raw.frameCount != null) {
      const fc = toFiniteNumber(raw.frameCount);
      if (fc == null || fc < 0) return null;
      out.frameCount = Math.floor(fc);
    }
    if (raw.size != null) {
      const size = toFiniteNumber(raw.size);
      if (size == null || size < 0) return null;
      out.size = Math.floor(size);
    }
    if (raw.first != null) {
      const first = normalizeBasename(raw.first, 260);
      if (!first) return null;
      out.first = first;
    }
    if (raw.last != null) {
      const last = normalizeBasename(raw.last, 260);
      if (!last) return null;
      out.last = last;
    }
    if (raw.mtimeMs != null) {
      const mt = toFiniteNumber(raw.mtimeMs);
      if (mt == null || mt <= 0) return null;
      out.mtimeMs = Math.round(mt);
    }
    if (raw.fp != null) {
      const fp = normalizeFp(raw.fp);
      if (!fp) return null;
      out.fp = fp;
    }
    return out;
  }
  return null;
}
function normalizePatch(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const patch = {};
  let count = 0;
  if (Object.prototype.hasOwnProperty.call(raw, 'note') && raw.note !== undefined) {
    const note = cleanNote(raw.note);
    if (note === null) return null;
    patch.note = note; count++;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'status') && raw.status !== undefined) {
    if (typeof raw.status !== 'string' || OUTPUT_STATUSES.indexOf(raw.status) < 0) return null;
    patch.status = raw.status; count++;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'source') && raw.source !== undefined) {
    const source = normalizeSource(raw.source);
    if (source === undefined) return null;
    patch.source = source; count++;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'linkedBy') && raw.linkedBy !== undefined) {
    if (typeof raw.linkedBy !== 'string' || LINKED_BY.indexOf(raw.linkedBy) < 0) return null;
    patch.linkedBy = raw.linkedBy; count++;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'state') && raw.state !== undefined) {
    if (typeof raw.state !== 'string' || OUTPUT_STATES.indexOf(raw.state) < 0) return null;
    patch.state = raw.state; count++;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'produced') && raw.produced !== undefined) {
    const produced = normalizeProduced(raw.produced);
    if (!produced) return null;
    patch.produced = produced; count++;
  }
  if (!count) return null;
  return patch;
}

/* 校验并规范化一条事件；非法返回 null（额外字段一律丢弃）。 */
function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.v !== SCHEMA_VERSION) return null;
  const type = raw.type;
  if (EVENT_TYPES.indexOf(type) < 0) return null;
  const id = raw.id;
  if (typeof id !== 'string' || !id || id.length > 200 || /[\s\u0000-\u001f]/.test(id)) return null;
  const at = toFiniteNumber(raw.at);
  if (at == null || at <= 0) return null;
  const host = typeof raw.host === 'string' ? raw.host.toLowerCase() : '';
  if (HOSTS.indexOf(host) < 0) return null;
  const base = { v: SCHEMA_VERSION, id, at: Math.round(at), type, host };

  if (type === 'save') {
    if (SAVE_MODES.indexOf(raw.saveMode) < 0) return null;
    let namingMode = raw.namingMode;
    if (namingMode === undefined || namingMode === null) namingMode = 'simple';
    if (NAMING_MODES.indexOf(namingMode) < 0) return null;
    const source = normalizeSource(raw.source);
    if (source === undefined) return null;
    const produced = normalizeProduced(raw.produced);
    if (!produced || produced.kind !== 'file') return null;
    base.saveMode = raw.saveMode;
    base.namingMode = namingMode;
    base.source = source;
    base.produced = produced;
    base.note = typeof raw.note === 'string' ? cleanText(raw.note, NOTE_MAX) : '';
    return base;
  }
  if (type === 'output') {
    if (OUTPUT_ACTIONS.indexOf(raw.action) < 0) return null;
    let state = raw.state;
    if (state === undefined || state === null) state = 'pending';
    if (OUTPUT_STATES.indexOf(state) < 0) return null;
    let namingMode = raw.namingMode;
    if (namingMode !== undefined && namingMode !== null) {
      if (NAMING_MODES.indexOf(namingMode) < 0) return null;
    }
    const source = normalizeSource(raw.source);
    if (source === undefined) return null;
    const produced = normalizeProduced(raw.produced);
    if (!produced) return null;
    let status = raw.status;
    if (status === undefined || status === null) status = '';
    if (typeof status !== 'string' || OUTPUT_STATUSES.indexOf(status) < 0) return null;
    const note = raw.note === undefined || raw.note === null ? '' : cleanNote(raw.note);
    if (note === null) return null;
    let linkedBy = raw.linkedBy;
    if (linkedBy === undefined || linkedBy === null) linkedBy = '';
    if (typeof linkedBy !== 'string' || LINKED_BY.indexOf(linkedBy) < 0) return null;
    base.action = raw.action;
    base.state = state;
    if (namingMode) base.namingMode = namingMode;
    base.source = source;
    base.produced = produced;
    base.status = status;
    base.note = note;
    base.linkedBy = linkedBy;
    return base;
  }
  // update
  const targetId = raw.targetId;
  if (typeof targetId !== 'string' || !targetId || targetId.length > 200) return null;
  const patch = normalizePatch(raw.patch);
  if (!patch) return null;
  base.targetId = targetId;
  base.patch = patch;
  return base;
}

function validateEvent(raw) {
  const ev = normalizeEvent(raw);
  if (!ev) return { ok: false, error: '台账事件格式无效' };
  return { ok: true, event: ev };
}

function resolveAt(at) {
  const n = toFiniteNumber(at);
  return n != null && n > 0 ? Math.round(n) : Date.now();
}
function newEventId(at, host) {
  const t = resolveAt(at);
  const h = HOSTS.indexOf(host) >= 0 ? host : 'desktop';
  let rnd = '';
  try { rnd = crypto.randomBytes(4).toString('hex'); }
  catch (e) { rnd = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0'); }
  return t + '-' + h + '-' + rnd;
}

function makeFp(statLike) {
  if (!statLike || typeof statLike !== 'object') return null;
  const size = toFiniteNumber(statLike.size);
  const mtimeMs = toFiniteNumber(statLike.mtimeMs);
  if (size == null || size < 0 || mtimeMs == null || mtimeMs <= 0) return null;
  const fp = { size: Math.floor(size), mtimeMs: Math.round(mtimeMs) };
  if (statLike.birthMs != null) {
    const b = toFiniteNumber(statLike.birthMs);
    if (b != null && b > 0) fp.birthMs = Math.round(b);
  }
  return fp;
}

function buildProducedFile(relPath, statLike, extOverride) {
  const rel = validateRelPath(relPath);
  if (!rel) return null;
  const out = { kind: 'file', relPath: rel };
  const ext = extOverride != null ? normalizeExt(extOverride) : extFromPath(rel);
  if (ext) out.ext = ext;
  if (statLike && typeof statLike === 'object') {
    const size = toFiniteNumber(statLike.size);
    const mt = toFiniteNumber(statLike.mtimeMs);
    if (size != null && size >= 0) out.size = Math.floor(size);
    if (mt != null && mt > 0) out.mtimeMs = Math.round(mt);
    const fp = makeFp(statLike);
    if (fp) out.fp = fp;
  }
  return normalizeProduced(out);
}

function buildProducedSequence(opts) {
  const o = opts || {};
  const raw = { kind: 'sequence', dir: o.dir, prefix: o.prefix };
  if (o.ext != null) raw.ext = o.ext;
  if (o.frameCount != null) raw.frameCount = o.frameCount;
  if (o.size != null) raw.size = o.size;
  if (o.first != null) raw.first = o.first;
  if (o.last != null) raw.last = o.last;
  if (o.mtimeMs != null) raw.mtimeMs = o.mtimeMs;
  if (o.fp != null) raw.fp = o.fp;
  else if (o.mtimeMs != null) raw.fp = makeFp({ size: o.size, mtimeMs: o.mtimeMs });
  return normalizeProduced(raw);
}

function buildSource(opts) {
  const o = opts || {};
  return normalizeSource({
    relPath: o.relPath,
    kind: o.kind,
    contentName: o.contentName,
    version: o.version
  });
}

function buildSaveEvent(fields) {
  const f = fields || {};
  const at = resolveAt(f.at);
  const host = f.host || 'desktop';
  return normalizeEvent({
    v: SCHEMA_VERSION,
    id: f.id || newEventId(at, host),
    at,
    type: 'save',
    host,
    saveMode: f.saveMode,
    namingMode: f.namingMode,
    source: f.source === undefined ? null : f.source,
    produced: f.produced,
    note: f.note == null ? '' : f.note
  });
}

function buildOutputEvent(fields) {
  const f = fields || {};
  const at = resolveAt(f.at);
  const host = f.host || 'desktop';
  return normalizeEvent({
    v: SCHEMA_VERSION,
    id: f.id || newEventId(at, host),
    at,
    type: 'output',
    host,
    action: f.action,
    state: f.state || 'pending',
    namingMode: f.namingMode,
    source: f.source === undefined ? null : f.source,
    produced: f.produced,
    status: f.status == null ? '' : f.status,
    note: f.note == null ? '' : f.note,
    linkedBy: f.linkedBy == null ? '' : f.linkedBy
  });
}

function buildUpdateEvent(fields) {
  const f = fields || {};
  const at = resolveAt(f.at);
  const host = f.host || 'desktop';
  return normalizeEvent({
    v: SCHEMA_VERSION,
    id: f.id || newEventId(at, host),
    at,
    type: 'update',
    host,
    targetId: f.targetId,
    patch: f.patch
  });
}

/* ------------------------------------------------------------------ */
/* 追加写入                                                            */
/* ------------------------------------------------------------------ */

function ledgerPathFor(projectRoot) {
  return path.join(projectRoot, LEDGER_FILE);
}

function serializeEvent(ev) {
  const n = normalizeEvent(ev);
  if (!n) throw new Error('台账事件格式无效');
  return JSON.stringify(n) + '\n';
}

function appendEvents(projectRoot, events) {
  if (!projectRoot || typeof projectRoot !== 'string') throw new Error('缺少项目目录');
  const list = Array.isArray(events) ? events : [events];
  if (!list.length) return 0;
  const normalized = list.map((e) => {
    const n = normalizeEvent(e);
    if (!n) throw new Error('台账事件格式无效');
    return n;
  });
  const p = ledgerPathFor(projectRoot);
  let prefix = '';
  try {
    const st = fs.statSync(p);
    if (st.isFile() && st.size > 0) {
      const rfd = fs.openSync(p, 'r');
      try {
        const b = Buffer.allocUnsafe(1);
        fs.readSync(rfd, b, 0, 1, st.size - 1);
        if (b[0] !== 0x0a) prefix = '\n';
      } finally { fs.closeSync(rfd); }
    }
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw e;
  }
  const data = prefix + normalized.map((e) => JSON.stringify(e) + '\n').join('');
  const buf = Buffer.from(data, 'utf8');
  const fd = fs.openSync(p, 'a');
  try {
    let written = 0;
    while (written < buf.length) {
      written += fs.writeSync(fd, buf, written, buf.length - written);
    }
    try { fs.fsyncSync(fd); } catch (e2) {}
  } finally {
    try { fs.closeSync(fd); } catch (e3) {}
  }
  return normalized.length;
}

function appendEvent(projectRoot, event) {
  return appendEvents(projectRoot, [event]);
}

/* ------------------------------------------------------------------ */
/* 读取 / 容错 / 去重 / 折叠                                           */
/* ------------------------------------------------------------------ */

function sameProducedKey(produced) {
  if (!produced) return '';
  if (produced.kind === 'file') {
    return produced.external
      ? 'extfile|' + String(produced.absPath || '').toLowerCase()
      : 'file|' + produced.relPath.toLowerCase();
  }
  if (produced.kind === 'sequence') {
    return produced.external
      ? 'extseq|' + String(produced.absDir || '').toLowerCase() + '|' + produced.prefix.toLowerCase()
      : 'seq|' + produced.dir.toLowerCase() + '|' + produced.prefix.toLowerCase();
  }
  return '';
}
function semanticKeyFor(ev) {
  if (!ev || (ev.type !== 'save' && ev.type !== 'output')) return '';
  const pk = sameProducedKey(ev.produced);
  if (!pk) return '';
  return ev.type + '|' + ev.host + '|' + pk;
}
function producedRelKey(produced) {
  if (!produced) return '';
  if (produced.external) {
    if (produced.kind === 'file') return String(produced.absPath || '').toLowerCase();
    if (produced.kind === 'sequence') return String(produced.absDir || '').toLowerCase() + '|' + produced.prefix.toLowerCase();
    return '';
  }
  if (produced.kind === 'file') return produced.relPath.toLowerCase();
  if (produced.kind === 'sequence') return produced.dir.toLowerCase() + '/' + produced.prefix.toLowerCase();
  return '';
}

function cloneEvent(ev) {
  return JSON.parse(JSON.stringify(ev));
}
function applyPatch(target, patch) {
  for (const k of UPDATE_PATCH_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
    if (k === 'source') target.source = patch.source ? cloneEvent(patch.source) : null;
    else if (k === 'produced') target.produced = cloneEvent(patch.produced);
    else target[k] = patch[k];
  }
  return target;
}
function foldEvents(events) {
  const map = new Map();
  const order = [];
  let orphanUpdates = 0;
  for (const raw of events || []) {
    const ev = raw && typeof raw === 'object' ? raw : null;
    if (!ev) continue;
    if (ev.type === 'update') {
      const target = map.get(ev.targetId);
      if (!target) { orphanUpdates++; continue; }
      applyPatch(target, ev.patch || {});
      continue;
    }
    const copy = cloneEvent(ev);
    if (!map.has(ev.id)) order.push(ev.id);
    map.set(ev.id, copy);
  }
  return { items: order.map((id) => map.get(id)), orphanUpdates };
}

function parseLedgerLine(line) {
  let s = line == null ? '' : String(line);
  if (s.endsWith('\r')) s = s.slice(0, -1);
  if (!s.trim()) return { ok: false, blank: true, error: 'blank' };
  if (Buffer.byteLength(s, 'utf8') > MAX_LINE_BYTES) return { ok: false, error: 'line-too-long' };
  let obj;
  try { obj = JSON.parse(s); }
  catch (e) { return { ok: false, error: 'bad-json' }; }
  const ev = normalizeEvent(obj);
  if (!ev) return { ok: false, error: 'invalid-event' };
  return { ok: true, event: ev };
}

/* 读取项目台账：默认完整读取，安全上限 50MB / 200000 行，超出时保留最新部分；
 * 单行 >16KB 忽略；跳过空行 / 非法 JSON / 缺字段 / 未知版本并计数；按 id 去重；
 * save/output 同 type+host+produced 且 at 相差 ≤60s 只保留最早一条；
 * 最后按文件顺序折叠 update（最后写入者胜）。 */
const ledgerCursors = new WeakMap(); // 结果 -> 增量读取所需的中间状态
const CURSOR_TAIL = 256;

function readRange(fd, start, len) {
  const buf = Buffer.allocUnsafe(len);
  let off = 0;
  while (off < len) {
    const n = fs.readSync(fd, buf, off, len - off, start + off);
    if (!n) break;
    off += n;
  }
  return off < len ? buf.subarray(0, off) : buf;
}
function splitLines(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  // 文件正常的结尾换行不算空行
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}
function consumeLines(c, lines, dedupWindow) {
  const is = c.issues;
  c.lineCount += lines.length;
  for (const rawLine of lines) {
    let line = rawLine;
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!line.trim()) { is.emptyLines++; continue; }
    if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) { is.tooLong++; is.skipped++; continue; }
    let obj;
    try { obj = JSON.parse(line); }
    catch (e) { is.badJson++; is.skipped++; continue; }
    const ev = normalizeEvent(obj);
    if (!ev) { is.invalid++; is.skipped++; continue; }
    if (c.seen.has(ev.id)) { is.duplicates++; is.skipped++; continue; }
    c.seen.add(ev.id);
    const key = semanticKeyFor(ev);
    if (key) {
      const g = c.sem.get(key);
      if (g && Math.abs(ev.at - g.at) <= dedupWindow) { is.semanticDuplicates++; is.skipped++; continue; }
      c.sem.set(key, { at: ev.at });
    }
    c.kept.push(ev);
  }
}

function readLedger(projectRoot, opts) {
  const o = opts || {};
  const maxBytes = o.maxBytes != null ? Math.max(0, Number(o.maxBytes) || 0) : MAX_READ_BYTES;
  const maxLines = o.maxLines != null ? Math.max(0, Number(o.maxLines) || 0) : MAX_LINES;
  const dedupWindow = o.dedupWindowMs != null ? Math.max(0, Number(o.dedupWindowMs) || 0) : DEDUP_WINDOW_MS;
  const res = {
    exists: false,
    path: '',
    events: [],
    items: [],
    fileSize: 0,
    bytesRead: 0,
    lineCount: 0,
    truncated: false,
    issues: {
      emptyLines: 0,
      skipped: 0,
      badJson: 0,
      invalid: 0,
      tooLong: 0,
      duplicates: 0,
      semanticDuplicates: 0,
      orphanUpdates: 0
    }
  };
  if (!projectRoot || typeof projectRoot !== 'string') return res;
  let p;
  try { p = ledgerPathFor(projectRoot); } catch (e) { return res; }
  res.path = p;
  let st;
  try { st = fs.statSync(p); } catch (e) { return res; }
  if (!st.isFile()) return res;
  res.exists = true;
  res.fileSize = st.size;
  if (st.size <= 0 || maxBytes <= 0) return res;
  const toRead = Math.min(st.size, maxBytes);
  const limits = maxBytes + ':' + maxLines + ':' + dedupWindow;
  let c = null;
  let buf = null;
  let fd = null;
  try {
    fd = fs.openSync(p, 'r');
    const prev = o.previous && ledgerCursors.get(o.previous);
    if (prev && prev.path === p && prev.limits === limits && st.size > prev.size && st.size <= maxBytes &&
        readRange(fd, prev.size - prev.tail.length, prev.tail.length).equals(prev.tail)) {
      const add = readRange(fd, prev.size, st.size - prev.size);
      const lines = splitLines(add.toString('utf8'));
      if (add.length === st.size - prev.size && prev.lineCount + lines.length <= maxLines) {
        ledgerCursors.delete(o.previous); // 中间状态只能续用一次
        c = prev;
        consumeLines(c, lines, dedupWindow);
        buf = add;
      }
    }
    if (!c) {
      const start = st.size - toRead;
      // 多读前一个字节，判断起点是否恰好在行首
      buf = readRange(fd, start > 0 ? start - 1 : 0, start > 0 ? toRead + 1 : toRead);
      if (start > 0) {
        res.truncated = true;
        const nl = buf.indexOf(0x0a);
        buf = nl < 0 ? buf.subarray(buf.length) : buf.subarray(nl + 1); // 丢弃第一段残行
      }
      let text = buf.toString('utf8');
      if (start === 0 && text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      let lines = splitLines(text);
      if (lines.length > maxLines) {
        lines = lines.slice(lines.length - maxLines);
        res.truncated = true;
      }
      c = { path: p, limits, seen: new Set(), sem: new Map(), kept: [], lineCount: 0, issues: Object.assign({}, res.issues) };
      consumeLines(c, lines, dedupWindow);
    }
    if (!res.truncated && buf.length && buf[buf.length - 1] === 0x0a) {
      const n = Math.min(CURSOR_TAIL, st.size);
      c.size = st.size;
      c.tail = Buffer.from(buf.length >= n ? buf.subarray(buf.length - n) : readRange(fd, st.size - n, n));
      ledgerCursors.set(res, c);
    }
  } catch (e) {
    res.truncated = false;
    return res;
  } finally {
    try { if (fd != null) fs.closeSync(fd); } catch (e2) {}
  }
  res.bytesRead = toRead;
  res.lineCount = c.lineCount;
  res.issues = Object.assign({}, c.issues);
  res.events = c.kept.slice();
  const folded = foldEvents(res.events);
  res.items = folded.items;
  res.issues.orphanUpdates = folded.orphanUpdates;
  return res;
}

/* 缓存键：(台账路径, mtimeMs, size) 折叠结果由主进程按此缓存。 */
function ledgerCacheKey(ledgerPath, stat) {
  if (!ledgerPath) return '';
  const mt = stat && stat.mtimeMs != null ? Number(stat.mtimeMs) : 0;
  const sz = stat && stat.size != null ? Number(stat.size) : 0;
  return String(ledgerPath).toLowerCase() + '|' + mt + '|' + sz;
}

/* ------------------------------------------------------------------ */
/* 路径与 pending 确认                                                 */
/* ------------------------------------------------------------------ */

function isInsideLexical(root, full) {
  const r = path.resolve(root);
  const f = path.resolve(full);
  const rl = r.toLowerCase();
  const fl = f.toLowerCase();
  if (fl === rl) return true;
  return fl.startsWith(rl.endsWith(path.sep) ? rl : rl + path.sep);
}

function resolveInsideProject(projectRoot, relPath) {
  const rel = validateRelPath(relPath);
  if (!rel) return null;
  const root = path.resolve(projectRoot);
  const full = path.resolve(root, rel.split('/').join(path.sep));
  if (!isInsideLexical(root, full)) return null;
  if (full.toLowerCase() === root.toLowerCase()) return null;
  return full;
}

function realpathInside(projectRoot, fullPath, allowRoot) {
  try {
    let rootReal = fs.realpathSync(projectRoot);
    const fullReal = fs.realpathSync(fullPath);
    const rl = String(rootReal).toLowerCase();
    const fl = String(fullReal).toLowerCase();
    if (fl === rl) return !!allowRoot;
    const prefix = rl.endsWith(path.sep) ? rl : rl + path.sep;
    return fl.startsWith(prefix);
  } catch (e) {
    return false;
  }
}

function compareFrameNames(a, b) {
  const ra = String(a).match(/^(.*?)(\d+)(\D*)$/);
  const rb = String(b).match(/^(.*?)(\d+)(\D*)$/);
  if (ra && rb && ra[1].toLowerCase() === rb[1].toLowerCase() && ra[3].toLowerCase() === rb[3].toLowerCase()) {
    const na = parseInt(ra[2], 10);
    const nb = parseInt(rb[2], 10);
    if (na !== nb) return na - nb;
  }
  return String(a).toLowerCase() < String(b).toLowerCase() ? -1 : (String(a).toLowerCase() > String(b).toLowerCase() ? 1 : 0);
}

/* pending 确认匹配：
 * - 单文件：文件存在、大小 > 0、mtimeMs >= at - 5s（并且 realpath 在项目根内）
 * - 序列：dir 在项目根内，目录下文件名以 prefix 开头（不区分大小写）、
 *   文件 size > 0 且 mtimeMs >= at - 5s；统计帧数 / 总大小 / 首末帧 / 扩展名 / 最大 mtime / fp
 * 命中返回 { state:'confirmed', produced }；否则 null（保持 pending）。 */
function matchPendingOutput(projectRoot, event, opts) {
  if (!projectRoot || !event || event.type !== 'output' || event.state !== 'pending') return null;
  const produced = normalizeProduced(event.produced);
  if (!produced) return null;
  if (produced.external) return null; // 项目外产出只由插件原生渲染自动记录，不做 pending 确认匹配
  const o = opts || {};
  const slack = o.slackMs != null ? Math.max(0, Number(o.slackMs) || 0) : PENDING_SLACK_MS;
  const minMtime = Number(event.at) - slack;
  const rootReal = (() => { try { return fs.realpathSync(projectRoot); } catch (e) { return null; } })();
  if (!rootReal) return null;
  const insideReal = (full) => {
    try {
      const fr = fs.realpathSync(full);
      return realpathInside(projectRoot, fr, false);
    } catch (e) { return false; }
  };
  const insideRealAllowRoot = (full) => {
    try {
      const fr = fs.realpathSync(full);
      return realpathInside(projectRoot, fr, true);
    } catch (e) { return false; }
  };

  if (produced.kind === 'file') {
    const full = resolveInsideProject(projectRoot, produced.relPath);
    if (!full) return null;
    let st;
    try { st = fs.statSync(full); } catch (e) { return null; }
    if (!st.isFile() || st.size <= 0) return null;
    if (st.mtimeMs < minMtime) return null;
    if (!insideReal(full)) return null;
    const built = buildProducedFile(produced.relPath, { size: st.size, mtimeMs: st.mtimeMs });
    if (!built) return null;
    return { state: 'confirmed', produced: built };
  }

  if (produced.kind === 'sequence') {
    const fullDir = resolveInsideProject(projectRoot, produced.dir);
    if (!fullDir && produced.dir) {
      // 允许 dir 恰好等于项目根的情况由 resolveInsideProject 拒绝；序列目录必须在项目内子目录。
      return null;
    }
    let dst;
    try { dst = fs.statSync(fullDir); } catch (e) { return null; }
    if (!dst.isDirectory()) return null;
    if (!insideRealAllowRoot(fullDir)) return null;
    let ents;
    try { ents = fs.readdirSync(fullDir, { withFileTypes: true }); } catch (e) { return null; }
    const prefixLower = produced.prefix.toLowerCase();
    const hits = [];
    for (const ent of ents) {
      const name = ent.name;
      if (!name || name.toLowerCase().indexOf(prefixLower) !== 0) continue;
      if (typeof ent.isFile === 'function' && !ent.isFile()) continue;
      const full = path.join(fullDir, name);
      let st;
      try { st = fs.statSync(full); } catch (e) { continue; }
      if (!st.isFile() || st.size <= 0) continue;
      if (st.mtimeMs < minMtime) continue;
      if (!insideReal(full)) continue;
      hits.push({ name, size: st.size, mtimeMs: st.mtimeMs });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => compareFrameNames(a.name, b.name));
    let total = 0;
    let maxMtime = 0;
    for (const h of hits) {
      total += h.size;
      if (h.mtimeMs > maxMtime) maxMtime = h.mtimeMs;
    }
    let ext = '';
    const firstExt = extFromPath(hits[0].name);
    if (firstExt && hits.every((h) => extFromPath(h.name) === firstExt)) ext = firstExt;
    const producedOut = buildProducedSequence({
      dir: produced.dir,
      prefix: produced.prefix,
      ext: ext || produced.ext || '',
      frameCount: hits.length,
      size: total,
      first: hits[0].name,
      last: hits[hits.length - 1].name,
      mtimeMs: maxMtime
    });
    if (!producedOut) return null;
    return { state: 'confirmed', produced: producedOut };
  }
  return null;
}

function statusLabel(status) {
  return STATUS_LABELS[status] || STATUS_LABELS[''];
}
function actionLabel(action) {
  return ACTION_LABELS[action] || String(action || '');
}
function hostLabel(host) {
  return HOST_LABELS[host] || String(host || '');
}

module.exports = {
  LEDGER_FILE,
  SCHEMA_VERSION,
  HOSTS,
  EVENT_TYPES,
  SAVE_MODES,
  NAMING_MODES,
  OUTPUT_ACTIONS,
  OUTPUT_STATES,
  OUTPUT_STATUSES,
  LINKED_BY,
  UPDATE_PATCH_FIELDS,
  SOURCE_KINDS,
  MAX_LINE_BYTES,
  MAX_READ_BYTES,
  MAX_LINES,
  DEDUP_WINDOW_MS,
  PENDING_SLACK_MS,
  NOTE_MAX,
  ACTION_LABELS,
  HOST_LABELS,
  STATUS_LABELS,
  STATUS_CHOICES,

  validateRelPath,
  normalizeRelPath,
  normalizeAbsPath,
  isSafePrefix,
  normalizeExt,
  extFromPath,
  normalizeSource,
  normalizeFp,
  normalizeProduced,
  normalizePatch,
  normalizeEvent,
  validateEvent,
  newEventId,
  makeFp,
  buildProducedFile,
  buildProducedSequence,
  buildSource,
  buildSaveEvent,
  buildOutputEvent,
  buildUpdateEvent,

  ledgerPathFor,
  serializeEvent,
  appendEvents,
  appendEvent,

  parseLedgerLine,
  readLedger,
  foldEvents,
  ledgerCacheKey,
  semanticKeyFor,
  producedRelKey,

  resolveInsideProject,
  realpathInside,
  compareFrameNames,
  matchPendingOutput,
  confirmPendingOutput: matchPendingOutput,

  statusLabel,
  actionLabel,
  hostLabel
};
