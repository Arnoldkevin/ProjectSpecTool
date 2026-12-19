'use strict';

/* 悬浮速记球 + 面板渲染层。
 * 球点击与全局快捷键共用主进程同一个面板实例；数据来自主进程 quicknote:state 推送。 */
(function () {
  var qn = window.qnApi;
  var ROOT = document.getElementById('qn-root');
  var BALL_WRAP = document.getElementById('qn-ball-wrap');
  var BALL = document.getElementById('qn-ball');
  var BALL_CHAR = document.getElementById('qn-ball-char');
  var BALL_DOT = document.getElementById('qn-ball-dot');
  var PEEK = document.getElementById('qn-peek');
  var PEEK_NAME = document.getElementById('qn-peek-name');
  var PEEK_NOTE = document.getElementById('qn-peek-note');
  var PEEK_OPEN = document.getElementById('qn-peek-open');
  var PANEL = document.getElementById('qn-panel');
  var PROJ_NAME = document.getElementById('qn-proj-name');
  var PROJ_ID = document.getElementById('qn-proj-id');
  var SWITCH_BTN = document.getElementById('qn-switch-btn');
  var SWITCH_MENU = document.getElementById('qn-switch-menu');
  var CLOSE_BTN = document.getElementById('qn-close-btn');
  var PATH_EL = document.getElementById('qn-path');
  var OPEN_FOLDER_BTN = document.getElementById('qn-open-folder');
  var COPY_PATH_BTN = document.getElementById('qn-copy-path');
  var INACTIVE_HINT = document.getElementById('qn-inactive-hint');
  var CURRENT = document.getElementById('qn-current');
  var TEXTAREA = document.getElementById('qn-note-input');
  var TARGET = document.getElementById('qn-target');
  var HINT = document.getElementById('qn-note-hint');
  var ERROR = document.getElementById('qn-note-error');
  var RECENT = document.getElementById('qn-recent');
  var CHIPS = document.getElementById('qn-chips');
  var OPEN_HOME = document.getElementById('qn-open-home');
  var OPEN_ALL = document.getElementById('qn-open-all');
  var TOAST = document.getElementById('qn-toast');

  var state = null;
  var targetTouched = false;
  var composing = false;
  var saving = false;
  var lastActiveKey = '';
  var lastPanelOpen = false;
  var lastAppearance = null;
  var menuOpen = false;
  var toastTimer = null;
  var suppressClick = false;
  var drag = null;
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
  function markLabel(m) { return m === 'main' ? '主工程' : (m === 'key' ? '重点' : (m === 'test' ? '测试' : '')); }
  function markClass(m) { return m === 'main' ? 'mark-main' : (m === 'key' ? 'mark-key' : (m === 'test' ? 'mark-test' : '')); }
  function firstChar(s) { try { return Array.from(String(s || ''))[0] || '?'; } catch (e) { return String(s || '?').charAt(0) || '?'; } }

  function findEng(relPath) {
    var list = (state && state.engineering) || [];
    for (var i = 0; i < list.length; i++) if (sameRel(list[i].relPath, relPath)) return list[i];
    return null;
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
  function applyLayout(layout) {
    if (!layout) return;
    ROOT.setAttribute('data-side', layout.side || 'right');
    PANEL.setAttribute('data-side', layout.side || 'right');
    if (layout.ball) {
      BALL_WRAP.style.left = layout.ball.left + 'px';
      BALL_WRAP.style.top = layout.ball.top + 'px';
      BALL_WRAP.style.width = layout.ball.width + 'px';
      BALL_WRAP.style.height = layout.ball.height + 'px';
    }
    if (layout.peek) {
      PEEK.style.left = layout.peek.left + 'px';
      PEEK.style.top = layout.peek.top + 'px';
      PEEK.style.width = layout.peek.width + 'px';
      PEEK.style.height = layout.peek.height + 'px';
    }
    if (layout.panel) {
      PANEL.style.left = layout.panel.left + 'px';
      PANEL.style.top = layout.panel.top + 'px';
      PANEL.style.width = layout.panel.width + 'px';
      PANEL.style.height = layout.panel.height + 'px';
    }
    positionToast();
  }

  /* ---------------- 球与 peek ---------------- */
  function renderBall() {
    var active = state && state.active;
    if (active) {
      BALL_CHAR.textContent = active.firstChar || firstChar(active.name);
      BALL.classList.remove('is-inactive');
      BALL_DOT.hidden = false;
      BALL.title = '当前激活：' + (active.name || active.id || '') + ' · 点击打开速记';
      BALL.setAttribute('aria-label', '当前激活项目 ' + (active.name || '') + '，打开速记面板');
      PEEK_NAME.textContent = active.name || active.id || '未命名项目';
      PEEK_OPEN.disabled = false;
    } else {
      BALL_CHAR.textContent = '?';
      BALL.classList.add('is-inactive');
      BALL_DOT.hidden = true;
      BALL.title = '未激活项目 · 点击打开速记';
      BALL.setAttribute('aria-label', '未激活项目，打开速记面板');
      PEEK_NAME.textContent = '未激活项目';
      PEEK_OPEN.disabled = true;
    }
  }

  /* ---------------- 面板各区块 ---------------- */
  function renderHeader() {
    var active = state.active;
    if (active) {
      PROJ_NAME.textContent = active.name || active.id || '未命名项目';
      PROJ_NAME.classList.remove('is-inactive');
      PROJ_NAME.title = active.path || active.name || '';
      if (active.id) { PROJ_ID.textContent = active.id; PROJ_ID.hidden = false; }
      else { PROJ_ID.hidden = true; }
    } else {
      PROJ_NAME.textContent = '未激活项目';
      PROJ_NAME.classList.add('is-inactive');
      PROJ_NAME.title = '请先选择激活项目';
      PROJ_ID.hidden = true;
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
        '<span class="qn-menu-id">' + esc(p.id || '') + '</span>' +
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
    var active = state.active;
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
    if (state.active) { INACTIVE_HINT.hidden = true; INACTIVE_HINT.textContent = ''; return; }
    var projects = state.projects || [];
    INACTIVE_HINT.hidden = false;
    INACTIVE_HINT.textContent = projects.length
      ? '请先点击右上角「切换激活项目」选择项目，再记一笔。'
      : '还没有扫描到项目，请先到主窗口创建项目或选择项目根目录。';
  }

  function renderCurrent() {
    var cur = state.currentOpen || { status: 'none' };
    var cls = 'qn-current';
    var html = '';
    if (cur.status === 'active') {
      cls += ' is-active';
      html = '<span class="qn-cur-dot is-ok"></span>' +
        '<span class="qn-cur-main is-active" title="' + esc(cur.filePath || '') + '">当前工程：<b>' + esc(cur.fileName || '') + '</b></span>' +
        '<span class="qn-cur-pill">' + esc(cur.hostLabel || '') + ' 当前打开</span>';
    } else if (cur.status === 'other') {
      cls += ' is-other';
      html = '<span class="qn-cur-dot is-warn"></span>' +
        '<span class="qn-cur-main is-other" title="' + esc(cur.filePath || '') + '">当前打开：<b>' + esc(cur.fileName || '') + '</b>（' + esc(cur.hostLabel || '') + '），属于《' + esc(cur.projectName || '') + '》</span>' +
        '<button class="qn-cur-switch" type="button" data-qn-act="switch-open-project" data-project-path="' + esc(cur.projectPath || '') + '">切换激活项目 →</button>';
    } else {
      cls += ' is-none';
      html = '<span class="qn-cur-dot"></span><span class="qn-cur-main">未检测到当前打开的工程</span>';
    }
    CURRENT.className = cls;
    CURRENT.innerHTML = html;
  }

  function renderTarget(resetTarget) {
    var curVal = TARGET.value;
    var active = state.active;
    var engs = state.engineering || [];
    if (!active || !engs.length) {
      TARGET.innerHTML = '<option value="">' + (active ? '当前项目还没有扫描到工程' : '请选择工程') + '</option>';
      TARGET.value = '';
      TARGET.disabled = true;
    } else {
      TARGET.disabled = false;
      var html = '<option value="">请选择工程</option>';
      for (var i = 0; i < engs.length; i++) {
        var e = engs[i];
        var prefix = e.mark === 'main' ? '主工程 · ' : (e.mark === 'key' ? '重点 · ' : '');
        var label = prefix + (e.fileName || '') + (e.isCurrent ? ' · 当前打开' : '');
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
    var active = state.active;
    var engs = state.engineering || [];
    if (!active) {
      TEXTAREA.placeholder = '先选择要记到的工程，再记一笔…';
      return;
    }
    if (!engs.length) {
      TEXTAREA.placeholder = '当前项目还没有扫描到工程';
      return;
    }
    var target = findEng(TARGET.value);
    TEXTAREA.placeholder = target ? ('记一笔到「' + target.fileName + '」…') : '先选择要记到的工程，再记一笔…';
  }

  function renderRecent() {
    var list = (state.recentNotes) || [];
    if (!list.length) {
      RECENT.innerHTML = '<div class="qn-empty">还没有备注，记一笔试试</div>';
      return;
    }
    var projectPath = state.active ? state.active.path : '';
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      var mlabel = markLabel(r.mark);
      var tag = mlabel ? '<span class="qn-tag ' + markClass(r.mark) + '">' + esc(mlabel) + '</span>' : '';
      html += '<button class="qn-recent-row" type="button" data-qn-act="open-recent" data-rel-path="' + esc(r.relPath) + '" data-project-path="' + esc(projectPath) + '" data-mark="' + esc(r.mark || '') + '" data-file-name="' + esc(r.fileName || '') + '" title="' + esc(r.fullNote || r.summary || '') + '">' +
        '<span class="qn-recent-top">' +
          '<span class="qn-recent-time">' + esc(r.timeLabel || '') + '</span>' +
          '<span class="qn-recent-tags">' + tag + '<span class="qn-file-tag" title="' + esc(r.relPath || '') + '">' + esc(r.fileName || '') + '</span></span>' +
        '</span>' +
        '<span class="qn-recent-summary">' + esc(r.summary || '') + '</span>' +
      '</button>';
    }
    RECENT.innerHTML = html;
  }

  function renderChips() {
    var list = (state.quickOpen) || [];
    if (!list.length) {
      CHIPS.innerHTML = '<span class="qn-empty">暂无主工程或重点标记</span>';
      return;
    }
    var active = state.active;
    var cur = state.currentOpen || {};
    var curRel = (active && cur.status === 'active') ? (cur.engRelPath || cur.relPath || '') : '';
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var q = list[i];
      var isCur = !!(curRel && sameRel(q.relPath, curRel));
      html += '<button class="qn-chip' + (isCur ? ' is-current' : '') + '" type="button" data-qn-act="open-engineering" data-project-path="' + esc(active ? active.path : '') + '" data-rel-path="' + esc(q.relPath) + '"' + (isCur ? ' aria-current="true"' : '') + ' title="' + esc(q.fullPath || '') + (isCur ? ' · 当前打开' : '') + '">' +
        '<span class="qn-chip-mark ' + markClass(q.mark) + '">' + esc(markLabel(q.mark)) + '</span>' +
        '<span class="qn-chip-name">' + esc(q.fileName || '') + '</span>' +
        (isCur ? '<span class="qn-chip-now">打开中</span>' : '') +
      '</button>';
    }
    CHIPS.innerHTML = html;
  }

  function renderFooter() {
    var active = state.active;
    OPEN_HOME.disabled = !active;
    var total = state.totalProjects == null ? ((state.projects || []).length) : state.totalProjects;
    OPEN_ALL.innerHTML = '全部项目 · <span id="qn-all-count">' + esc(String(total)) + '</span>';
  }

  function renderPanel(resetTarget) {
    if (!state) return;
    renderHeader();
    renderPath();
    renderInactiveHint();
    renderCurrent();
    renderTarget(!!resetTarget);
    renderRecent();
    renderChips();
    renderFooter();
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
  function focusTextareaSoon() {
    setTimeout(function () {
      try { TEXTAREA.focus(); } catch (e) {}
    }, 30);
  }

  /* ---------------- 状态应用 ---------------- */
  function applyState(next) {
    if (!next || typeof next !== 'object') return;
    if (state && next.rev && state.rev && next.rev < state.rev) return;
    var prev = state;
    state = next;
    lastAppearance = null;
    applyAppearance(next.appearance);
    applyLayout(next.layout);

    var active = next.active;
    var activeKey = active ? (active.path || active.id || '') : '';
    var activeChanged = lastActiveKey !== activeKey;
    var opening = !!next.panelOpen && !lastPanelOpen;
    var wasOpen = lastPanelOpen;

    ROOT.classList.toggle('is-open', !!next.panelOpen);
    var showPeek = !!next.hovered && !next.panelOpen;
    ROOT.classList.toggle('is-hover', showPeek);
    PEEK.hidden = !showPeek;
    PANEL.hidden = !next.panelOpen;
    renderBall();

    if (next.panelOpen) {
      if (activeChanged && prev && lastActiveKey) {
        TEXTAREA.value = '';
        clearNoteError();
        targetTouched = false;
      }
      if (opening) {
        targetTouched = false;
        clearNoteError();
      }
      renderPanel(activeChanged || opening);
      if (opening) focusTextareaSoon();
    } else {
      closeSwitchMenu();
      if (wasOpen) clearNoteError();
      // 面板收起时也保持内容渲染，打开瞬间即可直接操作（隐藏态渲染开销很小）
      renderPanel(false);
    }
    lastActiveKey = activeKey;
    lastPanelOpen = !!next.panelOpen;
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
    var active = state.active;
    var engs = state.engineering || [];
    if (!active) {
      showNoteError('请先选择要记到哪个工程', { focus: 'switch', toast: true });
      return;
    }
    if (!engs.length) {
      showNoteError('当前项目还没有扫描到工程', { focus: 'input', target: false, toast: true });
      return;
    }
    var target = findEng(TARGET.value);
    if (!target) {
      showNoteError('请先选择要记到哪个工程', { focus: 'select', toast: true });
      return;
    }
    var text = TEXTAREA.value;
    if (!text || !text.trim()) {
      showNoteError('请输入要记的内容', { focus: 'input', target: false, toast: true });
      return;
    }
    saving = true;
    clearNoteError();
    var r = null;
    try {
      r = await qn.saveNote({ projectPath: active.path, relPath: target.relPath, note: text, kind: target.kind || '' });
    } catch (e) {
      r = { ok: false, error: String(e && e.message || e) };
    }
    saving = false;
    if (!r || !r.ok) {
      showNoteError((r && r.error) || '保存失败', { target: true, toast: true });
      return;
    }
    TEXTAREA.value = '';
    targetTouched = false;
    clearNoteError();
    if (r.state) applyState(r.state);
    if (r.memoSyncOk === false || r.memoSyncError) {
      showToast('备注已保存，但 ' + String(r.memoSyncError || '工程备忘.txt 同步失败'), true);
    } else {
      showToast('已记到「' + (target.fileName || '') + '」');
    }
    focusTextareaSoon();
  }
  async function openFolderForActive() {
    if (!state || !state.active) { showToast('请先选择激活项目', true); return; }
    var r = null;
    try { r = await qn.openProjectFolder(state.active.path); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开目录失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function copyActivePath() {
    if (!state || !state.active) return;
    var r = null;
    try { r = await qn.copyProjectPath(state.active.path); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (r && r.ok) showToast('已复制项目路径');
    else showToast('复制路径失败：' + ((r && r.error) || '未知错误'), true);
  }
  async function openRecent(el) {
    var payload = { projectPath: el.dataset.projectPath || '', relPath: el.dataset.relPath || '' };
    var r = null;
    try { r = await qn.openRecent(payload); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) { showToast('打开备注失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (r.state) applyState(r.state);
  }
  async function openEngineering(el) {
    var payload = { projectPath: el.dataset.projectPath || '', relPath: el.dataset.relPath || '' };
    var r = null;
    try { r = await qn.openEngineering(payload); }
    catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (!r || !r.ok) showToast('打开工程失败：' + ((r && r.error) || '未知错误'), true);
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

  /* ---------------- 事件 ---------------- */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-qn-act]') : null;
    if (!t) return;
    var act = t.dataset.qnAct;
    if (act === 'peek-note') {
      e.preventDefault();
      try { var p = qn.openPanel(); if (p && p.then) p.then(function (st) { if (st) applyState(st); }).catch(function () {}); } catch (err) {}
      return;
    }
    if (act === 'peek-open') { e.preventDefault(); openFolderForActive(); return; }
    if (act === 'open-folder') { openFolderForActive(); return; }
    if (act === 'copy-path') { copyActivePath(); return; }
    if (act === 'switch-project') { switchProject(t.dataset.projectPath); return; }
    if (act === 'switch-open-project') { switchProject(t.dataset.projectPath); return; }
    if (act === 'open-recent') { openRecent(t); return; }
    if (act === 'open-engineering') { openEngineering(t); return; }
    if (act === 'open-home') { openHome(); return; }
    if (act === 'open-all') { openAll(); return; }
  });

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

  TARGET.addEventListener('change', function () {
    targetTouched = true;
    clearNoteError();
    updatePlaceholder();
  });
  TEXTAREA.addEventListener('input', function () {
    if (!ERROR.hidden) clearNoteError();
  });
  TEXTAREA.addEventListener('compositionstart', function () { composing = true; });
  TEXTAREA.addEventListener('compositionend', function () { composing = false; });
  TEXTAREA.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (composing || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      submitNote();
    }
  });

  document.addEventListener('mousedown', function (e) {
    if (!state || !state.panelOpen) return;
    var t = e.target;
    if (t && t.closest && (t.closest('#qn-panel') || t.closest('#qn-ball-wrap'))) return;
    closePanelFromUi();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (composing || e.isComposing) return;
    if (menuOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeSwitchMenu();
      return;
    }
    if (state && state.panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      closePanelFromUi();
    }
  }, true);

  /* 球点击（真实拖动由 4px 阈值区分，拖动松手不触发 toggle） */
  BALL.addEventListener('click', function (e) {
    if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
    e.preventDefault();
    try {
      var p = qn.togglePanel();
      if (p && typeof p.then === 'function') p.then(function (st) { if (st) applyState(st); }).catch(function () {});
    } catch (err) {}
  });
  BALL.addEventListener('pointerdown', function (e) {
    if (e.button != null && e.button !== 0) return;
    suppressClick = false;
    drag = {
      pointerId: e.pointerId,
      startX: e.screenX,
      startY: e.screenY,
      dragging: false
    };
    try { BALL.setPointerCapture(e.pointerId); } catch (err) {}
  });
  BALL.addEventListener('pointermove', function (e) {
    if (!drag) return;
    if (drag.pointerId != null && e.pointerId != null && e.pointerId !== drag.pointerId) return;
    var dx = e.screenX - drag.startX;
    var dy = e.screenY - drag.startY;
    if (!drag.dragging) {
      if (Math.sqrt(dx * dx + dy * dy) < 4) return;
      drag.dragging = true;
      suppressClick = true;
      try { if (qn.hover) qn.hover(false); } catch (err) {}
      try { qn.dragStart({ screenX: drag.startX, screenY: drag.startY }); } catch (err) {}
    }
    try { qn.dragMove({ screenX: e.screenX, screenY: e.screenY }); } catch (err) {}
    if (e.cancelable) e.preventDefault();
  });
  function endBallPointer(e) {
    if (!drag) return;
    var d = drag;
    drag = null;
    try { BALL.releasePointerCapture(d.pointerId); } catch (err) {}
    if (!d.dragging) return;
    suppressClick = true;
    try {
      var p = qn.dragEnd({ screenX: e.screenX, screenY: e.screenY });
      if (p && typeof p.then === 'function') p.then(function (st) { if (st) applyState(st); }).catch(function () {});
    } catch (err) {}
    setTimeout(function () { suppressClick = false; }, 100);
  }
  BALL.addEventListener('pointerup', endBallPointer);
  BALL.addEventListener('pointercancel', endBallPointer);

  /* 悬停 peek */
  BALL_WRAP.addEventListener('pointerenter', function () {
    if (!state || state.panelOpen || (drag && drag.dragging)) return;
    try {
      var p = qn.hover(true);
      if (p && typeof p.then === 'function') p.then(function (st) { if (st) applyState(st); }).catch(function () {});
    } catch (err) {}
  });
  ROOT.addEventListener('pointerleave', function () {
    if (drag && drag.dragging) return;
    if (!state || state.panelOpen || !state.hovered) return;
    try {
      var p = qn.hover(false);
      if (p && typeof p.then === 'function') p.then(function (st) { if (st) applyState(st); }).catch(function () {});
    } catch (err) {}
  });

  /* 启动 */
  try { qn.onState(function (s) { applyState(s); }); } catch (e) {}
  try {
    qn.getState().then(function (s) { applyState(s); }).catch(function () {});
  } catch (e) {}

  window.__qn = {
    getState: function () { return state; },
    panelOpen: function () { return !!(state && state.panelOpen); },
    isHover: function () { return !!(state && state.hovered); },
    targetValue: function () { return TARGET.value; },
    placeholder: function () { return TEXTAREA.placeholder; },
    error: function () { return ERROR.hidden ? '' : ERROR.textContent; },
    toast: function () { return TOAST.hidden ? '' : TOAST.textContent; },
    peekHidden: function () { return PEEK.hidden; },
    peekName: function () { return PEEK_NAME.textContent; },
    layout: function () { return state && state.layout; },
    appearance: function () {
      var root = document.documentElement;
      return {
        theme: root.getAttribute('data-theme'),
        accent: root.getAttribute('data-accent'),
        font: root.getAttribute('data-font'),
        density: root.getAttribute('data-density')
      };
    },
    ballRect: function () { var r = BALL.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; },
    recentRows: function () {
      return Array.prototype.map.call(document.querySelectorAll('.qn-recent-row'), function (n) {
        var t = n.querySelector('.qn-recent-time');
        var s = n.querySelector('.qn-recent-summary');
        var ft = n.querySelector('.qn-file-tag');
        var mk = n.querySelector('.qn-tag');
        return { relPath: n.dataset.relPath, fileName: n.dataset.fileName, mark: n.dataset.mark, title: n.getAttribute('title') || '', time: t ? t.textContent : '', summary: s ? s.textContent : '', fileTag: ft ? ft.textContent : '', markTag: mk ? mk.textContent : '' };
      });
    },
    chips: function () {
      return Array.prototype.map.call(document.querySelectorAll('.qn-chip'), function (n) {
        return { relPath: n.dataset.relPath, text: n.textContent.trim(), current: n.classList.contains('is-current') };
      });
    },
    submit: function () { return submitNote(); },
    isSaving: function () { return saving; }
  };
})();
