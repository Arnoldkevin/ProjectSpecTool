'use strict';
/* 接口业务处理，与传输方式无关。handle(request) 同步返回响应对象。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ledgerCore = require('../../ledger-core');
const scanCore = require('../scan-core');
const { readJsonSafe, fmtFull, pad2 } = require('../util');
const { fail, has, isObj, zh, fromStore, str, bool, num } = require('./errors');
const ae = require('./ae-rules');
const { createPlans } = require('./plans');
const { createLedgerOps } = require('./ledger-ops');

const PROTOCOL = 1;
// 提升协议版本时保留旧版本，已部署的插件继续可用
const SUPPORTED_PROTOCOLS = [1];
const IDEMPOTENT_MS = 10 * 60 * 1000;
const MAX_SESSIONS = 64;
const NOTE_MAX = 20000;
const STARS = ['', 'main', 'key', 'test'];
const PAGES = ['home', 'all', 'project'];
const { keyOf } = ae;
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();

function createDispatcher(core, opts) {
  const o = opts || {};
  if (!o.token) throw new Error('缺少接口令牌');
  const now = o.now || Date.now;
  const tokenHash = digest(o.token);
  const historySize = o.historySize || 500;
  const statusDir = o.statusDir || (core.env.PST_QUICKNOTE_STATUS_DIR ? path.resolve(core.env.PST_QUICKNOTE_STATUS_DIR) : core.userDataDir);
  const plans = createPlans(core, now);
  const ledger = createLedgerOps(core);
  const sessions = new Map();
  const replies = new Map();

  /* ---------- 变更记录 ---------- */
  // 每次启动换一个起点，桌面端重启前的 rev 会得到 reset
  const revBase = o.revBase != null ? o.revBase : Math.floor(Date.now() / 10);
  const history = [];
  let floor = core.events.getRev();
  const rev = () => revBase + core.events.getRev();
  const configText = () => { try { return fs.readFileSync(core.userConfigPath(), 'utf8'); } catch (e) { return ''; } };
  core.ensureConfigSeeded();
  let seenConfig = configText();
  const unsubscribe = core.events.subscribe((ev) => {
    if (ev.type === 'config') seenConfig = configText();
    history.push(Object.assign({}, ev, { rev: revBase + ev.rev }));
    if (history.length > historySize) floor = history.shift().rev - revBase;
  });
  function checkExternal(s) {
    const t = configText();
    if (t !== seenConfig) core.events.emit('config', '', 'external');
    if (s && s.focus) core.watcher.checkNow(s.focus);
  }

  /* ---------- 路径 ---------- */
  const testAllowed = (p) => !core.isTestMode() || (!!core.testWriteRoot() && core.isInsideOrEqual(core.testWriteRoot(), p));
  function absPath(p, k, required) {
    const v = str(p, k, { required });
    if (!v) return '';
    if (!path.isAbsolute(v) || /[\u0000-\u001f]/.test(v) || /^[\\/]{2}[?.][\\/]/.test(v)) fail('BAD_REQUEST', '路径无效：' + k);
    return path.resolve(v);
  }
  function project(s, p, k, strict) {
    const v = absPath(p, k || 'projectPath', true);
    let chk = core.assertProjectPath(v);
    if (!chk.ok && !strict && s.granted.has(keyOf(v))) chk = core.withGrantedProject(v, () => core.assertProjectPath(v));
    if (chk.ok) return chk.project;
    fail(/项目文件夹不存在/.test(chk.error) ? 'NOT_FOUND' : 'FORBIDDEN_PATH', zh(chk.error, '项目路径无效'));
  }
  function relIn(proj, rel) {
    if (typeof rel !== 'string' || !rel) fail('BAD_REQUEST', '缺少参数：relPath');
    const r = rel.replace(/\//g, '\\');
    const full = /^\\|:/.test(r) || /[\u0000-\u001f]/.test(r) ? null : core.resolveFileInProject(proj, r);
    if (!full) fail('FORBIDDEN_PATH', '拒绝越界操作：文件不在项目目录内');
    return path.relative(proj, full);
  }
  const relOf = (proj, full) => (full && core.isInsideOrEqual(proj, full) && keyOf(proj) !== keyOf(full) ? path.relative(proj, full) : '');
  const draftName = () => core.loadRules().draftFolderName;

  /* ---------- 会话与根目录切换 ---------- */
  function session(client) {
    const k = client.host + ':' + client.instanceId;
    let s = sessions.get(k);
    if (s) sessions.delete(k);
    else s = { key: k, host: client.host, instanceId: client.instanceId, origin: 'plugin:' + client.host, granted: new Set(), root: null, prevRoot: '', focus: '', mirror: '' };
    sessions.set(k, s);
    if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    return s;
  }
  function observeRoot(s, cfg) {
    if (core.getConfigProblem()) return;
    const root = cfg.projectsRoot ? path.resolve(cfg.projectsRoot) : '';
    if (s.root !== null && keyOf(s.root) !== keyOf(root)) s.prevRoot = s.root;
    s.root = root;
  }
  const inPrevRoot = (s, p) => !!s.prevRoot && !!p && core.isInsideOrEqual(s.prevRoot, p) && keyOf(s.prevRoot) !== keyOf(p);

  /* ---------- 项目 ---------- */
  function summary(cfg) {
    const c = cfg || core.loadConfig();
    const out = {
      projectsRoot: String(c.projectsRoot || ''), defaultAuthor: String(c.defaultAuthor || ''), lastProjectPath: String(c.lastProjectPath || ''),
      defaultResolution: String(c.defaultResolution || '1080p'), namingModeEngineering: c.namingModeEngineering, namingModeOutput: c.namingModeOutput
    };
    const prob = core.configErrorInfo();
    if (prob) out.problem = prob.message;
    return out;
  }
  const pub = (i) => ({ name: i.name, path: i.path, prefix: i.prefix });
  const rootProjects = () => core.store.projectList().map((p) => projectInfoCached(p));
  function projectInfoCached(p) { return ae.projectInfo(p.path, p.meta || null); }

  function resolve(s, file, cfg, claimedPrev) {
    const res = { projectPath: '', physicalPath: '', relPath: '', remapped: false, outside: false, ambiguous: false, module: '', versionLabel: '未保存' };
    if (!file) return res;
    const name = path.basename(file);
    res.module = ae.moduleOf(name);
    res.versionLabel = ae.versionOf(name, '', draftName());
    if (!testAllowed(file)) return res;
    const owner = ae.findOwner(file);
    if (!owner || !testAllowed(owner)) return res;
    res.physicalPath = res.projectPath = owner;
    res.relPath = path.relative(owner, file);
    res.versionLabel = ae.versionOf(name, res.relPath, draftName());
    const root = cfg.projectsRoot;
    if (root && !core.isInsideOrEqual(root, owner) && inPrevRoot(s, owner) && (!claimedPrev || keyOf(claimedPrev) === keyOf(s.prevRoot))) {
      const m = ae.matchProject(owner, rootProjects());
      res.ambiguous = m.ambiguous;
      if (m.path) { res.projectPath = m.path; res.remapped = true; }
    }
    if (!core.assertProjectPath(res.projectPath).ok) {
      res.outside = true;
      s.granted.add(keyOf(owner));
    }
    res.project = pub(ae.projectInfo(res.projectPath));
    s.focus = res.projectPath;
    core.watcher.prime([s.focus]);
    return res;
  }

  /* ---------- 备注 ---------- */
  function starParam(p, k) {
    const v = str(p, k, { max: 20 });
    if (v !== undefined && !STARS.includes(v)) fail('BAD_REQUEST', '未知的标记：' + v);
    return v;
  }
  function notesFailed(r) {
    if (r.code === 'DATA_CORRUPT') fail('DATA_CORRUPT', '备注文件已损坏，为避免丢数据已停止写入');
    fromStore(r);
  }
  function readNotes(proj) {
    const r = core.readNotesForWrite(proj);
    if (!r.ok) notesFailed(r);
    return r.obj.items;
  }
  function noteOf(proj, rel) {
    const it = readNotes(proj).find((x) => x && core.sameRelPath(x.relPath, rel));
    return { star: it ? ae.cleanStar(it.star) : '', note: it ? String(it.note || '').trim() : '', updatedAt: it ? String(it.updatedAt || '') : '' };
  }

  /* ---------- 计划 ---------- */
  function makePlan(s, p, kind) {
    const proj = project(s, p);
    const input = { host: s.host, projectPath: proj };
    for (const k of ['mode', 'action', 'content', 'prefix', 'author', 'ext', 'fallback', 'reviewVersion', 'resTag']) {
      const v = str(p, k, { max: 500 });
      if (v !== undefined) input[k] = v;
    }
    if (p.reserved != null && !Array.isArray(p.reserved)) fail('BAD_REQUEST', '参数类型错误：reserved');
    const preview = bool(p, 'preview');
    const replace = str(p, 'replacePlanId', { max: 16000 });
    const old = replace ? plans.ownedNonce(replace, s.key) : '';
    input.reserved = (p.reserved || []).slice(0, 2000).concat(plans.reserved(old));
    const r = core.withGrantedProject(proj, () => (kind === 'save' ? core.planSave(input) : core.planOutput(input)));
    if (!r.ok) fail(/越界/.test(r.error) ? 'FORBIDDEN_PATH' : 'BAD_REQUEST', zh(r.error, '无法生成文件名'));
    const cfg = core.loadConfig();
    const out = Object.assign({}, r, { namingMode: kind === 'save' ? cfg.namingModeEngineering : cfg.namingModeOutput });
    delete out.ok;
    if (kind === 'save') {
      out.backupDir = path.join(proj, String(core.loadRules().scanRoots.AE.dir).replace(/^[\\/]+|[\\/]+$/g, ''), '05_工程备份');
      if (!core.isInsideOrEqual(proj, out.backupDir)) fail('FORBIDDEN_PATH', '拒绝越界操作：备份目录不在项目目录内');
    }
    if (!preview) {
      if (old) plans.release(old);
      out.planId = plans.create(s.key, { k: kind, h: s.host, p: proj, r: r.relPath, m: kind === 'save' ? input.mode : input.action, nm: out.namingMode });
    }
    return out;
  }
  function takePlan(s, p, kind, field) {
    const plan = plans.decode(str(p, 'planId', { required: true, max: 16000 }));
    if (plan.k !== kind || plan.h !== s.host) fail('BAD_REQUEST', '命名计划类型不符');
    const full = absPath(p, field, true);
    const target = path.join(plan.p, plan.r);
    if (keyOf(full) !== keyOf(target)) fail('BAD_REQUEST', '实际路径与命名计划不一致');
    // 计划由本机核心签发；签发后切根或重启，补发的提交仍可落到原项目
    let chk = core.assertProjectPath(plan.p);
    if (!chk.ok && scanCore.identifyProject(plan.p)) chk = core.withGrantedProject(plan.p, () => core.assertProjectPath(plan.p));
    if (!chk.ok) fail(/项目文件夹不存在/.test(chk.error) ? 'NOT_FOUND' : 'FORBIDDEN_PATH', zh(chk.error, '项目路径无效'));
    return { plan, proj: chk.project, target, id: plan.t + '-' + s.host + '-' + plan.n.slice(0, 8) };
  }
  function recordLedger(proj, id, build, out) {
    out.recorded = false;
    if (!core.isStandardProjectDir(proj)) return;
    try {
      if (!ledger.hasId(proj, id)) {
        const ev = build();
        if (!ev) throw new Error('台账事件格式无效');
        ledger.write(proj, [ev]);
      }
      out.recorded = true;
    } catch (e) {
      core.logger.warn('bridge', '记录台账失败', e);
      out.ledgerError = zh(e.message, '记录台账失败');
    }
  }

  function writeConfig(fn) {
    try { return core.updateConfig(fn); } catch (e) { return fromStore(e); }
  }

  /* ---------- 状态文件 ---------- */
  function writeStatus(file, text) {
    const tmp = path.join(path.dirname(file), '.' + path.basename(file) + '.tmp');
    try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
    catch (e) {
      try { fs.unlinkSync(tmp); } catch (_) { /* 未生成 */ }
      fs.writeFileSync(file, text);
    }
  }
  function reportStatus(s, p) {
    const mirror = path.join(statusDir, `current_engineering_${s.host}.json`);
    const inst = path.join(statusDir, `current_engineering_${s.host}.${s.instanceId}.json`);
    if (bool(p, 'clear')) {
      fs.rmSync(inst, { force: true });
      const m = readJsonSafe(mirror);
      if (m && m.instanceId === s.instanceId) fs.rmSync(mirror, { force: true });
      s.mirror = '';
      return {};
    }
    const unsaved = bool(p, 'unsaved');
    const filePath = unsaved ? '' : str(p, 'filePath', { required: true });
    if (filePath) absPath(p, 'filePath', true);
    const docId = str(p, 'docId', { max: 200 }) || '';
    const title = unsaved ? (str(p, 'title', { max: 500 }) || '无标题项目') : path.win32.basename(filePath);
    const projectPath = str(p, 'projectPath') || '';
    const projectName = str(p, 'projectName', { max: 500 }) || '';
    const updatedAtMs = num(p, 'updatedAtMs') || now();
    const activeAtMs = num(p, 'activeAtMs') || updatedAtMs;
    const head = unsaved ? { host: s.host, filePath: '', unsaved: true, title } : { host: s.host, filePath, unsaved: false };
    const body = Object.assign(head, {
      projectPath, projectName, docId, instanceId: s.instanceId, activeDocId: docId, activeAtMs,
      docs: [{ docId, filePath, unsaved, title, projectPath, projectName, active: true, updatedAtMs, activeAtMs }],
      updatedAt: fmtFull(updatedAtMs) + ':' + pad2(new Date(updatedAtMs).getSeconds()), updatedAtMs
    });
    const text = JSON.stringify(body) + '\n';
    fs.mkdirSync(statusDir, { recursive: true });
    writeStatus(inst, text);
    const sig = JSON.stringify([unsaved, keyOf(filePath), docId, unsaved ? title : '', keyOf(projectPath), projectName, activeAtMs]);
    if (s.mirror !== sig) { writeStatus(mirror, text); s.mirror = sig; }
    if (o.onStatus) o.onStatus(body);
    return {};
  }

  /* ---------- 方法表 ---------- */
  const methods = {
    'hello': () => ({ protocol: PROTOCOL, protocols: SUPPORTED_PROTOCOLS, appVersion: core.APP_VERSION, methods: Object.keys(methods) }),

    'state.get': (s, p) => {
      const file = absPath(p, 'filePath');
      str(p, 'docId', { max: 200 });
      const prevSel = absPath(p, 'previousProject');
      const claimed = absPath(p, 'previousRoot');
      checkExternal(s);
      const cfg = core.loadConfig();
      observeRoot(s, cfg);
      const root = cfg.projectsRoot;
      const under = rootProjects();
      const list = [];
      const last = cfg.lastProjectPath;
      if (root && last && core.isInsideOrEqual(root, last) && keyOf(root) !== keyOf(last) && isDir(last)) {
        list.push(under.find((x) => keyOf(x.path) === keyOf(last)) || ae.projectInfo(path.resolve(last)));
      }
      for (const x of under) if (!list.length || keyOf(x.path) !== keyOf(list[0].path)) list.push(x);
      const canMap = (x) => !!root && inPrevRoot(s, x) && !core.isInsideOrEqual(root, x) && testAllowed(x);
      return {
        config: summary(cfg),
        projects: list.map(pub),
        current: resolve(s, file, cfg, claimed),
        mappedLastProject: canMap(last) ? ae.matchProject(last, under).path : '',
        carriedProject: canMap(prevSel) ? ae.matchProject(prevSel, under).path : '',
        rev: rev()
      };
    },

    'changes.since': (s, p) => {
      const since = num(p, 'rev');
      if (since === undefined) fail('BAD_REQUEST', '缺少参数：rev');
      checkExternal(s);
      observeRoot(s, core.loadConfig());
      const r = since - revBase;
      if (r < floor || r > core.events.getRev()) return { reset: true, changes: [], rev: rev() };
      return { reset: false, changes: history.filter((e) => e.rev > since), rev: rev() };
    },

    'project.resolve': (s, p) => {
      const file = absPath(p, 'filePath', true);
      const claimed = absPath(p, 'previousRoot');
      const cfg = core.loadConfig();
      observeRoot(s, cfg);
      return resolve(s, file, cfg, claimed);
    },

    'project.activate': (s, p) => {
      core.loadConfig();
      if (core.getConfigProblem()) writeConfig(() => {});
      const proj = project(s, p, 'projectPath', true);
      writeConfig((c) => { c.lastProjectPath = proj; c.noActiveProject = false; });
      core.events.emit('active', proj, s.origin);
      return { projectPath: proj, config: summary() };
    },

    'config.patch': (s, p) => {
      const keys = Object.keys(p);
      if (!keys.length || keys.some((k) => k !== 'defaultAuthor')) fail('BAD_REQUEST', '只允许修改默认署名');
      const author = str(p, 'defaultAuthor', { max: 200 });
      if (author === undefined) fail('BAD_REQUEST', '缺少参数：defaultAuthor');
      writeConfig((c) => { c.defaultAuthor = author.trim(); });
      return { config: summary() };
    },

    'files.list': (s, p) => {
      if (p.kind !== 'AE') fail('BAD_REQUEST', '暂只支持 AE 工程列表');
      const proj = project(s, p);
      s.focus = proj;
      core.watcher.prime([proj]);
      const r = core.readNotesForWrite(proj);
      const out = { files: ae.listAeFiles(proj, core.loadRules(), r.ok ? r.obj.items : []) };
      if (!r.ok) out.notesProblem = r.code === 'DATA_CORRUPT' ? 'corrupt' : 'unreadable';
      return out;
    },

    'notes.get': (s, p) => {
      const proj = project(s, p);
      return noteOf(proj, relIn(proj, p.relPath));
    },

    'notes.set': (s, p) => {
      const proj = project(s, p);
      const rel = relIn(proj, p.relPath);
      const patch = {
        star: starParam(p, 'star'), note: str(p, 'note', { max: NOTE_MAX }),
        baseStar: str(p, 'baseStar', { max: 20 }), baseNote: str(p, 'baseNote', { max: NOTE_MAX }), force: bool(p, 'force')
      };
      const r = core.mutateNotesEx(proj, rel, 'AE', patch, { dropEmpty: true, conflictCheck: true });
      if (r.conflict) fail('CONFLICT', r.error, r.data);
      if (!r.ok) notesFailed(r);
      core.syncProjectMemo(proj);
      return r.value;
    },

    'save.plan': (s, p) => makePlan(s, p, 'save'),
    'output.plan': (s, p) => makePlan(s, p, 'output'),
    'plan.cancel': (s, p) => {
      if (!plans.releaseOwned(str(p, 'planId', { required: true, max: 16000 }), s.key)) fail('NOT_FOUND', '命名计划不存在或已过期');
      return { released: true };
    },

    'save.commit': (s, p) => {
      const { plan, proj, target, id } = takePlan(s, p, 'save', 'savedPath');
      const source = absPath(p, 'sourcePath');
      let docId = str(p, 'docId', { max: 200 }) || '';
      const star = starParam(p, 'star') || '';
      const note = (str(p, 'note', { max: NOTE_MAX }) || '').trim();
      const cfg = core.loadConfig();
      observeRoot(s, cfg);
      const done = plans.committed(plan.n);
      if (done) return { recorded: !!done.recorded, duplicate: true, current: resolve(s, target, cfg) };
      let st = null;
      try { st = fs.statSync(target); } catch (e) { st = null; }
      if (!st || !st.isFile()) fail('NOT_FOUND', '保存后未找到目标文件');
      const out = { duplicate: false };
      const srcRel = relOf(proj, source);
      recordLedger(proj, id, () => ledgerCore.buildSaveEvent({
        id, at: now(), host: s.host, saveMode: plan.m, namingMode: plan.nm,
        source: srcRel ? ae.sourceOf(srcRel, draftName()) : null,
        produced: ledgerCore.buildProducedFile(plan.r, { size: st.size, mtimeMs: st.mtimeMs })
      }), out);
      if (star || note) {
        // 切根重映射后，旧文件按它在原项目内的相对路径处理
        let oldRel = srcRel;
        if (!oldRel && source && inPrevRoot(s, source)) { const owner = ae.findOwner(source); if (owner) oldRel = relOf(owner, source); }
        const r = core.mutateNotesEx(proj, plan.r, 'AE', { star, note }, { dropEmpty: true, clearStarOf: star ? oldRel : '', uniqueMain: true });
        if (r.ok) core.syncProjectMemo(proj);
        else out.noteError = r.code === 'DATA_CORRUPT' ? '备注文件已损坏，为避免丢数据已停止写入' : zh(r.error, '备注写入失败');
      }
      if (o.onSaved) {
        try { docId = o.onSaved({ instanceId: s.instanceId, docId, filePath: target, sourcePath: source || '', plannedAt: plan.t }) || docId; }
        catch (e) { core.logger.warn('bridge', '关联暂存备注失败', e); }
      }
      if (docId) {
        const m = core.migratePendingNotesForSavedStatus({ host: s.host, docId, filePath: target, unsaved: false });
        if (m && m.migrated) out.migrated = true;
        else if (m && m.error && !out.noteError) out.noteError = zh(m.error, '暂存备注迁移失败');
      }
      plans.release(plan.n);
      plans.markCommitted(plan.n, { recorded: out.recorded });
      if (core.assertProjectPath(proj).ok) {
        try { core.store.onLocalFilesChange(proj); } catch (e) { core.logger.warn('bridge', '保存后刷新失败', e); }
      }
      core.events.emit('files', proj, s.origin);
      out.current = resolve(s, target, cfg);
      return out;
    },

    'output.commit': (s, p) => {
      const { plan, proj, id } = takePlan(s, p, 'output', 'finalPath');
      const srcRel = relOf(proj, absPath(p, 'sourcePath'));
      const done = plans.committed(plan.n);
      if (done) return { recorded: !!done.recorded, duplicate: true };
      const out = { recorded: false, duplicate: false };
      const source = srcRel ? ae.sourceOf(srcRel, draftName()) : null;
      if (source) {
        recordLedger(proj, id, () => ledgerCore.buildOutputEvent({
          id, at: now(), host: s.host, action: plan.m, state: 'pending', namingMode: plan.nm, source,
          produced: ledgerCore.buildProducedFile(plan.r), linkedBy: 'auto'
        }), out);
      }
      plans.release(plan.n);
      plans.markCommitted(plan.n, { recorded: out.recorded });
      return out;
    },

    'ledger.append': (s, p) => ledger.append(project(s, p), s.host, p.events, draftName(), core.loadConfig().namingModeOutput),
    'status.report': reportStatus,

    'app.open': (s, p) => {
      let page = str(p, 'page', { max: 20 }) || '';
      if (page && !PAGES.includes(page)) fail('BAD_REQUEST', '未知的页面：' + page);
      const projectPath = p.projectPath ? project(s, p, 'projectPath', true) : '';
      if (!page && projectPath) page = 'project';
      if (page === 'project' && !projectPath) fail('BAD_REQUEST', '缺少参数：projectPath');
      if (!o.openApp || o.openApp({ page, projectPath }) === false) fail('INTERNAL', '无法打开主窗口');
      return {};
    }
  };
  const WRITES = new Set(['project.activate', 'config.patch', 'notes.set', 'save.plan', 'output.plan', 'save.commit', 'output.commit', 'plan.cancel', 'ledger.append', 'status.report', 'app.open']);

  const error = (id, code, message, data) => {
    const r = { v: PROTOCOL, id: id == null ? '' : id, ok: false, code, message };
    if (data !== undefined) r.data = data;
    return r;
  };

  function handle(req) {
    const id = isObj(req) && typeof req.id === 'string' ? req.id.slice(0, 200) : '';
    try {
      if (!isObj(req)) fail('BAD_REQUEST', '请求格式无效');
      if (typeof req.token !== 'string' || !crypto.timingSafeEqual(digest(req.token), tokenHash)) fail('UNAUTHORIZED', '接口令牌无效，请重新连接');
      if (!SUPPORTED_PROTOCOLS.includes(req.v)) fail('UNSUPPORTED_VERSION', '插件与桌面端版本不兼容，请升级项目规范助手', { protocol: PROTOCOL });
      if (!id || req.id.length > 200) fail('BAD_REQUEST', '请求编号无效');
      const c = req.client;
      if (!isObj(c) || c.host !== 'ae' || typeof c.instanceId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(c.instanceId)) fail('BAD_REQUEST', '客户端信息无效');
      if (typeof req.method !== 'string' || !has(methods, req.method)) fail('BAD_REQUEST', '不支持的操作：' + String(req.method).slice(0, 60));
      const params = req.params == null ? {} : req.params;
      if (!isObj(params)) fail('BAD_REQUEST', '参数格式无效');
      const s = session(c);
      const write = WRITES.has(req.method);
      if (write) {
        const t = now();
        for (const [k, v] of replies) { if (t - v.at < IDEMPOTENT_MS && replies.size < 5000) break; replies.delete(k); }
        const hit = replies.get(id);
        if (hit) {
          if (hit.method !== req.method) fail('BAD_REQUEST', '请求编号已被其他操作使用');
          return hit.res;
        }
      }
      const result = core.withOrigin(s.origin, () => methods[req.method](s, params));
      const res = { v: req.v, id, ok: true, rev: rev(), result };
      if (write) replies.set(id, { at: now(), method: req.method, res });
      return res;
    } catch (e) {
      if (e && e.bridge) return error(id, e.code, e.message, e.data);
      if (e && typeof e.code === 'string' && /^E[A-Z]+$/.test(e.code)) {
        core.logger.error('bridge', '接口读写失败：' + req.method, e);
        return error(id, 'IO_ERROR', '读写文件失败：' + e.code);
      }
      core.logger.error('bridge', '接口内部错误：' + (req && req.method), e);
      return error(id, 'INTERNAL', '项目规范助手内部出错，请查看日志');
    }
  }

  return { handle, error, close: unsubscribe };
}

module.exports = { createDispatcher, PROTOCOL, SUPPORTED_PROTOCOLS };
