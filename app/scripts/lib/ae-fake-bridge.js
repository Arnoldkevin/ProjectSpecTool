'use strict';
/* 纯内存的假接口服务，只实现插件用到的行为。与真实核心的一致性由 run-ae-bridge-unit.js 的契约用例保证。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { makeSocketClass } = require('./ae-bridge-host');

const AE_DIR = '03_AE合成工程\\01_主工程文件';
const OUT_DIR = '03_AE合成工程\\06_AE渲染输出\\01_测试小样';
const key = (p) => path.resolve(p).toLowerCase();
const inside = (root, p) => key(p).startsWith(key(root) + '\\');
class E { constructor(code, message, data) { Object.assign(this, { code, message, data }); } }
const fail = (c, m, d) => { throw new E(c, m, d); };

function createFakeBridge(o) {
  const dir = path.join(o.userDataDir, 'bridge');
  fs.mkdirSync(dir, { recursive: true });
  const cfg = Object.assign({ defaultResolution: '1080p', namingModeEngineering: 'simple', namingModeOutput: 'simple' }, o.config);
  const files = new Set((o.files || []).map((f) => path.resolve(f)));
  const notes = new Map(), plans = new Map(), done = new Set(), replies = new Map(), ledger = [], changes = [], status = new Map();
  let rev = 1000, floor = 1000, token = '', n = 0;
  const host = { calls: [], opened: [], up: false, intercept: null, port: 41000, ledger, status, cfg, files };
  const emit = (type, projectPath) => changes.push({ rev: ++rev, type, projectPath: projectPath || '', origin: 'plugin:ae' });
  const d = new Date();
  const mmdd = String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const info = (p) => ({ name: path.basename(p), path: p, prefix: o.projects[p] });
  const proj = (p) => { const hit = Object.keys(o.projects).find((x) => typeof p === 'string' && key(x) === key(p)); if (!hit) fail('FORBIDDEN_PATH', '拒绝越界操作'); return hit; };
  const rel = (r) => { if (!r || /^[\\/]|:|\.\./.test(r)) fail('FORBIDDEN_PATH', '拒绝越界操作'); return r.replace(/\//g, '\\'); };
  const nk = (p, r) => key(p) + '|' + r.toLowerCase();
  const note = (p, r) => notes.get(nk(p, r)) || { star: '', note: '', updatedAt: '' };
  const putNote = (p, r, star, text) => {
    const v = { star, note: text, updatedAt: '2026-12-31 10:00' };
    if (!star && !text) notes.delete(nk(p, r)); else notes.set(nk(p, r), v);
    emit('notes', p);
    return v;
  };
  host.setNote = (p, r, star, text) => putNote(p, r, star, text);
  host.setConfig = (patch) => { Object.assign(cfg, patch); emit('config'); };
  const resolve = (f) => {
    const r = { projectPath: '', physicalPath: '', relPath: '', remapped: false, outside: false, ambiguous: false, module: '', versionLabel: '未保存' };
    if (!f) return r;
    const m = /^(.+)_\d{4}(?:_\d+)?\.aep$/.exec(path.basename(f));
    r.module = m ? m[1] : path.basename(f, '.aep'); r.versionLabel = m ? '简洁' : '已保存';
    const p = Object.keys(o.projects).find((x) => inside(x, f));
    if (p) Object.assign(r, { projectPath: p, physicalPath: p, relPath: path.relative(p, f), project: info(p) });
    return r;
  };
  const plan = (kind, a) => {
    const p = proj(a.projectPath);
    if (a.replacePlanId) plans.delete(a.replacePlanId);
    const taken = new Set([...files, ...[...plans.values()].map((x) => x.full), ...(a.reserved || [])].map(key));
    const sub = kind === 'save' ? path.join(p, AE_DIR) : path.join(p, OUT_DIR);
    const ext = kind === 'save' ? '.aep' : (a.ext || '.mp4');
    const content = a.content || a.fallback || '主合成';
    let i = 1, name;
    do { name = content + '_' + mmdd + (i > 1 ? '_' + i : '') + ext; i++; } while (taken.has(key(path.join(sub, name))));
    const full = path.join(sub, name);
    const r = { fileName: name, dir: sub, fullPath: full, relPath: path.relative(p, full), exists: false, content, warnings: [], namingMode: 'simple' };
    if (kind === 'save') r.backupDir = path.join(p, '03_AE合成工程', '05_工程备份');
    if (!a.preview) { r.planId = 'plan' + (++n); plans.set(r.planId, { kind, p, full }); host.all[r.planId] = plans.get(r.planId); }
    return r;
  };
  host.all = {};
  const take = (kind, id, full) => { const x = host.all[id]; if (!x || x.kind !== kind || key(x.full) !== key(full)) fail('BAD_REQUEST', '命名计划无效'); plans.delete(id); return x; };
  const M = {
    'hello': () => ({ protocol: 1, protocols: [1], appVersion: 'fake', methods: Object.keys(M) }),
    'state.get': (a) => ({ config: Object.assign({}, cfg), projects: Object.keys(o.projects).map(info), current: resolve(a.filePath), mappedLastProject: '', carriedProject: '', rev }),
    'changes.since': (a) => (a.rev < floor || a.rev > rev ? { reset: true, changes: [], rev } : { reset: false, changes: changes.filter((c) => c.rev > a.rev), rev }),
    'project.resolve': (a) => resolve(a.filePath),
    'project.activate': (a) => { cfg.lastProjectPath = proj(a.projectPath); emit('active', cfg.lastProjectPath); return { projectPath: cfg.lastProjectPath, config: Object.assign({}, cfg) }; },
    'config.patch': (a) => { if (Object.keys(a).join() !== 'defaultAuthor') fail('BAD_REQUEST', '只允许修改默认署名'); cfg.defaultAuthor = a.defaultAuthor.trim(); emit('config'); return { config: Object.assign({}, cfg) }; },
    'files.list': (a) => {
      const p = proj(a.projectPath);
      return { files: [...files].filter((f) => inside(p, f) && f.endsWith('.aep')).map((f) => { const r = path.relative(p, f), v = note(p, r); return { relPath: r, fsName: f, fileName: path.basename(f), star: v.star, note: v.note, isDraft: false, rank: 2, mtime: 1, mtimeShort: '', mtimeFull: '' }; }) };
    },
    'notes.get': (a) => note(proj(a.projectPath), rel(a.relPath)),
    'notes.set': (a) => {
      const p = proj(a.projectPath), r = rel(a.relPath), cur = note(p, r);
      const fields = [];
      if (!a.force) {
        if (a.star !== undefined && a.baseStar !== undefined && a.baseStar !== cur.star && a.star !== cur.star) fields.push('star');
        if (a.note !== undefined && a.baseNote !== undefined && a.baseNote !== cur.note && a.note !== cur.note) fields.push('note');
      }
      if (fields.length) fail('CONFLICT', '备注已在别处修改', Object.assign({ fields }, cur));
      return putNote(p, r, a.star !== undefined ? a.star : cur.star, a.note !== undefined ? a.note : cur.note);
    },
    'save.plan': (a) => plan('save', a),
    'output.plan': (a) => plan('output', a),
    'plan.cancel': (a) => { if (!plans.delete(a.planId)) fail('NOT_FOUND', '命名计划不存在或已过期'); return { released: true }; },
    'save.commit': (a) => {
      const x = take('save', a.planId, a.savedPath);
      if (done.has(a.planId)) return { recorded: true, duplicate: true, current: resolve(x.full) };
      done.add(a.planId); files.add(x.full); ledger.push({ type: 'save' });
      if (a.star || a.note) putNote(x.p, path.relative(x.p, x.full), a.star || '', a.note || '');
      return { recorded: true, duplicate: false, current: resolve(x.full) };
    },
    'output.commit': (a) => {
      take('output', a.planId, a.finalPath);
      if (done.has(a.planId)) return { recorded: true, duplicate: true };
      done.add(a.planId); if (a.sourcePath) ledger.push({ type: 'output' });
      return { recorded: !!a.sourcePath, duplicate: false };
    },
    'ledger.append': (a) => { proj(a.projectPath); let c = 0; for (const e of a.events) if (!ledger.some((l) => l.id === e.id)) { ledger.push({ type: 'output', id: e.id }); c++; } return { appended: c, skipped: a.events.length - c }; },
    'status.report': (a, c) => { if (a.clear) status.delete(c.instanceId); else status.set(c.instanceId, a); return {}; },
    'app.open': (a) => { host.opened.push(a); return {}; }
  };
  const err = (id, code, message, data) => Object.assign({ v: 1, id, ok: false, code, message }, data ? { data } : {});
  function handle(q) {
    if (q.token !== token) return err(q.id, 'UNAUTHORIZED', '接口令牌无效');
    if (q.v !== 1) return err(q.id, 'UNSUPPORTED_VERSION', '版本不兼容', { protocol: 1 });
    if (!M[q.method]) return err(q.id, 'BAD_REQUEST', '不支持的操作');
    if (replies.has(q.id)) return replies.get(q.id);
    try {
      const result = M[q.method](q.params || {}, q.client);
      const res = { v: 1, id: q.id, ok: true, rev, result: JSON.parse(JSON.stringify(result)) };
      replies.set(q.id, res);
      return res;
    } catch (e) { if (e instanceof E) return err(q.id, e.code, e.message, e.data); throw e; }
  }
  host.start = () => {
    token = crypto.randomBytes(32).toString('hex'); rev = floor = rev + 100000; replies.clear(); plans.clear(); host.port++;
    fs.writeFileSync(path.join(dir, 'endpoint.json'), JSON.stringify({ protocol: 1, pid: process.pid, port: host.port, token, appVersion: 'fake', startedAt: Date.now(), heartbeatAt: Date.now(), heartbeatMs: 1e12 }));
    host.up = true;
  };
  host.stop = (crash) => { host.up = false; if (!crash) fs.rmSync(path.join(dir, 'endpoint.json'), { force: true }); };
  host.installLauncher = () => fs.writeFileSync(path.join(dir, 'launch.lnk'), 'lnk');
  host.methods = () => host.calls.map((c) => c.method);
  host.callsOf = (m) => host.calls.filter((c) => c.method === m);
  host.Socket = makeSocketClass((port, req) => {
    const rec = { id: req.id, method: req.method, params: req.params, client: req.client };
    host.calls.push(rec);
    rec.res = (host.intercept && host.intercept(req, handle)) || handle(req);
    return rec.res;
  }, (port) => { host.connects = (host.connects || 0) + 1; return host.up && port === host.port; });
  if (o.autostart !== false) host.start();
  return host;
}

module.exports = { createFakeBridge };
