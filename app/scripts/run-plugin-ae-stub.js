#!/usr/bin/env node
/*
 * Stub/fake-host regression tests for the AE save-loop fixes.
 *
 * No real After Effects host is started. A small fake ExtendScript / ScriptUI /
 * File / Folder environment runs ae/项目规范助手.jsx inside Node's vm module.
 * All temp files live under PST_PLUGIN_TEST_TMP (or the OS temp dir), never in
 * the repo or the real user config.
 *
 * Run: node app/scripts/run-plugin-ae-stub.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createHost } = require('./lib/ae-bridge-host');
const HOSTS = [];

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const RULES_SRC = path.join(REPO_ROOT, 'rules.json');
const AE_JSX = path.join(REPO_ROOT, 'ae', '项目规范助手.jsx');
const BASE_TMP = process.env.PST_PLUGIN_TEST_TMP || require('os').tmpdir();
fs.mkdirSync(BASE_TMP, { recursive: true });
const RUN_TMP = fs.mkdtempSync(path.join(BASE_TMP, 'pst-plugin-ae-'));

const RealDate = Date;

function pad2(n) { return (n < 10 ? '0' : '') + n; }
function dateStr(d) {
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
}
const TODAY = dateStr(new RealDate());
const RESULTS = [];

function check(cond, msg) {
    if (!cond) throw new Error(msg || 'assertion failed');
}

function rmrf(p) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {}
}

// ============================================================================
// Fake ExtendScript File / Folder (backed by real fs, paths kept Windows-style)
// ============================================================================
let ACTIVE_CTX = null;
function getCtx() { return ACTIVE_CTX; }

function toSlash(p) { return String(p || '').replace(/\\/g, '/'); }
function resolveNative(p) { return path.resolve(toSlash(p)); }
function winPath(abs) { return abs.replace(/\//g, '\\'); }

class FakeFile {
    constructor(p) {
        this._p = resolveNative(p);
        this.encoding = 'UTF-8';
        this._open = false;
        this._mode = '';
    }
    get fsName() { return winPath(this._p); }
    get name() { return path.basename(this._p); }
    get parent() { return new FakeFolder(path.dirname(this._p)); }
    get exists() {
        try { return fs.statSync(this._p).isFile(); } catch (e) { return false; }
    }
    get modified() {
        const ctx = getCtx();
        if (ctx) ctx.fileStatCalls = (ctx.fileStatCalls || 0) + 1;
        try { return new RealDate(fs.statSync(this._p).mtimeMs); } catch (e) { return null; }
    }
    get length() {
        const ctx = getCtx();
        if (ctx) ctx.fileStatCalls = (ctx.fileStatCalls || 0) + 1;
        try { return fs.statSync(this._p).size; } catch (e) { return 0; }
    }
    open(mode) {
        this._mode = String(mode || 'r');
        const ctxOpen = getCtx();
        if (ctxOpen && ctxOpen.failStatusWrites && this._mode.indexOf('w') !== -1 &&
            this._p.toLowerCase().indexOf('current_engineering_ae') !== -1) {
            ctxOpen.failedStatusWrites = (ctxOpen.failedStatusWrites || 0) + 1;
            return false;
        }
        try {
            if (this._mode.indexOf('r') !== -1) {
                if (!this.exists) return false;
                this._open = true;
                this._buf = fs.readFileSync(this._p);
                this._pos = 0;
                return true;
            }
            if (this._mode.indexOf('w') !== -1) {
                fs.mkdirSync(path.dirname(this._p), { recursive: true });
                fs.writeFileSync(this._p, '');
                this._open = true;
                return true;
            }
            if (this._mode.indexOf('a') !== -1) {
                fs.mkdirSync(path.dirname(this._p), { recursive: true });
                if (!this.exists) fs.writeFileSync(this._p, '');
                this._open = true;
                return true;
            }
        } catch (e) { return false; }
        return false;
    }
    read() {
        if (!this._open) return '';
        try {
            if (this._buf) {
                const out = this._buf.slice(this._pos).toString('utf8');
                this._pos = this._buf.length;
                return out;
            }
            return fs.readFileSync(this._p, 'utf8');
        } catch (e) { return ''; }
    }
    seek(offset, mode) {
        try {
            const n = Number(offset);
            if (!isFinite(n) || n < 0) return false;
            const total = this._buf ? this._buf.length : (this.exists ? fs.statSync(this._p).size : 0);
            this._pos = n > total ? total : Math.floor(n);
            return true;
        } catch (e) { return false; }
    }
    write(content) {
        if (!this._open) return false;
        try {
            if (this._mode.indexOf('a') !== -1) fs.appendFileSync(this._p, String(content));
            else fs.writeFileSync(this._p, String(content));
            return true;
        } catch (e) { return false; }
    }
    close() { this._open = false; this._buf = null; this._pos = 0; return true; }
    remove() { try { fs.unlinkSync(this._p); return true; } catch (e) { return false; } }
    // 贴近 ExtendScript：rename 只接受新文件名，目标已存在时失败
    rename(newName) {
        const ctx = getCtx();
        if (ctx && ctx.renameHook && ctx.renameHook(this._p, String(newName)) === false) return false;
        const dst = path.join(path.dirname(this._p), String(newName));
        if (!this.exists || fs.existsSync(dst)) return false;
        try { fs.renameSync(this._p, dst); this._p = dst; return true; } catch (e) { return false; }
    }
    copy(target) {
        const ctx = getCtx();
        if (ctx && ctx.copyFail) return false;
        try { fs.copyFileSync(this._p, resolveNative(target)); return true; } catch (e) { return false; }
    }
    execute() {
        const ctx = getCtx();
        if (ctx) ctx.executed.push(this.fsName);
        return true;
    }
    static decode(s) {
        try { return decodeURI(String(s || '')); } catch (e) { return String(s || ''); }
    }
}

class FakeFolder {
    constructor(p) {
        this._p = resolveNative(p);
    }
    get fsName() { return winPath(this._p); }
    get name() { return path.basename(this._p); }
    get parent() { return new FakeFolder(path.dirname(this._p)); }
    get exists() {
        try { return fs.statSync(this._p).isDirectory(); } catch (e) { return false; }
    }
    create() {
        const ctx = getCtx();
        if (ctx && ctx.folderCreateFail && String(this.fsName).indexOf(ctx.folderCreateFail) !== -1) return false;
        try { fs.mkdirSync(this._p, { recursive: true }); return true; } catch (e) { return false; }
    }
    get modified() { try { return new RealDate(fs.statSync(this._p).mtimeMs); } catch (e) { return null; } }
    rename(newName) {
    const dst = path.join(path.dirname(this._p), String(newName));
    if (!this.exists || fs.existsSync(dst)) return false;
    try { fs.renameSync(this._p, dst); this._p = dst; return true; } catch (e) { return false; }
  }
  remove() { try { fs.rmdirSync(this._p); return true; } catch (e) { return false; } }
    getFiles(pattern) {
        const ctx = getCtx();
        if (ctx) {
            const key = this._p.toLowerCase();
            if (!ctx.folderScans) ctx.folderScans = {};
            ctx.folderScans[key] = (ctx.folderScans[key] || 0) + 1;
        }
        if (!this.exists) return [];
        let names;
        try { names = fs.readdirSync(this._p); } catch (e) { return []; }
        names.sort();
        let re = null;
        if (pattern && String(pattern) !== '*') {
            const esc = String(pattern)
                .replace(/[.+^${}()|[\]\\]/g, '\\$&')
                .replace(/\*/g, '.*')
                .replace(/\?/g, '.');
            re = new RegExp('^' + esc + '$', 'i');
        }
        const out = [];
        for (const nm of names) {
            if (re && !re.test(nm)) continue;
            const full = path.join(this._p, nm);
            let st;
            try { st = fs.statSync(full); } catch (e) { continue; }
            if (st.isDirectory()) out.push(new FakeFolder(full));
            else out.push(new FakeFile(full));
        }
        return out;
    }
}

// ============================================================================
// Fake ScriptUI controls
// ============================================================================
class FakeControl {
    constructor(type, text, opts) {
        this.type = type;
        this.text = text === undefined ? '' : text;
        this.children = [];
        this.parent = null;
        this.preferredSize = {};
        this.minimumSize = {};
        this.maximumSize = {};
        this.alignment = [];
        this.graphics = { foregroundColor: null };
        this.enabled = true;
        this.visible = true;
        this.value = false;
        this._opts = opts || {};
        this.properties = {};
    }
    add(type, bounds, text, opts) {
        if (this.type === 'listbox' && type === 'item') {
            const itemText = text === undefined ? bounds : text;
            const item = { text: itemText === undefined ? '' : String(itemText), subItems: [] };
            for (let i = 0; i < 4; i++) item.subItems.push({ text: '' });
            this.items.push(item);
            return item;
        }
        const child = makeControl(type, text, opts);
        child.parent = this;
        this.children.push(child);
        return child;
    }
    removeAll() {
        if (this.type === 'dropdownlist' || this.type === 'listbox') {
            this.items = [];
            this._sel = null;
        } else {
            this.children = [];
        }
    }
    addItem(text) {
        this.items.push({ text: String(text), index: this.items.length });
        return this.items[this.items.length - 1];
    }
    get selection() {
        if (this._sel === null || this._sel === undefined) return null;
        const idx = typeof this._sel === 'number' ? this._sel : this._sel.index;
        if (idx === undefined || idx === null || idx < 0) return null;
        const item = this.items && this.items[idx];
        return { index: idx, text: item ? item.text : '' };
    }
    set selection(v) {
        if (v === null || v === undefined) { this._sel = null; return; }
        if (typeof v === 'number') { this._sel = v; return; }
        this._sel = (v && typeof v === 'object' && v.index !== undefined) ? v.index : v;
    }
}

class FakeListItem {
    constructor(text) {
        this.text = text;
        this.subItems = [{ text: '' }, { text: '' }, { text: '' }, { text: '' }];
    }
}

class FakeDropdown extends FakeControl {
    constructor(text) {
        super('dropdownlist', text);
        this.items = [];
        this._sel = null;
    }
    add(type, bounds, text) {
        if (type === 'item') return this.addItem(text === undefined ? bounds : text);
        return super.add(type, bounds, text);
    }
}

class FakeListbox extends FakeControl {
    constructor(text) {
        super('listbox', text);
        this.items = [];
        this._sel = null;
    }
}

function makeControl(type, text, opts) {
    let c;
    if (type === 'dropdownlist') c = new FakeDropdown(text);
    else if (type === 'listbox') c = new FakeListbox(text);
    else c = new FakeControl(type, text, opts);
    if (type === 'checkbox') c.value = false;
    return c;
}

class FakePanel {}
class FakeCompItem {
    constructor(name, width, height) {
        this.name = name;
        this.width = width || 1920;
        this.height = height || 1080;
    }
}

class FakeWindow extends FakeControl {
    constructor(kind, title, bounds, opts) {
        super(kind, title, opts);
        this.kind = kind;
        this.title = title || '';
        this.ctx = getCtx();
        this.closed = false;
        this.closeCode = undefined;
        this.__closeCalls = 0;
        this.__listeners = {};
        this.layout = {
            layout: function () {},
            resize: function () {}
        };
        if (this.ctx) this.ctx.windows.push(this);
    }
    addEventListener(type, fn) {
        if (typeof fn !== 'function') return;
        const k = String(type);
        if (!this.__listeners[k]) this.__listeners[k] = [];
        this.__listeners[k].push(fn);
    }
    dispatchEvent(type) {
        const list = this.__listeners[String(type)] || [];
        for (let i = 0; i < list.length; i++) list[i]();
    }
    center() {}
    show() {
        const ctx = this.ctx;
        if (this.kind !== 'dialog') return;
        if (!ctx) return;
        ctx.dialogLog.push(this);
        if (typeof ctx.onDialog === 'function') ctx.onDialog(this, ctx);
        else defaultDialogAction(this);
    }
    close(code) {
        this.closed = true;
        this.closeCode = code;
        this.__closeCalls++;
    }
}

function allControls(root) {
    const out = [];
    (function walk(c) {
        if (!c) return;
        out.push(c);
        const kids = c.children || [];
        for (let i = 0; i < kids.length; i++) walk(kids[i]);
    })(root);
    return out;
}
function findControl(root, pred) {
    const all = allControls(root);
    for (let i = 0; i < all.length; i++) if (pred(all[i])) return all[i];
    return null;
}
function findButton(root, text) {
    return findControl(root, function (c) { return c.type === 'button' && c.text === text; });
}
function findRow(root, label) {
    return findControl(root, function (c) {
        if (c.type !== 'group' && c.type !== 'panel') return false;
        return (c.children || []).some(function (ch) {
            return ch.type === 'statictext' && ch.text === label;
        });
    });
}
function findEditByRow(root, label) {
    const row = findRow(root, label);
    if (!row) throw new Error('row label not found: ' + label);
    const et = (row.children || []).find(function (c) { return c.type === 'edittext'; });
    if (!et) throw new Error('edittext not found in row: ' + label);
    return et;
}
function defaultDialogAction(dlg) {
    const all = allControls(dlg);
    const okTexts = ['保存', '写入队列', '确定'];
    for (const t of okTexts) {
        const btn = all.find(function (c) { return c.type === 'button' && c.text === t; });
        if (btn && typeof btn.onClick === 'function') { btn.onClick(); return; }
    }
    const cancel = all.find(function (c) { return c.type === 'button' && c.text === '取消'; });
    if (cancel && typeof cancel.onClick === 'function') cancel.onClick();
    else dlg.close(0);
}
function dialogNameInput(dlg) {
    const all = allControls(dlg);
    const et = all.find(function (c) { return c.type === 'edittext'; });
    if (!et) throw new Error('dialog has no edittext: ' + dlg.title);
    return et;
}
function clickDialogButton(dlg, text) {
    const btn = findButton(dlg, text);
    if (!btn || typeof btn.onClick !== 'function') {
        throw new Error('dialog button not found: ' + text + ' in ' + dlg.title);
    }
    btn.onClick();
}


function setNamingConfig(env, eng, out) {
    const cfgPath = path.join(env.appdata, '项目规范助手', 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (eng === undefined) delete cfg.namingModeEngineering; else cfg.namingModeEngineering = eng;
    if (out === undefined) delete cfg.namingModeOutput; else cfg.namingModeOutput = out;
    delete cfg.namingMode;
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
}

function activeConfigPath(env) {
    const v3 = path.join(env.appdata, '项目规范助手', 'config.json');
    return fs.existsSync(v3) ? v3 : path.join(env.appdata, '项目规范助手', 'config.json');
}

function useV3Config(env) {
    const v3Dir = path.join(env.appdata, '项目规范助手');
    fs.mkdirSync(v3Dir, { recursive: true });
    const v3 = path.join(v3Dir, 'config.json');
    return v3;
}

function updateConfig(env, patch) {
    const cfgPath = activeConfigPath(env);
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    for (const k of Object.keys(patch || {})) {
        if (patch[k] === undefined) delete cfg[k]; else cfg[k] = patch[k];
    }
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
}

function readConfig(env) {
    return JSON.parse(fs.readFileSync(activeConfigPath(env), 'utf8'));
}

function makeProjectDirWithMeta(root, folderName, prefix, metaOverride) {
    const proj = makeProjectDir(root, folderName, prefix);
    if (metaOverride) {
        fs.writeFileSync(path.join(proj, '.project_spec.json'), JSON.stringify(metaOverride, null, 2), 'utf8');
    }
    return proj;
}

function dialogTextContent(dlg) {
    return allControls(dlg).filter(function (c) { return c.type === 'statictext'; }).map(function (c) { return String(c.text || ''); }).join('\n');
}

function todayMmddOf(d) {
    return pad2(d.getMonth() + 1) + pad2(d.getDate());
}

// ============================================================================
// Fake app / project / render queue
// ============================================================================
const RQ_STATUS = { QUEUED: 1, RENDERING: 2, DONE: 3, USER_STOPPED: 4, ERR_STOPPED: 5, NEEDS_OUTPUT: 6, WILL_CONTINUE: 7 };

function makeRenderQueueItem(ctx, comp) {
    const om = {
        _file: ctx.defaultOmFile ? new FakeFile(ctx.defaultOmFile) : null,
        get file() { return this._file; },
        set file(f) {
            if (ctx.renderFileAssignFail) throw new Error('assign output file failed');
            this._file = f;
        },
        getSettings: function () {
            if (ctx.renderGetSettingsFail) throw new Error('getSettings failed');
            return { 'Output File Info': { 'Full Flat Path': '' } };
        },
        setSettings: function (payload) {
            if (ctx.renderSetSettingsFail) throw new Error('setSettings failed');
            let p = '';
            for (const k of Object.keys(payload || {})) {
                const sub = payload[k];
                if (!sub || typeof sub !== 'object') continue;
                if (sub['Full Flat Path'] !== undefined) { p = sub['Full Flat Path']; break; }
                if (sub['完整平面路径'] !== undefined) { p = sub['完整平面路径']; break; }
            }
            if (!p) throw new Error('no flat path in settings payload');
            this._file = new FakeFile(p);
        }
    };
    const item = {
        id: (ctx.rqItemSeq = (ctx.rqItemSeq || 0) + 1),
        comp: comp,
        om: om,
        status: RQ_STATUS.QUEUED,
        _oms: [om],
        get numOutputModules() { return this._oms.length; },
        outputModule: function (i) { return this._oms[i - 1] || null; },
        remove: function () { ctx.renderQueue.splice(ctx.renderQueue.indexOf(this), 1); }
    };
    return item;
}

function makeProject(ctx) {
    const project = {
        file: null,
        activeItem: null,
        renderQueue: {
            items: {
                add: function (comp) {
                    if (ctx.renderAddFail) throw new Error('render queue add failed');
                    const rq = makeRenderQueueItem(ctx, comp);
                    ctx.renderQueue.push(rq);
                    return rq;
                }
            },
            get numItems() { return ctx.renderQueue.length; },
            item: function (i) { return ctx.renderQueue[i - 1] || null; },
            showWindow: function (flag) { ctx.renderShowWindow = flag; }
        },
        save: function (outFile) {
            ctx.saveCalls.push({ fsName: outFile.fsName });
            if (ctx.saveFail) throw ctx.saveFail;
            if (ctx.saveSkipWrite) return;
            const native = resolveNative(outFile.fsName);
            fs.mkdirSync(path.dirname(native), { recursive: true });
            fs.writeFileSync(native, 'fake-aep');
            const nf = new FakeFile(outFile.fsName);
            this.file = nf;
        }
    };
    return project;
}

// ============================================================================
// Environment + VM context
// ============================================================================
function writeBytes(filePath, data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, data === undefined ? 'fake-document' : data);
    return filePath;
}

function makeProjectDir(root, folderName, prefix) {
    const proj = path.join(root, folderName);
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, '.project_spec.json'), JSON.stringify({
        projectId: folderName.split('_')[0],
        projectName: folderName,
        filePrefix: prefix,
        defaultAuthor: ''
    }), 'utf8');
    return proj;
}

function makeEnv(prefix) {
    const base = path.join(RUN_TMP, prefix);
    const toolroot = path.join(base, 'toolroot');
    const projectsRoot = path.join(base, 'projects');
    const appdata = path.join(base, 'appdata');
    const local = path.join(base, 'localappdata');
    for (const d of [toolroot, projectsRoot, appdata, local]) fs.mkdirSync(d, { recursive: true });
    const projA = makeProjectDir(projectsRoot, 'P001_20261219_客户A_项目', 'KHXM');
    const projB = makeProjectDir(projectsRoot, 'P002_20261219_客户B_项目', 'KHXB');
    fs.writeFileSync(path.join(toolroot, 'ProjectSpecTool.ps1'), '# marker\n', 'utf8');
    fs.mkdirSync(path.join(appdata, '项目规范助手'), { recursive: true });
    fs.writeFileSync(path.join(appdata, '项目规范助手', 'config.json'), JSON.stringify({
        projectsRoot: projectsRoot,
        lastProjectPath: projA,
        defaultAuthor: '张三',
        defaultResolution: '1080p',
        // 既有标准命名回归用例显式使用标准模式；简洁/缺省/四组合由新增命名双模式用例覆盖。
        namingModeEngineering: 'standard',
        namingModeOutput: 'standard'
    }, null, 2), 'utf8');
    if (fs.existsSync(RULES_SRC)) fs.copyFileSync(RULES_SRC, path.join(toolroot, 'rules.json'));
    return {
        base, toolroot, projectsRoot, appdata, local, proj: projA, projB,
        envVars: {
            APPDATA: appdata,
            LOCALAPPDATA: local,
            PROJECT_SPEC_TOOL_ROOT: toolroot
        }
    };
}

function makeFakeDate(ctx) {
    class FakeDate extends RealDate {
        constructor(...args) {
            if (args.length === 0) super(RealDate.now() + (ctx.timeOffsetMs || 0));
            else super(...args);
        }
        static now() { return RealDate.now() + (ctx.timeOffsetMs || 0); }
    }
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    return FakeDate;
}

function createAeContext(env, initialFile, compName, opts) {
    opts = opts || {};
    const ctx = {
        env: env,
        timeOffsetMs: 0,
        alerts: [],
        confirms: [],
        confirmLog: [],
        confirmDefault: true,
        dialogLog: [],
        onDialog: null,
        saveCalls: [],
        rqItemSeq: 0,
        renderQueue: [],
        systemCalls: [],
        executed: [],
        windows: [],
        saveFail: null,
        saveSkipWrite: false,
        renderAddFail: false,
        renderSetSettingsFail: false,
        renderFileAssignFail: false,
        renderGetSettingsFail: false,
        folderCreateFail: null,
        tasks: [],
        taskSeq: 0,
        scheduleAttempts: [],
        cancelledTasks: [],
        badCancelCalls: [],
        failedStatusWrites: 0,
        folderScans: {},
        fileStatCalls: 0,
        scheduleRepeatFail: !!opts.scheduleRepeatFail,
        scheduleThrow: !!opts.scheduleThrow,
        scheduleNoId: opts.scheduleNoId || false,
        staleHostRefs: opts.hostRefEmulation ? new Set() : null
    };
    ctx.invalidateHostRef = function (obj) {
        if (!ctx.staleHostRefs) throw new Error('hostRefEmulation not enabled');
        ctx.staleHostRefs.add(obj);
    };
    ACTIVE_CTX = ctx;
    const project = makeProject(ctx);
    if (initialFile) project.file = new FakeFile(initialFile);
    project.activeItem = new FakeCompItem(compName || '未命名合成', 1920, 1080);
    ctx.app = {
        project: project,
        open: function (f) {
            project.file = new FakeFile(f.fsName);
            project.activeItem = new FakeCompItem('打开的合成', 1920, 1080);
        },
        // 贴近真实 AE：返回递增数字 taskID（真机实测 AE 2026 返回数字）
        scheduleTask: function (code, delayMs, repeat) {
            const attempt = { code: String(code), delayMs: delayMs, repeat: !!repeat, ok: false, id: 0, reason: '' };
            ctx.scheduleAttempts.push(attempt);
            if (ctx.scheduleThrow) {
                attempt.reason = 'throw';
                throw new Error('scheduleTask boom');
            }
            if (ctx.scheduleRepeatFail && repeat) {
                attempt.reason = 'repeat-fail';
                return false;
            }
            if (ctx.scheduleNoId) {
                ctx.tasks.push({ id: 0, code: String(code), delayMs: delayMs, repeat: !!repeat, cancelled: false });
                attempt.ok = true;
                return ctx.scheduleNoId === 'undefined' ? undefined : true;
            }
            const id = ++ctx.taskSeq;
            ctx.tasks.push({ id: id, code: String(code), delayMs: delayMs, repeat: !!repeat, cancelled: false });
            attempt.ok = true;
            attempt.id = id;
            return id;
        },
        // 贴近真实 AE：只接受数字 taskID；字符串/对象等非法调用记录并抛错，防止回归
        cancelTask: function (id) {
            if (typeof id !== 'number' || !isFinite(id)) {
                ctx.badCancelCalls.push(id);
                throw new TypeError('AE cancelTask expects numeric task id, got ' + typeof id + ': ' + String(id));
            }
            ctx.cancelledTasks.push(id);
            for (let i = 0; i < ctx.tasks.length; i++) {
                if (!ctx.tasks[i].cancelled && ctx.tasks[i].id === id) ctx.tasks[i].cancelled = true;
            }
            return true;
        }
    };
    ctx.jsxPath = AE_JSX;
    const tempDir = path.join(env.base, 'temp');
    fs.mkdirSync(tempDir, { recursive: true });
    FakeFolder.temp = new FakeFolder(tempDir);
    FakeFolder.userData = new FakeFolder(path.join(env.base, 'userdata'));
    // 同一环境共用一个桌面端核心；opts.bridge 可传入自定义的服务
    if (!env.bridge) {
        env.bridge = opts.bridge || createHost({
            userDataDir: path.join(env.appdata, '项目规范助手'), appDir: env.toolroot, testRoot: RUN_TMP,
            now: () => RealDate.now() + ((ACTIVE_CTX && ACTIVE_CTX.timeOffsetMs) || 0), autostart: opts.bridgeDown !== true
        });
        HOSTS.push(env.bridge);
        if (!opts.bridge) env.bridge.intercept = (req) => {
            const c = ACTIVE_CTX;
            if (c && c.failStatusWrites && req.method === 'status.report' && !req.params.clear) {
                c.failedStatusWrites = (c.failedStatusWrites || 0) + 1;
                return { v: 1, id: req.id, ok: false, code: 'IO_ERROR', message: '写入失败' };
            }
            return null;
        };
    }
    ctx.bridge = env.bridge;
    const sandbox = {
        Socket: env.bridge.Socket,
        File: FakeFile,
        Folder: FakeFolder,
        Panel: FakePanel,
        Window: FakeWindow,
        CompItem: FakeCompItem,
        app: ctx.app,
        RQItemStatus: RQ_STATUS,
        GetSettingsFormat: { STRING_SETTABLE: 1 },
        system: { callSystem: function (cmd) { ctx.systemCalls.push(String(cmd)); if (ctx.onSystem) ctx.onSystem(String(cmd)); return ''; } },
        $: {
            getenv: function (name) { return env.envVars[name] || ''; },
            sleep: function (ms) { if (ctx.onSleep) ctx.onSleep(ms); },
            fileName: AE_JSX,
            os: 'Windows 10',
            version: '25.0',
            global: Object.assign({}, opts.globalSeed || {})
        },
        alert: function (msg) { ctx.alerts.push(String(msg)); },
        confirm: function (msg) {
            const m = String(msg);
            ctx.confirms.push(m);
            ctx.confirmLog.push(m);
            return Boolean(ctx.confirmDefault);
        },
        prompt: function () { return ''; },
        Date: makeFakeDate(ctx),
        // RC43：模拟 ExtendScript 宿主引用比较（失效 app.project 引用参与 === 时抛"对象无效"）
        __pstHostRefEq: function (a, b) {
            if (opts.hostRefEmulation && ctx.staleHostRefs) {
                if (a && ctx.staleHostRefs.has(a)) throw new Error('对象无效');
                if (b && ctx.staleHostRefs.has(b)) throw new Error('对象无效');
            }
            return a === b;
        }
    };
    if (opts.onSystem) ctx.onSystem = opts.onSystem;
    ctx.sandbox = sandbox;
    vm.createContext(sandbox);
    if (opts.es3Strict) {
        // 模拟真实 AE ExtendScript(ES3)：该 realm 内没有 ES5/ES6 原型方法（trim 等）
        vm.runInContext([
            'String.prototype.trim = undefined;',
            'String.prototype.trimStart = undefined;',
            'String.prototype.trimEnd = undefined;',
            'String.prototype.includes = undefined;',
            'String.prototype.startsWith = undefined;',
            'String.prototype.endsWith = undefined;',
            'String.prototype.repeat = undefined;',
            'String.prototype.padStart = undefined;',
            'String.prototype.padEnd = undefined;',
            'Array.prototype.forEach = undefined;',
            'Array.prototype.map = undefined;',
            'Array.prototype.filter = undefined;',
            'Array.prototype.some = undefined;',
            'Array.prototype.every = undefined;',
            'Array.prototype.reduce = undefined;',
            'Array.prototype.indexOf = undefined;',
            'Array.prototype.lastIndexOf = undefined;',
            'Array.prototype.find = undefined;',
            'Array.prototype.findIndex = undefined;',
            'Array.prototype.includes = undefined;',
            'Array.prototype.flat = undefined;',
            'Array.isArray = undefined;',
            'Object.keys = undefined;',
            'Object.assign = undefined;',
            'Object.values = undefined;',
            'Object.entries = undefined;',
            'JSON = undefined;'
        ].join('\n'), sandbox);
    }
    let code = fs.readFileSync(AE_JSX, 'utf8');
    if (opts.hostRefEmulation) {
        // RC43 回归专用：Node 的 === 无法拦截宿主引用，这里只替换本回归涉及的比较点，
        // 让失效 app.project 引用参与比较时真实走 ExtendScript 的"对象无效"异常路径：
        //  - _qnSameProjectRef 的 a === b（修复前/后都有，try/catch 内抛错返回 null）
        //  - 旧实现 getStatusDocId 开头的 _qnStatusDocProject === null（未加防护，直接抛错 → 复现旧 bug）
        const beforeHostRefPatch = code;
        code = code.replace('if (a === b) return true;', 'if (__pstHostRefEq(a, b)) return true;');
        if (code === beforeHostRefPatch) throw new Error('RC43 hostRefEmulation: _qnSameProjectRef compare not found');
        code = code.replace(/_qnStatusDocProject === null/g, '__pstHostRefEq(_qnStatusDocProject, null)');
        code = code.replace(/_qnStatusDocProject !== null/g, '(!__pstHostRefEq(_qnStatusDocProject, null))');
    }
    if (opts.instrument) {
        // Test-only instrumentation appended inside the plugin IIFE (same pattern as quicknote stub test).
        const reTail = /\n    buildUI\(thisObj\);\s*\n\}\)\(this\);\s*$/;
        if (!reTail.test(code)) throw new Error('RC42 instrument: buildUI tail not found');
        const injection = [
            '',
            '    $.global.__pstStatusTest = {',
            '        getBusy: function () { return !!_qnStatusTickBusy; },',
            '        getBusyAt: function () { return _qnStatusTickBusyAt; },',
            '        setBusy: function (v) { _qnStatusTickBusy = !!v; },',
            '        setBusyAt: function (v) { _qnStatusTickBusyAt = Number(v) || 0; },',
            '        isDocSwitchPending: function () { return !!_qnDocSwitchPending; },',
            '        getDocState: function () {',
            '            return {',
            '                pending: !!_qnDocSwitchPending,',
            '                refreshPending: !!_qnDocRefreshPending,',
            '                reportPending: !!_qnDocReportPending,',
            '                attempts: _qnDocReportAttempts,',
            '                retryAt: _qnDocReportRetryAt,',
            '                panelDocKey: _qnPanelDocKey',
            '            };',
            '        },',
            '        getLastReportOk: function () { return _qnLastReportOk; },',
            '        getReportState: function () { return { failed: !!_qnStatusReportFailed, failedAt: _qnStatusReportFailedAt }; },',
            '        getPanelDocKey: function () { return _qnPanelDocKey; },',
            '        getDocId: function () { return _qnStatusDocId; },',
            '        reportCurrentEngineering: reportCurrentEngineering,',
            '        getStatusDocId: getStatusDocId,',
            '        getDocIdState: function () {',
            '            return {',
            '                docId: _qnStatusDocId,',
            '                docKey: _qnStatusDocKey,',
            '                hasProjectRef: !!_qnStatusHasDocProjectRef,',
            '                refNullStreak: _qnStatusRefNullStreak',
            '            };',
            '        },',
            '        failNextStatusDocIdOnce: function (msg) {',
            '            var orig = getStatusDocId;',
            '            getStatusDocId = function (fp) {',
            '                getStatusDocId = orig;',
            '                throw new Error(String(msg || "对象无效"));',
            '            };',
            '        },',
            '        getRqScope: function () { return _qnRqScope; },',
            '        getRqItemCount: function () {',
            '            var n = 0;',
            '            for (var k in _qnRqItems) {',
            '                if (Object.prototype.hasOwnProperty.call(_qnRqItems, k)) n += 1;',
            '            }',
            '            return n;',
            '        },',
            '        getTimers: function () {',
            '            var pList = (typeof _qnStatusProbeTasks !== "undefined" && _qnStatusProbeTasks) ? _qnStatusProbeTasks : [];',
            '            var chainBoot = (typeof _qnStatusProbeChainBoot !== "undefined" && _qnStatusProbeChainBoot) ? _qnStatusProbeChainBoot : null;',
            '            var chainDoc = (typeof _qnStatusProbeChainDoc !== "undefined" && _qnStatusProbeChainDoc) ? _qnStatusProbeChainDoc : null;',
            '            return {',
            '                tickId: _qnStatusTickTaskId,',
            '                tickIsRepeat: !!_qnStatusTickTaskIsRepeat,',
            '                tickOneShotId: _qnStatusTickOneShotId,',
            '                tickOneShotAt: _qnStatusTickOneShotAt,',
            '                watchdogId: _qnStatusWatchdogTaskId,',
            '                watchdogIsRepeat: !!_qnStatusWatchdogTaskIsRepeat,',
            '                watchdogOneShotId: _qnStatusWatchdogOneShotId,',
            '                watchdogOneShotAt: _qnStatusWatchdogOneShotAt,',
            '                busyAt: _qnStatusTickBusyAt,',
            '                tickRepeatOk: !!_qnStatusRepeatOk,',
            '                watchdogRepeatOk: !!_qnStatusWatchdogRepeatOk,',
            '                oneShotPending: !!_qnStatusOneShotPending,',
            '                watchdogPending: !!_qnStatusWatchdogPending,',
            '                reportFailed: !!_qnStatusReportFailed,',
            '                lastTickAt: _qnStatusLastTickAt,',
            '                lastWatchdogAt: _qnStatusLastWatchdogAt,',
            '                tickToken: (typeof _qnStatusTickToken !== "undefined") ? _qnStatusTickToken : "",',
            '                watchdogToken: (typeof _qnStatusWatchdogToken !== "undefined") ? _qnStatusWatchdogToken : "",',
            '                probeIds: (typeof _qnStatusPendingProbeIds === "function") ? _qnStatusPendingProbeIds() : [],',
            '                probeCount: pList.length,',
            '                lastProbeAt: (typeof _qnStatusProbeLastAt !== "undefined") ? _qnStatusProbeLastAt : 0,',
            '                lastProbeTag: (typeof _qnStatusProbeLastTag !== "undefined") ? _qnStatusProbeLastTag : "",',
            '                probeFireCount: (typeof _qnStatusProbeFireCount !== "undefined") ? _qnStatusProbeFireCount : 0,',
            '                lastDocSwitchAt: (typeof _qnStatusLastDocSwitchAt !== "undefined") ? _qnStatusLastDocSwitchAt : 0,',
            '                probePulseId: (typeof _qnStatusProbePulseTaskId !== "undefined") ? _qnStatusProbePulseTaskId : 0,',
            '                probePulseIsRepeat: (typeof _qnStatusProbePulseIsRepeat !== "undefined") ? !!_qnStatusProbePulseIsRepeat : false,',
            '                probePulseToken: (typeof _qnStatusProbePulseToken !== "undefined") ? _qnStatusProbePulseToken : "",',
            '                lastPulseAt: (typeof _qnStatusProbePulseLastAt !== "undefined") ? _qnStatusProbePulseLastAt : 0,',
            '                pulseFireCount: (typeof _qnStatusProbePulseFireCount !== "undefined") ? _qnStatusProbePulseFireCount : 0,',
            '                probeMaintAt: (typeof _qnStatusProbeMaintAt !== "undefined") ? _qnStatusProbeMaintAt : 0,',
            '                firstOpenRemountDone: (typeof _qnStatusFirstOpenRemountDone !== "undefined") ? !!_qnStatusFirstOpenRemountDone : false,',
            '                firstOpenRemountAt: (typeof _qnStatusFirstOpenRemountAt !== "undefined") ? _qnStatusFirstOpenRemountAt : 0,',
            '                firstOpenRemountCount: (typeof _qnStatusFirstOpenRemountCount !== "undefined") ? _qnStatusFirstOpenRemountCount : 0,',
            '                bootProbeDone: (typeof _qnStatusBootProbeDone !== "undefined") ? !!_qnStatusBootProbeDone : false,',
            '                startedAt: (typeof _qnStatusStartedAt !== "undefined") ? _qnStatusStartedAt : 0,',
            '                lastFullRemountAt: (typeof _qnStatusLastFullRemountAt !== "undefined") ? _qnStatusLastFullRemountAt : 0,',
            '                recheckId: (typeof _qnStatusRecheckId !== "undefined") ? _qnStatusRecheckId : 0,',
            '                recheckPending: (typeof _qnStatusRecheckPending !== "undefined") ? !!_qnStatusRecheckPending : false,',
            '                recheckAt: (typeof _qnStatusRecheckAt !== "undefined") ? _qnStatusRecheckAt : 0,',
            '                recheckToken: (typeof _qnStatusRecheckToken !== "undefined") ? _qnStatusRecheckToken : "",',
            '                recheckDeferred: (typeof _qnStatusRecheckDeferred !== "undefined") ? !!_qnStatusRecheckDeferred : false,',
            '                recheckChecks: (typeof _qnStatusRecheckChecks !== "undefined") ? _qnStatusRecheckChecks : 0,',
            '                deferredRemountId: (typeof _qnStatusDeferredRemountId !== "undefined") ? _qnStatusDeferredRemountId : 0,',
            '                deferredRemountPending: (typeof _qnStatusDeferredRemountPending !== "undefined") ? !!_qnStatusDeferredRemountPending : false,',
            '                deferredRemountAt: (typeof _qnStatusDeferredRemountAt !== "undefined") ? _qnStatusDeferredRemountAt : 0,',
            '                prunedProbeIds: (typeof _qnStatusPrunedProbeIds !== "undefined" && _qnStatusPrunedProbeIds) ? _qnStatusPrunedProbeIds.slice() : [],',
            '                prunedProbeTags: (typeof _qnStatusPrunedProbeTags !== "undefined" && _qnStatusPrunedProbeTags) ? _qnStatusPrunedProbeTags.slice() : [],',
            '                probePulseLastFailAt: (typeof _qnStatusProbePulseLastFailAt !== "undefined") ? _qnStatusProbePulseLastFailAt : 0,',
            '                probePulseRetryAt: (typeof _qnStatusProbePulseRetryAt !== "undefined") ? _qnStatusProbePulseRetryAt : 0,',
            '                probePulseFailCount: (typeof _qnStatusProbePulseFailCount !== "undefined") ? _qnStatusProbePulseFailCount : 0,',
            '                probePulseRetryMs: (typeof _qnStatusProbePulseRetryMs !== "undefined") ? _qnStatusProbePulseRetryMs : 0,',
            '                chainBootNextIdx: chainBoot ? chainBoot.nextIdx : -1,',
            '                chainDocNextIdx: chainDoc ? chainDoc.nextIdx : -1,',
            '                gen: _qnStatusGen',
            '            };',
            '        },',
            '        getProbes: function () {',
            '            var out = [];',
            '            var pList = (typeof _qnStatusProbeTasks !== "undefined" && _qnStatusProbeTasks) ? _qnStatusProbeTasks : [];',
            '            for (var i = 0; i < pList.length; i++) {',
            '                var r = pList[i];',
            '                if (r) out.push({ tag: r.tag, id: r.id, source: r.source, step: (r.step === undefined ? -1 : r.step), chainId: (r.chainId === undefined ? "" : r.chainId), delayMs: r.delayMs, schedAtMs: r.schedAtMs, dueAtMs: r.dueAtMs });',
            '            }',
            '            return out;',
            '        },',
            '        ensure: function (reason) { return _qnEnsureStatusTimers(reason || "test"); },',
            '        ensureThrottled: function (reason) { return _qnStatusEnsureThrottled(reason || "test"); },',
            '        restoreTick: function () { return _qnRestoreStatusRepeat(_qnStatusGen); },',
            '        restoreWatchdog: function () { return _qnRestoreStatusWatchdogRepeat(_qnStatusGen); },',
            '        startEngineeringStatus: startEngineeringStatus,',
            '        stopEngineeringStatus: stopEngineeringStatus',
            '    };',
            '    buildUI(thisObj);',
            '})(this);'
        ].join('\n');
        code = code.replace(reTail, function () { return injection; });
    }
    // 旧用例在修改配置后立即触发 tick；轮询间隔由 run-ae-bridge-unit.js 单独验证
    if (!opts.realPollInterval) code = code.replace('var BRIDGE_POLL_MS = 3000;', 'var BRIDGE_POLL_MS = 0;').replace('pollGap: BRIDGE_POLL_MS', 'pollGap: 0');
    new vm.Script(code, { filename: AE_JSX }).runInContext(sandbox);
    ctx.api = sandbox.$.global.__pstStatusTest || null;

    ctx.root = ctx.windows.find(function (w) { return w.kind === 'palette'; });
    check(ctx.root, 'palette window created');
    const rowTop = ctx.root.children.find(function (c) { return c.type === 'group'; });
    ctx.ui = {
        root: ctx.root,
        rowTop: rowTop,
        btnRefresh: findButton(ctx.root, '刷新') || findButton(ctx.root, '重试'),
        btnSetGlobal: findButton(ctx.root, '设为全局'),
        btnTopNewProj: findButton(ctx.root, '新建'),
        ddProj: rowTop ? rowTop.children.find(function (c) { return c.type === 'dropdownlist'; }) : null,
        grpCurDoc: findControl(ctx.root, function (c) { return c.type === 'panel' && c.text === '当前打开工程与版本'; }),
        tabMain: findControl(ctx.root, function (c) { return c.type === 'tab' && c.text === '保存与输出'; }),
        tabCfg: findControl(ctx.root, function (c) { return c.type === 'tab' && c.text === '项目设置'; }),
        grpSave: findControl(ctx.root, function (c) { return c.type === 'panel' && String(c.text || '').indexOf('工程保存') === 0; }),
        grpRender: findControl(ctx.root, function (c) { return c.type === 'panel' && String(c.text || '').indexOf('一键输出') === 0; }),
        etModule: findEditByRow(ctx.root, '工程名:'),
        etRenderName: findEditByRow(ctx.root, '渲染名:'),
        etReviewVer: findEditByRow(ctx.root, '审片:'),
        etPrefix: findEditByRow(ctx.root, '前缀:'),
        etAuthor: findEditByRow(ctx.root, '署名:'),
        chkAutoGrab: findControl(ctx.root, function (c) { return c.type === 'checkbox' && c.text === '跟随当前合成'; }),
        btnDetectMod: findButton(ctx.root, '读名'),
        btnGrabComp: findButton(ctx.root, '抓当前'),
        btnSaveMinor: findButton(ctx.root, '存小版(+0.1)'),
        btnSaveMajor: findButton(ctx.root, '存正式(V+1)'),
        btnSaveVF: findButton(ctx.root, '存终版(VF)'),
        btnSaveDraft: findButton(ctx.root, '存测试草稿'),
        btnRenDraft: findButton(ctx.root, 'AE 试看小样'),
        btnRenHandoff: findButton(ctx.root, '交付同事/剪辑'),
        btnRenFilmDraft: findButton(ctx.root, '整片草稿'),
        btnRenReview: findButton(ctx.root, '整片审片'),
        btnRenFinal: findButton(ctx.root, '整片最终交付 (VF)')
    };
    const tabStatic = ctx.ui.tabMain.children.filter(function (c) { return c.type === 'statictext'; });
    ctx.ui.tabStatic = tabStatic;
    // 反馈已合并到底部 txtStatus，不再有顶部预留的 txtActionResult
    ctx.ui.txtActionResult = null;
    ctx.ui.txtStatus = tabStatic[tabStatic.length - 1];
    ctx.ui.txtCurDoc = ctx.ui.grpCurDoc.children.find(function (c) { return c.type === 'statictext'; });
    const rowBadge = ctx.ui.btnSetGlobal ? ctx.ui.btnSetGlobal.parent : null;
    ctx.ui.txtProjBadge = rowBadge ? rowBadge.children.find(function (c) { return c.type === 'statictext'; }) : null;
    const grpSaveStatics = ctx.ui.grpSave.children.filter(function (c) { return c.type === 'statictext'; });
    ctx.ui.txtNamePreview = grpSaveStatics[0];
    const tabView = findControl(ctx.root, function (c) { return c.type === 'tab' && c.text === '查看工程'; });
    const tabViewChildren = tabView ? tabView.children : [];
    const lstFiles = tabView ? tabView.children.find(function (c) { return c.type === 'listbox'; }) : null;
    const lstIdx = tabViewChildren.indexOf(lstFiles);
    const rowListStar = lstIdx >= 0 ? tabViewChildren.slice(lstIdx + 1).find(function (c) { return c.type === 'group' && c.children.some(function (x) { return x.type === 'dropdownlist'; }); }) : null;
    const rowListStarIdx = tabViewChildren.indexOf(rowListStar);
    const grpCurNote = findControl(ctx.root, function (c) { return c.type === 'panel' && String(c.text || '').indexOf('当前工程标记') === 0; });
    const rowCurNote = grpCurNote ? grpCurNote.children.find(function (c) { return c.type === 'group' && c.children.some(function (x) { return x.type === 'dropdownlist'; }); }) : null;
    ctx.ui.tabView = tabView;
    ctx.ui.grpCurNote = grpCurNote;
    ctx.ui.ddCurStar = rowCurNote ? rowCurNote.children.find(function (c) { return c.type === 'dropdownlist'; }) : null;
    ctx.ui.etCurNote = grpCurNote ? grpCurNote.children.find(function (c) { return c.type === 'edittext'; }) : null;
    ctx.ui.lstFiles = lstFiles;
    ctx.ui.ddListStar = rowListStar ? rowListStar.children.find(function (c) { return c.type === 'dropdownlist'; }) : null;
    ctx.ui.etListNote = rowListStarIdx >= 0 ? tabViewChildren.slice(rowListStarIdx + 1).find(function (c) { return c.type === 'edittext'; }) : null;
    ctx.ui.btnSaveCurNote = findButton(ctx.root, '存备忘');
    ctx.ui.btnSaveListNote = findButton(ctx.root, '保存标记与备注');
    check(ctx.ui.ddProj && ctx.ui.btnRefresh && ctx.ui.etModule && ctx.ui.etRenderName && ctx.ui.chkAutoGrab, 'core ui controls located');
    check(ctx.ui.txtStatus && ctx.ui.txtCurDoc && ctx.ui.txtNamePreview && ctx.ui.txtProjBadge, 'status controls located');
    check(ctx.ui.ddCurStar && ctx.ui.etCurNote && ctx.ui.lstFiles && ctx.ui.ddListStar && ctx.ui.etListNote && ctx.ui.btnSaveCurNote && ctx.ui.btnSaveListNote, 'note editor controls located');
    return ctx;
}

function findPendingTask(ctx, marker) {
    for (let i = ctx.tasks.length - 1; i >= 0; i--) {
        const t = ctx.tasks[i];
        if (t.cancelled || t.executed) continue;
        if (t.code.indexOf(marker) !== -1) return t;
    }
    return null;
}

function runPendingTick(ctx) {
    const t = findPendingTask(ctx, '__pstQnStatusTick');
    if (!t) throw new Error('no scheduled tick task pending');
    if (!t.repeat) t.executed = true;
    vm.runInContext(t.code, ctx.sandbox);
}

function runPendingWatchdog(ctx) {
    const t = findPendingTask(ctx, '__pstQnStatusWatchdog');
    if (!t) throw new Error('no scheduled watchdog task pending');
    if (!t.repeat) t.executed = true;
    vm.runInContext(t.code, ctx.sandbox);
}

function pendingProbeTasks(ctx) {
    const out = [];
    for (let i = 0; i < ctx.tasks.length; i++) {
        const t = ctx.tasks[i];
        if (t.cancelled || t.executed) continue;
        if (t.code.indexOf('__pstQnStatusProbe') !== -1) out.push(t);
    }
    return out;
}

function probeTagOf(task) {
    if (!task) return null;
    const m = /__pstQnStatusProbe\(\s*"[^"]*"\s*,\s*"([^"]+)"/.exec(String(task.code || ''));
    return m ? m[1] : null;
}

function findPendingPulse(ctx) {
    return findPendingTask(ctx, '__pstQnStatusPulse');
}

function runPendingPulse(ctx) {
    const t = findPendingPulse(ctx);
    if (!t) throw new Error('no scheduled pulse task pending');
    if (!t.repeat) t.executed = true;
    vm.runInContext(t.code, ctx.sandbox);
    return t;
}

function findPendingProbe(ctx, tagOrIndex) {
    const list = pendingProbeTasks(ctx);
    if (typeof tagOrIndex === 'number') return list[tagOrIndex] || null;
    if (typeof tagOrIndex === 'string') {
        for (let i = 0; i < list.length; i++) {
            if (probeTagOf(list[i]) === tagOrIndex) return list[i];
        }
        for (let i = 0; i < list.length; i++) {
            const tag = probeTagOf(list[i]);
            if (tag && tag.indexOf(tagOrIndex) === 0) return list[i];
        }
        for (let i = 0; i < list.length; i++) {
            if (list[i].code.indexOf(tagOrIndex) !== -1) return list[i];
        }
        return null;
    }
    return list[0] || null;
}

function runProbeTask(ctx, task) {
    if (!task) throw new Error('no scheduled probe task pending');
    task.executed = true;
    vm.runInContext(task.code, ctx.sandbox);
    return task;
}

function runPendingProbe(ctx, tagOrIndex) {
    return runProbeTask(ctx, findPendingProbe(ctx, tagOrIndex));
}

function runScheduledTask(ctx, task) {
    if (!task) throw new Error('no scheduled task provided');
    if (!task.repeat) task.executed = true;
    vm.runInContext(task.code, ctx.sandbox);
    return task;
}

// RC44 review4 测试辅助：按模拟时间推进 tick/watchdog/pulse/boot probe（健康会话）
function runHealthyTo(ctx, targetMs) {
    let tickAt = 2000;
    let wdAt = 5000;
    let pulseAt = 15000;
    const bootTimes = [3000, 8000, 15000, 30000, 60000];
    let bi = 0;
    while (true) {
        let next = Infinity;
        if (tickAt <= targetMs) next = Math.min(next, tickAt);
        if (wdAt <= targetMs) next = Math.min(next, wdAt);
        if (pulseAt <= targetMs) next = Math.min(next, pulseAt);
        if (bi < bootTimes.length && bootTimes[bi] <= targetMs) next = Math.min(next, bootTimes[bi]);
        if (!isFinite(next)) break;
        ctx.timeOffsetMs = next;
        if (tickAt === next) { runPendingTick(ctx); tickAt += 2000; }
        if (wdAt === next) { runPendingWatchdog(ctx); wdAt += 5000; }
        if (pulseAt === next) { runPendingPulse(ctx); pulseAt += 15000; }
        if (bi < bootTimes.length && bootTimes[bi] === next) { runPendingProbe(ctx, 'boot-'); bi += 1; }
    }
    ctx.timeOffsetMs = targetMs;
}

// 模拟宿主静默丢弃任务（不再回调、也不经过 cancelTask）：与真机启动/加载工程丢任务一致
function dropTaskSilently(task) {
    if (task) task.cancelled = true;
    return task;
}

// 模拟宿主一次性清空当前全部已挂任务（repeat + pending 一次性；不回调、不经过 cancelTask）
function clearAllHostTasks(ctx) {
    let n = 0;
    for (let i = 0; i < ctx.tasks.length; i++) {
        const t = ctx.tasks[i];
        if (!t.cancelled && !t.executed) {
            t.cancelled = true;
            n += 1;
        }
    }
    return n;
}

function countActiveMarker(ctx, marker) {
    let n = 0;
    for (let i = 0; i < ctx.tasks.length; i++) {
        const t = ctx.tasks[i];
        if (!t.cancelled && !t.executed && t.code.indexOf(marker) !== -1) n += 1;
    }
    return n;
}

function openDoc(ctx, filePath, compName) {
    ctx.app.project.file = new FakeFile(filePath);
    ctx.app.project.activeItem = new FakeCompItem(compName, 1920, 1080);
}

function setEdit(et, text) {
    et.text = text;
    if (typeof et.onChanging === 'function') et.onChanging();
    if (typeof et.onChange === 'function') et.onChange();
}

function clickCheckbox(chk, value) {
    chk.value = value;
    if (typeof chk.onClick === 'function') chk.onClick();
}

// Best-effort only: these fake statictext controls expose .graphics, but real ScriptUI
// statictext usually ignores graphics.foregroundColor unless drawn via custom onDraw.
// Status assertions below are primarily on explicit text prefixes (【已保存...】 etc.).
function feedbackText(ctx) { return ctx.ui.txtStatus.text || ''; }
function feedbackColor(ctx) { return ctx.ui.txtStatus.graphics ? ctx.ui.txtStatus.graphics.foregroundColor : null; }
function badgeText(ctx) { return ctx.ui.txtCurDoc.text || ''; }
function statusText(ctx) { return ctx.ui.txtStatus.text || ''; }
function sourceBadgeText(ctx) { return ctx.ui.txtProjBadge ? (ctx.ui.txtProjBadge.text || '') : ''; }

function colorIs(ctrl, rgb) {
    const c = ctrl.graphics && ctrl.graphics.foregroundColor;
    if (!c) return false;
    return String(c[0]) === String(rgb[0]) && String(c[1]) === String(rgb[1]) && String(c[2]) === String(rgb[2]);
}

const GREEN = [0.45, 0.95, 0.55];
const RED = [1.0, 0.45, 0.40];
const AMBER = [1.0, 0.78, 0.30];

function selectProjectByName(ctx, name) {
    const dd = ctx.ui.ddProj;
    let idx = -1;
    for (let i = 0; i < dd.items.length; i++) {
        if (dd.items[i].text === name) { idx = i; break; }
    }
    check(idx >= 0, 'project item not found: ' + name + ' in ' + JSON.stringify(dd.items.map(function (x) { return x.text; })));
    dd.selection = idx;
    if (typeof dd.onChange === 'function') dd.onChange();
}

function listFilesRec(dir, out) {
    out = out || [];
    if (!fs.existsSync(dir)) return out;
    for (const nm of fs.readdirSync(dir)) {
        const p = path.join(dir, nm);
        const st = fs.statSync(p);
        if (st.isDirectory()) listFilesRec(p, out);
        else out.push(p);
    }
    return out;
}

function ledgerOf(dir) {
    const p = path.join(dir, '.project_ledger.ndjson');
    if (!fs.existsSync(p)) return { exists: false, file: p, raw: '', lines: [], events: [] };
    const raw = fs.readFileSync(p, 'utf8');
    const lines = raw.split('\n').filter(s => s.trim());
    const events = lines.map(s => { try { return JSON.parse(s); } catch (e) { return null; } });
    return { exists: true, file: p, raw, lines, events };
}

function readNotesItems(projDir) {
    const p = path.join(projDir, '.project_notes.json');
    if (!fs.existsSync(p)) return { exists: false, raw: '', items: [] };
    const raw = fs.readFileSync(p, 'utf8');
    let items = [];
    try {
        const data = JSON.parse(raw);
        items = Array.isArray(data.items) ? data.items : [];
    } catch (e) {}
    return { exists: true, raw: raw, items: items };
}

function saveDialogHandler(opts) {
    opts = opts || {};
    return function (dlg, ctx2) {
        const title = dlg.title || '';
        if (title.indexOf('保存工程') === 0 || title.indexOf('输出命名') === 0) {
            const et = dialogNameInput(dlg);
            if (opts.onOpen) opts.onOpen(dlg, et, ctx2);
            if (!opts.keepName && opts.newName !== undefined) {
                et.text = opts.newName;
                if (typeof et.onChanging === 'function') et.onChanging();
            }
            if (opts.okText) clickDialogButton(dlg, opts.okText);
            else if (title.indexOf('保存工程') === 0) clickDialogButton(dlg, '保存');
            else clickDialogButton(dlg, '写入队列');
            if (opts.doubleOk) {
                const okTxt = opts.okText || (title.indexOf('保存工程') === 0 ? '保存' : '写入队列');
                clickDialogButton(dlg, okTxt);
            }
            if (opts.afterOk) opts.afterOk(dlg, et, ctx2);
        } else if (typeof opts.fallback === 'function') {
            opts.fallback(dlg, ctx2);
        } else {
            defaultDialogAction(dlg);
        }
    };
}

// ============================================================================
// Test 1: AE manual 工程名/渲染名, auto-follow, dialog initial/final, feedback,
//         doc/project switch isolation
// ============================================================================
function testAeManualNamesRefreshAndDialog() {
    const env = makeEnv('ae_manual');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;
    check(ui.txtCurDoc.preferredSize.height === 52, 'F1 badge fixed height fits 3 lines: ' + ui.txtCurDoc.preferredSize.height);
    check(ui.tabMain.children[0] === ui.grpSave, 'issue1: 保存与输出 tab 顶部无预留空白反馈区，工程保存紧跟标签栏');
    check(ui.tabStatic.length === 1 && ui.tabStatic[0] === ui.txtStatus, 'issue1: tabMain 仅保留底部统一反馈/状态栏: ' + ui.tabStatic.length);
    check(ui.txtStatus.preferredSize.height >= 48, 'issue1: txtStatus 固定高度可容纳多行反馈: ' + ui.txtStatus.preferredSize.height);
    check(feedbackText(ctx).indexOf('就绪') === 0, 'issue1: txtStatus 初始即显示非空就绪状态: ' + feedbackText(ctx));

    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf('原场景') !== -1, 'initial badge: ' + badgeText(ctx));
    check(ui.etModule.text === '原场景', 'initial module parsed: ' + ui.etModule.text);
    check(ui.etRenderName.text === '原场景', 'initial render auto-follow comp: ' + ui.etRenderName.text);
    check(ui.chkAutoGrab.value === true, 'autoGrab checked initially');
    check(colorIs(ui.txtCurDoc, GREEN), 'best-effort stub color only: saved badge green');

    // auto-follow comp while not manually edited
    ctx.app.project.activeItem = new FakeCompItem('合成B', 1920, 1080);
    ui.btnRefresh.onClick();
    check(ui.etRenderName.text === '合成B', 'auto-follow follows new comp on refresh: ' + ui.etRenderName.text);

    // manual edits: survive refresh/comp change; editing render unchecks autoGrab
    setEdit(ui.etModule, '客户A精修');
    setEdit(ui.etRenderName, '客户A输出');
    check(ui.chkAutoGrab.value === false, 'manual render edit unchecks autoGrab');
    ctx.app.project.activeItem = new FakeCompItem('合成C', 1920, 1080);
    ui.btnRefresh.onClick();
    check(ui.etModule.text === '客户A精修', 'manual module survives refresh: ' + ui.etModule.text);
    check(ui.etRenderName.text === '客户A输出', 'manual render survives refresh: ' + ui.etRenderName.text);
    check(ui.chkAutoGrab.value === false, 'autoGrab stays unchecked after refresh');

    // re-check autoGrab: follows active comp again
    clickCheckbox(ui.chkAutoGrab, true);
    check(ui.etRenderName.text === '合成C', 're-check autoGrab grabs comp: ' + ui.etRenderName.text);
    ctx.app.project.activeItem = new FakeCompItem('合成D', 1920, 1080);
    ui.btnRefresh.onClick();
    check(ui.etRenderName.text === '合成D', 'autoGrab follows next comp: ' + ui.etRenderName.text);

    // manual edit then 抓当前 still works (copies current comp name)
    setEdit(ui.etRenderName, '手工渲染');
    check(ui.chkAutoGrab.value === false, 'manual edit unchecks again');
    ctx.app.project.activeItem = new FakeCompItem('合成E', 1920, 1080);
    ui.btnGrabComp.onClick();
    check(ui.etRenderName.text === '合成E', '抓当前 copies active comp: ' + ui.etRenderName.text);
    ui.btnRefresh.onClick();
    check(ui.etRenderName.text === '合成E', 'grabbed name persists refresh: ' + ui.etRenderName.text);
    setEdit(ui.etRenderName, '客户A输出');

    // save major: dialog initial = manual module; final filename uses dialog value
    let saveDialogInit = null;
    let saveDialogTitle = null;
    ctx.onDialog = saveDialogHandler({
        onOpen: function (dlg, et) { saveDialogInit = et.text; saveDialogTitle = dlg.title; },
        newName: '最终场景名',
        doubleOk: true
    });
    ui.btnSaveMajor.onClick();
    check(saveDialogInit === '客户A精修', 'save dialog initial manual module: ' + saveDialogInit);
    check(saveDialogTitle && saveDialogTitle.indexOf('正式版') !== -1, 'save dialog title: ' + saveDialogTitle);
    const expectedMajor = path.join(srcDir, 'KHXM_AE_最终场景名_V01_张三.aep');
    check(fs.existsSync(expectedMajor), 'final dialog name used for saved file: ' + expectedMajor);
    check(ctx.saveCalls.length === 1, 'double OK saves once: ' + ctx.saveCalls.length);
    check(ui.etModule.text === '最终场景名', 'panel module synced to final dialog name: ' + ui.etModule.text);
    check(ui.etRenderName.text === '客户A输出', 'manual render preserved after save: ' + ui.etRenderName.text);
    check(ui.chkAutoGrab.value === false, 'autoGrab still unchecked after save');
    const fb1 = feedbackText(ctx);
    check(fb1.indexOf('【已保存工程 · 正式版 (V+1)】') === 0 && fb1.indexOf('KHXM_AE_最终场景名_V01_张三.aep') !== -1, 'save feedback prefix/filename: ' + fb1);
    check(fb1.indexOf('03_AE合成工程\\01_主工程文件') !== -1, 'save feedback dir: ' + fb1);
    check(/\d{2}:\d{2}:\d{2}/.test(fb1), 'save feedback time: ' + fb1);
    check(colorIs(ui.txtStatus, GREEN), 'best-effort stub color only: save feedback success green');
    check(statusText(ctx) === fb1 && fb1.indexOf('KHXM_AE_最终场景名_V01_张三.aep') !== -1, 'status unified with save feedback: ' + statusText(ctx));
    check(ui.btnSaveMajor.enabled === true && ui.btnSaveMinor.enabled === true, 'buttons re-enabled after save');
    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf('KHXM_AE_最终场景名_V01_张三.aep') !== -1, 'badge updated after save: ' + badgeText(ctx));

    // feedback and saved name survive ordinary refresh
    ui.btnRefresh.onClick();
    check(feedbackText(ctx).indexOf('已保存工程') !== -1 && feedbackText(ctx).indexOf('KHXM_AE_最终场景名_V01_张三.aep') !== -1, 'feedback persists refresh: ' + feedbackText(ctx));
    check(ui.etModule.text === '最终场景名', 'saved final name survives refresh: ' + ui.etModule.text);
    check(ui.etRenderName.text === '客户A输出', 'manual render survives refresh post-save: ' + ui.etRenderName.text);
    check(badgeText(ctx).indexOf('已保存 · V01') !== -1 && badgeText(ctx).indexOf('KHXM_AE_最终场景名_V01_张三.aep') !== -1, 'badge survives refresh: ' + badgeText(ctx));

    // render action: dialog initial = manual render name; final render name syncs field
    let renderDialogInit = null;
    let renderDialogTitle = null;
    ctx.onDialog = saveDialogHandler({
        onOpen: function (dlg, et) { renderDialogInit = et.text; renderDialogTitle = dlg.title; },
        newName: '渲染名X',
        doubleOk: true,
        okText: '写入队列'
    });
    ui.btnRenDraft.onClick();
    check(renderDialogInit === '客户A输出', 'render dialog initial manual render: ' + renderDialogInit);
    check(renderDialogTitle && renderDialogTitle.indexOf('输出命名') === 0, 'render dialog title: ' + renderDialogTitle);
    check(ctx.renderQueue.length === 1, 'render queue item added once: ' + ctx.renderQueue.length);
    check(ui.etRenderName.text === '渲染名X', 'panel render synced to final render name: ' + ui.etRenderName.text);
    check(ui.chkAutoGrab.value === false, 'render dialog final name leaves autoGrab unchecked');
    const expectedRenderName = 'KHXM_渲染名X_' + TODAY + '_01_1080p.mp4';
    const fb2 = feedbackText(ctx);
    check(fb2.indexOf('【已加入渲染队列】') === 0 && fb2.indexOf(expectedRenderName) !== -1, 'render feedback prefix/filename: ' + fb2);
    check(fb2.indexOf('03_AE合成工程\\06_AE渲染输出\\01_测试小样') !== -1, 'render feedback dir: ' + fb2);
    check(/\d{2}:\d{2}:\d{2}/.test(fb2), 'render feedback time: ' + fb2);
    check(colorIs(ui.txtStatus, GREEN), 'best-effort stub color only: render feedback success green');
    check(statusText(ctx) === fb2 && statusText(ctx).indexOf('已加入渲染队列') !== -1 && statusText(ctx).indexOf(expectedRenderName) !== -1, 'render status: ' + statusText(ctx));
    check(ctx.renderQueue[0].om._file && ctx.renderQueue[0].om._file.fsName.indexOf(expectedRenderName) !== -1, 'render output path set: ' + (ctx.renderQueue[0].om._file && ctx.renderQueue[0].om._file.fsName));
    check(ui.btnRenDraft.enabled === true, 'render button re-enabled');
    ui.btnRefresh.onClick();
    check(ui.etRenderName.text === '渲染名X', 'render final name survives refresh: ' + ui.etRenderName.text);

    // switch document with refresh: old doc's manual names must not leak
    const newAep = writeBytes(path.join(srcDir, 'KHXM_AE_新场景_V03_张三.aep'));
    openDoc(ctx, newAep, '新场景合成');
    ui.btnRefresh.onClick();
    check(ui.etModule.text === '新场景', 'doc switch resets module to parsed: ' + ui.etModule.text);
    check(ui.etRenderName.text === '', 'doc switch clears old manual render: ' + ui.etRenderName.text);
    check(feedbackText(ctx).indexOf('已保存工程') === -1 && feedbackText(ctx).indexOf('已加入渲染队列') === -1 && feedbackText(ctx).indexOf('就绪：') === 0, 'feedback cleared on doc switch (falls back to base status): ' + feedbackText(ctx));
    check(badgeText(ctx).indexOf('【已保存 · V03】') === 0 && badgeText(ctx).indexOf('KHXM_AE_新场景_V03_张三.aep') !== -1, 'badge after doc switch: ' + badgeText(ctx));

    // switch doc without pressing refresh: save action resolves parsed name itself
    const directAep = writeBytes(path.join(srcDir, 'KHXM_AE_直接切_V04_张三.aep'));
    setEdit(ui.etModule, '旧手填');
    setEdit(ui.etRenderName, '旧渲染');
    openDoc(ctx, directAep, '直接切合成');
    let directInit = null;
    let directDialogCountBefore = ctx.dialogLog.length;
    ctx.onDialog = function (dlg) {
        directInit = dialogNameInput(dlg).text;
        clickDialogButton(dlg, '取消');
    };
    ui.btnSaveMajor.onClick();
    check(directInit === '直接切', 'direct switch save dialog initial parsed: ' + directInit);
    check(ctx.dialogLog.length === directDialogCountBefore + 1, 'direct switch dialog opened once');
    check(ui.etModule.text === '直接切', 'direct switch module reset: ' + ui.etModule.text);
    check(ui.etRenderName.text === '', 'direct switch render cleared: ' + ui.etRenderName.text);
    check(!fs.existsSync(path.join(srcDir, 'KHXM_AE_旧手填_V05_张三.aep')), 'cancelled dialog creates no file');
    check(badgeText(ctx).indexOf('【已保存 · V04】') === 0 && badgeText(ctx).indexOf('KHXM_AE_直接切_V04_张三.aep') !== -1, 'badge after direct switch: ' + badgeText(ctx));

    // project dropdown switch resets manual fields (old project's manual names do not leak)
    setEdit(ui.etModule, '手工A');
    setEdit(ui.etRenderName, '手工A渲染');
    check(ui.chkAutoGrab.value === false, 'manual edit autoGrab off before project switch');
    selectProjectByName(ctx, 'P002_20261219_客户B_项目');
    check(ui.etPrefix.text === 'KHXB', 'project switch prefix updated: ' + ui.etPrefix.text);
    check(ui.etModule.text === '直接切', 'project switch resets module to parsed: ' + ui.etModule.text);
    check(ui.etRenderName.text === '', 'project switch clears old project manual render: ' + ui.etRenderName.text);
    check(ui.chkAutoGrab.value === false, 'autoGrab unchanged by project switch');
}

// ============================================================================
// Test 2: AE recent-save confirmation (cancel / confirm / cooldown) + double-click
// ============================================================================
function testAeRecentSaveConfirmAndDoubleClick() {
    const env = makeEnv('ae_recent');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;

    // First save: normal major -> V02 (because V01 exists)
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const first = path.join(srcDir, 'KHXM_AE_原场景_V02_张三.aep');
    check(fs.existsSync(first), 'first save file created: ' + first);
    check(feedbackText(ctx).indexOf('已保存工程') !== -1 && feedbackText(ctx).indexOf('KHXM_AE_原场景_V02_张三.aep') !== -1, 'first save feedback: ' + feedbackText(ctx));
    const dialogsAfterFirst = ctx.dialogLog.length;

    // Second click within 60s: confirmation; cancel means no dialog/no new file
    ctx.confirms.length = 0;
    ctx.confirmDefault = false;
    let dialogOpenedOnCancel = false;
    ctx.onDialog = function (dlg) { dialogOpenedOnCancel = true; defaultDialogAction(dlg); };
    ui.btnSaveMajor.onClick();
    check(ctx.confirms.length === 1, 'recent confirm shown: ' + ctx.confirms.length);
    const q = ctx.confirms[0];
    check(q.indexOf('刚才已保存为') !== -1 && q.indexOf('KHXM_AE_原场景_V02_张三.aep') !== -1, 'confirm lists last saved: ' + q);
    check(q.indexOf('再次保存会生成') !== -1 && q.indexOf('KHXM_AE_原场景_V03_张三.aep') !== -1, 'confirm lists predicted target: ' + q);
    check(q.indexOf('取消') !== -1, 'confirm mentions cancel');
    check(!dialogOpenedOnCancel && ctx.dialogLog.length === dialogsAfterFirst, 'cancel does not open naming dialog');
    const third = path.join(srcDir, 'KHXM_AE_原场景_V03_张三.aep');
    check(!fs.existsSync(third), 'cancel creates no V03 file');
    check(feedbackText(ctx).indexOf('【提示】已取消再次保存') === 0 && feedbackText(ctx).indexOf('KHXM_AE_原场景_V02_张三.aep') !== -1, 'cancel feedback: ' + feedbackText(ctx));
    check(ui.btnSaveMajor.enabled === true && ui.btnSaveMinor.enabled === true, 'buttons re-enabled after cancel');

    // Third click within 60s: confirm proceeds to naming dialog and creates V03
    ctx.confirmDefault = true;
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    check(ctx.confirms.length === 2, 'confirm asked again');
    check(fs.existsSync(third), 'confirmed second save creates V03: ' + third);
    check(ctx.dialogLog.length === dialogsAfterFirst + 1, 'confirmed save opened dialog once');
    check(feedbackText(ctx).indexOf('KHXM_AE_原场景_V03_张三.aep') !== -1, 'second success feedback: ' + feedbackText(ctx));

    // After cooldown (>60s) consecutive save is not blocked
    ctx.timeOffsetMs += 61000;
    const confirmsBeforeCooldown = ctx.confirms.length;
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const fourth = path.join(srcDir, 'KHXM_AE_原场景_V04_张三.aep');
    check(ctx.confirms.length === confirmsBeforeCooldown, 'no recent confirm after cooldown');
    check(fs.existsSync(fourth), 'post-cooldown save creates V04: ' + fourth);

    // Double-click dialog OK and clicks while busy: only one save/dialog
    const env2 = makeEnv('ae_dbl');
    const srcDir2 = path.join(env2.proj, '03_AE合成工程', '01_主工程文件');
    const initial2 = writeBytes(path.join(srcDir2, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx2 = createAeContext(env2, initial2, '原场景');
    const ui2 = ctx2.ui;
    let busyDuringDialog = null;
    let enabledDuringDialog = null;
    let dialogCountDuring = null;
    ctx2.onDialog = saveDialogHandler({
        onOpen: function (dlg, et, c) {
            busyDuringDialog = c.ui.btnSaveMajor.enabled;
            enabledDuringDialog = c.ui.btnSaveMinor.enabled;
            // user clicks save again while the naming dialog is still open
            c.ui.btnSaveMajor.onClick();
            c.ui.btnSaveMinor.onClick();
            dialogCountDuring = c.dialogLog.length;
        },
        doubleOk: true,
        afterOk: function (dlg, et, c) {
            // click save once more right after dialog close but before outer save returns
            c.ui.btnSaveMajor.onClick();
        }
    });
    ui2.btnSaveMajor.onClick();
    check(busyDuringDialog === false && enabledDuringDialog === false, 'save buttons disabled while dialog open');
    check(dialogCountDuring === 1, 'no second dialog while busy: ' + dialogCountDuring);
    check(ctx2.dialogLog.length === 1, 'dialog opened exactly once: ' + ctx2.dialogLog.length);
    check(ctx2.dialogLog[0].__closeCalls === 1, 'double-click OK closes once: ' + ctx2.dialogLog[0].__closeCalls);
    check(ctx2.saveCalls.length === 1, 'double-click/busy saves once: ' + ctx2.saveCalls.length);
    const saved2 = path.join(srcDir2, 'KHXM_AE_原场景_V02_张三.aep');
    check(fs.existsSync(saved2), 'double-click save file created: ' + saved2);
    check(ui2.btnSaveMajor.enabled === true && ui2.btnSaveMinor.enabled === true, 'buttons enabled after double-click save');
    check(badgeText(ctx2).indexOf('已保存 · V02') !== -1, 'badge after save shows V02: ' + badgeText(ctx2));
}

// ============================================================================
// Test 3: AE badge states (V01/minor/VF/draft/unsaved/external)
// ============================================================================
function testAeBadgeStates() {
    const env = makeEnv('ae_badge');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;

    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf('KHXM_AE_原场景_V01_张三.aep') !== -1, 'badge V01: ' + badgeText(ctx));
    check(colorIs(ui.txtCurDoc, GREEN), 'best-effort stub color only: badge V01 green');

    // minor save -> V01_01
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMinor.onClick();
    const minor1 = path.join(srcDir, 'KHXM_AE_原场景_V01_01_张三.aep');
    check(fs.existsSync(minor1), 'minor V01_01 file created: ' + minor1);
    check(badgeText(ctx).indexOf('已保存 · V01_01') !== -1 && badgeText(ctx).indexOf('KHXM_AE_原场景_V01_01_张三.aep') !== -1, 'badge V01_01: ' + badgeText(ctx));
    check(feedbackText(ctx).indexOf('小版本') !== -1 && feedbackText(ctx).indexOf('KHXM_AE_原场景_V01_01_张三.aep') !== -1, 'minor feedback: ' + feedbackText(ctx));

    // minor save again after cooldown -> V01_02
    ctx.timeOffsetMs += 61000;
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMinor.onClick();
    const minor2 = path.join(srcDir, 'KHXM_AE_原场景_V01_02_张三.aep');
    check(fs.existsSync(minor2), 'minor V01_02 file created: ' + minor2);
    check(badgeText(ctx).indexOf('已保存 · V01_02') !== -1 && badgeText(ctx).indexOf('KHXM_AE_原场景_V01_02_张三.aep') !== -1, 'badge V01_02: ' + badgeText(ctx));

    // VF save
    ctx.timeOffsetMs += 61000;
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveVF.onClick();
    const vfFile = path.join(srcDir, 'KHXM_AE_原场景_VF_张三.aep');
    check(fs.existsSync(vfFile), 'VF file created: ' + vfFile);
    check(badgeText(ctx).indexOf('已保存 · VF') !== -1 && badgeText(ctx).indexOf('KHXM_AE_原场景_VF_张三.aep') !== -1, 'badge VF: ' + badgeText(ctx));
    check(feedbackText(ctx).indexOf('最终版 (VF)') !== -1 && feedbackText(ctx).indexOf(vfFile.split(path.sep).pop()) !== -1, 'VF feedback: ' + feedbackText(ctx));

    // Draft save with manual names preserved
    ctx.timeOffsetMs += 61000;
    setEdit(ui.etModule, '草稿场景');
    setEdit(ui.etRenderName, '草稿渲染');
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveDraft.onClick();
    const draftDir = path.join(srcDir, '00_测试草稿');
    const draftFiles = fs.existsSync(draftDir) ? fs.readdirSync(draftDir).filter(function (f) {
        return f.indexOf('草稿场景_' + TODAY + '_') === 0 && /\.aep$/i.test(f);
    }) : [];
    check(draftFiles.length === 1, 'draft file created: ' + JSON.stringify(draftFiles));
    const draftName = draftFiles[0];
    check(badgeText(ctx).indexOf('【已保存 · 测试草稿】') === 0 && badgeText(ctx).indexOf(draftName) !== -1, 'badge draft: ' + badgeText(ctx));
    check(feedbackText(ctx).indexOf('【已保存工程 · 测试草稿】') === 0 && feedbackText(ctx).indexOf(draftName) !== -1, 'draft feedback: ' + feedbackText(ctx));
    check(feedbackText(ctx).indexOf('03_AE合成工程\\01_主工程文件\\00_测试草稿') !== -1, 'draft feedback dir: ' + feedbackText(ctx));
    check(ui.etModule.text === '草稿场景', 'draft module preserved: ' + ui.etModule.text);
    check(ui.etRenderName.text === '草稿渲染', 'draft manual render preserved: ' + ui.etRenderName.text);
    ui.btnRefresh.onClick();
    check(ui.etModule.text === '草稿场景' && ui.etRenderName.text === '草稿渲染', 'draft names survive refresh');
    check(badgeText(ctx).indexOf('已保存 · 测试草稿') !== -1, 'draft badge survives refresh: ' + badgeText(ctx));

    // Unsaved new project
    ctx.app.project.file = null;
    ctx.app.project.activeItem = new FakeCompItem('未保存合成', 1920, 1080);
    ui.btnRefresh.onClick();
    check(badgeText(ctx).indexOf('【未保存】') === 0 && badgeText(ctx).indexOf('尚未保存的新工程') !== -1, 'unsaved badge: ' + badgeText(ctx));
    check(badgeText(ctx).indexOf('P001_20261219_客户A_项目') !== -1, 'unsaved badge shows selected project: ' + badgeText(ctx));
    check(colorIs(ui.txtCurDoc, AMBER), 'best-effort stub color only: unsaved badge amber');
    check(ui.etModule.text === '主合成', 'unsaved module default: ' + ui.etModule.text);
    check(ui.etModule.text !== '草稿场景' && ui.etRenderName.text !== '草稿渲染', 'old manual names do not leak to unsaved doc');
    check(feedbackText(ctx).indexOf('已保存工程') === -1 && feedbackText(ctx).indexOf('就绪：') === 0, 'feedback cleared switching to unsaved doc (base status shown): ' + feedbackText(ctx));

    // External file (outside any managed project)
    const external = writeBytes(path.join(env.base, 'external', '随便工程.aep'));
    openDoc(ctx, external, '外部合成');
    ui.btnRefresh.onClick();
    check(badgeText(ctx).indexOf('【不属于受管项目】') === 0 && badgeText(ctx).indexOf('随便工程.aep') !== -1, 'external badge: ' + badgeText(ctx));
    check(colorIs(ui.txtCurDoc, RED), 'best-effort stub color only: external badge red');
    check(feedbackText(ctx).indexOf('已保存工程') === -1 && feedbackText(ctx).indexOf('就绪：') === 0, 'feedback cleared switching to external doc (base status shown): ' + feedbackText(ctx));
}

// ============================================================================
// Test 4: AE save/render failure feedback, fallback warning, note migration
// ============================================================================
function testAeFailureAndNotes() {
    const env = makeEnv('ae_fail');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;

    // Save throws -> clear error, never success styling/text
    ctx.saveFail = new Error('disk full');
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const fb1 = feedbackText(ctx);
    check(fb1.indexOf('【保存失败】') === 0 && fb1.indexOf('disk full') !== -1, 'save failure feedback: ' + fb1);
    check(fb1.indexOf('已保存') === -1, 'save failure feedback has no success: ' + fb1);
    check(colorIs(ui.txtStatus, RED), 'best-effort stub color only: save failure feedback red');
    check(statusText(ctx).indexOf('已保存') === -1, 'save failure status not success: ' + statusText(ctx));
    check(ui.btnSaveMajor.enabled === true && ui.btnSaveMinor.enabled === true, 'buttons re-enabled after failure');
    check(ctx.alerts.some(function (a) { return a.indexOf('保存失败') !== -1; }), 'save failure alert shown');
    check(!fs.existsSync(path.join(srcDir, 'KHXM_AE_原场景_V02_张三.aep')), 'failure creates no file');

    // Save reports success but target file missing -> failure, no lastSaveInfo
    ctx.saveFail = null;
    ctx.saveSkipWrite = true;
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const fb2 = feedbackText(ctx);
    check(fb2.indexOf('【保存失败】') === 0 && fb2.indexOf('未找到目标文件') !== -1, 'missing target failure feedback: ' + fb2);
    check(colorIs(ui.txtStatus, RED), 'best-effort stub color only: missing target feedback red');
    check(statusText(ctx).indexOf('已保存') === -1, 'missing target status not success: ' + statusText(ctx));
    check(ui.btnSaveMajor.enabled === true, 'buttons re-enabled after missing target failure');
    ctx.saveSkipWrite = false;

    // Render queue failure -> clear output failure
    ctx.renderAddFail = true;
    ctx.onDialog = saveDialogHandler({});
    ui.btnRenDraft.onClick();
    const fb3 = feedbackText(ctx);
    check(fb3.indexOf('【输出失败】') === 0 && fb3.indexOf('render queue add failed') !== -1, 'render failure feedback: ' + fb3);
    check(fb3.indexOf('已加入渲染队列') === -1 && fb3.indexOf('已写入') === -1, 'render failure no success: ' + fb3);
    check(colorIs(ui.txtStatus, RED), 'best-effort stub color only: render failure feedback red');
    check(statusText(ctx).indexOf('已加入渲染队列') === -1 && statusText(ctx).indexOf('已写入') === -1, 'render failure status not success: ' + statusText(ctx));
    check(ctx.alerts.some(function (a) { return a.indexOf('输出失败') !== -1; }), 'render failure alert shown');
    check(ctx.renderQueue.length === 0, 'render failure adds no queue item');
    check(ui.btnRenDraft.enabled === true, 'render button re-enabled after failure');
    ctx.renderAddFail = false;

    // Failure did not register recent-save state: next save opens dialog without confirm
    const confirmCountBefore = ctx.confirms.length;

    // Note migration on successful save with final dialog name
    const grpCurNote = findControl(ui.tabMain, function (c) {
        return c.type === 'panel' && String(c.text || '').indexOf('当前工程标记与备忘') === 0;
    });
    check(grpCurNote, 'current note panel located');
    const ddCurStar = findControl(grpCurNote, function (c) { return c.type === 'dropdownlist'; });
    check(ddCurStar, 'current note star dropdown located');
    ddCurStar.selection = 1; // ★主工程
    const etCurNote = findControl(grpCurNote, function (c) { return c.type === 'edittext'; });
    check(etCurNote, 'current note edit located');
    etCurNote.text = '重点备注';
    let noteDialogInit = null;
    ctx.onDialog = saveDialogHandler({
        onOpen: function (dlg, et) { noteDialogInit = et.text; },
        newName: '备注场景'
    });
    ui.btnSaveMajor.onClick();
    check(ctx.confirms.length === confirmCountBefore, 'no recent confirm after failed saves');
    check(noteDialogInit === '原场景', 'save dialog initial before note save: ' + noteDialogInit);
    const noteFile = path.join(srcDir, 'KHXM_AE_备注场景_V01_张三.aep');
    check(fs.existsSync(noteFile), 'note save file created: ' + noteFile);
    check(colorIs(ui.txtStatus, GREEN), 'best-effort stub color only: note save feedback green');
    check(feedbackText(ctx).indexOf('KHXM_AE_备注场景_V01_张三.aep') !== -1, 'note save feedback filename: ' + feedbackText(ctx));
    check(statusText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】KHXM_AE_备注场景_V01_张三.aep') === 0, 'note save status unified feedback: ' + statusText(ctx));
    const notesPath = path.join(env.proj, '.project_notes.json');
    check(fs.existsSync(notesPath), 'notes file written');
    const notesData = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
    const matched = (notesData.items || []).filter(function (it) {
        return String(it.relPath).replace(/\//g, '\\').indexOf('KHXM_AE_备注场景_V01_张三.aep') !== -1;
    });
    check(matched.length === 1 && matched[0].star === 'main' && matched[0].note === '重点备注', 'note migrated: ' + JSON.stringify(matched));
    const memoPath = path.join(env.proj, '工程备忘.txt');
    check(fs.existsSync(memoPath) && fs.readFileSync(memoPath, 'utf8').indexOf('KHXM_AE_备注场景_V01_张三.aep') !== -1, 'human memo file synced');
    check(badgeText(ctx).indexOf('已保存 · V01') !== -1 && badgeText(ctx).indexOf('KHXM_AE_备注场景_V01_张三.aep') !== -1, 'badge after note save: ' + badgeText(ctx));

    // Render success path (with manual name) is covered in test 1; here fallback warn path
    ctx.renderSetSettingsFail = true;
    ctx.renderFileAssignFail = true;
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    const fb4 = feedbackText(ctx);
    check(fb4.indexOf('【警告】未能直接写入渲染队列') === 0, 'fallback warn feedback: ' + fb4);
    check(colorIs(ui.txtStatus, AMBER), 'best-effort stub color only: fallback warn amber');
    check(fb4.indexOf('KHXM_') !== -1 && fb4.indexOf('03_AE合成工程\\06_AE渲染输出\\01_测试小样') !== -1, 'fallback contains final filename and dir: ' + fb4);
    check(fb4.indexOf('剪贴板') !== -1, 'fallback mentions clipboard: ' + fb4);
    check(ctx.alerts.some(function (a) { return a.indexOf('剪贴板') !== -1; }), 'fallback alert shown');
    check(ctx.systemCalls.length >= 1, 'clipboard system call executed');
}

// ============================================================================
// Test 5: F2 text-only statuses without .graphics (real ScriptUI statictext),
//         O1 literal-% filename in AE URI decoding + normal space filename
// ============================================================================
function testAeTextOnlyStatusAndPercentFilename() {
    const env = makeEnv('ae_text_pct');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const pctName = 'KHXM_AE_百分百_100%完成_V01_张三.aep';
    const pctFile = writeBytes(path.join(srcDir, pctName));
    const ctx = createAeContext(env, pctFile, '百分百合成');
    const ui = ctx.ui;

    // Real ScriptUI statictext usually has no writable graphics; text prefix must carry status alone.
    ui.txtCurDoc.graphics = null;
    ui.txtStatus.graphics = null;
    ui.btnRefresh.onClick();
    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf(pctName) !== -1, 'O1 percent filename badge text: ' + badgeText(ctx));
    check(ui.etModule.text === '百分百_100%完成', 'O1 percent filename parsed module: ' + ui.etModule.text);

    ctx.saveFail = new Error('disk full');
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    check(feedbackText(ctx).indexOf('【保存失败】') === 0 && feedbackText(ctx).indexOf('disk full') !== -1, 'F2 text-only save failure prefix: ' + feedbackText(ctx));
    check(ui.btnSaveMajor.enabled === true && ui.btnSaveMinor.enabled === true, 'buttons re-enabled after text-only failure');

    ctx.saveFail = null;
    ctx.onDialog = saveDialogHandler({ newName: '百分百场景' });
    ui.btnSaveMajor.onClick();
    const savedPct = path.join(srcDir, 'KHXM_AE_百分百场景_V01_张三.aep');
    check(fs.existsSync(savedPct), 'save after percent filename creates V01 for new module: ' + savedPct);
    check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】') === 0 && feedbackText(ctx).indexOf('KHXM_AE_百分百场景_V01_张三.aep') !== -1, 'F2 text-only save success prefix: ' + feedbackText(ctx));
    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf('KHXM_AE_百分百场景_V01_张三.aep') !== -1, 'F2 text-only badge after save: ' + badgeText(ctx));

    // fallback render warning prefix works without .graphics
    ctx.renderSetSettingsFail = true;
    ctx.renderFileAssignFail = true;
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    check(feedbackText(ctx).indexOf('【警告】未能直接写入渲染队列') === 0 && feedbackText(ctx).indexOf('剪贴板') !== -1, 'F2 text-only render warning prefix: ' + feedbackText(ctx));

    // normal Chinese + space filename still decodes/parses as before
    const spaceName = 'KHXM_AE_带 空格_V01_张三.aep';
    const spaceFile = writeBytes(path.join(srcDir, spaceName));
    openDoc(ctx, spaceFile, '空格合成');
    ui.btnRefresh.onClick();
    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf(spaceName) !== -1, 'space filename badge: ' + badgeText(ctx));
    check(ui.etModule.text === '带 空格', 'space filename parsed module: ' + ui.etModule.text);
}


// ============================================================================
// Test 6: 命名双模式 —— 配置缺省默认简洁：工程保存闭环 / 同日递增不覆盖 /
//         跨天重置 / 目录隔离 / 手动内容 / 前缀与标准部件剥离 / 旧 _V01 兼容 /
//         产出简洁命名与序号
// ============================================================================
function testAeNamingDefaultSimpleMode() {
    const env = makeEnv('ae_name_simple');
    setNamingConfig(env, undefined, undefined); // 两开关缺省 -> 均按简洁
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const draftDir = path.join(srcDir, '00_测试草稿');
    const renderDir = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '01_测试小样');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'), 'OLD-STANDARD');
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;
    const now = new RealDate();
    const mmdd = todayMmddOf(now);
    const tomorrow = new RealDate(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    const tomorrowMmdd = todayMmddOf(tomorrow);

    // 初始：配置缺省 -> 简洁预览；旧标准文件仍可解析，徽标仍识别 V01，不被误判为简洁。
    check(ui.etModule.text === '原场景', '缺省简洁模式下旧标准文件模块解析: ' + ui.etModule.text);
    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf('KHXM_AE_原场景_V01_张三.aep') !== -1, '旧标准文件徽标保持 V01: ' + badgeText(ctx));
    check(ui.txtNamePreview.text.indexOf('下次保存（简洁命名）：') === 0, '缺省简洁预览提示: ' + ui.txtNamePreview.text);
    check(ui.txtNamePreview.text.indexOf('原场景_' + mmdd + '.aep') !== -1, '缺省简洁预览文件名: ' + ui.txtNamePreview.text);
    check(ui.txtNamePreview.text.indexOf('KHXM_') === -1 && ui.txtNamePreview.text.indexOf('_V01') === -1, '简洁预览不带前缀/版本: ' + ui.txtNamePreview.text);

    // 手动填写工程名（内容名）：预览即时更新，不带前缀/类型标记/版本/署名。
    setEdit(ui.etModule, '基地边缘测试');
    check(ui.txtNamePreview.text.indexOf('基地边缘测试_' + mmdd + '.aep') !== -1, '编辑内容名后预览更新: ' + ui.txtNamePreview.text);

    // 第一次保存：对话框默认带入可编辑内容名；提示/预览为简洁名；落盘 内容名_MMDD.aep。
    let saveMeta = {};
    ctx.onDialog = saveDialogHandler({
        onOpen: function (dlg, et) {
            saveMeta = { title: dlg.title || '', initial: et.text, text: dialogTextContent(dlg) };
        }
    });
    ui.btnSaveMajor.onClick();
    const simple1 = path.join(srcDir, '基地边缘测试_' + mmdd + '.aep');
    check(saveMeta.title.indexOf('保存工程 · 正式版 (V+1)') === 0, '保存对话框标题: ' + saveMeta.title);
    check(saveMeta.initial === '基地边缘测试', '保存对话框默认带入内容名: ' + saveMeta.initial);
    check(saveMeta.text.indexOf('文件名：基地边缘测试_' + mmdd + '.aep') !== -1, '对话框预览简洁文件名: ' + saveMeta.text);
    check(saveMeta.text.indexOf('简洁命名：内容名_MMDD') !== -1, '对话框简洁命名提示: ' + saveMeta.text);
    check(saveMeta.text.indexOf('版本号由保存按钮自动计算') === -1, '简洁模式不显示标准版本提示');
    check(fs.existsSync(simple1), '简洁工程文件已创建: ' + simple1);
    check(fs.readFileSync(simple1, 'utf8') === 'fake-aep', '简洁工程文件内容由保存写入');
    check(fs.readFileSync(initialAep, 'utf8') === 'OLD-STANDARD', '原有标准文件未被改写');
    check(ui.etModule.text === '基地边缘测试', '保存后字段同步为内容名: ' + ui.etModule.text);
    check(badgeText(ctx).indexOf('【已保存 · 简洁】') === 0 && badgeText(ctx).indexOf('基地边缘测试_' + mmdd + '.aep') !== -1, '简洁工程徽标: ' + badgeText(ctx));
    check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】') === 0 && feedbackText(ctx).indexOf('基地边缘测试_' + mmdd + '.aep') !== -1, '简洁保存反馈: ' + feedbackText(ctx));
    check(feedbackText(ctx).indexOf('03_AE合成工程\\01_主工程文件') !== -1, '简洁保存反馈目录: ' + feedbackText(ctx));
    check(statusText(ctx).indexOf('基地边缘测试_' + mmdd + '.aep') !== -1, '简洁保存状态栏: ' + statusText(ctx));

    // 第二次保存（60 秒内确认）：预测并生成 _2，不覆盖第一次文件。
    ctx.confirms.length = 0;
    ctx.confirmDefault = true;
    const firstBytes = fs.readFileSync(simple1, 'utf8');
    let saveMeta2 = {};
    ctx.onDialog = saveDialogHandler({
        onOpen: function (dlg, et) {
            saveMeta2 = { initial: et.text, text: dialogTextContent(dlg) };
        }
    });
    ui.btnSaveMajor.onClick();
    const simple2 = path.join(srcDir, '基地边缘测试_' + mmdd + '_2.aep');
    check(ctx.confirms.length === 1, '再次保存显示 60 秒确认: ' + ctx.confirms.length);
    check(ctx.confirms[0].indexOf('基地边缘测试_' + mmdd + '.aep') !== -1 && ctx.confirms[0].indexOf('基地边缘测试_' + mmdd + '_2.aep') !== -1, '确认提示列出上次/预测本次简洁名: ' + ctx.confirms[0]);
    check(saveMeta2.initial === '基地边缘测试', '第二次保存仍带入内容名: ' + saveMeta2.initial);
    check(saveMeta2.text.indexOf('文件名：基地边缘测试_' + mmdd + '_2.aep') !== -1, '第二次保存对话框预览 _2: ' + saveMeta2.text);
    check(fs.existsSync(simple2), '同日同内容递增 _2: ' + simple2);
    check(fs.readFileSync(simple1, 'utf8') === firstBytes, '第一次文件不被覆盖');
    check(badgeText(ctx).indexOf('基地边缘测试_' + mmdd + '_2.aep') !== -1, '徽标更新为 _2: ' + badgeText(ctx));

    // 跨天重置：预置当天同日文件作哨兵；模拟到第二天保存同内容 -> 从裸 MMDD 重新开始，不覆盖旧日文件。
    const crossToday = writeBytes(path.join(srcDir, '跨天内容_' + mmdd + '.aep'), 'TODAY-ONLY');
    ctx.timeOffsetMs = tomorrow.getTime() - now.getTime();
    setEdit(ui.etModule, '跨天内容');
    ctx.onDialog = saveDialogHandler({ newName: '跨天内容' });
    ui.btnSaveMajor.onClick();
    const crossTomorrow = path.join(srcDir, '跨天内容_' + tomorrowMmdd + '.aep');
    check(fs.existsSync(crossTomorrow), '跨天保存使用新 MMDD 裸日期: ' + crossTomorrow);
    check(fs.readFileSync(crossToday, 'utf8') === 'TODAY-ONLY', '跨天保存不覆盖前一天文件');
    check(badgeText(ctx).indexOf('跨天内容_' + tomorrowMmdd + '.aep') !== -1, '跨天徽标显示新 MMDD: ' + badgeText(ctx));
    ctx.timeOffsetMs = 0;

    // 目录隔离：同内容在同日另存测试草稿，草稿目录从裸日期独立开始（不被主目录 _2 影响）。
    setEdit(ui.etModule, '基地边缘测试');
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveDraft.onClick();
    const draftFile = path.join(draftDir, '基地边缘测试_' + mmdd + '.aep');
    check(fs.existsSync(draftFile), '草稿独立目录简洁文件: ' + draftFile);
    check(!fs.existsSync(path.join(draftDir, '基地边缘测试_' + mmdd + '_2.aep')), '草稿目录序号独立不沿用主目录');
    check(badgeText(ctx).indexOf('【已保存 · 测试草稿】') === 0 && badgeText(ctx).indexOf('基地边缘测试_' + mmdd + '.aep') !== -1, '简洁草稿徽标: ' + badgeText(ctx));
    check(feedbackText(ctx).indexOf('【已保存工程 · 测试草稿】') === 0 && feedbackText(ctx).indexOf('00_测试草稿') !== -1, '简洁草稿反馈: ' + feedbackText(ctx));
    check(fs.readFileSync(simple1, 'utf8') === firstBytes, '草稿保存不影响主目录已有文件');

    // 手动内容保留 + 前缀剥离 + 粘贴标准模板只取内容 + 非法字符清理。
    const manualCases = [
        { raw: '客户A精修', expect: '客户A精修', prefix: '' },
        { raw: 'KHXM_前缀内容', expect: '前缀内容', prefix: '_' },
        { raw: 'KHXM_AE_模板内容_V01_张三', expect: '模板内容', prefix: '_' },
        { raw: '新/内容', expect: '新_内容', prefix: '_' }
    ];
    for (const mc of manualCases) {
        setEdit(ui.etModule, mc.raw);
        let initName = '';
        ctx.onDialog = saveDialogHandler({
            onOpen: function (dlg, et) { initName = et.text; }
        });
        ui.btnSaveMajor.onClick();
        const fp = path.join(srcDir, mc.expect + '_' + mmdd + '.aep');
        check(initName === mc.raw, '对话框初始保留手填输入: ' + initName);
        check(fs.existsSync(fp), '手动/前缀/模板内容文件落盘: ' + fp);
        check(fs.readFileSync(fp, 'utf8') === 'fake-aep', '手动内容文件写入成功: ' + fp);
        check(ui.etModule.text === mc.expect, '保存后字段同步清理结果: ' + ui.etModule.text);
        check(path.basename(fp).indexOf('KHXM') === -1 && path.basename(fp).indexOf('_V01') === -1, '落盘名不含前缀/标准版本: ' + path.basename(fp));
    }
    check(fs.readFileSync(initialAep, 'utf8') === 'OLD-STANDARD', '多次保存后原有文件保持原样');

    // 旧标准 _V01 工程兼容：识别内容名，再保存时按简洁命名生成新文件（不覆盖旧标准文件）。
    const oldStandard = writeBytes(path.join(srcDir, 'KHXM_AE_旧工程_V03_张三.aep'), 'OLD-V03');
    openDoc(ctx, oldStandard, '旧工程合成');
    ui.btnRefresh.onClick();
    check(ui.etModule.text === '旧工程', '旧标准 _V03 工程内容识别: ' + ui.etModule.text);
    check(badgeText(ctx).indexOf('【已保存 · V03】') === 0, '旧标准工程徽标 V03: ' + badgeText(ctx));
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const legacySimple = path.join(srcDir, '旧工程_' + mmdd + '.aep');
    check(fs.existsSync(legacySimple), '旧标准工程保存为简洁名: ' + legacySimple);
    check(fs.readFileSync(oldStandard, 'utf8') === 'OLD-V03', '旧标准文件不被覆盖');
    check(badgeText(ctx).indexOf('【已保存 · 简洁】') === 0 && badgeText(ctx).indexOf('旧工程_' + mmdd + '.aep') !== -1, '旧标准工程另存后简洁徽标: ' + badgeText(ctx));

    // 产出简洁命名：手动渲染名去前缀；默认无覆盖冲突时 动画_MMDD.mp4。
    setEdit(ui.etRenderName, 'KHXM_动画');
    let renderMeta = {};
    ctx.onDialog = saveDialogHandler({
        okText: '写入队列',
        onOpen: function (dlg, et) {
            renderMeta = { initial: et.text, text: dialogTextContent(dlg) };
        }
    });
    ui.btnRenDraft.onClick();
    const render1 = path.join(renderDir, '动画_' + mmdd + '.mp4');
    check(renderMeta.initial === 'KHXM_动画', '输出对话框初始保留手填渲染名: ' + renderMeta.initial);
    check(renderMeta.text.indexOf('文件名：动画_' + mmdd + '.mp4') !== -1, '输出对话框预览简洁文件名: ' + renderMeta.text);
    check(renderMeta.text.indexOf('简洁命名：内容名_MMDD') !== -1 && renderMeta.text.indexOf('扩展名以 AE 输出模块为准') !== -1, '输出简洁提示: ' + renderMeta.text);
    check(ctx.renderQueue.length === 1, '简洁输出队列写入一次: ' + ctx.renderQueue.length);
    check(ctx.renderQueue[0].om._file && path.basename(resolveNative(ctx.renderQueue[0].om._file.fsName)) === '动画_' + mmdd + '.mp4', '简洁输出路径文件名: ' + (ctx.renderQueue[0].om._file && ctx.renderQueue[0].om._file.fsName));
    check(ui.etRenderName.text === '动画', '输出后字段同步内容名: ' + ui.etRenderName.text);
    check(feedbackText(ctx).indexOf('【已加入渲染队列】') === 0 && feedbackText(ctx).indexOf('动画_' + mmdd + '.mp4') !== -1, '简洁输出反馈: ' + feedbackText(ctx));
    check(feedbackText(ctx).indexOf('06_AE渲染输出\\01_测试小样') !== -1, '简洁输出反馈目录: ' + feedbackText(ctx));
    check(path.basename(render1).indexOf('KHXM') === -1 && path.basename(render1).indexOf('1080p') === -1 && path.basename(render1).indexOf('_V') === -1, '简洁输出不带前缀/分辨率/版本');

    // 已有产出文件时再输出同内容 -> _2.mp4，且原文件不被覆盖。
    writeBytes(render1, 'RENDER-EXISTING');
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    const render2 = path.join(renderDir, '动画_' + mmdd + '_2.mp4');
    check(ctx.renderQueue.length === 2, '第二次输出加入队列: ' + ctx.renderQueue.length);
    check(ctx.renderQueue[1].om._file && path.basename(resolveNative(ctx.renderQueue[1].om._file.fsName)) === '动画_' + mmdd + '_2.mp4', '已有产出后递增 _2: ' + (ctx.renderQueue[1].om._file && ctx.renderQueue[1].om._file.fsName));
    check(feedbackText(ctx).indexOf('动画_' + mmdd + '_2.mp4') !== -1, '递增输出反馈 _2: ' + feedbackText(ctx));
    check(fs.readFileSync(render1, 'utf8') === 'RENDER-EXISTING', '已有产出文件不被覆盖');
    check(!fs.existsSync(render2), '输出队列解析不提前创建产出文件（序号仍继续）');

    // 不同产出目录独立：整片最终交付目录同名内容仍从裸日期开始。
    setEdit(ui.etRenderName, '动画');
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenFinal.onClick();
    check(ctx.renderQueue.length === 3, '最终交付输出入队: ' + ctx.renderQueue.length);
    const finalPath = ctx.renderQueue[2].om._file ? ctx.renderQueue[2].om._file.fsName : '';
    check(path.basename(resolveNative(finalPath)) === '动画_' + mmdd + '.mp4', '不同产出目录独立裸日期: ' + finalPath);
    check(finalPath.indexOf('06_EXPORT输出成片') !== -1, '最终交付目录按规则: ' + finalPath);
    check(feedbackText(ctx).indexOf('动画_' + mmdd + '.mp4') !== -1, '最终交付简洁反馈: ' + feedbackText(ctx));
}

// ============================================================================
// Test 7: 命名双模式 —— 工程/产出四种开关组合（简洁×简洁、标准×标准、简洁×标准、标准×简洁）
// ============================================================================
function testAeNamingFourCombinations() {
    const mmdd = todayMmddOf(new RealDate());
    const combos = [
        { tag: 'SS', eng: 'simple', out: 'simple' },
        { tag: 'TT', eng: 'standard', out: 'standard' },
        { tag: 'ST', eng: 'simple', out: 'standard' },
        { tag: 'TS', eng: 'standard', out: 'simple' }
    ];
    for (const combo of combos) {
        const env = makeEnv('ae_naming_combo_' + combo.tag);
        setNamingConfig(env, combo.eng, combo.out);
        const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
        const renderDir = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '01_测试小样');
        const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
        const ctx = createAeContext(env, initialAep, '原场景');
        const ui = ctx.ui;
        const engContent = '工程' + combo.tag + '内容';
        const outContent = '产出' + combo.tag + '内容';

        // 工程命名开关
        setEdit(ui.etModule, engContent);
        if (combo.eng === 'simple') {
            check(ui.txtNamePreview.text.indexOf('下次保存（简洁命名）：' + engContent + '_' + mmdd + '.aep') !== -1, combo.tag + ' 工程简洁预览: ' + ui.txtNamePreview.text);
        } else {
            check(ui.txtNamePreview.text.indexOf('下次正式版：KHXM_AE_' + engContent + '_V01_张三.aep') !== -1, combo.tag + ' 工程标准预览: ' + ui.txtNamePreview.text);
        }
        let saveHint = '';
        ctx.onDialog = saveDialogHandler({
            onOpen: function (dlg) { saveHint = dialogTextContent(dlg); }
        });
        ui.btnSaveMajor.onClick();
        if (combo.eng === 'simple') {
            const simpleFile = path.join(srcDir, engContent + '_' + mmdd + '.aep');
            const stdFile = path.join(srcDir, 'KHXM_AE_' + engContent + '_V01_张三.aep');
            check(fs.existsSync(simpleFile), combo.tag + ' 工程简洁落盘: ' + simpleFile);
            check(!fs.existsSync(stdFile), combo.tag + ' 工程简洁不应生成标准名');
            check(saveHint.indexOf('文件名：' + engContent + '_' + mmdd + '.aep') !== -1 && saveHint.indexOf('简洁命名：内容名_MMDD') !== -1, combo.tag + ' 工程简洁对话框: ' + saveHint);
            check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】') === 0 && feedbackText(ctx).indexOf(engContent + '_' + mmdd + '.aep') !== -1, combo.tag + ' 工程简洁反馈: ' + feedbackText(ctx));
        } else {
            const stdFile = path.join(srcDir, 'KHXM_AE_' + engContent + '_V01_张三.aep');
            const simpleFile = path.join(srcDir, engContent + '_' + mmdd + '.aep');
            check(fs.existsSync(stdFile), combo.tag + ' 工程标准落盘: ' + stdFile);
            check(!fs.existsSync(simpleFile), combo.tag + ' 工程标准不应生成简洁名');
            check(saveHint.indexOf('文件名：KHXM_AE_' + engContent + '_V01_张三.aep') !== -1 && saveHint.indexOf('版本号由保存按钮自动计算') !== -1, combo.tag + ' 工程标准对话框: ' + saveHint);
            check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】') === 0 && feedbackText(ctx).indexOf('KHXM_AE_' + engContent + '_V01_张三.aep') !== -1, combo.tag + ' 工程标准反馈: ' + feedbackText(ctx));
        }

        // 产出命名开关
        setEdit(ui.etRenderName, outContent);
        let renderHint = '';
        ctx.onDialog = saveDialogHandler({
            okText: '写入队列',
            onOpen: function (dlg) { renderHint = dialogTextContent(dlg); }
        });
        ui.btnRenDraft.onClick();
        const outPath = ctx.renderQueue[0] && ctx.renderQueue[0].om._file ? ctx.renderQueue[0].om._file.fsName : '';
        const outBase = outPath ? path.basename(resolveNative(outPath)) : '';
        if (combo.out === 'simple') {
            const expected = outContent + '_' + mmdd + '.mp4';
            check(outBase === expected, combo.tag + ' 产出简洁文件名: ' + outBase);
            check(!fs.existsSync(path.join(renderDir, 'KHXM_' + outContent + '_' + TODAY + '_01_1080p.mp4')), combo.tag + ' 产出简洁不应生成标准名');
            check(renderHint.indexOf('文件名：' + expected) !== -1 && renderHint.indexOf('简洁命名：内容名_MMDD') !== -1, combo.tag + ' 产出简洁对话框: ' + renderHint);
            check(feedbackText(ctx).indexOf(expected) !== -1, combo.tag + ' 产出简洁反馈: ' + feedbackText(ctx));
        } else {
            const expected = 'KHXM_' + outContent + '_' + TODAY + '_01_1080p.mp4';
            check(outBase === expected, combo.tag + ' 产出标准文件名: ' + outBase);
            check(!fs.existsSync(path.join(renderDir, outContent + '_' + mmdd + '.mp4')), combo.tag + ' 产出标准不应生成简洁名');
            check(renderHint.indexOf('文件名：' + expected) !== -1 && renderHint.indexOf('输出文件名会自动拼接日期、序号、分辨率') !== -1, combo.tag + ' 产出标准对话框: ' + renderHint);
            check(feedbackText(ctx).indexOf(expected) !== -1, combo.tag + ' 产出标准反馈: ' + feedbackText(ctx));
        }
    }
}

// ============================================================================
// Test 8: 命名开关立即生效（无需重开面板），只影响之后的保存/输出，不改已有文件
// ============================================================================
function testAeNamingSwitchTakesEffectImmediately() {
    const env = makeEnv('ae_naming_switch');
    setNamingConfig(env, undefined, undefined); // 缺省简洁
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const renderDir = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '01_测试小样');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;
    const mmdd = todayMmddOf(new RealDate());

    // 起始简洁：保存/输出为简洁名。
    setEdit(ui.etModule, '切换内容');
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const simpleFile = path.join(srcDir, '切换内容_' + mmdd + '.aep');
    check(fs.existsSync(simpleFile), '切换前简洁工程已生成: ' + simpleFile);
    setEdit(ui.etRenderName, '切换产出');
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    check(path.basename(resolveNative(ctx.renderQueue[0].om._file.fsName)) === '切换产出_' + mmdd + '.mp4', '切换前简洁产出已入队');
    writeBytes(path.join(renderDir, '切换产出_' + mmdd + '.mp4'), 'RENDER-1');

    // 只切工程开关 -> 标准：产出开关仍简洁；刷新后预览立即变标准，旧简洁文件保留。
    setNamingConfig(env, 'standard', 'simple');
    ui.btnRefresh.onClick();
    check(ui.txtNamePreview.text.indexOf('下次正式版：KHXM_AE_切换内容_V01_张三.aep') !== -1, '切工程标准后预览立即生效: ' + ui.txtNamePreview.text);
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const stdFile = path.join(srcDir, 'KHXM_AE_切换内容_V01_张三.aep');
    check(fs.existsSync(stdFile), '切工程标准后保存生成标准名: ' + stdFile);
    check(fs.existsSync(simpleFile), '切换模式不改名已有简洁文件: ' + simpleFile);
    setEdit(ui.etRenderName, '切换产出');
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    check(path.basename(resolveNative(ctx.renderQueue[1].om._file.fsName)) === '切换产出_' + mmdd + '_2.mp4', '仅切工程开关时产出仍保持简洁并递增: ' + ctx.renderQueue[1].om._file.fsName);
    writeBytes(path.join(renderDir, '切换产出_' + mmdd + '_2.mp4'), 'RENDER-2');

    // 再切产出开关 -> 标准：工程/产出均为标准；新输出为标准模板。
    setNamingConfig(env, 'standard', 'standard');
    setEdit(ui.etRenderName, '切换产出');
    let hint2 = '';
    ctx.onDialog = saveDialogHandler({ okText: '写入队列', onOpen: function (dlg) { hint2 = dialogTextContent(dlg); } });
    ui.btnRenDraft.onClick();
    const stdRender = 'KHXM_切换产出_' + TODAY + '_01_1080p.mp4';
    check(path.basename(resolveNative(ctx.renderQueue[2].om._file.fsName)) === stdRender, '切产出标准后立即输出标准名: ' + ctx.renderQueue[2].om._file.fsName);
    check(hint2.indexOf('输出文件名会自动拼接日期、序号、分辨率') !== -1, '切产出标准后提示更新: ' + hint2);

    // 只切产出回简洁、工程保持标准：保存仍标准，输出简洁。
    setNamingConfig(env, 'standard', 'simple');
    ui.btnRefresh.onClick();
    check(ui.txtNamePreview.text.indexOf('下次正式版：KHXM_AE_切换内容_V02_张三.aep') !== -1, '仅切产出时工程预览保持标准并递增下一版本: ' + ui.txtNamePreview.text);
    setEdit(ui.etRenderName, '切换产出');
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    check(path.basename(resolveNative(ctx.renderQueue[3].om._file.fsName)) === '切换产出_' + mmdd + '_3.mp4', '切产出简洁后输出简洁并递增: ' + ctx.renderQueue[3].om._file.fsName);
}

// ============================================================================
// Test 9-13: 台账 2A —— 三端写入之 AE：版本保存 / 输出入队 pending / 容错
// ============================================================================
function testAeLedgerSaveEvents() {
    const env = makeEnv('ae_ledger_save');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;

    // 取消对话框：不记录
    ctx.onDialog = function (dlg) { clickDialogButton(dlg, '取消'); };
    ui.btnSaveMajor.onClick();
    check(!ledgerOf(env.proj).exists, 'cancelled save creates no ledger');

    // 保存抛错：不记录
    ctx.saveFail = new Error('disk full');
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    check(feedbackText(ctx).indexOf('【保存失败】') === 0, 'save failure feedback: ' + feedbackText(ctx));
    check(!ledgerOf(env.proj).exists, 'failed save creates no ledger');
    ctx.saveFail = null;

    // 保存成功：一条 save 事件
    ctx.onDialog = saveDialogHandler({ newName: '台账场景名' });
    ui.btnSaveMajor.onClick();
    let lg = ledgerOf(env.proj);
    check(lg.exists && lg.lines.length === 1, 'successful save appends one ledger line: ' + lg.lines.length);
    check(lg.raw.charCodeAt(0) !== 0xfeff && lg.raw.charAt(lg.raw.length - 1) === '\n', 'ledger is UTF-8 no BOM and ends with LF');
    const ev = lg.events[0];
    const savedPath = path.join(srcDir, 'KHXM_AE_台账场景名_V01_张三.aep');
    check(fs.existsSync(savedPath), 'saved AEP exists: ' + savedPath);
    check(!!ev && ev.v === 1 && typeof ev.id === 'string' && /^\d+-ae-[0-9a-f]{8}$/.test(ev.id), 'save event v/id: ' + (ev && ev.id));
    check(typeof ev.at === 'number' && Math.abs(ev.at - RealDate.now()) < 120000, 'save event at: ' + (ev && ev.at));
    check(ev.type === 'save' && ev.host === 'ae' && ev.saveMode === 'major' && ev.namingMode === 'standard', 'save event type/host/mode/naming: ' + JSON.stringify({ t: ev.type, h: ev.host, m: ev.saveMode, n: ev.namingMode }));
    check(!!ev.source && ev.source.relPath === '03_AE合成工程/01_主工程文件/KHXM_AE_原场景_V01_张三.aep' && ev.source.kind === 'AE' && ev.source.contentName === '原场景' && ev.source.version === 'V01',
        'save event source = pre-save AEP: ' + JSON.stringify(ev.source));
    const stSize = fs.statSync(savedPath).size;
    check(!!ev.produced && ev.produced.kind === 'file' && ev.produced.relPath === '03_AE合成工程/01_主工程文件/KHXM_AE_台账场景名_V01_张三.aep' &&
        ev.produced.ext === 'aep' && ev.produced.size === stSize && ev.produced.mtimeMs > 0 && !!ev.produced.fp && ev.produced.fp.size === stSize,
        'save event produced relPath/ext/size/fp: ' + JSON.stringify(ev.produced));
    check(ev.note === '', 'save event note empty');

    // 60 秒内再次保存取消确认：不追加
    ctx.confirms.length = 0;
    ctx.confirmDefault = false;
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    check(ctx.confirms.length === 1, 'recent-save confirm shown');
    check(ledgerOf(env.proj).lines.length === 1, 'cancelled recent-save confirm appends nothing: ' + ledgerOf(env.proj).lines.length);

    // 双击确认（busy 保护）：只追加一条
    ctx.confirmDefault = true;
    const dialogsBefore = ctx.dialogLog.length;
    ctx.onDialog = saveDialogHandler({
        doubleOk: true,
        afterOk: function (dlg, et, c) { c.ui.btnSaveMajor.onClick(); }
    });
    ui.btnSaveMajor.onClick();
    lg = ledgerOf(env.proj);
    check(lg.lines.length === 2, 'double-click save appends exactly one event: ' + lg.lines.length);
    const ev2 = lg.events[1];
    check(!!ev2 && ev2.type === 'save' && ev2.saveMode === 'major' && ev2.namingMode === 'standard', 'second save event fields: ' + JSON.stringify({ t: ev2 && ev2.type, m: ev2 && ev2.saveMode }));
    check(!!ev2.source && ev2.source.relPath === '03_AE合成工程/01_主工程文件/KHXM_AE_台账场景名_V01_张三.aep' && ev2.source.contentName === '台账场景名' && ev2.source.version === 'V01',
        'second save source is previous saved file: ' + JSON.stringify(ev2.source));
    check(!!ev2.produced && ev2.produced.relPath === '03_AE合成工程/01_主工程文件/KHXM_AE_台账场景名_V02_张三.aep', 'second save produced V02: ' + (ev2.produced && ev2.produced.relPath));
    check(ctx.dialogLog.length === dialogsBefore + 1, 'double-click opened one dialog');
}

function testAeLedgerSimpleModeEvents() {
    const env = makeEnv('ae_ledger_simple');
    setNamingConfig(env, undefined, undefined);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;
    const mmdd = todayMmddOf(new RealDate());

    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveDraft.onClick();
    let lg = ledgerOf(env.proj);
    check(lg.lines.length === 1, 'simple draft save appends one event: ' + lg.lines.length);
    const ev = lg.events[0];
    check(!!ev && ev.type === 'save' && ev.saveMode === 'draft' && ev.namingMode === 'simple', 'simple draft save fields: ' + JSON.stringify({ t: ev && ev.type, sm: ev && ev.saveMode, nm: ev && ev.namingMode }));
    check(!!ev.produced && ev.produced.relPath === '03_AE合成工程/01_主工程文件/00_测试草稿/原场景_' + mmdd + '.aep', 'simple draft produced relPath: ' + (ev.produced && ev.produced.relPath));

    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    lg = ledgerOf(env.proj);
    check(lg.lines.length === 2, 'simple render enqueue appends one event: ' + lg.lines.length);
    const outEv = lg.events[1];
    const outFull = ctx.renderQueue[0] && ctx.renderQueue[0].om && ctx.renderQueue[0].om._file ? resolveNative(ctx.renderQueue[0].om._file.fsName) : '';
    const outRel = outFull ? path.relative(env.proj, outFull).replace(/\\/g, '/') : '';
    check(!!outEv && outEv.type === 'output' && outEv.action === 'ae_draft' && outEv.state === 'pending' && outEv.namingMode === 'simple' && outEv.host === 'ae',
        'simple render output fields: ' + JSON.stringify({ t: outEv && outEv.type, a: outEv && outEv.action, st: outEv && outEv.state, nm: outEv && outEv.namingMode }));
    check(!!outEv.produced && outEv.produced.kind === 'file' && outEv.produced.relPath === outRel && outEv.produced.ext === 'mp4' && /\/原场景_\d{4}\.mp4$/.test(outRel),
        'simple render produced relPath matches final mp4: ' + (outEv.produced && outEv.produced.relPath));
    check(!!outEv.source && outEv.source.relPath === '03_AE合成工程/01_主工程文件/00_测试草稿/原场景_' + mmdd + '.aep' && outEv.source.kind === 'AE' && outEv.source.contentName === '原场景' && outEv.source.version === '测试草稿',
        'render source = current open AEP (draft saved above): ' + JSON.stringify(outEv.source));
    check(outEv.linkedBy === 'auto' && outEv.status === '' && outEv.note === '', 'render pending linkedBy auto/status/note');
}

function testAeLedgerRenderActionsAndFallbacks() {
    const env = makeEnv('ae_ledger_render');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;
    const actions = [
        ['ae_draft', ui.btnRenDraft],
        ['ae_handoff', ui.btnRenHandoff],
        ['film_draft', ui.btnRenFilmDraft],
        ['film_review', ui.btnRenReview],
        ['film_final', ui.btnRenFinal]
    ];
    for (let i = 0; i < actions.length; i++) {
        const action = actions[i][0];
        const btn = actions[i][1];
        ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
        btn.onClick();
        const lg = ledgerOf(env.proj);
        check(lg.lines.length === i + 1, action + ' enqueue appends one line: ' + lg.lines.length);
        const ev = lg.events[lg.events.length - 1];
        check(!!ev && ev.type === 'output' && ev.host === 'ae' && ev.action === action && ev.state === 'pending' && ev.namingMode === 'standard' && ev.linkedBy === 'auto',
            action + ' event fields: ' + JSON.stringify({ t: ev && ev.type, a: ev && ev.action, st: ev && ev.state, nm: ev && ev.namingMode }));
        const rq = ctx.renderQueue[ctx.renderQueue.length - 1];
        const omPath = rq && rq.om && rq.om._file ? resolveNative(rq.om._file.fsName) : '';
        const omRel = omPath ? path.relative(env.proj, omPath).replace(/\\/g, '/') : '';
        const omExt = path.extname(omRel).replace('.', '').toLowerCase();
        check(!!ev.produced && ev.produced.kind === 'file' && ev.produced.relPath === omRel && ev.produced.ext === omExt, action + ' produced relPath/ext matches final output: ' + (ev.produced && ev.produced.relPath));
        check(ev.produced.size === undefined && ev.produced.mtimeMs === undefined && ev.produced.fp === undefined, action + ' pending produced has no size/mtime/fp');
        check(!!ev.source && ev.source.relPath === '03_AE合成工程/01_主工程文件/KHXM_AE_原场景_V01_张三.aep' && ev.source.kind === 'AE' && ev.source.contentName === '原场景' && ev.source.version === 'V01', action + ' source current AEP');
    }

    // 入队失败：不记录
    const beforeFail = ledgerOf(env.proj).lines.length;
    ctx.renderAddFail = true;
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    check(ledgerOf(env.proj).lines.length === beforeFail, 'render queue failure appends nothing');
    ctx.renderAddFail = false;

    // 剪贴板回退（未成功写入队列路径）：不记录
    ctx.renderSetSettingsFail = true;
    ctx.renderFileAssignFail = true;
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    check(feedbackText(ctx).indexOf('【警告】未能直接写入渲染队列') === 0, 'clipboard fallback feedback: ' + feedbackText(ctx));
    check(ledgerOf(env.proj).lines.length === beforeFail, 'clipboard fallback appends nothing');
    ctx.renderSetSettingsFail = false;
    ctx.renderFileAssignFail = false;

    // 当前工程不在项目内（外部文件）：跳过记录，但入队仍成功
    const countBeforeExt = ledgerOf(env.proj).lines.length;
    const queueBeforeExt = ctx.renderQueue.length;
    const extFile = writeBytes(path.join(env.base, 'external', '外部工程.aep'));
    openDoc(ctx, extFile, '外部合成');
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    check(ctx.renderQueue.length === queueBeforeExt + 1, 'external-source render still enqueues');
    check(feedbackText(ctx).indexOf('【已加入渲染队列】') === 0, 'external-source render success feedback');
    check(ledgerOf(env.proj).lines.length === countBeforeExt, 'render with source outside project appends nothing');
}

function testAeLedgerExistingNewlineAndReadOnly() {
    const env = makeEnv('ae_ledger_prefix');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ledgerPath = path.join(env.proj, '.project_ledger.ndjson');
    const preLine = '{"v":1,"id":"pre-existing","at":1,"type":"update","host":"desktop","targetId":"x","patch":{}}';
    fs.writeFileSync(ledgerPath, preLine, 'utf8'); // 末尾无换行
    const ctx = createAeContext(env, initialAep, '原场景');
    ctx.onDialog = saveDialogHandler({});
    ctx.ui.btnSaveMajor.onClick();
    const raw = fs.readFileSync(ledgerPath, 'utf8');
    check(raw.indexOf(preLine + '\n') === 0 && raw.charAt(raw.length - 1) === '\n', 'missing trailing newline added before append; old line preserved');
    const lines = raw.split('\n').filter(s => s.trim());
    check(lines.length === 2, 'prefix ledger has old + new line: ' + lines.length);
    const ev = JSON.parse(lines[1]);
    check(ev.type === 'save' && ev.host === 'ae', 'event appended after old no-newline line');

    // 只读台账：保存仍成功，台账内容不变
    const env2 = makeEnv('ae_ledger_ro');
    const srcDir2 = path.join(env2.proj, '03_AE合成工程', '01_主工程文件');
    const initial2 = writeBytes(path.join(srcDir2, 'KHXM_AE_原场景_V01_张三.aep'));
    const ledgerPath2 = path.join(env2.proj, '.project_ledger.ndjson');
    const roContent = preLine + '\n';
    fs.writeFileSync(ledgerPath2, roContent, 'utf8');
    fs.chmodSync(ledgerPath2, 0o444);
    try {
        const ctx2 = createAeContext(env2, initial2, '原场景');
        ctx2.onDialog = saveDialogHandler({});
        ctx2.ui.btnSaveMajor.onClick();
        check(fs.existsSync(path.join(srcDir2, 'KHXM_AE_原场景_V02_张三.aep')), 'save succeeds with read-only ledger');
        check(feedbackText(ctx2).indexOf('【已保存工程 · 正式版 (V+1)】') === 0, 'success feedback with read-only ledger: ' + feedbackText(ctx2));
        check(fs.readFileSync(ledgerPath2, 'utf8') === roContent, 'read-only ledger unchanged');
    } finally {
        try { fs.chmodSync(ledgerPath2, 0o666); } catch (e) {}
    }
}

function testAeLedgerNonStandardProject() {
    const env = makeEnv('ae_ledger_nonstd');
    const nonDir = path.join(env.projectsRoot, '杂项项目_非标准');
    fs.mkdirSync(nonDir, { recursive: true });
    const cfgPath = path.join(env.appdata, '项目规范助手', 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.lastProjectPath = nonDir;
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
    const srcDir = path.join(nonDir, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    ctx.onDialog = saveDialogHandler({});
    ctx.ui.btnSaveMajor.onClick();
    const aeps = fs.readdirSync(srcDir).filter(function (f) { return /\.aep$/i.test(f); });
    check(aeps.length === 2, 'non-standard project save still succeeds: ' + JSON.stringify(aeps));
    check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】') === 0, 'non-standard save success feedback: ' + feedbackText(ctx));
    check(!fs.existsSync(path.join(nonDir, '.project_ledger.ndjson')), 'non-standard project writes no ledger');
}

// ============================================================================
// Test (issue 1): 保存与输出 tab 去掉预留空白说明区，反馈统一显示在底部状态栏
// ============================================================================
function testAeIssue1CompactFeedbackLayout() {
    const env = makeEnv('ae_issue1');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;
    const tabMain = ui.tabMain;
    const saveIdx = tabMain.children.indexOf(ui.grpSave);
    check(saveIdx === 0, 'issue1: 保存与输出 tab 第一项即工程保存面板，无顶部空白预留: ' + saveIdx);
    check(tabMain.children.slice(0, saveIdx).every(function (c) { return c.type !== 'statictext'; }), 'issue1: 标签栏与工程保存之间无 statictext 空白说明区');
    check(!tabMain.children.some(function (c) { return c.type === 'statictext' && c.preferredSize && c.preferredSize.height === 56; }), 'issue1: 已移除 56px 预留反馈空白控件');
    const statics = tabMain.children.filter(function (c) { return c.type === 'statictext'; });
    check(statics.length === 1 && statics[0] === ui.txtStatus, 'issue1: tabMain 仅保留底部统一状态栏一个 statictext: ' + statics.length);
    check(ui.txtStatus.preferredSize.height >= 48, 'issue1: 底部状态栏高度足够显示多行反馈: ' + ui.txtStatus.preferredSize.height);
    check(feedbackText(ctx).indexOf('就绪') === 0 && feedbackText(ctx).trim().length > 0, 'issue1: 初始即显示非空就绪状态: ' + feedbackText(ctx));

    // success feedback visible in bottom status line, green
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    const okFb = feedbackText(ctx);
    check(okFb.indexOf('【已保存工程 · 正式版 (V+1)】') === 0 && okFb.indexOf('KHXM_AE_原场景_V02_张三.aep') !== -1, 'issue1: 保存成功反馈显示在底部状态栏: ' + okFb);
    check(colorIs(ui.txtStatus, GREEN), 'issue1: 保存成功反馈绿色');

    // error feedback visible + red + alert preserved
    ctx.timeOffsetMs += 61000;
    ctx.saveFail = new Error('disk full');
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    check(feedbackText(ctx).indexOf('【保存失败】') === 0 && feedbackText(ctx).indexOf('disk full') !== -1, 'issue1: 保存失败反馈显示在底部状态栏: ' + feedbackText(ctx));
    check(colorIs(ui.txtStatus, RED), 'issue1: 保存失败反馈红色');
    check(ctx.alerts.some(function (a) { return a.indexOf('disk full') !== -1; }), 'issue1: 保存失败 alert 保留');
    ctx.saveFail = null;

    // warn feedback visible + amber + alert preserved
    ctx.renderSetSettingsFail = true;
    ctx.renderFileAssignFail = true;
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    const warnFb = feedbackText(ctx);
    check(warnFb.indexOf('【警告】未能直接写入渲染队列') === 0 && warnFb.indexOf('剪贴板') !== -1, 'issue1: 输出警告反馈显示在底部状态栏: ' + warnFb);
    check(colorIs(ui.txtStatus, AMBER), 'issue1: 输出警告反馈黄色');
    check(ctx.alerts.some(function (a) { return a.indexOf('剪贴板') !== -1; }), 'issue1: 输出警告 alert 保留');

    // render success feedback visible, green
    ctx.renderSetSettingsFail = false;
    ctx.renderFileAssignFail = false;
    ctx.onDialog = saveDialogHandler({ okText: '写入队列' });
    ui.btnRenDraft.onClick();
    const renFb = feedbackText(ctx);
    check(renFb.indexOf('【已加入渲染队列】') === 0 && /\d{2}:\d{2}:\d{2}/.test(renFb), 'issue1: 已加入渲染队列反馈显示在底部状态栏: ' + renFb);
    check(colorIs(ui.txtStatus, GREEN), 'issue1: 已加入渲染队列反馈绿色');
}

// ============================================================================
// Test (issue 2): 未保存新工程首次保存反馈可见、含完整信息并跨刷新/心跳保留
// ============================================================================
function testAeIssue2FirstSaveFeedbackPersists() {
    const env = makeEnv('ae_issue2');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const ctx = createAeContext(env, null, '首次合成');
    const ui = ctx.ui;
    check(badgeText(ctx).indexOf('【未保存】') === 0 && badgeText(ctx).indexOf('尚未保存的新工程') !== -1, 'issue2: 未保存新工程初始徽标: ' + badgeText(ctx));
    check(feedbackText(ctx).indexOf('就绪：') === 0, 'issue2: 初始就绪状态: ' + feedbackText(ctx));

    const dialogMeta = {};
    ctx.onDialog = saveDialogHandler({
        onOpen: function (dlg, et) {
            dialogMeta.title = dlg.title;
            dialogMeta.initial = et.text;
            dialogMeta.text = dialogTextContent(dlg);
        },
        newName: '首次保存场景'
    });
    ui.btnSaveMajor.onClick();
    const savedFile = path.join(srcDir, 'KHXM_AE_首次保存场景_V01_张三.aep');
    check(fs.existsSync(savedFile), 'issue2: 首次保存落盘: ' + savedFile);
    check(dialogMeta.title && dialogMeta.title.indexOf('保存工程') === 0 && dialogMeta.text.indexOf('文件名：KHXM_AE_主合成_V01_张三.aep') !== -1 && dialogMeta.text.indexOf('03_AE合成工程\\01_主工程文件') !== -1, 'issue2: 保存命名对话框提示含目标文件名与目录: ' + dialogMeta.text);
    const fb = feedbackText(ctx);
    check(fb.indexOf('【已保存工程 · 正式版 (V+1)】KHXM_AE_首次保存场景_V01_张三.aep') === 0, 'issue2: 首次保存完成反馈含结果与文件名: ' + fb);
    check(fb.indexOf('目录：03_AE合成工程\\01_主工程文件') !== -1 && /\d{2}:\d{2}:\d{2}/.test(fb), 'issue2: 首次保存反馈含目录与时间: ' + fb);
    check(colorIs(ui.txtStatus, GREEN), 'issue2: 首次保存反馈绿色成功样式');
    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf('KHXM_AE_首次保存场景_V01_张三.aep') !== -1, 'issue2: 首次保存后顶部徽标同步已保存: ' + badgeText(ctx));
    check(ui.etModule.text === '首次保存场景', 'issue2: 首次保存后工程名回填: ' + ui.etModule.text);

    // multiple manual refreshes + heartbeat ticks keep feedback visible
    for (let i = 0; i < 3; i++) ui.btnRefresh.onClick();
    check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】KHXM_AE_首次保存场景_V01_张三.aep') === 0, 'issue2: 多次手动刷新后首次保存反馈仍保留: ' + feedbackText(ctx));
    runPendingTick(ctx);
    runPendingTick(ctx);
    check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】KHXM_AE_首次保存场景_V01_张三.aep') === 0, 'issue2: 心跳 tick 后首次保存反馈仍保留: ' + feedbackText(ctx));
    check(colorIs(ui.txtStatus, GREEN), 'issue2: 心跳后反馈仍为绿色成功样式');

    // next action replaces feedback; doc switch clears it
    const other = writeBytes(path.join(srcDir, 'KHXM_AE_切走_V02_张三.aep'));
    openDoc(ctx, other, '切走合成');
    ui.btnRefresh.onClick();
    check(feedbackText(ctx).indexOf('已保存工程') === -1 && feedbackText(ctx).indexOf('就绪：') === 0, 'issue2: 切换文档后旧保存反馈清除: ' + feedbackText(ctx));
}

// ============================================================================
// Test (issue 3): 桌面端切换项目根目录后，运行中面板自动/动作前刷新并按新根项目保存输出
// ============================================================================
function testAeIssue3RootSwitchRefreshAndRemap() {
    // --- A: 已保存旧根 AEP + 新根同编号/同 ID 项目（不同名不同前缀），心跳 tick 自动刷新 ---
    const envA = makeEnv('ae_root_a');
    useV3Config(envA);
    const oldFolderA = 'P007_20261212_星河汽车_春季战役片头';
    const oldProjA = makeProjectDir(envA.projectsRoot, oldFolderA, 'XHQC');
    updateConfig(envA, { lastProjectPath: oldProjA });
    const oldSrcA = path.join(oldProjA, '03_AE合成工程', '01_主工程文件');
    const oldAepA = writeBytes(path.join(oldSrcA, 'XHQC_AE_原场景_V01_张三.aep'));
    const newRootA = path.join(envA.base, 'newroot');
    fs.mkdirSync(newRootA, { recursive: true });
    const newFolderA = 'P007_20261220_新根客户_新根项目';
    const newProjA = makeProjectDirWithMeta(newRootA, newFolderA, 'NEWX', {
        projectId: 'P007', projectName: newFolderA, filePrefix: 'NEWX', defaultAuthor: '张三'
    });
    makeProjectDir(newRootA, 'P001_20261220_新根客户_其他项目', 'NEWO');
    const ctxA = createAeContext(envA, oldAepA, '原场景');
    check(ctxA.ui.ddProj.selection && ctxA.ui.ddProj.selection.text === oldFolderA, 'issue3A: 初始选中旧根项目: ' + (ctxA.ui.ddProj.selection && ctxA.ui.ddProj.selection.text));
    check(badgeText(ctxA).indexOf('【已保存 · V01】') === 0, 'issue3A: 初始徽标旧根工程已保存: ' + badgeText(ctxA));

    updateConfig(envA, { projectsRoot: newRootA, lastProjectPath: '' });
    runPendingTick(ctxA);
    const ddTextsA = ctxA.ui.ddProj.items.map(function (x) { return x.text; });
    check(ddTextsA.indexOf(newFolderA) !== -1 && ddTextsA.indexOf(oldFolderA) === -1, 'issue3A: 心跳 tick 自动重读新根项目列表并移除旧根项目: ' + JSON.stringify(ddTextsA));
    check(ctxA.ui.ddProj.selection && ctxA.ui.ddProj.selection.text === newFolderA, 'issue3A: 旧根当前工程按同编号/ID 重映射选中新根项目: ' + (ctxA.ui.ddProj.selection && ctxA.ui.ddProj.selection.text));
    check(ctxA.ui.etPrefix.text === 'NEWX', 'issue3A: 前缀刷新为新根项目前缀: ' + ctxA.ui.etPrefix.text);
    check(sourceBadgeText(ctxA).indexOf('已按当前根目录匹配') !== -1, 'issue3A: 来源徽标提示已按当前根目录匹配: ' + sourceBadgeText(ctxA));
    check(badgeText(ctxA).indexOf('【已保存 · V01】') === 0 && badgeText(ctxA).indexOf(newFolderA) !== -1, 'issue3A: 当前工程徽标项目刷新为新根匹配项目: ' + badgeText(ctxA));

    ctxA.onDialog = saveDialogHandler({});
    ctxA.ui.btnSaveMajor.onClick();
    const savedNewA = path.join(newProjA, '03_AE合成工程', '01_主工程文件', 'NEWX_AE_原场景_V01_张三.aep');
    check(fs.existsSync(savedNewA), 'issue3A: 根目录切换后保存写入新根项目: ' + savedNewA);
    check(!fs.existsSync(path.join(oldSrcA, 'NEWX_AE_原场景_V01_张三.aep')) && !fs.existsSync(path.join(oldSrcA, 'XHQC_AE_原场景_V02_张三.aep')), 'issue3A: 旧根项目目录不再新增保存文件');
    check(feedbackText(ctxA).indexOf('【已保存工程 · 正式版 (V+1)】NEWX_AE_原场景_V01_张三.aep') === 0 && colorIs(ctxA.ui.txtStatus, GREEN), 'issue3A: 新根保存反馈正确: ' + feedbackText(ctxA));
    check(sourceBadgeText(ctxA).indexOf('已识别') !== -1, 'issue3A: 保存后来源徽标回到已识别: ' + sourceBadgeText(ctxA));

    ctxA.onDialog = saveDialogHandler({ okText: '写入队列' });
    ctxA.ui.btnRenDraft.onClick();
    const outPathA = (ctxA.renderQueue.length && ctxA.renderQueue[0].om._file) ? ctxA.renderQueue[0].om._file.fsName : '';
    check(ctxA.renderQueue.length === 1, 'issue3A: 渲染队列新增 1 项: ' + ctxA.renderQueue.length);
    check(outPathA.replace(/\\/g, '/').toLowerCase().indexOf(newRootA.replace(/\\/g, '/').toLowerCase() + '/') === 0, 'issue3A: 渲染输出路径写入新根项目目录: ' + outPathA);
    check(outPathA.indexOf('06_AE渲染输出') !== -1 && outPathA.indexOf('NEWX_') !== -1, 'issue3A: 渲染输出使用新根前缀与输出目录: ' + outPathA);
    check(feedbackText(ctxA).indexOf('【已加入渲染队列】') === 0 && feedbackText(ctxA).indexOf('03_AE合成工程\\06_AE渲染输出\\01_测试小样') !== -1, 'issue3A: 渲染反馈目录为新根相对目录: ' + feedbackText(ctxA));
    runPendingTick(ctxA);
    check(feedbackText(ctxA).indexOf('【已加入渲染队列】') === 0, 'issue3A: 渲染反馈在心跳刷新后仍保留: ' + feedbackText(ctxA));

    // --- B: 未手动刷新也未跑 tick，切根后直接点保存/输出/设为全局：动作前自动刷新到新根（同名文件夹匹配） ---
    const envB = makeEnv('ae_root_b');
    useV3Config(envB);
    const sharedFolderB = 'P008_20261215_旧根客户_同名项目';
    const oldProjB = makeProjectDir(envB.projectsRoot, sharedFolderB, 'OLDP');
    updateConfig(envB, { lastProjectPath: oldProjB });
    const oldSrcB = path.join(oldProjB, '03_AE合成工程', '01_主工程文件');
    const oldAepB = writeBytes(path.join(oldSrcB, 'OLDP_AE_原场景_V01_张三.aep'));
    const newRootB = path.join(envB.base, 'newroot');
    fs.mkdirSync(newRootB, { recursive: true });
    const newProjB = makeProjectDirWithMeta(newRootB, sharedFolderB, 'NEW8', {
        projectId: 'P008', projectName: sharedFolderB, filePrefix: 'NEW8', defaultAuthor: '张三'
    });
    const ctxB = createAeContext(envB, oldAepB, '原场景');
    updateConfig(envB, { projectsRoot: newRootB, lastProjectPath: '' });
    // 不调用 btnRefresh / runPendingTick，直接保存
    ctxB.onDialog = saveDialogHandler({});
    ctxB.ui.btnSaveMajor.onClick();
    const savedNewB = path.join(newProjB, '03_AE合成工程', '01_主工程文件', 'NEW8_AE_原场景_V01_张三.aep');
    check(fs.existsSync(savedNewB), 'issue3B: 未手动刷新直接保存也按新根同名项目落盘: ' + savedNewB);
    check(!fs.existsSync(path.join(oldSrcB, 'NEW8_AE_原场景_V01_张三.aep')), 'issue3B: 动作前刷新后不再写入旧根');
    check(ctxB.ui.etPrefix.text === 'NEW8', 'issue3B: 动作前刷新将前缀切到新根项目: ' + ctxB.ui.etPrefix.text);
    check(feedbackText(ctxB).indexOf('【已保存工程 · 正式版 (V+1)】NEW8_AE_原场景_V01_张三.aep') === 0, 'issue3B: 保存反馈正确: ' + feedbackText(ctxB));
    ctxB.onDialog = saveDialogHandler({ okText: '写入队列' });
    ctxB.ui.btnRenDraft.onClick();
    const outPathB = (ctxB.renderQueue.length && ctxB.renderQueue[0].om._file) ? ctxB.renderQueue[0].om._file.fsName : '';
    check(outPathB.replace(/\\/g, '/').toLowerCase().indexOf(newRootB.replace(/\\/g, '/').toLowerCase() + '/') === 0 && outPathB.indexOf('NEW8_') !== -1, 'issue3B: 未手动刷新直接输出也写入新根: ' + outPathB);
    updateConfig(envB, { lastProjectPath: '' });
    ctxB.ui.btnSetGlobal.onClick();
    const cfgAfterSetB = readConfig(envB);
    check(cfgAfterSetB.lastProjectPath.replace(/\\/g, '/').toLowerCase() === newProjB.replace(/\\/g, '/').toLowerCase(), 'issue3B: 设为全局使用新根项目路径: ' + cfgAfterSetB.lastProjectPath);

    // --- C: 未保存新工程 + 桌面端切根并清空 lastProjectPath：心跳沿用原选中项目按编号匹配新根，首次保存写入新根 ---
    const envC = makeEnv('ae_root_c');
    useV3Config(envC);
    const oldFolderC = 'P007_20261212_星河汽车_春季战役片头';
    const oldProjC = makeProjectDir(envC.projectsRoot, oldFolderC, 'XHQC');
    updateConfig(envC, { lastProjectPath: oldProjC });
    const newRootC = path.join(envC.base, 'newroot');
    fs.mkdirSync(newRootC, { recursive: true });
    const newFolderC = 'P007_20261220_新根汽车_春季战役片头';
    // 故意用不同 projectId，只靠编号 P007 匹配
    const newProjC = makeProjectDirWithMeta(newRootC, newFolderC, 'NEW7', {
        projectId: 'PX99', projectName: newFolderC, filePrefix: 'NEW7', defaultAuthor: '张三'
    });
    const ctxC = createAeContext(envC, null, '新工程合成');
    check(badgeText(ctxC).indexOf('【未保存】') === 0 && badgeText(ctxC).indexOf(oldFolderC) !== -1, 'issue3C: 未保存新工程初始徽标沿用旧根选中项目: ' + badgeText(ctxC));
    updateConfig(envC, { projectsRoot: newRootC, lastProjectPath: '' });
    runPendingTick(ctxC);
    const ddTextsC = ctxC.ui.ddProj.items.map(function (x) { return x.text; });
    check(ddTextsC.indexOf(newFolderC) !== -1 && ddTextsC.indexOf(oldFolderC) === -1, 'issue3C: 心跳 tick 刷新新根项目列表: ' + JSON.stringify(ddTextsC));
    check(ctxC.ui.ddProj.selection && ctxC.ui.ddProj.selection.text === newFolderC, 'issue3C: 沿用原选中项目按编号匹配新根项目: ' + (ctxC.ui.ddProj.selection && ctxC.ui.ddProj.selection.text));
    check(ctxC.ui.etPrefix.text === 'NEW7', 'issue3C: 沿用匹配后前缀更新: ' + ctxC.ui.etPrefix.text);
    check(sourceBadgeText(ctxC).indexOf('沿用原选中项目') !== -1 && sourceBadgeText(ctxC).indexOf('已按当前根目录匹配') !== -1, 'issue3C: 来源徽标提示沿用并按当前根匹配: ' + sourceBadgeText(ctxC));
    check(badgeText(ctxC).indexOf('【未保存】') === 0 && badgeText(ctxC).indexOf(newFolderC) !== -1, 'issue3C: 未保存徽标项目更新为新根匹配项目: ' + badgeText(ctxC));
    ctxC.onDialog = saveDialogHandler({ newName: '新工程合成' });
    ctxC.ui.btnSaveMajor.onClick();
    const savedC = path.join(newProjC, '03_AE合成工程', '01_主工程文件', 'NEW7_AE_新工程合成_V01_张三.aep');
    check(fs.existsSync(savedC), 'issue3C: 未保存新工程首次保存写入新根匹配项目: ' + savedC);
    check(!fs.existsSync(path.join(oldProjC, '03_AE合成工程', '01_主工程文件', 'NEW7_AE_新工程合成_V01_张三.aep')), 'issue3C: 旧根项目目录无新增保存文件');
    check(feedbackText(ctxC).indexOf('【已保存工程 · 正式版 (V+1)】NEW7_AE_新工程合成_V01_张三.aep') === 0 && colorIs(ctxC.ui.txtStatus, GREEN), 'issue3C: 首次保存反馈在新根场景下正确: ' + feedbackText(ctxC));
    check(badgeText(ctxC).indexOf('【已保存 · V01】') === 0 && badgeText(ctxC).indexOf('NEW7_AE_新工程合成_V01_张三.aep') !== -1, 'issue3C: 保存后徽标更新: ' + badgeText(ctxC));
    runPendingTick(ctxC);
    check(feedbackText(ctxC).indexOf('【已保存工程 · 正式版 (V+1)】NEW7_AE_新工程合成_V01_张三.aep') === 0, 'issue3C: 保存反馈在后续 tick 后保留: ' + feedbackText(ctxC));

    // --- D: 新根无匹配：保持 RC26 不丢当前工程所属项目；未保存新工程不误选旧根项目 ---
    const envD = makeEnv('ae_root_d');
    useV3Config(envD);
    const oldFolderD = 'P009_20261212_独立客户_无新根对应';
    const oldProjD = makeProjectDir(envD.projectsRoot, oldFolderD, 'DLQC');
    updateConfig(envD, { lastProjectPath: oldProjD });
    const oldSrcD = path.join(oldProjD, '03_AE合成工程', '01_主工程文件');
    const oldAepD = writeBytes(path.join(oldSrcD, 'DLQC_AE_原场景_V01_张三.aep'));
    const newRootD = path.join(envD.base, 'newroot');
    fs.mkdirSync(newRootD, { recursive: true });
    makeProjectDir(newRootD, 'P010_20261220_新根客户_无关项目', 'NEWZ');
    const ctxD = createAeContext(envD, oldAepD, '原场景');
    updateConfig(envD, { projectsRoot: newRootD, lastProjectPath: '' });
    runPendingTick(ctxD);
    const ddTextsD = ctxD.ui.ddProj.items.map(function (x) { return x.text; });
    check(ddTextsD.indexOf(oldFolderD) !== -1, 'issue3D: 新根无匹配时当前工程所属旧项目仍保留在下拉列表(RC26): ' + JSON.stringify(ddTextsD));
    check(ctxD.ui.ddProj.selection && ctxD.ui.ddProj.selection.text === oldFolderD, 'issue3D: 仍选中当前工程所属项目不丢: ' + (ctxD.ui.ddProj.selection && ctxD.ui.ddProj.selection.text));
    check(sourceBadgeText(ctxD).indexOf('已识别') !== -1 && sourceBadgeText(ctxD).indexOf('按当前根目录匹配') === -1, 'issue3D: 来源徽标保持本工程所属项目已识别: ' + sourceBadgeText(ctxD));
    ctxD.onDialog = saveDialogHandler({});
    ctxD.ui.btnSaveMajor.onClick();
    const savedD = path.join(oldSrcD, 'DLQC_AE_原场景_V02_张三.aep');
    check(fs.existsSync(savedD), 'issue3D: 无匹配时 RC26 保存仍在当前工程原项目目录: ' + savedD);
    check(feedbackText(ctxD).indexOf('【已保存工程 · 正式版 (V+1)】DLQC_AE_原场景_V02_张三.aep') === 0, 'issue3D: RC26 保存反馈正确: ' + feedbackText(ctxD));

    updateConfig(envD, { projectsRoot: envD.projectsRoot, lastProjectPath: oldProjD });
    const ctxD2 = createAeContext(envD, null, '新工程合成');
    check(ctxD2.ui.ddProj.selection && ctxD2.ui.ddProj.selection.text === oldFolderD, 'issue3D: 未保存新工程用例初始选中旧根项目: ' + (ctxD2.ui.ddProj.selection && ctxD2.ui.ddProj.selection.text));
    updateConfig(envD, { projectsRoot: newRootD, lastProjectPath: '' });
    runPendingTick(ctxD2);
    check(!ctxD2.ui.ddProj.selection || ctxD2.ui.ddProj.selection.index === 0, 'issue3D: 未保存新工程在新根无匹配时不强选旧根项目: ' + JSON.stringify(ctxD2.ui.ddProj.selection));
    check(sourceBadgeText(ctxD2).indexOf('无全局激活项目') !== -1 || sourceBadgeText(ctxD2).indexOf('请先在上方选项目') !== -1, 'issue3D: 提示先在新根列表选项目: ' + sourceBadgeText(ctxD2));
    const alertsBeforeD2 = ctxD2.alerts.length;
    ctxD2.onDialog = saveDialogHandler({});
    ctxD2.ui.btnSaveMajor.onClick();
    check(ctxD2.alerts.length === alertsBeforeD2 + 1 && ctxD2.alerts[ctxD2.alerts.length - 1].indexOf('请先在上方选择一个项目') !== -1, 'issue3D: 无选中项目时保存给出提示不误写: ' + ctxD2.alerts[ctxD2.alerts.length - 1]);
    check(feedbackText(ctxD2).indexOf('【保存失败】请先在上方选择一个项目') === 0, 'issue3D: 无项目保存失败反馈: ' + feedbackText(ctxD2));
    const oldNewFiles = fs.readdirSync(oldSrcD).filter(function (f) { return f.indexOf('新工程合成') !== -1; });
    check(oldNewFiles.length === 0, 'issue3D: 不误写旧根项目: ' + JSON.stringify(oldNewFiles));
}

// ============================================================================
// Test (ES3 strict): 真实 AE ExtendScript 没有 String.prototype.trim 等 ES5 方法
// ============================================================================
function testAeEs3StrictTrimMissingRemap() {
    const env = makeEnv('ae_es3');
    useV3Config(env);
    const oldFolder = 'P007_20261212_旧根客户_旧项目';
    const oldProj = makeProjectDirWithMeta(env.projectsRoot, oldFolder, 'OLDP', {
        projectId: 'P007', projectName: oldFolder, filePrefix: 'OLDP', defaultAuthor: ''
    });
    updateConfig(env, { lastProjectPath: oldProj });
    const oldSrc = path.join(oldProj, '03_AE合成工程', '01_主工程文件');
    const oldAep = writeBytes(path.join(oldSrc, 'OLDP_AE_原场景_V01_张三.aep'));
    const newRoot = path.join(env.base, 'newroot');
    fs.mkdirSync(newRoot, { recursive: true });
    const newFolder = 'P099_20261220_新根客户_新根项目';
    // 故意目录名(不同名)/编号(P099)都对不上旧根，只能靠 projectId 去空白后匹配，覆盖两处 trimStr
    const newProj = makeProjectDirWithMeta(newRoot, newFolder, 'NEWS', {
        projectId: ' p007 ', projectName: newFolder, filePrefix: 'NEWS', defaultAuthor: '张三'
    });
    const ctx = createAeContext(env, oldAep, '原场景', { es3Strict: true });
    const probe = vm.runInContext('(function(){try{return " x ".trim();}catch(e){return "ERR:"+e.name;}})()', ctx.sandbox);
    check(probe === 'ERR:TypeError', 'es3: 脚本 realm 内 String.prototype.trim 已禁用: ' + probe);
    check(ctx.ui.ddProj.selection && ctx.ui.ddProj.selection.text === oldFolder, 'es3: 初始选中旧根项目: ' + (ctx.ui.ddProj.selection && ctx.ui.ddProj.selection.text));

    updateConfig(env, { projectsRoot: newRoot, lastProjectPath: '' });
    runPendingTick(ctx);
    check(ctx.ui.ddProj.selection && ctx.ui.ddProj.selection.text === newFolder, 'es3: trim 缺失时仍按 projectId 匹配重映射到新根项目: ' + (ctx.ui.ddProj.selection && ctx.ui.ddProj.selection.text));
    check(ctx.ui.etPrefix.text === 'NEWS', 'es3: 新根前缀刷新: ' + ctx.ui.etPrefix.text);
    check(sourceBadgeText(ctx).indexOf('已按当前根目录匹配') !== -1, 'es3: 来源徽标已按当前根目录匹配: ' + sourceBadgeText(ctx));
    check(badgeText(ctx).indexOf('【已保存 · V01】') === 0 && badgeText(ctx).indexOf(newFolder) !== -1, 'es3: 当前工程徽标重映射到新根项目: ' + badgeText(ctx));

    ctx.onDialog = saveDialogHandler({});
    ctx.ui.btnSaveMajor.onClick();
    const savedNew = path.join(newProj, '03_AE合成工程', '01_主工程文件', 'NEWS_AE_原场景_V01_张三.aep');
    check(fs.existsSync(savedNew), 'es3: trim 缺失时保存仍写入新根项目: ' + savedNew);
    check(!fs.existsSync(path.join(oldSrc, 'NEWS_AE_原场景_V01_张三.aep')), 'es3: 不再写入旧根项目');
    check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】NEWS_AE_原场景_V01_张三.aep') === 0, 'es3: 保存反馈正确: ' + feedbackText(ctx));
    runPendingTick(ctx);
    check(feedbackText(ctx).indexOf('【已保存工程 · 正式版 (V+1)】NEWS_AE_原场景_V01_张三.aep') === 0, 'es3: 心跳后反馈保留: ' + feedbackText(ctx));
}

// ============================================================================
// Test (P2): 配置变化触发的 refreshState 不得覆盖未保存的备注/星标编辑
// ============================================================================
function testAeP2PreserveNoteEditAcrossConfigRefresh() {
    const env = makeEnv('ae_p2');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aep = writeBytes(path.join(srcDir, 'KHXM_AE_备注保护_V01_张三.aep'));
    const ctx = createAeContext(env, aep, '备注保护');
    const ui = ctx.ui;
    check(ui.etCurNote && ui.ddCurStar && ui.lstFiles && ui.etListNote && ui.ddListStar, 'p2: note controls located');
    check(ui.lstFiles.selection && ui.lstFiles.items.length > 0, 'p2: 初始列表已有选中行');

    // 用户正在编辑未保存的当前工程备注/星标 + 列表页备注/星标
    ui.etCurNote.text = '用户正在输入未保存的当前备注';
    ui.ddCurStar.selection = 2; // ☆重点
    ui.etListNote.text = '列表页正在输入的未保存备注';
    ui.ddListStar.selection = 1; // ★主工程

    // 1) 心跳检测到配置内容变化（仅 defaultAuthor），应保留编辑内容并应用新署名
    updateConfig(env, { defaultAuthor: '李四' });
    runPendingTick(ctx);
    check(ui.etCurNote.text === '用户正在输入未保存的当前备注', 'p2: 心跳配置刷新后当前备注保留: ' + ui.etCurNote.text);
    check(ui.ddCurStar.selection && ui.ddCurStar.selection.index === 2, 'p2: 心跳配置刷新后当前星标保留: ' + JSON.stringify(ui.ddCurStar.selection));
    check(ui.etListNote.text === '列表页正在输入的未保存备注', 'p2: 心跳配置刷新后列表备注保留: ' + ui.etListNote.text);
    check(ui.ddListStar.selection && ui.ddListStar.selection.index === 1, 'p2: 心跳配置刷新后列表星标保留: ' + JSON.stringify(ui.ddListStar.selection));
    check(ui.etAuthor.text === '李四', 'p2: 配置刷新仍应用新默认署名: ' + ui.etAuthor.text);

    // 2) 动作前 ensureConfigFresh 触发的配置刷新同样保留编辑内容
    updateConfig(env, { defaultAuthor: '王五' });
    ui.btnSetGlobal.onClick();
    check(ui.etCurNote.text === '用户正在输入未保存的当前备注', 'p2: 动作前配置刷新后当前备注保留: ' + ui.etCurNote.text);
    check(ui.ddCurStar.selection && ui.ddCurStar.selection.index === 2, 'p2: 动作前配置刷新后当前星标保留: ' + JSON.stringify(ui.ddCurStar.selection));
    check(ui.etListNote.text === '列表页正在输入的未保存备注', 'p2: 动作前配置刷新后列表备注保留: ' + ui.etListNote.text);
    check(ui.ddListStar.selection && ui.ddListStar.selection.index === 1, 'p2: 动作前配置刷新后列表星标保留: ' + JSON.stringify(ui.ddListStar.selection));

    // 3) 保留的编辑内容仍是未保存脏值：点存备忘应把它写入磁盘（而非被磁盘空值覆盖）
    ui.btnSaveCurNote.onClick();
    const notesPath = path.join(env.proj, '.project_notes.json');
    check(fs.existsSync(notesPath), 'p2: 存备忘已写入项目 notes');
    const data = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
    const savedItem = (data.items || []).find(function (it) {
        return String(it.relPath || '').toLowerCase().indexOf('khxm_ae_备注保护_v01_张三.aep') !== -1;
    });
    check(savedItem && savedItem.note === '用户正在输入未保存的当前备注' && savedItem.star === 'key', 'p2: 保留的备注/星标可按未保存编辑正确存盘: ' + JSON.stringify(savedItem));

    // 4) 真正切文档时（即使由配置变化心跳触发刷新）按原行为重置，不串旧文档备注
    ui.etCurNote.text = '切文档前的未保存备注';
    ui.ddCurStar.selection = 2;
    const other = writeBytes(path.join(srcDir, 'KHXM_AE_另一场景_V01_张三.aep'));
    openDoc(ctx, other, '另一场景');
    updateConfig(env, { defaultAuthor: '赵六' });
    runPendingTick(ctx);
    check(ui.etCurNote.text === '', 'p2: 真正切文档后旧未保存备注被重置: ' + ui.etCurNote.text);
    check(ui.ddCurStar.selection && ui.ddCurStar.selection.index === 0, 'p2: 真正切文档后星标重置为普通: ' + JSON.stringify(ui.ddCurStar.selection));
    check(ui.etAuthor.text === '赵六', 'p2: 切文档刷新仍应用新配置署名: ' + ui.etAuthor.text);
}

// ============================================================================
// Test (P3): 根目录未变化仅清空 lastProjectPath 时不得误报按新根匹配/沿用
// ============================================================================
function testAeP3SameRootClearLastNoFalseRemap() {
    const env = makeEnv('ae_p3');
    useV3Config(env);
    const projBName = path.basename(env.projB);
    updateConfig(env, { lastProjectPath: env.projB });
    const ctx = createAeContext(env, null, '未保存新工程');
    check(ctx.ui.ddProj.selection && ctx.ui.ddProj.selection.text === projBName, 'p3: 初始选中最后项目: ' + (ctx.ui.ddProj.selection && ctx.ui.ddProj.selection.text));
    check(sourceBadgeText(ctx).indexOf('桌面端全局激活项目') !== -1, 'p3: 初始来源为全局激活项目: ' + sourceBadgeText(ctx));

    // 根目录不变，桌面端仅清空 lastProjectPath
    updateConfig(env, { lastProjectPath: '' });
    runPendingTick(ctx);
    check(!ctx.ui.ddProj.selection || ctx.ui.ddProj.selection.index === 0, 'p3: 同根清空 lastProjectPath 后不再沿用旧选中项目: ' + JSON.stringify(ctx.ui.ddProj.selection));
    check(ctx.ui.etPrefix.text === '', 'p3: 前缀清空: ' + ctx.ui.etPrefix.text);
    check(sourceBadgeText(ctx).indexOf('无全局激活项目') !== -1, 'p3: 来源徽标如实提示无全局激活项目: ' + sourceBadgeText(ctx));
    check(sourceBadgeText(ctx).indexOf('按当前根目录匹配') === -1 && sourceBadgeText(ctx).indexOf('沿用原选中项目') === -1, 'p3: 同根清空不得出现按新根匹配/沿用徽标: ' + sourceBadgeText(ctx));

    // 有当前工程且工程就在根内：保持已识别，不出现按新根匹配
    const env2 = makeEnv('ae_p3_saved');
    useV3Config(env2);
    updateConfig(env2, { lastProjectPath: env2.projB });
    const srcDir2 = path.join(env2.projB, '03_AE合成工程', '01_主工程文件');
    const aep2 = writeBytes(path.join(srcDir2, 'KHXB_AE_原场景_V01_张三.aep'));
    const ctx2 = createAeContext(env2, aep2, '原场景');
    check(ctx2.ui.ddProj.selection && ctx2.ui.ddProj.selection.text === path.basename(env2.projB), 'p3: 已保存工程初始选中所属项目: ' + (ctx2.ui.ddProj.selection && ctx2.ui.ddProj.selection.text));
    updateConfig(env2, { lastProjectPath: '' });
    runPendingTick(ctx2);
    check(ctx2.ui.ddProj.selection && ctx2.ui.ddProj.selection.text === path.basename(env2.projB), 'p3: 同根清空后已保存工程仍选中所属项目: ' + (ctx2.ui.ddProj.selection && ctx2.ui.ddProj.selection.text));
    check(sourceBadgeText(ctx2).indexOf('本工程所属项目（已识别）') !== -1 && sourceBadgeText(ctx2).indexOf('按当前根目录匹配') === -1, 'p3: 已保存工程同根清空保持已识别徽标: ' + sourceBadgeText(ctx2));
}

// ============================================================================
// Test (P4): 重映射后当前文档备注/星标必须按相对路径读写新根项目，不留孤立绝对路径条目
// ============================================================================
function testAeP4RemappedNoteRelPathNotOrphan() {
    const env = makeEnv('ae_p4');
    useV3Config(env);
    const oldFolder = 'P007_20261212_星河汽车_春季战役片头';
    const oldProj = makeProjectDirWithMeta(env.projectsRoot, oldFolder, 'OLD7', {
        projectId: 'P007', projectName: oldFolder, filePrefix: 'OLD7', defaultAuthor: ''
    });
    updateConfig(env, { lastProjectPath: oldProj });
    const oldSrc = path.join(oldProj, '03_AE合成工程', '01_主工程文件');
    const oldFileName = 'OLD7_AE_原场景_V01_张三.aep';
    const oldAep = writeBytes(path.join(oldSrc, oldFileName));
    const relOld = '03_AE合成工程\\01_主工程文件\\' + oldFileName;

    const newRoot = path.join(env.base, 'newroot');
    fs.mkdirSync(newRoot, { recursive: true });
    const newFolder = 'P007_20261220_新根汽车_春季战役片头';
    const newProj = makeProjectDirWithMeta(newRoot, newFolder, 'NEW7', {
        projectId: 'P007', projectName: newFolder, filePrefix: 'NEW7', defaultAuthor: '张三'
    });
    // 新根项目 notes 里已有按相对路径记录的旧物理文档条目
    fs.writeFileSync(path.join(newProj, '.project_notes.json'), JSON.stringify({
        version: 1,
        items: [{
            relPath: relOld,
            kind: 'AE',
            star: 'key',
            note: '新根旧文件备注',
            updatedAt: '2026-12-20 10:00:00',
            noteUpdatedAt: '2026-12-20 10:00:00'
        }]
    }, null, 2), 'utf8');

    const ctx = createAeContext(env, oldAep, '原场景');
    const ui = ctx.ui;
    updateConfig(env, { projectsRoot: newRoot, lastProjectPath: '' });
    runPendingTick(ctx);
    check(ui.ddProj.selection && ui.ddProj.selection.text === newFolder, 'p4: 根切换后重映射选中新根项目: ' + (ui.ddProj.selection && ui.ddProj.selection.text));
    check(ui.etCurNote.text === '新根旧文件备注', 'p4: 重映射后按相对路径读到新根项目备注: ' + ui.etCurNote.text);
    check(ui.ddCurStar.selection && ui.ddCurStar.selection.index === 2, 'p4: 重映射后读到新根项目星标: ' + JSON.stringify(ui.ddCurStar.selection));

    // 编辑当前备注后点【存备忘】：应更新新根项目里的相对路径条目，而不是写旧根绝对路径
    ui.etCurNote.text = '重映射后备注';
    ui.ddCurStar.selection = 2;
    ui.btnSaveCurNote.onClick();
    let notesE = readNotesItems(newProj);
    check(notesE.exists, 'p4: 存备忘已写入新根项目 notes');
    const isAbs = function (it) { return /^[a-z]:[\\/]/i.test(String(it.relPath || '')) || String(it.relPath || '').indexOf(':') !== -1; };
    check(notesE.items.filter(isAbs).length === 0, 'p4: 存备忘后新根项目 notes 无绝对路径孤立条目: ' + JSON.stringify(notesE.items));
    const afterNote = notesE.items.find(function (it) { return String(it.relPath || '').replace(/\//g, '\\').toLowerCase() === relOld.toLowerCase(); });
    check(afterNote && afterNote.note === '重映射后备注', 'p4: 存备忘按旧根相对路径更新新根项目条目: ' + JSON.stringify(afterNote));
    check(!fs.existsSync(path.join(oldProj, '.project_notes.json')), 'p4: 旧根项目 notes 未被写入');

    // 再改备注并保存工程：新文件里的备注 relPath 必须为新根相对路径，旧相对条目只摘星不残留孤立项
    ui.etCurNote.text = '保存到新文件备注';
    ctx.onDialog = saveDialogHandler({ newName: '重映射原场景' });
    ui.btnSaveMajor.onClick();
    const newFileName = 'NEW7_AE_重映射原场景_V01_张三.aep';
    const newRel = '03_AE合成工程\\01_主工程文件\\' + newFileName;
    check(fs.existsSync(path.join(newProj, '03_AE合成工程', '01_主工程文件', newFileName)), 'p4: 重映射后保存写入新根项目: ' + newFileName);
    check(!fs.existsSync(path.join(oldSrc, newFileName)), 'p4: 不再写入旧根项目');
    notesE = readNotesItems(newProj);
    check(notesE.items.filter(isAbs).length === 0, 'p4: 保存后新根项目 notes 仍无绝对路径孤立条目: ' + JSON.stringify(notesE.items));
    const newEntry = notesE.items.find(function (it) { return String(it.relPath || '').replace(/\//g, '\\').toLowerCase() === newRel.toLowerCase(); });
    check(newEntry && newEntry.star === 'key' && newEntry.note === '保存到新文件备注', 'p4: 保存后新文件备注按新相对路径写入: ' + JSON.stringify(newEntry));
    const oldEntryAfter = notesE.items.find(function (it) { return String(it.relPath || '').replace(/\//g, '\\').toLowerCase() === relOld.toLowerCase(); });
    check(oldEntryAfter && oldEntryAfter.star === '' && oldEntryAfter.note === '重映射后备注', 'p4: 旧相对条目星标摘除、备注保留: ' + JSON.stringify(oldEntryAfter));
    check(notesE.items.length === 2, 'p4: 新根项目 notes 仅旧相对+新相对两条，无孤立条目: ' + notesE.items.length + ' ' + JSON.stringify(notesE.items));
    check(ui.etCurNote.text === '保存到新文件备注', 'p4: 保存后当前备注编辑器载入新文件备注: ' + ui.etCurNote.text);
    check(ui.ddCurStar.selection && ui.ddCurStar.selection.index === 2, 'p4: 保存后星标保持重点: ' + JSON.stringify(ui.ddCurStar.selection));
}

// ============================================================================
// Test: AE save/render dialog hardening, busy/cancel feedback, thrown errors
// ============================================================================
function testAeSaveDialogHardeningAndBusyFeedback() {
    const env = makeEnv('ae_harden');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const ui = ctx.ui;
    const OrigWindow = ctx.sandbox.Window;
    const buttonsEnabled = function () {
        return ui.btnSaveMajor.enabled === true && ui.btnSaveMinor.enabled === true &&
            ui.btnRenDraft.enabled === true && ui.btnRenFinal.enabled === true;
    };

    // 1) 保存对话框取消：有可见反馈并恢复按钮
    let saveOpenFb = '';
    ctx.onDialog = function (dlg) {
        saveOpenFb = feedbackText(ctx);
        clickDialogButton(dlg, '取消');
    };
    ui.btnSaveMajor.onClick();
    check(saveOpenFb.indexOf('【保存工程】请在弹出的命名窗口确认') === 0, 'harden: 保存命名窗口打开前有提示: ' + saveOpenFb);
    check(feedbackText(ctx) === '【已取消】未保存工程', 'harden: 保存取消有可见反馈: ' + feedbackText(ctx));
    check(buttonsEnabled(), 'harden: 保存取消后按钮恢复');

    // 2) 输出对话框取消：有可见反馈并恢复按钮
    let renderOpenFb = '';
    ctx.onDialog = function (dlg) {
        renderOpenFb = feedbackText(ctx);
        clickDialogButton(dlg, '取消');
    };
    ui.btnRenDraft.onClick();
    check(renderOpenFb.indexOf('【输出命名】请在弹出的命名窗口确认') === 0, 'harden: 输出命名窗口打开前有提示: ' + renderOpenFb);
    check(feedbackText(ctx) === '【已取消】未加入渲染队列', 'harden: 输出取消有可见反馈: ' + feedbackText(ctx));
    check(buttonsEnabled(), 'harden: 输出取消后按钮恢复');

    // 3) 忙碌时再点保存/输出：底部有提示、不重复弹窗、不重复执行，结束后恢复
    let busySaveFb = '';
    let busyRenderFb = '';
    const dialogsBeforeBusy = ctx.dialogLog.length;
    ctx.onDialog = function (dlg) {
        ui.btnSaveMajor.onClick();
        busySaveFb = feedbackText(ctx);
        ui.btnRenDraft.onClick();
        busyRenderFb = feedbackText(ctx);
        clickDialogButton(dlg, '取消');
    };
    ui.btnSaveMajor.onClick();
    check(busySaveFb.indexOf('【保存工程】正在处理上一次操作') === 0 && busySaveFb.indexOf('请稍候再试') !== -1, 'harden: 保存忙碌点击有提示: ' + busySaveFb);
    check(busyRenderFb.indexOf('【输出】正在处理上一次操作') === 0 && busyRenderFb.indexOf('请稍候再试') !== -1, 'harden: 输出忙碌点击有提示: ' + busyRenderFb);
    check(ctx.dialogLog.length === dialogsBeforeBusy + 1, 'harden: 忙碌点击不重复弹窗: ' + (ctx.dialogLog.length - dialogsBeforeBusy));
    check(buttonsEnabled(), 'harden: 忙碌操作结束后按钮恢复');

    // 4) 命名窗口 computeInfo 抛错：预览区显示错误，窗口不关闭；恢复后仍可保存
    let computeDlg = null;
    let previewErrText = '';
    let okErrText = '';
    ctx.onDialog = function (dlg) {
        computeDlg = dlg;
        const et = dialogNameInput(dlg);
        const prevIntercept = ctx.bridge.intercept;
        ctx.bridge.intercept = (req) => (req.method === 'save.plan' ? { v: 1, id: req.id, ok: false, code: 'INTERNAL', message: 'file boom' } : null);
        try {
            et.onChange();
            previewErrText = dialogTextContent(dlg);
            clickDialogButton(dlg, '保存');
            check(dlg.closed !== true, 'harden: computeInfo 抛错时对话框保持打开');
            const okBtn = findButton(dlg, '保存');
            check(okBtn && okBtn.enabled === true, 'harden: computeInfo 抛错后确定按钮恢复可用');
            okErrText = dialogTextContent(dlg);
        } finally {
            ctx.bridge.intercept = prevIntercept;
        }
        clickDialogButton(dlg, '保存');
    };
    ui.btnSaveMajor.onClick();
    check(previewErrText.indexOf('预览生成失败') !== -1 && previewErrText.indexOf('file boom') !== -1, 'harden: 预览刷新失败在预览区显示错误: ' + previewErrText);
    check(okErrText.indexOf('预览生成失败') !== -1 && okErrText.indexOf('file boom') !== -1, 'harden: 点击确定计算失败在预览区显示错误: ' + okErrText);
    check(computeDlg && computeDlg.closed === true, 'harden: 恢复后再次确定可正常关闭保存');
    const savedAfterErr = path.join(srcDir, 'KHXM_AE_原场景_V02_张三.aep');
    check(fs.existsSync(savedAfterErr), 'harden: computeInfo 恢复后保存成功: ' + savedAfterErr);
    check(feedbackText(ctx).indexOf('【已保存工程') === 0, 'harden: computeInfo 恢复后保存成功反馈: ' + feedbackText(ctx));
    check(buttonsEnabled(), 'harden: 保存成功后按钮恢复');

    // 5) resolveProjectForAction 抛错（保存与输出）：统一 catch 给出失败反馈与弹窗，按钮恢复
    const origProject = ctx.app.project;
    Object.defineProperty(ctx.app, 'project', {
        configurable: true,
        get: function () { throw new Error('resolve boom'); }
    });
    let alertsBefore = ctx.alerts.length;
    let dialogsBefore = ctx.dialogLog.length;
    ui.btnSaveMajor.onClick();
    check(feedbackText(ctx).indexOf('【保存失败】') === 0 && feedbackText(ctx).indexOf('resolve boom') !== -1, 'harden: resolve 抛错保存有失败反馈: ' + feedbackText(ctx));
    check(ctx.alerts.length === alertsBefore + 1 && ctx.alerts[ctx.alerts.length - 1].indexOf('保存失败') !== -1, 'harden: resolve 抛错保存有 alert');
    check(ctx.dialogLog.length === dialogsBefore, 'harden: resolve 抛错时不打开命名窗口');
    check(buttonsEnabled(), 'harden: resolve 抛错保存后按钮恢复');
    alertsBefore = ctx.alerts.length;
    dialogsBefore = ctx.dialogLog.length;
    ui.btnRenDraft.onClick();
    check(feedbackText(ctx).indexOf('【输出失败】') === 0 && feedbackText(ctx).indexOf('resolve boom') !== -1, 'harden: resolve 抛错输出有失败反馈: ' + feedbackText(ctx));
    check(ctx.alerts.length === alertsBefore + 1 && ctx.alerts[ctx.alerts.length - 1].indexOf('输出失败') !== -1, 'harden: resolve 抛错输出有 alert');
    check(ctx.dialogLog.length === dialogsBefore, 'harden: resolve 抛错输出时不打开命名窗口');
    check(buttonsEnabled(), 'harden: resolve 抛错输出后按钮恢复');
    Object.defineProperty(ctx.app, 'project', { configurable: true, writable: true, value: origProject });

    // 6) 命名窗口创建抛错（保存/输出）：统一 catch 失败反馈，按钮恢复
    ctx.sandbox.Window = function () { throw new Error('win boom'); };
    try {
        alertsBefore = ctx.alerts.length;
        dialogsBefore = ctx.dialogLog.length;
        ui.btnSaveMajor.onClick();
        check(feedbackText(ctx).indexOf('【保存失败】') === 0 && feedbackText(ctx).indexOf('win boom') !== -1 && feedbackText(ctx).indexOf('无法打开命名窗口') !== -1, 'harden: 窗口创建抛错保存有失败反馈: ' + feedbackText(ctx));
        check(ctx.alerts.length === alertsBefore + 1 && ctx.alerts[ctx.alerts.length - 1].indexOf('保存失败') !== -1, 'harden: 窗口创建抛错保存有 alert');
        check(ctx.dialogLog.length === dialogsBefore, 'harden: 窗口创建抛错时未进入对话框');
        check(buttonsEnabled(), 'harden: 窗口创建抛错保存后按钮恢复');
        alertsBefore = ctx.alerts.length;
        dialogsBefore = ctx.dialogLog.length;
        ui.btnRenDraft.onClick();
        check(feedbackText(ctx).indexOf('【输出失败】') === 0 && feedbackText(ctx).indexOf('win boom') !== -1 && feedbackText(ctx).indexOf('无法打开命名窗口') !== -1, 'harden: 窗口创建抛错输出有失败反馈: ' + feedbackText(ctx));
        check(ctx.alerts.length === alertsBefore + 1 && ctx.alerts[ctx.alerts.length - 1].indexOf('输出失败') !== -1, 'harden: 窗口创建抛错输出有 alert');
        check(buttonsEnabled(), 'harden: 窗口创建抛错输出后按钮恢复');
    } finally {
        ctx.sandbox.Window = OrigWindow;
    }

    // 7) 命名窗口 show() 抛错（保存/输出）：统一 catch 失败反馈，按钮恢复
    ctx.onDialog = function () { throw new Error('show boom'); };
    try {
        alertsBefore = ctx.alerts.length;
        dialogsBefore = ctx.dialogLog.length;
        ui.btnSaveMajor.onClick();
        check(feedbackText(ctx).indexOf('【保存失败】') === 0 && feedbackText(ctx).indexOf('show boom') !== -1, 'harden: 窗口 show 抛错保存有失败反馈: ' + feedbackText(ctx));
        check(ctx.alerts.length === alertsBefore + 1 && ctx.alerts[ctx.alerts.length - 1].indexOf('保存失败') !== -1, 'harden: 窗口 show 抛错保存有 alert');
        check(buttonsEnabled(), 'harden: 窗口 show 抛错保存后按钮恢复');
        alertsBefore = ctx.alerts.length;
        dialogsBefore = ctx.dialogLog.length;
        ui.btnRenDraft.onClick();
        check(feedbackText(ctx).indexOf('【输出失败】') === 0 && feedbackText(ctx).indexOf('show boom') !== -1, 'harden: 窗口 show 抛错输出有失败反馈: ' + feedbackText(ctx));
        check(ctx.alerts.length === alertsBefore + 1 && ctx.alerts[ctx.alerts.length - 1].indexOf('输出失败') !== -1, 'harden: 窗口 show 抛错输出有 alert');
        check(buttonsEnabled(), 'harden: 窗口 show 抛错输出后按钮恢复');
    } finally {
        ctx.onDialog = null;
    }

    // 8) 失败后下一次正常保存仍可执行（busy 状态完全恢复）
    ctx.confirmDefault = true;
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    check(buttonsEnabled(), 'harden: 最终正常保存后按钮恢复');
    check(ctx.alerts.length === alertsBefore + 1 || ctx.alerts.length >= alertsBefore, 'harden: 最终保存未新增意外 alert');
}

// ============================================================================
// Test: AE 未保存新工程状态上报（unsaved:true + docId 跨保存保持 + 项目切换）
// ============================================================================
function testAeUnsavedNewProjectStatus() {
    const env = makeEnv('ae_unsaved');
    useV3Config(env);
    const ctx = createAeContext(env, null, '未保存合成');
    const ui = ctx.ui;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const norm = function (p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); };

    check(fs.existsSync(statusPath), 'unsaved: 未保存新工程也写状态文件');
    let st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    check(st.host === 'ae' && st.unsaved === true && st.filePath === '', 'unsaved: 状态包含 unsaved:true 且 filePath 为空: ' + JSON.stringify(st));
    check(st.title === '无标题项目', 'unsaved: 无项目名时标题回退无标题项目: ' + st.title);
    check(norm(st.projectPath) === norm(env.proj) && st.projectName === path.basename(env.proj), 'unsaved: 上报当前选中项目路径与名称: ' + JSON.stringify(st));
    check(typeof st.docId === 'string' && st.docId.length > 0, 'unsaved: docId 非空: ' + st.docId);
    check(Array.isArray(st.docs) && st.docs.length === 1 && st.docs[0].docId === st.docId && st.docs[0].unsaved === true
        && st.docs[0].active === true && st.docs[0].filePath === '' && st.activeDocId === st.docId && typeof st.activeAtMs === 'number',
        'unsaved: 上报 docs/activeDocId/activeAtMs 协议字段: ' + JSON.stringify(st.docs));
    check(typeof st.updatedAtMs === 'number' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(st.updatedAt), 'unsaved: 时间字段格式正确: ' + st.updatedAt);
    const unsavedDocId = st.docId;
    const firstTs = st.updatedAtMs;

    ctx.app.project.name = '未命名合成工程';
    ctx.timeOffsetMs += 1000;
    runPendingTick(ctx);
    st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    check(st.unsaved === true && st.title === '未命名合成工程' && st.docId === unsavedDocId, 'unsaved: 心跳刷新标题并保持同一 docId: ' + JSON.stringify(st));
    check(st.updatedAtMs >= firstTs, 'unsaved: 心跳刷新 updatedAtMs');

    selectProjectByName(ctx, path.basename(env.projB));
    st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    check(st.unsaved === true && norm(st.projectPath) === norm(env.projB) && st.projectName === path.basename(env.projB), 'unsaved: 切换项目下拉后刷新 projectPath/projectName: ' + JSON.stringify(st));
    check(st.docId === unsavedDocId, 'unsaved: 切换项目不改变未保存文档 docId');

    // 保存成功后上报正常状态并沿用 docId
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    check(fs.existsSync(statusPath), 'unsaved: 保存后状态文件存在');
    st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const savedPath = st.filePath;
    check(st.unsaved === false && st.docId === unsavedDocId && savedPath && /\.aep$/i.test(savedPath) && fs.existsSync(savedPath), 'unsaved: 保存后写正常状态且沿用 docId: ' + JSON.stringify(st));
    check(Array.isArray(st.docs) && st.docs.length === 1 && st.docs[0].docId === unsavedDocId && st.docs[0].unsaved === false
        && st.docs[0].active === true && norm(st.docs[0].filePath) === norm(savedPath) && st.activeDocId === unsavedDocId,
        'unsaved: 保存后 docs 字段跟随顶层更新: ' + JSON.stringify(st.docs));
    check(norm(savedPath).indexOf(norm(env.projB) + '/') === 0 && norm(st.projectPath) === norm(env.projB), 'unsaved: 保存文件落在新选项目并上报 projectPath: ' + savedPath);
    check(feedbackText(ctx).indexOf('【已保存工程') === 0, 'unsaved: 保存成功反馈: ' + feedbackText(ctx));

    // 切到另一个已保存工程：重新生成 docId
    const srcA = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcA, 'KHXM_AE_原场景_V01_张三.aep'));
    openDoc(ctx, aepA, '原场景');
    runPendingTick(ctx);
    st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    check(st.unsaved === false && norm(st.filePath) === norm(aepA), 'unsaved: 切到已保存工程后上报正常路径: ' + JSON.stringify(st));
    check(st.docId && st.docId !== unsavedDocId, 'unsaved: 切到另一已保存工程重新生成 docId: ' + st.docId);

    // 面板关闭清理状态文件
    check(typeof ctx.root.onClose === 'function', 'unsaved: 面板关闭回调存在: ' + typeof ctx.root.onClose);
    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'unsaved: 面板关闭清理状态文件');
}

// ============================================================================
// Test: AE 未保存工程身份跟随 app.project 对象引用（同一会话未保存 A -> 未保存 B 不共用 docId）
// ============================================================================
function testAeUnsavedSwitchProjectIdentity() {
    const env = makeEnv('ae_unsaved_switch');
    useV3Config(env);
    const ctx = createAeContext(env, null, '未保存合成');
    const ui = ctx.ui;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const norm = function (p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); };
    const readStatus = function () { return JSON.parse(fs.readFileSync(statusPath, 'utf8')); };
    const replaceProject = function (name) {
        const p = makeProject(ctx);
        p.file = null;
        p.name = name;
        p.activeItem = new FakeCompItem('未保存合成', 1920, 1080);
        ctx.app.project = p;
        return p;
    };

    // 未保存工程 A：初始 docId
    let st = readStatus();
    const docA = st.docId;
    check(st.unsaved === true && typeof docA === 'string' && docA.length > 0, 'switch: 未保存工程 A 生成 docId: ' + JSON.stringify(st));

    // 同一 app.project 心跳/标题/项目下拉变化：保持同一 docId
    ctx.app.project.name = '工程A改名';
    ctx.timeOffsetMs += 1000;
    runPendingTick(ctx);
    st = readStatus();
    check(st.unsaved === true && st.docId === docA && st.title === '工程A改名', 'switch: 同一 app.project 心跳/标题变化保持 docId: ' + JSON.stringify(st));
    selectProjectByName(ctx, path.basename(env.projB));
    st = readStatus();
    check(st.unsaved === true && st.docId === docA && norm(st.projectPath) === norm(env.projB), 'switch: 同一未保存工程切换项目下拉保持 docId: ' + JSON.stringify(st));

    // 同一面板会话内切到另一个未保存工程 B（app.project 换成新对象）：必须生成新 docId
    const projA = ctx.app.project;
    const projB = replaceProject('另一个未保存工程B');
    runPendingTick(ctx);
    st = readStatus();
    const docB = st.docId;
    check(st.unsaved === true && st.title === '另一个未保存工程B' && typeof docB === 'string' && docB.length > 0 && docB !== docA,
        'switch: 未保存 A -> 未保存 B（app.project 新对象）重新生成 docId: ' + JSON.stringify({ docA: docA, docB: docB, st: st }));
    check(projA !== projB && ctx.app.project === projB, 'switch: 测试已替换 app.project 对象引用');

    // B 心跳/标题变化保持 docB
    ctx.app.project.name = '工程B改名';
    ctx.timeOffsetMs += 1000;
    runPendingTick(ctx);
    st = readStatus();
    check(st.unsaved === true && st.docId === docB && st.title === '工程B改名', 'switch: 未保存 B 心跳/标题变化保持 docId: ' + JSON.stringify(st));

    // 未保存 B -> 保存成功（同一工程引用，filePath 空变非空）：沿用 docB
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    st = readStatus();
    const savedB = st.filePath;
    check(st.unsaved === false && st.docId === docB && savedB && fs.existsSync(savedB), 'switch: 未保存 B -> 保存成功沿用 docId: ' + JSON.stringify(st));

    // 已保存 -> 另一已保存（同一工程对象切换文件）：重新生成 docId
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const savedOther = writeBytes(path.join(srcDir, 'KHXM_AE_另一场景_V01_张三.aep'));
    ctx.app.project.file = new FakeFile(savedOther);
    runPendingTick(ctx);
    st = readStatus();
    const docSavedOther = st.docId;
    check(st.unsaved === false && norm(st.filePath) === norm(savedOther) && docSavedOther !== docB,
        'switch: 已保存 -> 另一已保存工程重新生成 docId: ' + JSON.stringify({ docB: docB, docSavedOther: docSavedOther, st: st }));

    // 已保存 -> 未保存（app.project 换为新未保存对象）：重新生成 docId
    const projUnsavedC = replaceProject('未保存工程C');
    runPendingTick(ctx);
    st = readStatus();
    const docC = st.docId;
    check(st.unsaved === true && st.title === '未保存工程C' && docC !== docSavedOther && docC !== docB && docC !== docA,
        'switch: 已保存 -> 未保存（app.project 新对象）重新生成 docId: ' + JSON.stringify({ docSavedOther: docSavedOther, docC: docC, st: st }));

    // 未保存 C -> 保存成功沿用 docC；同一工程对象已保存 -> 未保存（file 变回 null）也重新生成 docId
    ctx.onDialog = saveDialogHandler({});
    ui.btnSaveMajor.onClick();
    st = readStatus();
    const docSavedC = st.docId;
    check(st.unsaved === false && docSavedC === docC, 'switch: 未保存 C -> 保存成功沿用 docId: ' + JSON.stringify(st));
    ctx.app.project.file = null;
    runPendingTick(ctx);
    st = readStatus();
    const docUnsavedFromSaved = st.docId;
    check(st.unsaved === true && docUnsavedFromSaved !== docSavedC,
        'switch: 同一工程对象已保存 -> 未保存重新生成 docId: ' + JSON.stringify({ docSavedC: docSavedC, docUnsavedFromSaved: docUnsavedFromSaved, st: st }));

    // 无打开工程重置引用：重新有未保存工程时生成新 docId
    const docBeforeNull = st.docId;
    ctx.app.project = null;
    ctx.timeOffsetMs += 1000;
    runPendingTick(ctx);
    check(!fs.existsSync(statusPath), 'switch: 无打开工程清除状态文件');
    replaceProject('未保存工程D');
    runPendingTick(ctx);
    st = readStatus();
    check(st.unsaved === true && st.title === '未保存工程D' && st.docId && st.docId !== docBeforeNull,
        'switch: 无打开工程重置引用后重新未保存生成新 docId: ' + JSON.stringify({ before: docBeforeNull, after: st.docId, st: st }));

    // 面板关闭清理状态并重置引用
    const oldTickBeforeClose = findPendingTask(ctx, '__pstQnStatusTick');
    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'switch: 面板关闭清理状态文件');
    check(!!oldTickBeforeClose && oldTickBeforeClose.cancelled === true, 'switch: 面板关闭 cancelTask 取消旧 tick 任务');
    replaceProject('未保存工程E');
    ctx.timeOffsetMs += 1000;
    vm.runInContext(oldTickBeforeClose.code, ctx.sandbox);
    check(!fs.existsSync(statusPath), 'switch: 面板关闭后旧心跳不会用新工程重建状态文件');
}

// ============================================================================
// Test: RC39 P2-1 无打开工程时心跳稳态不再重复 refreshState，恢复工程后刷新一次并上报
// ============================================================================
function testAeNoProjectHeartbeatStable() {
    const env = makeEnv('ae_no_project_heartbeat');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDir, 'KHXM_AE_无工程稳态_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景');
    const ui = ctx.ui;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const norm = function (p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); };
    let refreshCalls = 0;
    const origRemoveAll = ui.ddProj.removeAll;
    ui.ddProj.removeAll = function () {
        refreshCalls += 1;
        return origRemoveAll.call(this);
    };

    // 进入无工程状态：第一次 tick 允许一次切换刷新（清状态/重置身份）
    ctx.app.project = null;
    ctx.timeOffsetMs += 2000;
    refreshCalls = 0;
    runPendingTick(ctx);
    const transitionRefreshes = refreshCalls;
    check(!fs.existsSync(statusPath), 'no-project: 无打开工程清除状态文件');
    check(transitionRefreshes <= 1, 'no-project: 进入无工程最多一次切换刷新: ' + transitionRefreshes);

    // 稳态：连续 5 次心跳不得再整面板刷新，状态文件保持不存在
    refreshCalls = 0;
    for (let i = 0; i < 5; i++) {
        ctx.timeOffsetMs += 2000;
        runPendingTick(ctx);
        if (fs.existsSync(statusPath)) {
            check(false, 'no-project: 稳态心跳不应重新写状态文件 (tick ' + i + ')');
        }
    }
    check(refreshCalls === 0, 'no-project: 连续 5 次心跳 refreshState 次数为 0: ' + refreshCalls);

    // 恢复打开一个已保存工程：切回有工程应刷新一次并正确上报文件/docId；之后稳态不再刷新
    const p2 = makeProject(ctx);
    p2.file = new FakeFile(aepA);
    p2.activeItem = new FakeCompItem('原场景', 1920, 1080);
    ctx.app.project = p2;
    ctx.timeOffsetMs += 2000;
    refreshCalls = 0;
    runPendingTick(ctx);
    check(refreshCalls === 1, 'no-project: 恢复工程后刷新一次: ' + refreshCalls);
    check(fs.existsSync(statusPath), 'no-project: 恢复工程后重新上报状态文件');
    let st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const recoveredDocId = st.docId;
    check(st.unsaved === false && norm(st.filePath) === norm(aepA) && norm(st.projectPath) === norm(env.proj) &&
        typeof recoveredDocId === 'string' && recoveredDocId.length > 0,
        'no-project: 恢复工程后状态文件包含 filePath/projectPath/docId: ' + JSON.stringify(st));
    refreshCalls = 0;
    for (let j = 0; j < 3; j++) {
        ctx.timeOffsetMs += 2000;
        runPendingTick(ctx);
    }
    check(refreshCalls === 0, 'no-project: 恢复工程后稳态心跳不再刷新: ' + refreshCalls);
    st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    check(st.docId === recoveredDocId && norm(st.filePath) === norm(aepA), 'no-project: 恢复后稳态心跳保持同一 docId: ' + JSON.stringify(st));

    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'no-project: 面板关闭清理状态文件');
}

// ============================================================================
// Test: RC39 P2-2 未保存工程 A -> 未保存工程 B：备注草稿/星标/手工模块/渲染名不串到新工程
// ============================================================================
function testAeUnsavedSwitchDraftIsolation() {
    const env = makeEnv('ae_unsaved_draft_isolation');
    useV3Config(env);
    const ctx = createAeContext(env, null, '未保存A合成');
    const ui = ctx.ui;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const replaceUnsaved = function (name, compName) {
        const p = makeProject(ctx);
        p.file = null;
        p.name = name;
        p.activeItem = new FakeCompItem(compName, 1920, 1080);
        ctx.app.project = p;
        return p;
    };
    const norm = function (p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); };

    let st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const docA = st.docId;
    check(st.unsaved === true && ui.etRenderName.text === '未保存A合成', 'unsaved-draft: A 初始渲染名跟随当前合成: ' + ui.etRenderName.text);

    // A 中：未保存当前工程备注草稿、星标草稿、手工工程名（渲染名保持自动跟随）
    ui.etCurNote.text = 'DRAFT_A_SECRET';
    ui.ddCurStar.selection = 2; // ☆重点
    setEdit(ui.etModule, '手工模块A');
    setEdit(ui.etCurNote, 'DRAFT_A_SECRET');

    // 切到未保存工程 B（app.project 新对象、file 仍为 null）：tick 自动识别切换并清除 A 的草稿与手填名
    replaceUnsaved('未保存B工程', '未保存B合成');
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const docB = st.docId;
    check(st.unsaved === true && st.title === '未保存B工程' && docB && docB !== docA,
        'unsaved-draft: 未保存 A -> B 重新生成 docId: ' + JSON.stringify({ docA: docA, docB: docB, st: st }));
    check(ui.etCurNote.text === '' && ui.ddCurStar.selection && ui.ddCurStar.selection.index === 0,
        'unsaved-draft: 切到未保存 B 后 A 的未保存备注草稿/星标被清除: ' + JSON.stringify({ note: ui.etCurNote.text, star: ui.ddCurStar.selection }));
    check(ui.etModule.text === '主合成', 'unsaved-draft: 切到未保存 B 后手工模块名重置为主合成: ' + ui.etModule.text);
    check(ui.etRenderName.text === '未保存B合成', 'unsaved-draft: 切到未保存 B 后按新工程 activeItem 重新抓取渲染名: ' + ui.etRenderName.text);
    check(feedbackText(ctx).indexOf('【已保存工程') !== 0, 'unsaved-draft: 切换后不保留 A 的保存反馈: ' + feedbackText(ctx));

    // B 中再次输入草稿并手工改渲染名（关闭自动跟随），切到未保存 C：草稿/手工渲染名都不得带入 C
    ui.etCurNote.text = 'DRAFT_B_SECRET';
    ui.ddCurStar.selection = 3; // 测试
    setEdit(ui.etModule, '手工模块B');
    setEdit(ui.etRenderName, '手工渲染B');
    replaceUnsaved('未保存C工程', '未保存C合成');
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    const docC = JSON.parse(fs.readFileSync(statusPath, 'utf8')).docId;
    check(docC && docC !== docB, 'unsaved-draft: 未保存 B -> C 再次重新生成 docId: ' + docC);
    check(ui.etCurNote.text === '' && ui.ddCurStar.selection && ui.ddCurStar.selection.index === 0,
        'unsaved-draft: B -> C 后 B 的草稿/星标不残留: ' + JSON.stringify({ note: ui.etCurNote.text, star: ui.ddCurStar.selection }));
    check(ui.etModule.text === '主合成' && ui.etRenderName.text !== '手工渲染B',
        'unsaved-draft: B -> C 后手工模块/渲染名不串到 C: ' + JSON.stringify({ mod: ui.etModule.text, render: ui.etRenderName.text }));

    // 在 C 保存：写入的工程/备注/台账不得包含上一工程的 DRAFT_A_SECRET / DRAFT_B_SECRET
    ctx.onDialog = saveDialogHandler({ newName: '未保存C合成' });
    ui.btnSaveMajor.onClick();
    st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    check(st.unsaved === false && st.filePath && fs.existsSync(st.filePath), 'unsaved-draft: C 保存成功: ' + JSON.stringify(st));
    const notesC = readNotesItems(env.proj);
    const ledgerC = ledgerOf(env.proj);
    check(notesC.raw.indexOf('DRAFT_A_SECRET') === -1 && notesC.raw.indexOf('DRAFT_B_SECRET') === -1,
        'unsaved-draft: C 保存后项目笔记不包含上一工程草稿: ' + notesC.raw);
    check(ledgerC.raw.indexOf('DRAFT_A_SECRET') === -1 && ledgerC.raw.indexOf('DRAFT_B_SECRET') === -1,
        'unsaved-draft: C 保存后台账不包含上一工程草稿');
    check(norm(st.filePath).indexOf(norm(env.proj) + '/') === 0, 'unsaved-draft: C 保存文件位于当前项目: ' + st.filePath);

    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'unsaved-draft: 面板关闭清理状态文件');
}

// ============================================================================
// Native render queue (Ctrl+M) auto-link
// ============================================================================
function makeNativeOutputModule(filePath) {
    return {
        _file: filePath ? new FakeFile(filePath) : null,
        get file() { return this._file; },
        set file(f) { this._file = f; }
    };
}
function addNativeRqItem(ctx, modulePaths, status) {
    const oms = (modulePaths || []).map(makeNativeOutputModule);
    const item = {
        id: ++ctx.rqItemSeq,
        comp: new FakeCompItem('原生渲染', 1920, 1080),
        status: status === undefined ? RQ_STATUS.QUEUED : status,
        _oms: oms,
        get numOutputModules() { return this._oms.length; },
        outputModule: function (i) { return this._oms[i - 1] || null; }
    };
    ctx.renderQueue.push(item);
    return item;
}
function touchRendered(filePath, content, mtimeMs) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content === undefined ? 'rendered' : content);
    if (mtimeMs) {
        const d = new RealDate(mtimeMs);
        fs.utimesSync(filePath, d, d);
    }
    return filePath;
}

function testAeNativeRenderQueueSingleMultiModuleAndDedupe() {
    const env = makeEnv('ae_native_single');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const inPath = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '原生单文件.mp4');
    const outPath = path.join(env.base, 'native_external', '原生输出_项目外.mov');
    const item = addNativeRqItem(ctx, [inPath, outPath], RQ_STATUS.RENDERING);

    // 1) RENDERING：仅捕获上下文，不写台账
    runPendingTick(ctx);
    check(!ledgerOf(env.proj).exists, 'RQ RENDERING 不写台账');

    // 2) DONE：两个输出模块都落盘 -> 两条 confirmed output（项目内 rel + 项目外 abs）
    touchRendered(inPath, 'native-mp4', RealDate.now());
    touchRendered(outPath, 'external-mov', RealDate.now());
    item.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    let lg = ledgerOf(env.proj);
    check(lg.lines.length === 2, 'RQ DONE 多输出模块写两条台账: ' + lg.lines.length + ' raw=' + lg.raw);
    const evIn = lg.events.find(e => e && e.produced && e.produced.kind === 'file' && !e.produced.external);
    const evOut = lg.events.find(e => e && e.produced && e.produced.kind === 'file' && e.produced.external);
    check(!!evIn && !!evOut, 'RQ 项目内/项目外两条均记录');
    check(evIn.type === 'output' && evIn.host === 'ae' && evIn.action === 'ae_render' && evIn.state === 'confirmed' && evIn.linkedBy === 'auto',
        'RQ 事件字段 action/state/linkedBy: ' + JSON.stringify(evIn));
    check(evIn.source && evIn.source.relPath === '03_AE合成工程/01_主工程文件/KHXM_AE_原场景_V01_张三.aep' && evIn.source.kind === 'AE' && evIn.source.contentName === '原场景',
        'RQ 绑定渲染开始工程为 source: ' + JSON.stringify(evIn.source));
    check(evIn.produced.relPath === '03_AE合成工程/06_AE渲染输出/原生单文件.mp4' && evIn.produced.ext === 'mp4'
        && evIn.produced.size === Buffer.byteLength('native-mp4') && evIn.produced.mtimeMs > 0 && evIn.produced.fp && evIn.produced.fp.size === evIn.produced.size,
        'RQ 项目内 produced relPath/ext/size/fp: ' + JSON.stringify(evIn.produced));
    check(evOut.produced.absPath && evOut.produced.absPath.indexOf('\\') === -1 && evOut.produced.absPath.toLowerCase().endsWith('/native_external/原生输出_项目外.mov')
        && evOut.produced.ext === 'mov' && evOut.produced.size === Buffer.byteLength('external-mov') && evOut.produced.fp && evOut.produced.fp.size === evOut.produced.size,
        'RQ 项目外 produced external/absPath/size/fp: ' + JSON.stringify(evOut.produced));
    check(evOut.source && evOut.source.relPath === evIn.source.relPath, 'RQ 项目外同样绑定当前工程 source');

    // 3) 同一 item 持续 DONE 重复轮询：不重复追加
    ctx.timeOffsetMs += 1000;
    runPendingTick(ctx);
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 2, 'RQ 重复轮询 DONE 不重复登记: ' + ledgerOf(env.proj).lines.length);

    // 4) 软件重启（新面板上下文）同一完成 item/同一文件：按已写台账签名去重
    const ctx2 = createAeContext(env, initialAep, '原场景');
    addNativeRqItem(ctx2, [inPath, outPath], RQ_STATUS.DONE);
    runPendingTick(ctx2);
    check(ledgerOf(env.proj).lines.length === 2, 'RQ 重启后重复 DONE 不重复登记: ' + ledgerOf(env.proj).lines.length);

    // 5) 重渲染覆盖同一路径且 mtime/size 变化 -> 视为新产出，允许再登记
    ctx2.timeOffsetMs += 1000;
    const item2 = addNativeRqItem(ctx2, [inPath], RQ_STATUS.RENDERING);
    runPendingTick(ctx2);
    touchRendered(inPath, 'native-mp4-rendered-again', RealDate.now() + 1000);
    item2.status = RQ_STATUS.DONE;
    runPendingTick(ctx2);
    check(ledgerOf(env.proj).lines.length === 3, 'RQ 重渲染新 mtime/size 追加新事件: ' + ledgerOf(env.proj).lines.length);
}

function testAeNativeRenderQueueSequenceTemplateAndMissing() {
    const env = makeEnv('ae_native_seq');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const seqDir = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '原生序列');
    const template = path.join(seqDir, '动画_[####].png');
    const item = addNativeRqItem(ctx, [template], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    const now = RealDate.now();
    touchRendered(path.join(seqDir, '动画_0001.png'), 'frame-1', now - 1000);
    touchRendered(path.join(seqDir, '动画_0002.png'), 'frame-22', now - 500);
    touchRendered(path.join(seqDir, '动画_0003.png'), 'frame-333', now);
    touchRendered(path.join(seqDir, '动画_0000.png'), 'old-frame', now - 3600 * 1000);
    touchRendered(path.join(seqDir, '别的_0001.png'), 'other', now);
    touchRendered(path.join(seqDir, '动画_bad.png'), 'bad', now);
    item.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    let lg = ledgerOf(env.proj);
    check(lg.lines.length === 1, 'RQ 模板序列登记为一条: ' + lg.lines.length + ' raw=' + lg.raw);
    const ev = lg.events[0];
    check(ev && ev.action === 'ae_render' && ev.state === 'confirmed' && ev.produced && ev.produced.kind === 'sequence',
        'RQ 模板序列 produced.kind=sequence: ' + JSON.stringify(ev && ev.produced));
    const p = ev.produced || {};
    check(p.dir === '03_AE合成工程/06_AE渲染输出/原生序列' && p.prefix === '动画_' && p.ext === 'png',
        'RQ 序列 dir/prefix/ext: ' + JSON.stringify({ d: p.dir, pre: p.prefix, ext: p.ext }));
    check(p.frameCount === 3 && p.first === '动画_0001.png' && p.last === '动画_0003.png',
        'RQ 序列仅统计新鲜帧/首末帧: ' + JSON.stringify({ c: p.frameCount, f: p.first, l: p.last }));
    check(p.size === Buffer.byteLength('frame-1') + Buffer.byteLength('frame-22') + Buffer.byteLength('frame-333') && p.fp && p.fp.size === p.size,
        'RQ 序列总大小/fp: ' + JSON.stringify({ s: p.size, fp: p.fp }));
    ctx.timeOffsetMs += 1000;
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 1, 'RQ 序列重复轮询不重复: ' + ledgerOf(env.proj).lines.length);

    // 模板 DONE 但没有任何匹配帧：保留模板路径并标记缺失（size 0），不伪造帧
    const missTemplate = path.join(seqDir, '缺失_[####].png');
    const itemMiss = addNativeRqItem(ctx, [missTemplate], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    itemMiss.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    lg = ledgerOf(env.proj);
    check(lg.lines.length === 2, 'RQ 模板无匹配仍保留一条: ' + lg.lines.length + ' raw=' + lg.raw);
    const evMiss = lg.events[1];
    check(evMiss && evMiss.produced && evMiss.produced.kind === 'file' && evMiss.produced.size === 0
        && evMiss.produced.mtimeMs > 0 && evMiss.produced.relPath === '03_AE合成工程/06_AE渲染输出/原生序列/缺失_[####].png',
        'RQ 模板无匹配记录模板路径 size0 不伪造: ' + JSON.stringify(evMiss && evMiss.produced));

    // 面板刚打开就已是 DONE 且只有旧文件：不当作本次渲染登记
    const ctx2 = createAeContext(env, initialAep, '原场景');
    const oldFile = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '旧队列输出.mp4');
    touchRendered(oldFile, 'old', RealDate.now() - 3600 * 1000);
    addNativeRqItem(ctx2, [oldFile], RQ_STATUS.DONE);
    const oldDir = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '旧序列');
    touchRendered(path.join(oldDir, '旧_[####]_0001.png'), 'old', RealDate.now() - 3600 * 1000);
    addNativeRqItem(ctx2, [path.join(oldDir, '旧_[####].png')], RQ_STATUS.DONE);
    runPendingTick(ctx2);
    check(ledgerOf(env.proj).lines.length === 2, 'RQ fresh DONE 旧文件不登记: ' + ledgerOf(env.proj).lines.length);
}

function testAeNativeRenderQueueStoppedAndExceptionIsolation() {
    const env = makeEnv('ae_native_fail');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const outPath = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '失败不记.mp4');
    const item = addNativeRqItem(ctx, [outPath], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    touchRendered(outPath, 'partial', RealDate.now());
    item.status = RQ_STATUS.USER_STOPPED;
    runPendingTick(ctx);
    check(!ledgerOf(env.proj).exists, 'RQ USER_STOPPED 不登记');
    item.status = RQ_STATUS.DONE; // 停止后直接 DONE（本次无新 RENDERING）也不登记
    runPendingTick(ctx);
    check(!ledgerOf(env.proj).exists, 'RQ STOPPED -> DONE 不登记');
    item.status = RQ_STATUS.ERR_STOPPED;
    runPendingTick(ctx);
    check(!ledgerOf(env.proj).exists, 'RQ ERR_STOPPED 不登记');

    // 单个坏 item / 坏 outputModule 抛异常：不打断心跳调度，也不影响其它 item
    const badItem = {
        id: 99001,
        get status() { throw new Error('status boom'); }
    };
    ctx.renderQueue.push(badItem);
    const badModItem = addNativeRqItem(ctx, [], RQ_STATUS.RENDERING);
    badModItem._oms = [{
        get file() { throw new Error('file boom'); }
    }];
    badModItem.outputModule = function () { return this._oms[0]; };
    const goodPath = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '异常隔离正常输出.mp4');
    const goodItem = addNativeRqItem(ctx, [goodPath], RQ_STATUS.RENDERING);
    const tasksBefore = ctx.tasks.length;
    let tickErr = null;
    try { runPendingTick(ctx); } catch (e) { tickErr = e; }
    check(tickErr === null, 'RQ 坏 item 不影响心跳 tick 执行: ' + (tickErr && tickErr.message));
    const activeTickAfterErr = findPendingTask(ctx, '__pstQnStatusTick');
    check(ctx.tasks.length === tasksBefore && !!activeTickAfterErr && activeTickAfterErr.repeat === true,
        'RQ 异常后重复心跳任务仍有效且不重复新增');
    touchRendered(goodPath, 'good-output', RealDate.now());
    goodItem.status = RQ_STATUS.DONE;
    badModItem.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    const lg = ledgerOf(env.proj);
    check(lg.lines.length === 1 && lg.events[0] && lg.events[0].produced && lg.events[0].produced.relPath === '03_AE合成工程/06_AE渲染输出/异常隔离正常输出.mp4',
        'RQ 坏 outputModule 不影响其它 item 正常登记: ' + lg.raw);
}

function testAeNativeRenderQueueUnsavedAndProjectSwitchBinding() {
    const env = makeEnv('ae_native_unsaved');
    useV3Config(env);
    const ctx = createAeContext(env, null, '未命名合成');
    ctx.app.project.name = '未保存原生渲染工程';
    const outPath = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '未保存绑定_项目A.mp4');
    const item = addNativeRqItem(ctx, [outPath], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    // 渲染开始后切项目下拉到项目 B：完成时仍归到渲染开始捕获的项目 A，不写错项目
    selectProjectByName(ctx, path.basename(env.projB));
    touchRendered(outPath, 'unsaved-project-output', RealDate.now());
    item.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    const lgA = ledgerOf(env.proj);
    const lgB = ledgerOf(env.projB);
    check(lgA.lines.length === 1, 'RQ 未保存工程绑定渲染开始项目 A: ' + lgA.raw);
    check(!lgB.exists, 'RQ 渲染中途切项目 B 不写错项目 B');
    const ev = lgA.events[0];
    check(ev && ev.type === 'output' && ev.action === 'ae_render' && ev.source === null,
        'RQ 未保存工程 source=null（不伪造工程路径）: ' + JSON.stringify(ev));
    check(ev.produced && ev.produced.relPath === '03_AE合成工程/06_AE渲染输出/未保存绑定_项目A.mp4',
        'RQ 未保存绑定项目 A relPath 正确: ' + JSON.stringify(ev.produced));
    // 未保存 docId 仍在状态文件中稳定上报，供保存后待迁移备注使用（RC38 机制未被破坏）
    const stPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const st = JSON.parse(fs.readFileSync(stPath, 'utf8'));
    check(st.unsaved === true && !!st.docId && Array.isArray(st.docs) && st.docs[0].docId === st.docId,
        'RQ 原生渲染不破坏未保存工程 docId/状态上报: ' + JSON.stringify(st));
}

function testAeNativeRenderQueueRerenderFreshBaselineAndLedgerCache() {
    const env = makeEnv('ae_native_rerender');
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const initialAep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, initialAep, '原场景');
    const outPath = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '快速重渲染.mp4');
    const item = addNativeRqItem(ctx, [outPath], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    touchRendered(outPath, 'v1', RealDate.now());
    item.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 1, 'P3-3 首次 DONE 登记: ' + ledgerOf(env.proj).lines.length);

    // P3-3a 两次轮询之间重渲染完成且状态仍为 DONE（未观察到 QUEUED/RENDERING）：输出 mtime/size 变化 → 视为新产出
    touchRendered(outPath, 'v2-rerender-longer-content', RealDate.now() + 1000);
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 2, 'P3-3 DONE->DONE 输出 sig 变化触发重新登记: ' + ledgerOf(env.proj).lines.length);
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 2, 'P3-3 输出未变化时重复轮询不重复登记: ' + ledgerOf(env.proj).lines.length);

    // P3-3b DONE -> QUEUED -> DONE（渲染全程落在两次轮询之间，未观察到 RENDERING）
    item.status = RQ_STATUS.QUEUED;
    runPendingTick(ctx);
    touchRendered(outPath, 'v3-queued-then-done-between-polls', RealDate.now() + 2000);
    item.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 3, 'P3-3 DONE->QUEUED->DONE 未观察 RENDERING 仍登记: ' + ledgerOf(env.proj).lines.length);
    runPendingTick(ctx);
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 3, 'P3-3 重渲染后连续轮询不重复: ' + ledgerOf(env.proj).lines.length);

    // P3-4a 长动画 freshDone：入队时捕获旧帧快照，渲染期间无轮询；完成帧 mtime 均早于 15s 窗口也应按差异完整登记
    const longDir = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '长动画');
    const longTpl = path.join(longDir, '长动画_[####].png');
    const now = RealDate.now();
    touchRendered(path.join(longDir, '长动画_0001.png'), 'old-frame-1', now - 3600 * 1000);
    const seqItem = addNativeRqItem(ctx, [longTpl], RQ_STATUS.QUEUED);
    runPendingTick(ctx); // 捕获渲染前旧输出快照
    touchRendered(path.join(longDir, '长动画_0001.png'), 'new-frame-1-a', now - 120000);
    touchRendered(path.join(longDir, '长动画_0002.png'), 'new-frame-2-bb', now - 100000);
    touchRendered(path.join(longDir, '长动画_0003.png'), 'new-frame-3-ccc', now - 80000);
    seqItem.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    let lg = ledgerOf(env.proj);
    check(lg.lines.length === 4, 'P3-4 长动画 freshDone 基线差异登记一条: ' + lg.lines.length + ' raw=' + lg.raw);
    const evLong = lg.events[lg.events.length - 1];
    const pLong = evLong && evLong.produced || {};
    const expectLongSize = Buffer.byteLength('new-frame-1-a') + Buffer.byteLength('new-frame-2-bb') + Buffer.byteLength('new-frame-3-ccc');
    check(pLong.kind === 'sequence' && pLong.dir === '03_AE合成工程/06_AE渲染输出/长动画' && pLong.prefix === '长动画_'
        && pLong.frameCount === 3 && pLong.first === '长动画_0001.png' && pLong.last === '长动画_0003.png' && pLong.size === expectLongSize
        && pLong.mtimeMs === now - 80000,
        'P3-4 长动画按渲染前快照差异识别全部 3 帧（不依赖 15s 窗口）: ' + JSON.stringify(pLong));

    // P3-4b 无入队快照但台账已有同目录同前缀历史序列：按历史 mtime 基线识别刷新帧（仍早于 15s 窗口）
    const ctx2 = createAeContext(env, initialAep, '原场景');
    touchRendered(path.join(longDir, '长动画_0001.png'), 're-1', now - 70000);
    touchRendered(path.join(longDir, '长动画_0002.png'), 're-22', now - 60000);
    touchRendered(path.join(longDir, '长动画_0003.png'), 're-333', now - 50000);
    addNativeRqItem(ctx2, [longTpl], RQ_STATUS.DONE);
    runPendingTick(ctx2);
    lg = ledgerOf(env.proj);
    check(lg.lines.length === 5, 'P3-4 无入队快照时按台账序列基线登记: ' + lg.lines.length + ' raw=' + lg.raw);
    const pLedger = (lg.events[lg.events.length - 1] || {}).produced || {};
    check(pLedger.kind === 'sequence' && pLedger.frameCount === 3 && pLedger.size === Buffer.byteLength('re-1') + Buffer.byteLength('re-22') + Buffer.byteLength('re-333')
        && pLedger.mtimeMs === now - 50000,
        'P3-4 台账基线识别全部 3 帧（mtime 早于 15s 窗口）: ' + JSON.stringify(pLedger));
    runPendingTick(ctx2);
    check(ledgerOf(env.proj).lines.length === 5, 'P3-4 基线差异登记后重复轮询不重复: ' + ledgerOf(env.proj).lines.length);

    // P3-6 同一轮询多队列项：台账签名缓存命中/追加后（stub File 支持 seek 走增量尾部）两文件均登记且不重复、不误用旧缓存
    const ctx3 = createAeContext(env, initialAep, '原场景');
    const fileA = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '队列项A.mp4');
    const fileB = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '队列项B.mp4');
    const itemA = addNativeRqItem(ctx3, [fileA], RQ_STATUS.RENDERING);
    const itemB = addNativeRqItem(ctx3, [fileB], RQ_STATUS.RENDERING);
    runPendingTick(ctx3);
    touchRendered(fileA, 'queue-a-output', RealDate.now());
    touchRendered(fileB, 'queue-b-output-longer', RealDate.now());
    itemA.status = RQ_STATUS.DONE;
    itemB.status = RQ_STATUS.DONE;
    runPendingTick(ctx3);
    lg = ledgerOf(env.proj);
    check(lg.lines.length === 7 && !!lg.events[5].produced.fp && !!lg.events[6].produced.fp,
        'P3-6 同轮询两项 DONE 均登记（台账缓存/增量尾部不丢事件）: ' + lg.lines.length + ' raw=' + lg.raw);
    // 队列项移除后无 id 新项同索引：不继承旧队列项状态，正常识别新 DONE 文件
    ctx3.renderQueue.length = 0;
    runPendingTick(ctx3);
    const fileC = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '队列项C.mp4');
    const itemNoId = {
        comp: new FakeCompItem('同位置无ID队列项', 1920, 1080),
        status: RQ_STATUS.DONE,
        _oms: [makeNativeOutputModule(fileC)],
        get numOutputModules() { return this._oms.length; },
        outputModule: function (i) { return this._oms[i - 1] || null; }
    };
    touchRendered(fileC, 'queue-c-after-churn', RealDate.now());
    ctx3.renderQueue.push(itemNoId);
    runPendingTick(ctx3);
    lg = ledgerOf(env.proj);
    check(lg.lines.length === 8, 'P3-6 队列移除/无 id 新项不误用旧状态且正常登记: ' + lg.lines.length + ' raw=' + lg.raw);
}

// ============================================================================
// RC39 A: 面板不重开切换工程自动识别 + 渲染队列作用域隔离/切换后基线
// ============================================================================
function testAeProjectSwitchAutoRefreshAndRqIsolation() {
    const env = makeEnv('ae_project_switch_rq');
    useV3Config(env);
    const srcA = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const srcB = path.join(env.projB, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcA, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(srcB, 'KHXB_AE_第二项目_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景');
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const readStatus = function () { return JSON.parse(fs.readFileSync(statusPath, 'utf8')); };
    const norm = function (p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); };
    const queueA = ctx.renderQueue;
    const queueB = [];
    const pushItem = function (queue, modulePaths, status) {
        const oms = (modulePaths || []).map(makeNativeOutputModule);
        const item = {
            id: ++ctx.rqItemSeq,
            comp: new FakeCompItem('原生渲染', 1920, 1080),
            status: status === undefined ? RQ_STATUS.QUEUED : status,
            _oms: oms,
            get numOutputModules() { return this._oms.length; },
            outputModule: function (i) { return this._oms[i - 1] || null; }
        };
        queue.push(item);
        return item;
    };
    const makeRqView = function (queue) {
        return {
            get numItems() { return queue.length; },
            item: function (i) { return queue[i - 1] || null; }
        };
    };
    // 真实 AE 里切换工程后 app.project 是另一个工程（队列 item id 各自从 1 开始编号）；用独立队列数组模拟
    const makeSwitchedProject = function (filePath, queue, name) {
        return {
            file: filePath ? new FakeFile(filePath) : null,
            activeItem: new FakeCompItem('原生渲染', 1920, 1080),
            name: name || '',
            renderQueue: makeRqView(queue),
            save: function () {}
        };
    };
    const outOldA = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '旧工程A已完成.mp4');
    const outNewA = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', 'A切回后新渲染.mp4');
    const outOldB = path.join(env.projB, '03_AE合成工程', '06_AE渲染输出', '旧工程B已完成.mp4');
    const outNewB = path.join(env.projB, '03_AE合成工程', '06_AE渲染输出', 'B切过来后新渲染.mp4');

    // 工程 A（面板打开时的 app.project）：队列里一个正在渲染的项（id=1）
    const itemRenderingA = pushItem(queueA, [outOldA], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    let st = readStatus();
    const docA = st.docId;
    check(st.unsaved === false && norm(st.filePath) === norm(aepA) && norm(st.projectPath) === norm(env.proj) && st.projectName === path.basename(env.proj),
        'switchA+: 初始工程 A 状态正确: ' + JSON.stringify(st));

    // 在 AE 中 File→Open 切到工程 B：新 app.project 对象；B 的队列已有一个旧的 DONE 项（id 恰好与 A 的项同为 1）
    pushItem(queueB, [outOldB], RQ_STATUS.DONE);
    touchRendered(outOldB, 'old-b-output', RealDate.now() - 3600 * 1000);
    ctx.app.project = makeSwitchedProject(aepB, queueB, '第二项目');
    // 不关闭/重开面板，只跑一次心跳 tick（约 2 秒内自动识别）
    runPendingTick(ctx);
    st = readStatus();
    const docB = st.docId;
    check(st.unsaved === false && norm(st.filePath) === norm(aepB) && !!docB && docB !== docA,
        'switchA+: 面板不重开，切到工程 B 后心跳内状态文件更新为 B 且 docId 重新生成: ' + JSON.stringify({ docA: docA, docB: docB, st: st }));
    check(norm(st.projectPath) === norm(env.projB) && st.projectName === path.basename(env.projB),
        'switchA+: 切到工程 B 后面板自动重新识别项目并上报 B 的 projectPath/projectName: ' + JSON.stringify(st));
    check(st.activeAtMs > 0 && Array.isArray(st.docs) && st.docs.length === 1 && norm(st.docs[0].filePath) === norm(aepB)
        && st.docs[0].docId === docB && st.docs[0].active === true && st.activeDocId === docB,
        'switchA+: 状态 docs/activeDocId 跟随切换为工程 B: ' + JSON.stringify(st.docs));
    check(String(ctx.ui.txtCurDoc.text || '').indexOf(path.basename(env.projB)) !== -1 || String(ctx.ui.txtCurDoc.text || '').indexOf('KHXB') !== -1,
        'switchA+: 面板当前打开工程信息自动刷新为工程 B: ' + ctx.ui.txtCurDoc.text);
    check(!ledgerOf(env.proj).exists && !ledgerOf(env.projB).exists,
        'switchA+: 切换后旧工程 A 的 RENDERING 记录不串到 B 同 id 项，B 旧 DONE 项仅作基线不登记: A=' + ledgerOf(env.proj).raw + ' B=' + ledgerOf(env.projB).raw);

    // 工程 B 原生 Ctrl+M 渲染完成：登记到 B（source 为 B 的工程）
    const itemRenderB = pushItem(queueB, [outNewB], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    touchRendered(outNewB, 'new-b-render-output', RealDate.now());
    itemRenderB.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    let lgB = ledgerOf(env.projB);
    let lgA = ledgerOf(env.proj);
    check(lgB.lines.length === 1 && !lgA.exists,
        'switchA+: 新工程 B 原生渲染 DONE 只登记到 B，不写旧工程 A: B=' + lgB.lines.length + ' A=' + lgA.raw);
    const evB = lgB.events[0] || {};
    check(evB.type === 'output' && evB.action === 'ae_render' && evB.produced
        && evB.produced.relPath === '03_AE合成工程/06_AE渲染输出/B切过来后新渲染.mp4'
        && evB.source && evB.source.relPath === '03_AE合成工程/01_主工程文件/KHXB_AE_第二项目_V01_张三.aep',
        'switchA+: B 产出绑定 B 的工程 source/relPath: ' + JSON.stringify(evB));
    check(!lgB.events.some(e => e && e.produced && String(e.produced.relPath || '').indexOf('旧工程B已完成') !== -1),
        'switchA+: B 旧 DONE 项未被登记: ' + lgB.raw);
    ctx.timeOffsetMs += 1000;
    runPendingTick(ctx);
    check(ledgerOf(env.projB).lines.length === 1, 'switchA+: B 重复轮询不重复登记: ' + ledgerOf(env.projB).lines.length);

    // 切回工程 A（新的 app.project 对象；A 队列里原 RENDERING 项在切换前已变成旧 DONE）
    touchRendered(outOldA, 'old-a-output', RealDate.now() - 3600 * 1000);
    itemRenderingA.status = RQ_STATUS.DONE;
    ctx.app.project = makeSwitchedProject(aepA, queueA, '原场景');
    runPendingTick(ctx);
    st = readStatus();
    const docA2 = st.docId;
    check(st.unsaved === false && norm(st.filePath) === norm(aepA) && norm(st.projectPath) === norm(env.proj)
        && st.projectName === path.basename(env.proj) && !!docA2 && docA2 !== docB,
        'switchA+: 切回工程 A 同样在一次心跳内自动识别并上报 A: ' + JSON.stringify({ docB: docB, docA2: docA2, st: st }));
    check(!ledgerOf(env.proj).exists, 'switchA+: 切回 A 时 A 旧 DONE 项不登记: ' + ledgerOf(env.proj).raw);
    const itemNewA = pushItem(queueA, [outNewA], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    touchRendered(outNewA, 'new-a-after-return', RealDate.now());
    itemNewA.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    lgA = ledgerOf(env.proj);
    check(lgA.lines.length === 1 && lgA.events[0] && lgA.events[0].produced
        && lgA.events[0].produced.relPath === '03_AE合成工程/06_AE渲染输出/A切回后新渲染.mp4'
        && lgA.events[0].source && lgA.events[0].source.relPath === '03_AE合成工程/01_主工程文件/KHXM_AE_原场景_V01_张三.aep',
        'switchA+: 切回 A 后新渲染 DONE 正确登记到 A: ' + lgA.raw);
    check(ledgerOf(env.projB).lines.length === 1, 'switchA+: 切回 A 后 B 台账不受影响: ' + ledgerOf(env.projB).lines.length);

    // 宿主复用同一个 app.project 包装对象、仅 file 变化（已保存 A → 已保存 B）：同样触发作用域切换与基线，不串项目
    const projAObj2 = ctx.app.project;
    projAObj2.file = new FakeFile(aepB);
    projAObj2.renderQueue = makeRqView(queueB);
    runPendingTick(ctx);
    st = readStatus();
    check(norm(st.filePath) === norm(aepB) && norm(st.projectPath) === norm(env.projB) && st.docId && st.docId !== docA2,
        'switchA+: 同一 app.project 对象切换文件路径也自动识别为工程 B: ' + JSON.stringify(st));
    check(ledgerOf(env.proj).lines.length === 1 && ledgerOf(env.projB).lines.length === 1,
        'switchA+: 同对象切到 B 后 B 队列现有 DONE 项仅作基线不重复/不串登记: A=' + ledgerOf(env.proj).lines.length + ' B=' + ledgerOf(env.projB).lines.length);

    // 切到未保存新工程：不重开面板也自动识别为 unsaved:true + 新 docId，不沿用上一个工程 docId
    const docBeforeUnsaved = st.docId;
    ctx.app.project = makeSwitchedProject(null, [], '未保存新工程');
    runPendingTick(ctx);
    st = readStatus();
    check(st.unsaved === true && st.filePath === '' && st.title === '未保存新工程' && !!st.docId && st.docId !== docBeforeUnsaved,
        'switchA+: 切到未保存新工程无需重开面板即可识别上报: ' + JSON.stringify(st));
    check(Array.isArray(st.docs) && st.docs.length === 1 && st.docs[0].unsaved === true && st.docs[0].docId === st.docId && st.docs[0].title === '未保存新工程',
        'switchA+: 未保存新工程 docs 标记 unsaved/active 且与顶层一致: ' + JSON.stringify(st.docs));

    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'switchA+: 面板关闭清理状态文件');
}

// ============================================================================
// RC41: 状态心跳调度可靠性（repeat=true 主任务 + 兜底链 + watchdog + 重入保护）
// ============================================================================
function testAeRc41StatusSchedulingReliability() {
    const env = makeEnv('ae_rc41_sched');
    useV3Config(env);
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const statusDir = path.join(env.appdata, '项目规范助手');
    const statusPath = path.join(statusDir, 'current_engineering_ae.json');
    const readMirror = () => JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const st0 = readMirror();
    const instPath = path.join(statusDir, 'current_engineering_ae.' + st0.instanceId + '.json');
    const readInst = () => JSON.parse(fs.readFileSync(instPath, 'utf8'));
    const api = ctx.api;
    const countTasks = (marker, activeOnly) => ctx.tasks.filter(t => t.code.indexOf(marker) !== -1 && (!activeOnly || !t.cancelled)).length;

    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    check(!!tick0 && tick0.repeat === true && tick0.delayMs === 2000, 'RC41 主心跳使用 repeat=true 每 2s 重复任务: ' + JSON.stringify(tick0 && { delay: tick0.delayMs, repeat: tick0.repeat }));
    check(!!wd0 && wd0.repeat === true && wd0.delayMs === 5000 && wd0.code !== tick0.code, 'RC41 watchdog 使用独立 code 的 repeat=true 每 5s 任务: ' + JSON.stringify(wd0 && { delay: wd0.delayMs, repeat: wd0.repeat }));
    check(typeof tick0.id === 'number' && tick0.id > 0 && typeof wd0.id === 'number' && wd0.id > 0 && tick0.id !== wd0.id,
        'RC42 主心跳与 watchdog 保存各自的数字 taskID: ' + JSON.stringify({ tickId: tick0.id, wdId: wd0.id }));
    const pulse0 = findPendingPulse(ctx);
    check(!!pulse0 && pulse0.repeat === true && pulse0.delayMs === 15000 && typeof pulse0.id === 'number' && pulse0.id > 0 &&
        pulse0.id !== tick0.id && pulse0.id !== wd0.id && typeof ctx.sandbox.$.global.__pstQnStatusPulse === 'function',
        'RC44 启动挂独立周期 probe pulse（repeat 15s、独立 code/数字 id）: ' +
        JSON.stringify(pulse0 && { id: pulse0.id, delayMs: pulse0.delayMs, repeat: pulse0.repeat }));
    const bootProbes0 = pendingProbeTasks(ctx);
    const bootProbeDelays = [3000, 8000, 15000, 30000, 60000];
    check(bootProbes0.length === 1 && bootProbes0[0].repeat === false && bootProbes0[0].delayMs === bootProbeDelays[0] &&
        typeof bootProbes0[0].id === 'number' && bootProbes0[0].id > 0 && probeTagOf(bootProbes0[0]) === 'boot-1' &&
        api.getTimers().probeCount === 1 && api.getTimers().chainBootNextIdx === 1 &&
        api.getTimers().probePulseId === (pulse0 ? pulse0.id : -1),
        'RC44 启动链式阶梯只预排第一步 boot probe（3s 一次性数字 id，后续步骤上一条触发后再排）: ' +
        JSON.stringify({ boot: bootProbes0.map(t => ({ id: t.id, delayMs: t.delayMs, tag: probeTagOf(t) })), pulseId: pulse0 && pulse0.id }));
    const startupTaskCount = ctx.tasks.length;
    check(startupTaskCount === 4 && countTasks('__pstQnStatusTick', true) === 1 && countTasks('__pstQnStatusWatchdog', true) === 1 &&
        countTasks('__pstQnStatusPulse', true) === 1,
        'RC41 启动安排主心跳+watchdog+probe pulse 三个重复任务 + RC44 链首 1 个一次性 boot probe: ' +
        JSON.stringify(ctx.tasks.map(t => ({ id: t.id, d: t.delayMs, r: t.repeat }))));
    check(ctx.badCancelCalls.length === 0, 'RC42 启动过程无字符串 cancelTask 调用: ' + JSON.stringify(ctx.badCancelCalls));
    check(typeof ctx.sandbox.$.global.__pstQnStatusTick === 'function' && typeof ctx.sandbox.$.global.__pstQnStatusWatchdog === 'function',
        'RC41 心跳/watchdog 回调挂载到 $.global');

    // 重复心跳 tick 不新增任务；心跳 60s 门限内不写盘、到期写实例文件
    const t0 = readInst().updatedAtMs;
    const mirrorRaw0 = fs.readFileSync(statusPath, 'utf8');
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    runPendingTick(ctx);
    check(ctx.tasks.length === startupTaskCount && countTasks('__pstQnStatusTick', true) === 1, 'RC41 重复心跳 tick 不新增/不叠加任务: ' + ctx.tasks.length);
    check(readInst().updatedAtMs === t0, 'RC41 心跳 60s 门限内同项目 tick 不写状态文件: ' + JSON.stringify({ t0, now: readInst().updatedAtMs }));
    ctx.timeOffsetMs += 59000;
    runPendingTick(ctx);
    const t1 = readInst().updatedAtMs;
    check(t1 > t0, 'RC41 心跳满 60s 刷新实例文件 updatedAtMs: ' + JSON.stringify({ t0, t1 }));
    check(fs.readFileSync(statusPath, 'utf8') === mirrorRaw0, 'RC41 心跳只写实例文件，不重写固定名镜像');

    // 模拟 AE 忙丢多拍（心跳/主 tick 超过 6.5s 未跑）→ watchdog 恢复主重复任务并补跑 catch-up
    const tasksBeforeWd = ctx.tasks.length;
    const cancelledBeforeWd = ctx.cancelledTasks.length;
    const pulseBeforeWd = findPendingPulse(ctx);
    ctx.timeOffsetMs += 70000;
    const instBeforeCatchup = readInst().updatedAtMs;
    runPendingWatchdog(ctx);
    const tickAfterWd = findPendingTask(ctx, '__pstQnStatusTick');
    const pulseAfterWd = findPendingPulse(ctx);
    // 新行为：watchdog 恢复主 tick(+1)，并对称巡检——过期 boot probe 链推进(+1)、过期 pulse 重挂(+1) = +3
    check(ctx.tasks.length === tasksBeforeWd + 3 && !!tickAfterWd && tickAfterWd.repeat === true && tickAfterWd.delayMs === 2000 &&
        !!pulseBeforeWd && !!pulseAfterWd && pulseAfterWd.repeat === true && pulseAfterWd.id !== pulseBeforeWd.id &&
        api.getTimers().probeCount === 1,
        'RC41 watchdog 超过 6.5s 未 tick 时 cancel 旧任务并重装主重复任务（同时巡检重挂过期 pulse/推进 probe 链）: ' +
        JSON.stringify({ before: tasksBeforeWd, after: ctx.tasks.length, tick: tickAfterWd && { repeat: tickAfterWd.repeat, cancelled: tickAfterWd.cancelled }, pulse: [pulseBeforeWd && pulseBeforeWd.id, pulseAfterWd && pulseAfterWd.id] }));
    check(ctx.cancelledTasks.slice(cancelledBeforeWd).indexOf(tick0.id) !== -1 && ctx.badCancelCalls.length === 0,
        'RC42 watchdog 重装前用数字 taskID cancelTask 旧主任务: ' + JSON.stringify(ctx.cancelledTasks.slice(cancelledBeforeWd)));
    check(typeof tickAfterWd.id === 'number' && tickAfterWd.id > 0 && tickAfterWd.id !== tick0.id,
        'RC42 watchdog 重装主任务保存新数字 taskID: ' + JSON.stringify({ old: tick0.id, now: tickAfterWd.id }));
    check(readInst().updatedAtMs > instBeforeCatchup, 'RC41 watchdog 触发 catch-up tick 立即补跑状态上报: ' + JSON.stringify({ before: instBeforeCatchup, after: readInst().updatedAtMs }));

    // 非过期 watchdog 不重复调度、不自激
    const tasksBeforeWd2 = ctx.tasks.length;
    const cancelledBeforeWd2 = ctx.cancelledTasks.length;
    const instBeforeWd2 = readInst().updatedAtMs;
    runPendingWatchdog(ctx);
    check(ctx.tasks.length === tasksBeforeWd2 && ctx.cancelledTasks.length === cancelledBeforeWd2 && readInst().updatedAtMs === instBeforeWd2,
        'RC41 watchdog 主 tick 正常时不重装/不自激');

    // 重入保护：上一轮 tick 未结束时嵌套触发 tick 被跳过，不递归/不叠加
    const nestedOut = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '重入保护.mp4');
    addNativeRqItem(ctx, [nestedOut], RQ_STATUS.QUEUED);
    const rqView = ctx.app.project.renderQueue;
    const origRqItem = rqView.item;
    let itemCalls = 0;
    let nestedErr = null;
    rqView.item = function (i) {
        itemCalls += 1;
        if (itemCalls === 1) {
            try { runPendingTick(ctx); } catch (e) { nestedErr = e; }
        }
        return origRqItem.call(this, i);
    };
    ctx.timeOffsetMs += 1000;
    let outerErr = null;
    try { runPendingTick(ctx); } catch (e) { outerErr = e; }
    check(outerErr === null && nestedErr === null && itemCalls === 1,
        'RC41 tick 重入保护：上一轮未结束时跳过嵌套 tick，不叠加: ' + JSON.stringify({ outerErr: String(outerErr), nestedErr: String(nestedErr), itemCalls }));
    rqView.item = origRqItem;
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    check(itemCalls === 1 && !findPendingTask(ctx, '__pstQnStatusTick').cancelled && countTasks('__pstQnStatusTick', true) === 1,
        'RC41 tick 结束 busy 复位，下一轮正常执行且任务不堆叠');

    // 面板关闭：onClose/close 幂等取消两个重复任务并清理自有状态文件
    const tickTaskBeforeClose = findPendingTask(ctx, '__pstQnStatusTick');
    const wdTaskBeforeClose = findPendingTask(ctx, '__pstQnStatusWatchdog');
    ctx.root.onClose();
    check(!fs.existsSync(statusPath) && !fs.existsSync(instPath), 'RC41 面板关闭清理固定名镜像与自身实例文件');
    check(ctx.cancelledTasks.indexOf(tickTaskBeforeClose.id) !== -1 && ctx.cancelledTasks.indexOf(wdTaskBeforeClose.id) !== -1 &&
        ctx.badCancelCalls.length === 0,
        'RC42 面板关闭用数字 taskID cancelTask 取消主心跳与 watchdog 且无字符串调用: ' + JSON.stringify(ctx.cancelledTasks.slice(-4)));
    check(ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null,
        'RC42 面板关闭清理本会话 $.global.__pstQnStatusTimerRegistry');
    const cancelCountAfterFirstClose = ctx.cancelledTasks.length;
    ctx.root.onClose();
    check(ctx.cancelledTasks.length === cancelCountAfterFirstClose, 'RC41 onClose 重复触发幂等（不重复取消/不报错）');
    const oldTickCallbackCode = tickTaskBeforeClose.code;
    const timeAtClose = ctx.timeOffsetMs;
    ctx.app.project.file = null;
    vm.runInContext(oldTickCallbackCode, ctx.sandbox);
    ctx.timeOffsetMs = timeAtClose;
    check(ctx.cancelledTasks.length === cancelCountAfterFirstClose && !fs.existsSync(statusPath),
        'RC42 关闭后旧 gen 回调直接 return：不再按字符串 cancelTask、不写状态文件');
    ctx.app.project.file = new FakeFile(aepA);
    check(ctx.sandbox.$.global.__pstQnStatusTick === undefined || typeof ctx.sandbox.$.global.__pstQnStatusTick === 'function',
        'RC41 关闭后 globals 保留（旧回调进入后 gen 不匹配直接 return）');

    // 兜底：repeat 调度返回 false → 一次性自预约链（同一时刻最多 1 个待触发 tick）
    const envF = makeEnv('ae_rc41_sched_fallback');
    useV3Config(envF);
    const aepF = writeBytes(path.join(envF.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctxF = createAeContext(envF, aepF, '原场景', { scheduleRepeatFail: true });
    const taskCountF = (marker) => ctxF.tasks.filter(t => t.code.indexOf(marker) !== -1);
    const activeTickF = () => findPendingTask(ctxF, '__pstQnStatusTick');
    const activeWdF = () => findPendingTask(ctxF, '__pstQnStatusWatchdog');
    const bootProbesF = pendingProbeTasks(ctxF);
    check(ctxF.tasks.length === 2 + bootProbesF.length && bootProbesF.length === 1 &&
        bootProbesF[0].repeat === false && bootProbesF[0].delayMs === 3000 && probeTagOf(bootProbesF[0]) === 'boot-1' &&
        !!activeTickF() && activeTickF().repeat === false && !!activeWdF() && activeWdF().repeat === false,
        'RC41 repeat 调度返回 false 时回退一次性自预约链（RC44 链首 boot probe 仍挂 1 个）: ' +
        JSON.stringify(ctxF.tasks.map(t => ({ r: t.repeat, d: t.delayMs }))));
    const fallbackTasksStart = ctxF.tasks.length;
    for (let i = 0; i < 3; i++) {
        ctxF.timeOffsetMs += 2000;
        runPendingTick(ctxF);
        if (ctxF.tasks.filter(t => t.code.indexOf('__pstQnStatusTick') !== -1 && !t.cancelled && !t.executed).length !== 1) {
            throw new Error('fallback chain should keep exactly 1 pending tick');
        }
    }
    check(ctxF.tasks.length === fallbackTasksStart + 3, 'RC41 一次性兜底链每个 tick 只预约下一次（3 tick 新增 3 任务）: ' + ctxF.tasks.length);
    check(ctxF.tasks.filter(t => t.code.indexOf('__pstQnStatusTick') !== -1 && !t.cancelled && !t.executed).length === 1, 'RC41 一次性兜底链同一时刻最多 1 个待触发 tick（不堆叠）');
    // 兜底链丢拍：watchdog 恢复 repeat 主任务（repeat 可用后）
    const fallbackActiveTickBefore = activeTickF();
    ctxF.scheduleRepeatFail = false;
    ctxF.timeOffsetMs += 70000;
    const fallbackTasksBeforeWd = ctxF.tasks.length;
    runPendingWatchdog(ctxF);
    const fallbackTickAfter = activeTickF();
    const fallbackPulseAfter = findPendingPulse(ctxF);
    const fallbackProbesAfter = pendingProbeTasks(ctxF).filter(t => t.delayMs === 5000);
    // 新行为：恢复 repeat 主 tick(+1) + 重排 watchdog 一次性兜底(+1) + 过期 boot 链推进(+1) + pulse 退避到期重挂(+1) = +4
    check(!!fallbackTickAfter && fallbackTickAfter.repeat === true && fallbackTickAfter.delayMs === 2000 &&
        fallbackActiveTickBefore.cancelled === true && ctxF.tasks.length === fallbackTasksBeforeWd + 4 &&
        !!fallbackPulseAfter && fallbackPulseAfter.repeat === true && fallbackPulseAfter.delayMs === 15000 &&
        fallbackProbesAfter.length === 1 && fallbackProbesAfter[0].delayMs === 5000 &&
        ctxF.badCancelCalls.length === 0 && ctxF.cancelledTasks.indexOf(fallbackActiveTickBefore.id) !== -1,
        'RC41 兜底链丢拍后 watchdog 取消旧一次性 tick 并恢复 repeat 主任务 + 重排 watchdog + 巡检推进 boot 链/重挂 pulse: ' +
        JSON.stringify({ tasksBefore: fallbackTasksBeforeWd, tasksAfter: ctxF.tasks.length, tick: fallbackTickAfter && { r: fallbackTickAfter.repeat, c: fallbackTickAfter.cancelled }, pulse: fallbackPulseAfter && fallbackPulseAfter.id }));
    const fallbackInstPath = path.join(envF.appdata, '项目规范助手', 'current_engineering_ae.' +
        JSON.parse(fs.readFileSync(path.join(envF.appdata, '项目规范助手', 'current_engineering_ae.json'), 'utf8')).instanceId + '.json');
    check(JSON.parse(fs.readFileSync(fallbackInstPath, 'utf8')).updatedAtMs > 0, 'RC41 兜底链 watchdog catch-up 正常写入实例状态');

    // scheduleTask 抛异常：不影响面板启动与首次上报
    const envT = makeEnv('ae_rc41_sched_throw');
    useV3Config(envT);
    const aepT = writeBytes(path.join(envT.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctxT = createAeContext(envT, aepT, '原场景', { scheduleThrow: true });
    const mirrorT = path.join(envT.appdata, '项目规范助手', 'current_engineering_ae.json');
    check(!!ctxT.root && ctxT.tasks.length === 0 && fs.existsSync(mirrorT) && ctxT.alerts.length === 0,
        'RC41 scheduleTask 抛异常不影响面板启动与首次状态上报: ' + JSON.stringify({ root: !!ctxT.root, tasks: ctxT.tasks.length, mirror: fs.existsSync(mirrorT), alerts: ctxT.alerts.length }));
    ctxT.root.onClose();
}

// ============================================================================
// RC41 补充2: 心跳 60s/镜像仅内容变化/文档切换立即上报（A -> 未保存 -> B -> 保存）
// ============================================================================
function testAeRc41ImmediateSwitchAndMirrorWrites() {
    const env = makeEnv('ae_rc41_writes');
    useV3Config(env);
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(env.projB, '03_AE合成工程', '01_主工程文件', 'KHXB_AE_第二项目_V01_张三.aep'));
    const redir = path.join(env.projB, '03_AE合成工程', '01_主工程文件');
    const ctx = createAeContext(env, aepA, '原场景');
    const statusDir = path.join(env.appdata, '项目规范助手');
    const statusPath = path.join(statusDir, 'current_engineering_ae.json');
    const readMirrorRaw = () => fs.readFileSync(statusPath, 'utf8');
    const readMirror = () => JSON.parse(readMirrorRaw());
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    let st = readMirror();
    const instPath = path.join(statusDir, 'current_engineering_ae.' + st.instanceId + '.json');
    const readInst = () => JSON.parse(fs.readFileSync(instPath, 'utf8'));

    const mirrorRaw0 = readMirrorRaw();
    const instRaw0 = fs.readFileSync(instPath, 'utf8');
    check(mirrorRaw0.endsWith('\n') && mirrorRaw0.slice(0, -1).indexOf('\n') === -1 && mirrorRaw0.indexOf('\r') === -1 &&
        instRaw0.endsWith('\n') && instRaw0.slice(0, -1).indexOf('\n') === -1 && instRaw0.indexOf('\r') === -1,
        'RC41 状态 JSON 压缩为紧凑单行（仅末尾换行，减少字节）: ' + JSON.stringify({ mirrorLen: mirrorRaw0.length, instLen: instRaw0.length }));
    check(mirrorRaw0.indexOf('": ') === -1 && instRaw0.indexOf('": ') === -1, 'RC41 状态 JSON 无多余空格缩进');

    // 心跳 60s：同项目 tick 60s 写实例、不写镜像；60s 内不写盘；连续心跳也不做周期镜像刷新
    const u0 = readInst().updatedAtMs;
    ctx.timeOffsetMs += 30000;
    runPendingTick(ctx);
    check(readInst().updatedAtMs === u0, 'RC41 心跳 60s 门限内不写实例文件: ' + JSON.stringify({ u0, now: readInst().updatedAtMs }));
    ctx.timeOffsetMs += 30000;
    runPendingTick(ctx);
    const u1 = readInst().updatedAtMs;
    check(u1 > u0, 'RC41 心跳满 60s 写实例文件 updatedAtMs: ' + JSON.stringify({ u0, u1 }));
    check(readMirrorRaw() === mirrorRaw0, 'RC41 心跳周期不重写固定名镜像');
    ctx.timeOffsetMs += 60000;
    runPendingTick(ctx);
    const u2 = readInst().updatedAtMs;
    check(u2 > u1 && readMirrorRaw() === mirrorRaw0, 'RC41 后续心跳仍只写实例文件，固定名镜像无周期重写');

    // 文档切换立即上报（仅推进 300ms，远小于 60s 心跳）：A -> 未保存
    const docA = st.docId;
    const activeA = st.activeAtMs;
    const curDocBefore = String(ctx.ui.txtCurDoc.text || '');
    const mirrorBeforeUnsaved = readMirrorRaw();
    const pUnsaved = makeProject(ctx);
    pUnsaved.file = null;
    pUnsaved.name = '未保存临时工程';
    ctx.app.project = pUnsaved;
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    st = readMirror();
    const docUnsaved = st.docId;
    const activeUnsaved = st.activeAtMs;
    check(st.unsaved === true && st.filePath === '' && st.title === '未保存临时工程' && docUnsaved && docUnsaved !== docA &&
        activeUnsaved > activeA && st.updatedAtMs >= u2 + 300 && readMirrorRaw() !== mirrorBeforeUnsaved,
        'RC41 A -> 未保存：tick 内立即强制上报并更新固定名镜像（docId/activeAtMs/updatedAtMs）: ' +
        JSON.stringify({ docA, docUnsaved, activeA, activeUnsaved, st }));
    check(Array.isArray(st.docs) && st.docs.length === 1 && st.docs[0].docId === docUnsaved && st.docs[0].unsaved === true && st.docs[0].active === true,
        'RC41 未保存状态 docs/activeDocId 同步: ' + JSON.stringify(st.docs));
    check(String(ctx.ui.txtCurDoc.text || '') !== curDocBefore, 'RC41 切换未保存工程后同一 tick 内面板当前文档信息已刷新');

    // 未保存 -> 保存（同一 app.project 对象）：沿用 docId，固定名镜像立即更新
    const savedBPath = path.join(redir, 'KHXB_AE_保存后_V01_张三.aep');
    writeBytes(savedBPath);
    const mirrorBeforeSave = readMirrorRaw();
    pUnsaved.file = new FakeFile(savedBPath);
    pUnsaved.name = '保存后的工程';
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    st = readMirror();
    check(st.unsaved === false && norm(st.filePath) === norm(savedBPath) && st.docId === docUnsaved &&
        st.activeAtMs === activeUnsaved && st.updatedAtMs >= activeUnsaved + 300 && readMirrorRaw() !== mirrorBeforeSave,
        'RC41 未保存 -> 保存：沿用 docId，固定名镜像立即更新（不等心跳）: ' + JSON.stringify(st));

    // 已保存 -> 工程 B（新 app.project 对象）-> 未保存 B -> 保存 B
    const mirrorBeforeB = readMirrorRaw();
    const pB = makeProject(ctx);
    pB.file = new FakeFile(aepB);
    pB.name = '第二项目工程';
    ctx.app.project = pB;
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    st = readMirror();
    const docB = st.docId;
    const activeB = st.activeAtMs;
    check(norm(st.filePath) === norm(aepB) && docB && docB !== docUnsaved && activeB > activeUnsaved &&
        st.updatedAtMs >= activeUnsaved + 600 && readMirrorRaw() !== mirrorBeforeB,
        'RC41 切到已保存工程 B：立即上报 docId/activeAtMs 并刷新镜像: ' + JSON.stringify({ docUnsaved, docB, activeUnsaved, activeB, st }));

    const pUnsavedB = makeProject(ctx);
    pUnsavedB.file = null;
    pUnsavedB.name = 'B 未保存草稿';
    ctx.app.project = pUnsavedB;
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    st = readMirror();
    const docUnsavedB = st.docId;
    const activeUnsavedB = st.activeAtMs;
    check(st.unsaved === true && docUnsavedB && docUnsavedB !== docB && activeUnsavedB > activeB,
        'RC41 B -> 未保存 B：重新生成 docId 且 activeAtMs 推进: ' + JSON.stringify({ docB, docUnsavedB, activeB, activeUnsavedB }));

    const saveB2 = path.join(redir, 'KHXB_AE_B草稿保存_V01_张三.aep');
    writeBytes(saveB2);
    const mirrorBeforeSaveB = readMirrorRaw();
    pUnsavedB.file = new FakeFile(saveB2);
    pUnsavedB.name = 'B 保存后';
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    st = readMirror();
    check(st.unsaved === false && norm(st.filePath) === norm(saveB2) && st.docId === docUnsavedB &&
        st.activeAtMs === activeUnsavedB && readMirrorRaw() !== mirrorBeforeSaveB,
        'RC41 未保存 B -> 保存：沿用 docId 并立即刷新固定名镜像: ' + JSON.stringify(st));
    ctx.root.onClose();
    check(!fs.existsSync(statusPath) && !fs.existsSync(instPath), 'RC41 关闭后清理镜像与实例文件');
}

// ============================================================================
// RC41 补充2: DONE 模板序列稳态零目录扫描（RENDERING/DONE 状态转换仍正常登记）
// ============================================================================
function testAeRc41RqDoneSequenceSteadyZeroScan() {
    const env = makeEnv('ae_rc41_rq_zero_scan');
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景');
    const outDir = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '零扫描序列');
    const outDirKey = resolveNative(outDir).toLowerCase();
    const template = path.join(outDir, '镜头_[####].png');
    const now = RealDate.now();
    touchRendered(path.join(outDir, '镜头_0001.png'), 'f1', now - 1000);
    touchRendered(path.join(outDir, '镜头_0002.png'), 'f22', now - 500);
    const item = addNativeRqItem(ctx, [template], RQ_STATUS.RENDERING);
    runPendingTick(ctx); // RENDERING 只捕获上下文，不扫描目录
    check((ctx.folderScans[outDirKey] || 0) === 0, 'RC41 RENDERING tick 不扫描序列输出目录: ' + (ctx.folderScans[outDirKey] || 0));

    ctx.folderScans = {};
    ctx.fileStatCalls = 0;
    touchRendered(path.join(outDir, '镜头_0003.png'), 'f333', now);
    item.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 1, 'RC41 RENDERING -> DONE 正常登记模板序列: ' + ledgerOf(env.proj).raw);
    check((ctx.folderScans[outDirKey] || 0) === 1, 'RC41 DONE 转换 tick 内登记+完成后快照共享扫描缓存，目录只扫 1 次: ' + (ctx.folderScans[outDirKey] || 0));

    // 稳态：DONE 项连续 30 个 tick（60s）不再列目录/不再逐帧 stat
    ctx.folderScans = {};
    ctx.fileStatCalls = 0;
    for (let k = 0; k < 30; k++) {
        ctx.timeOffsetMs += 2000;
        runPendingTick(ctx);
    }
    check((ctx.folderScans[outDirKey] || 0) === 0 && Object.keys(ctx.folderScans).length === 0,
        'RC41 稳态 DONE 序列连续 30 tick 目录扫描次数为 0: ' + JSON.stringify(ctx.folderScans));
    check(ctx.fileStatCalls === 0, 'RC41 稳态 DONE 序列连续 30 tick 不读文件 length/modified（逐帧 stat=0）: ' + ctx.fileStatCalls);
    check(ledgerOf(env.proj).lines.length === 1, 'RC41 稳态 DONE 序列重复轮询不重复登记: ' + ledgerOf(env.proj).lines.length);

    // DONE->DONE 之间帧变化（未观察到状态转换）：稳态不扫描、不登记；后续 QUEUED->DONE 状态转换仍能识别新序列
    touchRendered(path.join(outDir, '镜头_0001.png'), 'v2-longer-frame-1', now + 5000);
    touchRendered(path.join(outDir, '镜头_0004.png'), 'v2-frame-4', now + 5000);
    ctx.folderScans = {};
    for (let k = 0; k < 3; k++) {
        ctx.timeOffsetMs += 2000;
        runPendingTick(ctx);
    }
    check((ctx.folderScans[outDirKey] || 0) === 0 && ledgerOf(env.proj).lines.length === 1,
        'RC41 稳态 DONE 序列帧变化仍零目录扫描（重渲染依赖状态转换重新登记）: ' + ledgerOf(env.proj).lines.length);
    item.status = RQ_STATUS.QUEUED;
    runPendingTick(ctx); // 状态变化：捕获渲染前旧帧快照（允许一次扫描）
    const queuedSnapScans = ctx.folderScans[outDirKey] || 0;
    touchRendered(path.join(outDir, '镜头_0001.png'), 'v3-longer-frame-1', now + 7000);
    touchRendered(path.join(outDir, '镜头_0005.png'), 'v3-frame-5', now + 7000);
    ctx.folderScans = {};
    item.status = RQ_STATUS.DONE;
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 2 && queuedSnapScans >= 1 && (ctx.folderScans[outDirKey] || 0) === 1,
        'RC41 序列 DONE -> QUEUED -> DONE 状态转换仍触发登记（转换 tick 扫描 1 次）: ' + JSON.stringify({ lines: ledgerOf(env.proj).lines.length, queuedSnapScans, scans: ctx.folderScans[outDirKey] || 0 }));

    // 正常重渲染：观察到 RENDERING -> DONE 仍登记
    item.status = RQ_STATUS.RENDERING;
    runPendingTick(ctx);
    touchRendered(path.join(outDir, '镜头_0001.png'), 'v3-frame-1', now + 8000);
    ctx.folderScans = {};
    item.status = RQ_STATUS.DONE;
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === 3, 'RC41 序列 RENDERING -> DONE 正常登记: ' + ledgerOf(env.proj).lines.length);

    // 单文件输出：稳态每 tick 只做轻量 stat（不列目录），输出变化可检测
    const filePath = path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', '零扫描单文件.mp4');
    const fileItem = addNativeRqItem(ctx, [filePath], RQ_STATUS.RENDERING);
    runPendingTick(ctx);
    touchRendered(filePath, 'single-v1', RealDate.now());
    ctx.folderScans = {};
    fileItem.status = RQ_STATUS.DONE;
    runPendingTick(ctx);
    const linesAfterSingle = ledgerOf(env.proj).lines.length;
    ctx.folderScans = {};
    ctx.fileStatCalls = 0;
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    check((ctx.folderScans[outDirKey] || 0) === 0 && Object.keys(ctx.folderScans).length === 0 && ctx.fileStatCalls > 0,
        'RC41 单文件 DONE 稳态只做文件轻量 stat(不列目录): ' + JSON.stringify({ scans: ctx.folderScans, stats: ctx.fileStatCalls }));
    touchRendered(filePath, 'single-v2-longer', RealDate.now() + 1000);
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    check(ledgerOf(env.proj).lines.length === linesAfterSingle + 1, 'RC41 单文件 DONE->DONE 输出变化仍触发重新登记: ' + ledgerOf(env.proj).lines.length);
}

// ============================================================================
// RC42: 数字 taskID 调度/取消 + 旧 registry 清理 + 关闭清理 + 无 id 宿主兼容
// ============================================================================
function testAeRc42NumericTaskIdsAndStopCleanup() {
    const env = makeEnv('ae_rc42_ids');
    useV3Config(env);
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const statusDir = path.join(env.appdata, '项目规范助手');
    const statusPath = path.join(statusDir, 'current_engineering_ae.json');
    // 模拟脚本重新求值/上一轮脚本留下的旧会话 registry：数字 id 应在新会话启动时取消
    const ctx = createAeContext(env, aepA, '原场景', {
        instrument: true,
        globalSeed: {
            __pstQnStatusTimerRegistry: {
                gen: 'g-old-session-1',
                tickId: 9001,
                tickOneShotId: 0,
                watchdogId: 9002,
                watchdogOneShotId: 9003
            }
        }
    });
    const api = ctx.api;
    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    check(ctx.badCancelCalls.length === 0, 'RC42 启动/取消全程不向 cancelTask 传字符串: ' + JSON.stringify(ctx.badCancelCalls));
    check(ctx.cancelledTasks.indexOf(9001) !== -1 && ctx.cancelledTasks.indexOf(9002) !== -1 && ctx.cancelledTasks.indexOf(9003) !== -1,
        'RC42 新会话启动按旧 $.global registry 数字 id 取消旧 tick/watchdog: ' + JSON.stringify(ctx.cancelledTasks));
    check(!!tick0 && typeof tick0.id === 'number' && tick0.id > 0 && tick0.repeat === true && tick0.delayMs === 2000,
        'RC42 主心跳 repeat 任务保存数字 taskID: ' + JSON.stringify(tick0 && { id: tick0.id, repeat: tick0.repeat, delayMs: tick0.delayMs }));
    check(!!wd0 && typeof wd0.id === 'number' && wd0.id > 0 && wd0.repeat === true && wd0.delayMs === 5000 && wd0.id !== tick0.id,
        'RC42 watchdog repeat 任务保存独立数字 taskID: ' + JSON.stringify(wd0 && { id: wd0.id, repeat: wd0.repeat }));
    const timers0 = api.getTimers();
    const reg0 = ctx.sandbox.$.global.__pstQnStatusTimerRegistry;
    const pulse0 = findPendingPulse(ctx);
    const boot0 = api.getProbes();
    check(timers0.tickId === tick0.id && timers0.watchdogId === wd0.id && !!reg0 && reg0.tickId === tick0.id &&
        reg0.watchdogId === wd0.id && reg0.gen === timers0.gen &&
        Array.isArray(reg0.probeIds) && reg0.probeIds.length === 1 && timers0.probeCount === 1 &&
        !!pulse0 && typeof pulse0.id === 'number' && pulse0.id > 0 && pulse0.repeat === true && pulse0.delayMs === 15000 &&
        reg0.probePulseId === pulse0.id && reg0.probePulseIsRepeat === true &&
        timers0.probePulseId === pulse0.id && timers0.probePulseIsRepeat === true &&
        boot0.length === 1 && reg0.probeIds[0] === boot0[0].id && pulse0.id !== tick0.id && pulse0.id !== wd0.id,
        'RC42 模块变量与 $.global.__pstQnStatusTimerRegistry 同步新数字 id（含 RC44 链首 probeIds/probePulseId）: ' +
        JSON.stringify({ timers0, reg0, boot0, pulse: pulse0 && { id: pulse0.id, repeat: pulse0.repeat, delayMs: pulse0.delayMs } }));

    // 同会话重启：按数字 id 取消旧任务（含 RC44 待触发 probe/pulse）并挂新 gen 数字 id
    const tasksBeforeRestart = ctx.tasks.length;
    const oldProbeIds = api.getProbes().map(p => p.id);
    const oldPulseId = pulse0 ? pulse0.id : 0;
    check(oldProbeIds.length === 1 && oldProbeIds.every(id => typeof id === 'number' && id > 0) && oldPulseId > 0,
        'RC44 启动链首 probe 持有数字 id（链式阶梯仅 1 条待触发）: ' + JSON.stringify({ oldProbeIds, oldPulseId }));
    api.startEngineeringStatus();
    const newTick = findPendingTask(ctx, '__pstQnStatusTick');
    const newWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const newPulse = findPendingPulse(ctx);
    const newProbeIds = api.getProbes().map(p => p.id);
    check(tick0.cancelled === true && wd0.cancelled === true && !!newTick && !!newWd && !newTick.cancelled && !newWd.cancelled &&
        !!pulse0 && !!newPulse && !newPulse.cancelled && pulse0.cancelled === true &&
        newTick.id > 0 && newWd.id > 0 && newTick.id !== tick0.id && newWd.id !== wd0.id &&
        newPulse.id > 0 && newPulse.id !== oldPulseId && newPulse.repeat === true && newPulse.delayMs === 15000 &&
        ctx.cancelledTasks.indexOf(oldPulseId) !== -1 &&
        oldProbeIds.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        newProbeIds.length === 1 && newProbeIds.every(id => id > 0 && oldProbeIds.indexOf(id) === -1) &&
        ctx.tasks.length === tasksBeforeRestart + 4 && ctx.badCancelCalls.length === 0,
        'RC42/RC44 同会话重启按数字 id 取消旧 tick/watchdog/pulse/待触发 probe 并挂新任务: ' +
        JSON.stringify({ cancelled: [tick0.cancelled, wd0.cancelled, pulse0 && pulse0.cancelled], newIds: [newTick && newTick.id, newWd && newWd.id, newPulse && newPulse.id], oldProbeIds, newProbeIds }));

    // 旧 gen 回调直接 return：不触碰 cancelTask/不调度/不写状态
    const tasksBeforeOld = ctx.tasks.length;
    const cancelsBeforeOld = ctx.cancelledTasks.length;
    ctx.app.project.file = null; // 若旧回调仍执行，会走无工程清理
    vm.runInContext(tick0.code, ctx.sandbox);
    vm.runInContext(wd0.code, ctx.sandbox);
    vm.runInContext(pulse0.code, ctx.sandbox);
    check(ctx.tasks.length === tasksBeforeOld && ctx.cancelledTasks.length === cancelsBeforeOld && ctx.badCancelCalls.length === 0,
        'RC42 旧 gen 回调直接 return，不调用 cancelTask/不调度: ' + JSON.stringify({ tasks: ctx.tasks.length, cancels: ctx.cancelledTasks.slice(cancelsBeforeOld) }));
    check(fs.existsSync(statusPath), 'RC42 旧 gen 回调不写/不清当前会话状态文件');
    ctx.app.project.file = new FakeFile(aepA);

    // 面板关闭：数字 id 取消、清 registry、随后 doc 身份/RQ/状态文件清理全部执行
    addNativeRqItem(ctx, [path.join(env.proj, '03_AE合成工程', '06_AE渲染输出', 'rc42_close.mp4')], RQ_STATUS.RENDERING);
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    check(!!api.getDocId() && !!api.getRqScope() && api.getRqItemCount() > 0,
        'RC42 关闭前 docId/RQ 轮询状态已建立: ' + JSON.stringify({ docId: api.getDocId(), scope: api.getRqScope(), rqItems: api.getRqItemCount() }));
    const pendingTickBeforeClose = findPendingTask(ctx, '__pstQnStatusTick');
    const pendingWdBeforeClose = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pendingPulseBeforeClose = findPendingPulse(ctx);
    const pendingProbeIdsBeforeClose = api.getProbes().map(p => p.id);
    const stBeforeClose = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const instPath = path.join(statusDir, 'current_engineering_ae.' + stBeforeClose.instanceId + '.json');
    const tasksBeforeClose = ctx.tasks.length;
    ctx.root.onClose();
    check(!fs.existsSync(statusPath) && !fs.existsSync(instPath), 'RC42 面板关闭后状态镜像与自身实例文件均清理');
    check(ctx.cancelledTasks.indexOf(pendingTickBeforeClose.id) !== -1 && ctx.cancelledTasks.indexOf(pendingWdBeforeClose.id) !== -1 &&
        !!pendingPulseBeforeClose && ctx.cancelledTasks.indexOf(pendingPulseBeforeClose.id) !== -1 &&
        pendingProbeIdsBeforeClose.length === 1 && pendingProbeIdsBeforeClose.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        ctx.badCancelCalls.length === 0,
        'RC42/RC44 面板关闭按数字 id 取消主心跳、watchdog、pulse 与待触发 probe 且无字符串调用: ' +
        JSON.stringify({ cancels: ctx.cancelledTasks.slice(-10), probeIds: pendingProbeIdsBeforeClose, pulseId: pendingPulseBeforeClose && pendingPulseBeforeClose.id }));
    check(api.getDocId() === '' && api.getRqScope() === null && api.getRqItemCount() === 0,
        'RC42 取消任务后 stop 后续 _qnResetStatusDocIdentity/_qnRqReset/writeEngineeringStatus("") 均执行: ' +
        JSON.stringify({ docId: api.getDocId(), scope: api.getRqScope(), rqItems: api.getRqItemCount() }));
    check(ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null, 'RC42 面板关闭清理本会话 $.global.__pstQnStatusTimerRegistry');
    const cancelsAtClose = ctx.cancelledTasks.length;
    vm.runInContext(pendingTickBeforeClose.code, ctx.sandbox);
    vm.runInContext(pendingWdBeforeClose.code, ctx.sandbox);
    if (pendingPulseBeforeClose) vm.runInContext(pendingPulseBeforeClose.code, ctx.sandbox);
    check(ctx.tasks.length === tasksBeforeClose && ctx.cancelledTasks.length === cancelsAtClose && !fs.existsSync(statusPath) &&
        ctx.badCancelCalls.length === 0,
        'RC42 关闭后旧回调空转：不重建状态/不调度/不再取消: ' + JSON.stringify({ tasks: ctx.tasks.length, cancels: ctx.cancelledTasks.length }));

    // 兼容返回 true / undefined（无数字 id）的宿主：视为调度成功 id=0，关闭时不调用 cancelTask
    const noIdModes = [true, 'undefined'];
    for (let mi = 0; mi < noIdModes.length; mi++) {
        const noIdMode = noIdModes[mi];
        const envN = makeEnv('ae_rc42_noid_' + (noIdMode === true ? 'true' : 'undefined'));
        useV3Config(envN);
        const aepN = writeBytes(path.join(envN.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
        const ctxN = createAeContext(envN, aepN, '原场景', { instrument: true, scheduleNoId: noIdMode });
        const apiN = ctxN.api;
        const tickN = findPendingTask(ctxN, '__pstQnStatusTick');
        const wdN = findPendingTask(ctxN, '__pstQnStatusWatchdog');
        const pulseN = findPendingPulse(ctxN);
        const timersN = apiN.getTimers();
        check(!!tickN && tickN.repeat === true && !!wdN && wdN.repeat === true && timersN.tickRepeatOk === true &&
            timersN.watchdogRepeatOk === true && timersN.tickId === 0 && timersN.watchdogId === 0 &&
            !!pulseN && pulseN.repeat === true && pulseN.delayMs === 15000 && pulseN.id === 0 &&
            timersN.probePulseId === 0 && timersN.probePulseIsRepeat === true &&
            timersN.probeCount === 1 && timersN.probeIds.length === 0,
            'RC42 宿主返回 ' + noIdMode + '（无数字 id）视为调度成功并记 id=0: ' +
            JSON.stringify({ timersN, tickN: tickN && { repeat: tickN.repeat, id: tickN.id }, pulseN: pulseN && { repeat: pulseN.repeat, id: pulseN.id } }));
        const statusPathN = path.join(envN.appdata, '项目规范助手', 'current_engineering_ae.json');
        ctxN.timeOffsetMs += 2000;
        runPendingTick(ctxN);
        check(fs.existsSync(statusPathN), 'RC42 无数字 id 宿主 tick 正常执行（状态文件存在）');
        ctxN.root.onClose();
        check(!fs.existsSync(statusPathN) && ctxN.cancelledTasks.length === 0 && ctxN.badCancelCalls.length === 0,
            'RC42 id=0 时不调用 cancelTask（不传字符串）且关闭仍清理状态: ' + JSON.stringify({ cancels: ctxN.cancelledTasks, bad: ctxN.badCancelCalls }));
    }
}

// ============================================================================
// RC42: busy 时间戳自愈（30s 阈值）
// ============================================================================
function testAeRc42BusyTimestampSelfHeal() {
    const env = makeEnv('ae_rc42_busy');
    useV3Config(env);
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const api = ctx.api;
    const statusDir = path.join(env.appdata, '项目规范助手');
    const statusPath = path.join(statusDir, 'current_engineering_ae.json');
    const readInst = () => JSON.parse(fs.readFileSync(path.join(statusDir, 'current_engineering_ae.' +
        JSON.parse(fs.readFileSync(statusPath, 'utf8')).instanceId + '.json'), 'utf8'));
    const countActiveTick = () => ctx.tasks.filter(t => t.code.indexOf('__pstQnStatusTick') !== -1 && !t.cancelled).length;
    const tickTask0 = findPendingTask(ctx, '__pstQnStatusTick');

    // busy 未过期（1s < 30s）：跳过本轮，不写盘/不推进 lastTickAt/不叠加
    const u0 = readInst().updatedAtMs;
    const lastTick0 = api.getTimers().lastTickAt;
    ctx.timeOffsetMs += 70000;
    const busyAtFresh = RealDate.now() + ctx.timeOffsetMs - 1000;
    api.setBusy(true);
    api.setBusyAt(busyAtFresh);
    const tasksBeforeSkip = ctx.tasks.length;
    runPendingTick(ctx);
    check(api.getBusy() === true && api.getBusyAt() === busyAtFresh && readInst().updatedAtMs === u0 &&
        api.getTimers().lastTickAt === lastTick0 && ctx.tasks.length === tasksBeforeSkip && ctx.badCancelCalls.length === 0,
        'RC42 busy 未过期(1s<30s) 跳过本轮：不写盘/不推进 lastTickAt/不叠加任务: ' +
        JSON.stringify({ busy: api.getBusy(), u0, now: readInst().updatedAtMs, tasks: ctx.tasks.length }));

    // busy 超过 30s（40s）：视为上一轮被宿主中止掐死，重置后正常执行本轮并写盘
    api.setBusy(true);
    api.setBusyAt(RealDate.now() + ctx.timeOffsetMs - 40000);
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    const afterHeal = readInst();
    check(api.getBusy() === false && afterHeal.updatedAtMs > u0 && api.getTimers().lastTickAt > lastTick0 &&
        tickTask0.cancelled === false && countActiveTick() === 1 && ctx.badCancelCalls.length === 0,
        'RC42 busy 过期(40s>30s) 自愈重置并正常执行本轮 tick/写盘且不叠加主任务: ' +
        JSON.stringify({ busy: api.getBusy(), u0, now: afterHeal.updatedAtMs, lastTick0, lastTick: api.getTimers().lastTickAt, activeTick: countActiveTick() }));
    ctx.root.onClose();
}

// ============================================================================
// RC42: 文档切换中断重试（refreshState 抛异常 / report 写失败）
// ============================================================================
function testAeRc42DocSwitchRetryOnInterruptedRefreshAndReport() {
    const env = makeEnv('ae_rc42_doc_retry');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(srcDir, 'KHXM_AE_第二场景_V01_张三.aep'));
    const aepC = writeBytes(path.join(srcDir, 'KHXM_AE_第三场景_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const ui = ctx.ui;
    const api = ctx.api;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const readStatus = () => JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    let st = readStatus();
    check(norm(st.filePath) === norm(aepA) && api.isDocSwitchPending() === false, 'RC42 doc 切换前状态为 A 且无 pending');

    // 场景 1：切到 B 时 refreshState 首次抛异常（ddProj.removeAll 失败）→ pending 保留，下一轮 tick 重试 refresh+report
    let removeCalls = 0;
    const origRemoveAll = ui.ddProj.removeAll;
    ui.ddProj.removeAll = function () {
        removeCalls += 1;
        if (removeCalls === 1) throw new Error('refresh boom');
        return origRemoveAll.call(this);
    };
    ctx.app.project.file = new FakeFile(aepB);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    check(removeCalls === 1 && api.isDocSwitchPending() === true,
        'RC42 refreshState 抛异常后保留 doc 切换 pending: ' + JSON.stringify({ removeCalls, pending: api.isDocSwitchPending() }));
    check(norm(readStatus().filePath) === norm(aepB),
        'RC42 refresh 异常当轮仍强制上报 B: ' + readStatus().filePath);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    check(removeCalls === 2 && api.isDocSwitchPending() === false &&
        norm(readStatus().filePath) === norm(aepB) && String(ui.txtCurDoc.text || '').indexOf('第二场景') !== -1,
        'RC42 下一轮 tick 重试 refresh 并清除 pending，面板/状态为 B: ' +
        JSON.stringify({ removeCalls, pending: api.isDocSwitchPending(), badge: String(ui.txtCurDoc.text || '') }));
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    check(removeCalls === 2, 'RC42 doc 切换完成后稳态 tick 不再重复 refresh: ' + removeCalls);

    // 场景 2：切到 C 时 report 写盘全部失败 → 刷新已成功不重复 refresh，仅上报按 5s 退避重试；恢复后补报写出 C
    let refreshAfterC = 0;
    ui.ddProj.removeAll = function () { refreshAfterC += 1; return origRemoveAll.call(this); };
    ctx.failStatusWrites = true;
    ctx.app.project.file = new FakeFile(aepC);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    check(api.isDocSwitchPending() === true && (ctx.failedStatusWrites || 0) > 0 &&
        norm(readStatus().filePath) === norm(aepB) && refreshAfterC === 1,
        'RC42 report 写失败后保留 pending 且状态文件仍为 B: ' +
        JSON.stringify({ pending: api.isDocSwitchPending(), failedWrites: ctx.failedStatusWrites, path: readStatus().filePath, refreshAfterC }));
    const refreshCountAfterFail = refreshAfterC;
    const failedWritesAfterFirst = ctx.failedStatusWrites || 0;
    // 退避期内不会每 tick 重复 refreshState，也不会每 tick 强写
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    check(api.isDocSwitchPending() === true && refreshAfterC === refreshCountAfterFail &&
        (ctx.failedStatusWrites || 0) === failedWritesAfterFirst && norm(readStatus().filePath) === norm(aepB),
        'RC42 report 失败退避期内不重复 refresh/不每 tick 强写: ' +
        JSON.stringify({ pending: api.isDocSwitchPending(), refreshAfterC, failedWrites: ctx.failedStatusWrites }));
    ctx.failStatusWrites = false;
    ctx.timeOffsetMs += 5000; // 退避到期后的下一轮 tick 仅补做强制上报
    runPendingTick(ctx);
    st = readStatus();
    check(api.isDocSwitchPending() === false && norm(st.filePath) === norm(aepC) &&
        String(ui.txtCurDoc.text || '').indexOf('第三场景') !== -1 && refreshAfterC === refreshCountAfterFail,
        'RC42 report 退避到期后补报成功并写出新工程 C（不重复 refresh）: ' +
        JSON.stringify({ pending: api.isDocSwitchPending(), path: st.filePath, badge: String(ui.txtCurDoc.text || ''), refreshCountAfterFail, refreshAfterC }));
    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'RC42 关闭清理状态文件');
}

// ============================================================================
// RC42: watchdog/tick 互救 + _qnEnsureStatusTimers 幂等自愈
// ============================================================================
function testAeRc42WatchdogTickMutualRescueAndEnsure() {
    // 1) watchdog 救主 tick：主 repeat 任务被宿主丢弃（不再触发）+ 超过 6.5s → 数字 id 重挂并补跑
    const env1 = makeEnv('ae_rc42_rescue_tick');
    useV3Config(env1);
    const aep1 = writeBytes(path.join(env1.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx1 = createAeContext(env1, aep1, '原场景', { instrument: true });
    const statusDir1 = path.join(env1.appdata, '项目规范助手');
    const statusPath1 = path.join(statusDir1, 'current_engineering_ae.json');
    const readInst1 = () => JSON.parse(fs.readFileSync(path.join(statusDir1, 'current_engineering_ae.' +
        JSON.parse(fs.readFileSync(statusPath1, 'utf8')).instanceId + '.json'), 'utf8'));
    const tick0 = findPendingTask(ctx1, '__pstQnStatusTick');
    const pulse0 = findPendingPulse(ctx1);
    // 模拟 AE 丢弃主 repeat 任务：仍挂但再也不会触发
    tick0.cancelled = true;
    const tasksBeforeWd = ctx1.tasks.length;
    const inst0 = readInst1().updatedAtMs;
    ctx1.timeOffsetMs += 70000;
    runPendingWatchdog(ctx1);
    const tick1 = findPendingTask(ctx1, '__pstQnStatusTick');
    const pulse1 = findPendingPulse(ctx1);
    // 新行为：watchdog 恢复主 tick(+1) + 巡检重挂过期 pulse(+1) + 过期 boot probe 链推进(+1) = +3
    check(!!tick1 && tick1.repeat === true && typeof tick1.id === 'number' && tick1.id > 0 && tick1.id !== tick0.id &&
        !tick1.cancelled && !!pulse0 && !!pulse1 && pulse1.repeat === true && pulse1.id !== pulse0.id &&
        ctx1.tasks.length === tasksBeforeWd + 3 &&
        ctx1.cancelledTasks.indexOf(tick0.id) !== -1 && ctx1.cancelledTasks.indexOf(pulse0.id) !== -1 &&
        ctx1.api.getTimers().probeCount === 1 && ctx1.badCancelCalls.length === 0,
        'RC42 watchdog 以数字 id 取消失效主 tick、重挂新 repeat 并补跑（同时巡检重挂过期 pulse/推进 boot 链）: ' +
        JSON.stringify({ tick0: tick0.id, tick1: tick1 && tick1.id, pulse: [pulse0 && pulse0.id, pulse1 && pulse1.id], cancels: ctx1.cancelledTasks, bad: ctx1.badCancelCalls }));
    check(readInst1().updatedAtMs > inst0, 'RC42 watchdog 补跑 catch-up 写出状态文件');
    ctx1.root.onClose();

    // 2) tick 救 watchdog：watchdog 超过 15s 未触发 → tick 重新挂 watchdog；随后 ensure 自愈/幂等/异常安全
    const env2 = makeEnv('ae_rc42_rescue_wd');
    useV3Config(env2);
    const aep2 = writeBytes(path.join(env2.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx2 = createAeContext(env2, aep2, '原场景', { instrument: true });
    const api2 = ctx2.api;
    const wdTask = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const bootRecBefore = ctx2.api.getProbes()[0];
    wdTask.cancelled = true; // 模拟 watchdog repeat 任务被宿主丢弃
    const tasksBeforeRescue = ctx2.tasks.length;
    ctx2.timeOffsetMs += 16000;
    runPendingTick(ctx2);
    const wdAfter = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const bootRecAfter = ctx2.api.getProbes()[0];
    // 新行为：tick 互救 watchdog(+1) + tick 巡检 prune 过期 boot 链首并推进下一步(+1) = +2（pulse 未过 35s 不重挂）
    check(!!wdAfter && wdAfter.repeat === true && typeof wdAfter.id === 'number' && wdAfter.id > 0 && wdAfter.id !== wdTask.id &&
        !wdAfter.cancelled && ctx2.tasks.length === tasksBeforeRescue + 2 &&
        ctx2.cancelledTasks.indexOf(wdTask.id) !== -1 && ctx2.badCancelCalls.length === 0 &&
        ctx2.api.getTimers().probeCount === 1 && !!bootRecBefore && !!bootRecAfter &&
        bootRecBefore.step === 0 && bootRecAfter.step === 1 && bootRecAfter.delayMs === 5000,
        'RC42 tick 发现 watchdog 超 15s 未触发时以数字 id 重挂 watchdog 并巡检推进过期 boot 链: ' +
        JSON.stringify({ old: wdTask.id, now: wdAfter && wdAfter.id, cancels: ctx2.cancelledTasks, boot: [bootRecBefore, bootRecAfter] }));
    // 刚重挂后下一轮 tick 不重复重挂
    const tasksAfterRescue = ctx2.tasks.length;
    const cancelsAfterRescue = ctx2.cancelledTasks.length;
    ctx2.timeOffsetMs += 2000;
    runPendingTick(ctx2);
    check(ctx2.tasks.length === tasksAfterRescue && ctx2.cancelledTasks.length === cancelsAfterRescue,
        'RC42 watchdog 已重挂后下一轮 tick 不重复重挂（健康不打扰）');

    // ensure 健康时幂等：无新建/无取消
    ctx2.timeOffsetMs += 1000;
    const didHealthy = api2.ensure('healthy');
    check(didHealthy === false && ctx2.tasks.length === tasksAfterRescue && ctx2.cancelledTasks.length === cancelsAfterRescue &&
        ctx2.badCancelCalls.length === 0,
        'RC42 _qnEnsureStatusTimers 健康时幂等无操作: ' + JSON.stringify({ didHealthy, tasks: ctx2.tasks.length }));

    // ensure 发现 tick 过期（>6.5s 且任务被丢弃）→ 数字 id 重挂主 repeat
    const tickBeforeEnsure = findPendingTask(ctx2, '__pstQnStatusTick');
    tickBeforeEnsure.cancelled = true;
    const tasksBeforeEnsure = ctx2.tasks.length;
    const cancelsBeforeEnsure = ctx2.cancelledTasks.length;
    ctx2.timeOffsetMs += 7000;
    const didStale = api2.ensure('stale-tick');
    const tickAfterEnsure = findPendingTask(ctx2, '__pstQnStatusTick');
    check(didStale === true && !!tickAfterEnsure && tickAfterEnsure.repeat === true && tickAfterEnsure.id > 0 &&
        tickAfterEnsure.id !== tickBeforeEnsure.id && ctx2.tasks.length === tasksBeforeEnsure + 1 &&
        ctx2.cancelledTasks.length === cancelsBeforeEnsure + 1 && ctx2.cancelledTasks.indexOf(tickBeforeEnsure.id) !== -1 &&
        wdAfter.cancelled === false && ctx2.badCancelCalls.length === 0,
        'RC42 ensure 发现 tick 过期时以数字 id 重挂主 repeat: ' +
        JSON.stringify({ didStale, old: tickBeforeEnsure.id, now: tickAfterEnsure && tickAfterEnsure.id, cancels: ctx2.cancelledTasks.slice(cancelsBeforeEnsure) }));

    // 修复后再次 ensure（同一时刻）不重复重挂
    const tasksAfterEnsure = ctx2.tasks.length;
    const cancelsAfterEnsure = ctx2.cancelledTasks.length;
    const didAgain = api2.ensure('again');
    check(didAgain === false && ctx2.tasks.length === tasksAfterEnsure && ctx2.cancelledTasks.length === cancelsAfterEnsure,
        'RC42 ensure 修复后再次调用不重复挂任务（幂等）: ' + JSON.stringify({ didAgain }));

    // 异常安全：scheduleTask 抛异常时 ensure 不抛、did=false（未挂上新任务）、不刷新健康时间戳；恢复后能重新挂上
    ctx2.scheduleThrow = true;
    const tickBeforeThrow = findPendingTask(ctx2, '__pstQnStatusTick');
    tickBeforeThrow.cancelled = true;
    const lastTickBeforeThrow = api2.getTimers().lastTickAt;
    const tasksBeforeThrow = ctx2.tasks.length;
    ctx2.timeOffsetMs += 17000;
    let ensureThrew = false;
    let didThrowCase = null;
    try { didThrowCase = api2.ensure('throw'); } catch (eEnsureTest) { ensureThrew = true; }
    check(ensureThrew === false && didThrowCase === false && api2.getTimers().lastTickAt === lastTickBeforeThrow &&
        ctx2.tasks.length === tasksBeforeThrow && ctx2.badCancelCalls.length === 0,
        'RC42 scheduleTask 抛异常时 _qnEnsureStatusTimers 不抛异常且失败不虚报/did=false: ' +
        JSON.stringify({ ensureThrew, didThrowCase, lastTickBeforeThrow, lastTickAfter: api2.getTimers().lastTickAt, bad: ctx2.badCancelCalls }));
    ctx2.scheduleThrow = false;
    const didRecover = api2.ensure('recover');
    const recTick = findPendingTask(ctx2, '__pstQnStatusTick');
    const recWd = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    check(didRecover === true && !!recTick && recTick.repeat === true && typeof recTick.id === 'number' && recTick.id > 0 &&
        !!recWd && recWd.repeat === true && typeof recWd.id === 'number' && recWd.id > 0 && ctx2.badCancelCalls.length === 0,
        'RC42 scheduleTask 异常恢复后 ensure 重新挂上 tick/watchdog 数字任务: ' + JSON.stringify({ didRecover }));
    ctx2.root.onClose();
    check(ctx2.badCancelCalls.length === 0, 'RC42 互救/ensure/关闭全程无字符串 cancelTask 调用');
}

// ============================================================================
// RC42: 受控诊断日志（默认关闭；临时 Temp 中手动放 .on 才写 .log）
// ============================================================================
function testAeRc42DebugLogOffByDefaultAndSwitchable() {
    const env = makeEnv('ae_rc42_dbg_off');
    useV3Config(env);
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const tempDir = path.join(env.base, 'temp');
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    ctx.root.onClose();
    check(!fs.existsSync(path.join(tempDir, 'pst-ae-status-debug.log')) &&
        !fs.existsSync(path.join(tempDir, 'pst-ae-status-debug.on')),
        'RC42 调试日志默认关闭：不创建 .log/.on 文件');

    // 手动开启开关：只在测试临时 temp 目录写日志，含关键事件与数字 id
    const env2 = makeEnv('ae_rc42_dbg_on');
    useV3Config(env2);
    const aepB = writeBytes(path.join(env2.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB2 = writeBytes(path.join(env2.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_第二场景_V01_张三.aep'));
    const tempDir2 = path.join(env2.base, 'temp');
    writeBytes(path.join(tempDir2, 'pst-ae-status-debug.on'), '1');
    const ctx2 = createAeContext(env2, aepB, '原场景', { instrument: true });
    const logPath = path.join(tempDir2, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    let log = readLog();
    check(log.indexOf('[start]') !== -1 && log.indexOf('instanceId=') !== -1 && log.indexOf('gen=') !== -1 &&
        log.indexOf('appVersion=') !== -1 && log.indexOf('projectPath=') !== -1 && log.indexOf('scheduleTask=1') !== -1,
        'RC42 开启开关后 start 日志字段齐全（instanceId/gen/appVersion/projectPath/scheduleTask）: ' + log.split('\n')[0]);
    ctx2.timeOffsetMs += 70000;
    runPendingTick(ctx2);
    ctx2.timeOffsetMs += 6000;
    runPendingWatchdog(ctx2);
    ctx2.app.project.file = new FakeFile(aepB2);
    ctx2.timeOffsetMs += 2000;
    runPendingTick(ctx2);
    ctx2.timeOffsetMs += 1000;
    if (typeof ctx2.root.onResize === 'function') ctx2.root.onResize();
    ctx2.timeOffsetMs += 1000;
    if (typeof ctx2.root.onShow === 'function') ctx2.root.onShow();
    ctx2.root.onClose();
    log = readLog();
    const lines = log.split('\n').filter(function (l) { return l.trim() !== ''; });
    check(lines.length > 10 && lines.every(function (l) { return /^\d{13} \[[A-Za-z]+\] /.test(l); }),
        'RC42 调试日志每行带毫秒时间戳与事件标签: ' + JSON.stringify(lines.slice(0, 2)));
    const tags = ['[start]', '[schedule]', '[cancel]', '[tick]', '[watchdog]', '[report]', '[docCheck]', '[ensure]', '[stop]', '[panelClose]'];
    for (let ti = 0; ti < tags.length; ti++) {
        check(log.indexOf(tags[ti]) !== -1, 'RC42 调试日志包含事件 ' + tags[ti]);
    }
    check(/\[schedule\].*kind=tick-repeat:start.*delayMs=2000.*id=\d+/.test(log) &&
        /\[cancel\].*id=\d+/.test(log) &&
        /\[tick\] enter gen=/.test(log) && /\[tick\] exit gen=/.test(log) &&
        /\[tick\].*watchdog-rescue/.test(log) &&
        /\[watchdog\] enter gen=/.test(log) &&
        /\[docCheck\] switch old=/.test(log) &&
        /\[ensure\] reason=resize /.test(log) && /\[ensure\] reason=show /.test(log),
        'RC42 调试日志记录 schedule/cancel 数字 id、tick/watchdog/docCheck/ensure(reason) 事件: ' +
        JSON.stringify({ rescue: log.indexOf('watchdog-rescue') !== -1, resize: log.indexOf('reason=resize') !== -1, show: log.indexOf('reason=show') !== -1 }));
    check(log.indexOf('fake-document') === -1 && log.indexOf('SECRET') === -1, 'RC42 调试日志不写工程文件内容');
    // 删除开关后停止追加日志
    fs.unlinkSync(path.join(tempDir2, 'pst-ae-status-debug.on'));
    const sizeBeforeOff = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
    ctx2.api.startEngineeringStatus();
    ctx2.timeOffsetMs += 2000;
    runPendingTick(ctx2);
    const sizeAfterOff = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
    check(sizeAfterOff === sizeBeforeOff, 'RC42 移除 .on 后不再追加日志: ' + JSON.stringify({ sizeBeforeOff, sizeAfterOff }));
    ctx2.root.onClose();
}

// ============================================================================
// RC42 fix1 P1: 陈旧 busy 不阻断 watchdog / ensure(resize) 自愈与补跑
// ============================================================================
function testAeRc42Fix1StaleBusyUnblocksWatchdogAndEnsure() {
    // A) watchdog 路径：busy=true(busyAt 40s 前) + 主 tick repeat 丢失，推进 70s 后 watchdog 恢复并补跑
    const env1 = makeEnv('ae_rc42_fix1_busy_wd');
    useV3Config(env1);
    const aep1 = writeBytes(path.join(env1.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx1 = createAeContext(env1, aep1, '原场景', { instrument: true });
    const api1 = ctx1.api;
    const statusDir1 = path.join(env1.appdata, '项目规范助手');
    const statusPath1 = path.join(statusDir1, 'current_engineering_ae.json');
    const readInst1 = () => JSON.parse(fs.readFileSync(path.join(statusDir1, 'current_engineering_ae.' +
        JSON.parse(fs.readFileSync(statusPath1, 'utf8')).instanceId + '.json'), 'utf8'));
    const tickA0 = findPendingTask(ctx1, '__pstQnStatusTick');
    const pulseA0 = findPendingPulse(ctx1);
    const instBefore1 = readInst1().updatedAtMs;
    api1.setBusy(true);
    api1.setBusyAt(RealDate.now() + ctx1.timeOffsetMs - 40000);
    tickA0.cancelled = true; // 模拟主 repeat 任务被宿主丢弃，不再触发
    const tasksBeforeA = ctx1.tasks.length;
    ctx1.timeOffsetMs += 70000;
    runPendingWatchdog(ctx1);
    const tickA1 = findPendingTask(ctx1, '__pstQnStatusTick');
    const pulseA1 = findPendingPulse(ctx1);
    // 新行为：重挂主 tick(+1) + watchdog 巡检重挂过期 pulse(+1) + 推进过期 boot probe 链(+1) = +3
    check(api1.getBusy() === false && api1.getBusyAt() === 0 && !!tickA1 && tickA1.repeat === true &&
        typeof tickA1.id === 'number' && tickA1.id > 0 && tickA1.id !== tickA0.id && tickA1.cancelled === false &&
        !!pulseA0 && !!pulseA1 && pulseA1.repeat === true && pulseA1.id !== pulseA0.id &&
        ctx1.tasks.length === tasksBeforeA + 3 && ctx1.cancelledTasks.indexOf(tickA0.id) !== -1 &&
        ctx1.cancelledTasks.indexOf(pulseA0.id) !== -1 && api1.getTimers().probeCount === 1 &&
        ctx1.badCancelCalls.length === 0,
        'RC42 fix1 watchdog 清理陈旧 busy 并以数字 id 重挂主 repeat（同时巡检重挂过期 pulse/推进 probe 链）: ' +
        JSON.stringify({ busy: api1.getBusy(), busyAt: api1.getBusyAt(), old: tickA0.id, now: tickA1 && tickA1.id, pulse: [pulseA0 && pulseA0.id, pulseA1 && pulseA1.id], cancels: ctx1.cancelledTasks }));
    check(readInst1().updatedAtMs > instBefore1,
        'RC42 fix1 watchdog 清 stale busy 后补跑 tick 推进状态 updatedAtMs: ' +
        JSON.stringify({ before: instBefore1, after: readInst1().updatedAtMs }));
    ctx1.root.onClose();

    // B) resize -> _qnStatusEnsureThrottled -> ensure 路径：stale busy 不拦截节流/自愈，清 busy 后重挂并补跑
    const env2 = makeEnv('ae_rc42_fix1_busy_ensure');
    useV3Config(env2);
    const aep2 = writeBytes(path.join(env2.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx2 = createAeContext(env2, aep2, '原场景', { instrument: true });
    const api2 = ctx2.api;
    const statusDir2 = path.join(env2.appdata, '项目规范助手');
    const statusPath2 = path.join(statusDir2, 'current_engineering_ae.json');
    const readInst2 = () => JSON.parse(fs.readFileSync(path.join(statusDir2, 'current_engineering_ae.' +
        JSON.parse(fs.readFileSync(statusPath2, 'utf8')).instanceId + '.json'), 'utf8'));
    const tickB0 = findPendingTask(ctx2, '__pstQnStatusTick');
    const wdB0 = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulseB0 = findPendingPulse(ctx2);
    const instBefore2 = readInst2().updatedAtMs;
    api2.setBusy(true);
    api2.setBusyAt(RealDate.now() + ctx2.timeOffsetMs - 40000);
    tickB0.cancelled = true;
    const tasksBeforeB = ctx2.tasks.length;
    ctx2.timeOffsetMs += 70000;
    let resizeThrew = false;
    try {
        if (typeof ctx2.root.onResize === 'function') ctx2.root.onResize();
    } catch (eResizeFix1) { resizeThrew = true; }
    const tickB1 = findPendingTask(ctx2, '__pstQnStatusTick');
    const wdB1 = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulseB1 = findPendingPulse(ctx2);
    const probesB1 = ctx2.api.getProbes();
    // 新行为：tick/wd/pulse 重挂(+3) + 面板事件对称巡检推进过期 boot 链(+1) = +4
    check(resizeThrew === false && api2.getBusy() === false && api2.getBusyAt() === 0 &&
        !!tickB1 && tickB1.repeat === true && typeof tickB1.id === 'number' && tickB1.id > 0 && tickB1.id !== tickB0.id &&
        !!wdB1 && wdB1.repeat === true && typeof wdB1.id === 'number' && wdB1.id > 0 && wdB1.id !== wdB0.id &&
        !!pulseB0 && !!pulseB1 && pulseB1.repeat === true && pulseB1.delayMs === 15000 &&
        typeof pulseB1.id === 'number' && pulseB1.id > 0 && pulseB1.id !== pulseB0.id &&
        probesB1.length === 1 && probesB1[0].step === 1 && probesB1[0].delayMs === 5000 &&
        ctx2.tasks.length === tasksBeforeB + 4 && ctx2.cancelledTasks.indexOf(tickB0.id) !== -1 &&
        ctx2.cancelledTasks.indexOf(wdB0.id) !== -1 && ctx2.cancelledTasks.indexOf(pulseB0.id) !== -1 &&
        ctx2.badCancelCalls.length === 0,
        'RC42 fix1 resize/ensure 清理陈旧 busy 并重挂数字 id tick/watchdog/过期 probe pulse（同时巡检推进过期 boot 链）: ' +
        JSON.stringify({ busy: api2.getBusy(), tickIds: [tickB0.id, tickB1 && tickB1.id], wdIds: [wdB0.id, wdB1 && wdB1.id], pulseIds: [pulseB0 && pulseB0.id, pulseB1 && pulseB1.id], probes: probesB1, cancels: ctx2.cancelledTasks }));
    check(readInst2().updatedAtMs > instBefore2,
        'RC42 fix1 ensure 清 stale busy 后补跑 tick 推进状态 updatedAtMs: ' +
        JSON.stringify({ before: instBefore2, after: readInst2().updatedAtMs }));
    ctx2.root.onClose();
}

// ============================================================================
// RC42 fix1 P2: 无数字 taskID 宿主一次性兜底 pending 恢复 / 新鲜不重挂 / 失败不虚报
// ============================================================================
function testAeRc42Fix1NoIdHostFallbackPending() {
    const env = makeEnv('ae_rc42_fix1_noid_fallback');
    useV3Config(env);
    const aep = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, aep, '原场景', { instrument: true, scheduleNoId: true, scheduleRepeatFail: true });
    const api = ctx.api;
    const timers0 = api.getTimers();
    const tickOneShot0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wdOneShot0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const noidBootProbes = pendingProbeTasks(ctx);
    const noidPulse0 = findPendingPulse(ctx);
    check(ctx.tasks.length === 3 && noidBootProbes.length === 1 &&
        noidBootProbes[0].repeat === false && noidBootProbes[0].delayMs === 3000 && probeTagOf(noidBootProbes[0]) === 'boot-1' &&
        !!tickOneShot0 && tickOneShot0.repeat === false && tickOneShot0.delayMs === 2000 &&
        !!wdOneShot0 && wdOneShot0.repeat === false && wdOneShot0.delayMs === 5000 &&
        timers0.tickRepeatOk === false && timers0.watchdogRepeatOk === false &&
        timers0.oneShotPending === true && timers0.watchdogPending === true &&
        timers0.tickOneShotId === 0 && timers0.watchdogOneShotId === 0 &&
        timers0.tickOneShotAt > 0 && timers0.watchdogOneShotAt > 0 && timers0.probeCount === 1 &&
        timers0.probePulseId === 0 && timers0.probePulseIsRepeat === false && !noidPulse0,
        'RC42 fix1 无数字 id 宿主 repeat 失败时挂一次性兜底并记录 pending/时间戳（+RC44 无 id 链首 probe 记 id=0、pulse repeat 失败无任务）: ' +
        JSON.stringify({ timers0, tasks: ctx.tasks.length, boot: noidBootProbes.map(t => ({ id: t.id, delayMs: t.delayMs })) }));

    // ③ 新鲜 pending：ensure 不重复重挂、不重置时间戳、did=false
    ctx.timeOffsetMs += 1000;
    const tasksBeforeFresh = ctx.tasks.length;
    const didFresh = api.ensure('fresh-pending');
    const timersFresh = api.getTimers();
    check(didFresh === false && ctx.tasks.length === tasksBeforeFresh &&
        timersFresh.tickOneShotAt === timers0.tickOneShotAt && timersFresh.watchdogOneShotAt === timers0.watchdogOneShotAt &&
        timersFresh.lastTickAt === timers0.lastTickAt && timersFresh.oneShotPending === true &&
        timersFresh.watchdogPending === true && ctx.badCancelCalls.length === 0,
        'RC42 fix1 新鲜 pending 时 ensure 不重复重挂/不重置时间戳: ' + JSON.stringify({ didFresh, tasks: ctx.tasks.length }));

    // ① tick 一次性兜底丢失（pending=true, oneShotId=0）：超过 5s 时限后 ensure 重挂新兜底并保持 pending
    const lostTick = findPendingTask(ctx, '__pstQnStatusTick');
    const lastTickBeforeLost = api.getTimers().lastTickAt;
    lostTick.cancelled = true; // 模拟一次性任务被消耗/丢弃后回调未触发
    ctx.timeOffsetMs += 5000; // t0+6s：tick pending 超时；watchdog pending(10s 时限)仍新鲜
    const tasksBeforeLost = ctx.tasks.length;
    const didLostTick = api.ensure('lost-tick-oneshot');
    const newTick = findPendingTask(ctx, '__pstQnStatusTick');
    const timersLost = api.getTimers();
    check(didLostTick === true && !!newTick && newTick !== lostTick && newTick.repeat === false && newTick.delayMs === 2000 &&
        newTick.cancelled === false && ctx.tasks.length === tasksBeforeLost + 1 &&
        timersLost.oneShotPending === true && timersLost.tickRepeatOk === false &&
        timersLost.tickOneShotAt > timers0.tickOneShotAt && timersLost.lastTickAt > lastTickBeforeLost &&
        ctx.badCancelCalls.length === 0 && ctx.cancelledTasks.length === 0,
        'RC42 fix1 无 id 宿主 tick 一次性兜底丢失后 ensure 重挂新兜底并保持 pending: ' +
        JSON.stringify({ didLostTick, tasks: ctx.tasks.length, timersLost }));

    // ② 连续 ensure：不堆积任务；did=true 仅对应真实挂上新任务，新鲜 pending 均 did=false
    const tasksAfterLostRecover = ctx.tasks.length;
    const tsAfterLostRecover = api.getTimers();
    const didAgain1 = api.ensure('again-1');
    ctx.timeOffsetMs += 1000;
    const didAgain2 = api.ensure('again-2');
    ctx.timeOffsetMs += 1000;
    const didAgain3 = api.ensure('again-3');
    const tsAgain = api.getTimers();
    check(didAgain1 === false && didAgain2 === false && didAgain3 === false &&
        ctx.tasks.length === tasksAfterLostRecover && tsAgain.tickOneShotAt === tsAfterLostRecover.tickOneShotAt &&
        tsAgain.watchdogOneShotAt === tsAfterLostRecover.watchdogOneShotAt &&
        tsAgain.oneShotPending === true && tsAgain.watchdogPending === true && ctx.badCancelCalls.length === 0,
        'RC42 fix1 无 id 宿主连续 ensure 不堆积任务且 did 与实际新任务一致: ' +
        JSON.stringify({ did: [didAgain1, didAgain2, didAgain3], tasks: ctx.tasks.length }));

    // ① watchdog 一次性兜底丢失：超过 10s 时限后 ensure 重挂新 watchdog 兜底
    const lostWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const tsBeforeWdRecover = api.getTimers();
    lostWd.cancelled = true;
    ctx.timeOffsetMs += 2500; // t0+10.5s：watchdog pending 超时；tick pending(t6)仍新鲜(<5s)
    const tasksBeforeWdLoss = ctx.tasks.length;
    const didLostWd = api.ensure('lost-wd-oneshot');
    const newWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const tsAfterWdRecover = api.getTimers();
    check(didLostWd === true && !!newWd && newWd !== lostWd && newWd.repeat === false && newWd.delayMs === 5000 &&
        newWd.cancelled === false && ctx.tasks.length === tasksBeforeWdLoss + 1 &&
        tsAfterWdRecover.watchdogPending === true && tsAfterWdRecover.watchdogRepeatOk === false &&
        tsAfterWdRecover.watchdogOneShotAt > tsBeforeWdRecover.watchdogOneShotAt &&
        ctx.badCancelCalls.length === 0,
        'RC42 fix1 无 id 宿主 watchdog 一次性兜底丢失后 ensure 重挂新兜底: ' +
        JSON.stringify({ didLostWd, tasks: ctx.tasks.length, tsBeforeWdRecover, tsAfterWdRecover }));

    // 恢复失败（scheduleTask 抛异常）：did=false、不刷新健康时间戳、不虚报；恢复后重挂成功
    ctx.scheduleThrow = true;
    ctx.timeOffsetMs += 6000; // t0+16.5s：tick pending 过期；watchdog pending(t10.5)仍新鲜(<10s)
    const lastTickBeforeThrow = api.getTimers().lastTickAt;
    const tasksBeforeThrow = ctx.tasks.length;
    const didThrow = api.ensure('throw');
    const tsThrow = api.getTimers();
    check(didThrow === false && ctx.tasks.length === tasksBeforeThrow &&
        tsThrow.lastTickAt === lastTickBeforeThrow && tsThrow.tickOneShotAt === 0 &&
        tsThrow.oneShotPending === false && tsThrow.watchdogPending === true &&
        tsThrow.watchdogOneShotAt === tsAfterWdRecover.watchdogOneShotAt &&
        ctx.badCancelCalls.length === 0,
        'RC42 fix1 无 id 宿主恢复失败时 did=false且不刷新时间戳/不虚报: ' +
        JSON.stringify({ didThrow, lastTickBeforeThrow, lastTickAfter: tsThrow.lastTickAt, tsThrow }));
    ctx.scheduleThrow = false;
    const tasksBeforeRecover = ctx.tasks.length;
    const didRecover = api.ensure('recover');
    const recTick = findPendingTask(ctx, '__pstQnStatusTick');
    const tsRecover = api.getTimers();
    check(didRecover === true && !!recTick && recTick.repeat === false && recTick.delayMs === 2000 &&
        recTick.cancelled === false && ctx.tasks.length === tasksBeforeRecover + 1 &&
        tsRecover.oneShotPending === true && tsRecover.tickRepeatOk === false &&
        tsRecover.tickOneShotAt > 0 && tsRecover.lastTickAt > lastTickBeforeThrow &&
        ctx.badCancelCalls.length === 0,
        'RC42 fix1 无 id 宿主调度恢复后 ensure 重挂一次性兜底并补跑 tick: ' +
        JSON.stringify({ didRecover, tasks: ctx.tasks.length, tsRecover }));
    ctx.root.onClose();

    // 宿主返回 undefined（无 id）且 repeat 失败：兜底丢失同样可重挂
    const envU = makeEnv('ae_rc42_fix1_noid_undefined');
    useV3Config(envU);
    const aepU = writeBytes(path.join(envU.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctxU = createAeContext(envU, aepU, '原场景', { instrument: true, scheduleNoId: 'undefined', scheduleRepeatFail: true });
    const apiU = ctxU.api;
    const tmU0 = apiU.getTimers();
    const tasksU0 = ctxU.tasks.length;
    const lostU = findPendingTask(ctxU, '__pstQnStatusTick');
    if (lostU) lostU.cancelled = true;
    ctxU.timeOffsetMs += 6000;
    const didU = apiU.ensure('undefined-host-lost');
    const newU = findPendingTask(ctxU, '__pstQnStatusTick');
    const tmU1 = apiU.getTimers();
    check(!!lostU && didU === true && !!newU && newU !== lostU && newU.repeat === false &&
        tasksU0 === 3 && ctxU.tasks.length === tasksU0 + 1 && tmU0.oneShotPending === true && tmU1.oneShotPending === true &&
        tmU1.tickOneShotAt > tmU0.tickOneShotAt && tmU0.tickRepeatOk === false && ctxU.badCancelCalls.length === 0,
        'RC42 fix1 宿主返回 undefined（无 id）且 repeat 失败时兜底丢失可重挂: ' +
        JSON.stringify({ didU, tasks: ctxU.tasks.length, tmU0, tmU1 }));
    ctxU.root.onClose();

    // watchdog 触发路径（无 id 宿主）：tick 一次性兜底丢失，watchdog 正常触发时重挂 tick 兜底链
    const envWd = makeEnv('ae_rc42_fix1_noid_wd');
    useV3Config(envWd);
    const aepWd = writeBytes(path.join(envWd.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctxWd = createAeContext(envWd, aepWd, '原场景', { instrument: true, scheduleNoId: true, scheduleRepeatFail: true });
    const apiWd = ctxWd.api;
    const tmWd0 = apiWd.getTimers();
    const tasksWd0 = ctxWd.tasks.length;
    const wdTask = findPendingTask(ctxWd, '__pstQnStatusWatchdog');
    const lostTickWd = findPendingTask(ctxWd, '__pstQnStatusTick');
    if (lostTickWd) lostTickWd.cancelled = true;
    ctxWd.timeOffsetMs += 7000;
    runPendingWatchdog(ctxWd);
    const newTickWd = findPendingTask(ctxWd, '__pstQnStatusTick');
    const newWdTask = findPendingTask(ctxWd, '__pstQnStatusWatchdog');
    const tmWd1 = apiWd.getTimers();
    check(!!wdTask && !!lostTickWd && !!newTickWd && newTickWd !== lostTickWd &&
        newTickWd.repeat === false && newTickWd.delayMs === 2000 && newTickWd.cancelled === false &&
        !!newWdTask && newWdTask !== wdTask && newWdTask.repeat === false && newWdTask.delayMs === 5000 &&
        newWdTask.cancelled === false && tasksWd0 === 3 && ctxWd.tasks.length === tasksWd0 + 2 &&
        tmWd1.oneShotPending === true && tmWd1.watchdogPending === true &&
        tmWd1.tickOneShotAt > tmWd0.tickOneShotAt && tmWd1.watchdogOneShotAt > tmWd0.watchdogOneShotAt &&
        tmWd1.tickRepeatOk === false && tmWd1.watchdogRepeatOk === false && ctxWd.badCancelCalls.length === 0,
        'RC42 fix1 无 id 宿主 watchdog 触发时重挂丢失的 tick 兜底与下一轮 watchdog 兜底: ' +
        JSON.stringify({ tasks: ctxWd.tasks.length, tmWd0, tmWd1 }));
    ctxWd.root.onClose();
}

// ============================================================================
// RC42 fix1 P2: 状态写持久失败时 docCheck 拆分刷新/上报、退避、有限重试、切换重置
// ============================================================================
function testAeRc42Fix1DocReportFailureBackoffAndSwitch() {
    const env = makeEnv('ae_rc42_fix1_doc_fail');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(srcDir, 'KHXM_AE_第二场景_V01_张三.aep'));
    const aepC = writeBytes(path.join(srcDir, 'KHXM_AE_第三场景_V01_张三.aep'));
    const aepD = writeBytes(path.join(srcDir, 'KHXM_AE_第四场景_V01_张三.aep'));
    const aepE = writeBytes(path.join(srcDir, 'KHXM_AE_第五场景_V01_张三.aep'));
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const ui = ctx.ui;
    const api = ctx.api;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const readStatus = () => JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    const origRemoveAll = ui.ddProj.removeAll;
    let refreshCalls = 0;
    ui.ddProj.removeAll = function () { refreshCalls += 1; return origRemoveAll.call(this); };

    // ① 写失败首次：仍 refresh 一次、只内部上报一次（docCheck 不重复强制调用），进入 5s 退避
    ctx.failStatusWrites = true;
    ctx.app.project.file = new FakeFile(aepB);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    let ds = api.getDocState();
    const failedWritesFirst = ctx.failedStatusWrites || 0;
    check(refreshCalls === 1 && failedWritesFirst === 1 && ds.pending === true && ds.refreshPending === false &&
        ds.reportPending === true && ds.attempts === 1 && norm(readStatus().filePath) === norm(aepA),
        'RC42 fix1 写失败首次仍 refresh 一次且只上报一次并进入退避: ' +
        JSON.stringify({ refreshCalls, failedWritesFirst, ds, path: readStatus().filePath }));

    // 持续失败 5 个 tick：不重复 refreshState、不每 tick 强写（退避到期才重试一次）
    const failedBeforeLoop = ctx.failedStatusWrites || 0;
    for (let i = 0; i < 5; i++) {
        ctx.timeOffsetMs += 2000;
        runPendingTick(ctx);
    }
    ds = api.getDocState();
    const failedDeltaLoop = (ctx.failedStatusWrites || 0) - failedBeforeLoop;
    check(refreshCalls === 1 && failedDeltaLoop === 1 && ds.pending === true && ds.attempts === 2 &&
        ds.retryAt > RealDate.now() + ctx.timeOffsetMs && norm(readStatus().filePath) === norm(aepA),
        'RC42 fix1 持久失败 5 tick 不重复 refresh、不每 tick 强写（仅按退避重试 1 次）: ' +
        JSON.stringify({ refreshCalls, failedDeltaLoop, ds, failedWrites: ctx.failedStatusWrites }));

    // 写恢复后退避到期：仅补报成功并清 pending、不重复 refresh
    ctx.failStatusWrites = false;
    ctx.timeOffsetMs += 1500;
    runPendingTick(ctx);
    ds = api.getDocState();
    check(ds.pending === false && ds.reportPending === false && ds.attempts === 0 &&
        refreshCalls === 1 && norm(readStatus().filePath) === norm(aepB) &&
        String(ui.txtCurDoc.text || '').indexOf('第二场景') !== -1,
        'RC42 fix1 写恢复后补报成功清 pending（不重复 refresh）: ' +
        JSON.stringify({ ds, refreshCalls, path: readStatus().filePath, badge: String(ui.txtCurDoc.text || '') }));

    // ② 持久失败有限重试（最多 3 次后放弃 pending，交给正常 tick/心跳），恢复后正常 tick 补写
    const refreshBeforeC = refreshCalls;
    ctx.failStatusWrites = true;
    ctx.app.project.file = new FakeFile(aepC);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    ds = api.getDocState();
    check(refreshCalls === refreshBeforeC + 1 && ds.pending === true && ds.reportPending === true &&
        ds.attempts === 1 && norm(readStatus().filePath) === norm(aepB),
        'RC42 fix1 切到 C 写失败进入退避: ' + JSON.stringify({ ds, refreshCalls, failedWrites: ctx.failedStatusWrites }));
    const failedBeforeGiveup = ctx.failedStatusWrites || 0;
    for (let i = 0; i < 6; i++) {
        ctx.timeOffsetMs += 2000;
        runPendingTick(ctx);
    }
    ds = api.getDocState();
    const failedDeltaGiveup = (ctx.failedStatusWrites || 0) - failedBeforeGiveup;
    check(refreshCalls === refreshBeforeC + 1 && failedDeltaGiveup === 2 &&
        ds.pending === false && ds.reportPending === false && ds.attempts === 3 && ds.retryAt === 0 &&
        norm(readStatus().filePath) === norm(aepB),
        'RC42 fix1 持久写失败有限重试 3 次后清除 pending，期间不重复 refresh: ' +
        JSON.stringify({ refreshCalls, failedDeltaGiveup, ds, failedWrites: ctx.failedStatusWrites }));
    ctx.failStatusWrites = false;
    ctx.timeOffsetMs += 6000; // 最后一次失败后 5s 退避到期，正常 tick report(false) 补写
    runPendingTick(ctx);
    ds = api.getDocState();
    check(ds.pending === false && refreshCalls === refreshBeforeC + 1 &&
        norm(readStatus().filePath) === norm(aepC) &&
        String(ui.txtCurDoc.text || '').indexOf('第三场景') !== -1,
        'RC42 fix1 giveup 后写恢复由正常 tick report(false) 补写成功: ' +
        JSON.stringify({ ds, refreshCalls, path: readStatus().filePath, badge: String(ui.txtCurDoc.text || '') }));

    // ③ 失败退避期间文档再次切换：立即按新键 refresh+强制上报，不被旧退避卡住
    const refreshBeforeD = refreshCalls;
    ctx.failStatusWrites = true;
    ctx.app.project.file = new FakeFile(aepD);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    ds = api.getDocState();
    const retryAtD = ds.retryAt;
    check(refreshCalls === refreshBeforeD + 1 && ds.pending === true && ds.reportPending === true &&
        ds.attempts === 1 && retryAtD > 0 && norm(readStatus().filePath) === norm(aepC),
        'RC42 fix1 切到 D 写失败进入退避: ' + JSON.stringify({ ds, refreshCalls }));
    ctx.timeOffsetMs += 1000; // 尚未到 D 的退避时间
    ctx.app.project.file = new FakeFile(aepE);
    ctx.timeOffsetMs += 300;
    const failedBeforeE = ctx.failedStatusWrites || 0;
    runPendingTick(ctx);
    ds = api.getDocState();
    const failedDeltaE = (ctx.failedStatusWrites || 0) - failedBeforeE;
    check(refreshCalls === refreshBeforeD + 2 && ds.pending === true && ds.reportPending === true &&
        ds.attempts === 1 && failedDeltaE === 1 &&
        String(ui.txtCurDoc.text || '').indexOf('第五场景') !== -1,
        'RC42 fix1 退避期间切换新文档立即 refresh+上报，不被旧退避卡住: ' +
        JSON.stringify({ refreshCalls, failedDeltaE, ds, badge: String(ui.txtCurDoc.text || '') }));
    ctx.failStatusWrites = false;
    ctx.timeOffsetMs += 5000;
    runPendingTick(ctx);
    ds = api.getDocState();
    check(ds.pending === false && ds.reportPending === false && ds.attempts === 0 &&
        refreshCalls === refreshBeforeD + 2 && norm(readStatus().filePath) === norm(aepE),
        'RC42 fix1 新文档 E 退避到期补报成功清 pending: ' +
        JSON.stringify({ ds, refreshCalls, path: readStatus().filePath }));
    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'RC42 fix1 关闭清理状态文件');
}

// ============================================================================
// RC43: 切换工程后旧 app.project 宿主引用失效（比较抛"对象无效"）不再卡死状态上报
// ============================================================================
function testAeRc43StaleProjectRefDocSwitchRecovery() {
    const env = makeEnv('ae_rc43_stale_ref');
    useV3Config(env);
    const srcA = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const srcB = path.join(env.projB, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcA, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(srcB, 'KHXB_AE_第二项目_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true, hostRefEmulation: true });
    const api = ctx.api;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readStatus = () => JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    let st = readStatus();
    const docA = st.docId;
    check(norm(st.filePath) === norm(aepA) && !!docA, 'RC43 初始已保存工程 A 状态正确: ' + JSON.stringify(st));

    // ① 面板保持打开，AE 切到另一个已保存工程 B：旧 app.project 宿主引用失效，
    //    旧实现 getStatusDocId 首行 _qnStatusDocProject === null 直接抛"对象无效"导致每轮卡死。
    const projA = ctx.app.project;
    const projB = makeProject(ctx);
    projB.file = new FakeFile(aepB);
    projB.name = '第二项目';
    ctx.app.project = projB;
    ctx.invalidateHostRef(projA);
    const logBeforeSwitch = readLog().length;
    ctx.timeOffsetMs += 300;
    let tickErr = null;
    try { runPendingTick(ctx); } catch (eTick) { tickErr = eTick; }
    const switchLog = readLog().slice(logBeforeSwitch);
    st = readStatus();
    const docB = st.docId;
    check(tickErr === null, 'RC43 旧引用失效切换工程 B 时心跳 tick 不抛出: ' + (tickErr && tickErr.message));
    check(st.unsaved === false && norm(st.filePath) === norm(aepB) && !!docB && docB !== docA &&
        norm(st.projectPath) === norm(env.projB) && st.projectName === path.basename(env.projB),
        'RC43 旧引用失效后切到已保存工程 B：当轮 tick 写出新 filePath/docId: ' + JSON.stringify({ docA, docB, st, log: switchLog.split('\n').filter(function (l) { return /report|docCheck/.test(l); }) }));
    check(switchLog.indexOf('report-err=对象无效') === -1 && switchLog.indexOf('err stage=') === -1 &&
        /\[report\] result=write-file docId=/.test(switchLog),
        'RC43 切换当轮正常写状态（无对象无效异常日志）: ' +
        JSON.stringify(switchLog.split('\n').filter(function (l) { return /report|docCheck/.test(l); })));
    check(api.getDocIdState().hasProjectRef === true && api.getDocIdState().refNullStreak === 0,
        'RC43 切换后缓存宿主引用已刷新为工程 B: ' + JSON.stringify(api.getDocIdState()));

    // 切换后直接调用 reportCurrentEngineering(false)：不抛异常、返回 true（命中 skip-heartbeat）
    let directRet = null;
    let directErr = null;
    try { directRet = api.reportCurrentEngineering(false); } catch (eDirect) { directErr = eDirect; }
    check(directErr === null && directRet === true,
        'RC43 切换后 reportCurrentEngineering(false) 不抛异常且返回 true: ' +
        JSON.stringify({ directRet, err: directErr && directErr.message }));

    // 后续心跳稳定：同一 docId、不重复写状态文件、无异常
    const instPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.' + st.instanceId + '.json');
    const mirrorRawAfterSwitch = fs.readFileSync(statusPath, 'utf8');
    const instRawAfterSwitch = fs.readFileSync(instPath, 'utf8');
    const logBeforeHb = readLog().length;
    for (let i = 0; i < 3; i++) {
        ctx.timeOffsetMs += 2000;
        runPendingTick(ctx);
    }
    st = readStatus();
    const hbLog = readLog().slice(logBeforeHb);
    check(st.docId === docB && norm(st.filePath) === norm(aepB) &&
        fs.readFileSync(statusPath, 'utf8') === mirrorRawAfterSwitch &&
        fs.readFileSync(instPath, 'utf8') === instRawAfterSwitch &&
        hbLog.indexOf('report-err=') === -1 && hbLog.indexOf('err stage=') === -1 &&
        hbLog.indexOf('result=skip-heartbeat docId=' + docB) !== -1,
        'RC43 切换后多次心跳保持同一 docId、不重写状态文件且无异常: ' +
        JSON.stringify({ docB, now: st.docId, hb: hbLog.split('\n').filter(function (l) { return /report/.test(l); }) }));

    // ② 旧引用再次失效切到未保存新工程 -> 新 docId/unsaved；心跳稳定；未保存 -> 保存沿用同一 docId
    ctx.invalidateHostRef(projB);
    const projUnsaved = makeProject(ctx);
    projUnsaved.file = null;
    projUnsaved.name = '未保存新工程';
    ctx.app.project = projUnsaved;
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    st = readStatus();
    const docUnsaved = st.docId;
    check(st.unsaved === true && st.filePath === '' && st.title === '未保存新工程' &&
        !!docUnsaved && docUnsaved !== docB,
        'RC43 旧引用失效后切到未保存新工程：生成新 docId 并上报 unsaved: ' + JSON.stringify({ docB, docUnsaved, st }));
    const logBeforeUnsavedHb = readLog().length;
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    st = readStatus();
    check(st.unsaved === true && st.docId === docUnsaved &&
        readLog().slice(logBeforeUnsavedHb).indexOf('report-err=') === -1,
        'RC43 未保存工程后续心跳保持同一 docId: ' + JSON.stringify({ docUnsaved, now: st.docId }));
    const savePath = path.join(srcB, 'KHXB_AE_未保存保存后_V01_张三.aep');
    writeBytes(savePath);
    projUnsaved.file = new FakeFile(savePath);
    projUnsaved.name = '保存后的工程';
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    st = readStatus();
    check(st.unsaved === false && norm(st.filePath) === norm(savePath) && st.docId === docUnsaved,
        'RC43 未保存 -> 保存成功沿用同一 docId: ' + JSON.stringify({ docUnsaved, now: st.docId, st }));

    // ③ reportCurrentEngineering 兜底：宿主异常（如"对象无效"）不抛出、返回 false、记录失败阶段并保持
    //    _qnLastReportOk=false；异常消失后下一次上报立即恢复写盘（不永久卡死）
    const readInst = () => JSON.parse(fs.readFileSync(instPath, 'utf8'));
    const instBeforeFault = readInst().updatedAtMs;
    const logBeforeFault = readLog().length;
    api.failNextStatusDocIdOnce('对象无效');
    ctx.timeOffsetMs += 61000; // 超过 60s 心跳门限，正常路径下一轮应写盘
    let faultRet = null;
    let faultErr = null;
    try { faultRet = api.reportCurrentEngineering(false); } catch (eFault) { faultErr = eFault; }
    const faultLog = readLog().slice(logBeforeFault);
    check(faultErr === null && faultRet === false && api.getLastReportOk() === false &&
        faultLog.indexOf('[report] err stage=docId err=对象无效') !== -1 &&
        readInst().updatedAtMs === instBeforeFault,
        'RC43 上报宿主异常被兜底：返回 false、记录 stage=docId 且不写状态文件: ' +
        JSON.stringify({ faultRet, err: faultErr && faultErr.message, lastReportOk: api.getLastReportOk(), faultLog }));
    const logBeforeRecover = readLog().length;
    const recoverRet = api.reportCurrentEngineering(false);
    const recoverLog = readLog().slice(logBeforeRecover);
    const instAfterRecover = readInst().updatedAtMs;
    st = readStatus();
    check(recoverRet === true && api.getLastReportOk() === true && instAfterRecover > instBeforeFault &&
        recoverLog.indexOf('[report] result=write-file docId=' + docUnsaved + ' ') !== -1 &&
        st.docId === docUnsaved && norm(st.filePath) === norm(savePath),
        'RC43 宿主异常消失后下一次上报立即恢复写盘: ' +
        JSON.stringify({ recoverRet, lastReportOk: api.getLastReportOk(), before: instBeforeFault, after: instAfterRecover, recoverLog, st }));
    // 恢复后正常 tick 继续稳定（无重复失败日志）
    const logBeforeAfterFault = readLog().length;
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    const afterFaultLog = readLog().slice(logBeforeAfterFault);
    st = readStatus();
    check(st.docId === docUnsaved && norm(st.filePath) === norm(savePath) &&
        afterFaultLog.indexOf('report-err=') === -1 && afterFaultLog.indexOf('err stage=') === -1 &&
        afterFaultLog.indexOf('[tick] report ') !== -1 && afterFaultLog.indexOf('result=ok') !== -1,
        'RC43 异常恢复后 tick 持续稳定且不重复失败: ' + JSON.stringify(afterFaultLog.split('\n').filter(function (l) { return /tick|report/.test(l); })));

    ctx.root.onClose();
    check(!fs.existsSync(statusPath), 'RC43 面板关闭清理状态文件');
}

// ============================================================================
// RC44: AE 启动自动恢复会话链式 bootstrap probe + 周期 pulse 自愈（任务被宿主静默丢弃后自动重挂）
// ============================================================================
function testAeRc44StartupProbeRecovery() {
    const env = makeEnv('ae_rc44_probe_start');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(srcDir, 'KHXM_AE_第二场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const api = ctx.api;
    const statusDir = path.join(env.appdata, '项目规范助手');
    const statusPath = path.join(statusDir, 'current_engineering_ae.json');
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const readStatus = () => JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    const countActiveRepeat = (marker) => ctx.tasks.filter(t => t.code.indexOf(marker) !== -1 && !t.cancelled && t.repeat === true).length;

    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulse0 = findPendingPulse(ctx);
    const boot0 = pendingProbeTasks(ctx);
    check(!!tick0 && tick0.repeat === true && tick0.delayMs === 2000 && !!wd0 && wd0.repeat === true && wd0.delayMs === 5000 &&
        !!pulse0 && pulse0.repeat === true && pulse0.delayMs === 15000 &&
        boot0.length === 1 && boot0[0].repeat === false && boot0[0].delayMs === 3000 &&
        probeTagOf(boot0[0]) === 'boot-1' && boot0[0].id > 0 &&
        api.getTimers().probeCount === 1 && api.getTimers().chainBootNextIdx === 1 &&
        typeof ctx.sandbox.$.global.__pstQnStatusProbe === 'function' && typeof ctx.sandbox.$.global.__pstQnStatusPulse === 'function',
        'RC44 启动挂 tick/watchdog/pulse 三个 repeat + 链式阶梯只排第一步 boot probe（3s）: ' +
        JSON.stringify({ boot: boot0.map(t => ({ id: t.id, d: t.delayMs, tag: probeTagOf(t) })), pulse: pulse0 && pulse0.id, timers: api.getTimers() }));
    const st0 = readStatus();
    const docA = st0.docId;
    check(norm(st0.filePath) === norm(aepA), 'RC44 初始状态为工程 A');

    // 案例 2 重演：启动后 tick 正常跑一轮（t=2s），随后（启动收尾 / 首次加载工程）tick+watchdog 被宿主静默丢弃
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx);
    const stBeforeTickDrop = readStatus();
    const instPath = path.join(statusDir, 'current_engineering_ae.' + stBeforeTickDrop.instanceId + '.json');
    const instBeforeDrop = JSON.parse(fs.readFileSync(instPath, 'utf8')).updatedAtMs;
    dropTaskSilently(tick0);
    dropTaskSilently(wd0);
    check(ctx.cancelledTasks.length === 0, 'RC44 模拟宿主静默丢弃不经过 cancelTask');

    // t=3s boot 链首（boot-1，3s 正常触发）：tickAge=1s、wdAge=3s 均健康 → 不误重挂；仅链式续排下一步（间隔 5s 而非累计 8s）
    ctx.timeOffsetMs = 3000;
    const boot1Tag = probeTagOf(boot0[0]);
    runPendingProbe(ctx, boot1Tag);
    const probeAfterBoot1 = api.getProbes().filter(p => p.source === 'boot');
    const tmAfterBoot1 = api.getTimers();
    check(tmAfterBoot1.tickId === tick0.id && tmAfterBoot1.watchdogId === wd0.id &&
        ctx.cancelledTasks.length === 0 && tmAfterBoot1.probeFireCount === 1 &&
        probeAfterBoot1.length === 1 && probeAfterBoot1[0].step === 1 && probeAfterBoot1[0].delayMs === 5000 &&
        probeAfterBoot1[0].tag !== boot1Tag && probeAfterBoot1[0].id > boot0[0].id &&
        tmAfterBoot1.chainBootNextIdx === 2 &&
        readLog().indexOf('[probe] chain tag=' + boot1Tag + ' source=boot nextStep=1 delayMs=5000') !== -1,
        'RC44 boot-1 触发后仅判健康不重挂，并链式续排 boot 下一步（间隔 5s，step=1）: ' +
        JSON.stringify({ tickId: tmAfterBoot1.tickId, wdId: tmAfterBoot1.watchdogId, next: probeAfterBoot1, fires: tmAfterBoot1.probeFireCount }));

    // boot-2（应于 t=8s 触发，宿主延迟到 t=8.8s 才回调）：tickAge=6.8s > 6.5s → 判定失联；数字 id 取消旧 tick 并重挂 + 补跑 tick 识别工程 B
    ctx.timeOffsetMs = 8800;
    ctx.app.project.file = new FakeFile(aepB);
    const boot2Task = findPendingProbe(ctx, 'boot-');
    const boot2Tag = probeTagOf(boot2Task);
    const cancelsBeforeBoot2 = ctx.cancelledTasks.length;
    runProbeTask(ctx, boot2Task);
    const tickAfterBoot2 = findPendingTask(ctx, '__pstQnStatusTick');
    const timersAfterBoot2 = api.getTimers();
    const stAfterBoot2 = readStatus();
    const docB = stAfterBoot2.docId;
    check(!!tickAfterBoot2 && tickAfterBoot2.repeat === true && typeof tickAfterBoot2.id === 'number' && tickAfterBoot2.id > 0 &&
        tickAfterBoot2.id !== tick0.id && !tickAfterBoot2.cancelled && countActiveRepeat('__pstQnStatusTick') === 1 &&
        ctx.cancelledTasks.slice(cancelsBeforeBoot2).indexOf(tick0.id) !== -1 &&
        timersAfterBoot2.tickId === tickAfterBoot2.id && timersAfterBoot2.tickRepeatOk === true &&
        timersAfterBoot2.watchdogId === wd0.id,
        'RC44 boot-2 检测失联后以数字 id 取消旧 tick 并重挂唯一 repeat tick（watchdog 9s<15s 暂不重挂）: ' +
        JSON.stringify({ old: tick0.id, now: tickAfterBoot2 && tickAfterBoot2.id, cancels: ctx.cancelledTasks.slice(cancelsBeforeBoot2), wdId: timersAfterBoot2.watchdogId }));
    check(norm(stAfterBoot2.filePath) === norm(aepB) && stAfterBoot2.unsaved === false && !!docB && docB !== docA,
        'RC44 probe 恢复后立即补跑 tick 并识别工程切换到 B: ' + JSON.stringify({ docA, docB, st: stAfterBoot2 }));

    // 补跑 tick 的 docCheck 检测到工程切换，安排 doc 链首（1.2s）；boot 链续排 step2（间隔 7s）
    const docProbesAfterBoot2 = api.getProbes().filter(p => p.source === 'doc');
    const bootAfterBoot2 = api.getProbes().filter(p => p.source === 'boot');
    check(docProbesAfterBoot2.length === 1 && docProbesAfterBoot2[0].step === 0 && docProbesAfterBoot2[0].delayMs === 1200 &&
        docProbesAfterBoot2[0].id > 0 && docProbesAfterBoot2[0].tag.indexOf('doc-') === 0 &&
        bootAfterBoot2.length === 1 && bootAfterBoot2[0].step === 2 && bootAfterBoot2[0].delayMs === 7000 &&
        timersAfterBoot2.chainBootNextIdx === 3 && timersAfterBoot2.chainDocNextIdx === 1,
        'RC44 文档切换后安排 1 个 doc 链首（1.2s）+ boot 链续排下一步（间隔 7s）: ' +
        JSON.stringify({ doc: docProbesAfterBoot2, boot: bootAfterBoot2 }));
    const afterBoot2Log = readLog();
    check(afterBoot2Log.indexOf('[probe] result tag=' + boot2Tag + ' action=recover') !== -1 &&
        afterBoot2Log.indexOf('[remount] target=tick oldId=' + tick0.id + ' ') !== -1 &&
        /\[bootstrap\] docSwitch .*scheduledProbes=1 chainSteps=5/.test(afterBoot2Log) &&
        afterBoot2Log.indexOf('[probe] chain tag=' + boot2Tag + ' source=boot nextStep=2 delayMs=7000') !== -1,
        'RC44 诊断日志记录 [probe]/[remount]/[bootstrap] 链式字段: ' +
        JSON.stringify(afterBoot2Log.split('\n').filter(l => /probe (result|chain)|remount|bootstrap\] docSwitch/.test(l)).slice(-8)));

    // 健康触发 doc 链（1.2s -> +1.8s -> +3s -> +6s），期间恢复后的 tick 正常每 2s 运行，watchdog 自 t0 起一直未触发（至 14.8s 仍 <15s）
    ctx.timeOffsetMs = 10000;
    const docStep0Task = findPendingProbe(ctx, 'doc-');
    const docStep0Tag = probeTagOf(docStep0Task);
    const cancelsAfterBoot2 = ctx.cancelledTasks.length;
    runProbeTask(ctx, docStep0Task);
    const docAfter0 = api.getProbes().filter(p => p.source === 'doc');
    check(docAfter0.length === 1 && docAfter0[0].step === 1 && docAfter0[0].delayMs === 1800 &&
        docAfter0[0].tag !== docStep0Tag && api.getTimers().chainDocNextIdx === 2 &&
        api.getTimers().probeFireCount === 3 && api.getTimers().tickId === tickAfterBoot2.id &&
        ctx.cancelledTasks.length === cancelsAfterBoot2,
        'RC44 doc 链首触发后健康判读并续排 doc step1（间隔 1.8s，不叠加）: ' + JSON.stringify(docAfter0));

    ctx.timeOffsetMs = 11800;
    const docStep1Task = findPendingProbe(ctx, 'doc-');
    runProbeTask(ctx, docStep1Task);
    const docAfter1 = api.getProbes().filter(p => p.source === 'doc');
    check(docAfter1.length === 1 && docAfter1[0].step === 2 && docAfter1[0].delayMs === 3000 &&
        api.getTimers().chainDocNextIdx === 3 && api.getTimers().probeFireCount === 4,
        'RC44 doc step1 触发后健康判读并续排 doc step2（间隔 3s）: ' + JSON.stringify(docAfter1));

    ctx.timeOffsetMs = 12800;
    runPendingTick(ctx);
    ctx.timeOffsetMs = 14800;
    const docStep2Task = findPendingProbe(ctx, 'doc-');
    runProbeTask(ctx, docStep2Task);
    const docAfter2 = api.getProbes().filter(p => p.source === 'doc');
    check(docAfter2.length === 1 && docAfter2[0].step === 3 && docAfter2[0].delayMs === 6000 &&
        api.getTimers().chainDocNextIdx === 4 && api.getTimers().probeFireCount === 5 &&
        api.getTimers().tickId === tickAfterBoot2.id && api.getTimers().watchdogId === wd0.id,
        'RC44 doc step2 触发后健康判读并续排 doc step3（间隔 6s）: ' + JSON.stringify(docAfter2));

    // t=15.8s boot step2（原间隔 7s）：tick 距上次 3s 健康，watchdog 已 15.8s 未触发 (>15s) → ensure 仅重挂 watchdog
    ctx.timeOffsetMs = 15800;
    const boot3Task = findPendingProbe(ctx, 'boot-');
    const boot3Tag = probeTagOf(boot3Task);
    const cancelsBeforeBoot3 = ctx.cancelledTasks.length;
    const logBeforeBoot3 = readLog().length;
    runProbeTask(ctx, boot3Task);
    const wdAfterBoot3 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const tmAfterBoot3 = api.getTimers();
    const pendingAfterBoot3 = api.getProbes();
    const boot3Log = readLog().slice(logBeforeBoot3);
    check(!!wdAfterBoot3 && wdAfterBoot3.repeat === true && typeof wdAfterBoot3.id === 'number' && wdAfterBoot3.id > 0 &&
        wdAfterBoot3.id !== wd0.id && !wdAfterBoot3.cancelled && countActiveRepeat('__pstQnStatusWatchdog') === 1 &&
        ctx.cancelledTasks.slice(cancelsBeforeBoot3).indexOf(wd0.id) !== -1 &&
        countActiveRepeat('__pstQnStatusTick') === 1 &&
        ctx.cancelledTasks.slice(cancelsBeforeBoot3).indexOf(tickAfterBoot2.id) === -1 &&
        tmAfterBoot3.watchdogId === wdAfterBoot3.id && tmAfterBoot3.probeFireCount === 6 &&
        boot3Log.indexOf('[probe] result tag=' + boot3Tag + ' action=recover') !== -1 &&
        boot3Log.indexOf('[remount] target=watchdog oldId=' + wd0.id + ' ') !== -1,
        'RC44 boot 链后续 probe 检测 watchdog 超 15s 未触发并重挂唯一 repeat watchdog（健康 tick 不被重挂）: ' +
        JSON.stringify({ old: wd0.id, now: wdAfterBoot3 && wdAfterBoot3.id, cancels: ctx.cancelledTasks.slice(cancelsBeforeBoot3) }));
    check(pendingAfterBoot3.length === 2 &&
        pendingAfterBoot3.some(p => p.source === 'boot' && p.step === 3 && p.delayMs === 15000) &&
        pendingAfterBoot3.some(p => p.source === 'doc' && p.step === 3 && p.delayMs === 6000) &&
        tmAfterBoot3.chainBootNextIdx === 4 && tmAfterBoot3.chainDocNextIdx === 4,
        'RC44 boot/doc 两条链各自只保留 1 个待触发下一步（boot step3 15s + doc step3 6s）: ' +
        JSON.stringify(pendingAfterBoot3));

    // 被重挂的旧 tick / 旧 watchdog 若被宿主"复活"回调（同 gen 旧令牌）必须忽略，避免重复 tick 循环
    ctx.app.project.file = new FakeFile(aepA);
    const tasksBeforeRevive = ctx.tasks.length;
    const cancelsBeforeRevive = ctx.cancelledTasks.length;
    const instBeforeRevive = JSON.parse(fs.readFileSync(instPath, 'utf8')).updatedAtMs;
    ctx.timeOffsetMs += 2000;
    vm.runInContext(tick0.code, ctx.sandbox);
    vm.runInContext(wd0.code, ctx.sandbox);
    const reviveLog = readLog();
    check(ctx.tasks.length === tasksBeforeRevive && ctx.cancelledTasks.length === cancelsBeforeRevive &&
        JSON.parse(fs.readFileSync(instPath, 'utf8')).updatedAtMs === instBeforeRevive &&
        norm(readStatus().filePath) === norm(aepB) &&
        reviveLog.indexOf('[tick] ignore-stale-token gen=') !== -1 &&
        reviveLog.indexOf('[watchdog] ignore-stale-token gen=') !== -1,
        'RC44 同 gen 旧 tick/watchdog 复活回调按令牌忽略，不产生重复循环/不写状态/不取消: ' +
        JSON.stringify({ tasks: ctx.tasks.length, cancels: ctx.cancelledTasks.slice(cancelsBeforeRevive) }));
    ctx.app.project.file = new FakeFile(aepB);

    // 关闭：取消全部待触发 probe（boot step3 + doc step3）+ tick/watchdog/pulse，清理 registry/状态文件
    const pendingProbeIds = api.getProbes().map(p => p.id);
    const pendingTickId = findPendingTask(ctx, '__pstQnStatusTick').id;
    const pendingWdId = findPendingTask(ctx, '__pstQnStatusWatchdog').id;
    const pendingPulseTask = findPendingPulse(ctx);
    const pendingPulseId = pendingPulseTask.id;
    const pendingProbeCodes = pendingProbeTasks(ctx).map(t => t.code);
    const pendingPulseCode = pendingPulseTask.code;
    check(pendingProbeIds.length === 2 && pendingProbeIds.every(id => id > 0),
        'RC44 关闭前仍有 2 个待触发 probe（boot step3 + doc step3）: ' + JSON.stringify(pendingProbeIds));
    ctx.root.onClose();
    check(pendingProbeIds.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        ctx.cancelledTasks.indexOf(pendingTickId) !== -1 && ctx.cancelledTasks.indexOf(pendingWdId) !== -1 &&
        ctx.cancelledTasks.indexOf(pendingPulseId) !== -1 && ctx.badCancelCalls.length === 0,
        'RC44 面板关闭按数字 id 取消 tick/watchdog/pulse 与全部待触发 probe，无字符串调用: ' + JSON.stringify(ctx.cancelledTasks.slice(-12)));
    check(ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPath),
        'RC44 面板关闭清理 registry 与状态文件');
    const tasksAfterClose = ctx.tasks.length;
    const cancelsAfterClose = ctx.cancelledTasks.length;
    for (let i = 0; i < pendingProbeCodes.length; i++) vm.runInContext(pendingProbeCodes[i], ctx.sandbox);
    vm.runInContext(pendingPulseCode, ctx.sandbox);
    check(ctx.tasks.length === tasksAfterClose && ctx.cancelledTasks.length === cancelsAfterClose &&
        !fs.existsSync(statusPath) && ctx.badCancelCalls.length === 0,
        'RC44 关闭后旧 probe/pulse 回调空转直接 return（不调度/不取消/不重建状态）');
    check(instBeforeDrop > 0 && fs.existsSync(statusDir), 'RC44 基线实例文件存在性校验');
}

// ============================================================================
// RC44: 链式 probe 阶梯逐级触发 + 正常会话不误触发/不叠加 + 延迟首探针恢复
// ============================================================================
function testAeRc44ProbeDropLadderAndNormalNoFalseTrigger() {
    // 1) 正常会话：tick(2s)/watchdog(5s)/pulse(15s) 始终按时运行；链式 boot 阶梯只在上一跳触发后续排下一跳，
    //    结束后补挂 tail 并每 30s 周期自续；全程 healthy 不重挂/不取消/不叠加、无 missed、无高频扫描
    const env = makeEnv('ae_rc44_probe_healthy');
    useV3Config(env);
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const api = ctx.api;
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const countPending = (marker) => ctx.tasks.filter(t => t.code.indexOf(marker) !== -1 && !t.cancelled && !t.executed).length;

    const sim = { tickAt: 2000, wdAt: 5000, pulseAt: 15000 };
    const runHealthyUntil = (target) => {
        while (true) {
            const nt = sim.tickAt <= target ? sim.tickAt : Infinity;
            const nw = sim.wdAt <= target ? sim.wdAt : Infinity;
            const np = sim.pulseAt <= target ? sim.pulseAt : Infinity;
            const nextAt = Math.min(nt, nw, np);
            if (!isFinite(nextAt)) break;
            ctx.timeOffsetMs = nextAt;
            if (nt === nextAt) { runPendingTick(ctx); sim.tickAt += 2000; }
            if (nw === nextAt) { runPendingWatchdog(ctx); sim.wdAt += 5000; }
            if (np === nextAt) { runPendingPulse(ctx); sim.pulseAt += 15000; }
        }
        ctx.timeOffsetMs = target;
    };

    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulse0 = findPendingPulse(ctx);
    const tasksAtStart = ctx.tasks.length;
    check(!!tick0 && !!wd0 && !!pulse0 && tasksAtStart === 4 &&
        pendingProbeTasks(ctx).length === 1 && api.getTimers().probeCount === 1 &&
        api.getTimers().chainBootNextIdx === 1,
        'RC44 健康会话启动仅 4 个任务（tick/watchdog/pulse + 链首 boot probe）: ' +
        JSON.stringify(ctx.tasks.map(t => ({ id: t.id, d: t.delayMs, r: t.repeat, tag: probeTagOf(t) }))));

    const bootFireTimes = [3000, 8000, 15000, 30000, 60000];
    const bootGaps = [3000, 5000, 7000, 15000, 30000];
    const bootTags = [];
    for (let i = 0; i < bootFireTimes.length; i++) {
        runHealthyUntil(bootFireTimes[i]);
        const task = findPendingProbe(ctx, 'boot-');
        const tag = probeTagOf(task);
        bootTags.push(tag);
        const probesBefore = api.getProbes();
        check(!!task && task.delayMs === bootGaps[i] && task.repeat === false && typeof task.id === 'number' && task.id > 0 &&
            probesBefore.length === 1 && probesBefore[0].step === i && probesBefore[0].delayMs === bootGaps[i] &&
            api.getTimers().chainBootNextIdx === i + 1,
            'RC44 链式阶梯第 ' + (i + 1) + ' 步待触发 probe 间隔 ' + bootGaps[i] + 'ms（step=' + i + '，同刻仅 1 个）: ' +
            JSON.stringify({ task: task && { id: task.id, tag: tag, delayMs: task.delayMs }, probes: probesBefore }));
        runProbeTask(ctx, task);
        const tm = api.getTimers();
        check(tm.tickId === tick0.id && tm.watchdogId === wd0.id && tm.probePulseId === pulse0.id &&
            ctx.cancelledTasks.length === 0 && tm.probeFireCount === i + 1,
            'RC44 正常会话 ' + tag + ' 判健康不重挂/不取消: ' +
            JSON.stringify({ tickId: tm.tickId, wdId: tm.watchdogId, pulseId: tm.probePulseId, fires: tm.probeFireCount }));
        if (i < bootFireTimes.length - 1) {
            const next = api.getProbes();
            check(next.length === 1 && next[0].source === 'boot' && next[0].step === i + 1 &&
                next[0].delayMs === bootGaps[i + 1] && ctx.tasks.length === tasksAtStart + i + 1,
                'RC44 第 ' + (i + 1) + ' 步触发后才排下一步（step ' + (i + 1) + '，间隔 ' + bootGaps[i + 1] + 'ms）: ' +
                JSON.stringify({ next: next, tasks: ctx.tasks.length }));
        }
    }
    const tailAfterBoot = api.getProbes();
    check(tailAfterBoot.length === 1 && tailAfterBoot[0].source === 'tail' && tailAfterBoot[0].step === -1 &&
        tailAfterBoot[0].delayMs === 30000 && tailAfterBoot[0].id > 0 &&
        api.getTimers().chainBootNextIdx === -1 && api.getTimers().probeCount === 1 &&
        ctx.tasks.length === tasksAtStart + 5 &&
        readLog().indexOf('[probe] rearm tag=' + bootTags[4] + ' action=tail ok=1') !== -1,
        'RC44 链式阶梯 5 步触发完后补挂 1 个 tail probe（30s 一次性数字 id）: ' + JSON.stringify(tailAfterBoot));

    // 健康会话推进到 t=120s：pulse 每 15s、tail 每 30s 触发，均健康 → tail 周期自续，tick/watchdog/pulse 始终各 1 个原任务
    const tailTimes = [90000, 120000];
    const tailTags = [];
    let lastTailSchedAt = tailAfterBoot[0].schedAtMs;
    for (let ti = 0; ti < tailTimes.length; ti++) {
        runHealthyUntil(tailTimes[ti]);
        const tailTask = findPendingProbe(ctx, 'tail-');
        const tailTag = probeTagOf(tailTask);
        tailTags.push(tailTag);
        check(!!tailTask && tailTask.delayMs === 30000 && tailTask.repeat === false && tailTask.id > 0,
            'RC44 tail probe 按时到期待触发（30s）: ' + JSON.stringify(tailTask && { id: tailTask.id, tag: tailTag, delayMs: tailTask.delayMs }));
        runProbeTask(ctx, tailTask);
        const tm = api.getTimers();
        const nextProbe = api.getProbes();
        check(tm.tickId === tick0.id && tm.watchdogId === wd0.id && tm.probePulseId === pulse0.id &&
            ctx.cancelledTasks.length === 0 && tm.probeFireCount === 6 + ti &&
            nextProbe.length === 1 && nextProbe[0].source === 'tail' && nextProbe[0].delayMs === 30000 &&
            nextProbe[0].id !== tailTask.id && nextProbe[0].schedAtMs > lastTailSchedAt &&
            ctx.tasks.length === tasksAtStart + 6 + ti,
            'RC44 tail ' + (ti + 1) + ' 触发判健康不重挂并续挂下一条 tail（周期尾链可持续）: ' +
            JSON.stringify({ tm: tm, next: nextProbe, tasks: ctx.tasks.length }));
        lastTailSchedAt = nextProbe[0].schedAtMs;
    }
    const healthyLog = readLog();
    check(countPending('__pstQnStatusTick') === 1 && countPending('__pstQnStatusWatchdog') === 1 &&
        countPending('__pstQnStatusPulse') === 1 && pendingProbeTasks(ctx).length === 1 &&
        ctx.tasks.length === tasksAtStart + 7 && api.getTimers().pulseFireCount === 8,
        'RC44 120s 健康会话结束时 tick/watchdog/pulse 仍各 1 个原任务，tail 持续 1 个待触发: ' +
        JSON.stringify({ tasks: ctx.tasks.length, pulseFires: api.getTimers().pulseFireCount, probes: api.getProbes() }));
    check(healthyLog.indexOf('[probe] result tag=' + bootTags[0] + ' action=healthy') !== -1 &&
        healthyLog.indexOf('[probe] result tag=' + bootTags[4] + ' action=healthy') !== -1 &&
        healthyLog.indexOf('[probe] rearm tag=' + tailTags[0] + ' action=tail-chain pending=1') !== -1 &&
        healthyLog.indexOf('[remount]') === -1 && healthyLog.indexOf('[cancel]') === -1 &&
        healthyLog.indexOf('[probe] missed') === -1 &&
        healthyLog.indexOf('action=tail-chain') !== healthyLog.lastIndexOf('action=tail-chain') &&
        /\[pulse\] fire gen=/.test(healthyLog) && /\[probe\] maint reason=pulse pruned=0/.test(healthyLog),
        'RC44 正常会话诊断日志无 remount/cancel/missed，probe 全 healthy + tail 续挂 + pulse 巡检: ' +
        JSON.stringify(healthyLog.split('\n').filter(l => /remount|cancel|missed|result tag|rearm/.test(l)).slice(-8)));
    ctx.root.onClose();

    // 2) 案例 1 重演：启动后 tick 从未跑过，且 tick/watchdog 也被宿主静默丢弃；boot 链首延迟到 t=16s 才命中 → 一次恢复两者并识别工程 B
    const env2 = makeEnv('ae_rc44_probe_dropped');
    useV3Config(env2);
    const srcDir2 = path.join(env2.proj, '03_AE合成工程', '01_主工程文件');
    const aepA2 = writeBytes(path.join(srcDir2, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB2 = writeBytes(path.join(srcDir2, 'KHXM_AE_第二场景_V01_张三.aep'));
    const tempDir2 = path.join(env2.base, 'temp');
    writeBytes(path.join(tempDir2, 'pst-ae-status-debug.on'), '1');
    const ctx2 = createAeContext(env2, aepA2, '原场景', { instrument: true });
    const api2 = ctx2.api;
    const statusPath2 = path.join(env2.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPath2 = path.join(tempDir2, 'pst-ae-status-debug.log');
    const readLog2 = () => fs.existsSync(logPath2) ? fs.readFileSync(logPath2, 'utf8') : '';
    const readStatus2 = () => JSON.parse(fs.readFileSync(statusPath2, 'utf8'));
    const norm2 = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    const countActive2 = (marker) => ctx2.tasks.filter(t => t.code.indexOf(marker) !== -1 && !t.cancelled && t.repeat === true).length;
    const tick20 = findPendingTask(ctx2, '__pstQnStatusTick');
    const wd20 = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulse20 = findPendingPulse(ctx2);
    const boot20 = pendingProbeTasks(ctx2);
    check(!!tick20 && !!wd20 && !!pulse20 && boot20.length === 1 && boot20[0].repeat === false &&
        boot20[0].delayMs === 3000 && probeTagOf(boot20[0]) === 'boot-1',
        'RC44 案例 1 启动只挂 1 个 boot 链首（3s）: ' + JSON.stringify({ boot: boot20.map(t => ({ id: t.id, d: t.delayMs, tag: probeTagOf(t) })), pulseId: pulse20 && pulse20.id }));
    const boot20Tag = probeTagOf(boot20[0]);
    dropTaskSilently(tick20);
    dropTaskSilently(wd20);
    ctx2.app.project.file = new FakeFile(aepB2);
    ctx2.timeOffsetMs += 16000;
    const logBeforeHit = readLog2().length;
    runProbeTask(ctx2, boot20[0]);
    const tickNew = findPendingTask(ctx2, '__pstQnStatusTick');
    const wdNew = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulseNew = findPendingPulse(ctx2);
    const spawnLog = readLog2().slice(logBeforeHit);
    check(!!tickNew && tickNew.repeat === true && tickNew.id > 0 && tickNew.id !== tick20.id && !tickNew.cancelled &&
        !!wdNew && wdNew.repeat === true && wdNew.id > 0 && wdNew.id !== wd20.id && !wdNew.cancelled &&
        ctx2.cancelledTasks.indexOf(tick20.id) !== -1 && ctx2.cancelledTasks.indexOf(wd20.id) !== -1 &&
        countActive2('__pstQnStatusTick') === 1 && countActive2('__pstQnStatusWatchdog') === 1 &&
        ctx2.badCancelCalls.length === 0 && api2.getTimers().probeFireCount === 1 &&
        !!pulseNew && !pulseNew.cancelled && api2.getTimers().probePulseId === pulseNew.id,
        'RC44 启动后 tick/watchdog 被丢且链首延迟命中时，probe 一次恢复 tick+watchdog（各仅 1 个活跃 repeat）: ' +
        JSON.stringify({ old: [tick20.id, wd20.id], now: [tickNew && tickNew.id, wdNew && wdNew.id], cancels: ctx2.cancelledTasks }));
    check(norm2(readStatus2().filePath) === norm2(aepB2),
        'RC44 案例 1（启动后 tick 从未运行）延迟 probe 恢复后立即补跑写出当前工程 B: ' + readStatus2().filePath);
    check(spawnLog.indexOf('[probe] fire tag=' + boot20Tag + ' ') !== -1 &&
        /lateMs=1[23]\d{3}/.test(spawnLog) &&
        spawnLog.indexOf('[probe] result tag=' + boot20Tag + ' action=recover') !== -1 &&
        /\[remount\] target=tick oldId=/.test(spawnLog) && /\[remount\] target=watchdog oldId=/.test(spawnLog) &&
        /\[bootstrap\] docSwitch .*scheduledProbes=1/.test(spawnLog),
        'RC44 诊断日志记录延迟 probe 命中 recover、tick/watchdog remount 与 docSwitch: ' +
        JSON.stringify(spawnLog.split('\n').filter(l => /probe|remount|docSwitch/.test(l)).slice(0, 12)));
    const bootNext = api2.getProbes().filter(p => p.source === 'boot');
    check(bootNext.length === 1 && bootNext[0].step === 1 && bootNext[0].delayMs === 5000,
        'RC44 延迟命中的链首仍续排 boot 下一步（间隔 5s）: ' + JSON.stringify(bootNext));
    // 恢复后的新 tick 持续运行：切回 A 后下一轮正常识别
    ctx2.timeOffsetMs += 2000;
    ctx2.app.project.file = new FakeFile(aepA2);
    runPendingTick(ctx2);
    check(norm2(readStatus2().filePath) === norm2(aepA2), 'RC44 恢复后的新 tick 正常识别切回工程 A');
    ctx2.root.onClose();
    check(!fs.existsSync(statusPath2) && ctx2.badCancelCalls.length === 0, 'RC44 案例 1 场景关闭清理状态文件且无字符串 cancelTask');
}

// ============================================================================
// RC44: 文档切换 doc 链首探测 + 大工程卡顿重挂 + 面板事件自愈
// ============================================================================
function testAeRc44DocSwitchProbeAndPanelEvents() {
    const env = makeEnv('ae_rc44_doc_probe');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(srcDir, 'KHXM_AE_第二场景_V01_张三.aep'));
    const aepC = writeBytes(path.join(srcDir, 'KHXM_AE_第三场景_V01_张三.aep'));
    const aepD = writeBytes(path.join(srcDir, 'KHXM_AE_第四场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const api = ctx.api;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const readStatus = () => JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulse0 = findPendingPulse(ctx);

    // ① 切到 B：tick 发现切换 → 安排 doc 链首（1 个，1.2s）+ 强制健康校验（健康 → 不重挂）
    ctx.app.project.file = new FakeFile(aepB);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    const docProbes1 = api.getProbes().filter(p => p.source === 'doc');
    const stB = readStatus();
    check(!!tick0 && !!wd0 && !!pulse0 &&
        docProbes1.length === 1 && docProbes1[0].id > 0 && docProbes1[0].step === 0 && docProbes1[0].delayMs === 1200 &&
        docProbes1[0].tag.indexOf('doc-') === 0 && api.getTimers().chainDocNextIdx === 1 &&
        api.getTimers().tickId === tick0.id && api.getTimers().watchdogId === wd0.id && api.getTimers().probePulseId === pulse0.id &&
        ctx.cancelledTasks.length === 0 && norm(stB.filePath) === norm(aepB),
        'RC44 文档切换安排 1 个 doc 链首（1.2s）+ 强制健康校验；健康时不重挂: ' +
        JSON.stringify({ docProbes: docProbes1, cancels: ctx.cancelledTasks }));
    const docProbeIds1 = docProbes1.map(p => p.id);

    // ② 快速再切到 C：旧 doc probe 数字 id 取消，只保留新一轮链首 1 个（不堆积）
    ctx.app.project.file = new FakeFile(aepC);
    ctx.timeOffsetMs += 300;
    runPendingTick(ctx);
    const docProbes2 = api.getProbes().filter(p => p.source === 'doc');
    const docProbeIds2 = docProbes2.map(p => p.id);
    const stC = readStatus();
    check(docProbes2.length === 1 && docProbes2[0].step === 0 && docProbes2[0].delayMs === 1200 &&
        docProbeIds1.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        docProbeIds2.every(id => docProbeIds1.indexOf(id) === -1) &&
        api.getTimers().chainDocNextIdx === 1 && norm(stC.filePath) === norm(aepC) && ctx.badCancelCalls.length === 0,
        'RC44 快速连续切换替换旧 doc 链首 probe（数字 id 取消，不堆积）: ' +
        JSON.stringify({ old: docProbeIds1, now: docProbeIds2, cancels: ctx.cancelledTasks.slice(-6) }));

    // ③ 大工程加载卡顿 20s 后切到 D：延迟触发的本轮 tick 内 docCheck 强制 ensure 发现 tick/watchdog 过期 → 重挂（不嵌套补跑）
    const tickBeforeStall = findPendingTask(ctx, '__pstQnStatusTick');
    const wdBeforeStall = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const cancelsBeforeStall = ctx.cancelledTasks.length;
    const logBeforeStall = readLog().length;
    ctx.app.project.file = new FakeFile(aepD);
    ctx.timeOffsetMs += 20000;
    runPendingTick(ctx);
    const tickAfterStall = findPendingTask(ctx, '__pstQnStatusTick');
    const wdAfterStall = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const stallLog = readLog().slice(logBeforeStall);
    const stD = readStatus();
    const docProbesAfterStall = api.getProbes().filter(p => p.source === 'doc');
    check(!!tickAfterStall && tickAfterStall.repeat === true && tickAfterStall.id > 0 && tickAfterStall.id !== tickBeforeStall.id &&
        !tickAfterStall.cancelled && !!wdAfterStall && wdAfterStall.repeat === true && wdAfterStall.id > 0 &&
        wdAfterStall.id !== wdBeforeStall.id && !wdAfterStall.cancelled &&
        ctx.cancelledTasks.slice(cancelsBeforeStall).indexOf(tickBeforeStall.id) !== -1 &&
        ctx.cancelledTasks.slice(cancelsBeforeStall).indexOf(wdBeforeStall.id) !== -1 &&
        docProbesAfterStall.length === 1 && docProbesAfterStall[0].step === 0 && docProbesAfterStall[0].delayMs === 1200 &&
        docProbeIds2.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        api.getTimers().tickId === tickAfterStall.id && api.getTimers().watchdogId === wdAfterStall.id &&
        api.getTimers().probePulseId === pulse0.id &&
        ctx.tasks.filter(t => t.code.indexOf('__pstQnStatusTick') !== -1 && !t.cancelled && t.repeat === true).length === 1 &&
        ctx.tasks.filter(t => t.code.indexOf('__pstQnStatusWatchdog') !== -1 && !t.cancelled && t.repeat === true).length === 1,
        'RC44 大工程加载卡顿后文档切换强制 ensure 重挂 tick+watchdog（旧数字 id 取消，仅 1 活跃循环）并替换 doc 链首: ' +
        JSON.stringify({ old: [tickBeforeStall.id, wdBeforeStall.id], now: [tickAfterStall.id, wdAfterStall.id], docProbes: docProbesAfterStall, cancels: ctx.cancelledTasks.slice(cancelsBeforeStall) }));
    check(norm(stD.filePath) === norm(aepD) &&
        /\[bootstrap\] docSwitch .*scheduledProbes=1 .*ensure=1/.test(stallLog) &&
        /\[ensure\] reason=docSwitch action=tick /.test(stallLog) && /\[ensure\] reason=docSwitch action=watchdog /.test(stallLog) &&
        /\[remount\] target=tick oldId=/.test(stallLog) && /\[remount\] target=watchdog oldId=/.test(stallLog),
        'RC44 卡顿切换当轮仍写出新工程 D 且日志记录 docSwitch ensure/remount: ' +
        JSON.stringify(stallLog.split('\n').filter(l => /docSwitch|ensure|remount|bootstrap/.test(l)).slice(-10)));
    // 重挂前的旧 tick 回调（同 gen 旧令牌）被忽略，不产生嵌套/重复上报
    const tasksAfterStall = ctx.tasks.length;
    const cancelsAfterStall = ctx.cancelledTasks.length;
    const stDUnchanged = fs.readFileSync(statusPath, 'utf8');
    const logAfterStall = readLog().length;
    vm.runInContext(tickBeforeStall.code, ctx.sandbox);
    const staleTokenLog = readLog().slice(logAfterStall);
    check(ctx.tasks.length === tasksAfterStall && ctx.cancelledTasks.length === cancelsAfterStall &&
        fs.readFileSync(statusPath, 'utf8') === stDUnchanged && /\[tick\] ignore-stale-token gen=/.test(staleTokenLog),
        'RC44 卡顿重挂后的旧 tick 回调按旧令牌忽略（不重复 tick/不改状态）: ' +
        JSON.stringify(staleTokenLog.split('\n').filter(l => /tick/.test(l)).slice(0, 3)));

    // ④ 文档切换后新任务再次被宿主丢弃：待触发 doc 链首回调同样恢复并补跑识别最新工程
    ctx.app.project.file = new FakeFile(aepB);
    ctx.timeOffsetMs += 2000;
    runPendingTick(ctx); // 识别切回 B，并替换安排新的 doc 链首
    const tickNow = findPendingTask(ctx, '__pstQnStatusTick');
    const wdNow = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const docProbeBeforeDrop = findPendingProbe(ctx, 'doc-');
    const docProbesBeforeDrop = api.getProbes().filter(p => p.source === 'doc');
    check(!!tickNow && !!wdNow && !!docProbeBeforeDrop && docProbesBeforeDrop.length === 1 &&
        docProbesBeforeDrop[0].step === 0 && docProbesBeforeDrop[0].delayMs === 1200,
        'RC44 切回 B 后存在待触发 doc 链首供后续丢弃测试: ' +
        JSON.stringify({ doc: docProbesBeforeDrop, probeIds: api.getProbes() }));
    dropTaskSilently(tickNow);
    dropTaskSilently(wdNow);
    ctx.app.project.file = new FakeFile(aepD); // 丢弃期间又切到 D，恢复补跑应写出 D
    ctx.timeOffsetMs += 8000;
    const docProbePending = findPendingProbe(ctx, 'doc-');
    check(!!docProbePending && docProbePending === docProbeBeforeDrop && docProbePending.repeat === false &&
        /doc-\d+/.test(docProbePending.code),
        'RC44 存在待触发 doc 链首 probe 供恢复测试');
    // 记录当前待触发 boot probe 记录 tag（注意：stub 不会自动清理宿主已触发的旧一次性任务，
    // 已 prune 的旧任务仍留在 ctx.tasks，因此以 api.getProbes() 的存活记录为准）
    const bootRecBefore = api.getProbes().filter(p => p.source === 'boot')[0];
    const bootProbeTagBefore = (bootRecBefore && bootRecBefore.tag) || '';
    const logBeforeDocProbe = readLog().length;
    runProbeTask(ctx, docProbePending);
    const tickAfterDocProbe = findPendingTask(ctx, '__pstQnStatusTick');
    const probesAfterDocProbe = api.getProbes();
    const docAfterRecover = probesAfterDocProbe.filter(p => p.source === 'doc');
    const bootAfterRecover = probesAfterDocProbe.filter(p => p.source === 'boot');
    const docProbeLog = readLog().slice(logBeforeDocProbe);
    check(!!tickAfterDocProbe && tickAfterDocProbe.repeat === true && tickAfterDocProbe.id > 0 &&
        tickAfterDocProbe.id !== tickNow.id && ctx.cancelledTasks.indexOf(tickNow.id) !== -1 &&
        norm(readStatus().filePath) === norm(aepD) &&
        docAfterRecover.length === 1 && docAfterRecover[0].step === 0 && docAfterRecover[0].delayMs === 1200 &&
        api.getTimers().chainDocNextIdx === 1,
        'RC44 doc 链首触发检测失联后重挂 tick 并补跑识别工程 D（新一轮 doc 链只保留 1 个链首，不误推进旧记录）: ' +
        JSON.stringify({ old: tickNow.id, now: tickAfterDocProbe && tickAfterDocProbe.id, path: readStatus().filePath, docProbes: docAfterRecover }));
    check(bootProbeTagBefore !== '' &&
        docProbeLog.indexOf('[probe] missed tag=' + bootProbeTagBefore + ' ') !== -1 &&
        bootAfterRecover.length === 1 && bootAfterRecover[0].step === 2 && bootAfterRecover[0].delayMs === 7000 &&
        api.getTimers().chainBootNextIdx === 3,
        'RC44 doc 链首触发时：卡顿 tick 已推进到 boot step1，doc 触发再 prune 过期 boot step1 并链式推进到 step2（间隔 7s）: ' +
        JSON.stringify({ missedBoot: bootProbeTagBefore, boot: bootAfterRecover, probes: probesAfterDocProbe }));
    const pendingProbeIdsBeforeClose = api.getProbes().map(p => p.id);
    ctx.root.onClose();
    check(pendingProbeIdsBeforeClose.length === 2 && pendingProbeIdsBeforeClose.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        ctx.badCancelCalls.length === 0 && !fs.existsSync(statusPath),
        'RC44 doc probe 场景关闭按数字 id 取消全部待触发 probe 并清理状态: ' + JSON.stringify(ctx.cancelledTasks.slice(-6)));

    // ⑤ 面板事件补充：onMove / onActivate / hide / show 均可触发 ensure 自愈恢复
    const env2 = makeEnv('ae_rc44_panel_events');
    useV3Config(env2);
    const aepP = writeBytes(path.join(env2.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir2 = path.join(env2.base, 'temp');
    writeBytes(path.join(tempDir2, 'pst-ae-status-debug.on'), '1');
    const ctx2 = createAeContext(env2, aepP, '原场景', { instrument: true });
    const logPath2 = path.join(tempDir2, 'pst-ae-status-debug.log');
    const readLog2 = () => fs.existsSync(logPath2) ? fs.readFileSync(logPath2, 'utf8') : '';
    const tickP0 = findPendingTask(ctx2, '__pstQnStatusTick');
    const wdP0 = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulseP0 = findPendingPulse(ctx2);
    const bootP0 = findPendingProbe(ctx2, 'boot-');
    check(typeof ctx2.root.onMove === 'function' && typeof ctx2.root.onActivate === 'function' &&
        typeof ctx2.root.onResize === 'function' && typeof ctx2.root.onShow === 'function' &&
        ctx2.root.__listeners.hide && ctx2.root.__listeners.hide.length === 1 &&
        ctx2.root.__listeners.show && ctx2.root.__listeners.show.length >= 1 &&
        !!tickP0 && !!wdP0 && !!pulseP0 && !!bootP0,
        'RC44 面板绑定 onMove/onActivate/onResize/onShow 与 hide/show 事件自愈');
    dropTaskSilently(tickP0);
    dropTaskSilently(wdP0);
    ctx2.timeOffsetMs += 8000;
    ctx2.root.onMove(); // RC44 review3：tick 失联触发整轮重挂（保留 boot 链推进到 step1），不再只等旧阈值
    const tickAfterMove = findPendingTask(ctx2, '__pstQnStatusTick');
    const wdAfterMove = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulseAfterMove = findPendingPulse(ctx2);
    const bootAfterMove = findPendingProbe(ctx2, 'boot-');
    check(!!tickAfterMove && tickAfterMove.repeat === true && tickAfterMove.id > 0 && tickAfterMove.id !== tickP0.id &&
        !!wdAfterMove && wdAfterMove.repeat === true && wdAfterMove.id > 0 && wdAfterMove.id !== wdP0.id &&
        !!pulseAfterMove && pulseAfterMove.repeat === true && pulseAfterMove.id > 0 && pulseAfterMove.id !== pulseP0.id &&
        ctx2.cancelledTasks.indexOf(tickP0.id) !== -1 && ctx2.cancelledTasks.indexOf(wdP0.id) !== -1 &&
        ctx2.cancelledTasks.indexOf(pulseP0.id) !== -1 && ctx2.cancelledTasks.indexOf(bootP0.id) !== -1 &&
        ctx2.api.getTimers().tickId === tickAfterMove.id && ctx2.api.getTimers().watchdogId === wdAfterMove.id &&
        ctx2.api.getTimers().probePulseId === pulseAfterMove.id &&
        !!bootAfterMove && probeTagOf(bootAfterMove) !== probeTagOf(bootP0) &&
        ctx2.scheduleAttempts.filter(a => a.repeat && a.code.indexOf('__pstQnStatusTick') !== -1).slice(-1)[0].id === tickAfterMove.id &&
        ctx2.scheduleAttempts.filter(a => a.repeat && a.code.indexOf('__pstQnStatusWatchdog') !== -1).slice(-1)[0].id === wdAfterMove.id &&
        ctx2.scheduleAttempts.filter(a => a.repeat && a.code.indexOf('__pstQnStatusPulse') !== -1).slice(-1)[0].id === pulseAfterMove.id &&
        countActiveMarker(ctx2, '__pstQnStatusTick') === 1 && countActiveMarker(ctx2, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctx2, '__pstQnStatusPulse') === 1 &&
        ctx2.api.getProbes().length === 1 && ctx2.api.getProbes()[0].step === 1 && ctx2.api.getProbes()[0].delayMs === 5000,
        'RC44 面板 onMove 检测 tick 失联后整轮重挂 tick/watchdog/pulse 并保留推进 boot 链 step1（旧数字 id 全取消、无重复叠加）: ' +
        JSON.stringify({ old: [tickP0.id, wdP0.id, pulseP0.id, bootP0.id], now: [tickAfterMove && tickAfterMove.id, wdAfterMove && wdAfterMove.id, pulseAfterMove && pulseAfterMove.id, bootAfterMove && bootAfterMove.id], cancels: ctx2.cancelledTasks.slice(), probes: ctx2.api.getProbes() }));
    ctx2.timeOffsetMs += 2000;
    runPendingTick(ctx2); // t=10s
    ctx2.timeOffsetMs += 2000;
    runPendingTick(ctx2); // t=12s
    ctx2.timeOffsetMs += 2000;
    runPendingTick(ctx2); // t=14s
    ctx2.timeOffsetMs = 16000; // t=16s：tick 距上次 2s 新鲜；watchdog 自 t8 重挂后 8s 未触发（> 7.5s 面板快检阈值）
    const cancelsBeforeActivate = ctx2.cancelledTasks.length;
    ctx2.root.onActivate();
    const wdAfterActivate = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    check(!!wdAfterActivate && wdAfterActivate.repeat === true && wdAfterActivate.id > 0 && wdAfterActivate.id !== wdAfterMove.id &&
        ctx2.cancelledTasks.slice(cancelsBeforeActivate).indexOf(wdAfterMove.id) !== -1 &&
        ctx2.cancelledTasks.slice(cancelsBeforeActivate).indexOf(tickAfterMove.id) === -1 &&
        ctx2.api.getTimers().probePulseId === pulseAfterMove.id &&
        ctx2.tasks.filter(t => t.code.indexOf('__pstQnStatusTick') !== -1 && !t.cancelled && t.repeat === true).length === 1 &&
        ctx2.tasks.filter(t => t.code.indexOf('__pstQnStatusWatchdog') !== -1 && !t.cancelled && t.repeat === true).length === 1,
        'RC44 面板 onActivate 触发 ensure 仅重挂过期 watchdog（健康 tick/pulse 不重挂）: ' +
        JSON.stringify({ old: wdAfterMove.id, now: wdAfterActivate && wdAfterActivate.id, cancels: ctx2.cancelledTasks.slice(cancelsBeforeActivate) }));
    runPendingTick(ctx2); // onActivate 后恢复 tick 正常周期运行（健康基线）
    const tasksAtHealthy = ctx2.tasks.length;
    const cancelsAtHealthy = ctx2.cancelledTasks.length;
    const bootRecBeforeShow = ctx2.api.getProbes()[0];
    ctx2.timeOffsetMs += 1100;
    ctx2.root.dispatchEvent('hide');
    const tasksAfterHide = ctx2.tasks.length;
    ctx2.timeOffsetMs += 1100;
    ctx2.root.dispatchEvent('show');
    const panelLog = readLog2();
    const bootRecAfterShow = ctx2.api.getProbes()[0];
    const tickAfterShow = findPendingTask(ctx2, '__pstQnStatusTick');
    const wdAfterShow = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulseAfterShow = findPendingPulse(ctx2);
    check(tasksAfterHide === tasksAtHealthy && ctx2.tasks.length === tasksAtHealthy + 1 &&
        ctx2.cancelledTasks.length === cancelsAtHealthy && ctx2.badCancelCalls.length === 0 &&
        !!bootRecBeforeShow && bootRecBeforeShow.step === 1 &&
        !!bootRecAfterShow && bootRecAfterShow.step === 2 && bootRecAfterShow.delayMs === 7000 &&
        !!tickAfterShow && tickAfterShow.id === tickAfterMove.id &&
        !!wdAfterShow && wdAfterShow.id === wdAfterActivate.id &&
        !!pulseAfterShow && pulseAfterShow.id === pulseAfterMove.id &&
        ctx2.api.getTimers().probePulseId === pulseAfterMove.id &&
        panelLog.indexOf('[ensure] reason=move ') !== -1 && panelLog.indexOf('[ensure] reason=activate ') !== -1 &&
        panelLog.indexOf('[ensure] reason=hide ') !== -1 && panelLog.indexOf('[ensure] reason=show ') !== -1 &&
        panelLog.indexOf('[probe] maint reason=event-show pruned=1 ') !== -1,
        'RC44 hide 健康幂等不重挂/不增任务；show 仅巡检推进过期 boot 链 step2，不重挂 tick/wd/pulse；日志含各 reason: ' +
        JSON.stringify(panelLog.split('\n').filter(l => /ensure|maint reason=event/.test(l)).slice(-12)));
    const pendingProbeIdsP = ctx2.api.getProbes().map(p => p.id);
    const pulseIdBeforePanelClose = pulseAfterMove.id;
    ctx2.root.onClose();
    check(pendingProbeIdsP.length === 1 && pendingProbeIdsP.every(id => ctx2.cancelledTasks.indexOf(id) !== -1) &&
        ctx2.cancelledTasks.indexOf(pulseIdBeforePanelClose) !== -1 && ctx2.badCancelCalls.length === 0,
        'RC44 面板事件场景关闭按数字 id 取消待触发链首 probe 与 pulse: ' + JSON.stringify(ctx2.cancelledTasks.slice(-6)));
}

// ============================================================================
// RC44 P2-1: 宿主清空全部 pending 一次性任务（含 boot 链首）后，链式阶梯 + 周期 pulse + 面板事件仍能持续自愈
// ============================================================================
function testAeRc44HostClearsPendingOneShotsChainedRecovery() {
    const env = makeEnv('ae_rc44_p2_1_clear_oneshots');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const aepB = writeBytes(path.join(srcDir, 'KHXM_AE_第二场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const api = ctx.api;
    const statusDir = path.join(env.appdata, '项目规范助手');
    const statusPath = path.join(statusDir, 'current_engineering_ae.json');
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const readStatus = () => JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    const countActiveRepeat = (marker) => ctx.tasks.filter(t => t.code.indexOf(marker) !== -1 && !t.cancelled && t.repeat === true).length;

    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulse0 = findPendingPulse(ctx);
    const boot0 = pendingProbeTasks(ctx);
    const boot0Tag = probeTagOf(boot0[0]);
    check(!!tick0 && !!wd0 && !!pulse0 && boot0.length === 1 && boot0[0].delayMs === 3000 &&
        boot0Tag === 'boot-1' && boot0[0].id > 0 && api.getTimers().probeCount === 1,
        'RC44 P2-1 启动只排 1 个 boot 链首（3s 一次性）: ' +
        JSON.stringify({ boot: boot0.map(t => ({ id: t.id, d: t.delayMs, tag: probeTagOf(t) })), pulse: pulse0 && pulse0.id }));
    const docA = readStatus().docId;

    // 模拟宿主启动收尾清空全部 pending 一次性任务（boot 链首被静默丢弃且 tick/watchdog 也不触发）：仅 pulse repeat 存活
    dropTaskSilently(tick0);
    dropTaskSilently(wd0);
    dropTaskSilently(boot0[0]);
    check(ctx.cancelledTasks.length === 0, 'RC44 P2-1 宿主清空 pending 一次性任务不经过 cancelTask');
    ctx.app.project.file = new FakeFile(aepB);

    // t=16s：pulse（15s 周期，宿主延迟 1s 回调）触发 → prune 过期 boot 链首并链式推进 step1；ensure 恢复 tick/watchdog；补跑 tick 写出工程 B
    ctx.timeOffsetMs = 16000;
    const logBeforePulse1 = readLog().length;
    runPendingPulse(ctx);
    const pulse1Log = readLog().slice(logBeforePulse1);
    const tickAfterPulse1 = findPendingTask(ctx, '__pstQnStatusTick');
    const wdAfterPulse1 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const probesAfterPulse1 = api.getProbes();
    const bootNext1 = probesAfterPulse1.filter(p => p.source === 'boot');
    const docNext1 = probesAfterPulse1.filter(p => p.source === 'doc');
    const stAfterPulse1 = readStatus();
    check(!!tickAfterPulse1 && tickAfterPulse1.repeat === true && tickAfterPulse1.id > 0 && tickAfterPulse1.id !== tick0.id &&
        !tickAfterPulse1.cancelled && !!wdAfterPulse1 && wdAfterPulse1.repeat === true && wdAfterPulse1.id > 0 &&
        wdAfterPulse1.id !== wd0.id && !wdAfterPulse1.cancelled &&
        countActiveRepeat('__pstQnStatusTick') === 1 && countActiveRepeat('__pstQnStatusWatchdog') === 1 &&
        ctx.cancelledTasks.indexOf(tick0.id) !== -1 && ctx.cancelledTasks.indexOf(wd0.id) !== -1 &&
        ctx.cancelledTasks.indexOf(pulse0.id) === -1 && findPendingPulse(ctx) === pulse0 &&
        api.getTimers().probePulseId === pulse0.id && api.getTimers().pulseFireCount === 1 &&
        ctx.badCancelCalls.length === 0,
        'RC44 P2-1 pulse 在 tick/watchdog/一次性任务全被清空后一次恢复 tick+watchdog 且 pulse 保持原任务: ' +
        JSON.stringify({ old: [tick0.id, wd0.id, pulse0.id], now: [tickAfterPulse1 && tickAfterPulse1.id, wdAfterPulse1 && wdAfterPulse1.id], cancels: ctx.cancelledTasks.slice() }));
    check(bootNext1.length === 1 && bootNext1[0].step === 1 && bootNext1[0].delayMs === 5000 &&
        bootNext1[0].id > 0 && bootNext1[0].tag !== boot0Tag &&
        docNext1.length === 1 && docNext1[0].step === 0 && docNext1[0].delayMs === 1200 &&
        api.getTimers().chainBootNextIdx === 2 && api.getTimers().chainDocNextIdx === 1 &&
        api.getTimers().probeCount === 2 && probesAfterPulse1.length === 2,
        'RC44 P2-1 pulse prune 过期链首后链式推进 boot step1（5s），恢复 tick 补跑切换工程触发 doc 链首（1.2s）: ' +
        JSON.stringify(probesAfterPulse1));
    check(norm(stAfterPulse1.filePath) === norm(aepB) && stAfterPulse1.docId !== docA,
        'RC44 P2-1 pulse 恢复 tick 后 catch-up 立即写出工程 B: ' +
        JSON.stringify({ docA: docA, nowDoc: stAfterPulse1.docId, path: stAfterPulse1.filePath }));
    check(pulse1Log.indexOf('[probe] missed tag=' + boot0Tag + ' ') !== -1 &&
        pulse1Log.indexOf('source=boot step=0 overdueMs=') !== -1 &&
        pulse1Log.indexOf('[bootstrap] probe-chain-advance source=boot step=1 delayMs=5000 ok=1') !== -1 &&
        pulse1Log.indexOf('[pulse] fire gen=') !== -1 &&
        pulse1Log.indexOf('pulseId=' + pulse0.id) !== -1 &&
        /\[remount\] target=tick oldId=/.test(pulse1Log) && /\[remount\] target=watchdog oldId=/.test(pulse1Log),
        'RC44 P2-1 日志记录 pulse 触发、过期链首 missed、链推进 boot step1、tick/watchdog remount: ' +
        JSON.stringify(pulse1Log.split('\n').filter(l => /pulse|missed|chain-advance|remount|maint/.test(l)).slice(0, 14)));

    // 模拟宿主再次丢弃下一批待触发一次性任务（boot step1 与 doc 链首）；健康跑 tick/watchdog 到 t=31s 下一轮 pulse。
    // 新行为：存活的 tick/watchdog 会巡检并 prune 过期链步/推进链（不必等 pulse）：tick24s 推进 doc step1，tick28s 推进 boot step2。
    const bootPending1 = findPendingProbe(ctx, 'boot-');
    const docPending1 = findPendingProbe(ctx, 'doc-');
    const bootPending1Tag = probeTagOf(bootPending1);
    const docPending1Tag = probeTagOf(docPending1);
    dropTaskSilently(bootPending1);
    dropTaskSilently(docPending1);
    const logBeforeHealthy = readLog().length;
    const tickTimes = [18000, 20000, 24000, 28000, 30000];
    const wdTimes = [20000, 25000];
    let ti = 0;
    let wi = 0;
    while (ti < tickTimes.length || wi < wdTimes.length) {
        const nextT = ti < tickTimes.length ? tickTimes[ti] : Infinity;
        const nextW = wi < wdTimes.length ? wdTimes[wi] : Infinity;
        if (nextT <= nextW) {
            ctx.timeOffsetMs = nextT;
            runPendingTick(ctx);
            ti += 1;
        } else {
            ctx.timeOffsetMs = nextW;
            runPendingWatchdog(ctx);
            wi += 1;
        }
    }
    const healthyLog = readLog().slice(logBeforeHealthy);
    const probesBeforePulse2 = api.getProbes();
    const docStep1Rec2 = probesBeforePulse2.filter(p => p.source === 'doc')[0];
    const docStep1Tag2 = docStep1Rec2 && docStep1Rec2.tag;
    check(healthyLog.indexOf('[probe] missed tag=' + bootPending1Tag + ' ') !== -1 &&
        healthyLog.indexOf('[probe] missed tag=' + docPending1Tag + ' ') !== -1 &&
        healthyLog.indexOf('[bootstrap] probe-chain-advance source=boot step=2 delayMs=7000') !== -1 &&
        healthyLog.indexOf('[bootstrap] probe-chain-advance source=doc step=1 delayMs=1800') !== -1 &&
        /\[probe\] maint reason=(tick|watchdog) pruned=1 /.test(healthyLog) &&
        !!docStep1Rec2 && docStep1Rec2.step === 1 && docStep1Rec2.delayMs === 1800,
        'RC44 P2-1 存活的 tick/watchdog 主动 prune 被丢弃的 boot/doc 链步并各自推进（boot step2/7s，doc step1/1.8s）: ' +
        JSON.stringify({ probes: probesBeforePulse2, log: healthyLog.split('\n').filter(l => /missed|chain-advance|maint/.test(l)).slice(0, 14) }));
    ctx.timeOffsetMs = 31000;
    const logBeforePulse2 = readLog().length;
    runPendingPulse(ctx);
    const pulse2Log = readLog().slice(logBeforePulse2);
    const probesAfterPulse2 = api.getProbes();
    const bootNext2 = probesAfterPulse2.filter(p => p.source === 'boot');
    const docNext2 = probesAfterPulse2.filter(p => p.source === 'doc');
    check(bootNext2.length === 1 && bootNext2[0].step === 2 && bootNext2[0].delayMs === 7000 &&
        docNext2.length === 1 && docNext2[0].step === 2 && docNext2[0].delayMs === 3000 &&
        api.getTimers().chainBootNextIdx === 3 && api.getTimers().chainDocNextIdx === 3 &&
        api.getTimers().probeCount === 2 && api.getTimers().tickId === tickAfterPulse1.id &&
        api.getTimers().watchdogId === wdAfterPulse1.id && api.getTimers().probePulseId === pulse0.id &&
        findPendingPulse(ctx) === pulse0 && api.getTimers().pulseFireCount === 2,
        'RC44 P2-1 第二轮 pulse 将剩余过期 doc step1 prune 并推进到 step2（3s）；boot step2 健康保留: ' +
        JSON.stringify({ probes: probesAfterPulse2, timers: api.getTimers() }));
    check(docStep1Tag2 && pulse2Log.indexOf('[probe] missed tag=' + docStep1Tag2 + ' ') !== -1 &&
        pulse2Log.indexOf('[bootstrap] probe-chain-advance source=doc step=2 delayMs=3000 ok=1') !== -1 &&
        pulse2Log.indexOf('[probe] maint reason=pulse pruned=1 ') !== -1 &&
        pulse2Log.indexOf('[remount]') === -1 && pulse2Log.indexOf('[cancel]') === -1,
        'RC44 P2-1 第二轮 pulse 仅 prune 1 条过期 doc 记录并推进链步，健康 tick/watchdog/pulse 无 remount/cancel: ' +
        JSON.stringify(pulse2Log.split('\n').filter(l => /missed|chain-advance|maint|remount|cancel/.test(l)).slice(0, 12)));

    // 宿主再丢弃 pulse 任务本身：t=70s 时 pulseLastAt=31s（age 39s > 35s 过期阈值），面板 onMove 触发 ensure 三路全重挂
    const pulseTaskNow = findPendingPulse(ctx);
    const droppedPulseId = pulseTaskNow.id;
    dropTaskSilently(pulseTaskNow);
    ctx.timeOffsetMs = 70000;
    ctx.root.onMove();
    const pulseAfterMove = findPendingPulse(ctx);
    const tickAfterMove = findPendingTask(ctx, '__pstQnStatusTick');
    const wdAfterMove = findPendingTask(ctx, '__pstQnStatusWatchdog');
    check(!!pulseAfterMove && pulseAfterMove !== pulseTaskNow && pulseAfterMove.repeat === true && pulseAfterMove.delayMs === 15000 &&
        typeof pulseAfterMove.id === 'number' && pulseAfterMove.id > 0 && pulseAfterMove.id !== droppedPulseId &&
        api.getTimers().probePulseId === pulseAfterMove.id && api.getTimers().probePulseIsRepeat === true &&
        ctx.cancelledTasks.indexOf(droppedPulseId) !== -1 &&
        ctx.cancelledTasks.indexOf(tickAfterPulse1.id) !== -1 && ctx.cancelledTasks.indexOf(wdAfterPulse1.id) !== -1 &&
        !!tickAfterMove && tickAfterMove.repeat === true && tickAfterMove.id > 0 &&
        !!wdAfterMove && wdAfterMove.repeat === true && wdAfterMove.id > 0 &&
        countActiveRepeat('__pstQnStatusTick') === 1 && countActiveRepeat('__pstQnStatusWatchdog') === 1 &&
        countActiveRepeat('__pstQnStatusPulse') === 1 && ctx.badCancelCalls.length === 0 &&
        readLog().indexOf('[remount] target=probePulse oldId=' + droppedPulseId + ' ') !== -1,
        'RC44 P2-1 pulse 自身被丢弃过期后，面板 onMove ensure 三路重挂 tick/watchdog/pulse（数字 id 取消旧任务）: ' +
        JSON.stringify({ pulse: [droppedPulseId, pulseAfterMove && pulseAfterMove.id], tick: [tickAfterPulse1.id, tickAfterMove && tickAfterMove.id], wd: [wdAfterPulse1.id, wdAfterMove && wdAfterMove.id] }));
    const registryAfterMove = ctx.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!registryAfterMove && registryAfterMove.probePulseId === pulseAfterMove.id &&
        registryAfterMove.gen === api.getTimers().gen && registryAfterMove.probeIds.length === 2 &&
        registryAfterMove.tickId === tickAfterMove.id && registryAfterMove.watchdogId === wdAfterMove.id,
        'RC44 P2-1 面板事件恢复后 registry 同步新 tick/watchdog/pulse/probeIds: ' + JSON.stringify(registryAfterMove));

    // 重挂后到新 pulse 触发前，健康跑 tick(72..84s) 与 watchdog(75/80s)，再让 t=85s 新 pulse 命中。
    // 新行为：健康 tick 在 tick82s 已 prune 过期 doc step3 并推进到 step4（12s）；pulse85s 命中时链步健康，
    // 验证恢复后的周期 pulse 正常触发且不重复 remount/cancel。
    const tickTimes3 = [72000, 74000, 76000, 78000, 80000, 82000, 84000];
    const wdTimes3 = [75000, 80000];
    let ti3 = 0;
    let wi3 = 0;
    while (ti3 < tickTimes3.length || wi3 < wdTimes3.length) {
        const nextT3 = ti3 < tickTimes3.length ? tickTimes3[ti3] : Infinity;
        const nextW3 = wi3 < wdTimes3.length ? wdTimes3[wi3] : Infinity;
        if (nextT3 <= nextW3) {
            ctx.timeOffsetMs = nextT3;
            runPendingTick(ctx);
            ti3 += 1;
        } else {
            ctx.timeOffsetMs = nextW3;
            runPendingWatchdog(ctx);
            wi3 += 1;
        }
    }
    // 重挂的新 pulse 触发后继续推进链步，验证恢复后的周期兜底继续工作
    ctx.timeOffsetMs = 85000;
    const logBeforePulse3 = readLog().length;
    runPendingPulse(ctx);
    const pulse3Log = readLog().slice(logBeforePulse3);
    const probesAfterPulse3 = api.getProbes();
    const bootNext3 = probesAfterPulse3.filter(p => p.source === 'boot');
    const docNext3 = probesAfterPulse3.filter(p => p.source === 'doc');
    check(bootNext3.length === 1 && bootNext3[0].step === 3 && bootNext3[0].delayMs === 15000 &&
        docNext3.length === 1 && docNext3[0].step === 4 && docNext3[0].delayMs === 12000 &&
        api.getTimers().chainBootNextIdx === 4 && api.getTimers().chainDocNextIdx === 5 &&
        api.getTimers().pulseFireCount === 3 &&
        api.getTimers().tickId === tickAfterMove.id && api.getTimers().watchdogId === wdAfterMove.id &&
        api.getTimers().probePulseId === pulseAfterMove.id &&
        pulse3Log.indexOf('[probe] maint reason=pulse pruned=0 ') !== -1 &&
        pulse3Log.indexOf('[remount]') === -1 && pulse3Log.indexOf('[cancel]') === -1 &&
        pulse3Log.indexOf('probe-chain-advance') === -1,
        'RC44 P2-1 面板事件重挂的新 pulse 正常触发，健康 tick 已提前推进 doc step4/12s，pulse 无 remount/cancel: ' +
        JSON.stringify({ probes: probesAfterPulse3, timers: api.getTimers(), log: pulse3Log.split('\n').filter(l => /probe|remount|cancel|pulse|chain/.test(l)).slice(-12) }));

    const pendingProbeIds = api.getProbes().map(p => p.id);
    ctx.root.onClose();
    check(pendingProbeIds.length === 2 && pendingProbeIds.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        ctx.cancelledTasks.indexOf(tickAfterMove.id) !== -1 && ctx.cancelledTasks.indexOf(wdAfterMove.id) !== -1 &&
        ctx.cancelledTasks.indexOf(pulseAfterMove.id) !== -1 &&
        ctx.badCancelCalls.length === 0 && !fs.existsSync(statusPath),
        'RC44 P2-1 场景关闭取消全部待触发 probe 与 tick/watchdog/pulse 数字任务并清理状态');
}

// ============================================================================
// RC44 P2-2: 最后一条 boot probe 被丢弃 → 记录过期判失联自动补挂 tail；tail 周期自续并恢复丢失 tick/watchdog
// ============================================================================
function testAeRc44StaleLastProbeRecordRejectedTailRearm() {
    const env = makeEnv('ae_rc44_p2_2_stale_tail');
    useV3Config(env);
    const aepA = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aepA, '原场景', { instrument: true });
    const api = ctx.api;
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const countPending = (marker) => ctx.tasks.filter(t => t.code.indexOf(marker) !== -1 && !t.cancelled && !t.executed).length;
    const sim = { tickAt: 2000, wdAt: 5000, pulseAt: 15000 };
    const runHealthyUntil = (target) => {
        while (true) {
            const nt = sim.tickAt <= target ? sim.tickAt : Infinity;
            const nw = sim.wdAt <= target ? sim.wdAt : Infinity;
            const np = sim.pulseAt <= target ? sim.pulseAt : Infinity;
            const nextAt = Math.min(nt, nw, np);
            if (!isFinite(nextAt)) break;
            ctx.timeOffsetMs = nextAt;
            if (nt === nextAt) { runPendingTick(ctx); sim.tickAt += 2000; }
            if (nw === nextAt) { runPendingWatchdog(ctx); sim.wdAt += 5000; }
            if (np === nextAt) { runPendingPulse(ctx); sim.pulseAt += 15000; }
        }
        ctx.timeOffsetMs = target;
    };

    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulse0 = findPendingPulse(ctx);
    const tasksAtStart = ctx.tasks.length;
    check(!!tick0 && !!wd0 && !!pulse0 && tasksAtStart === 4 &&
        pendingProbeTasks(ctx).length === 1 && api.getTimers().probeCount === 1 &&
        api.getTimers().chainBootNextIdx === 1,
        'RC44 P2-2 启动只挂 1 个 boot 链首 + tick/watchdog/pulse: ' +
        JSON.stringify({ tasks: ctx.tasks.length, pulse: pulse0 && pulse0.id, probes: api.getProbes() }));

    const bootTimes = [3000, 8000, 15000, 30000];
    const bootGaps = [3000, 5000, 7000, 15000];
    for (let i = 0; i < bootTimes.length; i++) {
        runHealthyUntil(bootTimes[i]);
        const task = findPendingProbe(ctx, 'boot-');
        const tag = probeTagOf(task);
        const bootRec = api.getProbes().filter(p => p.source === 'boot')[0];
        check(!!task && task.delayMs === bootGaps[i] && task.repeat === false && task.id > 0 &&
            !!bootRec && bootRec.step === i && bootRec.delayMs === bootGaps[i] && bootRec.tag === tag,
            'RC44 P2-2 第 ' + (i + 1) + ' 步 boot probe 按间隔 ' + bootGaps[i] + 'ms 待触发: ' +
            JSON.stringify({ task: task && { id: task.id, d: task.delayMs, tag: tag }, rec: bootRec, probes: api.getProbes() }));
        runProbeTask(ctx, task);
    }
    const staleBoot = findPendingProbe(ctx, 'boot-');
    const staleBootTag = probeTagOf(staleBoot);
    const staleBootId = staleBoot && staleBoot.id;
    const staleBootRec = api.getProbes().filter(p => p.source === 'boot')[0];
    check(!!staleBoot && staleBoot.delayMs === 30000 && staleBoot.id > 0 &&
        !!staleBootRec && staleBootRec.step === 4 && staleBootRec.delayMs === 30000 && staleBootRec.tag === staleBootTag &&
        api.getProbes().length === 1 && api.getTimers().chainBootNextIdx === 5 &&
        api.getTimers().probeFireCount === 4 && ctx.cancelledTasks.length === 0,
        'RC44 P2-2 第 4 步触发后仅剩最后一条 boot probe（间隔 30s，step=4）待触发: ' +
        JSON.stringify({ stale: staleBoot, timers: api.getTimers() }));
    // 模拟宿主丢弃最后一条 boot probe（不回调、不 cancel）：记录仍在 _qnStatusProbeTasks 中但已无存活任务
    dropTaskSilently(staleBoot);
    const staleRecord = api.getProbes();
    check(staleRecord.length === 1 && staleRecord[0].id === staleBootId &&
        staleRecord[0].dueAtMs === staleRecord[0].schedAtMs + 30000,
        'RC44 P2-2 被丢弃的最后一条 boot 记录过期前仍保留（复现旧实现按记录数误判活跃的前提）: ' + JSON.stringify(staleRecord));

    // t=60s：记录刚到 dueAt（宽限期内）不误判失联、不提前补挂 tail
    runHealthyUntil(60000);
    const logAt60 = readLog();
    check(api.getProbes().length === 1 && api.getProbes()[0].source === 'boot' && api.getProbes()[0].step === 4 &&
        api.getTimers().chainBootNextIdx === 5 && api.getTimers().probeFireCount === 4 &&
        ctx.cancelledTasks.length === 0 &&
        logAt60.indexOf('[probe] maint reason=pulse pruned=0 ') !== -1 &&
        logAt60.indexOf('[probe] missed tag=' + staleBootTag + ' ') === -1,
        'RC44 P2-2 t=60s pulse 时最后一条记录刚到 dueAt（宽限期内）不误判失联、不提前补挂 tail: ' +
        JSON.stringify({ probes: api.getProbes(), timers: api.getTimers() }));

    // t=75s：记录过期 15s (> 宽限 5s) → 存活的 tick/watchdog 巡检提前判失联 prune，链结束并自动补挂 tail（30s）
    runHealthyUntil(75000);
    const logAfter75 = readLog();
    const tailAfter75 = api.getProbes();
    check(tailAfter75.length === 1 && tailAfter75[0].source === 'tail' && tailAfter75[0].step === -1 &&
        tailAfter75[0].delayMs === 30000 && tailAfter75[0].id > 0 &&
        tailAfter75[0].dueAtMs === tailAfter75[0].schedAtMs + 30000 &&
        api.getTimers().probeCount === 1 && api.getTimers().chainBootNextIdx === -1 &&
        api.getTimers().probeIds.length === 1 && api.getTimers().probeIds[0] === tailAfter75[0].id &&
        api.getTimers().tickId === tick0.id && api.getTimers().watchdogId === wd0.id &&
        api.getTimers().probePulseId === pulse0.id && ctx.cancelledTasks.length === 0,
        'RC44 P2-2 最后一条 boot 记录超过宽限期后由存活巡检（tick/watchdog）判失联并自动补挂 1 条 tail probe（30s）: ' +
        JSON.stringify({ tail: tailAfter75, timers: api.getTimers() }));
    check(logAfter75.indexOf('[probe] missed tag=' + staleBootTag + ' id=' + staleBootId + ' source=boot step=4 overdueMs=') !== -1 &&
        logAfter75.indexOf('[bootstrap] probe-chain-done source=boot reason=maint-watchdog') !== -1 &&
        logAfter75.indexOf('[probe] rearm reason=watchdog action=tail ok=1 delayMs=30000 pending=0') !== -1 &&
        logAfter75.indexOf('[probe] maint reason=watchdog pruned=1 ') !== -1,
        'RC44 P2-2 日志记录 t=65s watchdog 巡检 prune 过期最后一条 boot 的 missed/链结束/补挂 tail: ' +
        JSON.stringify(logAfter75.split('\n').filter(l => /missed|chain-done|rearm|maint/.test(l)).slice(-8)));

    // 宿主丢弃存活中的 tick/watchdog（之后仅 tail 命中）：t=96s（tail 应于 95s，晚 1s 在宽限期内）tail 触发恢复 tick/watchdog 并自续下一条 tail
    const tickBeforeTail = findPendingTask(ctx, '__pstQnStatusTick');
    const wdBeforeTail = findPendingTask(ctx, '__pstQnStatusWatchdog');
    dropTaskSilently(tickBeforeTail);
    dropTaskSilently(wdBeforeTail);
    ctx.timeOffsetMs = 96000;
    const tailTask1 = findPendingProbe(ctx, 'tail-');
    const tailTag1 = probeTagOf(tailTask1);
    const tailId1 = tailTask1 && tailTask1.id;
    const cancelsBeforeTail1 = ctx.cancelledTasks.length;
    const logBeforeTail1 = readLog().length;
    runProbeTask(ctx, tailTask1);
    const tail1Log = readLog().slice(logBeforeTail1);
    const tickAfterTail1 = findPendingTask(ctx, '__pstQnStatusTick');
    const wdAfterTail1 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const probesAfterTail1 = api.getProbes();
    check(!!tickAfterTail1 && tickAfterTail1.repeat === true && tickAfterTail1.id > 0 && tickAfterTail1.id !== tickBeforeTail.id &&
        !tickAfterTail1.cancelled && !!wdAfterTail1 && wdAfterTail1.repeat === true && wdAfterTail1.id > 0 &&
        wdAfterTail1.id !== wdBeforeTail.id && !wdAfterTail1.cancelled &&
        ctx.cancelledTasks.slice(cancelsBeforeTail1).indexOf(tickBeforeTail.id) !== -1 &&
        ctx.cancelledTasks.slice(cancelsBeforeTail1).indexOf(wdBeforeTail.id) !== -1 &&
        countPending('__pstQnStatusTick') === 1 && countPending('__pstQnStatusWatchdog') === 1 &&
        probesAfterTail1.length === 1 && probesAfterTail1[0].source === 'tail' && probesAfterTail1[0].delayMs === 30000 &&
        probesAfterTail1[0].id !== tailId1 && probesAfterTail1[0].schedAtMs > tailAfter75[0].schedAtMs &&
        api.getTimers().probeFireCount === 5 &&
        tail1Log.indexOf('[probe] result tag=' + tailTag1 + ' action=recover') !== -1 &&
        tail1Log.indexOf('[remount] target=tick oldId=' + tickBeforeTail.id + ' ') !== -1 &&
        tail1Log.indexOf('[remount] target=watchdog oldId=' + wdBeforeTail.id + ' ') !== -1 &&
        tail1Log.indexOf('[probe] rearm tag=' + tailTag1 + ' action=tail-chain pending=1') !== -1 &&
        api.getTimers().probePulseId === pulse0.id && findPendingPulse(ctx) === pulse0,
        'RC44 P2-2 tail 触发恢复被丢的 tick/watchdog，并自续下一条 tail（周期尾链启动）: ' +
        JSON.stringify({ tail: [tailId1, probesAfterTail1[0] && probesAfterTail1[0].id], old: [tickBeforeTail.id, wdBeforeTail.id], now: [tickAfterTail1 && tickAfterTail1.id, wdAfterTail1 && wdAfterTail1.id], cancels: ctx.cancelledTasks.slice(cancelsBeforeTail1) }));

    // 周期尾链持续：健康推进（tick 108..126s、watchdog 110..125s、pulse 105/120s）到 t=127s 下一条 tail（应于 126s）到期触发 → 再自续
    const tailTask2 = findPendingProbe(ctx, 'tail-');
    const tailTag2 = probeTagOf(tailTask2);
    const tailId2 = tailTask2 && tailTask2.id;
    const tailRec2 = api.getProbes().filter(p => p.source === 'tail')[0];
    const tail2Sched = tailRec2 && tailRec2.schedAtMs;
    check(!!tailTask2 && tailTask2.delayMs === 30000 && tailTask2.repeat === false && tailId2 !== tailId1 &&
        !!tailRec2 && tail2Sched > tailAfter75[0].schedAtMs + 30000 - 1,
        'RC44 P2-2 tail 恢复后自续的下一条 tail 按 30s 到期待触发: ' +
        JSON.stringify({ tailTask2: tailTask2 && { id: tailTask2.id, d: tailTask2.delayMs, schedAt: tail2Sched }, rec: tailRec2 }));
    sim.tickAt = 98000;
    sim.wdAt = 100000;
    sim.pulseAt = 105000;
    runHealthyUntil(127000);
    const cancelsBeforeTail2 = ctx.cancelledTasks.length;
    const logBeforeTail2 = readLog().length;
    runProbeTask(ctx, tailTask2);
    const tail2Log = readLog().slice(logBeforeTail2);
    const probesAfterTail2 = api.getProbes();
    check(probesAfterTail2.length === 1 && probesAfterTail2[0].source === 'tail' && probesAfterTail2[0].step === -1 &&
        probesAfterTail2[0].delayMs === 30000 && probesAfterTail2[0].id !== tailId2 && probesAfterTail2[0].id > 0 &&
        probesAfterTail2[0].schedAtMs > tail2Sched &&
        ctx.cancelledTasks.length === cancelsBeforeTail2 && api.getTimers().probeFireCount === 6 &&
        api.getTimers().tickId === tickAfterTail1.id && api.getTimers().watchdogId === wdAfterTail1.id &&
        api.getTimers().probePulseId === pulse0.id && findPendingPulse(ctx) === pulse0 &&
        countPending('__pstQnStatusTick') === 1 && countPending('__pstQnStatusWatchdog') === 1 &&
        tail2Log.indexOf('[probe] result tag=' + tailTag2 + ' action=healthy') !== -1 &&
        tail2Log.indexOf('[probe] rearm tag=' + tailTag2 + ' action=tail-chain pending=1') !== -1 &&
        tail2Log.indexOf('[remount]') === -1 && tail2Log.indexOf('[cancel]') === -1 &&
        api.getTimers().probeIds.length === 1 && api.getTimers().probeIds[0] === probesAfterTail2[0].id &&
        ctx.tasks.length === tasksAtStart + 9, // 4 启动 + 4 链步 + 1 首条 tail + 2 重挂 tick/wd + 2 尾链自续
        'RC44 P2-2 tail 健康触发不重挂并继续自续下一条 tail（周期尾链可持续，无高频扫描）: ' +
        JSON.stringify({ tail: [tailId2, probesAfterTail2[0] && probesAfterTail2[0].id], fires: api.getTimers().probeFireCount, tasks: ctx.tasks.length, timers: api.getTimers() }));

    const pendingProbeIds = api.getProbes().map(p => p.id);
    ctx.root.onClose();
    check(pendingProbeIds.length === 1 && pendingProbeIds.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        ctx.cancelledTasks.indexOf(tickAfterTail1.id) !== -1 && ctx.cancelledTasks.indexOf(wdAfterTail1.id) !== -1 &&
        ctx.cancelledTasks.indexOf(pulse0.id) !== -1 && ctx.badCancelCalls.length === 0 && !fs.existsSync(statusPath),
        'RC44 P2-2 关闭取消 tail/tick/watchdog/pulse 数字任务并清理状态文件');
}

// ============================================================================
// RC44 P3: 旧会话 $.global registry 中 RC44 probeIds / probePulseId 清理（含 0/非数字/旧版无字段兼容）
// ============================================================================
function testAeRc44OldRegistryProbeIdsCleanup() {
    // 1) 旧 RC44 registry：tick/watchdog/oneshot/pulse + probeIds（含 0 与非数字异常项）全部按数字 id 取消，非数字跳过不调用 cancelTask
    const env = makeEnv('ae_rc44_registry_probes');
    useV3Config(env);
    const aep = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx = createAeContext(env, aep, '原场景', {
        instrument: true,
        globalSeed: {
            __pstQnStatusTimerRegistry: {
                gen: 'g-old-rc44-reg',
                tickId: 9001,
                tickOneShotId: 0,
                watchdogId: 9002,
                watchdogOneShotId: 9003,
                probePulseId: 9004,
                probePulseIsRepeat: true,
                probeIds: [9101, 0, 9102, 'bad', null, 9103]
            }
        }
    });
    const api = ctx.api;
    const expectCancelled = [9001, 9002, 9003, 9004, 9101, 9102, 9103];
    check(expectCancelled.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        ctx.badCancelCalls.length === 0 && ctx.cancelledTasks.length === expectCancelled.length,
        'RC44 P3 新会话启动按旧 registry 数字 id 取消 tick/watchdog/pulse 与全部 probeIds（0/非数字安全跳过）: ' +
        JSON.stringify({ cancels: ctx.cancelledTasks, bad: ctx.badCancelCalls }));
    const t0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulse0 = findPendingPulse(ctx);
    const reg0 = ctx.sandbox.$.global.__pstQnStatusTimerRegistry;
    const probes0 = api.getProbes();
    check(!!t0 && !!wd0 && !!pulse0 && !!reg0 && reg0.gen === api.getTimers().gen &&
        reg0.tickId === t0.id && reg0.watchdogId === wd0.id && reg0.probePulseId === pulse0.id &&
        Array.isArray(reg0.probeIds) && reg0.probeIds.length === 1 && probes0.length === 1 &&
        reg0.probeIds[0] === probes0[0].id && api.getTimers().probeCount === 1,
        'RC44 P3 新会话 registry 覆盖旧值并记录新 tick/watchdog/pulse/probeIds: ' +
        JSON.stringify({ reg0: reg0, timers: api.getTimers(), probes: probes0 }));
    ctx.root.onClose();
    check(ctx.badCancelCalls.length === 0 && ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null,
        'RC44 P3 registry 用例关闭清理正常');

    // 2) 旧 RC43 registry（无 probeIds / probePulseId 字段）仍安全启动，不因 undefined 抛错/传非数字
    const env2 = makeEnv('ae_rc44_registry_old_rc43');
    useV3Config(env2);
    const aep2 = writeBytes(path.join(env2.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx2 = createAeContext(env2, aep2, '原场景', {
        instrument: true,
        globalSeed: {
            __pstQnStatusTimerRegistry: {
                gen: 'g-old-rc43-reg',
                tickId: 9201,
                tickOneShotId: 9202,
                watchdogId: 9203,
                watchdogOneShotId: 9204
            }
        }
    });
    check([9201, 9202, 9203, 9204].every(id => ctx2.cancelledTasks.indexOf(id) !== -1) &&
        ctx2.cancelledTasks.length === 4 && ctx2.badCancelCalls.length === 0 &&
        !!findPendingTask(ctx2, '__pstQnStatusTick') && !!findPendingPulse(ctx2) &&
        ctx2.api.getTimers().probeCount === 1,
        'RC44 P3 旧 RC43 registry 无 probeIds/probePulseId 字段时安全跳过并正常挂新任务: ' +
        JSON.stringify({ cancels: ctx2.cancelledTasks, bad: ctx2.badCancelCalls }));
    ctx2.root.onClose();
}


// ============================================================================
// RC44 review2 P1: 全部定时任务被宿主清空后的自愈（单面板事件/首工程打开主动重挂）与首开重挂
// ============================================================================
function testAeRc44Review2AllTasksClearedRecoveryAndFirstOpenRemount() {
    // A) 已打开工程：t≈10s 宿主清空全部已挂任务（tick/watchdog/pulse/pending probe）→ 超过阈值后单个面板事件一次恢复全部
    const envA = makeEnv('ae_rc44_r2_all_clear_event');
    useV3Config(envA);
    const srcDirA = path.join(envA.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDirA, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempA = path.join(envA.base, 'temp');
    writeBytes(path.join(tempA, 'pst-ae-status-debug.on'), '1');
    const ctxA = createAeContext(envA, aepA, '原场景', { instrument: true });
    const apiA = ctxA.api;
    const statusPathA = path.join(envA.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathA = path.join(tempA, 'pst-ae-status-debug.log');
    const readLogA = () => fs.existsSync(logPathA) ? fs.readFileSync(logPathA, 'utf8') : '';
    // 模拟真实队列：t=2/4/6/8 tick、t=3/8 boot probe 触发链推进、t=5 watchdog；t≈10s 清空全部已挂任务
    ctxA.timeOffsetMs = 2000; runPendingTick(ctxA);
    ctxA.timeOffsetMs = 3000; runPendingProbe(ctxA, 'boot-');
    ctxA.timeOffsetMs = 4000; runPendingTick(ctxA);
    ctxA.timeOffsetMs = 5000; runPendingWatchdog(ctxA);
    ctxA.timeOffsetMs = 6000; runPendingTick(ctxA);
    ctxA.timeOffsetMs = 8000;
    runPendingTick(ctxA);
    runPendingProbe(ctxA, 'boot-'); // boot step1 触发，排 step2（15s）
    ctxA.timeOffsetMs = 10000;
    const oldTickA = findPendingTask(ctxA, '__pstQnStatusTick');
    const oldWdA = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const oldPulseA = findPendingPulse(ctxA);
    const oldProbeRecA = apiA.getProbes().filter(p => p.source === 'boot')[0];
    const pendingBeforeClearA = ctxA.tasks.filter(t => !t.cancelled && !t.executed).length;
    const clearedA = clearAllHostTasks(ctxA);
    check(pendingBeforeClearA === 4 && clearedA === 4 && ctxA.cancelledTasks.length === 0 &&
        !!oldTickA && !!oldWdA && !!oldPulseA && !!oldProbeRecA && oldProbeRecA.step === 2 && oldProbeRecA.delayMs === 7000,
        'RC44 R2 t≈10s 宿主清空全部 4 个已挂任务（tick/watchdog/pulse/boot step2，不经过 cancelTask）: ' +
        JSON.stringify({ pending: pendingBeforeClearA, cleared: clearedA, probe: oldProbeRecA, cancels: ctxA.cancelledTasks }));
    // 推进到脉冲/心跳/链步全部过期后，仅一个面板事件 onMove 即刻恢复全部任务
    ctxA.timeOffsetMs = 47000;
    const logBeforeEventA = readLogA().length;
    ctxA.root.onMove();
    const eventLogA = readLogA().slice(logBeforeEventA);
    const newTickA = findPendingTask(ctxA, '__pstQnStatusTick');
    const newWdA = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const newPulseA = findPendingPulse(ctxA);
    const newProbesA = apiA.getProbes();
    const newProbeA = newProbesA[0];
    const regA = ctxA.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!newTickA && newTickA.repeat === true && newTickA.delayMs === 2000 && typeof newTickA.id === 'number' && newTickA.id > oldTickA.id &&
        !newTickA.cancelled && !!newWdA && newWdA.repeat === true && newWdA.delayMs === 5000 && typeof newWdA.id === 'number' && newWdA.id > oldWdA.id &&
        !newWdA.cancelled && !!newPulseA && newPulseA.repeat === true && newPulseA.delayMs === 15000 &&
        typeof newPulseA.id === 'number' && newPulseA.id > oldPulseA.id && !newPulseA.cancelled &&
        ctxA.cancelledTasks.indexOf(oldTickA.id) !== -1 && ctxA.cancelledTasks.indexOf(oldWdA.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(oldPulseA.id) !== -1 && ctxA.badCancelCalls.length === 0 &&
        countActiveMarker(ctxA, '__pstQnStatusTick') === 1 && countActiveMarker(ctxA, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxA, '__pstQnStatusPulse') === 1,
        'RC44 R2 全清后单个面板事件 onMove 一次恢复 tick/watchdog/过期 pulse（新数字 id、旧 id 取消、无重复叠加）: ' +
        JSON.stringify({ old: [oldTickA.id, oldWdA.id, oldPulseA.id], now: [newTickA && newTickA.id, newWdA && newWdA.id, newPulseA && newPulseA.id], cancels: ctxA.cancelledTasks }));
    check(newProbesA.length === 1 && !!newProbeA && newProbeA.source === 'boot' && newProbeA.step === 3 &&
        newProbeA.delayMs === 15000 && typeof newProbeA.id === 'number' && newProbeA.id > 0 &&
        apiA.getTimers().probeCount === 1 && apiA.getTimers().chainBootNextIdx === 4 &&
        !!regA && regA.tickId === newTickA.id && regA.watchdogId === newWdA.id && regA.probePulseId === newPulseA.id &&
        Array.isArray(regA.probeIds) && regA.probeIds.length === 1 && regA.probeIds[0] === newProbeA.id &&
        regA.probeIds.indexOf(oldProbeRecA.id) === -1,
        'RC44 R2 全清后单面板事件推进过期 boot 链到 step3（15s，旧记录 prune）并同步 registry 新 id: ' +
        JSON.stringify({ probes: newProbesA, reg: regA, timers: apiA.getTimers() }));
    check(eventLogA.indexOf('[ensure] reason=move action=full-remount trigger=tick-lost') !== -1 &&
        eventLogA.indexOf('[remount] full source=panel-move reason=tick-lost firstOpen=0 rearmed=0') !== -1 &&
        eventLogA.indexOf(' result=ok ') !== -1 &&
        eventLogA.indexOf('[bootstrap] probe-chain-advance source=boot step=3 delayMs=15000 ok=1') !== -1 &&
        eventLogA.indexOf('[remount] target=tick oldId=' + oldTickA.id + ' ') !== -1 &&
        eventLogA.indexOf('[remount] target=watchdog oldId=' + oldWdA.id + ' ') !== -1 &&
        eventLogA.indexOf('[remount] target=probePulse oldId=' + oldPulseA.id + ' ') !== -1 &&
        eventLogA.indexOf('[cancel] why=full-remount-probe id=' + oldProbeRecA.id + ' ok=1') !== -1,
        'RC44 R2 全清后单面板事件日志记录整轮重挂 source/result、旧 probe 取消及 boot 链推进: ' +
        JSON.stringify(eventLogA.split('\n').filter(l => /full-remount|remount\] full|chain-advance|cancel/.test(l)).slice(0, 14)));
    // 恢复后的下一轮 tick 正常运行且不重复增任务/取消（无循环重挂）
    const tasksAfterEventA = ctxA.tasks.length;
    const cancelsAfterEventA = ctxA.cancelledTasks.length;
    ctxA.timeOffsetMs = 49000;
    runPendingTick(ctxA);
    check(ctxA.tasks.length === tasksAfterEventA && ctxA.cancelledTasks.length === cancelsAfterEventA &&
        apiA.getTimers().tickId === newTickA.id && apiA.getTimers().watchdogId === newWdA.id &&
        apiA.getTimers().probePulseId === newPulseA.id && apiA.getTimers().probeCount === 1,
        'RC44 R2 恢复后的新 tick 正常运行且不重复重挂/不叠加任务: ' +
        JSON.stringify({ tasks: ctxA.tasks.length, cancels: ctxA.cancelledTasks.slice(cancelsAfterEventA) }));
    const pendingProbeIdsA = apiA.getProbes().map(p => p.id);
    ctxA.root.onClose();
    check(pendingProbeIdsA.length === 1 && pendingProbeIdsA.every(id => ctxA.cancelledTasks.indexOf(id) !== -1) &&
        ctxA.cancelledTasks.indexOf(newTickA.id) !== -1 && ctxA.cancelledTasks.indexOf(newWdA.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(newPulseA.id) !== -1 && ctxA.badCancelCalls.length === 0 &&
        ctxA.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPathA) &&
        fs.readFileSync(logPathA, 'utf8').indexOf('[stop]') !== -1,
        'RC44 R2 全清恢复场景关闭取消全部新数字任务/探针、清理 registry 与状态文件，无残留: ' +
        JSON.stringify(ctxA.cancelledTasks.slice(-6)));

    // B) 未保存/无工程启动：t≈10s 清空全部任务 → 首次打开工程 + 单个面板事件触发主动全量重挂（新数字 id，旧 id 取消）
    const envB = makeEnv('ae_rc44_r2_first_open_event');
    useV3Config(envB);
    const srcDirB = path.join(envB.proj, '03_AE合成工程', '01_主工程文件');
    const aepB = writeBytes(path.join(srcDirB, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempB = path.join(envB.base, 'temp');
    writeBytes(path.join(tempB, 'pst-ae-status-debug.on'), '1');
    const ctxB = createAeContext(envB, null, '未保存合成', { instrument: true });
    const apiB = ctxB.api;
    const statusPathB = path.join(envB.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathB = path.join(tempB, 'pst-ae-status-debug.log');
    const readLogB = () => fs.existsSync(logPathB) ? fs.readFileSync(logPathB, 'utf8') : '';
    const normB = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    ctxB.timeOffsetMs = 2000;
    runPendingTick(ctxB);
    ctxB.timeOffsetMs = 10000;
    const oldTickB = findPendingTask(ctxB, '__pstQnStatusTick');
    const oldWdB = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const oldPulseB = findPendingPulse(ctxB);
    const oldProbeRecB = apiB.getProbes().filter(p => p.source === 'boot')[0];
    const clearedB = clearAllHostTasks(ctxB);
    check(apiB.getTimers().firstOpenRemountDone === false && clearedB === 4 && ctxB.cancelledTasks.length === 0 &&
        !!oldTickB && !!oldWdB && !!oldPulseB && !!oldProbeRecB && oldProbeRecB.step === 0,
        'RC44 R2 未保存启动后清空全部 4 个任务，首开重挂标记初始为 false: ' +
        JSON.stringify({ cleared: clearedB, probe: oldProbeRecB, timers: apiB.getTimers() }));
    openDoc(ctxB, aepB, '原场景');
    ctxB.timeOffsetMs = 11000;
    const logBeforeOpenB = readLogB().length;
    ctxB.root.onMove(); // 单个面板事件同时完成首次打开工程检测 + 主动全量重挂
    const openLogB = readLogB().slice(logBeforeOpenB);
    const newTickB = findPendingTask(ctxB, '__pstQnStatusTick');
    const newWdB = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const newPulseB = findPendingPulse(ctxB);
    const newProbesB = apiB.getProbes();
    const newProbeB = newProbesB.filter(p => p.source === 'boot')[0];
    const newDocB = newProbesB.filter(p => p.source === 'doc')[0];
    const regB = ctxB.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(apiB.getTimers().firstOpenRemountDone === true && apiB.getTimers().firstOpenRemountAt > 0 &&
        !!newTickB && newTickB.repeat === true && newTickB.delayMs === 2000 && typeof newTickB.id === 'number' && newTickB.id > oldTickB.id &&
        !!newWdB && newWdB.repeat === true && newWdB.delayMs === 5000 && typeof newWdB.id === 'number' && newWdB.id > oldWdB.id &&
        !!newPulseB && newPulseB.repeat === true && newPulseB.delayMs === 15000 && typeof newPulseB.id === 'number' && newPulseB.id > oldPulseB.id &&
        newProbesB.length === 2 && !!newProbeB && newProbeB.source === 'boot' && newProbeB.step === 0 &&
        newProbeB.delayMs === 3000 && newProbeB.id !== oldProbeRecB.id &&
        !!newDocB && newDocB.source === 'doc' && newDocB.step === 0 && newDocB.delayMs === 1200 && newDocB.id > 0 &&
        ctxB.cancelledTasks.indexOf(oldTickB.id) !== -1 && ctxB.cancelledTasks.indexOf(oldWdB.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(oldPulseB.id) !== -1 && ctxB.cancelledTasks.indexOf(oldProbeRecB.id) !== -1 &&
        countActiveMarker(ctxB, '__pstQnStatusTick') === 1 && countActiveMarker(ctxB, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxB, '__pstQnStatusPulse') === 1 && ctxB.badCancelCalls.length === 0,
        'RC44 R2 全清后首次打开工程 + 单面板事件主动重挂全部任务（新数字 id tick/watchdog/pulse/boot 链首 + 对齐 doc 短链，旧 id 全取消）: ' +
        JSON.stringify({ old: [oldTickB.id, oldWdB.id, oldPulseB.id, oldProbeRecB.id], now: [newTickB && newTickB.id, newWdB && newWdB.id, newPulseB && newPulseB.id, newProbeB && newProbeB.id, newDocB && newDocB.id], cancels: ctxB.cancelledTasks, probes: newProbesB }));
    check(openLogB.indexOf('[bootstrap] first-open-remount gen=') !== -1 &&
        openLogB.indexOf('source=panel-move reason=first-open') !== -1 &&
        openLogB.indexOf('oldTick=' + oldTickB.id + ' ') !== -1 && openLogB.indexOf('oldWd=' + oldWdB.id + ' ') !== -1 &&
        openLogB.indexOf('oldPulse=' + oldPulseB.id + ' ') !== -1 && openLogB.indexOf('oldProbes=1 ') !== -1 &&
        openLogB.indexOf('newTick=' + newTickB.id + ' ') !== -1 && openLogB.indexOf('newWd=' + newWdB.id + ' ') !== -1 &&
        openLogB.indexOf('newPulse=' + newPulseB.id + ' ') !== -1 &&
        openLogB.indexOf('[remount] full source=panel-move reason=first-open firstOpen=1 rearmed=0 ') !== -1 &&
        openLogB.indexOf(' result=ok ') !== -1 &&
        openLogB.indexOf('[bootstrap] docSwitch gen=') !== -1 &&
        JSON.stringify(regB) === JSON.stringify({
            gen: regB.gen, tickId: newTickB.id, tickIsRepeat: true, tickOneShotId: 0,
            watchdogId: newWdB.id, watchdogIsRepeat: true, watchdogOneShotId: 0,
            probePulseId: newPulseB.id, probePulseIsRepeat: true,
            probeIds: [newProbeB.id, newDocB.id], remountId: 0, recheckId: 0, prunedProbeIds: []
        }),
        'RC44 R2 首开全量重挂日志记录来源/结果/新旧 id，并同步 registry 新 tick/watchdog/pulse/boot+doc probeIds: ' +
        JSON.stringify({ reg: regB, log: openLogB.split('\n').filter(l => /first-open-remount|remount\] full|docSwitch/.test(l)) }));
    // 已重挂标记后再次事件不重复重挂
    const tasksAfterOpenB = ctxB.tasks.length;
    const cancelsAfterOpenB = ctxB.cancelledTasks.length;
    const remountAtB = apiB.getTimers().firstOpenRemountAt;
    ctxB.timeOffsetMs = 12200;
    const logBeforeRepeatB = readLogB().length;
    ctxB.root.onMove();
    check(ctxB.tasks.length === tasksAfterOpenB && ctxB.cancelledTasks.length === cancelsAfterOpenB &&
        apiB.getTimers().firstOpenRemountAt === remountAtB &&
        readLogB().slice(logBeforeRepeatB).indexOf('first-open-remount') === -1,
        'RC44 R2 首开主动重挂仅执行一次（后续事件不循环重挂）: ' + JSON.stringify({ tasks: ctxB.tasks.length, cancels: ctxB.cancelledTasks.length }));
    // 新 tick 正常运行并识别打开工程（刷新状态、安排 doc 链首）
    ctxB.timeOffsetMs = 14000;
    runPendingTick(ctxB);
    const probesAfterTickB = apiB.getProbes();
    const bootAfterTickB = probesAfterTickB.filter(p => p.source === 'boot');
    const docAfterTickB = probesAfterTickB.filter(p => p.source === 'doc');
    const statusB = fs.existsSync(statusPathB) ? JSON.parse(fs.readFileSync(statusPathB, 'utf8')) : null;
    check(!!statusB && normB(statusB.filePath) === normB(aepB) &&
        bootAfterTickB.length === 1 && bootAfterTickB[0].step === 0 &&
        docAfterTickB.length === 1 && docAfterTickB[0].step === 0 && docAfterTickB[0].delayMs === 1200 &&
        apiB.getTimers().tickId === newTickB.id && apiB.getTimers().watchdogId === newWdB.id &&
        apiB.getTimers().probePulseId === newPulseB.id && apiB.getTimers().probeCount === 2,
        'RC44 R2 首开重挂的新 tick 正常识别工程并安排 doc 链首（boot/doc 各 1 个待触发）: ' +
        JSON.stringify({ status: statusB && statusB.filePath, probes: probesAfterTickB }));
    const pendingProbeIdsB = apiB.getProbes().map(p => p.id);
    ctxB.root.onClose();
    check(pendingProbeIdsB.length === 2 && pendingProbeIdsB.every(id => ctxB.cancelledTasks.indexOf(id) !== -1) &&
        ctxB.cancelledTasks.indexOf(newTickB.id) !== -1 && ctxB.cancelledTasks.indexOf(newWdB.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(newPulseB.id) !== -1 && ctxB.badCancelCalls.length === 0 &&
        ctxB.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPathB),
        'RC44 R2 首开重挂场景关闭无残留：新 tick/wd/pulse/boot/doc probe 全按数字 id 取消并清理状态/registry');

    // C) 任务存活时首次打开工程：由下一轮 tick 的 docCheck 检测到 未保存→已保存 并主动重挂（取消旧 id）
    const envC = makeEnv('ae_rc44_r2_first_open_tick');
    useV3Config(envC);
    const srcDirC = path.join(envC.proj, '03_AE合成工程', '01_主工程文件');
    const aepC = writeBytes(path.join(srcDirC, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempC = path.join(envC.base, 'temp');
    writeBytes(path.join(tempC, 'pst-ae-status-debug.on'), '1');
    const ctxC = createAeContext(envC, null, '未保存合成', { instrument: true });
    const apiC = ctxC.api;
    const logPathC = path.join(tempC, 'pst-ae-status-debug.log');
    const readLogC = () => fs.existsSync(logPathC) ? fs.readFileSync(logPathC, 'utf8') : '';
    const statusPathC = path.join(envC.appdata, '项目规范助手', 'current_engineering_ae.json');
    const oldTickC = findPendingTask(ctxC, '__pstQnStatusTick');
    const oldWdC = findPendingTask(ctxC, '__pstQnStatusWatchdog');
    const oldPulseC = findPendingPulse(ctxC);
    const oldProbeRecC = apiC.getProbes().filter(p => p.source === 'boot')[0];
    openDoc(ctxC, aepC, '原场景');
    ctxC.timeOffsetMs = 2000;
    const logBeforeTickC = readLogC().length;
    runPendingTick(ctxC);
    const tickLogC = readLogC().slice(logBeforeTickC);
    const deferredC = findPendingTask(ctxC, '__pstQnStatusRemount');
    const oldTickAfterTickC = findPendingTask(ctxC, '__pstQnStatusTick');
    const tickRunningC = findPendingTask(ctxC, '__pstQnStatusWatchdog');
    const regMidC = ctxC.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(deferredC && deferredC.repeat === false && deferredC.id > oldProbeRecC.id && !deferredC.cancelled &&
        deferredC.delayMs === 800 &&
        oldTickAfterTickC && oldTickAfterTickC.id === oldTickC.id && !oldTickAfterTickC.cancelled &&
        tickRunningC && tickRunningC.id === oldWdC.id && !tickRunningC.cancelled &&
        ctxC.cancelledTasks.length === 0 &&
        apiC.getTimers().firstOpenRemountDone === false && apiC.getTimers().deferredRemountPending === true &&
        apiC.getTimers().deferredRemountPending === true && apiC.getTimers().deferredRemountId === deferredC.id &&
        !!regMidC && regMidC.remountId === deferredC.id && regMidC.tickId === oldTickC.id &&
        tickLogC.indexOf('[remount] first-open-deferred source=docCheck scheduled=1 ') !== -1 &&
        tickLogC.indexOf('[remount] deferred-scheduled source=docCheck reason=first-open firstOpen=1 armDoc=1 id=' + deferredC.id + ' ') !== -1 &&
        tickLogC.indexOf('[tick] exit') !== -1,
        'RC44 R3 P2 首开（tick 路径）不取消当前 tick/watchdog/pulse，tick 继续跑完并只调度独立一次性 remount 任务: ' +
        JSON.stringify({ deferred: deferredC && deferredC.id, oldTick: oldTickC.id, cancels: ctxC.cancelledTasks, log: tickLogC.split('\n').filter(l => /first-open-deferred|deferred-scheduled|\[tick\] exit/.test(l)).slice(0, 6) }));
    // 当前 tick 结束 800ms 后，独立一次任务触发整轮重挂：此时才取消旧 tick/watchdog/pulse/boot 并挂新数字 id + boot/doc 链首
    ctxC.timeOffsetMs = 2800;
    deferredC.executed = true;
    const logBeforeDeferredC = readLogC().length;
    vm.runInContext(deferredC.code, ctxC.sandbox);
    const deferredFireLogC = readLogC().slice(logBeforeDeferredC);
    const newTickC = findPendingTask(ctxC, '__pstQnStatusTick');
    const newWdC = findPendingTask(ctxC, '__pstQnStatusWatchdog');
    const newPulseC = findPendingPulse(ctxC);
    const probesC = apiC.getProbes();
    const bootC = probesC.filter(p => p.source === 'boot')[0];
    const docC = probesC.filter(p => p.source === 'doc')[0];
    const regC = ctxC.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(apiC.getTimers().firstOpenRemountDone === true && apiC.getTimers().firstOpenRemountAt > 0 &&
        apiC.getTimers().deferredRemountPending === false &&
        apiC.getTimers().deferredRemountId === 0 &&
        !!newTickC && newTickC.repeat === true && newTickC.id > oldTickC.id && !newTickC.cancelled &&
        !!newWdC && newWdC.repeat === true && newWdC.id > oldWdC.id && !newWdC.cancelled &&
        !!newPulseC && newPulseC.repeat === true && newPulseC.id > oldPulseC.id && !newPulseC.cancelled &&
        ctxC.cancelledTasks.indexOf(oldTickC.id) !== -1 && ctxC.cancelledTasks.indexOf(oldWdC.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(oldPulseC.id) !== -1 && ctxC.cancelledTasks.indexOf(oldProbeRecC.id) !== -1 &&
        // 旧 tick 在推迟窗口内由 HandleDocSwitch 可能补挂的旧 gen 短链 probe 也随整轮重挂一并取消
        probesC.length === 2 &&
        !!bootC && bootC.source === 'boot' && bootC.step === 0 && bootC.delayMs === 3000 && bootC.id !== oldProbeRecC.id &&
        !!docC && docC.source === 'doc' && docC.step === 0 && docC.delayMs === 1200 && docC.id !== bootC.id &&
        countActiveMarker(ctxC, '__pstQnStatusTick') === 1 && countActiveMarker(ctxC, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxC, '__pstQnStatusPulse') === 1 && ctxC.badCancelCalls.length === 0 &&
        !!regC && regC.tickId === newTickC.id && regC.watchdogId === newWdC.id && regC.probePulseId === newPulseC.id &&
        regC.remountId === 0 && Array.isArray(regC.probeIds) && regC.probeIds.length === 2 &&
        regC.probeIds.indexOf(bootC.id) !== -1 && regC.probeIds.indexOf(docC.id) !== -1 && regC.probeIds.indexOf(oldProbeRecC.id) === -1,
        'RC44 R3 P2 首开延迟任务触发后整轮重挂：取消旧 tick/watchdog/pulse/boot，挂新数字 id + boot/doc 链首并同步 registry: ' +
        JSON.stringify({ old: [oldTickC.id, oldWdC.id, oldPulseC.id, oldProbeRecC.id], now: [newTickC && newTickC.id, newWdC && newWdC.id, newPulseC && newPulseC.id, bootC && bootC.id, docC && docC.id], cancels: ctxC.cancelledTasks, probes: probesC }));
    check(deferredFireLogC.indexOf('[remount] deferred-fire source=docCheck reason=first-open') !== -1 &&
        deferredFireLogC.indexOf('[remount] deferred-fire ') !== -1 &&
        deferredFireLogC.indexOf('firstOpen=1 armDoc=1 id=' + deferredC.id + ' ') !== -1 &&
        deferredFireLogC.indexOf('[remount] full source=docCheck-deferred reason=first-open firstOpen=1 rearmed=0 ') !== -1 &&
        deferredFireLogC.indexOf(' result=ok ') !== -1 &&
        deferredFireLogC.indexOf('[bootstrap] first-open-remount gen=') !== -1 &&
        deferredFireLogC.indexOf('source=docCheck-deferred reason=first-open') !== -1 &&
        deferredFireLogC.indexOf('oldTick=' + oldTickC.id + ' ') !== -1 && deferredFireLogC.indexOf('oldWd=' + oldWdC.id + ' ') !== -1 &&
        deferredFireLogC.indexOf('oldPulse=' + oldPulseC.id + ' ') !== -1 && deferredFireLogC.indexOf('newTick=' + newTickC.id + ' ') !== -1 &&
        deferredFireLogC.indexOf('newWd=' + newWdC.id + ' ') !== -1 && deferredFireLogC.indexOf('newPulse=' + newPulseC.id + ' ') !== -1,
        'RC44 R3 P2 首开延迟重挂日志记录来源/结果/新旧 id: ' +
        JSON.stringify(deferredFireLogC.split('\n').filter(l => /deferred-fire|remount\] full|first-open-remount/.test(l)).slice(0, 8)));
    // 下一轮 tick 不重复首开重挂
    const tasksAfterFirstOpenC = ctxC.tasks.length;
    const cancelsAfterFirstOpenC = ctxC.cancelledTasks.length;
    const remountAtC = apiC.getTimers().firstOpenRemountAt;
    ctxC.timeOffsetMs = 4000;
    runPendingTick(ctxC);
    check(ctxC.tasks.length === tasksAfterFirstOpenC && ctxC.cancelledTasks.length === cancelsAfterFirstOpenC &&
        apiC.getTimers().firstOpenRemountAt === remountAtC && apiC.getTimers().firstOpenRemountDone === true &&
        fs.existsSync(statusPathC) &&
        ctxC.sandbox.$.global.__pstQnStatusTimerRegistry.probeIds.length === 2,
        'RC44 R2 首开（tick 路径）后续 tick 不重复重挂/不叠加，状态与 registry 保持: ' +
        JSON.stringify({ tasks: ctxC.tasks.length, cancels: ctxC.cancelledTasks.slice(cancelsAfterFirstOpenC) }));
    const pendingProbeIdsC = apiC.getProbes().map(p => p.id);
    ctxC.root.onClose();
    check(pendingProbeIdsC.length === 2 && pendingProbeIdsC.every(id => ctxC.cancelledTasks.indexOf(id) !== -1) &&
        ctxC.cancelledTasks.indexOf(newTickC.id) !== -1 && ctxC.cancelledTasks.indexOf(newWdC.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(newPulseC.id) !== -1 && ctxC.badCancelCalls.length === 0 &&
        ctxC.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPathC),
        'RC44 R2 首开（tick 路径）关闭清理无残留');
}

// ============================================================================
// RC44 review2 P1/P2: scheduled code 自带 .on 门控诊断 + 回调缺失/异常标记 + 最小 revive 自愈
// ============================================================================
function testAeRc44Review2TaskCodeDiagnosticsAndRevive() {
    const env = makeEnv('ae_rc44_r2_task_diag');
    useV3Config(env);
    const aep = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aep, '原场景', { instrument: true });
    const api = ctx.api;
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const tickTask = findPendingTask(ctx, '__pstQnStatusTick');
    const wdTask = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulseTask = findPendingPulse(ctx);
    const bootTask = findPendingProbe(ctx, 'boot-');
    check(!!tickTask && !!wdTask && !!pulseTask && !!bootTask &&
        [tickTask, wdTask, pulseTask, bootTask].every(t =>
            t.code.indexOf('pst-ae-status-debug.on') !== -1 &&
            t.code.indexOf('[task]') !== -1 &&
            t.code.indexOf('callback-missing') !== -1 &&
            t.code.indexOf('callback-exception') !== -1 &&
            t.code.indexOf('__pstQnStatusRevive') !== -1 &&
            t.code.indexOf('typeof cb!=="function"') !== -1),
        'RC44 R2 四类 scheduled code 均自带 .on 门控 [task] 诊断、callback-missing/exception 与 revive 自愈入口');
    // 1) 回调缺失但 revive 仍在：写 callback-missing revive=1 → revive 重装 globals 并补跑当前 tick
    const lastTickBefore = api.getTimers().lastTickAt;
    const logBeforeMissing = readLog().length;
    ctx.sandbox.$.global.__pstQnStatusTick = undefined;
    ctx.timeOffsetMs = 2000;
    let missingThrew = false;
    try { vm.runInContext(tickTask.code, ctx.sandbox); } catch (eMissing) { missingThrew = true; }
    const missingLog = readLog().slice(logBeforeMissing);
    check(missingThrew === false &&
        /\[task\] callback-missing kind=tick gen=\S+ token=\S+ revive=1/.test(missingLog) &&
        /\[task\] revive kind=tick gen=\S+ ref=\S+ reason=missing/.test(missingLog) &&
        typeof ctx.sandbox.$.global.__pstQnStatusTick === 'function' &&
        typeof ctx.sandbox.$.global.__pstQnStatusWatchdog === 'function' &&
        typeof ctx.sandbox.$.global.__pstQnStatusProbe === 'function' &&
        typeof ctx.sandbox.$.global.__pstQnStatusPulse === 'function' &&
        typeof ctx.sandbox.$.global.__pstQnStatusRevive === 'function' &&
        api.getTimers().lastTickAt > lastTickBefore,
        'RC44 R2 回调缺失时 scheduled code 写 [task] callback-missing(revive=1) 并调 revive 重装 globals+补跑 tick，不静默: ' +
        JSON.stringify({ missingLog: missingLog.split('\n').filter(l => /\[task\]/.test(l)), lastTickBefore, lastTickAfter: api.getTimers().lastTickAt }));
    // 2) 回调与 revive 均缺失：仍写 callback-missing revive=0，不抛异常/不静默
    const lastWdBefore = api.getTimers().lastWatchdogAt;
    const logBeforeNoRevive = readLog().length;
    ctx.sandbox.$.global.__pstQnStatusWatchdog = undefined;
    ctx.sandbox.$.global.__pstQnStatusRevive = undefined;
    let noReviveThrew = false;
    try { vm.runInContext(wdTask.code, ctx.sandbox); } catch (eNoRevive) { noReviveThrew = true; }
    const noReviveLog = readLog().slice(logBeforeNoRevive);
    check(noReviveThrew === false &&
        /\[task\] callback-missing kind=watchdog gen=\S+ token=\S+ revive=0/.test(noReviveLog) &&
        ctx.sandbox.$.global.__pstQnStatusRevive === undefined &&
        api.getTimers().lastWatchdogAt === lastWdBefore,
        'RC44 R2 回调与 revive 均缺失时 scheduled code 写 callback-missing revive=0，不抛异常且明确留痕: ' +
        JSON.stringify({ noReviveLog: noReviveLog.split('\n').filter(l => /\[task\]/.test(l)), lastWdBefore, lastWdAfter: api.getTimers().lastWatchdogAt }));
    // 3) 回调抛异常：写 callback-exception 标记（含 err）不静默吞掉
    const originalTick = ctx.sandbox.$.global.__pstQnStatusTick;
    ctx.sandbox.$.global.__pstQnStatusTick = function () { throw new Error('boom-tick'); };
    const logBeforeException = readLog().length;
    let exThrew = false;
    try { vm.runInContext(tickTask.code, ctx.sandbox); } catch (eEx) { exThrew = true; }
    ctx.sandbox.$.global.__pstQnStatusTick = originalTick;
    const exLog = readLog().slice(logBeforeException);
    check(exThrew === false &&
        /\[task\] callback-exception kind=tick gen=\S+ token=\S+ err=boom-tick/.test(exLog),
        'RC44 R2 回调抛异常时 scheduled code 写 [task] callback-exception err=，不静默吞掉: ' +
        JSON.stringify(exLog.split('\n').filter(l => /\[task\]/.test(l))));
    ctx.root.onClose();
    check(!fs.existsSync(path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json')) &&
        ctx.badCancelCalls.length === 0,
        'RC44 R2 诊断/revive 场景关闭清理正常');
}

// ============================================================================
// RC44 review2 P2: tick/watchdog 存活时 pulse+tail 同时被丢 → 对称巡检补挂 pulse 与新 tail（两种路径）
// ============================================================================
function testAeRc44Review2TickWatchdogSymmetricPulseTailRearm() {
    const setupScenario = (envName) => {
        const env = makeEnv(envName);
        useV3Config(env);
        const aep = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
        const tempDir = path.join(env.base, 'temp');
        writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
        const ctx = createAeContext(env, aep, '原场景', { instrument: true });
        const api = ctx.api;
        const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
        const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
        // 依次触发 boot 链 step0..3（3s/8s/15s/30s），留下 step4（60s）后丢弃→t=66s tick 巡检 prune 并补挂 tail（96s）
        const bootTimes = [3000, 8000, 15000, 30000];
        for (let i = 0; i < bootTimes.length; i++) {
            ctx.timeOffsetMs = bootTimes[i];
            runPendingProbe(ctx, 'boot-');
        }
        const staleBootTask = findPendingProbe(ctx, 'boot-');
        dropTaskSilently(staleBootTask);
        ctx.timeOffsetMs = 66000;
        runPendingTick(ctx); // tick 在 66s：恢复 watchdog、重挂久未触发的 pulse(lastAt=66s)、prune boot step4→链完成→补挂 tail(96s)
        const pulseBeforeDrop = findPendingPulse(ctx);
        const tailRecBeforeDrop = api.getProbes().filter(p => p.source === 'tail')[0];
        const tailTaskBeforeDrop = findPendingProbe(ctx, 'tail-');
        const tickAfterSetup = findPendingTask(ctx, '__pstQnStatusTick');
        const wdAfterSetup = findPendingTask(ctx, '__pstQnStatusWatchdog');
        const lastPulseAtAfterSetup = api.getTimers().lastPulseAt;
        dropTaskSilently(pulseBeforeDrop);
        dropTaskSilently(tailTaskBeforeDrop);
        return { env, ctx, api, readLog, pulseBeforeDrop, tailRecBeforeDrop, tickAfterSetup, wdAfterSetup, lastPulseAtAfterSetup };
    };

    // 1) tick 角色：t=100s watchdog 先运行（pulse 34s<35s、tail 过期4s≤5s，均未触发恢复）；
    //    t=102s tick 运行时 pulse 36s>35s、tail 过期6s>5s → tick 的 maintain 补挂新 pulse + 新 tail（tick/watchdog 均存活未重挂）
    const s1 = setupScenario('ae_rc44_r2_sym_tick_rearm');
    const ctx1 = s1.ctx;
    const api1 = s1.api;
    ctx1.timeOffsetMs = 100000;
    runPendingWatchdog(ctx1); // 此轮仅恢复 stale tick 并保持 pulse/tail 未到阈值（tail 96s 过期 4s 宽限内）
    const tickAfterWd1 = findPendingTask(ctx1, '__pstQnStatusTick');
    const wdAfterWd1 = findPendingTask(ctx1, '__pstQnStatusWatchdog');
    const probesAt1001 = api1.getProbes();
    const pulseAt1001 = findPendingPulse(ctx1);
    check(!!tickAfterWd1 && tickAfterWd1.repeat === true && tickAfterWd1.id > s1.tickAfterSetup.id &&
        !!wdAfterWd1 && wdAfterWd1.id === s1.wdAfterSetup.id && !wdAfterWd1.cancelled &&
        pulseAt1001 === null && api1.getTimers().probePulseId === s1.pulseBeforeDrop.id &&
        api1.getTimers().lastPulseAt === s1.lastPulseAtAfterSetup &&
        probesAt1001.length === 1 && probesAt1001[0].source === 'tail' && probesAt1001[0].id === s1.tailRecBeforeDrop.id &&
        api1.getTimers().probeCount === 1,
        'RC44 R2 对称巡检前置：t=100s 宽限/阈值内不提前补挂被丢 pulse/tail（仅 watchdog 恢复过期 tick）: ' +
        JSON.stringify({ pulsePending: !!pulseAt1001, pulseId: api1.getTimers().probePulseId, probes: probesAt1001, timers: api1.getTimers() }));
    const logBeforeTickRecover = s1.readLog().length;
    ctx1.timeOffsetMs = 102000;
    runPendingTick(ctx1); // 102s：pulse 36s>35s、tail 过期6s>5s → tick maintain 补挂 pulse + tail
    const tickRecoverLog = s1.readLog().slice(logBeforeTickRecover);
    const tickFinal1 = findPendingTask(ctx1, '__pstQnStatusTick');
    const wdFinal1 = findPendingTask(ctx1, '__pstQnStatusWatchdog');
    const pulseNew1 = findPendingPulse(ctx1);
    const probesAfterTick1 = api1.getProbes();
    const tailNew1 = probesAfterTick1[0];
    const reg1 = ctx1.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!pulseNew1 && pulseNew1.repeat === true && pulseNew1.delayMs === 15000 &&
        typeof pulseNew1.id === 'number' && pulseNew1.id > s1.pulseBeforeDrop.id && !pulseNew1.cancelled &&
        typeof tickFinal1.id === 'number' && tickFinal1.id === tickAfterWd1.id &&
        typeof wdFinal1.id === 'number' && wdFinal1.id === wdAfterWd1.id &&
        probesAfterTick1.length === 1 && !!tailNew1 && tailNew1.source === 'tail' && tailNew1.step === -1 &&
        tailNew1.delayMs === 30000 && typeof tailNew1.id === 'number' && tailNew1.id !== s1.tailRecBeforeDrop.id &&
        api1.getTimers().probeCount === 1 && api1.getTimers().probePulseId === pulseNew1.id &&
        api1.getTimers().probePulseIsRepeat === true && api1.getTimers().pulseFireCount === 0 &&
        ctx1.cancelledTasks.indexOf(s1.pulseBeforeDrop.id) !== -1 &&
        countActiveMarker(ctx1, '__pstQnStatusTick') === 1 && countActiveMarker(ctx1, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctx1, '__pstQnStatusPulse') === 1 && ctx1.badCancelCalls.length === 0 &&
        !!reg1 && Array.isArray(reg1.probeIds) && reg1.probeIds.length === 1 && reg1.probeIds[0] === tailNew1.id &&
        reg1.probePulseId === pulseNew1.id && reg1.tickId === tickFinal1.id && reg1.watchdogId === wdFinal1.id,
        'RC44 R2 tick 存活时巡检补挂被丢 pulse 与新 tail（tick/watchdog id 不变、无重复叠加、registry 同步）: ' +
        JSON.stringify({ pulse: [s1.pulseBeforeDrop.id, pulseNew1 && pulseNew1.id], tail: [s1.tailRecBeforeDrop.id, tailNew1 && tailNew1.id], cancels: ctx1.cancelledTasks }));
    check(tickRecoverLog.indexOf('[probe] missed tag=' + s1.tailRecBeforeDrop.tag + ' id=' + s1.tailRecBeforeDrop.id + ' source=tail step=-1 overdueMs=') !== -1 &&
        tickRecoverLog.indexOf('[remount] target=probePulse oldId=' + s1.pulseBeforeDrop.id + ' ') !== -1 &&
        tickRecoverLog.indexOf('[probe] rearm reason=tick action=tail ok=1 delayMs=30000 pending=0') !== -1 &&
        tickRecoverLog.indexOf('[probe] maint reason=tick pruned=1 ') !== -1 &&
        tickRecoverLog.indexOf('[remount] target=tick') === -1 && tickRecoverLog.indexOf('[remount] target=watchdog') === -1,
        'RC44 R2 tick 巡检日志记录 tail missed/prune、pulse 重挂、tail 补挂，且不重挂存活 tick/watchdog: ' +
        JSON.stringify(tickRecoverLog.split('\n').filter(l => /missed|remount|rearm|maint/.test(l)).slice(0, 12)));
    // 关闭清理：新 tail/tick/wd/pulse 全部数字 id 取消
    ctx1.root.onClose();
    check(api1.getProbes().length === 0 && ctx1.cancelledTasks.indexOf(tailNew1.id) !== -1 &&
        ctx1.cancelledTasks.indexOf(tickFinal1.id) !== -1 && ctx1.cancelledTasks.indexOf(wdFinal1.id) !== -1 &&
        ctx1.cancelledTasks.indexOf(pulseNew1.id) !== -1 && ctx1.badCancelCalls.length === 0 &&
        ctx1.sandbox.$.global.__pstQnStatusTimerRegistry === null,
        'RC44 R2 tick 补挂场景关闭取消新 tail/tick/watchdog/pulse，无残留');

    // 2) watchdog 角色：t=102s watchdog 运行时 tick 已过期 36s、pulse 36s>35s、tail 过期6s>5s
    //    → watchdog 恢复 tick 且自身 maintain 补挂新 pulse + 新 tail
    const s2 = setupScenario('ae_rc44_r2_sym_wd_rearm');
    const ctx2 = s2.ctx;
    const api2 = s2.api;
    const logBeforeWdRecover = s2.readLog().length;
    ctx2.timeOffsetMs = 102000;
    runPendingWatchdog(ctx2);
    const wdRecoverLog = s2.readLog().slice(logBeforeWdRecover);
    const tickFinal2 = findPendingTask(ctx2, '__pstQnStatusTick');
    const wdFinal2 = findPendingTask(ctx2, '__pstQnStatusWatchdog');
    const pulseNew2 = findPendingPulse(ctx2);
    const probesAfterWd2 = api2.getProbes();
    const tailNew2 = probesAfterWd2[0];
    check(!!tickFinal2 && tickFinal2.repeat === true && tickFinal2.id > s2.tickAfterSetup.id && !tickFinal2.cancelled &&
        !!wdFinal2 && wdFinal2.repeat === true && wdFinal2.id === s2.wdAfterSetup.id && !wdFinal2.cancelled &&
        !!pulseNew2 && pulseNew2.repeat === true && pulseNew2.delayMs === 15000 &&
        pulseNew2.id > s2.pulseBeforeDrop.id && !pulseNew2.cancelled &&
        probesAfterWd2.length === 1 && !!tailNew2 && tailNew2.source === 'tail' && tailNew2.delayMs === 30000 &&
        tailNew2.id !== s2.tailRecBeforeDrop.id &&
        ctx2.cancelledTasks.indexOf(s2.tickAfterSetup.id) !== -1 &&
        ctx2.cancelledTasks.indexOf(s2.pulseBeforeDrop.id) !== -1 &&
        countActiveMarker(ctx2, '__pstQnStatusTick') === 1 && countActiveMarker(ctx2, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctx2, '__pstQnStatusPulse') === 1 && ctx2.badCancelCalls.length === 0 &&
        api2.getTimers().probePulseId === pulseNew2.id && api2.getTimers().probeCount === 1 &&
        ctx2.sandbox.$.global.__pstQnStatusTimerRegistry.probeIds[0] === tailNew2.id,
        'RC44 R2 watchdog 巡检恢复过期 tick 并补挂被丢 pulse 与新 tail（watchdog 自身保持存活，无重复叠加）: ' +
        JSON.stringify({ tick: [s2.tickAfterSetup.id, tickFinal2 && tickFinal2.id], pulse: [s2.pulseBeforeDrop.id, pulseNew2 && pulseNew2.id], tail: [s2.tailRecBeforeDrop.id, tailNew2 && tailNew2.id] }));
    check(wdRecoverLog.indexOf('[probe] missed tag=' + s2.tailRecBeforeDrop.tag + ' ') !== -1 &&
        wdRecoverLog.indexOf('[remount] target=probePulse oldId=' + s2.pulseBeforeDrop.id + ' ') !== -1 &&
        wdRecoverLog.indexOf('[probe] rearm reason=watchdog action=tail ok=1 delayMs=30000 pending=0') !== -1 &&
        wdRecoverLog.indexOf('[probe] maint reason=watchdog pruned=1 ') !== -1 &&
        wdRecoverLog.indexOf('[remount] target=watchdog') === -1,
        'RC44 R2 watchdog 巡检日志记录 tail missed/prune、pulse 重挂、tail 补挂，且不重挂存活 watchdog: ' +
        JSON.stringify(wdRecoverLog.split('\n').filter(l => /missed|remount|rearm|maint/.test(l)).slice(0, 12)));
    ctx2.root.onClose();
    check(api2.getProbes().length === 0 && ctx2.cancelledTasks.indexOf(tailNew2.id) !== -1 &&
        ctx2.cancelledTasks.indexOf(tickFinal2.id) !== -1 && ctx2.cancelledTasks.indexOf(wdFinal2.id) !== -1 &&
        ctx2.cancelledTasks.indexOf(pulseNew2.id) !== -1 && ctx2.badCancelCalls.length === 0 &&
        ctx2.sandbox.$.global.__pstQnStatusTimerRegistry === null,
        'RC44 R2 watchdog 补挂场景关闭取消新 tail/tick/watchdog/pulse，无残留');
}

// ============================================================================
// RC44 review2 P3-1: probe 触发即同步 registry.probeIds（不再保留已触发 id）；旧会话清理不会误取消复用同号新任务
// ============================================================================
function testAeRc44Review2ProbeRegistrySyncOnFire() {
    const env = makeEnv('ae_rc44_r2_registry_fire');
    useV3Config(env);
    const aep = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aep, '原场景', { instrument: true });
    const api = ctx.api;
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const bootTask = findPendingProbe(ctx, 'boot-');
    const bootRec = api.getProbes()[0];
    const reg0 = ctx.sandbox.$.global.__pstQnStatusTimerRegistry;
    const firedId = bootRec && bootRec.id;
    check(!!bootTask && !!bootRec && bootRec.step === 0 && typeof firedId === 'number' && firedId > 0 &&
        !!reg0 && Array.isArray(reg0.probeIds) && reg0.probeIds.length === 1 && reg0.probeIds[0] === firedId,
        'RC44 R2 P3-1 初始 registry.probeIds 含待触发 boot probe 数字 id: ' + JSON.stringify({ rec: bootRec, reg: reg0 }));
    // 触发时让后续 scheduleTask 全部抛异常：旧实现因没有后续 registry 写入会把已触发 id 留在 probeIds；
    // 修复后 _qnStatusRemoveProbeRecord 在触发瞬间同步 registry → probeIds 立即为空
    ctx.scheduleThrow = true;
    ctx.timeOffsetMs = 3000;
    let fireThrew = false;
    try { runProbeTask(ctx, bootTask); } catch (eFire) { fireThrew = true; }
    ctx.scheduleThrow = false;
    const regAfterFire = ctx.sandbox.$.global.__pstQnStatusTimerRegistry;
    const logAfterFire = readLog();
    check(fireThrew === false && api.getTimers().probeFireCount === 1 && api.getProbes().length === 0 &&
        !!regAfterFire && Array.isArray(regAfterFire.probeIds) && regAfterFire.probeIds.length === 0 &&
        regAfterFire.probeIds.indexOf(firedId) === -1 &&
        logAfterFire.indexOf('[probe] fire tag=' + bootRec.tag + ' id=' + firedId + ' ') !== -1 &&
        logAfterFire.indexOf('[bootstrap] probe-schedule-failed') !== -1,
        'RC44 R2 P3-1 probe 触发/移除记录瞬间同步 registry.probeIds（即使后续 scheduleTask 抛异常也不再残留已触发 id）: ' +
        JSON.stringify({ firedId, regAfterFire, probes: api.getProbes(), log: logAfterFire.split('\n').filter(l => /probe|schedule-failed/.test(l)).slice(-8) }));
    const oldRegSnapshot = regAfterFire ? {
        gen: 'g-old-session',
        tickId: 9001,
        tickOneShotId: 0,
        watchdogId: 9002,
        watchdogOneShotId: 0,
        probePulseId: 9004,
        probePulseIsRepeat: true,
        probeIds: regAfterFire.probeIds.slice()
    } : null;
    ctx.root.onClose();
    check(!fs.existsSync(path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json')) && ctx.badCancelCalls.length === 0,
        'RC44 R2 P3-1 触发同步场景关闭清理正常');
    // 新会话按修复后的旧 registry 清理（probeIds 已排除旧已触发 id）：不会取消宿主复用的同号新 probe（新会话第 4 个任务 id=4）
    const env2 = makeEnv('ae_rc44_r2_registry_reuse');
    useV3Config(env2);
    const aep2 = writeBytes(path.join(env2.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const ctx2 = createAeContext(env2, aep2, '原场景', { instrument: true, globalSeed: { __pstQnStatusTimerRegistry: oldRegSnapshot } });
    const newBoot2 = findPendingProbe(ctx2, 'boot-');
    const newRec2 = ctx2.api.getProbes()[0];
    check([9001, 9002, 9004].every(id => ctx2.cancelledTasks.indexOf(id) !== -1) &&
        ctx2.cancelledTasks.length === 3 && ctx2.cancelledTasks.indexOf(firedId) === -1 &&
        !!newBoot2 && !newBoot2.cancelled && newBoot2.id === firedId &&
        !!newRec2 && newRec2.id === firedId && ctx2.api.getTimers().probeCount === 1 &&
        ctx2.badCancelCalls.length === 0,
        'RC44 R2 P3-1 旧会话 registry（已排除触发 id）清理不误取消宿主复用同号的新会话 probe 任务(id=' + firedId + ')',
        JSON.stringify({ cancels: ctx2.cancelledTasks, newBootId: newBoot2 && newBoot2.id, firedId }));
    ctx2.root.onClose();
}

// ============================================================================
// RC44 review2 P3-2: 不支持 repeat 宿主上 pulse 挂载失败后退避（避免每次 ensure 重试 scheduleTask/刷日志）
// ============================================================================
function testAeRc44Review2PulseRepeatUnavailableBackoff() {
    const env = makeEnv('ae_rc44_r2_pulse_backoff');
    useV3Config(env);
    const aep = writeBytes(path.join(env.proj, '03_AE合成工程', '01_主工程文件', 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aep, '原场景', { instrument: true, scheduleNoId: true, scheduleRepeatFail: true });
    const api = ctx.api;
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const pulseAttempts = () => ctx.scheduleAttempts.filter(a => a.code.indexOf('__pstQnStatusPulse') !== -1);
    const pulseRemountLogCount = () => (readLog().match(/\[remount\] target=probePulse /g) || []).length;
    const timers0 = api.getTimers();
    const attempts0 = pulseAttempts();
    check(attempts0.length === 1 && attempts0[0].repeat === true && attempts0[0].reason === 'repeat-fail' &&
        timers0.probePulseId === 0 && timers0.probePulseIsRepeat === false &&
        timers0.probePulseFailCount === 1 && timers0.probePulseRetryMs === 60000 &&
        timers0.probePulseLastFailAt > 0 && timers0.probePulseRetryAt === timers0.probePulseLastFailAt + timers0.probePulseRetryMs &&
        !findPendingPulse(ctx) && pulseRemountLogCount() === 0 &&
        !!findPendingTask(ctx, '__pstQnStatusTick') && !!findPendingTask(ctx, '__pstQnStatusWatchdog') &&
        pendingProbeTasks(ctx).filter(t => t.delayMs === 3000).length === 1,
        'RC44 R2 P3-2 无数字 id + repeat 不可用宿主：pulse 仅启动尝试 1 次即进入 60s 退避，不刷 remount 日志，tick/watchdog/boot 兜底仍挂: ' +
        JSON.stringify({ attempts: attempts0.length, timers0, remountLogs: pulseRemountLogCount() }));
    // 退避窗口内连续 ensure / 面板事件 / tick / watchdog 均不重复尝试 scheduleTask 或写 remount 失败日志
    const pulseLogText = (text) => text.indexOf('[remount] target=probePulse') !== -1 || text.indexOf('kind=probePulse') !== -1 || text.indexOf('failCount=') !== -1;
    for (let i = 1; i <= 4; i++) {
        ctx.timeOffsetMs = i * 1000;
        const t0 = ctx.timeOffsetMs;
        const logLen0 = readLog().length;
        api.ensure('backoff-' + i);
        ctx.root.onResize();
        if (i === 2) runPendingTick(ctx);
        if (i === 3) runPendingWatchdog(ctx);
        check(pulseAttempts().length === 1 && api.getTimers().probePulseFailCount === 1 &&
            pulseRemountLogCount() === 0 && !pulseLogText(readLog().slice(logLen0)),
            'RC44 R2 P3-2 退避窗口内 ensure/面板事件/tick/watchdog 不重试 pulse、不刷 pulse 日志 (i=' + i + ', t=' + t0 + ')');
    }
    // 下一次 probe 触发（force）时允许重试一次（仍然失败 → failCount=2、retryAt 顺延 60s；随后 ensure/面板事件再次静默退避）
    const bootTask = pendingProbeTasks(ctx).filter(t => t.delayMs === 3000)[0];
    const logBeforeProbe = readLog().length;
    ctx.timeOffsetMs = 5000; // boot 记录 3s 到期，过期 2s 在宽限内
    runProbeTask(ctx, bootTask);
    const probeForceLog = readLog().slice(logBeforeProbe);
    const timersAfterProbe = api.getTimers();
    check(pulseAttempts().length === 2 && timersAfterProbe.probePulseFailCount === 2 &&
        timersAfterProbe.probePulseRetryAt === timersAfterProbe.probePulseLastFailAt + 60000 &&
        pulseRemountLogCount() === 1 &&
        probeForceLog.indexOf('[remount] target=probePulse oldId=0 newId=0 ok=0 ') !== -1 &&
        probeForceLog.indexOf('failCount=2 retryInMs=60000') !== -1 &&
        api.getTimers().probePulseIsRepeat === false && !findPendingPulse(ctx),
        'RC44 R2 P3-2 下一次 probe 回调 force 重试 pulse 一次（计数 2、退避顺延 60s、仅 1 条 remount 日志）: ' +
        JSON.stringify({ attempts: pulseAttempts().length, timers: timersAfterProbe, log: probeForceLog.split('\n').filter(l => /remount|schedule/.test(l)).slice(-6) }));
    ctx.timeOffsetMs = 6000;
    let logBeforeQuiet = readLog().length;
    api.ensure('after-force');
    ctx.root.onMove();
    runPendingTick(ctx);
    check(pulseAttempts().length === 2 && api.getTimers().probePulseFailCount === 2 &&
        pulseRemountLogCount() === 1 && !pulseLogText(readLog().slice(logBeforeQuiet)),
        'RC44 R2 P3-2 probe 重试失败后新一轮退避期内 ensure/面板事件/tick 不再重试/不刷 pulse 日志');
    // 退避到期（>60s）后下一轮 tick 只重试一次（计数 3），再次进入 60s 退避
    ctx.timeOffsetMs = 67000; // 自 t=6s 失败起 61s > 60s
    runPendingTick(ctx);
    const timersAfterInterval = api.getTimers();
    check(pulseAttempts().length === 3 && timersAfterInterval.probePulseFailCount === 3 &&
        pulseRemountLogCount() === 2 &&
        timersAfterInterval.probePulseRetryAt === timersAfterInterval.probePulseLastFailAt + 60000,
        'RC44 R2 P3-2 长退避（60s）到期后下一轮 tick 仅重试 pulse 一次（计数 3、顺延下一窗口，日志仅 +1）: ' +
        JSON.stringify({ attempts: pulseAttempts().length, timers: timersAfterInterval, remountLogs: pulseRemountLogCount() }));
    ctx.timeOffsetMs = 68000;
    logBeforeQuiet = readLog().length;
    api.ensure('after-interval');
    ctx.root.onActivate();
    check(pulseAttempts().length === 3 && api.getTimers().probePulseFailCount === 3 &&
        pulseRemountLogCount() === 2 && !pulseLogText(readLog().slice(logBeforeQuiet)),
        'RC44 R2 P3-2 长退避重试失败后下一窗口内再次静默退避');
    ctx.root.onClose();
    check(ctx.badCancelCalls.length === 0 && ctx.cancelledTasks.length === 0 &&
        ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        !fs.existsSync(path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json')),
        'RC44 R2 P3-2 无数字 id 宿主关闭清理安全（无数字 cancelTask、无状态/registry 残留）');
}

// ============================================================================
// RC44 review3 P1: 面板事件快速失联整轮重挂（t=11s 启动清理窗口内 / t=17s 阈值内，单事件恢复全部任务）
// ============================================================================
function testAeRc44Review3P1PanelEventImmediateFullRecovery() {
    function runUntilClear10(ctx, api, readLog) {
        ctx.timeOffsetMs = 2000; runPendingTick(ctx);
        ctx.timeOffsetMs = 3000; runPendingProbe(ctx, 'boot-');
        ctx.timeOffsetMs = 4000; runPendingTick(ctx);
        ctx.timeOffsetMs = 5000; runPendingWatchdog(ctx);
        ctx.timeOffsetMs = 6000; runPendingTick(ctx);
        ctx.timeOffsetMs = 8000;
        runPendingTick(ctx);
        runPendingProbe(ctx, 'boot-');
        ctx.timeOffsetMs = 10000;
    }

    // A) t=11s 单面板事件（启动清理窗口 10~15s 内）：旧阈值全部未过期也必须整轮重挂恢复全部任务
    const envA = makeEnv('ae_rc44_r3_p1_event11');
    useV3Config(envA);
    const srcDirA = path.join(envA.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDirA, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempA = path.join(envA.base, 'temp');
    writeBytes(path.join(tempA, 'pst-ae-status-debug.on'), '1');
    const ctxA = createAeContext(envA, aepA, '原场景', { instrument: true });
    const apiA = ctxA.api;
    check(typeof ctxA.root.onMove === 'function', 'RC44 R3 P1-A 面板需绑定 onMove 事件（供单面板事件恢复回归）');
    const logPathA = path.join(tempA, 'pst-ae-status-debug.log');
    const readLogA = () => fs.existsSync(logPathA) ? fs.readFileSync(logPathA, 'utf8') : '';
    const statusPathA = path.join(envA.appdata, '项目规范助手', 'current_engineering_ae.json');
    runUntilClear10(ctxA, apiA, readLogA);
    const oldTickA = findPendingTask(ctxA, '__pstQnStatusTick');
    const oldWdA = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const oldPulseA = findPendingPulse(ctxA);
    const oldProbeRecA = apiA.getProbes().filter(p => p.source === 'boot')[0];
    const pendingBeforeA = ctxA.tasks.filter(t => !t.cancelled && !t.executed).length;
    const clearedA = clearAllHostTasks(ctxA);
    check(pendingBeforeA === 4 && clearedA === 4 && ctxA.cancelledTasks.length === 0 &&
        !!oldTickA && !!oldWdA && !!oldPulseA && !!oldProbeRecA &&
        oldProbeRecA.step === 2 && oldProbeRecA.delayMs === 7000,
        'RC44 R3 P1-A 模拟真机：t=2/4/6/8 tick + t=5 watchdog + boot 链推进，t=10s 宿主清空全部 4 个任务: ' +
        JSON.stringify({ pending: pendingBeforeA, cleared: clearedA, probe: oldProbeRecA, cancels: ctxA.cancelledTasks }));
    // t=11s：旧阈值下 tickAge=3s<6.5s、wdAge=6s<15s、pulseAge≈11s<35s，旧实现什么都不恢复
    ctxA.timeOffsetMs = 11000;
    const logBeforeEventA = readLogA().length;
    ctxA.root.onMove();
    const eventLogA = readLogA().slice(logBeforeEventA);
    const newTickA = findPendingTask(ctxA, '__pstQnStatusTick');
    const newWdA = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const newPulseA = findPendingPulse(ctxA);
    const newProbesA = apiA.getProbes();
    const newProbeA = newProbesA[0];
    const regA = ctxA.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!newTickA && newTickA.repeat === true && newTickA.delayMs === 2000 && typeof newTickA.id === 'number' && newTickA.id > oldTickA.id && !newTickA.cancelled &&
        !!newWdA && newWdA.repeat === true && newWdA.delayMs === 5000 && typeof newWdA.id === 'number' && newWdA.id > oldWdA.id && !newWdA.cancelled &&
        !!newPulseA && newPulseA.repeat === true && newPulseA.delayMs === 15000 && typeof newPulseA.id === 'number' && newPulseA.id > oldPulseA.id && !newPulseA.cancelled &&
        ctxA.cancelledTasks.indexOf(oldTickA.id) !== -1 && ctxA.cancelledTasks.indexOf(oldWdA.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(oldPulseA.id) !== -1 && ctxA.badCancelCalls.length === 0 &&
        countActiveMarker(ctxA, '__pstQnStatusTick') === 1 && countActiveMarker(ctxA, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxA, '__pstQnStatusPulse') === 1 &&
        newProbesA.length === 1 && !!newProbeA && newProbeA.source === 'boot' && newProbeA.step === 3 &&
        newProbeA.delayMs === 15000 && typeof newProbeA.id === 'number' && newProbeA.id > oldProbeRecA.id &&
        ctxA.cancelledTasks.indexOf(oldProbeRecA.id) !== -1 &&
        apiA.getTimers().lastFullRemountAt > 0 && apiA.getTimers().firstOpenRemountDone === false &&
        apiA.getTimers().firstOpenRemountCount === 0 &&
        !!regA && regA.tickId === newTickA.id && regA.watchdogId === newWdA.id && regA.probePulseId === newPulseA.id &&
        Array.isArray(regA.probeIds) && regA.probeIds.length === 1 && regA.probeIds[0] === newProbeA.id &&
        regA.remountId === 0 && Array.isArray(regA.prunedProbeIds) && regA.prunedProbeIds.length === 0,
        'RC44 R3 P1-A t=11s 单面板事件在启动清理窗口内整轮重挂：tick/watchdog/pulse/boot 全部新数字 id，旧 id 全取消，无重复叠加: ' +
        JSON.stringify({ old: [oldTickA.id, oldWdA.id, oldPulseA.id, oldProbeRecA.id], now: [newTickA && newTickA.id, newWdA && newWdA.id, newPulseA && newPulseA.id, newProbeA && newProbeA.id], cancels: ctxA.cancelledTasks, probes: newProbesA }));
    check(eventLogA.indexOf('[ensure] reason=move action=full-remount trigger=startup-clear-window') !== -1 &&
        eventLogA.indexOf('[remount] full source=panel-move reason=startup-clear-window firstOpen=0 rearmed=0 ') !== -1 &&
        eventLogA.indexOf(' result=ok ') !== -1 &&
        eventLogA.indexOf('[remount] target=tick oldId=' + oldTickA.id + ' ') !== -1 &&
        eventLogA.indexOf('[remount] target=watchdog oldId=' + oldWdA.id + ' ') !== -1 &&
        eventLogA.indexOf('[remount] target=probePulse oldId=' + oldPulseA.id + ' ') !== -1 &&
        eventLogA.indexOf('[cancel] why=full-remount-probe id=' + oldProbeRecA.id + ' ok=1') !== -1 &&
        eventLogA.indexOf('[bootstrap] probe-chain-advance source=boot step=3 delayMs=15000 ok=1') !== -1 &&
        /\[remount\] full .*newTick=\d+ newWd=\d+ newPulse=\d+ newPulseRepeat=1 .*result=ok/.test(eventLogA) &&
        fs.existsSync(statusPathA),
        'RC44 R3 P1-A 日志记录 trigger=startup-clear-window / full source=reason/result=ok / 新任务 id 与旧 probe 取消，补跑 tick 写出状态: ' +
        JSON.stringify(null));
    // 幂等：1.2s 后第二个面板事件与随后健康 tick 均不重复重挂/不叠加任务
    const tasksAfterA = ctxA.tasks.length;
    const cancelsAfterA = ctxA.cancelledTasks.length;
    const remountAtA = apiA.getTimers().lastFullRemountAt;
    ctxA.timeOffsetMs = 12200;
    ctxA.root.onMove();
    check(ctxA.tasks.length === tasksAfterA && ctxA.cancelledTasks.length === cancelsAfterA &&
        apiA.getTimers().lastFullRemountAt === remountAtA &&
        apiA.getTimers().tickId === newTickA.id && countActiveMarker(ctxA, '__pstQnStatusTick') === 1,
        'RC44 R3 P1-A 启动窗口内重挂后 1.2s 再触面板事件不重复整轮重挂: ' +
        JSON.stringify({ tasks: ctxA.tasks.length, cancels: ctxA.cancelledTasks.slice(cancelsAfterA) }));
    ctxA.timeOffsetMs = 13000;
    runPendingTick(ctxA);
    check(ctxA.tasks.length === tasksAfterA && ctxA.cancelledTasks.length === cancelsAfterA &&
        apiA.getTimers().tickId === newTickA.id && apiA.getTimers().watchdogId === newWdA.id &&
        apiA.getTimers().probePulseId === newPulseA.id && apiA.getTimers().probeCount === 1,
        'RC44 R3 P1-A 重挂后的新 tick 正常运行不重复重挂/不叠加任务: ' +
        JSON.stringify({ tasks: ctxA.tasks.length, cancels: ctxA.cancelledTasks.slice(cancelsAfterA) }));
    ctxA.root.onClose();
    check(ctxA.cancelledTasks.indexOf(newTickA.id) !== -1 && ctxA.cancelledTasks.indexOf(newWdA.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(newPulseA.id) !== -1 && ctxA.cancelledTasks.indexOf(newProbeA.id) !== -1 &&
        ctxA.badCancelCalls.length === 0 && ctxA.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        !fs.existsSync(statusPathA),
        'RC44 R3 P1-A 关闭清理新数字 id 任务/探针、registry 与状态文件无残留');

    // B) t=17s 单面板事件（已出启动清理窗口，tickAge≈9s 超 1.5 周期）：整轮重挂恢复全部任务
    const envB = makeEnv('ae_rc44_r3_p1_event17');
    useV3Config(envB);
    const srcDirB = path.join(envB.proj, '03_AE合成工程', '01_主工程文件');
    const aepB = writeBytes(path.join(srcDirB, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempB = path.join(envB.base, 'temp');
    writeBytes(path.join(tempB, 'pst-ae-status-debug.on'), '1');
    const ctxB = createAeContext(envB, aepB, '原场景', { instrument: true });
    const apiB = ctxB.api;
    const logPathB = path.join(tempB, 'pst-ae-status-debug.log');
    const readLogB = () => fs.existsSync(logPathB) ? fs.readFileSync(logPathB, 'utf8') : '';
    const statusPathB = path.join(envB.appdata, '项目规范助手', 'current_engineering_ae.json');
    runUntilClear10(ctxB, apiB, readLogB);
    const oldTickB = findPendingTask(ctxB, '__pstQnStatusTick');
    const oldWdB = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const oldPulseB = findPendingPulse(ctxB);
    const oldProbeRecB = apiB.getProbes().filter(p => p.source === 'boot')[0];
    const pendingBeforeB = ctxB.tasks.filter(t => !t.cancelled && !t.executed).length;
    const clearedB = clearAllHostTasks(ctxB);
    check(pendingBeforeB === 4 && clearedB === 4 && ctxB.cancelledTasks.length === 0,
        'RC44 R3 P1-B t=10s 宿主清空全部任务（tick/watchdog/pulse/boot step2）: ' +
        JSON.stringify({ pending: pendingBeforeB, cleared: clearedB, probe: oldProbeRecB }));
    ctxB.timeOffsetMs = 17000;
    const logBeforeEventB = readLogB().length;
    ctxB.root.onMove();
    const eventLogB = readLogB().slice(logBeforeEventB);
    const newTickB = findPendingTask(ctxB, '__pstQnStatusTick');
    const newWdB = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const newPulseB = findPendingPulse(ctxB);
    const newProbesB = apiB.getProbes();
    const newProbeB = newProbesB[0];
    const regB = ctxB.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!newTickB && newTickB.repeat === true && newTickB.id > oldTickB.id && !newTickB.cancelled &&
        !!newWdB && newWdB.repeat === true && newWdB.id > oldWdB.id && !newWdB.cancelled &&
        !!newPulseB && newPulseB.repeat === true && newPulseB.id > oldPulseB.id && !newPulseB.cancelled &&
        ctxB.cancelledTasks.indexOf(oldTickB.id) !== -1 && ctxB.cancelledTasks.indexOf(oldWdB.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(oldPulseB.id) !== -1 && ctxB.cancelledTasks.indexOf(oldProbeRecB.id) !== -1 &&
        ctxB.badCancelCalls.length === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusTick') === 1 && countActiveMarker(ctxB, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxB, '__pstQnStatusPulse') === 1 &&
        newProbesB.length === 1 && !!newProbeB && newProbeB.source === 'boot' && newProbeB.step === 3 &&
        newProbeB.delayMs === 15000 && newProbeB.id > oldProbeRecB.id &&
        !!regB && regB.tickId === newTickB.id && regB.watchdogId === newWdB.id && regB.probePulseId === newPulseB.id &&
        Array.isArray(regB.probeIds) && regB.probeIds.length === 1 && regB.probeIds[0] === newProbeB.id &&
        fs.existsSync(statusPathB),
        'RC44 R3 P1-B t=17s 单面板事件（tick-lost）一次恢复 tick/watchdog/pulse/boot 全部新数字 id，旧 id 全取消，无重复叠加: ' +
        JSON.stringify({ old: [oldTickB.id, oldWdB.id, oldPulseB.id, oldProbeRecB.id], now: [newTickB && newTickB.id, newWdB && newWdB.id, newPulseB && newPulseB.id, newProbeB && newProbeB.id], cancels: ctxB.cancelledTasks, probes: newProbesB }));
    check(eventLogB.indexOf('[ensure] reason=move action=full-remount trigger=tick-lost') !== -1 &&
        eventLogB.indexOf('[remount] full source=panel-move reason=tick-lost firstOpen=0 rearmed=0 ') !== -1 &&
        eventLogB.indexOf(' result=ok ') !== -1 &&
        eventLogB.indexOf('[remount] target=tick oldId=' + oldTickB.id + ' ') !== -1 &&
        eventLogB.indexOf('[remount] target=watchdog oldId=' + oldWdB.id + ' ') !== -1 &&
        eventLogB.indexOf('[remount] target=probePulse oldId=' + oldPulseB.id + ' ') !== -1 &&
        eventLogB.indexOf('[cancel] why=full-remount-probe id=' + oldProbeRecB.id + ' ok=1') !== -1 &&
        eventLogB.indexOf('trigger=startup-clear-window') === -1,
        'RC44 R3 P1-B 日志记录 trigger=tick-lost / full source=reason/result=ok / 新任务 id 与旧 probe 取消: ' +
        JSON.stringify(eventLogB.split('\n').filter(l => /full-remount|remount\] full|target=|remount-probe/.test(l)).slice(0, 12)));
    const pendingProbeIdsB = apiB.getProbes().map(p => p.id);
    ctxB.root.onClose();
    check(pendingProbeIdsB.length === 1 && pendingProbeIdsB.every(id => ctxB.cancelledTasks.indexOf(id) !== -1) &&
        ctxB.cancelledTasks.indexOf(newTickB.id) !== -1 && ctxB.cancelledTasks.indexOf(newWdB.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(newPulseB.id) !== -1 && ctxB.badCancelCalls.length === 0 &&
        ctxB.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPathB),
        'RC44 R3 P1-B 关闭清理新数字 id 任务/探针、registry 与状态文件无残留');
}

// ============================================================================
// RC44 review3 P2: 首开重挂非一次性——首次重挂后被清空可重新武装（t=11s 窗口内 / t=17s tick-lost）
// ============================================================================
function testAeRc44Review3P2FirstOpenRearmAfterClear() {
    // A) 未保存启动 → t=1s openDoc+单面板事件首次整轮重挂 → ticks t=3/5/7 → t=10s 宿主播清全部 → t=11s 单面板事件再次整轮重挂
    const envA = makeEnv('ae_rc44_r3_p2_rearm_event11');
    useV3Config(envA);
    const srcDirA = path.join(envA.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDirA, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempA = path.join(envA.base, 'temp');
    writeBytes(path.join(tempA, 'pst-ae-status-debug.on'), '1');
    const ctxA = createAeContext(envA, null, '未保存合成', { instrument: true });
    const apiA = ctxA.api;
    check(typeof ctxA.root.onMove === 'function', 'RC44 R3 P2-A 面板需绑定 onMove 事件（供首开重挂再武装回归）');
    const statusPathA = path.join(envA.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathA = path.join(tempA, 'pst-ae-status-debug.log');
    const readLogA = () => fs.existsSync(logPathA) ? fs.readFileSync(logPathA, 'utf8') : '';
    const tick0A = findPendingTask(ctxA, '__pstQnStatusTick');
    const wd0A = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const pulse0A = findPendingPulse(ctxA);
    const probe0A = apiA.getProbes().filter(p => p.source === 'boot')[0];
    ctxA.timeOffsetMs = 1000;
    openDoc(ctxA, aepA, '原场景');
    const logBeforeFirstA = readLogA().length;
    ctxA.root.onMove();
    const firstLogA = readLogA().slice(logBeforeFirstA);
    const tick1A = findPendingTask(ctxA, '__pstQnStatusTick');
    const wd1A = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const pulse1A = findPendingPulse(ctxA);
    const probes1A = apiA.getProbes();
    const boot1A = probes1A.filter(p => p.source === 'boot')[0];
    const doc1A = probes1A.filter(p => p.source === 'doc')[0];
    const timers1A = apiA.getTimers();
    const reg1A = ctxA.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(timers1A.firstOpenRemountDone === true &&
        timers1A.firstOpenRemountCount === 1 && timers1A.firstOpenRemountAt > 0 &&
        timers1A.lastFullRemountAt > 0 && timers1A.startedAt > 0 &&
        !!tick1A && tick1A.repeat === true && tick1A.id > tick0A.id && !tick1A.cancelled &&
        !!wd1A && wd1A.repeat === true && wd1A.id > wd0A.id && !wd1A.cancelled &&
        !!pulse1A && pulse1A.repeat === true && pulse1A.id > pulse0A.id && !pulse1A.cancelled &&
        ctxA.cancelledTasks.indexOf(tick0A.id) !== -1 && ctxA.cancelledTasks.indexOf(wd0A.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(pulse0A.id) !== -1 && ctxA.cancelledTasks.indexOf(probe0A.id) !== -1 &&
        probes1A.length === 2 && !!boot1A && boot1A.source === 'boot' && boot1A.step === 0 && boot1A.delayMs === 3000 &&
        !!doc1A && doc1A.source === 'doc' && doc1A.step === 0 && doc1A.delayMs === 1200 &&
        !!reg1A && reg1A.tickId === tick1A.id && reg1A.watchdogId === wd1A.id && reg1A.probePulseId === pulse1A.id &&
        Array.isArray(reg1A.probeIds) && reg1A.probeIds.length === 2 &&
        firstLogA.indexOf('[remount] full source=panel-move reason=first-open firstOpen=1 rearmed=0 wasFirstOpenDone=0 resetChains=1 ') !== -1 &&
        firstLogA.indexOf(' result=ok ') !== -1 &&
        firstLogA.indexOf('[bootstrap] first-open-remount gen=') !== -1 &&
        firstLogA.indexOf('[bootstrap] docSwitch gen=') !== -1,
        'RC44 R3 P2-A t=1s openDoc+面板事件同步首次整轮重挂：新 tick/watchdog/pulse + boot/doc 链首，旧 id 全取消，done/count=1: ' +
        JSON.stringify({ old: [tick0A.id, wd0A.id, pulse0A.id, probe0A.id], now: [tick1A && tick1A.id, wd1A && wd1A.id, pulse1A && pulse1A.id, boot1A && boot1A.id, doc1A && doc1A.id], timers: timers1A, probes: probes1A }));
    for (const t of [3000, 5000, 7000]) { ctxA.timeOffsetMs = t; runPendingTick(ctxA); }
    ctxA.timeOffsetMs = 10000;
    const oldTick1A = findPendingTask(ctxA, '__pstQnStatusTick');
    const oldWd1A = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const oldPulse1A = findPendingPulse(ctxA);
    const probesBeforeClearA = apiA.getProbes();
    const oldProbes1A = probesBeforeClearA.map(p => p.id);
    const bootActive1A = probesBeforeClearA.filter(p => p.source === 'boot')[0];
    const docActive1A = probesBeforeClearA.filter(p => p.source === 'doc')[0];
    const pendingBeforeClearA = ctxA.tasks.filter(t => !t.cancelled && !t.executed).length;
    const cancelsBeforeClearA = ctxA.cancelledTasks.length;
    const clearedA = clearAllHostTasks(ctxA);
    check(pendingBeforeClearA === 5 && clearedA === 5 &&
        oldTick1A.id === tick1A.id && oldWd1A.id === wd1A.id && oldPulse1A.id === pulse1A.id &&
        oldProbes1A.length === 2 && !!bootActive1A && !!docActive1A &&
        bootActive1A.id === boot1A.id && docActive1A.step === 0 && docActive1A.delayMs === 1200 &&
        docActive1A.id > doc1A.id &&
        ctxA.cancelledTasks.indexOf(doc1A.id) !== -1 &&
        ctxA.cancelledTasks.length === cancelsBeforeClearA,
        'RC44 R3 P2-A 首次重挂后 ticks t=3/5/7 正常运行（t=3 tick docCheck 替换 doc 链首）；t=10s 宿主播清全部 5 个新任务（tick/watchdog/pulse/boot/doc，不经过 cancelTask）: ' +
        JSON.stringify({ pending: pendingBeforeClearA, cleared: clearedA, oldTick: oldTick1A && oldTick1A.id, oldProbes: oldProbes1A, oldDoc: doc1A && doc1A.id, activeDoc: docActive1A && docActive1A.id }));
    ctxA.timeOffsetMs = 11000;
    const logBeforeRearmA = readLogA().length;
    ctxA.root.onMove();
    const rearmLogA = readLogA().slice(logBeforeRearmA);
    const tick2A = findPendingTask(ctxA, '__pstQnStatusTick');
    const wd2A = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const pulse2A = findPendingPulse(ctxA);
    const probes2A = apiA.getProbes();
    const boot2A = probes2A.filter(p => p.source === 'boot')[0];
    const doc2A = probes2A.filter(p => p.source === 'doc')[0];
    const timers2A = apiA.getTimers();
    const reg2A = ctxA.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!tick2A && tick2A.repeat === true && tick2A.id > tick1A.id && !tick2A.cancelled &&
        !!wd2A && wd2A.repeat === true && wd2A.id > wd1A.id && !wd2A.cancelled &&
        !!pulse2A && pulse2A.repeat === true && pulse2A.id > pulse1A.id && !pulse2A.cancelled &&
        ctxA.cancelledTasks.indexOf(tick1A.id) !== -1 && ctxA.cancelledTasks.indexOf(wd1A.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(pulse1A.id) !== -1 && ctxA.cancelledTasks.indexOf(bootActive1A.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(docActive1A.id) !== -1 && ctxA.badCancelCalls.length === 0 &&
        countActiveMarker(ctxA, '__pstQnStatusTick') === 1 && countActiveMarker(ctxA, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxA, '__pstQnStatusPulse') === 1 &&
        probes2A.length === 2 && !!boot2A && boot2A.source === 'boot' && boot2A.step === 1 && boot2A.delayMs === 5000 &&
        boot2A.id > boot1A.id && !!doc2A && doc2A.source === 'doc' && doc2A.step === 1 && doc2A.delayMs === 1800 &&
        doc2A.id > doc1A.id &&
        timers2A.firstOpenRemountDone === true &&
        timers2A.firstOpenRemountCount === 2 && timers2A.firstOpenRemountAt > timers1A.firstOpenRemountAt &&
        timers2A.lastFullRemountAt > timers1A.lastFullRemountAt && timers2A.gen !== timers1A.gen &&
        !!reg2A && reg2A.tickId === tick2A.id && reg2A.watchdogId === wd2A.id && reg2A.probePulseId === pulse2A.id &&
        reg2A.probeIds.length === 2 && reg2A.probeIds.indexOf(boot2A.id) !== -1 && reg2A.probeIds.indexOf(doc2A.id) !== -1 &&
        fs.existsSync(statusPathA),
        'RC44 R3 P2-A t=10s 清空后 t=11s 单面板事件重新武装并再次整轮重挂（rearmed=1/count=2）：新 tick/watchdog/pulse + boot/doc 链推进，旧 new id 全取消，无重复叠加: ' +
        JSON.stringify({ old: [tick1A.id, wd1A.id, pulse1A.id, boot1A.id, doc1A.id], now: [tick2A && tick2A.id, wd2A && wd2A.id, pulse2A && pulse2A.id, boot2A && boot2A.id, doc2A && doc2A.id], timers: timers2A, probes: probes2A }));
    check(rearmLogA.indexOf('[ensure] reason=move action=full-remount trigger=startup-clear-window') !== -1 &&
        rearmLogA.indexOf('[remount] full source=panel-move reason=startup-clear-window firstOpen=0 rearmed=1 wasFirstOpenDone=1 resetChains=0 ') !== -1 &&
        rearmLogA.indexOf(' result=ok ') !== -1 &&
        rearmLogA.indexOf(' remountCount=2') !== -1 &&
        rearmLogA.indexOf('[remount] target=tick oldId=' + tick1A.id + ' ') !== -1 &&
        rearmLogA.indexOf('[remount] target=watchdog oldId=' + wd1A.id + ' ') !== -1 &&
        rearmLogA.indexOf('[remount] target=probePulse oldId=' + pulse1A.id + ' ') !== -1 &&
        rearmLogA.indexOf('[cancel] why=full-remount-probe id=' + bootActive1A.id + ' ok=1') !== -1 &&
        rearmLogA.indexOf('[cancel] why=full-remount-probe id=' + docActive1A.id + ' ok=1') !== -1 &&
        rearmLogA.indexOf('[bootstrap] first-open-remount gen=') === -1,
        'RC44 R3 P2-A 重新武装重挂日志记录 rearmed=1/wasFirstOpenDone=1/remountCount=2、新旧 id 与旧 probe 取消: ' +
        JSON.stringify(rearmLogA.split('\n').filter(l => /full-remount|remount\] full|target=|remount-probe/.test(l)).slice(0, 12)));
    const tasksAfterRearmA = ctxA.tasks.length;
    const cancelsAfterRearmA = ctxA.cancelledTasks.length;
    const remountAtAfterRearmA = timers2A.lastFullRemountAt;
    ctxA.timeOffsetMs = 12200;
    ctxA.root.onMove();
    check(ctxA.tasks.length === tasksAfterRearmA && ctxA.cancelledTasks.length === cancelsAfterRearmA &&
        apiA.getTimers().lastFullRemountAt === remountAtAfterRearmA &&
        apiA.getTimers().firstOpenRemountCount === 2 && countActiveMarker(ctxA, '__pstQnStatusTick') === 1,
        'RC44 R3 P2-A 再次重挂后 1.2s 内再触面板事件不重复整轮重挂（无循环）');
    ctxA.root.onClose();
    check(ctxA.cancelledTasks.indexOf(tick2A.id) !== -1 && ctxA.cancelledTasks.indexOf(wd2A.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(pulse2A.id) !== -1 && ctxA.cancelledTasks.indexOf(boot2A.id) !== -1 &&
        ctxA.cancelledTasks.indexOf(doc2A.id) !== -1 && ctxA.badCancelCalls.length === 0 &&
        ctxA.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPathA),
        'RC44 R3 P2-A 关闭清理再次重挂的新任务/探针、registry 与状态文件无残留');

    // B) 同一场景，清空后到 t=17s（出启动清理窗口）才来单面板事件：靠 tick-lost 检测重新武装重挂（rearmed=1）
    const envB = makeEnv('ae_rc44_r3_p2_rearm_event17');
    useV3Config(envB);
    const srcDirB = path.join(envB.proj, '03_AE合成工程', '01_主工程文件');
    const aepB = writeBytes(path.join(srcDirB, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempB = path.join(envB.base, 'temp');
    writeBytes(path.join(tempB, 'pst-ae-status-debug.on'), '1');
    const ctxB = createAeContext(envB, null, '未保存合成', { instrument: true });
    const apiB = ctxB.api;
    const statusPathB = path.join(envB.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathB = path.join(tempB, 'pst-ae-status-debug.log');
    const readLogB = () => fs.existsSync(logPathB) ? fs.readFileSync(logPathB, 'utf8') : '';
    ctxB.timeOffsetMs = 1000;
    openDoc(ctxB, aepB, '原场景');
    ctxB.root.onMove();
    const tick1B = findPendingTask(ctxB, '__pstQnStatusTick');
    const wd1B = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const pulse1B = findPendingPulse(ctxB);
    const probes1B = apiB.getProbes();
    const boot1B = probes1B.filter(p => p.source === 'boot')[0];
    const doc1B = probes1B.filter(p => p.source === 'doc')[0];
    const timers1B = apiB.getTimers();
    for (const t of [3000, 5000, 7000]) { ctxB.timeOffsetMs = t; runPendingTick(ctxB); }
    ctxB.timeOffsetMs = 10000;
    const probesBeforeClearB = apiB.getProbes();
    const bootActive1B = probesBeforeClearB.filter(p => p.source === 'boot')[0];
    const docActive1B = probesBeforeClearB.filter(p => p.source === 'doc')[0];
    const pendingBeforeClearB = ctxB.tasks.filter(t => !t.cancelled && !t.executed).length;
    const clearedB = clearAllHostTasks(ctxB);
    check(timers1B.firstOpenRemountDone === true && timers1B.firstOpenRemountCount === 1 &&
        pendingBeforeClearB === 5 && clearedB === 5 &&
        !!tick1B && !!wd1B && !!pulse1B && !!bootActive1B && !!docActive1B &&
        bootActive1B.id === boot1B.id && docActive1B.id > doc1B.id &&
        ctxB.cancelledTasks.indexOf(doc1B.id) !== -1,
        'RC44 R3 P2-B 首次重挂后 t=10s 宿主播清全部 5 个新任务: ' +
        JSON.stringify({ pending: pendingBeforeClearB, cleared: clearedB, probes: probesBeforeClearB }));
    ctxB.timeOffsetMs = 17000;
    const logBeforeRearmB = readLogB().length;
    ctxB.root.onMove();
    const rearmLogB = readLogB().slice(logBeforeRearmB);
    const tick2B = findPendingTask(ctxB, '__pstQnStatusTick');
    const wd2B = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const pulse2B = findPendingPulse(ctxB);
    const probes2B = apiB.getProbes();
    const timers2B = apiB.getTimers();
    check(!!tick2B && tick2B.repeat === true && tick2B.id > tick1B.id && !tick2B.cancelled &&
        !!wd2B && wd2B.repeat === true && wd2B.id > wd1B.id && !wd2B.cancelled &&
        !!pulse2B && pulse2B.repeat === true && pulse2B.id > pulse1B.id && !pulse2B.cancelled &&
        ctxB.cancelledTasks.indexOf(tick1B.id) !== -1 && ctxB.cancelledTasks.indexOf(wd1B.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(pulse1B.id) !== -1 && ctxB.cancelledTasks.indexOf(bootActive1B.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(docActive1B.id) !== -1 && ctxB.badCancelCalls.length === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusTick') === 1 && countActiveMarker(ctxB, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxB, '__pstQnStatusPulse') === 1 &&
        probes2B.length === 2 && probes2B.some(p => p.source === 'boot' && p.step === 1 && p.delayMs === 5000) &&
        probes2B.some(p => p.source === 'doc' && p.step === 1 && p.delayMs === 1800) &&
        timers2B.firstOpenRemountDone === true && timers2B.firstOpenRemountCount === 2 &&
        timers2B.gen !== timers1B.gen && fs.existsSync(statusPathB),
        'RC44 R3 P2-B t=17s 出启动清理窗口后单面板事件按 tick-lost 重新武装整轮重挂（rearmed=1/count=2，新任务与链推进，旧 id 全取消）: ' +
        JSON.stringify({ old: [tick1B.id, wd1B.id, pulse1B.id, boot1B.id, doc1B.id], now: [tick2B && tick2B.id, wd2B && wd2B.id, pulse2B && pulse2B.id], timers: timers2B, probes: probes2B }));
    check(rearmLogB.indexOf('[ensure] reason=move action=full-remount trigger=tick-lost') !== -1 &&
        rearmLogB.indexOf('[remount] full source=panel-move reason=tick-lost firstOpen=0 rearmed=1 wasFirstOpenDone=1 ') !== -1 &&
        rearmLogB.indexOf(' remountCount=2') !== -1 &&
        rearmLogB.indexOf('trigger=startup-clear-window') === -1,
        'RC44 R3 P2-B 重新武装重挂日志记录 trigger=tick-lost / rearmed=1 / remountCount=2: ' +
        JSON.stringify(rearmLogB.split('\n').filter(l => /full-remount|remount\] full/.test(l)).slice(0, 6)));
    ctxB.root.onClose();
    check(apiB.getTimers().firstOpenRemountCount === 0 && apiB.getTimers().firstOpenRemountDone === false &&
        ctxB.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        !fs.existsSync(statusPathB) && ctxB.badCancelCalls.length === 0,
        'RC44 R3 P2-B 关闭清理 registry/状态/计数复位');

    // C) 加固：tick 路径首开延迟重挂脆弱窗口——延迟任务刚调度即被宿主播清，t≈12.5s 面板事件不被陈旧 pending 挡住，按首开整轮重挂恢复全部
    const envC = makeEnv('ae_rc44_r3_p2_deferred_stale');
    useV3Config(envC);
    const srcDirC = path.join(envC.proj, '03_AE合成工程', '01_主工程文件');
    const aepC = writeBytes(path.join(srcDirC, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempC = path.join(envC.base, 'temp');
    writeBytes(path.join(tempC, 'pst-ae-status-debug.on'), '1');
    const ctxC = createAeContext(envC, null, '未保存合成', { instrument: true });
    const apiC = ctxC.api;
    const statusPathC = path.join(envC.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathC = path.join(tempC, 'pst-ae-status-debug.log');
    const readLogC = () => fs.existsSync(logPathC) ? fs.readFileSync(logPathC, 'utf8') : '';
    const tick0C = findPendingTask(ctxC, '__pstQnStatusTick');
    const wd0C = findPendingTask(ctxC, '__pstQnStatusWatchdog');
    const pulse0C = findPendingPulse(ctxC);
    const boot0C = apiC.getProbes().filter(p => p.source === 'boot')[0];
    ctxC.timeOffsetMs = 2000; runPendingTick(ctxC);
    ctxC.timeOffsetMs = 8000; runPendingTick(ctxC);
    ctxC.timeOffsetMs = 9900;
    openDoc(ctxC, aepC, '原场景');
    ctxC.timeOffsetMs = 10000;
    runPendingTick(ctxC);
    const deferredC = findPendingTask(ctxC, '__pstQnStatusRemount');
    const timersMidC = apiC.getTimers();
    check(!!deferredC && deferredC.repeat === false && !deferredC.cancelled &&
        timersMidC.deferredRemountPending === true && timersMidC.deferredRemountId === deferredC.id &&
        timersMidC.deferredRemountPending === true && timersMidC.firstOpenRemountDone === false &&
        timersMidC.tickId === tick0C.id && apiC.getBusy() === false &&
        ctxC.cancelledTasks.length === 0,
        'RC44 R3 P2-C t=10s tick docCheck 首开不取消自身，调度独立延迟 remount 任务并正常结束: ' +
        JSON.stringify({ deferred: deferredC && deferredC.id, timers: timersMidC }));
    const clearedC = clearAllHostTasks(ctxC);
    check(clearedC >= 5 && deferredC.cancelled === true && ctxC.cancelledTasks.length === 0,
        'RC44 R3 P2-C 模拟宿主播清：延迟 remount 任务刚调度即被清掉（不经过 cancelTask）: ' +
        JSON.stringify({ cleared: clearedC, deferredCancelled: deferredC.cancelled }));
    ctxC.timeOffsetMs = 12500;
    const logBeforeEventC = readLogC().length;
    ctxC.root.onMove();
    const eventLogC = readLogC().slice(logBeforeEventC);
    const newTickC = findPendingTask(ctxC, '__pstQnStatusTick');
    const newWdC = findPendingTask(ctxC, '__pstQnStatusWatchdog');
    const newPulseC = findPendingPulse(ctxC);
    const probesC = apiC.getProbes();
    const bootC = probesC.filter(p => p.source === 'boot')[0];
    const docC = probesC.filter(p => p.source === 'doc')[0];
    const timersAfterC = apiC.getTimers();
    const regC = ctxC.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!newTickC && newTickC.repeat === true && newTickC.id > tick0C.id && !newTickC.cancelled &&
        !!newWdC && newWdC.repeat === true && newWdC.id > wd0C.id && !newWdC.cancelled &&
        !!newPulseC && newPulseC.repeat === true && newPulseC.id > pulse0C.id && !newPulseC.cancelled &&
        ctxC.cancelledTasks.indexOf(tick0C.id) !== -1 && ctxC.cancelledTasks.indexOf(wd0C.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(pulse0C.id) !== -1 && ctxC.cancelledTasks.indexOf(deferredC.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(boot0C.id) !== -1 && ctxC.badCancelCalls.length === 0 &&
        countActiveMarker(ctxC, '__pstQnStatusTick') === 1 && countActiveMarker(ctxC, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxC, '__pstQnStatusPulse') === 1 &&
        probesC.length === 2 && !!bootC && bootC.source === 'boot' && bootC.step === 0 && bootC.delayMs === 3000 &&
        !!docC && docC.source === 'doc' && docC.step === 0 && docC.delayMs === 1200 &&
        timersAfterC.firstOpenRemountDone === true &&
        timersAfterC.firstOpenRemountCount === 1 && timersAfterC.deferredRemountPending === false &&
        timersAfterC.deferredRemountId === 0 && timersAfterC.gen !== timersMidC.gen &&
        !!regC && regC.tickId === newTickC.id && regC.watchdogId === newWdC.id && regC.probePulseId === newPulseC.id &&
        regC.probeIds.length === 2 && regC.remountId === 0 &&
        fs.existsSync(statusPathC),
        'RC44 R3 P2-C 陈旧延迟 pending 不阻塞面板事件：t=12.5s 启动窗口内按首开整轮重挂恢复 tick/watchdog/pulse/boot+doc，旧任务/延迟 id 全取消: ' +
        JSON.stringify({ old: [tick0C.id, wd0C.id, pulse0C.id, deferredC.id, boot0C.id], now: [newTickC && newTickC.id, newWdC && newWdC.id, newPulseC && newPulseC.id, bootC && bootC.id, docC && docC.id], timers: timersAfterC, probes: probesC }));
    check(eventLogC.indexOf('[remount] deferred-stale source=panel-move reason=first-open ') !== -1 &&
        eventLogC.indexOf('tickBusy=0') !== -1 &&
        eventLogC.indexOf('[remount] full source=deferred-stale-panel-move reason=first-open firstOpen=1 rearmed=0 ') !== -1 &&
        eventLogC.indexOf(' result=ok ') !== -1 &&
        eventLogC.indexOf('[bootstrap] first-open-remount gen=') !== -1 &&
        eventLogC.indexOf('[cancel] why=full-remount-deferred id=' + deferredC.id + ' ok=1') !== -1 &&
        eventLogC.indexOf('[bootstrap] docSwitch gen=') !== -1,
        'RC44 R3 P2-C 日志记录 deferred-stale 清理、首开整轮重挂来源/结果、旧延迟任务取消与 docSwitch: ' +
        JSON.stringify(eventLogC.split('\n').filter(l => /deferred-stale|first-open-remount|full-remount-deferred|docSwitch/.test(l)).slice(0, 10)));
    ctxC.root.onClose();
    check([newTickC.id, newWdC.id, newPulseC.id, bootC.id, docC.id].every(id => ctxC.cancelledTasks.indexOf(id) !== -1) &&
        ctxC.badCancelCalls.length === 0 && ctxC.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        !fs.existsSync(statusPathC),
        'RC44 R3 P2-C 关闭清理新任务/探针、registry 与状态文件无残留');
}

// ============================================================================
// RC44 review3 P3-1: prune 移除的 probe 数字 id 记录待取消列表，stop/restart 时统一 cancelTask
// ============================================================================
function testAeRc44Review3P3PrunedProbeCancelOnStopAndRestart() {
    // A) stop：t=10s tick prune 过期 boot 记录（不立刻 cancel）→ close 时按 stop-probe-pruned 取消旧 id + 当前 probe
    const envA = makeEnv('ae_rc44_r3_p3_prune_stop');
    useV3Config(envA);
    const srcDirA = path.join(envA.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDirA, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempA = path.join(envA.base, 'temp');
    writeBytes(path.join(tempA, 'pst-ae-status-debug.on'), '1');
    const ctxA = createAeContext(envA, aepA, '原场景', { instrument: true });
    const apiA = ctxA.api;
    const statusPathA = path.join(envA.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathA = path.join(tempA, 'pst-ae-status-debug.log');
    const readLogA = () => fs.existsSync(logPathA) ? fs.readFileSync(logPathA, 'utf8') : '';
    const boot0A = findPendingProbe(ctxA, 'boot-');
    const rec0A = apiA.getProbes()[0];
    ctxA.timeOffsetMs = 10000;
    runPendingTick(ctxA);
    const newProbeA = apiA.getProbes().filter(p => p.source === 'boot')[0];
    const timersA = apiA.getTimers();
    check(!!boot0A && !!rec0A && rec0A.id === boot0A.id && rec0A.step === 0 && rec0A.delayMs === 3000 &&
        !!newProbeA && newProbeA.id !== boot0A.id && newProbeA.step === 1 && newProbeA.delayMs === 5000 &&
        apiA.getProbes().length === 1 &&
        Array.isArray(timersA.prunedProbeIds) && timersA.prunedProbeIds.length === 1 &&
        timersA.prunedProbeIds[0] === boot0A.id &&
        ctxA.cancelledTasks.indexOf(boot0A.id) === -1 && boot0A.cancelled === false &&
        ctxA.cancelledTasks.length === 0 &&
        /\[probe\] missed tag=\S+ id=/.test(readLogA()) &&
        readLogA().indexOf('id=' + boot0A.id + ' source=boot step=0 ') !== -1,
        'RC44 R3 P3-1A t=10s tick prune 过期 boot probe：记录移出待触发列表并记入 prunedProbeIds，prune 当下不 cancelTask（任务对象仍未取消），链推进新 boot probe: ' +
        JSON.stringify({ oldId: boot0A && boot0A.id, newProbe: newProbeA, pruned: timersA.prunedProbeIds, cancels: ctxA.cancelledTasks }));
    ctxA.root.onClose();
    const logAfterStopA = readLogA();
    check(ctxA.cancelledTasks.indexOf(boot0A.id) !== -1 && boot0A.cancelled === true &&
        ctxA.cancelledTasks.indexOf(newProbeA.id) !== -1 &&
        logAfterStopA.indexOf('[cancel] why=stop-probe-pruned id=' + boot0A.id + ' ok=1') !== -1 &&
        logAfterStopA.indexOf('[cancel] why=stop-probe id=' + newProbeA.id + ' ok=1') !== -1 &&
        apiA.getTimers().prunedProbeIds.length === 0 && ctxA.badCancelCalls.length === 0 &&
        ctxA.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPathA),
        'RC44 R3 P3-1A 关闭 stop 时按记录的数字 id 取消已 prune 旧 probe（stop-probe-pruned）与当前 probe，清空待取消列表/registry/状态: ' +
        JSON.stringify({ cancels: ctxA.cancelledTasks, log: logAfterStopA.split('\n').filter(l => /stop-probe/.test(l)).slice(-4) }));

    // B) restart：t=10s tick prune 旧记录 → 重新 startEngineeringStatus 时取消旧会话残留（含已 prune id）
    const envB = makeEnv('ae_rc44_r3_p3_prune_restart');
    useV3Config(envB);
    const srcDirB = path.join(envB.proj, '03_AE合成工程', '01_主工程文件');
    const aepB = writeBytes(path.join(srcDirB, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempB = path.join(envB.base, 'temp');
    writeBytes(path.join(tempB, 'pst-ae-status-debug.on'), '1');
    const ctxB = createAeContext(envB, aepB, '原场景', { instrument: true });
    const apiB = ctxB.api;
    const statusPathB = path.join(envB.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathB = path.join(tempB, 'pst-ae-status-debug.log');
    const readLogB = () => fs.existsSync(logPathB) ? fs.readFileSync(logPathB, 'utf8') : '';
    const boot0B = findPendingProbe(ctxB, 'boot-');
    const rec0B = apiB.getProbes()[0];
    ctxB.timeOffsetMs = 10000;
    runPendingTick(ctxB);
    const oldTickB = findPendingTask(ctxB, '__pstQnStatusTick');
    const oldWdB = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const oldPulseB = findPendingPulse(ctxB);
    const oldProbeB = apiB.getProbes().filter(p => p.source === 'boot')[0];
    check(!!boot0B && rec0B.id === boot0B.id && !!oldProbeB && oldProbeB.id !== boot0B.id &&
        apiB.getTimers().prunedProbeIds.length === 1 && apiB.getTimers().prunedProbeIds[0] === boot0B.id &&
        ctxB.cancelledTasks.indexOf(boot0B.id) === -1 && oldProbeB.step === 1 && oldProbeB.delayMs === 5000,
        'RC44 R3 P3-1B t=10s tick prune 旧 boot probe 并推进 step1，旧 id 记入 prunedProbeIds 未取消: ' +
        JSON.stringify({ oldId: boot0B.id, oldProbe: oldProbeB, pruned: apiB.getTimers().prunedProbeIds }));
    const logBeforeRestartB = readLogB().length;
    apiB.startEngineeringStatus();
    const restartLogB = readLogB().slice(logBeforeRestartB);
    const newTickB = findPendingTask(ctxB, '__pstQnStatusTick');
    const newWdB = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const newPulseB = findPendingPulse(ctxB);
    const newBootB = findPendingProbe(ctxB, 'boot-');
    const newTimersB = apiB.getTimers();
    const regB = ctxB.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(ctxB.cancelledTasks.indexOf(boot0B.id) !== -1 && boot0B.cancelled === true &&
        ctxB.cancelledTasks.indexOf(oldProbeB.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(oldTickB.id) !== -1 && ctxB.cancelledTasks.indexOf(oldWdB.id) !== -1 &&
        restartLogB.indexOf('[cancel] why=restart-probe-pruned id=' + boot0B.id + ' ok=1') !== -1 &&
        restartLogB.indexOf('[cancel] why=restart-probe id=' + oldProbeB.id + ' ok=1') !== -1 &&
        !!newTickB && newTickB.repeat === true && newTickB.id > oldTickB.id && !newTickB.cancelled &&
        !!newWdB && newWdB.repeat === true && newWdB.id > oldWdB.id && !newWdB.cancelled &&
        !!newPulseB && newPulseB.repeat === true && newPulseB.id > (oldPulseB ? oldPulseB.id : 0) && !newPulseB.cancelled &&
        !!newBootB && newBootB.delayMs === 3000 && newBootB.id > oldProbeB.id &&
        newTimersB.prunedProbeIds.length === 0 && newTimersB.firstOpenRemountDone === false &&
        newTimersB.firstOpenRemountCount === 0 && newTimersB.startedAt > 0 &&
        !!regB && regB.tickId === newTickB.id && regB.watchdogId === newWdB.id && regB.probePulseId === newPulseB.id &&
        Array.isArray(regB.probeIds) && regB.probeIds.length === 1 && regB.probeIds[0] === newBootB.id &&
        regB.prunedProbeIds.length === 0 && ctxB.badCancelCalls.length === 0 &&
        fs.existsSync(statusPathB),
        'RC44 R3 P3-1B startEngineeringStatus 重启时取消旧会话已 prune probe（restart-probe-pruned）与当前 probe，新会话任务/registry 全量重建: ' +
        JSON.stringify({ pruned: boot0B.id, oldProbe: oldProbeB.id, cancels: ctxB.cancelledTasks.slice(0, 8), newTimers: newTimersB, reg: regB }));
    const pendingNewIdsB = [newTickB.id, newWdB.id, newPulseB.id, newBootB.id];
    ctxB.root.onClose();
    check(pendingNewIdsB.every(id => ctxB.cancelledTasks.indexOf(id) !== -1) &&
        ctxB.badCancelCalls.length === 0 && ctxB.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        !fs.existsSync(statusPathB),
        'RC44 R3 P3-1B 重启后的新会话关闭清理无残留');
}

// ============================================================================
// RC44 review3 P3-2: refreshState 首开重挂后与 docCheck 对齐，补挂 doc 短延迟 probe 链
// ============================================================================
function testAeRc44Review3P3RefreshStateFirstOpenDocSwitch() {
    const env = makeEnv('ae_rc44_r3_p3_refresh_doc');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, null, '未保存合成', { instrument: true });
    const api = ctx.api;
    check(typeof ctx.ui.btnRefresh.onClick === 'function', 'RC44 R3 P3-2 刷新按钮需绑定 onClick（refreshState 路径回归）');
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const oldTick = findPendingTask(ctx, '__pstQnStatusTick');
    const oldWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const oldPulse = findPendingPulse(ctx);
    const oldBoot = api.getProbes().filter(p => p.source === 'boot')[0];
    check(api.getTimers().firstOpenRemountDone === false && !!oldTick && !!oldWd && !!oldPulse && !!oldBoot,
        'RC44 R3 P3-2 未保存启动基线：首开未发生，tick/watchdog/pulse/boot 已挂');
    ctx.timeOffsetMs = 1000;
    openDoc(ctx, aep, '原场景');
    const logBeforeRefresh = readLog().length;
    ctx.ui.btnRefresh.onClick(); // refreshState 路径（非 tick）检测到 未保存→已保存
    const refreshLog = readLog().slice(logBeforeRefresh);
    const newTick = findPendingTask(ctx, '__pstQnStatusTick');
    const newWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const newPulse = findPendingPulse(ctx);
    const probes = api.getProbes();
    const boot = probes.filter(p => p.source === 'boot')[0];
    const doc = probes.filter(p => p.source === 'doc')[0];
    const timers = api.getTimers();
    const reg = ctx.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(timers.firstOpenRemountDone === true &&
        timers.firstOpenRemountCount === 1 && timers.firstOpenRemountAt > 0 &&
        !!newTick && newTick.repeat === true && newTick.id > oldTick.id && !newTick.cancelled &&
        !!newWd && newWd.repeat === true && newWd.id > oldWd.id && !newWd.cancelled &&
        !!newPulse && newPulse.repeat === true && newPulse.id > oldPulse.id && !newPulse.cancelled &&
        ctx.cancelledTasks.indexOf(oldTick.id) !== -1 && ctx.cancelledTasks.indexOf(oldWd.id) !== -1 &&
        ctx.cancelledTasks.indexOf(oldPulse.id) !== -1 && ctx.cancelledTasks.indexOf(oldBoot.id) !== -1 &&
        probes.length === 2 && !!boot && boot.source === 'boot' && boot.step === 0 && boot.delayMs === 3000 &&
        boot.id !== oldBoot.id && !!doc && doc.source === 'doc' && doc.step === 0 && doc.delayMs === 1200 &&
        doc.id > 0 && timers.probeCount === 2 && timers.chainDocNextIdx === 1 &&
        countActiveMarker(ctx, '__pstQnStatusTick') === 1 && countActiveMarker(ctx, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctx, '__pstQnStatusPulse') === 1 && ctx.badCancelCalls.length === 0 &&
        !!reg && reg.tickId === newTick.id && reg.watchdogId === newWd.id && reg.probePulseId === newPulse.id &&
        Array.isArray(reg.probeIds) && reg.probeIds.length === 2 &&
        reg.probeIds.indexOf(boot.id) !== -1 && reg.probeIds.indexOf(doc.id) !== -1 &&
        fs.existsSync(statusPath),
        'RC44 R3 P3-2 refreshState 首开重挂后对齐 docCheck：除 boot 链首外补挂 doc 短延迟 probe（1.2s），registry 含两个 probeIds: ' +
        JSON.stringify({ old: [oldTick.id, oldWd.id, oldPulse.id, oldBoot.id], now: [newTick && newTick.id, newWd && newWd.id, newPulse && newPulse.id, boot && boot.id, doc && doc.id], probes, timers }));
    check(refreshLog.indexOf('[remount] full source=refreshState reason=first-open firstOpen=1 rearmed=0 ') !== -1 &&
        refreshLog.indexOf(' result=ok ') !== -1 &&
        refreshLog.indexOf('[bootstrap] first-open-remount gen=') !== -1 &&
        refreshLog.indexOf('source=refreshState reason=first-open') !== -1 &&
        refreshLog.indexOf('[bootstrap] docSwitch gen=') !== -1 &&
        refreshLog.indexOf('scheduledProbes=1') !== -1 &&
        refreshLog.indexOf('[bootstrap] docSwitch gen=' + timers.gen + ' ') !== -1,
        'RC44 R3 P3-2 日志记录 refreshState 首次整轮重挂来源/结果及随后 docSwitch 补挂 doc 短链（同新 gen）: ' +
        JSON.stringify(refreshLog.split('\n').filter(l => /first-open-remount|remount\] full|docSwitch/.test(l)).slice(0, 8)));
    ctx.root.onClose();
    check(ctx.cancelledTasks.indexOf(newTick.id) !== -1 && ctx.cancelledTasks.indexOf(newWd.id) !== -1 &&
        ctx.cancelledTasks.indexOf(newPulse.id) !== -1 && ctx.cancelledTasks.indexOf(boot.id) !== -1 &&
        ctx.cancelledTasks.indexOf(doc.id) !== -1 && ctx.badCancelCalls.length === 0 &&
        ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPath),
        'RC44 R3 P3-2 refreshState 首开场景关闭清理新任务/boot+doc probe 无残留');
}

// ============================================================================
// RC44 review3 P3-3: 首次打开重挂成功挂上 pulse repeat 时清除此前 repeat 不可用退避（否则下一次失联被旧 RetryAt 挡住）
// ============================================================================
function testAeRc44Review3P3FirstOpenClearsPulseBackoff() {
    const env = makeEnv('ae_rc44_r3_p3_pulse_backoff_clear');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, null, '未保存合成', { instrument: true, scheduleRepeatFail: true });
    const api = ctx.api;
    check(typeof ctx.root.onMove === 'function', 'RC44 R3 P3-3 面板需绑定 onMove 事件（首开清除退避回归）');
    const statusPath = path.join(env.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const timers0 = api.getTimers();
    const oldTick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const oldWd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const boot0 = api.getProbes().filter(p => p.source === 'boot')[0];
    check(timers0.probePulseIsRepeat === false && timers0.probePulseFailCount === 1 &&
        timers0.probePulseRetryAt > 0 && timers0.probePulseLastFailAt > 0 &&
        !findPendingPulse(ctx) && !!oldTick0 && !!oldWd0 && !!boot0,
        'RC44 R3 P3-3 初始 repeat 不可用宿主：pulse 挂载失败进入 60s 退避（failCount=1/retryAt>0），tick/watchdog 走一次性兜底: ' +
        JSON.stringify({ timers0, oldTick0: oldTick0 && oldTick0.id, boot0 }));
    // 宿主恢复支持 repeat：t=1s 首次打开工程 + 面板事件 → 首开整轮重挂成功挂上 pulse repeat
    ctx.scheduleRepeatFail = false;
    ctx.timeOffsetMs = 1000;
    openDoc(ctx, aep, '原场景');
    const logBeforeOpen = readLog().length;
    ctx.root.onMove();
    const openLog = readLog().slice(logBeforeOpen);
    const timers1 = api.getTimers();
    const pulse1 = findPendingPulse(ctx);
    const tick1 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd1 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    check(timers1.firstOpenRemountDone === true && timers1.firstOpenRemountCount === 1 &&
        timers1.probePulseIsRepeat === true && !!pulse1 && pulse1.repeat === true && !pulse1.cancelled &&
        typeof pulse1.id === 'number' && pulse1.id > 0 &&
        timers1.probePulseId === pulse1.id &&
        timers1.probePulseRetryAt === 0 && timers1.probePulseFailCount === 0 && timers1.probePulseLastFailAt === 0 &&
        timers1.probePulseRetryMs > 0 &&
        !!tick1 && tick1.repeat === true && !!wd1 && wd1.repeat === true &&
        ctx.cancelledTasks.indexOf(oldTick0.id) !== -1 && ctx.cancelledTasks.indexOf(oldWd0.id) !== -1 &&
        ctx.cancelledTasks.indexOf(boot0.id) !== -1 && ctx.badCancelCalls.length === 0 &&
        openLog.indexOf('[remount] full source=panel-move reason=first-open firstOpen=1 rearmed=0 ') !== -1 &&
        openLog.indexOf(' result=ok ') !== -1 &&
        openLog.indexOf('[remount] target=probePulse oldId=0 newId=' + pulse1.id + ' ok=1 ') !== -1 &&
        fs.existsSync(statusPath),
        'RC44 R3 P3-3 首开重挂成功挂上 pulse repeat 时清零旧退避字段（retryAt/lastFailAt/failCount=0），旧一次性 tick/watchdog/boot 取消: ' +
        JSON.stringify({ pulse1: pulse1 && pulse1.id, timers1, cancels: ctx.cancelledTasks }));
    // t=2s 正常 tick 更新状态（docCheck 对齐文件键、刷新 lastTickAt），随后宿主静默丢弃 pulse repeat
    ctx.timeOffsetMs = 2000;
    runPendingTick(ctx);
    const pulseAfterTick = findPendingPulse(ctx);
    check(!!pulseAfterTick && pulseAfterTick.id === pulse1.id && !pulseAfterTick.cancelled &&
        api.getTimers().probePulseRetryAt === 0 && api.getTimers().probePulseFailCount === 0,
        'RC44 R3 P3-3 t=2s 正常 tick 不重挂/不清退避，pulse repeat 保持待触发');
    dropTaskSilently(pulseAfterTick);
    // t=37s（自 t=1s 起 36s > 35s stale；且 < 旧起点退避 60s）：tick 巡检应立刻补挂新 pulse，不被旧 RetryAt 挡住
    ctx.timeOffsetMs = 37000;
    const logBeforeRelost = readLog().length;
    runPendingTick(ctx);
    const relostLog = readLog().slice(logBeforeRelost);
    const pulse2 = findPendingPulse(ctx);
    const timers2 = api.getTimers();
    const relostDbg = {
        hasPulse2: !!pulse2, pulse2Repeat: pulse2 && pulse2.repeat, pulse2Cancelled: pulse2 && pulse2.cancelled,
        pulse2Id: pulse2 && pulse2.id, pulse1Id: pulse1.id, timersPulseId: timers2.probePulseId,
        retryAt: timers2.probePulseRetryAt, failCount: timers2.probePulseFailCount,
        lastFailAt: timers2.probePulseLastFailAt, lastPulseAtNow: timers2.lastPulseAt,
        lastPulseAtBefore: timers1.lastPulseAt,
        pulse1Canceled: ctx.cancelledTasks.indexOf(pulse1.id) !== -1,
        activePulseMarkers: countActiveMarker(ctx, '__pstQnStatusPulse'),
        logHasTarget: relostLog.indexOf('[remount] target=probePulse oldId=' + pulse1.id + ' newId=' + (pulse2 ? pulse2.id : -1) + ' ok=1 ') !== -1,
        badCancel: ctx.badCancelCalls.length
    };
    check(!!pulse2 && pulse2.repeat === true && !pulse2.cancelled && pulse2.id > pulse1.id &&
        timers2.probePulseId === pulse2.id && timers2.probePulseIsRepeat === true &&
        timers2.probePulseRetryAt === 0 && timers2.probePulseFailCount === 0 && timers2.probePulseLastFailAt === 0 &&
        timers2.lastPulseAt > timers1.lastPulseAt &&
        ctx.cancelledTasks.indexOf(pulse1.id) !== -1 &&
        countActiveMarker(ctx, '__pstQnStatusPulse') === 1 &&
        relostLog.indexOf('[remount] target=probePulse oldId=' + pulse1.id + ' newId=' + pulse2.id + ' ok=1 ') !== -1 &&
        ctx.badCancelCalls.length === 0,
        'RC44 R3 P3-3 首开清除退避后，pulse 再次被丢弃在 36s（旧 RetryAt=60s 之前）由 tick 巡检立即补挂新 pulse repeat，旧 id 取消且无重复: ' +
        JSON.stringify({ pulse1: pulse1.id, pulse2: pulse2 && pulse2.id, timers2, relostDbg, log: relostLog.split('\n').filter(l => /restore-probe-pulse|target=probePulse|schedule.*probePulse/.test(l)).slice(-6) }));
    const tick2 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd2 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pendingIds = [tick2.id, wd2.id, pulse2.id].concat(api.getProbes().map(p => p.id));
    ctx.root.onClose();
    check(pendingIds.every(id => ctx.cancelledTasks.indexOf(id) !== -1) &&
        ctx.badCancelCalls.length === 0 && ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        !fs.existsSync(statusPath),
        'RC44 R3 P3-3 关闭清理新 tick/watchdog/pulse 与探针无残留');
}

// ============================================================================
// Runner
// ============================================================================
// ============================================================================
// RC44 review4 P2: tick 抖动不误整轮重挂 + 早到事件短延迟复核 + deferred 早到复核
// ============================================================================
function testAeRc44Review4P2TickJitterAndRecheck() {
    // A) P2-1：健康会话到 70s（boot 完成、tail 在途、3 repeat 存活），tick 延迟 1/2/3/3.5/4s 面板事件不整轮重挂/不取消存活任务
    const envA = makeEnv('ae_rc44_r4_tick_jitter');
    useV3Config(envA);
    const srcDirA = path.join(envA.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDirA, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempA = path.join(envA.base, 'temp');
    writeBytes(path.join(tempA, 'pst-ae-status-debug.on'), '1');
    const ctxA = createAeContext(envA, aepA, '原场景', { instrument: true });
    const apiA = ctxA.api;
    const logPathA = path.join(tempA, 'pst-ae-status-debug.log');
    const readLogA = () => fs.existsSync(logPathA) ? fs.readFileSync(logPathA, 'utf8') : '';
    const tick0A = findPendingTask(ctxA, '__pstQnStatusTick');
    const wd0A = findPendingTask(ctxA, '__pstQnStatusWatchdog');
    const pulse0A = findPendingPulse(ctxA);
    runHealthyTo(ctxA, 70000);
    const tailA = findPendingProbe(ctxA, 'tail-');
    const genA0 = apiA.getTimers().gen;
    check(!!tick0A && !!wd0A && !!pulse0A && !!tailA &&
        apiA.getTimers().bootProbeDone === true && apiA.getTimers().chainBootNextIdx === -1 &&
        apiA.getTimers().probeCount === 1 && !tick0A.cancelled && !wd0A.cancelled && !pulse0A.cancelled &&
        ctxA.cancelledTasks.length === 0 && apiA.getTimers().firstOpenRemountCount === 0,
        'RC44 R4 P2-1 健康会话到 70s：boot 阶梯完成、tail 在途、tick/watchdog/pulse 三路存活且无重挂/取消: ' +
        JSON.stringify({ timers: apiA.getTimers(), tail: tailA && { id: tailA.id, delayMs: tailA.delayMs } }));

    ctxA.timeOffsetMs = 71000;
    ctxA.root.onMove(); // tickAge=1s
    const rcA1 = findPendingTask(ctxA, '__pstQnStatusRecheck');
    const tm71 = apiA.getTimers();
    const reg71 = ctxA.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!rcA1 && rcA1.repeat === false && rcA1.delayMs >= 300 && rcA1.delayMs <= 1300 &&
        tm71.recheckPending === true && tm71.recheckId === rcA1.id && tm71.recheckDeferred === false &&
        !!reg71 && reg71.recheckId === rcA1.id && tm71.gen === genA0 &&
        ctxA.cancelledTasks.length === 0 && apiA.getTimers().lastFullRemountAt === apiA.getTimers().startedAt &&
        countActiveMarker(ctxA, '__pstQnStatusTick') === 1 &&
        countActiveMarker(ctxA, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxA, '__pstQnStatusPulse') === 1 &&
        readLogA().indexOf('[remount] full ') === -1 && readLogA().indexOf('[cancel]') === -1,
        'RC44 R4 P2-1 健康 tick 延迟 1s 单面板事件只安排短延迟复核（带 gen/令牌/registry），不整轮重挂/不取消存活任务: ' +
        JSON.stringify({ recheck: rcA1 && { id: rcA1.id, delayMs: rcA1.delayMs }, timers: tm71, cancels: ctxA.cancelledTasks }));

    ctxA.timeOffsetMs = 72000;
    ctxA.root.onMove(); // tickAge=2s
    ctxA.timeOffsetMs = 73000;
    ctxA.root.onMove(); // tickAge=3s
    const rcStillA = findPendingTask(ctxA, '__pstQnStatusRecheck');
    check(!!rcStillA && rcStillA.id === rcA1.id && apiA.getTimers().gen === genA0 &&
        ctxA.cancelledTasks.length === 0 &&
        countActiveMarker(ctxA, '__pstQnStatusTick') === 1 &&
        countActiveMarker(ctxA, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxA, '__pstQnStatusPulse') === 1 &&
        readLogA().indexOf('[remount] full ') === -1,
        'RC44 R4 P2-1 健康 tick 延迟 1~3s 面板事件均不误重挂、不复用重复复核任务、不取消存活任务: ' +
        JSON.stringify({ recheck: rcStillA && rcStillA.id, first: rcA1.id, cancels: ctxA.cancelledTasks }));

    ctxA.timeOffsetMs = 73500;
    ctxA.root.onMove(); // tickAge=3.5s（AE 忙/渲染/拖动面板致定时器饥饿）
    check(apiA.getTimers().gen === genA0 && ctxA.cancelledTasks.length === 0 &&
        tick0A.cancelled === false && wd0A.cancelled === false && pulse0A.cancelled === false &&
        ctxA.tasks.filter(t => t.code.indexOf('__pstQnStatusTick') !== -1 && !t.cancelled && t.repeat === true).length === 1 &&
        readLogA().indexOf('action=full-remount') === -1 && readLogA().indexOf('[remount] full ') === -1,
        'RC44 R4 P2-1 健康 tick 延迟 3.5s 单 onMove 不触发整轮重挂/不取消存活 tick/watchdog/pulse: ' +
        JSON.stringify({ gen: apiA.getTimers().gen, cancels: ctxA.cancelledTasks, log: readLogA().split('\n').filter(l => /full-remount|remount\] full|cancel/.test(l)).slice(-5) }));

    // 延迟 tick 恢复运行后复核发现 tick 已推进 → 健康结束，不重挂
    runPendingTick(ctxA); // 延迟的 tick 在 t=73.5s 命中，lastTickAt 推进
    const rcA1Run = rcStillA || rcA1;
    ctxA.timeOffsetMs = 73500 + rcA1Run.delayMs;
    runScheduledTask(ctxA, rcA1Run);
    check(apiA.getTimers().gen === genA0 && ctxA.cancelledTasks.length === 0 &&
        apiA.getTimers().recheckPending === false &&
        readLogA().indexOf('tick-advanced') !== -1 && readLogA().indexOf('[remount] full ') === -1,
        'RC44 R4 P2-1 延迟 tick 恢复后短复核确认 tick 已推进：健康结束不误重挂: ' +
        JSON.stringify({ log: readLogA().split('\n').filter(l => /recheck|remount\] full/.test(l)).slice(-5) }));

    // 再模拟 tick 延迟 4s（期间 watchdog 正常触发，tickAge=4s）→ 仍不整轮重挂
    ctxA.timeOffsetMs = 75000;
    runPendingWatchdog(ctxA);
    ctxA.timeOffsetMs = 77500;
    ctxA.root.onMove(); // 距上次 tick 4s；watchdog 健康新鲜
    const rcA2 = findPendingTask(ctxA, '__pstQnStatusRecheck');
    check(!!rcA2 && apiA.getTimers().gen === genA0 && ctxA.cancelledTasks.length === 0 &&
        tick0A.cancelled === false && wd0A.cancelled === false && pulse0A.cancelled === false &&
        countActiveMarker(ctxA, '__pstQnStatusTick') === 1 &&
        readLogA().indexOf('[remount] full ') === -1,
        'RC44 R4 P2-1 健康 tick 延迟 4s 且 watchdog 正常：单 onMove 仍不整轮重挂/不取消存活任务: ' +
        JSON.stringify({ recheck: rcA2 && rcA2.id, cancels: ctxA.cancelledTasks }));
    runPendingTick(ctxA); // 延迟的 tick 命中
    ctxA.timeOffsetMs = 77500 + rcA2.delayMs;
    runScheduledTask(ctxA, rcA2);
    check(apiA.getTimers().gen === genA0 && ctxA.cancelledTasks.length === 0 &&
        apiA.getTimers().recheckPending === false &&
        readLogA().indexOf('[remount] full ') === -1,
        'RC44 R4 P2-1 tick 延迟 4s 恢复后复核不误重挂且不取消存活任务: ' +
        JSON.stringify({ cancels: ctxA.cancelledTasks }));
    ctxA.root.onClose();
    check(ctxA.sandbox.$.global.__pstQnStatusTimerRegistry === null && ctxA.badCancelCalls.length === 0,
        'RC44 R4 P2-1 关闭清理 registry 正常');

    // B) P2-2：健康到 30s，宿主清空全部 4 个任务；t=31s（tickAge=1s）单 onMove 安排短复核，
    //    后续复核链在 tick 确实未恢复且 watchdog 也过期时确认整轮失联并恢复全部任务
    const envB = makeEnv('ae_rc44_r4_early_clear_recheck');
    useV3Config(envB);
    const srcDirB = path.join(envB.proj, '03_AE合成工程', '01_主工程文件');
    const aepB = writeBytes(path.join(srcDirB, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempB = path.join(envB.base, 'temp');
    writeBytes(path.join(tempB, 'pst-ae-status-debug.on'), '1');
    const ctxB = createAeContext(envB, aepB, '原场景', { instrument: true });
    const apiB = ctxB.api;
    const statusPathB = path.join(envB.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathB = path.join(tempB, 'pst-ae-status-debug.log');
    const readLogB = () => fs.existsSync(logPathB) ? fs.readFileSync(logPathB, 'utf8') : '';
    const tick0B = findPendingTask(ctxB, '__pstQnStatusTick');
    const wd0B = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const pulse0B = findPendingPulse(ctxB);
    runHealthyTo(ctxB, 30000);
    const genB0 = apiB.getTimers().gen;
    const bootPendingB = findPendingProbe(ctxB, 'boot-');
    const clearedB = clearAllHostTasks(ctxB);
    check(clearedB === 4 && ctxB.cancelledTasks.length === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusTick') === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusWatchdog') === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusPulse') === 0 &&
        !!tick0B && !!wd0B && !!pulse0B && !!bootPendingB,
        'RC44 R4 P2-2 健康到 30s 后宿主静默清空全部 4 个任务（tick/watchdog/pulse/boot pending，不经 cancel）: ' +
        JSON.stringify({ cleared: clearedB, boot: bootPendingB && bootPendingB.id }));
    ctxB.timeOffsetMs = 31000;
    const logEventStartB = readLogB().length;
    ctxB.root.onMove();
    const eventLogB = readLogB().slice(logEventStartB);
    const rcB1 = findPendingTask(ctxB, '__pstQnStatusRecheck');
    const tmB1 = apiB.getTimers();
    const regB1 = ctxB.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!rcB1 && rcB1.repeat === false && rcB1.delayMs >= 300 && rcB1.delayMs <= 1300 &&
        tmB1.recheckPending === true && tmB1.recheckId === rcB1.id && tmB1.gen === genB0 &&
        !!regB1 && regB1.recheckId === rcB1.id && ctxB.cancelledTasks.length === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusTick') === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusWatchdog') === 0 &&
        countActiveMarker(ctxB, '__pstQnStatusPulse') === 0 &&
        eventLogB.indexOf('[ensure] reason=move action=none') !== -1 &&
        eventLogB.indexOf('[recheck] scheduled ') !== -1 &&
        eventLogB.indexOf('[remount] full ') === -1,
        'RC44 R4 P2-2 清空后 tickAge=1s 单 onMove 不再空转：安排短延迟独立复核（短延迟 0.3~1.3s，带 gen/令牌/registry），不立即误整轮重挂: ' +
        JSON.stringify({ recheck: rcB1 && { id: rcB1.id, delayMs: rcB1.delayMs }, timers: tmB1, log: eventLogB.split('\n').filter(l => /ensure|recheck/.test(l)).slice(0, 5) }));
    // 跑完整短复核链（每次按复核任务自身短延迟推进）；最后 watchdog 旁证过期 → 确认失联整轮恢复全部
    const logChainStartB = readLogB().length;
    let checksB = 0;
    let firstCheckDelay = rcB1.delayMs;
    let sumDelayB = 0;
    while (checksB < 30) {
        const rt = findPendingTask(ctxB, '__pstQnStatusRecheck');
        if (!rt) break;
        ctxB.timeOffsetMs += rt.delayMs;
        sumDelayB += rt.delayMs;
        runScheduledTask(ctxB, rt);
        checksB += 1;
        if (apiB.getTimers().gen !== genB0) break;
    }
    const chainLogB = readLogB().slice(logChainStartB);
    const newTickB = findPendingTask(ctxB, '__pstQnStatusTick');
    const newWdB = findPendingTask(ctxB, '__pstQnStatusWatchdog');
    const newPulseB = findPendingPulse(ctxB);
    const probesB = apiB.getProbes();
    const tmBAfter = apiB.getTimers();
    const regBAfter = ctxB.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(checksB >= 2 && checksB < 30 && firstCheckDelay >= 300 && firstCheckDelay <= 1300 &&
        tmBAfter.gen !== genB0 && tmBAfter.firstOpenRemountCount === 0 &&
        tmBAfter.recheckPending === false && tmBAfter.recheckId === 0 &&
        !!newTickB && newTickB.repeat === true && !newTickB.cancelled && newTickB.id > tick0B.id &&
        !!newWdB && newWdB.repeat === true && !newWdB.cancelled && newWdB.id > wd0B.id &&
        !!newPulseB && newPulseB.repeat === true && !newPulseB.cancelled && newPulseB.id > pulse0B.id &&
        countActiveMarker(ctxB, '__pstQnStatusTick') === 1 &&
        countActiveMarker(ctxB, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxB, '__pstQnStatusPulse') === 1 &&
        probesB.length === 1 && probesB[0].id > 0 &&
        ctxB.cancelledTasks.indexOf(tick0B.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(wd0B.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(pulse0B.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(bootPendingB.id) !== -1 &&
        ctxB.badCancelCalls.length === 0 &&
        !!regBAfter && regBAfter.gen === tmBAfter.gen && regBAfter.recheckId === 0 &&
        regBAfter.tickId === newTickB.id && regBAfter.watchdogId === newWdB.id &&
        regBAfter.probePulseId === newPulseB.id && regBAfter.probeIds.length === 1 &&
        fs.existsSync(statusPathB) &&
        chainLogB.indexOf('[recheck] confirmed ') !== -1 &&
        chainLogB.indexOf('corr=watchdog-stale') !== -1 &&
        chainLogB.indexOf('[remount] full source=panel-recheck-panel-move reason=tick-lost ') !== -1 &&
        chainLogB.indexOf(' result=ok ') !== -1,
        'RC44 R4 P2-2 清空后 tickAge=1s 单事件 + 短延迟复核链确认 watchdog 旁证过期后恢复全部任务（tick/watchdog/pulse/probe 新 id，旧 id 全取消，无重复叠加）: ' +
        JSON.stringify({ checks: checksB, sumDelayMs: sumDelayB, old: [tick0B.id, wd0B.id, pulse0B.id, bootPendingB.id], now: [newTickB && newTickB.id, newWdB && newWdB.id, newPulseB && newPulseB.id, probesB[0] && probesB[0].id], timers: tmBAfter, log: chainLogB.split('\n').filter(l => /recheck|full-remount|remount\] full/.test(l)).slice(-8) }));
    ctxB.root.onClose();
    check(ctxB.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        ctxB.cancelledTasks.indexOf(newTickB.id) !== -1 && ctxB.cancelledTasks.indexOf(newWdB.id) !== -1 &&
        ctxB.cancelledTasks.indexOf(newPulseB.id) !== -1 && ctxB.cancelledTasks.indexOf(probesB[0].id) !== -1 &&
        ctxB.badCancelCalls.length === 0,
        'RC44 R4 P2-2 复核恢复后的新任务关闭清理正常无残留');

    // C) P2-2：t=2s 首开在 tick 内触发 deferred（800ms）；t=2.2s 宿主清空；t=3s（deferred age=1s<2s）单事件不空转，
    //    短复核在 deferred 应触发窗口后确认被清掉并完成首开整轮恢复
    const envC = makeEnv('ae_rc44_r4_deferred_early');
    useV3Config(envC);
    const srcDirC = path.join(envC.proj, '03_AE合成工程', '01_主工程文件');
    const aepC = writeBytes(path.join(srcDirC, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempC = path.join(envC.base, 'temp');
    writeBytes(path.join(tempC, 'pst-ae-status-debug.on'), '1');
    const ctxC = createAeContext(envC, null, '未保存合成', { instrument: true });
    const apiC = ctxC.api;
    const statusPathC = path.join(envC.appdata, '项目规范助手', 'current_engineering_ae.json');
    const logPathC = path.join(tempC, 'pst-ae-status-debug.log');
    const readLogC = () => fs.existsSync(logPathC) ? fs.readFileSync(logPathC, 'utf8') : '';
    const tick0C = findPendingTask(ctxC, '__pstQnStatusTick');
    const wd0C = findPendingTask(ctxC, '__pstQnStatusWatchdog');
    const pulse0C = findPendingPulse(ctxC);
    const boot0C = apiC.getProbes()[0];
    ctxC.timeOffsetMs = 1900;
    openDoc(ctxC, aepC, '原场景');
    ctxC.timeOffsetMs = 2000;
    runPendingTick(ctxC);
    const deferredC = findPendingTask(ctxC, '__pstQnStatusRemount');
    const tmMidC = apiC.getTimers();
    check(!!deferredC && deferredC.repeat === false && !deferredC.cancelled &&
        tmMidC.deferredRemountPending === true && tmMidC.deferredRemountId === deferredC.id &&
        tmMidC.firstOpenRemountDone === false && tmMidC.tickId === tick0C.id &&
        apiC.getBusy() === false && ctxC.cancelledTasks.length === 0,
        'RC44 R4 P2-2 t=2s tick 首开不取消自身，调度独立延迟 remount 任务（800ms）: ' +
        JSON.stringify({ deferred: deferredC && deferredC.id, timers: tmMidC }));
    const clearedC = clearAllHostTasks(ctxC);
    check(clearedC >= 4 && deferredC.cancelled === true && ctxC.cancelledTasks.length === 0,
        'RC44 R4 P2-2 t=2.2s 宿主静默清空（deferred 被清掉但 JS pending 仍 true）: ' +
        JSON.stringify({ cleared: clearedC, deferredCancelled: deferredC.cancelled }));
    ctxC.timeOffsetMs = 3000;
    const logBeforeC = readLogC().length;
    ctxC.root.onMove(); // deferred age=1s<2s 旧逻辑空转
    const eventLogC = readLogC().slice(logBeforeC);
    const rcC1 = findPendingTask(ctxC, '__pstQnStatusRecheck');
    const tmAfterEventC = apiC.getTimers();
    const regC1 = ctxC.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!rcC1 && rcC1.repeat === false && rcC1.delayMs >= 300 && rcC1.delayMs <= 1300 &&
        tmAfterEventC.recheckPending === true && tmAfterEventC.recheckId === rcC1.id &&
        tmAfterEventC.recheckDeferred === true && tmAfterEventC.deferredRemountPending === true &&
        tmAfterEventC.firstOpenRemountDone === false &&
        !!regC1 && regC1.recheckId === rcC1.id &&
        countActiveMarker(ctxC, '__pstQnStatusTick') === 0 &&
        eventLogC.indexOf('[recheck] scheduled ') !== -1 &&
        eventLogC.indexOf('[remount] full ') === -1,
        'RC44 R4 P2-2 deferred age=1s 的早到单事件不再空转：安排短延迟复核验证 deferred 是否真被清掉，不立即误重挂: ' +
        JSON.stringify({ recheck: rcC1 && { id: rcC1.id, delayMs: rcC1.delayMs }, timers: tmAfterEventC, log: eventLogC.split('\n').filter(l => /recheck|ensure/.test(l)).slice(0, 6) }));
    const logAtRecheckC = readLogC().length;
    ctxC.timeOffsetMs = 3000 + rcC1.delayMs;
    runScheduledTask(ctxC, rcC1);
    const recheckLogC = readLogC().slice(logAtRecheckC);
    const newTickC = findPendingTask(ctxC, '__pstQnStatusTick');
    const newWdC = findPendingTask(ctxC, '__pstQnStatusWatchdog');
    const newPulseC = findPendingPulse(ctxC);
    const probesC = apiC.getProbes();
    const bootC = probesC.filter(p => p.source === 'boot')[0];
    const docC = probesC.filter(p => p.source === 'doc')[0];
    const tmAfterC = apiC.getTimers();
    const regCAfter = ctxC.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!newTickC && newTickC.repeat === true && !newTickC.cancelled && newTickC.id > tick0C.id &&
        !!newWdC && newWdC.repeat === true && !newWdC.cancelled && newWdC.id > wd0C.id &&
        !!newPulseC && newPulseC.repeat === true && !newPulseC.cancelled && newPulseC.id > pulse0C.id &&
        countActiveMarker(ctxC, '__pstQnStatusTick') === 1 &&
        countActiveMarker(ctxC, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctxC, '__pstQnStatusPulse') === 1 &&
        probesC.length === 2 && !!bootC && bootC.source === 'boot' && bootC.step === 0 && bootC.delayMs === 3000 &&
        !!docC && docC.source === 'doc' && docC.step === 0 && docC.delayMs === 1200 &&
        tmAfterC.firstOpenRemountDone === true && tmAfterC.firstOpenRemountCount === 1 &&
        tmAfterC.deferredRemountPending === false && tmAfterC.deferredRemountId === 0 &&
        tmAfterC.recheckPending === false && tmAfterC.recheckId === 0 &&
        tmAfterC.gen !== tmMidC.gen &&
        ctxC.cancelledTasks.indexOf(tick0C.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(wd0C.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(pulse0C.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(deferredC.id) !== -1 &&
        ctxC.cancelledTasks.indexOf(boot0C.id) !== -1 &&
        ctxC.badCancelCalls.length === 0 &&
        !!regCAfter && regCAfter.gen === tmAfterC.gen && regCAfter.recheckId === 0 &&
        regCAfter.remountId === 0 && regCAfter.tickId === newTickC.id &&
        regCAfter.probeIds.length === 2 &&
        fs.existsSync(statusPathC) &&
        recheckLogC.indexOf('[recheck] deferred-confirmed ') !== -1 &&
        /\[remount\] full source=panel-recheck-\S+ reason=first-open firstOpen=1 /.test(recheckLogC) &&
        recheckLogC.indexOf(' result=ok ') !== -1,
        'RC44 R4 P2-2 deferred age=1s 单事件 + 短复核确认 deferred 被宿主播清后首开整轮恢复全部（tick/watchdog/pulse/boot+doc，旧 id 全取消）: ' +
        JSON.stringify({ old: [tick0C.id, wd0C.id, pulse0C.id, deferredC.id, boot0C.id], now: [newTickC && newTickC.id, newWdC && newWdC.id, newPulseC && newPulseC.id, bootC && bootC.id, docC && docC.id], timers: tmAfterC, log: recheckLogC.split('\n').filter(l => /recheck|remount\] full/.test(l)).slice(-6) }));
    ctxC.root.onClose();
    check(ctxC.sandbox.$.global.__pstQnStatusTimerRegistry === null && !fs.existsSync(statusPathC) &&
        ctxC.badCancelCalls.length === 0,
        'RC44 R4 P2-2 deferred 复核恢复后的会话关闭清理正常');
}

// ============================================================================
// RC44 review4 P3-3: t=10.2s 首开 + 面板事件重叠只执行一次整轮重挂（不再首开后再触发 startup-clear-window）
// ============================================================================
function testAeRc44Review4P3OverlapSingleRemount() {
    const env = makeEnv('ae_rc44_r4_p3_overlap');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, null, '未保存合成', { instrument: true });
    const api = ctx.api;
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const genBefore = api.getTimers().gen;
    const oldTick = findPendingTask(ctx, '__pstQnStatusTick');
    const oldWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const oldPulse = findPendingPulse(ctx);
    const oldBoot = findPendingProbe(ctx, 'boot-');
    ctx.timeOffsetMs = 10200;
    openDoc(ctx, aep, '原场景');
    const logStart = readLog().length;
    ctx.root.onMove(); // 启动清理窗口 [10,15)s 内首次打开 + onMove 重叠（旧逻辑连续两次整轮重挂）
    const logSlice = readLog().slice(logStart);
    const fullLines = logSlice.split('\n').filter(l => l.indexOf('[remount] full ') !== -1);
    const timers = api.getTimers();
    const newTick = findPendingTask(ctx, '__pstQnStatusTick');
    const newWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const newPulse = findPendingPulse(ctx);
    const probes = api.getProbes();
    const boot = probes.filter(p => p.source === 'boot')[0];
    const doc = probes.filter(p => p.source === 'doc')[0];
    check(timers.firstOpenRemountDone === true && timers.firstOpenRemountCount === 1 &&
        timers.gen !== genBefore && fullLines.length === 1 &&
        fullLines[0].indexOf('source=panel-move reason=first-open firstOpen=1 ') !== -1 &&
        logSlice.indexOf('trigger=startup-clear-window') === -1 &&
        logSlice.indexOf('reason=startup-clear-window') === -1 &&
        !!newTick && newTick.repeat === true && !newTick.cancelled && newTick.id > oldTick.id &&
        !!newWd && newWd.repeat === true && !newWd.cancelled && newWd.id > oldWd.id &&
        !!newPulse && newPulse.repeat === true && !newPulse.cancelled && newPulse.id > oldPulse.id &&
        countActiveMarker(ctx, '__pstQnStatusTick') === 1 &&
        countActiveMarker(ctx, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctx, '__pstQnStatusPulse') === 1 &&
        probes.length === 2 && !!boot && boot.source === 'boot' && boot.step === 0 && boot.delayMs === 3000 &&
        !!doc && doc.source === 'doc' && doc.step === 0 && doc.delayMs === 1200 &&
        ctx.cancelledTasks.indexOf(oldTick.id) !== -1 && ctx.cancelledTasks.indexOf(oldWd.id) !== -1 &&
        ctx.cancelledTasks.indexOf(oldPulse.id) !== -1 && ctx.cancelledTasks.indexOf(oldBoot.id) !== -1 &&
        ctx.badCancelCalls.length === 0,
        'RC44 R4 P3-3 t=10.2s 首开与启动清理窗重叠：单面板事件只做一次整轮重挂（gen 只轮换一次，不触发第二次 startup-clear-window，旧任务全取消、新任务/链正常）: ' +
        JSON.stringify({ gen: [genBefore, timers.gen], full: fullLines, timers, probes }));
    // 1.2s 后再次 onMove 不重复整轮重挂（cut=started+10000 且最小重挂间隔/最近重挂 2s 内不安排新复核）
    const tasksAfter = ctx.tasks.length;
    const cancelsAfter = ctx.cancelledTasks.length;
    ctx.timeOffsetMs = 11400;
    ctx.root.onMove();
    check(ctx.tasks.length === tasksAfter && ctx.cancelledTasks.length === cancelsAfter &&
        api.getTimers().firstOpenRemountCount === 1 && api.getTimers().gen === timers.gen,
        'RC44 R4 P3-3 首开重挂后 1.2s 再触面板事件不二次整轮重挂/不新增任务: ' +
        JSON.stringify({ tasks: [tasksAfter, ctx.tasks.length], cancels: ctx.cancelledTasks.slice(cancelsAfter) }));
    ctx.root.onClose();
    check(ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null && ctx.badCancelCalls.length === 0,
        'RC44 R4 P3-3 关闭清理正常');
}

// ============================================================================
// RC44 review4 P3-4: 非首开恢复且 boot 阶梯已完成时不再从 step0 重开 boot 阶梯，改用 tail probe
// ============================================================================
function testAeRc44Review4P3BootDoneNoRestart() {
    const env = makeEnv('ae_rc44_r4_p3_bootdone');
    useV3Config(env);
    const srcDir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
    const aep = writeBytes(path.join(srcDir, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempDir = path.join(env.base, 'temp');
    writeBytes(path.join(tempDir, 'pst-ae-status-debug.on'), '1');
    const ctx = createAeContext(env, aep, '原场景', { instrument: true });
    const api = ctx.api;
    const logPath = path.join(tempDir, 'pst-ae-status-debug.log');
    const readLog = () => fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const tick0 = findPendingTask(ctx, '__pstQnStatusTick');
    const wd0 = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const pulse0 = findPendingPulse(ctx);
    runHealthyTo(ctx, 70000);
    const tail0 = findPendingProbe(ctx, 'tail-');
    const tm70 = api.getTimers();
    check(tm70.bootProbeDone === true && tm70.chainBootNextIdx === -1 &&
        !!tail0 && tail0.id > 0 && tm70.probeCount === 1 &&
        !tick0.cancelled && !wd0.cancelled && !pulse0.cancelled &&
        ctx.cancelledTasks.length === 0,
        'RC44 R4 P3-4 健康到 70s：boot 阶梯已完成（bootProbeDone=true）、tail 30s 在途、repeat 三路原任务存活: ' +
        JSON.stringify({ timers: tm70, tail: tail0 && { id: tail0.id, delayMs: tail0.delayMs } }));
    ctx.timeOffsetMs = 70000;
    const cleared = clearAllHostTasks(ctx);
    check(cleared === 4 && ctx.cancelledTasks.length === 0 &&
        countActiveMarker(ctx, '__pstQnStatusTick') === 0 &&
        countActiveMarker(ctx, '__pstQnStatusWatchdog') === 0 &&
        countActiveMarker(ctx, '__pstQnStatusPulse') === 0 &&
        pendingProbeTasks(ctx).length === 0,
        'RC44 R4 P3-4 t=70s 宿主静默清空全部 4 个任务（tick/watchdog/pulse/tail）: ' +
        JSON.stringify({ cleared: cleared }));
    ctx.timeOffsetMs = 78000; // tickAge=8s、wdAge=8s 双旁证 → 非首开 tick-lost 整轮重挂
    const logStart = readLog().length;
    ctx.root.onMove();
    const logSlice = readLog().slice(logStart);
    const newTick = findPendingTask(ctx, '__pstQnStatusTick');
    const newWd = findPendingTask(ctx, '__pstQnStatusWatchdog');
    const newPulse = findPendingPulse(ctx);
    const probes = api.getProbes();
    const tmAfter = api.getTimers();
    const reg = ctx.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(!!newTick && newTick.repeat === true && !newTick.cancelled && newTick.id > tick0.id &&
        !!newWd && newWd.repeat === true && !newWd.cancelled && newWd.id > wd0.id &&
        !!newPulse && newPulse.repeat === true && !newPulse.cancelled && newPulse.id > pulse0.id &&
        countActiveMarker(ctx, '__pstQnStatusTick') === 1 &&
        countActiveMarker(ctx, '__pstQnStatusWatchdog') === 1 &&
        countActiveMarker(ctx, '__pstQnStatusPulse') === 1 &&
        tmAfter.bootProbeDone === true && tmAfter.chainBootNextIdx === -1 &&
        probes.length === 1 && probes[0].source === 'tail' && probes[0].step === -1 &&
        probes[0].delayMs === 30000 && probes[0].id > 0 && probes[0].id !== tail0.id &&
        !!reg && reg.probeIds.length === 1 && reg.probeIds[0] === probes[0].id &&
        ctx.cancelledTasks.indexOf(tick0.id) !== -1 &&
        ctx.cancelledTasks.indexOf(wd0.id) !== -1 &&
        ctx.cancelledTasks.indexOf(pulse0.id) !== -1 &&
        ctx.cancelledTasks.indexOf(tail0.id) !== -1 &&
        ctx.badCancelCalls.length === 0 &&
        logSlice.indexOf('[ensure] reason=move action=full-remount trigger=tick-lost') !== -1 &&
        logSlice.indexOf('[remount] full source=panel-move reason=tick-lost ') !== -1 &&
        logSlice.indexOf('bootDone=1 tailProbes=1') !== -1 &&
        logSlice.indexOf('[bootstrap] boot-done-tail ') !== -1 &&
        logSlice.indexOf('probe-chain-armed source=boot') === -1 &&
        logSlice.indexOf('probe-chain-advance source=boot') === -1 &&
        logSlice.indexOf('probe-chain-done source=boot') === -1,
        'RC44 R4 P3-4 非首开 tick-lost 整轮重挂：boot 阶梯已完成不再从 step0 重开（无 boot 链/推进日志），改用 tail 30s probe 持尾并恢复 tick/watchdog/pulse: ' +
        JSON.stringify({ old: [tick0.id, wd0.id, pulse0.id, tail0.id], now: [newTick && newTick.id, newWd && newWd.id, newPulse && newPulse.id, probes[0] && probes[0].id], timers: tmAfter, log: logSlice.split('\n').filter(l => /full-remount|remount\] full|boot-done|probe-chain|probe-scheduled/.test(l)).slice(-8) }));
    ctx.root.onClose();
    check(ctx.sandbox.$.global.__pstQnStatusTimerRegistry === null &&
        ctx.cancelledTasks.indexOf(newTick.id) !== -1 && ctx.cancelledTasks.indexOf(newWd.id) !== -1 &&
        ctx.badCancelCalls.length === 0,
        'RC44 R4 P3-4 恢复后的会话关闭清理正常');
}

// ============================================================================
// RC44 review4 P3-2: pruned probe orphan 延迟触发按 tag 移除已触发 id + 待取消列表上限
// ============================================================================
function testAeRc44Review4P3PrunedProbeOrphanAndCap() {
    // A) orphan 延迟触发：boot 旧 probe 被 prune 后延迟回调（无 record，仅 orphan tag）→ 从 prunedProbeIds 移除，之后关闭不误取消
    const envA = makeEnv('ae_rc44_r4_p3_pruned_orphan');
    useV3Config(envA);
    const srcDirA = path.join(envA.proj, '03_AE合成工程', '01_主工程文件');
    const aepA = writeBytes(path.join(srcDirA, 'KHXM_AE_原场景_V01_张三.aep'));
    const tempA = path.join(envA.base, 'temp');
    writeBytes(path.join(tempA, 'pst-ae-status-debug.on'), '1');
    const ctxA = createAeContext(envA, aepA, '原场景', { instrument: true });
    const apiA = ctxA.api;
    const logPathA = path.join(tempA, 'pst-ae-status-debug.log');
    const readLogA = () => fs.existsSync(logPathA) ? fs.readFileSync(logPathA, 'utf8') : '';
    const boot0A = findPendingProbe(ctxA, 'boot-');
    const rec0A = apiA.getProbes()[0];
    const tag0A = probeTagOf(boot0A);
    ctxA.timeOffsetMs = 10000;
    runPendingTick(ctxA); // tick 巡检 prune 过期 boot 记录，链推进新 boot 记录
    const rec1A = apiA.getProbes()[0];
    const tm0A = apiA.getTimers();
    check(!!boot0A && !!rec0A && rec0A.id === boot0A.id && !!rec1A && rec1A.id !== rec0A.id &&
        tm0A.prunedProbeIds.length === 1 && tm0A.prunedProbeIds[0] === boot0A.id &&
        tm0A.prunedProbeTags.length === 1 && tm0A.prunedProbeTags[0] === tag0A &&
        apiA.getProbes().length === 1 && rec1A.id === tm0A.probeIds[0] &&
        ctxA.cancelledTasks.indexOf(boot0A.id) === -1,
        'RC44 R4 P3-2A 旧 boot probe 过期 prune：id/tag 成对记入待取消列表，链推进新 boot probe，prune 当下不 cancel: ' +
        JSON.stringify({ oldId: boot0A && boot0A.id, tag: tag0A, newId: rec1A && rec1A.id, timers: tm0A }));
    ctxA.timeOffsetMs = 10500;
    const logStartA = readLogA().length;
    runScheduledTask(ctxA, boot0A); // 模拟旧 probe 只是延迟回调：记录已 prune，走 orphan
    const orphanLogA = readLogA().slice(logStartA);
    const tmAfterA = apiA.getTimers();
    const regA = ctxA.sandbox.$.global.__pstQnStatusTimerRegistry;
    check(orphanLogA.indexOf('[probe] fire tag=' + tag0A + ' id=orphan source=unknown untrackedPruned=1') !== -1 &&
        tmAfterA.prunedProbeIds.length === 0 && tmAfterA.prunedProbeTags.length === 0 &&
        Array.isArray(regA.prunedProbeIds) && regA.prunedProbeIds.length === 0 &&
        apiA.getProbes().length === 1 && apiA.getProbes()[0].id === rec1A.id &&
        pendingProbeTasks(ctxA).length === 1 && pendingProbeTasks(ctxA)[0].id === rec1A.id,
        'RC44 R4 P3-2A prune 旧 probe 延迟 orphan 触发：按 tag 从待取消列表移除已触发 id，registry 同步，新链不受影响: ' +
        JSON.stringify({ log: orphanLogA.split('\n').filter(l => /probe/.test(l)).slice(0, 4), timers: tmAfterA }));
    ctxA.root.onClose();
    check(ctxA.cancelledTasks.indexOf(boot0A.id) === -1 &&
        ctxA.cancelledTasks.indexOf(rec1A.id) !== -1 &&
        ctxA.badCancelCalls.length === 0 &&
        ctxA.sandbox.$.global.__pstQnStatusTimerRegistry === null,
        'RC44 R4 P3-2A 已延迟触发的旧 prune id 不再在关闭时被误 cancel，新 probe id 正常取消: ' +
        JSON.stringify({ cancels: ctxA.cancelledTasks, oldId: boot0A.id, newId: rec1A.id }));

    // B) 上限：连续 prune 40 个 tail probe，待取消列表最多保留最新 32 个（id/tag 对齐，旧 id 淘汰）
    const envB = makeEnv('ae_rc44_r4_p3_pruned_cap');
    useV3Config(envB);
    const srcDirB = path.join(envB.proj, '03_AE合成工程', '01_主工程文件');
    const aepB = writeBytes(path.join(srcDirB, 'KHXM_AE_原场景_V01_张三.aep'));
    const ctxB = createAeContext(envB, aepB, '原场景', { instrument: true });
    const apiB = ctxB.api;
    runHealthyTo(ctxB, 60000); // boot 完成 → tail 30s 在途
    const tailInitRecB = apiB.getProbes()[0];
    check(apiB.getTimers().bootProbeDone === true && !!tailInitRecB && tailInitRecB.source === 'tail' &&
        apiB.getTimers().probeCount === 1 && apiB.getTimers().probeIds[0] === tailInitRecB.id,
        'RC44 R4 P3-2B 健康到 60s：boot 完成、tail 在途，准备连续 prune 超上限: ' +
        JSON.stringify({ probe: tailInitRecB && { id: tailInitRecB.id, delayMs: tailInitRecB.delayMs } }));
    const allPrunedIds = [];
    const allPrunedTags = [];
    for (let i = 0; i < 40; i++) {
        const recs = apiB.getProbes();
        if (recs.length !== 1 || recs[0].source !== 'tail') throw new Error('expected one pending tail probe record at iteration ' + i);
        allPrunedIds.push(recs[0].id);
        allPrunedTags.push(recs[0].tag);
        ctxB.timeOffsetMs += 40000; // 超过 tail 30s 到期 + 5s overdue grace
        runPendingTick(ctxB); // tick ProbeMaintain prune 过期 tail 并补挂新 tail
    }
    const tmCapB = apiB.getTimers();
    const expectedIds = allPrunedIds.slice(-32);
    const droppedIds = allPrunedIds.slice(0, 8);
    const lastTailB = apiB.getProbes()[0];
    check(tmCapB.prunedProbeIds.length === 32 && tmCapB.prunedProbeTags.length === 32 &&
        JSON.stringify(tmCapB.prunedProbeIds) === JSON.stringify(expectedIds) &&
        JSON.stringify(tmCapB.prunedProbeTags) === JSON.stringify(allPrunedTags.slice(-32)) &&
        !!lastTailB && lastTailB.source === 'tail' && lastTailB.id > expectedIds[31] &&
        tmCapB.probeIds.length === 1 && tmCapB.probeIds[0] === lastTailB.id &&
        droppedIds.every(id => tmCapB.prunedProbeIds.indexOf(id) === -1),
        'RC44 R4 P3-2B 连续 prune 40 个 probe：待取消列表上限 32，只保留最新 32 个 id/tag（对齐、旧 id 淘汰），当前 tail 记录不受影响: ' +
        JSON.stringify({ len: tmCapB.prunedProbeIds.length, lastKept: tmCapB.prunedProbeIds.slice(-3), dropped: droppedIds.slice(0, 3), tail: lastTailB && lastTailB.id }));
    const cancelsBeforeCloseB = ctxB.cancelledTasks.length;
    ctxB.root.onClose();
    const closeCancelsB = ctxB.cancelledTasks.slice(cancelsBeforeCloseB);
    check(expectedIds.every(id => closeCancelsB.indexOf(id) !== -1) &&
        droppedIds.every(id => closeCancelsB.indexOf(id) === -1) &&
        closeCancelsB.indexOf(lastTailB.id) !== -1 &&
        apiB.getTimers().prunedProbeIds.length === 0 && apiB.getTimers().prunedProbeTags.length === 0 &&
        ctxB.sandbox.$.global.__pstQnStatusTimerRegistry === null && ctxB.badCancelCalls.length === 0,
        'RC44 R4 P3-2B 关闭只取消上限内保留的 32 个已 prune id 与当前 tail，被淘汰旧 id 不再回 cancel，列表清空: ' +
        JSON.stringify({ keptCanceled: expectedIds.filter(id => closeCancelsB.indexOf(id) !== -1).length, droppedCanceled: droppedIds.filter(id => closeCancelsB.indexOf(id) !== -1).length, tailCanceled: closeCancelsB.indexOf(lastTailB.id) !== -1 }));
}

const TESTS = [
    ['ae manual names refresh/dialog/render/switch/feedback', testAeManualNamesRefreshAndDialog],
    ['ae recent-save confirm + double-click', testAeRecentSaveConfirmAndDoubleClick],
    ['ae badge states', testAeBadgeStates],
    ['ae failure feedback + notes + render fallback', testAeFailureAndNotes],
    ['ae text-only status + percent/space filename', testAeTextOnlyStatusAndPercentFilename],
    ['ae naming dual-mode default simple + increment/cross-day/dir/manual/legacy/output', testAeNamingDefaultSimpleMode],
    ['ae naming four engineering/output switch combinations', testAeNamingFourCombinations],
    ['ae naming switch takes effect immediately', testAeNamingSwitchTakesEffectImmediately],
    ['ae ledger save events (success/cancel/fail/confirm/double-click)', testAeLedgerSaveEvents],
    ['ae ledger simple mode save/output events', testAeLedgerSimpleModeEvents],
    ['ae ledger render actions pending + failure/fallback/external skip', testAeLedgerRenderActionsAndFallbacks],
    ['ae ledger existing no-newline + read-only tolerance', testAeLedgerExistingNewlineAndReadOnly],
    ['ae ledger non-standard project no write', testAeLedgerNonStandardProject],
    ['ae issue1 compact feedback layout (no 56px reserved blank)', testAeIssue1CompactFeedbackLayout],
    ['ae issue2 first-save feedback visible + persists across refresh/tick', testAeIssue2FirstSaveFeedbackPersists],
    ['ae issue3 root switch tick/action refresh + remap + RC26', testAeIssue3RootSwitchRefreshAndRemap],
    ['ae es3 strict (no String.prototype.trim) remap + save', testAeEs3StrictTrimMissingRemap],
    ['ae p2 preserve unsaved note/star edits across config refresh', testAeP2PreserveNoteEditAcrossConfigRefresh],
    ['ae p3 same-root clear lastProjectPath no false remap badge', testAeP3SameRootClearLastNoFalseRemap],
    ['ae p4 remapped current-doc notes use relative relPath in new root', testAeP4RemappedNoteRelPathNotOrphan],
    ['ae save/render dialog hardening + busy/cancel/throw feedback', testAeSaveDialogHardeningAndBusyFeedback],
    ['ae unsaved new project status + docId + project switch', testAeUnsavedNewProjectStatus],
    ['ae unsaved switch project identity follows app.project reference', testAeUnsavedSwitchProjectIdentity],
    ['ae no-project heartbeat stable + recovery refresh once', testAeNoProjectHeartbeatStable],
    ['ae unsaved A -> unsaved B draft/field isolation', testAeUnsavedSwitchDraftIsolation],
    ['ae native render queue single/multi-module + dedupe across polls/restart', testAeNativeRenderQueueSingleMultiModuleAndDedupe],
    ['ae native render queue sequence template + missing + fresh old skip', testAeNativeRenderQueueSequenceTemplateAndMissing],
    ['ae native render queue stopped/failed + exception isolation', testAeNativeRenderQueueStoppedAndExceptionIsolation],
    ['ae native render queue unsaved/project-switch binding', testAeNativeRenderQueueUnsavedAndProjectSwitchBinding],
    ['ae native render queue rerender/fresh baseline/ledger cache', testAeNativeRenderQueueRerenderFreshBaselineAndLedgerCache],
    ['ae project switch auto-refresh + render queue scope isolation/baseline', testAeProjectSwitchAutoRefreshAndRqIsolation],
    ['ae RC41 status scheduling reliability (repeat/fallback/watchdog/reentrancy)', testAeRc41StatusSchedulingReliability],
    ['ae RC41 immediate switch/mirror write gating (60s heartbeat, A->unsaved->B->save)', testAeRc41ImmediateSwitchAndMirrorWrites],
    ['ae RC41 DONE sequence steady zero directory scan + state transition registration', testAeRc41RqDoneSequenceSteadyZeroScan],
    ['ae RC42 numeric task ids + old registry cleanup + stop cleanup + no-id host', testAeRc42NumericTaskIdsAndStopCleanup],
    ['ae RC42 busy timestamp self-heal (30s threshold)', testAeRc42BusyTimestampSelfHeal],
    ['ae RC42 doc switch retry after interrupted refresh/report', testAeRc42DocSwitchRetryOnInterruptedRefreshAndReport],
    ['ae RC42 watchdog/tick mutual rescue + ensure idempotent self-heal', testAeRc42WatchdogTickMutualRescueAndEnsure],
    ['ae RC42 controlled debug log off by default + switchable', testAeRc42DebugLogOffByDefaultAndSwitchable],
    ['ae RC42 fix1 stale busy unblocks watchdog/ensure self-heal', testAeRc42Fix1StaleBusyUnblocksWatchdogAndEnsure],
    ['ae RC42 fix1 no-id host fallback pending recovery + fresh idempotence', testAeRc42Fix1NoIdHostFallbackPending],
    ['ae RC42 fix1 doc report failure backoff/finite retry/switch', testAeRc42Fix1DocReportFailureBackoffAndSwitch],
    ['ae RC43 stale app.project host ref after switch: no "对象无效" lockup + recovery', testAeRc43StaleProjectRefDocSwitchRecovery],
    ['ae RC44 startup auto-restore chained bootstrap probe + pulse self-heal + stale token + stop cleanup', testAeRc44StartupProbeRecovery],
    ['ae RC44 chained probe ladder + healthy session no false trigger/no stacking + delayed probe recovery', testAeRc44ProbeDropLadderAndNormalNoFalseTrigger],
    ['ae RC44 doc switch doc-chain probe + stall remount + panel events', testAeRc44DocSwitchProbeAndPanelEvents],
    ['ae RC44 P2-1 host clears all pending one-shots: chained ladder + pulse + panel event recovery', testAeRc44HostClearsPendingOneShotsChainedRecovery],
    ['ae RC44 P2-2 stale last probe record rejected: overdue prune re-arms periodic tail chain', testAeRc44StaleLastProbeRecordRejectedTailRearm],
    ['ae RC44 P3 old registry probeIds/probePulseId cleanup + legacy registry compat', testAeRc44OldRegistryProbeIdsCleanup],
    ['ae RC44 R2 all tasks cleared recovery + first-open proactive remount', testAeRc44Review2AllTasksClearedRecoveryAndFirstOpenRemount],
    ['ae RC44 R2 scheduled code diagnostics + callback missing/exception + minimal revive', testAeRc44Review2TaskCodeDiagnosticsAndRevive],
    ['ae RC44 R2 tick/watchdog symmetric pulse+tail rearm', testAeRc44Review2TickWatchdogSymmetricPulseTailRearm],
    ['ae RC44 R2 P3-1 registry probeIds sync on probe fire + reused id safe cleanup', testAeRc44Review2ProbeRegistrySyncOnFire],
    ['ae RC44 R2 P3-2 repeat-unavailable pulse backoff without retry/log spam', testAeRc44Review2PulseRepeatUnavailableBackoff],
    ['ae RC44 R3 P1 panel event immediate/within-threshold single-event full remount (t=11s/t=17s)', testAeRc44Review3P1PanelEventImmediateFullRecovery],
    ['ae RC44 R3 P2 first-open remount rearm after t=10s clear (t=11s window / t=17s tick-lost)', testAeRc44Review3P2FirstOpenRearmAfterClear],
    ['ae RC44 R3 P3-1 pruned probe numeric ids tracked and cancelled on stop/restart', testAeRc44Review3P3PrunedProbeCancelOnStopAndRestart],
    ['ae RC44 R3 P3-2 refreshState first-open remount aligns doc short probe chain', testAeRc44Review3P3RefreshStateFirstOpenDocSwitch],
    ['ae RC44 R3 P3-3 first-open pulse repeat success clears prior retry backoff for quick re-remount', testAeRc44Review3P3FirstOpenClearsPulseBackoff],
    ['ae RC44 R4 P2 tick jitter no remount + early event short recheck + deferred recheck', testAeRc44Review4P2TickJitterAndRecheck],
    ['ae RC44 R4 P3-3 first-open + startup clear window overlap single remount', testAeRc44Review4P3OverlapSingleRemount],
    ['ae RC44 R4 P3-4 boot done non-first remount uses tail not boot step0', testAeRc44Review4P3BootDoneNoRestart],
    ['ae RC44 R4 P3-2 pruned probe orphan untrack + list cap 32', testAeRc44Review4P3PrunedProbeOrphanAndCap]
];

let failed = 0;
const startedAll = RealDate.now();
for (const [name, fn] of TESTS) {
    const t0 = RealDate.now();
    try {
        fn();
        const ms = RealDate.now() - t0;
        RESULTS.push({ name, ok: true, ms });
        while (HOSTS.length) HOSTS.pop().stop();
        console.log('PASS  ' + name + ' (' + (ms / 1000).toFixed(3) + 's)');
    } catch (e) {
        failed++;
        const ms = RealDate.now() - t0;
        RESULTS.push({ name, ok: false, ms });
        console.log('FAIL  ' + name + ' (' + (ms / 1000).toFixed(3) + 's)  -> ' + (e && e.message ? e.message : e));
        if (e && e.stack) console.log(e.stack.split('\n').slice(1, 4).join('\n'));
    }
}
const elapsed = RealDate.now() - startedAll;
console.log('SUMMARY: passed=' + (TESTS.length - failed) + ' failed=' + failed + ' total=' + TESTS.length + ' elapsed_ms=' + elapsed);

// cleanup temp files (keep on failure for debugging only if PST_KEEP_TEST_TMP set)
if (!process.env.PST_KEEP_TEST_TMP) {
    try { rmrf(RUN_TMP); } catch (e) {}
} else {
    console.log('kept temp dir: ' + RUN_TMP);
}
process.exit(failed === 0 ? 0 : 1);
