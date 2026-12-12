'use strict';

/* 项目规范助手 v3.0 桌面版 — 渲染进程
   原生 HTML/CSS/JS，通过 window.api（contextBridge）访问数据与执行写入。 */

/* =====================================================================
   图标
   ===================================================================== */
const ICONS = {
  search: '<circle cx="9" cy="9" r="5.5"/><path d="M13.2 13.2L17 17"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
  minus: '<path d="M4.5 10h11"/>',
  close: '<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>',
  square: '<rect x="5.5" y="5.5" width="9" height="9" rx="1.5"/>',
  settings: '<path d="M8.6 3.2h2.8l.45 2.15 1.6.92 2.02-.93 1.98 1.98-.93 2.02.92 1.6 2.15.45v2.8l-2.15.45-.92 1.6.93 2.02-1.98 1.98-2.02-.93-1.6.92-.45 2.15H8.6l-.45-2.15-1.6-.92-2.02.93-1.98-1.98.93-2.02-.92-1.6L.41 13.18v-2.8l2.15-.45.92-1.6-.93-2.02L4.53 4.3l2.02.93 1.6-.92z" transform="translate(1.5 0) scale(0.93)" fill="none"/><circle cx="10" cy="10.8" r="2.6"/>',
  sliders: '<path d="M3 6h9M15.5 6H17M3 14h2.5M9 14h8"/><circle cx="13.2" cy="6" r="2.1"/><circle cx="6.7" cy="14" r="2.1"/>',
  grid: '<rect x="3.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="3.25" y="11.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="11.25" width="5.5" height="5.5" rx="1.2"/>',
  list: '<path d="M7.5 5.5h9.5M7.5 10h9.5M7.5 14.5h9.5"/><circle cx="3.7" cy="5.5" r=".9" fill="currentColor" stroke="none"/><circle cx="3.7" cy="10" r=".9" fill="currentColor" stroke="none"/><circle cx="3.7" cy="14.5" r=".9" fill="currentColor" stroke="none"/>',
  history: '<path d="M3.4 10a6.6 6.6 0 1 0 1.96-4.68L3.2 6.6"/><path d="M3.2 3.2v3.4h3.4"/><path d="M10 6.6V10l2.4 1.5"/>',
  folder: '<path d="M3 6.2c0-.9.7-1.7 1.7-1.7h3l1.7 1.8h6c.9 0 1.7.7 1.7 1.7v6.3c0 .9-.8 1.7-1.7 1.7H4.7c-1 0-1.7-.8-1.7-1.7z"/>',
  folderOpen: '<path d="M3 15.2V6c0-.9.7-1.5 1.6-1.5h3.2l1.7 1.8h5.6c.9 0 1.6.7 1.6 1.6v1"/><path d="M3.1 15.4l1.9-5.6c.2-.6.8-1 1.4-1h11c.7 0 1.2.7 1 1.4l-1.6 4.6c-.2.6-.8 1-1.4 1H4.3c-.7 0-1.3-.5-1.2-1.4z"/>',
  external: '<path d="M11.5 4h4.5v4.5M16 4l-6.2 6.2"/><path d="M15 11.5V15a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15V6.5A1.5 1.5 0 0 1 5 5h3.5"/>',
  chevronRight: '<path d="M8 5.5L12.5 10 8 14.5"/>',
  chevronDown: '<path d="M5.5 8l4.5 4.5L14.5 8"/>',
  chevronUp: '<path d="M5.5 12L10 7.5l4.5 4.5"/>',
  copy: '<rect x="7" y="7" width="9.5" height="9.5" rx="2"/><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7"/>',
  star: '<path d="M10 3.2l2.06 4.18 4.61.67-3.34 3.25.79 4.6L10 13.74l-4.12 2.16.79-4.6L3.33 8.05l4.61-.67z"/>',
  flask: '<path d="M8.2 3h3.6M8.8 3v5.2l-4.3 7.1c-.5.9.1 1.9 1.1 1.9h8.8c1 0 1.6-1 1.1-1.9l-4.3-7.1V3"/><path d="M6.2 13h7.6"/>',
  dot: '<circle cx="10" cy="10" r="2.2" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="10" cy="10" r="6.6"/><path d="M10 6.4V10l2.5 1.6"/>',
  refresh: '<path d="M16.4 10a6.4 6.4 0 1 1-1.9-4.6"/><path d="M16.6 3.4v4.2h-4.2"/>',
  download: '<path d="M10 3.5v9M6.4 9.2l3.6 3.6 3.6-3.6"/><path d="M4 15.5h12"/>',
  scan: '<path d="M3.5 7V5A1.5 1.5 0 0 1 5 3.5h2M13 3.5h2A1.5 1.5 0 0 1 16.5 5v2M16.5 13v2a1.5 1.5 0 0 1-1.5 1.5h-2M7 16.5H5A1.5 1.5 0 0 1 3.5 15v-2"/><path d="M3.8 10h12.4"/>',
  file: '<path d="M5.5 3.5h6l3.5 3.5v9a.5.5 0 0 1-.5.5H5.5a.5.5 0 0 1-.5-.5v-12a.5.5 0 0 1 .5-.5z"/><path d="M11.3 3.6v3.6h3.6"/>',
  folderPlain: '<path d="M3.5 6c0-.6.4-1 1-1h3.2l1.6 1.7h6.2c.6 0 1 .4 1 1v7.3c0 .6-.4 1-1 1h-11c-.6 0-1-.4-1-1z"/>',
  check: '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>',
  alert: '<path d="M10 3.8l7 12.2H3z"/><path d="M10 8.4v3"/><circle cx="10" cy="13.8" r=".9" fill="currentColor" stroke="none"/>',
  info: '<circle cx="10" cy="10" r="6.6"/><path d="M10 9v4.4"/><circle cx="10" cy="6.6" r=".9" fill="currentColor" stroke="none"/>',
  brand: '<rect x="3" y="3" width="14" height="14" rx="4"/><path d="M7 13.2V6.8l3 4.2 3-4.2v6.4"/>',
  layout: '<rect x="3.5" y="4" width="13" height="12" rx="1.6"/><path d="M3.5 8h13M10.5 8v8"/>',
  back: '<path d="M12 5.5L7.5 10 12 14.5"/>',
  restore: '<rect x="4.5" y="6.5" width="9" height="9" rx="1.5"/><path d="M6.5 6.5V5A1.5 1.5 0 0 1 8 3.5h6A1.5 1.5 0 0 1 15.5 5v6a1.5 1.5 0 0 1-1.5 1.5h-1.5"/>',
  sort: '<path d="M5.5 4v12M2.8 13.3L5.5 16l2.7-2.7"/><path d="M14.5 16V4M11.8 6.7L14.5 4l2.7 2.7"/>'
};

function icon(name, size) {
  const body = ICONS[name] || ICONS.dot;
  const s = size || 16;
  return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
}

/* =====================================================================
   工具
   ===================================================================== */
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function firstLine(s) { return String(s || '').split('\n')[0].trim(); }
/* 项目文件夹里的日期是 YYYYMMDD，界面统一显示为 YYYY-MM-DD。 */
function fmtDate(s) {
  const v = String(s || '');
  return /^\d{8}$/.test(v) ? v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6, 8) : v;
}

const MARK_LABEL = { main: '主工程', key: '重点', test: '测试' };
const MARK_SHORT = { main: '主', key: '重', test: '测' };
const KIND_TITLE = { AE: 'After Effects', C4D: 'Cinema 4D', BL: 'Blender', PR: 'Premiere Pro' };

function markHtml(mark) {
  if (!mark) return '<span class="mark mark-none"></span>';
  return '<span class="mark mark-' + mark + '">' + MARK_LABEL[mark] + '</span>';
}
/* 行内标记：原型的小方刻度，只放单字（主 / 重 / 测），11px。 */
function rowMarkHtml(mark) {
  if (!mark) return '<span class="mrow mrow-none" aria-hidden="true">–</span>';
  return '<span class="mrow mrow-' + mark + '" title="' + MARK_LABEL[mark] + '">' + MARK_SHORT[mark] + '</span>';
}
function kindTag(k) {
  return '<span class="kind kind-' + k + '" title="' + KIND_TITLE[k] + '">' + k + '</span>';
}
/* design.md 只允许一个主色（Jade）。项目不再使用多色标识，
   项目点 / 头像一律用中性色，星级颜色是唯一的语义色。 */
const PROJECT_COLORS = [
  { solid: '#8A8F98', bg: '#F1F1ED', fg: '#555A63', line: '#E2E2DC' }
];

function projectColor() { return PROJECT_COLORS[0]; }
function projectStyle() {
  return '--pc:var(--jade);--pc-bg:var(--low);--pc-fg:var(--steel);--pc-line:var(--line)';
}
function projectAvatar(projectId, name, cls) {
  const ch = (name || projectId || '?').charAt(0).toUpperCase();
  return '<span class="pavatar project-avatar' + (cls ? ' ' + cls : '') + '" style="' + projectStyle(projectId, name) + '" aria-hidden="true">' + esc(ch) + '</span>';
}
function projectDot(projectId, name) {
  return '<i class="pdot" style="background:' + projectColor(projectId, name).solid + '"></i>';
}
function avatar(name) {
  const ch = (name || '?').charAt(0).toUpperCase();
  return '<span class="pavatar" aria-hidden="true">' + esc(ch) + '</span>';
}
function seg(items, active, cls) {
  return '<div class="segseg' + (cls ? ' ' + cls : '') + '" role="tablist">' + items.map(function (it) {
    return '<button type="button" class="segseg-i' + (it.key === active ? ' is-on' : '') + '" data-key="' + it.key + '">' +
      (it.icon ? icon(it.icon, 15) : '') + '<span>' + it.label + '</span>' +
      (it.n != null ? '<b class="segseg-n">' + it.n + '</b>' : '') + '</button>';
  }).join('') + '</div>';
}
function toggle(label, on, dataKey) {
  return '<button type="button" class="toggle' + (on ? ' is-on' : '') + '" role="switch" aria-checked="' + !!on + '" data-key="' + (dataKey || '') + '">' +
    '<i class="toggle-trk"><i class="toggle-kn"></i></i><span>' + label + '</span></button>';
}
function searchBox(id, placeholder) {
  return '<div class="searchbox">' + icon('search', 16) + '<input id="' + id + '" type="search" placeholder="' + placeholder + '" autocomplete="off" spellcheck="false"></div>';
}
function btn(label, opts) {
  opts = opts || {};
  return '<button type="button" class="btn' + (opts.cls ? ' ' + opts.cls : '') + '"' +
    (opts.dataKey ? ' data-key="' + opts.dataKey + '"' : '') +
    (opts.dataAct ? ' data-act="' + opts.dataAct + '"' : '') +
    (opts.dataDeployId ? ' data-deploy-id="' + esc(opts.dataDeployId) + '"' : '') +
    (opts.title ? ' title="' + esc(opts.title) + '"' : '') +
    (opts.disabled ? ' disabled' : '') + '>' +
    (opts.icon ? icon(opts.icon, 15) : '') + (label ? '<span>' + label + '</span>' : '') + '</button>';
}

/* =====================================================================
   状态
   ===================================================================== */
const S = {
  state: null,
  page: 'recent',          // recent | all | settings | detail | onboarding
  wallMode: 'list',
  wallGroup: 'none',       // none（默认平铺）| month（按月份分组）
  wallCollapsed: [],       // 按月份分组时折叠的月份 key（默认展开，存配置）
  detailPath: null,
  detail: null,
  detailView: 'proj',      // proj | out | struct
  detailKind: 'all',       // 详情工程筛选：all | AE | C4D | BL | PR
  detailOutCat: 'all',     // 详情产出筛选：all | DRAFT | REVIEW | FINAL | POSTER
  selected: null,          // 选中的工程 fullPath（最近改动）
  detailSelected: null,
  recentKind: 'all',       // all | AE | C4D | BL | PR
  onlyActive: false,
  recentQuery: '',
  detailQuery: '',
  wallQuery: '',
  inspWidth: 380,
  inspDragging: false,
  renaming: null,          // 正在改名的工程 key
  renameDraft: '',
  renamePreview: null,
  renameToken: 0,
  settingsSection: 'root', // root | defaults | plugins | rules | about
  settingsReturnPage: 'recent', // 设置页返回按钮回到进入前的页面
  settingsDemoConfirm: false,
  defaultsDraft: null,     // { defaultAuthor, defaultResolution }
  onboarding: {
    active: false,
    step: 1,
    returnTo: 'recent',
    demoConfirm: false,
    demoBusy: false,
    error: '',
    scanned: false
  },
  pluginBusy: false,
  pluginProgress: null,
  pluginResults: null,
  update: null            // { status, currentVersion, latestVersion, lastCheckedLabel, ... }
};

let toastTimer = null;
function toast(msg, isErr) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' toast-err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.remove(); }, 4000);
}

/* =====================================================================
   主渲染入口
   ===================================================================== */
const main = document.getElementById('main');

function render() {
  const appEl = document.getElementById('app');
  if (appEl) appEl.classList.toggle('is-onboarding', !!S.onboarding.active);
  // 引导是覆盖在主界面之上的全窗口遮罩：主界面照常渲染，但进入 inert，不可操作。
  main.inert = !!S.onboarding.active;
  renderNav();
  renderSidebar();
  if (S.page === 'recent') renderRecent();
  else if (S.page === 'all') renderWall();
  else if (S.page === 'settings') renderSettings();
  else if (S.page === 'detail') renderDetail();
  renderOnboarding();
}

function renderNav() {
  const navs = document.querySelectorAll('#tb-nav .navi');
  navs.forEach(n => {
    const p = n.dataset.page;
    const cur = S.page === 'detail' && p === 'detail' ? 'detail' : S.page;
    n.classList.toggle('is-cur', p === cur);
  });
  // 设置入口在侧栏底部，不参与上面三项的选中逻辑。
  const setBtn = document.getElementById('side-settings');
  if (setBtn) setBtn.classList.toggle('is-cur', S.page === 'settings');
}

function renderSidebar() {
  const pathEl = document.getElementById('side-root-path');
  const stateEl = document.getElementById('side-root-state');
  if (!pathEl || !stateEl || !S.state) return;
  const root = S.state.root || '';
  pathEl.textContent = root || '未配置';
  pathEl.title = root || '';
  stateEl.textContent = S.state.rootExists ? '目录可访问' : (root ? '目录不存在' : '尚未选择');
  stateEl.classList.toggle('is-bad', !S.state.rootExists);
}

/* =====================================================================
   最近改动
   ===================================================================== */
function filteredRecent() {
  const items = [];
  S.state.recent.forEach(g => g.items.forEach(it => items.push(it)));
  return items.filter(it => {
    if (S.recentKind !== 'all' && it.kind !== S.recentKind) return false;
    if (S.onlyActive && S.state.activeProject && it.projId !== S.state.activeProject.id) return false;
    if (S.recentQuery) {
      const q = S.recentQuery.toLowerCase();
      const hay = (it.name + ' ' + it.relPath + ' ' + it.note + ' ' + it.projName + ' ' + it.projClient).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function groupedRecent(items) {
  const order = ['today', 'yesterday', 'week', 'older'];
  const map = {};
  order.forEach(k => map[k] = { key: k, title: { today: '今天', yesterday: '昨天', week: '本周', older: '更早' }[k], items: [] });
  items.forEach(it => {
    const gk = groupKeyOf(it.mtime);
    map[gk].items.push(it);
  });
  return order.filter(k => map[k].items.length > 0).map(k => map[k]);
}

function groupKeyOf(mtime) {
  const now = Date.now();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const y = today.getTime() - 86400000;
  const monday = new Date(today);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  if (mtime >= today.getTime()) return 'today';
  if (mtime >= y) return 'yesterday';
  if (mtime >= monday.getTime()) return 'week';
  return 'older';
}

function engRowHtml(it, opts) {
  opts = opts || {};
  const projName = it.projName || it.projClient || it.projId;
  const detail = !!opts.detail;
  const note = it.note ? firstLine(it.note) : '';
  const fullTime = it.modified || '';
  // 表格行：标记 | 工程名 + 备注 | 项目 / 类型 / 目录 / 时间 / 大小。
  // 每一列都左对齐，列宽固定；时间、大小、编号使用等宽 tabular 数字。
  const cls = ['row', 'erow', detail ? 'erow-detail trow-proj' : 'erow-recent'];
  return '<div class="' + cls.join(' ') + (opts.selected ? ' is-sel' : '') + '" data-key="' + esc(it.key) +
      '" data-mark="' + (it.mark || '') + '" data-kind="' + esc(it.kind || '') + '">' +
    '<div class="erow-mark c-mark">' + rowMarkHtml(it.mark) + '</div>' +
    '<div class="erow-main c-name">' +
      '<div class="row-name" title="' + esc(it.name) + '">' + esc(it.name) + '</div>' +
      '<div class="row-note' + (note ? '' : ' is-empty') + '" title="' + esc(note || '无备注') + '">' + esc(note || '无备注') + '</div>' +
    '</div>' +
    (detail
      ? '<div class="c-dir mono" title="' + esc(topDirOf(it.relPath)) + '">' + esc(topDirOf(it.relPath)) + '</div>' +
        '<div class="c-time" title="' + esc(fullTime) + '">' + esc(it.time || '') + '</div>' +
        '<div class="c-size mono">' + esc(it.sizeLabel || '') + '</div>' +
        '<div class="c-kind">' + kindTag(it.kind) + '</div>'
      : '<div class="c-proj">' +
          '<button type="button" class="plink" data-proj="' + esc(it.projPath) + '" title="进入项目详情 · ' + esc(projName) + '">' +
            projectAvatar(it.projId, projName) +
            '<span class="plink-name">' + esc(projName) + '</span><span class="plink-chev" aria-hidden="true">›</span></button>' +
        '</div>' +
        '<div class="c-kind">' + kindTag(it.kind) + '</div>' +
        '<div class="c-time mono" title="' + esc(fullTime) + '">' + esc(it.time || '') + '</div>') +
  '</div>';
}

/* 分组标题留在纸色背景上：标题 + 数量 +（按月份时）折叠箭头。
   最近改动 / 项目详情不传 opts，保持纯标题。 */
function groupHeadHtml(title, count, sub, unit, key, opts) {
  opts = opts || {};
  const foldable = !!opts.foldable;
  const collapsed = !!opts.collapsed;
  const cls = 'gh gh-' + esc(key || 'older') + (foldable ? ' gh-fold' : '') + (collapsed ? ' is-collapsed' : '');
  const attrs = foldable
    ? ' data-fold-month="' + esc(opts.foldKey || '') + '" role="button" tabindex="0" aria-expanded="' + (collapsed ? 'false' : 'true') + '" title="' + (collapsed ? '展开' : '折叠') + '该月份"'
    : '';
  return '<div class="' + cls + '"' + attrs + '>' +
    '<div class="gh-row">' +
      '<span class="gh-t">' + esc(title) + '</span>' +
      (sub ? '<span class="gh-d">' + esc(sub) + '</span>' : '') +
      '<span class="gh-sp"></span>' +
      '<span class="gh-n">' + count + ' ' + (unit || '条') + '</span>' +
      (foldable ? '<span class="gh-arrow" aria-hidden="true">' + (collapsed ? '▸' : '▾') + '</span>' : '') +
    '</div>' +
    '<div class="gh-line" aria-hidden="true"></div>' +
  '</div>';
}

function renderRecent() {
  const st = S.state;
  const all = filteredRecent();
  const groups = groupedRecent(all);

  let body = '';
  if (!st.rootExists) {
    body = emptyState('项目根目录不存在', '当前项目根目录「' + esc(st.root || '未配置') + '」不存在或无法访问。请到「设置 → 项目根目录」重新选择，然后重新扫描。', 'folder');
  } else if (groups.length === 0) {
    body = emptyState('没有匹配的工程', '当前筛选条件下没有工程文件。可以清空搜索或切换「只看当前项目」。', 'search');
  } else {
    body = '<div class="stream">' + groups.map(g => {
      return '<section class="grp">' +
        groupHeadHtml(g.title, g.items.length, null, '条', g.key) +
        '<div class="grp-body">' + g.items.map(it => engRowHtml(it, { selected: S.selected === it.key })).join('') + '</div>' +
      '</section>';
    }).join('') +
    '<div class="stream-end">' + icon('info', 14) + ' 单击选中 · 双击打开 · ↑↓ 切换 · 回车打开 · Esc 收起</div>' +
    '</div>';
  }

  const c = S.state.stats;
  // 最近改动不设页内标题：统计、重新扫描与搜索 / 筛选全部并入同一条 48px 工具栏。
  const toolbar = '<div class="toolbar toolbar-recent">' +
    '<div class="ph-stats rstats">' +
      '<span class="phstat"><b>' + all.length + '</b>改动</span>' +
      '<span class="phstat"><i class="dot dot-main"></i><b>' + c.totalMain + '</b>主工程</span>' +
      '<span class="phstat"><i class="dot dot-key"></i><b>' + c.totalKey + '</b>重点</span>' +
      '<span class="phstat"><i class="dot dot-test"></i><b>' + c.totalTest + '</b>测试</span>' +
    '</div>' +
    '<button type="button" class="btn btn-ghost btn-sm" data-act="rescan">' + icon('refresh', 15) + '<span>重新扫描</span></button>' +
    '<span class="tb-sp"></span>' +
    searchBox('recent-search', '搜索工程名、路径或备注') +
    '<div class="filters">' +
      seg([
        { key: 'all', label: '全部' }, { key: 'AE', label: 'AE' }, { key: 'C4D', label: 'C4D' }, { key: 'BL', label: 'BL' }, { key: 'PR', label: 'PR' }
      ], S.recentKind) +
      toggle('只看当前项目', S.onlyActive, 'only-active') +
    '</div>' +
  '</div>';

  const insp = S.selected ? inspectorHtml(findRecentByKey(S.selected)) : '';
  const html = '<div class="page page-recent' + (insp ? ' has-insp' : '') + '">' +
    '<div class="content">' + toolbar + '<div class="scrollarea">' + body + '</div></div>' +
    (insp ? inspSplitHtml() : '') + insp +
  '</div>';
  main.innerHTML = html;

  const si = document.getElementById('recent-search');
  if (si) { si.value = S.recentQuery; si.addEventListener('input', e => { S.recentQuery = e.target.value; renderRecent(); si.focus(); }); }
}

function groupHint(key) {
  if (key === 'today') return '今天修改的工程';
  if (key === 'yesterday') return '昨天修改的工程';
  if (key === 'week') return '本周一以来';
  return '更早的工程';
}

function inspSplitHtml() {
  return '<div class="insp-split" id="insp-split" role="separator" aria-orientation="vertical" title="拖动调整检查器宽度，双击恢复默认"></div>';
}

function findRecentByKey(key) {
  if (!S.state) return null;
  for (const g of S.state.recent) for (const it of g.items) if (it.key === key) return it;
  return null;
}

/* =====================================================================
   写入：备注 / 标记 / 改名
   ===================================================================== */
function inspectorItem() {
  if (S.page === 'recent' && S.selected) return findRecentByKey(S.selected);
  if (S.page === 'detail' && S.detailSelected && S.detail) {
    return S.detail.eng.find(x => x.key === S.detailSelected) || null;
  }
  return null;
}

let noteSaveChain = Promise.resolve();
function flushNoteSave() { return noteSaveChain; }

function setNoteStatus(text, isErr) {
  const el = document.getElementById('note-status');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-err', !!isErr);
  el.classList.toggle('is-ok', !isErr && text === '已保存');
}

function syncItemNote(key, note) {
  if (!S.state) return;
  for (const g of S.state.recent) {
    for (const it of g.items) if (it.key === key) it.note = note;
  }
  if (S.detail) {
    for (const e of S.detail.eng) if (e.key === key) e.note = note;
  }
}

function syncItemMark(key, mark) {
  if (!S.state) return;
  for (const g of S.state.recent) {
    for (const it of g.items) if (it.key === key) it.mark = mark;
  }
  if (S.detail) {
    for (const e of S.detail.eng) if (e.key === key) e.mark = mark;
  }
}

function updateRowNoteDom(key, note) {
  const row = main.querySelector('.row[data-key="' + CSS.escape(key) + '"]');
  if (!row) return;
  const cell = row.querySelector('.row-note');
  if (!cell) return;
  const line = firstLine(note);
  cell.textContent = line || '无备注';
  cell.classList.toggle('is-empty', !line);
}

function saveNoteFrom(textarea) {
  if (!textarea) return noteSaveChain;
  const it = inspectorItem();
  if (!it) return noteSaveChain;
  const value = textarea.value;
  if (value === (it.note || '')) { setNoteStatus('已保存'); return noteSaveChain; }
  setNoteStatus('保存中…');
  noteSaveChain = noteSaveChain.then(async () => {
    const r = await window.api.saveNote({
      projectPath: it.projPath,
      relPath: it.relPath,
      note: value,
      kind: it.kind
    });
    if (!r.ok) {
      setNoteStatus('保存失败', true);
      toast('备注保存失败：' + (r.error || '未知错误'), true);
      return;
    }
    it.note = value;
    syncItemNote(it.key, value);
    updateRowNoteDom(it.key, value);
    setNoteStatus('已保存');
  }).catch(e => {
    setNoteStatus('保存失败', true);
    toast('备注保存失败：' + (e && e.message || e), true);
  });
  return noteSaveChain;
}

async function toggleMark(it, mark) {
  if (!it) return;
  const prev = it.mark || '';
  const next = prev === mark ? '' : mark;
  const payload = { projectPath: it.projPath, relPath: it.relPath, mark: next, kind: it.kind };
  // 先乐观更新并重绘，再等待备注保存队列；这样快速连点同一标记时，
  // 第二次点击能读到最新状态并正确取消，而不会读到旧状态重复写入。
  syncItemMark(it.key, next);
  it.mark = next;
  render();
  await flushNoteSave();
  const r = await window.api.setMark(payload);
  if (!r.ok) {
    syncItemMark(it.key, prev);
    it.mark = prev;
    render();
    toast('标记保存失败：' + (r.error || '未知错误'), true);
    return;
  }
  await refreshStateSilent();
  if (S.page === 'detail') await refreshDetailSilent();
  render();
  toast(next ? '已标记为「' + MARK_LABEL[next] + '」' : '已取消标记');
}

let renameTimer = null;
async function openRename(it) {
  if (!it) return;
  await flushNoteSave();
  const r = await window.api.previewRename({ projectPath: it.projPath, relPath: it.relPath });
  if (!r.ok) { toast('无法读取改名信息：' + (r.error || '未知错误'), true); return; }
  S.renaming = it.key;
  S.renameDraft = r.content || '';
  S.renamePreview = {
    ok: true,
    content: r.content || '',
    previewName: r.fileName,
    warnings: r.warnings || [],
    unchanged: true
  };
  render();
  const input = document.getElementById('rename-input');
  if (input) { input.focus(); input.select(); }
}

function scheduleRenamePreview() {
  const it = inspectorItem();
  if (!it) return;
  const token = ++S.renameToken;
  clearTimeout(renameTimer);
  renameTimer = setTimeout(async () => {
    const r = await window.api.previewRename({
      projectPath: it.projPath,
      relPath: it.relPath,
      newContent: S.renameDraft
    });
    if (token !== S.renameToken) return;
    S.renamePreview = r;
    updateRenamePanelDom(r);
  }, 140);
}

function updateRenamePanelDom(r) {
  const nameEl = document.getElementById('rename-prev-name');
  const errEl = document.getElementById('rename-err');
  const btn = document.getElementById('rename-confirm');
  if (nameEl) nameEl.textContent = (r && r.previewName) || '—';
  let msg = '';
  if (r && r.error) msg = r.error;
  else if (r && r.unchanged) msg = '新文件名与当前一致';
  if (errEl) { errEl.textContent = msg; errEl.classList.toggle('is-on', !!msg); }
  if (btn) btn.disabled = !(r && r.ok && !r.unchanged);
}

async function confirmRename(it) {
  if (!it) return;
  const r = await window.api.renameProjectFile({
    projectPath: it.projPath,
    relPath: it.relPath,
    newContent: S.renameDraft
  });
  if (!r.ok) {
    S.renamePreview = r;
    updateRenamePanelDom(r);
    toast('重命名失败：' + (r.error || '未知错误'), true);
    return;
  }
  const wasDetail = S.page === 'detail';
  S.renaming = null;
  S.renamePreview = null;
  S.renameDraft = '';
  await refreshStateSilent();
  if (wasDetail) {
    await refreshDetailSilent();
    S.detailSelected = r.newPath;
  } else {
    S.selected = r.newPath;
  }
  render();
  toast('已重命名为 ' + r.fileName);
  if (r.warning) toast(r.warning, true);
}

function cancelRename() {
  clearTimeout(renameTimer);
  S.renameToken++;
  S.renaming = null;
  S.renamePreview = null;
  S.renameDraft = '';
  render();
}

async function refreshStateSilent() {
  const res = await window.api.getState();
  if (!res.ok) return;
  S.state = res.state;
  const ver = document.getElementById('tb-ver');
  if (ver && S.state.version) ver.textContent = 'v' + S.state.version;
}

async function refreshDetailSilent() {
  if (!S.detailPath) return;
  const res = await window.api.getProjectDetail(S.detailPath);
  if (res.ok && res.detail) S.detail = res.detail;
}

async function chooseProjectsRoot() {
  const r = await window.api.chooseProjectsRoot();
  if (r.ok) {
    S.state = r.state;
    S.selected = null;
    S.detail = null;
    S.renaming = null;
    S.detailSelected = null;
    const ver = document.getElementById('tb-ver');
    if (ver && r.state.version) ver.textContent = 'v' + r.state.version;
    render();
    toast('项目根目录已更新，已重新扫描');
  } else if (!r.canceled) {
    toast('更改根目录失败：' + (r.error || '未知错误'), true);
  }
}

/* =====================================================================
   检查器
   ===================================================================== */
function inspectorHtml(it) {
  if (!it) return '';
  const projName = it.projName || it.projClient || it.projId;
  const renaming = S.renaming === it.key;
  return '<aside class="insp" id="inspector" style="width:' + S.inspWidth + 'px">' +
    '<div class="insp-head">' +
      '<div class="insp-eyebrow">' + kindTag(it.kind) + '<span>工程详情</span><span class="tb-sp"></span>' +
        '<button type="button" class="iconbtn" data-act="close-insp" title="收起检查器">' + icon('close', 15) + '</button></div>' +
      '<div class="insp-title">' + esc(it.name) + '</div>' +
      '<button type="button" class="insp-proj" data-proj="' + esc(it.projPath) + '" title="进入项目详情" style="' + projectStyle(it.projId, projName) + '">' +
        projectAvatar(it.projId, projName) + '<span>' + esc(projName) + '</span>' + icon('chevronRight', 13) +
      '</button>' +
      '<div class="insp-acts">' +
        '<button type="button" class="btn btn-primary btn-block" data-act="open-file" data-path="' + esc(it.fullPath) + '">' + icon('external', 15) + '<span>打开工程</span></button>' +
        '<button type="button" class="btn btn-default" data-act="open-folder" data-path="' + esc(dirOf(it.fullPath)) + '" title="在文件夹中显示">' + icon('folderOpen', 15) + '<span>在文件夹中显示</span></button>' +
      '</div>' +
    '</div>' +
    '<div class="insp-body">' +
      '<section class="ifield">' +
        '<div class="ifield-h">标记<span class="ifield-hint">点击切换，再次点击取消</span></div>' +
        '<div class="markpick">' +
          markPick('main', it.mark, '主工程') +
          markPick('key', it.mark, '重点') +
          markPick('test', it.mark, '测试') +
        '</div>' +
      '</section>' +
      '<section class="ifield">' +
        '<div class="ifield-h">备注<span class="ifield-hint" id="note-status">失焦或 Ctrl+Enter 保存</span></div>' +
        '<textarea id="note-edit" class="notebox notedit" placeholder="记录这个工程的用途、进度或注意事项…" spellcheck="false" data-key="' + esc(it.key) + '">' + esc(it.note || '') + '</textarea>' +
      '</section>' +
      '<section class="ifield">' +
        '<div class="ifield-h"><span class="ifield-h-l">工程改名</span>' +
          '<span class="tb-sp"></span>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="' + (renaming ? 'rename-cancel' : 'rename-open') + '">' +
            icon('file', 14) + '<span>' + (renaming ? '取消' : '重命名') + '</span></button>' +
        '</div>' +
        '<div class="rename-hint">' + icon('info', 13) + '<span>只改文件名，不改文件内容；按命名规则重命名</span></div>' +
        (renaming ? renamePanelHtml(it) : '') +
      '</section>' +
      '<section class="ifield">' +
        '<div class="ifield-h"><span class="ifield-h-l">完整路径</span><span class="tb-sp"></span>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="copy" data-path="' + esc(it.fullPath) + '">' + icon('copy', 14) + '<span>复制</span></button>' +
        '</div>' +
        '<div class="pathbox">' + icon('file', 14) + '<span>' + esc(it.fullPath) + '</span></div>' +
      '</section>' +
      '<section class="ifield ifield-meta">' +
        '<div class="ifield-h">元信息</div>' +
        '<div class="meta-list">' +
          '<div class="meta-row"><span>最近修改</span><b class="mono">' + esc(it.modified || '—') + '</b></div>' +
          '<div class="meta-row"><span>大小</span><b>' + esc(it.sizeLabel) + '</b></div>' +
          '<div class="meta-row"><span>所在目录</span><b class="mono">' + esc(it.dir || topDirOf(it.relPath)) + '</b></div>' +
          '<div class="meta-row"><span>工程类型</span><b>' + KIND_TITLE[it.kind] + '</b></div>' +
          '<div class="meta-row"><span>所属项目</span><b class="meta-proj">' +
            '<button type="button" class="meta-proj-link" data-proj="' + esc(it.projPath) + '" title="进入项目详情">' +
              esc(projName) + '<span aria-hidden="true">›</span></button>' +
          '</b></div>' +
        '</div>' +
      '</section>' +
    '</div>' +
  '</aside>';
}

function renamePanelHtml(it) {
  const p = S.renamePreview || {};
  const previewName = p.previewName || '—';
  let err = '';
  if (p && p.error) err = p.error;
  else if (p && p.unchanged) err = '新文件名与当前一致';
  const warn = (p && p.warnings && p.warnings.length) ? p.warnings[0] : '';
  const can = !!(p && p.ok && !p.unchanged);
  return '<div class="renamebox">' +
    '<label class="rename-label" for="rename-input">工程名</label>' +
    '<input id="rename-input" class="input rename-input" type="text" spellcheck="false" autocomplete="off" value="' + esc(S.renameDraft || '') + '">' +
    '<div class="rename-prev"><span class="rename-arrow">' + icon('chevronRight', 13) + '</span>' +
      '<span id="rename-prev-name" class="rename-name">' + esc(previewName) + '</span></div>' +
    '<div id="rename-err" class="rename-err' + (err ? ' is-on' : '') + '">' + esc(err) + '</div>' +
    (warn ? '<div class="rename-warn">' + icon('info', 12) + '<span>' + esc(warn) + '</span></div>' : '') +
    '<div class="rename-actions">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="rename-cancel">取消</button>' +
      '<button type="button" class="btn btn-primary btn-sm" id="rename-confirm" data-act="rename-confirm"' + (can ? '' : ' disabled') + '>确认重命名</button>' +
    '</div>' +
  '</div>';
}

function markPick(kind, cur, label) {
  return '<button type="button" class="mark mark-' + kind + ' is-pick' + (cur === kind ? ' is-on' : '') + '" data-act="mark" data-mark="' + kind + '">' + label + '</button>';
}

function dirOf(p) {
  const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
  return i > 0 ? p.slice(0, i) : p;
}

/* =====================================================================
   全部项目
   ===================================================================== */
function wallProjects() {
  const st = S.state;
  let list = st.projects.slice();
  if (S.wallQuery) {
    const q = S.wallQuery.toLowerCase();
    list = list.filter(p => (p.id + ' ' + p.name + ' ' + p.client + ' ' + p.path).toLowerCase().includes(q));
  }
  // 默认平铺与按月份分组都按最近修改倒序，编号只用于同一时间的稳定排序。
  list.sort((a, b) => ((b.modified || 0) - (a.modified || 0)) || String(a.id).localeCompare(String(b.id)));
  return list;
}

function monthKeyOf(mtime) {
  const n = Number(mtime);
  if (!n) return 'older';
  const d = new Date(n);
  if (isNaN(d.getTime())) return 'older';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

function monthTitleOf(key) {
  if (key === 'older') return '更早';
  const parts = key.split('-');
  return parts[0] + ' 年 ' + Number(parts[1]) + ' 月';
}

/* 按月份分组：月份倒序；没有有效修改时间的归入「更早」。
   标题配色只作用于标题与数量胶囊，不给整组染背景。 */
function wallMonthGroups(list) {
  const map = new Map();
  for (const p of list) {
    const k = monthKeyOf(p.modified);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(p);
  }
  const keys = Array.from(map.keys()).filter(k => k !== 'older').sort().reverse();
  const out = keys.map(k => ({ key: k, title: monthTitleOf(k), items: map.get(k) }));
  if (map.has('older')) out.push({ key: 'older', title: '更早', items: map.get('older') });
  return out;
}

function renderWall() {
  const st = S.state;
  const list = wallProjects();
  const groups = S.wallGroup === 'month' ? wallMonthGroups(list) : [];

  // 页头：标题 + 项目数/工程数/占用；右侧搜索 + 分组切换 + 列表/卡片切换。
  const groupSeg = seg([{ key: 'none', label: '不分组' }, { key: 'month', label: '按月份' }], S.wallGroup, 'segseg-sm ph-groupseg');
  const modeSeg = seg([{ key: 'list', label: '列表', icon: 'list' }, { key: 'cards', label: '卡片', icon: 'grid' }], S.wallMode, 'segseg-sm');
  const pagehead = '<div class="pagehead pagehead-wall">' +
    '<div class="ph-txt"><h1 class="ph-title">全部项目</h1>' +
      '<div class="ph-sub">' + st.stats.totalProjects + ' 个项目 · ' + st.stats.totalEng + ' 个工程 · ' + esc(st.stats.totalSize) + '</div></div>' +
    '<div class="ph-actions">' +
      searchBox('wall-search', '搜索编号 / 项目名 / 路径') +
      '<div class="ph-wallsegs">' + groupSeg + modeSeg + '</div>' +
    '</div>' +
  '</div>';

  let body = '';
  const listHead = '<div class="thead thead-wall">' +
    '<div class="w-id">编号</div><div class="w-name">项目名称</div>' +
    '<div class="w-cnt">工程</div><div class="w-out">主/重</div><div class="w-mod">最后改动</div>' +
    '<div class="w-st">状态</div><div class="w-op"></div>' +
  '</div>';
  if (list.length === 0) {
    body = emptyState('没有项目', st.rootExists ? '根目录下没有符合 Pxxx_YYYYMMDD_客户_项目名 命名的项目文件夹。' : '项目根目录不存在，请到设置里确认路径。', 'folder');
  } else if (S.wallMode === 'cards') {
    if (S.wallGroup === 'month') {
      body = '<div class="wall-scroll"><div class="wall-cards-wrap">' + groups.map(g => {
        const collapsed = S.wallCollapsed.indexOf(g.key) >= 0;
        return '<section class="wall-group' + (collapsed ? ' is-collapsed' : '') + '" data-group="' + esc(g.key) + '">' +
          wallGroupHeadHtml(g, collapsed) +
          (collapsed ? '' : '<div class="wall-cards">' + g.items.map(p => wallCardHtml(p)).join('') + '</div>') +
        '</section>';
      }).join('') + '</div></div>';
    } else {
      body = '<div class="wall-scroll wall-flat"><div class="wall-cards">' +
        list.map(p => wallCardHtml(p)).join('') + '</div></div>';
    }
  } else {
    if (S.wallGroup === 'month') {
      body = '<div class="wall-scroll">' + listHead +
        groups.map(g => {
          const collapsed = S.wallCollapsed.indexOf(g.key) >= 0;
          return '<section class="wall-group' + (collapsed ? ' is-collapsed' : '') + '" data-group="' + esc(g.key) + '">' +
            wallGroupHeadHtml(g, collapsed) +
            (collapsed ? '' : '<div class="rows">' + g.items.map(p => wallRowHtml(p)).join('') + '</div>') +
          '</section>';
        }).join('') +
      '</div>';
    } else {
      body = '<div class="wall-scroll wall-flat">' + listHead +
        '<div class="rows">' + list.map(p => wallRowHtml(p)).join('') + '</div>' +
      '</div>';
    }
  }

  const statusbar = '<div class="statusbar"><span>共 ' + st.stats.totalProjects + ' 个项目 · ' + st.stats.totalEng + ' 个工程 · 工程占用 ' + esc(st.stats.totalSize) + '</span><span class="tb-sp"></span>' +
    (st.activeProject ? '<span>当前激活 <b class="mono">' + esc(st.activeProject.id) + '</b> ' + esc(st.activeProject.name) + '</span>' : '<span>未激活项目</span>') +
    '<span class="statusbar-sep"></span><span>双击打开项目目录</span></div>';

  main.innerHTML = '<div class="page page-wall" data-wall-group="' + esc(S.wallGroup) + '">' +
    '<div class="content">' + pagehead + body + statusbar + '</div>' +
  '</div>';

  const si = document.getElementById('wall-search');
  if (si) { si.value = S.wallQuery; si.addEventListener('input', e => { S.wallQuery = e.target.value; renderWall(); si.focus(); }); }
}

async function setWallGroupMode(mode) {
  const next = mode === 'month' ? 'month' : 'none';
  if (S.wallGroup === next) return;
  S.wallGroup = next;
  renderWall();
  try { await window.api.setWallGroupMode(next); } catch (e) {}
}

/* 按月份分组标题：整块可点击折叠，右侧保留数量与 ▾ / ▸ 箭头。 */
function wallGroupHeadHtml(g, collapsed) {
  return groupHeadHtml(g.title, g.items.length, null, '个项目', g.key === 'older' ? 'older' : 'month', {
    foldable: true,
    collapsed: collapsed,
    foldKey: g.key
  });
}

/* 折叠状态写入用户配置；默认展开，下次进入保持。 */
async function toggleWallMonth(key) {
  if (S.wallGroup !== 'month' || !key) return;
  const i = S.wallCollapsed.indexOf(key);
  if (i >= 0) S.wallCollapsed.splice(i, 1);
  else S.wallCollapsed.push(key);
  renderWall();
  try {
    const r = await window.api.setWallCollapsedMonths(S.wallCollapsed.slice());
    if (r && r.ok && S.state && S.state.ui) S.state.ui.wallCollapsedMonths = (r.months || S.wallCollapsed).slice();
  } catch (e) {}
}

function wallRowHtml(p) {
  const isActive = S.state.activeProject && p.id === S.state.activeProject.id;
  return '<div class="wrow' + (isActive ? ' is-active' : '') + '" data-proj="' + esc(p.path) + '">' +
    '<div class="w-id">' + projectAvatar(p.id, p.name || p.fullName) + '<span>' + esc(p.id) + '</span></div>' +
    '<div class="w-name">' + esc(p.name || p.fullName) + '</div>' +
    '<div class="w-cnt">' + p.count + '</div>' +
    '<div class="w-out">' + p.mainCount + '/' + p.keyCount + '</div>' +
    '<div class="w-mod" title="' + esc(p.mtimeLabel || '') + '">' + esc(p.mtimeRel || '—') + '</div>' +
    '<div class="w-st">' + (isActive ? '<span class="badge-active">' + icon('dot', 10) + '当前激活</span>' : '') + '</div>' +
    '<div class="w-op">' + icon('chevronRight', 15) + '</div>' +
  '</div>';
}

function wallCardHtml(p) {
  const isActive = S.state.activeProject && p.id === S.state.activeProject.id;
  const rel = p.mtimeRel || '—';
  return '<div class="wcard' + (isActive ? ' is-active' : '') + '" data-proj="' + esc(p.path) + '">' +
    '<div class="wcard-top">' +
      projectAvatar(p.id, p.name || p.fullName, 'wcard-avatar') +
      '<span class="wcard-id mono">' + esc(p.id) + '</span>' +
      '<span class="wcard-client">' + esc(p.client || '—') + '</span>' +
      '<span class="tb-sp"></span>' +
      (isActive ? '<span class="badge-active">' + icon('dot', 10) + '当前激活</span>' : '') +
    '</div>' +
    '<div class="wcard-name">' + esc(p.name || p.fullName) + '</div>' +
    '<div class="wcard-meta">' +
      '<span><b>' + p.count + '</b> 工程</span><i></i>' +
      '<span><b>' + p.mainCount + '</b> 主</span><i></i>' +
      '<span><b>' + p.keyCount + '</b> 重点</span></div>' +
    '<div class="wcard-foot"><span title="' + esc(p.mtimeLabel || '') + '">' + icon('clock', 12) + esc(rel || '—') + '</span><span class="tb-sp"></span>' +
      '<span class="wcard-go">进入项目<span class="wcard-chev" aria-hidden="true">›</span></span></div>' +
  '</div>';
}

/* =====================================================================
   项目详情
   ===================================================================== */
async function openProjectDetail(projectPath) {
  const res = await window.api.getProjectDetail(projectPath);
  if (!res.ok) { toast('读取项目详情失败：' + (res.error || '未知错误'), true); return; }
  if (!res.detail) { S.page = 'detail'; S.detailPath = null; S.detail = null; render(); return; }
  S.page = 'detail';
  S.detailPath = projectPath;
  S.detail = res.detail;
  S.detailView = 'proj';
  S.detailKind = 'all';
  S.detailOutCat = 'all';
  S.detailSelected = null;
  S.detailQuery = '';
  // 进入项目详情即把该项目记为当前激活项目；失败不阻断浏览。
  if (S.state) {
    const p = (S.state.projects || []).find(x => x.path === projectPath) || null;
    if (p) { S.state.activeProject = p; S.state.activeId = p.id; }
    try { await window.api.setActiveProject(projectPath); } catch (e) {}
  }
  render();
}

function openDetailPage() {
  if (S.detailPath && S.state && (S.state.projects || []).some(p => p.path === S.detailPath)) {
    openProjectDetail(S.detailPath);
    return;
  }
  if (S.state && S.state.activeProject) {
    openProjectDetail(S.state.activeProject.path);
    return;
  }
  S.page = 'detail';
  S.detailPath = null;
  S.detail = null;
  render();
}

function renderDetailEmpty() {
  const st = S.state || {};
  main.innerHTML = '<div class="page page-detail page-detail-empty">' +
    '<div class="pagehead"><div class="ph-txt"><h1 class="ph-title">项目详情</h1>' +
      '<div class="ph-sub">查看当前项目的工程、产出与目录结构</div></div></div>' +
    '<div class="detail-empty">' +
      '<span class="empty-ic">' + icon('layout', 44) + '</span>' +
      '<div class="empty-title">还没有选中项目</div>' +
      '<div class="empty-desc">从「全部项目」里选一个项目，或先加载示例项目。双击项目、或在全部项目里点击任意项目，都会进入这里。</div>' +
      '<button type="button" class="btn btn-primary" data-act="goto-all">' + icon('grid', 16) + '<span>前往全部项目</span></button>' +
    '</div>' +
  '</div>';
}

function renderDetail() {
  const d = S.detail;
  if (!d) { renderDetailEmpty(); return; }

  const isActive = S.state.activeProject && S.state.activeProject.path === d.path;
  const projectOpts = (S.state.projects || []).map(p =>
    '<option value="' + esc(p.path) + '"' + (p.path === d.path ? ' selected' : '') + '>' +
      esc(p.name || p.fullName) + '</option>').join('');

  // 头部三段：项目标识 + 名称 / 编号·客户·路径，右侧三个大数字；
  // 第二行居中放 工程 / 产出 / 结构；第三行固定为「搜索 + 当前分段筛选」，
  // 切换分段只替换右侧标签，行高不变，页面不跳。
  const viewSeg = seg([
    { key: 'proj', label: '工程', n: d.stats.eng },
    { key: 'out', label: '产出', n: d.stats.outputs },
    { key: 'struct', label: '结构' }
  ], S.detailView, 'segseg-lg');
  let searchPlaceholder = '搜索工程名、路径或备注';
  let toolsFilters = '';
  if (S.detailView === 'proj') {
    toolsFilters = engFilterHtml();
  } else if (S.detailView === 'out') {
    searchPlaceholder = '搜索文件名或目录';
    toolsFilters = outCatTabsHtml();
  } else {
    searchPlaceholder = '搜索标准目录';
  }
  const header = '<header class="phead">' +
    '<div class="phead-row1">' +
      '<div class="phead-idblock">' +
        projectAvatar(d.id, d.name || d.fullName, 'pavatar-lg') +
        '<div class="phead-idtxt">' +
          '<h1 class="phead-name">' + esc(d.name || d.fullName) + '</h1>' +
          '<div class="phead-meta">' +
            '<span class="mono">' + esc(d.id) + '</span><span class="phead-dot">·</span>' +
            '<span>' + esc(d.client) + '</span><span class="phead-dot">·</span>' +
            '<button type="button" class="phead-path mono" data-act="copy" data-path="' + esc(d.path) + '" title="点击复制项目路径">' +
              icon('folder', 12) + '<span>' + esc(d.path) + '</span>' + icon('copy', 11) +
            '</button>' +
            (isActive ? '<span class="badge-active">' + icon('dot', 10) + '当前激活</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="phead-row4 phead-nums">' +
        '<div class="pnum"><b>' + d.stats.eng + '</b><span>工程</span></div>' +
        '<div class="pnum"><b>' + d.stats.outputs + '</b><span>产出</span></div>' +
        '<div class="pnum"><b>' + d.stats.dirsOk + '/' + d.stats.dirsTotal + '</b><span>标准目录</span></div>' +
      '</div>' +
      '<div class="phead-actions">' +
        '<select id="detail-proj-switch" class="input input-select" title="切换项目">' + projectOpts + '</select>' +
        '<button type="button" class="btn btn-default phead-open" data-act="open-folder" data-path="' + esc(d.path) + '" title="打开项目目录">' + icon('folderOpen', 16) + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="phead-tabs">' + viewSeg + '</div>' +
    '<div class="phead-tools">' +
      searchBox('detail-search', searchPlaceholder) +
      '<span class="tb-sp"></span>' +
      toolsFilters +
    '</div>' +
  '</header>';

  let body = '';
  if (S.detailView === 'proj') body = viewEng();
  else if (S.detailView === 'out') body = viewOut();
  else body = viewStruct();

  const insp = (S.detailView === 'proj' && S.detailSelected) ? detailInspectorHtml() : '';
  const html = '<div class="page page-detail' + (insp ? ' has-insp' : '') + '">' +
    '<div class="content">' + header + '<div class="pagebody">' + body + '</div></div>' +
    (insp ? inspSplitHtml() : '') + insp +
  '</div>';
  main.innerHTML = html;

  const sw = document.getElementById('detail-proj-switch');
  if (sw) sw.addEventListener('change', e => { openProjectDetail(e.target.value); });

  const si = document.getElementById('detail-search');
  if (si) {
    si.value = S.detailQuery;
    si.addEventListener('input', e => { S.detailQuery = e.target.value; renderDetail(); si.focus(); });
  }
}

function engFilterHtml() {
  const counts = engTypeCounts();
  const types = ['AE', 'C4D', 'BL', 'PR'].filter(k => counts[k] > 0);
  return '<div class="phead-filters">' +
    '<button type="button" class="dchip' + (S.detailKind === 'all' ? ' is-on' : '') + '" data-ekind="all">全部<b>' + counts.all + '</b></button>' +
    types.map(k => '<button type="button" class="dchip' + (S.detailKind === k ? ' is-on' : '') + '" data-ekind="' + k + '">' + k + '<b>' + counts[k] + '</b></button>').join('') +
  '</div>';
}

function filteredEng() {
  let list = S.detail.eng.slice();
  if (S.detailKind !== 'all') list = list.filter(e => e.kind === S.detailKind);
  if (S.detailQuery) {
    const q = S.detailQuery.toLowerCase();
    list = list.filter(e => (e.name + ' ' + e.relPath + ' ' + e.note).toLowerCase().includes(q));
  }
  return list;
}

function engTypeCounts() {
  const map = { all: S.detail.eng.length, AE: 0, C4D: 0, BL: 0, PR: 0 };
  for (const e of S.detail.eng) map[e.kind] = (map[e.kind] || 0) + 1;
  return map;
}

function timeGroupsOf(list) {
  const order = ['today', 'yesterday', 'week', 'older'];
  const titles = { today: '今天', yesterday: '昨天', week: '本周', older: '更早' };
  const map = {};
  order.forEach(k => map[k] = { key: k, title: titles[k], items: [] });
  list.forEach(it => map[groupKeyOf(it.mtime)].items.push(it));
  return order.filter(k => map[k].items.length > 0).map(k => map[k]);
}

function viewEng() {
  const list = filteredEng();
  const tablehead = '<div class="thead thead-er thead-detail">' +
    '<div class="c-mark">标记</div><div class="c-name">工程名</div>' +
    '<div class="c-dir">所在目录</div><div class="c-time">最近修改</div><div class="c-size">大小</div><div class="c-kind">类型</div>' +
  '</div>';
  if (list.length === 0) {
    return '<div class="listwrap">' + emptyState('没有工程', '当前筛选条件下没有工程文件，或该项目下未扫描到工程。', 'search') + '</div>';
  }
  const groups = timeGroupsOf(list);
  return '<div class="listwrap">' + tablehead +
    groups.map(g => '<section class="dgroup" data-group="' + g.key + '">' +
      groupHeadHtml(g.title, g.items.length, null, '个工程', g.key) +
      '<div class="dgroup-body">' + g.items.map(e => engRowHtml(e, { detail: true, selected: S.detailSelected === e.key })).join('') + '</div>' +
    '</section>').join('') +
  '</div>';
}

function filteredOut() {
  let list = S.detail.outputs.slice();
  if (S.detailOutCat !== 'all') list = list.filter(o => o.category === S.detailOutCat);
  if (S.detailQuery) {
    const q = S.detailQuery.toLowerCase();
    list = list.filter(o => (o.name + ' ' + (o.relDir || '')).toLowerCase().includes(q));
  }
  return list;
}

const OUT_CATS = [
  { key: 'DRAFT', label: 'DRAFT 草稿' },
  { key: 'REVIEW', label: 'REVIEW 审片' },
  { key: 'FINAL', label: 'FINAL 最终交付' },
  { key: 'POSTER', label: 'POSTER 封面' }
];

function outCatIcon(cat) {
  if (cat === 'POSTER') return 'layout';
  if (cat === 'FINAL') return 'check';
  if (cat === 'REVIEW') return 'clock';
  return 'file';
}

function outputRowHtml(o) {
  const catLabel = (OUT_CATS.find(c => c.key === o.category) || {}).label || o.category;
  return '<div class="orow" data-cat="' + esc(o.category) + '" data-key="' + esc(o.key) + '" style="' + projectStyle(S.detail.id, S.detail.name) + '">' +
    '<span class="othumb othumb-' + esc(o.category) + '">' + icon(outCatIcon(o.category), 18) + '<b>' + esc(o.ext) + '</b></span>' +
    '<div class="omain">' +
      '<div class="oname">' + esc(o.name) + '</div>' +
      '<div class="osub"><span class="ocat ocat-' + esc(o.category) + '">' + esc(catLabel) + '</span>' +
        '<span class="odir mono" title="' + esc(o.relDir) + '">' + esc(o.relDir) + '</span></div>' +
    '</div>' +
    '<div class="osize mono">' + esc(o.sizeLabel) + '</div>' +
    '<div class="otime mono">' + esc(o.date) + '</div>' +
    '<div class="oacts">' +
      '<button type="button" class="iconbtn oact" data-act="open-file" data-path="' + esc(o.fullPath) + '" title="打开" aria-label="打开">' + icon('external', 15) + '</button>' +
      '<button type="button" class="iconbtn oact" data-act="show-in-folder" data-path="' + esc(o.fullPath) + '" title="在文件夹中显示" aria-label="在文件夹中显示">' + icon('folderOpen', 15) + '</button>' +
    '</div>' +
  '</div>';
}

function outCatTabsHtml() {
  const d = S.detail;
  const cats = d.stats.outCats || { DRAFT: 0, REVIEW: 0, FINAL: 0, POSTER: 0 };
  // 详情第二行固定：只放「全部 / DRAFT / REVIEW / FINAL / POSTER」与数量，
  // 中文说明收进 title，保证工程与产出切换时这一行不增高、不挤压。
  return '<div class="outtabs">' +
    '<button type="button" class="ocat-tab' + (S.detailOutCat === 'all' ? ' is-on' : '') + '" data-ocat="all" title="全部产出">全部<b>' + d.outputs.length + '</b></button>' +
    OUT_CATS.map(c => '<button type="button" class="ocat-tab ocat-tab-' + c.key + (S.detailOutCat === c.key ? ' is-on' : '') + '" data-ocat="' + c.key + '" title="' + esc(c.label) + '">' +
      c.key + '<b>' + (cats[c.key] || 0) + '</b></button>').join('') +
  '</div>';
}

function viewOut() {
  const tablehead = '<div class="thead thead-out">' +
    '<div class="o-thumb"></div><div class="o-name">文件</div><div class="osize">大小</div>' +
    '<div class="otime">修改时间</div><div class="o-op">操作</div>' +
  '</div>';

  const list = filteredOut();
  if (list.length === 0) {
    return '<div class="listwrap">' + emptyState('没有产出', S.detailOutCat === 'all' ? '该项目下未扫描到成片、小样或封面文件。' : '该分类下没有产出，切换其它分类看看。', 'search') + '</div>';
  }
  const groups = timeGroupsOf(list);
  return '<div class="listwrap">' + tablehead +
    groups.map(g => '<section class="dgroup" data-group="' + g.key + '">' +
      groupHeadHtml(g.title, g.items.length, null, '个产出', g.key) +
      '<div class="dgroup-body">' + g.items.map(o => outputRowHtml(o)).join('') + '</div>' +
    '</section>').join('') +
  '</div>';
}

function viewStruct() {
  const d = S.detail;
  const q = (S.detailQuery || '').trim().toLowerCase();
  const rows = q ? d.structure.filter(s => String(s.name || '').toLowerCase().includes(q)) : d.structure;
  const missingNames = rows.filter(s => s.status === 'missing').map(s => s.name).join('、');
  return '<div class="struct">' +
    '<div class="statsum">' +
      '<div class="ss-item"><span class="ss-n">' + d.stats.dirsTotal + '</span><span class="ss-l">标准目录</span></div>' +
      '<div class="ss-item"><span class="ss-n">' + d.stats.dirsOk + '</span><span class="ss-l">已有</span></div>' +
      '<div class="ss-item"><span class="ss-n">' + d.stats.engSize + '</span><span class="ss-l">工程占用</span></div>' +
      (d.stats.dirsMissing > 0 ? '<div class="ss-item ss-alert">' + icon('alert', 14) + '<span class="ss-l">缺 ' + d.stats.dirsMissing + ' 个：' + esc(missingNames) + '</span></div>' : '') +
      '<span class="tb-sp"></span>' +
      '<span class="muted">按规则模板检查，只读</span>' +
    '</div>' +
    '<div class="thead thead-struct"><div class="s-name">标准目录</div><div class="s-cnt">文件数</div><div class="s-size">占用</div><div class="s-st">状态</div><div class="s-op"></div></div>' +
    '<div class="rows">' + rows.map(s => {
      const st = s.status === 'ok'
        ? '<span class="status status-ok">' + icon('check', 12) + '正常</span>'
        : s.status === 'empty'
          ? '<span class="status status-empty">空</span>'
          : '<span class="status status-miss">' + icon('alert', 12) + '缺失</span>';
      return '<div class="srow srow-' + s.status + '">' +
        '<div class="s-name">' + icon(s.status === 'missing' ? 'folder' : 'folderPlain', 15) + '<span class="s-dir">' + esc(s.name) + '</span></div>' +
        '<div class="s-cnt">' + s.count + '</div><div class="s-size">' + s.sizeLabel + '</div>' +
        '<div class="s-st">' + st + '</div>' +
        '<div class="s-op">' + (s.exists ? '<button type="button" class="btn btn-ghost btn-sm" data-act="open-folder" data-path="' + esc(s.path) + '">' + icon('folderOpen', 14) + '<span>打开</span></button>' : '') + '</div>' +
      '</div>';
    }).join('') + '</div>' +
  '</div>';
}

function detailInspectorHtml() {
  const e = S.detail.eng.find(x => x.key === S.detailSelected);
  if (!e) return '';
  const it = { ...e, projName: S.detail.name, projPath: S.detail.path, dir: topDirOf(e.relPath) };
  return inspectorHtml(it);
}
function topDirOf(rel) { return rel.split(/[\\/]/)[0] || ''; }

/* =====================================================================
   首次启动引导（全窗口遮罩 + 居中卡片，一次一步）
   ===================================================================== */
function onboardingState() {
  return S.state || { root: '', rootExists: false, stats: { totalProjects: 0 }, config: {} };
}

function renderOnboarding() {
  const layer = document.getElementById('ob-layer');
  if (!layer) return;
  if (!S.onboarding.active) {
    layer.hidden = true;
    layer.innerHTML = '';
    return;
  }
  const ob = S.onboarding;
  const st = onboardingState();
  const step = Math.max(1, Math.min(4, ob.step));
  ob.step = step;
  const info = (st.demo) || {};

  let body = '';
  if (step === 1) {
    body = '<span class="ob-step-label">第 1 步 / 共 4 步</span>' +
      '<h1 class="ob-h1">把后期项目收拾得明明白白</h1>' +
      '<p class="ob-lead">项目规范助手会把项目文件夹里的 After Effects、Cinema 4D、Premiere Pro、Blender 工程按项目整理展示，标注主工程 / 重点 / 测试，并记住每个工程的备注。</p>' +
      '<div class="ob-points">' +
        '<div class="ob-point"><span class="ob-point-ic">' + icon('grid', 17) + '</span>' +
          '<div class="ob-point-txt"><b>按项目归类</b><span>P001_20261201_客户_项目名，一眼找到工程</span></div></div>' +
        '<div class="ob-point"><span class="ob-point-ic">' + icon('star', 17) + '</span>' +
          '<div class="ob-point-txt"><b>标记与备注</b><span>主工程 / 重点 / 测试，备注跟着工程走</span></div></div>' +
        '<div class="ob-point"><span class="ob-point-ic">' + icon('external', 17) + '</span>' +
          '<div class="ob-point-txt"><b>一键打开</b><span>双击用对应软件打开工程或文件夹</span></div></div>' +
      '</div>';
  } else if (step === 2) {
    body = '<span class="ob-step-label">第 2 步 / 共 4 步</span>' +
      '<h2 class="ob-h2">选择项目根目录</h2>' +
      '<p class="ob-lead">所有 P 开头的项目文件夹都放在这个目录下。软件只读取这个目录，不会改动你的素材和工程文件。</p>' +
      '<div class="ob-rootbox">' +
        '<div class="ob-root-ic">' + icon('folderOpen', 20) + '</div>' +
        '<div class="ob-root-txt"><span class="ob-root-label">当前项目根目录</span>' +
          '<span class="ob-root-path mono">' + esc(st.root || '（尚未选择）') + '</span>' +
          (st.root ? (st.rootExists
            ? '<span class="status status-ok">' + icon('check', 12) + '目录存在</span>'
            : '<span class="status status-miss">' + icon('alert', 12) + '目录不存在</span>') : '') +
        '</div>' +
        '<button type="button" class="btn btn-primary" data-act="ob-choose-root">' + icon('folderOpen', 15) + '<span>选择文件夹</span></button>' +
      '</div>' +
      '<div class="ob-note">' + icon('info', 15) + '<div><b>命名规则：</b><span class="mono">P001_20261201_客户_项目名</span>' +
        '<span>，即「编号_日期_客户_项目名」。不符合这个命名的文件夹不会显示，已有项目可以按此规则重命名后再选择。</span></div></div>' +
      (ob.error ? '<div class="notice-err ob-error">' + icon('alert', 14) + '<span>' + esc(ob.error) + '</span></div>' : '');
  } else if (step === 3) {
    body = '<span class="ob-step-label">第 3 步 / 共 4 步</span>' +
      '<h2 class="ob-h2">从哪里开始？</h2>' +
      '<p class="ob-lead">可以先加载一套内置示例项目熟悉界面，也可以直接使用自己的项目文件夹。</p>' +
      '<div class="ob-choices">' +
        '<button type="button" class="ob-choice ob-choice-primary" data-act="ob-load-demo"' + (ob.demoBusy ? ' disabled' : '') + '>' +
          '<span class="ob-choice-ic">' + icon('folderOpen', 20) + '</span>' +
          '<span class="ob-choice-txt"><b>加载示例项目看看</b>' +
            '<span>复制 8 个示例项目到示例目录，自动切换根目录并重新扫描。不会动你的真实项目。</span></span>' +
          '<span class="ob-choice-arrow">' + icon('chevronRight', 16) + '</span>' +
        '</button>' +
        '<button type="button" class="ob-choice" data-act="ob-own">' +
          '<span class="ob-choice-ic">' + icon('folder', 20) + '</span>' +
          '<span class="ob-choice-txt"><b>我有自己的项目文件夹</b>' +
            '<span>' + (st.rootExists ? '使用当前根目录　' + esc(st.root) : '还没有选择根目录，点击后先选择文件夹。') + '</span></span>' +
          '<span class="ob-choice-arrow">' + icon('chevronRight', 16) + '</span>' +
        '</button>' +
      '</div>' +
      (ob.demoBusy ? '<div class="ob-loading">' + icon('refresh', 15) + '<span>正在复制示例项目…</span></div>' : '') +
      (ob.demoConfirm ? '<div class="ob-confirm">' + icon('alert', 15) +
        '<div><b>示例项目已存在</b><span>位置：<span class="mono">' + esc(info.targetDir || '') + '</span>。覆盖会替换该目录下的示例内容。</span></div>' +
        '<span class="tb-sp"></span>' +
        '<button type="button" class="btn btn-default btn-sm" data-act="ob-demo-overwrite">覆盖</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="ob-demo-cancel">取消</button></div>' : '') +
      (ob.error ? '<div class="notice-err ob-error">' + icon('alert', 14) + '<span>' + esc(ob.error) + '</span></div>' : '') +
      (ob.scanned ? '<div class="ob-ok">' + icon('check', 15) + '<span>示例项目已加载，共扫描到 ' + (st.stats ? st.stats.totalProjects : 0) + ' 个项目。</span></div>' : '');
  } else {
    const total = (st.stats && st.stats.totalProjects) || 0;
    body = '<div class="ob-step-head ob-center"><span class="ob-done-ic">' + icon('check', 26) + '</span>' +
      '<h2 class="ob-h2">一切就绪</h2>' +
      '<p class="ob-lead">' + (total > 0
        ? '已在项目根目录中找到 ' + total + ' 个项目，可以开始整理工程了。'
        : '还没有扫描到项目。进入主界面后可以在「设置 → 项目根目录」里随时调整或加载示例项目。') + '</p></div>' +
      '<div class="ob-summary">' +
        '<div class="ob-sum-row"><span>项目根目录</span><b class="mono">' + esc(st.root || '（未设置）') + '</b></div>' +
        '<div class="ob-sum-row"><span>项目数量</span><b>' + total + ' 个</b></div>' +
        '<div class="ob-sum-row"><span>配置文件</span><b class="mono">' + esc((st.configPath) || '') + '</b></div>' +
      '</div>';
  }

  // 进度只保留一套：正文「第 N 步 / 共 4 步」+ 顶部进度条；底部不再放步骤圆点。
  let navBack = '';
  if (step > 1) navBack = '<button type="button" class="btn btn-ghost" data-act="ob-back">' + icon('back', 15) + '<span>上一步</span></button>';
  let navNext = '';
  if (step < 4) {
    const disabled = step === 2 && !st.rootExists;
    navNext = '<button type="button" class="btn btn-primary" data-act="ob-next"' + (disabled ? ' disabled' : '') + '><span>下一步</span>' + icon('chevronRight', 15) + '</button>';
  } else {
    navNext = '<button type="button" class="btn btn-primary" data-act="ob-finish"><span>进入主界面</span>' + icon('chevronRight', 15) + '</button>';
  }

  layer.hidden = false;
  layer.innerHTML = '<div class="ob-top">' +
      '<span class="ob-brand">' + icon('brand', 18) + '<span>项目规范助手</span></span>' +
      '<span class="ob-progress">' +
        '<span class="ob-progress-text">' + step + ' / 4</span>' +
        '<span class="ob-progress-track"><i style="width:' + (step / 4 * 100) + '%"></i></span>' +
      '</span>' +
      '<button type="button" class="ob-skip" data-act="ob-skip">跳过</button>' +
    '</div>' +
    '<div class="ob-stage">' +
      '<section class="ob-card" data-ob-step="' + step + '" role="dialog" aria-modal="true" aria-label="新手引导">' +
        '<div class="ob-body">' + body + '</div>' +
        '<footer class="ob-foot">' +
          navBack +
          '<span class="tb-sp"></span>' +
          navNext +
        '</footer>' +
      '</section>' +
    '</div>';
}

async function onboardingChooseRoot() {
  const r = await window.api.chooseProjectsRoot();
  if (r.ok) {
    S.state = r.state;
    S.onboarding.error = '';
    render();
    toast('项目根目录已更新');
  } else if (!r.canceled) {
    S.onboarding.error = r.error || '选择目录失败';
    render();
  }
}

async function onboardingLoadDemo(overwrite) {
  S.onboarding.demoBusy = true;
  S.onboarding.demoConfirm = false;
  S.onboarding.error = '';
  render();
  const r = await window.api.loadSampleProjects({ overwrite: !!overwrite });
  S.onboarding.demoBusy = false;
  if (!r.ok) {
    if (r.exists) {
      S.onboarding.demoConfirm = true;
      S.state.demo = Object.assign({}, S.state.demo, { targetDir: r.targetDir, targetExists: true, targetProjects: r.projects || [] });
    } else {
      S.onboarding.error = r.error || '加载示例项目失败';
    }
    render();
    return;
  }
  S.state = r.state;
  S.onboarding.scanned = true;
  render();
  toast('示例项目已加载：' + r.info.count + ' 个');
}

async function onboardingOwnFolder() {
  if (!S.state || !S.state.rootExists) {
    await onboardingChooseRoot();
    if (!S.state || !S.state.rootExists) return;
  }
  await finishOnboarding();
}

async function finishOnboarding() {
  const r = await window.api.completeOnboarding({});
  if (!r.ok) { toast('保存引导状态失败：' + (r.error || '未知错误'), true); return; }
  S.state = r.state;
  S.onboarding.active = false;
  S.onboarding.demoConfirm = false;
  S.onboarding.error = '';
  S.page = S.onboarding.returnTo || 'recent';
  S.selected = null;
  S.detail = null;
  render();
  toast('设置完成，开始使用');
}

function openOnboarding() {
  S.onboarding.returnTo = (S.page === 'onboarding') ? 'recent' : S.page;
  S.onboarding.active = true;
  S.onboarding.step = 1;
  S.onboarding.demoConfirm = false;
  S.onboarding.demoBusy = false;
  S.onboarding.error = '';
  render();
}

async function handleOnboardingAction(act, el) {
  if (act === 'ob-goto') {
    const n = Number(el && el.dataset ? el.dataset.step : 0);
    if (n >= 1 && n <= 4) { S.onboarding.step = n; render(); }
    return;
  }
  if (act === 'ob-next') {
    if (S.onboarding.step < 4) { S.onboarding.step++; render(); }
    return;
  }
  if (act === 'ob-back') {
    if (S.onboarding.step > 1) { S.onboarding.step--; render(); }
    return;
  }
  if (act === 'ob-skip') { await finishOnboarding(); return; }
  if (act === 'ob-choose-root') { await onboardingChooseRoot(); return; }
  if (act === 'ob-load-demo') { await onboardingLoadDemo(false); return; }
  if (act === 'ob-demo-overwrite') { await onboardingLoadDemo(true); return; }
  if (act === 'ob-demo-cancel') { S.onboarding.demoConfirm = false; render(); return; }
  if (act === 'ob-own') { await onboardingOwnFolder(); return; }
  if (act === 'ob-finish') { await finishOnboarding(); return; }
}

/* =====================================================================
   设置（独立页面：页头 + 页内 210px 菜单 + 内容区）
   ===================================================================== */
const SET_SECTIONS = [
  { key: 'root', label: '项目根目录', ic: 'folder' },
  { key: 'defaults', label: '默认值', ic: 'sliders' },
  { key: 'plugins', label: '软件与插件', ic: 'layout' },
  { key: 'rules', label: '规则模板', ic: 'list' },
  { key: 'about', label: '关于', ic: 'info' }
];

function currentSettingsSection() {
  return SET_SECTIONS.some(s => s.key === S.settingsSection) ? S.settingsSection : 'root';
}

function settingsBackLabel() {
  const back = S.settingsReturnPage;
  if (back === 'all') return '全部项目';
  if (back === 'detail') return '项目详情';
  return '最近改动';
}

function settingsNavHtml(key) {
  return SET_SECTIONS.map(s => {
      const on = s.key === key;
      return '<button type="button" class="setnav-i' + (on ? ' is-on' : '') + '" data-setnav="' + s.key + '"' +
        (on ? ' aria-current="page"' : '') + '>' + icon(s.ic, 16) + '<span>' + s.label + '</span></button>';
    }).join('') +
    '<div class="setnav-foot">' + icon('info', 13) + '<span>项目规范助手<br>v' + esc((S.state && S.state.version) || '') + '</span></div>';
}

function renderSettings() {
  const st = S.state;
  const key = currentSettingsSection();
  S.settingsSection = key;
  // 设置页只保留内容区标题（如「项目根目录」）；顶部只有返回按钮，不再有第二层「设置」标题。
  main.innerHTML = '<div class="page page-settings" data-set-section="' + esc(key) + '">' +
    '<div class="setbar">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="back-from-settings" title="返回' + esc(settingsBackLabel()) + '">' +
        icon('back', 15) + '<span>返回' + esc(settingsBackLabel()) + '</span></button>' +
    '</div>' +
    '<div class="setwrap">' +
      '<nav class="setnav" aria-label="设置分项">' + settingsNavHtml(key) + '</nav>' +
      '<div class="setscroll"><div class="setmain">' + settingsPanelHtml(st, key) + '</div></div>' +
    '</div>' +
  '</div>';
}

/* 子项切换只替换右侧内容，不重建整页。 */
function renderSettingsPanel() {
  const st = S.state;
  if (!st) return;
  const key = currentSettingsSection();
  S.settingsSection = key;
  const page = main.querySelector('.page-settings');
  if (!page) { renderSettings(); return; }
  page.dataset.setSection = key;
  const panel = page.querySelector('.setmain');
  if (panel) panel.innerHTML = settingsPanelHtml(st, key);
  const scroll = page.querySelector('.setscroll');
  if (scroll) scroll.scrollTop = 0;
  page.querySelectorAll('.setnav-i').forEach(btn => {
    const on = btn.dataset.setnav === key;
    btn.classList.toggle('is-on', on);
    if (on) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

async function selectSettingsSection(key, persist) {
  const valid = SET_SECTIONS.some(s => s.key === key) ? key : 'root';
  if (S.page !== 'settings') S.settingsReturnPage = S.page;
  S.settingsSection = valid;
  S.settingsDemoConfirm = false;
  S.defaultsDraft = null;
  if (S.page !== 'settings') {
    S.page = 'settings';
    render();
  } else {
    renderSettingsPanel();
  }
  if (persist) {
    try { await window.api.setSettingsSection(valid); } catch (e) {}
  }
}

function settingsPanelHtml(st, key) {
  if (key === 'root') return settingsRootHtml(st);
  if (key === 'defaults') return settingsDefaultsHtml(st);
  if (key === 'plugins') return settingsPluginsHtml(st);
  if (key === 'rules') return settingsRulesHtml(st);
  return settingsAboutHtml(st);
}

function settingsRootHtml(st) {
  const demo = st.demo || {};
  let demoBox = '';
  if (S.settingsDemoConfirm) {
    demoBox = '<div class="ob-confirm setdemo-confirm">' + icon('alert', 15) +
      '<div><b>示例项目已存在</b><span>位置：<span class="mono">' + esc(demo.targetDir || '') + '</span>。覆盖会替换该目录下的示例内容。</span></div>' +
      '<span class="tb-sp"></span>' +
      '<button type="button" class="btn btn-default btn-sm" data-act="demo-overwrite">覆盖</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="demo-cancel">取消</button></div>';
  }
  return '<section class="setpanel" data-set-panel="root">' +
    '<div class="setpanel-h"><div><div class="setpanel-title">项目根目录</div>' +
      '<div class="setpanel-desc">所有符合命名规则的项目文件夹都放在这里；软件只读该目录，写操作也限制在其中</div></div>' +
      '<div class="setpanel-acts">' +
        btn('重新扫描', { cls: 'btn-ghost btn-sm', icon: 'refresh', dataAct: 'rescan' }) +
        btn('加载示例项目', { cls: 'btn-default btn-sm', icon: 'folderOpen', dataKey: 'load-demo' }) +
      '</div></div>' +
    '<div class="formrow"><label>当前路径</label><div class="formctl">' +
      '<div class="input mono input-path" title="' + esc(st.root || '') + '">' + icon('folder', 14) + '<span class="path-v">' + esc(st.root || '（未配置）') + '</span>' +
      (st.rootExists ? '<span class="status status-ok">' + icon('check', 12) + '存在</span>' : '<span class="status status-miss">' + icon('alert', 12) + '不存在</span>') +
      '</div>' +
      btn('更改项目根目录', { cls: 'btn-default btn-sm', icon: 'folderOpen', dataKey: 'choose-root' }) +
      '</div></div>' +
    (!st.rootExists ? '<div class="formrow"><label>状态</label><div class="formctl"><div class="notice-err">' +
      icon('alert', 14) + '<span>' + (st.root ? '根目录「' + esc(st.root) + '」不存在或无法访问。' : '尚未配置项目根目录。') +
      '重新选择后会自动扫描；备注、标记与改名只对当前根目录内的项目生效。</span></div></div></div>' : '') +
    '<div class="formrow"><label>配置文件</label><div class="formctl">' +
      '<div class="input mono input-path" title="' + esc(st.configPath || '') + '">' + icon('file', 14) + '<span class="path-v">' + esc(st.configPath || '—') + '</span></div>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="copy" data-path="' + esc(st.configPath || '') + '" title="复制配置文件路径">' + icon('copy', 14) + '<span>复制路径</span></button>' +
      btn('在文件夹中显示', { cls: 'btn-ghost btn-sm', icon: 'folderOpen', dataKey: 'reveal-config' }) +
      '</div></div>' +
    '<div class="formrow demo-loc-row" data-demo-loc><label>示例项目位置</label><div class="formctl">' +
      '<div class="input mono input-path demo-path" title="' + esc(demo.targetDir || '') + '">' + icon('folder', 14) +
        '<span class="path-v" data-demo-dir>' + esc(demo.targetDir || '—') + '</span></div>' +
      '<span class="demo-badge">' + esc(demo.destLabel || '') + '</span>' +
      (demo.targetExists ? '<span class="status status-ok">' + icon('check', 12) + '已存在 ' + demo.targetCount + ' 个</span>' : '<span class="status status-empty">尚未加载</span>') +
      '<button type="button" class="btn btn-default btn-sm" data-act="open-folder" data-path="' + esc(demo.targetDir || '') + '">' + icon('folderOpen', 14) + '<span>打开所在文件夹</span></button>' +
      '</div></div>' +
    demoBox +
    '<div class="rules setrules">' +
      '<div class="rule"><span class="rule-k">命名规则</span><span class="rule-v mono">P001_20261201_客户_项目名</span></div>' +
      '<div class="rule"><span class="rule-k">文件夹格式</span><span class="rule-v mono">' + esc((st.rules && st.rules.folderTemplate) || '{ID}_{DATE}_{CLIENT}_{PROJECT}') + '</span></div>' +
      '<div class="rule"><span class="rule-k">说明</span><span class="rule-v">编号_日期_客户_项目名。不符合这个命名的文件夹不会显示在列表里。</span></div>' +
      '<div class="rule"><span class="rule-k">示例项目</span><span class="rule-v">' + (demo.sourceExists
        ? '内置 ' + demo.sourceCount + ' 个示例，可一键加载'
        : '未找到内置示例资源') + '</span></div>' +
    '</div>' +
    '<details class="setadv">' +
      '<summary>高级 / 诊断</summary>' +
      '<div class="rules setrules">' +
        '<div class="rule"><span class="rule-k">放置规则</span><span class="rule-v mono">安装目录\\DemoProjects</span></div>' +
        '<div class="rule"><span class="rule-k">回退 1</span><span class="rule-v mono">D:\\ProjectSpecTool\\DemoProjects</span></div>' +
        '<div class="rule"><span class="rule-k">回退 2</span><span class="rule-v mono">用户目录\\ProjectSpecTool\\DemoProjects</span></div>' +
      '</div>' +
    '</details>' +
  '</section>';
}

function settingsDefaultsHtml(st) {
  const draft = S.defaultsDraft || {
    defaultAuthor: (st.config && st.config.defaultAuthor) || '',
    defaultResolution: (st.config && st.config.defaultResolution) || '1080p'
  };
  let opts = ((st.rules && st.rules.defaultResolutions) || ['1080p', '4K', '1080x1920', '2K']).slice();
  if (draft.defaultResolution && opts.indexOf(draft.defaultResolution) < 0) opts.unshift(draft.defaultResolution);
  return '<section class="setpanel" data-set-panel="defaults">' +
    '<div class="setpanel-h"><div><div class="setpanel-title">默认值</div>' +
      '<div class="setpanel-desc">新建与工程改名时自动填入的署名与分辨率，可随时修改</div></div></div>' +
    '<div class="formrow"><label>默认制作人</label><div class="formctl">' +
      '<input id="set-author" class="input input-text ctl-460" type="text" maxlength="40" spellcheck="false" placeholder="例如：凯文" value="' + esc(draft.defaultAuthor) + '">' +
      '</div></div>' +
    '<div class="formrow"><label>默认分辨率</label><div class="formctl">' +
      '<select id="set-resolution" class="input input-select ctl-460">' +
        opts.map(o => '<option value="' + esc(o) + '"' + (o === draft.defaultResolution ? ' selected' : '') + '>' + esc(o) + '</option>').join('') +
      '</select></div></div>' +
    '<div class="formrow"><label></label><div class="formctl">' +
      '<button type="button" class="btn btn-primary" data-act="save-defaults">' + icon('check', 14) + '<span>保存默认值</span></button>' +
      '<span class="muted">用于工程改名时自动填入署名与分辨率标签</span>' +
      '</div></div>' +
  '</section>';
}

function settingsPluginsHtml(st) {
  return '<section class="setpanel" data-plugin-card data-set-panel="plugins">' +
    '<div class="setpanel-h"><div><div class="setpanel-title">软件与插件</div><div class="setpanel-desc">' +
      '检测本机 After Effects / Cinema 4D / Blender，并部署「项目规范助手」插件（SHA-256 校验，覆盖前自动备份）' +
      (st.plugins && st.plugins.overrideEnabled ? ' · 当前为测试重定向模式' : '') + '</div></div>' +
      '<div class="setpanel-acts">' +
        btn('重新检测', { cls: 'btn-ghost btn-sm', icon: 'refresh', dataKey: 'rescan-plugins', disabled: S.pluginBusy }) +
        btn(S.pluginBusy ? '部署中…' : '一键部署全部', { cls: 'btn-primary btn-sm', icon: 'check', dataKey: 'deploy-all', disabled: S.pluginBusy }) +
      '</div></div>' +
    pluginCardBody(st) +
  '</section>';
}

function folderTreeHtml(folders) {
  const rows = [];
  const seen = new Set();
  for (const f of folders || []) {
    const segs = String(f).split(/[\\/]/).filter(Boolean);
    let acc = '';
    segs.forEach((seg, i) => {
      acc = acc ? acc + '\\' + seg : seg;
      if (seen.has(acc)) return;
      seen.add(acc);
      rows.push({ name: seg, depth: i, path: acc });
    });
  }
  return rows.map(row => {
    const top = row.depth === 0;
    return '<div class="rtree-row' + (top ? ' is-top' : '') + '" style="padding-left:' + (8 + row.depth * 16) + 'px">' +
      icon(top ? 'folder' : 'chevronRight', 13) + '<span class="rtree-name mono">' + esc(row.name) + '</span>' +
      '</div>';
  }).join('');
}

function settingsRulesHtml(st) {
  const r = st.rules || {};
  const scan = r.scanRoots || {};
  const scanText = ['PR', 'AE', 'CG'].map(k => {
    const g = scan[k];
    return g ? k + '：' + g.dir + '（' + (g.exts || []).join(' / ') + '）' : '';
  }).filter(Boolean).join('　');
  return '<section class="setpanel" data-set-panel="rules">' +
    '<div class="setpanel-h"><div><div class="setpanel-title">规则模板</div>' +
      '<div class="setpanel-desc">只读展示当前生效的 rules.json；目录树与命名模板用于扫描、结构检查和工程改名</div></div></div>' +
    '<div class="rules setrules">' +
      '<div class="rule"><span class="rule-k">当前方案</span><span class="rule-v mono">' + esc(r.schemeName || '标准后期项目规范') + '</span></div>' +
      '<div class="rule"><span class="rule-k">规则来源</span><span class="rule-v mono">' + esc(r.sourcePath || 'rules.json') + '</span></div>' +
      '<div class="rule"><span class="rule-k">来源说明</span><span class="rule-v">' + esc(r.sourceLabel || '安装包内置 rules.json（只读）') + '</span></div>' +
      '<div class="rule"><span class="rule-k">文件夹格式</span><span class="rule-v mono">' + esc(r.folderTemplate || '{ID}_{DATE}_{CLIENT}_{PROJECT}') + '</span></div>' +
      '<div class="rule"><span class="rule-k">项目编号</span><span class="rule-v mono">' + esc((r.idPrefix || 'P') + ' + ' + (r.idDigits || 3) + ' 位数字') + '</span></div>' +
      '<div class="rule"><span class="rule-k">标准目录</span><span class="rule-v">' + ((r.folders || []).length) + ' 个</span></div>' +
      '<div class="rule"><span class="rule-k">草稿目录</span><span class="rule-v mono">' + esc(r.draftFolderName || '00_测试草稿') + '</span></div>' +
      '<div class="rule"><span class="rule-k">扫描目录</span><span class="rule-v mono">' + esc(scanText || '—') + '</span></div>' +
      '<div class="rule"><span class="rule-k">命名模板</span><span class="rule-v">' + ((r.namingRules || []).length) + ' 套（工程 / 成片 / AI 素材 / 文档）</span></div>' +
    '</div>' +
    '<div class="rtree"><div class="rtree-head">' + icon('list', 14) + '<span>标准目录树</span></div>' + folderTreeHtml(r.folders) + '</div>' +
  '</section>';
}

const UPDATE_STATUS_TITLES = {
  idle: '尚未检查',
  checking: '正在检查更新…',
  'up-to-date': '已是最新版本',
  available: '发现新版本',
  downloading: '正在下载更新',
  downloaded: '下载完成，准备安装',
  error: '检查更新失败',
  unsupported: '当前环境不支持自动更新'
};

function updateStatusLine(u) {
  if (!u) return UPDATE_STATUS_TITLES.idle;
  const v = u.latestVersion ? ' v' + u.latestVersion : '';
  if (u.status === 'available') return '发现新版本' + v;
  if (u.status === 'downloading') return '正在下载' + v + '（' + (u.progress || 0) + '%）';
  if (u.status === 'downloaded') return '下载完成' + v + '，正在退出并自动安装…';
  if (u.status === 'error') return '检查更新失败：' + (u.error || '未知错误');
  if (u.status === 'unsupported') return u.error || UPDATE_STATUS_TITLES.unsupported;
  return UPDATE_STATUS_TITLES[u.status] || UPDATE_STATUS_TITLES.idle;
}

function settingsAboutHtml(st) {
  const u = S.update || (st && st.update) || {};
  const busy = u.status === 'checking' || u.status === 'downloading' || u.status === 'downloaded';
  const lastLabel = u.lastCheckedLabel || '尚未检查（启动后会自动检查一次）';
  const feedLabel = u.feedLabel || 'GitHub · Arnoldkevin/ProjectSpecTool';
  let updateActs = btn('检查更新', { cls: 'btn-default btn-sm', icon: 'refresh', dataAct: 'check-update', disabled: busy });
  if (u.status === 'available') {
    updateActs += btn('下载并安装 v' + esc(u.latestVersion || ''), { cls: 'btn-primary btn-sm', icon: 'download', dataAct: 'download-update' });
  }
  const statusCls = u.status === 'error' ? ' update-err'
    : (u.status === 'available' || u.status === 'downloaded' || u.status === 'up-to-date' ? ' update-ok' : '');
  return '<section class="setpanel" data-set-panel="about">' +
    '<div class="setpanel-h"><div><div class="setpanel-title">关于</div><div class="setpanel-desc">项目规范助手 v3.0 桌面版</div></div>' +
      '<div class="setpanel-acts">' + btn('重新查看引导', { cls: 'btn-default btn-sm', icon: 'restore', dataAct: 'ob-reopen' }) + '</div></div>' +
    '<div class="rules setrules setupdate">' +
      '<div class="rule"><span class="rule-k">当前版本</span><span class="rule-v mono" data-update-current>v' + esc(st.version) + '</span></div>' +
      '<div class="rule"><span class="rule-k">最近检查</span><span class="rule-v mono" data-update-checked>' + esc(lastLabel) + '</span></div>' +
      '<div class="rule"><span class="rule-k">更新状态</span><span class="rule-v' + statusCls + '" data-update-status>' + esc(updateStatusLine(u)) + '</span></div>' +
      '<div class="rule"><span class="rule-k">更新源</span><span class="rule-v mono" data-update-feed>' + esc(feedLabel) + '</span></div>' +
      '<div class="rule"><span class="rule-k">安装方式</span><span class="rule-v">NSIS 安装包增量更新，自动重启；只替换程序文件</span></div>' +
      '<div class="rule"><span class="rule-k">写入范围</span><span class="rule-v">更新不会修改用户设置（config.json），也不会写入任何项目目录</span></div>' +
    '</div>' +
    '<div class="formrow"><label>自动更新</label><div class="formctl">' +
      updateActs +
      '<span class="muted">启动时静默检查一次，失败不打扰；发现新版本才提示，下载完成后自动重启安装</span>' +
    '</div></div>' +
    '<div class="rules setrules">' +
      '<div class="rule"><span class="rule-k">配置文件</span><span class="rule-v mono about-path">' + esc(st.configPath || '—') + '</span></div>' +
      '<div class="rule"><span class="rule-k">说明</span><span class="rule-v">这是你的用户设置文件，不是程序文件。卸载重装程序不会丢失；删除它会恢复出厂设置。</span></div>' +
      '<div class="rule"><span class="rule-k">安全</span><span class="rule-v">所有写路径都校验在项目根目录内，采用原子写入</span></div>' +
    '</div>' +
    '<div class="formrow"><label>配置操作</label><div class="formctl">' +
      btn('在文件夹中显示配置', { cls: 'btn-ghost btn-sm', icon: 'folderOpen', dataKey: 'reveal-config' }) +
      '<span class="muted">示例项目按「安装目录\\DemoProjects → D 盘 → 用户目录」规则放置，不会写入 Program Files</span>' +
    '</div></div>' +
  '</section>';
}

/* ---------------- 自动更新界面 ---------------- */

function renderUpdateBadge() {
  const el = document.getElementById('tb-update');
  if (!el) return;
  const u = S.update;
  const show = !!u && (u.status === 'available' || u.status === 'downloading' || u.status === 'downloaded');
  el.hidden = !show;
  if (!show) { el.innerHTML = ''; return; }
  if (u.status === 'available') {
    el.innerHTML = icon('download', 13) + '<span>发现新版本 v' + esc(u.latestVersion) + '</span>';
  } else if (u.status === 'downloading') {
    el.innerHTML = icon('download', 13) + '<span>正在下载更新 ' + (u.progress || 0) + '%</span>';
  } else {
    el.innerHTML = icon('check', 13) + '<span>更新已下载，重启安装</span>';
  }
  el.title = '打开「设置 → 关于」查看更新';
}

function applyUpdateState(u) {
  if (!u) return;
  S.update = u;
  renderUpdateBadge();
  if (!S.onboarding.active && S.page === 'settings' && S.settingsSection === 'about') renderSettings();
}

async function checkForUpdatesFromUi() {
  S.update = Object.assign({}, S.update || {}, { status: 'checking' });
  renderUpdateBadge();
  if (!S.onboarding.active && S.page === 'settings' && S.settingsSection === 'about') renderSettings();
  const r = await window.api.checkForUpdates();
  if (r && r.state) S.update = r.state;
  if (r && !r.ok) toast('检查更新失败：' + (r.error || '未知错误'), true);
  else if (r && r.state) {
    if (r.state.status === 'up-to-date') toast('已是最新版本 v' + r.state.currentVersion);
    else if (r.state.status === 'available') toast('发现新版本 v' + r.state.latestVersion);
    else if (r.state.status === 'error') toast('检查更新失败：' + (r.state.error || '未知错误'), true);
    else if (r.state.status === 'unsupported') toast(r.state.error || '当前环境不支持自动更新', true);
  }
  renderUpdateBadge();
  if (!S.onboarding.active && S.page === 'settings' && S.settingsSection === 'about') renderSettings();
}

async function downloadUpdateFromUi() {
  if (!S.update || S.update.status !== 'available') return;
  toast('开始下载更新 v' + (S.update.latestVersion || '') + '…');
  const r = await window.api.downloadUpdate();
  if (r && r.state) S.update = r.state;
  if (r && !r.ok) toast('下载更新失败：' + (r.error || '未知错误'), true);
  renderUpdateBadge();
  if (!S.onboarding.active && S.page === 'settings' && S.settingsSection === 'about') renderSettings();
}

async function settingsLoadDemo(overwrite) {
  const r = await window.api.loadSampleProjects({ overwrite: !!overwrite });
  if (!r.ok) {
    if (r.exists) {
      S.settingsDemoConfirm = true;
      S.state.demo = Object.assign({}, S.state.demo, {
        targetDir: r.targetDir,
        targetExists: true,
        targetProjects: r.projects || []
      });
      renderSettings();
    } else {
      toast('加载示例项目失败：' + (r.error || '未知错误'), true);
    }
    return;
  }
  S.state = r.state;
  S.settingsDemoConfirm = false;
  S.selected = null;
  S.detail = null;
  renderSettings();
  toast('示例项目已加载：' + r.info.count + ' 个，项目根目录已切换');
}

async function saveDefaultsFromUi() {
  const authorEl = document.getElementById('set-author');
  const resEl = document.getElementById('set-resolution');
  const r = await window.api.saveDefaults({
    defaultAuthor: authorEl ? authorEl.value : '',
    defaultResolution: resEl ? resEl.value : ''
  });
  if (!r.ok) { toast('保存默认值失败：' + (r.error || '未知错误'), true); return; }
  S.state = r.state;
  S.defaultsDraft = null;
  renderSettings();
  toast('默认值已保存');
}

async function clearActiveProject() {
  const r = await window.api.clearActiveProject();
  if (!r.ok) { toast('清除失败：' + (r.error || '未知错误'), true); return; }
  S.state = r.state;
  renderSettings();
  toast('已清除当前激活项目');
}

/* =====================================================================
   软件与插件部署
   ===================================================================== */
function pluginCardBody(st) {
  const pl = (st && st.plugins) || { groups: [] };
  const groups = Array.isArray(pl.groups) ? pl.groups : [];
  let html = '';

  if (pl.overrideEnabled) {
    html += '<div class="deploy-note">' + icon('info', 14) +
      '<span>测试重定向模式：所有部署目标都写入 <b class="mono">' + esc(pl.override) +
      '</b>，不会触碰真实 Adobe / Maxon / Blender 安装目录。</span></div>';
  }

  html += '<div class="plist">';
  if (!groups.length) {
    html += '<div class="ptarget ptarget-empty">' + icon('info', 14) + '<span>未检测到可部署的软件。</span></div>';
  }
  for (const g of groups) {
    const gid = g.app || g.label || '';
    html += '<section class="pgroup" data-plugin-group="' + esc(gid) + '">';
    html += '<div class="pgroup-h">' +
      '<span class="pgroup-ic">' + icon('layout', 17) + '</span>' +
      '<span class="pgroup-name">' + esc(g.label) + '</span>' +
      '<span class="pgroup-ver mono">' + esc(g.versionRange) + '</span>' +
      '<span class="tb-sp"></span>' +
      '<span class="pgroup-state ' + (g.detected ? 'is-on' : 'is-off') + '">' +
        (g.detected ? icon('check', 13) + '已检测到 ' + g.targets.length + ' 个安装' : icon('info', 13) + '未检测到安装') + '</span>' +
      '</div>';
    if (!g.detected) {
      html += '<div class="ptarget ptarget-empty">' + icon('info', 14) +
        '<span>未在标准安装位置检测到 ' + esc(g.label) + '，可先安装软件再点「重新检测」。</span></div>';
    }
    for (const t of g.targets) {
      const stCls = t.status === 'current' ? 'plug-ok' : (t.status === 'outdated' ? 'plug-warn' : 'plug-miss');
      const stIcon = t.status === 'current' ? 'check' : (t.status === 'outdated' ? 'alert' : 'dot');
      const actionLabel = t.status === 'current' ? '已是最新' : (t.status === 'outdated' ? '更新' : '安装');
      const disabled = S.pluginBusy || t.status === 'current';
      html += '<div class="ptarget" data-plugin-id="' + esc(t.id) + '" data-plugin-status="' + esc(t.status) + '">' +
        '<span class="p-icon">' + icon('layout', 16) + '</span>' +
        '<span class="p-app">' +
          '<span class="p-name">' + esc(t.name || g.label) + '</span>' +
          '<span class="p-ver mono" title="' + esc(t.targetFile) + '">' + esc(t.installPath || t.targetDir) + '</span>' +
        '</span>' +
        '<span class="p-status">' +
          '<span class="plug-status ' + stCls + '">' + icon(stIcon, 12) + esc(t.statusText) + '</span>' +
          btn(actionLabel, { cls: 'btn-default btn-sm', dataDeployId: t.id, disabled }) +
        '</span>' +
      '</div>';
    }
    html += '</section>';
  }
  html += '</div>';

  if (S.pluginBusy && S.pluginProgress) {
    const p = S.pluginProgress;
    const total = p.total || 0;
    const done = Math.min(p.done || 0, total || 0);
    const pct = total ? Math.max(6, Math.round(done / total * 100)) : 8;
    const label = p.phase === 'elevate'
      ? '正在请求管理员权限…'
      : (p.phase === 'done'
        ? '部署完成，正在刷新状态…'
        : ('正在部署 ' + Math.min(done + 1, total) + '/' + total + (p.label ? '：' + p.label : '')));
    html += '<div class="deploy-progress" data-plugin-progress="' + esc(p.phase || '') + '">' +
      '<div class="dp-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="dp-text">' + esc(label) + '</div>' +
      '</div>';
  }

  if (S.pluginResults) html += pluginResultsHtml(S.pluginResults);
  return html;
}

function pluginResultsHtml(res) {
  const results = Array.isArray(res.results) ? res.results : [];
  let html = '<div class="deploy-results" data-plugin-results>';
  if (res.cancelled) {
    html += '<div class="deploy-banner deploy-banner-warn">' + icon('alert', 14) +
      '<span>' + esc(res.error || '已取消，未做任何修改') + '</span></div>';
  } else if (res.error && !results.length) {
    html += '<div class="deploy-banner deploy-banner-err">' + icon('alert', 14) +
      '<span>' + esc(res.error) + '</span></div>';
  }
  const okN = results.filter(r => r.status === 'ok').length;
  const skipN = results.filter(r => r.status === 'skipped').length;
  const cancelN = results.filter(r => r.status === 'cancelled').length;
  const errN = results.filter(r => r.status !== 'ok' && r.status !== 'skipped' && r.status !== 'cancelled').length;
  html += '<div class="dr-title">部署结果' +
    '<span class="dr-sum">成功 ' + okN + ' · 已是最新 ' + skipN + ' · 失败 ' + errN +
    (cancelN ? ' · 已取消 ' + cancelN : '') + '</span></div>';
  for (const r of results) {
    const cls = r.status === 'ok' ? 'dr-ok' : (r.status === 'skipped' ? 'dr-skip' : 'dr-err');
    const tag = r.status === 'ok' ? '成功' : (r.status === 'skipped' ? '已是最新' : (r.status === 'cancelled' ? '已取消' : '失败'));
    html += '<div class="dr-row ' + cls + '" data-result-id="' + esc(r.id || '') + '" data-result-status="' + esc(r.status || '') + '">' +
      '<span class="dr-tag">' + tag + '</span>' +
      '<span class="dr-name">' + esc((r.appLabel || r.app || '') + ' · ' + (r.name || '')) + '</span>' +
      '<span class="dr-msg">' + esc(r.message || '') +
        (r.targetFile ? '<span class="dr-path mono">目标：' + esc(r.targetFile) + '</span>' : '') +
        (r.backupPath ? '<span class="dr-path mono">备份：' + esc(r.backupPath) + '</span>' : '') +
      '</span>' +
    '</div>';
  }
  html += '</div>';
  return html;
}

async function refreshPluginStatus(force) {
  try {
    const r = await window.api.getPluginStatus(!!force);
    if (!r.ok) { toast('检测失败：' + (r.error || '未知错误'), true); return; }
    if (S.state) S.state.plugins = r.state;
    if (S.page === 'settings') renderSettings();
  } catch (e) {
    toast('检测失败：' + (e && e.message || e), true);
  }
}

async function deployPluginTargets(ids) {
  if (S.pluginBusy) return;
  S.pluginBusy = true;
  S.pluginResults = null;
  S.pluginProgress = { phase: 'start', done: 0, total: 0 };
  if (S.page === 'settings') renderSettings();
  let res;
  try {
    res = await window.api.deployPlugins({ ids });
  } catch (e) {
    res = { ok: false, error: '部署失败：' + (e && e.message || e), results: [] };
  }
  S.pluginBusy = false;
  S.pluginProgress = null;
  S.pluginResults = res;
  if (res && res.state && S.state) S.state.plugins = res.state;
  else await refreshPluginStatus(true);
  if (S.page === 'settings') renderSettings();
  if (res && res.cancelled) toast(res.error || '已取消，未做任何修改', true);
  else if (res && res.ok) toast('插件部署完成');
  else if (res && res.error) toast(res.error, true);
  else toast('插件部署完成');
}

/* =====================================================================
   空态
   ===================================================================== */
function emptyState(title, desc, ic) {
  return '<div class="empty">' +
    '<span class="empty-ic">' + icon(ic || 'info', 40) + '</span>' +
    '<div class="empty-title">' + esc(title) + '</div>' +
    '<div class="empty-desc">' + esc(desc) + '</div>' +
  '</div>';
}

/* =====================================================================
   事件委托
   ===================================================================== */
main.addEventListener('click', async (e) => {
  // 引导进行中：只响应引导按钮，避免误触主界面。
  if (S.onboarding.active) {
    const ob = e.target.closest('[data-act]');
    if (ob && ob.dataset.act && ob.dataset.act.indexOf('ob-') === 0) {
      await handleOnboardingAction(ob.dataset.act);
    }
    return;
  }

  // 设置页侧栏分项
  const setnav = e.target.closest('[data-setnav]');
  if (setnav) {
    await selectSettingsSection(setnav.dataset.setnav, true);
    return;
  }

  // 全部项目 · 按月份分组的折叠标题
  const fold = e.target.closest('[data-fold-month]');
  if (fold) {
    await toggleWallMonth(fold.dataset.foldMonth);
    return;
  }

  const el = e.target.closest('[data-act],[data-key],[data-proj],[data-mark],[data-page],[data-deploy-id]');
  if (!el) return;

  // 行选中（最近改动）
  if (el.classList && el.classList.contains('row') && el.dataset.key && S.page === 'recent') {
    selectRecent(el.dataset.key);
    return;
  }
  // 详情里的工程行
  if (el.classList && el.classList.contains('row') && el.dataset.key && S.page === 'detail') {
    S.detailSelected = el.dataset.key;
    renderDetail();
    return;
  }

  // 项目跳转
  if (el.dataset.proj) {
    openProjectDetail(el.dataset.proj);
    return;
  }

  // 设置页按钮（使用 data-key）
  if (el.dataset.key === 'choose-root') { await chooseProjectsRoot(); return; }
  if (el.dataset.key === 'reveal-config') { await window.api.revealConfig(); return; }
  if (el.dataset.key === 'rescan') { await loadState(); toast('已重新扫描'); return; }
  if (el.dataset.key === 'rescan-plugins') { await refreshPluginStatus(true); toast('已重新检测插件状态'); return; }
  if (el.dataset.key === 'deploy-all') { await deployPluginTargets('all'); return; }
  if (el.dataset.key === 'load-demo') { await settingsLoadDemo(false); return; }
  if (el.dataset.deployId) { await deployPluginTargets([el.dataset.deployId]); return; }

  // 标记三选（点击切换，再次点击取消）
  if (el.dataset.mark && el.classList.contains('is-pick')) {
    toggleMark(inspectorItem(), el.dataset.mark);
    return;
  }

  // 操作
  const act = el.dataset.act;
  if (act === 'close-insp') { S.renaming = null; S.selected = null; renderRecent(); return; }
  if (act === 'rescan') { await loadState(); toast('已重新扫描'); return; }
  if (act === 'back') { S.page = 'all'; S.detail = null; S.renaming = null; S.detailSelected = null; render(); return; }
  if (act === 'open-file') { const r = await window.api.openFile(el.dataset.path); if (!r.ok) toast('打开失败：' + r.error, true); return; }
  if (act === 'open-folder') { const r = await window.api.openFolder(el.dataset.path); if (!r.ok) toast('打开失败：' + r.error, true); return; }
  if (act === 'reveal-config') { await window.api.revealConfig(); return; }
  if (act === 'choose-root') { await chooseProjectsRoot(); return; }
  if (act === 'show-in-folder') { const r = await window.api.showInFolder(el.dataset.path); if (r && !r.ok) toast('打开失败：' + r.error, true); return; }
  if (act === 'goto-all') { S.page = 'all'; S.detail = null; render(); return; }
  if (act === 'back-from-settings') {
    const back = S.settingsReturnPage;
    S.page = (back === 'all' || back === 'detail' || back === 'recent') ? back : 'recent';
    if (S.page === 'detail') { openDetailPage(); return; }
    render();
    return;
  }
  if (act === 'open-detail') { openProjectDetail(el.dataset.proj); return; }
  if (act === 'rename-open') { openRename(inspectorItem()); return; }
  if (act === 'rename-cancel') { cancelRename(); return; }
  if (act === 'rename-confirm') { await confirmRename(inspectorItem()); return; }
  if (act === 'save-defaults') { await saveDefaultsFromUi(); return; }
  if (act === 'clear-active') { await clearActiveProject(); return; }
  if (act === 'demo-overwrite') { await settingsLoadDemo(true); return; }
  if (act === 'demo-cancel') { S.settingsDemoConfirm = false; renderSettings(); return; }
  if (act === 'ob-reopen') { openOnboarding(); return; }
  if (act === 'check-update') { await checkForUpdatesFromUi(); return; }
  if (act === 'download-update') { await downloadUpdateFromUi(); return; }
  if (act === 'copy') {
    window.api.writeClipboard(el.dataset.path);
    toast('已复制路径');
    return;
  }
});

// 引导遮罩层：只响应 ob-* 操作；遮罩外的主界面已设为 inert。
const obLayer = document.getElementById('ob-layer');
if (obLayer) {
  obLayer.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act && act.indexOf('ob-') === 0) {
      e.preventDefault();
      await handleOnboardingAction(act, el);
    }
  });
}

// 双击行 = 打开工程；双击项目行 = 打开项目目录
main.addEventListener('dblclick', async (e) => {
  const row = e.target.closest('.row[data-key]');
  if (row && S.page === 'recent') {
    const it = findRecentByKey(row.dataset.key);
    if (it) await window.api.openFile(it.fullPath);
    return;
  }
  if (row && S.page === 'detail' && S.detailView === 'proj') {
    const it = S.detail.eng.find(x => x.key === row.dataset.key);
    if (it) await window.api.openFile(it.fullPath);
    return;
  }
  const wrow = e.target.closest('.wrow[data-proj], .wcard[data-proj]');
  if (wrow && S.page === 'all') {
    await window.api.openFolder(wrow.dataset.proj);
    return;
  }
});

// 备注编辑：失焦保存；改名输入：实时预览
main.addEventListener('focusout', (e) => {
  if (e.target && e.target.id === 'note-edit') saveNoteFrom(e.target);
});

main.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'rename-input') {
    S.renameDraft = e.target.value;
    scheduleRenamePreview();
  }
  if (e.target && (e.target.id === 'set-author' || e.target.id === 'set-resolution')) {
    const a = document.getElementById('set-author');
    const r = document.getElementById('set-resolution');
    S.defaultsDraft = {
      defaultAuthor: a ? a.value : '',
      defaultResolution: r ? r.value : '1080p'
    };
  }
});

main.addEventListener('keydown', (e) => {
  if (e.target && e.target.id === 'note-edit') {
    if (e.ctrlKey && (e.key === 'Enter' || e.keyCode === 13)) {
      e.preventDefault();
      saveNoteFrom(e.target);
    }
  }
  if (e.target && e.target.id === 'rename-input') {
    if (e.key === 'Enter') { e.preventDefault(); if (!document.getElementById('rename-confirm').disabled) confirmRename(inspectorItem()); }
    else if (e.key === 'Escape') { e.preventDefault(); cancelRename(); }
  }
});

// 顶部三项主导航
document.getElementById('tb-nav').addEventListener('click', async (e) => {
  if (S.onboarding.active) return;
  const navi = e.target.closest('.navi');
  if (!navi) return;
  const p = navi.dataset.page;
  if (p === 'recent') { S.page = 'recent'; S.selected = null; render(); }
  else if (p === 'all') { S.page = 'all'; S.detail = null; render(); }
  else if (p === 'detail') { openDetailPage(); }
});

// 侧栏底部设置入口（像账户入口）：进入独立设置页，记住返回页
const sideSettingsBtn = document.getElementById('side-settings');
if (sideSettingsBtn) {
  sideSettingsBtn.addEventListener('click', () => {
    if (S.onboarding.active) return;
    if (S.page !== 'settings') { S.settingsReturnPage = S.page; S.page = 'settings'; }
    render();
  });
}

// 键盘操作折叠标题（role=button）
main.addEventListener('keydown', (e) => {
  const fold = e.target.closest ? e.target.closest('[data-fold-month]') : null;
  if (!fold) return;
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
    e.preventDefault();
    toggleWallMonth(fold.dataset.foldMonth);
  }
});

// 检查器拖拽分栏：拖动改变宽度，双击恢复默认，宽度持久化到配置
let inspDrag = null;
function setInspectorDomWidth(w) {
  S.inspWidth = w;
  const el = document.getElementById('inspector');
  if (el) el.style.width = w + 'px';
}
main.addEventListener('pointerdown', (e) => {
  const sp = e.target.closest ? e.target.closest('.insp-split') : null;
  if (!sp) return;
  const el = document.getElementById('inspector');
  if (!el) return;
  e.preventDefault();
  inspDrag = { startX: e.clientX, startW: el.getBoundingClientRect().width };
  sp.classList.add('is-drag');
  document.body.classList.add('is-col-resize');
  try { sp.setPointerCapture(e.pointerId); } catch (_) {}
});
main.addEventListener('pointermove', (e) => {
  if (!inspDrag) return;
  const w = Math.max(260, Math.min(560, Math.round(inspDrag.startW - (e.clientX - inspDrag.startX))));
  setInspectorDomWidth(w);
});
async function endInspDrag() {
  if (!inspDrag) return;
  inspDrag = null;
  document.body.classList.remove('is-col-resize');
  const sp = document.querySelector('.insp-split.is-drag');
  if (sp) sp.classList.remove('is-drag');
  try { await window.api.setInspectorWidth(S.inspWidth); } catch (e) {}
}
main.addEventListener('pointerup', endInspDrag);
main.addEventListener('pointercancel', endInspDrag);
main.addEventListener('dblclick', (e) => {
  if (e.target.closest && e.target.closest('.insp-split')) {
    setInspectorDomWidth(380);
    try { window.api.setInspectorWidth(380); } catch (_) {}
  }
});

// 顶部工具栏里的 toggle / seg 通过全局 click 处理（在 main 委托之外，因在 content 内但 main 已覆盖）
// 分页内 seg / toggle 事件
main.addEventListener('click', (e) => {
  // 项目详情：工程类型筛选 / 产出分类筛选
  const ek = e.target.closest('[data-ekind]');
  if (ek && S.page === 'detail') {
    S.detailKind = ek.dataset.ekind;
    S.detailSelected = null;
    renderDetail();
    return;
  }
  const oc = e.target.closest('[data-ocat]');
  if (oc && S.page === 'detail') {
    S.detailOutCat = oc.dataset.ocat;
    renderDetail();
    return;
  }
  const segBtn = e.target.closest('.segseg-i');
  if (segBtn) {
    const parent = segBtn.closest('.segseg');
    const key = segBtn.dataset.key;
    // 最近改动类型筛选
    if (parent && !parent.classList.contains('segseg-lg') && S.page === 'recent') {
      S.recentKind = key;
      renderRecent();
      return;
    }
    // 全部项目 分组方式（默认不分组 / 按月份，选择写入配置）
    if (parent && parent.classList.contains('ph-groupseg') && S.page === 'all') {
      setWallGroupMode(key);
      return;
    }
    // 全部项目 列表/卡片
    if (parent && S.page === 'all' && (key === 'list' || key === 'cards')) {
      S.wallMode = key;
      renderWall();
      return;
    }
    // 项目详情 工程/产出/结构
    if (parent && parent.classList.contains('segseg-lg') && S.page === 'detail') {
      S.detailView = key;
      S.detailSelected = null;
      S.detailQuery = '';
      S.detailKind = 'all';
      S.detailOutCat = 'all';
      renderDetail();
      return;
    }
    return;
  }
  const tg = e.target.closest('.toggle');
  if (tg && tg.dataset.key === 'only-active') {
    S.onlyActive = !S.onlyActive;
    S.selected = null;
    renderRecent();
    return;
  }
});

// 窗口控制
document.getElementById('win-min').addEventListener('click', () => window.api.windowControl('minimize'));
document.getElementById('win-max').addEventListener('click', () => window.api.windowControl('maximize'));
document.getElementById('win-close').addEventListener('click', () => window.api.windowControl('close'));

// 键盘：↑↓ 切换，回车打开，Esc 收起
document.addEventListener('keydown', async (e) => {
  if (S.onboarding.active) return;
  const typing = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA';
  if (S.page === 'recent' && !typing) {
    const items = filteredRecent();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = items.findIndex(it => it.key === S.selected);
      let next = -1;
      if (idx < 0) next = e.key === 'ArrowDown' ? 0 : items.length - 1;
      else next = e.key === 'ArrowDown' ? Math.min(idx + 1, items.length - 1) : Math.max(idx - 1, 0);
      if (items[next]) selectRecent(items[next].key, true);
      return;
    }
    if (e.key === 'Enter' && S.selected) {
      const it = findRecentByKey(S.selected);
      if (it) await window.api.openFile(it.fullPath);
      return;
    }
    if (e.key === 'Escape' && S.selected) { S.selected = null; renderRecent(); return; }
  }
  if (S.page === 'detail' && !typing) {
    if (e.key === 'Escape' && S.detailSelected) { S.detailSelected = null; renderDetail(); return; }
    if (e.key === 'Backspace') { S.page = 'all'; S.detail = null; render(); return; }
  }
});

function selectRecent(key, scroll) {
  S.selected = key;
  renderRecent();
  if (scroll) {
    const row = main.querySelector('.row[data-key="' + CSS.escape(key) + '"]');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }
}

/* =====================================================================
   加载
   ===================================================================== */
async function loadState() {
  const res = await window.api.getState();
  if (!res.ok) {
    main.innerHTML = emptyState('加载失败', res.error || '未知错误', 'alert');
    return;
  }
  S.state = res.state;
  if (res.state.ui && Number.isFinite(Number(res.state.ui.inspectorWidth))) {
    S.inspWidth = Math.max(260, Math.min(560, Number(res.state.ui.inspectorWidth) || 380));
  }
  if (res.state.ui && res.state.ui.wallGroupMode === 'month') S.wallGroup = 'month';
  else if (res.state.ui && res.state.ui.wallGroupMode === 'none') S.wallGroup = 'none';
  if (res.state.ui && Array.isArray(res.state.ui.wallCollapsedMonths)) {
    S.wallCollapsed = res.state.ui.wallCollapsedMonths.slice();
  }
  // 记住上次查看的设置分项，以及上次选中的项目（项目详情顶级入口使用）
  if (res.state.ui && SET_SECTIONS.some(s => s.key === res.state.ui.settingsSection)) {
    S.settingsSection = res.state.ui.settingsSection;
  }
  if (res.state.activeProject && !S.detailPath) S.detailPath = res.state.activeProject.path;
  else if (res.state.config && res.state.config.lastProjectPath && !S.detailPath) S.detailPath = res.state.config.lastProjectPath;
  document.getElementById('tb-ver').textContent = 'v' + res.state.version;
  if (res.state.update) { S.update = res.state.update; renderUpdateBadge(); }
  // 新手引导只看 onboardingCompleted：升级上来的老用户即使已有根目录，也先看一次引导。
  if (!res.state.onboardingCompleted) {
    S.onboarding.active = true;
    S.onboarding.step = 1;
    S.onboarding.returnTo = 'recent';
    S.onboarding.demoConfirm = false;
    S.onboarding.demoBusy = false;
    S.onboarding.error = '';
  }
  render();
  // 启动静默检查可能刚完成，补一次最新更新状态
  if (window.api && typeof window.api.getUpdateState === 'function') {
    window.api.getUpdateState().then((r) => {
      if (r && r.ok) applyUpdateState(r.state);
    }).catch(() => {});
  }
}

window.api.onMaximized((max) => {
  const btn = document.getElementById('win-max');
  if (!btn) return;
  btn.innerHTML = icon(max ? 'restore' : 'square', 13);
  btn.title = max ? '还原' : '最大化';
});

/* 自动更新状态推送（主进程在检查 / 下载 / 完成后广播） */
if (window.api && typeof window.api.onUpdateState === 'function') {
  window.api.onUpdateState((u) => applyUpdateState(u));
}

/* 标题栏更新提示：点击进入 设置 → 关于，并定位到「检查更新」按钮 */
async function goToUpdateCheck() {
  if (S.onboarding.active) return;
  await selectSettingsSection('about', true);
  const focusCheckUpdate = () => {
    const btn = main.querySelector('[data-act="check-update"]');
    if (!btn) return;
    try { btn.scrollIntoView({ block: 'center' }); } catch (e) {}
    try { btn.focus({ preventScroll: true }); } catch (e) {}
    btn.classList.add('is-flash');
    setTimeout(() => btn.classList.remove('is-flash'), 1400);
  };
  requestAnimationFrame(() => requestAnimationFrame(focusCheckUpdate));
}
const tbUpdateBtn = document.getElementById('tb-update');
if (tbUpdateBtn) {
  tbUpdateBtn.addEventListener('click', goToUpdateCheck);
}

// 初始化 titlebar 里的占位图标
document.querySelectorAll('[data-ic]').forEach(el => {
  const size = el.closest('.winbtn') ? 13 : (el.closest('.navi') ? 18 : 16);
  el.innerHTML = icon(el.dataset.ic, size);
});

/* 插件部署进度（主进程推送） */
if (window.api && typeof window.api.onPluginProgress === 'function') {
  window.api.onPluginProgress((p) => {
    if (!S.pluginBusy) return;
    S.pluginProgress = p || null;
    if (S.page === 'settings') renderSettings();
  });
}

/* 截图/测试钩子（仅用于自动化，正常使用不可见） */
window.__pst = {
  hasState: () => !!S.state,
  stateRoot: () => (S.state ? S.state.root : ''),
  stateStats: () => (S.state ? S.state.stats : null),
  stateVersion: () => (S.state ? S.state.version : ''),
  stateProjects: () => (S.state ? S.state.projects : []),
  stateRecent: () => (S.state ? S.state.recent : []),
  stateActive: () => (S.state ? S.state.activeProject : null),
  stateRules: () => (S.state ? S.state.rules : null),
  stateDemo: () => (S.state ? S.state.demo : null),
  stateDefaults: () => (S.state ? {
    defaultAuthor: S.state.config.defaultAuthor,
    defaultResolution: S.state.config.defaultResolution
  } : null),
  firstRun: () => (S.state ? S.state.onboardingCompleted : null),
  onboardingCompleted: () => (S.state ? S.state.onboardingCompleted : null),
  onboardingActive: () => S.onboarding.active,
  onboardingStep: () => S.onboarding.step,
  settingsSection: () => S.settingsSection,
  settingsSectionSaved: () => (S.state && S.state.ui ? S.state.ui.settingsSection : ''),
  settingsMenuCount: () => document.querySelectorAll('.page-settings .setnav-i').length,
  settingsMenuLabels: () => Array.prototype.map.call(document.querySelectorAll('.page-settings .setnav-i'), n => n.textContent.trim()),
  settingsMenuSelected: () => {
    const el = document.querySelector('.page-settings .setnav-i.is-on');
    return el ? el.dataset.setnav : '';
  },
  settingsMenuWidth: () => {
    const el = document.querySelector('.page-settings .setnav');
    return el ? Math.round(el.getBoundingClientRect().width) : -1;
  },
  settingsMenuHasBar: () => {
    const el = document.querySelector('.page-settings .setnav-i.is-on');
    if (!el) return false;
    const cs = getComputedStyle(el, '::before');
    return cs && cs.width === '3px' && cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
  },
  hasSidebar: () => !!document.querySelector('.sidebar, #sidebar'),
  sidebarNavCount: () => document.querySelectorAll('.sidebar .tb-nav .navi').length,
  sidebarNavLabels: () => Array.prototype.map.call(document.querySelectorAll('.sidebar .tb-nav .navi'), n => n.textContent.trim()),
  sidebarNavSelected: () => {
    const el = document.querySelector('.sidebar .tb-nav .navi.is-cur');
    return el ? el.dataset.page : '';
  },
  titlebarHasNav: () => !!document.querySelector('.titlebar .tb-nav'),
  titlebarHasSearch: () => !!document.querySelector('.titlebar .tb-search, .titlebar .tb-kbd'),
  titlebarNavInTitlebar: () => {
    const nav = document.querySelector('.titlebar .tb-nav');
    return !!nav && nav.closest('.titlebar') !== null;
  },
  settingsIsStandalone: () => {
    const page = document.querySelector('.page-settings');
    return !!page && !!page.querySelector('.setnav') && !!page.querySelector('.setmain');
  },
  settingsContentLeft: () => {
    const el = document.querySelector('.page-settings');
    return el ? Math.round(el.getBoundingClientRect().left) : -1;
  },
  settingsMainWidth: () => {
    const el = document.querySelector('.page-settings .setmain');
    return el ? Math.round(el.getBoundingClientRect().width) : -1;
  },
  settingsHasSecondColumn: () => !!document.querySelector('.page-settings .setnav'),
  settingsTitleCount: () => document.querySelectorAll('.page-settings .ph-title, .page-settings .setnav-title, .page-settings .setpanel-title').length,
  settingsContentTitle: () => {
    const el = document.querySelector('.page-settings .setpanel-title');
    return el ? el.textContent.trim() : '';
  },
  settingsBackLabel: () => {
    const el = document.querySelector('[data-act="back-from-settings"]');
    return el ? el.textContent.trim() : '';
  },
  recentHasPagehead: () => !!document.querySelector('.page-recent .pagehead, .page-recent .ph-title'),
  recentToolbarStats: () => document.querySelectorAll('.page-recent .toolbar .phstat').length,
  recentToolbarHasRescan: () => !!document.querySelector('.page-recent .toolbar [data-act="rescan"]'),
  recentToolbarOneRow: () => {
    const t = document.querySelector('.page-recent .toolbar');
    if (!t) return false;
    const kids = t.querySelectorAll('.phstat, .searchbox, .segseg, .toggle, [data-act="rescan"]');
    if (kids.length < 3) return false;
    const tops = Array.prototype.map.call(kids, k => Math.round(k.getBoundingClientRect().top));
    return Math.max.apply(null, tops) - Math.min.apply(null, tops) <= 6;
  },
  theadInfo: () => {
    const el = document.querySelector('.thead');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { h: Math.round(el.getBoundingClientRect().height), bg: cs.backgroundColor, weight: cs.fontWeight, size: cs.fontSize };
  },
  onboardingProgressSets: () => ({
    top: document.querySelectorAll('.ob-progress').length,
    dots: document.querySelectorAll('.ob-dots, .ob-dot').length
  }),
  maxFontWeight: () => {
    let max = 0;
    const els = document.querySelectorAll('body *');
    for (const el of els) {
      if (!el.textContent || !el.textContent.trim()) continue;
      const w = parseInt(getComputedStyle(el).fontWeight, 10) || 0;
      if (w > max) max = w;
    }
    return max;
  },
  recentTimes: () => Array.prototype.map.call(document.querySelectorAll('.page-recent .erow .c-time'), n => n.textContent.trim()),
  selectedKey: () => S.selected,
  detailSelectedKey: () => S.detailSelected,
  pageName: () => S.page,
  detailKind: () => S.detailKind,
  detailOutCat: () => S.detailOutCat,
  inspectorWidth: () => S.inspWidth,
  navItems: () => Array.prototype.map.call(document.querySelectorAll('#tb-nav .navi'), n => (n.dataset.page + ':' + n.textContent.trim())),
  recentGroupCount: () => document.querySelectorAll('.page-recent .gh-t').length,
  wallGroupCount: () => document.querySelectorAll('.page-wall .wall-group').length,
  wallGroupMode: () => S.wallGroup,
  wallCollapsed: () => S.wallCollapsed.slice(),
  wallCollapsedSaved: () => (S.state && S.state.ui && Array.isArray(S.state.ui.wallCollapsedMonths)
    ? S.state.ui.wallCollapsedMonths.slice() : []),
  sidebarSettingsEntry: () => !!document.querySelector('.sidebar #side-settings'),
  sidebarSettingsSelected: () => {
    const el = document.querySelector('.sidebar #side-settings');
    return !!el && el.classList.contains('is-cur');
  },
  sidebarSettingsBottom: () => {
    const side = document.querySelector('.sidebar');
    const btn = document.querySelector('.sidebar #side-settings');
    if (!side || !btn) return false;
    const nav = side.querySelector('.tb-nav');
    return !nav.contains(btn) && btn.getBoundingClientRect().top > nav.getBoundingClientRect().bottom;
  },
  outputCatCount: () => document.querySelectorAll('.page-detail [data-ocat]').length,
  outputRowCats: () => Array.prototype.map.call(document.querySelectorAll('.page-detail .orow'), r => r.dataset.cat),
  engTypeCount: () => document.querySelectorAll('.page-detail [data-ekind]').length,
  renamingKey: () => S.renaming,
  pluginIdle: () => !S.pluginBusy,
  pluginResults: () => S.pluginResults,
  pluginMap: () => {
    const out = {};
    const gs = (S.state && S.state.plugins && S.state.plugins.groups) || [];
    for (const g of gs) for (const t of (g.targets || [])) out[t.id] = t.status;
    return out;
  },
  markedRecentKey: () => {
    if (!S.state) return '';
    for (const g of S.state.recent) for (const it of g.items) if (it.mark) return it.key;
    return '';
  },
  recentGroupTitles: () => Array.prototype.map.call(document.querySelectorAll('.page-recent .gh-t'), n => n.textContent),
  wallGroupTitles: () => Array.prototype.map.call(document.querySelectorAll('.page-wall .gh-t'), n => n.textContent),
  activeBadges: () => document.querySelectorAll('.page-wall .badge-active, .page-detail .badge-active').length,
  async reloadState() { await loadState(); return true; },
  async refreshPlugins() { await refreshPluginStatus(true); return true; },
  async deployPlugins(ids) { await deployPluginTargets(ids); return S.pluginResults; },
  updateState: () => S.update,
  setUpdateState: (u) => { applyUpdateState(u || null); return S.update; },
  async checkUpdate() {
    const r = await window.api.checkForUpdates();
    if (r && r.state) applyUpdateState(r.state);
    return r;
  },
  async downloadUpdate() { return window.api.downloadUpdate(); },
  async apply(spec) {
    if (!spec) return;
    if (spec.page) {
      if (spec.page !== 'settings') S.settingsReturnPage = spec.page;
      S.page = spec.page;
    }
    if ('wallMode' in spec) S.wallMode = spec.wallMode;
    if ('wallGroup' in spec) S.wallGroup = spec.wallGroup === 'month' ? 'month' : 'none';
    if ('wallCollapsed' in spec && Array.isArray(spec.wallCollapsed)) S.wallCollapsed = spec.wallCollapsed.slice();
    if ('recentKind' in spec) S.recentKind = spec.recentKind;
    if ('settingsSection' in spec) S.settingsSection = spec.settingsSection;
    if ('select' in spec) S.selected = spec.select;
    if ('onboardingStep' in spec) {
      S.onboarding.active = true;
      S.onboarding.step = spec.onboardingStep;
    }
    if (spec.onboarding === false) S.onboarding.active = false;
    if ('detailPath' in spec) {
      S.page = 'detail';
      S.detailPath = spec.detailPath;
      const r = await window.api.getProjectDetail(spec.detailPath);
      if (r.ok) S.detail = r.detail;
    }
    if ('detailView' in spec) S.detailView = spec.detailView;
    if ('detailKind' in spec) S.detailKind = spec.detailKind;
    if ('detailOutCat' in spec) S.detailOutCat = spec.detailOutCat;
    if ('inspWidth' in spec) S.inspWidth = spec.inspWidth;
    if ('detailSelected' in spec) S.detailSelected = spec.detailSelected;
    render();
    await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
  }
};

loadState();
