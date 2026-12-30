'use strict';

/* regression-quicklocate.js — RC30 工程标记筛选 + 激活项目「墨玉反相」 真实 Electron 回归
 *
 * 由 main.js 的 runCapture 在 PST_QUICKLOCATE_REG 模式下调用
 *（见 scripts/run-quicklocate-regression.js，只使用临时 userData + 临时项目根）：
 *   - 5 个临时项目；P101 含 13 个工程（主工程 2 / 重点 3 / 测试 2 / 未标记 6，
 *     其中 00_测试草稿 无备注条目 → 按真实数据模型默认标记 test）
 *   - 最近改动：按标记筛选控件（全部/主工程/重点/测试）与类型/仅当前/搜索组合、
 *     空状态与清除、选中检查器保留/清空（隐藏即清除/仍可见保留）、键盘焦点恢复、
 *     RC23 页头/工具条/无左侧竖线/无阴影
 *   - 项目详情：按工程标记筛选（全部/主工程/重点/测试），多主工程/多重点工程/多测试
 *     同时列出；与类型/搜索组合、对称计数交叉一致（标记计数按类型+搜索、类型计数
 *     按标记+搜索）、选中态、空状态与清除、检查器内改标记即时重算筛选与计数、
 *     键盘焦点恢复、无标记/空项目状态、1100 窄窗布局
 *   - 全部项目：当前激活项目「墨玉反相 / Inverted Dossier」正式实现——列表行（整行墨黑 /
 *     深色浅纸反相 + 编号块强调色实心 + 反相胶囊）与卡片（强调色封面 + 反相卡身；
 *     浅色 / 深色镜像、jade / indigo / graphite 三套强调色、悬停保持反相并提亮 bg-2、
 *     焦点环对比度、文字 / 图形对比度实测、1100 窄窗几何、激活空项目、分组时间角标保留）、
 *     设为当前迁移与 config 落盘、卡片几何/时间不截断、P105 超长客户名 1100 激活卡片省略号且不重叠挤压、
 *     折叠 / 展开保持激活样式
 *   - 点击交互（RC30 Phase A）：列表 / 卡片普通点击仅进入详情查看（不切换当前激活、
 *     不写 config、无「已设为当前项目」toast）；行/卡片内嵌套按钮不冒泡；
 *     显式「设为当前项目」按钮鼠标 + 键盘 Space 才切换并持久化；当前激活项只显示状态
 *   - 截图与审计：shadowAudit / leftBarViolations / textContrastAudit / dossierAudit /
 *     无滚动定位残留 / 页面无 JS 错误（pageErrors=[]）
 */

const fs = require('fs');
const path = require('path');

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function runRegression(ctx) {
  const win = ctx.win;
  const dir = ctx.dir;
  const checks = [];
  const shots = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[quicklocate] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };

  const js = code => win.webContents.executeJavaScript(code);
  /* 页面 JS 错误捕获：渲染进程 console.error（console-message level=error）+ window error / unhandledrejection。 */
  const consoleErrors = [];
  try {
    win.webContents.on('console-message', ({ level, message, lineNumber: line, sourceId }) => {
      if (level === 'error') consoleErrors.push({ type: 'console', msg: String(message || '').slice(0, 400), source: String(sourceId || '') + ':' + line });
    });
  } catch (e) {}
  const waitFor = async (fn, timeout, interval) => {
    const end = Date.now() + (timeout || 12000);
    while (Date.now() < end) {
      try { const v = await fn(); if (v) return v; } catch (e) {}
      await sleep(interval || 120);
    }
    return false;
  };
  const waitJs = (expr, timeout) => waitFor(() => js(expr), timeout, 120);

  /* 页面切换不等待 rAF（后台/遮挡窗口可能暂停 rAF），但 apply() 本身仍在渲染进程执行。 */
  const fireApply = async spec => {
    await js('void window.__pst.apply(' + JSON.stringify(spec) + ')');
    await sleep(180);
  };

  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const rectOf = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:r.width,h:r.height};})()');

  const realClick = async sel => {
    const r = await rectOf(sel);
    if (!r || r.w <= 0 || r.h <= 0) return { ok: false, why: 'missing', rect: r };
    const x = Math.round(r.x), y = Math.round(r.y);
    const hit = await js('(function(){var e=document.elementFromPoint(' + x + ',' + y + ');if(!e)return "";var act=e.closest("[data-act]");return e.tagName+"."+String(e.className||"")+"|"+(act?act.getAttribute("data-act")+":"+(act.dataset.mark||act.dataset.val||""):"");})()');
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x, y }); } catch (e) {}
    await sleep(40);
    try { win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); } catch (e) {}
    await sleep(30);
    try { win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); } catch (e) {}
    await sleep(160);
    return { ok: true, x, y, hit };
  };

  const moveMouse = async (x, y) => {
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) }); } catch (e) {}
    await sleep(180);
  };
  /* 悬停态显式等待：避免系统繁忙时输入事件延迟导致 :hover 断言 / 截图错位。
     注意：窗口顶栏是 -webkit-app-region:drag 拖拽区，合成鼠标移到 (2,2) 不会刷新
     渲染进程的 :hover 状态，因此清悬停 / 截图前统一移到页面内容里的中性空白点。 */
  const neutralPoint = async () => {
    const pt = await js('(function(){var c=[[Math.round(window.innerWidth/2),96],[window.innerWidth-12,window.innerHeight-12],[12,window.innerHeight-12]];for(var k=0;k<c.length;k++){var e=document.elementFromPoint(c[k][0],c[k][1]);if(e&&!e.closest(".titlebar,.wrow,.wcard,button,a,input,.seg")){return {x:c[k][0],y:c[k][1]};}}return {x:12,y:window.innerHeight-12};})()');
    return pt || { x: 12, y: 880 };
  };
  const clearWallHover = async () => {
    const p = await neutralPoint();
    await moveMouse(p.x, p.y);
    const cleared = await waitJs('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");return !p||(!p.querySelector(".wrow:hover")&&!p.querySelector(".wcard:hover"));})()', 4000);
    await sleep(260);
    return cleared;
  };
  const hoverWall = async (sel, x, y) => {
    await moveMouse(x, y);
    await waitJs('!!document.querySelector(' + JSON.stringify(sel + ':hover') + ')', 4000);
    await sleep(280);
  };

  const shot = async name => {
    const p = await neutralPoint();
    await moveMouse(p.x, p.y);
    await waitJs('(function(){var p=document.querySelector(".page");return !p||(!p.querySelector(".wrow:hover")&&!p.querySelector(".wcard:hover"));})()', 3000);
    await sleep(280);
    const img = await win.webContents.capturePage();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    shots.push(name);
  };
  const shotAt = async (name, x, y) => {
    await moveMouse(x, y);
    const img = await win.webContents.capturePage();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    shots.push(name);
  };

  const escKey = async () => {
    await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
    await sleep(160);
  };

  /* Item 21：工程/产出时间显示期望。与主进程 fmtRelative / 渲染层 relFromMs 同一规则：
     今天 -> 「今天 HH:MM」，昨天 -> 「昨天 HH:MM」（本地自然日，与时间分组同一基准），
     更早保持原格式（同年 MM-DD HH:MM / 跨年 YYYY-MM-DD）；title 为完整 YYYY-MM-DD HH:MM:SS。 */
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const startOfDayLocal = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const hmOfLocal = d => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const dayBucketLocal = (ms, now) => {
    const today = startOfDayLocal(now == null ? Date.now() : now);
    const mday = startOfDayLocal(Number(ms) || 0);
    if (mday >= today) return 'today';
    if (mday >= today - 86400000) return 'yesterday';
    return 'earlier';
  };
  const relExpect = (ms, now) => {
    const t = Number(ms) || 0;
    if (!isFinite(t) || t <= 0) return '—';
    const ref = now == null ? Date.now() : now;
    const d = new Date(t);
    const bucket = dayBucketLocal(t, ref);
    if (bucket === 'today') return '今天 ' + hmOfLocal(d);
    if (bucket === 'yesterday') return '昨天 ' + hmOfLocal(d);
    if (d.getFullYear() === new Date(ref).getFullYear()) return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hmOfLocal(d);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };
  const fullExpect = ms => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  };
  const timeRowsAudit = (rows, now) => {
    const list = rows || [];
    const res = { count: list.length, today: 0, yesterday: 0, earlier: 0, todayFormatted: 0, yesterdayFormatted: 0,
      olderShapeOk: true, titlesOk: true, bareDay: 0, problems: [] };
    list.forEach((r, i) => {
      const t = Number(r.mtime) || 0;
      const bucket = dayBucketLocal(t, now);
      res[bucket]++;
      const exp = relExpect(t, now);
      const expTitle = fullExpect(t);
      const text = String(r.text || '');
      const title = String(r.title || '');
      if (text === '今天' || text === '昨天') res.bareDay++;
      if (bucket === 'today') {
        if (/^今天 (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) && text === exp) res.todayFormatted++;
      } else if (bucket === 'yesterday') {
        if (/^昨天 (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) && text === exp) res.yesterdayFormatted++;
      } else {
        const d = new Date(t);
        const sameYear = d.getFullYear() === new Date(now).getFullYear();
        const shapeOk = sameYear ? /^\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) : /^\d{4}-\d{2}-\d{2}$/.test(text);
        if (!shapeOk || text !== exp) res.olderShapeOk = false;
      }
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(title) || title !== expTitle) res.titlesOk = false;
      if (text !== exp || title !== expTitle) res.problems.push({ i, text, exp, title, expTitle, mtime: t });
    });
    return res;
  };
  const timeCellLayout = sel => js('(function(){' +
    'var nodes=Array.prototype.slice.call(document.querySelectorAll(' + JSON.stringify(sel) + '));' +
    'return nodes.map(function(n){' +
      'var r=n.getBoundingClientRect();var cs=getComputedStyle(n);' +
      'var range=document.createRange();range.selectNodeContents(n);' +
      'var tops=[];Array.prototype.forEach.call(range.getClientRects(),function(q){var k=Math.round(q.top);if(tops.indexOf(k)<0)tops.push(k);});' +
      'var row=n.closest(".rrow,.wrow,.erow,.orow,.wcard");var rr=row?row.getBoundingClientRect():null;' +
      'return {text:n.textContent.replace(/\\s+/g," ").trim(),w:Math.round(r.width),h:Math.round(r.height),' +
        'clientW:n.clientWidth,scrollW:n.scrollWidth,lineCount:Math.max(1,tops.length),' +
        'overflow:n.scrollWidth>n.clientWidth+1,inside:!!(rr&&r.left>=rr.left-1&&r.right<=rr.right+1&&r.top>=rr.top-1&&r.bottom<=rr.bottom+1),' +
        'whiteSpace:cs.whiteSpace};' +
    '});' +
  '})()');
  const timeCellsOk = cells => Array.isArray(cells) && cells.length > 0 &&
    cells.every(c => c.lineCount === 1 && !c.overflow && c.inside && c.w > 0);

  /* 通过真实 DOM 解析 CSS 变量，避免手写主题色值出错。 */
  const tokenColor = name => js('(function(){var d=document.createElement("div");d.style.color="var(' + name + ')";document.body.appendChild(d);var c=getComputedStyle(d).color;d.remove();return c;})()');

  const recentRows = () => js('(function(){' +
    'return Array.prototype.map.call(document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow"),function(r){' +
      'var m=r.querySelector(".mark");var lb=r.querySelector(".mlabel");' +
      'var mc=m?String(m.className||"").replace(/^mark\\s+/,""):"";' +
      'return {key:r.dataset.key||"",cls:String(r.className||""),mark:mc,label:lb?lb.textContent.trim():"",' +
        'name:(r.querySelector(".rname")||{}).textContent||"",cur:!!r.querySelector(".cur-badge")};' +
    '});' +
  '})()');

  const cardGeom = () => js('(function(){' +
    'var c=document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current");' +
    'if(!c)return null;' +
    'var badge=c.querySelector(".wcard-badge.current"), time=c.querySelector(".wcard-time"), on=c.querySelector(".wcard-on");' +
    'var foot=c.querySelector(".wcard-foot"), fr=foot?foot.getBoundingClientRect():null, coverTop=c.querySelector(".wcard-cover-top"), client=c.querySelector(".wcard-client");' +
    'var cr=c.getBoundingClientRect(), br=badge?badge.getBoundingClientRect():null, tr=time?time.getBoundingClientRect():null;' +
    'var ctr=coverTop?coverTop.getBoundingClientRect():null;' +
    'return {' +
      'badge: badge?{w:Math.round(br.width),h:Math.round(br.height),clip:badge.scrollWidth>badge.clientWidth+1,text:badge.textContent.trim()}:null,' +
      'time: time?{w:Math.round(tr.width),h:Math.round(tr.height),display:getComputedStyle(time).display,clip:time.scrollWidth>time.clientWidth+1,text:time.textContent.trim()}:null,' +
      'metaTime: (function(){var mt=c.querySelector(".wcard-meta .time");if(!mt)return null;var mr=mt.getBoundingClientRect(),mc=getComputedStyle(mt);return {w:Math.round(mr.width),h:Math.round(mr.height),display:mc.display,clip:mt.scrollWidth>mt.clientWidth+1,visible:mc.display!=="none"&&mr.width>0&&mr.height>0,text:mt.textContent.trim()};})(),' +
      'on: on?{w:Math.round(on.getBoundingClientRect().width),h:Math.round(on.getBoundingClientRect().height),clip:on.scrollWidth>on.clientWidth+1,text:on.textContent.trim()}:null,' +
      'coverTop: coverTop?{w:Math.round(ctr.width),h:Math.round(ctr.height),overflow:coverTop.scrollWidth>coverTop.clientWidth+1}:null,' +
      'client: client?(function(){var cc=getComputedStyle(client),crc=client.getBoundingClientRect();return {w:Math.round(crc.width),h:Math.round(crc.height),clip:client.scrollWidth>client.clientWidth+1,scrollW:client.scrollWidth,clientW:client.clientWidth,text:client.textContent.trim(),textOverflow:cc.textOverflow,whiteSpace:cc.whiteSpace,overflowX:cc.overflowX,display:cc.display,overlapBadge:!!(br&&crc.right>br.left+0.5&&crc.left<br.right-0.5&&crc.bottom>br.top+0.5&&crc.top<br.bottom-0.5),overlapTime:!!(tr&&crc.right>tr.left+0.5&&crc.left<tr.right-0.5&&crc.bottom>tr.top+0.5&&crc.top<tr.bottom-0.5),overlapFoot:!!(fr&&crc.right>fr.left+0.5&&crc.left<fr.right-0.5&&crc.bottom>fr.top+0.5&&crc.top<fr.bottom-0.5),insideCard:!!(crc.left>=cr.left-1&&crc.right<=cr.right+1&&crc.top>=cr.top-1&&crc.bottom<=cr.bottom+1),top:Math.round(crc.top),bottom:Math.round(crc.bottom)};})():null,' +
      'overlap: !!(br&&tr&&br.right>tr.left&&br.left<tr.right&&br.bottom>tr.top&&br.top<tr.bottom),' +
      'badgeInside: !!(br&&br.left>=cr.left-1&&br.right<=cr.right+1),' +
      'footOverflow: foot?foot.scrollWidth>foot.clientWidth+1:null,' +
      'cardW: Math.round(cr.width), cardH: Math.round(cr.height)' +
    '};' +
  '})()');
  const dossier = () => js('window.__pst.dossierAudit()');

  const contrastOf = audit => {
    const fails = (audit && audit.failures) || [];
    const re = /w-name|w-id|w-op|wcard-name|wcard-foot|wcard-on|wcard-badge|st-ok|fchip|mchip|markf|markctl|grpctl-label|fsummary|is-active|is-current|current/;
    return { total: fails.length, relevant: fails.filter(f => re.test(String(f.cls || ''))), samples: fails.slice(0, 6) };
  };

  /* 墨玉反相：关键文字 / 背景对比度实测（WCAG 相对亮度比，正文 ≥4.5、大字 / 图形 ≥3）。 */
  const parseCssColor = s => {
    const m = String(s || '').trim().match(/^rgba?\(([^)]+)\)$/);
    if (!m) return null;
    const p = m[1].split(',').map(x => parseFloat(x));
    if (p.length < 3 || !p.slice(0, 3).every(x => isFinite(x))) return null;
    if (p.length > 3 && p[3] === 0) return null;
    return p.slice(0, 3);
  };
  const relLum = rgb => {
    const a = rgb.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  };
  const contrastRatio = (fg, bg) => {
    const a = parseCssColor(fg), b = parseCssColor(bg);
    if (!a || !b) return 0;
    const l1 = relLum(a), l2 = relLum(b);
    return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
  };
  const minRatio = obj => Object.keys(obj).reduce((m, k) => Math.min(m, obj[k]), Infinity);

  const notesStarOf = (projPath, fileName) => {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(projPath, '.project_notes.json'), 'utf8'));
      const it = (j.items || []).find(x => String(x.relPath || '').indexOf(fileName) >= 0);
      return it ? String(it.star || '') : null;
    } catch (e) { return null; }
  };
  const pollNotesStar = async (projPath, fileName, expected) => {
    for (let i = 0; i < 60; i++) {
      if (notesStarOf(projPath, fileName) === expected) return true;
      await sleep(100);
    }
    return false;
  };

  const realClickPoint = async (x, y) => {
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x, y }); } catch (e) {}
    await sleep(40);
    try { win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); } catch (e) {}
    await sleep(30);
    try { win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); } catch (e) {}
    await sleep(160);
    return { ok: true, x, y };
  };
  const clickDetailRow = async key => {
    const r = await js('(function(){var el=Array.prototype.find.call(document.querySelectorAll(".page-detail .erow"),function(x){return x.dataset.key===' + JSON.stringify(key) + ';});if(!el)return null;var b=el.getBoundingClientRect();return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)};})()');
    if (!r) return { ok: false, why: 'missing' };
    return realClickPoint(r.x, r.y);
  };
  const clickRecentRowByName = async name => {
    /* 仅测试辅助：把长列表中的目标行滚到视口内再真实点击（不进入应用筛选逻辑）。 */
    const found = await js('(function(){var rs=document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow");for(var i=0;i<rs.length;i++){var n=rs[i].querySelector(".rname");if(n&&n.textContent.indexOf(' + JSON.stringify(name) + ')>=0){rs[i].scrollIntoView({block:"center"});return {key:rs[i].dataset.key||""};}}return null;})()');
    if (!found) return { ok: false, why: 'missing' };
    await sleep(240);
    const r = await js('(function(){var rs=document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow");for(var i=0;i<rs.length;i++){var n=rs[i].querySelector(".rname");if(n&&n.textContent.indexOf(' + JSON.stringify(name) + ')>=0){var b=rs[i].getBoundingClientRect();if(b.bottom<=0||b.top>=window.innerHeight)return null;return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)};}}return null;})()');
    if (!r) return { ok: false, why: 'not-visible', key: found.key };
    const c = await realClickPoint(r.x, r.y);
    return Object.assign({ key: found.key }, c);
  };
  const typeDetailQuery = async val => {
    await js('(function(){var el=document.querySelector(".page-detail [data-q=\\"detail\\"]");if(!el)return false;el.focus();el.value=' + JSON.stringify(val) + ';el.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(220);
  };
  const typeRecentQuery = async val => {
    await js('(function(){var el=document.querySelector(".page[data-page=\\"recent\\"] [data-q=\\"recent\\"]");if(!el)return false;el.focus({preventScroll:true});el.value=' + JSON.stringify(val) + ';el.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(220);
  };
  const activeInfo = () => js('(function(){var a=document.activeElement;if(!a)return null;var d=a.dataset||{};return {tag:a.tagName||"",focusKey:d.focusKey||"",seg:d.seg||"",val:d.val||"",emark:d.emark||"",ekind:d.ekind||"",act:d.act||"",dv:d.dv||"",ocat:d.ocat||"",pressed:a.getAttribute?a.getAttribute("aria-pressed"):null,selected:a.getAttribute?a.getAttribute("aria-selected"):null,connected:!!a.isConnected,cls:String(a.className||"")};})()');
  const realKeyOn = async (sel, keyCode) => {
    const focusOk = await js('(function(){var el=document.querySelector(' + JSON.stringify(sel) + ');if(!el)return false;window.__focusProbeOld=el;try{el.focus({preventScroll:true});}catch(e){el.focus();}return document.activeElement===el;})()');
    if (!focusOk) return { ok: false, focusOk: false, active: null, old: null };
    await sleep(60);
    try { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); } catch (e) {}
    await sleep(50);
    try { win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); } catch (e) {}
    await sleep(300);
    const active = await activeInfo();
    const old = await js('(function(){var o=window.__focusProbeOld;return o?{connected:!!o.isConnected,same:o===document.activeElement}:null;})()');
    return { ok: true, focusOk: true, active, old };
  };
  /* 焦点探针：包装 HTMLElement.prototype.focus，只记录调用（目标键 / 是否 preventScroll），不改原有聚焦行为。 */
  const ensureFocusProbe = () => js('(function(){if(window.__pstFocusProbe)return true;var orig=HTMLElement.prototype.focus;window.__pstFocusLog=[];HTMLElement.prototype.focus=function(opts){var o=opts||{};window.__pstFocusLog.push({tag:this.tagName||"",focusKey:(this.dataset&&this.dataset.focusKey)||"",act:(this.dataset&&this.dataset.act)||"",preventScroll:!!o.preventScroll});return orig.apply(this,arguments);};window.__pstFocusProbe=true;return true;})()');
  /* 滚动快照：窗口 / document / body / 当前页面列表（最近改动 .scroll 或详情 .pagebody）/ 详情横向表格。 */
  const scrollSnapshot = () => js('(function(){var list=document.querySelector(".page[data-page=\\"recent\\"] .scroll, .page-detail .pagebody");var table=document.querySelector(".page-detail .dtable-scroll");return {winX:Math.round(window.scrollX||0),winY:Math.round(window.scrollY||0),docLeft:Math.round(document.documentElement.scrollLeft||0),docTop:Math.round(document.documentElement.scrollTop||0),bodyLeft:Math.round(document.body.scrollLeft||0),bodyTop:Math.round(document.body.scrollTop||0),listLeft:list?Math.round(list.scrollLeft||0):0,listTop:list?Math.round(list.scrollTop||0):0,tableLeft:table?Math.round(table.scrollLeft||0):0};})()');
  const scrollEq = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b) &&
    a.winX === 0 && a.winY === 0 && a.docLeft === 0 && a.docTop === 0 && a.bodyLeft === 0 && a.bodyTop === 0;
  /* 真实键盘激活：先聚焦目标控件，再用 sendInputEvent 发真实 Space（与既有键盘路径一致）触发原生按钮 click；
     记录激活后的 activeElement、旧节点是否被重绘替换、滚动前后快照与 focus() 调用日志。 */
  const realKeyActivate = async (sel, keyCode) => {
    await ensureFocusProbe();
    const before = await scrollSnapshot();
    const focusOk = await js('(function(){var el=document.querySelector(' + JSON.stringify(sel) + ');if(!el)return false;window.__focusProbeOld=el;try{el.focus({preventScroll:true});}catch(e){el.focus();}return document.activeElement===el;})()');
    if (!focusOk) return { ok: false, focusOk: false, active: null, old: null, before, after: before, focusLog: [], focusCalls: 0 };
    await sleep(60);
    const marker = await js('(window.__pstFocusLog||[]).length');
    try { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); } catch (e) {}
    await sleep(50);
    try { win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); } catch (e) {}
    await sleep(320);
    const active = await activeInfo();
    const old = await js('(function(){var o=window.__focusProbeOld;return o?{connected:!!o.isConnected,same:o===document.activeElement,act:(o.dataset&&o.dataset.act)||"",focusKey:(o.dataset&&o.dataset.focusKey)||""}:null;})()');
    const after = await scrollSnapshot();
    const focusLog = await js('(function(){return (window.__pstFocusLog||[]).slice(' + marker + ');})()');
    return { ok: true, focusOk: true, active, old, before, after, focusLog, focusCalls: focusLog.length };
  };

  /* RC30 Phase A：点击交互测试辅助（真实配置快照 / toast / 详情页头 / 全部项目激活态）。 */
  const cfgFileQ = ctx.userConfigPath ? ctx.userConfigPath() : '';
  const cfgSnap = () => {
    try {
      const st = fs.statSync(cfgFileQ);
      return { exists: true, size: st.size, mtimeMs: st.mtimeMs, raw: fs.readFileSync(cfgFileQ, 'utf8') };
    } catch (e) { return { exists: false, size: 0, mtimeMs: 0, raw: '' }; }
  };
  const cfgUnchanged = (a, b) => !!a && !!b && a.exists === b.exists && a.size === b.size && a.mtimeMs === b.mtimeMs && a.raw === b.raw;
  const samePathQ = (a, b) => path.resolve(String(a || '')).toLowerCase() === path.resolve(String(b || '')).toLowerCase();
  const activeProjectId = () => js('(function(){var a=window.__pst.stateActive();return a&&a.id?a.id:"";})()');
  const clearToasts = () => js('(function(){Array.prototype.forEach.call(document.querySelectorAll(".toast"),function(t){t.remove();});return true;})()');
  const toastText = () => js('(function(){var t=document.querySelector(".toast");return t?t.textContent.trim():"";})()');
  const detailHeadInfo = () => js('(function(){var n=document.querySelector(".page-detail .phead-name");var cur=document.querySelector(".page-detail .phead-tools .phead-active");var b=document.querySelector(".page-detail .phead-tools [data-act=\\"set-active\\"]");return {page:window.__pst.pageName(),name:n?n.textContent.trim():"",cur:!!cur,headerActive:cur?cur.textContent.trim():"",btn:b?{tag:b.tagName,text:b.textContent.trim(),aria:b.getAttribute("aria-label")||"",title:b.title||"",disabled:!!b.disabled,tabIndex:b.tabIndex,type:b.type}:null};})()');
  const wallState = () => js('(function(){var page=document.querySelector(".page[data-page=\\"all\\"]");var ar=page?page.querySelector(".wrow.is-active"):null;var ac=page?page.querySelector(".wcard.is-current"):null;var a=window.__pst.stateActive();return {page:window.__pst.pageName(),present:!!page,listMode:!!(page&&page.querySelector(".wrow")),cardsMode:!!(page&&page.querySelector(".wcard")),activeRows:page?page.querySelectorAll(".wrow.is-active").length:0,activeCards:page?page.querySelectorAll(".wcard.is-current").length:0,activeRow:ar?{id:ar.dataset.proj||"",pill:(ar.querySelector(".pill.active")||{}).textContent||"",setBtn:!!ar.querySelector("[data-act=\\"set-active\\"]")}:null,activeCard:ac?{id:ac.dataset.proj||"",on:(ac.querySelector(".wcard-on")||{}).textContent||"",badge:(ac.querySelector(".wcard-badge.current")||{}).textContent||"",setBtn:!!ac.querySelector("[data-act=\\"set-active\\"]")}:null,activeId:a&&a.id?a.id:"",toast:(document.querySelector(".toast")||{}).textContent||""};})()');
  const clickVisible = async sel => {
    const found = await js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return false;try{e.scrollIntoView({block:"center"});}catch(err){}return true;})()');
    if (!found) return { ok: false, why: 'missing' };
    await sleep(200);
    return realClick(sel);
  };
  const detailCross = info => {
    if (!info || !info.markChips || !info.kindChips) return { ok: false };
    const markSel = info.markChips.filter(c => c.pressed)[0] || null;
    const kindSel = info.kindChips.filter(c => c.pressed)[0] || null;
    const n = info.rowCount;
    const markSum = info.markChips.slice(1).reduce((a, c) => a + c.count, 0);
    const kindSum = info.kindChips.slice(1).reduce((a, c) => a + c.count, 0);
    const markAll = info.markChips[0].count;
    const kindAll = info.kindChips[0].count;
    const unmarked = markAll - markSum;
    const ok = !!markSel && !!kindSel && markSel.count === n && kindSel.count === n &&
      kindAll === kindSum && markAll === markSum + unmarked &&
      (info.kind !== 'all' || kindAll === n) && (info.mark !== 'all' || markAll === n) &&
      (info.mark !== 'all' || unmarked !== 0 || markSum === n);
    return { ok, n, mark: info.mark, kind: info.kind, markSel: markSel && markSel.mark, markSelCount: markSel && markSel.count,
      kindSel: kindSel && kindSel.kind, kindSelCount: kindSel && kindSel.count,
      markAll, markSum, unmarked, kindAll, kindSum };
  };
  const detailRowLayout = () => js('(function(){var pb=document.querySelector(".page-detail .pagebody");var pr=pb?pb.getBoundingClientRect():null;return Array.prototype.map.call(document.querySelectorAll(".page-detail .erow"),function(r){var b=r.getBoundingClientRect();return {key:r.dataset.key||"",top:Math.round(b.top),bottom:Math.round(b.bottom),h:Math.round(b.height),displayed:b.width>0&&b.height>0,insideBody:!!pr&&b.top>=pr.top-1&&b.bottom<=pr.bottom+1&&b.left>=pr.left-1&&b.right<=pr.right+1};});})()');
  const locateUiGone = () => js('(function(){return {bar:!!document.querySelector(".locatebar"),btn:!!document.querySelector(".locbtn"),located:!!document.querySelector(".erow.is-located"),attr:!!document.querySelector("[data-act=\\"locate-mark\\"]")};})()');
  const sumGroups = arr => (arr || []).reduce((a, t) => a + (parseInt(t, 10) || 0), 0);

  /* 筛选栏布局：筛选栏分组布局实测（真实 getBoundingClientRect / getComputedStyle）。
     recentSplitAudit：最近改动工具条 —— 类型组 + 只看当前 / 右侧组（标记 + 搜索）。
     detailSplitAudit：详情工程筛选行 —— 左侧类型组 / 右侧组（标记 + 搜索）。 */
  const recentSplitAudit = () => js(`(function(){
    var tb = document.querySelector('.page[data-page="recent"] .toolbar.recent-toolbar');
    if (!tb) return null;
    var tr = tb.getBoundingClientRect();
    var cs = getComputedStyle(tb);
    var padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    var box = function(el){ if (!el) return null; var r = el.getBoundingClientRect(); return { l:Math.round(r.left), r:Math.round(r.right), t:Math.round(r.top), b:Math.round(r.bottom), w:Math.round(r.width), h:Math.round(r.height) }; };
    var kind = box(tb.querySelector('.seg'));
    var toggle = box(tb.querySelector('.toggle'));
    var mark = box(tb.querySelector('.markctl'));
    var markSeg = box(tb.querySelector('.markctl .seg'));
    var markLabel = box(tb.querySelector('.markctl .grpctl-label'));
    var search = box(tb.querySelector('.search'));
    var chips = Array.prototype.map.call(tb.querySelectorAll('.markctl [data-seg="mark"]'), function(b){ var r = b.getBoundingClientRect(); return { l:Math.round(r.left), r:Math.round(r.right), t:Math.round(r.top), b:Math.round(r.bottom), w:Math.round(r.width), h:Math.round(r.height) }; });
    var boxes = { kind:kind, toggle:toggle, mark:mark, markSeg:markSeg, markLabel:markLabel, search:search };
    var keys = Object.keys(boxes);
    var inside = function(b){ return !!b && b.l >= tr.left - 1 && b.r <= tr.right + 1 && b.t >= tr.top - 1 && b.b <= tr.bottom + 1 && b.l >= -1 && b.r <= window.innerWidth + 1; };
    var ov = function(a, b){ return !!a && !!b && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1; };
    var overlaps = [];
    for (var i = 0; i < keys.length; i++) for (var j = i + 1; j < keys.length; j++) {
      var ka = keys[i], kb = keys[j];
      /* 父容器 mark 与自身标签 / 内部 seg 天然包含，不算重叠 */
      if ((ka === 'mark' && (kb === 'markSeg' || kb === 'markLabel')) || (kb === 'mark' && (ka === 'markSeg' || ka === 'markLabel'))) continue;
      if (ov(boxes[ka], boxes[kb])) overlaps.push(ka + '/' + kb);
    }
    for (var c = 0; c < chips.length; c++) for (var d = c + 1; d < chips.length; d++) if (ov(chips[c], chips[d])) overlaps.push('chip' + c + '/chip' + d);
    var chipsRow = chips.length > 0 && chips.every(function(x){ return Math.abs(x.t - chips[0].t) <= 1 && Math.abs(x.b - chips[0].b) <= 1; });
    var markIntact = !!(mark && markLabel && markSeg && chips.length === 4 && chipsRow && mark.h <= 40 &&
      markLabel.l >= mark.l - 1 && markLabel.r <= chips[0].l + 1 &&
      chips.every(function(x){ return x.l >= mark.l - 1 && x.r <= mark.r + 1 && x.t >= mark.t - 1 && x.b <= mark.b + 1 && x.h >= 24 && x.h <= 32; }));
    return {
      winW: window.innerWidth,
      tb: { l:Math.round(tr.left), r:Math.round(tr.right), t:Math.round(tr.top), b:Math.round(tr.bottom), w:Math.round(tr.width), h:Math.round(tr.height), client:tb.clientWidth, scroll:tb.scrollWidth, overflow:tb.scrollWidth > tb.clientWidth + 1, padL:Math.round(padL), padR:Math.round(padR) },
      boxes: boxes, chips: chips, overlaps: overlaps, markIntact: markIntact,
      gapKindMark: kind && mark ? Math.round(mark.l - kind.r) : -1,
      gapToggleMark: toggle && mark ? Math.round(mark.l - toggle.r) : -1,
      gapMarkSearch: mark && search ? Math.round(search.l - mark.r) : -1,
      kindLeftOfMark: !!(kind && mark && mark.l > kind.r),
      markNearRight: !!(mark && search && mark.r <= search.l + 1 && (mark.l + mark.r) / 2 > (tr.left + tr.right) / 2),
      searchRightAligned: !!(search && Math.abs(search.r - (tr.right - padR)) <= 2),
      kindLeftAligned: !!(kind && Math.abs(kind.l - (tr.left + padL)) <= 2),
      singleRow: !!(kind && toggle && mark && search && Math.abs(kind.t - toggle.t) <= 2 && Math.abs(kind.t - mark.t) <= 2 && Math.abs(kind.t - search.t) <= 2),
      allInside: keys.every(function(k){ return inside(boxes[k]); }) && chips.every(inside),
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  })()`);
  const detailSplitAudit = () => js(`(function(){
    var fr = document.querySelector('.page-detail .filterrow');
    if (!fr) return null;
    var rr = fr.getBoundingClientRect();
    var cs = getComputedStyle(fr);
    var padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    var content = document.querySelector('.page-detail .content');
    var cr = content ? content.getBoundingClientRect() : null;
    var segbar = document.querySelector('.page-detail .secbar .seg');
    var box = function(el){ if (!el) return null; var r = el.getBoundingClientRect(); return { l:Math.round(r.left), r:Math.round(r.right), t:Math.round(r.top), b:Math.round(r.bottom), w:Math.round(r.width), h:Math.round(r.height) }; };
    var kindEl = fr.querySelector('.fchips:not(.markf)');
    var kindLabelEl = kindEl ? kindEl.querySelector('.grpctl-label') : null;
    var markEl = fr.querySelector('.markf');
    var labelEl = markEl ? markEl.querySelector('.grpctl-label') : null;
    var searchEl = fr.querySelector('.search');
    var frightEl = fr.querySelector('.fright');
    var frightCs = frightEl ? getComputedStyle(frightEl) : null;
    var kind = box(kindEl), mark = box(markEl), markLabel = box(labelEl), kindLabel = box(kindLabelEl), search = box(searchEl);
    var chips = Array.prototype.map.call(fr.querySelectorAll('.markf [data-emark]'), function(b){ var r = b.getBoundingClientRect(); return { l:Math.round(r.left), r:Math.round(r.right), t:Math.round(r.top), b:Math.round(r.bottom), w:Math.round(r.width), h:Math.round(r.height) }; });
    var kindChips = Array.prototype.map.call(fr.querySelectorAll('[data-ekind]'), function(b){ var r = b.getBoundingClientRect(); return { l:Math.round(r.left), r:Math.round(r.right), t:Math.round(r.top), b:Math.round(r.bottom), w:Math.round(r.width), h:Math.round(r.height) }; });
    var boxes = { kind:kind, mark:mark, markLabel:markLabel, search:search };
    var keys = Object.keys(boxes);
    var inside = function(b){ return !!b && b.l >= rr.left - 1 && b.r <= rr.right + 1 && b.t >= rr.top - 1 && b.b <= rr.bottom + 1 && b.l >= -1 && b.r <= window.innerWidth + 1; };
    var ov = function(a, b){ return !!a && !!b && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1; };
    var overlaps = [];
    for (var i = 0; i < keys.length; i++) for (var j = i + 1; j < keys.length; j++) {
      var ka = keys[i], kb = keys[j];
      /* 父容器 mark 与其内部标签天然包含，不算重叠 */
      if ((ka === 'mark' && kb === 'markLabel') || (kb === 'mark' && ka === 'markLabel')) continue;
      if (ov(boxes[ka], boxes[kb])) overlaps.push(ka + '/' + kb);
    }
    var allChips = chips.concat(kindChips);
    for (var c = 0; c < allChips.length; c++) for (var d = c + 1; d < allChips.length; d++) if (ov(allChips[c], allChips[d])) overlaps.push('chip' + c + '/chip' + d);
    if (markLabel && chips.length && ov(markLabel, chips[0])) overlaps.push('markLabel/chip0');
    var chipsRow = chips.length === 4 && chips.every(function(x){ return Math.abs(x.t - chips[0].t) <= 1 && Math.abs(x.b - chips[0].b) <= 1; });
    var markIntact = !!(mark && markLabel && chips.length === 4 && chipsRow && mark.h <= 40 &&
      markLabel.l >= mark.l - 1 && markLabel.r <= chips[0].l + 1 &&
      chips.every(function(x, idx){ return x.l >= mark.l - 1 && x.r <= mark.r + 1 && x.t >= mark.t - 1 && x.b <= mark.b + 1 && x.h >= 24 && x.h <= 32 && (idx === 0 || x.l >= chips[idx - 1].r - 1); }));
    return {
      winW: window.innerWidth,
      fr: { l:Math.round(rr.left), r:Math.round(rr.right), t:Math.round(rr.top), b:Math.round(rr.bottom), w:Math.round(rr.width), h:Math.round(rr.height), client:fr.clientWidth, scroll:fr.scrollWidth, overflow:fr.scrollWidth > fr.clientWidth + 1, padL:Math.round(padL), padR:Math.round(padR) },
      content: { client:content ? content.clientWidth : -1, scroll:content ? content.scrollWidth : -1, overflow:content ? content.scrollWidth > content.clientWidth + 1 : true, rect:cr ? { l:Math.round(cr.left), r:Math.round(cr.right), w:Math.round(cr.width) } : null },
      boxes: boxes, chips: chips, overlaps: overlaps, markIntact: markIntact,
      kindLabel: kindLabel,
      frightJustify: frightCs ? frightCs.justifyContent : '',
      leadAlignDelta: (kindLabel && markLabel) ? Math.abs(kindLabel.l - markLabel.l) : -1,
      markLeadLeftAligned: !!(markLabel && Math.abs(markLabel.l - (rr.left + padL)) <= 2),
      gapKindMark: kind && mark ? Math.round(mark.l - kind.r) : -1,
      gapMarkSearch: mark && search ? Math.round(search.l - mark.r) : -1,
      kindLeftOfMark: !!(kind && mark && mark.l > kind.r),
      markNearRight: !!(mark && search && mark.r <= search.l + 1 && (mark.l + mark.r) / 2 > (rr.left + rr.right) / 2),
      searchRightAligned: !!(search && Math.abs(search.r - (rr.right - padR)) <= 2),
      kindLeftAligned: !!(kind && Math.abs(kind.l - (rr.left + padL)) <= 2),
      kindMarkSameRow: !!(kind && mark && Math.abs(kind.t - mark.t) <= 2 && Math.abs(kind.b - mark.b) <= 2),
      markSearchSameRow: !!(mark && search && Math.abs(mark.t - search.t) <= 2 && Math.abs(mark.b - search.b) <= 2),
      markBelowKind: !!(kind && mark && mark.t >= kind.b + 4),
      allInside: keys.every(function(k){ return inside(boxes[k]); }) && allChips.every(inside) && (!kindLabelEl || inside(kindLabel)),
      segGap: (function(){ if (!segbar || !kindChips.length) return -99; return Math.round(kindChips[0].t - segbar.getBoundingClientRect().bottom); })(),
      docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  })()`);

  const body = async () => {
    try {
      /* 页面 JS 错误钩子（window error / unhandledrejection），收尾断言 pageErrors=[]。 */
      await js('(function(){if(window.__qlErrHook)return true;window.__qlErrors=[];window.addEventListener("error",function(e){window.__qlErrors.push({type:"error",msg:String(e.message||e.error||""),src:String(e.filename||"")});});window.addEventListener("unhandledrejection",function(e){window.__qlErrors.push({type:"rejection",msg:String(e.reason&&(e.reason.stack||e.reason.message)||e.reason||"")});});window.__qlErrHook=true;return true;})()');
      /* 通用静态断言：筛选视图/点击处理不含滚动定位或高亮类，焦点恢复使用 preventScroll。 */
      const appSrc = fs.readFileSync(path.join(__dirname, 'renderer', 'app.js'), 'utf8');
      const cssSrc = fs.readFileSync(path.join(__dirname, 'renderer', 'styles.css'), 'utf8');
      const sliceBetween = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + a.length); return i >= 0 && j > i ? src.slice(i, j) : ''; };
      const filterClickSrc = sliceBetween(appSrc, "document.addEventListener('click', async function(e){", "document.addEventListener('dblclick'");
      const recentViewSrc = sliceBetween(appSrc, 'function recentView(){', 'function inspectorHtml(');
      const detailViewSrc = sliceBetween(appSrc, 'function detailView(){', 'function outputByKey(');
      const renderFocusSrc = sliceBetween(appSrc, 'if (S.focusKey) {', 'if (S.scrollSel) {');
      /* 产出关联选择器（台账 2A）：键盘上下移动只滚动选择器当前选项到可视区，不属于筛选视图/点击筛选处理。 */
      const pickerNavSrc = sliceBetween(appSrc, 'function moveLinkPick(', 'async function confirmLinkPick(');
      const pickerScrollCalls = (pickerNavSrc.match(/scrollIntoView/g) || []).length;
      const filterScrollCalls = (filterClickSrc + recentViewSrc + detailViewSrc).match(/scrollIntoView|scrollTo\s*\(|scrollBy\s*\(/g) || [];
      const locateCss = cssSrc.match(/is-located|locatebar|locbtn|mark-locate|scroll-locate/g) || [];
      const wholeScrollInto = appSrc.match(/scrollIntoView/g) || [];
      const nonPickerScrollInto = wholeScrollInto.length - pickerScrollCalls;
      const wholeScrollTo = appSrc.match(/scrollTo\s*\(/g) || [];
      const focusKeysOk = appSrc.indexOf('data-act="only-active" data-focus-key="recent-only-active"') >= 0 &&
        appSrc.indexOf('data-act="recent-mark-all" data-focus-key="recent-empty-mark-all"') >= 0 &&
        appSrc.indexOf('data-act="recent-filters-clear" data-focus-key="recent-empty-filters-clear"') >= 0 &&
        appSrc.indexOf('data-act="detail-filters-clear" data-focus-key="detail-empty-filters-clear"') >= 0 &&
        recentViewSrc.indexOf('data-focus-key="recent-kind-') >= 0 &&
        detailViewSrc.indexOf('data-focus-key="detail-kind-all"') >= 0 &&
        appSrc.indexOf('data-focus-key="detail-ocat-') >= 0 &&
        appSrc.indexOf('data-focus-key="detail-view-') >= 0;
      check(filterScrollCalls.length === 0 && nonPickerScrollInto === 3 && pickerScrollCalls === 2 && wholeScrollTo.length === 0 &&
        renderFocusSrc.indexOf('preventScroll: true') >= 0 && locateCss.length === 0 && appSrc.indexOf('data-act="locate-mark"') < 0 && focusKeysOk,
        '纯筛选静态检查：筛选视图与点击处理无 scrollIntoView/scrollTo/定位高亮类（产出关联选择器键盘定位除外）；焦点恢复使用 preventScroll 且辅助控件焦点键齐全',
        JSON.stringify({ filterScrollCalls, scrollIntoViewTotal: wholeScrollInto.length, pickerScrollCalls, nonPickerScrollInto, scrollToTotal: wholeScrollTo.length, focusPreventScroll: renderFocusSrc.indexOf('preventScroll: true') >= 0, locateCss, focusKeysOk }));

      /* ============================================================
         1) 最近改动：按标记筛选控件 + 多项目 / 13 工程压力筛选
         ============================================================ */
      await waitJs('window.__pst && window.__pst.stateProjects && window.__pst.stateProjects().length===5', 15000);
      const projects = await js('window.__pst.stateProjects()');
      const byId = {};
      projects.forEach(p => { byId[p.id] = p; });
      const p101 = byId.P101, p102 = byId.P102, p103 = byId.P103, p104 = byId.P104, p105 = byId.P105;
      check(projects.length === 5 && !!(p101 && p102 && p103 && p104 && p105), '临时项目根加载 5 个项目（含超长客户名空项目 P105）', projects.map(p => p.id).join(','));
      check(!!(p101 && p101.path && fs.existsSync(p101.path)), 'P101 临时项目目录存在（非真实项目）', p101 && p101.path);

      await fireApply({ page: 'recent', recentMark: 'all', kind: 'all', onlyActive: false, query: '' });
      const recentReady = await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.rowCount===18&&i.groupCount>=1;})()', 10000);
      let ri = await js('window.__pst.recentMarkInfo()');
      check(recentReady && !!ri, '最近改动压力场景：18 个工程全部列出（P101 13 个 / P102 3 / P103 2）', ri && JSON.stringify({ rowCount: ri.rowCount, groupCount: ri.groupCount, counts: ri.counts }));
      if (!ri) ri = { chips: [], counts: {}, rows: [] };

      check(ri.current === 'all' && ri.counts && ri.counts.all === 18 && ri.counts.main === 3 && ri.counts.key === 4 && ri.counts.test === 3,
        '最近改动按真实标记计数（全部 18 / 主工程 3 / 重点 4 / 测试 3）', JSON.stringify(ri.counts));
      check(ri.labelText === '标记' && ri.ariaLabel === '按工程标记筛选', '最近改动「标记」筛选控件可读且有无障碍组名', JSON.stringify({ label: ri.labelText, aria: ri.ariaLabel }));
      const expChips = [['all', '全部', 18], ['main', '主工程', 3], ['key', '重点', 4], ['test', '测试', 3]];
      const chipsOk = ri.chips.length === 4 && expChips.every((e, i) => {
        const c = ri.chips[i];
        return c.val === e[0] && c.text.replace(/\s+/g, '') === (e[1] + e[2]) && c.pressed === (i === 0) &&
          !!c.title && c.h >= 24 && c.h <= 32 && c.w >= 28;
      });
      check(chipsOk, '「标记」筛选 4 个胶囊：文案+计数正确、高度/宽度足够、当前全部', JSON.stringify(ri.chips));
      check(ri.toolbarOverflow === false && ri.groupCount >= 2, '最近改动工具条加入标记筛选后不溢出且时间分组保留', JSON.stringify({ overflow: ri.toolbarOverflow, groups: ri.groupCount, lines: ri.toolbarLineCount }));
      check(ri.rowCount === 18 && ri.selectedKey === null && ri.inspectorVisible === false, '最近改动初始无选中、无检查器', JSON.stringify({ rows: ri.rowCount, sel: ri.selectedKey }));

      /* Item 21：最近改动行今天/昨天显示具体修改时间（HH:MM），更早保持原样，title 完整日期时间，分组标题不变 */
      const rt0 = await js('window.__pst.recentTimeRows()');
      const rt0Now = Date.now();
      const rt0Audit = timeRowsAudit(rt0, rt0Now);
      const rt0Groups = await js('window.__pst.recentGroupTitles()');
      const rt0Cells = await timeCellLayout('.page[data-page="recent"] .rrow .rtime');
      const descTitleRe = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
      check(rt0Audit.count === 18 && rt0Audit.today > 0 && rt0Audit.yesterday > 0 && rt0Audit.earlier > 0 &&
        rt0Audit.todayFormatted === rt0Audit.today && rt0Audit.yesterdayFormatted === rt0Audit.yesterday &&
        rt0Audit.olderShapeOk && rt0Audit.titlesOk && rt0Audit.bareDay === 0 && rt0Audit.problems.length === 0 &&
        Array.isArray(rt0Groups) && rt0Groups.length >= 2 &&
        rt0Groups.every(t => ['今天', '昨天', '本周', '更早'].indexOf(t) >= 0) &&
        rt0Groups.indexOf('今天') >= 0 && rt0Groups.indexOf('昨天') >= 0 &&
        rt0.every(r => descTitleRe.test(r.title)),
        '最近改动行：今天显示「今天 HH:MM」/ 昨天显示「昨天 HH:MM」/ 更早保持原格式，title 为完整日期时间，分组标题仍只有「今天/昨天/本周/更早」',
        JSON.stringify({ groups: rt0Groups, audit: { today: rt0Audit.today, yesterday: rt0Audit.yesterday, earlier: rt0Audit.earlier, todayFormatted: rt0Audit.todayFormatted, yesterdayFormatted: rt0Audit.yesterdayFormatted, olderShapeOk: rt0Audit.olderShapeOk, titlesOk: rt0Audit.titlesOk }, problems: rt0Audit.problems.slice(0, 5), sample: rt0.slice(0, 4) }));
      check(timeCellsOk(rt0Cells) && rt0Cells.length === 18,
        '最近改动 1280：今天/昨天具体时间单行显示，不折行、不截断、不溢出所在行',
        JSON.stringify(rt0Cells.slice(0, 5)));
      const rcToolbarBox = await js('(function(){var tb=document.querySelector(".toolbar.recent-toolbar");if(!tb)return null;var tr=tb.getBoundingClientRect();var chips=Array.prototype.map.call(tb.querySelectorAll(".markctl .seg button"),function(b){var r=b.getBoundingClientRect();return {l:Math.round(r.left),r:Math.round(r.right),t:Math.round(r.top),b:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height),inside:r.left>=tr.left-1&&r.right<=tr.right+1};});return {tb:{l:Math.round(tr.left),r:Math.round(tr.right),w:Math.round(tr.width)},chips:chips,label:!!tb.querySelector(".markctl .grpctl-label")};})()');
      check(!!rcToolbarBox && rcToolbarBox.label && rcToolbarBox.chips.length === 4 && rcToolbarBox.chips.every(c => c.inside && c.w >= 28 && c.h >= 24),
        '「标记」筛选与工具条均在可视区域内', JSON.stringify(rcToolbarBox));

      /* 筛选栏布局：1280 最近改动 —— 类型组靠左，标记组与搜索框靠右成组，两组间隔明显、无重叠/溢出 */
      const rcSplit1280 = await recentSplitAudit();
      check(rcSplit1280 && rcSplit1280.winW === 1280 && rcSplit1280.kindLeftAligned && rcSplit1280.kindLeftOfMark &&
        rcSplit1280.gapKindMark >= 24 && rcSplit1280.gapToggleMark >= 24 &&
        rcSplit1280.gapMarkSearch >= 0 && rcSplit1280.gapMarkSearch <= 16 && rcSplit1280.markNearRight && rcSplit1280.searchRightAligned &&
        rcSplit1280.singleRow && rcSplit1280.markIntact && rcSplit1280.overlaps.length === 0 && rcSplit1280.allInside &&
        rcSplit1280.tb.overflow === false && rcSplit1280.docOverflow === false,
        '1280 最近改动布局：类型靠左、标记+搜索靠右成组，类型组右缘到标记组左缘间隔 ≥24px，无重叠无溢出',
        JSON.stringify({ gapKindMark: rcSplit1280 && rcSplit1280.gapKindMark, gapToggleMark: rcSplit1280 && rcSplit1280.gapToggleMark, gapMarkSearch: rcSplit1280 && rcSplit1280.gapMarkSearch, kind: rcSplit1280 && rcSplit1280.boxes.kind, mark: rcSplit1280 && rcSplit1280.boxes.mark, search: rcSplit1280 && rcSplit1280.boxes.search, overlaps: rcSplit1280 && rcSplit1280.overlaps, overflow: rcSplit1280 && rcSplit1280.tb.overflow }));

      /* RC23 回归：页头/工具条/无表头/无左侧竖线/无阴影/对比度 */
      const rha = await js('window.__pst.recentHeaderAudit()');
      check(!!rha && rha.headers === 0 && rha.flatHeaders === 0 && rha.searchBelowGroup && rha.searchRightAligned && rha.toolbarOverflow === false &&
        rha.rowParts && rha.rowParts.mark && rha.rowParts.name && rha.rowParts.project && rha.rowParts.kindIcon && !rha.rowParts.kindText && rha.rowParts.timeRight === 'right',
        'RC23 最近改动页头/搜索右置/自解释行保持', rha && JSON.stringify({ overflow: rha.toolbarOverflow, below: rha.searchBelowGroup, right: rha.searchRightAligned, parts: rha.rowParts }));
      check((await js('window.__pst.pageGroupControlCount()')) === 1, 'RC23 最近改动页内分组控件仍为 1 个（标记筛选控件不占用 grpctl）', await js('window.__pst.pageGroupControlCount()'));
      check((await js('window.__pst.leftBarViolations()')).length === 0, '最近改动无 border-left / 伪元素竖条', JSON.stringify(await js('window.__pst.leftBarViolations()')));
      const sa0 = await js('window.__pst.shadowAudit()');
      check(sa0 && sa0.cssDecls === 0 && sa0.computed === 0, '最近改动无阴影（CSS 声明 0 / 计算样式 0）', JSON.stringify(sa0));
      const ca0 = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(ca0.relevant.length === 0, '最近改动新增/激活类文字对比度达标', JSON.stringify({ totalFailures: ca0.total, relevant: ca0.relevant }));
      await shot('01-recent-all.png');

      /* 主工程筛选 */
      const rcMain = await realClick('.markctl [data-seg="mark"][data-val="main"]');
      await waitJs('window.__pst.recentMarkInfo() && window.__pst.recentMarkInfo().current==="main"', 5000);
      const riMain = await js('window.__pst.recentMarkInfo()');
      const rowsMain = await recentRows();
      const mainNames = ['星河汽车_AE_主合成_V05_凯文.aep', '星河汽车_PR_剪辑主工程_V04_凯文.prproj', '新岚科技_AE_主合成_V03_凯文.aep'];
      check(rcMain.ok && riMain.rowCount === 3 && rowsMain.length === 3 &&
        rowsMain.every(r => r.mark === 'main' && /\bis-main\b/.test(r.cls) && r.label === '主工程') &&
        mainNames.every(n => rowsMain.some(r => r.name === n)),
        '最近改动按主工程筛选：仅 3 个主工程，名称旁带主工程标签', JSON.stringify(rowsMain.map(r => r.name)));
      check(riMain.counts && riMain.counts.all === 18 && riMain.counts.main === 3 && riMain.counts.key === 4 && riMain.counts.test === 3,
        '最近改动主工程筛选不改变基范围计数', JSON.stringify(riMain.counts));
      check(riMain.chips[1] && riMain.chips[1].pressed === true && riMain.chips[0].pressed === false && riMain.toolbarOverflow === false,
        '主工程筛选胶囊高亮且工具条不溢出', JSON.stringify(riMain.chips.map(c => c.val + ':' + c.pressed)));
      await shot('02-recent-filter-main.png');

      /* 重点筛选 */
      await realClick('.markctl [data-seg="mark"][data-val="key"]');
      await waitJs('window.__pst.recentMarkInfo() && window.__pst.recentMarkInfo().current==="key"', 5000);
      const riKey = await js('window.__pst.recentMarkInfo()');
      const rowsKey = await recentRows();
      const keyNames = ['星河汽车_CG_产品镜头_V03_凯文.c4d', '星河汽车_BL_灯光_V02_凯文.blend', '星河汽车_CG_片头三维_V01_凯文.c4d', '新岚科技_CG_产品渲染_V02_凯文.c4d'];
      check(riKey.rowCount === 4 && rowsKey.length === 4 &&
        rowsKey.every(r => r.mark === 'key' && /\bis-key\b/.test(r.cls) && r.label === '重点') &&
        keyNames.every(n => rowsKey.some(r => r.name === n)),
        '最近改动按重点筛选：4 个重点工程（跨项目）', JSON.stringify(rowsKey.map(r => r.name)));
      check(riKey.toolbarOverflow === false, '重点筛选工具条不溢出', riKey.toolbarOverflow);
      await shot('03-recent-filter-key.png');

      /* 测试筛选：显式 test + 00_测试草稿无备注条目默认 test */
      await realClick('.markctl [data-seg="mark"][data-val="test"]');
      await waitJs('window.__pst.recentMarkInfo() && window.__pst.recentMarkInfo().current==="test"', 5000);
      const riTest = await js('window.__pst.recentMarkInfo()');
      const rowsTest = await recentRows();
      check(riTest.rowCount === 3 && rowsTest.length === 3 &&
        rowsTest.every(r => r.mark === 'test' && !/\bis-main\b|\bis-key\b/.test(r.cls)) &&
        rowsTest.some(r => r.name === '星河汽车_AE_草稿测试_V01_凯文.aep') &&
        rowsTest.some(r => r.name === '星河汽车_AE_测试版_V02_凯文.aep') &&
        rowsTest.some(r => r.name === '新岚科技_PR_测试剪辑_V01_凯文.prproj'),
        '最近改动按测试筛选：3 个测试工程（含 00_测试草稿默认测试）', JSON.stringify(rowsTest.map(r => r.name)));
      await shot('04-recent-filter-test.png');

      /* 选中检查器跨筛选保留 / 隐藏清空 */
      await realClick('.markctl [data-seg="mark"][data-val="all"]');
      await waitJs('window.__pst.recentMarkInfo() && window.__pst.recentMarkInfo().current==="all" && window.__pst.recentMarkInfo().rowCount===18', 5000);
      const selClick = await realClick('.page[data-page="recent"] .rrow.is-main');
      await waitJs('window.__pst.recentMarkInfo().selectedKey && window.__pst.recentMarkInfo().inspectorVisible', 5000);
      const selKey = (await js('window.__pst.recentMarkInfo()')).selectedKey;
      check(selClick.ok && !!selKey && (await js('!!document.querySelector(".page[data-page=\\"recent\\"] .rrow[aria-selected=\\"true\\"]")')),
        '最近改动选中主工程行并打开检查器', selKey);
      await realClick('.markctl [data-seg="mark"][data-val="main"]');
      await waitJs('window.__pst.recentMarkInfo().current==="main"', 4000);
      const afterKeep = await js('window.__pst.recentMarkInfo()');
      check(afterKeep.selectedKey === selKey && afterKeep.inspectorVisible === true && afterKeep.rowCount === 3,
        '筛选主工程仍包含选中行：检查器保留', JSON.stringify({ sel: afterKeep.selectedKey, insp: afterKeep.inspectorVisible, rows: afterKeep.rowCount }));
      await realClick('.markctl [data-seg="mark"][data-val="key"]');
      await waitJs('window.__pst.recentMarkInfo().current==="key"', 4000);
      const afterDrop = await js('window.__pst.recentMarkInfo()');
      check(afterDrop.selectedKey === null && afterDrop.inspectorVisible === false && afterDrop.rowCount === 4 &&
        !(await js('!!document.querySelector(".page[data-page=\\"recent\\"] .rrow[aria-selected=\\"true\\"]")')),
        '筛选重点隐藏选中主工程行：选中与检查器清空', JSON.stringify({ sel: afterDrop.selectedKey, insp: afterDrop.inspectorVisible }));
      if (await js('!!document.getElementById("inspector")')) { await escKey(); await sleep(120); }

      /* P1-1：检查器改标记把选中项筛掉 → 选中与检查器立即清除；恢复标记后回到可见 */
      await fireApply({ page: 'recent', recentMark: 'all', kind: 'all', onlyActive: false, query: '' });
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="all"&&i.rowCount===18&&i.selectedKey===null&&!i.inspectorVisible;})()', 6000);
      await realClick('.markctl [data-seg="mark"][data-val="main"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="main"&&i.rowCount===3;})()', 5000);
      const p102MainSel = await clickRecentRowByName('新岚科技_AE_主合成_V03_凯文.aep');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i.selectedKey&&i.inspectorVisible;})()', 8000);
      const beforeToggleMark = await js('window.__pst.recentMarkInfo()');
      const recentMarkToggle = await realClick('.markpick .markbtn[data-mark="key"]');
      const recentMarkDropped = await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="main"&&i.counts.main===2&&i.counts.key===5&&i.rowCount===2&&i.selectedKey===null&&!i.inspectorVisible;})()', 10000);
      const afterToggleMark = await js('window.__pst.recentMarkInfo()');
      const recentDroppedSelectedDom = await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow[aria-selected=\\"true\\"]").length');
      const p102KeySaved = await pollNotesStar(p102.path, '新岚科技_AE_主合成_V03_凯文.aep', 'key');
      check(p102MainSel.ok && beforeToggleMark.selectedKey === p102MainSel.key && beforeToggleMark.inspectorVisible &&
        recentMarkToggle.ok && recentMarkDropped && afterToggleMark.selectedKey === null && afterToggleMark.inspectorVisible === false &&
        recentDroppedSelectedDom === 0 && afterToggleMark.counts.main === 2 && afterToggleMark.counts.key === 5 && p102KeySaved,
        '最近改动：检查器把选中主工程改为重点 → 该行被主工程筛选隐藏，选中与检查器清空、计数实时更新并落盘',
        JSON.stringify({ before: { sel: beforeToggleMark.selectedKey && beforeToggleMark.selectedKey.split('\\').pop(), insp: beforeToggleMark.inspectorVisible }, after: { sel: afterToggleMark.selectedKey, insp: afterToggleMark.inspectorVisible, counts: afterToggleMark.counts, rows: afterToggleMark.rowCount }, domSelected: recentDroppedSelectedDom, star: notesStarOf(p102.path, '新岚科技_AE_主合成_V03_凯文.aep') }));
      await realClick('.markctl [data-seg="mark"][data-val="all"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="all"&&i.rowCount===18;})()', 5000);
      const p102RestoreSel = await clickRecentRowByName('新岚科技_AE_主合成_V03_凯文.aep');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i.selectedKey&&i.inspectorVisible;})()', 8000);
      await realClick('.markpick .markbtn[data-mark="main"]');
      const p102Restored = await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.counts.main===3&&i.counts.key===4&&i.inspectorVisible&&!!i.selectedKey;})()', 10000);
      const p102MainSaved = await pollNotesStar(p102.path, '新岚科技_AE_主合成_V03_凯文.aep', 'main');
      check(p102RestoreSel.ok && p102Restored && p102MainSaved,
        '最近改动：把 P102 主工程改回主工程，计数恢复 3/4 并落盘', JSON.stringify({ counts: (await js('window.__pst.recentMarkInfo().counts')), star: notesStarOf(p102.path, '新岚科技_AE_主合成_V03_凯文.aep') }));
      await escKey();
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.selectedKey===null&&!i.inspectorVisible;})()', 5000);

      /* P1-1：类型切换隐藏选中 → 清空；仍可见 → 保留 */
      const typeKeepSel = await clickRecentRowByName('星河汽车_AE_主合成_V05_凯文.aep');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i.selectedKey&&i.inspectorVisible;})()', 8000);
      const typeKeepKey = (await js('window.__pst.recentMarkInfo()')).selectedKey;
      await realClick('.page[data-page="recent"] [data-seg="kind"][data-val="AE"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===7;})()', 5000);
      const typeKeep = await js('window.__pst.recentMarkInfo()');
      check(typeKeepSel.ok && typeKeep.selectedKey === typeKeepKey && typeKeep.inspectorVisible === true && typeKeep.rowCount === 7,
        '最近改动：切到 AE 类型仍包含选中行 → 选中与检查器保留', JSON.stringify({ sel: typeKeep.selectedKey && typeKeep.selectedKey.split('\\').pop(), insp: typeKeep.inspectorVisible, rows: typeKeep.rowCount }));
      await realClick('.page[data-page="recent"] [data-seg="kind"][data-val="PR"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===4&&i.selectedKey===null&&!i.inspectorVisible;})()', 5000);
      const typeHide = await js('window.__pst.recentMarkInfo()');
      check(typeHide.selectedKey === null && typeHide.inspectorVisible === false && typeHide.rowCount === 4 &&
        (await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow[aria-selected=\\"true\\"]").length')) === 0,
        '最近改动：切到 PR 类型隐藏选中 AE 行 → 选中与检查器清空', JSON.stringify({ sel: typeHide.selectedKey, insp: typeHide.inspectorVisible, rows: typeHide.rowCount }));
      await realClick('.page[data-page="recent"] [data-seg="kind"][data-val="all"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===18;})()', 5000);

      /* P1-1：搜索隐藏选中 → 清空；仍可见 → 保留 */
      const searchKeepSel = await clickRecentRowByName('星河汽车_PR_剪辑主工程_V04_凯文.prproj');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i.selectedKey&&i.inspectorVisible;})()', 8000);
      const searchKeepKey = (await js('window.__pst.recentMarkInfo()')).selectedKey;
      await typeRecentQuery('星河汽车');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===13;})()', 5000);
      const searchKeep = await js('window.__pst.recentMarkInfo()');
      check(searchKeepSel.ok && searchKeep.selectedKey === searchKeepKey && searchKeep.inspectorVisible === true && searchKeep.rowCount === 13,
        '最近改动：搜索「星河汽车」仍包含选中行 → 选中与检查器保留', JSON.stringify({ sel: searchKeep.selectedKey && searchKeep.selectedKey.split('\\').pop(), insp: searchKeep.inspectorVisible, rows: searchKeep.rowCount }));
      await typeRecentQuery('新岚科技');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===3&&i.selectedKey===null&&!i.inspectorVisible;})()', 5000);
      const searchHide = await js('window.__pst.recentMarkInfo()');
      check(searchHide.selectedKey === null && searchHide.inspectorVisible === false && searchHide.rowCount === 3 &&
        (await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow[aria-selected=\\"true\\"]").length')) === 0,
        '最近改动：搜索「新岚科技」隐藏选中 P101 行 → 选中与检查器清空', JSON.stringify({ sel: searchHide.selectedKey, insp: searchHide.inspectorVisible, rows: searchHide.rowCount }));
      await typeRecentQuery('');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===18&&i.selectedKey===null&&!i.inspectorVisible;})()', 5000);

      /* P1-1：仅当前项目切换隐藏选中 → 清空；仍可见 → 保留 */
      const onlySelP102 = await clickRecentRowByName('新岚科技_AE_主合成_V03_凯文.aep');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i.selectedKey&&i.inspectorVisible;})()', 8000);
      const onlyKeyP102 = (await js('window.__pst.recentMarkInfo()')).selectedKey;
      await realClick('.page[data-page="recent"] [data-act="only-active"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===13&&i.selectedKey===null&&!i.inspectorVisible;})()', 5000);
      const onlyHide = await js('window.__pst.recentMarkInfo()');
      check(onlySelP102.ok && onlyHide.rowCount === 13 && onlyHide.selectedKey === null && onlyHide.inspectorVisible === false,
        '最近改动：开启「只看当前项目」隐藏 P102 选中行 → 选中与检查器清空', JSON.stringify({ rowCount: onlyHide.rowCount, sel: onlyHide.selectedKey, insp: onlyHide.inspectorVisible }));
      await realClick('.page[data-page="recent"] [data-act="only-active"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===18;})()', 5000);
      const onlyKeepSel = await clickRecentRowByName('星河汽车_AE_主合成_V05_凯文.aep');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i.selectedKey&&i.inspectorVisible;})()', 8000);
      const onlyKeepKey = (await js('window.__pst.recentMarkInfo()')).selectedKey;
      await realClick('.page[data-page="recent"] [data-act="only-active"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===13;})()', 5000);
      const onlyKeep = await js('window.__pst.recentMarkInfo()');
      check(onlyKeepSel.ok && onlyKeep.selectedKey === onlyKeepKey && onlyKeep.inspectorVisible === true && onlyKeep.rowCount === 13,
        '最近改动：开启「只看当前项目」仍包含选中 P101 行 → 选中与检查器保留', JSON.stringify({ rowCount: onlyKeep.rowCount, sel: onlyKeep.selectedKey && onlyKeep.selectedKey.split('\\').pop(), insp: onlyKeep.inspectorVisible }));
      await realClick('.page[data-page="recent"] [data-act="only-active"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===18;})()', 5000);
      await escKey();
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.selectedKey===null&&!i.inspectorVisible;})()', 5000);

      /* P2-1：最近改动标记胶囊键盘激活后焦点保留在同一胶囊的新节点（非 body） */
      const recentKeyFocus = await realKeyOn('.markctl [data-seg="mark"][data-val="main"]', 'Space');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="main"&&i.rowCount===3;})()', 5000);
      const recentKeyActive = await js('(function(){var a=document.activeElement;return a?{tag:a.tagName,focusKey:a.dataset.focusKey||"",pressed:a.getAttribute("aria-pressed")}:null;})()');
      check(recentKeyFocus.ok && recentKeyFocus.old && !recentKeyFocus.old.same && !recentKeyFocus.old.connected &&
        recentKeyActive && recentKeyActive.tag === 'BUTTON' && recentKeyActive.focusKey === 'recent-mark-main' && recentKeyActive.pressed === 'true' &&
        recentKeyFocus.active && recentKeyFocus.active.focusKey === 'recent-mark-main' && recentKeyFocus.active.connected,
        '最近改动标记胶囊键盘（Space）筛选后焦点恢复到同一功能胶囊的新节点（不是 body）', JSON.stringify({ active: recentKeyActive, old: recentKeyFocus.old }));
      const recentKeyReset = await realKeyOn('.markctl [data-seg="mark"][data-val="all"]', 'Space');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="all"&&i.rowCount===18;})()', 5000);
      check(recentKeyReset.ok && recentKeyReset.active && recentKeyReset.active.focusKey === 'recent-mark-all' &&
        (await js('document.activeElement.getAttribute("aria-pressed")')) === 'true',
        '最近改动标记胶囊键盘切回「全部」同样恢复焦点', JSON.stringify(recentKeyReset.active));
      await js('document.activeElement && document.activeElement.blur && document.activeElement.blur()');

      /* P2（RC30 残留）：最近改动「只看当前项目」开关键盘激活后焦点恢复到同一开关的新节点 */
      const onlyKeyOn = await realKeyActivate('.page[data-page="recent"] [data-act="only-active"]', 'Space');
      const onlyOnReady = await waitJs('(function(){var i=window.__pst.recentMarkInfo();var sw=document.querySelector(".page[data-page=\\"recent\\"] .toolbar .toggle .sw");return !!i&&i.rowCount===13&&sw&&sw.getAttribute("aria-checked")==="true";})()', 5000);
      const onlyOnSw = await js('(function(){var sw=document.querySelector(".page[data-page=\\"recent\\"] .toolbar .toggle .sw");return sw?sw.getAttribute("aria-checked"):null;})()');
      check(onlyKeyOn.ok && onlyOnReady && onlyKeyOn.old && !onlyKeyOn.old.same && !onlyKeyOn.old.connected &&
        onlyKeyOn.active && onlyKeyOn.active.tag === 'BUTTON' && onlyKeyOn.active.act === 'only-active' &&
        onlyKeyOn.active.focusKey === 'recent-only-active' && onlyKeyOn.active.connected &&
        onlyKeyOn.focusCalls >= 1 && onlyKeyOn.focusLog.every(f => f.preventScroll) &&
        onlyKeyOn.focusLog.some(f => f.focusKey === 'recent-only-active') &&
        scrollEq(onlyKeyOn.before, onlyKeyOn.after) && onlyOnSw === 'true',
        '最近改动「只看当前项目」开关键盘（Space）切换后焦点恢复到同一开关的新节点、结果 13 行、滚动不变且 preventScroll',
        JSON.stringify({ active: onlyKeyOn.active, old: onlyKeyOn.old, calls: onlyKeyOn.focusCalls, log: onlyKeyOn.focusLog, before: onlyKeyOn.before, after: onlyKeyOn.after, sw: onlyOnSw }));
      const onlyKeyOff = await realKeyActivate('.page[data-page="recent"] [data-act="only-active"]', 'Space');
      const onlyOffReady = await waitJs('(function(){var i=window.__pst.recentMarkInfo();var sw=document.querySelector(".page[data-page=\\"recent\\"] .toolbar .toggle .sw");return !!i&&i.rowCount===18&&sw&&sw.getAttribute("aria-checked")==="false";})()', 5000);
      check(onlyKeyOff.ok && onlyOffReady && onlyKeyOff.active && onlyKeyOff.active.focusKey === 'recent-only-active' &&
        onlyKeyOff.active.connected && onlyKeyOff.focusCalls >= 1 && onlyKeyOff.focusLog.every(f => f.preventScroll) &&
        scrollEq(onlyKeyOff.before, onlyKeyOff.after),
        '最近改动「只看当前项目」开关键盘（Space）再次切回：18 行、焦点仍在开关、滚动不变且 preventScroll',
        JSON.stringify({ active: onlyKeyOff.active, calls: onlyKeyOff.focusCalls, before: onlyKeyOff.before, after: onlyKeyOff.after }));
      await js('document.activeElement && document.activeElement.blur && document.activeElement.blur()');

      /* 标记筛选与类型 / 仅当前项目组合 */
      await realClick('.markctl [data-seg="mark"][data-val="main"]');
      await waitJs('window.__pst.recentMarkInfo().current==="main" && window.__pst.recentMarkInfo().rowCount===3', 4000);
      await realClick('.page[data-page="recent"] [data-seg="kind"][data-val="AE"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="main"&&i.counts.all===7&&i.rowCount===2;})()', 5000);
      const combo1 = await js('window.__pst.recentMarkInfo()');
      const comboRows1 = await recentRows();
      check(combo1.counts.main === 2 && combo1.counts.key === 0 && combo1.counts.test === 2 && combo1.rowCount === 2 &&
        comboRows1.every(r => r.mark === 'main') &&
        comboRows1.some(r => r.name === '星河汽车_AE_主合成_V05_凯文.aep') &&
        comboRows1.some(r => r.name === '新岚科技_AE_主合成_V03_凯文.aep'),
        '最近改动「主工程 + AE」组合筛选跨项目列出 2 个主工程', JSON.stringify({ counts: combo1.counts, rows: comboRows1.map(r => r.name) }));
      check(combo1.chips[2].text.replace(/\s+/g, '') === '重点0' && combo1.chips[0].text.replace(/\s+/g, '') === '全部7',
        '组合筛选下各标记计数随基范围更新（重点 0 / 全部 7）', JSON.stringify(combo1.chips.map(c => c.text)));
      await realClick('.page[data-page="recent"] [data-act="only-active"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.counts.all===5&&i.rowCount===1;})()', 5000);
      const combo2 = await js('window.__pst.recentMarkInfo()');
      const comboRows2 = await recentRows();
      check(combo2.counts.main === 1 && combo2.counts.test === 2 && comboRows2.length === 1 &&
        comboRows2[0].name === '星河汽车_AE_主合成_V05_凯文.aep' && comboRows2[0].cur === true &&
        (await js('document.querySelector(".page[data-page=\\"recent\\"] .toolbar .toggle .sw").getAttribute("aria-checked")==="true"')),
        '再叠加「只看当前项目」：仅当前 P101 的 AE 主工程', JSON.stringify({ counts: combo2.counts, row: comboRows2[0] && comboRows2[0].name }));
      await realClick('.page[data-page="recent"] [data-seg="kind"][data-val="all"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===2&&i.counts.all===13;})()', 5000);
      const comboRows3 = await recentRows();
      check(comboRows3.length === 2 && comboRows3.every(r => r.cur === true && r.mark === 'main') &&
        comboRows3.some(r => r.name === '星河汽车_PR_剪辑主工程_V04_凯文.prproj'),
        '「主工程 + 仅当前 + 全部类型」：当前 P101 的 2 个主工程', JSON.stringify(comboRows3.map(r => r.name)));
      await realClick('.markctl [data-seg="mark"][data-val="all"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="all"&&i.rowCount===13;})()', 5000);
      const onlyCurRows = await recentRows();
      check(onlyCurRows.length === 13 && onlyCurRows.every(r => r.cur === true), '仅当前 P101 时全部 13 个工程均带当前项目角标', onlyCurRows.length);
      await realClick('.page[data-page="recent"] [data-act="only-active"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.rowCount===18;})()', 5000);
      const backRows = await recentRows();
      check(backRows.length === 18 && backRows.filter(r => r.cur).length === 13, '取消仅当前后恢复 18 工程（P101 的 13 行标当前）', backRows.filter(r => r.cur).length);

      /* 空状态 A：当前无标记项目的 P103 + 只看当前 + 主工程 */
      await js('window.api.setActiveProject(' + JSON.stringify(p103.path) + ')');
      await js('window.__pst.reloadState()');
      await sleep(280);
      await fireApply({ page: 'recent', recentMark: 'main', kind: 'all', onlyActive: true, query: '' });
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="main"&&i.rowCount===0&&i.emptyTitle;})()', 8000);
      const emptyA = await js('window.__pst.recentMarkInfo()');
      const chipNow = await js('window.__pst.currentProjectChip()');
      check(emptyA.counts && emptyA.counts.all === 2 && emptyA.counts.main === 0 && emptyA.counts.key === 0 && emptyA.counts.test === 0 && emptyA.rowCount === 0,
        '空状态 A：P103 当前 2 个工程均无标记，主工程筛选计数 0', JSON.stringify({ counts: emptyA.counts, chip: chipNow && chipNow.text }));
      check(emptyA.emptyTitle === '没有已标记的主工程' && /2 个工程/.test(emptyA.emptyDesc) && /主工程/.test(emptyA.emptyDesc) &&
        emptyA.emptyActions.some(t => t.indexOf('查看全部工程') >= 0),
        '空状态 A：说明标记情况并提供「查看全部工程」', JSON.stringify({ title: emptyA.emptyTitle, desc: emptyA.emptyDesc, actions: emptyA.emptyActions }));
      check(!!chipNow && chipNow.text.indexOf('P103') >= 0 && emptyA.toolbarOverflow === false, '空状态 A 当前项目仍为 P103 且工具条不溢出', chipNow && chipNow.text);
      await shot('05-recent-empty-mark-p103.png');
      await realClick('.empty-state [data-act="recent-mark-all"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="all"&&i.emptyTitle===""&&i.rowCount===2;})()', 5000);
      const afterAll = await js('window.__pst.recentMarkInfo()');
      const afterAllRows = await recentRows();
      check(afterAll.counts.all === 2 && afterAll.counts.main === 0 && afterAll.emptyTitle === '' &&
        afterAllRows.length === 2 && afterAllRows.every(r => r.mark === 'none' && r.cur === true),
        '空状态 A 点击「查看全部工程」回到 P103 的 2 个未标记工程', JSON.stringify(afterAllRows.map(r => r.name)));

      /* P2（RC30 残留）：最近改动空状态「查看全部工程」键盘激活 → 焦点回退到标记「全部」胶囊（非 BODY） */
      await fireApply({ page: 'recent', recentMark: 'main', kind: 'all', onlyActive: true, query: '' });
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="main"&&i.rowCount===0&&i.emptyTitle;})()', 8000);
      const markAllKey = await realKeyActivate('.empty-state [data-act="recent-mark-all"]', 'Space');
      const markAllKeyReady = await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="all"&&i.rowCount===2&&i.emptyTitle==="";})()', 5000);
      const markAllKeyRows = await recentRows();
      const markAllKeySw = await js('(function(){var sw=document.querySelector(".page[data-page=\\"recent\\"] .toolbar .toggle .sw");return sw?sw.getAttribute("aria-checked"):null;})()');
      check(markAllKey.ok && markAllKeyReady && markAllKey.old && !markAllKey.old.same && !markAllKey.old.connected &&
        markAllKey.active && markAllKey.active.tag === 'BUTTON' && markAllKey.active.focusKey === 'recent-mark-all' &&
        markAllKey.active.seg === 'mark' && markAllKey.active.val === 'all' && markAllKey.active.pressed === 'true' && markAllKey.active.connected &&
        markAllKey.focusCalls >= 1 && markAllKey.focusLog.every(f => f.preventScroll) &&
        markAllKey.focusLog.some(f => f.focusKey === 'recent-mark-all') &&
        scrollEq(markAllKey.before, markAllKey.after) && markAllKeySw === 'true' &&
        markAllKeyRows.length === 2 && markAllKeyRows.every(r => r.cur === true && r.mark === 'none'),
        '最近改动空状态「查看全部工程」键盘（Space）：对焦回退到标记「全部」胶囊（非 BODY）、保留仅当前筛选、2 行结果、滚动不变且 preventScroll',
        JSON.stringify({ active: markAllKey.active, old: markAllKey.old, calls: markAllKey.focusCalls, log: markAllKey.focusLog, before: markAllKey.before, after: markAllKey.after, sw: markAllKeySw, rows: markAllKeyRows.map(r => r.name) }));

      /* 空状态 B：筛选条件本身无结果 */
      await fireApply({ page: 'recent', recentMark: 'key', kind: 'all', onlyActive: true, query: '无此工程xyz' });
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="key"&&i.rowCount===0&&i.emptyTitle;})()', 8000);
      const emptyB = await js('window.__pst.recentMarkInfo()');
      check(emptyB.emptyTitle === '没有已标记的重点工程' && /当前类型 \/ 搜索条件/.test(emptyB.emptyDesc) &&
        emptyB.emptyActions.some(t => t.indexOf('清除筛选') >= 0) && emptyB.counts.all === 0,
        '空状态 B：筛选无结果时提示清除筛选', JSON.stringify({ title: emptyB.emptyTitle, desc: emptyB.emptyDesc, actions: emptyB.emptyActions }));
      await shot('06-recent-empty-filter-p103.png');
      await realClick('.empty-state [data-act="recent-filters-clear"]');
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return i.current==="all"&&i.rowCount===18&&i.emptyTitle==="";})()', 5000);
      const afterClear = await js('window.__pst.recentMarkInfo()');
      const clearedUi = await js('(function(){var inp=document.querySelector(".page[data-page=\\"recent\\"] [data-q=\\"recent\\"]");var sw=document.querySelector(".page[data-page=\\"recent\\"] .toolbar .toggle .sw");var kind=document.querySelector(".page[data-page=\\"recent\\"] [data-seg=\\"kind\\"][aria-pressed=\\"true\\"]");return {input:inp?inp.value:null,sw:sw?sw.getAttribute("aria-checked"):null,kind:kind?kind.dataset.val:null};})()');
      check(afterClear.counts.all === 18 && afterClear.counts.main === 3 && afterClear.counts.key === 4 && afterClear.counts.test === 3 &&
        clearedUi.input === '' && clearedUi.sw === 'false' && clearedUi.kind === 'all',
        '空状态 B 点击「清除筛选」重置标记/类型/仅当前/搜索', JSON.stringify(clearedUi));

      /* P2（RC30 残留）：最近改动空状态「清除筛选」键盘激活 → 焦点回退到类型「全部」胶囊（非 BODY） */
      await fireApply({ page: 'recent', recentMark: 'key', kind: 'all', onlyActive: true, query: '无此工程xyz' });
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="key"&&i.rowCount===0&&i.emptyTitle;})()', 8000);
      const clearKey = await realKeyActivate('.empty-state [data-act="recent-filters-clear"]', 'Space');
      const clearKeyReady = await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="all"&&i.rowCount===18&&i.emptyTitle==="";})()', 5000);
      const clearKeyUi = await js('(function(){var inp=document.querySelector(".page[data-page=\\"recent\\"] [data-q=\\"recent\\"]");var sw=document.querySelector(".page[data-page=\\"recent\\"] .toolbar .toggle .sw");var kind=document.querySelector(".page[data-page=\\"recent\\"] [data-seg=\\"kind\\"][aria-pressed=\\"true\\"]");return {input:inp?inp.value:null,sw:sw?sw.getAttribute("aria-checked"):null,kind:kind?kind.dataset.val:null};})()');
      const clearKeyInfo = await js('window.__pst.recentMarkInfo()');
      check(clearKey.ok && clearKeyReady && clearKey.old && !clearKey.old.same && !clearKey.old.connected &&
        clearKey.active && clearKey.active.tag === 'BUTTON' && clearKey.active.focusKey === 'recent-kind-all' &&
        clearKey.active.seg === 'kind' && clearKey.active.val === 'all' && clearKey.active.pressed === 'true' && clearKey.active.connected &&
        clearKey.focusCalls >= 1 && clearKey.focusLog.every(f => f.preventScroll) &&
        clearKey.focusLog.some(f => f.focusKey === 'recent-kind-all') &&
        scrollEq(clearKey.before, clearKey.after) &&
        clearKeyUi.input === '' && clearKeyUi.sw === 'false' && clearKeyUi.kind === 'all' &&
        clearKeyInfo.counts.all === 18 && clearKeyInfo.counts.main === 3 && clearKeyInfo.counts.key === 4 && clearKeyInfo.counts.test === 3,
        '最近改动空状态「清除筛选」键盘（Space）：焦点回退到类型「全部」胶囊（非 BODY）、标记/类型/仅当前/搜索全部重置、18 行恢复、滚动不变且 preventScroll',
        JSON.stringify({ active: clearKey.active, old: clearKey.old, calls: clearKey.focusCalls, log: clearKey.focusLog, before: clearKey.before, after: clearKey.after, ui: clearKeyUi }));

      await js('window.api.setActiveProject(' + JSON.stringify(p101.path) + ')');
      await js('window.__pst.reloadState()');
      await sleep(260);

      /* ============================================================
         2) 项目详情：按工程标记筛选（全部 / 主工程 / 重点 / 测试）
            P101 13 工程：主工程 2 / 重点 3 / 测试 2（含草稿默认测试）/ 未标记 6
            与类型 / 搜索组合、多主工程/多重点工程同时显示、空状态与清除
         ============================================================ */
      await js('window.__pst.openProject("P101")');
      const dReady = await waitJs('window.__pst.detailReady() && document.querySelectorAll(".page-detail .filterrow .markf [data-emark]").length===4 && document.querySelectorAll(".page-detail .erow").length===13', 15000);
      const detailKeys = await js('window.__pst.detailEngKeys()');
      const mainKeys = detailKeys.filter(e => e.mark === 'main').map(e => e.key);
      const keyKeys = detailKeys.filter(e => e.mark === 'key').map(e => e.key);
      const testKeys = detailKeys.filter(e => e.mark === 'test').map(e => e.key);
      check(dReady && detailKeys.length === 13 && mainKeys.length === 2 && keyKeys.length === 3 && testKeys.length === 2,
        'P101 详情载入 13 个工程（主工程 2 / 重点 3 / 测试 2）', JSON.stringify({ total: detailKeys.length, main: mainKeys.length, key: keyKeys.length, test: testKeys.length }));
      check(mainKeys[0].indexOf('星河汽车_AE_主合成_V05_凯文.aep') >= 0 && mainKeys[1].indexOf('星河汽车_PR_剪辑主工程_V04_凯文.prproj') >= 0 &&
        keyKeys.some(k => k.indexOf('星河汽车_CG_产品镜头_V03_凯文.c4d') >= 0) &&
        keyKeys.some(k => k.indexOf('星河汽车_BL_灯光_V02_凯文.blend') >= 0) &&
        keyKeys.some(k => k.indexOf('星河汽车_CG_片头三维_V01_凯文.c4d') >= 0),
        'P101 主工程 / 重点工程名单符合 fixture 标记', JSON.stringify({ main: mainKeys.map(k => path.basename(k)), key: keyKeys.map(k => path.basename(k)) }));
      check(testKeys.length === 2 && testKeys[0].indexOf('星河汽车_AE_测试版_V02_凯文.aep') >= 0 && testKeys[1].indexOf('00_测试草稿') >= 0 &&
        testKeys[1].indexOf('星河汽车_AE_草稿测试_V01_凯文.aep') >= 0,
        '00_测试草稿无备注条目工程按真实数据模型默认归入测试', JSON.stringify(testKeys.map(k => path.basename(k))));

      const tokAccent = await tokenColor('--accent');
      const tokAccentSoft = await tokenColor('--accent-soft');
      const tokAccentInk = await tokenColor('--accent-ink');
      const tokAccentLine = await tokenColor('--accent-line');
      const tokAccentText = await tokenColor('--accent-text');
      const tokLine = await tokenColor('--line');
      const tokSurface = await tokenColor('--surface');

      let d0 = await js('window.__pst.detailMarkFilterInfo()');
      if (!d0) d0 = { present:false, markChips:[], kindChips:[], rows:[], counts:{}, groupCounts:[] };
      const expMarkDefs = [['all','全部',13,'显示全部工程'],['main','主工程',2,'只看主工程'],['key','重点',3,'只看重点工程'],['test','测试',2,'只看测试工程']];
      const detailMarksOk = d0.markChips.length === 4 && expMarkDefs.every((e, i) => {
        const c = d0.markChips[i];
        return c.mark === e[0] && c.label === e[1] && c.count === e[2] && c.text.replace(/\s+/g, '') === (e[1] + e[2]) &&
          c.pressed === (i === 0) && c.on === (i === 0) && c.disabled === false &&
          c.icon === (e[0] !== 'all') && c.title.indexOf(e[3]) === 0 && c.title.indexOf('当前 ' + e[2] + ' 个') >= 0 &&
          c.w >= 28 && c.h >= 24 && c.h <= 32 && c.inside;
      });
      check(detailMarksOk, '详情标记筛选 4 个胶囊：全部13 / 主工程2 / 重点3 / 测试2，选中全部、带图标与数量', JSON.stringify(d0.markChips));
      const expKindDefs = [['all','全部',13],['AE','AE',5],['C4D','C4D',3],['BL','BL',2],['PR','PR',3]];
      const detailKindsOk = d0.kindChips.length === 5 && expKindDefs.every((e, i) => {
        const c = d0.kindChips[i];
        return c.kind === e[0] && c.label === e[1] && c.count === e[2] && c.text.replace(/\s+/g, '') === (e[1] + e[2]) &&
          c.pressed === (i === 0) && c.on === (i === 0) && c.disabled === false && c.w >= 28 && c.h >= 24 && c.h <= 32 && c.inside;
      });
      check(detailKindsOk, '详情类型筛选 5 个胶囊保留：全部13 / AE5 / C4D3 / BL2 / PR3，选中全部', JSON.stringify(d0.kindChips));
      const frLabels = await js('(function(){var mf=document.querySelector(".page-detail .filterrow .markf");var kf=document.querySelector(".page-detail .filterrow .fchips:not(.markf)");return {markLabel:mf&&mf.querySelector(".grpctl-label")?mf.querySelector(".grpctl-label").textContent.trim():"",markAria:mf?mf.getAttribute("aria-label"):"",markRole:mf?mf.getAttribute("role"):"",kindLabel:kf&&kf.querySelector(".grpctl-label")?kf.querySelector(".grpctl-label").textContent.trim():"",kindAria:kf?kf.getAttribute("aria-label"):""};})()');
      check(frLabels.markLabel === '标记' && frLabels.markAria === '按工程标记筛选' && frLabels.markRole === 'group' &&
        frLabels.kindLabel === '类型' && frLabels.kindAria === '按工程类型筛选',
        '详情筛选行「类型 / 标记」分组标签与无障碍组名清晰', JSON.stringify(frLabels));
      const d0Cross = detailCross(d0);
      check(d0.present && d0.mark === 'all' && d0.kind === 'all' && d0.query === '' && d0.rowCount === 13 && d0.totalEng === 13 &&
        d0.counts && d0.counts.all === 13 && d0.counts.main === 2 && d0.counts.key === 3 && d0.counts.test === 2 &&
        d0.kindCounts && d0.kindCounts.all === 13 && d0.kindCounts.AE === 5 && d0.kindCounts.C4D === 3 && d0.kindCounts.BL === 2 && d0.kindCounts.PR === 3 &&
        d0Cross.ok && d0Cross.markSum === 7 && d0Cross.unmarked === 6 && d0Cross.kindSum === 13 &&
        d0.selectedKey === null && d0.inspectorVisible === false && d0.filterRowOverflow === false && d0.hasShadow === false &&
        d0.clearFilterPresent === false && sumGroups(d0.groupCounts) === 13,
        '详情初始：13 工程全部列出，标记/类型均为全部，对称计数一致，无选中无溢出无阴影', JSON.stringify({ counts: d0.counts, kindCounts: d0.kindCounts, cross: d0Cross, rows: d0.rowCount, groups: d0.groupCounts, overflow: d0.filterRowOverflow }));
      const noLoc0 = await locateUiGone();
      check(!noLoc0.bar && !noLoc0.btn && !noLoc0.located && !noLoc0.attr && (await js('typeof window.__pst.detailLocateInfo === "undefined"')),
        '详情已重构为纯筛选：无定位按钮/定位高亮/定位钩子 DOM', JSON.stringify(noLoc0));

      const del0 = await js('window.__pst.detailEngLayout()');
      check(del0 && del0.headerCount === 5 && del0.rowCount === 5 && del0.hasDirHeader === false && del0.tracks.length === 5 &&
        del0.modCount === 13 && del0.sizeCount === 13,
        'RC23 详情工程表仍为 5 列（标记/工程/类型/最近修改/大小）', JSON.stringify(del0));
      const lm0 = await js('window.__pst.layoutMetrics()');
      check(lm0 && lm0.table && lm0.table.overflow === false && (lm0.insp < 0 || lm0.insp === 0), 'RC23 详情工程表在 1280 无横向溢出', JSON.stringify(lm0));

      /* Item 21：P101 详情工程表今天/昨天显示具体修改时间（HH:MM），更早保持原样，title 完整日期时间，不折行/不截断 */
      const dt0 = await js('window.__pst.detailTimeRows()');
      const dt0Now = Date.now();
      const dt0Audit = timeRowsAudit(dt0, dt0Now);
      const dt0Tl = await js('window.__pst.tableTimeLayout()');
      check(dt0Audit.count === 13 && dt0Audit.today > 0 && dt0Audit.yesterday > 0 && dt0Audit.earlier > 0 &&
        dt0Audit.todayFormatted === dt0Audit.today && dt0Audit.yesterdayFormatted === dt0Audit.yesterday &&
        dt0Audit.olderShapeOk && dt0Audit.titlesOk && dt0Audit.bareDay === 0 && dt0Audit.problems.length === 0 &&
        dt0Tl && dt0Tl.count === 13 && dt0Tl.wrapped === 0 && dt0Tl.truncated === 0,
        'P101 详情工程表：今天「今天 HH:MM」/ 昨天「昨天 HH:MM」/ 更早保持原格式，title 完整日期时间，13 行时间单元格不折行不截断',
        JSON.stringify({ audit: { today: dt0Audit.today, yesterday: dt0Audit.yesterday, earlier: dt0Audit.earlier, todayFormatted: dt0Audit.todayFormatted, yesterdayFormatted: dt0Audit.yesterdayFormatted, titlesOk: dt0Audit.titlesOk }, problems: dt0Audit.problems.slice(0, 5), tl: dt0Tl && { count: dt0Tl.count, wrapped: dt0Tl.wrapped, truncated: dt0Tl.truncated }, sample: dt0.slice(0, 4) }));
      const segGap0 = await js('(function(){var s=document.querySelector(".page-detail .secbar .seg"),c=document.querySelector(".page-detail .filterrow .fchip");if(!s||!c)return -1;return Math.round(c.getBoundingClientRect().top-s.getBoundingClientRect().bottom);})()');
      check(segGap0 === 24, '详情分段与筛选行间距仍为 24px', segGap0);

      /* 筛选栏布局：1280 详情筛选行 —— 类型靠左，标记 + 搜索靠右成组，类型组右缘到标记组左缘间隔明显 */
      const dSplit1280 = await detailSplitAudit();
      check(dSplit1280 && dSplit1280.winW === 1280 && dSplit1280.fr.overflow === false && dSplit1280.fr.scroll <= dSplit1280.fr.client &&
        dSplit1280.content.overflow === false && dSplit1280.docOverflow === false &&
        dSplit1280.kindLeftAligned && dSplit1280.kindLeftOfMark && dSplit1280.gapKindMark >= 24 &&
        dSplit1280.gapMarkSearch >= 0 && dSplit1280.gapMarkSearch <= 16 && dSplit1280.markNearRight && dSplit1280.searchRightAligned &&
        dSplit1280.frightJustify === 'flex-end' &&
        dSplit1280.kindMarkSameRow && dSplit1280.markSearchSameRow && dSplit1280.markIntact &&
        dSplit1280.overlaps.length === 0 && dSplit1280.allInside,
        '1280 详情筛选行布局：类型靠左、标记+搜索靠右成组（fright 右对齐），类型组右缘到标记组左缘间隔 ≥24px，无重叠无溢出',
        JSON.stringify({ gapKindMark: dSplit1280 && dSplit1280.gapKindMark, gapMarkSearch: dSplit1280 && dSplit1280.gapMarkSearch, justify: dSplit1280 && dSplit1280.frightJustify, kind: dSplit1280 && dSplit1280.boxes.kind, mark: dSplit1280 && dSplit1280.boxes.mark, search: dSplit1280 && dSplit1280.boxes.search, overlaps: dSplit1280 && dSplit1280.overlaps }));
      check((await js('window.__pst.leftBarViolations()')).length === 0, '详情无 border-left / 伪元素竖条', JSON.stringify(await js('window.__pst.leftBarViolations()')));
      const sa1 = await js('window.__pst.shadowAudit()');
      check(sa1 && sa1.cssDecls === 0 && sa1.computed === 0, '详情无阴影（CSS 声明 0 / 计算样式 0）', JSON.stringify(sa1));
      const ca1 = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(ca1.relevant.length === 0, '详情筛选控件与标记胶囊文字对比度达标', JSON.stringify({ totalFailures: ca1.total, relevant: ca1.relevant, samples: ca1.samples }));
      await shot('07-detail-p101-initial.png');

      /* P2-1：详情类型/标记胶囊键盘激活后焦点恢复到同一胶囊的新节点 */
      const detKindKey = await realKeyOn('.page-detail .filterrow [data-focus-key="detail-kind-AE"]', 'Space');
      const detKindReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.kind==="AE"&&i.mark==="all"&&i.rows.length===5;})()', 6000);
      const detKindActive = await js('(function(){var a=document.activeElement;return a?{tag:a.tagName,focusKey:a.dataset.focusKey||"",pressed:a.getAttribute("aria-pressed")}:null;})()');
      const detKindInfo = await js('window.__pst.detailMarkFilterInfo()');
      const detKindCross = detailCross(detKindInfo);
      check(detKindKey.ok && detKindReady && detKindKey.old && !detKindKey.old.same && !detKindKey.old.connected &&
        detKindActive && detKindActive.tag === 'BUTTON' && detKindActive.focusKey === 'detail-kind-AE' && detKindActive.pressed === 'true' &&
        detKindKey.active && detKindKey.active.focusKey === 'detail-kind-AE' && detKindKey.active.connected && detKindCross.ok &&
        detKindInfo.kindChips[1].pressed && detKindInfo.kindChips[1].count === 5 &&
        detKindInfo.markChips[0].count === 5 && detKindInfo.counts.all === 5 && detKindInfo.counts.main === 1,
        '详情类型胶囊 Space 筛选后焦点恢复到同一功能胶囊的新节点（不是 body）', JSON.stringify({ active: detKindActive, old: detKindKey.old, cross: detKindCross }));
      const detMarkKey = await realKeyOn('.page-detail .filterrow [data-focus-key="detail-mark-main"]', 'Space');
      const detMarkReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.kind==="AE"&&i.mark==="main"&&i.rows.length===1;})()', 6000);
      const detMarkActive = await js('(function(){var a=document.activeElement;return a?{tag:a.tagName,focusKey:a.dataset.focusKey||"",pressed:a.getAttribute("aria-pressed")}:null;})()');
      const detMarkInfo = await js('window.__pst.detailMarkFilterInfo()');
      const detMarkCross = detailCross(detMarkInfo);
      check(detMarkKey.ok && detMarkReady && detMarkKey.old && !detMarkKey.old.same && !detMarkKey.old.connected &&
        detMarkActive && detMarkActive.tag === 'BUTTON' && detMarkActive.focusKey === 'detail-mark-main' && detMarkActive.pressed === 'true' &&
        detMarkKey.active && detMarkKey.active.focusKey === 'detail-mark-main' && detMarkKey.active.connected && detMarkCross.ok &&
        detMarkCross.markSelCount === 1 && detMarkCross.kindSelCount === 1 && detMarkInfo.kindChips[1].count === 1 && detMarkInfo.kindChips[0].count === 2,
        '详情标记胶囊键盘（Space）筛选后焦点恢复到同一功能胶囊的新节点（不是 body）', JSON.stringify({ active: detMarkActive, old: detMarkKey.old, cross: detMarkCross }));
      await realClick('.page-detail .markf [data-emark="all"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="all"', 5000);
      await realClick('.page-detail .filterrow [data-ekind="all"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.kind==="all"&&i.mark==="all"&&i.rows.length===13;})()', 6000);
      await js('document.activeElement && document.activeElement.blur && document.activeElement.blur()');

      /* 搜索「最终」命中都已标记（AE 主工程 + PR 主工程）：各标记计数之和 = 各类型计数之和 = 结果数 */
      await typeDetailQuery('最终');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.query==="最终"&&i.mark==="all"&&i.kind==="all"&&i.rows.length===2;})()', 6000);
      const dSearch = await js('window.__pst.detailMarkFilterInfo()');
      const dSearchCross = detailCross(dSearch);
      check(dSearchCross.ok && dSearchCross.n === 2 && dSearchCross.unmarked === 0 && dSearchCross.markSum === 2 && dSearchCross.kindSum === 2 &&
        dSearchCross.markSelCount === 2 && dSearchCross.kindSelCount === 2 &&
        dSearch.counts.all === 2 && dSearch.counts.main === 2 && dSearch.counts.key === 0 && dSearch.counts.test === 0 &&
        dSearch.kindCounts.all === 2 && dSearch.kindCounts.AE === 1 && dSearch.kindCounts.PR === 1,
        '详情对称计数交叉一致（搜索「最终」命中均已标记、无未标记）：选中标记/类型胶囊数量=结果数，各标记/类型计数之和=结果数2',
        JSON.stringify({ cross: dSearchCross, counts: dSearch.counts, kindCounts: dSearch.kindCounts }));
      await typeDetailQuery('');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.query===""&&i.rows.length===13;})()', 6000);

      /* 主工程筛选：2 个主工程同时列出 */
      const clickMain = await realClick('.page-detail .markf [data-emark="main"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="main" && window.__pst.detailMarkFilterInfo().rows.length===2', 5000);
      const dm = await js('window.__pst.detailMarkFilterInfo()');
      const rlMain = await detailRowLayout();
      check(clickMain.ok && dm.mark === 'main' && dm.rowCount === 2 && dm.rows.length === 2 &&
        mainKeys.every(k => dm.rows.some(r => r.key === k)) &&
        dm.rows.every(r => r.mark === 'main' && /\bis-main\b/.test(r.cls)) &&
        dm.rows.some(r => r.name === '星河汽车_AE_主合成_V05_凯文.aep') &&
        dm.rows.some(r => r.name === '星河汽车_PR_剪辑主工程_V04_凯文.prproj') &&
        rlMain.length === 2 && rlMain.every(r => r.displayed && r.insideBody),
        '详情按「主工程」筛选：2 个主工程同时列出并可见（AE 主合成 + PR 剪辑主工程）', JSON.stringify({ rows: dm.rows.map(r => r.name), layout: rlMain }));
      const dmCross = detailCross(dm);
      check(dm.markChips[1].pressed && dm.markChips[1].on && dm.markChips[1].label === '主工程' && dm.markChips[1].count === 2 &&
        !dm.markChips[0].pressed && !dm.markChips[0].on && !dm.markChips[2].pressed && !dm.markChips[3].pressed &&
        dm.kindChips[0].pressed && dm.kindChips[0].on && dm.kindChips[0].count === 2 && dm.kindChips[1].count === 1 && dm.kindChips[4].count === 1 &&
        dm.kindCounts && dm.kindCounts.all === 2 && dm.kindCounts.AE === 1 && dm.kindCounts.PR === 1 && dmCross.ok &&
        dm.counts.all === 13 && dm.counts.main === 2 && dm.counts.key === 3 && dm.counts.test === 2 &&
        sumGroups(dm.groupCounts) === 2 && dm.filterRowOverflow === false && dm.hasShadow === false,
        '主工程筛选选中态/计数清晰（主工程 2，类型计数按主工程范围 全部2/AE1/PR1），其他标记行隐藏', JSON.stringify({ chips: dm.markChips.map(c => c.mark + ':' + c.pressed + ':' + c.count), kindChips: dm.kindChips.map(c => c.kind + ':' + c.count), counts: dm.counts, kindCounts: dm.kindCounts, cross: dmCross, groups: dm.groupCounts }));
      await shot('08-detail-filter-main.png');

      /* 重点筛选：3 个重点工程同时列出 */
      await realClick('.page-detail .markf [data-emark="key"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="key" && window.__pst.detailMarkFilterInfo().rows.length===3', 5000);
      const dk = await js('window.__pst.detailMarkFilterInfo()');
      const rlKey = await detailRowLayout();
      check(dk.mark === 'key' && dk.rowCount === 3 && keyKeys.every(k => dk.rows.some(r => r.key === k)) &&
        dk.rows.every(r => r.mark === 'key' && /\bis-key\b/.test(r.cls)) &&
        rlKey.length === 3 && rlKey.every(r => r.displayed && r.insideBody),
        '详情按「重点」筛选：3 个重点工程同时列出并可见', JSON.stringify({ rows: dk.rows.map(r => r.name), layout: rlKey }));
      const dkCross = detailCross(dk);
      check(dk.markChips[2].pressed && dk.markChips[2].on && dk.markChips[2].label === '重点' && dk.markChips[2].count === 3 &&
        !dk.markChips[0].pressed && !dk.markChips[1].pressed && !dk.markChips[3].pressed &&
        dk.kindChips[0].pressed && dk.kindChips[0].count === 3 && dk.kindChips[2].count === 2 && dk.kindChips[3].count === 1 &&
        dk.kindCounts && dk.kindCounts.all === 3 && dk.kindCounts.C4D === 2 && dk.kindCounts.BL === 1 && dkCross.ok &&
        sumGroups(dk.groupCounts) === 3 && dk.filterRowOverflow === false,
        '重点筛选选中态/计数清晰（重点 3，类型计数按重点范围 全部3/C4D2/BL1），其余标记胶囊未选中', JSON.stringify({ selected: dk.markChips.filter(c => c.pressed).map(c => c.mark), counts: dk.counts, kindCounts: dk.kindCounts, cross: dkCross }));
      await shot('09-detail-filter-key.png');

      /* 测试筛选：显式 test + 00_测试草稿无备注条目默认 test 同时列出 */
      await realClick('.page-detail .markf [data-emark="test"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="test" && window.__pst.detailMarkFilterInfo().rows.length===2', 5000);
      const dt = await js('window.__pst.detailMarkFilterInfo()');
      const rlTest = await detailRowLayout();
      const dtCross = detailCross(dt);
      check(dt.mark === 'test' && dt.rowCount === 2 && testKeys.every(k => dt.rows.some(r => r.key === k)) &&
        dt.rows.every(r => r.mark === 'test' && !/\bis-main\b|\bis-key\b/.test(r.cls)) &&
        dt.rows.some(r => r.name === '星河汽车_AE_草稿测试_V01_凯文.aep') &&
        dt.rows.some(r => r.name === '星河汽车_AE_测试版_V02_凯文.aep') &&
        rlTest.length === 2 && rlTest.every(r => r.displayed && r.insideBody) &&
        dtCross.ok && dt.kindCounts && dt.kindCounts.all === 2 && dt.kindCounts.AE === 2 && dt.kindChips[0].count === 2 && dt.kindChips[1].count === 2,
        '详情按「测试」筛选：显式测试版与 00_测试草稿默认测试同时列出（2 行可见），类型计数按测试范围 全部2/AE2', JSON.stringify({ rows: dt.rows.map(r => r.name), layout: rlTest, kindCounts: dt.kindCounts, cross: dtCross }));
      check(dt.markChips[3].pressed && dt.markChips[3].on && dt.markChips[3].label === '测试' && dt.markChips[3].count === 2 &&
        !dt.markChips[0].pressed && !dt.markChips[1].pressed && !dt.markChips[2].pressed && sumGroups(dt.groupCounts) === 2,
        '测试筛选选中态/计数清晰（测试 2）', JSON.stringify(dt.markChips.map(c => ({ mark: c.mark, on: c.pressed, count: c.count }))));
      await shot('10-detail-filter-test.png');

      /* 切回全部：13 行全部恢复 */
      await realClick('.page-detail .markf [data-emark="all"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="all" && window.__pst.detailMarkFilterInfo().rows.length===13', 5000);
      const dall = await js('window.__pst.detailMarkFilterInfo()');
      check(dall.mark === 'all' && dall.rowCount === 13 && dall.totalEng === 13 &&
        dall.markChips.every((c, i) => c.pressed === (i === 0) && c.on === (i === 0) && !c.disabled) &&
        dall.counts.all === 13 && dall.counts.main === 2 && dall.counts.key === 3 && dall.counts.test === 2 &&
        sumGroups(dall.groupCounts) === 13 && dall.filterRowOverflow === false && dall.hasShadow === false && detailCross(dall).ok,
        '切回「全部」恢复正常：13 行全部列出、全部胶囊选中、计数回到 13/2/3/2，对称计数一致', JSON.stringify({ rows: dall.rowCount, counts: dall.counts, cross: detailCross(dall) }));

      /* 标记 + 类型组合：主工程 + AE → 仅 AE 主合成，计数随类型范围更新 */
      await realClick('.page-detail .markf [data-emark="main"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="main" && window.__pst.detailMarkFilterInfo().rows.length===2', 5000);
      await realClick('.page-detail .filterrow [data-ekind="AE"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="main"&&i.kind==="AE"&&i.rows.length===1;})()', 5000);
      const c1 = await js('window.__pst.detailMarkFilterInfo()');
      check(c1.mark === 'main' && c1.kind === 'AE' && c1.rowCount === 1 &&
        c1.rows[0].key === mainKeys[0] && c1.rows[0].name === '星河汽车_AE_主合成_V05_凯文.aep' && c1.rows[0].mark === 'main' && c1.rows[0].kind === 'AE' &&
        c1.counts.all === 5 && c1.counts.main === 1 && c1.counts.key === 0 && c1.counts.test === 2 &&
        c1.markChips[0].label === '全部' && c1.markChips[0].count === 5 &&
        c1.markChips[1].pressed && c1.markChips[1].on && c1.markChips[1].count === 1 &&
        c1.kindChips[0].label === '全部' && c1.kindChips[0].count === 2 &&
        c1.kindChips[1].pressed && c1.kindChips[1].on && c1.kindChips[1].kind === 'AE' && c1.kindChips[1].count === 1 &&
        c1.kindChips[4].count === 1 && c1.kindCounts && c1.kindCounts.all === 2 && c1.kindCounts.AE === 1 && c1.kindCounts.C4D === 0 && c1.kindCounts.BL === 0 && c1.kindCounts.PR === 1 &&
        detailCross(c1).ok && detailCross(c1).markSelCount === 1 && detailCross(c1).kindSelCount === 1 &&
        sumGroups(c1.groupCounts) === 1 && c1.filterRowOverflow === false && c1.hasShadow === false,
        '「主工程 + AE」组合筛选：仅 AE 主合成，标记计数按类型范围 全部5/主工程1/重点0/测试2，类型计数按标记范围 全部2/AE1/PR1，选中标记/类型胶囊数量=结果数1', JSON.stringify({ counts: c1.counts, kindCounts: c1.kindCounts, cross: detailCross(c1), rows: c1.rows.map(r => r.name), chips: c1.markChips.map(c => c.label + c.count), kindChips: c1.kindChips.map(c => c.label + c.count) }));
      await shot('11-detail-filter-main-AE.png');

      /* 空状态：主工程 + BL（P101 BL 2 个均无主工程标记） */
      await realClick('.page-detail .filterrow [data-ekind="BL"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.kind==="BL"&&i.mark==="main"&&i.rows.length===0&&i.emptyTitle;})()', 5000);
      const eBL = await js('window.__pst.detailMarkFilterInfo()');
      check(eBL.emptyTitle === '没有标记为「主工程」的工程' &&
        /当前类型 \/ 搜索范围下有 2 个工程/.test(eBL.emptyDesc) && /主工程/.test(eBL.emptyDesc) &&
        eBL.emptyActions.length === 1 && eBL.emptyActions[0].act === 'detail-filters-clear' && eBL.emptyActions[0].text.indexOf('清除筛选') >= 0 &&
        eBL.mark === 'main' && eBL.kind === 'BL' && eBL.rowCount === 0 &&
        eBL.counts.all === 2 && eBL.counts.main === 0 && eBL.counts.key === 1 && eBL.counts.test === 0 &&
        eBL.markChips[1].pressed && eBL.markChips[1].on && eBL.markChips[1].count === 0 &&
        !eBL.kindChips[0].pressed && eBL.kindChips[0].count === 2 &&
        eBL.kindChips[3].pressed && eBL.kindChips[3].on && eBL.kindChips[3].kind === 'BL' && eBL.kindChips[3].count === 0 &&
        eBL.kindCounts && eBL.kindCounts.all === 2 && eBL.kindCounts.AE === 1 && eBL.kindCounts.C4D === 0 && eBL.kindCounts.BL === 0 && eBL.kindCounts.PR === 1 &&
        detailCross(eBL).ok && detailCross(eBL).kindSelCount === 0 &&
        eBL.filterRowOverflow === false && eBL.hasShadow === false,
        '空状态：主工程 + BL 无结果 → 说明 2 个 BL 中无主工程并提供「清除筛选」，标记计数 全部2/主工程0/重点1/测试0，类型计数按主工程范围 全部2/AE1/BL0/PR1，选中胶囊数量=结果数0', JSON.stringify({ title: eBL.emptyTitle, desc: eBL.emptyDesc, actions: eBL.emptyActions, counts: eBL.counts, kindCounts: eBL.kindCounts, cross: detailCross(eBL) }));
      await shot('12-detail-empty-BL-main.png');

      /* 空状态「清除筛选」：标记/类型/搜索全部重置 */
      await realClick('.empty-state [data-act="detail-filters-clear"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="all"&&i.kind==="all"&&i.query===""&&i.rows.length===13&&i.emptyTitle==="";})()', 5000);
      const cleared = await js('window.__pst.detailMarkFilterInfo()');
      check(cleared.mark === 'all' && cleared.kind === 'all' && cleared.query === '' && cleared.rowCount === 13 && cleared.emptyTitle === '' &&
        cleared.markChips.every((c, i) => c.pressed === (i === 0) && c.on === (i === 0)) &&
        cleared.kindChips.every((c, i) => c.pressed === (i === 0) && c.on === (i === 0)) &&
        cleared.counts.all === 13 && cleared.counts.main === 2 && cleared.counts.key === 3 && cleared.counts.test === 2 &&
        cleared.kindCounts && cleared.kindCounts.all === 13 && cleared.kindCounts.AE === 5 && cleared.kindCounts.C4D === 3 && cleared.kindCounts.BL === 2 && cleared.kindCounts.PR === 3 &&
        detailCross(cleared).ok,
        '空状态点击「清除筛选」：标记/类型/搜索全回全部，13 个工程恢复，对称计数回到全量', JSON.stringify({ mark: cleared.mark, kind: cleared.kind, query: cleared.query, rows: cleared.rowCount, kindCounts: cleared.kindCounts, cross: detailCross(cleared) }));

      /* P2（RC30 残留）：详情空状态「清除筛选」键盘激活 → 焦点回退到类型「全部」胶囊（非 BODY） */
      await realClick('.page-detail .markf [data-emark="main"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="main" && window.__pst.detailMarkFilterInfo().rows.length===2', 5000);
      await realClick('.page-detail .filterrow [data-ekind="BL"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.kind==="BL"&&i.mark==="main"&&i.rows.length===0&&i.emptyTitle;})()', 5000);
      const detClearKey = await realKeyActivate('.empty-state [data-act="detail-filters-clear"]', 'Space');
      const detClearReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="all"&&i.kind==="all"&&i.query===""&&i.rows.length===13&&i.emptyTitle==="";})()', 5000);
      const detClearInfo = await js('window.__pst.detailMarkFilterInfo()');
      check(detClearKey.ok && detClearReady && detClearKey.old && !detClearKey.old.same && !detClearKey.old.connected &&
        detClearKey.active && detClearKey.active.tag === 'BUTTON' && detClearKey.active.focusKey === 'detail-kind-all' &&
        detClearKey.active.ekind === 'all' && detClearKey.active.pressed === 'true' && detClearKey.active.connected &&
        detClearKey.focusCalls >= 1 && detClearKey.focusLog.every(f => f.preventScroll) &&
        detClearKey.focusLog.some(f => f.focusKey === 'detail-kind-all') &&
        scrollEq(detClearKey.before, detClearKey.after) &&
        detClearInfo.mark === 'all' && detClearInfo.kind === 'all' && detClearInfo.rowCount === 13 &&
        detClearInfo.markChips.every((c, i) => c.pressed === (i === 0) && c.on === (i === 0)) &&
        detClearInfo.kindChips.every((c, i) => c.pressed === (i === 0) && c.on === (i === 0)) &&
        detClearInfo.counts.all === 13 && detailCross(detClearInfo).ok,
        '详情空状态「清除筛选」键盘（Space）：对焦回退到类型「全部」胶囊（非 BODY）、13 行恢复、滚动不变且 preventScroll',
        JSON.stringify({ active: detClearKey.active, old: detClearKey.old, calls: detClearKey.focusCalls, log: detClearKey.focusLog, before: detClearKey.before, after: detClearKey.after, cross: detailCross(detClearInfo) }));

      /* 自查补充：详情视图页签与产出分类胶囊（同属筛选/分段控件）键盘激活后焦点恢复到同一功能控件的新节点 */
      const detOutTabKey = await realKeyActivate('.page-detail .secbar [data-dv="out"]', 'Space');
      const detOutTabReady = await waitJs('(function(){var t=document.querySelector(".page-detail .secbar [data-dv=\\"out\\"]");var c=document.querySelector(".page-detail .filterrow [data-ocat=\\"FINAL\\"]");return !!t&&t.getAttribute("aria-selected")==="true"&&!!c;})()', 5000);
      check(detOutTabKey.ok && detOutTabReady && detOutTabKey.old && !detOutTabKey.old.same && !detOutTabKey.old.connected &&
        detOutTabKey.active && detOutTabKey.active.tag === 'BUTTON' && detOutTabKey.active.focusKey === 'detail-view-out' &&
        detOutTabKey.active.dv === 'out' && detOutTabKey.active.selected === 'true' && detOutTabKey.active.connected &&
        detOutTabKey.focusCalls >= 1 && detOutTabKey.focusLog.every(f => f.preventScroll) &&
        detOutTabKey.focusLog.some(f => f.focusKey === 'detail-view-out') &&
        scrollEq(detOutTabKey.before, detOutTabKey.after),
        '详情视图页签键盘（Space）切到「产出」后焦点恢复到同一页签的新节点、滚动不变且 preventScroll',
        JSON.stringify({ active: detOutTabKey.active, old: detOutTabKey.old, calls: detOutTabKey.focusCalls, log: detOutTabKey.focusLog, before: detOutTabKey.before, after: detOutTabKey.after }));
      const detOutCatKey = await realKeyActivate('.page-detail .filterrow [data-ocat="FINAL"]', 'Space');
      const detOutCatReady = await waitJs('(function(){var c=document.querySelector(".page-detail .filterrow [data-ocat=\\"FINAL\\"]");return !!c&&c.classList.contains("is-on");})()', 5000);
      const detOutCatInfo = await js('(function(){var c=document.querySelector(".page-detail .filterrow [data-ocat=\\"FINAL\\"]");return {on:c?c.classList.contains("is-on"):false,text:c?c.textContent.replace(/\\s+/g," ").trim():""};})()');
      check(detOutCatKey.ok && detOutCatReady && detOutCatKey.old && !detOutCatKey.old.same && !detOutCatKey.old.connected &&
        detOutCatKey.active && detOutCatKey.active.tag === 'BUTTON' && detOutCatKey.active.focusKey === 'detail-ocat-FINAL' &&
        detOutCatKey.active.ocat === 'FINAL' && /\bis-on\b/.test(detOutCatKey.active.cls || '') && detOutCatKey.active.connected &&
        detOutCatKey.focusCalls >= 1 && detOutCatKey.focusLog.every(f => f.preventScroll) &&
        detOutCatKey.focusLog.some(f => f.focusKey === 'detail-ocat-FINAL') &&
        scrollEq(detOutCatKey.before, detOutCatKey.after) && detOutCatInfo.on === true,
        '详情产出分类胶囊键盘（Space）筛选后焦点恢复到同一分类胶囊的新节点、滚动不变且 preventScroll',
        JSON.stringify({ active: detOutCatKey.active, old: detOutCatKey.old, calls: detOutCatKey.focusCalls, log: detOutCatKey.focusLog, before: detOutCatKey.before, after: detOutCatKey.after, info: detOutCatInfo }));
      const detBackEngKey = await realKeyActivate('.page-detail .secbar [data-dv="eng"]', 'Space');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="all"&&i.kind==="all"&&i.query===""&&i.rows.length===13;})()', 5000);
      await sleep(120);

      /* 搜索 + 标记组合：测试 + 搜索「草稿」 */
      await realClick('.page-detail .markf [data-emark="test"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="test" && window.__pst.detailMarkFilterInfo().rows.length===2', 5000);
      await typeDetailQuery('草稿');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.query==="草稿"&&i.mark==="test"&&i.rows.length===1;})()', 6000);
      const ts = await js('window.__pst.detailMarkFilterInfo()');
      const qVal = await js('(function(){var e=document.querySelector(".page-detail [data-q=\\"detail\\"]");return e?e.value:null;})()');
      check(ts.mark === 'test' && ts.kind === 'all' && ts.query === '草稿' && qVal === '草稿' && ts.rowCount === 1 &&
        ts.rows[0].name === '星河汽车_AE_草稿测试_V01_凯文.aep' && ts.rows[0].mark === 'test' &&
        ts.counts.all === 1 && ts.counts.main === 0 && ts.counts.key === 0 && ts.counts.test === 1 &&
        ts.markChips[0].label === '全部' && ts.markChips[0].count === 1 &&
        ts.markChips[3].pressed && ts.markChips[3].on && ts.markChips[3].label === '测试' && ts.markChips[3].count === 1 &&
        ts.kindChips[0].pressed && ts.kindChips[0].on && ts.kindChips[0].count === 1 && ts.kindChips[1].count === 1 &&
        ts.kindCounts && ts.kindCounts.all === 1 && ts.kindCounts.AE === 1 && ts.kindCounts.C4D === 0 && ts.kindCounts.BL === 0 && ts.kindCounts.PR === 0 &&
        detailCross(ts).ok && ts.filterRowOverflow === false && ts.hasShadow === false,
        '「测试 + 搜索草稿」组合筛选：仅 00_测试草稿默认测试工程，标记计数随搜索 全部1/测试1，类型计数按测试+搜索范围 全部1/AE1，选中胶囊数量=结果数1', JSON.stringify({ rows: ts.rows.map(r => r.name), counts: ts.counts, kindCounts: ts.kindCounts, cross: detailCross(ts), query: qVal }));
      await shot('13-detail-test-search.png');
      await typeDetailQuery('');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.query===""&&i.mark==="test"&&i.rows.length===2;})()', 5000);
      await realClick('.page-detail .markf [data-emark="all"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="all" && window.__pst.detailMarkFilterInfo().rows.length===13', 5000);

      /* 筛选结果中选中工程 → 打开检查器；在检查器把主工程改为重点 → 行退出主工程筛选、检查器/选中清除、计数实时更新 */
      await realClick('.page-detail .markf [data-emark="main"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="main" && window.__pst.detailMarkFilterInfo().rows.length===2', 5000);
      const rowSelClick = await realClick('.page-detail .erow');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.selectedKey===' + JSON.stringify(mainKeys[0]) + '&&i.inspectorVisible&&i.mark==="main"&&i.rows.length===2;})()', 8000);
      const s1 = await js('window.__pst.detailMarkFilterInfo()');
      const lm1 = await js('window.__pst.layoutMetrics()');
      check(rowSelClick.ok && s1.selectedKey === mainKeys[0] && s1.selectedVisible && s1.inspectorVisible &&
        s1.rows.length === 2 && s1.rows.some(r => r.key === mainKeys[0] && r.selected && r.mark === 'main') &&
        s1.rows.some(r => r.key === mainKeys[1] && r.mark === 'main') &&
        s1.markChips[1].pressed && s1.filterRowOverflow === false && s1.hasShadow === false &&
        lm1 && lm1.insp > 0 && lm1.table && lm1.table.overflow === false,
        '主工程筛选结果中选中一行：两个主工程保留、该行标选中、检查器打开且无溢出', JSON.stringify({ selected: s1.selectedKey && path.basename(s1.selectedKey), insp: lm1 && lm1.insp, table: lm1 && lm1.table }));
      await shot('14-detail-main-inspector.png');

      const swClick = await realClick('.markpick .markbtn[data-mark="key"]');
      const swReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="main"&&i.rows.length===1&&i.counts.main===1&&i.counts.key===4&&i.selectedKey===null&&!i.inspectorVisible&&i.markChips[1].pressed&&i.markChips[1].count===1;})()', 10000);
      const sw = await js('window.__pst.detailMarkFilterInfo()');
      const swSelectedDom = await js('!!document.querySelector(".page-detail .erow[aria-selected=\\"true\\"]")');
      check(swClick.ok && swReady && sw.mark === 'main' && sw.rows.length === 1 && sw.rows[0].key === mainKeys[1] && sw.rows[0].mark === 'main' &&
        sw.markChips[1].pressed && sw.markChips[1].on && sw.markChips[1].count === 1 && sw.markChips[0].count === 13 &&
        sw.counts.all === 13 && sw.counts.main === 1 && sw.counts.key === 4 && sw.counts.test === 2 &&
        sw.kindCounts && sw.kindCounts.all === 1 && sw.kindCounts.PR === 1 && sw.kindChips[4].count === 1 && detailCross(sw).ok &&
        sw.selectedKey === null && !swSelectedDom && sw.inspectorVisible === false &&
        /星河汽车_PR_剪辑主工程_V04_凯文.prproj/.test(sw.rows[0].name) && sw.filterRowOverflow === false,
        '检查器把选中主工程改为重点：该行退出「主工程」筛选，检查器/选中清除，另一主工程保留，计数 主工程1/重点4，类型计数按主工程范围 全部1/PR1', JSON.stringify({ rows: sw.rows.map(r => r.name), counts: sw.counts, kindCounts: sw.kindCounts, cross: detailCross(sw), selected: sw.selectedKey, chips: sw.markChips.map(c => c.label + c.count) }));
      await shot('15-detail-main-mark-switched.png');

      /* 恢复 P101 主工程标记（把该行改回主工程），验证筛选实时恢复 2 个主工程 */
      await realClick('.page-detail .markf [data-emark="all"]');
      await waitJs('window.__pst.detailMarkFilterInfo().mark==="all" && window.__pst.detailMarkFilterInfo().rows.length===13', 6000);
      const restoreClick = await clickDetailRow(mainKeys[0]);
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.selectedKey===' + JSON.stringify(mainKeys[0]) + '&&i.inspectorVisible;})()', 8000);
      await realClick('.markpick .markbtn[data-mark="main"]');
      const restoredReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.counts.main===2&&i.counts.key===3&&i.counts.test===2&&i.inspectorVisible;})()', 10000);
      const dr = await js('window.__pst.detailMarkFilterInfo()');
      const noteRestored = await pollNotesStar(p101.path, '星河汽车_AE_主合成_V05_凯文.aep', 'main');
      check(restoreClick.ok && restoredReady && noteRestored && dr.counts.all === 13 && dr.counts.main === 2 && dr.counts.key === 3 && dr.counts.test === 2 &&
        dr.rowCount === 13 && dr.mark === 'all' && dr.kind === 'all' && dr.query === '' &&
        dr.rows.some(r => r.key === mainKeys[0] && r.mark === 'main' && r.selected) &&
        dr.rows.some(r => r.key === mainKeys[1] && r.mark === 'main') &&
        dr.markChips[1].count === 2 && dr.markChips[2].count === 3 && dr.markChips[3].count === 2 && detailCross(dr).ok,
        '把选中工程改回主工程：P101 主工程恢复 2 个、全部 13 行恢复、计数 2/3/2 落盘，对称计数一致', JSON.stringify({ counts: dr.counts, selected: dr.selectedKey && path.basename(dr.selectedKey), cross: detailCross(dr) }));
      await escKey();
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.selectedKey===null&&!i.inspectorVisible;})()', 5000);

      /* 1100 窄窗 + 检查器：类型/标记筛选组换行仍在筛选行内 */
      try { win.setContentSize(1100, 900); } catch (e) {}
      await sleep(500);
      await fireApply({ page: 'detail', detailPath: p101.path, detailView: 'eng', detailKind: 'all', detailMark: 'main', detailQuery: '', detailSelected: mainKeys[0] });
      const nReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return window.innerWidth===1100&&i.mark==="main"&&i.rows.length===2&&i.selectedKey===' + JSON.stringify(mainKeys[0]) + '&&i.inspectorVisible;})()', 10000);
      const nInfo = await js('window.__pst.detailMarkFilterInfo()');
      const nLayout = await detailRowLayout();
      const nLm = await js('window.__pst.layoutMetrics()');
      const nBox = await js('(function(){var fr=document.querySelector(".page-detail .filterrow");if(!fr)return null;var r=fr.getBoundingClientRect();var chips=Array.prototype.map.call(fr.querySelectorAll(".fchip"),function(b){var x=b.getBoundingClientRect();return {tag:(b.dataset.emark?"mark:"+b.dataset.emark:"kind:"+b.dataset.ekind),l:Math.round(x.left),r:Math.round(x.right),t:Math.round(x.top),b:Math.round(x.bottom),w:Math.round(x.width),h:Math.round(x.height),inside:x.left>=r.left-1&&x.right<=r.right+1&&x.top>=r.top-1&&x.bottom<=r.bottom+1&&x.left>=0&&x.right<=window.innerWidth+1};});return {w:window.innerWidth,fr:{l:Math.round(r.left),r:Math.round(r.right),t:Math.round(r.top),b:Math.round(r.bottom),h:Math.round(r.height)},chips:chips,overflow:fr.scrollWidth>fr.clientWidth+1};})()');
      check(nReady && nBox && nBox.w === 1100 && nBox.chips.length === 9 && nBox.chips.every(c => c.inside && c.h >= 24 && c.h <= 32) &&
        nInfo.filterRowOverflow === false && nBox.overflow === false && nInfo.hasShadow === false &&
        nInfo.mark === 'main' && nInfo.rows.length === 2 && nInfo.markChips[1].pressed && nInfo.markChips[1].count === 2 &&
        nInfo.kindCounts && nInfo.kindCounts.all === 2 && nInfo.kindChips[0].count === 2 && detailCross(nInfo).ok &&
        nInfo.selectedKey === mainKeys[0] && nInfo.inspectorVisible === true &&
        nLayout.length === 2 && nLayout.every(r => r.displayed && r.insideBody) && nLm && nLm.insp > 0,
        '1100 窄窗 + 检查器：类型/标记 9 个筛选胶囊换行后仍在筛选行内、无溢出，2 个主工程与检查器正常', JSON.stringify({ fr: nBox && nBox.fr, chips: nBox && nBox.chips.map(c => c.tag + ':' + c.inside + ':' + c.t), overflow: nInfo.filterRowOverflow, insp: nLm && nLm.insp }));

      /* Item 21：1100 + 检查器（内容区约 718px）详情工程表时间单元格不折行/不截断/不溢出 */
      const nTimeRows = await js('window.__pst.detailTimeRows()');
      const nTimeAudit = timeRowsAudit(nTimeRows, Date.now());
      const nTimeTl = await js('window.__pst.tableTimeLayout()');
      const nTimeCells = await timeCellLayout('.page-detail .erow .mod');
      check(nTimeAudit.count === 2 && nTimeAudit.problems.length === 0 && nTimeAudit.bareDay === 0 &&
        nTimeAudit.todayFormatted === nTimeAudit.today &&
        nTimeTl && nTimeTl.count === 2 && nTimeTl.wrapped === 0 && nTimeTl.truncated === 0 && timeCellsOk(nTimeCells),
        '1100 + 检查器窄内容区：详情工程表今天/昨天具体时间单行显示，不折行不截断不溢出',
        JSON.stringify({ audit: nTimeAudit, tl: nTimeTl && { count: nTimeTl.count, wrapped: nTimeTl.wrapped, truncated: nTimeTl.truncated }, cells: nTimeCells }));

      /* 筛选栏布局：1100 + 检查器详情筛选行 —— 右侧组整组换行并左对齐（与「类型」行同一左边缘），标记组完整、搜索不挤压、无溢出无重叠 */
      const nSplit = await detailSplitAudit();
      check(nSplit && nSplit.winW === 1100 && nSplit.fr.overflow === false && nSplit.fr.scroll <= nSplit.fr.client &&
        nSplit.content.overflow === false && nSplit.content.scroll <= nSplit.content.client &&
        nSplit.docOverflow === false && nSplit.kindLeftAligned && nSplit.markLeadLeftAligned &&
        nSplit.frightJustify === 'flex-start' && nSplit.leadAlignDelta >= 0 && nSplit.leadAlignDelta <= 2 &&
        nSplit.markBelowKind && nSplit.markSearchSameRow && nSplit.gapMarkSearch >= 0 && nSplit.gapMarkSearch <= 16 &&
        nSplit.markIntact && nSplit.boxes.search.w >= 240 && nSplit.segGap === 24 &&
        nSplit.overlaps.length === 0 && nSplit.allInside,
        '1100 + 检查器详情筛选行布局：类型一行、标记+搜索右侧组换行后左对齐（「标记」与「类型」首元素左边缘差 ≤2px），标记组完整（标签/图标/计数）、搜索不挤压，无溢出无重叠',
        JSON.stringify({ fr: nSplit && nSplit.fr, content: nSplit && nSplit.content, gapMarkSearch: nSplit && nSplit.gapMarkSearch, kindLabel: nSplit && nSplit.kindLabel, markLabel: nSplit && nSplit.boxes.markLabel, leadAlignDelta: nSplit && nSplit.leadAlignDelta, justify: nSplit && nSplit.frightJustify, mark: nSplit && nSplit.boxes.mark, search: nSplit && nSplit.boxes.search, overlaps: nSplit && nSplit.overlaps, segGap: nSplit && nSplit.segGap, markIntact: nSplit && nSplit.markIntact }));
      await shot('21-detail-1100-filter-inspector.png');
      await escKey();
      await waitJs('!document.getElementById("inspector")', 5000);
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(500);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（详情）', await js('window.innerWidth'));

      /* RC38：1280 + 检查器（反馈截图场景）—— 内容区变窄换行后，「标记」行与「类型」行首元素左对齐 */
      await fireApply({ page: 'detail', detailPath: p101.path, detailView: 'eng', detailKind: 'all', detailMark: 'all', query: '', detailSelected: mainKeys[0] });
      const fiReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return window.innerWidth===1280&&i.inspectorVisible&&!!document.querySelector(".page-detail .filterrow .fright");})()', 10000);
      const fiSplit = await detailSplitAudit();
      check(fiReady && fiSplit && fiSplit.winW === 1280 && fiSplit.fr.overflow === false && fiSplit.content.overflow === false && fiSplit.docOverflow === false &&
        fiSplit.kindLeftAligned && fiSplit.markLeadLeftAligned && fiSplit.frightJustify === 'flex-start' &&
        fiSplit.leadAlignDelta >= 0 && fiSplit.leadAlignDelta <= 2 &&
        fiSplit.markBelowKind && fiSplit.markSearchSameRow && fiSplit.markIntact && fiSplit.overlaps.length === 0 && fiSplit.allInside,
        '1280 + 检查器详情筛选行：类型在上、标记+搜索换行后与类型行左对齐（首元素左边缘差 ≤2px），无重叠无溢出',
        JSON.stringify({ fr: fiSplit && fiSplit.fr, content: fiSplit && fiSplit.content, kindLabel: fiSplit && fiSplit.kindLabel, markLabel: fiSplit && fiSplit.boxes.markLabel, leadAlignDelta: fiSplit && fiSplit.leadAlignDelta, justify: fiSplit && fiSplit.frightJustify, mark: fiSplit && fiSplit.boxes.mark, search: fiSplit && fiSplit.boxes.search, overlaps: fiSplit && fiSplit.overlaps }));
      await shot('21b-detail-1280-filter-inspector.png');
      await escKey();
      await waitJs('!document.getElementById("inspector")', 5000);
      /* 产出 / 结构视图筛选行（类型筛选行之外）在 1280 下同样不溢出、搜索框在行内 */
      for (const dv of ['out', 'struct']) {
        await fireApply({ page: 'detail', detailPath: p101.path, detailView: dv, query: '' });
        await sleep(180);
        const fv = await js('(function(){var f=document.querySelector(".page-detail .filterrow");if(!f)return null;var s=f.querySelector(".search");var r=f.getBoundingClientRect(),sr=s?s.getBoundingClientRect():null;return {view:window.__pst.detailView?window.__pst.detailView():"",overflow:f.scrollWidth>f.clientWidth+1,searchInView:!!sr&&sr.left>=r.left-1&&sr.right<=r.right+1,docOverflow:document.documentElement.scrollWidth>window.innerWidth+1};})()');
        check(!!fv && fv.overflow === false && fv.searchInView && fv.docOverflow === false,
          '1280 详情「' + dv + '」视图筛选行不溢出、搜索框在行内', JSON.stringify(fv));
      }

      /* ============================================================
         3) P103 无标记项目：空状态/清除 → 检查器打标记即时更新计数与筛选
            → 切换/取消标记时筛选结果/空状态/落盘同步
         ============================================================ */
      await js('window.__pst.openProject("P103")');
      const zReady = await waitJs('window.__pst.detailReady() && document.querySelectorAll(".page-detail .filterrow .markf [data-emark]").length===4 && document.querySelectorAll(".page-detail .erow").length===2 && window.__pst.detailMarkFilterInfo().totalEng===2', 12000);
      const p103Keys = await js('window.__pst.detailEngKeys()');
      const z0 = await js('window.__pst.detailMarkFilterInfo()');
      const zHead0 = await detailHeadInfo();
      const zCfg0 = ctx.readConfig ? ctx.readConfig() : null;
      check(zHead0.page === 'detail' && zHead0.name === '发布会' && zHead0.cur === false &&
        !!zHead0.btn && zHead0.btn.text === '设为当前项目' && zHead0.btn.aria.indexOf('发布会') >= 0 &&
        (await activeProjectId()) === 'P101' && !!zCfg0 && samePathQ(zCfg0.lastProjectPath, p101.path),
        '打开 P103 详情仅查看：不自动切换当前激活（仍为 P101、config 仍指 P101），详情页头提供显式「设为当前项目」按钮',
        JSON.stringify({ head: zHead0, active: await activeProjectId(), cfgLast: zCfg0 && zCfg0.lastProjectPath }));
      check(zReady && p103Keys.length === 2 && z0.mark === 'all' && z0.kind === 'all' && z0.query === '' && z0.rowCount === 2 &&
        z0.counts && z0.counts.all === 2 && z0.counts.main === 0 && z0.counts.key === 0 && z0.counts.test === 0 &&
        z0.markChips.length === 4 && z0.markChips.every((c, i) => c.pressed === (i === 0) && c.on === (i === 0) && !c.disabled && c.count === (i === 0 ? 2 : 0)) &&
        z0.markChips[1].label === '主工程' && z0.markChips[2].label === '重点' && z0.markChips[3].label === '测试' &&
        z0.rows.every(r => r.mark === '') && z0.filterRowOverflow === false && z0.hasShadow === false &&
        sumGroups(z0.groupCounts) === 2 && z0.kindCounts && z0.kindCounts.all === 2 && z0.kindCounts.AE === 1 && z0.kindCounts.BL === 1 && detailCross(z0).ok,
        'P103 无标记项目：4 个标记胶囊均可筛选且计数 全部2/主工程0/重点0/测试0，类型计数 全部2/AE1/BL1，2 行均未标记（未标记2=全部2）', JSON.stringify({ counts: z0.counts, kindCounts: z0.kindCounts, cross: detailCross(z0), chips: z0.markChips.map(c => c.label + c.count + ':' + c.disabled), rows: z0.rows.map(r => r.name) }));
      await shot('16-detail-p103-zero-marks.png');

      await realClick('.page-detail .markf [data-emark="main"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="main"&&i.rows.length===0&&i.emptyTitle;})()', 5000);
      const zEmpty = await js('window.__pst.detailMarkFilterInfo()');
      check(zEmpty.emptyTitle === '没有标记为「主工程」的工程' &&
        /当前类型 \/ 搜索范围下有 2 个工程/.test(zEmpty.emptyDesc) && /主工程/.test(zEmpty.emptyDesc) &&
        zEmpty.emptyActions.length === 1 && zEmpty.emptyActions[0].act === 'detail-filters-clear' && zEmpty.emptyActions[0].text.indexOf('清除筛选') >= 0 &&
        zEmpty.mark === 'main' && zEmpty.rows.length === 0 && zEmpty.counts.main === 0 && zEmpty.counts.all === 2 &&
        zEmpty.markChips[1].pressed && zEmpty.markChips[1].on && zEmpty.markChips[1].count === 0 &&
        zEmpty.kindChips[0].count === 0 && zEmpty.kindChips.every(c => c.count === 0) && detailCross(zEmpty).ok && detailCross(zEmpty).kindSelCount === 0 &&
        zEmpty.filterRowOverflow === false,
        'P103 无标记项目点击「主工程」筛选：0 行空状态说明 2 个工程均无主工程标记，类型计数按主工程范围全部归0，可清除筛选', JSON.stringify({ title: zEmpty.emptyTitle, desc: zEmpty.emptyDesc, actions: zEmpty.emptyActions, kindChips: zEmpty.kindChips.map(c => c.label + c.count), cross: detailCross(zEmpty) }));
      await shot('17-detail-p103-empty-main.png');

      await realClick('.empty-state [data-act="detail-filters-clear"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="all"&&i.rows.length===2&&i.emptyTitle==="";})()', 5000);
      const zClear = await js('window.__pst.detailMarkFilterInfo()');
      check(zClear.mark === 'all' && zClear.rowCount === 2 && zClear.emptyTitle === '' && zClear.markChips[0].pressed &&
        zClear.rows.every(r => r.mark === '') && zClear.counts.all === 2 &&
        zClear.kindCounts && zClear.kindCounts.all === 2 && zClear.kindCounts.AE === 1 && zClear.kindCounts.BL === 1 && detailCross(zClear).ok,
        'P103 空状态点击「清除筛选」：回到全部 2 个未标记工程，类型计数恢复 全部2/AE1/BL1', JSON.stringify({ rows: zClear.rows.map(r => r.name), counts: zClear.counts, kindCounts: zClear.kindCounts, cross: detailCross(zClear) }));

      /* 选中 P103 第一个工程并在检查器标记为主工程 */
      const zRowClick = await realClick('.page-detail .erow');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.selectedKey===' + JSON.stringify(p103Keys[0].key) + '&&i.inspectorVisible;})()', 8000);
      const zMarkPick = await js('(function(){var btns=document.querySelectorAll(".markpick .markbtn");return {count:btns.length,pressed:document.querySelectorAll(".markpick .markbtn[aria-pressed=\\"true\\"]").length,note:!!document.getElementById("note-edit")};})()');
      check(zRowClick.ok && zMarkPick.count === 3 && zMarkPick.pressed === 0 && zMarkPick.note === true,
        'P103 选中未标记工程：检查器 3 个标记按钮均未按下，备注框打开', JSON.stringify(zMarkPick));

      const markMainClick = await realClick('.markpick .markbtn[data-mark="main"]');
      const markMainReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.counts.main===1&&i.markChips[1].count===1&&i.selectedKey===' + JSON.stringify(p103Keys[0].key) + '&&i.inspectorVisible&&i.rows.length===2;})()', 10000);
      const zm = await js('window.__pst.detailMarkFilterInfo()');
      const noteMainSaved = await pollNotesStar(p103.path, '城市文旅_AE_开场_V01_阿林.aep', 'main');
      check(markMainClick.ok && markMainReady && noteMainSaved && zm.mark === 'all' &&
        zm.counts.main === 1 && zm.counts.key === 0 && zm.counts.test === 0 &&
        zm.markChips[1].label === '主工程' && zm.markChips[1].count === 1 && !zm.markChips[1].pressed &&
        zm.selectedKey === p103Keys[0].key && zm.selectedVisible && zm.inspectorVisible &&
        zm.rows.length === 2 && zm.rows.some(r => r.key === p103Keys[0].key && r.mark === 'main' && r.selected) &&
        zm.rows.some(r => r.key === p103Keys[1].key && r.mark === ''),
        '检查器标记主工程后：P103 计数即时 主工程1、行标 is-main、检查器/选中保持，并写入 .project_notes.json', JSON.stringify({ counts: zm.counts, chips: zm.markChips.map(c => c.label + c.count), selected: zm.selectedKey && path.basename(zm.selectedKey), star: notesStarOf(p103.path, '城市文旅_AE_开场_V01_阿林.aep') }));

      /* 点击主工程筛选：仅选中的已标记行显示 */
      await realClick('.page-detail .markf [data-emark="main"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="main"&&i.rows.length===1&&i.selectedKey===' + JSON.stringify(p103Keys[0].key) + '&&i.inspectorVisible;})()', 6000);
      const zf = await js('window.__pst.detailMarkFilterInfo()');
      const zLayout = await detailRowLayout();
      check(zf.mark === 'main' && zf.rowCount === 1 && zf.rows[0].key === p103Keys[0].key && zf.rows[0].mark === 'main' &&
        zf.rows[0].selected && zf.selectedKey === p103Keys[0].key && zf.selectedVisible && zf.inspectorVisible &&
        zf.markChips[1].pressed && zf.markChips[1].on && zf.markChips[1].label === '主工程' && zf.markChips[1].count === 1 &&
        zf.markChips[0].count === 2 && zf.counts.all === 2 && zf.counts.main === 1 &&
        zf.kindChips[0].count === 1 && zf.kindChips[1].count === 1 && detailCross(zf).ok && detailCross(zf).markSelCount === 1 && detailCross(zf).kindSelCount === 1 &&
        zLayout.length === 1 && zLayout[0].displayed && zLayout[0].insideBody && zf.filterRowOverflow === false,
        'P103 标记后点击「主工程」筛选：仅该工程 1 行显示，类型计数按主工程范围 全部1/AE1，选中胶囊数量=结果数1，仍保持选中与检查器', JSON.stringify({ rows: zf.rows.map(r => r.name), kindChips: zf.kindChips.map(c => c.label + c.count), cross: detailCross(zf), layout: zLayout }));
      await shot('18-detail-p103-marked-main-filtered.png');

      /* 主工程筛选下在检查器把该行改为重点：行退出主工程筛选，空状态+计数实时更新，检查器关闭 */
      await realClick('.markpick .markbtn[data-mark="key"]');
      const switche = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="main"&&i.rows.length===0&&i.counts.main===0&&i.counts.key===1&&i.selectedKey===null&&!i.inspectorVisible&&i.emptyTitle;})()', 10000);
      const zs = await js('window.__pst.detailMarkFilterInfo()');
      const noteKeySaved = await pollNotesStar(p103.path, '城市文旅_AE_开场_V01_阿林.aep', 'key');
      check(switche && noteKeySaved && zs.mark === 'main' && zs.rows.length === 0 &&
        zs.emptyTitle === '没有标记为「主工程」的工程' && /2 个工程/.test(zs.emptyDesc) &&
        zs.emptyActions.length === 1 && zs.emptyActions[0].act === 'detail-filters-clear' &&
        zs.counts.all === 2 && zs.counts.main === 0 && zs.counts.key === 1 && zs.counts.test === 0 &&
        zs.markChips[1].pressed && zs.markChips[1].on && zs.markChips[1].count === 0 &&
        zs.markChips[2].count === 1 && zs.kindChips[0].count === 0 && zs.kindChips.every(c => c.count === 0) && detailCross(zs).ok && detailCross(zs).kindSelCount === 0 &&
        zs.selectedKey === null && zs.inspectorVisible === false &&
        !(await js('!!document.querySelector(".page-detail .erow[aria-selected=\\"true\\"]")')),
        '主工程筛选下把选中行改为重点：该行立即移出列表 → 主工程空状态、检查器/选中清除，计数 主工程0/重点1，类型计数按主工程范围归0，并落盘', JSON.stringify({ counts: zs.counts, kindCounts: zs.kindCounts, cross: detailCross(zs), chips: zs.markChips.map(c => c.label + c.count), empty: zs.emptyTitle, selected: zs.selectedKey, insp: zs.inspectorVisible }));
      await shot('19-detail-p103-switched-key-empty.png');

      /* 切到重点筛选：刚才改过的工程出现 */
      await realClick('.page-detail .markf [data-emark="key"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="key"&&i.rows.length===1;})()', 5000);
      const zk = await js('window.__pst.detailMarkFilterInfo()');
      check(zk.mark === 'key' && zk.rowCount === 1 && zk.rows[0].key === p103Keys[0].key && zk.rows[0].mark === 'key' &&
        /\bis-key\b/.test(zk.rows[0].cls) && !/\bis-main\b/.test(zk.rows[0].cls) &&
        zk.markChips[2].pressed && zk.markChips[2].on && zk.markChips[2].count === 1 &&
        zk.counts.all === 2 && zk.counts.main === 0 && zk.counts.key === 1 && zk.kindChips[0].count === 1 && zk.kindChips[1].count === 1 && detailCross(zk).ok &&
        zk.selectedKey === null && !zk.inspectorVisible &&
        zk.filterRowOverflow === false && sumGroups(zk.groupCounts) === 1,
        '切到「重点」筛选：刚改标记的 P103 工程显示为 1 行，类型计数 全部1/AE1，选中胶囊数量=结果数1，主工程筛选状态已被替换', JSON.stringify({ rows: zk.rows.map(r => r.name), kindChips: zk.kindChips.map(c => c.label + c.count), cross: detailCross(zk), chips: zk.markChips.map(c => c.label + c.count + ':' + c.pressed) }));
      await shot('20-detail-p103-key-filtered.png');

      /* 重点筛选下取消标记：行退出、空状态、计数归零 */
      await realClick('.page-detail .erow');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.selectedKey===' + JSON.stringify(p103Keys[0].key) + '&&i.inspectorVisible;})()', 8000);
      await realClick('.markpick .markbtn[data-mark="key"]');
      const offReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="key"&&i.rows.length===0&&i.counts.key===0&&i.selectedKey===null&&!i.inspectorVisible&&i.emptyTitle;})()', 10000);
      const zoff = await js('window.__pst.detailMarkFilterInfo()');
      const noteOffSaved = await pollNotesStar(p103.path, '城市文旅_AE_开场_V01_阿林.aep', '');
      check(offReady && noteOffSaved && zoff.mark === 'key' && zoff.rows.length === 0 &&
        zoff.emptyTitle === '没有标记为「重点」的工程' && /2 个工程/.test(zoff.emptyDesc) &&
        zoff.emptyActions.length === 1 && zoff.emptyActions[0].act === 'detail-filters-clear' &&
        zoff.counts.all === 2 && zoff.counts.main === 0 && zoff.counts.key === 0 && zoff.counts.test === 0 &&
        zoff.markChips[2].pressed && zoff.markChips[2].count === 0 && zoff.kindChips.every(c => c.count === 0) && detailCross(zoff).ok && detailCross(zoff).kindSelCount === 0 &&
        !zoff.inspectorVisible && zoff.filterRowOverflow === false,
        '重点筛选下取消标记：行立即移出列表 → 重点空状态、选中/检查器清除，计数归零、类型计数按重点范围归0，并落盘 star 空', JSON.stringify({ counts: zoff.counts, kindChips: zoff.kindChips.map(c => c.label + c.count), cross: detailCross(zoff), chips: zoff.markChips.map(c => c.label + c.count), empty: zoff.emptyTitle, star: notesStarOf(p103.path, '城市文旅_AE_开场_V01_阿林.aep') }));

      await realClick('.page-detail .markf [data-emark="all"]');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.mark==="all"&&i.rows.length===2&&i.emptyTitle==="";})()', 5000);
      const zAll = await js('window.__pst.detailMarkFilterInfo()');
      check(zAll.mark === 'all' && zAll.rowCount === 2 && zAll.rows.every(r => r.mark === '') && zAll.counts.all === 2 && zAll.counts.main === 0 && zAll.counts.key === 0 &&
        zAll.kindCounts && zAll.kindCounts.all === 2 && zAll.kindCounts.AE === 1 && zAll.kindCounts.BL === 1 && detailCross(zAll).ok,
        '取消筛选回「全部」：P103 两个未标记工程恢复，类型计数 全部2/AE1/BL1', JSON.stringify({ rows: zAll.rows.map(r => r.name), counts: zAll.counts, kindCounts: zAll.kindCounts, cross: detailCross(zAll) }));

      /* 重新标记主工程，供最近改动实时反映 */
      const zClick2 = await realClick('.page-detail .erow');
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.selectedKey===' + JSON.stringify(p103Keys[0].key) + '&&i.inspectorVisible;})()', 8000);
      await realClick('.markpick .markbtn[data-mark="main"]');
      const reMainReady = await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.counts.main===1&&i.inspectorVisible;})()', 10000);
      const noteReMain = await pollNotesStar(p103.path, '城市文旅_AE_开场_V01_阿林.aep', 'main');
      check(zClick2.ok && reMainReady && noteReMain && notesStarOf(p103.path, '城市文旅_AE_开场_V01_阿林.aep') === 'main',
        '再次标记 P103 工程为主工程落盘（star=main）', notesStarOf(p103.path, '城市文旅_AE_开场_V01_阿林.aep'));
      await escKey();
      await waitJs('(function(){var i=window.__pst.detailMarkFilterInfo();return i.selectedKey===null&&!i.inspectorVisible;})()', 5000);

      await fireApply({ page: 'recent', recentMark: 'main', kind: 'all', onlyActive: false, query: '' });
      await waitJs('(function(){var i=window.__pst.recentMarkInfo();return !!i&&i.current==="main"&&i.rowCount===4;})()', 8000);
      const rAfter = await js('window.__pst.recentMarkInfo()');
      const rowsAfter = await recentRows();
      check(rAfter.counts.all === 18 && rAfter.counts.main === 4 && rAfter.counts.key === 4 && rAfter.counts.test === 3 &&
        rowsAfter.length === 4 && rowsAfter.some(r => r.mark === 'main' && /\bis-main\b/.test(r.cls) && r.name.indexOf('城市文旅_AE_开场_V01_阿林.aep') >= 0),
        '最近改动「主工程」筛选实时反映新标记（由 3 → 4，包含 P103）', JSON.stringify({ counts: rAfter.counts, rows: rowsAfter.map(r => r.name) }));
      await shot('22-recent-after-p103-mark.png');

      /* 最近改动在 1100 最小宽度：标记筛选组换行仍在工具条内 */
      try { win.setContentSize(1100, 900); } catch (e) {}
      await sleep(500);
      await fireApply({ page: 'recent', recentMark: 'all', kind: 'all', onlyActive: false, query: '' });
      await waitJs('window.innerWidth===1100 && (function(){var i=window.__pst.recentMarkInfo();return !!i&&i.rowCount===18;})()', 8000);
      const r1100 = await js('window.__pst.recentMarkInfo()');
      const rh1100 = await js('window.__pst.recentHeaderAudit()');
      const r1100Box = await js('(function(){var tb=document.querySelector(".page[data-page=\\"recent\\"] .toolbar.recent-toolbar");if(!tb)return null;var tr=tb.getBoundingClientRect();var chips=Array.prototype.map.call(tb.querySelectorAll(".markctl .seg button"),function(b){var r=b.getBoundingClientRect();return {inside:r.left>=tr.left-1&&r.right<=tr.right+1&&r.top>=tr.top-1&&r.bottom<=tr.bottom+1,w:Math.round(r.width),h:Math.round(r.height)};});var lbl=tb.querySelector(".markctl .grpctl-label");var seg=tb.querySelector(".markctl .seg");return {w:window.innerWidth,tb:{w:Math.round(tr.width),h:Math.round(tr.height)},chips:chips,label:lbl?lbl.textContent.trim():"",aria:seg?seg.getAttribute("aria-label"):""};})()');
      check(r1100.toolbarOverflow === false && rh1100 && rh1100.toolbarOverflow === false &&
        rh1100.searchRightAligned === true && rh1100.searchBelowGroup === true &&
        r1100Box && r1100Box.w === 1100 && r1100Box.label === '标记' && r1100Box.aria === '按工程标记筛选' &&
        r1100Box.chips.length === 4 && r1100Box.chips.every(c => c.inside && c.w >= 28 && c.h >= 24),
        '1100 最小宽度最近改动：标记筛选 4 个胶囊与搜索仍完整不溢出', JSON.stringify({ r1100: r1100Box, searchRight: rh1100 && rh1100.searchRightAligned }));

      /* Item 21：1100 最近改动行今天/昨天具体时间单行显示，不折行/不截断/不溢出 */
      const rt1100 = await js('window.__pst.recentTimeRows()');
      const rt1100Audit = timeRowsAudit(rt1100, Date.now());
      const rt1100Cells = await timeCellLayout('.page[data-page="recent"] .rrow .rtime');
      check(rt1100Audit.count === 18 && rt1100Audit.today > 0 && rt1100Audit.yesterday > 0 &&
        rt1100Audit.todayFormatted === rt1100Audit.today && rt1100Audit.yesterdayFormatted === rt1100Audit.yesterday &&
        rt1100Audit.olderShapeOk && rt1100Audit.titlesOk && rt1100Audit.bareDay === 0 && rt1100Audit.problems.length === 0 &&
        timeCellsOk(rt1100Cells) && rt1100Cells.length === 18,
        '1100 最近改动行：今天/昨天具体 HH:MM 单行显示，不折行不截断不溢出',
        JSON.stringify({ audit: { today: rt1100Audit.today, yesterday: rt1100Audit.yesterday, todayFormatted: rt1100Audit.todayFormatted, yesterdayFormatted: rt1100Audit.yesterdayFormatted }, problems: rt1100Audit.problems.slice(0, 5), cells: rt1100Cells.slice(0, 4) }));

      /* 筛选栏布局：1100 最近改动 —— 类型/只看当前靠左，标记+搜索靠右成组，无水平溢出、无重叠、全在容器内 */
      const rcSplit1100 = await recentSplitAudit();
      check(rcSplit1100 && rcSplit1100.winW === 1100 && rcSplit1100.kindLeftAligned && rcSplit1100.kindLeftOfMark &&
        rcSplit1100.gapKindMark >= 24 && rcSplit1100.gapToggleMark >= 24 &&
        rcSplit1100.gapMarkSearch >= 0 && rcSplit1100.gapMarkSearch <= 16 && rcSplit1100.markNearRight && rcSplit1100.searchRightAligned &&
        rcSplit1100.singleRow && rcSplit1100.markIntact && rcSplit1100.overlaps.length === 0 && rcSplit1100.allInside &&
        rcSplit1100.tb.overflow === false && rcSplit1100.tb.scroll <= rcSplit1100.tb.client && rcSplit1100.docOverflow === false,
        '1100 最近改动布局：类型/只看当前靠左、标记+搜索靠右成组，无水平溢出、无重叠且全部在容器内',
        JSON.stringify({ gapKindMark: rcSplit1100 && rcSplit1100.gapKindMark, gapMarkSearch: rcSplit1100 && rcSplit1100.gapMarkSearch, tb: rcSplit1100 && rcSplit1100.tb, kind: rcSplit1100 && rcSplit1100.boxes.kind, mark: rcSplit1100 && rcSplit1100.boxes.mark, search: rcSplit1100 && rcSplit1100.boxes.search, overlaps: rcSplit1100 && rcSplit1100.overlaps }));
      await shot('23-recent-1100.png');
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(500);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（最近改动）', await js('window.innerWidth'));

      /* ============================================================
         4) 全部项目：当前激活项目「墨玉反相 / Inverted Dossier」
            - 浅色：激活行 = 整行墨黑板反白 + 实心强调色编号块 + 白底强调色字反相胶囊；
              激活卡 = 整块强调色封面 + 墨黑板身 / 脚注浅字；非激活项保持原样。
            - 深色：镜像为亮强调色封面 / 编号块 + 浅纸面板身深字。
            - 覆盖三套强调色（jade / indigo / graphite）、1100 窄窗长客户名、悬停、分组折叠 / 展开、
              搜索空状态；显式「设为当前项目」与普通点击只查看见第 5 段（Phase A）。
         ============================================================ */
      await js('window.api.setActiveProject(' + JSON.stringify(p103.path) + ')');
      await js('window.__pst.reloadState()');
      await sleep(300);
      await fireApply({ page: 'all', wallMode: 'list', query: '', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .wrow.is-active") && document.querySelectorAll(".page[data-page=\\"all\\"] .wrow").length===5', 8000);
      const a0 = await js('window.__pst.wallActiveAudit()');
      check(a0 && a0.listMode && a0.activeRows === 1 && a0.activeRowId === 'P103', '全部项目列表初始激活 P103（进入前显式设为当前）', JSON.stringify({ active: a0 && a0.activeRowId, rows: a0 && a0.activeRows }));

      /* 墨玉反相静态检查：令牌 / 覆盖顺序 / 焦点环 / 旧强调环移除 / 其它视图规则未动。 */
      check(cssSrc.indexOf('--dossier-fill:var(--accent)') >= 0 && cssSrc.indexOf('--dossier-bg:#16181B') >= 0 && cssSrc.indexOf('--dossier-bg:#ECEDEF') >= 0 &&
        cssSrc.indexOf('--active-ring') < 0 && cssSrc.indexOf('.wrow.is-active:focus-visible{outline:2px solid var(--dossier-fg);outline-offset:-2px}') >= 0 &&
        cssSrc.indexOf('.wrow.is-active :focus-visible,.wcard.is-current :focus-visible{outline-color:var(--dossier-fg)}') >= 0 &&
        cssSrc.indexOf(':root[data-theme="dark"] .wcard.is-current{') > cssSrc.indexOf(':root[data-theme="dark"] .wcard.tone-slate{') &&
        cssSrc.indexOf('.wcard.is-current{') > cssSrc.indexOf('.wcard.tone-slate{') &&
        cssSrc.indexOf('.phead-tools .phead-active{color:var(--accent-text);border-color:var(--accent-line);background:var(--jade-soft);cursor:default;opacity:1}') >= 0 &&
        appSrc.indexOf('dossierAudit: function(){') >= 0,
        '墨玉反相静态检查：--dossier-* 令牌齐全、激活卡 --tone-* 覆盖位于 tone 规则之后、焦点环改用 --dossier-fg、旧 --active-ring 已移除、详情页头 .phead-active 未受影响',
        JSON.stringify({ lightToken: cssSrc.indexOf('--dossier-fill:var(--accent)') >= 0, darkPaper: cssSrc.indexOf('--dossier-bg:#ECEDEF') >= 0, oldRing: cssSrc.indexOf('--active-ring') >= 0, focusRow: cssSrc.indexOf('.wrow.is-active:focus-visible{outline:2px solid var(--dossier-fg);outline-offset:-2px}') >= 0, toneOrder: cssSrc.indexOf(':root[data-theme="dark"] .wcard.is-current{') > cssSrc.indexOf(':root[data-theme="dark"] .wcard.tone-slate{'), phead: cssSrc.indexOf('.phead-tools .phead-active{color:var(--accent-text);border-color:var(--accent-line);background:var(--jade-soft)') >= 0 }));

      const setP102 = await realClick('.page[data-page="all"] .wrow[data-proj="P102"] .w-set');
      const p102Active = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeRowId==="P102"&&a.activeRows===1;})()', 8000);
      await sleep(160);
      let cfgNow = null;
      try { cfgNow = ctx.readConfig ? ctx.readConfig() : null; } catch (e) {}
      check(setP102.ok && p102Active, '列表行点击「设为当前」切换到 P102', JSON.stringify({ active: await js('window.__pst.wallActiveAudit().activeRowId'), hit: setP102.hit }));
      check(!!cfgNow && String(cfgNow.lastProjectPath || '').toLowerCase() === String(p102.path).toLowerCase(),
        '列表设为当前写入 config.lastProjectPath = P102', cfgNow && cfgNow.lastProjectPath);

      await clearWallHover();
      const la = await js('window.__pst.wallActiveAudit()');
      const dL = await dossier();
      const tL = dL.tokens;
      check(la.listMode === true && la.cardsMode === false && la.activeRows === 1 && la.activeRowId === 'P102',
        '全部项目列表仅 1 行 is-active（P102）', JSON.stringify({ active: la.activeRowId, rows: la.activeRows }));
      check(!!la.activeRow && la.activeRow.outlineWidth === '0px' && la.activeRow.outlineStyle === 'none' && la.activeRow.shadow === 'none' &&
        la.activeRow.bg === tL.bg && tL.bg === 'rgb(22, 24, 27)' && dL.activeRow.box.borderBottomColor === 'rgba(0, 0, 0, 0)' && dL.activeRow.box.bg !== tL.accentSoft,
        '浅色激活列表行：整行墨黑底（#16181B）+ 无强调环 / 无阴影 / 不再铺浅玉青底', JSON.stringify({ bg: la.activeRow && la.activeRow.bg, outline: la.activeRow && [la.activeRow.outlineWidth, la.activeRow.outlineStyle, la.activeRow.outlineColor], borderBottom: dL.activeRow.box.borderBottomColor }));
      check(!!la.plainRow && (la.plainRow.outlineWidth === '0px' || la.plainRow.outlineStyle === 'none') && dL.plainRow && dL.plainRow.box.bg === 'rgba(0, 0, 0, 0)' &&
        dL.plainRow.name.color === tL.ink && dL.plainRow.name.weight === '500' && dL.plainRow.mark.bg !== tL.fill && dL.plainRow.mark.color !== tL.onFill,
        '非激活列表行保持原样（透明底 / 墨色 500 标题 / 客户色标识 / 无强调环）', JSON.stringify({ bg: dL.plainRow && dL.plainRow.box.bg, name: dL.plainRow && [dL.plainRow.name.color, dL.plainRow.name.weight], mark: dL.plainRow && [dL.plainRow.mark.bg, dL.plainRow.mark.color] }));
      check(la.activeRow.leftBorderWidth === la.plainRow.leftBorderWidth && la.activeRow.h === la.plainRow.h && la.activeRow.h === 58 && la.activeRow.w === la.plainRow.w &&
        dL.activeRow.cols === 7 && dL.plainRow.cols === 7,
        '激活列表行不增加左侧竖边、行高仍 58px、列宽与 7 列网格不变', JSON.stringify({ left: [la.activeRow.leftBorderWidth, la.plainRow.leftBorderWidth], size: [la.activeRow.w, la.activeRow.h], cols: [dL.activeRow.cols, dL.plainRow.cols], hw: [la.activeRow.h, la.plainRow.h, la.activeRow.w, la.plainRow.w] }));
      check(dL.activeRow.name.color === tL.fg && dL.activeRow.name.weight === '700' && dL.activeRow.id.color === tL.fg && dL.activeRow.id.weight === '700' && dL.activeRow.idText.color === tL.fg &&
        dL.activeRow.client.color === tL.fg2 && dL.activeRow.mod.color === tL.fg2 && dL.activeRow.num.color === tL.fg && dL.activeRow.num.weight === '600' && dL.activeRow.op.color === tL.fg,
        '浅色激活行文字反白：项目名 / 编号 700 + 墨板浅字，客户 / 最后改动次级浅灰，工程数 600、箭头浅字',
        JSON.stringify({ name: [dL.activeRow.name.color, dL.activeRow.name.weight], id: [dL.activeRow.id.color, dL.activeRow.id.weight], client: dL.activeRow.client.color, num: [dL.activeRow.num.color, dL.activeRow.num.weight], op: dL.activeRow.op.color }));
      check(dL.activeRow.mark.bg === tL.fill && tL.fill === 'rgb(15, 118, 110)' && dL.activeRow.mark.color === tL.onFill && tL.onFill === 'rgb(255, 255, 255)' &&
        dL.activeRow.pillActive && la.rowBadge.text === '当前激活' && la.rowBadge.hasIcon && la.rowBadge.bg === tL.onFill && la.rowBadge.fg === tL.fill && la.rowBadge.weight === '700' && la.rowBadge.h >= 18 && la.rowBadge.h <= 24,
        '浅色激活行：实心强调色编号块（玉青 #0F766E 底 + 白图案）+ 反相「✓ 当前激活」胶囊（白底玉青字 700）', JSON.stringify({ mark: [dL.activeRow.mark.bg, dL.activeRow.mark.color], badge: la.rowBadge }));
      check(la.overflowX === false, '全部项目列表无横向溢出', la.overflowX);
      const rowAudit = await js('window.__pst.wallRowsAudit()');
      const rowP102 = rowAudit.find(r => r.id === 'P102');
      check(rowAudit.length === 5 && rowAudit.every(r => r.columns === 7 && r.hasMainKeyCol === false) && !!rowP102 &&
        rowP102.current === true && rowP102.setActive === false && rowP102.status.indexOf('当前激活') >= 0 &&
        rowAudit.filter(r => r.id !== 'P102').every(r => r.current === false && r.setActive === true && r.status.indexOf('设为当前') >= 0) &&
        dL.activeRow.setBtn === false && dL.plainRow.setBtn === true,
        '列表行状态列：激活行只显示当前激活（无设为当前按钮），其余仍提供「设为当前」', JSON.stringify(rowAudit.map(r => ({ id: r.id, current: r.current, status: r.status }))));
      check((await js('window.__pst.leftBarViolations()')).length === 0, '全部项目列表无 border-left / 伪元素竖条', JSON.stringify(await js('window.__pst.leftBarViolations()')));
      const sa2 = await js('window.__pst.shadowAudit()');
      check(sa2 && sa2.cssDecls === 0 && sa2.computed === 0, '全部项目列表无阴影（CSS 0 / 计算 0）', JSON.stringify(sa2));
      const ca2 = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(ca2.relevant.length === 0, '浅色激活列表行文字对比度审计达标（textContrastAudit）', JSON.stringify({ totalFailures: ca2.total, relevant: ca2.relevant }));
      const contrastListLight = {
        rowName: contrastRatio(dL.activeRow.name.color, dL.activeRow.box.bg),
        rowId: contrastRatio(dL.activeRow.id.color, dL.activeRow.box.bg),
        rowClient: contrastRatio(dL.activeRow.client.color, dL.activeRow.box.bg),
        rowMod: contrastRatio(dL.activeRow.mod.color, dL.activeRow.box.bg),
        rowNum: contrastRatio(dL.activeRow.num.color, dL.activeRow.box.bg),
        rowBadge: contrastRatio(dL.activeRow.pillActive.color, dL.activeRow.pillActive.bg),
        rowMark: contrastRatio(dL.activeRow.mark.color, dL.activeRow.mark.bg),
        rowOp: contrastRatio(dL.activeRow.op.color, dL.activeRow.box.bg)
      };
      check(minRatio(contrastListLight) >= 4.5, '浅色激活列表行对比度实测：正文 / 次级字 / 胶囊 / 编号块 / 箭头全部 ≥4.5:1', JSON.stringify(contrastListLight));

      /* 悬停激活列表行：保持反相并提亮到 --dossier-bg-2（墨板 → #22252A），不回到普通行的浅灰悬停 */
      const activeRowRect = await rectOf('.page[data-page="all"] .wrow.is-active');
      if (activeRowRect) await hoverWall('.page[data-page="all"] .wrow.is-active', activeRowRect.x, activeRowRect.y);
      const lah = await js('window.__pst.wallActiveAudit()');
      const dLH = await dossier();
      check(lah.activeRow.bg === tL.bg2 && tL.bg2 === 'rgb(34, 37, 42)' && lah.activeRow.outlineWidth === '0px' && lah.activeRow.outlineStyle === 'none' && lah.activeRow.shadow === 'none' &&
        dLH.activeRow.name.color === tL.fg && dLH.activeRow.name.weight === '700' && dLH.activeRow.pillActive.bg === tL.onFill && dLH.activeRow.pillActive.color === tL.fill && dLH.activeRow.mark.bg === tL.fill &&
        contrastRatio(dLH.activeRow.client.color, dLH.activeRow.box.bg) >= 4.5,
        '悬停激活列表行：反相保持并提亮到 --dossier-bg-2（#22252A），文字 / 胶囊 / 编号块不退回浅色高亮', JSON.stringify({ bg: lah.activeRow.bg, outline: [lah.activeRow.outlineWidth, lah.activeRow.outlineStyle], name: dLH.activeRow.name.color, badge: [dLH.activeRow.pillActive.bg, dLH.activeRow.pillActive.color], client: contrastRatio(dLH.activeRow.client.color, dLH.activeRow.box.bg) }));
      await shot('24-all-list-active.png');

      /* 切卡片模式（浅色玉青）：激活卡封面整块强调色 + 墨黑板身反白 */
      await realClick('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="cards"]');
      const cardsReady = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCards===1&&a.activeCardId==="P102";})()', 8000);
      await sleep(200);
      const wc0 = await js('window.__pst.wallCardsAudit()');
      const wa0 = await js('window.__pst.wallActiveAudit()');
      const dC = await dossier();
      const tC = dC.tokens;
      check(cardsReady && wc0 && wc0.count === 5 && wc0.columns === 4 && wc0.cards.length === 5,
        '全部项目卡片模式：5 张卡片 4 列', JSON.stringify({ n: wc0 && wc0.count, cols: wc0 && wc0.columns, tracks: wc0 && wc0.tracks }));
      const geomOk0 = wc0 && wc0.cards.every(c => c.width >= 244 && c.width <= 300 && c.height === 186 && c.coverHeight === 96 && !c.nameClipped);
      check(geomOk0, '1280 卡片几何保持（宽 244–300 / 高 186 / 封面 96 / 标题不截断）',
        wc0 && JSON.stringify(wc0.cards.map(c => ({ id: c.id, w: c.width, h: c.height, cv: c.coverHeight, clip: c.nameClipped }))));
      check(wc0 && wc0.overflowX === false && wc0.shadows === 0 && wc0.missing === null && !!wc0.current && wc0.current.id === 'P102',
        '卡片页无横向溢出 / 无阴影 / 结构齐全 / current 为 P102', wc0 && JSON.stringify({ overflow: wc0.overflowX, shadows: wc0.shadows, missing: !!wc0.missing, cur: wc0.current && wc0.current.id }));
      check(wa0.cardsMode === true && wa0.listMode === false && wa0.activeCards === 1 && wa0.activeCardId === 'P102',
        '卡片页仅 1 张 is-current（P102）', JSON.stringify({ id: wa0.activeCardId, n: wa0.activeCards }));
      check(!!wa0.activeCard && wa0.activeCard.outlineWidth === '0px' && wa0.activeCard.outlineStyle === 'none' && wa0.activeCard.shadow === 'none' &&
        wa0.activeCard.borderColor === tC.fill && wa0.activeCard.borderWidth === '1px' && wa0.activeCard.leftBorderWidth === '1px' &&
        dC.activeCard.box.bg === tC.bg && tC.bg === 'rgb(22, 24, 27)',
        '浅色激活卡片：1px 强调色边框 + 墨黑板身（#16181B）+ 无强调环 / 无阴影（几何不变）', JSON.stringify({ border: wa0.activeCard && [wa0.activeCard.borderWidth, wa0.activeCard.borderColor], outline: wa0.activeCard && [wa0.activeCard.outlineWidth, wa0.activeCard.outlineStyle], bg: dC.activeCard.box.bg }));
      check(!!wa0.plainCard && wa0.activeCard.leftBorderWidth === wa0.plainCard.leftBorderWidth && wa0.plainCard.borderColor === tC.hairline &&
        (wa0.plainCard.outlineWidth === '0px' || wa0.plainCard.outlineStyle === 'none') && wa0.plainCard.shadow === 'none' &&
        dC.plainCard.box.bg === tC.surface && dC.plainCard.cover.bg !== tC.fill && dC.plainCard.cover.bg !== tC.bg && dC.plainCard.cover.bg !== tC.bg2 &&
        dC.plainCard.name.color === tC.ink && dC.plainCard.name.weight === '600' && dC.plainCard.setBtn === true && dC.activeCard.setBtn === false,
        '浅色非激活卡片保持原样：1px 中性边框、常规表面底 / 客户色封面 / 墨色标题 / 设为当前按钮，无强调色块', JSON.stringify({ border: wa0.plainCard && wa0.plainCard.borderColor, bg: dC.plainCard.box.bg, cover: dC.plainCard.cover.bg, name: dC.plainCard.name.color }));
      check(dC.activeCard.cover.bg === tC.fill && tC.fill === 'rgb(15, 118, 110)' && dC.activeCard.cover.borderBottomColor === tC.fill &&
        dC.activeCard.client.color === tC.onFill && dC.activeCard.num.color === tC.onFill && dC.activeCard.motif.color === tC.onFill && dC.activeCard.motif.opacity === '0.36',
        '浅色激活卡封面整块强调色（玉青 #0F766E）：客户名 / 编号 / 母题用封面前景白，母题降到 0.36',
        JSON.stringify({ cover: dC.activeCard.cover.bg, coverBorder: dC.activeCard.cover.borderBottomColor, client: dC.activeCard.client.color, num: dC.activeCard.num.color, motif: [dC.activeCard.motif.color, dC.activeCard.motif.opacity] }));
      check(dC.activeCard.name.color === tC.fg && dC.activeCard.name.weight === '650' && dC.activeCard.go.color === tC.fg2 && dC.activeCard.meta.color === tC.fg2 &&
        dC.activeCard.foot.borderColor === tC.line && dC.activeCard.foot.color === tC.fg2 && dC.activeCard.stOk.color === tC.ok && dC.activeCard.size.color === tC.fg2 && dC.activeCard.metaTime && dC.activeCard.metaTime.display !== 'none' && dC.activeCard.metaTime.w > 0,
        '浅色激活卡信息区 / 页脚反白：标题 #F4F5F6 650、箭头 / 元信息 / 大小次级浅灰、结构行 --dossier-ok、页脚分隔线 --dossier-line，元信息行时间仍显示',
        JSON.stringify({ name: [dC.activeCard.name.color, dC.activeCard.name.weight], go: dC.activeCard.go.color, meta: dC.activeCard.meta.color, foot: [dC.activeCard.foot.color, dC.activeCard.foot.borderColor], ok: dC.activeCard.stOk.color, metaTime: dC.activeCard.metaTime }));
      check(!!dC.activeCard.badgeCurrent && dC.activeCard.badgeCurrent.bg === tC.onFill && dC.activeCard.badgeCurrent.color === tC.fill && dC.activeCard.badgeCurrent.weight === '700' &&
        !!dC.activeCard.on && dC.activeCard.on.bg === tC.onFill && dC.activeCard.on.color === tC.fill && dC.activeCard.on.weight === '700' && dC.activeCard.on.borderWidth === '0px' &&
        dC.activeCard.time && dC.activeCard.time.display !== 'none' && dC.activeCard.time.color === tC.onFill && dC.activeCard.time.w > 0 && dC.activeCard.metaTime && dC.activeCard.metaTime.display !== 'none' && dC.activeCard.metaTime.w > 0,
        '浅色激活卡：「当前激活」封面角标与脚注胶囊均为反相实心（白底玉青字 700），封面分组时间角标保留且用 --dossier-on-fill，元信息行时间照常显示',
        JSON.stringify({ badge: [dC.activeCard.badgeCurrent && dC.activeCard.badgeCurrent.bg, dC.activeCard.badgeCurrent && dC.activeCard.badgeCurrent.color], on: [dC.activeCard.on && dC.activeCard.on.bg, dC.activeCard.on && dC.activeCard.on.color, dC.activeCard.on && dC.activeCard.on.borderWidth], coverTime: dC.activeCard.time && dC.activeCard.time.display }));
      const contrastCardLight = {
        coverNum: contrastRatio(dC.activeCard.num.color, dC.activeCard.cover.bg),
        coverClient: contrastRatio(dC.activeCard.client.color, dC.activeCard.cover.bg),
        badge: contrastRatio(dC.activeCard.badgeCurrent.color, dC.activeCard.badgeCurrent.bg),
        bodyName: contrastRatio(dC.activeCard.name.color, dC.activeCard.box.bg),
        bodyMeta: contrastRatio(dC.activeCard.meta.color, dC.activeCard.box.bg),
        footOk: contrastRatio(dC.activeCard.stOk.color, dC.activeCard.box.bg),
        footSize: contrastRatio(dC.activeCard.size.color, dC.activeCard.box.bg),
        onChip: contrastRatio(dC.activeCard.on.color, dC.activeCard.on.bg),
        goIcon: contrastRatio(dC.activeCard.go.color, dC.activeCard.box.bg)
      };
      check(contrastCardLight.coverNum >= 3 && contrastCardLight.coverClient >= 4.5 && contrastCardLight.badge >= 4.5 && contrastCardLight.bodyName >= 4.5 && contrastCardLight.bodyMeta >= 4.5 &&
        contrastCardLight.footOk >= 4.5 && contrastCardLight.footSize >= 4.5 && contrastCardLight.onChip >= 4.5 && contrastCardLight.goIcon >= 3,
        '浅色激活卡片对比度实测：封面编号大字 ≥3 / 封面客户名 ≥4.5 / 角标 / 脚注胶囊 / 正文 / 次级字 / 结构行 / 大小 ≥4.5，箭头图形 ≥3', JSON.stringify(contrastCardLight));
      const cg0 = await cardGeom();
      check(!!cg0 && cg0.cardH === 186 && cg0.badge && cg0.badge.clip === false && cg0.time && cg0.time.display !== 'none' && cg0.time.clip === false && cg0.time.w > 0 &&
        cg0.metaTime && cg0.metaTime.visible === true && cg0.metaTime.clip === false &&
        cg0.on && cg0.on.clip === false && cg0.overlap === false && cg0.badgeInside === true &&
        cg0.coverTop && cg0.coverTop.overflow === false && cg0.footOverflow === false && cg0.client && cg0.client.clip === false,
        '1280 激活卡片：角标 / 分组时间 / 脚注胶囊不截断不重叠不溢出，元信息行时间正常', JSON.stringify(cg0));
      const cgFocus = await js('(function(){var c=document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current");var g=c?c.querySelector(".wcard-go"):null;if(!g)return null;g.focus();return {goTab:g.tabIndex,activeIsGo:document.activeElement===g,cardOutlineStyle:getComputedStyle(c).outlineStyle,goTag:g.tagName};})()');
      check(!!cgFocus && cgFocus.goTag === 'BUTTON' && cgFocus.goTab >= 0 && cgFocus.activeIsGo === true &&
        contrastRatio(tC.fg, tC.bg) >= 3 && contrastRatio(tC.fg, tC.bg2) >= 3,
        '激活卡嵌套箭头为可聚焦 BUTTON（tabIndex≥0，可程序聚焦）；--dossier-fg 焦点环色对墨板 / 悬停板均 ≥3:1', JSON.stringify({ focus: cgFocus, ringOnBg: contrastRatio(tC.fg, tC.bg), ringOnBg2: contrastRatio(tC.fg, tC.bg2) }));
      await js('document.activeElement && document.activeElement.blur && document.activeElement.blur()');
      const sa3 = await js('window.__pst.shadowAudit()');
      check(sa3 && sa3.cssDecls === 0 && sa3.computed === 0, '全部项目卡片页无阴影（CSS 0 / 计算 0）', JSON.stringify(sa3));
      const ca3 = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(ca3.relevant.length === 0, '浅色激活卡片文字对比度审计达标（textContrastAudit）', JSON.stringify({ totalFailures: ca3.total, relevant: ca3.relevant }));
      await shot('25-all-cards-active.png');

      /* 悬停激活卡片：保持反相 + 卡身提亮到 --dossier-bg-2；封面 / 标题 / 箭头提亮 / 母题 0.46，不回到浅色高亮 */
      const activeCardRect = await rectOf('.page[data-page="all"] .wcard.is-current');
      if (activeCardRect) await hoverWall('.page[data-page="all"] .wcard.is-current', activeCardRect.x, activeCardRect.y);
      if (activeCardRect) await shotAt('26-all-cards-active-hover.png', activeCardRect.x, activeCardRect.y);
      await sleep(160);
      const wah = await js('window.__pst.wallActiveAudit()');
      const dCH = await dossier();
      const cgh = await cardGeom();
      check(wah.activeCard.bg === tC.bg2 && tC.bg2 === 'rgb(34, 37, 42)' && wah.activeCard.borderColor === tC.fill &&
        wah.activeCard.outlineWidth === '0px' && wah.activeCard.outlineStyle === 'none' && wah.activeCard.shadow === 'none' &&
        dCH.activeCard.name.color === tC.fg && dCH.activeCard.cover.bg === tC.fill && dCH.activeCard.badgeCurrent.bg === tC.onFill && dCH.activeCard.on.bg === tC.onFill &&
        dCH.activeCard.go.color === tC.fg && dCH.activeCard.motif.opacity === '0.46' &&
        contrastRatio(dCH.activeCard.name.color, dCH.activeCard.box.bg) >= 4.5 && contrastRatio(dCH.activeCard.meta.color, dCH.activeCard.box.bg) >= 4.5 &&
        cgh && cgh.overlap === false && cgh.metaTime && cgh.metaTime.visible === true && cgh.metaTime.clip === false && cgh.cardH === 186,
        '悬停激活卡片：保持反相并提亮卡身到 --dossier-bg-2（#22252A）；封面 / 标题 / 箭头提亮 / 母题 0.46 / 胶囊保持反相且不重叠溢出', JSON.stringify({ bg: wah.activeCard.bg, border: wah.activeCard.borderColor, name: dCH.activeCard.name.color, motif: dCH.activeCard.motif.opacity, go: dCH.activeCard.go.color }));
      await clearWallHover();

      /* 1100 窄窗卡片几何 + 角标不截断 */
      try { win.setContentSize(1100, 900); } catch (e) {}
      await sleep(550);
      const wc1100 = await js('window.__pst.wallCardsAudit()');
      const wa1100 = await js('window.__pst.wallActiveAudit()');
      const cg1100 = await cardGeom();
      check((await js('window.innerWidth')) === 1100 && wc1100 && wc1100.columns === 4 && wc1100.cards.length === 5 &&
        wc1100.cards.every(c => c.width >= 244 && c.width <= 300 && c.height === 186 && c.coverHeight === 96) && wc1100.overflowX === false,
        '1100 窄窗卡片模式：5 张卡片 4 列、高 186 / 封面 96、无横向溢出', wc1100 && JSON.stringify({ w: await js('window.innerWidth'), cols: wc1100.columns, cards: wc1100.cards.map(c => ({ id: c.id, w: c.width, h: c.height, cv: c.coverHeight })), overflow: wc1100.overflowX }));
      check(wa1100.activeCards === 1 && wa1100.activeCardId === 'P102' && !!cg1100 && cg1100.badge && cg1100.badge.clip === false &&
        cg1100.time && cg1100.time.display !== 'none' && cg1100.time.clip === false && cg1100.time.w > 0 && cg1100.metaTime && cg1100.metaTime.visible === true && cg1100.metaTime.clip === false &&
        cg1100.overlap === false && cg1100.coverTop && cg1100.coverTop.overflow === false &&
        cg1100.on && cg1100.on.clip === false && cg1100.footOverflow === false && cg1100.cardH === 186,
        '1100 窄窗激活卡片：角标 / 分组时间 / 元信息时间 / 脚注均不截断不重叠，仍 186/96', JSON.stringify(cg1100));
      await shot('27-all-cards-active-1100.png');
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(550);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（卡片）', await js('window.innerWidth'));

      /* 激活空项目 P104：当前激活 + 空项目角标共存不挤压；空项目角标用反相中性对比色 */
      await realClick('.page[data-page="all"] .wcard[data-proj="P104"] .wcard-set');
      await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeCardId==="P104"&&a.activeCards===1;})()', 8000);
      await clearWallHover();
      const we = await js('window.__pst.wallActiveAudit()');
      const wce = await js('window.__pst.wallCardsAudit()');
      const cge = await cardGeom();
      const dCE = await dossier();
      const p104CardE = wce && wce.cards.find(c => c.id === 'P104');
      const p105CardE = wce && wce.cards.find(c => c.id === 'P105');
      const blankContrast = dCE && dCE.activeCard && dCE.activeCard.badgeBlank ? {
        blankText: contrastRatio(dCE.activeCard.badgeBlank.color, dCE.activeCard.badgeBlank.bg),
        blankVsCover: contrastRatio(dCE.activeCard.badgeBlank.bg, dCE.activeCard.cover.bg),
        blankVsBody: contrastRatio(dCE.activeCard.badgeBlank.bg, dCE.activeCard.box.bg)
      } : null;
      check(we.activeCardId === 'P104' && wce && p104CardE && p104CardE.current && p104CardE.badges.indexOf('空项目') >= 0 &&
        p105CardE && p105CardE.badges.indexOf('空项目') >= 0 &&
        wce.cards.every(c => c.height === 186 && c.coverHeight === 96) && wce.overflowX === false &&
        !!dCE && dCE.activeCard.cover.bg === tC.fill && dCE.activeCard.box.bg === tC.bg && dCE.activeCard.badgeCurrent.bg === tC.onFill && dCE.activeCard.badgeCurrent.color === tC.fill &&
        !!dCE.activeCard.badgeBlank && dCE.activeCard.badgeBlank.bg === tC.blankBg && tC.blankBg === 'rgb(239, 239, 241)' && dCE.activeCard.badgeBlank.color === tC.blankFg && tC.blankFg === 'rgb(47, 50, 56)' &&
        !!blankContrast && blankContrast.blankText >= 4.5 && blankContrast.blankVsCover >= 3 &&
        !!cge && cge.cardH === 186 && cge.badge && cge.badge.clip === false && cge.time && cge.time.display !== 'none' && cge.time.clip === false && cge.time.w > 0 && cge.metaTime && cge.metaTime.visible === true &&
        cge.overlap === false && cge.badgeInside === true && cge.coverTop && cge.coverTop.overflow === false && cge.on && cge.on.clip === false && cge.footOverflow === false &&
        cge.client && cge.client.overlapBadge === false && cge.client.overlapTime === false && cge.client.overlapFoot === false && cge.client.insideCard === true,
        '激活空项目卡片：当前激活 + 空项目角标 + 分组时间 + 元信息时间共存不截断不重叠；空项目角标用反相中性对比色（浅色 #EFEFF1/#2F3238：文字 ≥4.5、对封面 ≥3），几何仍 186/96',
        JSON.stringify({ cg: cge, blank: dCE && dCE.activeCard && dCE.activeCard.badgeBlank, blankContrast, p104: p104CardE, p105: p105CardE }));
      await shot('28-all-cards-active-empty.png');

      /* 恢复到 P102：P104 激活时 P102 卡片带「设为当前」，切回列表用按钮设回并回到卡片。 */
      await fireApply({ page: 'all', wallMode: 'list', query: '', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .wrow[data-proj=\\"P102\\"] .w-set")', 8000);
      await realClick('.page[data-page="all"] .wrow[data-proj="P102"] .w-set');
      await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeRowId==="P102"&&a.activeRows===1;})()', 8000);
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCardId==="P102";})()', 8000);
      await clearWallHover();

      /* 深色主题：整卡镜像反相 —— 亮强调色封面 + 深字，卡身 / 脚注为浅纸面（#ECEDEF）+ 深字 */
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'dark', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-theme")==="dark" && (function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeCardId==="P102";})()', 8000);
      await sleep(200);
      const darkAccent = await tokenColor('--accent');
      const darkSurface = await tokenColor('--surface');
      const dd = await dossier();
      const tD = dd.tokens;
      const wd = await js('window.__pst.wallActiveAudit()');
      const wcd = await js('window.__pst.wallCardsAudit()');
      check(tD.fill === 'rgb(47, 163, 150)' && tD.onFill === 'rgb(5, 27, 25)' && tD.bg === 'rgb(236, 237, 239)' && tD.fg === 'rgb(20, 20, 22)' && tD.fg2 === 'rgb(78, 83, 91)' && tD.fill !== darkAccent &&
        dd.activeCard.cover.bg === tD.fill && dd.activeCard.num.color === tD.onFill && dd.activeCard.client.color === tD.onFill && dd.activeCard.motif.color === tD.onFill &&
        dd.activeCard.box.bg === tD.bg && wd.activeCard.borderColor === tD.fill && wd.activeCard.outlineWidth === '0px' && wd.activeCard.outlineStyle === 'none' && wd.activeCard.shadow === 'none',
        '深色激活卡片镜像反相：封面亮玉青（#2FA396）+ 深字（#051B19），卡身浅纸面（#ECEDEF）+ 1px 亮边框 + 无环无阴影',
        JSON.stringify({ fill: tD.fill, onFill: tD.onFill, bg: tD.bg, cover: dd.activeCard.cover.bg, num: dd.activeCard.num.color, cardBg: dd.activeCard.box.bg, border: wd.activeCard && wd.activeCard.borderColor, outline: wd.activeCard && [wd.activeCard.outlineWidth, wd.activeCard.outlineStyle] }));
      check(dd.activeCard.name.color === tD.fg && dd.activeCard.name.weight === '650' && dd.activeCard.go.color === tD.fg2 && dd.activeCard.meta.color === tD.fg2 && dd.activeCard.foot.borderColor === tD.line &&
        dd.activeCard.foot.color === tD.fg2 && dd.activeCard.stOk.color === tD.ok && dd.activeCard.size.color === tD.fg2 &&
        dd.activeCard.badgeCurrent.bg === tD.onFill && dd.activeCard.badgeCurrent.color === tD.fill && dd.activeCard.on.bg === tD.onFill && dd.activeCard.on.color === tD.fill && dd.activeCard.on.borderWidth === '0px' &&
        dd.activeCard.time.display !== 'none' && dd.activeCard.time.color === tD.onFill && dd.activeCard.time.w > 0 && dd.activeCard.metaTime && dd.activeCard.metaTime.display !== 'none' && dd.activeCard.metaTime.w > 0,
        '深色激活卡片信息区 / 页脚：浅纸深字（标题 650、次级 #4E535B、结构 #0C6E4A），角标 / 脚注反相为深底亮字，封面分组时间用 --dossier-on-fill',
        JSON.stringify({ name: [dd.activeCard.name.color, dd.activeCard.name.weight], meta: dd.activeCard.meta.color, ok: dd.activeCard.stOk.color, badge: [dd.activeCard.badgeCurrent.bg, dd.activeCard.badgeCurrent.color], on: [dd.activeCard.on.bg, dd.activeCard.on.color] }));
      const contrastCardDark = {
        coverNum: contrastRatio(dd.activeCard.num.color, dd.activeCard.cover.bg),
        coverClient: contrastRatio(dd.activeCard.client.color, dd.activeCard.cover.bg),
        badge: contrastRatio(dd.activeCard.badgeCurrent.color, dd.activeCard.badgeCurrent.bg),
        coverTime: contrastRatio(dd.activeCard.time.color, dd.activeCard.cover.bg),
        bodyName: contrastRatio(dd.activeCard.name.color, dd.activeCard.box.bg),
        bodyMeta: contrastRatio(dd.activeCard.meta.color, dd.activeCard.box.bg),
        footOk: contrastRatio(dd.activeCard.stOk.color, dd.activeCard.box.bg),
        footSize: contrastRatio(dd.activeCard.size.color, dd.activeCard.box.bg),
        onChip: contrastRatio(dd.activeCard.on.color, dd.activeCard.on.bg)
      };
      check(contrastCardDark.coverNum >= 3 && contrastCardDark.coverClient >= 4.5 && contrastCardDark.badge >= 4.5 && contrastCardDark.coverTime >= 4.5 && contrastCardDark.bodyName >= 4.5 && contrastCardDark.bodyMeta >= 4.5 &&
        contrastCardDark.footOk >= 4.5 && contrastCardDark.footSize >= 4.5 && contrastCardDark.onChip >= 4.5,
        '深色激活卡片对比度实测：封面深字 / 角标 / 反相胶囊 / 纸面正文与次级字 / 结构行 / 大小全部 ≥4.5（大字 ≥3）', JSON.stringify(contrastCardDark));
      check(dd.plainCard.box.bg === darkSurface && dd.plainCard.cover.bg !== tD.fill && dd.plainCard.cover.bg !== tD.bg && dd.plainCard.cover.bg !== tD.bg2 && dd.plainCard.name.color === tD.ink,
        '深色非激活卡片保持原样（深色表面底 / 客户色封面 / 浅墨标题）', JSON.stringify({ bg: dd.plainCard.box.bg, cover: dd.plainCard.cover.bg, name: dd.plainCard.name.color }));
      check(wcd && wcd.cards.length === 5 && wcd.cards.every(c => c.height === 186 && c.coverHeight === 96) && wcd.overflowX === false && wcd.shadows === 0,
        '深色卡片几何与无溢出 / 无阴影保持', wcd && JSON.stringify({ h: wcd.cards.map(c => c.height), overflow: wcd.overflowX }));
      const saD = await js('window.__pst.shadowAudit()');
      check(saD && saD.cssDecls === 0 && saD.computed === 0, '暗色卡片无阴影', JSON.stringify(saD));
      const caD = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(caD.relevant.length === 0, '深色激活卡片文字对比度审计达标（textContrastAudit）', JSON.stringify({ totalFailures: caD.total, relevant: caD.relevant }));
      const cgD = await cardGeom();
      check(cgD && cgD.cardH === 186 && cgD.badge && cgD.badge.clip === false && cgD.time && cgD.time.display !== 'none' && cgD.time.clip === false && cgD.time.w > 0 && cgD.metaTime && cgD.metaTime.visible === true && cgD.metaTime.clip === false &&
        cgD.overlap === false && cgD.coverTop && cgD.coverTop.overflow === false && cgD.on && cgD.on.clip === false && cgD.footOverflow === false,
        '暗色激活卡片角标 / 分组时间 / 元信息时间 / 脚注不截断不重叠', JSON.stringify(cgD));
      await shot('29-all-cards-active-dark.png');

      /* 深色列表激活行：整行浅纸面深字 + 强调色编号块 + 深底亮字「✓ 当前激活」胶囊 */
      await fireApply({ page: 'all', wallMode: 'list', ui: { theme: 'dark', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-theme")==="dark" && !!document.querySelector(".page[data-page=\\"all\\"] .wrow.is-active")', 8000);
      const dDL = await dossier();
      const tDL = dDL.tokens;
      const wld = await js('window.__pst.wallActiveAudit()');
      check(wld.activeRow && wld.activeRow.outlineWidth === '0px' && wld.activeRow.outlineStyle === 'none' && wld.activeRow.shadow === 'none' && wld.activeRow.bg === tDL.bg && tDL.bg === 'rgb(236, 237, 239)' &&
        dDL.activeRow.box.borderBottomColor === 'rgba(0, 0, 0, 0)' && dDL.activeRow.name.color === tDL.fg && dDL.activeRow.name.weight === '700' && dDL.activeRow.id.color === tDL.fg && dDL.activeRow.id.weight === '700' &&
        dDL.activeRow.client.color === tDL.fg2 && dDL.activeRow.mod.color === tDL.fg2 && dDL.activeRow.num.color === tDL.fg && dDL.activeRow.op.color === tDL.fg && wld.overflowX === false && dDL.activeRow.box.h === 58,
        '深色激活列表行：整行浅纸面（#ECEDEF）深字（#141416），名称 / 编号 700，客户 / 最后改动次级深灰，无强调环，行高仍 58', JSON.stringify({ bg: wld.activeRow && wld.activeRow.bg, name: dDL.activeRow.name.color, id: dDL.activeRow.id.color, client: dDL.activeRow.client.color }));
      check(dDL.activeRow.mark.bg === tDL.fill && tDL.fill === 'rgb(47, 163, 150)' && dDL.activeRow.mark.color === tDL.onFill && tDL.onFill === 'rgb(5, 27, 25)' &&
        wld.rowBadge && wld.rowBadge.bg === tDL.onFill && wld.rowBadge.fg === tDL.fill && wld.rowBadge.weight === '700' && wld.rowBadge.hasIcon,
        '深色激活列表行：强调色编号块（亮玉青底 #2FA396 + 深字）+ 反相胶囊（#051B19 底 + 亮玉青字 700）', JSON.stringify({ mark: [dDL.activeRow.mark.bg, dDL.activeRow.mark.color], badge: wld.rowBadge }));
      const contrastListDark = {
        rowName: contrastRatio(dDL.activeRow.name.color, dDL.activeRow.box.bg),
        rowId: contrastRatio(dDL.activeRow.id.color, dDL.activeRow.box.bg),
        rowClient: contrastRatio(dDL.activeRow.client.color, dDL.activeRow.box.bg),
        rowMod: contrastRatio(dDL.activeRow.mod.color, dDL.activeRow.box.bg),
        rowNum: contrastRatio(dDL.activeRow.num.color, dDL.activeRow.box.bg),
        rowBadge: contrastRatio(dDL.activeRow.pillActive.color, dDL.activeRow.pillActive.bg),
        rowMark: contrastRatio(dDL.activeRow.mark.color, dDL.activeRow.mark.bg),
        rowOp: contrastRatio(dDL.activeRow.op.color, dDL.activeRow.box.bg)
      };
      check(minRatio(contrastListDark) >= 4.5, '深色激活列表行对比度实测全部 ≥4.5:1', JSON.stringify(contrastListDark));
      const caDL = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(caDL.relevant.length === 0, '暗色激活列表行文字对比度审计达标', JSON.stringify({ totalFailures: caDL.total, relevant: caDL.relevant }));
      check((await js('window.__pst.leftBarViolations()')).length === 0, '暗色全部项目列表仍无 border-left / 伪元素竖条', JSON.stringify(await js('window.__pst.leftBarViolations()')));
      await shot('30-all-list-active-dark.png');

      /* 其它强调色（浅色靛蓝 / 石墨）：封面 / 边框 / 编号块 / 反相胶囊跟随 --dossier-fill，不写死玉青 */
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'indigo', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="indigo" && !!document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current")', 8000);
      await sleep(200);
      const dI = await dossier();
      const tI = dI.tokens;
      const wi = await js('window.__pst.wallActiveAudit()');
      const wci = await js('window.__pst.wallCardsAudit()');
      check(tI.fill === 'rgb(37, 87, 214)' && tI.onFill === 'rgb(255, 255, 255)' && tI.bg === 'rgb(22, 24, 27)' && tI.fill !== tC.fill &&
        dI.activeCard.cover.bg === tI.fill && dI.activeCard.num.color === tI.onFill && dI.activeCard.box.bg === tI.bg && wi.activeCard.borderColor === tI.fill &&
        dI.activeCard.badgeCurrent.bg === tI.onFill && dI.activeCard.badgeCurrent.color === tI.fill && dI.activeCard.on.bg === tI.onFill && dI.activeCard.on.color === tI.fill &&
        wi.activeCard.outlineWidth === '0px' && wi.activeCard.outlineStyle === 'none',
        '浅色靛蓝强调色：激活卡片封面 / 边框 = 靛蓝 #2557D6，角标 / 脚注反相为白底靛蓝字，墨黑板身不变', JSON.stringify({ fill: tI.fill, cover: dI.activeCard.cover.bg, border: wi.activeCard && wi.activeCard.borderColor, badge: [dI.activeCard.badgeCurrent.bg, dI.activeCard.badgeCurrent.color] }));
      const contrastIndigo = {
        coverNum: contrastRatio(dI.activeCard.num.color, dI.activeCard.cover.bg),
        coverClient: contrastRatio(dI.activeCard.client.color, dI.activeCard.cover.bg),
        badge: contrastRatio(dI.activeCard.badgeCurrent.color, dI.activeCard.badgeCurrent.bg),
        bodyName: contrastRatio(dI.activeCard.name.color, dI.activeCard.box.bg),
        bodyMeta: contrastRatio(dI.activeCard.meta.color, dI.activeCard.box.bg),
        footOk: contrastRatio(dI.activeCard.stOk.color, dI.activeCard.box.bg),
        onChip: contrastRatio(dI.activeCard.on.color, dI.activeCard.on.bg),
        goIcon: contrastRatio(dI.activeCard.go.color, dI.activeCard.box.bg)
      };
      check(contrastIndigo.coverNum >= 3 && contrastIndigo.coverClient >= 4.5 && contrastIndigo.badge >= 4.5 && contrastIndigo.bodyName >= 4.5 && contrastIndigo.bodyMeta >= 4.5 && contrastIndigo.footOk >= 4.5 && contrastIndigo.onChip >= 4.5 && contrastIndigo.goIcon >= 3,
        '浅色靛蓝激活卡片对比度实测 ≥4.5（封面大字 / 图形 ≥3）', JSON.stringify(contrastIndigo));
      check(wci && wci.cards.every(c => c.height === 186 && c.coverHeight === 96) && wci.overflowX === false && wci.shadows === 0, '靛蓝卡片几何保持不变', wci && JSON.stringify(wci.cards.map(c => ({ id: c.id, h: c.height, cv: c.coverHeight }))));
      const caI = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(caI.relevant.length === 0, '靛蓝激活卡片文字对比度审计达标', JSON.stringify({ totalFailures: caI.total, relevant: caI.relevant }));
      await shot('31-all-cards-active-indigo.png');

      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'graphite', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="graphite" && !!document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current")', 8000);
      await sleep(200);
      const dG = await dossier();
      const tG = dG.tokens;
      const wg = await js('window.__pst.wallActiveAudit()');
      check(tG.fill === 'rgb(63, 70, 80)' && tG.onFill === 'rgb(255, 255, 255)' && dG.activeCard.cover.bg === tG.fill && wg.activeCard.borderColor === tG.fill &&
        dG.activeCard.badgeCurrent.bg === tG.onFill && dG.activeCard.badgeCurrent.color === tG.fill && dG.activeCard.on.bg === tG.onFill && dG.activeCard.on.color === tG.fill,
        '浅色石墨强调色：激活卡片封面 / 边框 = 石墨 #3F4650 + 白字，角标 / 脚注反相为白底石墨字', JSON.stringify({ fill: tG.fill, cover: dG.activeCard.cover.bg, badge: [dG.activeCard.badgeCurrent.bg, dG.activeCard.badgeCurrent.color] }));
      const contrastGraphite = {
        coverClient: contrastRatio(dG.activeCard.client.color, dG.activeCard.cover.bg),
        badge: contrastRatio(dG.activeCard.badgeCurrent.color, dG.activeCard.badgeCurrent.bg),
        bodyName: contrastRatio(dG.activeCard.name.color, dG.activeCard.box.bg),
        onChip: contrastRatio(dG.activeCard.on.color, dG.activeCard.on.bg)
      };
      check(minRatio(contrastGraphite) >= 4.5, '浅色石墨激活卡片对比度实测 ≥4.5', JSON.stringify(contrastGraphite));
      const caG = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(caG.relevant.length === 0, '石墨激活卡片文字对比度审计达标', JSON.stringify({ totalFailures: caG.total, relevant: caG.relevant }));

      /* P2-3 / P105：1100 窄窗激活超长客户名空项目 P105 —— 反相激活卡 + 客户名省略号不重叠/不挤压 */
      await fireApply({ page: 'all', wallMode: 'list', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="jade" && !document.documentElement.matches("[data-theme=\\"dark\\"]") && !!document.querySelector(".page[data-page=\\"all\\"] .wrow[data-proj=\\"P105\\"] .w-set")', 8000);
      const setP105 = await realClick('.page[data-page="all"] .wrow[data-proj="P105"] .w-set');
      const p105Active = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeRowId==="P105"&&a.activeRows===1;})()', 8000);
      await clearWallHover();
      const dRow105 = await dossier();
      const blankRow105 = dRow105 && dRow105.activeRow && dRow105.activeRow.pillBlank ? contrastRatio(dRow105.activeRow.pillBlank.color, dRow105.activeRow.pillBlank.bg) : 0;
      check(setP105.ok && p105Active && dRow105 && dRow105.activeRow.box.bg === dRow105.tokens.bg && dRow105.activeRow.box.h === 58 && dRow105.activeRow.cols === 7 &&
        dRow105.activeRow.mark.bg === dRow105.tokens.fill && dRow105.activeRow.mark.color === dRow105.tokens.onFill &&
        dRow105.activeRow.pillActive && dRow105.activeRow.pillActive.bg === dRow105.tokens.onFill && dRow105.activeRow.pillActive.color === dRow105.tokens.fill &&
        dRow105.activeRow.pillBlank && dRow105.activeRow.pillBlank.bg === dRow105.tokens.bg2 && dRow105.activeRow.pillBlank.color === dRow105.tokens.fg2 && blankRow105 >= 4.5 &&
        dRow105.activeRow.setBtn === false && dRow105.activeRow.name.weight === '700',
        '激活空项目行（P105，浅色）：墨黑板反相 + 强调色编号块 + 反相「当前激活」胶囊 + 面板次级色「空项目」胶囊（对比 ≥4.5），行高仍 58', JSON.stringify({ row: dRow105 && dRow105.activeRow && { bg: dRow105.activeRow.box.bg, h: dRow105.activeRow.box.h, pillActive: [dRow105.activeRow.pillActive && dRow105.activeRow.pillActive.bg, dRow105.activeRow.pillActive && dRow105.activeRow.pillActive.color], pillBlank: [dRow105.activeRow.pillBlank && dRow105.activeRow.pillBlank.bg, dRow105.activeRow.pillBlank && dRow105.activeRow.pillBlank.color, blankRow105] } }));
      try { win.setContentSize(1100, 900); } catch (e) {}
      await sleep(550);
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      const p105CardsReady = await waitJs('window.innerWidth===1100 && (function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCardId==="P105"&&a.activeCards===1;})()', 8000);
      await sleep(200);
      const wcL = await js('window.__pst.wallCardsAudit()');
      const waL = await js('window.__pst.wallActiveAudit()');
      const cgL = await cardGeom();
      const dL1100 = await dossier();
      const tL1100 = dL1100.tokens;
      const p105Card = wcL && wcL.cards.find(c => c.id === 'P105');
      const p105Client = cgL && cgL.client;
      const blankCard105 = dL1100 && dL1100.activeCard && dL1100.activeCard.badgeBlank ? {
        blankText: contrastRatio(dL1100.activeCard.badgeBlank.color, dL1100.activeCard.badgeBlank.bg),
        blankVsCover: contrastRatio(dL1100.activeCard.badgeBlank.bg, dL1100.activeCard.cover.bg),
        clientOnCover: contrastRatio(dL1100.activeCard.client.color, dL1100.activeCard.cover.bg),
        timeOnCover: contrastRatio(dL1100.activeCard.time.color, dL1100.activeCard.cover.bg),
        badgeOnCover: contrastRatio(dL1100.activeCard.badgeCurrent.color, dL1100.activeCard.badgeCurrent.bg)
      } : null;
      check(setP105.ok && p105Active && p105CardsReady && wcL && wcL.count === 5 && wcL.columns === 4 && wcL.cards.length === 5 && wcL.overflowX === false && wcL.shadows === 0 &&
        wcL.cards.every(c => c.height === 186 && c.coverHeight === 96 && c.width >= 244 && c.width <= 300) &&
        p105Card && p105Card.current && p105Card.badges.indexOf('空项目') >= 0 &&
        waL.activeCardId === 'P105' && waL.activeCards === 1 &&
        !!dL1100 && dL1100.activeCard.box.bg === tL1100.bg && tL1100.bg === 'rgb(22, 24, 27)' && dL1100.activeCard.cover.bg === tL1100.fill && tL1100.fill === 'rgb(15, 118, 110)' &&
        dL1100.activeCard.box.borderColor === tL1100.fill && dL1100.activeCard.num.color === tL1100.onFill && dL1100.activeCard.badgeCurrent.bg === tL1100.onFill && dL1100.activeCard.badgeCurrent.color === tL1100.fill &&
        dL1100.activeCard.badgeBlank && dL1100.activeCard.badgeBlank.bg === tL1100.blankBg && dL1100.activeCard.badgeBlank.color === tL1100.blankFg &&
        !!blankCard105 && blankCard105.blankText >= 4.5 && blankCard105.blankVsCover >= 3 && blankCard105.clientOnCover >= 4.5 && blankCard105.timeOnCover >= 4.5 && blankCard105.badgeOnCover >= 4.5 &&
        dL1100.activeCard.time.display !== 'none' && dL1100.activeCard.time.color === tL1100.onFill && dL1100.activeCard.time.w > 0 && dL1100.activeCard.metaTime && dL1100.activeCard.metaTime.display !== 'none' && dL1100.activeCard.metaTime.w > 0 &&
        cgL && cgL.cardH === 186 && cgL.cardW >= 244 && cgL.cardW <= 300 &&
        cgL.badge && cgL.badge.clip === false && cgL.badge.text === '当前激活' &&
        cgL.time && cgL.time.display !== 'none' && cgL.time.clip === false && cgL.time.w > 0 && cgL.metaTime && cgL.metaTime.visible === true && cgL.metaTime.clip === false &&
        cgL.on && cgL.on.clip === false && cgL.coverTop && cgL.coverTop.overflow === false && cgL.footOverflow === false &&
        cgL.overlap === false && cgL.badgeInside === true &&
        !!p105Client && p105Client.text.indexOf('超级长客户名称') >= 0 && p105Client.textOverflow === 'ellipsis' && p105Client.whiteSpace === 'nowrap' &&
        p105Client.overflowX === 'hidden' && p105Client.display === 'block' && p105Client.scrollW > p105Client.clientW && p105Client.clip === true &&
        p105Client.overlapBadge === false && p105Client.overlapTime === false && p105Client.overlapFoot === false && p105Client.insideCard === true &&
        p105Client.h >= 16 && p105Client.h <= 24 && p105Client.w > 0,
        '1100 窄窗激活超长客户名空项目 P105：卡片仍 5 张 4 列 / 186×96，封面整块玉青 + 墨黑板身反白 + 反相角标 / 脚注胶囊；客户名块级单行省略（ellipsis，scrollW>clientW）且不与当前激活 / 空项目角标、分组时间角标、脚注重叠或溢出，元信息时间正常；封面分组时间 / 客户名用 --dossier-on-fill',
        JSON.stringify({ set: setP105.ok, active: p105Active, cardsReady: p105CardsReady, wc: wcL && { n: wcL.count, cols: wcL.columns, overflow: wcL.overflowX }, p105Card, cg: cgL, blank: blankCard105 }));
      await shot('32-all-cards-long-client-1100.png');
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(550);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（超长客户名卡片）', await js('window.innerWidth'));

      /* 分组折叠 / 展开后激活卡反相样式保持（折叠动画由 .grp-collapse 0fr 承担，不改卡片几何） */
      await sleep(160);
      await realClick('.page[data-page="all"] .wall-group:has(.wcard.is-current) .gh-fold');
      const collapsedOk = await waitJs('(function(){var g=document.querySelector(".page[data-page=\\"all\\"] .wall-group:has(.wcard.is-current)");if(!g)return false;var c=g.querySelector(".grp-collapse");var was=g.classList.contains("is-collapsed");return was&&!!c&&c.getBoundingClientRect().height<=1;})()', 5000);
      await sleep(260);
      const dfold = await dossier();
      const foldRect = await rectOf('.page[data-page="all"] .wcard.is-current');
      check(!!collapsedOk && !!dfold && dfold.activeCards === 1 && !!dfold.activeCard && dfold.activeCard.box.bg === dfold.tokens.bg && dfold.activeCard.cover.bg === dfold.tokens.fill &&
        dfold.activeCard.name.color === dfold.tokens.fg && dfold.activeCard.badgeCurrent.bg === dfold.tokens.onFill && dfold.activeCard.on.color === dfold.tokens.fill &&
        dfold.tokens.bg === 'rgb(22, 24, 27)' && !!foldRect && foldRect.h === 186 && foldRect.w >= 244,
        '分组折叠后：激活卡仍为唯一 is-current，墨玉反相（墨黑板 / 玉青封面 / 反相胶囊）在 DOM 中保持，折叠区高度收为 0 且卡高仍 186', JSON.stringify({ collapsed: collapsedOk, activeCards: dfold && dfold.activeCards, bg: dfold && dfold.activeCard && dfold.activeCard.box.bg, cover: dfold && dfold.activeCard && dfold.activeCard.cover.bg, rect: foldRect && { w: foldRect.w, h: foldRect.h } }));
      await realClick('.page[data-page="all"] .wall-group:has(.wcard.is-current) .gh-fold');
      const expandedOk = await waitJs('(function(){var g=document.querySelector(".page[data-page=\\"all\\"] .wall-group:has(.wcard.is-current)");if(!g||g.classList.contains("is-collapsed"))return false;var c=g.querySelector(".grp-collapse");return !!c&&c.getBoundingClientRect().height>10;})()', 5000);
      await sleep(260);
      const dunfold = await dossier();
      const cgUnfold = await cardGeom();
      check(!!expandedOk && !!dunfold && dunfold.activeCards === 1 && dunfold.activeCard.box.bg === dunfold.tokens.bg && dunfold.activeCard.cover.bg === dunfold.tokens.fill &&
        dunfold.activeCard.badgeCurrent.bg === dunfold.tokens.onFill && dunfold.activeCard.on.color === dunfold.tokens.fill && dunfold.activeCard.name.color === dunfold.tokens.fg &&
        !!cgUnfold && cgUnfold.cardH === 186 && cgUnfold.on && cgUnfold.on.clip === false && cgUnfold.overlap === false && cgUnfold.metaTime && cgUnfold.metaTime.visible === true,
        '分组展开后：激活卡反相样式 / 角标 / 脚注胶囊恢复原位，几何仍 186px 且不重叠', JSON.stringify({ expanded: expandedOk, activeCards: dunfold && dunfold.activeCards, bg: dunfold && dunfold.activeCard.box.bg, cover: dunfold && dunfold.activeCard.cover.bg, cg: cgUnfold && { h: cgUnfold.cardH, clip: cgUnfold.on && cgUnfold.on.clip } }));

      /* E 留档截图：浅色石墨卡片（33）+ 浅色靛蓝列表（34，激活 P105 同时含「当前激活」+「空项目」胶囊） */
      await clearWallHover();
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'graphite', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="graphite" && !document.documentElement.matches("[data-theme=\\"dark\\"]") && !!document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current")', 8000);
      await sleep(200);
      const dGs = await dossier();
      check(dGs && dGs.activeCard && dGs.activeCard.cover.bg === 'rgb(63, 70, 80)' && dGs.activeCard.box.bg === 'rgb(22, 24, 27)' && dGs.activeCard.badgeCurrent.bg === 'rgb(255, 255, 255)' && dGs.activeCard.badgeCurrent.color === 'rgb(63, 70, 80)' &&
        dGs.activeCard.badgeBlank && dGs.activeCard.badgeBlank.bg === 'rgb(239, 239, 241)' && dGs.activeCard.box.h === 186,
        '浅色石墨卡片留档（P105 激活空项目）：石墨封面 + 墨黑板身 + 白底石墨字反相胶囊 + 浅色空项目角标', JSON.stringify(dGs && dGs.activeCard && { cover: dGs.activeCard.cover.bg, body: dGs.activeCard.box.bg, badge: [dGs.activeCard.badgeCurrent.bg, dGs.activeCard.badgeCurrent.color], blank: [dGs.activeCard.badgeBlank && dGs.activeCard.badgeBlank.bg, dGs.activeCard.badgeBlank && dGs.activeCard.badgeBlank.color] }));
      await shot('33-all-cards-active-graphite.png');

      await fireApply({ page: 'all', wallMode: 'list', ui: { theme: 'light', accent: 'indigo', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="indigo" && !document.documentElement.matches("[data-theme=\\"dark\\"]") && !!document.querySelector(".page[data-page=\\"all\\"] .wrow.is-active")', 8000);
      await sleep(200);
      const dIL = await dossier();
      const tIL = dIL.tokens;
      const contrastListIndigo = dIL && dIL.activeRow ? {
        name: contrastRatio(dIL.activeRow.name.color, dIL.activeRow.box.bg),
        client: contrastRatio(dIL.activeRow.client.color, dIL.activeRow.box.bg),
        pillActive: contrastRatio(dIL.activeRow.pillActive.color, dIL.activeRow.pillActive.bg),
        pillBlank: contrastRatio(dIL.activeRow.pillBlank.color, dIL.activeRow.pillBlank.bg),
        mark: contrastRatio(dIL.activeRow.mark.color, dIL.activeRow.mark.bg)
      } : null;
      check(dIL && tIL.fill === 'rgb(37, 87, 214)' && dIL.activeRow.box.bg === tIL.bg && dIL.activeRow.box.h === 58 &&
        dIL.activeRow.mark.bg === tIL.fill && dIL.activeRow.mark.color === tIL.onFill &&
        dIL.activeRow.pillActive.bg === tIL.onFill && dIL.activeRow.pillActive.color === tIL.fill &&
        dIL.activeRow.pillBlank.bg === tIL.bg2 && dIL.activeRow.pillBlank.color === tIL.fg2 &&
        !!contrastListIndigo && minRatio(contrastListIndigo) >= 4.5 && dIL.activeRow.name.weight === '700' && dIL.activeRow.id.weight === '700' && dIL.activeRow.setBtn === false,
        '浅色靛蓝列表激活行（P105 空项目）：编号块 = 靛蓝 #2557D6 + 白图案，胶囊白底靛蓝字 / 空项目面板次级色，行高 58，关键对比度 ≥4.5', JSON.stringify({ tokens: { fill: tIL.fill, onFill: tIL.onFill, bg: tIL.bg, bg2: tIL.bg2 }, contrasts: contrastListIndigo }));
      await shot('34-all-list-active-indigo.png');

      /* 深色 + 非玉青强调色（深色靛蓝 / 深色石墨）：亮封面 + 纸面板，深字对比度实测 */
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'dark', accent: 'indigo', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-theme")==="dark" && document.documentElement.getAttribute("data-accent")==="indigo" && !!document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current")', 8000);
      await sleep(160);
      const dDI = await dossier();
      const tDI = dDI.tokens;
      const contrastDarkIndigo = {
        coverClient: contrastRatio(dDI.activeCard.client.color, dDI.activeCard.cover.bg),
        coverNum: contrastRatio(dDI.activeCard.num.color, dDI.activeCard.cover.bg),
        coverTime: contrastRatio(dDI.activeCard.time.color, dDI.activeCard.cover.bg),
        badge: contrastRatio(dDI.activeCard.badgeCurrent.color, dDI.activeCard.badgeCurrent.bg),
        bodyName: contrastRatio(dDI.activeCard.name.color, dDI.activeCard.box.bg),
        footOk: contrastRatio(dDI.activeCard.stOk.color, dDI.activeCard.box.bg),
        onChip: contrastRatio(dDI.activeCard.on.color, dDI.activeCard.on.bg)
      };
      check(tDI.fill === 'rgb(79, 123, 232)' && tDI.onFill === 'rgb(9, 18, 43)' && tDI.bg === 'rgb(236, 237, 239)' && tDI.fg === 'rgb(20, 20, 22)' &&
        dDI.activeCard.cover.bg === tDI.fill && dDI.activeCard.box.bg === tDI.bg && dDI.activeCard.badgeCurrent.bg === tDI.onFill && dDI.activeCard.badgeCurrent.color === tDI.fill &&
        dDI.activeCard.on.bg === tDI.onFill && dDI.activeCard.on.color === tDI.fill && minRatio(contrastDarkIndigo) >= 4.5,
        '深色靛蓝反相：封面亮靛蓝 #4F7BE8 + 深字 #09122B、纸面板身反相胶囊深底靛蓝字，关键对比度全部 ≥4.5', JSON.stringify({ fill: tDI.fill, onFill: tDI.onFill, ratios: contrastDarkIndigo }));

      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'dark', accent: 'graphite', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-theme")==="dark" && document.documentElement.getAttribute("data-accent")==="graphite" && !!document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current")', 8000);
      await sleep(160);
      const dDG = await dossier();
      const tDG = dDG.tokens;
      const contrastDarkGraphite = {
        coverClient: contrastRatio(dDG.activeCard.client.color, dDG.activeCard.cover.bg),
        coverNum: contrastRatio(dDG.activeCard.num.color, dDG.activeCard.cover.bg),
        badge: contrastRatio(dDG.activeCard.badgeCurrent.color, dDG.activeCard.badgeCurrent.bg),
        bodyName: contrastRatio(dDG.activeCard.name.color, dDG.activeCard.box.bg),
        footOk: contrastRatio(dDG.activeCard.stOk.color, dDG.activeCard.box.bg),
        onChip: contrastRatio(dDG.activeCard.on.color, dDG.activeCard.on.bg)
      };
      check(tDG.fill === 'rgb(90, 98, 109)' && tDG.onFill === 'rgb(255, 255, 255)' && tDG.bg === 'rgb(236, 237, 239)' &&
        dDG.activeCard.cover.bg === tDG.fill && dDG.activeCard.box.bg === tDG.bg && dDG.activeCard.badgeCurrent.bg === tDG.onFill && dDG.activeCard.badgeCurrent.color === tDG.fill &&
        dDG.activeCard.on.bg === tDG.onFill && dDG.activeCard.on.color === tDG.fill && minRatio(contrastDarkGraphite) >= 4.5,
        '深色石墨反相：封面石墨 #5A626D + 白字、纸面板身 + 白底石墨字反相胶囊，关键对比度全部 ≥4.5', JSON.stringify({ fill: tDG.fill, onFill: tDG.onFill, ratios: contrastDarkGraphite }));

      /* ============================================================
         P3：激活卡空项目 / 缺目录角标对比度（6 主题×强调色）
            - 空项目角标（P104 空项目卡片）与缺目录角标（临时把 P103 一个标准顶层目录改名隐藏，
              触发 dirsMissing=1）在激活卡上：底色对封面 ≥3:1、文字对底色 ≥4.5:1；
              深色石墨专项用浅角标底 + 深字，其余 5 组合保持原令牌；
            - 非激活卡片角标不受专项覆盖影响；临时目录在 finally 中还原并重扫。
         ============================================================ */
      const p3Combos = [
        { theme: 'light', accent: 'jade' },
        { theme: 'light', accent: 'indigo' },
        { theme: 'light', accent: 'graphite' },
        { theme: 'dark', accent: 'jade' },
        { theme: 'dark', accent: 'indigo' },
        { theme: 'dark', accent: 'graphite' }
      ];
      const p3Expect = {
        light: { blankBg: 'rgb(239, 239, 241)', blankFg: 'rgb(47, 50, 56)', missBg: 'rgb(251, 233, 231)', missFg: 'rgb(179, 38, 30)' },
        dark: { blankBg: 'rgb(34, 37, 42)', blankFg: 'rgb(221, 224, 228)', missBg: 'rgb(58, 30, 28)', missFg: 'rgb(255, 138, 128)' },
        darkGraphite: { blankBg: 'rgb(239, 239, 241)', blankFg: 'rgb(47, 50, 56)', missBg: 'rgb(251, 233, 231)', missFg: 'rgb(179, 38, 30)' }
      };
      const p3ExpectedOf = c => c.theme === 'light' ? p3Expect.light : (c.accent === 'graphite' ? p3Expect.darkGraphite : p3Expect.dark);
      const p3BadgeOf = (d, key) => {
        const ac = d && d.activeCard;
        const b = ac && ac[key];
        if (!ac || !ac.cover || !b) return null;
        return {
          bg: b.bg, fg: b.color, cover: ac.cover.bg,
          bgVsCover: contrastRatio(b.bg, ac.cover.bg),
          fgVsBg: contrastRatio(b.color, b.bg)
        };
      };
      const p3BadgeGeom = sel => js(`(function(){
        var c=document.querySelector('.page[data-page="all"] .wcard.is-current');if(!c)return null;
        var b=c.querySelector(${JSON.stringify(sel)});if(!b)return null;
        var br=b.getBoundingClientRect(),cr=c.getBoundingClientRect(),top=c.querySelector('.wcard-cover-top');
        var tr=top?top.getBoundingClientRect():null;
        var cur=c.querySelector('.wcard-badge.current'),curR=cur?cur.getBoundingClientRect():null;
        var time=c.querySelector('.wcard-time'),tmR=time?time.getBoundingClientRect():null;
        var client=c.querySelector('.wcard-client'),clR=client?client.getBoundingClientRect():null;
        var ov=function(a,z){return !!(a&&z&&a.right>z.left+0.5&&a.left<z.right-0.5&&a.bottom>z.top+0.5&&a.top<z.bottom-0.5);};
        var cs=getComputedStyle(b);
        return {text:b.textContent.replace(/\\s+/g,' ').trim(),w:Math.round(br.width),h:Math.round(br.height),bg:cs.backgroundColor,fg:cs.color,
          clip:b.scrollWidth>b.clientWidth+1,inside:br.left>=cr.left-1&&br.right<=cr.right+1&&br.top>=cr.top-1&&br.bottom<=cr.bottom+1,
          insideTop:!!tr&&br.top>=tr.top-1&&br.bottom<=tr.bottom+1,topOverflow:!!top&&top.scrollWidth>top.clientWidth+1,
          overlapCurrent:ov(curR,br),overlapTime:ov(tmR,br),overlapClient:ov(clR,br)};
      })()`);

      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      const p3To104 = await realClick('.page[data-page="all"] .wcard[data-proj="P104"] .wcard-set');
      const p3BlankActive = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCardId==="P104"&&a.activeCards===1;})()', 8000);
      const p3SetupOk = p3To104.ok && p3BlankActive;
      const p3BlankRows = [];
      for (const c of p3Combos) {
        await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: c.theme, accent: c.accent, navLayout: 'top' } });
        const ready = await waitJs('document.documentElement.getAttribute("data-theme")===' + JSON.stringify(c.theme) +
          ' && document.documentElement.getAttribute("data-accent")===' + JSON.stringify(c.accent) +
          ' && (function(){var cc=document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current");var d=window.__pst.dossierAudit();return !!cc&&cc.dataset.proj==="P104"&&!!d&&d.activeCards===1&&!!d.activeCard&&!!d.activeCard.badgeBlank&&!!d.activeCard.cover;})()', 8000);
        const d = await dossier();
        const b = p3BadgeOf(d, 'badgeBlank');
        const exp = p3ExpectedOf(c);
        const row = { theme: c.theme, accent: c.accent, ready, badge: b, tokens: d && d.tokens && { blankBg: d.tokens.blankBg, blankFg: d.tokens.blankFg } };
        p3BlankRows.push(row);
        check(p3SetupOk && !!ready && !!b && b.bg === exp.blankBg && b.fg === exp.blankFg && b.bgVsCover >= 3 && b.fgVsBg >= 4.5,
          'P3 激活空项目卡角标对比度（' + c.theme + '/' + c.accent + '）：令牌符合预期，底色对封面 ≥3:1、文字对底色 ≥4.5:1',
          JSON.stringify(row));
      }
      const p3BlankGeom = await p3BadgeGeom('.wcard-badge.blank');
      const cgBlankP3 = await cardGeom();
      check(p3SetupOk && !!p3BlankGeom && p3BlankGeom.text === '空项目' && p3BlankGeom.clip === false && p3BlankGeom.inside === true &&
        p3BlankGeom.insideTop === true && p3BlankGeom.topOverflow === false && p3BlankGeom.overlapCurrent === false &&
        p3BlankGeom.overlapTime === false && p3BlankGeom.overlapClient === false && p3BlankGeom.h >= 18 && p3BlankGeom.h <= 22 &&
        !!cgBlankP3 && cgBlankP3.cardH === 186 && cgBlankP3.badge && cgBlankP3.badge.clip === false &&
        cgBlankP3.on && cgBlankP3.on.clip === false && cgBlankP3.overlap === false && cgBlankP3.coverTop && cgBlankP3.coverTop.overflow === false &&
        cgBlankP3.client && cgBlankP3.client.clip === false && cgBlankP3.time && cgBlankP3.time.clip === false,
        'P3 深色石墨激活空项目卡片：当前激活 / 空项目 / 分组时间角标与客户名并排不裁切不重叠，几何仍 186px / 96px 封面',
        JSON.stringify({ badge: p3BlankGeom, cg: cgBlankP3 }));
      await clearWallHover();
      await shot('35-all-cards-active-empty-dark-graphite.png');

      /* 缺目录角标：临时隐藏 P103 的标准顶层目录（rename 可完整还原），重扫后 P103 出现「缺 1 个目录」 */
      const p3Paths = await js('(function(){var m={};window.__pst.stateProjects().forEach(function(p){m[p.id]=p.path;});return m;})()');
      const p3MissDir = p3Paths && p3Paths.P103 ? path.join(p3Paths.P103, '08_DOC资料文档') : '';
      const p3MissTmp = p3MissDir + '__p3_missing';
      let p3Renamed = false;
      let p3Restored = false;
      let p3To103 = { ok: false };
      let p3MissActive = false;
      const p3MissRows = [];
      try {
        if (p3MissDir && fs.existsSync(p3MissDir)) {
          fs.renameSync(p3MissDir, p3MissTmp);
          p3Renamed = true;
        }
        await js('window.__pst.reloadState()');
        await sleep(320);
        await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
        const missCardReady = await waitJs('(function(){var c=document.querySelector(".page[data-page=\\"all\\"] .wcard[data-proj=\\"P103\\"]");return !!c&&!c.classList.contains("is-current")&&!!c.querySelector(".wcard-badge.miss");})()', 8000);
        const nonActiveMiss = await js('(function(){var c=document.querySelector(".page[data-page=\\"all\\"] .wcard[data-proj=\\"P103\\"]");if(!c||c.classList.contains("is-current"))return null;var b=c.querySelector(".wcard-badge.miss");if(!b)return null;var cs=getComputedStyle(b);return {text:b.textContent.replace(/\\s+/g," ").trim(),bg:cs.backgroundColor,fg:cs.color};})()');
        const redBgL = await tokenColor('--red-bg');
        const redL = await tokenColor('--red');
        check(p3Renamed && !!missCardReady && !!nonActiveMiss && nonActiveMiss.text.indexOf('缺 1 个目录') >= 0 &&
          nonActiveMiss.bg === redBgL && nonActiveMiss.fg === redL,
          'P3 非激活卡缺目录角标保持 --red-bg / --red（不受激活卡专项令牌影响；临时 fixture 隐藏 P103 一个标准目录）',
          JSON.stringify({ renamed: p3Renamed, missCardReady, nonActiveMiss, redBgL, redL }));

        p3To103 = await realClick('.page[data-page="all"] .wcard[data-proj="P103"] .wcard-set');
        p3MissActive = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCardId==="P103"&&a.activeCards===1;})()', 8000);
        for (const c of p3Combos) {
          await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: c.theme, accent: c.accent, navLayout: 'top' } });
          const ready = await waitJs('document.documentElement.getAttribute("data-theme")===' + JSON.stringify(c.theme) +
            ' && document.documentElement.getAttribute("data-accent")===' + JSON.stringify(c.accent) +
            ' && (function(){var cc=document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current");var d=window.__pst.dossierAudit();return !!cc&&cc.dataset.proj==="P103"&&!!d&&d.activeCards===1&&!!d.activeCard&&!!d.activeCard.badgeMiss&&!!d.activeCard.cover;})()', 8000);
          const d = await dossier();
          const b = p3BadgeOf(d, 'badgeMiss');
          const exp = p3ExpectedOf(c);
          const row = { theme: c.theme, accent: c.accent, ready, badge: b, tokens: d && d.tokens && { missBg: d.tokens.missBg, missFg: d.tokens.missFg } };
          p3MissRows.push(row);
          check(p3To103.ok && p3MissActive && !!ready && !!b && b.bg === exp.missBg && b.fg === exp.missFg && b.bgVsCover >= 3 && b.fgVsBg >= 4.5,
            'P3 激活缺目录卡角标对比度（' + c.theme + '/' + c.accent + '）：令牌符合预期，底色对封面 ≥3:1、文字对底色 ≥4.5:1',
            JSON.stringify(row));
        }
        /* 循环结束时停在 dark/graphite：几何 + 非激活空项目角标不受专项覆盖 + 留档截图 */
        const p3MissGeom = await p3BadgeGeom('.wcard-badge.miss');
        const plainBlankDG = await js('(function(){var c=document.querySelector(".page[data-page=\\"all\\"] .wcard[data-proj=\\"P104\\"]");if(!c||c.classList.contains("is-current"))return null;var b=c.querySelector(".wcard-badge.blank");if(!b)return null;var cs=getComputedStyle(b);return {bg:cs.backgroundColor,fg:cs.color};})()');
        const sunkenDG = await tokenColor('--sunken');
        const steelDG = await tokenColor('--steel');
        check(p3To103.ok && p3MissActive && !!p3MissGeom && p3MissGeom.text.indexOf('缺 1 个目录') >= 0 && p3MissGeom.clip === false &&
          p3MissGeom.inside === true && p3MissGeom.insideTop === true && p3MissGeom.topOverflow === false &&
          p3MissGeom.overlapCurrent === false && p3MissGeom.overlapTime === false && p3MissGeom.overlapClient === false &&
          p3MissGeom.h >= 18 && p3MissGeom.h <= 22,
          'P3 深色石墨激活缺目录卡片：当前激活 / 缺目录 / 分组时间角标与客户名并排不裁切不重叠，角标高 19px', JSON.stringify(p3MissGeom));
        check(!!plainBlankDG && plainBlankDG.bg === sunkenDG && plainBlankDG.fg === steelDG,
          'P3 深色石墨非激活空项目角标仍用 --sunken / --steel（激活卡专项浅角标底不外溢）', JSON.stringify({ plainBlankDG, sunkenDG, steelDG }));
        await clearWallHover();
        await shot('36-all-cards-active-miss-dark-graphite.png');
      } finally {
        if (p3Renamed) {
          try { if (fs.existsSync(p3MissTmp)) fs.renameSync(p3MissTmp, p3MissDir); } catch (e) {}
        }
        p3Restored = !!p3MissDir && fs.existsSync(p3MissDir) && !fs.existsSync(p3MissTmp);
        try {
          await js('window.__pst.reloadState()');
          await sleep(320);
          await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
        } catch (e) {}
      }
      const p3MissGone = await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current") && !document.querySelector(".page[data-page=\\"all\\"] .wcard-badge.miss")', 8000);
      check(p3Renamed && p3Restored && !!p3MissGone,
        'P3 临时隐藏的 P103 标准目录已还原并重扫（缺目录角标消失）', JSON.stringify({ rows: p3MissRows.length, renamed: p3Renamed, restored: p3Restored, missGone: p3MissGone }));

      /* 空状态 / 搜索无结果不回归：全部项目搜索无匹配 → 空状态；清空后恢复反相激活行 */
      await fireApply({ page: 'all', wallMode: 'list', query: '不存在的项目关键词zzz', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .empty-state")', 6000);
      const wallEmpty = await js('(function(){var es=document.querySelector(".page[data-page=\\"all\\"] .empty-state");if(!es)return null;var s=document.querySelector(".page[data-page=\\"all\\"] .scroll");return {title:(es.querySelector(".empty-title")||{}).textContent.trim()||"",newBtn:!!es.querySelector("[data-act=\\"new-project\\"]"),rows:document.querySelectorAll(".page[data-page=\\"all\\"] .wrow").length,activeRows:document.querySelectorAll(".page[data-page=\\"all\\"] .wrow.is-active").length,overflowX:s?s.scrollWidth>s.clientWidth+2:null};})()');
      check(!!wallEmpty && wallEmpty.title === '没有项目' && wallEmpty.newBtn === true && wallEmpty.rows === 0 && wallEmpty.activeRows === 0 && wallEmpty.overflowX === false,
        '全部项目搜索无结果：空状态「没有项目」+ 新建项目入口正常，无激活行 / 无横向溢出', JSON.stringify(wallEmpty));
      await fireApply({ page: 'all', wallMode: 'list', query: '', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      const restored = await waitJs('(function(){var d=window.__pst.dossierAudit();return !!d&&d.activeRows===1&&d.activeCard===null&&d.activeRow&&d.activeRow.box.bg===d.tokens.bg&&d.tokens.bg==="rgb(22, 24, 27)"&&d.activeRow.pillActive.bg===d.tokens.onFill;})()', 6000);
      check(!!restored, '清空搜索后恢复列表：激活行仍为唯一 is-active 且墨玉反相（墨黑板 + 反相胶囊）完整', JSON.stringify({ restored }));

      /* ============================================================
         5) 点击交互修正（RC30 Phase A）真实鼠标/键盘回归：
            - 普通点击行 / 卡片非按钮区域（标题、编号、封面、元信息、空白、卡片箭头）只进入详情查看；
              不切换当前激活、不写 config、不弹「已设为当前项目」toast；
            - 行 / 卡片内嵌套控件不冒泡误触发行级 data-proj；
            - 显式「设为当前项目」按钮（鼠标 + 键盘 Space）才切换当前激活并持久化；
            - 当前激活项只显示「当前激活」状态，不提供可重复点击的切换按钮。
         ============================================================ */
      await js(`window.api.setActiveProject(${JSON.stringify(p101.path)})`);
      await js('window.__pst.reloadState()');
      await sleep(300);
      await fireApply({ page: 'all', wallMode: 'list', query: '', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs(`window.__pst.pageName()==='all' && !!document.querySelector('.page[data-page="all"] .wrow.is-active') && document.querySelectorAll('.page[data-page="all"] .wrow').length===5`, 8000);
      const clickBase = await wallState();
      check(clickBase.listMode && clickBase.activeRows === 1 && clickBase.activeRow.id === 'P101' && clickBase.activeId === 'P101' &&
        samePathQ((ctx.readConfig() || {}).lastProjectPath, p101.path),
        '点击交互基线（列表）：P101 为当前激活（唯一 is-active），config.lastProjectPath 指向 P101', JSON.stringify(clickBase));

      const listBtnAudit = await js(`(function(){
        var page=document.querySelector('.page[data-page="all"]');
        var b=page.querySelector('.wrow[data-proj="P102"] .w-set');
        var act=page.querySelector('.wrow.is-active');
        return {
          btn: b?{tag:b.tagName,text:b.textContent.trim(),aria:b.getAttribute('aria-label')||'',title:b.title||'',disabled:!!b.disabled,tabIndex:b.tabIndex,type:b.type}:null,
          activeId: act?act.dataset.proj:'',
          activeSetBtn: !!(act&&act.querySelector('[data-act="set-active"]')),
          activePill: act&&act.querySelector('.pill.active')?act.querySelector('.pill.active').textContent.trim():'',
          nonActiveButtons: page.querySelectorAll('.wrow [data-act="set-active"]').length
        };
      })()`);
      check(!!listBtnAudit.btn && listBtnAudit.btn.tag === 'BUTTON' && listBtnAudit.btn.text === '设为当前项目' && listBtnAudit.btn.type === 'button' &&
        !listBtnAudit.btn.disabled && listBtnAudit.btn.tabIndex >= 0 &&
        listBtnAudit.btn.aria.indexOf('产品宣传片') >= 0 && listBtnAudit.btn.title.indexOf('产品宣传片') >= 0 &&
        listBtnAudit.activeId === 'P101' && listBtnAudit.activeSetBtn === false && listBtnAudit.activePill.indexOf('当前激活') >= 0 &&
        listBtnAudit.nonActiveButtons === 4,
        '列表显式按钮：4 个非激活行各有一个原生 button「设为当前项目」（可 Tab 聚焦、type=button、aria-label/title 含项目名）；当前激活行只显示「当前激活」且无重复切换按钮',
        JSON.stringify(listBtnAudit));

      const backToAll = async wallMode => {
        await fireApply({ page: 'all', wallMode, query: '', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
        await waitJs(`window.__pst.pageName()==='all' && !!document.querySelector('.page[data-page="all"]') && ` +
          (wallMode === 'list'
            ? `document.querySelectorAll('.page[data-page="all"] .wrow').length===5`
            : `document.querySelectorAll('.page[data-page="all"] .wcard').length===5`), 8000);
        await sleep(140);
      };

      const ordinaryClickViewOnly = async opts => {
        const { mode, sel, pid, pname, area, activeId, activePath, click } = opts;
        await clearToasts();
        const cfgBefore = cfgSnap();
        const clicked = await (click || realClick)(sel);
        const ready = await waitJs(`window.__pst.pageName()==='detail' && window.__pst.detailReady()`, 8000);
        const head = await detailHeadInfo();
        const act = await activeProjectId();
        const cfgAfter = cfgSnap();
        const toast = await toastText();
        const cfgNow = ctx.readConfig() || {};
        const isActiveTarget = pid === activeId;
        const pass = clicked.ok && ready && head.page === 'detail' && head.name === pname && act === activeId &&
          samePathQ(cfgNow.lastProjectPath, activePath) && cfgUnchanged(cfgBefore, cfgAfter) &&
          toast.indexOf('已设为当前项目') < 0 &&
          (isActiveTarget
            ? (head.cur === true && head.headerActive.indexOf('当前激活') >= 0 && head.btn === null)
            : (head.cur === false && !!head.btn && head.btn.text === '设为当前项目' && head.btn.aria.indexOf(pname) >= 0));
        check(pass,
          mode + '普通点击' + area + '：仅进入「' + pname + '」详情查看；当前激活保持 ' + activeId + '、config 未写入/未变化、无「已设为当前项目」toast；详情页头' +
            (isActiveTarget ? '显示 disabled「当前激活」状态' : '提供显式「设为当前项目」按钮'),
          JSON.stringify({ click: clicked, ready, head, active: act, cfgLast: cfgNow.lastProjectPath, toast, cfgSame: cfgUnchanged(cfgBefore, cfgAfter) }));
        return pass;
      };

      /* 列表：非激活项目标题 / 编号 / 行尾箭头（非按钮）点击 → 只查看，不激活 */
      await ordinaryClickViewOnly({ mode: '列表', sel: '.page[data-page="all"] .wrow[data-proj="P102"] .w-name', pid: 'P102', pname: '产品宣传片', area: '非激活行标题', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('list');
      await ordinaryClickViewOnly({ mode: '列表', sel: '.page[data-page="all"] .wrow[data-proj="P103"] .w-id', pid: 'P103', pname: '发布会', area: '非激活行编号/标识', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('list');
      await ordinaryClickViewOnly({ mode: '列表', sel: '.page[data-page="all"] .wrow[data-proj="P104"] .w-op', pid: 'P104', pname: '空项目', area: '非激活行行尾箭头', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('list');
      /* 列表：从已激活项目本身出发点击（点已激活行）→ 仍只查看，不重复激活/不写盘/无 toast */
      await ordinaryClickViewOnly({ mode: '列表', sel: '.page[data-page="all"] .wrow[data-proj="P101"] .w-name', pid: 'P101', pname: '多工程压力片', area: '已激活行标题', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('list');

      /* 列表：显式「设为当前项目」按钮（鼠标）切换并持久化 */
      await clearToasts();
      const listSetClick = await realClick('.page[data-page="all"] .wrow[data-proj="P102"] .w-set');
      const listSetSwitched = await waitJs(`(function(){
        var a=window.__pst.stateActive();
        var r=document.querySelector('.page[data-page="all"] .wrow.is-active');
        return !!a && a.id==='P102' && !!r && r.dataset.proj==='P102' && !!document.querySelector('.page[data-page="all"] .wrow[data-proj="P101"] .w-set');
      })()`, 8000);
      await sleep(160);
      const listAfterSet = await wallState();
      const listCfgAfterSet = ctx.readConfig() || {};
      const listToastAfterSet = await toastText();
      const listSwapped = await js(`(function(){
        var p101=document.querySelector('.page[data-page="all"] .wrow[data-proj="P101"]');
        var b101=p101?p101.querySelector('.w-set'):null;
        var p102=document.querySelector('.page[data-page="all"] .wrow[data-proj="P102"]');
        return {
          b101: b101?{text:b101.textContent.trim(),aria:b101.getAttribute('aria-label')||''}:null,
          p102SetBtn: !!(p102&&p102.querySelector('[data-act="set-active"]')),
          p102Pill: p102&&p102.querySelector('.pill.active')?p102.querySelector('.pill.active').textContent.trim():''
        };
      })()`);
      check(listSetClick.ok && listSetSwitched && listAfterSet.page === 'all' && listAfterSet.listMode && listAfterSet.activeRows === 1 &&
        listAfterSet.activeRow.id === 'P102' && listAfterSet.activeId === 'P102' && listAfterSet.activeRow.pill.indexOf('当前激活') >= 0 &&
        listAfterSet.activeRow.setBtn === false && samePathQ(listCfgAfterSet.lastProjectPath, p102.path) &&
        listSwapped.b101 && listSwapped.b101.text === '设为当前项目' && listSwapped.b101.aria.indexOf('多工程压力片') >= 0 &&
        !listSwapped.p102SetBtn && listSwapped.p102Pill.indexOf('当前激活') >= 0 &&
        listToastAfterSet.indexOf('已设为当前项目') >= 0 && listToastAfterSet.indexOf('P102') >= 0 && listToastAfterSet.indexOf('产品宣传片') >= 0,
        '列表点击显式「设为当前项目」（P102）：当前激活切换到 P102（唯一 is-active 标记移动）、config.lastProjectPath 持久化为 P102、页面停留在全部项目并提示「已设为当前项目：P102 产品宣传片」；旧激活 P101 恢复为可点「设为当前项目」',
        JSON.stringify({ click: listSetClick, switched: listSetSwitched, state: listAfterSet, cfgLast: listCfgAfterSet.lastProjectPath, toast: listToastAfterSet, swapped: listSwapped }));

      /* 列表：显式按钮键盘可达（Space）：聚焦 P101 行原生按钮按 Space → 切回 P101 并写盘 */
      await clearToasts();
      const listKeySet = await realKeyActivate('.page[data-page="all"] .wrow[data-proj="P101"] .w-set', 'Space');
      const listKeyReady = await waitJs(`(function(){
        var a=window.__pst.stateActive();
        var r=document.querySelector('.page[data-page="all"] .wrow.is-active');
        return !!a && a.id==='P101' && !!r && r.dataset.proj==='P101';
      })()`, 8000);
      await sleep(180);
      const listKeyState = await wallState();
      const listCfgAfterKey = ctx.readConfig() || {};
      const listKeyToast = await toastText();
      check(listKeySet.ok && listKeySet.focusOk && listKeyReady && listKeyState.page === 'all' && listKeyState.listMode && listKeyState.activeRows === 1 &&
        listKeyState.activeRow.id === 'P101' && listKeyState.activeId === 'P101' && listKeyState.activeRow.setBtn === false &&
        samePathQ(listCfgAfterKey.lastProjectPath, p101.path) &&
        listKeyToast.indexOf('已设为当前项目') >= 0 && listKeyToast.indexOf('P101') >= 0,
        '列表「设为当前项目」按钮键盘可达：真实聚焦 P101 行按钮按 Space 即切回 P101、唯一 is-active 标记移动、config.lastProjectPath 持久化 P101、toast 确认',
        JSON.stringify({ key: listKeySet, ready: listKeyReady, state: listKeyState, cfgLast: listCfgAfterKey.lastProjectPath, toast: listKeyToast }));

      /* 列表：嵌套按钮（模拟标记 / 打开文件夹等非 set-active 控件）不冒泡触发行级跳转或激活 */
      const injectListBtn = await js(`(function(){
        var row=document.querySelector('.page[data-page="all"] .wrow[data-proj="P103"]');
        if(!row) return false;
        var host=row.querySelector('.w-name')||row;
        var b=document.createElement('button');
        b.type='button'; b.className='qa-nested-act'; b.dataset.act='noop'; b.textContent='标记';
        b.style.cssText='display:inline-flex;align-items:center;height:18px;margin-left:4px;padding:0 5px;font-size:10px';
        host.appendChild(b);
        return true;
      })()`);
      await clearToasts();
      const nestedListCfgBefore = cfgSnap();
      const nestedListClick = await clickVisible('.page[data-page="all"] .wrow[data-proj="P103"] .qa-nested-act');
      await sleep(320);
      const nestedListAfter = await wallState();
      const nestedListCfgAfter = cfgSnap();
      const nestedListToast = await toastText();
      const nestedListStill = await js(`!!document.querySelector('.page[data-page="all"] .wrow[data-proj="P103"] .qa-nested-act')`);
      check(injectListBtn && nestedListClick.ok && nestedListAfter.page === 'all' && nestedListAfter.listMode &&
        nestedListAfter.activeId === 'P101' && nestedListAfter.activeRows === 1 && nestedListAfter.activeRow.id === 'P101' && nestedListStill &&
        samePathQ((ctx.readConfig() || {}).lastProjectPath, p101.path) && cfgUnchanged(nestedListCfgBefore, nestedListCfgAfter) &&
        nestedListToast.indexOf('已设为当前项目') < 0,
        '列表行内嵌套按钮（模拟标记按钮，data-act≠set-active）点击：不冒泡到行级 data-proj，不进入详情、不切换当前激活（仍 P101）、不写 config、无 toast',
        JSON.stringify({ inject: injectListBtn, click: nestedListClick, state: nestedListAfter, cfgSame: cfgUnchanged(nestedListCfgBefore, nestedListCfgAfter), toast: nestedListToast }));
      await js(`(function(){var b=document.querySelector('.qa-nested-act');if(b)b.remove();return true;})()`);

      /* 卡片模式：真实点击工具栏「卡片」切换（保留当前激活 P101） */
      const toCardsClick = await realClick('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="cards"]');
      const toCardsReady = await waitJs(`(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCardId==='P101'&&a.activeCards===1;})()`, 8000);
      await sleep(180);
      const cardBase = await wallState();
      const cardBtnAudit = await js(`(function(){
        var page=document.querySelector('.page[data-page="all"]');
        var c=page.querySelector('.wcard[data-proj="P102"]');
        var b=c?c.querySelector('.wcard-set'):null;
        var act=page.querySelector('.wcard.is-current');
        return {
          btn: b?{tag:b.tagName,text:b.textContent.trim(),aria:b.getAttribute('aria-label')||'',title:b.title||'',disabled:!!b.disabled,tabIndex:b.tabIndex,type:b.type}:null,
          activeId: act?act.dataset.proj:'',
          activeSetBtn: !!(act&&act.querySelector('[data-act="set-active"]')),
          activeOn: act&&act.querySelector('.wcard-on')?act.querySelector('.wcard-on').textContent.trim():'',
          activeBadge: act&&act.querySelector('.wcard-badge.current')?act.querySelector('.wcard-badge.current').textContent.trim():'',
          nonActiveButtons: page.querySelectorAll('.wcard [data-act="set-active"]').length
        };
      })()`);
      check(toCardsClick.ok && toCardsReady && cardBase.cardsMode && cardBase.activeCards === 1 && cardBase.activeCard.id === 'P101' && cardBase.activeId === 'P101' &&
        samePathQ((ctx.readConfig() || {}).lastProjectPath, p101.path),
        '卡片模式基线：切换工具栏到卡片后当前激活仍为 P101（唯一 is-current），config 仍指向 P101',
        JSON.stringify({ click: toCardsClick, ready: toCardsReady, state: cardBase }));
      check(!!cardBtnAudit.btn && cardBtnAudit.btn.tag === 'BUTTON' && cardBtnAudit.btn.text === '设为当前项目' && cardBtnAudit.btn.type === 'button' &&
        !cardBtnAudit.btn.disabled && cardBtnAudit.btn.tabIndex >= 0 &&
        cardBtnAudit.btn.aria.indexOf('产品宣传片') >= 0 && cardBtnAudit.btn.title.indexOf('产品宣传片') >= 0 &&
        cardBtnAudit.activeId === 'P101' && cardBtnAudit.activeSetBtn === false &&
        cardBtnAudit.activeOn.indexOf('当前激活') >= 0 && cardBtnAudit.activeBadge.indexOf('当前激活') >= 0 &&
        cardBtnAudit.nonActiveButtons === 4,
        '卡片显式按钮：4 张非激活卡片各有一个原生 button「设为当前项目」（可 Tab 聚焦、aria-label/title 含项目名）；当前激活卡片显示「当前激活」徽标/页脚，无重复切换按钮',
        JSON.stringify(cardBtnAudit));

      /* 卡片：非激活 / 激活卡片非按钮区域（封面、标题、元信息）点击 → 只查看，不激活 */
      await ordinaryClickViewOnly({ mode: '卡片', sel: '.page[data-page="all"] .wcard[data-proj="P102"] .wcard-cover', pid: 'P102', pname: '产品宣传片', area: '非激活卡封面', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('cards');
      await ordinaryClickViewOnly({ mode: '卡片', sel: '.page[data-page="all"] .wcard[data-proj="P103"] .wcard-name', pid: 'P103', pname: '发布会', area: '非激活卡标题', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('cards');
      await ordinaryClickViewOnly({ mode: '卡片', sel: '.page[data-page="all"] .wcard[data-proj="P104"] .wcard-meta', pid: 'P104', pname: '空项目', area: '非激活卡元信息/空白', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('cards');
      await ordinaryClickViewOnly({ mode: '卡片', sel: '.page[data-page="all"] .wcard[data-proj="P101"] .wcard-cover', pid: 'P101', pname: '多工程压力片', area: '已激活卡封面', activeId: 'P101', activePath: p101.path, click: clickVisible });
      await backToAll('cards');

      /* 卡片：显式「设为当前项目」按钮（鼠标）切换并持久化 */
      await clearToasts();
      const cardSetClick = await clickVisible('.page[data-page="all"] .wcard[data-proj="P102"] .wcard-set');
      const cardSetSwitched = await waitJs(`(function(){
        var a=window.__pst.stateActive();
        var c=document.querySelector('.page[data-page="all"] .wcard.is-current');
        return !!a && a.id==='P102' && !!c && c.dataset.proj==='P102' && !!document.querySelector('.page[data-page="all"] .wcard[data-proj="P101"] .wcard-set');
      })()`, 8000);
      await sleep(160);
      const cardAfterSet = await wallState();
      const cardCfgAfterSet = ctx.readConfig() || {};
      const cardToastAfterSet = await toastText();
      const cardSwapped = await js(`(function(){
        var p101=document.querySelector('.page[data-page="all"] .wcard[data-proj="P101"]');
        var b101=p101?p101.querySelector('.wcard-set'):null;
        var p102=document.querySelector('.page[data-page="all"] .wcard[data-proj="P102"]');
        return {
          b101: b101?{text:b101.textContent.trim(),aria:b101.getAttribute('aria-label')||''}:null,
          p102SetBtn: !!(p102&&p102.querySelector('[data-act="set-active"]')),
          p102On: p102&&p102.querySelector('.wcard-on')?p102.querySelector('.wcard-on').textContent.trim():'',
          p102BadgeCurrent: !!(p102&&p102.querySelector('.wcard-badge.current'))
        };
      })()`);
      check(cardSetClick.ok && cardSetSwitched && cardAfterSet.page === 'all' && cardAfterSet.cardsMode && cardAfterSet.activeCards === 1 &&
        cardAfterSet.activeCard.id === 'P102' && cardAfterSet.activeId === 'P102' && cardAfterSet.activeCard.on.indexOf('当前激活') >= 0 &&
        cardAfterSet.activeCard.badge.indexOf('当前激活') >= 0 && cardAfterSet.activeCard.setBtn === false &&
        samePathQ(cardCfgAfterSet.lastProjectPath, p102.path) &&
        cardSwapped.b101 && cardSwapped.b101.text === '设为当前项目' && cardSwapped.b101.aria.indexOf('多工程压力片') >= 0 &&
        !cardSwapped.p102SetBtn && cardSwapped.p102On.indexOf('当前激活') >= 0 && cardSwapped.p102BadgeCurrent &&
        cardToastAfterSet.indexOf('已设为当前项目') >= 0 && cardToastAfterSet.indexOf('P102') >= 0 && cardToastAfterSet.indexOf('产品宣传片') >= 0,
        '卡片点击显式「设为当前项目」（P102）：当前激活切到 P102（唯一 is-current、徽标/页脚当前激活）、config.lastProjectPath 持久化 P102、停留在全部项目并 toast；旧激活 P101 卡片出现「设为当前项目」按钮',
        JSON.stringify({ click: cardSetClick, switched: cardSetSwitched, state: cardAfterSet, cfgLast: cardCfgAfterSet.lastProjectPath, toast: cardToastAfterSet, swapped: cardSwapped }));

      /* 卡片：显式按钮键盘可达（Space）→ 切回 P101 并写盘 */
      await js(`(function(){var e=document.querySelector('.page[data-page="all"] .wcard[data-proj="P101"] .wcard-set');if(e)try{e.scrollIntoView({block:'center'});}catch(err){}return true;})()`);
      await sleep(220);
      await clearToasts();
      const cardKeySet = await realKeyActivate('.page[data-page="all"] .wcard[data-proj="P101"] .wcard-set', 'Space');
      const cardKeyReady = await waitJs(`(function(){
        var a=window.__pst.stateActive();
        var c=document.querySelector('.page[data-page="all"] .wcard.is-current');
        return !!a && a.id==='P101' && !!c && c.dataset.proj==='P101';
      })()`, 8000);
      await sleep(180);
      const cardKeyState = await wallState();
      const cardCfgAfterKey = ctx.readConfig() || {};
      const cardKeyToast = await toastText();
      check(cardKeySet.ok && cardKeySet.focusOk && cardKeyReady && cardKeyState.page === 'all' && cardKeyState.cardsMode && cardKeyState.activeCards === 1 &&
        cardKeyState.activeCard.id === 'P101' && cardKeyState.activeId === 'P101' && cardKeyState.activeCard.on.indexOf('当前激活') >= 0 &&
        cardKeyState.activeCard.setBtn === false && samePathQ(cardCfgAfterKey.lastProjectPath, p101.path) &&
        cardKeyToast.indexOf('已设为当前项目') >= 0 && cardKeyToast.indexOf('P101') >= 0,
        '卡片「设为当前项目」按钮键盘可达：真实聚焦 P101 卡片按钮按 Space 即切回 P101、唯一 is-current 移动、config.lastProjectPath 持久化 P101、toast 确认',
        JSON.stringify({ key: cardKeySet, ready: cardKeyReady, state: cardKeyState, cfgLast: cardCfgAfterKey.lastProjectPath, toast: cardKeyToast }));

      /* 卡片箭头按钮（.wcard-go，进入详情）：普通点击也只查看，不激活/不写盘/无 toast */
      await clearToasts();
      const goCfgBefore = cfgSnap();
      const goClick = await clickVisible('.page[data-page="all"] .wcard[data-proj="P102"] .wcard-go');
      const goReady = await waitJs(`window.__pst.pageName()==='detail' && window.__pst.detailReady()`, 8000);
      const goHead = await detailHeadInfo();
      const goActive = await activeProjectId();
      const goCfgAfter = cfgSnap();
      const goToast = await toastText();
      check(goClick.ok && goReady && goHead.page === 'detail' && goHead.name === '产品宣传片' && goHead.cur === false &&
        !!goHead.btn && goHead.btn.text === '设为当前项目' && goHead.btn.aria.indexOf('产品宣传片') >= 0 &&
        goActive === 'P101' && samePathQ((ctx.readConfig() || {}).lastProjectPath, p101.path) &&
        cfgUnchanged(goCfgBefore, goCfgAfter) && goToast.indexOf('已设为当前项目') < 0,
        '卡片箭头按钮（进入项目详情）普通点击：只进入 P102 详情查看，不切换当前激活（仍 P101）、不写 config、无 toast',
        JSON.stringify({ click: goClick, ready: goReady, head: goHead, active: goActive, cfgLast: (ctx.readConfig() || {}).lastProjectPath, toast: goToast, cfgSame: cfgUnchanged(goCfgBefore, goCfgAfter) }));

      /* 卡片：嵌套按钮（模拟标记 / 打开文件夹等非 set-active 控件）不冒泡触发卡片跳转或激活 */
      await backToAll('cards');
      const injectCardBtn = await js(`(function(){
        var card=document.querySelector('.page[data-page="all"] .wcard[data-proj="P102"]');
        if(!card) return false;
        var host=card.querySelector('.wcard-name')||card.querySelector('.wcard-body')||card;
        var b=document.createElement('button');
        b.type='button'; b.className='qa-nested-act'; b.dataset.act='noop'; b.textContent='标记';
        b.style.cssText='display:inline-flex;align-items:center;height:18px;margin-left:4px;padding:0 5px;font-size:10px';
        host.appendChild(b);
        return true;
      })()`);
      await clearToasts();
      const nestedCardCfgBefore = cfgSnap();
      const nestedCardClick = await clickVisible('.page[data-page="all"] .wcard[data-proj="P102"] .qa-nested-act');
      await sleep(320);
      const nestedCardAfter = await wallState();
      const nestedCardCfgAfter = cfgSnap();
      const nestedCardToast = await toastText();
      const nestedCardStill = await js(`!!document.querySelector('.page[data-page="all"] .wcard[data-proj="P102"] .qa-nested-act')`);
      check(injectCardBtn && nestedCardClick.ok && nestedCardAfter.page === 'all' && nestedCardAfter.cardsMode &&
        nestedCardAfter.activeId === 'P101' && nestedCardAfter.activeCards === 1 && nestedCardAfter.activeCard.id === 'P101' && nestedCardStill &&
        samePathQ((ctx.readConfig() || {}).lastProjectPath, p101.path) && cfgUnchanged(nestedCardCfgBefore, nestedCardCfgAfter) &&
        nestedCardToast.indexOf('已设为当前项目') < 0,
        '卡片内嵌套按钮（模拟标记按钮，data-act≠set-active）点击：不冒泡到卡片 data-proj，不进入详情、不切换当前激活（仍 P101）、不写 config、无 toast',
        JSON.stringify({ inject: injectCardBtn, click: nestedCardClick, state: nestedCardAfter, cfgSame: cfgUnchanged(nestedCardCfgBefore, nestedCardCfgAfter), toast: nestedCardToast }));
      await js(`(function(){var b=document.querySelector('.qa-nested-act');if(b)b.remove();return true;})()`);

      /* RC38：详情筛选行多宽度 + 界面缩放 —— 宽容器保持「类型靠左、标记+搜索靠右」；内容区变窄换行后
         「标记」与「类型」首元素左对齐；不溢出、不遮挡。用 zoom 模拟 1366/1440/1600/1920 CSS 宽度。 */
      const sweepKey = mainKeys[0] || ((await js('window.__pst.detailEngKeys()'))[0] || {}).key;
      const detailAt = async inspectorOpen => {
        await fireApply({ page: 'detail', detailPath: p101.path, detailView: 'eng', detailKind: 'all', detailMark: 'all', query: '', detailSelected: inspectorOpen ? sweepKey : null });
        await waitJs('(function(){var insp=!!document.getElementById("inspector");return insp===' + (inspectorOpen ? 'true' : 'false') + '&&!!document.querySelector(".page-detail .filterrow .fright");})()', 10000);
        await sleep(160);
        return detailSplitAudit();
      };
      const sweepBaseOk = s => !!(s && s.fr.overflow === false && s.fr.scroll <= s.fr.client &&
        s.content.overflow === false && s.content.scroll <= s.content.client && s.docOverflow === false &&
        s.markIntact && s.overlaps.length === 0 && s.allInside && s.boxes.search.w >= 180 &&
        s.boxes.search.l >= s.fr.l - 1 && s.boxes.search.r <= s.fr.r + 1);
      const sweepWideOk = s => sweepBaseOk(s) && s.frightJustify === 'flex-end' && s.kindLeftAligned && s.kindLeftOfMark &&
        s.gapKindMark >= 24 && s.markNearRight && s.searchRightAligned && s.kindMarkSameRow && s.markSearchSameRow;
      const sweepWrapOk = s => sweepBaseOk(s) && s.frightJustify === 'flex-start' && s.kindLeftAligned && s.markLeadLeftAligned &&
        s.leadAlignDelta >= 0 && s.leadAlignDelta <= 2 && s.markBelowKind;
      for (const cssW of [1366, 1440, 1600, 1920]) {
        try { win.webContents.setZoomFactor(1280 / cssW); } catch (e) {}
        await sleep(280);
        const sw = await detailAt(false);
        check(sweepWideOk(sw) && Math.abs(sw.winW - cssW) <= 2,
          '详情筛选行（窗口约 ' + cssW + 'px、无检查器）：宽容器保持类型靠左、标记+搜索靠右，无溢出无重叠',
          JSON.stringify({ winW: sw && sw.winW, content: sw && sw.content, justify: sw && sw.frightJustify, gapKindMark: sw && sw.gapKindMark, gapMarkSearch: sw && sw.gapMarkSearch }));
        const so = await detailAt(true);
        const cw = so ? so.content.client : -1;
        const wide = cw > 1080;
        check(wide ? sweepWideOk(so) : sweepWrapOk(so),
          '详情筛选行（窗口约 ' + cssW + 'px + 检查器，内容区 ' + cw + 'px）：' + (wide ? '宽容器保持标记+搜索靠右' : '换行后「标记」行与「类型」行首元素左对齐（差 ≤2px）') + '，无溢出无重叠',
          JSON.stringify({ winW: so && so.winW, content: so && so.content, justify: so && so.frightJustify, leadAlignDelta: so && so.leadAlignDelta, kindLabel: so && so.kindLabel, markLabel: so && so.boxes.markLabel, mark: so && so.boxes.mark, search: so && so.boxes.search }));
      }
      for (const pct of [125, 150]) {
        try { win.webContents.setZoomFactor(pct / 100); } catch (e) {}
        await sleep(280);
        const zc = await detailAt(false);
        check(sweepWrapOk(zc), '详情筛选行（界面缩放 ' + pct + '% 等效窄内容区、无检查器）：换行后「标记」行与「类型」行首元素左对齐（差 ≤2px），无溢出无重叠',
          JSON.stringify({ winW: zc && zc.winW, content: zc && zc.content, justify: zc && zc.frightJustify, leadAlignDelta: zc && zc.leadAlignDelta, mark: zc && zc.boxes.mark, search: zc && zc.boxes.search }));
        const zo = await detailAt(true);
        check(sweepWrapOk(zo), '详情筛选行（界面缩放 ' + pct + '% + 检查器）：换行后「标记」行与「类型」行首元素左对齐（差 ≤2px），无溢出无重叠',
          JSON.stringify({ winW: zo && zo.winW, content: zo && zo.content, justify: zo && zo.frightJustify, leadAlignDelta: zo && zo.leadAlignDelta, mark: zo && zo.boxes.mark, search: zo && zo.boxes.search }));
      }
      try { win.webContents.setZoomFactor(1); } catch (e) {}
      await sleep(280);
      await escKey();
      await waitJs('!document.getElementById("inspector")', 5000);

      /* 收尾回到浅色玉青 */
      await fireApply({ page: 'all', wallMode: 'list', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="jade" && !document.documentElement.matches("[data-theme=\\"dark\\"]")', 8000);
      /* 全程无页面 JS 错误 */
      const pageErrs = await js('window.__qlErrors || []');
      check(Array.isArray(pageErrs) && pageErrs.length === 0, '全程无页面 JS 错误 / 未处理 Promise 拒绝', JSON.stringify(pageErrs.slice(0, 5)));
    } catch (e) {
      check(false, '标记筛选回归执行异常', (e && e.stack ? e.stack : String(e)));
    }
  };

  try {
    await body();
  } catch (e) {
    check(false, '标记筛选回归未捕获异常', (e && e.stack ? e.stack : String(e)));
  }

  /* 页面 JS 错误汇总（window error / unhandledrejection / console.error）；应为空数组。 */
  let pageErrors = [];
  try {
    const domErrors = await win.webContents.executeJavaScript('window.__qlErrors||[]').catch(() => []);
    pageErrors = (Array.isArray(domErrors) ? domErrors : []).concat(consoleErrors);
  } catch (e) { pageErrors = consoleErrors.slice(); }
  check(pageErrors.length === 0, '页面无 JS 错误（pageErrors=[]）', JSON.stringify(pageErrors.slice(0, 6)));

  const failed = checks.filter(c => !c.pass);
  const report = {
    pass: failed.length === 0,
    total: checks.length,
    passed: checks.length - failed.length,
    checks,
    failed: failed.map(c => c.name + ' :: ' + c.detail),
    screenshots: shots,
    pageErrors,
    quicklocate: {
      scenario: '5 projects (incl. P105 empty long-client) / P101 13 engineering (main 2, key 3, test 2 incl. 00_测试草稿 default test, unmarked 6); detail/recent mark filters + symmetric counts + keyboard focus + active project Inverted Dossier emphasis (light/dark, jade/indigo/graphite, 1100 long-client ellipsis, hover, collapse/expand) + click interaction',
      userData: process.env.PST_USER_DATA || '',
      e2eRoot: process.env.PST_E2E_ROOT || '',
      window: { width: await win.webContents.executeJavaScript('window.innerWidth').catch(() => -1), height: await win.webContents.executeJavaScript('window.innerHeight').catch(() => -1) }
    },
    finishedAt: new Date().toISOString()
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'quicklocate-reg-run.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  return report;
}

module.exports = { runRegression };
