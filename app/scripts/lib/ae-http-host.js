'use strict';
/* 在子进程里运行真实 HTTP 接口服务，并用工作线程把请求同步转发过去。 */
const path = require('path');
const { spawn } = require('child_process');
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');

const APP = path.resolve(__dirname, '..', '..');
const quiet = { info() {}, warn() {}, error() {}, debug() {}, flush() {} };

if (process.env.AE_HTTP_HOST_CHILD && require.main === module) {
  const o = JSON.parse(process.env.AE_HTTP_HOST_CHILD);
  const core = require(path.join(APP, 'core')).createCore({ userDataDir: o.userDataDir, appDir: o.appDir, appVersion: '0.0.0-test', logger: quiet, env: { PST_USER_DATA: o.userDataDir, PST_TEST_ROOT: o.testRoot, PST_BRIDGE: '1' } });
  const server = require(path.join(APP, 'core', 'bridge')).createBridgeServer(core, { openApp: (x) => { process.send({ opened: x }); return true; } });
  process.on('message', async (m) => {
    if (m === 'stop') { await server.stop(); await core.dispose(); process.exit(0); }
  });
  process.on('disconnect', () => process.exit(0));
  Promise.resolve(core.start()).then(() => server.start()).then((ep) => process.send({ ep }), (e) => { console.error(e); process.exit(1); });
} else if (!isMainThread && workerData && workerData.aeHttp) {
  const net = require('net');
  const flag = new Int32Array(workerData.flag), data = new Uint8Array(workerData.data);
  parentPort.on('message', ({ port, raw }) => {
    const chunks = [];
    let fin = false;
    const end = (ok) => {
      if (fin) return;
      fin = true;
      const b = Buffer.concat(chunks);
      data.set(b);
      Atomics.store(flag, 1, ok ? b.length : -1);
      Atomics.store(flag, 0, 1);
      Atomics.notify(flag, 0);
    };
    const s = net.connect(port, '127.0.0.1', () => s.write(Buffer.from(raw)));
    s.setTimeout(8000, () => { s.destroy(); end(false); });
    s.on('data', (c) => chunks.push(c));
    s.on('end', () => end(true));
    s.on('error', () => end(false));
  });
}

function createHttpHost(o) {
  const { makeSocketClass } = require('./ae-bridge-host');
  const flagBuf = new SharedArrayBuffer(8), dataBuf = new SharedArrayBuffer(8 * 1024 * 1024);
  const flag = new Int32Array(flagBuf);
  const worker = new Worker(__filename, { workerData: { aeHttp: true, flag: flagBuf, data: dataBuf } });
  worker.unref();
  const host = { calls: [], opened: [], child: null };
  host.start = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [__filename], { env: Object.assign({}, process.env, { AE_HTTP_HOST_CHILD: JSON.stringify(o) }), stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: true });
    host.child = child;
    child.on('message', (m) => { if (m.ep) resolve(m.ep); if (m.opened) host.opened.push(m.opened); });
    child.once('exit', (c) => reject(new Error('服务进程退出 ' + c)));
  });
  host.stop = (crash) => new Promise((resolve) => {
    const c = host.child; host.child = null;
    if (!c || c.exitCode !== null) return resolve();
    c.once('exit', () => resolve());
    if (crash) c.kill(); else c.send('stop');
  });
  host.callsOf = (m) => host.calls.filter((c) => c.method === m);
  host.Socket = makeSocketClass((port, req, raw) => {
    Atomics.store(flag, 0, 0);
    worker.postMessage({ port, raw });
    if (Atomics.wait(flag, 0, 0, 10000) === 'timed-out') return 'hang';
    if (flag[1] < 0) throw new Error('connection refused');
    const out = Buffer.from(new Uint8Array(dataBuf, 0, flag[1]).slice());
    host.calls.push({ id: req.id, method: req.method, params: req.params, res: JSON.parse(out.toString('utf8').split('\r\n\r\n').slice(1).join('\r\n\r\n')) });
    return out;
  });
  return host;
}

module.exports = { createHttpHost };
