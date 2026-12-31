#!/usr/bin/env node
/* 核心端到端测试：在隔离的临时目录里启动真实 Electron。
 * node scripts/run-core-e2e.js [phase...]
 * PST_CORE_SHOTS 指定截图目录；PST_CORE_PERF_ROOT 指定性能用模拟库（只读）。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const AE = '03_AE合成工程\\01_主工程文件';
const OUT = '06_EXPORT输出成片\\03_FINAL最终交付版';
const REL = AE + '\\片头_1201.aep';
const REL2 = AE + '\\片尾_1201.aep';
const A = 'P001_20261201_客户甲_项目一', B = 'P002_20261202_客户乙_项目二';
const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body == null ? 'x' : (typeof body === 'string' ? body : JSON.stringify(body))); return f; };
const notesBody = (note, rel) => ({ version: 1, items: [{ relPath: rel || REL, kind: 'AE', star: '', note, updatedAt: '2026-12-01 10:00' }] });

const C = 'P001_20261203_客户丙_项目三';
const RESTART = { drafts: 'draftsAgain' };
const MOV1 = OUT + '\\成片一.mp4', MOV2 = OUT + '\\成片二.mp4';
function linkOutput(p, id, rel) {
  const L = require(path.join(appDir, 'ledger-core'));
  L.appendEvents(p, [L.buildOutputEvent({ id, at: Date.now(), host: 'ae', action: 'film_final', state: 'confirmed', linkedBy: 'auto',
    source: { relPath: REL, kind: 'AE', contentName: '片头', version: '简洁' }, produced: { kind: 'file', relPath: rel, size: 1, mtimeMs: Date.now() } })]);
}
const SETUP = {
  drafts(root) {
    const p = path.join(root, A);
    for (const r of [REL, REL2, MOV1, MOV2]) put(path.join(p, r));
    put(path.join(root, B, REL));
    linkOutput(p, 'o1', MOV1);
    return p;
  },
  dup(root) {
    put(path.join(root, A, REL));
    put(path.join(root, C, REL));
    put(path.join(root, '归档', A, REL));
    put(path.join(root, '老片子', '.project_spec.json'), { projectName: '老片子' });
    put(path.join(root, '老片子', '素材', '旧工程.aep'));
    return path.join(root, A);
  },
  conflict(root) { put(path.join(root, A, REL)); put(path.join(root, A, '.project_notes.json'), notesBody('初始')); return path.join(root, A); },
  sync(root) { put(path.join(root, A, REL)); put(path.join(root, B, REL)); return path.join(root, A); }
};

if (!process.versions.electron) {
  const { spawnSync } = require('child_process');
  const only = process.argv.slice(2);
  const phases = process.env.PST_CORE_PERF_ROOT ? ['perf'] : Object.keys(SETUP).filter((k) => !only.length || only.includes(k));
  let code = 0;
  for (const phase of phases) {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pst-ce2e-')));
    const ud = path.join(base, 'userdata');
    const root = phase === 'perf' ? path.resolve(process.env.PST_CORE_PERF_ROOT) : path.join(base, 'root');
    const last = phase === 'perf' ? path.join(root, fs.readdirSync(root).find((d) => d[0] === 'P')) : SETUP[phase](root);
    put(path.join(ud, 'config.json'), { projectsRoot: root, lastProjectPath: last, onboardingCompleted: true, globalShortcut: false });
    const env = Object.assign({}, process.env);
    for (const k of Object.keys(env)) if (/^PST_/.test(k) && k !== 'PST_CORE_SHOTS') delete env[k];
    Object.assign(env, { PST_USER_DATA: ud, PST_TEST_ROOT: root, PST_DEMO_DEST: path.join(base, 'demo'), PST_PLUGIN_TARGET_OVERRIDE: path.join(base, 'plugins'),
      PST_QUICKNOTE_STATUS_DIR: path.join(base, 'status'), PST_CORE_E2E: phase });
    console.log('--- ' + phase);
    for (const run of RESTART[phase] ? [phase, RESTART[phase]] : [phase]) {
      env.PST_CORE_E2E = run;
      const r = spawnSync(require('electron'), [__filename], { cwd: appDir, env, stdio: 'inherit', timeout: 240000 });
      if (r.status !== 0) { code = 1; console.log('phase failed: ' + run + ' exit=' + r.status); break; }
    }
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
  console.log('RESULT ' + (code ? 'FAIL' : 'PASS'));
  process.exit(code);
}

/* ---------------- Electron 侧 ---------------- */
const { app, BrowserWindow } = require('electron');
const root = process.env.PST_TEST_ROOT, ud = process.env.PST_USER_DATA;
const pa = path.join(root, A), pb = path.join(root, B);
let failed = 0;
const check = (c, m, d) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + m + (!c && d !== undefined ? ' :: ' + String(JSON.stringify(d)).slice(0, 600) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let win, qn;
const js = (s) => win.webContents.executeJavaScript(s);
const qjs = (s) => qn.webContents.executeJavaScript(s);
async function waitFor(fn, ms) {
  const end = Date.now() + (ms || 8000);
  while (Date.now() < end) { try { if (await fn()) return true; } catch (e) { /* 页面尚未就绪 */ } await sleep(50); }
  return false;
}
const has = (sel) => js(`!!document.querySelector(${J(sel)})`);
const click = (sel) => js(`document.querySelector(${J(sel)}).click()`);
const findWin = (re) => BrowserWindow.getAllWindows().find((w) => re.test(w.webContents.getURL()));
async function shot(name, w) {
  const d = process.env.PST_CORE_SHOTS;
  if (!d) return;
  fs.mkdirSync(d, { recursive: true });
  await sleep(400);
  fs.writeFileSync(path.join(d, name + '.png'), ((await (w || win).webContents.capturePage())).toPNG());
}
async function needQn() {
  await waitFor(() => (qn = findWin(/quicknote-panel\.html/)), 15000);
  await waitFor(() => qjs('!!window.qnApi'));
  await qjs('window.__last=null; window.qnApi.onState(function(s){window.__last=s;}); true');
}
const qnNote = () => qjs('(window.__last && window.__last.engineering[0] || {}).note');

const phases = {
  async drafts() {
    win.show(); win.focus();
    const key = path.join(pa, REL);
    const relRows = () => js("document.querySelectorAll('[data-act=\"open-related-out\"]').length");
    const type = (id, text) => js(`(function(){var t=document.getElementById(${J(id)});t.focus();t.value=${J(text)};t.dispatchEvent(new Event('input',{bubbles:true}));t.setSelectionRange(2,4);window.__old=t;return true;})()`);
    const editor = (id) => js(`(function(){var t=document.getElementById(${J(id)});return t&&{v:t.value,focus:document.activeElement===t,s:t.selectionStart,e:t.selectionEnd,redrawn:t!==window.__old};})()`);
    const stored = () => Object.values(global.__pstCore.listDrafts()).map((d) => d.text);

    await js(`openProject('P001')`);
    await click('.navi[data-page="recent"]');
    await js(`window.__pst.apply({page:'recent', select:${J(key)}})`);
    check(await waitFor(async () => (await relRows()) === 1), '离开详情后相关产出仍显示');
    linkOutput(pa, 'o2', MOV2);
    check(await waitFor(async () => (await relRows()) === 2), '离开详情后外部追加台账，相关产出更新');

    // 输入法组字期间推迟重绘
    await type('note-edit', '组字中的内容');
    await js("window.__old.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))");
    put(path.join(pa, '.project_notes.json'), notesBody('外部备注', REL2));
    await sleep(1200);
    check(!(await editor('note-edit')).redrawn, '组字期间不重绘');
    await js("window.__old.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))");
    check(await waitFor(async () => (await editor('note-edit')).redrawn), '组字结束后补做重绘');
    let ed = await editor('note-edit');
    check(ed.v === '组字中的内容' && ed.focus && ed.s === 2 && ed.e === 4, '重绘后工程备注的文字、焦点、光标保留', ed);

    // 模拟未触发失焦保存就离开编辑框
    await js('suppressNoteFocusSave=true');
    await js("window.__pst.apply({page:'recent', recentView:'outputs'}); loadRecentOutputs(true).then(()=>true)");
    await js('suppressNoteFocusSave=false');
    check(await waitFor(() => has('.recent-out-row[data-out-key]')), '最近产出已加载');
    await click('.recent-out-row[data-out-key]');
    check(await waitFor(() => has('#output-note-edit')), '可编辑产出备注');
    await type('output-note-edit', '产出备注草稿');
    const payload = await js('window.api.getRecentOutputs({force:true})');
    payload.seq = (payload.seq || 0) + 1000; payload.generatedAt = Date.now() + 1000;
    win.webContents.send('recentOutputs:updated', payload);
    check(await waitFor(async () => (await editor('output-note-edit')).redrawn), '推送触发重绘');
    ed = await editor('output-note-edit');
    check(ed.v === '产出备注草稿' && ed.focus && ed.s === 2 && ed.e === 4, '推送后产出备注的文字、焦点、光标保留', ed);
    check(await waitFor(() => stored().includes('产出备注草稿') && stored().includes('组字中的内容')), '主窗口草稿已写入草稿库', stored());

    await js("suppressNoteFocusSave=true; window.__pst.apply({page:'all'}).then(()=>{suppressNoteFocusSave=false;})");
    await needQn();
    const focusOn = async (rel) => {
      const t = Date.now();
      put(path.join(process.env.PST_QUICKNOTE_STATUS_DIR, 'current_engineering_ae.json'), { host: 'ae', filePath: path.join(pa, rel), updatedAt: new Date(t).toISOString(), updatedAtMs: t });
      return waitFor(() => qjs(`document.getElementById('qn-target').value===${J(rel)}`), 10000);
    };
    const qv = () => qjs("document.getElementById('qn-note-input').value");
    const qtype = (text) => qjs(`(function(){var t=document.getElementById('qn-note-input');t.value=${J(text)};t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    check(await focusOn(REL), '悬浮球跟随第一个工程');
    await qtype('悬浮球草稿');
    check(await focusOn(REL2), '悬浮球跟随第二个工程');
    check((await qv()) === '', '切换后输入框不带入上一个工程的内容');
    check(await qjs("!document.getElementById('qn-draft-bar').hidden && document.getElementById('qn-draft-bar').textContent.includes('上一个工程的草稿已保留')"), '提示草稿已保留');
    if (process.env.PST_CORE_SHOTS) { await qjs('window.qnApi.openPanel().then(()=>true)'); await shot('qn-draft-bar', qn); }
    check(await focusOn(REL), '切回第一个工程');
    check((await qv()) === '悬浮球草稿', '切回后草稿还在');
    await focusOn(REL2);
    await qjs("document.getElementById('qn-draft-back').click()");
    check(await waitFor(async () => (await qv()) === '悬浮球草稿'), '可通过入口返回草稿');
    await qtype('临时内容');
    await qjs('window.__qn.submit().then(()=>true)');
    check(await waitFor(() => fs.readFileSync(path.join(pa, '.project_notes.json'), 'utf8').includes('临时内容')), '提交写入绑定的工程');
    const items = JSON.parse(fs.readFileSync(path.join(pa, '.project_notes.json'), 'utf8')).items;
    check(items.find((i) => i.relPath === REL).note === '临时内容' && items.find((i) => i.relPath === REL2).note === '外部备注', '没有写到切换后的工程', items);
    check(await waitFor(() => !stored().includes('临时内容') && !stored().includes('悬浮球草稿')), '保存成功后删除草稿', stored());
    await qtype('重启后的悬浮球草稿');
    check(await waitFor(() => stored().includes('重启后的悬浮球草稿')), '悬浮球草稿已写入草稿库');
  },
  async draftsAgain() {
    win.show(); win.focus();
    await js(`window.__pst.apply({page:'recent', select:${J(path.join(pa, REL))}})`);
    check((await js("document.getElementById('note-edit').value")) === '组字中的内容', '重启后工程备注草稿还在');
    // 草稿基线为空，磁盘上已有内容：应走冲突确认
    await js("window.__asked=0; window.confirm=function(){window.__asked++;return false;}; saveNote(false).then(()=>true)");
    check((await js('window.__asked')) === 1 && (await js("document.getElementById('note-edit').value")) === '临时内容', '恢复的草稿沿用原基线做冲突检测');
    check(!Object.values(global.__pstCore.listDrafts()).some((d) => d.text === '组字中的内容'), '放弃后删除草稿');

    await js("window.__pst.apply({page:'recent', recentView:'outputs'}); loadRecentOutputs(true).then(()=>true)");
    await waitFor(() => has('.recent-out-row[data-out-key]'));
    const full = await js('S.recentOutputs.rows[0].fullPath');
    await js(`window.api.saveOutputNote(${J({ projectPath: pa, filePath: full, note: '别处写的' })})`);
    await js('loadRecentOutputs(true).then(()=>true)');
    await click('.recent-out-row[data-out-key]');
    check(await waitFor(() => js("(document.getElementById('output-note-edit')||{}).value==='产出备注草稿'")), '重启后产出备注草稿还在');
    await js('window.__asked=0; saveOutputNote(false).then(()=>true)');
    check((await js('window.__asked')) === 1 && (await js("document.getElementById('output-note-edit').value")) === '别处写的', '产出备注草稿同样做冲突检测');

    await needQn();
    const back = () => qjs("document.getElementById('qn-note-input').value==='重启后的悬浮球草稿'");
    check(await waitFor(async () => (await back()) || qjs("!document.getElementById('qn-draft-bar').hidden"), 10000), '重启后能找到悬浮球草稿');
    if (!(await back())) await qjs("document.getElementById('qn-draft-back').click()");
    check(await waitFor(back), '重启后悬浮球草稿还在');
  },
  async conflict() {
    win.show(); win.focus();
    const file = path.join(pa, '.project_notes.json');
    const disk = () => JSON.parse(fs.readFileSync(file, 'utf8')).items[0].note;
    const external = (note) => js(`window.api.saveNote(${J({ projectPath: pa, relPath: REL, kind: 'AE', note, force: true })})`);
    const shown = () => js("document.getElementById('note-edit').value");
    const type = (t) => js(`(function(){var e=document.getElementById('note-edit');e.value=${J(t)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    // 点保存按钮时，失焦和点击会先后排入两次保存
    const twice = (answer) => js(`window.__asked=0; window.confirm=function(){window.__asked++;return ${answer};}; saveNote(true); saveNote(false).then(()=>window.__asked)`);
    await js(`window.__pst.apply({page:'recent', select:${J(path.join(pa, REL))}})`);
    check(await waitFor(async () => (await shown()) === '初始'), '打开备注');
    await type('我的输入');
    await external('别处一');
    let asked = await twice(false);
    check(asked === 1 && disk() === '别处一' && (await shown()) === '别处一', '排队的重复保存不会绕过已取消的冲突', { asked, disk: disk() });
    await type('我的输入二');
    await external('别处二');
    asked = await twice(true);
    check(asked === 1 && disk() === '我的输入二', '确认覆盖后排队保存不重复询问', { asked, disk: disk() });
    await type('连续一');
    asked = await js(`window.__asked=0; saveNote(true); document.getElementById('note-edit').value='连续二'; saveNote(false).then(()=>window.__asked)`);
    check(asked === 0 && disk() === '连续二', '连续保存沿用刚写入的基线', { asked, disk: disk() });
  },
  async dup() {
    const pc = path.join(root, C), copy = path.join(root, '归档', A);
    win.show(); win.focus();
    const list = await js('window.__pst.projectList()');
    const ida = list.find((p) => p.path === pa).id, idc = list.find((p) => p.path === pc).id;
    check(list.length === 3 && ida !== idc, '两个同编号项目和老项目都显示', list);
    const sel = (attr, id) => '[' + attr + '=' + J(id) + ']';
    await js("window.__pst.apply({page:'all', wallMode:'cards'})");
    const marks = await js("Array.from(document.querySelectorAll('.wcard .dup-code')).map(e=>e.title)");
    check(marks.length === 2 && marks.some((t) => t.includes(pa)) && marks.some((t) => t.includes(pc)), '卡片显示编号重复标记并提示另一路径', marks);
    check(!(await js("document.body.innerText.includes('P001~') || document.body.innerText.includes('L~')")), '卡片只显示编号');
    await shot('dup-cards');
    await js("window.__pst.apply({page:'all', wallMode:'list', wallGroup:'month'})");
    check(await js("document.querySelectorAll('.wrow').length===3 && document.querySelectorAll('.wrow .dup-code').length===2"), '列表按月分组可处理空日期');
    await shot('dup-list');

    const noteOf = (p) => { try { return JSON.parse(fs.readFileSync(path.join(p, '.project_notes.json'), 'utf8')).items[0].note; } catch (e) { return ''; } };
    for (const [id, p, text] of [[idc, pc, '丙的备注'], [ida, pa, '甲的备注']]) {
      await js("window.__pst.apply({page:'all', wallMode:'cards'})");
      await click('.wcard-go' + sel('data-proj', id));
      check(await waitFor(() => js(`S.page==='detail' && S.detail && S.detail.path===${J(p)}`)), '分别打开详情：' + path.basename(p));
      check(await js("document.querySelector('.phead-num').textContent==='P001' && !!document.querySelector('.dup-code')"), '详情页显示编号和重复标记');
      if (p === pc) {
        await click('.btn' + sel('data-act', 'set-active') + sel('data-id', id));
        check(await waitFor(() => JSON.parse(fs.readFileSync(path.join(ud, 'config.json'), 'utf8')).lastProjectPath === pc), '可把第二个同编号项目设为当前');
      }
      await js(`window.__pst.apply({detailSelected:${J(path.join(p, REL))}})`);
      check(await waitFor(() => has('#note-edit')), '详情页可编辑备注');
      await js(`(function(){var t=document.getElementById('note-edit');t.value=${J(text)};t.dispatchEvent(new Event('input',{bubbles:true}));return saveNote(false).then(()=>true);})()`);
      check(noteOf(p) === text, '备注写入对应项目');
      if (p === pc) { check(noteOf(pa) === '', '另一个同编号项目不受影响'); await shot('dup-detail'); }
    }
    check(noteOf(pc) === '丙的备注', '两个项目的备注互不影响');
    await js("window.__pst.apply({page:'recent'})");
    check(!(await js("document.body.innerText.includes('P001~') || document.body.innerText.includes('L~')")), '最近改动只显示编号');

    await js("window.__pst.apply({page:'settings', settingsSection:'root'})");
    check(await has('.hidden-copy [data-act="open-folder"]'), '设置页列出已隐藏的副本');
    await shot('dup-settings');
    await click('[data-act="show-copy"]');
    check(await waitFor(() => js(`window.__pst.projectList().some(p=>p.path===${J(copy)}) && !window.__pst.projectList().some(p=>p.path===${J(pa)})`)), '可改为显示另一份副本');
    check(noteOf(pa) === '甲的备注', '切换副本不改动项目文件');
  },
  async sync() {
    const core = global.__pstCore;
    check(core.scanClient.status().mode === 'worker' && core.scanClient.status().running, '扫描在工作线程中运行', core.scanClient.status());
    await needQn();
    win.show(); win.focus();
    await js(`window.api.saveNote(${J({ projectPath: pa, relPath: REL, note: '来自主窗口' })})`);
    check(await waitFor(async () => (await qnNote()) === '来自主窗口', 1000), '主窗口改备注后悬浮球 1 秒内更新');
    await js('window.__pst.reloadState()');
    await qjs(`window.qnApi.saveNote(${J({ projectPath: pa, relPath: REL, note: '来自悬浮球' })})`);
    check(await waitFor(() => js('window.__pst.notesSignature().includes("来自悬浮球")'), 1000), '悬浮球改备注后主窗口 1 秒内更新');

    check(!core.watcher.active().some((p) => p.toLowerCase() === pb.toLowerCase()), '第二个项目不在监听列表');
    const t0 = Date.now();
    put(path.join(pb, '.project_notes.json'), notesBody('外部修改'));
    check(await waitFor(() => js('window.__pst.notesSignature().includes("外部修改")'), 20000), '未聚焦项目的外部修改 20 秒内反映到界面');
    console.log('  用时 ' + (Date.now() - t0) + 'ms');

    put(path.join(pa, REL2));
    win.emit('focus');
    check(await waitFor(() => js('window.__pst.notesSignature().includes("片尾_1201")'), 5000), '窗口获得焦点后发现新增工程');

    const away = path.join(path.dirname(root), 'away');
    fs.renameSync(pa, away);
    check(await waitFor(() => !core.watcher.active().length, 6000), '目录移走后监听暂停');
    fs.renameSync(away, pa);
    check(await waitFor(() => core.watcher.active().length === 1, 6000), '目录移回后监听恢复');
    put(path.join(pa, '.project_notes.json'), notesBody('移回后的修改'));
    check(await waitFor(() => js('window.__pst.notesSignature().includes("移回后的修改")'), 5000), '恢复后的监听能收到修改');
  },
  async perf() {
    const { monitorEventLoopDelay } = require('perf_hooks');
    const core = global.__pstCore;
    console.log('  首次扫描 ' + J(core.store.info()));
    await sleep(2000);
    const h = monitorEventLoopDelay({ resolution: 10 });
    h.enable();
    await sleep(100);
    const t0 = Date.now();
    await core.store.backgroundScan();
    await sleep(100);
    h.disable();
    const p95 = h.percentile(95) / 1e6;
    console.log(`  后台全量扫描 ${Date.now() - t0}ms，事件循环延迟 P95=${p95.toFixed(1)}ms max=${(h.max / 1e6).toFixed(1)}ms`);
    check(p95 < 100, '后台全量扫描期间事件循环延迟 P95 < 100ms', p95);
    const t1 = Date.now();
    const n = await js('window.api.getState().then(r=>r.state.stats.totalEng)');
    console.log(`  getState ${Date.now() - t1}ms，工程数 ${n}`);
  }
};

require(path.join(appDir, 'main.js'));
app.whenReady().then(async () => {
  try {
    await waitFor(() => (win = findWin(/index\.html/)), 15000);
    if (process.env.PST_CORE_E2E === 'perf') {
      check(await waitFor(() => has('#boot-loading'), 5000), '首次加载显示加载状态');
      await shot('boot-loading');
    }
    check(await waitFor(() => js('!!(window.__pst && window.__pst.hasState())'), 120000), '界面就绪');
    await phases[process.env.PST_CORE_E2E]();
  } catch (e) { check(false, '异常 ' + ((e && e.stack) || e)); }
  await sleep(1200);
  app.exit(failed ? 1 : 0);
});
