'use strict';

/* Node VM fake-host tests for ae/项目规范助手.jsx:
 *  - status file write/clear/heartbeat/fallback with stub ScriptUI + File/Folder + app.scheduleTask
 *  - noteUpdatedAt semantics of the core notes operations used by the plugin + memo sync
 * The actual .jsx source is loaded verbatim with test-only instrumentation appended before the
 * trailing buildUI(thisObj); call (no production test hooks are added to the plugin).
 * No real AE host / real %APPDATA% / real project dirs are touched.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createHost } = require('./lib/ae-bridge-host');

const REPO = path.resolve(__dirname, '..', '..');
const AE_PATH = path.join(REPO, 'ae', '项目规范助手.jsx');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-ae-quicknote-stub-'));
const results = [];

function check(cond, name, detail) {
  results.push({ ok: !!cond, name, detail });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + ((!cond && detail !== undefined) ? ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
}

function writeFile(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, 'utf8');
}

const APPDATA = path.join(TMP, 'appdata');
const LOCALAPPDATA = path.join(TMP, 'localappdata');
const LEGACY_ROOT = path.join(TMP, 'legacy-tool-root');
const PROJECTS_ROOT = path.join(TMP, 'projects');
const V3_DIR = path.join(APPDATA, '项目规范助手');
const V3_CFG = path.join(V3_DIR, 'config.json');
writeFile(path.join(LEGACY_ROOT, 'config.json'), JSON.stringify({
  projectsRoot: PROJECTS_ROOT, defaultAuthor: '', lastProjectPath: '', defaultResolution: '1080p'
}));
writeFile(path.join(LEGACY_ROOT, 'ProjectSpecTool.ps1'), '# fake marker\n');

const PROJECT = path.join(PROJECTS_ROOT, 'P101_20261214_测试客户_项目A');
writeFile(path.join(PROJECT, '.project_spec.json'), JSON.stringify({
  projectId: 'P101', startDate: '20261214', clientName: '测试客户', projectName: '项目A', filePrefix: 'Test'
}));
const AEP_A = path.join(PROJECT, '03_AE合成工程', '01_主工程文件', 'Test_AE_主合成_V01_凯文.aep');
const AEP_B = path.join(PROJECT, '03_AE合成工程', '01_主工程文件', 'Test_AE_主合成_V02_凯文.aep');
writeFile(AEP_A, 'fake aep A\n');
writeFile(AEP_B, 'fake aep B\n');

const env = {
  APPDATA,
  LOCALAPPDATA,
  PROJECT_SPEC_TOOL_ROOT: LEGACY_ROOT
};

function enableV3() {
  writeFile(V3_CFG, JSON.stringify({
    projectsRoot: PROJECTS_ROOT, defaultAuthor: '测试', lastProjectPath: '', defaultResolution: '1080p'
  }));
}
let host = null;

// ---- ExtendScript File/Folder stubs ----
class FolderStub {
  constructor(p) { this._path = path.resolve(String(p == null ? '' : p)); }
  get fsName() { return this._path; }
  get name() { return path.basename(this._path); }
  get exists() { try { return fs.statSync(this._path).isDirectory(); } catch (e) { return false; } }
  get parent() { const p = path.dirname(this._path); return p === this._path ? null : new FolderStub(p); }
  create() { fs.mkdirSync(this._path, { recursive: true }); return true; }
  getFiles(pattern) {
    let names = [];
    try { names = fs.readdirSync(this._path); } catch (e) { return []; }
    const re = pattern ? new RegExp('^' + String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i') : null;
    const out = [];
    for (const n of names) {
      if (re && !re.test(n)) continue;
      const full = path.join(this._path, n);
      let st;
      try { st = fs.statSync(full); } catch (e) { continue; }
      out.push(st.isDirectory() ? new FolderStub(full) : new FileStub(full));
    }
    return out;
  }
  rename(newName) {
    const dst = path.join(path.dirname(this._path), String(newName));
    if (!this.exists || fs.existsSync(dst)) return false;
    try { fs.renameSync(this._path, dst); this._path = dst; return true; } catch (e) { return false; }
  }
  remove() { try { fs.rmdirSync(this._path); return true; } catch (e) { return false; } }
  get modified() { try { return new Date(fs.statSync(this._path).mtimeMs); } catch (e) { return null; } }
}

class FileStub {
  constructor(p) { this._path = path.resolve(String(p == null ? '' : p)); this.encoding = 'UTF-8'; this._content = ''; }
  get fsName() { return this._path; }
  get name() { return path.basename(this._path); }
  get exists() { try { return fs.statSync(this._path).isFile(); } catch (e) { return false; } }
  get parent() { return new FolderStub(path.dirname(this._path)); }
  open(mode) {
    this._mode = mode;
    if (mode === 'r') {
      try { this._content = fs.readFileSync(this._path, 'utf8'); return true; } catch (e) { return false; }
    }
    try {
      fs.mkdirSync(path.dirname(this._path), { recursive: true });
      if (mode === 'a') {
        if (fs.existsSync(this._path)) this._content = fs.readFileSync(this._path, 'utf8');
        else { fs.writeFileSync(this._path, '', 'utf8'); this._content = ''; }
        return true;
      }
      fs.writeFileSync(this._path, '', 'utf8');
      this._content = '';
      return true;
    } catch (e) { return false; }
  }
  read() { return this._content || ''; }
  write(s) {
    this._content = (this._content || '') + String(s);
    try { fs.writeFileSync(this._path, this._content, 'utf8'); return true; } catch (e) { return false; }
  }
  close() { return true; }
  remove() { try { fs.unlinkSync(this._path); return true; } catch (e) { return false; } }
  rename(newName) {
    const dst = path.join(path.dirname(this._path), String(newName));
    if (!this.exists || fs.existsSync(dst)) return false;
    try { fs.renameSync(this._path, dst); this._path = dst; return true; } catch (e) { return false; }
  }
  copy(target) { try { fs.copyFileSync(this._path, path.resolve(String(target))); return true; } catch (e) { return false; } }
  execute() { return true; }
}
FolderStub.userData = new FolderStub(path.join(APPDATA, 'fake-adobe-userdata'));
fs.mkdirSync(path.join(TMP, 'temp'), { recursive: true });
FolderStub.temp = new FolderStub(path.join(TMP, 'temp'));

// ---- ScriptUI stubs ----
class UIElement {
  constructor(type, text) {
    this.type = type;
    this.text = text == null ? '' : text;
    this.children = [];
    this._items = [];
    this._selection = null;
    this.preferredSize = { width: 0, height: 0 };
    this.maximumSize = { width: 0, height: 0 };
    this.minimumSize = { width: 0, height: 0 };
    this.alignment = [];
    this.alignChildren = [];
    this.orientation = 'column';
    this.margins = 0;
    this.spacing = 0;
    this.value = false;
    this.helpTip = '';
    this.layout = { layout() {}, resize() {} };
    const self = this;
    Object.defineProperty(this, 'selection', {
      get() { return self._selection; },
      set(v) {
        if (v == null) { self._selection = null; return; }
        if (typeof v === 'number') {
          if (self._items.length) {
            const idx = Math.max(0, Math.min(self._items.length - 1, v));
            const it = self._items[idx] || {};
            self._selection = { index: idx, text: it.text != null ? it.text : '' };
          } else {
            self._selection = { index: v };
          }
        } else if (typeof v === 'object') {
          self._selection = v;
        } else {
          self._selection = null;
        }
      }
    });
  }
  add(type, bounds, text, opts) {
    if (type === 'item') {
      const label = bounds == null ? '' : String(bounds);
      if (this.type === 'dropdownlist') {
        const it = { text: label, index: this._items.length };
        this._items.push(it);
        return it;
      }
      const item = {
        text: label,
        subItems: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }]
      };
      this._items.push(item);
      return item;
    }
    const initText = (typeof text === 'string') ? text : '';
    const el = new UIElement(type, initText);
    if (type === 'dropdownlist' && Array.isArray(text)) {
      for (const s of text) {
        el._items.push({ text: String(s), index: el._items.length });
      }
    }
    this.children.push(el);
    return el;
  }
  removeAll() { this._items = []; this._selection = null; return true; }
  addEventListener() {}
  findButton(label) {
    if (this.type === 'button' && this.text === label) return this;
    for (const c of this.children) {
      const r = c.findButton ? c.findButton(label) : null;
      if (r) return r;
    }
    return null;
  }
}
class WindowStub extends UIElement {
  constructor(kind, title) {
    super(kind || 'window', title || '');
    this.onClose = null;
    // RC45：贴近已显示窗口；测试可改 visible/shown 模拟关闭面板（关闭后 _qnStatusActive 仍为 true）
    this.visible = true;
    this.shown = true;
  }
  center() {}
  show() { this.visible = true; this.shown = true; }
  hide() { this.visible = false; this.shown = false; }
  close() { this._closed = true; }
}
class PanelStub extends UIElement {
  constructor() { super('panel', ''); this.visible = true; this.shown = true; }
}
function CompItem() {}

function runAeVm(opts) {
  const src = fs.readFileSync(AE_PATH, 'utf8');
  const re = /buildUI\(thisObj\);[\s\S]*?\}\)\(this\);\s*$/;
  if (!re.test(src)) throw new Error('未能定位 AE 脚本末尾 buildUI(thisObj) 调用');
  const injection = [
    '    $.global.__pstTestWin = buildUI(thisObj);',
    '    $.global.__pstTest = {',
    '        bridgeMust: bridgeMust,',
    '        reportCurrentEngineering: reportCurrentEngineering,',
    '        startEngineeringStatus: startEngineeringStatus,',
    '        stopEngineeringStatus: stopEngineeringStatus,',
    '        getStatusDir: getStatusDir,',
    '        getStatusFilePath: getStatusFilePath,',
    '        writeEngineeringStatus: writeEngineeringStatus,',
    '        getDateTimeSecStr: getDateTimeSecStr,',
    '        setBusyForTest: function () { _qnStatusTickBusy = true; _qnStatusTickBusyAt = _qnStatusNowMs(); },',
    '        clearBusyForTest: function () { _qnStatusTickBusy = false; _qnStatusTickBusyAt = 0; },',
    '        getStatusInternalForTest: function () {',
    '            return { active: !!_qnStatusActive, tickBusy: !!_qnStatusTickBusy, tickBusyAt: Number(_qnStatusTickBusyAt) || 0,',
    '                tickTaskId: _qnStatusTickTaskId, watchdogTaskId: _qnStatusWatchdogTaskId,',
    '                probePulseTaskId: _qnStatusProbePulseTaskId, lastTickAt: Number(_qnStatusLastTickAt) || 0 };',
    '        }',
    '    };',
    '})(this);'
  ].join('\n');
  const instrumentedBase = src.replace(re, function () { return injection + '\n'; });
  // 测试插桩（仅内存副本）：暴露 openNotePopupDialog 与其创建的 dialog，供 dlg.onResize 行为测试（R2-P3-7）
  const returnWinAnchor = '        return win;\r\n';
  const dlgNewAnchor = '            var dlg = new Window("dialog", title, undefined, { resizeable: true });\r\n';
  if (instrumentedBase.indexOf(returnWinAnchor) === -1 || instrumentedBase.indexOf(dlgNewAnchor) === -1) {
    throw new Error('未能定位 buildUI return win / openNotePopupDialog dlg 插桩锚点');
  }
  let instrumented = instrumentedBase
    .replace(returnWinAnchor, '        try { $.global.__pstTestOpenNotePopup = openNotePopupDialog; } catch (eCapPopup) {}\r\n' + returnWinAnchor)
    .replace(dlgNewAnchor, dlgNewAnchor + '            try { $.global.__pstTestLastNoteDlg = dlg; } catch (eCapDlg) {}\r\n');
  const tasks = [];
  const cancelledTasks = [];
  const badCancelCalls = [];
  const alerts = [];
  const extGlobal = {};
  let taskSeq = 0;
  const v3cfg = JSON.parse(fs.readFileSync(V3_CFG, 'utf8'));
  const projectState = {
    file: new FileStub(opts.aepPath),
    activeItem: null,
    save(f) { this.file = f; try { if (f && f.fsName) writeFile(f.fsName, 'saved aep'); } catch (e) {} }
  };
  // 贴近真实 AE 2026：scheduleTask 返回递增数字 taskID；cancelTask 只接受数字 id，非数字记录并抛错
  const app = {
    project: projectState,
    open() {},
    scheduleTask(code, delay, repeat) {
      const id = ++taskSeq;
      tasks.push({ id, code: String(code), delay, delayMs: delay, repeat: !!repeat, cancelled: false });
      return id;
    },
    cancelTask(id) {
      if (typeof id !== 'number' || !isFinite(id)) {
        badCancelCalls.push(id);
        throw new TypeError('cancelTask expects numeric task id, got ' + typeof id + ': ' + String(id));
      }
      cancelledTasks.push(id);
      for (let i = 0; i < tasks.length; i++) {
        if (!tasks[i].cancelled && tasks[i].id === id) tasks[i].cancelled = true;
      }
      return true;
    },
    version: '25.0'
  };
  const $ = {
    getenv(name) { return env[name] || ''; },
    sleep() {},
    fileName: path.join(TMP, 'ae-stub', '项目规范助手.jsx'),
    global: extGlobal
  };
  const sandbox = {
    console,
    Socket: host.Socket,
    File: FileStub,
    Folder: FolderStub,
    Window: WindowStub,
    Panel: PanelStub,
    CompItem,
    app,
    $,
    alert(msg) { alerts.push(String(msg)); },
    system: { callSystem() { return ''; } },
    encodeURI, decodeURI, isNaN, isFinite
  };
  vm.createContext(sandbox);
  vm.runInContext(instrumented, sandbox, { filename: 'ae/项目规范助手.jsx' });
  return {
    sandbox, tasks, cancelledTasks, badCancelCalls, alerts, extGlobal, app, projectState,
    win: sandbox.__pstTestWin || extGlobal.__pstTestWin,
    test: sandbox.__pstTest || extGlobal.__pstTest
  };
}

function runTask(vmEnv, task) {
  vm.runInContext(task.code, vmEnv.sandbox);
}

function findPendingTask(vmEnv, marker) {
  for (let i = vmEnv.tasks.length - 1; i >= 0; i--) {
    const t = vmEnv.tasks[i];
    if (t.cancelled || t.executed) continue;
    if (t.code.indexOf(marker) !== -1) return t;
  }
  return null;
}

function runMainTick(vmEnv) {
  const t = findPendingTask(vmEnv, '__pstQnStatusTick');
  if (!t) throw new Error('no pending tick task');
  if (!t.repeat) t.executed = true;
  runTask(vmEnv, t);
  return t;
}

function runWatchdog(vmEnv) {
  const t = findPendingTask(vmEnv, '__pstQnStatusWatchdog');
  if (!t) throw new Error('no pending watchdog task');
  if (!t.repeat) t.executed = true;
  runTask(vmEnv, t);
  return t;
}

let exitCode = 1;
try {
  enableV3();
  host = createHost({ userDataDir: V3_DIR, testRoot: TMP });
  const vm1 = runAeVm({ aepPath: AEP_A });
  const statusPath = path.join(V3_DIR, 'current_engineering_ae.json');
  check(!!vm1.win && vm1.win instanceof WindowStub, 'AE buildUI 在 stub 环境启动成功');
  check(!!vm1.test && typeof vm1.test.bridgeMust === 'function', 'AE 测试注入可访问内部函数');
  check(vm1.test.getStatusDir().replace(/\\/g, '/') === V3_DIR.replace(/\\/g, '/'), 'AE 状态目录优先 v3 配置目录', vm1.test.getStatusDir());
  check(fs.existsSync(statusPath), 'AE 打开面板即上报 current_engineering_ae.json');
  let st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(st.host === 'ae' && path.resolve(st.filePath) === path.resolve(AEP_A), 'AE 状态包含 host=ae 与当前工程绝对路径', st);
  check(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(st.updatedAt), 'AE updatedAt 为可解析本地时间字符串', st.updatedAt);
  check(typeof st.updatedAtMs === 'number' && Math.abs(st.updatedAtMs - Date.now()) < 5000, 'AE updatedAtMs 为当前毫秒时间', st.updatedAtMs);
  const tickTask0 = findPendingTask(vm1, '__pstQnStatusTick');
  const wdTask0 = findPendingTask(vm1, '__pstQnStatusWatchdog');
  check(!!tickTask0 && tickTask0.delay > 0 && tickTask0.repeat === true,
    'AE 启动后安排重复心跳任务(repeat=true, 2000ms)', vm1.tasks);
  check(!!wdTask0 && wdTask0.delay > 0 && wdTask0.repeat === true && wdTask0.code !== tickTask0.code,
    'AE 启动后安排独立 code 的重复 watchdog 任务(5000ms)', vm1.tasks);
  check(typeof vm1.extGlobal.__pstQnStatusTick === 'function' && typeof vm1.extGlobal.__pstQnStatusWatchdog === 'function',
    'AE 心跳/watchdog 回调挂到 $.global');

  // heartbeat tick: repeat task does not re-schedule one-shot and picks up project switch
  const beforeTasks = vm1.tasks.length;
  runMainTick(vm1);
  check(vm1.tasks.length === beforeTasks, 'AE 重复心跳 tick 不再新增一次性任务', vm1.tasks);
  vm1.projectState.file = new FileStub(AEP_B);
  runMainTick(vm1);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(path.resolve(st.filePath) === path.resolve(AEP_B), 'AE 心跳轮询检测到工程切换并更新状态', st.filePath);

  // reportCurrentEngineering(false) picks up path change immediately (without force)
  vm1.projectState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(false);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(path.resolve(st.filePath) === path.resolve(AEP_A), 'AE 变化轮询立即上报新路径(非 force)');

  // unsaved / no project clears file
  vm1.app.project = null;
  vm1.test.reportCurrentEngineering(true);
  check(!fs.existsSync(statusPath), 'AE 无工程时清除状态文件');
  vm1.app.project = vm1.projectState;
  vm1.projectState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(true);
  check(fs.existsSync(statusPath), 'AE 重新有工程后恢复上报');

  // P1-1: activeAtMs only changes on real active doc switch; heartbeat/force same doc only refreshes updatedAtMs
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  const aeFirstActiveAt = st.activeAtMs;
  const aeFirstUpdatedAt = st.updatedAtMs;
  const aeDocFile = path.join(V3_DIR, 'current_engineering_ae.' + st.instanceId + '.json');
  const aeInstFiles0 = fs.readdirSync(V3_DIR).filter(n => /^current_engineering_ae\.[A-Za-z0-9_-]+\.json$/.test(n));
  check(!!st.instanceId && aeInstFiles0.length === 1 && aeInstFiles0[0] === 'current_engineering_ae.' + st.instanceId + '.json' &&
    fs.existsSync(aeDocFile) && JSON.parse(fs.readFileSync(aeDocFile, 'utf8')).instanceId === st.instanceId,
    'P2-1 AE 写带实例标识的状态文件并保留旧固定名兼容镜像（镜像含 instanceId）', { instanceId: st.instanceId, files: aeInstFiles0 });
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 8);
  const mirrorBeforeHeartbeat = fs.readFileSync(statusPath, 'utf8');
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(aeDocFile, 'utf8'));
  check(st.activeAtMs === aeFirstActiveAt && st.docs[0].activeAtMs === aeFirstActiveAt && st.updatedAtMs > aeFirstUpdatedAt,
    'P1-1 AE 同文档心跳/重复上报只刷新实例文件 updatedAtMs，activeAtMs 保持不变', { first: aeFirstActiveAt, now: st.activeAtMs, upd: st.updatedAtMs, oldUpd: aeFirstUpdatedAt });
  check(fs.readFileSync(statusPath, 'utf8') === mirrorBeforeHeartbeat,
    'RC41 心跳周期不重写旧固定名镜像（仅实例文件刷新）');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 8);
  vm1.projectState.file = new FileStub(AEP_B);
  vm1.test.reportCurrentEngineering(true);
  const stAeSwitchB = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(stAeSwitchB.activeAtMs > aeFirstActiveAt && stAeSwitchB.docs[0].activeAtMs === stAeSwitchB.activeAtMs,
    'P1-1 AE 真正切换活动文档后 activeAtMs 更新为切换时间', { first: aeFirstActiveAt, switched: stAeSwitchB.activeAtMs });
  vm1.projectState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(true);

  // unsaved new project: keep status file with unsaved:true + stable docId across heartbeat/save
  const savedDocIdA = JSON.parse(fs.readFileSync(statusPath, 'utf8')).docId;
  const savedStA = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(Array.isArray(savedStA.docs) && savedStA.docs.length === 1 && savedStA.docs[0].docId === savedDocIdA
    && savedStA.docs[0].filePath === savedStA.filePath && savedStA.docs[0].unsaved === false && savedStA.docs[0].active === true
    && savedStA.activeDocId === savedDocIdA && typeof savedStA.activeAtMs === 'number'
    && savedStA.host === 'ae' && typeof savedStA.updatedAtMs === 'number',
    'AE 已保存状态追加 docs/activeDocId/activeAtMs 协议字段并保留旧顶层字段', savedStA);
  vm1.projectState.file = null;
  delete vm1.projectState.name;
  vm1.test.reportCurrentEngineering(true);
  check(fs.existsSync(statusPath), 'AE 未保存新工程保留状态文件');
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(st.host === 'ae' && st.unsaved === true && st.filePath === '', 'AE 未保存状态包含 unsaved:true 且 filePath 为空', st);
  check(st.title === '无标题项目', 'AE 未保存无项目名时标题回退无标题项目', st.title);
  check(path.resolve(st.projectPath) === path.resolve(PROJECT) && st.projectName === path.basename(PROJECT), 'AE 未保存状态上报选中项目路径与名称', st);
  const unsavedDocId = st.docId;
  check(typeof unsavedDocId === 'string' && unsavedDocId.length > 0 && unsavedDocId !== savedDocIdA, 'AE 未保存新工程生成新 docId', { unsavedDocId, savedDocIdA });
  check(Array.isArray(st.docs) && st.docs.length === 1 && st.docs[0].docId === unsavedDocId && st.docs[0].unsaved === true
    && st.docs[0].active === true && st.docs[0].filePath === '' && st.activeDocId === unsavedDocId && typeof st.activeAtMs === 'number',
    'AE 未保存状态 docs 标记 unsaved/active 且与顶层一致', st.docs);
  vm1.projectState.name = '未命名测试工程';
  runMainTick(vm1);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(st.unsaved === true && st.title === '未命名测试工程' && st.docId === unsavedDocId, 'AE 心跳刷新未保存状态标题并保持 docId', st);
  vm1.projectState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(st.unsaved === false && path.resolve(st.filePath) === path.resolve(AEP_A) && st.docId === unsavedDocId, 'AE 未保存保存成功后写正常状态并沿用 docId', st);
  vm1.projectState.file = new FileStub(AEP_B);
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(path.resolve(st.filePath) === path.resolve(AEP_B) && st.docId && st.docId !== unsavedDocId, 'AE 切到另一已保存工程重新生成 docId', st);
  vm1.projectState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(true);

  // docId follows app.project object reference: saved->unsaved / unsaved A->unsaved B regenerate; same ref keeps
  vm1.projectState.file = null;
  delete vm1.projectState.name;
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  const unsavedDocIdFromSaved = st.docId;
  check(st.unsaved === true && unsavedDocIdFromSaved && unsavedDocIdFromSaved !== unsavedDocId, 'AE 已保存 -> 未保存重新生成 docId', { unsavedDocId, unsavedDocIdFromSaved, st });
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(st.unsaved === true && st.docId === unsavedDocIdFromSaved, 'AE 同一未保存 app.project 重复上报保持 docId', st);
  const projectAObj = vm1.projectState;
  const projectBState = {
    file: null,
    activeItem: null,
    save(f) { this.file = f; try { if (f && f.fsName) writeFile(f.fsName, 'saved aep'); } catch (e) {} }
  };
  vm1.app.project = projectBState;
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  const unsavedDocIdB = st.docId;
  check(st.unsaved === true && unsavedDocIdB && unsavedDocIdB !== unsavedDocIdFromSaved, 'AE 同会话切到另一未保存工程（新 app.project 对象）重新生成 docId', { unsavedDocIdFromSaved, unsavedDocIdB, st });
  projectBState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(st.unsaved === false && path.resolve(st.filePath) === path.resolve(AEP_A) && st.docId === unsavedDocIdB, 'AE 新 app.project 未保存 -> 保存成功沿用 docId', st);
  projectBState.file = null;
  vm1.test.reportCurrentEngineering(true);
  st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check(st.unsaved === true && st.docId && st.docId !== unsavedDocIdB, 'AE 新 app.project 已保存 -> 未保存重新生成 docId', { unsavedDocIdB, st });
  vm1.app.project = projectAObj;
  vm1.projectState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(true);

  // 显式 onClose/stop 清理路径（RC45 复核：真机停靠面板关闭不触发 onClose、active 仍 true；这里只验证显式回调/卸载时的清理行为）
  const pendingTickTask = findPendingTask(vm1, '__pstQnStatusTick');
  const pendingWdTask = findPendingTask(vm1, '__pstQnStatusWatchdog');
  // RC44 review fix：周期 probe pulse 也是本会话 repeat 数字任务；待触发链首 probe 为一次性数字任务，关闭时一并取消
  const pendingPulseTask = findPendingTask(vm1, '__pstQnStatusPulse');
  const pendingProbeTasks = vm1.tasks.filter(t => !t.cancelled && !t.executed && t.code.indexOf('__pstQnStatusProbe') !== -1);
  const beforeCloseTasks = vm1.tasks.length;
  const cancelledBeforeClose = vm1.cancelledTasks.length;
  check(typeof pendingTickTask.id === 'number' && pendingTickTask.id > 0 &&
    typeof pendingWdTask.id === 'number' && pendingWdTask.id > 0 && pendingTickTask.id !== pendingWdTask.id &&
    !!pendingPulseTask && typeof pendingPulseTask.id === 'number' && pendingPulseTask.id > 0 &&
    pendingPulseTask.repeat === true && pendingPulseTask.delayMs === 15000 &&
    pendingProbeTasks.length === 2 &&
    pendingProbeTasks.some(t => t.code.indexOf('"boot-') !== -1) &&
    pendingProbeTasks.some(t => t.code.indexOf('"doc-') !== -1) &&
    pendingProbeTasks.every(t => typeof t.id === 'number' && t.id > 0),
    'RC42/RC44 心跳、watchdog、pulse 与链首 boot/doc probe 任务持有数字 taskID',
    { tick: pendingTickTask.id, wd: pendingWdTask.id, pulse: pendingPulseTask && pendingPulseTask.id, probes: pendingProbeTasks.map(t => t.id) });
  vm1.win.onClose();
  check(!fs.existsSync(statusPath), 'AE 显式 onClose 清理状态文件');
  const aeInstAfterClose = fs.readdirSync(V3_DIR).filter(n => /^current_engineering_ae\.[A-Za-z0-9_-]+\.json$/.test(n));
  check(aeInstAfterClose.length === 0, 'AE 显式 onClose 清理自身实例状态文件', aeInstAfterClose);
  check(vm1.cancelledTasks.length === cancelledBeforeClose + 3 + pendingProbeTasks.length &&
    vm1.cancelledTasks.indexOf(pendingTickTask.id) !== -1 && vm1.cancelledTasks.indexOf(pendingWdTask.id) !== -1 &&
    vm1.cancelledTasks.indexOf(pendingPulseTask.id) !== -1 &&
    pendingProbeTasks.every(t => vm1.cancelledTasks.indexOf(t.id) !== -1) &&
    vm1.badCancelCalls.length === 0,
    'AE 显式 onClose 用数字 taskID cancelTask 取消重复心跳、watchdog、pulse 与待触发 probe 任务（无字符串调用）',
    vm1.cancelledTasks.slice(cancelledBeforeClose));
  check(vm1.extGlobal.__pstQnStatusTimerRegistry === null, 'RC42 显式 onClose 清理 $.global registry');
  runTask(vm1, pendingTickTask);
  check(vm1.tasks.length === beforeCloseTasks, 'AE 显式 onClose 后待执行旧 tick 不再安排新任务');
  check(!fs.existsSync(statusPath), 'AE 显式 onClose 后旧 tick 不会重建状态文件');
  runTask(vm1, pendingWdTask);
  check(vm1.tasks.length === beforeCloseTasks && !fs.existsSync(statusPath), 'AE 显式 onClose 后旧 watchdog 不重建状态/不调度');
  // 显式 stop 后 globals 保留；旧 gen 回调进入后 gen 不匹配直接 return（不再触碰 cancelTask）
  const cancelledBeforeOldTick = vm1.cancelledTasks.length;
  runTask(vm1, pendingTickTask);
  check(vm1.cancelledTasks.length === cancelledBeforeOldTick &&
    vm1.tasks.length === beforeCloseTasks && vm1.badCancelCalls.length === 0,
    'AE 显式 onClose 后旧 tick 回调空转直接 return（不按字符串 cancelTask、不产生新任务）');
  check(!fs.existsSync(statusPath), 'AE 显式 onClose 后旧 tick 空转仍不重建状态文件');

  // 桌面端不在时不回退到直接写文件
  host.stop();
  const legacyStatus = path.join(LEGACY_ROOT, 'current_engineering_ae.json');
  vm1.app.project = vm1.projectState;
  vm1.projectState.file = new FileStub(AEP_A);
  vm1.test.reportCurrentEngineering(true);
  check(!fs.existsSync(legacyStatus), 'AE 桌面端离线时不向旧工具目录写状态', legacyStatus);
  check(!fs.existsSync(statusPath), 'AE 桌面端离线时不直接写 v3 状态');
  host.start();
  vm1.win.findButton('刷新').onClick();
  vm1.test.reportCurrentEngineering(true);
  check(fs.existsSync(statusPath), 'AE 桌面端恢复后重新上报状态');
  vm1.app.project = null;
  vm1.test.reportCurrentEngineering(true);

  // P2-1 multi-instance: two AE processes write independent instance files; stop removes only own file;
  // legacy fixed mirror is deleted only when its instanceId belongs to the stopping instance.
  {
    const oldLegacyMirror = path.join(V3_DIR, 'current_engineering_ae.json');
    const mx = runAeVm({ aepPath: AEP_A });
    const xInst = JSON.parse(fs.readFileSync(oldLegacyMirror, 'utf8')).instanceId;
    const xInstPath = path.join(V3_DIR, 'current_engineering_ae.' + xInst + '.json');
    check(fs.existsSync(xInstPath) && xInst, 'P2-1 AE 实例启动写自己的实例状态文件', { xInst });
    // 模拟旧插件/其他来源写入无 instanceId 的旧固定名文件：关闭本实例不应删除非自有镜像
    fs.writeFileSync(oldLegacyMirror, JSON.stringify({ host: 'ae', filePath: AEP_B, updatedAtMs: Date.now() }) + '\n', 'utf8');
    mx.win.onClose();
    check(!fs.existsSync(xInstPath) && fs.existsSync(oldLegacyMirror),
      'P2-1 AE 关闭仅删除自身实例文件，旧固定名非自有镜像保留', { xGone: !fs.existsSync(xInstPath), mirrorKept: fs.existsSync(oldLegacyMirror) });
    try { fs.unlinkSync(oldLegacyMirror); } catch (e) {}

    const ma = runAeVm({ aepPath: AEP_A });
    const mb = runAeVm({ aepPath: AEP_B });
    const instFiles = fs.readdirSync(V3_DIR).filter(n => /^current_engineering_ae\.[A-Za-z0-9_-]+\.json$/.test(n));
    let instA = null, instB = null;
    for (const n of instFiles) {
      try {
        const o = JSON.parse(fs.readFileSync(path.join(V3_DIR, n), 'utf8'));
        if (path.resolve(o.filePath || '') === path.resolve(AEP_A)) instA = n;
        if (path.resolve(o.filePath || '') === path.resolve(AEP_B)) instB = n;
      } catch (e) {}
    }
    const mirrorObj = JSON.parse(fs.readFileSync(oldLegacyMirror, 'utf8'));
    check(instFiles.length === 2 && !!instA && !!instB && instA !== instB && mirrorObj.instanceId && mirrorObj.filePath &&
      path.resolve(mirrorObj.filePath) === path.resolve(AEP_B) && path.basename(instB) === 'current_engineering_ae.' + mirrorObj.instanceId + '.json',
      'P2-1 两 AE 实例同时运行各自状态文件并存（A/B 均可见），旧固定名镜像由最后写入实例拥有',
      { instFiles, instA, instB, mirrorInst: mirrorObj.instanceId });
    ma.win.onClose();
    const afterCloseA = fs.readdirSync(V3_DIR).filter(n => /^current_engineering_ae\.[A-Za-z0-9_-]+\.json$/.test(n));
    check(afterCloseA.length === 1 && afterCloseA[0] === instB && fs.existsSync(oldLegacyMirror) &&
      path.resolve(JSON.parse(fs.readFileSync(oldLegacyMirror, 'utf8')).filePath || '') === path.resolve(AEP_B),
      'P2-1 关闭 AE 实例 A 后 B 实例文件仍在，旧镜像属于 B 不被 A 删除', { afterCloseA, mirror: fs.existsSync(oldLegacyMirror) });
    mb.win.onClose();
    const afterCloseB = fs.readdirSync(V3_DIR).filter(n => /^current_engineering_ae\.[A-Za-z0-9_-]+\.json$/.test(n));
    check(afterCloseB.length === 0 && !fs.existsSync(oldLegacyMirror),
      'P2-1 关闭 AE 实例 B（镜像所有者）后实例文件与旧镜像均清理', { afterCloseB, mirror: fs.existsSync(oldLegacyMirror) });
  }

  // RC41: 旧面板会话残留回调空转/自取消，不影响新会话；状态 JSON 紧凑单行
  {
    const mx = runAeVm({ aepPath: AEP_A });
    const oldTick = findPendingTask(mx, '__pstQnStatusTick');
    const oldWd = findPendingTask(mx, '__pstQnStatusWatchdog');
    const statusRawX = fs.readFileSync(statusPath, 'utf8');
    const instRawX = fs.readFileSync(path.join(V3_DIR, 'current_engineering_ae.' + JSON.parse(statusRawX).instanceId + '.json'), 'utf8');
    check(statusRawX.endsWith('\n') && statusRawX.slice(0, -1).indexOf('\n') === -1 &&
      instRawX.endsWith('\n') && instRawX.slice(0, -1).indexOf('\n') === -1,
      'RC41 状态 JSON 紧凑单行（镜像与实例文件）');
    mx.test.startEngineeringStatus(); // 模拟同会话重开/重新启动面板状态
    const newTick = findPendingTask(mx, '__pstQnStatusTick');
    const newWd = findPendingTask(mx, '__pstQnStatusWatchdog');
    check(oldTick.cancelled === true && oldWd.cancelled === true && !!newTick && !!newWd &&
      !newTick.cancelled && !newWd.cancelled && newTick.code !== oldTick.code &&
      typeof oldTick.id === 'number' && typeof oldWd.id === 'number' &&
      typeof newTick.id === 'number' && newTick.id > 0 && typeof newWd.id === 'number' && newWd.id > 0 &&
      newTick.id !== oldTick.id && newWd.id !== oldWd.id && mx.badCancelCalls.length === 0,
      'RC42 新会话启动按数字 id 取消旧会话任务并安装新 gen 重复任务', { old: [oldTick.id, oldWd.id], now: [newTick.id, newWd.id] });
    const regX = mx.extGlobal.__pstQnStatusTimerRegistry;
    check(!!regX && regX.tickId === newTick.id && regX.watchdogId === newWd.id, 'RC42 registry 同步新会话数字 id', regX);
    const tasksBeforeOldCallback = mx.tasks.length;
    const cancelsBeforeOldCallback = mx.cancelledTasks.length;
    runTask(mx, oldTick);
    runTask(mx, oldWd);
    check(!newTick.cancelled && !newWd.cancelled && mx.tasks.length === tasksBeforeOldCallback &&
      mx.cancelledTasks.length === cancelsBeforeOldCallback && mx.badCancelCalls.length === 0,
      'RC41 旧会话残留 tick/watchdog 回调空转且不影响新会话任务');
    runMainTick(mx);
    check(fs.existsSync(statusPath), 'RC41 新会话 tick 正常上报状态（旧回调未破坏新会话）');
    mx.win.onClose();
    check(mx.badCancelCalls.length === 0, 'RC42 快速重开/关闭全程无字符串 cancelTask 调用');
  }

  // noteUpdatedAt & memo
  const notesPath = path.join(PROJECT, '.project_notes.json');
  const relOld = '03_AE合成工程\\01_主工程文件\\Test_AE_主合成_V01_凯文.aep';
  const relNew = '03_AE合成工程\\01_主工程文件\\Test_AE_主合成_V02_凯文.aep';
  writeFile(notesPath, JSON.stringify({
    version: 1,
    items: [
      { relPath: relOld, kind: 'AE', star: '', note: '旧多行\n第二行', updatedAt: '2026-12-15 11:00' },
      { relPath: '03_AE合成工程\\02_工程素材\\Other_V01.aep', kind: 'AE', star: '', note: '别条', updatedAt: '2026-12-16 09:00', noteUpdatedAt: '2026-12-16 09:00:05' }
    ]
  }, null, 2));
  const core = host.core;
  const T = {
    upsertProjectNote: (p, rel, kind, star, note) => vm1.test.bridgeMust('notes.set', { projectPath: p, relPath: rel, star, note, force: true }),
    clearStarForRel: (p, rel) => core.mutateNotesEx(p, relNew, 'AE', { star: 'main', note: '' }, { dropEmpty: true, clearStarOf: rel }),
    clearMainExcept: (p, rel) => { core.mutateNotesEx(p, rel, 'AE', { star: 'main', note: '' }, { dropEmpty: true, uniqueMain: true }); core.syncProjectMemo(p); }
  };
  T.upsertProjectNote(PROJECT, relOld, 'AE', 'main', '旧多行\n第二行');
  let notes = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
  let it = notes.items.find(x => x.relPath === relOld);
  check(it.star === 'main' && it.note === '旧多行\n第二行' && it.noteUpdatedAt === '2026-12-15 11:00' && it.updatedAt !== '2026-12-15 11:00',
    'AE 只改星标(备注未变)保留/回填旧 noteUpdatedAt', it);
  T.upsertProjectNote(PROJECT, relOld, 'AE', 'key', '旧多行\n第二行\n追加一行');
  it = JSON.parse(fs.readFileSync(notesPath, 'utf8')).items.find(x => x.relPath === relOld);
  check(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(it.noteUpdatedAt || ''), 'AE 备注文本变化写入秒级 noteUpdatedAt', it.noteUpdatedAt);
  const changedNua = it.noteUpdatedAt;
  T.upsertProjectNote(PROJECT, relOld, 'AE', 'test', '旧多行\n第二行\n追加一行');
  it = JSON.parse(fs.readFileSync(notesPath, 'utf8')).items.find(x => x.relPath === relOld);
  check(it.noteUpdatedAt === changedNua, 'AE 备注未变仅改星标保留 noteUpdatedAt', it);
  T.upsertProjectNote(PROJECT, relNew, 'AE', 'main', '');
  const newIt = JSON.parse(fs.readFileSync(notesPath, 'utf8')).items.find(x => x.relPath === relNew);
  check(!('noteUpdatedAt' in newIt), 'AE 仅星标无备注条目不写 noteUpdatedAt', newIt);
  // clearStarForRel backfill
  T.upsertProjectNote(PROJECT, relOld, 'AE', 'main', '旧多行\n第二行\n追加一行');
  notes = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
  for (const x of notes.items) {
    if (x.relPath === relOld) { delete x.noteUpdatedAt; x.star = 'main'; x.updatedAt = '2026-12-14 08:00'; }
  }
  writeFile(notesPath, JSON.stringify(notes, null, 2));
  T.clearStarForRel(PROJECT, relOld);
  it = JSON.parse(fs.readFileSync(notesPath, 'utf8')).items.find(x => x.relPath === relOld);
  check(it.star === '' && it.note === '旧多行\n第二行\n追加一行' && it.noteUpdatedAt === '2026-12-14 08:00' && it.updatedAt !== '2026-12-14 08:00',
    'AE clearStarForRel 摘星保留备注并回填旧 noteUpdatedAt', it);
  // clearMainExcept preserves noteUpdatedAt
  T.upsertProjectNote(PROJECT, relOld, 'AE', 'main', '旧多行\n第二行\n追加一行');
  notes = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
  const preserved = '2026-12-13 12:34:56';
  for (const x of notes.items) { if (x.relPath === relOld) x.noteUpdatedAt = preserved; }
  writeFile(notesPath, JSON.stringify(notes, null, 2));
  T.clearMainExcept(PROJECT, relNew);
  it = JSON.parse(fs.readFileSync(notesPath, 'utf8')).items.find(x => x.relPath === relOld);
  check(it.star === '' && it.noteUpdatedAt === preserved && it.updatedAt !== '2026-12-13 12:34:56',
    'AE clearMainExcept 降级主工程不改 noteUpdatedAt', it);
  const memo = fs.readFileSync(path.join(PROJECT, '工程备忘.txt'), 'utf8');
  check(memo.indexOf('项目重点工程与版本备忘') !== -1 && memo.indexOf('追加一行') !== -1 && memo.indexOf(relOld) !== -1 && memo.indexOf('noteUpdatedAt') === -1,
    'AE 工程备忘.txt 格式保持且不混入 noteUpdatedAt');

  // UI save current note button integration (uses actual closures in stub ScriptUI)
  vm1.app.project = vm1.projectState;
  vm1.projectState.file = new FileStub(AEP_A);
  // reload from disk baseline matching loaded note: find and set current note edit / star selection then click save button
  writeFile(notesPath, JSON.stringify({
    version: 1,
    items: [{ relPath: relOld, kind: 'AE', star: 'key', note: '基线备注', updatedAt: '2026-12-10 10:00', noteUpdatedAt: '2026-12-10 10:00:05' }]
  }, null, 2));
  // trigger a refreshState through refresh button click? Instead rebuild fresh VM with matching disk baseline
  vm1.win.onClose();
  const vm2 = runAeVm({ aepPath: AEP_A });
  // locate current note edittext/star dropdown via tree walk: find button 存备忘; sibling group has edittext & dropdown
  const btnSaveCur = vm2.win.findButton('存备忘');
  check(!!btnSaveCur && typeof btnSaveCur.onClick === 'function', 'AE 面板包含「存备忘」按钮');
  // find the edittext whose initial/current text equals baseline note
  function findAll(el, type, out) {
    out = out || [];
    if (el.type === type) out.push(el);
    (el.children || []).forEach(c => findAll(c, type, out));
    return out;
  }
  const edits = findAll(vm2.win, 'edittext');
  const noteEdit = edits.find(e => e.text === '基线备注');
  check(!!noteEdit, 'AE 面板载入当前工程既有备注到编辑框（stub ScriptUI）');
  if (noteEdit) {
    noteEdit.text = '基线备注\nUI 追加一行';
    btnSaveCur.onClick();
    const notes2 = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
    const saved = notes2.items.find(x => x.relPath === relOld);
    check(!!saved && saved.note === '基线备注\nUI 追加一行' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(saved.noteUpdatedAt || ''),
      'AE 点击「存备忘」触发 upsert 并刷新 noteUpdatedAt', saved);
  }

  // ===== RC45（复核修订）：外部恢复入口 / 真实关闭面板语义 / visible 信号 / 面板事件加固 / scheduled code 单行语法校验 =====
  const vm3 = runAeVm({ aepPath: AEP_A });
  check(typeof vm3.extGlobal.__pstQnStatusExternalState === 'function' &&
    typeof vm3.extGlobal.__pstQnStatusExternalRevive === 'function',
    'RC45 插件启动后在 $.global 暴露 ExternalState / ExternalRevive');
  const extState0 = typeof vm3.extGlobal.__pstQnStatusExternalState === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalState() : null;
  check(!!extState0 && extState0.ok === true && extState0.active === true &&
    extState0.visible === 'true' &&
    typeof extState0.gen === 'string' && extState0.gen.length > 0 &&
    typeof extState0.tickAgeMs === 'number' && extState0.tickAgeMs >= 0 && extState0.tickAgeMs < 5000 &&
    typeof extState0.statusPath === 'string' && extState0.statusPath.length > 0,
    'RC45 ExternalState 返回会话存活/visible/心跳年龄/状态文件路径', extState0);
  check(!!extState0 &&
    typeof extState0.watchdogAgeMs === 'number' &&
    typeof extState0.tickRepeatOk === 'boolean' && typeof extState0.watchdogRepeatOk === 'boolean' &&
    typeof extState0.oneShotPending === 'boolean' && typeof extState0.watchdogPending === 'boolean' &&
    typeof extState0.tickBusy === 'boolean' &&
    typeof extState0.probeCount === 'number' && typeof extState0.lastProbeAt === 'number' &&
    typeof extState0.lastProbeTag === 'string' && typeof extState0.pendingProbes === 'number' &&
    typeof extState0.lastDocSwitchAt === 'number' && typeof extState0.bootProbeDone === 'boolean' &&
    typeof extState0.probePulseFireCount === 'number' &&
    typeof extState0.taskState === 'string' && extState0.taskState.indexOf('tick=') === 0 &&
    extState0.taskState.indexOf(',wd=') !== -1 && extState0.taskState.indexOf(',probes=') !== -1,
    'RC46 ExternalState 附加 watchdog/调度任务诊断字段（watchdogAgeMs/taskState/probes 等）', extState0);
  const tickBeforeFresh = findPendingTask(vm3, '__pstQnStatusTick');
  const revHealthy = typeof vm3.extGlobal.__pstQnStatusExternalRevive === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalRevive('stub-healthy') : null;
  const tickAfterFresh = findPendingTask(vm3, '__pstQnStatusTick');
  check(revHealthy === false && !!tickBeforeFresh && !!tickAfterFresh && tickAfterFresh.id === tickBeforeFresh.id,
    'RC45 ExternalRevive 心跳新鲜时跳过不打扰现有任务', { revHealthy, before: tickBeforeFresh && tickBeforeFresh.id, after: tickAfterFresh && tickAfterFresh.id });
  // busy 分支（复核漏测 J4）：即使 force=true，已有新鲜 tick 在执行中也不打断
  const tickBeforeBusy = findPendingTask(vm3, '__pstQnStatusTick');
  const wdBeforeBusy = findPendingTask(vm3, '__pstQnStatusWatchdog');
  vm3.test.setBusyForTest();
  const extStateBusy = vm3.extGlobal.__pstQnStatusExternalState();
  const revBusy = vm3.extGlobal.__pstQnStatusExternalRevive('stub-busy', true);
  const tickAfterBusy = findPendingTask(vm3, '__pstQnStatusTick');
  const wdAfterBusy = findPendingTask(vm3, '__pstQnStatusWatchdog');
  check(!!extStateBusy && extStateBusy.busy === true && revBusy === false &&
    !!tickBeforeBusy && !!tickAfterBusy && tickAfterBusy.id === tickBeforeBusy.id && !tickAfterBusy.cancelled &&
    !!wdBeforeBusy && !!wdAfterBusy && wdAfterBusy.id === wdBeforeBusy.id && !wdAfterBusy.cancelled,
    'RC45 ExternalRevive busy-fresh 时跳过（force 也不打断当前 tick）', { revBusy, tickBeforeBusy: tickBeforeBusy && tickBeforeBusy.id, tickAfterBusy: tickAfterBusy && tickAfterBusy.id });
  vm3.test.clearBusyForTest();
  const oldTick3 = findPendingTask(vm3, '__pstQnStatusTick');
  const oldWd3 = findPendingTask(vm3, '__pstQnStatusWatchdog');
  const genBefore3 = extState0 ? extState0.gen : '';
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 8);
  const revForced = typeof vm3.extGlobal.__pstQnStatusExternalRevive === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalRevive('stub-forced', true) : null;
  const extState1 = typeof vm3.extGlobal.__pstQnStatusExternalState === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalState() : null;
  check(revForced === true && !!extState1 && extState1.active === true && extState1.gen !== genBefore3 &&
    typeof extState1.tickAgeMs === 'number' && extState1.tickAgeMs >= 0 && extState1.tickAgeMs < 3000 &&
    !!oldTick3 && oldTick3.cancelled === true && !!oldWd3 && oldWd3.cancelled === true && vm3.badCancelCalls.length === 0,
    'RC45 ExternalRevive 强制重挂：轮换 gen/取消旧数字任务/立即补 tick', { revForced, genBefore3, extState1, bad: vm3.badCancelCalls });
  check(!!extState1 &&
    typeof extState1.taskState === 'string' && extState1.taskState.indexOf('tick=') === 0 &&
    typeof extState1.watchdogAgeMs === 'number' && extState1.watchdogAgeMs >= -1 &&
    typeof extState1.probeCount === 'number' && extState1.probeCount >= 0 &&
    typeof extState1.lastProbeAt === 'number' && extState1.lastProbeAt >= 0 &&
    typeof extState1.pendingProbes === 'number' && extState1.pendingProbes >= 0 &&
    typeof extState1.tickRepeatOk === 'boolean' && typeof extState1.bootProbeDone === 'boolean',
    'RC46 ExternalRevive 后 ExternalState 附加诊断字段随新会话刷新', { taskState: extState1 && extState1.taskState, wdAge: extState1 && extState1.watchdogAgeMs, probes: extState1 && extState1.probeCount });
  const newTick3 = findPendingTask(vm3, '__pstQnStatusTick');
  const newWd3 = findPendingTask(vm3, '__pstQnStatusWatchdog');
  check(!!newTick3 && newTick3.repeat === true && !!oldTick3 && newTick3.id !== oldTick3.id &&
    !!newWd3 && newWd3.repeat === true && newWd3.code !== newTick3.code,
    'RC45 ExternalRevive 后重新挂上 repeat tick/watchdog 数字任务', { newTick: newTick3 && newTick3.id, newWd: newWd3 && newWd3.id });
  // reportCurrentEngineering(true) 真正落盘（复核漏测 J8）：删除状态文件后强制重挂应重新写出
  const statusPath3 = extState0 ? extState0.statusPath : '';
  let statusExistedBefore3 = false;
  try {
    statusExistedBefore3 = !!statusPath3 && fs.existsSync(statusPath3);
    if (statusExistedBefore3) fs.unlinkSync(statusPath3);
  } catch (eDel3) {}
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 6);
  const revPersist3 = typeof vm3.extGlobal.__pstQnStatusExternalRevive === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalRevive('stub-persist', true) : null;
  let persistedObj3 = null;
  try {
    if (statusPath3 && fs.existsSync(statusPath3)) {
      const rawP3 = fs.readFileSync(statusPath3, 'utf8').replace(/^\uFEFF/, '');
      persistedObj3 = JSON.parse(rawP3);
    }
  } catch (eReadP3) {}
  check(statusExistedBefore3 && revPersist3 === true && !!persistedObj3 && persistedObj3.host === 'ae' &&
    String(persistedObj3.filePath || '').toLowerCase().indexOf('test_ae_') !== -1 &&
    typeof persistedObj3.updatedAtMs === 'number' && Math.abs(persistedObj3.updatedAtMs - Date.now()) < 15000,
    'RC45 ExternalRevive 内 reportCurrentEngineering(true) 删除后重新落盘状态文件', { revPersist3, statusPath3, persistedObj3 });
  let badSchedCode3 = null;
  for (let ti = 0; ti < vm3.tasks.length; ti++) {
    const code3 = String(vm3.tasks[ti].code || '');
    if (code3.indexOf('\n') !== -1 || code3.indexOf('\r') !== -1 || /[^\x00-\x7f]/.test(code3)) {
      badSchedCode3 = { id: vm3.tasks[ti].id, part: 'chars', head: code3.slice(0, 120) };
      break;
    }
    try { new vm.Script(code3, { filename: 'sched-' + vm3.tasks[ti].id + '.js' }); } catch (eSyn3) {
      badSchedCode3 = { id: vm3.tasks[ti].id, part: 'syntax', err: eSyn3.message };
      break;
    }
  }
  check(!badSchedCode3, 'RC45 scheduleTask 代码全部单行纯 ASCII 且语法合法（非「行 29 应为：)」来源）', badSchedCode3);
  let resizeThrew3 = false;
  const layoutOrig3 = vm3.win.layout;
  try {
    vm3.win.layout = { layout() {}, resize() { throw new Error('layout boom'); } };
    vm3.win.onResize.call(vm3.win);
  } catch (eResize3) {
    resizeThrew3 = true;
  }
  vm3.win.layout = layoutOrig3;
  check(!resizeThrew3, 'RC45 win.onResize 中 layout.resize 抛异常被吞掉不冒泡');
  // 真实语义（复核 P1-2）：停靠面板关闭不触发 onClose/stop，_qnStatusActive 仍为 true；靠 visible 信号保守拒绝外部恢复
  const tickBeforeHidden3 = findPendingTask(vm3, '__pstQnStatusTick');
  vm3.win.visible = false;
  vm3.win.shown = false;
  const extStateHidden3 = typeof vm3.extGlobal.__pstQnStatusExternalState === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalState() : null;
  const revHidden3 = typeof vm3.extGlobal.__pstQnStatusExternalRevive === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalRevive('stub-panel-hidden', true) : null;
  const tickAfterHidden3 = findPendingTask(vm3, '__pstQnStatusTick');
  check(!!extStateHidden3 && extStateHidden3.ok === true && extStateHidden3.active === true &&
    extStateHidden3.visible === 'false' && revHidden3 === false &&
    !!tickBeforeHidden3 && !!tickAfterHidden3 && tickAfterHidden3.id === tickBeforeHidden3.id && !tickAfterHidden3.cancelled,
    'RC45 关闭面板语义：active 仍 true、visible=false 时 ExternalRevive 拒绝且不重挂', { extStateHidden3, revHidden3 });
  // visible 未知（宿主未暴露 visible/shown）也不得自动恢复
  let visibleReadThrew3 = false;
  try {
    delete vm3.win.visible;
    delete vm3.win.shown;
  } catch (eDelVis3) { visibleReadThrew3 = true; }
  const extStateUnknown3 = typeof vm3.extGlobal.__pstQnStatusExternalState === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalState() : null;
  const revUnknown3 = typeof vm3.extGlobal.__pstQnStatusExternalRevive === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalRevive('stub-visible-unknown', true) : null;
  const tickAfterUnknown3 = findPendingTask(vm3, '__pstQnStatusTick');
  check(!visibleReadThrew3 && !!extStateUnknown3 && extStateUnknown3.ok === true && extStateUnknown3.active === true &&
    extStateUnknown3.visible === 'unknown' && revUnknown3 === false &&
    !!tickAfterUnknown3 && tickAfterUnknown3.id === tickBeforeHidden3.id && !tickAfterUnknown3.cancelled,
    'RC45 visible=unknown 时 ExternalState 容错且 ExternalRevive 拒绝', { extStateUnknown3, revUnknown3 });
  // 显式 stopEngineeringStatus（脚本卸载/真正销毁）后才 active=false 且拒绝
  vm3.test.stopEngineeringStatus(true);
  const extStateStopped = typeof vm3.extGlobal.__pstQnStatusExternalState === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalState() : null;
  const revStopped = typeof vm3.extGlobal.__pstQnStatusExternalRevive === 'function'
    ? vm3.extGlobal.__pstQnStatusExternalRevive('stub-stopped', true) : null;
  check(!!extStateStopped && extStateStopped.ok === true && extStateStopped.active === false &&
    revStopped === false, 'RC45 显式 stopEngineeringStatus 后 active=false 且 ExternalRevive 拒绝', { extStateStopped, revStopped });
  // P3-4 / R2-P3-7：dlg.onResize 行为测试（让 this.layout.resize() 抛错，断言不向上抛且写 debug 日志）
  {
    const debugOn = path.join(TMP, 'temp', 'pst-ae-status-debug.on');
    const debugLog = path.join(TMP, 'temp', 'pst-ae-status-debug.log');
    try { fs.unlinkSync(debugLog); } catch (eDelLog0) {}
    writeFile(debugOn, '1');
    let popupErr = null;
    let openOk = false;
    let dlgObj = null;
    try {
      const openPopup = vm3.extGlobal.__pstTestOpenNotePopup || vm3.sandbox.__pstTestOpenNotePopup;
      if (typeof openPopup === 'function') {
        openPopup('测试备注弹窗', 'abc', function () {});
        openOk = true;
        dlgObj = vm3.extGlobal.__pstTestLastNoteDlg || vm3.sandbox.__pstTestLastNoteDlg || null;
      }
    } catch (ePopup) { popupErr = ePopup; }
    let resizeThrew = null;
    let resizeOnResizingThrew = null;
    const origResize = dlgObj && dlgObj.layout ? dlgObj.layout.resize : null;
    if (dlgObj && dlgObj.layout) dlgObj.layout.resize = function () { throw new Error('layout boom'); };
    try { if (dlgObj && typeof dlgObj.onResize === 'function') dlgObj.onResize.call(dlgObj); } catch (eRz1) { resizeThrew = eRz1; }
    try { if (dlgObj && typeof dlgObj.onResizing === 'function') dlgObj.onResizing.call(dlgObj); } catch (eRz2) { resizeOnResizingThrew = eRz2; }
    if (dlgObj && dlgObj.layout && origResize) dlgObj.layout.resize = origResize;
    let debugText = '';
    try { debugText = fs.readFileSync(debugLog, 'utf8'); } catch (eReadLog) {}
    try { fs.unlinkSync(debugOn); } catch (eDelOn) {}
    try { fs.unlinkSync(debugLog); } catch (eDelLog) {}
    check(openOk && !popupErr && !!dlgObj && typeof dlgObj.onResize === 'function' &&
      dlgObj.onResizing === dlgObj.onResize &&
      !resizeThrew && !resizeOnResizingThrew &&
      /\[panel\] dlg-resize-err=layout boom/.test(debugText),
      'R2-P3-7 dlg.onResize/onResizing 行为测试：layout.resize() 抛错被吞且写 [panel] dlg-resize-err 日志（不向上抛）',
      { openOk, popupErr: popupErr && String(popupErr.message || popupErr), hasDlg: !!dlgObj, resizeThrew: resizeThrew && String(resizeThrew.message || resizeThrew), debugText: debugText.slice(-200) });
  }
  check(fs.readFileSync(AE_PATH, 'utf8').indexOf('_qnStatusPanelVisibleSignal') !== -1,
    'RC45 visible 信号 _qnStatusPanelVisibleSignal 实现存在');

  const passed = results.filter(r => r.ok).length;
  console.log('RESULT ' + passed + '/' + results.length + ' PASS');
  exitCode = passed === results.length ? 0 : 1;
} catch (e) {
  console.error(e && e.stack || e);
  check(false, 'AE stub 测试异常中止', e && e.message || String(e));
  console.log('RESULT ' + results.filter(r => r.ok).length + '/' + results.length + ' PASS');
  exitCode = 1;
} finally {
  if (host) host.stop();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}
process.exit(exitCode);
