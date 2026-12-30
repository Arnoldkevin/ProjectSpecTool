'use strict';
/* T2.3: node t23-launch.js <AfterFX.exe> <workdir> <aepid> [method,...]
 * Compares ways to start a background process from AE. Ends by quitting AE to check survival. */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { AeDriver, sleep, q } = require('./ae-driver');
const [exe, work, aepid] = process.argv.slice(2);
const ae = new AeDriver(exe, path.join(work, 'drv'));
const dir = path.join(work, 't23 启动');
const electron = require(path.resolve(__dirname, '..', '..', 'app', 'node_modules', 'electron'));
const target = path.join(__dirname, 'launch-target.js');
const ep = path.join(dir, 'endpoint.json');
const wlog = path.join(work, 't23-win.log');
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + c], { encoding: 'utf8' }).trim();
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };
const call = (port, p) => fetch(`http://127.0.0.1:${port}${p}`).then((r) => r.text()).catch((e) => 'ERR ' + e.message);
const readEp = () => { try { return JSON.parse(fs.readFileSync(ep, 'utf8')); } catch (e) { return null; } };
const killTree = (pid) => { try { execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' }); } catch (e) {} };
const popups = (from) => fs.readFileSync(wlog, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')).filter((x) => +x[0] >= from).map((x) => x[1] + ':' + x[3]);

function launchers(mode) {
  const args = `"${target}" "${dir}" ${mode}`;
  const cmdline = `"${electron}" ${args}`;
  const lnk = path.join(dir, 'launch.lnk');
  ps(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}');$s.TargetPath='${electron}';$s.Arguments='${args}';$s.WorkingDirectory='${dir}';$s.Save()`);
  const vbs = path.join(dir, 'launch.vbs');
  fs.writeFileSync(vbs, '\uFEFF' + ['Set sh = CreateObject("WScript.Shell")', `sh.CurrentDirectory = "${dir}"`, `sh.Run "${cmdline.replace(/"/g, '""')}", 1, False`, ''].join('\r\n'), 'utf16le');
  const ps1 = path.join(dir, 'launch.ps1');
  fs.writeFileSync(ps1, '\uFEFF' + `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='${cmdline}';CurrentDirectory='${dir}'} | Out-Null\r\n`);
  const C = (c) => `system.callSystem(${q(c)})`;
  const all = {
    'explorer-lnk': C(`cmd.exe /c explorer.exe "${lnk}"`),
    'wscript-direct': C(`wscript.exe //B //Nologo "${vbs}"`),
    'cmd-wscript': C(`cmd.exe /c wscript.exe //B //Nologo "${vbs}"`),
    'powershell-wmi': C(`cmd.exe /c powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${ps1}"`),
    'file-execute': `new File(${q(lnk.replace(/\\/g, '/'))}).execute()`,
    'cmd-start': C(`cmd.exe /c start "" /D "${dir}" ${cmdline}`),
  };
  // The last two block AE and can leave it stuck, so they only run on request.
  const only = process.argv[5] ? process.argv[5].split(',') : Object.keys(all).slice(0, 4);
  return Object.fromEntries(only.map((k) => [k, all[k]]));
}

async function launch(code) {
  fs.rmSync(ep, { force: true });
  const t0 = Date.now();
  const pending = ae.run(`var t=new Date().getTime(); var r=${code}; (new Date().getTime()-t)+"|"+t+"|"+r`, 90000);
  pending.catch(() => {});
  const r = await Promise.race([pending, sleep(12000).then(() => null)]);
  if (!r) {
    const seen = popups(t0);
    const info = readEp();
    if (info) killTree(info.pid);
    else execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win-ctl.ps1'), '-ProcId', aepid, '-Action', 'close']);
    await pending.catch(() => {});
    return { error: 'blocked >12s', started: !!info, popups: seen };
  }
  const [block, started, ret] = r.out.split('|');
  while (!readEp() && Date.now() - t0 < 25000) await sleep(50);
  const info = readEp();
  if (!info) return { blockMs: +block, ret, error: 'not started', popups: popups(t0) };
  return { blockMs: +block, readyMs: info.readyAt - +started, ret: ret.trim(), ping: await call(info.port, '/'), popups: popups(t0), info };
}
async function stop(info) { await call(info.port, '/quit'); for (let i = 0; i < 50 && alive(info.pid); i++) await sleep(100); if (alive(info.pid)) killTree(info.pid); }

(async () => {
  fs.mkdirSync(path.join(dir, 'root'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'fullud'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'iso.json'), JSON.stringify({ PST_USER_DATA: path.join(dir, 'fullud'), PST_TEST_ROOT: path.join(dir, 'root'), PST_DEMO_DEST: path.join(dir, 'demo'), PST_PLUGIN_TARGET_OVERRIDE: path.join(dir, 'plugins') }));
  fs.writeFileSync(path.join(dir, 'fullud', 'config.json'), JSON.stringify({ projectsRoot: path.join(dir, 'root'), onboardingCompleted: true, ui: { showBall: false }, globalShortcut: false }));
  const R = { methods: {} };
  const save = () => fs.writeFileSync(path.join(work, 't23.json'), JSON.stringify(R, null, 1));
  const L = launchers('lite');
  fs.rmSync(wlog, { force: true }); fs.rmSync(wlog + '.stop', { force: true });
  spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win-watch.ps1'), '-Out', wlog], { stdio: 'ignore', windowsHide: true }).unref();
  while (!fs.existsSync(wlog)) await sleep(100);
  const mine = (e) => Object.keys(process.env).find((x) => x.toLowerCase() === e.toLowerCase());
  for (const k of Object.keys(L)) {
    R.methods[k] = [];
    for (let i = 0; i < 3; i++) {
      let r;
      try { r = await launch(L[k]); } catch (e) { r = { error: e.message }; }
      if (r.info) {
        const { info } = r; delete r.info;
        r.cwd = info.cwd === dir ? 'launcher dir' : info.cwd;
        r.extraEnv = Object.keys(info.env).filter((e) => !mine(e));
        r.missingEnv = Object.keys(process.env).filter((e) => !Object.keys(info.env).some((x) => x.toLowerCase() === e.toLowerCase())).length;
        r.changedEnv = Object.keys(info.env).filter((e) => mine(e) && process.env[mine(e)] !== info.env[e]);
        await stop(info);
      }
      R.methods[k].push(r); save();
      console.log(k, JSON.stringify(r));
      if (r.error) break;
    }
  }
  fs.writeFileSync(wlog + '.stop', '');
  const best = Object.keys(L).find((k) => R.methods[k].every((r) => r.ping === 'ok'));
  R.best = best;
  const LF = launchers('full');
  R.full = [];
  let last;
  for (let i = 0; i < 3; i++) {
    const r = await launch(LF[best]);
    last = r.info; delete r.info; delete r.popups;
    R.full.push(r); console.log('full', JSON.stringify(r)); save();
    if (i < 2) await stop(last);
  }
  R.parent = ps(`(Get-CimInstance Win32_Process -Filter "ProcessId=${last.ppid}").Name`);
  await ae.run('app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.scheduleTask("app.quit()",300,false); 1');
  for (let i = 0; i < 120 && alive(+aepid); i++) await sleep(500);
  R.aeExited = !alive(+aepid);
  await sleep(3000);
  R.survived = alive(last.pid) && (await call(last.port, '/')) === 'ok';
  save(); console.log(JSON.stringify({ best, parent: R.parent, aeExited: R.aeExited, survived: R.survived }));
  await stop(last);
})().catch((e) => { console.error(e); process.exit(1); });
