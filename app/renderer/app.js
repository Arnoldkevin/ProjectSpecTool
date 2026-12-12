'use strict';

/* 项目规范助手 v3.0 RC15 渲染层
   结构照 design/prototype v4（240px 侧栏 + 44px 标题栏 + 360px 检查器），
   数据来自主进程真实扫描（window.api.getState / getProjectDetail），
   写入（标记 / 备注 / 改名）全部走主进程校验后落盘。 */

/* =====================================================================
   图标
   ===================================================================== */
var IC = {
  clock:'<circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.8 1.6"/>',
  grid:'<rect x="3.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="3.25" y="11.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="11.25" width="5.5" height="5.5" rx="1.2"/>',
  list:'<path d="M4 6h12M4 10h12M4 14h12"/>',
  sliders:'<path d="M4 6h12M4 10h12M4 14h12"/><circle cx="8" cy="6" r="1.6" fill="var(--surface)"/><circle cx="13" cy="10" r="1.6" fill="var(--surface)"/><circle cx="7" cy="14" r="1.6" fill="var(--surface)"/>',
  star:'<path d="M10 3.5l2 4.1 4.5.6-3.3 3.2.8 4.5-4-2.1-4 2.1.8-4.5L3.5 8.2 8 7.6z"/>',
  layout:'<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M3 8h14M8 8v8"/>',
  info:'<circle cx="10" cy="10" r="7"/><path d="M10 9v4M10 6.6v.1"/>',
  folder:'<path d="M3 6.5A1.5 1.5 0 014.5 5h3l1.5 2h6A1.5 1.5 0 0116.5 8.5v6A1.5 1.5 0 0115 16H4.5A1.5 1.5 0 013 14.5v-8z"/>',
  folderOpen:'<path d="M3 15V6.5A1.5 1.5 0 014.5 5h3l1.5 2h5A1.5 1.5 0 0115.5 8.5V10"/><path d="M3 15l2-5h13l-2 5z"/>',
  file:'<path d="M6 3h5l3 3v11H6z"/><path d="M11 3v3h3"/>',
  copy:'<rect x="7" y="7" width="9" height="9" rx="1.2"/><path d="M13 7V4.5A1.5 1.5 0 0011.5 3h-7A1.5 1.5 0 003 4.5v7A1.5 1.5 0 004.5 13H7"/>',
  refresh:'<path d="M16 10a6 6 0 11-1.8-4.3M16 3.6V7h-3.4"/>',
  external:'<path d="M11 4h5v5M16 4l-7 7M8 5H5.5A1.5 1.5 0 004 6.5v8A1.5 1.5 0 005.5 16h8a1.5 1.5 0 001.5-1.5V12"/>',
  close:'<path d="M5 5l10 10M15 5L5 15"/>',
  check:'<path d="M4.5 10.5l3.5 3.5L15.5 6"/>',
  alert:'<path d="M10 3l7 13H3z"/><path d="M10 8v3.5M10 13.4v.1"/>',
  search:'<circle cx="9" cy="9" r="5.5"/><path d="M13 13l4 4"/>',
  chevronRight:'<path d="M8 5l5 5-5 5"/>',
  back:'<path d="M12 5l-5 5 5 5"/>',
  download:'<path d="M10 3v9M6 8.5l4 4 4-4M4 16h12"/>',
  restore:'<path d="M4 10a6 6 0 106-6 6 6 0 00-4.2 1.7L4 7.5"/><path d="M4 3.5V7.5h4"/>',
  brand:'<rect x="3" y="3" width="14" height="14" rx="4"/><path d="M7 8h6M7 12h4"/>',
  dot:'<circle cx="10" cy="10" r="3.4" style="fill:currentColor;stroke:none"/>'
};
function ic(name, size){
  size = size || 15;
  return '<svg class="ic" style="width:' + size + 'px;height:' + size + 'px" viewBox="0 0 20 20" aria-hidden="true">' + (IC[name] || '') + '</svg>';
}

/* =====================================================================
   工具
   ===================================================================== */
function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
  });
}
function firstLine(s){ return String(s || '').replace(/\r/g, '').split('\n')[0]; }
function dirOf(p){
  var s = String(p || '');
  var i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  return i > 0 ? s.slice(0, i) : s;
}

var KINDS = { AE:'After Effects', PR:'Premiere Pro', C4D:'Cinema 4D', BL:'Blender' };
var MARK_LABEL = { main:'主工程', key:'重点', test:'测试' };
var GROUP_TITLE = { today:'今天', yesterday:'昨天', week:'本周', older:'更早' };
var GROUP_ORDER = ['today','yesterday','week','older'];

var OUT_CATS = [
  { key:'DRAFT',  label:'DRAFT 草稿' },
  { key:'REVIEW', label:'REVIEW 审片' },
  { key:'FINAL',  label:'FINAL 最终交付' },
  { key:'POSTER', label:'POSTER 封面' }
];

var SET_SECTIONS = [
  { key:'root', label:'项目根目录', ic:'folder' },
  { key:'defaults', label:'默认值', ic:'sliders' },
  { key:'plugins', label:'软件与插件', ic:'layout' },
  { key:'rules', label:'规则模板', ic:'list' },
  { key:'about', label:'关于', ic:'info' }
];

var OB_STEPS = [
  { n:1, title:'欢迎使用', desc:'软件能做什么' },
  { n:2, title:'项目根目录', desc:'项目文件夹放在哪里' },
  { n:3, title:'开始使用', desc:'示例项目或自有目录' },
  { n:4, title:'完成', desc:'进入主界面' }
];

/* =====================================================================
   状态
   ===================================================================== */
var S = {
  state: null,
  page: 'recent',
  setting: 'root',
  wallMode: 'list',
  detailView: 'eng',
  detailKind: 'all',
  outCat: 'all',
  inspW: 380,
  detailId: null,
  detailPath: null,
  detail: null,
  selected: null,
  detailSel: null,
  kind: 'all',
  onlyActive: false,
  query: { recent:'', all:'', detail:'' },
  focusQ: null,
  scrollSel: false,
  defaults: { author:'', resolution:'1080p' },
  renaming: null,
  renameDraft: '',
  renamePreview: null,
  renameToken: 0,
  demoConfirm: false,
  obOpen: false,
  obStep: 1,
  obBusy: false,
  obLoaded: false,
  obConfirm: false,
  obError: '',
  pluginBusy: false,
  pluginProgress: null,
  pluginResults: null,
  update: null
};

var main = document.getElementById('main');
var obLayer = document.getElementById('ob-layer');
var toastTimer = null;
var renameTimer = null;
var noteSaveChain = Promise.resolve();

/* =====================================================================
   数据访问
   ===================================================================== */
function st(){ return S.state || { projects:[], recent:[], stats:{}, rules:{}, config:{}, demo:{}, root:'', version:'' }; }
function projects(){ return st().projects || []; }
function projectById(pid){
  var list = projects();
  for (var i = 0; i < list.length; i++) if (list[i].id === pid) return list[i];
  return null;
}
function projectByPath(p){
  var list = projects();
  var key = String(p || '').toLowerCase();
  for (var i = 0; i < list.length; i++) if (String(list[i].path).toLowerCase() === key) return list[i];
  return null;
}
function activeId(){ return st().activeId || ''; }
function activeProject(){ return st().activeProject || null; }

function recentFlat(){
  var out = [];
  (st().recent || []).forEach(function(g){ (g.items || []).forEach(function(it){ out.push(it); }); });
  return out;
}
function countsOfEngs(engs){
  var c = { main:0, key:0, test:0 };
  (engs || []).forEach(function(e){
    if (e.mark === 'main') c.main++;
    else if (e.mark === 'key') c.key++;
    else if (e.mark === 'test') c.test++;
  });
  return c;
}
function normalizeItem(e, p){
  return {
    key: e.key,
    name: e.name,
    fullPath: e.fullPath || e.key,
    relPath: e.relPath,
    dir: e.dir || (String(e.relPath || '').split(/[\\/]/)[0] || ''),
    kind: e.kind,
    mark: e.mark || '',
    note: e.note || '',
    size: e.size,
    sizeLabel: e.sizeLabel || '',
    time: e.time || e.mtimeRel || '',
    modified: e.modified || e.mtimeLabel || '',
    projId: e.projId || (p && p.id) || '',
    projName: e.projName || (p && p.name) || '',
    projPath: e.projPath || (p && p.path) || ''
  };
}
function itemOf(key){
  if (!key) return null;
  var list = recentFlat();
  for (var i = 0; i < list.length; i++) if (list[i].key === key) return normalizeItem(list[i], projectById(list[i].projId));
  if (S.detail && S.detail.eng) {
    for (var j = 0; j < S.detail.eng.length; j++) if (S.detail.eng[j].key === key) return normalizeItem(S.detail.eng[j], S.detail);
  }
  return null;
}
function currentEngKey(){
  return S.page === 'detail' ? S.detailSel : S.selected;
}

/* =====================================================================
   时间分组
   ===================================================================== */
function startOfDay(ms){ var d = new Date(ms); d.setHours(0,0,0,0); return d.getTime(); }
function groupKeyOf(ms){
  var n = Number(ms) || 0;
  if (!n) return 'older';
  var now = Date.now();
  var today = startOfDay(now);
  if (n >= today) return 'today';
  if (n >= today - 86400000) return 'yesterday';
  var d = new Date(today);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (n >= d.getTime()) return 'week';
  return 'older';
}
function groupHint(k){
  return k === 'today' ? '今天修改的工程' : k === 'yesterday' ? '昨天修改的工程'
    : k === 'week' ? '本周一以来' : '更早的工程';
}
function wallGroupHint(k){
  return k === 'today' ? '今天修改的项目' : k === 'yesterday' ? '昨天修改的项目'
    : k === 'week' ? '本周一以来' : '更早的项目';
}
function timeGroupsOf(list, mtimeOf){
  var map = { today:[], yesterday:[], week:[], older:[] };
  list.forEach(function(x){ map[groupKeyOf(mtimeOf ? mtimeOf(x) : x.mtime)].push(x); });
  return GROUP_ORDER.filter(function(k){ return map[k].length > 0; }).map(function(k){
    return { key:k, title:GROUP_TITLE[k], items:map[k] };
  });
}

/* =====================================================================
   小组件
   ===================================================================== */
function avatar(name){
  var c = String(name || '?').trim().charAt(0).toUpperCase();
  return '<span class="avatar">' + esc(c) + '</span>';
}
function avatarLg(name){
  var c = String(name || '?').trim().charAt(0).toUpperCase();
  return '<span class="avatar lg">' + esc(c) + '</span>';
}
function kindTag(k){
  if (!k) return '';
  return '<span class="kind ' + esc(k) + '" title="' + esc(KINDS[k] || '') + '">' + esc(k) + '</span>';
}
function markHtml(m){
  if (m === 'main') return '<span class="mark main">主</span>';
  if (m === 'key') return '<span class="mark key">重</span>';
  if (m === 'test') return '<span class="mark test">测</span>';
  return '<span class="mark none">—</span>';
}
function emptyState(title, desc, iconName){
  return '<div class="empty-state">' + ic(iconName || 'info', 34) +
    '<div class="empty-title">' + esc(title) + '</div>' +
    '<div class="empty-desc">' + esc(desc) + '</div></div>';
}
function toast(msg, isErr){
  var old = document.querySelector('.toast');
  if (old) old.remove();
  var t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ t.remove(); }, 2400);
}
function searchBox(scope, value, placeholder){
  return '<label class="search">' + ic('search', 14) +
    '<input data-q="' + esc(scope) + '" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" aria-label="' + esc(placeholder) + '"></label>';
}
function btn(label, opts){
  opts = opts || {};
  return '<button class="btn' + (opts.cls ? ' ' + opts.cls : '') + '" type="button"' +
    (opts.act ? ' data-act="' + esc(opts.act) + '"' : '') +
    (opts.key ? ' data-key="' + esc(opts.key) + '"' : '') +
    (opts.path ? ' data-path="' + esc(opts.path) + '"' : '') +
    (opts.deployId ? ' data-deploy-id="' + esc(opts.deployId) + '"' : '') +
    (opts.disabled ? ' disabled' : '') + '>' + (opts.icon ? ic(opts.icon, opts.iconSize || 14) : '') + esc(label) + '</button>';
}

/* =====================================================================
   最近改动
   ===================================================================== */
function visibleRecent(){
  var q = S.query.recent.toLowerCase();
  return recentFlat().filter(function(it){
    if (S.kind !== 'all' && it.kind !== S.kind) return false;
    if (S.onlyActive && activeId() && it.projId !== activeId()) return false;
    if (S.onlyActive && !activeId()) return false;
    if (q) {
      var hay = (it.name + ' ' + it.relPath + ' ' + it.note + ' ' + it.projName + ' ' + it.projClient).toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  });
}
function recentRowHtml(it){
  var norm = normalizeItem(it, projectById(it.projId));
  return '<div class="rrow" data-key="' + esc(it.key) + '" aria-selected="' + (S.selected === it.key) + '">' +
    markHtml(it.mark) +
    '<div style="min-width:0">' +
      '<div class="rname" title="' + esc(it.name) + '">' + esc(it.name) + '</div>' +
      '<div class="rnote' + (it.note ? '' : ' is-empty') + '" title="' + esc(it.note ? firstLine(it.note) : '无备注') + '">' + esc(it.note ? firstLine(it.note) : '无备注') + '</div>' +
    '</div>' +
    '<button class="rproj" type="button" data-proj="' + esc(it.projId) + '" title="进入项目详情">' +
      avatar(it.projName) + '<span>' + esc(it.projName) + '</span>' + ic('chevronRight', 12) + '</button>' +
    kindTag(it.kind) +
    '<span class="rtime" title="' + esc(it.modified || '') + '">' + esc(it.time || '') + '</span>' +
  '</div>';
}
function recentView(){
  var rows = visibleRecent();
  var c = countsOfEngs(rows);
  var body = '';
  if (!rows.length) {
    body = emptyState('没有匹配的工程',
      (S.query.recent || S.kind !== 'all' || S.onlyActive)
        ? '当前筛选条件下没有工程文件。清空搜索，或切回「全部」。'
        : '项目根目录下还没有扫描到工程文件。',
      'search');
  } else {
    body = '<div class="thead thead-er thead-flat"><div>标记</div><div>工程</div><div>项目</div><div>类型</div><div>修改时间</div></div>' +
      timeGroupsOf(rows).map(function(g){
        return '<section class="grp"><div class="gh"><span class="gh-t">' + g.title + '</span>' +
          '<span class="gh-d">' + groupHint(g.key) + '</span><span class="ln"></span><span class="n">' + g.items.length + ' 条</span></div>' +
          '<div class="grp-body">' + g.items.map(recentRowHtml).join('') + '</div></section>';
      }).join('') +
      '<div class="stream-end">' + ic('info', 13) + ' 单击选中 · 双击打开 · ↑↓ 切换 · 回车打开 · Esc 收起</div>';
  }

  var pagehead = '<div class="pagehead">' +
    '<div class="ph-txt"><h1 class="ph-title">最近改动</h1>' +
      '<div class="ph-sub">按修改时间汇总全部项目的工程文件</div></div>' +
    '<div class="ph-stats">' +
      '<span class="phstat"><b>' + rows.length + '</b>条改动</span>' +
      '<span class="phstat"><i class="dot main"></i><b>' + c.main + '</b>主工程</span>' +
      '<span class="phstat"><i class="dot key"></i><b>' + c.key + '</b>重点</span>' +
      '<span class="phstat"><i class="dot test"></i><b>' + c.test + '</b>测试</span>' +
    '</div>' +
    '<div class="ph-acts"><button class="btn ghost sm" type="button" data-act="rescan">' + ic('refresh', 14) + '重新扫描</button></div>' +
  '</div>';

  var toolbar = '<div class="toolbar">' +
    searchBox('recent', S.query.recent, '搜索工程名、路径或备注') +
    '<div class="seg" role="group" aria-label="按软件筛选">' +
      [['all','全部'],['AE','AE'],['C4D','C4D'],['BL','BL'],['PR','PR']].map(function(o){
        return '<button type="button" data-seg="kind" data-val="' + o[0] + '" aria-pressed="' + (S.kind === o[0]) + '">' + o[1] + '</button>';
      }).join('') +
    '</div>' +
    '<button class="toggle" type="button" data-act="only-active">' +
      '<span class="sw" role="switch" aria-checked="' + (S.onlyActive ? 'true' : 'false') + '" aria-label="只看当前项目"></span>只看当前项目</button>' +
    '<span class="sp"></span>' +
  '</div>';

  var it = S.selected ? itemOf(S.selected) : null;
  return '<div class="page" data-page="recent" style="--insp-w:' + S.inspW + 'px"><div class="content">' +
    pagehead + toolbar + '<div class="scroll">' + body + '</div>' +
  '</div>' + (it ? '<div class="insp-split" data-act="insp-drag" title="拖动调整检查器宽度，双击恢复默认"></div>' + inspectorHtml(it) : '') + '</div>';
}

/* =====================================================================
   检查器
   ===================================================================== */
function nextName(name){
  var m = String(name).match(/^(.*)_v(\d+)\.([a-z0-9]+)$/i);
  if (!m) return name;
  return m[1] + '_v' + ('0' + (parseInt(m[2], 10) + 1)).slice(-2) + '.' + m[3];
}
function inspectorHtml(it){
  var renaming = S.renaming === it.key;
  var body = '';

  body += '<div class="acts">' +
    '<button class="btn primary block" type="button" data-act="open-file" data-key="' + esc(it.key) + '">' + ic('external', 15) + '打开工程</button>' +
    '<button class="btn" type="button" data-act="show-in-folder" data-path="' + esc(it.fullPath) + '" aria-label="在文件夹中显示" title="在文件夹中显示">' + ic('folderOpen', 16) + '</button>' +
  '</div>';

  body += '<section><div class="field-h">标记<span class="hint">点击切换，再次点击取消</span></div>' +
    '<div class="markpick">' +
      ['main','key','test'].map(function(m){
        return '<button class="mark m-' + m + ' is-pick' + (it.mark === m ? ' is-on' : '') + '" type="button" data-act="mark" data-mark="' + m + '" aria-pressed="' + (it.mark === m) + '">' + MARK_LABEL[m] + '</button>';
      }).join('') +
    '</div></section>';

  body += '<section><div class="field-h">备注<span class="hint" id="note-status">失焦或 Ctrl+Enter 保存</span></div>' +
    '<textarea class="notebox" id="note-edit" data-key="' + esc(it.key) + '" spellcheck="false" placeholder="记录这个工程的用途、进度或注意事项…">' + esc(it.note) + '</textarea></section>';

  body += '<section><div class="field-h">工程改名<span class="hint">按命名规则</span><span class="sp"></span>' +
    '<button class="btn ghost sm" type="button" data-act="' + (renaming ? 'rename-cancel' : 'rename-open') + '">' + ic('file', 13) + (renaming ? '取消' : '重命名') + '</button></div>' +
    (renaming ? renamePanelHtml(it) : '<div class="rename-prev">' + ic('chevronRight', 12) + '<span>' + esc(nextName(it.name)) + '</span></div>') +
  '</section>';

  body += '<section><div class="field-h">完整路径</div>' +
    '<div class="pathbox">' + ic('file', 13) + '<span>' + esc(it.fullPath) + '</span></div>' +
    '<div class="field-row"><span>最后修改 ' + esc(it.time || '') + ' · ' + esc(it.sizeLabel || '') + '</span><span class="sp"></span>' +
      '<button class="btn ghost sm" type="button" data-act="copy" data-path="' + esc(it.fullPath) + '">' + ic('copy', 13) + '复制</button></div>' +
  '</section>';

  body += '<section><dl class="kv">' +
    '<dt>所在目录</dt><dd>' + esc(it.dir || '') + '</dd>' +
    '<dt>工程类型</dt><dd>' + esc(KINDS[it.kind] || it.kind || '') + '</dd>' +
    '<dt>所属项目</dt><dd><button type="button" data-proj="' + esc(it.projId) + '">' + esc(it.projName) + '</button></dd>' +
  '</dl></section>';

  return '<aside class="insp" id="inspector" aria-label="工程检查器">' +
    '<div class="insp-head">' +
      '<div class="insp-eyebrow">' + kindTag(it.kind) + '<span>工程</span><span class="sp"></span>' +
        '<button class="iconbtn" type="button" data-act="close-insp" aria-label="收起检查器" title="收起检查器">' + ic('close', 14) + '</button></div>' +
      '<div class="insp-title">' + esc(it.name) + '</div>' +
      '<button class="insp-proj" type="button" data-proj="' + esc(it.projId) + '" title="进入项目详情">' +
        avatar(it.projName) + '<span>' + esc(it.projName) + '</span>' + ic('chevronRight', 12) + '</button>' +
    '</div>' +
    '<div class="insp-body">' + body + '</div>' +
  '</aside>';
}
function renamePanelHtml(it){
  var p = S.renamePreview || {};
  var preview = p.previewName || '—';
  var err = '';
  if (p && p.error) err = p.error;
  else if (p && p.unchanged) err = '新文件名与当前一致';
  var can = !!(p && p.ok && !p.unchanged);
  return '<div class="renamebox">' +
    '<label class="rename-label" for="rename-input">工程内容名（不含版本号与扩展名）</label>' +
    '<input id="rename-input" class="input mono" type="text" spellcheck="false" autocomplete="off" value="' + esc(S.renameDraft) + '">' +
    '<div class="rename-prev">' + ic('chevronRight', 12) + '<span id="rename-preview">' + esc(preview) + '</span></div>' +
    '<span id="rename-prev-name" hidden>' + esc(preview) + '</span>' +
    '<div class="rename-err' + (err ? ' on' : '') + '" id="rename-err">' + esc(err) + '</div>' +
    '<div class="rename-actions">' +
      '<button class="btn ghost sm" type="button" data-act="rename-cancel">取消</button>' +
      '<button class="btn primary sm" type="button" id="rename-confirm" data-act="rename-confirm"' + (can ? '' : ' disabled') + '>确认重命名</button>' +
    '</div>' +
  '</div>';
}

/* =====================================================================
   全部项目
   ===================================================================== */
function visibleProjects(){
  var q = S.query.all.toLowerCase();
  var list = projects().slice();
  if (q) {
    list = list.filter(function(p){
      return (p.id + ' ' + p.name + ' ' + p.client + ' ' + p.fullName + ' ' + p.path).toLowerCase().indexOf(q) >= 0;
    });
  }
  return list;
}
function wallRowHtml(p){
  var isActive = activeId() && p.id === activeId();
  return '<div class="wrow" data-proj="' + esc(p.id) + '">' +
    '<div class="w-id">' + avatar(p.name) + '<span>' + esc(p.id) + '</span></div>' +
    '<div class="w-name">' + esc(p.name) + '</div>' +
    '<div class="w-client">' + esc(p.client || '—') + '</div>' +
    '<div class="r num">' + p.count + '</div>' +
    '<div class="r w-out">' + p.mainCount + '/' + p.keyCount + '</div>' +
    '<div class="w-mod" title="' + esc(p.mtimeLabel || '') + '">' + esc(p.mtimeRel || '—') + '</div>' +
    '<div>' + (isActive ? '<span class="pill active">● 当前激活</span>' : '') + '</div>' +
    '<div class="w-op">' + ic('chevronRight', 14) + '</div>' +
  '</div>';
}
function wallCardHtml(p){
  var isActive = activeId() && p.id === activeId();
  return '<button class="wcard' + (isActive ? ' is-active' : '') + '" type="button" data-proj="' + esc(p.id) + '">' +
    '<div class="wcard-top">' + avatar(p.name) + '<span class="wcard-id">' + esc(p.id) + '</span>' +
      '<span class="wcard-client">' + esc(p.client || '—') + '</span><span class="sp"></span>' +
      (isActive ? '<span class="pill active">● 当前激活</span>' : '') + '</div>' +
    '<div class="wcard-name">' + esc(p.name) + '</div>' +
    '<div class="wcard-meta"><span>' + p.count + ' 工程</span><i></i><span>' + p.mainCount + ' 主</span><i></i><span>' + p.keyCount + ' 重点</span></div>' +
    '<div class="wcard-foot"><span>' + ic('clock', 12) + esc(p.mtimeRel || '—') + '</span><span class="sp"></span>' +
      '<span class="wcard-go">进入项目' + ic('chevronRight', 12) + '</span></div>' +
  '</button>';
}
function wallView(){
  var list = visibleProjects();
  var stats = st().stats || {};
  var totalEng = stats.totalEng || 0;
  var totalGb = stats.totalSize || '0 B';

  var groups = GROUP_ORDER.map(function(k){
    return { key:k, items:list.filter(function(p){ return groupKeyOf(p.modified) === k; }) };
  }).filter(function(g){ return g.items.length > 0; });

  var body;
  if (!list.length) {
    body = '<div class="scroll">' + emptyState('没有项目',
      '根目录下没有符合 编号_日期_客户_项目名 命名的项目文件夹，或搜索无结果。', 'folder') + '</div>';
  } else if (S.wallMode === 'cards') {
    body = '<div class="scroll">' + groups.map(function(g){
      return '<section class="wall-group" data-group="' + g.key + '">' +
        '<div class="gh"><span class="gh-t">' + GROUP_TITLE[g.key] + '</span><span class="gh-d">' + wallGroupHint(g.key) + '</span>' +
          '<span class="ln"></span><span class="n">' + g.items.length + ' 个项目</span></div>' +
        '<div class="wall-cards">' + g.items.map(wallCardHtml).join('') + '</div></section>';
    }).join('') + '</div>';
  } else {
    body = '<div class="scroll">' +
      '<div class="thead thead-wall thead-flat"><div>编号</div><div>项目名称</div><div>客户</div><div class="r">工程</div>' +
        '<div class="r">主/重</div><div>最后改动</div><div>状态</div><div></div></div>' +
      groups.map(function(g){
        return '<section class="wall-group" data-group="' + g.key + '">' +
          '<div class="gh"><span class="gh-t">' + GROUP_TITLE[g.key] + '</span><span class="gh-d">' + wallGroupHint(g.key) + '</span>' +
            '<span class="ln"></span><span class="n">' + g.items.length + ' 个项目</span></div>' +
          '<div class="grp-body">' + g.items.map(wallRowHtml).join('') + '</div></section>';
      }).join('') +
    '</div>';
  }

  var pagehead = '<div class="pagehead">' +
    '<div class="ph-txt"><h1 class="ph-title">全部项目</h1>' +
      '<div class="ph-sub">按最近修改时间分组 · 当前激活项目高亮显示</div></div>' +
    '<div class="ph-stats">' +
      '<span class="phstat"><b>' + projects().length + '</b>个项目</span>' +
      '<span class="phstat"><b>' + totalEng + '</b>个工程</span>' +
      '<span class="phstat"><b>' + esc(totalGb) + '</b>工程占用</span>' +
    '</div>' +
    '<div class="ph-acts">' + searchBox('all', S.query.all, '搜索编号 / 项目名 / 路径') +
      '<div class="seg" role="group" aria-label="显示方式">' +
        '<button type="button" data-seg="wall" data-val="list" aria-pressed="' + (S.wallMode === 'list') + '">' + ic('list', 13) + '列表</button>' +
        '<button type="button" data-seg="wall" data-val="cards" aria-pressed="' + (S.wallMode === 'cards') + '">' + ic('grid', 13) + '卡片</button>' +
      '</div>' +
    '</div>' +
  '</div>';

  var active = activeProject();
  var status = '<div class="statusbar"><span>共 ' + projects().length + ' 个项目 · ' + totalEng + ' 个工程</span><span class="sp"></span>' +
    (active ? '<span>当前激活 <b class="mono">' + esc(active.id) + '</b> ' + esc(active.name) + '</span><span>·</span>' : '<span>未激活项目</span><span>·</span>') +
    '<span>双击打开项目目录</span></div>';

  return '<div class="page" data-page="all"><div class="content">' + pagehead + body + status + '</div></div>';
}

/* =====================================================================
   项目详情
   ===================================================================== */
function filteredEngs(p){
  var q = S.query.detail.toLowerCase();
  return (p.eng || []).filter(function(e){
    if (S.detailKind !== 'all' && e.kind !== S.detailKind) return false;
    if (!q) return true;
    return (e.name + ' ' + e.relPath + ' ' + e.note).toLowerCase().indexOf(q) >= 0;
  });
}
function engKindCounts(p){
  var m = { all:(p.eng || []).length, AE:0, C4D:0, BL:0, PR:0 };
  (p.eng || []).forEach(function(e){ m[e.kind] = (m[e.kind] || 0) + 1; });
  return m;
}
function filteredOuts(p){
  var q = S.query.detail.toLowerCase();
  return (p.outputs || []).filter(function(o){
    if (S.outCat !== 'all' && o.category !== S.outCat) return false;
    if (!q) return true;
    return (o.name + ' ' + (o.relDir || '')).toLowerCase().indexOf(q) >= 0;
  });
}
function outCatCounts(p){
  var m = { all:(p.outputs || []).length, DRAFT:0, REVIEW:0, FINAL:0, POSTER:0 };
  (p.outputs || []).forEach(function(o){ m[o.category] = (m[o.category] || 0) + 1; });
  return m;
}
function outCatLabel(k){
  for (var i = 0; i < OUT_CATS.length; i++) if (OUT_CATS[i].key === k) return OUT_CATS[i].label;
  return k;
}
function detailEmptyView(){
  return '<div class="page page-detail" data-page="detail"><div class="content">' +
    '<div class="pagehead"><div class="ph-txt"><h1 class="ph-title">项目详情</h1>' +
      '<div class="ph-sub">查看当前项目的工程、产出与目录结构</div></div></div>' +
    '<div class="detail-empty">' +
      '<span class="empty-ic">' + ic('layout', 30) + '</span>' +
      '<div class="empty-title">还没有选中项目</div>' +
      '<div class="empty-desc">从「全部项目」里选一个项目，或先加载示例项目。点击任意项目都会进入这里。</div>' +
      '<button class="btn primary" type="button" data-act="goto-all">' + ic('grid', 15) + '前往全部项目</button>' +
    '</div>' +
  '</div></div>';
}
function detailView(){
  var p = S.detail;
  if (!p) return detailEmptyView();
  var stats = p.stats || {};
  var dirsTotal = stats.dirsTotal || 0;
  var dirsOk = stats.dirsOk || 0;
  var c = { main:stats.main || 0, key:stats.key || 0, test:stats.test || 0 };
  var cats = outCatCounts(p);
  var kinds = engKindCounts(p);

  var options = projects().map(function(x){
    return '<option value="' + esc(x.id) + '"' + (x.id === p.id ? ' selected' : '') + '>' + esc(x.id + ' · ' + x.name) + '</option>';
  }).join('');

  var projEntry = projectByPath(p.path);
  var header = '<header class="phead"><div class="phead-main">' +
    avatarLg(p.name) +
    '<div class="phead-txt">' +
      '<div class="phead-name">' + esc(p.name) + '</div>' +
      '<div class="phead-id"><span class="mono">' + esc(p.id) + '</span> · ' + esc(p.client || '—') + '</div>' +
      '<button class="phead-path" type="button" data-act="copy" data-path="' + esc(p.path) + '" title="复制项目路径">' +
        ic('folder', 12) + '<span>' + esc(p.path) + '</span>' + ic('copy', 11) + '</button>' +
    '</div>' +
    '<div class="phead-stats">' +
      '<div class="pstat"><span class="n">' + (stats.eng || 0) + '</span><span class="l">工程</span></div>' +
      '<div class="pstat"><span class="n">' + (stats.outputs || 0) + '</span><span class="l">产出</span></div>' +
      '<div class="pstat"><span class="n">' + dirsOk + '/' + dirsTotal + '</span><span class="l">标准目录</span></div>' +
    '</div>' +
    '<div class="phead-acts">' +
      '<label class="phead-switch"><span>切换项目</span><select id="detail-proj-switch" class="input">' + options + '</select></label>' +
      '<button class="btn" type="button" data-act="open-folder" data-path="' + esc(p.path) + '">' + ic('folderOpen', 15) + '打开项目目录</button>' +
    '</div>' +
  '</div>' +
  '<div class="phead-note"><span>' + ic('star', 12) + ' <b>' + c.main + '</b> 主工程 · <b>' + c.key + '</b> 重点 · <b>' + c.test + '</b> 测试</span>' +
    '<span>·</span><span>最后改动 ' + esc((projEntry && projEntry.mtimeRel) || p.modified || '—') + '</span><span>·</span><span class="mono">' + esc(stats.engSize || '0 B') + '</span></div>' +
  '</header>';

  var secbar = '<div class="secbar"><div class="seg" role="tablist">' +
    '<button role="tab" data-dv="eng" aria-selected="' + (S.detailView === 'eng') + '">工程 <span class="n">' + (stats.eng || 0) + '</span></button>' +
    '<button role="tab" data-dv="out" aria-selected="' + (S.detailView === 'out') + '">产出 <span class="n">' + (stats.outputs || 0) + '</span></button>' +
    '<button role="tab" data-dv="struct" aria-selected="' + (S.detailView === 'struct') + '">结构</button>' +
  '</div><span class="sp"></span>' +
  (S.detailView === 'struct'
    ? '<span class="searchmeta">' + ic('clock', 13) + '按规则模板检查目录，只读</span>'
    : searchBox('detail', S.query.detail, S.detailView === 'out' ? '搜索文件名或目录' : '搜索工程名、路径或备注')) +
  '</div>';

  var body = '';
  if (S.detailView === 'eng') {
    var engs = filteredEngs(p);
    var chips = '<div class="phead-filters dchips">' +
      '<button type="button" class="dchip' + (S.detailKind === 'all' ? ' is-on' : '') + '" data-ekind="all">全部<b>' + kinds.all + '</b></button>' +
      ['AE','C4D','BL','PR'].filter(function(k){ return kinds[k] > 0; }).map(function(k){
        return '<button type="button" class="dchip' + (S.detailKind === k ? ' is-on' : '') + '" data-ekind="' + k + '">' + k + '<b>' + kinds[k] + '</b></button>';
      }).join('') + '</div>';
    var groups = timeGroupsOf(engs);
    body = '<div class="pagebody">' + chips + (engs.length ? '<div class="thead thead-eng thead-flat">' +
      '<div>标记</div><div>工程</div><div>类型</div><div>所在目录</div><div class="r">最近修改</div><div class="r">大小</div></div>' +
      groups.map(function(g){
        return '<section class="dgroup"><div class="gh"><span class="gh-t">' + g.title + '</span>' +
          '<span class="ln"></span><span class="n">' + g.items.length + ' 个工程</span></div>' +
          '<div class="grp-body">' + g.items.map(function(e){
            return '<div class="erow" data-key="' + esc(e.key) + '" data-kind="' + esc(e.kind) + '" aria-selected="' + (S.detailSel === e.key) + '">' +
              markHtml(e.mark) +
              '<div style="min-width:0"><div class="rname" title="' + esc(e.name) + '">' + esc(e.name) + '</div>' +
                '<div class="rnote' + (e.note ? '' : ' is-empty') + '" title="' + esc(e.note ? firstLine(e.note) : '无备注') + '">' + esc(e.note ? firstLine(e.note) : '无备注') + '</div></div>' +
              '<div>' + kindTag(e.kind) + '</div>' +
              '<div class="cell-ell muted" style="font-family:var(--mono);font-size:11px" title="' + esc(e.relPath) + '">' + esc(e.relPath) + '</div>' +
              '<div class="mod" title="' + esc(e.modified || '') + '">' + esc(e.time || '') + '</div>' +
              '<div class="size">' + esc(e.sizeLabel || '') + '</div>' +
            '</div>';
          }).join('') + '</div></section>';
      }).join('') : emptyState('没有工程', '当前筛选条件下没有工程文件，或该项目下未扫描到工程。', 'search')) + '</div>';
  } else if (S.detailView === 'out') {
    var outs = filteredOuts(p);
    var tabs = '<div class="outtabs">' +
      '<button type="button" class="ocat-tab' + (S.outCat === 'all' ? ' is-on' : '') + '" data-ocat="all">全部<b>' + cats.all + '</b></button>' +
      OUT_CATS.map(function(cc){
        return '<button type="button" class="ocat-tab ocat-tab-' + cc.key + (S.outCat === cc.key ? ' is-on' : '') + '" data-ocat="' + cc.key + '">' +
          cc.label + '<b>' + cats[cc.key] + '</b></button>';
      }).join('') + '</div>';
    body = '<div class="pagebody">' + tabs + (outs.length ? '<div class="thead thead-out thead-flat">' +
      '<div>文件</div><div>用途</div><div>修改时间</div><div class="r">大小</div><div></div></div>' +
      outs.map(function(o){
        var cat = o.category;
        return '<div class="orow" data-cat="' + esc(cat) + '" data-key="' + esc(o.key) + '">' +
          '<div class="rname cell-ell" title="' + esc(o.relDir || '') + '">' + esc(o.name) + '</div>' +
          '<div><span class="pill use' + (cat === 'FINAL' ? ' final' : '') + '" title="' + esc(outCatLabel(cat)) + '">' + esc(o.use) + '</span></div>' +
          '<div class="mod" style="text-align:left">' + esc(o.date || '') + '</div>' +
          '<div class="size">' + esc(o.sizeLabel || '') + '</div>' +
          '<div class="oacts"><button class="btn ghost sm" type="button" data-act="open-file-out" data-path="' + esc(o.fullPath) + '">' + ic('external', 13) + '打开</button>' +
            '<button class="btn ghost sm" type="button" data-act="show-in-folder" data-path="' + esc(o.fullPath) + '" title="在文件夹中显示">' + ic('folderOpen', 13) + '</button></div>' +
        '</div>';
      }).join('') : emptyState('没有产出', S.outCat === 'all' ? '该项目下未扫描到成片、小样或封面文件。' : '该分类下没有产出，切换其它分类看看。', 'search')) + '</div>';
  } else {
    var rows = p.structure || [];
    var missing = stats.dirsMissing || 0;
    var missingNames = rows.filter(function(s){ return s.status === 'missing'; }).map(function(s){ return s.name; }).join('、');
    body = '<div class="pagebody" style="padding-top:12px">' +
      '<div class="statsum">' +
        '<div class="ss"><span class="n">' + dirsTotal + '</span><span class="l">标准目录</span></div>' +
        '<div class="ss"><span class="n">' + dirsOk + '</span><span class="l">已有</span></div>' +
        '<div class="ss"><span class="n">' + esc(stats.engSize || '0 B') + '</span><span class="l">工程占用</span></div>' +
        (missing > 0
          ? '<div class="ss alert">' + ic('alert', 13) + '缺 ' + missing + ' 个：' + esc(missingNames) + '</div>'
          : '<div class="ss" style="color:var(--ok);display:flex;align-items:center;gap:6px;font-size:11.5px">' + ic('check', 13) + '目录齐全</div>') +
        '<span class="sp"></span><span class="muted" style="font-size:11.5px">按规则模板检查，只读</span>' +
      '</div>' +
      '<div class="tablewrap">' +
        '<div class="thead thead-struct"><div>标准目录</div><div class="r">文件数</div><div class="r">占用</div><div>状态</div><div></div></div>' +
        rows.map(function(s){
          var pill = s.status === 'ok' ? '<span class="pill ok">正常</span>'
            : s.status === 'empty' ? '<span class="pill blank">空</span>'
            : '<span class="pill miss">缺失</span>';
          return '<div class="srow' + (s.status === 'missing' ? ' missing' : '') + '">' +
            '<div class="sname">' + esc(s.name) + '</div>' +
            '<div class="r num">' + (s.status === 'missing' ? '—' : esc(String(s.count))) + '</div>' +
            '<div class="size">' + (s.status === 'missing' || s.status === 'empty' ? '—' : esc(s.sizeLabel || '')) + '</div>' +
            '<div>' + pill + '</div>' +
            '<div>' + (s.status === 'missing' ? '' : '<button class="btn ghost sm" type="button" data-act="open-folder" data-path="' + esc(s.path) + '">打开</button>') + '</div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  var insp = (S.detailView === 'eng' && S.detailSel) ? inspectorItemForDetail() : null;
  return '<div class="page page-detail" data-page="detail" style="--insp-w:' + S.inspW + 'px"><div class="content">' + header + secbar + body + '</div>' +
    (insp ? '<div class="insp-split" data-act="insp-drag" title="拖动调整检查器宽度，双击恢复默认"></div>' + inspectorHtml(insp) : '') + '</div>';
}
function inspectorItemForDetail(){
  if (!S.detail) return null;
  var engs = S.detail.eng || [];
  for (var i = 0; i < engs.length; i++) if (engs[i].key === S.detailSel) return normalizeItem(engs[i], S.detail);
  return null;
}

/* =====================================================================
   设置
   ===================================================================== */
function currentSettingsSection(){
  for (var i = 0; i < SET_SECTIONS.length; i++) if (SET_SECTIONS[i].key === S.setting) return S.setting;
  return 'root';
}
function settingsView(){
  var key = currentSettingsSection();
  var panel = settingsPanelHtml(key);
  return '<div class="page page-settings" data-page="settings"><div class="setwrap">' +
    '<nav class="setnav" aria-label="设置分节"><div class="setnav-title">设置</div>' +
      SET_SECTIONS.map(function(n){
        return '<button class="setnav-i" type="button" data-set="' + n.key + '" aria-current="' + (n.key === key) + '">' + ic(n.ic, 15) + n.label + '</button>';
      }).join('') +
      '<div class="setnav-foot">' + ic('brand', 14) + '<span>项目规范助手<br><b>v' + esc(st().version || '') + '</b></span></div>' +
    '</nav>' +
    '<div class="setmain">' + panel + '</div>' +
  '</div></div>';
}
function settingsPanelHtml(key){
  if (key === 'defaults') return settingsDefaultsHtml();
  if (key === 'plugins') return settingsPluginsHtml();
  if (key === 'rules') return settingsRulesHtml();
  if (key === 'about') return settingsAboutHtml();
  return settingsRootHtml();
}
function settingsRootHtml(){
  var demo = st().demo || {};
  var confirm = S.demoConfirm
    ? '<div style="padding:12px 14px 0"><div class="ob-confirm">' + ic('alert', 14) +
        '<div><b>示例项目已存在</b><span>位置：<span class="mono">' + esc(demo.targetDir || '') + '</span>。覆盖会替换该目录下的示例内容。</span></div>' +
        '<span class="sp"></span>' +
        '<button class="btn sm" type="button" data-act="demo-overwrite">覆盖</button>' +
        '<button class="btn ghost sm" type="button" data-act="demo-cancel">取消</button></div></div>'
    : '';
  var demoDesc = demo.sourceExists
    ? '内置 ' + demo.sourceCount + ' 个示例，可复制到用户数据目录（' + esc(demo.targetDir || '') + '）'
    : '未找到内置示例资源';
  return '<section class="card">' +
    '<div class="card-h"><div><div class="card-title">项目根目录</div>' +
      '<div class="card-desc">所有符合命名规则的项目文件夹都放在这里；软件只读取该目录，写操作也限制在其中</div></div>' +
      '<div class="card-acts">' +
        '<button class="btn ghost sm" type="button" data-act="rescan">' + ic('refresh', 14) + '重新扫描</button>' +
        '<button class="btn sm" type="button" data-act="load-demo" data-key="load-demo">' + ic('folderOpen', 14) + '加载示例项目</button>' +
      '</div></div>' +
    '<div class="formrow"><div class="k">当前路径</div><div class="formctl">' +
      '<div class="pathinput">' + ic('folder', 13) + '<span>' + esc(st().root || '（未配置）') + '</span><span class="sp"></span>' +
        (st().rootExists ? '<span class="pill ok">' + ic('check', 11) + '存在</span>' : '<span class="pill miss">' + ic('alert', 11) + '不存在</span>') +
      '</div>' +
      '<button class="btn sm" type="button" data-act="choose-root">' + ic('folderOpen', 14) + '更改项目根目录</button>' +
    '</div></div>' +
    '<div class="formrow"><div class="k">配置文件</div><div class="formctl">' +
      '<div class="pathinput">' + ic('file', 13) + '<span>' + esc(st().configPath || '—') + '</span></div>' +
      '<button class="btn ghost sm" type="button" data-act="reveal-config">在文件夹中显示</button>' +
    '</div></div>' +
    confirm +
    '<div class="setrules">' +
      '<div class="sr"><span class="k">命名规则</span><span class="v mono">P001_20261201_客户_项目名</span></div>' +
      '<div class="sr"><span class="k">文件夹格式</span><span class="v mono">' + esc((st().rules && st().rules.folderTemplate) || '{ID}_{DATE}_{CLIENT}_{PROJECT}') + '</span></div>' +
      '<div class="sr"><span class="k">说明</span><span class="v">编号_日期_客户_项目名。不符合这个命名的文件夹不会显示在列表里。</span></div>' +
      '<div class="sr" data-demo-loc><span class="k">示例项目</span><span class="v">' + demoDesc + '</span></div>' +
    '</div>' +
  '</section>';
}
function settingsDefaultsHtml(){
  var cfg = st().config || {};
  var draft = S.defaults || {};
  var author = draft.author != null && draft.author !== '' ? draft.author : (cfg.defaultAuthor || '');
  var res = draft.resolution && draft.resolution !== '' ? draft.resolution : (cfg.defaultResolution || '1080p');
  var opts = ((st().rules && st().rules.defaultResolutions) || ['1080p','4K','1080x1920','2K']).slice();
  if (res && opts.indexOf(res) < 0) opts.unshift(res);
  return '<section class="card">' +
    '<div class="card-h"><div><div class="card-title">默认值</div>' +
      '<div class="card-desc">新建与工程改名时自动填入的署名与分辨率，可随时修改</div></div></div>' +
    '<div class="formrow"><div class="k">默认制作人</div><div class="formctl">' +
      '<input class="input" id="set-author" type="text" maxlength="40" spellcheck="false" placeholder="例如：凯文" value="' + esc(author) + '">' +
    '</div></div>' +
    '<div class="formrow"><div class="k">默认分辨率</div><div class="formctl">' +
      '<select class="input" id="set-resolution">' +
        opts.map(function(o){
          return '<option value="' + esc(o) + '"' + (res === o ? ' selected' : '') + '>' + esc(o) + '</option>';
        }).join('') +
      '</select>' +
    '</div></div>' +
    '<div class="formrow"><div class="k"></div><div class="formctl">' +
      '<button class="btn primary sm" type="button" data-act="save-defaults">' + ic('check', 14) + '保存默认值</button>' +
      '<span class="muted" style="font-size:11.5px">用于工程改名时自动填入署名与分辨率标签</span>' +
    '</div></div>' +
  '</section>';
}
function pluginGroups(){
  var pl = st().plugins || {};
  return Array.isArray(pl.groups) ? pl.groups : [];
}
function pluginStatusLabel(t){
  if (t.status === 'current') return '重新部署';
  if (t.status === 'outdated') return '更新';
  return '安装';
}
function pluginStatusText(t){
  if (t.status === 'current') return '已是最新';
  if (t.status === 'outdated') return '已安装旧版';
  return '未安装';
}
function pluginVersion(name){
  var m = String(name || '').match(/(\d+\.\d+|\d{4})/);
  return m ? m[1] : String(name || '');
}
function settingsPluginsHtml(){
  var pl = st().plugins || {};
  var groups = pluginGroups();
  var override = pl.overrideEnabled
    ? '<div class="notice info" style="margin:0 0 12px">' + ic('info', 14) + '<span>测试重定向模式：所有部署目标写入 <b class="mono">' + esc(pl.override) + '</b>，不会触碰真实软件安装目录。</span></div>'
    : '';
  var cards = groups.map(function(g){
    var detected = !!g.detected;
    var targets = g.targets || [];
    var deployed = detected && targets.some(function(t){ return t.status === 'current'; });
    var paths = targets.length
      ? targets.map(function(t){
          return '<div class="dst" data-plugin-id="' + esc(t.id) + '" data-plugin-status="' + esc(t.status) + '" title="' + esc(t.name || '') + '">' +
            esc(t.installPath || t.targetDir || '') + '　· ' + esc(pluginStatusText(t)) + '</div>';
        }).join('')
      : '<div class="dst">未检测到 ' + esc(g.label) + ' 的安装目录</div>';
    var acts = targets.length
      ? targets.map(function(t){
          return '<button class="btn sm" type="button" data-act="deploy-one" data-deploy-id="' + esc(t.id) + '"' +
            (S.pluginBusy ? ' disabled' : '') + ' title="' + esc(t.name || '') + '">' +
            esc(pluginVersion(t.name) + ' · ' + pluginStatusLabel(t)) + '</button>';
        }).join('') +
        '<button class="btn ghost sm" type="button" data-act="open-folder" data-path="' + esc(targets[0] && (targets[0].installPath || targets[0].targetDir) || '') + '">打开目录</button>'
      : '<button class="btn ghost sm" type="button" data-act="rescan-plugins" data-key="rescan-plugins">重新检测</button>' +
        '<button class="btn ghost sm" type="button" data-act="plugin-help">说明</button>';
    return '<div class="plugin" data-plugin-group="' + esc(g.app || g.label) + '">' +
      '<div class="plugin-top">' + kindTag(g.app) +
        '<div><h3>' + esc(g.label) + '</h3><div class="sub">' + esc(pluginSub(g.app)) + '</div></div>' +
        '<span class="sp"></span><span class="pill ' + (deployed ? 'ok' : 'blank') + '">' + (deployed ? '已部署' : '未部署') + '</span></div>' +
      paths +
      '<div class="plugin-acts" style="flex-wrap:wrap">' + acts + '</div>' +
    '</div>';
  }).join('');

  var logHtml = '';
  if (S.pluginBusy && S.pluginProgress) {
    var p = S.pluginProgress;
    var total = p.total || 0;
    var done = Math.min(p.done || 0, total || 0);
    var pct = total ? Math.max(6, Math.round(done / total * 100)) : 8;
    logHtml = '<div class="deploylog"><div><span class="pill blank">进行中</span><span>' +
      esc(p.phase === 'elevate' ? '正在请求管理员权限…' : '正在部署 ' + Math.min(done + 1, total) + '/' + total + (p.label ? '：' + p.label : '')) +
      '</span><span class="sp"></span><div class="prog"><i style="width:' + pct + '%"></i></div></div></div>';
  } else if (S.pluginResults) {
    var results = S.pluginResults.results || [];
    if (!results.length) {
      logHtml = '<div class="deploylog"><div><span class="pill blank">无</span><span>' + esc(S.pluginResults.error || '没有需要部署的插件目标') + '</span></div></div>';
    } else {
      logHtml = '<div class="deploylog" data-plugin-results>' + results.map(function(r){
        var ok = r.status === 'ok';
        var skip = r.status === 'skipped';
        var label = ok ? '成功' : skip ? '跳过' : (r.status === 'cancelled' ? '已取消' : '失败');
        return '<div data-result-id="' + esc(r.id || '') + '" data-result-status="' + esc(r.status || '') + '">' +
          '<span class="pill ' + (ok ? 'ok' : skip ? 'blank' : 'miss') + '">' + label + '</span>' +
          '<span>' + esc((r.appLabel || r.app || '') + ' · ' + (r.name || '') + ' · ' + (r.message || '')) + '</span>' +
        '</div>';
      }).join('') + '</div>';
    }
  } else {
    logHtml = '<div class="deploylog"><div><span class="pill blank">尚未部署</span><span>本次启动还没有执行部署；点右上角「一键部署全部」开始。</span></div></div>';
  }

  return '<section class="card" data-plugin-card>' +
    '<div class="card-h"><div><div class="card-title">软件与插件</div>' +
      '<div class="card-desc">检测本机 After Effects / Cinema 4D / Blender，并部署「项目规范助手」插件（SHA-256 校验，覆盖前自动备份）</div></div>' +
      '<div class="card-acts">' +
        '<button class="btn ghost sm" type="button" data-act="rescan-plugins" data-key="rescan-plugins"' + (S.pluginBusy ? ' disabled' : '') + '>' + ic('refresh', 14) + '重新检测</button>' +
        '<button class="btn primary sm" type="button" data-act="deploy-all" data-key="deploy-all"' + (S.pluginBusy ? ' disabled' : '') + '>' + ic('check', 14) + (S.pluginBusy ? '部署中…' : '一键部署全部') + '</button>' +
      '</div></div>' +
    override +
    '<div class="plugins">' + (cards || '<div class="notice info">' + ic('info', 14) + '<span>未检测到可部署的软件。</span></div>') + '</div>' +
  '</section>' +
  '<section class="card">' +
    '<div class="card-h"><div><div class="card-title">部署记录</div>' +
      '<div class="card-desc">本次启动的最近一次部署结果</div></div></div>' +
    logHtml +
  '</section>';
}
function pluginSub(app){
  if (app === 'AE') return 'ExtendScript 面板';
  if (app === 'C4D') return 'Python 3 脚本面板';
  if (app === 'Blender') return 'Python 插件';
  return '';
}
function folderTreeHtml(folders){
  var rows = [], seen = {};
  (folders || []).forEach(function(f){
    var segs = String(f).split(/[\\/]/).filter(Boolean);
    var acc = '';
    segs.forEach(function(seg, i){
      acc = acc ? acc + '\\' + seg : seg;
      if (seen[acc]) return;
      seen[acc] = true;
      rows.push({ name:seg, depth:i });
    });
  });
  return rows.map(function(r){
    var top = r.depth === 0;
    return '<div class="rtree-row' + (top ? ' is-top' : '') + '" style="padding-left:' + (14 + r.depth * 16) + 'px">' +
      ic(top ? 'folder' : 'chevronRight', 13) + '<span class="mono">' + esc(r.name) + '</span></div>';
  }).join('');
}
function settingsRulesHtml(){
  var r = st().rules || {};
  var scan = r.scanRoots || {};
  var scanText = ['PR','AE','CG'].map(function(k){
    var g = scan[k];
    return g ? k + '：' + g.dir + '（' + (g.exts || []).join(' / ') + '）' : '';
  }).filter(Boolean).join('　');
  var rows = [
    ['当前方案', r.schemeName || '标准后期项目规范', 'mono'],
    ['规则来源', r.sourcePath || 'rules.json', 'mono'],
    ['来源说明', r.sourceLabel || '安装包内置 rules.json（只读）', ''],
    ['文件夹格式', r.folderTemplate || '{ID}_{DATE}_{CLIENT}_{PROJECT}', 'mono'],
    ['项目编号', (r.idPrefix || 'P') + ' + ' + (r.idDigits || 3) + ' 位数字', 'mono'],
    ['标准目录', ((r.folders || []).length) + ' 个', ''],
    ['草稿目录', r.draftFolderName || '00_测试草稿', 'mono'],
    ['扫描目录', scanText || '—', 'mono'],
    ['命名模板', ((r.namingRules || []).length) + ' 套（工程 / 成片 / AI 素材 / 文档）', '']
  ];
  return '<section class="card">' +
    '<div class="card-h"><div><div class="card-title">规则模板</div>' +
      '<div class="card-desc">只读展示当前生效的 rules.json；目录树与命名模板用于扫描、结构检查和工程改名</div></div></div>' +
    '<div class="setrules">' + rows.map(function(row){
      return '<div class="sr"><span class="k">' + esc(row[0]) + '</span><span class="v ' + row[2] + '">' + esc(row[1]) + '</span></div>';
    }).join('') + '</div>' +
    '<div class="rtree"><div class="rtree-head">' + ic('list', 13) + '<span>标准目录树</span></div>' + folderTreeHtml(r.folders) + '</div>' +
  '</section>';
}
var UPDATE_STATUS = {
  idle:'尚未检查',
  checking:'正在检查更新…',
  'up-to-date':'已是最新版本',
  available:'发现新版本',
  downloading:'正在下载更新',
  downloaded:'下载完成，准备安装',
  error:'检查更新失败',
  unsupported:'当前环境不支持自动更新'
};
function updateState(){ return S.update || st().update || {}; }
function updateStatusText(u){
  if (!u) return UPDATE_STATUS.idle;
  var v = u.latestVersion ? ' v' + u.latestVersion : '';
  if (u.status === 'available') return '发现新版本' + v;
  if (u.status === 'downloading') return '正在下载' + v + '（' + (u.progress || 0) + '%）';
  if (u.status === 'downloaded') return '下载完成' + v + '，重启后安装';
  if (u.status === 'error') return '检查更新失败：' + (u.error || '未知错误');
  if (u.status === 'unsupported') return u.error || UPDATE_STATUS.unsupported;
  return UPDATE_STATUS[u.status] || UPDATE_STATUS.idle;
}
function settingsAboutHtml(){
  var u = updateState();
  var busy = u.status === 'checking' || u.status === 'downloading' || u.status === 'downloaded';
  var statusText = updateStatusText(u);
  var statusCls = (u.status === 'available' || u.status === 'downloaded' || u.status === 'up-to-date') ? 'ok'
    : u.status === 'error' ? 'err' : '';

  var acts = '<button class="btn sm" type="button" data-act="check-update"' + (busy ? ' disabled' : '') + '>' + ic('refresh', 14) + '检查更新</button>';
  if (u.status === 'available') acts += '<button class="btn primary sm" type="button" data-act="download-update">' + ic('download', 14) + '下载并安装 v' + esc(u.latestVersion || '') + '</button>';
  if (u.status === 'downloaded') acts += '<button class="btn primary sm" type="button" data-act="restart-install">' + ic('restore', 14) + '重启并安装</button>';
  if (u.status === 'downloading') {
    acts += '<div class="prog"><i style="width:' + (u.progress || 0) + '%"></i></div><span class="muted mono">' + (u.progress || 0) + '%</span>';
  }

  return '<section class="card" data-set-panel="about">' +
    '<div class="card-h"><div><div class="card-title">关于</div><div class="card-desc">项目规范助手 v3.0 桌面版</div></div>' +
      '<div class="card-acts"><button class="btn sm" type="button" data-act="ob-reopen">' + ic('restore', 14) + '重新查看引导</button></div></div>' +
    '<div class="setrules">' +
      '<div class="sr"><span class="k">当前版本</span><span class="v mono" data-update-current>v' + esc(st().version || '') + '</span></div>' +
      '<div class="sr"><span class="k">最近检查</span><span class="v mono" data-update-checked>' + esc(u.lastCheckedLabel || '尚未检查（启动后会自动检查一次）') + '</span></div>' +
      '<div class="sr"><span class="k">更新状态</span><span class="v ' + statusCls + '" data-update-status>' + esc(statusText) + '</span></div>' +
      '<div class="sr"><span class="k">更新源</span><span class="v mono" data-update-feed>' + esc(u.feedLabel || 'GitHub · Arnoldkevin/ProjectSpecTool') + '</span></div>' +
      '<div class="sr"><span class="k">安装方式</span><span class="v">NSIS 安装包增量更新，自动重启；只替换程序文件</span></div>' +
      '<div class="sr"><span class="k">写入范围</span><span class="v">更新不会修改用户设置（config.json），也不会写入任何项目目录</span></div>' +
    '</div>' +
    '<div class="formrow"><div class="k">自动更新</div><div class="formctl">' + acts +
      '<span class="muted" style="font-size:11.5px">启动时静默检查一次，失败不打扰；发现新版本才提示</span></div></div>' +
    '<div class="setrules">' +
      '<div class="sr"><span class="k">配置文件</span><span class="v mono">' + esc(st().configPath || '—') + '</span></div>' +
      '<div class="sr"><span class="k">说明</span><span class="v">这是你的用户设置文件，不是程序文件。卸载重装程序不会丢失；删除它会恢复出厂设置。</span></div>' +
      '<div class="sr"><span class="k">安全</span><span class="v">所有写路径都校验在项目根目录内，采用原子写入</span></div>' +
    '</div>' +
    '<div class="formrow"><div class="k">配置操作</div><div class="formctl">' +
      '<button class="btn ghost sm" type="button" data-key="reveal-config">' + ic('folderOpen', 14) + '在文件夹中显示配置</button>' +
      '<span class="muted" style="font-size:11.5px">示例项目会复制到用户数据目录，不会写入 Program Files</span></div></div>' +
  '</section>';
}

/* =====================================================================
   首次启动引导
   ===================================================================== */
function obBody(){
  var s = S.obStep;
  var root = st().root || '';
  var exists = !!st().rootExists;
  if (s === 1) {
    return '<span class="ob-badge">' + ic('brand', 13) + '首次使用</span>' +
      '<h1 class="ob-h1">把后期项目收拾得<br>明明白白</h1>' +
      '<p class="ob-lead">项目规范助手会把项目文件夹里的 After Effects、Cinema 4D、Premiere Pro、Blender 工程按项目整理展示，标注主工程 / 重点 / 测试，并记住每个工程的备注。</p>' +
      '<div class="ob-points">' +
        '<div class="ob-point"><span class="ob-point-ic">' + ic('grid', 17) + '</span><b>按项目归类</b><span>P001_20261201_客户_项目名，一眼找到工程</span></div>' +
        '<div class="ob-point"><span class="ob-point-ic">' + ic('star', 17) + '</span><b>标记与备注</b><span>主工程 / 重点 / 测试，备注跟着工程走</span></div>' +
        '<div class="ob-point"><span class="ob-point-ic">' + ic('external', 17) + '</span><b>一键打开</b><span>双击用对应软件打开工程或文件夹</span></div>' +
      '</div>';
  }
  if (s === 2) {
    return '<div class="ob-step-head"><span class="ob-eyebrow">第 2 步</span><h2 class="ob-h2">选择项目根目录</h2>' +
      '<p class="ob-lead">所有 P 开头的项目文件夹都放在这个目录下。软件只读取这个目录，不会改动你的素材和工程文件。</p></div>' +
      '<div class="ob-rootbox">' +
        '<div class="ob-root-ic">' + ic('folderOpen', 21) + '</div>' +
        '<div class="ob-root-txt"><span class="ob-root-label">当前项目根目录</span>' +
          '<span class="ob-root-path mono">' + esc(root || '（尚未选择）') + '</span>' +
          (root
            ? (exists ? '<span class="pill ok" style="align-self:flex-start">' + ic('check', 11) + '目录存在</span>'
                      : '<span class="pill miss" style="align-self:flex-start">' + ic('alert', 11) + '目录不存在</span>')
            : '') + '</div>' +
        '<button class="btn primary" type="button" data-act="ob-choose-root">' + ic('folderOpen', 15) + '选择文件夹</button>' +
      '</div>' +
      '<div class="ob-note">' + ic('info', 15) + '<div><b>命名规则：</b><span class="mono">P001_20261201_客户_项目名</span>' +
        '<span>，即「编号_日期_客户_项目名」。不符合这个命名的文件夹不会显示，已有项目可以按此规则重命名后再选择。</span></div></div>' +
      (S.obError ? '<div class="notice err ob-error">' + ic('alert', 14) + '<span>' + esc(S.obError) + '</span></div>' : '');
  }
  if (s === 3) {
    var demo = st().demo || {};
    return '<div class="ob-step-head"><span class="ob-eyebrow">第 3 步</span><h2 class="ob-h2">从哪里开始？</h2>' +
      '<p class="ob-lead">可以先加载一套内置示例项目熟悉界面，也可以直接使用自己的项目文件夹。</p></div>' +
      '<div class="ob-choices">' +
        '<button class="ob-choice primary" type="button" data-act="ob-load-demo"' + (S.obBusy ? ' disabled' : '') + '>' +
          '<span class="ob-choice-ic">' + ic('folderOpen', 20) + '</span>' +
          '<span class="ob-choice-txt"><b>加载示例项目看看</b><span>复制内置示例项目到用户数据目录，自动切换根目录并重新扫描。不会动你的真实项目。</span></span>' +
          '<span class="ob-choice-arrow">' + ic('chevronRight', 15) + '</span></button>' +
        '<button class="ob-choice" type="button" data-act="ob-own">' +
          '<span class="ob-choice-ic">' + ic('folder', 20) + '</span>' +
          '<span class="ob-choice-txt"><b>我有自己的项目文件夹</b><span>' + (root ? '使用当前根目录　' + esc(root) : '还没有选择根目录，点击后先选择文件夹。') + '</span></span>' +
          '<span class="ob-choice-arrow">' + ic('chevronRight', 15) + '</span></button>' +
      '</div>' +
      (S.obBusy ? '<div class="ob-ok">' + ic('refresh', 14) + '<span>正在复制示例项目…</span></div>' : '') +
      (S.obLoaded ? '<div class="ob-ok">' + ic('check', 14) + '<span>示例项目已加载，共扫描到 ' + ((st().stats || {}).totalProjects || 0) + ' 个项目。</span></div>' : '') +
      (S.obConfirm ? '<div class="ob-confirm">' + ic('alert', 15) +
        '<div><b>示例项目已存在</b><span>位置：<span class="mono">' + esc(demo.targetDir || '') + '</span>。覆盖会替换该目录下的示例内容。</span></div>' +
        '<span class="sp"></span>' +
        '<button class="btn sm" type="button" data-act="ob-demo-overwrite">覆盖</button>' +
        '<button class="btn ghost sm" type="button" data-act="ob-demo-cancel">取消</button></div>' : '') +
      (S.obError ? '<div class="notice err ob-error">' + ic('alert', 14) + '<span>' + esc(S.obError) + '</span></div>' : '');
  }
  var total = (st().stats || {}).totalProjects || 0;
  return '<div class="ob-step-head ob-center"><span class="ob-done-ic">' + ic('check', 28) + '</span>' +
    '<h2 class="ob-h2">一切就绪</h2>' +
    '<p class="ob-lead">' + (total > 0
      ? '已在项目根目录中找到 ' + total + ' 个项目，可以开始整理工程了。'
      : '还没有扫描到项目。进入主界面后可以在「设置 → 项目根目录」里随时调整或加载示例项目。') + '</p></div>' +
    '<div class="ob-summary">' +
      '<div class="ob-sum-row"><span>项目根目录</span><b class="mono">' + esc(root || '（未设置）') + '</b></div>' +
      '<div class="ob-sum-row"><span>项目数量</span><b>' + total + ' 个</b></div>' +
      '<div class="ob-sum-row"><span>配置文件</span><b class="mono">' + esc(st().configPath || '') + '</b></div>' +
    '</div>';
}
function onboardingCardHtml(){
  var step = Math.max(1, Math.min(4, S.obStep));
  var side = '<aside class="ob-side">' +
    '<div class="ob-brand"><span class="tb-logo">规</span><span>项目规范助手</span></div>' +
    '<ol class="ob-steps">' + OB_STEPS.map(function(s){
      var cls = s.n === step ? ' is-cur' : (s.n < step ? ' is-done' : '');
      return '<li class="ob-step' + cls + '"><span class="ob-step-n">' + (s.n < step ? ic('check', 11) : s.n) + '</span>' +
        '<span class="ob-step-txt"><b>' + s.title + '</b><span>' + s.desc + '</span></span></li>';
    }).join('') + '</ol>' +
    '<div class="ob-side-foot">' + ic('info', 12) + '<span>所有写操作都限制在当前项目根目录内</span></div>' +
  '</aside>';

  var back = step > 1 ? '<button class="btn ghost" type="button" data-act="ob-back">' + ic('back', 14) + '上一步</button>' : '';
  var next = step < 4
    ? '<button class="btn primary" type="button" data-act="ob-next">下一步' + ic('chevronRight', 14) + '</button>'
    : '<button class="btn primary" type="button" data-act="ob-finish">进入主界面' + ic('chevronRight', 14) + '</button>';

  return '<div class="ob-wrap" data-ob-step="' + step + '">' + side +
    '<div class="ob-main">' +
      '<div class="ob-top"><span class="ob-progress">第 ' + step + ' 步 / 共 4 步</span><span class="sp"></span>' +
        '<button class="btn ghost sm" type="button" data-act="ob-skip">跳过引导</button></div>' +
      '<div class="ob-body">' + obBody() + '</div>' +
      '<div class="ob-foot">' + back + '<span class="sp"></span>' + next + '</div>' +
    '</div>' +
  '</div>';
}

/* =====================================================================
   渲染
   ===================================================================== */
function render(){
  var appEl = document.getElementById('app');
  if (appEl) appEl.classList.toggle('is-onboarding', !!S.obOpen);
  main.inert = !!S.obOpen;

  document.querySelectorAll('.navi').forEach(function(n){
    if (n.dataset.page === S.page) n.setAttribute('aria-current', 'true');
    else n.removeAttribute('aria-current');
  });
  renderSidebar();

  if (S.page === 'recent') main.innerHTML = recentView();
  else if (S.page === 'all') main.innerHTML = wallView();
  else if (S.page === 'detail') main.innerHTML = detailView();
  else main.innerHTML = settingsView();

  renderOnboarding();
  renderUpdateBadge();

  if (S.focusQ) {
    var el = main.querySelector('[data-q="' + S.focusQ + '"]');
    if (el) {
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (err) {}
    }
    S.focusQ = null;
  }
  if (S.scrollSel) {
    var sel = main.querySelector('[aria-selected="true"]');
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block:'nearest' });
    S.scrollSel = false;
  }
}
function renderSidebar(){
  var pathEl = document.getElementById('side-root-path');
  var stateEl = document.getElementById('side-root-state');
  var root = st().root || '';
  if (pathEl) {
    pathEl.textContent = root || '未配置';
    pathEl.title = root || '';
  }
  if (stateEl) {
    stateEl.textContent = st().rootExists ? '目录可访问' : (root ? '目录不存在' : '尚未选择');
    stateEl.classList.toggle('bad', !st().rootExists);
  }
  var ver = document.getElementById('tb-ver');
  if (ver && st().version) ver.textContent = 'v' + st().version;
}
function renderOnboarding(){
  if (!obLayer) return;
  if (!S.obOpen) {
    obLayer.hidden = true;
    obLayer.innerHTML = '';
    return;
  }
  obLayer.hidden = false;
  obLayer.innerHTML = onboardingCardHtml();
}
function renderUpdateBadge(){
  var el = document.getElementById('tb-update');
  if (!el) return;
  var u = updateState();
  var show = !!u && (u.status === 'available' || u.status === 'downloading' || u.status === 'downloaded');
  el.hidden = !show;
  var txt = document.getElementById('tb-update-text');
  if (!show) { if (txt) txt.textContent = ''; return; }
  if (u.status === 'available') txt.textContent = '发现新版本 v' + (u.latestVersion || '');
  else if (u.status === 'downloading') txt.textContent = '正在下载更新 ' + (u.progress || 0) + '%';
  else txt.textContent = '更新已下载，重启安装';
  el.title = '打开「设置 → 关于」查看更新';
}

/* =====================================================================
   导航与数据加载
   ===================================================================== */
async function loadState(opts){
  opts = opts || {};
  var res = await window.api.getState();
  if (!res || !res.ok) {
    main.innerHTML = emptyState('加载失败', (res && res.error) || '未知错误', 'alert');
    return;
  }
  S.state = res.state;
  if (S.state.ui && Number.isFinite(Number(S.state.ui.inspectorWidth))) {
    S.inspW = Math.max(320, Math.min(560, Number(S.state.ui.inspectorWidth) || 380));
  }
  if (S.state.ui && SET_SECTIONS.some(function(s){ return s.key === S.state.ui.settingsSection; })) {
    S.setting = S.state.ui.settingsSection;
  }
  S.update = S.state.update || S.update;
  if (!S.detailId && S.state.activeProject) {
    S.detailId = S.state.activeProject.id;
    S.detailPath = S.state.activeProject.path;
  }
  if (!opts.keepOnboarding) {
    if (!S.state.onboardingCompleted) {
      S.obOpen = true;
      S.obStep = 1;
    }
  }
  document.getElementById('tb-ver').textContent = 'v' + S.state.version;
  render();
}
async function refreshStateSilent(){
  var res = await window.api.getState();
  if (res && res.ok) {
    S.state = res.state;
    S.update = S.state.update || S.update;
  }
}
async function refreshDetailSilent(){
  if (!S.detailPath) return;
  var res = await window.api.getProjectDetail(S.detailPath);
  if (res && res.ok && res.detail) S.detail = res.detail;
}
async function openProject(pid){
  var p = projectById(pid);
  if (!p) return;
  var res = await window.api.getProjectDetail(p.path);
  if (!res || !res.ok) { toast('读取项目详情失败：' + ((res && res.error) || '未知错误'), true); return; }
  S.page = 'detail';
  S.detailId = p.id;
  S.detailPath = p.path;
  S.detail = res.detail || null;
  S.detailView = 'eng';
  S.detailKind = 'all';
  S.outCat = 'all';
  S.detailSel = null;
  S.query.detail = '';
  S.renaming = null;
  // 进入详情即记为当前激活项目
  if (S.state) { S.state.activeId = p.id; S.state.activeProject = p; }
  render();
  try { await window.api.setActiveProject(p.path); } catch (e) {}
}
async function openDetailPage(){
  if (S.detailPath && projectByPath(S.detailPath)) { await openProject(projectByPath(S.detailPath).id); return; }
  var active = activeProject();
  if (active) { await openProject(active.id); return; }
  S.page = 'detail';
  S.detail = null;
  render();
}

/* =====================================================================
   动作
   ===================================================================== */
function selectRecent(key){
  S.selected = key;
  S.scrollSel = true;
  render();
}
function openFile(key){
  var it = itemOf(key);
  if (!it) return;
  window.api.openFile(it.fullPath).then(function(r){
    if (!r || !r.ok) toast('打开失败：' + ((r && r.error) || '未知错误'), true);
  }).catch(function(e){ toast('打开失败：' + (e && e.message || e), true); });
}
function saveNote(quiet){
  var ta = document.getElementById('note-edit');
  if (!ta) return noteSaveChain;
  var it = itemOf(ta.dataset.key);
  if (!it) return noteSaveChain;
  var value = ta.value;
  if (value === (it.note || '')) { setNoteStatus('已保存'); return noteSaveChain; }
  setNoteStatus('保存中…');
  noteSaveChain = noteSaveChain.then(function(){
    return window.api.saveNote({ projectPath: it.projPath, relPath: it.relPath, note: value, kind: it.kind });
  }).then(function(r){
    if (!r || !r.ok) {
      setNoteStatus('保存失败', true);
      toast('备注保存失败：' + ((r && r.error) || '未知错误'), true);
      return;
    }
    syncLocalNote(it.key, value);
    setNoteStatus('已保存');
    var node = main.querySelector('[data-key="' + cssEscape(it.key) + '"] .rnote');
    if (node) {
      node.textContent = value ? firstLine(value) : '无备注';
      node.classList.toggle('is-empty', !value);
    }
    if (!quiet) toast('备注已保存');
  }).catch(function(e){
    setNoteStatus('保存失败', true);
    toast('备注保存失败：' + (e && e.message || e), true);
  });
  return noteSaveChain;
}
function cssEscape(s){
  if (window.CSS && CSS.escape) return CSS.escape(s);
  return String(s).replace(/["\\]/g, '\\$&');
}
function setNoteStatus(text, isErr){
  var el = document.getElementById('note-status');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-err', !!isErr);
}
function syncLocalNote(key, note){
  recentFlat().forEach(function(it){ if (it.key === key) it.note = note; });
  if (S.detail && S.detail.eng) S.detail.eng.forEach(function(e){ if (e.key === key) e.note = note; });
}
function syncLocalMark(key, mark){
  recentFlat().forEach(function(it){ if (it.key === key) it.mark = mark; });
  if (S.detail && S.detail.eng) S.detail.eng.forEach(function(e){ if (e.key === key) e.mark = mark; });
  if (S.detail && S.detail.eng) {
    var c = countsOfEngs(S.detail.eng);
    if (S.detail.stats) { S.detail.stats.main = c.main; S.detail.stats.key = c.key; S.detail.stats.test = c.test; }
  }
}
async function toggleMark(it, mark){
  if (!it || S.renameLock) return;
  var prev = it.mark || '';
  var next = prev === mark ? '' : mark;
  syncLocalMark(it.key, next);
  render();
  await noteSaveChain;
  var r = await window.api.setMark({ projectPath: it.projPath, relPath: it.relPath, mark: next, kind: it.kind });
  if (!r || !r.ok) {
    syncLocalMark(it.key, prev);
    render();
    toast('标记保存失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  await refreshStateSilent();
  if (S.page === 'detail') await refreshDetailSilent();
  render();
  toast(next ? '已标记为「' + MARK_LABEL[next] + '」' : '已取消标记');
}
async function openRename(it){
  if (!it) return;
  await noteSaveChain;
  var r = await window.api.previewRename({ projectPath: it.projPath, relPath: it.relPath });
  if (!r || !r.ok) { toast('无法读取改名信息：' + ((r && r.error) || '未知错误'), true); return; }
  S.renaming = it.key;
  S.renameDraft = r.content || '';
  S.renamePreview = r;
  render();
  var input = document.getElementById('rename-input');
  if (input) { input.focus(); input.select(); }
}
function scheduleRenamePreview(){
  var it = itemOf(currentEngKey());
  if (!it) return;
  var token = ++S.renameToken;
  clearTimeout(renameTimer);
  renameTimer = setTimeout(async function(){
    var r = await window.api.previewRename({ projectPath: it.projPath, relPath: it.relPath, newContent: S.renameDraft });
    if (token !== S.renameToken) return;
    S.renamePreview = r;
    updateRenamePanelDom(r);
  }, 140);
}
function updateRenamePanelDom(r){
  var nameEl = document.getElementById('rename-preview');
  var mirrorEl = document.getElementById('rename-prev-name');
  var errEl = document.getElementById('rename-err');
  var btn = document.getElementById('rename-confirm');
  var name = (r && r.previewName) || '—';
  if (nameEl) nameEl.textContent = name;
  if (mirrorEl) mirrorEl.textContent = name;
  var msg = '';
  if (r && r.error) msg = r.error;
  else if (r && r.unchanged) msg = '新文件名与当前一致';
  if (errEl) { errEl.textContent = msg; errEl.classList.toggle('on', !!msg); }
  if (btn) btn.disabled = !(r && r.ok && !r.unchanged);
}
async function confirmRename(it){
  if (!it) return;
  var oldKey = it.key;
  var r = await window.api.renameProjectFile({ projectPath: it.projPath, relPath: it.relPath, newContent: S.renameDraft });
  if (!r || !r.ok) {
    S.renamePreview = r || {};
    updateRenamePanelDom(r || {});
    toast('重命名失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  S.renaming = null;
  S.renamePreview = null;
  S.renameDraft = '';
  await refreshStateSilent();
  if (S.page === 'detail') {
    await refreshDetailSilent();
  }
  if (S.selected === oldKey) S.selected = r.newPath;
  if (S.detailSel === oldKey) S.detailSel = r.newPath;
  render();
  toast('已重命名为 ' + r.fileName);
  if (r.warning) toast(r.warning, true);
}
function cancelRename(){
  clearTimeout(renameTimer);
  S.renameToken++;
  S.renaming = null;
  S.renamePreview = null;
  S.renameDraft = '';
  render();
}
async function chooseProjectsRoot(){
  var r = await window.api.chooseProjectsRoot();
  if (r && r.ok) {
    S.state = r.state;
    S.selected = null;
    S.detail = null;
    S.detailId = null;
    S.detailPath = null;
    S.detailSel = null;
    S.renaming = null;
    if (S.obOpen) S.obError = '';
    render();
    toast('项目根目录已更新，已重新扫描');
  } else if (r && !r.canceled) {
    toast('更改根目录失败：' + (r.error || '未知错误'), true);
  }
}
async function saveDefaultsFromUi(){
  var a = document.getElementById('set-author');
  var res = document.getElementById('set-resolution');
  var r = await window.api.saveDefaults({ defaultAuthor: a ? a.value : '', defaultResolution: res ? res.value : '' });
  if (!r || !r.ok) { toast('保存默认值失败：' + ((r && r.error) || '未知错误'), true); return; }
  S.state = r.state;
  S.defaults = { author:'', resolution:'' };
  render();
  toast('默认值已保存');
}
async function settingsLoadDemo(overwrite){
  var r = await window.api.loadSampleProjects({ overwrite: !!overwrite });
  if (!r || !r.ok) {
    if (r && r.exists) {
      S.demoConfirm = true;
      if (S.state) S.state.demo = Object.assign({}, S.state.demo, { targetDir: r.targetDir, targetExists: true });
      render();
    } else {
      toast('加载示例项目失败：' + ((r && r.error) || '未知错误'), true);
    }
    return;
  }
  S.state = r.state;
  S.demoConfirm = false;
  S.selected = null;
  S.detail = null;
  S.detailId = null;
  S.detailPath = null;
  S.detailSel = null;
  render();
  toast('示例项目已加载：' + (r.info.count || 0) + ' 个，项目根目录已切换');
}

/* ---------------- 引导动作 ---------------- */
async function obChooseRoot(){
  var r = await window.api.chooseProjectsRoot();
  if (r && r.ok) {
    S.state = r.state;
    S.obError = '';
    render();
    toast('项目根目录已更新');
  } else if (r && !r.canceled) {
    S.obError = r.error || '选择目录失败';
    render();
  }
}
async function obLoadDemo(overwrite){
  S.obBusy = true;
  S.obConfirm = false;
  S.obError = '';
  render();
  var r = await window.api.loadSampleProjects({ overwrite: !!overwrite });
  S.obBusy = false;
  if (!r || !r.ok) {
    if (r && r.exists) {
      S.obConfirm = true;
      if (S.state) S.state.demo = Object.assign({}, S.state.demo, { targetDir: r.targetDir, targetExists: true });
    } else {
      S.obError = (r && r.error) || '加载示例项目失败';
    }
    render();
    return;
  }
  S.state = r.state;
  S.obLoaded = true;
  S.selected = null;
  S.detail = null;
  S.detailId = null;
  S.detailPath = null;
  render();
  toast('示例项目已加载：' + (r.info.count || 0) + ' 个');
}
async function obOwnFolder(){
  if (!st().rootExists) {
    await obChooseRoot();
    if (!st().rootExists) return;
  }
  await finishOnboarding();
}
async function finishOnboarding(){
  var r = await window.api.completeOnboarding({});
  if (!r || !r.ok) { toast('保存引导状态失败：' + ((r && r.error) || '未知错误'), true); return; }
  S.state = r.state;
  S.obOpen = false;
  S.obConfirm = false;
  S.obError = '';
  S.page = 'recent';
  S.selected = null;
  S.detail = null;
  render();
  toast('设置完成，开始使用');
}
function openOnboarding(){
  S.obOpen = true;
  S.obStep = 1;
  S.obConfirm = false;
  S.obBusy = false;
  S.obLoaded = false;
  S.obError = '';
  S.page = 'recent';
  render();
}
async function handleOb(act){
  if (act === 'ob-next') { if (S.obStep < 4) { S.obStep++; render(); } return; }
  if (act === 'ob-back') { if (S.obStep > 1) { S.obStep--; render(); } return; }
  if (act === 'ob-skip') { await finishOnboarding(); return; }
  if (act === 'ob-finish') { await finishOnboarding(); return; }
  if (act === 'ob-choose-root') { await obChooseRoot(); return; }
  if (act === 'ob-load-demo') { await obLoadDemo(false); return; }
  if (act === 'ob-demo-overwrite') { await obLoadDemo(true); return; }
  if (act === 'ob-demo-cancel') { S.obConfirm = false; render(); return; }
  if (act === 'ob-own') { await obOwnFolder(); return; }
}

/* ---------------- 插件 ---------------- */
async function refreshPluginStatus(force){
  try {
    var r = await window.api.getPluginStatus(!!force);
    if (!r || !r.ok) { toast('检测失败：' + ((r && r.error) || '未知错误'), true); return; }
    if (S.state) S.state.plugins = r.state;
    if (S.page === 'settings') render();
  } catch (e) {
    toast('检测失败：' + (e && e.message || e), true);
  }
}
async function deployPluginTargets(ids){
  if (S.pluginBusy) return;
  S.pluginBusy = true;
  S.pluginResults = null;
  S.pluginProgress = { phase:'start', done:0, total:0 };
  if (S.page === 'settings') render();
  var res;
  try {
    res = await window.api.deployPlugins({ ids: ids });
  } catch (e) {
    res = { ok:false, error:'部署失败：' + (e && e.message || e), results:[] };
  }
  S.pluginBusy = false;
  S.pluginProgress = null;
  S.pluginResults = res;
  if (res && res.state && S.state) S.state.plugins = res.state;
  else await refreshPluginStatus(true);
  if (S.page === 'settings') render();
  if (res && res.cancelled) toast(res.error || '已取消，未做任何修改', true);
  else if (res && res.ok) toast('插件部署完成');
  else if (res && res.error) toast(res.error, true);
  else toast('插件部署完成');
}

/* ---------------- 更新 ---------------- */
function applyUpdateState(u){
  if (!u) return;
  S.update = u;
  renderUpdateBadge();
  if (!S.obOpen && S.page === 'settings' && S.setting === 'about') render();
}
async function checkForUpdatesFromUi(){
  S.update = Object.assign({}, updateState(), { status:'checking' });
  renderUpdateBadge();
  if (S.page === 'settings' && S.setting === 'about') render();
  var r = await window.api.checkForUpdates();
  if (r && r.state) S.update = r.state;
  if (r && !r.ok) toast('检查更新失败：' + (r.error || '未知错误'), true);
  else if (r && r.state) {
    if (r.state.status === 'up-to-date') toast('已是最新版本 v' + r.state.currentVersion);
    else if (r.state.status === 'available') toast('发现新版本 v' + r.state.latestVersion);
    else if (r.state.status === 'error') toast('检查更新失败：' + (r.state.error || '未知错误'), true);
    else if (r.state.status === 'unsupported') toast(r.state.error || '当前环境不支持自动更新', true);
  }
  renderUpdateBadge();
  if (S.page === 'settings' && S.setting === 'about') render();
}
async function downloadUpdateFromUi(){
  if (!updateState() || updateState().status !== 'available') return;
  toast('开始下载更新 v' + (updateState().latestVersion || '') + '…');
  var r = await window.api.downloadUpdate();
  if (r && r.state) S.update = r.state;
  if (r && !r.ok) toast('下载更新失败：' + (r.error || '未知错误'), true);
  renderUpdateBadge();
  if (S.page === 'settings' && S.setting === 'about') render();
}

/* =====================================================================
   事件
   ===================================================================== */
document.addEventListener('click', async function(e){
  // 引导覆盖层优先
  if (S.obOpen) {
    var obEl = e.target.closest('[data-act]');
    if (obEl && obEl.dataset.act && obEl.dataset.act.indexOf('ob-') === 0) {
      e.preventDefault();
      await handleOb(obEl.dataset.act);
    }
    return;
  }

  var nav = e.target.closest('.navi');
  if (nav) {
    var page = nav.dataset.page;
    S.query.detail = '';
    S.renaming = null;
    if (page === 'detail') { await openDetailPage(); return; }
    S.page = page;
    if (page === 'recent') S.selected = null;
    render();
    return;
  }

  var proj = e.target.closest('[data-proj]');
  if (proj) { await openProject(proj.dataset.proj); return; }

  var seg = e.target.closest('[data-seg]');
  if (seg) {
    var type = seg.dataset.seg, val = seg.dataset.val;
    if (type === 'kind') S.kind = val;
    else if (type === 'wall') S.wallMode = val;
    render();
    return;
  }

  var dv = e.target.closest('[data-dv]');
  if (dv) {
    S.detailView = dv.dataset.dv;
    S.renaming = null;
    render();
    return;
  }

  var ek = e.target.closest('[data-ekind]');
  if (ek) {
    S.detailKind = ek.dataset.ekind;
    S.detailSel = null;
    render();
    return;
  }

  var oc = e.target.closest('[data-ocat]');
  if (oc) {
    S.outCat = oc.dataset.ocat;
    render();
    return;
  }

  var set = e.target.closest('[data-set]');
  if (set) {
    S.setting = set.dataset.set;
    S.demoConfirm = false;
    S.defaults = { author:'', resolution:'' };
    render();
    try { await window.api.setSettingsSection(S.setting); } catch (err) {}
    return;
  }

  var dep = e.target.closest('[data-deploy-id]');
  if (dep) { await deployPluginTargets([dep.dataset.deployId]); return; }

  var act = e.target.closest('[data-act]');
  if (act) {
    var a = act.dataset.act;
    if (a === 'focus-search') { focusPageSearch(); return; }
    if (a === 'insp-drag') { return; }
    if (a === 'goto-all') { S.page = 'all'; S.detail = null; render(); return; }
    if (a === 'rescan') { await loadState({ keepOnboarding:true }); toast('已重新扫描'); return; }
    if (a === 'choose-root') { await chooseProjectsRoot(); return; }
    if (a === 'reveal-config') { await window.api.revealConfig(); return; }
    if (a === 'load-demo') { await settingsLoadDemo(false); return; }
    if (a === 'rescan-plugins') { await refreshPluginStatus(true); toast('已重新检测插件状态'); return; }
    if (a === 'deploy-all') { await deployPluginTargets('all'); return; }
    if (a === 'deploy-one') { return; }
    if (a === 'only-active') { S.onlyActive = !S.onlyActive; S.selected = null; render(); return; }
    if (a === 'open-file') { openFile(act.dataset.key); return; }
    if (a === 'open-file-out') {
      var ofr = await window.api.openFile(act.dataset.path);
      if (!ofr || !ofr.ok) toast('打开失败：' + ((ofr && ofr.error) || '未知错误'), true);
      return;
    }
    if (a === 'show-in-folder') {
      var sfr = await window.api.showInFolder(act.dataset.path);
      if (!sfr || !sfr.ok) toast('定位失败：' + ((sfr && sfr.error) || '未知错误'), true);
      return;
    }
    if (a === 'open-folder') {
      var ofd = await window.api.openFolder(act.dataset.path);
      if (!ofd || !ofd.ok) toast('打开失败：' + ((ofd && ofd.error) || '未知错误'), true);
      return;
    }
    if (a === 'copy') {
      window.api.writeClipboard(act.dataset.path || '');
      toast('路径已复制');
      return;
    }
    if (a === 'mark') {
      await toggleMark(itemOf(currentEngKey()), act.dataset.mark);
      return;
    }
    if (a === 'rename-open') { await openRename(itemOf(currentEngKey())); return; }
    if (a === 'rename-cancel') { cancelRename(); return; }
    if (a === 'rename-confirm') { await confirmRename(itemOf(currentEngKey())); return; }
    if (a === 'close-insp') {
      if (S.page === 'detail') S.detailSel = null; else S.selected = null;
      render();
      return;
    }
    if (a === 'go-about') { S.page = 'settings'; S.setting = 'about'; render(); return; }
    if (a === 'save-defaults') { await saveDefaultsFromUi(); return; }
    if (a === 'demo-overwrite') { await settingsLoadDemo(true); return; }
    if (a === 'demo-cancel') { S.demoConfirm = false; render(); return; }
    if (a === 'pick-blender') { toast('请在 Blender 安装后重新检测插件目录'); return; }
    if (a === 'plugin-help') { toast('插件只读取项目信息，不改动工程文件'); return; }
    if (a === 'check-update') { await checkForUpdatesFromUi(); return; }
    if (a === 'download-update') { await downloadUpdateFromUi(); return; }
    if (a === 'restart-install') { toast('请关闭软件后运行下载好的安装包完成更新'); return; }
    if (a === 'ob-reopen') { openOnboarding(); return; }
    return;
  }

  var row = e.target.closest('.rrow[data-key], .erow[data-key]');
  if (row) {
    if (S.page === 'detail') {
      S.detailSel = row.dataset.key;
      S.scrollSel = true;
      render();
    } else {
      selectRecent(row.dataset.key);
    }
    return;
  }

  var wr = e.target.closest('.wrow[data-proj], .wcard[data-proj]');
  if (wr) { await openProject(wr.dataset.proj); return; }
});

document.addEventListener('dblclick', async function(e){
  if (S.obOpen) return;
  var row = e.target.closest('.rrow[data-key], .erow[data-key]');
  if (row && row.dataset.key) {
    var it = itemOf(row.dataset.key);
    if (it) {
      var r = await window.api.openFile(it.fullPath);
      if (!r || !r.ok) toast('打开失败：' + ((r && r.error) || '未知错误'), true);
    }
    return;
  }
  var wr = e.target.closest('.wrow[data-proj], .wcard[data-proj]');
  if (wr && S.page === 'all') {
    var p = projectById(wr.dataset.proj);
    if (p) await window.api.openFolder(p.path);
  }
});

document.addEventListener('change', function(e){
  if (e.target && e.target.id === 'detail-proj-switch') {
    var pid = e.target.value;
    if (pid) openProject(pid);
  }
});

document.addEventListener('focusout', function(e){
  if (e.target && e.target.id === 'note-edit') saveNote(true);
});

document.addEventListener('input', function(e){
  var q = e.target.closest ? e.target.closest('[data-q]') : null;
  if (q) {
    S.query[q.dataset.q] = q.value;
    S.focusQ = q.dataset.q;
    render();
    return;
  }
  if (e.target && e.target.id === 'rename-input') {
    S.renameDraft = e.target.value;
    scheduleRenamePreview();
    return;
  }
  if (e.target && (e.target.id === 'set-author' || e.target.id === 'set-resolution')) {
    var a = document.getElementById('set-author');
    var r = document.getElementById('set-resolution');
    S.defaults = { author: a ? a.value : '', resolution: r ? r.value : '1080p' };
  }
});

document.addEventListener('keydown', function(e){
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    focusPageSearch();
    return;
  }
  if (S.obOpen) return;
  var tag = (e.target.tagName || '').toLowerCase();
  var typing = tag === 'input' || tag === 'textarea' || tag === 'select';

  if (typing) {
    if (e.target.id === 'note-edit' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      saveNote(false);
    }
    if (e.target.id === 'rename-input' && e.key === 'Enter') {
      e.preventDefault();
      var b = document.getElementById('rename-confirm');
      if (b && !b.disabled) confirmRename(itemOf(currentEngKey()));
    }
    if (e.key === 'Escape' && e.target.blur) e.target.blur();
    return;
  }

  if (e.key === 'Escape') {
    if (S.page === 'detail') S.detailSel = null;
    else if (S.page === 'recent') S.selected = null;
    else return;
    render();
    return;
  }

  if (S.page === 'recent' || S.page === 'detail') {
    var list, cur;
    if (S.page === 'recent') { list = visibleRecent(); cur = S.selected; }
    else { var p = S.detail; list = p ? filteredEngs(p) : []; cur = S.detailSel; }
    if (!list.length) return;
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].key === cur) idx = i;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      var n = e.key === 'ArrowDown' ? Math.min(list.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (S.page === 'recent') selectRecent(list[n].key);
      else { S.detailSel = list[n].key; S.scrollSel = true; render(); }
      return;
    }
    if (e.key === 'Enter' && idx >= 0) {
      e.preventDefault();
      openFile(list[idx].key);
    }
  }
});

function focusPageSearch(){
  if (S.obOpen) return;
  var el = main.querySelector('.search input');
  if (el) { el.focus(); try { el.select(); } catch (err) {} }
  else toast('当前页面没有搜索框');
}

/* 检查器拖动宽度：320–560，双击恢复 380 */
var dragInsp = null;
document.addEventListener('mousedown', function(e){
  var sp = e.target.closest('.insp-split');
  if (!sp) return;
  e.preventDefault();
  dragInsp = { page: sp.closest('.page') };
  sp.classList.add('dragging');
  document.body.style.cursor = 'col-resize';
});
document.addEventListener('mousemove', function(e){
  if (!dragInsp) return;
  var w = Math.max(320, Math.min(560, window.innerWidth - e.clientX));
  S.inspW = Math.round(w);
  if (dragInsp.page) dragInsp.page.style.setProperty('--insp-w', S.inspW + 'px');
});
document.addEventListener('mouseup', async function(){
  if (!dragInsp) return;
  var sp = document.querySelector('.insp-split.dragging');
  if (sp) sp.classList.remove('dragging');
  dragInsp = null;
  document.body.style.cursor = '';
  try { await window.api.setInspectorWidth(S.inspW); } catch (e) {}
});
document.addEventListener('dblclick', function(e){
  if (e.target.closest && e.target.closest('.insp-split')) {
    S.inspW = 380;
    var page = e.target.closest('.page');
    if (page) page.style.setProperty('--insp-w', '380px');
    window.api.setInspectorWidth(380).catch(function(){});
  }
});

/* 窗口控制 */
document.getElementById('win-min').addEventListener('click', function(){ window.api.windowControl('minimize'); });
document.getElementById('win-max').addEventListener('click', function(){ window.api.windowControl('maximize'); });
document.getElementById('win-close').addEventListener('click', function(){ window.api.windowControl('close'); });
document.getElementById('tb-search').addEventListener('click', focusPageSearch);
document.getElementById('tb-update').addEventListener('click', function(){
  S.page = 'settings'; S.setting = 'about'; render();
});
if (window.api && typeof window.api.onMaximized === 'function') {
  window.api.onMaximized(function(max){
    var btn = document.getElementById('win-max');
    if (!btn) return;
    btn.title = max ? '还原' : '最大化';
    btn.innerHTML = max
      ? '<svg width="10" height="10" viewBox="0 0 10 10"><rect x="2" y="3.2" width="4.8" height="4.8" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M3.6 3.2V2h4.4v4.4H6.8" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>'
      : '<svg width="10" height="10" viewBox="0 0 10 10"><rect x="2.2" y="2.2" width="5.6" height="5.6" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>';
  });
}
if (window.api && typeof window.api.onUpdateState === 'function') {
  window.api.onUpdateState(function(u){ applyUpdateState(u); });
}
if (window.api && typeof window.api.onPluginProgress === 'function') {
  window.api.onPluginProgress(function(p){
    if (!S.pluginBusy) return;
    S.pluginProgress = p || null;
    if (S.page === 'settings') render();
  });
}

/* =====================================================================
   测试钩子（自动化用，正常界面不可见）
   ===================================================================== */
window.__pst = {
  hasState: function(){ return !!S.state; },
  stateRoot: function(){ return S.state ? S.state.root : ''; },
  stateStats: function(){ return S.state ? S.state.stats : null; },
  stateVersion: function(){ return S.state ? S.state.version : ''; },
  stateProjects: function(){ return S.state ? S.state.projects : []; },
  stateRecent: function(){ return S.state ? S.state.recent : []; },
  stateActive: function(){ return S.state ? S.state.activeProject : null; },
  stateRules: function(){ return S.state ? S.state.rules : null; },
  stateDemo: function(){ return S.state ? S.state.demo : null; },
  stateDefaults: function(){ return S.state ? { defaultAuthor:S.state.config.defaultAuthor, defaultResolution:S.state.config.defaultResolution } : null; },
  firstRun: function(){ return S.state ? S.state.onboardingCompleted : null; },
  onboardingCompleted: function(){ return S.state ? S.state.onboardingCompleted : null; },
  onboardingActive: function(){ return S.obOpen; },
  onboardingStep: function(){ return S.obStep; },
  settingsSection: function(){ return S.setting; },
  settingsSectionSaved: function(){ return S.state && S.state.ui ? S.state.ui.settingsSection : ''; },
  settingsMenuCount: function(){ return document.querySelectorAll('.page .setnav-i').length; },
  settingsMenuLabels: function(){ return Array.prototype.map.call(document.querySelectorAll('.page .setnav-i'), function(n){ return n.textContent.trim(); }); },
  settingsMenuSelected: function(){ var el = document.querySelector('.page .setnav-i[aria-current="true"]'); return el ? el.dataset.set : ''; },
  settingsMenuWidth: function(){ var el = document.querySelector('.page .setnav'); return el ? Math.round(el.getBoundingClientRect().width) : -1; },
  hasSidebar: function(){ return !!document.querySelector('.sidebar'); },
  sidebarNavCount: function(){ return document.querySelectorAll('.sidebar .tb-nav .navi').length; },
  sidebarNavLabels: function(){ return Array.prototype.map.call(document.querySelectorAll('.sidebar .tb-nav .navi'), function(n){ return n.textContent.trim(); }); },
  sidebarNavSelected: function(){ var el = document.querySelector('.sidebar .tb-nav .navi[aria-current="true"]'); return el ? el.dataset.page : ''; },
  titlebarHasNav: function(){ return !!document.querySelector('.titlebar .tb-nav'); },
  titlebarHasSearch: function(){ return !!document.querySelector('.titlebar .tb-search'); },
  navItems: function(){ return Array.prototype.map.call(document.querySelectorAll('.sidebar .tb-nav .navi'), function(n){ return n.dataset.page + ':' + n.textContent.trim(); }); },
  recentGroupCount: function(){ return document.querySelectorAll('.page[data-page="recent"] .gh-t').length; },
  recentGroupTitles: function(){ return Array.prototype.map.call(document.querySelectorAll('.page[data-page="recent"] .gh-t'), function(n){ return n.textContent; }); },
  recentTimes: function(){ return Array.prototype.map.call(document.querySelectorAll('.page[data-page="recent"] .rrow .rtime'), function(n){ return n.textContent.trim(); }); },
  wallGroupCount: function(){ return document.querySelectorAll('.page[data-page="all"] .wall-group').length; },
  wallGroupTitles: function(){ return Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .gh-t'), function(n){ return n.textContent; }); },
  activeBadges: function(){ return document.querySelectorAll('.pill.active').length; },
  selectedKey: function(){ return S.selected; },
  detailSelectedKey: function(){ return S.detailSel; },
  pageName: function(){ return S.page; },
  detailKind: function(){ return S.detailKind; },
  detailOutCat: function(){ return S.outCat; },
  inspectorWidth: function(){ return S.inspW; },
  outputCatCount: function(){ return document.querySelectorAll('.page-detail [data-ocat]').length; },
  outputRowCats: function(){ return Array.prototype.map.call(document.querySelectorAll('.page-detail .orow'), function(r){ return r.dataset.cat; }); },
  engTypeCount: function(){ return document.querySelectorAll('.page-detail [data-ekind]').length; },
  renamingKey: function(){ return S.renaming; },
  pluginIdle: function(){ return !S.pluginBusy; },
  pluginResults: function(){ return S.pluginResults; },
  pluginMap: function(){
    var out = {};
    var gs = (S.state && S.state.plugins && S.state.plugins.groups) || [];
    gs.forEach(function(g){ (g.targets || []).forEach(function(t){ out[t.id] = t.status; }); });
    return out;
  },
  markedRecentKey: function(){
    var list = recentFlat();
    for (var i = 0; i < list.length; i++) if (list[i].mark) return list[i].key;
    return '';
  },
  maxFontWeight: function(){
    var max = 0;
    Array.prototype.forEach.call(document.querySelectorAll('body *'), function(el){
      if (!el.textContent || !el.textContent.trim()) return;
      var w = parseInt(getComputedStyle(el).fontWeight, 10) || 0;
      if (w > max) max = w;
    });
    return max;
  },
  updateState: function(){ return updateState(); },
  setUpdateState: function(u){ applyUpdateState(u || null); return S.update; },
  async checkUpdate(){ var r = await window.api.checkForUpdates(); if (r && r.state) applyUpdateState(r.state); return r; },
  async downloadUpdate(){ return window.api.downloadUpdate(); },
  async reloadState(){ await loadState({ keepOnboarding:true }); return true; },
  async refreshPlugins(){ await refreshPluginStatus(true); return true; },
  async deployPlugins(ids){ await deployPluginTargets(ids); return S.pluginResults; },
  async apply(spec){
    if (!spec) return;
    if (spec.page) S.page = spec.page;
    if ('wallMode' in spec) S.wallMode = spec.wallMode;
    if ('settingsSection' in spec) S.setting = spec.settingsSection;
    if ('select' in spec) S.selected = spec.select;
    if ('onboardingStep' in spec) { S.obOpen = true; S.obStep = spec.onboardingStep; }
    if (spec.onboarding === false) S.obOpen = false;
    if ('detailPath' in spec) {
      S.page = 'detail';
      var p = projectByPath(spec.detailPath);
      S.detailId = p ? p.id : null;
      S.detailPath = spec.detailPath;
      var r = await window.api.getProjectDetail(spec.detailPath);
      if (r && r.ok) S.detail = r.detail;
      else S.detail = null;
    }
    if (spec.clearDetail) { S.page = 'detail'; S.detail = null; S.detailId = null; S.detailPath = null; S.detailSel = null; }
    if ('detailView' in spec) S.detailView = spec.detailView;
    if ('detailKind' in spec) S.detailKind = spec.detailKind;
    if ('detailOutCat' in spec) S.outCat = spec.detailOutCat;
    if ('inspWidth' in spec) S.inspW = spec.inspWidth;
    if ('detailSelected' in spec) S.detailSel = spec.detailSelected;
    if ('query' in spec) S.query[spec.page === 'all' ? 'all' : 'recent'] = spec.query;
    render();
    await new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(res); }); });
  }
};

/* =====================================================================
   启动
   ===================================================================== */
loadState();
