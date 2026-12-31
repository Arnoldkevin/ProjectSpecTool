'use strict';
/* 模拟宿主用的 ExtendScript Socket。默认把请求交给同进程的真实核心；也可转发给真实 HTTP 服务。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const APP = path.resolve(__dirname, '..', '..');
const quiet = { info() {}, warn() {}, error() {}, debug() {}, flush() {} };

/* handler(port, requestObject) -> 响应对象；返回 null 表示连接被拒；返回 'hang' 表示不响应。 */
function makeSocketClass(handler, onConnect) {
  return class FakeSocket {
    constructor() { this.timeout = 10; this.buf = ''; this.out = ''; this.port = 0; }
    get eof() { throw new Error('非阻塞模式下不应读取 eof'); }
    open(addr, enc) {
      const m = /^127\.0\.0\.1:(\d+)$/.exec(addr);
      if (!m || enc !== 'BINARY') throw new Error('unexpected socket open ' + addr + ' ' + enc);
      this.port = Number(m[1]);
      return onConnect ? onConnect(this.port) : true;
    }
    write(s) {
      this.buf += s;
      const i = this.buf.indexOf('\r\n\r\n');
      if (i < 0) return true;
      const len = Number(/Content-Length: (\d+)/.exec(this.buf.slice(0, i))[1]);
      const body = this.buf.slice(i + 4);
      if (body.length < len) return true;
      if (/[^\x00-\xff]/.test(body)) throw new Error('请求体不是字节串');
      const raw = Buffer.from(body, 'latin1');
      const res = handler(this.port, JSON.parse(raw.toString('utf8')), Buffer.from(this.buf, 'latin1'));
      if (res === 'hang') return true;
      if (Buffer.isBuffer(res)) { this.out = res.toString('latin1'); return true; }
      const b = Buffer.from(JSON.stringify(res), 'utf8');
      this.out = 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ' + b.length + '\r\n\r\n' + b.toString('latin1');
      return true;
    }
    read(n) {
      // 故意切成小段，覆盖多字节字符被拆开的情况
      const k = Math.min(n, 997);
      const c = this.out.slice(0, k);
      this.out = this.out.slice(k);
      return c;
    }
    close() { return true; }
  };
}

function createHost(o) {
  const dir = path.join(o.userDataDir, 'bridge');
  fs.mkdirSync(dir, { recursive: true });
  const host = { calls: [], opened: [], up: false, intercept: null, core: null, port: 40000, launches: 0 };
  const now = o.now || Date.now;
  let d = null, token = '';
  host.start = () => {
    host.core = require(path.join(APP, 'core')).createCore({
      userDataDir: o.userDataDir, appDir: o.appDir || APP, appVersion: '0.0.0-test', logger: quiet, worker: false,
      env: { PST_USER_DATA: o.userDataDir, PST_TEST_ROOT: o.testRoot }
    });
    token = crypto.randomBytes(32).toString('hex');
    host.port++;
    host.revBase = (host.revBase || 1000) + 100000;
    d = require(path.join(APP, 'core', 'bridge')).createDispatcher(host.core, {
      token, now, revBase: host.revBase, openApp: (x) => { host.opened.push(x); return true; }
    });
    fs.writeFileSync(path.join(dir, 'endpoint.json'), JSON.stringify({ protocol: 1, pid: process.pid, port: host.port, token, appVersion: '0.0.0-test', startedAt: now(), heartbeatAt: now(), heartbeatMs: o.heartbeatMs || 1e12 }));
    host.up = true;
  };
  host.stop = (crash) => {
    if (d) d.close();
    if (host.core) host.core.dispose();
    d = null; host.core = null; host.up = false;
    if (!crash) fs.rmSync(path.join(dir, 'endpoint.json'), { force: true });
  };
  host.installLauncher = () => fs.writeFileSync(path.join(dir, 'launch.lnk'), 'lnk');
  host.methods = () => host.calls.map((c) => c.method);
  host.callsOf = (m) => host.calls.filter((c) => c.method === m);
  host.Socket = makeSocketClass((port, req) => {
    const rec = { id: req.id, method: req.method, params: req.params, client: req.client };
    host.calls.push(rec);
    const forced = host.intercept && host.intercept(req, (r) => d.handle(r));
    if (o.now && host.core) host.core.namingNow = o.now();
    rec.res = forced || d.handle(req);
    return rec.res;
  }, (port) => { host.connects = (host.connects || 0) + 1; return host.up && port === host.port; });
  if (o.autostart !== false) host.start();
  return host;
}

module.exports = { createHost, makeSocketClass, quiet };
