'use strict';
/* 本机 HTTP 接口服务。只监听 127.0.0.1，端口和令牌写在 <userData>/bridge/endpoint.json。 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { createDispatcher, PROTOCOL, SUPPORTED_PROTOCOLS } = require('./dispatcher');

const MAX_BODY = 1024 * 1024;
const HOST_RE = /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/i;

function shouldStart(env) {
  const e = env || process.env;
  return !Object.keys(e).some((k) => k.startsWith('PST_')) || e.PST_BRIDGE === '1';
}

function createBridgeServer(core, opts) {
  const o = opts || {};
  const dir = path.join(core.userDataDir, 'bridge');
  const file = path.join(dir, 'endpoint.json');
  const heartbeatMs = o.heartbeatMs || 5000;
  let server = null, dispatcher = null, timer = null, endpoint = null;

  function send(res, status, obj) {
    if (res.headersSent || res.destroyed) return;
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', Connection: 'close' });
    res.end(body);
  }
  function onRequest(req, res) {
    const d = dispatcher;
    if (!d) { req.socket.destroy(); return; }
    const reject = (status, code, msg) => { req.resume(); send(res, status, d.error('', code, msg)); };
    if (req.headers.origin !== undefined || !HOST_RE.test(String(req.headers.host || ''))) return reject(403, 'UNAUTHORIZED', '拒绝来自外部的请求');
    if (req.method !== 'POST') return reject(405, 'BAD_REQUEST', '只接受 POST 请求');
    if (req.url !== '/rpc') return reject(404, 'NOT_FOUND', '接口地址不存在');
    const chunks = [];
    let size = 0, over = false;
    req.on('data', (c) => {
      if (over) return;
      size += c.length;
      if (size > MAX_BODY) { over = true; chunks.length = 0; return; }
      chunks.push(c);
    });
    req.on('error', () => { /* 客户端中途断开 */ });
    req.on('end', () => {
      if (over) return send(res, 413, d.error('', 'BAD_REQUEST', '请求内容超过 1MB'));
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch (e) { return send(res, 200, d.error('', 'BAD_REQUEST', '请求不是合法的 JSON')); }
      send(res, 200, d.handle(body));
    });
  }
  function writeEndpoint() {
    const text = JSON.stringify(endpoint);
    const tmp = file + '.tmp';
    try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
    catch (e) {
      try { fs.unlinkSync(tmp); } catch (_) { /* 未生成 */ }
      fs.writeFileSync(file, text); // 插件正在读取时 Windows 不允许替换
    }
  }

  function start() {
    return new Promise((resolve, reject) => {
      const token = crypto.randomBytes(32).toString('hex');
      dispatcher = createDispatcher(core, Object.assign({}, o, { token }));
      server = http.createServer(onRequest);
      server.requestTimeout = 15000;
      server.headersTimeout = 10000;
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        server.on('error', (e) => core.logger.error('bridge', '接口服务出错', e));
        const t = Date.now();
        endpoint = { protocol: PROTOCOL, pid: process.pid, port: server.address().port, token, appVersion: core.APP_VERSION, startedAt: t, heartbeatAt: t, heartbeatMs };
        try { fs.mkdirSync(dir, { recursive: true }); core.writeFileAtomic(file, JSON.stringify(endpoint)); }
        catch (e) { stop(); reject(e); return; }
        timer = setInterval(() => {
          endpoint.heartbeatAt = Math.max(Date.now(), endpoint.heartbeatAt + 1);
          try { writeEndpoint(); } catch (e) { core.logger.warn('bridge', '更新接口心跳失败', e); }
        }, heartbeatMs);
        timer.unref();
        core.logger.info('bridge', '接口服务已启动', { detail: 'port ' + endpoint.port });
        resolve(Object.assign({}, endpoint));
      });
    });
  }
  function stop() {
    clearInterval(timer); timer = null;
    if (endpoint) {
      try {
        const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (cur.token === endpoint.token) fs.unlinkSync(file);
      } catch (e) { if (e.code !== 'ENOENT') core.logger.warn('bridge', '删除接口发现文件失败', e); }
      endpoint = null;
    }
    if (dispatcher) { dispatcher.close(); dispatcher = null; }
    const s = server; server = null;
    return new Promise((resolve) => {
      if (!s) return resolve();
      s.close(() => resolve());
      s.closeAllConnections();
    });
  }
  return { start, stop, address: () => (server ? server.address() : null) };
}

module.exports = { launcher: require('./launcher'), createBridgeServer, createDispatcher, shouldStart, PROTOCOL, SUPPORTED_PROTOCOLS, MAX_BODY };
