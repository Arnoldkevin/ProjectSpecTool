'use strict';

/* 最近产出缩略图缓存（主进程，无第三方依赖）：
 *  - 输入：经主进程产出校验（resolveOutputTarget）通过的 { projectPath, fullPath, relPath, kind, first, prefix }
 *  - 生成：nativeImage.createThumbnailFromPath(filePath, { width: 480, height: 480 }) → toJPEG(80)
 *  - 缓存：<userData>/thumbnails/v2-<sha1(版本|绝对路径小写|size|mtimeMs)>.jpg，写入先 .tmp 再 rename
 *  - 版本：RC44 键带 v2-480 前缀（生成上限 480）；旧 240 缓存 (<40hex>.jpg) 不再命中，init 时清理
 *  - 容量：800 条 / 150MB 双上限 LRU（按最后访问 / mtime 清理，只清本目录自己的 v2-<40hex>.jpg）
 *  - 失败：只做会话内内存负缓存（不持久化）；并发 2、单文件超时 2 秒；失败/超时绝不抛到主流程
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const recentOutputsCore = require('./recent-outputs-core');
const ledgerCore = require('./ledger-core');

const THUMB_MAX_WIDTH = 480;
const THUMB_MAX_HEIGHT = 480;
const THUMB_JPEG_QUALITY = 80;
const THUMB_MAX_ENTRIES = 800;
const THUMB_MAX_BYTES = 150 * 1024 * 1024;
const THUMB_CONCURRENCY = 2;
const THUMB_TIMEOUT_MS = 2000;
const THUMB_CACHE_DIRNAME = 'thumbnails';
const THUMB_KEY_VERSION = 'v2-480';
const CACHE_FILE_RE = /^v2-480-[0-9a-f]{40}\.jpg$/;
const CACHE_TMP_RE = /^v2-480-[0-9a-f]{40}\.jpg\.tmp$/;
const LEGACY_CACHE_FILE_RE = /^[0-9a-f]{40}\.jpg$/;
const LEGACY_CACHE_TMP_RE = /^[0-9a-f]{40}\.jpg\.tmp$/;
const MAX_NEGATIVE = 1000;

function isJpegBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
}

/* 校验 JPEG 完整分段结构（SOI → 段 → SOF 尺寸 → SOS 扫描 → EOI），返回 { width, height }；
 * 仅检查首尾 FFD8/FFD9 会被损坏字节骗过，这里配合 nativeImage.createFromBuffer 解码做可靠校验。 */
function parseJpegDimensions(buf) {
  if (!isJpegBuffer(buf)) return null;
  const end = buf.length - 2;
  let pos = 2;
  let width = 0;
  let height = 0;
  let sawSof = false;
  let sawSos = false;
  while (pos < end) {
    if (buf[pos] !== 0xff) return null;
    while (pos < end && buf[pos] === 0xff) pos++;
    if (pos >= end) return null;
    const marker = buf[pos++];
    if (marker === 0x00 || marker === 0xd8 || marker === 0xd9) return null;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (pos + 2 > end) return null;
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2) return null;
    const segEnd = pos + segLen;
    if (segEnd > end) return null;
    const segStart = pos + 2;
    if (marker === 0xda) {
      if (!sawSof || segLen < 6) return null;
      const ns = buf[segStart];
      if (ns < 1 || ns > 4 || segEnd - segStart < 1 + ns * 2 + 3) return null;
      sawSos = true;
      let p = segEnd;
      while (p < end) {
        if (buf[p] !== 0xff) { p++; continue; }
        if (p + 1 >= end) return null;
        const code = buf[p + 1];
        if (code === 0x00) { p += 2; continue; }
        if (code >= 0xd0 && code <= 0xd7) { p += 2; continue; }
        break;
      }
      if (p === end) return sawSof && sawSos ? { width, height } : null;
      pos = p;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (sawSof || segLen < 8) return null;
      const precision = buf[segStart];
      const h = buf.readUInt16BE(segStart + 1);
      const w = buf.readUInt16BE(segStart + 3);
      const comps = buf[segStart + 5];
      if (precision < 8 || precision > 16 || !w || !h || comps < 1 || comps > 4 || segEnd - segStart < 6 + comps * 3) return null;
      width = w;
      height = h;
      sawSof = true;
    }
    pos = segEnd;
  }
  return sawSof && sawSos ? { width, height } : null;
}

function dataUrlOf(buf) {
  return 'data:image/jpeg;base64,' + buf.toString('base64');
}

function normComparePath(p) {
  let s = path.resolve(String(p || ''));
  if (process.platform === 'win32') s = s.toLowerCase();
  return s;
}

function samePath(a, b) {
  return normComparePath(a) === normComparePath(b);
}

function isInsideOrSame(parent, child) {
  const p = normComparePath(parent);
  const c = normComparePath(child);
  if (!p || !c) return false;
  if (p === c) return true;
  const prefix = p.endsWith(path.sep) ? p : p + path.sep;
  return c.startsWith(prefix);
}

function hasParentSegment(raw) {
  const s = String(raw || '');
  if (!s) return false;
  return s.split(/[\\/]+/).some(seg => seg === '..');
}

function isSafeFirst(raw) {
  const s = String(raw == null ? '' : raw);
  if (!s || s.length > 260) return false;
  if (/[\u0000-\u001f]/.test(s)) return false;
  if (/[\\/:]/.test(s)) return false;
  if (s === '.' || s === '..') return false;
  if (/[. ]$/.test(s)) return false;
  return true;
}

function fail(error) {
  return { ok: false, error: String(error == null ? '缩略图不可用' : error) };
}

function createThumbnailCache(options) {
  const o = options || {};
  if (!o.nativeImage) throw new Error('thumbnail-cache: nativeImage 必填');
  const cacheDir = o.cacheDir
    ? path.resolve(String(o.cacheDir))
    : (o.userDataDir ? path.join(path.resolve(String(o.userDataDir)), THUMB_CACHE_DIRNAME) : '');
  if (!cacheDir) throw new Error('thumbnail-cache: userDataDir 或 cacheDir 必填');
  const nativeImage = o.nativeImage;
  const resolveOutputTarget = typeof o.resolveOutputTarget === 'function' ? o.resolveOutputTarget : null;
  const maxWidth = Math.max(16, Number(o.maxWidth) || THUMB_MAX_WIDTH);
  const maxHeight = Math.max(16, Number(o.maxHeight) || THUMB_MAX_HEIGHT);
  const quality = Math.min(100, Math.max(1, Number(o.jpegQuality) || THUMB_JPEG_QUALITY));
  const maxEntries = o.maxEntries != null ? Math.max(1, Number(o.maxEntries) || THUMB_MAX_ENTRIES) : THUMB_MAX_ENTRIES;
  const maxBytes = o.maxBytes != null ? Math.max(1, Number(o.maxBytes) || THUMB_MAX_BYTES) : THUMB_MAX_BYTES;
  const concurrency = o.concurrency != null ? Math.max(1, Math.min(4, Number(o.concurrency) || THUMB_CONCURRENCY)) : THUMB_CONCURRENCY;
  const timeoutMs = o.timeoutMs != null ? Math.max(1, Number(o.timeoutMs) || THUMB_TIMEOUT_MS) : THUMB_TIMEOUT_MS;
  const now = typeof o.now === 'function' ? o.now : () => Date.now();

  const stats = {
    requests: 0,
    memoryHits: 0,
    diskHits: 0,
    generated: 0,
    failures: 0,
    negativeHits: 0,
    rejected: 0,
    timeouts: 0,
    evictions: 0,
    cacheWriteFailures: 0,
    cleans: 0,
    maxActive: 0
  };

  const mem = new Map();        // key -> { dataUrl, bytes, width, height, at }
  const neg = new Map();        // key -> timestamp（仅会话内存，不落盘）
  const inflight = new Map();   // key -> Promise<result>
  const queue = [];
  let active = 0;
  let lastClockMs = 0;
  let initPromise = null;
  let enforceChain = Promise.resolve();

  function nextClockMs() {
    const t = Math.max(Number(now()) || 0, lastClockMs + 1);
    lastClockMs = t;
    return t;
  }

  function cacheFileOf(key) {
    return path.join(cacheDir, key + '.jpg');
  }

  function putMem(key, entry) {
    mem.set(key, entry);
    while (mem.size > maxEntries) {
      const firstKey = mem.keys().next().value;
      mem.delete(firstKey);
    }
  }

  function markNegative(key) {
    if (neg.size >= MAX_NEGATIVE && !neg.has(key)) {
      const firstKey = neg.keys().next().value;
      neg.delete(firstKey);
    }
    neg.set(key, now());
  }

  function runLimited(fn) {
    return new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      pump();
    });
  }

  function pump() {
    while (active < concurrency && queue.length) {
      const job = queue.shift();
      active++;
      if (active > stats.maxActive) stats.maxActive = active;
      Promise.resolve().then(job.fn).then(job.resolve, job.reject).then(() => {
        active--;
        pump();
      }, () => {
        active--;
        pump();
      });
    }
  }

  function runEnforce() {
    return enforceChain = enforceChain.then(async () => {
      let names = [];
      try { names = await fs.promises.readdir(cacheDir); } catch (e) { return; }
      const entries = [];
      for (const name of names) {
        if (!CACHE_FILE_RE.test(name)) continue;
        const file = path.join(cacheDir, name);
        let st = null;
        try { st = await fs.promises.stat(file); } catch (e) { continue; }
        if (!st || !st.isFile()) continue;
        entries.push({ file, key: name.slice(0, -4), size: st.size, mtimeMs: st.mtimeMs });
      }
      entries.sort((a, b) => (a.mtimeMs - b.mtimeMs) || (a.key < b.key ? -1 : (a.key > b.key ? 1 : 0)));
      let totalBytes = entries.reduce((s, e) => s + e.size, 0);
      let totalCount = entries.length;
      let removed = 0;
      for (let i = 0; i < entries.length && (totalCount > maxEntries || totalBytes > maxBytes); i++) {
        const e = entries[i];
        try {
          await fs.promises.unlink(e.file);
          totalCount--;
          totalBytes -= e.size;
          removed++;
          mem.delete(e.key);
        } catch (err) {}
      }
      if (removed) {
        stats.evictions += removed;
        stats.cleans++;
      }
    }).catch(() => {});
  }

  function enforceLimits() {
    return runEnforce();
  }

  async function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try { await fs.promises.mkdir(cacheDir, { recursive: true }); } catch (e) {}
      let names = [];
      try { names = await fs.promises.readdir(cacheDir); } catch (e) { names = []; }
      for (const name of names) {
        // 清理：旧版 240 缓存（<40hex>.jpg）不再命中，按需移除；当前/旧版遗留 .tmp 一并清掉
        if (LEGACY_CACHE_FILE_RE.test(name) || LEGACY_CACHE_TMP_RE.test(name) || CACHE_TMP_RE.test(name)) {
          try { await fs.promises.unlink(path.join(cacheDir, name)); } catch (e) {}
        }
      }
      await enforceLimits();
    })().catch(() => {});
    return initPromise;
  }

  function withTimeout(promiseFactory) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const err = new Error('缩略图生成超时');
        err.code = 'thumbnail_timeout';
        reject(err);
      }, timeoutMs);
      let p;
      try { p = Promise.resolve(promiseFactory()); } catch (e) {
        if (!settled) { settled = true; clearTimeout(timer); reject(e); }
        return;
      }
      p.then((value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }, (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  function validateCachedJpeg(buf) {
    let dims = null;
    try { dims = parseJpegDimensions(buf); } catch (e) { dims = null; }
    if (!dims || !(dims.width > 0) || !(dims.height > 0)) return null;
    if (dims.width > maxWidth || dims.height > maxHeight) return null;
    if (typeof nativeImage.createFromBuffer === 'function') {
      let img = null;
      try { img = nativeImage.createFromBuffer(buf); } catch (e) { return null; }
      if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) return null;
      const sz = typeof img.getSize === 'function' ? img.getSize() : null;
      const w = sz ? Number(sz.width) || 0 : 0;
      const h = sz ? Number(sz.height) || 0 : 0;
      if (!w || !h || w !== dims.width || h !== dims.height) return null;
      if (w > maxWidth || h > maxHeight) return null;
      return { width: w, height: h };
    }
    return { width: dims.width, height: dims.height };
  }

  async function readDisk(key) {
    const file = cacheFileOf(key);
    let buf = null;
    try { buf = await fs.promises.readFile(file); } catch (e) { return null; }
    const dims = validateCachedJpeg(buf);
    if (!dims) {
      try { await fs.promises.unlink(file); } catch (e) {}
      return null;
    }
    return { buffer: buf, width: dims.width, height: dims.height };
  }

  async function touchKey(key, memEntry, filePath) {
    const t = nextClockMs();
    if (memEntry) memEntry.at = t;
    try { await fs.promises.utimes(filePath, new Date(t), new Date(t)); } catch (e) {}
  }

  async function writeCacheFile(key, buffer) {
    await fs.promises.mkdir(cacheDir, { recursive: true });
    const dest = cacheFileOf(key);
    const tmp = dest + '.tmp';
    try {
      await fs.promises.writeFile(tmp, buffer);
      try {
        await fs.promises.rename(tmp, dest);
      } catch (e) {
        try { await fs.promises.unlink(dest); } catch (e2) {}
        await fs.promises.rename(tmp, dest);
      }
    } catch (e) {
      try { await fs.promises.unlink(tmp); } catch (e2) {}
      throw e;
    }
  }

  function thumbKeyFor(filePath, st) {
    const abs = path.resolve(String(filePath)).toLowerCase();
    const hash = crypto.createHash('sha1').update(THUMB_KEY_VERSION + '|' + abs + '|' + st.size + '|' + st.mtimeMs).digest('hex');
    return THUMB_KEY_VERSION + '-' + hash;
  }

  async function generateAndStore(targetPath, key) {
    let img = null;
    try {
      img = await withTimeout(() => nativeImage.createThumbnailFromPath(targetPath, { width: maxWidth, height: maxHeight }));
    } catch (e) {
      if (e && e.code === 'thumbnail_timeout') stats.timeouts++;
      markNegative(key);
      stats.failures++;
      return fail((e && e.message) || '缩略图生成失败');
    }
    try {
      if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) throw new Error('无法生成缩略图');
      let sz = img && typeof img.getSize === 'function' ? img.getSize() : null;
      let w = sz ? Number(sz.width) || 0 : 0;
      let h = sz ? Number(sz.height) || 0 : 0;
      if (!w || !h) throw new Error('缩略图尺寸无效');
      if ((w > maxWidth || h > maxHeight) && typeof img.resize === 'function') {
        const scale = Math.min(maxWidth / w, maxHeight / h);
        const nw = Math.max(1, Math.round(w * scale));
        const nh = Math.max(1, Math.round(h * scale));
        img = img.resize({ width: nw, height: nh, quality: 'good' });
        sz = img && typeof img.getSize === 'function' ? img.getSize() : null;
        w = sz ? Number(sz.width) || 0 : 0;
        h = sz ? Number(sz.height) || 0 : 0;
        if (!w || !h) throw new Error('缩略图尺寸无效');
      }
      if (w > maxWidth || h > maxHeight) throw new Error('缩略图超出尺寸上限');
      const buf = img.toJPEG(quality);
      if (!isJpegBuffer(buf)) throw new Error('缩略图编码失败');
      let stored = false;
      try {
        await writeCacheFile(key, buf);
        stored = true;
        const t = new Date(nextClockMs());
        try { await fs.promises.utimes(cacheFileOf(key), t, t); } catch (e) {}
      } catch (e) {
        stats.cacheWriteFailures++;
      }
      const entry = {
        dataUrl: dataUrlOf(buf),
        bytes: buf.length,
        width: w,
        height: h,
        at: stored ? lastClockMs : nextClockMs()
      };
      putMem(key, entry);
      neg.delete(key);
      stats.generated++;
      if (stored) { try { await enforceLimits(); } catch (e) {} }
      return { ok: true, dataUrl: entry.dataUrl, width: entry.width, height: entry.height, bytes: entry.bytes, cacheHit: false, key };
    } catch (e) {
      markNegative(key);
      stats.failures++;
      return fail((e && e.message) || '缩略图生成失败');
    }
  }

  function validPayloadShape(p) {
    if (!p || typeof p !== 'object') return { ok: false, error: '缺少产出信息' };
    const rawFull = typeof p.fullPath === 'string' ? p.fullPath.trim() : '';
    if (!rawFull || rawFull.length > 4096) return { ok: false, error: '产出路径无效' };
    if (/[\u0000-\u001f]/.test(rawFull)) return { ok: false, error: '产出路径无效' };
    if (hasParentSegment(rawFull)) return { ok: false, error: '拒绝越界操作：产出路径包含 ..' };
    if (!path.isAbsolute(rawFull)) return { ok: false, error: '产出路径必须是绝对路径' };
    const rawKind = p.kind == null || p.kind === '' ? 'file' : String(p.kind).toLowerCase();
    if (rawKind !== 'file' && rawKind !== 'sequence') return { ok: false, error: '产出类型无效' };
    const firstRaw = p.first == null ? '' : String(p.first);
    if (rawKind === 'sequence' && !firstRaw) return { ok: false, error: '序列首帧无效' };
    if (firstRaw !== '' && !isSafeFirst(firstRaw)) return { ok: false, error: '序列首帧无效' };
    return { ok: true };
  }

  async function getForOutput(payload) {
    stats.requests++;
    try {
      const shape = validPayloadShape(payload);
      if (!shape.ok) { stats.rejected++; return fail(shape.error); }
      if (!resolveOutputTarget) { stats.rejected++; return fail('产出校验不可用'); }
      let t = null;
      try { t = resolveOutputTarget(payload); if (t && typeof t.then === 'function') t = await t; } catch (e) { t = null; }
      if (!t || !t.ok) { stats.rejected++; return fail((t && t.error) || '产出校验失败'); }
      const kind = String(t.kind || payload.kind || 'file').toLowerCase() === 'sequence' ? 'sequence' : 'file';
      const targetRaw = String(t.openPath || t.full || '');
      if (!targetRaw || /[\u0000-\u001f]/.test(targetRaw)) { stats.rejected++; return fail('产出路径无效'); }
      const target = path.resolve(targetRaw);
      const full = t.full ? path.resolve(String(t.full)) : '';
      if (kind === 'sequence') {
        if (!full || !isInsideOrSame(full, target) || samePath(full, target)) { stats.rejected++; return fail('序列首帧路径无效'); }
      } else {
        if (!full || !samePath(full, target)) { stats.rejected++; return fail('产出路径无效'); }
      }
      const project = t.project ? path.resolve(String(t.project)) : '';
      if (!project) { stats.rejected++; return fail('缺少所属项目'); }
      if (!t.external) {
        if (!isInsideOrSame(project, target) || samePath(project, target)) { stats.rejected++; return fail('拒绝越界操作：产出不在项目目录内'); }
      }
      const ext = path.extname(target).toLowerCase();
      const typeInfo = recentOutputsCore.classifyOutputType({ kind: 'file', ext: ext.replace(/^\./, ''), fullPath: target });
      if (typeInfo.typeKey !== 'video' && typeInfo.typeKey !== 'image') { stats.rejected++; return fail('不支持的缩略图类型'); }

      let lst = null;
      try { lst = await fs.promises.lstat(target); } catch (e) { lst = null; }
      if (!lst) return fail('产出文件不存在');
      let st = lst;
      if (lst.isSymbolicLink()) {
        if (!t.external && !ledgerCore.realpathInside(project, target, false)) { stats.rejected++; return fail('拒绝越界操作：产出真实路径不在项目目录内'); }
        try { st = await fs.promises.stat(target); } catch (e) { return fail('产出文件不存在'); }
      } else if (!t.external && !ledgerCore.realpathInside(project, target, false)) {
        stats.rejected++;
        return fail('拒绝越界操作：产出真实路径不在项目目录内');
      }
      if (!st || !st.isFile()) return fail('产出不是文件');

      await init();
      const key = thumbKeyFor(target, st);
      const memHit = mem.get(key);
      if (memHit) {
        stats.memoryHits++;
        await touchKey(key, memHit, cacheFileOf(key));
        return { ok: true, dataUrl: memHit.dataUrl, width: memHit.width, height: memHit.height, bytes: memHit.bytes, cacheHit: true, key };
      }
      const diskHit = await readDisk(key);
      if (diskHit) {
        stats.diskHits++;
        const entry = {
          dataUrl: dataUrlOf(diskHit.buffer),
          bytes: diskHit.buffer.length,
          width: diskHit.width,
          height: diskHit.height,
          at: nextClockMs()
        };
        putMem(key, entry);
        await touchKey(key, entry, cacheFileOf(key));
        return { ok: true, dataUrl: entry.dataUrl, width: entry.width, height: entry.height, bytes: entry.bytes, cacheHit: true, key };
      }
      const memNow = mem.get(key);
      if (memNow) {
        stats.memoryHits++;
        await touchKey(key, memNow, cacheFileOf(key));
        return { ok: true, dataUrl: memNow.dataUrl, width: memNow.width, height: memNow.height, bytes: memNow.bytes, cacheHit: true, key };
      }
      if (neg.has(key)) {
        stats.negativeHits++;
        return fail('缩略图生成失败（本会话已记录）');
      }
      let job = inflight.get(key);
      if (!job) {
        job = runLimited(() => generateAndStore(target, key)).then((res) => {
          inflight.delete(key);
          return res;
        }, (err) => {
          inflight.delete(key);
          markNegative(key);
          stats.failures++;
          return fail((err && err.message) || '缩略图生成失败');
        });
        inflight.set(key, job);
      }
      return await job;
    } catch (e) {
      stats.failures++;
      return fail((e && e.message) || '缩略图生成失败');
    }
  }

  return {
    cacheDir,
    stats,
    init,
    enforceLimits,
    getForOutput,
    getStats: () => Object.assign({}, stats)
  };
}

module.exports = {
  THUMB_MAX_WIDTH,
  THUMB_MAX_HEIGHT,
  THUMB_JPEG_QUALITY,
  THUMB_MAX_ENTRIES,
  THUMB_MAX_BYTES,
  THUMB_CONCURRENCY,
  THUMB_TIMEOUT_MS,
  THUMB_CACHE_DIRNAME,
  THUMB_KEY_VERSION,
  createThumbnailCache
};
