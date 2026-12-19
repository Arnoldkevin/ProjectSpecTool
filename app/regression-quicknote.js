'use strict';

/* 悬浮球 + 当前工程速记面板 真实 Electron 回归（由 main.js runCapture 在 PST_QUICKNOTE_REG 下调用）。
 * 模式（环境变量 PST_QUICKNOTE_REG）：
 *   - main    完整交互与文件落盘验收 + 主题/强调色/长文本真实截图与溢出审计
 *   - persist 复用 main 的 userData 重启，验证 config.quicknoteBallPos 位置还原
 *   - dpi     独立 --force-device-scale-factor=1.25 / 1.5 启动，布局不溢出审计 + 截图
 * 只操作临时目录（ctx.dir / PST_QUICKNOTE_STATUS_DIR / PST_USER_DATA），不触碰真实用户目录。 */

const fs = require('fs');
const path = require('path');
const electron = require('electron');
const { screen, clipboard } = electron;

const A_MAIN_REL = '03_AE合成工程/01_主工程文件/星河汽车_AE_主合成_V05_凯文.aep';
const A_MAIN_NOTE = '主工程：最终合成输出\n第二行：客户确认版本';
const A_C4D_REL = '04_CG三维工程/01_三维源工程/星河汽车_CG_产品镜头_V03_凯文.c4d';
const A_ALT_REL = '03_AE合成工程/02_工程素材/星河汽车_AE_备选合成_V01_凯文.aep';
const A_PR_REL = '02_PRO剪辑工程/01_主工程文件/星河汽车_PR_预告版_V02_凯文.prproj';
const A_BL_REL = '04_CG三维工程/01_三维源工程/星河汽车_BL_灯光_V02_凯文.blend';
const B_MAIN_REL = '03_AE合成工程/01_主工程文件/新岚科技_AE_主合成_V03_凯文.aep';
const D_LONG_REL = '03_AE合成工程/01_主工程文件/超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文.aep';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function winRel(rel) { return String(rel || '').split('/').join('\\'); }
function sameRel(a, b) {
  const norm = s => String(s || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
  return norm(a) === norm(b);
}
function relToFull(projPath, rel) { return path.join(projPath, ...String(rel || '').split('/')); }
function relToFullWin(rel) { return relToFull('', rel); }

async function runRegression(ctx) {
  const win = ctx.win;
  const qn = ctx.quicknote;
  const core = ctx.quicknoteCore;
  const tray = ctx.tray;
  const dir = ctx.dir;
  const mode = String(process.env.PST_QUICKNOTE_REG || 'main');
  const statusDir = String(process.env.PST_QUICKNOTE_STATUS_DIR || '');

  let total = 0;
  let passed = 0;
  const failed = [];
  const checks = [];
  const screenshots = [];
  const details = {};
  function check(pass, name, detail) {
    total++;
    const ok = !!pass;
    if (ok) passed++; else failed.push(name + (detail != null && detail !== '' ? ' :: ' + String(detail).slice(0, 500) : ''));
    checks.push({ name, pass: ok, detail: detail == null ? '' : String(detail).slice(0, 800) });
    console.log('[quicknote-reg] ' + (ok ? 'PASS' : 'FAIL') + ' ' + name + (detail != null && detail !== '' ? ' :: ' + String(detail).slice(0, 320) : ''));
    return ok;
  }
  function finish(reportExtra) {
    const pass = failed.length === 0 && total > 0 && passed === total;
    const report = Object.assign({
      pass,
      mode,
      total,
      passed,
      failed,
      checks,
      screenshots,
      details,
      finishedAt: new Date().toISOString()
    }, reportExtra || {});
    try {
      fs.writeFileSync(path.join(dir, 'quicknote-reg-' + mode + '.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    } catch (e) {
      console.error('[quicknote-reg] 写报告失败：', e && e.message || e);
    }
    return report;
  }

  let qwin = null;
  function ballWindow() {
    const w = qn && typeof qn.getBallWindow === 'function' ? qn.getBallWindow() : null;
    if (w && !w.isDestroyed()) qwin = w;
    return qwin;
  }
  async function qjs(code) {
    const w = ballWindow();
    if (!w) throw new Error('悬浮球窗口不存在');
    return await w.webContents.executeJavaScript(code, true);
  }
  async function mjs(code) {
    if (!win || win.isDestroyed()) throw new Error('主窗口不存在');
    return await win.webContents.executeJavaScript(code, true);
  }
  async function waitFor(fn, label, timeout, interval) {
    const t0 = Date.now();
    const limit = timeout == null ? 7000 : timeout;
    const step = interval == null ? 80 : interval;
    let lastErr = null;
    while (Date.now() - t0 < limit) {
      try {
        const v = await fn();
        if (v) return v;
      } catch (e) { lastErr = e; }
      await sleep(step);
    }
    throw new Error('等待超时：' + (label || '') + (lastErr ? ' (' + (lastErr.message || lastErr) + ')' : ''));
  }
  async function qstate() { return await qjs('window.__qn.getState()'); }
  async function waitQState(pred, label, timeout) {
    let last = null;
    await waitFor(async () => {
      try { last = await qstate(); } catch (e) { last = null; }
      return !!(last && pred(last));
    }, label, timeout || 7000);
    return last;
  }
  async function grabDom() {
    return await qjs('(' + (function () {
      function txt(sel) { var el = document.querySelector(sel); return el ? el.textContent.trim() : ''; }
      var panel = document.getElementById('qn-panel');
      var sel = document.getElementById('qn-target');
      var ta = document.getElementById('qn-note-input');
      var err = document.getElementById('qn-note-error');
      var toast = document.getElementById('qn-toast');
      var ball = document.getElementById('qn-ball');
      var dot = document.getElementById('qn-ball-dot');
      var menu = document.getElementById('qn-switch-menu');
      return {
        panelHidden: panel.hidden,
        projName: txt('#qn-proj-name'),
        projId: txt('#qn-proj-id'),
        projIdHidden: document.getElementById('qn-proj-id').hidden,
        pathText: txt('#qn-path'),
        pathEmpty: document.getElementById('qn-path').classList.contains('is-empty'),
        inactiveHidden: document.getElementById('qn-inactive-hint').hidden,
        inactiveText: txt('#qn-inactive-hint'),
        currentClass: document.getElementById('qn-current').className,
        currentText: txt('#qn-current'),
        currentMainText: txt('#qn-current .qn-cur-main'),
        currentPillText: txt('#qn-current .qn-cur-pill'),
        currentSwitchText: txt('.qn-cur-switch'),
        currentSwitchProjectPath: (document.querySelector('.qn-cur-switch') || {}).dataset ? document.querySelector('.qn-cur-switch').dataset.projectPath : '',
        targetValue: sel.value,
        targetDisabled: !!sel.disabled,
        targetInvalid: sel.classList.contains('is-invalid'),
        targetOptions: Array.prototype.map.call(sel.options, function (o) { return { value: o.value, text: o.textContent }; }),
        placeholder: ta.placeholder,
        textareaValue: ta.value,
        textareaInvalid: ta.classList.contains('is-invalid'),
        error: err.hidden ? '' : err.textContent,
        errorHidden: err.hidden,
        toast: toast.hidden ? '' : toast.textContent,
        toastErr: toast.classList.contains('is-err'),
        activeEl: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : '',
        menuHidden: menu.hidden,
        menuItems: Array.prototype.map.call(menu.querySelectorAll('.qn-menu-item'), function (n) { return { path: n.dataset.projectPath || '', text: n.textContent.trim(), current: n.classList.contains('is-current') }; }),
        switchExpanded: document.getElementById('qn-switch-btn').getAttribute('aria-expanded'),
        recentRows: window.__qn.recentRows(),
        chips: window.__qn.chips(),
        allText: txt('#qn-open-all'),
        allCount: txt('#qn-all-count'),
        homeDisabled: document.getElementById('qn-open-home').disabled,
        allDisabled: document.getElementById('qn-open-all').disabled,
        openFolderDisabled: document.getElementById('qn-open-folder').disabled,
        copyPathDisabled: document.getElementById('qn-copy-path').disabled,
        ballChar: txt('#qn-ball-char'),
        ballInactive: ball.classList.contains('is-inactive'),
        dotHidden: dot.hidden,
        ballTitle: ball.title,
        theme: document.documentElement.getAttribute('data-theme'),
        accent: document.documentElement.getAttribute('data-accent'),
        font: document.documentElement.getAttribute('data-font'),
        density: document.documentElement.getAttribute('data-density'),
        app: window.__qn.appearance(),
        layout: window.__qn.layout(),
        peekHidden: window.__qn.peekHidden(),
        peekName: txt('#qn-peek-name'),
        peekNoteText: txt('#qn-peek-note'),
        peekOpenText: txt('#qn-peek-open'),
        peekOpenDisabled: document.getElementById('qn-peek-open').disabled,
        panelCount: document.querySelectorAll('#qn-panel').length,
        rootCount: document.querySelectorAll('.qn-root').length
      };
    }).toString() + ')()');
  }
  function readNotesFile(projectPath) {
    const p = path.join(projectPath, '.project_notes.json');
    const raw = fs.readFileSync(p, 'utf8');
    const bom = raw.charCodeAt(0) === 0xFEFF;
    const obj = JSON.parse(bom ? raw.slice(1) : raw);
    return { raw, bom, obj };
  }
  function findNoteItem(projectPath, rel) {
    const nf = readNotesFile(projectPath);
    return { nf, item: nf.obj.items.find(it => it && sameRel(it.relPath, rel)) || null };
  }
  function writeStatus(host, filePath, ts) {
    const t = ts == null ? Date.now() : Number(ts);
    if (!statusDir) throw new Error('PST_QUICKNOTE_STATUS_DIR 未设置');
    fs.mkdirSync(statusDir, { recursive: true });
    fs.writeFileSync(path.join(statusDir, 'current_engineering_' + host + '.json'), JSON.stringify({
      host,
      filePath,
      updatedAt: new Date(t).toISOString(),
      updatedAtMs: t
    }, null, 2) + '\n', 'utf8');
  }
  function removeStatus(host) {
    try { fs.unlinkSync(path.join(statusDir, 'current_engineering_' + host + '.json')); } catch (e) {}
  }
  function clearStatuses() {
    ['ae', 'c4d', 'blender'].forEach(removeStatus);
  }
  async function captureBallPng(name) {
    const w = ballWindow();
    await sleep(160);
    let img = await w.webContents.capturePage();
    if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) {
      await sleep(200);
      img = await w.webContents.capturePage();
    }
    const png = img.toPNG();
    fs.writeFileSync(path.join(dir, name), png);
    const size = img.getSize();
    screenshots.push(name);
    return { name, bytes: png.length, width: size.width, height: size.height };
  }
  function sendBallInput(ev) {
    const w = ballWindow();
    w.webContents.sendInputEvent(ev);
  }
  async function ballCenter() {
    const r = await qjs('window.__qn.ballRect()');
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  }
  async function clickBallReal() {
    let c = await ballCenter();
    sendBallInput({ type: 'mouseMove', x: c.x, y: c.y });
    await sleep(220);
    c = await ballCenter();
    sendBallInput({ type: 'mouseDown', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    sendBallInput({ type: 'mouseUp', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    await sleep(220);
  }
  async function pressEscapeReal() {
    const w = ballWindow();
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await sleep(260);
    if (await qjs('window.__qn.panelOpen()')) {
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Esc' });
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Esc' });
      await sleep(260);
    }
    return !(await qjs('window.__qn.panelOpen()'));
  }
  async function pressEnterOnTextarea(opts) {
    const o = opts || {};
    return await qjs('(function(){ var t=document.getElementById("qn-note-input"); t.focus(); var e=new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:13,which:13,bubbles:true,cancelable:true,shiftKey:' + (o.shift ? 'true' : 'false') + ',isComposing:' + (o.isComposing ? 'true' : 'false') + '}); t.dispatchEvent(e); return { prevented: e.defaultPrevented }; })()');
  }
  async function setTextarea(text) {
    await qjs('(function(){ var t=document.getElementById("qn-note-input"); t.focus(); t.value=' + JSON.stringify(String(text)) + '; t.dispatchEvent(new Event("input",{bubbles:true})); return t.value.length; })()');
  }
  async function selectTarget(rel) {
    const res = await qjs('(function(){ var s=document.getElementById("qn-target"); var v=' + JSON.stringify(winRel(rel)) + '; var opt=Array.prototype.find.call(s.options,function(o){return o.value===v;}); if(!opt) return {ok:false, options:Array.prototype.map.call(s.options,function(o){return o.value;})}; s.value=opt.value; s.dispatchEvent(new Event("change",{bubbles:true})); return {ok:true,value:s.value}; })()');
    await sleep(60);
    return res;
  }
  async function openPanelViaShortcut() {
    let st = await qstate();
    if (st && st.panelOpen) return st;
    tray.triggerActiveShortcut();
    const st2 = await waitQState(s => s.panelOpen === true, '快捷打开速记面板');
    await sleep(260);
    return st2;
  }
  async function ensurePanelClosed() {
    const st = await qstate();
    if (st && st.panelOpen) {
      tray.triggerActiveShortcut();
      await waitQState(s => s.panelOpen === false, '快捷收起速记面板');
      await sleep(160);
    }
  }
  async function chooseActive(projectPath) {
    const isOpen = await qjs('!document.getElementById("qn-switch-menu").hidden');
    if (!isOpen) {
      await qjs('document.getElementById("qn-switch-btn").click()');
      await sleep(80);
    }
    const r = await qjs('(function(){ var p=' + JSON.stringify(projectPath) + '; var it=Array.prototype.find.call(document.querySelectorAll("#qn-switch-menu .qn-menu-item"),function(n){return n.dataset.projectPath===p;}); if(!it) return {ok:false, count:document.querySelectorAll("#qn-switch-menu .qn-menu-item").length}; it.click(); return {ok:true}; })()');
    if (!r || !r.ok) throw new Error('切换项目菜单找不到目标：' + projectPath + ' ' + JSON.stringify(r));
    await sleep(280);
    return await qstate();
  }
  async function syntheticDrag(dx, dy, opts) {
    const o = opts || {};
    const dbg = qn.getDebugState();
    const b = dbg.windowBounds;
    const rect = await qjs('window.__qn.ballRect()');
    const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
    const sx = b.x + cx, sy = b.y + cy;
    const lines = [];
    lines.push('var b=document.getElementById("qn-ball");');
    lines.push('function mk(type,x,y,buttons){ return new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:77,pointerType:"mouse",isPrimary:true,button:0,buttons:buttons,clientX:' + cx + ',clientY:' + cy + ',screenX:x,screenY:y}); }');
    lines.push('b.dispatchEvent(mk("pointerdown",' + sx + ',' + sy + ',1));');
    if (o.smallMove) {
      lines.push('b.dispatchEvent(mk("pointermove",' + (sx + dx) + ',' + (sy + dy) + ',1));');
    } else {
      lines.push('b.dispatchEvent(mk("pointermove",' + (sx + dx * 0.4) + ',' + (sy + dy * 0.4) + ',1));');
      lines.push('b.dispatchEvent(mk("pointermove",' + (sx + dx) + ',' + (sy + dy) + ',1));');
    }
    lines.push('b.dispatchEvent(mk("pointerup",' + (sx + dx) + ',' + (sy + dy) + ',0));');
    if (o.dispatchClick) lines.push('b.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true}));');
    lines.push('return true;');
    await qjs('(function(){' + lines.join(' ') + '})()');
    await sleep(340);
  }
  function auditPageInBall() {
    var innerW = window.innerWidth, innerH = window.innerHeight;
    var panel = document.getElementById('qn-panel');
    var pr = panel.getBoundingClientRect();
    var over = [];
    if (pr.left < -0.5 || pr.top < -0.5 || pr.right > innerW + 0.5 || pr.bottom > innerH + 0.5) {
      over.push('panel-out-of-window ' + JSON.stringify({ left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom, innerW: innerW, innerH: innerH }));
    }
    if (panel.scrollWidth > panel.clientWidth + 1) over.push('panel-scrollWidth ' + panel.scrollWidth + '>' + panel.clientWidth);
    if (document.documentElement.scrollWidth > innerW + 1) over.push('doc-scrollWidth ' + document.documentElement.scrollWidth + '>' + innerW);
    function clippedByAncestor(el) {
      var p = el.parentElement;
      var er = el.getBoundingClientRect();
      while (p && p !== panel) {
        var cs = getComputedStyle(p);
        if (cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowX === 'auto' || cs.overflowX === 'scroll') {
          var pr2 = p.getBoundingClientRect();
          if (er.right > pr2.right + 1 || er.left < pr2.left - 1) return true;
        }
        p = p.parentElement;
      }
      return false;
    }
    var all = panel.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      var r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.right > pr.right + 1.5 || r.left < pr.left - 1.5) {
        if (clippedByAncestor(el)) continue;
        over.push('overflow:' + (el.id || el.className || el.tagName) + ' right=' + Math.round(r.right) + ' left=' + Math.round(r.left) + ' panel=' + Math.round(pr.left) + '..' + Math.round(pr.right));
        if (over.length > 24) break;
      }
    }
    function ellipsis(sel) {
      var el = document.querySelector(sel);
      if (!el) return null;
      var cs = getComputedStyle(el);
      return { overflow: cs.overflow, overflowX: cs.overflowX, textOverflow: cs.textOverflow, whiteSpace: cs.whiteSpace, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    }
    var projName = ellipsis('#qn-proj-name');
    var recentSummary = ellipsis('.qn-recent-summary');
    var curMain = ellipsis('.qn-cur-main');
    return {
      ok: over.length === 0,
      over: over.slice(0, 24),
      panelRect: { left: Math.round(pr.left), top: Math.round(pr.top), right: Math.round(pr.right), bottom: Math.round(pr.bottom), width: Math.round(pr.width), height: Math.round(pr.height) },
      innerW: innerW, innerH: innerH,
      theme: document.documentElement.getAttribute('data-theme'),
      accent: document.documentElement.getAttribute('data-accent'),
      font: document.documentElement.getAttribute('data-font'),
      density: document.documentElement.getAttribute('data-density'),
      panelBg: getComputedStyle(panel).backgroundColor,
      projName: projName,
      recentSummary: recentSummary,
      curMain: curMain,
      devicePixelRatio: window.devicePixelRatio,
      chipsCount: document.querySelectorAll('.qn-chip').length,
      recentCount: document.querySelectorAll('.qn-recent-row').length
    };
  }
  async function auditLayout(label) {
    const a = await qjs('(' + auditPageInBall.toString() + ')()');
    details['audit_' + label] = a;
    return a;
  }

  try {
    /* ================= persist 模式 ================= */
    if (mode === 'persist') {
      const cfg = ctx.readConfig();
      const saved = cfg && cfg.quicknoteBallPos;
      await waitFor(() => qn && qn.getDebugState().initialized, 'quicknote 初始化', 8000);
      await waitFor(() => ballWindow() && ballWindow().isVisible(), '悬浮球窗口可见', 8000);
      await waitFor(async () => !!(await qjs('!!(window.__qn && window.__qn.getState())')), '悬浮球渲染层就绪', 8000);
      const dbg = qn.getDebugState();
      const st = await qstate();
      check(!!saved && Number.isFinite(saved.x) && Number.isFinite(saved.y), '重启读取 config.quicknoteBallPos', JSON.stringify(saved));
      check(!!saved && dbg.ballPos && dbg.ballPos.x === Math.round(saved.x) && dbg.ballPos.y === Math.round(saved.y),
        '重启后悬浮球位置与上次保存一致', JSON.stringify({ saved, dbg: dbg.ballPos }));
      const bounds = dbg.windowBounds;
      check(!!saved && !!bounds && bounds.x === Math.round(saved.x) && bounds.y === Math.round(saved.y) && bounds.width === 76 && bounds.height === 76,
        '重启后悬浮球窗口位于记忆位置（关闭态 76×76）', JSON.stringify({ saved, bounds }));
      check(st && st.active && st.active.id === 'P201' && st.panelOpen === false && st.hovered === false,
        '重启后初始为关闭面板态且激活项目正确', JSON.stringify(st && { active: st.active && st.active.id, panelOpen: st.panelOpen }));
      return finish();
    }

    /* ================= 高 DPI 模式 ================= */
    if (mode === 'dpi') {
      const scaleRaw = String(electron.app.commandLine.getSwitchValue('force-device-scale-factor') || '').trim();
      const expectedScale = Number(scaleRaw) || 1;
      const expectedName = 'quicknote-dpi' + Math.round(expectedScale * 100) + '.png';
      await waitFor(() => qn && qn.getDebugState().initialized, 'quicknote 初始化', 9000);
      await waitFor(() => ballWindow() && ballWindow().isVisible(), '悬浮球窗口可见', 9000);
      await waitFor(async () => !!(await qjs('!!(window.__qn && window.__qn.getState())')), '悬浮球渲染层就绪', 9000);
      const dpr = await qjs('window.devicePixelRatio');
      details.dpr = { switchValue: scaleRaw, expectedScale, dpr };
      check(Math.abs(Number(dpr) - expectedScale) < 0.02, '高 DPI 缩放实际生效（window.devicePixelRatio）', JSON.stringify({ expectedScale, dpr }));
      await openPanelViaShortcut();
      // 切到超长名称项目验证高 DPI + 长文本不溢出
      const projects = await qjs('window.__qn.getState().projects.map(function(p){return {id:p.id,name:p.name,path:p.path};})');
      const longProj = projects.find(p => p.id === 'P204');
      check(!!longProj, '高 DPI：找到超长名称项目 P204');
      if (longProj) {
        await chooseActive(longProj.path);
        await waitQState(s => s.active && s.active.id === 'P204', '高 DPI 切到超长项目');
        await sleep(220);
        const audit = await auditLayout('dpi' + Math.round(expectedScale * 100));
        check(audit.ok, '高 DPI ' + Math.round(expectedScale * 100) + '%：面板与超长文本无溢出', JSON.stringify(audit.over));
        check(audit.panelRect.left >= 0 && audit.panelRect.top >= 0 && audit.panelRect.right <= audit.innerW && audit.panelRect.bottom <= audit.innerH,
          '高 DPI ' + Math.round(expectedScale * 100) + '%：面板完整位于窗口内', JSON.stringify(audit.panelRect));
        const wa = screen.getPrimaryDisplay().workArea;
        const b = ballWindow().getBounds();
        const displayInBounds = wa.x <= b.x && wa.y <= b.y && b.x + b.width <= wa.x + wa.width && b.y + b.height <= wa.y + wa.height;
        check(displayInBounds, '高 DPI ' + Math.round(expectedScale * 100) + '%：球与面板窗口夹在显示器可见工作区', JSON.stringify({ bounds: b, workArea: wa }));
      }
      const shot = await captureBallPng(expectedName);
      check(shot.bytes > 2000 && shot.width > 0 && shot.height > 0, '高 DPI 真实截图已保存', JSON.stringify(shot));
      return finish();
    }

    /* ================= main 模式 ================= */
    const prevClipboard = (() => { try { return clipboard.readText(); } catch (e) { return ''; } })();
    try {

    await waitFor(() => qn && qn.getDebugState().initialized, 'quicknote 控制器初始化', 9000);
    await waitFor(() => ballWindow() && ballWindow().isVisible(), '悬浮球窗口可见', 9000);
    await waitFor(async () => !!(await qjs('!!(window.__qn && window.__qn.getState())')), '悬浮球渲染层 getState 就绪', 10000);
    await waitFor(async () => !!(await mjs('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())')), '主窗口渲染层就绪', 10000);
    await sleep(300);

    const cfg0 = ctx.readConfig();
    const projects = cfg0 && cfg0.projectsRoot ? fs.readdirSync(cfg0.projectsRoot) : [];
    const projDirA = projects.find(n => n.indexOf('P201_') === 0);
    const projDirB = projects.find(n => n.indexOf('P202_') === 0);
    const projDirC = projects.find(n => n.indexOf('P203_') === 0);
    const projDirD = projects.find(n => n.indexOf('P204_') === 0);
    if (!projDirA || !projDirB || !projDirC || !projDirD) throw new Error('临时项目 fixture 缺失：' + JSON.stringify(projects));
    const root = path.resolve(cfg0.projectsRoot);
    const projA = path.join(root, projDirA);
    const projB = path.join(root, projDirB);
    const projC = path.join(root, projDirC);
    const projD = path.join(root, projDirD);

    const dbgInit = qn.getDebugState();
    details.init = { debug: Object.assign({}, dbgInit, { layout: !!dbgInit.layout, statusEntries: undefined }), statusDir };

    check(dbgInit.statusDir === path.resolve(statusDir), '状态监听目录指向临时 PST_QUICKNOTE_STATUS_DIR', JSON.stringify({ got: dbgInit.statusDir, want: statusDir }));
    check(dbgInit.windowCount === 2 && dbgInit.windowVisible === true, '初始窗口：主窗口 + 唯一悬浮球窗口（2 个）且球可见', JSON.stringify({ count: dbgInit.windowCount, visible: dbgInit.windowVisible }));
    check(!!dbgInit.windowBounds && dbgInit.windowBounds.width === 76 && dbgInit.windowBounds.height === 76, '初始关闭态球窗口 76×76（60px 球 + 8px 阴影留边）', JSON.stringify(dbgInit.windowBounds));
    check(ballWindow() !== win, '悬浮球是独立于主窗口的 BrowserWindow');
    check(ballWindow().isAlwaysOnTop() === true, '悬浮球窗口始终置顶');
    check(ballWindow().isResizable() === false, '悬浮球窗口不可手动缩放');
    const initDom = await grabDom();
    check(initDom.panelHidden === true && initDom.peekHidden === true && initDom.panelCount === 1, '初始仅一个面板节点且隐藏（球 + peek + 面板同一窗口）', JSON.stringify({ panelHidden: initDom.panelHidden, peekHidden: initDom.peekHidden, panelCount: initDom.panelCount }));
    check(initDom.theme === 'light' && initDom.accent === 'jade' && initDom.font === 'standard' && initDom.density === 'standard', '初始外观跟随配置（浅色 / jade / standard）', JSON.stringify(initDom.app));
    check(initDom.projName === '星河汽车TVC' && initDom.projId === 'P201', '头部显示当前激活项目 P201 星河汽车TVC', JSON.stringify({ name: initDom.projName, id: initDom.projId }));
    check(initDom.ballChar === '星' && initDom.ballInactive === false && initDom.dotHidden === false, '球面显示激活项目首字 + 绿点', JSON.stringify({ char: initDom.ballChar, inactive: initDom.ballInactive, dotHidden: initDom.dotHidden }));
    const ballRect0 = await qjs('window.__qn.ballRect()');
    check(Math.round(ballRect0.width) === 60 && Math.round(ballRect0.height) === 60, '球视觉尺寸 60px', JSON.stringify(ballRect0));
    check(initDom.currentClass.indexOf('is-none') >= 0 && initDom.currentText === '未检测到当前打开的工程', '未上报时显示「未检测到当前打开的工程」', initDom.currentText);
    check(initDom.targetDisabled === false && initDom.targetValue === '' && initDom.targetOptions.length === 6 && initDom.targetOptions[0].text === '请选择工程', '未检测到当前打开工程时目标下拉置空（首项请选择工程 + 5 个已扫描工程）', JSON.stringify({ value: initDom.targetValue, opts: initDom.targetOptions.map(o => o.text) }));
    check(initDom.placeholder === '先选择要记到的工程，再记一笔…', '无目标时 placeholder 正确', initDom.placeholder);
    check(initDom.targetOptions.some(o => o.text.indexOf('主工程 · ') === 0) && initDom.targetOptions.some(o => o.text.indexOf('重点 · ') === 0), '目标下拉带主工程 / 重点标识');
    check(initDom.recentRows.length === 3 && initDom.recentRows[0].relPath === winRel(A_MAIN_REL) && initDom.recentRows[1].relPath === winRel(A_C4D_REL) && initDom.recentRows[2].relPath === winRel(A_ALT_REL),
      '最近备注最多 3 条且按备注时间倒序（原多行备注摘要取最后一行）', JSON.stringify(initDom.recentRows.map(r => ({ rel: r.relPath, summary: r.summary, time: r.time }))));
    check(initDom.recentRows[0].summary === '第二行：客户确认版本' && initDom.recentRows[0].markTag === '主工程' && initDom.recentRows[0].fileTag === '星河汽车_AE_主合成_V05_凯文.aep' && initDom.recentRows[0].title.indexOf('主工程：最终合成输出') >= 0 && initDom.recentRows[0].title.indexOf('第二行：客户确认版本') >= 0,
      '最近备注行显示时间 + 最后非空行摘要 + 工程文件名标签，title 含完整备注', JSON.stringify(initDom.recentRows[0]));
    check(initDom.recentRows[1].markTag === '重点' && initDom.recentRows[2].markTag === '', '最近备注标签区分主工程 / 重点 / 普通', JSON.stringify(initDom.recentRows.map(r => r.markTag)));
    check(initDom.chips.length === 3 && initDom.chips.some(c => c.relPath === winRel(A_MAIN_REL) && c.text.indexOf('主工程') >= 0) && initDom.chips.some(c => c.relPath === winRel(A_C4D_REL) && c.text.indexOf('重点') >= 0) && initDom.chips.every(c => !c.current),
      '快捷打开 chips 来自主工程 / 重点标记，未上报当前时无高亮', JSON.stringify(initDom.chips));
    check(initDom.allText === '全部项目 · 4' && initDom.allCount === '4' && initDom.homeDisabled === false && initDom.allDisabled === false, '底部显示打开项目主页与全部项目 · 4', JSON.stringify({ all: initDom.allText, homeDisabled: initDom.homeDisabled }));

    /* ---------- 悬停 peek ---------- */
    {
      const c = await ballCenter();
      sendBallInput({ type: 'mouseMove', x: c.x, y: c.y });
      await waitFor(async () => !!(await qjs('window.__qn.isHover() && !window.__qn.peekHidden()')), '悬停展开 peek', 4000);
      await sleep(120);
      const dom = await grabDom();
      const dbg = qn.getDebugState();
      check(dom.peekHidden === false && dom.peekName === '星河汽车TVC' && dom.peekNoteText === '记一笔' && dom.peekOpenText === '打开工程', '悬停球展开 peek：项目名 + 记一笔 / 打开工程', JSON.stringify({ name: dom.peekName, note: dom.peekNoteText, open: dom.peekOpenText }));
      check(dbg.mode === 'hover' && dbg.layout && dbg.layout.peek && dbg.windowBounds.width > 76 && ballWindow().isVisible(), 'peek 折叠布局展开窗口且球保持可见', JSON.stringify({ mode: dbg.mode, bounds: dbg.windowBounds }));
      const peekShot = await captureBallPng('quicknote-peek-light.png');
      check(peekShot.bytes > 1000, 'peek 真实截图已保存', JSON.stringify(peekShot));
    }

    /* ---------- peek「记一笔」打开同一面板 + Esc 收起 ---------- */
    await qjs('document.getElementById("qn-peek-note").click()');
    await waitQState(s => s.panelOpen === true, 'peek 记一笔打开面板');
    await sleep(240);
    let dbgOpen = qn.getDebugState();
    let domOpen = await grabDom();
    check(dbgOpen.panelOpen === true && domOpen.panelHidden === false && domOpen.peekHidden === true, '点击 peek「记一笔」打开与球共用的面板实例', JSON.stringify({ panelOpen: dbgOpen.panelOpen, hidden: domOpen.panelHidden }));
    check(dbgOpen.layout && dbgOpen.layout.panel && dbgOpen.layout.panel.width === 360, '面板宽度 360px（卡片式展开）', JSON.stringify(dbgOpen.layout && dbgOpen.layout.panel));
    check(dbgOpen.windowBounds.width === dbgOpen.layout.window.width && dbgOpen.windowBounds.height === dbgOpen.layout.window.height &&
      dbgOpen.windowBounds.x === dbgOpen.layout.window.x && dbgOpen.windowBounds.y === dbgOpen.layout.window.y,
      '面板展开后窗口 bounds 应用布局（透明窗口扩大承载面板）', JSON.stringify({ bounds: dbgOpen.windowBounds, want: dbgOpen.layout.window }));
    check(dbgOpen.windowCount === 2 && domOpen.panelCount === 1 && domOpen.rootCount === 1, '全程序仅存在一个速记面板实例', JSON.stringify({ windows: dbgOpen.windowCount, panels: domOpen.panelCount }));
    check(dbgOpen.windowVisible === true && ballWindow().isVisible(), '面板打开时悬浮球保持可见', JSON.stringify({ visible: dbgOpen.windowVisible }));
    const openedActiveEl = await qjs('document.activeElement && document.activeElement.id');
    check(openedActiveEl === 'qn-note-input', '面板打开后输入框自动聚焦可直接打字', openedActiveEl);

    const escClosed = await pressEscapeReal();
    await waitFor(async () => (await qstate()).panelOpen === false, 'Esc 收面板', 4000).catch(() => {});
    check(escClosed && (await qstate()).panelOpen === false, 'Esc 收起面板');
    const dbgClosed = qn.getDebugState();
    // 真实指针仍停在球上时，窗口缩回后重新触发 hover peek 属正常悬停行为；面板必须已收起、球保持可见
    check(dbgClosed.panelOpen === false && dbgClosed.mode !== 'open' && ballWindow().isVisible() && dbgClosed.windowBounds.width <= 296 && dbgClosed.windowBounds.height <= 112,
      'Esc 后面板收起为球/peek 态且悬浮球可见', JSON.stringify({ mode: dbgClosed.mode, bounds: dbgClosed.windowBounds }));

    /* ---------- 真实鼠标点击球 toggle + 快捷打开 toggle 同一实例 ---------- */
    const mainVisibleBefore = win.isVisible();
    await clickBallReal(); // hover -> peek expands, then click ball
    await waitFor(async () => (await qstate()).panelOpen === true, '真实点击球打开面板', 5000).catch(() => {});
    let stBallOpen = await qstate();
    check(stBallOpen.panelOpen === true && qn.getDebugState().windowCount === 2, '真实鼠标点击球打开面板', JSON.stringify({ panelOpen: stBallOpen.panelOpen }));
    check((await grabDom()).panelCount === 1, '点击球打开后仍只有 1 个面板');
    {
      const winVis = win.isVisible();
      const shortcutBefore = tray.getDebugState().shortcutRegistered;
      tray.triggerActiveShortcut();
      await waitFor(async () => (await qstate()).panelOpen === false, '快捷键收起面板', 4000).catch(() => {});
      stBallOpen = await qstate();
      check(shortcutBefore === true, '全局快捷键已注册', JSON.stringify({ registered: shortcutBefore, accel: tray.getDebugState().shortcutAccelerator }));
      check(stBallOpen.panelOpen === false, '全局快捷键 toggle 收起同一个面板实例');
      check(win.isVisible() === winVis, '全局快捷键不再显示 / 隐藏主窗口（主窗口可见性不变）', JSON.stringify({ before: winVis, after: win.isVisible() }));
      tray.triggerActiveShortcut();
      await waitFor(async () => (await qstate()).panelOpen === true, '快捷键再次打开面板', 4000).catch(() => {});
      stBallOpen = await qstate();
      check(stBallOpen.panelOpen === true && qn.getDebugState().windowCount === 2 && (await grabDom()).panelCount === 1, '全局快捷键再次 toggle 打开同一面板（无新窗口/新面板）');
      check(mainVisibleBefore === win.isVisible() && win.isVisible() === true, '快捷键操作期间主窗口保持原可见状态', JSON.stringify({ mainVis: win.isVisible() }));
    }
    /* 球点击关闭（面板打开时点球仍 toggle 收起） */
    await clickBallReal();
    await waitFor(async () => (await qstate()).panelOpen === false, '点击球收起面板', 4000).catch(() => {});
    check((await qstate()).panelOpen === false, '面板打开时点击悬浮球收起面板');

    /* ---------- 面板外空白点击 / 拖动与位置记住 / 多显示器夹取 ---------- */
    await openPanelViaShortcut();
    {
      const blank = await qjs('(function(){ var p=document.getElementById("qn-panel").getBoundingClientRect(); var b=document.getElementById("qn-ball").getBoundingClientRect(); var W=window.innerWidth,H=window.innerHeight; for(var y=1;y<H;y+=2){ for(var x=1;x<W;x+=2){ var inP=x>=p.left&&x<=p.right&&y>=p.top&&y<=p.bottom; var inB=x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom; if(!inP&&!inB) return {x:x,y:y}; } } return null; })()');
      check(!!blank, '面板窗口内存在面板外透明空白点', JSON.stringify(blank));
      if (blank) {
        sendBallInput({ type: 'mouseMove', x: blank.x, y: blank.y });
        sendBallInput({ type: 'mouseDown', x: blank.x, y: blank.y, button: 'left', clickCount: 1 });
        sendBallInput({ type: 'mouseUp', x: blank.x, y: blank.y, button: 'left', clickCount: 1 });
        await waitFor(async () => (await qstate()).panelOpen === false, '点面板外空白收起', 4000).catch(() => {});
        check((await qstate()).panelOpen === false, '点击面板外空白收起面板', JSON.stringify(blank));
      }
    }

    await sleep(160);
    /* 真实拖拽（4px 阈值 / 点击不误拖 / 位置保存 / 越界夹取） */
    const dbgDrag0 = qn.getDebugState();
    const pos0 = { x: dbgDrag0.ballPos.x, y: dbgDrag0.ballPos.y };
    await syntheticDrag(2, 1, { smallMove: true });
    const dbgSmall = qn.getDebugState();
    check(dbgSmall.ballPos.x === pos0.x && dbgSmall.ballPos.y === pos0.y && dbgSmall.windowBounds.x === dbgDrag0.windowBounds.x, '指针移动未超过 4px 不触发拖动', JSON.stringify({ before: pos0, after: dbgSmall.ballPos }));

    await syntheticDrag(-100, -60, { dispatchClick: true });
    const dbgDrag1 = qn.getDebugState();
    const cfgDrag1 = ctx.readConfig();
    const want1 = { x: pos0.x - 100, y: pos0.y - 60 };
    check(dbgDrag1.ballPos.x === want1.x && dbgDrag1.ballPos.y === want1.y, '拖动超过阈值移动悬浮球（-100,-60）', JSON.stringify({ before: pos0, after: dbgDrag1.ballPos, want: want1 }));
    check(dbgDrag1.windowBounds.x === want1.x && dbgDrag1.windowBounds.y === want1.y, '拖动后窗口位置同步跟随', JSON.stringify({ bounds: dbgDrag1.windowBounds, want: want1, before: dbgDrag0.windowBounds }));
    check(cfgDrag1.quicknoteBallPos && Math.round(cfgDrag1.quicknoteBallPos.x) === want1.x && Math.round(cfgDrag1.quicknoteBallPos.y) === want1.y, '拖动结束位置写入 config.quicknoteBallPos', JSON.stringify(cfgDrag1.quicknoteBallPos));
    check((await qstate()).panelOpen === false, '拖动松手后的 click 被抑制，不误开面板');

    /* 拖出屏幕右下方：夹回可见工作区 */
    await syntheticDrag(10000, 10000);
    const dbgClamp = qn.getDebugState();
    const cfgClamp = ctx.readConfig();
    const displays = screen.getAllDisplays().map(d => ({ x: d.workArea.x, y: d.workArea.y, width: d.workArea.width, height: d.workArea.height }));
    const primaryWa = screen.getPrimaryDisplay().workArea;
    const savedClamp = cfgClamp.quicknoteBallPos;
    check(!!savedClamp && core.isBallPosVisible(savedClamp, displays), '拖出屏幕后位置被夹回某个显示器可见区域', JSON.stringify({ saved: savedClamp, displays }));
    check(!!savedClamp && core.clampBallPos(savedClamp, displays, { x: primaryWa.x, y: primaryWa.y, width: primaryWa.width, height: primaryWa.height }).x === savedClamp.x &&
      core.clampBallPos(savedClamp, displays, { x: primaryWa.x, y: primaryWa.y, width: primaryWa.width, height: primaryWa.height }).y === savedClamp.y,
      '夹取后的位置满足可见区约束（clamp 幂等）', JSON.stringify(savedClamp));
    check(dbgClamp.ballPos.x === savedClamp.x && dbgClamp.ballPos.y === savedClamp.y, '控制器状态使用夹取后位置');
    check(dbgClamp.windowBounds.x + dbgClamp.windowBounds.width <= primaryWa.x + primaryWa.width + 2 && dbgClamp.windowBounds.y + dbgClamp.windowBounds.height <= primaryWa.y + primaryWa.height + 2,
      '夹取后窗口仍位于工作区内', JSON.stringify({ bounds: dbgClamp.windowBounds, wa: primaryWa }));

    /* 纯函数多显示器布局夹取（左屏 + 主屏 + 右屏） */
    {
      const virtualAreas = [
        { x: -1920, y: 0, width: 1920, height: 1040 },
        { x: 0, y: 0, width: 1920, height: 1040 },
        { x: 1920, y: 0, width: 1920, height: 1040 }
      ];
      const primaryArea = { x: 0, y: 0, width: 1920, height: 1040 };
      const leftPos = core.clampBallPos({ x: -500, y: 200 }, virtualAreas, primaryArea);
      check(leftPos.x === -500 && leftPos.y === 200, '多显示器：左屏内位置保持不强制拉回主屏', JSON.stringify(leftPos));
      const offPos = core.clampBallPos({ x: -2500, y: -300 }, virtualAreas, primaryArea);
      check(core.isBallPosVisible(offPos, virtualAreas) && offPos.x >= -1920 && offPos.y >= 0, '多显示器：越界位置夹进最近可用屏幕', JSON.stringify(offPos));
      const edgeLayout = core.computeLayout({ ballPos: { x: 1920 - 76 - 2, y: 100 }, mode: 'open', workAreas: virtualAreas, primaryWorkArea: primaryArea });
      check(edgeLayout.side === 'left' && edgeLayout.panel && edgeLayout.panel.left >= 0 && edgeLayout.panel.left + edgeLayout.panel.width <= edgeLayout.window.width,
        '多显示器：右侧贴边时面板自动向左展开且不越出窗口', JSON.stringify({ side: edgeLayout.side, panel: edgeLayout.panel, win: edgeLayout.window }));
      const leftEdgeLayout = core.computeLayout({ ballPos: { x: 2, y: 100 }, mode: 'open', workAreas: virtualAreas, primaryWorkArea: primaryArea });
      check(leftEdgeLayout.side === 'right' && leftEdgeLayout.panel && leftEdgeLayout.panel.top >= 4 && leftEdgeLayout.panel.top + leftEdgeLayout.panel.height <= 1040,
        '多显示器：左侧贴边时面板向右展开并垂直夹取在工作区内', JSON.stringify({ side: leftEdgeLayout.side, panel: leftEdgeLayout.panel }));
    }

    /* 把球移回便于测试/截图的位置（主屏 36% x 18%） */
    {
      const curDbg = qn.getDebugState();
      const target = { x: primaryWa.x + Math.round(primaryWa.width * 0.36), y: primaryWa.y + Math.round(primaryWa.height * 0.18) };
      await syntheticDrag(target.x - curDbg.ballPos.x, target.y - curDbg.ballPos.y);
      const after = qn.getDebugState();
      const cfgAfter = ctx.readConfig();
      details.movedBallPos = { target, got: after.ballPos, saved: cfgAfter.quicknoteBallPos };
      check(after.ballPos.x === target.x && after.ballPos.y === target.y && cfgAfter.quicknoteBallPos.x === target.x && cfgAfter.quicknoteBallPos.y === target.y,
        '拖动到主屏中段并保存位置（供截图与后续交互）', JSON.stringify(details.movedBallPos));
    }

    /* ---------- 打开面板：目标未选校验 / 下拉 / 数量 ---------- */
    await openPanelViaShortcut();
    await sleep(160);
    {
      const dom = await grabDom();
      check(dom.targetValue === '' && dom.placeholder === '先选择要记到的工程，再记一笔…', '打开面板：未检测到当前打开工程时目标为空、不默认最近备注工程', JSON.stringify({ value: dom.targetValue, ph: dom.placeholder }));
      const rawBefore = readNotesFile(projA).raw;
      await setTextarea('未选工程不应保存');
      await pressEnterOnTextarea();
      await sleep(180);
      const dom2 = await grabDom();
      check(dom2.error === '请先选择要记到哪个工程' && !dom2.errorHidden, '未选工程回车：不保存并提示「请先选择要记到哪个工程」', dom2.error);
      check(dom2.textareaInvalid === true && dom2.targetInvalid === true && dom2.activeEl === 'qn-target', '未选工程提示：高亮速记框并聚焦目标下拉', JSON.stringify({ taInvalid: dom2.textareaInvalid, targetInvalid: dom2.targetInvalid, active: dom2.activeEl }));
      check(readNotesFile(projA).raw === rawBefore, '未选工程回车未改动 .project_notes.json');
    }

    /* ---------- 选择目标：placeholder / IME / Shift+Enter / 空白 ---------- */
    const selMain = await selectTarget(A_MAIN_REL);
    check(selMain.ok === true, '目标下拉可选中主工程');
    {
      const dom = await grabDom();
      check(dom.errorHidden === true && dom.textareaInvalid === false && dom.placeholder === '记一笔到「星河汽车_AE_主合成_V05_凯文.aep」…', '选中目标后 placeholder 显示目标工程名并清除错误', JSON.stringify({ ph: dom.placeholder, err: dom.error }));
      const rawBefore = readNotesFile(projA).raw;
      // IME 组合输入中 Enter 不保存
      await setTextarea('输入法组合中');
      await qjs('(function(){ var t=document.getElementById("qn-note-input"); t.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"组合"})); t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:229,which:229,isComposing:true,bubbles:true,cancelable:true})); return true; })()');
      await sleep(180);
      let domNow = await grabDom();
      check(domNow.textareaValue === '输入法组合中' && domNow.error === '' && readNotesFile(projA).raw === rawBefore, 'IME 组合输入中按 Enter 不误保存');
      await qjs('document.getElementById("qn-note-input").dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"组合"}))');
      // Shift+Enter 不保存（换行由 textarea 原生处理）
      const shiftRes = await pressEnterOnTextarea({ shift: true });
      await sleep(140);
      domNow = await grabDom();
      check(shiftRes.prevented === false && domNow.textareaValue === '输入法组合中' && readNotesFile(projA).raw === rawBefore, 'Shift+Enter 不触发保存（保留换行输入）', JSON.stringify(shiftRes));
      // 空白输入拒绝
      await setTextarea('   ');
      await pressEnterOnTextarea();
      await sleep(160);
      domNow = await grabDom();
      check(domNow.error === '请输入要记的内容' && readNotesFile(projA).raw === rawBefore, '空白输入回车拒绝保存并提示', domNow.error);
    }

    /* ---------- 路径越界校验（主进程再次防线） ---------- */
    {
      const outsideOpen = await qjs('window.qnApi.openProjectFolder(' + JSON.stringify(path.dirname(projA)) + ')');
      check(outsideOpen && outsideOpen.ok === false && String(outsideOpen.error || '').indexOf('拒绝越界') >= 0, '打开目录/路径校验：项目根外路径被拒绝', JSON.stringify(outsideOpen));
      const badRel = await qjs('window.qnApi.saveNote({projectPath:' + JSON.stringify(projA) + ',relPath:"..\\\\..\\\\evil.aep",note:"x",kind:"AE"})');
      check(badRel && badRel.ok === false && String(badRel.error || '').indexOf('拒绝越界') >= 0, '速记保存路径校验：工程相对路径越界被拒绝', JSON.stringify(badRel));
      const badProj = await qjs('window.qnApi.saveNote({projectPath:' + JSON.stringify(path.dirname(projA)) + ',relPath:"x.aep",note:"x"})');
      check(badProj && badProj.ok === false, '速记保存项目校验：根目录外项目被拒绝', JSON.stringify(badProj));
      const badActive = await qjs('window.qnApi.setActiveProject(' + JSON.stringify(path.dirname(projA)) + ')');
      check(badActive && badActive.ok === false, '切换激活项目校验：根目录外路径被拒绝', JSON.stringify(badActive));
    }

    /* ---------- 速记追加保存（保留原有多行 / 无时间戳 / noteUpdatedAt / 备忘同步 / 主窗口刷新 / toast） ---------- */
    const appendedText = '追加速记：待确认镜头\n第二行新增';
    const expectedMainNote = A_MAIN_NOTE + '\n' + appendedText;
    {
      const sigBefore = await mjs('window.__pst.notesSignature()');
      const oldItem = findNoteItem(projA, A_MAIN_REL).item;
      await setTextarea(appendedText);
      const enterRes = await pressEnterOnTextarea();
      check(enterRes.prevented === true, '选中目标后 Enter 触发保存（preventDefault）');
      await waitFor(async () => (await qjs('document.getElementById("qn-note-input").value')) === '', '保存后清空输入框', 5000);
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已记到「') === 0; }, '保存成功 toast', 3000).catch(() => {});
      const domAfter = await grabDom();
      const afterFile = findNoteItem(projA, A_MAIN_REL);
      const item = afterFile.item;
      details.savedMainNote = item;
      check(item && item.note === expectedMainNote, '速记追加写入：保留原多行备注并在末尾另起一行追加', JSON.stringify(item && item.note));
      check(item && item.note.indexOf('2026-') < 0 && item.note.indexOf('[') < 0 && item.note === expectedMainNote, '速记追加不带时间戳、不改原文本');
      check(item && item.star === 'main' && item.kind === 'AE', '保存备注保留原 star / kind 字段', JSON.stringify({ star: item && item.star, kind: item && item.kind }));
      check(item && !!item.noteUpdatedAt && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(item.noteUpdatedAt), '备注文本变化时写入秒级 noteUpdatedAt', item && item.noteUpdatedAt);
      check(afterFile.nf.bom === true, '写回保留 .project_notes.json BOM');
      check(domAfter.textareaValue === '' && domAfter.toast.indexOf('已记到「星河汽车_AE_主合成_V05_凯文.aep」') === 0, '保存成功清空输入并 toast「已记到工程名」', JSON.stringify({ toast: domAfter.toast }));
      check(domAfter.recentRows.length === 3 && domAfter.recentRows[0].relPath === winRel(A_MAIN_REL) && domAfter.recentRows[0].summary === '第二行新增' &&
        domAfter.recentRows[0].title === expectedMainNote && domAfter.recentRows[0].time !== '12-17 09:00',
        '保存后最近备注刷新：该工程排第一、摘要取最后一行、title 保留完整备注', JSON.stringify(domAfter.recentRows[0]));
      const memoPath = path.join(projA, '工程备忘.txt');
      const memo = fs.existsSync(memoPath) ? fs.readFileSync(memoPath, 'utf8') : '';
      details.memoSnippet = memo.slice(0, 500);
      check(memo.indexOf('项目重点工程与版本备忘') >= 0 && memo.indexOf('追加速记：待确认镜头') >= 0 && memo.indexOf('第二行新增') >= 0 && memo.indexOf('星河汽车_AE_主合成_V05_凯文.aep') >= 0,
        '保存后同步工程备忘.txt（包含追加内容与工程条目）', memo.slice(0, 160));
      let sigChanged = false;
      try {
        await waitFor(async () => { const s = await mjs('window.__pst.notesSignature()'); sigChanged = s !== sigBefore; return sigChanged; }, '主窗口外部备注同步', 5000);
      } catch (e) {}
      check(sigChanged, '主窗口通过现有 notes:changed 监听刷新最新备注', JSON.stringify({ before: String(sigBefore).length }));
    }

    /* ---------- 超过 2000 字上限拒绝 ---------- */
    {
      const selC4d = await selectTarget(A_C4D_REL);
      check(selC4d.ok, '切换目标到 C4D 重点工程');
      const rawBefore = readNotesFile(projA).raw;
      const beforeItem = findNoteItem(projA, A_C4D_REL).item;
      await setTextarea('超'.repeat(2000));
      await pressEnterOnTextarea();
      await waitFor(async () => (await grabDom()).error.indexOf('2000') >= 0, '超限错误提示', 3000).catch(() => {});
      const dom = await grabDom();
      const afterItem = findNoteItem(projA, A_C4D_REL).item;
      check(dom.error.indexOf('追加后会超过 2000 字上限，请到主窗口整理这条备注') >= 0 && dom.errorHidden === false,
        '追加合并后超过 2000 字拒绝保存并提示去主窗口整理', dom.error);
      check(dom.textareaValue.length === 2000 && dom.textareaInvalid === true, '超限时保留用户输入并高亮速记框');
      check(readNotesFile(projA).raw === rawBefore && afterItem && afterItem.note === beforeItem.note, '超限拒绝时不写入 .project_notes.json');
      await setTextarea('');
    }

    /* ---------- 未激活项目 / 无工程项目的拒绝与切换 ---------- */
    await ensurePanelClosed();
    await openPanelViaShortcut();
    {
      // 通过主窗口 IPC 清除激活项目
      const clr = await mjs('window.api.clearActiveProject()');
      check(clr && clr.ok === true, '清除激活项目（保留项目与设置）');
      await waitQState(s => !s.active, '速记面板进入未激活项目态');
      await sleep(200);
      const dom = await grabDom();
      check(dom.projName === '未激活项目' && dom.projIdHidden === true && dom.inactiveHidden === false && dom.inactiveText.indexOf('切换激活项目') >= 0, '未激活时头部与提示引导选择项目', JSON.stringify({ name: dom.projName, hint: dom.inactiveText }));
      check(dom.pathText === '未选择项目' && dom.pathEmpty === true && dom.openFolderDisabled === true && dom.copyPathDisabled === true, '未激活时路径行禁用打开目录/复制路径');
      check(dom.ballInactive === true && dom.ballChar === '?' && dom.dotHidden === true, '未激活时球面显示虚线风格「?」且无绿点', JSON.stringify({ char: dom.ballChar, inactive: dom.ballInactive, dotHidden: dom.dotHidden }));
      check(dom.targetDisabled === true && dom.targetValue === '' && dom.placeholder === '先选择要记到的工程，再记一笔…' && dom.homeDisabled === true, '未激活时目标下拉禁用、placeholder 提示、主页按钮禁用', JSON.stringify({ targetDisabled: dom.targetDisabled, ph: dom.placeholder }));
      const rawBefore = readNotesFile(projA).raw;
      await setTextarea('未激活不应保存');
      const preEnter = await grabDom();
      const enterInactive = await pressEnterOnTextarea();
      await sleep(180);
      const dom2 = await grabDom();
      const stInactive = await qstate();
      check(dom2.error === '请先选择要记到哪个工程' && dom2.textareaInvalid === true && dom2.activeEl === 'qn-switch-btn' && readNotesFile(projA).raw === rawBefore,
        '未激活回车拒绝保存并引导到切换激活项目', JSON.stringify({ err: dom2.error, active: dom2.activeEl, panelHidden: dom2.panelHidden, errorHidden: dom2.errorHidden, taInvalid: dom2.textareaInvalid, rawSame: readNotesFile(projA).raw === rawBefore, prevented: enterInactive, preActive: preEnter.activeEl, prePanelHidden: preEnter.panelHidden, statePanelOpen: stInactive.panelOpen, stateActive: stInactive.active && stInactive.active.id, qnError: await qjs('window.__qn.error()') }));
      // 打开切换菜单
      await qjs('document.getElementById("qn-switch-btn").click()');
      await sleep(100);
      const menuDom = await grabDom();
      check(menuDom.menuHidden === false && menuDom.menuItems.length === 4 && menuDom.switchExpanded === 'true', '切换激活项目菜单列出全部 4 个项目', JSON.stringify(menuDom.menuItems));
      const switched = await chooseActive(projA);
      check(switched.active && switched.active.id === 'P201', '通过头部菜单切回激活项目 P201', JSON.stringify(switched.active));
      const cfgNow = ctx.readConfig();
      check(path.resolve(cfgNow.lastProjectPath) === path.resolve(projA) && cfgNow.noActiveProject !== true, '切换激活项目写入 config.lastProjectPath 语义', cfgNow.lastProjectPath);
      const domAfter = await grabDom();
      check(domAfter.projName === '星河汽车TVC' && domAfter.ballInactive === false && domAfter.dotHidden === false, '切回后头部/球面恢复激活项目显示');
    }
    {
      // 项目里没有扫描到工程
      await chooseActive(projC);
      await waitQState(s => s.active && s.active.id === 'P203', '切换到无工程项目 P203');
      await sleep(200);
      const dom = await grabDom();
      check(dom.targetDisabled === true && dom.targetOptions.length === 1 && dom.targetOptions[0].text === '当前项目还没有扫描到工程' && dom.placeholder === '当前项目还没有扫描到工程',
        '项目无工程：下拉禁用并提示当前项目还没有扫描到工程', JSON.stringify({ opts: dom.targetOptions, ph: dom.placeholder }));
      check(dom.recentRows.length === 0 && dom.chips.length === 0 && dom.recentRows !== null, '无工程项目最近备注为空、快捷打开为空');
      const rawBefore = readNotesFile(projC).raw;
      await setTextarea('无工程不应保存');
      await pressEnterOnTextarea();
      await sleep(160);
      const dom2 = await grabDom();
      check(dom2.error === '当前项目还没有扫描到工程' && readNotesFile(projC).raw === rawBefore, '无工程项目回车拒绝保存并提示', dom2.error);
      const back = await chooseActive(projA);
      check(back.active && back.active.id === 'P201', '通过菜单切回 P201');
      await sleep(160);
    }

    /* ---------- 三端上报：命中当前工程 / 多宿主最近 / 文件删除回退 / TTL 过期 / 未受管 / 其他项目 ---------- */
    clearStatuses();
    await sleep(350);
    {
      // 写入 AE 状态指向 A 主工程
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      const st = await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', 'AE 上报命中当前激活项目', 6000);
      await sleep(240);
      const dom = await grabDom();
      details.currentActive = st.currentOpen;
      check(st.currentOpen.status === 'active' && st.currentOpen.fileName === '星河汽车_AE_主合成_V05_凯文.aep' && st.currentOpen.engine === undefined, 'AE 上报命中当前激活项目主工程', JSON.stringify(st.currentOpen));
      check(dom.currentClass.indexOf('is-active') >= 0 && dom.currentText.indexOf('当前工程：星河汽车_AE_主合成_V05_凯文.aep') >= 0 && dom.currentText.indexOf('AE 当前打开') >= 0 && dom.currentText.indexOf('当前工程') === 0,
        '当前工程行（激活命中）：绿色当前工程 + AE 当前打开', dom.currentText);
      check(dom.targetValue === winRel(A_MAIN_REL), '命中当前打开工程时默认选中该工程', dom.targetValue);
      check(dom.placeholder === '记一笔到「星河汽车_AE_主合成_V05_凯文.aep」…', '默认目标对应 placeholder 显示工程名', dom.placeholder);
      check(dom.targetOptions.some(o => o.value === winRel(A_MAIN_REL) && o.text.indexOf('主工程 · ') === 0 && o.text.indexOf('· 当前打开') > 0), '目标下拉命中项带 主工程 + 当前打开 标识', JSON.stringify(dom.targetOptions));
      check(dom.chips.some(c => c.relPath === winRel(A_MAIN_REL) && c.current === true) && dom.chips.filter(c => c.current).length === 1, '快捷打开 chips 当前打开工程高亮', JSON.stringify(dom.chips));
      check(dom.ballChar === '星' && dom.dotHidden === false, '有激活项目时球面显示首字 + 绿点（上报后保持）');
    }

    /* 多宿主取最近活动 */
    {
      const aeTs = Date.now();
      writeStatus('ae', relToFull(projA, A_MAIN_REL), aeTs);
      await sleep(220);
      // 较旧的 C4D 不应覆盖较新的 AE
      writeStatus('c4d', relToFull(projA, A_C4D_REL), aeTs - 3000);
      await sleep(500);
      let st = await qstate();
      check(st.currentOpen && st.currentOpen.status === 'active' && st.currentOpen.host === 'ae' && st.currentOpen.fileName === '星河汽车_AE_主合成_V05_凯文.aep',
        '多宿主：较旧的 C4D 上报不覆盖较新的 AE 活动', JSON.stringify({ host: st.currentOpen && st.currentOpen.host, file: st.currentOpen && st.currentOpen.fileName }));
      // 新的 C4D 覆盖 AE
      await sleep(180);
      writeStatus('c4d', relToFull(projA, A_C4D_REL), Date.now());
      const stC4d = await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'c4d', 'C4D 成为最近活动', 5000);
      await sleep(220);
      let dom = await grabDom();
      check(stC4d.currentOpen.fileName === '星河汽车_CG_产品镜头_V03_凯文.c4d', '多宿主：新的 C4D 上报覆盖 AE 为当前打开', JSON.stringify(stC4d.currentOpen));
      check(dom.currentText.indexOf('当前工程：星河汽车_CG_产品镜头_V03_凯文.c4d') >= 0 && dom.currentText.indexOf('C4D 当前打开') >= 0, '当前工程行显示 C4D 当前打开', dom.currentText);
      check(dom.targetValue === winRel(A_C4D_REL), '切换到 C4D 当前打开工程后默认目标随之切换', dom.targetValue);
      check(dom.chips.some(c => c.relPath === winRel(A_C4D_REL) && c.current) && dom.chips.filter(c => c.current).length === 1, 'C4D 当前打开对应 chip 高亮');
      // 写入 Blender 更新 -> Blender 胜出
      await sleep(160);
      writeStatus('blender', relToFull(projA, A_BL_REL), Date.now());
      const stBl = await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'blender', 'Blender 成为最近活动', 5000);
      await sleep(220);
      dom = await grabDom();
      check(stBl.currentOpen.fileName === '星河汽车_BL_灯光_V02_凯文.blend' && dom.currentText.indexOf('Blender 当前打开') >= 0, '多宿主：Blender 上报显示 Blender 当前打开', dom.currentText);
      check(dom.targetValue === winRel(A_BL_REL), 'Blender 当前打开成为默认目标', dom.targetValue);
      // 删除 Blender 状态文件 -> 回退 C4D
      removeStatus('blender');
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'c4d', '删除 Blender 状态回退 C4D', 5000);
      await sleep(200);
      dom = await grabDom();
      check(dom.currentText.indexOf('C4D 当前打开') >= 0 && dom.targetValue === winRel(A_C4D_REL), '删除 Blender 状态文件后回退到仍在心跳的 C4D', dom.currentText);
      // 写入过期时间戳的 Blender 状态：应被 TTL 过滤
      writeStatus('blender', relToFull(projA, A_MAIN_REL), Date.now() - 12000);
      await sleep(550);
      let stStale = await qstate();
      check(stStale.currentOpen && stStale.currentOpen.host === 'c4d' && stStale.currentOpen.fileName === '星河汽车_CG_产品镜头_V03_凯文.c4d', '超过 TTL 的状态文件不参与当前打开判断', JSON.stringify({ host: stStale.currentOpen && stStale.currentOpen.host, eff: qn.getDebugState().effectiveStatus && qn.getDebugState().effectiveStatus.host }));
      // 聚焦回正常：重新写 AE 与 C4D 新鲜时间，删除 Blender
      removeStatus('blender');
      writeStatus('c4d', relToFull(projA, A_C4D_REL), Date.now());
      await sleep(150);
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.host === 'ae' && s.currentOpen.fileName === '星河汽车_AE_主合成_V05_凯文.aep', '刷新 AE 为当前打开', 5000);
      await sleep(180);
    }

    /* 未受管路径 / 文件不存在视为未检测到 + 文件删除回退 */
    {
      const outsideDir = path.join(path.dirname(projA), '..', 'outside');
      fs.mkdirSync(outsideDir, { recursive: true });
      const ghost = path.join(outsideDir, 'ghost.aep');
      fs.writeFileSync(ghost, 'ghost\n', 'utf8');
      writeStatus('blender', ghost, Date.now());
      await sleep(450);
      let st = await qstate();
      let dbg = qn.getDebugState();
      check(dbg.effectiveStatus && dbg.effectiveStatus.host === 'blender' && st.currentOpen.status === 'none', '上报路径不属于任何受管项目：有效状态存在但当前打开视为未检测到', JSON.stringify({ eff: dbg.effectiveStatus, cur: st.currentOpen }));
      await sleep(160);
      const dom = await grabDom();
      check(dom.currentClass.indexOf('is-none') >= 0 && dom.currentText === '未检测到当前打开的工程' && dom.targetValue === '', '未受管路径下回退为未检测到，不猜测项目且目标置空', JSON.stringify({ current: dom.currentText, target: dom.targetValue }));
      // 删除 ghost 文件：状态应被 fileExists 过滤并回退到仍在有效期内的 AE
      fs.unlinkSync(ghost);
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '上报文件删除后回退上一有效宿主', 6000);
      await sleep(180);
      check((await qstate()).currentOpen.fileName === '星河汽车_AE_主合成_V05_凯文.aep', '上报文件被删除后回退到仍有效的 AE 上报');
    }

    /* 其他项目上报：只显示提示，不自动改激活项目；点击「切换激活项目 →」才切换 */
    {
      clearStatuses();
      const bMainFull = relToFull(projB, B_MAIN_REL);
      writeStatus('c4d', bMainFull, Date.now());
      const stOther = await waitQState(s => s.currentOpen && s.currentOpen.status === 'other', '其他项目上报进入提示态', 6000);
      await sleep(260);
      const dom = await grabDom();
      const cfgBefore = ctx.readConfig();
      details.otherOpen = stOther.currentOpen;
      check(stOther.currentOpen.projectId === 'P202' && stOther.currentOpen.projectName === '新岚科技产品片' && stOther.active && stOther.active.id === 'P201',
        '其他项目上报：归属项目/提示字段正确且激活项目仍为 P201', JSON.stringify(stOther.currentOpen));
      check(dom.currentClass.indexOf('is-other') >= 0 && dom.currentMainText === '当前打开：新岚科技_AE_主合成_V03_凯文.aep（C4D），属于《新岚科技产品片》',
        '当前工程行（其他项目）：黄色提示 当前打开工程（host）属于《项目名》', JSON.stringify({ main: dom.currentMainText, cls: dom.currentClass }));
      check(dom.currentSwitchText === '切换激活项目 →' && path.resolve(dom.currentSwitchProjectPath) === path.resolve(projB), '提示旁提供「切换激活项目 →」按钮（目标项目 B）', dom.currentSwitchText);
      check(path.resolve(cfgBefore.lastProjectPath) === path.resolve(projA), '未点击切换前 config.lastProjectPath 未被自动改动', cfgBefore.lastProjectPath);
      check((await mjs('window.__pst.stateActive() && window.__pst.stateActive().id')) === 'P201', '未点击切换前主窗口激活项目仍为 P201');
      check(dom.targetValue === '' && dom.placeholder === '先选择要记到的工程，再记一笔…' && dom.chips.every(c => !c.current),
        '其他项目上报时不默认锁它为目标（目标仍需手选，chips 不高亮）', JSON.stringify({ target: dom.targetValue, ph: dom.placeholder }));
      const rawA = readNotesFile(projA).raw;
      const rawB = readNotesFile(projB).raw;
      await setTextarea('其他项目上报不应自动记录');
      await pressEnterOnTextarea();
      await sleep(180);
      const domErr = await grabDom();
      check(domErr.error === '请先选择要记到哪个工程' && readNotesFile(projA).raw === rawA && readNotesFile(projB).raw === rawB, '其他项目上报且未手选目标时回车拒绝保存，不写入任何项目');
      // 点击提示按钮才切换
      await qjs('document.querySelector(".qn-cur-switch").click()');
      const stSwitched = await waitQState(s => s.active && s.active.id === 'P202' && s.currentOpen && s.currentOpen.status === 'active', '点击提示按钮切换激活项目到 B', 6000);
      await sleep(240);
      const dom2 = await grabDom();
      const cfgAfter = ctx.readConfig();
      check(path.resolve(cfgAfter.lastProjectPath) === path.resolve(projB) && cfgAfter.noActiveProject !== true, '点击「切换激活项目 →」写入 config.lastProjectPath=B', cfgAfter.lastProjectPath);
      check(dom2.projName === '新岚科技产品片' && dom2.projId === 'P202' && dom2.currentClass.indexOf('is-active') >= 0 && dom2.currentText.indexOf('当前工程：新岚科技_AE_主合成_V03_凯文.aep') >= 0 && dom2.currentText.indexOf('C4D 当前打开') >= 0,
        '切换后：头部更新为 B，当前工程行变为绿色当前工程（C4D 当前打开）', JSON.stringify({ name: dom2.projName, cur: dom2.currentText }));
      check(dom2.targetValue === winRel(B_MAIN_REL) && dom2.placeholder === '记一笔到「新岚科技_AE_主合成_V03_凯文.aep」…', '切换后默认目标即当前打开工程 B 主工程', dom2.targetValue);
      check(dom2.recentRows.length === 2 && dom2.recentRows[0].summary === 'B主工程备注' && dom2.recentRows[1].summary === 'B重点渲染', '切换激活项目后最近备注来自 B 项目并按时间倒序', JSON.stringify(dom2.recentRows.map(r => r.summary)));
      let mainActiveSynced = false;
      try {
        await waitFor(async () => { mainActiveSynced = (await mjs('window.__pst.stateActive() && window.__pst.stateActive().id')) === 'P202'; return mainActiveSynced; }, '主窗口同步激活项目 B', 4000);
      } catch (e) {}
      check(mainActiveSynced, '速记面板切换激活项目后主窗口同步激活项目（app:activeChanged）');
      // 切回 A（此时 C4D 上报仍指向 B 文件 -> 回到其他项目提示）
      const stBack = await chooseActive(projA);
      await sleep(260);
      check(stBack.active && stBack.active.id === 'P201' && stBack.currentOpen && stBack.currentOpen.status === 'other', '菜单切回 A 后其他项目上报重新显示为提示', JSON.stringify(stBack.currentOpen));
      // 把上报切回 A 主工程，进入后续测试
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.active && s.active.id === 'P201' && s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '上报切回 A 主工程', 6000);
      removeStatus('c4d');
      await sleep(240);
    }

    /* 超时无心跳自动过期：写新鲜 AE，等待 TTL 过期后按未检测到处理 */
    {
      clearStatuses();
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '过期测试前置：AE 当前打开', 5000);
      const t0 = Date.now();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '心跳超时后回退未检测到', 13000);
      const elapsed = Date.now() - t0;
      details.ttlExpiryMs = elapsed;
      await sleep(220);
      const dom = await grabDom();
      check(elapsed >= 6500 && dom.currentClass.indexOf('is-none') >= 0 && dom.currentText === '未检测到当前打开的工程', '上报心跳超时（TTL）后按「未检测到」处理', JSON.stringify({ elapsed }));
      check(dom.targetValue === '', '超时后默认目标随之清空（不默认最近备注工程）', dom.targetValue);
    }

    /* ---------- 最近备注：只改星标不改变排序（noteUpdatedAt 生效）；同一工程只占 1 条 ---------- */
    {
      // 此时面板仍打开（active A，当前 none，最近备注前 3 = [A_MAIN(now), C4D(12-16), ALT(12-15)]）
      const beforeRows = (await grabDom()).recentRows;
      check(beforeRows.length === 3 && beforeRows[0].relPath === winRel(A_MAIN_REL) && beforeRows[1].relPath === winRel(A_C4D_REL) && beforeRows[2].relPath === winRel(A_ALT_REL),
        '星标测试前最近备注顺序正确（追加保存的 A 主工程排第一）', JSON.stringify(beforeRows.map(r => r.relPath)));
      const altOld = findNoteItem(projA, A_ALT_REL).item;
      const markRes = await mjs('window.api.setMark({projectPath:' + JSON.stringify(projA) + ',relPath:' + JSON.stringify(winRel(A_ALT_REL)) + ',mark:"main",kind:"AE",baseMark:""})');
      check(markRes && markRes.ok === true, '主窗口把 A 备选工程改标记为主工程（只改星标）', JSON.stringify(markRes && { ok: markRes.ok, error: markRes.error }));
      await sleep(360);
      const afterRows = (await grabDom()).recentRows;
      const altNew = findNoteItem(projA, A_ALT_REL).item;
      details.starOnly = { altOld, altNew, beforeRows: beforeRows.map(r => ({ rel: r.relPath, time: r.time })), afterRows: afterRows.map(r => ({ rel: r.relPath, time: r.time, markTag: r.markTag })) };
      check(afterRows.length === 3 && afterRows[0].relPath === winRel(A_MAIN_REL) && afterRows[1].relPath === winRel(A_C4D_REL) && afterRows[2].relPath === winRel(A_ALT_REL),
        '只改星标后最近备注排序不变（旧备注不会被顶到最前）', JSON.stringify(afterRows.map(r => r.relPath)));
      check(afterRows[2].markTag === '主工程' && afterRows[2].time === beforeRows[2].time && afterRows[2].summary === '备选合成',
        '改主工程标记后行内标签更新但备注时间/摘要不变', JSON.stringify(afterRows[2]));
      check(altNew && altNew.star === 'main' && altNew.noteUpdatedAt === '2026-12-15 11:00' && altNew.updatedAt !== altOld.updatedAt,
        '星标变化刷新 updatedAt 但保留旧 noteUpdatedAt（旧数据回填）', JSON.stringify({ updatedAt: altNew && altNew.updatedAt, noteUpdatedAt: altNew && altNew.noteUpdatedAt, oldUpdatedAt: altOld.updatedAt }));
      const domChips = await grabDom();
      check(domChips.chips.length === 4 && domChips.chips.some(c => c.relPath === winRel(A_ALT_REL) && c.text.indexOf('主工程') >= 0), '改为重点/主工程后快捷打开 chips 同步新增', JSON.stringify(domChips.chips));
    }
    {
      // 同一工程多条只占 1 条：临时向 A 的 .project_notes.json 写入重复工程条目（保留 BOM），切换激活项目强制刷新后恢复
      const nf = readNotesFile(projA);
      const backupRaw = nf.raw;
      const dupItem = {
        relPath: winRel(A_ALT_REL),
        kind: 'AE',
        star: 'main',
        note: '重复工程第二条备注（应只占一行并取较新）',
        updatedAt: '2026-12-19 00:05:00',
        noteUpdatedAt: '2026-12-19 00:05:00'
      };
      const dupObj = JSON.parse(JSON.stringify(nf.obj));
      dupObj.items.push(dupItem);
      fs.writeFileSync(path.join(projA, '.project_notes.json'), (nf.bom ? '\uFEFF' : '') + JSON.stringify(dupObj, null, 2) + '\n', 'utf8');
      try {
        await chooseActive(projB);
        await chooseActive(projA);
        await waitFor(async () => (await qstate()).active && (await qstate()).active.id === 'P201', '切回 A 刷新重复备注');
        await sleep(260);
        const dom = await grabDom();
        const altRows = dom.recentRows.filter(r => r.relPath === winRel(A_ALT_REL));
        details.duplicateRecent = { rows: dom.recentRows.map(r => ({ rel: r.relPath, summary: r.summary, time: r.time })), altCount: altRows.length };
        check(dom.recentRows.length <= 3 && dom.recentRows.length === 3, '最近备注最多 3 条', String(dom.recentRows.length));
        check(altRows.length === 1, '同一工程在 .project_notes.json 多条时最近备注只占 1 条', JSON.stringify(dom.recentRows.map(r => r.relPath)));
        check(altRows.length === 1 && altRows[0].summary === '重复工程第二条备注（应只占一行并取较新）', '同一工程多条取较新备注展示', JSON.stringify(altRows[0]));
      } finally {
        fs.writeFileSync(path.join(projA, '.project_notes.json'), backupRaw, 'utf8');
      }
      await chooseActive(projB);
      await chooseActive(projA);
      await waitFor(async () => (await qstate()).active && (await qstate()).active.id === 'P201', '恢复备注后切回 A');
      await sleep(260);
      const restored = (await grabDom()).recentRows;
      check(restored.length === 3 && restored[2].relPath === winRel(A_ALT_REL) && restored[2].summary === '备选合成', '恢复临时重复测试数据后最近备注还原', JSON.stringify(restored.map(r => r.summary)));
    }

    /* ---------- 快捷打开 chips：点击用现有打开工程方式打开 ---------- */
    await sleep(120);
    {
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', 'chips 测试前恢复当前打开 A 主工程', 5000);
      await sleep(220);
      const dom = await grabDom();
      check(dom.chips.length === 4 && dom.chips.some(c => c.relPath === winRel(A_MAIN_REL) && c.current === true) &&
        dom.chips.some(c => c.relPath === winRel(A_C4D_REL) && c.current === false) && dom.chips.some(c => c.relPath === winRel(A_BL_REL) && c.text.indexOf('重点') >= 0) &&
        dom.chips.some(c => c.relPath === winRel(A_ALT_REL) && c.text.indexOf('主工程') >= 0),
        '快捷打开 chips 含主工程/重点标记且当前打开工程高亮', JSON.stringify(dom.chips));
      global.__pstQuicknoteLastOpened = null;
      const c4dChipClicked = await qjs('(function(){ var c=Array.prototype.find.call(document.querySelectorAll(".qn-chip"),function(n){return n.dataset.relPath===' + JSON.stringify(winRel(A_C4D_REL)) + ';}); if(!c) return false; c.click(); return true; })()');
      await sleep(240);
      const opened = global.__pstQuicknoteLastOpened;
      details.openedEngineering = opened;
      check(c4dChipClicked && opened && opened.type === 'engineering' && path.resolve(opened.path) === path.resolve(relToFull(projA, A_C4D_REL)) && path.resolve(opened.projectPath) === path.resolve(projA),
        '点击快捷打开 chip 走现有打开工程方式（主进程校验后打开对应工程文件）', JSON.stringify(opened));
      const afterChip = await grabDom();
      check(afterChip.toastErr === false && afterChip.error === '', '打开工程不产生错误提示', JSON.stringify({ toast: afterChip.toast, toastErr: afterChip.toastErr, error: afterChip.error, errorHidden: afterChip.errorHidden, panelHidden: afterChip.panelHidden }));
      // 页头路径行：打开目录 / 复制路径
      global.__pstQuicknoteLastOpened = null;
      await qjs('document.getElementById("qn-open-folder").click()');
      await sleep(200);
      check(global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'folder' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(projA),
        '路径行「打开目录」打开当前激活项目目录', JSON.stringify(global.__pstQuicknoteLastOpened));
      await qjs('document.getElementById("qn-copy-path").click()');
      await waitFor(async () => { try { return clipboard.readText() === path.resolve(projA); } catch (e) { return false; } }, '复制项目路径到剪贴板', 2500).catch(() => {});
      let clipNow = '';
      try { clipNow = clipboard.readText(); } catch (e) {}
      const domCopy = await grabDom();
      check(path.resolve(clipNow) === path.resolve(projA) && domCopy.toast.indexOf('已复制项目路径') >= 0, '路径行「复制路径」写入剪贴板并提示', JSON.stringify({ clip: clipNow, toast: domCopy.toast }));
    }

    /* ---------- 最近备注点击 → 主窗口项目详情并尽量定位工程；底栏导航 ---------- */
    {
      // 隐藏主窗口，点击最近备注应显示主窗口
      win.hide();
      await sleep(180);
      const rowClicked = await qjs('(function(){ var r=document.querySelector(".qn-recent-row"); if(!r) return false; r.click(); return {rel:r.dataset.relPath}; })()');
      check(!!rowClicked, '点击最近备注第一行', JSON.stringify(rowClicked));
      let navOk = false;
      try {
        await waitFor(async () => {
          const page = await mjs('window.__pst.pageName()');
          const dp = await mjs('window.__pst.detailPathValue()');
          const sel = await mjs('window.__pst.detailSelectedKey()');
          const wantKey = relToFull(projA, A_MAIN_REL);
          navOk = page === 'detail' && path.resolve(String(dp || '')) === path.resolve(projA) && String(sel || '').toLowerCase() === String(wantKey).toLowerCase();
          return navOk;
        }, '主窗口定位到工程详情并选中备注对应工程', 7000);
      } catch (e) {}
      check(navOk, '点击最近备注：切到主窗口项目详情并选中对应工程', JSON.stringify({ page: await mjs('window.__pst.pageName()'), dp: await mjs('window.__pst.detailPathValue()'), sel: await mjs('window.__pst.detailSelectedKey()') }));
      check(win.isVisible() === true, '点击最近备注后主窗口显示在桌面', win.isVisible());
      await waitFor(async () => (await qstate()).panelOpen === false, '导航后速记面板收起', 3000).catch(() => {});
      check((await qstate()).panelOpen === false, '点击最近备注导航后收起速记面板');

      // 打开项目主页 →
      await openPanelViaShortcut();
      await qjs('document.getElementById("qn-open-home").click()');
      let homeOk = false;
      try {
        await waitFor(async () => {
          const page = await mjs('window.__pst.pageName()');
          const dp = await mjs('window.__pst.detailPathValue()');
          homeOk = page === 'detail' && path.resolve(String(dp || '')) === path.resolve(projA);
          return homeOk;
        }, '底栏打开项目主页到主窗口项目详情', 6000);
      } catch (e) {}
      check(homeOk && win.isVisible() === true && (await qstate()).panelOpen === false, '底栏「打开项目主页 →」切主窗口到当前项目详情并收起面板');

      // 全部项目 · N
      await openPanelViaShortcut();
      const domAll = await grabDom();
      check(domAll.allText === '全部项目 · 4', '全部项目按钮显示总数', domAll.allText);
      await qjs('document.getElementById("qn-open-all").click()');
      let allOk = false;
      try {
        await waitFor(async () => { allOk = (await mjs('window.__pst.pageName()')) === 'all'; return allOk; }, '底栏全部项目切主窗口到全部项目页', 6000);
      } catch (e) {}
      check(allOk && win.isVisible() === true && (await qstate()).panelOpen === false, '底栏「全部项目 · N」切主窗口到全部项目页并收起面板');
    }

    /* ---------- 主题 / 强调色真实截图 + 布局溢出审计（含长项目名/长工程名/长备注/大字号） ---------- */
    {
      // 恢复 A + 当前打开 A 主工程，面板打开
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await sleep(200);
      if (!(await qstate()).panelOpen) await openPanelViaShortcut();
      const b = qn.getDebugState().windowBounds;
      const bgSeen = {};
      const accentSeen = {};
      for (const theme of ['light', 'dark']) {
        for (const accent of ['jade', 'indigo', 'graphite']) {
          const r = await mjs('window.api.setUiSettings({theme:' + JSON.stringify(theme) + ',accent:' + JSON.stringify(accent) + ',fontSize:"standard",density:"standard"})');
          await waitFor(async () => {
            const s = await qstate();
            return s && s.appearance && s.appearance.theme === theme && s.appearance.accent === accent;
          }, '应用外观 ' + theme + '/' + accent, 4000);
          await sleep(240);
          const dom = await grabDom();
          const bg = await qjs('getComputedStyle(document.getElementById("qn-panel")).backgroundColor');
          const ac = await qjs('getComputedStyle(document.getElementById("qn-panel")).getPropertyValue("--qn-accent").trim()');
          bgSeen[theme] = bgSeen[theme] || bg;
          accentSeen[accent] = accentSeen[accent] || ac;
          check(dom.theme === theme && dom.accent === accent && dom.app.theme === theme && dom.app.accent === accent,
            '外观跟随主程序：' + theme + ' / ' + accent + ' 应用到速记面板', JSON.stringify({ domTheme: dom.theme, domAccent: dom.accent, bg, ac }));
          const audit = await auditLayout(theme + '_' + accent);
          check(audit.ok, '布局审计（' + theme + '/' + accent + '）：无横向溢出', JSON.stringify(audit.over));
          const shot = await captureBallPng('quicknote-' + theme + '-' + accent + '.png');
          check(shot.bytes > 2000 && shot.width > 360, '真实截图：' + theme + ' / ' + accent, JSON.stringify(shot));
        }
      }
      details.themeAudit = { backgrounds: bgSeen, accents: accentSeen };
      check(bgSeen.light !== bgSeen.dark && bgSeen.light && bgSeen.dark, '浅色 / 深色面板背景随主题切换', JSON.stringify(bgSeen));
      check(new Set(Object.values(accentSeen)).size === 3, 'jade / indigo / graphite 三种强调色令牌各不相同', JSON.stringify(accentSeen));

      // 大字号 + 宽松间距 + 长项目名/长工程名/长备注
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"xlarge",density:"relaxed"})');
      const longProj = (await qstate()).projects.find(p => p.id === 'P204');
      await chooseActive(longProj.path);
      await waitQState(s => s.active && s.active.id === 'P204', '切到超长名称项目 P204');
      writeStatus('ae', relToFull(projD, D_LONG_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.fileName === '超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文.aep', 'P204 当前打开命中', 6000);
      await sleep(360);
      const domLong = await grabDom();
      check(domLong.projName.indexOf('超长项目名称') === 0 && domLong.currentText.indexOf('当前工程：超长项目名称_超长工程文件名') >= 0, '长项目名/长工程名在面板内正确显示（CSS 截断处理）');
      const auditLong = await auditLayout('long_xlarge');
      check(auditLong.ok, '长项目名 + 长工程名 + 长备注 + xlarge/relaxed：无溢出', JSON.stringify(auditLong.over));
      check(auditLong.projName && auditLong.projName.textOverflow === 'ellipsis' && auditLong.projName.overflowX === 'hidden' && auditLong.projName.whiteSpace === 'nowrap',
        '长项目名使用单行省略截断', JSON.stringify(auditLong.projName));
      check(auditLong.recentSummary && auditLong.recentSummary.textOverflow === 'ellipsis' && auditLong.recentSummary.whiteSpace === 'nowrap',
        '长备注摘要使用单行省略截断（完整内容在 title/悬浮）', JSON.stringify(auditLong.recentSummary));
      const longShot = await captureBallPng('quicknote-long-xlarge.png');
      check(longShot.bytes > 2000, '长文本 + 大字号截图已保存', JSON.stringify(longShot));

      // dark + indigo + compact 审计
      await mjs('window.api.setUiSettings({theme:"dark",accent:"indigo",fontSize:"compact",density:"compact"})');
      await sleep(300);
      const auditCompact = await auditLayout('long_dark_compact');
      check(auditCompact.ok && auditCompact.theme === 'dark' && auditCompact.density === 'compact', '深色 + indigo + compact 密度无溢出', JSON.stringify(auditCompact.over));

      // 浅色/深色关闭态悬浮球截图（球本身也清晰可辨）
      await ensurePanelClosed();
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard"})');
      await sleep(300);
      const ballLight = await captureBallPng('quicknote-ball-light.png');
      check(ballLight.bytes > 500 && ballLight.width > 0, '浅色关闭态悬浮球截图已保存', JSON.stringify(ballLight));
      await mjs('window.api.setUiSettings({theme:"dark",accent:"jade",fontSize:"standard",density:"standard"})');
      await sleep(300);
      const ballDark = await captureBallPng('quicknote-ball-dark.png');
      check(ballDark.bytes > 500 && ballDark.width > 0, '深色关闭态悬浮球截图已保存', JSON.stringify(ballDark));
      // 恢复浅色默认 + 切回 A（persist 模式验证重启后激活项目与球位置恢复）
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard"})');
      await sleep(200);
      await chooseActive(projA);
      await waitQState(s => s.active && s.active.id === 'P201', '主题截图后切回激活项目 P201');
      await ensurePanelClosed();
      await qjs('(function(){ document.getElementById("qn-root").dispatchEvent(new PointerEvent("pointerleave",{bubbles:false})); return true; })()');
      await sleep(220);
      clearStatuses();
    }

    } finally {
      try { clipboard.writeText(prevClipboard); } catch (e) {}
    }

    return finish();
  } catch (e) {
    check(false, '回归执行异常：' + (e && e.message || e), e && e.stack ? String(e.stack).slice(0, 1200) : String(e));
    try { if (mode === 'main') { /* 清理测试状态，避免残留进程 */ } } catch (err) {}
    return finish();
  }
}

module.exports = { runRegression };
