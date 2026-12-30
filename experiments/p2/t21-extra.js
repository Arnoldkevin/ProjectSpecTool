'use strict';
/* T2.1 extra cases: node t21-extra.js <AfterFX.exe> <workdir> <probe.jsonl> <pid> [uncRoot]
 * Truncation threshold, very long file names, UNC, and a second AE instance (-m). */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { AeDriver, sleep, q } = require('./ae-driver');
const [exe, work, probe, pid, unc] = process.argv.slice(2);
const ae = new AeDriver(exe, path.join(work, 'drv'));
const root = path.join(work, 't21x');
fs.mkdirSync(root, { recursive: true });
const ctl = (p, a) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win-ctl.ps1'), '-ProcId', String(p), '-Action', a], { encoding: 'utf8' }).trim();
const last = () => { const l = fs.readFileSync(probe, 'utf8').trim().split(/\r?\n/); return JSON.parse(l[l.length - 1]); };
const one = (p) => [].concat(last().ae || []).find((a) => a.pid === +p) || {};
const F = (p) => `new File(${q(p.replace(/\\/g, '/'))})`;
const R = { cases: [], multi: [] };
const save = () => fs.writeFileSync(path.join(work, 't21x.json'), JSON.stringify(R, null, 1));
async function kase(name, p, code) {
  const rec = { name, path: p, len: p.length };
  try { rec.out = (await ae.run(code || `app.project.save(${F(p)}); app.project.file.fsName;`, 30000)).out; } catch (e) { rec.err = e.message; }
  await sleep(1500);
  rec.title = (one(pid).main || {}).title;
  rec.full = !!rec.title && rec.title.includes(p);
  R.cases.push(rec); save(); console.log(JSON.stringify(rec));
}
const sized = (n, ch = 'a') => { const d = path.join(root, 'dir'); fs.mkdirSync(d, { recursive: true }); return path.join(d, ch.repeat(n - d.length - 5) + '.aep'); };

(async () => {
  await ae.run('app.beginSuppressDialogs(); app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject(); 1');
  for (const n of [99, 100, 101, 102, 110, 128]) await kase('len' + n, sized(n));
  for (const n of [100, 101, 110, 128]) await kase('cn' + n, sized(n, '中'));
  const dotty = path.join(root, 'a ... b.aep');
  await kase('literal-ellipsis', dotty);
  const deep = path.join(root, 'p'.repeat(30), 'q'.repeat(30));
  fs.mkdirSync(deep, { recursive: true });
  await kase('longname-150', path.join(deep, 'n'.repeat(146) + '.aep'));
  await kase('longname-dirty', path.join(deep, 'n'.repeat(146) + '.aep'), 'app.project.items.addComp("c",64,64,1,1,25); 1');
  const a = path.join(root, 'instA.aep'), b = path.join(root, 'instB.aep');
  await kase('prepB', b);
  if (unc) {
    const u = unc.replace(/[\\]+$/, '') + '\\instB.aep';
    await kase('unc', u, `app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.open(new File(${q(u)})); app.project.file.fsName;`);
    await ae.run('app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject(); 1');
  }
  await kase('prepA', a);

  // second instance
  const before = [].concat(last().ae).map((x) => x.pid);
  const child = spawn(exe, ['-m', b], { stdio: 'ignore', detached: true });
  child.unref();
  let pid2;
  for (let i = 0; i < 360 && !pid2; i++) {
    await sleep(500);
    const x = [].concat(last().ae || []).find((y) => !before.includes(y.pid) && y.main && y.main.visible && y.main.title);
    if (x) pid2 = x.pid;
  }
  if (!pid2) { R.multiError = 'second instance did not appear'; save(); try { process.kill(child.pid); } catch (e) {} return; }
  fs.writeFileSync(path.join(work, 'ae2.pid'), String(pid2));
  try {
    for (let i = 0; i < 120 && !((one(pid2).main || {}).title || '').includes(b); i++) await sleep(500);
    await sleep(2000);
    for (const p of [pid, pid2, pid, pid2]) {
      ctl(p, 'focus');
      await sleep(2000);
      const s = last();
      const rec = { want: +p, fgPid: s.fgPid, ae: [].concat(s.ae).map((x) => ({ pid: x.pid, fg: x.foreground, title: x.main && x.main.title })) };
      R.multi.push(rec); save(); console.log(JSON.stringify(rec));
    }
  } catch (e) { R.multiError = e.message; save(); console.log(e.message); }
  ctl(pid2, 'quit');
  for (let i = 0; i < 60; i++) { try { process.kill(pid2, 0); } catch (e) { return; } await sleep(500); }
  process.kill(pid2);
})().catch((e) => { console.error(e); process.exit(1); });
