'use strict';
/* Drives a running AE instance through a file mailbox polled by app.scheduleTask.
 * Only for experiments. The caller must own the AE process. */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (s) => JSON.stringify(String(s));

function bootScript(dir) {
  return `(function(){
var D=${q(dir.replace(/\\/g, '/'))};
function rd(p){var f=new File(p);f.encoding="UTF-8";if(!f.open("r"))return null;var s=f.read();f.close();return s;}
function wr(p,s){var f=new File(p+".tmp");f.encoding="UTF-8";f.lineFeed="Unix";f.open("w");f.write(s);f.close();f.rename(p.substr(p.lastIndexOf("/")+1));}
$.global.__p2wr=wr; $.global.__p2rd=rd; $.global.__p2busy=false;
$.global.__p2tick=function(){
  if($.global.__p2busy)return;
  var f=new File(D+"/cmd.txt"); if(!f.exists)return;
  var s=rd(D+"/cmd.txt"); f.remove(); if(!s)return;
  var i=s.indexOf("\\n"), id=s.substr(0,i), code=s.substr(i+1), out;
  $.global.__p2busy=true;
  var t0=new Date().getTime();
  try{ var r=eval(code); out="OK\\n"+t0+"\\n"+new Date().getTime()+"\\n"+(r===undefined?"":String(r)); }
  catch(e){ out="ERR\\n"+t0+"\\n"+new Date().getTime()+"\\n"+e.toString()+" @"+e.line; }
  $.global.__p2busy=false;
  wr(D+"/res-"+id+".txt",out);
};
if($.global.__p2task){try{app.cancelTask($.global.__p2task);}catch(e){}}
$.global.__p2task=app.scheduleTask("$.global.__p2tick()",100,true);
wr(D+"/ready.txt",app.version+"|"+app.isoLanguage);
})();`;
}

class AeDriver {
  constructor(exe, dir) {
    this.exe = exe; this.dir = dir; this.n = Date.now();
    fs.mkdirSync(dir, { recursive: true });
  }
  send(file, extra = []) {
    spawn(this.exe, [...extra, '-r', file], { stdio: 'ignore', windowsHide: true }).unref();
  }
  async boot(timeout = 180000, extra = []) {
    const ready = path.join(this.dir, 'ready.txt');
    fs.rmSync(ready, { force: true });
    const f = path.join(this.dir, 'boot.jsx');
    fs.writeFileSync(f, '\uFEFF' + bootScript(this.dir));
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      this.send(f, extra);
      for (let i = 0; i < 40; i++) {
        await sleep(250);
        if (fs.existsSync(ready)) return fs.readFileSync(ready, 'utf8');
      }
    }
    throw new Error('AE driver did not start');
  }
  async run(code, timeout = 60000) {
    const id = ++this.n;
    const cmd = path.join(this.dir, 'cmd.txt');
    fs.writeFileSync(cmd + '.tmp', id + '\n' + code);
    fs.renameSync(cmd + '.tmp', cmd);
    const res = path.join(this.dir, 'res-' + id + '.txt');
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (fs.existsSync(res)) {
        const [st, t0, t1, ...rest] = fs.readFileSync(res, 'utf8').split('\n');
        fs.rmSync(res, { force: true });
        const out = rest.join('\n');
        if (st !== 'OK') throw new Error(out);
        return { t0: +t0, t1: +t1, out };
      }
      await sleep(30);
    }
    fs.rmSync(cmd, { force: true });
    throw new Error('timeout: ' + code.slice(0, 80));
  }
}
module.exports = { AeDriver, sleep, q };
