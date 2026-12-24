#!/usr/bin/env node
/*
 * 最近产出缩略图缓存纯 Node 单元测试（app/thumbnail-cache.js）。
 * 不启动 Electron：用可控 fake nativeImage + 临时 userData / 临时项目文件覆盖：
 *  - 成功生成 data URL / 尺寸 / JPEG 质量 / 缩放；内存与磁盘缓存命中；mtime/size 变化失效重生成；
 *  - RC44：480 上限 / 800 条 / 150MB / 磁盘键 v2-480 前缀（旧 240 缓存不命中且启动清理）；
 *  - 序列使用首帧（且只受首帧 mtime 影响）；缺失/目录/音频/文本/越界/非白名单（含外部台账白名单）拒绝；
 *  - LRU 500/50MB 默认常量 + 可注入条目/字节双上限清理、访问刷新、启动清理 stale .tmp 且不动外部文件；
 *  - 会话内负缓存不落盘；超时 2s 默认常量 + 注入超时；并发队列上限；任何失败/异常不抛出主流程。
 *
 * Run: node scripts/run-thumbnail-unit.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const APP_ROOT = path.resolve(__dirname, '..');
const TC = require(path.join(APP_ROOT, 'thumbnail-cache.js'));

const TMP_BASE = process.env.PST_THUMB_TMP || os.tmpdir();
fs.mkdirSync(TMP_BASE, { recursive: true });
const RUN_TMP = fs.mkdtempSync(path.join(TMP_BASE, 'pst-thumb-unit-'));
const PROJECT = path.join(RUN_TMP, 'project');
const EXTERNAL_DIR = path.join(RUN_TMP, 'external');
fs.mkdirSync(PROJECT, { recursive: true });
fs.mkdirSync(EXTERNAL_DIR, { recursive: true });

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function check(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function norm(p) {
  let s = path.resolve(String(p || ''));
  if (process.platform === 'win32') s = s.toLowerCase();
  return s;
}
function inside(root, p) {
  const r = norm(root), c = norm(p);
  if (!r || !c) return false;
  if (r === c) return true;
  return c.startsWith(r + path.sep);
}
function writeProjectFile(rel, content) {
  const full = path.join(PROJECT, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}
function writeExternalFile(rel, content) {
  const full = path.join(EXTERNAL_DIR, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}
let fileSeq = 0;
function uniqueContent(n) {
  fileSeq++;
  return Buffer.from('PNG-DATA-' + fileSeq + '-' + String(n || 8).repeat(8));
}

/* 与主进程 resolveOutputOpenTarget 同口径的最小测试替身：
 * 项目内路径放行；项目外仅放行已登记在 externalSet 的路径；序列解析首帧。 */
function makeResolver(project, externalSet) {
  const calls = [];
  const fn = (p) => {
    calls.push(p);
    try {
      if (!p || typeof p !== 'object') return { ok: false, error: '缺少产出信息' };
      if (typeof p.projectPath !== 'string' || norm(p.projectPath) !== norm(project)) return { ok: false, error: '项目路径无效' };
      const full = path.resolve(String(p.fullPath || ''));
      const isRoot = norm(full) === norm(project);
      if (isRoot) return { ok: false, error: '拒绝越界操作：产出不在项目目录内' };
      const external = !inside(project, full);
      if (external && !(externalSet && externalSet.has(norm(full)))) {
        return { ok: false, error: '拒绝越界操作：产出不在项目目录内或未登记' };
      }
      const kind = String(p.kind || 'file').toLowerCase() === 'sequence' ? 'sequence' : 'file';
      let openPath = full;
      if (kind === 'sequence') {
        const first = String(p.first || '').trim();
        if (first) {
          if (/[\\/:]/.test(first) || first === '.' || first === '..') return { ok: false, error: '拒绝越界操作：序列帧不在产出目录内' };
          openPath = path.resolve(full, first);
          if (!inside(full, openPath) || norm(openPath) === norm(full)) return { ok: false, error: '拒绝越界操作：序列帧不在产出目录内' };
        }
      }
      return { ok: true, project: path.resolve(project), full, openPath, kind, external, relPath: String(p.relPath || '') };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  };
  fn.calls = calls;
  return fn;
}
const RESOLVER = makeResolver(PROJECT, new Set());

/* 生成 64 字节、结构完整的基线 JPEG（SOI + APP0 + SOF0 + SOS + 扫描数据 + EOI），
 * 供损坏磁盘缓存 / 空白校验测试使用；旧版仅首尾 FFD8/FFD9 的 64B 样本已不足以覆盖可靠校验。 */
function makeJpeg(w, h, seed) {
  const b = Buffer.alloc(64);
  b[0] = 0xff; b[1] = 0xd8;
  let o = 2;
  b[o++] = 0xff; b[o++] = 0xe0;
  b.writeUInt16BE(16, o); o += 2;
  Buffer.from([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]).copy(b, o); o += 14;
  b[o++] = 0xff; b[o++] = 0xc0;
  b.writeUInt16BE(11, o); o += 2;
  b[o++] = 8;
  b.writeUInt16BE(h & 0xffff, o); o += 2;
  b.writeUInt16BE(w & 0xffff, o); o += 2;
  b[o++] = 1; b[o++] = 1; b[o++] = 0x11; b[o++] = 0;
  b[o++] = 0xff; b[o++] = 0xda;
  b.writeUInt16BE(8, o); o += 2;
  b[o++] = 1; b[o++] = 1; b[o++] = 0; b[o++] = 0; b[o++] = 63; b[o++] = 0;
  for (let i = 0; i < 19; i++) b[o++] = (seed * 31 + i * 7) & 0x7f;
  b[62] = 0xff; b[63] = 0xd9;
  return b;
}
function createFakeNative(opts) {
  const o = opts || {};
  const st = {
    calls: [], active: 0, maxActive: 0, toJpegArgs: [], resizeCalls: [],
    mode: o.mode || 'ok', delayMs: o.delayMs || 0, seed: o.seed || 0,
    dims: o.dims || { width: 480, height: 270 }, failureMessage: o.failureMessage || 'fake native failure'
  };
  function makeImg(w, h) {
    return {
      isEmpty() { return !(w > 0 && h > 0); },
      getSize() { return { width: w, height: h }; },
      resize(size) {
        const nw = Math.max(1, Number(size && size.width) || 1);
        const nh = Math.max(1, Number(size && size.height) || 1);
        st.resizeCalls.push({ from: [w, h], to: [nw, nh] });
        return makeImg(nw, nh);
      },
      toJPEG(q) {
        st.toJpegArgs.push(q);
        st.seed++;
        return makeJpeg(w, h, st.seed);
      }
    };
  }
  const nativeImage = {
    createThumbnailFromPath: async (filePath, size) => {
      st.calls.push({ filePath, size });
      st.active++;
      if (st.active > st.maxActive) st.maxActive = st.active;
      try {
        if (st.delayMs) await sleep(st.delayMs);
        if (st.mode === 'throw') throw new Error(st.failureMessage);
        if (st.mode === 'null') return null;
        if (st.mode === 'empty') return { isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }), toJPEG: () => Buffer.from([0xff, 0xd8, 0xff, 0xd9]) };
        if (st.mode === 'hang') return await new Promise(() => {});
        let dims = st.dims;
        if (typeof dims === 'function') dims = dims(filePath);
        return makeImg(dims.width, dims.height);
      } finally {
        st.active = Math.max(0, st.active - 1);
      }
    },
    createFromBuffer: (buf) => {
      if (o.decodeFail) return makeImg(0, 0);
      if (!Buffer.isBuffer(buf) || buf.length < 14) return makeImg(0, 0);
      let pos = 2;
      const end = buf.length - 2;
      while (pos + 4 <= end) {
        if (buf[pos] !== 0xff) return makeImg(0, 0);
        const marker = buf[pos + 1];
        const segLen = buf.readUInt16BE(pos + 2);
        if (segLen < 2 || pos + 2 + segLen > end) return makeImg(0, 0);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          if (segLen < 11 || pos + 9 > end) return makeImg(0, 0);
          const hh = buf.readUInt16BE(pos + 5);
          const ww = buf.readUInt16BE(pos + 7);
          return makeImg(ww, hh);
        }
        if (marker === 0xda) return makeImg(0, 0);
        pos += 2 + segLen;
      }
      return makeImg(0, 0);
    }
  };
  return { nativeImage, state: st };
}
function newCache(name, fake, opts) {
  const userDir = path.join(RUN_TMP, 'user-' + name);
  const cache = TC.createThumbnailCache(Object.assign({
    nativeImage: fake.nativeImage,
    userDataDir: userDir,
    resolveOutputTarget: RESOLVER
  }, opts || {}));
  return { cache, userDir, cacheDir: cache.cacheDir };
}
function listOwnJpgs(dir) {
  try { return fs.readdirSync(dir).filter(n => /^v2-480-[0-9a-f]{40}\.jpg$/.test(n)).sort(); }
  catch (e) { return []; }
}
function filePayload(full, extra) {
  return Object.assign({ projectPath: PROJECT, fullPath: full, relPath: '', kind: 'file', first: '', prefix: '' }, extra || {});
}
function seqPayload(dir, first, extra) {
  return Object.assign({ projectPath: PROJECT, fullPath: dir, relPath: '', kind: 'sequence', first: first || '', prefix: 'shot_' }, extra || {});
}
function decodeDataUrl(dataUrl) {
  check(typeof dataUrl === 'string' && dataUrl.indexOf('data:image/jpeg;base64,') === 0, 'dataUrl 前缀应为 JPEG');
  return Buffer.from(dataUrl.slice('data:image/jpeg;base64,'.length), 'base64');
}

test('常量与默认配置：480 上限 / JPEG 80 / 800 条 / 150MB / 并发 2 / 超时 2s / thumbnails 目录 / v2-480 键版本', () => {
  check(TC.THUMB_MAX_WIDTH === 480 && TC.THUMB_MAX_HEIGHT === 480, 'max dims');
  check(TC.THUMB_JPEG_QUALITY === 80, 'jpeg quality');
  check(TC.THUMB_MAX_ENTRIES === 800, 'max entries');
  check(TC.THUMB_MAX_BYTES === 150 * 1024 * 1024, 'max bytes');
  check(TC.THUMB_CONCURRENCY === 2, 'concurrency');
  check(TC.THUMB_TIMEOUT_MS === 2000, 'timeout');
  check(TC.THUMB_CACHE_DIRNAME === 'thumbnails', 'dir name');
  check(TC.THUMB_KEY_VERSION === 'v2-480', 'key version');
  const fake = createFakeNative();
  const c = TC.createThumbnailCache({ nativeImage: fake.nativeImage, userDataDir: path.join(RUN_TMP, 'user-defaults') });
  check(norm(c.cacheDir) === norm(path.join(RUN_TMP, 'user-defaults', 'thumbnails')), 'cacheDir=' + c.cacheDir);
  const s = c.getStats();
  check(s.requests === 0 && s.generated === 0 && s.failures === 0, 'initial stats');
});

test('图片生成成功：调用 createThumbnailFromPath(480,480) → toJPEG(80)，返回 dataUrl/尺寸/字节数并写缓存', async () => {
  const fake = createFakeNative({ seed: 10 });
  const { cache, cacheDir } = newCache('image-ok', fake);
  const f = writeProjectFile('render/hero.png', uniqueContent(40));
  const r = await cache.getForOutput(filePayload(f, { relPath: 'render/hero.png' }));
  check(r.ok === true, 'expected ok: ' + JSON.stringify(r));
  check(r.cacheHit === false, 'first hit should be miss');
  check(r.width === 480 && r.height === 270, 'dims=' + r.width + 'x' + r.height);
  const buf = decodeDataUrl(r.dataUrl);
  check(buf.length === 64 && buf.length === r.bytes, 'bytes=' + r.bytes + '/' + buf.length);
  check(fake.state.calls.length === 1, 'native calls=' + fake.state.calls.length);
  check(fake.state.calls[0].filePath === f, 'native path');
  check(fake.state.calls[0].size && fake.state.calls[0].size.width === 480 && fake.state.calls[0].size.height === 480, 'native requested 480x480');
  check(fake.state.toJpegArgs.length === 1 && fake.state.toJpegArgs[0] === 80, 'jpeg quality arg=' + fake.state.toJpegArgs[0]);
  const cacheFile = path.join(cacheDir, r.key + '.jpg');
  check(fs.existsSync(cacheFile), 'cache file exists');
  check(!fs.existsSync(cacheFile + '.tmp'), 'no tmp left');
  check(!fs.existsSync(path.join(cacheDir, r.key + '.jpg.tmp')), 'no .jpg.tmp left');
  const st = cache.getStats();
  check(st.generated === 1 && st.failures === 0 && st.rejected === 0 && st.maxActive === 1, 'stats=' + JSON.stringify(st));
});

test('缓存键 = v2-480-<sha1(v2-480|绝对路径小写|size|mtimeMs)>，文件名 <key>.jpg', async () => {
  const fake = createFakeNative();
  const { cache } = newCache('key-shape', fake);
  const f = writeProjectFile('render/keyname.jpg', uniqueContent(33));
  const st0 = fs.statSync(f);
  const expectKey = 'v2-480-' + crypto.createHash('sha1').update('v2-480|' + path.resolve(f).toLowerCase() + '|' + st0.size + '|' + st0.mtimeMs).digest('hex');
  const r = await cache.getForOutput(filePayload(f));
  check(r.ok === true, 'ok');
  check(r.key === expectKey, 'key mismatch ' + r.key + ' vs ' + expectKey);
  check(/^v2-480-[0-9a-f]{40}$/.test(r.key), 'key shape');
  check(fs.existsSync(path.join(cache.cacheDir, expectKey + '.jpg')), 'filename is key.jpg');
});

test('竖图与超尺寸图缩放：900×1200 → 360×480（保持比例，不再超 480 上限）', async () => {
  const fake = createFakeNative({ dims: { width: 900, height: 1200 } });
  const { cache } = newCache('resize', fake);
  const f = writeProjectFile('render/portrait.png', uniqueContent(24));
  const r = await cache.getForOutput(filePayload(f));
  check(r.ok === true, 'ok: ' + JSON.stringify(r));
  check(r.width === 360 && r.height === 480, 'dims=' + r.width + 'x' + r.height);
  check(fake.state.resizeCalls.length === 1, 'resize calls=' + fake.state.resizeCalls.length);
  check(fake.state.resizeCalls[0].from[0] === 900 && fake.state.resizeCalls[0].from[1] === 1200, 'from');
  check(fake.state.resizeCalls[0].to[0] === 360 && fake.state.resizeCalls[0].to[1] === 480, 'to');
  check(fake.state.toJpegArgs[0] === 80, 'quality');
});

test('内存缓存命中：第二次相同产出不再生成，返回 cacheHit=true 与相同 dataUrl', async () => {
  const fake = createFakeNative();
  const { cache } = newCache('mem-hit', fake);
  const f = writeProjectFile('render/mem.png', uniqueContent(30));
  const r1 = await cache.getForOutput(filePayload(f));
  const r2 = await cache.getForOutput(filePayload(f));
  check(r1.ok && r2.ok && r1.cacheHit === false && r2.cacheHit === true, 'cacheHit flags');
  check(r1.dataUrl === r2.dataUrl, 'dataUrl equal');
  check(fake.state.calls.length === 1, 'native calls=' + fake.state.calls.length);
  const st = cache.getStats();
  check(st.generated === 1 && st.memoryHits === 1 && st.diskHits === 0, 'stats=' + JSON.stringify(st));
});

test('磁盘缓存命中：新实例同 userData 直接读缓存，不调用 nativeImage 生成', async () => {
  const fake1 = createFakeNative({ seed: 3 });
  const first = newCache('disk-hit', fake1);
  const f = writeProjectFile('render/disk.png', uniqueContent(31));
  const r1 = await first.cache.getForOutput(filePayload(f));
  check(r1.ok === true, 'first ok');
  const fake2 = createFakeNative();
  const c2 = TC.createThumbnailCache({ nativeImage: fake2.nativeImage, userDataDir: first.userDir, resolveOutputTarget: RESOLVER });
  const r2 = await c2.getForOutput(filePayload(f));
  check(r2.ok === true && r2.cacheHit === true, 'disk hit: ' + JSON.stringify({ ok: r2.ok, hit: r2.cacheHit, err: r2.error }));
  check(r2.dataUrl === r1.dataUrl, 'same dataUrl');
  check(r2.width === 480 && r2.height === 270, 'dims from disk=' + r2.width + 'x' + r2.height);
  check(fake2.state.calls.length === 0, 'native not called');
  const st2 = c2.getStats();
  check(st2.diskHits === 1 && st2.generated === 0 && st2.memoryHits === 0, 'stats2=' + JSON.stringify(st2));
});

test('mtime 变化失效并重新生成（新键、新 dataUrl），再次请求命中新缓存', async () => {
  const fake = createFakeNative({ seed: 1 });
  const { cache, cacheDir } = newCache('mtime', fake);
  const f = writeProjectFile('render/change_mtime.png', uniqueContent(28));
  const r1 = await cache.getForOutput(filePayload(f));
  check(r1.ok === true, 'r1');
  const past = new Date(Date.now() - 60000);
  fs.utimesSync(f, past, past);
  const r2 = await cache.getForOutput(filePayload(f));
  check(r2.ok === true && r2.cacheHit === false, 'r2 should regenerate: ' + JSON.stringify({ hit: r2.cacheHit, err: r2.error }));
  check(r2.key !== r1.key, 'key changed');
  check(r2.dataUrl !== r1.dataUrl, 'dataUrl changed');
  check(fake.state.calls.length === 2, 'native calls=' + fake.state.calls.length);
  check(fs.existsSync(path.join(cacheDir, r2.key + '.jpg')), 'new cache file');
  const r3 = await cache.getForOutput(filePayload(f));
  check(r3.ok === true && r3.cacheHit === true && r3.key === r2.key, 'r3 hit');
  check(fake.state.calls.length === 2, 'still 2 calls');
});

test('size 变化失效并重新生成', async () => {
  const fake = createFakeNative({ seed: 5 });
  const { cache } = newCache('size-change', fake);
  const f = writeProjectFile('render/change_size.png', uniqueContent(28));
  const r1 = await cache.getForOutput(filePayload(f));
  check(r1.ok === true, 'r1');
  fs.writeFileSync(f, Buffer.concat([fs.readFileSync(f), Buffer.from('MORE-BYTES')]));
  const r2 = await cache.getForOutput(filePayload(f));
  check(r2.ok === true && r2.cacheHit === false, 'r2 regenerate');
  check(r2.key !== r1.key, 'key changed');
  check(fake.state.calls.length === 2, 'native calls=' + fake.state.calls.length);
});

test('序列使用首帧：nativeImage 只读 first 帧；改第二帧不失效，改首帧失效', async () => {
  const fake = createFakeNative({ seed: 7 });
  const { cache } = newCache('sequence', fake);
  const dir = path.join(PROJECT, 'render', 'SEQ_shot');
  fs.mkdirSync(dir, { recursive: true });
  const f1 = path.join(dir, 'shot_0001.png');
  const f2 = path.join(dir, 'shot_0002.png');
  fs.writeFileSync(f1, uniqueContent(44));
  fs.writeFileSync(f2, uniqueContent(45));
  const r1 = await cache.getForOutput(seqPayload(dir, 'shot_0001.png'));
  check(r1.ok === true, 'seq ok: ' + JSON.stringify(r1));
  check(fake.state.calls.length === 1 && fake.state.calls[0].filePath === f1, 'native path should be first frame: ' + fake.state.calls[0].filePath);
  check(r1.width === 480 && r1.height === 270, 'dims');
  const t2 = new Date(Date.now() - 30000);
  fs.utimesSync(f2, t2, t2);
  const r2 = await cache.getForOutput(seqPayload(dir, 'shot_0001.png'));
  check(r2.ok === true && r2.cacheHit === true, 'changing 2nd frame should not invalidate');
  check(fake.state.calls.length === 1, 'no regen for 2nd frame');
  const t1 = new Date(Date.now() - 90000);
  fs.utimesSync(f1, t1, t1);
  const r3 = await cache.getForOutput(seqPayload(dir, 'shot_0001.png'));
  check(r3.ok === true && r3.cacheHit === false && r3.key !== r1.key, 'changing first frame regenerates');
  check(fake.state.calls.length === 2 && fake.state.calls[1].filePath === f1, 'native first frame again');
});

test('序列缺失首帧 / 未给首帧 / 首帧不存在 → 失败回退（不生成缩略图）', async () => {
  const fake = createFakeNative();
  const { cache } = newCache('sequence-missing', fake);
  const dir = path.join(PROJECT, 'render', 'SEQ_missing');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'shot_0001.png'), uniqueContent(20));
  const rNoFirst = await cache.getForOutput(seqPayload(dir, ''));
  check(rNoFirst.ok === false, 'no first should fail');
  const rGhost = await cache.getForOutput(seqPayload(dir, 'shot_0099.png'));
  check(rGhost.ok === false, 'missing first frame should fail');
  check(fake.state.calls.length === 0, 'native not called for invalid seq');
});

test('拒绝越界/畸形载荷：.. / 相对路径 / 非法 kind / 首帧带路径 / 非白名单项目外路径', async () => {
  const fake = createFakeNative();
  const resolver = makeResolver(PROJECT, new Set());
  const { cache } = newCache('security-shape', fake, { resolveOutputTarget: resolver });
  const outside = writeExternalFile('outside_not_registered.png', uniqueContent(12));
  const dotdot = PROJECT + path.sep + '..' + path.sep + 'outside_not_registered.png';
  const cases = [
    [null, 'null payload'],
    [{}, 'empty payload'],
    [filePayload(PROJECT + path.sep + 'render' + path.sep + '..' + path.sep + '..' + path.sep + 'outside.png'), 'fullPath ..'],
    [filePayload('relative/clip.png'), 'relative path'],
    [filePayload(outside), 'outside non-whitelisted'],
    [filePayload(writeProjectFile('render/ok.png', uniqueContent(19)), { kind: 'project' }), 'invalid kind'],
    [seqPayload(path.join(PROJECT, 'render'), '../escape.png'), 'first has ..'],
    [seqPayload(path.join(PROJECT, 'render'), 'sub/frame.png'), 'first has slash'],
    [filePayload(path.join(PROJECT, 'render', 'has\u0000null.png')), 'control char'],
    [{ projectPath: PROJECT, fullPath: 12345, kind: 'file' }, 'non-string fullPath']
  ];
  for (const [payload, label] of cases) {
    const r = await cache.getForOutput(payload);
    check(r && r.ok === false, label + ' should fail: ' + JSON.stringify(r));
  }
  check(!resolver.calls.some(p => p && typeof p.fullPath === 'string' && /(^|[\\/])\.\.([\\/]|$)/.test(p.fullPath)), 'resolver should not see .. payloads');
  const dotdotCall = resolver.calls.find(p => p && typeof p.fullPath === 'string' && p.fullPath.indexOf('..' + path.sep) >= 0);
  check(!dotdotCall, '.. never forwarded to resolver');
  check(listOwnJpgs(cache.cacheDir).length === 0, 'no cache files written');
  check(fake.state.calls.length === 0, 'native not called');
  const st = cache.getStats();
  check(st.rejected >= 9, 'rejected=' + st.rejected);
});

test('不存在 / 目录 / 音频 / 文本 均失败且不调用生成；普通图片/视频通过', async () => {
  const fake = createFakeNative();
  const { cache } = newCache('kinds', fake);
  const missing = path.join(PROJECT, 'render', 'missing.png');
  const dirNamedMp4 = path.join(PROJECT, 'render', 'folder.mp4');
  fs.mkdirSync(dirNamedMp4, { recursive: true });
  const audio = writeProjectFile('render/voice.wav', uniqueContent(10));
  const txt = writeProjectFile('render/note.txt', uniqueContent(10));
  const rMissing = await cache.getForOutput(filePayload(missing));
  check(rMissing.ok === false, 'missing');
  const rDir = await cache.getForOutput(filePayload(dirNamedMp4));
  check(rDir.ok === false, 'directory with media ext');
  const rAudio = await cache.getForOutput(filePayload(audio));
  check(rAudio.ok === false, 'audio');
  const rTxt = await cache.getForOutput(filePayload(txt));
  check(rTxt.ok === false, 'txt');
  check(fake.state.calls.length === 0, 'native not called for rejected');
  const video = writeProjectFile('render/clip.mp4', uniqueContent(10));
  const rVideo = await cache.getForOutput(filePayload(video));
  check(rVideo.ok === true, 'video allowed: ' + JSON.stringify(rVideo));
  check(fake.state.calls.length === 1 && fake.state.calls[0].filePath === video, 'native called for video');
  const image = writeProjectFile('render/photo.jpeg', uniqueContent(10));
  const rImage = await cache.getForOutput(filePayload(image));
  check(rImage.ok === true, 'jpeg allowed');
});

test('项目外路径仅放行 resolver 确认的外部台账产出，未登记直接拒绝', async () => {
  const fake = createFakeNative();
  const extSet = new Set();
  const resolver = makeResolver(PROJECT, extSet);
  const { cache } = newCache('external', fake, { resolveOutputTarget: resolver });
  const extFile = writeExternalFile('ledger_ok.png', uniqueContent(18));
  const rDenied = await cache.getForOutput(filePayload(extFile));
  check(rDenied.ok === false, 'unregistered external should be denied');
  check(/未登记|越界/.test(rDenied.error || ''), 'error=' + rDenied.error);
  extSet.add(norm(extFile));
  const rAllowed = await cache.getForOutput(filePayload(extFile));
  check(rAllowed.ok === true, 'registered external should work: ' + JSON.stringify(rAllowed));
  const extSeqDir = path.join(EXTERNAL_DIR, 'ledger_seq');
  fs.mkdirSync(extSeqDir, { recursive: true });
  const extFirst = path.join(extSeqDir, 'es_0001.png');
  fs.writeFileSync(extFirst, uniqueContent(18));
  const rSeqDenied = await cache.getForOutput(seqPayload(extSeqDir, 'es_0001.png'));
  check(rSeqDenied.ok === false, 'unregistered external sequence denied');
  extSet.add(norm(extSeqDir));
  const rSeqAllowed = await cache.getForOutput(seqPayload(extSeqDir, 'es_0001.png'));
  check(rSeqAllowed.ok === true, 'registered external sequence allowed: ' + JSON.stringify(rSeqAllowed));
  check(fake.state.calls.some(c => c.filePath === extFile), 'native ext file');
  check(fake.state.calls.some(c => c.filePath === extFirst), 'native ext first frame');
  check(/^data:image\/jpeg;base64,/.test(rAllowed.dataUrl || '') && rAllowed.width === 480 && rAllowed.height === 270, 'external ledger file returns jpeg dataUrl/dims');
  check(/^data:image\/jpeg;base64,/.test(rSeqAllowed.dataUrl || '') && rSeqAllowed.width === 480 && rSeqAllowed.height === 270, 'external ledger sequence returns jpeg dataUrl/dims');
  const extUserDir = path.dirname(cache.cacheDir);
  const c2 = TC.createThumbnailCache({ nativeImage: fake.nativeImage, userDataDir: extUserDir, resolveOutputTarget: resolver });
  const callsBeforeDiskHit = fake.state.calls.length;
  const rDiskHit = await c2.getForOutput(filePayload(extFile));
  check(rDiskHit.ok === true && rDiskHit.cacheHit === true && /^data:image\/jpeg;base64,/.test(rDiskHit.dataUrl || '') && rDiskHit.width === 480 && rDiskHit.height === 270, 'external allowed disk cache hit: ' + JSON.stringify({ ok: rDiskHit.ok, hit: rDiskHit.cacheHit, w: rDiskHit.width, h: rDiskHit.height, err: rDiskHit.error }));
  check(fake.state.calls.length === callsBeforeDiskHit && c2.getStats().diskHits === 1 && c2.getStats().generated === 0, 'external disk hit does not regenerate: ' + JSON.stringify(c2.getStats()));
});

test('resolver 抛错 / nativeImage 抛错 / 空图 / null 都返回 ok:false，绝不向外抛异常', async () => {
  const throwingResolver = () => { throw new Error('resolver boom'); };
  const fake = createFakeNative();
  const cThrow = newCache('resolver-throw', fake, { resolveOutputTarget: throwingResolver });
  const f = writeProjectFile('render/throwcase.png', uniqueContent(13));
  const r1 = await cThrow.cache.getForOutput(filePayload(f));
  check(r1 && r1.ok === false, 'resolver throw should return fail');

  for (const mode of ['throw', 'null', 'empty']) {
    const nf = createFakeNative({ mode });
    const nc = newCache('native-' + mode, nf);
    const rf = writeProjectFile('render/native_' + mode + '.png', uniqueContent(13));
    const r = await nc.cache.getForOutput(filePayload(rf));
    check(r && r.ok === false && !r.dataUrl, mode + ' should return fail: ' + JSON.stringify(r));
    const st = nc.cache.getStats();
    check(st.failures >= 1 && st.generated === 0, mode + ' stats=' + JSON.stringify(st));
  }
});

test('负缓存仅会话内存：同实例第二次失败不再调 nativeImage；新实例同文件可重试成功', async () => {
  const fake1 = createFakeNative({ mode: 'throw', failureMessage: 'boom' });
  const first = newCache('negative', fake1);
  const f = writeProjectFile('render/negative.png', uniqueContent(16));
  const r1 = await first.cache.getForOutput(filePayload(f));
  check(r1.ok === false, 'r1 fail');
  const r2 = await first.cache.getForOutput(filePayload(f));
  check(r2.ok === false, 'r2 fail');
  check(fake1.state.calls.length === 1, 'native called once in session: ' + fake1.state.calls.length);
  check(first.cache.getStats().negativeHits === 1, 'neg hit=' + first.cache.getStats().negativeHits);
  const filesAfterFail = listOwnJpgs(first.cacheDir);
  check(filesAfterFail.length === 0, 'failure not persisted: ' + filesAfterFail.join(','));
  const fake2 = createFakeNative({ mode: 'ok' });
  const c2 = TC.createThumbnailCache({ nativeImage: fake2.nativeImage, userDataDir: first.userDir, resolveOutputTarget: RESOLVER });
  const r3 = await c2.getForOutput(filePayload(f));
  check(r3.ok === true && r3.cacheHit === false, 'new instance retries: ' + JSON.stringify(r3));
  check(fake2.state.calls.length === 1, 'new native called once');
});

test('损坏的磁盘缓存（带 JPEG 首尾但结构无效）被丢弃并重新生成有效 JPEG', async () => {
  const fake = createFakeNative({ seed: 9 });
  const { cache, cacheDir } = newCache('corrupt-disk', fake);
  const f = writeProjectFile('render/corrupt_target.png', uniqueContent(22));
  const st0 = fs.statSync(f);
  const key = 'v2-480-' + crypto.createHash('sha1').update('v2-480|' + path.resolve(f).toLowerCase() + '|' + st0.size + '|' + st0.mtimeMs).digest('hex');
  fs.mkdirSync(cacheDir, { recursive: true });
  const bad = path.join(cacheDir, key + '.jpg');
  const weakJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('broken-jpeg-body-not-decodable'), Buffer.from([0xff, 0xd9])]);
  fs.writeFileSync(bad, weakJpeg);
  const r = await cache.getForOutput(filePayload(f));
  check(r.ok === true && r.cacheHit === false && r.key === key, 'regenerated: ' + JSON.stringify({ ok: r.ok, hit: r.cacheHit, err: r.error }));
  check(fake.state.calls.length === 1, 'native called once');
  const buf = fs.readFileSync(bad);
  check(buf.length === 64 && buf[0] === 0xff && buf[1] === 0xd8 && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9, 'cache replaced with structurally valid jpeg');
  check(!buf.equals(weakJpeg), 'corrupt bytes not returned as cache hit');
});

test('结构合法但 createFromBuffer 解码失败的缓存被丢弃并重新生成（不当作成功命中）', async () => {
  const goodFake = createFakeNative({ seed: 41 });
  const { cache, cacheDir } = newCache('decode-fail-cache', goodFake, {});
  const f = writeProjectFile('render/decode_fail_target.png', uniqueContent(23));
  const st0 = fs.statSync(f);
  const key = 'v2-480-' + crypto.createHash('sha1').update('v2-480|' + path.resolve(f).toLowerCase() + '|' + st0.size + '|' + st0.mtimeMs).digest('hex');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(path.join(cacheDir, key + '.jpg'), makeJpeg(480, 270, 77));
  // 重新用 decodeFail 的 nativeImage 创建同 userData 缓存实例：磁盘缓存结构合法但解码为空 → 必须删除并重生成
  const userDir = path.dirname(cacheDir);
  const decodeFailFake = createFakeNative({ decodeFail: true });
  const c2 = TC.createThumbnailCache({
    nativeImage: Object.assign({}, decodeFailFake.nativeImage, {
      createFromBuffer: () => ({ isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }) })
    }),
    userDataDir: userDir,
    resolveOutputTarget: RESOLVER
  });
  const r = await c2.getForOutput(filePayload(f));
  check(r.ok === true && r.cacheHit === false && r.key === key, 'regenerated after decode failure: ' + JSON.stringify({ ok: r.ok, hit: r.cacheHit, err: r.error }));
  check(decodeFailFake.state.calls.length === 1, 'native regenerate called once');
  check(c2.getStats().diskHits === 0 && c2.getStats().generated === 1, 'stats=' + JSON.stringify(c2.getStats()));
  const buf = fs.readFileSync(path.join(cacheDir, key + '.jpg'));
  check(buf.equals(makeJpeg(480, 270, 1)), 'corrupt decode cache replaced by regenerated bytes');
});

test('损坏缓存 + 坏源：返回失败并删除坏缓存，不把损坏数据当命中', async () => {
  const fake = createFakeNative({ mode: 'throw', seed: 3 });
  const { cache, cacheDir } = newCache('corrupt-bad-src', fake);
  const f = writeProjectFile('render/corrupt_bad_source.png', uniqueContent(24));
  const st0 = fs.statSync(f);
  const key = 'v2-480-' + crypto.createHash('sha1').update('v2-480|' + path.resolve(f).toLowerCase() + '|' + st0.size + '|' + st0.mtimeMs).digest('hex');
  fs.mkdirSync(cacheDir, { recursive: true });
  const bad = path.join(cacheDir, key + '.jpg');
  fs.writeFileSync(bad, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('corrupt'), Buffer.from([0xff, 0xd9])]));
  const r1 = await cache.getForOutput(filePayload(f));
  check(r1.ok === false && !r1.dataUrl, 'bad cache + bad source must fail: ' + JSON.stringify(r1));
  check(!fs.existsSync(bad), 'corrupt cache file removed');
  check(fake.state.calls.length === 1, 'native attempted once');
  const r2 = await cache.getForOutput(filePayload(f));
  check(r2.ok === false && fake.state.calls.length === 1, 'negative cache prevents retry');
});

test('超时可注入：挂起的 native 到点失败（默认常量 2000ms），不阻塞队列后续任务', async () => {
  check(TC.THUMB_TIMEOUT_MS === 2000, 'default timeout 2000');
  const fake = createFakeNative({ mode: 'hang' });
  const { cache } = newCache('timeout', fake, { timeoutMs: 45 });
  const f = writeProjectFile('render/timeout.png', uniqueContent(17));
  const t0 = Date.now();
  const r1 = await cache.getForOutput(filePayload(f));
  const elapsed = Date.now() - t0;
  check(r1.ok === false, 'timeout should fail');
  check(elapsed >= 30 && elapsed < 1000, 'elapsed=' + elapsed);
  const st = cache.getStats();
  check(st.timeouts === 1 && st.failures === 1, 'stats=' + JSON.stringify(st));
  const r2 = await cache.getForOutput(filePayload(f));
  check(r2.ok === false && fake.state.calls.length === 1, 'negative cache after timeout');
  // 后续正常文件仍能完成（队列未被挂起任务永久占住）
  const fake2 = createFakeNative({ mode: 'ok' });
  const c2 = newCache('timeout-follow', fake2, { timeoutMs: 50 });
  const okF = writeProjectFile('render/timeout_follow.png', uniqueContent(17));
  const r3 = await c2.cache.getForOutput(filePayload(okF));
  check(r3.ok === true, 'follow-up gen works');
});

test('并发队列：默认并发 2；6 个请求同时发起时最大并发 ≤2，全部成功', async () => {
  check(TC.THUMB_CONCURRENCY === 2, 'default concurrency 2');
  const fake = createFakeNative({ delayMs: 30 });
  const { cache } = newCache('concurrency', fake);
  const files = [];
  for (let i = 0; i < 6; i++) files.push(writeProjectFile('render/conc_' + i + '.png', uniqueContent(20 + i)));
  const results = await Promise.all(files.map(f => cache.getForOutput(filePayload(f))));
  check(results.every(r => r && r.ok === true), 'all ok');
  const st = cache.getStats();
  check(st.maxActive === 2, 'maxActive=' + st.maxActive);
  check(fake.state.maxActive === 2, 'fake maxActive=' + fake.state.maxActive);
  check(fake.state.calls.length === 6, 'native calls=' + fake.state.calls.length);
});

test('并发可注入 3：3 个慢请求同时进行（仍不超过 3）', async () => {
  const fake = createFakeNative({ delayMs: 30 });
  const { cache } = newCache('concurrency3', fake, { concurrency: 3 });
  const files = [];
  for (let i = 0; i < 6; i++) files.push(writeProjectFile('render/conc3_' + i + '.jpg', uniqueContent(21 + i)));
  const results = await Promise.all(files.map(f => cache.getForOutput(filePayload(f))));
  check(results.every(r => r && r.ok === true), 'all ok');
  check(fake.state.maxActive <= 3 && fake.state.maxActive >= 2, 'maxActive=' + fake.state.maxActive);
  check(cache.getStats().maxActive <= 3, 'stats maxActive');
});

test('LRU 条目上限（可注入）：访问刷新顺序；第 4 条写入后淘汰最久未访问条目', async () => {
  const fake = createFakeNative({ seed: 100 });
  const { cache, cacheDir } = newCache('lru-entries', fake, { maxEntries: 3, maxBytes: 1024 * 1024 });
  const A = writeProjectFile('render/lru_A.png', uniqueContent(25));
  const B = writeProjectFile('render/lru_B.png', uniqueContent(26));
  const C = writeProjectFile('render/lru_C.png', uniqueContent(27));
  const D = writeProjectFile('render/lru_D.png', uniqueContent(28));
  const rA = await cache.getForOutput(filePayload(A));
  const rB = await cache.getForOutput(filePayload(B));
  const rC = await cache.getForOutput(filePayload(C));
  check(rA.ok && rB.ok && rC.ok, 'A/B/C ok');
  check(listOwnJpgs(cacheDir).length === 3, '3 files after ABC');
  const rA2 = await cache.getForOutput(filePayload(A));
  check(rA2.cacheHit === true, 'A hit to refresh LRU');
  const rD = await cache.getForOutput(filePayload(D));
  check(rD.ok === true, 'D ok');
  const files = listOwnJpgs(cacheDir);
  check(files.length === 3, 'count capped at 3: ' + files.length);
  check(fs.existsSync(path.join(cacheDir, rA.key + '.jpg')), 'A retained after refresh');
  check(!fs.existsSync(path.join(cacheDir, rB.key + '.jpg')), 'B evicted as LRU');
  check(fs.existsSync(path.join(cacheDir, rC.key + '.jpg')), 'C retained');
  check(fs.existsSync(path.join(cacheDir, rD.key + '.jpg')), 'D retained');
  const st = cache.getStats();
  check(st.evictions === 1, 'evictions=' + st.evictions);
});

test('LRU 字节上限（可注入）：64B/张、上限 130B → 3 张后只保留 2 张且总字节 ≤130', async () => {
  const fake = createFakeNative({ seed: 200 });
  const { cache, cacheDir } = newCache('lru-bytes', fake, { maxEntries: 500, maxBytes: 130 });
  const results = [];
  for (let i = 0; i < 3; i++) {
    const f = writeProjectFile('render/lru_bytes_' + i + '.png', uniqueContent(29 + i));
    const r = await cache.getForOutput(filePayload(f));
    check(r.ok === true, 'gen ' + i);
    results.push(r);
  }
  const files = listOwnJpgs(cacheDir);
  const totalBytes = files.reduce((sum, n) => sum + fs.statSync(path.join(cacheDir, n)).size, 0);
  check(files.length === 2, 'files=' + files.length);
  check(totalBytes <= 130, 'bytes=' + totalBytes);
  check(cache.getStats().evictions >= 1, 'evictions=' + cache.getStats().evictions);
  check(fs.existsSync(path.join(cacheDir, results[2].key + '.jpg')), 'newest retained');
  check(!fs.existsSync(path.join(cacheDir, results[0].key + '.jpg')), 'oldest evicted');
});

test('启动清理：按 mtime 清到上限、删除 stale v2 tmp 与旧版 240 缓存；不碰非缓存文件', async () => {
  const fake = createFakeNative();
  const userDir = path.join(RUN_TMP, 'user-startup-clean');
  const cacheDir = path.join(userDir, 'thumbnails');
  fs.mkdirSync(cacheDir, { recursive: true });
  const names = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40), 'd'.repeat(40), 'e'.repeat(40)].map(h => 'v2-480-' + h);
  const base = Date.now() - 100000;
  names.forEach((n, i) => {
    const p = path.join(cacheDir, n + '.jpg');
    fs.writeFileSync(p, makeJpeg(480, 270, i));
    const d = new Date(base + i * 1000);
    fs.utimesSync(p, d, d);
  });
  const staleTmp = path.join(cacheDir, 'v2-480-' + 'f'.repeat(40) + '.jpg.tmp');
  fs.writeFileSync(staleTmp, Buffer.from('stale-tmp'));
  const legacyTmp = path.join(cacheDir, '9'.repeat(40) + '.jpg.tmp');
  fs.writeFileSync(legacyTmp, Buffer.from('legacy-tmp'));
  const legacyCache = path.join(cacheDir, '8'.repeat(40) + '.jpg');
  fs.writeFileSync(legacyCache, makeJpeg(240, 135, 9));
  const foreignTxt = path.join(cacheDir, 'keep.txt');
  const foreignJpg = path.join(cacheDir, 'nothex.jpg');
  const foreignShortJpg = path.join(cacheDir, 'abc.jpg');
  fs.writeFileSync(foreignTxt, 'keep');
  fs.writeFileSync(foreignJpg, 'keep-jpg');
  fs.writeFileSync(foreignShortJpg, 'keep-short');
  const cache = TC.createThumbnailCache({
    nativeImage: fake.nativeImage, userDataDir: userDir, resolveOutputTarget: RESOLVER,
    maxEntries: 2, maxBytes: 1024 * 1024
  });
  await cache.init();
  const left = listOwnJpgs(cacheDir);
  check(left.length === 2, 'left own=' + left.length + ': ' + left.join(','));
  check(left.indexOf('v2-480-' + 'd'.repeat(40) + '.jpg') >= 0 && left.indexOf('v2-480-' + 'e'.repeat(40) + '.jpg') >= 0, 'newest mtime kept: ' + left.join(','));
  check(!fs.existsSync(staleTmp), 'stale v2 tmp removed');
  check(!fs.existsSync(legacyTmp), 'legacy tmp removed');
  check(!fs.existsSync(legacyCache), 'legacy 240 cache removed');
  check(fs.existsSync(foreignTxt) && fs.existsSync(foreignJpg) && fs.existsSync(foreignShortJpg), 'foreign files kept');
  check(cache.getStats().evictions === 3, 'evictions=' + cache.getStats().evictions);
});

test('旧版 240 缓存不会被命中：同名文件已有旧键 <40hex>.jpg 时仍重新生成并写入 v2-480 新键', async () => {
  const fake = createFakeNative({ seed: 33 });
  const { cache, cacheDir } = newCache('legacy-miss', fake);
  const f = writeProjectFile('render/legacy.png', uniqueContent(21));
  const st0 = fs.statSync(f);
  const legacyKey = crypto.createHash('sha1').update(path.resolve(f).toLowerCase() + '|' + st0.size + '|' + st0.mtimeMs).digest('hex');
  fs.mkdirSync(cacheDir, { recursive: true });
  const legacyFile = path.join(cacheDir, legacyKey + '.jpg');
  fs.writeFileSync(legacyFile, makeJpeg(240, 135, 55));
  const r = await cache.getForOutput(filePayload(f));
  check(r.ok === true && r.cacheHit === false, 'legacy cache must not hit: ' + JSON.stringify({ ok: r.ok, hit: r.cacheHit, key: r.key }));
  check(r.key !== legacyKey && /^v2-480-[0-9a-f]{40}$/.test(r.key), 'new versioned key: ' + r.key);
  check(r.width === 480 && r.height === 270, 'new dims: ' + r.width + 'x' + r.height);
  check(fake.state.calls.length === 1 && fake.state.calls[0].size.width === 480, 'native called with 480');
  check(fs.existsSync(path.join(cacheDir, r.key + '.jpg')), 'v2 cache written');
  check(!fs.existsSync(legacyFile), 'legacy 240 cache cleaned on init (getForOutput runs init)');
  check(fs.existsSync(path.join(cacheDir, r.key + '.jpg')), 'current v2 cache retained');
});

(async () => {
  let passed = 0;
  const failures = [];
  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log('PASS  ' + t.name);
    } catch (e) {
      failures.push({ name: t.name, error: e });
      console.log('FAIL  ' + t.name + ' -> ' + (e && e.stack ? e.stack : e));
    }
  }
  try { fs.rmSync(RUN_TMP, { recursive: true, force: true }); } catch (e) {}
  console.log('\nthumbnail-cache unit: ' + passed + '/' + tests.length + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  process.exit(failures.length ? 1 : 0);
})();
