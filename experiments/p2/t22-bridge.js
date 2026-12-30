'use strict';
/* T2.2: node t22-bridge.js <AfterFX.exe> <workdir> */
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const { AeDriver, q } = require('./ae-driver');
const [exe, work] = process.argv.slice(2);
const ae = new AeDriver(exe, path.join(work, 'drv'));
const box = path.join(work, 'box').replace(/\\/g, '/');
const esc = (s) => s.replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const unit = '中文备注 "引号" \\反斜杠\n换行\t制表\r回车 <>&%$# 😀 é\u0001\u2028 ';
const big = unit.repeat(Math.ceil(100 * 1024 / Buffer.byteLength(unit)));
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
const stat = (out) => { const [ok, list] = out.split('|'); const a = list.split(',').map(Number); return { ok: +ok, n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), max: Math.max(...a) }; };

(async () => {
  fs.rmSync(box, { recursive: true, force: true });
  for (const d of ['req', 'res']) fs.mkdirSync(box + '/' + d, { recursive: true });
  let received = '';
  const handle = (p, body) => { if (p === '/store') { received = body; return 'stored'; } if (p === '/load') return received; return body; };
  const srv = http.createServer((req, res) => {
    if (req.url === '/hang') return;
    if (req.url === '/drop') { req.socket.destroy(); return; }
    if (req.url === '/slow') { setTimeout(() => { res.writeHead(200, { 'Content-Length': 2, Connection: 'close' }); res.end('ok'); }, 600); return; }
    const ch = [];
    req.on('data', (c) => ch.push(c));
    req.on('end', () => {
      const body = Buffer.from(handle(req.url, Buffer.concat(ch).toString('utf8')), 'utf8');
      res.writeHead(200, { 'Content-Length': body.length, Connection: 'close' });
      res.end(body);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const dead = net.createServer(); await new Promise((r) => dead.listen(0, '127.0.0.1', r));
  const deadPort = dead.address().port; await new Promise((r) => dead.close(r));
  // A server that accepts TCP but never answers.
  const mute = net.createServer(() => {}); await new Promise((r) => mute.listen(0, '127.0.0.1', r));
  const mutePort = mute.address().port;
  let boxOn = true;
  const timer = setInterval(() => {
    if (!boxOn) return;
    for (const n of fs.readdirSync(box + '/req')) {
      if (!n.endsWith('.req')) continue;
      let s; try { s = fs.readFileSync(box + '/req/' + n, 'utf8'); fs.unlinkSync(box + '/req/' + n); } catch (e) { continue; }
      const i = s.indexOf('\n'); const p = s.slice(0, i);
      if (p === '/hang') continue;
      const id = n.slice(0, -4);
      fs.writeFileSync(box + '/res/' + id + '.tmp', handle(p, s.slice(i + 1)));
      fs.renameSync(box + '/res/' + id + '.tmp', box + '/res/' + id + '.res');
    }
  }, 10);

  await ae.run(fs.readFileSync(path.join(__dirname, 'bridge-client.jsx'), 'utf8') + '\n$.global.P2B=P2B; 1');
  const run = async (code, t = 120000) => (await ae.run('(function(){var B=$.global.P2B;' + code + '})()', t)).out;
  const R = {};
  const calls = { http: `function(p,b,t){return B.http(${port},p,b,t,"bin");}`, mail: `function(p,b,t){return B.mail(${q(box)},p,b,t);}` };
  for (const k of Object.keys(calls)) {
    const r = R[k] = {};
    const pre = `var call=${calls[k]};`;
    r.small = stat(await run(pre + `var ok=0,a=[];for(var i=0;i<200;i++){var b='{"v":1,"id":"'+i+'","method":"state.get"}';var x=call("/echo",b,1000);if(x.body===b)ok++;a.push(x.ms);}return ok+"|"+a.join(",");`));
    console.log(k, JSON.stringify(r.small));
    // round trip: server -> AE -> server
    const payload = JSON.stringify({ s: big });
    received = payload;
    await run(`$.global.__big=null; return 1;`);
    received = payload;
    const got = await run(pre + `var x=call("/load","{}",5000); $.global.__big=x.body; return x.err||("len="+x.body.length+" ms="+x.ms);`);
    received = '';
    const put = await run(pre + `var x=call("/store",$.global.__big,5000); return x.err||(x.body+" ms="+x.ms);`);
    r.big = { bytes: Buffer.byteLength(payload), get: got, put, identical: received === payload };
    r.bigBench = stat(await run(pre + `var ok=0,a=[];for(var i=0;i<20;i++){var x=call("/echo",$.global.__big,5000);if(x.body===$.global.__big)ok++;a.push(x.ms);}return ok+"|"+a.join(",");`));
    r.hang1s = await run(pre + `var x=call("/hang","{}",1000); return x.err+" "+x.ms;`, 60000);
    console.log(k, JSON.stringify(r));
  }
  boxOn = false;
  R.mail.absent = await run(`var x=B.mail(${q(box)},"/echo","{}",1000); return x.err+" "+x.ms;`);
  R.http.absent = await run(`var x=B.http(${deadPort},"/echo","{}",1000,"bin"); return x.err+" "+x.ms+" "+x.detail;`, 60000);
  R.http.muteTcp = await run(`var x=B.http(${mutePort},"/echo","{}",1000,"bin"); return x.err+" "+x.ms;`, 60000);
  R.http.closedEarly = await run(`var x=B.http(${port},"/drop","{}",1000,"bin"); return x.err+" "+x.ms;`, 60000);
  R.http.hangRepeat = await run(`var a=[];for(var i=0;i<5;i++){var x=B.http(${port},"/hang","{}",1000,"bin");a.push(x.ms);$.sleep(137);}return a.join(",");`, 60000);
  R.http.slowRepeat = await run(`var ok=0;for(var i=0;i<8;i++){var x=B.http(${port},"/slow","{}",1000,"bin");if(x.body==="ok")ok++;$.sleep(90);}return ok+"/8";`, 60000);
  R.http.hang3s = await run(`var x=B.http(${port},"/hang","{}",3000,"bin"); return x.err+" "+x.ms;`, 60000);
  R.http.slow600 = await run(`var x=B.http(${port},"/slow","{}",1000,"bin"); return (x.err||x.body)+" "+x.ms;`, 60000);
  R.http.hangDefault = await run(`var s=new Socket(); var d=s.timeout; return "default timeout="+d;`);
  // Native blocking timeout for comparison: fires on whole wall-clock seconds.
  R.http.nativeTimeout1 = await run(`var a=[];for(var i=0;i<5;i++){var s=new Socket();s.timeout=1;s.open("127.0.0.1:${mutePort}","BINARY");var t=B.now();s.read(100);a.push(B.now()-t);s.close();$.sleep(211);}return a.join(",");`, 60000);
  R.http.nativeTimeout2 = await run(`var a=[];for(var i=0;i<3;i++){var s=new Socket();s.timeout=2;s.open("127.0.0.1:${mutePort}","BINARY");var t=B.now();s.read(100);a.push(B.now()-t);s.close();$.sleep(311);}return a.join(",");`, 60000);
  // raw UTF-8 over the socket
  received = big;
  const u = await run(`var x=B.http(${port},"/load","{}",5000,"utf8"); $.global.__u=x.body; return (x.err||"ok")+" "+x.ms+" len="+(x.body||"").length;`);
  received = '';
  const u2 = await run(`var x=B.http(${port},"/store",$.global.__u||"",5000,"utf8"); return (x.err||x.body)+" "+x.ms;`);
  R.http.rawUtf8 = { get: u, put: u2, identical: received === big, expectLen: big.length };
  console.log(JSON.stringify(R, null, 1));
  fs.writeFileSync(path.join(work, 't22.json'), JSON.stringify(R, null, 1));
  clearInterval(timer);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
