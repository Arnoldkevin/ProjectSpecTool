'use strict';
/* T2.3 stand-in for the desktop app: an isolated Electron process with a loopback HTTP endpoint.
 * Usage: electron launch-target.js <outdir> [full]
 * With "full" the real app main process is loaded too (isolation comes from PST_* env). */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { app } = require('electron');
const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('launch-target.js')) + 1);
const out = args[0];
if (args[1] === 'full') {
  Object.assign(process.env, JSON.parse(fs.readFileSync(path.join(out, 'iso.json'), 'utf8')));
  if (!process.env.PST_USER_DATA) process.exit(2);
  require(path.resolve(__dirname, '..', '..', 'app', 'main.js'));
} else {
  app.setPath('userData', path.join(out, 'ud'));
}
app.whenReady().then(() => {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Length': 2, Connection: 'close' });
    res.end('ok');
    if (req.url === '/quit') setTimeout(() => app.exit(0), 50);
  });
  srv.listen(0, '127.0.0.1', () => {
    const info = { pid: process.pid, ppid: process.ppid, port: srv.address().port, readyAt: Date.now(), cwd: process.cwd(), env: process.env, argv: process.argv };
    fs.writeFileSync(path.join(out, 'endpoint.tmp'), JSON.stringify(info));
    fs.renameSync(path.join(out, 'endpoint.tmp'), path.join(out, 'endpoint.json'));
  });
  setTimeout(() => app.exit(0), 300000);
});
