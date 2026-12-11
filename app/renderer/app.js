'use strict';

/* ProjectSpecTool 骨架版 · 渲染进程
 * 原生 HTML/CSS/JS，无框架。只读：不写任何项目文件。 */

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

const main = $('#main');
const toastEl = $('#toast');

/* ------------------------------------------------------------------ */
/* 全局状态                                                            */
/* ------------------------------------------------------------------ */

const S = {
  state: null,          // buildState() 结果
  detail: null,         // buildProjectDetail() 结果
  page: 'recent',       // recent | all | settings | detail
  detailPath: null,
  detailView: 'eng',    // eng | out | struct
  wallMode: 'list',     // list | cards
  activeId: null,       // 当前激活项目（内存覆盖）
  selected: null,       // { scope, key }
  recent: { q: '', only: false, kind: '全部', star: false, collapsed: {} },
  detailFilter: { q: '', kind: '全部', marks: {}, use: '全部' },
  all: { q: '' },
  modalOpen: false,
  colWidths: { mod: 110, use: 110, date: 96, res: 90 },
  inspectorW: 280
};

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function markInfo(mark) {
  if (mark === 'main') return { cls: 'mk-main', label: '★ 主工程' };
  if (mark === 'key') return { cls: 'mk-key', label: '☆ 重点' };
  if (mark === 'test') return { cls: 'mk-test', label: '· 测试' };
  return { cls: 'none', label: '' };
}

function markHtml(mark) {
  const m = markInfo(mark);
  return '<span class="mk ' + m.cls + '">' + esc(m.label) + '</span>';
}

function kindHtml(kind) {
  return kind ? '<span class="kd">' + esc(kind) + '</span>' : '';
}

function oneLine(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function snippet(text, q) {
  const t = oneLine(text);
  if (!q) return esc(t);
  const idx = t.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return esc(t);
  const s = Math.max(0, idx - 8);
  const e = Math.min(t.length, idx + q.length + 8);
  return (s > 0 ? '…' : '') + esc(t.slice(s, idx)) + '<b>' + esc(t.slice(idx, idx + q.length)) + '</b>' +
    esc(t.slice(idx + q.length, e)) + (e < t.length ? '…' : '');
}

function parentDir(p) {
  return String(p || '').replace(/[\\/][^\\/]*$/, '');
}

function noteHtml(s) {
  return esc(s).replace(/\n/g, '<br>');
}

let toastTimer = null;
function toast(msg, isErr) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  toastEl.style.background = isErr ? '#7a1f1f' : '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2200);
}

function activeProject() {
  if (!S.state) return null;
  const list = S.state.projects || [];
  return list.find(p => p.id === S.activeId) || list[0] || null;
}

/* ------------------------------------------------------------------ */
/* 数据加载                                                            */
/* ------------------------------------------------------------------ */

async function loadState() {
  const res = await window.api.getState();
  if (!res.ok) {
    main.innerHTML = statebox('加载失败', res.error || '未知错误', true);
    return;
  }
  S.state = res.state;
  S.activeId = res.state.activeId;
  render();
}

async function loadDetail(projectPath) {
  const res = await window.api.getProjectDetail(projectPath);
  if (!res.ok) {
    toast('读取项目详情失败：' + (res.error || '未知错误'), true);
    return;
  }
  S.detail = res.detail;
  if (!S.detail) { toast('项目不存在或已被移除', true); return; }
  S.detailPath = projectPath;
  S.detailView = 'eng';
  S.selected = null;
  S.page = 'detail';
  render();
}

/* ------------------------------------------------------------------ */
/* 渲染入口                                                            */
/* ------------------------------------------------------------------ */

function render() {
  renderTitlebar();
  if (!S.state) return;
  if (S.page === 'recent') renderRecent();
  else if (S.page === 'all') renderAll();
  else if (S.page === 'settings') renderSettings();
  else if (S.page === 'detail') renderDetail();
}

function renderTitlebar() {
  const nav = $$('#tb-nav .navi');
  nav.forEach(b => {
    const p = b.getAttribute('data-page');
    const cur = (S.page === 'detail') ? (p === 'recent') : (S.page === p);
    b.classList.toggle('is-cur', cur);
  });
  const ap = activeProject();
  const cur = $('#tb-current');
  if (ap) {
    cur.innerHTML = '当前：<b>' + esc(ap.id) + '</b> ' + esc(ap.name);
    cur.hidden = false;
  } else {
    cur.hidden = true;
  }
}

function statebox(title, desc, mono) {
  return '<div class="page"><div class="statebox">' +
    '<div class="ic"><svg width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10 6v5" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="13.4" r="1" fill="currentColor"/></svg></div>' +
    '<div class="t">' + esc(title) + '</div>' +
    (desc ? '<div class="d' + (mono ? ' mono' : '') + '">' + esc(desc) + '</div>' : '') +
    '</div></div>';
}

/* ------------------------------------------------------------------ */
/* 最近改动                                                            */
/* ------------------------------------------------------------------ */

function recentFiltered() {
  const st = S.state;
  const ap = activeProject();
  const out = [];
  for (const g of (st.recent || [])) {
    const items = g.items.filter(it => {
      const q = S.recent.q;
      const inName = !q || it.name.toLowerCase().includes(q);
      const inPath = !q || (it.fullPath || '').toLowerCase().includes(q);
      const inNote = !q || (it.note || '').toLowerCase().includes(q);
      const okQ = !q || inName || inPath || inNote;
      const okOnly = !S.recent.only || (ap && it.projId === ap.id);
      const okKind = S.recent.kind === '全部' || it.kind === S.recent.kind;
      const okStar = !S.recent.star || it.mark === 'main' || it.mark === 'key';
      return okQ && okOnly && okKind && okStar;
    });
    if (items.length) out.push({ key: g.key, title: g.title, date: g.date, items, total: g.items.length });
  }
  return out;
}

function renderRecent() {
  const st = S.state;
  const ap = activeProject();

  if (!st.rootExists) {
    main.innerHTML = missingRoot();
    return;
  }

  const groups = recentFiltered();
  const totalEng = st.stats.totalEng;
  const filtered = S.recent.only || S.recent.q || S.recent.kind !== '全部' || S.recent.star;

  let body = '';
  if (!(st.projects || []).length) {
    body = '<div class="statebox"><div class="ic"><svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H8l2 2h4.5A2.5 2.5 0 0 1 17 8.5V13A2.5 2.5 0 0 1 14.5 15.5h-9A2.5 2.5 0 0 1 3 13z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg></div>' +
      '<div class="t">项目根目录下没有项目</div><div class="d">根目录 <span class="mono">' + esc(st.root) + '</span> 下没有符合 Pxxx_YYYYMMDD 命名的项目文件夹。</div></div>';
  } else if (!groups.length) {
    body = '<div class="statebox"><div class="ic"><svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 7l7-4 7 4M5 6.5V16h10V6.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg></div>' +
      '<div class="t">没有匹配的工程</div><div class="d">换个搜索词，或关闭「只看当前项目 / 只看★☆」筛选。</div></div>';
  } else {
    body = '<div class="stream"><div class="stream-inner">' +
      groups.map(g => groupHtml(g, 'recent')).join('') +
      '</div></div>';
  }

  main.innerHTML =
    '<div class="page">' +
      '<div class="toolbar">' +
        '<label class="switch' + (S.recent.only ? ' on' : '') + '" data-act="toggle" data-key="only"><span class="track"></span>只看当前项目</label>' +
        '<span style="width:10px"></span>' +
        kindFilterChips('recent-kind', S.recent.kind, ['全部', 'AE', 'C4D', 'BL', 'PR']) +
        '<label class="switch' + (S.recent.star ? ' on' : '') + '" data-act="toggle" data-key="star"><span class="track"></span>只看 ★/☆</label>' +
        '<span class="spacer"></span>' +
        '<span class="meta">' + (filtered || S.recent.only
          ? (S.recent.only ? '当前项目 · ' : '') + totalFilteredRecent() + ' 个工程'
          : st.stats.totalProjects + ' 个项目 · ' + totalEng + ' 个工程') + '</span>' +
        '<button class="btn sm" data-act="new-project">+ 新建项目</button>' +
      '</div>' +
      '<div class="searchbar">' +
        '<input class="search" id="recent-search" placeholder="搜索工程名、路径或备注" value="' + esc(S.recent.q) + '" data-act="search" data-scope="recent">' +
      '</div>' +
      '<div class="page-body">' +
        body +
        '<div id="insp-slot"></div>' +
      '</div>' +
    '</div>';

  updateInspector();
}

function totalFilteredRecent() {
  return recentFiltered().reduce((s, g) => s + g.items.length, 0);
}

function groupHtml(g, scope) {
  const collapsed = S.recent.collapsed[g.key];
  return '<div class="group-wrap" data-group-key="' + esc(g.key) + '">' +
    '<div class="group-head" data-act="group" data-key="' + esc(g.key) + '">' +
      '<span class="g-t">' + esc(g.title) + '</span>' +
      '<span class="g-d">' + esc(g.date || '') + '</span>' +
      '<span class="spacer"></span>' +
      '<span class="g-n">' + g.items.length + ' 条' + (g.items.length !== g.total ? ' / ' + g.total : '') + '</span>' +
      '<span class="g-a">' + (collapsed ? '▸' : '▾') + '</span>' +
    '</div>' +
    (collapsed ? '' : '<div>' + g.items.map(it => recentRowHtml(it)).join('') + '</div>') +
    '</div>';
}

function recentRowHtml(it) {
  const sel = S.selected && S.selected.scope === 'recent' && S.selected.key === it.key;
  const noteHit = S.recent.q && it.note && it.note.toLowerCase().includes(S.recent.q) &&
    !it.name.toLowerCase().includes(S.recent.q) && !(it.fullPath || '').toLowerCase().includes(S.recent.q);
  const noteHtml = noteHit ? snippet(it.note, S.recent.q) : esc(oneLine(it.note || ''));
  return '<div class="ent' + (sel ? ' sel' : '') + '" data-act="select" data-scope="recent" data-key="' + esc(it.key) + '">' +
    '<div class="e-main">' +
      '<span class="m-col">' + markHtml(it.mark) + '</span>' +
      '<span class="e-name" title="' + esc(it.name) + '">' + esc(it.name) + '</span>' +
      kindHtml(it.kind) +
      '<span class="e-time">' + esc(it.time || '') + '</span>' +
    '</div>' +
    '<div class="e-sub" title="' + esc(it.note || '') + '">' + noteHtml + '</div>' +
    '</div>';
}

function kindFilterChips(group, current, kinds) {
  return '<span class="segctl" data-group="' + group + '">' +
    kinds.map(k => '<button class="seg-btn' + (current === k ? ' on' : '') + '" data-act="kind" data-group="' + group + '" data-val="' + esc(k) + '">' + esc(k) + '</button>').join('') +
    '</span>';
}

function missingRoot() {
  return '<div class="page"><div class="statebox">' +
    '<div class="ic"><svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H8l2 2h4.5A2.5 2.5 0 0 1 17 8.5V13A2.5 2.5 0 0 1 14.5 15.5h-9A2.5 2.5 0 0 1 3 13z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg></div>' +
    '<div class="t">项目根目录不存在</div>' +
    '<div class="d mono">' + esc(S.state.root) + '</div>' +
    '<div class="d">请到「设置」里确认项目总根目录路径是否正确（只读版不修改配置，改 config.json 后重启即可）。</div>' +
    '</div></div>';
}

/* ------------------------------------------------------------------ */
/* 检查器（首屏 + 详情共用）                                          */
/* ------------------------------------------------------------------ */

function inspectorHtml(item, scope) {
  const isOut = item.use !== undefined && item.kind === undefined;
  const projLabel = item.projId ? (item.projId + ' ' + item.projName) : '';
  const parent = parentDir(item.fullPath);

  const projRow = (scope === 'recent')
    ? '<div class="kv"><span class="k">所属项目</span><span class="v"><a class="link" data-act="goto-project" data-path="' + esc(item.projPath || '') + '">' + esc(projLabel) + '</a></span></div>'
    : '';

  const typeRow = isOut
    ? '<div class="kv"><span class="k">用途</span><span class="v">' + esc(item.use || '—') + ' · ' + esc(item.res || '—') + ' · ' + esc(item.date || '') + '</span></div>'
    : '<div class="kv"><span class="k">工程类型</span><span class="v">' + kindHtml(item.kind) + '</span></div>' +
      '<div class="kv"><span class="k">标记</span><span class="v"><span class="marks">' + markPicker(item.mark) + '</span></span></div>';

  return '<div class="resizer" data-act="insp-resize"></div>' +
    '<aside class="inspector" style="width:' + S.inspectorW + 'px">' +
      '<div class="insp-head"><span class="t">检查器</span><span class="spacer"></span>' +
        '<button class="btn ghost sm" data-act="insp-close">×</button></div>' +
      '<div class="insp-body">' +
        projRow +
        '<div class="kv"><span class="k">工程名</span><span class="v mono">' + esc(item.name) + '</span></div>' +
        '<div class="kv"><span class="k">完整路径</span><span class="v mono">' + esc(item.fullPath) +
          '<div class="subbtn"><button class="btn sm ghost" data-act="copy" data-copy="' + esc(item.fullPath) + '">复制路径</button></div></span></div>' +
        '<div class="kv"><span class="k">所在目录</span><span class="v mono">' + esc(parent) +
          '<div class="subbtn"><button class="btn sm ghost" data-act="open-folder" data-path="' + esc(parent) + '">打开所在目录</button></div></span></div>' +
        typeRow +
        '<div class="kv"><span class="k">备注</span><span class="v">' +
          '<div class="note-box" contenteditable="true" data-act="note" data-scope="' + scope + '" data-key="' + esc(item.key) + '">' + noteHtml(item.note || '') + '</div>' +
          '<div class="note-hint">失焦保存 · 本版只读，不写入磁盘</div></span></div>' +
        '<div class="kv"><span class="k">操作</span><span class="v"><span class="acts">' +
          '<button class="btn" data-act="open-file" data-path="' + esc(item.fullPath) + '">打开工程</button>' +
          '<button class="btn" data-act="open-folder" data-path="' + esc(parent) + '">打开所在文件夹</button>' +
        '</span></span></div>' +
      '</div>' +
    '</aside>';
}

function markPicker(cur) {
  const opts = [['main', '★ 主工程'], ['key', '☆ 重点'], ['test', '· 测试']];
  return opts.map(([v, l]) => {
    const m = markInfo(v);
    return '<span class="mk ' + m.cls + (cur === v ? ' cur' : '') + '" data-mark="' + v + '">' + l + '</span>';
  }).join('') +
    '<button class="btn sm ghost' + (cur === '' ? ' on' : '') + '" data-mark="">无</button>';
}

/* ------------------------------------------------------------------ */
/* 全部项目                                                            */
/* ------------------------------------------------------------------ */

function renderAll() {
  const st = S.state;
  const projects = (st.projects || []).filter(p => {
    const q = S.all.q.toLowerCase();
    if (!q) return true;
    return p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || (p.path || '').toLowerCase().includes(q);
  });

  let body = '';
  if (!projects.length) {
    body = '<div class="statebox"><div class="ic"><svg width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10 6v5" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="13.4" r="1" fill="currentColor"/></svg></div>' +
      '<div class="t">没有找到项目</div><div class="d">换个搜索词试试。</div></div>';
  } else if (S.wallMode === 'list') {
    body = '<div class="wall-body"><div class="wall-list">' +
      '<div class="whead"><span class="w-id">编号</span><span class="w-name">项目名称</span><span class="w-cnt">工程数</span><span class="w-mod">最后改动时间</span><span class="w-st">状态</span><span class="w-op">操作</span></div>' +
      projects.map(p => wallRowHtml(p)).join('') +
      '</div></div>';
  } else {
    body = '<div class="wall-body"><div class="wcards">' +
      projects.map(p => wallCardHtml(p)).join('') +
      '</div></div>';
  }

  main.innerHTML =
    '<div class="page">' +
      '<div class="toolbar">' +
        '<input class="search" style="max-width:280px" placeholder="搜索编号 / 项目名 / 路径" value="' + esc(S.all.q) + '" data-act="search" data-scope="all">' +
        '<span class="segctl">' +
          '<button class="seg-btn' + (S.wallMode === 'list' ? ' on' : '') + '" data-act="wall-mode" data-val="list">列表</button>' +
          '<button class="seg-btn' + (S.wallMode === 'cards' ? ' on' : '') + '" data-act="wall-mode" data-val="cards">卡片</button>' +
        '</span>' +
        '<span class="spacer"></span>' +
        '<button class="btn sm ghost" data-act="noop">关联已有项目</button>' +
        '<button class="btn sm" data-act="new-project">新建项目</button>' +
      '</div>' +
      body +
      '<div class="statusbar">' +
        '<span>共 ' + (st.projects || []).length + ' 个项目 · ' + st.stats.totalEng + ' 个工程</span>' +
        '<span class="spacer"></span>' +
        '<span>当前激活</span><span class="mono">' + esc(S.activeId || '—') + '</span>' +
      '</div>' +
    '</div>';
}

function wallRowHtml(p) {
  const active = p.id === S.activeId;
  return '<div class="wrow2' + (active ? ' sel' : '') + '" data-act="open-project" data-path="' + esc(p.path) + '">' +
    '<span class="w-id">' + esc(p.id) + '</span>' +
    '<span class="w-name" title="' + esc(p.name) + '">' + esc(p.name) + '</span>' +
    '<span class="w-cnt">' + p.count + '</span>' +
    '<span class="w-mod">' + esc(p.mtimeLabel || '—') + '</span>' +
    '<span class="w-st">' + (active ? '<span class="tag">当前激活</span>' : '<span class="link" data-act="set-active" data-id="' + esc(p.id) + '">设为激活</span>') + '</span>' +
    '<span class="w-op"><button class="btn sm" data-act="open-project" data-path="' + esc(p.path) + '">进入项目</button></span>' +
    '</div>';
}

function wallCardHtml(p) {
  const active = p.id === S.activeId;
  return '<div class="wcard' + (active ? ' sel' : '') + '" data-act="open-project" data-path="' + esc(p.path) + '">' +
    '<div class="r1"><span class="mono">' + esc(p.id) + '</span><span class="spacer"></span>' +
      (active ? '<span class="tag">当前激活</span>' : '<span class="link" data-act="set-active" data-id="' + esc(p.id) + '">设为激活</span>') + '</div>' +
    '<div class="r2" title="' + esc(p.name) + '">' + esc(p.name) + '</div>' +
    '<div class="r3"><span>工程数</span><span class="v">' + p.count + '</span></div>' +
    '<div class="r4"><span>最后改动</span><span class="v">' + esc(p.mtimeLabel || '—') + '</span></div>' +
    '</div>';
}

/* ------------------------------------------------------------------ */
/* 项目详情                                                            */
/* ------------------------------------------------------------------ */

function renderDetail() {
  const d = S.detail;
  if (!d) { main.innerHTML = statebox('项目不存在', '该目录不存在或已被移除。', true); return; }

  const segs = [
    { v: 'eng', label: '工程', n: d.stats.eng },
    { v: 'out', label: '产出', n: d.stats.outputs },
    { v: 'struct', label: '结构', n: d.stats.dirsOk + '/' + d.stats.dirsTotal }
  ];

  let segFilters = '';
  if (S.detailView === 'eng') {
    segFilters =
      '<span class="label">类型</span>' + kindFilterChips('detail-kind', S.detailFilter.kind, ['全部', 'AE', 'C4D', 'BL', 'PR']) +
      '<span class="label">标记</span><span class="segctl">' +
        ['★', '☆', '测试'].map(m => '<button class="seg-btn' + (S.detailFilter.marks[m] ? ' on' : '') + '" data-act="detail-mark" data-val="' + esc(m) + '">' + esc(m) + '</button>').join('') +
      '</span>';
  } else if (S.detailView === 'out') {
    segFilters = '<span class="label">用途</span>' + kindFilterChips('detail-use', S.detailFilter.use, ['全部', 'AE 小样', '交付同事', '草稿', '审片', '最终交付', '封面截图', '成片']);
  }

  main.innerHTML =
    '<div class="page" id="detail-page">' +
      '<div class="phead">' +
        '<div class="l1"><span class="pname">' + esc(d.name || d.fullName) + '</span><span class="pid">' + esc(d.id || '') + '</span>' +
          (d.id === S.activeId ? '<span class="tag">当前激活</span>' : '') + '<span class="spacer"></span></div>' +
        '<div class="l2"><span>根目录</span><span class="root">' + esc(d.path) + '</span>' +
          '<span class="link" data-act="copy" data-target="detail-path">复制</span><span class="spacer"></span></div>' +
        '<div style="display:none" id="detail-path">' + esc(d.path) + '</div>' +
      '</div>' +
      '<div class="segbar">' +
        '<span class="segctl">' + segs.map(s => '<button class="seg-btn' + (S.detailView === s.v ? ' on' : '') + '" data-act="detail-view" data-val="' + s.v + '">' + esc(s.label) + '<span style="opacity:.6;margin-left:4px">' + s.n + '</span></button>').join('') + '</span>' +
        segFilters +
        '<span class="spacer"></span>' +
        '<span class="stat">工程 ' + d.stats.eng + ' · 产出 ' + d.stats.outputs + '</span>' +
      '</div>' +
      '<div class="searchbar">' +
        '<input class="search" placeholder="搜索工程名、路径或备注" value="' + esc(S.detailFilter.q) + '" data-act="search" data-scope="detail">' +
        '<button class="btn sm ghost" data-act="rescan-detail">重新扫描</button>' +
      '</div>' +
      '<div class="page-body">' +
        '<div class="col-l" id="detail-col">' + detailViewHtml() + '</div>' +
        '<div id="insp-slot"></div>' +
      '</div>' +
    '</div>';

  applyColWidths();
  updateInspector();
}

function detailViewHtml() {
  const d = S.detail;
  if (S.detailView === 'eng') return engViewHtml(d);
  if (S.detailView === 'out') return outViewHtml(d);
  return structViewHtml(d);
}

function detailEngFiltered() {
  const d = S.detail;
  const wanted = Object.keys(S.detailFilter.marks).filter(k => S.detailFilter.marks[k]);
  return (d.eng || []).filter(e => {
    const q = S.detailFilter.q.toLowerCase();
    const inName = !q || e.name.toLowerCase().includes(q);
    const inPath = !q || (e.fullPath || '').toLowerCase().includes(q);
    const inNote = !q || (e.note || '').toLowerCase().includes(q);
    const okKind = S.detailFilter.kind === '全部' || e.kind === S.detailFilter.kind;
    const okMark = !wanted.length || wanted.some(k =>
      (k === '★' && e.mark === 'main') || (k === '☆' && e.mark === 'key') || (k === '测试' && e.mark === 'test'));
    return (inName || inPath || inNote) && okKind && okMark;
  });
}

function engViewHtml(d) {
  const rows = detailEngFiltered();
  if (!rows.length) return '<div class="statebox"><div class="t">没有匹配的工程</div><div class="d">换个搜索词或清除筛选。</div></div>';
  return '<div class="col-l-inner">' +
    '<div class="thead">' +
      '<span class="th-mark">标记</span><span class="th-name">工程名</span><span class="th-kind"></span>' +
      '<span class="th-mod has-resizer">最近修改<span class="col-resizer" data-col="mod"></span></span>' +
    '</div>' +
    rows.map(e => engRowHtml(e)).join('') +
    '</div>';
}

function engRowHtml(e) {
  const sel = S.selected && S.selected.scope === 'detail' && S.selected.key === e.key;
  const noteHit = S.detailFilter.q && e.note && e.note.toLowerCase().includes(S.detailFilter.q) &&
    !e.name.toLowerCase().includes(S.detailFilter.q) && !(e.fullPath || '').toLowerCase().includes(S.detailFilter.q);
  return '<div class="lrow' + (sel ? ' sel' : '') + '" data-act="select" data-scope="detail" data-key="' + esc(e.key) + '">' +
    '<div class="r1">' +
      '<span class="c-mark">' + markHtml(e.mark) + '</span>' +
      '<span class="c-name" title="' + esc(e.name) + '">' + esc(e.name) + '</span>' +
      '<span class="c-kind">' + kindHtml(e.kind) + '</span>' +
      '<span class="c-mod">' + esc(e.modified || '') + '</span>' +
    '</div>' +
    '<div class="r2" title="' + esc(e.note || '') + '">' + (noteHit ? snippet(e.note, S.detailFilter.q) : esc(oneLine(e.note || ''))) + '</div>' +
    '</div>';
}

function detailOutFiltered() {
  const d = S.detail;
  return (d.outputs || []).filter(o => {
    const q = S.detailFilter.q.toLowerCase();
    const inName = !q || o.name.toLowerCase().includes(q);
    const inPath = !q || (o.fullPath || '').toLowerCase().includes(q);
    const okUse = S.detailFilter.use === '全部' || o.use === S.detailFilter.use;
    return (inName || inPath) && okUse;
  });
}

function outViewHtml(d) {
  const rows = detailOutFiltered();
  if (!rows.length) return '<div class="statebox"><div class="t">没有匹配的产出</div><div class="d">换个搜索词或清除用途筛选。</div></div>';
  return '<div class="col-l-inner">' +
    '<div class="thead thead-out">' +
      '<span class="th-o-name">文件名</span>' +
      '<span class="th-o-use has-resizer">用途<span class="col-resizer" data-col="use"></span></span>' +
      '<span class="th-o-date has-resizer">日期<span class="col-resizer" data-col="date"></span></span>' +
      '<span class="th-o-res">分辨率</span>' +
    '</div>' +
    rows.map(o => outRowHtml(o)).join('') +
    '</div>';
}

function outRowHtml(o) {
  const sel = S.selected && S.selected.scope === 'detail' && S.selected.key === o.key;
  return '<div class="orow' + (sel ? ' sel' : '') + '" data-act="select" data-scope="detail" data-key="' + esc(o.key) + '">' +
    '<div class="r1">' +
      '<span class="o-name" title="' + esc(o.name) + '">' + esc(o.name) + '</span>' +
      '<span class="o-use" title="' + esc(o.use) + '">' + esc(o.use) + '</span>' +
      '<span class="o-date">' + esc(o.date || '') + '</span>' +
      '<span class="o-res">' + esc(o.res || '—') + '</span>' +
    '</div>' +
    '<div class="r2"></div>' +
    '</div>';
}

function structViewHtml(d) {
  const rows = d.structure || [];
  const filtered = rows.filter(s => {
    const q = S.detailFilter.q.toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || (s.path || '').toLowerCase().includes(q);
  });
  const missing = rows.filter(s => s.status === 'missing');
  const totalSize = rows.reduce((s, r) => s + (r.size || 0), 0);

  if (!filtered.length) return '<div class="statebox"><div class="t">没有匹配的目录</div><div class="d">换个搜索词试试。</div></div>';

  let sumHtml = '<div class="struct-sum">' +
    '<span>' + rows.length + ' 个标准目录</span><span class="dot">·</span>' +
    '<span>' + (rows.filter(s => s.status === 'ok').length) + ' 个已有</span><span class="dot">·</span>' +
    '<span>占用 ' + fmtSizeText(totalSize) + '</span>';
  if (missing.length) sumHtml += '<span class="dot">·</span><span class="miss">缺 ' + missing.map(m => m.name).join('、') + '</span>';
  sumHtml += '<span class="spacer"></span><button class="btn sm ghost" data-act="rescan-struct">重新扫描</button></div>';

  return '<div class="col-l-inner">' +
    sumHtml +
    '<div class="struct-note">目录清单来自规则模板（设置 → 命名规则），出厂默认 01_RAW ~ 08_DOC</div>' +
    '<div class="srow head">' +
      '<span class="s-name">标准目录</span><span class="s-cnt">文件数</span><span class="s-size">占用</span><span class="s-st">状态</span><span class="s-op">操作</span>' +
    '</div>' +
    filtered.map(s => structRowHtml(s)).join('') +
    '</div>';
}

function fmtSizeText(bytes) {
  if (bytes == null || isNaN(bytes)) return '—';
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes, i = -1;
  do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
  return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i];
}

function structRowHtml(s) {
  const isMiss = s.status === 'missing';
  let st = '<span class="st-miss">缺失</span>';
  if (s.status === 'ok') st = '正常';
  else if (s.status === 'empty') st = '<span class="st-empty">空</span>';

  return '<div class="srow' + (isMiss ? ' miss' : '') + '" data-act="' + (isMiss ? 'noop' : 'open-folder') + '" data-path="' + esc(s.path) + '">' +
    '<span class="s-name"><span class="dir">' + esc(s.name) + '</span></span>' +
    '<span class="s-cnt">' + (isMiss ? '—' : s.count) + '</span>' +
    '<span class="s-size">' + (isMiss ? '—' : s.sizeLabel) + '</span>' +
    '<span class="s-st" title="' + (s.status === 'ok' ? '目录存在且有文件' : s.status === 'empty' ? '目录存在但没有文件' : '规则模板要求有该目录，但项目里不存在') + '">' + st + '</span>' +
    '<span class="s-op">' + (isMiss ? '<button class="btn sm ghost" data-act="create-dir" data-name="' + esc(s.name) + '">创建</button>' : '<button class="btn sm ghost" data-act="open-folder" data-path="' + esc(s.path) + '">打开</button>') + '</span>' +
    '</div>';
}

/* ------------------------------------------------------------------ */
/* 设置                                                                */
/* ------------------------------------------------------------------ */

function renderSettings() {
  const st = S.state;
  const ap = activeProject();
  const plugins = st.plugins || [];

  const projOptions = (st.projects || []).map(p =>
    '<option value="' + esc(p.id) + '"' + (p.id === S.activeId ? ' selected' : '') + '>' + esc(p.id + ' ' + p.name) + '</option>').join('');

  main.innerHTML =
    '<div class="page">' +
      '<div class="settings-body"><div class="settings-inner">' +

        '<div class="set-sec">' +
          '<div class="h"><span class="t">全局路径</span><span class="spacer"></span></div>' +
          '<div class="formrow"><span class="label">项目总根目录</span>' +
            '<input class="input mono" value="' + esc(st.config.projectsRoot) + '" readonly>' +
            '<button class="btn sm ghost" data-act="browse-root">浏览…</button></div>' +
          '<div class="formrow"><span class="label">默认制作人署名</span>' +
            '<input class="input" value="' + esc(st.config.defaultAuthor || '') + '" readonly></div>' +
          '<div class="formrow"><span class="label">当前激活项目</span>' +
            '<select class="input" style="width:300px" data-act="set-active-select">' + projOptions + '</select>' +
            '<span class="spacer"></span>' +
            '<button class="btn sm" data-act="goto-all">从全部项目选择…</button></div>' +
          '<div class="formrow"><span class="label"></span>' +
            '<span style="font-size:11px;color:var(--ink-3)">只读版：以上设置仅展示，修改需直接编辑 config.json。</span></div>' +
        '</div>' +

        '<div class="set-sec">' +
          '<div class="h"><span class="t">插件状态</span><span class="spacer"></span>' +
            '<button class="btn sm ghost" data-act="rescan">刷新检测</button></div>' +
          '<div class="prow head"><span class="p-sw">软件</span><span class="p-st">状态</span><span class="p-ver">版本</span><span class="p-op">操作</span></div>' +
          plugins.map(pl =>
            '<div class="prow">' +
              '<span class="p-sw">' + esc(pl.app) + '</span>' +
              '<span class="p-st">' + (pl.installed ? '<span class="ok">已安装</span>' : '<span class="no">未安装</span>') + '</span>' +
              '<span class="p-ver">' + esc(pl.ver || '—') + '</span>' +
              '<span class="p-op"><button class="btn sm ghost" data-act="noop">' + (pl.installed ? '更新' : '安装') + '</button></span>' +
            '</div>').join('') +
        '</div>' +

        '<div class="set-sec">' +
          '<div class="h"><span class="t">规则模板</span><span class="spacer"></span></div>' +
          '<div class="formrow"><span class="label">当前方案</span>' +
            '<span class="value">rules.json</span>' +
            '<span style="font-size:11px;color:var(--ink-3)">' + esc(st.rulesSchemeName || '') + '</span>' +
            '<span class="spacer"></span>' +
            '<button class="btn sm ghost" data-act="reveal-config">打开配置目录</button></div>' +
        '</div>' +

      '</div></div>' +
    '</div>';
}

/* ------------------------------------------------------------------ */
/* 新建项目弹层                                                        */
/* ------------------------------------------------------------------ */

function openModal() {
  S.modalOpen = true;
  const root = S.state ? S.state.config.projectsRoot : 'D:\\Project\\2026';
  const overlay = $('#modal-overlay');
  overlay.innerHTML =
    '<div class="modal">' +
      '<div class="mhead"><span class="t">新建项目</span><span class="spacer"></span>' +
        '<button class="btn ghost sm" data-act="modal-close">×</button></div>' +
      '<div class="mbody">' +
        '<div class="mrow"><span class="label">项目编号</span><input class="input mono" style="width:160px" id="modal-id" value="P046"></div>' +
        '<div class="mrow"><span class="label">项目名</span><input class="input" style="width:380px" id="modal-name" placeholder="例如 反重力_宣传片"></div>' +
        '<div class="mrow"><span class="label">根目录</span>' +
          '<span class="input mono" style="width:300px;display:inline-flex;align-items:center;overflow:hidden" id="modal-path"></span>' +
          '<span class="link" data-act="modal-browse" style="color:var(--ink-2);border-bottom:1px solid var(--line-2);cursor:pointer">更改</span></div>' +
        '<div class="mrow" style="height:16px"><span class="label"></span><span class="hint">只读 · 创建位置 = 项目根目录 + 编号_项目名</span></div>' +
        '<div class="mrow" style="height:18px"><span class="label">目录树预览</span><span class="hint">只读 · 来自规则模板</span></div>' +
        '<div class="tree" id="modal-tree"></div>' +
      '</div>' +
      '<div class="mfoot"><span class="link" data-act="noop" style="color:var(--ink-2);border-bottom:1px solid var(--line-2);cursor:pointer">改为关联已有目录…</span>' +
        '<span class="spacer"></span>' +
        '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn pri" data-act="modal-create">创建</button></div>' +
    '</div>';
  overlay.hidden = false;

  const tree = buildTreePreview();
  $('#modal-tree').textContent = tree;
  updateModalPath();
  $('#modal-id').addEventListener('input', updateModalPath);
  $('#modal-name').addEventListener('input', updateModalPath);

  function updateModalPath() {
    const idv = ($('#modal-id').value || '').trim() || 'P046';
    const nm = ($('#modal-name').value || '').trim() || '项目名';
    $('#modal-path').textContent = root.replace(/[\\/]+$/, '') + '\\' + idv + '_' + nm;
    $('#modal-path').title = root.replace(/[\\/]+$/, '') + '\\' + idv + '_' + nm;
  }
}

function buildTreePreview() {
  const rules = S.state ? S.state : null;
  const tops = ['00_测试草稿', '01_RAW原始素材', '02_PRO剪辑工程', '03_AE合成工程', '04_CG三维工程', '05_AI生成内容', '06_EXPORT输出成片', '07_ASSET包装资产', '08_DOC资料文档'];
  let name = (($('#modal-name') && $('#modal-name').value) || '项目名').trim() || '项目名';
  let lines = [name + '/'];
  tops.forEach((t, i) => {
    lines.push((i === tops.length - 1 ? '└─ ' : '├─ ') + t + '/');
  });
  return lines.join('\n');
}

function closeModal() {
  S.modalOpen = false;
  $('#modal-overlay').hidden = true;
  $('#modal-overlay').innerHTML = '';
}

/* ------------------------------------------------------------------ */
/* 选中 / 检查器数据                                                   */
/* ------------------------------------------------------------------ */

function selectedItem() {
  if (!S.selected) return null;
  if (S.selected.scope === 'recent' && S.state) {
    for (const g of (S.state.recent || [])) {
      const it = g.items.find(x => x.key === S.selected.key);
      if (it) return it;
    }
    return null;
  }
  if (S.selected.scope === 'detail' && S.detail) {
    const e = (S.detail.eng || []).find(x => x.key === S.selected.key);
    if (e) return e;
    const o = (S.detail.outputs || []).find(x => x.key === S.selected.key);
    if (o) return o;
  }
  return null;
}

function selectItem(scope, key) {
  S.selected = { scope, key };
  // 只更新行高亮与检查器，不重建列表（避免打断双击）
  $$('.ent.sel, .lrow.sel, .orow.sel', main).forEach(r => r.classList.remove('sel'));
  $$('[data-act="select"][data-scope="' + scope + '"]', main).forEach(r => {
    if (r.getAttribute('data-key') === key) r.classList.add('sel');
  });
  updateInspector();
}

function clearSelection() {
  S.selected = null;
  $$('.ent.sel, .lrow.sel, .orow.sel', main).forEach(r => r.classList.remove('sel'));
  updateInspector();
}

function updateInspector() {
  const slot = $('#insp-slot', main);
  if (!slot) return;
  const it = selectedItem();
  if (it) {
    const scope = (S.page === 'recent') ? 'recent' : 'detail';
    slot.innerHTML = inspectorHtml(it, scope);
    bindInspectorResize();
  } else {
    slot.innerHTML = '';
  }
}

/* ------------------------------------------------------------------ */
/* 事件委托                                                            */
/* ------------------------------------------------------------------ */

document.addEventListener('click', (e) => {
  const t = e.target;

  // 弹层背景点击关闭
  if (t.id === 'modal-overlay') { closeModal(); return; }

  const el = t.closest('[data-act]');
  if (!el) {
    // 点列表空白收起检查器
    if (t.closest('.stream, .col-l') && !t.closest('.inspector') && S.selected) {
      clearSelection();
    }
    return;
  }

  const act = el.getAttribute('data-act');

  if (act === 'select') {
    const scope = el.getAttribute('data-scope');
    const key = el.getAttribute('data-key');
    if (S.selected && S.selected.scope === scope && S.selected.key === key) return;
    selectItem(scope, key);
    return;
  }

  if (act === 'open-file') {
    const p = el.getAttribute('data-path');
    if (p) window.api.openFile(p).then(r => { if (!r.ok) toast('打开失败：' + r.error, true); });
    return;
  }
  if (act === 'open-folder') {
    const p = el.getAttribute('data-path');
    if (p) window.api.openFolder(p).then(r => { if (!r.ok) toast('打开失败：' + r.error, true); });
    return;
  }
  if (act === 'copy') {
    const direct = el.getAttribute('data-copy');
    const target = el.getAttribute('data-target');
    let text = direct != null ? direct : (el.textContent || '');
    if (direct == null && target) text = $('#' + target) ? $('#' + target).textContent : '';
    window.api.writeClipboard(text);
    toast('已复制');
    return;
  }
  if (act === 'insp-close') { clearSelection(); return; }
  if (act === 'goto-project') {
    const p = el.getAttribute('data-path');
    if (p) loadDetail(p);
    return;
  }
  if (act === 'open-project') {
    const p = el.getAttribute('data-path');
    if (p) loadDetail(p);
    return;
  }
  if (act === 'set-active') {
    const id = el.getAttribute('data-id');
    if (id) { S.activeId = id; render(); }
    return;
  }
  if (act === 'goto-all') { S.page = 'all'; render(); return; }

  if (act === 'toggle') {
    const key = el.getAttribute('data-key');
    if (key === 'only') { S.recent.only = !S.recent.only; }
    else if (key === 'star') { S.recent.star = !S.recent.star; }
    render();
    return;
  }
  if (act === 'kind') {
    const group = el.getAttribute('data-group');
    const val = el.getAttribute('data-val');
    if (group === 'recent-kind') S.recent.kind = val;
    else if (group === 'detail-kind') S.detailFilter.kind = val;
    else if (group === 'detail-use') S.detailFilter.use = val;
    render();
    return;
  }
  if (act === 'detail-mark') {
    const val = el.getAttribute('data-val');
    S.detailFilter.marks[val] = !S.detailFilter.marks[val];
    render();
    return;
  }
  if (act === 'detail-view') {
    S.detailView = el.getAttribute('data-val');
    S.selected = null;
    render();
    return;
  }
  if (act === 'wall-mode') {
    S.wallMode = el.getAttribute('data-val');
    render();
    return;
  }
  if (act === 'group') {
    const key = el.getAttribute('data-key');
    S.recent.collapsed[key] = !S.recent.collapsed[key];
    render();
    return;
  }
  if (act === 'new-project') { openModal(); return; }
  if (act === 'modal-close') { closeModal(); return; }
  if (act === 'modal-browse') { toast('只读版：目录选择未实现'); return; }
  if (act === 'modal-create') { toast('只读版：新建项目未实现'); closeModal(); return; }
  if (act === 'browse-root') { toast('只读版：路径修改未实现'); return; }
  if (act === 'reveal-config') { window.api.revealConfig(); return; }
  if (act === 'rescan') { toast('正在重新扫描…'); loadState().then(() => toast('已刷新')); return; }
  if (act === 'rescan-detail') { toast('正在重新扫描…'); loadDetail(S.detailPath).then(() => toast('已刷新')); return; }
  if (act === 'rescan-struct') {
    toast('只读版：重新扫描目录结构');
    return;
  }
  if (act === 'create-dir') {
    const name = el.getAttribute('data-name');
    toast('只读版：创建目录「' + name + '」未实现');
    return;
  }
  if (act === 'noop') { toast('只读版：此功能未实现'); return; }
});

/* 搜索输入 */
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.getAttribute('data-act') !== 'search') return;
  const scope = el.getAttribute('data-scope');
  if (scope === 'recent') S.recent.q = el.value.trim();
  else if (scope === 'all') S.all.q = el.value.trim();
  else if (scope === 'detail') S.detailFilter.q = el.value.trim();
  // 输入时重新渲染列表（保留焦点）
  render();
  const again = $('[data-act="search"][data-scope="' + scope + '"]');
  if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
});

/* 下拉选择：当前激活项目切换 */
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.getAttribute && el.getAttribute('data-act') === 'set-active-select') {
    S.activeId = el.value;
    render();
  }
});

/* 双击打开 */
document.addEventListener('dblclick', (e) => {
  const row = e.target.closest('[data-act="select"]');
  if (!row) return;
  const key = row.getAttribute('data-key');
  const it = selectedItem();
  if (it && it.key === key && it.fullPath) {
    window.api.openFile(it.fullPath).then(r => { if (!r.ok) toast('打开失败：' + r.error, true); });
  }
});

/* 键盘导航 */
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.getAttribute('contenteditable') === 'true')) return;
  if (e.key === 'Escape') {
    if (S.modalOpen) { closeModal(); return; }
    if (S.selected) { clearSelection(); return; }
    return;
  }
  const rows = visibleRows();
  if (!rows.length) return;
  let idx = -1;
  for (let i = 0; i < rows.length; i++) {
    if (S.selected && rows[i].getAttribute('data-key') === S.selected.key) { idx = i; break; }
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    const n = rows[Math.min(idx + 1, rows.length - 1)];
    if (n) selectItem(n.getAttribute('data-scope'), n.getAttribute('data-key'));
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    const n = rows[Math.max(idx - 1, 0)];
    if (n) selectItem(n.getAttribute('data-scope'), n.getAttribute('data-key'));
  } else if (e.key === 'Enter') {
    if (idx >= 0) {
      e.preventDefault();
      const it = selectedItem();
      if (it && it.fullPath) window.api.openFile(it.fullPath).then(r => { if (!r.ok) toast('打开失败：' + r.error, true); });
    }
  }
});

function visibleRows() {
  if (S.page === 'recent') return $$('.ent', main);
  if (S.page === 'detail') {
    if (S.detailView === 'eng') return $$('.lrow', main);
    if (S.detailView === 'out') return $$('.orow', main);
  }
  return [];
}

/* 备注失焦：内存更新（只读，不写盘） */
document.addEventListener('blur', (e) => {
  const el = e.target;
  if (el.getAttribute && el.getAttribute('data-act') === 'note') {
    const scope = el.getAttribute('data-scope');
    const key = el.getAttribute('data-key');
    const text = el.innerText;
    if (scope === 'recent' && S.state) {
      for (const g of (S.state.recent || [])) {
        const it = g.items.find(x => x.key === key);
        if (it) { it.note = text; break; }
      }
    } else if (scope === 'detail' && S.detail) {
      const it = (S.detail.eng || []).find(x => x.key === key);
      if (it) it.note = text;
    }
    toast('备注已更新（本版只读，未写入磁盘）');
  }
}, true);

/* 标记切换：内存更新（只读，不写盘） */
document.addEventListener('click', (e) => {
  const el = e.target.closest('.insp .marks [data-mark]');
  if (!el) return;
  const it = selectedItem();
  if (!it || it.use !== undefined) return; // 仅工程项有标记
  const val = el.getAttribute('data-mark') || '';
  it.mark = (it.mark === val) ? '' : val;
  toast('标记已更新（本版只读，未写入磁盘）');
  updateInspector();
});

/* ------------------------------------------------------------------ */
/* 窗口控制                                                            */
/* ------------------------------------------------------------------ */

$('#win-min').addEventListener('click', () => window.api.windowControl('minimize'));
$('#win-max').addEventListener('click', () => window.api.windowControl('maximize'));
$('#win-close').addEventListener('click', () => window.api.windowControl('close'));

$$('#tb-nav .navi').forEach(b => {
  b.addEventListener('click', () => {
    const p = b.getAttribute('data-page');
    S.page = p;
    if (p === 'all') { S.selected = null; }
    if (p === 'settings') { S.selected = null; }
    if (p === 'recent') { S.selected = null; }
    render();
  });
});

$('#tb-current').addEventListener('click', () => { S.page = 'settings'; render(); });

/* ------------------------------------------------------------------ */
/* 检查器拖拽改宽（240 ~ 400）                                         */
/* ------------------------------------------------------------------ */

function bindInspectorResize() {
  const resizer = $('.resizer[data-act="insp-resize"]', main);
  if (!resizer) return;
  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = S.inspectorW;
    const move = (ev) => {
      const w = Math.max(240, Math.min(400, startW + (ev.clientX - startX)));
      S.inspectorW = w;
      const insp = $('.inspector', main);
      if (insp) insp.style.width = w + 'px';
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}

/* ------------------------------------------------------------------ */
/* 表头列宽拖拽                                                        */
/* ------------------------------------------------------------------ */

function applyColWidths() {
  const root = $('#detail-page');
  if (!root) return;
  root.style.setProperty('--w-mod', S.colWidths.mod + 'px');
  root.style.setProperty('--w-use', S.colWidths.use + 'px');
  root.style.setProperty('--w-date', S.colWidths.date + 'px');
  root.style.setProperty('--w-res', S.colWidths.res + 'px');
}

document.addEventListener('mousedown', (e) => {
  const r = e.target.closest('.col-resizer');
  if (!r) return;
  const col = r.getAttribute('data-col');
  const startX = e.clientX;
  const startW = S.colWidths[col] || 90;
  e.preventDefault();
  const move = (ev) => {
    const w = Math.max(48, startW + (ev.clientX - startX));
    S.colWidths[col] = w;
    applyColWidths();
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
});

/* ------------------------------------------------------------------ */
/* 截图自动化钩子                                                      */
/* ------------------------------------------------------------------ */

window.__pst = {
  hasState: () => !!S.state,
  async apply(spec) {
    if (!spec) return;
    if (spec.page) { S.page = spec.page; S.selected = null; }
    if ('wallMode' in spec) S.wallMode = spec.wallMode;
    if ('select' in spec) S.selected = { scope: 'recent', key: spec.select };
    if ('detailPath' in spec) {
      S.page = 'detail';
      const r = await window.api.getProjectDetail(spec.detailPath);
      if (r.ok) S.detail = r.detail;
      S.detailPath = spec.detailPath;
      S.selected = null;
    }
    if ('detailView' in spec) S.detailView = spec.detailView;
    render();
    await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
  }
};

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

loadState();
