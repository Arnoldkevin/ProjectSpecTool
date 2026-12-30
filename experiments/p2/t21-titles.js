'use strict';
/* T2.1: node t21-titles.js <AfterFX.exe> <workdir> <probe.jsonl> <pid> */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { AeDriver, sleep, q } = require('./ae-driver');
const [exe, work, probe, pid] = process.argv.slice(2);
const ae = new AeDriver(exe, path.join(work, 'drv'));
const root = path.join(work, 't21');
fs.mkdirSync(root, { recursive: true });
const results = [];
const ctl = (a) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win-ctl.ps1'), '-ProcId', pid, '-Action', a], { encoding: 'utf8' }).trim();
const samples = (from, to = Infinity) => fs.readFileSync(probe, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } })
  .filter((s) => s && s.t >= from && s.t <= to).map((s) => Object.assign({ t: s.t }, [].concat(s.ae || []).find((a) => a.pid === +pid) || {}));
const F = (p) => `new File(${q(p.replace(/\\/g, '/'))})`;
function longPath(len) {
  let dir = root;
  const name = '\\long' + len + '.aep';
  while (dir.length + name.length < len) {
    const left = len - dir.length - name.length;
    if (left < 2) break;
    dir += '\\' + 'd'.repeat(Math.min(40, left - 1));
  }
  fs.mkdirSync(dir, { recursive: true });
  const pad = len - (dir.length + name.length);
  return dir + '\\' + 'x'.repeat(Math.max(0, pad)) + name.slice(1);
}
async function step(name, code, expect, wait = 2500, timeout = 90000) {
  const start = Date.now();
  let r;
  try { r = await ae.run(code, timeout); } catch (e) { r = { t0: start, t1: Date.now(), err: e.message }; }
  await sleep(wait);
  const ss = samples(start);
  const seq = [];
  for (const s of ss) {
    const k = JSON.stringify({ title: s.main && s.main.title, resp: s.responding, hung: s.main && s.main.hung, en: s.main && s.main.enabled, min: s.main && s.main.minimized, others: [].concat(s.others || []).map((o) => o.cls + ':' + o.title) });
    if (!seq.length || seq[seq.length - 1].k !== k) seq.push({ k, dt: s.t - r.t1 });
  }
  const last = ss[ss.length - 1] || {};
  const title = last.main ? last.main.title : '';
  const first = expect ? ss.find((s) => s.main && s.main.title.includes(expect)) : null;
  const rec = { name, expect: expect || '', len: expect ? expect.length : 0, err: r.err, out: r.out, opMs: r.t1 - r.t0, title, full: expect ? title.includes(expect) : null, seenAfterMs: first ? first.t - r.t1 : null, procTitleSame: last.procTitle === title, seq: seq.map((s) => Object.assign({ dt: s.dt }, JSON.parse(s.k))) };
  results.push(rec);
  console.log(JSON.stringify(rec));
  fs.writeFileSync(path.join(work, 't21.json'), JSON.stringify(results, null, 1));
  return rec;
}
const save = (p) => `app.project.save(${F(p)}); app.project.file.fsName;`;
const open = (p) => `app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.open(${F(p)}); app.project.file.fsName;`;
const dirty = `app.project.items.addComp("c"+new Date().getTime(),640,360,1,5,25); app.project.dirty;`;

(async () => {
  console.log('AE', await ae.boot());
  await ae.run('app.beginSuppressDialogs(); 1');
  await step('new', 'app.newProject(); 1');
  await step('new-dirty', dirty);
  const a = path.join(root, 'shot01.aep');
  await step('en-short', save(a), a);
  await step('dirty', dirty, a);
  await step('resave', 'app.project.save(); 1', a);
  const b = path.join(root, '中文目录', '片头 动画(终版)_V02 [a].aep');
  fs.mkdirSync(path.dirname(b), { recursive: true });
  await step('saveas-cn', save(b), b);
  const c = path.join(root, 'A - B', 'x - y.aep');
  fs.mkdirSync(path.dirname(c), { recursive: true });
  await step('dash', save(c), c);
  const x = path.join(root, 'xml.aepx');
  await step('aepx', save(x), x);
  await step('open-a', open(a), a);
  await step('switch-b', `app.open(${F(b)}); 1`, b);
  for (const n of [100, 150, 200, 240, 259, 270, 300]) {
    const p = longPath(n);
    await step('len' + n, save(p), p, 2000, 30000);
  }
  const cnLong = path.join(root, '中'.repeat(60), '文'.repeat(60) + '.aep');
  fs.mkdirSync(path.dirname(cnLong), { recursive: true });
  await step('len-cn', save(cnLong), cnLong);
  await step('open-a2', open(a), a);
  await step('minimized', (ctl('min'), '1'), a);
  await step('minimized-switch', `app.open(${F(b)}); 1`, b);
  ctl('restore');
  await step('floating', `$.global.__fl=new Window("palette","P2Float"); $.global.__fl.add("statictext",undefined,"x"); $.global.__fl.show(); 1`, b);
  await ae.run('$.global.__fl.close(); 1');
  // modal dialogs
  for (const [name, code] of [['modal-alert', 'app.endSuppressDialogs(false); alert("P2 modal"); 1'], ['modal-scriptui', 'var w=new Window("dialog","P2Dlg"); w.add("button",undefined,"OK"); w.show(); 1'], ['modal-native', 'app.executeCommand(app.findMenuCommandId("合成设置...")||app.findMenuCommandId("Composition Settings...")); 1']]) {
    if (name === 'modal-native') await ae.run('app.project.item(1).openInViewer(); 1').catch(() => {});
    const pr = step(name, code, b, 1500, 20000);
    await sleep(4000);
    console.log('close', ctl('close'));
    await pr;
  }
  await ae.run('app.beginSuppressDialogs(); 1');
  // heavy project and render
  const heavy = path.join(root, 'heavy.aep');
  await step('build-heavy', `app.newProject(); for(var i=0;i<60;i++){var c=app.project.items.addComp("H"+i,1920,1080,1,10,25); for(var j=0;j<40;j++){var l=c.layers.addSolid([1,0,0],"s"+j,1920,1080,1);} } ${save(heavy)}`, heavy, 1500, 240000);
  await step('open-a3', open(a), a);
  await step('open-heavy', open(heavy), heavy, 3000, 120000);
  await step('render', `var c=app.project.items.addComp("R",1920,1080,1,20,25); for(var j=0;j<30;j++){var l=c.layers.addSolid([1,0,0],"s"+j,1920,1080,1); l.opacity.setValue(50);} app.project.save(); var it=app.project.renderQueue.items.add(c); it.outputModule(1).file=${F(path.join(root, 'r.avi'))}; app.project.renderQueue.render(); it.status;`, heavy, 2000, 300000);
  // busy main thread
  await step('busy', 'var e=new Date().getTime()+9000; while(new Date().getTime()<e){} 1', heavy, 1500);
  await step('close', 'app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); 1');
})().catch((e) => { console.error(e); process.exit(1); });
