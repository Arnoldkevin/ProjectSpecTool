'use strict';
/* 命名计划：占名、自带内容并签名的 planId、已提交记录。
 * planId 与已提交记录跨桌面端重启有效，插件补发的提交不会丢失或重复。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fail, isObj } = require('./errors');

const RESERVE_MS = 2 * 60 * 1000;
const KEEP_COMMITS = 300;

function createPlans(core, now) {
  const dir = path.join(core.userDataDir, 'bridge');
  const keyFile = path.join(dir, 'plan.key');
  const doneFile = path.join(dir, 'commits.json');
  const live = new Map(); // nonce -> {owner, fullPath, expires}
  let key = null, done = null;

  function secret() {
    if (key) return key;
    try { const k = fs.readFileSync(keyFile, 'utf8').trim(); if (/^[0-9a-f]{64}$/.test(k)) return (key = k); }
    catch (e) { if (e.code !== 'ENOENT') core.logger.warn('bridge', '读取计划签名密钥失败', e); }
    fs.mkdirSync(dir, { recursive: true });
    const k = crypto.randomBytes(32).toString('hex');
    core.writeFileAtomic(keyFile, k);
    return (key = k);
  }
  const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('hex').slice(0, 32);

  function sweep() { const t = now(); for (const [n, r] of live) if (r.expires <= t) live.delete(n); }
  function decode(id) {
    const m = typeof id === 'string' && id.length < 16000 ? /^([A-Za-z0-9_-]+)\.([0-9a-f]{32})$/.exec(id) : null;
    if (!m || !crypto.timingSafeEqual(Buffer.from(sign(m[1])), Buffer.from(m[2]))) fail('BAD_REQUEST', '命名计划无效，请重新操作');
    return JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
  }
  function commits() {
    if (done) return done;
    done = {};
    try { const d = JSON.parse(fs.readFileSync(doneFile, 'utf8')); if (isObj(d)) done = d; }
    catch (e) { if (e.code !== 'ENOENT') core.logger.warn('bridge', '读取已提交记录失败', e); }
    return done;
  }

  return {
    create(owner, plan) {
      sweep();
      const p = Object.assign({ n: crypto.randomBytes(6).toString('hex'), t: now() }, plan);
      const body = Buffer.from(JSON.stringify(p)).toString('base64url');
      live.set(p.n, { owner, fullPath: path.join(p.p, p.r), expires: now() + RESERVE_MS });
      return body + '.' + sign(body);
    },
    decode,
    reserved(except) { sweep(); return Array.from(live).filter(([n]) => n !== except).map(([, r]) => r.fullPath); },
    release(n) { live.delete(n); },
    releaseOwned(id, owner) {
      sweep();
      let p;
      try { p = decode(id); } catch (e) { return false; }
      const r = live.get(p.n);
      if (!r || r.owner !== owner) return false;
      live.delete(p.n);
      return true;
    },
    ownedNonce(id, owner) {
      try { const p = decode(id); const r = live.get(p.n); return r && r.owner === owner ? p.n : ''; } catch (e) { return ''; }
    },
    committed: (n) => commits()[n] || null,
    markCommitted(n, info) {
      const d = commits();
      d[n] = Object.assign({ at: now() }, info);
      const ks = Object.keys(d);
      if (ks.length > KEEP_COMMITS) for (const k of ks.sort((a, b) => d[a].at - d[b].at).slice(0, ks.length - KEEP_COMMITS)) delete d[k];
      try { fs.mkdirSync(dir, { recursive: true }); core.writeFileAtomic(doneFile, JSON.stringify(d)); }
      catch (e) { core.logger.warn('bridge', '保存已提交记录失败', e); }
    }
  };
}

module.exports = { createPlans, RESERVE_MS };
