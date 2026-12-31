'use strict';
/* AE 主窗口标题解析与匹配。实测规则见 docs/refactor/P2_REPORT.md。 */

const key = (p) => String(p || '').trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const baseName = (p) => { const a = String(p || '').split(/[\\/]/); return a[a.length - 1] || ''; };
const AEP_RE = /\.aepx?$/i;
const ABS_RE = /^(?:[A-Za-z]:[\\/]|\\\\[^\\])/;
const HEAD_RE = /^Adobe After Effects(?:\s*\(Beta\)|\s+[^-\r\n]*?)?\s*(?: - ([\s\S]*))?$/i;
const UNTITLED_RE = /^(?:无标题项目|無標題專案|untitled project|名称未設定プロジェクト|名称未設定|제목 없는 프로젝트|projet sans titre|unbenanntes projekt|proyecto sin título|progetto senza titolo|projeto sem título|проект без названия)/i;
const ELLIPSIS = ' ... ';

/* 从标题提取文件名（迁自 ae-revive.js），兼容旧版本的前后缀标记。 */
function extractTitleAep(title) {
  let s = String(title || '').trim();
  if (!s) return '';
  s = s.replace(/^Adobe After Effects(?:\s+[^-\r\n]*)?\s+-\s+/i, '').trim();
  s = stripMarks(s);
  if (!s || !AEP_RE.test(s)) return '';
  const m = /([^\\/:*?"<>|]+\.aepx?)$/i.exec(s);
  return m ? m[1].trim() : '';
}
function stripMarks(text) {
  let s = text, prev = null, guard = 0;
  while (s && s !== prev && guard++ < 8) {
    prev = s;
    s = s.replace(/\s*\*+\s*$/, '').replace(/\s*\((?:Modified|已修改|未保存|Unsaved)\)\s*$/i, '');
    if (!AEP_RE.test(s)) s = s.replace(/\s*\[[^\]\r\n]{1,40}\]\s*$/, '');
    s = s.replace(/^\s*\[[^\]\r\n]{1,40}\]\s*/, '').trim();
  }
  return s;
}

/* kind: path | unsaved | name（非绝对路径的文件名）| none | invalid */
function parseTitle(title) {
  const raw = String(title || '').trim();
  if (!raw) return { kind: 'none', text: '', dirty: false };
  const m = HEAD_RE.exec(raw);
  if (!m) return { kind: 'invalid', text: raw, dirty: false };
  let s = (m[1] || '').trim();
  if (!s) return { kind: 'none', text: '', dirty: false };
  const dirty = /\s\*$/.test(s);
  if (dirty) s = s.replace(/\s\*$/, '').trim();
  if (!AEP_RE.test(s)) s = stripMarks(s);
  if (ABS_RE.test(s)) return { kind: 'path', path: s, text: s, dirty };
  if (!AEP_RE.test(s) || UNTITLED_RE.test(s)) return { kind: 'unsaved', text: s, dirty };
  return { kind: 'name', text: s, dirty };
}

/* 省略路径 → 判断函数；没有省略号时返回 null。 */
function ellipsisMatcher(text) {
  const k = key(text);
  let i = k.indexOf(ELLIPSIS, 22) === 22 ? 22 : k.indexOf(ELLIPSIS);
  let len = ELLIPSIS.length;
  if (i < 0) { i = k.search(/\.\.\.|…/); len = k[i] === '…' ? 1 : 3; }
  if (i <= 0) return null;
  const head = k.slice(0, i).trimEnd(), tail = k.slice(i + len).trimStart();
  if (!tail) return null;
  return (f) => { const c = key(f); return c.length > head.length + tail.length && c.startsWith(head) && c.endsWith(tail); };
}

function matcherFor(parsed) {
  if (parsed.kind === 'path') return ellipsisMatcher(parsed.path);
  if (parsed.kind === 'name') {
    const n = key(parsed.text);
    return (f) => { const c = key(f); return c === n || c.endsWith('\\' + n); };
  }
  return null;
}

/* ctx: {exists(f), listFiles(), reported} → {state:'ok'|'unsaved'|'unknown'|'none', filePath?, confidence, candidates?} */
function matchTitle(title, ctx) {
  const p = parseTitle(title);
  const unknown = (candidates) => ({ state: 'unknown', confidence: 'none', candidates });
  if (p.kind === 'none') return { state: 'none', confidence: 'none' };
  if (p.kind === 'invalid') return unknown([]);
  if (p.kind === 'unsaved') return { state: 'unsaved', confidence: 'high' };
  if (p.kind === 'path' && ctx.exists(p.path)) return { state: 'ok', filePath: p.path, confidence: 'high' };
  const hit = matcherFor(p);
  if (!hit) return unknown([]);
  const seen = new Set(), cands = [];
  const add = (f) => { const k = key(f); if (f && !seen.has(k) && hit(f)) { seen.add(k); cands.push(f); } };
  for (const f of ctx.listFiles() || []) add(f);
  const rep = ctx.reported || '';
  if (rep && hit(rep) && ctx.exists(rep)) add(rep);
  const live = cands.filter((f) => ctx.exists(f));
  if (live.length === 1) return { state: 'ok', filePath: live[0], confidence: 'medium' };
  if (live.length > 1) {
    const r = rep && live.find((f) => key(f) === key(rep));
    return r ? { state: 'ok', filePath: r, confidence: 'medium' } : unknown(live);
  }
  // 其他语言界面的未保存标题
  return p.kind === 'name' ? { state: 'unsaved', confidence: 'medium' } : unknown([]);
}

module.exports = { parseTitle, matchTitle, matcherFor, extractTitleAep, key, baseName };
