'use strict';

/* regression-quicklocate.js — RC30 工程标记筛选 + 激活项目强调 真实 Electron 回归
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
 *   - 全部项目：列表行（名称/编号加粗）与卡片当前激活项目强调样式（浅色/暗色/其它
 *     强调色、悬停、1100 窄窗几何、激活空项目）、设为当前迁移与 config 落盘、
 *     卡片几何/时间不截断、P105 超长客户名 1100 激活卡片省略号且不重叠挤压
 *   - 点击交互（RC30 Phase A）：列表 / 卡片普通点击仅进入详情查看（不切换当前激活、
 *     不写 config、无「已设为当前项目」toast）；行/卡片内嵌套按钮不冒泡；
 *     显式「设为当前项目」按钮鼠标 + 键盘 Space 才切换并持久化；当前激活项只显示状态
 *   - 截图与审计：shadowAudit / leftBarViolations / textContrastAudit / 无滚动定位残留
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

  const shot = async name => {
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(260);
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
      'time: time?{w:Math.round(tr.width),h:Math.round(tr.height),clip:time.scrollWidth>time.clientWidth+1,text:time.textContent.trim()}:null,' +
      'on: on?{w:Math.round(on.getBoundingClientRect().width),h:Math.round(on.getBoundingClientRect().height),clip:on.scrollWidth>on.clientWidth+1,text:on.textContent.trim()}:null,' +
      'coverTop: coverTop?{w:Math.round(ctr.width),h:Math.round(ctr.height),overflow:coverTop.scrollWidth>coverTop.clientWidth+1}:null,' +
      'client: client?(function(){var cc=getComputedStyle(client),crc=client.getBoundingClientRect();return {w:Math.round(crc.width),h:Math.round(crc.height),clip:client.scrollWidth>client.clientWidth+1,scrollW:client.scrollWidth,clientW:client.clientWidth,text:client.textContent.trim(),textOverflow:cc.textOverflow,whiteSpace:cc.whiteSpace,overflowX:cc.overflowX,display:cc.display,overlapBadge:!!(br&&crc.right>br.left+0.5&&crc.left<br.right-0.5&&crc.bottom>br.top+0.5&&crc.top<br.bottom-0.5),overlapTime:!!(tr&&crc.right>tr.left+0.5&&crc.left<tr.right-0.5&&crc.bottom>tr.top+0.5&&crc.top<tr.bottom-0.5),overlapFoot:!!(fr&&crc.right>fr.left+0.5&&crc.left<fr.right-0.5&&crc.bottom>fr.top+0.5&&crc.top<fr.bottom-0.5),insideCard:!!(crc.left>=cr.left-1&&crc.right<=cr.right+1&&crc.top>=cr.top-1&&crc.bottom<=cr.bottom+1),top:Math.round(crc.top),bottom:Math.round(crc.bottom)};})():null,' +
      'overlap: !!(br&&tr&&br.right>tr.left&&br.left<tr.right&&br.bottom>tr.top&&br.top<tr.bottom),' +
      'badgeInside: !!(br&&br.left>=cr.left-1&&br.right<=cr.right+1),' +
      'footOverflow: foot?foot.scrollWidth>foot.clientWidth+1:null,' +
      'cardW: Math.round(cr.width), cardH: Math.round(cr.height)' +
    '};' +
  '})()');

  const contrastOf = audit => {
    const fails = (audit && audit.failures) || [];
    const re = /w-name|w-id|w-op|wcard-name|wcard-foot|wcard-on|wcard-badge|st-ok|fchip|mchip|markf|markctl|grpctl-label|fsummary|is-active|is-current|current/;
    return { total: fails.length, relevant: fails.filter(f => re.test(String(f.cls || ''))), samples: fails.slice(0, 6) };
  };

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

  const body = async () => {
    try {
      /* 通用静态断言：筛选视图/点击处理不含滚动定位或高亮类，焦点恢复使用 preventScroll。 */
      const appSrc = fs.readFileSync(path.join(__dirname, 'renderer', 'app.js'), 'utf8');
      const cssSrc = fs.readFileSync(path.join(__dirname, 'renderer', 'styles.css'), 'utf8');
      const sliceBetween = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + a.length); return i >= 0 && j > i ? src.slice(i, j) : ''; };
      const filterClickSrc = sliceBetween(appSrc, "document.addEventListener('click', async function(e){", "document.addEventListener('dblclick'");
      const recentViewSrc = sliceBetween(appSrc, 'function recentView(){', 'function inspectorHtml(');
      const detailViewSrc = sliceBetween(appSrc, 'function detailView(){', 'function outputByKey(');
      const renderFocusSrc = sliceBetween(appSrc, 'if (S.focusKey) {', 'if (S.scrollSel) {');
      const filterScrollCalls = (filterClickSrc + recentViewSrc + detailViewSrc).match(/scrollIntoView|scrollTo\s*\(|scrollBy\s*\(/g) || [];
      const locateCss = cssSrc.match(/is-located|locatebar|locbtn|mark-locate|scroll-locate/g) || [];
      const wholeScrollInto = appSrc.match(/scrollIntoView/g) || [];
      const wholeScrollTo = appSrc.match(/scrollTo\s*\(/g) || [];
      const focusKeysOk = appSrc.indexOf('data-act="only-active" data-focus-key="recent-only-active"') >= 0 &&
        appSrc.indexOf('data-act="recent-mark-all" data-focus-key="recent-empty-mark-all"') >= 0 &&
        appSrc.indexOf('data-act="recent-filters-clear" data-focus-key="recent-empty-filters-clear"') >= 0 &&
        appSrc.indexOf('data-act="detail-filters-clear" data-focus-key="detail-empty-filters-clear"') >= 0 &&
        recentViewSrc.indexOf('data-focus-key="recent-kind-') >= 0 &&
        detailViewSrc.indexOf('data-focus-key="detail-kind-all"') >= 0 &&
        appSrc.indexOf('data-focus-key="detail-ocat-') >= 0 &&
        appSrc.indexOf('data-focus-key="detail-view-') >= 0;
      check(filterScrollCalls.length === 0 && wholeScrollInto.length === 3 && wholeScrollTo.length === 0 &&
        renderFocusSrc.indexOf('preventScroll: true') >= 0 && locateCss.length === 0 && appSrc.indexOf('data-act="locate-mark"') < 0 && focusKeysOk,
        '纯筛选静态检查：筛选视图与点击处理无 scrollIntoView/scrollTo/定位高亮类；焦点恢复使用 preventScroll 且辅助控件焦点键齐全',
        JSON.stringify({ filterScrollCalls, scrollIntoViewTotal: wholeScrollInto.length, scrollToTotal: wholeScrollTo.length, focusPreventScroll: renderFocusSrc.indexOf('preventScroll: true') >= 0, locateCss, focusKeysOk }));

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
      const rcToolbarBox = await js('(function(){var tb=document.querySelector(".toolbar.recent-toolbar");if(!tb)return null;var tr=tb.getBoundingClientRect();var chips=Array.prototype.map.call(tb.querySelectorAll(".markctl .seg button"),function(b){var r=b.getBoundingClientRect();return {l:Math.round(r.left),r:Math.round(r.right),t:Math.round(r.top),b:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height),inside:r.left>=tr.left-1&&r.right<=tr.right+1};});return {tb:{l:Math.round(tr.left),r:Math.round(tr.right),w:Math.round(tr.width)},chips:chips,label:!!tb.querySelector(".markctl .grpctl-label")};})()');
      check(!!rcToolbarBox && rcToolbarBox.label && rcToolbarBox.chips.length === 4 && rcToolbarBox.chips.every(c => c.inside && c.w >= 28 && c.h >= 24),
        '「标记」筛选与工具条均在可视区域内', JSON.stringify(rcToolbarBox));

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
      const tokActiveRing = await tokenColor('--active-ring');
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
      const segGap0 = await js('(function(){var s=document.querySelector(".page-detail .secbar .seg"),c=document.querySelector(".page-detail .filterrow .fchip");if(!s||!c)return -1;return Math.round(c.getBoundingClientRect().top-s.getBoundingClientRect().bottom);})()');
      check(segGap0 === 24, '详情分段与筛选行间距仍为 24px', segGap0);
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
      await shot('21-detail-1100-filter-inspector.png');
      await escKey();
      await waitJs('!document.getElementById("inspector")', 5000);
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(500);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（详情）', await js('window.innerWidth'));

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
      await shot('23-recent-1100.png');
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(500);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（最近改动）', await js('window.innerWidth'));

      /* ============================================================
         4) 全部项目：激活项目在列表 / 卡片中一眼可辨
            打开详情不再自动激活；进入本段前显式把当前激活设为 P103。
         ============================================================ */
      await js('window.api.setActiveProject(' + JSON.stringify(p103.path) + ')');
      await js('window.__pst.reloadState()');
      await sleep(300);
      await fireApply({ page: 'all', wallMode: 'list', query: '', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .wrow.is-active") && document.querySelectorAll(".page[data-page=\\"all\\"] .wrow").length===5', 8000);
      const a0 = await js('window.__pst.wallActiveAudit()');
      check(a0 && a0.listMode && a0.activeRows === 1 && a0.activeRowId === 'P103', '全部项目列表初始激活 P103（进入前显式设为当前）', JSON.stringify({ active: a0 && a0.activeRowId, rows: a0 && a0.activeRows }));

      const setP102 = await realClick('.page[data-page="all"] .wrow[data-proj="P102"] .w-set');
      const p102Active = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeRowId==="P102"&&a.activeRows===1;})()', 8000);
      await sleep(160);
      let cfgNow = null;
      try { cfgNow = ctx.readConfig ? ctx.readConfig() : null; } catch (e) {}
      check(setP102.ok && p102Active, '列表行点击「设为当前」切换到 P102', JSON.stringify({ active: await js('window.__pst.wallActiveAudit().activeRowId'), hit: setP102.hit }));
      check(!!cfgNow && String(cfgNow.lastProjectPath || '').toLowerCase() === String(p102.path).toLowerCase(),
        '列表设为当前写入 config.lastProjectPath = P102', cfgNow && cfgNow.lastProjectPath);

      const la = await js('window.__pst.wallActiveAudit()');
      const accRgb = tokAccent, ringRgb = tokActiveRing, softRgb = tokAccentSoft, inkRgb = tokAccentInk, lineRgb = tokLine, surfRgb = tokSurface;
      check(la.listMode === true && la.cardsMode === false && la.activeRows === 1 && la.activeRowId === 'P102',
        '全部项目列表仅 1 行 is-active（P102）', JSON.stringify({ active: la.activeRowId, rows: la.activeRows }));
      check(!!la.activeRow && la.activeRow.outlineWidth === '2px' && la.activeRow.outlineStyle === 'solid' && la.activeRow.outlineColor === ringRgb &&
        la.activeRow.bg === softRgb && la.activeRow.shadow === 'none',
        '激活列表行：2px 强调环 + 浅玉青底 + 无阴影', JSON.stringify({ outline: la.activeRow && [la.activeRow.outlineWidth, la.activeRow.outlineStyle, la.activeRow.outlineColor], bg: la.activeRow && la.activeRow.bg }));
      check(!!la.plainRow && (la.plainRow.outlineWidth === '0px' || la.plainRow.outlineStyle === 'none') && la.plainRow.bg !== softRgb && la.plainRow.shadow === 'none',
        '普通列表行无强调环且不铺激活底色', JSON.stringify({ outline: la.plainRow && [la.plainRow.outlineWidth, la.plainRow.outlineStyle], bg: la.plainRow && la.plainRow.bg }));
      check(la.activeRow.leftBorderWidth === la.plainRow.leftBorderWidth && la.activeRow.h === la.plainRow.h && la.activeRow.w === la.plainRow.w,
        '激活列表行不增加左侧竖边、不改变行高与列宽', JSON.stringify({ left: [la.activeRow.leftBorderWidth, la.plainRow.leftBorderWidth], size: [la.activeRow.w, la.activeRow.h] }));
      check(la.rowNameColor === inkRgb && la.rowNameWeight === '600', '激活列表行项目名玉青色加粗（600）', JSON.stringify({ color: la.rowNameColor, weight: la.rowNameWeight }));
      check(la.rowIdColor === inkRgb && la.rowIdWeight === '600', '激活列表行编号（.w-id）玉青色加粗（600）', JSON.stringify({ color: la.rowIdColor, weight: la.rowIdWeight }));
      check(!!la.rowBadge && la.rowBadge.text === '当前激活' && la.rowBadge.hasIcon && la.rowBadge.bg === accRgb && la.rowBadge.fg === 'rgb(255, 255, 255)' &&
        la.rowBadge.weight === '600' && la.rowBadge.h >= 18 && la.rowBadge.h <= 24,
        '激活列表行状态胶囊：实心强调色 + 对勾 + 白字加粗', JSON.stringify(la.rowBadge));
      check(la.overflowX === false, '全部项目列表无横向溢出', la.overflowX);
      const rowAudit = await js('window.__pst.wallRowsAudit()');
      const rowP102 = rowAudit.find(r => r.id === 'P102');
      check(rowAudit.length === 5 && rowAudit.every(r => r.columns === 7 && r.hasMainKeyCol === false) && !!rowP102 &&
        rowP102.current === true && rowP102.setActive === false && rowP102.status.indexOf('当前激活') >= 0 &&
        rowAudit.filter(r => r.id !== 'P102').every(r => r.current === false && r.setActive === true && r.status.indexOf('设为当前') >= 0),
        '列表行状态列：激活行显示当前激活，其余仍提供「设为当前」', JSON.stringify(rowAudit.map(r => ({ id: r.id, current: r.current, status: r.status }))));
      check((await js('window.__pst.leftBarViolations()')).length === 0, '全部项目列表无 border-left / 伪元素竖条', JSON.stringify(await js('window.__pst.leftBarViolations()')));
      const sa2 = await js('window.__pst.shadowAudit()');
      check(sa2 && sa2.cssDecls === 0 && sa2.computed === 0, '全部项目列表无阴影（CSS 0 / 计算 0）', JSON.stringify(sa2));
      const ca2 = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(ca2.relevant.length === 0, '激活列表行文字对比度达标', JSON.stringify({ totalFailures: ca2.total, relevant: ca2.relevant }));

      /* 悬停激活列表行仍保持强调态 */
      const activeRowRect = await rectOf('.page[data-page="all"] .wrow.is-active');
      if (activeRowRect) await moveMouse(activeRowRect.x, activeRowRect.y);
      const lah = await js('window.__pst.wallActiveAudit()');
      check(lah.activeRow.bg === softRgb && lah.activeRow.outlineWidth === '2px' && lah.activeRow.outlineStyle === 'solid' && lah.activeRow.outlineColor === ringRgb && lah.activeRow.shadow === 'none',
        '悬停激活列表行仍保持 2px 强调环与浅玉青底', JSON.stringify({ bg: lah.activeRow.bg, outline: [lah.activeRow.outlineWidth, lah.activeRow.outlineColor] }));
      await shot('24-all-list-active.png');

      /* 切卡片模式 */
      await realClick('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="cards"]');
      const cardsReady = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCards===1&&a.activeCardId==="P102";})()', 8000);
      await sleep(200);
      const wc0 = await js('window.__pst.wallCardsAudit()');
      const wa0 = await js('window.__pst.wallActiveAudit()');
      check(cardsReady && wc0 && wc0.count === 5 && wc0.columns === 4 && wc0.cards.length === 5,
        '全部项目卡片模式：5 张卡片 4 列', JSON.stringify({ n: wc0 && wc0.count, cols: wc0 && wc0.columns, tracks: wc0 && wc0.tracks }));
      const geomOk0 = wc0 && wc0.cards.every(c => c.width >= 244 && c.width <= 300 && c.height === 186 && c.coverHeight === 96 && !c.nameClipped);
      check(geomOk0, '1280 卡片几何保持（宽 244–300 / 高 186 / 封面 96 / 标题不截断）',
        wc0 && JSON.stringify(wc0.cards.map(c => ({ id: c.id, w: c.width, h: c.height, cv: c.coverHeight, clip: c.nameClipped }))));
      check(wc0 && wc0.overflowX === false && wc0.shadows === 0 && wc0.missing === null && !!wc0.current && wc0.current.id === 'P102',
        '卡片页无横向溢出 / 无阴影 / 结构齐全 / current 为 P102', wc0 && JSON.stringify({ overflow: wc0.overflowX, shadows: wc0.shadows, missing: !!wc0.missing, cur: wc0.current && wc0.current.id }));
      check(wa0.cardsMode === true && wa0.listMode === false && wa0.activeCards === 1 && wa0.activeCardId === 'P102',
        '卡片页仅 1 张 is-current（P102）', JSON.stringify({ id: wa0.activeCardId, n: wa0.activeCards }));
      check(!!wa0.activeCard && wa0.activeCard.outlineWidth === '2px' && wa0.activeCard.outlineStyle === 'solid' && wa0.activeCard.outlineColor === ringRgb &&
        wa0.activeCard.borderColor === accRgb && wa0.activeCard.borderWidth === '1px' && wa0.activeCard.shadow === 'none' && wa0.activeCard.leftBorderWidth === '1px',
        '激活卡片：1px 强调色边框 + 2px 强调环 + 无阴影（几何不变）', JSON.stringify({ border: wa0.activeCard && [wa0.activeCard.borderWidth, wa0.activeCard.borderColor], outline: wa0.activeCard && [wa0.activeCard.outlineWidth, wa0.activeCard.outlineColor] }));
      check(!!wa0.plainCard && wa0.activeCard.leftBorderWidth === wa0.plainCard.leftBorderWidth && wa0.plainCard.borderColor === lineRgb &&
        (wa0.plainCard.outlineWidth === '0px' || wa0.plainCard.outlineStyle === 'none') && wa0.plainCard.shadow === 'none',
        '普通卡片仅 1px 中性边框，无强调环', JSON.stringify({ border: wa0.plainCard && wa0.plainCard.borderColor, outline: wa0.plainCard && [wa0.plainCard.outlineWidth, wa0.plainCard.outlineStyle] }));
      check(wa0.cardBg === softRgb && wa0.cardCoverBorder === tokAccentLine && wa0.cardFootBorder === tokAccentLine &&
        wa0.cardNameColor === inkRgb && wa0.plainCardNameColor !== inkRgb &&
        wa0.cardFootOkColor === inkRgb && wa0.plainCardFootOkColor !== inkRgb,
        '激活卡片卡身铺浅玉青、封面/脚注线用强调线、项目名/结构文字玉青；普通卡片保持常规色',
        JSON.stringify({ bg: wa0.cardBg, cover: wa0.cardCoverBorder, foot: wa0.cardFootBorder, name: wa0.cardNameColor, plainName: wa0.plainCardNameColor, ok: wa0.cardFootOkColor, plainOk: wa0.plainCardFootOkColor }));
      check(!!wa0.cardBadge && wa0.cardBadge.text === '当前激活' && wa0.cardBadge.hasIcon && wa0.cardBadge.bg === accRgb && wa0.cardBadge.fg === 'rgb(255, 255, 255)' &&
        wa0.cardBadge.weight === '600' && wa0.cardBadge.h >= 17 && wa0.cardBadge.h <= 21,
        '激活卡片角标：实心强调色胶囊 + 对勾 + 白字加粗', JSON.stringify(wa0.cardBadge));
      check(!!wa0.cardOn && wa0.cardOn.text === '当前激活' && wa0.cardOn.hasIcon && wa0.cardOn.bg === surfRgb && wa0.cardOn.fg === tokAccentText &&
        wa0.cardOn.border === tokAccentLine && wa0.cardOn.weight === '600' && wa0.cardOn.h >= 18 && wa0.cardOn.h <= 22,
        '激活卡片脚注：当前激活白底胶囊（强调色描边/文字 + 对勾）替代「设为当前」', JSON.stringify(wa0.cardOn));
      const cg0 = await cardGeom();
      check(!!cg0 && cg0.cardH === 186 && cg0.badge && cg0.badge.clip === false && cg0.time && cg0.time.clip === false &&
        cg0.on && cg0.on.clip === false && cg0.overlap === false && cg0.badgeInside === true &&
        cg0.coverTop && cg0.coverTop.overflow === false && cg0.footOverflow === false && cg0.client && cg0.client.clip === false,
        '1280 激活卡片：角标/时间/脚注胶囊不截断、不重叠、不溢出', JSON.stringify(cg0));
      const sa3 = await js('window.__pst.shadowAudit()');
      check(sa3 && sa3.cssDecls === 0 && sa3.computed === 0, '全部项目卡片页无阴影（CSS 0 / 计算 0）', JSON.stringify(sa3));
      const ca3 = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(ca3.relevant.length === 0, '激活卡片文字对比度达标', JSON.stringify({ totalFailures: ca3.total, relevant: ca3.relevant }));
      await shot('25-all-cards-active.png');

      /* 悬停激活卡片仍保持强调态 */
      const activeCardRect = await rectOf('.page[data-page="all"] .wcard.is-current');
      if (activeCardRect) await shotAt('26-all-cards-active-hover.png', activeCardRect.x, activeCardRect.y);
      const wah = await js('window.__pst.wallActiveAudit()');
      const cgh = await cardGeom();
      check(wah.activeCard.bg === softRgb && wah.activeCard.borderColor === accRgb && wah.activeCard.outlineWidth === '2px' &&
        wah.activeCard.outlineStyle === 'solid' && wah.activeCard.outlineColor === ringRgb && wah.activeCard.shadow === 'none' &&
        cgh && cgh.overlap === false && cgh.time && cgh.time.clip === false,
        '悬停激活卡片仍保持强调边框/环/底色且不重叠溢', JSON.stringify({ bg: wah.activeCard.bg, border: wah.activeCard.borderColor, outline: wah.activeCard.outlineColor }));

      /* 1100 窄窗卡片几何 + 角标/时间不截断 */
      try { win.setContentSize(1100, 900); } catch (e) {}
      await sleep(550);
      const wc1100 = await js('window.__pst.wallCardsAudit()');
      const wa1100 = await js('window.__pst.wallActiveAudit()');
      const cg1100 = await cardGeom();
      check((await js('window.innerWidth')) === 1100 && wc1100 && wc1100.columns === 4 && wc1100.cards.length === 5 &&
        wc1100.cards.every(c => c.width >= 244 && c.width <= 300 && c.height === 186 && c.coverHeight === 96) && wc1100.overflowX === false,
        '1100 窄窗卡片模式：5 张卡片 4 列、高 186 / 封面 96、无横向溢出', wc1100 && JSON.stringify({ w: await js('window.innerWidth'), cols: wc1100.columns, cards: wc1100.cards.map(c => ({ id: c.id, w: c.width, h: c.height, cv: c.coverHeight })), overflow: wc1100.overflowX }));
      check(wa1100.activeCards === 1 && wa1100.activeCardId === 'P102' && !!cg1100 && cg1100.badge && cg1100.badge.clip === false &&
        cg1100.time && cg1100.time.clip === false && cg1100.overlap === false && cg1100.coverTop && cg1100.coverTop.overflow === false &&
        cg1100.on && cg1100.on.clip === false && cg1100.footOverflow === false,
        '1100 窄窗激活卡片：角标/分组时间/脚注均不截断不重叠', JSON.stringify(cg1100));
      await shot('27-all-cards-active-1100.png');
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(550);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（卡片）', await js('window.innerWidth'));

      /* 激活空项目 P104：激活胶囊 + 空项目角标共存不挤压 */
      await realClick('.page[data-page="all"] .wcard[data-proj="P104"] .wcard-set');
      await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeCardId==="P104"&&a.activeCards===1;})()', 8000);
      const we = await js('window.__pst.wallActiveAudit()');
      const wce = await js('window.__pst.wallCardsAudit()');
      const cge = await cardGeom();
      const wcCardsE = await js('window.__pst.wallCardsAudit()');
      const p104CardE = wcCardsE && wcCardsE.cards.find(c => c.id === 'P104');
      const p105CardE = wcCardsE && wcCardsE.cards.find(c => c.id === 'P105');
      check(we.activeCardId === 'P104' && wcCardsE && p104CardE && p104CardE.current && p104CardE.badges.indexOf('空项目') >= 0 &&
        p105CardE && p105CardE.badges.indexOf('空项目') >= 0 &&
        wcCardsE.cards.every(c => c.height === 186 && c.coverHeight === 96) && wcCardsE.overflowX === false &&
        !!cge && cge.cardH === 186 && cge.badge && cge.badge.clip === false && cge.time && cge.time.clip === false &&
        cge.overlap === false && cge.coverTop && cge.coverTop.overflow === false && cge.on && cge.on.clip === false && cge.footOverflow === false &&
        cge.client && cge.client.overlapBadge === false && cge.client.overlapTime === false && cge.client.overlapFoot === false && cge.client.insideCard === true,
        '激活空项目卡片：当前激活 + 空项目角标 + 时间共存不截断不重叠，几何仍 186/96（P104/P105 两张空项目卡片）', JSON.stringify({ cg: cge, p104: p104CardE, p105: p105CardE }));
      await shot('28-all-cards-active-empty.png');
      /* 恢复到 P102：P104 激活时 P102 卡片带「设为当前」，切回列表用按钮设回并回到卡片。 */
      await fireApply({ page: 'all', wallMode: 'list', query: '', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .wrow[data-proj=\\"P102\\"] .w-set")', 8000);
      await realClick('.page[data-page="all"] .wrow[data-proj="P102"] .w-set');
      await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeRowId==="P102"&&a.activeRows===1;})()', 8000);
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCardId==="P102";})()', 8000);

      /* 暗色主题：强调环切到 accent-strong，底色/文字/徽标随令牌 */
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'dark', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-theme")==="dark" && (function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeCardId==="P102";})()', 8000);
      await sleep(200);
      const darkAccent = await tokenColor('--accent');
      const darkRing = await tokenColor('--active-ring');
      const darkSoft = await tokenColor('--accent-soft');
      const darkInk = await tokenColor('--accent-ink');
      const darkLine = await tokenColor('--accent-line');
      const darkText = await tokenColor('--accent-text');
      const darkSurface = await tokenColor('--surface');
      const wd = await js('window.__pst.wallActiveAudit()');
      const wcd = await js('window.__pst.wallCardsAudit()');
      check(darkRing !== tokActiveRing && wd.activeCard.outlineColor === darkRing && wd.activeCard.borderColor === darkAccent && wd.activeCard.bg === darkSoft &&
        wd.cardBg === darkSoft && wd.cardNameColor === darkInk && wd.cardFootOkColor === darkInk &&
        wd.cardCoverBorder === darkLine && wd.cardFootBorder === darkLine,
        '暗色激活卡片：环=accent-strong、边框=accent、底色=accent-soft、名称/结构=accent-ink', JSON.stringify({ ring: wd.activeCard.outlineColor, border: wd.activeCard.borderColor, bg: wd.cardBg, name: wd.cardNameColor, ok: wd.cardFootOkColor }));
      check(wd.cardBadge && wd.cardBadge.bg === darkAccent && wd.cardBadge.fg === 'rgb(255, 255, 255)' &&
        wd.cardOn && wd.cardOn.bg === darkSurface && wd.cardOn.fg === darkText && wd.cardOn.border === darkLine && wd.cardOn.weight === '600',
        '暗色激活卡片角标/脚注胶囊使用暗色令牌', JSON.stringify({ badge: wd.cardBadge, on: wd.cardOn }));
      check(wcd && wcd.cards.length === 5 && wcd.cards.every(c => c.height === 186 && c.coverHeight === 96) && wcd.overflowX === false && wcd.shadows === 0,
        '暗色卡片几何与无溢出/无阴影保持', wcd && JSON.stringify({ h: wcd.cards.map(c => c.height), overflow: wcd.overflowX }));
      const saD = await js('window.__pst.shadowAudit()');
      check(saD && saD.cssDecls === 0 && saD.computed === 0, '暗色卡片无阴影', JSON.stringify(saD));
      const caD = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(caD.relevant.length === 0, '暗色激活卡片文字对比度达标', JSON.stringify({ totalFailures: caD.total, relevant: caD.relevant }));
      const cgD = await cardGeom();
      check(cgD && cgD.badge && cgD.badge.clip === false && cgD.time && cgD.time.clip === false && cgD.overlap === false && cgD.coverTop && cgD.coverTop.overflow === false && cgD.on && cgD.on.clip === false,
        '暗色激活卡片角标 / 时间 / 脚注不截断不重叠', JSON.stringify(cgD));
      await shot('29-all-cards-active-dark.png');

      /* 暗色列表激活行 */
      await fireApply({ page: 'all', wallMode: 'list', ui: { theme: 'dark', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-theme")==="dark" && !!document.querySelector(".page[data-page=\\"all\\"] .wrow.is-active")', 8000);
      const wld = await js('window.__pst.wallActiveAudit()');
      check(wld.activeRow && wld.activeRow.outlineColor === darkRing && wld.activeRow.outlineWidth === '2px' && wld.activeRow.outlineStyle === 'solid' &&
        wld.activeRow.bg === darkSoft && wld.rowNameColor === darkInk && wld.rowIdColor === darkInk && wld.rowIdWeight === '600' && wld.rowBadge && wld.rowBadge.bg === darkAccent &&
        wld.rowBadge.fg === 'rgb(255, 255, 255)' && wld.rowBadge.hasIcon && wld.rowBadge.weight === '600' && wld.overflowX === false,
        '暗色激活列表行：环=accent-strong、底=accent-soft、名称/编号=accent-ink加粗、胶囊实心强调色加粗', JSON.stringify({ ring: wld.activeRow && wld.activeRow.outlineColor, bg: wld.activeRow && wld.activeRow.bg, rowId: [wld.rowIdColor, wld.rowIdWeight], badge: wld.rowBadge }));
      const caDL = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(caDL.relevant.length === 0, '暗色激活列表行文字对比度达标', JSON.stringify({ totalFailures: caDL.total, relevant: caDL.relevant }));
      check((await js('window.__pst.leftBarViolations()')).length === 0, '暗色全部项目列表仍无 border-left / 伪元素竖条', JSON.stringify(await js('window.__pst.leftBarViolations()')));
      await shot('30-all-list-active-dark.png');

      /* 其它强调色（靛蓝）：强调环/徽标跟随令牌而不是写死玉青 */
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'indigo', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="indigo" && !!document.querySelector(".page[data-page=\\"all\\"] .wcard.is-current")', 8000);
      await sleep(200);
      const indigoAccent = await tokenColor('--accent');
      const indigoRing = await tokenColor('--active-ring');
      const indigoSoft = await tokenColor('--accent-soft');
      const wi = await js('window.__pst.wallActiveAudit()');
      const wci = await js('window.__pst.wallCardsAudit()');
      check(indigoAccent !== accRgb && wi.activeCard.outlineColor === indigoRing && wi.activeCard.borderColor === indigoAccent &&
        wi.cardBg === indigoSoft && wi.cardBadge && wi.cardBadge.bg === indigoAccent && wi.cardOn && wi.cardOn.border === (await tokenColor('--accent-line')),
        '切换靛蓝强调色：激活卡片边框/环/底色/徽标随令牌变化', JSON.stringify({ accent: indigoAccent, ring: wi.activeCard && wi.activeCard.outlineColor, bg: wi.cardBg, badge: wi.cardBadge && wi.cardBadge.bg }));
      check(wci && wci.cards.every(c => c.height === 186 && c.coverHeight === 96) && wci.overflowX === false, '靛蓝卡片几何保持不变', wci && JSON.stringify(wci.cards.map(c => ({ id: c.id, h: c.height, cv: c.coverHeight }))));
      const caI = contrastOf(await js('window.__pst.textContrastAudit()'));
      check(caI.relevant.length === 0, '靛蓝激活卡片文字对比度达标', JSON.stringify({ totalFailures: caI.total, relevant: caI.relevant }));
      await shot('31-all-cards-active-indigo.png');

      /* P2-3 / P105：1100 窄窗激活超长客户名空项目 P105，客户名省略号且不挤压/重叠角标、时间、脚注 */
      await fireApply({ page: 'all', wallMode: 'list', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="jade" && !document.documentElement.matches("[data-theme=\\"dark\\"]") && !!document.querySelector(".page[data-page=\\"all\\"] .wrow[data-proj=\\"P105\\"] .w-set")', 8000);
      const setP105 = await realClick('.page[data-page="all"] .wrow[data-proj="P105"] .w-set');
      const p105Active = await waitJs('(function(){var a=window.__pst.wallActiveAudit();return !!a&&a.activeRowId==="P105"&&a.activeRows===1;})()', 8000);
      try { win.setContentSize(1100, 900); } catch (e) {}
      await sleep(550);
      await fireApply({ page: 'all', wallMode: 'cards', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      const p105CardsReady = await waitJs('window.innerWidth===1100 && (function(){var a=window.__pst.wallActiveAudit();return !!a&&a.cardsMode&&a.activeCardId==="P105"&&a.activeCards===1;})()', 8000);
      await sleep(200);
      const wcL = await js('window.__pst.wallCardsAudit()');
      const waL = await js('window.__pst.wallActiveAudit()');
      const cgL = await cardGeom();
      const p105Card = wcL && wcL.cards.find(c => c.id === 'P105');
      const p105Client = cgL && cgL.client;
      check(setP105.ok && p105Active && p105CardsReady && wcL && wcL.count === 5 && wcL.columns === 4 && wcL.cards.length === 5 && wcL.overflowX === false && wcL.shadows === 0 &&
        wcL.cards.every(c => c.height === 186 && c.coverHeight === 96 && c.width >= 244 && c.width <= 300) &&
        p105Card && p105Card.current && p105Card.badges.indexOf('空项目') >= 0 &&
        waL.activeCardId === 'P105' && waL.activeCards === 1 &&
        cgL && cgL.cardH === 186 && cgL.cardW >= 244 && cgL.cardW <= 300 &&
        cgL.badge && cgL.badge.clip === false && cgL.badge.text === '当前激活' && cgL.time && cgL.time.clip === false &&
        cgL.on && cgL.on.clip === false && cgL.coverTop && cgL.coverTop.overflow === false && cgL.footOverflow === false &&
        cgL.overlap === false && cgL.badgeInside === true &&
        !!p105Client && p105Client.text.indexOf('超级长客户名称') >= 0 && p105Client.textOverflow === 'ellipsis' && p105Client.whiteSpace === 'nowrap' &&
        p105Client.overflowX === 'hidden' && p105Client.display === 'block' && p105Client.scrollW > p105Client.clientW && p105Client.clip === true &&
        p105Client.overlapBadge === false && p105Client.overlapTime === false && p105Client.overlapFoot === false && p105Client.insideCard === true &&
        p105Client.h >= 16 && p105Client.h <= 24 && p105Client.w > 0,
        '1100 窄窗激活超长客户名空项目 P105：卡片仍 5 张 4 列 / 186×96，客户名块级单行省略（ellipsis，scrollW>clientW）且不与当前激活/空项目角标、时间、卡片脚注重叠或溢出',
        JSON.stringify({ set: setP105.ok, active: p105Active, cardsReady: p105CardsReady, wc: wcL && { n: wcL.count, cols: wcL.columns, overflow: wcL.overflowX }, p105Card, cg: cgL }));
      await shot('32-all-cards-long-client-1100.png');
      try { win.setContentSize(1280, 900); } catch (e) {}
      await sleep(550);
      check((await js('window.innerWidth')) === 1280, '窗口恢复 1280×900（超长客户名卡片）', await js('window.innerWidth'));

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

      /* 收尾回到浅色玉青 */
      await fireApply({ page: 'all', wallMode: 'list', ui: { theme: 'light', accent: 'jade', navLayout: 'top' } });
      await waitJs('document.documentElement.getAttribute("data-accent")==="jade" && !document.documentElement.matches("[data-theme=\\"dark\\"]")', 8000);
    } catch (e) {
      check(false, '标记筛选回归执行异常', (e && e.stack ? e.stack : String(e)));
    }
  };

  try {
    await body();
  } catch (e) {
    check(false, '标记筛选回归未捕获异常', (e && e.stack ? e.stack : String(e)));
  }

  const failed = checks.filter(c => !c.pass);
  const report = {
    pass: failed.length === 0,
    total: checks.length,
    passed: checks.length - failed.length,
    checks,
    failed: failed.map(c => c.name + ' :: ' + c.detail),
    screenshots: shots,
    quicklocate: {
      scenario: '5 projects (incl. P105 empty long-client) / P101 13 engineering (main 2, key 3, test 2 incl. 00_测试草稿 default test, unmarked 6); detail/recent mark filters + symmetric counts + keyboard focus + active project emphasis + 1100 long-client ellipsis',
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
