'use strict';

/* RC46：悬浮球独立窗口渲染层（quicknote-ball.html）。
 * 只渲染悬浮球本身（60px 球 + 未读徽标 + 6 种球样式 + 悬停/按下视觉），不含任何面板节点；
 * 点击（4px 阈值内）通知主进程 toggle 面板窗口；拖动通知主进程移动球窗口并联动面板窗口。
 * RC46 规则：面板打开/关闭/切页签/进详情/改尺寸期间，球窗口不被移动、不隐藏、不淡入、不缩放切换——
 * 本渲染层只按状态更新 tooltip / aria-expanded / 未读徽标，不切换任何球视觉类（.qn-root 不加 is-open 变暗）。 */
(function () {
  var qn = window.qnApi;
  var ROOT = document.getElementById('qn-root');
  var BALL = document.getElementById('qn-ball');
  var BALL_DOT = document.getElementById('qn-ball-dot');
  var state = null;
  var lastStateJson = '';
  var lastAppearance = null;
  var applyCount = 0;
  var skipSameRevCount = 0;
  var lastUnreadIdSet = {};
  var unreadPulseTimer = null;
  var suppressClick = false;
  var ballKeyBlocked = false;
  var drag = null;
  var systemThemeMq = null;
  try { systemThemeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null; } catch (e) { systemThemeMq = null; }

  function currentContentProject() {
    if (!state) return null;
    return state.contentProject || state.focusProject || state.active || null;
  }
  function currentFocusInfo() {
    if (!state) return { status: 'none' };
    if (state.focusedOpen && typeof state.focusedOpen === 'object' && state.focusedOpen.status) return state.focusedOpen;
    return state.currentOpen || { status: 'none' };
  }
  function unreadOutputs() {
    return (state && Array.isArray(state.unreadOutputs)) ? state.unreadOutputs : [];
  }
  function unreadCount() { return unreadOutputs().length; }
  function unreadTitleSuffix() {
    var n = unreadCount();
    return n > 0 ? (' · ' + n + ' 条新产出未读') : '';
  }

  /* ---------------- 主题 / 外观（与面板窗口同一套 data-* 属性与 CSS 令牌） ---------------- */
  function resolveTheme(pref) {
    if (pref === 'dark') return 'dark';
    if (pref === 'light') return 'light';
    if (pref === 'system' && systemThemeMq) return systemThemeMq.matches ? 'dark' : 'light';
    return 'light';
  }
  function applyAppearance(a) {
    a = a || {};
    lastAppearance = a;
    var root = document.documentElement;
    var themePref = ['light', 'dark', 'system'].indexOf(a.theme) >= 0 ? a.theme : 'light';
    root.setAttribute('data-theme', resolveTheme(themePref));
    root.setAttribute('data-theme-pref', themePref);
    root.setAttribute('data-accent', ['jade', 'indigo', 'graphite'].indexOf(a.accent) >= 0 ? a.accent : 'jade');
    root.setAttribute('data-font', ['small', 'standard', 'large', 'xlarge'].indexOf(a.fontSize) >= 0 ? a.fontSize : 'standard');
    root.setAttribute('data-density', ['compact', 'standard', 'relaxed'].indexOf(a.density) >= 0 ? a.density : 'standard');
    root.setAttribute('data-font-family', a.fontFamily === 'system' ? 'system' : 'default');
    root.setAttribute('data-motion', a.motion === 'reduced' ? 'reduced' : 'standard');
    root.setAttribute('data-ball-style', ['helper', 'nib', 'porcelain', 'mark', 'ring', 'note'].indexOf(a.ballStyle) >= 0 ? a.ballStyle : 'helper');
    root.setAttribute('data-ball-visible', a.showBall === false ? 'false' : 'true');
  }
  if (systemThemeMq) {
    var onSystemTheme = function () {
      if (lastAppearance && lastAppearance.theme === 'system') applyAppearance(lastAppearance);
    };
    try {
      if (typeof systemThemeMq.addEventListener === 'function') systemThemeMq.addEventListener('change', onSystemTheme);
      else if (typeof systemThemeMq.addListener === 'function') systemThemeMq.addListener(onSystemTheme);
    } catch (e) {}
  }

  /* ---------------- 未读徽标 ---------------- */
  function renderUnreadBadge() {
    var n = unreadCount();
    if (n <= 0) {
      BALL_DOT.hidden = true;
      BALL_DOT.textContent = '';
      BALL_DOT.removeAttribute('data-count');
      BALL_DOT.classList.remove('is-many');
      return;
    }
    BALL_DOT.textContent = n > 9 ? '9+' : String(n);
    BALL_DOT.setAttribute('data-count', String(n));
    BALL_DOT.classList.toggle('is-many', n > 9);
    BALL_DOT.hidden = false;
  }
  function pulseUnreadBadge() {
    if (!BALL_DOT || BALL_DOT.hidden) return;
    if (document.documentElement.getAttribute('data-motion') === 'reduced') return;
    BALL_DOT.classList.remove('is-pulse');
    void BALL_DOT.offsetWidth;
    BALL_DOT.classList.add('is-pulse');
    clearTimeout(unreadPulseTimer);
    unreadPulseTimer = setTimeout(function () { BALL_DOT.classList.remove('is-pulse'); }, 1200);
  }
  function renderBall() {
    var active = state && state.active;
    var cur = currentFocusInfo();
    var unreadSuffix = unreadTitleSuffix();
    if (cur && cur.status === 'unsaved') {
      BALL.classList.remove('is-inactive');
      var ut = cur.title || '无标题项目';
      var up = cur.projectName ? ('（' + cur.projectName + '）') : '';
      BALL.title = '未保存新工程：' + ut + up + ' · 点击打开速记' + unreadSuffix;
      BALL.setAttribute('aria-label', '未保存新工程 ' + ut + up + '，打开速记面板' + (unreadSuffix ? ('（' + unreadCount() + ' 条新产出未读）') : ''));
    } else if (cur && (cur.status === 'open' || cur.status === 'outside' || cur.status === 'active' || cur.status === 'other')) {
      BALL.classList.remove('is-inactive');
      var fl = cur.displayName || cur.fileName || cur.title || '';
      var fp = cur.projectName ? ('（' + cur.projectName + '）') : (cur.status === 'outside' ? '（项目外）' : '');
      BALL.title = '当前工程：' + fl + fp + ' · 点击打开速记' + unreadSuffix;
      BALL.setAttribute('aria-label', '当前工程 ' + fl + fp + '，打开速记面板' + (unreadSuffix ? ('（' + unreadCount() + ' 条新产出未读）') : ''));
    } else if (active) {
      BALL.classList.remove('is-inactive');
      BALL.title = '当前激活：' + (active.name || active.id || '') + ' · 点击打开速记' + unreadSuffix;
      BALL.setAttribute('aria-label', '当前激活项目 ' + (active.name || '') + '，打开速记面板' + (unreadSuffix ? ('（' + unreadCount() + ' 条新产出未读）') : ''));
    } else {
      BALL.classList.add('is-inactive');
      BALL.title = '未激活项目 · 点击打开速记' + unreadSuffix;
      BALL.setAttribute('aria-label', '未激活项目，打开速记面板' + (unreadSuffix ? ('（' + unreadCount() + ' 条新产出未读）') : ''));
    }
    var aw = state && state.aeWatch;
    var awText = aw && (aw.unknown ? '未能识别当前 AE 工程' : (aw.busy ? 'AE 正忙' : ''));
    if (awText) {
      BALL.title = awText + ' · ' + BALL.title;
      BALL.setAttribute('aria-label', awText + '，' + BALL.getAttribute('aria-label'));
    }
    renderUnreadBadge();
  }

  /* ---------------- 状态应用（只作用于球：不移动/不淡入/不改变球视觉） ---------------- */
  function applyState(next) {
    if (!next || typeof next !== 'object') return false;
    var json = '';
    try { json = JSON.stringify(next); } catch (e) { json = ''; }
    if (state && next.rev && state.rev && next.rev < state.rev) return false;
    if (state && next.rev && state.rev && next.rev === state.rev && json && json === lastStateJson) {
      skipSameRevCount += 1;
      return false;
    }
    var nextUnread = Array.isArray(next.unreadOutputs) ? next.unreadOutputs : [];
    var nextUnreadSet = {};
    var hasNewUnread = false;
    for (var ui = 0; ui < nextUnread.length; ui++) {
      var ur = nextUnread[ui] || {};
      var uid = String(ur.unreadId || ur.outputId || ur.key || '');
      if (!uid) continue;
      nextUnreadSet[uid] = true;
      if (!lastUnreadIdSet[uid]) hasNewUnread = true;
    }
    state = next;
    lastStateJson = json || lastStateJson;
    applyCount += 1;
    lastUnreadIdSet = nextUnreadSet;
    lastAppearance = null;
    applyAppearance(next.appearance);
    var layout = next.layout || {};
    ROOT.setAttribute('data-side', layout.side || 'right');
    BALL.setAttribute('aria-expanded', next.panelOpen ? 'true' : 'false');
    ROOT.classList.toggle('is-panel-open', !!next.panelOpen);
    renderBall();
    if (hasNewUnread && nextUnread.length) pulseUnreadBadge();
    return true;
  }

  /* ---------------- 事件：点击 toggle / 拖动 ---------------- */
  BALL.addEventListener('click', function (e) {
    if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
    if (ballKeyBlocked) {
      e.preventDefault();
      ballKeyBlocked = false;
      return;
    }
    e.preventDefault();
    try {
      var p = qn.togglePanel();
      if (p && typeof p.then === 'function') p.then(function (st) { if (st) applyState(st); }).catch(function () {});
    } catch (err) {}
  });
  BALL.addEventListener('keydown', function (e) {
    var isActivate = e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space' || e.code === 'Enter';
    if (!isActivate) return;
    if (state && state.panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      ballKeyBlocked = true;
    }
  });
  BALL.addEventListener('keyup', function (e) {
    if (!ballKeyBlocked) return;
    var isActivate = e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space' || e.code === 'Enter';
    if (!isActivate) return;
    e.preventDefault();
    e.stopPropagation();
    setTimeout(function () { ballKeyBlocked = false; }, 120);
  });
  /* RC46 复核 P2-2：指针坐标校验。pointercancel / 捕获丢失事件不携带可信坐标（Chromium 触摸取消报 screenX=0/screenY=0；
   * 合成取消事件默认 (0,0)）；起始点非 (0,0) 时把 (0,0) 视为占位坐标（不更新最后已知坐标、不参与拖动），
   * 取消时 qn.dragEnd({}) 让主进程回退到最后一次 move 的位移（lastDx/lastDy），球停在最后拖动位置而不是跳到工作区原点并持久化。 */
  function pointerCoordsValid(x, y) {
    return typeof x === 'number' && typeof y === 'number' && isFinite(x) && isFinite(y);
  }
  function isPlaceholderZero(x, y, d) {
    return x === 0 && y === 0 && (!d || d.startX !== 0 || d.startY !== 0);
  }
  BALL.addEventListener('pointerdown', function (e) {
    if (e.button != null && e.button !== 0) return;
    suppressClick = false;
    drag = {
      pointerId: e.pointerId,
      startX: e.screenX,
      startY: e.screenY,
      lastX: e.screenX,
      lastY: e.screenY,
      dragging: false
    };
    try { BALL.setPointerCapture(e.pointerId); } catch (err) {}
  });
  BALL.addEventListener('pointermove', function (e) {
    if (!drag) return;
    if (drag.pointerId != null && e.pointerId != null && e.pointerId !== drag.pointerId) return;
    var px = e.screenX, py = e.screenY;
    if (!pointerCoordsValid(px, py) || isPlaceholderZero(px, py, drag)) return;
    drag.lastX = px;
    drag.lastY = py;
    var dx = px - drag.startX;
    var dy = py - drag.startY;
    if (!drag.dragging) {
      if (Math.sqrt(dx * dx + dy * dy) < 4) return;
      drag.dragging = true;
      suppressClick = true;
      try { qn.dragStart({ screenX: drag.startX, screenY: drag.startY }); } catch (err) {}
    }
    try { qn.dragMove({ screenX: px, screenY: py }); } catch (err) {}
    if (e.cancelable) e.preventDefault();
  });
  function endBallPointer(e, cancelled) {
    if (!drag) return;
    var d = drag;
    drag = null;
    try { BALL.releasePointerCapture(d.pointerId); } catch (err) {}
    if (!d.dragging) return;
    suppressClick = true;
    /* 仅 pointerup 且坐标可信（有限数、非占位 (0,0)）时使用事件坐标；pointercancel / lostpointercapture 一律传空对象，
     * 由主进程用最后一次 move 的位移落位（不产生额外位移，球停在最后拖动位置）。 */
    var payload = {};
    if (!cancelled && e && pointerCoordsValid(e.screenX, e.screenY)) {
      var ux = e.screenX, uy = e.screenY;
      if (!isPlaceholderZero(ux, uy, d)) payload = { screenX: ux, screenY: uy };
      else if (pointerCoordsValid(d.lastX, d.lastY) && !isPlaceholderZero(d.lastX, d.lastY, d)) payload = { screenX: d.lastX, screenY: d.lastY };
    }
    try {
      var p = qn.dragEnd(payload);
      if (p && typeof p.then === 'function') p.then(function (st) { if (st) applyState(st); }).catch(function () {});
    } catch (err) {}
    setTimeout(function () { suppressClick = false; }, 100);
  }
  BALL.addEventListener('pointerup', function (e) { endBallPointer(e, false); });
  BALL.addEventListener('pointercancel', function (e) { endBallPointer(e, true); });
  BALL.addEventListener('lostpointercapture', function (e) { if (drag) endBallPointer(e, true); });

  /* ---------------- 启动 ---------------- */
  try { qn.onState(function (s) { applyState(s); }); } catch (e) {}
  try {
    qn.getState().then(function (s) { applyState(s); }).catch(function () {});
  } catch (e) {}

  /* ---------------- 调试 / 自动化钩子（与旧单窗口 __qn 的球相关字段保持同口径） ---------------- */
  window.__qn = {
    getState: function () { return state; },
    panelOpen: function () { return !!(state && state.panelOpen); },
    layout: function () { return state && state.layout; },
    appearance: function () {
      var root = document.documentElement;
      return {
        theme: root.getAttribute('data-theme'),
        accent: root.getAttribute('data-accent'),
        font: root.getAttribute('data-font'),
        density: root.getAttribute('data-density'),
        ballStyle: root.getAttribute('data-ball-style') || 'helper',
        ballVisible: root.getAttribute('data-ball-visible') !== 'false',
        showBall: root.getAttribute('data-ball-visible') !== 'false'
      };
    },
    ballVisible: function () {
      var wrap = document.getElementById('qn-ball-wrap');
      if (!wrap) return false;
      var cs = getComputedStyle(wrap);
      var r = wrap.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    },
    ballWrapDisplay: function () { return getComputedStyle(document.getElementById('qn-ball-wrap')).display; },
    ball: function () {
      var root = document.documentElement;
      var style = root.getAttribute('data-ball-style') || 'helper';
      var cs = getComputedStyle(BALL);
      var core = document.querySelector('.qn-ball-core');
      var coreCs = core ? getComputedStyle(core) : null;
      var face = document.querySelector('.qn-ball-face');
      var faceCs = face ? getComputedStyle(face) : null;
      var eyes = document.querySelectorAll('.qn-ball-eye');
      var eye0 = eyes[0] || null;
      var nib = document.querySelector('.qn-ball-nib');
      var nibCs = nib ? getComputedStyle(nib) : null;
      var nibShape = document.querySelector('.qn-ball-nib-shape');
      var nibShapeCs = nibShape ? getComputedStyle(nibShape) : null;
      var mark = document.querySelector('.qn-ball-mark');
      var markFront = document.querySelector('.qn-ball-mark-front');
      var markBack = document.querySelector('.qn-ball-mark-back');
      var markBackCs = markBack ? getComputedStyle(markBack) : null;
      var markFrontCs = markFront ? getComputedStyle(markFront) : null;
      var note = document.querySelector('.qn-ball-note');
      var lines = document.querySelectorAll('.qn-ball-note-line');
      var line0 = lines[0] || null;
      var line0Cs = line0 ? getComputedStyle(line0) : null;
      var fold = document.querySelector('.qn-ball-note-fold');
      var dot = BALL_DOT;
      var dotCs = dot ? getComputedStyle(dot) : null;
      function vis(el) {
        if (!el) return false;
        var s = getComputedStyle(el);
        var r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0 && r.width > 0 && r.height > 0;
      }
      var br = BALL.getBoundingClientRect();
      var coreRect = core ? core.getBoundingClientRect() : null;
      var dotRect = dot ? dot.getBoundingClientRect() : null;
      return {
        style: style,
        theme: root.getAttribute('data-theme'),
        inactive: BALL.classList.contains('is-inactive'),
        title: BALL.title,
        ariaLabel: BALL.getAttribute('aria-label'),
        ariaExpanded: BALL.getAttribute('aria-expanded'),
        charCount: document.querySelectorAll('.qn-ball-char, #qn-ball-char').length,
        ballRect: { width: Math.round(br.width), height: Math.round(br.height) },
        coreRect: coreRect ? { width: Math.round(coreRect.width * 10) / 10, height: Math.round(coreRect.height * 10) / 10 } : null,
        ballBg: cs.backgroundColor,
        ballBorderColor: cs.borderTopColor,
        ballBorderWidth: cs.borderTopWidth,
        ballRadius: cs.borderTopLeftRadius,
        ballBoxShadow: cs.boxShadow,
        ballTransform: cs.transform,
        coreBg: coreCs ? coreCs.backgroundColor : '',
        coreTransform: coreCs ? coreCs.transform : '',
        coreBoxShadow: coreCs ? coreCs.boxShadow : '',
        faceVisible: vis(face),
        faceOpacity: faceCs ? faceCs.opacity : '',
        faceAnimation: faceCs ? faceCs.animationName : '',
        eyeCount: eyes.length,
        eyeVisible: eyes.length > 0 && vis(eyes[0]),
        eyeBg: eye0 ? getComputedStyle(eye0).backgroundColor : '',
        nibVisible: vis(nib),
        nibFill: nibShapeCs ? nibShapeCs.fill : '',
        nibOpacity: nibCs ? nibCs.opacity : '',
        markVisible: vis(mark),
        markFrontBg: markFrontCs ? markFrontCs.backgroundColor : '',
        markBackBorderColor: markBackCs ? markBackCs.borderTopColor : '',
        markBackBorderWidth: markBackCs ? markBackCs.borderTopWidth : '',
        markBackShadow: markBackCs ? markBackCs.boxShadow : '',
        noteVisible: vis(note),
        noteBg: coreCs ? coreCs.backgroundColor : '',
        noteRadius: coreCs ? (coreCs.borderTopLeftRadius + ' ' + coreCs.borderTopRightRadius + ' ' + coreCs.borderBottomRightRadius + ' ' + coreCs.borderBottomLeftRadius) : '',
        noteLineCount: lines.length,
        noteLineOpacity: line0Cs ? line0Cs.opacity : '',
        noteLineBg: line0Cs ? line0Cs.backgroundColor : '',
        noteFoldVisible: vis(fold),
        noteFoldBg: fold ? getComputedStyle(fold).backgroundImage : '',
        dotHidden: dot.hidden,
        dotVisible: !dot.hidden && vis(dot),
        dotBg: dotCs ? dotCs.backgroundColor : '',
        dotBorderColor: dotCs ? dotCs.borderTopColor : '',
        dotRect: dotRect ? { x: Math.round(dotRect.x), y: Math.round(dotRect.y), width: Math.round(dotRect.width), height: Math.round(dotRect.height) } : null,
        dotText: dot ? dot.textContent : '',
        dotCount: dot ? (Number(dot.getAttribute('data-count')) || 0) : 0,
        dotPulse: !!(dot && dot.classList.contains('is-pulse')),
        dotAnimation: dotCs ? dotCs.animationName : '',
        ballOpacity: cs.opacity
      };
    },
    unread: function () {
      var list = unreadOutputs();
      var r = BALL_DOT ? BALL_DOT.getBoundingClientRect() : null;
      var cs = BALL_DOT ? getComputedStyle(BALL_DOT) : null;
      return {
        count: list.length,
        ids: list.map(function (r0) { return String(r0 && (r0.unreadId || r0.outputId || r0.key) || ''); }).filter(Boolean),
        items: list.map(function (r0) {
          return {
            unreadId: String(r0 && (r0.unreadId || r0.outputId || '') || ''),
            fileName: r0 ? (r0.fileName || r0.name || '') : '',
            fullPath: r0 ? (r0.fullPath || '') : '',
            kind: r0 ? (r0.kind || 'file') : 'file',
            projectPath: r0 ? (r0.projectPath || '') : ''
          };
        }),
        badgeHidden: BALL_DOT.hidden,
        badgeText: BALL_DOT.textContent,
        badgeCount: Number(BALL_DOT.getAttribute('data-count')) || 0,
        badgePulse: BALL_DOT.classList.contains('is-pulse'),
        badgeVisible: !BALL_DOT.hidden && !!r && r.width > 0 && r.height > 0 && !!cs && cs.display !== 'none' && cs.visibility !== 'hidden',
        badgeRect: r ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null,
        badgeBg: cs ? cs.backgroundColor : '',
        badgeColor: cs ? cs.color : '',
        badgeRadius: cs ? cs.borderRadius : '',
        badgeAnimation: cs ? cs.animationName : '',
        title: BALL.title,
        ariaLabel: BALL.getAttribute('aria-label') || ''
      };
    },
    transition: function () {
      var rootCs = getComputedStyle(ROOT);
      var wrap = document.getElementById('qn-ball-wrap');
      var wrapCs = wrap ? getComputedStyle(wrap) : null;
      var ballCs = BALL ? getComputedStyle(BALL) : null;
      var br = BALL ? BALL.getBoundingClientRect() : null;
      var wr = wrap ? wrap.getBoundingClientRect() : null;
      return {
        __qnTransition: true,
        scope: 'ball',
        applyCount: applyCount,
        skipSameRevCount: skipSameRevCount,
        switching: false,
        rootClass: ROOT.className,
        panelOpen: !!(state && state.panelOpen),
        ballVisibility: ballCs ? ballCs.visibility : '',
        ballOpacity: ballCs ? ballCs.opacity : '',
        ballTransform: ballCs ? ballCs.transform : '',
        ballAnimation: ballCs ? ballCs.animationName : '',
        ballWrapOpacity: wrapCs ? wrapCs.opacity : '',
        ballWrapAnimation: wrapCs ? wrapCs.animationName : '',
        ballWrapEnter: wrap ? wrap.classList.contains('is-enter') : false,
        ballWrapVisibility: wrapCs ? wrapCs.visibility : '',
        ballWrapDisplay: wrapCs ? wrapCs.display : '',
        ballWrapRect: wrap ? { x: Math.round(wr.x), y: Math.round(wr.y), left: wrap.offsetLeft, top: wrap.offsetTop, width: Math.round(wr.width), height: Math.round(wr.height) } : null,
        holdBall: false,
        holdFallbackPending: false,
        holdTolerance: 0,
        rootScrollLeft: ROOT ? ROOT.scrollLeft : 0,
        rootScrollTop: ROOT ? ROOT.scrollTop : 0,
        rootVisibility: rootCs.visibility,
        ballRect: br ? { x: Math.round(br.x), y: Math.round(br.y), width: Math.round(br.width), height: Math.round(br.height) } : null,
        panelElementCount: document.querySelectorAll('#qn-panel, .qn-panel, #qn-toast').length,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        stateRev: state ? state.rev : 0,
        reducedMotion: document.documentElement.getAttribute('data-motion') === 'reduced'
      };
    },
    ballRect: function () { var r = BALL.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }
  };
})();
