'use strict';

/* 速记面板渲染层（面板 v4，RC46 两窗口拆分）。
 * 只承载面板窗口内容（速记 / 快捷打开 / 最近产出页签 + 面板内工程详情子页）；悬浮球在独立窗口（quicknote-ball.js）。
 * 数据来自主进程 quicknote:state 推送，切换入口 __qnSyncApply / __qnEndTransition 只作用于面板窗口自身。 */
(function () {
  var qn = window.qnApi;
  function qnCode(p){ return !p ? '' : (typeof p.code === 'string' ? p.code : (p.id || '')); }
  var ROOT = document.getElementById('qn-root');
  var PANEL = document.getElementById('qn-panel');
  var PROJ_NAME = document.getElementById('qn-proj-name');
  var PROJ_ID = document.getElementById('qn-proj-id');
  var PROJ_STATE = document.getElementById('qn-proj-state');
  var SWITCH_BTN = document.getElementById('qn-switch-btn');
  var SWITCH_MENU = document.getElementById('qn-switch-menu');
  var CLOSE_BTN = document.getElementById('qn-close-btn');
  var TAB_NOTE = document.getElementById('qn-tab-note');
  var TAB_OPEN = document.getElementById('qn-tab-open');
  var TAB_OUTPUTS = document.getElementById('qn-tab-outputs');
  var TAB_NOTE_PANEL = document.getElementById('qn-tab-panel-note');
  var TAB_OPEN_PANEL = document.getElementById('qn-tab-panel-open');
  var TAB_OUTPUTS_PANEL = document.getElementById('qn-tab-panel-outputs');
  var TAB_OPEN_COUNT = document.getElementById('qn-tab-open-count');
  var TAB_OUTPUTS_COUNT = document.getElementById('qn-tab-outputs-count');
  var EYEBROW = document.getElementById('qn-eyebrow');
  var DOCS = document.getElementById('qn-docs');
  var DOC_CHIPS = document.getElementById('qn-doc-chips');
  var FOLLOW_BTN = document.getElementById('qn-follow-btn');
  var AEWATCH = document.getElementById('qn-aewatch');
  var aeWatchHtml = '';
  var OUTSIDE_NOTICE = document.getElementById('qn-outside-notice');
  var OUTSIDE_TEXT = document.getElementById('qn-outside-text');
  var OUTSIDE_FOLDER = document.getElementById('qn-outside-folder');
  var OUTSIDE_REGISTER = document.getElementById('qn-outside-register');
  var OUTPUTS_SCROLL = document.getElementById('qn-outputs-scroll');
  var OUTPUTS_MISSING = document.getElementById('qn-outputs-missing');
  var OUTPUT_LIST = document.getElementById('qn-output-list');
  var OUTPUTS_EMPTY = document.getElementById('qn-outputs-empty');
  var PATH_EL = document.getElementById('qn-path');
  var OPEN_FOLDER_BTN = document.getElementById('qn-open-folder');
  var COPY_PATH_BTN = document.getElementById('qn-copy-path');
  var INACTIVE_HINT = document.getElementById('qn-inactive-hint');
  var CURRENT = document.getElementById('qn-current');
  var TEXTAREA = document.getElementById('qn-note-input');
  var TARGET = document.getElementById('qn-target');
  var SAVE_BTN = document.getElementById('qn-save-btn');
  var NOTE_COUNT = document.getElementById('qn-note-count');
  var HINT = document.getElementById('qn-note-hint');
  var ERROR = document.getElementById('qn-note-error');
  var RECENT = document.getElementById('qn-recent');
  var OPEN_FILTERS = document.getElementById('qn-open-filters');
  var OPEN_SCROLL = document.getElementById('qn-open-scroll');
  var OPEN_LIST = document.getElementById('qn-open-list');
  var OPEN_EMPTY = document.getElementById('qn-open-empty');
  var OPEN_HOME = document.getElementById('qn-open-home');
  var OPEN_ALL = document.getElementById('qn-open-all');
  var TOAST = document.getElementById('qn-toast');
  var DETAIL_VIEW = document.getElementById('qn-detail-view');
  var DETAIL_SCROLL = document.getElementById('qn-detail-scroll');
  var DETAIL_BACK_LABEL = document.getElementById('qn-detail-back-label');
  var DETAIL_ICO = document.getElementById('qn-detail-ico');
  var DETAIL_NAME = document.getElementById('qn-detail-name');
  var DETAIL_MARK = document.getElementById('qn-detail-mark');
  var DETAIL_NOW = document.getElementById('qn-detail-now');
  var DETAIL_FILE = document.getElementById('qn-detail-file');
  var DETAIL_MTIME = document.getElementById('qn-detail-mtime');
  var DETAIL_KIND = document.getElementById('qn-detail-kind');
  var DETAIL_REL = document.getElementById('qn-detail-rel');
  var DETAIL_NOTE_TIME = document.getElementById('qn-detail-note-time');
  var DETAIL_NOTE_CARD = document.getElementById('qn-detail-note-card');
  var DETAIL_NOTE_FULL = document.getElementById('qn-detail-note-full');
  var DETAIL_INPUT = document.getElementById('qn-detail-input');
  var DETAIL_COUNT = document.getElementById('qn-detail-count');
  var DETAIL_SAVE = document.getElementById('qn-detail-save');
  var DETAIL_ERROR = document.getElementById('qn-detail-error');
  var DETAIL_OPEN = document.getElementById('qn-detail-open');

  var TEXTAREA_MIN_H = 112;
  var TEXTAREA_MAX_H = 200;
  /* RC46 复核 N-1：短高度面板内容自适应（水平回退 / 垂直收缩到 340–404px 时输入框与保存行不得坍缩） */
  var NOTE_TEXTAREA_FLOOR_H = 56;
  var NOTE_COMPACT_PANEL_H = 400;
  var DETAIL_MIN_H = 58;
  var DETAIL_MAX_H = 120;
  var COMPOSITION_END_GUARD_MS = 150;
  var FILTERS = ['all', 'main', 'key', 'test', 'normal'];

  var MARK_LABEL = { main: '主工程', key: '重点', test: '测试' };
  var MARK_SVG = {
    main: '<path d="M10 2.4l2.35 4.76 5.25.76-3.8 3.7.9 5.23L10 14.38l-4.7 2.47.9-5.23-3.8-3.7 5.25-.76z" fill="currentColor" stroke="none"/>',
    key: '<path d="M5.3 2.6v14.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"/><path d="M6.1 3.1h8.6l-1.9 3.35 1.9 3.35H6.1z" fill="currentColor" stroke="none"/>',
    test: '<path d="M8.1 3h3.8M8.5 3v4.2l-3.9 7.1A1.9 1.9 0 006.3 17.2h7.4a1.9 1.9 0 001.7-2.9L11.5 7.2V3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.4 11.6h7.2l1.5 2.6H4.9z" fill="currentColor" stroke="none"/>',
    none: '<circle cx="10" cy="10" r="2.7" fill="none" stroke="currentColor" stroke-width="1.4"/>'
  };
  var SOFT_META = {
    AE: { label: 'After Effects', app: 'AE', ext: '.aep' },
    C4D: { label: 'Cinema 4D', app: 'C4D', ext: '.c4d' },
    BL: { label: 'Blender', app: 'Blender', ext: '.blend' },
    PR: { label: 'Premiere Pro', app: 'PR', ext: '.prproj' }
  };
  var BUNDLED_SOFT_ICONS = {
    AE: 'icons/ae.svg',
    C4D: 'icons/c4d.svg',
    BL: 'icons/blender.svg',
    PR: 'icons/pr.svg'
  };
  var OUT_ICONS = {
    video: '<rect x="2.5" y="4.5" width="15" height="11" rx="2"/><path d="M8.2 7.4l4.4 2.6-4.4 2.6z" fill="currentColor" stroke="none"/>',
    sequence: '<rect x="2.5" y="4.5" width="4.5" height="11" rx="1"/><rect x="7.75" y="4.5" width="4.5" height="11" rx="1"/><rect x="13" y="4.5" width="4.5" height="11" rx="1"/>',
    image: '<rect x="2.8" y="4" width="14.4" height="12" rx="2"/><circle cx="7" cy="8.2" r="1.3" fill="currentColor" stroke="none"/><path d="M3.8 14l3.7-3.4 2.8 2.4 2.5-2 3.4 3"/>',
    audio: '<path d="M4 12V8M7 14V6M10 12.5v-5M13 15V5M16 11V9"/>',
    project: '<path d="M10 2.8l6.4 3.4v7.6L10 17.2l-6.4-3.4V6.2z"/><path d="M3.6 6.2L10 9.6l6.4-3.4M10 9.6v7.6"/>',
    file: '<path d="M5 2.8h6.2L15 6.6v10.6H5z"/><path d="M11.2 2.8v3.8H15"/>'
  };

  var state = null;
  var activeTab = 'note';
  var openFilter = 'all';
  /* RC39 反馈 C：快捷打开范围 —— false=聚焦当前项目（默认，沿用原 contentProject 数据）；
     true=全部项目（按需经 quicknote:getAllEngineering 跨项目汇总）。 */
  var openScopeAll = false;
  var allQuickRows = null;
  var allQuickLoading = false;
  var allQuickError = '';
  /* RC39 复核 P2-4：全部项目缓存状态（主进程 5s 缓存 + 后台刷新推送） */
  var allQuickMeta = { cached: false, stale: false, scanning: false, scanId: 0, scannedAt: 0 };
  var allQuickReloadPending = false;
  var allQuickSeq = 0;
  var targetTouched = false;
  var composing = false;
  var lastCompositionEndAt = 0;
  var saving = false;
  var detailRel = '';
  var detailOrigin = 'open';
  var detailPrevTab = 'note';
  var detailSaving = false;
  var detailComposing = false;
  var detailLastCompositionEndAt = 0;
  var lastActiveKey = '';
  var lastContentKey = '';
  var lastFocusKey = '';
  var lastPanelOpen = false;
  var lastAppearance = null;
  var lastStateJson = '';
  var outputsReadPendingSig = '';
  var outputsReadDoneSig = '';
  var applyCount = 0;
  var skipSameRevCount = 0;
  var syncApplyCount = 0;
  var endTransitionCount = 0;
  /* RC46：面板窗口独立承载面板视觉，切换（打开/关闭/改位置）只作用于本窗口；不再有跨窗口的球 hold 逻辑
   * （球在独立球窗口，主进程切换面板时不会动球窗口 bounds）。 */
  var menuOpen = false;
  var toastTimer = null;
  var softwareIcons = {};
  var softwareIconsLoading = false;
  var systemThemeMq = null;
  try { systemThemeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null; } catch (e) { systemThemeMq = null; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function normKey(p) { return String(p == null ? '' : p).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase(); }
  function normRel(p) { return String(p == null ? '' : p).replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase(); }
  function sameRel(a, b) { return normRel(a) === normRel(b); }
  function markKey(m) { return (m === 'main' || m === 'key' || m === 'test') ? m : 'none'; }
  function markTitle(m) { var k = markKey(m); return k === 'none' ? '普通工程' : MARK_LABEL[k]; }
  function markBadgeHtml(m) {
    var k = markKey(m);
    var label = markTitle(m);
    return '<span class="qn-mark mark-' + k + '" role="img" aria-label="' + esc(label) + '" title="' + esc(label) + '">' +
      '<svg viewBox="0 0 20 20" aria-hidden="true">' + MARK_SVG[k] + '</svg></span>';
  }
  function markLabel(m) { return MARK_LABEL[markKey(m)] || ''; }
  function kindFromFileName(fileName) {
    var n = String(fileName || '').toLowerCase();
    if (/\.aep$/.test(n)) return 'AE';
    if (/\.c4d$/.test(n)) return 'C4D';
    if (/\.blend$/.test(n)) return 'BL';
    if (/\.prproj$/.test(n)) return 'PR';
    return '';
  }
  function normKind(k) {
    var s = String(k == null ? '' : k).trim().toUpperCase();
    return SOFT_META[s] ? s : '';
  }
  function resolveKind(kind, fileName) {
    return normKind(kind) || kindFromFileName(fileName);
  }
  function engKind(eng) {
    if (!eng) return '';
    return resolveKind(eng.kind, eng.fileName || eng.name || '');
  }
  function kindFullText(kind, fileName) {
    var k = resolveKind(kind, fileName);
    if (!k) return '工程文件';
    var meta = SOFT_META[k];
    return meta.label + ' · ' + meta.ext;
  }
  function kindLabel(kindOrFile, fileName) {
    if (fileName != null) return kindFullText(kindOrFile, fileName);
    var s = String(kindOrFile || '');
    if (SOFT_META[s.toUpperCase()]) return kindFullText(s, '');
    return kindFullText('', s);
  }
  function softIconHtml(kind, size) {
    var k = resolveKind(kind, '');
    var sizeCls = size === 'sm' ? ' qn-soft-sm' : (size === 'lg' ? ' qn-soft-lg' : '');
    if (!k) return '<span class="qn-soft-ico qn-soft-empty' + sizeCls + '" aria-hidden="true"></span>';
    var meta = SOFT_META[k];
    var src = softwareIcons[meta.app] || BUNDLED_SOFT_ICONS[k];
    return '<img class="qn-soft-ico' + sizeCls + '" src="' + esc(src) + '" alt="" draggable="false" title="' + esc(meta.label) + '" aria-label="' + esc(meta.label) + '" role="img">';
  }
  async function loadSoftwareIcons() {
    if (softwareIconsLoading) return;
    if (!qn || typeof qn.getSoftwareIcons !== 'function') return;
    softwareIconsLoading = true;
    try {
      var r = await qn.getSoftwareIcons();
      if (r && r.ok && r.icons && typeof r.icons === 'object') {
        var changed = false;
        for (var key in r.icons) {
          if (Object.prototype.hasOwnProperty.call(r.icons, key) && typeof r.icons[key] === 'string' && r.icons[key]) {
            if (softwareIcons[key] !== r.icons[key]) { softwareIcons[key] = r.icons[key]; changed = true; }
          }
        }
        if (changed && state) renderPanel(false);
      }
    } catch (e) {}
    softwareIconsLoading = false;
  }
  function findEngIn(list, relPath) {
    for (var i = 0; i < (list || []).length; i++) if (sameRel(list[i].relPath, relPath)) return list[i];
    return null;
  }
  function findEng(relPath) {
    return findEngIn((state && state.engineering) || [], relPath);
  }
  function isCurrentEng(eng) {
    if (!state || !eng) return false;
    if (typeof eng.isCurrent === 'boolean') return eng.isCurrent;
    var cur = state.currentOpen || {};
    if (cur.status !== 'active') return false;
    var curRel = cur.engRelPath || cur.relPath || '';
    return !!(curRel && sameRel(eng.relPath, curRel));
  }
  function contentProject() {
    if (!state) return null;
    return state.contentProject || state.focusProject || state.active || null;
  }
  function focusInfo() {
    if (!state) return { status: 'none' };
    if (state.focusedOpen && typeof state.focusedOpen === 'object' && state.focusedOpen.status) return state.focusedOpen;
    return state.currentOpen || { status: 'none' };
  }

  /* ---------------- 主题 / 外观 ---------------- */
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

  /* ---------------- 布局 ---------------- */
  function resetRootScroll() {
    try { ROOT.scrollLeft = 0; ROOT.scrollTop = 0; } catch (e) {}
    try {
      var se = document.scrollingElement || document.documentElement;
      if (se) { se.scrollLeft = 0; se.scrollTop = 0; }
    } catch (e) {}
  }
  /* RC46：面板窗口只按 layout.panel（面板可视矩形在面板窗口内的局部坐标）定位面板；
   * 球在独立球窗口内由 quicknote-ball.js 负责，不再读写任何球节点/局部坐标。 */
  function applyLayout(layout) {
    if (!layout) return;
    ROOT.setAttribute('data-side', layout.side || 'right');
    PANEL.setAttribute('data-side', layout.side || 'right');
    if (layout.panel) {
      PANEL.style.left = layout.panel.left + 'px';
      PANEL.style.top = layout.panel.top + 'px';
      PANEL.style.width = layout.panel.width + 'px';
      PANEL.style.height = layout.panel.height + 'px';
      syncShortTier(layout.panel.height);
    }
    positionToast();
    if (state && state.panelOpen) fitShortPanel();
  }

  /* RC46 复核 N-1：短高度面板（水平回退 / 垂直收缩）内容自适应。
   *  - 面板高度 < 400 切紧凑层（data-qn-h="compact"：减小面板 padding / gap、note-box 内边距 → 速记页多出约 20px）；
   *  - autoGrowTextarea 按「速记页 clientHeight − note-box 固定开销（边框/内边距/计数行/工程+保存行）」动态收缩输入框
   *    （下限 NOTE_TEXTAREA_FLOOR_H=56，常规上限 200），保证保存行始终留在面板内；
   *  - 速记页 #qn-tab-panel-note 纵向可滚动（最近备注 min-height 96，不再被压成 0，正常高度下列表仍铺满）。 */
  function syncShortTier(panelH) {
    var h = Number(panelH);
    if (!isFinite(h) || h <= 0) return;
    var tier = h < NOTE_COMPACT_PANEL_H ? 'compact' : '';
    if (PANEL.getAttribute('data-qn-h') !== tier) PANEL.setAttribute('data-qn-h', tier);
  }
  function noteBoxOverhead() {
    var box = document.getElementById('qn-note-box');
    if (!box || !TEXTAREA) return 0;
    return Math.max(0, box.offsetHeight - TEXTAREA.offsetHeight);
  }
  function noteTextareaMaxH() {
    if (!TAB_NOTE_PANEL || TAB_NOTE_PANEL.hidden || !TAB_NOTE_PANEL.clientHeight) return TEXTAREA_MAX_H;
    var avail = TAB_NOTE_PANEL.clientHeight - noteBoxOverhead();
    return Math.max(NOTE_TEXTAREA_FLOOR_H, Math.min(TEXTAREA_MAX_H, Math.floor(avail)));
  }
  function autoGrowTextarea() {
    if (!TEXTAREA) return;
    var maxH = noteTextareaMaxH();
    var minH = Math.min(TEXTAREA_MIN_H, maxH);
    TEXTAREA.style.maxHeight = maxH + 'px';
    TEXTAREA.style.minHeight = minH + 'px';
    TEXTAREA.style.height = 'auto';
    var h = Math.max(minH, Math.min(maxH, TEXTAREA.scrollHeight));
    TEXTAREA.style.height = h + 'px';
  }
  function fitShortPanel() {
    if (!PANEL) return;
    var h = (state && state.layout && state.layout.panel) ? Number(state.layout.panel.height) : 0;
    if (!h) h = PANEL.offsetHeight || 0;
    syncShortTier(h);
    if (state && state.panelOpen) autoGrowTextarea();
  }

  /* ---------------- 未读（面板页签/最近产出共用） ---------------- */
  function unreadOutputs() {
    return (state && Array.isArray(state.unreadOutputs)) ? state.unreadOutputs : [];
  }
  function unreadCount() { return unreadOutputs().length; }

  /* ---------------- 页签 ---------------- */
  function renderTabs() {
    var isNote = activeTab === 'note';
    var isOpen = activeTab === 'open';
    var isOutputs = activeTab === 'outputs';
    var inDetail = !!detailRel;
    TAB_NOTE.classList.toggle('is-active', isNote);
    TAB_OPEN.classList.toggle('is-active', isOpen);
    TAB_OUTPUTS.classList.toggle('is-active', isOutputs);
    TAB_NOTE.setAttribute('aria-selected', isNote ? 'true' : 'false');
    TAB_OPEN.setAttribute('aria-selected', isOpen ? 'true' : 'false');
    TAB_OUTPUTS.setAttribute('aria-selected', isOutputs ? 'true' : 'false');
    TAB_NOTE_PANEL.hidden = inDetail || !isNote;
    TAB_OPEN_PANEL.hidden = inDetail || !isOpen;
    TAB_OUTPUTS_PANEL.hidden = inDetail || !isOutputs;
    DETAIL_VIEW.hidden = !inDetail;
    CURRENT.hidden = inDetail;
    PANEL.classList.toggle('in-detail', inDetail);
    var count = (state && state.quickOpen) ? state.quickOpen.length : 0;
    TAB_OPEN_COUNT.textContent = String(count);
    var outCount = (state && state.recentOutputs) ? state.recentOutputs.length : 0;
    TAB_OUTPUTS_COUNT.textContent = String(outCount);
    if (DOCS) DOCS.hidden = inDetail || !shouldShowDocs();
    if (AEWATCH) AEWATCH.hidden = inDetail || !aeWatchHtml;
    if (OUTSIDE_NOTICE) OUTSIDE_NOTICE.hidden = inDetail || !(state && state.outsideSave && state.outsideSave.filePath);
  }
  function setTab(next) {
    var t = next === 'open' ? 'open' : (next === 'outputs' ? 'outputs' : 'note');
    var wasDetail = !!detailRel;
    if (wasDetail) {
      exitDetailState();
      activeTab = t;
      renderTabs();
      if (t === 'note' && state && state.panelOpen) {
        fitShortPanel();
        updateNoteCount();
        autoGrowTextarea();
        focusTextareaSoon();
      } else {
        blurActive();
      }
      return;
    }
    if (activeTab === t) {
      renderTabs();
      if (t === 'note' && state && state.panelOpen) fitShortPanel();
      if (t === 'outputs') renderOutputs();
      else if (t === 'open') renderQuickOpen();
      if (t === 'note' && state && state.panelOpen) focusTextareaNow();
      return;
    }
    activeTab = t;
    renderTabs();
    if (t === 'outputs') renderOutputs();
    else if (t === 'open') renderQuickOpen();
    if (t === 'note' && state && state.panelOpen) {
      fitShortPanel();
      updateNoteCount();
      autoGrowTextarea();
      focusTextareaSoon();
    }
  }

  /* ---------------- 面板各区块 ---------------- */
  function renderHeader() {
    var fp = (state && state.focusProject) || null;
    var cp = contentProject();
    var shown = fp || cp;
    if (EYEBROW) EYEBROW.textContent = fp ? '当前聚焦项目' : '当前激活项目';
    var curState = focusInfo() || { status: 'none' };
    if (shown) {
      PROJ_NAME.textContent = shown.name || shown.id || '未命名项目';
      PROJ_NAME.classList.remove('is-inactive');
      PROJ_NAME.title = shown.path || shown.name || '';
      if (qnCode(shown)) { PROJ_ID.textContent = qnCode(shown); PROJ_ID.hidden = false; }
      else { PROJ_ID.hidden = true; }
      if (PROJ_STATE) {
        var pcls = 'qn-proj-state';
        var plabel = '';
        if (curState.status === 'unsaved') { pcls += ' is-warn'; plabel = '未保存新工程'; }
        else if (curState.status === 'outside') { pcls += ' is-warn'; plabel = '项目外'; }
        else if (curState.status === 'other') { pcls += ' is-warn'; plabel = '其他项目'; }
        else if (curState.status === 'open' || curState.status === 'active') {
          pcls += ' is-ok';
          plabel = (curState.hostLabel || '') + ' 当前打开';
        } else { pcls += ' is-ok'; plabel = '当前激活'; }
        PROJ_STATE.className = pcls;
        PROJ_STATE.title = '当前工程状态：' + plabel;
        PROJ_STATE.hidden = false;
      }
    } else {
      PROJ_NAME.textContent = '未激活项目';
      PROJ_NAME.classList.add('is-inactive');
      PROJ_NAME.title = '请先选择激活项目';
      PROJ_ID.hidden = true;
      if (PROJ_STATE) { PROJ_STATE.className = 'qn-proj-state is-off'; PROJ_STATE.title = '当前无激活/聚焦工程'; PROJ_STATE.hidden = false; }
    }
    SWITCH_BTN.setAttribute('aria-expanded', menuOpen ? 'true' : 'false');
    renderSwitchMenu();
  }
  function renderSwitchMenu() {
    SWITCH_BTN.setAttribute('aria-expanded', menuOpen ? 'true' : 'false');
    if (!menuOpen) { SWITCH_MENU.hidden = true; SWITCH_MENU.innerHTML = ''; return; }
    var projects = (state && state.projects) || [];
    SWITCH_MENU.hidden = false;
    if (!projects.length) {
      SWITCH_MENU.innerHTML = '<div class="qn-menu-empty">还没有扫描到项目，请先到主窗口创建项目或选择项目根目录</div>';
      return;
    }
    var activeKey = state.active ? normKey(state.active.path) : '';
    var html = '';
    for (var i = 0; i < projects.length; i++) {
      var p = projects[i];
      var cur = activeKey && normKey(p.path) === activeKey;
      html += '<button class="qn-menu-item' + (cur ? ' is-current' : '') + '" type="button" role="menuitemradio" aria-checked="' + (cur ? 'true' : 'false') + '" data-qn-act="switch-project" data-project-path="' + esc(p.path) + '" title="' + esc(p.path) + '">' +
        (cur ? '<span class="qn-menu-check">✓</span>' : '<span class="qn-menu-check"></span>') +
        '<span class="qn-menu-id">' + esc(qnCode(p)) + '</span>' +
        '<span class="qn-menu-name">' + esc(p.name || '') + '</span>' +
      '</button>';
    }
    SWITCH_MENU.innerHTML = html;
  }
  function closeSwitchMenu() {
    if (!menuOpen && SWITCH_MENU.hidden) return;
    menuOpen = false;
    if (state) { SWITCH_MENU.hidden = true; SWITCH_MENU.innerHTML = ''; SWITCH_BTN.setAttribute('aria-expanded', 'false'); }
  }

  function renderPath() {
    var active = contentProject();
    if (active) {
      PATH_EL.textContent = active.path || '';
      PATH_EL.title = active.path || '';
      PATH_EL.classList.remove('is-empty');
      OPEN_FOLDER_BTN.disabled = false;
      COPY_PATH_BTN.disabled = false;
    } else {
      PATH_EL.textContent = '未选择项目';
      PATH_EL.title = '';
      PATH_EL.classList.add('is-empty');
      OPEN_FOLDER_BTN.disabled = true;
      COPY_PATH_BTN.disabled = true;
    }
  }

  function renderInactiveHint() {
    var cur = focusInfo();
    if (contentProject() || cur.status === 'unsaved' || cur.status === 'open' || cur.status === 'outside') { INACTIVE_HINT.hidden = true; INACTIVE_HINT.textContent = ''; return; }
    var projects = state.projects || [];
    INACTIVE_HINT.hidden = false;
    INACTIVE_HINT.textContent = projects.length
      ? '请先点击右上角「切换激活项目」选择项目，再写备注。'
      : '还没有扫描到项目，请先到主窗口创建项目或选择项目根目录。';
  }

  function renderCurrent() {
    var cur = focusInfo();
    var cls = 'qn-current';
    var html = '';
    /* RC39 反馈 B：工程名独占第一行（主名称不被长前缀/项目名挤出），前缀与项目名作为第二行弱化信息；
       DOM 顺序保持「前缀 → 工程名 → 项目」以兼容既有读屏/文案，视觉顺序由 CSS flex order 控制。 */
    if (cur.status === 'unsaved') {
      cls += ' is-unsaved';
      if (cur.projectStatus === 'other') cls += ' is-other';
      var unsavedTitle = cur.title || '无标题项目';
      var projSuffix = cur.projectName ? '（' + cur.projectName + '）' : '';
      var unsavedProj = cur.projectName
        ? '<span class="qn-cur-proj is-bare" title="' + esc(cur.projectName) + '"><span class="qn-cur-paren">（</span>' + esc(cur.projectName) + '<span class="qn-cur-paren">）</span></span>'
        : '';
      html = '<span class="qn-cur-dot is-warn"></span>' +
        '<span class="qn-cur-main is-unsaved' + (unsavedProj ? ' has-proj' : '') + '" title="' + esc('未保存新工程 · ' + unsavedTitle + projSuffix) + '">' +
          '<span class="qn-cur-prefix">未保存新工程<span class="qn-cur-sep"> · </span></span>' +
          '<b class="qn-cur-name" title="' + esc(unsavedTitle) + '">' + esc(unsavedTitle) + '</b>' +
          unsavedProj +
        '</span>' +
        '<span class="qn-cur-pill">' + esc((cur.hostLabel || '') + ' 未保存') + '</span>';
      if (cur.projectStatus === 'other' && cur.projectPath) {
        html += '<button class="qn-cur-switch" type="button" data-qn-act="switch-open-project" data-project-path="' + esc(cur.projectPath || '') + '">切换激活项目 →</button>';
      }
    } else if (cur.status === 'open' || cur.status === 'active') {
      var isOther = cur.status === 'open' && cur.projectStatus === 'other';
      cls += isOther ? ' is-other' : ' is-active';
      var projName = isOther && cur.projectName ? '（' + cur.projectName + '）' : '';
      var projSpan = (isOther && cur.projectName)
        ? '<span class="qn-cur-proj" title="' + esc(cur.projectName) + '"><span class="qn-cur-paren">（</span>' + esc(cur.projectName) + '<span class="qn-cur-paren">）</span></span>'
        : '';
      html = '<span class="qn-cur-dot ' + (isOther ? 'is-warn' : 'is-ok') + '"></span>' +
        '<span class="qn-cur-main ' + (isOther ? 'is-other' : 'is-active') + (projSpan ? ' has-proj' : '') + '" title="' + esc(cur.filePath || cur.fileName || '') + '">' +
          '<span class="qn-cur-prefix">当前工程<span class="qn-cur-colon">：</span></span>' +
          '<b class="qn-cur-name" title="' + esc(cur.displayName || cur.fileName || '') + '">' + esc(cur.displayName || cur.fileName || '') + '</b>' +
          projSpan +
        '</span>' +
        '<span class="qn-cur-pill">' + esc((cur.hostLabel || '') + ' 当前打开') + '</span>';
      if (isOther && cur.projectPath) {
        html += '<button class="qn-cur-switch" type="button" data-qn-act="switch-open-project" data-project-path="' + esc(cur.projectPath || '') + '">切换激活项目 →</button>';
      }
    } else if (cur.status === 'outside') {
      cls += ' is-other is-outside';
      html = '<span class="qn-cur-dot is-warn"></span>' +
        '<span class="qn-cur-main is-other has-proj" title="' + esc(cur.filePath || cur.fileName || '') + '">' +
          '<span class="qn-cur-prefix">当前工程<span class="qn-cur-colon">：</span></span>' +
          '<b class="qn-cur-name" title="' + esc(cur.displayName || cur.fileName || '') + '">' + esc(cur.displayName || cur.fileName || '') + '</b>' +
          '<span class="qn-cur-proj"><span class="qn-cur-paren">（</span>项目外<span class="qn-cur-paren">）</span></span>' +
        '</span>' +
        '<span class="qn-cur-pill">' + esc((cur.hostLabel || '') + ' 已保存') + '</span>';
    } else if (cur.status === 'other') {
      cls += ' is-other';
      html = '<span class="qn-cur-dot is-warn"></span>' +
        '<span class="qn-cur-main is-other has-proj" title="' + esc(cur.filePath || cur.fileName || '') + '">' +
          '<span class="qn-cur-prefix">当前打开<span class="qn-cur-colon">：</span></span>' +
          '<b class="qn-cur-name" title="' + esc(cur.displayName || cur.fileName || '') + '">' + esc(cur.displayName || cur.fileName || '') + '</b>' +
          '<span class="qn-cur-proj"><span class="qn-cur-paren">（</span>' + esc(cur.hostLabel || '') + '<span class="qn-cur-paren">）</span>，属于《' + esc(cur.projectName || '') + '》</span>' +
        '</span>' +
        '<button class="qn-cur-switch" type="button" data-qn-act="switch-open-project" data-project-path="' + esc(cur.projectPath || '') + '">切换激活项目 →</button>';
    } else {
      cls += ' is-none';
      var awu = state && state.aeWatch && state.aeWatch.unknown;
      html = awu ? '<span class="qn-cur-dot is-warn"></span><span class="qn-cur-main" title="' + esc(awu.title) + '">未能识别当前 AE 工程</span>'
        : '<span class="qn-cur-dot"></span><span class="qn-cur-main">未检测到当前打开的工程</span>';
    }
    var folderInfo = focusFolderButtonInfo(cur);
    html += '<button class="qn-cur-folder" id="qn-current-folder" type="button" data-qn-act="focus-folder" title="' + esc(folderInfo.title) + '" aria-label="' + esc(folderInfo.ariaLabel) + '"' + (folderInfo.disabled ? ' disabled' : '') + '>' +
      '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.7 5.5A1.4 1.4 0 0 1 4.1 4.1h3.2l1.5 1.8h7.1a1.4 1.4 0 0 1 1.4 1.4v6.6a1.4 1.4 0 0 1-1.4 1.4H4.1a1.4 1.4 0 0 1-1.4-1.4z"/></svg>' +
    '</button>';
    CURRENT.className = cls;
    CURRENT.innerHTML = html;
  }

  function focusFolderButtonInfo(cur) {
    var f = cur || focusInfo();
    var cp = contentProject();
    var hasEngFolder = !!(f && ((f.status === 'open' && f.owned && f.relPath && cp) || (f.status === 'outside' && f.filePath)));
    var title = '';
    if (hasEngFolder && f.status === 'open') title = '打开当前聚焦工程所在文件夹：' + (f.fileName || '');
    else if (hasEngFolder) title = '打开已保存工程所在文件夹';
    else if (f && f.status === 'unsaved') title = '未保存新工程尚未生成工程文件';
    else title = '当前没有聚焦的已保存工程';
    return {
      disabled: !hasEngFolder,
      hasEngFolder: hasEngFolder,
      title: title,
      ariaLabel: hasEngFolder ? '打开当前工程所在文件夹' : title
    };
  }

  function shouldShowDocs() {
    return !!(state && (state.openDocs || []).length > 1);
  }
  function renderOpenDocs() {
    var docs = (state && state.openDocs) || [];
    var show = docs.length > 1 && !detailRel;
    DOCS.hidden = !show;
    if (!show) { DOC_CHIPS.innerHTML = ''; return; }
    var fd = (state && state.focusedDoc) || {};
    var focusedKey = fd.docKey || (focusInfo() && focusInfo().docKey) || '';
    var html = '';
    for (var i = 0; i < docs.length; i++) {
      var d = docs[i] || {};
      var key = d.docKey || '';
      var name = d.displayName || (d.unsaved ? (d.title || '无标题项目') : (d.fileName || '未命名工程'));
      var host = d.hostLabel || '';
      var proj = d.projectName || (d.outside ? '项目外' : '');
      var isFocused = !!key && key === focusedKey;
      var title = host + ' · ' + name + (proj ? (' · ' + proj) : '') + (d.active ? ' · 宿主活动工程' : '') + (d.unsaved ? ' · 未保存' : '');
      /* RC39 反馈 B：工程名独占第一行作为主体；宿主缩为短徽标、项目名放第二行，避免「宿主+长工程名」把主名挤出 */
      html += '<button class="qn-doc-chip' + (isFocused ? ' is-focused' : '') + (d.unsaved ? ' is-unsaved' : '') + '" type="button" data-qn-act="focus-doc" data-doc-key="' + esc(key) + '" data-host="' + esc(d.host || '') + '" aria-pressed="' + (isFocused ? 'true' : 'false') + '" title="' + esc(title) + '">' +
        '<span class="qn-doc-line1">' +
          '<span class="qn-doc-name">' + esc(name) + '</span>' +
          (d.active ? '<span class="qn-doc-tag is-active">活动</span>' : '') +
          (d.unsaved ? '<span class="qn-doc-tag is-unsaved">未保存</span>' : '') +
        '</span>' +
        '<span class="qn-doc-line2">' +
          '<span class="qn-doc-host">' + esc(host) + '</span>' +
          (proj ? '<span class="qn-doc-proj" title="' + esc(proj) + '">' + esc(proj) + '</span>' : '') +
        '</span>' +
      '</button>';
    }
    DOC_CHIPS.innerHTML = html;
    var follow = state.focusMode !== 'pinned';
    FOLLOW_BTN.classList.toggle('is-on', follow);
    FOLLOW_BTN.setAttribute('aria-pressed', follow ? 'true' : 'false');
    FOLLOW_BTN.title = follow ? '正在跟随宿主活动工程；点击工程可固定聚焦' : '已固定聚焦；点击恢复跟随宿主活动工程';
  }
  function renderAeWatch() {
    if (!AEWATCH) return;
    var w = (state && state.aeWatch) || {};
    var h = '';
    if (w.busy) h += '<div>AE 正忙</div>';
    if (w.unknown) {
      var cs = w.unknown.candidates || [];
      h += '<div>' + (cs.length ? '请选择当前打开的工程：' : '没有找到匹配的工程，可在 AE 中打开「项目规范助手」面板后重试') + '</div>';
      cs.forEach(function (c) {
        h += '<button class="qn-btn qn-xs qn-aewatch-pick" type="button" data-qn-act="ae-choose" data-key="' + esc(w.unknown.key) + '" data-path="' + esc(c.filePath) + '" title="' + esc(c.filePath) + '">' + esc(c.projectName + ' · ' + c.fileName) + '</button>';
      });
    }
    (w.orphans || []).forEach(function (n) {
      h += '<div class="qn-aewatch-row"><span class="qn-aewatch-text" title="' + esc(n.note + '\n' + [n.projectName, n.updatedAt].filter(Boolean).join(' · ')) + '">未关联的速记：' + esc(n.note) + '</span>' +
        '<button class="qn-btn qn-xs" type="button" data-qn-act="ae-move-note" data-key="' + esc(n.key) + '" data-path="' + esc(w.target) + '">移到当前工程</button></div>';
    });
    if (h !== aeWatchHtml) { aeWatchHtml = h; AEWATCH.innerHTML = h; }
    AEWATCH.hidden = !!detailRel || !h;
  }
  async function aeWatchAct(btn, move) {
    if (btn.disabled) return;
    btn.disabled = true;
    var r = null;
    try { r = await (move ? qn.movePendingNote : qn.chooseAeDoc)({ key: btn.dataset.key, filePath: btn.dataset.path }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    btn.disabled = false;
    if (!r || !r.ok) { showToast((r && r.error) || '操作失败', true); return; }
    if (r.state) applyState(r.state);
    if (move) showToast('已移到当前工程');
  }
  function renderOutsideNotice() {
    renderAeWatch();
    var o = state && state.outsideSave;
    var show = !!(o && o.filePath && !detailRel);
    OUTSIDE_NOTICE.hidden = !show;
    if (!show) { OUTSIDE_TEXT.textContent = ''; OUTSIDE_TEXT.title = ''; return; }
    OUTSIDE_TEXT.textContent = o.message || ('已保存到 ' + o.filePath + '（不在已登记项目内）');
    OUTSIDE_TEXT.title = OUTSIDE_TEXT.textContent;
  }
  /* RC40：悬浮球最近产出小缩略图（44×26）。懒加载 + 内存缓存 + 并发≤3；
     只对视频/图片/序列（非缺失）请求，音频/文件/缺失或失败保留原彩色类型图标。
     节点以 data-thumb-sig 绑定本次请求身份，重绘/切换后旧响应不会写入新节点。 */
  var qnThumbMem = {};
  var qnThumbMemKeys = [];
  var qnThumbQueue = [];
  var qnThumbActive = 0;
  var qnThumbIO = null;
  var qnThumbStats = { requests: 0, active: 0, maxActive: 0, queue: 0 };
  /* RC44：缩略图升级为 480px（JPEG q80）后单图体积变大，内存缓存上限适度上调（400 条 / 4M 字符），LRU 淘汰。 */
  var QN_THUMB_MEM_MAX = 400;
  var QN_THUMB_MEM_MAX_CHARS = 4 * 1024 * 1024;
  var qnThumbMemChars = 0;
  function qnThumbSigFor(parts) {
    var s = parts.join('|');
    var h1 = 2166136261 >>> 0;
    var h2 = 0x9e3779b9 >>> 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    }
    return 'q' + h1.toString(16) + h2.toString(16);
  }
  function qnOutThumbInfo(r, projectPath) {
    if (!r) return null;
    if (r.missing || r.exists === false) return null;
    var typeKey = r.typeKey || 'file';
    if (typeKey !== 'video' && typeKey !== 'image' && typeKey !== 'sequence') return null;
    var kind = String(r.kind || 'file').toLowerCase() === 'sequence' ? 'sequence' : 'file';
    if (kind === 'sequence' && !r.first) return null;
    var pp = String(projectPath || r.projectPath || (contentProject() || {}).path || '');
    if (!pp || !r.fullPath) return null;
    var isSeq = kind === 'sequence';
    var fullLower = String(r.fullPath || '').toLowerCase();
    var firstPath = isSeq ? (fullLower.replace(/[\\/]+$/, '') + '/' + String(r.first || '').toLowerCase()) : '';
    var firstMtime = isSeq ? (Number(r.firstMtimeMs) || Number(r.firstFrameMtimeMs) || 0) : 0;
    var firstSize = isSeq ? (Number(r.firstSize) || Number(r.firstFrameSize) || 0) : 0;
    var sigMtime = firstMtime > 0 ? firstMtime : (Number(r.mtimeMs) || 0);
    var sigSize = firstSize > 0 ? firstSize : (Number(r.size) || 0);
    var sig = qnThumbSigFor([pp.toLowerCase(), fullLower, kind, firstPath, String(r.first || '').toLowerCase(), String(r.prefix || '').toLowerCase(), sigMtime, sigSize]);
    return {
      sig: sig,
      payload: {
        projectPath: pp, fullPath: r.fullPath || '', relPath: r.relPath || '',
        kind: kind, first: r.first || '', prefix: r.prefix || ''
      }
    };
  }
  function qnThumbMemSet(sig, val) {
    var had = Object.prototype.hasOwnProperty.call(qnThumbMem, sig);
    var prev = qnThumbMem[sig];
    if (prev && prev.status === 'ok' && prev.dataUrl) qnThumbMemChars -= prev.dataUrl.length;
    if (had) {
      var idx = qnThumbMemKeys.indexOf(sig);
      if (idx >= 0) qnThumbMemKeys.splice(idx, 1);
    }
    qnThumbMemKeys.push(sig);
    qnThumbMem[sig] = val;
    if (val && val.status === 'ok' && val.dataUrl) qnThumbMemChars += val.dataUrl.length;
    if (qnThumbMemChars < 0) qnThumbMemChars = 0;
    while ((qnThumbMemKeys.length > QN_THUMB_MEM_MAX || qnThumbMemChars > QN_THUMB_MEM_MAX_CHARS) && qnThumbMemKeys.length > 1) {
      var old = qnThumbMemKeys.shift();
      if (old === sig) { qnThumbMemKeys.push(old); break; }
      var oldVal = qnThumbMem[old];
      if (oldVal && oldVal.status === 'ok' && oldVal.dataUrl) qnThumbMemChars -= oldVal.dataUrl.length;
      delete qnThumbMem[old];
    }
  }
  function applyQnThumbToNode(el, st, sig) {
    if (!el || !el.isConnected || el.dataset.thumbSig !== sig) return;
    if (st.status === 'ok') {
      var img = el.querySelector('img.qn-out-thumb-img');
      if (!img) {
        img = document.createElement('img');
        img.className = 'qn-out-thumb-img';
        img.alt = '';
        img.draggable = false;
        el.appendChild(img);
      }
      img.onerror = function () {
        if (!el.isConnected || el.dataset.thumbSig !== sig) return;
        var cur = qnThumbMem[sig];
        if (cur && cur.status !== 'fail') qnThumbMemSet(sig, { status: 'fail' });
        applyQnThumbResult(sig);
      };
      if (img.getAttribute('src') !== st.dataUrl) img.src = st.dataUrl;
      el.classList.add('is-loaded');
      el.classList.remove('is-failed');
    } else if (st.status === 'fail') {
      el.classList.add('is-failed');
      el.classList.remove('is-loaded');
      var oldImg = el.querySelector('img.qn-out-thumb-img');
      if (oldImg) oldImg.remove();
    }
  }
  function applyQnThumbResult(sig) {
    var st = qnThumbMem[sig];
    if (!st || st.status === 'loading') return;
    if (!OUTPUT_LIST) return;
    var nodes = OUTPUT_LIST.querySelectorAll('[data-thumb-sig="' + sig.replace(/[^a-zA-Z0-9_-]/g, '') + '"]');
    for (var i = 0; i < nodes.length; i++) applyQnThumbToNode(nodes[i], st, sig);
  }
  function pumpQnThumbQueue() {
    while (qnThumbActive < 3 && qnThumbQueue.length) {
      var info = qnThumbQueue.shift();
      qnThumbActive++;
      qnThumbStats.active = qnThumbActive;
      qnThumbStats.requests++;
      qnThumbStats.queue = qnThumbQueue.length;
      if (qnThumbActive > qnThumbStats.maxActive) qnThumbStats.maxActive = qnThumbActive;
      (function (item) {
        var done = function (res) {
          qnThumbActive--;
          qnThumbStats.active = qnThumbActive;
          var ok = !!(res && res.ok && typeof res.dataUrl === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(res.dataUrl));
          if (ok) qnThumbMemSet(item.sig, { status: 'ok', dataUrl: res.dataUrl, width: Number(res.width) || 0, height: Number(res.height) || 0, bytes: Number(res.bytes) || 0, cacheHit: !!res.cacheHit });
          else qnThumbMemSet(item.sig, { status: 'fail' });
          applyQnThumbResult(item.sig);
          pumpQnThumbQueue();
        };
        var p = null;
        try {
          p = (qn && typeof qn.getOutputThumbnail === 'function') ? qn.getOutputThumbnail(item.payload) : Promise.resolve(null);
        } catch (e) { p = Promise.resolve(null); }
        Promise.resolve(p).then(done, function () { done(null); });
      })(info);
    }
  }
  function ensureQnThumbRequest(info) {
    if (!info || !qn || typeof qn.getOutputThumbnail !== 'function') return null;
    var st = qnThumbMem[info.sig];
    if (st) return st;
    qnThumbMemSet(info.sig, { status: 'loading' });
    qnThumbQueue.push(info);
    qnThumbStats.queue = qnThumbQueue.length;
    pumpQnThumbQueue();
    return qnThumbMem[info.sig];
  }
  function setupQnOutputThumbs() {
    if (qnThumbIO) { try { qnThumbIO.disconnect(); } catch (e) {} qnThumbIO = null; }
    if (!OUTPUT_LIST || activeTab !== 'outputs' || !state || !state.panelOpen) return;
    var nodes = Array.prototype.slice.call(OUTPUT_LIST.querySelectorAll('[data-thumb-sig]'));
    if (!nodes.length) return;
    var list = (state && state.recentOutputs) || [];
    var byKey = {};
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].key) byKey[list[i].key] = list[i];
    var projectPath = contentProject() ? contentProject().path : '';
    var nodeInfo = new Map();
    var toObserve = [];
    nodes.forEach(function (el) {
      var r = byKey[el.dataset.thumbKey || ''];
      if (!r) return;
      var info = qnOutThumbInfo(r, projectPath);
      if (!info || info.sig !== el.dataset.thumbSig) return;
      var st = qnThumbMem[info.sig];
      if (st && st.status === 'ok') { applyQnThumbToNode(el, st, info.sig); return; }
      if (st && st.status === 'fail') { applyQnThumbToNode(el, st, info.sig); return; }
      if (st && st.status === 'loading') return;
      nodeInfo.set(el, info);
      toObserve.push(el);
    });
    if (!toObserve.length) return;
    if (typeof IntersectionObserver !== 'function') {
      toObserve.forEach(function (el) { ensureQnThumbRequest(nodeInfo.get(el)); });
      return;
    }
    qnThumbIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target;
        if (qnThumbIO) { try { qnThumbIO.unobserve(el); } catch (e) {} }
        var info = nodeInfo.get(el);
        if (info && el.isConnected && el.dataset.thumbSig === info.sig) ensureQnThumbRequest(info);
      });
    }, { root: OUTPUTS_SCROLL || null, rootMargin: '120px 0px' });
    toObserve.forEach(function (el) { qnThumbIO.observe(el); });
  }
  function outputIconHtml(typeKey) {
    var k = OUT_ICONS[typeKey] ? typeKey : 'file';
    return '<span class="qn-out-ico type-' + esc(k) + '" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + OUT_ICONS[k] + '</svg></span>';
  }
  function renderOutputs() {
    var list = (state && state.recentOutputs) || [];
    TAB_OUTPUTS_COUNT.textContent = String(list.length);
    var missingCount = 0;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].missing) missingCount++;
    OUTPUTS_MISSING.hidden = missingCount === 0;
    OUTPUTS_MISSING.textContent = missingCount ? ('有 ' + missingCount + ' 个产出文件当前不存在（已置灰）') : '';
    var projectPath = contentProject() ? contentProject().path : '';
    if (!list.length) {
      OUTPUT_LIST.innerHTML = '';
      OUTPUTS_EMPTY.hidden = false;
      OUTPUTS_EMPTY.textContent = contentProject() ? '当前项目还没有产出文件' : '还没有扫描到项目';
      setupQnOutputThumbs();
      syncOutputsRead();
      return;
    }
    OUTPUTS_EMPTY.hidden = true;
    OUTPUTS_EMPTY.textContent = '';
    var html = '';
    for (var j = 0; j < list.length; j++) {
      var r = list[j] || {};
      var missing = !!(r.missing || r.exists === false);
      var name = r.fileName || r.name || r.displayName || '';
      var typeKey = r.typeKey || 'file';
      var typeLabel = r.typeLabel || '文件';
      var source = r.hasSource ? (r.sourceLabel || r.source || '') : '';
      var title = (r.fullPath || name || '') + (missing ? '（文件不存在）' : '');
      var thumbInfo = qnOutThumbInfo(r, projectPath);
      var icoHtml = outputIconHtml(typeKey);
      var leadHtml = thumbInfo
        ? '<span class="qn-out-thumb" data-thumb-sig="' + esc(thumbInfo.sig) + '" data-thumb-key="' + esc(r.key || '') + '" aria-hidden="true">' + icoHtml + '</span>'
        : icoHtml;
      html += '<div class="qn-out-row' + (missing ? ' is-missing' : '') + (thumbInfo ? ' has-thumb' : '') + '" data-output-key="' + esc(r.key || '') + '" data-kind="' + esc(r.kind || 'file') + '" data-missing="' + (missing ? 'true' : 'false') + '">' +
        leadHtml +
        '<div class="qn-out-main">' +
          '<div class="qn-out-top">' +
            '<span class="qn-out-name" title="' + esc(title) + '">' + esc(name) + '</span>' +
            '<span class="qn-out-time">' + esc(r.mtimeLabel || '—') + '</span>' +
          '</div>' +
          '<div class="qn-out-meta">' +
            '<span class="qn-out-type">' + esc(typeLabel) + '</span>' +
            (source ? '<span class="qn-out-source" title="' + esc(source) + '">' + esc(source) + '</span>' : '') +
            ((r.external && r.outsideProject !== false) ? '<span class="qn-out-ext-tag">项目外</span>' : '') +
            (missing ? '<span class="qn-out-missing-tag">已不存在</span>' : '') +
          '</div>' +
          '<div class="qn-out-acts">' +
            '<button class="qn-out-btn" type="button" data-qn-act="output-open" data-full-path="' + esc(r.fullPath || '') + '" data-rel-path="' + esc(r.relPath || '') + '" data-kind="' + esc(r.kind || 'file') + '" data-first="' + esc(r.first || '') + '"' + (missing ? ' disabled title="文件不存在"' : '') + '>打开文件</button>' +
            '<button class="qn-out-btn" type="button" data-qn-act="output-folder" data-full-path="' + esc(r.fullPath || '') + '" data-rel-path="' + esc(r.relPath || '') + '" data-kind="' + esc(r.kind || 'file') + '" data-first="' + esc(r.first || '') + '"' + (missing ? ' disabled title="所在文件夹不存在"' : '') + '>打开所在文件夹</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }
    OUTPUT_LIST.innerHTML = html;
    setupQnOutputThumbs();
    syncOutputsRead();
  }

  function syncOutputsRead() {
    if (!qn || typeof qn.markOutputsRead !== 'function') return;
    if (!state || !state.panelOpen || activeTab !== 'outputs' || detailRel) return;
    var unread = unreadOutputs();
    if (!unread.length) { outputsReadPendingSig = ''; outputsReadDoneSig = ''; return; }
    var cp = contentProject();
    var pp = cp ? (cp.path || '') : '';
    if (!pp) return;
    var cpKey = normKey(pp);
    var unreadLocal = [];
    for (var i = 0; i < unread.length; i++) {
      var u = unread[i];
      if (!u) continue;
      var up = u.projectPath || u.projPath || '';
      if (up && normKey(up) !== cpKey) continue;
      unreadLocal.push(u);
    }
    if (!unreadLocal.length) { outputsReadPendingSig = ''; return; }
    /* RC44：查看「最近产出」页签清除当前内容项目的全部未读（含被 20 条最近列表窗口挤出的未读），
     * 不只清当前展示行；其他项目的未读保留到切回该项目并查看时再清，徽标/tooltip 显示全局未读总数。 */
    var sig = pp + '|all|' + unreadLocal.map(function (x) { return String(x.unreadId || x.outputId || x.key || ''); }).join(',');
    if (outputsReadPendingSig === sig) return;
    outputsReadPendingSig = sig;
    var finish = function (res) {
      if (outputsReadPendingSig === sig) outputsReadPendingSig = '';
      if (res && res.cleared > 0) outputsReadDoneSig = sig;
    };
    try {
      var p = qn.markOutputsRead({ projectPath: pp, allForProject: true, reason: 'view-outputs' });
      Promise.resolve(p).then(finish, finish);
    } catch (e) { if (outputsReadPendingSig === sig) outputsReadPendingSig = ''; }
  }
  function renderTarget(resetTarget) {
    var curVal = TARGET.value;
    var active = contentProject();
    var engs = state.engineering || [];
    var cur = focusInfo();
    if (cur.status === 'unsaved') {
      TARGET.innerHTML = '<option value="">未保存新工程（保存后自动迁移到工程备注）</option>';
      TARGET.value = '';
      TARGET.disabled = true;
    } else if (!active || !engs.length) {
      TARGET.innerHTML = '<option value="">' + (active ? '当前项目还没有扫描到工程' : '请选择工程') + '</option>';
      TARGET.value = '';
      TARGET.disabled = true;
    } else {
      TARGET.disabled = false;
      var html = '<option value="">请选择工程</option>';
      for (var i = 0; i < engs.length; i++) {
        var e = engs[i];
        var mlbl = e.mark === 'main' ? '（主工程）' : (e.mark === 'key' ? '（重点）' : (e.mark === 'test' ? '（测试）' : ''));
        var label = (e.displayName || e.fileName || '') + mlbl + (e.isCurrent ? ' · 当前打开' : '');
        html += '<option value="' + esc(e.relPath) + '">' + esc(label) + '</option>';
      }
      TARGET.innerHTML = html;
      var want = '';
      if (!resetTarget && targetTouched) {
        for (var j = 0; j < engs.length; j++) if (sameRel(engs[j].relPath, curVal)) { want = engs[j].relPath; break; }
      } else {
        var def = state.defaultTargetRelPath || '';
        for (var k = 0; k < engs.length; k++) if (sameRel(engs[k].relPath, def)) { want = engs[k].relPath; break; }
        if (resetTarget) targetTouched = false;
      }
      TARGET.value = want;
    }
    updatePlaceholder();
  }

  function updatePlaceholder() {
    if (!state) return;
    var active = contentProject();
    var engs = state.engineering || [];
    var cur = focusInfo();
    if (cur.status === 'unsaved') {
      TEXTAREA.placeholder = '给「' + (cur.title || '无标题项目') + '」写备注（保存工程后自动迁移）…';
      return;
    }
    if (!active) {
      TEXTAREA.placeholder = '先选择要写备注的工程…';
      return;
    }
    if (!engs.length) {
      TEXTAREA.placeholder = '当前项目还没有扫描到工程';
      return;
    }
    var target = findEng(TARGET.value);
    TEXTAREA.placeholder = target ? ('给「' + (target.displayName || target.fileName || '') + '」写备注…') : '先选择要写备注的工程…';
  }

  function renderRecent() {
    var list = (state.recentNotes) || [];
    if (!list.length) {
      RECENT.innerHTML = '<div class="qn-empty">还没有工程备注，写一条吧</div>';
      return;
    }
    var projectPath = contentProject() ? contentProject().path : '';
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      var displayName = r.displayName || r.fileName || '';
      var title = r.fileName || '';
      var full = r.fullNote || r.summary || '';
      if (full) title += '\n' + full;
      html += '<button class="qn-recent-row" type="button" data-qn-act="open-detail" data-origin="note" data-rel-path="' + esc(r.relPath) + '" data-project-path="' + esc(projectPath) + '" data-mark="' + esc(r.mark || '') + '" data-file-name="' + esc(r.fileName || '') + '" data-display-name="' + esc(displayName) + '" title="' + esc(title) + '">' +
        markBadgeHtml(r.mark) +
        '<span class="qn-recent-main">' +
          '<span class="qn-recent-top">' +
            '<span class="qn-recent-name">' + esc(displayName) + '</span>' +
            '<span class="qn-recent-time">' + esc(r.timeLabel || '') + '</span>' +
          '</span>' +
          '<span class="qn-recent-summary">' + esc(r.summary || '') + '</span>' +
        '</span>' +
        softIconHtml(resolveKind(r.kind, r.fileName), 'sm') +
      '</button>';
    }
    RECENT.innerHTML = html;
  }

  function quickSourceRows() {
    if (openScopeAll) return allQuickRows || [];
    return (state && state.quickOpen) || [];
  }
  function quickEmptyText() {
    if (openScopeAll) {
      if (allQuickLoading && !allQuickRows) return '正在读取全部项目工程…';
      if (allQuickError && !(allQuickRows && allQuickRows.length)) return allQuickError;
      if (openFilter === 'main') return '所有项目里还没有主工程';
      if (openFilter === 'key') return '所有项目里还没有重点工程';
      if (openFilter === 'test') return '所有项目里还没有测试工程';
      if (openFilter === 'normal') return '所有项目里还没有普通工程';
      return '还没有扫描到任何工程';
    }
    if (!state || !contentProject()) return '当前项目还没有扫描到工程';
    if (openFilter === 'main') return '这个项目还没有主工程';
    if (openFilter === 'key') return '这个项目还没有重点工程';
    if (openFilter === 'test') return '这个项目还没有测试工程';
    if (openFilter === 'normal') return '这个项目还没有普通工程';
    return '当前项目还没有扫描到工程';
  }
  function rowIsFocusedDoc(row) {
    var fd = state && (state.focusedOpen || state.focusedDoc);
    if (!fd) return false;
    var fp = fd.filePath || '';
    return !!(fp && row && row.fullPath && normKey(fp) === normKey(row.fullPath));
  }
  function renderQuickOpen() {
    var active = contentProject();
    var all = quickSourceRows();
    var counts = { all: all.length, main: 0, key: 0, test: 0, normal: 0 };
    for (var i = 0; i < all.length; i++) {
      var mk = markKey(all[i].mark);
      if (mk === 'main' || mk === 'key' || mk === 'test') counts[mk]++;
      else counts.normal++;
    }
    var btns = document.querySelectorAll('#qn-open-filters [data-qn-filter]');
    for (var b = 0; b < btns.length; b++) {
      var f = btns[b].getAttribute('data-qn-filter');
      var on = f === openFilter;
      btns[b].classList.toggle('is-on', on);
      btns[b].setAttribute('aria-pressed', on ? 'true' : 'false');
      var n = btns[b].querySelector('.qn-filter-n');
      if (n) n.textContent = String(counts[f] == null ? 0 : counts[f]);
    }
    /* RC39 反馈 C：范围切换（聚焦当前项目 / 全部项目）状态与当前项目提示 */
    var focusBtn = document.getElementById('qn-open-focus-current');
    var allBtn = document.getElementById('qn-open-focus-all');
    var scopeProj = document.getElementById('qn-open-scope-proj');
    var canFocus = !!active;
    var onFocus = !openScopeAll && canFocus;
    var onAll = openScopeAll;
    if (focusBtn) {
      focusBtn.classList.toggle('is-on', onFocus);
      focusBtn.setAttribute('aria-pressed', onFocus ? 'true' : 'false');
      focusBtn.disabled = !canFocus;
      focusBtn.title = canFocus
        ? ('只显示当前项目「' + ((qnCode(active) ? qnCode(active) + ' ' : '') + (active.name || '')) + '」的工程；再点切到全部项目')
        : '当前没有聚焦项目，无法聚焦';
    }
    if (allBtn) {
      allBtn.classList.toggle('is-on', onAll);
      allBtn.setAttribute('aria-pressed', onAll ? 'true' : 'false');
      allBtn.title = '显示所有项目的工程（按修改时间倒序）';
    }
    if (scopeProj) {
      if (openScopeAll) {
        var projCount = (state && state.projects) ? state.projects.length : 0;
        var scopeTxt = allQuickLoading ? '正在读取全部项目…' : ('全部项目 · ' + projCount + ' 个 · ' + all.length + ' 个工程');
        if (!allQuickLoading && (allQuickMeta.stale || allQuickMeta.scanning)) scopeTxt += ' · 后台刷新中…';
        scopeProj.textContent = scopeTxt;
      } else {
        scopeProj.textContent = canFocus ? ((qnCode(active) ? qnCode(active) + ' · ' : '') + (active.name || '')) : '未聚焦项目';
      }
      scopeProj.title = scopeProj.textContent;
    }
    var list = [];
    for (var j = 0; j < all.length; j++) {
      var q = all[j];
      var qm = markKey(q.mark);
      if (openFilter === 'all' || (openFilter === 'normal' ? qm === 'none' : qm === openFilter)) list.push(q);
    }
    if (!list.length) {
      OPEN_LIST.innerHTML = '';
      OPEN_EMPTY.hidden = false;
      OPEN_EMPTY.textContent = quickEmptyText();
      return;
    }
    OPEN_EMPTY.hidden = true;
    OPEN_EMPTY.textContent = '';
    var html = '';
    for (var k = 0; k < list.length; k++) {
      var row = list[k];
      var eng = openScopeAll ? null : findEng(row.relPath);
      var isCur = openScopeAll ? rowIsFocusedDoc(row) : (eng ? isCurrentEng(eng) : false);
      var fileName = row.fileName || (eng && eng.fileName) || '';
      var displayName = row.displayName || (eng && eng.displayName) || fileName;
      var kind = openScopeAll ? resolveKind(row.kind, fileName) : (engKind(eng) || resolveKind(row.kind, fileName));
      var projLabel = openScopeAll ? [typeof row.projectCode === 'string' ? row.projectCode : row.projectId, row.projectName].filter(Boolean).join(' ') : '';
      var subText = '修改于 ' + (row.mtimeLabel || '—');
      if (openScopeAll && projLabel) subText = projLabel + ' · ' + subText;
      var title = fileName + (openScopeAll && projLabel ? ' · ' + projLabel : '') + (isCur ? ' · 当前打开' : '');
      var rowProjPath = row.projectPath || (active ? active.path : '');
      var rowProjId = row.projectId || (active ? active.id : '');
      var rowProjName = row.projectName || (active ? active.name : '');
      html += '<button class="qn-q-row' + (isCur ? ' is-current' : '') + '" type="button" data-qn-act="open-detail" data-origin="open" data-project-path="' + esc(rowProjPath) + '" data-project-id="' + esc(rowProjId) + '" data-project-name="' + esc(rowProjName) + '" data-rel-path="' + esc(row.relPath) + '" data-file-name="' + esc(fileName) + '" data-display-name="' + esc(displayName) + '" data-mark="' + esc(row.mark || '') + '"' + (isCur ? ' aria-current="true"' : '') + ' title="' + esc(title) + '">' +
        markBadgeHtml(row.mark) +
        '<span class="qn-q-row-main">' +
          '<span class="qn-q-row-top">' +
            '<span class="qn-q-row-name">' + esc(displayName) + '</span>' +
            (isCur ? '<span class="qn-q-now">打开中</span>' : '') +
          '</span>' +
          '<span class="qn-q-row-sub">' + esc(subText) + '</span>' +
        '</span>' +
        softIconHtml(kind) +
      '</button>';
    }
    OPEN_LIST.innerHTML = html;
  }
  async function loadAllQuickRows(force) {
    if (!qn || typeof qn.getAllEngineering !== 'function') {
      allQuickRows = [];
      allQuickError = '当前版本不支持读取全部项目工程';
      renderQuickOpen();
      return;
    }
    if (allQuickLoading) {
      if (force) allQuickReloadPending = true;
      return;
    }
    allQuickLoading = true;
    allQuickError = '';
    renderQuickOpen();
    var seq = ++allQuickSeq;
    try {
      var r = await qn.getAllEngineering({ force: !!force });
      if (seq !== allQuickSeq) return;
      if (r && r.ok) {
        allQuickRows = Array.isArray(r.rows) ? r.rows : [];
        allQuickError = '';
        allQuickMeta = {
          cached: !!r.cached,
          stale: !!r.stale,
          scanning: !!r.scanning,
          scanId: Number(r.scanId) || 0,
          scannedAt: Number(r.scannedAt) || 0
        };
      } else {
        allQuickRows = allQuickRows || [];
        allQuickError = (r && r.error) || '读取全部项目工程失败';
      }
    } catch (e) {
      if (seq !== allQuickSeq) return;
      allQuickRows = allQuickRows || [];
      allQuickError = String(e && e.message || e);
    }
    if (seq !== allQuickSeq) return;
    allQuickLoading = false;
    if (state) renderQuickOpen();
    /* 加载期间收到后台扫描完成推送：结束后自动再取一次最新缓存（命中缓存，不会重复扫描） */
    if (allQuickReloadPending) {
      allQuickReloadPending = false;
      if (openScopeAll) loadAllQuickRows(false);
    }
  }
  function handleAllEngineeringUpdated() {
    if (!state || !openScopeAll) return;
    if (allQuickLoading) { allQuickReloadPending = true; return; }
    loadAllQuickRows(false);
  }
  async function setOpenScope(all) {
    openScopeAll = !!all;
    if (OPEN_SCROLL) OPEN_SCROLL.scrollTop = 0;
    if (openScopeAll) {
      // 进入「全部项目」默认走主进程缓存；仅首次 / 缓存过期后台刷新 / 手动强制才真正扫描
      await loadAllQuickRows(false);
    }
    if (state) renderQuickOpen();
  }
  function setOpenFilter(f) {
    openFilter = FILTERS.indexOf(f) >= 0 ? f : 'all';
    if (OPEN_SCROLL) OPEN_SCROLL.scrollTop = 0;
    renderQuickOpen();
  }

  function renderFooter() {
    var active = contentProject();
    OPEN_HOME.disabled = !active;
    var total = state.totalProjects == null ? ((state.projects || []).length) : state.totalProjects;
    OPEN_ALL.innerHTML = '全部项目 · <span id="qn-all-count">' + esc(String(total)) + '</span>';
  }

  /* ---------------- 草稿：按工程分别保留 ---------------- */
  var qnDrafts = {};
  var qnDraftTimers = {};
  var qnBound = null;        // 当前输入框绑定的目标
  var qnDetailBound = null;
  var qnPrevDraft = null;    // 切走前留下草稿的目标
  var qnReturnTo = null;
  var qnSavingKey = '';
  var qnDetailSavingKey = '';
  var qnRestored = [];       // 上次运行留下的草稿，启动后给出返回入口
  var qnLooseCtx = '';       // 尚未绑定目标的输入所在的项目
  var DRAFT_BAR = document.getElementById('qn-draft-bar');

  function qnDraftKey(p, rel, field) { return normKey(p) + '|' + String(rel || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase() + '|' + field; }
  function qnDraftCall(fn, arg) {
    if (!qn || typeof qn[fn] !== 'function') return;
    try { Promise.resolve(qn[fn](arg)).catch(function () {}); } catch (e) {}
  }
  function qnFlush(k) {
    if (!qnDraftTimers[k]) return;
    clearTimeout(qnDraftTimers[k]);
    delete qnDraftTimers[k];
    var d = qnDrafts[k];
    if (d) qnDraftCall('setDraft', { key: k, text: d.text, base: d.base });
  }
  function qnFlushAll() { Object.keys(qnDraftTimers).forEach(qnFlush); }
  function qnDrop(k) {
    clearTimeout(qnDraftTimers[k]);
    delete qnDraftTimers[k];
    if (!qnDrafts[k]) return;
    delete qnDrafts[k];
    qnDraftCall('deleteDraft', k);
  }
  function qnRecord(t, text) {
    if (!t) return;
    if (!text.trim()) { qnDrop(t.key); return; }
    qnDrafts[t.key] = { text: text, base: t.base, at: Date.now() };
    clearTimeout(qnDraftTimers[t.key]);
    qnDraftTimers[t.key] = setTimeout(function () { qnFlush(t.key); }, 500);
  }
  function qnKeep(t, text) {
    if (!t || qnSavingKey === t.key || qnDetailSavingKey === t.key) return false;
    if (!text.trim()) { qnDrop(t.key); return false; }
    var d = qnDrafts[t.key];
    if (!d || d.text !== text) qnRecord(t, text);
    qnFlush(t.key);
    return true;
  }
  function qnEngTarget(projectPath, eng, field) {
    return { key: qnDraftKey(projectPath, eng.relPath, field || 'quick'), projectPath: projectPath, relPath: eng.relPath,
      kind: eng.kind || '', name: eng.displayName || eng.fileName || '', base: String(eng.note || '') };
  }
  function qnCurrentTarget() {
    if (!state) return null;
    var cur = focusInfo();
    if (cur.status === 'unsaved') {
      return { key: qnDraftKey(cur.projectPath || '', (cur.host || '') + ':' + (cur.docId || cur.title || ''), 'quick-unsaved'),
        unsaved: true, cur: cur, name: cur.title || '无标题项目', projectPath: cur.projectPath || '',
        docKey: cur.docKey || (state.focusedDoc && state.focusedDoc.docKey) || '', base: '' };
    }
    var cp = contentProject();
    var eng = cp && TARGET.value ? findEng(TARGET.value) : null;
    return eng ? qnEngTarget(cp.path, eng) : null;
  }
  function qnCtx() { var cp = contentProject(); return cp ? normKey(cp.path) : ''; }
  function qnShowText(text) {
    if (TEXTAREA.value === text) return;
    if (!text) { resetTextarea(); return; }
    TEXTAREA.value = text;
    updateNoteCount();
    autoGrowTextarea();
  }
  function qnLoad(t) {
    qnBound = t;
    var d = t && qnDrafts[t.key];
    if (d) t.base = d.base;
    qnShowText(d && qnSavingKey !== t.key ? d.text : '');
  }
  function qnFindRestored() {
    var cp = contentProject();
    if (!cp || !qnRestored.length) return;
    var best = null;
    (state.engineering || []).forEach(function (eng) {
      var t = qnEngTarget(cp.path, eng);
      if (qnRestored.indexOf(t.key) < 0 || !qnDrafts[t.key]) return;
      qnRestored = qnRestored.filter(function (k) { return k !== t.key; });
      if (qnBound && qnBound.key === t.key) return;
      if (!best || qnDrafts[t.key].at > qnDrafts[best.key].at) best = t;
    });
    if (best && !qnPrevDraft) { best.restored = true; qnPrevDraft = best; }
  }
  function qnRenderBar() {
    if (!DRAFT_BAR) return;
    qnFindRestored();
    var show = !!(qnPrevDraft && qnDrafts[qnPrevDraft.key] && (!qnBound || qnBound.key !== qnPrevDraft.key));
    if (!show) qnPrevDraft = null;
    DRAFT_BAR.hidden = !show;
    if (show) {
      DRAFT_BAR.title = qnPrevDraft.name || '';
      DRAFT_BAR.firstChild.textContent = qnPrevDraft.restored ? '「' + qnPrevDraft.name + '」有未保存的草稿' : '上一个工程的草稿已保留';
    }
  }
  function qnSelectTarget(rel) {
    var eng = findEng(rel);
    if (!eng || TARGET.disabled) return false;
    TARGET.value = eng.relPath;
    targetTouched = true;
    updatePlaceholder();
    return true;
  }
  function qnOnInput() {
    if (!qnBound) qnBound = qnCurrentTarget();
    qnLooseCtx = qnCtx();
    qnRecord(qnBound, TEXTAREA.value);
  }
  /* 手动改选工程：正在写的内容跟着走；新工程自己有草稿时才各存各的。 */
  function qnOnManualTarget() {
    var next = qnCurrentTarget();
    var text = TEXTAREA.value;
    if (text.trim() && (!next || !qnDrafts[next.key])) {
      if (qnBound) qnDrop(qnBound.key);
      qnBound = next;
      qnLooseCtx = qnCtx();
      qnRecord(next, text);
      qnRenderBar();
      return;
    }
    qnSyncTarget();
  }
  /* 状态更新后让输入框跟随目标。 */
  function qnSyncTarget() {
    if (qnReturnTo && qnCtx() === normKey(qnReturnTo.projectPath)) {
      qnSelectTarget(qnReturnTo.relPath);
      qnReturnTo = null;
    }
    var next = qnCurrentTarget();
    var prev = qnBound;
    var text = TEXTAREA.value;
    if ((prev ? prev.key : '') === (next ? next.key : '')) {
      if (next) { if (text.trim()) next.base = prev.base; qnBound = next; }
      else if (text && qnLooseCtx !== qnCtx()) { qnShowText(''); clearNoteError(); }
      qnLooseCtx = qnCtx();
      qnRenderBar();
      return;
    }
    if (!prev) {
      // 同一项目里先输入后有了目标：内容归到新目标
      if (text.trim() && qnLooseCtx === qnCtx() && !qnDrafts[next.key]) { qnBound = next; qnRecord(next, text); }
      else qnLoad(next);
    } else {
      if (qnKeep(prev, text)) qnPrevDraft = prev;
      qnLoad(next);
      if (text) clearNoteError();
    }
    qnLooseCtx = qnCtx();
    qnRenderBar();
  }
  function qnBeginSave(text) {
    if (!qnBound || !text.trim()) qnBound = qnCurrentTarget();
    if (qnBound) { qnKeep(qnBound, text); qnSavingKey = qnBound.key; }
    return qnBound;
  }
  function qnSaveFailed(t) {
    qnSavingKey = '';
    if (t && (!qnBound || qnBound.key !== t.key)) { qnPrevDraft = t; qnRenderBar(); return false; }
    return true;
  }
  function qnSettle(t) {
    qnSavingKey = '';
    if (t) qnDrop(t.key);
    if (!t || !qnBound || qnBound.key === t.key) { resetTextarea(); clearNoteError(); }
  }
  async function qnBackToDraft() {
    var t = qnPrevDraft;
    if (!t) return;
    if (t.unsaved) { if (t.docKey) await focusDocByKey(t.docKey); return; }
    if (qnCtx() === normKey(t.projectPath) && qnSelectTarget(t.relPath)) {
      qnSyncTarget();
      focusTextareaSoon();
      return;
    }
    qnReturnTo = t;
    var doc = ((state && state.openDocs) || []).filter(function (d) { return d && d.docKey && d.projectPath && !d.unsaved && normKey(d.projectPath) === normKey(t.projectPath); })[0];
    if (doc) await focusDocByKey(doc.docKey);
    else await switchProject(t.projectPath);
    if (qnReturnTo && qnCtx() === normKey(t.projectPath)) qnSyncTarget();
    if (qnReturnTo) { qnReturnTo = null; showToast('请先切回「' + t.name + '」所在的项目', true); }
    else focusTextareaSoon();
  }
  function qnLeaveDetail(keep) {
    if (!qnDetailBound) return;
    if (keep) qnKeep(qnDetailBound, DETAIL_INPUT.value); else qnDrop(qnDetailBound.key);
    qnDetailBound = null;
  }
  function qnEnterDetail(eng) {
    qnDetailBound = qnEngTarget(contentProject().path, eng, 'quick-detail');
    var d = qnDrafts[qnDetailBound.key];
    if (d) { DETAIL_INPUT.value = d.text; updateDetailCount(); }
  }
  function qnLoadDrafts() {
    if (!qn || typeof qn.listDrafts !== 'function') return Promise.resolve();
    return Promise.resolve(qn.listDrafts()).then(function (r) {
      var all = (r && r.drafts) || {};
      Object.keys(all).forEach(function (k) { if (!qnDrafts[k]) { qnDrafts[k] = all[k]; qnRestored.push(k); } });
      if (qnBound && qnDrafts[qnBound.key] && !TEXTAREA.value) qnLoad(qnBound);
      if (state) qnRenderBar();
    }).catch(function () {});
  }
  window.addEventListener('beforeunload', qnFlushAll);

  /* ---------------- 工程详情子页 ---------------- */
  function updateDetailCount() {
    if (!DETAIL_COUNT) return;
    DETAIL_COUNT.textContent = String(DETAIL_INPUT.value.length) + ' / 2000';
  }
  function autoGrowDetail() {
    if (!DETAIL_INPUT) return;
    DETAIL_INPUT.style.height = 'auto';
    var h = Math.max(DETAIL_MIN_H, Math.min(DETAIL_MAX_H, DETAIL_INPUT.scrollHeight || DETAIL_MIN_H));
    DETAIL_INPUT.style.height = h + 'px';
  }
  function showDetailError(msg, focus) {
    DETAIL_ERROR.textContent = String(msg || '');
    DETAIL_ERROR.hidden = false;
    DETAIL_NOTE_CARD.classList.add('is-need');
    DETAIL_INPUT.classList.add('is-invalid');
    if (focus) { try { DETAIL_INPUT.focus(); } catch (e) {} }
  }
  function clearDetailError() {
    if (!DETAIL_ERROR) return;
    DETAIL_ERROR.hidden = true;
    DETAIL_ERROR.textContent = '';
    DETAIL_NOTE_CARD.classList.remove('is-need');
    DETAIL_INPUT.classList.remove('is-invalid');
  }
  function resetDetailComposer() {
    if (!DETAIL_INPUT) return;
    DETAIL_INPUT.value = '';
    DETAIL_INPUT.style.height = '';
    clearDetailError();
    updateDetailCount();
  }
  function exitDetailState(restoreTab, keepDraft) {
    var had = !!detailRel;
    qnLeaveDetail(!!keepDraft);
    resetDetailComposer();
    detailRel = '';
    detailOrigin = 'open';
    if (restoreTab) {
      activeTab = (detailPrevTab === 'note' || detailPrevTab === 'open' || detailPrevTab === 'outputs') ? detailPrevTab : 'open';
    }
    return had;
  }
  function blurActive() {
    try {
      var ae = document.activeElement;
      if (ae && ae !== document.body && typeof ae.blur === 'function') ae.blur();
    } catch (e) {}
  }
  function renderDetail() {
    if (!detailRel) return false;
    var eng = findEng(detailRel);
    if (!eng) return false;
    var active = state && state.active;
    var kind = engKind(eng);
    var displayName = eng.displayName || eng.fileName || '';
    DETAIL_ICO.innerHTML = softIconHtml(kind, 'lg');
    DETAIL_NAME.textContent = displayName;
    DETAIL_NAME.title = displayName;
    DETAIL_MARK.innerHTML = markBadgeHtml(eng.mark);
    var isCur = !!(active && isCurrentEng(eng));
    DETAIL_NOW.hidden = !isCur;
    DETAIL_FILE.textContent = eng.fileName || '';
    DETAIL_FILE.title = eng.fileName || '';
    DETAIL_MTIME.textContent = eng.mtimeLabel || '—';
    DETAIL_KIND.textContent = kindFullText(kind, eng.fileName);
    DETAIL_REL.textContent = eng.relPath || '';
    DETAIL_REL.title = eng.fullPath || eng.relPath || '';
    var rawNote = String(eng.note == null ? '' : eng.note).replace(/\r\n?/g, '\n');
    var hasNote = !!rawNote.trim();
    DETAIL_NOTE_FULL.textContent = hasNote ? rawNote : '还没有备注，在下面写一条。';
    DETAIL_NOTE_FULL.classList.toggle('is-empty', !hasNote);
    DETAIL_NOTE_TIME.textContent = (hasNote && eng.noteTimeLabel) ? ('最近更新 ' + eng.noteTimeLabel) : '';
    DETAIL_INPUT.placeholder = hasNote ? '继续写备注…' : '写备注…';
    DETAIL_BACK_LABEL.textContent = detailOrigin === 'note' ? '‹ 返回速记' : '‹ 返回快捷打开';
    DETAIL_OPEN.title = kind ? ('用 ' + SOFT_META[kind].label + ' 打开') : '打开工程';
    DETAIL_SAVE.disabled = detailSaving;
    updateDetailCount();
    return true;
  }
  function openDetail(relPath, origin) {
    if (!state || !contentProject()) { showToast('请先选择激活项目', true); return; }
    var eng = findEng(relPath);
    if (!eng) { showToast('工程文件不存在或未在当前项目中', true); return; }
    if (!detailRel && (activeTab === 'note' || activeTab === 'open' || activeTab === 'outputs')) detailPrevTab = activeTab;
    detailOrigin = origin === 'note' ? 'note' : 'open';
    detailRel = eng.relPath || relPath;
    activeTab = detailOrigin === 'note' ? 'note' : 'open';
    closeSwitchMenu();
    qnLeaveDetail(true);
    resetDetailComposer();
    qnEnterDetail(eng);
    blurActive();
    renderTabs();
    renderDetail();
    if (DETAIL_INPUT.value) autoGrowDetail();
  }
  function backFromDetail() {
    if (!detailRel) return;
    exitDetailState(true);
    renderTabs();
    if (activeTab === 'note' && state && state.panelOpen) {
      updateNoteCount();
      autoGrowTextarea();
      focusTextareaSoon();
    } else {
      blurActive();
    }
    if (activeTab === 'outputs') syncOutputsRead();
  }

  function renderPanel(resetTarget) {
    if (!state) return;
    var keepScroll = !!(state.panelOpen);
    var scrollOpen = keepScroll && OPEN_SCROLL ? OPEN_SCROLL.scrollTop : 0;
    var scrollOutputs = keepScroll && OUTPUTS_SCROLL ? OUTPUTS_SCROLL.scrollTop : 0;
    var scrollDetail = keepScroll && DETAIL_SCROLL ? DETAIL_SCROLL.scrollTop : 0;
    renderTabs();
    renderHeader();
    renderPath();
    renderInactiveHint();
    renderCurrent();
    renderOpenDocs();
    renderOutsideNotice();
    renderTarget(!!resetTarget);
    qnSyncTarget();
    renderRecent();
    renderQuickOpen();
    renderOutputs();
    renderFooter();
    if (detailRel) {
      if (!renderDetail()) {
        exitDetailState(true, true);
        renderTabs();
        renderCurrent();
        renderOpenDocs();
        renderOutsideNotice();
      }
    }
    if (keepScroll) {
      if (OPEN_SCROLL) OPEN_SCROLL.scrollTop = scrollOpen;
      if (OUTPUTS_SCROLL) OUTPUTS_SCROLL.scrollTop = scrollOutputs;
      if (DETAIL_SCROLL && detailRel) DETAIL_SCROLL.scrollTop = scrollDetail;
    }
  }

  /* ---------------- 速记计数 / 自动增高 ---------------- */
  function updateNoteCount() {
    if (!NOTE_COUNT) return;
    NOTE_COUNT.textContent = String(TEXTAREA.value.length) + ' / 2000';
  }
  function autoGrowTextarea() {
    if (!TEXTAREA) return;
    var maxH = noteTextareaMaxH();
    var minH = Math.min(TEXTAREA_MIN_H, maxH);
    TEXTAREA.style.maxHeight = maxH + 'px';
    TEXTAREA.style.minHeight = minH + 'px';
    TEXTAREA.style.height = 'auto';
    var h = Math.max(minH, Math.min(maxH, TEXTAREA.scrollHeight));
    TEXTAREA.style.height = h + 'px';
  }
  function resetTextarea() {
    TEXTAREA.value = '';
    TEXTAREA.style.height = '';
    updateNoteCount();
    autoGrowTextarea();
  }

  /* ---------------- 提示 / toast ---------------- */
  function positionToast() {
    if (!TOAST || TOAST.hidden) return;
    if (state && state.panelOpen && state.layout && state.layout.panel) {
      var p = state.layout.panel;
      TOAST.style.left = Math.round(p.left + p.width / 2) + 'px';
      TOAST.style.top = 'auto';
      var winH = window.innerHeight || 0;
      // 贴着面板底部向上展开：多行同步失败提示也不会越出面板 / 窗口
      TOAST.style.bottom = Math.max(8, Math.round(winH - (p.top + p.height) + 10)) + 'px';
    } else {
      TOAST.style.left = '50%';
      TOAST.style.top = 'auto';
      TOAST.style.bottom = '6px';
    }
    TOAST.style.transform = 'translateX(-50%)';
  }
  function showToast(msg, isErr) {
    clearTimeout(toastTimer);
    TOAST.textContent = String(msg == null ? '' : msg);
    TOAST.classList.toggle('is-err', !!isErr);
    TOAST.hidden = false;
    positionToast();
    toastTimer = setTimeout(function () { TOAST.hidden = true; }, isErr ? 4200 : 2600);
  }
  function showNoteError(msg, opts) {
    opts = opts || {};
    ERROR.textContent = String(msg || '');
    ERROR.hidden = false;
    TEXTAREA.classList.add('is-invalid');
    if (opts.target !== false && !TARGET.disabled) TARGET.classList.add('is-invalid');
    if (opts.toast) showToast(msg, true);
    if (opts.focus === 'select' && !TARGET.disabled) { try { TARGET.focus(); } catch (e) {} }
    else if (opts.focus === 'switch') { try { SWITCH_BTN.focus(); } catch (e) {} }
    else if (opts.focus === 'input') focusTextareaSoon();
  }
  function clearNoteError() {
    ERROR.hidden = true;
    ERROR.textContent = '';
    TEXTAREA.classList.remove('is-invalid');
    TARGET.classList.remove('is-invalid');
  }
  function focusTextareaNow() {
    if (!state || !state.panelOpen || activeTab !== 'note' || detailRel) return;
    try { TEXTAREA.focus({ preventScroll: true }); } catch (e) {}
  }
  function focusTextareaSoon() {
    focusTextareaNow();
    setTimeout(function () { focusTextareaNow(); }, 30);
  }

  /* ---------------- 状态应用 ---------------- */
  function applyState(next, opts) {
    if (!next || typeof next !== 'object') return false;
    var json = '';
    try { json = JSON.stringify(next); } catch (e) { json = ''; }
    if (state && next.rev && state.rev && next.rev < state.rev) return false;
    if (state && next.rev && state.rev && next.rev === state.rev && json && json === lastStateJson) {
      skipSameRevCount += 1;
      return false;
    }
    var prev = state;
    var prevFont = prev && prev.appearance ? prev.appearance.fontSize : '';
    var nextFont = next.appearance ? next.appearance.fontSize : '';
    state = next;
    lastStateJson = json || lastStateJson;
    applyCount += 1;
    lastAppearance = null;
    applyAppearance(next.appearance);
    applyLayout(next.layout);

    var active = next.active;
    var activeKey = active ? (active.path || active.id || '') : '';
    var cpNow = contentProject();
    var contentKey = cpNow ? (cpNow.path || cpNow.id || '') : '';
    var focusKey = (next.focusedDoc && next.focusedDoc.docKey) || (next.focusedOpen && next.focusedOpen.docKey) || '';
    var activeChanged = lastActiveKey !== activeKey;
    var contentChanged = lastContentKey !== contentKey;
    var focusChanged = lastFocusKey !== focusKey;
    var opening = !!next.panelOpen && !lastPanelOpen;
    var wasOpen = lastPanelOpen;

    ROOT.classList.toggle('is-open', !!next.panelOpen);
    PANEL.hidden = !next.panelOpen;

    if (((activeChanged && prev && lastActiveKey) || (contentChanged && prev && lastContentKey))) {
      // 草稿由 qnSyncTarget 按目标分别保留
      clearNoteError();
      targetTouched = false;
    }
    if (focusChanged) targetTouched = false;
    if (contentChanged) {
      if (detailRel) exitDetailState(true, true);
      openFilter = 'all';
      openScopeAll = false;
    }

    // 重开面板时，手选工程上还有未保存内容就继续停在该工程
    var holdTarget = opening && !contentChanged && !focusChanged && targetTouched && !!qnBound && !!TEXTAREA.value.trim();
    if (next.panelOpen) {
      if (opening) {
        if (!holdTarget) targetTouched = false;
        clearNoteError();
        openFilter = 'all';
        openScopeAll = false;
        if (detailRel) exitDetailState(true, true);
      }
      var vanished = false;
      if (detailRel && !findEng(detailRel)) {
        exitDetailState(true, true);
        vanished = true;
        if (activeTab !== 'note' && activeTab !== 'open' && activeTab !== 'outputs') activeTab = 'open';
      }
      renderPanel(contentChanged || (opening && !holdTarget));
      /* RC46 复核 N-1：renderPanel 可能改变 chrome 高度（提示条 / 多开胶囊 / 项目外提示 / 页签），重算短高度适配 */
      fitShortPanel();
      if (vanished) showToast('工程文件已不存在或已变更', true);
      if (opening) {
        updateNoteCount();
        autoGrowTextarea();
        // 同步聚焦（Space 在打开后 0–30ms 内也必须落入输入框，不能落到球按钮上）
        if (!detailRel && activeTab === 'note') focusTextareaNow();
        setTimeout(function () { if (!detailRel && activeTab === 'note') focusTextareaNow(); }, 30);
      } else if (nextFont !== prevFont) {
        autoGrowTextarea();
        if (detailRel) autoGrowDetail();
      }
    } else {
      if (detailRel) exitDetailState(true, true);
      qnFlushAll();
      openFilter = 'all';
      closeSwitchMenu();
      if (wasOpen) clearNoteError();
      // 面板收起时也保持内容渲染，打开瞬间即可直接操作（隐藏态渲染开销很小）
      renderPanel(false);
    }
    lastActiveKey = activeKey;
    lastContentKey = contentKey;
    lastFocusKey = focusKey;
    lastPanelOpen = !!next.panelOpen;
    return true;
  }

  /* ---------------- 动作 ---------------- */
  function closePanelFromUi() {
    try {
      var p = qn.closePanel();
      if (p && typeof p.then === 'function') p.then(function (st) { if (st) applyState(st); }).catch(function () {});
    } catch (e) {}
  }
  async function switchProject(projectPath) {
    closeSwitchMenu();
    if (!projectPath) return;
    var r = null;
    try { r = await qn.setActiveProject(projectPath); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) {
      showToast('切换激活项目失败：' + ((r && r.error) || '未知错误'), true);
      return;
    }
    if (r.state) applyState(r.state);
    if (state && state.active) showToast('已切换激活项目：' + (state.active.name || state.active.id || ''));
  }
  async function submitNote() {
    if (saving || !state) return;
    var text = TEXTAREA.value;
    // 以开始输入时绑定的目标为准
    var bound = (qnBound && text.trim()) ? qnBound : qnCurrentTarget();
    var active = bound && !bound.unsaved ? { path: bound.projectPath } : contentProject();
    var engs = state.engineering || [];
    var cur = bound ? (bound.unsaved ? bound.cur : {}) : focusInfo();
    var unsavedOpen = cur.status === 'unsaved';
    if (unsavedOpen) {
      if (!text || !text.trim()) {
        showNoteError('请输入备注内容', { focus: 'input', target: false, toast: true });
        return;
      }
      saving = true;
      qnBeginSave(text);
      SAVE_BTN.disabled = true;
      clearNoteError();
      var pr = null;
      try {
        pr = await qn.savePendingNote({
          host: cur.host || '',
          docId: cur.docId || '',
          title: cur.title || '无标题项目',
          projectPath: cur.projectPath || '',
          projectName: cur.projectName || '',
          note: text
        });
      } catch (e) {
        pr = { ok: false, error: String(e && e.message || e) };
      }
      saving = false;
      SAVE_BTN.disabled = false;
      if (!pr || !pr.ok) {
        var pmsg = (pr && pr.error) || '保存失败';
        if (pmsg.indexOf('字上限') >= 0) pmsg = '该工程备注超过 2000 字上限，请到主窗口整理后再添加';
        if (qnSaveFailed(bound)) showNoteError(pmsg, { target: true, toast: true }); else showToast(pmsg, true);
        return;
      }
      qnSettle(bound);
      if (pr.state) applyState(pr.state);
      showToast('已保存到「未保存新工程 · ' + (cur.title || '无标题项目') + '」');
      focusTextareaSoon();
      return;
    }
    if (!active) {
      showNoteError('请先选择要写备注的工程', { focus: 'switch', toast: true });
      return;
    }
    if (!bound && !engs.length) {
      showNoteError('当前项目还没有扫描到工程', { focus: 'input', target: false, toast: true });
      return;
    }
    var target = bound ? { relPath: bound.relPath, kind: bound.kind, displayName: bound.name } : null;
    if (!target) {
      showNoteError('请先选择要写备注的工程', { focus: 'select', toast: true });
      return;
    }
    if (!text || !text.trim()) {
      showNoteError('请输入备注内容', { focus: 'input', target: false, toast: true });
      return;
    }
    saving = true;
    qnBeginSave(text);
    SAVE_BTN.disabled = true;
    clearNoteError();
    var r = null;
    try {
      r = await qn.saveNote({ projectPath: active.path, relPath: target.relPath, note: text, kind: target.kind || '' });
    } catch (e) {
      r = { ok: false, error: String(e && e.message || e) };
    }
    saving = false;
    SAVE_BTN.disabled = false;
    if (!r || !r.ok) {
      var msg = (r && r.error) || '保存失败';
      if (msg.indexOf('字上限') >= 0) msg = '该工程备注超过 2000 字上限，请到主窗口整理后再添加';
      if (qnSaveFailed(bound)) showNoteError(msg, { target: true, toast: true }); else showToast(msg, true);
      return;
    }
    qnSettle(bound);
    if (r.state) applyState(r.state);
    var dname = target.displayName || target.fileName || '';
    if (r.memoSyncOk === false || r.memoSyncError) {
      showToast('备注已保存，但 ' + String(r.memoSyncError || '工程备忘.txt 同步失败'), true);
    } else {
      showToast('已保存到「' + dname + '」');
    }
    focusTextareaSoon();
  }
  async function saveDetailNote() {
    if (detailSaving || !state || !contentProject() || !detailRel) return;
    var eng = findEng(detailRel);
    if (!eng) {
      exitDetailState();
      renderTabs();
      showToast('工程文件已不存在或已变更', true);
      return;
    }
    var raw = DETAIL_INPUT.value;
    var trimmed = raw.replace(/\r\n?/g, '\n').trim();
    if (!trimmed) {
      showDetailError('请输入备注内容', true);
      return;
    }
    var base = String(eng.note == null ? '' : eng.note).replace(/\r\n?/g, '\n');
    var combined = base ? (base + '\n' + trimmed) : trimmed;
    if (combined.length > 2000) {
      showDetailError('该工程备注超过 2000 字上限，请到主窗口整理后再添加', true);
      return;
    }
    detailSaving = true;
    DETAIL_SAVE.disabled = true;
    clearDetailError();
    var dBound = qnDetailBound || qnEngTarget(contentProject().path, eng, 'quick-detail');
    qnKeep(dBound, raw);
    qnDetailSavingKey = dBound.key;
    var activePath = dBound.projectPath;
    var rel = dBound.relPath;
    var dname = eng.displayName || eng.fileName || '';
    var kind = engKind(eng) || eng.kind || '';
    var r = null;
    try {
      r = await qn.saveNote({ projectPath: activePath, relPath: rel, note: raw, kind: kind });
    } catch (e) {
      r = { ok: false, error: String(e && e.message || e) };
    }
    detailSaving = false;
    qnDetailSavingKey = '';
    DETAIL_SAVE.disabled = false;
    if (!r || !r.ok) {
      var emsg = (r && r.error) || '保存失败';
      if (emsg.indexOf('字上限') >= 0) emsg = '该工程备注超过 2000 字上限，请到主窗口整理后再添加';
      if (detailRel && sameRel(detailRel, rel)) showDetailError(emsg, true);
      else showToast(emsg, true);
      return;
    }
    qnDrop(dBound.key);
    if (r.state) applyState(r.state);
    if (detailRel && sameRel(detailRel, rel)) {
      resetDetailComposer();
      renderDetail();
    }
    if (r.memoSyncOk === false || r.memoSyncError) {
      showToast('备注已保存，但 ' + String(r.memoSyncError || '工程备忘.txt 同步失败'), true);
    } else {
      showToast('已保存到「' + dname + '」');
    }
  }
  function detailPayload() {
    if (!state || !contentProject() || !detailRel) return null;
    var eng = findEng(detailRel);
    if (!eng) {
      exitDetailState(true);
      renderTabs();
      showToast('工程文件已不存在或已变更', true);
      return null;
    }
    return { projectPath: contentProject().path, relPath: eng.relPath, eng: eng };
  }
  async function detailOpenEng() {
    var p = detailPayload(); if (!p) return;
    var r = null;
    try { r = await qn.openEngineering({ projectPath: p.projectPath, relPath: p.relPath }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开工程失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function detailOpenFolder() {
    var p = detailPayload(); if (!p) return;
    var r = null;
    try { r = await qn.openEngineeringFolder({ projectPath: p.projectPath, relPath: p.relPath }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开所在目录失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function detailCopyPath() {
    var p = detailPayload(); if (!p) return;
    var r = null;
    try { r = await qn.copyEngineeringPath({ projectPath: p.projectPath, relPath: p.relPath }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (r && r.ok) showToast('已复制工程路径');
    else showToast('复制路径失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function detailOpenMain() {
    var p = detailPayload(); if (!p) return;
    var r = null;
    try { r = await qn.openRecent({ projectPath: p.projectPath, relPath: p.relPath }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) { showToast('在主窗口打开失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (r.state) applyState(r.state);
  }
  async function openFolderForActive() {
    if (!state || !contentProject()) { showToast('请先选择激活项目', true); return; }
    var r = null;
    try { r = await qn.openProjectFolder(contentProject().path); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开目录失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function copyActivePath() {
    if (!state || !contentProject()) return;
    var r = null;
    try { r = await qn.copyProjectPath(contentProject().path); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (r && r.ok) showToast('已复制项目路径');
    else showToast('复制路径失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function focusDocByKey(key) {
    if (!key) return;
    var r = null;
    try { r = await qn.focusDoc({ docKey: key }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) { showToast('聚焦工程失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (r.state) applyState(r.state);
  }
  async function followFocus() {
    var r = null;
    try { r = await qn.followFocus(); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) { showToast('恢复跟随失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (r.state) applyState(r.state);
  }
  async function openFocusFolder() {
    if (!state) return;
    var f = focusInfo();
    if (f.status === 'outside' && f.filePath) { openOutsideFolder(); return; }
    var cp = contentProject();
    if (!cp || f.status !== 'open' || !f.owned || !f.relPath) {
      showToast(f.status === 'unsaved' ? '未保存新工程还没有工程文件' : '当前没有聚焦的已保存工程', true);
      return;
    }
    var r = null;
    try { r = await qn.openEngineeringFolder({ projectPath: f.projectPath || cp.path, relPath: f.relPath }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开工程目录失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function openFocusProjectFolder() {
    var cp = contentProject();
    if (!cp) { showToast('当前没有聚焦项目', true); return; }
    var r = null;
    try { r = await qn.openProjectFolder(cp.path); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开项目目录失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function openFocusProjectDetail() {
    var cp = contentProject();
    if (!cp) { showToast('当前没有聚焦项目', true); return; }
    var r = null;
    try { r = await qn.openRecent({ projectPath: cp.path, relPath: '' }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) { showToast('打开项目详情失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (r.state) applyState(r.state);
  }
  async function openOutsideFolder() {
    var o = state && state.outsideSave;
    if (!o || !o.filePath) { showToast('没有可打开的外部保存路径', true); return; }
    var r = null;
    try { r = await qn.openOutsideFolder({ filePath: o.filePath }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开所在文件夹失败：' + ((r && r.error) || '未知错误'), true);
  }
  function outsideRegisterNotice() {
    showToast('自动登记外部项目需主人确认方案；当前未改动项目配置，可先打开所在文件夹');
  }
  async function openOutputFile(btn) {
    var cp = contentProject();
    if (!cp || !btn) return;
    if (btn.disabled) { showToast('产出文件不存在', true); return; }
    var r = null;
    try {
      r = await qn.openOutput({
        projectPath: cp.path,
        fullPath: btn.dataset.fullPath || '',
        relPath: btn.dataset.relPath || '',
        kind: btn.dataset.kind || 'file',
        first: btn.dataset.first || ''
      });
    } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开产出失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function openOutputFolder(btn) {
    var cp = contentProject();
    if (!cp || !btn) return;
    if (btn.disabled) { showToast('产出所在文件夹不存在', true); return; }
    var r = null;
    try {
      r = await qn.openOutputFolder({
        projectPath: cp.path,
        fullPath: btn.dataset.fullPath || '',
        relPath: btn.dataset.relPath || '',
        kind: btn.dataset.kind || 'file',
        first: btn.dataset.first || ''
      });
    } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开产出所在文件夹失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function openHome() {
    var r = null;
    try { r = await qn.openHome(); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) { showToast('打开项目主页失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (r.state) applyState(r.state);
  }
  async function openAll() {
    var r = null;
    try { r = await qn.openAll(); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) { showToast('打开全部项目失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (r.state) applyState(r.state);
  }

  async function openEngineeringFromAll(projectPath, relPath) {
    if (!projectPath || !relPath) return;
    var r = null;
    try { r = await qn.openEngineering({ projectPath: projectPath, relPath: relPath }); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开工程失败：' + ((r && r.error) || '未知错误'), true);
  }
  function handleOpenDetailClick(btn) {
    var rowProjPath = (btn && btn.dataset && btn.dataset.projectPath) || '';
    var cp = contentProject();
    if (openScopeAll && rowProjPath && (!cp || normKey(rowProjPath) !== normKey(cp.path || ''))) {
      openEngineeringFromAll(rowProjPath, (btn.dataset && btn.dataset.relPath) || '');
      return;
    }
    openDetail((btn && btn.dataset && btn.dataset.relPath) || '', (btn && btn.dataset && btn.dataset.origin === 'note') ? 'note' : 'open');
  }

  /* ---------------- 事件 ---------------- */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-qn-act]') : null;
    if (!t) return;
    var act = t.dataset.qnAct;
    if (act === 'open-folder') { openFolderForActive(); return; }
    if (act === 'copy-path') { copyActivePath(); return; }
    if (act === 'switch-project') { switchProject(t.dataset.projectPath); return; }
    if (act === 'switch-open-project') { switchProject(t.dataset.projectPath); return; }
    if (act === 'focus-doc') { focusDocByKey(t.dataset.docKey || ''); return; }
    if (act === 'follow-focus') { followFocus(); return; }
    if (act === 'focus-folder') { openFocusFolder(); return; }
    if (act === 'project-folder') { openFocusProjectFolder(); return; }
    if (act === 'project-detail') { openFocusProjectDetail(); return; }
    if (act === 'ae-choose') { aeWatchAct(t, false); return; }
    if (act === 'ae-move-note') { aeWatchAct(t, true); return; }
    if (act === 'outside-folder') { openOutsideFolder(); return; }
    if (act === 'outside-register') { outsideRegisterNotice(); return; }
    if (act === 'output-open') { openOutputFile(t); return; }
    if (act === 'output-folder') { openOutputFolder(t); return; }
    if (act === 'open-detail') { handleOpenDetailClick(t); return; }
    if (act === 'open-scope-focus') {
      if (!contentProject()) { showToast('当前没有聚焦项目，无法聚焦', true); return; }
      setOpenScope(!openScopeAll);
      return;
    }
    if (act === 'open-scope-all') {
      if (!openScopeAll) setOpenScope(true);
      return;
    }
    if (act === 'detail-back') { backFromDetail(); return; }
    if (act === 'detail-open') { detailOpenEng(); return; }
    if (act === 'detail-folder') { detailOpenFolder(); return; }
    if (act === 'detail-copy') { detailCopyPath(); return; }
    if (act === 'detail-main') { detailOpenMain(); return; }
    if (act === 'open-home') { openHome(); return; }
    if (act === 'open-all') { openAll(); return; }
  });

  OPEN_FILTERS.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-qn-filter]') : null;
    if (!b) return;
    setOpenFilter(b.getAttribute('data-qn-filter'));
  });

  TAB_NOTE.addEventListener('click', function () { setTab('note'); });
  TAB_OPEN.addEventListener('click', function () { setTab('open'); });
  TAB_OUTPUTS.addEventListener('click', function () { setTab('outputs'); });
  SWITCH_BTN.addEventListener('click', function (e) {
    e.stopPropagation();
    menuOpen = !menuOpen;
    renderSwitchMenu();
  });
  document.addEventListener('click', function (e) {
    if (!menuOpen) return;
    var t = e.target;
    if (t && t.closest && (t.closest('#qn-switch-menu') || t.closest('#qn-switch-btn'))) return;
    closeSwitchMenu();
  });
  CLOSE_BTN.addEventListener('click', function () { closePanelFromUi(); });
  SAVE_BTN.addEventListener('click', function () { submitNote(); });

  TARGET.addEventListener('change', function () {
    targetTouched = true;
    clearNoteError();
    updatePlaceholder();
    qnOnManualTarget();
  });
  var draftBack = document.getElementById('qn-draft-back');
  if (draftBack) draftBack.addEventListener('click', function () { qnBackToDraft(); });
  TEXTAREA.addEventListener('input', function () {
    qnOnInput();
    if (!ERROR.hidden) clearNoteError();
    updateNoteCount();
    autoGrowTextarea();
  });
  TEXTAREA.addEventListener('compositionstart', function () { composing = true; });
  TEXTAREA.addEventListener('compositionend', function () {
    composing = false;
    lastCompositionEndAt = Date.now();
  });
  TEXTAREA.addEventListener('keydown', function (e) {
    var isEnter = e.key === 'Enter' || e.code === 'Enter' || e.keyCode === 13;
    if (!isEnter || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    if (composing || e.isComposing || e.keyCode === 229) return;
    if (Date.now() - lastCompositionEndAt < COMPOSITION_END_GUARD_MS) return;
    e.preventDefault();
    submitNote();
  });

  DETAIL_INPUT.addEventListener('input', function () {
    qnRecord(qnDetailBound, DETAIL_INPUT.value);
    if (!DETAIL_ERROR.hidden) clearDetailError();
    updateDetailCount();
    autoGrowDetail();
  });
  DETAIL_INPUT.addEventListener('compositionstart', function () { detailComposing = true; });
  DETAIL_INPUT.addEventListener('compositionend', function () {
    detailComposing = false;
    detailLastCompositionEndAt = Date.now();
  });
  DETAIL_INPUT.addEventListener('keydown', function (e) {
    var isEnter = e.key === 'Enter' || e.code === 'Enter' || e.keyCode === 13;
    if (!isEnter || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    if (detailComposing || e.isComposing || e.keyCode === 229) return;
    if (Date.now() - detailLastCompositionEndAt < COMPOSITION_END_GUARD_MS) return;
    e.preventDefault();
    saveDetailNote();
  });
  DETAIL_SAVE.addEventListener('click', function () { saveDetailNote(); });

  document.addEventListener('mousedown', function (e) {
    if (!state || !state.panelOpen) return;
    var t = e.target;
    if (t && t.closest && t.closest('#qn-panel')) return;
    closePanelFromUi();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    if (composing || detailComposing || e.isComposing || e.keyCode === 229) return;
    if (menuOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeSwitchMenu();
      return;
    }
    if (state && state.panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      if (detailRel) backFromDetail();
      else closePanelFromUi();
    }
  }, true);

  /* 启动 */
  try { qn.onState(function (s) { applyState(s); }); } catch (e) {}
  /* RC46 复核 N-4：拖拽中垂直布局 panelH / side 变化时主进程推送的轻量草稿布局（只更新面板几何 + 短高度适配，不重放整包状态） */
  try {
    if (qn && typeof qn.onPanelDraftLayout === 'function') {
      qn.onPanelDraftLayout(function (draft) {
        if (!state || !state.panelOpen || !draft || !draft.layout) return;
        var cur = state.layout || {};
        state.layout = Object.assign({}, cur, {
          side: draft.layout.side,
          panel: draft.layout.panel,
          panelVisual: draft.layout.panelVisual,
          panelWindow: draft.layout.panelWindow
        });
        applyLayout(state.layout);
        fitShortPanel();
      });
    }
  } catch (e) {}
  try {
    if (qn && typeof qn.onAllEngineeringUpdated === 'function') {
      qn.onAllEngineeringUpdated(function () { handleAllEngineeringUpdated(); });
    }
  } catch (e) {}
  try {
    qnLoadDrafts();
    qn.getState().then(function (s) { applyState(s); }).catch(function () {});
  } catch (e) {}
  setTimeout(loadSoftwareIcons, 60);

  /* RC44：面板窗口切换的同步渲染入口（主进程在改面板窗口 bounds / 显隐前调用；is-switching 期间隐藏面板/禁用过渡，结束后淡入）
   * RC46：球在独立球窗口，本窗口只隐藏自己的面板（.qn-panel/.qn-toast），球窗口不受影响、也不由本窗口控制。 */
  window.__qnSyncApply = function (client) {
    if (!client || typeof client !== 'object') return false;
    try {
      syncApplyCount += 1;
      ROOT.classList.add('is-switching');
      applyState(client);
      resetRootScroll();
      void ROOT.offsetWidth;
      return true;
    } catch (e) { return false; }
  };
  window.__qnEndTransition = function () {
    try {
      endTransitionCount += 1;
      ROOT.classList.remove('is-switching');
      resetRootScroll();
      var reduced = document.documentElement.getAttribute('data-motion') === 'reduced';
      PANEL.classList.remove('is-enter');
      if (!reduced) {
        if (state && state.panelOpen && !PANEL.hidden) {
          void PANEL.offsetWidth;
          PANEL.classList.add('is-enter');
        }
      }
      return true;
    } catch (e) { return false; }
  };

  window.__qn = {
    getState: function () { return state; },
    panelOpen: function () { return !!(state && state.panelOpen); },
    tab: function () { return activeTab; },
    tabs: function () {
      return {
        active: activeTab,
        noteSelected: TAB_NOTE.getAttribute('aria-selected') === 'true',
        openSelected: TAB_OPEN.getAttribute('aria-selected') === 'true',
        outputsSelected: TAB_OUTPUTS.getAttribute('aria-selected') === 'true',
        noteHidden: TAB_NOTE_PANEL.hidden,
        openHidden: TAB_OPEN_PANEL.hidden,
        outputsHidden: TAB_OUTPUTS_PANEL.hidden,
        detailOpen: !!detailRel,
        detailHidden: DETAIL_VIEW.hidden,
        detailOrigin: detailOrigin,
        detailPrevTab: detailPrevTab,
        openCount: Number(TAB_OPEN_COUNT.textContent) || 0,
        outputsCount: Number(TAB_OUTPUTS_COUNT.textContent) || 0
      };
    },
    targetValue: function () { return TARGET.value; },
    placeholder: function () { return TEXTAREA.placeholder; },
    countText: function () { return NOTE_COUNT.textContent; },
    textareaHeight: function () { return Math.round(TEXTAREA.getBoundingClientRect().height); },
    error: function () { return ERROR.hidden ? '' : ERROR.textContent; },
    toast: function () { return TOAST.hidden ? '' : TOAST.textContent; },
    layout: function () { return state && state.layout; },
    /* RC46 复核 N-1：短高度 / 窄工作区面板内容 DOM 实测（回归与独立探针共用） */
    shortLayout: function () {
      function rectOf(el) {
        if (!el) return null;
        var r = el.getBoundingClientRect();
        return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
      }
      function m(el) {
        if (!el) return null;
        var r = rectOf(el);
        var cs = getComputedStyle(el);
        return {
          rect: r,
          visible: !!(r && r.width > 0 && r.height > 0 && !el.hidden && cs.display !== 'none' && cs.visibility !== 'hidden'),
          clientHeight: el.clientHeight, scrollHeight: el.scrollHeight, scrollTop: el.scrollTop,
          scrollable: el.scrollHeight > el.clientHeight + 1
        };
      }
      var noteBox = document.getElementById('qn-note-box');
      var saveBtn = document.getElementById('qn-save-btn');
      var noteSec = document.getElementById('qn-recent-sec');
      var openTab = document.getElementById('qn-tab-panel-open');
      var outTab = document.getElementById('qn-tab-panel-outputs');
      var pr = rectOf(PANEL);
      var innerH = window.innerHeight, innerW = window.innerWidth;
      function withinInner(r) { return !!(r && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerW + 0.5 && r.bottom <= innerH + 0.5); }
      function withinPanel(r) { return !!(r && pr && r.left >= pr.left - 0.5 && r.right <= pr.right + 0.5 && r.top >= pr.top - 0.5 && r.bottom <= pr.bottom + 0.5); }
      var saveR = rectOf(saveBtn), taR = rectOf(TEXTAREA);
      return {
        panelH: pr ? pr.height : 0,
        panelRect: pr,
        tier: PANEL.getAttribute('data-qn-h') || '',
        innerW: innerW, innerH: innerH,
        activeTab: activeTab,
        tabBody: m(TAB_NOTE_PANEL),
        openTabBody: m(openTab),
        outputsTabBody: m(outTab),
        noteBox: m(noteBox),
        textarea: Object.assign(m(TEXTAREA), {
          styleHeight: TEXTAREA.style.height, styleMinHeight: TEXTAREA.style.minHeight, styleMaxHeight: TEXTAREA.style.maxHeight,
          withinInner: withinInner(taR), withinPanel: withinPanel(taR)
        }),
        saveBtn: Object.assign(m(saveBtn), {
          text: saveBtn ? saveBtn.textContent.trim() : '', disabled: !!(saveBtn && saveBtn.disabled),
          withinInner: withinInner(saveR), withinPanel: withinPanel(saveR)
        }),
        recentSec: m(noteSec),
        recent: m(RECENT),
        openScroll: m(OPEN_SCROLL),
        openFilters: m(OPEN_FILTERS),
        openFoot: m(document.getElementById('qn-foot')),
        outputsScroll: m(OUTPUTS_SCROLL),
        noteTabOverflow: !!(TAB_NOTE_PANEL && TAB_NOTE_PANEL.scrollHeight > TAB_NOTE_PANEL.clientHeight + 1)
      };
    },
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
    headerHomeBtn: function () {
      var el = document.getElementById('qn-home-btn');
      if (!el) return null;
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      return {
        exists: true,
        visible: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0,
        title: el.getAttribute('title') || '',
        ariaLabel: el.getAttribute('aria-label') || '',
        text: (el.textContent || '').trim(),
        hasSvg: !!el.querySelector('svg'),
        rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
        tab: activeTab,
        detailOpen: !!detailRel
      };
    },
    transition: function () {
      var rootCs = getComputedStyle(ROOT);
      var panelCs = PANEL ? getComputedStyle(PANEL) : null;
      return {
        __qnTransition: true,
        scope: 'panel',
        applyCount: applyCount,
        skipSameRevCount: skipSameRevCount,
        syncApplyCount: syncApplyCount,
        endTransitionCount: endTransitionCount,
        switching: ROOT.classList.contains('is-switching'),
        rootClass: ROOT.className,
        panelHidden: PANEL ? PANEL.hidden : true,
        panelEnter: PANEL ? PANEL.classList.contains('is-enter') : false,
        panelAnimation: panelCs ? panelCs.animationName : '',
        panelVisibility: panelCs ? panelCs.visibility : '',
        panelOpacity: panelCs ? panelCs.opacity : '',
        panelRect: PANEL ? (function () { var pr = PANEL.getBoundingClientRect(); return { x: Math.round(pr.x), y: Math.round(pr.y), left: PANEL.offsetLeft, top: PANEL.offsetTop, width: Math.round(pr.width), height: Math.round(pr.height) }; })() : null,
        panelStyle: PANEL ? { left: PANEL.style.left, top: PANEL.style.top, width: PANEL.style.width, height: PANEL.style.height } : null,
        panelWindowSize: { width: window.innerWidth, height: window.innerHeight },
        ballElementCount: document.querySelectorAll('.qn-ball, .qn-ball-wrap, #qn-ball, #qn-ball-wrap, #qn-ball-dot').length,
        rootScrollLeft: ROOT ? ROOT.scrollLeft : 0,
        rootScrollTop: ROOT ? ROOT.scrollTop : 0,
        rootVisibility: rootCs.visibility,
        stateRev: state ? state.rev : 0,
        detailPrevTab: detailPrevTab,
        openScroll: OPEN_SCROLL ? OPEN_SCROLL.scrollTop : 0,
        outputsScroll: OUTPUTS_SCROLL ? OUTPUTS_SCROLL.scrollTop : 0,
        detailScroll: DETAIL_SCROLL ? DETAIL_SCROLL.scrollTop : 0,
        reducedMotion: document.documentElement.getAttribute('data-motion') === 'reduced'
      };
    },
    recentRows: function () {
      return Array.prototype.map.call(document.querySelectorAll('.qn-recent-row'), function (n) {
        var t = n.querySelector('.qn-recent-time');
        var s = n.querySelector('.qn-recent-summary');
        var nm = n.querySelector('.qn-recent-name');
        var mk = n.querySelector('.qn-mark');
        var img = n.querySelector('img.qn-soft-ico');
        var empty = n.querySelector('.qn-soft-ico.qn-soft-empty');
        var legacyTag = n.querySelector('.qn-tag');
        var legacyFile = n.querySelector('.qn-file-tag');
        return {
          relPath: n.dataset.relPath,
          fileName: n.dataset.fileName,
          mark: n.dataset.mark,
          displayName: nm ? nm.textContent : '',
          title: n.getAttribute('title') || '',
          time: t ? t.textContent : '',
          summary: s ? s.textContent : '',
          markClass: mk ? Array.prototype.filter.call(mk.classList, function (c) { return c.indexOf('mark-') === 0; }).join(' ') : '',
          markTitle: mk ? (mk.getAttribute('title') || '') : '',
          markHasSvg: !!(mk && mk.querySelector('svg')),
          softTitle: img ? (img.getAttribute('title') || '') : '',
          softSrc: img ? (img.getAttribute('src') || '') : '',
          softEmpty: !!empty,
          markTag: legacyTag ? legacyTag.textContent : '',
          fileTag: legacyFile ? legacyFile.textContent : '',
          hasLegacyTag: !!(legacyTag || legacyFile)
        };
      });
    },
    quickRows: function () {
      return Array.prototype.map.call(document.querySelectorAll('#qn-open-list .qn-q-row'), function (n) {
        var name = n.querySelector('.qn-q-row-name');
        var sub = n.querySelector('.qn-q-row-sub');
        var now = n.querySelector('.qn-q-now');
        var mk = n.querySelector('.qn-mark');
        var img = n.querySelector('img.qn-soft-ico');
        var empty = n.querySelector('.qn-soft-ico.qn-soft-empty');
        var legacyTag = n.querySelector('.qn-tag');
        return {
          relPath: n.dataset.relPath,
          fileName: n.dataset.fileName,
          mark: n.dataset.mark,
          projectPath: n.dataset.projectPath || '',
          projectId: n.dataset.projectId || '',
          projectName: n.dataset.projectName || '',
          displayName: n.dataset.displayName || (name ? name.textContent : ''),
          name: name ? name.textContent : '',
          markClass: mk ? Array.prototype.filter.call(mk.classList, function (c) { return c.indexOf('mark-') === 0; }).join(' ') : '',
          markTitle: mk ? (mk.getAttribute('title') || '') : '',
          markHasSvg: !!(mk && mk.querySelector('svg')),
          title: n.getAttribute('title') || '',
          sub: sub ? sub.textContent : '',
          now: now ? now.textContent : '',
          current: n.classList.contains('is-current'),
          softTitle: img ? (img.getAttribute('title') || '') : '',
          softSrc: img ? (img.getAttribute('src') || '') : '',
          softEmpty: !!empty,
          tag: legacyTag ? legacyTag.textContent : '',
          hasLegacyTag: !!legacyTag,
          text: n.textContent.trim()
        };
      });
    },
    filters: function () {
      return Array.prototype.map.call(document.querySelectorAll('#qn-open-filters [data-qn-filter]'), function (b) {
        var n = b.querySelector('.qn-filter-n');
        return {
          filter: b.getAttribute('data-qn-filter'),
          text: b.textContent.trim(),
          label: (b.textContent || '').replace(/\d+\s*$/, '').trim(),
          title: b.getAttribute('title') || '',
          pressed: b.getAttribute('aria-pressed') === 'true',
          active: b.classList.contains('is-on'),
          count: n ? Number(n.textContent) || 0 : 0
        };
      });
    },
    openFilter: function () { return openFilter; },
    openScope: function () {
      var f = document.getElementById('qn-open-focus-current');
      var a = document.getElementById('qn-open-focus-all');
      var p = document.getElementById('qn-open-scope-proj');
      var r = p ? p.getBoundingClientRect() : null;
      var cp = contentProject();
      return {
        all: openScopeAll,
        loading: allQuickLoading,
        error: allQuickError || '',
        allRowsCount: allQuickRows ? allQuickRows.length : 0,
        cached: !!allQuickMeta.cached,
        stale: !!allQuickMeta.stale,
        scanning: !!allQuickMeta.scanning,
        scanId: Number(allQuickMeta.scanId) || 0,
        contentProject: cp ? { id: cp.id || '', name: cp.name || '', path: cp.path || '' } : null,
        focusBtn: f ? {
          exists: true,
          disabled: !!f.disabled,
          pressed: f.getAttribute('aria-pressed') === 'true',
          on: f.classList.contains('is-on'),
          text: f.textContent.trim(),
          title: f.getAttribute('title') || ''
        } : null,
        allBtn: a ? {
          exists: true,
          pressed: a.getAttribute('aria-pressed') === 'true',
          on: a.classList.contains('is-on'),
          text: a.textContent.trim(),
          title: a.getAttribute('title') || ''
        } : null,
        projLabel: p ? p.textContent.trim() : '',
        projVisible: !!(r && r.width > 0 && r.height > 0),
        rowCount: document.querySelectorAll('#qn-open-list .qn-q-row').length
      };
    },
    detail: function () {
      var mk = DETAIL_MARK.querySelector('.qn-mark');
      var img = DETAIL_ICO.querySelector('img.qn-soft-ico');
      var emptyIco = DETAIL_ICO.querySelector('.qn-soft-ico.qn-soft-empty');
      return {
        open: !!detailRel,
        relPath: detailRel,
        origin: detailOrigin,
        prevTab: detailPrevTab,
        backLabel: DETAIL_BACK_LABEL.textContent,
        crumb: (document.querySelector('.qn-detail-crumb') || {}).textContent || '',
        name: DETAIL_NAME.textContent,
        fileName: DETAIL_FILE.textContent,
        fileTitle: DETAIL_FILE.title,
        markClass: mk ? Array.prototype.filter.call(mk.classList, function (c) { return c.indexOf('mark-') === 0; }).join(' ') : '',
        markTitle: mk ? (mk.getAttribute('title') || '') : '',
        markHasSvg: !!(mk && mk.querySelector('svg')),
        nowHidden: DETAIL_NOW.hidden,
        nowText: DETAIL_NOW.textContent,
        mtime: DETAIL_MTIME.textContent,
        kind: DETAIL_KIND.textContent,
        rel: DETAIL_REL.textContent,
        relTitle: DETAIL_REL.title,
        noteText: DETAIL_NOTE_FULL.textContent,
        noteEmpty: DETAIL_NOTE_FULL.classList.contains('is-empty'),
        noteTime: DETAIL_NOTE_TIME.textContent,
        placeholder: DETAIL_INPUT.placeholder,
        inputValue: DETAIL_INPUT.value,
        count: DETAIL_COUNT.textContent,
        inputHeight: Math.round(DETAIL_INPUT.getBoundingClientRect().height),
        error: DETAIL_ERROR.hidden ? '' : DETAIL_ERROR.textContent,
        cardNeed: DETAIL_NOTE_CARD.classList.contains('is-need'),
        inputInvalid: DETAIL_INPUT.classList.contains('is-invalid'),
        saving: detailSaving,
        softTitle: img ? (img.getAttribute('title') || '') : '',
        softSrc: img ? (img.getAttribute('src') || '') : '',
        softEmpty: !!emptyIco
      };
    },
    /* RC39 反馈 B：当前工程条 / 多开胶囊两行布局审计钩子 */
    currentLayout: function () {
      var main = document.querySelector('#qn-current .qn-cur-main');
      if (!main) return null;
      var prefix = main.querySelector('.qn-cur-prefix');
      var name = main.querySelector('.qn-cur-name');
      var proj = main.querySelector('.qn-cur-proj');
      var pill = document.querySelector('#qn-current .qn-cur-pill');
      var cs = getComputedStyle(main);
      function rect(el) {
        if (!el) return null;
        var r = el.getBoundingClientRect();
        var c = getComputedStyle(el);
        return {
          x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
          right: Math.round(r.right), bottom: Math.round(r.bottom),
          text: el.textContent || '', title: el.getAttribute('title') || '',
          overflow: c.overflow, textOverflow: c.textOverflow, whiteSpace: c.whiteSpace,
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
          visible: r.width > 0 && r.height > 0
        };
      }
      return {
        text: main.textContent,
        title: main.getAttribute('title') || '',
        hasProj: main.classList.contains('has-proj'),
        display: cs.display, flexWrap: cs.flexWrap,
        main: rect(main), name: rect(name), prefix: rect(prefix), proj: rect(proj), pill: rect(pill)
      };
    },
    docChipLayout: function () {
      return Array.prototype.map.call(document.querySelectorAll('#qn-doc-chips .qn-doc-chip'), function (n) {
        function rect(el) {
          if (!el) return null;
          var r = el.getBoundingClientRect();
          var c = getComputedStyle(el);
          return {
            x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
            right: Math.round(r.right), bottom: Math.round(r.bottom),
            text: el.textContent || '',
            overflow: c.overflow, textOverflow: c.textOverflow, whiteSpace: c.whiteSpace,
            scrollWidth: el.scrollWidth, clientWidth: el.clientWidth
          };
        }
        return {
          chip: rect(n),
          line1: rect(n.querySelector('.qn-doc-line1')),
          line2: rect(n.querySelector('.qn-doc-line2')),
          name: rect(n.querySelector('.qn-doc-name')),
          host: rect(n.querySelector('.qn-doc-host')),
          proj: rect(n.querySelector('.qn-doc-proj')),
          tag: rect(n.querySelector('.qn-doc-tag')),
          title: n.getAttribute('title') || '',
          text: (n.textContent || '').trim()
        };
      });
    },
    docChips: function () {
      return Array.prototype.map.call(document.querySelectorAll('#qn-doc-chips .qn-doc-chip'), function (n) {
        return {
          docKey: n.dataset.docKey || '',
          host: n.dataset.host || '',
          text: n.textContent.trim(),
          hostText: (n.querySelector('.qn-doc-host') || {}).textContent || '',
          name: (n.querySelector('.qn-doc-name') || {}).textContent || '',
          project: (n.querySelector('.qn-doc-proj') || {}).textContent || '',
          activeTag: (n.querySelector('.qn-doc-tag.is-active') || {}).textContent || '',
          unsavedTag: (n.querySelector('.qn-doc-tag.is-unsaved') || {}).textContent || '',
          focused: n.classList.contains('is-focused'),
          unsaved: n.classList.contains('is-unsaved'),
          pressed: n.getAttribute('aria-pressed') === 'true',
          title: n.getAttribute('title') || '',
          visible: n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height > 0
        };
      });
    },
    follow: function () {
      var r = DOCS.getBoundingClientRect();
      return {
        visible: !DOCS.hidden && r.width > 0 && r.height > 0,
        text: FOLLOW_BTN.textContent.trim(),
        on: FOLLOW_BTN.classList.contains('is-on'),
        pressed: FOLLOW_BTN.getAttribute('aria-pressed') === 'true',
        disabled: !!FOLLOW_BTN.disabled,
        title: FOLLOW_BTN.getAttribute('title') || ''
      };
    },
    focusActs: function () {
      var btn = document.getElementById('qn-current-folder');
      var r = btn ? btn.getBoundingClientRect() : null;
      var top = document.getElementById('qn-focus-acts');
      var dFolder = document.getElementById('qn-detail-project-folder');
      var dMain = document.getElementById('qn-detail-main');
      var dfR = dFolder ? dFolder.getBoundingClientRect() : null;
      var dmR = dMain ? dMain.getBoundingClientRect() : null;
      var cp = contentProject();
      return {
        visible: !!(btn && r.width > 0 && r.height > 0),
        topActsExists: !!top,
        focusFolderDisabled: !!(btn && btn.disabled),
        focusFolderTitle: btn ? (btn.getAttribute('title') || '') : '',
        focusFolderAria: btn ? (btn.getAttribute('aria-label') || '') : '',
        focusFolderHasSvg: !!(btn && btn.querySelector('svg')),
        projectFolderExists: !!document.querySelector('[data-qn-act="project-folder"]'),
        projectDetailExists: !!document.querySelector('#qn-detail-main'),
        detailProjectFolderExists: !!dFolder,
        detailProjectFolderVisible: !!(dFolder && dfR.width > 0 && dfR.height > 0),
        detailProjectFolderTitle: dFolder ? (dFolder.getAttribute('title') || '') : '',
        detailMainVisible: !!(dMain && dmR.width > 0 && dmR.height > 0),
        detailMainText: dMain ? dMain.textContent.trim() : '',
        projectFolderDisabled: !cp,
        projectDetailDisabled: !cp,
        projectFolderTitle: cp ? ('打开当前聚焦项目目录：' + (cp.name || '')) : '当前没有聚焦项目',
        projectDetailTitle: cp ? ('在主窗口打开项目详情：' + (cp.name || '')) : '当前没有聚焦项目',
        labels: [btn ? (btn.getAttribute('aria-label') || '工程目录') : '', dFolder ? dFolder.textContent.trim() : '', dMain ? dMain.textContent.trim() : '']
      };
    },
    outside: function () {
      var r = OUTSIDE_NOTICE.getBoundingClientRect();
      return {
        visible: !OUTSIDE_NOTICE.hidden && r.width > 0 && r.height > 0,
        text: OUTSIDE_TEXT.textContent.trim(),
        title: OUTSIDE_TEXT.title || '',
        folderText: OUTSIDE_FOLDER.textContent.trim(),
        registerText: OUTSIDE_REGISTER.textContent.trim()
      };
    },
    outputRows: function () {
      return Array.prototype.map.call(document.querySelectorAll('#qn-output-list .qn-out-row'), function (n) {
        var ico = n.querySelector('.qn-out-ico');
        var name = n.querySelector('.qn-out-name');
        var time = n.querySelector('.qn-out-time');
        var type = n.querySelector('.qn-out-type');
        var source = n.querySelector('.qn-out-source');
        var openBtn = n.querySelector('[data-qn-act="output-open"]');
        var folderBtn = n.querySelector('[data-qn-act="output-folder"]');
        var missingTag = n.querySelector('.qn-out-missing-tag');
        var extTag = n.querySelector('.qn-out-ext-tag');
        var icoCs = ico ? getComputedStyle(ico) : null;
        var th = n.querySelector('.qn-out-thumb');
        var thImg = th ? th.querySelector('img.qn-out-thumb-img') : null;
        var thR = th ? th.getBoundingClientRect() : null;
        var thCs = th ? getComputedStyle(th) : null;
        return {
          key: n.dataset.outputKey || '',
          kind: n.dataset.kind || '',
          missing: n.dataset.missing === 'true',
          missingClass: n.classList.contains('is-missing'),
          hasThumb: !!th,
          thumbLoaded: !!(th && th.classList.contains('is-loaded')),
          thumbFailed: !!(th && th.classList.contains('is-failed')),
          thumbSig: th ? (th.dataset.thumbSig || '') : '',
          thumbHasImg: !!thImg,
          thumbImgSrc: thImg ? String(thImg.getAttribute('src') || '').slice(0, 32) : '',
          thumbImgLen: thImg ? String(thImg.getAttribute('src') || '').length : 0,
          thumbW: thR ? Math.round(thR.width) : 0,
          thumbH: thR ? Math.round(thR.height) : 0,
          thumbRadius: thCs ? thCs.borderRadius : '',
          iconOpacity: icoCs ? icoCs.opacity : '',
          iconType: ico ? Array.prototype.filter.call(ico.classList, function (c) { return c.indexOf('type-') === 0; }).join(' ') : '',
          hasSvg: !!(ico && ico.querySelector('svg')),
          iconBg: icoCs ? icoCs.backgroundColor : '',
          iconColor: icoCs ? icoCs.color : '',
          iconBorder: icoCs ? icoCs.borderTopColor : '',
          iconSvg: ico ? ico.innerHTML : '',
          fileName: name ? name.textContent : '',
          title: name ? (name.getAttribute('title') || '') : '',
          time: time ? time.textContent : '',
          typeLabel: type ? type.textContent : '',
          source: source ? source.textContent : '',
          hasSource: !!source,
          missingText: missingTag ? missingTag.textContent : '',
          hasExtTag: !!extTag,
          extTagText: extTag ? extTag.textContent : '',
          openDisabled: !!(openBtn && openBtn.disabled),
          folderDisabled: !!(folderBtn && folderBtn.disabled),
          openFullPath: openBtn ? (openBtn.dataset.fullPath || '') : '',
          openRelPath: openBtn ? (openBtn.dataset.relPath || '') : '',
          openKind: openBtn ? (openBtn.dataset.kind || '') : '',
          openFirst: openBtn ? (openBtn.dataset.first || '') : '',
          text: n.textContent.trim()
        };
      });
    },
    outputThumbInfo: function () {
      var nodes = OUTPUT_LIST ? OUTPUT_LIST.querySelectorAll('[data-thumb-sig]') : [];
      var domLoaded = 0, domFailed = 0;
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].classList.contains('is-loaded')) domLoaded++;
        else if (nodes[i].classList.contains('is-failed')) domFailed++;
      }
      var keys = Object.keys(qnThumbMem);
      var ok = 0, fail = 0, loading = 0;
      keys.forEach(function (k) {
        var st = qnThumbMem[k];
        if (!st) return;
        if (st.status === 'ok') ok++;
        else if (st.status === 'fail') fail++;
        else if (st.status === 'loading') loading++;
      });
      return {
        requests: qnThumbStats.requests, active: qnThumbActive, maxActive: qnThumbStats.maxActive, queue: qnThumbQueue.length,
        domNodes: nodes.length, domLoaded: domLoaded, domFailed: domFailed,
        memTotal: keys.length, memOk: ok, memFail: fail, memLoading: loading,
        memChars: qnThumbMemChars, memMax: QN_THUMB_MEM_MAX, memMaxChars: QN_THUMB_MEM_MAX_CHARS
      };
    },
    outputsEmpty: function () {
      var r = OUTPUTS_EMPTY.getBoundingClientRect();
      return {
        emptyHidden: OUTPUTS_EMPTY.hidden,
        emptyVisible: !OUTPUTS_EMPTY.hidden && r.width > 0 && r.height > 0,
        emptyText: OUTPUTS_EMPTY.textContent.trim(),
        missingHidden: OUTPUTS_MISSING.hidden,
        missingText: OUTPUTS_MISSING.textContent.trim()
      };
    },
    openDetail: function (relPath, origin) { openDetail(relPath || '', origin || 'open'); },
    kindLabel: function (kindOrFile, fileName) { return kindLabel(kindOrFile, fileName); },
    submit: function () { return submitNote(); },
    isSaving: function () { return saving; }
  };
})();
