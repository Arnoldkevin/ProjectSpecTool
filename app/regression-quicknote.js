'use strict';

/* 悬浮球 + 当前工程速记面板 真实 Electron 回归（由 main.js runCapture 在 PST_QUICKNOTE_REG 下调用）。
 * 模式（环境变量 PST_QUICKNOTE_REG）：
 *   - main    完整交互与文件落盘验收 + 主题/强调色/长文本真实截图与溢出审计
 *   - persist 复用 main 的 userData 重启，验证 config.quicknoteBallPos 位置还原
 *   - dpi125 / dpi150  独立 --force-device-scale-factor=1.25 / 1.5 启动，布局不溢出审计 + 截图（各自独立报告）
 * 只操作临时目录（ctx.dir / PST_QUICKNOTE_STATUS_DIR / PST_USER_DATA），不触碰真实用户目录。 */

const fs = require('fs');
const path = require('path');
const electron = require('electron');
const { screen, clipboard } = electron;
const { execFileSync } = require('child_process');

const A_MAIN_REL = '03_AE合成工程/01_主工程文件/星河汽车_AE_主合成_V05_凯文.aep';
const A_MAIN_NOTE = '主工程：最终合成输出\n第二行：客户确认版本';
const A_C4D_REL = '04_CG三维工程/01_三维源工程/星河汽车_CG_产品镜头_V03_凯文.c4d';
const A_ALT_REL = '03_AE合成工程/02_工程素材/星河汽车_AE_备选合成_V01_凯文.aep';
const A_PR_REL = '02_PRO剪辑工程/01_主工程文件/星河汽车_预告版_V02_20261214_凯文.prproj';
const A_BL_REL = '04_CG三维工程/01_三维源工程/星河汽车_BL_灯光_V02_凯文.blend';
const A_BL_CG_REL = '04_CG三维工程/01_三维源工程/星河汽车_CG_灯光_V02_凯文.blend';
const A_TEST_REL = '03_AE合成工程/00_测试草稿/星河汽车_AE_预演小样_V01_凯文.aep';
const A_NONSTD_REL = '04_CG三维工程/01_三维源工程/灯光测试_最终版.c4d';
const A_PR_OLD_REL = '02_PRO剪辑工程/01_主工程文件/星河汽车_花絮剪辑_V03_凯文.prproj';
const B_MAIN_REL = '03_AE合成工程/01_主工程文件/新岚科技_AE_主合成_V03_凯文.aep';
const D_LONG_REL = '03_AE合成工程/01_主工程文件/超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文.aep';
const D_MAIN_PR_REL = '02_PRO剪辑工程/01_主工程文件/超长项目名称_PR主工程剪辑_客户确认最终版本_V12_凯文.prproj';
const D_KEY_C4D_REL = '04_CG三维工程/01_三维源工程/超长项目名称_CG三维产品镜头动画_客户确认最终版本_V20_凯文.c4d';
const D_KEY_BL_REL = '04_CG三维工程/01_三维源工程/超长项目名称_BL灯光渲染输出_客户确认最终版本_V08_凯文.blend';
const D_KEY_AE_REL = '03_AE合成工程/01_主工程文件/超长项目名称_AE片头包装动画_客户确认最终版本_V06_凯文.aep';
const D_KEY_PR2_REL = '02_PRO剪辑工程/01_主工程文件/超长项目名称_PR花絮短视频剪辑_客户确认最终版本_V02_凯文.prproj';
const D_ALT_AE_REL = '03_AE合成工程/02_工程素材/超长项目名称_AE备选合成镜头_客户确认版本_V01_凯文.aep';
const D_QUICK_ORDER = [D_LONG_REL, D_MAIN_PR_REL, D_KEY_C4D_REL, D_KEY_BL_REL, D_KEY_AE_REL, D_KEY_PR2_REL, D_ALT_AE_REL];

/* P201 快捷打开默认按修改时间倒序的 9 条 relPath（同 mtime 用 fileName.localeCompare('zh-CN') 兜底） */
const A_QUICK_ORDER = [A_MAIN_REL, A_C4D_REL, A_ALT_REL, A_BL_REL, A_TEST_REL, A_NONSTD_REL, A_PR_REL, A_BL_CG_REL, A_PR_OLD_REL];
const A_QUICK_FILES = {
  [A_MAIN_REL]: '星河汽车_AE_主合成_V05_凯文.aep',
  [A_C4D_REL]: '星河汽车_CG_产品镜头_V03_凯文.c4d',
  [A_ALT_REL]: '星河汽车_AE_备选合成_V01_凯文.aep',
  [A_PR_REL]: '星河汽车_预告版_V02_20261214_凯文.prproj',
  [A_BL_REL]: '星河汽车_BL_灯光_V02_凯文.blend',
  [A_BL_CG_REL]: '星河汽车_CG_灯光_V02_凯文.blend',
  [A_TEST_REL]: '星河汽车_AE_预演小样_V01_凯文.aep',
  [A_NONSTD_REL]: '灯光测试_最终版.c4d',
  [A_PR_OLD_REL]: '星河汽车_花絮剪辑_V03_凯文.prproj'
};
const A_QUICK_DISPLAY = {
  [A_MAIN_REL]: '主合成 · V05',
  [A_C4D_REL]: '产品镜头 · V03',
  [A_ALT_REL]: '备选合成 · V01',
  [A_PR_REL]: '预告版 · V02',
  [A_BL_REL]: '星河汽车_BL_灯光_V02_凯文',
  [A_BL_CG_REL]: '灯光 · V02',
  [A_TEST_REL]: '预演小样 · V01',
  [A_NONSTD_REL]: '灯光测试_最终版',
  [A_PR_OLD_REL]: '花絮剪辑 · V03'
};

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function winRel(rel) { return String(rel || '').split('/').join('\\'); }
function sameRel(a, b) {
  const norm = s => String(s || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
  return norm(a) === norm(b);
}
function relToFull(projPath, rel) { return path.join(projPath, ...String(rel || '').split('/')); }
function relToFullWin(rel) { return relToFull('', rel); }

/* RC44：生成最小有效 PNG（真实像素），供缩略图 / 产出条 / 基线测试复用。 */
function writeTestPng(file, w, h, rgb) {
  const zlib = require('zlib');
  const table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; }
    return t;
  })();
  const crc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
    return Buffer.concat([len, td, crc]);
  };
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const off = y * (stride + 1);
    raw[off] = 0;
    for (let x = 0; x < w; x++) {
      const p = off + 1 + x * 3;
      const band = Math.floor((x * 6) / w);
      raw[p] = (rgb[0] + band * 10) & 255;
      raw[p + 1] = (rgb[1] + Math.floor((y * 16) / h)) & 255;
      raw[p + 2] = (rgb[2] + band * 7) & 255;
    }
  }
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

/* RC36：读取原生窗口扩展样式（Win32 GetWindowLongPtr(GWL_EXSTYLE)）。WS_EX_TOOLWINDOW(0x80) 由
 * BrowserWindow type:'toolbar' 提供，从窗口样式层面保证悬浮球窗口不进入任务栏 / Alt+Tab / 窗口预览。 */
let qnExTypeSeq = 0;
function winExStyle(win) {
  try {
    if (process.platform !== 'win32') return { ok: false, reason: 'non-win32' };
    if (!win || win.isDestroyed()) return { ok: false, reason: 'no-window' };
    const buf = win.getNativeWindowHandle();
    const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : String(buf.readUInt32LE(0));
    const typeName = 'WinEx' + (++qnExTypeSeq) + '_' + Date.now();
    const ps = '$sig = \'[DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);\'; ' +
      'Add-Type -MemberDefinition $sig -Name ' + typeName + ' -Namespace PstQn | Out-Null; ' +
      '$ex = [PstQn.' + typeName + ']::GetWindowLongPtr([IntPtr][Int64]' + hwnd + ', -20).ToInt64(); ' +
      'Write-Output ("EX=" + $ex)';
    const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 20000 }).trim();
    const m = /EX=(-?\d+)/.exec(out);
    if (!m) return { ok: false, error: out.slice(0, 200) };
    const ex = Number(m[1]);
    return { ok: true, hwnd, ex: '0x' + (ex >>> 0).toString(16), toolWindow: (ex & 0x80) !== 0, appWindow: (ex & 0x40000) !== 0 };
  } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
}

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
    destroyWhiteProbe();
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
  let pwin = null;
  function panelWindow() {
    const w = qn && typeof qn.getPanelWindow === 'function' ? qn.getPanelWindow() : null;
    if (w && !w.isDestroyed()) pwin = w;
    return pwin;
  }
  async function bjs(code) {
    const w = ballWindow();
    if (!w) throw new Error('悬浮球窗口不存在');
    return await w.webContents.executeJavaScript(code, true);
  }
  async function pjs(code) {
    const w = panelWindow();
    if (!w) throw new Error('速记面板窗口不存在');
    return await w.webContents.executeJavaScript(code, true);
  }
  /* RC46 两窗口路由：只涉及球窗口元素 / 球调试 API 的脚本进悬浮球窗口；其余（面板 DOM / 面板调试 API）进面板窗口。
   * 面板窗口返回的 transition 对象会合并球窗口 transition 的球侧字段（ballOpacity / ballWrapRect / ballRect / holdBall 等）。 */
  const BALL_CODE_RE = /qn-ball|__qn\.(?:ball|ballRect|unread|ballVisible|ballWrapDisplay)\b/;
  const BALL_TR_KEYS = ['ballVisibility', 'ballOpacity', 'ballTransform', 'ballAnimation', 'ballWrapOpacity', 'ballWrapAnimation', 'ballWrapEnter', 'ballWrapVisibility', 'ballWrapDisplay', 'ballWrapRect', 'ballRect', 'holdBall', 'holdFallbackPending', 'holdTolerance', 'ballSwitching', 'ballRootScrollLeft', 'ballRootScrollTop', 'ballRootClass', 'ballInnerWidth', 'ballInnerHeight', 'ballStateRev', 'ballReducedMotion', 'ballPanelElementCount', 'ballApplyCount', 'ballSkipSameRevCount'];
  function ballTransitionFields(bt) {
    if (!bt) return null;
    return {
      ballVisibility: bt.ballVisibility,
      ballOpacity: bt.ballOpacity,
      ballTransform: bt.ballTransform,
      ballAnimation: bt.ballAnimation,
      ballWrapOpacity: bt.ballWrapOpacity,
      ballWrapAnimation: bt.ballWrapAnimation,
      ballWrapEnter: bt.ballWrapEnter,
      ballWrapVisibility: bt.ballWrapVisibility,
      ballWrapDisplay: bt.ballWrapDisplay,
      ballWrapRect: bt.ballWrapRect,
      ballRect: bt.ballRect,
      holdBall: bt.holdBall,
      holdFallbackPending: bt.holdFallbackPending,
      holdTolerance: bt.holdTolerance,
      ballSwitching: bt.switching,
      ballRootScrollLeft: bt.rootScrollLeft,
      ballRootScrollTop: bt.rootScrollTop,
      ballRootClass: bt.rootClass,
      ballInnerWidth: bt.innerWidth,
      ballInnerHeight: bt.innerHeight,
      ballStateRev: bt.stateRev,
      ballReducedMotion: bt.reducedMotion,
      ballPanelElementCount: bt.panelElementCount,
      ballApplyCount: bt.applyCount,
      ballSkipSameRevCount: bt.skipSameRevCount
    };
  }
  function mergeBallTransition(res, bt) {
    if (!res || typeof res !== 'object' || !bt) return res;
    const fields = ballTransitionFields(bt);
    const apply = tr => {
      if (!tr || typeof tr !== 'object') return tr;
      delete tr.__qnTransition;
      for (const k of BALL_TR_KEYS) tr[k] = fields[k];
      return tr;
    };
    if (res.__qnTransition === true) return apply(res);
    if (res.transition && typeof res.transition === 'object') apply(res.transition);
    if (res.tr && typeof res.tr === 'object' && res.tr.__qnTransition === true) apply(res.tr);
    return res;
  }
  async function qjs(code) {
    if (BALL_CODE_RE.test(code)) return await bjs(code);
    const res = await pjs(code);
    if (res && typeof res === 'object' && (res.__qnTransition === true || (res.tr && res.tr.__qnTransition === true) || (res.transition && res.transition.__qnTransition === true))) {
      const bt = await bjs('window.__qn.transition()').catch(() => null);
      return mergeBallTransition(res, bt);
    }
    return res;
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
    const panelDom = await pjs('(' + (function () {
      function txt(sel) { var el = document.querySelector(sel); return el ? el.textContent.trim() : ''; }
      function visible(sel) { var el = document.querySelector(sel); if (!el) return false; var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
      var panel = document.getElementById('qn-panel');
      var sel = document.getElementById('qn-target');
      var ta = document.getElementById('qn-note-input');
      var err = document.getElementById('qn-note-error');
      var toast = document.getElementById('qn-toast');
      var menu = document.getElementById('qn-switch-menu');
      var projState = document.getElementById('qn-proj-state');
      var projStateCs = projState ? getComputedStyle(projState) : null;
      var projStateRect = projState ? projState.getBoundingClientRect() : null;
      return {
        panelHidden: panel.hidden,
        tabs: window.__qn.tabs(),
        activeTab: window.__qn.tab(),
        notePanelHidden: document.getElementById('qn-tab-panel-note').hidden,
        openPanelHidden: document.getElementById('qn-tab-panel-open').hidden,
        projName: txt('#qn-proj-name'),
        projId: txt('#qn-proj-id'),
        projIdHidden: document.getElementById('qn-proj-id').hidden,
        pathText: txt('#qn-path'),
        pathEmpty: document.getElementById('qn-path').classList.contains('is-empty'),
        pathRowVisible: visible('#qn-path-row'),
        inactiveHidden: document.getElementById('qn-inactive-hint').hidden,
        inactiveText: txt('#qn-inactive-hint'),
        currentClass: document.getElementById('qn-current').className,
        eyebrowText: txt('#qn-eyebrow'),
        currentText: txt('#qn-current'),
        currentMainText: txt('#qn-current .qn-cur-main'),
        currentMainTitle: (document.querySelector('#qn-current .qn-cur-main') || {}).title || '',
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
        textareaHeight: Math.round(ta.getBoundingClientRect().height),
        countText: txt('#qn-note-count'),
        hintText: txt('#qn-note-hint'),
        saveBtnText: txt('#qn-save-btn'),
        saveBtnDisabled: document.getElementById('qn-save-btn').disabled,
        error: err.hidden ? '' : err.textContent,
        errorHidden: err.hidden,
        toast: toast.hidden ? '' : toast.textContent,
        toastErr: toast.classList.contains('is-err'),
        activeEl: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : '',
        menuHidden: menu.hidden,
        menuItems: Array.prototype.map.call(menu.querySelectorAll('.qn-menu-item'), function (n) { return { path: n.dataset.projectPath || '', text: n.textContent.trim(), current: n.classList.contains('is-current') }; }),
        switchExpanded: document.getElementById('qn-switch-btn').getAttribute('aria-expanded'),
        recentRows: window.__qn.recentRows(),
        quickRows: window.__qn.quickRows(),
        filters: window.__qn.filters(),
        openFilter: window.__qn.openFilter(),
        detail: window.__qn.detail(),
        openEmptyText: txt('#qn-open-empty'),
        openEmptyHidden: document.getElementById('qn-open-empty').hidden,
        filterRowVisible: visible('#qn-open-filters'),
        filterPressed: Array.prototype.filter.call(document.querySelectorAll('#qn-open-filters [data-qn-filter]'), function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.getAttribute('data-qn-filter'); }),
        detailViewVisible: visible('#qn-detail-view'),
        detailScrollVisible: visible('#qn-detail-scroll'),
        detailActsVisible: visible('#qn-detail-acts'),
        detailTopVisible: visible('.qn-detail-top'),
        currentVisible: visible('#qn-current'),
        footerVisible: visible('#qn-foot'),
        noteBoxVisible: visible('#qn-note-box'),
        recentVisible: visible('#qn-recent'),
        recentRowCount: document.querySelectorAll('.qn-recent-row').length,
        recentEmptyText: txt('#qn-recent .qn-empty'),
        allText: txt('#qn-open-all'),
        allCount: txt('#qn-all-count'),
        homeDisabled: document.getElementById('qn-open-home').disabled,
        allDisabled: document.getElementById('qn-open-all').disabled,
        openFolderDisabled: document.getElementById('qn-open-folder').disabled,
        copyPathDisabled: document.getElementById('qn-copy-path').disabled,
        docChips: window.__qn.docChips(),
        follow: window.__qn.follow(),
        focusActs: window.__qn.focusActs(),
        projState: projState ? {
          exists: true,
          hidden: projState.hidden,
          className: projState.className,
          title: projState.title || '',
          bg: projStateCs ? projStateCs.backgroundColor : '',
          visible: !projState.hidden && !!projStateCs && projStateCs.display !== 'none' && projStateCs.visibility !== 'hidden' && !!projStateRect && projStateRect.width > 0 && projStateRect.height > 0
        } : { exists: false, visible: false },
        transition: window.__qn.transition(),
        outside: window.__qn.outside(),
        outputRows: window.__qn.outputRows(),
        outputsEmpty: window.__qn.outputsEmpty(),
        outputsPanelHidden: document.getElementById('qn-tab-panel-outputs').hidden,
        theme: document.documentElement.getAttribute('data-theme'),
        accent: document.documentElement.getAttribute('data-accent'),
        font: document.documentElement.getAttribute('data-font'),
        density: document.documentElement.getAttribute('data-density'),
        app: window.__qn.appearance(),
        layout: window.__qn.layout(),
        peekCount: document.querySelectorAll('#qn-peek, .qn-peek, .qn-peek-btn').length,
        legacyChipCount: document.querySelectorAll('.qn-chip, #qn-chips').length,
        legacyTagCount: document.querySelectorAll('.qn-tag, .qn-file-tag').length,
        panelCount: document.querySelectorAll('#qn-panel').length,
        rootCount: document.querySelectorAll('.qn-root').length
      };
    }).toString() + ')()');
    const ballDom = await bjs('(' + (function () {
      var ball = document.getElementById('qn-ball');
      var dot = document.getElementById('qn-ball-dot');
      var root = document.getElementById('qn-root');
      return {
        ballInactive: ball.classList.contains('is-inactive'),
        dotHidden: dot.hidden,
        unread: window.__qn.unread(),
        ballTitle: ball.title,
        ballAriaLabel: ball.getAttribute('aria-label'),
        ballStyle: document.documentElement.getAttribute('data-ball-style'),
        ball: window.__qn.ball(),
        ballRootClass: root ? root.className : '',
        ballRootCount: document.querySelectorAll('.qn-root').length,
        panelCountInBall: document.querySelectorAll('#qn-panel, .qn-panel, #qn-toast').length
      };
    }).toString() + ')()');
    const bt = await bjs('window.__qn.transition()').catch(() => null);
    mergeBallTransition(panelDom, bt);
    return Object.assign(panelDom, ballDom);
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
  function writeDocsStatus(host, docs, activeDocId, ts) {
    const t = ts == null ? Date.now() : Number(ts);
    const list = Array.isArray(docs) ? docs : [];
    const wantActive = activeDocId || (list.find(d => d && d.active) || list[0] || {}).docId || '';
    const docsOut = list.map(d => {
      const o = Object.assign({
        host,
        docId: '',
        filePath: '',
        unsaved: false,
        title: '',
        projectPath: '',
        projectName: '',
        active: false,
        updatedAtMs: t,
        activeAtMs: 0
      }, d || {});
      o.host = host;
      o.unsaved = !!o.unsaved;
      if (o.unsaved) { o.filePath = ''; o.title = o.title || '无标题项目'; }
      o.active = wantActive ? o.docId === wantActive : !!o.active;
      if (o.active && !o.activeAtMs) o.activeAtMs = t;
      return o;
    });
    const act = docsOut.find(d => d.active) || docsOut[0] || {};
    const obj = {
      host,
      filePath: act.unsaved ? '' : (act.filePath || ''),
      unsaved: !!act.unsaved,
      title: act.title || '',
      projectPath: act.projectPath || '',
      projectName: act.projectName || '',
      docId: act.docId || '',
      activeDocId: wantActive || act.docId || '',
      activeAtMs: act.activeAtMs || t,
      updatedAt: new Date(t).toISOString(),
      updatedAtMs: t,
      docs: docsOut
    };
    if (!statusDir) throw new Error('PST_QUICKNOTE_STATUS_DIR 未设置');
    fs.mkdirSync(statusDir, { recursive: true });
    fs.writeFileSync(path.join(statusDir, 'current_engineering_' + host + '.json'), JSON.stringify(obj, null, 2) + '\n', 'utf8');
  }
  function writeInstanceDocsStatus(host, instanceId, docs, activeDocId, ts, opts) {
    const t = ts == null ? Date.now() : Number(ts);
    const o = opts || {};
    const list = Array.isArray(docs) ? docs : [];
    const wantActive = activeDocId || (list.find(d => d && d.active) || list[0] || {}).docId || '';
    const docsOut = list.map(d => {
      const item = Object.assign({
        host,
        docId: '',
        filePath: '',
        unsaved: false,
        title: '',
        projectPath: '',
        projectName: '',
        active: false,
        updatedAtMs: t,
        activeAtMs: 0
      }, d || {});
      item.host = host;
      item.unsaved = !!item.unsaved;
      if (item.unsaved) { item.filePath = ''; item.title = item.title || '无标题项目'; }
      item.active = wantActive ? item.docId === wantActive : !!item.active;
      return item;
    });
    const act = docsOut.find(d => d.active) || docsOut[0] || {};
    const obj = {
      host,
      instanceId: instanceId || '',
      filePath: act.unsaved ? '' : (act.filePath || ''),
      unsaved: !!act.unsaved,
      title: act.title || '',
      projectPath: act.projectPath || '',
      projectName: act.projectName || '',
      docId: act.docId || '',
      activeDocId: wantActive || act.docId || '',
      activeAtMs: Number(act.activeAtMs) || 0,
      updatedAt: new Date(t).toISOString(),
      updatedAtMs: t,
      docs: docsOut
    };
    if (!statusDir) throw new Error('PST_QUICKNOTE_STATUS_DIR 未设置');
    fs.mkdirSync(statusDir, { recursive: true });
    const body = JSON.stringify(obj, null, 2) + '\n';
    if (instanceId) {
      fs.writeFileSync(path.join(statusDir, 'current_engineering_' + host + '.' + instanceId + '.json'), body, 'utf8');
    }
    if (o.mirror !== false) {
      fs.writeFileSync(path.join(statusDir, 'current_engineering_' + host + '.json'), body, 'utf8');
    }
    return obj;
  }
  function removeStatus(host) {
    try { fs.unlinkSync(path.join(statusDir, 'current_engineering_' + host + '.json')); } catch (e) {}
    try {
      const names = fs.readdirSync(statusDir);
      for (const n of names) {
        const m = /^current_engineering_(ae|c4d|blender)\.([A-Za-z0-9_-]+)\.json$/i.exec(n);
        if (m && m[1].toLowerCase() === host) {
          try { fs.unlinkSync(path.join(statusDir, n)); } catch (e2) {}
        }
      }
    } catch (e3) {}
  }
  function clearStatuses() {
    ['ae', 'c4d', 'blender'].forEach(removeStatus);
  }
  function writeUnsavedStatus(host, fields, ts) {
    const t = ts == null ? Date.now() : Number(ts);
    const f = fields || {};
    if (!statusDir) throw new Error('PST_QUICKNOTE_STATUS_DIR 未设置');
    fs.mkdirSync(statusDir, { recursive: true });
    fs.writeFileSync(path.join(statusDir, 'current_engineering_' + host + '.json'), JSON.stringify({
      host,
      filePath: '',
      unsaved: true,
      title: f.title || '无标题项目',
      projectPath: f.projectPath || '',
      projectName: f.projectName || '',
      docId: f.docId || '',
      updatedAt: new Date(t).toISOString(),
      updatedAtMs: t
    }, null, 2) + '\n', 'utf8');
  }
  function writeSavedStatusWithDoc(host, filePath, fields, ts) {
    const t = ts == null ? Date.now() : Number(ts);
    const f = fields || {};
    if (!statusDir) throw new Error('PST_QUICKNOTE_STATUS_DIR 未设置');
    fs.mkdirSync(statusDir, { recursive: true });
    const obj = {
      host,
      filePath,
      unsaved: false,
      updatedAt: new Date(t).toISOString(),
      updatedAtMs: t
    };
    if (f.docId) obj.docId = f.docId;
    if (f.title) obj.title = f.title;
    if (f.projectPath) obj.projectPath = f.projectPath;
    if (f.projectName) obj.projectName = f.projectName;
    fs.writeFileSync(path.join(statusDir, 'current_engineering_' + host + '.json'), JSON.stringify(obj, null, 2) + '\n', 'utf8');
  }
  function pendingNotesFilePath() {
    const ud = String(process.env.PST_USER_DATA || '').trim();
    if (!ud) throw new Error('PST_USER_DATA 未设置');
    return path.join(ud, 'pending_unsaved_notes.json');
  }
  function readPendingStore() {
    const p = pendingNotesFilePath();
    if (!fs.existsSync(p)) return { version: 1, items: [] };
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    return { version: obj.version || 1, items: Array.isArray(obj.items) ? obj.items : [] };
  }
  async function capturePanelPng(name) {
    const w = panelWindow();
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
  /* RC46：ball 窗口独立 108×108 截图（球样式 / 白底阴影验证用）；面板窗口截图见 capturePanelPng。 */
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
  /* RC36：阴影不裁切验证辅助 ——
   * 1) captureBallImage：取当前透明窗口截图（不落盘）；
   * 2) alphaEdgeStats：读取 capturePage 位图（BGRA，byte3=alpha），返回四条边上的最大 alpha（0–255）
   *    以及全图 alpha 分布（不透明内容 / 半透明阴影 / 透明留白像素数，用于非空、非纯色校验）；
   * 3) whiteComposite：把透明截图 1:1 画到纯白临时探针窗口的 canvas 上，输出白底合成 PNG 并读取四边最小亮度
   *    （纯白=255；阴影未裁切时边界应接近纯白）与非白像素数 / 最低亮度（canvas + 落盘 PNG 双通道）。 */
  async function capturePanelImage() {
    const w = panelWindow();
    await sleep(140);
    let img = await w.webContents.capturePage();
    if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) {
      await sleep(200);
      img = await w.webContents.capturePage();
    }
    return img;
  }
  async function captureBallImage() {
    const w = ballWindow();
    await sleep(140);
    let img = await w.webContents.capturePage();
    if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) {
      await sleep(200);
      img = await w.webContents.capturePage();
    }
    return img;
  }
  function alphaEdgeStats(img) {
    const bmp = img.toBitmap();
    const size = img.getSize();
    let w = size.width, h = size.height;
    if (bmp.length !== w * h * 4) {
      const ratio = Math.sqrt((bmp.length / 4) / (w * h));
      if (ratio > 0 && isFinite(ratio)) {
        const w2 = Math.round(w * ratio), h2 = Math.round(h * ratio);
        if (w2 * h2 * 4 === bmp.length) { w = w2; h = h2; }
      }
    }
    if (bmp.length !== w * h * 4) return { ok: false, error: 'bitmap ' + bmp.length + ' != ' + (w * h * 4), width: w, height: h };
    const alphaAt = (x, y) => bmp[(y * w + x) * 4 + 3];
    let top = 0, bottom = 0, left = 0, right = 0;
    for (let x = 0; x < w; x++) { const t = alphaAt(x, 0), b = alphaAt(x, h - 1); if (t > top) top = t; if (b > bottom) bottom = b; }
    for (let y = 0; y < h; y++) { const l = alphaAt(0, y), r = alphaAt(w - 1, y); if (l > left) left = l; if (r > right) right = r; }
    /* RC36 F7：非空 / 非纯色校验 —— 统计全图 alpha 分布（内容像素、不透明像素、透明留白） */
    let maxAlpha = 0, nonZero = 0, opaque = 0, semi = 0, transparent = 0;
    for (let i = 3; i < bmp.length; i += 4) {
      const a = bmp[i];
      if (a > maxAlpha) maxAlpha = a;
      if (a === 0) transparent++;
      else { nonZero++; if (a >= 250) opaque++; else semi++; }
    }
    return {
      ok: true, width: w, height: h, pixels: w * h,
      top: top, bottom: bottom, left: left, right: right, maxEdge: Math.max(top, bottom, left, right),
      maxAlpha: maxAlpha, nonZero: nonZero, opaque: opaque, semi: semi, transparent: transparent
    };
  }
  let whiteProbeWin = null;
  function destroyWhiteProbe() {
    try { if (whiteProbeWin && !whiteProbeWin.isDestroyed()) whiteProbeWin.destroy(); } catch (e) {}
    whiteProbeWin = null;
  }
  async function whiteComposite(img, name) {
    const png = img.toPNG();
    const size = img.getSize();
    const w = Math.max(1, Math.round(size.width)), h = Math.max(1, Math.round(size.height));
    if (!whiteProbeWin || whiteProbeWin.isDestroyed()) {
      const wa = screen.getPrimaryDisplay().workArea;
      whiteProbeWin = new electron.BrowserWindow({
        width: w, height: h,
        x: wa.x + Math.max(0, wa.width - w - 12), y: wa.y + 12,
        show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
        skipTaskbar: true, focusable: false, alwaysOnTop: true, backgroundColor: '#ffffff',
        webPreferences: { sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
      });
      await whiteProbeWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><body style="margin:0;background:#fff;overflow:hidden"><canvas id="c" style="display:block"></canvas></body></html>'));
    }
    const probe = whiteProbeWin;
    const pb = probe.getBounds();
    if (pb.width !== w || pb.height !== h) probe.setBounds({ x: pb.x, y: pb.y, width: w, height: h });
    if (!probe.isVisible()) probe.showInactive();
    const b64 = png.toString('base64');
    const stats = await probe.webContents.executeJavaScript('(' + (async function (b64, w, h) {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.getElementById('c');
      c.width = w; c.height = h; c.style.width = w + 'px'; c.style.height = h + 'px';
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      const minAt = (x, y) => { const i = (y * w + x) * 4; return Math.min(d[i], d[i + 1], d[i + 2]); };
      let edgeMin = 255, edgeWhere = '';
      for (let x = 0; x < w; x++) {
        const t = minAt(x, 0), b = minAt(x, h - 1);
        if (t < edgeMin) { edgeMin = t; edgeWhere = 'top@' + x; }
        if (b < edgeMin) { edgeMin = b; edgeWhere = 'bottom@' + x; }
      }
      for (let y = 0; y < h; y++) {
        const l = minAt(0, y), r = minAt(w - 1, y);
        if (l < edgeMin) { edgeMin = l; edgeWhere = 'left@' + y; }
        if (r < edgeMin) { edgeMin = r; edgeWhere = 'right@' + y; }
      }
      /* RC36 F7：非空 / 非纯色校验 —— 统计白底合成图里的非白像素数与全局最低亮度（空图 / 纯白图会被判失败） */
      let nonWhite = 0, minLum = 255;
      for (let i = 0; i < d.length; i += 4) {
        const m = Math.min(d[i], d[i + 1], d[i + 2]);
        if (m < 250) nonWhite++;
        if (m < minLum) minLum = m;
      }
      return { edgeMin: edgeMin, edgeWhere: edgeWhere, w: w, h: h, nonWhite: nonWhite, minLum: minLum, pixels: w * h };
    }).toString() + ')(' + JSON.stringify(b64) + ',' + w + ',' + h + ')', true);
    await sleep(80);
    let comp = await probe.webContents.capturePage();
    if (!comp || (typeof comp.isEmpty === 'function' && comp.isEmpty())) { await sleep(160); comp = await probe.webContents.capturePage(); }
    const compPng = comp.toPNG();
    fs.writeFileSync(path.join(dir, name), compPng);
    screenshots.push(name);
    const compSize = comp.getSize();
    // 对落盘后的白底 PNG 再独立解码校验一次四边最小亮度
    const vec = electron.nativeImage.createFromBuffer(compPng);
    const vb = vec.toBitmap();
    const vs = vec.getSize();
    let bw = vs.width, bh = vs.height;
    if (vb.length !== bw * bh * 4) {
      const ratio = Math.sqrt((vb.length / 4) / (bw * bh));
      const w2 = Math.round(bw * ratio), h2 = Math.round(bh * ratio);
      if (w2 * h2 * 4 === vb.length) { bw = w2; bh = h2; }
    }
    let pngEdgeMin = 255;
    let pngNonWhite = 0, pngMinLum = 255;
    if (vb.length === bw * bh * 4) {
      const lum = (x, y) => { const i = (y * bw + x) * 4; return Math.min(vb[i], vb[i + 1], vb[i + 2]); };
      for (let x = 0; x < bw; x++) { pngEdgeMin = Math.min(pngEdgeMin, lum(x, 0), lum(x, bh - 1)); }
      for (let y = 0; y < bh; y++) { pngEdgeMin = Math.min(pngEdgeMin, lum(0, y), lum(bw - 1, y)); }
      for (let i = 0; i < vb.length; i += 4) {
        const m = Math.min(vb[i], vb[i + 1], vb[i + 2]);
        if (m < 250) pngNonWhite++;
        if (m < pngMinLum) pngMinLum = m;
      }
    }
    return {
      name: name, bytes: compPng.length, width: compSize.width, height: compSize.height,
      canvasEdgeMin: stats.edgeMin, canvasEdgeWhere: stats.edgeWhere, pngEdgeMin: pngEdgeMin,
      nonWhite: stats.nonWhite, minLum: stats.minLum, pngNonWhite: pngNonWhite, pngMinLum: pngMinLum,
      w: w, h: h, imageBytes: png.length
    };
  }
  /* 白底阴影不裁切断言：源透明图四边 alpha ≤ 2 且白底合成图四边像素 ≥ 250（纯白 255）；
     RC36 F7：同时校验内容非空 / 非纯色 —— 源透明图要有不透明内容像素、半透明阴影像素与透明留白，
     白底合成图（canvas 读数 + 落盘 PNG 独立解码）要有足量非白像素且存在明显深色内容，空图 / 纯色图不能通过。 */
  function shadowNotClipped(capImg, whiteName, label) {
    const alpha = alphaEdgeStats(capImg);
    return whiteComposite(capImg, whiteName).then(function (white) {
      const px = Math.max(1, (Number(alpha.pixels) || (alpha.width || 1) * (alpha.height || 1)));
      const alphaContent = alpha.ok === true && alpha.width > 0 && alpha.height > 0 &&
        alpha.maxAlpha >= 240 &&
        alpha.opaque >= Math.max(200, Math.round(px * 0.02)) &&
        alpha.nonZero >= Math.max(400, Math.round(px * 0.08)) &&
        alpha.transparent >= Math.max(50, Math.round(px * 0.005));
      const wpx = Math.max(1, (Number(white.pixels) || (white.w || 1) * (white.h || 1)));
      const whiteContent = white.nonWhite >= Math.max(200, Math.round(wpx * 0.02)) && white.minLum <= 160 &&
        white.pngNonWhite >= Math.max(200, Math.round(wpx * 0.02)) && white.pngMinLum <= 160;
      const pass = alpha.ok === true && alphaContent && whiteContent && alpha.maxEdge <= 2 && white.canvasEdgeMin >= 250 && white.pngEdgeMin >= 250;
      return { pass: pass, alpha: alpha, white: white, alphaContent: alphaContent, whiteContent: whiteContent, label: label };
    });
  }
  function sendBallInput(ev) {
    const w = ballWindow();
    if (!w) throw new Error('悬浮球窗口不存在');
    w.webContents.sendInputEvent(ev);
  }

  /* RC46：面板窗口输入事件（面板外空白点击 / 面板内键盘等）。 */
  function sendPanelInput(ev) {
    const w = panelWindow();
    if (!w) throw new Error('速记面板窗口不存在');
    w.webContents.sendInputEvent(ev);
  }
  const CTRL_MOD = process.platform === 'darwin' ? 'meta' : 'control';
  function sendRealSpaceNow() {
    const w = panelWindow();
    const wc = w.webContents;
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
    wc.sendInputEvent({ type: 'char', keyCode: ' ' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
  }
  async function pressSpaceReal() {
    sendRealSpaceNow();
    await sleep(80);
  }
  async function pressEnterReal(opts) {
    const o = opts || {};
    const wc = panelWindow().webContents;
    const modifiers = [];
    if (o.shift) modifiers.push('shift');
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers });
    if (!o.noChar) wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers });
    await sleep(o.wait == null ? 90 : o.wait);
  }
  async function pressCtrlEnterReal(opts) {
    const o = opts || {};
    const wc = panelWindow().webContents;
    const modifiers = [CTRL_MOD];
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers });
    await sleep(o.wait == null ? 110 : o.wait);
  }
  async function clearTextarea() {
    await qjs('(function(){ var t=document.getElementById("qn-note-input"); t.focus(); t.value=""; t.dispatchEvent(new Event("input",{bubbles:true})); return t.value; })()');
    await sleep(30);
  }
  async function getTextareaValue() {
    return await qjs('document.getElementById("qn-note-input").value');
  }
  async function getActiveEl() {
    return await qjs('document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : ""');
  }
  async function clickSaveBtnReal() {
    await qjs('document.getElementById("qn-save-btn").click(); true');
    await sleep(180);
  }
  async function waitPanelOpenFast(label, timeout) {
    const t0 = Date.now();
    const limit = timeout == null ? 3000 : timeout;
    while (Date.now() - t0 < limit) {
      const open = await qjs('window.__qn.panelOpen()');
      if (open) return Date.now() - t0;
      await sleep(2);
    }
    throw new Error('等待超时：' + (label || 'panelOpen fast'));
  }
  async function typeTextReal(text) {
    const wc = panelWindow().webContents;
    const s = String(text || '');
    if (!s) return;
    const hasNonAscii = /[^\x20-\x7e]/.test(s);
    if (hasNonAscii) {
      await wc.insertText(s);
    } else {
      for (const ch of s) {
        wc.sendInputEvent({ type: 'char', keyCode: ch });
      }
    }
    await sleep(60);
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
    const w = panelWindow();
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
  async function pressEscapeOnceReal(wait) {
    const w = panelWindow();
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await sleep(wait == null ? 240 : wait);
  }
  async function clickRelRow(rel, rowSel) {
    return await qjs('(function(){ var list=document.querySelectorAll(' + JSON.stringify(rowSel || '#qn-open-list .qn-q-row') + '); var c=Array.prototype.find.call(list,function(n){return String(n.dataset.relPath||"").replace(/\\//g,"\\\\").toLowerCase()===' + JSON.stringify(String(rel || '').replace(/\//g, '\\').toLowerCase()) + ';}); if(!c) return {ok:false,count:list.length}; c.click(); return {ok:true,rel:c.dataset.relPath}; })()');
  }
  async function setDetailInput(text) {
    await qjs('(function(){ var t=document.getElementById("qn-detail-input"); t.focus(); t.value=' + JSON.stringify(String(text)) + '; t.dispatchEvent(new Event("input",{bubbles:true})); return t.value.length; })()');
    await sleep(40);
  }
  async function getDetailInputValue() {
    return await qjs('document.getElementById("qn-detail-input").value');
  }
  async function clickDetailSave() {
    await qjs('document.getElementById("qn-detail-save").click(); true');
    await sleep(180);
  }
  function customExpectedOrder(rows) {
    // 以文件系统实际 mtime 计算期望排序，避免依赖 fixture 注释。
    return rows.slice().sort((x, y) => {
      const dm = (y.mtimeMs || 0) - (x.mtimeMs || 0);
      if (dm) return dm;
      return String(x.fileName || '').localeCompare(String(y.fileName || ''), 'zh-CN');
    }).map(r => r.relPath);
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
  async function ensurePanelOpen() {
    let st = await qstate();
    if (st && st.panelOpen) return st;
    tray.triggerActiveShortcut();
    st = await waitQState(s => s.panelOpen === true, '确保速记面板打开');
    await sleep(220);
    if (!(await qstate()).panelOpen) {
      // 极端情况下测试期间主窗口/其他窗口抢焦点触发 blur 自动收起，再显式打开一次
      tray.triggerActiveShortcut();
      st = await waitQState(s => s.panelOpen === true, '再次确保速记面板打开');
      await sleep(220);
    }
    return st;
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
      var rect = el.getBoundingClientRect();
      return { overflow: cs.overflow, overflowX: cs.overflowX, textOverflow: cs.textOverflow, whiteSpace: cs.whiteSpace, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, visible: rect.width > 0 && rect.height > 0 };
    }
    function scrollMetrics(el) {
      if (!el) return null;
      var rect = el.getBoundingClientRect();
      return {
        visible: rect.width > 0 && rect.height > 0,
        rect: { left: Math.round(rect.left), top: Math.round(rect.top), right: Math.round(rect.right), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) },
        scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
        scrollTop: el.scrollTop,
        noVerticalOverflow: el.scrollHeight <= el.clientHeight + 1,
        noHorizontalOverflow: el.scrollWidth <= el.clientWidth + 1,
        scrollable: el.scrollHeight > el.clientHeight + 1
      };
    }
    function withinPanel(rect) {
      return !!(rect && rect.left >= pr.left - 0.5 && rect.right <= pr.right + 0.5 && rect.top >= pr.top - 0.5 && rect.bottom <= pr.bottom + 0.5);
    }
    var tabsInfo = window.__qn.tabs();
    var activeTab = window.__qn.tab();
    var inDetail = !!tabsInfo.detailOpen;
    var activeOpen = activeTab === 'open' && !inDetail;
    var activeNote = activeTab === 'note' && !inDetail;
    var activeDetail = inDetail;
    var footer = document.getElementById('qn-foot');
    var fr = footer ? footer.getBoundingClientRect() : null;
    var footerVisible = !!(fr && fr.width > 0 && fr.height > 0 && getComputedStyle(footer).visibility !== 'hidden');
    var footerWithinPanel = activeOpen ? (footerVisible && fr.left >= pr.left - 0.5 && fr.right <= pr.right + 0.5 && fr.bottom <= pr.bottom + 0.5 && fr.top >= pr.top - 0.5) : !footerVisible;
    var footerInViewport = activeOpen ? (footerVisible && fr.top >= -0.5 && fr.bottom <= innerH + 0.5 && fr.left >= -0.5 && fr.right <= innerW + 0.5) : !footerVisible;
    var footerBottomLeInnerHeight = activeOpen ? (footerVisible && fr.bottom <= innerH + 0.5) : !footerVisible;
    var recentEl = document.getElementById('qn-recent');
    var openScrollEl = document.getElementById('qn-open-scroll');
    var noteBoxEl = document.getElementById('qn-note-box');
    var taEl = document.getElementById('qn-note-input');
    var noteBoxRect = noteBoxEl ? noteBoxEl.getBoundingClientRect() : null;
    var recentRect = recentEl ? recentEl.getBoundingClientRect() : null;
    var taRect = taEl ? taEl.getBoundingClientRect() : null;
    var openScrollRect = openScrollEl ? openScrollEl.getBoundingClientRect() : null;
    var filterEl = document.getElementById('qn-open-filters');
    var filterRect = filterEl ? filterEl.getBoundingClientRect() : null;
    var filterVisible = !!(filterRect && filterRect.width > 0 && filterRect.height > 0);
    var filterMetrics = filterEl ? scrollMetrics(filterEl) : null;
    var filterBtnMetrics = [];
    if (filterEl) {
      var fbtns = filterEl.querySelectorAll('[data-qn-filter]');
      for (var fb = 0; fb < fbtns.length; fb++) {
        var fbr = fbtns[fb].getBoundingClientRect();
        filterBtnMetrics.push({
          filter: fbtns[fb].getAttribute('data-qn-filter'),
          left: Math.round(fbr.left), right: Math.round(fbr.right), top: Math.round(fbr.top), bottom: Math.round(fbr.bottom), width: Math.round(fbr.width),
          withinRow: !!(filterRect && fbr.left >= filterRect.left - 0.5 && fbr.right <= filterRect.right + 0.5 && fbr.top >= filterRect.top - 0.5 && fbr.bottom <= filterRect.bottom + 0.5),
          visible: fbr.width > 0 && fbr.height > 0
        });
      }
    }
    var sortEl = document.querySelector('.qn-open-sort');
    var sortRect = sortEl ? sortEl.getBoundingClientRect() : null;
    var detailTop = document.querySelector('.qn-detail-top');
    var detailTopRect = detailTop ? detailTop.getBoundingClientRect() : null;
    var detailActsEl = document.getElementById('qn-detail-acts');
    var detailActsRect = detailActsEl ? detailActsEl.getBoundingClientRect() : null;
    var detailScrollEl = document.getElementById('qn-detail-scroll');
    var detailScrollRect = detailScrollEl ? detailScrollEl.getBoundingClientRect() : null;
    var detailTopVisible = !!(detailTopRect && detailTopRect.width > 0 && detailTopRect.height > 0);
    var detailActsVisible = !!(detailActsRect && detailActsRect.width > 0 && detailActsRect.height > 0 && getComputedStyle(detailActsEl).visibility !== 'hidden');
    var detailScrollMetrics = scrollMetrics(detailScrollEl);
    var detailNoteFullEl = document.getElementById('qn-detail-note-full');
    var detailNoteFullMetrics = scrollMetrics(detailNoteFullEl);
    var recentMetrics = scrollMetrics(recentEl);
    var recentNameEl = document.querySelector('.qn-recent-row .qn-recent-name');
    var recentSummaryEl = document.querySelector('.qn-recent-row .qn-recent-summary');
    var recentNameRect = recentNameEl ? recentNameEl.getBoundingClientRect() : null;
    var recentSummaryRect = recentSummaryEl ? recentSummaryEl.getBoundingClientRect() : null;
    var recentSummaryCs = recentSummaryEl ? getComputedStyle(recentSummaryEl) : null;
    var recentSummaryAlign = {
      visible: !!(recentNameRect && recentSummaryRect && recentNameRect.width > 0 && recentNameRect.height > 0 && recentSummaryRect.width > 0 && recentSummaryRect.height > 0),
      nameLeft: recentNameRect ? Math.round(recentNameRect.left * 10) / 10 : null,
      summaryLeft: recentSummaryRect ? Math.round(recentSummaryRect.left * 10) / 10 : null,
      paddingLeft: recentSummaryCs ? recentSummaryCs.paddingLeft : '',
      textAlign: recentSummaryCs ? recentSummaryCs.textAlign : '',
      aligned: !!(recentNameRect && recentSummaryRect && Math.abs(recentSummaryRect.left - recentNameRect.left) <= 1)
    };
    var openScrollMetrics = scrollMetrics(openScrollEl);
    var projName = ellipsis('#qn-proj-name');
    var recentSummary = ellipsis('.qn-recent-summary');
    var curMain = ellipsis('.qn-cur-main');
    var qName = ellipsis('#qn-open-list .qn-q-row-name');
    var qSub = ellipsis('#qn-open-list .qn-q-row-sub');
    var pathEllipsis = ellipsis('#qn-path');
    var dName = ellipsis('#qn-detail-name');
    var dFile = ellipsis('#qn-detail-file');
    var dRel = ellipsis('#qn-detail-rel');
    var taMetrics = taEl ? {
      height: Math.round(taRect.height), minHeight: getComputedStyle(taEl).minHeight, maxHeight: getComputedStyle(taEl).maxHeight,
      scrollHeight: taEl.scrollHeight, clientHeight: taEl.clientHeight, valueLength: taEl.value.length,
      withinPanel: withinPanel(taRect), width: Math.round(taRect.width)
    } : null;
    return {
      ok: over.length === 0,
      over: over.slice(0, 24),
      activeTab: activeTab,
      activeDetail: activeDetail,
      tabs: tabsInfo,
      panelRect: { left: Math.round(pr.left), top: Math.round(pr.top), right: Math.round(pr.right), bottom: Math.round(pr.bottom), width: Math.round(pr.width), height: Math.round(pr.height) },
      innerW: innerW, innerH: innerH,
      panelScrollHeight: panel.scrollHeight,
      panelClientHeight: panel.clientHeight,
      panelScrollWidth: panel.scrollWidth,
      panelClientWidth: panel.clientWidth,
      panelScrollTop: panel.scrollTop,
      panelNoVerticalOverflow: panel.scrollHeight <= panel.clientHeight + 1,
      panelNoHorizontalOverflow: panel.scrollWidth <= panel.clientWidth + 1,
      docScrollHeight: document.documentElement.scrollHeight,
      docScrollWidth: document.documentElement.scrollWidth,
      footerVisible: footerVisible,
      footerRequired: activeOpen,
      footerRect: footerVisible ? { left: Math.round(fr.left), top: Math.round(fr.top), right: Math.round(fr.right), bottom: Math.round(fr.bottom), height: Math.round(fr.height) } : null,
      footerWithinPanel: footerWithinPanel,
      footerInViewport: footerInViewport,
      footerBottomLeInnerHeight: footerBottomLeInnerHeight,
      filters: {
        visible: filterVisible,
        rect: filterRect ? { left: Math.round(filterRect.left), top: Math.round(filterRect.top), right: Math.round(filterRect.right), bottom: Math.round(filterRect.bottom), height: Math.round(filterRect.height) } : null,
        scrollWidth: filterMetrics ? filterMetrics.scrollWidth : 0,
        clientWidth: filterMetrics ? filterMetrics.clientWidth : 0,
        noHorizontalOverflow: filterMetrics ? filterMetrics.noHorizontalOverflow : false,
        withinPanel: filterVisible ? withinPanel(filterRect) : false,
        aboveOpenScroll: !!(activeOpen && filterRect && openScrollRect && filterRect.bottom <= openScrollRect.top + 1.5),
        buttons: filterBtnMetrics,
        allButtonsWithinRow: filterBtnMetrics.length === 5 && filterBtnMetrics.every(function (b) { return b.withinRow && b.visible; }),
        sortText: sortEl ? sortEl.textContent.trim() : '',
        sortVisible: !!(sortRect && sortRect.width > 0 && sortRect.height > 0),
        sortWithinRow: !!(sortRect && filterRect && sortRect.right <= filterRect.right + 0.5 && sortRect.left >= filterRect.left - 0.5)
      },
      detail: {
        topVisible: detailTopVisible,
        topWithinPanel: activeDetail ? !!(detailTopRect && withinPanel(detailTopRect)) : false,
        topAboveScroll: !!(activeDetail && detailTopRect && detailScrollRect && detailTopRect.bottom <= detailScrollRect.top + 1.5),
        actsVisible: detailActsVisible,
        actsWithinPanel: activeDetail ? !!(detailActsRect && withinPanel(detailActsRect)) : false,
        actsInViewport: activeDetail ? !!(detailActsRect && detailActsRect.left >= -0.5 && detailActsRect.right <= innerW + 0.5 && detailActsRect.top >= -0.5 && detailActsRect.bottom <= innerH + 0.5) : false,
        actsBelowScroll: !!(activeDetail && detailActsRect && detailScrollRect && detailActsRect.top >= detailScrollRect.bottom - 1.5),
        scrollWithinPanel: activeDetail ? withinPanel(detailScrollRect) : false,
        scroll: detailScrollMetrics,
        scrollNoHorizontalOverflow: activeDetail ? !!(detailScrollMetrics && detailScrollMetrics.noHorizontalOverflow) : true,
        noteFull: detailNoteFullMetrics,
        name: dName,
        file: dFile,
        rel: dRel
      },
      recent: recentMetrics,
      recentSummaryAlign: recentSummaryAlign,
      recentScrollHeight: recentMetrics ? recentMetrics.scrollHeight : 0,
      recentClientHeight: recentMetrics ? recentMetrics.clientHeight : 0,
      recentNoVerticalOverflow: recentMetrics ? recentMetrics.noVerticalOverflow : false,
      recentScrollable: recentMetrics ? recentMetrics.scrollable : false,
      recentWithinPanel: activeNote ? withinPanel(recentRect) : true,
      noteBoxWithinPanel: activeNote ? withinPanel(noteBoxRect) : true,
      textarea: taMetrics,
      openScroll: openScrollMetrics,
      openScrollWithinPanel: activeOpen ? withinPanel(openScrollRect) : true,
      openScrollAboveFooter: activeOpen ? !!(openScrollRect && fr && openScrollRect.bottom <= fr.top + 1.5) : true,
      openScrollNoHorizontalOverflow: activeOpen ? !!(openScrollMetrics && openScrollMetrics.noHorizontalOverflow) : true,
      quickScrollHeight: openScrollMetrics ? openScrollMetrics.scrollHeight : 0,
      quickClientHeight: openScrollMetrics ? openScrollMetrics.clientHeight : 0,
      theme: document.documentElement.getAttribute('data-theme'),
      accent: document.documentElement.getAttribute('data-accent'),
      font: document.documentElement.getAttribute('data-font'),
      density: document.documentElement.getAttribute('data-density'),
      panelBg: getComputedStyle(panel).backgroundColor,
      projName: projName,
      recentSummary: recentSummary,
      curMain: curMain,
      qName: qName,
      qSub: qSub,
      pathEllipsis: pathEllipsis,
      devicePixelRatio: window.devicePixelRatio,
      quickCount: document.querySelectorAll('#qn-open-list .qn-q-row').length,
      recentCount: document.querySelectorAll('.qn-recent-row').length,
      legacyChipCount: document.querySelectorAll('.qn-chip').length,
      legacyTagCount: document.querySelectorAll('.qn-tag, .qn-file-tag').length,
      peekCount: document.querySelectorAll('#qn-peek, .qn-peek').length
    };
  }
  async function auditLayout(label) {
    const a = await qjs('(' + auditPageInBall.toString() + ')()');
    details['audit_' + label] = a;
    return a;
  }
  async function footerMetrics() {
    return await qjs('(' + (function () {
      var f = document.getElementById('qn-foot');
      var p = document.getElementById('qn-panel');
      if (!f || !p) return null;
      var fr = f.getBoundingClientRect();
      var pr = p.getBoundingClientRect();
      return {
        footerVisible: fr.width > 0 && fr.height > 0 && getComputedStyle(f).visibility !== 'hidden',
        footerTop: fr.top, footerBottom: fr.bottom, footerLeft: fr.left, footerRight: fr.right,
        innerHeight: window.innerHeight, innerWidth: window.innerWidth,
        footerBottomLeInnerHeight: fr.bottom <= window.innerHeight + 0.5,
        footerWithinPanel: fr.bottom <= pr.bottom + 0.5 && fr.top >= pr.top - 0.5 && fr.left >= pr.left - 0.5 && fr.right <= pr.right + 0.5,
        panelScrollHeight: p.scrollHeight, panelClientHeight: p.clientHeight, panelScrollTop: p.scrollTop,
        panelNoVerticalOverflow: p.scrollHeight <= p.clientHeight + 1,
        panelNoHorizontalOverflow: p.scrollWidth <= p.clientWidth + 1
      };
    }).toString() + ')()');
  }
  async function switchTabReal(tab) {
    const targetId = tab === 'open' ? 'qn-tab-open' : (tab === 'outputs' ? 'qn-tab-outputs' : 'qn-tab-note');
    await qjs('document.getElementById(' + JSON.stringify(targetId) + ').click(); true');
    await sleep(120);
    return await grabDom();
  }
  async function hideToastForShot() {
    try {
      await qjs('(function(){ var t=document.getElementById("qn-toast"); if(t){ t.hidden=true; t.textContent=""; t.classList.remove("is-err"); } return true; })()');
    } catch (e) {}
  }
  async function prepareCleanClosedBallShot(label) {
    await ensurePanelClosed();
    await hideToastForShot();
    // 之前模拟点击留下的合成指针坐标在窗口缩回 108×108 后可能落回球上触发 hover（现在仅视觉反馈，不展开任何卡片）
    try {
      const w = ballWindow();
      if (w && !w.isDestroyed()) w.webContents.sendInputEvent({ type: 'mouseLeave', x: -1, y: -1 });
    } catch (e) {}
    try { await bjs('(function(){ document.getElementById("qn-root").dispatchEvent(new PointerEvent("pointerleave",{bubbles:false})); return true; })()'); } catch (e) {}
    const closedDomProbe = async () => {
      const pd = await pjs('(function(){ var t=document.getElementById("qn-toast"); return { toastHidden: t ? t.hidden : null, toastText: t ? t.textContent : "", peekCount: document.querySelectorAll("#qn-peek, .qn-peek, .qn-peek-btn").length }; })()');
      const bd = await bjs('(function(){ return { rootClass: document.getElementById("qn-root").className }; })()');
      return Object.assign({}, pd, bd);
    };
    try {
      await waitFor(async () => {
        const st = await qstate();
        const dom = await closedDomProbe();
        return !!(st && st.panelOpen === false && st.hovered === undefined && dom.toastHidden === true && dom.peekCount === 0 && dom.rootClass.indexOf('is-open') < 0 && dom.rootClass.indexOf('is-hover') < 0);
      }, label + '：清除 toast/确认无 peek', 4000);
    } catch (e) {
      const st = await qstate().catch(() => null);
      const dom = await closedDomProbe().catch(() => null);
      const bd = await bjs('(function(){ return { innerWidth: window.innerWidth, innerHeight: window.innerHeight }; })()').catch(() => null);
      details['cleanFail_' + label] = { state: st, dom, ball: bd, debug: qn.getDebugState() };
      throw e;
    }
    await waitFor(() => {
      const dbg = qn.getDebugState();
      return !!(dbg.mode === 'closed' && dbg.windowBounds && dbg.windowBounds.width === 108 && dbg.windowBounds.height === 108 && dbg.panelWindowVisible === false);
    }, label + '：球窗口保持关闭态 108×108 且面板窗口隐藏', 4000);
    await sleep(420);
    const panelPart = await pjs('(' + (function () {
      return {
        panelOpen: window.__qn.panelOpen(),
        hoveredField: Object.prototype.hasOwnProperty.call(window.__qn.getState() || {}, 'hovered'),
        peekCount: document.querySelectorAll('#qn-peek, .qn-peek').length,
        toastHidden: document.getElementById('qn-toast').hidden
      };
    }).toString() + ')()');
    const ballPart = await bjs('(' + (function () {
      var b = document.getElementById('qn-ball');
      var br = b.getBoundingClientRect();
      var cs = getComputedStyle(b);
      return {
        rootClass: document.getElementById('qn-root').className,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        ballRect: { x: Math.round(br.x), y: Math.round(br.y), width: Math.round(br.width), height: Math.round(br.height) },
        ballInactive: b.classList.contains('is-inactive'),
        ballStyle: document.documentElement.getAttribute('data-ball-style'),
        charCount: document.querySelectorAll('.qn-ball-char, #qn-ball-char').length,
        ball: window.__qn.ball(),
        pointerEvents: cs.pointerEvents,
        ballElementCount: document.querySelectorAll('.qn-ball, .qn-ball-wrap, #qn-ball, #qn-ball-wrap, #qn-ball-dot').length
      };
    }).toString() + ')()');
    return Object.assign({}, panelPart, ballPart);
  }

  /* RC45 复核修复：高 DPI / 工作区夹取下的 hold 释放与球落位探针（dpi125/dpi150/dpi175 分支共用）。
   * 旧实现用 innerWidth/innerHeight 与 layout.window 精确相等作释放条件，在 175%（全部 +1）或工作区高度夹取到
   * 非对齐尺寸（如 125% + 582 DIP）时永不释放 → holdBall 恒 true、球停在旧局部 (0,0) 被面板遮住。 */
  /* RC46 双窗口落位探针：球窗口（球外层局部位置 / opacity / 动画 / 根滚动）与面板窗口（bounds / 显隐 / 焦点 / 面板可视区局部）分别探测。 */
  async function dpiHoldProbe() {
    const ball = await bjs('(' + (function () {
      var wrap = document.querySelector('.qn-ball-wrap');
      var inner = document.getElementById('qn-ball');
      var root = document.getElementById('qn-root');
      var tr = window.__qn.transition();
      var st = window.__qn.getState();
      var lay = (st && st.layout) || {};
      var wr = wrap ? wrap.getBoundingClientRect() : null;
      return {
        holdBall: tr.holdBall,
        holdFallbackPending: tr.holdFallbackPending,
        holdTolerance: tr.holdTolerance,
        ballOpacity: tr.ballOpacity,
        ballAnimation: tr.ballAnimation,
        ballVisibility: tr.ballVisibility,
        ballTransform: tr.ballTransform,
        wrapOpacity: tr.ballWrapOpacity,
        wrapAnimation: tr.ballWrapAnimation,
        wrapEnter: tr.ballWrapEnter,
        wrapDisplay: tr.ballWrapDisplay,
        wrapLeft: wrap ? wrap.offsetLeft : -1,
        wrapTop: wrap ? wrap.offsetTop : -1,
        wrapX: wr ? Math.round(wr.x * 10) / 10 : null,
        wrapY: wr ? Math.round(wr.y * 10) / 10 : null,
        innerBallAnimation: inner ? getComputedStyle(inner).animationName : '',
        rootScrollLeft: root ? root.scrollLeft : -1,
        rootScrollTop: root ? root.scrollTop : -1,
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        layBall: lay.ball || null,
        layBallWindow: lay.ballWindow || null,
        side: lay.side || '',
        mode: lay.mode || '',
        panelOpen: !!(st && st.panelOpen),
        stateRev: st ? st.rev : 0,
        motion: document.documentElement.getAttribute('data-motion') || ''
      };
    }).toString() + ')()');
    const panel = await pjs('(' + (function () {
      var panel = document.getElementById('qn-panel');
      var tr = window.__qn.transition();
      var st = window.__qn.getState();
      var lay = (st && st.layout) || {};
      var pr = panel ? panel.getBoundingClientRect() : null;
      return {
        panelHidden: panel ? panel.hidden : null,
        panelEnter: !!(panel && panel.classList.contains('is-enter')),
        panelOpacity: panel ? getComputedStyle(panel).opacity : '',
        panelAnimation: tr.panelAnimation,
        switching: tr.switching,
        panelInnerW: window.innerWidth,
        panelInnerH: window.innerHeight,
        layPanelWindow: lay.panelWindow || null,
        layPanelVisual: lay.panelVisual || null,
        panelLocalRect: pr ? { x: Math.round(pr.x), y: Math.round(pr.y), width: Math.round(pr.width), height: Math.round(pr.height) } : null,
        rootScrollLeft: tr.rootScrollLeft,
        rootScrollTop: tr.rootScrollTop,
        panelOpen: !!(st && st.panelOpen),
        motion: document.documentElement.getAttribute('data-motion') || ''
      };
    }).toString() + ')()');
    const dbg = qn.getDebugState();
    return Object.assign({}, ball, {
      panelHidden: panel.panelHidden,
      panelEnter: panel.panelEnter,
      panelOpacity: panel.panelOpacity,
      panelAnimation: panel.panelAnimation,
      switching: panel.switching,
      panelInnerW: panel.panelInnerW,
      panelInnerH: panel.panelInnerH,
      layWin: panel.layPanelWindow,
      layPanelVisual: panel.layPanelVisual,
      panelLocalRect: panel.panelLocalRect,
      panelRootScrollLeft: panel.rootScrollLeft,
      panelRootScrollTop: panel.rootScrollTop,
      ballWindowBounds: dbg.windowBounds,
      panelWindowBounds: dbg.panelWindowBounds,
      ballWindowVisible: dbg.windowVisible,
      panelWindowVisible: dbg.panelWindowVisible,
      ballWindowFocused: dbg.windowFocused,
      panelWindowFocused: dbg.panelWindowFocused,
      windowCount: dbg.windowCount
    });
  }
  function rectNear(a, b, tol) {
    const t = tol == null ? 2 : tol;
    return !!(a && b && Math.abs(a.x - b.x) <= t && Math.abs(a.y - b.y) <= t && Math.abs(a.width - b.width) <= t && Math.abs(a.height - b.height) <= t);
  }
  /* RC46：按窗口标题统计速记相关窗口（球 / 面板 / 新产出条），不受回归自身白底探针窗口影响（白底探针窗口常驻到测试结束）。 */
  function winTitleCounts(dbg) {
    const ws = (dbg && Array.isArray(dbg.windows)) ? dbg.windows : [];
    const cnt = (re) => ws.filter(w => re.test(String((w && w.title) || ''))).length;
    return { ball: cnt(/速记球$/), panel: cnt(/速记面板$/), strip: cnt(/新产出$/), total: ws.length };
  }
  function ballHeldSettled(info) {
    const lb = (info && info.layBall) || null;
    if (!info || !lb) return { ok: false, holdOk: false, wrapOk: false, styleOk: false, scrollOk: false, why: 'missing-layout' };
    /* RC46：球窗口独立固定 108×108，球外层位于球窗口局部 (0,0)；旧 hold 逻辑已移除（球窗口不参与面板切换）。
     * 这里验证球外层稳定落位、球 opacity=1 无动画、根容器无滚动、面板侧切换状态结束。 */
    const wrapOk = Math.abs(info.wrapLeft - lb.left) <= 1 && Math.abs(info.wrapTop - lb.top) <= 1 &&
      info.wrapX != null && Math.abs(info.wrapX - lb.left) <= 1 && Math.abs(info.wrapY - lb.top) <= 1;
    const styleOk = info.wrapOpacity === '1' && info.ballOpacity === '1' && info.wrapAnimation === 'none' && info.wrapEnter === false && info.innerBallAnimation === 'none' && info.ballAnimation === 'none' && info.ballVisibility === 'visible';
    const scrollOk = info.rootScrollLeft === 0 && info.rootScrollTop === 0;
    const holdOk = info.holdBall === false && !info.holdFallbackPending && info.switching === false;
    return { ok: holdOk && wrapOk && styleOk && scrollOk, holdOk, wrapOk, styleOk, scrollOk };
  }
  /* RC46 两窗口落位：球窗口 bounds == layout.ballWindow（±tol DIP）、球外层在窗口 (0,0)；
   * 面板打开时面板窗口 bounds == layout.panelWindow（±tol DIP）、面板窗口可见、面板可视区局部 (38,24,360,panelH)（±tol）、
   * 面板窗口 inner 尺寸与 layout.panelWindow（±tol DIP）；面板收起时面板窗口隐藏。 */
  function twoWindowSettled(info, tol) {
    const t = tol == null ? 2 : tol;
    if (!info || !info.layBallWindow || !info.ballWindowBounds) return { ok: false, why: 'missing-bounds' };
    const ballWinOk = rectNear(info.ballWindowBounds, info.layBallWindow, t);
    let panelWinOk = true, panelHiddenOk = true, panelLocalOk = true, panelInnerOk = true;
    if (info.panelOpen) {
      panelWinOk = rectNear(info.panelWindowBounds, info.layWin, t);
      panelHiddenOk = info.panelHidden === false && info.panelWindowVisible === true;
      panelLocalOk = !!(info.layPanelVisual && info.layWin && info.panelLocalRect &&
        Math.round(info.layPanelVisual.x - info.layWin.x) === info.panelLocalRect.x &&
        Math.round(info.layPanelVisual.y - info.layWin.y) === info.panelLocalRect.y &&
        info.panelLocalRect.width === info.layPanelVisual.w && info.panelLocalRect.height === info.layPanelVisual.h &&
        Math.abs(info.panelLocalRect.x - 38) <= t && Math.abs(info.panelLocalRect.y - 24) <= t);
      panelInnerOk = !!info.layWin && Math.abs(info.panelInnerW - info.layWin.width) <= t && Math.abs(info.panelInnerH - info.layWin.height) <= t;
    } else {
      panelWinOk = info.panelWindowVisible !== true;
      panelHiddenOk = info.panelHidden === true;
    }
    return { ok: ballWinOk && panelWinOk && panelHiddenOk && panelLocalOk && panelInnerOk, ballWinOk, panelWinOk, panelHiddenOk, panelLocalOk, panelInnerOk };
  }
  async function waitDpiSettled(label, timeout) {
    await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds; }, label || '等待窗口切换完成', timeout || 5000);
    await waitFor(async () => { const tr = await qjs('window.__qn.transition()'); return !!tr && tr.switching === false; }, (label || '切换') + '：渲染层结束切换', 4000);
    await sleep(320);
  }

  /* ================= RC46 复核补充（P1-1 / P2-1 / P2-2 / P3-1）：main 与高 DPI 分支共用的观测与断言工具 ================= */
  /* 真实 OS 鼠标点击（PowerShell SetCursorPos + mouse_event），用于窄工作区下点击面板页签左端的真实命中测试。 */
  function osClickAt(x, y) {
    try {
      const ix = Math.round(x), iy = Math.round(y);
      const ps = '$sig = \'[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y); [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);\'; ' +
        'Add-Type -MemberDefinition $sig -Name PstQnMouse -Namespace PstQn | Out-Null; ' +
        '[PstQn.PstQnMouse]::SetCursorPos(' + ix + ',' + iy + ') | Out-Null; Start-Sleep -Milliseconds 80; ' +
        '[PstQn.PstQnMouse]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; ' +
        '[PstQn.PstQnMouse]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Write-Output "CLICKED"';
      const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 20000 }).trim();
      return { ok: /CLICKED/.test(out), x: ix, y: iy, out: out.slice(0, 120) };
    } catch (e) { return { ok: false, x, y, error: String(e && e.message || e).slice(0, 200) }; }
  }
  /* RC46 复核 N-1 / N-2：真实 OS 鼠标辅助 —— 窗口句柄（顶层 hwnd）、Win32 命中根窗口 + z-order、光标移动、按下-移动-松开拖拽。 */
  function rc46HwndNum(win) {
    try {
      const b = win.getNativeWindowHandle();
      return b.length >= 8 ? Number(b.readBigUInt64LE(0)) : b.readUInt32LE(0);
    } catch (e) { return -1; }
  }
  function rc46Win32State(ballHwnd, panelHwnd, x, y) {
    try {
      const src = 'using System; using System.Runtime.InteropServices; public static class PstQnR3Win { ' +
        '[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; } ' +
        '[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT pt); ' +
        '[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint f); ' +
        '[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd); ' +
        'public static long HitRoot(int x, int y) { POINT p; p.X = x; p.Y = y; IntPtr h = WindowFromPoint(p); IntPtr r = GetAncestor(h, 2); return (r != IntPtr.Zero ? r : h).ToInt64(); } ' +
        'public static bool Above(long a, long b) { IntPtr h = new IntPtr(a), o = new IntPtr(b); for (int i = 0; i < 8000; i++) { h = GetWindow(h, 3); if (h == IntPtr.Zero) return false; if (h == o) return true; } return false; } }';
      /* Above(panel, ball) 为真 = 从面板向上遍历 z-order 先遇到球 → 球在面板之上 */
      const ps = "Add-Type -TypeDefinition '" + src + "' | Out-Null; Write-Output ('HIT=' + [PstQnR3Win]::HitRoot(" + Math.round(x) + ',' + Math.round(y) + ')); Write-Output (\'Z=\' + [PstQnR3Win]::Above(' + Math.round(panelHwnd) + ',' + Math.round(ballHwnd) + '))';
      const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 20000, windowsHide: true }).trim();
      const hm = /HIT=(-?\d+)/.exec(out);
      const zm = /Z=(True|False)/.exec(out);
      return { ok: !!(hm && zm), hit: hm ? Number(hm[1]) : null, ballAbovePanel: zm ? zm[1] === 'True' : null, raw: out.slice(0, 160) };
    } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
  }
  const rc46RealWa = (() => { try { return Object.assign({}, screen.getPrimaryDisplay().workArea); } catch (e) { return null; } })();
  function rc46OsMove(x, y) {
    try {
      const ps = '$sig = \'[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);\'; ' +
        'Add-Type -MemberDefinition $sig -Name PstQnMove -Namespace PstQn | Out-Null; ' +
        'if ([PstQn.PstQnMove]::SetCursorPos(' + Math.round(x) + ',' + Math.round(y) + ')) { Write-Output "MOVED" } else { Write-Output "MOVEFAIL" }';
      const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 15000, windowsHide: true }).trim();
      return /MOVED/.test(out);
    } catch (e) { return false; }
  }
  function rc46OsDrag(x1, y1, x2, y2) {
    try {
      /* 真实 OS 拖动（mouse_event Down → 分段 Move → Up）。共享桌面上外部光标移动会把拖动带偏：
       * C# 在按下前（3 次采样）/ 按下后（3 次采样）/ 每个分段后（3 次采样，间隔 8ms）/ 结束前（3 次采样）校验光标确实停在本次设置的位置，
       * 一旦被外部移走立即 Up 并返回 DISPLACED:<stage>（调用方复位球后重试）。拖动期间外部光标移动还会经隐式鼠标捕获把球带偏，由调用方落点判定兜底。 */
      const src = 'using System; using System.Threading; using System.Runtime.InteropServices; public static class PstQnDrag { ' +
        '[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; } ' +
        '[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y); ' +
        '[DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p); ' +
        '[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e); ' +
        'public static void Move(int x, int y) { SetCursorPos(x, y); } ' +
        'public static bool At(int x, int y) { POINT p; GetCursorPos(out p); return p.X == x && p.Y == y; } ' +
        'public static void Down() { mouse_event(2, 0, 0, 0, UIntPtr.Zero); } ' +
        'public static void Up() { mouse_event(4, 0, 0, 0, UIntPtr.Zero); } ' +
        'public static string Drag(int x1, int y1, int x2, int y2) { ' +
        'Move(x1, y1); Thread.Sleep(50); POINT p; for (int s = 0; s < 4; s++) { GetCursorPos(out p); if (p.X != x1 || p.Y != y1) return "DISPLACED:pre " + p.X + "," + p.Y; if (s < 3) Thread.Sleep(8); } ' +
        'Down(); POINT q; for (int s = 0; s < 4; s++) { GetCursorPos(out q); if (q.X != x1 || q.Y != y1) { Up(); return "DISPLACED:down " + q.X + "," + q.Y; } if (s < 3) Thread.Sleep(8); } ' +
        'int n = 4; for (int i = 1; i <= n; i++) { int x = x1 + (x2 - x1) * i / n; int y = y1 + (y2 - y1) * i / n; Move(x, y); POINT m; for (int s = 0; s < 4; s++) { GetCursorPos(out m); if (m.X != x || m.Y != y) { Up(); return "DISPLACED:step" + i + " " + m.X + "," + m.Y; } if (s < 3) Thread.Sleep(8); } } ' +
        'for (int s = 0; s < 4; s++) { POINT e; GetCursorPos(out e); if (e.X != x2 || e.Y != y2) { Up(); return "DISPLACED:end " + e.X + "," + e.Y; } if (s < 3) Thread.Sleep(8); } ' +
        'Up(); return "DRAGGED"; } }';
      const ps = "Add-Type -TypeDefinition '" + src + "' | Out-Null; [PstQnDrag]::Drag(" + Math.round(x1) + ',' + Math.round(y1) + ',' + Math.round(x2) + ',' + Math.round(y2) + ')';
      const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 20000, windowsHide: true }).trim();
      const displaced = /DISPLACED/.test(out);
      const dragged = /DRAGGED/.test(out) && !displaced;
      return { ok: dragged, out: out.slice(0, 120), displaced };
    } catch (e) { return { ok: false, displaced: false, error: String(e && e.message || e).slice(0, 200) }; }
  }
  /* RC46 复核 Round 3：共享桌面上其他应用 / 用户可能同时移动系统鼠标，把真实 OS 点击 / 拖动带偏（实测光标在 SetCursorPos 与 mouse_event 之间被外部移到别处）。
   * 真实 OS 鼠标路径仍是第一优先：每次 SetCursorPos 后多次采样校验光标稳定停在目标点；被外部移动 → 立即判定本次干扰，间隔随机 120–250ms 重试（有限次，默认 12）；
   * 只有「重试耗尽且每次都检测到外部位移」才记 interference=true 并由调用方回退到 webContents.sendInputEvent / 渲染层 PointerEvent 断言功能；
   * 光标稳定在目标点、操作已真实执行但目标状态未变化 → 真实失败（不回退、不掩盖缺陷）。 */
  function rc46CursorAt(x, y, tol) {
    try {
      const p = screen.getCursorScreenPoint();
      const t = tol == null ? 2 : tol;
      return Math.abs(p.x - x) <= t && Math.abs(p.y - y) <= t;
    } catch (e) { return false; }
  }
  function rc46RandDelay(min, max) {
    const a = min == null ? 120 : min, b = max == null ? 250 : max;
    return a + Math.round(Math.random() * (b - a));
  }
  async function rc46OsMoveStable(x, y, samples, gapMs) {
    rc46OsMove(x, y);
    await sleep(45);
    const n = samples || 3, g = gapMs || 22;
    for (let i = 0; i < n; i++) {
      await sleep(g);
      if (!rc46CursorAt(x, y, 2)) return { ok: false, sample: i };
    }
    return { ok: true };
  }
  /* 光标稳定停在 (x,y) 且 click-through 状态满足 cond 才返回 ok；光标被外部移走 → why:'displaced'（干扰）；光标稳定但状态不满足 → why:'condition'（真实失败）。 */
  async function rc46OsWaitStableAt(x, y, cond, opts) {
    const tries = (opts && opts.tries) || 2;
    for (let i = 0; i < tries; i++) {
      const st = await rc46OsMoveStable(x, y, 3, 22);
      if (!st.ok) { await sleep(rc46RandDelay()); continue; }
      let d = qn.getDebugState();
      if (!cond || cond(d.ballClickThrough)) return { ok: true, tries: i + 1, dbg: d, clickThrough: d.ballClickThrough };
      await sleep(55);
      if (!rc46CursorAt(x, y, 2)) { await sleep(rc46RandDelay()); continue; }
      d = qn.getDebugState();
      if (!cond || cond(d.ballClickThrough)) return { ok: true, tries: i + 1, dbg: d, clickThrough: d.ballClickThrough };
      return { ok: false, why: 'condition', tries: i + 1, dbg: d, clickThrough: d.ballClickThrough };
    }
    return { ok: false, why: 'displaced', tries };
  }
  /* 真实 OS 点击 + 光标稳定校验（C# SetCursorPos → 3 次采样 → Down → 校验 → Up）；返回 clicked / displaced。 */
  function rc46OsClickVerdict(x, y, preMs, downMs) {
    try {
      const src = 'using System; using System.Threading; using System.Runtime.InteropServices; public static class PstQnR3Click { ' +
        '[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; } ' +
        '[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y); ' +
        '[DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p); ' +
        '[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e); ' +
        'public static string Click(int x, int y, int pre, int down) { ' +
        'SetCursorPos(x, y); Thread.Sleep(pre); POINT p; ' +
        'for (int i = 0; i < 3; i++) { GetCursorPos(out p); if (p.X != x || p.Y != y) return "DISPLACED:pre " + p.X + "," + p.Y; Thread.Sleep(18); } ' +
        'mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(down); POINT q; GetCursorPos(out q); ' +
        'if (q.X != x || q.Y != y) { mouse_event(4, 0, 0, 0, UIntPtr.Zero); return "DISPLACED:down " + q.X + "," + q.Y; } ' +
        'mouse_event(4, 0, 0, 0, UIntPtr.Zero); return "CLICKED"; } }';
      const ps = "Add-Type -TypeDefinition '" + src + "' | Out-Null; [PstQnR3Click]::Click(" + Math.round(x) + ',' + Math.round(y) + ',' + Math.round(preMs == null ? 40 : preMs) + ',' + Math.round(downMs == null ? 55 : downMs) + ')';
      const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 20000, windowsHide: true }).trim();
      const displaced = /DISPLACED/.test(out);
      const clicked = /CLICKED/.test(out) && !displaced;
      return { ok: clicked, clicked, displaced, status: out.slice(0, 120), x: Math.round(x), y: Math.round(y) };
    } catch (e) { return { ok: false, clicked: false, displaced: false, status: 'ERR:' + String(e && e.message || e).slice(0, 120), x: Math.round(x), y: Math.round(y) }; }
  }
  /* 真实 OS 点击 + 状态校验 + 干扰重试。返回 { ok, via:'os'|'none', attempts, displaced, stableClicks, undelivered, interference, realFailure, verify, clickThrough }。
   * opts.evCheck（可选）：点击后稳定校验失败时调用，返回 { delivered:boolean, ev }；delivered===false 表示 OS 按下/点击事件没有送达目标渲染层
   * （共享桌面上外部窗口鼠标捕获等干扰），计为干扰并重试；delivered===true 但状态未变化 → 真实失败（不回退、不掩盖缺陷）。 */
  /* 把光标移出球窗口，避免悬停上浮样式干扰位置断言。 */
  async function rc46ParkCursorAway(rect) {
    if (process.platform !== 'win32' || !rect) return;
    const p = screen.getCursorScreenPoint();
    const m = 16;
    if (p.x < rect.x - m || p.y < rect.y - m || p.x > rect.x + rect.width + m || p.y > rect.y + rect.height + m) return;
    const wa = rc46RealWa || { x: 0, y: 0, width: 1280, height: 720 };
    const tx = rect.x + rect.width / 2 < wa.x + wa.width / 2 ? wa.x + Math.round(wa.width * 0.75) : wa.x + Math.round(wa.width * 0.25);
    const ty = rect.y + rect.height / 2 < wa.y + wa.height / 2 ? wa.y + Math.round(wa.height * 0.75) : wa.y + Math.round(wa.height * 0.25);
    rc46OsMove(tx, ty);
    await sleep(350);
  }
  /* 采样期间若光标又移回球上，临时让球不接收指针，避免悬停样式干扰。这些用例都由程序触发，不依赖球上的指针。 */
  async function rc46ShieldBallHover(rect, on) {
    if (on) await rc46ParkCursorAway(rect);
    const hovered = await bjs('(function(on){ var h=!!document.querySelector("#qn-ball-wrap :hover"); var s=document.getElementById("__rc46Shield"); if(on&&!s){ s=document.createElement("style"); s.id="__rc46Shield"; s.textContent="html,body,body *{pointer-events:none !important}"; document.head.appendChild(s); } if(!on&&s) s.remove(); return h; })(' + (on ? 'true' : 'false') + ')');
    if (on && hovered) {
      try { ballWindow().webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); ballWindow().webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 }); } catch (e) {}
      await sleep(300);
    }
  }
  /* 用一个与产品无关的普通窗口探测系统注入的点击能否送达。
   * 返回 'blocked'（独立窗口也收不到）、'ok'（能收到）或 'unknown'（无法判断，按真实失败处理）。 */
  async function rc46ProbeOsInput() {
    let probe = null;
    const pw = panelWindow();
    const hadFocus = !!(pw && !pw.isDestroyed() && pw.isFocused());
    try {
      const wa = rc46RealWa;
      if (!wa) return 'unknown';
      const spots = [[0.8, 0.6], [0.6, 0.3], [0.7, 0.85], [0.5, 0.5]].map(s => ({ x: wa.x + Math.round(wa.width * s[0]), y: wa.y + Math.round(wa.height * s[1]) }));
      let { x, y } = spots[0];
      probe = new electron.BrowserWindow({
        x: x - 80, y: y - 60, width: 160, height: 120, frame: false, show: false, resizable: false,
        skipTaskbar: true, focusable: false, alwaysOnTop: true, backgroundColor: '#808080',
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
      });
      await probe.loadURL('data:text/html,<body style="margin:0;height:100vh"><script>window.n=0;addEventListener("pointerdown",function(){window.n++},true)</script></body>');
      probe.setAlwaysOnTop(true, 'screen-saver');
      probe.showInactive();
      probe.moveTop();
      await sleep(300);
      const hwnd = rc46HwndNum(probe);
      let placed = false;
      for (const s of spots) {
        x = s.x; y = s.y;
        probe.setBounds({ x: x - 80, y: y - 60, width: 160, height: 120 });
        probe.moveTop();
        await sleep(120);
        const hit = rc46Win32State(hwnd, hwnd, x, y);
        if (hit.ok && hit.hit === hwnd) { placed = true; break; }
      }
      if (!placed) return 'unknown';
      let missed = 0;
      for (let i = 0; i < 5 && missed < 2; i++) {
        const v = rc46OsClickVerdict(x, y, 60, 60);
        if (!v.clicked) { if (v.displaced) { await sleep(300); continue; } return 'unknown'; }
        await sleep(300);
        if ((await probe.webContents.executeJavaScript('window.n')) > 0) return 'ok';
        missed += 1;
      }
      return missed === 2 ? 'blocked' : 'unknown';
    } catch (e) {
      return 'unknown';
    } finally {
      try { if (probe && !probe.isDestroyed()) probe.destroy(); } catch (e) {}
      try { if (hadFocus && pw && !pw.isDestroyed()) { pw.focus(); await sleep(120); } } catch (e) {}
    }
  }
  const rc46PanelEvReset = '(function(){ if(window.__r3PanelEv===undefined){ ["pointerdown","mousedown"].forEach(function(t){ window.addEventListener(t,function(){ window.__r3PanelEv++; },true); }); } window.__r3PanelEv=0; return true; })()';
  /* opts.panelClick：面板上的点击。面板没收到按下、且独立探测窗口同样收不到时，判为环境拦截并允许回退。 */
  async function rc46OsClickRobust(x, y, verify, opts) {
    const res = await rc46OsClickRobustInner(x, y, verify, opts);
    if (opts && opts.panelClick) {
      if (!Array.isArray(details.rc46PanelClicks)) details.rc46PanelClicks = [];
      details.rc46PanelClicks.push({ name: opts.panelClick, via: res.ok ? 'os' : (res.interference ? 'fallback' : 'none'), osInputBlocked: !!res.osInputBlocked, probe: res.osProbe || null });
    }
    return res;
  }
  async function rc46OsClickRobustInner(x, y, verify, opts) {
    const max = (opts && opts.max) || 12;
    const settleMs = (opts && opts.settleMs) || 170;
    const cond = opts && opts.cond;
    let attempts = 0, displacedCount = 0, stableClicks = 0, undelivered = 0, lastEv = null, lastVerify = null, lastVerdict = null, lastCt = null, condFail = null, condFails = 0;
    for (let i = 0; i < max; i++) {
      attempts += 1;
      if (opts && opts.beforeAttempt) { try { await opts.beforeAttempt(attempts); } catch (eBefore) {} }
      let panelEvArmed = false;
      if (opts && opts.panelClick) { try { panelEvArmed = (await pjs(rc46PanelEvReset)) === true; } catch (eArm) {} }
      const st = await rc46OsWaitStableAt(x, y, cond, { tries: 2 });
      if (!st.ok) {
        if (st.why === 'condition') {
          /* 光标稳定在目标点但 click-through 状态/校验条件不满足：先给一次宽限（poll 收敛），连续两次稳定不满足才算真实失败 */
          condFails += 1;
          condFail = { ignoring: st.clickThrough && st.clickThrough.ignoring, inside: st.clickThrough && st.clickThrough.inside };
          if (condFails >= 2) break;
          await sleep(150);
          continue;
        }
        displacedCount += 1;
        await sleep(rc46RandDelay());
        continue;
      }
      lastCt = st.clickThrough;
      const v = rc46OsClickVerdict(x, y, 40, 55);
      lastVerdict = v;
      if (!v.clicked) {
        if (v.displaced) displacedCount += 1;
        await sleep(rc46RandDelay());
        continue;
      }
      stableClicks += 1;
      await sleep(settleMs);
      try { lastVerify = await verify(attempts); } catch (e) { lastVerify = { ok: false, error: String(e && e.message || e).slice(0, 120) }; }
      if (lastVerify && lastVerify.ok) return { ok: true, via: 'os', attempts, displaced: displacedCount, stableClicks, verify: lastVerify, verdict: v, clickThrough: lastCt };
      await sleep(120);
      try { lastVerify = await verify(attempts); } catch (e2) { lastVerify = { ok: false }; }
      if (lastVerify && lastVerify.ok) return { ok: true, via: 'os', attempts, displaced: displacedCount, stableClicks, undelivered, verify: lastVerify, verdict: v, clickThrough: lastCt };
      /* 事件送达判定：只有目标渲染层确实收到了这次点击（evCheck.delivered）但状态仍未变化，才算真实失败；否则记为干扰重试 */
      if (opts && opts.evCheck) {
        try { lastEv = await opts.evCheck(attempts); } catch (eEv) { lastEv = null; }
        if (lastEv && lastEv.delivered === false) {
          undelivered += 1;
          await sleep(rc46RandDelay());
          continue;
        }
      }
      let osProbe = null;
      if (panelEvArmed) {
        let got = -1;
        try { got = await pjs('window.__r3PanelEv'); } catch (eRead) {}
        if (got === 0) {
          osProbe = await rc46ProbeOsInput();
          if (osProbe === 'ok' && attempts < 3 && i < max - 1) {
            /* 点击失败时环境可能正被拦截、探测时已恢复：重试，连续失败才算真实失败。 */
            continue;
          }
          if (osProbe === 'blocked') {
            return { ok: false, via: 'none', attempts, displaced: displacedCount, stableClicks, undelivered: undelivered + 1, lastEv, verify: lastVerify, verdict: v, clickThrough: lastCt, realFailure: false, interference: true, osInputBlocked: true, osProbe };
          }
        }
      }
      /* 光标稳定、真实点击已执行且事件已送达但目标状态未变化 → 真实失败（不回退） */
      return { ok: false, via: 'none', osProbe, attempts, displaced: displacedCount, stableClicks, undelivered, lastEv, verify: lastVerify, verdict: v, clickThrough: lastCt, realFailure: true, interference: false };
    }
    const interference = !condFail && (displacedCount > 0 || undelivered > 0) && stableClicks === undelivered;
    return { ok: false, via: 'none', attempts, displaced: displacedCount, stableClicks, undelivered, lastEv, verify: lastVerify, verdict: lastVerdict, clickThrough: lastCt, interference, realFailure: !!condFail || !interference, condFail };
  }
  /* 回退路径（仅 interference=true 时使用）：webContents.sendInputEvent 鼠标点击（窗口局部坐标）。 */
  async function rc46SendInputClick(winObj, localX, localY) {
    try {
      const lx = Math.round(localX), ly = Math.round(localY);
      winObj.webContents.sendInputEvent({ type: 'mouseDown', x: lx, y: ly, button: 'left', clickCount: 1 });
      await sleep(70);
      winObj.webContents.sendInputEvent({ type: 'mouseUp', x: lx, y: ly, button: 'left', clickCount: 1 });
      return { ok: true, x: lx, y: ly };
    } catch (e) { return { ok: false, x: Math.round(localX), y: Math.round(localY), error: String(e && e.message || e).slice(0, 160) }; }
  }
  /* 回退路径（仅 interference=true 时使用）：渲染层 PointerEvent 拖动球（pointerdown → 分段 pointermove → pointerup），走真实球渲染层拖动链路。 */
  async function rc46BallPointerDragDx(dx) {
    try {
      const cur = qn.getDebugState();
      const bb = cur.windowBounds;
      const br = await bjs('window.__qn.ballRect()');
      const cx = br.x + br.width / 2, cy = br.y + br.height / 2;
      const sx = bb.x + cx, sy = bb.y + cy;
      const steps = [0.2, 0.4, 0.6, 0.8, 1.0].map(f => Math.round(dx * f));
      const lines = [];
      lines.push('var b=document.getElementById("qn-ball");');
      lines.push('function mk(type,x,y,buttons){ return new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:91,pointerType:"mouse",isPrimary:true,button:0,buttons:buttons,clientX:' + cx + ',clientY:' + cy + ',screenX:x,screenY:y}); }');
      lines.push('b.dispatchEvent(mk("pointerdown",' + sx + ',' + sy + ',1));');
      lines.push('b.dispatchEvent(mk("pointermove",' + (sx + steps[0]) + ',' + sy + ',1));');
      lines.push('b.dispatchEvent(mk("pointermove",' + (sx + steps[2]) + ',' + sy + ',1));');
      lines.push('b.dispatchEvent(mk("pointermove",' + (sx + steps[4]) + ',' + sy + ',1));');
      lines.push('b.dispatchEvent(mk("pointerup",' + (sx + steps[4]) + ',' + sy + ',0));');
      await bjs('(function(){' + lines.join(' ') + '})()');
      return { ok: true, from: { x: bb.x, y: bb.y }, dx, to: { x: bb.x + dx, y: bb.y } };
    } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 160) }; }
  }
  /* 球渲染层指针/点击事件计数器（安装并清零）：用于区分「OS 事件未送达球渲染层（外部窗口鼠标捕获 / 干扰）」与「事件已送达球渲染层但功能无效（真实失败）」。 */
  async function rc46ResetBallEv() {
    const code = '(function(){ if(!window.__r3Ev){ window.__r3Ev={down:0,move:0,up:0,click:0,cancel:0,lost:0,downAt:null,lastMove:null,lastUp:null}; ["pointerdown","pointermove","pointerup","click","pointercancel","lostpointercapture"].forEach(function(t){ window.addEventListener(t,function(e){ var k=window.__r3Ev; k[t==="pointerdown"?"down":t==="pointermove"?"move":t==="pointerup"?"up":t==="click"?"click":t==="pointercancel"?"cancel":"lost"]++; if(t==="pointerdown") k.downAt={x:e.screenX,y:e.screenY,id:e.pointerId,btn:e.button,tgt:(e.target&&e.target.id)||""}; if(t==="pointermove") k.lastMove={x:e.screenX,y:e.screenY}; if(t==="pointerup") k.lastUp={x:e.screenX,y:e.screenY}; }, true); }); } var r=window.__r3Ev; r.down=0; r.move=0; r.up=0; r.click=0; r.cancel=0; r.lost=0; r.downAt=null; r.lastMove=null; r.lastUp=null; return true; })()';
    try { await bjs(code); return true; } catch (e) { return false; }
  }
  async function rc46ReadBallEv() {
    try { return (await bjs('window.__r3Ev')) || null; } catch (e) { return null; }
  }
  /* 球窗口渲染层 rAF 采样（与 main RC46 块内探针同一份代码；dpi 分支复用）。 */
  function rc46BallProbeCode() {
    return '(' + (function () {
      if (window.__rc46ball && window.__rc46ball.uninstall) { try { window.__rc46ball.uninstall(); } catch (e) {} }
      var T = { active: false, samples: [] };
      function snap(tag) {
        var root = document.getElementById('qn-root');
        var wrap = document.getElementById('qn-ball-wrap');
        var ball = document.getElementById('qn-ball');
        var wcs = wrap ? getComputedStyle(wrap) : null;
        var bcs = ball ? getComputedStyle(ball) : null;
        var wr = wrap ? wrap.getBoundingClientRect() : null;
        var br = ball ? ball.getBoundingClientRect() : null;
        var st = window.__qn.getState();
        var lay = (st && st.layout) || {};
        var se = document.scrollingElement || document.documentElement;
        var s = {
          tag: tag, t: Math.round(performance.now() * 10) / 10,
          wrapOpacity: wcs ? wcs.opacity : '', wrapVisibility: wcs ? wcs.visibility : '', wrapDisplay: wcs ? wcs.display : '', wrapAnimation: wcs ? wcs.animationName : '',
          ballOpacity: bcs ? bcs.opacity : '', ballVisibility: bcs ? bcs.visibility : '', ballAnimation: bcs ? bcs.animationName : '', ballTransform: bcs ? bcs.transform : '',
          wrapEnter: !!(wrap && wrap.classList.contains('is-enter')),
          rootClass: root ? String(root.className) : '',
          rootScrollLeft: root ? root.scrollLeft : -1, rootScrollTop: root ? root.scrollTop : -1,
          docScrollLeft: se ? se.scrollLeft : -1, docScrollTop: se ? se.scrollTop : -1,
          wrapLeft: wrap ? wrap.offsetLeft : -1, wrapTop: wrap ? wrap.offsetTop : -1,
          wrapX: wr ? Math.round(wr.x * 10) / 10 : NaN, wrapY: wr ? Math.round(wr.y * 10) / 10 : NaN,
          wrapW: wr ? Math.round(wr.width) : NaN, wrapH: wr ? Math.round(wr.height) : NaN,
          ballX: br ? Math.round(br.x * 10) / 10 : NaN, ballY: br ? Math.round(br.y * 10) / 10 : NaN,
          ballW: br ? Math.round(br.width) : NaN, ballH: br ? Math.round(br.height) : NaN,
          innerW: window.innerWidth, innerH: window.innerHeight,
          panelOpen: !!(st && st.panelOpen), side: lay.side || '', mode: lay.mode || '',
          layoutBallWindow: lay.ballWindow ? { x: lay.ballWindow.x, y: lay.ballWindow.y, width: lay.ballWindow.width, height: lay.ballWindow.height } : null,
          layoutBall: lay.ball ? { left: lay.ball.left, top: lay.ball.top, width: lay.ball.width, height: lay.ball.height } : null,
          stateRev: st && st.rev != null ? st.rev : 0,
          motion: document.documentElement.getAttribute('data-motion') || '',
          panelEls: document.querySelectorAll('#qn-panel, .qn-panel, #qn-toast, #qn-note-input, #qn-tab-note').length
        };
        if (T.active) T.samples.push(s);
        return s;
      }
      var rafId = 0;
      T.start = function () {
        T.samples = []; T.active = true; snap('start');
        var tick = function () { if (!T.active) return; snap('raf'); rafId = requestAnimationFrame(tick); };
        rafId = requestAnimationFrame(tick);
        return true;
      };
      T.stop = function () { snap('stop'); T.active = false; if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } return T.samples.slice(); };
      T.uninstall = function () { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } T.active = false; return true; };
      window.__rc46ball = T;
      return { ok: true, qn: !!(window.__qn && window.__qn.transition) };
    }).toString() + ')()';
  }
  /* 面板窗口渲染层 rAF + __qnSyncApply / __qnEndTransition 钩子采样（dpi 分支复用）。 */
  function rc46PanelProbeCode() {
    return '(' + (function () {
      if (window.__rc46panel && window.__rc46panel.uninstall) { try { window.__rc46panel.uninstall(); } catch (e) {} }
      var T = { active: false, samples: [] };
      function snap(tag) {
        var root = document.getElementById('qn-root');
        var panel = document.getElementById('qn-panel');
        var pcs = panel ? getComputedStyle(panel) : null;
        var pr = panel ? panel.getBoundingClientRect() : null;
        var st = window.__qn.getState();
        var lay = (st && st.layout) || {};
        var se = document.scrollingElement || document.documentElement;
        var det = null; try { det = window.__qn.detail(); } catch (e) {}
        var s = {
          tag: tag, t: Math.round(performance.now() * 10) / 10,
          switching: !!(root && root.classList.contains('is-switching')),
          rootClass: root ? String(root.className) : '',
          panelHidden: panel ? panel.hidden : null,
          panelEnter: !!(panel && panel.classList.contains('is-enter')),
          panelOpacity: pcs ? pcs.opacity : '', panelVisibility: pcs ? pcs.visibility : '', panelDisplay: pcs ? pcs.display : '', panelAnimation: pcs ? pcs.animationName : '',
          panelRect: pr ? { x: Math.round(pr.left), y: Math.round(pr.top), left: Math.round(pr.left), top: Math.round(pr.top), width: Math.round(pr.width), height: Math.round(pr.height) } : null,
          panelStyle: panel ? { left: panel.style.left, top: panel.style.top, width: panel.style.width, height: panel.style.height } : null,
          rootScrollLeft: root ? root.scrollLeft : -1, rootScrollTop: root ? root.scrollTop : -1,
          docScrollLeft: se ? se.scrollLeft : -1, docScrollTop: se ? se.scrollTop : -1,
          innerW: window.innerWidth, innerH: window.innerHeight,
          panelOpen: !!(st && st.panelOpen), tab: window.__qn.tab(),
          detailOpen: !!(det && det.open === true),
          activeEl: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : '',
          motion: document.documentElement.getAttribute('data-motion') || '',
          stateRev: st && st.rev != null ? st.rev : 0,
          layoutMode: lay.mode || '', layoutSide: lay.side || '',
          layoutBallWindow: lay.ballWindow ? { x: lay.ballWindow.x, y: lay.ballWindow.y, width: lay.ballWindow.width, height: lay.ballWindow.height } : null,
          layoutPanelWindow: lay.panelWindow ? { x: lay.panelWindow.x, y: lay.panelWindow.y, width: lay.panelWindow.width, height: lay.panelWindow.height } : null,
          layoutPanelVisual: lay.panelVisual ? { x: lay.panelVisual.x, y: lay.panelVisual.y, w: lay.panelVisual.w, h: lay.panelVisual.h } : null,
          layoutPanel: lay.panel ? { left: lay.panel.left, top: lay.panel.top, width: lay.panel.width, height: lay.panel.height } : null,
          ballEls: document.querySelectorAll('.qn-ball, .qn-ball-wrap, #qn-ball, #qn-ball-wrap, #qn-ball-dot').length,
          ballWrap: !!document.getElementById('qn-ball-wrap') || !!document.getElementById('qn-ball')
        };
        if (T.active) T.samples.push(s);
        return s;
      }
      var origSync = window.__qnSyncApply, origEnd = window.__qnEndTransition;
      window.__qnSyncApply = function (c) { snap('before-sync'); var r; try { r = origSync(c); } finally { snap('after-sync'); } return r; };
      window.__qnEndTransition = function () { snap('before-end'); var r; try { r = origEnd(); } finally { snap('after-end'); } return r; };
      var onResize = function () { snap('resize'); };
      window.addEventListener('resize', onResize);
      var rafId = 0;
      T.start = function () {
        T.samples = []; T.active = true; snap('start');
        var tick = function () { if (!T.active) return; snap('raf'); rafId = requestAnimationFrame(tick); };
        rafId = requestAnimationFrame(tick);
        return true;
      };
      T.stop = function () { snap('stop'); T.active = false; if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } return T.samples.slice(); };
      T.uninstall = function () { window.__qnSyncApply = origSync; window.__qnEndTransition = origEnd; window.removeEventListener('resize', onResize); if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } T.active = false; return true; };
      window.__rc46panel = T;
      return { ok: true, sync: typeof origSync, end: typeof origEnd };
    }).toString() + ')()';
  }
  function rc46WinAreas() {
    return screen.getAllDisplays().map(d => { const wa = d.workArea || d.bounds || {}; return { x: wa.x, y: wa.y, width: wa.width, height: wa.height }; });
  }
  function rc46PrimaryWorkArea() {
    const d = screen.getPrimaryDisplay();
    const wa = d && (d.workArea || d.bounds);
    return wa ? { x: wa.x, y: wa.y, width: wa.width, height: wa.height } : null;
  }
  function rc46LayoutFor(ballPos, open) {
    return core.computeLayout({ ballPos: ballPos ? { x: ballPos.x, y: ballPos.y } : undefined, mode: open ? 'open' : 'closed', workAreas: rc46WinAreas(), primaryWorkArea: rc46PrimaryWorkArea() });
  }
  function rc46RectsIntersect(a, b) {
    if (!a || !b) return false;
    const ax = a.x, ay = a.y, aw = a.w != null ? a.w : a.width, ah = a.h != null ? a.h : a.height;
    const bx = b.x, by = b.y, bw = b.w != null ? b.w : b.width, bh = b.h != null ? b.h : b.height;
    if (!(aw > 0 && ah > 0 && bw > 0 && bh > 0)) return false;
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }
  function rc46UniqArr(arr) {
    const out = [];
    for (const v of arr) { const k = JSON.stringify(v); if (out.indexOf(k) < 0) out.push(k); }
    return out.map(k => JSON.parse(k));
  }
  /* 主进程插桩：球窗口与面板窗口的 setBounds/setPosition/setSize 调用 + 球窗口 move 事件（高 DPI / refresh 不变量断言用）。 */
  function rc46InstallMoveProbe() {
    const bw = ballWindow();
    const pw = panelWindow();
    const probe = { moves: [], moveEvents: [], panelMoves: [], installed: false, orig: {}, porig: {}, onMove: null, bw, pw };
    try {
      if (bw && !bw.isDestroyed()) {
        probe.orig.setBounds = bw.setBounds;
        probe.orig.setPosition = bw.setPosition;
        probe.orig.setSize = bw.setSize;
        bw.setBounds = function (b, a) { probe.moves.push({ fn: 'setBounds', x: b && b.x, y: b && b.y, w: b && b.width, h: b && b.height }); return probe.orig.setBounds.call(bw, b, a); };
        bw.setPosition = function (x, y, a) { probe.moves.push({ fn: 'setPosition', x: x, y: y }); return probe.orig.setPosition.call(bw, x, y, a); };
        bw.setSize = function (w, h, a) { probe.moves.push({ fn: 'setSize', w: w, h: h }); return probe.orig.setSize.call(bw, w, h, a); };
        probe.onMove = function () { try { const b = bw.getBounds(); probe.moveEvents.push({ x: b.x, y: b.y, w: b.width, h: b.height }); } catch (e) {} };
        bw.on('move', probe.onMove);
        probe.installed = bw.setBounds !== probe.orig.setBounds && bw.setPosition !== probe.orig.setPosition && bw.setSize !== probe.orig.setSize;
      }
    } catch (e) { probe.installed = false; }
    try {
      if (pw && !pw.isDestroyed()) {
        probe.porig.setBounds = pw.setBounds;
        probe.porig.setPosition = pw.setPosition;
        probe.porig.setSize = pw.setSize;
        pw.setBounds = function (b, a) { probe.panelMoves.push({ fn: 'setBounds', x: b && b.x, y: b && b.y, w: b && b.width, h: b && b.height }); return probe.porig.setBounds.call(pw, b, a); };
        pw.setPosition = function (x, y, a) { probe.panelMoves.push({ fn: 'setPosition', x: x, y: y }); return probe.porig.setPosition.call(pw, x, y, a); };
        pw.setSize = function (w, h, a) { probe.panelMoves.push({ fn: 'setSize', w: w, h: h }); return probe.porig.setSize.call(pw, w, h, a); };
      }
    } catch (e) {}
    probe.reset = function () { probe.moves.length = 0; probe.moveEvents.length = 0; probe.panelMoves.length = 0; };
    probe.uninstall = function () {
      try {
        if (bw && !bw.isDestroyed() && probe.orig.setBounds) { bw.setBounds = probe.orig.setBounds; bw.setPosition = probe.orig.setPosition; bw.setSize = probe.orig.setSize; }
        if (bw && probe.onMove) { try { bw.removeListener('move', probe.onMove); } catch (e) {} }
        if (pw && !pw.isDestroyed() && probe.porig.setBounds) { pw.setBounds = probe.porig.setBounds; pw.setPosition = probe.porig.setPosition; pw.setSize = probe.porig.setSize; }
      } catch (e) {}
    };
    return probe;
  }
  async function rc46WaitSettledQuick(label) {
    await sleep(20);
    await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds; }, (label || '') + '：主进程切换结束', 6000);
    await waitFor(async () => { const tr = await pjs('window.__qn.transition()'); return !!tr && tr.switching === false; }, (label || '') + '：渲染层切换结束', 4000);
    await sleep(90);
  }
  /* 观测一次操作：主进程 10ms 采样球/面板窗口 bounds + 两窗口 rAF/切换钩子采样 + 球/面板窗口 setBounds/move 插桩。 */
  async function rc46TraceProbe(probe, triggerFn, label) {
    const bw = ballWindow(), pw = panelWindow();
    const pre = { ball: bw.getBounds(), panel: pw.getBounds(), visible: bw.isVisible(), panelVisible: pw.isVisible(), transitionCount: qn.getDebugState().transitionCount };
    probe.reset();
    const trPre = await pjs('window.__qn.transition()');
    const btPre = await bjs('window.__qn.transition()');
    await bjs('window.__rc46ball.start()');
    await pjs('window.__rc46panel.start()');
    const mainSamples = [];
    const pushSample = () => {
      try {
        const bb = bw.getBounds();
        const pb = pw.getBounds();
        mainSamples.push({ t: Date.now(), ball: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, visible: bw.isVisible() }, panel: { x: pb.x, y: pb.y, w: pb.width, h: pb.height, visible: pw.isVisible() } });
      } catch (e) {}
    };
    pushSample();
    const timer = setInterval(pushSample, 10);
    await sleep(40);
    pushSample();
    await triggerFn();
    await rc46WaitSettledQuick(label);
    await sleep(70);
    pushSample();
    clearInterval(timer);
    const ballSamples = await bjs('window.__rc46ball.stop()');
    const panelSamples = await pjs('window.__rc46panel.stop()');
    const after = { ball: bw.getBounds(), panel: pw.getBounds(), visible: bw.isVisible(), panelVisible: pw.isVisible(), transitionCount: qn.getDebugState().transitionCount };
    const trPost = await pjs('window.__qn.transition()');
    const btPost = await bjs('window.__qn.transition()');
    return { pre, after, ballSamples, panelSamples, mainSamples, moves: probe.moves.slice(), moveEvents: probe.moveEvents.slice(), panelMoves: probe.panelMoves.slice(), dbgAfter: qn.getDebugState(), trPre, trPost, btPre, btPost };
  }
  /* 高 DPI / refresh 不变量审计（与 main RC46 rc46Audit 同口径，高 DPI 取整允许 ±tol DIP；不要求球窗口 bounds 与目标严格相等，而要求整段 trace 内球窗口 bounds 不变且 setBounds/move 为 0）。 */
  function rc46AuditTrace(trace, opt) {
    const o = opt || {};
    const tol = o.tol == null ? 2 : o.tol;
    const bs = trace.ballSamples || [];
    const ps = trace.panelSamples || [];
    const ms = trace.mainSamples || [];
    const dbg = trace.dbgAfter || {};
    const inOpen = !!o.open;
    const want = o.want || rc46LayoutFor(dbg.ballPos || trace.pre.ball, inOpen);
    const anchorX = want.ballWindow.x, anchorY = want.ballWindow.y;
    const preBall = trace.pre.ball, prePanel = trace.pre.panel;
    const afterBall = trace.after.ball, afterPanel = trace.after.panel;
    const expectedTransition = o.expectTransition === true;
    const ballChanged = ms.filter(s => s.ball.x !== preBall.x || s.ball.y !== preBall.y || s.ball.w !== preBall.width || s.ball.h !== preBall.height || s.ball.visible !== true);
    const panelChanged = ms.filter(s => s.panel.x !== prePanel.x || s.panel.y !== prePanel.y || s.panel.w !== prePanel.width || s.panel.h !== prePanel.height);
    const boundsStable = afterBall.x === preBall.x && afterBall.y === preBall.y && afterBall.width === preBall.width && afterBall.height === preBall.height && trace.after.visible === true;
    const movesOk = trace.moves.length === 0;
    const moveEventsBad = (trace.moveEvents || []).filter(m => m.x !== preBall.x || m.y !== preBall.y || m.w !== preBall.width || m.h !== preBall.height);
    const ballBad = bs.filter(s => {
      const cls = ' ' + s.rootClass + ' ';
      if (cls.indexOf(' is-open ') >= 0 || cls.indexOf(' is-enter ') >= 0) return true;
      if (s.wrapEnter !== false) return true;
      if (s.wrapOpacity !== '1' || s.ballOpacity !== '1') return true;
      if (s.wrapVisibility !== 'visible' || s.ballVisibility !== 'visible') return true;
      if (!s.wrapDisplay || s.wrapDisplay === 'none') return true;
      if (s.wrapAnimation !== 'none' || s.ballAnimation !== 'none') return true;
      if (s.rootScrollLeft !== 0 || s.rootScrollTop !== 0 || s.docScrollLeft !== 0 || s.docScrollTop !== 0) return true;
      if (s.wrapLeft !== 0 || s.wrapTop !== 0 || Math.abs(s.wrapX) > 1 || Math.abs(s.wrapY) > 1) return true;
      if (s.wrapW !== 108 || s.wrapH !== 108 || Math.abs(s.innerW - 108) > tol || Math.abs(s.innerH - 108) > tol) return true;
      if (Math.abs(s.ballX - 24) > 1 || Math.abs(s.ballY - 24) > 1 || Math.abs(s.ballW - 60) > 1 || Math.abs(s.ballH - 60) > 1) return true;
      if (s.panelEls !== 0) return true;
      if (!s.layoutBallWindow || Math.abs(s.layoutBallWindow.x - anchorX) > 1 || Math.abs(s.layoutBallWindow.y - anchorY) > 1 || s.layoutBallWindow.width !== 108 || s.layoutBallWindow.height !== 108) return true;
      if (!s.layoutBall || s.layoutBall.left !== 0 || s.layoutBall.top !== 0) return true;
      if (o.reduced && s.motion !== 'reduced') return true;
      return false;
    });
    const panelBallEls = ps.filter(s => s.ballEls !== 0 || s.ballWrap === true);
    const panelScrolled = ps.filter(s => s.rootScrollLeft !== 0 || s.rootScrollTop !== 0 || s.docScrollLeft !== 0 || s.docScrollTop !== 0);
    const swSamples = ps.filter(s => s.switching === true);
    const swPanelBad = swSamples.filter(s => s.panelOpacity !== '0' || s.panelAnimation !== 'none' || (inOpen && s.panelVisibility === 'hidden'));
    const hookSamples = ps.filter(s => s.tag === 'before-sync' || s.tag === 'after-sync' || s.tag === 'before-end' || s.tag === 'after-end');
    const pStart = ps[0] || null;
    const pStop = ps[ps.length - 1] || null;
    const pAfterEnd = ps.find(s => s.tag === 'after-end') || null;
    const switchingSeen = swSamples.length > 0;
    const tcDelta = trace.after.transitionCount - trace.pre.transitionCount;
    const syncDelta = (trace.trPost.syncApplyCount || 0) - (trace.trPre.syncApplyCount || 0);
    const endDelta = (trace.trPost.endTransitionCount || 0) - (trace.trPre.endTransitionCount || 0);
    const transitionOk = expectedTransition
      ? !!(switchingSeen && tcDelta === 1 && syncDelta === 1 && endDelta === 1 && swPanelBad.length === 0 && hookSamples.length >= 2 &&
          pAfterEnd && pAfterEnd.switching === false && pAfterEnd.panelHidden === !inOpen && pAfterEnd.panelEnter === (inOpen && !o.reduced))
      : !!(tcDelta === 0 && syncDelta === 0 && endDelta === 0 && !switchingSeen && hookSamples.length === 0);
    const panelMovesOk = expectedTransition ? true : trace.panelMoves.length === 0;
    const panelStable = expectedTransition ? true : panelChanged.length === 0 && afterPanel.x === prePanel.x && afterPanel.y === prePanel.y && afterPanel.width === prePanel.width && afterPanel.height === prePanel.height && afterPanel.visible === prePanel.visible;
    const endPanelOk = inOpen
      ? !!(pStop && pStop.panelHidden === false && pStop.panelOpacity === '1' && pStop.panelVisibility !== 'hidden' && pStop.panelDisplay !== 'none' &&
          pStop.panelRect && pStop.panelRect.left === 38 && pStop.panelRect.top === 24 && pStop.panelRect.width === 360 && pStop.panelRect.height === want.panel.height &&
          pStop.panelStyle && pStop.panelStyle.left === '38px' && pStop.panelStyle.top === '24px' &&
          Math.abs(pStop.innerW - want.panelWindow.width) <= tol && Math.abs(pStop.innerH - want.panelWindow.height) <= tol &&
          pStop.layoutMode === 'open' && pStop.layoutSide === want.side &&
          pStop.layoutPanelWindow && rectNear(pStop.layoutPanelWindow, want.panelWindow, 1) &&
          pStop.layoutPanel && pStop.layoutPanel.left === 38 && pStop.layoutPanel.top === 24 && pStop.layoutPanel.width === 360 && pStop.layoutPanel.height === want.panel.height &&
          pStop.layoutPanelVisual && pStop.layoutPanelVisual.x === want.panelVisual.x && pStop.layoutPanelVisual.y === want.panelVisual.y && pStop.layoutPanelVisual.w === want.panelVisual.w && pStop.layoutPanelVisual.h === want.panelVisual.h &&
          pStop.layoutBallWindow && rectNear(pStop.layoutBallWindow, want.ballWindow, 1))
      : !!(pStop && pStop.panelHidden === true && pStop.layoutMode === 'closed' && pStop.layoutPanelWindow === null && pStop.layoutPanelVisual === null &&
          pStop.layoutBallWindow && rectNear(pStop.layoutBallWindow, want.ballWindow, 1));
    const wcEnd = winTitleCounts(dbg);
    const winCountOk = wcEnd.ball === 1 && wcEnd.panel === 1 && wcEnd.strip === (dbg.strip && dbg.strip.exists ? 1 : 0);
    const pWinEndOk = inOpen
      ? !!(dbg.panelWindowVisible === true && dbg.panelShownOpen === true && dbg.panelWindowBounds && rectNear(dbg.panelWindowBounds, want.panelWindow, tol) && dbg.mode === 'open' && dbg.panelOpen === true && winCountOk)
      : !!(dbg.panelWindowVisible === false && dbg.panelShownOpen === false && dbg.mode === 'closed' && dbg.panelOpen === false && winCountOk);
    const ballNear = Math.abs(preBall.x - anchorX) <= tol && Math.abs(preBall.y - anchorY) <= tol && Math.abs(preBall.width - 108) <= tol && Math.abs(preBall.height - 108) <= tol;
    const panelNear = inOpen ? !!(dbg.panelWindowBounds && rectNear(dbg.panelWindowBounds, want.panelWindow, tol)) : true;
    const panelEnterOk = inOpen ? !!(pStop && pStop.panelEnter === true && !o.reduced) : !!(pStop && pStop.panelEnter === false);
    const refreshOk = expectedTransition ? true : (inOpen ? ps.every(s => s.panelOpacity === '1' && s.panelHidden === false) : true);
    const tabOk = o.tab === undefined || !!(pStop && pStop.tab === o.tab);
    const detailOk = (o.detailStart === undefined || !!(pStart && pStart.detailOpen === o.detailStart)) &&
      (o.detailEnd === undefined || !!(pStop && pStop.detailOpen === o.detailEnd));
    const ok = bs.length >= 5 && ps.length >= 3 && ballBad.length === 0 && ballChanged.length === 0 && boundsStable && movesOk && moveEventsBad.length === 0 &&
      panelBallEls.length === 0 && panelScrolled.length === 0 && transitionOk && panelMovesOk && panelStable && endPanelOk && pWinEndOk &&
      ballNear && panelNear && panelEnterOk && refreshOk && tabOk && detailOk;
    return {
      ok,
      samples: { ball: bs.length, panel: ps.length, main: ms.length },
      preBall: [preBall.x, preBall.y, preBall.width, preBall.height],
      afterBall: [afterBall.x, afterBall.y, afterBall.width, afterBall.height],
      ballSeen: rc46UniqArr(ms.map(s => [s.ball.x, s.ball.y, s.ball.w, s.ball.h])),
      panelSeen: rc46UniqArr(ms.map(s => [s.panel.x, s.panel.y, s.panel.w, s.panel.h])),
      ballRect: rc46UniqArr(bs.map(s => [s.ballX, s.ballY, s.ballW, s.ballH])),
      ballOpacity: rc46UniqArr(bs.map(s => s.ballOpacity + '/' + s.wrapOpacity)),
      ballVis: rc46UniqArr(bs.map(s => s.ballVisibility + '/' + s.wrapVisibility)),
      ballAnim: rc46UniqArr(bs.map(s => s.ballAnimation + '/' + s.wrapAnimation)),
      panelEnter: pStop ? pStop.panelEnter : null,
      panelHidden: pStop ? pStop.panelHidden : null,
      panelLocal: pStop && pStop.panelRect ? [pStop.panelRect.left, pStop.panelRect.top, pStop.panelRect.width, pStop.panelRect.height] : null,
      side: want.side,
      tcDelta, syncDelta, endDelta, switchingSeen, hookSamples: hookSamples.length,
      moves: trace.moves.length, moveEvents: trace.moveEvents.length, moveEventsBad: moveEventsBad.length, panelMoves: trace.panelMoves.length,
      flags: { ballBad: ballBad.length === 0, ballChanged: ballChanged.length === 0, boundsStable, movesOk, moveEventsBad: moveEventsBad.length === 0, panelBallEls: panelBallEls.length === 0, panelScrolled: panelScrolled.length === 0, transitionOk, panelMovesOk, panelStable, endPanelOk, pWinEndOk, ballNear, panelNear, panelEnterOk, refreshOk, tabOk, detailOk, winCountOk },
      bad: { ball: ballBad.slice(0, 2), ballChanged: ballChanged.slice(0, 2), moves: trace.moves.slice(0, 3), moveEventsBad: moveEventsBad.slice(0, 2), panelMoves: trace.panelMoves.slice(0, 3), swPanel: swPanelBad.slice(0, 2), panelScrolled: panelScrolled.slice(0, 2), panelBallEls: panelBallEls.slice(0, 2), hookSamples: hookSamples.slice(0, 4).map(s => s.tag) },
      winCount: wcEnd
    };
  }
  /* RC46 复核 P1-1：高 DPI（125%/150%/175%）两窗口不变量套件。
   * 两个位置组：1) 当前（默认夹取后的非对齐）位置；2) 坐标对齐位置（layout 球/面板窗口坐标换算物理像素均为整数，排除 OS 取整干扰）。
   * 每组依次：打开面板（过渡）→ 切页签 → 进详情 → 退详情 → 打开态 refresh(true)×4 → 收起面板（过渡）→ 关闭态 refresh(true)×2。
   * 断言：全程球窗口 setBounds/setPosition/setSize 0 次、无 move 事件、球窗口 bounds 不变、球渲染层 opacity=1/visible/无动画/无 is-open/is-enter/无滚动；
   * 非过渡阶段 transitionCount 不变、__qnSyncApply/__qnEndTransition 计数不变、无 is-switching、面板 opacity 恒 1（不重放淡入）、面板窗口无 setBounds；面板/球 DOM 隔离；布局与窗口落位（±2 DIP 取整）。 */
  async function rc46DpiInvariantSuite(tag, scale) {
    const suite = { tag, scale, groups: [] };
    details['rc46Dpi_' + tag] = suite;
    /* 共用 userDataDpi 时（dpi125 → dpi150 → dpi175），套件里「拖到对齐位置再拖回」会持久化 config.quicknoteBallPos：
     * 125% 下的合法位置（如 1916,474）在 150% / 175% 下会落到副屏（工作区 1706/1462 起），使后续分支的既有断言
     * （默认主屏左上/left）与落位假设失效。套件开始前记下 config.quicknoteBallPos 原值（或不存在），结束时原样还原。 */
    const suiteCfgPath = path.join(electron.app.getPath('userData'), 'config.json');
    let suiteCfgPrev = null;
    try {
      const prevCfg = JSON.parse(fs.readFileSync(suiteCfgPath, 'utf8'));
      suiteCfgPrev = { has: Object.prototype.hasOwnProperty.call(prevCfg, 'quicknoteBallPos'), val: prevCfg.quicknoteBallPos };
    } catch (e) { suiteCfgPrev = null; }
    await ensurePanelClosed();
    await rc46WaitSettledQuick(tag + ' 套件起始');
    if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
    /* 高 DPI 分支前面的用例会把激活项目切到超长名称项目 P204；本套件详情用例用 A_MAIN_REL（属项目 P201），
     * openDetail 只在当前内容项目的工程列表里查找，因此套件开始前切回 P201（结束后恢复原激活项目）。 */
    const suiteProjList = (await qjs('window.__qn.getState().projects.map(function(p){return {id:p.id,path:p.path};})')) || [];
    const stBeforeSuite = await qstate();
    const prevActiveId = stBeforeSuite && stBeforeSuite.active ? stBeforeSuite.active.id : null;
    const prevActiveProj = suiteProjList.filter(p => p.id === prevActiveId)[0] || null;
    const projA = suiteProjList.filter(p => p.id === 'P201')[0] || null;
    if (projA && prevActiveId !== 'P201') {
      await chooseActive(projA.path);
      await waitQState(s => s.active && s.active.id === 'P201' && (!s.contentProject || s.contentProject.id === 'P201'), tag + ' 套件：切回激活项目 P201（详情用例依赖当前项目工程列表）', 5000);
    }
    const probe = rc46InstallMoveProbe();
    const ballInst = await bjs(rc46BallProbeCode());
    const panelInst = await pjs(rc46PanelProbeCode());
    check(probe.installed === true && ballInst && ballInst.ok === true && panelInst && panelInst.ok === true,
      tag + ' RC46 复核 P1-1：观测插桩安装（球/面板窗口 setBounds/setPosition/setSize + 球窗口 move 事件；球/面板渲染层 rAF 与 __qnSyncApply/__qnEndTransition 钩子）',
      JSON.stringify({ installed: probe.installed, ball: ballInst, panel: panelInst }));
    const dbgStart = qn.getDebugState();
    const startPos = { x: dbgStart.ballPos.x, y: dbgStart.ballPos.y };
    function boundsEq(a, b) { return !!(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height); }
    function layoutAllInt(lay) {
      if (!lay || !lay.panelWindow) return false;
      const vals = [lay.ballWindow.x, lay.ballWindow.y, lay.ballWindow.width, lay.ballWindow.height, lay.panelWindow.x, lay.panelWindow.y, lay.panelWindow.width, lay.panelWindow.height];
      return vals.every(v => Math.abs(v * scale - Math.round(v * scale)) < 1e-6);
    }
    function findAlignedPos() {
      const wa = rc46PrimaryWorkArea();
      if (!wa) return null;
      const cx = wa.x + Math.floor((wa.width - 108) / 2);
      const cy = wa.y + Math.floor((wa.height - 108) / 2);
      const xs = [], ys = [];
      for (let x = Math.floor(cx / 4) * 4; x >= wa.x; x -= 4) xs.push(x);
      for (let x = Math.ceil(cx / 4) * 4; x <= wa.x + wa.width - 108; x += 4) xs.push(x);
      for (let y = Math.floor(cy / 4) * 4; y >= wa.y; y -= 4) ys.push(y);
      for (let y = Math.ceil(cy / 4) * 4; y <= wa.y + wa.height - 108; y += 4) ys.push(y);
      for (const y of ys) {
        for (const x of xs) {
          if (x < wa.x || y < wa.y) continue;
          const lay = rc46LayoutFor({ x, y }, true);
          if (!lay || !lay.panelWindow) continue;
          if (lay.side !== 'right' && lay.side !== 'left') continue;
          if (lay.ballWindow.x !== x || lay.ballWindow.y !== y) continue;
          if (!layoutAllInt(lay)) continue;
          const w = lay.workArea, pw = lay.panelWindow;
          if (pw.x < w.x || pw.y < w.y || pw.x + pw.width > w.x + w.width || pw.y + pw.height > w.y + w.height) continue;
          return { x, y, layout: lay };
        }
      }
      return null;
    }
    async function toggle(open) {
      const st = await qstate();
      if (!!(st && st.panelOpen) === !!open) return st;
      tray.triggerActiveShortcut();
      return await waitQState(s => !!s.panelOpen === !!open, tag + (open ? ' 快捷打开速记面板' : ' 快捷收起速记面板'), 5000);
    }
    async function runGroup(groupName, pos, alignedInfo) {
      const g = { name: groupName, pos: { x: pos.x, y: pos.y }, alignedInfo: alignedInfo || null, phases: {} };
      const layOpen = rc46LayoutFor(pos, true);
      const layClosed = rc46LayoutFor(pos, false);
      await ensurePanelClosed();
      await rc46WaitSettledQuick(tag + ' ' + groupName + ' 基准关闭');
      if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
      const preBall = ballWindow().getBounds();
      const prePanel = panelWindow().getBounds();
      const tcBase = qn.getDebugState().transitionCount;
      const phase = async (key, title, triggerFn, auditOpt) => {
        const tr = await rc46TraceProbe(probe, triggerFn, tag + ' ' + groupName + ' ' + title);
        const a = rc46AuditTrace(tr, auditOpt);
        g.phases[key] = { ok: a.ok, tcDelta: a.tcDelta, syncDelta: a.syncDelta, endDelta: a.endDelta, switchingSeen: a.switchingSeen, hookSamples: a.hookSamples, moves: a.moves, moveEvents: a.moveEvents, moveEventsBad: a.moveEventsBad, panelMoves: a.panelMoves, flags: a.flags, bad: a.bad, side: a.side, preBall: a.preBall, afterBall: a.afterBall, ballSeen: a.ballSeen, panelSeen: a.panelSeen, ballRect: a.ballRect, ballOpacity: a.ballOpacity, ballVis: a.ballVis, ballAnim: a.ballAnim, panelLocal: a.panelLocal, panelEnter: a.panelEnter, panelHidden: a.panelHidden, samples: a.samples };
        return { tr, a };
      };
      const rOpen = await phase('open', '打开面板', async () => { await toggle(true); }, { open: true, want: layOpen, expectTransition: true });
      check(rOpen.a.ok === true, tag + ' ' + groupName + '（球窗 ' + pos.x + ',' + pos.y + '，面板 ' + layOpen.side + '）：打开面板过渡正常（transitionCount+1、__qnSyncApply/__qnEndTransition 各 +1、is-switching 期间面板隐藏），球窗口 setBounds/setPosition/setSize 0 次、无 move 事件、bounds 全程不变、球渲染层 opacity=1/visible/无动画/无 is-open/is-enter/无滚动；面板窗口=layout.panelWindow（±2 DIP）、面板局部 (38,24,360,' + layOpen.panel.height + ')、无悬浮球元素',
        JSON.stringify({ ok: rOpen.a.ok, flags: rOpen.a.flags, bad: rOpen.a.bad, samples: rOpen.a.samples, tcDelta: rOpen.a.tcDelta, syncDelta: rOpen.a.syncDelta, endDelta: rOpen.a.endDelta, preBall: rOpen.a.preBall, afterBall: rOpen.a.afterBall, ballSeen: rOpen.a.ballSeen, panelSeen: rOpen.a.panelSeen, panelMoves: rOpen.a.panelMoves, side: rOpen.a.side }));
      const rTab = await phase('tab', '切页签', async () => { await switchTabReal('open'); }, { open: true, want: layOpen, expectTransition: false, tab: 'open' });
      check(rTab.a.ok === true, tag + ' ' + groupName + '：切页签（速记→快捷打开）不触发面板切换过渡（transitionCount/__qnSyncApply/__qnEndTransition 不变、无 is-switching、面板 opacity 恒 1）、球窗口 setBounds/move 0 次且 bounds 不变、面板窗口无 setBounds 且 bounds 不变、面板内无悬浮球元素',
        JSON.stringify({ ok: rTab.a.ok, flags: rTab.a.flags, bad: rTab.a.bad, tcDelta: rTab.a.tcDelta, syncDelta: rTab.a.syncDelta, endDelta: rTab.a.endDelta, switchingSeen: rTab.a.switchingSeen, moves: rTab.a.moves, panelMoves: rTab.a.panelMoves }));
      const rDetIn = await phase('detailIn', '进入详情', async () => { await qjs('window.__qn.openDetail(' + JSON.stringify(winRel(A_MAIN_REL)) + ', "note"); true'); await sleep(160); }, { open: true, want: layOpen, expectTransition: false, detailStart: false, detailEnd: true });
      check(rDetIn.a.ok === true, tag + ' ' + groupName + '：进入详情不触发面板切换过渡、球窗口 setBounds/move 0 次且 bounds 不变、面板窗口无 setBounds 且 bounds 不变、面板内无悬浮球元素',
        JSON.stringify({ ok: rDetIn.a.ok, flags: rDetIn.a.flags, bad: rDetIn.a.bad, tcDelta: rDetIn.a.tcDelta, syncDelta: rDetIn.a.syncDelta, endDelta: rDetIn.a.endDelta, switchingSeen: rDetIn.a.switchingSeen, moves: rDetIn.a.moves, panelMoves: rDetIn.a.panelMoves }));
      const rDetOut = await phase('detailOut', '退出详情', async () => { await qjs('document.getElementById("qn-detail-back").click(); true'); await sleep(160); }, { open: true, want: layOpen, expectTransition: false, detailStart: true, detailEnd: false });
      check(rDetOut.a.ok === true, tag + ' ' + groupName + '：退出详情不触发面板切换过渡、球窗口 setBounds/move 0 次且 bounds 不变、面板窗口无 setBounds 且 bounds 不变、面板内无悬浮球元素',
        JSON.stringify({ ok: rDetOut.a.ok, flags: rDetOut.a.flags, bad: rDetOut.a.bad, tcDelta: rDetOut.a.tcDelta, syncDelta: rDetOut.a.syncDelta, endDelta: rDetOut.a.endDelta, switchingSeen: rDetOut.a.switchingSeen, moves: rDetOut.a.moves, panelMoves: rDetOut.a.panelMoves }));
      await switchTabReal('note');
      const rRefOpen = await phase('refreshOpen', '打开态 refresh(true) x4', async () => { for (let i = 0; i < 4; i++) { qn.refresh(true); await sleep(90); } }, { open: true, want: layOpen, expectTransition: false });
      check(rRefOpen.a.ok === true, tag + ' ' + groupName + '：面板打开态连续 refresh(true)×4 不触发切换（transitionCount/__qnSyncApply/__qnEndTransition 不变、无 is-switching、不重放 is-enter 淡入、面板 opacity 恒 1）、球窗口 setBounds/setPosition/setSize 0 次且无 move 事件/bounds 不变、面板窗口无 setBounds 且 bounds 不变',
        JSON.stringify({ ok: rRefOpen.a.ok, flags: rRefOpen.a.flags, bad: rRefOpen.a.bad, tcDelta: rRefOpen.a.tcDelta, syncDelta: rRefOpen.a.syncDelta, endDelta: rRefOpen.a.endDelta, switchingSeen: rRefOpen.a.switchingSeen, hookSamples: rRefOpen.a.hookSamples, moves: rRefOpen.a.moves, panelMoves: rRefOpen.a.panelMoves, ballSeen: rRefOpen.a.ballSeen, panelSeen: rRefOpen.a.panelSeen }));
      const rClose = await phase('close', '收起面板', async () => { await toggle(false); }, { open: false, want: layClosed, expectTransition: true });
      check(rClose.a.ok === true, tag + ' ' + groupName + '：收起面板过渡正常（transitionCount+1、__qnSyncApply/__qnEndTransition 各 +1），球窗口 setBounds/setPosition/setSize 0 次、无 move 事件、bounds 全程不变、球渲染层 opacity=1/visible/无动画/无滚动；面板窗口隐藏、DOM 隐藏',
        JSON.stringify({ ok: rClose.a.ok, flags: rClose.a.flags, bad: rClose.a.bad, samples: rClose.a.samples, tcDelta: rClose.a.tcDelta, syncDelta: rClose.a.syncDelta, endDelta: rClose.a.endDelta, preBall: rClose.a.preBall, afterBall: rClose.a.afterBall, panelMoves: rClose.a.panelMoves }));
      const rRefClosed = await phase('refreshClosed', '关闭态 refresh(true) x2', async () => { for (let i = 0; i < 2; i++) { qn.refresh(true); await sleep(90); } }, { open: false, want: layClosed, expectTransition: false });
      check(rRefClosed.a.ok === true, tag + ' ' + groupName + '：面板关闭态连续 refresh(true)×2 不触发切换、球窗口 setBounds/move 0 次且 bounds 不变、面板窗口无 setBounds 且保持隐藏',
        JSON.stringify({ ok: rRefClosed.a.ok, flags: rRefClosed.a.flags, bad: rRefClosed.a.bad, tcDelta: rRefClosed.a.tcDelta, syncDelta: rRefClosed.a.syncDelta, endDelta: rRefClosed.a.endDelta, switchingSeen: rRefClosed.a.switchingSeen, moves: rRefClosed.a.moves, panelMoves: rRefClosed.a.panelMoves }));
      const phaseList = Object.keys(g.phases).map(k => g.phases[k]);
      const gMoves = phaseList.reduce((s, p) => s + p.moves, 0);
      const gPanelMoves = phaseList.reduce((s, p) => s + p.panelMoves, 0);
      const gMoveEv = phaseList.reduce((s, p) => s + p.moveEvents, 0);
      const postBall = ballWindow().getBounds();
      const postPanel = panelWindow().getBounds();
      const ballSame = boundsEq(preBall, postBall);
      const tcEnd = qn.getDebugState().transitionCount;
      const tabEnd = await qjs('window.__qn.tab()');
      g.summary = { moves: gMoves, panelMoves: gPanelMoves, moveEvents: gMoveEv, ballSame, preBall: [preBall.x, preBall.y, preBall.width, preBall.height], postBall: [postBall.x, postBall.y, postBall.width, postBall.height], tcBase, tcEnd, panelEnd: postPanel, wantPanel: layOpen.panelWindow, tabEnd };
      check(gMoves === 0 && gMoveEv === 0 && ballSame && tcEnd === tcBase + 2 && rectNear(postPanel, layOpen.panelWindow, 2) && tabEnd === 'note',
        tag + ' ' + groupName + ' 整组汇总：7 个阶段共 0 次球窗口 setBounds/setPosition/setSize、0 次 move 事件、球窗口 bounds 全程不变（' + preBall.x + ',' + preBall.y + ' ' + preBall.width + '×' + preBall.height + '）；仅打开/收起两次真实切换（transitionCount ' + tcBase + '→' + tcEnd + '）；面板窗口最终位于 layout.panelWindow（±2 DIP）',
        JSON.stringify(g.summary));
      suite.groups.push(g);
    }
    try {
      /* 组 1：当前（默认/夹取后）非对齐位置 */
      const curDbg = qn.getDebugState();
      const curPos = { x: curDbg.ballPos.x, y: curDbg.ballPos.y };
      const curLay = rc46LayoutFor(curPos, true);
      const curActual = ballWindow().getBounds();
      const curPanelActual = panelWindow().getBounds();
      const curAligned = layoutAllInt(curLay) && !!curLay.panelWindow && curLay.ballWindow.x === curActual.x && curLay.ballWindow.y === curActual.y && curLay.panelWindow.x === curPanelActual.x && curLay.panelWindow.y === curPanelActual.y;
      await runGroup('当前位置', curPos, { aligned: curAligned, actualBall: [curActual.x, curActual.y, curActual.width, curActual.height], layoutBall: curLay.ballWindow, layoutPanelWindow: curLay.panelWindow, side: curLay.side });
      /* 组 2：坐标对齐位置（layout 坐标 × scale 均为整数） */
      const aligned = findAlignedPos();
      check(!!aligned, tag + ' RC46 复核 P1-1：找到坐标对齐位置（layout 球/面板窗口坐标换算物理像素均为整数，' + Math.round(scale * 100) + '%）', JSON.stringify({ aligned: aligned ? { x: aligned.x, y: aligned.y, side: aligned.layout.side, panelWindow: aligned.layout.panelWindow } : null }));
      if (aligned) {
        await ensurePanelClosed();
        await rc46WaitSettledQuick(tag + ' 对齐位置拖动前');
        const cur2 = qn.getDebugState().ballPos;
        if (cur2.x !== aligned.x || cur2.y !== aligned.y) await syntheticDrag(aligned.x - cur2.x, aligned.y - cur2.y);
        await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === aligned.x && d.ballPos.y === aligned.y && d.windowBounds && Math.abs(d.windowBounds.x - aligned.x) <= 2 && Math.abs(d.windowBounds.y - aligned.y) <= 2 && !d.switching && !d.pendingBounds; }, tag + ' 拖到对齐位置 (' + aligned.x + ',' + aligned.y + ')', 5000);
        await rc46WaitSettledQuick(tag + ' 对齐位置拖动后');
        probe.reset();
        const alignedActual = ballWindow().getBounds();
        await runGroup('对齐位置', { x: aligned.x, y: aligned.y }, { aligned: true, actualBall: [alignedActual.x, alignedActual.y, alignedActual.width, alignedActual.height], layoutBall: aligned.layout.ballWindow, layoutPanelWindow: aligned.layout.panelWindow, side: aligned.layout.side });
      }
    } finally {
      try { probe.uninstall(); } catch (e) {}
      try { await bjs('window.__rc46ball && window.__rc46ball.uninstall ? window.__rc46ball.uninstall() : false'); } catch (e) {}
      try { await pjs('window.__rc46panel && window.__rc46panel.uninstall ? window.__rc46panel.uninstall() : false'); } catch (e) {}
      try { await ensurePanelClosed(); } catch (e) {}
      try {
        const curEnd = qn.getDebugState().ballPos;
        if (curEnd && (curEnd.x !== startPos.x || curEnd.y !== startPos.y)) {
          await syntheticDrag(startPos.x - curEnd.x, startPos.y - curEnd.y);
          await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === startPos.x && d.ballPos.y === startPos.y && !d.switching && !d.pendingBounds; }, tag + ' 恢复球起始位置', 5000).catch(() => {});
          await rc46WaitSettledQuick(tag + ' 恢复位置后');
        }
      } catch (e) {}
      try { if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note'); } catch (e) {}
      try {
        const stEndSuite = await qstate();
        const endActiveId = stEndSuite && stEndSuite.active ? stEndSuite.active.id : null;
        if (prevActiveProj && prevActiveProj.path && endActiveId !== prevActiveId) {
          await chooseActive(prevActiveProj.path);
          await waitQState(s => s.active && s.active.id === prevActiveId, tag + ' 恢复激活项目 ' + prevActiveId, 5000);
        }
      } catch (e) {}
      try {
        if (suiteCfgPrev) {
          const cfgNow = JSON.parse(fs.readFileSync(suiteCfgPath, 'utf8'));
          let cfgChanged = false;
          if (suiteCfgPrev.has) {
            if (JSON.stringify(cfgNow.quicknoteBallPos) !== JSON.stringify(suiteCfgPrev.val)) { cfgNow.quicknoteBallPos = suiteCfgPrev.val; cfgChanged = true; }
          } else if (Object.prototype.hasOwnProperty.call(cfgNow, 'quicknoteBallPos')) {
            delete cfgNow.quicknoteBallPos; cfgChanged = true;
          }
          if (cfgChanged) fs.writeFileSync(suiteCfgPath, JSON.stringify(cfgNow, null, 2) + '\n', 'utf8');
          suite.configRestored = { prevHas: suiteCfgPrev.has, changed: cfgChanged };
        }
      } catch (e) { suite.configRestoreError = String(e && e.message || e); }
    }
  }
  /* RC46 复核 P2-1 / N-1：computeLayout 全工作区 × 球位置网格自检（纯布局，无 Electron 窗口）。
   * 断言：球窗口在所在工作区内；panelWindow/panelVisual 完整位于工作区；panel 局部 (38,24,360,panelH)；panelWindow = panelVisual 外扩阴影留边；
   * panelH ≥ 内容可用下限 PANEL_MIN_H（工作区容得下时）；
   * branch 'horizontal'（标准水平）：18px 可视间距、面板 12px 内边距控件区不与球窗口相交、与球窗口仅允许 24px 透明留边上的 6px 面板内边距重叠；
   * branch 'vertical'（垂直）：两侧水平空间不足、单侧剩余高度 ≥ PANEL_MIN_H，panelVisual 与球窗口严格不相交且在球正上方/正下方；
   * branch 'fallback'（水平回退，N-1）：两侧水平空间不足且两侧剩余高度都 < PANEL_MIN_H，panelH 取工作区可用最大高度，左右都试并取与球窗口重叠面积更小的一侧。 */
  function rc46LayoutGridAudit() {
    const areas = [
      { name: '2560x1400@100', wa: { x: 0, y: 0, width: 2560, height: 1400 } },
      { name: '2048x1120@125', wa: { x: 0, y: 0, width: 2048, height: 1120 } },
      { name: '1707x933@150', wa: { x: 0, y: 0, width: 1707, height: 933 } },
      { name: '1462x800@175', wa: { x: 0, y: 0, width: 1462, height: 800 } },
      { name: '819x614@125', wa: { x: 0, y: 0, width: 819, height: 614 } },
      { name: '853x480@150', wa: { x: 0, y: 0, width: 853, height: 480 } },
      { name: '768x432', wa: { x: 0, y: 0, width: 768, height: 432 } },
      { name: '800x1280窄竖屏', wa: { x: 0, y: 0, width: 800, height: 1280 } },
      { name: '600x900', wa: { x: 0, y: 0, width: 600, height: 900 } },
      { name: '500x700', wa: { x: 0, y: 0, width: 500, height: 700 } },
      { name: '1024x768', wa: { x: 0, y: 0, width: 1024, height: 768 } },
      { name: '880x620', wa: { x: 0, y: 0, width: 880, height: 620 } },
      { name: '879x620', wa: { x: 0, y: 0, width: 879, height: 620 } },
      { name: '700x500', wa: { x: 0, y: 0, width: 700, height: 500 } },
      { name: '1920x1040负坐标', wa: { x: -1920, y: -200, width: 1920, height: 1040 } }
    ];
    const bad = [];
    let cases = 0, horizontal = 0, vertical = 0, fallback = 0, strictNoOverlap = 0, sliver6 = 0;
    let minPanelH = Infinity, fallbackContentOverlap = 0;
    for (const a of areas) {
      const wa = a.wa;
      const maxX = wa.x + wa.width - 108, maxY = wa.y + wa.height - 108;
      const xsList = [], ysList = [];
      for (let x = wa.x; x <= maxX; x += 37) xsList.push(x);
      if (xsList[xsList.length - 1] !== maxX) xsList.push(maxX);
      for (let y = wa.y; y <= maxY; y += 41) ysList.push(y);
      if (ysList[ysList.length - 1] !== maxY) ysList.push(maxY);
      for (const x of xsList) for (const y of ysList) {
        cases++;
        const lay = core.computeLayout({ ballPos: { x, y }, mode: 'open', workAreas: [wa], primaryWorkArea: wa });
        const bw = lay.ballWindow, pv = lay.panelVisual, pw = lay.panelWindow, p = lay.panel, pwa = lay.workArea;
        const why = [];
        if (!pv || !pw || !p) { bad.push({ area: a.name, x, y, why: ['missing-panel'] }); continue; }
        if (bw.x !== lay.ballPos.x || bw.y !== lay.ballPos.y || bw.width !== 108 || bw.height !== 108) why.push('ballWindow-mismatch');
        if (p.left !== 38 || p.top !== 24 || p.width !== 360 || p.height !== pv.h) why.push('panel-local');
        if (pw.x !== pv.x - 38 || pw.y !== pv.y - 24 || pw.width !== 436 || pw.height !== pv.h + 76) why.push('panel-window');
        if (pv.x < pwa.x || pv.y < pwa.y || pv.x + pv.w > pwa.x + pwa.width || pv.y + pv.h > pwa.y + pwa.height) why.push('panelVisual-outside-wa');
        if (pw.x < pwa.x || pw.y < pwa.y || pw.x + pw.width > pwa.x + pwa.width || pw.y + pw.height > pwa.y + pwa.height) why.push('panelWindow-outside-wa');
        if (bw.x < pwa.x || bw.y < pwa.y || bw.x + bw.width > pwa.x + pwa.width || bw.y + bw.height > pwa.y + pwa.height) why.push('ballWindow-outside-wa');
        const ballRect = { x: bw.x, y: bw.y, w: 108, h: 108 };
        const ballVisual = { x: bw.x + 24, y: bw.y + 24, w: 60, h: 60 };
        const pvRect = { x: pv.x, y: pv.y, w: pv.w, h: pv.h };
        const contentRect = { x: pv.x + 12, y: pv.y + 12, w: pv.w - 24, h: pv.h - 24 };
        const padX = core.PANEL_SHADOW_PAD_X, padTop = core.PANEL_SHADOW_PAD_TOP, padBottom = core.PANEL_SHADOW_PAD_BOTTOM;
        const availH = Math.min(core.PANEL_H, Math.max(180, wa.height - padTop - padBottom));
        if (p.height > availH + 0.001) why.push('panelH-exceeds-avail:' + p.height + '>' + availH);
        if (p.height < Math.min(core.PANEL_MIN_H, availH)) why.push('panelH-below-floor:' + p.height);
        if (p.height > 0) minPanelH = Math.min(minPanelH, p.height);
        const spaceRight = (wa.x + wa.width) - (bw.x + bw.width);
        const spaceLeft = bw.x - wa.x;
        const need = core.PANEL_W + core.PANEL_GAP + padX - core.BALL_PAD;
        const horizFits = spaceRight >= need || spaceLeft >= need;
        const vertTop = wa.y + padTop, vertBottom = wa.y + wa.height - padBottom;
        const availAbove = bw.y - vertTop, availBelow = vertBottom - (bw.y + bw.height);
        const vertMaxAvail = Math.max(availAbove, availBelow);
        if (lay.branch === 'horizontal') {
          horizontal++;
          if (!horizFits) why.push('horizontal-branch-without-space');
          if (lay.side !== (spaceRight >= need ? 'right' : 'left')) why.push('horizontal-side:' + lay.side);
          if (Math.abs(p.height - availH) > 0.001) why.push('horizontal-height:' + p.height + '!=' + availH);
          if (rc46RectsIntersect(contentRect, ballRect)) why.push('horizontal-content-intersects-ball');
          if (rc46RectsIntersect(pvRect, ballRect)) {
            const ox = Math.min(pv.x + pv.w, bw.x + bw.width) - Math.max(pv.x, bw.x);
            const oy = Math.min(pv.y + pv.h, bw.y + bw.height) - Math.max(pv.y, bw.y);
            if (!(ox > 0 && ox <= 6 && oy > 0)) why.push('horizontal-overlap-beyond-6px:' + ox + 'x' + oy);
            else sliver6++;
          } else strictNoOverlap++;
          const gap = lay.side === 'right' ? pv.x - (ballVisual.x + ballVisual.w) : ballVisual.x - (pv.x + pv.w);
          if (gap !== 18) why.push('gap:' + gap);
        } else if (lay.branch === 'vertical') {
          vertical++;
          if (horizFits) why.push('vertical-branch-with-horizontal-space');
          if (vertMaxAvail < core.PANEL_MIN_H) why.push('vertical-branch-below-floor:' + vertMaxAvail);
          if (Math.abs(p.height - Math.min(core.PANEL_H, vertMaxAvail)) > 0.001) why.push('vertical-height:' + p.height);
          if (lay.side !== (availAbove >= availBelow ? 'top' : 'bottom')) why.push('vertical-side:' + lay.side);
          if (rc46RectsIntersect(pvRect, ballRect)) why.push('vertical-panelVisual-intersects-ballWindow');
          if (rc46RectsIntersect(contentRect, ballRect)) why.push('vertical-content-intersects-ball');
          if (rc46RectsIntersect(pvRect, ballVisual)) why.push('vertical-panelVisual-intersects-ballVisual');
          if (lay.side === 'top' && !(pv.y + pv.h <= bw.y)) why.push('top-not-above');
          if (lay.side === 'bottom' && !(pv.y >= bw.y + bw.height)) why.push('bottom-not-below');
        } else if (lay.branch === 'fallback') {
          fallback++;
          if (horizFits) why.push('fallback-branch-with-horizontal-space');
          if (vertMaxAvail >= core.PANEL_MIN_H) why.push('fallback-branch-with-vertical-space');
          if (lay.side !== 'left' && lay.side !== 'right') why.push('fallback-side:' + lay.side);
          if (Math.abs(p.height - availH) > 0.001) why.push('fallback-height:' + p.height + '!=' + availH);
          if (rc46RectsIntersect(contentRect, ballRect)) fallbackContentOverlap++;
          /* 选边最优性：与球窗口重叠面积必须 ≤ 另一侧候选（同一水平夹取公式） */
          const minX = wa.x + padX, maxX = wa.x + wa.width - core.PANEL_W - padX;
          const minY = wa.y + padTop, maxY = wa.y + wa.height - p.height - padBottom;
          const clampG = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
          const otherSide = lay.side === 'left' ? 'right' : 'left';
          const ox0 = otherSide === 'right' ? ballVisual.x + ballVisual.w + core.PANEL_GAP : ballVisual.x - core.PANEL_GAP - core.PANEL_W;
          const ocx = Math.round(maxX >= minX ? clampG(ox0, minX, maxX) : wa.x);
          const ocy = Math.round(maxY >= minY ? clampG(ballVisual.y, minY, maxY) : wa.y);
          const ovArea = (r) => {
            const w = Math.min(r.x + r.w, bw.x + bw.width) - Math.max(r.x, bw.x);
            const h = Math.min(r.y + r.h, bw.y + bw.height) - Math.max(r.y, bw.y);
            return (w > 0 && h > 0) ? w * h : 0;
          };
          const chosenOv = ovArea(pvRect);
          const otherOv = ovArea({ x: ocx, y: ocy, w: core.PANEL_W, h: p.height });
          if (chosenOv > otherOv) why.push('fallback-not-min-overlap:' + chosenOv + '>' + otherOv);
        } else why.push('bad-branch:' + lay.branch);
        if (why.length) bad.push({ area: a.name, x, y, side: lay.side, branch: lay.branch, ph: p.height, pv, pw, bw, why: why.slice(0, 4) });
      }
    }
    return { cases, horizontal, vertical, fallback, strictNoOverlap, sliver6, minPanelH: minPanelH === Infinity ? 0 : minPanelH, fallbackContentOverlap, bad: bad.slice(0, 12), badCount: bad.length };
  }

  try {
    /* ================= 高 DPI 175%（RC45 复核修复） =================
     * 175% 下系统取整使 108×108→109×109、500×696→501×697，innerWidth/innerHeight 与 layout.window 恒不相等；
     * 既有 dpi125/dpi150 分支的精确尺寸/越界断言在 175% 下不适用，这里单独开分支只验证 hold 正常释放并落位，
     * 既不放宽 125%/150% 的既有断言，也让「旧实现精确相等→hold 永不释放」在真实 175% 启动下回归。 */
    if (mode === 'dpi175') {
      const scaleRaw = String(electron.app.commandLine.getSwitchValue('force-device-scale-factor') || '').trim();
      const expectedScale = Number(scaleRaw) || 1;
      await waitFor(() => qn && qn.getDebugState().initialized, 'quicknote 初始化', 9000);
      await waitFor(() => ballWindow() && ballWindow().isVisible(), '悬浮球窗口可见', 9000);
      await waitFor(async () => !!(await bjs('!!(window.__qn && window.__qn.getState && window.__qn.getState())')), '悬浮球窗口渲染层就绪', 9000);
      await waitFor(async () => !!(await pjs('!!(window.__qn && window.__qn.getState && window.__qn.getState() && window.__qn.tabs)')), '面板窗口渲染层就绪', 9000);
      await waitFor(() => { const d = qn.getDebugState(); return !!(d.panelWindowReady && d.panelWindowLoaded); }, '面板窗口 ready', 9000);
      const dpr = await pjs('window.devicePixelRatio');
      details.dpr = { switchValue: scaleRaw, expectedScale, dpr };
      check(Math.abs(Number(dpr) - expectedScale) < 0.02 && Math.round(expectedScale * 100) === 175, '高 DPI 175% 缩放实际生效（window.devicePixelRatio）', JSON.stringify({ expectedScale, dpr }));
      const dbgDpiStatus = qn.getDebugState();
      check(dbgDpiStatus.statusDir === path.resolve(statusDir), '状态监听目录指向临时 PST_QUICKNOTE_STATUS_DIR',
        JSON.stringify({ got: dbgDpiStatus.statusDir, want: path.resolve(statusDir) }));
      await waitDpiSettled('高 DPI 175% 初始关闭态');
      const closed175 = await dpiHoldProbe();
      const closed175Settled = ballHeldSettled(closed175);
      const closed175Win = twoWindowSettled(closed175, 2);
      check(closed175Settled.ok && closed175Win.ok && closed175.panelOpen === false && closed175.panelWindowVisible === false && closed175.mode === 'closed' &&
        closed175.layBallWindow && closed175.layBallWindow.width === 108 && closed175.layBallWindow.height === 108 && closed175.layWin === null &&
        closed175.windowCount === 3,
        '高 DPI 175% 关闭态基准：球窗口独立 108×108 位于 layout.ballWindow（±2 DIP，系统取整允许偏差），球外层局部 (0,0) opacity=1 无动画；面板窗口预建但隐藏（3 个窗口：主 + 球 + 面板）',
        JSON.stringify({ settled: closed175Settled, win: closed175Win, info: closed175 }));
      await openPanelViaShortcut();
      await waitDpiSettled('高 DPI 175% 打开面板');
      const open175 = await dpiHoldProbe();
      const open175Settled = ballHeldSettled(open175);
      const open175Win = twoWindowSettled(open175, 2);
      const wa175 = screen.getPrimaryDisplay().workArea;
      const pb175 = open175.panelWindowBounds;
      const panelInWa175 = !!pb175 && pb175.x >= wa175.x - 1 && pb175.y >= wa175.y - 1 && pb175.x + pb175.width <= wa175.x + wa175.width + 1 && pb175.y + pb175.height <= wa175.y + wa175.height + 1;
      check(open175Settled.ok && open175Win.ok && open175.panelOpen === true && open175.panelHidden === false && open175.side === 'left' &&
        open175.layWin && open175.layWin.width === 360 + 76 && panelInWa175 &&
        open175.layBall && open175.layBall.left === 0 && open175.layBall.top === 0 && open175.layBallWindow && open175.layBallWindow.width === 108 && open175.layBallWindow.height === 108 &&
        Math.abs(open175.ballWindowBounds.x - open175.layBallWindow.x) <= 2 && Math.abs(open175.ballWindowBounds.y - open175.layBallWindow.y) <= 2,
        '高 DPI 175% 打开面板（球在右侧→面板向左）：球窗口不移动（bounds=layout.ballWindow ±2 DIP，球外层局部 (0,0)，opacity=1 无动画、根容器无滚动）；面板窗口显示、bounds=layout.panelWindow ±2 DIP（面板可视区局部 38,24,360,panelH）、完整位于工作区内',
        JSON.stringify({ settled: open175Settled, win: open175Win, info: open175, panelInWa: panelInWa175 }));
      await ensurePanelClosed();
      await waitDpiSettled('高 DPI 175% 收起面板');
      const closed175b = await dpiHoldProbe();
      const closed175bSettled = ballHeldSettled(closed175b);
      const closed175bWin = twoWindowSettled(closed175b, 2);
      check(closed175bSettled.ok && closed175bWin.ok && closed175b.panelOpen === false && closed175b.panelWindowVisible === false &&
        rectNear(closed175b.ballWindowBounds, open175.ballWindowBounds, 1),
        '高 DPI 175% 收起面板：面板窗口隐藏，球窗口保持原位不动（与打开前 bounds 差 ≤1 DIP）、球外层 (0,0) opacity=1 无动画',
        JSON.stringify({ settled: closed175bSettled, win: closed175bWin, info: closed175b }));
      try {
        await rc46DpiInvariantSuite('dpi175', expectedScale);
      } catch (eDpiSuite) {
        check(false, '高 DPI 175%：RC46 复核不变量套件（打开/切页签/详情/打开态与关闭态 refresh/收起，球窗口零 setBounds、非过渡阶段不重放切换）执行异常', eDpiSuite && (eDpiSuite.stack || eDpiSuite.message || eDpiSuite));
      }
      return finish();
    }

    /* ================= persist 模式 ================= */
    if (mode === 'persist') {
      const cfg = ctx.readConfig();
      const saved = cfg && cfg.quicknoteBallPos;
      await waitFor(() => qn && qn.getDebugState().initialized, 'quicknote 初始化', 8000);
      await waitFor(() => ballWindow() && ballWindow().isVisible(), '悬浮球窗口可见', 8000);
      await waitFor(async () => !!(await bjs('!!(window.__qn && window.__qn.getState && window.__qn.getState())')), '悬浮球窗口渲染层就绪', 8000);
    await waitFor(async () => !!(await pjs('!!(window.__qn && window.__qn.getState && window.__qn.getState() && window.__qn.tabs)')), '面板窗口渲染层就绪', 8000);
    await waitFor(() => { const d = qn.getDebugState(); return !!(d.panelWindowReady && d.panelWindowLoaded); }, '面板窗口 ready', 8000);
      const dbg = qn.getDebugState();
      const st = await qstate();
      check(!!saved && Number.isFinite(saved.x) && Number.isFinite(saved.y), '重启读取 config.quicknoteBallPos', JSON.stringify(saved));
      check(!!saved && dbg.ballPos && dbg.ballPos.x === Math.round(saved.x) && dbg.ballPos.y === Math.round(saved.y),
        '重启后悬浮球位置与上次保存一致', JSON.stringify({ saved, dbg: dbg.ballPos }));
      const bounds = dbg.windowBounds;
      check(!!saved && !!bounds && bounds.x === Math.round(saved.x) && bounds.y === Math.round(saved.y) && bounds.width === 108 && bounds.height === 108,
        '重启后悬浮球窗口位于记忆位置（关闭态 108×108）', JSON.stringify({ saved, bounds }));
      check(st && st.active && st.active.id === 'P201' && st.panelOpen === false && !Object.prototype.hasOwnProperty.call(st, 'hovered'),
        '重启后初始为关闭面板态且激活项目正确（无 hovered 字段）', JSON.stringify(st && { active: st.active && st.active.id, panelOpen: st.panelOpen, keys: Object.keys(st) }));
      check(dbg.showBall === true && dbg.ballShown === true && dbg.windowReady === true && dbg.skipTaskbarApplied >= 1,
        'RC36 重启后：「显示悬浮球」默认开、球窗口就绪且已应用 skipTaskbar', JSON.stringify({ showBall: dbg.showBall, ballShown: dbg.ballShown, windowReady: dbg.windowReady, skipTaskbarApplied: dbg.skipTaskbarApplied }));
      const exPersist = winExStyle(ballWindow());
      if (process.platform === 'win32') {
        check(exPersist.ok === true && exPersist.toolWindow === true && exPersist.appWindow === false,
          'RC36 重启后任务栏：悬浮球窗口仍带 WS_EX_TOOLWINDOW', JSON.stringify(exPersist));
      }
      const domRestart = await grabDom();
      check(domRestart.panelHidden === true && domRestart.peekCount === 0 && domRestart.legacyChipCount === 0 && domRestart.legacyTagCount === 0 && domRestart.tabs.active === 'note' && domRestart.tabs.openCount === 9 && domRestart.openFilter === 'all',
        '重启后无 peek / 旧 chips / 旧胶囊标签，默认页签为速记，快捷打开角标 9 且筛选默认全部', JSON.stringify({ panelHidden: domRestart.panelHidden, peek: domRestart.peekCount, taps: domRestart.tabs, filter: domRestart.openFilter }));
      /* RC44：重启后已有产出不当作新产出，无未读徽标、不创建产出条窗口 */
      const unreadRestart = await qjs('window.__qn.unread()');
      const ballRestart = await qjs('window.__qn.ball()');
      check(st && Array.isArray(st.unreadOutputs) && st.unreadOutputs.length === 0 && Array.isArray(st.newOutputs) && st.newOutputs.length === 0 &&
        dbg.strip && dbg.strip.exists === false && dbg.strip.visible === false && dbg.strip.item === null && dbg.strip.queueCount === 0 &&
        dbg.unread && dbg.unread.count === 0 && dbg.windowCount === 3 &&
        dbg.panelWindowVisible === false && dbg.panelWindowReady === true && dbg.panelWindowLoaded === true,
        'RC44/RC46 重启后：已有产出作为基线不记未读、不创建/显示产出条窗口（窗口 = 主窗口 + 悬浮球窗口 + 预建隐藏面板窗口 3 个，面板窗口未显示）',
        JSON.stringify({ unreadOutputs: st && st.unreadOutputs && st.unreadOutputs.length, newOutputs: st && st.newOutputs && st.newOutputs.length, strip: dbg.strip && { exists: dbg.strip.exists, visible: dbg.strip.visible, q: dbg.strip.queueCount }, windowCount: dbg.windowCount }));
      check(unreadRestart.count === 0 && unreadRestart.badgeHidden === true && unreadRestart.badgeText === '' && unreadRestart.badgeVisible === false &&
        ballRestart.dotHidden === true && ballRestart.dotVisible === false && ballRestart.dotText === '' && ballRestart.title.indexOf('新产出未读') < 0,
        'RC44 重启后渲染层：未读徽标/绿点均隐藏，无未读 tooltip',
        JSON.stringify({ unread: unreadRestart, ball: { dotHidden: ballRestart.dotHidden, title: ballRestart.title } }));
      const restartIso = {
        panelBallEls: await pjs('document.querySelectorAll(".qn-ball, .qn-ball-wrap, #qn-ball, #qn-ball-wrap, #qn-ball-dot").length'),
        ballPanelEls: await bjs('document.querySelectorAll("#qn-panel, .qn-panel, #qn-toast").length'),
        ballWrapRect: await bjs('(function(){ var r=document.getElementById("qn-ball-wrap").getBoundingClientRect(); return { width: Math.round(r.width), height: Math.round(r.height) }; })()'),
        panelInner: await pjs('({ width: window.innerWidth, height: window.innerHeight })')
      };
      check(restartIso.panelBallEls === 0 && restartIso.ballPanelEls === 0 && restartIso.ballWrapRect.width === 108 && restartIso.ballWrapRect.height === 108 && restartIso.panelInner.width === 436,
        'RC46 重启后 DOM 隔离：面板窗口无悬浮球元素（.qn-ball 不存在），悬浮球窗口无面板元素且球画布满 108×108，面板窗口宽 436（360 面板 + 38×2 阴影留边）',
        JSON.stringify(restartIso));
      return finish();
    }

    /* ================= 高 DPI 模式 ================= */
    if (mode === 'dpi' || mode === 'dpi125' || mode === 'dpi150') {
      const scaleRaw = String(electron.app.commandLine.getSwitchValue('force-device-scale-factor') || '').trim();
      const expectedScale = Number(scaleRaw) || 1;
      const expectedName = 'quicknote-dpi' + Math.round(expectedScale * 100) + '.png';
      await waitFor(() => qn && qn.getDebugState().initialized, 'quicknote 初始化', 9000);
      await waitFor(() => ballWindow() && ballWindow().isVisible(), '悬浮球窗口可见', 9000);
      await waitFor(async () => !!(await bjs('!!(window.__qn && window.__qn.getState && window.__qn.getState())')), '悬浮球窗口渲染层就绪', 9000);
    await waitFor(async () => !!(await pjs('!!(window.__qn && window.__qn.getState && window.__qn.getState() && window.__qn.tabs)')), '面板窗口渲染层就绪', 9000);
    await waitFor(() => { const d = qn.getDebugState(); return !!(d.panelWindowReady && d.panelWindowLoaded); }, '面板窗口 ready', 9000);
      const dpr = await qjs('window.devicePixelRatio');
      details.dpr = { switchValue: scaleRaw, expectedScale, dpr };
      check(Math.abs(Number(dpr) - expectedScale) < 0.02, '高 DPI 缩放实际生效（window.devicePixelRatio）', JSON.stringify({ expectedScale, dpr }));
      const dbgDpiStatus = qn.getDebugState();
      check(dbgDpiStatus.statusDir === path.resolve(statusDir), '状态监听目录指向临时 PST_QUICKNOTE_STATUS_DIR',
        JSON.stringify({ got: dbgDpiStatus.statusDir, want: path.resolve(statusDir) }));
      await openPanelViaShortcut();
      await waitDpiSettled('高 DPI ' + Math.round(expectedScale * 100) + '% 打开面板');
      const dpiOpenInfo = await dpiHoldProbe();
      const dpiOpenSettled = ballHeldSettled(dpiOpenInfo);
      const dpiOpenWin = twoWindowSettled(dpiOpenInfo, 2);
      const dpiWa = screen.getPrimaryDisplay().workArea;
      const dpiPb = dpiOpenInfo.panelWindowBounds;
      const dpiPanelInWa = !!dpiPb && dpiPb.x >= dpiWa.x - 1 && dpiPb.y >= dpiWa.y - 1 && dpiPb.x + dpiPb.width <= dpiWa.x + dpiWa.width + 1 && dpiPb.y + dpiPb.height <= dpiWa.y + dpiWa.height + 1;
      check(dpiOpenSettled.ok && dpiOpenWin.ok && dpiOpenInfo.panelOpen === true && dpiOpenInfo.panelHidden === false && dpiOpenInfo.side === 'left' &&
        dpiOpenInfo.layWin && dpiOpenInfo.layWin.width === 360 + 76 && dpiPanelInWa &&
        dpiOpenInfo.layBall && dpiOpenInfo.layBall.left === 0 && dpiOpenInfo.layBall.top === 0 &&
        Math.abs(dpiOpenInfo.ballWindowBounds.width - 108) <= 2 && Math.abs(dpiOpenInfo.ballWindowBounds.height - 108) <= 2 &&
        dpiOpenInfo.windowCount === 3,
        '高 DPI ' + Math.round(expectedScale * 100) + '%：打开面板后球窗口保持独立 108×108 位于 layout.ballWindow（±2 DIP）、球外层局部 (0,0) opacity=1 无动画/无 is-enter、根容器无滚动；面板窗口显示、bounds=layout.panelWindow ±2 DIP（面板可视区局部 38,24,360,panelH）、完整位于工作区内，无旧 hold/角落残影',
        JSON.stringify({ settled: dpiOpenSettled, win: dpiOpenWin, info: dpiOpenInfo }));
      // 切到超长名称项目验证高 DPI + 长文本不溢出
      const projects = await qjs('window.__qn.getState().projects.map(function(p){return {id:p.id,name:p.name,path:p.path};})');
      const longProj = projects.find(p => p.id === 'P204');
      check(!!longProj, '高 DPI：找到超长名称项目 P204');
      if (longProj) {
        await ensurePanelOpen();
        await chooseActive(longProj.path);
        await waitQState(s => s.active && s.active.id === 'P204', '高 DPI 切到超长项目');
        await sleep(220);
        if (!(await qstate()).panelOpen) await ensurePanelOpen();
        const audit = await auditLayout('dpi' + Math.round(expectedScale * 100));
        check(audit.ok, '高 DPI ' + Math.round(expectedScale * 100) + '%：速记页与超长文本无溢出', JSON.stringify(audit.over));
        check(audit.panelRect.left >= 0 && audit.panelRect.top >= 0 && audit.panelRect.right <= audit.innerW && audit.panelRect.bottom <= audit.innerH,
          '高 DPI ' + Math.round(expectedScale * 100) + '%：面板完整位于窗口内', JSON.stringify(audit.panelRect));
        check(audit.activeTab === 'note' && audit.panelNoVerticalOverflow && audit.panelNoHorizontalOverflow && audit.footerVisible === false && audit.noteBoxWithinPanel && audit.textarea && audit.textarea.withinPanel,
          '高 DPI ' + Math.round(expectedScale * 100) + '%：速记页无纵向/横向溢出且无页脚（textarea 完整在面板内）',
          JSON.stringify({ activeTab: audit.activeTab, panelScrollHeight: audit.panelScrollHeight, panelClientHeight: audit.panelClientHeight, panelScrollWidth: audit.panelScrollWidth, panelClientWidth: audit.panelClientWidth, footerVisible: audit.footerVisible, textarea: audit.textarea }));
        await hideToastForShot();
        await sleep(80);
        const shot = await capturePanelPng(expectedName);
        check(shot.bytes > 2000 && shot.width > 0 && shot.height > 0, '高 DPI ' + Math.round(expectedScale * 100) + '% 速记页真实截图已保存', JSON.stringify(shot));
        const openTabDom = await switchTabReal('open');
        check(openTabDom.activeTab === 'open' && openTabDom.openPanelHidden === false && openTabDom.notePanelHidden === true && openTabDom.footerVisible === true,
          '高 DPI ' + Math.round(expectedScale * 100) + '%：切到快捷打开页（页签生效且底栏可见）', JSON.stringify({ tab: openTabDom.activeTab, tabs: openTabDom.tabs, footer: openTabDom.footerVisible }));
        const auditOpen = await auditLayout('dpi' + Math.round(expectedScale * 100) + '_open');
        check(auditOpen.ok && auditOpen.activeTab === 'open' && auditOpen.panelNoVerticalOverflow && auditOpen.panelNoHorizontalOverflow && auditOpen.footerVisible && auditOpen.footerWithinPanel && auditOpen.footerInViewport && auditOpen.footerBottomLeInnerHeight &&
          auditOpen.openScrollWithinPanel && auditOpen.openScrollAboveFooter && auditOpen.openScrollNoHorizontalOverflow && auditOpen.qName && auditOpen.qName.textOverflow === 'ellipsis' && auditOpen.pathEllipsis && auditOpen.pathEllipsis.textOverflow === 'ellipsis' &&
          auditOpen.filters.visible && auditOpen.filters.withinPanel && auditOpen.filters.aboveOpenScroll && auditOpen.filters.noHorizontalOverflow && auditOpen.filters.allButtonsWithinRow && auditOpen.filters.sortVisible && auditOpen.filters.sortWithinRow && auditOpen.legacyTagCount === 0,
          '高 DPI ' + Math.round(expectedScale * 100) + '%：快捷打开页无溢出、筛选行在列表上方完整可见、列表在底栏上方内部滚动且页脚完整可见',
          JSON.stringify({ over: auditOpen.over, panelScrollHeight: auditOpen.panelScrollHeight, panelClientHeight: auditOpen.panelClientHeight, footerRect: auditOpen.footerRect, openScroll: auditOpen.openScroll, openScrollAboveFooter: auditOpen.openScrollAboveFooter, filters: auditOpen.filters, qName: auditOpen.qName, pathEllipsis: auditOpen.pathEllipsis }));
        await hideToastForShot();
        await sleep(80);
        const openShot = await capturePanelPng('quicknote-open-dpi' + Math.round(expectedScale * 100) + '.png');
        check(openShot.bytes > 2000 && openShot.width > 0 && openShot.height > 0, '高 DPI ' + Math.round(expectedScale * 100) + '% 快捷打开页真实截图已保存', JSON.stringify(openShot));
        // 高 DPI 下进入工程详情（超长名称工程），验证详情页无溢出且顶部返回 / 底部 2×2 固定可见
        const detailClick = await clickRelRow(D_LONG_REL, '#qn-open-list .qn-q-row');
        await sleep(140);
        const auditDpiDetail = await auditLayout('dpi' + Math.round(expectedScale * 100) + '_detail');
        check(!!detailClick && detailClick.ok && auditDpiDetail.ok && auditDpiDetail.activeTab === 'open' && auditDpiDetail.activeDetail === true && auditDpiDetail.tabs.detailOpen === true && auditDpiDetail.tabs.detailHidden === false &&
          auditDpiDetail.panelNoVerticalOverflow && auditDpiDetail.panelNoHorizontalOverflow && auditDpiDetail.footerRequired === false && auditDpiDetail.footerVisible === false &&
          auditDpiDetail.detail.topVisible && auditDpiDetail.detail.topWithinPanel && auditDpiDetail.detail.topAboveScroll &&
          auditDpiDetail.detail.actsVisible && auditDpiDetail.detail.actsWithinPanel && auditDpiDetail.detail.actsInViewport && auditDpiDetail.detail.actsBelowScroll &&
          auditDpiDetail.detail.scrollWithinPanel && auditDpiDetail.detail.scrollNoHorizontalOverflow &&
          auditDpiDetail.detail.name && auditDpiDetail.detail.name.textOverflow === 'ellipsis' && auditDpiDetail.detail.file && auditDpiDetail.detail.file.textOverflow === 'ellipsis' &&
          auditDpiDetail.detail.noteFull && auditDpiDetail.detail.noteFull.rect.height <= 121,
          '高 DPI ' + Math.round(expectedScale * 100) + '%：工程详情页无溢出，顶部返回与底部 2×2 操作区固定可见，工程名/文件名单行省略',
          JSON.stringify({ over: auditDpiDetail.over, detail: auditDpiDetail.detail, tabs: auditDpiDetail.tabs }));
        await qjs('document.getElementById("qn-detail-back").click(); true');
        await sleep(120);
        await switchTabReal('note');
        /* RC46：工作区高度夹取为紧凑值（125%→582、150%→583 DIP）时，面板窗口高度按 layout.panelWindow 夹到 582/583 DIP；
         * 验证两窗口各自按布局落位（球窗口 108×108 不动、面板窗口 bounds=layout.panelWindow ±2 DIP、面板可视区局部 38,24,360,panelH）、
         * 球与面板窗口都在夹取后的工作区内、无旧 hold/角落残影。临时覆盖 screen 的工作区（不改系统设置，结束后恢复）。 */
        try {
          await ensurePanelClosed();
          await waitDpiSettled('高 DPI 夹取工作区前关闭面板');
          const pctDpi = Math.round(expectedScale * 100);
          const origAllDisplays = screen.getAllDisplays;
          const origPrimaryDisplay = screen.getPrimaryDisplay;
          const realWa = origPrimaryDisplay.call(screen).workArea;
          const candidates = pctDpi === 150 ? [583, 581, 579, 582, 585] : [582, 581, 579, 583, 585];
          let chosenH = 0;
          let openClamp = null;
          let openClampSettled = null;
          try {
            for (const candH of candidates) {
              const clampWa = wa0 => ({ x: wa0.x, y: wa0.y, width: wa0.width, height: Math.min(wa0.height, candH) });
              screen.getAllDisplays = function () {
                return origAllDisplays.call(screen).map(d => Object.assign({}, d, { workArea: clampWa(d.workArea || d.bounds || { x: 0, y: 0, width: 0, height: 0 }) }));
              };
              screen.getPrimaryDisplay = function () {
                const d = origPrimaryDisplay.call(screen);
                return Object.assign({}, d, { workArea: clampWa(d.workArea || d.bounds || { x: 0, y: 0, width: 0, height: 0 }) });
              };
              qn.refresh(true);
              await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.height === Math.min(realWa.height, candH); },
                '高 DPI 夹取工作区高度 ' + candH + ' 生效', 5000);
              await waitDpiSettled('高 DPI 夹取工作区高度 ' + candH + ' 关闭态');
              await openPanelViaShortcut();
              await waitDpiSettled('高 DPI 夹取工作区高度 ' + candH + ' 打开面板');
              openClamp = await dpiHoldProbe();
              openClampSettled = ballHeldSettled(openClamp);
              if (openClamp.layWin && openClamp.layWin.height === candH) { chosenH = candH; break; }
              openClamp = null; openClampSettled = null;
              await ensurePanelClosed();
              await waitDpiSettled('高 DPI 夹取候选 ' + candH + ' 未触发失配，收起面板');
            }
            if (!chosenH || !openClamp) {
              check(false, '高 DPI ' + pctDpi + '%：工作区高度夹取后 layout.panelWindow.height 等于夹取高度（夹取场景生效）',
                JSON.stringify({ tried: candidates, realWaHeight: realWa.height }));
            } else {
              const openClampWin = twoWindowSettled(openClamp, 2);
              const clampWaObj = { x: realWa.x, y: realWa.y, width: realWa.width, height: Math.min(realWa.height, chosenH) };
              const cb2 = openClamp.ballWindowBounds, cp2 = openClamp.panelWindowBounds;
              const clampInWa = !!cb2 && !!cp2 &&
                cb2.x >= clampWaObj.x - 1 && cb2.y >= clampWaObj.y - 1 && cb2.x + cb2.width <= clampWaObj.x + clampWaObj.width + 1 && cb2.y + cb2.height <= clampWaObj.y + clampWaObj.height + 1 &&
                cp2.x >= clampWaObj.x - 1 && cp2.y >= clampWaObj.y - 1 && cp2.x + cp2.width <= clampWaObj.x + clampWaObj.width + 1 && cp2.y + cp2.height <= clampWaObj.y + clampWaObj.height + 1;
              check(openClampSettled.ok && openClampWin.ok && openClamp.panelOpen === true && openClamp.panelHidden === false && openClamp.side === 'left' &&
                openClamp.layWin.height === chosenH && clampInWa &&
                openClamp.panelLocalRect && openClamp.panelLocalRect.x === 38 && openClamp.panelLocalRect.y === 24 && openClamp.panelLocalRect.width === 360 &&
                openClamp.panelLocalRect.height === chosenH - 24 - 52 &&
                openClamp.layBall.left === 0 && openClamp.layBall.top === 0 &&
                Math.abs(openClamp.ballWindowBounds.width - 108) <= 2 && Math.abs(openClamp.ballWindowBounds.height - 108) <= 2,
                '高 DPI ' + pctDpi + '% + 工作区高度夹取 ' + chosenH + ' DIP：打开面板后球窗口保持 108×108 位于 layout.ballWindow ±2 DIP、球外层 (0,0) opacity=1 无动画/无 is-enter；面板窗口 bounds=layout.panelWindow（高 ' + chosenH + ' = 夹取后布局高度）±2 DIP、面板可视区局部 (38,24,360,' + (chosenH - 76) + ')、球与面板窗口都在夹取后的工作区内，无旧 hold/角落残影',
                JSON.stringify({ chosenH, settled: openClampSettled, win: openClampWin, info: openClamp, inWa: clampInWa }));
              await ensurePanelClosed();
              await waitDpiSettled('高 DPI 夹取工作区高度 ' + chosenH + ' 收起面板');
              const closedClamp2 = await dpiHoldProbe();
              const closedClamp2Settled = ballHeldSettled(closedClamp2);
              const closedClamp2Win = twoWindowSettled(closedClamp2, 2);
              check(closedClamp2Settled.ok && closedClamp2Win.ok && closedClamp2.panelOpen === false && closedClamp2.panelWindowVisible === false,
                '高 DPI ' + pctDpi + '% + 工作区高度夹取 ' + chosenH + ' DIP：收起面板后面板窗口隐藏，球窗口保持原位 108×108、球外层 (0,0) opacity=1 无动画、根容器无滚动',
                JSON.stringify({ settled: closedClamp2Settled, win: closedClamp2Win, info: closedClamp2 }));
            }
          } finally {
            screen.getAllDisplays = origAllDisplays;
            screen.getPrimaryDisplay = origPrimaryDisplay;
            try { await ensurePanelClosed(); } catch (e) {}
            qn.refresh(true);
            await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.height === realWa.height; },
              '高 DPI 夹取工作区恢复真实工作区高度', 5000).catch(() => {});
            await sleep(160);
          }
        } catch (eClamp) {
          check(false, '高 DPI ' + Math.round(expectedScale * 100) + '%：工作区高度夹取（非对齐值）hold 释放用例执行异常', eClamp && (eClamp.stack || eClamp.message || eClamp));
        }
        const wa = screen.getPrimaryDisplay().workArea;
        const b = ballWindow().getBounds();
        const dbgEndDpi = qn.getDebugState();
        const pbNow = dbgEndDpi.panelWindowBounds;
        const inWa = (r) => !!r && wa.x <= r.x && wa.y <= r.y && r.x + r.width <= wa.x + wa.width && r.y + r.height <= wa.y + wa.height;
        const displayInBounds = inWa(b) && (dbgEndDpi.panelWindowVisible === true ? inWa(pbNow) : true);
        check(displayInBounds, '高 DPI ' + Math.round(expectedScale * 100) + '%：球窗口与面板窗口（显示时）均夹在显示器可见工作区', JSON.stringify({ bounds: b, panelBounds: pbNow, panelVisible: dbgEndDpi.panelWindowVisible, workArea: wa }));
      }
      try {
        await rc46DpiInvariantSuite('dpi' + Math.round(expectedScale * 100), expectedScale);
      } catch (eDpiSuite) {
        check(false, '高 DPI ' + Math.round(expectedScale * 100) + '%：RC46 复核不变量套件（打开/切页签/详情/打开态与关闭态 refresh/收起，球窗口零 setBounds、非过渡阶段不重放切换）执行异常', eDpiSuite && (eDpiSuite.stack || eDpiSuite.message || eDpiSuite));
      }
      return finish();
    }

    /* ================= main 模式 ================= */
    const prevClipboard = await (async () => { try { return await clipboard.readText(); } catch (e) { return ''; } })();
    try {

    await waitFor(() => qn && qn.getDebugState().initialized, 'quicknote 控制器初始化', 9000);
    await waitFor(() => ballWindow() && ballWindow().isVisible(), '悬浮球窗口可见', 9000);
    await waitFor(async () => !!(await bjs('!!(window.__qn && window.__qn.getState && window.__qn.getState())')), '悬浮球窗口渲染层就绪', 10000);
    await waitFor(async () => !!(await pjs('!!(window.__qn && window.__qn.getState && window.__qn.getState() && window.__qn.tabs)')), '面板窗口渲染层就绪', 10000);
    await waitFor(() => { const d = qn.getDebugState(); return !!(d.panelWindowReady && d.panelWindowLoaded); }, '面板窗口 ready', 10000);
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
    check(dbgInit.windowCount === 3 && dbgInit.windowVisible === true && dbgInit.panelWindowVisible === false && dbgInit.panelWindowReady === true && dbgInit.panelWindowLoaded === true &&
      dbgInit.windowFocusable === false && dbgInit.panelWindowFocusable !== false && dbgInit.panelShownOpen === false,
      'RC46 初始窗口：主窗口 + 独立悬浮球窗口（focusable:false，可见）+ 预建隐藏面板窗口（focusable，未显示）共 3 个',
      JSON.stringify({ count: dbgInit.windowCount, ballVisible: dbgInit.windowVisible, ballFocusable: dbgInit.windowFocusable, panelVisible: dbgInit.panelWindowVisible, panelFocusable: dbgInit.panelWindowFocusable, panelReady: dbgInit.panelWindowReady }));
    check(dbgInit.showBall === true && dbgInit.ballShown === true && dbgInit.windowReady === true && dbgInit.skipTaskbarApplied >= 1 && dbgInit.closePrevented === 0,
      'RC36 初始状态：「显示悬浮球」默认开、球窗口就绪且已应用 skipTaskbar', JSON.stringify({ showBall: dbgInit.showBall, ballShown: dbgInit.ballShown, windowReady: dbgInit.windowReady, skipTaskbarApplied: dbgInit.skipTaskbarApplied, closePrevented: dbgInit.closePrevented }));
    const exInit = winExStyle(ballWindow());
    if (process.platform === 'win32') {
      check(exInit.ok === true && exInit.toolWindow === true && exInit.appWindow === false,
        'RC36 任务栏：悬浮球窗口创建即带 WS_EX_TOOLWINDOW（tool window），不进任务栏 / Alt+Tab / 窗口预览', JSON.stringify(exInit));
    }
    check(!!dbgInit.windowBounds && dbgInit.windowBounds.width === 108 && dbgInit.windowBounds.height === 108, '初始关闭态球窗口 108×108（60px 球 + 24px 阴影留边）', JSON.stringify(dbgInit.windowBounds));
    check(ballWindow() !== win, '悬浮球是独立于主窗口的 BrowserWindow');
    check(ballWindow().isAlwaysOnTop() === true, '悬浮球窗口始终置顶');
    check(ballWindow().isResizable() === false, '悬浮球窗口不可手动缩放');
    const initDom = await grabDom();
    check(initDom.panelHidden === true && initDom.peekCount === 0 && initDom.legacyChipCount === 0 && initDom.legacyTagCount === 0 && initDom.panelCount === 1,
      '初始仅一个面板节点且隐藏（无 peek / 旧 chips / 旧胶囊标签）', JSON.stringify({ panelHidden: initDom.panelHidden, peek: initDom.peekCount, legacyChips: initDom.legacyChipCount, legacyTags: initDom.legacyTagCount, panelCount: initDom.panelCount }));
    check(initDom.tabs.active === 'note' && initDom.tabs.noteSelected === true && initDom.tabs.openSelected === false && initDom.tabs.openCount === 9 && initDom.activeTab === 'note',
      '初始双页签为「速记 / 快捷打开」，默认速记页，快捷打开角标=全部工程总数 9', JSON.stringify(initDom.tabs));
    check(initDom.countText === '0 / 2000' && initDom.hintText === 'Enter 换行 · Ctrl+Enter 保存' && initDom.saveBtnText === '保存' && initDom.noteBoxVisible === false && initDom.footerVisible === false,
      '初始计数 / 提示 / 保存按钮文案正确，面板隐藏时速记与底栏不可见', JSON.stringify({ count: initDom.countText, hint: initDom.hintText, save: initDom.saveBtnText, noteBox: initDom.noteBoxVisible, footer: initDom.footerVisible }));
    check(initDom.theme === 'light' && initDom.accent === 'jade' && initDom.font === 'standard' && initDom.density === 'standard', '初始外观跟随配置（浅色 / jade / standard）', JSON.stringify(initDom.app));
    check(initDom.projName === '星河汽车TVC' && initDom.projId === 'P201', '头部显示当前激活项目 P201 星河汽车TVC', JSON.stringify({ name: initDom.projName, id: initDom.projId }));
    check(initDom.ballStyle === 'helper' && initDom.ball.style === 'helper' && initDom.ball.inactive === false &&
      initDom.ball.faceVisible === true && initDom.ball.eyeCount === 2 && initDom.ball.eyeVisible === true &&
      initDom.ball.nibVisible === false && initDom.ball.markVisible === false && initDom.ball.noteVisible === false &&
      initDom.ball.dotHidden === true && initDom.ball.dotVisible === false && initDom.ball.dotText === '' && initDom.ball.charCount === 0 &&
      initDom.unread.count === 0 && initDom.unread.badgeHidden === true && initDom.unread.badgeText === '' &&
      initDom.projState.exists === true && initDom.projState.hidden === false && initDom.projState.className.indexOf('is-ok') >= 0 && initDom.projState.title.indexOf('当前激活') >= 0 &&
      initDom.ball.title === '当前激活：星河汽车TVC · 点击打开速记' &&
      initDom.ball.ariaLabel === '当前激活项目 星河汽车TVC，打开速记面板',
      '默认悬浮球样式 helper：圆角方 + 两只眼睛（无旧首字）、无未读徽标默认隐藏，当前工程状态移到面板工程栏，title/aria-label 口径正确', JSON.stringify({ ball: initDom.ball, unread: initDom.unread, projState: initDom.projState }));
    const ballRect0 = await qjs('window.__qn.ballRect()');
    check(Math.round(ballRect0.width) === 60 && Math.round(ballRect0.height) === 60, '球视觉尺寸 60px', JSON.stringify(ballRect0));
    check(initDom.currentClass.indexOf('is-none') >= 0 && initDom.currentText === '未检测到当前打开的工程', '未上报时显示「未检测到当前打开的工程」', initDom.currentText);
    check(initDom.targetDisabled === false && initDom.targetValue === '' && initDom.targetOptions.length === 10 && initDom.targetOptions[0].text === '请选择工程',
      '未检测到当前打开工程时目标下拉置空（首项请选择工程 + 9 个已扫描工程）', JSON.stringify({ value: initDom.targetValue, count: initDom.targetOptions.length, opts: initDom.targetOptions.map(o => o.text) }));
    check(initDom.placeholder === '先选择要写备注的工程…', '无目标时 placeholder 为「先选择要写备注的工程…」', initDom.placeholder);
    check(initDom.targetOptions.some(o => o.text === '主合成 · V05（主工程）') && initDom.targetOptions.some(o => o.text === '产品镜头 · V03（重点）') &&
      initDom.targetOptions.some(o => o.text === '预演小样 · V01（测试）') && initDom.targetOptions.some(o => o.text === '备选合成 · V01') &&
      initDom.targetOptions.every(o => o.text.indexOf('记一笔') < 0 && o.text.indexOf('记到') < 0),
      '目标下拉使用简化显示名 + （主工程）/（重点）/（测试），不含旧「记一笔/记到」措辞', JSON.stringify(initDom.targetOptions.map(o => o.text)));
    check(initDom.recentRows.length === 3 && initDom.recentRows[0].relPath === winRel(A_MAIN_REL) && initDom.recentRows[1].relPath === winRel(A_C4D_REL) && initDom.recentRows[2].relPath === winRel(A_ALT_REL),
      '最近备注最多 3 条且按备注时间倒序（原多行备注摘要取最后一行）', JSON.stringify(initDom.recentRows.map(r => ({ rel: r.relPath, summary: r.summary, time: r.time }))));
    check(initDom.recentRows[0].displayName === '主合成 · V05' && initDom.recentRows[0].summary === '第二行：客户确认版本' &&
      initDom.recentRows[0].time === '12-17 09:00' &&
      initDom.recentRows[0].markClass === 'mark-main' && initDom.recentRows[0].markTitle === '主工程' && initDom.recentRows[0].markHasSvg === true &&
      initDom.recentRows[0].softTitle === 'After Effects' && initDom.recentRows[0].softSrc && !initDom.recentRows[0].softEmpty &&
      initDom.recentRows[0].title.indexOf('星河汽车_AE_主合成_V05_凯文.aep') >= 0 && initDom.recentRows[0].title.indexOf('主工程：最终合成输出') >= 0 && initDom.recentRows[0].title.indexOf('第二行：客户确认版本') >= 0 &&
      initDom.recentRows[0].hasLegacyTag === false && initDom.recentRows[0].markTag === '' && initDom.recentRows[0].fileTag === '',
      '最近备注新卡片：简化显示名 + 备注时间 + 摘要 + 左侧 SVG 标记 + 右侧软件图标，整卡 title 含完整文件名与全文备注，无旧标签胶囊', JSON.stringify(initDom.recentRows[0]));
    check(initDom.recentRows[1].displayName === '产品镜头 · V03' && initDom.recentRows[1].markClass === 'mark-key' && initDom.recentRows[1].markTitle === '重点' && initDom.recentRows[1].softTitle === 'Cinema 4D' &&
      initDom.recentRows[2].displayName === '备选合成 · V01' && initDom.recentRows[2].markClass === 'mark-none' && initDom.recentRows[2].markTitle === '普通工程' && initDom.recentRows[2].softTitle === 'After Effects' && initDom.recentRows[2].markHasSvg === true,
      '最近备注标记图标区分主工程 / 重点 / 普通（普通为空心圆），并显示对应软件图标', JSON.stringify(initDom.recentRows.map(r => ({ dn: r.displayName, mark: r.markClass, mt: r.markTitle, soft: r.softTitle }))));
    const initQuick = initDom.quickRows;
    const quickKindTitle = { [A_MAIN_REL]: 'After Effects', [A_C4D_REL]: 'Cinema 4D', [A_ALT_REL]: 'After Effects', [A_BL_REL]: 'Blender', [A_TEST_REL]: 'After Effects', [A_NONSTD_REL]: 'Cinema 4D', [A_PR_REL]: 'Premiere Pro', [A_BL_CG_REL]: 'Blender', [A_PR_OLD_REL]: 'Premiere Pro' };
    const quickMarkClass = { [A_MAIN_REL]: 'mark-main', [A_C4D_REL]: 'mark-key', [A_BL_REL]: 'mark-key', [A_TEST_REL]: 'mark-test', [A_NONSTD_REL]: 'mark-key' };
    const quickMarkTitle = { [A_MAIN_REL]: '主工程', [A_C4D_REL]: '重点', [A_BL_REL]: '重点', [A_TEST_REL]: '测试', [A_NONSTD_REL]: '重点' };
    check(initQuick.length === 9 && JSON.stringify(initQuick.map(q => q.relPath)) === JSON.stringify(A_QUICK_ORDER.map(winRel)),
      '快捷打开页包含全部扫描工程（9 条），整表按修改时间倒序，相同 mtime 用文件名排序兜底（不再分组/主工程优先）', JSON.stringify(initQuick.map(q => ({ rel: q.relPath, sub: q.sub }))));
    check(initQuick.every(q => q.displayName === A_QUICK_DISPLAY[q.relPath.replace(/\\/g, '/')] && q.name === q.displayName && q.fileName === A_QUICK_FILES[q.relPath.replace(/\\/g, '/')] &&
      q.current === false && q.now === '' && q.title === q.fileName &&
      q.markClass === (quickMarkClass[q.relPath.replace(/\\/g, '/')] || 'mark-none') &&
      q.markTitle === (quickMarkTitle[q.relPath.replace(/\\/g, '/')] || '普通工程') &&
      q.markHasSvg === true && q.softTitle === quickKindTitle[q.relPath.replace(/\\/g, '/')] && q.softSrc && !q.softEmpty &&
      q.hasLegacyTag === false && q.tag === '' && q.sub.indexOf('修改于 ') === 0 && q.sub.indexOf('—') < 0),
      '快捷打开行：简化显示名 + 标记图标 + 软件图标 + 「修改于 {mtimeLabel}」第二行，title 保留完整文件名，无旧标签胶囊', JSON.stringify(initQuick.map(q => ({ dn: q.displayName, mark: q.markClass, soft: q.softTitle, sub: q.sub, title: q.title }))));
    check(initQuick.some(q => q.relPath === winRel(A_TEST_REL) && q.markClass === 'mark-test' && q.markTitle === '测试' && q.softTitle === 'After Effects'),
      '草稿目录未建备注条目的工程默认标记为测试（烧瓶图标）', JSON.stringify(initQuick.find(q => q.relPath === winRel(A_TEST_REL))));
    check(initQuick.some(q => q.relPath === winRel(A_NONSTD_REL) && q.displayName === '灯光测试_最终版' && q.softTitle === 'Cinema 4D') &&
      initQuick.some(q => q.relPath === winRel(A_PR_REL) && q.displayName === '预告版 · V02' && q.softTitle === 'Premiere Pro') &&
      initQuick.some(q => q.relPath === winRel(A_PR_OLD_REL) && q.displayName === '花絮剪辑 · V03' && q.softTitle === 'Premiere Pro') &&
      initQuick.some(q => q.relPath === winRel(A_BL_CG_REL) && q.displayName === '灯光 · V02' && q.softTitle === 'Blender'),
      '显示名规则：AE/C4D/BL(_CG_) 标准名、PR 新/旧模板、非标准原名去扩展名', JSON.stringify(initQuick.map(q => ({ rel: q.relPath, dn: q.displayName }))));
    check(initDom.filters.length === 5 && initDom.filters.map(f => f.filter).join(',') === 'all,main,key,test,normal' &&
      initDom.filters.map(f => f.count).join(',') === '9,1,3,1,4' &&
      initDom.filters.map(f => f.label).join(',') === '全部,主工程,重点,测试,普通' &&
      initDom.filters.every(f => !!f.title) &&
      initDom.filters.filter(f => f.pressed && f.active).length === 1 && initDom.filters[0].pressed && initDom.filters[0].active && initDom.openFilter === 'all',
      '快捷打开筛选行 5 个按钮 + 计数（全部 9 / 主工程 1 / 重点 3 / 测试 1 / 普通 4），默认选中「全部」且 aria-pressed 正确',
      JSON.stringify(initDom.filters));
    check(initDom.allText === '全部项目 · 4' && initDom.allCount === '4' && initDom.homeDisabled === false && initDom.allDisabled === false, '底栏显示打开项目主页与全部项目 · 4', JSON.stringify({ all: initDom.allText, homeDisabled: initDom.homeDisabled }));

    /* ---------- quicknote-core 纯函数：简化显示名 / mtime 缺省 / 新错误文案 ---------- */
    {
      const nameCases = [
        ['星河汽车_AE_主合成_V05_凯文.aep', 'AE', '主合成 · V05'],
        ['星河汽车_CG_产品镜头_V03_凯文.c4d', 'C4D', '产品镜头 · V03'],
        ['星河汽车_CG_灯光_V02_凯文.blend', 'BL', '灯光 · V02'],
        ['星河汽车_BL_灯光_V02_凯文.blend', 'BL', '星河汽车_BL_灯光_V02_凯文'],
        ['星河汽车_预告版_V02_20261214_凯文.prproj', 'PR', '预告版 · V02'],
        ['星河汽车_花絮剪辑_V03_凯文.prproj', 'PR', '花絮剪辑 · V03'],
        ['灯光测试_最终版.c4d', 'C4D', '灯光测试_最终版'],
        ['工程.最终.v2.c4d', 'C4D', '工程.最终.v2'],
        ['星河汽车_AE_主合成_VF_凯文.aep', 'AE', '主合成 · VF'],
        ['星河汽车_AE_主合成_V05_02_凯文.aep', 'AE', '主合成 · V05_02'],
        ['基地边缘测试_1201.aep', 'AE', '基地边缘测试'],
        ['基地边缘测试_1201_2.aep', 'AE', '基地边缘测试'],
        ['动画_1201.mp4', 'PR', '动画'],
        ['动画_1201_2.mp4', 'PR', '动画']
      ];
      const nameGot = nameCases.map(c => core.engineeringDisplayName(c[0], c[1]));
      check(nameCases.every((c, i) => nameGot[i] === c[2]), 'quicknote-core.engineeringDisplayName：AE / C4D / BL(_CG_) / PR 新旧模板 / 简洁命名 / 非标准 / 多扩展名显示名规则正确', JSON.stringify({ names: nameGot }));
      check(core.parseEngineeringName('星河汽车_AE_主合成_V05_凯文', 'AE').matched === true && core.parseEngineeringName('星河汽车_AE_主合成_V05_凯文', 'AE').content === '主合成' &&
        core.parseEngineeringName('星河汽车_AE_主合成_V05_凯文', 'AE').version === 'V05' && core.parseEngineeringName('星河汽车_AE_主合成_V05_凯文', 'AE').author === '凯文',
        'quicknote-core.parseEngineeringName 与主窗口改名规则同口径（导出可复用）');
      {
        const sAe = core.parseEngineeringName('基地边缘测试_1201', 'AE');
        const sAe2 = core.parseEngineeringName('基地边缘测试_1201_2', 'AE');
        const sDraft = core.parseEngineeringName('基地边缘测试_1201_3', 'AE', { draft: true });
        const sBad = core.parseEngineeringName('基地边缘测试_0231', 'AE');
        check(sAe.matched === true && sAe.simple === true && sAe.content === '基地边缘测试' && sAe.version === '' && sAe.mmdd === '1201' && sAe.seq === 1 &&
          sAe2.matched === true && sAe2.simple === true && sAe2.content === '基地边缘测试' && sAe2.mmdd === '1201' && sAe2.seq === 2 &&
          sDraft.matched === true && sDraft.simple === true && sDraft.content === '基地边缘测试' && sDraft.seq === 3 &&
          sBad.matched === false && sBad.simple !== true,
          'quicknote 简洁命名识别：内容名_MMDD[_序号]（含草稿）不误判为版本/标准模板，非法日期不误判', JSON.stringify({ sAe, sAe2, sDraft, sBad }));
      }
      const nowForCore = Date.now();
      const missingMtimeRows = core.buildRecentNotes(
        [{ relPath: '03_AE合成工程/01_主工程文件/项目_AE_合成_V01_凯文.aep', kind: 'AE', star: '', note: '缺 mtime 备注', updatedAt: '2026-12-19 10:00' }],
        [{ relPath: '03_AE合成工程/01_主工程文件/项目_AE_合成_V01_凯文.aep', fileName: '项目_AE_合成_V01_凯文.aep', kind: 'AE', mark: '', mtimeMs: 0, mtimeLabel: '' }],
        3, nowForCore
      );
      const statlessRows = core.buildRecentNotes(
        [{ relPath: '99_临时/工程_AE_校验_V01_凯文.aep', kind: 'AE', star: 'key', note: '无扫描行', updatedAt: '2026-12-19 10:00' }],
        [], 3, nowForCore
      );
      check(missingMtimeRows.length === 1 && missingMtimeRows[0].displayName === '合成 · V01' && missingMtimeRows[0].mtimeMs === 0 && missingMtimeRows[0].mtimeLabel === '' && missingMtimeRows[0].timeLabel === core.formatTimeLabel(core.parseTimestampMs('2026-12-19 10:00'), nowForCore),
        'buildRecentNotes：缺 mtime 时 mtimeMs=0 / mtimeLabel 空且不崩溃，仍产出 displayName 与备注 timeLabel', JSON.stringify(missingMtimeRows[0]));
      check(statlessRows.length === 1 && statlessRows[0].displayName === '校验 · V01' && statlessRows[0].mark === 'key' && statlessRows[0].mtimeMs === 0 && statlessRows[0].mtimeLabel === '',
        'buildRecentNotes：无扫描行时从文件名推导 displayName，mark/kind 回退备注条目，mtime 缺省为空', JSON.stringify(statlessRows[0]));
      const tooLong = core.appendQuickNote('', '超'.repeat(2001), 2000);
      const emptyNote = core.appendQuickNote('原备注', '   ', 2000);
      const okNote = core.appendQuickNote('原备注', ' 新内容 ', 2000);
      check(tooLong.ok === false && tooLong.code === 'too_long' && tooLong.error === '该工程备注超过 2000 字上限，请到主窗口整理后再添加' &&
        emptyNote.ok === false && emptyNote.error === '请输入备注内容' && okNote.ok === true && okNote.note === '原备注\n新内容',
        'appendQuickNote：空输入 / 超 2000 字使用新文案，合法输入仍以 \\n 追加且 trim', JSON.stringify({ tooLong, emptyNote, okNote }));
      check(core.formatTimeLabel(0, nowForCore) === '' && core.formatTimeLabel(NaN, nowForCore) === '', 'formatTimeLabel 对 0 / NaN 返回空串（mtime 兜底显示「—」）');
    }

    /* ---------- 悬停小球的视觉反馈：无悬停卡 / 无 peek / 不改窗口状态 ---------- */
    {
      const beforeHoverDbg = qn.getDebugState();
      const beforeHoverDom = await grabDom();
      const hc = await ballCenter();
      sendBallInput({ type: 'mouseMove', x: hc.x, y: hc.y });
      await sleep(320);
      const afterHoverDbg = qn.getDebugState();
      const afterHoverDom = await grabDom();
      const hoverExtra = await qjs('(function(){ var b=document.getElementById("qn-ball"); var cs=getComputedStyle(b); return { rootClass: document.getElementById("qn-root").className, isHoverFn: typeof window.__qn.isHover, hoverApi: typeof window.qnApi.hover, setHoverDebug: typeof ' + 'window.__qn.setHover, borderColor: cs.borderColor, transform: cs.transform, cursor: cs.cursor }; })()');
      const hoverDebugKeys = await qjs('(function(){ var r=[]; for (var k in window.__qn) r.push(k); return r; })()');
      details.hoverProbe = { afterHoverDbg, hoverExtra };
      check(afterHoverDom.peekCount === 0 && afterHoverDom.legacyChipCount === 0 && afterHoverDom.panelHidden === true,
        '悬停小球不展开任何 peek / 悬停卡，面板保持隐藏', JSON.stringify({ peek: afterHoverDom.peekCount, legacy: afterHoverDom.legacyChipCount, panelHidden: afterHoverDom.panelHidden }));
      check(hoverExtra.rootClass.indexOf('is-hover') < 0 && hoverExtra.rootClass.indexOf('is-open') < 0 && hoverExtra.isHoverFn === 'undefined' && hoverExtra.hoverApi === 'undefined',
        '移除 hover API / is-hover 状态（__qn.isHover 与 qnApi.hover 均不存在）', JSON.stringify(hoverExtra));
      check(hoverDebugKeys.indexOf('isHover') < 0 && hoverDebugKeys.indexOf('peekHidden') < 0 && hoverDebugKeys.indexOf('peekName') < 0 && hoverDebugKeys.indexOf('chips') < 0 && hoverDebugKeys.indexOf('tab') >= 0 && hoverDebugKeys.indexOf('quickRows') >= 0,
        '渲染调试 API 已移除 peek/chips 入口，保留双页签与 quickRows', JSON.stringify(hoverDebugKeys));
      check(afterHoverDbg.panelOpen === false && afterHoverDbg.mode === 'closed' && !Object.prototype.hasOwnProperty.call(afterHoverDbg, 'hovered') &&
        JSON.stringify(afterHoverDbg.windowBounds) === JSON.stringify(beforeHoverDbg.windowBounds) &&
        afterHoverDbg.windowBounds.width === 108 && afterHoverDbg.windowBounds.height === 108 &&
        JSON.stringify(afterHoverDbg.layout) === JSON.stringify(beforeHoverDbg.layout) &&
        JSON.stringify(afterHoverDom.tabs) === JSON.stringify(beforeHoverDom.tabs) && afterHoverDom.quickRows.length === beforeHoverDom.quickRows.length,
        '悬停小球不改变任何状态/布局/窗口 bounds（仍为关闭态 108×108，无 hovered 字段）', JSON.stringify({ mode: afterHoverDbg.mode, bounds: afterHoverDbg.windowBounds, before: beforeHoverDbg.windowBounds, hoveredKey: Object.prototype.hasOwnProperty.call(afterHoverDbg, 'hovered') }));
      check(ballWindow().isVisible() === true && Math.round(ballRect0.width) === 60, '悬停时小球保持可见（仅 CSS 视觉反馈）', JSON.stringify(hoverExtra));
    }

    /* ---------- 点击球打开同一面板 + Esc 收起 ---------- */
    await qjs('window.__qnOpenFocus = null; window.qnApi.onState(function(s){ if (s && s.panelOpen && window.__qnOpenFocus === null) { window.__qnOpenFocus = document.activeElement ? document.activeElement.id : ""; } }); true');
    await clickBallReal();
    await waitQState(s => s.panelOpen === true, '真实点击球打开面板');
    await sleep(180);
    let dbgOpen = qn.getDebugState();
    let domOpen = await grabDom();
    const openFocusSync = await qjs('window.__qnOpenFocus');
    check(dbgOpen.panelOpen === true && dbgOpen.mode === 'open' && domOpen.panelHidden === false && domOpen.peekCount === 0, '点击小球打开与快捷键共用的唯一面板实例（无 peek）', JSON.stringify({ panelOpen: dbgOpen.panelOpen, mode: dbgOpen.mode, hidden: domOpen.panelHidden, peek: domOpen.peekCount }));
    check(dbgOpen.layout && dbgOpen.layout.panel && dbgOpen.layout.panel.width === 360 && dbgOpen.layout.panelWindow && dbgOpen.layout.panelVisual && dbgOpen.layout.ballWindow,
      '面板宽度 360px（独立面板窗口承载；layout 给出 ballWindow / panelWindow / panelVisual / panel 局部矩形）',
      JSON.stringify({ panel: dbgOpen.layout && dbgOpen.layout.panel, panelWindow: dbgOpen.layout && dbgOpen.layout.panelWindow, ballWindow: dbgOpen.layout && dbgOpen.layout.ballWindow }));
    check(rectNear(dbgOpen.panelWindowBounds, dbgOpen.layout.panelWindow, 1) && dbgOpen.panelWindowVisible === true && dbgOpen.panelShownOpen === true &&
      rectNear(dbgOpen.windowBounds, dbgOpen.layout.ballWindow, 1) && dbgOpen.windowBounds.width === 108 && dbgOpen.windowBounds.height === 108 &&
      dbgOpen.windowBounds.x === dbgOpen.layout.ballPos.x && dbgOpen.windowBounds.y === dbgOpen.layout.ballPos.y,
      'RC46：面板展开时面板窗口按 layout.panelWindow 显示；球窗口保持 108×108 位于 layout.ballWindow（= ballPos）不动，不随面板展开扩大/移动',
      JSON.stringify({ panelBounds: dbgOpen.panelWindowBounds, wantPanel: dbgOpen.layout.panelWindow, ballBounds: dbgOpen.windowBounds, wantBall: dbgOpen.layout.ballWindow, panelVisible: dbgOpen.panelWindowVisible }));
    check(dbgOpen.windowCount === 3 && domOpen.panelCount === 1 && domOpen.rootCount === 1, '全程序仅存在一个速记面板实例（主窗口 + 球窗口 + 面板窗口 3 个窗口）', JSON.stringify({ windows: dbgOpen.windowCount, panels: domOpen.panelCount }));
    const isoOpen = {
      ballElsInPanel: await pjs('document.querySelectorAll(".qn-ball, .qn-ball-wrap, #qn-ball, #qn-ball-wrap, #qn-ball-dot").length'),
      panelElsInBall: domOpen.panelCountInBall,
      rootsInBall: domOpen.ballRootCount
    };
    check(isoOpen.ballElsInPanel === 0 && isoOpen.panelElsInBall === 0 && isoOpen.rootsInBall === 1,
      'RC46 DOM 隔离：面板窗口内无悬浮球元素（.qn-ball 不存在），悬浮球窗口内无面板元素（仅 1 个球根节点）',
      JSON.stringify(isoOpen));
    check(dbgOpen.windowVisible === true && ballWindow().isVisible(), '面板打开时悬浮球保持可见', JSON.stringify({ visible: dbgOpen.windowVisible }));
    check(openFocusSync === 'qn-note-input' && (await getActiveEl()) === 'qn-note-input', '面板打开状态应用时同步聚焦速记输入框（0ms 即落在 textarea）', JSON.stringify({ syncAtState: openFocusSync, now: await getActiveEl() }));
    check(domOpen.tabs.active === 'note' && domOpen.tabs.noteSelected === true && domOpen.notePanelHidden === false && domOpen.openPanelHidden === true && domOpen.noteBoxVisible === true && domOpen.footerVisible === false,
      '打开后默认速记页（快捷打开页与底栏隐藏，textarea 可见）', JSON.stringify({ tabs: domOpen.tabs, noteBox: domOpen.noteBoxVisible, footer: domOpen.footerVisible }));

    /* ---------- 默认密度 + 3 条最近备注：速记页无页脚、textarea 自动高度起点 112px、最近备注区域不溢出 ---------- */
    {
      const defaultAudit = await auditLayout('default_open');
      const footerNow = await footerMetrics();
      details.defaultFooter = footerNow;
      check(!!footerNow && footerNow.footerVisible === false && footerNow.panelNoVerticalOverflow && defaultAudit.activeTab === 'note' && defaultAudit.tabs.openCount === 9,
        '默认速记页：底栏隐藏（属于快捷打开页），面板容器无纵向溢出',
        JSON.stringify({ footerNow, activeTab: defaultAudit.activeTab, tabs: defaultAudit.tabs }));
      check(defaultAudit.ok && defaultAudit.panelNoHorizontalOverflow && defaultAudit.panelNoVerticalOverflow &&
        defaultAudit.recentCount === 3 && defaultAudit.noteBoxWithinPanel && defaultAudit.textarea && defaultAudit.textarea.withinPanel &&
        defaultAudit.textarea.height === 112 && defaultAudit.textarea.minHeight === '112px' && defaultAudit.textarea.maxHeight === '200px' &&
        defaultAudit.textarea.valueLength === 0 && defaultAudit.recent && defaultAudit.recent.visible && defaultAudit.quickCount === 9 && defaultAudit.legacyTagCount === 0,
        '默认密度 3 条最近备注：速记页无横向/纵向溢出，textarea 112px 自适应起点，最近备注 3 条在面板内，快捷打开列表 9 条',
        JSON.stringify({ ok: defaultAudit.ok, over: defaultAudit.over, panelScrollHeight: defaultAudit.panelScrollHeight, panelClientHeight: defaultAudit.panelClientHeight, panelScrollWidth: defaultAudit.panelScrollWidth, panelClientWidth: defaultAudit.panelClientWidth, recentCount: defaultAudit.recentCount, recent: defaultAudit.recent, textarea: defaultAudit.textarea, noteBoxWithinPanel: defaultAudit.noteBoxWithinPanel, quickCount: defaultAudit.quickCount }));
      check(defaultAudit.textarea && defaultAudit.textarea.height >= 112 && defaultAudit.textarea.height <= 200, '默认 textarea 高度在 112–200px 范围内', JSON.stringify(defaultAudit.textarea));
    }

    const escClosed = await pressEscapeReal();
    await waitFor(async () => (await qstate()).panelOpen === false, 'Esc 收面板', 4000).catch(() => {});
    check(escClosed && (await qstate()).panelOpen === false, 'Esc 收起面板');
    const dbgClosed = qn.getDebugState();
    check(dbgClosed.panelOpen === false && dbgClosed.mode === 'closed' && ballWindow().isVisible() && dbgClosed.windowBounds.width === 108 && dbgClosed.windowBounds.height === 108 &&
      dbgClosed.panelWindowVisible === false && dbgClosed.panelShownOpen === false && dbgClosed.windowBounds.x === dbgClosed.layout.ballPos.x && dbgClosed.windowBounds.y === dbgClosed.layout.ballPos.y &&
      !Object.prototype.hasOwnProperty.call(dbgClosed, 'hovered'),
      'Esc 后面板窗口隐藏回关闭态，球窗口保持 108×108 原位、无 peek/hovered 状态且悬浮球可见', JSON.stringify({ mode: dbgClosed.mode, bounds: dbgClosed.windowBounds, panelVisible: dbgClosed.panelWindowVisible }));

    /* ---------- 真实鼠标点击球 toggle + 快捷打开 toggle 同一实例 ---------- */
    const mainVisibleBefore = win.isVisible();
    await clickBallReal(); // hover -> peek expands, then click ball
    await waitFor(async () => (await qstate()).panelOpen === true, '真实点击球打开面板', 5000).catch(() => {});
    let stBallOpen = await qstate();
    check(stBallOpen.panelOpen === true && qn.getDebugState().windowCount === 3, '真实鼠标点击球打开面板', JSON.stringify({ panelOpen: stBallOpen.panelOpen }));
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
      check(stBallOpen.panelOpen === true && qn.getDebugState().windowCount === 3 && (await grabDom()).panelCount === 1, '全局快捷键再次 toggle 打开同一面板（无新窗口/新面板）');
      check(mainVisibleBefore === win.isVisible() && win.isVisible() === true, '快捷键操作期间主窗口保持原可见状态', JSON.stringify({ mainVis: win.isVisible() }));
    }
    /* 球点击关闭（面板打开时点球仍 toggle 收起） */
    await clickBallReal();
    await waitFor(async () => (await qstate()).panelOpen === false, '点击球收起面板', 4000).catch(() => {});
    check((await qstate()).panelOpen === false, '面板打开时点击悬浮球收起面板');

    /* ---------- 面板外空白点击 / 拖动与位置记住 / 多显示器夹取 ---------- */
    await openPanelViaShortcut();
    {
      const blank = await pjs('(function(){ var p=document.getElementById("qn-panel").getBoundingClientRect(); var W=window.innerWidth,H=window.innerHeight; for(var y=1;y<H;y+=2){ for(var x=1;x<W;x+=2){ var inP=x>=p.left&&x<=p.right&&y>=p.top&&y<=p.bottom; if(!inP) return {x:x,y:y}; } } return null; })()');
      check(!!blank, '面板窗口内存在面板外透明空白点', JSON.stringify(blank));
      if (blank) {
        sendPanelInput({ type: 'mouseMove', x: blank.x, y: blank.y });
        sendPanelInput({ type: 'mouseDown', x: blank.x, y: blank.y, button: 'left', clickCount: 1 });
        sendPanelInput({ type: 'mouseUp', x: blank.x, y: blank.y, button: 'left', clickCount: 1 });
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
    const allDisplaysWa = displays;
    check(dbgClamp.windowBounds.x === savedClamp.x && dbgClamp.windowBounds.y === savedClamp.y &&
      allDisplaysWa.some(wa => dbgClamp.windowBounds.x >= wa.x - 1 && dbgClamp.windowBounds.y >= wa.y - 1 &&
        dbgClamp.windowBounds.x + dbgClamp.windowBounds.width <= wa.x + wa.width + 2 && dbgClamp.windowBounds.y + dbgClamp.windowBounds.height <= wa.y + wa.height + 2),
      '夹取后窗口仍位于某个显示器工作区内（多显示器时夹进离拖拽点最近的屏幕）', JSON.stringify({ bounds: dbgClamp.windowBounds, wa: primaryWa, displays }));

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
      const edgeLayout = core.computeLayout({ ballPos: { x: 1920 - 108 - 2, y: 100 }, mode: 'open', workAreas: virtualAreas, primaryWorkArea: primaryArea });
      const edgePv = edgeLayout.panelVisual;
      check(edgeLayout.side === 'left' && edgePv && edgeLayout.panelWindow && edgeLayout.ballWindow &&
        edgePv.x >= primaryArea.x + core.PANEL_SHADOW_PAD_X && edgePv.x + edgePv.w <= primaryArea.x + primaryArea.width - core.PANEL_SHADOW_PAD_X &&
        edgePv.y >= primaryArea.y + core.PANEL_SHADOW_PAD_TOP && edgePv.y + edgePv.h <= primaryArea.y + primaryArea.height - core.PANEL_SHADOW_PAD_BOTTOM &&
        edgeLayout.panelWindow.x === edgePv.x - core.PANEL_SHADOW_PAD_X && edgeLayout.panelWindow.y === edgePv.y - core.PANEL_SHADOW_PAD_TOP &&
        edgeLayout.panelWindow.width === edgePv.w + core.PANEL_SHADOW_PAD_X * 2 && edgeLayout.panelWindow.height === edgePv.h + core.PANEL_SHADOW_PAD_TOP + core.PANEL_SHADOW_PAD_BOTTOM &&
        edgeLayout.ballWindow.x === edgeLayout.ballPos.x && edgeLayout.ballWindow.y === edgeLayout.ballPos.y && edgeLayout.ballWindow.width === 108 && edgeLayout.ballWindow.height === 108,
        '多显示器 RC46：右侧贴边时面板向左展开，面板窗口=面板可视区+阴影留边、完整位于工作区内；球窗口独立 108×108 位于 ballPos',
        JSON.stringify({ side: edgeLayout.side, panelVisual: edgePv, panelWindow: edgeLayout.panelWindow, ballWindow: edgeLayout.ballWindow }));
      const leftEdgeLayout = core.computeLayout({ ballPos: { x: 2, y: 100 }, mode: 'open', workAreas: virtualAreas, primaryWorkArea: primaryArea });
      const leftPv = leftEdgeLayout.panelVisual;
      check(leftEdgeLayout.side === 'right' && leftPv && leftEdgeLayout.panelWindow && leftEdgeLayout.ballWindow &&
        leftPv.y >= primaryArea.y + core.PANEL_SHADOW_PAD_TOP && leftPv.y + leftPv.h <= primaryArea.y + primaryArea.height - core.PANEL_SHADOW_PAD_BOTTOM &&
        leftPv.x >= primaryArea.x && leftPv.x + leftPv.w <= primaryArea.x + primaryArea.width &&
        leftEdgeLayout.panelWindow.x === leftPv.x - core.PANEL_SHADOW_PAD_X && leftEdgeLayout.panelWindow.y === leftPv.y - core.PANEL_SHADOW_PAD_TOP &&
        leftEdgeLayout.ballWindow.x === leftEdgeLayout.ballPos.x && leftEdgeLayout.ballWindow.y === leftEdgeLayout.ballPos.y,
        '多显示器 RC46：左侧贴边时面板向右展开并垂直夹取在工作区内，面板窗口/球窗口各自独立定位',
        JSON.stringify({ side: leftEdgeLayout.side, panelVisual: leftPv, panelWindow: leftEdgeLayout.panelWindow, ballWindow: leftEdgeLayout.ballWindow }));

      /* RC36 阴影留边与贴球布局：球 60px + 四边 24px 阴影留边 = 108px；面板留边 X38 / 上24 / 下52，可视间距 18px（与球可视边） */
      check(core.BALL_VISUAL_SIZE === 60 && core.BALL_PAD === 24 && core.BALL_WINDOW_SIZE === 108 &&
        core.PANEL_SHADOW_PAD_X === 38 && core.PANEL_SHADOW_PAD_TOP === 24 && core.PANEL_SHADOW_PAD_BOTTOM === 52 && core.PANEL_GAP === 18,
        'RC36 几何常量：球 60px + 四边 24px 阴影留边 = 108px；面板留边 X38/上24/下52、球-面板可视间距 18px',
        JSON.stringify({ ballWin: core.BALL_WINDOW_SIZE, pad: core.BALL_PAD, px: core.PANEL_SHADOW_PAD_X, pt: core.PANEL_SHADOW_PAD_TOP, pb: core.PANEL_SHADOW_PAD_BOTTOM, gap: core.PANEL_GAP }));
      const waMid = [{ x: 0, y: 0, width: 1920, height: 1040 }];
      const closedMid = core.computeLayout({ ballPos: { x: 300, y: 200 }, mode: 'closed', workAreas: waMid, primaryWorkArea: waMid[0] });
      const midLayout = core.computeLayout({ ballPos: { x: 300, y: 200 }, mode: 'open', workAreas: waMid, primaryWorkArea: waMid[0] });
      const midBallVisualRight = midLayout.ball.left + core.BALL_PAD + core.BALL_VISUAL_SIZE;
      const midPv = midLayout.panelVisual, midPw = midLayout.panelWindow, midBw = midLayout.ballWindow;
      check(closedMid.ballWindow && closedMid.ballWindow.width === 108 && closedMid.ballWindow.height === 108 && closedMid.ballWindow.x === 300 && closedMid.ballWindow.y === 200 &&
        closedMid.panelWindow === null && closedMid.panel === null && closedMid.panelVisual === null &&
        closedMid.ball.left === 0 && closedMid.ball.top === 0 && closedMid.ball.width === 108 && closedMid.ball.height === 108 &&
        closedMid.window.width === 108 && closedMid.window.height === 108 && closedMid.window.x === 300 && closedMid.window.y === 200 &&
        midLayout.ball.left === 0 && midLayout.ball.top === 0 && midLayout.ball.width === 108 && midLayout.panel.width === 360 &&
        midLayout.panel.left === core.PANEL_SHADOW_PAD_X && midLayout.panel.top === core.PANEL_SHADOW_PAD_TOP &&
        midBw.x === 300 && midBw.y === 200 && midBw.width === 108 && midBw.height === 108 &&
        midPv.x - (300 + core.BALL_PAD + core.BALL_VISUAL_SIZE) === core.PANEL_GAP &&
        midPv.y === 200 + core.BALL_PAD &&
        midPw.x === midPv.x - core.PANEL_SHADOW_PAD_X && midPw.y === midPv.y - core.PANEL_SHADOW_PAD_TOP &&
        midPw.width === core.PANEL_W + core.PANEL_SHADOW_PAD_X * 2 && midPw.height === midLayout.panel.height + core.PANEL_SHADOW_PAD_TOP + core.PANEL_SHADOW_PAD_BOTTOM &&
        midLayout.window.width >= midPw.width && midLayout.window.height >= midPw.height &&
        midLayout.ballWindow.x === midLayout.ballPos.x && midLayout.ballWindow.y === midLayout.ballPos.y,
        'RC46 两窗口布局：关闭态仅球窗口 108×108（panelWindow/panel 为 null）；展开态球窗口仍在 ballWindow（不动），面板窗口=面板可视区（顶对齐球可视顶、与球可视边相距 18px）+ 阴影留边（X38/上24/下52），panel 为面板可视区在面板窗口内的局部矩形 (38,24,360,panelH)',
        JSON.stringify({ closed: { ballWindow: closedMid.ballWindow, panelWindow: closedMid.panelWindow, win: closedMid.window }, open: { ballWindow: midBw, panelWindow: midPw, panelVisual: midPv, ball: midLayout.ball, panel: midLayout.panel, union: midLayout.window }, midBallVisualRight }));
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
      check(dom.targetValue === '' && dom.placeholder === '先选择要写备注的工程…', '打开面板：未检测到当前打开工程时目标为空、不默认最近备注工程', JSON.stringify({ value: dom.targetValue, ph: dom.placeholder }));
      const rawBefore = readNotesFile(projA).raw;
      await setTextarea('未选工程不应保存');
      // 普通 Enter 仅换行，不保存、不弹错误（Enter 保存改为 Ctrl+Enter / 记下按钮）
      await pressEnterReal();
      const domNewline = await grabDom();
      check(domNewline.textareaValue === '未选工程不应保存\n' && domNewline.error === '' && readNotesFile(projA).raw === rawBefore && (await qstate()).panelOpen === true,
        '普通 Enter 在 textarea 内换行：不保存、不报错、不收起面板', JSON.stringify({ value: domNewline.textareaValue, err: domNewline.error, toast: domNewline.toast }));
      await pressCtrlEnterReal();
      await sleep(120);
      const dom2 = await grabDom();
      check(dom2.error === '请先选择要写备注的工程' && !dom2.errorHidden, '未选工程 Ctrl+Enter：不保存并提示「请先选择要写备注的工程」', dom2.error);
      check(dom2.textareaInvalid === true && dom2.targetInvalid === true && dom2.activeEl === 'qn-target', '未选工程提示：高亮速记框并聚焦目标下拉', JSON.stringify({ taInvalid: dom2.textareaInvalid, targetInvalid: dom2.targetInvalid, active: dom2.activeEl }));
      check(readNotesFile(projA).raw === rawBefore, '未选工程保存被拒未改动 .project_notes.json');
    }

    /* ---------- 选择目标：placeholder / 真实 Enter / Shift+Enter / IME / 空白 ---------- */
    const selMain = await selectTarget(A_MAIN_REL);
    check(selMain.ok === true, '目标下拉可选中主工程');
    {
      const dom = await grabDom();
      check(dom.errorHidden === true && dom.textareaInvalid === false && dom.placeholder === '给「主合成 · V05」写备注…', '选中目标后 placeholder 显示目标简化名并清除错误', JSON.stringify({ ph: dom.placeholder, err: dom.error }));
      const rawBefore = readNotesFile(projA).raw;
      // 使用真实键盘事件验证 Enter / Shift+Enter 换行不保存
      await clearTextarea();
      await typeTextReal('第一行');
      await pressEnterReal();
      let valNow = await getTextareaValue();
      check(valNow === '第一行\n' && readNotesFile(projA).raw === rawBefore && (await qstate()).panelOpen === true && (await grabDom()).error === '',
        '真实 Enter 在 textarea 内插入换行且不保存', JSON.stringify({ value: valNow }));
      await typeTextReal('第二行');
      await pressEnterReal({ shift: true });
      valNow = await getTextareaValue();
      check(valNow === '第一行\n第二行\n' && readNotesFile(projA).raw === rawBefore && (await qstate()).panelOpen === true,
        '真实 Shift+Enter 插入换行且不保存', JSON.stringify({ value: valNow }));
      // 实时字数统计随输入更新
      const domTyped = await grabDom();
      check(domTyped.countText === valNow.length + ' / 2000' && domTyped.textareaValue === valNow, '输入后字数统计实时更新为「N / 2000」', JSON.stringify({ count: domTyped.countText, len: valNow.length }));
      // IME 组合输入中 Enter / Space / Esc 均不误保存、不收起
      await setTextarea('输入法组合中');
      await qjs('(function(){ var t=document.getElementById("qn-note-input"); t.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"组合"})); t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:229,which:229,isComposing:true,bubbles:true,cancelable:true})); t.dispatchEvent(new KeyboardEvent("keydown",{key:" ",code:"Space",keyCode:229,which:229,isComposing:true,bubbles:true,cancelable:true})); t.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",code:"Escape",keyCode:229,which:229,isComposing:true,bubbles:true,cancelable:true})); return true; })()');
      await sleep(180);
      let domNow = await grabDom();
      check(domNow.textareaValue === '输入法组合中' && domNow.error === '' && readNotesFile(projA).raw === rawBefore && domNow.panelHidden === false,
        'IME 组合输入中按 Enter / Space / Esc 不保存、不收起面板', JSON.stringify({ value: domNow.textareaValue, err: domNow.error, panelHidden: domNow.panelHidden }));
      // compositionend 后 150ms 内紧接 Ctrl+Enter 不误保存
      await qjs('document.getElementById("qn-note-input").dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"组合"})); true');
      await pressCtrlEnterReal({ wait: 80 });
      domNow = await grabDom();
      check(domNow.textareaValue === '输入法组合中' && domNow.error === '' && readNotesFile(projA).raw === rawBefore && domNow.panelHidden === false,
        'compositionend 后紧接 Ctrl+Enter（150ms 守卫内）不误保存', JSON.stringify({ value: domNow.textareaValue, err: domNow.error, toast: domNow.toast }));
      await sleep(200);
      // 空白输入拒绝（Ctrl+Enter / 记下 均拒绝）
      await setTextarea('   ');
      await pressCtrlEnterReal();
      await sleep(140);
      domNow = await grabDom();
      check(domNow.error === '请输入备注内容' && readNotesFile(projA).raw === rawBefore, '空白输入 Ctrl+Enter 拒绝保存并提示', domNow.error);
      await clearTextarea();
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
      await ensurePanelOpen();
      const sigBefore = await mjs('window.__pst.notesSignature()');
      const oldItem = findNoteItem(projA, A_MAIN_REL).item;
      await setTextarea(appendedText);
      await pressCtrlEnterReal();
      await waitFor(async () => (await qjs('document.getElementById("qn-note-input").value')) === '', 'Ctrl+Enter 保存后清空输入框', 5000);
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「') === 0; }, '保存成功 toast', 3000).catch(() => {});
      const domAfter = await grabDom();
      const afterFile = findNoteItem(projA, A_MAIN_REL);
      const item = afterFile.item;
      details.savedMainNote = item;
      check(item && item.note === expectedMainNote, '速记追加写入：保留原多行备注并在末尾另起一行追加', JSON.stringify(item && item.note));
      check(item && item.note.indexOf('2026-') < 0 && item.note.indexOf('[') < 0 && item.note === expectedMainNote, '速记追加不带时间戳、不改原文本');
      check(item && item.star === 'main' && item.kind === 'AE', '保存备注保留原 star / kind 字段', JSON.stringify({ star: item && item.star, kind: item && item.kind }));
      check(item && !!item.noteUpdatedAt && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(item.noteUpdatedAt), '备注文本变化时写入秒级 noteUpdatedAt', item && item.noteUpdatedAt);
      check(afterFile.nf.bom === true, '写回保留 .project_notes.json BOM');
      check(domAfter.textareaValue === '' && domAfter.toast.indexOf('已保存到「主合成 · V05」') === 0, '保存成功清空输入并 toast「已保存到「简化显示名」」', JSON.stringify({ toast: domAfter.toast }));
      check(domAfter.recentRows.length === 3 && domAfter.recentRows[0].relPath === winRel(A_MAIN_REL) && domAfter.recentRows[0].summary === '第二行新增' &&
        domAfter.recentRows[0].displayName === '主合成 · V05' && domAfter.recentRows[0].markClass === 'mark-main' && domAfter.recentRows[0].softTitle === 'After Effects' &&
        domAfter.recentRows[0].title.indexOf('星河汽车_AE_主合成_V05_凯文.aep') === 0 && domAfter.recentRows[0].title.indexOf(expectedMainNote) > 0 &&
        domAfter.recentRows[0].time !== '12-17 09:00',
        '保存后最近备注刷新：该工程排第一、显示简化名、摘要取最后一行、title 含完整文件名与完整备注', JSON.stringify(domAfter.recentRows[0]));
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
      await ensurePanelOpen();
      const selC4d = await selectTarget(A_C4D_REL);
      check(selC4d.ok, '切换目标到 C4D 重点工程');
      const rawBefore = readNotesFile(projA).raw;
      const beforeItem = findNoteItem(projA, A_C4D_REL).item;
      await setTextarea('超'.repeat(2000));
      await pressCtrlEnterReal();
      await waitFor(async () => (await grabDom()).error.indexOf('2000') >= 0, '超限错误提示', 3000).catch(() => {});
      const dom = await grabDom();
      const afterItem = findNoteItem(projA, A_C4D_REL).item;
      check(dom.error === '该工程备注超过 2000 字上限，请到主窗口整理后再添加' && dom.errorHidden === false,
        '追加合并后超过 2000 字拒绝保存并提示「该工程备注超过 2000 字上限，请到主窗口整理后再添加」', dom.error);
      check(dom.textareaValue.length === 2000 && dom.textareaInvalid === true, '超限时保留用户输入并高亮速记框');
      check(readNotesFile(projA).raw === rawBefore && afterItem && afterItem.note === beforeItem.note, '超限拒绝时不写入 .project_notes.json');
      await setTextarea('');
    }

    /* ---------- 工程备忘.txt 同步失败：JSON 仍保存，IPC/界面明确提示；恢复后正常 ---------- */
    {
      await ensurePanelOpen();
      const memoPath = path.join(projA, '工程备忘.txt');
      const memoBackupPath = path.join(projA, '工程备忘.txt.bak-item16fix');
      let moved = false;
      try {
        if (fs.existsSync(memoPath)) {
          try { fs.rmSync(memoBackupPath, { recursive: true, force: true }); } catch (e) {}
          fs.renameSync(memoPath, memoBackupPath);
          moved = true;
        }
        // 用同名目录占住 工程备忘.txt，使原子 rename 必然失败（.project_notes.json 不受影响）
        fs.mkdirSync(memoPath, { recursive: true });
        fs.writeFileSync(path.join(memoPath, 'blocker.txt'), 'occupied\n', 'utf8');

        const selMain = await selectTarget(A_MAIN_REL);
        check(selMain.ok, '备忘同步失败测试：目标切回 A 主工程');

        const beforeIpc = findNoteItem(projA, A_MAIN_REL).item;
        const ipcNote = 'IPC 备忘同步失败仍保存备注';
        const ipcRes = await qjs('window.qnApi.saveNote(' + JSON.stringify({ projectPath: projA, relPath: winRel(A_MAIN_REL), note: ipcNote, kind: 'AE' }) + ')');
        const afterIpc = findNoteItem(projA, A_MAIN_REL).item;
        details.memoFailIpc = { res: ipcRes && { ok: ipcRes.ok, memoSyncOk: ipcRes.memoSyncOk, memoSyncError: ipcRes.memoSyncError, itemNote: ipcRes.item && ipcRes.item.note }, fileNote: afterIpc && afterIpc.note };
        check(!!ipcRes && ipcRes.ok === true && ipcRes.memoSyncOk === false && typeof ipcRes.memoSyncError === 'string' && ipcRes.memoSyncError.indexOf('工程备忘.txt 同步失败：') === 0 && ipcRes.memoSyncError.length > '工程备忘.txt 同步失败：'.length,
          'IPC：JSON 保存成功返回 ok=true，同时以 memoSyncOk=false / memoSyncError 区分 工程备忘.txt 同步失败（含原因）',
          JSON.stringify(ipcRes && { ok: ipcRes.ok, memoSyncOk: ipcRes.memoSyncOk, memoSyncError: ipcRes.memoSyncError, hasItem: !!ipcRes.item, hasState: !!ipcRes.state }));
        check(!!ipcRes && ipcRes.item && ipcRes.item.note === beforeIpc.note + '\n' + ipcNote && !!afterIpc && afterIpc.note === beforeIpc.note + '\n' + ipcNote && readNotesFile(projA).bom === true,
          '.project_notes.json 在 工程备忘.txt 同步失败时仍写入成功并保留原备注 / BOM', JSON.stringify({ fileNote: afterIpc && afterIpc.note, bom: readNotesFile(projA).bom }));
        check(!!ipcRes && ipcRes.state && ipcRes.state.panelOpen === true, 'IPC 返回保留 item / state 等原字段（向后兼容）');

        // UI 保存：输入回车后备注仍写入、输入框清空，但 toast 明确区分「备注已保存，但 工程备忘.txt 同步失败」
        const uiNote = '界面提示备忘同步失败';
        const beforeUi = findNoteItem(projA, A_MAIN_REL).item;
        await setTextarea(uiNote);
        await pressCtrlEnterReal();
        await waitFor(async () => (await grabDom()).toast.indexOf('备注已保存，但 工程备忘.txt 同步失败') >= 0, '界面出现工程备忘同步失败提示', 3000).catch(() => {});
        const domFail = await grabDom();
        const afterUi = findNoteItem(projA, A_MAIN_REL).item;
        const toastMetrics = await qjs('(function(){ var t=document.getElementById("qn-toast"); var p=document.getElementById("qn-panel"); var tr=t.getBoundingClientRect(); var pr=p.getBoundingClientRect(); var cs=getComputedStyle(t); return { text:t.textContent, toastErr:t.classList.contains("is-err"), hidden:t.hidden, whiteSpace:cs.whiteSpace, scrollWidth:t.scrollWidth, clientWidth:t.clientWidth, rect:{top:tr.top,bottom:tr.bottom,left:tr.left,right:tr.right}, panelRect:{top:pr.top,bottom:pr.bottom,left:pr.left,right:pr.right} }; })()');
        details.memoFailUi = { dom: { toast: domFail.toast, toastErr: domFail.toastErr, textareaValue: domFail.textareaValue, error: domFail.error }, toastMetrics, fileNote: afterUi && afterUi.note };
        check(domFail.toast.indexOf('备注已保存，但 工程备忘.txt 同步失败：') === 0 && domFail.toastErr === true && domFail.textareaValue === '' && domFail.error === '' && !!afterUi && afterUi.note === beforeUi.note + '\n' + uiNote,
          '界面保存：备注已写入并清空输入，toast 明确提示「备注已保存，但 工程备忘.txt 同步失败：原因」',
          JSON.stringify({ toast: domFail.toast, err: domFail.error, textarea: domFail.textareaValue, fileNote: afterUi && afterUi.note }));
        check(toastMetrics.text.indexOf('备注已保存，但 工程备忘.txt 同步失败：') === 0 && toastMetrics.whiteSpace !== 'nowrap' && toastMetrics.scrollWidth <= toastMetrics.clientWidth + 1 &&
          toastMetrics.rect.left >= toastMetrics.panelRect.left && toastMetrics.rect.right <= toastMetrics.panelRect.right && toastMetrics.rect.bottom <= toastMetrics.panelRect.bottom + 0.5 && toastMetrics.rect.top >= toastMetrics.panelRect.top,
          '同步失败提示在面板内完整可见（可换行、无省略裁切）', JSON.stringify(toastMetrics));
      } finally {
        try { fs.rmSync(memoPath, { recursive: true, force: true }); } catch (e) {}
        if (moved) { try { fs.renameSync(memoBackupPath, memoPath); } catch (e) {} }
      }

      // 恢复后：IPC 与界面都回到普通成功路径，不再报同步失败
      await sleep(140);
      const beforeRestore = findNoteItem(projA, A_MAIN_REL).item;
      const noteOk = '恢复后备忘同步正常';
      const ipcOk = await qjs('window.qnApi.saveNote(' + JSON.stringify({ projectPath: projA, relPath: winRel(A_MAIN_REL), note: noteOk, kind: 'AE' }) + ')');
      const afterRestore = findNoteItem(projA, A_MAIN_REL).item;
      const memoText = fs.existsSync(memoPath) ? fs.readFileSync(memoPath, 'utf8') : '';
      check(!!ipcOk && ipcOk.ok === true && ipcOk.memoSyncOk === true && ipcOk.memoSyncError === '' && !!afterRestore && afterRestore.note === beforeRestore.note + '\n' + noteOk && memoText.indexOf(noteOk) >= 0,
        '工程备忘.txt 恢复后同步成功：IPC memoSyncOk=true 且备忘文件包含新备注', JSON.stringify({ ok: ipcOk && ipcOk.ok, memoSyncOk: ipcOk && ipcOk.memoSyncOk, memoSyncError: ipcOk && ipcOk.memoSyncError, hasNote: memoText.indexOf(noteOk) >= 0 }));
      await selectTarget(A_MAIN_REL);
      const beforeUiOk = findNoteItem(projA, A_MAIN_REL).item;
      const uiOkNote = '恢复后界面保存正常';
      await setTextarea(uiOkNote);
      await pressCtrlEnterReal();
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「') === 0 && d.textareaValue === ''; }, '恢复后普通保存成功 toast', 3000).catch(() => {});
      const domOk = await grabDom();
      const afterUiOk = findNoteItem(projA, A_MAIN_REL).item;
      check(domOk.toast.indexOf('已保存到「主合成 · V05」') === 0 && domOk.toastErr === false && domOk.error === '' && !!afterUiOk && afterUiOk.note === beforeUiOk.note + '\n' + uiOkNote,
        '恢复后界面保存显示普通成功提示且不再报 工程备忘.txt 同步失败', JSON.stringify({ toast: domOk.toast, toastErr: domOk.toastErr, err: domOk.error }));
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
      check(dom.ballInactive === true && dom.ball.style === 'helper' && dom.ball.faceVisible === true &&
        dom.ball.faceOpacity === '0.34' && dom.ball.eyeVisible === true &&
        dom.ball.dotHidden === true && dom.ball.dotVisible === false && dom.ball.dotText === '' && dom.ball.charCount === 0 &&
        dom.projState.exists === true && dom.projState.visible === true && dom.projState.className.indexOf('is-off') >= 0 && dom.projState.title.indexOf('无激活') >= 0 &&
        dom.ball.title === '未激活项目 · 点击打开速记' && dom.ball.ariaLabel === '未激活项目，打开速记面板',
        '未激活时默认 helper 眼睛淡出（.34）、无未读徽标、面板工程栏状态点为 off，无旧「?」首字', JSON.stringify({ ball: dom.ball, projState: dom.projState }));
      check(dom.targetDisabled === true && dom.targetValue === '' && dom.placeholder === '先选择要写备注的工程…' && dom.homeDisabled === true, '未激活时目标下拉禁用、placeholder 提示、主页按钮禁用', JSON.stringify({ targetDisabled: dom.targetDisabled, ph: dom.placeholder }));
      const rawBefore = readNotesFile(projA).raw;
      await setTextarea('未激活不应保存');
      await pressCtrlEnterReal();
      await sleep(140);
      const dom2 = await grabDom();
      const stInactive = await qstate();
      check(dom2.error === '请先选择要写备注的工程' && dom2.textareaInvalid === true && dom2.activeEl === 'qn-switch-btn' && readNotesFile(projA).raw === rawBefore,
        '未激活 Ctrl+Enter 拒绝保存并引导到切换激活项目', JSON.stringify({ err: dom2.error, active: dom2.activeEl, panelHidden: dom2.panelHidden, errorHidden: dom2.errorHidden, taInvalid: dom2.textareaInvalid, rawSame: readNotesFile(projA).raw === rawBefore, statePanelOpen: stInactive.panelOpen, stateActive: stInactive.active && stInactive.active.id }));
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
      check(domAfter.projName === '星河汽车TVC' && domAfter.ballInactive === false && domAfter.ball.faceVisible === true &&
        domAfter.ball.faceOpacity === '1' && domAfter.ball.dotHidden === true && domAfter.ball.dotVisible === false &&
        domAfter.projState.visible === true && domAfter.projState.className.indexOf('is-ok') >= 0,
        '切回后头部/球面恢复激活项目显示（helper 眼睛恢复、未读徽标保持隐藏、面板工程栏状态点 is-ok）', JSON.stringify({ ball: domAfter.ball, projState: domAfter.projState }));
    }
    {
      // 项目里没有扫描到工程；切换激活项目（activeKey 变化）应把草稿留在原工程、清空输入框并重置默认目标
      await qjs('document.getElementById("qn-note-input") && (function(){ var t=document.getElementById("qn-note-input"); t.focus(); t.value="切项目应清空草稿"; t.dispatchEvent(new Event("input",{bubbles:true})); return true; })()');
      check((await getTextareaValue()) === '切项目应清空草稿', '切项目前已存在未保存草稿');
      await chooseActive(projC);
      await waitQState(s => s.active && s.active.id === 'P203', '切换到无工程项目 P203');
      await sleep(200);
      const dom = await grabDom();
      check(dom.textareaValue === '' && dom.countText === '0 / 2000', '切换激活项目（activeKey 变化）后输入框不带入原工程草稿并重置计数', JSON.stringify({ value: dom.textareaValue, count: dom.countText }));
      check(dom.targetDisabled === true && dom.targetOptions.length === 1 && dom.targetOptions[0].text === '当前项目还没有扫描到工程' && dom.placeholder === '当前项目还没有扫描到工程',
        '项目无工程：下拉禁用并提示当前项目还没有扫描到工程', JSON.stringify({ opts: dom.targetOptions, ph: dom.placeholder }));
      check(dom.recentRows.length === 0 && dom.quickRows.length === 0 && dom.recentEmptyText === '还没有工程备注，写一条吧' && dom.filters.map(f => f.count).join(',') === '0,0,0,0,0' && dom.tabs.openCount === 0,
        '无工程项目最近备注显示新空态、快捷打开 5 类筛选计数均为 0 且角标 0', JSON.stringify({ recent: dom.recentRows.length, quick: dom.quickRows.length, recentEmpty: dom.recentEmptyText, filters: dom.filters.map(f => f.count), count: dom.tabs.openCount }));
      {
        const domNoOpen = await switchTabReal('open');
        check(domNoOpen.openEmptyHidden === false && domNoOpen.openEmptyText === '当前项目还没有扫描到工程' && domNoOpen.quickRows.length === 0 && domNoOpen.filters.every(f => f.pressed === false || f.filter === 'all'),
          '无工程项目快捷打开页显示空态「当前项目还没有扫描到工程」', JSON.stringify({ empty: domNoOpen.openEmptyText, filter: domNoOpen.openFilter }));
        await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="test"]\').click(); true');
        await sleep(80);
        const domTestEmpty = await grabDom();
        check(domTestEmpty.openFilter === 'test' && domTestEmpty.openEmptyHidden === false && domTestEmpty.openEmptyText === '这个项目还没有测试工程' && domTestEmpty.quickRows.length === 0 && domTestEmpty.filters.filter(f => f.pressed && f.active).length === 1 && domTestEmpty.filters.find(f => f.filter === 'test').pressed === true,
          '筛选到 0 条时显示对应空态「这个项目还没有测试工程」且 aria-pressed 切换', JSON.stringify({ empty: domTestEmpty.openEmptyText, filters: domTestEmpty.filters }));
        await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="all"]\').click(); true');
        await sleep(60);
        await switchTabReal('note');
      }
      const rawBefore = readNotesFile(projC).raw;
      await setTextarea('无工程不应保存');
      await pressCtrlEnterReal();
      await sleep(140);
      const dom2 = await grabDom();
      check(dom2.error === '当前项目还没有扫描到工程' && readNotesFile(projC).raw === rawBefore, '无工程项目 Ctrl+Enter 拒绝保存并提示', dom2.error);
      const back = await chooseActive(projA);
      check(back.active && back.active.id === 'P201', '通过菜单切回 P201');
      await sleep(160);
    }

    /* ---------- 三端上报：命中当前工程 / 多宿主最近 / 文件删除回退 / TTL 过期 / 未受管 / 其他项目 ---------- */
    clearStatuses();
    await sleep(350);
    {
      // 清空状态后的未检测到态截图（速记页）
      await hideToastForShot();
      await sleep(60);
      const noneDom = await grabDom();
      check(noneDom.currentClass.indexOf('is-none') >= 0 && noneDom.currentText === '未检测到当前打开的工程' && noneDom.tabs.active === 'note',
        '清空上报后回到未检测到当前工程态', JSON.stringify({ cur: noneDom.currentText, tab: noneDom.tabs.active }));
      const noneShot = await capturePanelPng('quicknote-state-none.png');
      check(noneShot.bytes > 2000, '未检测到当前工程关键状态截图已保存', JSON.stringify(noneShot));
    }
    {
      // 写入 AE 状态指向 A 主工程
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      const st = await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', 'AE 上报命中当前激活项目', 6000);
      await sleep(240);
      const dom = await grabDom();
      details.currentActive = st.currentOpen;
      check(st.currentOpen.status === 'active' && st.currentOpen.fileName === '星河汽车_AE_主合成_V05_凯文.aep' && st.currentOpen.displayName === '主合成 · V05' && st.currentOpen.kind === 'AE' && st.currentOpen.engine === undefined, 'AE 上报命中当前激活项目主工程（带 displayName/kind）', JSON.stringify(st.currentOpen));
      check(dom.currentClass.indexOf('is-active') >= 0 && dom.currentMainText === '当前工程：主合成 · V05' && dom.currentMainTitle === relToFull(projA, A_MAIN_REL) && dom.currentPillText === 'AE 当前打开' && dom.currentText.indexOf('AE 当前打开') >= 0 && dom.currentText.indexOf('当前工程') === 0,
        '当前工程提示条（激活命中）：显示简化工程名 + AE 当前打开，title 保留完整文件名', JSON.stringify({ main: dom.currentMainText, title: dom.currentMainTitle, pill: dom.currentPillText }));
      check(dom.targetValue === winRel(A_MAIN_REL), '命中当前打开工程时默认选中该工程', dom.targetValue);
      check(dom.placeholder === '给「主合成 · V05」写备注…', '默认目标对应 placeholder 显示简化工程名', dom.placeholder);
      check(dom.targetOptions.some(o => o.value === winRel(A_MAIN_REL) && o.text === '主合成 · V05（主工程） · 当前打开'), '目标下拉命中项 = 简化显示名 +（主工程）+ · 当前打开', JSON.stringify(dom.targetOptions));
      check(dom.quickRows.some(q => q.relPath === winRel(A_MAIN_REL) && q.current === true && q.now === '打开中' && q.displayName === '主合成 · V05' && q.title === '星河汽车_AE_主合成_V05_凯文.aep · 当前打开') && dom.quickRows.filter(q => q.current).length === 1, '快捷打开页当前打开工程高亮「打开中」，title 带完整文件名 + 当前打开', JSON.stringify(dom.quickRows.filter(q => q.current)));
      check(dom.ball.style === 'helper' && dom.ball.faceVisible === true && dom.ball.dotHidden === true && dom.ball.dotVisible === false &&
        dom.projState.visible === true && dom.projState.className.indexOf('is-ok') >= 0 && dom.projState.title.indexOf('AE') >= 0 && dom.projState.title.indexOf('当前打开') >= 0,
        '有激活项目时球面保持 helper 眼睛（无未读徽标），面板工程栏状态点反映 AE 当前打开（上报后保持）', JSON.stringify({ ball: dom.ball, projState: dom.projState }));
      await hideToastForShot();
      await sleep(60);
      const activeShot = await capturePanelPng('quicknote-state-active.png');
      check(activeShot.bytes > 2000, '命中当前工程关键状态截图已保存', JSON.stringify(activeShot));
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
      check(stC4d.currentOpen.fileName === '星河汽车_CG_产品镜头_V03_凯文.c4d' && stC4d.currentOpen.displayName === '产品镜头 · V03', '多宿主：新的 C4D 上报覆盖 AE 为当前打开', JSON.stringify(stC4d.currentOpen));
      check(dom.currentMainText === '当前工程：产品镜头 · V03' && dom.currentPillText === 'C4D 当前打开', '当前工程提示条显示 C4D 简化名与 C4D 当前打开', JSON.stringify({ main: dom.currentMainText, pill: dom.currentPillText }));
      check(dom.targetValue === winRel(A_C4D_REL), '切换到 C4D 当前打开工程后默认目标随之切换', dom.targetValue);
      check(dom.quickRows.some(q => q.relPath === winRel(A_C4D_REL) && q.current && q.now === '打开中') && dom.quickRows.filter(q => q.current).length === 1, 'C4D 当前打开对应快捷打开行高亮');
      // 写入 Blender 更新 -> Blender 胜出
      await sleep(160);
      writeStatus('blender', relToFull(projA, A_BL_REL), Date.now());
      const stBl = await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'blender', 'Blender 成为最近活动', 5000);
      await sleep(220);
      dom = await grabDom();
      check(stBl.currentOpen.fileName === '星河汽车_BL_灯光_V02_凯文.blend' && stBl.currentOpen.displayName === '星河汽车_BL_灯光_V02_凯文' && dom.currentMainText === '当前工程：星河汽车_BL_灯光_V02_凯文' && dom.currentPillText === 'Blender 当前打开', '多宿主：Blender 上报显示 Blender 简化名与 Blender 当前打开', JSON.stringify({ main: dom.currentMainText, pill: dom.currentPillText }));
      check(dom.targetValue === winRel(A_BL_REL), 'Blender 当前打开成为默认目标', dom.targetValue);
      // 删除 Blender 状态文件 -> 回退 C4D
      removeStatus('blender');
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'c4d', '删除 Blender 状态回退 C4D', 5000);
      await sleep(200);
      dom = await grabDom();
      check(dom.currentMainText === '当前工程：产品镜头 · V03' && dom.targetValue === winRel(A_C4D_REL), '删除 Blender 状态文件后回退到仍在心跳的 C4D', dom.currentText);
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
      check(dbg.effectiveStatus && dbg.effectiveStatus.host === 'blender' && st.currentOpen.status === 'none' && st.focusedOpen && st.focusedOpen.status === 'outside' && st.focusedOpen.outside === true && st.focusedOpen.filePath === ghost && st.outsideSave && st.outsideSave.filePath === ghost && st.outsideSave.focused === true && st.outsideSave.message.indexOf('不在已登记项目内') >= 0,
        '已保存到已登记项目之外：legacy currentOpen 不命中任何受管项目，聚焦/outsideSave 显示项目外工程与提示', JSON.stringify({ eff: dbg.effectiveStatus, cur: st.currentOpen, fo: st.focusedOpen, outside: st.outsideSave }));
      await sleep(160);
      const dom = await grabDom();
      check(dom.currentClass.indexOf('is-outside') >= 0 && dom.currentMainText === '当前工程：ghost（项目外）' && dom.currentPillText === 'Blender 已保存' && dom.targetValue === '' &&
        dom.outside.visible === true && dom.outside.text.indexOf('已保存到') >= 0 && dom.outside.text.indexOf('ghost.aep') >= 0 && dom.outside.text.indexOf('不在已登记项目内') >= 0 && dom.outside.folderText === '打开所在文件夹' && dom.outside.registerText === '登记' &&
        dom.focusActs.visible === true && dom.focusActs.focusFolderDisabled === false && dom.focusActs.projectFolderDisabled === false,
        '项目外保存非阻塞提示：顶部显示项目外工程，提示条含路径与「打开所在文件夹 / 登记」，不默认锁定目标', JSON.stringify({ current: dom.currentText, target: dom.targetValue, outside: dom.outside, acts: dom.focusActs }));
      await hideToastForShot();
      await sleep(60);
      await capturePanelPng('quicknote-rc39-outside.png');
      const cfgOutsideBefore = JSON.stringify(ctx.readConfig());
      global.__pstQuicknoteLastOpened = null;
      await qjs('document.getElementById("qn-outside-folder").click(); true');
      await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outsideFolder', '项目外提示「打开所在文件夹」', 3000).catch(() => {});
      check(global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outsideFolder' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(outsideDir) && path.resolve(global.__pstQuicknoteLastOpened.filePath) === path.resolve(ghost) && path.resolve(global.__pstQuicknoteLastOpened.selectedPath) === path.resolve(ghost) && global.__pstQuicknoteLastOpened.via === 'showItemInFolder',
        '项目外提示「打开所在文件夹」调用 openOutsideFolder 在资源管理器中定位并选中该文件（不移动文件）', JSON.stringify(global.__pstQuicknoteLastOpened));
      await qjs('document.getElementById("qn-outside-register").click(); true');
      await sleep(140);
      const domReg = await grabDom();
      const cfgOutsideAfter = JSON.stringify(ctx.readConfig());
      check(domReg.toast.indexOf('登记') >= 0 && domReg.toast.indexOf('方案') >= 0 && cfgOutsideAfter === cfgOutsideBefore,
        '项目外提示「登记」仅非阻塞说明登记方案待确认，不改动 config/项目目录（不做半成品登记）', JSON.stringify({ toast: domReg.toast, cfgSame: cfgOutsideAfter === cfgOutsideBefore }));
      await hideToastForShot();
      // 删除 ghost 文件：状态应被 fileExists 过滤并回退到仍在有效期内的 AE
      fs.unlinkSync(ghost);
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '上报文件删除后回退上一有效宿主', 6000);
      await sleep(180);
      check((await qstate()).currentOpen.fileName === '星河汽车_AE_主合成_V05_凯文.aep', '上报文件被删除后回退到仍有效的 AE 上报');
    }

    /* 其他项目自动聚焦：多开/聚焦模型下默认跟随最近打开工程 B，内容切到 B；配置 active 仍 A；点「切换激活项目 →」才写 config */
    {
      clearStatuses();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '其他项目用例前置清空', 4000);
      const bMainFull = relToFull(projB, B_MAIN_REL);
      const bKeyRel = '04_CG三维工程/01_三维源工程/新岚科技_CG_产品渲染_V02_凯文.c4d';
      writeStatus('c4d', bMainFull, Date.now());
      const stOther = await waitQState(s => s.currentOpen && s.currentOpen.status === 'other' && s.focusedOpen && s.focusedOpen.status === 'open' && s.focusProject && s.focusProject.id === 'P202' && s.contentProject && s.contentProject.id === 'P202',
        '其他项目上报自动聚焦进入 B 内容', 6000);
      await sleep(280);
      const dom = await grabDom();
      const cfgBefore = ctx.readConfig();
      details.otherOpen = stOther.currentOpen;
      check(stOther.currentOpen.projectId === 'P202' && stOther.currentOpen.projectName === '新岚科技产品片' && stOther.active && stOther.active.id === 'P201' && stOther.focusMode === 'follow' && stOther.focusedOpen.host === 'c4d',
        '其他项目上报（follow）：legacy currentOpen 仍标 other/归属 B，配置 active 仍 P201，聚焦自动跟随最近打开 C4D B', JSON.stringify({ cur: stOther.currentOpen, mode: stOther.focusMode, fo: stOther.focusedOpen }));
      check(dom.projName === '新岚科技产品片' && dom.projId === 'P202' && dom.eyebrowText.indexOf('当前聚焦项目') >= 0 && dom.currentClass.indexOf('is-other') >= 0 && dom.currentMainText === '当前工程：主合成 · V03（新岚科技产品片）' && dom.currentPillText === 'C4D 当前打开' && dom.currentMainTitle === bMainFull,
        '其他项目自动聚焦 UI：头部/眉题显示聚焦项目 B，顶部当前工程为简化名 +（B 项目名）+ C4D 当前打开', JSON.stringify({ proj: dom.projName, eyebrow: dom.eyebrowText, main: dom.currentMainText, cls: dom.currentClass }));
      check(dom.currentSwitchText === '切换激活项目 →' && path.resolve(dom.currentSwitchProjectPath) === path.resolve(projB), '提示旁保留「切换激活项目 →」按钮（目标项目 B）', dom.currentSwitchText);
      check(path.resolve(cfgBefore.lastProjectPath) === path.resolve(projA) && cfgBefore.noActiveProject !== true, '未点击切换前 config.lastProjectPath 保持 A 不变', cfgBefore.lastProjectPath);
      check((await mjs('window.__pst.stateActive() && window.__pst.stateActive().id')) === 'P201', '未点击切换前主窗口激活项目仍为 P201');
      check(dom.targetValue === winRel(B_MAIN_REL) && dom.placeholder === '给「主合成 · V03」写备注…' && dom.quickRows.length === 2 && dom.quickRows[0].current === true && dom.recentRows.length === 2 && dom.recentRows[0].summary === 'B主工程备注' && dom.recentRows[1].summary === 'B重点渲染' && dom.filters.map(f => f.count).join(',') === '2,1,1,0,0' && dom.tabs.openCount === 2,
        '聚焦 B 后内容全部切换：默认目标 B 主工程、最近备注 2 条、快捷打开 2 条且 B 主工程高亮、筛选计数 B', JSON.stringify({ target: dom.targetValue, ph: dom.placeholder, recent: dom.recentRows.map(r => r.summary), quick: dom.quickRows.length, filters: dom.filters.map(f => f.count) }));
      const rawBeforeA = readNotesFile(projA).raw;
      const rawBeforeB = readNotesFile(projB).raw;
      await hideToastForShot();
      await sleep(60);
      const otherShot = await capturePanelPng('quicknote-state-other.png');
      check(otherShot.bytes > 2000, '自动聚焦其他项目关键状态截图已保存', JSON.stringify(otherShot));
      check(readNotesFile(projA).raw === rawBeforeA && readNotesFile(projB).raw === rawBeforeB, '自动聚焦仅切换速记内容上下文，不改写 A/B 备注文件');
      // 点击提示按钮才把配置激活项目切到 B
      await qjs('document.querySelector(".qn-cur-switch").click()');
      const stSwitched = await waitQState(s => s.active && s.active.id === 'P202' && s.currentOpen && s.currentOpen.status === 'active', '点击提示按钮切换配置激活项目到 B', 6000);
      await sleep(240);
      const dom2 = await grabDom();
      const cfgAfter = ctx.readConfig();
      check(path.resolve(cfgAfter.lastProjectPath) === path.resolve(projB) && cfgAfter.noActiveProject !== true, '点击「切换激活项目 →」写入 config.lastProjectPath=B', cfgAfter.lastProjectPath);
      check(dom2.projName === '新岚科技产品片' && dom2.projId === 'P202' && dom2.currentClass.indexOf('is-active') >= 0 && dom2.currentMainText === '当前工程：主合成 · V03' && dom2.currentPillText === 'C4D 当前打开' && dom2.eyebrowText.indexOf('当前聚焦项目') >= 0,
        '切换配置激活后：当前工程条变为绿色「当前工程：主合成 · V03」（C4D 当前打开）', JSON.stringify({ name: dom2.projName, cur: dom2.currentText, eyebrow: dom2.eyebrowText }));
      check(dom2.targetValue === winRel(B_MAIN_REL) && dom2.placeholder === '给「主合成 · V03」写备注…' && dom2.textareaValue === '', '切换配置激活项目后输入框为空，默认目标仍 B 主工程', JSON.stringify({ target: dom2.targetValue, draft: dom2.textareaValue }));
      check(dom2.recentRows.length === 2 && dom2.quickRows.length === 2 && dom2.tabs.openCount === 2 && dom2.filters.map(f => f.count).join(',') === '2,1,1,0,0',
        '切换配置激活项目后最近备注/快捷打开/筛选仍来自 B 项目', JSON.stringify({ recent: dom2.recentRows.map(r => r.displayName), quick: dom2.quickRows.length, counts: dom2.filters.map(f => f.count) }));
      let mainActiveSynced = false;
      try {
        await waitFor(async () => { mainActiveSynced = (await mjs('window.__pst.stateActive() && window.__pst.stateActive().id')) === 'P202'; return mainActiveSynced; }, '主窗口同步激活项目 B', 4000);
      } catch (e) {}
      check(mainActiveSynced, '速记面板切换激活项目后主窗口同步激活项目（app:activeChanged）');
      // B 项目筛选 0 条空态 + 详情草稿
      await switchTabReal('open');
      await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="test"]\').click(); true');
      await sleep(80);
      const bTestEmpty = await grabDom();
      check(bTestEmpty.openFilter === 'test' && bTestEmpty.openEmptyHidden === false && bTestEmpty.openEmptyText === '这个项目还没有测试工程' && bTestEmpty.quickRows.length === 0,
        'B 项目筛选「测试」0 条显示「这个项目还没有测试工程」', JSON.stringify({ empty: bTestEmpty.openEmptyText }));
      await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="key"]\').click(); true');
      await sleep(80);
      const bKeyRow = await clickRelRow(bKeyRel, '#qn-open-list .qn-q-row');
      await sleep(100);
      await setDetailInput('跨项目详情草稿');
      const domBeforeSwitch = await grabDom();
      check(!!bKeyRow && bKeyRow.ok && domBeforeSwitch.detail.open === true && domBeforeSwitch.detail.origin === 'open' && domBeforeSwitch.detail.inputValue === '跨项目详情草稿' && domBeforeSwitch.openFilter === 'key',
        '切换前处于 B 项目详情且筛选为重点、详情有未保存草稿', JSON.stringify({ detail: domBeforeSwitch.detail.open, filter: domBeforeSwitch.openFilter }));
      // 配置激活项目切回 A（C4D B 仍是最近打开 -> follow 继续聚焦 B）：详情/草稿/筛选保留
      const stBack = await chooseActive(projA);
      await sleep(240);
      const domBack = await grabDom();
      check(stBack.active && stBack.active.id === 'P201' && stBack.currentOpen && stBack.currentOpen.status === 'other' && stBack.focusProject && stBack.focusProject.id === 'P202' && stBack.contentProject && stBack.contentProject.id === 'P202',
        '配置激活项目切回 A：legacy currentOpen 回到 other，但 follow 仍聚焦最近打开 B，内容项目不跳', JSON.stringify({ active: stBack.active && stBack.active.id, cur: stBack.currentOpen, fp: stBack.focusProject && stBack.focusProject.id, cp: stBack.contentProject && stBack.contentProject.id }));
      check(domBack.projName === '新岚科技产品片' && domBack.projId === 'P202' && domBack.currentClass.indexOf('is-other') >= 0 && domBack.currentMainText === '当前工程：主合成 · V03（新岚科技产品片）' && domBack.detail.open === true && domBack.tabs.detailOpen === true && domBack.openFilter === 'key' && domBack.detail.inputValue === '跨项目详情草稿' && domBack.quickRows.length === 1,
        '聚焦 B 与配置 active 分离：切 active 回 A 不改变内容上下文，详情/草稿/筛选保留', JSON.stringify({ proj: domBack.projName, cls: domBack.currentClass, detail: domBack.detail.open, filter: domBack.openFilter, rows: domBack.quickRows.length }));
      // 写入更新的 AE A 主工程状态 -> follow 聚焦切换到 A：内容切回 A，退出详情、清空详情输入框并重置筛选
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      const stFocusA = await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'open' && s.focusedOpen.host === 'ae' && s.focusProject && s.focusProject.id === 'P201' && s.contentProject && s.contentProject.id === 'P201' && s.currentOpen && s.currentOpen.status === 'active',
        '更新 AE A 状态 -> follow 聚焦/内容切回 A', 6000);
      await sleep(280);
      const domA = await grabDom();
      check(stFocusA.focusMode === 'follow' && stFocusA.active && stFocusA.active.id === 'P201' && domA.projName === '星河汽车TVC' && domA.projId === 'P201' && domA.currentClass.indexOf('is-active') >= 0 && domA.currentMainText === '当前工程：主合成 · V05' && domA.currentPillText === 'AE 当前打开' && domA.targetValue === winRel(A_MAIN_REL) && domA.placeholder === '给「主合成 · V05」写备注…' && domA.quickRows.length === 9 && domA.recentRows.length === 3,
        'follow 聚焦从 B 切回 A：头部/备注/快捷打开/目标立即切换，顶部 C4D B 提示消失', JSON.stringify({ proj: domA.projName, main: domA.currentMainText, target: domA.targetValue, quick: domA.quickRows.length, recent: domA.recentRows.length }));
      check(domA.detail.open === false && domA.tabs.detailOpen === false && domA.detailViewVisible === false && domA.openFilter === 'all' && domA.detail.inputValue === '' && domA.detail.count === '0 / 2000' && domA.openEmptyHidden === true,
        '聚焦内容项目变化：退出已打开详情、清空详情输入框并重置筛选为「全部」', JSON.stringify({ detail: domA.detail, filter: domA.openFilter, rows: domA.quickRows.length }));
      removeStatus('c4d');
      await sleep(180);
      await switchTabReal('note');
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

    /* ---------- 未保存新工程：状态展示 / 悬浮球 / 速记待迁移 / 保存后迁移 / TTL ---------- */
    {
      clearStatuses();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '未保存用例前置：未检测到当前工程', 5000);
      const pendingPath = pendingNotesFilePath();
      check(!fs.existsSync(pendingPath), '未保存用例前置：userData 中尚无待迁移备注文件', pendingPath);
      const rawA0 = readNotesFile(projA).raw;
      const rawB0 = readNotesFile(projB).raw;
      const rawC0 = readNotesFile(projC).raw;
      const rawD0 = readNotesFile(projD).raw;
      await ensurePanelOpen();

      // 1) 未保存 AE 新工程归属当前激活项目
      writeUnsavedStatus('ae', { title: '未保存测试合成', projectPath: projA, projectName: '星河汽车TVC', docId: 'doc-unsaved-1' }, Date.now());
      const stU1 = await waitQState(s => s.currentOpen && s.currentOpen.status === 'unsaved' && s.currentOpen.host === 'ae', '未保存 AE 上报成为当前打开', 6000);
      await sleep(240);
      const domU1 = await grabDom();
      details.unsavedOpen = stU1.currentOpen;
      check(stU1.currentOpen.unsaved === true && stU1.currentOpen.docId === 'doc-unsaved-1' && stU1.currentOpen.title === '未保存测试合成' && stU1.currentOpen.projectId === 'P201' && stU1.currentOpen.projectStatus === 'active' && stU1.currentOpen.projectName === '星河汽车TVC' && stU1.currentOpen.filePath === '' && stU1.currentOpen.relPath === '',
        '未保存新工程：resolveCurrentOpen 返回 unsaved 身份并按 projectPath 归属当前激活项目', JSON.stringify(stU1.currentOpen));
      check(domU1.currentClass.indexOf('is-unsaved') >= 0 && domU1.currentMainText === '未保存新工程 · 未保存测试合成（星河汽车TVC）' && domU1.currentPillText === 'AE 未保存' && domU1.currentText.indexOf('AE 未保存') >= 0,
        '面板当前工程条显示未保存新工程标题/项目名/宿主（中文，无英文 unsaved）', JSON.stringify({ cls: domU1.currentClass, main: domU1.currentMainText, pill: domU1.currentPillText, text: domU1.currentText }));
      check(domU1.ballInactive === false && domU1.ball.dotHidden === true && domU1.ball.dotVisible === false && domU1.ball.dotText === '' &&
        domU1.projState.visible === true && domU1.projState.className.indexOf('is-warn') >= 0 && domU1.projState.title.indexOf('未保存新工程') >= 0 &&
        domU1.ballTitle === '未保存新工程：未保存测试合成（星河汽车TVC） · 点击打开速记' && domU1.ballAriaLabel === '未保存新工程 未保存测试合成（星河汽车TVC），打开速记面板',
        '悬浮球把未保存新工程作为当前项目显示（标题 + 项目名；无未读徽标，面板工程栏状态点 warn）', JSON.stringify({ title: domU1.ballTitle, aria: domU1.ballAriaLabel, ball: domU1.ball, projState: domU1.projState }));
      check(domU1.targetDisabled === true && domU1.targetOptions.length === 1 && domU1.targetOptions[0].text === '未保存新工程（保存后自动迁移到工程备注）' && domU1.placeholder === '给「未保存测试合成」写备注（保存工程后自动迁移）…' && domU1.inactiveHidden === true,
        '未保存新工程允许速记：目标下拉提示保存后自动迁移，placeholder 对应未保存标题', JSON.stringify({ targetDisabled: domU1.targetDisabled, opts: domU1.targetOptions, ph: domU1.placeholder }));
      const unsavedVisibleText = [domU1.currentText, domU1.currentMainText, domU1.currentPillText, domU1.placeholder, domU1.ballTitle, domU1.ballAriaLabel].join(' ');
      check(!/unsaved/i.test(unsavedVisibleText), '未保存新工程界面文案不含英文 unsaved', unsavedVisibleText);
      await setTextarea('未保存工程第一条备注');
      await pressCtrlEnterReal();
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「未保存新工程 · 未保存测试合成」') === 0 && d.textareaValue === ''; }, '未保存新工程速记保存 toast', 3000);
      await waitFor(() => fs.existsSync(pendingPath) && readPendingStore().items.length === 1, '待迁移备注写入 userData', 3000);
      const ps1 = readPendingStore();
      const p1 = ps1.items.find(it => it && it.docId === 'doc-unsaved-1');
      check(!!p1 && p1.host === 'ae' && p1.title === '未保存测试合成' && p1.projectPath === projA && p1.projectName === '星河汽车TVC' && p1.note === '未保存工程第一条备注' && !!p1.noteUpdatedAt,
        '未保存速记保存到桌面端 userData/pending_unsaved_notes.json（host+docId 记录，不写项目目录）', JSON.stringify(p1));
      check(path.resolve(path.dirname(pendingPath)) === path.resolve(String(process.env.PST_USER_DATA)) && readNotesFile(projA).raw === rawA0 && readNotesFile(projB).raw === rawB0 && readNotesFile(projC).raw === rawC0 && readNotesFile(projD).raw === rawD0,
        '待迁移备注只存 userData，未写入任何已扫描项目 .project_notes.json', path.dirname(pendingPath));
      await setTextarea('未保存工程第二条备注');
      await pressCtrlEnterReal();
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「未保存新工程 · 未保存测试合成」') === 0 && d.textareaValue === ''; }, '未保存新工程第二次速记保存 toast', 3000);
      const ps2 = readPendingStore();
      const p1b = ps2.items.find(it => it && it.docId === 'doc-unsaved-1');
      check(ps2.items.length === 1 && !!p1b && p1b.note === '未保存工程第一条备注\n未保存工程第二条备注',
        '同一未保存文档（同 host+docId）再次速记追加到同一条待迁移记录', JSON.stringify(ps2.items));
      check(readNotesFile(projA).raw === rawA0, '同 docId 追加后项目备注仍未被提前写入', 'projA notes changed');

      // 2) 另一未保存 C4D 新工程归属其他项目（projC）
      writeUnsavedStatus('c4d', { title: '另一个未保存C4D', projectPath: projC, projectName: '空项目', docId: 'doc-unsaved-2' }, Date.now() + 30);
      const stU2 = await waitQState(s => s.currentOpen && s.currentOpen.status === 'unsaved' && s.currentOpen.host === 'c4d', '未保存 C4D 上报成为当前打开', 6000);
      await sleep(240);
      const domU2 = await grabDom();
      check(stU2.currentOpen.projectId === 'P203' && stU2.currentOpen.projectStatus === 'other' && stU2.currentOpen.projectName === '空项目' && domU2.currentClass.indexOf('is-unsaved') >= 0 && domU2.currentClass.indexOf('is-other') >= 0 && domU2.currentMainText === '未保存新工程 · 另一个未保存C4D（空项目）' && domU2.currentPillText === 'C4D 未保存' && domU2.currentSwitchText === '切换激活项目 →' && path.resolve(domU2.currentSwitchProjectPath) === path.resolve(projC),
        '未保存新工程归属其他项目：提示所属项目并提供切换按钮，不自动改激活项目', JSON.stringify({ cur: stU2.currentOpen, cls: domU2.currentClass, switch: domU2.currentSwitchText }));
      check((await qstate()).active && (await qstate()).active.id === 'P201', '未保存其他项目上报不自动切换激活项目');
      await setTextarea('另一个未保存文档备注');
      await pressCtrlEnterReal();
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「未保存新工程 · 另一个未保存C4D」') === 0 && d.textareaValue === ''; }, '另一个未保存 C4D 速记保存 toast', 3000);
      const ps3 = readPendingStore();
      const p2 = ps3.items.find(it => it && it.docId === 'doc-unsaved-2');
      const p1c = ps3.items.find(it => it && it.docId === 'doc-unsaved-1');
      check(ps3.items.length === 2 && !!p2 && p2.host === 'c4d' && p2.note === '另一个未保存文档备注' && !!p1c && p1c.note === '未保存工程第一条备注\n未保存工程第二条备注',
        '不同未保存文档（不同 docId）各自保存待迁移记录，互不覆盖', JSON.stringify(ps3.items));

      // 3) 无 projectPath 的未保存 Blender 新工程仍展示/可速记
      writeUnsavedStatus('blender', { title: '无项目未保存', projectPath: '', projectName: '', docId: 'doc-unsaved-noproj' }, Date.now() + 60);
      const stU3 = await waitQState(s => s.currentOpen && s.currentOpen.status === 'unsaved' && s.currentOpen.host === 'blender', '无项目未保存 Blender 上报成为当前打开', 6000);
      await sleep(240);
      const domU3 = await grabDom();
      check(stU3.currentOpen.projectStatus === 'none' && stU3.currentOpen.projectId === '' && stU3.currentOpen.projectPath === '' && domU3.currentClass.indexOf('is-unsaved') >= 0 && domU3.currentMainText === '未保存新工程 · 无项目未保存' && domU3.currentPillText === 'Blender 未保存' && domU3.currentSwitchText === '' && domU3.ballTitle === '未保存新工程：无项目未保存 · 点击打开速记',
        '未保存新工程无 projectPath：仍显示标题/宿主并允许速记（不显示切换按钮/项目名）', JSON.stringify({ cur: stU3.currentOpen, main: domU3.currentMainText, ball: domU3.ballTitle }));
      await setTextarea('无项目待迁移备注');
      await pressCtrlEnterReal();
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「未保存新工程 · 无项目未保存」') === 0 && d.textareaValue === ''; }, '无项目未保存速记保存 toast', 3000);
      const ps4 = readPendingStore();
      const p3 = ps4.items.find(it => it && it.docId === 'doc-unsaved-noproj');
      check(ps4.items.length === 3 && !!p3 && p3.host === 'blender' && p3.projectPath === '' && p3.note === '无项目待迁移备注',
        '无 projectPath 未保存新工程待迁移备注按 host+docId 独立保存', JSON.stringify(ps4.items));
      check(readNotesFile(projC).raw === rawC0, '未保存速记阶段 projC 项目备注未被改动', 'projC notes changed');

      // 4) 保存后迁移：同 host+docId+filePath 到达，追加合并并保留已有备注/星标
      const migAeRel = '03_AE合成工程/01_主工程文件/空白客户_AE_新工程_V01_凯文.aep';
      const migC4dRel = '04_CG三维工程/01_三维源工程/空白客户_CG_新工程_V01_凯文.c4d';
      const migBlRel = '04_CG三维工程/01_三维源工程/空白客户_BL_新工程_V01_凯文.blend';
      for (const rel of [migAeRel, migC4dRel, migBlRel]) {
        const full = relToFull(projC, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, 'fixture migrated new project ' + rel + '\n', 'utf8');
      }
      const cSeed = readNotesFile(projC);
      const cSeedObj = JSON.parse(JSON.stringify(cSeed.obj));
      cSeedObj.items.push({ relPath: winRel(migAeRel), kind: 'AE', star: 'key', note: '已有工程备注', updatedAt: '2026-12-10 09:00', noteUpdatedAt: '2026-12-10 09:00' });
      fs.writeFileSync(path.join(projC, '.project_notes.json'), (cSeed.bom ? '\uFEFF' : '') + JSON.stringify(cSeedObj, null, 2) + '\n', 'utf8');
      clearStatuses();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '迁移前清空上报状态', 5000);
      writeSavedStatusWithDoc('ae', relToFull(projC, migAeRel), { docId: 'doc-unsaved-1', title: '未保存测试合成', projectPath: projA, projectName: '星河汽车TVC' }, Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'other' && s.currentOpen.host === 'ae' && s.currentOpen.projectId === 'P203', '已保存状态携带同 docId 到达', 6000);
      await waitFor(() => {
        const it = findNoteItem(projC, migAeRel).item;
        return !!it && it.note === '已有工程备注\n未保存工程第一条备注\n未保存工程第二条备注';
      }, '待迁移备注并入项目工程备注', 5000);
      const migAeItem = findNoteItem(projC, migAeRel).item;
      const psAfterAe = readPendingStore();
      const memoC = fs.existsSync(path.join(projC, '工程备忘.txt')) ? fs.readFileSync(path.join(projC, '工程备忘.txt'), 'utf8') : '';
      check(!!migAeItem && migAeItem.note === '已有工程备注\n未保存工程第一条备注\n未保存工程第二条备注' && migAeItem.star === 'key' && migAeItem.kind === 'AE' && migAeItem.noteUpdatedAt !== '2026-12-10 09:00',
        '保存后同 docId 迁移：追加合并到目标工程备注，保留已有备注与星标并刷新 noteUpdatedAt', JSON.stringify(migAeItem));
      check(!psAfterAe.items.some(it => it && it.docId === 'doc-unsaved-1') && psAfterAe.items.length === 2 && memoC.indexOf('未保存工程第一条备注') >= 0 && memoC.indexOf('未保存工程第二条备注') >= 0,
        '迁移成功后清除该 docId 待迁移记录并同步工程备忘.txt，其他待迁移记录保留', JSON.stringify({ pending: psAfterAe.items.map(it => it.docId), memoHas: memoC.indexOf('未保存工程第二条备注') >= 0 }));
      check(readNotesFile(projA).raw === rawA0 && readNotesFile(projB).raw === rawB0 && readNotesFile(projD).raw === rawD0, '迁移只写入归属项目 projC，不影响 projA/projB/projD 备注', 'other project notes changed');

      // 5) docId 不匹配不猜测迁移；旧插件无 docId 状态不迁移
      const cBeforeMismatch = readNotesFile(projC).raw;
      writeSavedStatusWithDoc('c4d', relToFull(projC, migC4dRel), { docId: 'doc-not-matching' }, Date.now() + 30);
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'other' && s.currentOpen.host === 'c4d' && s.currentOpen.projectId === 'P203', 'docId 不匹配的已保存状态到达', 6000);
      await sleep(420);
      const psMismatch = readPendingStore();
      check(readNotesFile(projC).raw === cBeforeMismatch && psMismatch.items.some(it => it && it.docId === 'doc-unsaved-2' && it.note === '另一个未保存文档备注') && psMismatch.items.some(it => it && it.docId === 'doc-unsaved-noproj'),
        '保存状态 docId 不匹配：不猜测迁移，待迁移记录与项目备注保持不变', JSON.stringify(psMismatch.items.map(it => it && it.docId)));
      writeStatus('blender', relToFull(projC, migBlRel), Date.now() + 60);
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'other' && s.currentOpen.host === 'blender' && s.currentOpen.projectId === 'P203', '旧插件无 docId 已保存状态到达', 6000);
      await sleep(420);
      const psLegacy = readPendingStore();
      check(readNotesFile(projC).raw === cBeforeMismatch && psLegacy.items.some(it => it && it.docId === 'doc-unsaved-noproj' && it.note === '无项目待迁移备注'),
        '旧插件已保存状态无 docId：不迁移未保存待迁移记录（保持兼容）', JSON.stringify(psLegacy.items.map(it => it && it.docId)));

      // 6) 正确 docId 到达后分别迁移 C4D / 无项目 Blender 记录
      clearStatuses();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '迁移 C4D 前清空上报状态', 5000);
      writeSavedStatusWithDoc('c4d', relToFull(projC, migC4dRel), { docId: 'doc-unsaved-2', title: '另一个未保存C4D', projectPath: projC, projectName: '空项目' }, Date.now());
      await waitFor(() => { const it = findNoteItem(projC, migC4dRel).item; return !!it && it.note === '另一个未保存文档备注'; }, 'C4D 未保存备注迁移到目标工程', 5000);
      const migC4dItem = findNoteItem(projC, migC4dRel).item;
      const psAfterC4d = readPendingStore();
      check(!!migC4dItem && migC4dItem.kind === 'C4D' && migC4dItem.note === '另一个未保存文档备注' && migC4dItem.star === '' && psAfterC4d.items.length === 1 && psAfterC4d.items[0].docId === 'doc-unsaved-noproj',
        '同 docId 的 C4D 已保存状态到达：迁移到对应工程并清除该条待迁移记录', JSON.stringify({ item: migC4dItem, pending: psAfterC4d.items.map(it => it.docId) }));
      clearStatuses();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '迁移 Blender 前清空上报状态', 5000);
      writeSavedStatusWithDoc('blender', relToFull(projC, migBlRel), { docId: 'doc-unsaved-noproj', title: '无项目未保存' }, Date.now());
      await waitFor(() => { const it = findNoteItem(projC, migBlRel).item; return !!it && it.note === '无项目待迁移备注'; }, '无项目未保存备注迁移到保存后的目标工程', 5000);
      const migBlItem = findNoteItem(projC, migBlRel).item;
      const psAfterBl = readPendingStore();
      check(!!migBlItem && migBlItem.kind === 'BL' && migBlItem.note === '无项目待迁移备注' && psAfterBl.items.length === 0,
        '无 projectPath 未保存文档保存后按 host+docId 迁移到对应工程并清空待迁移记录', JSON.stringify({ item: migBlItem, pending: psAfterBl.items }));
      check(fs.readdirSync(projC).every(n => !/pending/i.test(n)), '项目目录内不存在任何 pending 待迁移备注文件（仅 userData 存放）', JSON.stringify(fs.readdirSync(projC)));

      // 7) 心跳只刷新时间戳不触发重扫（watcher 签名去重），未保存身份字段变化才触发
      const unitDir = path.join(dir, 'status-watcher-unit');
      fs.mkdirSync(unitDir, { recursive: true });
      const watcherMod = require('./open-engineering-status');
      const unitCore = require('./quicknote-core');
      let unitNow = 1790000000000;
      const unitEvents = [];
      const unitWatcher = watcherMod.createEngineeringStatusWatcher({
        dir: unitDir,
        now: () => unitNow,
        ttlMs: 8000,
        pollMs: 100000,
        fileExists: () => false,
        onChange: (eff) => { unitEvents.push(eff ? { status: eff.unsaved ? 'unsaved' : 'saved', host: eff.host, docId: eff.docId || '', title: eff.title || '', projectPath: eff.projectPath || '' } : null); }
      });
      try {
        const unitFile = path.join(unitDir, 'current_engineering_ae.json');
        const writeUnit = (obj) => fs.writeFileSync(unitFile, JSON.stringify(obj, null, 2) + '\n', 'utf8');
        writeUnit({ host: 'ae', filePath: '', unsaved: true, title: '单元未保存', projectPath: projA, projectName: '星河汽车TVC', docId: 'unit-doc-1', updatedAtMs: unitNow, updatedAt: new Date(unitNow).toISOString() });
        const eff0 = unitWatcher.scan();
        check(!!eff0 && eff0.unsaved === true && eff0.host === 'ae' && eff0.docId === 'unit-doc-1' && eff0.title === '单元未保存' && unitEvents.length === 1,
          '状态监听：unsaved 状态无需文件存在即被接受（fileExists=false）并触发一次变更', JSON.stringify({ eff: eff0, events: unitEvents.length }));
        unitNow += 1500;
        writeUnit({ host: 'ae', filePath: '', unsaved: true, title: '单元未保存', projectPath: projA, projectName: '星河汽车TVC', docId: 'unit-doc-1', updatedAtMs: unitNow, updatedAt: new Date(unitNow).toISOString() });
        const eff1 = unitWatcher.scan();
        check(!!eff1 && eff1.unsaved === true && eff1.updatedAtMs === unitNow && unitEvents.length === 1,
          '状态监听：未保存心跳仅更新时间戳不触发重扫（onChange 次数不变）', JSON.stringify({ events: unitEvents.length, updatedAtMs: eff1 && eff1.updatedAtMs }));
        unitNow += 100;
        writeUnit({ host: 'ae', filePath: '', unsaved: true, title: '单元改名', projectPath: projA, projectName: '星河汽车TVC', docId: 'unit-doc-1', updatedAtMs: unitNow, updatedAt: new Date(unitNow).toISOString() });
        unitWatcher.scan();
        unitNow += 100;
        writeUnit({ host: 'ae', filePath: '', unsaved: true, title: '单元改名', projectPath: projB, projectName: '新岚科技产品片', docId: 'unit-doc-1', updatedAtMs: unitNow, updatedAt: new Date(unitNow).toISOString() });
        unitWatcher.scan();
        unitNow += 100;
        writeUnit({ host: 'ae', filePath: '', unsaved: true, title: '单元改名', projectPath: projB, projectName: '新岚科技产品片', docId: 'unit-doc-2', updatedAtMs: unitNow, updatedAt: new Date(unitNow).toISOString() });
        unitWatcher.scan();
        check(unitEvents.length === 4 && unitEvents[1].title === '单元改名' && path.resolve(unitEvents[2].projectPath) === path.resolve(projB) && unitEvents[3].docId === 'unit-doc-2',
          '状态监听：未保存身份（title/projectPath/docId）变化分别触发变更', JSON.stringify(unitEvents));
        unitNow += 9000;
        const effExpired = unitWatcher.scan();
        check(!effExpired && unitEvents.length === 5 && unitEvents[4] === null,
          '状态监听：未保存状态心跳停止超过 TTL 后过期（有效状态为空）', JSON.stringify({ eff: effExpired, events: unitEvents }));
        const parsedCore = unitCore.parseStatusRaw(JSON.stringify({ host: 'c4d', filePath: '', unsaved: true, title: '核心解析', projectPath: projA, docId: 'core-doc', updatedAtMs: unitNow }), 'c4d');
        const pickedCore = unitCore.pickEffectiveStatus([parsedCore], { nowMs: unitNow, ttlMs: 8000, fileExists: () => false });
        check(!!parsedCore && parsedCore.unsaved === true && !!pickedCore && pickedCore.unsaved === true && pickedCore.docId === 'core-doc' && pickedCore.title === '核心解析',
          'quicknote-core：parseStatusRaw/pickEffectiveStatus 接受 unsaved 且不要求 filePath 存在', JSON.stringify({ parsed: parsedCore, picked: pickedCore }));
      } finally {
        try { unitWatcher.close(); } catch (e) {}
        try { fs.rmSync(unitDir, { recursive: true, force: true }); } catch (e) {}
      }

      // 7b) P1-1 / P2-1：新协议心跳稳定性、同宿主多实例聚合、旧固定名镜像去重/旧插件兼容、TTL 清理实例文件
      {
        const multiDir = path.join(dir, 'status-watcher-multi');
        fs.mkdirSync(multiDir, { recursive: true });
        let mNow = 1791000000000;
        const mkDoc = (host, docId, filePath, activeAtMs, updatedAtMs, active) => ({
          host, docId, filePath, unsaved: false, title: path.basename(filePath), projectPath: '', projectName: '',
          active: !!active, activeAtMs, updatedAtMs
        });
        const mkObj = (host, inst, docs, activeDocId) => {
          const act = docs.find(d => d.docId === activeDocId) || docs[0];
          return {
            host, instanceId: inst, filePath: act.filePath, unsaved: false, docId: act.docId,
            activeDocId: act.docId, activeAtMs: act.activeAtMs, updatedAt: new Date(act.updatedAtMs).toISOString(),
            updatedAtMs: act.updatedAtMs, docs
          };
        };
        const writeMulti = (name, obj) => fs.writeFileSync(path.join(multiDir, name), JSON.stringify(obj, null, 2) + '\n', 'utf8');
        const ae1 = () => [mkDoc('ae', 'm-ae1', 'C:\\p\\m1.aep', mNow - 5000, mNow, true)];
        const ae2 = () => [mkDoc('ae', 'm-ae2', 'C:\\p\\m2.aep', mNow - 3000, mNow, true)];
        const c4dOldTs = mNow - 6000;
        const c4dOld = { host: 'c4d', filePath: 'C:\\p\\m.c4d', unsaved: false, updatedAtMs: c4dOldTs, updatedAt: new Date(c4dOldTs).toISOString() };
        writeMulti('current_engineering_ae.inst1.json', mkObj('ae', 'inst1', ae1(), 'm-ae1'));
        writeMulti('current_engineering_ae.inst2.json', mkObj('ae', 'inst2', ae2(), 'm-ae2'));
        // 新插件兼容镜像带 instanceId：同一实例文件优先，跳过镜像避免重复；旧固定名无 instanceId 仍读取
        writeMulti('current_engineering_ae.json', mkObj('ae', 'inst2', ae2(), 'm-ae2'));
        writeMulti('current_engineering_c4d.json', c4dOld);
        const mEvents = [];
        const mw = watcherMod.createEngineeringStatusWatcher({
          dir: multiDir, now: () => mNow, ttlMs: 10000, pollMs: 100000, fileExists: () => true,
          onChange: (eff) => { mEvents.push(eff ? eff.host : null); }
        });
        try {
          mw.start();
          let mDocs = mw.getOpenDocs();
          let mEntries = mw.getEntries();
          const mPicked = unitCore.pickFocusedDoc(mDocs, {});
          check(mEntries.length === 3 && mDocs.length === 3 && mPicked && mPicked.docId === 'm-ae2' && mEvents.length === 1 &&
            mDocs.some(d => d.docId === 'm-ae1') && mDocs.some(d => d.docId === 'm-ae2') && mDocs.some(d => d.host === 'c4d'),
            'P2-1 状态监听：同宿主两实例文件 + 旧固定名旧插件文件聚合为 3 文档；带 instanceId 的新镜像不重复；按 activeAtMs 选中 ae2',
            JSON.stringify({ entries: mEntries.length, docs: mDocs.map(d => d.docId || d.host), picked: mPicked && mPicked.docId, events: mEvents.length }));
          const pinnedKey = unitCore.openDocKey(mDocs.find(d => d.docId === 'm-ae1'));
          const eventsAfterInitial = mEvents.length;
          const ae1ActiveAtFixed = mNow - 5000;
          const ae2ActiveAtFixed = mNow - 3000;
          for (let i = 0; i < 5; i++) {
            mNow += 500;
            // 两实例交替心跳：只改 updatedAtMs，activeAtMs 固定不变
            if (i % 2 === 0) {
              writeMulti('current_engineering_ae.inst1.json', mkObj('ae', 'inst1',
                [mkDoc('ae', 'm-ae1', 'C:\\p\\m1.aep', ae1ActiveAtFixed, mNow, true)], 'm-ae1'));
            } else {
              const beatDocs = [mkDoc('ae', 'm-ae2', 'C:\\p\\m2.aep', ae2ActiveAtFixed, mNow, true)];
              writeMulti('current_engineering_ae.inst2.json', mkObj('ae', 'inst2', beatDocs, 'm-ae2'));
            }
            mw.scan();
            const pinPick = unitCore.pickFocusedDoc(mw.getOpenDocs(), { pinnedDocKey: pinnedKey });
            if (!pinPick || pinPick.docId !== 'm-ae1') throw new Error('pinned doc lost during heartbeat: ' + (pinPick && pinPick.docId));
          }
          mDocs = mw.getOpenDocs();
          const focusedBeat = unitCore.pickFocusedDoc(mDocs, {});
          check(mEvents.length === eventsAfterInitial && mDocs.length === 3 && focusedBeat && focusedBeat.docId === 'm-ae2' &&
            mNow - (mDocs.find(d => d.docId === 'm-ae1').activeAtMs) > 5000,
            'P1-1 状态监听：两宿主/两实例交替心跳 only updatedAtMs 增加，onChange 不触发、聚焦稳定、固定匹配仍有效',
            JSON.stringify({ events: mEvents.length, focused: focusedBeat && focusedBeat.docId, docs: mDocs.map(d => d.docId) }));
          // 真实切换活动文档（inst2 新增活动文档 m-ae3）
          mNow += 1000;
          const switchDocs = [
            mkDoc('ae', 'm-ae2', 'C:\\p\\m2.aep', mNow - 2500, mNow - 10, false),
            mkDoc('ae', 'm-ae3', 'C:\\p\\m3.aep', mNow, mNow, true)
          ];
          writeMulti('current_engineering_ae.inst2.json', mkObj('ae', 'inst2', switchDocs, 'm-ae3'));
          const eventsBeforeSwitch = mEvents.length;
          mw.scan();
          mDocs = mw.getOpenDocs();
          const focusedSwitch = unitCore.pickFocusedDoc(mDocs, {});
          check(mEvents.length === eventsBeforeSwitch + 1 && mDocs.length === 4 && focusedSwitch && focusedSwitch.docId === 'm-ae3',
            'P1-1 状态监听：活动文档真正切换（activeAtMs 更新 + active 标记变化）触发一次 onChange 并聚焦新文档',
            JSON.stringify({ events: mEvents.length, docs: mDocs.map(d => d.docId), focused: focusedSwitch && focusedSwitch.docId }));
          // 关闭 inst1：只删除其自身实例文件
          fs.unlinkSync(path.join(multiDir, 'current_engineering_ae.inst1.json'));
          const eventsBeforeClose = mEvents.length;
          mw.scan();
          mDocs = mw.getOpenDocs();
          check(mDocs.length === 3 && !mDocs.some(d => d.docId === 'm-ae1') && mEvents.length === eventsBeforeClose + 1,
            'P2-1 状态监听：关闭一个实例只移除该实例文档，同宿主其它实例文档保留',
            JSON.stringify({ docs: mDocs.map(d => d.docId), events: mEvents.length }));
          // TTL 过期：失效实例文件被清理；旧固定名旧插件文件不擅自删除
          mNow += 30000;
          const staleInstance = path.join(multiDir, 'current_engineering_ae.inst2.json');
          const legacyFixed = path.join(multiDir, 'current_engineering_c4d.json');
          mw.scan();
          check(!fs.existsSync(staleInstance) && fs.existsSync(legacyFixed) && mw.getOpenDocs().length === 0,
            'P2-1 状态监听：TTL 过期自动清理失效实例文件，旧固定名遗留文件不误删（仅 TTL 过滤）',
            JSON.stringify({ staleGone: !fs.existsSync(staleInstance), legacyKept: fs.existsSync(legacyFixed), docs: mw.getOpenDocs().length }));
        } finally {
          try { mw.close(); } catch (e) {}
          try { fs.rmSync(multiDir, { recursive: true, force: true }); } catch (e) {}
        }
      }

      // 7c) RC41 补充2：状态 TTL 按宿主区分（AE 180s / C4D/Blender 60s）；过期旧固定名文件忽略但保留；过期实例不遮蔽有效镜像
      {
        const ttlDir = path.join(dir, 'status-watcher-rc41-ttl');
        fs.mkdirSync(ttlDir, { recursive: true });
        let rNow = 1792000000000;
        const ttlEvents = [];
        const w = watcherMod.createEngineeringStatusWatcher({
          dir: ttlDir, env: {}, now: () => rNow, pollMs: 100000, fileExists: () => true,
          onChange: (eff) => { ttlEvents.push(eff ? eff.host : null); }
        });
        try {
          check(unitCore.STATUS_TTL_MS === 180000 && unitCore.STATUS_TTL_BY_HOST.ae === 180000 &&
            unitCore.STATUS_TTL_BY_HOST.c4d === 60000 && unitCore.STATUS_TTL_BY_HOST.blender === 60000 &&
            w.getTtlMsForHost('ae') === 180000 && w.getTtlMsForHost('c4d') === 60000 && w.getTtlMsForHost('blender') === 60000,
            'RC41 状态 TTL 按宿主区分：AE 180s / C4D、Blender 60s（约 3 次心跳）',
            JSON.stringify({ core: unitCore.STATUS_TTL_BY_HOST, w: { ae: w.getTtlMsForHost('ae'), c4d: w.getTtlMsForHost('c4d'), bl: w.getTtlMsForHost('blender') } }));
          const legacyAe = path.join(ttlDir, 'current_engineering_ae.json');
          const writeTtlFile = (name, obj) => fs.writeFileSync(path.join(ttlDir, name), JSON.stringify(obj) + '\n', 'utf8');
          // 过期旧固定名 AE 状态（>180s）：完全忽略，但文件保留在盘上
          writeTtlFile('current_engineering_ae.json', { host: 'ae', filePath: 'C:\\p\\stale.aep', unsaved: false, updatedAtMs: rNow - 200000 });
          w.scan();
          check(w.getEffective() === null && w.getOpenDocs().length === 0 && fs.existsSync(legacyAe),
            'RC41 过期旧固定名 AE 状态文件被 TTL 完全忽略且文件保留（不误删）',
            JSON.stringify({ eff: w.getEffective(), docs: w.getOpenDocs().length, kept: fs.existsSync(legacyAe) }));
          // AE TTL 180s 内（100s 前）仍有效
          writeTtlFile('current_engineering_ae.json', { host: 'ae', filePath: 'C:\\p\\valid.aep', unsaved: false, updatedAtMs: rNow - 100000 });
          w.scan();
          check(!!w.getEffective() && w.getEffective().host === 'ae' && w.getEffective().filePath === 'C:\\p\\valid.aep',
            'RC41 AE 旧固定名状态 100s（<180s TTL）仍有效', JSON.stringify(w.getEffective()));
          // C4D TTL 60s：70s 前过期、30s 前有效
          fs.unlinkSync(legacyAe);
          writeTtlFile('current_engineering_c4d.json', { host: 'c4d', filePath: 'C:\\p\\stale.c4d', unsaved: false, updatedAtMs: rNow - 70000 });
          w.scan();
          check(w.getEffective() === null && w.getOpenDocs().length === 0,
            'RC41 过期旧固定名 C4D 状态（70s > 60s TTL）被忽略', JSON.stringify({ eff: w.getEffective(), docs: w.getOpenDocs().length }));
          writeTtlFile('current_engineering_c4d.json', { host: 'c4d', filePath: 'C:\\p\\fresh.c4d', unsaved: false, updatedAtMs: rNow - 30000 });
          w.scan();
          check(!!w.getEffective() && w.getEffective().host === 'c4d' && w.getEffective().filePath === 'C:\\p\\fresh.c4d',
            'RC41 C4D 旧固定名状态 30s（<60s TTL）仍有效', JSON.stringify(w.getEffective()));
          fs.unlinkSync(path.join(ttlDir, 'current_engineering_c4d.json'));

          // 过期实例文件不能遮蔽仍有效的新固定名镜像（旧 dedup 会按 instanceId 跳过镜像）
          const staleInst = path.join(ttlDir, 'current_engineering_ae.instOld.json');
          writeTtlFile('current_engineering_ae.instOld.json', { host: 'ae', instanceId: 'instOld', filePath: 'C:\\p\\old-instance.aep', unsaved: false, updatedAtMs: rNow - 200000 });
          writeTtlFile('current_engineering_ae.json', { host: 'ae', instanceId: 'instOld', filePath: 'C:\\p\\fresh-mirror.aep', unsaved: false, updatedAtMs: rNow });
          w.scan();
          check(!!w.getEffective() && w.getEffective().filePath === 'C:\\p\\fresh-mirror.aep' &&
            w.getOpenDocs().length === 1 && w.getOpenDocs()[0].filePath === 'C:\\p\\fresh-mirror.aep' &&
            !fs.existsSync(staleInst) && fs.existsSync(legacyAe),
            'RC41 过期实例文件不遮蔽同 instanceId 的有效固定名镜像，且过期实例文件被清理',
            JSON.stringify({ eff: w.getEffective() && w.getEffective().filePath, docs: w.getOpenDocs().map(d => d.filePath), instGone: !fs.existsSync(staleInst), mirrorKept: fs.existsSync(legacyAe) }));
          fs.unlinkSync(legacyAe);

          // 实例文件过期清理按宿主 TTL：C4D 70s 前清理；AE 70s 前仍有效保留
          const c4dInst = path.join(ttlDir, 'current_engineering_c4d.instC.json');
          const aeInst = path.join(ttlDir, 'current_engineering_ae.instAe.json');
          writeTtlFile('current_engineering_c4d.instC.json', { host: 'c4d', instanceId: 'instC', filePath: 'C:\\p\\c4d-inst.c4d', unsaved: false, updatedAtMs: rNow - 70000 });
          writeTtlFile('current_engineering_ae.instAe.json', { host: 'ae', instanceId: 'instAe', filePath: 'C:\\p\\ae-inst.aep', unsaved: false, updatedAtMs: rNow - 70000 });
          w.scan();
          const aeInstKeptDocs = w.getOpenDocs();
          check(!fs.existsSync(c4dInst) && fs.existsSync(aeInst) && !!w.getEffective() && w.getEffective().host === 'ae' &&
            aeInstKeptDocs.some(d => d.host === 'ae' && d.filePath === 'C:\\p\\ae-inst.aep') && w.getEffective().filePath === 'C:\\p\\ae-inst.aep',
            'RC41 实例文件过期清理按宿主 TTL：C4D 70s 清理，AE 70s（<180s）仍保留有效',
            JSON.stringify({ c4dGone: !fs.existsSync(c4dInst), aeKept: fs.existsSync(aeInst), eff: w.getEffective() && w.getEffective().filePath, docs: aeInstKeptDocs.map(d => d.filePath) }));
          // 推进到 AE 也超过 180s：AE 实例文件清理
          rNow += 110000 + 1000;
          w.scan();
          check(!fs.existsSync(aeInst) && w.getEffective() === null && w.getOpenDocs().length === 0,
            'RC41 AE 实例文件超过 180s TTL 后清理且状态失效', JSON.stringify({ aeGone: !fs.existsSync(aeInst), eff: w.getEffective() }));
        } finally {
          try { w.close(); } catch (e) {}
          try { fs.rmSync(ttlDir, { recursive: true, force: true }); } catch (e) {}
        }
        const overrideW = watcherMod.createEngineeringStatusWatcher({ dir: ttlDir, ttlMs: 8000, pollMs: 100000, fileExists: () => true });
        check(overrideW.getTtlMsForHost('ae') === 8000 && overrideW.getTtlMsForHost('c4d') === 8000 && overrideW.getTtlMsForHost('blender') === 8000,
          'RC41 显式 ttlMs 覆盖仍对全部宿主生效（测试/环境变量兼容）');
        try { overrideW.close(); } catch (e) {}
      }

      // 8) 未保存状态心跳停止超过 TTL 回退（不回退陈旧 unsaved；有其它有效宿主则回退该宿主）
      clearStatuses();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '未保存 TTL 前清空状态', 5000);
      writeStatus('c4d', relToFull(projA, A_C4D_REL), Date.now());
      writeUnsavedStatus('ae', { title: '过期未保存AE', projectPath: projA, projectName: '星河汽车TVC', docId: 'doc-stale-unsaved' }, Date.now() - 12000);
      const stFallback = await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'c4d', '过期未保存状态被过滤并回退其他有效宿主', 6000);
      await sleep(200);
      check(stFallback.currentOpen.host === 'c4d' && stFallback.currentOpen.unsaved === false && stFallback.currentOpen.fileName === '星河汽车_CG_产品镜头_V03_凯文.c4d',
        '超过 TTL 的陈旧未保存状态不参与当前打开判断，回退仍在心跳的已保存宿主', JSON.stringify(stFallback.currentOpen));
      clearStatuses();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '真实 TTL 测试前清空状态', 5000);
      writeUnsavedStatus('ae', { title: '心跳停止未保存', projectPath: projA, projectName: '星河汽车TVC', docId: 'doc-ttl-unsaved' }, Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'unsaved' && s.currentOpen.host === 'ae', '真实 TTL：未保存 AE 当前打开', 5000);
      const ttlU0 = Date.now();
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'none', '未保存心跳停止 TTL 后回退未检测到', 13000);
      const ttlUElapsed = Date.now() - ttlU0;
      details.unsavedTtlExpiryMs = ttlUElapsed;
      await sleep(200);
      const domTtl = await grabDom();
      check(ttlUElapsed >= 6500 && domTtl.currentClass.indexOf('is-none') >= 0 && domTtl.currentText === '未检测到当前打开的工程' && domTtl.ballInactive === false && domTtl.ballTitle === '当前激活：星河汽车TVC · 点击打开速记',
        '未保存新工程心跳停止 TTL 过期后回到未检测到（不残留陈旧 unsaved，悬浮球回退激活项目）', JSON.stringify({ elapsed: ttlUElapsed, cur: domTtl.currentText, ball: domTtl.ballTitle }));
      clearStatuses();
      await sleep(250);
      check(readNotesFile(projA).raw === rawA0 && readNotesFile(projB).raw === rawB0 && readNotesFile(projD).raw === rawD0,
        '未保存新工程全流程结束：projA/projB/projD 备注保持不变', 'notes changed');
    }

    /* ---------- 最近备注：已删除/不存在/目录条目排除；实际存在的工程文件正常出现 ---------- */
    {
      await ensurePanelOpen();
      const nf = readNotesFile(projA);
      const backupRaw = nf.raw;
      const missingRel = '03_AE合成工程/02_工程素材/已删除工程_AE_旧备注_V01_凯文.aep';
      const dirRel = '03_AE合成工程/02_工程素材';
      const realRel = '99_临时校验/存在工程_AE_校验_V01_凯文.aep';
      const realFull = path.join(projA, '99_临时校验', '存在工程_AE_校验_V01_凯文.aep');
      const addObj = JSON.parse(JSON.stringify(nf.obj));
      // 临时条目用相对当前时间的未来时间戳，确保排在前面保存的 A 主工程（noteUpdatedAt=本次运行时间）之前，
      // 不随运行日期变成过去时间导致排序断言失效。
      const baseFutureMs = Date.now() + 60000;
      const fmtSecLocal = (ms) => {
        const d = new Date(ms);
        const p2 = (n) => (n < 10 ? '0' : '') + n;
        return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
      };
      const missingTs = fmtSecLocal(baseFutureMs + 60000);
      const dirTs = fmtSecLocal(baseFutureMs + 30000);
      const realTs = fmtSecLocal(baseFutureMs);
      addObj.items.push({
        relPath: winRel(missingRel), kind: 'AE', star: '',
        note: '已删除工程旧备注不应出现', updatedAt: missingTs, noteUpdatedAt: missingTs
      });
      addObj.items.push({
        relPath: winRel(dirRel), kind: 'AE', star: '',
        note: '目录不是工程文件不应出现', updatedAt: dirTs, noteUpdatedAt: dirTs
      });
      addObj.items.push({
        relPath: realRel, kind: 'AE', star: '',
        note: '真实存在工程备注应出现', updatedAt: realTs, noteUpdatedAt: realTs
      });
      fs.mkdirSync(path.dirname(realFull), { recursive: true });
      fs.writeFileSync(realFull, 'fixture real temp\n', 'utf8');
      fs.writeFileSync(path.join(projA, '.project_notes.json'), (nf.bom ? '\uFEFF' : '') + JSON.stringify(addObj, null, 2) + '\n', 'utf8');
      try {
        await chooseActive(projB);
        await chooseActive(projA);
        await waitFor(async () => (await qstate()).active && (await qstate()).active.id === 'P201', '切回 A 刷新存在性过滤');
        await sleep(280);
        const dom = await grabDom();
        const missingShown = dom.recentRows.some(r => sameRel(r.relPath, missingRel));
        const dirShown = dom.recentRows.some(r => sameRel(r.relPath, dirRel));
        details.recentExistence = { rows: dom.recentRows.map(r => ({ rel: r.relPath, summary: r.summary, displayName: r.displayName, markClass: r.markClass, softTitle: r.softTitle })) };
        check(!missingShown && !dirShown, '最近备注排除不存在 / 已删除 / 目录 relPath 条目', JSON.stringify(details.recentExistence));
        check(dom.recentRows.length === 3 && dom.recentRows[0].relPath === winRel(realRel) && dom.recentRows[0].summary === '真实存在工程备注应出现' &&
          dom.recentRows[0].displayName === '校验 · V01' && dom.recentRows[0].markClass === 'mark-none' && dom.recentRows[0].markTitle === '普通工程' && dom.recentRows[0].softTitle === 'After Effects' &&
          dom.recentRows[0].title.indexOf('存在工程_AE_校验_V01_凯文.aep') === 0 && dom.recentRows[0].title.indexOf('真实存在工程备注应出现') > 0 &&
          dom.recentRows[0].hasLegacyTag === false && dom.recentRows[1].relPath === winRel(A_MAIN_REL) && dom.recentRows[2].relPath === winRel(A_C4D_REL),
          '实际存在的工程文件（含 forward slash relPath）按 noteUpdatedAt 倒序进入最近备注，简化名/图标/排序/去重不变', JSON.stringify(details.recentExistence));

        // 删除该真实文件后再刷新：该条也必须被排除并回落到原 3 条
        fs.unlinkSync(realFull);
        await chooseActive(projB);
        await chooseActive(projA);
        await waitFor(async () => (await qstate()).active && (await qstate()).active.id === 'P201', '删除临时工程后切回 A 刷新');
        await sleep(280);
        const domDel = await grabDom();
        details.recentExistenceAfterDelete = { rows: domDel.recentRows.map(r => ({ rel: r.relPath, summary: r.summary })) };
        check(!domDel.recentRows.some(r => sameRel(r.relPath, realRel) || sameRel(r.relPath, missingRel) || sameRel(r.relPath, dirRel)) &&
          domDel.recentRows.length === 3 && domDel.recentRows[0].relPath === winRel(A_MAIN_REL) && domDel.recentRows[1].relPath === winRel(A_C4D_REL) && domDel.recentRows[2].relPath === winRel(A_ALT_REL),
          '工程文件删除后旧备注不再进入最近备注，原 3 条顺序恢复', JSON.stringify(details.recentExistenceAfterDelete));
      } finally {
        try { fs.unlinkSync(realFull); } catch (e) {}
        try { fs.rmdirSync(path.dirname(realFull)); } catch (e) {}
        fs.writeFileSync(path.join(projA, '.project_notes.json'), backupRaw, 'utf8');
      }
      await chooseActive(projB);
      await chooseActive(projA);
      await waitFor(async () => (await qstate()).active && (await qstate()).active.id === 'P201', '恢复备注后切回 A');
      await sleep(280);
      const restoredRows = (await grabDom()).recentRows;
      check(restoredRows.length === 3 && restoredRows[0].relPath === winRel(A_MAIN_REL) && restoredRows[1].relPath === winRel(A_C4D_REL) && restoredRows[2].relPath === winRel(A_ALT_REL),
        '清理临时存在性测试数据后最近备注恢复', JSON.stringify(restoredRows.map(r => r.relPath)));
    }

    /* ---------- 最近备注：只改星标不改变排序（noteUpdatedAt 生效）；同一工程只占 1 条 ---------- */
    {
      await ensurePanelOpen();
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
      details.starOnly = { altOld, altNew, beforeRows: beforeRows.map(r => ({ rel: r.relPath, time: r.time })), afterRows: afterRows.map(r => ({ rel: r.relPath, time: r.time, markClass: r.markClass, markTitle: r.markTitle })) };
      check(afterRows.length === 3 && afterRows[0].relPath === winRel(A_MAIN_REL) && afterRows[1].relPath === winRel(A_C4D_REL) && afterRows[2].relPath === winRel(A_ALT_REL),
        '只改星标后最近备注排序不变（旧备注不会被顶到最前）', JSON.stringify(afterRows.map(r => r.relPath)));
      check(afterRows[2].markClass === 'mark-main' && afterRows[2].markTitle === '主工程' && afterRows[2].hasLegacyTag === false && afterRows[2].time === beforeRows[2].time && afterRows[2].summary === '备选合成',
        '改主工程标记后行内 SVG 标记图标更新为实心星（无旧胶囊），备注时间/摘要不变', JSON.stringify(afterRows[2]));
      check(altNew && altNew.star === 'main' && altNew.noteUpdatedAt === '2026-12-15 11:00' && altNew.updatedAt !== altOld.updatedAt,
        '星标变化刷新 updatedAt 但保留旧 noteUpdatedAt（旧数据回填）', JSON.stringify({ updatedAt: altNew && altNew.updatedAt, noteUpdatedAt: altNew && altNew.noteUpdatedAt, oldUpdatedAt: altOld.updatedAt }));
      const domChips = await grabDom();
      check(domChips.quickRows.length === 9 && domChips.quickRows.some(q => q.relPath === winRel(A_ALT_REL) && q.markClass === 'mark-main' && q.markTitle === '主工程' && q.softTitle === 'After Effects' && q.title === q.fileName && q.hasLegacyTag === false) &&
        domChips.filters.map(f => f.count).join(',') === '9,2,3,1,3',
        '改为主工程后快捷打开页该行标记图标同步变主工程（整表仍 9 条不分组），筛选计数 主工程 2 / 普通 3', JSON.stringify({ counts: domChips.filters.map(f => f.count), row: domChips.quickRows.find(q => q.relPath === winRel(A_ALT_REL)) }));
    }
    {
      await ensurePanelOpen();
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

    /* ---------- 快捷打开页：全部工程 / 筛选固定行 / mtime 排序 / 标记与软件图标 / 面板内详情与四动作 ---------- */
    await sleep(120);
    {
      await ensurePanelOpen();
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '快捷打开测试前恢复当前打开 A 主工程', 5000);
      await sleep(220);
      if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
      const noteBeforeOpen = await grabDom();
      check(noteBeforeOpen.tabs.active === 'note' && noteBeforeOpen.noteBoxVisible === true && noteBeforeOpen.footerVisible === false && noteBeforeOpen.pathRowVisible === false &&
        noteBeforeOpen.recentRows.length === 3 && noteBeforeOpen.legacyTagCount === 0,
        '速记页显示速记框与最近备注新卡片，不显示项目目录/底栏，无旧标签胶囊', JSON.stringify({ tab: noteBeforeOpen.tabs.active, noteBox: noteBeforeOpen.noteBoxVisible, footer: noteBeforeOpen.footerVisible, pathRow: noteBeforeOpen.pathRowVisible }));
      let dom = await switchTabReal('open');
      check(dom.activeTab === 'open' && dom.tabs.openSelected === true && dom.tabs.noteSelected === false && dom.openPanelHidden === false && dom.notePanelHidden === true && dom.tabs.openCount === 9,
        '点击「快捷打开」页签切换面板，角标显示全部工程总数 9', JSON.stringify(dom.tabs));
      check(dom.noteBoxVisible === false && dom.footerVisible === true && dom.pathRowVisible === true && dom.pathText === projA && dom.openFolderDisabled === false && dom.copyPathDisabled === false,
        '快捷打开页：速记框隐藏，项目目录行与固定底栏可见且可用', JSON.stringify({ noteBox: dom.noteBoxVisible, footer: dom.footerVisible, pathRow: dom.pathRowVisible, pathText: dom.pathText }));
      check(dom.filters.length === 5 && dom.filters.map(f => f.count).join(',') === '9,2,3,1,3' && dom.filters.filter(f => f.pressed && f.active).length === 1 && dom.filters[0].pressed && dom.openFilter === 'all',
        '筛选行计数随星标更新（全部 9 / 主工程 2 / 重点 3 / 测试 1 / 普通 3），默认「全部」', JSON.stringify(dom.filters));
      const rows = dom.quickRows;
      check(rows.length === 9 && JSON.stringify(rows.map(r => r.relPath)) === JSON.stringify(A_QUICK_ORDER.map(winRel)) &&
        rows.filter(r => r.current).length === 1 && rows[0].relPath === winRel(A_MAIN_REL) && rows[0].current === true && rows[0].now === '打开中' &&
        rows.every(r => r.sub.indexOf('修改于 ') === 0 && r.sub.indexOf('—') < 0 && r.softTitle && !r.softEmpty && r.hasLegacyTag === false && r.legacyTag !== 'x'),
        '快捷打开页列全部 9 条（按 mtime 倒序不分组），当前打开行高亮「打开中」，第二行显示修改时间', JSON.stringify(rows.map(r => ({ rel: r.relPath, sub: r.sub, cur: r.current, now: r.now }))));
      const openAudit = await auditLayout('open_main');
      check(openAudit.ok && openAudit.activeTab === 'open' && openAudit.panelNoVerticalOverflow && openAudit.panelNoHorizontalOverflow &&
        openAudit.footerVisible && openAudit.footerWithinPanel && openAudit.footerInViewport && openAudit.footerBottomLeInnerHeight &&
        openAudit.openScrollWithinPanel && openAudit.openScrollAboveFooter && openAudit.openScrollNoHorizontalOverflow &&
        openAudit.qName && openAudit.qName.textOverflow === 'ellipsis' && openAudit.qSub && openAudit.qSub.textOverflow === 'ellipsis' && openAudit.pathEllipsis && openAudit.pathEllipsis.textOverflow === 'ellipsis' &&
        openAudit.filters.visible && openAudit.filters.withinPanel && openAudit.filters.aboveOpenScroll && openAudit.filters.noHorizontalOverflow &&
        openAudit.filters.allButtonsWithinRow && openAudit.filters.sortVisible && openAudit.filters.sortWithinRow && openAudit.filters.sortText === '修改时间 ↓' &&
        openAudit.legacyTagCount === 0 && openAudit.quickCount === 9,
        '快捷打开页布局：筛选行固定在列表上方（5 按钮 + 修改时间 ↓ 在 360 宽内不溢出/不横滚），固定底栏在视口内，列表独立滚动且名称/副标题/路径单行省略',
        JSON.stringify({ over: openAudit.over, panelScrollHeight: openAudit.panelScrollHeight, panelClientHeight: openAudit.panelClientHeight, footerRect: openAudit.footerRect, innerH: openAudit.innerH, openScroll: openAudit.openScroll, openScrollAboveFooter: openAudit.openScrollAboveFooter, filters: openAudit.filters, qName: openAudit.qName, qSub: openAudit.qSub, pathEllipsis: openAudit.pathEllipsis }));
      // 列表内部滚动 / 目录区跟随内部滚动，筛选行与底栏保持固定
      const scrollProof = await qjs('(function(){ var s=document.getElementById("qn-open-scroll"); var f=document.getElementById("qn-open-filters").getBoundingClientRect(); var foot=document.getElementById("qn-foot").getBoundingClientRect(); var before={fTop:Math.round(f.top),fBottom:Math.round(f.bottom),footTop:Math.round(foot.top),footBottom:Math.round(foot.bottom)}; s.scrollTop = s.scrollHeight; var after={fTop:Math.round(f.top),fBottom:Math.round(f.bottom),footTop:Math.round(foot.top),footBottom:Math.round(foot.bottom),scrollTop:Math.round(s.scrollTop),maxScroll:Math.max(0,s.scrollHeight-s.clientHeight)}; s.scrollTop = 0; return {before:before,after:after}; })()');
      check(scrollProof.after.maxScroll > 0 && scrollProof.after.scrollTop === scrollProof.after.maxScroll &&
        scrollProof.before.fTop === scrollProof.after.fTop && scrollProof.before.fBottom === scrollProof.after.fBottom &&
        scrollProof.before.footTop === scrollProof.after.footTop && scrollProof.before.footBottom === scrollProof.after.footBottom,
        '快捷打开页滚动：筛选行与底栏固定不动，仅列表/目录区在内部滚动', JSON.stringify(scrollProof));
      // 5 类筛选交互与 aria-pressed
      async function clickFilter(f) {
        await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="' + f + '"]\').click(); true');
        await sleep(90);
        return await grabDom();
      }
      let fKey = await clickFilter('key');
      check(fKey.openFilter === 'key' && fKey.filters.find(x => x.filter === 'key').pressed === true && fKey.filters.find(x => x.filter === 'key').active === true &&
        fKey.filters.filter(x => x.pressed).length === 1 &&
        fKey.quickRows.length === 3 && JSON.stringify(fKey.quickRows.map(r => r.relPath)) === JSON.stringify([A_C4D_REL, A_BL_REL, A_NONSTD_REL].map(winRel)) &&
        fKey.quickRows.every(r => r.markClass === 'mark-key' && r.markTitle === '重点') &&
        fKey.quickRows.map(r => r.softTitle).join(',') === 'Cinema 4D,Blender,Cinema 4D',
        '筛选「重点」：只显示 3 条重点工程（保持 mtime 倒序），选中强调态/aria-pressed 正确，标记为 ⚑、软件图标对应',
        JSON.stringify({ filter: fKey.openFilter, filters: fKey.filters, rows: fKey.quickRows.map(r => ({ rel: r.relPath, mark: r.markClass, soft: r.softTitle })) }));
      let fTest = await clickFilter('test');
      check(fTest.openFilter === 'test' && fTest.filters.find(x => x.filter === 'test').pressed === true && fTest.filters.filter(x => x.pressed).length === 1 &&
        fTest.quickRows.length === 1 && fTest.quickRows[0].relPath === winRel(A_TEST_REL) && fTest.quickRows[0].displayName === '预演小样 · V01' &&
        fTest.quickRows[0].markClass === 'mark-test' && fTest.quickRows[0].markTitle === '测试' && fTest.quickRows[0].softTitle === 'After Effects' &&
        fTest.quickRows[0].sub === '修改于 ' + core.formatTimeLabel(fs.statSync(relToFull(projA, A_TEST_REL)).mtimeMs, Date.now()) && !fTest.quickRows[0].current && fTest.quickRows[0].now === '' && fTest.openEmptyHidden === true,
        '筛选「测试」：只显示草稿工程 1 条（烧瓶图标 + 预演小样 · V01 + 修改时间），非当前不高亮', JSON.stringify(fTest.quickRows));
      let fMain = await clickFilter('main');
      check(fMain.openFilter === 'main' && fMain.quickRows.length === 2 && JSON.stringify(fMain.quickRows.map(r => r.relPath)) === JSON.stringify([A_MAIN_REL, A_ALT_REL].map(winRel)) &&
        fMain.quickRows.every(r => r.markClass === 'mark-main' && r.markTitle === '主工程') &&
        fMain.quickRows[0].current === true && fMain.quickRows[0].now === '打开中' && fMain.quickRows[1].current === false && fMain.quickRows[1].now === '',
        '筛选「主工程」：显示 2 条主工程（含刚改星标的备选工程），仅当前打开行「打开中」', JSON.stringify(fMain.quickRows.map(r => ({ rel: r.relPath, cur: r.current, now: r.now }))));
      let fNormal = await clickFilter('normal');
      check(fNormal.openFilter === 'normal' && fNormal.quickRows.length === 3 && JSON.stringify(fNormal.quickRows.map(r => r.relPath)) === JSON.stringify([A_PR_REL, A_BL_CG_REL, A_PR_OLD_REL].map(winRel)) &&
        fNormal.quickRows.every(r => r.markClass === 'mark-none' && r.markTitle === '普通工程' && r.markHasSvg === true) &&
        fNormal.quickRows.map(r => r.displayName).join(',') === '预告版 · V02,灯光 · V02,花絮剪辑 · V03' &&
        fNormal.quickRows.map(r => r.softTitle).join(',') === 'Premiere Pro,Blender,Premiere Pro',
        '筛选「普通」：显示 3 条普通工程（空心圆标记 + 正确软件图标 + 简化显示名）', JSON.stringify(fNormal.quickRows.map(r => ({ rel: r.relPath, dn: r.displayName, soft: r.softTitle }))));
      const auditFiltered = await auditLayout('open_normal_filtered');
      check(auditFiltered.ok && auditFiltered.activeTab === 'open' && auditFiltered.filters.allButtonsWithinRow && auditFiltered.filters.noHorizontalOverflow && auditFiltered.filters.sortWithinRow && auditFiltered.quickCount === 3 && auditFiltered.openScrollNoHorizontalOverflow,
        '筛选后列表与筛选行仍无溢出/无横向滚动条，普通筛选按钮强调态可见', JSON.stringify({ over: auditFiltered.over, filters: auditFiltered.filters, quickCount: auditFiltered.quickCount }));
      dom = await clickFilter('all');
      check(dom.openFilter === 'all' && dom.quickRows.length === 9 && dom.filters[0].pressed === true && dom.openEmptyHidden === true, '点回「全部」恢复 9 条列表', JSON.stringify({ count: dom.quickRows.length, filter: dom.openFilter }));

      // 项目目录行：打开目录 / 复制路径（沿用 v2 语义）
      global.__pstQuicknoteLastOpened = null;
      await qjs('document.getElementById("qn-open-folder").click()');
      await sleep(200);
      check(global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'folder' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(projA),
        '快捷打开页「项目目录 · 打开目录」打开当前激活项目目录', JSON.stringify(global.__pstQuicknoteLastOpened));
      await qjs('document.getElementById("qn-copy-path").click()');
      await waitFor(async () => { try { return (await clipboard.readText()) === path.resolve(projA); } catch (e) { return false; } }, '复制项目路径到剪贴板', 2500).catch(() => {});
      let clipNow = '';
      try { clipNow = await clipboard.readText(); } catch (e) {}
      const domCopy = await grabDom();
      check(path.resolve(clipNow) === path.resolve(projA) && domCopy.toast.indexOf('已复制项目路径') >= 0, '快捷打开页项目目录「复制路径」写入剪贴板并提示（未破坏原语义）', JSON.stringify({ clip: clipNow, toast: domCopy.toast }));

      // 点击快捷打开行 -> 只进入面板内工程详情，绝不直接 openEngineering
      global.__pstQuicknoteLastOpened = null;
      const c4dRowClicked = await clickRelRow(A_C4D_REL, '#qn-open-list .qn-q-row');
      await sleep(180);
      const openedByRow = global.__pstQuicknoteLastOpened;
      details.detailOpenClick = { clicked: c4dRowClicked, openedByRow };
      check(!!c4dRowClicked && c4dRowClicked.ok && openedByRow == null, '点击快捷打开行不直接启动/打开工程（无 openEngineering IPC 调用）', JSON.stringify(openedByRow));
      const domDetail = await grabDom();
      const c4dFull = relToFull(projA, A_C4D_REL);
      const c4dMtimeLabel = core.formatTimeLabel(fs.statSync(c4dFull).mtimeMs, Date.now());
      const d = domDetail.detail;
      check(domDetail.panelHidden === false && domDetail.activeTab === 'open' && domDetail.tabs.detailOpen === true && domDetail.tabs.detailHidden === false && domDetail.tabs.detailOrigin === 'open' &&
        domDetail.openPanelHidden === true && domDetail.notePanelHidden === true && domDetail.detailViewVisible === true && domDetail.detailScrollVisible === true && domDetail.detailActsVisible === true && domDetail.currentVisible === false && domDetail.footerVisible === false,
        '快捷打开行进入工程详情子页：替换页签内容区、保留头部与页签条，隐藏当前工程提示条与两页签内容', JSON.stringify({ tabs: domDetail.tabs, detailView: domDetail.detailViewVisible, footer: domDetail.footerVisible }));
      check(d.open === true && d.relPath === winRel(A_C4D_REL) && d.origin === 'open' && d.backLabel === '‹ 返回快捷打开' && d.crumb === '工程详情' &&
        d.name === '产品镜头 · V03' && d.fileName === '星河汽车_CG_产品镜头_V03_凯文.c4d' && d.fileTitle === '星河汽车_CG_产品镜头_V03_凯文.c4d' &&
        d.markClass === 'mark-key' && d.markTitle === '重点' && d.markHasSvg === true && d.nowHidden === true && d.nowText === '打开中' &&
        d.mtime === c4dMtimeLabel && d.mtime !== '—' && d.kind === 'Cinema 4D · .c4d' && sameRel(d.rel, A_C4D_REL) &&
        path.resolve(d.relTitle) === path.resolve(c4dFull) &&
        d.noteText === '重点镜头，客户确认版' && d.noteEmpty === false && d.noteTime === '最近更新 12-16 10:00' &&
        d.placeholder === '继续写备注…' && d.inputValue === '' && d.count === '0 / 2000' && d.inputHeight >= 58 && d.inputHeight <= 120 && d.error === '' &&
        d.softTitle === 'Cinema 4D' && d.softSrc && !d.softEmpty,
        '详情页标题区/元信息/工程备注：38px 软件图标、简化显示名、标记徽章、完整文件名单行、修改时间、工程类型、相对路径、已有备注全文与最近更新、继续写占位',
        JSON.stringify(d));
      const detailAudit = await auditLayout('detail_open_c4d');
      check(detailAudit.ok && detailAudit.activeTab === 'open' && detailAudit.activeDetail === true && detailAudit.panelNoVerticalOverflow && detailAudit.panelNoHorizontalOverflow &&
        detailAudit.detail.topVisible && detailAudit.detail.topWithinPanel && detailAudit.detail.topAboveScroll &&
        detailAudit.detail.actsVisible && detailAudit.detail.actsWithinPanel && detailAudit.detail.actsInViewport && detailAudit.detail.actsBelowScroll &&
        detailAudit.detail.scrollWithinPanel && detailAudit.detail.scrollNoHorizontalOverflow &&
        detailAudit.detail.name && detailAudit.detail.name.textOverflow === 'ellipsis' && detailAudit.detail.name.whiteSpace === 'nowrap' &&
        detailAudit.detail.file && detailAudit.detail.file.textOverflow === 'ellipsis' && detailAudit.detail.rel && detailAudit.detail.rel.textOverflow === 'ellipsis' &&
        detailAudit.detail.noteFull && detailAudit.detail.noteFull.visible && detailAudit.detail.noteFull.rect.height <= 121 && detailAudit.footerVisible === false,
        '详情页布局：无溢出，顶部返回行与底部 2×2 操作区固定可见，内容区内部滚动，标题/文件名/相对路径单行省略', JSON.stringify({ over: detailAudit.over, detail: detailAudit.detail, tabs: detailAudit.tabs }));

      // 四动作：打开工程 / 打开所在目录 / 复制路径（此刻才触发），以及返回
      global.__pstQuicknoteLastOpened = null;
      await qjs('document.getElementById("qn-detail-open").click(); true');
      await waitFor(() => { const o = global.__pstQuicknoteLastOpened; return !!(o && o.type === 'engineering'); }, '详情「打开工程」调用 openEngineering', 3000).catch(() => {});
      const openedEng = global.__pstQuicknoteLastOpened;
      details.detailActionOpen = openedEng;
      check(openedEng && openedEng.type === 'engineering' && path.resolve(openedEng.path) === path.resolve(c4dFull) && path.resolve(openedEng.projectPath) === path.resolve(projA) && sameRel(openedEng.relPath, A_C4D_REL),
        '详情「打开工程」主按钮才调用 openEngineering（主进程校验后打开对应工程文件）', JSON.stringify(openedEng));
      const domAfterEng = await grabDom();
      check(domAfterEng.detail.open === true && domAfterEng.toastErr === false && domAfterEng.detail.error === '', '详情内打开工程不关闭详情、不产生错误提示', JSON.stringify({ open: domAfterEng.detail.open, toast: domAfterEng.toast, err: domAfterEng.detail.error }));
      global.__pstQuicknoteLastOpened = null;
      await qjs('document.getElementById("qn-detail-folder").click(); true');
      await waitFor(() => { const o = global.__pstQuicknoteLastOpened; return !!(o && o.type === 'engineeringFolder'); }, '详情「打开所在目录」调用 openEngineeringFolder', 3000).catch(() => {});
      const openedFolder = global.__pstQuicknoteLastOpened;
      details.detailActionFolder = openedFolder;
      check(openedFolder && openedFolder.type === 'engineeringFolder' && path.resolve(openedFolder.path) === path.resolve(path.dirname(c4dFull)) &&
        path.resolve(openedFolder.fullPath) === path.resolve(c4dFull) && path.resolve(openedFolder.projectPath) === path.resolve(projA) && sameRel(openedFolder.relPath, A_C4D_REL),
        '详情「打开所在目录」调用新增 openEngineeringFolder，打开工程所在目录（主进程校验路径在项目内）', JSON.stringify(openedFolder));
      await qjs('document.getElementById("qn-detail-copy").click(); true');
      await waitFor(async () => { try { return path.resolve(await clipboard.readText()) === path.resolve(c4dFull); } catch (e) { return false; } }, '详情「复制路径」写入工程完整路径到剪贴板', 2500).catch(() => {});
      let clipEng = '';
      try { clipEng = await clipboard.readText(); } catch (e) {}
      const domAfterCopy = await grabDom();
      check(path.resolve(clipEng) === path.resolve(c4dFull) && domAfterCopy.toast.indexOf('已复制工程路径') >= 0 && domAfterCopy.detail.open === true,
        '详情「复制路径」复制工程完整 fullPath 到剪贴板并提示，不破坏项目路径复制', JSON.stringify({ clip: clipEng, toast: domAfterCopy.toast }));
      // 返回按钮 -> 回到来源「快捷打开」列表，详情输入不残留
      await setDetailInput('详情未保存草稿应清空');
      await qjs('document.getElementById("qn-detail-back").click(); true');
      await sleep(120);
      const domBack = await grabDom();
      check(domBack.activeTab === 'open' && domBack.detail.open === false && domBack.tabs.detailOpen === false && domBack.tabs.detailHidden === true &&
        domBack.detailViewVisible === false && domBack.openPanelHidden === false && domBack.quickRows.length === 9 && domBack.footerVisible === true && domBack.detail.inputValue === '',
        '详情「‹ 返回快捷打开」回到快捷打开列表（筛选仍全部），离开详情清空未保存详情输入', JSON.stringify({ tab: domBack.activeTab, detail: domBack.detail.open, input: domBack.detail.inputValue }));
      // 再进详情后按单次 Esc：仅返回来源页签，不关面板
      await clickRelRow(A_C4D_REL, '#qn-open-list .qn-q-row');
      await sleep(120);
      await pressEscapeOnceReal();
      const domEscBack = await grabDom();
      check((await qstate()).panelOpen === true && domEscBack.detail.open === false && domEscBack.activeTab === 'open' && domEscBack.quickRows.length === 9 && domEscBack.footerVisible === true,
        '详情内 Esc 仅返回来源页签（快捷打开），不关闭面板', JSON.stringify({ panelOpen: (await qstate()).panelOpen, detail: domEscBack.detail.open, tab: domEscBack.activeTab }));

      // 切换回速记页保留输入草稿并可继续输入
      await qjs('document.getElementById("qn-note-input").value="页签草稿保留"; document.getElementById("qn-note-input").dispatchEvent(new Event("input",{bubbles:true})); true');
      const backDom = await switchTabReal('note');
      check(backDom.activeTab === 'note' && backDom.tabs.noteSelected === true && backDom.notePanelHidden === false && backDom.openPanelHidden === true && backDom.footerVisible === false,
        '切回速记页：页签状态恢复且底栏/目录行隐藏', JSON.stringify(backDom.tabs));
      check(backDom.textareaValue === '页签草稿保留' && backDom.countText === '6 / 2000' && backDom.activeEl === 'qn-note-input',
        '切换页签不清输入草稿，切回速记页自动聚焦并更新计数', JSON.stringify({ value: backDom.textareaValue, count: backDom.countText, active: backDom.activeEl }));
      // 切换页签后再次切到快捷打开：记住页签（同一次运行内）
      const openAgain = await switchTabReal('open');
      check(openAgain.activeTab === 'open' && openAgain.tabs.openSelected === true && openAgain.textareaValue === '页签草稿保留', '再次切到快捷打开：草稿仍在且页签状态正确');
      const noteAgain = await switchTabReal('note');
      check(noteAgain.activeTab === 'note' && noteAgain.textareaValue === '页签草稿保留', '切回速记页草稿仍保留');
      await clearTextarea();
    }

    /* ---------- 最近备注卡 → 面板内详情（origin=note）→ 在主窗口查看；底栏导航 ---------- */
    {
      await ensurePanelOpen();
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '最近备注详情测试前恢复 AE 当前打开', 5000);
      await sleep(180);
      if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
      // 速记草稿与详情互不干扰
      await setTextarea('速记草稿与详情互不干扰');
      // 隐藏主窗口：点击最近备注卡只进入面板内详情，不显示主窗口、不跳主窗口
      win.hide();
      await sleep(180);
      global.__pstQuicknoteLastOpened = null;
      const rowClicked = await qjs('(function(){ var r=document.querySelector(".qn-recent-row"); if(!r) return null; var rel=r.dataset.relPath; r.click(); return {rel:rel}; })()');
      await sleep(200);
      let domRecentDetail = await grabDom();
      const d = domRecentDetail.detail;
      const mainNoteNow = findNoteItem(projA, A_MAIN_REL).item.note.replace(/\r\n?/g, '\n');
      check(!!rowClicked && global.__pstQuicknoteLastOpened == null && win.isVisible() === false && (await qstate()).panelOpen === true &&
        domRecentDetail.activeTab === 'note' && domRecentDetail.tabs.detailOpen === true && domRecentDetail.tabs.detailOrigin === 'note' && domRecentDetail.detailViewVisible === true &&
        domRecentDetail.openPanelHidden === true && domRecentDetail.notePanelHidden === true && domRecentDetail.currentVisible === false && domRecentDetail.footerVisible === false,
        '点击最近备注卡只进入面板内详情（origin=note），不启动软件/不显示/不导航主窗口，面板保持打开',
        JSON.stringify({ clicked: rowClicked, opened: global.__pstQuicknoteLastOpened, winVisible: win.isVisible(), tabs: domRecentDetail.tabs }));
      check(d.open === true && d.origin === 'note' && d.backLabel === '‹ 返回速记' && d.relPath === winRel(A_MAIN_REL) &&
        d.name === '主合成 · V05' && d.fileName === '星河汽车_AE_主合成_V05_凯文.aep' && d.fileTitle === '星河汽车_AE_主合成_V05_凯文.aep' &&
        d.markClass === 'mark-main' && d.markTitle === '主工程' && d.nowHidden === false && d.nowText === '打开中' &&
        d.mtime === core.formatTimeLabel(fs.statSync(relToFull(projA, A_MAIN_REL)).mtimeMs, Date.now()) &&
        d.kind === 'After Effects · .aep' && sameRel(d.rel, A_MAIN_REL) && path.resolve(d.relTitle) === path.resolve(relToFull(projA, A_MAIN_REL)) &&
        d.noteText === mainNoteNow && d.noteEmpty === false && /^最近更新 \d{2}-\d{2} \d{2}:\d{2}$/.test(d.noteTime) &&
        d.placeholder === '继续写备注…' && d.inputValue === '' && d.count === '0 / 2000' &&
        d.softTitle === 'After Effects' && d.softSrc && !d.softEmpty,
        '最近备注来源详情：返回「‹ 返回速记」、当前打开胶囊、修改时间、After Effects · .aep、完整文件名、已有备注全文与最近更新', JSON.stringify(d));
      check(domRecentDetail.textareaValue === '速记草稿与详情互不干扰' && domRecentDetail.activeEl !== 'qn-note-input' && domRecentDetail.activeEl !== 'qn-detail-input',
        '打开详情不自动聚焦详情输入框，也不清空 / 抢走速记页草稿', JSON.stringify({ draft: domRecentDetail.textareaValue, active: domRecentDetail.activeEl }));
      // 详情内未保存输入 + 单次 Esc 返回速记：草稿与焦点恢复，详情输入清空
      await setDetailInput('详情内未保存草稿（Esc 后应清空）');
      await pressEscapeOnceReal();
      const domEscNote = await grabDom();
      check((await qstate()).panelOpen === true && domEscNote.detail.open === false && domEscNote.activeTab === 'note' && domEscNote.notePanelHidden === false && domEscNote.openPanelHidden === true &&
        domEscNote.detail.inputValue === '' && domEscNote.detail.count === '0 / 2000' && domEscNote.footerVisible === false &&
        domEscNote.textareaValue === '速记草稿与详情互不干扰' && domEscNote.activeEl === 'qn-note-input' && domEscNote.countText === String('速记草稿与详情互不干扰'.length) + ' / 2000',
        '详情内 Esc 返回来源速记页签（不关面板），清空详情草稿、保留速记草稿并把焦点还给 textarea', JSON.stringify({ open: (await qstate()).panelOpen, tab: domEscNote.activeTab, detailInput: domEscNote.detail.inputValue, draft: domEscNote.textareaValue, active: domEscNote.activeEl }));
      await setTextarea('');
      // 再次点击最近备注卡 →「在主窗口查看 →」才导航主窗口并收起面板
      win.hide();
      await sleep(120);
      const rowClicked2 = await qjs('(function(){ var r=document.querySelector(".qn-recent-row"); if(!r) return false; r.click(); return true; })()');
      await sleep(160);
      await qjs('document.getElementById("qn-detail-main").click(); true');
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
      check(!!rowClicked2 && navOk, '详情「在主窗口查看 →」复用 openRecent：切到主窗口项目详情并选中对应工程', JSON.stringify({ page: await mjs('window.__pst.pageName()'), dp: await mjs('window.__pst.detailPathValue()'), sel: await mjs('window.__pst.detailSelectedKey()') }));
      check(win.isVisible() === true, '「在主窗口查看 →」后主窗口显示在桌面', win.isVisible());
      await waitFor(async () => (await qstate()).panelOpen === false, '导航后速记面板收起', 3000).catch(() => {});
      check((await qstate()).panelOpen === false, '「在主窗口查看 →」导航后收起速记面板');

      // 打开项目主页 →（底栏位于快捷打开页）
      await openPanelViaShortcut();
      const homeTabDom = await switchTabReal('open');
      check(homeTabDom.activeTab === 'open' && homeTabDom.footerVisible === true && homeTabDom.homeDisabled === false && homeTabDom.allDisabled === false,
        '快捷打开页底栏「打开项目主页 → / 全部项目」可见可用', JSON.stringify({ tab: homeTabDom.activeTab, footer: homeTabDom.footerVisible }));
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

      // 全部项目 · N（同一次运行内记住最后页签为快捷打开页）
      await openPanelViaShortcut();
      const reopenedTab = await qjs('window.__qn.tab()');
      const domAll = await grabDom();
      check(reopenedTab === 'open' && domAll.footerVisible === true && domAll.allText === '全部项目 · 4', '重开面板记住上次页签（快捷打开页）并显示全部项目总数', JSON.stringify({ tab: reopenedTab, footer: domAll.footerVisible, all: domAll.allText }));
      await qjs('document.getElementById("qn-open-all").click()');
      let allOk = false;
      try {
        await waitFor(async () => { allOk = (await mjs('window.__pst.pageName()')) === 'all'; return allOk; }, '底栏全部项目切主窗口到全部项目页', 6000);
      } catch (e) {}
      check(allOk && win.isVisible() === true && (await qstate()).panelOpen === false, '底栏「全部项目 · N」切主窗口到全部项目页并收起面板');
      // 提示：保持上次页签打开态供后续真实键盘/保存测试前恢复速记页
      await openPanelViaShortcut();
      await switchTabReal('note');
    }

    /* ---------- 真实键盘 / 焦点 / 空格 / 自动增高 / 记下按钮 / IME / 页签与草稿保留 / 失焦重开 ---------- */
    {
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.active && s.active.id === 'P201' && s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '键盘回归前恢复当前打开 A 主工程', 6000);
      await ensurePanelOpen();
      if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
      await sleep(200);
      const maxLenAttr = await qjs('document.getElementById("qn-note-input").getAttribute("maxlength")');
      check(maxLenAttr === '2000', 'textarea maxlength=2000 属性正确', maxLenAttr);

      // 真实输入含空格（insertText 中文+空格 / 真实 char 空格）不保存、不清空、无 toast
      await hideToastForShot();
      await sleep(40);
      const rawBeforeType = readNotesFile(projA).raw;
      await clearTextarea();
      await typeTextReal('测试 文本');
      let domType = await grabDom();
      check(domType.textareaValue === '测试 文本' && domType.countText === '5 / 2000' && domType.panelHidden === false && domType.error === '' && domType.toast === '' && readNotesFile(projA).raw === rawBeforeType,
        '真实输入「测试 文本」（含空格）不提交、不清空、无 toast/错误', JSON.stringify({ value: domType.textareaValue, count: domType.countText, toast: domType.toast, err: domType.error }));
      await clearTextarea();
      await typeTextReal('ab cd');
      domType = await grabDom();
      check(domType.textareaValue === 'ab cd' && domType.countText === '5 / 2000' && readNotesFile(projA).raw === rawBeforeType && (await qstate()).panelOpen === true,
        '真实键盘字符输入含真实 Space 字符（ab cd）不触发球 toggle / 不保存', JSON.stringify({ value: domType.textareaValue, open: (await qstate()).panelOpen }));

      // 自动增高：初始 112px，多行向上增长，上限 200px，清空回 112px
      const hInit = await qjs('window.__qn.textareaHeight()');
      await setTextarea(Array(12).fill('自动增高行').join('\n'));
      await sleep(60);
      const hTall = await qjs('window.__qn.textareaHeight()');
      const tallScroll = await qjs('(function(){ var t=document.getElementById("qn-note-input"); return { scrollHeight:t.scrollHeight, clientHeight:t.clientHeight, height:Math.round(t.getBoundingClientRect().height) }; })()');
      check(hInit === 112 && hTall >= 112 && hTall <= 200 && tallScroll.height === 200 && tallScroll.scrollHeight > tallScroll.clientHeight,
        'textarea 自动增高：112px 起步、随多行增高并封顶 200px（超出内部滚动）', JSON.stringify({ hInit, hTall, tallScroll }));
      await clearTextarea();
      const hReset = await qjs('window.__qn.textareaHeight()');
      check(hReset === 112, '清空后 textarea 高度回到 112px', String(hReset));

      // 0/10/20/30ms 内真实 Space 全部落入 textarea，不触发球 toggle
      const spaceDelays = [0, 10, 20, 30];
      const spaceResults = [];
      for (const delay of spaceDelays) {
        await ensurePanelClosed();
        await clearTextarea();
        tray.triggerActiveShortcut();
        const openWaitMs = await waitPanelOpenFast('打开后 ' + delay + 'ms Space 测试');
        if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
        if (delay) await sleep(delay);
        const activeBefore = await getActiveEl();
        sendRealSpaceNow();
        await sleep(70);
        const val = await getTextareaValue();
        const st = await qstate();
        spaceResults.push({ delay, openWaitMs, activeBefore, val, open: st.panelOpen, toast: await qjs('window.__qn.toast()'), err: await qjs('window.__qn.error()') });
      }
      check(spaceResults.length === 4 && spaceResults.every(r => r.val === ' ' && r.open === true && r.activeBefore === 'qn-note-input' && r.err === ''),
        '面板打开后 0 / 10 / 20 / 30ms 内真实 Space 均落入 textarea（不触发球 toggle、不收起、不保存）', JSON.stringify(spaceResults));

      // 打开后立刻（不等 focus 重试）Space：用同步焦点监听验证状态应用瞬间已聚焦 textarea
      await ensurePanelClosed();
      await clearTextarea();
      await qjs('window.__qnFastFocus = null; window.qnApi.onState(function(s){ if (s && s.panelOpen && window.__qnFastFocus === null) window.__qnFastFocus = document.activeElement ? document.activeElement.id : ""; }); true');
      tray.triggerActiveShortcut();
      await waitPanelOpenFast('快速焦点测试');
      sendRealSpaceNow();
      await sleep(70);
      const fastFocus = await qjs('window.__qnFastFocus');
      const fastVal = await getTextareaValue();
      check(fastFocus === 'qn-note-input' && fastVal === ' ' && (await qstate()).panelOpen === true,
        '面板状态应用瞬间同步聚焦 textarea，紧接真实 Space 直接输入空格不触发球', JSON.stringify({ fastFocus, fastVal }));

      // 普通 Enter / Shift+Enter 换行不保存；Ctrl+Enter 保存并清空/追加/无时间戳
      await clearTextarea();
      await qjs('window.__qnEnterPrevented = null; (function(){ var t=document.getElementById("qn-note-input"); t.addEventListener("keydown", function(e){ if (e.key === "Enter") window.__qnEnterPrevented = { ctrl: !!e.ctrlKey, shift: !!e.shiftKey, composing: !!e.isComposing, prevented: !!e.defaultPrevented }; }); })(); true');
      const beforeKeySaveNote = findNoteItem(projA, A_MAIN_REL).item.note;
      const rawBeforeKeySave = readNotesFile(projA).raw;
      const domTargetBefore = await grabDom();
      check(domTargetBefore.targetValue === winRel(A_MAIN_REL), '当前打开 AE 主工程时默认目标为该工程', domTargetBefore.targetValue);
      await typeTextReal('真实键盘第一行');
      await pressEnterReal();
      const afterPlainEnter = await qjs('window.__qnEnterPrevented');
      let keyVal = await getTextareaValue();
      check(afterPlainEnter && afterPlainEnter.ctrl === false && afterPlainEnter.shift === false && afterPlainEnter.prevented === false &&
        keyVal === '真实键盘第一行\n' && readNotesFile(projA).raw === rawBeforeKeySave && (await qstate()).panelOpen === true,
        '真实普通 Enter：不 preventDefault、仅换行、不保存', JSON.stringify({ ev: afterPlainEnter, value: keyVal }));
      await typeTextReal('第二行');
      await pressEnterReal({ shift: true });
      const afterShiftEnter = await qjs('window.__qnEnterPrevented');
      keyVal = await getTextareaValue();
      check(afterShiftEnter && afterShiftEnter.shift === true && afterShiftEnter.prevented === false &&
        keyVal === '真实键盘第一行\n第二行\n' && readNotesFile(projA).raw === rawBeforeKeySave,
        '真实 Shift+Enter：不 preventDefault、仅换行、不保存', JSON.stringify({ ev: afterShiftEnter, value: keyVal }));
      const expectedKeyText = '真实键盘第一行\n第二行'; // 保存时去除末尾换行
      await pressCtrlEnterReal();
      const afterCtrlEnter = await qjs('window.__qnEnterPrevented');
      await waitFor(async () => (await getTextareaValue()) === '', 'Ctrl+Enter 保存后清空', 4000);
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「') === 0; }, 'Ctrl+Enter 保存 toast', 2500).catch(() => {});
      const domSavedKey = await grabDom();
      const afterKeyItem = findNoteItem(projA, A_MAIN_REL).item;
      check(afterCtrlEnter && afterCtrlEnter.ctrl === true && afterCtrlEnter.prevented === true && !!afterKeyItem && afterKeyItem.note === beforeKeySaveNote + '\n' + expectedKeyText,
        '真实 Ctrl+Enter：preventDefault 并追加保存备注（去除末尾换行、无时间戳/保留原内容）', JSON.stringify({ ev: afterCtrlEnter, note: afterKeyItem && afterKeyItem.note }));
      check(afterKeyItem && afterKeyItem.note.indexOf('2026-') < 0 && afterKeyItem.note.indexOf('[') < 0 && domSavedKey.textareaValue === '' && domSavedKey.countText === '0 / 2000' && domSavedKey.toast.indexOf('已保存到「主合成 · V05」') === 0 && domSavedKey.activeEl === 'qn-note-input',
        'Ctrl+Enter 保存成功后清空输入、计数归零、toast「已保存到「主合成 · V05」」、焦点回到 textarea', JSON.stringify({ value: domSavedKey.textareaValue, count: domSavedKey.countText, toast: domSavedKey.toast, active: domSavedKey.activeEl }));
      const hAfterSave = await qjs('window.__qn.textareaHeight()');
      check(hAfterSave === 112, '保存清空后 textarea 高度重置为 112px', String(hAfterSave));

      // 点击「保存」未选工程：高亮提示不保存；选中目标后保存成功且保留手选目标
      const rawBtnBefore = readNotesFile(projA).raw;
      await selectTarget('');
      await setTextarea('点保存未选工程');
      await clickSaveBtnReal();
      const domBtnErr = await grabDom();
      check(domBtnErr.error === '请先选择要写备注的工程' && domBtnErr.textareaInvalid === true && domBtnErr.targetInvalid === true && domBtnErr.activeEl === 'qn-target' && readNotesFile(projA).raw === rawBtnBefore && domBtnErr.textareaValue === '点保存未选工程',
        '点击「保存」未选工程：高亮速记框/目标、聚焦下拉、不保存不清空', JSON.stringify({ err: domBtnErr.error, taInvalid: domBtnErr.textareaInvalid, targetInvalid: domBtnErr.targetInvalid, active: domBtnErr.activeEl, value: domBtnErr.textareaValue }));
      const selPr = await selectTarget(A_PR_REL);
      check(selPr.ok === true, '「保存」按钮测试选中 A_PR 工程');
      const prBefore = findNoteItem(projA, A_PR_REL).item;
      const prNote = '点保存按钮手动目标保存';
      await setTextarea(prNote);
      await clickSaveBtnReal();
      await waitFor(async () => (await getTextareaValue()) === '', '保存按钮保存后清空', 4000);
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「') === 0; }, '保存按钮保存 toast', 2500).catch(() => {});
      const domBtnOk = await grabDom();
      const prAfter = findNoteItem(projA, A_PR_REL).item;
      check(prAfter && prAfter.note === prBefore.note + '\n' + prNote && domBtnOk.targetValue === winRel(A_PR_REL) && domBtnOk.toast.indexOf('已保存到「预告版 · V02」') === 0 && domBtnOk.error === '',
        '点击「保存」选中目标后保存成功（toast 用简化显示名），且保存后保留手选目标不跳回默认', JSON.stringify({ target: domBtnOk.targetValue, toast: domBtnOk.toast, note: prAfter && prAfter.note }));

      // 手选工程上的草稿：聚焦对象变化后留在原工程，可从提示条返回
      await clearTextarea();
      await setTextarea('手选工程的草稿');
      writeStatus('c4d', relToFull(projA, A_C4D_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'c4d', '手选草稿测试：切到 C4D 当前打开', 5000);
      await sleep(160);
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '手选草稿测试：切回 AE 当前打开', 5000);
      await sleep(160);
      const draftMoved = await grabDom();
      const draftBarShown = await qjs('!document.getElementById("qn-draft-bar").hidden');
      await qjs('document.getElementById("qn-draft-back").click(); true');
      await sleep(120);
      const draftBack = await grabDom();
      check(draftMoved.targetValue === winRel(A_MAIN_REL) && draftMoved.textareaValue === '' && draftBarShown &&
        draftBack.targetValue === winRel(A_PR_REL) && draftBack.textareaValue === '手选工程的草稿',
        '聚焦对象变化后手选工程的草稿留在原工程，可通过提示条返回', JSON.stringify({ moved: [draftMoved.targetValue, draftMoved.textareaValue], bar: draftBarShown, back: [draftBack.targetValue, draftBack.textareaValue] }));
      await clearTextarea();
      await selectTarget(A_MAIN_REL);
      await sleep(120);

      // 页签切换 + 状态刷新保留草稿；悬停/关闭重开也保留
      await clearTextarea();
      await setTextarea('草稿保留跨页签');
      await switchTabReal('open');
      const draftOpen = await grabDom();
      check(draftOpen.activeTab === 'open' && draftOpen.textareaValue === '草稿保留跨页签' && draftOpen.footerVisible === true,
        '切到快捷打开页签不清空速记草稿', JSON.stringify({ tab: draftOpen.activeTab, value: draftOpen.textareaValue }));
      // 状态刷新（C4D -> AE 当前打开变化）期间保持快捷打开页签与草稿
      writeStatus('c4d', relToFull(projA, A_C4D_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'c4d', '草稿刷新测试：切到 C4D 当前打开', 5000);
      await sleep(160);
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '草稿刷新测试：切回 AE 当前打开', 5000);
      await sleep(160);
      const draftOpenRefresh = await grabDom();
      check(draftOpenRefresh.activeTab === 'open' && draftOpenRefresh.textareaValue === '草稿保留跨页签' && draftOpenRefresh.quickRows.some(r => r.relPath === winRel(A_MAIN_REL) && r.current === true),
        '状态刷新期间页签保持快捷打开、草稿保留且当前打开行高亮更新', JSON.stringify({ tab: draftOpenRefresh.activeTab, value: draftOpenRefresh.textareaValue, cur: draftOpenRefresh.quickRows.filter(r => r.current).map(r => r.relPath) }));
      // 失焦（回归环境 KEEP_PANEL_ON_BLUR=1）不清草稿；收起重开后草稿与页签保留
      try { win.focus(); } catch (e) {}
      await sleep(180);
      const afterBlur = await grabDom();
      check(afterBlur.textareaValue === '草稿保留跨页签' && afterBlur.activeTab === 'open' && (await qstate()).panelOpen === true,
        '失焦事件（回归 KEEP_PANEL_ON_BLUR 环境）不清空草稿/不切页签', JSON.stringify({ value: afterBlur.textareaValue, tab: afterBlur.activeTab, open: (await qstate()).panelOpen }));
      await ensurePanelClosed();
      await openPanelViaShortcut();
      const reopenedOpen = await grabDom();
      check(reopenedOpen.activeTab === 'open' && reopenedOpen.textareaValue === '草稿保留跨页签' && reopenedOpen.tabs.openSelected === true && reopenedOpen.footerVisible === true,
        '收起后重开：记住上次页签（快捷打开）且未保存草稿保留', JSON.stringify({ tab: reopenedOpen.activeTab, value: reopenedOpen.textareaValue, tabs: reopenedOpen.tabs }));
      const backToNote = await switchTabReal('note');
      check(backToNote.activeTab === 'note' && backToNote.textareaValue === '草稿保留跨页签' && backToNote.activeEl === 'qn-note-input' && backToNote.countText === '7 / 2000',
        '重开后切回速记页：草稿保留、自动聚焦并恢复计数', JSON.stringify({ value: backToNote.textareaValue, active: backToNote.activeEl, count: backToNote.countText }));
      // 状态刷新（速记页内）保留草稿
      writeStatus('c4d', relToFull(projA, A_C4D_REL), Date.now());
      await sleep(220);
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '速记页刷新恢复 AE 当前打开', 5000);
      await sleep(180);
      const noteRefresh = await grabDom();
      check(noteRefresh.textareaValue === '草稿保留跨页签' && noteRefresh.activeTab === 'note', '速记页内状态刷新不清空未保存草稿/不切页签', JSON.stringify({ value: noteRefresh.textareaValue, tab: noteRefresh.activeTab }));
      // 收起（Esc）后重开也保留草稿
      await pressEscapeReal();
      await waitFor(async () => (await qstate()).panelOpen === false, '草稿重开前 Esc 收面板', 3000);
      await openPanelViaShortcut();
      const reopenedNote = await grabDom();
      check(reopenedNote.textareaValue === '草稿保留跨页签' && reopenedNote.activeTab === 'note' && reopenedNote.activeEl === 'qn-note-input' && reopenedNote.countText === '7 / 2000',
        'Esc 收起后重开速记面板：未保存草稿保留并自动聚焦', JSON.stringify({ value: reopenedNote.textareaValue, active: reopenedNote.activeEl, count: reopenedNote.countText }));
      await clearTextarea();
    }

    /* ---------- 面板内工程详情：继续写备注（追加 / 空提交 / 超限 / IME / 自增高 / 同步刷新 / 未保存清理） ---------- */
    {
      await ensurePanelOpen();
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '详情备注测试前当前打开 A 主工程', 5000);
      await sleep(180);
      await switchTabReal('open');
      let openDom = await grabDom();
      check(openDom.openFilter === 'all' && openDom.quickRows.length === 9, '详情备注测试前快捷打开全部列表就绪', JSON.stringify({ filter: openDom.openFilter, count: openDom.quickRows.length }));
      // 打开已有备注的 C4D 详情（origin=open）
      const clickedC4d = await clickRelRow(A_C4D_REL, '#qn-open-list .qn-q-row');
      await sleep(150);
      let ddom = await grabDom();
      const c4dBefore = findNoteItem(projA, A_C4D_REL).item;
      check(!!clickedC4d && clickedC4d.ok && ddom.detail.open === true && ddom.detail.origin === 'open' && ddom.detail.noteText === c4dBefore.note && ddom.detail.inputHeight === 58,
        '打开有备注工程详情：备注全文显示、继续写输入框初始高度 58px', JSON.stringify({ note: ddom.detail.noteText, h: ddom.detail.inputHeight }));
      // 详情 textarea 自增高 58 → 120 封顶并内部滚动
      await setDetailInput(Array(14).fill('详情自动增高行').join('\n'));
      await sleep(60);
      const detailTall = await qjs('(function(){ var t=document.getElementById("qn-detail-input"); return { height:Math.round(t.getBoundingClientRect().height), scrollHeight:t.scrollHeight, clientHeight:t.clientHeight, count:document.getElementById("qn-detail-count").textContent }; })()');
      check(detailTall.height === 120 && detailTall.scrollHeight > detailTall.clientHeight && detailTall.count === (Array(14).fill('详情自动增高行').join('\n').length + ' / 2000'),
        '详情 textarea 随多行增高并封顶 120px（超出内部滚动），计数实时更新', JSON.stringify(detailTall));
      await setDetailInput('');
      await sleep(40);
      check((await grabDom()).detail.inputHeight === 58 && (await grabDom()).detail.count === '0 / 2000', '详情 textarea 清空后高度回 58px、计数归零');

      // 空提交 / 纯空白提交拒绝
      const rawBeforeEmpty = readNotesFile(projA).raw;
      await hideToastForShot();
      await clickDetailSave();
      let domEmpty = await grabDom();
      check(domEmpty.detail.error === '请输入备注内容' && domEmpty.detail.cardNeed === true && domEmpty.detail.inputInvalid === true && domEmpty.activeEl === 'qn-detail-input' &&
        domEmpty.detail.open === true && readNotesFile(projA).raw === rawBeforeEmpty && domEmpty.detail.noteText === c4dBefore.note,
        '详情空提交：内联「请输入备注内容」，卡片/输入框红框并聚焦，保留详情、不写文件', JSON.stringify({ err: domEmpty.detail.error, need: domEmpty.detail.cardNeed, invalid: domEmpty.detail.inputInvalid, active: domEmpty.activeEl }));
      await setDetailInput('   ');
      await pressCtrlEnterReal();
      await sleep(80);
      domEmpty = await grabDom();
      check(domEmpty.detail.error === '请输入备注内容' && domEmpty.detail.open === true && readNotesFile(projA).raw === rawBeforeEmpty && domEmpty.detail.inputValue === '   ',
        '详情纯空白 Ctrl+Enter 拒绝保存并内联报错', JSON.stringify({ err: domEmpty.detail.error, value: domEmpty.detail.inputValue }));

      // IME：组合中 / compositionend 后 150ms 内 Ctrl+Enter 不误保存
      await setDetailInput('输入法详情组合');
      await qjs('(function(){ var t=document.getElementById("qn-detail-input"); t.focus(); t.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"组合"})); t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:229,which:229,ctrlKey:true,isComposing:true,bubbles:true,cancelable:true})); return true; })()');
      await sleep(120);
      let domIme = await grabDom();
      check(domIme.detail.open === true && domIme.detail.inputValue === '输入法详情组合' && domIme.detail.error === '' && readNotesFile(projA).raw === rawBeforeEmpty && domIme.panelHidden === false,
        '详情 IME 组合输入中 Ctrl+Enter（keyCode 229/isComposing）不保存、不报错', JSON.stringify({ value: domIme.detail.inputValue, err: domIme.detail.error }));
      await qjs('document.getElementById("qn-detail-input").dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"组合"})); true');
      await pressCtrlEnterReal({ wait: 60 });
      domIme = await grabDom();
      check(domIme.detail.open === true && domIme.detail.inputValue === '输入法详情组合' && domIme.detail.error === '' && readNotesFile(projA).raw === rawBeforeEmpty,
        '详情 compositionend 后 150ms 内紧接 Ctrl+Enter 不误保存', JSON.stringify({ value: domIme.detail.inputValue, err: domIme.detail.error }));
      await sleep(200);

      // 真实 Ctrl+Enter 追加保存（保留原备注 + \n + 新文本、无时间戳），详情保持打开并刷新
      const appendDetailText = '详情追加第一行\n详情追加第二行';
      const expectedC4dNote = c4dBefore.note + '\n' + appendDetailText;
      await setDetailInput(appendDetailText);
      await pressCtrlEnterReal();
      await waitFor(async () => (await getDetailInputValue()) === '', '详情 Ctrl+Enter 保存后清空详情输入', 5000);
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「') === 0; }, '详情保存成功 toast', 3000).catch(() => {});
      const domSavedDetail = await grabDom();
      const afterC4dItem = findNoteItem(projA, A_C4D_REL).item;
      const afterC4dFile = readNotesFile(projA);
      const combinedC4d = expectedC4dNote;
      details.detailSaved = { item: afterC4dItem, detail: domSavedDetail.detail, toast: domSavedDetail.toast };
      check(!!afterC4dItem && afterC4dItem.note === combinedC4d && afterC4dItem.note.indexOf('详情追加第一行') > c4dBefore.note.length &&
        afterC4dFile.bom === true && !!afterC4dItem.noteUpdatedAt && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(afterC4dItem.noteUpdatedAt),
        '详情 Ctrl+Enter 追加保存：已有备注 + \\n + 新文本（无时间戳）、写回保留 BOM 并写秒级 noteUpdatedAt', JSON.stringify(afterC4dItem));
      check(domSavedDetail.detail.open === true && domSavedDetail.detail.relPath === winRel(A_C4D_REL) && domSavedDetail.tabs.detailOpen === true &&
        domSavedDetail.detail.noteText === combinedC4d && domSavedDetail.detail.noteEmpty === false &&
        domSavedDetail.detail.noteTime === '最近更新 ' + core.formatTimeLabel(core.parseTimestampMs(afterC4dItem.noteUpdatedAt), Date.now()) &&
        domSavedDetail.detail.inputValue === '' && domSavedDetail.detail.count === '0 / 2000' && domSavedDetail.detail.inputHeight === 58 &&
        domSavedDetail.detail.error === '' && domSavedDetail.detail.cardNeed === false && domSavedDetail.detail.placeholder === '继续写备注…' &&
        domSavedDetail.toast.indexOf('已保存到「产品镜头 · V03」') === 0 && domSavedDetail.toastErr === false,
        '详情保存成功：保持详情打开，刷新备注全文与最近更新、清空输入/复位高度/计数 0，toast「已保存到「产品镜头 · V03」」',
        JSON.stringify({ detail: domSavedDetail.detail, toast: domSavedDetail.toast }));
      check(domSavedDetail.recentRows.length === 3 && domSavedDetail.recentRows[0].relPath === winRel(A_C4D_REL) && domSavedDetail.recentRows[0].summary === '详情追加第二行' &&
        domSavedDetail.recentRows[0].displayName === '产品镜头 · V03' && domSavedDetail.recentRows[0].markClass === 'mark-key' &&
        domSavedDetail.quickRows.length === 9 && domSavedDetail.quickRows.some(q => q.relPath === winRel(A_C4D_REL) && q.softTitle === 'Cinema 4D'),
        '详情保存后最近备注刷新（C4D 排第一、摘要取最后一行、简化名/标记）且快捷打开同步', JSON.stringify(domSavedDetail.recentRows[0]));

      // 离开详情 / 切页签均清空详情未保存输入（不跨详情保留）
      await setDetailInput('详情未保存-返回');
      await qjs('document.getElementById("qn-detail-back").click(); true');
      await sleep(110);
      let domLeave = await grabDom();
      check(domLeave.detail.open === false && domLeave.activeTab === 'open' && domLeave.quickRows.length === 9 && domLeave.detail.inputValue === '' && domLeave.detail.count === '0 / 2000',
        '详情返回列表：清空详情未保存输入（不跨详情保留）', JSON.stringify({ input: domLeave.detail.inputValue }));
      await clickRelRow(A_C4D_REL, '#qn-open-list .qn-q-row');
      await sleep(100);
      let domReopen = await grabDom();
      check(domReopen.detail.open === true && domReopen.detail.inputValue === '' && domReopen.detail.count === '0 / 2000' && domReopen.detail.error === '',
        '再次打开详情：输入框为空、无上次草稿残留', JSON.stringify({ input: domReopen.detail.inputValue, count: domReopen.detail.count }));
      await setDetailInput('详情未保存-切页签');
      await qjs('document.getElementById("qn-tab-note").click(); true');
      await sleep(130);
      let domTabLeave = await grabDom();
      check(domTabLeave.detail.open === false && domTabLeave.activeTab === 'note' && domTabLeave.notePanelHidden === false && domTabLeave.openPanelHidden === true && domTabLeave.detail.inputValue === '' && domTabLeave.footerVisible === false,
        '详情打开时点「速记」页签：离开详情回到速记页并清空详情未保存输入', JSON.stringify({ tab: domTabLeave.activeTab, detail: domTabLeave.detail.open }));
      await qjs('document.getElementById("qn-tab-open").click(); true');
      await sleep(110);
      let domBackList = await grabDom();
      check(domBackList.activeTab === 'open' && domBackList.detail.open === false && domBackList.detailViewVisible === false && domBackList.quickRows.length === 9 && domBackList.footerVisible === true,
        '点「快捷打开」页签回到快捷打开列表（不回到详情、无草稿残留）', JSON.stringify({ tab: domBackList.activeTab, detail: domBackList.detail.open }));

      // 无备注工程详情：空态、占位「写备注…」；点击保存按钮保存第一条备注
      const clickedNonstd = await clickRelRow(A_NONSTD_REL, '#qn-open-list .qn-q-row');
      await sleep(130);
      let domEmptyDetail = await grabDom();
      const emptyD = domEmptyDetail.detail;
      check(!!clickedNonstd && clickedNonstd.ok && emptyD.open === true && emptyD.relPath === winRel(A_NONSTD_REL) &&
        emptyD.name === '灯光测试_最终版' && emptyD.fileName === '灯光测试_最终版.c4d' && emptyD.fileTitle === '灯光测试_最终版.c4d' &&
        emptyD.markClass === 'mark-key' && emptyD.markTitle === '重点' && emptyD.nowHidden === true &&
        emptyD.noteText === '还没有备注，在下面写一条。' && emptyD.noteEmpty === true && emptyD.noteTime === '' &&
        emptyD.placeholder === '写备注…' && emptyD.kind === 'Cinema 4D · .c4d' && emptyD.softTitle === 'Cinema 4D' && emptyD.backLabel === '‹ 返回快捷打开',
        '无备注工程详情：显示「还没有备注，在下面写一条。」、最近更新为空、占位「写备注…」', JSON.stringify(emptyD));
      const nonstdBeforeRaw = readNotesFile(projA).raw;
      await hideToastForShot();
      await clickDetailSave();
      const domEmptyErr = await grabDom();
      check(domEmptyErr.detail.error === '请输入备注内容' && domEmptyErr.detail.cardNeed === true && domEmptyErr.detail.inputInvalid === true && domEmptyErr.detail.open === true && readNotesFile(projA).raw === nonstdBeforeRaw,
        '无备注工程详情空提交：内联报错并红框，不写文件', JSON.stringify({ err: domEmptyErr.detail.error, need: domEmptyErr.detail.cardNeed }));
      const firstNoteText = '第一条详情备注\n第二行';
      await setDetailInput(firstNoteText);
      await clickDetailSave();
      await waitFor(async () => { const d = await grabDom(); return d.toast.indexOf('已保存到「') === 0 && d.detail.inputValue === ''; }, '无备注工程详情点击保存按钮成功', 4000).catch(() => {});
      const domFirstSaved = await grabDom();
      const nonstdAfter = findNoteItem(projA, A_NONSTD_REL).item;
      check(!!nonstdAfter && nonstdAfter.note === firstNoteText && nonstdAfter.star === 'key' && nonstdAfter.kind === 'C4D' && readNotesFile(projA).bom === true,
        '详情点击「保存」按钮保存第一条备注（无前导换行、保留 star/kind/BOM）', JSON.stringify(nonstdAfter));
      check(domFirstSaved.detail.open === true && domFirstSaved.detail.noteText === firstNoteText && domFirstSaved.detail.noteEmpty === false && domFirstSaved.detail.placeholder === '继续写备注…' &&
        /^最近更新 \d{2}-\d{2} \d{2}:\d{2}$/.test(domFirstSaved.detail.noteTime) && domFirstSaved.detail.inputValue === '' && domFirstSaved.detail.count === '0 / 2000' &&
        domFirstSaved.toast.indexOf('已保存到「灯光测试_最终版」') === 0 && domFirstSaved.recentRows[0].relPath === winRel(A_NONSTD_REL) && domFirstSaved.recentRows[0].summary === '第二行',
        '首条详情保存后保持详情、切到有备注态（全文/最近更新/继续写占位）、最近备注同步并 toast 简化名', JSON.stringify({ detail: domFirstSaved.detail, toast: domFirstSaved.toast, recent0: domFirstSaved.recentRows[0] }));

      // 详情合并后超过 2000 字上限拒绝
      await hideToastForShot();
      const rawBeforeTooLong = readNotesFile(projA).raw;
      await setDetailInput('超'.repeat(2000));
      await clickDetailSave();
      await sleep(100);
      const domTooLong = await grabDom();
      const nonstdAfterLimit = findNoteItem(projA, A_NONSTD_REL).item;
      check(domTooLong.detail.error === '该工程备注超过 2000 字上限，请到主窗口整理后再添加' && domTooLong.detail.cardNeed === true && domTooLong.detail.inputInvalid === true &&
        domTooLong.activeEl === 'qn-detail-input' && domTooLong.detail.open === true && domTooLong.detail.inputValue.length === 2000 &&
        readNotesFile(projA).raw === rawBeforeTooLong && nonstdAfterLimit.note === firstNoteText,
        '详情追加快照超过 2000 字上限：内联提示、红框聚焦、保留输入、不写文件', JSON.stringify({ err: domTooLong.detail.error, need: domTooLong.detail.cardNeed, invalid: domTooLong.detail.inputInvalid, active: domTooLong.activeEl, len: domTooLong.detail.inputValue.length }));
      // 离开详情清空超限草稿，回到快捷打开列表
      await qjs('document.getElementById("qn-detail-back").click(); true');
      await sleep(120);
      const domAfterDetailSuite = await grabDom();
      check(domAfterDetailSuite.detail.open === false && domAfterDetailSuite.activeTab === 'open' && domAfterDetailSuite.detail.inputValue === '' && domAfterDetailSuite.quickRows.length === 9 && domAfterDetailSuite.openFilter === 'all',
        '离开详情后未保存超限草稿清除并回到快捷打开全部列表', JSON.stringify({ open: domAfterDetailSuite.detail.open, filter: domAfterDetailSuite.openFilter, rows: domAfterDetailSuite.quickRows.length }));
    }

    /* ---------- 详情导航 / Space / 关闭重开清详情+筛选 / 文件改名/项目切换安全退出 / 缺 mtime 兜底 ---------- */
    {
      await ensurePanelOpen();
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '导航测试前恢复 AE 当前打开', 5000);
      await sleep(160);
      if ((await qjs('window.__qn.tab()')) !== 'open') await switchTabReal('open');
      let domN = await grabDom();
      if (domN.openFilter !== 'all') {
        await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="all"]\').click(); true');
        await sleep(60);
      }
      // 详情内 Space 不触发球 toggle / 不关闭 / 不清空；打开详情不自动聚焦 textarea
      await clickRelRow(A_C4D_REL, '#qn-open-list .qn-q-row');
      await sleep(120);
      let domSpace = await grabDom();
      check(domSpace.detail.open === true && domSpace.detail.inputValue === '' && domSpace.activeEl !== 'qn-detail-input' && domSpace.activeEl !== 'qn-note-input' && domSpace.activeEl !== 'qn-detail-save' && domSpace.activeEl !== 'qn-detail-open',
        '打开详情不自动聚焦输入框/按钮（焦点已从速记 textarea 释放）', JSON.stringify({ active: domSpace.activeEl }));
      sendRealSpaceNow();
      await sleep(90);
      domSpace = await grabDom();
      check((await qstate()).panelOpen === true && domSpace.detail.open === true && domSpace.detailViewVisible === true && domSpace.detail.inputValue === '' && domSpace.detail.error === '' && domSpace.toast === '',
        '详情页按 Space 不触发球 toggle、不关闭面板、不误触按钮/清空详情输入', JSON.stringify({ open: (await qstate()).panelOpen, detail: domSpace.detail.open, value: domSpace.detail.inputValue, error: domSpace.detail.error, active: domSpace.activeEl }));
      await setDetailInput('详情未保存-空格测试');
      // 详情未保存输入 + 四种关闭方式（关闭按钮 / 快捷键 / 点球 / 点面板外透明空白）后重开：清详情、筛选回全部
      async function prepDirtyDetail() {
        let dd = await grabDom();
        if (!dd.panelHidden && !dd.detail.open) {
          if (dd.activeTab !== 'open') await switchTabReal('open');
          dd = await grabDom();
          if (dd.openFilter !== 'key') {
            await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="key"]\').click(); true');
            await sleep(70);
          }
          await clickRelRow(A_C4D_REL, '#qn-open-list .qn-q-row');
          await sleep(110);
        }
        await setDetailInput('关闭前未保存详情草稿');
      }
      const closeWays = [];
      // 1) 关闭按钮
      await prepDirtyDetail();
      await qjs('document.getElementById("qn-close-btn").click(); true');
      await waitFor(async () => (await qstate()).panelOpen === false, '详情中点击关闭按钮收起面板', 3000).catch(() => {});
      closeWays.push({ way: 'close-btn', closed: (await qstate()).panelOpen === false });
      // 2) 全局快捷键 toggle
      await openPanelViaShortcut();
      await prepDirtyDetail();
      tray.triggerActiveShortcut();
      await waitFor(async () => (await qstate()).panelOpen === false, '详情中快捷键收起面板', 3000).catch(() => {});
      closeWays.push({ way: 'shortcut', closed: (await qstate()).panelOpen === false });
      // 3) 点击球（面板打开时点球 toggle 收起）
      await openPanelViaShortcut();
      await prepDirtyDetail();
      await clickBallReal();
      await waitFor(async () => (await qstate()).panelOpen === false, '详情中点击球收起面板', 4000).catch(() => {});
      closeWays.push({ way: 'ball', closed: (await qstate()).panelOpen === false });
      // 4) 点击面板外透明空白
      await openPanelViaShortcut();
      await prepDirtyDetail();
      const blankPt = await pjs('(function(){ var p=document.getElementById("qn-panel").getBoundingClientRect(); var W=window.innerWidth,H=window.innerHeight; for(var y=1;y<H;y+=2){ for(var x=1;x<W;x+=2){ var inP=x>=p.left&&x<=p.right&&y>=p.top&&y<=p.bottom; if(!inP) return {x:x,y:y}; } } return null; })()');
      let outsideClosed = false;
      if (blankPt) {
        sendPanelInput({ type: 'mouseMove', x: blankPt.x, y: blankPt.y });
        sendPanelInput({ type: 'mouseDown', x: blankPt.x, y: blankPt.y, button: 'left', clickCount: 1 });
        sendPanelInput({ type: 'mouseUp', x: blankPt.x, y: blankPt.y, button: 'left', clickCount: 1 });
        await waitFor(async () => (await qstate()).panelOpen === false, '详情中点面板外空白收起', 4000).catch(() => {});
        outsideClosed = (await qstate()).panelOpen === false;
      }
      closeWays.push({ way: 'outside', closed: outsideClosed, blankPt });
      check(closeWays.length === 4 && closeWays.every(w => w.closed), '详情页四种收起方式（关闭按钮 / Ctrl+Alt+P 快捷键 / 点击球 / 点面板外空白）均收起面板', JSON.stringify(closeWays));
      // 重开：回到页签列表不残留详情，筛选重置为全部，详情输入清空
      await openPanelViaShortcut();
      const domReopenAfterClose = await grabDom();
      check(domReopenAfterClose.panelHidden === false && domReopenAfterClose.activeTab === 'open' && domReopenAfterClose.detail.open === false && domReopenAfterClose.tabs.detailOpen === false &&
        domReopenAfterClose.detailViewVisible === false && domReopenAfterClose.openFilter === 'all' && domReopenAfterClose.quickRows.length === 9 &&
        domReopenAfterClose.filters[0].pressed === true && domReopenAfterClose.detail.inputValue === '' && domReopenAfterClose.footerVisible === true && domReopenAfterClose.detailActsVisible === false,
        '关闭重开：详情不残留，筛选回「全部」，列表 9 条完整显示，详情未保存输入清空', JSON.stringify({ tabs: domReopenAfterClose.tabs, filter: domReopenAfterClose.openFilter, detail: domReopenAfterClose.detail.open, input: domReopenAfterClose.detail.inputValue }));

      // 详情打开期间工程文件被改名：下一次快照刷新安全退出并提示，不崩溃
      await clickRelRow(A_BL_CG_REL, '#qn-open-list .qn-q-row');
      await sleep(120);
      const blBefore = await grabDom();
      check(blBefore.detail.open === true && blBefore.detail.relPath === winRel(A_BL_CG_REL) && blBefore.detail.nowHidden === true, '改名安全退出测试前打开 A_BL_CG 详情');
      const blFull = relToFull(projA, A_BL_CG_REL);
      const blGone = blFull + '.renamed-test';
      let renamed = false;
      try {
        fs.renameSync(blFull, blGone);
        renamed = true;
        writeStatus('ae', relToFull(projA, A_ALT_REL), Date.now());
        await waitFor(async () => { const s = await qstate(); return !!(s && s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.fileName === '星河汽车_AE_备选合成_V01_凯文.aep'); }, '改名后触发状态刷新', 5000);
        await waitFor(async () => { const d = await grabDom(); return d.detail.open === false; }, '详情工程消失后安全退出', 4000).catch(() => {});
        const domGone = await grabDom();
        check(domGone.panelHidden === false && domGone.detail.open === false && domGone.tabs.detailOpen === false && domGone.detailViewVisible === false &&
          domGone.activeTab === 'open' && domGone.quickRows.length === 8 && !domGone.quickRows.some(q => q.relPath === winRel(A_BL_CG_REL)) &&
          domGone.toast.indexOf('工程文件已不存在或已变更') >= 0 && domGone.toastErr === true,
          '详情打开期间工程文件被改名：快照刷新后安全退出详情回列表，toast 提示文件已不存在或已变更，不崩溃', JSON.stringify({ detail: domGone.detail.open, rows: domGone.quickRows.length, toast: domGone.toast, toastErr: domGone.toastErr }));
      } finally {
        if (renamed) { try { fs.renameSync(blGone, blFull); } catch (e) {} }
        writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
        await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae' && s.currentOpen.fileName === '星河汽车_AE_主合成_V05_凯文.aep', '恢复改名文件与当前打开 A 主工程', 6000).catch(() => {});
        await sleep(200);
      }
      const domRestored = await grabDom();
      check(domRestored.quickRows.length === 9 && domRestored.quickRows.some(q => q.relPath === winRel(A_BL_CG_REL)), '恢复被改名工程文件后列表恢复 9 条', JSON.stringify({ rows: domRestored.quickRows.length }));

      // 缺 mtime（stat 失败 0/空）兜底：快捷打开行显示「修改于 —」，详情修改时间显示「—」且不崩溃
      // 修改本地状态后同步点击筛选触发重绘（同一 JS 任务内完成，避免外部状态刷新在两次 qjs 之间插入覆盖测试注入值）
      const mutatedInfo = await qjs('(function(){ var st=window.__qn.getState(); if(!st) return {ok:false}; var q=st.quickOpen.find(function(x){return String(x.relPath).toLowerCase()===' + JSON.stringify(winRel(A_C4D_REL).toLowerCase()) + ';}); if(q){ q.mtimeLabel=""; q.mtimeMs=0; } var e=st.engineering.find(function(x){return String(x.relPath).toLowerCase()===' + JSON.stringify(winRel(A_C4D_REL).toLowerCase()) + ';}); if(e){ e.mtimeLabel=""; e.mtimeMs=0; } var f=document.querySelector(\'#qn-open-filters [data-qn-filter="all"]\'); if(f) f.click(); var rows=document.querySelectorAll("#qn-open-list .qn-q-row"); var sub=null; var want=' + JSON.stringify(winRel(A_C4D_REL).toLowerCase()) + '; for(var i=0;i<rows.length;i++){ if(String(rows[i].dataset.relPath||"").toLowerCase()===want){ var s=rows[i].querySelector(".qn-q-row-sub"); sub=s?s.textContent:null; break; } } return {ok:!!(q&&e), rev:st.rev, sub:sub}; })()');
      const mutated = !!mutatedInfo.ok;
      await sleep(70);
      check(mutated === true && mutatedInfo.sub === '修改于 —', '快捷打开行缺 mtime（0/空）时第二行兜底显示「修改于 —」', JSON.stringify({ sub: mutatedInfo.sub }));
      // 同一同步脚本内重新置缺 mtime 并打开详情，避免异步状态刷新把测试用临时变更覆盖后再断言
      const noMtimeDetailNow = await qjs('(function(){ var st=window.__qn.getState(); if(!st) return {ok:false}; var e=st.engineering.find(function(x){return String(x.relPath).toLowerCase()===' + JSON.stringify(winRel(A_C4D_REL).toLowerCase()) + ';}); if(!e) return {ok:false, why:"no-eng"}; e.mtimeLabel=""; e.mtimeMs=0; window.__qn.openDetail(' + JSON.stringify(winRel(A_C4D_REL)) + ', "open"); var detail=window.__qn.detail() || {}; return { ok:true, mtime: document.getElementById("qn-detail-mtime").textContent, name: document.getElementById("qn-detail-name").textContent, detailOpen: detail.open === true, panelHidden: document.getElementById("qn-panel").hidden }; })()');
      check(noMtimeDetailNow && noMtimeDetailNow.ok === true && noMtimeDetailNow.detailOpen === true && noMtimeDetailNow.mtime === '—' && noMtimeDetailNow.name === '产品镜头 · V03' && noMtimeDetailNow.panelHidden === false,
        '详情缺 mtime 时修改时间兜底显示「—」，其余信息正常不崩溃', JSON.stringify(noMtimeDetailNow));
      // 切项目强制重建快照恢复 mtime；切回 A 并复位到速记页（RC39：宿主状态切换驱动内容项目切换）
      await chooseActive(projB);
      writeStatus('ae', relToFull(projB, B_MAIN_REL), Date.now());
      await waitQState(s => s.active && s.active.id === 'P202' && s.contentProject && s.contentProject.id === 'P202', '恢复 mtime 前切到 B 并切内容项目', 5000);
      await sleep(180);
      await chooseActive(projA);
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.active && s.active.id === 'P201' && s.contentProject && s.contentProject.id === 'P201', '恢复 mtime 后切回 A', 5000);
      await sleep(240);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      const domMtimeRestored = await grabDom();
      const restoredRow = domMtimeRestored.quickRows.find(r => r.relPath === winRel(A_C4D_REL));
      check(domMtimeRestored.detail.open === false && domMtimeRestored.activeTab === 'open' && domMtimeRestored.openFilter === 'all' &&
        !!restoredRow && restoredRow.sub.indexOf('修改于 ') === 0 && restoredRow.sub.indexOf('—') < 0 && domMtimeRestored.quickRows.length === 9,
        '切项目重建快照后 mtime 恢复、详情/筛选清空、列表恢复 9 条', JSON.stringify({ sub: restoredRow && restoredRow.sub, filter: domMtimeRestored.openFilter, detail: domMtimeRestored.detail.open }));
    }

    /* ---------- 主题 / 强调色真实截图 + 布局溢出审计（含长项目名/长工程名/长备注/大字号） ---------- */
    {
      // 恢复 A + 当前打开 A 主工程，面板打开
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await sleep(200);
      // 上一步「全部项目」会把主窗口 show/focus 到前台；等焦点事件落定后再打开速记面板，
      // 否则球窗口刚 focus 又可能被主窗口延迟抢焦点触发 blur 自动收起，造成主题截图拍到关闭态。
      await sleep(260);
      if (!(await qstate()).panelOpen) await openPanelViaShortcut();
      await sleep(160);
      if (!(await qstate()).panelOpen) await openPanelViaShortcut();
      await waitQState(s => s.panelOpen === true, '主题截图前速记面板保持打开');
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
          if (!(await qstate()).panelOpen) await ensurePanelOpen();
          if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
          const dom = await grabDom();
          const bg = await qjs('getComputedStyle(document.getElementById("qn-panel")).backgroundColor');
          const ac = await qjs('getComputedStyle(document.getElementById("qn-panel")).getPropertyValue("--qn-accent").trim()');
          bgSeen[theme] = bgSeen[theme] || bg;
          accentSeen[accent] = accentSeen[accent] || ac;
          check(dom.theme === theme && dom.accent === accent && dom.app.theme === theme && dom.app.accent === accent,
            '外观跟随主程序：' + theme + ' / ' + accent + ' 应用到速记面板', JSON.stringify({ domTheme: dom.theme, domAccent: dom.accent, bg, ac }));
          const audit = await auditLayout(theme + '_' + accent);
          check(audit.ok && audit.activeTab === 'note' && audit.panelNoVerticalOverflow && audit.panelNoHorizontalOverflow && audit.footerVisible === false &&
            audit.noteBoxWithinPanel && audit.textarea && audit.textarea.withinPanel && audit.recentCount === 3 && audit.legacyChipCount === 0 && audit.legacyTagCount === 0 && audit.peekCount === 0 &&
            audit.recentSummaryAlign && audit.recentSummaryAlign.visible && audit.recentSummaryAlign.aligned && audit.recentSummaryAlign.paddingLeft === '0px' && audit.recentSummaryAlign.textAlign !== 'center',
            '速记页布局审计（' + theme + '/' + accent + '）：无横向/纵向溢出、底栏隐藏、无旧胶囊、速记框/最近备注在面板内、备注摘要与工程名左对齐无额外缩进',
            JSON.stringify({ over: audit.over, panelScrollHeight: audit.panelScrollHeight, panelClientHeight: audit.panelClientHeight, footerVisible: audit.footerVisible, textarea: audit.textarea, recentCount: audit.recentCount, recentSummaryAlign: audit.recentSummaryAlign }));
          await hideToastForShot();
          await sleep(80);
          const shot = await capturePanelPng('quicknote-' + theme + '-' + accent + '.png');
          check(shot.bytes > 2000 && shot.width > 360, '真实截图：' + theme + ' / ' + accent, JSON.stringify(shot));
          if (accent === 'jade') {
            const recentShot = await capturePanelPng('quicknote-recent-' + theme + '.png');
            check(recentShot.bytes > 2000 && recentShot.width > 360, '最近备注新卡片异常截图：' + theme + ' / ' + accent, JSON.stringify(recentShot));
            /* RC36：面板阴影不被透明窗口边界裁切 —— 窗口边界 alpha + 白底合成四边无切割线 */
            await hideToastForShot();
            await sleep(120);
            const panelCap = await capturePanelImage();
            const panelShadow = await shadowNotClipped(panelCap, 'quicknote-white-panel-' + theme + '.png', 'panel/' + theme);
            details['whitePanel_' + theme] = panelShadow;
            check(panelShadow.pass, '白色背景：面板阴影四边无裁切线（' + theme + '；透明边界 alpha ≤ 2 且白底四边 ≥ 250）',
              JSON.stringify({ alpha: panelShadow.alpha, white: panelShadow.white }));
            /* 切换项目弹层（--qn-shadow-pop）展开时阴影同样完整落在窗口留边内（面板不再 overflow:hidden 裁切） */
            await qjs('document.getElementById("qn-switch-btn").click(); true');
            await sleep(220);
            const menuOpen = await qjs('(function(){ var m=document.getElementById("qn-switch-menu"); return !!(m && !m.hidden && m.children.length > 0); })()');
            const menuCap = await capturePanelImage();
            const menuShadow = await shadowNotClipped(menuCap, 'quicknote-white-panel-menu-' + theme + '.png', 'menu/' + theme);
            details['whitePanelMenu_' + theme] = Object.assign({ menuOpen: menuOpen }, menuShadow);
            check(menuOpen === true && menuShadow.pass, '白色背景：切换项目弹层阴影四边无裁切线（' + theme + '）',
              JSON.stringify({ menuOpen: menuOpen, alpha: menuShadow.alpha, white: menuShadow.white }));
            await qjs('document.getElementById("qn-switch-btn").click(); true');
            await sleep(160);
            const menuClosed = await qjs('(function(){ var m=document.getElementById("qn-switch-menu"); return !!(m && m.hidden); })()');
            check(menuClosed === true, '阴影截图后收起切换项目弹层恢复面板原状');
          }
          // 同一外观下审计快捷打开页（固定筛选行 + 固定底栏 + 列表内部滚动 + 单行省略）；浅/深各输出一张快捷打开页截图
          const domOpen = await switchTabReal('open');
          check(domOpen.activeTab === 'open' && domOpen.tabs.openSelected === true && domOpen.openPanelHidden === false && domOpen.notePanelHidden === true && domOpen.footerVisible === true,
            '快捷打开页页签生效（' + theme + '/' + accent + '）', JSON.stringify(domOpen.tabs));
          const auditOpen = await auditLayout(theme + '_' + accent + '_open');
          check(auditOpen.ok && auditOpen.activeTab === 'open' && auditOpen.panelNoVerticalOverflow && auditOpen.panelNoHorizontalOverflow &&
            auditOpen.footerVisible && auditOpen.footerWithinPanel && auditOpen.footerInViewport && auditOpen.footerBottomLeInnerHeight &&
            auditOpen.openScrollWithinPanel && auditOpen.openScrollAboveFooter && auditOpen.openScrollNoHorizontalOverflow &&
            auditOpen.filters.visible && auditOpen.filters.withinPanel && auditOpen.filters.aboveOpenScroll && auditOpen.filters.noHorizontalOverflow && auditOpen.filters.allButtonsWithinRow &&
            auditOpen.filters.sortVisible && auditOpen.filters.sortWithinRow && auditOpen.quickCount === 9 && auditOpen.legacyTagCount === 0 && auditOpen.legacyChipCount === 0 &&
            auditOpen.qName && auditOpen.qName.textOverflow === 'ellipsis' && auditOpen.qSub && auditOpen.qSub.textOverflow === 'ellipsis' && auditOpen.pathEllipsis && auditOpen.pathEllipsis.textOverflow === 'ellipsis',
            '快捷打开页布局审计（' + theme + '/' + accent + '）：无溢出、筛选行在列表上方完整可见、底栏在视口内、全部 9 条列表在底栏上方滚动且名称/子行/目录单行省略',
            JSON.stringify({ over: auditOpen.over, panelScrollHeight: auditOpen.panelScrollHeight, panelClientHeight: auditOpen.panelClientHeight, footerRect: auditOpen.footerRect, openScroll: auditOpen.openScroll, openScrollAboveFooter: auditOpen.openScrollAboveFooter, filters: auditOpen.filters, quickCount: auditOpen.quickCount, qName: auditOpen.qName, pathEllipsis: auditOpen.pathEllipsis }));
          if (accent === 'jade') {
            await hideToastForShot();
            await sleep(80);
            const openShot = await capturePanelPng('quicknote-open-' + theme + '.png');
            check(openShot.bytes > 2000 && openShot.width > 360, '快捷打开页真实截图：' + theme + ' / ' + accent, JSON.stringify(openShot));
            if (theme === 'light') {
              // 浅色下输出测试 / 普通筛选截图并验证筛选后的列表与 aria-pressed
              await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="test"]\').click(); true');
              await sleep(100);
              const openTestDom = await grabDom();
              check(openTestDom.openFilter === 'test' && openTestDom.quickRows.length === 1 && openTestDom.quickRows[0].relPath === winRel(A_TEST_REL) &&
                openTestDom.quickRows[0].displayName === '预演小样 · V01' && openTestDom.quickRows[0].markClass === 'mark-test' && openTestDom.quickRows[0].softTitle === 'After Effects' &&
                openTestDom.filterPressed.length === 1 && openTestDom.filterPressed[0] === 'test' && openTestDom.openEmptyHidden === true && openTestDom.filterRowVisible === true,
                '筛选「测试」：仅测试工程 1 条（烧瓶标记 + 简化名），aria-pressed 仅测试选中', JSON.stringify({ filter: openTestDom.openFilter, rows: openTestDom.quickRows, pressed: openTestDom.filterPressed }));
              await hideToastForShot();
              await sleep(80);
              const testShot = await capturePanelPng('quicknote-open-test-light.png');
              check(testShot.bytes > 2000 && testShot.width > 360, '快捷打开测试筛选真实截图已保存', JSON.stringify(testShot));
              await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="normal"]\').click(); true');
              await sleep(100);
              const openNormalDom = await grabDom();
              check(openNormalDom.openFilter === 'normal' && openNormalDom.quickRows.length === 3 &&
                JSON.stringify(openNormalDom.quickRows.map(r => r.relPath)) === JSON.stringify([A_PR_REL, A_BL_CG_REL, A_PR_OLD_REL].map(winRel)) &&
                openNormalDom.quickRows.some(r => r.relPath === winRel(A_PR_REL) && r.displayName === '预告版 · V02' && r.softTitle === 'Premiere Pro' && r.markClass === 'mark-none' && r.markTitle === '普通工程') &&
                openNormalDom.quickRows.some(r => r.relPath === winRel(A_BL_CG_REL) && r.displayName === '灯光 · V02' && r.softTitle === 'Blender' && r.markClass === 'mark-none') &&
                openNormalDom.quickRows.some(r => r.relPath === winRel(A_PR_OLD_REL) && r.displayName === '花絮剪辑 · V03' && r.softTitle === 'Premiere Pro' && r.markClass === 'mark-none') &&
                openNormalDom.filterPressed.length === 1 && openNormalDom.filterPressed[0] === 'normal' && openNormalDom.openEmptyHidden === true,
                '筛选「普通」：仅普通工程 3 条（PR/BL/旧 PR 简化名 + 软件图标 + 普通空心圆标记）', JSON.stringify({ filter: openNormalDom.openFilter, rows: openNormalDom.quickRows.map(r => ({ rel: r.relPath, name: r.displayName, soft: r.softTitle, mark: r.markClass })), pressed: openNormalDom.filterPressed }));
              await hideToastForShot();
              await sleep(80);
              const normalShot = await capturePanelPng('quicknote-open-normal-light.png');
              check(normalShot.bytes > 2000 && normalShot.width > 360, '快捷打开普通筛选真实截图已保存', JSON.stringify(normalShot));
              await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="all"]\').click(); true');
              await sleep(100);
              const openResetDom = await grabDom();
              check(openResetDom.openFilter === 'all' && openResetDom.quickRows.length === 9 && openResetDom.filterPressed.length === 1 && openResetDom.filterPressed[0] === 'all',
                '筛选点回「全部」恢复 9 条列表', JSON.stringify({ filter: openResetDom.openFilter, rows: openResetDom.quickRows.length, pressed: openResetDom.filterPressed }));
            }
          }
          await switchTabReal('note');
        }
      }
      details.themeAudit = { backgrounds: bgSeen, accents: accentSeen };
      check(bgSeen.light !== bgSeen.dark && bgSeen.light && bgSeen.dark, '浅色 / 深色面板背景随主题切换', JSON.stringify(bgSeen));
      check(new Set(Object.values(accentSeen)).size === 3, 'jade / indigo / graphite 三种强调色令牌各不相同', JSON.stringify(accentSeen));

      // 工程详情真实截图与布局审计：浅/深 × 有备注（当前打开主工程）/ 无备注（非当前重点工程）
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard"})');
      await waitFor(async () => { const s = await qstate(); return s && s.appearance && s.appearance.theme === 'light' && s.appearance.accent === 'jade'; }, '详情截图前恢复浅色 jade', 4000);
      await sleep(260);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      if ((await qstate()).active.id !== 'P201') { await chooseActive(projA); await waitQState(s => s.active && s.active.id === 'P201', '详情截图前激活 A 项目', 4000); }
      writeStatus('ae', relToFull(projA, A_MAIN_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.host === 'ae', '详情截图前当前打开 A 主工程', 5000);
      await sleep(180);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      await switchTabReal('open');
      let dd = await grabDom();
      if (dd.openFilter !== 'all') {
        await qjs('document.querySelector(\'#qn-open-filters [data-qn-filter="all"]\').click(); true');
        await sleep(80);
      }
      const mainNoteItem = findNoteItem(projA, A_MAIN_REL);
      const mainRowClick = await clickRelRow(A_MAIN_REL, '#qn-open-list .qn-q-row');
      await sleep(150);
      const domDetailMain = await grabDom();
      const dm = domDetailMain.detail;
      check(!!mainRowClick && mainRowClick.ok && dm.open === true && dm.origin === 'open' && dm.backLabel === '‹ 返回快捷打开' && dm.crumb === '工程详情' &&
        dm.name === '主合成 · V05' && dm.fileName === '星河汽车_AE_主合成_V05_凯文.aep' && dm.fileTitle === '星河汽车_AE_主合成_V05_凯文.aep' &&
        dm.markClass === 'mark-main' && dm.markTitle === '主工程' && dm.markHasSvg === true && dm.nowHidden === false && dm.nowText === '打开中' &&
        dm.kind === 'After Effects · .aep' && dm.softTitle === 'After Effects' && dm.mtime !== '—' && dm.mtime.length > 0 &&
        sameRel(dm.rel, A_MAIN_REL) && path.resolve(dm.relTitle) === path.resolve(relToFull(projA, A_MAIN_REL)) &&
        dm.noteText === String(mainNoteItem.item.note).replace(/\r\n?/g, '\n') && dm.noteEmpty === false &&
        /^最近更新 \d{2}-\d{2} \d{2}:\d{2}$/.test(dm.noteTime) && dm.placeholder === '继续写备注…' && dm.inputHeight === 58 && dm.inputValue === '' &&
        dm.softSrc && !dm.softEmpty,
        '浅色工程详情（有备注/当前打开主工程）：标题区、元信息、工程备注合一卡片与固定操作区内容正确',
        JSON.stringify({ name: dm.name, file: dm.fileName, mark: dm.markClass, nowHidden: dm.nowHidden, kind: dm.kind, mtime: dm.mtime, noteTime: dm.noteTime, relTitle: dm.relTitle, soft: dm.softTitle }));
      const auditDetailLight = await auditLayout('detail_light_note');
      check(auditDetailLight.ok && auditDetailLight.activeTab === 'open' && auditDetailLight.activeDetail === true && auditDetailLight.tabs.detailOpen === true && auditDetailLight.tabs.detailHidden === false &&
        auditDetailLight.panelNoVerticalOverflow && auditDetailLight.panelNoHorizontalOverflow && auditDetailLight.footerRequired === false && auditDetailLight.footerVisible === false &&
        auditDetailLight.detail.topVisible && auditDetailLight.detail.topWithinPanel && auditDetailLight.detail.topAboveScroll &&
        auditDetailLight.detail.actsVisible && auditDetailLight.detail.actsWithinPanel && auditDetailLight.detail.actsInViewport && auditDetailLight.detail.actsBelowScroll &&
        auditDetailLight.detail.scrollWithinPanel && auditDetailLight.detail.scrollNoHorizontalOverflow &&
        auditDetailLight.detail.name && auditDetailLight.detail.name.textOverflow === 'ellipsis' && auditDetailLight.detail.name.whiteSpace === 'nowrap' &&
        auditDetailLight.detail.file && auditDetailLight.detail.file.textOverflow === 'ellipsis' && auditDetailLight.detail.file.whiteSpace === 'nowrap' &&
        auditDetailLight.detail.rel && auditDetailLight.detail.rel.textOverflow === 'ellipsis' && auditDetailLight.detail.rel.whiteSpace === 'nowrap' &&
        auditDetailLight.detail.noteFull && auditDetailLight.detail.noteFull.visible && auditDetailLight.legacyTagCount === 0,
        '工程详情页布局审计（浅色）：无溢出、顶部返回行与底部 2×2 操作区固定可见、名称/文件名/路径单行省略、列表底栏隐藏',
        JSON.stringify({ over: auditDetailLight.over, detail: auditDetailLight.detail, tabs: auditDetailLight.tabs }));
      await hideToastForShot();
      await sleep(80);
      const detailLightShot = await capturePanelPng('quicknote-detail-light-note.png');
      check(detailLightShot.bytes > 2000 && detailLightShot.width > 360, '工程详情浅色有备注真实截图已保存', JSON.stringify(detailLightShot));

      await mjs('window.api.setUiSettings({theme:"dark",accent:"jade",fontSize:"standard",density:"standard"})');
      await waitFor(async () => { const s = await qstate(); return s && s.appearance && s.appearance.theme === 'dark' && s.appearance.accent === 'jade'; }, '详情截图切换深色', 4000);
      await sleep(260);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      const domDetailDark = await grabDom();
      check(domDetailDark.theme === 'dark' && domDetailDark.accent === 'jade' && domDetailDark.detail.open === true && domDetailDark.detail.relPath === winRel(A_MAIN_REL) &&
        domDetailDark.tabs.detailOpen === true && domDetailDark.detailViewVisible === true && domDetailDark.openPanelHidden === true && domDetailDark.notePanelHidden === true &&
        domDetailDark.footerVisible === false && domDetailDark.detailActsVisible === true && domDetailDark.detailTopVisible === true,
        '切换深色后工程详情保持打开（头部/页签保留、列表与速记内容隐藏、底部操作区可见）', JSON.stringify({ theme: domDetailDark.theme, detail: domDetailDark.detail.open, ref: domDetailDark.detail.relPath }));
      const auditDetailDark = await auditLayout('detail_dark_note');
      check(auditDetailDark.ok && auditDetailDark.activeDetail === true && auditDetailDark.panelNoVerticalOverflow && auditDetailDark.panelNoHorizontalOverflow && auditDetailDark.theme === 'dark' &&
        auditDetailDark.detail.topVisible && auditDetailDark.detail.topWithinPanel && auditDetailDark.detail.topAboveScroll &&
        auditDetailDark.detail.actsVisible && auditDetailDark.detail.actsWithinPanel && auditDetailDark.detail.actsInViewport && auditDetailDark.detail.actsBelowScroll,
        '工程详情页布局审计（深色）：无溢出、顶部返回与底部操作区固定可见', JSON.stringify({ over: auditDetailDark.over, detail: auditDetailDark.detail }));
      await hideToastForShot();
      await sleep(80);
      const detailDarkShot = await capturePanelPng('quicknote-detail-dark-note.png');
      check(detailDarkShot.bytes > 2000 && detailDarkShot.width > 360, '工程详情深色有备注真实截图已保存', JSON.stringify(detailDarkShot));

      // 返回列表 → 打开无备注工程 A_BL（非当前，重点标记，非标准 _BL_ 文件名显示为原 stem）
      await pressEscapeOnceReal(220);
      let domAfterEscDetail = await grabDom();
      check(domAfterEscDetail.detail.open === false && domAfterEscDetail.activeTab === 'open' && domAfterEscDetail.detailViewVisible === false && domAfterEscDetail.footerVisible === true &&
        (await qstate()).panelOpen === true && domAfterEscDetail.quickRows.length === 9 && domAfterEscDetail.openFilter === 'all',
        '详情页 Esc 仅返回来源快捷打开列表（不关面板、不残留详情）', JSON.stringify({ detail: domAfterEscDetail.detail.open, tab: domAfterEscDetail.activeTab, rows: domAfterEscDetail.quickRows.length }));
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard"})');
      await waitFor(async () => { const s = await qstate(); return s && s.appearance && s.appearance.theme === 'light' && s.appearance.accent === 'jade'; }, '无备注详情切回浅色', 4000);
      await sleep(240);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      const blRowClick = await clickRelRow(A_BL_REL, '#qn-open-list .qn-q-row');
      await sleep(140);
      const domDetailEmpty = await grabDom();
      const de = domDetailEmpty.detail;
      check(!!blRowClick && blRowClick.ok && de.open === true && de.origin === 'open' &&
        de.name === '星河汽车_BL_灯光_V02_凯文' && de.fileName === '星河汽车_BL_灯光_V02_凯文.blend' && de.fileTitle === '星河汽车_BL_灯光_V02_凯文.blend' &&
        de.markClass === 'mark-key' && de.markTitle === '重点' && de.nowHidden === true && de.kind === 'Blender · .blend' && de.softTitle === 'Blender' &&
        de.mtime !== '—' && de.noteText === '还没有备注，在下面写一条。' && de.noteEmpty === true && de.noteTime === '' &&
        de.placeholder === '写备注…' && de.inputValue === '' && de.inputHeight === 58 && de.error === '',
        '浅色工程详情（无备注/非当前/非标准 _BL_ 文件名）：显示原文件名、重点标记、空备注占位「写备注…」且最近更新为空',
        JSON.stringify({ name: de.name, file: de.fileName, mark: de.markClass, kind: de.kind, soft: de.softTitle, noteText: de.noteText, noteTime: de.noteTime, placeholder: de.placeholder }));
      const auditDetailEmpty = await auditLayout('detail_light_empty');
      check(auditDetailEmpty.ok && auditDetailEmpty.activeDetail === true && auditDetailEmpty.panelNoVerticalOverflow && auditDetailEmpty.panelNoHorizontalOverflow &&
        auditDetailEmpty.detail.topVisible && auditDetailEmpty.detail.topWithinPanel && auditDetailEmpty.detail.topAboveScroll &&
        auditDetailEmpty.detail.actsVisible && auditDetailEmpty.detail.actsWithinPanel && auditDetailEmpty.detail.actsInViewport && auditDetailEmpty.detail.actsBelowScroll &&
        auditDetailEmpty.detail.scrollWithinPanel && auditDetailEmpty.detail.scrollNoHorizontalOverflow,
        '工程详情页布局审计（浅色无备注）：无溢出、返回行与底部 2×2 固定可见', JSON.stringify({ over: auditDetailEmpty.over, detail: auditDetailEmpty.detail }));
      await hideToastForShot();
      await sleep(80);
      const detailEmptyLightShot = await capturePanelPng('quicknote-detail-light-empty.png');
      check(detailEmptyLightShot.bytes > 2000 && detailEmptyLightShot.width > 360, '工程详情浅色无备注真实截图已保存', JSON.stringify(detailEmptyLightShot));

      await mjs('window.api.setUiSettings({theme:"dark",accent:"jade",fontSize:"standard",density:"standard"})');
      await waitFor(async () => { const s = await qstate(); return s && s.appearance && s.appearance.theme === 'dark' && s.appearance.accent === 'jade'; }, '无备注详情切深色', 4000);
      await sleep(240);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      await hideToastForShot();
      await sleep(80);
      const detailEmptyDarkShot = await capturePanelPng('quicknote-detail-dark-empty.png');
      check(detailEmptyDarkShot.bytes > 2000 && detailEmptyDarkShot.width > 360, '工程详情深色无备注真实截图已保存', JSON.stringify(detailEmptyDarkShot));
      await qjs('document.getElementById("qn-detail-back").click(); true');
      await sleep(120);
      await switchTabReal('note');

      // 大字号 + 宽松间距 + 长项目名/长工程名/长备注
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"xlarge",density:"relaxed"})');
      const longProj = (await qstate()).projects.find(p => p.id === 'P204');
      await chooseActive(longProj.path);
      await waitQState(s => s.active && s.active.id === 'P204', '切到超长名称项目 P204');
      writeStatus('ae', relToFull(projD, D_LONG_REL), Date.now());
      await waitQState(s => s.currentOpen && s.currentOpen.status === 'active' && s.currentOpen.fileName === '超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文.aep', 'P204 当前打开命中', 6000);
      await sleep(360);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
      const domLong = await grabDom();
      check(domLong.projName.indexOf('超长项目名称') === 0 && domLong.currentText.indexOf('当前工程：超长项目名称_超长工程文件名') >= 0, '长项目名/长工程名在面板内正确显示（CSS 截断处理）');
      check(domLong.recentRows.length === 3 && domLong.quickRows.length === 7 && domLong.tabs.openCount === 7 && domLong.openFilter === 'all' &&
        domLong.filters.length === 5 && JSON.stringify(domLong.filters.map(f => f.filter)) === JSON.stringify(['all', 'main', 'key', 'test', 'normal']) &&
        JSON.stringify(domLong.filters.map(f => f.count)) === JSON.stringify([7, 2, 4, 0, 1]) &&
        domLong.filters[0].pressed === true && domLong.filters.slice(1).every(f => f.pressed === false),
        '长名称项目：最近备注 3 条 + 快捷打开全部 7 条且角标一致，筛选计数 全部7/主工程2/重点4/测试0/普通1', JSON.stringify({ recent: domLong.recentRows.length, quick: domLong.quickRows.length, count: domLong.tabs.openCount, filters: domLong.filters.map(f => ({ filter: f.filter, count: f.count, pressed: f.pressed })) }));
      check(domLong.recentRows[0].relPath === winRel(D_LONG_REL) && domLong.recentRows[1].relPath === winRel(D_KEY_C4D_REL) && domLong.recentRows[2].relPath === winRel(D_ALT_AE_REL) &&
        domLong.recentRows.every(r => r.displayName && r.time && r.summary && r.hasLegacyTag === false && r.markTitle && r.markHasSvg === true) &&
        domLong.recentRows[0].markClass === 'mark-main' && domLong.recentRows[0].markTitle === '主工程' && domLong.recentRows[0].softTitle === 'After Effects' &&
        domLong.recentRows[1].markClass === 'mark-key' && domLong.recentRows[1].markTitle === '重点' && domLong.recentRows[1].softTitle === 'Cinema 4D' &&
        domLong.recentRows[2].markClass === 'mark-none' && domLong.recentRows[2].markTitle === '普通工程' && domLong.recentRows[2].softTitle === 'After Effects',
        '长名称项目最近备注 3 条：新卡片显示简化名/备注时间/摘要/标记/软件图标且无旧胶囊', JSON.stringify(domLong.recentRows.map(r => ({ rel: r.relPath, name: r.displayName, mark: r.markClass, soft: r.softTitle, time: r.time }))));
      const auditLong = await auditLayout('long_xlarge');
      check(auditLong.ok && auditLong.activeTab === 'note' && auditLong.panelNoVerticalOverflow && auditLong.panelNoHorizontalOverflow && auditLong.footerVisible === false &&
        auditLong.noteBoxWithinPanel && auditLong.textarea && auditLong.textarea.withinPanel && auditLong.recentCount === 3 && auditLong.recentWithinPanel && auditLong.legacyTagCount === 0 &&
        auditLong.recentSummaryAlign && auditLong.recentSummaryAlign.visible && auditLong.recentSummaryAlign.aligned && auditLong.recentSummaryAlign.paddingLeft === '0px' && auditLong.recentSummaryAlign.textAlign !== 'center',
        '长项目名 + 长工程名 + 长备注 + xlarge/relaxed 速记页：无溢出、无页脚、速记框与最近备注在面板内、长摘要与工程名左对齐',
        JSON.stringify({ over: auditLong.over, panelScrollHeight: auditLong.panelScrollHeight, panelClientHeight: auditLong.panelClientHeight, footerVisible: auditLong.footerVisible, recentScope: auditLong.recent, recentScrollHeight: auditLong.recentScrollHeight, recentClientHeight: auditLong.recentClientHeight, recentScrollable: auditLong.recentScrollable, textarea: auditLong.textarea, recentSummaryAlign: auditLong.recentSummaryAlign }));
      check(auditLong.projName && auditLong.projName.textOverflow === 'ellipsis' && auditLong.projName.overflowX === 'hidden' && auditLong.projName.whiteSpace === 'nowrap',
        '长项目名使用单行省略截断', JSON.stringify(auditLong.projName));
      check(auditLong.recentSummary && auditLong.recentSummary.textOverflow === 'ellipsis' && auditLong.recentSummary.whiteSpace === 'nowrap',
        '长备注摘要使用单行省略截断（完整内容在 title/悬浮）', JSON.stringify(auditLong.recentSummary));
      check(auditLong.curMain && auditLong.curMain.textOverflow === 'ellipsis' && auditLong.curMain.whiteSpace === 'nowrap',
        '长当前工程行使用单行省略截断', JSON.stringify(auditLong.curMain));
      await hideToastForShot();
      await sleep(80);
      const longShot = await capturePanelPng('quicknote-long-xlarge.png');
      check(longShot.bytes > 2000, '长文本 + 大字号速记页截图已保存', JSON.stringify(longShot));

      // 长名称项目 + xlarge/relaxed 快捷打开页：按修改时间倒序全量列表、筛选计数、简化名/修改时间/软件图标、固定底栏
      const domLongOpen = await switchTabReal('open');
      const longRows = domLongOpen.quickRows;
      const longNames = {
        [winRel(D_LONG_REL)]: '超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文',
        [winRel(D_MAIN_PR_REL)]: 'PR主工程剪辑_客户确认最终版本 · V12',
        [winRel(D_KEY_C4D_REL)]: '超长项目名称_CG三维产品镜头动画_客户确认最终版本_V20_凯文',
        [winRel(D_KEY_BL_REL)]: '超长项目名称_BL灯光渲染输出_客户确认最终版本_V08_凯文',
        [winRel(D_KEY_AE_REL)]: '超长项目名称_AE片头包装动画_客户确认最终版本_V06_凯文',
        [winRel(D_KEY_PR2_REL)]: 'PR花絮短视频剪辑_客户确认最终版本 · V02',
        [winRel(D_ALT_AE_REL)]: '超长项目名称_AE备选合成镜头_客户确认版本_V01_凯文'
      };
      const longMarks = { [winRel(D_LONG_REL)]: 'mark-main', [winRel(D_MAIN_PR_REL)]: 'mark-main', [winRel(D_KEY_C4D_REL)]: 'mark-key', [winRel(D_KEY_BL_REL)]: 'mark-key', [winRel(D_KEY_AE_REL)]: 'mark-key', [winRel(D_KEY_PR2_REL)]: 'mark-key', [winRel(D_ALT_AE_REL)]: 'mark-none' };
      const longSoft = { [winRel(D_LONG_REL)]: 'After Effects', [winRel(D_MAIN_PR_REL)]: 'Premiere Pro', [winRel(D_KEY_C4D_REL)]: 'Cinema 4D', [winRel(D_KEY_BL_REL)]: 'Blender', [winRel(D_KEY_AE_REL)]: 'After Effects', [winRel(D_KEY_PR2_REL)]: 'Premiere Pro', [winRel(D_ALT_AE_REL)]: 'After Effects' };
      const longSub = { [winRel(D_LONG_REL)]: '修改于 12-19 16:30', [winRel(D_MAIN_PR_REL)]: '修改于 12-19 16:20', [winRel(D_KEY_C4D_REL)]: '修改于 12-19 16:10', [winRel(D_KEY_BL_REL)]: '修改于 12-19 16:00', [winRel(D_KEY_AE_REL)]: '修改于 12-19 15:50', [winRel(D_KEY_PR2_REL)]: '修改于 12-19 15:40', [winRel(D_ALT_AE_REL)]: '修改于 12-19 15:30' };
      check(domLongOpen.activeTab === 'open' && longRows.length === 7 && JSON.stringify(longRows.map(r => r.relPath)) === JSON.stringify(D_QUICK_ORDER.map(winRel)) &&
        longRows.every(r => r.displayName === longNames[r.relPath] && r.markClass === longMarks[r.relPath] && r.softTitle === longSoft[r.relPath] && r.sub === longSub[r.relPath] && r.hasLegacyTag === false) &&
        longRows[0].current === true && longRows[0].now === '打开中' && longRows[0].title === '超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文.aep · 当前打开' &&
        longRows.slice(1).every(r => r.current === false && r.now === '' && r.title.indexOf(' · 当前打开') < 0 && r.title.indexOf('.') > 0) &&
        longRows.find(r => r.relPath === winRel(D_MAIN_PR_REL)).title === '超长项目名称_PR主工程剪辑_客户确认最终版本_V12_凯文.prproj',
        '长名称项目快捷打开页：全部 7 条按 mtime 倒序，简化名/标记/软件图标/修改时间与当前打开高亮正确，title 为完整文件名',
        JSON.stringify(longRows.map(r => ({ rel: r.relPath, name: r.displayName, mark: r.markClass, soft: r.softTitle, sub: r.sub, current: r.current, now: r.now, title: r.title }))));
      check(domLongOpen.filters.length === 5 && JSON.stringify(domLongOpen.filters.map(f => f.count)) === JSON.stringify([7, 2, 4, 0, 1]) &&
        domLongOpen.filters[0].pressed === true && domLongOpen.filters.every(f => f.title) &&
        domLongOpen.filterRowVisible === true && domLongOpen.footerVisible === true,
        '长名称项目筛选行 5 个按钮计数 7/2/4/0/1、title 与 aria-pressed 默认全部，筛选行/底栏可见', JSON.stringify(domLongOpen.filters.map(f => ({ filter: f.filter, count: f.count, title: f.title, pressed: f.pressed }))));
      const kindFallback = await qjs('({ xyz: window.__qn.kindLabel("未知工程_客户交付_V01.xyz"), aepx: window.__qn.kindLabel("AEPX工程.aepx"), none: window.__qn.kindLabel("无扩展名工程"), aep: window.__qn.kindLabel("镜头.aep"), pr: window.__qn.kindLabel("剪辑.prproj"), c4d: window.__qn.kindLabel("三维.c4d"), bl: window.__qn.kindLabel("渲染.blend") })');
      check(kindFallback.xyz === '工程文件' && kindFallback.aepx === '工程文件' && kindFallback.none === '工程文件' &&
        kindFallback.aep === 'After Effects · .aep' && kindFallback.pr === 'Premiere Pro · .prproj' && kindFallback.c4d === 'Cinema 4D · .c4d' && kindFallback.bl === 'Blender · .blend',
        '工程类型映射：AE/C4D/Blender/Premiere Pro 带标准扩展名，未知/无扩展名统一回退「工程文件」', JSON.stringify(kindFallback));
      const auditLongOpen = await auditLayout('long_xlarge_open');
      check(auditLongOpen.ok && auditLongOpen.activeTab === 'open' && auditLongOpen.panelNoVerticalOverflow && auditLongOpen.panelNoHorizontalOverflow &&
        auditLongOpen.footerVisible && auditLongOpen.footerWithinPanel && auditLongOpen.footerInViewport && auditLongOpen.footerBottomLeInnerHeight &&
        auditLongOpen.openScrollWithinPanel && auditLongOpen.openScrollAboveFooter && auditLongOpen.openScrollNoHorizontalOverflow &&
        auditLongOpen.openScroll && auditLongOpen.openScroll.scrollable === true &&
        auditLongOpen.filters.visible && auditLongOpen.filters.withinPanel && auditLongOpen.filters.aboveOpenScroll && auditLongOpen.filters.noHorizontalOverflow && auditLongOpen.filters.allButtonsWithinRow && auditLongOpen.filters.sortVisible && auditLongOpen.filters.sortWithinRow &&
        auditLongOpen.quickCount === 7 && auditLongOpen.legacyTagCount === 0 &&
        auditLongOpen.qName && auditLongOpen.qName.textOverflow === 'ellipsis' && auditLongOpen.qName.whiteSpace === 'nowrap' &&
        auditLongOpen.qSub && auditLongOpen.qSub.textOverflow === 'ellipsis' && auditLongOpen.qSub.whiteSpace === 'nowrap' &&
        auditLongOpen.pathEllipsis && auditLongOpen.pathEllipsis.textOverflow === 'ellipsis' && auditLongOpen.pathEllipsis.whiteSpace === 'nowrap',
        '长名称项目 + xlarge/relaxed 快捷打开页：无溢出/裁切，筛选行在列表上方完整可见，长列表在固定底栏上方内部滚动，名称/修改时间/路径单行省略',
        JSON.stringify({ over: auditLongOpen.over, panelScrollHeight: auditLongOpen.panelScrollHeight, panelClientHeight: auditLongOpen.panelClientHeight, footerVisible: auditLongOpen.footerVisible, footerRect: auditLongOpen.footerRect, innerH: auditLongOpen.innerH, openScroll: auditLongOpen.openScroll, openScrollAboveFooter: auditLongOpen.openScrollAboveFooter, filters: auditLongOpen.filters, qName: auditLongOpen.qName, qSub: auditLongOpen.qSub, pathEllipsis: auditLongOpen.pathEllipsis, quickCount: auditLongOpen.quickCount }));
      const scrollProof = await qjs('(function(){ var s=document.getElementById("qn-open-scroll"); var f=document.getElementById("qn-foot").getBoundingClientRect(); var fl=document.getElementById("qn-open-filters").getBoundingClientRect(); var before={top:Math.round(f.top),bottom:Math.round(f.bottom),ft:Math.round(fl.top),fb:Math.round(fl.bottom)}; s.scrollTop = s.scrollHeight; var after={top:Math.round(f.top),bottom:Math.round(f.bottom),ft:Math.round(fl.top),fb:Math.round(fl.bottom)}; var out={scrollTop:Math.round(s.scrollTop), maxScroll:Math.max(0, s.scrollHeight - s.clientHeight), before:before, after:after, footerVisible:f.width>0&&f.height>0, filterVisible:fl.width>0&&fl.height>0}; s.scrollTop = 0; return out; })()');
      check(scrollProof.maxScroll > 0 && scrollProof.scrollTop === scrollProof.maxScroll && scrollProof.before.top === scrollProof.after.top && scrollProof.before.bottom === scrollProof.after.bottom &&
        scrollProof.before.ft === scrollProof.after.ft && scrollProof.before.fb === scrollProof.after.fb && scrollProof.footerVisible && scrollProof.filterVisible,
        '快捷打开长列表可内部滚动到底，固定筛选行与底栏位置均不随滚动移动', JSON.stringify(scrollProof));
      await hideToastForShot();
      await sleep(80);
      const longOpenShot = await capturePanelPng('quicknote-open-long-xlarge.png');
      check(longOpenShot.bytes > 2000, '长名称项目快捷打开页（xlarge）截图已保存', JSON.stringify(longOpenShot));
      // 长名称项目详情（xlarge/relaxed）：长备注全文内部滚动、标题/文件名/路径省略、顶部返回与底部 2×2 固定可见
      const longDetailClick = await clickRelRow(D_LONG_REL, '#qn-open-list .qn-q-row');
      await sleep(150);
      const domLongDetail = await grabDom();
      check(!!longDetailClick && longDetailClick.ok && domLongDetail.detail.open === true && domLongDetail.tabs.detailOpen === true &&
        domLongDetail.detail.relPath === winRel(D_LONG_REL) && domLongDetail.detail.name === '超长项目名称_超长工程文件名_客户确认最终合成版本_V50_凯文' &&
        domLongDetail.detail.markClass === 'mark-main' && domLongDetail.detail.nowHidden === false && domLongDetail.detail.kind === 'After Effects · .aep' &&
        domLongDetail.detail.noteEmpty === false && domLongDetail.detail.noteTime === '最近更新 12-13 09:00' && domLongDetail.detail.placeholder === '继续写备注…' &&
        domLongDetail.detail.noteText === '这是一条非常非常长的备注摘要用于验证最近备注单行省略与完整内容悬浮提示不会撑破面板布局' + '超长文本'.repeat(24),
        '长名称项目工程详情（xlarge）：完整文件名/简化标题/主工程标记/类型/长备注全文与最近更新时间正确', JSON.stringify({ name: domLongDetail.detail.name, kind: domLongDetail.detail.kind, noteTime: domLongDetail.detail.noteTime, noteLen: domLongDetail.detail.noteText.length }));
      const auditLongDetail = await auditLayout('long_xlarge_detail');
      check(auditLongDetail.ok && auditLongDetail.activeDetail === true && auditLongDetail.panelNoVerticalOverflow && auditLongDetail.panelNoHorizontalOverflow &&
        auditLongDetail.footerVisible === false && auditLongDetail.detail.topVisible && auditLongDetail.detail.topWithinPanel && auditLongDetail.detail.topAboveScroll &&
        auditLongDetail.detail.actsVisible && auditLongDetail.detail.actsWithinPanel && auditLongDetail.detail.actsInViewport && auditLongDetail.detail.actsBelowScroll &&
        auditLongDetail.detail.scrollWithinPanel && auditLongDetail.detail.scrollNoHorizontalOverflow &&
        auditLongDetail.detail.name && auditLongDetail.detail.name.textOverflow === 'ellipsis' && auditLongDetail.detail.name.whiteSpace === 'nowrap' &&
        auditLongDetail.detail.file && auditLongDetail.detail.file.textOverflow === 'ellipsis' && auditLongDetail.detail.file.whiteSpace === 'nowrap' &&
        auditLongDetail.detail.rel && auditLongDetail.detail.rel.textOverflow === 'ellipsis' && auditLongDetail.detail.rel.whiteSpace === 'nowrap' &&
        auditLongDetail.detail.noteFull && auditLongDetail.detail.noteFull.visible && auditLongDetail.detail.noteFull.rect.height <= 121 &&
        auditLongDetail.detail.noteFull.scrollable === true && auditLongDetail.detail.noteFull.noHorizontalOverflow === true,
        '长名称项目工程详情（xlarge）：无溢出、长备注全文限高约 120px 并在卡片内滚动、标题/文件名/路径单行省略、顶部返回与底部 2×2 固定可见',
        JSON.stringify({ over: auditLongDetail.over, detail: auditLongDetail.detail }));
      await hideToastForShot();
      await sleep(80);
      const longDetailShot = await capturePanelPng('quicknote-detail-long-xlarge.png');
      check(longDetailShot.bytes > 2000 && longDetailShot.width > 360, '长名称项目工程详情（xlarge）真实截图已保存', JSON.stringify(longDetailShot));
      await qjs('document.getElementById("qn-detail-back").click(); true');
      await sleep(120);
      await switchTabReal('note');

      // dark + indigo + compact 审计（速记页 + 快捷打开页）
      await mjs('window.api.setUiSettings({theme:"dark",accent:"indigo",fontSize:"compact",density:"compact"})');
      await sleep(300);
      if (!(await qstate()).panelOpen) await ensurePanelOpen();
      if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
      const auditCompact = await auditLayout('long_dark_compact');
      check(auditCompact.ok && auditCompact.activeTab === 'note' && auditCompact.panelNoVerticalOverflow && auditCompact.panelNoHorizontalOverflow && auditCompact.footerVisible === false &&
        auditCompact.theme === 'dark' && auditCompact.density === 'compact' && auditCompact.noteBoxWithinPanel && auditCompact.textarea && auditCompact.textarea.withinPanel && auditCompact.legacyTagCount === 0 &&
        auditCompact.recentSummaryAlign && auditCompact.recentSummaryAlign.visible && auditCompact.recentSummaryAlign.aligned && auditCompact.recentSummaryAlign.paddingLeft === '0px' && auditCompact.recentSummaryAlign.textAlign !== 'center',
        '深色 + indigo + compact 速记页：无溢出、无页脚、无旧胶囊、速记框在面板内、摘要与工程名左对齐',
        JSON.stringify({ over: auditCompact.over, panelScrollHeight: auditCompact.panelScrollHeight, panelClientHeight: auditCompact.panelClientHeight, footerVisible: auditCompact.footerVisible, textarea: auditCompact.textarea, recentSummaryAlign: auditCompact.recentSummaryAlign }));
      const domCompactOpen = await switchTabReal('open');
      const auditCompactOpen = await auditLayout('long_dark_compact_open');
      check(domCompactOpen.activeTab === 'open' && auditCompactOpen.ok && auditCompactOpen.activeTab === 'open' && auditCompactOpen.panelNoVerticalOverflow && auditCompactOpen.panelNoHorizontalOverflow &&
        auditCompactOpen.footerVisible && auditCompactOpen.footerWithinPanel && auditCompactOpen.footerInViewport && auditCompactOpen.footerBottomLeInnerHeight &&
        auditCompactOpen.openScrollWithinPanel && auditCompactOpen.openScrollAboveFooter && auditCompactOpen.openScrollNoHorizontalOverflow &&
        auditCompactOpen.filters.visible && auditCompactOpen.filters.withinPanel && auditCompactOpen.filters.aboveOpenScroll && auditCompactOpen.filters.noHorizontalOverflow && auditCompactOpen.filters.allButtonsWithinRow && auditCompactOpen.filters.sortVisible && auditCompactOpen.filters.sortWithinRow &&
        auditCompactOpen.quickCount === 7 && auditCompactOpen.legacyTagCount === 0 &&
        auditCompactOpen.theme === 'dark' && auditCompactOpen.density === 'compact',
        '深色 + indigo + compact 快捷打开页：无溢出，筛选行在列表上方完整可见，底栏完整可见，列表在底栏上方滚动',
        JSON.stringify({ over: auditCompactOpen.over, panelScrollHeight: auditCompactOpen.panelScrollHeight, panelClientHeight: auditCompactOpen.panelClientHeight, footerVisible: auditCompactOpen.footerVisible, footerRect: auditCompactOpen.footerRect, openScroll: auditCompactOpen.openScroll, filters: auditCompactOpen.filters, quickCount: auditCompactOpen.quickCount }));
      await switchTabReal('note');

      // 浅色/深色关闭态悬浮球截图：清掉 toast 并等动画结束，输出干净 108×108 关闭态
      await chooseActive(projA);
      await waitQState(s => s.active && s.active.id === 'P201', '关闭态截图前切回激活项目 P201');
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard"})');
      await sleep(160);
      const cleanLight = await prepareCleanClosedBallShot('浅色关闭态');
      details.ballLightClean = cleanLight;
      check(cleanLight && cleanLight.panelOpen === false && cleanLight.hoveredField === false && cleanLight.peekCount === 0 && cleanLight.toastHidden === true &&
        cleanLight.innerWidth === 108 && cleanLight.innerHeight === 108 && cleanLight.ballRect.width === 60 && cleanLight.ballRect.height === 60 &&
        cleanLight.rootClass.indexOf('is-open') < 0 && cleanLight.rootClass.indexOf('is-hover') < 0 &&
        cleanLight.ballStyle === 'helper' && cleanLight.charCount === 0,
        '浅色关闭态截图前：面板收起、无 hovered 字段/peek/toast、窗口 108×108、球 60px（默认 helper）',
        JSON.stringify(cleanLight));
      const ballLight = await captureBallPng('quicknote-ball-light.png');
      check(ballLight.bytes > 500 && ballLight.width === 108 && ballLight.height === 108, '浅色关闭态悬浮球截图已保存（干净关闭态 108×108，无 peek/toast）', JSON.stringify(ballLight));

      await mjs('window.api.setUiSettings({theme:"dark",accent:"jade",fontSize:"standard",density:"standard"})');
      await sleep(220);
      const cleanDark = await prepareCleanClosedBallShot('深色关闭态');
      details.ballDarkClean = cleanDark;
      check(cleanDark && cleanDark.panelOpen === false && cleanDark.hoveredField === false && cleanDark.peekCount === 0 && cleanDark.toastHidden === true &&
        cleanDark.innerWidth === 108 && cleanDark.innerHeight === 108 && cleanDark.ballRect.width === 60 && cleanDark.ballRect.height === 60 &&
        cleanDark.rootClass.indexOf('is-open') < 0 && cleanDark.rootClass.indexOf('is-hover') < 0 &&
        cleanDark.ballStyle === 'helper' && cleanDark.charCount === 0,
        '深色关闭态截图前：面板收起、无 hovered 字段/peek/toast、窗口 108×108、球 60px（默认 helper）',
        JSON.stringify(cleanDark));
      const ballDark = await captureBallPng('quicknote-ball-dark.png');
      check(ballDark.bytes > 500 && ballDark.width === 108 && ballDark.height === 108, '深色关闭态悬浮球截图已保存（干净关闭态 108×108，无 peek/toast）', JSON.stringify(ballDark));

      /* ---------- v3.0 悬浮球样式：6 种样式 × 亮/暗 × 激活/未激活 + 即时切换 + 悬停/减少动效 ---------- */
      {
        const BALL_STYLES = [
          { key: 'helper', label: '小助手', face: true, nib: false, mark: false, note: false, dot: true },
          { key: 'nib', label: '墨章笔尖', face: false, nib: true, mark: false, note: false, dot: true },
          { key: 'porcelain', label: '白瓷笔尖', face: false, nib: true, mark: false, note: false, dot: true },
          { key: 'mark', label: '应用印记', face: false, nib: false, mark: true, note: false, dot: true },
          { key: 'ring', label: '状态环', face: false, nib: true, mark: false, note: false, dot: false },
          { key: 'note', label: '便签', face: false, nib: false, mark: false, note: true, dot: true }
        ];
        const DOT_LIGHT = 'rgb(30, 158, 99)';
        const DOT_DARK = 'rgb(61, 214, 140)';
        const DOT_BORDER = {
          helper: { light: 'rgb(255, 255, 255)', dark: 'rgb(22, 23, 26)' },
          nib: { light: 'rgb(22, 23, 26)', dark: 'rgb(22, 23, 26)' },
          porcelain: { light: 'rgb(255, 255, 255)', dark: 'rgb(22, 23, 26)' },
          mark: { light: 'rgb(22, 23, 26)', dark: 'rgb(22, 23, 26)' },
          note: { light: 'rgb(255, 229, 156)', dark: 'rgb(255, 229, 156)' }
        };
        const wantStyleShots = process.env.PST_QUICKNOTE_BALLSTYLE_SHOTS === '1';
        await ensurePanelOpen();
        await chooseActive(projA);
        await waitQState(s => s.active && s.active.id === 'P201', '球样式矩阵前切回激活项目 P201');
        await ensurePanelClosed();
        await hideToastForShot();
        await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard",motion:"standard",ballStyle:"helper"})');
        await sleep(220);

        writeStatus('ae', relToFull(projD, D_LONG_REL), Date.now());
        await sleep(440);
        const styleMatrixDetails = {};
        function wantedBallCopy(st) {
          const stf = (st && st.focusedOpen) || {};
          if (stf.status === 'unsaved') {
            const ut = stf.title || '无标题项目';
            const up = stf.projectName ? '（' + stf.projectName + '）' : '';
            return { title: '未保存新工程：' + ut + up + ' · 点击打开速记', aria: '未保存新工程 ' + ut + up + '，打开速记面板' };
          }
          if (stf.status === 'open' || stf.status === 'outside' || stf.status === 'active' || stf.status === 'other') {
            const fl = stf.displayName || stf.fileName || stf.title || '';
            const fp = stf.projectName ? '（' + stf.projectName + '）' : (stf.status === 'outside' ? '（项目外）' : '');
            return { title: '当前工程：' + fl + fp + ' · 点击打开速记', aria: '当前工程 ' + fl + fp + '，打开速记面板' };
          }
          return { title: '当前激活：' + ((st && st.active && st.active.name) || '') + ' · 点击打开速记', aria: '当前激活项目 ' + ((st && st.active && st.active.name) || '') + '，打开速记面板' };
        }
        for (const theme of ['light', 'dark']) {
          await mjs('window.api.setUiSettings({theme:"' + theme + '",accent:"jade",fontSize:"standard",density:"standard",motion:"standard"})');
          await sleep(220);
          for (const st of BALL_STYLES) {
            const t0 = Date.now();
            await mjs('window.api.setUiSettings({ballStyle:"' + st.key + '"})');
            await waitFor(async () => {
              const b = await qjs('window.__qn.ball()');
              return !!(b && b.style === st.key && b.theme === theme);
            }, '球样式即时切换 ' + st.key + '/' + theme, 2500);
            const switchMs = Date.now() - t0;
            await sleep(320);
            writeStatus('ae', relToFull(projD, D_LONG_REL), Date.now());
            const b = await qjs('window.__qn.ball()');
            const ap = await qjs('window.__qn.appearance()');
            const stNow = await qstate();
            const wantCopy = wantedBallCopy(stNow);
            const matrixWantTitle = wantCopy.title;
            const matrixWantAria = wantCopy.aria;
            styleMatrixDetails[theme + '-' + st.key] = { switchMs, ball: b };
            const isNote = st.key === 'note';
            const expectDotBg = isNote ? DOT_LIGHT : (theme === 'light' ? DOT_LIGHT : DOT_DARK);
            const commonOk = b && b.style === st.key && b.theme === theme && b.inactive === false && b.charCount === 0 &&
              b.ballRect.width === 60 && b.ballRect.height === 60 &&
              matrixWantTitle !== '' && b.title === matrixWantTitle &&
              b.ariaLabel === matrixWantAria &&
              ap.ballStyle === st.key && switchMs < 1500;
            check(commonOk, '悬浮球样式 ' + st.key + '（' + st.label + '）' + (theme === 'light' ? '浅色' : '深色') + '：即时生效、60px、无旧首字、a11y 文案正确',
              JSON.stringify({ switchMs, style: b && b.style, theme: b && b.theme, rect: b && b.ballRect, title: b && b.title, aria: b && b.ariaLabel, app: ap }));
            /* RC44：常亮绿点已改为未读徽标 —— 无未读新产出时所有球样式都不显示徽标（仍保留旧「状态环」无点的既有视觉） */
            const visibilityOk = b.faceVisible === st.face && b.nibVisible === st.nib && b.markVisible === st.mark && b.noteVisible === st.note &&
              b.eyeCount === 2 && b.noteLineCount === 2 &&
              b.dotHidden === true && b.dotVisible === false && b.dotText === '';
            check(visibilityOk, '悬浮球样式 ' + st.key + '（' + st.label + '）' + (theme === 'light' ? '浅色' : '深色') + '：可见标记正确、无未读时未读徽标隐藏',
              JSON.stringify({ face: b.faceVisible, nib: b.nibVisible, mark: b.markVisible, note: b.noteVisible, dotHidden: b.dotHidden, dotVisible: b.dotVisible, dotText: b.dotText }));
            if (st.key === 'helper') {
              check(b.ballBg === (theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(22, 23, 26)') &&
                b.ballRadius === '30%' &&
                b.eyeVisible === true && b.eyeBg === (theme === 'light' ? 'rgb(23, 24, 27)' : 'rgb(250, 250, 247)') &&
                b.faceOpacity === '1',
                'helper ' + theme + '：圆角方 + 两只眼睛（浅色白底墨眼 / 深色炭黑底浅眼）',
                JSON.stringify({ bg: b.ballBg, radius: b.ballRadius, eyeBg: b.eyeBg, faceOpacity: b.faceOpacity }));
            } else if (st.key === 'nib') {
              check(b.ballBg === 'rgb(22, 23, 26)' && b.nibFill === 'rgb(250, 250, 247)' && b.ballRadius === '50%',
                'nib ' + theme + '：炭黑圆 + 白色笔尖（两种主题都保持炭黑）', JSON.stringify({ bg: b.ballBg, fill: b.nibFill, radius: b.ballRadius }));
            } else if (st.key === 'porcelain') {
              check(b.ballBg === (theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(22, 23, 26)') &&
                b.nibFill === (theme === 'light' ? 'rgb(23, 24, 27)' : 'rgb(250, 250, 247)'),
                'porcelain ' + theme + '：随主题翻转（浅色白圆墨笔尖 / 深色炭黑圆浅笔尖）', JSON.stringify({ bg: b.ballBg, fill: b.nibFill }));
            } else if (st.key === 'mark') {
              check(b.ballBg === 'rgb(22, 23, 26)' && b.ballRadius === '30%' &&
                b.markFrontBg === 'rgb(250, 250, 247)' &&
                b.markBackShadow.indexOf('1.8px') >= 0 && b.markBackShadow.indexOf('250, 250, 247') >= 0,
                'mark ' + theme + '：炭黑圆角方 + 白色叠框标记（前框实心 / 后框描边）', JSON.stringify({ bg: b.ballBg, radius: b.ballRadius, front: b.markFrontBg, backShadow: b.markBackShadow }));
            } else if (st.key === 'ring') {
              const ringWant = theme === 'light' ? '30, 158, 99' : '61, 214, 140';
              check(b.ballBoxShadow.indexOf('2.5px') >= 0 && b.ballBoxShadow.indexOf(ringWant) >= 0 &&
                b.coreBg === 'rgb(22, 23, 26)' && b.nibFill === 'rgb(250, 250, 247)' &&
                b.coreRect && Math.abs(b.coreRect.width - 45.6) <= 0.6 && Math.abs(b.coreRect.height - 45.6) <= 0.6 &&
                b.dotHidden === true && b.dotVisible === false,
                'ring ' + theme + '：2.5px 玉青细环 + 透明间隙 + 45.6px 炭黑内圆 + 白笔尖，无状态点',
                JSON.stringify({ shadow: b.ballBoxShadow, core: b.coreRect, coreBg: b.coreBg, fill: b.nibFill, dotHidden: b.dotHidden }));
            } else if (st.key === 'note') {
              check(b.noteBg === 'rgb(255, 229, 156)' && b.noteLineBg === 'rgb(59, 51, 36)' &&
                b.noteLineOpacity === '1' && b.noteFoldVisible === true &&
                /232,\s*194,\s*100/.test(b.noteFoldBg) && /244,\s*212,\s*134/.test(b.noteFoldBg) &&
                b.noteRadius === '24% 24% 8% 24%' &&
                b.coreRect && Math.abs(b.coreRect.width - 52.8) <= 0.6 && Math.abs(b.coreRect.height - 52.8) <= 0.6,
                'note ' + theme + '：暖色便签 + 右下折角 + 两行墨线（52.8px，两种主题都保持暖色）',
                JSON.stringify({ bg: b.noteBg, lineBg: b.noteLineBg, fold: b.noteFoldBg, radius: b.noteRadius, core: b.coreRect }));
            }
            /* RC36：六种样式 × 明暗 × 常规/悬停 —— 球阴影四边都不被透明窗口边界裁切（边界 alpha + 白底合成截图） */
            {
              await hideToastForShot();
              await sleep(120);
              const normCap = await captureBallImage();
              const normShadow = await shadowNotClipped(normCap, 'quicknote-white-ball-' + st.key + '-' + theme + '.png', 'ball/' + st.key + '/' + theme);
              const hc = await ballCenter();
              sendBallInput({ type: 'mouseMove', x: hc.x, y: hc.y });
              await sleep(340);
              const hoverOn = await qjs('document.getElementById("qn-ball").matches(":hover")');
              const hoverCap = await captureBallImage();
              const hoverShadow = await shadowNotClipped(hoverCap, 'quicknote-white-ball-hover-' + st.key + '-' + theme + '.png', 'ballHover/' + st.key + '/' + theme);
              sendBallInput({ type: 'mouseLeave', x: -1, y: -1 });
              await sleep(260);
              const hoverOff = await qjs('document.getElementById("qn-ball").matches(":hover")');
              details['whiteBall_' + theme + '_' + st.key] = { norm: normShadow, hover: hoverShadow, hoverOn: hoverOn, hoverOff: hoverOff };
              check(normShadow.pass && hoverShadow.pass, '白色背景：悬浮球 ' + st.key + '（' + st.label + '）' + (theme === 'light' ? '浅色' : '深色') + ' 常规/悬停阴影四边无裁切线',
                JSON.stringify({ norm: { alpha: normShadow.alpha, white: normShadow.white }, hover: { alpha: hoverShadow.alpha, white: hoverShadow.white } }));
              check(hoverOn === true && hoverOff === false, '悬浮球 ' + st.key + '/' + theme + '：悬停态截图前后 :hover 生效并正确退出', JSON.stringify({ hoverOn: hoverOn, hoverOff: hoverOff }));
            }
            if (wantStyleShots) {
              await hideToastForShot();
              const styleShot = await captureBallPng('quicknote-ballstyle-' + st.key + '-' + theme + '.png');
              check(styleShot.bytes > 500 && styleShot.width === 108 && styleShot.height === 108, '悬浮球样式截图 ' + st.key + '/' + theme + ' 已保存', JSON.stringify(styleShot));
            }
          }
        }
        details.ballStyles = styleMatrixDetails;

        /* 未激活：状态点隐藏 / helper 眼睛淡出 / ring 灰环 + 笔尖淡出 / note 墨线淡出 */
        clearStatuses();
        await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none', '球样式矩阵未激活测试前清空宿主上报', 3000).catch(() => {});
        await sleep(160);
        const clrStyle = await mjs('window.api.clearActiveProject()');
        check(clrStyle && clrStyle.ok === true, '悬浮球样式矩阵：清除激活项目');
        await waitQState(s => !s.active, '球样式矩阵进入未激活项目态');
        await sleep(220);
        for (const theme of ['light', 'dark']) {
          await mjs('window.api.setUiSettings({theme:"' + theme + '",accent:"jade",fontSize:"standard",density:"standard",motion:"standard"})');
          await sleep(180);
          for (const st of BALL_STYLES) {
            await mjs('window.api.setUiSettings({ballStyle:"' + st.key + '"})');
            await waitFor(async () => {
              const b = await qjs('window.__qn.ball()');
              return !!(b && b.style === st.key && b.inactive === true);
            }, '未激活球样式 ' + st.key + '/' + theme, 2500);
            await sleep(320);
            const b = await qjs('window.__qn.ball()');
            const baseOk = b && b.inactive === true && b.dotHidden === true && b.dotVisible === false && b.charCount === 0 &&
              b.title === '未激活项目 · 点击打开速记' && b.ariaLabel === '未激活项目，打开速记面板' &&
              b.faceVisible === st.face && b.nibVisible === st.nib && b.markVisible === st.mark && b.noteVisible === st.note;
            let extraOk = true;
            if (st.key === 'helper') extraOk = b.faceOpacity === '0.34' && b.eyeVisible === true;
            else if (st.key === 'ring') {
              const offWant = theme === 'light' ? '210, 213, 218' : '62, 66, 75';
              extraOk = b.ballBoxShadow.indexOf('2.5px') >= 0 && b.ballBoxShadow.indexOf(offWant) >= 0 && b.nibOpacity === '0.32' && b.dotHidden === true;
            } else if (st.key === 'note') extraOk = b.noteLineOpacity === '0.34' && b.noteFoldVisible === true;
            check(baseOk && extraOk, '未激活 ' + st.key + '（' + st.label + '）' + (theme === 'light' ? '浅色' : '深色') + '：无状态点且淡出/灰环规则正确',
              JSON.stringify({ inactive: b.inactive, dotHidden: b.dotHidden, faceOpacity: b.faceOpacity, shadow: b.ballBoxShadow, nibOpacity: b.nibOpacity, lineOpacity: b.noteLineOpacity, title: b.title, aria: b.ariaLabel }));
          }
        }
        // 恢复激活项目 P201（通过面板菜单）
        await ensurePanelOpen();
        await chooseActive(projA);
        await waitQState(s => s.active && s.active.id === 'P201', '球样式矩阵后恢复激活项目 P201');
        await ensurePanelClosed();

        /* 悬停上浮 / 眨眼 / ring·note 内圆上浮 / 减少动效 */
        await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard",motion:"standard",ballStyle:"helper"})');
        await sleep(220);
        const hc2 = await ballCenter();
        sendBallInput({ type: 'mouseMove', x: hc2.x, y: hc2.y });
        try { await waitFor(async () => { const b = await qjs('window.__qn.ball()'); return !!(b && b.ballTransform && b.ballTransform.indexOf('-1.5') >= 0 && b.faceAnimation === 'qn-ball-blink'); }, 'helper 悬停上浮过渡完成', 1500); } catch (e) {}
        await sleep(40);
        const hHelper = await qjs('window.__qn.ball()');
        check(hHelper.style === 'helper' && hHelper.ballTransform.indexOf('-1.5') >= 0 && hHelper.faceAnimation === 'qn-ball-blink',
          'helper 悬停：上浮 1.5px + 眨眼动画（qn-ball-blink）', JSON.stringify({ transform: hHelper.ballTransform, anim: hHelper.faceAnimation }));
        sendBallInput({ type: 'mouseMove', x: 1, y: 1 });
        try { await waitFor(async () => { const b = await qjs('window.__qn.ball()'); return !!(b && (b.ballTransform === 'none' || b.ballTransform === 'matrix(1, 0, 0, 1, 0, 0)')); }, 'helper 移开悬停回落完成', 1500); } catch (e) {}
        await sleep(40);
        const hHelperOff = await qjs('window.__qn.ball()');
        check(hHelperOff.ballTransform === 'none' || hHelperOff.ballTransform === 'matrix(1, 0, 0, 1, 0, 0)', 'helper 移开悬停后回落到原位', hHelperOff.ballTransform);

        await mjs('window.api.setUiSettings({motion:"reduced"})');
        await sleep(200);
        sendBallInput({ type: 'mouseMove', x: hc2.x, y: hc2.y });
        await sleep(120);
        const hReduced = await qjs('window.__qn.ball()');
        check(hReduced.faceAnimation === 'none' && hReduced.ballTransform.indexOf('-1.5') >= 0,
          '减少动效：helper 悬停无眨眼动画（animation:none），位移仍生效', JSON.stringify({ anim: hReduced.faceAnimation, transform: hReduced.ballTransform }));
        sendBallInput({ type: 'mouseMove', x: 1, y: 1 });
        await sleep(180);
        await mjs('window.api.setUiSettings({motion:"standard"})');
        await sleep(180);

        for (const stKey of ['ring', 'note']) {
          await mjs('window.api.setUiSettings({ballStyle:"' + stKey + '"})');
          await waitFor(async () => (await qjs('window.__qn.ball()')).style === stKey, '悬停测试切换 ' + stKey, 2500);
          await sleep(140);
          sendBallInput({ type: 'mouseMove', x: hc2.x, y: hc2.y });
          try { await waitFor(async () => { const b = await qjs('window.__qn.ball()'); return !!(b && b.coreTransform && b.coreTransform.indexOf('-1.5') >= 0); }, stKey + ' 悬停上浮过渡完成', 1500); } catch (e) {}
          await sleep(40);
          const hb = await qjs('window.__qn.ball()');
          check(hb.coreTransform.indexOf('-1.5') >= 0 && (hb.ballTransform === 'none' || hb.ballTransform === 'matrix(1, 0, 0, 1, 0, 0)'),
            stKey + ' 悬停：内圆/便签上浮 1.5px，外层环/按钮不位移', JSON.stringify({ core: hb.coreTransform, ball: hb.ballTransform }));
          sendBallInput({ type: 'mouseMove', x: 1, y: 1 });
          await sleep(220);
        }

        // 恢复默认 helper / 浅色 / jade / standard，供后续 persist 验证与默认状态
        await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard",motion:"standard",ballStyle:"helper"})');
        await sleep(220);
        const restored = await qjs('window.__qn.ball()');
        check(restored.style === 'helper' && restored.theme === 'light' && restored.inactive === false && restored.dotHidden === true && restored.dotVisible === false && restored.faceVisible === true,
          '球样式矩阵结束恢复默认 helper / 浅色 / 激活项目 P201（未读徽标保持隐藏）', JSON.stringify({ style: restored.style, theme: restored.theme, inactive: restored.inactive, dotHidden: restored.dotHidden, faceVisible: restored.faceVisible }));
      }

      /* ================= RC36：任务栏隐藏 / 关闭兜底 / 显示悬浮球开关 / header「打开主页面」 ================= */
      {
        /* ---------- 2a 任务栏：WS_EX_TOOLWINDOW + 重复 setSkipTaskbar ---------- */
        await ensurePanelClosed();
        await sleep(240);
        const exClosed = winExStyle(ballWindow());
        if (process.platform === 'win32') {
          check(exClosed.ok === true && exClosed.toolWindow === true && exClosed.appWindow === false,
            'RC36 任务栏：关闭态悬浮球窗口带 WS_EX_TOOLWINDOW 且非 APPWINDOW', JSON.stringify(exClosed));
        }
        const dbgBeforeFocus = qn.getDebugState();
        await ensurePanelOpen();
        await sleep(260);
        const dbgFocus = qn.getDebugState();
        const exOpen = winExStyle(ballWindow());
        if (process.platform === 'win32') {
          check(exOpen.ok === true && exOpen.toolWindow === true, 'RC36 任务栏：面板展开 / focus 后仍保持 WS_EX_TOOLWINDOW', JSON.stringify(exOpen));
        }
        check(dbgFocus.skipTaskbarApplied > dbgBeforeFocus.skipTaskbarApplied && dbgFocus.skipTaskbarApplied >= 3,
          'RC36 任务栏：show / focus / 改 bounds 后重复应用 setSkipTaskbar(true)', JSON.stringify({ before: dbgBeforeFocus.skipTaskbarApplied, after: dbgFocus.skipTaskbarApplied }));
        const bwT = ballWindow();
        bwT.hide(); await sleep(240);
        bwT.show(); bwT.focus(); await sleep(420);
        const exShown = winExStyle(bwT);
        if (process.platform === 'win32') {
          check(exShown.ok === true && exShown.toolWindow === true && bwT.isVisible() === true, 'RC36 任务栏：再次 hide/show/focus 后 WS_EX_TOOLWINDOW 不丢失', JSON.stringify(exShown));
        }
        const dbgShown = qn.getDebugState();
        check(dbgShown.windowCount === dbgFocus.windowCount && dbgShown.skipTaskbarApplied > dbgFocus.skipTaskbarApplied,
          'RC36 任务栏：show/focus 不新增窗口（仍为主窗口 + 悬浮球，白底探针窗口除外）且 skipTaskbar 再次应用', JSON.stringify({ count: dbgShown.windowCount, before: dbgFocus.windowCount, applied: dbgShown.skipTaskbarApplied }));
        await ensurePanelClosed();
        await sleep(300);

        /* ---------- 2b 关闭兜底：close() 不销毁球窗口，只收起面板保留悬浮球 ---------- */
        const ballPosBeforeClose = Object.assign({}, qn.getDebugState().ballPos);
        const bwClose = ballWindow();
        await ensurePanelOpen();
        await sleep(280);
        const cpBefore1 = qn.getDebugState().closePrevented;
        bwClose.close();
        await sleep(520);
        const dbgClose1 = qn.getDebugState();
        check(bwClose.isDestroyed() === false && qn.getBallWindow() === bwClose && dbgClose1.closePrevented === cpBefore1 + 1 && dbgClose1.panelOpen === false && dbgClose1.mode === 'closed',
          'RC36 关闭兜底：面板展开时 close()（Alt+F4 / 任务栏关闭）被拦截，面板收起、球窗口未销毁', JSON.stringify({ destroyed: bwClose.isDestroyed(), closePrevented: dbgClose1.closePrevented, panelOpen: dbgClose1.panelOpen, mode: dbgClose1.mode }));
        check(dbgClose1.windowVisible === true && bwClose.isVisible() === true && dbgClose1.windowCount === dbgFocus.windowCount &&
          dbgClose1.windowBounds.width === 108 && dbgClose1.windowBounds.height === 108 &&
          JSON.stringify(dbgClose1.ballPos) === JSON.stringify(ballPosBeforeClose),
          'RC36 关闭兜底：收起后悬浮球仍在原位置可见（不再 ballWindow=null 永久丢球）', JSON.stringify({ visible: dbgClose1.windowVisible, bounds: dbgClose1.windowBounds, pos: dbgClose1.ballPos }));
        const cpBefore2 = dbgClose1.closePrevented;
        bwClose.close();
        await sleep(460);
        const dbgClose2 = qn.getDebugState();
        check(bwClose.isDestroyed() === false && dbgClose2.closePrevented === cpBefore2 + 1 && dbgClose2.panelOpen === false && dbgClose2.windowVisible === true && dbgClose2.windowCount === dbgFocus.windowCount,
          'RC36 关闭兜底：面板收起态 close() 仍保留悬浮球', JSON.stringify({ destroyed: bwClose.isDestroyed(), closePrevented: dbgClose2.closePrevented, visible: dbgClose2.windowVisible }));
        await openPanelViaShortcut();
        await sleep(260);
        check((await qstate()).panelOpen === true && qn.getDebugState().windowVisible === true && qn.getDebugState().windowCount === dbgFocus.windowCount,
          'RC36 关闭兜底后全局快捷键仍可正常打开同一面板');
        await ensurePanelClosed();
        await sleep(320);

        /* ---------- 2c 显示悬浮球开关（config.ui.showBall；默认开 → 关 → 快捷键仍可用 → 开恢复记忆位置） ---------- */
        const offRes = await mjs('window.api.setUiSettings({showBall:false})');
        check(!!offRes && offRes.ok === true && !!offRes.ui && offRes.ui.showBall === false,
          'RC36 显示悬浮球：app:setUiSettings 接受 showBall=false', JSON.stringify(offRes && offRes.ui && { showBall: offRes.ui.showBall }));
        await waitQState(s => s.appearance && s.appearance.showBall === false, '速记渲染层收到 showBall=false');
        await sleep(520);
        const dbgOffClosed = qn.getDebugState();
        const domOffClosed = await qjs('(function(){ var w=document.getElementById("qn-ball-wrap"); var cs=getComputedStyle(w); var r=w.getBoundingClientRect(); var b=document.getElementById("qn-ball").getBoundingClientRect(); return { attr: document.documentElement.getAttribute("data-ball-visible"), ballVisibleFn: window.__qn.ballVisible(), wrapDisplay: cs.display, wrapRect: { width: Math.round(r.width), height: Math.round(r.height) }, ballRect: { width: Math.round(b.width), height: Math.round(b.height) }, appearance: window.__qn.appearance() }; })()');
        check(dbgOffClosed.showBall === false && dbgOffClosed.panelOpen === false && dbgOffClosed.windowVisible === false && dbgOffClosed.ballShown === false &&
          ballWindow().isVisible() === false && dbgOffClosed.windowBounds.width === 108 && dbgOffClosed.windowBounds.height === 108 &&
          dbgOffClosed.windowCount === dbgFocus.windowCount && JSON.stringify(dbgOffClosed.ballPos) === JSON.stringify(ballPosBeforeClose),
          'RC36 显示悬浮球关闭：面板收起态隐藏整个球窗口（不显示球、不响应点击），位置仍记住',
          JSON.stringify({ showBall: dbgOffClosed.showBall, visible: dbgOffClosed.windowVisible, bounds: dbgOffClosed.windowBounds, pos: dbgOffClosed.ballPos }));
        check(domOffClosed.attr === 'false' && domOffClosed.ballVisibleFn === false && domOffClosed.appearance.showBall === false &&
          domOffClosed.appearance.ballVisible === false && domOffClosed.wrapDisplay === 'none' && domOffClosed.wrapRect.width === 0 && domOffClosed.ballRect.width === 0,
          'RC36 显示悬浮球关闭：渲染层 data-ball-visible=false，球节点 display:none（0×0）', JSON.stringify(domOffClosed));
        tray.triggerActiveShortcut();
        await waitQState(s => s.panelOpen === true, '关闭悬浮球后全局快捷键唤起面板');
        await sleep(520);
        const dbgOffOpen = qn.getDebugState();
        const domOffOpenPanel = await pjs('(function(){ var p=document.getElementById("qn-panel"); var pr=p.getBoundingClientRect(); return { panelHidden: p.hidden, panelRect: { x: Math.round(pr.left), y: Math.round(pr.top), width: Math.round(pr.width), height: Math.round(pr.height) }, tab: window.__qn.tab(), ballEls: document.querySelectorAll(".qn-ball, .qn-ball-wrap, #qn-ball, #qn-ball-wrap, #qn-ball-dot").length }; })()');
        const domOffOpenBall = await bjs('(function(){ var w=document.getElementById("qn-ball-wrap"); return { wrapDisplay: getComputedStyle(w).display, ballVisibleFn: window.__qn.ballVisible() }; })()');
        const domOffOpen = Object.assign({}, domOffOpenPanel, domOffOpenBall);
        check(dbgOffOpen.panelOpen === true && dbgOffOpen.windowVisible === true && ballWindow().isVisible() === true && dbgOffOpen.showBall === false &&
          dbgOffOpen.panelWindowVisible === true && dbgOffOpen.panelWindowBounds && rectNear(dbgOffOpen.panelWindowBounds, dbgOffOpen.layout.panelWindow, 1) &&
          domOffOpen.panelHidden === false && domOffOpen.panelRect.width === 360 && domOffOpen.wrapDisplay === 'none' && domOffOpen.ballVisibleFn === false && domOffOpen.ballEls === 0,
          'RC36 显示悬浮球关闭：全局快捷键仍可唤起速记面板（独立面板窗口可见且无悬浮球元素、球窗口内球保持隐藏）',
          JSON.stringify({ dbg: { visible: dbgOffOpen.windowVisible, panelVisible: dbgOffOpen.panelWindowVisible, panelBounds: dbgOffOpen.panelWindowBounds, showBall: dbgOffOpen.showBall, bounds: dbgOffOpen.windowBounds }, dom: domOffOpen }));
        await hideToastForShot();
        await sleep(100);
        const offShot = await capturePanelPng('quicknote-showball-off-light.png');
        check(offShot.bytes > 2000 && offShot.width > 360, 'RC36 显示悬浮球关闭：面板打开截图（速记页无悬浮球）', JSON.stringify(offShot));
        tray.triggerActiveShortcut();
        await waitQState(s => s.panelOpen === false, '关闭悬浮球时快捷键收起面板');
        await sleep(560);
        const dbgOffClosed2 = qn.getDebugState();
        check(dbgOffClosed2.panelOpen === false && dbgOffClosed2.windowVisible === false && ballWindow().isVisible() === false && dbgOffClosed2.showBall === false &&
          dbgOffClosed2.windowBounds.width === 108 && dbgOffClosed2.windowBounds.height === 108 &&
          dbgOffClosed2.ballPos.x === ballPosBeforeClose.x && dbgOffClosed2.ballPos.y === ballPosBeforeClose.y,
          'RC36 显示悬浮球关闭：面板收起后窗口再次隐藏、不出现悬浮球',
          JSON.stringify({ visible: dbgOffClosed2.windowVisible, bounds: dbgOffClosed2.windowBounds }));
        const cfgOff = ctx.readConfig();
        check(!!cfgOff && !!cfgOff.ui && cfgOff.ui.showBall === false, 'RC36 显示悬浮球关闭写入 config.json ui.showBall=false', JSON.stringify({ showBall: cfgOff && cfgOff.ui && cfgOff.ui.showBall }));
        const onRes = await mjs('window.api.setUiSettings({showBall:true})');
        check(!!onRes && onRes.ok === true && !!onRes.ui && onRes.ui.showBall === true,
          'RC36 显示悬浮球：app:setUiSettings 接受 showBall=true', JSON.stringify(onRes && onRes.ui && { showBall: onRes.ui.showBall }));
        await waitQState(s => s.appearance && s.appearance.showBall === true, '速记渲染层收到 showBall=true');
        await waitFor(() => {
          const d = qn.getDebugState();
          const bw = ballWindow();
          return !!(d.showBall === true && d.windowVisible === true && bw && !bw.isDestroyed() && bw.isVisible() && bw.getBounds().width === 108);
        }, '重新开启后悬浮球恢复显示', 5000);
        await sleep(320);
        const dbgOn = qn.getDebugState();
        const domOn = await qjs('(function(){ var w=document.getElementById("qn-ball-wrap"); return { attr: document.documentElement.getAttribute("data-ball-visible"), wrapDisplay: getComputedStyle(w).display, ballVisibleFn: window.__qn.ballVisible(), ballRect: window.__qn.ballRect(), appearance: window.__qn.appearance() }; })()');
        check(dbgOn.showBall === true && dbgOn.ballShown === true && dbgOn.windowVisible === true &&
          dbgOn.windowBounds.x === ballPosBeforeClose.x && dbgOn.windowBounds.y === ballPosBeforeClose.y &&
          JSON.stringify(dbgOn.ballPos) === JSON.stringify(ballPosBeforeClose) &&
          domOn.attr === 'true' && domOn.wrapDisplay === 'block' && domOn.ballVisibleFn === true && Math.round(domOn.ballRect.width) === 60 && domOn.appearance.showBall === true,
          'RC36 显示悬浮球重新开启：立即恢复显示并回到上次记忆位置（60px 球 / 108×108 窗口）',
          JSON.stringify({ dbg: { showBall: dbgOn.showBall, bounds: dbgOn.windowBounds, pos: dbgOn.ballPos }, dom: domOn }));
        const cfgOn = ctx.readConfig();
        check(!!cfgOn && !!cfgOn.ui && cfgOn.ui.showBall === true, 'RC36 显示悬浮球重新开启写入 config.json ui.showBall=true', JSON.stringify({ showBall: cfgOn && cfgOn.ui && cfgOn.ui.showBall }));

        /* ---------- 5 面板 header「打开主页面」按钮：速记 / 快捷打开 / 工程详情常驻可见，一键回主页 ---------- */
        await ensurePanelOpen();
        if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
        await hideToastForShot();
        await sleep(200);
        const homeBtnNote = await qjs('window.__qn.headerHomeBtn()');
        const homeBtnNoteLayout = await qjs('(function(){ var b=document.getElementById("qn-home-btn"); var acts=b?b.closest(".qn-head-acts"):null; var head=document.querySelector(".qn-head"); var panel=document.getElementById("qn-panel"); var br=b?b.getBoundingClientRect():null; var hr=head?head.getBoundingClientRect():null; var pr=panel.getBoundingClientRect(); var close=document.getElementById("qn-close-btn"); var cr=close?close.getBoundingClientRect():null; return { inActs: !!acts, inHead: !!(head&&b&&head.contains(b)), beforeClose: !!(cr&&br&&br.right<=cr.left+0.5), withinPanel: !!(br&&br.left>=pr.left&&br.right<=pr.right&&br.top>=pr.top&&br.bottom<=pr.bottom), withinHeader: !!(hr&&br&&br.top>=hr.top-0.5&&br.bottom<=hr.bottom+0.5), svgStroke: b&&b.querySelector("svg path")?getComputedStyle(b.querySelector("svg path")).stroke:"" }; })()');
        check(!!homeBtnNote && homeBtnNote.exists === true && homeBtnNote.visible === true && homeBtnNote.title === '打开主页面' && homeBtnNote.ariaLabel === '打开主页面' &&
          homeBtnNote.hasSvg === true && homeBtnNote.tab === 'note' && homeBtnNote.detailOpen === false && homeBtnNote.rect.width >= 24 && homeBtnNote.rect.height >= 24 &&
          homeBtnNoteLayout.inActs && homeBtnNoteLayout.inHead && homeBtnNoteLayout.beforeClose && homeBtnNoteLayout.withinPanel && homeBtnNoteLayout.withinHeader,
          'RC36 打开主页面：速记页 header 常驻可见（主页图标、title/aria-label=打开主页面、位于切换激活项目与收起按钮之间且在面板内）',
          JSON.stringify({ btn: homeBtnNote, layout: homeBtnNoteLayout }));
        const homeNoteShot = await capturePanelPng('quicknote-homebtn-note-light.png');
        check(homeNoteShot.bytes > 2000 && homeNoteShot.width > 360, 'RC36 打开主页面：速记页截图已保存', JSON.stringify(homeNoteShot));
        const hbCenter = homeBtnNote.rect;
        sendPanelInput({ type: 'mouseMove', x: hbCenter.x + Math.round(hbCenter.width / 2), y: hbCenter.y + Math.round(hbCenter.height / 2) });
        await sleep(220);
        const homeHover = await qjs('(function(){ var b=document.getElementById("qn-home-btn"); var cs=getComputedStyle(b); return { hovered: b.matches(":hover"), bg: cs.backgroundColor, color: cs.color }; })()');
        sendPanelInput({ type: 'mouseMove', x: 1, y: 1 });
        await sleep(200);
        const homeIdle = await qjs('(function(){ var b=document.getElementById("qn-home-btn"); var cs=getComputedStyle(b); return { bg: cs.backgroundColor, color: cs.color }; })()');
        check(homeHover.hovered === true && homeHover.bg !== homeIdle.bg, 'RC36 打开主页面：悬停有可见反馈（背景色变化）', JSON.stringify({ hover: homeHover, idle: homeIdle }));
        const domHomeOpen = await switchTabReal('open');
        const homeBtnOpen = await qjs('window.__qn.headerHomeBtn()');
        check(domHomeOpen.activeTab === 'open' && !!homeBtnOpen && homeBtnOpen.visible === true && homeBtnOpen.tab === 'open' &&
          homeBtnOpen.title === '打开主页面' && homeBtnOpen.ariaLabel === '打开主页面' && homeBtnOpen.hasSvg === true,
          'RC36 打开主页面：快捷打开页 header 同样常驻可见', JSON.stringify(homeBtnOpen));
        await hideToastForShot(); await sleep(90);
        const homeOpenShot = await capturePanelPng('quicknote-homebtn-open-light.png');
        check(homeOpenShot.bytes > 2000 && homeOpenShot.width > 360, 'RC36 打开主页面：快捷打开页截图已保存', JSON.stringify(homeOpenShot));
        await qjs('window.__qn.openDetail(' + JSON.stringify(winRel(A_MAIN_REL)) + ', "open"); true');
        await sleep(360);
        const homeBtnDetail = await qjs('window.__qn.headerHomeBtn()');
        const domHomeDetail = await grabDom();
        check(domHomeDetail.tabs.detailOpen === true && !!homeBtnDetail && homeBtnDetail.visible === true && homeBtnDetail.detailOpen === true &&
          homeBtnDetail.title === '打开主页面' && homeBtnDetail.ariaLabel === '打开主页面' && homeBtnDetail.hasSvg === true,
          'RC36 打开主页面：工程详情页 header 同样常驻可见', JSON.stringify(homeBtnDetail));
        await hideToastForShot(); await sleep(90);
        const homeDetailShot = await capturePanelPng('quicknote-homebtn-detail-light.png');
        check(homeDetailShot.bytes > 2000 && homeDetailShot.width > 360, 'RC36 打开主页面：工程详情页截图已保存', JSON.stringify(homeDetailShot));
        await qjs('document.getElementById("qn-detail-back").click(); true');
        await sleep(240);
        await switchTabReal('note');
        await mjs('window.api.setUiSettings({theme:"dark"})');
        await waitFor(async () => { const a = await qjs('window.__qn.appearance()'); return !!(a && a.theme === 'dark'); }, '打开主页面深色截图：切深色', 4000);
        await sleep(260);
        if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
        await hideToastForShot(); await sleep(90);
        const homeBtnDark = await qjs('window.__qn.headerHomeBtn()');
        const homeDarkColors = await qjs('(function(){ var b=document.getElementById("qn-home-btn"); var svg=b.querySelector("svg path"); return { color: getComputedStyle(b).color, stroke: svg?getComputedStyle(svg).stroke:"", panelBg: getComputedStyle(document.getElementById("qn-panel")).backgroundColor }; })()');
        check(!!homeBtnDark && homeBtnDark.visible === true && homeBtnDark.title === '打开主页面' && homeBtnDark.ariaLabel === '打开主页面' &&
          homeDarkColors.color !== 'rgba(0, 0, 0, 0)' && homeDarkColors.stroke === homeDarkColors.color,
          'RC36 打开主页面：深色主题下按钮可见，图标 currentColor 跟随主题文字色', JSON.stringify({ btn: homeBtnDark, colors: homeDarkColors }));
        const homeDarkShot = await capturePanelPng('quicknote-homebtn-note-dark.png');
        check(homeDarkShot.bytes > 2000 && homeDarkShot.width > 360, 'RC36 打开主页面：深色主题截图已保存', JSON.stringify(homeDarkShot));
        await mjs('window.api.setUiSettings({theme:"light"})');
        await waitFor(async () => { const a = await qjs('window.__qn.appearance()'); return !!(a && a.theme === 'light'); }, '打开主页面点击测试：恢复浅色', 4000);
        await sleep(240);
        // 一键点击：先把主窗口切到全部项目页，再真实鼠标点击 header 主页面按钮 → 主窗口回到当前项目详情、面板收起、悬浮球保留
        const gotoAllOk = await mjs('(function(){ var n=document.querySelector(\'.navi[data-page="all"]\'); if(!n) return false; n.click(); return true; })()');
        await sleep(420);
        const mainPageBeforeHome = await mjs('window.__pst.pageName()');
        check(gotoAllOk === true && mainPageBeforeHome === 'all', 'RC36 打开主页面：点击前主窗口位于全部项目页', JSON.stringify({ gotoAllOk, page: mainPageBeforeHome }));
        const hbNow = await qjs('window.__qn.headerHomeBtn()');
        const hx = hbNow.rect.x + Math.round(hbNow.rect.width / 2), hy = hbNow.rect.y + Math.round(hbNow.rect.height / 2);
        sendPanelInput({ type: 'mouseMove', x: hx, y: hy });
        await sleep(180);
        sendPanelInput({ type: 'mouseDown', x: hx, y: hy, button: 'left', clickCount: 1 });
        sendPanelInput({ type: 'mouseUp', x: hx, y: hy, button: 'left', clickCount: 1 });
        let homeNavOk = false;
        try {
          await waitFor(async () => {
            const page = await mjs('window.__pst.pageName()');
            const dp = await mjs('window.__pst.detailPathValue()');
            homeNavOk = page === 'detail' && path.resolve(String(dp || '')) === path.resolve(projA);
            return homeNavOk;
          }, '点击 header 主页面按钮切主窗口到当前项目详情', 7000);
        } catch (e) {}
        await sleep(360);
        const qAfterHome = await qstate();
        check(homeNavOk && win.isVisible() === true && qAfterHome.panelOpen === false && ballWindow().isVisible() === true,
          'RC36 打开主页面：一键点击复用 quicknote:openHome（主窗口显示并回到当前项目、面板收起、悬浮球保留）',
          JSON.stringify({ homeNavOk, page: await mjs('window.__pst.pageName()'), dp: await mjs('window.__pst.detailPathValue()'), winVisible: win.isVisible(), panelOpen: qAfterHome.panelOpen }));
        await openPanelViaShortcut();
        const domFooter = await switchTabReal('open');
        check(domFooter.footerVisible === true && domFooter.homeDisabled === false && (await qjs('!!document.getElementById("qn-open-home")')) === true,
          'RC36 打开主页面：快捷打开页底栏「打开项目主页 →」原入口仍保留可用');
        await ensurePanelClosed();
        await sleep(240);
      }

      /* ================= RC39：自动识别当前工程 + 多开聚焦 + 最近产出快捷打开 ================= */
      {
        await ensurePanelOpen();
        if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
        clearStatuses();
        await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && s.openDocs && s.openDocs.length === 0, 'RC39 多开测试前置清空状态', 5000);
        await sleep(200);

        /* ---------- quicknote-core：docs 协议解析 / 兼容旧状态 / 聚合 / 签名 ---------- */
        {
          const unitNow = Date.now();
          const rawDocsStatus = JSON.stringify({
            host: 'c4d', filePath: relToFull(projA, A_C4D_REL), projectPath: projA, projectName: '星河汽车TVC',
            unsaved: false, activeDocId: 'u-d2', activeAtMs: unitNow, updatedAt: unitNow, updatedAtMs: unitNow,
            updatedAt: new Date(unitNow).toISOString(),
            docs: [
              { docId: 'u-d1', filePath: relToFull(projA, A_NONSTD_REL), unsaved: false, title: '灯光测试_最终版.c4d', updatedAtMs: unitNow - 200, activeAtMs: 0, active: false },
              { docId: 'u-d2', filePath: relToFull(projA, A_C4D_REL), unsaved: false, title: '星河汽车_CG_产品镜头_V03_凯文.c4d', updatedAtMs: unitNow, activeAtMs: unitNow, active: true }
            ]
          });
          const parsedDocs = core.parseStatusRaw(rawDocsStatus, 'c4d');
          const legacyParsed = core.parseStatusRaw(JSON.stringify({ host: 'ae', filePath: relToFull(projA, A_MAIN_REL), updatedAtMs: unitNow - 500, updatedAt: new Date(unitNow - 500).toISOString(), unsaved: false }), 'ae');
          check(!!parsedDocs && parsedDocs.activeDocId === 'u-d2' && parsedDocs.docs.length === 2 && parsedDocs.docs.find(d => d.docId === 'u-d2').active === true && parsedDocs.docs.find(d => d.docId === 'u-d1').active === false && parsedDocs.filePath === relToFull(projA, A_C4D_REL),
            'quicknote-core：新状态 docs 数组 / activeDocId / active 标记解析正确，顶层兼容字段保留', JSON.stringify(parsedDocs));
          check(!!legacyParsed && legacyParsed.docs.length === 1 && legacyParsed.docs[0].active === true && legacyParsed.docs[0].filePath === relToFull(projA, A_MAIN_REL),
            'quicknote-core：旧状态文件无 docs 时合成单条 active 文档，兼容旧插件', JSON.stringify(legacyParsed));
          const docsCollected = core.collectOpenDocs([parsedDocs, legacyParsed], { nowMs: unitNow, ttlMs: 8000, fileExists: () => true });
          const sigA = core.openDocsSignature(docsCollected);
          const rawHeartbeat = JSON.parse(rawDocsStatus);
          rawHeartbeat.updatedAtMs = rawHeartbeat.updatedAt = unitNow + 1234;
          rawHeartbeat.docs.forEach(d => { d.updatedAtMs = unitNow + 1234; });
          const parsedHeartbeat = core.parseStatusRaw(JSON.stringify(rawHeartbeat), 'c4d');
          const docsCollectedB = core.collectOpenDocs([parsedHeartbeat, legacyParsed], { nowMs: unitNow + 1500, ttlMs: 8000, fileExists: () => true });
          const sigB = core.openDocsSignature(docsCollectedB);
          const rawNoActive = JSON.parse(rawDocsStatus);
          delete rawNoActive.activeAtMs;
          rawNoActive.docs.forEach(d => { delete d.activeAtMs; d.updatedAtMs = unitNow + 777; });
          const parsedNoActive = core.parseStatusRaw(JSON.stringify(rawNoActive), 'c4d');
          const activeNoAt = parsedNoActive && parsedNoActive.docs.find(d => d.active);
          const tieA = core.pickFocusedDoc([
            { host: 'c4d', docKey: 'c4d|doc|tie-b', active: true, activeAtMs: 100, updatedAtMs: 5000 },
            { host: 'ae', docKey: 'ae|doc|tie-a', active: true, activeAtMs: 100, updatedAtMs: 10 }
          ], {});
          check(rawHeartbeat.activeAtMs === unitNow && rawHeartbeat.docs[1].activeAtMs === unitNow &&
            parsedHeartbeat.docs.find(d => d.docId === 'u-d2').activeAtMs === unitNow &&
            !!parsedNoActive && activeNoAt && activeNoAt.activeAtMs === 0 && parsedNoActive.activeAtMs === 0 &&
            tieA && tieA.host === 'ae',
            'P1-1 quicknote-core：心跳只改 updatedAtMs 不改 activeAtMs；缺 activeAtMs 时不用 updatedAtMs 兜底；pickFocusedDoc 不按心跳 updatedAtMs 决胜',
            JSON.stringify({ hbActive: parsedHeartbeat.docs.find(d => d.docId === 'u-d2').activeAtMs, noAt: activeNoAt && activeNoAt.activeAtMs, tie: tieA && tieA.host }));
          const parsedAdded = JSON.parse(rawDocsStatus);
          parsedAdded.docs.push({ docId: 'u-d3', filePath: '', unsaved: true, title: '未保存草稿', active: false, updatedAtMs: unitNow + 1000, activeAtMs: 0 });
          const docsCollectedC = core.collectOpenDocs([parsedAdded, legacyParsed], { nowMs: unitNow + 1500, ttlMs: 8000, fileExists: () => true });
          const sigC = core.openDocsSignature(docsCollectedC);
          const pickedU = core.pickFocusedDoc(docsCollected, {});
          check(docsCollected.length === 3 && docsCollected.filter(d => d.active).length === 2 && sigA === sigB && sigA !== sigC && pickedU && pickedU.docId === 'u-d2',
            'quicknote-core：跨宿主聚合 3 文档（C4D 活动 u-d2 优先），心跳时间变化签名不变、新增/活动变化签名变化', JSON.stringify({ n: docsCollected.length, active: docsCollected.filter(d => d.active).length, picked: pickedU && pickedU.docId, sameHeartbeat: sigA === sigB }));
        }

        /* ---------- recent-outputs-core：类型/来源/去重/limit 20/missing 纯数据层 ---------- */
        {
          const roCore = require('./recent-outputs-core');
          const unitRows = [];
          for (let i = 0; i < 25; i++) unitRows.push({ fileName: 'out_' + i + '.mp4', fullPath: 'C:/tmp/rc39/out_' + i + '.mp4', ext: 'mp4', kind: 'file', mtimeMs: 1000 + i, size: 64 });
          unitRows.push({ fileName: 'out_9.mp4', fullPath: 'C:/tmp/rc39/out_9.mp4', ext: 'mp4', kind: 'file', mtimeMs: 5000, source: { displayName: '主合成', version: 'V05' }, ledgerId: 'unit-ledger-1' });
          unitRows.push({ fileName: 'missing.mp4', fullPath: 'C:/tmp/rc39/missing.mp4', ext: 'mp4', kind: 'file', mtimeMs: 6000 });
          unitRows.push({ fileName: 'seq_<frame>.png', fullPath: 'C:/tmp/rc39/seq', kind: 'sequence', prefix: 'seq_', frameCount: 3, first: 'seq_0001.png', ext: 'png', mtimeMs: 7000, sourceLabel: '备选 · V01' });
          unitRows.push({ fileName: 'seq_<frame>.png', fullPath: 'C:/tmp/rc39/seq', kind: 'sequence', prefix: 'seq_', frameCount: 3, first: 'seq_0001.png', ext: 'png', mtimeMs: 6500, sourceLabel: '主合成 · V02' });
          unitRows.push({ fileName: 'note.txt', fullPath: 'C:/tmp/rc39/note.txt', ext: 'txt', kind: 'file', mtimeMs: 8000 });
          const built = roCore.buildRecentOutputs(unitRows, { limit: 20, nowMs: 20000, pathExists: p => p !== 'C:/tmp/rc39/missing.mp4' });
          const builtSeq = built.find(r => r.kind === 'sequence');
          const builtMissing = built.find(r => r.fileName === 'missing.mp4');
          const builtMerged = built.find(r => r.fullPath === 'C:/tmp/rc39/out_9.mp4');
          const dupFiles = built.filter(r => r.fullPath === 'C:/tmp/rc39/out_9.mp4');
          const dupSeqs = built.filter(r => r.kind === 'sequence');
          check(built.length === 20 && built[0] && built[0].fileName === 'note.txt' && built[0].typeKey === 'file' && builtSeq && builtSeq.kind === 'sequence' && builtSeq.typeKey === 'sequence' && builtSeq.typeLabel === '序列' && dupSeqs.length === 1 && dupSeqs[0].sourceLabel === '备选 · V01' && builtMissing && builtMissing.missing === true && builtMissing.exists === false && built[2] && built[2].fileName === 'missing.mp4' && built[2].missing === true,
            'recent-outputs-core：limit 20 截断、mtime 倒序、序列去重、缺失文件保留并标记 missing', JSON.stringify({ len: built.length, top: built.slice(0, 3).map(r => ({ n: r.fileName, m: r.missing, t: r.typeKey, s: r.sourceLabel })) }));
          check(dupFiles.length === 1 && builtMerged && builtMerged.ledgerId === 'unit-ledger-1' && builtMerged.sourceLabel === '主合成 · V05' && builtMerged.hasSource === true && builtMerged.mtimeMs === 5000 && roCore.classifyOutputType({ ext: 'jpg' }).typeKey === 'image' && roCore.classifyOutputType({ ext: 'wav' }).typeKey === 'audio' && roCore.classifyOutputType({ ext: 'aep' }).typeKey === 'project' && roCore.classifyOutputType({ ext: 'txt' }).typeKey === 'file',
            'recent-outputs-core：同路径扫描+台账行合并为 1 条并保留来源/台账 id，类型分类 video/image/audio/project/file 正确', JSON.stringify({ merged: builtMerged && { l: builtMerged.ledgerId, s: builtMerged.sourceLabel, m: builtMerged.mtimeMs } }));
        }

        /* ---------- 无宿主工程回退：不显示多开条/跟随，内容回退激活项目 A ---------- */
        {
          const domNoHost = await grabDom();
          check(domNoHost.projName === '星河汽车TVC' && domNoHost.projId === 'P201' && domNoHost.eyebrowText.indexOf('当前激活项目') >= 0 &&
            domNoHost.currentClass.indexOf('is-none') >= 0 && domNoHost.currentText === '未检测到当前打开的工程' &&
            domNoHost.docChips.length === 0 && domNoHost.follow.visible === false && domNoHost.outside.visible === false &&
            domNoHost.recentRows.length === 3 && domNoHost.quickRows.length === 9 && domNoHost.targetValue === '',
            '无宿主工程回退：头部/内容为激活项目 A（最近备注 3、快捷打开 9），多开条/跟随/提示隐藏，当前未检测到', JSON.stringify({ proj: domNoHost.projName, cur: domNoHost.currentText, chips: domNoHost.docChips.length, follow: domNoHost.follow.visible }));
          check(domNoHost.focusActs.visible === true && domNoHost.focusActs.topActsExists === false && domNoHost.focusActs.focusFolderDisabled === true && domNoHost.focusActs.projectFolderExists === true && domNoHost.focusActs.projectDetailExists === true && domNoHost.focusActs.projectFolderDisabled === false && domNoHost.focusActs.projectDetailDisabled === false && domNoHost.focusActs.focusFolderTitle.indexOf('没有聚焦') >= 0,
            '无宿主工程：顶部无旧聚焦操作条，当前工程栏仅工程目录按钮禁用并说明；项目目录/项目详情入口在详情子页可达', JSON.stringify(domNoHost.focusActs));
          const recentA = await qstate();
          check(Array.isArray(recentA.recentOutputs) && recentA.recentOutputs.length === 0 && recentA.outsideSave === null, '无最近产出项目：recentOutputs 空数组、无项目外提示', JSON.stringify({ len: recentA.recentOutputs && recentA.recentOutputs.length, outside: recentA.outsideSave }));
        }

        /* ---------- 多宿主 + 同宿主多文档（AE 2 + C4D 2）：自动跟随最近活动 / 点击固定 / 恢复跟随 ---------- */
        {
          const tBase = Date.now();
          const aeDocs = [
            { docId: 'rc39-ae-main', filePath: relToFull(projA, A_MAIN_REL), unsaved: false, title: '星河汽车_AE_主合成_V05_凯文.aep', updatedAtMs: tBase - 400, activeAtMs: tBase - 400, active: false },
            { docId: 'rc39-ae-alt', filePath: relToFull(projA, A_ALT_REL), unsaved: false, title: '星河汽车_AE_备选合成_V01_凯文.aep', updatedAtMs: tBase - 300, activeAtMs: 0, active: false }
          ];
          const c4dDocs = [
            { docId: 'rc39-c4d-main', filePath: relToFull(projA, A_C4D_REL), unsaved: false, title: '星河汽车_CG_产品镜头_V03_凯文.c4d', updatedAtMs: tBase, activeAtMs: tBase, active: false },
            { docId: 'rc39-c4d-alt', filePath: relToFull(projA, A_NONSTD_REL), unsaved: false, title: '灯光测试_最终版.c4d', updatedAtMs: tBase - 200, activeAtMs: 0, active: false }
          ];
          writeDocsStatus('ae', aeDocs, 'rc39-ae-main', tBase - 500);
          writeDocsStatus('c4d', c4dDocs, 'rc39-c4d-main', tBase);
          const t0Docs = Date.now();
          const stMulti = await waitQState(s => s.openDocs && s.openDocs.length === 4 && s.focusedDoc && s.focusedDoc.docId === 'rc39-c4d-main' && s.focusedOpen && s.focusedOpen.status === 'open', 'RC39 多宿主多文档聚合生效', 5000);
          const docsElapsed = Date.now() - t0Docs;
          await sleep(260);
          const domMulti = await grabDom();
          const docKeys = stMulti.openDocs.map(d => d.host + ':' + d.docId);
          check(stMulti.openDocs.length === 4 && docKeys.indexOf('ae:rc39-ae-main') >= 0 && docKeys.indexOf('ae:rc39-ae-alt') >= 0 && docKeys.indexOf('c4d:rc39-c4d-main') >= 0 && docKeys.indexOf('c4d:rc39-c4d-alt') >= 0 && stMulti.focusMode === 'follow' && stMulti.focusProject.id === 'P201' && stMulti.contentProject.id === 'P201' && stMulti.active.id === 'P201',
            '多宿主+同宿主多文档聚合：AE 2 + C4D 2 共 4 个打开工程，follow 默认聚焦最近活动 C4D 主文档', JSON.stringify({ docs: docKeys, focus: stMulti.focusedDoc && stMulti.focusedDoc.docId }));
          check(domMulti.docChips.length === 4 && domMulti.follow.visible === true && domMulti.follow.on === true && domMulti.follow.pressed === true &&
            domMulti.docChips.filter(c => c.focused).length === 1 && domMulti.docChips.find(c => c.focused).docKey === stMulti.focusedDoc.docKey &&
            domMulti.docChips.filter(c => c.activeTag === '活动').length === 2 && domMulti.docChips.every(c => c.hostText && c.name && c.project === '星河汽车TVC') &&
            domMulti.currentMainText === '当前工程：产品镜头 · V03' && domMulti.currentPillText === 'C4D 当前打开' && domMulti.targetValue === winRel(A_C4D_REL) && domMulti.placeholder === '给「产品镜头 · V03」写备注…',
            '多开条 UI：4 个胶囊（宿主/名称/项目/活动标记）、当前聚焦高亮、跟随按钮 on，顶部/默认目标/placeholder 跟随 C4D 活动文档', JSON.stringify({ chips: domMulti.docChips.map(c => c.text), follow: domMulti.follow, target: domMulti.targetValue }));
          const aeMainDoc = stMulti.openDocs.find(d => d.docId === 'rc39-ae-main');
          await qjs('(function(){ var els=document.querySelectorAll("#qn-doc-chips .qn-doc-chip"); for(var i=0;i<els.length;i++){ if(els[i].dataset.docKey===' + JSON.stringify(aeMainDoc.docKey) + '){ els[i].click(); return true; } } return false; })()');
          const stPin = await waitQState(s => s.focusMode === 'pinned' && s.pinnedDocKey === aeMainDoc.docKey && s.focusedDoc && s.focusedDoc.docId === 'rc39-ae-main', '点击胶囊固定聚焦 AE 主工程', 4000);
          await sleep(220);
          const domPin = await grabDom();
          check(stPin.focusedOpen.displayName === '主合成 · V05' && domPin.docChips.find(c => c.focused).docKey === aeMainDoc.docKey && domPin.follow.on === false && domPin.follow.pressed === false &&
            domPin.currentMainText === '当前工程：主合成 · V05' && domPin.currentPillText === 'AE 当前打开' && domPin.targetValue === winRel(A_MAIN_REL) && domPin.placeholder === '给「主合成 · V05」写备注…',
            '点击工程胶囊立即固定聚焦：聚焦条/默认目标/placeholder 切到 AE 主工程，跟随按钮关闭', JSON.stringify({ mode: stPin.focusMode, cur: domPin.currentMainText, target: domPin.targetValue, follow: domPin.follow }));
          // 固定期间宿主活动/心跳更新（C4D 仍是最近活动）不抢走固定聚焦
          const c4dBeatTs = Date.now() + 100;
          writeDocsStatus('c4d', c4dDocs.map(d => Object.assign({}, d, { updatedAtMs: d.active ? c4dBeatTs : d.updatedAtMs })), 'rc39-c4d-main', c4dBeatTs);
          await sleep(620);
          const stStillPin = await qstate();
          check(stStillPin.focusMode === 'pinned' && stStillPin.focusedDoc && stStillPin.focusedDoc.docId === 'rc39-ae-main' && stStillPin.focusedOpen.displayName === '主合成 · V05',
            '固定聚焦期间宿主活动/心跳变化不改变当前聚焦工程', JSON.stringify({ mode: stStillPin.focusMode, focus: stStillPin.focusedDoc && stStillPin.focusedDoc.docId }));
          // 点击跟随活动 -> 立即跟随最新活动 C4D
          await qjs('document.getElementById("qn-follow-btn").click(); true');
          const stFollow = await waitQState(s => s.focusMode === 'follow' && s.pinnedDocKey === '' && s.focusedDoc && s.focusedDoc.docId === 'rc39-c4d-main', '点击跟随活动恢复自动聚焦', 4000);
          await sleep(220);
          const domFollow = await grabDom();
          check(stFollow.focusedOpen.displayName === '产品镜头 · V03' && domFollow.follow.on === true && domFollow.follow.pressed === true && domFollow.currentMainText === '当前工程：产品镜头 · V03' && domFollow.targetValue === winRel(A_C4D_REL),
            '点击「跟随活动」恢复 follow：重新聚焦最近活动 C4D 工程并更新默认目标', JSON.stringify({ focus: stFollow.focusedOpen.displayName, follow: domFollow.follow }));
          const latencyOk = docsElapsed < 2200;
          check(latencyOk, '状态文件变化到悬浮球状态/UI 更新延迟在 2 秒内', JSON.stringify({ docsElapsed }));
          // 跨项目多开：C4D 同时打开 A 产品镜头(active) + B 产品渲染(非活动)，AE 仍 A 2 份
          const bDocId = 'rc39-b-c4d';
          const bKeyRel = '04_CG三维工程/01_三维源工程/新岚科技_CG_产品渲染_V02_凯文.c4d';
          const mixedT = Date.now() + 200;
          writeDocsStatus('c4d', [
            { docId: 'rc39-c4d-main', filePath: relToFull(projA, A_C4D_REL), unsaved: false, title: '星河汽车_CG_产品镜头_V03_凯文.c4d', updatedAtMs: mixedT, activeAtMs: mixedT, active: true },
            { docId: bDocId, filePath: relToFull(projB, bKeyRel), unsaved: false, title: '新岚科技_CG_产品渲染_V02_凯文.c4d', updatedAtMs: mixedT - 100, activeAtMs: 0, active: false }
          ], 'rc39-c4d-main', mixedT);
          const stMixed = await waitQState(s => s.openDocs && s.openDocs.length === 4 && s.openDocs.some(d => d.docId === bDocId) && s.focusMode === 'follow' && s.contentProject && s.contentProject.id === 'P201', 'C4D 多开含 B 项目文档聚合', 5000);
          const bChip = stMixed.openDocs.find(d => d.docId === bDocId);
          await sleep(180);
          const domMixed = await grabDom();
          check(domMixed.docChips.length === 4 && domMixed.docChips.find(c => c.docKey === bChip.docKey).project === '新岚科技产品片' && domMixed.docChips.filter(c => c.activeTag === '活动').length === 2,
            '跨项目多开胶囊：B 文档胶囊显示所属项目《新岚科技产品片》，宿主活动标记仍为各宿主 active 文档', JSON.stringify({ chips: domMixed.docChips.map(c => c.text) }));
          await qjs('(function(){ var els=document.querySelectorAll("#qn-doc-chips .qn-doc-chip"); for(var i=0;i<els.length;i++){ if(els[i].dataset.docKey===' + JSON.stringify(bChip.docKey) + '){ els[i].click(); return true; } } return false; })()');
          const stFocusB = await waitQState(s => s.focusMode === 'pinned' && s.focusedDoc && s.focusedDoc.docId === bDocId && s.focusProject && s.focusProject.id === 'P202' && s.contentProject && s.contentProject.id === 'P202', '点击 B 工程胶囊固定并切内容项目 B', 4000);
          await sleep(260);
          const domFocusB = await grabDom();
          check(stFocusB.active && stFocusB.active.id === 'P201' && stFocusB.currentOpen && stFocusB.currentOpen.status === 'active' && stFocusB.currentOpen.fileName === '星河汽车_CG_产品镜头_V03_凯文.c4d' && domFocusB.projName === '新岚科技产品片' && domFocusB.projId === 'P202' && domFocusB.eyebrowText.indexOf('当前聚焦项目') >= 0 &&
            domFocusB.recentRows.length === 2 && domFocusB.recentRows[0].displayName === '主合成 · V03' && domFocusB.recentRows[1].displayName === '产品渲染 · V02' &&
            domFocusB.quickRows.length === 2 && domFocusB.tabs.openCount === 2 && domFocusB.targetValue === winRel(bKeyRel) && domFocusB.placeholder === '给「产品渲染 · V02」写备注…' &&
            domFocusB.currentClass.indexOf('is-other') >= 0 && domFocusB.currentMainText === '当前工程：产品渲染 · V02（新岚科技产品片）' && domFocusB.currentPillText === 'C4D 当前打开',
            '多开跨项目点击聚焦：内容切到 B（头部/最近备注 2/快捷打开 2/默认目标 B 产品渲染），配置 active 仍 A 不变', JSON.stringify({ active: stFocusB.active && stFocusB.active.id, proj: domFocusB.projName, recent: domFocusB.recentRows.map(r => r.displayName), quick: domFocusB.quickRows.length, target: domFocusB.targetValue, cur: domFocusB.currentMainText, pill: domFocusB.currentPillText, ph: domFocusB.placeholder, cls: domFocusB.currentClass, tabs: domFocusB.tabs }));
          if (domFocusB.docChips.length === 4 && domFocusB.currentMainText.indexOf('新岚科技') >= 0) {
            await hideToastForShot();
            await capturePanelPng('quicknote-rc39-multi-docs.png').catch(() => {});
          }
          // 再点 A 产品镜头胶囊 -> 内容切回 A；聚焦快捷操作
          const aC4dDoc = stFocusB.openDocs.find(d => d.docId === 'rc39-c4d-main');
          await qjs('(function(){ var els=document.querySelectorAll("#qn-doc-chips .qn-doc-chip"); for(var i=0;i<els.length;i++){ if(els[i].dataset.docKey===' + JSON.stringify(aC4dDoc.docKey) + '){ els[i].click(); return true; } } return false; })()');
          const stFocusA = await waitQState(s => s.focusedDoc && s.focusedDoc.docId === 'rc39-c4d-main' && s.contentProject && s.contentProject.id === 'P201', '点击 A 工程胶囊切回内容项目 A', 4000);
          await sleep(240);
          const domFocusA = await grabDom();
          check(stFocusA.focusedOpen.displayName === '产品镜头 · V03' && domFocusA.projName === '星河汽车TVC' && domFocusA.recentRows.length === 3 && domFocusA.quickRows.length === 9 && domFocusA.targetValue === winRel(A_C4D_REL) &&
            domFocusA.focusActs.visible === true && domFocusA.focusActs.topActsExists === false && domFocusA.focusActs.focusFolderDisabled === false && domFocusA.focusActs.projectFolderExists === true && domFocusA.focusActs.projectDetailExists === true && domFocusA.focusActs.projectFolderDisabled === false && domFocusA.focusActs.projectDetailDisabled === false,
            '点击 A 工程胶囊切回：最近备注 3 / 快捷打开 9 / 默认目标 A 产品镜头，工程栏目录按钮可用；旧顶部操作条已移除（项目目录/详情在详情子页）', JSON.stringify({ recent: domFocusA.recentRows.length, quick: domFocusA.quickRows.length, acts: domFocusA.focusActs }));
          global.__pstQuicknoteLastOpened = null;
          await qjs('document.getElementById("qn-current-folder").click(); true');
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'engineeringFolder', '工程栏目录按钮：工程目录', 3000).catch(() => {});
          check(global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'engineeringFolder' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(path.dirname(relToFull(projA, A_C4D_REL))),
            '当前工程栏目录图标按钮「工程目录」调用 openEngineeringFolder 打开聚焦工程所在目录', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          await qjs('document.getElementById("qn-follow-btn").click(); true');
          await waitQState(s => s.focusMode === 'follow', '聚焦操作后恢复跟随', 3000);
          await sleep(180);
          /* 项目目录 / 项目详情收进详情子页：先通过最近备注进入工程详情，再点底部动作区 */
          await qjs('(function(){ var r=document.querySelector(".qn-recent-row"); if(!r) return false; r.click(); return true; })()');
          await sleep(220);
          const domDetailActs = await grabDom();
          check(domDetailActs.detail.open === true && domDetailActs.focusActs.detailProjectFolderExists === true && domDetailActs.focusActs.detailProjectFolderVisible === true && domDetailActs.focusActs.detailProjectFolderTitle.indexOf('项目目录') >= 0 && domDetailActs.focusActs.detailMainVisible === true && domDetailActs.focusActs.detailMainText === '在主窗口查看 →' && domDetailActs.focusActs.labels.indexOf('项目目录') >= 0,
            '详情子页底部动作区提供「项目目录」与「在主窗口查看 →」（项目详情入口），不重复造顶部按钮', JSON.stringify({ detail: domDetailActs.detail.open, acts: domDetailActs.focusActs }));
          global.__pstQuicknoteLastOpened = null;
          await qjs('document.getElementById("qn-detail-project-folder").click(); true');
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'folder', '详情子页：项目目录', 3000).catch(() => {});
          const pfHook = global.__pstQuicknoteLastOpened;
          if (!pfHook || pfHook.type !== 'folder') {
            const dbgPF = await qjs('(function(){ var b=document.getElementById("qn-detail-project-folder"); var t=document.getElementById("qn-toast"); return { hasApi: typeof window.qnApi.openProjectFolder, disabled: b && b.disabled, hidden: b && b.hidden, toast: t ? t.textContent : "", toastHidden: t ? t.hidden : null }; })()');
            check(false, '详情子页「项目目录」调用 openProjectFolder 打开聚焦项目目录', JSON.stringify({ hook: pfHook, dbgPF }));
          } else {
            check(!!pfHook && pfHook.type === 'folder' && path.resolve(pfHook.path) === path.resolve(projA),
              '详情子页「项目目录」调用 openProjectFolder 打开聚焦项目目录', JSON.stringify(pfHook));
          }
          // 项目详情快捷操作：主窗口先停全部项目页，再点详情子页「在主窗口查看 →」进入项目详情
          await mjs('(function(){ var n=document.querySelector(\'.navi[data-page="all"]\'); if(n) n.click(); return true; })()');
          await sleep(420);
          const beforeNavPage = await mjs('window.__pst.pageName()');
          await qjs('document.getElementById("qn-detail-main").click(); true');
          let projectNavOk = false;
          try {
            await waitFor(async () => {
              const p = await mjs('window.__pst.pageName()');
              const dp = await mjs('window.__pst.detailPathValue()');
              projectNavOk = p === 'detail' && path.resolve(String(dp || '')) === path.resolve(projA);
              return projectNavOk;
            }, '详情子页项目详情导航', 6000);
          } catch (e) {}
          await sleep(260);
          const stAfterNav = await qstate();
          check(projectNavOk && beforeNavPage === 'all' && stAfterNav.panelOpen === false && win.isVisible() === true,
            '详情子页「在主窗口查看 →」复用 openRecent 导航主窗口到聚焦项目详情并收起面板', JSON.stringify({ beforeNavPage, projectNavOk, panelOpen: stAfterNav.panelOpen }));
          await ensurePanelOpen();
          await sleep(200);
        }

        /* ---------- P1-1 心跳稳定性：两宿主交替心跳不触发 onChange/聚焦翻转、悬浮球输入草稿不被清空；真实切换才聚焦变化 ---------- */
        {
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && s.openDocs && s.openDocs.length === 0, 'P1-1 心跳测试前置清空状态', 5000);
          await sleep(160);
          const hbBase = Date.now() - 6000;
          const aeHbFile = relToFull(projA, A_MAIN_REL);
          const c4dHbFile = relToFull(projA, A_C4D_REL);
          const c4dAltFile = relToFull(projA, A_ALT_REL);
          const aeHbAt = hbBase - 1200;
          const c4dHbAt = hbBase - 500;
          writeInstanceDocsStatus('ae', 'hb-ae', [
            { docId: 'p1-ae', filePath: aeHbFile, unsaved: false, title: '星河汽车_AE_主合成_V05_凯文.aep', active: true, activeAtMs: aeHbAt, updatedAtMs: hbBase }
          ], 'p1-ae', hbBase, { mirror: false });
          writeInstanceDocsStatus('c4d', 'hb-c4d', [
            { docId: 'p1-c4d', filePath: c4dHbFile, unsaved: false, title: '星河汽车_CG_产品镜头_V03_凯文.c4d', active: true, activeAtMs: c4dHbAt, updatedAtMs: hbBase }
          ], 'p1-c4d', hbBase, { mirror: false });
          const stHb0 = await waitQState(s => s.openDocs && s.openDocs.length === 2 && s.focusedDoc && s.focusedDoc.docId === 'p1-c4d' && s.focusedOpen && s.focusedOpen.status === 'open', 'P1-1 新协议两宿主初始聚焦 C4D', 5000);
          await sleep(200);
          await setTextarea('心跳期间保留的草稿');
          const draftBeforeHb = await getTextareaValue();
          const focusedSeq = [];
          let hbBeat = hbBase;
          for (let hi = 0; hi < 6; hi++) {
            hbBeat += 500;
            if (hi % 2 === 0) {
              writeInstanceDocsStatus('ae', 'hb-ae', [
                { docId: 'p1-ae', filePath: aeHbFile, unsaved: false, title: '星河汽车_AE_主合成_V05_凯文.aep', active: true, activeAtMs: aeHbAt, updatedAtMs: hbBeat }
              ], 'p1-ae', hbBeat, { mirror: false });
            } else {
              writeInstanceDocsStatus('c4d', 'hb-c4d', [
                { docId: 'p1-c4d', filePath: c4dHbFile, unsaved: false, title: '星河汽车_CG_产品镜头_V03_凯文.c4d', active: true, activeAtMs: c4dHbAt, updatedAtMs: hbBeat }
              ], 'p1-c4d', hbBeat, { mirror: false });
            }
            await sleep(280);
            const ss = await qstate();
            focusedSeq.push(ss.focusedDoc && ss.focusedDoc.docId);
          }
          const stHbAfter = await qstate();
          const draftAfterHb = await getTextareaValue();
          check(stHb0 && stHb0.focusedOpen && stHb0.focusedOpen.displayName === '产品镜头 · V03' &&
            focusedSeq.length === 6 && focusedSeq.every(x => x === 'p1-c4d') &&
            stHbAfter.focusedDoc && stHbAfter.focusedDoc.docId === 'p1-c4d' &&
            stHbAfter.focusedOpen && stHbAfter.focusedOpen.displayName === '产品镜头 · V03' &&
            stHbAfter.contentProject && stHbAfter.contentProject.id === 'P201' &&
            draftBeforeHb === '心跳期间保留的草稿' && draftAfterHb === '心跳期间保留的草稿',
            'P1-1 两宿主交替心跳（updatedAtMs 前进、activeAtMs 不变）：聚焦/内容项目全程稳定，正在输入的草稿不被清空',
            JSON.stringify({ seq: focusedSeq, focused: stHbAfter.focusedDoc && stHbAfter.focusedDoc.docId, draft: draftAfterHb, proj: stHbAfter.contentProject && stHbAfter.contentProject.id }));
          // 真实切换 C4D 活动文档（旧文档非活动、新文档 activeAtMs 更新）→ 才更新聚焦并触发内容变化
          const swAt = Date.now() - 100;
          writeInstanceDocsStatus('c4d', 'hb-c4d', [
            { docId: 'p1-c4d', filePath: c4dHbFile, unsaved: false, title: '星河汽车_CG_产品镜头_V03_凯文.c4d', active: false, activeAtMs: c4dHbAt, updatedAtMs: swAt - 10 },
            { docId: 'p1-c4d-alt', filePath: c4dAltFile, unsaved: false, title: '星河汽车_AE_备选合成_V01_凯文.aep', active: true, activeAtMs: swAt, updatedAtMs: swAt }
          ], 'p1-c4d-alt', swAt, { mirror: false });
          const stHbSwitch = await waitQState(s => s.focusedDoc && s.focusedDoc.docId === 'p1-c4d-alt' && s.focusedOpen && s.focusedOpen.displayName === '备选合成 · V01' && s.openDocs && s.openDocs.length === 3,
            'P1-1 真实切换活动文档后聚焦更新到新文档', 5000);
          await sleep(180);
          const stHbSwitchNow = await qstate();
          check(stHbSwitch && stHbSwitchNow.focusedDoc && stHbSwitchNow.focusedDoc.docId === 'p1-c4d-alt' &&
            stHbSwitchNow.focusedOpen.displayName === '备选合成 · V01' && stHbSwitchNow.focusedOpen.filePath === c4dAltFile &&
            stHbSwitchNow.openDocs.filter(d => d.active).length === 2,
            'P1-1 真实切换：active 标记/activeAtMs 变化触发聚焦切换到 C4D 新活动文档，旧文档仍保留打开列表',
            JSON.stringify({ focused: stHbSwitchNow.focusedDoc && stHbSwitchNow.focusedDoc.docId, active: stHbSwitchNow.openDocs && stHbSwitchNow.openDocs.filter(d => d.active).map(d => d.docId) }));
        }

        /* ---------- P2-1 同宿主多实例状态：两 AE 实例独立文件聚合成两个打开文档，pin 不因另一实例心跳丢失，关闭实例才移除 ---------- */
        {
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && s.openDocs && s.openDocs.length === 0, 'P2-1 多实例测试前置清空状态', 5000);
          await sleep(160);
          const miBase = Date.now() - 5000;
          const miAe1File = relToFull(projA, A_MAIN_REL);
          const miAe2File = relToFull(projA, A_ALT_REL);
          const miC4dFile = relToFull(projA, A_C4D_REL);
          const miAe1At = miBase - 900;
          const miAe2At = miBase - 450;
          writeInstanceDocsStatus('c4d', 'mi-c4d', [
            { docId: 'p2-c4d', filePath: miC4dFile, unsaved: false, title: '星河汽车_CG_产品镜头_V03_凯文.c4d', active: true, activeAtMs: miBase - 1300, updatedAtMs: miBase }
          ], 'p2-c4d', miBase, { mirror: false });
          writeInstanceDocsStatus('ae', 'mi-inst1', [
            { docId: 'p2-ae1', filePath: miAe1File, unsaved: false, title: '星河汽车_AE_主合成_V05_凯文.aep', active: true, activeAtMs: miAe1At, updatedAtMs: miBase }
          ], 'p2-ae1', miBase, { mirror: false });
          writeInstanceDocsStatus('ae', 'mi-inst2', [
            { docId: 'p2-ae2', filePath: miAe2File, unsaved: false, title: '星河汽车_AE_备选合成_V01_凯文.aep', active: true, activeAtMs: miAe2At, updatedAtMs: miBase }
          ], 'p2-ae2', miBase, { mirror: true });
          const stMi0 = await waitQState(s => s.openDocs && s.openDocs.length === 3 && s.openDocs.filter(d => d.host === 'ae').length === 2 && s.focusedDoc && s.focusedDoc.docId === 'p2-ae2',
            'P2-1 两 AE 实例独立状态文件聚合成 2 个 AE 文档且聚焦最近激活 ae2', 5000);
          await sleep(180);
          const domMi0 = await grabDom();
          check(stMi0.openDocs.length === 3 && stMi0.openDocs.some(d => d.docId === 'p2-ae1') && stMi0.openDocs.some(d => d.docId === 'p2-ae2') &&
            stMi0.focusedDoc.docId === 'p2-ae2' && domMi0.docChips.length === 3 && domMi0.docChips.filter(c => c.hostText === 'AE').length === 2 &&
            domMi0.docChips.filter(c => c.activeTag === '活动').length === 3,
            'P2-1 多实例：悬浮球同时列出同宿主两个 AE 实例文档（共 3 胶囊），各自活动标记保留、聚焦按真实激活时间',
            JSON.stringify({ docs: stMi0.openDocs.map(d => d.docId), chips: domMi0.docChips.map(c => c.text), active: domMi0.docChips.filter(c => c.activeTag === '活动').map(c => c.text) }));
          // 点击 pin AE 实例 1
          const ae1Key = stMi0.openDocs.find(d => d.docId === 'p2-ae1').docKey;
          await qjs('(function(){ var els=document.querySelectorAll("#qn-doc-chips .qn-doc-chip"); for(var i=0;i<els.length;i++){ if(els[i].dataset.docKey===' + JSON.stringify(ae1Key) + '){ els[i].click(); return true; } } return false; })()');
          const stMiPin = await waitQState(s => s.focusMode === 'pinned' && s.pinnedDocKey === ae1Key && s.focusedDoc && s.focusedDoc.docId === 'p2-ae1', 'P2-1 点击胶囊固定 AE 实例 1 文档', 4000);
          await sleep(180);
          // 另一 AE 实例心跳（镜像同步更新）：不得让 pinned 文档消失或 pin 被复位
          const miBeat = Date.now();
          writeInstanceDocsStatus('ae', 'mi-inst2', [
            { docId: 'p2-ae2', filePath: miAe2File, unsaved: false, title: '星河汽车_AE_备选合成_V01_凯文.aep', active: true, activeAtMs: miAe2At, updatedAtMs: miBeat }
          ], 'p2-ae2', miBeat, { mirror: true });
          await sleep(360);
          const stMiPin2 = await qstate();
          check(stMiPin && stMiPin2.focusMode === 'pinned' && stMiPin2.pinnedDocKey === ae1Key && stMiPin2.focusedDoc && stMiPin2.focusedDoc.docId === 'p2-ae1' &&
            stMiPin2.openDocs && stMiPin2.openDocs.length === 3,
            'P2-1 同宿主另一实例写心跳/镜像不覆盖已打开文档，pin 保持不复位',
            JSON.stringify({ mode: stMiPin2.focusMode, pin: stMiPin2.pinnedDocKey, focus: stMiPin2.focusedDoc && stMiPin2.focusedDoc.docId, n: stMiPin2.openDocs && stMiPin2.openDocs.length }));
          // 模拟关闭 AE 实例 2：删除其自身实例文件及属于它的旧名镜像；实例 1 文档/pin 不受影响
          fs.unlinkSync(path.join(statusDir, 'current_engineering_ae.mi-inst2.json'));
          try { fs.unlinkSync(path.join(statusDir, 'current_engineering_ae.json')); } catch (e) {}
          const stMiClosed2 = await waitQState(s => s.openDocs && s.openDocs.length === 2 && !s.openDocs.some(d => d.docId === 'p2-ae2') && s.openDocs.some(d => d.docId === 'p2-ae1') &&
            s.focusMode === 'pinned' && s.focusedDoc && s.focusedDoc.docId === 'p2-ae1', 'P2-1 关闭 AE 实例 2 只移除其文档，实例 1 固定保持', 5000);
          check(stMiClosed2 && stMiClosed2.focusedDoc.docId === 'p2-ae1' && stMiClosed2.focusMode === 'pinned',
            'P2-1 关闭一个同宿主实例：仅其文档移除，另一实例文档仍在且 pin 保持不变（不被误判文档关闭）',
            JSON.stringify({ docs: stMiClosed2.openDocs && stMiClosed2.openDocs.map(d => d.docId), mode: stMiClosed2.focusMode, focus: stMiClosed2.focusedDoc && stMiClosed2.focusedDoc.docId }));
          // 关闭 AE 实例 1（唯一 AE 文档消失）→ pin 文档真正关闭，复位 follow 并聚焦 C4D
          fs.unlinkSync(path.join(statusDir, 'current_engineering_ae.mi-inst1.json'));
          const stMiClosed1 = await waitQState(s => s.openDocs && s.openDocs.length === 1 && s.focusedDoc && s.focusedDoc.docId === 'p2-c4d' && s.focusMode === 'follow' && s.pinnedDocKey === '',
            'P2-1 固定文档真正关闭后复位 follow', 5000);
          check(stMiClosed1 && stMiClosed1.focusedDoc.docId === 'p2-c4d' && stMiClosed1.focusMode === 'follow',
            'P2-1 固定文档真正关闭（实例文件移除）才复位 follow，回退剩余有效宿主',
            JSON.stringify({ docs: stMiClosed1.openDocs && stMiClosed1.openDocs.map(d => d.docId), mode: stMiClosed1.focusMode }));
        }

        /* ---------- 最近产出：扫描 + 台账合并 / 排序去重 / 来源 / 实际打开文件与文件夹 / 缺失置灰 ---------- */
        {
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && s.contentProject && s.contentProject.id === 'P201', '最近产出测试前置清空状态回退 A', 5000);
          const outDirFinal = path.join(projA, '06_EXPORT输出成片', '03_FINAL最终交付');
          const outDirDraft = path.join(projA, '06_EXPORT输出成片', '01_DRAFT草稿');
          const seqDir = path.join(outDirFinal, 'SEQ镜头01');
          fs.mkdirSync(seqDir, { recursive: true });
          fs.mkdirSync(outDirDraft, { recursive: true });
          const outMp4 = path.join(outDirFinal, '星河汽车_成片_V05_凯文.mp4');
          const outJpg = path.join(outDirFinal, '星河汽车_封面_V05_凯文.jpg');
          const outMov = path.join(outDirDraft, '星河汽车_粗剪_V01_凯文.mov');
          const seqF1 = path.join(seqDir, '镜头01_0001.png');
          const seqF2 = path.join(seqDir, '镜头01_0002.png');
          fs.writeFileSync(outMp4, Buffer.alloc(128, 1));
          fs.writeFileSync(outJpg, Buffer.alloc(128, 2));
          fs.writeFileSync(outMov, Buffer.alloc(128, 3));
          fs.writeFileSync(seqF1, Buffer.alloc(128, 4));
          fs.writeFileSync(seqF2, Buffer.alloc(128, 5));
          const tFinal = new Date('2026-12-20T10:00:00').getTime();
          const tJpg = new Date('2026-12-20T09:40:00').getTime();
          const tDraft = new Date('2026-12-20T09:20:00').getTime();
          const tSeq = new Date('2026-12-20T09:50:00').getTime();
          fs.utimesSync(outMp4, new Date(tFinal), new Date(tFinal));
          fs.utimesSync(outJpg, new Date(tJpg), new Date(tJpg));
          fs.utimesSync(outMov, new Date(tDraft), new Date(tDraft));
          fs.utimesSync(seqF1, new Date(tSeq - 1000), new Date(tSeq - 1000));
          fs.utimesSync(seqF2, new Date(tSeq), new Date(tSeq));
          const relOutMp4 = '06_EXPORT输出成片/03_FINAL最终交付/星河汽车_成片_V05_凯文.mp4';
          const relOutJpg = '06_EXPORT输出成片/03_FINAL最终交付/星河汽车_封面_V05_凯文.jpg';
          const relOutMov = '06_EXPORT输出成片/01_DRAFT草稿/星河汽车_粗剪_V01_凯文.mov';
          const relSeqDir = '06_EXPORT输出成片/03_FINAL最终交付/SEQ镜头01';
          const ledgerEvents = [
            { v: 1, id: 'rc39-out-mp4', at: tFinal, type: 'output', host: 'desktop', action: 'ae_handoff', state: 'confirmed', source: { relPath: A_MAIN_REL, kind: 'AE', contentName: '主合成', version: 'V05' }, produced: { kind: 'file', relPath: relOutMp4, ext: 'mp4', size: 128, mtimeMs: tFinal }, status: '', note: '交付成片', linkedBy: 'auto' },
            { v: 1, id: 'rc39-out-seq', at: tSeq, type: 'output', host: 'desktop', action: 'ae_handoff', state: 'confirmed', source: { relPath: A_MAIN_REL, kind: 'AE', contentName: '主合成', version: 'V05' }, produced: { kind: 'sequence', dir: relSeqDir, prefix: '镜头01_', frameCount: 2, first: '镜头01_0001.png', last: '镜头01_0002.png', ext: 'png', size: 256, mtimeMs: tSeq }, status: '', note: '序列输出', linkedBy: 'auto' },
            { v: 1, id: 'rc39-out-jpg', at: tJpg, type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', source: null, produced: { kind: 'file', relPath: relOutJpg, ext: 'jpg', size: 128, mtimeMs: tJpg }, status: '', note: '', linkedBy: 'manual' }
          ];
          fs.writeFileSync(path.join(projA, '.project_ledger.ndjson'), ledgerEvents.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf8');
          qn.refresh(true);
          const stOut = await waitQState(s => s.recentOutputs && s.recentOutputs.some(r => r.kind === 'sequence') && s.recentOutputs.length === 4, '最近产出扫描+台账合并完成', 5000);
          const outList = stOut.recentOutputs;
          const rowOutMp4 = outList.find(r => r.fileName === '星河汽车_成片_V05_凯文.mp4');
          const seqRow = outList.find(r => r.kind === 'sequence');
          const jpgRow = outList.find(r => r.fileName === '星河汽车_封面_V05_凯文.jpg');
          const movRow = outList.find(r => r.fileName === '星河汽车_粗剪_V01_凯文.mov');
          check(outList.length === 4 && outList[0].fileName === '星河汽车_成片_V05_凯文.mp4' && outList[0].typeKey === 'video' && outList[0].sourceLabel === '主合成 · V05' && outList[0].hasSource === true && outList[0].ledgerId === 'rc39-out-mp4' && outList.filter(r => r.fullPath && sameRel(r.fullPath, outMp4)).length === 1 && outList[0].note === '交付成片',
            '最近产出：按 mtime 倒序（mp4 最新），扫描与台账合并去重为 1 条并保留来源工程/备注', JSON.stringify(outList.map(r => ({ n: r.fileName, t: r.typeKey, s: r.sourceLabel, l: r.ledgerId, m: r.mtimeMs }))));
          check(!!seqRow && seqRow.typeKey === 'sequence' && seqRow.typeLabel === '序列' && seqRow.frameCount === 2 && seqRow.first === '镜头01_0001.png' && seqRow.sourceLabel === '主合成 · V05' && !!jpgRow && jpgRow.typeKey === 'image' && jpgRow.typeLabel === '图片' && jpgRow.hasSource === false && !!movRow && movRow.typeKey === 'video',
            '最近产出类型分类：mp4/mov 视频、jpg 图片、台账序列帧合并为单条序列（2 帧/来源工程），纯扫描无来源不显示来源', JSON.stringify({ seq: seqRow && { k: seqRow.kind, t: seqRow.typeKey, fc: seqRow.frameCount, s: seqRow.sourceLabel }, jpg: jpgRow && jpgRow.typeKey, mov: movRow && movRow.typeKey }));
          check(outList[0].fileName.indexOf('成片') >= 0 && outList[1] && outList[1].kind === 'sequence' && outList[2] && outList[2].fileName.indexOf('封面') >= 0 && outList[3] && outList[3].fileName.indexOf('粗剪') >= 0,
            '最近产出排序：mp4(10:00) > 序列(09:50) > jpg(09:40) > mov(09:20)（mtime 倒序）', JSON.stringify(outList.map(r => r.fileName)));
          if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
          const domOutTab = await switchTabReal('outputs');
          await sleep(200);
          check(domOutTab.activeTab === 'outputs' && domOutTab.tabs.outputsSelected === true && domOutTab.tabs.openSelected === false && domOutTab.tabs.noteSelected === false && domOutTab.tabs.outputsCount === 4 && domOutTab.outputsPanelHidden === false &&
            domOutTab.outputRows.length === 4 && domOutTab.outputsEmpty.emptyHidden === true && domOutTab.outputsEmpty.missingHidden === true,
            '最近产出页签：角标 4，列表 4 行（含序列单行），空态/缺失提示隐藏', JSON.stringify({ tabs: domOutTab.tabs, rows: domOutTab.outputRows.length }));
          const rowMp4Ui = domOutTab.outputRows[0];
          const rowSeqUi = domOutTab.outputRows.find(r => r.kind === 'sequence');
          check(rowMp4Ui.iconType === 'type-video' && rowMp4Ui.hasSvg === true && rowMp4Ui.fileName === '星河汽车_成片_V05_凯文.mp4' && rowMp4Ui.missing === false && rowMp4Ui.openDisabled === false && rowMp4Ui.folderDisabled === false && rowMp4Ui.source === '主合成 · V05' && rowMp4Ui.openFullPath === outMp4 && rowMp4Ui.openKind === 'file',
            '最近产出行 UI：类型 SVG 图标/文件名/时间/来源工程/可用操作与完整路径数据', JSON.stringify(rowMp4Ui));
          check(!!rowSeqUi && rowSeqUi.iconType === 'type-sequence' && rowSeqUi.typeLabel === '序列' && rowSeqUi.source === '主合成 · V05' && rowSeqUi.openKind === 'sequence' && rowSeqUi.openFirst === '镜头01_0001.png' && rowSeqUi.openDisabled === false,
            '序列行 UI：序列图标/类型/来源工程，打开数据携带首帧', JSON.stringify(rowSeqUi));
          await hideToastForShot();
          await capturePanelPng('quicknote-rc39-outputs.png').catch(() => {});
          const clickOutputBtn = async (act, fullPathWant) => {
            return await qjs('(function(){ var bs=document.querySelectorAll("#qn-output-list button"); for(var i=0;i<bs.length;i++){ var b=bs[i]; if(b.dataset.qnAct===' + JSON.stringify(act) + ' && b.dataset.fullPath===' + JSON.stringify(fullPathWant) + '){ b.click(); return true; } } return false; })()');
          };
          global.__pstQuicknoteLastOpened = null;
          const clickedOpenMp4 = await clickOutputBtn('output-open', outMp4);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'output', '打开产出文件', 3000).catch(() => {});
          check(clickedOpenMp4 === true && global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'output' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(outMp4) && path.resolve(global.__pstQuicknoteLastOpened.fullPath) === path.resolve(outMp4) && global.__pstQuicknoteLastOpened.kind === 'file',
            '「打开文件」：文件行调用 openOutput 打开对应文件（记录 output 类型与完整路径）', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          const clickedFolderMp4 = await clickOutputBtn('output-folder', outMp4);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outputFolder', '打开产出所在文件夹', 3000).catch(() => {});
          check(clickedFolderMp4 === true && global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outputFolder' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(path.dirname(outMp4)) && path.resolve(global.__pstQuicknoteLastOpened.fullPath) === path.resolve(outMp4) && path.resolve(global.__pstQuicknoteLastOpened.selectedPath) === path.resolve(outMp4) && global.__pstQuicknoteLastOpened.via === 'showItemInFolder',
            '「打开所在文件夹」：文件行走 showItemInFolder，打开所在目录并自动选中该文件', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          const clickedOpenSeq = await clickOutputBtn('output-open', seqDir);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'output', '打开序列首帧', 3000).catch(() => {});
          check(clickedOpenSeq === true && global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'output' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(seqF1) && path.resolve(global.__pstQuicknoteLastOpened.fullPath) === path.resolve(seqDir) && global.__pstQuicknoteLastOpened.kind === 'sequence',
            '「打开文件」序列行：使用首帧 镜头01_0001.png 作为打开目标', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          const clickedFolderSeq = await clickOutputBtn('output-folder', seqDir);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outputFolder', '打开序列所在文件夹', 3000).catch(() => {});
          check(clickedFolderSeq === true && global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outputFolder' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(seqDir) && path.resolve(global.__pstQuicknoteLastOpened.selectedPath) === path.resolve(seqF1) && global.__pstQuicknoteLastOpened.via === 'showItemInFolder',
            '「打开所在文件夹」序列行：打开序列帧目录并自动选中首帧', JSON.stringify(global.__pstQuicknoteLastOpened));
          // 真实删除一个产出后再刷新：缺失行保留、置灰、按钮禁用并显示缺失提示
          fs.unlinkSync(outJpg);
          qn.refresh(true);
          const stMissing = await waitQState(s => s.recentOutputs && s.recentOutputs.some(r => r.fileName === '星河汽车_封面_V05_凯文.jpg' && r.missing === true && r.exists === false), '删除产出后刷新标记 missing', 5000);
          await qn.refresh(true);
          await sleep(220);
          const domMissing = await grabDom();
          const missingRow = domMissing.outputRows.find(r => r.missing === true);
          check(stMissing.recentOutputs.length === 4 && !!missingRow && missingRow.missingClass === true && missingRow.openDisabled === true && missingRow.folderDisabled === true && missingRow.missingText === '已不存在' && missingRow.missing === true &&
            domMissing.outputsEmpty.missingHidden === false && domMissing.outputsEmpty.missingText.indexOf('1 个') >= 0 && domMissing.outputsEmpty.missingText.indexOf('不存在') >= 0,
            '产出缺失（真实删除后刷新）：行保留并置灰 is-missing、按钮禁用、显示「已不存在」与顶部 1 个缺失提示', JSON.stringify({ row: missingRow, note: domMissing.outputsEmpty }));
          global.__pstQuicknoteLastOpened = null;
          await clickOutputBtn('output-open', outJpg);
          await sleep(180);
          check(global.__pstQuicknoteLastOpened === null, '缺失行按钮 disabled，点击不触发打开 IPC');
          await hideToastForShot();
          await capturePanelPng('quicknote-rc39-outputs-missing.png').catch(() => {});
          // 清理：删除测试台账/产出（下次 persist 运行不残留），重置状态
          try { fs.unlinkSync(path.join(projA, '.project_ledger.ndjson')); } catch (e) {}
          try { fs.rmSync(path.join(projA, '06_EXPORT输出成片'), { recursive: true, force: true }); } catch (e) {}
          await switchTabReal('note');
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && Array.isArray(s.recentOutputs) && s.recentOutputs.length === 0, '最近产出测试结束后清理状态与临时产出', 5000);
          await sleep(180);
        }

        /* ---------- 第 3 步：原生渲染输出（AE/Blender）台账即时进入最近产出 + 项目外产出受控打开 ---------- */
        {
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && s.contentProject && s.contentProject.id === 'P201', '原生产出测试前置清空状态回退 A', 5000);
          if (!(await qstate()).panelOpen) await ensurePanelOpen();
          const domNativeBefore = await switchTabReal('outputs');
          if (domNativeBefore.outputRows.length !== 0) await waitQState(s => Array.isArray(s.recentOutputs) && s.recentOutputs.length === 0, '原生产出测试前最近产出为空', 3000);
          await sleep(220);
          const nativeOutDir = path.join(path.dirname(projA), '..', 'rc39-native-outside');
          fs.rmSync(nativeOutDir, { recursive: true, force: true });
          fs.mkdirSync(nativeOutDir, { recursive: true });
          const extFile = path.join(nativeOutDir, 'AE_原生渲染_V07_成片.mp4');
          const extSeqDir = path.join(nativeOutDir, 'SEQ_原生');
          fs.mkdirSync(extSeqDir, { recursive: true });
          const extSeqF1 = path.join(extSeqDir, 'AE镜头_0001.png');
          const extSeqF2 = path.join(extSeqDir, 'AE镜头_0002.png');
          const extGhost = path.join(nativeOutDir, 'AE_外部缺失.mp4');
          const arbitraryFile = path.join(nativeOutDir, '未登记_任意.mp4');
          const intDir = path.join(projA, '06_EXPORT输出成片', '03_FINAL最终交付');
          fs.mkdirSync(intDir, { recursive: true });
          const intFile = path.join(intDir, 'AE_工程内_原生_V02.mp4');
          fs.writeFileSync(extFile, Buffer.alloc(256, 7));
          fs.writeFileSync(arbitraryFile, Buffer.alloc(64, 8));
          fs.writeFileSync(extSeqF1, Buffer.alloc(128, 9));
          fs.writeFileSync(extSeqF2, Buffer.alloc(128, 10));
          fs.writeFileSync(intFile, Buffer.alloc(300, 11));
          const nowNative = Date.now();
          const tIntNative = nowNative - 500;
          const tExtNative = nowNative - 1000;
          const tSeqNative = nowNative - 2000;
          const tGhostNative = nowNative - 3000;
          fs.utimesSync(intFile, new Date(tIntNative), new Date(tIntNative));
          fs.utimesSync(extFile, new Date(tExtNative), new Date(tExtNative));
          fs.utimesSync(extSeqF1, new Date(tSeqNative - 100), new Date(tSeqNative - 100));
          fs.utimesSync(extSeqF2, new Date(tSeqNative), new Date(tSeqNative));
          const toPosixAbs = (p) => path.resolve(p).split(path.sep).join('/');
          const relIntNative = '06_EXPORT输出成片/03_FINAL最终交付/AE_工程内_原生_V02.mp4';
          const nativeEvents = [
            { v: 1, id: 'rc39-native-ae-file', at: tExtNative, type: 'output', host: 'ae', action: 'ae_render', state: 'confirmed', namingMode: 'simple', source: { relPath: A_MAIN_REL, kind: 'AE', contentName: '主合成', version: 'V05' }, produced: { kind: 'file', external: true, absPath: toPosixAbs(extFile), ext: 'mp4', size: 256, mtimeMs: tExtNative }, status: '', note: '', linkedBy: 'auto' },
            { v: 1, id: 'rc39-native-ae-seq', at: tSeqNative, type: 'output', host: 'ae', action: 'ae_render', state: 'confirmed', namingMode: 'simple', source: null, produced: { kind: 'sequence', external: true, absDir: toPosixAbs(extSeqDir), prefix: 'AE镜头_', ext: 'png', frameCount: 2, size: 256, first: 'AE镜头_0001.png', last: 'AE镜头_0002.png', mtimeMs: tSeqNative }, status: '', note: '', linkedBy: 'auto' },
            { v: 1, id: 'rc39-native-bl-file', at: tIntNative, type: 'output', host: 'blender', action: 'blender_render', state: 'confirmed', source: { relPath: A_BL_REL, kind: 'BL', contentName: '灯光', version: 'V02' }, produced: { kind: 'file', relPath: relIntNative, ext: 'mp4', size: 300, mtimeMs: tIntNative }, status: '', note: '', linkedBy: 'auto' },
            { v: 1, id: 'rc39-native-ae-ghost', at: tGhostNative, type: 'output', host: 'ae', action: 'ae_render', state: 'confirmed', namingMode: 'simple', source: null, produced: { kind: 'file', external: true, absPath: toPosixAbs(extGhost), ext: 'mp4', size: 100, mtimeMs: tGhostNative }, status: '', note: '', linkedBy: 'auto' }
          ];
          const tWriteNative = Date.now();
          fs.writeFileSync(path.join(projA, '.project_ledger.ndjson'), nativeEvents.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf8');
          // 不手动调用 qn.refresh：仅靠台账目录监听自动刷新悬浮球最近产出
          const stNative = await waitQState(s => s.recentOutputs && s.recentOutputs.length === 4 && s.recentOutputs.some(r => r.ledgerId === 'rc39-native-ae-seq' && r.kind === 'sequence' && r.external === true), '原生产出台账写入后悬浮球自动刷新最近产出', 4500);
          const nativeRefreshMs = Date.now() - tWriteNative;
          const listNative = stNative.recentOutputs;
          const rowIntNative = listNative.find(r => r.ledgerId === 'rc39-native-bl-file');
          const rowExtNative = listNative.find(r => r.ledgerId === 'rc39-native-ae-file');
          const rowSeqNative = listNative.find(r => r.ledgerId === 'rc39-native-ae-seq');
          const rowGhostNative = listNative.find(r => r.ledgerId === 'rc39-native-ae-ghost');
          check(listNative.length === 4 && listNative[0].ledgerId === 'rc39-native-bl-file' && listNative[1].ledgerId === 'rc39-native-ae-file' && listNative[2].ledgerId === 'rc39-native-ae-seq' && listNative[3].ledgerId === 'rc39-native-ae-ghost',
            '原生输出自动关联：写入台账后 ~2s 内无需手动刷新进入悬浮球最近产出，按 mtime 倒序（工程内 Blender 输出 > 项目外 AE 输出 > 外部序列 > 缺失）', JSON.stringify({ ms: nativeRefreshMs, order: listNative.map(r => r.ledgerId) }));
          check(!!rowExtNative && rowExtNative.external === true && rowExtNative.outsideProject === true && rowExtNative.typeKey === 'video' && rowExtNative.host === 'ae' && rowExtNative.action === 'ae_render' && rowExtNative.actionLabel === 'AE 原生渲染' && rowExtNative.sourceLabel === '主合成 · V05' && path.resolve(rowExtNative.fullPath) === path.resolve(extFile) && rowExtNative.missing === false,
            '原生输出（项目外 AE 渲染）：保留外部/项目外标记、来源工程与 AE 原生渲染动作，路径指向实际输出文件', JSON.stringify(rowExtNative && { n: rowExtNative.fileName, ext: rowExtNative.external, out: rowExtNative.outsideProject, a: rowExtNative.actionLabel, s: rowExtNative.sourceLabel, p: rowExtNative.fullPath }));
          check(!!rowIntNative && rowIntNative.external === false && rowIntNative.outsideProject === false && rowIntNative.host === 'blender' && rowIntNative.action === 'blender_render' && rowIntNative.actionLabel === 'Blender 渲染' && rowIntNative.hasSource === true && rowIntNative.missing === false && path.resolve(rowIntNative.fullPath) === path.resolve(intFile),
            '原生输出（工程内 Blender 渲染）：按项目内路径与扫描合并为 1 条，保留 Blender 动作/来源，不误标项目外', JSON.stringify(rowIntNative && { n: rowIntNative.fileName, ext: rowIntNative.external, out: rowIntNative.outsideProject, a: rowIntNative.actionLabel, s: rowIntNative.sourceLabel }));
          check(!!rowSeqNative && rowSeqNative.kind === 'sequence' && rowSeqNative.typeKey === 'sequence' && rowSeqNative.external === true && rowSeqNative.outsideProject === true && rowSeqNative.frameCount === 2 && rowSeqNative.first === 'AE镜头_0001.png' && rowSeqNative.last === 'AE镜头_0002.png' && rowSeqNative.hasSource === false && rowSeqNative.missing === false && path.resolve(rowSeqNative.fullPath) === path.resolve(extSeqDir),
            '原生输出（项目外序列帧）：按实际输出目录扫描合并为 1 条序列（2 帧/首末帧/首帧可打开），无工程上下文时不伪造来源', JSON.stringify(rowSeqNative && { k: rowSeqNative.kind, f: rowSeqNative.frameCount, first: rowSeqNative.first, ext: rowSeqNative.external, s: rowSeqNative.sourceLabel }));
          check(!!rowGhostNative && rowGhostNative.external === true && rowGhostNative.missing === true && rowGhostNative.exists === false && rowGhostNative.ledgerId === 'rc39-native-ae-ghost',
            '原生输出（项目外文件实际不存在）：保留台账行并标记 missing（不伪造文件）', JSON.stringify(rowGhostNative && { m: rowGhostNative.missing, ex: rowGhostNative.exists }));
          await sleep(220);
          const domNative = await grabDom();
          const uiInt = domNative.outputRows.find(r => r.openFullPath === intFile);
          const uiExt = domNative.outputRows.find(r => r.openFullPath === extFile);
          const uiSeq = domNative.outputRows.find(r => r.openKind === 'sequence');
          const uiGhost = domNative.outputRows.find(r => r.openFullPath === path.resolve(extGhost));
          check(domNative.tabs.active === 'outputs' && domNative.outputRows.length === 4 && !!uiInt && uiExt && uiSeq && uiGhost &&
            uiInt.hasExtTag === false && uiExt.hasExtTag === true && uiExt.extTagText === '项目外' && uiSeq.hasExtTag === true && uiSeq.extTagText === '项目外' && uiGhost.hasExtTag === true && uiGhost.extTagText === '项目外' &&
            uiExt.openKind === 'file' && uiExt.openDisabled === false && uiExt.folderDisabled === false && uiExt.iconType === 'type-video' && uiExt.source === '主合成 · V05' &&
            uiSeq.openKind === 'sequence' && uiSeq.openFirst === 'AE镜头_0001.png' && uiSeq.openDisabled === false && uiSeq.typeLabel === '序列' &&
            uiGhost.missing === true && uiGhost.missingClass === true && uiGhost.openDisabled === true && uiGhost.folderDisabled === true && uiGhost.missingText === '已不存在' &&
            domNative.outputsEmpty.missingHidden === false && domNative.outputsEmpty.missingText.indexOf('1 个') >= 0,
            '原生产出 UI：项目外行显示「项目外」标签（工程内不显示），序列首帧可打开，缺失外部行置灰禁用并计入缺失提示', JSON.stringify({ rows: domNative.outputRows.map(r => ({ n: r.fileName, ext: r.extTagText, miss: r.missing, dis: r.openDisabled, k: r.openKind })), empty: domNative.outputsEmpty }));
          if ((await qjs('window.__qn.tab()')) !== 'outputs') await switchTabReal('outputs');
          const clickNativeBtn = async (act, fullPathWant) => {
            return await qjs('(function(){ var bs=document.querySelectorAll("#qn-output-list button"); for(var i=0;i<bs.length;i++){ var b=bs[i]; if(b.dataset.qnAct===' + JSON.stringify(act) + ' && b.dataset.fullPath===' + JSON.stringify(fullPathWant) + '){ b.click(); return true; } } return false; })()');
          };
          global.__pstQuicknoteLastOpened = null;
          const clickExtOpen = await clickNativeBtn('output-open', extFile);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'output', '打开项目外原生产出文件', 3000).catch(() => {});
          check(clickExtOpen === true && global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'output' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(extFile) && path.resolve(global.__pstQuicknoteLastOpened.fullPath) === path.resolve(extFile) && global.__pstQuicknoteLastOpened.kind === 'file' && fs.existsSync(extFile) && fs.statSync(extFile).size === 256,
            '项目外原生产出「打开文件」：调用受控 openOutput 打开已登记外部路径，不移动/不改写输出文件', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          const clickExtFolder = await clickNativeBtn('output-folder', extFile);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outputFolder', '打开项目外原生产出文件夹', 3000).catch(() => {});
          check(clickExtFolder === true && global.__pstQuicknoteLastOpened && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(nativeOutDir) && path.resolve(global.__pstQuicknoteLastOpened.fullPath) === path.resolve(extFile),
            '项目外原生产出「打开所在文件夹」：打开输出实际目录', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          const clickSeqOpen = await clickNativeBtn('output-open', extSeqDir);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'output', '打开项目外原生序列首帧', 3000).catch(() => {});
          check(clickSeqOpen === true && global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.kind === 'sequence' && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(extSeqF1) && path.resolve(global.__pstQuicknoteLastOpened.fullPath) === path.resolve(extSeqDir),
            '项目外原生序列「打开文件」：打开实际首帧 AE镜头_0001.png', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          const clickSeqFolder = await clickNativeBtn('output-folder', extSeqDir);
          await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'outputFolder', '打开项目外原生序列文件夹', 3000).catch(() => {});
          check(clickSeqFolder === true && global.__pstQuicknoteLastOpened && path.resolve(global.__pstQuicknoteLastOpened.path) === path.resolve(extSeqDir),
            '项目外原生序列「打开所在文件夹」：打开序列帧实际目录', JSON.stringify(global.__pstQuicknoteLastOpened));
          global.__pstQuicknoteLastOpened = null;
          const rejectArbOpen = await qjs('window.qnApi.openOutput(' + JSON.stringify({ projectPath: projA, fullPath: arbitraryFile, relPath: '', kind: 'file', first: '' }) + ')');
          const rejectArbFolder = await qjs('window.qnApi.openOutputFolder(' + JSON.stringify({ projectPath: projA, fullPath: arbitraryFile, relPath: '', kind: 'file', first: '' }) + ')');
          const rejectBadFirst = await qjs('window.qnApi.openOutput(' + JSON.stringify({ projectPath: projA, fullPath: extSeqDir, relPath: '', kind: 'sequence', first: '../escape.png' }) + ')');
          check(rejectArbOpen && rejectArbOpen.ok === false && String(rejectArbOpen.error || '').indexOf('拒绝越界') >= 0 &&
            rejectArbFolder && rejectArbFolder.ok === false && String(rejectArbFolder.error || '').indexOf('拒绝越界') >= 0 &&
            rejectBadFirst && rejectBadFirst.ok === false && String(rejectBadFirst.error || '').indexOf('拒绝越界') >= 0 && global.__pstQuicknoteLastOpened === null,
            '项目外产出安全校验：未登记外部路径的打开文件/文件夹与越界序列首帧均被主进程拒绝（不信任渲染层任意绝对路径）', JSON.stringify({ open: rejectArbOpen, folder: rejectArbFolder, first: rejectBadFirst }));
          global.__pstQuicknoteLastOpened = null;
          // 清理本块临时项目外目录/内部产出/台账
          try { fs.unlinkSync(path.join(projA, '.project_ledger.ndjson')); } catch (e) {}
          try { fs.rmSync(path.join(projA, '06_EXPORT输出成片'), { recursive: true, force: true }); } catch (e) {}
          try { fs.rmSync(nativeOutDir, { recursive: true, force: true }); } catch (e) {}
          await switchTabReal('note');
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && Array.isArray(s.recentOutputs) && s.recentOutputs.length === 0, '原生输出测试结束后清理状态与临时产出', 5000);
          await sleep(200);
        }
      }

        /* ---------- RC39 反馈 B/C/F：当前条与多开胶囊两行布局 / 快捷打开聚焦当前项目 / 产出类型图标配色 ---------- */
        {
          await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard"})');
          await ensurePanelOpen();
          await switchTabReal('note');
          await sleep(200);
          const stB0 = await qstate();
          if (!stB0.active || stB0.active.id !== 'P201') {
            await chooseActive(projA);
            await waitQState(s => s.active && s.active.id === 'P201', 'B/C/F 前置：激活项目回到 P201', 5000);
          }
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none', 'B/C/F 前置：清空状态', 5000);
          await sleep(160);

          /* B1：未保存长标题 + 长项目名 —— 工程名独占第一行，前缀/项目名第二行，长名省略且 title 完整 */
          const bLongTitle = '超长未保存工程名称_客户确认最终合成版本_带后缀_20261223_凯文';
          const bLongProj = '超长项目名称_星河汽车企业宣传片_客户最终确认版本';
          writeUnsavedStatus('ae', { title: bLongTitle, projectPath: projA, projectName: bLongProj, docId: 'rc39-b-unsaved' }, Date.now());
          const stB1 = await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'unsaved' && s.focusedOpen.title === bLongTitle, 'B1 未保存长标题状态生效', 5000);
          const bProjShown1 = stB1.focusedOpen.projectName || '';
          if (!(await qstate()).panelOpen) await ensurePanelOpen();
          await switchTabReal('note');
          await sleep(240);
          const bLay1 = await qjs('window.__qn.currentLayout()');
          const bLay1Ok = !!bLay1 && bLay1.hasProj === true && bLay1.display === 'flex' && bLay1.flexWrap === 'wrap' &&
            !!bLay1.name && !!bLay1.prefix && !!bLay1.proj && bLay1.name.visible && bLay1.prefix.visible && bLay1.proj.visible &&
            bLay1.name.y < bLay1.prefix.y && bLay1.name.bottom <= bLay1.prefix.y + 2 &&
            Math.abs(bLay1.prefix.y - bLay1.proj.y) <= 2 && bLay1.prefix.x < bLay1.proj.x &&
            bLay1.name.x <= bLay1.main.x + 1 && bLay1.name.right >= bLay1.main.right - 2 &&
            bLay1.name.text === bLongTitle && bLay1.name.title === bLongTitle &&
            bLay1.name.textOverflow === 'ellipsis' && bLay1.name.whiteSpace === 'nowrap' &&
            bLay1.name.scrollWidth > bLay1.name.clientWidth &&
            bLay1.prefix.text.indexOf('未保存新工程') >= 0 && !!bProjShown1 && bLay1.proj.text.indexOf(bProjShown1) >= 0 &&
            bLay1.proj.textOverflow === 'ellipsis' && bLay1.proj.whiteSpace === 'nowrap' &&
            bLay1.title.indexOf(bLongTitle) >= 0 && bLay1.title.indexOf(bProjShown1) >= 0;
          check(bLay1Ok, 'B1 悬浮球顶部当前条（未保存长标题）：工程名独占第一行并占满宽度（长名省略 + title 完整），「未保存新工程」前缀与项目名降为第二行弱化信息',
            JSON.stringify({ main: bLay1 && bLay1.main, name: bLay1 && bLay1.name, prefix: bLay1 && bLay1.prefix, proj: bLay1 && bLay1.proj, title: bLay1 && bLay1.title }));

          /* B2：跨项目打开 + 多开胶囊两行（工程名第一行主体，宿主短徽标 + 项目名第二行） */
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none', 'B2 清空状态', 5000);
          const bT = Date.now();
          const bLongDocTitle = '超长未保存合成_客户最终确认版本_V12_凯文_20261223';
          const bMainFull = relToFull(projB, B_MAIN_REL);
          writeInstanceDocsStatus('ae', 'rc39-b-ae', [
            { docId: 'rc39-b-ae-main', filePath: bMainFull, unsaved: false, title: path.basename(bMainFull), active: true, activeAtMs: bT, updatedAtMs: bT },
            { docId: 'rc39-b-ae-unsaved', filePath: '', unsaved: true, title: bLongDocTitle, projectPath: projA, projectName: '星河汽车TVC', active: false, updatedAtMs: bT - 50 }
          ], 'rc39-b-ae-main', bT, { mirror: false });
          writeStatus('c4d', relToFull(projA, A_C4D_REL), bT - 400);
          const stB2 = await waitQState(s => s.focusedDoc && s.focusedDoc.docId === 'rc39-b-ae-main' && s.focusedOpen && s.focusedOpen.status === 'open' &&
            s.openDocs && s.openDocs.length === 3 && s.contentProject && path.resolve(s.contentProject.path) === path.resolve(projB),
            'B2 跨项目打开 + 多开（3 文档）状态生效', 6000);
          if (!(await qstate()).panelOpen) await ensurePanelOpen();
          await switchTabReal('note');
          await sleep(240);
          const bLay2 = await qjs('window.__qn.currentLayout()');
          const bChips2 = await qjs('window.__qn.docChipLayout()');
          const bMainDisplay = stB2.focusedOpen.displayName || '';
          const bChipMain = (bChips2 || []).find(c => c.name && c.name.text === bMainDisplay) || null;
          const bChipLong = (bChips2 || []).find(c => c.name && c.name.text === bLongDocTitle) || null;
          const bProjNameB = stB2.contentProject ? stB2.contentProject.name : '';
          const bLay2Ok = !!bLay2 && bLay2.hasProj === true && bLay2.display === 'flex' && bLay2.flexWrap === 'wrap' &&
            bLay2.name && bLay2.prefix && bLay2.proj &&
            bLay2.name.y < bLay2.prefix.y && bLay2.name.bottom <= bLay2.prefix.y + 2 &&
            Math.abs(bLay2.prefix.y - bLay2.proj.y) <= 2 && bLay2.prefix.x < bLay2.proj.x &&
            bLay2.name.x <= bLay2.main.x + 1 && bLay2.name.right >= bLay2.main.right - 2 &&
            bLay2.name.text === bMainDisplay && bLay2.name.title === bMainDisplay &&
            bLay2.name.scrollWidth <= bLay2.name.clientWidth + 1 &&
            bLay2.prefix.text.indexOf('当前工程') >= 0 && bLay2.proj.text.indexOf(bProjNameB) >= 0 &&
            bLay2.title.indexOf(path.basename(bMainFull)) >= 0;
          const bChipOk = (bChips2 || []).length === 3 && (bChips2 || []).every(c => c.chip && c.chip.w > 0 && c.chip.h >= 26 &&
            c.name && c.host && c.name.y < c.host.y && c.name.bottom <= c.line2.y + 2 &&
            c.host.y >= c.line2.y - 1 && c.proj && Math.abs(c.proj.y - c.host.y) <= 2 &&
            c.name.x <= c.chip.x + 10 && c.name.w > 40 && c.name.w > c.host.w && c.host.x < c.proj.x) &&
            !!bChipMain && bChipMain.name.text === bMainDisplay && bChipMain.host.text === 'AE' &&
            bChipMain.proj.text.indexOf(bProjNameB) >= 0 && bChipMain.title.indexOf(bMainDisplay) >= 0 && bChipMain.title.indexOf(bProjNameB) >= 0 &&
            !!bChipLong && bChipLong.name.textOverflow === 'ellipsis' && bChipLong.name.whiteSpace === 'nowrap' &&
            bChipLong.name.scrollWidth > bChipLong.name.clientWidth && bChipLong.title.indexOf(bLongDocTitle) >= 0 &&
            bChipLong.tag && bChipLong.tag.text.indexOf('未保存') >= 0 && bChipLong.tag.w > 0;
          check(bChipOk, 'B2 多开胶囊两行：第一行工程名独占主体（长未保存名省略 + title 完整 + 短「未保存」徽标不挤主名），第二行宿主短徽标 + 项目名',
            JSON.stringify({ chips: (bChips2 || []).map(c => c && ({ name: c.name && { t: c.name.text, y: c.name.y, w: c.name.w, sw: c.name.scrollWidth, cw: c.name.clientWidth, x: c.name.x }, host: c.host && { t: c.host.text, y: c.host.y, w: c.host.w }, proj: c.proj && { t: c.proj.text, y: c.proj.y }, tag: c.tag && { t: c.tag.text, w: c.tag.w }, chip: { w: c.chip.w, h: c.chip.h }, line2y: c.line2 && c.line2.y, title: c.title })) }));
          check(bLay2Ok, 'B2 当前条（其他项目打开）：工程名第一行主体不截断（短名完整显示），「当前工程」前缀与所属项目名在第二行',
            JSON.stringify({ main: bLay2 && bLay2.main, name: bLay2 && bLay2.name, prefix: bLay2 && bLay2.prefix, proj: bLay2 && bLay2.proj }));

          /* C：快捷打开「聚焦当前项目 / 全部项目」——当前项目取聚焦打开工程所属项目 P202 */
          const stCBase = await qstate();
          const cCP = stCBase.contentProject;
          if (!(await qstate()).panelOpen) await ensurePanelOpen();
          await switchTabReal('open');
          await sleep(220);
          const cScope0 = await qjs('window.__qn.openScope()');
          const cQuick0 = await qjs('window.__qn.quickRows()');
          const cFilters0 = await qjs('window.__qn.filters()');
          const cExpectedRows = (stCBase.quickOpen || []).length;
          check(!!cScope0 && cScope0.all === false && !!cScope0.focusBtn && cScope0.focusBtn.exists && cScope0.focusBtn.disabled === false &&
            cScope0.focusBtn.pressed === true && cScope0.focusBtn.on === true && /聚焦当前项目/.test(cScope0.focusBtn.text || '') &&
            !!cScope0.allBtn && cScope0.allBtn.pressed === false &&
            cScope0.projVisible === true && cScope0.projLabel.indexOf(cCP.id) >= 0 && cScope0.projLabel.indexOf(cCP.name) >= 0 &&
            !!cCP && path.resolve(cCP.path) === path.resolve(projB) && cCP.id === 'P202' &&
            cScope0.rowCount === cExpectedRows && cExpectedRows > 0 &&
            cQuick0.length === cExpectedRows && cQuick0.every(r => r.projectPath && path.resolve(r.projectPath) === path.resolve(projB)) &&
            cQuick0.every(r => r.projectId === cCP.id && r.projectName === cCP.name) &&
            cFilters0.length === 5 && cFilters0[0].count === cExpectedRows,
            'C 快捷打开默认「聚焦当前项目」：当前项目 = 聚焦打开工程所属项目 P202（非激活 P201），按钮按下并显示项目编号名称，列表仅当前项目工程',
            JSON.stringify({ scope: cScope0, rows: cQuick0.length, projs: Array.from(new Set(cQuick0.map(r => r.projectId))), cp: cCP && { id: cCP.id, name: cCP.name } }));
          await qjs('document.querySelector("#qn-open-filters [data-qn-filter=\\"key\\"]").click(); true');
          await sleep(170);
          const cKeyRows = await qjs('window.__qn.quickRows()');
          const cKeyFilters = await qjs('window.__qn.filters()');
          check(cKeyRows.length > 0 && cKeyRows.length === cKeyFilters.find(f => f.filter === 'key').count &&
            cKeyFilters.find(f => f.filter === 'key').pressed === true &&
            cKeyRows.every(r => r.mark === 'key' && r.projectId === cCP.id),
            'C 聚焦模式下标记筛选「重点」正常：仅当前项目重点工程且计数一致',
            JSON.stringify({ n: cKeyRows.length, filters: cKeyFilters.map(f => [f.filter, f.count, f.pressed]) }));
          await qjs('document.querySelector("#qn-open-filters [data-qn-filter=\\"all\\"]").click(); true');
          await sleep(160);
          await qjs('document.getElementById("qn-open-focus-all").click(); true');
          await waitFor(async () => { const s = await qjs('window.__qn.openScope()'); return !!(s && s.all === true && s.loading === false && s.allRowsCount > 0); }, 'C 全部项目加载完成', 6000).catch(() => {});
          await sleep(220);
          const cScopeAll = await qjs('window.__qn.openScope()');
          const cQuickAll = await qjs('window.__qn.quickRows()');
          const cAllFilters = await qjs('window.__qn.filters()');
          const cAllProjIds = Array.from(new Set(cQuickAll.map(r => r.projectId)));
          const cAllCur = cQuickAll.filter(r => r.current);
          check(cScopeAll.all === true && cScopeAll.loading === false && cScopeAll.error === '' &&
            cScopeAll.focusBtn.pressed === false && cScopeAll.focusBtn.on === false &&
            cScopeAll.allBtn.pressed === true && cScopeAll.allBtn.on === true &&
            /全部项目/.test(cScopeAll.projLabel || '') && cScopeAll.rowCount === cQuickAll.length && cQuickAll.length > cExpectedRows &&
            cAllProjIds.indexOf(cCP.id) >= 0 && cAllProjIds.indexOf('P201') >= 0 && cAllProjIds.length >= 2 &&
            cQuickAll.every(r => r.projectId && r.projectName && r.projectPath) &&
            cQuickAll.every(r => r.sub.indexOf(r.projectId) >= 0 && r.title.indexOf(r.fileName) >= 0) &&
            cAllFilters[0].count === cQuickAll.length &&
            cAllFilters.filter(f => f.filter !== 'all').reduce((n, f) => n + f.count, 0) === cQuickAll.length &&
            cAllCur.length === 1 && cAllCur[0].now === '打开中' && cAllCur[0].projectId === cCP.id && sameRel(cAllCur[0].relPath, B_MAIN_REL),
            'C 点击「全部项目」：跨项目列出全部工程（含 P201/P202），行带项目编号/名称与修改时间，计数合计一致，当前聚焦打开工程仍高亮「打开中」',
            JSON.stringify({ scope: cScopeAll, n: cQuickAll.length, projs: cAllProjIds, filters: cAllFilters.map(f => [f.filter, f.count]), cur: cAllCur.map(r => r.relPath) }));
          const cOtherRow = cQuickAll.find(r => r.projectId !== cCP.id && r.projectId === 'P201') || cQuickAll.find(r => r.projectId !== cCP.id);
          let cOpenOther = false;
          if (cOtherRow) {
            global.__pstQuicknoteLastOpened = null;
            cOpenOther = await qjs('(function(){ var btns=document.querySelectorAll("#qn-open-list .qn-q-row"); for (var i=0;i<btns.length;i++){ var b=btns[i]; if(b.dataset.projectPath===' + JSON.stringify(cOtherRow.projectPath) + ' && b.dataset.relPath===' + JSON.stringify(cOtherRow.relPath) + '){ b.click(); return true; } } return false; })()');
            await waitFor(() => global.__pstQuicknoteLastOpened && global.__pstQuicknoteLastOpened.type === 'engineering', 'C 全部项目点击其他项目工程打开', 3000).catch(() => {});
          }
          const cOpened = global.__pstQuicknoteLastOpened;
          check(!!cOtherRow && cOpenOther === true && !!cOpened && cOpened.type === 'engineering' &&
            path.resolve(cOpened.projectPath) === path.resolve(cOtherRow.projectPath) &&
            path.resolve(cOpened.path) === path.resolve(relToFull(cOtherRow.projectPath, cOtherRow.relPath)) &&
            sameRel(cOpened.relPath, cOtherRow.relPath),
            'C 全部项目模式点击其他项目工程：按该工程所属项目路径调用 openEngineering（不误用当前项目）',
            JSON.stringify({ clicked: cOpenOther, opened: cOpened, row: cOtherRow && { proj: cOtherRow.projectId, rel: cOtherRow.relPath } }));
          global.__pstQuicknoteLastOpened = null;
          await qjs('document.getElementById("qn-open-focus-current").click(); true');
          await sleep(240);
          const cBackScope = await qjs('window.__qn.openScope()');
          const cBackRows = await qjs('window.__qn.quickRows()');
          check(cBackScope.all === false && cBackScope.focusBtn.pressed === true && cBackScope.allBtn.pressed === false &&
            cBackRows.length === cExpectedRows && cBackRows.every(r => r.projectId === cCP.id),
            'C 全部项目下再点「聚焦当前项目」：恢复仅当前项目工程', JSON.stringify({ scope: cBackScope, n: cBackRows.length }));
          await qjs('document.getElementById("qn-open-focus-current").click(); true');
          await waitFor(async () => { const s = await qjs('window.__qn.openScope()'); return !!(s && s.all === true && s.loading === false && s.allRowsCount > 0); }, 'C 聚焦态再点切到全部', 6000).catch(() => {});
          const cToggleAll = await qjs('window.__qn.openScope()');
          check(cToggleAll.all === true && cToggleAll.focusBtn.pressed === false && cToggleAll.allBtn.pressed === true && cToggleAll.rowCount === cQuickAll.length,
            'C 聚焦态再点「聚焦当前项目」按钮：切到全部项目（按钮按下态切换）', JSON.stringify(cToggleAll));

          /* C P2-4：全部项目缓存命中（聚焦↔全部反复切换不重复扫描）+ 异步分片扫描不阻塞主进程事件循环 */
          const cStatsBeforeHit = Object.assign({}, global.__pstAllEngStats);
          await qjs('document.getElementById("qn-open-focus-current").click(); true');
          await sleep(220);
          await qjs('document.getElementById("qn-open-focus-all").click(); true');
          await waitFor(async () => { const s = await qjs('window.__qn.openScope()'); return !!(s && s.all === true && s.loading === false && s.allRowsCount > 0); }, 'C 缓存命中全部项目加载', 6000).catch(() => {});
          await sleep(140);
          const cCacheScope = await qjs('window.__qn.openScope()');
          const cStatsAfterHit = Object.assign({}, global.__pstAllEngStats);
          check(cStatsAfterHit.scans === cStatsBeforeHit.scans && cStatsAfterHit.scans === 1 &&
            cCacheScope.all === true && cCacheScope.cached === true && cCacheScope.stale === false && cCacheScope.scanning === false &&
            cStatsAfterHit.cacheHits > cStatsBeforeHit.cacheHits && cCacheScope.allRowsCount === cQuickAll.length,
            'C P2-4 聚焦↔全部反复切换命中缓存：只扫描一次，返回缓存行不重复扫描',
            JSON.stringify({ before: cStatsBeforeHit, after: cStatsAfterHit, scope: cCacheScope }));

          // 大工程目录 + 600 个工程文件：force 触发一次异步分片全量扫描，期间主进程事件循环不被长时间阻塞
          const cPerfDir = path.join(root, 'P299_20261223_性能_临时大工程');
          const cPerfEngDir = path.join(cPerfDir, '03_AE合成工程', '01_主工程文件');
          let cPerfLag = { samples: 0, maxLagMs: 0 };
          let cPerfRes = null;
          let cPerfElapsedMs = 0;
          let cPerfStats = null;
          try {
            fs.mkdirSync(cPerfEngDir, { recursive: true });
            fs.writeFileSync(path.join(cPerfDir, '.project_spec.json'), JSON.stringify({
              projectId: 'P299', startDate: '20261223', clientName: '性能', projectName: '临时大工程',
              projectType: '企业宣传片', resolution: '1080p', filePrefix: '性能', defaultAuthor: '凯文'
            }, null, 2) + '\n', 'utf8');
            for (let ci = 0; ci < 600; ci++) {
              fs.writeFileSync(path.join(cPerfEngDir, '性能工程_' + String(ci).padStart(4, '0') + '_V01_凯文.aep'), 'perf-fixture\n');
            }
            const cStatsBeforePerf = Object.assign({}, global.__pstAllEngStats);
            let cTimerLast = Date.now();
            let cPerfSamples = 0;
            let cPerfMaxLag = 0;
            const cTimer = setInterval(() => {
              const now = Date.now();
              const lag = Math.max(0, now - cTimerLast - 5);
              if (lag > cPerfMaxLag) cPerfMaxLag = lag;
              cTimerLast = now;
              cPerfSamples += 1;
            }, 5);
            const cPerfT0 = Date.now();
            try {
              cPerfRes = await qjs('window.qnApi.getAllEngineering({ force: true }).then(function (r) { return { ok: !!r.ok, cached: !!r.cached, stale: !!r.stale, rowsCount: r.rows ? r.rows.length : 0, scanMs: r.scanMs || 0, scanId: r.scanId || 0 }; })');
            } finally {
              cPerfElapsedMs = Date.now() - cPerfT0;
              clearInterval(cTimer);
            }
            cPerfLag = { samples: cPerfSamples, maxLagMs: cPerfMaxLag };
            cPerfStats = Object.assign({}, global.__pstAllEngStats);
            check(!!cPerfRes && cPerfRes.ok === true && cPerfRes.cached === false && cPerfRes.rowsCount >= cQuickAll.length + 600 &&
              cPerfStats.scans === cStatsBeforePerf.scans + 1 && cPerfStats.yields > cStatsBeforePerf.yields &&
              // 扫描改在工作线程执行，总耗时可能短于 6 个采样间隔；总耗时 < 200ms 时卡顿不可能超过 200ms
              cPerfStats.lastScanMs > 0 && (cPerfLag.samples > 5 || cPerfElapsedMs < 200) && cPerfLag.maxLagMs < 200,
              'C P2-4 大工程目录（600 文件）全部项目扫描异步分片：结果完整且主进程事件循环最大卡顿 < 200ms',
              JSON.stringify({ res: cPerfRes, elapsedMs: cPerfElapsedMs, statsBefore: cStatsBeforePerf, statsAfter: cPerfStats, lag: cPerfLag }));
          } finally {
            try { fs.rmSync(cPerfDir, { recursive: true, force: true }); } catch (e) {}
          }
          details.cAllPerf = { res: cPerfRes, elapsedMs: cPerfElapsedMs, lag: cPerfLag, stats: cPerfStats };

          await qjs('document.getElementById("qn-open-focus-current").click(); true');
          await sleep(220);
          const stCReal = await qstate();
          const stFake = Object.assign({}, stCReal, {
            active: null, focusProject: null, contentProject: null, projects: [], engineering: [], quickOpen: [],
            focusedDoc: null, focusedOpen: { status: 'none' }, openDocs: [], recentOutputs: [], recentNotes: [],
            panelOpen: true, rev: undefined
          });
          delete stFake.rev;
          panelWindow().webContents.send('quicknote:state', stFake);
          await waitFor(async () => { const sc = await qjs('window.__qn.openScope()'); return !!(sc && sc.all === false && sc.contentProject === null && sc.focusBtn && sc.focusBtn.disabled === true); }, 'C 未聚焦项目状态渲染', 4000).catch(() => {});
          await sleep(160);
          const cUnknown = await qjs('window.__qn.openScope()');
          const cUnknownDom = await qjs('(function(){ var e=document.getElementById("qn-open-empty"); return { hidden:e.hidden, text:e.textContent.trim(), rows:document.querySelectorAll("#qn-open-list .qn-q-row").length }; })()');
          check(!!cUnknown && cUnknown.all === false && cUnknown.contentProject === null && !!cUnknown.focusBtn && cUnknown.focusBtn.disabled === true &&
            cUnknown.focusBtn.pressed === false && cUnknown.focusBtn.on === false && cUnknown.allBtn.pressed === false &&
            cUnknown.projLabel === '未聚焦项目' && cUnknown.rowCount === 0 &&
            cUnknownDom.hidden === false && cUnknownDom.rows === 0 && cUnknownDom.text === '当前项目还没有扫描到工程',
            'C 当前项目未知：聚焦按钮禁用且未按下、范围标签「未聚焦项目」，列表空态「当前项目还没有扫描到工程」',
            JSON.stringify({ scope: cUnknown, empty: cUnknownDom }));
          qn.refresh(true);
          await waitQState(s => s.contentProject && path.resolve(s.contentProject.path) === path.resolve(projB) && s.focusedOpen && s.focusedOpen.status === 'open', 'C 恢复真实状态', 6000);
          await sleep(240);
          const cRestored = await qjs('window.__qn.openScope()');
          check(!!cRestored && cRestored.all === false && cRestored.focusBtn.disabled === false && cRestored.focusBtn.pressed === true && cRestored.rowCount === cExpectedRows,
            'C 当前项目恢复后：聚焦按钮重新可用并回到当前项目列表', JSON.stringify(cRestored));
          clearStatuses();
          await waitQState(s => s.focusedOpen && s.focusedOpen.status === 'none' && s.contentProject && s.contentProject.id === 'P201', 'C/F 清状态回 P201', 5000);
          await sleep(160);

          /* F：最近产出类型图标配色（视频 / 图片 / 音频 / 序列）与 CSS 令牌（亮/暗） */
          const fOutDir = path.join(projA, '06_EXPORT输出成片', '03_FINAL最终交付', 'RC39反馈图标');
          const fSeqDir = path.join(fOutDir, 'SEQ图标');
          const fLedgerPath = path.join(projA, '.project_ledger.ndjson');
          const fLedgerBefore = fs.existsSync(fLedgerPath) ? fs.readFileSync(fLedgerPath, 'utf8') : null;
          fs.rmSync(fOutDir, { recursive: true, force: true });
          fs.mkdirSync(fSeqDir, { recursive: true });
          const fVideo = path.join(fOutDir, '图标_视频.mp4');
          const fImage = path.join(fOutDir, '图标_图片.png');
          const fAudio = path.join(fOutDir, '图标_音频.wav');
          fs.writeFileSync(fVideo, Buffer.alloc(64, 1));
          fs.writeFileSync(fImage, Buffer.alloc(64, 2));
          fs.writeFileSync(fAudio, Buffer.alloc(64, 3));
          fs.writeFileSync(path.join(fSeqDir, 'SEQ图标_0001.png'), Buffer.alloc(32, 4));
          fs.writeFileSync(path.join(fSeqDir, 'SEQ图标_0002.png'), Buffer.alloc(32, 5));
          const fBase = Date.now() - 50000;
          for (const [p, off] of [[fVideo, 400], [fImage, 300], [fAudio, 200], [path.join(fSeqDir, 'SEQ图标_0002.png'), 100]]) {
            const d = new Date(fBase + off); fs.utimesSync(p, d, d);
          }
          const fRelDir = '06_EXPORT输出成片/03_FINAL最终交付/RC39反馈图标';
          const fEvents = [
            { v: 1, id: 'rc39-icon-audio', at: fBase + 200, type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', namingMode: 'standard', source: null, produced: { kind: 'file', relPath: fRelDir + '/图标_音频.wav', ext: 'wav', size: 64, mtimeMs: fBase + 200 }, status: '', note: '', linkedBy: 'manual' },
            { v: 1, id: 'rc39-icon-seq', at: fBase + 100, type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', namingMode: 'standard', source: null, produced: { kind: 'sequence', dir: fRelDir + '/SEQ图标', prefix: 'SEQ图标_', frameCount: 2, first: 'SEQ图标_0001.png', last: 'SEQ图标_0002.png', ext: 'png', size: 64, mtimeMs: fBase + 100 }, status: '', note: '', linkedBy: 'manual' }
          ];
          fs.writeFileSync(fLedgerPath, fEvents.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf8');
          qn.refresh(true);
          const stF = await waitQState(s => s.recentOutputs && s.recentOutputs.some(r => r.typeKey === 'audio') && s.recentOutputs.some(r => r.kind === 'sequence') &&
            s.recentOutputs.filter(r => r.fullPath && path.resolve(String(r.fullPath)).toLowerCase().indexOf(path.resolve(fOutDir).toLowerCase()) === 0).length >= 4, 'F 产出图标测试文件入库', 6000);
          if (!(await qstate()).panelOpen) await ensurePanelOpen();
          await switchTabReal('outputs');
          await sleep(240);
          const fDom = await grabDom();
          const fByType = {};
          fDom.outputRows.forEach(r => { const t = String(r.iconType || '').replace(/^type-/, ''); if (t && !fByType[t]) fByType[t] = r; });
          const fTypes = ['video', 'image', 'audio', 'sequence'];
          const fBg = fTypes.map(t => fByType[t] && fByType[t].iconBg);
          const fFg = fTypes.map(t => fByType[t] && fByType[t].iconColor);
          const fSvg = fTypes.map(t => fByType[t] && fByType[t].iconSvg);
          const fUniq = arr => new Set(arr.filter(Boolean)).size;
          const fShape = await qjs('(function(){ var el=document.querySelector("#qn-output-list .qn-out-row .qn-out-ico"); if(!el) return null; var r=el.getBoundingClientRect(); var cs=getComputedStyle(el); return { w:Math.round(r.width), h:Math.round(r.height), bl:cs.borderLeftWidth, br:cs.borderRightWidth, bt:cs.borderTopWidth, bb:cs.borderBottomWidth, radius:cs.borderTopLeftRadius }; })()');
          check(fTypes.every(t => !!fByType[t] && fByType[t].iconType === 'type-' + t && fByType[t].hasSvg === true) &&
            fUniq(fBg) === 4 && fUniq(fFg) === 4 && fUniq(fSvg) === 4 &&
            fByType.video.iconBg !== fByType.sequence.iconBg &&
            fByType.video.iconColor !== fByType.image.iconColor && fByType.image.iconBg !== fByType.audio.iconBg &&
            fByType.audio.iconBg !== fByType.sequence.iconBg &&
            !!fShape && fShape.w >= 22 && fShape.h >= 22 && Math.abs(fShape.w - fShape.h) <= 2 &&
            fShape.bl === fShape.br && fShape.bt === fShape.bb && fShape.bl !== '0px' && parseFloat(fShape.radius) >= 4,
            'F 悬浮球最近产出类型图标：视频/图片/音频/序列 4 类图标形状与底色/前景色彼此不同（序列不再与视频同色），圆角方形色块非左侧竖条',
            JSON.stringify({ types: Object.fromEntries(Object.entries(fByType).map(([k, v]) => [k, { cls: v.iconType, bg: v.iconBg, fg: v.iconColor, border: v.iconBorder, svgLen: String(v.iconSvg || '').length }])), shape: fShape }));
          check(fTypes.every(t => !!fByType[t] && fByType[t].hasThumb === (t !== 'audio') && (t === 'audio' || fByType[t].thumbLoaded === false) && fByType[t].iconOpacity !== '0'),
            'F+RC40 悬浮球类型图标与缩略图共存：音频行不创建缩略图盒子；视频/图片/序列仅包裹缩略图盒子且失败前保持原图标可见',
            JSON.stringify(fTypes.map(t => ({ t, hasThumb: fByType[t] && fByType[t].hasThumb, loaded: fByType[t] && fByType[t].thumbLoaded, failed: fByType[t] && fByType[t].thumbFailed, opacity: fByType[t] && fByType[t].iconOpacity }))));
          const fCss = await qjs('(function(){ var out={rules:{},light:{},dark:{}}; var keys=["--qn-type-video-bg","--qn-type-video","--qn-type-image-bg","--qn-type-image","--qn-type-audio-bg","--qn-type-audio","--qn-type-seq-bg","--qn-type-seq"]; var grab=function(r,dst){ keys.forEach(function(k){ var v=String(r.style.getPropertyValue(k)||"").trim(); if(v&&dst[k]!==v) dst[k]=v; }); }; var walk=function(rules){ for(var i=0;i<rules.length;i++){ var r=rules[i]; if(r.cssRules && r.cssRules.length){ walk(r.cssRules); continue; } var sel=String(r.selectorText||""); if(sel.indexOf(".qn-out-ico.type-") >= 0) out.rules[sel]=String(r.cssText||""); if(sel===":root") grab(r,out.light); if(sel===":root[data-theme=\\"dark\\"]") grab(r,out.dark); } }; for(var s=0;s<document.styleSheets.length;s++){ try{ walk(document.styleSheets[s].cssRules); }catch(e){} } return out; })()');
          const fCssKeys = Object.keys(fCss.rules || {});
          const fBgKeys = ['--qn-type-video-bg', '--qn-type-image-bg', '--qn-type-audio-bg', '--qn-type-seq-bg'];
          const fFgKeys = ['--qn-type-video', '--qn-type-image', '--qn-type-audio', '--qn-type-seq'];
          const fLum = hex => { const h = String(hex || '').replace('#', ''); if (h.length !== 6) return null; const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
          const fContrast = (a, b) => { const la = fLum(a), lb = fLum(b); if (la == null || lb == null) return 0; const hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); };
          const fContrasts = {
            light: fBgKeys.map((bk, i) => fContrast(fCss.light[fFgKeys[i]], fCss.light[bk])),
            dark: fBgKeys.map((bk, i) => fContrast(fCss.dark[fFgKeys[i]], fCss.dark[bk]))
          };
          check(['.qn-out-ico.type-video', '.qn-out-ico.type-image', '.qn-out-ico.type-audio', '.qn-out-ico.type-sequence', '.qn-out-ico.type-file'].every(k => fCssKeys.indexOf(k) >= 0) &&
            fCss.rules['.qn-out-ico.type-sequence'].indexOf('--qn-type-seq-bg') >= 0 &&
            fCss.rules['.qn-out-ico.type-video'].indexOf('--qn-type-video-bg') >= 0 &&
            fCss.rules['.qn-out-ico.type-file'].indexOf('--qn-sunken') >= 0 && fCss.rules['.qn-out-ico.type-file'].indexOf('--qn-type-') < 0 &&
            fBgKeys.every(k => fCss.light[k] && fCss.dark[k] && fCss.light[k] !== fCss.dark[k]) &&
            fFgKeys.every(k => fCss.light[k] && fCss.dark[k] && fCss.light[k] !== fCss.dark[k]) &&
            new Set(fBgKeys.map(k => fCss.light[k])).size === 4 && new Set(fBgKeys.map(k => fCss.dark[k])).size === 4 &&
            new Set(fFgKeys.map(k => fCss.light[k])).size === 4 && new Set(fFgKeys.map(k => fCss.dark[k])).size === 4 &&
            fContrasts.light.every(v => v >= 4.5) && fContrasts.dark.every(v => v >= 4.5),
            'F 悬浮球产出图标 CSS 回归：5 类 class（video/image/audio/sequence/file）各自使用独立令牌，亮/暗主题各 4 套类型色互不相同且前景/底色对比度均 ≥ 4.5',
            JSON.stringify({ rules: fCssKeys, light: fCss.light, dark: fCss.dark, contrasts: fContrasts }));
          try { fs.rmSync(fOutDir, { recursive: true, force: true }); } catch (e) {}
          try { if (fLedgerBefore == null) fs.unlinkSync(fLedgerPath); else fs.writeFileSync(fLedgerPath, fLedgerBefore, 'utf8'); } catch (e) {}
          qn.refresh(true);
          await waitQState(s => s.recentOutputs && s.recentOutputs.length === 0 && s.focusedOpen && s.focusedOpen.status === 'none', 'F 清理后状态恢复', 5000);
          await switchTabReal('note');
          await sleep(160);

          /* G：RC40 悬浮球最近产出小缩略图 44×26（真实 PNG；懒加载/缓存/失败回退/重绘不重复请求） */
          {
            const gzlib = require('zlib');
            const gCrcTable = (() => {
              const t = new Int32Array(256);
              for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; }
              return t;
            })();
            const gCrc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = gCrcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
            const gChunk = (type, data) => {
              const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
              const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
              const crc = Buffer.alloc(4); crc.writeUInt32BE(gCrc32(td), 0);
              return Buffer.concat([len, td, crc]);
            };
            const gMakePng = (file, w, h, rgb) => {
              const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
              const ihdr = Buffer.alloc(13);
              ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
              const stride = w * 3;
              const raw = Buffer.alloc((stride + 1) * h);
              for (let y = 0; y < h; y++) {
                const off = y * (stride + 1);
                raw[off] = 0;
                for (let x = 0; x < w; x++) {
                  const p = off + 1 + x * 3;
                  const band = Math.floor((x * 6) / w);
                  raw[p] = (rgb[0] + band * 10) & 255;
                  raw[p + 1] = (rgb[1] + Math.floor((y * 16) / h)) & 255;
                  raw[p + 2] = (rgb[2] + band * 7) & 255;
                }
              }
              fs.writeFileSync(file, Buffer.concat([sig, gChunk('IHDR', ihdr), gChunk('IDAT', gzlib.deflateSync(raw)), gChunk('IEND', Buffer.alloc(0))]));
            };
            const gOutDir = path.join(projA, '06_EXPORT输出成片', '03_FINAL最终交付', 'RC40悬浮球缩略图');
            const gSeqDir = path.join(gOutDir, 'SEQ缩略图');
            const gImg = path.join(gOutDir, 'RC40悬浮球_横图.png');
            const gBad = path.join(gOutDir, 'RC40悬浮球_坏图.png');
            const gSeq1 = path.join(gSeqDir, 'gseq_0001.png');
            const gSeq2 = path.join(gSeqDir, 'gseq_0002.png');
            const gLedgerPath = path.join(projA, '.project_ledger.ndjson');
            const gLedgerBefore = fs.existsSync(gLedgerPath) ? fs.readFileSync(gLedgerPath, 'utf8') : null;
            const gThumbBase = await qjs('window.__qn.outputThumbInfo()');
            try {
              fs.rmSync(gOutDir, { recursive: true, force: true });
              fs.mkdirSync(gSeqDir, { recursive: true });
              gMakePng(gImg, 480, 270, [210, 70, 60]);
              gMakePng(gSeq1, 320, 180, [50, 170, 90]);
              gMakePng(gSeq2, 320, 180, [170, 140, 50]);
              fs.writeFileSync(gBad, Buffer.from('not a png for quicknote'));
              const gBase = Date.now() + 300;
              [[gImg, 0], [gBad, 1], [gSeq2, 3], [gSeq1, 4]].forEach(([f, i]) => {
                const d = new Date(gBase - i * 1000);
                fs.utimesSync(f, d, d);
              });
              const gRelDir = '06_EXPORT输出成片/03_FINAL最终交付/RC40悬浮球缩略图';
              const gEvent = { v: 1, id: 'rc40-qn-seq-icon', at: gBase - 3000, type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', namingMode: 'standard', source: null, produced: { kind: 'sequence', dir: gRelDir + '/SEQ缩略图', prefix: 'gseq_', frameCount: 2, first: 'gseq_0001.png', last: 'gseq_0002.png', ext: 'png', size: 128, mtimeMs: gBase - 3000 }, status: '', note: '', linkedBy: 'manual' };
              fs.writeFileSync(gLedgerPath, (gLedgerBefore || '') + JSON.stringify(gEvent) + '\n', 'utf8');
              qn.refresh(true);
              const gInState = await waitQState(s => s.recentOutputs && s.recentOutputs.some(r => r.fileName === 'RC40悬浮球_横图.png') &&
                s.recentOutputs.some(r => r.kind === 'sequence' && r.first === 'gseq_0001.png') &&
                s.recentOutputs.some(r => r.fileName === 'RC40悬浮球_坏图.png'),
                'G 悬浮球缩略图测试文件入库', 6000);
              if (!(await qstate()).panelOpen) await ensurePanelOpen();
              await switchTabReal('outputs');
              await qjs('(function(){var sc=document.getElementById("qn-outputs-scroll");if(sc)sc.scrollTop=0;return true;})()');
              const gFirstLoaded = await waitFor(async () => {
                const rows = await qjs('window.__qn.outputRows()');
                const by = {};
                rows.forEach(r => { by[r.fileName] = r; });
                const gimg = by['RC40悬浮球_横图.png'], gbad = by['RC40悬浮球_坏图.png'];
                return !!(gimg && gimg.thumbLoaded && gimg.thumbHasImg && gbad && gbad.thumbFailed && !gbad.thumbHasImg);
              }, 'G 悬浮球横图/坏图缩略图加载', 15000);
              await qjs('(function(){var sc=document.getElementById("qn-outputs-scroll");if(sc)sc.scrollTop=sc.scrollHeight+200;return true;})()');
              const gSeqLoaded = await waitFor(async () => {
                const rows = await qjs('window.__qn.outputRows()');
                const seq = rows.filter(r => r.kind === 'sequence' && r.openFirst === 'gseq_0001.png')[0];
                return !!(seq && seq.thumbLoaded && seq.thumbHasImg);
              }, 'G 悬浮球序列缩略图加载（滚动懒加载）', 12000);
              await sleep(200);
              const gDom = await grabDom();
              const gRows = gDom.outputRows || [];
              const gBy = {};
              gRows.forEach(r => { if (r.fileName) gBy[r.fileName] = r; });
              const gImgRow = gBy['RC40悬浮球_横图.png'] || null;
              const gBadRow = gBy['RC40悬浮球_坏图.png'] || null;
              const gSeqRow = gRows.filter(r => r.kind === 'sequence' && r.openFirst === 'gseq_0001.png')[0] || null;
              const gThumbInfo1 = await qjs('window.__qn.outputThumbInfo()');
              check(!!gInState && gFirstLoaded && gSeqLoaded && !!gImgRow && !!gBadRow && !!gSeqRow,
                'G 悬浮球缩略图：真实 PNG/序列文件进入最近产出并自动加载，坏图失败回退',
                JSON.stringify({ inState: gInState, first: gFirstLoaded, seq: gSeqLoaded, rows: gRows.map(r => ({ n: r.fileName, k: r.kind, th: r.hasThumb, ok: r.thumbLoaded, bad: r.thumbFailed })), stats: gThumbInfo1 }));
              check(!!gImgRow && gImgRow.hasThumb === true && gImgRow.thumbLoaded === true && gImgRow.thumbHasImg === true &&
                /^data:image\/jpeg;base64,/.test(gImgRow.thumbImgSrc || '') && gImgRow.thumbImgLen > 100 &&
                gImgRow.thumbW === 56 && gImgRow.thumbH === 32 && parseFloat(gImgRow.thumbRadius) >= 4 &&
                gImgRow.iconOpacity === '0' && gImgRow.iconType === 'type-image' && gImgRow.hasSvg === true,
                'G 悬浮球缩略图：图片行显示 56×32 小缩略图（data:image/jpeg），底下彩色类型图标保留 DOM 但透明隐藏',
                JSON.stringify({ row: { w: gImgRow && gImgRow.thumbW, h: gImgRow && gImgRow.thumbH, radius: gImgRow && gImgRow.thumbRadius, loaded: gImgRow && gImgRow.thumbLoaded, imgLen: gImgRow && gImgRow.thumbImgLen, iconOpacity: gImgRow && gImgRow.iconOpacity, iconType: gImgRow && gImgRow.iconType } }));
              check(!!gSeqRow && gSeqRow.hasThumb === true && gSeqRow.thumbLoaded === true && gSeqRow.thumbHasImg === true &&
                gSeqRow.thumbW === 56 && gSeqRow.thumbH === 32 && gSeqRow.iconOpacity === '0' && gSeqRow.iconType === 'type-sequence',
                'G 悬浮球缩略图：序列行显示 56×32 小缩略图（首帧生成）',
                JSON.stringify({ seq: gSeqRow && { w: gSeqRow.thumbW, h: gSeqRow.thumbH, loaded: gSeqRow.thumbLoaded, openFirst: gSeqRow.openFirst, iconOpacity: gSeqRow.iconOpacity } }));
              check(!!gBadRow && gBadRow.hasThumb === true && gBadRow.thumbFailed === true && gBadRow.thumbHasImg === false && gBadRow.thumbLoaded === false &&
                gBadRow.iconOpacity !== '0' && gBadRow.iconType === 'type-image' && gBadRow.hasSvg === true &&
                gBadRow.thumbW === 56 && gBadRow.thumbH === 32,
                'G 悬浮球缩略图：坏图失败时回退原彩色类型图标，无破图 img、无占位跳动',
                JSON.stringify({ bad: gBadRow && { loaded: gBadRow.thumbLoaded, failed: gBadRow.thumbFailed, hasImg: gBadRow.thumbHasImg, w: gBadRow.thumbW, h: gBadRow.thumbH, iconOpacity: gBadRow.iconOpacity, iconType: gBadRow.iconType } }));
              const gDeltaReq = gThumbInfo1.requests - (gThumbBase && gThumbBase.requests || 0);
              const gDeltaOk = gThumbInfo1.memOk - (gThumbBase && gThumbBase.memOk || 0);
              const gDeltaFail = gThumbInfo1.memFail - (gThumbBase && gThumbBase.memFail || 0);
              check(!!gThumbInfo1 && gThumbInfo1.maxActive <= 3 && gDeltaReq === 3 &&
                gDeltaOk >= 2 && gDeltaFail >= 1 && gThumbInfo1.domNodes === 3,
                'G 悬浮球缩略图：只对 3 个媒体行请求（音频/文件行不请求），并发 ≤3，成功/失败均进入渲染层内存缓存',
                JSON.stringify({ base: gThumbBase, now: gThumbInfo1, deltaReq: gDeltaReq, deltaOk: gDeltaOk, deltaFail: gDeltaFail }));
              const gApiPayload = { projectPath: projA, fullPath: gImg, relPath: '', kind: 'file', first: '', prefix: '' };
              const gApiRes = await qjs('window.qnApi.getOutputThumbnail(' + JSON.stringify(gApiPayload) + ')');
              check(!!gApiRes && gApiRes.ok === true && gApiRes.cacheHit === true && gApiRes.width === 480 && gApiRes.height === 270,
                'G 悬浮球缩略图 IPC：quicknote-preload 暴露 getOutputThumbnail，已加载图片命中缓存（长边 480 JPEG）',
                JSON.stringify({ ok: gApiRes && gApiRes.ok, hit: gApiRes && gApiRes.cacheHit, w: gApiRes && gApiRes.width, h: gApiRes && gApiRes.height }));
              const gReqBefore = gThumbInfo1 ? gThumbInfo1.requests : 0;
              await switchTabReal('note');
              await sleep(120);
              await switchTabReal('outputs');
              await sleep(320);
              const gDom2 = await grabDom();
              const gThumbInfo2 = await qjs('window.__qn.outputThumbInfo()');
              const gRows2 = gDom2.outputRows || [];
              const gBy2 = {};
              gRows2.forEach(r => { if (r.fileName) gBy2[r.fileName] = r; });
              const gImg2 = gBy2['RC40悬浮球_横图.png'] || null;
              const gSeq2Row = gRows2.filter(r => r.kind === 'sequence' && r.openFirst === 'gseq_0001.png')[0] || null;
              const gBad2 = gBy2['RC40悬浮球_坏图.png'] || null;
              check(!!gImg2 && gImg2.thumbLoaded === true && !!gSeq2Row && gSeq2Row.thumbLoaded === true && !!gBad2 && gBad2.thumbFailed === true &&
                !!gThumbInfo2 && gThumbInfo2.requests === gReqBefore && gThumbInfo2.memOk >= 2 && gThumbInfo2.memFail >= 1,
                'G 悬浮球缩略图：切换页签重绘后从内存缓存直接恢复已加载/失败状态，不重复发 IPC 请求',
                JSON.stringify({ before: gReqBefore, after: gThumbInfo2, img: gImg2 && { loaded: gImg2.thumbLoaded }, seq: gSeq2Row && { loaded: gSeq2Row.thumbLoaded }, bad: gBad2 && { failed: gBad2.thumbFailed } }));
              const gErrBase = await qjs('window.__qn.outputThumbInfo()');
              const gErrKey = (gImg2 && gImg2.key) || (gImgRow && gImgRow.key) || '';
              const gErrRes = await qjs('(function(){var key=' + JSON.stringify(gErrKey) + ';var rows=document.querySelectorAll("#qn-output-list .qn-out-row");var row=null;for(var i=0;i<rows.length;i++){if(rows[i].dataset.outputKey===key){row=rows[i];break;}}if(!row)return {ok:false,step:"no-row"};var th=row.querySelector(".qn-out-thumb");if(!th)return {ok:false,step:"no-thumb"};var img=th.querySelector("img.qn-out-thumb-img");if(!img)return {ok:false,step:"no-img"};img.dispatchEvent(new Event("error"));return {ok:true,key:key,sig:th.dataset.thumbSig||"",cls:String(th.className||""),hasImgAfter:!!th.querySelector("img.qn-out-thumb-img")};})()');
              await sleep(80);
              const gErrDom = await grabDom();
              const gErrRow = (gErrDom.outputRows || []).filter(r => r.fileName === 'RC40悬浮球_横图.png')[0] || null;
              const gErrInfo = await qjs('window.__qn.outputThumbInfo()');
              check(!!gErrRes && gErrRes.ok === true && gErrRes.hasImgAfter === false &&
                !!gErrRow && gErrRow.thumbFailed === true && gErrRow.thumbLoaded === false && gErrRow.thumbHasImg === false &&
                gErrRow.thumbW === 56 && gErrRow.thumbH === 32 && gErrRow.iconOpacity !== '0' && gErrRow.iconType === 'type-image' && gErrRow.hasSvg === true &&
                !!gErrInfo && gErrInfo.requests === (gErrBase && gErrBase.requests) &&
                gErrInfo.memFail >= ((gErrBase && gErrBase.memFail) || 0) + 1 &&
                gErrInfo.memMax === 400 && gErrInfo.memMaxChars === 4 * 1024 * 1024 && gErrInfo.memChars <= gErrInfo.memMaxChars,
                'G 悬浮球缩略图 P2：渲染层 img 解码失败（error）时移除破图并回退原彩色类型图标，内存缓存标记失败且不重复请求，内存缓存上限 400 条/4MB',
                JSON.stringify({ res: gErrRes, row: gErrRow && { w: gErrRow.thumbW, h: gErrRow.thumbH, failed: gErrRow.thumbFailed, hasImg: gErrRow.thumbHasImg, iconOpacity: gErrRow.iconOpacity, iconType: gErrRow.iconType }, before: gErrBase, after: gErrInfo }));
              const gErrReq = (gErrInfo && gErrInfo.requests) || 0;
              await switchTabReal('note');
              await sleep(120);
              await switchTabReal('outputs');
              await sleep(320);
              const gErrDom2 = await grabDom();
              const gErrRow2 = (gErrDom2.outputRows || []).filter(r => r.fileName === 'RC40悬浮球_横图.png')[0] || null;
              const gErrInfo2 = await qjs('window.__qn.outputThumbInfo()');
              check(!!gErrRow2 && gErrRow2.thumbFailed === true && gErrRow2.thumbHasImg === false && gErrRow2.iconOpacity !== '0' && gErrRow2.iconType === 'type-image' &&
                !!gErrInfo2 && gErrInfo2.requests === gErrReq && gErrInfo2.memFail >= ((gErrBase && gErrBase.memFail) || 0) + 1,
                'G 悬浮球缩略图 P2：切换页签重绘后失败回退状态保留且不重复发 IPC 请求',
                JSON.stringify({ reqBefore: gErrReq, after: gErrInfo2, row: gErrRow2 && { failed: gErrRow2.thumbFailed, hasImg: gErrRow2.thumbHasImg, iconOpacity: gErrRow2.iconOpacity } }));
            } catch (e) {
              check(false, 'G 悬浮球缩略图测试执行异常', e && (e.stack || e.message || e));
            } finally {
              try { fs.rmSync(gOutDir, { recursive: true, force: true }); } catch (e) {}
              try { if (gLedgerBefore == null) fs.unlinkSync(gLedgerPath); else fs.writeFileSync(gLedgerPath, gLedgerBefore, 'utf8'); } catch (e) {}
              try { qn.refresh(true); } catch (e) {}
              await waitQState(s => s.recentOutputs && s.recentOutputs.length === 0 && s.focusedOpen && s.focusedOpen.status === 'none', 'G 悬浮球缩略图清理后状态恢复', 5000).catch(() => {});
              try { await switchTabReal('note'); } catch (e) {}
            }
          }
        }

      /* ================= RC44：悬浮球监控器化（未读徽标 / 产出条 / 精简 / 防闪跳）+ 缩略图规格 ================= */
      {
        const rc44OutRel = '06_EXPORT输出成片/03_FINAL最终交付/RC44动态';
        const rc44Dir = path.join(projA, '06_EXPORT输出成片', '03_FINAL最终交付', 'RC44动态');
        const rc44BaseProj = path.join(root, 'P205_20261224_RC44基线_基线项目');
        const rc44LedgerPath = path.join(projA, '.project_ledger.ndjson');
        const rc44LedgerBefore = fs.existsSync(rc44LedgerPath) ? fs.readFileSync(rc44LedgerPath, 'utf8') : null;
        const swin = () => (typeof qn.getStripWindow === 'function' ? qn.getStripWindow() : null);
        async function sjs(code) {
          const sw = swin();
          if (!sw || sw.isDestroyed()) throw new Error('产出条窗口不存在');
          return await sw.webContents.executeJavaScript(code, true);
        }
        async function stripDom() {
          return await sjs('(window.__qnStrip && typeof window.__qnStrip.dom === "function") ? window.__qnStrip.dom() : null');
        }
        async function waitStripDom(pred, label, timeout) {
          let d = null;
          await waitFor(async () => { d = await stripDom().catch(() => null); return !!(d && pred(d)); }, label, timeout || 7000);
          // 等卡片进入动画（.16s 缩放淡入）结束再取最终几何，避免读到动画中间尺寸
          await sleep(220);
          return await stripDom();
        }
        async function waitStripMain(pred, label, timeout) {
          let d = null;
          await waitFor(() => { d = qn.getStripDebug(); return !!(d && pred(d)); }, label, timeout || 7000);
          return d;
        }
        async function waitTransition(label) {
          await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds; }, label || '等待窗口切换完成', 5000);
          await waitFor(async () => { const tr = await qjs('window.__qn.transition()'); return !!tr && tr.switching === false; }, (label || '切换') + '：渲染层结束切换', 4000);
          await sleep(180);
          return await qjs('window.__qn.transition()');
        }
        async function originInfo() {
          const dbg = qn.getDebugState();
          const wrap = await bjs('(function(){ var w=document.getElementById("qn-ball-wrap"); return w ? { left:w.offsetLeft, top:w.offsetTop, width:w.offsetWidth, height:w.offsetHeight } : null; })()');
          const panelLocal = await pjs('(function(){ var p=document.getElementById("qn-panel"); if(!p || p.hidden) return null; var r=p.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), left: r.left, top: r.top, width: Math.round(r.width), height: Math.round(r.height) }; })()');
          const b = dbg.windowBounds;
          const lp = dbg.layout || {};
          const pb = dbg.panelWindowBounds || null;
          const pv = lp.panelVisual || null;
          return {
            dbg, wrap, bounds: b, layout: lp,
            screenX: b && wrap ? b.x + wrap.left : NaN,
            screenY: b && wrap ? b.y + wrap.top : NaN,
            anchorX: lp.ballPos ? lp.ballPos.x : NaN,
            anchorY: lp.ballPos ? lp.ballPos.y : NaN,
            panelBounds: pb,
            panelVisible: dbg.panelWindowVisible === true,
            panelShownOpen: dbg.panelShownOpen === true,
            panelLocal,
            panelScreenX: pb && panelLocal ? pb.x + panelLocal.x : NaN,
            panelScreenY: pb && panelLocal ? pb.y + panelLocal.y : NaN,
            wantPanelVisualX: pv ? pv.x : NaN,
            wantPanelVisualY: pv ? pv.y : NaN
          };
        }
        const boundsEq = (a, b) => !!(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
        const panelLocalEq = (a, b) => !!(a && b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);
        function auditPackagedRuntimeCoverage() {
          const appRoot = path.resolve(__dirname);
          let pkg = null;
          try { pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')); } catch (e) { pkg = null; }
          const patterns = (pkg && pkg.build && Array.isArray(pkg.build.files)) ? pkg.build.files : [];
          const posix = v => String(v || '').replace(/\\/g, '/').replace(/^\.\//, '');
          const isCovered = rel => {
            const norm = posix(rel);
            return patterns.some(raw => {
              const pat = posix(raw);
              if (!pat) return false;
              if (pat === norm) return true;
              if (pat.endsWith('/**/*')) {
                const base = pat.slice(0, -5);
                return norm === base || norm.startsWith(base + '/');
              }
              return false;
            });
          };
          const devOnly = rel => /^(regression-|shot-capture|update-e2e|update-source-e2e|update-states-capture|plugin-e2e|plugin-autosync-test)/.test(path.basename(rel));
          const seen = [];
          const missing = [];
          const explicitRefs = [];
          if (pkg) {
            const queue = [posix(pkg.main || 'main.js')];
            const seenSet = new Set();
            while (queue.length) {
              const rel = queue.shift();
              if (!rel || seenSet.has(rel)) continue;
              seenSet.add(rel);
              if (devOnly(rel)) continue;
              seen.push(rel);
              if (!isCovered(rel)) missing.push(rel);
              const abs = path.join(appRoot, rel);
              let src = '';
              try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { continue; }
              if (/\.(js|html)$/i.test(rel)) {
                const reqRe = /require\(\s*['"'](\.\.?\/[^'"']+)['"']\s*\)/g;
                let m;
                while ((m = reqRe.exec(src))) {
                  let target = m[1];
                  if (!/\.(js|json)$/.test(target)) target += '.js';
                  const resolved = posix(path.relative(appRoot, path.resolve(path.dirname(abs), target)));
                  if (!resolved.startsWith('..') && !devOnly(resolved)) queue.push(resolved);
                }
                if (/\.js$/i.test(rel)) {
                  const joinRe = /path\.join\(\s*__dirname\s*,\s*([^)]*)\)/g;
                  while ((m = joinRe.exec(src))) {
                    const args = m[1].trim();
                    if (!args) continue;
                    if (/[^,\s'"]/.test(args.replace(/['"][^'"]+['"]/g, ''))) continue;
                    const parts = [];
                    const litRe = /['"]([^'"]+)['"]/g;
                    let lm;
                    while ((lm = litRe.exec(args))) parts.push(lm[1]);
                    if (!parts.length) continue;
                    const full = path.resolve(appRoot, path.join.apply(path, parts));
                    let st = null;
                    try { st = fs.statSync(full); } catch (e) { st = null; }
                    if (st && st.isFile()) {
                      const rr = posix(path.relative(appRoot, full));
                      explicitRefs.push(rr);
                      seen.push(rr);
                      if (!isCovered(rr)) missing.push(rr);
                    }
                  }
                }
              }
            }
          }
          const walk = d => {
            let ents = [];
            try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
            for (const ent of ents) {
              const full = path.join(d, ent.name);
              if (ent.isDirectory()) walk(full);
              else {
                const rr = posix(path.relative(appRoot, full));
                seen.push(rr);
                if (!isCovered(rr)) missing.push(rr);
              }
            }
          };
          walk(path.join(appRoot, 'renderer'));
          const required = ['quicknote-strip-preload.js', 'quicknote-preload.js', 'quicknote-ball.js', 'renderer/quicknote-strip.html', 'renderer/quicknote-strip.js', 'renderer/quicknote-strip.css', 'renderer/quicknote.html', 'renderer/quicknote.js', 'renderer/index.html'];
          const missingRequired = required.filter(r => !isCovered(r));
          const uniqMissing = Array.from(new Set(missing)).sort();
          return {
            ok: !!pkg && patterns.length > 0 && uniqMissing.length === 0 && missingRequired.length === 0,
            packagesFiles: patterns.length,
            checked: Array.from(new Set(seen)).sort(),
            missing: uniqMissing,
            missingRequired: missingRequired,
            explicitRefs: Array.from(new Set(explicitRefs)).sort()
          };
        }
        function restoreRc44Ledger() {
          try {
            if (rc44LedgerBefore == null) { if (fs.existsSync(rc44LedgerPath)) fs.unlinkSync(rc44LedgerPath); }
            else fs.writeFileSync(rc44LedgerPath, rc44LedgerBefore, 'utf8');
          } catch (e) {}
        }
        try {
          const p1BuildAudit = auditPackagedRuntimeCoverage();
          check(p1BuildAudit.ok && p1BuildAudit.missing.length === 0 && p1BuildAudit.missingRequired.length === 0 &&
            p1BuildAudit.checked.indexOf('quicknote-strip-preload.js') >= 0 && p1BuildAudit.checked.indexOf('quicknote-preload.js') >= 0 &&
            p1BuildAudit.checked.indexOf('renderer/quicknote-strip.html') >= 0 && p1BuildAudit.checked.indexOf('renderer/quicknote-strip.js') >= 0 &&
            p1BuildAudit.checked.indexOf('renderer/quicknote-strip.css') >= 0,
            'P1 打包白名单：app/package.json build.files 覆盖运行期依赖与 renderer 资源（含 quicknote-strip-preload.js / quicknote-preload.js / renderer/quicknote-strip.*）',
            JSON.stringify(p1BuildAudit));
          /* ---- 1) 核心常量 / 产出条布局纯函数 / 切换防闪 CSS ---- */
          check(core.STRIP_AUTO_HIDE_MS === 8000 && core.STRIP_VISUAL_W === 432 && core.STRIP_VISUAL_H === 64 &&
            core.STRIP_SHADOW_PAD === 12 && core.STRIP_WINDOW_W === 456 && core.STRIP_WINDOW_H === 88 &&
            core.STRIP_GAP === 8 && core.STRIP_EDGE_MARGIN === 8,
            'RC44 核心常量：产出条可视 432×64 + 四边 12px 阴影留边 = 窗口 456×88，自动收起 8000ms',
            JSON.stringify({ dur: core.STRIP_AUTO_HIDE_MS, vw: core.STRIP_VISUAL_W, vh: core.STRIP_VISUAL_H, pad: core.STRIP_SHADOW_PAD, ww: core.STRIP_WINDOW_W, wh: core.STRIP_WINDOW_H }));
          const waMain = { x: 0, y: 0, width: 1920, height: 1040 };
          const lAbove = core.computeStripLayout({ ballPos: { x: 800, y: 400 }, workAreas: [waMain], primaryWorkArea: waMain });
          check(lAbove && lAbove.mode === 'strip' && lAbove.placement === 'above' && lAbove.overlapPanel === false &&
            lAbove.card.w === 432 && lAbove.card.h === 64 && lAbove.card.x === 638 && lAbove.card.y === 352 &&
            lAbove.window.x === 626 && lAbove.window.y === 340 && lAbove.window.width === 456 && lAbove.window.height === 88 &&
            lAbove.local.left === 12 && lAbove.local.top === 12 && lAbove.local.width === 432 && lAbove.local.height === 64,
            'A2 computeStripLayout：球上方居中放置（432×64，留边 12 → 窗口 456×88）', JSON.stringify(lAbove));
          const lTop = core.computeStripLayout({ ballPos: { x: 800, y: 8 }, workAreas: [waMain], primaryWorkArea: waMain });
          check(lTop && lTop.placement === 'below' && lTop.card.y === 100 && lTop.card.x === 638 && lTop.window.y === 88,
            'A2 computeStripLayout：球贴近屏幕顶部上方放不下时自动显示在球下方', JSON.stringify({ placement: lTop && lTop.placement, card: lTop && lTop.card }));
          const lLeft = core.computeStripLayout({ ballPos: { x: 0, y: 400 }, workAreas: [waMain], primaryWorkArea: waMain });
          const lRight = core.computeStripLayout({ ballPos: { x: 1812, y: 400 }, workAreas: [waMain], primaryWorkArea: waMain });
          check(lLeft.card.x === 8 && lLeft.card.y === 352 && lRight.card.x === 1480 && lRight.card.y === 352 &&
            lLeft.card.x + lLeft.card.w <= waMain.width - 8 && lRight.card.x >= 8,
            'A2 computeStripLayout：贴屏幕左/右边缘时水平居中仍夹在工作区内（不飞出屏幕）', JSON.stringify({ left: lLeft.card, right: lRight.card }));
          const waNeg = { x: -1920, y: 0, width: 1920, height: 1040 };
          const lMulti = core.computeStripLayout({ ballPos: { x: -1820, y: 500 }, workAreas: [waNeg, waMain], primaryWorkArea: waMain });
          const waSmall = { x: 0, y: 0, width: 400, height: 300 };
          const lSmall = core.computeStripLayout({ ballPos: { x: 100, y: 150 }, workAreas: [waSmall], primaryWorkArea: waSmall });
          check(lMulti.workArea.x === -1920 && lMulti.card.x === -1912 && -1912 >= -1920 + 8 && -1912 + lMulti.card.w <= -1920 + 1920 - 8 && lMulti.placement === 'above' &&
            lSmall.card.w === 384 && lSmall.card.h === 64 && lSmall.card.x === 8 && lSmall.card.y === 102 && lSmall.card.x + lSmall.card.w === 392 && lSmall.window.width === 408,
            'A2 computeStripLayout：多显示器（副屏负坐标）/ 小工作区按所在屏幕夹取并自适应卡片宽度，不跨屏越界',
            JSON.stringify({ multi: lMulti.card, multiWa: lMulti.workArea, small: lSmall.card, smallWin: lSmall.window }));
          const prOverlap = { x: 900, y: 300, w: 360, h: 620 };
          const lPanel = core.computeStripLayout({ ballPos: { x: 800, y: 400 }, workAreas: [waMain], primaryWorkArea: waMain, panelOpen: true, panelRect: prOverlap });
          const lPanelCov = core.computeStripLayout({ ballPos: { x: 800, y: 400 }, workAreas: [waMain], primaryWorkArea: waMain, panelOpen: true, panelRect: { x: 700, y: 200, w: 600, h: 500 } });
          const panelPlaceOk = (l, pr) => {
            if (!l || !pr || l.overlapPanel !== false || l.overlapBall !== false) return false;
            const noP = l.card.x + l.card.w <= pr.x || l.card.x >= pr.x + pr.w || l.card.y + l.card.h <= pr.y || l.card.y >= pr.y + pr.h;
            const inside = l.card.x >= waMain.x + 8 && l.card.x + l.card.w <= waMain.x + waMain.width - 8 && l.card.y >= waMain.y + 8 && l.card.y + l.card.h <= waMain.y + waMain.height - 8;
            return noP && inside && ['above', 'below', 'left-of-panel', 'right-of-panel', 'above-panel', 'below-panel'].indexOf(l.placement) >= 0;
          };
          check(lPanel.panelRect && lPanelCov.panelRect && panelPlaceOk(lPanel, prOverlap) && panelPlaceOk(lPanelCov, { x: 700, y: 200, w: 600, h: 500 }) &&
            lPanel.placement !== 'above' && lPanel.placement !== 'below' && lPanelCov.placement !== 'above' && lPanelCov.placement !== 'below',
            'A2 computeStripLayout：面板展开时若默认位置与面板重叠则自动换到不遮挡面板的位置（上/下方或左/右侧），同时不压住球且夹在工作区内',
            JSON.stringify({ p1: lPanel.placement, card1: lPanel.card, ovB1: lPanel.overlapBall, p2: lPanelCov.placement, card2: lPanelCov.card, ovB2: lPanelCov.overlapBall }));
          const cssProbe = await qjs('(function(){ var out={rules:[],keyframes:[],media:[]}; var walk=function(rules){ for(var i=0;i<rules.length;i++){ var r=rules[i]; if(r.selectorText){ out.rules.push({sel:String(r.selectorText), text:String(r.cssText||"")}); } if(r.type===7 && r.name){ out.keyframes.push(String(r.name)); } if(r.cssRules && r.cssRules.length && r.type!==1){ if(r.media && r.media.mediaText) out.media.push(String(r.media.mediaText)); walk(r.cssRules); } } }; for(var s=0;s<document.styleSheets.length;s++){ try{ walk(document.styleSheets[s].cssRules); }catch(e){} } return out; })()');
          const rSwPanel = cssProbe.rules.find(r => r.sel.indexOf('.qn-root.is-switching') >= 0 && r.sel.indexOf('.qn-panel') >= 0);
          /* RC45：切换期间不再隐藏悬浮球 / 未读徽标，也不再给球加淡入动画（球始终可见、原地不动） */
          const rSwBall = cssProbe.rules.find(r => r.sel.indexOf('.is-switching') >= 0 && r.sel.indexOf('qn-ball-wrap') >= 0);
          const rSwDot = cssProbe.rules.find(r => r.sel.indexOf('.is-switching') >= 0 && r.sel.indexOf('.qn-ball-dot') >= 0);
          const rEntP = cssProbe.rules.find(r => r.sel.indexOf('.qn-panel.is-enter') >= 0);
          const rEntB = cssProbe.rules.find(r => r.sel.indexOf('.qn-ball-wrap.is-enter') >= 0);
          const rBallWrap = cssProbe.rules.find(r => r.sel === '.qn-ball-wrap');
          const rRed = cssProbe.rules.find(r => r.sel.indexOf('data-motion="reduced"') >= 0);
          const rRoot = cssProbe.rules.find(r => r.sel === '.qn-root');
          const rHtmlBody = cssProbe.rules.find(r => /(^|,)\s*html\b/.test(r.sel) && /\bbody\b/.test(r.sel));
          const swHasNoAnim = /animation\s*:[^;]*(none|0s)/.test(rSwPanel ? rSwPanel.text : '') && /transition\s*:[^;]*(none|0s)/.test(rSwPanel ? rSwPanel.text : '');
          check(!!rSwPanel && /opacity\s*:\s*0/.test(rSwPanel.text) && !/visibility\s*:\s*hidden/.test(rSwPanel.text) && !/display\s*:\s*none/.test(rSwPanel.text) && swHasNoAnim &&
            !rSwBall && !rSwDot && !rEntB &&
            !!rEntP && /animation\s*:[^;]*qn-panel-in/.test(rEntP.text) &&
            cssProbe.keyframes.indexOf('qn-panel-in') >= 0 && cssProbe.keyframes.indexOf('qn-ball-in') < 0 && cssProbe.keyframes.indexOf('qn-unread-pulse') >= 0 &&
            !!rBallWrap && !/animation\s*:/.test(rBallWrap.text) && !/transition\s*:/.test(rBallWrap.text) &&
            cssProbe.media.some(m => /prefers-reduced-motion/.test(m)) && !!rRed && /animation\s*:[^;]*(none|0s)/.test(rRed.text) && /transition\s*:[^;]*(none|0s)/.test(rRed.text) &&
            !!rRoot && /overflow\s*:\s*clip/.test(rRoot.text) && !!rHtmlBody && /overflow\s*:\s*clip/.test(rHtmlBody.text),
            'RC45 A4 CSS：切换瞬间 .is-switching 只隐藏面板/提示（opacity:0，保留 panel/textarea 可聚焦），不再隐藏悬浮球/未读徽标（无 .is-switching .qn-ball-wrap / .qn-ball-dot 规则），无 qn-ball-in 球淡入动画；面板保留 qn-panel-in；根容器 overflow:clip 防聚焦滚动；reduced-motion 禁用过渡/动画',
            JSON.stringify({ sw: !!rSwPanel && rSwPanel.text.slice(0, 180), ballRule: !!rSwBall, dotRule: !!rSwDot, entB: !!rEntB, ballWrap: !!rBallWrap && rBallWrap.text.slice(0, 140), root: !!rRoot && rRoot.text.slice(0, 140), htmlBody: !!rHtmlBody && rHtmlBody.text.slice(0, 110), kf: cssProbe.keyframes, media: cssProbe.media, red: !!rRed && rRed.text.slice(0, 140) }));
          await ensurePanelClosed();
          await waitTransition('RC44 初始关闭面板');
          const swPanel = await pjs('(function(){ var root=document.getElementById("qn-root"); var panel=document.getElementById("qn-panel"); var wrap=document.getElementById("qn-ball-wrap"); var ball=document.getElementById("qn-ball"); root.classList.add("is-switching"); var ps=getComputedStyle(panel); var rs=getComputedStyle(root); var out={ panelOpacity:ps.opacity, panelVisibility:ps.visibility, panelDisplay:ps.display, panelAnimation:ps.animationName, panelTransition:ps.transitionDuration, rootOverflowX:rs.overflowX, rootOverflowY:rs.overflowY, rootPointerEvents:rs.pointerEvents, hasBallWrap: !!wrap, hasBallNode: !!ball, ballEls: document.querySelectorAll(".qn-ball, .qn-ball-wrap, #qn-ball, #qn-ball-wrap, #qn-ball-dot").length }; root.classList.remove("is-switching"); return out; })()');
          const swBall = await bjs('(function(){ var root=document.getElementById("qn-root"); var wrap=document.getElementById("qn-ball-wrap"); var dot=document.getElementById("qn-ball-dot"); var ball=document.getElementById("qn-ball"); root.classList.add("is-switching"); var cs=getComputedStyle(wrap); var ds=getComputedStyle(dot); var bs=getComputedStyle(ball); var rs=getComputedStyle(root); var out={ switchingClassOnBallRoot: root.classList.contains("is-switching"), opacity:cs.opacity, visibility:cs.visibility, display:cs.display, animation:cs.animationName, transition:cs.transitionDuration, ballOpacity:bs.opacity, ballVisibility:bs.visibility, ballAnimation:bs.animationName, dotDisplay:ds.display, dotVisibility:ds.visibility, rootOverflowX:rs.overflowX, rootOverflowY:rs.overflowY, rootPointerEvents:rs.pointerEvents, rootClass: root.className }; root.classList.remove("is-switching"); return out; })()');
          const swComputed = Object.assign({}, swPanel, swBall);
          check(swComputed.opacity === '1' && swComputed.visibility === 'visible' && swComputed.display !== 'none' && swComputed.animation === 'none' && /^0s/.test(String(swComputed.transition || '')) &&
            swComputed.ballOpacity === '1' && swComputed.ballVisibility === 'visible' && swComputed.ballAnimation === 'none' &&
            swComputed.hasBallWrap === false && swComputed.hasBallNode === false && swComputed.ballEls === 0 &&
            swComputed.panelOpacity === '0' && swComputed.panelVisibility !== 'hidden' && swComputed.panelAnimation === 'none' && swComputed.dotVisibility === 'visible' &&
            swComputed.rootOverflowX === 'clip' && swComputed.rootOverflowY === 'clip' && swComputed.rootPointerEvents === 'none',
            'RC46 A4 两窗口切换样式实测：面板窗口 .is-switching 只把面板 opacity 置 0（保留可聚焦）、根容器 overflow:clip 且切换期间禁用指针，面板窗口内无悬浮球元素；悬浮球窗口即便根节点带 is-switching 也不影响球（无 .is-switching .qn-ball-wrap / .qn-ball-dot 规则）：球与球外层 opacity=1、visible、display 正常、无动画',
            JSON.stringify(swComputed));

          /* ---- 2) 初始无未读/无产出条（取代常亮绿点） ---- */
          const stInit44 = await qstate();
          const unreadInit44 = await qjs('window.__qn.unread()');
          const ballInit44 = await qjs('window.__qn.ball()');
          const stripInit44 = qn.getStripDebug();
          check(stInit44.recentOutputs && stInit44.recentOutputs.length === 0 && stInit44.unreadOutputs && stInit44.unreadOutputs.length === 0 &&
            unreadInit44.count === 0 && unreadInit44.badgeHidden === true && unreadInit44.badgeText === '' && unreadInit44.badgeVisible === false &&
            ballInit44.dotHidden === true && ballInit44.dotVisible === false && ballInit44.dotText === '' && ballInit44.title.indexOf('新产出未读') < 0 &&
            stripInit44.visible === false && stripInit44.windowVisible === false && stripInit44.windowFocused === false && stripInit44.item === null && stripInit44.queueCount === 0 && (stripInit44.exists !== true || stripInit44.focusable === false),
            'RC44 初始无新产出：无未读徽标（不再常亮绿点）、无残留未读、无显示的产出条（窗口若已预建也不可见/不可聚焦）',
            JSON.stringify({ recent: stInit44.recentOutputs && stInit44.recentOutputs.length, unread: unreadInit44.count, strip: { visible: stripInit44.visible, exists: stripInit44.exists, winVisible: stripInit44.windowVisible, focusable: stripInit44.focusable, q: stripInit44.queueCount } }));

          /* ---- 3) A4 开关面板 / 左右两侧：球屏幕原点稳定、bounds 与布局一致、rev 去重 ---- */
          const waDisp = (qn.getDebugState().layout && qn.getDebugState().layout.workArea) || { x: 0, y: 0, width: 1920, height: 1040 };
          const startPos = Object.assign({}, qn.getDebugState().ballPos);
          const txLeft = Math.max(waDisp.x + 16, waDisp.x + 130);
          const tyMid = Math.min(Math.max(startPos.y, waDisp.y + 16), waDisp.y + Math.max(16, waDisp.height - 108 - 16));
          if (startPos.x !== txLeft || Math.abs(startPos.y - tyMid) > 20) await syntheticDrag(txLeft - startPos.x, tyMid - startPos.y);
          await waitFor(() => { const p = qn.getDebugState().ballPos; return p && p.x === txLeft && p.y === tyMid; }, 'A4 移动球到左侧位置', 4000).catch(() => {});
          const closedLeft = await originInfo();
          const trClosedBefore = await qjs('window.__qn.transition()');
          check(closedLeft.bounds && closedLeft.bounds.width === 108 && closedLeft.bounds.height === 108 &&
            closedLeft.screenX === closedLeft.anchorX && closedLeft.screenY === closedLeft.anchorY && closedLeft.bounds.x === closedLeft.anchorX && closedLeft.bounds.y === closedLeft.anchorY &&
            closedLeft.layout.mode === 'closed' && closedLeft.layout.ball.left === 0 && closedLeft.layout.ball.top === 0 &&
            closedLeft.layout.panelWindow === null && closedLeft.layout.panelVisual === null &&
            closedLeft.panelVisible === false && closedLeft.panelShownOpen === false && closedLeft.panelLocal === null,
            'A4 RC46 关闭态基准：球窗口 108×108，球画布原点 = layout.ballPos，球局部留边 24px；面板窗口隐藏（layout.panelWindow=null、panelWindowVisible=false、面板 DOM 隐藏）',
            JSON.stringify({ b: closedLeft.bounds, wrap: closedLeft.wrap, anchor: [closedLeft.anchorX, closedLeft.anchorY], panelVisible: closedLeft.panelVisible, panelLocal: closedLeft.panelLocal }));
          await ensurePanelOpen();
          const trLeftOpen = await waitTransition('A4 左侧打开面板');
          const openLeft = await originInfo();
          check(openLeft.dbg.panelOpen === true && openLeft.layout.mode === 'open' && openLeft.layout.side === 'right' &&
            openLeft.screenX === openLeft.anchorX && openLeft.screenY === openLeft.anchorY &&
            openLeft.screenX === closedLeft.screenX && openLeft.screenY === closedLeft.screenY &&
            boundsEq(openLeft.bounds, closedLeft.bounds) && boundsEq(openLeft.bounds, openLeft.layout.ballWindow) && openLeft.bounds.width === 108 && openLeft.bounds.height === 108 &&
            openLeft.panelVisible === true && openLeft.panelShownOpen === true && rectNear(openLeft.panelBounds, openLeft.layout.panelWindow, 1) &&
            !!openLeft.panelLocal && openLeft.panelLocal.x === 38 && openLeft.panelLocal.y === 24 && openLeft.panelLocal.width === 360 &&
            openLeft.panelScreenX === openLeft.wantPanelVisualX && openLeft.panelScreenY === openLeft.wantPanelVisualY &&
            openLeft.dbg.switching === false && openLeft.dbg.pendingBounds === false && openLeft.dbg.syncFallbackCount === 0 &&
            trLeftOpen.switching === false && trLeftOpen.panelHidden === false && trLeftOpen.panelOpacity === '1' && trLeftOpen.panelEnter === true &&
            trLeftOpen.ballOpacity === '1' && trLeftOpen.ballVisibility === 'visible' && trLeftOpen.ballAnimation === 'none' &&
            trLeftOpen.ballWrapOpacity === '1' && trLeftOpen.ballWrapAnimation === 'none' && trLeftOpen.ballWrapEnter === false &&
            trLeftOpen.ballRootClass.indexOf('is-open') < 0 &&
            trLeftOpen.applyCount > trClosedBefore.applyCount && trLeftOpen.syncApplyCount > trClosedBefore.syncApplyCount &&
            trLeftOpen.endTransitionCount > trClosedBefore.endTransitionCount && trLeftOpen.skipSameRevCount > trClosedBefore.skipSameRevCount &&
            trLeftOpen.stateRev > trClosedBefore.stateRev,
            'A4 RC46 打开面板（球在左侧→面板向右）：球窗口保持 108×108 原位不动（bounds=layout.ballWindow=closedLeft），面板窗口按 layout.panelWindow 显示在球右侧、面板可视区屏幕坐标=layout.panelVisual（局部 38,24,360）；面板先同步应用状态再显示，球 opacity=1/visible/无动画/无 is-open 缩放，应用/结束切换/同 rev 去重计数递增且无回退',
            JSON.stringify({ closed: { b: closedLeft.bounds, origin: [closedLeft.screenX, closedLeft.screenY] }, open: { ballWin: openLeft.bounds, layoutBallWin: openLeft.layout.ballWindow, panelWin: openLeft.panelBounds, layoutPanelWin: openLeft.layout.panelWindow, panelLocal: openLeft.panelLocal, panelScreen: [openLeft.panelScreenX, openLeft.panelScreenY], panelVisual: [openLeft.wantPanelVisualX, openLeft.wantPanelVisualY], origin: [openLeft.screenX, openLeft.screenY], side: openLeft.layout.side, ball: { opacity: trLeftOpen.ballOpacity, vis: trLeftOpen.ballVisibility, anim: trLeftOpen.ballAnimation, wrapOpacity: trLeftOpen.ballWrapOpacity, wrapAnim: trLeftOpen.ballWrapAnimation, wrapEnter: trLeftOpen.ballWrapEnter, rootClass: trLeftOpen.ballRootClass } }, tr: { apply: trLeftOpen.applyCount, sync: trLeftOpen.syncApplyCount, end: trLeftOpen.endTransitionCount, skip: trLeftOpen.skipSameRevCount, rev: trLeftOpen.stateRev } }));
          const dedupeRes = await qjs('(function(){ var before=window.__qn.transition(); var st=window.__qn.getState(); var ok=window.__qnSyncApply(JSON.parse(JSON.stringify(st))); var mid=window.__qn.transition(); window.__qnEndTransition(); var after=window.__qn.transition(); return { ok:ok, before:before, mid:mid, after:after }; })()');
          check(dedupeRes.ok === true && dedupeRes.mid.applyCount === dedupeRes.before.applyCount && dedupeRes.mid.skipSameRevCount === dedupeRes.before.skipSameRevCount + 1 &&
            dedupeRes.mid.switching === true && dedupeRes.after.switching === false && dedupeRes.after.applyCount === dedupeRes.before.applyCount,
            'A4 applyState 去重：同 rev + 同内容重复应用只 skipSameRevCount+1，不重复 apply/重绘；结束切换后 is-switching 清除',
            JSON.stringify({ before: { apply: dedupeRes.before.applyCount, skip: dedupeRes.before.skipSameRevCount }, mid: { apply: dedupeRes.mid.applyCount, skip: dedupeRes.mid.skipSameRevCount, switching: dedupeRes.mid.switching }, after: { apply: dedupeRes.after.applyCount, switching: dedupeRes.after.switching } }));
          await ensurePanelClosed();
          const trLeftClosed = await waitTransition('A4 左侧关闭面板');
          const closedLeft2 = await originInfo();
          check(closedLeft2.dbg.panelOpen === false && boundsEq(closedLeft2.bounds, { x: closedLeft2.anchorX, y: closedLeft2.anchorY, width: 108, height: 108 }) &&
            closedLeft2.bounds.width === 108 && closedLeft2.bounds.height === 108 && closedLeft2.bounds.x === closedLeft2.anchorX && closedLeft2.bounds.y === closedLeft2.anchorY &&
            boundsEq(closedLeft2.bounds, closedLeft.bounds) &&
            closedLeft2.screenX === closedLeft.screenX && closedLeft2.screenY === closedLeft.screenY &&
            closedLeft2.panelVisible === false && closedLeft2.panelShownOpen === false && closedLeft2.panelLocal === null && closedLeft2.layout.panelWindow === null &&
            trLeftClosed.switching === false && trLeftClosed.panelHidden === true && trLeftClosed.stateRev > trLeftOpen.stateRev && trLeftClosed.endTransitionCount > trLeftOpen.endTransitionCount &&
            trLeftClosed.ballOpacity === '1' && trLeftClosed.ballVisibility === 'visible' && trLeftClosed.ballAnimation === 'none' &&
            trLeftClosed.ballRootScrollLeft === 0 && trLeftClosed.ballRootScrollTop === 0,
            'A4 RC46 关闭面板：球窗口保持 108×108 原位不动（与关闭前一致），面板窗口隐藏且面板 DOM 隐藏（panelHidden/is-switching=false），球 opacity=1/visible/无动画/无滚动，rev 递增',
            JSON.stringify({ b: closedLeft2.bounds, anchor: [closedLeft2.anchorX, closedLeft2.anchorY], origin: [closedLeft2.screenX, closedLeft2.screenY], panelVisible: closedLeft2.panelVisible, panelLocal: closedLeft2.panelLocal, tr: { hidden: trLeftClosed.panelHidden, switching: trLeftClosed.switching, rev: trLeftClosed.stateRev, ballOpacity: trLeftClosed.ballOpacity, ballVis: trLeftClosed.ballVisibility, ballAnim: trLeftClosed.ballAnimation } }));
          const curAfterLeft = qn.getDebugState().ballPos;
          const txRight = waDisp.x + waDisp.width - 108 - 130;
          const tyRight = Math.min(Math.max(curAfterLeft.y, waDisp.y + 120), waDisp.y + waDisp.height - 108 - 120);
          await syntheticDrag(txRight - curAfterLeft.x, tyRight - curAfterLeft.y);
          await waitFor(() => { const p = qn.getDebugState().ballPos; return p && p.x === txRight && p.y === tyRight; }, 'A4 移动球到右侧位置', 4000).catch(() => {});
          const closedRight = await originInfo();
          await ensurePanelOpen();
          await waitTransition('A4 右侧打开面板');
          const openRight = await originInfo();
          const trRightOpen = await qjs('window.__qn.transition()');
          check(openRight.dbg.panelOpen === true && openRight.layout.side === 'left' &&
            openRight.screenX === openRight.anchorX && openRight.screenY === openRight.anchorY &&
            openRight.screenX === closedRight.screenX && openRight.screenY === closedRight.screenY &&
            boundsEq(openRight.bounds, closedRight.bounds) && boundsEq(openRight.bounds, openRight.layout.ballWindow) && openRight.bounds.width === 108 && openRight.bounds.height === 108 &&
            openRight.panelVisible === true && openRight.panelShownOpen === true && rectNear(openRight.panelBounds, openRight.layout.panelWindow, 1) &&
            openRight.layout.panelWindow.x < openRight.bounds.x &&
            !!openRight.panelLocal && openRight.panelLocal.x === 38 && openRight.panelLocal.y === 24 && openRight.panelLocal.width === 360 &&
            openRight.panelScreenX === openRight.wantPanelVisualX && openRight.panelScreenY === openRight.wantPanelVisualY &&
            openRight.dbg.syncFallbackCount === 0 && trRightOpen.switching === false &&
            trRightOpen.ballOpacity === '1' && trRightOpen.ballVisibility === 'visible' && trRightOpen.ballAnimation === 'none' &&
            trRightOpen.ballWrapOpacity === '1' && trRightOpen.ballWrapAnimation === 'none' && trRightOpen.ballWrapEnter === false &&
            trRightOpen.ballRootScrollLeft === 0 && trRightOpen.ballRootScrollTop === 0 &&
            trRightOpen.skipSameRevCount > trLeftClosed.skipSameRevCount,
            'A4 RC46 球在右侧→面板向左展开：球窗口保持 108×108 原位不动（bounds=layout.ballWindow=closedRight），面板窗口按 layout.panelWindow 显示在球左侧、面板可视区屏幕坐标=layout.panelVisual（局部 38,24,360）；球 opacity=1/visible/无动画/无滚动，无同步回退',
            JSON.stringify({ side: openRight.layout.side, origin: [openRight.screenX, openRight.screenY], anchor: [openRight.anchorX, openRight.anchorY], closedOrigin: [closedRight.screenX, closedRight.screenY], ballWin: openRight.bounds, layoutBallWin: openRight.layout.ballWindow, panelWin: openRight.panelBounds, layoutPanelWin: openRight.layout.panelWindow, panelLocal: openRight.panelLocal, panelScreen: [openRight.panelScreenX, openRight.panelScreenY], panelVisual: [openRight.wantPanelVisualX, openRight.wantPanelVisualY], fallback: openRight.dbg.syncFallbackCount, ball: { opacity: trRightOpen.ballOpacity, vis: trRightOpen.ballVisibility, anim: trRightOpen.ballAnimation, wrapOpacity: trRightOpen.ballWrapOpacity, wrapAnim: trRightOpen.ballWrapAnimation, wrapEnter: trRightOpen.ballWrapEnter }, tr: { switching: trRightOpen.switching, skip: trRightOpen.skipSameRevCount, prevSkip: trLeftClosed.skipSameRevCount } }));
          await ensurePanelClosed();
          await waitTransition('A4 右侧关闭面板');
          const closedRight2 = await originInfo();
          check(closedRight2.bounds.width === 108 && closedRight2.bounds.height === 108 && closedRight2.bounds.x === closedRight.anchorX && closedRight2.bounds.y === closedRight.anchorY &&
            boundsEq(closedRight2.bounds, closedRight.bounds) &&
            closedRight2.screenX === closedRight.screenX && closedRight2.screenY === closedRight.screenY && closedRight2.dbg.panelOpen === false &&
            closedRight2.panelVisible === false && closedRight2.panelShownOpen === false && closedRight2.panelLocal === null && closedRight2.layout.panelWindow === null,
            'A4 RC46 右侧关闭面板：球窗口位置/球屏幕原点保持不变（无 392px 级跳动），面板窗口隐藏、面板 DOM 隐藏',
            JSON.stringify({ b: closedRight2.bounds, origin: [closedRight2.screenX, closedRight2.screenY], panelVisible: closedRight2.panelVisible, panelLocal: closedRight2.panelLocal }));
          const curR = qn.getDebugState().ballPos;
          if (curR.x !== startPos.x || curR.y !== startPos.y) {
            await syntheticDrag(startPos.x - curR.x, startPos.y - curR.y);
            await waitFor(() => { const p = qn.getDebugState().ballPos; return p && p.x === startPos.x && p.y === startPos.y; }, 'A4 恢复球初始位置', 4000).catch(() => {});
          }

          /* ---- 4) A1/A2 真实 watcher 批量新产出：未读徽标 9+ / 脉冲 / 产出条队列 / 悬停暂停 8s / 打开清除 ---- */
          const extras = [];
          for (let ei = 4; ei <= 9; ei++) extras.push(path.join(rc44Dir, 'RC44_batch_0' + ei + '_extra.png'));
          const extrasNames = extras.map(p => path.basename(p));
          const img0 = path.join(rc44Dir, 'RC44_batch_00_img.png');
          const audio0 = path.join(rc44Dir, 'RC44_batch_01_audio.wav');
          const bad0 = path.join(rc44Dir, 'RC44_batch_02_bad.png');
          const seqDir = path.join(rc44Dir, 'RC44seq');
          const seqFirst = path.join(seqDir, 'RC44seq_0001.png');
          const seqSecond = path.join(seqDir, 'RC44seq_0002.png');
          const expectedNames = ['RC44_batch_00_img.png', 'RC44_batch_01_audio.wav', 'RC44_batch_02_bad.png', 'RC44seq_<帧号>'].concat(extrasNames);
          const rc44Base = Math.floor(Date.now() / 1000) * 1000 - 60000;
          fs.rmSync(rc44Dir, { recursive: true, force: true });
          fs.mkdirSync(seqDir, { recursive: true });
          writeTestPng(img0, 480, 270, [210, 70, 60]);
          fs.writeFileSync(audio0, Buffer.alloc(4096, 7));
          fs.writeFileSync(bad0, Buffer.from('not a png for rc44 strip'));
          writeTestPng(seqFirst, 320, 180, [50, 170, 90]);
          writeTestPng(seqSecond, 320, 180, [170, 140, 50]);
          writeTestPng(extras[0], 200, 120, [80, 150, 220]);
          for (let xi = 1; xi < extras.length; xi++) writeTestPng(extras[xi], 200, 120, [90 + xi * 10, 140, 200 - xi * 8]);
          const setM = (f, ms) => { const d = new Date(ms); fs.utimesSync(f, d, d); };
          setM(img0, rc44Base);
          setM(audio0, rc44Base - 1000);
          setM(bad0, rc44Base - 2000);
          setM(seqFirst, rc44Base - 3000);
          setM(seqSecond, rc44Base - 3000);
          for (let ei = 0; ei < extras.length; ei++) setM(extras[ei], rc44Base - (4 + ei) * 1000);
          const srcAe = { kind: 'AE', relPath: A_MAIN_REL, contentName: '主合成', version: 'V05' };
          const srcC4d = { kind: 'C4D', relPath: A_C4D_REL, contentName: '产品镜头', version: 'V03' };
          const rc44Events = [
            { v: 1, id: 'rc44-batch-img00', at: rc44Base, type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', namingMode: 'standard', source: srcAe,
              produced: { kind: 'file', relPath: rc44OutRel + '/RC44_batch_00_img.png', ext: 'png', size: fs.statSync(img0).size, mtimeMs: rc44Base }, status: '', note: '', linkedBy: 'manual' },
            { v: 1, id: 'rc44-batch-audio01', at: rc44Base - 1000, type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', namingMode: 'standard', source: null,
              produced: { kind: 'file', relPath: rc44OutRel + '/RC44_batch_01_audio.wav', ext: 'wav', size: 4096, mtimeMs: rc44Base - 1000 }, status: '', note: '', linkedBy: 'manual' },
            { v: 1, id: 'rc44-batch-seq03', at: rc44Base - 3000, type: 'output', host: 'ae', action: 'ae_render', state: 'confirmed', namingMode: 'standard', source: srcAe,
              produced: { kind: 'sequence', dir: rc44OutRel + '/RC44seq', prefix: 'RC44seq_', frameCount: 2, first: 'RC44seq_0001.png', last: 'RC44seq_0002.png', ext: 'png', size: fs.statSync(seqFirst).size + fs.statSync(seqSecond).size, mtimeMs: rc44Base - 3000 }, status: '', note: '', linkedBy: 'manual' }
          ];
          const ledgerWrite = (evs, mode) => {
            if (mode === 'append') fs.appendFileSync(rc44LedgerPath, evs.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf8');
            else fs.writeFileSync(rc44LedgerPath, (rc44LedgerBefore || '') + evs.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf8');
          };
          ledgerWrite(rc44Events, 'write');
          const batchPred = s => !!(s && s.unreadOutputs && s.unreadOutputs.length === 10 && s.newOutputs && s.newOutputs.length === 10 &&
            s.recentOutputs && s.recentOutputs.length === 10);
          let rc44WatcherOk = false;
          try {
            await waitFor(async () => batchPred(await qstate()), 'RC44 watcher 自动刷新批量新产出', 3500);
            rc44WatcherOk = true;
          } catch (e) { rc44WatcherOk = false; }
          const pulseAt = Date.now();
          if (!rc44WatcherOk) qn.refresh(true);
          const stBatch = await waitQState(batchPred, 'RC44 批量新产出入库', 6000);
          const unreadImmediate = await qjs('window.__qn.unread()');
          const ballImmediate = await qjs('window.__qn.ball()');
          const projStateNow = await qjs('(function(){ var el=document.getElementById("qn-proj-state"); return el ? { exists:true, cls:String(el.className||""), title:el.getAttribute("title")||"" } : { exists:false }; })()');
          const batchOrder = JSON.stringify(expectedNames);
          check(rc44WatcherOk === true, 'A1/A2 主进程 watcher：写入 .project_ledger.ndjson 后自动 refresh 识别新产出并推送（无需手动刷新）', JSON.stringify({ watcherOk: rc44WatcherOk }));
          check(JSON.stringify((stBatch.newOutputs || []).map(r => r.fileName)) === batchOrder && JSON.stringify((stBatch.recentOutputs || []).map(r => r.fileName)) === batchOrder &&
            stBatch.newOutputs[1].typeKey === 'audio' && stBatch.newOutputs[3].kind === 'sequence' && stBatch.newOutputs[3].first === 'RC44seq_0001.png' &&
            String(stBatch.newOutputs[0].sourceLabel || '').indexOf('主合成') >= 0,
            'A1/A2 批量 10 条新产出（图片/音频/坏图/序列/6 张图片）按时间倒序进入 newOutputs 队列与最近产出列表；序列带首帧、图片带关联来源',
            JSON.stringify({ newNames: (stBatch.newOutputs || []).map(r => r.fileName), recent: (stBatch.recentOutputs || []).map(r => r.fileName), src0: stBatch.newOutputs && stBatch.newOutputs[0] && stBatch.newOutputs[0].sourceLabel, seq: stBatch.newOutputs[3] && { kind: stBatch.newOutputs[3].kind, first: stBatch.newOutputs[3].first } }));
          check(unreadImmediate.count === 10 && unreadImmediate.badgeVisible === true &&
            unreadImmediate.badgeText === '9+' && unreadImmediate.badgeCount === 10 && unreadImmediate.badgePulse === true && unreadImmediate.badgeAnimation === 'qn-unread-pulse' &&
            ballImmediate.dotHidden === false && ballImmediate.dotCount === 10 && ballImmediate.dotText === '9+' && ballImmediate.dotPulse === true && ballImmediate.dotAnimation === 'qn-unread-pulse' &&
            unreadImmediate.title.indexOf('10 条新产出未读') >= 0 && unreadImmediate.ariaLabel.indexOf('10 条新产出未读') >= 0 &&
            projStateNow.exists === true && projStateNow.cls.indexOf('is-ok') >= 0 && projStateNow.title.indexOf('当前激活') >= 0,
            'A1 多条新产出聚合未读：徽标显示 9+（data-count 10）并轻脉冲，球 tooltip/aria 带「10 条新产出未读」；在线/聚焦状态仍在面板工程栏 #qn-proj-state',
            JSON.stringify({ unread: { count: unreadImmediate.count, text: unreadImmediate.badgeText, countAttr: unreadImmediate.badgeCount, pulse: unreadImmediate.badgePulse, anim: unreadImmediate.badgeAnimation }, ball: { text: ballImmediate.dotText, pulse: ballImmediate.dotPulse }, proj: projStateNow }));
          const stripMain0 = await waitStripMain(d => d.visible && d.loaded && d.ready && d.windowVisible && d.item && d.item.fileName === expectedNames[0], 'A2 产出条窗口显示首项', 8000);
          const dom0 = await waitStripDom(d => d.visible && !d.rootHidden && d.item && d.item.fileName === expectedNames[0] && d.thumbLoaded && d.hasThumbImg && d.thumbImgSrcLen > 100, 'A2 产出条首项缩略图加载', 10000);
          const elapsedPulse = Date.now() - pulseAt;
          if (elapsedPulse < 1450) await sleep(1450 - elapsedPulse);
          const unreadAfterPulse = await qjs('window.__qn.unread()');
          check(unreadAfterPulse.badgePulse === false && unreadAfterPulse.badgeAnimation === 'none' && unreadAfterPulse.badgeVisible === true && unreadAfterPulse.badgeText === '9+' && unreadAfterPulse.count === 10,
            'A1 未读徽标轻脉冲 1–2 次后自动结束（is-pulse 移除、保留 9+ 徽标）',
            JSON.stringify({ pulse: unreadAfterPulse.badgePulse, anim: unreadAfterPulse.badgeAnimation, text: unreadAfterPulse.badgeText }));
          const l0 = stripMain0.layout;
          const b0 = stripMain0.windowBounds;
          const waS = l0 && l0.workArea;
          const bp0 = l0 && l0.ballPos;
          let geoOk = false;
          if (l0 && waS && bp0 && l0.card && b0) {
            const expX = Math.min(Math.max(Math.round(bp0.x + 24 + 30 - 216), waS.x + 8), Math.max(waS.x + 8, waS.x + waS.width - 432 - 8));
            const aboveY = bp0.y + 24 - 8 - 64;
            const expPlace = aboveY >= waS.y + 8 ? 'above' : 'below';
            const rawY = expPlace === 'above' ? aboveY : (bp0.y + 24 + 60 + 8);
            const expY = Math.min(Math.max(rawY, waS.y + 8), Math.max(waS.y + 8, waS.y + waS.height - 64 - 8));
            geoOk = l0.card.w === 432 && l0.card.h === 64 && l0.card.x === expX && l0.card.y === expY && l0.placement === expPlace &&
              l0.card.x >= waS.x + 8 && l0.card.x + l0.card.w <= waS.x + waS.width - 8 &&
              l0.card.y >= waS.y + 8 && l0.card.y + l0.card.h <= waS.y + waS.height - 8 &&
              l0.window.x === l0.card.x - 12 && l0.window.y === l0.card.y - 12 && l0.window.width === 456 && l0.window.height === 88 &&
              b0.x === l0.window.x && b0.y === l0.window.y && b0.width === 456 && b0.height === 88;
          }
          check(geoOk && stripMain0.placement === l0.placement && stripMain0.durationMs === 8000 && stripMain0.timerActive === true &&
            stripMain0.queueCount === 9 && stripMain0.queue.length === 9 && stripMain0.queue[0].fileName === expectedNames[1] &&
            stripMain0.item.fileName === expectedNames[0],
            'A2 产出条布局/计时：球正上方（贴顶自动落下）水平居中、夹在工作区，432×64 卡片 + 12px 留边 → 窗口 456×88 与 bounds 一致；8s 自动收起计时启动，队列 9 条',
            JSON.stringify({ card: l0 && l0.card, win: l0 && l0.window, bounds: b0, place: stripMain0.placement, timer: stripMain0.timerActive, dur: stripMain0.durationMs, q: stripMain0.queueCount }));
          const swWin = swin();
          check(!!swWin && !swWin.isDestroyed() && swWin.isVisible() === true && swWin.isFocusable() === false && swWin.isAlwaysOnTop() === true && swWin.isResizable() === false &&
            stripMain0.focusable === false && stripMain0.windowFocused === false && stripMain0.visible === true && stripMain0.windowVisible === true && stripMain0.loaded === true && stripMain0.ready === true,
            'A2 产出条独立窗口：focusable:false / showInactive 不抢焦点、始终置顶、不可缩放，当前可见',
            JSON.stringify({ visible: swWin && swWin.isVisible(), focusable: swWin && swWin.isFocusable && swWin.isFocusable(), onTop: swWin && swWin.isAlwaysOnTop && swWin.isAlwaysOnTop(), resizable: swWin && swWin.isResizable && swWin.isResizable(), dbgFocusable: stripMain0.focusable, winFocused: stripMain0.windowFocused }));
          const srcLabel0 = String(stBatch.newOutputs[0].sourceLabel || '');
          check(dom0.visible === true && dom0.rootHidden === false && dom0.item && dom0.item.fileName === expectedNames[0] && dom0.name === expectedNames[0] && dom0.type === '图片' &&
            dom0.actions.join('|') === '打开文件|打开文件夹|×' && dom0.hasViewProject === false &&
            dom0.openText === '打开文件' && dom0.folderText === '打开文件夹' && dom0.closeText === '×' &&
            dom0.closeAria.indexOf('收起') >= 0 && dom0.closeTitle.indexOf('未读') >= 0 &&
            dom0.cardRect.width === 432 && dom0.cardRect.height === 64 && dom0.thumbRect.width === 64 && dom0.thumbRect.height === 36 &&
            dom0.thumbLoaded === true && dom0.hasThumbImg === true && dom0.thumbImgSrcLen > 100 && /is-loaded/.test(dom0.thumbTypeClass) && /type-image/.test(dom0.thumbTypeClass) &&
            dom0.source.length > 0 && (srcLabel0 ? dom0.source.indexOf(srcLabel0) >= 0 : true) &&
            dom0.viewport.width === 456 && dom0.viewport.height === 88,
            'A2 产出条内容：64×36 缩略图（复用缩略图 IPC/缓存）+ 文件名 + 来源 + 打开文件 / 打开文件夹 / ×（aria 提示未读保留），无「查看工程」，视口 456×88',
            JSON.stringify({ name: dom0.name, type: dom0.type, actions: dom0.actions, thumb: dom0.thumbRect, card: dom0.cardRect, rootHidden: dom0.rootHidden, loaded: dom0.thumbLoaded, cls: dom0.thumbTypeClass, src: dom0.source, srcLabel0, viewport: dom0.viewport, openText: dom0.openText, folderText: dom0.folderText, closeText: dom0.closeText, closeAria: dom0.closeAria, closeTitle: dom0.closeTitle, hasViewProject: dom0.hasViewProject, item: dom0.item }));
          const shownBefore = stripMain0.shownCount;
          const unreadBeforeRefresh = unreadAfterPulse.count ? unreadAfterPulse : unreadImmediate;
          const touchD = new Date();
          fs.utimesSync(img0, touchD, touchD);
          qn.refresh(true);
          await waitQState(s => s.recentOutputs && s.recentOutputs.some(r => r.fileName === expectedNames[0] && r.mtimeMs > rc44Base), 'A1 重复快照 mtime 更新', 5000);
          await sleep(140);
          const stRep = await qstate();
          const stripRep = qn.getStripDebug();
          const unreadRep = await qjs('window.__qn.unread()');
          check(stRep.unreadOutputs.length === 10 && stRep.newOutputs.length === 0 && stRep.recentOutputs.length === 10 &&
            stripRep.visible === true && stripRep.item && stripRep.item.fileName === expectedNames[0] && stripRep.queueCount === 9 && stripRep.shownCount === shownBefore &&
            unreadRep.count === 10 && unreadRep.badgeText === '9+' && unreadRep.badgePulse === false && unreadRep.badgeAnimation === 'none' &&
            unreadRep.ids.join('|') === unreadBeforeRefresh.ids.join('|'),
            'A1/A2 重复快照（同一产出 mtime 变化 / refresh）：不重复记为新增、不重复弹产出条、不重新脉冲未读，未读 ID 集合顺序稳定',
            JSON.stringify({ unread: stRep.unreadOutputs.length, newOut: stRep.newOutputs.length, item: stripRep.item && stripRep.item.fileName, q: stripRep.queueCount, shown: [shownBefore, stripRep.shownCount], pulse: unreadRep.badgePulse }));
          qn.refresh(true);
          await sleep(140);
          const stripRep2 = qn.getStripDebug();
          const unreadRep2 = await qjs('window.__qn.unread()');
          check(stripRep2.shownCount === shownBefore && stripRep2.queueCount === 9 && stripRep2.item && stripRep2.item.fileName === expectedNames[0] &&
            unreadRep2.count === 10 && unreadRep2.badgePulse === false,
            'A1/A2 无变化重复刷新：同一产出只提醒一次（不重复入队、不重复脉冲）',
            JSON.stringify({ shown: stripRep2.shownCount, q: stripRep2.queueCount, count: unreadRep2.count }));

          /* × 收起：只隐藏当前项、不清未读、队列顺序前进 */
          await sjs('document.getElementById("qn-strip-close").click(); true');
          const stripAudio = await waitStripMain(d => d.visible && d.closeCount >= stripMain0.closeCount + 1 && d.item && d.item.fileName === expectedNames[1], 'A2 × 收起首项切到音频项', 5000);
          const domAudio = await waitStripDom(d => d.visible && d.item && d.item.fileName === expectedNames[1] && d.type === '音频', 'A2 音频项渲染', 5000);
          await sleep(100);
          const unreadAudio = await qjs('window.__qn.unread()');
          const lastOpenedAudio = global.__pstQuicknoteLastOpened;
          check(stripAudio.queueCount === 8 && stripAudio.lastDismissReason === 'close' && stripAudio.visible === true && stripAudio.windowVisible === true &&
            unreadAudio.count === 10 && unreadAudio.badgeText === '9+' && unreadAudio.badgeVisible === true && lastOpenedAudio == null,
            'A2 × 只收起当前项/顺序切下一条，不打开文件、不清未读（仍 10 条 / 9+）',
            JSON.stringify({ q: stripAudio.queueCount, reason: stripAudio.lastDismissReason, unread: unreadAudio.count, opened: lastOpenedAudio }));
          check(domAudio.thumbRequested === false && domAudio.hasThumbImg === false && domAudio.thumbLoaded === false && domAudio.thumbFailed === false &&
            domAudio.hasIcon === true && domAudio.iconVisible === true && /type-audio/.test(domAudio.thumbTypeClass) && !/is-loaded/.test(domAudio.thumbTypeClass) &&
            domAudio.actions.join('|') === '打开文件|打开文件夹|×' && domAudio.hasViewProject === false && domAudio.thumbRect.width === 64 && domAudio.thumbRect.height === 36,
            'A2 音频产出不请求缩略图：回退彩色音频类型图标（64×36 盒子），无破图、无「查看工程」',
            JSON.stringify({ req: domAudio.thumbRequested, icon: domAudio.hasIcon, visible: domAudio.iconVisible, cls: domAudio.thumbTypeClass, thumb: domAudio.thumbRect }));
          /* × 坏图 → 失败回退类型图标 */
          await sjs('document.getElementById("qn-strip-close").click(); true');
          const stripBad = await waitStripMain(d => d.visible && d.item && d.item.fileName === expectedNames[2] && d.closeCount >= stripMain0.closeCount + 2, 'A2 × 收起音频切到坏图项', 5000);
          const domBad = await waitStripDom(d => d.item && d.item.fileName === expectedNames[2] && d.thumbFailed === true && d.thumbLoaded === false && d.hasThumbImg === false, 'A2 坏图缩略图失败回退', 9000);
          const unreadBad = await qjs('window.__qn.unread()');
          check(stripBad.queueCount === 7 && domBad.thumbRequested === true && domBad.thumbFailed === true && domBad.hasThumbImg === false && domBad.thumbLoaded === false &&
            domBad.hasIcon === true && domBad.iconVisible === true && /is-failed/.test(domBad.thumbTypeClass) && /type-image/.test(domBad.thumbTypeClass) &&
            domBad.thumbRect.width === 64 && domBad.thumbRect.height === 36 && unreadBad.count === 10 && unreadBad.badgeText === '9+',
            'A2 坏图产出：缩略图失败时移除破图并回退彩色图片类型图标，× 收起不改变未读（仍 10 / 9+）',
            JSON.stringify({ q: stripBad.queueCount, req: domBad.thumbRequested, failed: domBad.thumbFailed, hasImg: domBad.hasThumbImg, icon: domBad.iconVisible, cls: domBad.thumbTypeClass, unread: unreadBad.badgeText }));
          /* × 坏图 → 序列项（首帧缩略图） */
          await sjs('document.getElementById("qn-strip-close").click(); true');
          const stripSeq = await waitStripMain(d => d.visible && d.item && d.item.fileName === expectedNames[3] && d.closeCount >= stripMain0.closeCount + 3, 'A2 × 收起坏图切到序列项', 5000);
          const domSeq = await waitStripDom(d => d.item && d.item.fileName === expectedNames[3] && d.thumbLoaded === true && d.hasThumbImg === true && d.thumbImgSrcLen > 100, 'A2 序列首帧缩略图加载', 10000);
          const stripSeqState = await sjs('(function(){ var st=window.__qnStrip.getState(); return st && st.item ? { kind: st.item.kind, first: st.item.first, prefix: st.item.prefix, typeKey: st.item.typeKey } : null; })()');
          check(stripSeq.queueCount === 6 && stripSeq.item.kind === 'sequence' && !!stripSeqState && stripSeqState.kind === 'sequence' && stripSeqState.first === 'RC44seq_0001.png' && stripSeqState.prefix === 'RC44seq_' &&
            domSeq.type === '序列' && domSeq.thumbLoaded === true && domSeq.hasThumbImg === true && /is-loaded/.test(domSeq.thumbTypeClass) && /type-sequence/.test(domSeq.thumbTypeClass) &&
            domSeq.name === expectedNames[3],
            'A2 序列产出：类型「序列」，缩略图复用缩略图 IPC/缓存按首帧 RC44seq_0001.png 生成并加载',
            JSON.stringify({ q: stripSeq.queueCount, state: stripSeqState, type: domSeq.type, name: domSeq.name, cls: domSeq.thumbTypeClass }));
          /* 序列打开文件：保持首帧行为，清该条未读 */
          global.__pstQuicknoteLastOpened = null;
          await sjs('document.getElementById("qn-strip-open").click(); true');
          let openedSeq = null;
          try { openedSeq = await waitFor(() => { const v = global.__pstQuicknoteLastOpened; return v && v.type === 'output' ? v : null; }, 'A2 产出条打开序列文件', 4000); } catch (e) { openedSeq = null; }
          const stripAfterSeq = await waitStripMain(d => d.visible && d.item && d.item.fileName === expectedNames[4] && d.queueCount === 5, 'A2 序列打开后清除并切到下一条', 6000);
          const domExtra4 = await waitStripDom(d => d.item && d.item.fileName === expectedNames[4] && d.thumbLoaded === true, 'A2 extra04 缩略图加载', 9000);
          const unreadAfterSeq = await qjs('window.__qn.unread()');
          check(!!openedSeq && path.resolve(openedSeq.path) === path.resolve(seqFirst) && path.resolve(openedSeq.fullPath) === path.resolve(seqDir) && openedSeq.kind === 'sequence' && path.resolve(openedSeq.projectPath) === path.resolve(projA) &&
            stripAfterSeq.openCount === stripMain0.openCount + 1 && stripAfterSeq.openFolderCount === stripMain0.openFolderCount && stripAfterSeq.lastOpenResult && stripAfterSeq.lastOpenResult.ok === true && stripAfterSeq.lastOpenResult.action === 'file' &&
            unreadAfterSeq.count === 9 && unreadAfterSeq.badgeText === '9' && unreadAfterSeq.badgeCount === 9 && unreadAfterSeq.badgeVisible === true && unreadAfterSeq.badgePulse === false &&
            domExtra4.type === '图片' && domExtra4.thumbLoaded === true,
            'A2 产出条「打开文件」：序列保持现有行为打开首帧，成功后只清该条未读（10→9，徽标 9），队列前进到下一条',
            JSON.stringify({ opened: openedSeq && { path: openedSeq.path, full: openedSeq.fullPath, kind: openedSeq.kind }, q: stripAfterSeq.queueCount, open: stripAfterSeq.openCount, unread: { count: unreadAfterSeq.count, text: unreadAfterSeq.badgeText } }));
          /* 图片打开文件 */
          global.__pstQuicknoteLastOpened = null;
          await sjs('document.getElementById("qn-strip-open").click(); true');
          let opened4 = null;
          try { opened4 = await waitFor(() => { const v = global.__pstQuicknoteLastOpened; return v && v.type === 'output' ? v : null; }, 'A2 extra04 打开文件', 4000); } catch (e) { opened4 = null; }
          const stripAfter4 = await waitStripMain(d => d.visible && d.item && d.item.fileName === expectedNames[5] && d.queueCount === 4, 'A2 extra04 打开后清未读前进', 6000);
          const unreadAfter4 = await qjs('window.__qn.unread()');
          check(!!opened4 && path.resolve(opened4.path) === path.resolve(extras[0]) && stripAfter4.openCount === stripMain0.openCount + 2 &&
            unreadAfter4.count === 8 && unreadAfter4.badgeText === '8' && unreadAfter4.badgeCount === 8,
            'A2 产出条「打开文件」：图片产出打开原文件并只清该条未读（9→8，徽标 8），剩余 4 条排队',
            JSON.stringify({ opened: opened4 && opened4.path, open: stripAfter4.openCount, unread: unreadAfter4.badgeText, q: stripAfter4.queueCount }));
          /* 图片打开文件夹 */
          const domExtra5 = await waitStripDom(d => d.item && d.item.fileName === expectedNames[5] && d.thumbLoaded === true, 'A2 extra05 缩略图加载', 9000);
          global.__pstQuicknoteLastOpened = null;
          await sjs('document.getElementById("qn-strip-folder").click(); true');
          let openedFolder5 = null;
          try { openedFolder5 = await waitFor(() => { const v = global.__pstQuicknoteLastOpened; return v && v.type === 'outputFolder' ? v : null; }, 'A2 extra05 打开文件夹', 4000); } catch (e) { openedFolder5 = null; }
          const stripAfter5 = await waitStripMain(d => d.visible && d.item && d.item.fileName === expectedNames[6] && d.queueCount === 3, 'A2 extra05 打开文件夹后清未读前进', 6000);
          const unreadAfter5 = await qjs('window.__qn.unread()');
          check(!!openedFolder5 && path.resolve(openedFolder5.path) === path.resolve(rc44Dir) && path.resolve(openedFolder5.fullPath) === path.resolve(extras[1]) && path.resolve(openedFolder5.selectedPath) === path.resolve(extras[1]) &&
            openedFolder5.via === 'showItemInFolder' && path.resolve(openedFolder5.projectPath) === path.resolve(projA) &&
            stripAfter5.openFolderCount === stripMain0.openFolderCount + 1 && stripAfter5.openCount === stripMain0.openCount + 3 &&
            unreadAfter5.count === 7 && unreadAfter5.badgeText === '7' && unreadAfter5.badgeCount === 7 && domExtra5.type === '图片',
            'A2 产出条「打开文件夹」：showItemInFolder 定位并选中产出文件，只清该条未读（8→7，徽标 7），剩余 3 条排队',
            JSON.stringify({ opened: openedFolder5 && { path: openedFolder5.path, full: openedFolder5.fullPath, selected: openedFolder5.selectedPath, via: openedFolder5.via, projectPath: openedFolder5.projectPath }, counts: { open: stripAfter5.openCount, folder: stripAfter5.openFolderCount, baseOpen: stripMain0.openCount, baseFolder: stripMain0.openFolderCount }, unread: unreadAfter5.badgeText, badgeCount: unreadAfter5.badgeCount, dom: domExtra5 && { name: domExtra5.name, type: domExtra5.type, loaded: domExtra5.thumbLoaded } }));

          /* 悬停暂停 / 拖动跟随 / 移出恢复 / 到期自动收起 */
          await waitStripDom(d => d.item && d.item.fileName === expectedNames[6] && d.thumbLoaded === true, 'A2 extra06 缩略图加载', 9000);
          const autoHideBefore = qn.getStripDebug().autoHideCount;
          const hoverPauseBefore = qn.getStripDebug().hoverPauseCount;
          await sleep(1100);
          const d6a = qn.getStripDebug();
          check(d6a.visible === true && d6a.timerActive === true && d6a.durationMs === 8000 && d6a.remainingMs > 0 && d6a.remainingMs < 7800 && d6a.item && d6a.item.fileName === expectedNames[6],
            'A2 产出条 8s 自动收起计时进行中（约 1s 后剩余时间递减）', JSON.stringify({ rem: d6a.remainingMs, timer: d6a.timerActive, dur: d6a.durationMs }));
          await sjs('document.getElementById("qn-strip-card").dispatchEvent(new MouseEvent("mouseenter", { bubbles: false })); true');
          const hovered = await waitStripMain(d => d.hoverPaused === true && d.timerActive === false && d.hoverPauseCount === hoverPauseBefore + 1, 'A2 产出条悬停暂停计时', 3000);
          const domHover = await waitStripDom(d => d.paused === true && d.localHover === true, 'A2 产出条悬停渲染状态', 3000);
          const pausedRemaining = hovered.remainingMs;
          const unreadDuringHover = await qjs('window.__qn.unread()');
          check(hovered.visible === true && hovered.windowVisible === true && pausedRemaining > 1000 && pausedRemaining < 8000 && domHover.paused === true &&
            unreadDuringHover.count === 7 && unreadDuringHover.badgeText === '7',
            'A2 鼠标悬停产出条：暂停自动收起并保存剩余时间，当前项与未读不变',
            JSON.stringify({ pausedRemaining, hover: { paused: hovered.hoverPaused, timer: hovered.timerActive, localHover: domHover.localHover } }));
          const pBeforeDrag = qn.getDebugState().ballPos;
          const waDrag = hovered.layout.workArea;
          const txDrag = Math.min(Math.max(pBeforeDrag.x - 90, waDrag.x + 16), waDrag.x + waDrag.width - 108 - 16);
          const tyDrag = Math.min(Math.max(pBeforeDrag.y + 40, waDrag.y + 16), waDrag.y + waDrag.height - 108 - 16);
          if (txDrag !== pBeforeDrag.x || tyDrag !== pBeforeDrag.y) await syntheticDrag(txDrag - pBeforeDrag.x, tyDrag - pBeforeDrag.y);
          let afterDrag = null;
          try {
            afterDrag = await waitFor(() => {
              const d = qn.getDebugState();
              const sd = qn.getStripDebug();
              return d.ballPos && d.ballPos.x === txDrag && d.ballPos.y === tyDrag && sd.layout && sd.layout.ballPos && sd.layout.ballPos.x === txDrag && sd.layout.ballPos.y === tyDrag && sd.windowBounds && sd.windowBounds.x === sd.layout.window.x && sd.windowBounds.y === sd.layout.window.y ? sd : false;
            }, 'A2 拖动悬浮球时产出条跟随重定位', 4000);
          } catch (e) { afterDrag = null; }
          const domAfterDrag = await stripDom().catch(() => null);
          check(!!afterDrag && afterDrag.visible === true && afterDrag.item && afterDrag.item.fileName === expectedNames[6] && afterDrag.hoverPaused === true && afterDrag.timerActive === false &&
            afterDrag.windowBounds.x === afterDrag.layout.window.x && afterDrag.windowBounds.y === afterDrag.layout.window.y &&
            afterDrag.layout.card.x >= afterDrag.layout.workArea.x + 8 && afterDrag.layout.card.x + afterDrag.layout.card.w <= afterDrag.layout.workArea.x + afterDrag.layout.workArea.width - 8 &&
            afterDrag.layout.card.y >= afterDrag.layout.workArea.y + 8 && afterDrag.layout.card.y + afterDrag.layout.card.h <= afterDrag.layout.workArea.y + afterDrag.layout.workArea.height - 8 &&
            !!domAfterDrag && domAfterDrag.visible === true && domAfterDrag.item && domAfterDrag.item.fileName === expectedNames[6] && domAfterDrag.paused === true,
            'A2 拖动悬浮球时产出条随球重定位并保持在工作区内，当前项与悬停暂停状态保持',
            JSON.stringify({ before: pBeforeDrag, after: txDrag + ',' + tyDrag, drag: afterDrag && { card: afterDrag.layout.card, win: afterDrag.windowBounds, paused: afterDrag.hoverPaused, item: afterDrag.item && afterDrag.item.fileName } }));
          await sleep(Math.max(1000, pausedRemaining + 900));
          const dHeld = qn.getStripDebug();
          const domHeld = await stripDom().catch(() => null);
          const unreadHeld = await qjs('window.__qn.unread()');
          check(dHeld.visible === true && dHeld.windowVisible === true && dHeld.hoverPaused === true && dHeld.timerActive === false && dHeld.autoHideCount === autoHideBefore &&
            dHeld.item && dHeld.item.fileName === expectedNames[6] && Math.abs(dHeld.remainingMs - pausedRemaining) <= 2 &&
            !!domHeld && domHeld.visible === true && domHeld.paused === true && unreadHeld.count === 7 && unreadHeld.badgeText === '7',
            'A2 悬停期间超过原 8s 截止仍不自动收起：剩余时间保持不变，当前项与未读保留',
            JSON.stringify({ held: dHeld.remainingMs, pausedRemaining, autoHide: dHeld.autoHideCount, beforeAuto: autoHideBefore, visible: dHeld.visible, paused: dHeld.hoverPaused }));
          await sjs('document.getElementById("qn-strip-card").dispatchEvent(new MouseEvent("mouseleave", { bubbles: false })); true');
          const resumed = await waitStripMain(d => d.hoverPaused === false && d.timerActive === true, 'A2 移出产出条恢复计时', 3000);
          const domResumed = await waitStripDom(d => d.paused === false && d.localHover === false, 'A2 移出产出条渲染状态', 3000);
          check(resumed.remainingMs > 0 && resumed.remainingMs <= pausedRemaining + 30 && resumed.remainingMs < 7800 &&
            resumed.visible === true && resumed.item && resumed.item.fileName === expectedNames[6] && domResumed.paused === false,
            'A2 移出产出条：按暂停前剩余时间继续计时（不重置为完整 8s）',
            JSON.stringify({ pausedRemaining, resumedRemaining: resumed.remainingMs, paused: domResumed.paused }));
          const resumeAt = Date.now();
          let nextAfterAuto = null;
          try {
            nextAfterAuto = await waitStripMain(d => d.autoHideCount === autoHideBefore + 1 && d.item && d.item.fileName === expectedNames[7] && d.visible === true, 'A2 恢复计时到期自动收起并顺序显示下一条', pausedRemaining + 5000);
          } catch (e) { nextAfterAuto = null; }
          const autoElapsed = Date.now() - resumeAt;
          const domNextAuto = nextAfterAuto ? await waitStripDom(d => d.visible === true && d.item && d.item.fileName === expectedNames[7], 'A2 自动收起后下一条渲染', 4000).catch(() => null) : null;
          const unreadAfterAuto = await qjs('window.__qn.unread()');
          check(!!nextAfterAuto && nextAfterAuto.lastDismissReason === 'auto' && nextAfterAuto.queueCount === 2 && nextAfterAuto.windowVisible === true &&
            nextAfterAuto.layout.placement && nextAfterAuto.windowBounds.x === nextAfterAuto.layout.window.x && nextAfterAuto.windowBounds.y === nextAfterAuto.layout.window.y &&
            autoElapsed >= Math.max(0, pausedRemaining - 450) && autoElapsed <= pausedRemaining + 1300 &&
            !!domNextAuto && domNextAuto.visible === true && domNextAuto.item && domNextAuto.item.fileName === expectedNames[7] &&
            unreadAfterAuto.count === 7 && unreadAfterAuto.badgeText === '7' && unreadAfterAuto.badgeVisible === true,
            'A2 恢复计时到期自动收起当前项（lastDismissReason=auto）并按队列顺序显示下一条；自动收起不清未读（仍 7 条 / 7）',
            JSON.stringify({ item: nextAfterAuto && nextAfterAuto.item && nextAfterAuto.item.fileName, q: nextAfterAuto && nextAfterAuto.queueCount, reason: nextAfterAuto && nextAfterAuto.lastDismissReason, elapsed: autoElapsed, pausedRemaining, unread: unreadAfterAuto.badgeText }));
          /* 打开面板「最近产出」页签：查看后清除未读并收起产出条（之前 × / 自动收起未清的未读在这里清掉） */
          await ensurePanelOpen();
          await waitTransition('A2 查看最近产出前打开面板');
          await switchTabReal('outputs');
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 0, 'A2 查看最近产出页签清未读', 6000);
          await waitFor(() => { const d = qn.getDebugState(); return d.unread.count === 0 && d.strip.visible === false && d.strip.windowVisible === false && d.strip.item === null && d.strip.queueCount === 0; }, 'A2 清未读后产出条收起清空', 4000).catch(() => {});
          await sleep(180);
          const dbgCleared = qn.getDebugState();
          const unreadCleared = await qjs('window.__qn.unread()');
          const ballCleared = await qjs('window.__qn.ball()');
          const domStripCleared = await waitStripDom(d => d.visible === false && d.rootHidden === true, 'A2 清未读后产出条渲染隐藏', 4000).catch(() => null);
          const rowsCleared = await qjs('window.__qn.outputRows()');
          const rowKeysCleared = (await qstate()).recentOutputs.map(r => r.fileName);
          check(dbgCleared.unread.count === 0 && dbgCleared.strip.visible === false && dbgCleared.strip.windowVisible === false && dbgCleared.strip.item === null && dbgCleared.strip.queueCount === 0 &&
            unreadCleared.count === 0 && unreadCleared.badgeHidden === true && unreadCleared.badgeText === '' && unreadCleared.badgeVisible === false && unreadCleared.badgePulse === false &&
            ballCleared.dotHidden === true && ballCleared.dotVisible === false && ballCleared.dotText === '' && ballCleared.title.indexOf('新产出未读') < 0 &&
            !!domStripCleared && domStripCleared.visible === false && domStripCleared.rootHidden === true &&
            rowsCleared.length === 10 && rowKeysCleared.length === 10 && JSON.stringify(rowKeysCleared) === batchOrder,
            'A1/A2 打开面板并查看「最近产出」页签：10 条未读全部清除（含此前 × / 自动收起保留的），徽标隐藏、tooltip 去掉未读、当前/排队产出条全部收起',
            JSON.stringify({ dbg: { unread: dbgCleared.unread.count, strip: dbgCleared.strip.visible, win: dbgCleared.strip.windowVisible, q: dbgCleared.strip.queueCount }, badge: { hidden: unreadCleared.badgeHidden, text: unreadCleared.badgeText, visible: unreadCleared.badgeVisible }, rows: rowsCleared.length, names: rowKeysCleared }));

          /* ---- 5) A4 最近产出滚动保留 / 详情页签返回 / 刷新不跳页 ---- */
          const outScrollInfo = await qjs('(function(){ var s=document.getElementById("qn-outputs-scroll"); if(!s) return {ok:false}; var max=Math.max(0,s.scrollHeight-s.clientHeight); var set=Math.min(120, max); s.scrollTop=set; return {ok:true, max:max, set:s.scrollTop}; })()');
          await qn.refresh(true);
          await sleep(180);
          const trOutScroll = await qjs('window.__qn.transition()');
          check(outScrollInfo.ok === true && outScrollInfo.max > 0 && outScrollInfo.set > 0 && trOutScroll.outputsScroll === outScrollInfo.set,
            'A4 最近产出列表滚动位置在状态刷新重绘后保留（不丢滚动/不跳回顶部）',
            JSON.stringify({ info: outScrollInfo, after: trOutScroll.outputsScroll }));
          await qjs('window.__qn.openDetail(' + JSON.stringify(winRel(A_MAIN_REL)) + ', "open"); true');
          await sleep(100);
          const detOut = await qjs('(function(){ return { tabs: window.__qn.tabs(), detail: window.__qn.detail(), tr: window.__qn.transition() }; })()');
          await qn.refresh(true);
          await sleep(180);
          const detOutAfter = await qjs('(function(){ return { tabs: window.__qn.tabs(), detail: window.__qn.detail(), tr: window.__qn.transition() }; })()');
          check(detOut.detail.open === true && detOut.detail.prevTab === 'outputs' && detOut.tabs.detailPrevTab === 'outputs' && detOut.tabs.active === 'open' &&
            detOutAfter.detail.open === true && detOutAfter.detail.relPath === detOut.detail.relPath && detOutAfter.detail.prevTab === 'outputs' && detOutAfter.tabs.active === 'open',
            'A4 从「最近产出」页签进入工程详情：记录 detailPrevTab=outputs，详情内状态刷新不退出/不跳页、列表滚动保留',
            JSON.stringify({ before: { detail: detOut.detail.open, rel: detOut.detail.relPath, prev: detOut.detail.prevTab, active: detOut.tabs.active }, after: { detail: detOutAfter.detail.open, rel: detOutAfter.detail.relPath, prev: detOutAfter.detail.prevTab, active: detOutAfter.tabs.active, scroll: detOutAfter.tr.outputsScroll }, set: outScrollInfo.set }));
          await qjs('document.getElementById("qn-detail-back").click(); true');
          await sleep(160);
          const backOut = await qjs('(function(){ return { tabs: window.__qn.tabs(), detail: window.__qn.detail(), tr: window.__qn.transition() }; })()');
          check(backOut.detail.open === false && backOut.tabs.active === 'outputs' && backOut.tabs.detailPrevTab === 'outputs' && backOut.tr.outputsScroll === outScrollInfo.set,
            'A4 关闭详情回到进入前的「最近产出」页签（不固定跳回速记/快捷打开），滚动位置保留',
            JSON.stringify({ detailOpen: backOut.detail.open, active: backOut.tabs.active, prev: backOut.tabs.detailPrevTab, scroll: backOut.tr.outputsScroll }));
          await switchTabReal('open');
          await sleep(120);
          const openScrollInfo = await qjs('(function(){ var s=document.getElementById("qn-open-scroll"); if(!s) return {ok:false}; var max=Math.max(0,s.scrollHeight-s.clientHeight); var set=Math.min(90, max); s.scrollTop=set; return {ok:true, max:max, set:s.scrollTop}; })()');
          await qjs('window.__qn.openDetail(' + JSON.stringify(winRel(A_ALT_REL)) + ', "open"); true');
          await sleep(100);
          const detOpen = await qjs('(function(){ return { tabs: window.__qn.tabs(), detail: window.__qn.detail() }; })()');
          await qn.refresh(true);
          await sleep(180);
          const detOpenAfter = await qjs('window.__qn.detail()');
          await qjs('document.getElementById("qn-detail-back").click(); true');
          await sleep(160);
          const backOpen = await qjs('(function(){ return { tabs: window.__qn.tabs(), detail: window.__qn.detail(), tr: window.__qn.transition() }; })()');
          check(openScrollInfo.ok === true && openScrollInfo.max > 0 && openScrollInfo.set > 0 &&
            detOpen.detail.open === true && detOpen.detail.prevTab === 'open' && detOpen.tabs.detailPrevTab === 'open' &&
            detOpenAfter.open === true && detOpenAfter.relPath === detOpen.detail.relPath &&
            backOpen.detail.open === false && backOpen.tabs.active === 'open' && backOpen.tr.openScroll === openScrollInfo.set,
            'A4 从「快捷打开」进入详情/刷新/返回：回到快捷打开页签并保留列表滚动位置（detailPrevTab 生效，不再固定跳页）',
            JSON.stringify({ scroll: openScrollInfo, prev: detOpen.detail.prevTab, activeBack: backOpen.tabs.active, restored: backOpen.tr.openScroll }));
          await switchTabReal('note');
          await sleep(120);
          await qjs('window.__qn.openDetail(' + JSON.stringify(winRel(A_C4D_REL)) + ', "note"); true');
          await sleep(100);
          const detNote = await qjs('(function(){ return { tabs: window.__qn.tabs(), detail: window.__qn.detail() }; })()');
          await qjs('document.getElementById("qn-detail-back").click(); true');
          await sleep(160);
          const backNote = await qjs('(function(){ return { tabs: window.__qn.tabs(), detail: window.__qn.detail(), noteHidden: document.getElementById("qn-tab-panel-note").hidden, panelHidden: document.getElementById("qn-panel").hidden }; })()');
          check(detNote.detail.open === true && detNote.detail.prevTab === 'note' && detNote.tabs.active === 'note' &&
            backNote.detail.open === false && backNote.tabs.active === 'note' && backNote.noteHidden === false && backNote.panelHidden === false,
            'A4 从「速记」页进入详情再返回：回到速记页签且面板保持展开（不固定跳回快捷打开）',
            JSON.stringify({ prev: detNote.detail.prevTab, active: backNote.tabs.active, noteHidden: backNote.noteHidden }));

          /* ---- 6) A2 面板已展开时新产出：产出条避开面板、不抢焦点、打开清未读 ---- */
          await switchTabReal('note');
          await sleep(120);
          const focusBefore = await qjs('(function(){ var t=document.getElementById("qn-note-input"); t.focus(); var a=document.activeElement; return { activeId: a ? a.id : "", exists: !!t }; })()');
          const ballFocusedBefore = ballWindow().isFocused();
          const dbgPanelBefore = qn.getDebugState();
          const trPanelBefore = await qjs('window.__qn.transition()');
          const shownBeforePanel = qn.getStripDebug().shownCount;
          const panelNew = path.join(rc44Dir, 'RC44_panel_new.png');
          writeTestPng(panelNew, 320, 180, [70, 100, 200]);
          const pNewDate = new Date();
          fs.utimesSync(panelNew, pNewDate, pNewDate);
          ledgerWrite([{ v: 1, id: 'rc44-panel-new', at: pNewDate.getTime(), type: 'output', host: 'c4d', action: 'manual', state: 'confirmed', namingMode: 'standard', source: srcC4d,
            produced: { kind: 'file', relPath: rc44OutRel + '/RC44_panel_new.png', ext: 'png', size: fs.statSync(panelNew).size, mtimeMs: pNewDate.getTime() }, status: '', note: '', linkedBy: 'manual' }], 'append');
          await waitQState(s => s.panelOpen === true && s.unreadOutputs && s.unreadOutputs.length === 1 && s.newOutputs && s.newOutputs.length === 1 && s.newOutputs[0].fileName === 'RC44_panel_new.png', 'A2 面板展开时新产出入库', 6000);
          const stripPanel = await waitStripMain(d => d.visible && d.loaded && d.item && d.item.fileName === 'RC44_panel_new.png', 'A2 面板展开时产出条出现', 7000);
          const domPanel = await waitStripDom(d => d.visible === true && d.item && d.item.fileName === 'RC44_panel_new.png' && d.thumbLoaded === true, 'A2 面板展开时产出条渲染与缩略图', 9000);
          const focusAfter = await qjs('(function(){ var a=document.activeElement; return { activeId: a ? a.id : "", panelHidden: document.getElementById("qn-panel").hidden }; })()');
          const ballFocusedAfter = ballWindow().isFocused();
          const dbgPanelAfter = qn.getDebugState();
          const trPanelAfter = await qjs('window.__qn.transition()');
          const lpP = stripPanel.layout;
          const prP = lpP && lpP.panelRect;
          let cardPanelOverlap = -1;
          if (lpP && lpP.card && prP) {
            const ox = Math.max(0, Math.min(lpP.card.x + lpP.card.w, prP.x + prP.w) - Math.max(lpP.card.x, prP.x));
            const oy = Math.max(0, Math.min(lpP.card.y + lpP.card.h, prP.y + prP.h) - Math.max(lpP.card.y, prP.y));
            cardPanelOverlap = ox * oy;
          }
          const placedOk = lpP && prP && lpP.overlapPanel === false && cardPanelOverlap === 0 &&
            ['left-of-panel', 'right-of-panel', 'above-panel', 'below-panel', 'above', 'below'].indexOf(lpP.placement) >= 0 &&
            lpP.card.x >= lpP.workArea.x + 8 && lpP.card.x + lpP.card.w <= lpP.workArea.x + lpP.workArea.width - 8 &&
            lpP.card.y >= lpP.workArea.y + 8 && lpP.card.y + lpP.card.h <= lpP.workArea.y + lpP.workArea.height - 8 &&
            stripPanel.windowBounds.x === lpP.window.x && stripPanel.windowBounds.y === lpP.window.y && stripPanel.windowBounds.width === 456 && stripPanel.windowBounds.height === 88;
          const wcA2Before = winTitleCounts(dbgPanelBefore);
          const wcA2After = winTitleCounts(dbgPanelAfter);
          /* RC46：球 / 面板窗口各只 1 个（单实例），产出条窗口随新产出按需创建且最多 1 个；总数只允许因产出条窗口新增而 +1（白底探针窗口不计入标题统计） */
          const a2WinOk = wcA2Before.ball === 1 && wcA2Before.panel === 1 && wcA2After.ball === 1 && wcA2After.panel === 1 &&
            wcA2After.strip === (dbgPanelAfter.strip && dbgPanelAfter.strip.exists ? 1 : 0) &&
            wcA2After.total === wcA2Before.total + (wcA2After.strip - wcA2Before.strip);
          check(stripPanel.visible === true && stripPanel.windowVisible === true && stripPanel.windowFocused === false && stripPanel.focusable === false &&
            focusBefore.exists === true && focusBefore.activeId === 'qn-note-input' && focusAfter.activeId === 'qn-note-input' && focusAfter.panelHidden === false &&
            ballFocusedAfter === ballFocusedBefore &&
            stripPanel.queueCount === 0 && stripPanel.shownCount >= shownBeforePanel + 1 && placedOk &&
            boundsEq(dbgPanelAfter.windowBounds, dbgPanelBefore.windowBounds) && boundsEq(dbgPanelAfter.panelWindowBounds, dbgPanelBefore.panelWindowBounds) &&
            dbgPanelAfter.panelWindowVisible === true && dbgPanelBefore.panelWindowVisible === true && a2WinOk &&
            panelLocalEq(dbgPanelAfter.layout && dbgPanelAfter.layout.panel, dbgPanelBefore.layout && dbgPanelBefore.layout.panel) &&
            trPanelAfter.switching === false && trPanelBefore.ballRect && trPanelAfter.ballRect && trPanelAfter.ballRect.x === trPanelBefore.ballRect.x && trPanelAfter.ballRect.y === trPanelBefore.ballRect.y &&
            dbgPanelAfter.panelOpen === true,
            'A2 面板已展开时新产出：产出条以非聚焦窗口出现且避开面板可见区不重叠，面板保持展开、文本框焦点与球窗 bounds/球矩形不变',
            JSON.stringify({ focus: { before: focusBefore.activeId, after: focusAfter.activeId }, ballFocused: [ballFocusedBefore, ballFocusedAfter], panelHidden: focusAfter.panelHidden, place: lpP && lpP.placement, overlap: lpP && lpP.overlapPanel, cardOverlap: cardPanelOverlap, card: lpP && lpP.card, panelRect: prP, winBounds: stripPanel.windowBounds, beforeBounds: dbgPanelBefore.windowBounds, afterBounds: dbgPanelAfter.windowBounds, winTitles: { before: wcA2Before, after: wcA2After }, stripExists: !!(dbgPanelAfter.strip && dbgPanelAfter.strip.exists) }));
          global.__pstQuicknoteLastOpened = null;
          await sjs('document.getElementById("qn-strip-open").click(); true');
          let openedPanelNew = null;
          try { openedPanelNew = await waitFor(() => { const v = global.__pstQuicknoteLastOpened; return v && v.type === 'output' ? v : null; }, 'A2 面板展开时产出条打开文件', 4000); } catch (e) { openedPanelNew = null; }
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 0, 'A2 面板展开时打开产出清未读', 5000);
          await waitFor(() => { const d = qn.getDebugState(); return d.strip.visible === false && d.strip.windowVisible === false && d.unread.count === 0; }, 'A2 面板展开时打开产出后产出条收起', 4000).catch(() => {});
          await sleep(140);
          const unreadPanelCleared = await qjs('window.__qn.unread()');
          const focusAfterOpen = await qjs('(function(){ var a=document.activeElement; return { activeId: a ? a.id : "", panelHidden: document.getElementById("qn-panel").hidden }; })()');
          const ballFocusedAfterOpen = ballWindow().isFocused();
          const dbgPanelAfterOpen = qn.getDebugState();
          const domPanelFinal = await waitStripDom(d => d.visible === false && d.rootHidden === true, 'A2 面板展开时产出条打开后隐藏', 4000).catch(() => null);
          check(!!openedPanelNew && path.resolve(openedPanelNew.path) === path.resolve(panelNew) &&
            unreadPanelCleared.count === 0 && unreadPanelCleared.badgeHidden === true && unreadPanelCleared.badgeText === '' && unreadPanelCleared.badgeVisible === false &&
            focusAfterOpen.activeId === 'qn-note-input' && focusAfterOpen.panelHidden === false && ballFocusedAfterOpen === ballFocusedBefore &&
            dbgPanelAfterOpen.panelOpen === true && boundsEq(dbgPanelAfterOpen.windowBounds, dbgPanelBefore.windowBounds) &&
            boundsEq(dbgPanelAfterOpen.panelWindowBounds, dbgPanelBefore.panelWindowBounds) && dbgPanelAfterOpen.panelWindowVisible === true &&
            !!domPanelFinal && domPanelFinal.visible === false && domPanelFinal.rootHidden === true &&
            domPanel.source.indexOf('产品镜头') >= 0 && domPanel.actions.join('|') === '打开文件|打开文件夹|×' && domPanel.hasViewProject === false,
            'A2 面板展开时点产出条「打开文件」：清未读、隐藏徽标与产出条，面板仍展开、焦点/球窗 bounds 不变；来源显示关联工程',
            JSON.stringify({ opened: openedPanelNew && openedPanelNew.path, unread: unreadPanelCleared.count, focus: focusAfterOpen.activeId, panelHidden: focusAfterOpen.panelHidden, bounds: [dbgPanelBefore.windowBounds, dbgPanelAfterOpen.windowBounds], source: domPanel.source }));

          /* ---- 7) A4/A1/A2 减少动效：面板切换无淡入动画、徽标不脉冲、产出条无进入动画 ---- */
          await ensurePanelClosed();
          await waitTransition('A4 进入减少动效测试前关闭面板');
          await mjs('window.api.setUiSettings({motion:"reduced"})');
          await sleep(220);
          try { await waitQState(s => s.appearance && s.appearance.motion === 'reduced', 'A4 减少动效状态同步', 2500); }
          catch (e) { qn.refresh(true); await waitQState(s => s.appearance && s.appearance.motion === 'reduced', 'A4 减少动效状态同步（refresh）', 2500); }
          const closedRed = await originInfo();
          await ensurePanelOpen();
          await waitTransition('A4 减少动效打开面板');
          const openRed = await originInfo();
          const trRedOpen = await qjs('window.__qn.transition()');
          check(openRed.dbg.panelOpen === true && openRed.layout.mode === 'open' && openRed.screenX === openRed.anchorX && openRed.screenY === openRed.anchorY &&
            openRed.screenX === closedRed.screenX && openRed.screenY === closedRed.screenY &&
            boundsEq(openRed.bounds, closedRed.bounds) && boundsEq(openRed.bounds, openRed.layout.ballWindow) && openRed.bounds.width === 108 && openRed.bounds.height === 108 &&
            openRed.panelVisible === true && rectNear(openRed.panelBounds, openRed.layout.panelWindow, 1) &&
            !!openRed.panelLocal && openRed.panelLocal.x === 38 && openRed.panelLocal.y === 24 && openRed.panelLocal.width === 360 &&
            openRed.panelScreenX === openRed.wantPanelVisualX && openRed.panelScreenY === openRed.wantPanelVisualY &&
            trRedOpen.reducedMotion === true && trRedOpen.switching === false && trRedOpen.panelHidden === false && trRedOpen.panelEnter === false && trRedOpen.panelAnimation === 'none' &&
            trRedOpen.ballReducedMotion === true && trRedOpen.ballOpacity === '1' && trRedOpen.ballVisibility === 'visible' &&
            trRedOpen.ballAnimation === 'none' && trRedOpen.ballWrapAnimation === 'none' && trRedOpen.ballWrapEnter === false,
            'A4 RC46 减少动效：打开面板不加淡入/缩放动画（panelEnter=false / animation none），球窗口保持原位不动、面板窗口按布局显示，球 opacity=1/visible/无动画',
            JSON.stringify({ origin: [openRed.screenX, openRed.screenY], closed: [closedRed.screenX, closedRed.screenY], reduced: trRedOpen.reducedMotion, ballReduced: trRedOpen.ballReducedMotion, enter: trRedOpen.panelEnter, anim: trRedOpen.panelAnimation, ball: { opacity: trRedOpen.ballOpacity, vis: trRedOpen.ballVisibility, anim: trRedOpen.ballAnimation, wrapAnim: trRedOpen.ballWrapAnimation }, ballWin: openRed.bounds, layoutBallWin: openRed.layout.ballWindow, panelWin: openRed.panelBounds, layoutPanelWin: openRed.layout.panelWindow }));
          await ensurePanelClosed();
          await waitTransition('A4 减少动效关闭面板');
          const closedRed2 = await originInfo();
          const trRedClose = await qjs('window.__qn.transition()');
          check(closedRed2.dbg.panelOpen === false && closedRed2.bounds.width === 108 && closedRed2.bounds.height === 108 && closedRed2.bounds.x === closedRed2.anchorX && closedRed2.bounds.y === closedRed2.anchorY &&
            boundsEq(closedRed2.bounds, closedRed.bounds) &&
            closedRed2.screenX === closedRed.screenX && closedRed2.screenY === closedRed.screenY &&
            closedRed2.panelVisible === false && closedRed2.panelShownOpen === false && closedRed2.panelLocal === null && closedRed2.layout.panelWindow === null &&
            trRedClose.reducedMotion === true && trRedClose.switching === false && trRedClose.panelHidden === true &&
            trRedClose.ballOpacity === '1' && trRedClose.ballVisibility === 'visible' && trRedClose.ballAnimation === 'none' && trRedClose.ballWrapEnter === false,
            'A4 RC46 减少动效：关闭面板后球窗口保持原 108×108 不动，球屏幕原点不变、无切换残影，面板窗口隐藏',
            JSON.stringify({ b: closedRed2.bounds, origin: [closedRed2.screenX, closedRed2.screenY], reduced: trRedClose.reducedMotion, ball: { opacity: trRedClose.ballOpacity, vis: trRedClose.ballVisibility, anim: trRedClose.ballAnimation } }));
          const reducedFile = path.join(rc44Dir, 'RC44_reduced.png');
          writeTestPng(reducedFile, 280, 140, [200, 90, 120]);
          const rDate = new Date();
          fs.utimesSync(reducedFile, rDate, rDate);
          ledgerWrite([{ v: 1, id: 'rc44-reduced-file', at: rDate.getTime(), type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', namingMode: 'standard', source: null,
            produced: { kind: 'file', relPath: rc44OutRel + '/RC44_reduced.png', ext: 'png', size: fs.statSync(reducedFile).size, mtimeMs: rDate.getTime() }, status: '', note: '', linkedBy: 'manual' }], 'append');
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 1 && s.newOutputs && s.newOutputs.length === 1 && s.newOutputs[0].fileName === 'RC44_reduced.png', 'A1/A2 减少动效新产出入库', 6000);
          const unreadRed = await qjs('window.__qn.unread()');
          const motionRootRed = await qjs('document.documentElement.getAttribute("data-motion")');
          const stripRed = await waitStripMain(d => d.visible && d.loaded && d.item && d.item.fileName === 'RC44_reduced.png', 'A2 减少动效产出条显示', 7000);
          const domRed = await waitStripDom(d => d.visible === true && d.item && d.item.fileName === 'RC44_reduced.png', 'A2 减少动效产出条渲染', 5000);
          check(unreadRed.count === 1 && unreadRed.badgeVisible === true && unreadRed.badgeText === '1' && unreadRed.badgeCount === 1 &&
            unreadRed.badgePulse === false && unreadRed.badgeAnimation === 'none' && motionRootRed === 'reduced' &&
            unreadRed.title.indexOf('1 条新产出未读') >= 0 && unreadRed.ariaLabel.indexOf('1 条新产出未读') >= 0,
            'A1 减少动效：新产出未读徽标显示 1 但不脉冲（无 is-pulse / animation none），tooltip/aria 仍带未读数',
            JSON.stringify({ count: unreadRed.count, text: unreadRed.badgeText, pulse: unreadRed.badgePulse, anim: unreadRed.badgeAnimation, motion: motionRootRed }));
          check(stripRed.visible === true && stripRed.windowVisible === true && stripRed.windowFocused === false &&
            domRed.motion === 'reduced' && domRed.cardAnimation === 'none' &&
            domRed.type === '图片' && domRed.actions.join('|') === '打开文件|打开文件夹|×' && /type-image/.test(domRed.thumbTypeClass) && domRed.thumbRect.width === 64 && domRed.thumbRect.height === 36,
            'A2 减少动效：产出条卡片不播放进入动画（animation none），内容/操作完整',
            JSON.stringify({ motion: domRed.motion, anim: domRed.cardAnimation, type: domRed.type, thumb: domRed.thumbRect, cls: domRed.thumbTypeClass }));
          global.__pstQuicknoteLastOpened = null;
          await sjs('document.getElementById("qn-strip-open").click(); true');
          let openedRed = null;
          try { openedRed = await waitFor(() => { const v = global.__pstQuicknoteLastOpened; return v && v.type === 'output' ? v : null; }, 'A2 减少动效产出条打开文件', 4000); } catch (e) { openedRed = null; }
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 0, 'A2 减少动效打开后清未读', 5000);
          await waitFor(() => { const d = qn.getDebugState(); return d.strip.visible === false && d.unread.count === 0; }, 'A2 减少动效打开后产出条收起', 4000).catch(() => {});
          await sleep(120);
          const unreadRedCleared = await qjs('window.__qn.unread()');
          const domRedAfter = await stripDom().catch(() => null);
          check(!!openedRed && path.resolve(openedRed.path) === path.resolve(reducedFile) &&
            unreadRedCleared.count === 0 && unreadRedCleared.badgeHidden === true && unreadRedCleared.badgeText === '' && unreadRedCleared.badgeVisible === false &&
            !!domRedAfter && domRedAfter.visible === false && domRedAfter.rootHidden === true,
            'A2 减少动效：打开新产出后清未读、徽标隐藏、产出条收起',
            JSON.stringify({ opened: openedRed && openedRed.path, unread: unreadRedCleared.count, strip: domRedAfter && { visible: domRedAfter.visible, hidden: domRedAfter.rootHidden } }));
          await mjs('window.api.setUiSettings({motion:"standard"})');
          await sleep(220);
          try { await waitQState(s => s.appearance && s.appearance.motion === 'standard', 'A4 恢复标准动效同步', 2500); }
          catch (e) { qn.refresh(true); await waitQState(s => s.appearance && s.appearance.motion === 'standard', 'A4 恢复标准动效同步（refresh）', 2500); }

          /* ---- 8) A1 首次观察项目已有产出作为基线（新项目 P205，此前未被观察）：不亮未读、不弹产出条 ---- */
          const rc44BaseOutDir = path.join(rc44BaseProj, '06_EXPORT输出成片', '03_FINAL最终交付');
          fs.rmSync(rc44BaseProj, { recursive: true, force: true });
          fs.mkdirSync(rc44BaseOutDir, { recursive: true });
          writeTestPng(path.join(rc44BaseOutDir, 'RC44_baseline.png'), 200, 100, [90, 160, 200]);
          qn.refresh(true);
          await waitQState(s => s.projects && s.projects.some(p => p.id === 'P205'), 'A1 基线新项目 P205 进入项目列表', 6000);
          await sleep(160);
          await ensurePanelOpen();
          await waitTransition('A1 基线测试打开面板');
          await switchTabReal('note');
          await chooseActive(rc44BaseProj);
          const stBaseB = await waitQState(s => s.active && s.active.id === 'P205' && s.contentProject && path.resolve(String(s.contentProject.path)) === path.resolve(rc44BaseProj) &&
            s.recentOutputs && s.recentOutputs.some(r => r.fileName === 'RC44_baseline.png'), 'A1 首次观察 P205 已有产出作为基线', 7000);
          await sleep(220);
          const unreadBaseB = await qjs('window.__qn.unread()');
          const ballBaseB = await qjs('window.__qn.ball()');
          const stripBaseB = qn.getStripDebug();
          const dbgBaseB = qn.getDebugState();
          await qn.refresh(true);
          await sleep(160);
          const stBaseB2 = await qstate();
          const unreadBaseB2 = await qjs('window.__qn.unread()');
          const stripBaseB2 = qn.getStripDebug();
          check(stBaseB && stBaseB.recentOutputs && stBaseB.recentOutputs.some(r => r.fileName === 'RC44_baseline.png') &&
            stBaseB.newOutputs && stBaseB.newOutputs.length === 0 && stBaseB.unreadOutputs && stBaseB.unreadOutputs.length === 0 &&
            stBaseB2.newOutputs.length === 0 && stBaseB2.unreadOutputs.length === 0 &&
            unreadBaseB.count === 0 && unreadBaseB.badgeHidden === true && unreadBaseB.badgeText === '' && unreadBaseB.badgeVisible === false &&
            ballBaseB.dotHidden === true && ballBaseB.dotVisible === false && ballBaseB.dotText === '' && ballBaseB.title.indexOf('新产出未读') < 0 &&
            unreadBaseB2.count === 0 && stripBaseB.visible === false && stripBaseB.item === null && stripBaseB2.visible === false && dbgBaseB.unread.count === 0,
            'A1 首次观察项目已有产出作为基线：仅进入最近产出列表，不亮未读徽标、不弹产出条；重复刷新仍不提醒',
            JSON.stringify({ active: stBaseB && stBaseB.active && stBaseB.active.id, recent: stBaseB && stBaseB.recentOutputs && stBaseB.recentOutputs.map(r => r.fileName), newOut: stBaseB && stBaseB.newOutputs.length, unread: unreadBaseB.count, unread2: unreadBaseB2.count, strip: stripBaseB.visible, strip2: stripBaseB2.visible }));
          await chooseActive(projA);
          await waitQState(s => s.active && s.active.id === 'P201' && s.contentProject && path.resolve(String(s.contentProject.path)) === path.resolve(projA) && s.unreadOutputs && s.unreadOutputs.length === 0, 'A1 基线测试切回 P201', 7000);

          /* ---- 9) P2 复核回归：newOutputs 一次性消费，× 收起 / 8 秒自动收起后拖动松手与关闭面板不重弹 ---- */
          await switchTabReal('note');
          await sleep(120);
          const p2T = Date.now() + 4000;
          function p2WriteOutput(fileName, mtimeMs, eventId) {
            const f = path.join(rc44Dir, fileName);
            writeTestPng(f, 160, 90, [60, 130, 190]);
            setM(f, mtimeMs);
            ledgerWrite([{ v: 1, id: eventId, at: mtimeMs, type: 'output', host: 'desktop', action: 'manual', state: 'confirmed', namingMode: 'standard', source: null,
              produced: { kind: 'file', relPath: rc44OutRel + '/' + fileName, ext: 'png', size: fs.statSync(f).size, mtimeMs: mtimeMs }, status: '', note: '', linkedBy: 'manual' }], 'append');
            return f;
          }
          const p2DragEndCycle = async () => {
            await qjs('(function(){ window.qnApi.dragStart({ screenX: 120, screenY: 120 }); return true; })()');
            await sleep(80);
            await qjs('window.qnApi.dragEnd({ screenX: 120, screenY: 120 })');
            await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds; }, 'P2 拖动松手提交完成', 5000).catch(() => {});
            await sleep(280);
          };

          /* 9A：× 收起后拖动松手不重弹 */
          const p2aName = 'RC44_p2_dismiss.png';
          p2WriteOutput(p2aName, p2T + 1000, 'rc44-p2-dismiss');
          qn.refresh(true);
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 1 && s.newOutputs && s.newOutputs.length === 1 && s.newOutputs[0].fileName === p2aName,
            'P2 新产出进入队列 A', 6000);
          const p2StripA = await waitStripMain(d => d.visible && d.loaded && d.item && d.item.fileName === p2aName, 'P2 产出条显示 A', 8000);
          const p2ShownA = p2StripA.shownCount;
          const p2CloseA0 = p2StripA.closeCount;
          await sjs('document.getElementById("qn-strip-close").click(); true');
          const p2AfterCloseA = await waitStripMain(d => d.closeCount === p2CloseA0 + 1 && d.visible === false && d.item === null && d.queueCount === 0,
            'P2 × 收起当前产出条 A', 5000);
          await p2DragEndCycle();
          const p2AfterDragA = qn.getStripDebug();
          const p2UnreadA = await qjs('window.__qn.unread()');
          const p2DbgA = qn.getDebugState();
          check(p2AfterCloseA.lastDismissReason === 'close' && p2AfterDragA.visible === false && p2AfterDragA.windowVisible === false &&
            p2AfterDragA.item === null && p2AfterDragA.queueCount === 0 && p2AfterDragA.shownCount === p2ShownA &&
            p2UnreadA.count === 1 && p2UnreadA.badgeText === '1' && p2UnreadA.badgeVisible === true && p2DbgA.unread.count === 1,
            'P2 修复：× 收起当前产出条后拖动松手（dragEnd 用 base 重建提交）不再重复弹出，shownCount 不增，未读/徽标保留',
            JSON.stringify({ reason: p2AfterCloseA.lastDismissReason, shown: [p2ShownA, p2AfterDragA.shownCount], visible: p2AfterDragA.visible, windowVisible: p2AfterDragA.windowVisible, item: p2AfterDragA.item && p2AfterDragA.item.fileName, q: p2AfterDragA.queueCount, unread: { count: p2UnreadA.count, badge: p2UnreadA.badgeText } }));

          /* 9B：8 秒自动收起后关闭面板不重弹 */
          const p2bName = 'RC44_p2_autohide.png';
          p2WriteOutput(p2bName, p2T + 2000, 'rc44-p2-autohide');
          const p2AutoBase = qn.getStripDebug().autoHideCount;
          const p2ShownB = qn.getStripDebug().shownCount;
          const p2BAt = Date.now();
          qn.refresh(true);
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 2 && s.newOutputs && s.newOutputs.length === 1 && s.newOutputs[0].fileName === p2bName,
            'P2 新产出进入队列 B', 6000);
          await waitStripMain(d => d.visible && d.loaded && d.item && d.item.fileName === p2bName, 'P2 产出条显示 B', 8000);
          let p2AutoHideB = null;
          try {
            p2AutoHideB = await waitStripMain(d => d.autoHideCount >= p2AutoBase + 1 && d.visible === false && d.item === null && d.queueCount === 0,
              'P2 产出条 8 秒自动收起 B', 12000);
          } catch (e) { p2AutoHideB = null; }
          const p2AutoElapsed = Date.now() - p2BAt;
          const p2ShownBAfterAuto = qn.getStripDebug().shownCount;
          const p2UnreadB = await qjs('window.__qn.unread()');
          let p2ClosedB = true;
          try {
            await qn.closePanel();
            await waitFor(() => { const d = qn.getDebugState(); return !d.panelOpen && !d.switching && !d.pendingBounds; }, 'P2 closePanel 完成 B', 5000);
          } catch (e) { p2ClosedB = false; }
          await sleep(280);
          const p2AfterCloseB = qn.getStripDebug();
          const p2UnreadB2 = await qjs('window.__qn.unread()');
          check(!!p2AutoHideB && p2AutoHideB.lastDismissReason === 'auto' && p2AutoElapsed >= 6500 && p2AutoElapsed <= 11500 &&
            p2ShownBAfterAuto === p2ShownB + 1 && p2ClosedB &&
            p2AfterCloseB.visible === false && p2AfterCloseB.windowVisible === false && p2AfterCloseB.item === null && p2AfterCloseB.queueCount === 0 &&
            p2AfterCloseB.shownCount === p2ShownBAfterAuto &&
            p2UnreadB.count === 2 && p2UnreadB.badgeText === '2' && p2UnreadB.badgeVisible === true &&
            p2UnreadB2.count === 2 && p2UnreadB2.badgeText === '2' && p2UnreadB2.badgeVisible === true,
            'P2 修复：新产出 8 秒自动收起后关闭面板（closePanel 用 base 重建提交）不重弹产出条，shownCount 不增，未读保留 2',
            JSON.stringify({ auto: !!p2AutoHideB, reason: p2AutoHideB && p2AutoHideB.lastDismissReason, elapsed: p2AutoElapsed, shown: [p2ShownB, p2ShownBAfterAuto, p2AfterCloseB.shownCount], closed: p2ClosedB, visible: p2AfterCloseB.visible, item: p2AfterCloseB.item && p2AfterCloseB.item.fileName, q: p2AfterCloseB.queueCount, unread: [p2UnreadB.count, p2UnreadB2.count], badge: p2UnreadB2.badgeText }));

          /* 9C：多条产出排队时 × / 拖动松手 / 关闭面板不重复排队、不跳项 */
          await ensurePanelOpen();
          await waitTransition('P2 C 打开面板');
          await switchTabReal('note');
          const p2cOldName = 'RC44_p2_q_old.png';
          const p2cNewName = 'RC44_p2_q_new.png';
          p2WriteOutput(p2cOldName, p2T + 3000, 'rc44-p2-q-old');
          p2WriteOutput(p2cNewName, p2T + 4000, 'rc44-p2-q-new');
          qn.refresh(true);
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 4 && s.newOutputs && s.newOutputs.length === 2 &&
            s.newOutputs[0].fileName === p2cNewName && s.newOutputs[1].fileName === p2cOldName, 'P2 两条新产出按时间倒序入队 C', 6000);
          const p2StripC = await waitStripMain(d => d.visible && d.loaded && d.item && d.item.fileName === p2cNewName && d.queueCount === 1 && d.queue.length === 1 && d.queue[0].fileName === p2cOldName,
            'P2 产出条队列 C 首项新、次项旧', 8000);
          const p2CloseC0 = p2StripC.closeCount;
          await sjs('document.getElementById("qn-strip-close").click(); true');
          const p2AfterX = await waitStripMain(d => d.closeCount === p2CloseC0 + 1 && d.visible && d.item && d.item.fileName === p2cOldName && d.queueCount === 0,
            'P2 × 收起新项后显示旧项', 5000);
          const p2ShownAfterX = p2AfterX.shownCount;
          await p2DragEndCycle();
          const p2AfterDragC = qn.getStripDebug();
          check(p2AfterX.lastDismissReason === 'close' && p2AfterDragC.visible === true && p2AfterDragC.item && p2AfterDragC.item.fileName === p2cOldName &&
            p2AfterDragC.queueCount === 0 && p2AfterDragC.shownCount === p2ShownAfterX,
            'P2 修复：两条产出排队时 × 收起当前项后拖动松手不重复排队/不跳回已收起项，当前旧项保持且 shownCount 不增',
            JSON.stringify({ reason: p2AfterX.lastDismissReason, shown: [p2ShownAfterX, p2AfterDragC.shownCount], item: p2AfterDragC.item && p2AfterDragC.item.fileName, q: p2AfterDragC.queueCount, qNames: p2AfterDragC.queue.map(q => q.fileName) }));
          const p2ShownBeforeCloseC = p2AfterDragC.shownCount;
          let p2ClosedC = true;
          try {
            await qn.closePanel();
            await waitFor(() => { const d = qn.getDebugState(); return !d.panelOpen && !d.switching && !d.pendingBounds; }, 'P2 C closePanel 完成', 5000);
          } catch (e) { p2ClosedC = false; }
          await sleep(280);
          const p2AfterCloseC = qn.getStripDebug();
          const p2UnreadC = await qjs('window.__qn.unread()');
          check(p2ClosedC && p2AfterCloseC.visible === true && p2AfterCloseC.windowVisible === true && p2AfterCloseC.item && p2AfterCloseC.item.fileName === p2cOldName &&
            p2AfterCloseC.queueCount === 0 && p2AfterCloseC.shownCount === p2ShownBeforeCloseC &&
            p2UnreadC.count === 4 && p2UnreadC.badgeText === '4' && p2UnreadC.badgeVisible === true,
            'P2 修复：队列多条时关闭面板（closePanel）不重复入队/不跳项，当前旧项仍显示且 shownCount 不增，未读保留 4',
            JSON.stringify({ closed: p2ClosedC, shown: [p2ShownBeforeCloseC, p2AfterCloseC.shownCount], visible: p2AfterCloseC.visible, item: p2AfterCloseC.item && p2AfterCloseC.item.fileName, q: p2AfterCloseC.queueCount, unread: { count: p2UnreadC.count, badge: p2UnreadC.badgeText } }));
          await sjs('document.getElementById("qn-strip-close").click(); true');
          await waitStripMain(d => d.visible === false && d.item === null && d.queueCount === 0, 'P2 收起旧项清理产出条', 5000);
          await ensurePanelOpen();
          await waitTransition('P2 C 查看产出前打开面板');
          await switchTabReal('outputs');
          await waitQState(s => s.active && s.active.id === 'P201' && s.contentProject && path.resolve(String(s.contentProject.path)) === path.resolve(projA) && s.unreadOutputs && s.unreadOutputs.length === 0,
            'P2 C 查看最近产出清未读', 6000);
          await sleep(200);
          const p2UnreadCleared = await qjs('window.__qn.unread()');
          check(p2UnreadCleared.count === 0 && p2UnreadCleared.badgeHidden === true,
            'P2 C 清理：查看最近产出后 4 条未读清除、徽标隐藏',
            JSON.stringify({ count: p2UnreadCleared.count, badgeHidden: p2UnreadCleared.badgeHidden }));
          await switchTabReal('note');
          await sleep(120);

          /* ---- 10) P3 边界回归：新增超过 20 条时查看「最近产出」清除当前项目全部未读（含窗口外） ---- */
          const p3Base = Date.now() + 30000;
          function p3WriteBatch(tag, count, firstMtime, idPrefix) {
            const names = [];
            for (let i = 0; i < count; i++) {
              const nm = 'RC44_p3_' + tag + '_' + (i < 10 ? '0' + i : String(i)) + '.png';
              p2WriteOutput(nm, firstMtime + i * 1000, idPrefix + '-' + i);
              names.push(nm);
            }
            return names;
          }
          p3WriteBatch('a', 12, p3Base, 'rc44-p3-a');
          qn.refresh(true);
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 12 && s.newOutputs && s.newOutputs.length === 12,
            'P3 第一批 12 条新产出入库', 6000);
          p3WriteBatch('b', 12, p3Base + 30000, 'rc44-p3-b');
          qn.refresh(true);
          const p3St = await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 24 && s.newOutputs && s.newOutputs.length === 12 &&
            s.recentOutputs && s.recentOutputs.length === 20, 'P3 第二批 12 条新产出（累计未读 24，最近列表 20）', 6000);
          const p3RecentFull = new Set((p3St.recentOutputs || []).map(r => path.resolve(String(r.fullPath || ''))));
          const p3UnreadOut = (p3St.unreadOutputs || []).filter(u => !p3RecentFull.has(path.resolve(String(u.fullPath || ''))));
          await ensurePanelOpen();
          await waitTransition('P3 打开面板查看最近产出');
          await switchTabReal('outputs');
          const p3StAfter = await waitQState(s => s.active && s.active.id === 'P201' && s.contentProject && path.resolve(String(s.contentProject.path)) === path.resolve(projA) && s.unreadOutputs && s.unreadOutputs.length === 0,
            'P3 查看最近产出清除 24 条未读（含窗口外）', 6000);
          await sleep(260);
          const p3UnreadAfter = await qjs('window.__qn.unread()');
          const p3StripAfter = qn.getStripDebug();
          check(p3St.unreadOutputs.length === 24 && p3St.newOutputs.length === 12 && p3St.recentOutputs.length === 20 &&
            p3UnreadOut.length >= 4 && p3UnreadOut.every(u => path.resolve(String(u.projectPath || '')) === path.resolve(projA)) &&
            p3StAfter.unreadOutputs.length === 0 && p3StAfter.recentOutputs.length === 20 &&
            p3UnreadAfter.count === 0 && p3UnreadAfter.badgeHidden === true && p3UnreadAfter.badgeText === '' && p3UnreadAfter.badgeVisible === false &&
            p3StripAfter.visible === false && p3StripAfter.item === null && p3StripAfter.queueCount === 0,
            'P3 边界修复：单次新增超 20 条（累计未读 24，其中窗口外 ≥4 条）时，查看「最近产出」页签清除当前内容项目全部未读（含被 20 条最近窗口挤出的），徽标隐藏、产出条队列清空，最近列表仍 20 条',
            JSON.stringify({ before: { unread: p3St.unreadOutputs.length, newOut: p3St.newOutputs.length, recent: p3St.recentOutputs.length, outOfWindow: p3UnreadOut.length }, after: { unread: p3StAfter.unreadOutputs.length, recent: p3StAfter.recentOutputs.length, badgeHidden: p3UnreadAfter.badgeHidden, badgeText: p3UnreadAfter.badgeText, stripVisible: p3StripAfter.visible, stripQ: p3StripAfter.queueCount } }));

          /* ---- 11) P3 跨项目未读边界：切到其他项目查看最近产出不清原项目未读，切回原项目查看时才清 ---- */
          await switchTabReal('note');
          await sleep(120);
          const p3CrossName = 'RC44_p3_cross.png';
          p2WriteOutput(p3CrossName, p3Base + 80000, 'rc44-p3-cross');
          qn.refresh(true);
          await waitQState(s => s.unreadOutputs && s.unreadOutputs.length === 1 && s.newOutputs && s.newOutputs.length === 1 && s.newOutputs[0].fileName === p3CrossName,
            'P3 当前项目新产出入库（跨项目未读）', 6000);
          const p3CrossUnread = await qjs('window.__qn.unread()');
          await chooseActive(rc44BaseProj);
          await waitQState(s => s.active && s.active.id === 'P205' && s.contentProject && path.resolve(String(s.contentProject.path)) === path.resolve(rc44BaseProj),
            'P3 切到 P205 项目', 7000);
          await sleep(220);
          const p3AtP205 = await qjs('window.__qn.unread()');
          const p3AtP205State = await qstate();
          await switchTabReal('outputs');
          await sleep(420);
          const p3AtP205Out = await qjs('window.__qn.unread()');
          const p3AtP205OutState = await qstate();
          check(p3CrossUnread.count === 1 && p3CrossUnread.badgeText === '1' && p3CrossUnread.badgeVisible === true &&
            p3AtP205.count === 1 && p3AtP205.badgeText === '1' && p3AtP205.badgeVisible === true &&
            p3AtP205State.active && p3AtP205State.active.id === 'P205' &&
            p3AtP205State.unreadOutputs && p3AtP205State.unreadOutputs.length === 1 &&
            path.resolve(String(p3AtP205State.unreadOutputs[0].projectPath || '')) === path.resolve(projA) &&
            p3AtP205Out.count === 1 && p3AtP205Out.badgeText === '1' && p3AtP205Out.badgeVisible === true &&
            p3AtP205OutState.unreadOutputs && p3AtP205OutState.unreadOutputs.length === 1,
            'P3 跨项目边界：切到 P205 并查看其「最近产出」不清除原项目 P201 未读，徽标/提示仍显示全局未读 1 且归属 P201',
            JSON.stringify({ atP205: { active: p3AtP205State.active && p3AtP205State.active.id, unread: p3AtP205.count, badge: p3AtP205.badgeText, outTabUnread: p3AtP205Out.count, outTabBadge: p3AtP205Out.badgeText, owner: p3AtP205State.unreadOutputs && p3AtP205State.unreadOutputs[0] && p3AtP205State.unreadOutputs[0].projectPath } }));
          await chooseActive(projA);
          const p3BackP201 = await waitQState(s => s.active && s.active.id === 'P201' && s.contentProject && path.resolve(String(s.contentProject.path)) === path.resolve(projA) && s.unreadOutputs && s.unreadOutputs.length === 0,
            'P3 切回 P201 查看最近产出清跨项目未读', 7000);
          await sleep(260);
          const p3BackUnread = await qjs('window.__qn.unread()');
          const p3BackStrip = qn.getStripDebug();
          check(p3BackP201.active && p3BackP201.active.id === 'P201' && p3BackP201.unreadOutputs.length === 0 &&
            p3BackUnread.count === 0 && p3BackUnread.badgeHidden === true && p3BackUnread.badgeText === '' && p3BackUnread.badgeVisible === false &&
            p3BackStrip.visible === false && p3BackStrip.item === null && p3BackStrip.queueCount === 0,
            'P3 跨项目边界：切回原项目 P201 并查看「最近产出」后未读清除、徽标隐藏、产出条不残留',
            JSON.stringify({ active: p3BackP201.active && p3BackP201.active.id, unread: p3BackUnread.count, badgeHidden: p3BackUnread.badgeHidden, badgeText: p3BackUnread.badgeText, stripVisible: p3BackStrip.visible, stripQ: p3BackStrip.queueCount }));
          await switchTabReal('note');
          await sleep(120);

          /* ---- RC46：两窗口拆分 —— 悬浮球独立窗口 + 独立面板窗口。
           * 在 4 角 / 4 边 / 中心共 9 个位置逐一执行：打开面板 → 切页签 → 进详情 → 退详情 → 收起面板；
           * 期间用主进程 10ms 采样 + 球窗口 rAF 采样 + 面板窗口 rAF/__qnSyncApply/__qnEndTransition 采样记录：
           *  - 球窗口屏幕坐标（windowBounds）、可见性、球与外层 opacity/visibility/display/animation（恒为 1/visible/none）；
           *  - 球窗口 setBounds/setPosition/setSize 调用次数与 move 事件（切换期间必须为 0 / 事件坐标不变）；
           *  - 面板窗口 bounds/可见性 = layout.panelWindow，面板 DOM 内无任何悬浮球元素（.qn-ball 等），球窗口内无面板元素；
           *  - 面板可视区屏幕坐标 = layout.panelVisual、局部 (38,24,360,panelH)，与球可视边相距 ≥18px（不盖住球），面板窗口位于工作区内。
           * 另测：面板打开时拖动（球窗口=拖动目标、面板实时跟随、状态保留）、面板收起时拖动持久化与工作区夹取、快速连续开关收敛、reduced-motion。 */
          {
            const rc46StartPos = Object.assign({}, qn.getDebugState().ballPos);
            const rc46Bw = ballWindow();
            const rc46Moves = [];
            let rc46FailBallSet = 0;
            let rc46MoveEvents = [];
            let rc46Installed = false;
            let rc46OnMove = null;
            const rc46Orig = {};
            const rc46Pw = panelWindow();
            const rc46PanelMoves = [];
            const rc46Porig = {};
            let rc46PanelInstalled = false;
            try {
              rc46Orig.setBounds = rc46Bw.setBounds;
              rc46Orig.setPosition = rc46Bw.setPosition;
              rc46Orig.setSize = rc46Bw.setSize;
              rc46Bw.setBounds = function (b, a) { rc46Moves.push({ fn: 'setBounds', x: b && b.x, y: b && b.y, w: b && b.width, h: b && b.height, t: Date.now() }); if (rc46FailBallSet > 0) { rc46FailBallSet -= 1; rc46Moves.push({ fn: 'setBounds-injected-fail', x: b && b.x, y: b && b.y, t: Date.now() }); throw new Error('rc46 injected setBounds failure'); } return rc46Orig.setBounds.call(rc46Bw, b, a); };
              rc46Bw.setPosition = function (x, y, a) { rc46Moves.push({ fn: 'setPosition', x: x, y: y, t: Date.now() }); return rc46Orig.setPosition.call(rc46Bw, x, y, a); };
              rc46Bw.setSize = function (w, h, a) { rc46Moves.push({ fn: 'setSize', w: w, h: h, t: Date.now() }); return rc46Orig.setSize.call(rc46Bw, w, h, a); };
              rc46OnMove = function () {
                try { const b = rc46Bw.getBounds(); rc46MoveEvents.push({ x: b.x, y: b.y, w: b.width, h: b.height, t: Date.now() }); } catch (e) {}
              };
              rc46Bw.on('move', rc46OnMove);
              rc46Installed = rc46Bw.setBounds !== rc46Orig.setBounds && rc46Bw.setPosition !== rc46Orig.setPosition && rc46Bw.setSize !== rc46Orig.setSize;
            } catch (e) { rc46Installed = false; }
            /* RC46 复核 P1-1：面板窗口 setBounds/setPosition/setSize 也插桩（非过渡阶段不得重设面板窗口 bounds）。 */
            try {
              if (rc46Pw && !rc46Pw.isDestroyed()) {
                rc46Porig.setBounds = rc46Pw.setBounds;
                rc46Porig.setPosition = rc46Pw.setPosition;
                rc46Porig.setSize = rc46Pw.setSize;
                rc46Pw.setBounds = function (b, a) { rc46PanelMoves.push({ fn: 'setBounds', x: b && b.x, y: b && b.y, w: b && b.width, h: b && b.height, t: Date.now() }); return rc46Porig.setBounds.call(rc46Pw, b, a); };
                rc46Pw.setPosition = function (x, y, a) { rc46PanelMoves.push({ fn: 'setPosition', x: x, y: y, t: Date.now() }); return rc46Porig.setPosition.call(rc46Pw, x, y, a); };
                rc46Pw.setSize = function (w, h, a) { rc46PanelMoves.push({ fn: 'setSize', w: w, h: h, t: Date.now() }); return rc46Porig.setSize.call(rc46Pw, w, h, a); };
                rc46PanelInstalled = rc46Pw.setBounds !== rc46Porig.setBounds && rc46Pw.setPosition !== rc46Porig.setPosition && rc46Pw.setSize !== rc46Porig.setSize;
              }
            } catch (e) { rc46PanelInstalled = false; }

            const rc46BallInstallCode = rc46BallProbeCode();
            const rc46PanelInstallCode = rc46PanelProbeCode();

            function rc46WorkAreas() {
              return screen.getAllDisplays().map(d => { const wa = d.workArea || d.bounds || {}; return { x: wa.x, y: wa.y, width: wa.width, height: wa.height }; });
            }
            function rc46PrimaryWa() {
              const d = screen.getPrimaryDisplay();
              const wa = d && (d.workArea || d.bounds);
              return wa ? { x: wa.x, y: wa.y, width: wa.width, height: wa.height } : null;
            }
            function rc46WantLayout(ballPos, open) {
              return core.computeLayout({ ballPos: { x: ballPos.x, y: ballPos.y }, mode: open ? 'open' : 'closed', workAreas: rc46WorkAreas(), primaryWorkArea: rc46PrimaryWa() });
            }
            function rc46Uniq(arr) {
              const out = [];
              for (const v of arr) { const k = JSON.stringify(v); if (out.indexOf(k) < 0) out.push(k); }
              return out.map(k => JSON.parse(k));
            }
            /* RC46 矩阵 / reduced 用例轻量开关：直接走全局快捷键 toggle 并等主进程状态翻转（不额外 sleep 等待动画，由 trace 的 waitTransition 统一等待完成）。 */
            async function rc46TogglePanel(open) {
              const st = await qstate();
              if (!!(st && st.panelOpen) === !!open) return st;
              tray.triggerActiveShortcut();
              return await waitQState(s => !!s.panelOpen === !!open, open ? 'RC46 快捷打开速记面板' : 'RC46 快捷收起速记面板', 5000);
            }
            async function rc46Trace(triggerFn, label) {
              await rc46ShieldBallHover(ballWindow().getBounds(), true);
              try { return await rc46TraceInner(triggerFn, label); }
              finally { await rc46ShieldBallHover(null, false); }
            }
            async function rc46TraceInner(triggerFn, label) {
              const bw = ballWindow(), pw = panelWindow();
              const pre = { ball: bw.getBounds(), visible: bw.isVisible(), panel: pw.getBounds(), panelVisible: pw.isVisible() };
              rc46Moves.length = 0;
              rc46MoveEvents = [];
              rc46PanelMoves.length = 0;
              await bjs('window.__rc46ball.start()');
              await pjs('window.__rc46panel.start()');
              const mainSamples = [];
              const pushSample = () => {
                try {
                  const bb = bw.getBounds();
                  const pb = pw.getBounds();
                  mainSamples.push({ t: Date.now(), ball: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, visible: bw.isVisible() }, panel: { x: pb.x, y: pb.y, w: pb.width, h: pb.height, visible: pw.isVisible() } });
                } catch (e) {}
              };
              pushSample();
              const timer = setInterval(pushSample, 10);
              await sleep(50);
              pushSample();
              await triggerFn();
              await waitTransition(label);
              await sleep(70);
              pushSample();
              clearInterval(timer);
              const ballSamples = await bjs('window.__rc46ball.stop()');
              const panelSamples = await pjs('window.__rc46panel.stop()');
              const after = { ball: bw.getBounds(), visible: bw.isVisible(), panel: pw.getBounds(), panelVisible: pw.isVisible() };
              return { pre, after, ballSamples, panelSamples, mainSamples, moves: rc46Moves.slice(), moveEvents: rc46MoveEvents.slice(), panelMoves: rc46PanelMoves.slice(), dbgAfter: qn.getDebugState() };
            }
            function rc46Audit(trace, opt) {
              const o = opt || {};
              const bs = trace.ballSamples || [];
              const ps = trace.panelSamples || [];
              const ms = trace.mainSamples || [];
              const dbg = trace.dbgAfter || {};
              const want = o.want || rc46WantLayout(trace.pre.ball, !!o.open);
              const anchorX = want.ballWindow.x, anchorY = want.ballWindow.y;
              const rafB = bs.filter(s => s.tag === 'raf').length;
              const rafP = ps.filter(s => s.tag === 'raf').length;
              const inOpen = !!o.open;
              const ballWinBad = ms.filter(s => Math.abs(s.ball.x - anchorX) > 1 || Math.abs(s.ball.y - anchorY) > 1 || s.ball.w !== 108 || s.ball.h !== 108 || s.ball.visible !== true);
              const boundsOk = Math.abs(trace.pre.ball.x - anchorX) <= 1 && Math.abs(trace.pre.ball.y - anchorY) <= 1 && trace.pre.ball.width === 108 && trace.pre.ball.height === 108 &&
                Math.abs(trace.after.ball.x - anchorX) <= 1 && Math.abs(trace.after.ball.y - anchorY) <= 1 && trace.after.ball.width === 108 && trace.after.ball.height === 108 && trace.after.visible === true;
              const ballPosOk = !!(dbg.ballPos && Math.abs(dbg.ballPos.x - anchorX) <= 1 && Math.abs(dbg.ballPos.y - anchorY) <= 1 &&
                dbg.windowBounds && Math.abs(dbg.windowBounds.x - anchorX) <= 1 && Math.abs(dbg.windowBounds.y - anchorY) <= 1 && dbg.windowBounds.width === 108 && dbg.windowBounds.height === 108);
              const ballBad = bs.filter(s => {
                const cls = ' ' + s.rootClass + ' ';
                if (cls.indexOf(' is-open ') >= 0 || cls.indexOf(' is-enter ') >= 0) return true;
                if (s.wrapEnter !== false) return true;
                if (s.wrapOpacity !== '1' || s.ballOpacity !== '1') return true;
                if (s.wrapVisibility !== 'visible' || s.ballVisibility !== 'visible') return true;
                if (!s.wrapDisplay || s.wrapDisplay === 'none') return true;
                if (s.wrapAnimation !== 'none' || s.ballAnimation !== 'none') return true;
                if (s.rootScrollLeft !== 0 || s.rootScrollTop !== 0 || s.docScrollLeft !== 0 || s.docScrollTop !== 0) return true;
                if (s.wrapLeft !== 0 || s.wrapTop !== 0 || Math.abs(s.wrapX) > 1 || Math.abs(s.wrapY) > 1) return true;
                if (s.wrapW !== 108 || s.wrapH !== 108 || s.innerW !== 108 || s.innerH !== 108) return true;
                if (Math.abs(s.ballX - 24) > 1 || Math.abs(s.ballY - 24) > 1 || s.ballW !== 60 || s.ballH !== 60) return true;
                if (s.panelEls !== 0) return true;
                if (!s.layoutBallWindow || Math.abs(s.layoutBallWindow.x - anchorX) > 1 || Math.abs(s.layoutBallWindow.y - anchorY) > 1 || s.layoutBallWindow.width !== 108 || s.layoutBallWindow.height !== 108) return true;
                if (!s.layoutBall || s.layoutBall.left !== 0 || s.layoutBall.top !== 0) return true;
                if (o.reduced && s.motion !== 'reduced') return true;
                return false;
              });
              const panelBallEls = ps.filter(s => s.ballEls !== 0 || s.ballWrap === true);
              const panelScrolled = ps.filter(s => s.rootScrollLeft !== 0 || s.rootScrollTop !== 0 || s.docScrollLeft !== 0 || s.docScrollTop !== 0);
              const panelMotionBad = o.reduced ? ps.filter(s => s.motion !== 'reduced') : [];
              const swPanelBad = ps.filter(s => s.switching === true && (s.panelOpacity !== '0' || s.panelAnimation !== 'none' || (inOpen && s.panelVisibility === 'hidden')));
              const pStart = ps[0] || null;
              const pStop = ps[ps.length - 1] || null;
              const pAfterSync = ps.find(s => s.tag === 'after-sync') || null;
              const pAfterEnd = ps.find(s => s.tag === 'after-end') || null;
              const switchingSeen = ps.some(s => s.switching === true);
              const afterEndOk = o.noTransition ? true : !!(pAfterEnd && pAfterEnd.switching === false &&
                pAfterEnd.panelHidden === !inOpen && pAfterEnd.panelEnter === (inOpen && !o.reduced));
              const switchingOk = o.noTransition ? !switchingSeen : !!(pAfterSync && pAfterSync.switching === true && switchingSeen && swPanelBad.length === 0);
              const endOk = !!(pStop && pStop.switching === false);
              const endPanelOk = inOpen
                ? !!(pStop && pStop.panelHidden === false && pStop.panelOpacity === '1' && pStop.panelVisibility !== 'hidden' && pStop.panelDisplay !== 'none' &&
                    pStop.panelRect && pStop.panelRect.left === 38 && pStop.panelRect.top === 24 && pStop.panelRect.width === 360 && pStop.panelRect.height === want.panel.height &&
                    pStop.panelStyle && pStop.panelStyle.left === '38px' && pStop.panelStyle.top === '24px' &&
                    Math.abs(pStop.innerW - want.panelWindow.width) <= 2 && Math.abs(pStop.innerH - want.panelWindow.height) <= 2 &&
                    pStop.layoutMode === 'open' && pStop.layoutSide === want.side &&
                    pStop.layoutPanelWindow && rectNear(pStop.layoutPanelWindow, want.panelWindow, 1) &&
                    pStop.layoutPanel && pStop.layoutPanel.left === 38 && pStop.layoutPanel.top === 24 && pStop.layoutPanel.width === 360 && pStop.layoutPanel.height === want.panel.height &&
                    pStop.layoutPanelVisual && pStop.layoutPanelVisual.x === want.panelVisual.x && pStop.layoutPanelVisual.y === want.panelVisual.y && pStop.layoutPanelVisual.w === want.panelVisual.w && pStop.layoutPanelVisual.h === want.panelVisual.h &&
                    pStop.layoutBallWindow && rectNear(pStop.layoutBallWindow, want.ballWindow, 1))
                : !!(pStop && pStop.panelHidden === true && pStop.layoutMode === 'closed' && pStop.layoutPanelWindow === null && pStop.layoutPanelVisual === null &&
                    pStop.layoutBallWindow && rectNear(pStop.layoutBallWindow, want.ballWindow, 1));
              const wcEnd = winTitleCounts(dbg);
              /* 单实例：球窗口 1 个 + 面板窗口 1 个 + 产出条窗口（已创建则 1 个，否则 0 个）；回归白底探针窗口不计入标题统计 */
              const winCountOk = wcEnd.ball === 1 && wcEnd.panel === 1 && wcEnd.strip === (dbg.strip && dbg.strip.exists ? 1 : 0);
              const pWinEndOk = inOpen
                ? !!(dbg.panelWindowVisible === true && dbg.panelShownOpen === true && dbg.panelWindowBounds && rectNear(dbg.panelWindowBounds, want.panelWindow, 2) && dbg.mode === 'open' && dbg.panelOpen === true && winCountOk)
                : !!(dbg.panelWindowVisible === false && dbg.panelShownOpen === false && dbg.mode === 'closed' && dbg.panelOpen === false && winCountOk);
              let gapOk = true, gapVal = null, panelInWa = true;
              if (inOpen && want.panelVisual && want.panelWindow) {
                const pv = want.panelVisual, bvx = anchorX + 24;
                if (want.side === 'right') { gapVal = pv.x - (bvx + 60); gapOk = gapVal >= 17; }
                else { gapVal = bvx - (pv.x + pv.w); gapOk = gapVal >= 17; }
                const pwa = want.workArea, pw = want.panelWindow;
                panelInWa = pw.x >= pwa.x - 1 && pw.y >= pwa.y - 1 && pw.x + pw.width <= pwa.x + pwa.width + 1 && pw.y + pw.height <= pwa.y + pwa.height + 1;
              }
              const sideOk = !o.side || want.side === o.side;
              const focusOk = !o.focusCheck || !!(pAfterSync && pAfterSync.activeEl === 'qn-note-input');
              const detailOk = (o.detailStart === undefined || !!(pStart && pStart.detailOpen === o.detailStart)) &&
                (o.detailEnd === undefined || !!(pStop && pStop.detailOpen === o.detailEnd));
              const tabOk = o.tab === undefined || !!(pStop && pStop.tab === o.tab);
              const movesOk = trace.moves.length === 0;
              const moveEventsBad = (trace.moveEvents || []).filter(m => Math.abs(m.x - anchorX) > 1 || Math.abs(m.y - anchorY) > 1 || Math.abs(m.w - 108) > 1 || Math.abs(m.h - 108) > 1);
              /* RC46 复核 P1-1：非过渡阶段面板窗口也不得 setBounds，且 bounds 全程不变（过渡阶段允许 setBounds 把面板窗口落到 layout.panelWindow） */
              const panelMovesOk = o.noTransition ? (trace.panelMoves || []).length === 0 : true;
              const panelStableOk = o.noTransition ? !!(trace.pre.panel && trace.after.panel && ms.every(s => s.panel.x === trace.pre.panel.x && s.panel.y === trace.pre.panel.y && s.panel.w === trace.pre.panel.width && s.panel.h === trace.pre.panel.height) && trace.after.panel.x === trace.pre.panel.x && trace.after.panel.y === trace.pre.panel.y && trace.after.panel.width === trace.pre.panel.width && trace.after.panel.height === trace.pre.panel.height) : true;
              const ok = bs.length >= 6 && ps.length >= 4 && rafB >= 1 && ballBad.length === 0 && ballWinBad.length === 0 && boundsOk && ballPosOk &&
                movesOk && moveEventsBad.length === 0 && panelBallEls.length === 0 && panelScrolled.length === 0 && panelMotionBad.length === 0 &&
                switchingOk && afterEndOk && endOk && endPanelOk && pWinEndOk && gapOk && panelInWa && sideOk && focusOk && detailOk && tabOk && panelMovesOk && panelStableOk;
              return {
                ok,
                samples: { ball: bs.length, panel: ps.length, main: ms.length, rafBall: rafB, rafPanel: rafP },
                ballWinBefore: [trace.pre.ball.x, trace.pre.ball.y, trace.pre.ball.width, trace.pre.ball.height],
                ballWinAfter: [trace.after.ball.x, trace.after.ball.y, trace.after.ball.width, trace.after.ball.height],
                ballWinSeen: rc46Uniq(ms.map(s => [s.ball.x, s.ball.y, s.ball.w, s.ball.h])),
                ballRect: rc46Uniq(bs.map(s => [s.ballX, s.ballY, s.ballW, s.ballH])),
                wrapRect: rc46Uniq(bs.map(s => [s.wrapLeft, s.wrapTop, s.wrapW, s.wrapH])),
                ballOpacity: rc46Uniq(bs.map(s => s.ballOpacity + '/' + s.wrapOpacity)),
                ballVis: rc46Uniq(bs.map(s => s.ballVisibility + '/' + s.wrapVisibility)),
                ballAnim: rc46Uniq(bs.map(s => s.ballAnimation + '/' + s.wrapAnimation)),
                ballRootClass: rc46Uniq(bs.map(s => s.rootClass)),
                panelLocal: pStop && pStop.panelRect ? [pStop.panelRect.left, pStop.panelRect.top, pStop.panelRect.width, pStop.panelRect.height] : null,
                panelWinAfter: dbg.panelWindowBounds ? [dbg.panelWindowBounds.x, dbg.panelWindowBounds.y, dbg.panelWindowBounds.width, dbg.panelWindowBounds.height] : null,
                panelWinVisible: dbg.panelWindowVisible,
                winCount: wcEnd,
                tab: pStop ? pStop.tab : null,
                detail: pStop ? pStop.detailOpen : null,
                focusAfterSync: pAfterSync ? pAfterSync.activeEl : null,
                gap: gapVal,
                side: want.side,
                switchingSeen,
                moves: trace.moves.length,
                panelMoves: (trace.panelMoves || []).length,
                moveEventsBad: moveEventsBad.length,
                flags: { boundsOk, ballPosOk, movesOk, afterEndOk, switchingOk, endOk, endPanelOk, pWinEndOk, gapOk, panelInWa, sideOk, focusOk, detailOk, tabOk, panelMovesOk, panelStableOk, panelMotionOk: panelMotionBad.length === 0 },
                bad: {
                  ball: ballBad.slice(0, 3).map(s => ({ tag: s.tag, wrapOp: s.wrapOpacity, ballOp: s.ballOpacity, wrapVis: s.wrapVisibility, ballVis: s.ballVisibility, disp: s.wrapDisplay, anim: s.wrapAnimation, ballAnim: s.ballAnimation, wrapEnter: s.wrapEnter, rootClass: s.rootClass, scroll: [s.rootScrollLeft, s.rootScrollTop], wrap: [s.wrapLeft, s.wrapTop, s.wrapW, s.wrapH], ball: [s.ballX, s.ballY, s.ballW, s.ballH], inner: [s.innerW, s.innerH], panelEls: s.panelEls, layBallWin: s.layoutBallWindow })),
                  ballWin: ballWinBad.slice(0, 3),
                  panelBallEls: panelBallEls.slice(0, 2),
                  panelScrolled: panelScrolled.slice(0, 2),
                  panelMotion: panelMotionBad.slice(0, 2),
                  swPanel: swPanelBad.slice(0, 2).map(s => ({ tag: s.tag, op: s.panelOpacity, anim: s.panelAnimation, vis: s.panelVisibility })),
                  moves: trace.moves.slice(0, 3),
                  moveEventsBad: moveEventsBad.slice(0, 2)
                }
              };
            }
            /* RC46 复核 P2-2 / P3-2：在球窗口渲染层派发合成 PointerEvent（走真实 pointerdown/move/up/cancel 监听：4px 阈值、pointer capture、suppressClick、坐标校验）。
             * opts.noCoords=true 时不带 screenX/screenY（默认 0，模拟 Chromium 触摸取消 / 合成取消事件的占位坐标）。 */
            async function rc46Pointer(type, sx, sy, opts) {
              const o = opts || {};
              const rect = await qjs('window.__qn.ballRect()');
              const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
              const buttons = (type === 'pointerup' || type === 'pointercancel') ? 0 : 1;
              const ev = { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'mouse', isPrimary: true, button: 0, buttons: buttons, clientX: cx, clientY: cy };
              if (!o.noCoords) { ev.screenX = sx; ev.screenY = sy; }
              return await qjs('(function(){ var b=document.getElementById("qn-ball"); b.dispatchEvent(new PointerEvent(' + JSON.stringify(type) + ',' + JSON.stringify(ev) + ')); return true; })()');
            }

            try {
              check(rc46Installed === true, 'RC46 主进程插桩：球窗口 setBounds/setPosition/setSize 与 move 事件可观测（用于断言切换期间球窗口不被移动）', JSON.stringify({ installed: rc46Installed }));
              await mjs('window.api.setUiSettings({motion:"standard"})');
              await waitFor(async () => (await pjs('document.documentElement.getAttribute("data-motion")')) === 'standard', 'RC46 起始确保 standard 动效', 3000);
              await switchTabReal('note');
              await ensurePanelClosed();
              await waitTransition('RC46 初始关闭面板');
              const rc46BallInst = await bjs(rc46BallInstallCode);
              const rc46PanelInst = await pjs(rc46PanelInstallCode);
              check(rc46BallInst && rc46BallInst.ok === true && rc46BallInst.qn === true && rc46PanelInst && rc46PanelInst.ok === true && rc46PanelInst.sync === 'function' && rc46PanelInst.end === 'function',
                'RC46 渲染层探针安装：球窗口 rAF 采样（__rc46ball）+ 面板窗口 rAF/__qnSyncApply/__qnEndTransition 采样（__rc46panel）', JSON.stringify({ ball: rc46BallInst, panel: rc46PanelInst }));
              const wa46 = (qn.getDebugState().layout && qn.getDebugState().layout.workArea) || { x: 0, y: 0, width: 1920, height: 1040 };
              const W46 = 108;
              const mx46 = wa46.x + Math.round((wa46.width - W46) / 2);
              const my46 = wa46.y + Math.round((wa46.height - W46) / 2);
              const cx46 = wa46.x + wa46.width - W46;
              const cy46 = wa46.y + wa46.height - W46;
              const rc46Positions = [
                { name: '左上角', x: wa46.x, y: wa46.y },
                { name: '右上角', x: cx46, y: wa46.y },
                { name: '左下角', x: wa46.x, y: cy46 },
                { name: '右下角', x: cx46, y: cy46 },
                { name: '上边中点', x: mx46, y: wa46.y },
                { name: '下边中点', x: mx46, y: cy46 },
                { name: '左边中点', x: wa46.x, y: my46 },
                { name: '右边中点', x: cx46, y: my46 },
                { name: '屏幕中心', x: mx46, y: my46 }
              ];
              const rc46MatrixEvidence = [];
              for (let pi = 0; pi < rc46Positions.length; pi++) {
                const pos = rc46Positions[pi];
                await rc46ParkCursorAway({ x: pos.x, y: pos.y, width: W46, height: W46 });
                const curP = qn.getDebugState().ballPos;
                if (curP.x !== pos.x || curP.y !== pos.y) await syntheticDrag(pos.x - curP.x, pos.y - curP.y);
                await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === pos.x && d.ballPos.y === pos.y && d.windowBounds && d.windowBounds.x === pos.x && d.windowBounds.y === pos.y && d.windowBounds.width === 108 && d.windowBounds.height === 108 && !d.switching && !d.pendingBounds; }, 'RC46 移动球到 ' + pos.name, 5000);
                await ensurePanelClosed();
                /* 详情退出后会回到进入详情前的页签（快捷打开）；每个位置开始前把页签复位到速记，保证打开面板时聚焦断言（qn-note-input）有效 */
                if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                const wantOpen = rc46WantLayout(pos, true);
                const wantClosed = rc46WantLayout(pos, false);
                const tOpen = await rc46Trace(async () => { await rc46TogglePanel(true); }, 'RC46 ' + pos.name + ' 打开面板');
                const aOpen = rc46Audit(tOpen, { open: true, want: wantOpen, side: wantOpen.side, phase: 'open', focusCheck: true });
                const tTab = await rc46Trace(async () => { await switchTabReal('open'); }, 'RC46 ' + pos.name + ' 切页签');
                const aTab = rc46Audit(tTab, { open: true, want: wantOpen, side: wantOpen.side, tab: 'open', detailStart: false, detailEnd: false, noTransition: true, phase: 'tab' });
                const tDetIn = await rc46Trace(async () => { await qjs('window.__qn.openDetail(' + JSON.stringify(winRel(A_MAIN_REL)) + ', "note"); true'); await sleep(160); }, 'RC46 ' + pos.name + ' 进入详情');
                const aDetIn = rc46Audit(tDetIn, { open: true, want: wantOpen, side: wantOpen.side, detailStart: false, detailEnd: true, noTransition: true, phase: 'detail-in' });
                const tDetOut = await rc46Trace(async () => { await qjs('document.getElementById("qn-detail-back").click(); true'); await sleep(160); }, 'RC46 ' + pos.name + ' 退出详情');
                const aDetOut = rc46Audit(tDetOut, { open: true, want: wantOpen, side: wantOpen.side, detailStart: true, detailEnd: false, noTransition: true, phase: 'detail-out' });
                const tClose = await rc46Trace(async () => { await rc46TogglePanel(false); }, 'RC46 ' + pos.name + ' 收起面板');
                const aClose = rc46Audit(tClose, { open: false, want: wantClosed, side: wantClosed.side, phase: 'close' });
                const posOk = aOpen.ok && aTab.ok && aDetIn.ok && aDetOut.ok && aClose.ok;
                rc46MatrixEvidence.push({
                  pos: pos.name, ball: { x: pos.x, y: pos.y }, panelSide: wantOpen.side, ok: posOk,
                  open: { ok: aOpen.ok, ballWin: tOpen.after.ball, ballRect: aOpen.ballRect, wrapRect: aOpen.wrapRect, opacity: aOpen.ballOpacity, vis: aOpen.ballVis, anim: aOpen.ballAnim, panelWin: aOpen.panelWinAfter, panelLocal: aOpen.panelLocal, gap: aOpen.gap, samples: aOpen.samples, flags: aOpen.flags, bad: aOpen.bad },
                  tab: { ok: aTab.ok, tab: aTab.tab, flags: aTab.flags, bad: aTab.bad },
                  detailIn: { ok: aDetIn.ok, flags: aDetIn.flags, bad: aDetIn.bad },
                  detailOut: { ok: aDetOut.ok, flags: aDetOut.flags, bad: aDetOut.bad },
                  close: { ok: aClose.ok, ballWin: tClose.after.ball, panelVisible: tClose.dbgAfter.panelWindowVisible, flags: aClose.flags, bad: aClose.bad }
                });
                check(aOpen.ok === true, 'RC46 ' + pos.name + '（球窗 x=' + pos.x + ',y=' + pos.y + '，面板 ' + wantOpen.side + ' 侧）：打开面板全程球窗口屏幕坐标不变（108×108 位于 ' + pos.x + ',' + pos.y + '）、球可见 opacity=1 无隐藏/淡入/缩放、球窗口无 setBounds/setPosition/move；面板窗口=layout.panelWindow、面板局部 (38,24,360,' + wantOpen.panel.height + ')、与球可视边相距 ' + aOpen.gap + 'px、位于工作区内；面板窗口内无悬浮球元素', JSON.stringify({ ok: aOpen.ok, pos, evidence: aOpen }));
                check(aTab.ok === true, 'RC46 ' + pos.name + '：切页签（速记→快捷打开）全程球窗口不动、球 opacity=1 无动画、面板窗口 bounds 不变、面板内无悬浮球元素', JSON.stringify({ ok: aTab.ok, evidence: aTab }));
                check(aDetIn.ok === true, 'RC46 ' + pos.name + '：进入详情全程球窗口不动、球 opacity=1 无动画、面板窗口 bounds 不变、面板内无悬浮球元素', JSON.stringify({ ok: aDetIn.ok, evidence: aDetIn }));
                check(aDetOut.ok === true, 'RC46 ' + pos.name + '：退出详情全程球窗口不动、球 opacity=1 无动画、面板窗口 bounds 不变、面板内无悬浮球元素', JSON.stringify({ ok: aDetOut.ok, evidence: aDetOut }));
                check(aClose.ok === true, 'RC46 ' + pos.name + '：收起面板全程球窗口保持原位 108×108 不动、球 opacity=1 无动画、面板窗口隐藏且 DOM 隐藏（无角落残影/回弹）', JSON.stringify({ ok: aClose.ok, evidence: aClose }));
              }
              details.rc46Matrix = rc46MatrixEvidence;

              /* ---- RC46 复核 P1-1（main 100% 分支）：面板打开态 / 关闭态 refresh(true) 连续多次不触发切换动画、不移动球窗口 ----
               * 旧实现每次 commit 都 setBounds 球窗口；面板打开时 refresh(true) 以 getBounds() 严格相等判 panelDiffer，恒判 true →
               * 重放 is-switching（opacity 0）+ is-enter 0.18s 淡入（保存等触发 refresh 时整面板闪一下）。 */
              {
                await rc46ParkCursorAway(ballWindow().getBounds());
                await ensurePanelOpen();
                await waitTransition('RC46 refresh 用例前打开面板');
                if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                const refPos = Object.assign({}, qn.getDebugState().ballPos);
                const refWantOpen = rc46WantLayout(refPos, true);
                const refWantClosed = rc46WantLayout(refPos, false);
                const refPre = qn.getDebugState();
                const refOpenPreTr = await pjs('window.__qn.transition()');
                const tRefOpen = await rc46Trace(async () => { for (let i = 0; i < 4; i++) { qn.refresh(true); await sleep(90); } }, 'RC46 打开态 refresh(true) x4');
                const aRefOpen = rc46Audit(tRefOpen, { open: true, want: refWantOpen, side: refWantOpen.side, noTransition: true, phase: 'refresh-open' });
                const refOpenPanelTr = await pjs('window.__qn.transition()');
                const refOpenBallTr = await bjs('window.__qn.transition()');
                check(aRefOpen.ok && tRefOpen.dbgAfter.transitionCount === refPre.transitionCount && tRefOpen.moves.length === 0 && tRefOpen.panelMoves.length === 0 &&
                  refOpenPanelTr.switching === false && refOpenPanelTr.syncApplyCount === refOpenPreTr.syncApplyCount && refOpenPanelTr.endTransitionCount === refOpenPreTr.endTransitionCount &&
                  refOpenPanelTr.panelHidden === false && refOpenPanelTr.panelOpacity === '1' && refOpenPanelTr.panelEnter === true && refOpenPanelTr.rootClass.indexOf('is-switching') < 0 &&
                  refOpenBallTr.ballOpacity === '1' && refOpenBallTr.ballVisibility === 'visible' && refOpenBallTr.ballAnimation === 'none' &&
                  boundsEq(tRefOpen.after.ball, refPre.windowBounds) && rectNear(tRefOpen.dbgAfter.panelWindowBounds, refWantOpen.panelWindow, 2),
                  'RC46 复核 P1-1（100%）：面板打开态连续 refresh(true)×4 不触发面板切换（transitionCount 不变、__qnSyncApply/__qnEndTransition 计数不变、无 is-switching、不重放 is-enter 淡入、面板 opacity 恒 1），球窗口 setBounds/setPosition/setSize 0 次且无 move 事件、bounds 不变，面板窗口无 setBounds 且 bounds 不变',
                  JSON.stringify({ ok: aRefOpen.ok, flags: aRefOpen.flags, bad: aRefOpen.bad, tc: [refPre.transitionCount, tRefOpen.dbgAfter.transitionCount], sync: [refOpenPreTr.syncApplyCount, refOpenPanelTr.syncApplyCount], end: [refOpenPreTr.endTransitionCount, refOpenPanelTr.endTransitionCount], moves: tRefOpen.moves.length, panelMoves: tRefOpen.panelMoves.length, ball: [refPre.windowBounds, tRefOpen.after.ball], panelTr: { switching: refOpenPanelTr.switching, hidden: refOpenPanelTr.panelHidden, op: refOpenPanelTr.panelOpacity, enter: refOpenPanelTr.panelEnter, rootClass: refOpenPanelTr.rootClass } }));
                await rc46TogglePanel(false);
                await waitTransition('RC46 refresh 用例后收起面板');
                const refPreClosed = qn.getDebugState();
                const tRefClosed = await rc46Trace(async () => { for (let i = 0; i < 3; i++) { qn.refresh(true); await sleep(90); } }, 'RC46 关闭态 refresh(true) x3');
                const aRefClosed = rc46Audit(tRefClosed, { open: false, want: refWantClosed, side: refWantClosed.side, noTransition: true, phase: 'refresh-closed' });
                check(aRefClosed.ok && tRefClosed.dbgAfter.transitionCount === refPreClosed.transitionCount && tRefClosed.moves.length === 0 && tRefClosed.panelMoves.length === 0 &&
                  tRefClosed.dbgAfter.panelWindowVisible === false && tRefClosed.dbgAfter.mode === 'closed' && boundsEq(tRefClosed.after.ball, refPreClosed.windowBounds),
                  'RC46 复核 P1-1（100%）：面板关闭态连续 refresh(true)×3 不触发切换（transitionCount 不变），球窗口 setBounds/setPosition/setSize 0 次且无 move 事件、bounds 不变，面板窗口保持隐藏且无 setBounds',
                  JSON.stringify({ ok: aRefClosed.ok, flags: aRefClosed.flags, bad: aRefClosed.bad, tc: [refPreClosed.transitionCount, tRefClosed.dbgAfter.transitionCount], moves: tRefClosed.moves.length, panelMoves: tRefClosed.panelMoves.length, ball: [refPreClosed.windowBounds, tRefClosed.after.ball], panelVisible: tRefClosed.dbgAfter.panelWindowVisible }));
              }

              /* ---- RC46 面板打开时拖动：球窗口=拖动目标，面板窗口/面板可视区实时跟随，状态保留；收起后拖动持久化 + 工作区夹取 ---- */
              await ensurePanelOpen();
              await waitTransition('RC46 拖拽前打开面板');
              if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
              await setTextarea('RC46 拖拽状态保留文本');
              await sleep(120);
              const dragStartDbg = qn.getDebugState();
              const dragStartPos = { x: dragStartDbg.ballPos.x, y: dragStartDbg.ballPos.y };
              const dragStartBounds = dragStartDbg.windowBounds;
              const sxD = dragStartBounds.x + 54, syD = dragStartBounds.y + 54;
              const halfDx = -90, halfDy = -45, fullDx = -180, fullDy = -90;
              const wantMidDrag = rc46WantLayout({ x: dragStartPos.x + halfDx, y: dragStartPos.y + halfDy }, true);
              const wantEndDrag = rc46WantLayout({ x: dragStartPos.x + fullDx, y: dragStartPos.y + fullDy }, true);
              check(wantMidDrag.side === 'right' && wantEndDrag.side === 'right' && wantMidDrag.ballPos.x === dragStartPos.x + halfDx && wantEndDrag.ballPos.x === dragStartPos.x + fullDx &&
                wantMidDrag.panelWindow.x === wantMidDrag.ballWindow.x + 64 && wantEndDrag.panelWindow.x === wantEndDrag.ballWindow.x + 64,
                'RC46 拖拽用例前置：目标位置在工作区内且面板保持右侧展开（不触发夹取/换边，面板窗口相对球窗口恒为 +64px）',
                JSON.stringify({ start: dragStartPos, mid: { ball: wantMidDrag.ballWindow, panel: wantMidDrag.panelWindow, side: wantMidDrag.side }, end: { ball: wantEndDrag.ballWindow, panel: wantEndDrag.panelWindow, side: wantEndDrag.side } }));
              await rc46Pointer('pointerdown', sxD, syD);
              await sleep(100);
              await rc46Pointer('pointermove', sxD + halfDx, syD + halfDy);
              await sleep(160);
              const midDragDbg = qn.getDebugState();
              const midDragPanel = await pjs('(function(){ var p=document.getElementById("qn-panel"); var r=p.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height), tab: window.__qn.tab(), value: document.getElementById("qn-note-input").value, panelHidden: p.hidden }; })()');
              check(midDragDbg.mode === 'open' && midDragDbg.panelOpen === true && midDragDbg.panelWindowVisible === true &&
                midDragDbg.windowBounds.x === wantMidDrag.ballWindow.x && midDragDbg.windowBounds.y === wantMidDrag.ballWindow.y && midDragDbg.windowBounds.width === 108 && midDragDbg.windowBounds.height === 108 &&
                midDragDbg.panelWindowBounds && rectNear(midDragDbg.panelWindowBounds, wantMidDrag.panelWindow, 1) &&
                midDragDbg.panelWindowBounds.x - midDragDbg.windowBounds.x === 64 &&
                midDragDbg.ballPos.x === dragStartPos.x && midDragDbg.ballPos.y === dragStartPos.y &&
                midDragPanel.panelHidden === false && midDragPanel.x === 38 && midDragPanel.y === 24 && midDragPanel.width === 360 && midDragPanel.tab === 'note' && midDragPanel.value === 'RC46 拖拽状态保留文本' &&
                midDragDbg.transitionCount === dragStartDbg.transitionCount,
                'RC46 面板打开时拖动（进行中）：球窗口实时跟随指针到 (' + wantMidDrag.ballWindow.x + ',' + wantMidDrag.ballWindow.y + ')，面板窗口同步跟随到对应 layout.panelWindow（与球窗口相对位移恒 +64px、面板局部仍 38,24,360，面板不隐藏、草稿/页签状态保留），不触发面板切换过渡（transitionCount 不变）',
                JSON.stringify({ mid: { ballWin: midDragDbg.windowBounds, panelWin: midDragDbg.panelWindowBounds, wantBallWin: wantMidDrag.ballWindow, wantPanelWin: wantMidDrag.panelWindow, ballPos: midDragDbg.ballPos }, dom: midDragPanel, trans: [dragStartDbg.transitionCount, midDragDbg.transitionCount] }));
              await rc46Pointer('pointermove', sxD + fullDx, syD + fullDy);
              await sleep(160);
              const midDrag2 = qn.getDebugState();
              check(midDrag2.windowBounds.x === wantEndDrag.ballWindow.x && midDrag2.windowBounds.y === wantEndDrag.ballWindow.y &&
                midDrag2.panelWindowVisible === true && rectNear(midDrag2.panelWindowBounds, wantEndDrag.panelWindow, 1) && midDrag2.ballPos.x === dragStartPos.x && midDrag2.ballPos.y === dragStartPos.y,
                'RC46 面板打开时拖动（继续到终点）：球窗口到 (' + wantEndDrag.ballWindow.x + ',' + wantEndDrag.ballWindow.y + ')，面板窗口跟随到 layout.panelWindow (' + wantEndDrag.panelWindow.x + ',' + wantEndDrag.panelWindow.y + ')，ballPos 尚未落盘',
                JSON.stringify({ ballWin: midDrag2.windowBounds, panelWin: midDrag2.panelWindowBounds, want: wantEndDrag.panelWindow }));
              await rc46Pointer('pointerup', sxD + fullDx, syD + fullDy);
              await waitTransition('RC46 面板打开时拖动结束');
              await sleep(160);
              const dragEndDbg = qn.getDebugState();
              const cfgDragOpen = ctx.readConfig();
              const dragEndDom = await pjs('(function(){ var p=document.getElementById("qn-panel"); var r=p.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height), tab: window.__qn.tab(), value: document.getElementById("qn-note-input").value, panelHidden: p.hidden }; })()');
              check(dragEndDbg.panelOpen === true && dragEndDbg.mode === 'open' && dragEndDbg.panelShownOpen === true && dragEndDbg.panelWindowVisible === true &&
                dragEndDbg.ballPos.x === wantEndDrag.ballPos.x && dragEndDbg.ballPos.y === wantEndDrag.ballPos.y &&
                dragEndDbg.windowBounds.x === wantEndDrag.ballWindow.x && dragEndDbg.windowBounds.y === wantEndDrag.ballWindow.y && dragEndDbg.windowBounds.width === 108 && dragEndDbg.windowBounds.height === 108 &&
                dragEndDbg.panelWindowBounds && rectNear(dragEndDbg.panelWindowBounds, wantEndDrag.panelWindow, 1) &&
                cfgDragOpen.quicknoteBallPos && cfgDragOpen.quicknoteBallPos.x === wantEndDrag.ballPos.x && cfgDragOpen.quicknoteBallPos.y === wantEndDrag.ballPos.y &&
                dragEndDom.panelHidden === false && dragEndDom.x === 38 && dragEndDom.y === 24 && dragEndDom.width === 360 && dragEndDom.tab === 'note' && dragEndDom.value === 'RC46 拖拽状态保留文本' &&
                dragEndDbg.transitionCount === dragStartDbg.transitionCount,
                'RC46 面板打开时拖动结束：球窗口位置=拖动目标 (' + wantEndDrag.ballWindow.x + ',' + wantEndDrag.ballWindow.y + ')、ballPos 与 config.quicknoteBallPos 持久化为 (' + wantEndDrag.ballPos.x + ',' + wantEndDrag.ballPos.y + ')、面板窗口跟随到 layout.panelWindow、面板保持展开且草稿/页签状态保留、未触发面板切换过渡（不闪一下）',
                JSON.stringify({ ballPos: dragEndDbg.ballPos, ballWin: dragEndDbg.windowBounds, panelWin: dragEndDbg.panelWindowBounds, want: { ballWin: wantEndDrag.ballWindow, panelWin: wantEndDrag.panelWindow, ballPos: wantEndDrag.ballPos }, saved: cfgDragOpen.quicknoteBallPos, dom: dragEndDom, trans: [dragStartDbg.transitionCount, dragEndDbg.transitionCount] }));
              /* ---- RC46 复核 P1-1：面板打开时 1 DIP 级小步拖动（+20→+21 DIP）不被吞：球窗口与面板窗口都跟随 +1 DIP、松手持久化、不触发切换过渡 ---- */
              {
                const dipStartDbg = qn.getDebugState();
                const dipSx = dipStartDbg.windowBounds.x + 54, dipSy = dipStartDbg.windowBounds.y + 54;
                const dipWant1 = rc46WantLayout({ x: dipStartDbg.ballPos.x + 20, y: dipStartDbg.ballPos.y }, true);
                const dipWant2 = rc46WantLayout({ x: dipStartDbg.ballPos.x + 21, y: dipStartDbg.ballPos.y }, true);
                await rc46Pointer('pointerdown', dipSx, dipSy);
                await sleep(70);
                await rc46Pointer('pointermove', dipSx + 20, dipSy);
                await sleep(150);
                const dipMid1 = qn.getDebugState();
                await rc46Pointer('pointermove', dipSx + 21, dipSy);
                await sleep(150);
                const dipMid2 = qn.getDebugState();
                check(dipStartDbg.panelOpen === true && dipStartDbg.windowBounds.x === dipWant1.ballWindow.x - 20 && dipStartDbg.windowBounds.y === dipWant1.ballWindow.y &&
                  dipWant2.ballWindow.x === dipWant1.ballWindow.x + 1 && dipWant2.panelWindow.x === dipWant1.panelWindow.x + 1 &&
                  dipMid1.windowBounds.x === dipWant1.ballWindow.x && dipMid1.panelWindowBounds && rectNear(dipMid1.panelWindowBounds, dipWant1.panelWindow, 1) &&
                  dipMid2.windowBounds.x === dipWant2.ballWindow.x && dipMid2.windowBounds.y === dipWant2.ballWindow.y && dipMid2.windowBounds.width === 108 && dipMid2.windowBounds.height === 108 &&
                  dipMid2.panelWindowBounds && rectNear(dipMid2.panelWindowBounds, dipWant2.panelWindow, 1) &&
                  dipMid1.ballPos.x === dipStartDbg.ballPos.x && dipMid2.ballPos.x === dipStartDbg.ballPos.x &&
                  dipMid1.transitionCount === dipStartDbg.transitionCount && dipMid2.transitionCount === dipStartDbg.transitionCount,
                  'RC46 复核 P1-1：面板打开时 1 DIP 级小步拖动（+20 → +21 DIP）不被吞：球窗口先到 +20 再到 +21（108×108），面板窗口同步跟随到对应 layout.panelWindow（相对位移恒 +64px），ballPos 尚未落盘、不触发切换过渡',
                  JSON.stringify({ start: { ballPos: dipStartDbg.ballPos, ballWin: dipStartDbg.windowBounds, panelWin: dipStartDbg.panelWindowBounds }, want1: { ball: dipWant1.ballWindow, panel: dipWant1.panelWindow }, want2: { ball: dipWant2.ballWindow, panel: dipWant2.panelWindow }, mid1: { ballWin: dipMid1.windowBounds, panelWin: dipMid1.panelWindowBounds }, mid2: { ballWin: dipMid2.windowBounds, panelWin: dipMid2.panelWindowBounds } }));
                await rc46Pointer('pointerup', dipSx + 21, dipSy);
                await waitTransition('RC46 面板打开时 1 DIP 拖动结束');
                await sleep(160);
                const dipEndDbg = qn.getDebugState();
                const dipEndCfg = ctx.readConfig();
                const dipEndPanel = await pjs('(function(){ var p=document.getElementById("qn-panel"); return { panelHidden: p.hidden, tab: window.__qn.tab(), value: document.getElementById("qn-note-input").value }; })()');
                check(dipEndDbg.panelOpen === true && dipEndDbg.mode === 'open' && dipEndDbg.panelWindowVisible === true &&
                  dipEndDbg.ballPos.x === dipWant2.ballPos.x && dipEndDbg.ballPos.y === dipWant2.ballPos.y &&
                  dipEndDbg.windowBounds.x === dipWant2.ballWindow.x && dipEndDbg.windowBounds.y === dipWant2.ballWindow.y && dipEndDbg.windowBounds.width === 108 && dipEndDbg.windowBounds.height === 108 &&
                  dipEndDbg.panelWindowBounds && rectNear(dipEndDbg.panelWindowBounds, dipWant2.panelWindow, 1) &&
                  dipEndCfg.quicknoteBallPos && dipEndCfg.quicknoteBallPos.x === dipWant2.ballPos.x && dipEndCfg.quicknoteBallPos.y === dipWant2.ballPos.y &&
                  dipEndPanel.panelHidden === false && dipEndPanel.tab === 'note' && dipEndPanel.value === 'RC46 拖拽状态保留文本' &&
                  dipEndDbg.transitionCount === dipStartDbg.transitionCount,
                  'RC46 复核 P1-1：面板打开时 1 DIP 小步拖动结束（+21 DIP）：球窗口/ballPos/config.quicknoteBallPos 精确到 (' + dipWant2.ballPos.x + ',' + dipWant2.ballPos.y + ')（1 DIP 变化不被吞），面板窗口跟随到 layout.panelWindow、面板保持展开且草稿/页签保留、未触发切换过渡',
                  JSON.stringify({ ballPos: dipEndDbg.ballPos, ballWin: dipEndDbg.windowBounds, panelWin: dipEndDbg.panelWindowBounds, want: { ballPos: dipWant2.ballPos, ballWin: dipWant2.ballWindow, panelWin: dipWant2.panelWindow }, saved: dipEndCfg.quicknoteBallPos, dom: dipEndPanel, trans: [dipStartDbg.transitionCount, dipEndDbg.transitionCount] }));
              }
              await setTextarea('');
              await ensurePanelClosed();
              await waitTransition('RC46 收起后拖拽前');
              const closedDragStart = qn.getDebugState();
              const cdx = 120, cdy = 60;
              await syntheticDrag(cdx, cdy);
              await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === closedDragStart.ballPos.x + cdx && d.ballPos.y === closedDragStart.ballPos.y + cdy && d.windowBounds.x === d.ballPos.x && !d.switching && !d.pendingBounds; }, 'RC46 关闭态拖动', 4000);
              const closedDragDbg = qn.getDebugState();
              const cfgClosedDrag = ctx.readConfig();
              const wantClosedDrag = { x: closedDragStart.ballPos.x + cdx, y: closedDragStart.ballPos.y + cdy };
              check(closedDragDbg.panelOpen === false && closedDragDbg.mode === 'closed' && closedDragDbg.panelWindowVisible === false &&
                closedDragDbg.ballPos.x === wantClosedDrag.x && closedDragDbg.ballPos.y === wantClosedDrag.y &&
                closedDragDbg.windowBounds.x === wantClosedDrag.x && closedDragDbg.windowBounds.y === wantClosedDrag.y && closedDragDbg.windowBounds.width === 108 && closedDragDbg.windowBounds.height === 108 &&
                cfgClosedDrag.quicknoteBallPos && cfgClosedDrag.quicknoteBallPos.x === wantClosedDrag.x && cfgClosedDrag.quicknoteBallPos.y === wantClosedDrag.y,
                'RC46 面板收起时拖动：球窗口移动 (+' + cdx + ',+' + cdy + ') 到 (' + wantClosedDrag.x + ',' + wantClosedDrag.y + ')，位置持久化到 config.quicknoteBallPos，面板窗口保持隐藏',
                JSON.stringify({ ballPos: closedDragDbg.ballPos, bounds: closedDragDbg.windowBounds, saved: cfgClosedDrag.quicknoteBallPos, panelVisible: closedDragDbg.panelWindowVisible }));
              await syntheticDrag(10000, 10000);
              await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.ballPos && d.windowBounds && d.windowBounds.x === d.ballPos.x && d.windowBounds.y === d.ballPos.y; }, 'RC46 拖出工作区夹取', 4000);
              const clampDbg = qn.getDebugState();
              const wantClamp = rc46WantLayout({ x: wa46.x + wa46.width - 108 + 10000, y: wa46.y + wa46.height - 108 + 10000 }, false);
              const waClamp = wantClamp.workArea;
              const cfgClamp46 = ctx.readConfig();
              check(clampDbg.ballPos.x === wantClamp.ballPos.x && clampDbg.ballPos.y === wantClamp.ballPos.y &&
                clampDbg.windowBounds.x === wantClamp.ballWindow.x && clampDbg.windowBounds.y === wantClamp.ballWindow.y &&
                clampDbg.panelWindowVisible === false && cfgClamp46.quicknoteBallPos && cfgClamp46.quicknoteBallPos.x === wantClamp.ballPos.x && cfgClamp46.quicknoteBallPos.y === wantClamp.ballPos.y &&
                wantClamp.ballWindow.x >= waClamp.x && wantClamp.ballWindow.y >= waClamp.y && wantClamp.ballWindow.x + 108 <= waClamp.x + waClamp.width && wantClamp.ballWindow.y + 108 <= waClamp.y + waClamp.height,
                'RC46 拖出工作区右下角：球位置被夹回球所在显示器工作区边缘 (' + wantClamp.ballPos.x + ',' + wantClamp.ballPos.y + ') 并持久化，面板窗口保持隐藏',
                JSON.stringify({ got: clampDbg.ballPos, want: wantClamp.ballPos, bounds: clampDbg.windowBounds, saved: cfgClamp46.quicknoteBallPos, wa: waClamp }));
              await ensurePanelOpen();
              await waitTransition('RC46 夹取位置打开面板');
              const clampOpenDbg = qn.getDebugState();
              const wantClampOpen = rc46WantLayout(wantClamp.ballPos, true);
              const waClampOpen = wantClampOpen.workArea;
              check(clampOpenDbg.panelOpen === true && clampOpenDbg.panelWindowVisible === true &&
                clampOpenDbg.windowBounds.x === wantClampOpen.ballWindow.x && clampOpenDbg.windowBounds.y === wantClampOpen.ballWindow.y &&
                clampOpenDbg.windowBounds.width === 108 && clampOpenDbg.windowBounds.height === 108 &&
                rectNear(clampOpenDbg.panelWindowBounds, wantClampOpen.panelWindow, 2) && wantClampOpen.side === 'left' &&
                wantClampOpen.panelWindow.x >= waClampOpen.x && wantClampOpen.panelWindow.y >= waClampOpen.y && wantClampOpen.panelWindow.x + wantClampOpen.panelWindow.width <= waClampOpen.x + waClampOpen.width && wantClampOpen.panelWindow.y + wantClampOpen.panelWindow.height <= waClampOpen.y + waClampOpen.height,
                'RC46 工作区夹取：球在右下边缘打开面板时球窗口不动（=夹取位置），面板窗口向左展开且完整位于球所在显示器工作区内（layout.panelWindow=' + JSON.stringify(wantClampOpen.panelWindow) + '）',
                JSON.stringify({ ballWin: clampOpenDbg.windowBounds, panelWin: clampOpenDbg.panelWindowBounds, want: wantClampOpen.panelWindow, wa: waClampOpen }));
              await ensurePanelClosed();
              await waitTransition('RC46 夹取验证后收起');

              /* ---- RC46 复核 P2-2：pointercancel / 带 (0,0) 占位坐标的 pointerup / 主进程 dragEnd({0,0}) 不把球甩到工作区原点 (0,0) ----
               * 球先移到 (1200,600)，渲染层派发 pointerdown → move(+30,+15) → move(+60,+30)（球窗口在 (1260,630)），
               * 随后 pointercancel 不带 screenX/screenY（默认 0，模拟 Chromium 触摸取消 / 合成取消事件）→ 球必须停在最后拖动位置 (1260,630)
               * （ballPos/窗口/config 均不是 (0,0)），且取消后 100ms 内的 click 被抑制、不 toggle 面板；
               * 再测 pointerup 带 (0,0) 占位坐标 → 回退最后已知坐标停在 (1290,645)；最后测主进程 handleDragEnd 收到 {screenX:0,screenY:0} 的防御分支 → 停在最后 move 位置 (1310,655)。 */
              {
                await ensurePanelClosed();
                await waitTransition('RC46 pointercancel 用例前收起');
                const pcSeed = qn.getDebugState();
                await syntheticDrag(1200 - pcSeed.ballPos.x, 600 - pcSeed.ballPos.y);
                await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === 1200 && d.ballPos.y === 600 && d.windowBounds && d.windowBounds.x === 1200 && d.windowBounds.y === 600 && d.windowBounds.width === 108 && d.windowBounds.height === 108 && !d.switching && !d.pendingBounds; }, 'RC46 pointercancel 用例：球移到 (1200,600)', 5000);
                const pcPre = qn.getDebugState();
                await rc46Pointer('pointerdown', 1254, 654);
                await sleep(70);
                await rc46Pointer('pointermove', 1284, 669);
                await sleep(90);
                await rc46Pointer('pointermove', 1314, 684);
                await sleep(140);
                const pcMid = qn.getDebugState();
                await bjs('(function(){ var b=document.getElementById("qn-ball"); b.dispatchEvent(new PointerEvent("pointercancel",{bubbles:true,cancelable:true,pointerId:77,pointerType:"mouse",isPrimary:true,button:0,buttons:0,clientX:54,clientY:54})); b.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true})); return true; })()');
                await sleep(320);
                const pcAfter = qn.getDebugState();
                const pcCfg = ctx.readConfig();
                check(pcMid.windowBounds.x === 1260 && pcMid.windowBounds.y === 630 && pcMid.ballPos.x === 1200 && pcMid.ballPos.y === 600 &&
                  pcAfter.panelOpen === false && pcAfter.mode === 'closed' && pcAfter.panelWindowVisible === false &&
                  pcAfter.ballPos.x === 1260 && pcAfter.ballPos.y === 630 && !(pcAfter.ballPos.x === 0 && pcAfter.ballPos.y === 0) &&
                  pcAfter.windowBounds.x === 1260 && pcAfter.windowBounds.y === 630 && pcAfter.windowBounds.width === 108 && pcAfter.windowBounds.height === 108 &&
                  pcCfg.quicknoteBallPos && pcCfg.quicknoteBallPos.x === 1260 && pcCfg.quicknoteBallPos.y === 630 && !(pcCfg.quicknoteBallPos.x === 0 && pcCfg.quicknoteBallPos.y === 0) &&
                  pcAfter.transitionCount === pcPre.transitionCount && !pcAfter.switching && !pcAfter.pendingBounds,
                  'RC46 复核 P2-2：拖动中 pointercancel（默认 screenX/screenY=0，不带动坐标）→ 球停在最后拖动位置 (1260,630)（ballPos/窗口/config.quicknoteBallPos 均为 1260,630，不是 (0,0)），pointercancel 后 100ms 内的 click 被抑制不 toggle 面板（transitionCount 不变、面板保持关闭）',
                  JSON.stringify({ pre: { ballPos: pcPre.ballPos, bounds: pcPre.windowBounds }, mid: { ballPos: pcMid.ballPos, bounds: pcMid.windowBounds }, after: { ballPos: pcAfter.ballPos, bounds: pcAfter.windowBounds, panelOpen: pcAfter.panelOpen, tc: pcAfter.transitionCount, preTc: pcPre.transitionCount }, saved: pcCfg.quicknoteBallPos }));
                const puPre = qn.getDebugState();
                await rc46Pointer('pointerdown', 1314, 684);
                await sleep(60);
                await rc46Pointer('pointermove', 1344, 699);
                await sleep(120);
                await rc46Pointer('pointerup', 0, 0, { noCoords: true });
                await sleep(300);
                const puAfter = qn.getDebugState();
                const puCfg = ctx.readConfig();
                check(puPre.ballPos.x === 1260 && puPre.ballPos.y === 630 &&
                  puAfter.ballPos.x === 1290 && puAfter.ballPos.y === 645 && !(puAfter.ballPos.x === 0 && puAfter.ballPos.y === 0) &&
                  puAfter.windowBounds.x === 1290 && puAfter.windowBounds.y === 645 && puAfter.windowBounds.width === 108 && puAfter.windowBounds.height === 108 &&
                  puCfg.quicknoteBallPos && puCfg.quicknoteBallPos.x === 1290 && puCfg.quicknoteBallPos.y === 645 &&
                  puAfter.panelOpen === false && !puAfter.switching && !puAfter.pendingBounds,
                  'RC46 复核 P2-2：pointerup 带 (0,0) 占位坐标（不带 screenX/screenY）→ 渲染层回退最后已知 move 坐标，球停在 (1290,645)（ballPos/窗口/config 均为 1290,645，不是 (0,0)），面板保持关闭',
                  JSON.stringify({ pre: { ballPos: puPre.ballPos, bounds: puPre.windowBounds }, after: { ballPos: puAfter.ballPos, bounds: puAfter.windowBounds }, saved: puCfg.quicknoteBallPos }));
                /* 主进程 handleDragEnd 防御：收到 {screenX:0,screenY:0} 且起始点非 (0,0) → 回退 lastDx/lastDy */
                await bjs('(function(){ window.qnApi.dragStart({ screenX: 1344, screenY: 699 }); window.qnApi.dragMove({ screenX: 1364, screenY: 709 }); window.qnApi.dragEnd({ screenX: 0, screenY: 0 }); return true; })()');
                await sleep(340);
                const ctlAfter = qn.getDebugState();
                const ctlCfg = ctx.readConfig();
                check(ctlAfter.ballPos.x === 1310 && ctlAfter.ballPos.y === 655 && !(ctlAfter.ballPos.x === 0 && ctlAfter.ballPos.y === 0) &&
                  ctlAfter.windowBounds.x === 1310 && ctlAfter.windowBounds.y === 655 && ctlAfter.windowBounds.width === 108 && ctlAfter.windowBounds.height === 108 &&
                  ctlCfg.quicknoteBallPos && ctlCfg.quicknoteBallPos.x === 1310 && ctlCfg.quicknoteBallPos.y === 655 &&
                  ctlAfter.panelOpen === false && !ctlAfter.switching && !ctlAfter.pendingBounds,
                  'RC46 复核 P2-2：主进程 handleDragEnd 防御：直接收到 dragEnd({screenX:0,screenY:0}) 且起始点非 (0,0) → 视为无效占位坐标，回退最后一次 move 位移（+20,+10），球停在 (1310,655) 而不是被夹到 (0,0)，持久化 config.quicknoteBallPos=(1310,655)',
                  JSON.stringify({ after: { ballPos: ctlAfter.ballPos, bounds: ctlAfter.windowBounds }, saved: ctlCfg.quicknoteBallPos }));
              }

              /* ---- RC46 快速连续开关（12ms 间隔 7 次 toggle，不等待中间切换）：无状态串扰、球窗口不被移动、最终状态一致 ---- */
              const rapidPreDbg = qn.getDebugState();
              const rapidPos = { x: rapidPreDbg.ballPos.x, y: rapidPreDbg.ballPos.y };
              rc46Moves.length = 0;
              rc46MoveEvents = [];
              for (let ri = 0; ri < 7; ri++) { tray.triggerActiveShortcut(); await sleep(12); }
              await sleep(140);
              await waitFor(() => { const d = qn.getDebugState(); return d.switching === false && d.pendingBounds === false && d.panelOpen === true && d.panelShownOpen === true; }, 'RC46 快速切换收敛', 8000);
              await waitTransition('RC46 快速切换完成');
              await sleep(120);
              const rapidDbg = qn.getDebugState();
              const rapidPanelTr = await qjs('window.__qn.transition()');
              const rapidBallTr = await bjs('window.__qn.transition()');
              const rapidWant = rc46WantLayout(rapidPos, true);
              const rapidMovesBad = rc46Moves.slice();
              const rapidMoveEvBad = rc46MoveEvents.filter(m => Math.abs(m.x - rapidPos.x) > 1 || Math.abs(m.y - rapidPos.y) > 1 || Math.abs(m.w - 108) > 1 || Math.abs(m.h - 108) > 1);
              const rapidWc = winTitleCounts(rapidDbg);
              const rapidWinOk = rapidWc.ball === 1 && rapidWc.panel === 1 && rapidWc.strip === (rapidDbg.strip && rapidDbg.strip.exists ? 1 : 0);
              check(rapidDbg.panelOpen === true && rapidDbg.mode === 'open' && rapidDbg.panelWindowVisible === true && rapidDbg.panelShownOpen === true && rapidWinOk &&
                rapidDbg.ballPos.x === rapidPos.x && rapidDbg.ballPos.y === rapidPos.y &&
                rapidDbg.windowBounds.x === rapidPos.x && rapidDbg.windowBounds.y === rapidPos.y && rapidDbg.windowBounds.width === 108 && rapidDbg.windowBounds.height === 108 &&
                rapidDbg.panelWindowBounds && rectNear(rapidDbg.panelWindowBounds, rapidWant.panelWindow, 2) &&
                rapidPanelTr.switching === false && rapidPanelTr.panelHidden === false && rapidPanelTr.panelOpacity === '1' && rapidPanelTr.panelEnter === true &&
                rapidPanelTr.rootClass.indexOf('is-switching') < 0 && rapidPanelTr.ballElementCount === 0 &&
                rapidBallTr.ballOpacity === '1' && rapidBallTr.ballVisibility === 'visible' && rapidBallTr.ballAnimation === 'none' && rapidBallTr.ballWrapOpacity === '1' && rapidBallTr.ballWrapAnimation === 'none' &&
                rapidBallTr.rootScrollLeft === 0 && rapidBallTr.rootScrollTop === 0 && rapidBallTr.rootClass.indexOf('is-open') < 0 &&
                rapidMovesBad.length === 0 && rapidMoveEvBad.length === 0,
                'RC46 快速连续 7 次开关（12ms 间隔，不等待中间切换）：最终收敛在打开态（奇数），球窗口始终原位 108×108 不被 setBounds/setPosition 移动，面板窗口=layout.panelWindow，面板无 is-switching 残留且正常淡入、无悬浮球元素，球 opacity=1 无动画无滚动，球/面板窗口各 1 个',
                JSON.stringify({ panelOpen: rapidDbg.panelOpen, ballWin: rapidDbg.windowBounds, panelWin: rapidDbg.panelWindowBounds, wantPanelWin: rapidWant.panelWindow, panelTr: { switching: rapidPanelTr.switching, hidden: rapidPanelTr.panelHidden, op: rapidPanelTr.panelOpacity, enter: rapidPanelTr.panelEnter, rootClass: rapidPanelTr.rootClass }, ballTr: { op: rapidBallTr.ballOpacity, vis: rapidBallTr.ballVisibility, anim: rapidBallTr.ballAnimation, wrapOp: rapidBallTr.ballWrapOpacity, wrapAnim: rapidBallTr.ballWrapAnimation, rootClass: rapidBallTr.rootClass }, moves: rapidMovesBad, moveEvBad: rapidMoveEvBad, winTitles: rapidWc }));

              /* ---- RC46 休眠恢复 / 解锁（powerMonitor resume / unlock-screen）：重新夹取并按布局同步两窗口、重新置顶；球窗口不动 ---- */
              const prPreDbg = qn.getDebugState();
              rc46Moves.length = 0;
              rc46MoveEvents = [];
              try { electron.powerMonitor.emit('resume'); } catch (e) {}
              try { electron.powerMonitor.emit('unlock-screen'); } catch (e) {}
              await sleep(200);
              await waitTransition('RC46 休眠恢复/解锁后');
              const prDbg = qn.getDebugState();
              const prTr = await qjs('window.__qn.transition()');
              const prWant = rc46WantLayout(prPreDbg.ballPos, true);
              const prMovesBad = rc46Moves.slice();
              const prMoveEvBad = rc46MoveEvents.filter(m => Math.abs(m.x - prWant.ballWindow.x) > 1 || Math.abs(m.y - prWant.ballWindow.y) > 1 || Math.abs(m.w - 108) > 1 || Math.abs(m.h - 108) > 1);
              const prWc = winTitleCounts(prDbg);
              check(prPreDbg.panelOpen === true && prDbg.panelOpen === true && prDbg.mode === 'open' && prDbg.panelWindowVisible === true && prDbg.panelShownOpen === true &&
                prDbg.powerResumeCount === (prPreDbg.powerResumeCount || 0) + 2 &&
                prDbg.ballPos.x === prPreDbg.ballPos.x && prDbg.ballPos.y === prPreDbg.ballPos.y &&
                boundsEq(prDbg.windowBounds, prPreDbg.windowBounds) && prDbg.windowBounds.width === 108 && prDbg.windowBounds.height === 108 &&
                rectNear(prDbg.panelWindowBounds, prWant.panelWindow, 2) &&
                prWc.ball === 1 && prWc.panel === 1 && prWc.strip === (prDbg.strip && prDbg.strip.exists ? 1 : 0) &&
                prTr.switching === false && prTr.ballOpacity === '1' && prTr.ballVisibility === 'visible' && prTr.ballAnimation === 'none' && prTr.ballWrapEnter === false &&
                prTr.rootScrollLeft === 0 && prTr.rootScrollTop === 0 && prMovesBad.length === 0 && prMoveEvBad.length === 0,
                'RC46 休眠恢复 / 解锁（powerMonitor resume / unlock-screen）：重新按工作区夹取并按 layout.panelWindow 同步面板窗口、球窗口保持原位 108×108 不被 setBounds/setPosition/move，球 opacity=1 可见无动画、无滚动残留，球/面板窗口各 1 个',
                JSON.stringify({ pre: { ballPos: prPreDbg.ballPos, bounds: prPreDbg.windowBounds, powerResumeCount: prPreDbg.powerResumeCount, panelWin: prPreDbg.panelWindowBounds }, after: { ballPos: prDbg.ballPos, bounds: prDbg.windowBounds, powerResumeCount: prDbg.powerResumeCount, panelWin: prDbg.panelWindowBounds, panelVisible: prDbg.panelWindowVisible }, want: prWant.panelWindow, moves: prMovesBad, moveEvBad: prMoveEvBad, ballTr: { op: prTr.ballOpacity, vis: prTr.ballVisibility, anim: prTr.ballAnimation, rootClass: prTr.rootClass }, winTitles: prWc }));

              /* ---- RC46 减少动效：打开/收起无面板淡入、球窗口不移动不变暗 ---- */
              await mjs('window.api.setUiSettings({motion:"reduced"})');
              await waitFor(async () => (await pjs('document.documentElement.getAttribute("data-motion")')) === 'reduced' && (await bjs('document.documentElement.getAttribute("data-motion")')) === 'reduced', 'RC46 切换到 reduced-motion（两窗口同步）', 3000);
              await ensurePanelClosed();
              await waitTransition('RC46 reduced 基准关闭');
              const redWantOpen = rc46WantLayout(rapidPos, true);
              const tRedOpen = await rc46Trace(async () => { await rc46TogglePanel(true); }, 'RC46 reduced 打开面板');
              const aRedOpen = rc46Audit(tRedOpen, { open: true, want: redWantOpen, side: redWantOpen.side, reduced: true, phase: 'open', focusCheck: true });
              check(aRedOpen.ok === true, 'RC46 reduced-motion 打开面板：球窗口原位不动、球 opacity=1 无动画，面板不淡入（无 is-enter），面板窗口按布局显示、无悬浮球元素', JSON.stringify({ ok: aRedOpen.ok, evidence: aRedOpen }));
              const tRedClose = await rc46Trace(async () => { await rc46TogglePanel(false); }, 'RC46 reduced 收起面板');
              const aRedClose = rc46Audit(tRedClose, { open: false, want: redWantOpen, reduced: true, phase: 'close' });
              check(aRedClose.ok === true, 'RC46 reduced-motion 收起面板：球窗口原位不动、球 opacity=1 无动画，面板窗口隐藏', JSON.stringify({ ok: aRedClose.ok, evidence: aRedClose }));
              await mjs('window.api.setUiSettings({motion:"standard"})');
              await waitFor(async () => (await pjs('document.documentElement.getAttribute("data-motion")')) === 'standard' && (await bjs('document.documentElement.getAttribute("data-motion")')) === 'standard', 'RC46 恢复 standard 动效（两窗口同步）', 3000);

              /* ---- RC46 复核 P2-1（纯布局网格自检）：computeLayout 任意工作区 × 球位置下 panelVisual 不与 ballWindow 相交、面板窗口/可视区夹在工作区内 ---- */
              const gridAudit = rc46LayoutGridAudit();
              details.rc46LayoutGrid = gridAudit;
              check(gridAudit.badCount === 0 && gridAudit.cases > 1000 && gridAudit.horizontal > 0 && gridAudit.vertical > 0 &&
                gridAudit.fallback > 0 && gridAudit.minPanelH >= core.PANEL_MIN_H && gridAudit.minPanelH <= core.PANEL_H,
                'RC46 复核 P2-1 / N-1：computeLayout 全工作区网格自检（' + gridAudit.cases + ' 组 工作区×球位置：含 100% 2560×1400 / 125% 2048×1120 / 150% 1707×933 / 175% 1462×800 / 窄竖屏 800×1280 / 600×900 / 500×700 / 1024×768 / 880×620 / 879×620 / 768×432 / 负坐标副屏）：水平 ' + gridAudit.horizontal + ' 组（18px 可视间距、面板 12px 内边距控件区不与球窗口相交、与球窗口仅允许 6px 面板内边距重叠）、垂直 ' + gridAudit.vertical + ' 组（单侧可用高度 ≥ ' + core.PANEL_MIN_H + '，panelVisual 与球窗口严格不相交且在正上方/正下方）、水平回退 ' + gridAudit.fallback + ' 组（两侧水平空间不足且两侧剩余高度 < ' + core.PANEL_MIN_H + '，panelH 取工作区可用最大高度，选与球窗口重叠更小的一侧；其中 ' + gridAudit.fallbackContentOverlap + ' 组控件区与球窗口重叠由动态点击穿透承接）；全部 ' + gridAudit.cases + ' 组 panelH ≥ 可用下限 ' + core.PANEL_MIN_H + '（实测最小 ' + gridAudit.minPanelH + '）；panelWindow/panelVisual 均完整位于工作区，违约 ' + gridAudit.badCount + ' 组',
                JSON.stringify({ cases: gridAudit.cases, horizontal: gridAudit.horizontal, vertical: gridAudit.vertical, fallback: gridAudit.fallback, strictNoOverlap: gridAudit.strictNoOverlap, sliver6: gridAudit.sliver6, minPanelH: gridAudit.minPanelH, fallbackContentOverlap: gridAudit.fallbackContentOverlap, badCount: gridAudit.badCount, bad: gridAudit.bad }));

              /* ---- RC46 复核 P2-1（集成）：窄工作区 800×1280 + 球在 (346,500) → 垂直摆放（面板在球下方），panelVisual 与球窗口不相交；
               * 旧水平夹取方案 panelVisual=(402,524,360,620) 与球窗口 (346,500,108,108) 重叠 52×84 盖住 #qn-tab-note 左端、真实 OS 点击被球窗口吞掉。
               * 这里临时覆盖 screen 工作区（不改系统设置，结束后恢复），真实打开面板、切到快捷打开页，用真实 OS 鼠标点击 #qn-tab-note 左端（旧方案被盖住的坐标）验证切回速记页；
               * 若真实鼠标点击未命中（共享桌面不稳定）则降级 Electron sendInputEvent 并在结果中如实记录 realOk/fallbackOk。 ---- */
              {
                const origAllDisplaysN = screen.getAllDisplays;
                const origPrimaryDisplayN = screen.getPrimaryDisplay;
                const narrowWa = { x: 0, y: 0, width: 800, height: 1280 };
                try {
                  screen.getAllDisplays = function () {
                    return origAllDisplaysN.call(screen).map((d, i) => i === 0 ? Object.assign({}, d, { workArea: narrowWa }) : d);
                  };
                  screen.getPrimaryDisplay = function () {
                    return Object.assign({}, origPrimaryDisplayN.call(screen), { workArea: narrowWa });
                  };
                  await ensurePanelClosed();
                  await waitTransition('RC46 窄工作区前收起面板');
                  if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                  qn.refresh(true);
                  await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.width === 800 && d.layout.workArea.height === 1280; }, 'RC46 窄工作区 800×1280 生效', 5000);
                  const narrowCur = qn.getDebugState().ballPos;
                  if (narrowCur.x !== 346 || narrowCur.y !== 500) await syntheticDrag(346 - narrowCur.x, 500 - narrowCur.y);
                  await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === 346 && d.ballPos.y === 500 && d.windowBounds && d.windowBounds.x === 346 && d.windowBounds.y === 500 && d.windowBounds.width === 108 && d.windowBounds.height === 108 && !d.switching && !d.pendingBounds; }, 'RC46 窄工作区球移到 (346,500)', 5000);
                  const narrowWant = rc46WantLayout({ x: 346, y: 500 }, true);
                  const narrowBallRect = { x: 346, y: 500, w: 108, h: 108 };
                  const narrowPv = narrowWant.panelVisual, narrowPw = narrowWant.panelWindow;
                  const oldPv = { x: 402, y: 524, w: 360, h: 620 };
                  const oldOvlX = Math.min(oldPv.x + oldPv.w, 346 + 108) - Math.max(oldPv.x, 346);
                  const oldOvlY = Math.min(oldPv.y + oldPv.h, 500 + 108) - Math.max(oldPv.y, 500);
                  const narrowPvRect = { x: narrowPv.x, y: narrowPv.y, w: narrowPv.w, h: narrowPv.h };
                  check(narrowWant.side === 'bottom' && !rc46RectsIntersect(narrowPvRect, narrowBallRect) &&
                    narrowPv.y >= 500 + 108 && narrowPw.x >= 0 && narrowPw.y >= 0 && narrowPw.x + narrowPw.width <= 800 && narrowPw.y + narrowPw.height <= 1280 &&
                    oldOvlX === 52 && oldOvlY === 84,
                    'RC46 复核 P2-1：窄工作区 800×1280 + 球在 (346,500) → computeLayout 改为垂直摆放（side=bottom，面板在球窗口正下方），panelVisual ' + JSON.stringify(narrowPv) + ' 与球窗口 (346,500,108,108) 不相交，面板窗口 ' + JSON.stringify(narrowPw) + ' 完整位于工作区内；对照：旧水平夹取方案 panelVisual (402,524,360,620) 与球窗口重叠 52×84 盖住页签左端',
                    JSON.stringify({ side: narrowWant.side, pv: narrowPv, pw: narrowPw, ball: narrowBallRect, oldPv, oldOvlX, oldOvlY }));
                  await rc46TogglePanel(true);
                  await waitTransition('RC46 窄工作区打开面板');
                  if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                  await switchTabReal('open');
                  await sleep(120);
                  const narrowDbg = qn.getDebugState();
                  const narrowDom = await pjs('(function(){ var p=document.getElementById("qn-panel"); var pr=p.getBoundingClientRect(); var tn=document.getElementById("qn-tab-note"); var nr=tn?tn.getBoundingClientRect():null; var np=document.getElementById("qn-tab-panel-note"); var op=document.getElementById("qn-tab-panel-open"); return { panelHidden: p.hidden, tab: window.__qn.tab(), tabNote: nr?{left:Math.round(nr.left),top:Math.round(nr.top),width:Math.round(nr.width),height:Math.round(nr.height)}:null, tabOpenRect: (function(){ var e=document.getElementById("qn-tab-open"); var r=e?e.getBoundingClientRect():null; return r?{left:Math.round(r.left),top:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height)}:null; })(), notePanelHidden: np.hidden, openPanelHidden: op.hidden, innerW: window.innerWidth, innerH: window.innerHeight, tabText: tn?tn.textContent.trim():"" }; })()');
                  const narrowTr = await pjs('window.__qn.transition()');
                  const tabRect = narrowDom.tabNote || { left: 50, top: 36, width: 80, height: 28 };
                  const winLocalClick = { x: tabRect.left + 8, y: tabRect.top + Math.round(tabRect.height / 2) };
                  const clickScreen = { x: narrowDbg.panelWindowBounds.x + winLocalClick.x, y: narrowDbg.panelWindowBounds.y + winLocalClick.y };
                  const clickInBallWin = clickScreen.x >= narrowDbg.windowBounds.x && clickScreen.x < narrowDbg.windowBounds.x + 108 && clickScreen.y >= narrowDbg.windowBounds.y && clickScreen.y < narrowDbg.windowBounds.y + 108;
                  const oldClickScreen = { x: oldPv.x + (tabRect.left - 38) + 8, y: oldPv.y + (tabRect.top - 24) + Math.round(tabRect.height / 2) };
                  const oldClickInBallWin = oldClickScreen.x >= 346 && oldClickScreen.x < 454 && oldClickScreen.y >= 500 && oldClickScreen.y < 608;
                  const narrowPwDbg = narrowDbg.panelWindowBounds;
                  const geoOk = narrowDbg.panelOpen === true && narrowDbg.panelWindowVisible === true && narrowDbg.mode === 'open' &&
                    narrowDbg.layout && narrowDbg.layout.side === 'bottom' &&
                    narrowDbg.windowBounds.x === 346 && narrowDbg.windowBounds.y === 500 &&
                    rectNear(narrowPwDbg, narrowPw, 2) && narrowPwDbg.x >= 0 && narrowPwDbg.y >= 0 && narrowPwDbg.x + narrowPwDbg.width <= 800 && narrowPwDbg.y + narrowPwDbg.height <= 1280 &&
                    !rc46RectsIntersect(narrowPvRect, narrowBallRect) && !clickInBallWin && oldClickInBallWin &&
                    narrowDom.panelHidden === false && narrowDom.tab === 'open' &&
                    narrowDom.tabNote && narrowDom.tabNote.width > 30 && narrowDom.tabNote.height > 12 && narrowDom.tabText.indexOf('速记') >= 0 &&
                    narrowDom.notePanelHidden === true && narrowDom.openPanelHidden === false &&
                    narrowDom.innerW === 436 && narrowDom.innerH === narrowPw.height &&
                    narrowTr.panelHidden === false && narrowTr.switching === false && narrowTr.rootClass.indexOf('is-switching') < 0 &&
                    narrowDom.tabNote.left + narrowDom.tabNote.width <= narrowDom.innerW && narrowDom.tabNote.top + narrowDom.tabNote.height <= narrowDom.innerH;
                  await hideToastForShot();
                  /* 真实 OS 点击优先 + 光标稳定校验 + 外部干扰重试；仅当重试耗尽且每次都是被外部移走（interference=true）才回退 sendInputEvent 断言功能 */
                  const narrowVerifyNote = async () => { const t = await pjs('window.__qn.tab()'); return { ok: t === 'note', tab: t }; };
                  const realReq = await rc46OsClickRobust(clickScreen.x, clickScreen.y, narrowVerifyNote, { max: 10, settleMs: 300, panelClick: '窄工作区页签' });
                  let realOk = realReq.ok;
                  let narrowInterference = false, fallbackOk = false, fallbackInfo = null;
                  if (!realOk && realReq.interference) {
                    narrowInterference = true;
                    const pwN = panelWindow();
                    for (let i = 0; i < 3 && !fallbackOk; i++) {
                      const fc = await rc46SendInputClick(pwN, winLocalClick.x, winLocalClick.y);
                      await sleep(220);
                      let fv = null;
                      try { fv = await narrowVerifyNote(); if (fv.ok) fallbackOk = true; } catch (eFb) { fv = { ok: false, error: String(eFb && eFb.message || eFb).slice(0, 120) }; }
                      fallbackInfo = { attempt: i + 1, click: fc, verify: fv };
                    }
                  }
                  await sleep(160);
                  const narrowAfterDom = await grabDom();
                  const auditNarrow = await auditLayout('rc46-narrow');
                  const narrowAfterDbg = qn.getDebugState();
                  check(geoOk && (realOk || fallbackOk) && narrowAfterDom.activeTab === 'note' && narrowAfterDom.notePanelHidden === false && narrowAfterDom.openPanelHidden === true && narrowAfterDom.panelHidden === false &&
                    narrowAfterDbg.panelOpen === true && narrowAfterDbg.panelWindowVisible === true &&
                    auditNarrow.ok === true && auditNarrow.activeTab === 'note' && auditNarrow.panelNoVerticalOverflow === true && auditNarrow.panelNoHorizontalOverflow === true &&
                    auditNarrow.noteBoxWithinPanel === true && auditNarrow.textarea && auditNarrow.textarea.withinPanel === true &&
                    auditNarrow.panelRect.left === 38 && auditNarrow.panelRect.top === 24 && auditNarrow.panelRect.width === 360 && auditNarrow.panelRect.height === narrowPv.h,
                    'RC46 复核 P2-1：窄工作区 800×1280 打开面板：面板窗口=' + JSON.stringify(narrowPwDbg) + '（=layout.panelWindow ±2、完整夹在 800×1280 工作区内），面板局部 (38,24,360,' + narrowPv.h + ')、panelVisual ∩ 球窗口 = ∅、页签与速记内容完整可见；' +
                    (realOk ? '真实 OS 鼠标点击 #qn-tab-note 左端（屏幕 ' + clickScreen.x + ',' + clickScreen.y + '，旧方案此点被球窗口覆盖）成功切回速记页（真实路径，interference=false）' : (fallbackOk ? '真实 OS 鼠标点击 #qn-tab-note 左端（屏幕 ' + clickScreen.x + ',' + clickScreen.y + '）被外部光标干扰（interference=true，尝试 ' + realReq.attempts + ' 次、displaced=' + realReq.displaced + (realReq.osInputBlocked ? '、系统注入的点击被环境拦截' : '') + '），回退 Electron sendInputEvent 点击窗口局部 ' + winLocalClick.x + ',' + winLocalClick.y + ' 成功切回速记页' : '真实 OS 点击与 sendInputEvent 回退均未命中（真实失败：' + JSON.stringify(realReq.verdict || realReq.verify || realReq) + '）')) +
                    '，activeTab=note、速记页无溢出、textarea 完整在面板内',
                    JSON.stringify({ geoOk, realOk, fallbackOk, narrowInterference, realClickRes: realReq.verdict, realReq: { ok: realReq.ok, attempts: realReq.attempts, displaced: realReq.displaced, stableClicks: realReq.stableClicks, interference: realReq.interference, realFailure: realReq.realFailure, verify: realReq.verify }, fallbackInfo, clickScreen, oldClickScreen, oldClickInBallWin, clickInBallWin, winLocalClick, ballWin: narrowDbg.windowBounds, panelWin: narrowPwDbg, want: { side: narrowWant.side, pv: narrowPv, pw: narrowPw }, domBefore: narrowDom, domAfter: { activeTab: narrowAfterDom.activeTab, panelHidden: narrowAfterDom.panelHidden, notePanelHidden: narrowAfterDom.notePanelHidden, openPanelHidden: narrowAfterDom.openPanelHidden }, audit: { ok: auditNarrow.ok, over: auditNarrow.over, panelRect: auditNarrow.panelRect, textarea: auditNarrow.textarea } }));
                } finally {
                  screen.getAllDisplays = origAllDisplaysN;
                  screen.getPrimaryDisplay = origPrimaryDisplayN;
                  try { await ensurePanelClosed(); } catch (e) {}
                  try { qn.refresh(true); } catch (e) {}
                  await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.width === 2560; }, 'RC46 窄工作区恢复真实工作区', 5000).catch(() => {});
                  await sleep(160);
                }
              }

              /* ---- RC46 复核 N-1 / N-2 / N-3 / N-4：短高度工作区内容可用性（垂直下限 + 水平回退 + 紧凑层/输入框收缩/纵向滚动）、
               * 球窗口动态点击穿透与置顶守卫（真实 OS 鼠标命中/点击/拖动/z-order）、显示器变化事件重落位、拖拽中面板草稿布局 + appliedBallRect 成功后才更新。
               * 通过临时覆盖 screen.getAllDisplays / getPrimaryDisplay 模拟各工作区（不改系统设置，finally 恢复）。 ---- */
              {
                const origAllDisplaysShort = screen.getAllDisplays;
                const origPrimaryDisplayShort = screen.getPrimaryDisplay;
                const rc46ShortSetWa = (wa) => {
                  screen.getAllDisplays = function () {
                    return origAllDisplaysShort.call(screen).map((d, i) => i === 0 ? Object.assign({}, d, { workArea: wa }) : d);
                  };
                  screen.getPrimaryDisplay = function () {
                    return Object.assign({}, origPrimaryDisplayShort.call(screen), { workArea: wa });
                  };
                };
                const shortCases = [
                  { name: '819x574@(356,233)', wa: { x: 0, y: 0, width: 819, height: 574 }, pos: { x: 356, y: 233 }, expSide: 'left', expBranch: 'fallback', compact: false, osSwallow: true },
                  { name: '819x614@(356,253)', wa: { x: 0, y: 0, width: 819, height: 614 }, pos: { x: 356, y: 253 }, expSide: 'left', expBranch: 'fallback', compact: false, osSwallow: false },
                  { name: '819x614@(356,300)', wa: { x: 0, y: 0, width: 819, height: 614 }, pos: { x: 356, y: 300 }, expSide: 'left', expBranch: 'fallback', compact: false, osSwallow: false },
                  { name: '853x480@(372,186)', wa: { x: 0, y: 0, width: 853, height: 480 }, pos: { x: 372, y: 186 }, expSide: 'right', expBranch: 'fallback', compact: false, osSwallow: false, osTab: true },
                  { name: '768x432@(330,162)', wa: { x: 0, y: 0, width: 768, height: 432 }, pos: { x: 330, y: 162 }, expSide: 'right', expBranch: 'fallback', compact: true, osSwallow: true },
                  { name: '600x900@(246,396)', wa: { x: 0, y: 0, width: 600, height: 900 }, pos: { x: 246, y: 396 }, expSide: 'top', expBranch: 'vertical', compact: true, osSwallow: false }
                ];
                const shortResults = [];
                let n3Info = { ok: false };
                let n4Info = { ok: false };
                let n3Checked = false, n4Checked = false;
                try {
                  for (const c of shortCases) {
                    rc46ShortSetWa(c.wa);
                    await rc46TogglePanel(false);
                    await waitTransition('RC46 短高度收起面板 ' + c.name);
                    if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                    qn.refresh(true);
                    await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.width === c.wa.width && d.layout.workArea.height === c.wa.height; }, 'RC46 短高度工作区 ' + c.name + ' 生效', 5000);
                    const curShortPos = qn.getDebugState().ballPos;
                    if (curShortPos.x !== c.pos.x || curShortPos.y !== c.pos.y) await syntheticDrag(c.pos.x - curShortPos.x, c.pos.y - curShortPos.y);
                    await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === c.pos.x && d.ballPos.y === c.pos.y && d.windowBounds && d.windowBounds.x === c.pos.x && d.windowBounds.y === c.pos.y && d.windowBounds.width === 108 && d.windowBounds.height === 108 && !d.switching && !d.pendingBounds; }, 'RC46 短高度球移到 (' + c.pos.x + ',' + c.pos.y + ') ' + c.name, 5000);
                    await rc46TogglePanel(true);
                    await waitTransition('RC46 短高度打开面板 ' + c.name);
                    if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                    await sleep(180);
                    const want = rc46WantLayout(c.pos, true);
                    const dNote = qn.getDebugState();
                    const slNote = await pjs('window.__qn.shortLayout()');
                    await switchTabReal('open');
                    await sleep(130);
                    const slOpen = await pjs('window.__qn.shortLayout()');
                    const openScrollCheck = await pjs('(function(){ var el=document.getElementById("qn-open-scroll"); var before=el.scrollTop; el.scrollTop=24; var after=el.scrollTop; el.scrollTop=before; return { after: after, overflowY: getComputedStyle(el).overflowY, rows: document.querySelectorAll("#qn-open-list .qn-q-row").length }; })()');
                    await switchTabReal('outputs');
                    await sleep(130);
                    const slOut = await pjs('window.__qn.shortLayout()');
                    const outScrollCheck = await pjs('(function(){ var el=document.getElementById("qn-outputs-scroll"); if(!el) return { overflowY: "", canScroll: false }; var before=el.scrollTop; el.scrollTop=24; var after=el.scrollTop; el.scrollTop=before; return { after: after, overflowY: getComputedStyle(el).overflowY, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }; })()');
                    await switchTabReal('note');
                    await sleep(140);
                    const slNoteBack = await pjs('window.__qn.shortLayout()');
                    const noteScrollCheck = await pjs('(function(){ var el=document.getElementById("qn-tab-panel-note"); var before=el.scrollTop; el.scrollTop=12; var after=el.scrollTop; el.scrollTop=before; return { after: after, overflowY: getComputedStyle(el).overflowY, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }; })()');
                    const pwB = dNote.panelWindowBounds, bbB = dNote.windowBounds;
                    const pwInWa = !!(pwB && pwB.x >= c.wa.x && pwB.y >= c.wa.y && pwB.x + pwB.width <= c.wa.x + c.wa.width && pwB.y + pwB.height <= c.wa.y + c.wa.height);
                    const bbInWa = !!(bbB && bbB.x >= c.wa.x && bbB.y >= c.wa.y && bbB.x + bbB.width <= c.wa.x + c.wa.width && bbB.y + bbB.height <= c.wa.y + c.wa.height);
                    const floorMin = Math.min(core.PANEL_MIN_H, Math.max(180, c.wa.height - core.PANEL_SHADOW_PAD_TOP - core.PANEL_SHADOW_PAD_BOTTOM));
                    const geoOk = dNote.panelOpen === true && dNote.panelWindowVisible === true && dNote.mode === 'open' &&
                      want.branch === c.expBranch && want.side === c.expSide &&
                      dNote.layout && dNote.layout.branch === want.branch && dNote.layout.side === want.side &&
                      want.panel.height >= floorMin && want.panel.height >= core.PANEL_MIN_H &&
                      rectNear(pwB, want.panelWindow, 2) && pwInWa && bbInWa &&
                      dNote.appliedBallRect && rectNear(dNote.appliedBallRect, want.ballWindow, 1) &&
                      dNote.appliedPanelRect && rectNear(dNote.appliedPanelRect, want.panelWindow, 1);
                    const noteOk = Math.abs(slNote.panelH - want.panel.height) <= 1 && slNote.tier === (c.compact ? 'compact' : '') &&
                      slNote.activeTab === 'note' && slNote.tabBody && slNote.tabBody.visible && slNote.tabBody.rect.height >= 100 &&
                      slNote.noteBox && slNote.noteBox.visible &&
                      slNote.textarea && slNote.textarea.visible && slNote.textarea.rect.height >= 80 && slNote.textarea.withinPanel && slNote.textarea.withinInner &&
                      slNote.saveBtn && slNote.saveBtn.visible && slNote.saveBtn.withinPanel && slNote.saveBtn.withinInner && slNote.saveBtn.rect.height > 0 &&
                      slNote.recentSec && slNote.recentSec.visible && slNote.recentSec.rect.height > 0 &&
                      (slNote.tabBody.scrollable ? (noteScrollCheck.after > 0 && noteScrollCheck.overflowY === 'auto') : true) &&
                      slNoteBack.activeTab === 'note' && Math.abs(slNoteBack.panelH - want.panel.height) <= 1 && slNoteBack.textarea && slNoteBack.textarea.visible && slNoteBack.textarea.rect.height >= 80 && slNoteBack.textarea.withinPanel;
                    const openOk = slOpen.activeTab === 'open' && slOpen.openTabBody && slOpen.openTabBody.visible && slOpen.openTabBody.rect.height >= 80 &&
                      slOpen.openScroll && slOpen.openScroll.visible && slOpen.openScroll.rect.height >= 60 && slOpen.openScroll.clientHeight >= 60 &&
                      slOpen.openScroll.scrollable === true && slOpen.openScroll.scrollHeight > slOpen.openScroll.clientHeight &&
                      openScrollCheck.after > 0 && openScrollCheck.overflowY === 'auto' &&
                      slOpen.openFilters && slOpen.openFilters.visible && slOpen.openFilters.rect.height > 0 &&
                      slOpen.openScroll.rect.bottom <= slOpen.innerH + 0.5;
                    const outOk = slOut.activeTab === 'outputs' && slOut.outputsTabBody && slOut.outputsTabBody.visible && slOut.outputsTabBody.rect.height >= 60 &&
                      slOut.outputsScroll && slOut.outputsScroll.visible && slOut.outputsScroll.rect.height > 0 && slOut.outputsScroll.clientHeight > 0 &&
                      slOut.outputsScroll.rect.bottom <= slOut.innerH + 0.5 &&
                      ((outScrollCheck.overflowY === 'auto' || outScrollCheck.overflowY === 'scroll')) &&
                      (slOut.outputsScroll.scrollable ? outScrollCheck.after > 0 : true);
                    const metricsOk = geoOk && noteOk && openOk && outOk;
                    const rec = {
                      name: c.name, ok: metricsOk,
                      side: want.side, branch: want.branch, panelH: want.panel.height, panelWindow: pwB, ballWindow: bbB,
                      panelDomH: slNote.panelH, tier: slNote.tier, tabBody: slNote.tabBody && slNote.tabBody.rect, textarea: slNote.textarea && slNote.textarea.rect, saveBtn: slNote.saveBtn && slNote.saveBtn.rect,
                      recentSec: slNote.recentSec && slNote.recentSec.rect, noteTabScroll: noteScrollCheck,
                      open: { tabBody: slOpen.openTabBody && slOpen.openTabBody.rect, scroll: slOpen.openScroll && slOpen.openScroll.rect, scrollHeight: slOpen.openScroll && slOpen.openScroll.scrollHeight, clientHeight: slOpen.openScroll && slOpen.openScroll.clientHeight, scrollCheck: openScrollCheck, filters: slOpen.openFilters && slOpen.openFilters.rect },
                      outputs: { tabBody: slOut.outputsTabBody && slOut.outputsTabBody.rect, scroll: slOut.outputsScroll && slOut.outputsScroll.rect, scrollHeight: slOut.outputsScroll && slOut.outputsScroll.scrollHeight, clientHeight: slOut.outputsScroll && slOut.outputsScroll.clientHeight, scrollCheck: outScrollCheck },
                      flags: { geoOk, noteOk, openOk, outOk }
                    };
                    shortResults.push(rec);
                    check(metricsOk,
                      'RC46 复核 N-1：短高度 ' + c.name + ' 打开面板 —— layout side=' + want.side + ' branch=' + want.branch + ' panelH=' + want.panel.height + '（≥ 下限 ' + core.PANEL_MIN_H + '，面板窗口 ' + JSON.stringify(pwB) + ' 完整位于工作区内）；速记页 tab-body ' + (slNote.tabBody ? slNote.tabBody.rect.height : -1) + 'px > 0、输入框可见高 ' + (slNote.textarea ? slNote.textarea.rect.height : -1) + 'px（≥80 且在面板/窗口内）、保存按钮在面板/窗口内、最近备注区高 ' + (slNote.recentSec ? slNote.recentSec.rect.height : -1) + 'px；快捷打开页列表滚动区高 ' + (slOpen.openScroll ? slOpen.openScroll.rect.height : -1) + 'px 可滚动（scrollTop ' + openScrollCheck.after + '）、产出页列表滚动区高 ' + (slOut.outputsScroll ? slOut.outputsScroll.rect.height : -1) + 'px；内容区均不坍缩为 0' + (slNote.tier === 'compact' ? '（紧凑层 data-qn-h=compact）' : ''),
                      JSON.stringify(rec));

                    if (c.osSwallow) {
                      const bb = dNote.windowBounds, pw = dNote.panelWindowBounds;
                      const taR = slNoteBack.textarea.rect;
                      const bv = { x: bb.x + 24, y: bb.y + 24, w: 60, h: 60 };
                      let cand = null;
                      for (let ty = taR.top + 6; ty <= taR.bottom - 6 && !cand; ty += 6) {
                        for (let tx = taR.left + 6; tx <= taR.right - 6; tx += 4) {
                          const sx = pw.x + tx, sy = pw.y + ty;
                          const inWin = sx >= bb.x && sx < bb.x + 108 && sy >= bb.y && sy < bb.y + 108;
                          const inVis = sx >= bv.x && sx < bv.x + bv.w && sy >= bv.y && sy < bv.y + bv.h;
                          if (inWin && !inVis) { cand = { x: sx, y: sy, localX: tx, localY: ty }; break; }
                        }
                      }
                      const pwWin = panelWindow(), bwWin = ballWindow();
                      const ballHwnd = rc46HwndNum(bwWin), panelHwnd = rc46HwndNum(pwWin);
                      const ballCx = bb.x + 54, ballCy = bb.y + 54;
                      /* 0) 与光标无关的渲染层命中自检（真实 OS 命中与外部干扰回退路径都始终要求）：
                       *    球窗口可视 60×60 内 elementFromPoint 落在 #qn-ball；面板窗口在旧被吞坐标处 elementFromPoint 落在输入框（透明留边不吞面板 DOM 命中）。 */
                      const domBallHit = await bjs('(function(){ var el=document.elementFromPoint(54,54); var b=document.getElementById("qn-ball"); return { inBall: !!(el && b && (el===b || b.contains(el))), id: el && el.id || (el && el.tagName) || "" }; })()').catch(() => ({ inBall: false, id: '' }));
                      const domMarginHit = cand ? await pjs('(function(){ var el=document.elementFromPoint(' + cand.localX + ',' + cand.localY + '); var t=document.getElementById("qn-note-input"); return { inTextarea: !!(el && t && (el===t || t.contains(el))), id: el && el.id || (el && el.tagName) || "" }; })()').catch(() => ({ inTextarea: false, id: '' })) : { skipped: true };
                      const domHitOk = domBallHit.inBall === true && (cand ? domMarginHit.inTextarea === true : true);
                      /* 真实 OS 悬停命中：光标稳定停在 (x,y)（3 次采样）且 click-through 状态满足 pred、Win32 WindowFromPoint 命中期望窗口。
                       * 被外部移走 → displaced 重试（随机 120–250ms）；光标稳定但状态/命中不对 → realFailure（不回退、不掩盖缺陷）；重试耗尽且每次都被移走 → interference=true。 */
                      const osHover = async (x, y, pred, hitWant, maxN) => {
                        const lim = maxN || 12;
                        let attempts = 0, displaced = 0, condStable = 0, lastCt = null, lastSt = null;
                        const evalNow = () => {
                          const d = qn.getDebugState();
                          lastCt = d.ballClickThrough;
                          if (!pred(d.ballClickThrough)) return 'no';
                          lastSt = rc46Win32State(ballHwnd, panelHwnd, x, y);
                          if (!hitWant || (lastSt.ok && lastSt.hit === hitWant)) return 'ok';
                          return 'hit';
                        };
                        for (let i = 0; i < lim; i++) {
                          attempts += 1;
                          const mv = await rc46OsMoveStable(x, y, 3, 22);
                          if (!mv.ok) { displaced += 1; await sleep(rc46RandDelay()); continue; }
                          await sleep(70);
                          if (!rc46CursorAt(x, y, 2)) { displaced += 1; await sleep(rc46RandDelay()); continue; }
                          let r = evalNow();
                          if (r === 'ok') return { ok: true, via: 'os', attempts, displaced, clickThrough: lastCt, hit: lastSt, interference: false, realFailure: false };
                          if (r === 'no') {
                            await sleep(110);
                            if (!rc46CursorAt(x, y, 2)) { displaced += 1; await sleep(rc46RandDelay()); continue; }
                            r = evalNow();
                            if (r === 'ok') return { ok: true, via: 'os', attempts, displaced, clickThrough: lastCt, hit: lastSt, interference: false, realFailure: false };
                          }
                          condStable += 1;
                          if (condStable >= 2) return { ok: false, via: 'none', attempts, displaced, clickThrough: lastCt, hit: lastSt, interference: false, realFailure: true };
                          await sleep(rc46RandDelay());
                        }
                        return { ok: false, via: 'none', attempts, displaced, clickThrough: lastCt, hit: lastSt, interference: displaced > 0 && condStable === 0, realFailure: condStable > 0 };
                      };
                      /* 回退路径（仅 interference=true 时使用）：webContents.sendInputEvent 在窗口局部坐标点击 → 校验（重试 ≤ tries 次） */
                      const fallbackClick = async (winObj, lx, ly, verify, pre, tries) => {
                        let lastV = null, lastC = null, att = 0;
                        for (let i = 0; i < (tries || 3); i++) {
                          att += 1;
                          if (pre) { try { await pre(); } catch (eP) {} }
                          lastC = await rc46SendInputClick(winObj, lx, ly);
                          await sleep(210);
                          try { lastV = await verify(); } catch (eV) { lastV = { ok: false, error: String(eV && eV.message || eV).slice(0, 120) }; }
                          if (lastV && lastV.ok) return { ok: true, via: 'fallback', attempts: att, click: lastC, verify: lastV };
                        }
                        return { ok: false, via: 'none', attempts: att, click: lastC, verify: lastV };
                      };

                      /* 1) 光标移到球可视中心：穿透关闭（球可点/可拖），WindowFromPoint 命中球窗口顶层根 hwnd；悬停被干扰 → 回退路径由渲染层球心 elementFromPoint + WindowFromPoint + 后续点击/拖动回退断言 */
                      const sBallHover = await osHover(ballCx, ballCy, (ct) => ct.ignoring === false && ct.inside === true, ballHwnd, 12);
                      const sBallInterference = sBallHover.ok ? false : !!sBallHover.interference;
                      const stBall = rc46Win32State(ballHwnd, panelHwnd, ballCx, ballCy);
                      const sBallOk = domHitOk && stBall.ok && stBall.hit === ballHwnd && (sBallHover.ok || sBallInterference);
                      const sBallVia = sBallHover.ok ? 'os' : (sBallInterference ? 'fallback' : 'none');

                      /* 2) 光标移到旧被吞坐标（球窗口透明留边 ∩ 输入框 ∩ 球可视外）：穿透开启，WindowFromPoint 命中面板窗口根 hwnd；真实点击聚焦输入框（被干扰 → sendInputEvent 面板局部坐标点击回退） */
                      let marginRes = { skipped: !cand, via: 'none', interference: false };
                      if (cand) {
                        const blurTa = async () => { try { await pjs('(function(){ var t=document.getElementById("qn-note-input"); if (document.activeElement === t) t.blur(); return true; })()'); } catch (eBlurTa) {} };
                        const verifyFocus = async () => { const id = await pjs('document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : ""'); return { ok: id === 'qn-note-input', id: id || '' }; };
                        /* WindowFromPoint 命中面板根 hwnd 只在穿透实际开启（光标不在球可视内）时成立：悬停成功时直接取 osHover 在穿透开启瞬间的采样；
                         * 干扰回退时尽力在 ignoring=true 的瞬间补测，测不到则标记 skipped（此时由渲染层 domMarginHit + 回退点击聚焦断言）。 */
                        const tryMarginHit = async () => {
                          for (let i = 0; i < 4; i++) {
                            const ct0 = qn.getDebugState().ballClickThrough;
                            if (ct0 && ct0.ignoring === true && ct0.inside === false) {
                              const s = rc46Win32State(ballHwnd, panelHwnd, cand.x, cand.y);
                              if (s.ok && s.hit === panelHwnd) return s;
                            }
                            await sleep(60);
                          }
                          return { skipped: true, ok: false, hit: null };
                        };
                        const marginHover = await osHover(cand.x, cand.y, (ct) => ct.ignoring === true && ct.inside === false, panelHwnd, 12);
                        let stMargin = marginHover.ok ? (marginHover.hit && marginHover.hit.ok ? marginHover.hit : await tryMarginHit()) : null;
                        await blurTa();
                        await sleep(50);
                        let mVia = 'none', mInterference = false, mReq = null, mFb = null, mActive = '';
                        if (marginHover.ok) {
                          mReq = await rc46OsClickRobust(cand.x, cand.y, verifyFocus, { max: 10, settleMs: 180, panelClick: c.name + ' 输入框', cond: (ct) => ct.ignoring === true && ct.inside === false, beforeAttempt: async () => { await blurTa(); await sleep(40); } });
                          mActive = mReq.verify ? (mReq.verify.id || '') : '';
                          if (mReq.ok) mVia = 'os';
                          else if (mReq.interference) {
                            mInterference = true;
                            mFb = await fallbackClick(pwWin, cand.localX, cand.localY, verifyFocus, async () => { try { pwWin.focus(); } catch (eF0) {} await sleep(50); await blurTa(); await sleep(40); }, 3);
                            mActive = mFb.verify ? (mFb.verify.id || '') : '';
                            if (mFb.ok) mVia = 'fallback';
                          }
                        } else if (marginHover.interference) {
                          mInterference = true;
                          stMargin = await tryMarginHit();
                          mFb = await fallbackClick(pwWin, cand.localX, cand.localY, verifyFocus, async () => { try { pwWin.focus(); } catch (eF0) {} await sleep(50); await blurTa(); await sleep(40); }, 3);
                          mActive = mFb.verify ? (mFb.verify.id || '') : '';
                          if (mFb.ok) mVia = 'fallback';
                        }
                        if (!stMargin || stMargin.skipped === true) stMargin = await tryMarginHit();
                        const focusedTextarea = mActive === 'qn-note-input';
                        const atMargin = marginHover.ok && marginHover.clickThrough ? { ignoring: marginHover.clickThrough.ignoring, inside: marginHover.clickThrough.inside } : null;
                        marginRes = {
                          skipped: false, x: cand.x, y: cand.y, localX: cand.localX, localY: cand.localY,
                          atMargin, hitRoot: stMargin, domMarginHit, via: mVia, interference: mInterference, focusedTextarea, activeId: mActive,
                          hover: { ok: marginHover.ok, attempts: marginHover.attempts, displaced: marginHover.displaced, interference: marginHover.interference, realFailure: marginHover.realFailure },
                          click: mReq ? { ok: mReq.ok, attempts: mReq.attempts, displaced: mReq.displaced, stableClicks: mReq.stableClicks, interference: mReq.interference, realFailure: mReq.realFailure, verdict: mReq.verdict, verify: mReq.verify } : null,
                          fallback: mFb ? { ok: mFb.ok, attempts: mFb.attempts, verify: mFb.verify } : null
                        };
                      }

                      /* 3) 真实点击保存按钮（优先取保存按钮内落在球窗口透明留边/球可视外的点，同样验证穿透）：空备注 → 保存校验提示（无激活工程时「请先选择要写备注的工程」/「当前项目还没有扫描到工程」） */
                      const sbR = slNoteBack.saveBtn.rect;
                      let savePt = { x: pw.x + Math.round((sbR.left + sbR.right) / 2), y: pw.y + Math.round((sbR.top + sbR.bottom) / 2), localX: Math.round((sbR.left + sbR.right) / 2), localY: Math.round((sbR.top + sbR.bottom) / 2), inBallWindowTransparent: false };
                      for (let sy = sbR.top + 3; sy <= sbR.bottom - 3; sy += 3) {
                        let found = false;
                        for (let sx = sbR.left + 3; sx <= sbR.right - 3; sx += 3) {
                          const ax = pw.x + sx, ay = pw.y + sy;
                          const inWin = ax >= bb.x && ax < bb.x + 108 && ay >= bb.y && ay < bb.y + 108;
                          const inVis = ax >= bv.x && ax < bv.x + bv.w && ay >= bv.y && ay < bv.y + bv.h;
                          if (inWin && !inVis) { savePt = { x: ax, y: ay, localX: sx, localY: sy, inBallWindowTransparent: true }; found = true; break; }
                        }
                        if (found) break;
                      }
                      await hideToastForShot();
                      await setTextarea('');
                      await sleep(90);
                      const saveErrRe = /请输入备注内容|请先选择要写备注的工程|当前项目还没有扫描到工程/;
                      const verifySaveErr = async () => { const e = await pjs('window.__qn.error()').catch(() => ''); return { ok: !!e && saveErrRe.test(e), err: e || '' }; };
                      const savePre = async () => { await hideToastForShot(); await setTextarea(''); await sleep(70); };
                      let saveHover = null, saveReq = null, saveFb = null, saveVia = 'none', saveInterference = false;
                      if (savePt.inBallWindowTransparent) {
                        saveHover = await osHover(savePt.x, savePt.y, (ct) => ct.ignoring === true && ct.inside === false, panelHwnd, 10);
                        if (saveHover.ok) saveReq = await rc46OsClickRobust(savePt.x, savePt.y, verifySaveErr, { max: 10, settleMs: 220, panelClick: c.name + ' 保存按钮', cond: (ct) => ct.ignoring === true && ct.inside === false, beforeAttempt: savePre });
                        else if (saveHover.interference) { saveInterference = true; saveReq = { ok: false, via: 'none', interference: true, hoverInterference: true, attempts: 0, displaced: 0, stableClicks: 0, realFailure: false, verify: null }; }
                        else saveReq = { ok: false, via: 'none', realFailure: true, hoverRealFailure: true, hover: saveHover, attempts: 0, displaced: 0, stableClicks: 0, interference: false, verify: null };
                      } else {
                        saveReq = await rc46OsClickRobust(savePt.x, savePt.y, verifySaveErr, { max: 10, settleMs: 220, panelClick: c.name + ' 保存按钮', beforeAttempt: savePre });
                      }
                      if (saveReq.ok) saveVia = 'os';
                      else if (saveReq.interference) {
                        saveInterference = true;
                        saveFb = await fallbackClick(pwWin, savePt.localX, savePt.localY, verifySaveErr, savePre, 3);
                        if (saveFb.ok) saveVia = 'fallback';
                      }
                      const saveErr = (saveFb && saveFb.ok && saveFb.verify && saveFb.verify.err) || (saveReq && saveReq.verify && saveReq.verify.err) || '';
                      const saveOk = domHitOk && saveVia !== 'none' && saveErrRe.test(saveErr);
                      await setTextarea('x'); await sleep(50); await setTextarea('');
                      await hideToastForShot();

                      /* 4) N-2：显式 panelWindow.focus()（绕开控制器封装，模拟外部/系统聚焦）→ z-order 仍为球在面板之上（与光标无关）；
                       *    从球中心真实拖动 +24px → 球移动、面板跟随重排、保持打开；真实点击球中心 → 收起面板。
                       *    共享桌面上外部光标移动可能打断真实拖动 / 点击：真实 OS 优先 + 光标稳定校验 + 随机间隔重试；连续被外部移走（interference=true）才回退渲染层 PointerEvent / sendInputEvent 断言功能。 */
                      try { await rc46OsMoveStable(pw.x + 12, pw.y + 12, 2, 20); } catch (eMv0) {}
                      await sleep(90);
                      const dbgBeforeFocus = qn.getDebugState();
                      try { pwWin.focus(); } catch (eFocus) {}
                      await sleep(240);
                      let stFocus = rc46Win32State(ballHwnd, panelHwnd, ballCx, ballCy);
                      for (let i = 0; i < 4 && !(stFocus.ok && stFocus.ballAbovePanel === true); i++) { await sleep(130); stFocus = rc46Win32State(ballHwnd, panelHwnd, ballCx, ballCy); }
                      const dbgAfterFocus = qn.getDebugState();
                      const newPos = { x: c.pos.x + 24, y: c.pos.y };
                      const wantDrag = rc46WantLayout(newPos, true);
                      let dbgAfterDrag = null, slAfterDrag = null;
                      const checkDragState = async () => {
                        await sleep(380);
                        try { await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === newPos.x && d.ballPos.y === newPos.y && !d.switching && !d.pendingBounds; }, 'RC46 N-2 拖动球 +24 ' + c.name, 1400, 60); } catch (eDragW) {}
                        await sleep(60);
                        const d2 = qn.getDebugState();
                        const sl2 = await pjs('window.__qn.shortLayout()');
                        const fl = {
                          pos: !!(d2.ballPos && d2.ballPos.x === newPos.x && d2.ballPos.y === newPos.y),
                          open: d2.panelOpen === true && d2.panelWindowVisible === true,
                          branch: !!(d2.layout && d2.layout.side === wantDrag.side && d2.layout.branch === wantDrag.branch),
                          panelWin: rectNear(d2.panelWindowBounds, wantDrag.panelWindow, 2),
                          panelH: Math.abs(sl2.panelH - wantDrag.panel.height) <= 1,
                          ta: !!(sl2.textarea && sl2.textarea.visible && sl2.textarea.rect.height >= 80 && sl2.textarea.withinPanel),
                          save: !!(sl2.saveBtn && sl2.saveBtn.withinPanel && sl2.saveBtn.withinInner)
                        };
                        const ok = fl.pos && fl.open && fl.branch && fl.panelWin && fl.panelH && fl.ta && fl.save;
                        return { ok, flags: fl, dbg: d2, sl: sl2 };
                      };
                      const resetForDragAttempt = async () => {
                        let dcur = qn.getDebugState();
                        if (!dcur.panelOpen) {
                          try { await rc46TogglePanel(true); await waitTransition('RC46 N-2 重试前重开面板 ' + c.name); } catch (eR1) {}
                          dcur = qn.getDebugState();
                        }
                        if (!(dcur.ballPos && dcur.ballPos.x === c.pos.x && dcur.ballPos.y === c.pos.y)) {
                          try { await syntheticDrag(c.pos.x - dcur.ballPos.x, c.pos.y - dcur.ballPos.y); } catch (eR2) {}
                          await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === c.pos.x && d.ballPos.y === c.pos.y && !d.switching && !d.pendingBounds; }, 'RC46 N-2 重试前复位球 ' + c.name, 2600).catch(() => {});
                          await sleep(120);
                        }
                        if ((await qjs('window.__qn.tab()')) !== 'note') { try { await switchTabReal('note'); } catch (eR3) {} }
                        await sleep(80);
                      };
                      const dragMax = 12;
                      let dragAttempts = 0, dragDisplaced = 0, dragStable = 0, dragCondFail = 0, dragDrift = 0, dragNoEv = 0, dragEv = null;
                      const dragDriftKeys = [];
                      let dragRes = null, dragOk = false, dragVia = 'none', dragInterference = false, dragRealFailure = false, dragHover = null, dragFallback = null, dragFlags = null;
                      for (let attempt = 1; attempt <= dragMax && !dragOk; attempt++) {
                        dragAttempts = attempt;
                        await resetForDragAttempt();
                        const hov = await osHover(ballCx, ballCy, (ct) => ct.ignoring === false && ct.inside === true, ballHwnd, 2);
                        dragHover = hov;
                        if (!hov.ok) {
                          if (hov.interference) { dragDisplaced += 1; if (attempt < dragMax) await sleep(rc46RandDelay()); continue; }
                          dragCondFail += 1;
                          dragRealFailure = true; break;
                        }
                        /* 在球渲染层装指针事件计数器：区分「OS 把按下送到了别的窗口/外部干扰（down=0，球窗没收到任何事件）」与「球窗收到真实指针事件但拖动链路没生效（真实失败）」 */
                        await rc46ResetBallEv();
                        dragRes = rc46OsDrag(ballCx, ballCy, ballCx + 24, ballCy);
                        if (dragRes.displaced) { dragDisplaced += 1; if (attempt < dragMax) await sleep(rc46RandDelay()); continue; }
                        if (!dragRes.ok) { dragRealFailure = true; break; }
                        dragStable += 1;
                        const chk = await checkDragState();
                        dbgAfterDrag = chk.dbg; slAfterDrag = chk.sl; dragFlags = chk.flags;
                        if (chk.ok) { dragOk = true; dragVia = 'os'; break; }
                        dragEv = await bjs('window.__r3Ev').catch(() => null);
                        /* 球渲染层没收到 pointerdown：按下没有送到球窗口（外部光标/前台窗口抢走），记为干扰（重试/回退），不判产品失败 */
                        if (dragEv && dragEv.down === 0) { dragNoEv += 1; if (attempt < dragMax) await sleep(rc46RandDelay()); continue; }
                        /* 球窗收到真实 pointerdown 但落点不对：停在起点 → 真实失败（拖动链路无效）；两次稳定落到同一错误位置 → 确定性缺陷（真实失败）；落点各不相同 → 外部漂移，复位重试。 */
                        const landed = dbgAfterDrag && dbgAfterDrag.ballPos;
                        if (landed && landed.x === c.pos.x && landed.y === c.pos.y) { dragRealFailure = true; break; }
                        const driftKey = landed ? (landed.x + ',' + landed.y) : 'null';
                        if (dragDriftKeys.indexOf(driftKey) >= 0) { dragRealFailure = true; break; }
                        dragDriftKeys.push(driftKey);
                        dragDrift += 1;
                        if (attempt < dragMax) await sleep(rc46RandDelay());
                        continue;
                      }
                      if (!dragOk && !dragRealFailure && (dragDisplaced > 0 || dragDrift > 0 || dragNoEv > 0)) {
                        dragInterference = true;
                        /* 回退：渲染层 PointerEvent 拖动（#qn-ball 上 pointerdown → 分段 pointermove → pointerup） */
                        await resetForDragAttempt();
                        dragFallback = await rc46BallPointerDragDx(24);
                        const chkFb = await checkDragState();
                        dbgAfterDrag = chkFb.dbg; slAfterDrag = chkFb.sl; dragFlags = chkFb.flags;
                        if (dragFallback.ok && chkFb.ok) { dragOk = true; dragVia = 'fallback'; }
                      }

                      /* 5) 真实点击球中心（新位置）→ 收起面板；被干扰 → sendInputEvent 球窗口局部坐标 (54,54) 点击回退 */
                      const newBallCx = newPos.x + 54, newBallCy = newPos.y + 54;
                      const verifyClosed = async () => { const d = qn.getDebugState(); const closed = d.panelOpen === false && d.panelWindowVisible === false; return { ok: closed, panelOpen: d.panelOpen, panelWindowVisible: d.panelWindowVisible }; };
                      const ensurePanelOpen = async () => {
                        if (!qn.getDebugState().panelOpen) {
                          try { await rc46TogglePanel(true); await waitTransition('RC46 N-2 点击球前重开面板 ' + c.name); } catch (eR4) {}
                          await sleep(140);
                        }
                      };
                      let toggleAttempts = 0, toggleOk = false, toggleVia = 'none', toggleInterference = false, toggleClick = null, toggleReq = null, toggleFallback = null;
                      await ensurePanelOpen();
                      /* 每次尝试前清零球渲染层事件计数；稳定点击后校验失败时：球渲染层收到 click（或 down+up）才判真实失败，没收到说明按下来自外部捕获/未送达球窗口 → 干扰重试/回退 */
                      const toggleBefore = async () => { await ensurePanelOpen(); await rc46ResetBallEv(); };
                      const toggleEvCheck = async () => { const ev = await rc46ReadBallEv(); const delivered = !!(ev && ((ev.click || 0) >= 1 || ((ev.down || 0) >= 1 && (ev.up || 0) >= 1))); return { delivered, ev }; };
                      toggleReq = await rc46OsClickRobust(newBallCx, newBallCy, verifyClosed, { max: 12, settleMs: 180, cond: (ct) => ct.ignoring === false && ct.inside === true, beforeAttempt: toggleBefore, evCheck: toggleEvCheck });
                      toggleAttempts = toggleReq.attempts;
                      if (toggleReq.ok) { toggleOk = true; toggleVia = 'os'; toggleClick = toggleReq.verdict; }
                      else if (toggleReq.interference) {
                        toggleInterference = true;
                        for (let i = 0; i < 3 && !toggleOk; i++) {
                          await ensurePanelOpen();
                          const ck = await rc46SendInputClick(bwWin, 54, 54);
                          await sleep(240);
                          const v = await verifyClosed();
                          toggleFallback = { attempt: i + 1, click: ck, verify: v };
                          if (v.ok) { toggleOk = true; toggleVia = 'fallback'; toggleClick = ck; }
                        }
                      }
                      if (!toggleOk) { try { await rc46TogglePanel(false); } catch (eC) {} }
                      await waitTransition('RC46 N-2 点击球收起后面板过渡 ' + c.name).catch(() => {});

                      const marginHitOk = !!(marginRes.hitRoot && marginRes.hitRoot.ok && marginRes.hitRoot.hit === panelHwnd);
                      const marginHitSkipped = !!(marginRes.hitRoot && marginRes.hitRoot.skipped === true);
                      const marginOk = domHitOk && marginRes.skipped === false && marginRes.focusedTextarea === true &&
                        ((marginRes.via === 'os' && marginHitOk && marginRes.atMargin && marginRes.atMargin.ignoring === true && marginRes.atMargin.inside === false) ||
                         (marginRes.via === 'fallback' && marginRes.interference === true && (marginHitOk || marginHitSkipped)));
                      const focusOk = !!(stFocus.ok && stFocus.ballAbovePanel === true);
                      const osOk = domHitOk && sBallOk && marginOk && saveOk && focusOk && dragOk && toggleOk;
                      const viaMap = { sBall: sBallVia, margin: marginRes.via, save: saveVia, drag: dragVia, toggle: toggleVia };
                      const intfMap = { sBall: sBallInterference, margin: !!marginRes.interference, save: saveInterference, drag: dragInterference, toggle: toggleInterference };
                      const anyIntf = Object.keys(intfMap).some(k => intfMap[k]);
                      const viaText = 'sBall=' + sBallVia + ' margin=' + marginRes.via + ' save=' + saveVia + ' drag=' + dragVia + ' toggle=' + toggleVia;
                      const toggleDiag = { via: toggleVia, interference: toggleInterference, attempts: toggleAttempts, req: toggleReq ? { ok: toggleReq.ok, attempts: toggleReq.attempts, displaced: toggleReq.displaced, stableClicks: toggleReq.stableClicks, undelivered: toggleReq.undelivered, interference: toggleReq.interference, realFailure: toggleReq.realFailure, condFail: toggleReq.condFail || null, lastEv: toggleReq.lastEv || null, verify: toggleReq.verify } : null, fallback: toggleFallback };
                      const focusDiag = { ok: focusOk, above: stFocus && stFocus.ballAbovePanel, raw: stFocus && (stFocus.raw || stFocus.error) };
                      const dragDiag = { ok: dragOk, via: dragVia, interference: dragInterference, realFailure: dragRealFailure, attempts: dragAttempts, displaced: dragDisplaced, stable: dragStable, drift: dragDrift, driftKeys: dragDriftKeys, noEv: dragNoEv, ev: dragEv, condFail: dragCondFail, hover: dragHover ? { ok: dragHover.ok, interference: dragHover.interference, realFailure: dragHover.realFailure, attempts: dragHover.attempts, displaced: dragHover.displaced, ct: dragHover.clickThrough ? { ignoring: dragHover.clickThrough.ignoring, inside: dragHover.clickThrough.inside } : null, hit: dragHover.hit && (dragHover.hit.raw || dragHover.hit.error) } : null, res: dragRes, flags: dragFlags, fallback: dragFallback, ballPos: dbgAfterDrag && dbgAfterDrag.ballPos, open: dbgAfterDrag ? (dbgAfterDrag.panelOpen === true && dbgAfterDrag.panelWindowVisible === true) : null, panelH: slAfterDrag && slAfterDrag.panelH, wantPanelH: wantDrag.panel.height };
                      const failDiag = osOk ? '' : ' ⟵ DIAG ' + JSON.stringify({ domHitOk, focus: focusDiag, drag: dragDiag, toggle: toggleDiag, marginVia: marginRes.via, marginIntf: marginRes.interference, marginClick: marginRes.click, save: { via: saveVia, ok: saveOk, err: saveErr, hover: saveHover && { ok: saveHover.ok, intf: saveHover.interference, rf: saveHover.realFailure, disp: saveHover.displaced }, req: saveReq && { ok: saveReq.ok, intf: saveReq.interference, rf: saveReq.realFailure, disp: saveReq.displaced, stable: saveReq.stableClicks, condFail: saveReq.condFail || null, verify: saveReq.verify } } });
                      check(osOk,
                        'RC46 复核 N-1 / N-2：短高度 ' + c.name + ' 真实 OS 鼠标（真实优先，外部光标干扰时回退）—— [' + viaText + ']' + (anyIntf ? ' 外部光标干扰回退：' + JSON.stringify(intfMap) : ' 真实 OS 路径通过，interference 全 false') +
                        '；球心悬停穿透关闭且 WindowFromPoint 命中球窗口根 hwnd；旧被吞坐标 (' + (cand ? cand.x + ',' + cand.y : '-') + ') 穿透开启且 WindowFromPoint 命中面板窗口根 hwnd、点击聚焦 #qn-note-input；点击保存按钮' + (savePt.inBallWindowTransparent ? '（落在球窗口透明留边的点）' : '（中心）') + '触发保存校验提示（' + saveErr.slice(0, 20) + '）；panelWindow.focus() 后球仍在面板之上；从球心拖动 +24px 球移到 (' + newPos.x + ',' + newPos.y + ')、面板跟随重排（侧 ' + wantDrag.side + '、panelH ' + (slAfterDrag ? slAfterDrag.panelH : -1) + '）且保持打开；点击球中心收起面板' + failDiag,
                        JSON.stringify({
                          osOk, via: viaMap, interference: intfMap, anyIntf, domHitOk,
                          focus: focusDiag, drag: dragDiag, toggle: toggleDiag,
                          margin: marginRes,
                          save: { ok: saveOk, via: saveVia, interference: saveInterference, savePt, saveErr, hover: saveHover ? { ok: saveHover.ok, attempts: saveHover.attempts, displaced: saveHover.displaced, interference: saveHover.interference, realFailure: saveHover.realFailure } : null, click: saveReq ? { ok: saveReq.ok, attempts: saveReq.attempts, displaced: saveReq.displaced, stableClicks: saveReq.stableClicks, interference: saveReq.interference, realFailure: saveReq.realFailure, verify: saveReq.verify } : null, fallback: saveFb ? { ok: saveFb.ok, attempts: saveFb.attempts, verify: saveFb.verify } : null },
                          sBall: { ok: sBallOk, via: sBallVia, interference: sBallInterference, attempts: sBallHover.attempts, displaced: sBallHover.displaced, realFailure: sBallHover.realFailure, ct: sBallHover.clickThrough ? { ignoring: sBallHover.clickThrough.ignoring, inside: sBallHover.clickThrough.inside } : null, hit: stBall },
                          dom: { ball: domBallHit, margin: domMarginHit }
                        }));
                    }
                    if (c.osTab) {
                      const tabGeom = await pjs('(function(){ var el=document.getElementById("qn-tab-open"); var r=el.getBoundingClientRect(); var p=document.getElementById("qn-panel").getBoundingClientRect(); return { cx: r.left + r.width/2, cy: r.top + r.height/2, w: r.width, h: r.height, panelLeft: p.left, panelTop: p.top, innerW: window.innerWidth, innerH: window.innerHeight }; })()');
                      const tabPt = { x: dNote.panelWindowBounds.x + tabGeom.cx, y: dNote.panelWindowBounds.y + tabGeom.cy };
                      const verifyTabOpen = async () => { const t = await pjs('window.__qn.tab()'); return { ok: t === 'open', tab: t }; };
                      const ensurePanelOpenTab = async () => {
                        if (!qn.getDebugState().panelOpen) {
                          try { await rc46TogglePanel(true); await waitTransition('RC46 页签点击前重开面板 ' + c.name); } catch (eR5) {}
                          await sleep(140);
                        }
                      };
                      await ensurePanelOpenTab();
                      let tabReq = await rc46OsClickRobust(tabPt.x, tabPt.y, verifyTabOpen, { max: 12, settleMs: 220, panelClick: c.name + ' 页签', beforeAttempt: ensurePanelOpenTab });
                      let tabVia = 'none', tabInterference = false, tabFallback = null;
                      if (tabReq.ok) tabVia = 'os';
                      else if (tabReq.interference) {
                        tabInterference = true;
                        for (let i = 0; i < 3 && !tabReq.ok; i++) {
                          await ensurePanelOpenTab();
                          const preT = await verifyTabOpen();
                          if (preT.ok) { tabReq = Object.assign({}, tabReq, { ok: true, verify: preT }); break; }
                          const ck = await rc46SendInputClick(panelWindow(), tabGeom.cx, tabGeom.cy);
                          await sleep(220);
                          const v = await verifyTabOpen();
                          tabFallback = { attempt: i + 1, click: ck, verify: v };
                          if (v.ok) tabReq = Object.assign({}, tabReq, { ok: true, verify: v });
                        }
                        if (tabReq.ok) tabVia = 'fallback';
                      }
                      const tabSwitched = tabReq.ok === true;
                      await sleep(140);
                      const slAfterTabClick = await pjs('window.__qn.shortLayout()');
                      await switchTabReal('note');
                      await sleep(140);
                      const slBackNote = await pjs('window.__qn.shortLayout()');
                      if (!tabSwitched) { try { await switchTabReal('note'); } catch (eTab2) {} }
                      const tabOk = tabSwitched && slAfterTabClick.activeTab === 'open' &&
                        slAfterTabClick.openTabBody && slAfterTabClick.openTabBody.visible && slAfterTabClick.openTabBody.rect.height >= 80 &&
                        slAfterTabClick.openScroll && slAfterTabClick.openScroll.visible && slAfterTabClick.openScroll.rect.height >= 60 &&
                        slBackNote.activeTab === 'note' && slBackNote.textarea && slBackNote.textarea.visible && slBackNote.textarea.rect.height >= 80 && slBackNote.textarea.withinPanel;
                      check(tabOk,
                        'RC46 复核 N-1：短高度 ' + c.name + ' 真实 OS 点击页签 #qn-tab-open（屏幕 ' + Math.round(tabPt.x) + ',' + Math.round(tabPt.y) + '）[' + tabVia + (tabInterference ? '，外部光标干扰回退 sendInputEvent' : '') + '] 切到快捷打开页：tab-body ' + (slAfterTabClick.openTabBody ? slAfterTabClick.openTabBody.rect.height : -1) + 'px、列表滚动区 ' + (slAfterTabClick.openScroll ? slAfterTabClick.openScroll.rect.height : -1) + 'px 可见；再切回速记页输入框仍可见可输入',
                        JSON.stringify({ tabOk, via: tabVia, interference: tabInterference, attempts: tabReq.attempts, displaced: tabReq.displaced, stableClicks: tabReq.stableClicks, realFailure: tabReq.realFailure, verify: tabReq.verify, fallback: tabFallback, tabGeom, tabPt, after: { tab: slAfterTabClick.activeTab, tabBody: slAfterTabClick.openTabBody && slAfterTabClick.openTabBody.rect, scroll: slAfterTabClick.openScroll && slAfterTabClick.openScroll.rect }, back: { tab: slBackNote.activeTab, ta: slBackNote.textarea && slBackNote.textarea.rect } }));
                    }
                  }

                  /* ---- N-3：显示器 / 工作区变化事件（display-metrics-changed / added / removed / changed）→ 清空 applied 记录强制两窗口重新落位 ---- */
                  try {
                    const waA = { x: 0, y: 0, width: 819, height: 614 };
                    rc46ShortSetWa(waA);
                    await rc46TogglePanel(false);
                    await waitTransition('RC46 N-3 前置收起面板');
                    if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                    qn.refresh(true);
                    await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.width === 819 && d.layout.workArea.height === 614; }, 'RC46 N-3 工作区 819×614 生效', 5000);
                    const curN3 = qn.getDebugState().ballPos;
                    if (curN3.x !== 356 || curN3.y !== 253) await syntheticDrag(356 - curN3.x, 253 - curN3.y);
                    await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === 356 && d.ballPos.y === 253 && !d.switching && !d.pendingBounds; }, 'RC46 N-3 球到 (356,253)', 5000);
                    await rc46TogglePanel(true);
                    await waitTransition('RC46 N-3 打开面板');
                    await sleep(180);
                    const wantA = rc46WantLayout({ x: 356, y: 253 }, true);
                    const dN30 = qn.getDebugState();
                    const c0 = dN30.screenChangeCount, tc0 = dN30.transitionCount, mb0 = rc46Moves.length, mp0 = rc46PanelMoves.length;
                    screen.emit('display-metrics-changed', {}, Object.assign({}, origPrimaryDisplayShort.call(screen), { workArea: waA }), { workArea: waA });
                    await waitFor(() => { const d = qn.getDebugState(); return d.screenChangeCount === c0 + 1 && !d.switching && !d.pendingBounds; }, 'RC46 N-3 display-metrics-changed 处理结束', 5000);
                    await sleep(160);
                    const dN31 = qn.getDebugState();
                    const sameEvent = {
                      count: dN31.screenChangeCount, ballSetBounds: rc46Moves.length - mb0, panelSetBounds: rc46PanelMoves.length - mp0,
                      tcDelta: dN31.transitionCount - tc0,
                      ballWin: dN31.windowBounds, panelWin: dN31.panelWindowBounds, appliedBall: dN31.appliedBallRect, appliedPanel: dN31.appliedPanelRect,
                      ballWinOk: rectNear(dN31.windowBounds, wantA.ballWindow, 1), panelWinOk: rectNear(dN31.panelWindowBounds, wantA.panelWindow, 2),
                      appliedBallOk: rectNear(dN31.appliedBallRect, wantA.ballWindow, 1), appliedPanelOk: rectNear(dN31.appliedPanelRect, wantA.panelWindow, 1)
                    };
                    const sameEventOk = sameEvent.count === c0 + 1 && sameEvent.ballSetBounds >= 1 && sameEvent.panelSetBounds >= 1 && sameEvent.tcDelta === 1 &&
                      sameEvent.ballWinOk && sameEvent.panelWinOk && sameEvent.appliedBallOk && sameEvent.appliedPanelOk;
                    const waB = { x: 0, y: 0, width: 768, height: 432 };
                    rc46ShortSetWa(waB);
                    screen.emit('display-metrics-changed', {}, { workArea: waB }, { workArea: waB });
                    await waitFor(() => { const d = qn.getDebugState(); return d.screenChangeCount === c0 + 2 && !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.width === 768 && d.layout.workArea.height === 432; }, 'RC46 N-3 工作区切到 768×432', 5000);
                    await sleep(180);
                    const dN32 = qn.getDebugState();
                    const slN3 = await pjs('window.__qn.shortLayout()');
                    const wantB = rc46WantLayout({ x: 356, y: 253 }, true);
                    const changedOk = dN32.screenChangeCount === c0 + 2 && dN32.panelOpen === true && dN32.panelWindowVisible === true &&
                      rectNear(dN32.windowBounds, wantB.ballWindow, 1) && rectNear(dN32.panelWindowBounds, wantB.panelWindow, 2) &&
                      rectNear(dN32.appliedBallRect, wantB.ballWindow, 1) && rectNear(dN32.appliedPanelRect, wantB.panelWindow, 1) &&
                      dN32.layout && dN32.layout.side === wantB.side && dN32.layout.branch === wantB.branch &&
                      Math.abs(slN3.panelH - wantB.panel.height) <= 1 && slN3.textarea && slN3.textarea.visible && slN3.textarea.rect.height >= 80 && slN3.textarea.withinPanel && slN3.saveBtn && slN3.saveBtn.withinPanel && slN3.saveBtn.withinInner;
                    let otherEventsOk = true;
                    const otherEvents = [];
                    for (const evt of ['display-added', 'display-removed', 'display-changed']) {
                      const beforeCount = qn.getDebugState().screenChangeCount;
                      screen.emit(evt, {}, { workArea: waB });
                      try {
                        await waitFor(() => { const d = qn.getDebugState(); return d.screenChangeCount === beforeCount + 1 && !d.switching && !d.pendingBounds; }, 'RC46 N-3 ' + evt + ' 处理结束', 5000);
                      } catch (eEvt) {}
                      await sleep(150);
                      const dE = qn.getDebugState();
                      const okE = dE.screenChangeCount === beforeCount + 1 && dE.panelOpen === true && dE.panelWindowVisible === true &&
                        rectNear(dE.windowBounds, wantB.ballWindow, 1) && rectNear(dE.panelWindowBounds, wantB.panelWindow, 2) &&
                        rectNear(dE.appliedBallRect, wantB.ballWindow, 1) && rectNear(dE.appliedPanelRect, wantB.panelWindow, 1);
                      otherEvents.push({ evt, count: dE.screenChangeCount, ok: okE, ballWin: dE.windowBounds, panelWin: dE.panelWindowBounds });
                      if (!okE) otherEventsOk = false;
                    }
                    n3Info.ok = sameEventOk && changedOk && otherEventsOk;
                    n3Info.sameEvent = sameEvent; n3Info.sameEventOk = sameEventOk;
                    n3Info.changed = { count: dN32.screenChangeCount, side: wantB.side, branch: wantB.branch, panelH: wantB.panel.height, ballWin: dN32.windowBounds, panelWin: dN32.panelWindowBounds, wantBall: wantB.ballWindow, wantPanel: wantB.panelWindow, domPanelH: slN3.panelH, ok: changedOk };
                    n3Info.otherEvents = otherEvents;
                    n3Checked = true;
                    check(n3Info.ok,
                      'RC46 复核 N-3：display-metrics-changed（工作区不变）—— screenChangeCount+1、applied 记录清空后两窗口重新落位（球 setBounds ' + sameEvent.ballSetBounds + ' 次、面板 setBounds ' + sameEvent.panelSetBounds + ' 次、transitionCount+' + sameEvent.tcDelta + '），落位后 appliedBallRect/appliedPanelRect = layout；工作区 819×614→768×432 后两窗口按新布局落位（球 ' + JSON.stringify(dN32.windowBounds) + '、面板 ' + JSON.stringify(dN32.panelWindowBounds) + '，side=' + wantB.side + ' branch=' + wantB.branch + ' panelH=' + wantB.panel.height + '，DOM panelH=' + slN3.panelH + '）；display-added / display-removed / display-changed 同样重新落位（' + otherEvents.map(e => e.evt + ':' + e.ok).join(' / ') + '）',
                      JSON.stringify(n3Info));
                  } catch (eN3) {
                    check(false, 'RC46 复核 N-3：显示器变化事件重落位测试执行异常', eN3 && (eN3.stack || eN3.message || eN3));
                    n3Info = { ok: false, error: String(eN3 && eN3.message || eN3) };
                  }

                  /* ---- N-4：拖拽中垂直布局高度 / 摆边变化 → 面板渲染层同步草稿布局（不滞后裁切）；setBounds 失败不更新 appliedBallRect ---- */
                  try {
                    const waC = { x: 0, y: 0, width: 600, height: 900 };
                    rc46ShortSetWa(waC);
                    await rc46TogglePanel(false);
                    await waitTransition('RC46 N-4 前置收起面板');
                    if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                    qn.refresh(true);
                    await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.width === 600 && d.layout.workArea.height === 900; }, 'RC46 N-4 工作区 600×900 生效', 5000);
                    const curN4 = qn.getDebugState().ballPos;
                    if (curN4.x !== 246 || curN4.y !== 396) await syntheticDrag(246 - curN4.x, 396 - curN4.y);
                    await waitFor(() => { const d = qn.getDebugState(); return d.ballPos && d.ballPos.x === 246 && d.ballPos.y === 396 && d.windowBounds && d.windowBounds.x === 246 && d.windowBounds.y === 396 && !d.switching && !d.pendingBounds; }, 'RC46 N-4 球到 (246,396)', 5000);
                    await rc46TogglePanel(true);
                    await waitTransition('RC46 N-4 打开面板');
                    await sleep(180);
                    const slN40 = await pjs('window.__qn.shortLayout()');
                    const pointerEv = async (type, sx, sy, buttons) => {
                      await bjs('(function(){ var b=document.getElementById("qn-ball"); var r=window.__qn.ballRect(); var cx=r.x+r.width/2, cy=r.y+r.height/2; b.dispatchEvent(new PointerEvent(' + JSON.stringify(type) + ',{bubbles:true,cancelable:true,pointerId:91,pointerType:"mouse",isPrimary:true,button:0,buttons:' + buttons + ',clientX:cx,clientY:cy,screenX:' + sx + ',screenY:' + sy + '})); return true; })()');
                    };
                    const bcx = 246 + 54, bcy = 396 + 54;
                    await pointerEv('pointerdown', bcx, bcy, 1);
                    await sleep(90);
                    /* 拖到 (246,300)：side top→bottom、panelH 372→440、面板窗口 (82,0,436,448)→(82,384,436,516) */
                    await pointerEv('pointermove', bcx, bcy - 96, 1);
                    await sleep(240);
                    const dN41 = qn.getDebugState();
                    const wantN41 = rc46WantLayout({ x: 246, y: 300 }, true);
                    const slN41 = await pjs('window.__qn.shortLayout()');
                    const layN41 = await pjs('window.__qn.layout()');
                    const draftOk = !!(dN41.windowBounds && dN41.windowBounds.x === 246 && dN41.windowBounds.y === 300 &&
                      rectNear(dN41.panelWindowBounds, wantN41.panelWindow, 2) &&
                      dN41.appliedBallRect && rectNear(dN41.appliedBallRect, wantN41.ballWindow, 1) &&
                      dN41.appliedPanelRect && rectNear(dN41.appliedPanelRect, wantN41.panelWindow, 1) &&
                      wantN41.side === 'bottom' && wantN41.panel.height === 440 && Math.abs(slN40.panelH - 372) <= 1 &&
                      Math.abs(slN41.panelH - wantN41.panel.height) <= 1 && slN41.activeTab === 'note' && slN41.tier === '' &&
                      slN41.tabBody && slN41.tabBody.visible && slN41.tabBody.rect.height >= 150 &&
                      slN41.noteBox && slN41.noteBox.visible &&
                      slN41.textarea && slN41.textarea.visible && slN41.textarea.rect.height >= 80 && slN41.textarea.withinPanel && slN41.textarea.withinInner &&
                      slN41.saveBtn && slN41.saveBtn.visible && slN41.saveBtn.withinPanel && slN41.saveBtn.withinInner &&
                      slN41.recentSec && slN41.recentSec.visible && slN41.recentSec.rect.height > 0 &&
                      layN41 && layN41.side === 'bottom' && layN41.panel && Math.abs(layN41.panel.height - wantN41.panel.height) <= 1);
                    /* 注入一次 setBounds 失败（第二次 move 到 y=341）：窗口未动 → appliedBallRect 必须保持上次成功目标 (246,300) */
                    rc46FailBallSet = 1;
                    await pointerEv('pointermove', bcx, bcy - 55, 1);
                    await sleep(220);
                    const dN42 = qn.getDebugState();
                    rc46FailBallSet = 0;
                    const failOk = !!(dN42.windowBounds && dN42.windowBounds.x === 246 && dN42.windowBounds.y === 300 &&
                      dN42.appliedBallRect && dN42.appliedBallRect.x === 246 && dN42.appliedBallRect.y === 300 &&
                      dN42.panelOpen === true);
                    await pointerEv('pointerup', bcx, bcy - 55, 0);
                    await sleep(420);
                    const dN43 = qn.getDebugState();
                    const wantN43 = rc46WantLayout({ x: 246, y: 341 }, true);
                    const slN43 = await pjs('window.__qn.shortLayout()');
                    const finalOk = !!(dN43.ballPos && dN43.ballPos.x === 246 && dN43.ballPos.y === 341 &&
                      dN43.windowBounds && dN43.windowBounds.x === 246 && dN43.windowBounds.y === 341 &&
                      dN43.panelOpen === true && dN43.panelWindowVisible === true &&
                      rectNear(dN43.panelWindowBounds, wantN43.panelWindow, 2) &&
                      dN43.appliedBallRect && rectNear(dN43.appliedBallRect, wantN43.ballWindow, 1) &&
                      dN43.appliedPanelRect && rectNear(dN43.appliedPanelRect, wantN43.panelWindow, 1) &&
                      dN43.layout && dN43.layout.side === wantN43.side && dN43.layout.branch === wantN43.branch &&
                      Math.abs(slN43.panelH - wantN43.panel.height) <= 1 && slN43.activeTab === 'note' &&
                      slN43.textarea && slN43.textarea.visible && slN43.textarea.rect.height >= 80 && slN43.textarea.withinPanel &&
                      slN43.saveBtn && slN43.saveBtn.visible && slN43.saveBtn.withinPanel && slN43.saveBtn.withinInner);
                    n4Info = {
                      ok: draftOk && failOk && finalOk, draftOk, failOk, finalOk,
                      draft: { before: { panelH: slN40.panelH }, after: { side: dN41.layout && dN41.layout.side, ballWin: dN41.windowBounds, panelWin: dN41.panelWindowBounds, wantPanelWin: wantN41.panelWindow, domPanelH: slN41.panelH, draftSide: layN41 && layN41.side, draftPanelH: layN41 && layN41.panel && layN41.panel.height, textarea: slN41.textarea && slN41.textarea.rect, save: slN41.saveBtn && slN41.saveBtn.rect } },
                      fail: { windowBounds: dN42.windowBounds, appliedBallRect: dN42.appliedBallRect },
                      final: { ballPos: dN43.ballPos, windowBounds: dN43.windowBounds, panelWindowBounds: dN43.panelWindowBounds, wantPanelWindow: wantN43.panelWindow, side: dN43.layout && dN43.layout.side, branch: dN43.layout && dN43.layout.branch, domPanelH: slN43.panelH, wantPanelH: wantN43.panel.height }
                    };
                    n4Checked = true;
                    check(n4Info.ok,
                      'RC46 复核 N-4：垂直拖拽 (246,396)→(246,300) 中 side top→' + (dN41.layout && dN41.layout.side) + '、panelH ' + slN40.panelH + '→' + slN41.panelH + ' 实时同步到面板渲染层草稿布局（textarea ' + (slN41.textarea ? slN41.textarea.rect.height : -1) + 'px、保存按钮在面板内，无旧高度裁切）；注入球窗口 setBounds 失败时窗口未动且 appliedBallRect 保持上次成功目标 ' + JSON.stringify(dN42.appliedBallRect) + '（成功后才更新）；松手后球落位 (246,341)、面板按最终布局（' + (dN43.layout && dN43.layout.side) + '、panelH ' + slN43.panelH + '）落位、applied 记录与布局一致',
                      JSON.stringify(n4Info));
                  } catch (eN4) {
                    check(false, 'RC46 复核 N-4：拖拽草稿布局 / appliedBallRect 更新测试执行异常', eN4 && (eN4.stack || eN4.message || eN4));
                    n4Info = { ok: false, error: String(eN4 && eN4.message || eN4) };
                  }
                } catch (eShort) {
                  check(false, 'RC46 复核 N-1/N-2/N-3/N-4 短高度内容与点击穿透/置顶守卫测试执行异常', eShort && (eShort.stack || eShort.message || eShort));
                } finally {
                  rc46FailBallSet = 0;
                  details.rc46ShortHeight = { cases: shortResults, n3: n3Info, n4: n4Info, n3Checked, n4Checked };
                  screen.getAllDisplays = origAllDisplaysShort;
                  screen.getPrimaryDisplay = origPrimaryDisplayShort;
                  try { await ensurePanelClosed(); } catch (e) {}
                  try { qn.refresh(true); } catch (e) {}
                  await waitFor(() => { const d = qn.getDebugState(); return !d.switching && !d.pendingBounds && d.layout && d.layout.workArea && d.layout.workArea.width === 2560; }, 'RC46 短高度恢复真实工作区', 5000).catch(() => {});
                  await sleep(160);
                }
              }

              /* ---- RC46 复核 P3-1：真实失焦自动收起（临时去掉 PST_QUICKNOTE_KEEP_PANEL_ON_BLUR）+ 重开保留草稿/页签；KEEP=1 时抢焦点不收起 ----
               * 回归运行器默认设 KEEP_PANEL_ON_BLUR=1（共享桌面防干扰），这里临时删除该变量并用新建的可聚焦窗口抢焦点触发面板真实 blur：
               * 断言 panelOpen=false、面板窗口隐藏、transitionCount+1、球窗口不动；重开后页签仍为速记且草稿保留；恢复 KEEP=1 后再抢焦点面板保持打开。 */
              {
                let helperWin = null;
                const keepSaved = process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR;
                try {
                  await ensurePanelOpen();
                  await waitTransition('RC46 失焦用例前打开面板');
                  if ((await qjs('window.__qn.tab()')) !== 'note') await switchTabReal('note');
                  await setTextarea('RC46 失焦收起草稿保留');
                  await sleep(140);
                  const blurOpenDbg = qn.getDebugState();
                  delete process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR;
                  helperWin = new electron.BrowserWindow({
                    width: 240, height: 140, x: 40, y: 40, frame: false, show: false, focusable: true, skipTaskbar: true, title: 'RC46 blur helper',
                    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
                  });
                  await helperWin.loadURL('about:blank');
                  await sleep(60);
                  helperWin.show();
                  helperWin.focus();
                  let blurReal = false;
                  try {
                    await waitFor(() => { const d = qn.getDebugState(); return d.panelOpen === false && d.panelWindowVisible === false && d.panelShownOpen === false; }, 'RC46 失焦自动收起面板', 2200, 80);
                    blurReal = true;
                  } catch (eBlur) { blurReal = false; }
                  let blurFallback = false;
                  if (!blurReal) {
                    try {
                      const pwF = panelWindow();
                      if (pwF && !pwF.isDestroyed()) pwF.emit('blur');
                      await waitFor(() => { const d = qn.getDebugState(); return d.panelOpen === false && d.panelWindowVisible === false && d.panelShownOpen === false; }, 'RC46 blur 事件自动收起面板', 1800, 80);
                      blurFallback = true;
                    } catch (eBlur2) { blurFallback = false; }
                  }
                  await waitTransition('RC46 失焦收起后');
                  await sleep(120);
                  const blurClosedDbg = qn.getDebugState();
                  const blurClosedDom = await pjs('(function(){ var p=document.getElementById("qn-panel"); return { panelHidden: p.hidden, tab: window.__qn.tab(), noteValue: document.getElementById("qn-note-input").value }; })()');
                  check((blurReal || blurFallback) && blurClosedDbg.panelOpen === false && blurClosedDbg.panelWindowVisible === false && blurClosedDbg.panelShownOpen === false && blurClosedDbg.mode === 'closed' &&
                    blurClosedDbg.windowBounds.x === blurOpenDbg.windowBounds.x && blurClosedDbg.windowBounds.y === blurOpenDbg.windowBounds.y && blurClosedDbg.windowBounds.width === 108 && blurClosedDbg.windowBounds.height === 108 &&
                    blurClosedDbg.transitionCount === blurOpenDbg.transitionCount + 1 && blurClosedDom.panelHidden === true && blurClosedDom.noteValue === 'RC46 失焦收起草稿保留',
                    'RC46 复核 P3-1：临时去掉 PST_QUICKNOTE_KEEP_PANEL_ON_BLUR 后面板窗口真实失焦（' + (blurReal ? '新建可聚焦窗口抢焦点' : 'panelWindow.emit("blur") 降级') + '）→ 自动收起：panelOpen=false、面板窗口隐藏、transitionCount+1、球窗口不动（108×108 原位），收起后渲染层草稿仍保留',
                    JSON.stringify({ blurReal, blurFallback, open: { tc: blurOpenDbg.transitionCount, bounds: blurOpenDbg.windowBounds, panelWin: blurOpenDbg.panelWindowBounds }, closed: { panelOpen: blurClosedDbg.panelOpen, visible: blurClosedDbg.panelWindowVisible, shownOpen: blurClosedDbg.panelShownOpen, tc: blurClosedDbg.transitionCount, bounds: blurClosedDbg.windowBounds }, dom: blurClosedDom }));
                  /* 失焦自动收起已在上一项（未设 KEEP）用真实失焦验证；重开前先恢复 KEEP=1：
                   * 共享桌面上其他应用随时可能抢焦点，若重开阶段仍不设 KEEP，外部焦点变化会再次触发 blur 收起，导致「重开保留草稿」断言被环境干扰。 */
                  process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR = '1';
                  await openPanelViaShortcut();
                  await waitTransition('RC46 失焦收起后重开面板');
                  await sleep(180);
                  const blurReDom = await grabDom();
                  check(blurReDom.panelHidden === false && blurReDom.activeTab === 'note' && blurReDom.textareaValue === 'RC46 失焦收起草稿保留',
                    'RC46 复核 P3-1：失焦自动收起后重新打开面板，页签保持速记、草稿「RC46 失焦收起草稿保留」保留',
                    JSON.stringify({ panelHidden: blurReDom.panelHidden, activeTab: blurReDom.activeTab, value: blurReDom.textareaValue }));
                  try { helperWin.focus(); } catch (e) {}
                  await sleep(460);
                  const keepDbg = qn.getDebugState();
                  check(keepDbg.panelOpen === true && keepDbg.panelWindowVisible === true && keepDbg.mode === 'open',
                    'RC46 复核 P3-1：设置 PST_QUICKNOTE_KEEP_PANEL_ON_BLUR=1（自动化模式）后再次被其他窗口抢焦点，面板保持打开不自动收起',
                    JSON.stringify({ panelOpen: keepDbg.panelOpen, visible: keepDbg.panelWindowVisible, focused: keepDbg.panelWindowFocused, mode: keepDbg.mode }));
                  await setTextarea('');
                } finally {
                  try { if (keepSaved === undefined) delete process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR; else process.env.PST_QUICKNOTE_KEEP_PANEL_ON_BLUR = keepSaved; } catch (e) {}
                  try { if (helperWin && !helperWin.isDestroyed()) helperWin.destroy(); } catch (e) {}
                  try { await ensurePanelClosed(); } catch (e) {}
                  try { await waitTransition('RC46 失焦用例清理'); } catch (e) {}
                  try { const pwR = panelWindow(); if (pwR && !pwR.isDestroyed()) pwR.focus(); } catch (e) {}
                }
              }
            } catch (e46) {
              check(false, 'RC46 两窗口拆分（角落坐标稳定 / 面板内无球 / 拖动跟随）测试执行异常', e46 && (e46.stack || e46.message || e46));
            } finally {
              try { await bjs('window.__rc46ball && window.__rc46ball.uninstall ? window.__rc46ball.uninstall() : false'); } catch (e) {}
              try { await pjs('window.__rc46panel && window.__rc46panel.uninstall ? window.__rc46panel.uninstall() : false'); } catch (e) {}
              try {
                if (rc46Installed) {
                  rc46Bw.setBounds = rc46Orig.setBounds;
                  rc46Bw.setPosition = rc46Orig.setPosition;
                  rc46Bw.setSize = rc46Orig.setSize;
                }
                if (rc46OnMove) rc46Bw.removeListener('move', rc46OnMove);
                if (rc46PanelInstalled && rc46Pw && !rc46Pw.isDestroyed()) {
                  rc46Pw.setBounds = rc46Porig.setBounds;
                  rc46Pw.setPosition = rc46Porig.setPosition;
                  rc46Pw.setSize = rc46Porig.setSize;
                }
              } catch (e) {}
              try { await mjs('window.api.setUiSettings({motion:"standard"})'); } catch (e) {}
              try { await ensurePanelClosed(); } catch (e) {}
              try { await waitTransition('RC46 清理关闭面板'); } catch (e) {}
              try { await setTextarea(''); } catch (e) {}
              try { await switchTabReal('note'); } catch (e) {}
              try {
                const cur46End = qn.getDebugState().ballPos;
                if (cur46End && (cur46End.x !== rc46StartPos.x || cur46End.y !== rc46StartPos.y)) {
                  await syntheticDrag(rc46StartPos.x - cur46End.x, rc46StartPos.y - cur46End.y);
                  await waitFor(() => { const p = qn.getDebugState().ballPos; return p && p.x === rc46StartPos.x && p.y === rc46StartPos.y; }, 'RC46 恢复球初始位置', 4000).catch(() => {});
                }
              } catch (e) {}
              await sleep(120);
            }
          }
        } catch (e) {
          check(false, 'RC44 悬浮球监控器 / 产出条 / 去重防闪跳测试执行异常', e && (e.stack || e.message || e));
        } finally {
          try { fs.rmSync(rc44Dir, { recursive: true, force: true }); } catch (e) {}
          try { fs.rmSync(rc44BaseProj, { recursive: true, force: true }); } catch (e) {}
          restoreRc44Ledger();
          try {
            let stNow = await qstate().catch(() => null);
            if (!stNow || !stNow.active || stNow.active.id !== 'P201') {
              try { if (!stNow || !stNow.panelOpen) await ensurePanelOpen(); } catch (e) {}
              try { await chooseActive(projA); } catch (e) {}
              await waitQState(s => s.active && s.active.id === 'P201', 'RC44 清理恢复激活项目 P201', 4000).catch(() => {});
            }
          } catch (e) {}
          try { await mjs('window.api.setUiSettings({motion:"standard"})'); } catch (e) {}
          await sleep(140);
          try { await qjs('window.qnApi && window.qnApi.markOutputsRead ? window.qnApi.markOutputsRead({ all: true, reason: "rc44-cleanup" }) : null'); } catch (e) {}
          try { qn.refresh(true); } catch (e) {}
          await waitQState(s => s.recentOutputs && s.recentOutputs.length === 0 && s.unreadOutputs && s.unreadOutputs.length === 0 && s.newOutputs && s.newOutputs.length === 0 && s.focusedOpen && s.focusedOpen.status === 'none', 'RC44 清理后状态恢复', 6000).catch(() => {});
          await waitFor(() => { const d = qn.getDebugState(); return d.unread.count === 0 && d.strip.visible === false && d.strip.queueCount === 0; }, 'RC44 清理后产出条/未读清空', 4000).catch(() => {});
          try { await switchTabReal('note'); } catch (e) {}
          try { await ensurePanelClosed(); } catch (e) {}
        }
      }

      // 恢复浅色默认（persist 模式验证重启后激活项目与球位置恢复）
      await mjs('window.api.setUiSettings({theme:"light",accent:"jade",fontSize:"standard",density:"standard"})');
      await sleep(200);
      await ensurePanelClosed();
      clearStatuses();
    }

    } finally {
      try { await clipboard.writeText(prevClipboard); } catch (e) {}
    }

    return finish();
  } catch (e) {
    check(false, '回归执行异常：' + (e && e.message || e), e && e.stack ? String(e.stack).slice(0, 1200) : String(e));
    try { if (mode === 'main') { /* 清理测试状态，避免残留进程 */ } } catch (err) {}
    return finish();
  }
}

module.exports = { runRegression };
