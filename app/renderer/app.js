'use strict';

/* 项目规范助手 v3.0 RC22 渲染层
   结构照 design/style-concepts D1（56px 顶栏居中胶囊 / 240px 侧栏 + 整高检查器），
   数据来自主进程真实扫描（window.api.getState / getProjectDetail），
   写入（标记 / 备注 / 产出备注 / 改名）全部走主进程校验后落盘。 */

/* =====================================================================
   图标
   ===================================================================== */
var IC = {
  clock:'<circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.8 1.6"/>',
  grid:'<rect x="3.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="3.25" y="11.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="11.25" width="5.5" height="5.5" rx="1.2"/>',
  film:'<rect x="3" y="4.5" width="14" height="11" rx="1.6"/><path d="M7.5 4.5v11M12.5 4.5v11"/><path d="M3 8h4.5M3 12h4.5M12.5 8H17M12.5 12H17"/>',
  /* RC39 反馈 F：序列帧独立图标（叠放的帧），与视频胶片图标区分形状，不只靠颜色 */
  sequence:'<rect x="3.2" y="6.2" width="10.4" height="10.4" rx="1.6"/><path d="M6.6 3.4h10.2v10.2"/><path d="M6.1 11.2h4.6M6.1 13.8h3.2"/>',
  gear:'<circle cx="10" cy="10" r="5.4"/><circle cx="10" cy="10" r="2.2"/><path d="M10 4.6V2.8M10 17.2v-1.8M15.4 10h1.8M2.8 10h1.8M13.8 6.2l1.3-1.3M4.9 15.1l1.3-1.3M13.8 13.8l1.3 1.3M4.9 4.9l1.3 1.3"/>',
  list:'<path d="M4 6h12M4 10h12M4 14h12"/>',
  sliders:'<path d="M4 6h12M4 10h12M4 14h12"/><circle cx="8" cy="6" r="1.6" fill="var(--surface)"/><circle cx="13" cy="10" r="1.6" fill="var(--surface)"/><circle cx="7" cy="14" r="1.6" fill="var(--surface)"/>',
  star:'<path d="M10 3.5l2 4.1 4.5.6-3.3 3.2.8 4.5-4-2.1-4 2.1.8-4.5L3.5 8.2 8 7.6z"/>',
  layout:'<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M3 8h14M8 8v8"/>',
  info:'<circle cx="10" cy="10" r="7"/><path d="M10 9v4M10 6.6v.1"/>',
  folder:'<path d="M3 6.5A1.5 1.5 0 014.5 5h3l1.5 2h6A1.5 1.5 0 0116.5 8.5v6A1.5 1.5 0 0115 16H4.5A1.5 1.5 0 013 14.5v-8z"/>',
  folderOpen:'<path d="M3 15V6.5A1.5 1.5 0 014.5 5h3l1.5 2h5A1.5 1.5 0 0115.5 8.5V10"/><path d="M3 15l2-5h13l-2 5z"/>',
  file:'<path d="M6 3h5l3 3v11H6z"/><path d="M11 3v3h3"/>',
  image:'<rect x="3" y="4.5" width="14" height="11" rx="1.8"/><circle cx="7.3" cy="8.4" r="1.4"/><path d="M3.6 14l4-3.6 3 2.6 2.4-2 3.4 3"/>',
  audio:'<path d="M8 14.5V5.5l7-1.6v9"/><circle cx="6" cy="14.5" r="2"/><circle cx="13" cy="12.9" r="2"/>',
  copy:'<rect x="7" y="7" width="9" height="9" rx="1.2"/><path d="M13 7V4.5A1.5 1.5 0 0011.5 3h-7A1.5 1.5 0 003 4.5v7A1.5 1.5 0 004.5 13H7"/>',
  refresh:'<path d="M16 10a6 6 0 11-1.8-4.3M16 3.6V7h-3.4"/>',
  external:'<path d="M11 4h5v5M16 4l-7 7M8 5H5.5A1.5 1.5 0 004 6.5v8A1.5 1.5 0 005.5 16h8a1.5 1.5 0 001.5-1.5V12"/>',
  close:'<path d="M5 5l10 10M15 5L5 15"/>',
  check:'<path d="M4.5 10.5l3.5 3.5L15.5 6"/>',
  alert:'<path d="M10 3l7 13H3z"/><path d="M10 8v3.5M10 13.4v.1"/>',
  search:'<circle cx="9" cy="9" r="5.5"/><path d="M13 13l4 4"/>',
  chevronRight:'<path d="M8 5l5 5-5 5"/>',
  arrowUpRight:'<path d="M6.5 13.5l7-7M8.5 6.5h5v5"/>',
  back:'<path d="M12 5l-5 5 5 5"/>',
  download:'<path d="M10 3v9M6 8.5l4 4 4-4M4 16h12"/>',
  restore:'<path d="M4 10a6 6 0 106-6 6 6 0 00-4.2 1.7L4 7.5"/><path d="M4 3.5V7.5h4"/>',
  brand:'<rect x="3" y="3" width="14" height="14" rx="4"/><path d="M7 8h6M7 12h4"/>',
  half:'<circle cx="10" cy="10" r="7"/><path d="M10 3a7 7 0 010 14z" style="fill:currentColor;stroke:none"/>',
  sun:'<circle cx="10" cy="10" r="3.6"/><path d="M10 2.6v1.6M10 15.8v1.6M2.6 10h1.6M15.8 10h1.6M4.8 4.8l1.1 1.1M14.1 14.1l1.1 1.1M15.2 4.8l-1.1 1.1M5.9 14.1l-1.1 1.1"/>',
  moon:'<path d="M16.2 12.4A6.8 6.8 0 017.6 3.8a7 7 0 108.6 8.6z"/>',
  plus:'<path d="M10 4v12M4 10h12"/>',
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
/* 备注预览（RC24）：列表里最多显示两行（CSS clamp），完整内容放 title 和检查器。
   先去掉开头空白 / 空行，避免多行备注第一行为空导致预览一片空白。 */
function notePreview(s){
  return String(s || '').replace(/\r/g, '').replace(/^\s+/, '');
}
/* 备注完整内容（title / 悬浮查看）：编辑器上限 2000 字，这里原样给出，
   不再二次截断，避免悬停看到的和检查器里的不一致。 */
function noteTitle(s){
  return String(s || '').replace(/\r/g, '').trim();
}
function dirOf(p){
  var s = String(p || '');
  var i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  return i > 0 ? s.slice(0, i) : s;
}

var KINDS = { AE:'After Effects', PR:'Premiere Pro', C4D:'Cinema 4D', BL:'Blender' };
var MARK_LABEL = { main:'主工程', key:'重点', test:'测试' };
var GROUP_TITLE = { today:'今天', yesterday:'昨天', week:'本周', older:'更早' };
var GROUP_ORDER = ['today','yesterday','week','older'];

/* RC18：标记图标（SVG，26px 圆形徽章；不是文字） */
var MARK_SVG = {
  main:'<path d="M10 2.4l2.35 4.76 5.25.76-3.8 3.7.9 5.23L10 14.38l-4.7 2.47.9-5.23-3.8-3.7 5.25-.76z" fill="currentColor" stroke="none"/>',
  key:'<path d="M5.3 2.6v14.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"/><path d="M6.1 3.1h8.6l-1.9 3.35 1.9 3.35H6.1z" fill="currentColor" stroke="none"/>',
  test:'<path d="M8.1 3h3.8M8.5 3v4.2l-3.9 7.1A1.9 1.9 0 006.3 17.2h7.4a1.9 1.9 0 001.7-2.9L11.5 7.2V3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.4 11.6h7.2l1.5 2.6H4.9z" fill="currentColor" stroke="none"/>',
  none:'<circle cx="10" cy="10" r="2.7" fill="none" stroke="currentColor" stroke-width="1.4"/>'
};

var OUT_CATS = [
  { key:'DRAFT',  label:'DRAFT 草稿' },
  { key:'REVIEW', label:'REVIEW 审片' },
  { key:'FINAL',  label:'FINAL 最终交付' },
  { key:'POSTER', label:'POSTER 封面' }
];
/* 产出交付状态（2A，手动标记，与目录推断的产出分类独立） */
var OUT_STATUS_CHOICES = [
  { key:'', label:'未标记' },
  { key:'in_progress', label:'进行中' },
  { key:'final', label:'定稿' },
  { key:'delivered', label:'已交付' }
];

var FONT_STEPS = [
  { key:'small', label:'小', sample:'12px' },
  { key:'standard', label:'标准', sample:'13px' },
  { key:'large', label:'大', sample:'14px' },
  { key:'xlarge', label:'特大', sample:'15px' }
];
var DENSITY_STEPS = [
  { key:'compact', label:'紧凑', sample:'行高 54' },
  { key:'standard', label:'标准', sample:'行高 58' },
  { key:'relaxed', label:'宽松', sample:'行高 62' }
];

/* 外观默认值（「恢复默认」与首次启动一致） */
var UI_DEFAULTS = {
  theme: 'light', zoomScale: 100, fontFamily: 'default', fontSize: 'standard',
  density: 'standard', accent: 'jade', motion: 'standard',
  sidebarWidth: 240, timeFormat: 'relative', timeGroup: 'day',
  /* RC21：导航布局 top = 顶栏居中胶囊（默认）/ side = 240px 左侧栏 */
  navLayout: 'top',
  /* RC24：全部项目卡片封面大字 number = 编号（默认）/ name = 项目名 */
  cardCover: 'number',
  /* v3.0：悬浮球样式 helper = 小助手（默认）/ nib / porcelain / mark / ring / note */
  ballStyle: 'helper',
  /* RC36：「显示悬浮球」默认开启；关闭后隐藏桌面悬浮球（快捷键仍可唤起速记面板） */
  showBall: true
};
var THEME_STEPS = [
  { key:'light', label:'浅色' },
  { key:'dark', label:'深色' },
  { key:'system', label:'跟随系统' }
];
var ZOOM_STEPS = [
  { key:90, label:'90%' }, { key:100, label:'100%' },
  { key:110, label:'110%' }, { key:125, label:'125%' }
];
var FAMILY_STEPS = [
  { key:'default', label:'默认' },
  { key:'system', label:'系统' }
];
var ACCENT_STEPS = [
  { key:'jade', label:'玉青', color:'#0F766E' },
  { key:'indigo', label:'靛蓝', color:'#2557D6' },
  { key:'graphite', label:'石墨', color:'#3F4650' }
];
var MOTION_STEPS = [
  { key:'standard', label:'标准' },
  { key:'reduced', label:'减少' }
];
var SIDEBAR_STEPS = [
  { key:220, label:'220' }, { key:240, label:'240' }, { key:260, label:'260' }
];
var TIME_STEPS = [
  { key:'relative', label:'相对' },
  { key:'absolute', label:'绝对' }
];
var TIME_GROUP_STEPS = [
  { key:'day', label:'相对' },
  { key:'week', label:'按周' },
  { key:'month', label:'按月' }
];
/* RC24：全部项目卡片封面大字 */
var CARD_COVER_STEPS = [
  { key:'number', label:'编号' },
  { key:'name', label:'项目名' }
];
/* v3.0：悬浮球样式（6 种，默认 helper 小助手） */
var BALL_STYLE_STEPS = [
  { key:'helper',    label:'小助手',   desc:'默认' },
  { key:'nib',       label:'墨章笔尖' },
  { key:'porcelain', label:'白瓷笔尖' },
  { key:'mark',      label:'应用印记' },
  { key:'ring',      label:'状态环' },
  { key:'note',      label:'便签' }
];
var BALL_NIB_PATH = 'M30 12.2 C24.3 12.2 18.9 17 18.9 23.2 C18.9 27.4 20.9 31 23.3 34.2 L28.7 45.4 C29.2 46.5 29.5 47 30 47 C30.5 47 30.8 46.5 31.3 45.4 L36.7 34.2 C39.1 31 41.1 27.4 41.1 23.2 C41.1 17 35.7 12.2 30 12.2 Z';

/* 设置菜单：项目根目录 / 软件与插件 / 规则模板 / 外观 / 关于。
   RC23：「关于」从左侧栏页脚移入导航，排在「外观」之后，仍打开独立页。 */
var SET_SECTIONS = [
  { key:'root',       group:'常规', label:'项目根目录', ic:'folder',   kw:'项目 根目录 路径 文件夹 扫描 示例' },
  { key:'plugins',    group:'常规', label:'软件与插件', ic:'layout',   kw:'软件 插件 AE C4D Blender PR 部署 安装' },
  { key:'rules',      group:'常规', label:'规则模板',   ic:'list',     kw:'规则 模板 标准目录 命名 命名模式 简洁 标准 扫描' },
  { key:'appearance', group:'外观', label:'外观',       ic:'half',     kw:'主题 浅色 深色 暗色 跟随系统 外观 缩放 字体 字号 间距 强调色 动效 侧栏 时间 分组 按周 按月 卡片 封面 悬浮球 样式 小助手 笔尖 印记 状态环 便签' },
  { key:'about',      group:'外观', label:'关于',       ic:'info',     kw:'关于 版本 更新 检查更新 自动更新 更新源 更新源设置 国内源 国内 静态源 自定义 自定义地址 更新地址 切换更新源 GitHub 镜像 当前版本 软件信息 升级 托盘 后台 驻留 关闭 最小化 快捷键 全局快捷键 快速打开 悬浮球 速记 面板 当前工程 单实例 托盘图标' }
];
var SET_GROUPS = [
  { key:'常规', title:'常规', sections:['root','plugins','rules'] },
  { key:'外观', title:'外观', sections:['appearance','about'] }
];
var SET_APPEARANCE_KEYS = ['theme','zoom','fontFamily','fontSize','density','accent','motion','sidebarWidth','timeFormat','timeGroup','cardCover','ballStyle','showBall'];
var APPEARANCE_ITEMS = [
  { key:'theme',       label:'主题',         kw:'主题 浅色 深色 暗色 跟随系统 外观' },
  { key:'zoom',        label:'界面缩放',     kw:'界面 缩放 比例 大小 90 100 110 125' },
  { key:'fontFamily',  label:'界面字体',     kw:'字体 Geist 系统 微软雅黑 Segoe 外观' },
  { key:'fontSize',    label:'字号',         kw:'字号 字体大小 文字 小 标准 大 特大' },
  { key:'density',     label:'间距',         kw:'间距 行高 紧凑 标准 宽松 版式' },
  { key:'accent',      label:'强调色',       kw:'强调色 主题色 玉青 靛蓝 石墨 按钮 选中' },
  { key:'motion',      label:'动效',         kw:'动效 动画 过渡 减少 折叠' },
  { key:'sidebarWidth',label:'侧栏宽度',     kw:'侧栏 宽度 220 240 260' },
  { key:'timeFormat',  label:'时间显示',     kw:'时间 相对 绝对 显示 今天 昨天 日期 时间' },
  { key:'timeGroup',   label:'时间分组方式', kw:'时间 分组 相对 今天 昨天 本周 更早 按周 按月 折叠' },
  { key:'cardCover',   label:'卡片封面',     kw:'卡片 封面 编号 项目名 全部项目 大字 图形' },
  { key:'ballStyle',   label:'悬浮球样式',   kw:'悬浮球 球 样式 外观 速记 小助手 笔尖 印章 便签 圆角 主题' },
  { key:'showBall',    label:'显示悬浮球',   kw:'显示悬浮球 显示 隐藏 悬浮球 开关 外观 速记 桌面' }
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
  returnPage: 'recent',
  setting: 'root',
  setQ: '',
  setComposing: false,
  focusSetQ: false,
  pendingHitScroll: false,
  /* RC38：切分区/重新进入设置时强制回顶；同分区子操作重绘保留滚动位置。 */
  settingsForceTop: false,
  resetConfirm: false,
  wallMode: 'cards',
  recentView: 'changes',
  recentOutType: 'all',
  /* RC39 反馈 E/G：最近产出「聚焦当前项目」开关（默认关，保持跨项目总览）+ 右侧详情选中的产出 key */
  recentOutFocus: false,
  recentOutSel: null,
  recentOutputs: { rows: [], loading: false, loaded: false, partial: false, scanning: false, generatedAt: 0, seq: 0, root: '', error: '', total: 0, capped: false, projectCapped: false, globalCapped: false, perProjectLimit: 0, globalLimit: 0 },
  recentOutShown: 0,
  recentOutsLoadSeq: 0,
  recentOutKeepScroll: null,
  wallGroup: 'time',
  wallCollapsed: [],
  detailView: 'eng',
  detailKind: 'all',
  detailMark: 'all',
  outCat: 'all',
  inspW: 380,
  detailId: null,
  detailPath: null,
  detail: null,
  /* RC39 P0：主进程异步补算结构计数后推送的最新结果（按项目路径缓存，用于补丁早于详情响应到达的竞态） */
  detailStructureUpdates: {},
  selected: null,
  detailSel: null,
  outSel: null,
  linkPicker: null,
  /* RC36：工程检查器「相关产出」跨项目懒加载缓存（key = 规范化项目路径，随数据版本 projOutsVer 失效） */
  projOutsCache: {},
  projOutsVer: 1,
  projOutsFetches: 0,
  projOutsDebugDelay: 0,
  projOutsDebugFail: {}, // 仅回归钩子：投影路径 → 注入的失败文案（不触碰磁盘；用于稳定验证 .ro-stale 过期态）
  kind: 'all',
  onlyActive: false,
  recentMark: 'all',
  ui: Object.assign({}, UI_DEFAULTS),
  appearance: { fontScale:'standard', density:'standard' },
  query: { recent:'', all:'', detail:'', out:'' },
  focusQ: null,
  focusKey: null,
  scrollSel: false,
  defaults: { author:'', resolution:'1080p' },
  defaultsComposing: false,
  renaming: null,
  renameDraft: '',
  renamePreview: null,
  renameToken: 0,
  newProj: { open:false, busy:false, info:null, preview:null, token:0, error:'' },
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
  /* RC39：启动自动同步旧版插件的结果（含轻量提示列表；仅正常启动非测试模式才可能有） */
  pluginAutoSync: null,
  softwareIcons: null,
  update: null,
  /* RC37 更新源设置（设置 → 关于）：保存中 / 最近一次错误 / 正在编辑的待保存选项 / 自定义地址草稿 */
  updateSourceSaving: false,
  updateSourceError: '',
  updateSourceErrorKind: '',
  updateSourcePicked: null,
  updateCustomDraft: null,
  shortcutRecording: false,
  shortcutSaving: false,
  shortcutPreview: '',
  shortcutFeedback: null
};

var main = document.getElementById('main');
var appShell = document.getElementById('shell');
var settingsShell = document.getElementById('settings-shell');
var obLayer = document.getElementById('ob-layer');
var toastTimer = null;
var renameTimer = null;
var noteSaveChain = Promise.resolve();
var noteSaveSeq = 0;
var noteSaveDone = {}; // key → 本窗口最近一次保存的结果 {seq, value, dropped}
var systemThemeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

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
/* id 用于索引；界面上显示的编号取 code。 */
function codeOf(x){
  if (!x) return '';
  if (typeof x === 'object') {
    if (typeof x.code === 'string') return x.code;
    x = x.id || '';
  }
  var id = String(x);
  var i = id.indexOf('~');
  if (i < 0) return id;
  var p = projectById(id);
  if (p && typeof p.code === 'string') return p.code;
  return id.slice(0, i) === 'L' ? '' : id.slice(0, i);
}
function codeJoin(x, name, sep){ return [codeOf(x), name || ''].filter(Boolean).join(sep); }
function dupTitle(p){ return '另一个使用编号 ' + codeOf(p) + ' 的项目：\n' + (p.duplicatePaths || []).join('\n'); }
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
    mtime: Number(e.mtime) || 0,
    time: e.time || e.mtimeRel || '',
    modified: e.modified || e.mtimeLabel || '',
    projId: e.projId || (p && p.id) || '',
    projName: e.projName || (p && p.name) || '',
    projPath: e.projPath || (p && p.path) || '',
    /* RC36：工程检查器「所属项目」色块与详情页头 / 最近改动同口径（客户色 + 固定母题） */
    projClient: e.projClient || (p && p.client) || ''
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
   时间分组（RC18：今天/昨天/本周/更早 · 按周 · 按月，全站跟随设置）
   ===================================================================== */
function startOfDay(ms){ var d = new Date(ms); d.setHours(0,0,0,0); return d.getTime(); }
function startOfWeekMs(ms){
  var d = new Date(startOfDay(ms));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
function dayKeyOf(ms){
  var n = Number(ms) || 0;
  if (!n) return 'older';
  var b = dayBucketOf(n);
  if (b === 'today') return 'today';
  if (b === 'yesterday') return 'yesterday';
  if (n >= startOfWeekMs(timeNow())) return 'week';
  return 'older';
}
function monthKeyOf(ms){
  var n = Number(ms) || 0;
  if (!n) return 'older';
  var d = new Date(n);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
}
function monthTitleOf(key){
  if (key === 'older') return '更早';
  var m = String(key).match(/^(\d{4})-(\d{2})$/);
  return m ? (parseInt(m[1], 10) + ' 年 ' + parseInt(m[2], 10) + ' 月') : key;
}
function dateKeyOf(ms){
  var d = new Date(ms);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function isoWeekNo(ms){
  var d = new Date(ms);
  var target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var dayNr = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  var firstThursday = new Date(target.getFullYear(), 0, 4);
  var fd = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - fd + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / 604800000);
}
function weekTitleOf(weekStart){
  var nowStart = startOfWeekMs(timeNow());
  if (weekStart === nowStart) return '本周';
  if (weekStart === nowStart - 7 * 86400000) return '上周';
  var d = new Date(weekStart);
  return d.getFullYear() + ' 年第 ' + isoWeekNo(weekStart) + ' 周';
}
function timeGroupMode(){
  var m = S.ui && S.ui.timeGroup;
  return ['day','week','month'].indexOf(m) >= 0 ? m : 'day';
}
/* RC19：页头紧凑分组控件，与 设置→外观→时间分组方式 是同一项配置。 */
var PAGE_GROUP_STEPS = [
  { key:'day', label:'相对', title:'今天 / 昨天 / 本周 / 更早（默认）' },
  { key:'week', label:'按周', title:'按 ISO 周分组' },
  { key:'month', label:'按月', title:'按自然月分组' }
];
function pageGroupControl(){
  var cur = timeGroupMode();
  return '<div class="grpctl" title="时间分组方式，与 设置→外观 同步；改一处全站生效">' +
    '<span class="grpctl-label">分组</span>' +
    '<div class="seg seg-sm" role="group" aria-label="时间分组方式">' +
      PAGE_GROUP_STEPS.map(function(s){
        return '<button type="button" data-ui="timeGroup" data-val="' + s.key + '" aria-pressed="' + (cur === s.key) + '" title="' + esc(s.title) + '">' + esc(s.label) + '</button>';
      }).join('') +
    '</div></div>';
}
function groupDefOf(ms, mode){
  var n = Number(ms) || 0;
  if (!n) return { key:'older', title:'更早', ms:0 };
  if (mode === 'month') {
    var mk = monthKeyOf(n);
    return { key:mk, title:monthTitleOf(mk), ms:n };
  }
  if (mode === 'week') {
    var ws = startOfWeekMs(n);
    return { key:'w' + dateKeyOf(ws), title:weekTitleOf(ws), ms:n };
  }
  var dk = dayKeyOf(n);
  return { key:dk, title:GROUP_TITLE[dk], ms:n };
}
/* 通用分组：按分组键聚合后按最近时间倒序，「更早」永远最后。 */
function groupedBy(list, mtimeOf, mode){
  var map = {}, maxMs = {}, order = [], titles = {};
  (list || []).forEach(function(x){
    var ms = Number(mtimeOf ? mtimeOf(x) : x.mtime) || 0;
    var def = groupDefOf(ms, mode);
    if (!map[def.key]) { map[def.key] = []; maxMs[def.key] = 0; order.push(def.key); titles[def.key] = def.title; }
    map[def.key].push(x);
    if (ms > maxMs[def.key]) maxMs[def.key] = ms;
  });
  order.sort(function(a, b){
    if (a === 'older') return 1;
    if (b === 'older') return -1;
    if (maxMs[a] !== maxMs[b]) return maxMs[b] - maxMs[a];
    return a < b ? 1 : a > b ? -1 : 0;
  });
  return order.map(function(k){ return { key:k, title:titles[k], items:map[k] }; });
}
function timeGroupsOf(list, mtimeOf, mode){
  return groupedBy(list, mtimeOf || function(x){ return x.mtime; }, mode || 'day');
}
function wallGroupsOf(list){
  return groupedBy(list, function(p){ return p.modified; }, timeGroupMode());
}
function groupCollapsed(key){ return S.wallCollapsed.indexOf(key) >= 0; }
/* 兼容旧名 */
function monthCollapsed(key){ return groupCollapsed(key); }
/* 可折叠分组标题：右侧数量 + ▾/▸，标题点击折叠；折叠动画遵循「动效」设置。 */
function groupHeadHtml(g, countText){
  var collapsed = groupCollapsed(g.key);
  return '<div class="gh gh-fold" data-fold-group="' + esc(g.key) + '" role="button" tabindex="0"' +
    ' aria-expanded="' + (collapsed ? 'false' : 'true') + '" title="' + (collapsed ? '展开' : '折叠') + '该组">' +
    '<span class="gh-t">' + esc(g.title) + '</span>' +
    '<span class="ln"></span><span class="gh-count">' + esc(countText) + '</span>' +
    '<span class="gh-arrow" aria-hidden="true">' + (collapsed ? '▸' : '▾') + '</span></div>';
}

/* 时间显示：今天 / 昨天附具体时分（今天 14:32 / 昨天 09:18）；超过两天显示具体日期
   （同年 12-11 16:48，跨年 2026-12-12）；绝对模式（今天 16:48 / 2026-12-12）。
   全站共用同一个入口，列表、检查器、详情保持一致。
   今天/昨天按本地自然日判定，与时间分组共用同一时钟（render() 内一次快照），
   避免跨午夜时行文本与分组头/卡片角标不一致。 */
var renderClockMs = 0;
function timeNow(){ return renderClockMs || Date.now(); }
function pad2(n){ return (n < 10 ? '0' : '') + n; }
function startOfDayMs(ms){ var d = new Date(ms); d.setHours(0,0,0,0); return d.getTime(); }
function hmOf(d){ return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
/* 完整日期时间（含秒），用于 title 悬浮提示；无有效时间戳时回退已有 full。 */
function fullFromMs(ms){
  var d = new Date(Number(ms) || 0);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hmOf(d) + ':' + pad2(d.getSeconds());
}
function titleTime(ms, fallback){
  var n = Number(ms) || 0;
  if (isFinite(n) && n > 0) return fullFromMs(n);
  return String(fallback || '');
}
/* 本地自然日归属：today / yesterday / earlier（分组与时间文案同一判定基准）。 */
function dayBucketOf(ms, now){
  var ref = now == null ? timeNow() : now;
  var today = startOfDayMs(ref);
  var mday = startOfDayMs(Number(ms) || 0);
  if (mday >= today) return 'today';
  if (mday >= today - 86400000) return 'yesterday';
  return 'earlier';
}
function relFromMs(ms, now){
  var n = Number(ms) || 0;
  if (!isFinite(n) || n <= 0) return '—';
  var ref = now == null ? timeNow() : now;
  var bucket = dayBucketOf(n, ref);
  var d = new Date(n);
  if (bucket === 'today') return '今天 ' + hmOf(d);
  if (bucket === 'yesterday') return '昨天 ' + hmOf(d);
  if (d.getFullYear() === new Date(ref).getFullYear()) {
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hmOf(d);
  }
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function absFromMs(ms){
  var n = Number(ms) || 0;
  if (!n) return '';
  var d = new Date(n);
  var date = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  var now = new Date(timeNow());
  var todayKey = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  if (date === todayKey) return hmOf(d);
  return date;
}
function absFromFull(full){
  var m = String(full || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return String(full || '');
  var today = new Date(timeNow());
  var todayKey = today.getFullYear() + '-' + pad2(today.getMonth() + 1) + '-' + pad2(today.getDate());
  if (m[4] && (m[1] + '-' + m[2] + '-' + m[3]) === todayKey) return m[4] + ':' + m[5];
  return m[1] + '-' + m[2] + '-' + m[3];
}
function displayTime(rel, full, ms){
  var n = Number(ms);
  if (S.ui && S.ui.timeFormat === 'absolute') {
    if (isFinite(n) && n > 0) return absFromMs(n);
    return absFromFull(full) || rel || '—';
  }
  /* 相对时间按 mtime 现算：应用跨过午夜后行文本与分组头保持一致。 */
  if (isFinite(n) && n > 0) return relFromMs(n);
  if (rel) return rel;
  return full || '—';
}


/* =====================================================================
   小组件
   ===================================================================== */
/* RC22：全部项目的 28px 字母牌。按客户哈希 → 固定色调，同一客户所有项目同底色；
   客户为空或「—」时回退到项目名，保证每个项目仍有稳定底色。 */
var TILE_TONES = ['jade', 'amber', 'blue', 'violet', 'slate', 'rose'];
function projectTone(name, client){
  var key = String(client || '').trim();
  if (!key || key === '—') key = String(name || '').trim();
  var h = 0;
  for (var i = 0; i < key.length; i++) h = ((h * 31) + key.charCodeAt(i)) >>> 0;
  return TILE_TONES[h % TILE_TONES.length];
}
function projectTile(name, client, active){
  var c = String(name || '?').trim().charAt(0).toUpperCase();
  return '<span class="ptile tone-' + projectTone(name, client) + (active ? ' is-active' : '') + '" aria-hidden="true">' + esc(c) + '</span>';
}
function kindTag(k){
  if (!k) return '';
  return '<span class="kind ' + esc(k) + '" title="' + esc(KINDS[k] || '') + '" role="img" aria-label="' + esc(KINDS[k] || k) + '">' + esc(k) + '</span>';
}
/* RC23：类型文本缩写换成真实软件图标。
   图标来源与 设置→软件与插件 完全一致：优先主进程 app.getFileIcon 的真实图标，
   退而使用随包 SVG；两者都不可用时回退文本徽标。 */
var KIND_APP = { AE:'AE', C4D:'C4D', BL:'Blender', PR:'PR' };
function kindIconSrc(k){
  var app = KIND_APP[k];
  if (!app) return '';
  return pluginIconSrc(app);
}
function kindIconHtml(k, size){
  if (!k || !KINDS[k]) return '';
  var src = kindIconSrc(k);
  if (!src) return kindTag(k);
  var px = size || 17;
  return '<span class="kicon" title="' + esc(KINDS[k]) + '" role="img" aria-label="' + esc(KINDS[k]) + '">' +
    '<img src="' + esc(src) + '" alt="" width="' + px + '" height="' + px + '" data-kind="' + esc(k) + '">' +
  '</span>';
}
function markHtml(m){
  var k = (m === 'main' || m === 'key' || m === 'test') ? m : 'none';
  var title = k === 'none' ? '未标记' : MARK_LABEL[k];
  var body = '<svg viewBox="0 0 20 20" aria-hidden="true">' + MARK_SVG[k] + '</svg>';
  // RC23：已标记的图标可点击取消标记；未标记保持普通图标（不误导为可切换）。
  if (k === 'none') {
    return '<span class="mark ' + k + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' + body + '</span>';
  }
  return '<button class="mark ' + k + '" type="button" data-act="row-mark" data-mark="' + k + '" title="' + esc(title + '，点击取消') + '" aria-label="' + esc(title + '，点击取消') + '">' + body + '</button>';
}
/* 主工程 / 重点名称旁的小标签（RC23）。 */
function markLabelHtml(m){
  if (m !== 'main' && m !== 'key') return '';
  return '<span class="mlabel ' + m + '">' + esc(MARK_LABEL[m]) + '</span>';
}
/* 主工程 / 重点行加极淡底色（主暖、重冷）；测试与未标记不加。选中行仍以玉青底为准（CSS 顺序保证）。 */
function markRowClass(m){
  if (m === 'main') return ' is-main';
  if (m === 'key') return ' is-key';
  return '';
}
function markBtnHtml(m, on){
  return '<button class="markbtn m-' + m + '" type="button" data-act="mark" data-mark="' + m + '" aria-pressed="' + (!!on) + '">' +
    '<svg viewBox="0 0 20 20" aria-hidden="true">' + MARK_SVG[m] + '</svg>' + esc(MARK_LABEL[m]) + '</button>';
}
function emptyState(title, desc, iconName, actionHtml){
  return '<div class="empty-state">' + ic(iconName || 'info', 34) +
    '<div class="empty-title">' + esc(title) + '</div>' +
    '<div class="empty-desc">' + esc(desc) + '</div>' +
    (actionHtml ? '<div class="empty-actions">' + actionHtml + '</div>' : '') + '</div>';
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
function recentBaseRows(){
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
function visibleRecent(){
  var rows = recentBaseRows();
  if (S.recentMark && S.recentMark !== 'all') {
    rows = rows.filter(function(it){ return it.mark === S.recentMark; });
  }
  return rows;
}
/* 最近改动：可见结果因任何筛选/搜索/改标记/刷新变化后，选中项不在可见结果中就清除选中与检查器；仍可见则保留。 */
function reconcileRecentSel(){
  if (!S.selected) return;
  var rows = visibleRecent();
  for (var i = 0; i < rows.length; i++) if (rows[i].key === S.selected) return;
  S.selected = null;
}
/* 按真实标记模型（main / key / test）筛选：计数在当前类型 / 只看当前项目 / 搜索范围内统计。 */
function recentMarkCounts(){
  var rows = recentBaseRows();
  var c = { all: rows.length, main: 0, key: 0, test: 0 };
  rows.forEach(function(it){ if (it.mark === 'main' || it.mark === 'key' || it.mark === 'test') c[it.mark]++; });
  return c;
}
function recentMarkName(m){
  if (m === 'main') return '主工程';
  if (m === 'key') return '重点工程';
  if (m === 'test') return '测试工程';
  return '工程';
}
function recentMarkControlHtml(){
  var c = recentMarkCounts();
  var defs = [['all','全部','显示全部工程'],['main','主工程','只看主工程'],['key','重点','只看重点工程'],['test','测试','只看测试工程']];
  return '<div class="markctl" title="按工程标记筛选">' +
    '<span class="grpctl-label">标记</span>' +
    '<div class="seg" role="group" aria-label="按工程标记筛选">' +
      defs.map(function(o){
        var on = (S.recentMark || 'all') === o[0];
        return '<button type="button" data-seg="mark" data-val="' + o[0] + '" data-focus-key="recent-mark-' + o[0] + '" aria-pressed="' + on + '" title="' + o[2] + '">' +
          o[1] + '<span class="n">' + (c[o[0]] || 0) + '</span></button>';
      }).join('') +
    '</div></div>';
}
function recentRowHtml(it){
  var isCur = activeId() && it.projId === activeId();
  var note = it.note ? notePreview(it.note) : '';
  return '<div class="rrow' + markRowClass(it.mark) + '" data-key="' + esc(it.key) + '" aria-selected="' + (S.selected === it.key) + '">' +
    markHtml(it.mark) +
    '<div class="rname-wrap" style="min-width:0">' +
      '<div class="rname-line"><span class="rname" title="' + esc(it.name) + '">' + esc(it.name) + '</span>' + markLabelHtml(it.mark) + '</div>' +
      '<div class="rnote' + (note ? '' : ' is-empty') + '" title="' + esc(note ? noteTitle(it.note) : '无备注') + '">' + esc(note || '无备注') + '</div>' +
    '</div>' +
    '<button class="rproj" type="button" data-proj="' + esc(it.projId) + '" title="进入项目详情">' +
      projectMarkHtml({ id: it.projId, name: it.projName, client: it.projClient }, 'rproj-mark') + '<span>' + esc(it.projName) + '</span>' +
      (isCur ? '<span class="cur-badge" title="当前激活项目">当前</span>' : '') + ic('chevronRight', 12) + '</button>' +
    kindIconHtml(it.kind) +
    '<span class="rtime" title="' + esc(titleTime(it.mtime, it.modified)) + '">' + esc(displayTime(it.time, it.modified, it.mtime)) + '</span>' +
  '</div>';
}
/* =====================================================================
   RC39 Step 4：最近改动页「最近改动 | 最近产出」视图切换 + 跨项目最近产出
   - 数据来自主进程跨项目汇总索引（window.api.getRecentOutputs / onRecentOutputsUpdated）：
     先返回已确认台账快照（partial），后台异步扫描全部项目后推送完整结果；
   - 产出视图只列产出（视频 / 图片 / 音频 / 序列帧 / 其他文件），不含工程文件与改动；
   - 行操作：打开文件 / 打开文件夹（IPC 校验项目内或台账已确认外部路径）、跳转到项目详情产出页签；
     缺失文件保留并置灰提示，禁用打开操作；
   - 分组 / 折叠复用全站时间分组（timeGroupMode / wallCollapsedMonths），搜索与类型筛选与「最近改动」独立。
   ===================================================================== */
/* RC39 P2-2：长列表分页懒渲染（每页 60 行，按组渲染已加载部分，底部「显示更多」继续展开） */
var RECENT_OUTS_PAGE_SIZE = 60;
function recentOutShownLimit(){ return Math.max(RECENT_OUTS_PAGE_SIZE, Number(S.recentOutShown) || RECENT_OUTS_PAGE_SIZE); }
function resetRecentOutShown(){ S.recentOutShown = RECENT_OUTS_PAGE_SIZE; }
var RECENT_OUT_TYPE_DEFS = [
  { key:'all', label:'全部', icon:'file' },
  { key:'video', label:'视频', icon:'film' },
  { key:'image', label:'图片', icon:'image' },
  { key:'audio', label:'音频', icon:'audio' },
  { key:'sequence', label:'序列帧', icon:'sequence' },
  { key:'other', label:'其他', icon:'file' }
];
function recentOutTypeKey(r){
  var t = r && r.typeKey;
  if (t === 'video' || t === 'image' || t === 'audio' || t === 'sequence') return t;
  if (r && r.kind === 'sequence') return 'sequence';
  if (r){
    var k = outTypeInfo(r).key;
    if (k === 'video' || k === 'image' || k === 'audio' || k === 'sequence') return k;
  }
  return 'other';
}
function recentOutTypeDef(key){
  for (var i = 0; i < RECENT_OUT_TYPE_DEFS.length; i++) if (RECENT_OUT_TYPE_DEFS[i].key === key) return RECENT_OUT_TYPE_DEFS[i];
  return RECENT_OUT_TYPE_DEFS[RECENT_OUT_TYPE_DEFS.length - 1];
}
function recentOutTypeLabel(r){
  if (r && r.typeLabel) return String(r.typeLabel);
  var k = recentOutTypeKey(r);
  return k === 'other' ? '文件' : recentOutTypeDef(k).label;
}
function recentOutTypeIcon(r){
  var k = recentOutTypeKey(r);
  if (k === 'video') return 'film';
  if (k === 'sequence') return 'sequence';
  if (k === 'image') return 'image';
  if (k === 'audio') return 'audio';
  return 'file';
}
/* RC39 反馈 G：最近产出「聚焦当前项目」的当前项目口径（与悬浮球一致）：
   优先当前聚焦打开工程所属项目（主进程 state.focusProject），否则配置/主进程当前激活项目。 */
function currentFocusProject(){
  var s = st() || {};
  var fp = s.focusProject;
  if (fp && fp.id) {
    var list = s.projects || [];
    var byPath = fp.path ? projectByPath(fp.path) : null;
    if (byPath) return byPath;
    for (var i = 0; i < list.length; i++) if (list[i].id === fp.id) return list[i];
    return { id: fp.id, name: fp.name || '', path: fp.path || '' };
  }
  return activeProject();
}
function currentFocusProjectId(){
  var p = currentFocusProject();
  return p && p.id ? p.id : '';
}
/* RC39 复核 P3-1：主进程当前聚焦工程会随插件切换工程而变化，渲染层需在窗口重新获得焦点 /
   聚焦按钮点击时主动拉取，避免用旧的聚焦项目过滤或误关聚焦。 */
function applyFocusProjectFromMain(fpr){
  if (!S.state || !fpr || !fpr.ok) return false;
  var prevId = currentFocusProjectId();
  S.state.focusProject = fpr.focusProject || null;
  var nextId = currentFocusProjectId();
  if (prevId !== nextId && S.recentOutFocus) {
    resetRecentOutShown();
    reconcileRecentOutSel();
    if (S.page === 'recent' && S.recentView === 'outputs') refreshRecentOutputsView();
  }
  return prevId !== nextId;
}
async function refreshFocusProjectFromMain(){
  if (!S.state || !window.api || typeof window.api.getFocusProject !== 'function') return false;
  var fpr = null;
  try { fpr = await window.api.getFocusProject(); } catch (e) { fpr = null; }
  return applyFocusProjectFromMain(fpr);
}
function recentOutputFocusActive(){
  return !!(S.recentOutFocus && currentFocusProjectId());
}
/* 最近产出基础范围：类型 / 搜索之前，先按「聚焦当前项目」限定所属项目。 */
function recentOutputsScopeRows(){
  var rows = (S.recentOutputs && S.recentOutputs.rows) || [];
  if (!recentOutputFocusActive()) return rows;
  var fid = currentFocusProjectId();
  return rows.filter(function(r){ return r && r.projId === fid; });
}
function recentOutCounts(){
  var rows = recentOutputsScopeRows();
  var c = { all: rows.length, video: 0, image: 0, audio: 0, sequence: 0, other: 0 };
  rows.forEach(function(r){ c[recentOutTypeKey(r)]++; });
  return c;
}
function recentOutputRowByKey(key){
  var rows = (S.recentOutputs && S.recentOutputs.rows) || [];
  for (var i = 0; i < rows.length; i++) if (rows[i].key === key) return rows[i];
  return null;
}
function recentOutputsVisible(){
  var rows = recentOutputsScopeRows();
  var type = S.recentOutType || 'all';
  var q = String(S.query.out || '').trim().toLowerCase();
  return rows.filter(function(r){
    if (type !== 'all' && recentOutTypeKey(r) !== type) return false;
    if (!q) return true;
    var hay = [r.fileName, r.name, r.fullPath, r.relPath, r.sourceLabel, r.sourceHostLabel, r.note,
      r.projId, r.projName, r.projClient, r.projFullName, r.typeLabel, r.status, outStatusBadgeLabel(r),
      r.actionLabel, r.host, r.missing ? '已不存在 缺失' : '', r.outsideProject ? '项目外 外部' : '',
      recentOutTypeLabel(r)].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  });
}
function reconcileRecentOutSel(){
  if (S.recentOutFocus && !currentFocusProjectId()) { S.recentOutFocus = false; resetRecentOutShown(); }
  if (!S.recentOutSel) return;
  var rows = recentOutputsVisible();
  for (var i = 0; i < rows.length; i++) if (rows[i].key === S.recentOutSel) return;
  S.recentOutSel = null;
}
function recentOutputsStatusText(){
  var o = S.recentOutputs || {};
  if (o.partial) return ['正在补全扫描'];
  if (o.scanning) return ['后台刷新中'];
  return [];
}
/* =====================================================================
   RC40 缩略图：桌面端最近产出列表 / 右侧详情预览
   - 只对视频/图片/序列（非缺失、有路径）请求；音频/文件/缺失保留现有彩色类型图标
   - 主进程校验产出白名单并按 userData/thumbnails 缓存生成 data URL；失败/超时回退图标
   - 懒加载（IntersectionObserver，并发≤3）+ 渲染层按内容签名内存缓存；
     节点以 data-thumb-sig 标记请求身份，旧响应回来时若节点已重绘/筛选/换行则不写入
   ===================================================================== */
var outThumbMem = {};
var outThumbMemKeys = [];
var outThumbQueue = [];
var outThumbActive = 0;
var outThumbIO = null;
var outThumbStats = { requests: 0, active: 0, maxActive: 0, queue: 0 };
var OUT_THUMB_MEM_MAX = 400;
var OUT_THUMB_MEM_MAX_CHARS = 4 * 1024 * 1024;
var outThumbMemChars = 0;
function thumbSigFor(parts){
  var s = parts.join('|');
  var h1 = 2166136261 >>> 0;
  var h2 = 0x9e3779b9 >>> 0;
  for (var i = 0; i < s.length; i++){
    var c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return 't' + h1.toString(16) + h2.toString(16);
}
function recentOutThumbInfo(r, projectPath){
  if (!r) return null;
  if (r.missing || r.exists === false) return null;
  var typeKey = recentOutTypeKey(r);
  if (typeKey !== 'video' && typeKey !== 'image' && typeKey !== 'sequence') return null;
  var kind = String(r.kind || 'file').toLowerCase() === 'sequence' ? 'sequence' : 'file';
  if (kind === 'sequence' && !r.first) return null;
  var pp = String(projectPath || r.projPath || r.projectPath || '');
  if (!pp || !r.fullPath) return null;
  var isSeq = kind === 'sequence';
  var fullLower = String(r.fullPath || '').toLowerCase();
  var firstPath = isSeq ? (fullLower.replace(/[\\/]+$/, '') + '/' + String(r.first || '').toLowerCase()) : '';
  var firstMtime = isSeq ? (Number(r.firstMtimeMs) || Number(r.firstFrameMtimeMs) || 0) : 0;
  var firstSize = isSeq ? (Number(r.firstSize) || Number(r.firstFrameSize) || 0) : 0;
  var sigMtime = firstMtime > 0 ? firstMtime : (Number(r.mtimeMs != null ? r.mtimeMs : r.mtime) || 0);
  var sigSize = firstSize > 0 ? firstSize : (Number(r.size) || 0);
  var sig = thumbSigFor([pp.toLowerCase(), fullLower, kind, firstPath, String(r.first || '').toLowerCase(), String(r.prefix || '').toLowerCase(), sigMtime, sigSize]);
  return {
    sig: sig,
    payload: {
      projectPath: pp, fullPath: r.fullPath || '', relPath: r.relPath || '',
      kind: kind, first: r.first || '', prefix: r.prefix || ''
    }
  };
}
function outThumbMemSet(sig, val){
  var had = Object.prototype.hasOwnProperty.call(outThumbMem, sig);
  var prev = outThumbMem[sig];
  if (prev && prev.status === 'ok' && prev.dataUrl) outThumbMemChars -= prev.dataUrl.length;
  if (had){
    var idx = outThumbMemKeys.indexOf(sig);
    if (idx >= 0) outThumbMemKeys.splice(idx, 1);
  }
  outThumbMemKeys.push(sig);
  outThumbMem[sig] = val;
  if (val && val.status === 'ok' && val.dataUrl) outThumbMemChars += val.dataUrl.length;
  if (outThumbMemChars < 0) outThumbMemChars = 0;
  while ((outThumbMemKeys.length > OUT_THUMB_MEM_MAX || outThumbMemChars > OUT_THUMB_MEM_MAX_CHARS) && outThumbMemKeys.length > 1){
    var old = outThumbMemKeys.shift();
    if (old === sig) { outThumbMemKeys.push(old); break; }
    var oldVal = outThumbMem[old];
    if (oldVal && oldVal.status === 'ok' && oldVal.dataUrl) outThumbMemChars -= oldVal.dataUrl.length;
    delete outThumbMem[old];
  }
}
function applyOutThumbToNode(el, st, sig){
  if (!el || !el.isConnected || el.dataset.thumbSig !== sig) return;
  if (st.status === 'ok'){
    var img = el.querySelector('img.rout-thumb-img');
    if (!img){
      img = document.createElement('img');
      img.className = 'rout-thumb-img';
      img.alt = '';
      img.draggable = false;
      el.appendChild(img);
    }
    img.onerror = function(){
      if (!el.isConnected || el.dataset.thumbSig !== sig) return;
      var cur = outThumbMem[sig];
      if (cur && cur.status !== 'fail') outThumbMemSet(sig, { status:'fail' });
      applyOutThumbResult(sig);
    };
    if (img.getAttribute('src') !== st.dataUrl) img.src = st.dataUrl;
    el.classList.add('is-loaded');
    el.classList.remove('is-failed');
  } else if (st.status === 'fail'){
    el.classList.add('is-failed');
    el.classList.remove('is-loaded');
    var oldImg = el.querySelector('img.rout-thumb-img');
    if (oldImg) oldImg.remove();
  }
}
function applyOutThumbResult(sig){
  var st = outThumbMem[sig];
  if (!st || st.status === 'loading') return;
  var nodes = document.querySelectorAll('[data-thumb-sig="' + cssEscape(sig) + '"]');
  for (var i = 0; i < nodes.length; i++) applyOutThumbToNode(nodes[i], st, sig);
}
function pumpOutThumbQueue(){
  while (outThumbActive < 3 && outThumbQueue.length){
    var info = outThumbQueue.shift();
    outThumbActive++;
    outThumbStats.active = outThumbActive;
    outThumbStats.requests++;
    outThumbStats.queue = outThumbQueue.length;
    if (outThumbActive > outThumbStats.maxActive) outThumbStats.maxActive = outThumbActive;
    (function(item){
      var done = function(res){
        outThumbActive--;
        outThumbStats.active = outThumbActive;
        var ok = !!(res && res.ok && typeof res.dataUrl === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(res.dataUrl));
        if (ok){
          outThumbMemSet(item.sig, { status:'ok', dataUrl: res.dataUrl, width: Number(res.width) || 0, height: Number(res.height) || 0, bytes: Number(res.bytes) || 0, cacheHit: !!res.cacheHit });
        } else {
          outThumbMemSet(item.sig, { status:'fail' });
        }
        applyOutThumbResult(item.sig);
        pumpOutThumbQueue();
      };
      var p = null;
      try { p = Promise.resolve(window.api.getOutputThumbnail(item.payload)); } catch (e) { p = Promise.resolve(null); }
      Promise.resolve(p).then(done, function(){ done(null); });
    })(info);
  }
}
function ensureOutThumbRequest(info){
  if (!info || !window.api || typeof window.api.getOutputThumbnail !== 'function') return null;
  var st = outThumbMem[info.sig];
  if (st) return st;
  outThumbMemSet(info.sig, { status:'loading' });
  outThumbQueue.push(info);
  outThumbStats.queue = outThumbQueue.length;
  pumpOutThumbQueue();
  return outThumbMem[info.sig];
}
function outThumbTargetOfEl(el){
  if (!el || !el.dataset) return null;
  var scope = el.dataset.thumbScope || '';
  var key = el.dataset.thumbKey || '';
  if (scope === 'detail'){
    if (S.page !== 'detail' || !S.detail) return null;
    var outs = S.detail.outputs || [];
    for (var i = 0; i < outs.length; i++) if (outs[i] && outs[i].key === key) return { row: outs[i], projectPath: S.detail.path || '' };
    return null;
  }
  if (scope === 'recent' || !scope){
    var r = recentOutputRowByKey(key);
    if (!r) return null;
    return { row: r, projectPath: r.projPath || '' };
  }
  return null;
}
function setupRecentOutputThumbs(){
  if (outThumbIO){ try { outThumbIO.disconnect(); } catch (e) {} outThumbIO = null; }
  if (!S.state || !main || !main.querySelector) return;
  var recentOn = S.page === 'recent' && S.recentView === 'outputs';
  var detailOn = S.page === 'detail' && !!S.detail;
  if (!recentOn && !detailOn) return;
  var nodes = Array.prototype.slice.call(main.querySelectorAll('[data-thumb-sig]'));
  if (!nodes.length) return;
  var nodeInfo = new Map();
  var toObserve = [];
  nodes.forEach(function(el){
    var tgt = outThumbTargetOfEl(el);
    if (!tgt) return;
    var info = recentOutThumbInfo(tgt.row, tgt.projectPath);
    if (!info || info.sig !== el.dataset.thumbSig) return;
    var st = outThumbMem[info.sig];
    if (st && st.status === 'ok') { applyOutThumbToNode(el, st, info.sig); return; }
    if (st && st.status === 'fail') { applyOutThumbToNode(el, st, info.sig); return; }
    if (st && st.status === 'loading') return;
    nodeInfo.set(el, info);
    toObserve.push(el);
  });
  if (!toObserve.length) return;
  if (typeof IntersectionObserver !== 'function'){
    toObserve.forEach(function(el){ ensureOutThumbRequest(nodeInfo.get(el)); });
    return;
  }
  // 根用视口（null）：最近产出列表在 .scroll、项目详情列表/检查器分属 .pagebody 与同级 .insp，统一按视口+祖先裁剪懒加载
  outThumbIO = new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      if (!entry.isIntersecting) return;
      var el = entry.target;
      if (outThumbIO) { try { outThumbIO.unobserve(el); } catch (e) {} }
      var info = nodeInfo.get(el);
      if (info && el.isConnected && el.dataset.thumbSig === info.sig) ensureOutThumbRequest(info);
    });
  }, { root: null, rootMargin: '160px 0px' });
  toObserve.forEach(function(el){ outThumbIO.observe(el); });
}
function recentOutputRowHtml(r){
  var missing = !!r.missing || r.exists === false;
  var outside = !!r.outsideProject;
  var statusText = outStatusBadgeLabel(r);
  var typeKey = recentOutTypeKey(r);
  var tags = '<span class="rout-tag rout-tag-type">' + esc(recentOutTypeLabel(r)) + '</span>';
  if (r.kind === 'sequence') {
    var n = Number(r.frameCount) || 0;
    tags += '<span class="rout-tag">' + esc(n > 0 ? '序列 ' + n + ' 帧' : '序列') + '</span>';
  }
  if (statusText) tags += '<span class="rout-tag rout-tag-status">' + esc(statusText) + '</span>';
  if (outside) tags += '<span class="rout-tag rout-tag-ext" title="台账已确认登记的项目外产出">项目外</span>';
  if (missing) tags += '<span class="rout-tag rout-tag-miss">' + ic('alert', 11) + '已不存在</span>';
  var projTxt = [codeOf(r.projId), r.projName].filter(Boolean).join(' ');
  var meta = '<div class="rout-meta">' +
    (r.projId ? '<button class="rout-proj" type="button" data-proj="' + esc(r.projId) + '" title="进入项目详情：' + esc(projTxt) + '">' +
      projectMarkHtml({ id: r.projId, name: r.projName, client: r.projClient }, 'rout-proj-mark') +
      '<span class="rout-proj-txt"><b>' + esc(codeOf(r.projId)) + '</b>' + (r.projName ? '<span>' + esc(r.projName) + '</span>' : '') + '</span>' + ic('chevronRight', 11) + '</button>' : '') +
    (r.sourceLabel ? '<span class="rout-src" title="来源：' + esc(r.sourceLabel) + '">' + ic('file', 11) + '<span>' + esc(r.sourceLabel) + '</span></span>' : '') +
    (r.actionLabel ? '<span class="rout-src" title="' + esc(r.actionLabel) + '">' + esc(r.actionLabel) + '</span>' : '') +
    (r.note ? '<span class="rout-note" title="' + esc(noteTitle(r.note)) + '">' + esc(notePreview(r.note).split('\n')[0]) + '</span>' : '') +
  '</div>';
  var fullPath = String(r.fullPath || '');
  var relPath = String(r.relPath || '');
  var subParts = [];
  if (r.sizeLabel) subParts.push(r.sizeLabel);
  if (missing) subParts.push('文件已不存在');
  var subList = subParts.concat([missing ? '' : (relPath || fullPath)]).filter(Boolean);
  var timeLabel = displayTime('', r.mtimeLabel || '', r.mtimeMs);
  var dis = missing ? ' disabled' : '';
  var keyEsc = esc(r.key);
  var acts = '<div class="rout-acts">' +
    '<button class="btn sm rout-btn" type="button" data-act="open-recent-output" data-out-key="' + keyEsc + '" data-focus-key="recent-out-open-' + keyEsc + '"' + dis + ' title="打开产出文件">' + ic('external', 13) + '打开文件</button>' +
    '<button class="btn sm rout-btn" type="button" data-act="open-recent-output-folder" data-out-key="' + keyEsc + '" data-focus-key="recent-out-folder-' + keyEsc + '"' + dis + ' title="打开产出所在文件夹并选中该文件">' + ic('folderOpen', 13) + '打开文件夹</button>' +
  '</div>';
  var selected = S.recentOutSel === r.key;
  var thumbInfo = recentOutThumbInfo(r);
  var icHtml = '<span class="rout-ic rout-ic-' + esc(typeKey) + '" aria-hidden="true">' + ic(recentOutTypeIcon(r), 16) + '</span>';
  var leadHtml = thumbInfo
    ? '<span class="rout-thumb" data-thumb-sig="' + esc(thumbInfo.sig) + '" data-thumb-key="' + keyEsc + '" aria-hidden="true">' + icHtml + '</span>'
    : icHtml;
  return '<div class="recent-out-row' + (missing ? ' is-missing' : '') + (outside ? ' is-external' : '') + (selected ? ' is-selected' : '') + (thumbInfo ? ' has-thumb' : '') + '" data-out-key="' + keyEsc + '" aria-selected="' + (selected ? 'true' : 'false') + '" title="单击查看详情">' +
    leadHtml +
    '<div class="rout-main">' +
      '<div class="rout-line"><span class="rout-name" title="' + esc(fullPath || r.fileName) + '">' + esc(r.fileName) + '</span>' + tags + '</div>' +
      meta +
    '</div>' +
    '<div class="rout-side"><span class="rout-time" title="' + esc(titleTime(r.mtimeMs, r.mtimeLabel)) + '">' + esc(timeLabel || '—') + '</span>' +
      '<span class="rout-sub" title="' + esc(subList.join(' · ')) + '">' + esc(subList.join(' · ')) + '</span></div>' +
    acts +
  '</div>';
}
function recentOutputsEmptyHtml(hasRows){
  var q = String(S.query.out || '').trim();
  var typeOn = !!(S.recentOutType && S.recentOutType !== 'all');
  var focusOn = recentOutputFocusActive();
  var focusProj = focusOn ? currentFocusProject() : null;
  if (!hasRows) {
    if (S.recentOutputs && S.recentOutputs.error) {
      return emptyState('读取最近产出失败', S.recentOutputs.error, 'alert',
        '<button class="btn sm" type="button" data-act="recent-outs-retry" data-focus-key="recent-outs-retry">' + ic('refresh', 13) + '重试</button>');
    }
    return emptyState('暂无最近产出', '当前项目根目录下还没有扫描到视频、图片、音频等产出文件。', 'film',
      '<button class="btn sm" type="button" data-act="recent-outs-retry" data-focus-key="recent-outs-retry">' + ic('refresh', 13) + '重新扫描</button>');
  }
  var hasFilter = typeOn || !!q;
  if (focusOn && !hasFilter) {
    var fpTxt = focusProj ? codeJoin(focusProj, focusProj.name, ' ') : '当前项目';
    return emptyState('当前项目暂无产出',
      '当前项目「' + fpTxt + '」下还没有扫描到视频、图片、音频等产出文件。切回全部项目查看其他项目。',
      'film',
      '<button class="btn sm" type="button" data-act="recent-out-focus-clear" data-focus-key="recent-out-focus-clear">' + ic('refresh', 13) + '查看全部项目</button>');
  }
  return emptyState('没有匹配的产出',
    '当前类型或搜索条件下没有产出。清空搜索并切回「全部」查看。',
    'search',
    hasFilter ? '<button class="btn sm" type="button" data-act="recent-outs-clear" data-focus-key="recent-outs-clear">' + ic('refresh', 13) + '清除筛选</button>' : '');
}
/* RC39 反馈 E：最近产出右侧详情面板（单击行打开，不再跳到项目详情）。
   复用工程检查器的整高 .insp / .insp-head / .insp-body / .kv / .pathbox 结构与设计令牌；
   行数据已含项目、来源工程、台账状态、序列信息、备注等跨项目字段，无需额外请求。 */
function outputInspectorCommonHtml(o, ctx){
  o = o || {};
  ctx = ctx || {};
  var isRecentCtx = ctx.kind === 'recent';
  var proj = ctx.project || {};
  var missing = !!o.missing || o.exists === false;
  var outside = !!o.outsideProject;
  var typeKey = recentOutTypeKey(o);
  var typeLabel = recentOutTypeLabel(o);
  var statusText = outStatusBadgeLabel(o);
  var fullPath = String(o.fullPath || '');
  var fileName = String(o.fileName || o.name || (fullPath ? fullPath.split(/[\\/]/).pop() : '') || '');
  var titleName = String(o.name || o.fileName || '产出');
  var projId = String(proj.id || '');
  var projName = String(proj.name || '');
  var mtimeMs = Number(o.mtimeMs != null ? o.mtimeMs : o.mtime);
  if (!isFinite(mtimeMs)) mtimeMs = 0;
  var timeTitle = titleTime(mtimeMs, o.date || o.mtimeLabel || '');
  var timeLabel = displayTime('', o.mtimeLabel || o.date || '', mtimeMs);
  var catLabel = o.category ? outCatLabel(o.category) : '';
  var useTxt = outUseText(o);
  var isSeq = o.kind === 'sequence';
  var linked = o.linkedBy === 'manual' ? '手动关联' : (o.linkedBy === 'auto' ? '自动关联' : (o.ledgerId ? '台账登记' : ''));
  var dis = missing ? ' disabled' : '';
  var keyEsc = esc(o.key || '');
  var fullPathEsc = esc(fullPath);
  var thumbInfo = recentOutThumbInfo(o, (proj && proj.path) || o.projPath || '');
  var body = '';
  // 1) 240×135 预览：有缩略图走共用签名懒加载；无缩略图/失败保留彩色类型图标
  body += '<div class="rout-preview' + (thumbInfo ? '' : ' is-static') + '"' +
    (thumbInfo ? ' data-thumb-scope="' + (isRecentCtx ? 'recent' : 'detail') + '" data-thumb-sig="' + esc(thumbInfo.sig) + '" data-thumb-key="' + keyEsc + '"' : '') +
    ' aria-hidden="true"><span class="rout-ic rout-ic-' + esc(typeKey) + '">' + ic(recentOutTypeIcon(o), 16) + '</span></div>';
  // 2) 操作：打开产出 / 所在文件夹 / 在项目中查看（两处一致；IPC 各自沿用既有校验路径）
  var openAct = isRecentCtx ? 'open-recent-output' : 'open-file-out';
  var folderAct = isRecentCtx ? 'open-recent-output-folder' : 'show-in-folder';
  var folderAttrs = isRecentCtx
    ? ' data-out-key="' + keyEsc + '"'
    : outputFolderAttrs(o, ctx.project || null);
  body += '<div class="acts">' +
    '<button class="btn primary block" type="button" data-act="' + openAct + '" data-out-key="' + keyEsc + '" data-path="' + fullPathEsc + '"' + dis + ' title="打开产出文件">' + ic('external', 15) + '打开产出</button>' +
    '<button class="btn" type="button" data-act="' + folderAct + '"' + folderAttrs + ' aria-label="在文件夹中显示" title="在文件夹中显示"' + dis + '>' + ic('folderOpen', 16) + '</button>' +
  '</div>';
  body += '<div class="acts">' +
    '<button class="btn block" type="button" data-act="jump-recent-output" data-rproj="' + esc(projId) + '" data-out-key="' + esc(isRecentCtx ? (o.outputKey || '') : (o.key || o.fullPath || '')) + '" data-out-full="' + fullPathEsc + '" data-focus-key="' + esc(isRecentCtx ? ('recent-out-jump-' + o.key) : ('output-out-jump-' + o.key)) + '" title="跳转到项目详情「产出」页签并选中该产出"' + (projId ? '' : ' disabled') + '>' + ic('arrowUpRight', 15) + '在项目中查看</button>' +
  '</div>';
  // 3) 所属项目
  body += '<section data-insp-sec="project"><div class="field-h">所属项目</div>' +
    (projId ? '<button class="insp-proj" type="button" data-proj="' + esc(projId) + '" data-insp-proj="1" title="进入项目详情：' + esc(codeJoin(projId, projName, ' ')) + '">' +
      projectMarkHtml({ id: projId, name: projName, client: proj.client || '' }, 'insp-proj-mark') +
      '<span class="insp-proj-name">' + esc(codeJoin(projId, projName, ' ')) + '</span>' + ic('chevronRight', 12) + '</button>'
      : '<div class="ro-empty">未归属任何项目</div>') +
    ((linked || o.actionLabel || o.host) ? '<dl class="kv">' +
      (linked ? '<dt>关联方式</dt><dd>' + esc(linked) + '</dd>' : '') +
      (o.actionLabel ? '<dt>产出动作</dt><dd>' + esc(o.actionLabel) + '</dd>' : '') +
      (o.host ? '<dt>宿主</dt><dd>' + esc(o.host) + '</dd>' : '') +
    '</dl>' : '') +
  '</section>';
  // 4) 来源工程（统一 .insp-outs/.ro-row 列表行）
  body += outSourceSectionHtml(o);
  // 5) 文件信息
  var relDirTxt = o.relDir || (o.relPath ? String(o.relPath).replace(/[\\/][^\\/]*$/, '') : '');
  body += '<section data-insp-sec="file"><div class="field-h">文件信息</div><dl class="kv">' +
    '<dt>文件名</dt><dd class="rout-insp-name" title="' + esc(fileName) + '">' + esc(fileName || '—') + '</dd>' +
    '<dt>类型</dt><dd><span class="rout-insp-type"><span class="rout-ic rout-ic-' + esc(typeKey) + '" aria-hidden="true">' + ic(recentOutTypeIcon(o), 13) + '</span>' + esc(typeLabel) + '</span></dd>' +
    '<dt>状态</dt><dd>' + (statusText ? esc(statusText) : '未标记') + '</dd>' +
    '<dt>存在性</dt><dd class="rout-insp-exist' + (missing ? ' is-missing' : '') + '">' + (missing ? '已不存在（缺失）' : '存在') + (outside ? ' · 项目外' : '') + '</dd>' +
    (catLabel ? '<dt>分类</dt><dd>' + esc(catLabel) + '</dd>' : '') +
    '<dt>用途</dt><dd class="kv-use">' + esc(useTxt || '—') +
      '<span class="kv-note">按所在目录与扩展名推断，不读取画面内容</span></dd>' +
    (isSeq ? '<dt>帧数</dt><dd>' + esc(String(Number(o.frameCount) || 0) + ' 帧') + '</dd>' : '') +
    (o.ext ? '<dt>格式</dt><dd>' + esc(String(o.ext).replace(/^\./, '').toUpperCase()) + '</dd>' : '') +
    '<dt>大小</dt><dd>' + esc(o.sizeLabel || '—') + '</dd>' +
    '<dt>修改时间</dt><dd title="' + esc(timeTitle) + '">' + esc(timeLabel || '—') + '</dd>' +
    (relDirTxt ? '<dt>所在目录</dt><dd title="' + esc(relDirTxt) + '">' + esc(relDirTxt || '—') + '</dd>' : '') +
  '</dl></section>';
  if (isSeq) {
    body += '<section data-insp-sec="sequence"><div class="field-h">序列信息</div><dl class="kv">' +
      '<dt>帧数</dt><dd>' + esc(String(Number(o.frameCount) || 0) + ' 帧') + '</dd>' +
      '<dt>首帧</dt><dd class="rout-insp-mono">' + esc(o.first || '—') + '</dd>' +
      '<dt>末帧</dt><dd class="rout-insp-mono">' + esc(o.last || '—') + '</dd>' +
      (o.prefix ? '<dt>前缀</dt><dd class="rout-insp-mono">' + esc(o.prefix) + '</dd>' : '') +
    '</dl></section>';
  }
  // 6) 完整路径
  body += '<section data-insp-sec="path"><div class="field-h">完整路径</div>' +
    '<div class="pathbox outpath">' + ic('file', 13) + '<span>' + esc(fullPath || '—') + '</span></div>' +
    '<div class="field-row"><span class="sp"></span>' +
      '<button class="btn ghost sm" type="button" data-act="copy" data-path="' + fullPathEsc + '"' + (fullPath ? '' : ' disabled') + '>' + ic('copy', 13) + '复制路径</button></div>' +
  '</section>';
  // 7) 可编辑交付状态
  body += outputStatusSelectHtml(o);
  // 8) 可编辑备注（保存按钮 / 保存反馈沿用工程详情写法）
  var note = String(o.note || '');
  body += '<section data-insp-sec="note"><div class="field-h">备注<span class="hint">最多 500 字，Ctrl+Enter 保存</span></div>' +
    '<textarea class="notebox rout-insp-note" id="output-note-edit" data-path="' + fullPathEsc + '" data-out-key="' + keyEsc + '" data-ledger-id="' + esc(o.ledgerId || '') + '" data-saved="' + esc(note) + '" maxlength="500" spellcheck="false" placeholder="记录这条产出的版本、修改意见或交付说明…">' + esc(note) + '</textarea>' +
    '<div class="note-foot"><span class="note-status" id="output-note-status"></span>' +
      '<button class="btn primary sm note-save" type="button" id="output-note-save" data-act="save-output-note" disabled>保存</button></div>' +
  '</section>';
  return '<aside class="insp out-insp" id="inspector" aria-label="产出检查器" data-insp-kind="' + esc(ctx.kind === 'recent' ? 'recent-output' : 'output') + '">' +
    '<div class="insp-head">' +
      '<div class="insp-eyebrow"><span class="pill use">' + esc(ctx.eyebrow || '产出') + '</span><span class="sp"></span>' +
        '<button class="iconbtn" type="button" data-act="' + esc(ctx.closeAct) + '" aria-label="收起检查器" title="收起检查器">' + ic('close', 14) + '</button></div>' +
      '<div class="insp-title">' + esc(titleName) + '</div>' +
      '<div class="insp-type">' +
        (o.category ? '<span class="pill use' + (o.category === 'FINAL' ? ' final' : '') + '">' + esc(o.category) + '</span>' : '<span class="pill use">' + esc(typeLabel) + '</span>') +
        '<span class="insp-sub">' + esc(useTxt || typeLabel || '') + '</span>' +
        (statusText ? '<span class="insp-sub rout-insp-status">' + esc(statusText) + '</span>' : '') +
        (isSeq ? '<span class="insp-sub">序列 · ' + esc(String(Number(o.frameCount) || 0)) + ' 帧</span>' : '') +
        (missing ? '<span class="insp-sub rout-insp-miss">已不存在</span>' : '') +
      '</div>' +
      (projId ? '<button class="insp-proj" type="button" data-proj="' + esc(projId) + '" data-insp-proj="1" title="进入项目详情">' +
        projectMarkHtml({ id: projId, name: projName, client: proj.client || '' }, 'insp-proj-mark') +
        '<span class="insp-proj-name">' + esc(projName || codeOf(projId)) + '</span>' + ic('chevronRight', 12) + '</button>' : '') +
    '</div>' +
    '<div class="insp-body">' + body + '</div>' +
  '</aside>';
}
function recentOutputInspectorHtml(r){
  return outputInspectorCommonHtml(r, {
    kind: 'recent',
    eyebrow: '最近产出',
    closeAct: 'close-recent-out-insp',
    project: { id: r.projId || '', name: r.projName || '', client: r.projClient || '', path: r.projPath || '' }
  });
}
function recentOutputsViewHtml(pagehead, viewSwitch){
  var o = S.recentOutputs || { rows: [], loading: false, loaded: false, partial: false, scanning: false };
  var allRows = o.rows || [];
  reconcileRecentOutSel();
  var rows = recentOutputsVisible();
  var shownLimit = recentOutShownLimit();
  var shownRows = rows.length > shownLimit ? rows.slice(0, shownLimit) : rows;
  var counts = recentOutCounts();
  var focusProj = currentFocusProject();
  var focusId = focusProj && focusProj.id ? focusProj.id : '';
  var focusOn = !!(S.recentOutFocus && focusId);
  var typeSeg = '<div class="seg" role="group" aria-label="按产出类型筛选">' +
    RECENT_OUT_TYPE_DEFS.map(function(d){
      var on = (S.recentOutType || 'all') === d.key;
      return '<button type="button" data-seg="recentOutType" data-val="' + d.key + '" data-focus-key="recent-out-type-' + d.key + '" aria-pressed="' + on + '">' +
        (d.key === 'all' ? '' : ic(d.icon, 12)) + d.label + '<span class="n">' + (counts[d.key] || 0) + '</span></button>';
    }).join('') +
  '</div>';
  var focusBtn = '<button class="toggle rout-focus-toggle' + (focusOn ? ' is-on' : '') + '" type="button" data-act="recent-out-focus-current" data-focus-key="recent-out-focus-current" aria-pressed="' + (focusOn ? 'true' : 'false') + '"' + (focusId ? '' : ' disabled') +
    ' title="' + esc(focusId ? ('只看当前项目 ' + focusId + (focusProj.name ? ' ' + focusProj.name : '') + ' 的产出；再点切回全部项目') : '未确定当前项目，无法聚焦') + '">' +
    '<span class="sw" role="switch" aria-checked="' + (focusOn ? 'true' : 'false') + '" aria-label="聚焦当前项目"></span>聚焦当前项目' +
    (focusId ? '<span class="rout-focus-proj" title="' + esc(focusId + (focusProj.name ? ' ' + focusProj.name : '')) + '">' + esc(focusId) + '</span>' : '') +
  '</button>';
  var toolbar = '<div class="toolbar recent-outputs-toolbar">' + typeSeg + focusBtn + '<span class="sp"></span>' +
    searchBox('out', S.query.out || '', '搜索产出名、项目或来源') + '</div>';
  var body = '';
  if (o.loading && !allRows.length) {
    body = '<div class="rout-loading">' + ic('refresh', 15) + '<span>正在读取最近产出…</span></div>';
  } else if (!allRows.length) {
    body = recentOutputsEmptyHtml(false);
  } else if (!rows.length) {
    body = recentOutputsEmptyHtml(true);
  } else {
    body = timeGroupsOf(shownRows, function(r){ return r.mtimeMs; }, timeGroupMode()).map(function(g){
      var collapsed = groupCollapsed(g.key);
      return '<section class="grp' + (collapsed ? ' is-collapsed' : '') + '" data-group="' + esc(g.key) + '">' +
        groupHeadHtml(g, g.items.length + ' 条') +
        '<div class="grp-collapse"><div class="grp-collapse-inner"><div class="grp-body rout-list">' +
          g.items.map(recentOutputRowHtml).join('') +
        '</div></div></div></section>';
    }).join('');
    if (rows.length > shownRows.length) {
      body += '<div class="rout-more"><button class="btn sm" type="button" data-act="recent-outs-more" data-focus-key="recent-outs-more">显示更多（剩余 ' + (rows.length - shownRows.length) + ' 条）</button></div>';
    }
    var scanNotes = recentOutputsStatusText();
    var capNote = o.capped ? ' · 仅显示最近 ' + allRows.length + ' 条' : '';
    body += '<div class="stream-end">' + ic('info', 13) + ' 共 ' + rows.length + ' 条最近产出 · 按修改时间倒序' + capNote +
      (scanNotes.length ? ' · ' + esc(scanNotes.join(' · ')) + '…' : '') + '</div>';
  }
  var selRow = null;
  if (S.recentOutSel) {
    for (var si = 0; si < rows.length; si++) if (rows[si].key === S.recentOutSel) { selRow = rows[si]; break; }
    if (!selRow) S.recentOutSel = null;
  }
  if (S.linkPicker && (S.linkPicker.kind !== 'recent' || !selRow || S.linkPicker.key !== selRow.key)) S.linkPicker = null;
  return '<div class="page" data-page="recent" style="--insp-w:' + S.inspW + 'px"><div class="content">' +
    pagehead + viewSwitch + toolbar + '<div class="scroll">' + body + '</div>' +
  '</div>' + (selRow ? '<div class="insp-split" data-act="insp-drag" title="拖动调整检查器宽度，双击恢复默认"></div>' + recentOutputInspectorHtml(selRow) : '') + '</div>' + (S.linkPicker ? renderLinkPickerHtml() : '');
}
var recentOutsWatchSent = null;
/* RC39 P2-2：最近产出视图激活/可见状态同步到主进程；仅激活时主进程才自动重扫并推送 */
function syncRecentOutputsWatch(){
  if (!window.api || typeof window.api.setRecentOutputsActive !== 'function') return;
  // 仅按视图激活（不按 document.hidden：Electron 窗口被其它窗口遮挡时 document.hidden 会变 true，导致路由已到最近产出却不刷新）
  var active = !!(S.state && S.page === 'recent' && S.recentView === 'outputs');
  if (recentOutsWatchSent === active) return;
  recentOutsWatchSent = active;
  try { window.api.setRecentOutputsActive(active); } catch (e) {}
}
async function loadRecentOutputs(force){
  if (!window.api || typeof window.api.getRecentOutputs !== 'function') return;
  syncRecentOutputsWatch();
  var seq = ++S.recentOutsLoadSeq;
  if (!S.recentOutputs.loaded && !S.recentOutputs.loading) {
    S.recentOutputs.loading = true;
    if (S.page === 'recent' && S.recentView === 'outputs') refreshRecentOutputsView();
  }
  var res = null;
  try { res = await window.api.getRecentOutputs({ force: !!force }); } catch (e) { res = null; }
  if (seq !== S.recentOutsLoadSeq) return;
  if (!res || !res.ok) {
    S.recentOutputs.loading = false;
    if (!S.recentOutputs.loaded) {
      S.recentOutputs.loaded = true;
      S.recentOutputs.error = (res && res.error) || '读取最近产出失败';
      if (S.page === 'recent' && S.recentView === 'outputs') refreshRecentOutputsView();
    }
    return;
  }
  applyRecentOutputsPayload(res, false);
}
function applyRecentOutputsPayload(payload, fromPush){
  if (!payload || !payload.ok) return false;
  var cur = S.recentOutputs || {};
  var nextRows = Array.isArray(payload.rows) ? payload.rows : [];
  // 推送与非推送（invoke 返回）响应统一做新旧单调校验，避免在途的旧快照覆盖已应用的较新推送；根目录切换除外
  var nextRoot = String(payload.root || '');
  var curRoot = String(cur.root || '');
  var rootChanged = !!(nextRoot && curRoot && nextRoot !== curRoot);
  if (cur.loaded && !rootChanged) {
    if (Number(payload.generatedAt) && cur.generatedAt && Number(payload.generatedAt) < Number(cur.generatedAt)) return false;
    if (Number(payload.seq) && cur.seq && Number(payload.seq) < Number(cur.seq)) return false;
  }
  S.recentOutputs = {
    rows: nextRows,
    loading: false,
    loaded: true,
    partial: !!payload.partial,
    scanning: !!payload.scanning,
    generatedAt: Number(payload.generatedAt) || 0,
    seq: Number(payload.seq) || 0,
    root: String(payload.root || ''),
    error: String(payload.error || ''),
    total: Number(payload.total) || nextRows.length,
    capped: !!payload.capped,
    projectCapped: !!payload.projectCapped,
    globalCapped: !!payload.globalCapped,
    perProjectLimit: Number(payload.perProjectLimit) || 0,
    globalLimit: Number(payload.globalLimit) || 0
  };
  if (S.page === 'recent' && S.recentView === 'outputs') refreshRecentOutputsView();
  return true;
}
function refreshRecentOutputsView(){
  if (!(S.page === 'recent' && S.recentView === 'outputs')) return;
  var ae = document.activeElement;
  if (ae && main.contains(ae) && ae.dataset) {
    if (ae.dataset.q === 'out') S.focusQ = 'out';
    else if (ae.dataset.focusKey) S.focusKey = ae.dataset.focusKey;
  }
  renderPreservingDrafts();
}
async function openRecentOutputAction(actEl, isFolder){
  var rowEl = actEl && actEl.closest ? actEl.closest('.recent-out-row') : null;
  var r = rowEl ? recentOutputRowByKey(rowEl.dataset.outKey || '') : null;
  if (!r && actEl && actEl.dataset) {
    var outKey = actEl.dataset.outKey || S.recentOutSel || '';
    if (outKey) r = recentOutputRowByKey(outKey);
  }
  if (!r) { toast('找不到该产出行', true); return; }
  if (r.missing || r.exists === false) { toast('产出文件已不存在', true); return; }
  var payload = {
    projectPath: r.projPath || '', fullPath: r.fullPath || '', relPath: r.relPath || '',
    kind: r.kind || 'file', first: r.first || '', prefix: r.prefix || ''
  };
  var res = null;
  try {
    res = isFolder
      ? await window.api.openRecentOutputFolder(payload)
      : await window.api.openRecentOutput(payload);
  } catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
  if (!res || !res.ok) toast((isFolder ? '打开文件夹失败：' : '打开文件失败：') + ((res && res.error) || '未知错误'), true);
}

function recentView(){
  reconcileRecentSel();
  var rows = visibleRecent();
  var body = '';
  if (!rows.length) {
    if (S.recentMark && S.recentMark !== 'all') {
      var baseRows = recentBaseRows();
      var markName = recentMarkName(S.recentMark);
      var markLabel = MARK_LABEL[S.recentMark];
      body = emptyState('没有已标记的' + markName,
        baseRows.length
          ? '当前筛选下有 ' + baseRows.length + ' 个工程，但还没有标记为「' + markLabel + '」的。切回「全部」查看，或在检查器里把重要工程标记为「' + markLabel + '」。'
          : '当前类型 / 搜索条件下没有工程。清除筛选后，再到检查器里把重要工程标记为「' + markLabel + '」。',
        'search',
        baseRows.length
          ? '<button class="btn sm" type="button" data-act="recent-mark-all" data-focus-key="recent-empty-mark-all">' + ic('check', 13) + '查看全部工程</button>'
          : '<button class="btn sm" type="button" data-act="recent-filters-clear" data-focus-key="recent-empty-filters-clear">' + ic('refresh', 13) + '清除筛选</button>');
    } else {
      body = emptyState('没有匹配的工程',
        (S.query.recent || S.kind !== 'all' || S.onlyActive)
          ? '当前筛选条件下没有工程文件。清空搜索，或切回「全部」。'
          : '项目根目录下还没有扫描到工程文件。',
        'search');
    }
  } else {
    // RC23：删除四列表头，列表靠行内图标（标记 / 文件 / 项目 / 软件 / 时间）自解释。
    body = timeGroupsOf(rows, function(r){ return r.mtime; }, timeGroupMode()).map(function(g){
        var collapsed = groupCollapsed(g.key);
        return '<section class="grp' + (collapsed ? ' is-collapsed' : '') + '" data-group="' + esc(g.key) + '">' +
          groupHeadHtml(g, g.items.length + ' 条') +
          '<div class="grp-collapse"><div class="grp-collapse-inner"><div class="grp-body">' +
            g.items.map(recentRowHtml).join('') + '</div></div></div></section>';
      }).join('') +
      '<div class="stream-end">' + ic('info', 13) + ' 单击选中 · 双击打开 · ↑↓ 切换 · 回车打开 · Esc 收起</div>';
  }

  var curProj = activeProject();
  var curChip = curProj
    ? '<button class="ph-cur" type="button" data-proj="' + esc(curProj.id) + '" title="进入当前项目详情">当前项目 <b>' + esc(codeOf(curProj)) + '</b><span>' + esc(curProj.name) + '</span>' + ic('chevronRight', 12) + '</button>'
    : '<span class="ph-cur is-off">未激活项目</span>';

  var pagehead = '<div class="pagehead">' +
    '<div class="ph-txt"><div class="ph-title-row"><h1 class="ph-title">最近动态</h1>' + curChip + '</div></div>' +
    '<div class="ph-acts"><button class="btn ghost sm" type="button" data-act="rescan">' + ic('refresh', 14) + '重新扫描</button>' +
      pageGroupControl() + '</div>' +
  '</div>';

  var viewSwitch = '<div class="viewswitch-row"><div class="seg viewswitch" role="group" aria-label="最近改动与最近产出">' +
    '<button type="button" data-seg="recentView" data-val="changes" data-focus-key="recent-view-changes" aria-pressed="' + (S.recentView !== 'outputs') + '" title="最近改动的工程">' + ic('clock', 13) + '最近改动</button>' +
    '<button type="button" data-seg="recentView" data-val="outputs" data-focus-key="recent-view-outputs" aria-pressed="' + (S.recentView === 'outputs') + '" title="跨项目最近产出（视频 / 图片 / 音频等）">' + ic('film', 13) + '最近产出</button>' +
  '</div></div>';
  if (S.recentView === 'outputs') return recentOutputsViewHtml(pagehead, viewSwitch);

  // RC23：搜索框移到「分组 / 相对 / 按周 / 按月」下一行的右端；左侧保留类型筛选与「只看当前项目」。
  // 筛选栏布局：标记筛选与类型筛选分开 —— 左侧只留类型按钮与「只看当前项目」，右侧把「标记」筛选和搜索框收成一组（窄窗整组换行并右对齐）。
  var toolbar = '<div class="toolbar recent-toolbar">' +
    '<div class="seg" role="group" aria-label="按软件筛选">' +
      [['all','全部'],['AE','AE'],['C4D','C4D'],['BL','BL'],['PR','PR']].map(function(o){
        return '<button type="button" data-seg="kind" data-val="' + o[0] + '" data-focus-key="recent-kind-' + o[0] + '" aria-pressed="' + (S.kind === o[0]) + '">' + o[1] + '</button>';
      }).join('') +
    '</div>' +
    '<button class="toggle" type="button" data-act="only-active" data-focus-key="recent-only-active">' +
      '<span class="sw" role="switch" aria-checked="' + (S.onlyActive ? 'true' : 'false') + '" aria-label="只看当前项目"></span>只看当前项目</button>' +
    '<div class="recent-tb-right">' +
      recentMarkControlHtml() +
      searchBox('recent', S.query.recent, '搜索工程名、路径或备注') +
    '</div>' +
  '</div>';

  var it = S.selected ? itemOf(S.selected) : null;
  // RC30 兜底：选中项必须仍在当前可见结果内，否则不渲染检查器（并清除选中）。
  if (S.selected) {
    var selVisible = false;
    for (var svi = 0; svi < rows.length; svi++) if (rows[svi].key === S.selected) { selVisible = true; break; }
    if (!it || !selVisible) { S.selected = null; it = null; }
  }
  // RC20：检查器恢复为与内容并列的整高右侧面板（RC18 结构），内容区打开时变窄。
  return '<div class="page" data-page="recent" style="--insp-w:' + S.inspW + 'px"><div class="content">' +
    pagehead + viewSwitch + toolbar + '<div class="scroll">' + body + '</div>' +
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
/* =====================================================================
   RC36：工程检查器「相关产出」
   - 数据：当前项目详情直接用 S.detail.outputs；最近改动等跨项目场景按项目懒加载
     window.api.getProjectDetail(projPath)（不改 main.js 台账，不读 .project_ledger.ndjson）；
   - 缓存（RC36 F2/F3）：按项目路径 + 数据版本（S.projOutsVer）稳定缓存——同一版本内切换同项目
     的不同选中项不会重复读取项目详情；外部备注 / 台账变化（applyExternalNotesRefresh）时失效并重读；
   - 失败（RC36 F5 / P2-1）：无旧数据时显示失败状态 + 「重试」，与真实空态区分，失败持续时再点重试仍回到可重试错误态；
     有旧数据时保留旧列表并显示过期提示（.ro-stale），过期态重试期间 / 再次失败后旧结果与提示保持，成功才清除；
   - 口径：仅列已确认关联（o.source 仅由台账 confirmed 自动关联 / 手动关联写入），
     同路径重复记录合并为一条，按 mtime 倒序；状态仅在已标记时显示；
   - 点击：切到该项目详情「产出」页签并选中该产出（复用 S.outSel / outputInspectorHtml 现有逻辑）。
   ===================================================================== */
function normPathKey(p){ return String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase(); }
function normRelKey(rel){ return String(rel || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase(); }
/* 最近一次实际渲染进 DOM 的「相关产出」视图（key = 工程所属项目，sig = 视图签名）。
   读取完成后与它比对：只有界面确实会变化才重绘（重绘保留备注草稿），避免无意义重绘打断输入。 */
var projOutsShown = { key: '', sig: '' };
/* 相关产出视图签名：状态 + 错误 / 过期错误文案 + 行（key / 名称 / 状态），覆盖区块内全部可见差异。 */
function relOutsDisplaySig(rel){
  if (!rel) return 'none';
  return [
    rel.state || '',
    rel.error || '',
    rel.staleError || '',
    (rel.rows || []).map(function(r){
      return [r.key || r.relPath || r.fullPath || '', r.name || '', r.status || ''].join('\u0001');
    }).join('\u0002')
  ].join('\u0003');
}
function rememberProjectOutputs(projPath, outputs){
  var key = normPathKey(projPath);
  if (!key) return;
  S.projOutsCache[key] = { loading: false, loaded: true, outputs: outputs || [], error: '', ver: S.projOutsVer, dirty: false };
}
/* RC36 F2：外部备注 / 台账变化后失效「相关产出」缓存。
   - 传项目路径：只把该项目标为过期（其他项目缓存保持有效）；若该项目正在读取，记 dirty，
     读完当前请求后自动再读一次（P3① 竞态）；
   - 不传：整体提升数据版本（全局失效），所有项目下次显示时按需重读。
   过期条目保留已读 outputs（后台重读期间不闪空态、不丢过期提示），下一次渲染由 ensureProjectOutputs 重读。 */
function invalidateProjOutsCache(projPath){
  if (projPath) {
    var key = normPathKey(projPath);
    var c = key && S.projOutsCache[key];
    if (!c) return;
    if (c.loading) {
      if (!c.dirty) S.projOutsCache[key] = Object.assign({}, c, { dirty: true });
      return;
    }
    if (c.ver !== 0 || c.dirty) S.projOutsCache[key] = Object.assign({}, c, { ver: 0, dirty: false });
    return;
  }
  S.projOutsVer = (S.projOutsVer || 1) + 1;
}
function currentInspectorEngItem(){
  if (S.obOpen) return null;
  if (S.page === 'recent' && S.selected) return itemOf(S.selected);
  if (S.page === 'detail' && S.detailView === 'eng' && S.detailSel) return inspectorItemForDetail();
  return null;
}
function inspectorEngProjKey(){
  var it = currentInspectorEngItem();
  return it ? normPathKey(it.projPath) : '';
}
/* 仅回归钩子：给相关产出的项目详情读取加人工延迟 / 注入失败，便于稳定验证「读取中再次失效」竞态（P3①）
   与「已有旧结果时刷新失败」过期态（P3⑤）；只影响相关产出的跨项目读取，不改主进程与磁盘。 */
function fetchProjectDetailForOuts(projPath){
  var fk = normPathKey(projPath);
  if (S.projOutsDebugFail && S.projOutsDebugFail[fk]) {
    return Promise.resolve({ ok: false, error: S.projOutsDebugFail[fk] });
  }
  var delay = Number(S.projOutsDebugDelay) || 0;
  if (delay > 0) {
    return new Promise(function(resolve, reject){
      setTimeout(function(){
        try { Promise.resolve(window.api.getProjectDetail(projPath)).then(resolve, reject); }
        catch (e) { reject(e); }
      }, delay);
    });
  }
  return window.api.getProjectDetail(projPath);
}
/* 输入法组字期间推迟后台重绘。 */
var imeComposingEl = null;
var imeDeferred = {};
function deferWhileComposing(name, fn){
  if (!imeComposingEl) return false;
  if (!imeComposingEl.isConnected) { imeComposingEl = null; return false; }
  imeDeferred[name] = fn;
  return true;
}
function flushImeDeferred(){
  imeComposingEl = null;
  var list = Object.keys(imeDeferred).map(function(k){ return imeDeferred[k]; });
  imeDeferred = {};
  if (!list.length) return;
  setTimeout(function(){ list.forEach(function(fn){ fn(); }); }, 30);
}
document.addEventListener('compositionstart', function(e){ imeComposingEl = e.target; }, true);
document.addEventListener('compositionend', function(){ flushImeDeferred(); }, true);
document.addEventListener('focusout', function(e){ if (imeComposingEl && e.target === imeComposingEl) flushImeDeferred(); }, true);

/* 离开详情页时把产出留作缓存。 */
var shownDetail = null;
var shownDetailStale = false;
function liveDetailFor(key){
  return (S.page === 'detail' && S.detail && normPathKey(S.detail.path) === key) ? S.detail : null;
}
function trackDetailLeave(){
  var now = (S.page === 'detail' && S.detail) ? S.detail : null;
  if (shownDetail && (!now || normPathKey(now.path) !== normPathKey(shownDetail.path))) {
    if (Array.isArray(shownDetail.outputs)) {
      rememberProjectOutputs(shownDetail.path, shownDetail.outputs);
      if (shownDetailStale) invalidateProjOutsCache(shownDetail.path);
    }
    shownDetailStale = false;
  }
  shownDetail = now;
}

/* 持久草稿：输入停止 500ms 后写入。 */
var draftStore = {};
var draftPending = {};
var draftTimer = null;
var draftInflight = {};
function draftKey(projPath, rel, field){ return normPathKey(projPath) + '|' + normRelKey(rel) + '|' + field; }
function editorDraftKey(el){
  if (!el) return '';
  if (el.dataset.draftKey) return el.dataset.draftKey;
  var k = '';
  if (el.id === 'note-edit') {
    var it = itemOf(el.dataset.key);
    if (it && it.projPath) k = draftKey(it.projPath, it.relPath, 'note');
  } else if (el.id === 'output-note-edit') {
    var c = outputEditCtx();
    if (c && c.projectPath) {
      var pk = normPathKey(c.projectPath), fk = normPathKey(c.fullPath);
      var rel = fk.indexOf(pk + '\\') === 0 ? fk.slice(pk.length + 1) : (c.relPath || c.ledgerId || c.fullPath || c.key);
      k = draftKey(c.projectPath, rel, 'output');
    }
  }
  if (k) el.dataset.draftKey = k;
  return k;
}
function draftCall(fn, arg){
  if (!window.api || typeof window.api[fn] !== 'function') return;
  try { Promise.resolve(window.api[fn](arg)).catch(function(){}); } catch (e) {}
}
function flushDrafts(){
  clearTimeout(draftTimer);
  draftTimer = null;
  var keys = Object.keys(draftPending);
  draftPending = {};
  keys.forEach(function(k){
    var d = draftStore[k];
    if (d) draftCall('setDraft', { key: k, text: d.text, base: d.base });
  });
}
function dropDraft(k){
  if (!k || !draftStore[k]) return;
  delete draftStore[k];
  delete draftPending[k];
  draftCall('deleteDraft', k);
}
function recordDraft(el){
  var k = editorDraftKey(el);
  if (!k) return;
  var base = el.dataset.saved != null ? el.dataset.saved : '';
  if (el.value === base) { dropDraft(k); return; }
  draftStore[k] = { text: el.value, base: base, at: Date.now() };
  draftPending[k] = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(flushDrafts, 500);
}
function beginDraftSave(el, value){
  var k = editorDraftKey(el);
  if (!k) return k;
  var d = draftStore[k];
  if (!d || d.text !== value) recordDraft(el);
  flushDrafts();
  draftInflight[k] = value;
  return k;
}
/* 保存结束：成功则删除；保存期间又输入的内容继续保留，基线改为刚保存的值。 */
function settleDraft(k, value, ok){
  if (!k) return;
  if (draftInflight[k] === value) delete draftInflight[k];
  var d = draftStore[k];
  if (!ok || !d) return;
  if (d.text === value) { dropDraft(k); return; }
  d.base = value;
  draftPending[k] = true;
  flushDrafts();
}
function restoreStoredDrafts(){
  ['note-edit', 'output-note-edit'].forEach(function(id){
    var el = document.getElementById(id);
    if (!el) return;
    var k = editorDraftKey(el);
    var d = k && draftStore[k];
    if (!d || draftInflight[k] === d.text) return;
    var saved = el.dataset.saved != null ? el.dataset.saved : '';
    if (el.value !== saved) return;
    if (d.text === saved) { dropDraft(k); return; }
    el.value = d.text;
    el.dataset.saved = d.base;
    var msg = d.base !== saved ? '别处已更新，保存时会确认' : '已恢复未保存的草稿';
    if (id === 'note-edit') { updateNoteSaveState(); setNoteStatus(msg); }
    else { updateOutputNoteSaveState(); setOutputNoteStatus(msg); }
  });
}
async function loadStoredDrafts(){
  if (!window.api || typeof window.api.listDrafts !== 'function') return;
  try {
    var r = await window.api.listDrafts();
    var all = (r && r.drafts) || {};
    Object.keys(all).forEach(function(k){ if (!draftStore[k]) draftStore[k] = all[k]; });
  } catch (e) {}
}
function moveStoredDrafts(projPath, oldRel, newRel){
  var from = draftKey(projPath, oldRel, 'note'), to = draftKey(projPath, newRel, 'note');
  if (!draftStore[from]) return;
  draftStore[to] = draftStore[from];
  delete draftStore[from];
  delete draftPending[from];
}
window.addEventListener('beforeunload', flushDrafts);
function ensureProjectOutputs(projPath, opts){
  var key = normPathKey(projPath);
  if (!key || !projPath) return;
  if (liveDetailFor(key) && Array.isArray(S.detail.outputs)) {
    rememberProjectOutputs(projPath, S.detail.outputs);
    return;
  }
  var c = S.projOutsCache[key];
  var retry = !!(opts && opts.retry);
  if (c && c.loading) return; // 进行中的条目由完成回调按 dirty 处理重读（P3①）
  // RC36 F3：同项目路径 + 同一数据版本已读过（成功或失败待重试）→ 稳定命中，不再重扫项目详情
  if (!retry && c && c.ver === S.projOutsVer && (c.loaded || c.error)) return;
  var reqVer = S.projOutsVer || 1;
  S.projOutsFetches = (S.projOutsFetches || 0) + 1;
  // RC36 F5（修订）：已有旧结果时重读期间保留旧列表与过期提示（error 不清空），失败后仍显示过期提示 + 重试；
  // 无旧结果时清空错误进入「正在读取…」，失败后回到可重试的错误态（不会卡在 loading）。
  var prevLoaded = !!(c && c.loaded);
  S.projOutsCache[key] = {
    loading: true,
    loaded: prevLoaded,
    outputs: (c && c.outputs) || [],
    error: prevLoaded ? ((c && c.error) || '') : '',
    ver: c ? (c.ver || 0) : 0,
    dirty: false
  };
  var p = null;
  try { p = fetchProjectDetailForOuts(projPath); } catch (e) { p = null; }
  Promise.resolve(p).then(function(res){
    var ok = !!(res && res.ok && res.detail);
    var errText = ok ? '' : ((res && res.error) || '读取失败');
    finishProjectOutputsLoad(key, projPath, reqVer, ok, errText, ok ? (res.detail.outputs || []) : null);
  }).catch(function(e){
    finishProjectOutputsLoad(key, projPath, reqVer, false, String((e && e.message) || e || '读取失败'), null);
  });
}
function finishProjectOutputsLoad(key, projPath, reqVer, ok, errText, outputs){
  var prev = S.projOutsCache[key] || {};
  // RC36 P3①：读取期间收到失效（定向 dirty，或全局版本已递增）→ 保存本次结果后立刻再读一次
  var dirty = !!prev.dirty || reqVer !== (S.projOutsVer || 1);
  var entry = {
    loading: false,
    loaded: ok || !!prev.loaded,
    outputs: ok ? outputs : (prev.outputs || []),
    error: ok ? '' : (errText || '读取失败'),
    ver: dirty ? 0 : reqVer,
    dirty: false
  };
  S.projOutsCache[key] = entry;
  if (dirty) {
    ensureProjectOutputs(projPath, { retry: true });
    return;
  }
  if (inspectorEngProjKey() !== key) return;
  var inspItem = currentInspectorEngItem();
  if (!inspItem) return;
  var shownSig = projOutsShown.key === key ? projOutsShown.sig : '';
  var nextSig = relOutsDisplaySig(relatedOutputsFor(inspItem, entry));
  if (nextSig !== shownSig) renderPreservingDrafts();
}
/* 只重绘并恢复备注草稿（用于相关产出后台读取完成）；期间旧输入框的 focusout 不算用户失焦。 */
function renderPreservingDrafts(){
  if (deferWhileComposing('render', renderPreservingDrafts)) return;
  var draftNote = captureDraftEditor('note-edit');
  var draftOut = captureDraftEditor('output-note-edit');
  suppressNoteFocusSave = true;
  try {
    render();
    if (draftNote) restoreDraftEditor(draftNote);
    if (draftOut) restoreDraftEditor(draftOut);
  } finally {
    setTimeout(function(){ suppressNoteFocusSave = false; }, 0);
  }
}
function maybeEnsureProjectOutputs(){
  var it = currentInspectorEngItem();
  if (!it || !it.projPath) return;
  ensureProjectOutputs(it.projPath);
}
function retryRelatedOutputs(){
  var it = currentInspectorEngItem();
  if (!it || !it.projPath) return;
  ensureProjectOutputs(it.projPath, { retry: true });
  render();
}
function outStatusBadgeLabel(o){
  var s = (o && o.status) || '';
  if (!s) return '';
  for (var i = 0; i < OUT_STATUS_CHOICES.length; i++) if (OUT_STATUS_CHOICES[i].key === s) return OUT_STATUS_CHOICES[i].label;
  return '';
}
function outTypeInfo(o){
  if (o && o.kind === 'sequence') return { key: 'sequence', label: '序列帧', ic: 'film' };
  var ext = String((o && o.ext) || '').toLowerCase();
  if (['mp4', 'mov', 'mxf', 'avi', 'mkv', 'webm', 'flv', 'mpg', 'mpeg', 'wmv', 'm4v'].indexOf(ext) >= 0) return { key: 'video', label: '视频', ic: 'film' };
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'tga', 'exr', 'psd', 'heic', 'hdr'].indexOf(ext) >= 0) return { key: 'image', label: '图片', ic: 'image' };
  if (['wav', 'mp3', 'aac', 'aif', 'aiff', 'flac', 'm4a', 'ogg'].indexOf(ext) >= 0) return { key: 'audio', label: '音频', ic: 'audio' };
  if (['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'ppt', 'pptx', 'md', 'csv'].indexOf(ext) >= 0) return { key: 'doc', label: '文档', ic: 'file' };
  return { key: 'file', label: ext ? ext.toUpperCase() + ' 文件' : '文件', ic: 'file' };
}
function relatedOutputsFor(it, cacheOverride){
  var key = normPathKey(it && it.projPath);
  var outputs = null;
  var staleError = '';
  if (!key) return { state: 'ready', rows: [], staleError: '' };
  if (liveDetailFor(key) && Array.isArray(S.detail.outputs)) {
    outputs = S.detail.outputs;
  } else {
    var c = cacheOverride || S.projOutsCache[key];
    if (!c || (c.loading && !c.loaded)) return { state: 'loading', rows: [], staleError: '' };
    // RC36 F5：读取失败且没有可显示的旧数据 → 失败状态（可重试），与真实空态「暂无相关产出」区分
    if (!c.loaded && c.error) return { state: 'error', error: c.error, rows: [], staleError: '' };
    if (c.loaded && c.error) staleError = c.error; // 刷新失败：保留上次结果，同时提示并允许重试
    outputs = c.outputs || [];
  }
  var relWant = normRelKey(it.relPath);
  var seen = {};
  var rows = [];
  (outputs || []).forEach(function(o){
    if (!o) return;
    var src = o.source;
    if (!src || !src.relPath) return; // 仅列已确认关联（台账自动关联 + 手动关联）
    if (o.ledgerState && o.ledgerState !== 'confirmed') return;
    if (normRelKey(src.relPath) !== relWant) return;
    var pathKey = normPathKey(o.relPath || o.fullPath || o.key || '');
    if (pathKey && seen[pathKey]) return; // 同路径重复记录合并为一条，与产出列表口径一致
    if (pathKey) seen[pathKey] = true;
    rows.push(o);
  });
  rows.sort(function(a, b){
    var dm = (Number(b.mtime) || 0) - (Number(a.mtime) || 0);
    if (dm) return dm;
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
  });
  return { state: 'ready', rows: rows, staleError: staleError };
}
function relatedOutputsSectionHtml(it){
  var rel = relatedOutputsFor(it);
  projOutsShown = { key: normPathKey(it.projPath), sig: relOutsDisplaySig(rel) };
  var inner = '';
  if (rel.state === 'loading') {
    inner = '<div class="ro-loading">正在读取相关产出…</div>';
  } else if (rel.state === 'error') {
    inner = '<div class="ro-error" data-ro-error="1">' +
      '<div class="ro-err-msg">' + ic('alert', 14) + '<span>读取相关产出失败：' + esc(rel.error || '未知错误') + '</span></div>' +
      '<button class="btn ghost sm ro-retry" type="button" data-act="retry-related-outs" title="重新读取该项目的产出">' + ic('refresh', 13) + '重试</button>' +
    '</div>';
  } else if (!rel.rows.length) {
    inner = '<div class="ro-empty">暂无相关产出</div>' +
      '<div class="ro-hint">到「产出」页把产出关联到这个工程后会出现在这里</div>';
  } else {
    var stale = rel.staleError
      ? '<div class="ro-stale" data-ro-stale="1">' +
        '<span class="ro-stale-msg">' + ic('alert', 13) + '刷新失败：' + esc(rel.staleError) + '（显示上次结果）</span>' +
        '<button class="btn ghost sm ro-retry" type="button" data-act="retry-related-outs" title="重新读取该项目的产出">' + ic('refresh', 13) + '重试</button>' +
      '</div>'
      : '';
    inner = stale + '<div class="ro-list">' + rel.rows.map(function(o){
      var t = outTypeInfo(o);
      var st = outStatusBadgeLabel(o);
      return '<button class="ro-row" type="button" data-act="open-related-out" data-rproj="' + esc(it.projId) + '" data-key="' + esc(o.key) + '" title="切到所属项目「产出」页并选中「' + esc(o.name || '') + '」">' +
        '<span class="ro-ic ro-ic-' + esc(t.key) + '" title="' + esc(t.label) + '" role="img" aria-label="' + esc(t.label) + '">' + ic(t.ic, 14) + '</span>' +
        '<span class="ro-name">' + esc(o.name || '') + '</span>' +
        (st ? '<span class="ro-status st-' + esc(o.status) + '">' + esc(st) + '</span>' : '') +
        '<span class="ro-go">' + ic('chevronRight', 12) + '</span>' +
      '</button>';
    }).join('') + '</div>';
  }
  var hint = rel.state === 'error' ? '读取失败'
    : (rel.state === 'ready' && rel.rows.length ? rel.rows.length + ' 条 · 按修改时间' : '已确认关联');
  return '<section class="insp-outs" data-insp-outs="1">' +
    '<div class="field-h">相关产出<span class="hint">' + esc(hint) + '</span></div>' +
    inner +
  '</section>';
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
      ['main','key','test'].map(function(m){ return markBtnHtml(m, it.mark === m); }).join('') +
    '</div></section>';

  body += '<section><div class="field-h">备注<span class="hint">失焦或 Ctrl+Enter 保存</span></div>' +
    '<textarea class="notebox" id="note-edit" data-key="' + esc(it.key) + '" data-saved="' + esc(it.note) + '" spellcheck="false" maxlength="2000" placeholder="记录这个工程的用途、进度或注意事项…">' + esc(it.note) + '</textarea>' +
    '<div class="note-foot"><span class="note-status" id="note-status"></span>' +
      '<button class="btn primary sm note-save" type="button" id="note-save" data-act="save-note" disabled>保存</button></div>' +
  '</section>';

  body += '<section><div class="field-h">工程改名<span class="hint">按命名规则</span><span class="sp"></span>' +
    '<button class="btn ghost sm" type="button" data-act="' + (renaming ? 'rename-cancel' : 'rename-open') + '">' + ic('file', 13) + (renaming ? '取消' : '重命名') + '</button></div>' +
    (renaming ? renamePanelHtml(it) : '<div class="rename-prev">' + ic('chevronRight', 12) + '<span>' + esc(nextName(it.name)) + '</span></div>') +
  '</section>';

  body += '<section><div class="field-h">完整路径</div>' +
    '<div class="pathbox">' + ic('file', 13) + '<span>' + esc(it.fullPath) + '</span></div>' +
    '<div class="field-row"><span title="' + esc(titleTime(it.mtime, it.modified)) + '">最后修改 ' + esc(displayTime(it.time, it.modified, it.mtime)) + ' · ' + esc(it.sizeLabel || '') + '</span><span class="sp"></span>' +
      '<button class="btn ghost sm" type="button" data-act="copy" data-path="' + esc(it.fullPath) + '">' + ic('copy', 13) + '复制</button></div>' +
  '</section>';

  body += '<section><dl class="kv">' +
    '<dt>所在目录</dt><dd>' + esc(it.dir || '') + '</dd>' +
    '<dt>工程类型</dt><dd>' + esc(KINDS[it.kind] || it.kind || '') + '</dd>' +
    '<dt>所属项目</dt><dd><button type="button" data-proj="' + esc(it.projId) + '">' + esc(it.projName) + '</button></dd>' +
  '</dl></section>';

  // RC36：「相关产出」区块（完整路径 / 所属项目之后）：已确认关联的产出，点击切到所属项目详情「产出」页并选中
  body += relatedOutputsSectionHtml(it);

  return '<aside class="insp" id="inspector" aria-label="工程检查器">' +
    '<div class="insp-head">' +
      '<div class="insp-eyebrow">' + kindIconHtml(it.kind, 16) + '<span>工程</span><span class="sp"></span>' +
        '<button class="iconbtn" type="button" data-act="close-insp" aria-label="收起检查器" title="收起检查器">' + ic('close', 14) + '</button></div>' +
      '<div class="insp-title">' + esc(it.name) + '</div>' +
      '<button class="insp-proj" type="button" data-proj="' + esc(it.projId) + '" data-insp-proj="1" title="进入项目详情">' +
        projectMarkHtml({ id: it.projId, name: it.projName, client: it.projClient }, 'insp-proj-mark') + '<span class="insp-proj-name">' + esc(it.projName) + '</span>' + ic('chevronRight', 12) + '</button>' +
    '</div>' +
    '<div class="insp-body">' + body + '</div>' +
  '</aside>';
}
function outStatusLabel(k){
  for (var i = 0; i < OUT_STATUS_CHOICES.length; i++) if (OUT_STATUS_CHOICES[i].key === k) return OUT_STATUS_CHOICES[i].label;
  return '未标记';
}
function outUseText(o){
  if (o && o.kind === 'sequence' && (o.action === 'cg_render' || o.action === 'blender_render')) {
    return o.actionLabel || (o.action === 'blender_render' ? 'Blender 渲染' : 'CG 渲染');
  }
  return (o && o.use) || '';
}
/* 产出列表第二行：已关联显示「来源：可读名 · 版本」+ 手动徽标；未关联给弱提示。 */
function outSourceLineHtml(o){
  if (o && o.source) {
    var src = o.source;
    var txt = '来源：' + (src.displayName || '') + (src.version ? ' · ' + src.version : '');
    return '<div class="osrc' + (src.exists === false ? ' is-missing' : '') + '" title="' + esc(src.relPath || '') + '">' +
      '<span class="osrc-txt">' + esc(txt) + '</span>' +
      ((src.linkedBy === 'manual' || o.linkedBy === 'manual') ? '<span class="obadge">手动</span>' : '') +
    '</div>';
  }
  return '<div class="osrc is-unlinked">未关联 · 选择来源工程</div>';
}
/* 产出检查器「来源工程」区块（RC44：统一为工程页 .insp-outs/.ro-row 列表行设计；详情与最近产出一致）。 */
function outSourceSectionHtml(o){
  var src = o && o.source;
  var head = '<div class="field-h">来源工程<span class="hint">哪一版做的</span></div>';
  if (src) {
    var hostAct = [];
    if (src.hostLabel || src.host) hostAct.push(src.hostLabel || src.host);
    if (src.actionLabel || src.action) hostAct.push(src.actionLabel || src.action);
    var isManual = src.linkedBy === 'manual' || o.linkedBy === 'manual';
    var canOpen = !!(src.exists && src.fullPath);
    var sk = String(src.kind || '').toUpperCase();
    var srcIcon = (sk === 'AE' || sk === 'C4D' || sk === 'BL' || sk === 'PR') ? kindIconHtml(sk, 14) : '';
    if (!srcIcon) srcIcon = ic('file', 14);
    return '<section class="insp-outs osrc-sec" data-insp-sec="source">' + head +
      '<div class="ro-list"><div class="ro-row osrc-row' + (canOpen ? '' : ' is-missing') + '" title="' + esc(src.relPath || '') + '">' +
        '<span class="ro-ic ro-src-ic" aria-hidden="true">' + srcIcon + '</span>' +
        '<span class="ro-main">' +
          '<span class="ro-name-line"><span class="ro-name osrc-name">' + esc(src.displayName || '—') + '</span>' +
            (src.version ? '<span class="osrc-ver">' + esc(src.version) + '</span>' : '') +
            '<span class="obadge osrc-mode' + (isManual ? ' manual' : '') + '">' + esc(isManual ? '手动关联' : '自动关联') + '</span></span>' +
          '<span class="ro-sub osrc-host">' + esc(hostAct.length ? hostAct.join(' · ') : (src.kindLabel || src.kind || '')) + '</span>' +
          '<span class="ro-sub osrc-path" title="' + esc(src.relPath || '') + '">' + esc(src.relPath || '') + '</span>' +
        '</span>' +
        '<span class="osrc-acts">' +
          '<button class="btn sm" type="button" data-act="open-source" data-path="' + esc(canOpen ? src.fullPath : '') + '"' + (canOpen ? '' : ' disabled') + '>' + ic('external', 13) + '打开工程</button>' +
          '<button class="btn ghost sm" type="button" data-act="link-open" data-focus-key="output-link-btn">更换来源…</button>' +
        '</span>' +
      '</div>' +
      (canOpen ? '' : '<div class="osrc-miss">来源工程文件已不在</div>') +
      '</div></section>';
  }
  return '<section class="insp-outs osrc-sec" data-insp-sec="source">' + head +
    '<div class="osrc-empty">' +
      '<div class="osrc-empty-txt">尚未关联来源工程，无法回答“哪一版做的”</div>' +
      '<button class="btn primary sm" type="button" data-act="link-open" data-focus-key="output-link-btn">关联到工程 / 版本…</button>' +
    '</div></section>';
}
function outputStatusSelectHtml(o){
  var cur = (o && o.status) || '';
  return '<section data-insp-sec="status"><div class="field-h">交付状态<span class="hint">手动标记，与目录分类独立</span></div>' +
    '<select class="input osrc-status" id="output-status-select" data-focus-key="output-status-select" aria-label="交付状态">' +
      OUT_STATUS_CHOICES.map(function(c){
        return '<option value="' + esc(c.key) + '"' + (cur === c.key ? ' selected' : '') + '>' + esc(c.label) + '</option>';
      }).join('') +
    '</select></section>';
}
function outputFolderAttrs(o, p){
  var projPath = (p && p.path) || (S.detail && S.detail.path) || '';
  return ' data-out-folder="1" data-project-path="' + esc(projPath) + '"' +
    ' data-path="' + esc((o && o.fullPath) || '') + '" data-rel-path="' + esc((o && o.relPath) || '') + '"' +
    ' data-kind="' + esc((o && o.kind) || 'file') + '" data-first="' + esc((o && o.first) || '') + '"' +
    ' data-prefix="' + esc((o && o.prefix) || '') + '"';
}
function outputInspectorHtml(o, p){
  var proj = p || (S.detail ? { id:S.detail.id, name:S.detail.name, client:S.detail.client, path:S.detail.path } : {});
  return outputInspectorCommonHtml(o, {
    kind: 'detail',
    eyebrow: '产出',
    closeAct: 'close-out-insp',
    project: { id: proj.id || '', name: proj.name || '', client: proj.client || '', path: proj.path || '' }
  });
}
function updateOutputNoteSaveState(){
  var ta = document.getElementById('output-note-edit');
  var btn = document.getElementById('output-note-save');
  if (!ta || !btn) return;
  var saved = ta.dataset.saved != null ? ta.dataset.saved : '';
  btn.disabled = ta.value === saved;
}
function setOutputNoteStatus(text, isErr){
  var el = document.getElementById('output-note-status');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-err', !!isErr);
  el.classList.toggle('is-ok', !isErr && text === '已保存');
}
var outputNoteStatusTimer = null;
function flashOutputNoteStatus(){
  clearTimeout(outputNoteStatusTimer);
  outputNoteStatusTimer = setTimeout(function(){
    var el = document.getElementById('output-note-status');
    if (el && el.textContent === '已保存') { el.textContent = ''; el.classList.remove('is-ok'); }
  }, 2200);
}
function outSourceDisplayLabel(src){
  if (!src) return '';
  var name = String(src.displayName || src.name || src.fileName || '').trim();
  var version = String(src.version || '').trim();
  if (!name) return version || String(src.kindLabel || '').trim();
  if (version && name.indexOf(version) < 0) return name + ' · ' + version;
  return name;
}
/* RC44：产出编辑统一上下文（项目详情产出检查器 / 最近产出右侧检查器） */
function outputEditCtx(){
  if (S.page === 'recent' && S.recentView === 'outputs' && S.recentOutSel){
    var row = recentOutputRowByKey(S.recentOutSel);
    if (row){
      return { kind: 'recent', row: row, output: row, projectPath: String(row.projPath || ''),
        outputKey: String(row.outputKey || row.fullPath || row.key || ''), fullPath: String(row.fullPath || ''),
        relPath: String(row.relPath || ''), ledgerId: String(row.ledgerId || ''), key: String(row.key || '') };
    }
  }
  if (S.page === 'detail' && S.detail && S.outSel){
    var o = outputByKey(S.outSel);
    if (o){
      return { kind: 'detail', row: o, output: o, projectPath: String(S.detail.path || ''),
        outputKey: String(o.key || ''), fullPath: String(o.fullPath || ''),
        relPath: String(o.relPath || ''), ledgerId: String(o.ledgerId || ''), key: String(o.key || '') };
    }
  }
  return null;
}
function outputMatchesTarget(o, tgt){
  if (!o || !tgt) return false;
  if (tgt.ledgerId && o.ledgerId && String(o.ledgerId) === String(tgt.ledgerId)) return true;
  var f1 = String(o.fullPath || '').toLowerCase();
  var f2 = String(tgt.fullPath || '').toLowerCase();
  if (f1 && f2 && f1 === f2) return true;
  if (tgt.kind === 'recent' && tgt.key && o.key === tgt.key) return true;
  if (o.key && (o.key === tgt.outputKey || o.key === tgt.key)) return true;
  return false;
}
function updateOutputStateEverywhere(tgt, mutate){
  if (!tgt) return 0;
  var touched = 0;
  var seen = [];
  function applyList(list){
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++){
      var o = list[i];
      if (!o || seen.indexOf(o) >= 0) continue;
      if (outputMatchesTarget(o, tgt)){ seen.push(o); mutate(o); touched++; }
    }
  }
  applyList(S.recentOutputs && S.recentOutputs.rows);
  var pkey = normPathKey(tgt.projectPath);
  if (S.detail && normPathKey(S.detail.path) === pkey) applyList(S.detail.outputs);
  if (pkey && S.projOutsCache){
    Object.keys(S.projOutsCache).forEach(function(k){
      if (k === pkey && S.projOutsCache[k]) applyList(S.projOutsCache[k].outputs);
    });
  }
  return touched;
}
function applyFreshOutputToState(ctx, fresh, fallbackStatus){
  if (!fresh || !ctx) return;
  var tgt = { kind: ctx.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, fullPath: ctx.fullPath || fresh.fullPath,
    ledgerId: fresh.ledgerId || ctx.ledgerId, relPath: ctx.relPath, key: ctx.key };
  var srcLabel = outSourceDisplayLabel(fresh.source);
  updateOutputStateEverywhere(tgt, function(row){
    if (fresh.status != null) row.status = fresh.status;
    else if (fallbackStatus != null) row.status = fallbackStatus;
    if (fresh.ledgerId) row.ledgerId = fresh.ledgerId;
    if (fresh.ledgerState) row.ledgerState = fresh.ledgerState;
    if (fresh.note != null) row.note = fresh.note;
    if (fresh.linkedBy) row.linkedBy = fresh.linkedBy;
    if (fresh.action) row.action = fresh.action;
    if (fresh.actionLabel) row.actionLabel = fresh.actionLabel;
    if (fresh.host) row.host = fresh.host;
    if (fresh.source){
      row.source = fresh.source;
      row.sourceLabel = srcLabel;
      row.hasSource = !!srcLabel;
      row.sourceKindLabel = fresh.source.kindLabel || '';
      row.sourceHostLabel = fresh.source.hostLabel || '';
    }
    if (ctx.kind === 'recent' && fresh.key && String(fresh.key).indexOf('ledger:') === 0) row.outputKey = fresh.key;
    if (row === ctx.row || row.key === ctx.key) { /* same object */ }
  });
  if (ctx.kind === 'recent' && ctx.row){
    // 保证选中行对象本身也被更新（recentOutputs.rows 与 ctx.row 通常同一引用；缓存副本同步）
    if (fresh.status != null) ctx.row.status = fresh.status;
    else if (fallbackStatus != null) ctx.row.status = fallbackStatus;
    if (fresh.ledgerId) ctx.row.ledgerId = fresh.ledgerId;
    if (fresh.note != null) ctx.row.note = fresh.note;
    if (fresh.linkedBy) ctx.row.linkedBy = fresh.linkedBy;
    if (fresh.source){
      ctx.row.source = fresh.source;
      ctx.row.sourceLabel = srcLabel;
      ctx.row.hasSource = !!srcLabel;
    }
  }
  if (S.detail && normPathKey(S.detail.path) === normPathKey(ctx.projectPath) && fresh.key){
    var douts = S.detail.outputs || [];
    for (var i = 0; i < douts.length; i++){
      if (outputMatchesTarget(douts[i], tgt) || outputMatchesTarget(douts[i], { kind:'detail', fullPath: fresh.fullPath, ledgerId: fresh.ledgerId, outputKey: fresh.key })){
        if (fresh.status != null) douts[i].status = fresh.status;
        if (fresh.note != null) douts[i].note = fresh.note;
        if (fresh.ledgerId) douts[i].ledgerId = fresh.ledgerId;
        if (fresh.source){ douts[i].source = fresh.source; douts[i].sourceLabel = srcLabel; douts[i].hasSource = !!srcLabel; douts[i].linkedBy = fresh.linkedBy || douts[i].linkedBy || ''; }
        break;
      }
    }
  }
}
async function saveOutputNote(quiet){
  var ta = document.getElementById('output-note-edit');
  var ctx = outputEditCtx();
  if (!ta || !ctx) return;
  // 与工程备注相同：先锁定产出路径，避免保存完成时误更新另一条产出的按钮/状态。
  var key = ta.dataset.path;
  var value = ta.value;
  var saved = ta.dataset.saved != null ? ta.dataset.saved : '';
  if (value === saved) { updateOutputNoteSaveState(); return; }
  if (value.length > 500) { setOutputNoteStatus('最多 500 字', true); return; }
  setOutputNoteStatus('保存中…');
  var dk = beginDraftSave(ta, value);
  try {
    var o0 = ctx.row || ctx.output || null;
    var payload = { projectPath: ctx.projectPath, filePath: ctx.fullPath || key, note: value, baseNote: saved };
    if (ctx.ledgerId || (o0 && o0.ledgerId)) payload.ledgerId = ctx.ledgerId || o0.ledgerId;
    var okKeyFor = ctx.kind === 'recent' ? (ctx.outputKey || (o0 && o0.outputKey) || '') : (ctx.outputKey || (o0 && o0.key) || '');
    if (okKeyFor && okKeyFor.indexOf('ledger:') === 0) payload.outputKey = okKeyFor;
    var r = await window.api.saveOutputNote(payload);
    if (r && r.conflict) {
      var latest = String(r.currentNote || '');
      var overwrite = false;
      try {
        overwrite = window.confirm('这条产出备注刚在别处更新过。\n\n最新内容：\n' + (latest || '（空）') +
          '\n\n点“确定”：用你当前输入的内容覆盖它。\n点“取消”：放弃你这次的输入，载入最新内容。');
      } catch (e) { overwrite = false; }
      if (overwrite) {
        payload.force = true;
        r = await window.api.saveOutputNote(payload);
      } else {
        settleDraft(dk, value, false);
        dropDraft(dk);
        updateOutputStateEverywhere({ kind: ctx.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, ledgerId: ctx.ledgerId, fullPath: ctx.fullPath || key, relPath: ctx.relPath, key: ctx.key }, function(o){ o.note = latest; });
        if (ctx.row) ctx.row.note = latest;
        var curC = document.getElementById('output-note-edit');
        if (curC && curC.dataset.path === key) {
          curC.value = latest;
          curC.dataset.saved = latest;
          updateOutputNoteSaveState();
          setOutputNoteStatus('已载入最新内容');
        }
        toast('已载入别处的最新备注，未覆盖对方修改');
        return;
      }
    }
    settleDraft(dk, value, !!(r && r.ok));
    if (!r || !r.ok) {
      var curErr = document.getElementById('output-note-edit');
      if (curErr && curErr.dataset.path === key) {
        setOutputNoteStatus('保存失败', true);
        updateOutputNoteSaveState();
      }
      toast('产出备注保存失败：' + ((r && r.error) || '未知错误'), true);
      return;
    }
    var tgt = { kind: ctx.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, ledgerId: ctx.ledgerId, fullPath: ctx.fullPath || key, relPath: ctx.relPath, key: ctx.key };
    updateOutputStateEverywhere(tgt, function(o){ o.note = value; });
    if (ctx.row) ctx.row.note = value;
    if (liveDetailFor(normPathKey(ctx.projectPath))) rememberProjectOutputs(S.detail.path, S.detail.outputs || []);
    var cur = document.getElementById('output-note-edit');
    var mounted = !!(cur && cur.dataset.path === key);
    if (mounted) {
      cur.dataset.saved = value;
      updateOutputNoteSaveState();
      setOutputNoteStatus('已保存');
      flashOutputNoteStatus();
    }
    if (!quiet && mounted) toast('产出备注已保存');
  } catch (e) {
    settleDraft(dk, value, false);
    var curErr2 = document.getElementById('output-note-edit');
    if (curErr2 && curErr2.dataset.path === key) {
      setOutputNoteStatus('保存失败', true);
      updateOutputNoteSaveState();
    }
    toast('产出备注保存失败：' + (e && e.message || e), true);
  }
}

/* =====================================================================
   产出关联来源工程（2A）：轻量选择卡片（搜索 / ↑↓ / Enter / Esc / 焦点还原）
   ===================================================================== */
function linkPickAll(){
  var lp = S.linkPicker;
  var engs = (lp && Array.isArray(lp.engs)) ? lp.engs : ((S.detail && S.detail.eng) || []);
  var list = engs.slice();
  // 默认按最近修改倒序（主进程已排序，这里再保证一次）
  list.sort(function(a, b){ return (Number(b.mtime) || 0) - (Number(a.mtime) || 0); });
  return list;
}
function linkPickCtx(){
  var lp = S.linkPicker;
  if (!lp) return null;
  if (lp.kind === 'recent'){
    var r = recentOutputRowByKey(lp.key);
    if (!r) return null;
    return { output: r, projectPath: String(lp.projectPath || r.projPath || ''), ledgerId: String(r.ledgerId || ''),
      outputKey: String(r.outputKey || r.fullPath || ''), outputRelPath: String(r.relPath || ''),
      fullPath: String(r.fullPath || ''), name: String(r.name || r.fileName || '') };
  }
  var o = S.detail ? outputByKey(S.outSel) : null;
  if (!o || !S.detail) return null;
  return { output: o, projectPath: String(S.detail.path || ''), ledgerId: String(o.ledgerId || ''),
    outputKey: String(o.key || ''), outputRelPath: String(o.relPath || ''),
    fullPath: String(o.fullPath || ''), name: String(o.name || '') };
}
function linkPickCandidates(){
  var lp = S.linkPicker;
  var ctx = linkPickCtx();
  var o = ctx && ctx.output;
  var q = String((lp && lp.query) || '').trim().toLowerCase();
  var src = o && o.source;
  // 同名/同前缀提示仅用于排序与标签，绝不会自动选中或自动提交
  var hintName = '';
  if (src) hintName = String(src.contentName || src.displayName || '').trim().toLowerCase();
  if (!hintName) {
    var outName = String((o && (o.name || o.fileName)) || '').replace(/\.[a-z0-9]+$/i, '');
    var mm = outName.match(/^(.+?)(?:_V\d+|_VF|_\d{6,8})/i);
    hintName = String(mm ? mm[1] : outName).trim().toLowerCase();
  }
  var normRel = function(x){ return String(x || '').replace(/\\/g, '/').toLowerCase(); };
  var curRel = src ? normRel(src.relPath) : '';
  var out = [];
  var list = linkPickAll();
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    var hay = [e.name, e.relPath, e.displayName, e.contentName, e.version, e.dir].filter(Boolean).join(' ').toLowerCase();
    if (q && hay.indexOf(q) < 0) continue;
    var eName = String(e.contentName || e.displayName || e.name || '').trim().toLowerCase();
    var hint = false;
    if (hintName && hintName.length >= 2 && eName) {
      hint = eName === hintName || eName.indexOf(hintName) >= 0 || hintName.indexOf(eName) >= 0;
    }
    out.push({ eng: e, hint: hint, cur: !!curRel && normRel(e.relPath) === curRel });
  }
  if (src) {
    // 有当前来源时：同内容名/前缀靠前（仅排序提示），其余保持 mtime 倒序
    out.sort(function(a, b){
      if (a.hint !== b.hint) return a.hint ? -1 : 1;
      return (Number(b.eng.mtime) || 0) - (Number(a.eng.mtime) || 0);
    });
  }
  return out;
}
function linkPickInitialActive(){
  var list = linkPickCandidates();
  for (var i = 0; i < list.length; i++) if (list[i].cur) return i;
  return 0;
}
function renderLinkPickerHtml(){
  var lp = S.linkPicker;
  if (!lp) return '';
  var ctx = linkPickCtx();
  if (!ctx) return '';
  var o = ctx.output;
  var list = linkPickCandidates();
  var active = Math.max(0, Math.min(list.length - 1, Number(lp.active) || 0));
  if (!list.length) active = 0;
  var items = list.length ? list.map(function(c, i){
    var e = c.eng;
    var isAct = i === active;
    var markCls = (e.mark === 'main' || e.mark === 'key') ? e.mark : (e.mark === 'test' ? 'test' : '');
    return '<button type="button" class="linkpick-item' + (isAct ? ' is-active' : '') + (c.cur ? ' is-current' : '') + '" role="option" aria-selected="' + (isAct ? 'true' : 'false') + '" data-act="linkpick-item" data-index="' + i + '" data-rel="' + esc(e.relPath || '') + '" data-focus-key="linkpick-item-' + i + '">' +
      '<div class="linkpick-main">' +
        '<div class="linkpick-name-line">' +
          '<span class="linkpick-name">' + esc(e.displayName || e.name || '') + '</span>' +
          (e.version ? '<span class="osrc-ver">' + esc(e.version) + '</span>' : '') +
          '<span class="pill use">' + esc(e.kind || '') + '</span>' +
          (markCls && MARK_LABEL[markCls] ? '<span class="mlabel ' + markCls + '">' + esc(MARK_LABEL[markCls]) + '</span>' : '') +
          (c.cur ? '<span class="osrc-hint is-cur">当前来源</span>' : (c.hint ? '<span class="osrc-hint">同名/同前缀</span>' : '')) +
        '</div>' +
        '<div class="linkpick-path" title="' + esc(e.relPath || '') + '">' + esc(e.relPath || '') + '</div>' +
      '</div>' +
    '</button>';
  }).join('') : '<div class="linkpick-empty">没有匹配的工程文件' + (lp.query ? '（换个关键词试试）' : '（项目里还没有工程文件）') + '</div>';
  var sel = list[active] || null;
  var selText = sel ? ((sel.eng.displayName || sel.eng.name || '') + (sel.eng.version ? ' · ' + sel.eng.version : '') + ' — ' + (sel.eng.relPath || '')) : '未选择来源工程';
  return '<div class="linkpick-layer" role="presentation">' +
    '<div class="linkpick" id="linkpick" role="dialog" aria-modal="true" aria-label="关联来源工程">' +
      '<div class="linkpick-h">' +
        '<div class="linkpick-h-txt"><div class="linkpick-title">关联来源工程</div>' +
          '<div class="linkpick-desc">选择产出对应的工程文件 / 版本（' + esc(o.name || o.fileName || '') + '）</div></div>' +
        '<button class="iconbtn" type="button" data-act="link-cancel" aria-label="关闭" title="关闭">' + ic('close', 14) + '</button>' +
      '</div>' +
      '<div class="linkpick-search-wrap">' +
        '<label class="search linkpick-search">' + ic('search', 14) +
          '<input id="linkpick-search" data-focus-key="linkpick-search" type="text" spellcheck="false" autocomplete="off" placeholder="搜索文件名、目录或版本…" aria-label="搜索来源工程" value="' + esc(lp.query || '') + '">' +
        '</label>' +
      '</div>' +
      '<div class="linkpick-list" role="listbox" aria-label="工程文件">' + items + '</div>' +
      '<div class="linkpick-err' + (lp.error ? ' on' : '') + '">' + esc(lp.error || '') + '</div>' +
      '<div class="linkpick-f">' +
        '<div class="linkpick-sel" title="' + esc(sel ? sel.eng.relPath : '') + '">' + esc(selText) + '</div>' +
        '<span class="sp"></span>' +
        '<button class="btn sm" type="button" data-act="link-cancel"' + (lp.busy ? ' disabled' : '') + '>取消</button>' +
        '<button class="btn primary sm" type="button" id="linkpick-confirm" data-act="link-confirm"' + (lp.busy || !sel ? ' disabled' : '') + '>' + (lp.busy ? '关联中…' : '确认关联') + '</button>' +
      '</div>' +
    '</div>' +
  '</div>';
}
async function openLinkPicker(){
  var ctx = outputEditCtx();
  if (!ctx) return;
  if (ctx.kind === 'recent'){
    var engs = [];
    try {
      var dr = await window.api.getProjectDetail(ctx.projectPath);
      if (dr && dr.ok && dr.detail && Array.isArray(dr.detail.eng)) engs = dr.detail.eng;
    } catch (e) { engs = []; }
    S.linkPicker = { key: ctx.key, kind: 'recent', projectPath: ctx.projectPath, engs: engs, query: '', active: 0, busy: false, error: '' };
  } else {
    S.linkPicker = { key: S.outSel, kind: 'detail', projectPath: S.detail.path, query: '', active: 0, busy: false, error: '' };
  }
  S.linkPicker.active = linkPickInitialActive();
  S.focusKey = 'linkpick-search';
  render();
}
function closeLinkPicker(){
  if (!S.linkPicker || S.linkPicker.busy) return;
  S.linkPicker = null;
  S.focusKey = 'output-link-btn';
  render();
}
function moveLinkPick(delta){
  var lp = S.linkPicker;
  if (!lp) return;
  var list = linkPickCandidates();
  if (!list.length) return;
  var cur = Math.max(0, Math.min(list.length - 1, Number(lp.active) || 0));
  var next = Math.max(0, Math.min(list.length - 1, cur + delta));
  lp.active = next;
  var nodes = document.querySelectorAll('#linkpick .linkpick-item');
  for (var i = 0; i < nodes.length; i++) {
    var on = i === next;
    nodes[i].classList.toggle('is-active', on);
    nodes[i].setAttribute('aria-selected', on ? 'true' : 'false');
    if (on && nodes[i].scrollIntoView) { try { nodes[i].scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }
  var sel = list[next];
  var selEl = document.querySelector('#linkpick .linkpick-sel');
  if (selEl && sel) selEl.textContent = (sel.eng.displayName || sel.eng.name || '') + (sel.eng.version ? ' · ' + sel.eng.version : '') + ' — ' + (sel.eng.relPath || '');
  var btn = document.getElementById('linkpick-confirm');
  if (btn) btn.disabled = !!lp.busy || !sel;
}
async function confirmLinkPick(indexOverride){
  var lp = S.linkPicker;
  if (!lp || lp.busy) return;
  var list = linkPickCandidates();
  var idx = indexOverride != null ? Number(indexOverride) : Math.max(0, Math.min(list.length - 1, Number(lp.active) || 0));
  if (!(idx >= 0)) idx = 0;
  var pick = list[idx] || null;
  if (!pick) {
    lp.error = '请选择来源工程';
    render();
    return;
  }
  var ctx = linkPickCtx();
  if (!ctx) return;
  var o = ctx.output;
  lp.active = idx;
  lp.busy = true;
  lp.error = '';
  render();
  try {
    var payload = { projectPath: ctx.projectPath, sourceRelPath: pick.eng.relPath };
    if (ctx.ledgerId) payload.ledgerId = ctx.ledgerId;
    if (ctx.outputKey) payload.outputKey = ctx.outputKey;
    if (ctx.outputRelPath) payload.outputRelPath = ctx.outputRelPath;
    var r = await window.api.linkOutput(payload);
    if (!r || !r.ok) {
      if (S.linkPicker) { S.linkPicker.busy = false; S.linkPicker.error = (r && r.error) || '关联失败'; }
      render();
      toast('关联失败：' + ((r && r.error) || '未知错误'), true);
      return;
    }
    var editCtx = (ctx.output && ctx.output.key)
      ? { kind: lp.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, fullPath: ctx.fullPath, ledgerId: ctx.ledgerId, relPath: ctx.outputRelPath, key: lp.key, row: ctx.output }
      : { kind: lp.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, fullPath: ctx.fullPath, ledgerId: ctx.ledgerId, relPath: ctx.outputRelPath, key: lp.key, row: ctx.output };
    S.linkPicker = null;
    if (r.detail) {
      var targetKey = normPathKey(ctx.projectPath);
      if (S.detail && normPathKey(S.detail.path) === targetKey) S.detail = adoptProjectDetail(r.detail);
      rememberProjectOutputs(r.detail.path || ctx.projectPath, r.detail.outputs || []);
      var outs = r.detail.outputs || [];
      var fresh = null;
      for (var fi = 0; fi < outs.length; fi++) {
        if (outputMatchesTarget(outs[fi], { kind: lp.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, fullPath: ctx.fullPath, ledgerId: r.ledgerId || ctx.ledgerId, key: lp.key })) { fresh = outs[fi]; break; }
      }
      applyFreshOutputToState(editCtx, fresh, null);
    }
    if (lp.kind === 'detail'){
      // 保持当前选中：key 稳定；若因补记台账事件导致 key 变化，按 ledgerId / 原 fullPath 找回
      if (S.outSel && !outputByKey(S.outSel)) {
        var loc = null;
        if (r.ledgerId) loc = outputByKey('ledger:' + r.ledgerId);
        if (!loc && o.fullPath) loc = outputByKey(o.fullPath);
        if (loc) S.outSel = loc.key;
      }
    }
    S.focusKey = 'output-link-btn';
    render();
    var nm = pick.eng.displayName || pick.eng.name || '';
    var ver = pick.eng.version ? ' · ' + pick.eng.version : '';
    toast('已关联到 ' + nm + ver);
  } catch (err) {
    if (S.linkPicker) { S.linkPicker.busy = false; S.linkPicker.error = String(err && err.message || err); }
    render();
    toast('关联失败：' + (err && err.message || err), true);
  }
}
/* 产出交付状态（手动标记，app:setOutputStatus 追加台账 update / 纯扫描补记；RC44 同时支持最近产出检查器） */
async function setOutputStatusFromUi(status){
  var ctx = outputEditCtx();
  var o = ctx && (ctx.row || ctx.output);
  if (!o || !ctx) return;
  var valid = false;
  for (var i = 0; i < OUT_STATUS_CHOICES.length; i++) if (OUT_STATUS_CHOICES[i].key === status) valid = true;
  if (!valid) return;
  if ((o.status || '') === status) return;
  var sel = document.getElementById('output-status-select');
  if (sel) sel.disabled = true;
  try {
    var payload = { projectPath: ctx.projectPath, status: status };
    if (ctx.ledgerId || o.ledgerId) payload.ledgerId = ctx.ledgerId || o.ledgerId;
    if (ctx.relPath || o.relPath) payload.outputRelPath = ctx.relPath || o.relPath;
    var okKey = ctx.kind === 'recent' ? (o.outputKey || o.fullPath || '') : (o.key || '');
    if (okKey) payload.outputKey = okKey;
    var r = await window.api.setOutputStatus(payload);
    if (!r || !r.ok) {
      if (sel) sel.disabled = false;
      toast('状态保存失败：' + ((r && r.error) || '未知错误'), true);
      return;
    }
    if (r.detail){
      var sameDetail = S.detail && normPathKey(S.detail.path) === normPathKey(r.detail.path || ctx.projectPath);
      if (sameDetail) S.detail = adoptProjectDetail(r.detail);
      rememberProjectOutputs(r.detail.path || ctx.projectPath, r.detail.outputs || []);
      var outs = r.detail.outputs || [];
      var fresh = null;
      var mt = { kind: ctx.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, fullPath: ctx.fullPath || o.fullPath, ledgerId: r.ledgerId || ctx.ledgerId, relPath: ctx.relPath || o.relPath, key: ctx.key };
      for (var fi = 0; fi < outs.length; fi++) if (outputMatchesTarget(outs[fi], mt)) { fresh = outs[fi]; break; }
      applyFreshOutputToState(ctx, fresh, status);
      if (fresh && sameDetail && ctx.kind === 'detail' && S.outSel && !outputByKey(S.outSel)){
        var loc = fresh.key || '';
        if (loc && outputByKey(loc)) S.outSel = loc;
      }
    } else {
      updateOutputStateEverywhere({ kind: ctx.kind, projectPath: ctx.projectPath, outputKey: ctx.outputKey, fullPath: ctx.fullPath, ledgerId: ctx.ledgerId, relPath: ctx.relPath, key: ctx.key }, function(row){ row.status = status; });
      if (ctx.row) ctx.row.status = status;
    }
    S.focusKey = 'output-status-select';
    toast('产出状态已更新为「' + outStatusLabel(status) + '」');
    render();
  } catch (err) {
    var cur = document.getElementById('output-status-select');
    if (cur) cur.disabled = false;
    toast('状态保存失败：' + (err && err.message || err), true);
  }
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
      return (codeOf(p) + ' ' + p.name + ' ' + p.client + ' ' + p.fullName + ' ' + p.path).toLowerCase().indexOf(q) >= 0;
    });
  }
  return list;
}
function wallRowHtml(p){
  var isActive = activeId() && p.id === activeId();
  var empty = (p.count || 0) === 0;
  return '<div class="wrow' + (isActive ? ' is-active' : '') + '" data-proj="' + esc(p.id) + '">' +
    '<div class="w-id">' + projectMarkHtml(p, 'w-mark') + '<span>' + esc(codeOf(p) || '—') + '</span></div>' +
    '<div class="w-name">' + esc(p.name) + '</div>' +
    '<div class="w-client">' + esc(p.client || '—') + '</div>' +
    '<div class="r num">' + p.count + '</div>' +
    '<div class="w-mod" title="' + esc(titleTime(p.modified, p.mtimeLabel)) + '">' + esc(displayTime(p.mtimeRel, p.mtimeLabel, p.modified) || '—') + '</div>' +
    '<div class="w-status">' +
      (isActive
        ? '<span class="pill active">' + ic('check', 10) + '当前激活</span>'
        : '<button class="w-set" type="button" data-act="set-active" data-id="' + esc(p.id) + '" title="把「' + esc(p.name) + '」设为当前项目" aria-label="把「' + esc(p.name) + '」设为当前项目">设为当前项目</button>') +
      (p.duplicateCode ? '<span class="pill miss dup-code" title="' + esc(dupTitle(p)) + '">编号重复</span>' : '') +
      (empty ? '<span class="pill blank" title="尚未放入工程文件">空项目</span>' : '') + '</div>' +
    '<div class="w-op">' + ic('chevronRight', 14) + '</div>' +
  '</div>';
}
/* RC23 C1-F：连续卡片。封面母题按项目稳定选取，固定几何、无渐变、无阴影。 */
var WALL_MOTIFS = [
  '<circle cx="205" cy="82" r="50"/><circle cx="205" cy="82" r="25"/><path d="M120 132h170"/><circle cx="205" cy="82" r="3.4" fill="currentColor" stroke="none"/>',
  '<circle cx="208" cy="80" r="47"/><path d="M208 22v116M150 80h116"/><circle cx="208" cy="80" r="13"/><circle cx="208" cy="80" r="2.6" fill="currentColor" stroke="none"/>',
  '<path d="M258 14L156 140M294 48L192 174M222 6L120 132"/><path d="M146 138h148" opacity=".55"/><circle cx="238" cy="62" r="4" fill="currentColor" stroke="none"/>',
  '<rect x="132" y="28" width="46" height="46" rx="2"/><rect x="190" y="28" width="46" height="46" rx="2"/><rect x="248" y="28" width="46" height="46" rx="2"/><rect x="132" y="86" width="46" height="46" rx="2"/><rect x="190" y="86" width="46" height="46" rx="2"/><rect x="248" y="86" width="46" height="46" rx="2" fill="currentColor" stroke="none" opacity=".12"/>',
  '<path d="M150 138L212 22l62 116z"/><path d="M150 138h124M212 22v116"/><path d="M180 138l32-60 32 60" opacity=".5"/>',
  '<path d="M142 138V76M170 138V46M198 138V94M226 138V32M254 138V64M282 138V108"/><path d="M128 138h166"/>',
  '<path d="M136 138a72 72 0 0172-72M136 138a104 104 0 01104-104M136 138a136 136 0 01136-136"/><circle cx="136" cy="138" r="3.2" fill="currentColor" stroke="none"/>',
  '<rect x="154" y="44" width="86" height="56" rx="2"/><rect x="176" y="66" width="86" height="56" rx="2"/><rect x="198" y="88" width="86" height="46" rx="2" fill="currentColor" stroke="none" opacity=".1"/><path d="M128 138h170" opacity=".5"/>'
];
function wallMotifOf(p){
  var key = String((p && (p.id + '|' + p.client + '|' + p.name)) || '');
  var h = 0;
  for (var i = 0; i < key.length; i++) h = ((h * 31) + key.charCodeAt(i)) >>> 0;
  return WALL_MOTIFS[h % WALL_MOTIFS.length];
}
/* 项目几何标识：客户色底 + 固定母题。详情页头、最近改动项目链接共用同一套图案。 */
function projectMarkHtml(p, cls){
  p = p || {};
  return '<span class="pmark ' + (cls || '') + ' tone-' + projectTone(p.name, p.client) + '" aria-hidden="true">' +
    '<svg viewBox="100 0 220 150" preserveAspectRatio="xMidYMid meet">' +
      '<g fill="none" stroke="currentColor" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round">' + wallMotifOf(p) + '</g>' +
    '</svg></span>';
}
function wallCardMotif(p){
  return '<svg class="wcard-motif" viewBox="0 0 320 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
    '<g fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round">' + wallMotifOf(p) + '</g></svg>';
}
/* 卡片角标：相对=今天/昨天/本周/更早；按周=本周/上周/第 N 周；按月=本月/上月/年月。 */
function wallCardGroupLabel(p){
  var mode = timeGroupMode();
  var def = groupDefOf(p.modified, mode);
  if (mode === 'month' && def.key !== 'older') {
    var now = new Date();
    var nowKey = monthKeyOf(now.getTime());
    var prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    if (def.key === nowKey) return '本月';
    if (def.key === monthKeyOf(prev.getTime())) return '上月';
  }
  return def.title;
}
function wallCardBadges(p, isActive, empty){
  var out = '';
  if (isActive) out += '<span class="wcard-badge current">' + ic('check', 9) + '当前激活</span>';
  if (p.dirsMissing > 0) out += '<span class="wcard-badge miss">缺 ' + p.dirsMissing + ' 个目录</span>';
  else if (empty) out += '<span class="wcard-badge blank">空项目</span>';
  return out ? '<span class="wcard-badges">' + out + '</span>' : '';
}
function wallCardHtml(p){
  var isActive = activeId() && p.id === activeId();
  var empty = (p.count || 0) === 0;
  var tone = projectTone(p.name, p.client);
  var dirsTotal = p.dirsTotal || p.dirs || 8;
  // 与详情 tab 同口径：按标准目录是否存在计数（空项目也应显示 8/8）。
  var dirsPresent = p.dirsPresent != null ? p.dirsPresent : dirsTotal;
  var missing = p.dirsMissing || 0;
  /* RC24：封面大字可选编号 / 项目名（设置 → 外观 → 卡片封面）。
     卡身标题行显示另一项，避免同一信息上下重复。 */
  var coverMode = (uiVal('cardCover') === 'name' || !codeOf(p)) ? 'name' : 'number';
  var coverBig = coverMode === 'name'
    ? '<span class="wcard-cover-name" title="' + esc(p.name) + '">' + esc(p.name) + '</span>'
    : '<span class="wcard-num">' + esc(codeOf(p)) + '</span>';
  var titleItem = coverMode === 'name'
    ? '<span class="wcard-no mono">' + esc(codeOf(p) || '无编号') + '</span>'
    : '<span class="wcard-name" title="' + esc(p.name) + '">' + esc(p.name) + '</span>';
  var structure = '<span class="' + (missing ? 'st-miss' : 'st-ok') + '">' + ic(missing ? 'alert' : 'check', 11) +
    '结构 ' + dirsPresent + '/' + dirsTotal + '</span>';
  return '<div class="wcard c1f tone-' + tone + (isActive ? ' is-current' : '') + '" data-proj="' + esc(p.id) + '">' +
    '<div class="wcard-cover">' + wallCardMotif(p) +
      '<div class="wcard-cover-top">' +
        '<span class="wcard-client" title="' + esc(p.client || '—') + '">' + esc(p.client || '—') + '</span>' +
        wallCardBadges(p, isActive, empty) +
        '<span class="wcard-time">' + esc(wallCardGroupLabel(p)) + '</span>' +
      '</div>' +
      coverBig +
      (p.duplicateCode ? '<span class="wcard-badge miss dup-code" title="' + esc(dupTitle(p)) + '">编号重复</span>' : '') +
    '</div>' +
    '<div class="wcard-body">' +
      '<div class="wcard-titlerow">' + titleItem +
        '<button class="wcard-go" type="button" data-proj="' + esc(p.id) + '" title="进入项目详情" aria-label="进入项目 ' + esc(p.name) + '">' + ic('arrowUpRight', 13) + '</button></div>' +
      '<div class="wcard-meta"><span>' + p.count + ' 工程</span>' +
        '<span class="time" title="' + esc(titleTime(p.modified, p.mtimeLabel)) + '">' + ic('clock', 10) + esc(displayTime(p.mtimeRel, p.mtimeLabel, p.modified) || '—') + '</span></div>' +
      '<div class="wcard-foot">' + structure +
        '<span class="wcard-size num">' + esc(p.engSize || '0 B') + '</span>' +
        (isActive
          ? '<span class="wcard-on">' + ic('check', 11) + '当前激活</span>'
          : '<button class="wcard-set" type="button" data-act="set-active" data-id="' + esc(p.id) + '" title="把「' + esc(p.name) + '」设为当前项目" aria-label="把「' + esc(p.name) + '」设为当前项目">设为当前项目</button>') +
      '</div>' +
    '</div>' +
  '</div>';
}
function wallGroupHeadHtml(g){
  return groupHeadHtml(g, g.items.length + ' 个项目');
}
function wallGroupHtml(g, contentHtml){
  var collapsed = groupCollapsed(g.key);
  return '<section class="wall-group' + (collapsed ? ' is-collapsed' : '') + '" data-group="' + esc(g.key) + '">' +
    wallGroupHeadHtml(g) +
    '<div class="grp-collapse"><div class="grp-collapse-inner">' + contentHtml + '</div></div></section>';
}
function wallView(){
  var list = visibleProjects();
  var stats = st().stats || {};
  var totalEng = stats.totalEng || 0;

  var groups = wallGroupsOf(list);

  var body;
  if (!list.length) {
    body = '<div class="scroll">' + emptyState('没有项目',
      '根目录下没有符合 编号_日期_客户_项目名 命名的项目文件夹，或搜索无结果。可以直接按标准模板新建一个项目。', 'folder',
      '<button class="btn primary" type="button" data-act="new-project">' + ic('plus', 15) + '新建项目</button>') + '</div>';
  } else if (S.wallMode === 'cards') {
    // 卡片视图同样按时间分组：每组一个可折叠组头（gh-fold）+ 组内自适应卡片网格。
    // 切换「分组」方式即时重排组头与卡片所属分组，组头可点击折叠，状态写入配置。
    body = '<div class="scroll">' + groups.map(function(g){
      return wallGroupHtml(g, '<div class="wall-cards">' + g.items.map(wallCardHtml).join('') + '</div>');
    }).join('') + '</div>';
  } else {
    body = '<div class="scroll">' +
      '<div class="thead thead-wall thead-flat"><div>编号</div><div>项目名称</div><div>客户</div><div class="r">工程</div>' +
        '<div>最后改动</div><div>状态</div><div></div></div>' +
      groups.map(function(g){
        return wallGroupHtml(g, '<div class="grp-body">' + g.items.map(wallRowHtml).join('') + '</div>');
      }).join('') +
    '</div>';
  }

  /* RC38：去掉页头右上统计块（项目数 / 工程数 / 占用），只保留页面标题；
     工具栏筛选计数、列表行内数据与底部状态栏（N 个工程）保持原样。 */
  var pagehead = '<div class="pagehead">' +
    '<div class="ph-txt"><h1 class="ph-title">全部项目</h1></div>' +
  '</div>';

  // RC22：左侧「分组 | 视图」两组，中间 1px 分隔线；右侧搜索 + 默认值（右对齐）。
  var toolbar = '<div class="toolbar all-toolbar">' +
    pageGroupControl() +
    '<span class="tb-sep" aria-hidden="true"></span>' +
    '<div class="seg" role="group" aria-label="显示方式">' +
      '<button type="button" data-seg="wall" data-val="list" aria-pressed="' + (S.wallMode === 'list') + '">' + ic('list', 13) + '列表</button>' +
      '<button type="button" data-seg="wall" data-val="cards" aria-pressed="' + (S.wallMode === 'cards') + '">' + ic('grid', 13) + '卡片</button>' +
    '</div>' +
    '<span class="sp"></span>' +
    searchBox('all', S.query.all, '搜索编号 / 项目名 / 路径') +
    '<button class="btn primary sm tb-new" type="button" data-act="new-project" title="按标准模板在项目根目录下新建项目">' + ic('plus', 14) + '新建项目</button>' +
    '<button class="btn sm tb-def" type="button" data-act="defaults-open" title="设置新建与改名时使用的默认制作人、分辨率">' + ic('sliders', 14) + '默认值</button>' +
  '</div>';

  var active = activeProject();
  var status = '<div class="statusbar"><span>共 ' + projects().length + ' 个项目 · ' + totalEng + ' 个工程</span><span class="sp"></span>' +
    (active ? '<span>当前激活 <b class="mono">' + esc(codeOf(active)) + '</b> ' + esc(active.name) + '</span><span>·</span>' : '<span>未激活项目</span><span>·</span>') +
    '<span>双击打开项目目录</span></div>';

  return '<div class="page" data-page="all"><div class="content">' + pagehead + toolbar + body + status + '</div></div>';
}
async function toggleGroup(key){
  if (!key) return;
  var idx = S.wallCollapsed.indexOf(key);
  var willCollapse = idx < 0;
  if (willCollapse) S.wallCollapsed.push(key);
  else S.wallCollapsed.splice(idx, 1);
  // 只更新当前这一组，避免整页重绘丢失滚动位置与动画。
  var sec = main.querySelector('[data-group="' + cssEscape(key) + '"]');
  if (sec) {
    sec.classList.toggle('is-collapsed', willCollapse);
    var head = sec.querySelector('.gh-fold');
    if (head) {
      head.setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
      head.title = (willCollapse ? '展开' : '折叠') + '该组';
      var arrow = head.querySelector('.gh-arrow');
      if (arrow) arrow.textContent = willCollapse ? '▸' : '▾';
    }
  }
  try {
    var r = await window.api.setWallCollapsedMonths(S.wallCollapsed.slice());
    if (r && r.ok && Array.isArray(r.months)) S.wallCollapsed = r.months.slice();
    if (S.state && S.state.ui) S.state.ui.wallCollapsedMonths = S.wallCollapsed.slice();
  } catch (e) {}
}
/* 兼容 RC17 的月份折叠入口 */
async function toggleWallMonth(key){
  if (timeGroupMode() !== 'month' || !key) return;
  await toggleGroup(key);
}
async function setWallGroup(mode){
  // 兼容旧接口：切换为月份 / 默认时间分组，同时写入外观设置。
  var next = mode === 'month' ? 'month' : 'day';
  await setUiChoice('timeGroup', next);
}

/* =====================================================================
   项目详情
   ===================================================================== */
function filteredEngs(p){
  var rows = detailBaseEngs(p);
  if (S.detailMark && S.detailMark !== 'all') rows = rows.filter(function(e){ return e.mark === S.detailMark; });
  return rows;
}
/* 类型计数：按当前标记 + 搜索范围统计（与标记计数按当前类型 + 搜索统计对称）。 */
function detailKindCounts(p){
  var q = S.query.detail.toLowerCase();
  var m = { all:0, AE:0, C4D:0, BL:0, PR:0 };
  (p.eng || []).forEach(function(e){
    if (S.detailMark && S.detailMark !== 'all' && e.mark !== S.detailMark) return;
    if (q && (e.name + ' ' + e.relPath + ' ' + e.note).toLowerCase().indexOf(q) < 0) return;
    m.all++;
    m[e.kind] = (m[e.kind] || 0) + 1;
  });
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
  var m = { all:(p.outputs || []).length, DRAFT:0, REVIEW:0, FINAL:0, POSTER:0, CG:0 };
  (p.outputs || []).forEach(function(o){ m[o.category] = (m[o.category] || 0) + 1; });
  return m;
}
/* 工程被标记 / 类型 / 搜索筛选排除后，检查器不能继续显示已不可见的工程 */
function reconcileDetailSel(){
  if (!S.detailSel) return;
  if (S.detailView !== 'eng' || !S.detail) { S.detailSel = null; return; }
  var list = filteredEngs(S.detail);
  for (var i = 0; i < list.length; i++) if (list[i].key === S.detailSel) return;
  S.detailSel = null;
}
/* 产出被筛选/搜索排除后，检查器不能继续显示已不可见的产出 */
function reconcileOutSel(){
  if (!S.outSel) return;
  if (S.detailView !== 'out' || !S.detail) { S.outSel = null; return; }
  var list = filteredOuts(S.detail);
  for (var i = 0; i < list.length; i++) if (list[i].key === S.outSel) return;
  S.outSel = null;
}
function outCatLabel(k){
  if (k === 'CG') return 'CG渲染';
  for (var i = 0; i < OUT_CATS.length; i++) if (OUT_CATS[i].key === k) return OUT_CATS[i].label;
  return k;
}
function detailEmptyView(){
  return '<div class="page page-detail" data-page="detail"><div class="content">' +
    '<div class="pagehead"><div class="ph-txt"><h1 class="ph-title">项目详情</h1></div></div>' +
    '<div class="detail-empty">' +
      '<span class="empty-ic">' + ic('layout', 30) + '</span>' +
      '<div class="empty-title">还没有选中项目</div>' +
      '<div class="empty-desc">从「全部项目」里选一个项目，或先加载示例项目。点击任意项目都会进入这里。</div>' +
      '<button class="btn primary" type="button" data-act="goto-all">' + ic('grid', 15) + '前往全部项目</button>' +
    '</div>' +
  '</div></div>';
}
function detailLoadingView(){
  var proj = null;
  try { proj = projectByPath(S.detailPath); } catch (e) {}
  var title = proj ? proj.name : '项目详情';
  var sub = proj ? codeJoin(proj, proj.client, ' · ') : '正在读取工程';
  return '<div class="page page-detail" data-page="detail"><div class="content">' +
    '<div class="pagehead"><div class="ph-txt"><h1 class="ph-title">项目详情</h1></div></div>' +
    '<div class="detail-empty detail-loading">' +
      '<span class="empty-ic">' + ic('layout', 30) + '</span>' +
      '<div class="empty-title">' + esc(title) + '</div>' +
      '<div class="empty-desc">' + esc(sub) + ' — 正在读取工程…</div>' +
    '</div>' +
  '</div></div>';
}
/* 工程标记筛选（详情页）：按真实 .project_notes.json 的 main / key / test 标记筛选；
   同一标记有多个工程时全部同时列出，可与类型 / 搜索组合。
   计数对称：标记计数 = 当前类型 + 搜索范围；类型计数 = 当前标记 + 搜索范围。 */
var DETAIL_MARK_DEFS = [
  { mark:'all', label:'全部', action:'显示全部工程' },
  { mark:'main', label:'主工程', action:'只看主工程' },
  { mark:'key', label:'重点', action:'只看重点工程' },
  { mark:'test', label:'测试', action:'只看测试工程' }
];
function detailBaseEngs(p){
  var q = S.query.detail.toLowerCase();
  return (p.eng || []).filter(function(e){
    if (S.detailKind !== 'all' && e.kind !== S.detailKind) return false;
    if (!q) return true;
    return (e.name + ' ' + e.relPath + ' ' + e.note).toLowerCase().indexOf(q) >= 0;
  });
}
function detailMarkCounts(p){
  var rows = detailBaseEngs(p);
  var c = { all: rows.length, main:0, key:0, test:0 };
  rows.forEach(function(e){ if (e.mark === 'main' || e.mark === 'key' || e.mark === 'test') c[e.mark]++; });
  return c;
}
function detailMarkFilterHtml(p){
  var counts = detailMarkCounts(p);
  var chips = DETAIL_MARK_DEFS.map(function(d){
    var on = (S.detailMark || 'all') === d.mark;
    var icon = d.mark === 'all' ? '' : '<svg class="mchip-ic m-' + d.mark + '" viewBox="0 0 20 20" aria-hidden="true">' + MARK_SVG[d.mark] + '</svg>';
    return '<button type="button" class="fchip mchip' + (d.mark !== 'all' ? ' m-' + d.mark : '') + (on ? ' is-on' : '') +
      '" data-emark="' + d.mark + '" data-focus-key="detail-mark-' + d.mark + '" aria-pressed="' + on + '" title="' + esc(d.action) + '（当前 ' + (counts[d.mark] || 0) + ' 个）">' +
      icon + esc(d.label) + '<span class="n">' + (counts[d.mark] || 0) + '</span></button>';
  }).join('');
  return '<div class="fchips markf" role="group" aria-label="按工程标记筛选">' +
    '<span class="grpctl-label">标记</span>' + chips + '</div>';
}
function detailEngEmptyHtml(p){
  if (!(p && p.stats && p.stats.eng)) {
    return emptyState('空项目 · 待建工程', '标准目录已创建，还没有放入工程文件。把 .aep / .c4d / .blend / .prproj 放进对应目录后重新扫描即可。', 'file');
  }
  var clearBtn = '<button class="btn sm" type="button" data-act="detail-filters-clear" data-focus-key="detail-empty-filters-clear">' + ic('refresh', 13) + '清除筛选</button>';
  if (S.detailMark && S.detailMark !== 'all') {
    var markLabel = MARK_LABEL[S.detailMark];
    var base = detailBaseEngs(p).length;
    return emptyState('没有标记为「' + markLabel + '」的工程',
      base
        ? '当前类型 / 搜索范围下有 ' + base + ' 个工程，但没有标记为「' + markLabel + '」的。切回「全部」查看，或在检查器里给工程设置标记。'
        : '当前类型 / 搜索条件下没有工程。清除筛选后，再切回「全部」或在检查器里给工程设置标记。',
      'search', clearBtn);
  }
  return emptyState('没有匹配的工程', '当前筛选条件下没有工程文件。清空搜索，或切回「全部」。', 'search', clearBtn);
}
function detailFiltersClear(){
  S.detailKind = 'all';
  S.detailMark = 'all';
  S.query.detail = '';
  S.detailSel = null;
  S.outSel = null;
}
function detailView(){
  var p = S.detail;
  if (!p) return S.detailPending ? detailLoadingView() : detailEmptyView();
  var stats = p.stats || {};
  var dirsTotal = stats.dirsTotal || 0;
  // RC39 P0：结构计数异步补算中（首屏只有轻量快照）——不能显示成 0 / 正常 0 / 空 8。
  var structPending = !!(p.structurePending || stats.structurePending);
  var dirsOk = stats.dirsOk != null ? stats.dirsOk : 0;
  // tab 的「结构 X/8」与卡片同口径：目录存在即计数；结构页正文仍用 dirsOk（正常/空/缺失）。
  var dirsPresent = stats.dirsPresent != null ? stats.dirsPresent : dirsOk;
  var c = { main:stats.main || 0, key:stats.key || 0, test:stats.test || 0 };
  var cats = outCatCounts(p);
  var kinds = detailKindCounts(p);

  var options = projects().map(function(x){
    return '<option value="' + esc(x.id) + '"' + (x.id === p.id ? ' selected' : '') + '>' + esc(codeJoin(x, x.name, ' · ')) + '</option>';
  }).join('');

  var projEntry = projectByPath(p.path);
  var lastMod = projEntry ? displayTime(projEntry.mtimeRel, projEntry.mtimeLabel, projEntry.modified) : (p.modified || '—');
  var lastModTitle = projEntry ? titleTime(projEntry.modified, projEntry.mtimeLabel) : (p.modified || '');
  var isCur = !!activeId() && activeId() === p.id;
  var activeCtl = isCur
    ? '<button class="btn sm phead-active" type="button" disabled title="当前页面显示的就是当前激活项目">' + ic('check', 13) + '当前激活</button>'
    : '<button class="btn sm" type="button" data-act="set-active" data-id="' + esc(p.id) + '" title="把「' + esc(p.name) + '」设为当前项目" aria-label="把「' + esc(p.name) + '」设为当前项目">设为当前项目</button>';
  var auxItems = [
    ['主工程', c.main, ''], ['重点', c.key, ''], ['测试', c.test, ''],
    ['最后改动', lastMod, lastModTitle], ['占用', stats.engSize || '0 B', '']
  ];
  var aux = '<div class="phead-aux" id="phead-aux">' + auxItems.map(function(it, i){
    return (i ? '<span class="aux-sep">·</span>' : '') +
      '<span class="aux-k">' + esc(it[0]) + '</span><b' + (it[2] ? ' title="' + esc(it[2]) + '"' : '') + '>' + esc(it[1]) + '</b>';
  }).join('') + '</div>';
  var header = '<header class="phead"><div class="phead-main">' +
    projectMarkHtml(p, 'phead-icon') +
    '<div class="phead-txt">' +
      '<div class="phead-name" title="' + esc(p.name) + '">' + esc(p.name) + '</div>' +
      '<div class="phead-id">' +
        '<span class="phead-num mono">' + esc(codeOf(p) || '无编号') + '</span>' +
        (p.duplicateCode ? '<span class="pill miss dup-code" title="' + esc(dupTitle(p)) + '">编号重复</span>' : '') +
        '<span class="phead-client"><span class="phead-client-k">客户</span><span class="phead-client-v" title="' + esc(p.client || '—') + '">' + esc(p.client || '—') + '</span></span>' +
      '</div>' +
    '</div>' +
    '<div class="phead-right">' +
      '<div class="phead-tools">' +
        activeCtl +
        '<label class="phead-switch"><span>切换项目</span><select id="detail-proj-switch" class="input">' + options + '</select></label>' +
        '<button class="btn icon" type="button" data-act="open-folder" data-path="' + esc(p.path) + '" title="打开项目目录" aria-label="打开项目目录">' + ic('folderOpen', 15) + '</button>' +
      '</div>' +
    '</div>' +
  '</div>' +
  // RC22：8 项统计条删除；主工程/重点/测试/最后改动/占用 收成标题下一行 12px 辅助文字。
  aux +
  '</header>';

  var secbar = '<div class="secbar"><div class="seg" role="tablist">' +
    '<button role="tab" data-dv="eng" data-focus-key="detail-view-eng" aria-selected="' + (S.detailView === 'eng') + '">工程 <span class="n">' + (stats.eng || 0) + '</span></button>' +
    '<button role="tab" data-dv="out" data-focus-key="detail-view-out" aria-selected="' + (S.detailView === 'out') + '">产出 <span class="n">' + (stats.outputs || 0) + '</span></button>' +
    '<button role="tab" data-dv="struct" data-focus-key="detail-view-struct" aria-selected="' + (S.detailView === 'struct') + '">结构 <span class="n">' + dirsPresent + '/' + dirsTotal + '</span></button>' +
  '</div>' +
    (p.ledger && p.ledger.truncated ? '<span class="ledger-warn" role="status">' + ic('alert', 13) + esc(p.ledger.warning || '台账文件过大，只显示最近的记录') + '</span>' : '') +
  '</div>';

  reconcileDetailSel();
  var body = '';
  var filterRow = '';
  if (S.detailView === 'eng') {
    var engs = filteredEngs(p);
    var engChips = '<div class="fchips" role="group" aria-label="按工程类型筛选">' +
      '<span class="grpctl-label">类型</span>' +
      '<button type="button" class="fchip' + (S.detailKind === 'all' ? ' is-on' : '') + '" data-ekind="all" data-focus-key="detail-kind-all" aria-pressed="' + (S.detailKind === 'all') + '">全部<span class="n">' + kinds.all + '</span></button>' +
      ['AE','C4D','BL','PR'].map(function(k){
        var on = S.detailKind === k;
        return '<button type="button" class="fchip' + (on ? ' is-on' : '') + '" data-ekind="' + k + '" data-focus-key="detail-kind-' + k + '" aria-pressed="' + on + '">' + k + '<span class="n">' + (kinds[k] || 0) + '</span></button>';
      }).join('') + '</div>';
    // 筛选栏布局：类型组靠左；「标记」组与搜索框收进右侧组，宽屏与类型组明显分开，窄内容区整组换行并左对齐（与类型行同一左边缘）。
    filterRow = '<div class="filterrow">' + engChips +
      '<div class="fright">' + detailMarkFilterHtml(p) + searchBox('detail', S.query.detail, '搜索工程名、路径或备注') + '</div>' +
    '</div>';
    var groups = timeGroupsOf(engs, null, timeGroupMode());
    var engTable = engs.length ? '<div class="thead thead-eng thead-flat">' +
      '<div>标记</div><div>工程</div><div>类型</div><div class="r">最近修改</div><div class="r">大小</div></div>' +
      groups.map(function(g){
        return '<section class="dgroup"><div class="gh"><span class="gh-t">' + g.title + '</span>' +
          '<span class="ln"></span><span class="n">' + g.items.length + ' 个工程</span></div>' +
          '<div class="grp-body">' + g.items.map(function(e){
            var note = e.note ? notePreview(e.note) : '';
            return '<div class="erow' + markRowClass(e.mark) + '" data-key="' + esc(e.key) + '" data-kind="' + esc(e.kind) + '" data-mark="' + esc(e.mark || '') + '" aria-selected="' + (S.detailSel === e.key) + '">' +
              markHtml(e.mark) +
              '<div style="min-width:0"><div class="rname-line"><span class="rname" title="' + esc(e.name) + '">' + esc(e.name) + '</span>' + markLabelHtml(e.mark) + '</div>' +
                '<div class="rnote' + (note ? '' : ' is-empty') + '" title="' + esc(note ? noteTitle(e.note) : '无备注') + '">' + esc(note || '无备注') + '</div></div>' +
              '<div>' + kindIconHtml(e.kind) + '</div>' +
              '<div class="mod" title="' + esc(titleTime(e.mtime, e.modified)) + '">' + esc(displayTime(e.time, e.modified, e.mtime)) + '</div>' +
              '<div class="size">' + esc(e.sizeLabel || '') + '</div>' +
            '</div>';
          }).join('') + '</div></section>';
      }).join('') : detailEngEmptyHtml(p);
    body = '<div class="pagebody"><div class="dtable-scroll">' + engTable + '</div></div>';
  } else if (S.detailView === 'out') {
    var outs = filteredOuts(p);
    var outChipCats = OUT_CATS.slice();
    if ((cats.CG || 0) > 0) outChipCats.push({ key:'CG', label:'CG渲染' });
    var outChips = '<div class="fchips">' +
      '<button type="button" class="fchip' + (S.outCat === 'all' ? ' is-on' : '') + '" data-ocat="all" data-focus-key="detail-ocat-all" aria-pressed="' + (S.outCat === 'all') + '">全部<span class="n">' + cats.all + '</span></button>' +
      outChipCats.map(function(cc){
        var on = S.outCat === cc.key;
        return '<button type="button" class="fchip' + (on ? ' is-on' : '') + '" data-ocat="' + cc.key + '" data-focus-key="detail-ocat-' + cc.key + '" aria-pressed="' + on + '">' +
          esc(cc.key === 'CG' ? 'CG渲染' : cc.key) + '<span class="n">' + (cats[cc.key] || 0) + '</span></button>';
      }).join('') + '</div>';
    filterRow = '<div class="filterrow">' + outChips + searchBox('detail', S.query.detail, '搜索文件名或目录') + '</div>';
    var outTable = outs.length ? '<div class="thead thead-out thead-flat">' +
      '<div>文件</div><div>用途</div><div>修改时间</div><div class="r">大小</div><div></div></div>' +
      '<div class="ogrp">' + outs.map(function(o){
        var cat = o.category;
        var useTxt = outUseText(o);
        var dThumb = recentOutThumbInfo(o, p.path);
        var dTypeKey = recentOutTypeKey(o);
        var dLead = dThumb
          ? '<span class="orow-thumb rout-thumb" data-thumb-scope="detail" data-thumb-sig="' + esc(dThumb.sig) + '" data-thumb-key="' + esc(o.key) + '" aria-hidden="true"><span class="rout-ic rout-ic-' + esc(dTypeKey) + '">' + ic(recentOutTypeIcon(o), 14) + '</span></span>'
          : '';
        return '<div class="orow" data-cat="' + esc(cat) + '" data-key="' + esc(o.key) + '" data-out="1" data-ledger="' + (o.ledgerId ? '1' : '0') + '" aria-selected="' + (S.outSel === o.key) + '">' +
          '<div class="orow-file">' + dLead +
            '<div class="orow-ftext">' +
              '<div class="rname-line"><span class="rname" title="' + esc(o.relPath || '') + '">' + esc(o.name) + '</span>' +
                (o.kind === 'sequence' && o.frameCount ? '<span class="oseq-meta">' + esc(String(o.frameCount) + ' 帧') + '</span>' : '') + '</div>' +
              outSourceLineHtml(o) +
            '</div>' +
          '</div>' +
          '<div><span class="pill use' + (cat === 'FINAL' ? ' final' : '') + '" title="' + esc(outCatLabel(cat)) + '">' + esc(useTxt) + '</span></div>' +
          '<div class="mod" style="text-align:left" title="' + esc(titleTime(o.mtime, o.date)) + '">' + esc(displayTime('', o.date, o.mtime)) + '</div>' +
          '<div class="size">' + esc(o.sizeLabel || '') + '</div>' +
          '<div class="oacts"><button class="btn ghost sm" type="button" data-act="open-file-out" data-path="' + esc(o.fullPath) + '" title="打开产出">' + ic('external', 13) + '<span class="oact-label">打开</span></button>' +
            '<button class="btn ghost sm" type="button" data-act="show-in-folder"' + outputFolderAttrs(o, p) + ' title="在文件夹中显示">' + ic('folderOpen', 13) + '</button></div>' +
        '</div>';
      }).join('') + '</div>' : emptyState('没有产出', S.outCat === 'all' ? '该项目下未扫描到成片、小样或封面文件。' : '该分类下没有产出，切换其它分类看看。', 'search');
    body = '<div class="pagebody"><div class="dtable-scroll">' + outTable + '</div></div>';
  } else {
    var rows = filteredStructure(p);
    var missing = stats.dirsMissing || 0;
    var dirsEmpty = structPending ? 0 : Math.max(0, dirsTotal - dirsOk - missing);
    var missingNames = (p.structure || []).filter(function(s){ return s.status === 'missing'; }).map(function(s){ return s.name; }).join('、');
    var structSummary = structPending
      ? '<div class="fchips"><span class="fsummary"><b>' + dirsTotal + '</b> 个标准目录 · 正在统计文件数与占用…</span></div>'
      : '<div class="fchips"><span class="fsummary">' +
        '<b>' + dirsTotal + '</b> 个标准目录 · 正常 <b class="ok">' + dirsOk + '</b> / 空 <b>' + dirsEmpty + '</b> / 缺失 <b class="miss">' + missing + '</b>' +
        '</span></div>';
    filterRow = '<div class="filterrow">' + structSummary + searchBox('detail', S.query.detail, '搜索标准目录') + '</div>';
    body = '<div class="pagebody" style="padding-top:12px">' +
      '<div class="statsum">' +
        '<div class="ss"><span class="n">' + dirsTotal + '</span><span class="l">标准目录</span></div>' +
        (structPending ? '' : '<div class="ss"><span class="n">' + dirsOk + '</span><span class="l">已有</span></div>') +
        '<div class="ss"><span class="n">' + esc(stats.engSize || '0 B') + '</span><span class="l">工程占用</span></div>' +
        (missing > 0
          ? '<div class="ss alert">' + ic('alert', 13) + '缺 ' + missing + ' 个：' + esc(missingNames) + '</div>'
          : '<div class="ss" style="color:var(--ok);display:flex;align-items:center;gap:6px;font-size:var(--fs-xs2)">' + ic('check', 13) + '目录齐全</div>') +
        '<span class="sp"></span><span class="muted" style="font-size:var(--fs-xs2)">' + (structPending ? '正在统计文件数…' : '按规则模板检查，只读') + '</span>' +
      '</div>' +
      '<div class="tablewrap"' + (structPending ? ' aria-busy="true"' : '') + '>' +
        '<div class="thead thead-struct"><div>标准目录</div><div class="r">文件数</div><div class="r">占用</div><div>状态</div><div></div></div>' +
        rows.map(function(s){
          var isPending = s.status === 'pending' || s.pending === true;
          var pill = isPending ? '<span class="pill blank">统计中</span>'
            : s.status === 'ok' ? '<span class="pill ok">正常</span>'
            : s.status === 'empty' ? '<span class="pill blank">空</span>'
            : '<span class="pill miss">缺失</span>';
          return '<div class="srow' + (s.status === 'missing' ? ' missing' : '') + (isPending ? ' pending' : '') + '"' + (isPending ? ' aria-busy="true"' : '') + '>' +
            '<div class="sname">' + esc(s.name) + '</div>' +
            '<div class="r num">' + (isPending ? '…' : (s.status === 'missing' ? '—' : esc(String(s.count)))) + '</div>' +
            '<div class="size">' + (isPending ? '…' : (s.status === 'missing' || s.status === 'empty' ? '—' : esc(s.sizeLabel || ''))) + '</div>' +
            '<div>' + pill + '</div>' +
            '<div>' + (s.status === 'missing' ? '' : '<button class="btn ghost sm" type="button" data-act="open-folder" data-path="' + esc(s.path) + '">打开</button>') + '</div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  if (S.linkPicker && (!S.outSel || S.linkPicker.key !== S.outSel || !outputByKey(S.outSel))) S.linkPicker = null;
  var insp = null;
  if (S.detailView === 'eng' && S.detailSel) insp = inspectorItemForDetail();
  else if (S.detailView === 'out' && S.outSel) insp = outputByKey(S.outSel);
  var inspHtml = insp ? (insp.category ? outputInspectorHtml(insp, p) : inspectorHtml(insp)) : '';
  var pickerHtml = S.linkPicker ? renderLinkPickerHtml() : '';
  // RC20：检查器恢复 RC18 的整高右侧面板，页头与主体一起被压窄。
  return '<div class="page page-detail" data-page="detail" style="--insp-w:' + S.inspW + 'px"><div class="content">' +
    header + secbar + filterRow + body +
  '</div>' + (insp ? '<div class="insp-split" data-act="insp-drag" title="拖动调整检查器宽度，双击恢复默认"></div>' + inspHtml : '') + '</div>' + pickerHtml;
}
function outputByKey(key){
  var outs = (S.detail && S.detail.outputs) || [];
  var i;
  for (i = 0; i < outs.length; i++) if (outs[i].key === key) return outs[i];
  // 兼容按 fullPath 查找（如台账序列行 key 为 ledger:<id>，备注编辑器 data-path 仍是 fullPath）
  for (i = 0; i < outs.length; i++) if (outs[i].fullPath === key) return outs[i];
  return null;
}
function filteredStructure(p){
  var q = S.query.detail.toLowerCase();
  var rows = p.structure || [];
  if (!q) return rows;
  return rows.filter(function(s){ return String(s.name).toLowerCase().indexOf(q) >= 0; });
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
  if (S.setting === 'about') return 'about';
  for (var i = 0; i < SET_SECTIONS.length; i++) if (SET_SECTIONS[i].key === S.setting) return S.setting;
  if (SET_APPEARANCE_KEYS.indexOf(S.setting) >= 0) return 'appearance';
  return 'root';
}
function setSectionDef(key){
  for (var i = 0; i < SET_SECTIONS.length; i++) if (SET_SECTIONS[i].key === key) return SET_SECTIONS[i];
  return null;
}
function appearanceItemMatches(item, q){
  if (!q) return true;
  return (item.label + ' ' + (item.kw || '')).toLowerCase().indexOf(q) >= 0;
}
/* RC36 F1：搜索返回全部命中的外观子项（如「悬浮球」同时命中「悬浮球样式」与「显示悬浮球」两行）。 */
function appearanceHitKeys(q){
  q = String(q || '').trim().toLowerCase();
  var out = [];
  if (!q) return out;
  for (var i = 0; i < APPEARANCE_ITEMS.length; i++) if (appearanceItemMatches(APPEARANCE_ITEMS[i], q)) out.push(APPEARANCE_ITEMS[i].key);
  return out;
}
function appearanceRowHit(q, key){
  return appearanceHitKeys(q).indexOf(key) >= 0 ? ' is-hit' : '';
}
function settingsMatches(def, q){
  if (!q) return true;
  if ((def.label + ' ' + (def.group || '') + ' ' + (def.kw || '')).toLowerCase().indexOf(q) >= 0) return true;
  // 外观只有一个入口：任一子项命中时，左侧仍显示「外观」。
  if (def.key === 'appearance') {
    for (var i = 0; i < APPEARANCE_ITEMS.length; i++) if (appearanceItemMatches(APPEARANCE_ITEMS[i], q)) return true;
  }
  return false;
}
function highlightText(text, q){
  var raw = String(text == null ? '' : text);
  if (!q) return esc(raw);
  var low = raw.toLowerCase();
  var idx = low.indexOf(q);
  if (idx < 0) return esc(raw);
  var out = '';
  var i = 0;
  while (idx >= 0) {
    out += esc(raw.slice(i, idx)) + '<mark>' + esc(raw.slice(idx, idx + q.length)) + '</mark>';
    i = idx + q.length;
    idx = low.indexOf(q, i);
  }
  return out + esc(raw.slice(i));
}
function visibleSetSections(){
  var q = String(S.setQ || '').trim().toLowerCase();
  return SET_SECTIONS.filter(function(def){ return settingsMatches(def, q); });
}
function uiVal(key){ return S.ui ? S.ui[key] : UI_DEFAULTS[key]; }
function segControl(key, steps, extra){
  var cur = uiVal(key);
  var cls = extra && extra.cls ? ' ' + extra.cls : '';
  return '<div class="set-seg' + cls + '" role="group">' + steps.map(function(step){
    var on = String(cur) === String(step.key);
    return '<button type="button" data-ui="' + esc(key) + '" data-val="' + esc(step.key) + '"' +
      ' data-focus-key="settings-ui-' + esc(key) + '-' + esc(step.key) + '" aria-pressed="' + on + '">' +
      (step.color ? '<span class="acc-dot" style="background:' + esc(step.color) + '"></span>' : '') +
      esc(step.label) + '</button>';
  }).join('') + '</div>';
}
/* RC38：设置项只保留标题 + 控件，不再输出解释性说明文字。 */
function setRowHtml(key, title, ctl){
  var q = String(S.setQ || '').trim().toLowerCase();
  var hit = appearanceRowHit(q, key);
  return '<div class="set-row' + hit + '" data-ui-row="' + esc(key) + '">' +
    '<div class="set-row-txt"><div class="set-row-title">' + highlightText(title, q) + '</div></div>' +
    '<div class="set-row-ctl">' + ctl + '</div>' +
  '</div>';
}
function ballPreviewHtml(style){
  var maskId = 'bs-nib-mask-' + style;
  var nib = '<svg class="bs-nib" viewBox="0 0 60 60" aria-hidden="true" focusable="false"><defs>' +
    '<mask id="' + maskId + '" maskUnits="userSpaceOnUse" x="0" y="0" width="60" height="60">' +
      '<rect x="0" y="0" width="60" height="60" fill="#fff"/>' +
      '<circle cx="30" cy="25.4" r="3.5" fill="#000"/>' +
      '<rect x="29.15" y="28.2" width="1.7" height="15.4" rx="0.85" fill="#000"/>' +
    '</mask></defs>' +
    '<path class="bs-nib-shape" d="' + BALL_NIB_PATH + '" mask="url(#' + maskId + ')"/></svg>';
  return '<span class="bs-ball" data-ball-style="' + esc(style) + '" aria-hidden="true">' +
    '<span class="bs-core">' +
      '<span class="bs-face"><span class="bs-eye"></span><span class="bs-eye"></span></span>' +
      nib +
      '<span class="bs-mark"><span class="bs-mark-back"></span><span class="bs-mark-front"></span></span>' +
      '<span class="bs-note"><span class="bs-note-line bs-note-line-1"></span><span class="bs-note-line bs-note-line-2"></span><span class="bs-note-fold"></span></span>' +
    '</span>' +
    '<span class="bs-dot"></span>' +
  '</span>';
}
function ballStyleRowHtml(){
  var cur = uiVal('ballStyle');
  if (!BALL_STYLE_STEPS.some(function(s){ return s.key === cur; })) cur = 'helper';
  var q = String(S.setQ || '').trim().toLowerCase();
  var hit = appearanceRowHit(q, 'ballStyle');
  var opts = BALL_STYLE_STEPS.map(function(step){
    var on = cur === step.key;
    var title = step.label + (step.desc ? '（' + step.desc + '）' : '');
    return '<button type="button" class="bs-opt" data-ui="ballStyle" data-val="' + esc(step.key) + '"' +
      ' data-focus-key="settings-ui-ballStyle-' + esc(step.key) + '" aria-pressed="' + on + '" title="' + esc(title) + '">' +
      '<span class="bs-prev">' + ballPreviewHtml(step.key) + '</span>' +
      '<span class="bs-name">' + highlightText(step.label, q) + '</span>' +
    '</button>';
  }).join('');
  return '<div class="set-row set-row-ball' + hit + '" data-ui-row="ballStyle">' +
    '<div class="set-row-txt"><div class="set-row-title">' + highlightText('悬浮球样式', q) + '</div></div>' +
    '<div class="set-row-ctl"><div class="bs-picker" role="group" aria-label="悬浮球样式">' + opts + '</div></div>' +
    showBallInlineHtml() +
  '</div>';
}
/* RC38：显示悬浮球作为「悬浮球样式」卡片内的开关行，不再单独成卡片。 */
function showBallInlineHtml(){
  var on = uiVal('showBall') !== false;
  var q = String(S.setQ || '').trim().toLowerCase();
  var hit = appearanceRowHit(q, 'showBall');
  return '<div class="set-row-inline set-row-toggle' + hit + '" data-ui-row="showBall">' +
    '<div class="set-row-txt"><div class="set-row-title">' + highlightText('显示悬浮球', q) + '</div></div>' +
    '<div class="set-row-ctl"><button class="toggle set-toggle" type="button" role="switch" data-ui="showBall" data-val="' + (on ? 'false' : 'true') + '" data-focus-key="settings-ui-showBall" aria-checked="' + on + '" title="' + esc(on ? '点击隐藏悬浮球' : '点击显示悬浮球') + '">' +
      '<span class="sw" aria-checked="' + on + '"></span>' + esc(on ? '已开启' : '已关闭') + '</button></div>' +
  '</div>';
}
function appearanceRowHtml(key){
  if (key === 'theme') return setRowHtml('theme', '主题', segControl('theme', THEME_STEPS));
  if (key === 'zoom') return setRowHtml('zoom', '界面缩放', segControl('zoomScale', ZOOM_STEPS));
  if (key === 'fontFamily') return setRowHtml('fontFamily', '界面字体', segControl('fontFamily', FAMILY_STEPS));
  if (key === 'fontSize') return setRowHtml('fontSize', '字号', segControl('fontSize', FONT_STEPS));
  if (key === 'density') return setRowHtml('density', '间距', segControl('density', DENSITY_STEPS));
  if (key === 'accent') return setRowHtml('accent', '强调色', segControl('accent', ACCENT_STEPS));
  if (key === 'motion') return setRowHtml('motion', '动效', segControl('motion', MOTION_STEPS));
  if (key === 'sidebarWidth') return setRowHtml('sidebarWidth', '侧栏宽度', segControl('sidebarWidth', SIDEBAR_STEPS));
  if (key === 'timeFormat') return setRowHtml('timeFormat', '时间显示', segControl('timeFormat', TIME_STEPS));
  if (key === 'timeGroup') return setRowHtml('timeGroup', '时间分组方式', segControl('timeGroup', TIME_GROUP_STEPS));
  if (key === 'cardCover') return setRowHtml('cardCover', '卡片封面', segControl('cardCover', CARD_COVER_STEPS));
  if (key === 'ballStyle') return ballStyleRowHtml();
  return '';
}
function appearancePageDef(key){
  var title = key === 'appearance' ? '外观' : ((setSectionDef(key) || {}).label || '外观');
  // RC38：显示悬浮球并入「悬浮球样式」卡片内的开关行，不再作为独立卡片输出。
  var keys = (key === 'appearance' ? SET_APPEARANCE_KEYS : [key]).filter(function(k){ return k !== 'showBall'; });
  var rows = keys.map(appearanceRowHtml).join('');
  return {
    eyebrow: '外观',
    title: title,
    appearance: true,
    body: '<div class="set-rows">' + rows + '</div>'
  };
}
function settingsFootHtml(appearance){
  if (!appearance) return '';
  var confirm = '';
  if (S.resetConfirm) {
    confirm = '<div class="set-reset-warn" data-ui-reset-confirm>' + ic('alert', 14) +
      '<span>恢复默认会重置外观 13 项设置（含悬浮球样式、显示悬浮球）。</span>' +
      '<span class="sp"></span>' +
      '<button class="btn sm" type="button" data-act="ui-reset-confirm" data-focus-key="settings-ui-reset-confirm">确认恢复</button>' +
      '<button class="btn ghost sm" type="button" data-act="ui-reset-cancel" data-focus-key="settings-ui-reset-cancel">取消</button></div>';
  }
  return '<div class="set-page-foot">' + confirm +
    (S.resetConfirm ? '' : '<span class="sp"></span><button class="btn ghost sm" type="button" data-act="ui-reset-open" data-focus-key="settings-ui-reset-open">' + ic('restore', 14) + '恢复默认</button>') +
  '</div>';
}
function settingsMenuHtml(activeKey, q){
  var out = '';
  SET_GROUPS.forEach(function(g){
    var items = SET_SECTIONS.filter(function(def){ return def.group === g.key; });
    var visible = items.filter(function(def){ return settingsMatches(def, q); });
    var groupHidden = q && visible.length === 0;
    out += '<div class="set-group-label' + (groupHidden ? ' set-group-hidden' : '') + '">' +
      '<span>' + highlightText(g.title, q) + '</span><span class="sp"></span></div>';
    items.forEach(function(def){
      var hidden = q && !settingsMatches(def, q);
      out += '<button class="setnav-i' + (hidden ? ' set-item-hidden' : '') + '" type="button" data-set="' + def.key + '"' +
        ' aria-current="' + (def.key === activeKey) + '">' + ic(def.ic, 15) +
        '<span class="lbl">' + highlightText(def.label, q) + '</span></button>';
    });
  });
  return out;
}
function settingsResolvedKey(){
  var q = String(S.setQ || '').trim().toLowerCase();
  var visible = visibleSetSections();
  var key = currentSettingsSection();
  if (q && visible.length && !visible.some(function(def){ return def.key === key; })) key = visible[0].key;
  return key;
}
function settingsPanelFor(key, q){
  var visible = visibleSetSections();
  if (q && !visible.length) {
    return {
      eyebrow: '搜索设置',
      title: '没有找到设置项',
      body: '<div class="set-empty">' + ic('search', 32) +
        '<b>没有匹配的设置</b><span>当前关键词：' + esc(S.setQ) + '</span></div>',
      appearance: false
    };
  }
  return settingsPanelHtml(key);
}
function settingsPageInner(key, q){
  var panel = settingsPanelFor(key, q);
  return '<div class="set-page" data-set-panel="' + esc(key) + '">' +
    '<header class="set-page-head">' +
      '<h1 class="set-title">' + esc(panel.title || '') + '</h1>' +
    '</header>' +
    panel.body +
    settingsFootHtml(panel.appearance) +
  '</div>';
}
function settingsView(){
  var q = String(S.setQ || '').trim().toLowerCase();
  var key = settingsResolvedKey();
  // RC23：去掉「返回应用」按钮（顶栏胶囊已有设置入口，Esc 仍可返回）；
  // 「关于」移入左侧导航「外观」分组下，页脚只留版本号。
  return '<aside class="set-side" aria-label="设置导航">' +
      '<label class="set-search">' + ic('search', 14) +
        '<input id="set-search" type="text" spellcheck="false" autocomplete="off" value="' + esc(S.setQ) + '" placeholder="搜索设置" aria-label="搜索设置">' +
      '</label>' +
      '<nav class="set-nav" id="set-nav">' + settingsMenuHtml(key, q) + '</nav>' +
      '<div class="set-side-foot">' +
        '<div class="set-side-ver">项目规范助手 v' + esc(st().version || '') + '</div>' +
      '</div>' +
    '</aside>' +
    '<main class="set-main" id="set-main">' + settingsPageInner(key, q) + '</main>';
}
var settingsHitTimer = null;
function clearSettingsHitTimer(){
  if (settingsHitTimer) { clearTimeout(settingsHitTimer); settingsHitTimer = null; }
}
/* RC36 F1：多命中时滚动到首个命中行，并在 1.8s 后清除全部命中高亮（包括悬浮球样式 + 显示悬浮球两行）。
   RC38：显示悬浮球并入悬浮球样式卡片内，改为 .set-row-inline.is-hit，选择器一并覆盖。
   P3②：每次搜索变化 / 清除搜索 / 新命中都会先取消上一次定时器，避免旧定时器提前抹掉新的高亮。 */
var SETTINGS_HIT_SEL = '.set-row.is-hit, .set-row-inline.is-hit';
function applySettingsHitScroll(rootEl){
  if (!S.pendingHitScroll) return;
  S.pendingHitScroll = false;
  clearSettingsHitTimer();
  if (!rootEl) return;
  var hits = rootEl.querySelectorAll(SETTINGS_HIT_SEL);
  if (!hits.length) return;
  try { hits[0].scrollIntoView({ block:'center' }); } catch (e) {}
  settingsHitTimer = setTimeout(function(){
    settingsHitTimer = null;
    var live = document.querySelectorAll('#settings-shell ' + SETTINGS_HIT_SEL);
    for (var i = 0; i < live.length; i++) live[i].classList.remove('is-hit');
  }, 1800);
}
/* 搜索输入只更新导航与内容，保留输入节点本身（中文输入法组合与光标不被打断）。 */
function updateSettingsContent(){
  if (!settingsShell || settingsShell.hidden) return;
  var q = String(S.setQ || '').trim().toLowerCase();
  var key = settingsResolvedKey();
  var nav = settingsShell.querySelector('.set-nav');
  if (nav) nav.innerHTML = settingsMenuHtml(key, q);
  var main = settingsShell.querySelector('.set-main');
  if (main) {
    var top = main.scrollTop;
    main.innerHTML = settingsPageInner(key, q);
    main.scrollTop = top;
    applySettingsHitScroll(main);
  }
}
function settingsPanelHtml(key){
  if (key === 'appearance') return appearancePageDef(key);
  if (key === 'plugins') return { eyebrow:'常规', title:'软件与插件', body:settingsPluginsHtml(), appearance:false };
  if (key === 'rules') return { eyebrow:'常规', title:'规则模板', body:settingsRulesHtml(), appearance:false };
  if (key === 'about') return { eyebrow:'设置', title:'关于', body:settingsAboutHtml(), appearance:false };
  return { eyebrow:'常规', title:'项目根目录', body:settingsRootHtml(), appearance:false };
}
async function setUiChoice(key, val){
  if (!S.ui || !Object.prototype.hasOwnProperty.call(UI_DEFAULTS, key)) return;
  var next = val;
  if (key === 'zoomScale' || key === 'sidebarWidth') next = Number(val);
  if (key === 'ballStyle') next = BALL_STYLE_STEPS.some(function(s){ return s.key === val; }) ? val : 'helper';
  if (key === 'showBall') next = !(val === false || val === 'false' || val === 0 || val === '0');
  S.ui[key] = next;
  if (key === 'fontSize') S.appearance.fontScale = next;
  if (key === 'density') S.appearance.density = next;
  if (key === 'timeGroup') S.wallGroup = next === 'month' ? 'month' : 'time';
  applyUi();
  render();
  try {
    var payload = {};
    payload[key] = next;
    var r = await window.api.setUiSettings(payload);
    if (r && r.ok && r.ui) S.ui = Object.assign({}, S.ui, r.ui);
    if (S.state && S.state.ui) {
      S.state.ui[key] = next;
      if (key === 'fontSize') { S.state.ui.fontScale = next; S.state.ui.fontSize = next; }
      if (key === 'density') S.state.ui.density = next;
      if (key === 'timeGroup') S.state.ui.timeGroup = next;
      if (key === 'timeGroup') S.state.ui.timeGroupExplicit = true;
    }
  } catch (e) {}
}
var UI_RESETTING = false;
async function resetUiSettings(){
  if (UI_RESETTING) return;
  UI_RESETTING = true;
  var keepNav = S.ui && S.ui.navLayout === 'side' ? 'side' : 'top';
  S.ui = Object.assign({}, UI_DEFAULTS, { navLayout: keepNav });
  S.appearance = { fontScale: S.ui.fontSize, density: S.ui.density };
  S.resetConfirm = false;
  applyUi();
  S.focusKey = 'settings-ui-reset-open';
  render();
  try {
    var resetPayload = Object.assign({}, UI_DEFAULTS);
    delete resetPayload.navLayout;
    var r = await window.api.setUiSettings(resetPayload);
    if (r && r.ok && r.ui) S.ui = Object.assign({}, S.ui, r.ui);
    if (S.state && S.state.ui) S.state.ui = Object.assign({}, S.state.ui, UI_DEFAULTS, { fontScale: S.ui.fontSize, density: S.ui.density, navLayout: keepNav });
  } catch (e) {}
  UI_RESETTING = false;
  toast('外观已恢复默认');
}
function settingsRootHtml(){
  var demo = st().demo || {};
  var confirm = S.demoConfirm
    ? '<div style="padding:12px 14px 0"><div class="ob-confirm">' + ic('alert', 14) +
        '<div><b>示例项目已存在</b><span>位置：<span class="mono">' + esc(demo.targetDir || '') + '</span>。覆盖会替换该目录下的示例内容，原内容会备份到同级目录。</span></div>' +
        '<span class="sp"></span>' +
        '<button class="btn sm" type="button" data-act="demo-overwrite">覆盖</button>' +
        '<button class="btn ghost sm" type="button" data-act="demo-cancel">取消</button></div></div>'
    : '';
  var demoDesc = demo.sourceExists
    ? '内置 ' + demo.sourceCount + ' 个示例，可复制到用户数据目录（' + esc(demo.targetDir || '') + '）'
    : '未找到内置示例资源';
  return '<section class="card">' +
    '<div class="card-h"><span class="sp"></span><div class="card-acts">' +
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
    hiddenCopiesHtml() +
    '<div class="setrules">' +
      '<div class="sr"><span class="k">命名规则</span><span class="v mono">P001_20261201_客户_项目名</span></div>' +
      '<div class="sr"><span class="k">文件夹格式</span><span class="v mono">' + esc((st().rules && st().rules.folderTemplate) || '{ID}_{DATE}_{CLIENT}_{PROJECT}') + '</span></div>' +
      '<div class="sr" data-demo-loc><span class="k">示例项目</span><span class="v">' + demoDesc + '</span></div>' +
    '</div>' +
  '</section>';
}
function copyLabel(p){
  var root = normPathKey(st().root || '');
  return root && normPathKey(p).indexOf(root + String.fromCharCode(92)) === 0 ? String(p).slice(root.length + 1) : String(p);
}
function hiddenCopiesHtml(){
  var list = st().hiddenCopies || [];
  if (!list.length) return '';
  return '<div class="formrow hidden-copies"><div class="k">已隐藏的副本</div><div class="formctl hidden-copies-list">' +
    list.map(function(h){
      return '<div class="hidden-copy" data-copy="' + esc(h.path) + '">' +
        '<div class="hidden-copy-txt"><span class="mono" title="' + esc(h.path) + '">' + esc(copyLabel(h.path)) + '</span>' +
        '<span class="hidden-copy-sub" title="' + esc(h.primaryPath) + '">与当前显示的 ' + esc(copyLabel(h.primaryPath)) + ' 内容相同</span></div>' +
        '<button class="btn ghost sm" type="button" data-act="open-folder" data-path="' + esc(h.path) + '">打开文件夹</button>' +
        '<button class="btn sm" type="button" data-act="show-copy" data-path="' + esc(h.path) + '">改为显示这一份</button></div>';
    }).join('') + '</div></div>';
}
async function showHiddenCopy(p){
  var r = await window.api.setProjectPrimary(p);
  if (!r || !r.ok) { toast((r && r.error) || '切换失败', true); return; }
  S.state = r.state;
  if (S.detailPath && !projectByPath(S.detailPath)) {
    var np = projectByPath(p);
    S.detail = null;
    S.detailId = np ? np.id : null;
    S.detailPath = np ? np.path : null;
  }
  render();
  toast('已切换显示的副本');
}
/* RC18：「默认值」从设置移到主界面「全部项目」页头，弹窗编辑。 */
function defaultsModalHtml(){
  var cfg = st().config || {};
  var author = cfg.defaultAuthor || '';
  var res = cfg.defaultResolution || '1080p';
  var opts = ((st().rules && st().rules.defaultResolutions) || ['1080p','4K','1080x1920','2K']).slice();
  if (res && opts.indexOf(res) < 0) opts.unshift(res);
  return '<div class="modal-layer" id="defaults-modal">' +
    '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="defaults-title">' +
      '<div class="modal-h"><div class="modal-h-txt">' +
        '<div class="modal-title" id="defaults-title">默认值</div>' +
        '<div class="modal-desc">新建与工程改名时自动填入的署名与分辨率；保存后立即生效，行为与之前一致。</div>' +
      '</div><button class="iconbtn modal-close" type="button" data-act="defaults-cancel" aria-label="关闭">' + ic('close', 14) + '</button></div>' +
      '<div class="modal-b">' +
        '<div class="modal-row"><span class="k">默认制作人</span>' +
          '<input class="input" id="set-author" type="text" maxlength="40" spellcheck="false" placeholder="例如：凯文" value="' + esc(author) + '"></div>' +
        '<div class="modal-row"><span class="k">默认分辨率</span>' +
          '<select class="input" id="set-resolution">' + opts.map(function(o){
            return '<option value="' + esc(o) + '"' + (res === o ? ' selected' : '') + '>' + esc(o) + '</option>';
          }).join('') + '</select></div>' +
      '</div>' +
      '<div class="modal-f"><span class="sp"></span>' +
        '<button class="btn ghost sm" type="button" data-act="defaults-cancel">取消</button>' +
        '<button class="btn primary sm" type="button" data-act="defaults-save">' + ic('check', 14) + '保存</button>' +
      '</div>' +
    '</div></div>';
}
function openDefaultsModal(){
  closeDefaultsModal();
  document.body.insertAdjacentHTML('beforeend', defaultsModalHtml());
  var input = document.getElementById('set-author');
  if (input) { input.focus(); try { input.select(); } catch (e) {} }
}
function closeDefaultsModal(){
  var el = document.getElementById('defaults-modal');
  if (el) el.remove();
}
function defaultsModalOpen(){ return !!document.getElementById('defaults-modal'); }

/* =====================================================================
   RC23：按模板新建项目
   入口：全部项目页头工具条 / 空状态。目录模板、编号规则与命名规则全部来自
   主进程 rules.json（与扫描、结构检查共用同一份），不在渲染层另造一套。
   ===================================================================== */
function newProjectModalOpen(){ return !!document.getElementById('new-project-modal'); }
function newProjectModalHtml(){
  return '<div class="modal-layer" id="new-project-modal">' +
    '<div class="modal np-modal" role="dialog" aria-modal="true" aria-labelledby="np-title">' +
      '<div class="modal-h"><div class="modal-h-txt">' +
        '<div class="modal-title" id="np-title">新建项目</div>' +
        '<div class="modal-desc">按现有命名规则在项目根目录下创建项目文件夹与标准目录；不会覆盖已有文件夹。</div>' +
      '</div><button class="iconbtn modal-close" type="button" data-act="new-project-cancel" aria-label="关闭">' + ic('close', 14) + '</button></div>' +
      '<div class="modal-b">' +
        '<div class="modal-row"><span class="k">项目编号</span><div class="np-field">' +
          '<input class="input mono" id="np-id" type="text" maxlength="16" spellcheck="false" autocomplete="off" placeholder="P009">' +
          '<div class="np-hint" id="np-hint-id"></div></div></div>' +
        '<div class="modal-row"><span class="k">项目名称</span><div class="np-field">' +
          '<input class="input" id="np-name" type="text" maxlength="60" spellcheck="false" autocomplete="off" placeholder="例如：产品形象片">' +
          '<div class="np-hint" id="np-hint-name"></div></div></div>' +
        '<div class="modal-row"><span class="k">客户</span><div class="np-field">' +
          '<input class="input" id="np-client" type="text" maxlength="40" spellcheck="false" autocomplete="off" placeholder="例如：云图科技">' +
          '<div class="np-hint" id="np-hint-client"></div></div></div>' +
        '<div class="modal-row"><span class="k">项目根目录</span><div class="pathinput" id="np-root" title=""><span>读取中…</span></div></div>' +
        '<div class="np-preview">' +
          '<div class="np-preview-k">将创建</div>' +
          '<div class="np-folder mono" id="np-folder">—</div>' +
          '<div class="np-path mono" id="np-path">—</div>' +
        '</div>' +
        '<div class="np-dirs-head"><span>标准目录</span><span class="np-dirs-meta" id="np-dirs-meta"></span></div>' +
        '<div class="np-dirs" id="np-dirs"></div>' +
        '<div class="np-error" id="np-error" hidden></div>' +
      '</div>' +
      '<div class="modal-f"><span class="sp"></span>' +
        '<button class="btn ghost sm" type="button" data-act="new-project-cancel">取消</button>' +
        '<button class="btn primary sm" id="np-create" type="button" data-act="new-project-create" disabled>新建项目</button>' +
      '</div>' +
    '</div></div>';
}
function npEl(id){ return document.getElementById(id); }
function npVal(id){ var el = npEl(id); return el ? el.value : ''; }
function setNewProjectError(msg){
  S.newProj.error = msg || '';
  var el = npEl('np-error');
  if (!el) return;
  el.textContent = msg || '';
  el.hidden = !msg;
}
function closeNewProjectModal(){
  var el = npEl('new-project-modal');
  if (el) el.remove();
  S.newProj = { open:false, busy:false, info:null, preview:null, token:0, error:'' };
}
async function openNewProjectModal(){
  if (newProjectModalOpen()) return;
  S.newProj = { open:true, busy:false, info:null, preview:null, token:0, error:'' };
  document.body.insertAdjacentHTML('beforeend', newProjectModalHtml());
  var nameInput = npEl('np-name');
  if (nameInput) nameInput.focus();
  var info = null;
  try { info = await window.api.getCreateProjectInfo(); } catch (e) { info = { ok:false, error:String(e && e.message || e) }; }
  if (!newProjectModalOpen()) return;
  if (!info || !info.ok) {
    setNewProjectError('无法读取项目根目录：' + ((info && info.error) || '未知错误'));
    return;
  }
  S.newProj.info = info;
  var rootEl = npEl('np-root');
  if (rootEl) {
    rootEl.innerHTML = ic('folder', 13) + '<span>' + esc(info.root || '（未配置项目根目录）') + '</span>';
    rootEl.title = info.root || '';
  }
  var idInput = npEl('np-id');
  if (idInput && !idInput.value) idInput.value = info.suggestedId || '';
  var meta = npEl('np-dirs-meta');
  if (meta) meta.textContent = '共 ' + (info.topDirs || []).length + ' 个标准目录 · ' + (info.leafCount || 0) + ' 个子目录';
  var dirsEl = npEl('np-dirs');
  if (dirsEl) {
    dirsEl.innerHTML = (info.topDirs || []).map(function(d){
      return '<span class="np-dir mono">' + esc(d) + '</span>';
    }).join('');
  }
  if (!info.rootExists) {
    setNewProjectError('项目根目录不存在或不可访问，请先在 设置 → 项目根目录 里选择有效目录。');
  }
  refreshNewProjectPreview();
}
var npPreviewTimer = null;
function scheduleNewProjectPreview(){
  clearTimeout(npPreviewTimer);
  npPreviewTimer = setTimeout(function(){ refreshNewProjectPreview(); }, 120);
}
async function refreshNewProjectPreview(){
  if (!newProjectModalOpen()) return;
  var token = ++S.newProj.token;
  var payload = { id: npVal('np-id'), name: npVal('np-name'), client: npVal('np-client') };
  var r = null;
  try { r = await window.api.previewProjectCreate(payload); } catch (e) { r = { ok:false, error:String(e && e.message || e) }; }
  if (!newProjectModalOpen() || token !== S.newProj.token) return;
  if (!r || !r.ok) { setNewProjectError('预览失败：' + ((r && r.error) || '未知错误')); return; }
  S.newProj.preview = r;
  var hint = function(id, msg){ var el = npEl(id); if (el) { el.textContent = msg || ''; el.classList.toggle('on', !!msg); } };
  var errs = r.errors || {};
  // 未开始输入时不提前报「请输入」类错误，只显示格式 / 重复类错误。
  hint('np-hint-id', payload.id ? (errs.id || '') : '');
  hint('np-hint-name', payload.name ? (errs.name || '') : '');
  hint('np-hint-client', payload.client ? (errs.client || '') : '');
  var folderEl = npEl('np-folder');
  var pathEl = npEl('np-path');
  if (folderEl) folderEl.textContent = r.folderName || '—';
  if (pathEl) pathEl.textContent = r.path || '—';
  if (pathEl) pathEl.title = r.path || '';
  var btn = npEl('np-create');
  if (btn) btn.disabled = !!S.newProj.busy || !r.canCreate;
  // 字段级错误已在输入框下方就近提示，底部只显示根目录 / 路径 / 创建类错误，避免重复与未输入先报错。
  var fieldErr = errs.id || errs.name || errs.client || '';
  if (r.rootExists === false) setNewProjectError('项目根目录不存在或不可访问，请先在 设置 → 项目根目录 里选择有效目录。');
  else if (r.error && !fieldErr) setNewProjectError(r.error);
  else setNewProjectError('');
}
async function submitNewProject(){
  if (S.newProj.busy || !newProjectModalOpen()) return;
  S.newProj.busy = true;
  setNewProjectError('');
  var btn = npEl('np-create');
  if (btn) { btn.disabled = true; btn.textContent = '创建中…'; }
  var payload = { id: npVal('np-id'), name: npVal('np-name'), client: npVal('np-client') };
  var r = null;
  try { r = await window.api.createProject(payload); } catch (e) { r = { ok:false, error:String(e && e.message || e) }; }
  S.newProj.busy = false;
  if (!r || !r.ok) {
    if (btn) { btn.disabled = false; btn.textContent = '新建项目'; }
    setNewProjectError((r && r.error) || '创建失败：未知错误');
    var field = r && r.field;
    if (field === 'id' || field === 'name' || field === 'client') {
      var input = npEl('np-' + field);
      if (input) input.focus();
    }
    refreshNewProjectPreview();
    return;
  }
  closeNewProjectModal();
  toast('已创建项目 ' + r.id + ' · ' + r.folderName);
  await loadState({ keepOnboarding:true });
  var p = projectById(r.id);
  // 新建项目属于明确的创建并进入操作，沿用原行为同时设为当前激活。
  if (p) await openProject(p.id, { activate: true });
  else render();
}
function pluginGroups(){
  var pl = st().plugins || {};
  var groups = Array.isArray(pl.groups) ? pl.groups : [];
  // RC22：Premiere Pro 没有部署插件，但同样属于本机软件，展示真实图标与检测状态。
  if (!groups.some(function(g){ return g.app === 'PR'; })) {
    var pr = S.softwareIcons && S.softwareIcons.sources && S.softwareIcons.sources.PR;
    groups = groups.concat([{ app:'PR', label:'Premiere Pro', targets:[], detected:!!pr, noPlugin:true }]);
  }
  return groups;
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
  var m = String(name || '').match(/(\d+\.\d+|R\d+|\d{4})/i);
  return m ? m[1] : String(name || '');
}
function pluginBlockLogHtml(app, label){
  if (S.pluginBusy) {
    return '<div class="plugin-log"><div><span class="pill blank">进行中</span><span>正在部署 ' + esc(label || app || '') + '…</span></div></div>';
  }
  var results = (S.pluginResults && S.pluginResults.results) || [];
  var mine = results.filter(function(r){ return r.app === app || (label && r.appLabel === label); });
  if (!mine.length) {
    return '<div class="plugin-log"><div><span class="pill blank">部署记录</span><span>本次启动还没有该软件的部署记录</span></div></div>';
  }
  return '<div class="plugin-log">' + mine.map(function(r){
    var ok = r.status === 'ok';
    var skip = r.status === 'skipped';
    var labelText = ok ? '成功' : skip ? '跳过' : (r.status === 'cancelled' ? '已取消' : '失败');
    return '<div><span class="pill ' + (ok ? 'ok' : skip ? 'blank' : 'miss') + '">' + labelText + '</span>' +
      '<span>' + esc(r.name || '') + '</span><span class="pl-meta">' + esc(r.message || '') + '</span></div>';
  }).join('') + '</div>';
}
function softwareIcon(app){
  var si = S.softwareIcons;
  if (si && si.icons && si.icons[app] && si.icons[app].dataUrl) return si.icons[app].dataUrl;
  return '';
}
function pluginIconSrc(app){
  var native = softwareIcon(app);
  if (native) return native;
  if (app === 'AE') return 'icons/ae.svg';
  if (app === 'C4D') return 'icons/c4d.svg';
  if (app === 'Blender') return 'icons/blender.svg';
  if (app === 'PR') return 'icons/pr.svg';
  return '';
}
function pluginIconSource(app){
  return softwareIcon(app) ? 'native' : 'bundled';
}
function pluginIconFallbackReason(app){
  var si = S.softwareIcons;
  if (!si) return '图标尚未读取';
  var list = si.fallbacks || [];
  for (var i = 0; i < list.length; i++) if (list[i].app === app) return list[i].reason || '回退';
  if (!si.ok) return si.error || '读取失败';
  return '未找到安装路径';
}
async function loadSoftwareIcons(force){
  if (!window.api || typeof window.api.getSoftwareIcons !== 'function') return null;
  try {
    var r = await window.api.getSoftwareIcons({ force: !!force });
    S.softwareIcons = r || { ok:false, icons:{}, fallbacks:[] };
  } catch (e) {
    S.softwareIcons = { ok:false, error:String(e && e.message || e), icons:{}, fallbacks:[] };
  }
  // RC23：最近改动 / 详情 / 全部项目也使用真实软件图标，读取完成后重绘一次。
  if (S.page === 'settings') {
    if (S.setting === 'plugins') render();
  } else if (!S.obOpen && S.state) {
    renderPreservingDrafts();
  }
  return S.softwareIcons;
}
function pluginStatusClass(t){
  if (t.status === 'current') return 'ok';
  if (t.status === 'outdated') return 'warn';
  return 'blank';
}
function pluginRowHtml(t){
  // 旧版 C4D 的 target.version 可能为空（如 R25），优先用检测值，其次从名称解析。
  var ver = t.version || pluginVersion(t.name);
  var p = t.installPath || t.targetDir || '';
  var openPath = t.openPath || '';
  var openAct = t.openKind === 'file' ? 'show-in-folder' : 'open-folder';
  var openBtn = openPath
    ? '<button class="btn ghost sm popen" type="button" data-act="' + openAct + '" data-path="' + esc(openPath) + '" aria-label="在文件夹中显示" title="在文件夹中显示">' + ic('folderOpen', 14) + '</button>'
    : '<button class="btn ghost sm popen" type="button" disabled aria-label="在文件夹中显示" title="未找到可定位的目录">' + ic('folderOpen', 14) + '</button>';
  return '<div class="ptarget" data-plugin-id="' + esc(t.id) + '" data-plugin-status="' + esc(t.status) + '" data-plugin-version="' + esc(ver) + '">' +
    '<span class="pver" title="' + esc(t.name || ver) + '">' + esc(ver) + '</span>' +
    '<span class="ppath" title="' + esc(p) + '">' + esc(p) + '</span>' +
    '<span class="pill ' + pluginStatusClass(t) + '">' + esc(pluginStatusText(t)) + '</span>' +
    '<button class="btn sm pdeploy" type="button" data-act="deploy-one" data-deploy-id="' + esc(t.id) + '"' +
      (S.pluginBusy ? ' disabled' : '') + ' title="' + esc(t.name || '') + '">' + esc(pluginStatusLabel(t)) + '</button>' +
    openBtn +
  '</div>';
}
function settingsPluginsHtml(){
  var pl = st().plugins || {};
  var groups = pluginGroups();
  var override = pl.overrideEnabled
    ? '<div class="notice info" style="margin:0 0 12px">' + ic('info', 14) + '<span>测试重定向模式：所有部署目标写入 <b class="mono">' + esc(pl.override) + '</b>，不会触碰真实软件安装目录。</span></div>'
    : '';
  var autoSyncNotices = (S.pluginAutoSync && Array.isArray(S.pluginAutoSync.notices)) ? S.pluginAutoSync.notices : [];
  var autoSyncHtml = autoSyncNotices.length
    ? autoSyncNotices.map(function(n){
        return '<div class="notice info" style="margin:0 0 12px" data-plugin-autosync="' + esc(n.code || '') + '">' + ic('info', 14) + '<span>' + esc(n.text || '') + '</span></div>';
      }).join('')
    : '';
  var cards = groups.map(function(g){
    var detected = !!g.detected;
    var targets = g.targets || [];
    var noPlugin = !!g.noPlugin;
    var deployed = !noPlugin && detected && targets.some(function(t){ return t.status === 'current'; });
    var rows;
    if (noPlugin) {
      rows = '<div class="ptarget is-empty"><span class="ppath">Premiere Pro 工程文件由软件直接打开，无需部署插件</span></div>';
    } else {
      rows = targets.length
        ? targets.map(pluginRowHtml).join('')
        : '<div class="ptarget is-empty"><span class="ppath">未检测到 ' + esc(g.label) + ' 的安装目录</span><span class="sp"></span>' +
            '<button class="btn ghost sm" type="button" data-act="rescan-plugins" data-key="rescan-plugins">重新检测</button>' +
            '<button class="btn ghost sm" type="button" data-act="plugin-help">说明</button></div>';
    }
    var icon = pluginIconSrc(g.app);
    var iconSource = pluginIconSource(g.app);
    var iconNative = S.softwareIcons && S.softwareIcons.icons && S.softwareIcons.icons[g.app];
    var iconTitle = iconNative ? iconNative.path : ('随包 SVG（' + pluginIconFallbackReason(g.app) + '）');
    var statusText = noPlugin ? (detected ? '无需插件' : '未检测到安装') : (deployed ? '已部署' : '未部署');
    var statusClass = noPlugin ? (detected ? 'ok' : 'blank') : (deployed ? 'ok' : 'blank');
    var sub = pluginSub(g.app) + ' · 检测状态：' + (detected ? '已检测到安装目录' : '未检测到安装目录');
    return '<div class="plugin" data-plugin-group="' + esc(g.app || g.label) + '">' +
      '<div class="plugin-top">' +
        (icon ? '<img class="plugin-logo" src="' + esc(icon) + '" alt="' + esc(g.label) + '" width="28" height="28" data-icon-app="' + esc(g.app) + '" data-icon-source="' + iconSource + '" title="' + esc(iconTitle) + '">' : '') +
        '<div><h3>' + esc(g.label) + '</h3><div class="sub">' + esc(sub) + '</div></div>' +
        '<span class="sp"></span><span class="pill ' + statusClass + '">' + statusText + '</span></div>' +
      '<div class="ptargets">' + rows + '</div>' +
      (noPlugin ? '' : pluginBlockLogHtml(g.app, g.label)) +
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
    logHtml = '<div class="deploylog"><div><span class="pill blank">尚未部署</span><span>本次启动还没有执行部署</span></div></div>';
  }

  return '<section class="plugins-shell" data-plugin-card>' +
    '<div class="plugins-head"><div class="card-acts">' +
        '<button class="btn ghost sm" type="button" data-act="rescan-plugins" data-key="rescan-plugins"' + (S.pluginBusy ? ' disabled' : '') + '>' + ic('refresh', 14) + '重新检测</button>' +
        '<button class="btn primary sm" type="button" data-act="deploy-all" data-key="deploy-all"' + (S.pluginBusy ? ' disabled' : '') + '>' + ic('check', 14) + (S.pluginBusy ? '部署中…' : '一键部署全部') + '</button>' +
      '</div></div>' +
    override +
    autoSyncHtml +
    '<div class="plugins">' + (cards || '<div class="notice info">' + ic('info', 14) + '<span>未检测到可部署的软件。</span></div>') + '</div>' +
  '</section>' +
  '<section class="card">' +
    '<div class="card-h"><div><div class="card-title">部署记录</div></div></div>' +
    logHtml +
  '</section>';
}
function pluginSub(app){
  if (app === 'AE') return 'ExtendScript 面板';
  if (app === 'C4D') return 'Python 3 脚本面板';
  if (app === 'Blender') return 'Python 插件';
  if (app === 'PR') return '工程文件直接打开 · 无需插件';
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
function namingModeState(){
  var c = (S.state && S.state.config) || {};
  return {
    engineering: c.namingModeEngineering === 'standard' ? 'standard' : 'simple',
    output: c.namingModeOutput === 'standard' ? 'standard' : 'simple'
  };
}
function namingModeCurrentText(mode){
  return mode === 'standard' ? '标准（按 rules.json 模板）' : '简洁（内容名_MMDD[_序号]）';
}
function settingsNamingModeHtml(){
  var modes = namingModeState();
  function modeButtons(kind){
    var mode = modes[kind];
    return function(val, label){
      return '<button type="button" data-act="set-naming-mode" data-kind="' + kind + '" data-val="' + val + '" data-focus-key="settings-naming-' + kind + '-' + val + '" aria-pressed="' + (mode === val ? 'true' : 'false') + '">' + label + '</button>';
    };
  }
  function modeRow(kind, key, label){
    var mode = modes[kind];
    var btn = modeButtons(kind);
    return '<div class="formrow" data-naming-row="' + key + '">' +
      '<div class="k">' + label + '</div>' +
      '<div class="formctl">' +
        '<div class="seg" role="group" aria-label="' + label + '" data-naming-mode-group="' + kind + '">' + btn('simple', '简洁（默认）') + btn('standard', '标准') + '</div>' +
        '<span class="muted" style="font-size:var(--fs-xs2);width:100%" data-naming-mode-current="' + kind + '">当前生效：' + namingModeCurrentText(mode) + '</span>' +
      '</div>' +
    '</div>';
  }
  return '<section class="card" data-naming-mode-card>' +
    '<div class="card-h"><div><div class="card-title">命名模式</div></div></div>' +
    modeRow('engineering', 'namingModeEngineering', '工程命名') +
    modeRow('output', 'namingModeOutput', '产出命名') +
  '</section>';
}
async function setNamingModeChoice(kind, next){
  if (kind !== 'engineering' && kind !== 'output') return;
  var mode = next === 'standard' ? 'standard' : 'simple';
  if (S.namingSaving) return;
  S.namingSaving = true;
  var r = null;
  try { r = await window.api.setNamingMode(kind, mode); }
  catch (e) { r = { ok:false, error: String(e && e.message || e) }; }
  S.namingSaving = false;
  if (!r || !r.ok) {
    toast((kind === 'output' ? '保存产出命名失败：' : '保存工程命名失败：') + ((r && r.error) || '未知错误'), true);
    return;
  }
  var applied = r.namingMode === 'standard' ? 'standard' : 'simple';
  var key = kind === 'output' ? 'namingModeOutput' : 'namingModeEngineering';
  if (S.state) {
    S.state.config = Object.assign({}, S.state.config || {});
    S.state.config[key] = applied;
  }
  S.focusKey = 'settings-naming-' + kind + '-' + applied;
  render();
  var label = kind === 'output' ? '产出命名' : '工程命名';
  toast(label + (applied === 'standard' ? '已切换为标准：按 rules.json 模板生成' : '已切换为简洁：内容名_MMDD[_序号]'));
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
    ['文件夹格式', r.folderTemplate || '{ID}_{DATE}_{CLIENT}_{PROJECT}', 'mono'],
    ['项目编号', (r.idPrefix || 'P') + ' + ' + (r.idDigits || 3) + ' 位数字', 'mono'],
    ['标准目录', ((r.folders || []).length) + ' 个', ''],
    ['草稿目录', r.draftFolderName || '00_测试草稿', 'mono'],
    ['扫描目录', scanText || '—', 'mono'],
    ['命名模板', ((r.namingRules || []).length) + ' 套（工程 / 成片 / AI 素材 / 文档）', '']
  ];
  return settingsNamingModeHtml() +
    '<section class="card">' +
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
/* 后台驻留与快速打开（config.json 顶层字段，默认关闭到托盘 + 全局快捷键均开启）。 */
function desktopState(){
  var s0 = st();
  var d = s0.desktop || {};
  var c = s0.config || {};
  return {
    closeToTray: typeof d.closeToTray === 'boolean' ? d.closeToTray : (c.closeToTray !== false),
    globalShortcut: typeof d.globalShortcut === 'boolean' ? d.globalShortcut : (c.globalShortcut !== false),
    trayHintShown: typeof d.trayHintShown === 'boolean' ? d.trayHintShown : !!c.trayHintShown,
    shortcutLabel: d.shortcutLabel || 'Ctrl+Alt+P',
    shortcutAccelerator: d.shortcutAccelerator || '',
    shortcutConfiguredLabel: d.shortcutConfiguredLabel || d.shortcutLabel || 'Ctrl+Alt+P',
    shortcutConfiguredAccelerator: d.shortcutConfiguredAccelerator || d.quickOpenShortcut || d.shortcutAccelerator || '',
    defaultShortcutAccelerator: d.defaultShortcutAccelerator || 'CommandOrControl+Alt+P',
    defaultShortcutLabel: d.defaultShortcutLabel || 'Ctrl+Alt+P',
    shortcutConfigInvalid: !!d.shortcutConfigInvalid,
    shortcutCaptureActive: !!d.shortcutCaptureActive,
    shortcutRegistered: typeof d.shortcutRegistered === 'boolean' ? d.shortcutRegistered : false,
    shortcutError: d.shortcutError || '',
    shortcutNotice: d.shortcutNotice || '',
    trayCreated: d.trayCreated !== false,
    platform: d.platform || ''
  };
}
function shortcutAccelLabel(accel, platform){
  var mod = window.PstShortcutAccel;
  if (mod && typeof mod.acceleratorLabel === 'function') return mod.acceleratorLabel(accel, platform || '');
  return String(accel || '');
}
function desktopToggleHtml(act, checked, labelOn, labelOff){
  return '<button class="toggle" type="button" role="switch" data-act="' + esc(act) + '" data-focus-key="settings-desktop-' + esc(act) + '" aria-checked="' + (checked ? 'true' : 'false') + '">' +
    '<span class="sw" aria-checked="' + (checked ? 'true' : 'false') + '"></span>' +
    '<span>' + esc(checked ? labelOn : labelOff) + '</span>' +
  '</button>';
}
function desktopSettingsCardHtml(){
  var d = desktopState();
  var label = d.shortcutLabel || 'Ctrl+Alt+P';
  var configuredLabel = d.shortcutConfiguredLabel || label;
  var configuredAccel = d.shortcutConfiguredAccelerator || '';
  var defaultAccel = d.defaultShortcutAccelerator || 'CommandOrControl+Alt+P';
  var defaultLabel = d.defaultShortcutLabel || shortcutAccelLabel(defaultAccel, d.platform) || 'Ctrl+Alt+P';
  var recording = !!S.shortcutRecording;
  var saving = !!S.shortcutSaving;
  var statusKey = recording ? 'recording' : (d.globalShortcut ? (d.shortcutRegistered ? 'registered' : 'failed') : 'off');
  var statusCls = statusKey === 'registered' ? 'ok' : (statusKey === 'failed' ? 'miss' : 'blank');
  var statusText = statusKey === 'recording' ? '录制中' : (statusKey === 'registered' ? '已注册' : (statusKey === 'failed' ? '注册失败' : '已关闭'));
  var shortcutNote = '';
  if (d.globalShortcut && !d.shortcutRegistered && d.shortcutError) {
    shortcutNote = '<span class="muted" style="font-size:var(--fs-xs2);width:100%">' + esc(d.shortcutError) + '</span>';
  } else if (d.globalShortcut && d.shortcutRegistered && d.shortcutNotice) {
    shortcutNote = '<span class="muted" style="font-size:var(--fs-xs2);width:100%;color:var(--warn,inherit)" data-shortcut-notice>' + esc(d.shortcutNotice) + '</span>';
  }
  var configuredLine = '<span class="muted" style="font-size:var(--fs-xs2);width:100%" data-shortcut-configured>' +
    (configuredLabel !== label
      ? '已配置快捷键：' + esc(configuredLabel) + '；当前实际生效：' + esc(label)
      : '已配置快捷键：' + esc(configuredLabel)) +
  '</span>';
  var recordHint = recording
    ? '<span class="shortcut-rec-hint" data-shortcut-record-hint role="status" aria-live="assertive">' +
        (S.shortcutPreview ? '当前按下：' + esc(S.shortcutPreview) + ' — ' : '') +
        '请按下新的组合键…（Esc 取消）' +
      '</span>'
    : '';
  var feedback = S.shortcutFeedback && S.shortcutFeedback.text
    ? '<div class="notice ' + (S.shortcutFeedback.kind === 'err' ? 'err' : 'ok') + '" data-shortcut-feedback="' + esc(S.shortcutFeedback.kind || 'ok') + '" role="status" aria-live="polite">' +
        ic(S.shortcutFeedback.kind === 'err' ? 'alert' : 'check', 14) + '<span>' + esc(S.shortcutFeedback.text) + '</span>' +
      '</div>'
    : '';
  var isDefault = !d.shortcutConfigInvalid && (configuredAccel === defaultAccel || configuredLabel === defaultLabel);
  var recordCls = recording ? 'btn primary sm' : 'btn sm';
  var trayNote = d.trayCreated ? '' : '<span class="pill miss">托盘不可用</span>';
  return '<section class="card" data-desktop-settings>' +
    '<div class="card-h"><div><div class="card-title">后台与快速打开</div></div>' + trayNote + '</div>' +
    '<div class="formrow" data-desktop-row="closeToTray">' +
      '<div class="k">关闭按钮最小化到托盘</div>' +
      '<div class="formctl">' +
        desktopToggleHtml('toggle-close-to-tray', d.closeToTray, '已开启', '已关闭') +
      '</div>' +
    '</div>' +
    '<div class="formrow" data-desktop-row="globalShortcut">' +
      '<div class="k">全局快捷键</div>' +
      '<div class="formctl">' +
        '<span class="pathinput desktop-key' + (recording ? ' is-recording' : '') + '" data-shortcut-label data-shortcut-accelerator="' + esc(d.shortcutAccelerator || configuredAccel) + '">' + ic('brand', 13) + '<span>' + esc(label) + '</span></span>' +
        '<button class="' + recordCls + '" type="button" data-act="shortcut-record" data-focus-key="settings-desktop-shortcut-record" aria-pressed="' + (recording ? 'true' : 'false') + '"' + (saving ? ' disabled' : '') + '>' + esc(recording ? '录制中…（Esc 取消）' : (saving ? '正在应用…' : '修改快捷键')) + '</button>' +
        '<button class="btn ghost sm" type="button" data-act="shortcut-reset" data-focus-key="settings-desktop-shortcut-reset"' + ((isDefault && !recording && !saving) ? ' disabled' : '') + '>恢复默认</button>' +
        desktopToggleHtml('toggle-global-shortcut', d.globalShortcut, '已开启', '已关闭') +
        '<span class="pill ' + statusCls + '" data-shortcut-status="' + statusKey + '">' + statusText + '</span>' +
        recordHint +
        feedback +
        shortcutNote +
        configuredLine +
      '</div>' +
    '</div>' +
  '</section>';
}
async function setDesktopChoice(key, next){
  if (key !== 'closeToTray' && key !== 'globalShortcut') return;
  S.shortcutFeedback = null;
  var payload = {};
  payload[key] = !!next;
  var r = null;
  try { r = await window.api.setDesktopSettings(payload); }
  catch (e) { r = { ok:false, error: String(e && e.message || e) }; }
  if (!r || !r.ok) {
    toast('保存设置失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  if (S.state) {
    if (r.desktop) S.state.desktop = r.desktop;
    S.state.config = Object.assign({}, S.state.config || {});
    if (key === 'closeToTray') S.state.config.closeToTray = !!next;
    if (key === 'globalShortcut') S.state.config.globalShortcut = !!next;
  }
  render();
  if (key === 'closeToTray') toast(next ? '关闭窗口将隐藏到系统托盘并在后台运行' : '关闭窗口将直接退出程序');
  else if (!next) toast('全局快捷键已关闭');
  else if (r.desktop && r.desktop.shortcutRegistered === false) toast('全局快捷键注册失败：' + (r.desktop.shortcutError || '可能已被其他程序占用'), true);
  else toast('全局快捷键已开启：' + ((r.desktop && r.desktop.shortcutLabel) || 'Ctrl+Alt+P'));
}
/* ---------- 全局快捷键录制 / 恢复默认 ---------- */
var shortcutStarting = false;
var shortcutCanceling = false;
function setShortcutFeedback(kind, text){
  S.shortcutFeedback = text ? { kind: kind || 'ok', text: String(text) } : null;
}
function focusShortcutControl(sel){
  setTimeout(function(){
    var el = document.querySelector(sel);
    if (el && typeof el.focus === 'function') {
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    }
  }, 0);
}
async function startShortcutRecording(){
  if (S.shortcutRecording || S.shortcutSaving || shortcutStarting) return;
  shortcutStarting = true;
  setShortcutFeedback(null);
  S.shortcutPreview = '';
  var r = null;
  try { r = await window.api.beginShortcutCapture(); }
  catch (e) { r = { ok:false, error: String(e && e.message || e) }; }
  shortcutStarting = false;
  if (!r || !r.ok) {
    setShortcutFeedback('err', '无法进入录制：' + ((r && r.error) || '未知错误'));
    render();
    toast('无法进入录制状态，请重试', true);
    return;
  }
  if (S.state && r.desktop) S.state.desktop = r.desktop;
  S.shortcutRecording = true;
  S.shortcutSaving = false;
  render();
  focusShortcutControl('[data-act="shortcut-record"]');
}
async function cancelShortcutRecording(opts){
  if (!S.shortcutRecording || shortcutCanceling) return;
  if (S.shortcutSaving) return;
  shortcutCanceling = true;
  S.shortcutRecording = false;
  S.shortcutPreview = '';
  var r = null;
  try { r = await window.api.endShortcutCapture(); }
  catch (e) { r = null; }
  if (!r || !r.ok) {
    try {
      var st = await window.api.getDesktopState();
      if (st && st.ok && st.desktop && S.state) S.state.desktop = st.desktop;
    } catch (e2) {}
  } else if (r.desktop && S.state) {
    S.state.desktop = r.desktop;
  }
  shortcutCanceling = false;
  if (!opts || !opts.silent) {
    setShortcutFeedback('ok', '已取消录制，当前快捷键保持不变');
    render();
    focusShortcutControl('[data-act="shortcut-record"]');
    toast('已取消录制快捷键');
  } else {
    render();
  }
}
async function submitRecordedShortcut(accel){
  if (!S.shortcutRecording || S.shortcutSaving) return;
  S.shortcutSaving = true;
  S.shortcutPreview = '';
  var r = null;
  var ipcError = '';
  try { r = await window.api.setDesktopSettings({ quickOpenShortcut: accel }); }
  catch (e) { r = null; ipcError = String(e && e.message || e); }
  if (!r) {
    // IPC 异常时兜底结束录制态，确保主进程恢复原快捷键。
    try {
      var endRes = await window.api.endShortcutCapture();
      if (endRes && endRes.ok && endRes.desktop && S.state) S.state.desktop = endRes.desktop;
    } catch (e2) {}
    if (!ipcError) ipcError = '快捷键设置失败';
  }
  S.shortcutSaving = false;
  S.shortcutRecording = false;
  if (r && r.desktop && S.state) {
    S.state.desktop = r.desktop;
    if (r.ok) {
      S.state.config = Object.assign({}, S.state.config || {});
      S.state.config.quickOpenShortcut = r.desktop.quickOpenShortcut || accel;
    }
  }
  if (r && r.ok) {
    var lbl = shortcutAccelLabel(r.accelerator || accel, desktopState().platform);
    var activeNow = !!(r.desktop && r.desktop.globalShortcut !== false && r.desktop.shortcutRegistered === true);
    if (activeNow) {
      setShortcutFeedback('ok', '快捷键已更新为 ' + lbl + '，已写入 config.json 并立即生效');
      render();
      focusShortcutControl('[data-act="shortcut-record"]');
      toast('快捷键已更新为 ' + lbl);
    } else {
      var savedMsg = '快捷键已保存为 ' + lbl + '，开启全局快捷键后生效';
      setShortcutFeedback('ok', savedMsg);
      render();
      focusShortcutControl('[data-act="shortcut-record"]');
      toast(savedMsg);
    }
  } else {
    var msg = (r && r.error) || ipcError || '快捷键设置失败';
    setShortcutFeedback('err', msg);
    render();
    focusShortcutControl('[data-act="shortcut-record"]');
    toast(msg, true);
  }
}
async function resetDesktopShortcut(){
  if (S.shortcutSaving || shortcutStarting) return;
  if (S.shortcutRecording) {
    await cancelShortcutRecording({ silent:true });
  }
  shortcutStarting = true;
  S.shortcutSaving = true;
  S.shortcutPreview = '';
  var d = desktopState();
  var target = d.defaultShortcutAccelerator || 'CommandOrControl+Alt+P';
  var targetLabel = d.defaultShortcutLabel || shortcutAccelLabel(target, d.platform) || 'Ctrl+Alt+P';
  render();
  var r = null;
  try { r = await window.api.setDesktopSettings({ quickOpenShortcut: target }); }
  catch (e) { r = { ok:false, error: String(e && e.message || e) }; }
  shortcutStarting = false;
  S.shortcutSaving = false;
  if (r && r.desktop && S.state) {
    S.state.desktop = r.desktop;
    if (r.ok) {
      S.state.config = Object.assign({}, S.state.config || {});
      S.state.config.quickOpenShortcut = r.desktop.quickOpenShortcut || target;
    }
  }
  if (r && r.ok) {
    setShortcutFeedback('ok', '已恢复默认快捷键 ' + targetLabel);
    render();
    focusShortcutControl('[data-act="shortcut-reset"]');
    toast('已恢复默认快捷键 ' + targetLabel);
  } else {
    var msg = (r && r.error) || '恢复默认快捷键失败';
    setShortcutFeedback('err', msg);
    render();
    focusShortcutControl('[data-act="shortcut-record"]');
    toast(msg, true);
  }
}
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
/* RC37：更新源（默认国内静态源 / GitHub / 自定义 https 地址）。
   国内源 / GitHub 点击即保存（主进程校验 → 写 config.json → 立即 setFeedURL 并返回最新 state）；
   自定义地址首次点击只展开输入框，填写后按回车或点「保存地址」才保存。 */
var UPDATE_SOURCE_OPTIONS = [
  { key:'domestic', label:'国内源（默认）' },
  { key:'github', label:'GitHub' },
  { key:'custom', label:'自定义地址' }
];
var UPDATE_FEED_LABELS = {
  domestic: '国内源 · notionreminder.fun',
  github: 'GitHub · Arnoldkevin/ProjectSpecTool'
};
/* 切换设置分区 / 打开或关闭设置时清空更新源的临时编辑态（草稿、待保存选项、错误提示）。 */
function resetUpdateSourceTransient(){
  S.updateSourcePicked = null;
  S.updateCustomDraft = null;
  S.updateSourceError = '';
  S.updateSourceErrorKind = '';
}
function updateStatusIsBusy(u){
  return !!u && (u.status === 'checking' || u.status === 'downloading' || u.status === 'downloaded');
}
/* 当前应显示的更新源错误：忙碌类错误（正在检查 / 下载 / 待安装）在忙碌结束后自动清除。 */
function updateSourceErrorText(){
  if (S.updateSourceErrorKind === 'busy' && !updateStatusIsBusy(updateState())) {
    S.updateSourceError = '';
    S.updateSourceErrorKind = '';
  }
  return S.updateSourceError || '';
}
function updateSourceConfigured(){
  var u = updateState();
  var c = (S.state && S.state.config) || {};
  var src = u.updateSource;
  if (src !== 'domestic' && src !== 'github' && src !== 'custom') src = c.updateSource;
  if (src !== 'domestic' && src !== 'github' && src !== 'custom') src = 'domestic';
  var url = '';
  if (typeof u.updateCustomUrl === 'string' && u.updateCustomUrl) url = u.updateCustomUrl;
  else if (typeof c.updateCustomUrl === 'string') url = c.updateCustomUrl;
  if (src === 'custom' && !url) src = 'domestic';
  return { source: src, customUrl: url };
}
function updateSourceUiState(){
  var cfg = updateSourceConfigured();
  var picked = S.updateSourcePicked;
  if (picked !== 'domestic' && picked !== 'github' && picked !== 'custom') picked = cfg.source;
  var showCustom = picked === 'custom';
  var customValue = showCustom ? (S.updateCustomDraft != null ? S.updateCustomDraft : cfg.customUrl) : '';
  /* active 只反映已生效源（按钮 aria-pressed / 高亮只看 active）；picked 反映界面当前编辑态。 */
  return { configured: cfg, active: cfg.source, picked: picked, showCustom: showCustom, customValue: customValue, saving: !!S.updateSourceSaving, error: updateSourceErrorText() };
}
function updateSourceSettingsHtml(){
  var ui = updateSourceUiState();
  var u = updateState();
  var busy = ui.saving;
  var segBtns = UPDATE_SOURCE_OPTIONS.map(function(opt){
    var on = ui.active === opt.key;
    return '<button type="button" data-act="set-update-source" data-val="' + opt.key + '" data-focus-key="settings-update-source-' + opt.key + '"' +
      ' aria-pressed="' + on + '"' + (busy ? ' aria-disabled="true"' : '') + '>' + esc(opt.label) + '</button>';
  }).join('');
  var testNote = (u.feed === 'test')
    ? '<div class="notice info" role="status" data-update-source-override>' + ic('info', 14) +
        '<span>当前由环境变量 PST_UPDATE_FEED_URL 指定为本地测试更新源「' + esc(u.feedLabel || '本地测试更新源') + '」；下面的选择会写入配置，但在测试源下暂不生效。</span></div>'
    : '';
  var errHtml = ui.error
    ? '<div class="notice err" id="update-source-msg" role="alert" aria-live="assertive" data-update-source-error>' + ic('alert', 14) + '<span>' + esc(ui.error) + '</span></div>'
    : '';
  var customRow = '';
  if (ui.showCustom) {
    customRow = '<div class="formrow" data-update-custom-row>' +
      '<label class="k" for="update-custom-url">自定义地址</label>' +
      '<div class="formctl">' +
        '<input id="update-custom-url" class="input mono" type="url" inputmode="url" spellcheck="false" autocomplete="off"' +
          ' data-focus-key="settings-update-custom-url" placeholder="https://example.com/projectspectool-updates/"' +
          ' aria-label="自定义更新源地址"' + (ui.error ? ' aria-describedby="update-source-msg"' : '') + ' aria-invalid="' + (ui.error ? 'true' : 'false') + '"' +
          ' value="' + esc(ui.customValue) + '"' + (busy ? ' disabled' : '') + '>' +
        '<button class="btn primary sm" type="button" data-act="save-update-custom" data-focus-key="settings-update-custom-save"' + (busy ? ' disabled' : '') + '>' + ic('check', 14) + '保存地址</button>' +
        (ui.error ? errHtml : '') +
      '</div>' +
    '</div>';
  }
  return '<div class="formrow" data-update-source-row>' +
    '<div class="k">更新源设置</div>' +
    '<div class="formctl">' +
      '<div class="seg" role="group" aria-label="更新源" data-update-source-group data-update-source-active="' + esc(ui.active) + '" data-update-source-picked="' + esc(ui.picked) + '">' + segBtns + '</div>' +
      testNote +
      (!ui.showCustom ? errHtml : '') +
    '</div>' +
  '</div>' + customRow;
}
function settingsAboutHtml(){
  var u = updateState();
  var busy = u.status === 'checking' || u.status === 'downloading' || u.status === 'downloaded';
  var statusText = updateStatusText(u);
  var statusCls = (u.status === 'available' || u.status === 'downloaded' || u.status === 'up-to-date') ? 'ok'
    : u.status === 'error' ? 'err' : '';
  var checkedText = (u.lastCheckedMs && Number(u.lastCheckedMs) > 0)
    ? displayTime('', u.lastCheckedLabel, u.lastCheckedMs)
    : (u.lastCheckedLabel || '尚未检查（启动后会自动检查一次）');

  var acts = '<button class="btn sm" type="button" data-act="check-update"' + (busy ? ' disabled' : '') + '>' + ic('refresh', 14) + '检查更新</button>';
  if (u.status === 'available') acts += '<button class="btn primary sm" type="button" data-act="download-update">' + ic('download', 14) + '下载并安装 v' + esc(u.latestVersion || '') + '</button>';
  if (u.status === 'downloaded') acts += '<button class="btn primary sm" type="button" data-act="restart-install">' + ic('restore', 14) + '重启并安装</button>';
  if (u.status === 'downloading') {
    acts += '<div class="prog"><i style="width:' + (u.progress || 0) + '%"></i></div><span class="muted mono">' + (u.progress || 0) + '%</span>';
  }

  return '<section class="card" data-set-panel="about">' +
    '<div class="card-h"><span class="sp"></span>' +
      '<div class="card-acts"><button class="btn sm" type="button" data-act="ob-reopen">' + ic('restore', 14) + '重新查看引导</button></div></div>' +
    '<div class="setrules">' +
      '<div class="sr"><span class="k">当前版本</span><span class="v mono" data-update-current>v' + esc(st().version || '') + '</span></div>' +
      '<div class="sr"><span class="k">最近检查</span><span class="v mono" data-update-checked>' + esc(checkedText) + '</span></div>' +
      '<div class="sr"><span class="k">更新状态</span><span class="v ' + statusCls + '" data-update-status>' + esc(statusText) + '</span></div>' +
      '<div class="sr"><span class="k">更新源</span><span class="v mono" data-update-feed>' + esc(u.feedLabel || UPDATE_FEED_LABELS.domestic) + '</span></div>' +
    '</div>' +
    updateSourceSettingsHtml() +
    '<div class="formrow"><div class="k">自动更新</div><div class="formctl">' + acts + '</div></div>' +
    '<div class="setrules">' +
      '<div class="sr"><span class="k">配置文件</span><span class="v mono">' + esc(st().configPath || '—') + '</span></div>' +
    '</div>' +
    '<div class="formrow"><div class="k">配置操作</div><div class="formctl">' +
      '<button class="btn ghost sm" type="button" data-key="reveal-config">' + ic('folderOpen', 14) + '在文件夹中显示配置</button>' +
    '</div></div>' +
  '</section>' + desktopSettingsCardHtml();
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
        '<div><b>示例项目已存在</b><span>位置：<span class="mono">' + esc(demo.targetDir || '') + '</span>。覆盖会替换该目录下的示例内容，原内容会备份到同级目录。</span></div>' +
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
    '<div class="ob-brand"><img class="tb-logo" src="app-icon.png" width="22" height="22" alt="" /><span>项目规范助手</span></div>' +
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
function resolvedTheme(){
  var t = S.ui && S.ui.theme;
  if (t === 'system') return (systemThemeMq && systemThemeMq.matches) ? 'dark' : 'light';
  return t === 'dark' ? 'dark' : 'light';
}
/* RC23：顶栏深浅色快捷开关。图标表示「点击后切到的目标」：浅色下显示月亮、深色下显示太阳。 */
function renderThemeToggle(){
  var btn = document.getElementById('theme-toggle');
  if (!btn) return;
  var dark = resolvedTheme() === 'dark';
  btn.innerHTML = ic(dark ? 'sun' : 'moon', 16);
  btn.title = '切换深浅色';
  btn.setAttribute('aria-label', '切换深浅色');
  btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
}
async function toggleTheme(){
  var next = resolvedTheme() === 'dark' ? 'light' : 'dark';
  await setUiChoice('theme', next);
}
function applyUi(){
  var u = S.ui || UI_DEFAULTS;
  var font = ['small','standard','large','xlarge'].indexOf(u.fontSize) >= 0 ? u.fontSize : UI_DEFAULTS.fontSize;
  var density = ['compact','standard','relaxed'].indexOf(u.density) >= 0 ? u.density : UI_DEFAULTS.density;
  var family = ['default','system'].indexOf(u.fontFamily) >= 0 ? u.fontFamily : UI_DEFAULTS.fontFamily;
  var accent = ['jade','indigo','graphite'].indexOf(u.accent) >= 0 ? u.accent : UI_DEFAULTS.accent;
  var motion = ['standard','reduced'].indexOf(u.motion) >= 0 ? u.motion : UI_DEFAULTS.motion;
  var timeFormat = ['relative','absolute'].indexOf(u.timeFormat) >= 0 ? u.timeFormat : UI_DEFAULTS.timeFormat;
  var timeGroup = ['day','week','month'].indexOf(u.timeGroup) >= 0 ? u.timeGroup : UI_DEFAULTS.timeGroup;
  var sideW = [220,240,260].indexOf(Number(u.sidebarWidth)) >= 0 ? Number(u.sidebarWidth) : UI_DEFAULTS.sidebarWidth;
  var navLayout = (u.navLayout === 'side') ? 'side' : 'top';
  var root = document.documentElement;
  document.body.setAttribute('data-nav', navLayout);
  root.setAttribute('data-theme', resolvedTheme());
  root.setAttribute('data-theme-pref', ['light','dark','system'].indexOf(u.theme) >= 0 ? u.theme : UI_DEFAULTS.theme);
  root.setAttribute('data-font', font);
  root.setAttribute('data-density', density);
  root.setAttribute('data-font-family', family);
  root.setAttribute('data-accent', accent);
  root.setAttribute('data-motion', motion);
  root.setAttribute('data-time', timeFormat);
  root.setAttribute('data-time-group', timeGroup);
  root.style.setProperty('--side-w', sideW + 'px');
}
/* 兼容旧名：外观（字号 / 间距）在 RC17 起并入 applyUi。 */
function applyAppearance(){ applyUi(); }
function render(){
  /* 一次渲染共用同一个「现在」：时间分组、相对时间文案、绝对模式同一时钟基准。 */
  renderClockMs = Date.now();
  trackDetailLeave();
  try { renderInner(); } finally { renderClockMs = 0; }
  restoreStoredDrafts();
  syncRecentOutputsWatch();
  renderDataAlerts();
}

/* 数据安全提示条：配置损坏等。独立于页面重绘，设置页也可见。 */
var dataAlertsSig = '';
function dataAlertRow(kind, text, actions){
  return '<div class="data-alert" data-alert="' + kind + '"><span class="data-alert-text">' + esc(text) + '</span>' +
    '<span class="data-alert-actions">' + actions.map(function(a){
      return '<button class="btn sm' + (a.primary ? ' primary' : '') + '" type="button" data-alert-act="' + a.act + '" data-alert-id="' + esc(a.id || '') + '">' + esc(a.label) + '</button>';
    }).join('') + '</span></div>';
}
function renderDataAlerts(){
  var box = document.getElementById('data-alerts');
  if (!box || !S.state) return;
  var ce = S.state.configError || null;
  var guards = S.state.notesGuard || [];
  var demoErr = S.state.demoMigrationError || '';
  var sig = JSON.stringify([ce, guards, demoErr]);
  if (sig === dataAlertsSig) return;
  dataAlertsSig = sig;
  var html = '';
  if (ce) {
    var acts = [];
    if (ce.backupId) acts.push({ act: 'restore-config', id: ce.backupId, label: '从最近备份恢复', primary: true });
    acts.push({ act: 'reveal-config', label: '打开所在文件夹' });
    html += dataAlertRow('config', ce.message + (ce.backupId ? '（最近备份：' + new Date(ce.backupAt).toLocaleString('zh-CN', { hour12: false }) + '）' : '（没有可用备份）'), acts);
  }
  guards.forEach(function(g){
    html += dataAlertRow('guard', '「' + g.name + '」的备注在其他程序里从 ' + g.before + ' 条减少到 ' + g.after + ' 条，已保留减少前的内容', [
      { act: 'restore-notes', id: g.projectPath, label: '恢复', primary: true },
      { act: 'dismiss-notes', id: g.projectPath, label: '忽略' }
    ]);
  });
  if (demoErr) html += dataAlertRow('demo', demoErr + '。原文件仍在原处，请手动备份安装目录下的 DemoProjects。', []);
  box.innerHTML = html;
  box.hidden = !html;
}
document.getElementById('data-alerts').addEventListener('click', async function(e){
  var btn = e.target.closest('[data-alert-act]');
  if (!btn || btn.disabled) return;
  var act = btn.dataset.alertAct;
  var id = btn.dataset.alertId;
  if (act === 'reveal-config') { await window.api.revealConfig(); return; }
  btn.disabled = true;
  try {
    if (act === 'restore-config') {
      var r = await window.api.restoreConfigBackup(id);
      if (r && r.ok) { toast('已从备份恢复配置'); await loadState(); }
      else { toast((r && r.error) || '恢复失败', true); await refreshStateSilent(); }
    } else if (act === 'restore-notes' || act === 'dismiss-notes') {
      var restoring = act === 'restore-notes';
      var g = await window.api.resolveNotesGuard(id, restoring ? 'restore' : 'dismiss');
      if (!g || !g.ok) toast((g && g.error) || '操作失败', true);
      else if (restoring) toast('已恢复备注');
      if (restoring && g && g.ok) await applyExternalNotesRefresh(true, id);
      await refreshStateSilent();
    }
  } catch (err) {
    toast(String(err && err.message || err), true);
  } finally {
    btn.disabled = false;
    renderDataAlerts();
  }
});
function renderInner(){
  var appEl = document.getElementById('app');
  if (appEl) appEl.classList.toggle('is-onboarding', !!S.obOpen);
  var isSettings = S.page === 'settings' && !S.obOpen;
  document.body.classList.toggle('is-settings', isSettings);
  main.inert = !!S.obOpen;
  if (appShell) { appShell.hidden = isSettings; appShell.inert = isSettings; }
  /* RC39 Step 4：最近产出视图重绘（后台扫描推送 / 搜索 / 筛选）保留列表滚动位置。 */
  var oldOutScroll = null;
  if (!isSettings && !S.obOpen && S.page === 'recent' && S.recentView === 'outputs') {
    var oldOutSc = main.querySelector('.page[data-page="recent"] .scroll');
    if (oldOutSc) oldOutScroll = oldOutSc.scrollTop;
  }
  if (settingsShell) {
    /* RC38：整页 innerHTML 重绘前记录设置页滚动位置 / 导航滚动 / 当前焦点键；
       同分区子操作（外观开关、命名模式、更新源等）重绘后恢复，切分区或重新进入设置时仍回顶。 */
    var keepSettingsView = null;
    if (isSettings) {
      var oldMain = settingsShell.querySelector('.set-main');
      var oldPage = settingsShell.querySelector('.set-page[data-set-panel]');
      var oldNav = settingsShell.querySelector('.set-nav');
      var activeEl = document.activeElement;
      var activeFocusKey = '';
      if (activeEl && settingsShell.contains(activeEl) && activeEl.dataset && activeEl.dataset.focusKey) activeFocusKey = activeEl.dataset.focusKey;
      if (oldMain && oldPage) {
        keepSettingsView = {
          panel: oldPage.dataset.setPanel || '',
          mainTop: oldMain.scrollTop,
          navTop: oldNav ? oldNav.scrollTop : 0,
          activeFocusKey: activeFocusKey
        };
      }
    }
    settingsShell.hidden = !isSettings;
    settingsShell.inert = !isSettings;
    settingsShell.innerHTML = isSettings ? settingsView() : '';
    if (isSettings) {
      if (keepSettingsView && !S.settingsForceTop) {
        var newPage = settingsShell.querySelector('.set-page[data-set-panel]');
        if (newPage && (newPage.dataset.setPanel || '') === keepSettingsView.panel) {
          var newMain = settingsShell.querySelector('.set-main');
          if (newMain) newMain.scrollTop = keepSettingsView.mainTop;
          var newNav = settingsShell.querySelector('.set-nav');
          if (newNav) newNav.scrollTop = keepSettingsView.navTop;
          if (keepSettingsView.activeFocusKey && !S.focusKey) S.focusKey = keepSettingsView.activeFocusKey;
        }
      }
      S.settingsForceTop = false;
      applySettingsHitScroll(settingsShell);
    } else {
      S.settingsForceTop = false;
    }
  }

  applyUi();
  var navToggle = document.getElementById('nav-toggle');
  if (navToggle) {
    var sideNav = (S.ui && S.ui.navLayout === 'side');
    navToggle.setAttribute('aria-pressed', sideNav ? 'true' : 'false');
    navToggle.title = sideNav ? '切换到顶部导航' : '切换到左侧栏导航';
  }
  renderThemeToggle();
  var winCloseBtn = document.getElementById('win-close');
  if (winCloseBtn) {
    var hiddenToTray = desktopState().closeToTray;
    winCloseBtn.title = hiddenToTray ? '关闭（隐藏到系统托盘）' : '关闭';
    winCloseBtn.setAttribute('aria-label', hiddenToTray ? '关闭并隐藏到系统托盘' : '关闭');
  }
  document.querySelectorAll('.navi').forEach(function(n){
    if (n.dataset.page === S.page) n.setAttribute('aria-current', 'true');
    else n.removeAttribute('aria-current');
  });
  var sideSet = document.getElementById('side-settings');
  if (sideSet) {
    if (S.page === 'settings') sideSet.setAttribute('aria-current', 'true');
    else sideSet.removeAttribute('aria-current');
  }
  renderSidebar();

  if (isSettings) {
    // 设置页独立渲染，不触碰主界面骨架
  } else if (S.page === 'recent') {
    main.innerHTML = recentView();
    if (S.recentView === 'outputs') {
      var routSc = main.querySelector('.page[data-page="recent"] .scroll');
      var keepOut = S.recentOutKeepScroll != null ? S.recentOutKeepScroll : oldOutScroll;
      if (routSc && keepOut != null) routSc.scrollTop = keepOut;
      S.recentOutKeepScroll = null;
    }
  }
  else if (S.page === 'all') main.innerHTML = wallView();
  else if (S.page === 'detail') main.innerHTML = detailView();
  else main.innerHTML = recentView();

  renderOnboarding();
  renderUpdateBadge();
  // RC36：工程检查器「相关产出」—— 跨项目场景（最近改动等）按需懒加载该项目详情，加载完成后自动重绘
  maybeEnsureProjectOutputs();
  setupRecentOutputThumbs();

  if (S.focusSetQ) {
    var se = document.getElementById('set-search');
    if (se) {
      se.focus();
      try { se.setSelectionRange(se.value.length, se.value.length); } catch (err) {}
    }
    S.focusSetQ = false;
  }
  if (S.focusQ) {
    var el = main.querySelector('[data-q="' + S.focusQ + '"]');
    if (el) {
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (err) {}
    }
    S.focusQ = null;
  }
  /* RC30：筛选控件/空态清除按钮键盘或点击重绘后把焦点还给同一功能控件；
     候选键按顺序尝试（自身仍在 DOM 时留在自身，消失时回退到约定的「全部」胶囊）；preventScroll 确保不触发滚动定位。 */
  if (S.focusKey) {
    var fkList = Array.isArray(S.focusKey) ? S.focusKey : [S.focusKey];
    S.focusKey = null;
    var focusRoot = (settingsShell && !settingsShell.hidden) ? settingsShell : main;
    for (var fki = 0; fki < fkList.length; fki++) {
      var fEl = focusRoot.querySelector('[data-focus-key="' + cssEscape(fkList[fki]) + '"]') ||
        document.querySelector('[data-focus-key="' + cssEscape(fkList[fki]) + '"]');
      if (fEl) {
        try { fEl.focus({ preventScroll: true }); } catch (err) { try { fEl.focus(); } catch (e2) {} }
        break;
      }
    }
  }
  /* RC36 F4：滚动定位只找真实列表行（最近改动 .rrow / 工程 .erow / 产出 .orow）。
     旧选择器 main.querySelector('[aria-selected="true"]') 在详情页会先命中页签按钮（role=tab），
     导致点击「相关产出」后目标产出行不会滚入可见区。 */
  if (S.scrollSel) {
    var sel = main.querySelector('.rrow[aria-selected="true"], .erow[aria-selected="true"], .orow[aria-selected="true"]');
    if (sel && sel.scrollIntoView) { try { sel.scrollIntoView({ block:'nearest' }); } catch (err) {} }
    S.scrollSel = false;
  }
  syncNotesWatchers();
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
  var sideVer = document.getElementById('side-ver');
  if (sideVer && st().version) sideVer.textContent = 'v' + st().version;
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
  if (!S.state) main.innerHTML = '<div class="empty-state" id="boot-loading" role="status" aria-live="polite"><div class="empty-title">正在加载项目…</div><div class="empty-desc">正在扫描项目根目录，项目较多时需要几秒钟。</div></div>';
  var res = await window.api.getState(opts.force ? { force: true } : {});
  if (!res || !res.ok) {
    main.innerHTML = emptyState('加载失败', (res && res.error) || '未知错误', 'alert');
    return;
  }
  S.state = res.state;
  // RC39 Step 4：全部项目默认卡片模式；最近改动页视图（最近改动 / 最近产出）跟随配置恢复。
  S.wallMode = (S.state.config && S.state.config.wallMode) === 'list' ? 'list' : 'cards';
  S.recentView = (S.state.config && S.state.config.recentView) === 'outputs' ? 'outputs' : 'changes';
  // RC39：启动自动同步结果若早于 getState 返回，确保插件状态仍显示最新。
  if (S.pluginAutoSync && S.pluginAutoSync.state) S.state.plugins = S.pluginAutoSync.state;
  if (S.state.ui && Number.isFinite(Number(S.state.ui.inspectorWidth))) {
    S.inspW = Math.max(320, Math.min(560, Number(S.state.ui.inspectorWidth) || 380));
  }
  var savedSection = S.state.settingsSection || (S.state.ui && S.state.ui.settingsSection) || '';
  if (savedSection === 'about' || SET_SECTIONS.some(function(s){ return s.key === savedSection; })) {
    S.setting = savedSection;
  } else if (SET_APPEARANCE_KEYS.indexOf(savedSection) >= 0) {
    S.setting = 'appearance';
  }
  if (S.state.ui) {
    var su = S.state.ui;
    var ui = Object.assign({}, UI_DEFAULTS);
    if (['light','dark','system'].indexOf(su.theme) >= 0) ui.theme = su.theme;
    if ([90,100,110,125].indexOf(Number(su.zoomScale)) >= 0) ui.zoomScale = Number(su.zoomScale);
    if (['default','system'].indexOf(su.fontFamily) >= 0) ui.fontFamily = su.fontFamily;
    if (['small','standard','large','xlarge'].indexOf(su.fontSize) >= 0) ui.fontSize = su.fontSize;
    else if (['small','standard','large','xlarge'].indexOf(su.fontScale) >= 0) ui.fontSize = su.fontScale;
    if (['compact','standard','relaxed'].indexOf(su.density) >= 0) ui.density = su.density;
    if (['jade','indigo','graphite'].indexOf(su.accent) >= 0) ui.accent = su.accent;
    if (['standard','reduced'].indexOf(su.motion) >= 0) ui.motion = su.motion;
    if ([220,240,260].indexOf(Number(su.sidebarWidth)) >= 0) ui.sidebarWidth = Number(su.sidebarWidth);
    if (['relative','absolute'].indexOf(su.timeFormat) >= 0) ui.timeFormat = su.timeFormat;
    if (su.timeGroupExplicit === true && ['day','week','month'].indexOf(su.timeGroup) >= 0) ui.timeGroup = su.timeGroup;
    else ui.timeGroup = 'day';
    if (['top','side'].indexOf(su.navLayout) >= 0) ui.navLayout = su.navLayout;
    if (['number','name'].indexOf(su.cardCover) >= 0) ui.cardCover = su.cardCover;
    if (['helper','nib','porcelain','mark','ring','note'].indexOf(su.ballStyle) >= 0) ui.ballStyle = su.ballStyle;
    // RC36：显示悬浮球开关（缺省 / 旧配置 = true）
    if (su.showBall === false || su.showBall === 'false' || su.showBall === 0) ui.showBall = false;
    S.ui = ui;
    S.appearance = { fontScale: ui.fontSize, density: ui.density };
    if (su.settingsSection === 'appearance' || SET_SECTIONS.some(function(s){ return s.key === su.settingsSection; })) {
      S.setting = su.settingsSection;
    } else if (SET_APPEARANCE_KEYS.indexOf(su.settingsSection) >= 0) {
      S.setting = 'appearance';
    }
    S.wallGroup = ui.timeGroup === 'month' ? 'month' : 'time';
    S.wallCollapsed = Array.isArray(su.wallCollapsedMonths) ? su.wallCollapsedMonths.slice() : [];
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
  var tbVer = document.getElementById('tb-ver');
  if (tbVer) tbVer.textContent = 'v' + S.state.version;
  if (S.page === 'recent' && S.recentView === 'outputs' && !S.recentOutputs.loaded) S.recentOutputs.loading = true;
  render();
  if (S.page === 'recent' && S.recentView === 'outputs') loadRecentOutputs(false);
  // 本机软件图标异步读取；只影响设置 → 软件与插件页，不阻塞主界面。
  loadSoftwareIcons(false);
}
// cached：本机刚写入，核心已更新内存状态，直接读取。
async function refreshStateSilent(cached){
  var res = await window.api.getState(cached ? { cached: true } : {});
  if (res && res.ok) {
    S.state = res.state;
    S.update = S.state.update || S.update;
  }
}
async function refreshDetailSilent(cached){
  var path0 = S.detailPath;
  if (!path0) return;
  var res = await window.api.getProjectDetail(path0, cached ? { cached: true } : {});
  // 结果属于已经离开的项目：丢弃，避免覆盖当前详情。
  if (S.detailPath !== path0) return;
  if (res && res.ok && res.detail) {
    S.detail = adoptProjectDetail(res.detail);
    rememberProjectOutputs(S.detail.path, S.detail.outputs || []);
  }
}

/* RC39 P0：详情结构统计异步补算结果（主进程 detail:structure 推送）
   - 首屏详情响应只带轻量结构（未缓存目录 status='pending'，count/size=null），
     后台算完后按 seq 合并；seq 防止较旧的详情响应覆盖较新的推送。
   - 当前正在看结构页签时重绘行；其它视图列头 / 页签口径（dirsPresent/dirsTotal）首屏已准确，无需重绘。 */
function applyDetailStructurePayload(detail, payload){
  if (!detail || !payload || !Array.isArray(payload.structure)) return false;
  var seq = Number(payload.seq) || 0;
  var curSeq = Number(detail.structureSeq) || 0;
  if (seq && curSeq && seq < curSeq) return false;
  detail.structure = payload.structure;
  detail.structureSeq = Math.max(curSeq, seq);
  detail.structurePending = !!payload.structurePending;
  detail.stats = Object.assign({}, detail.stats || {}, {
    dirsOk: payload.dirsOk,
    dirsPresent: payload.dirsPresent,
    dirsTotal: payload.dirsTotal,
    dirsMissing: payload.dirsMissing
  });
  return true;
}
function adoptProjectDetail(detail){
  if (!detail) return detail;
  var key = normPathKey(detail.path || '');
  var up = key && S.detailStructureUpdates ? S.detailStructureUpdates[key] : null;
  if (up && (Number(up.seq) || 0) > (Number(detail.structureSeq) || 0)) applyDetailStructurePayload(detail, up);
  return detail;
}
function onDetailStructureUpdate(payload){
  if (!payload || !Array.isArray(payload.structure)) return;
  var key = normPathKey(payload.projectPath || '');
  if (!key) return;
  S.detailStructureUpdates[key] = payload;
  var keys = Object.keys(S.detailStructureUpdates);
  if (keys.length > 24) {
    for (var i = 0; i < keys.length - 24; i++) delete S.detailStructureUpdates[keys[i]];
  }
  var cur = S.detail;
  var applied = false;
  if (cur && normPathKey(cur.path || '') === key) applied = applyDetailStructurePayload(cur, payload);
  if (!applied) return;
  if (S.page === 'detail' && S.detailView === 'struct' && !S.obOpen && !S.detailPending) {
    var pb = main.querySelector('.pagebody');
    var top = pb ? pb.scrollTop : 0;
    var activeFocusKey = '';
    var ae = document.activeElement;
    if (ae && main.contains(ae) && ae.dataset && ae.dataset.focusKey) activeFocusKey = ae.dataset.focusKey;
    renderPreservingDrafts();
    var pb2 = main.querySelector('.pagebody');
    if (pb2) pb2.scrollTop = top;
    if (activeFocusKey) {
      var fe = main.querySelector('[data-focus-key="' + cssEscape(activeFocusKey) + '"]');
      if (fe) { try { fe.focus({ preventScroll: true }); } catch (e) {} }
    }
  }
}

/* =====================================================================
   外部备注同步：切回窗口 / 文件变化时自动重读，保留未保存输入
   ===================================================================== */
function notesSignatureFrom(state, detail){
  if (!state) return '';
  var parts = [];
  if (state.configError) parts.push('cfgerr:' + state.configError.status);
  (state.notesGuard || []).forEach(function(g){ parts.push('guard:' + g.backupId); });
  (state.projects || []).forEach(function(p){
    parts.push([p.id, p.count || 0, p.mainCount || 0, p.keyCount || 0].join(':'));
  });
  var flat = [];
  (state.recent || []).forEach(function(g){
    (g.items || []).forEach(function(it){
      flat.push([it.key, it.mark || '', it.note || '', it.projId || ''].join('\u0001'));
    });
  });
  parts.push(flat.join('\u0002'));
  if (detail && detail.eng) {
    parts.push(detail.eng.map(function(e){ return [e.key, e.mark || '', e.note || ''].join('\u0001'); }).join('\u0002'));
  }
  if (detail && detail.outputs) {
    parts.push(detail.outputs.map(function(o){
      var src = o.source;
      return [
        o.fullPath,
        o.note || '',
        src ? [src.relPath || '', src.version || '', src.displayName || '', src.linkedBy || '', src.exists === false ? '0' : '1'].join('~') : '',
        o.linkedBy || '',
        o.status || '',
        o.ledgerId || '',
        o.ledgerState || '',
        o.kind || '',
        o.frameCount || 0,
        o.action || '',
        o.category || '',
        o.mtime || 0
      ].join('\u0001');
    }).join('\u0002'));
  }
  return parts.join('\u0003');
}
function currentNotesSignature(){
  return notesSignatureFrom(S.state, S.detail);
}
function watchedNoteProjects(){
  var out = [];
  var seen = {};
  function add(p){
    if (!p) return;
    var k = String(p).toLowerCase();
    if (seen[k]) return;
    seen[k] = true;
    out.push(p);
  }
  if (S.detailPath) add(S.detailPath);
  if (S.state && S.state.activeProject) add(S.state.activeProject.path);
  // 最近改动页选中的工程可能属于其他项目（不一定是当前详情/激活项目），也要监听它的备注文件。
  if (S.page === 'recent' && S.selected) {
    var selIt = itemOf(S.selected);
    if (selIt && selIt.projPath) add(selIt.projPath);
  }
  return out;
}
/* RC36 P3④：按主进程实际登记的监听列表确认是否同步成功。
   - 有项目暂不可用（如目录被临时移走）时主进程会跳过它：此时不标记已同步，
     下次渲染 / 外部刷新会自动重试登记；恢复后再登记成功。
   - force=true 强制重新下发（主进程对已登记项目保持幂等）。 */
function syncNotesWatchers(force){
  if (!window.api || typeof window.api.watchNotesProjects !== 'function') return;
  var list = watchedNoteProjects();
  var key = list.join('|').toLowerCase();
  if (!force && S._notesWatchKey === key && S._notesWatchSynced) return;
  S._notesWatchKey = key;
  S._notesWatchSynced = false;
  var p = null;
  try { p = window.api.watchNotesProjects(list); } catch (e) { p = null; }
  if (!p || typeof p.then !== 'function') { S._notesWatchSynced = true; return; }
  p.then(function(res){
    if (S._notesWatchKey !== key) return; // 期间已有更新的监听列表，丢弃旧结果
    var okRes = !!(res && res.ok);
    var got = (okRes && Array.isArray(res.projects)) ? res.projects.slice() : [];
    S._notesWatchActual = got;
    var gotKeys = got.map(function(x){ return String(x).toLowerCase(); });
    var wantKeys = list.map(function(x){ return String(x).toLowerCase(); });
    var allOk = okRes && gotKeys.length === wantKeys.length && wantKeys.every(function(x){ return gotKeys.indexOf(x) >= 0; });
    S._notesWatchSynced = allOk;
  }).catch(function(){
    if (S._notesWatchKey === key) { S._notesWatchSynced = false; S._notesWatchActual = []; }
  });
}
function captureDraftEditor(id){
  var el = document.getElementById(id);
  if (!el) return null;
  var value = el.value;
  var baseline = el.dataset.saved != null ? el.dataset.saved : '';
  var dirty = value !== baseline;
  var active = document.activeElement === el;
  if (!dirty && !active) return null;
  var d = {
    id: id, value: value, baseline: baseline, dirty: dirty, active: active,
    selStart: null, selEnd: null, scrollTop: el.scrollTop || 0
  };
  try { d.selStart = el.selectionStart; d.selEnd = el.selectionEnd; } catch (e) {}
  if (id === 'note-edit') d.key = el.dataset.key || '';
  else d.path = el.dataset.path || '';
  return d;
}
function restoreDraftEditor(d){
  if (!d) return false;
  var el = document.getElementById(d.id);
  if (!el) return false;
  if (d.id === 'note-edit' && (el.dataset.key || '') !== d.key) return false;
  if (d.id === 'output-note-edit' && (el.dataset.path || '') !== d.path) return false;
  if (d.dirty) {
    el.value = d.value;
    el.dataset.saved = d.baseline;
  }
  if (d.dirty || d.active) {
    el.scrollTop = d.scrollTop || 0;
    if (d.active) {
      try { el.focus(); } catch (e) {}
      try { if (d.selStart != null && d.selEnd != null) el.setSelectionRange(d.selStart, d.selEnd); } catch (e) {}
    }
  }
  if (d.id === 'note-edit') updateNoteSaveState();
  else updateOutputNoteSaveState();
  return d.dirty;
}
function updateNotePreviewNode(key, value){
  var node = main.querySelector('[data-key="' + cssEscape(key) + '"] .rnote');
  if (!node) return;
  var preview = value ? notePreview(value) : '';
  node.textContent = preview || '无备注';
  node.title = value ? noteTitle(value) : '无备注';
  node.classList.toggle('is-empty', !preview);
}
var externalRefreshBusy = false;
var externalRefreshPending = false;
var externalRefreshPendingPaths = {}; // 小写路径 → 原始路径：多个并发 notes:changed / 刷新请求合并（P3③）
var externalRefreshTimer = null;
var suppressNoteFocusSave = false;
function addExternalRefreshPath(p){
  if (!p) return;
  var s = String(p);
  externalRefreshPendingPaths[s.toLowerCase()] = s;
}
function mergeExternalRefreshPaths(map){
  if (!map) return;
  Object.keys(map).forEach(function(k){
    var s = map[k];
    if (s) externalRefreshPendingPaths[String(s).toLowerCase()] = String(s);
  });
}
function takeExternalRefreshPaths(){
  var m = externalRefreshPendingPaths;
  externalRefreshPendingPaths = {};
  return m;
}
function normalizeExternalRefreshPaths(arg){
  var map = {};
  if (!arg) return map;
  if (typeof arg === 'string') { var s = String(arg); if (s) map[s.toLowerCase()] = s; return map; }
  if (typeof arg === 'object') {
    Object.keys(arg).forEach(function(k){
      var v = arg[k];
      var sv = (typeof v === 'string' && v) ? v : String(k || '');
      if (sv) map[sv.toLowerCase()] = sv;
    });
  }
  return map;
}
async function applyExternalNotesRefresh(quiet, changedProjectPaths){
  var changedMap = normalizeExternalRefreshPaths(changedProjectPaths);
  if (deferWhileComposing('external', function(){ applyExternalNotesRefresh(quiet, takeExternalRefreshPaths()); })) {
    mergeExternalRefreshPaths(changedMap);
    return;
  }
  if (externalRefreshBusy) {
    mergeExternalRefreshPaths(changedMap);
    externalRefreshPending = true;
    return;
  }
  /* RC39 P0：窗口不可见（最小化 / 隐藏到托盘 / 被遮挡为隐藏态）时跳过本次刷新，
     把变更路径留在队列里，待恢复可见 / 聚焦时由 scheduleExternalNotesRefresh 统一处理。 */
  if (document.hidden) {
    mergeExternalRefreshPaths(changedMap);
    return;
  }
  externalRefreshBusy = true;
  try {
    var oldSig = currentNotesSignature();
    var oldDetail = S.detail;
    var res = await window.api.getState();
    if (!res || !res.ok || !res.state) return;
    var newState = res.state;
    var detailPath0 = S.detailPath;
    var detailKey0 = normPathKey(detailPath0 || '');
    var newDetail = null;
    /* RC39 P0：只有当前确实在详情页且该详情已加载时才重读项目详情（含工程 / 产出 / 结构）；
       最近改动 / 全部项目 / 设置页以及详情尚未加载时只做 getState 轻量签名检查。 */
    var onLoadedDetail = S.page === 'detail' && !S.obOpen && !!detailPath0 && !!oldDetail &&
      normPathKey(oldDetail.path || '') === normPathKey(detailPath0);
    if (onLoadedDetail) {
      var dr = null;
      try { dr = await window.api.getProjectDetail(detailPath0); } catch (e) { dr = null; }
      if (S.detailPath !== detailPath0) {
        // 详情已切走：保留本次待刷新路径，稍后按最新状态重跑（不能丢，P3③）
        mergeExternalRefreshPaths(changedMap);
        externalRefreshPending = true;
        return;
      }
      if (dr && dr.ok && dr.detail) newDetail = dr.detail;
    }
    if (deferWhileComposing('external', function(){ applyExternalNotesRefresh(quiet, takeExternalRefreshPaths()); })) {
      mergeExternalRefreshPaths(changedMap);
      return;
    }
    /* 未重读详情（或读取失败）时，newSig 必须与 oldSig 用同一份 oldDetail 基线：
       否则等待 getState 期间 S.detail 从 null → 对象（详情刚加载完）会被误判为签名变化，
       触发多余重绘 / 误提示「已自动同步最新备注」。 */
    var newSig = notesSignatureFrom(newState, newDetail || oldDetail);
    var sigChanged = newSig !== oldSig;
    /* RC36 F2（修订）：外部备注 / 台账变化 → 失效「相关产出」缓存并重读；签名变化与事件路径同时出现时两者都执行：
       - 签名变化（备注 / 标记 / 当前详情产出）：全局递增数据版本 S.projOutsVer（所有项目下次显示时按需重读）；
       - notes:changed 带一个或多个项目路径：逐个定向过期对应项目（无关项目缓存保持有效）；
         若该项目正在读取则记 dirty，读完后自动再读一次（P3①）；
       - 两者都无（切回窗口 / 轮询且无变化）：不失效缓存，保持既有惰性行为。 */
    var inspItem = currentInspectorEngItem();
    var inspKey = inspItem ? normPathKey(inspItem.projPath) : '';
    var changedKeys = Object.keys(changedMap);
    var needRender = !!sigChanged;
    if (sigChanged) invalidateProjOutsCache();
    if (onLoadedDetail && !newDetail && (sigChanged || changedMap[detailKey0])) shownDetailStale = true;
    else if (newDetail) shownDetailStale = false;
    for (var ci = 0; ci < changedKeys.length; ci++) {
      var ck = changedKeys[ci];
      if (ck !== detailKey0 || !newDetail) invalidateProjOutsCache(changedMap[ck]);
      if (inspKey && inspKey === ck) needRender = true;
    }
    if (!sigChanged && !needRender) {
      // 没有数据变化：若之前有监听项目登记失败（如目录暂不可用），借这次外部刷新重试登记（P3④）
      if (S._notesWatchKey && !S._notesWatchSynced) syncNotesWatchers();
      return;
    }
    S.state = newState;
    if (newDetail) S.detail = adoptProjectDetail(newDetail);
    S.update = newState.update || S.update;
    // 外部刷新后按最新状态重试 / 更新备注监听（设置页 / 引导 / 改名输入中不会走 render）
    syncNotesWatchers();
    // 设置页 / 引导 / 改名输入中不重绘当前内容；S 已更新（缓存已失效，返回或下次 render 即生效并自动重读）。
    renderDataAlerts();
    if (S.page === 'settings' || S.obOpen || S.renaming) return;
    var draftNote = captureDraftEditor('note-edit');
    var draftOut = captureDraftEditor('output-note-edit');
    // 重绘会替换输入框，期间旧输入框的 focusout 不算用户失焦，绝不能触发保存弹确认框。
    suppressNoteFocusSave = true;
    try {
      render();
      var noteConflict = false;
      if (draftNote) {
        var noteDirty = restoreDraftEditor(draftNote);
        if (noteDirty) {
          var itNow = itemOf(draftNote.key);
          var newNote = itNow ? String(itNow.note || '') : null;
          if (newNote != null && newNote !== draftNote.baseline) {
            noteConflict = true;
            setNoteStatus('别处已更新，保存时会确认', false);
          }
        }
      }
      if (draftOut) restoreDraftEditor(draftOut);
      if (noteConflict) {
        toast('备注刚在其他软件里更新过，已保留你正在输入的内容', true);
      } else if (!quiet && sigChanged) {
        toast('已自动同步最新备注');
      }
    } finally {
      setTimeout(function(){ suppressNoteFocusSave = false; }, 0);
    }
  } catch (e) {
  } finally {
    externalRefreshBusy = false;
    if (externalRefreshPending) {
      externalRefreshPending = false;
      var pendPaths = takeExternalRefreshPaths();
      setTimeout(function(){ applyExternalNotesRefresh(false, pendPaths); }, 120);
    }
  }
}
function scheduleExternalNotesRefresh(projectPath){
  addExternalRefreshPath(projectPath);
  clearTimeout(externalRefreshTimer);
  externalRefreshTimer = setTimeout(function(){
    externalRefreshTimer = null;
    var paths = takeExternalRefreshPaths();
    applyExternalNotesRefresh(false, paths);
  }, 150);
}
/* RC30 Phase A：打开项目详情默认只查看，不再隐式设为当前激活项目。
   只有显式「设为当前项目」按钮（setActiveFromUi）、新建项目后的明确进入（opts.activate）才写盘切换；
   普通点击行 / 卡片 / 卡片箭头进入详情不写 config、不改 activeId、不弹「已设为当前项目」。 */
async function openProject(pid, opts){
  var p = projectById(pid);
  if (!p) return;
  var activate = !!(opts && opts.activate);
  /* RC25：先立即切到详情并渲染（复用时保留已读数据），工程扫描放到异步，
     避免顶部“项目详情”或项目行点击后停顿。 */
  var samePath = !!(S.detail && S.detailPath &&
    String(S.detail.path || '').toLowerCase() === String(p.path).toLowerCase());
  S.page = 'detail';
  S.detailId = p.id;
  S.detailPath = p.path;
  if (!samePath) S.detail = null;
  S.detailPending = true;
  S.detailView = 'eng';
  S.detailKind = 'all';
  S.detailMark = 'all';
  S.outCat = 'all';
  S.detailSel = null;
  S.outSel = null;
  S.query.detail = '';
  S.renaming = null;
  var prevActiveId = S.state ? S.state.activeId : '';
  var prevActiveProj = S.state ? S.state.activeProject : null;
  if (activate && S.state) { S.state.activeId = p.id; S.state.activeProject = p; }
  render();

  var detailPromise = null;
  try { detailPromise = window.api.getProjectDetail(p.path); } catch (e) { detailPromise = null; }
  if (activate) {
    try {
      var actRes = await window.api.setActiveProject(p.path);
      if (actRes && actRes.ok === false) throw new Error(actRes.error || '未知错误');
    } catch (e) {
      // 写盘失败时回滚，避免界面显示“当前激活”而插件仍指向旧项目。
      // 用户已经切到别的项目时不再回滚，否则会覆盖后来成功的选择。
      if (S.detailPath === p.path && S.detailId === p.id) {
        if (S.state) { S.state.activeId = prevActiveId; S.state.activeProject = prevActiveProj; }
        render();
      }
      toast('设为当前失败：' + (e && e.message || e), true);
    }
  }

  var res = null;
  try { res = detailPromise ? await detailPromise : null; } catch (e) { res = null; }
  // 读取期间用户已切到别的项目：丢弃这次结果。
  if (S.detailPath !== p.path) return;
  S.detailPending = false;
  var onThisDetail = S.page === 'detail' && S.detailPath === p.path;
  if (!res || !res.ok) {
    // 复用已读详情时保留旧数据，只提示失败；新项目仍显示空态。
    if (!samePath) S.detail = null;
    if (onThisDetail) renderPreservingDrafts();
    toast('读取项目详情失败：' + ((res && res.error) || '未知错误'), true);
    return;
  }
  S.detail = res.detail ? adoptProjectDetail(res.detail) : null;
  // RC36：刷新「相关产出」跨项目缓存，保证回到最近改动时与详情页口径一致
  if (S.detail) rememberProjectOutputs(S.detail.path, S.detail.outputs || []);
  if (onThisDetail) renderPreservingDrafts();
}
/* RC36：工程检查器「相关产出」点击 —— 切到所属项目详情「产出」页签并选中该产出（复用现有选中 / 产出检查器） */
async function openRelatedOutput(projId, outKey, outFull){
  var proj = projectById(projId);
  if (!proj) { toast('找不到所属项目', true); return; }
  var sameDetail = S.page === 'detail' && S.detail &&
    String(S.detailPath || '').toLowerCase() === String(proj.path || '').toLowerCase() &&
    Array.isArray(S.detail.outputs);
  if (!sameDetail) {
    await openProject(proj.id);
    if (S.page !== 'detail' || String(S.detailPath || '').toLowerCase() !== String(proj.path || '').toLowerCase()) return;
  }
  if (!S.detail) { toast('读取项目详情失败', true); return; }
  var outs = S.detail.outputs || [];
  var hit = null;
  var i;
  for (i = 0; i < outs.length; i++) if (outs[i].key === outKey) { hit = outs[i]; break; }
  if (!hit && outFull) {
    for (i = 0; i < outs.length; i++) if (String(outs[i].fullPath || '').toLowerCase() === String(outFull).toLowerCase()) { hit = outs[i]; break; }
  }
  if (!hit && outKey) {
    for (i = 0; i < outs.length; i++) if (String(outs[i].fullPath || '').toLowerCase() === String(outKey).toLowerCase()) { hit = outs[i]; break; }
  }
  if (!hit) { toast('未在该项目产出中找到对应产出', true); return; }
  S.page = 'detail';
  S.obOpen = false;
  S.detailView = 'out';
  S.detailKind = 'all';
  S.detailMark = 'all';
  S.outCat = 'all';
  S.query.detail = '';
  S.detailSel = null;
  S.outSel = hit.key;
  S.renaming = null;
  S.linkPicker = null;
  S.scrollSel = true;
  render();
}
/* RC24：显式设为当前激活项目（全部项目行 / 卡片、项目详情页头共用）。
   这是唯一会持久化 lastProjectPath 的界面入口（新建项目明确进入时除外）；
   先请求主进程，成功后才改本地状态，失败时界面保持原样。 */
async function setActiveFromUi(pid){
  var p = projectById(pid);
  if (!p) { toast('找不到该项目', true); return; }
  var r = null;
  try { r = await window.api.setActiveProject(p.path); } catch (e) {
    toast('设为当前失败：' + (e && e.message || e), true);
    return;
  }
  if (r && r.ok === false) { toast('设为当前失败：' + (r.error || '未知错误'), true); return; }
  if (S.state) { S.state.activeId = p.id; S.state.activeProject = p; }
  toast('已设为当前项目：' + codeJoin(p, p.name, ' '));
  render();
}

async function openDetailPage(){
  if (S.detailPath && projectByPath(S.detailPath)) { await openProject(projectByPath(S.detailPath).id); return; }
  var active = activeProject();
  if (active) { await openProject(active.id); return; }
  S.page = 'detail';
  S.detail = null;
  render();
}

/* 设置：整窗独立页。进入前记住来源页，返回应用时原样回到该页。 */
function openSettings(section){
  if (S.page !== 'settings') S.returnPage = S.page;
  S.page = 'settings';
  if (section) S.setting = section;
  S.resetConfirm = false;
  S.setQ = '';
  S.settingsForceTop = true;
  resetUpdateSourceTransient();
  render();
}
function settingsBack(){
  var back = S.returnPage || 'recent';
  if (back === 'settings') back = 'recent';
  S.page = back;
  S.setQ = '';
  S.resetConfirm = false;
  resetUpdateSourceTransient();
  render();
  // 停留在设置页期间详情可能已过期
  if (back === 'detail' && S.detailPath && S.detail) scheduleExternalNotesRefresh(S.detailPath);
}
function focusSettingsSearch(){
  var el = document.getElementById('set-search');
  if (el) { el.focus(); try { el.select(); } catch (e) {} return true; }
  return false;
}
function settingsJumpFirst(){
  var list = visibleSetSections();
  if (!list.length) return false;
  S.setting = list[0].key;
  S.setQ = '';
  S.resetConfirm = false;
  S.settingsForceTop = true;
  resetUpdateSourceTransient();
  render();
  return true;
}

/* RC21：顶栏胶囊 ↔ 240px 左侧栏。写入 config.ui.navLayout，重启保留。 */
async function toggleNavLayout(){
  var next = (S.ui && S.ui.navLayout === 'side') ? 'top' : 'side';
  S.ui.navLayout = next;
  applyUi();
  render();
  try {
    var r = await window.api.setUiSettings({ navLayout: next });
    if (r && r.ok && r.ui) S.ui = Object.assign({}, S.ui, r.ui);
    if (S.state && S.state.ui) S.state.ui.navLayout = next;
  } catch (e) {}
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
  // 保存开始时锁定条目 key：异步完成时若检查器已切到别的工程，
  // 只写内存，绝不把「已保存 / 按钮禁用」写到来不及保存的 B 上。
  var key = ta.dataset.key;
  var it = itemOf(key);
  if (!it) return noteSaveChain;
  var value = ta.value;
  var baseNote = ta.dataset.saved != null ? ta.dataset.saved : (it.note || '');
  if (value === baseNote) {
    updateNoteSaveState();
    return noteSaveChain;
  }
  setNoteStatus('保存中…');
  var snapshot = { key: key, projPath: it.projPath, relPath: it.relPath, kind: it.kind, draft: beginDraftSave(ta, value) };
  var queuedAt = noteSaveSeq;
  noteSaveChain = noteSaveChain.then(function(){
    // 排队期间前一次保存已有结果：写成了就沿用它的值作基线，避免连续保存误报冲突；
    // 用户在冲突确认里放弃了，这次排队的保存一并放弃。不能改读编辑框的基线，那里可能已是别处的内容。
    var done = noteSaveDone[key];
    if (done && done.seq > queuedAt) {
      if (done.dropped) { settleDraft(snapshot.draft, value, false); return; }
      baseNote = done.value;
    }
    return runNoteSave(snapshot, value, baseNote, quiet, false);
  });
  return noteSaveChain;
}
function finishNoteSave(r, snapshot, value, quiet){
  var key = snapshot.key;
  settleDraft(snapshot.draft, value, !!(r && r.ok));
  if (!r || !r.ok) {
    var curErr = document.getElementById('note-edit');
    if (curErr && curErr.dataset.key === key) {
      setNoteStatus('保存失败', true);
      updateNoteSaveState();
    }
    toast('备注保存失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  noteSaveDone[key] = { seq: ++noteSaveSeq, value: value, dropped: false };
  syncLocalNote(key, value);
  var cur = document.getElementById('note-edit');
  var mounted = !!(cur && cur.dataset.key === key);
  if (mounted) {
    markNoteSaved(value);
    setNoteStatus('已保存');
    flashNoteStatus();
  }
  updateNotePreviewNode(key, value);
  if (!quiet && mounted) toast('备注已保存');
}
function runNoteSave(snapshot, value, baseNote, quiet, force){
  var key = snapshot.key;
  var payload = {
    projectPath: snapshot.projPath, relPath: snapshot.relPath,
    note: value, kind: snapshot.kind, baseNote: baseNote
  };
  if (force) payload.force = true;
  return window.api.saveNote(payload).then(function(r){
    if (r && r.conflict) {
      var latest = r.currentNote != null ? String(r.currentNote) : '';
      var preview = latest.length > 600 ? latest.slice(0, 600) + '…' : latest;
      var overwrite = false;
      try {
        overwrite = window.confirm(
          '这条备注刚在其他软件里更新过。\n\n磁盘上的最新内容：\n' + (preview || '（空）') +
          '\n\n点“确定”：用你当前输入的内容覆盖它。\n点“取消”：放弃你这次的输入，载入最新内容。'
        );
      } catch (e) { overwrite = false; }
      if (overwrite) {
        return window.api.saveNote({
          projectPath: snapshot.projPath, relPath: snapshot.relPath,
          note: value, kind: snapshot.kind, baseNote: latest, force: true
        }).then(function(r2){ finishNoteSave(r2, snapshot, value, quiet); })
          .catch(function(e){ finishNoteSave({ ok:false, error:(e && e.message) || e }, snapshot, value, quiet); });
      }
      noteSaveDone[key] = { seq: ++noteSaveSeq, value: latest, dropped: true };
      settleDraft(snapshot.draft, value, false);
      dropDraft(snapshot.draft);
      syncLocalNote(key, latest);
      var curC = document.getElementById('note-edit');
      if (curC && curC.dataset.key === key) {
        curC.value = latest;
        curC.dataset.saved = latest;
        updateNoteSaveState();
        setNoteStatus('已载入最新内容');
      }
      updateNotePreviewNode(key, latest);
      toast('已载入别处的最新备注，未覆盖对方修改');
      return;
    }
    finishNoteSave(r, snapshot, value, quiet);
  }).catch(function(e){
    finishNoteSave({ ok:false, error:(e && e.message) || e }, snapshot, value, quiet);
  });
}
function updateNoteSaveState(){
  var ta = document.getElementById('note-edit');
  var btn = document.getElementById('note-save');
  if (!ta || !btn) return;
  var saved = ta.dataset.saved != null ? ta.dataset.saved : '';
  btn.disabled = ta.value === saved;
}
function markNoteSaved(value){
  var ta = document.getElementById('note-edit');
  if (ta) ta.dataset.saved = value;
  updateNoteSaveState();
}
var noteStatusTimer = null;
function flashNoteStatus(){
  clearTimeout(noteStatusTimer);
  noteStatusTimer = setTimeout(function(){
    var el = document.getElementById('note-status');
    if (el && el.textContent === '已保存') { el.textContent = ''; el.classList.remove('is-ok'); }
  }, 2200);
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
  el.classList.toggle('is-ok', !isErr && text === '已保存');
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
  var snapshot = { key: it.key, projPath: it.projPath, relPath: it.relPath, kind: it.kind };
  syncLocalMark(it.key, next);
  reconcileRecentSel();
  reconcileDetailSel();
  render();
  await noteSaveChain;
  var r = await window.api.setMark({ projectPath: snapshot.projPath, relPath: snapshot.relPath, mark: next, kind: snapshot.kind, baseMark: prev });
  if (r && r.conflict) {
    syncLocalMark(snapshot.key, prev);
    reconcileRecentSel();
    reconcileDetailSel();
    render();
    await refreshStateSilent();
    if (S.page === 'detail') await refreshDetailSilent();
    reconcileRecentSel();
    reconcileDetailSel();
    render();
    toast('这个工程的标记刚在其他软件里改过，已同步最新状态', true);
    return;
  }
  if (!r || !r.ok) {
    syncLocalMark(snapshot.key, prev);
    reconcileRecentSel();
    reconcileDetailSel();
    render();
    toast('标记保存失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  await refreshStateSilent(true);
  if (S.page === 'detail') await refreshDetailSilent(true);
  reconcileRecentSel();
  reconcileDetailSel();
  renderPreservingDrafts();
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
  flushDrafts();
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
  moveStoredDrafts(it.projPath, it.relPath, r.newRelPath);
  await refreshStateSilent(true);
  if (S.page === 'detail') {
    await refreshDetailSilent(true);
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
  closeDefaultsModal();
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
/* RC39 启动自动同步通知：结果从主进程推送 / 启动后主动拉取；按 runId 去重。
   - 更新 S.state.plugins 为最新状态（设置页下次进入直接显示已是最新 / 旧版）；
   - 轻量提示依次 toast，不打断当前操作；设置 → 软件与插件页保留同内容提示条。 */
var pluginAutoSyncNoticeTimers = [];
function applyPluginAutoSyncResult(result){
  if (!result || result.skipped) return false;
  if (S.pluginAutoSync && S.pluginAutoSync.runId && S.pluginAutoSync.runId === result.runId) return false;
  S.pluginAutoSync = result;
  if (result.state && S.state) S.state.plugins = result.state;
  var notices = Array.isArray(result.notices) ? result.notices : [];
  if (notices.length) {
    pluginAutoSyncNoticeTimers.forEach(function(t){ clearTimeout(t); });
    pluginAutoSyncNoticeTimers = [];
    notices.forEach(function(n, i){
      var show = function(){
        if (!n || !n.text) return;
        var isErr = n.code === 'update-failed' || n.code === 'needs-manual';
        toast(String(n.text), isErr);
      };
      if (i === 0) show();
      else pluginAutoSyncNoticeTimers.push(setTimeout(show, i * 2800));
    });
  }
  if (S.page === 'settings' && S.setting === 'plugins') render();
  return true;
}
async function pullPluginAutoSyncResult(){
  if (!window.api || typeof window.api.getPluginAutoSync !== 'function') return;
  try {
    var r = await window.api.getPluginAutoSync();
    if (r && r.ok && r.result) applyPluginAutoSyncResult(r.result);
  } catch (e) {}
}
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
  // 忙碌状态（检查中 / 下载中 / 已下载待安装）结束后清除「请稍候再切换更新源」类错误提示；
  // 地址无效等其他错误保留，直到重新提交或切换分区。
  if (S.updateSourceErrorKind === 'busy' && !updateStatusIsBusy(u)) {
    S.updateSourceError = '';
    S.updateSourceErrorKind = '';
  }
  renderUpdateBadge();
  if (!S.obOpen && S.page === 'settings' && S.setting === 'about') {
    // 后台 update:state 触发的重绘保留正在输入的更新源地址与焦点。
    var ae = document.activeElement;
    if (ae && ae.id === 'update-custom-url') {
      S.updateCustomDraft = ae.value;
      S.focusKey = 'settings-update-custom-url';
    }
    render();
  }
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
/* RC37：保存更新源选择并立即刷新设置页 / 顶栏更新状态。成功返回 { ok:true, state }。 */
async function submitUpdateSource(payload){
  if (S.updateSourceSaving) return { ok:false, error:'正在保存更新源设置，请稍候' };
  S.updateSourceSaving = true;
  S.updateSourceError = '';
  S.updateSourceErrorKind = '';
  var r = null;
  try { r = await window.api.setUpdateSource(payload || {}); }
  catch (e) { r = { ok:false, error: String(e && e.message || e) }; }
  S.updateSourceSaving = false;
  if (!r || !r.ok) {
    S.updateSourceError = (r && r.error) || '保存更新源失败';
    S.updateSourceErrorKind = (r && r.code) || 'error';
    if (r && r.state) S.update = r.state;
    return { ok:false, error: S.updateSourceError, code: S.updateSourceErrorKind, state: r && r.state };
  }
  var stt = r.state || null;
  if (stt) {
    S.update = stt;
    if (S.state) {
      S.state.config = Object.assign({}, S.state.config || {});
      S.state.config.updateSource = stt.updateSource;
      S.state.config.updateCustomUrl = stt.updateCustomUrl;
    }
  }
  S.updateSourcePicked = null;
  S.updateCustomDraft = null;
  S.updateSourceError = '';
  S.updateSourceErrorKind = '';
  renderUpdateBadge();
  return { ok:true, state: stt };
}
function updateSourceFeedText(){
  var u = updateState();
  return u.feedLabel || UPDATE_FEED_LABELS[updateSourceConfigured().source] || UPDATE_FEED_LABELS.domestic;
}
async function setUpdateSourceFromUi(val){
  if (val !== 'domestic' && val !== 'github' && val !== 'custom') return;
  if (S.updateSourceSaving) return;
  var cfg = updateSourceConfigured();
  if (val === 'custom') {
    if (S.updateSourcePicked === 'custom') {
      // 已处于自定义选择态：只聚焦地址输入框，不清已输入草稿与已显示错误。
      S.focusKey = 'settings-update-custom-url';
      render();
      return;
    }
    if (cfg.source === 'custom') {
      // 当前生效源就是自定义：展开输入框并聚焦，保留未提交草稿（如有）与错误提示，不重复保存。
      S.updateSourcePicked = 'custom';
      if (S.updateCustomDraft == null) S.updateCustomDraft = cfg.customUrl || '';
      S.focusKey = 'settings-update-custom-url';
      render();
      return;
    }
    S.updateSourceError = '';
    S.updateSourceErrorKind = '';
    S.updateSourcePicked = 'custom';
    S.updateCustomDraft = cfg.customUrl || '';
    if (!cfg.customUrl) {
      // 还没有保存过的自定义地址：只展开输入框，等填写后按回车或点「保存地址」。
      S.focusKey = 'settings-update-custom-url';
      render();
      return;
    }
    // 之前保存过合法自定义地址：点「自定义地址」直接切回该地址并保存。
    var r = await submitUpdateSource({ source:'custom', customUrl: cfg.customUrl });
    if (r && r.ok) {
      S.focusKey = 'settings-update-source-custom';
      render();
      toast('已切换更新源：' + updateSourceFeedText());
    } else {
      S.updateSourcePicked = 'custom';
      S.updateCustomDraft = cfg.customUrl;
      S.focusKey = 'settings-update-source-custom';
      render();
      toast('切换更新源失败：' + ((r && r.error) || '未知错误'), true);
    }
    return;
  }
  var r2 = await submitUpdateSource({ source: val });
  if (r2 && r2.ok) {
    S.focusKey = 'settings-update-source-' + val;
    render();
    toast('已切换更新源：' + updateSourceFeedText());
  } else {
    S.updateSourcePicked = null;
    S.updateCustomDraft = null;
    S.focusKey = 'settings-update-source-' + updateSourceConfigured().source;
    render();
    toast('切换更新源失败：' + ((r2 && r2.error) || '未知错误'), true);
  }
}
async function saveUpdateCustomUrlFromUi(){
  if (S.updateSourceSaving) return;
  var input = document.getElementById('update-custom-url');
  var raw = input ? input.value : (S.updateCustomDraft != null ? S.updateCustomDraft : updateSourceConfigured().customUrl);
  S.updateSourcePicked = 'custom';
  S.updateCustomDraft = raw;
  var r = await submitUpdateSource({ source:'custom', customUrl: raw });
  if (r && r.ok) {
    S.focusKey = 'settings-update-source-custom';
    render();
    toast('已切换更新源：' + updateSourceFeedText());
  } else {
    var msg = (r && r.error) || '请检查地址';
    S.updateSourcePicked = 'custom';
    S.updateCustomDraft = raw;
    S.focusKey = 'settings-update-custom-url';
    render();
    // 地址本身无效 →「更新源地址无效」；正在检查 / 下载 / 待安装等忙碌拒绝 →「切换更新源失败（请稍候）」。
    if (r && r.code === 'invalid') toast('更新源地址无效：' + msg, true);
    else toast('切换更新源失败：' + msg, true);
  }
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

  // 默认值弹窗：点遮罩关闭
  if (e.target && e.target.id === 'defaults-modal') { closeDefaultsModal(); return; }
  // 新建项目弹窗：点遮罩关闭（创建中不关闭）
  if (e.target && e.target.id === 'new-project-modal') { if (!S.newProj.busy) closeNewProjectModal(); return; }

  // 快捷键录制态：再点「修改快捷键」取消录制；点击其它控件（切页 / 返回 / 开关等）先结束录制恢复原快捷键，再继续原操作。
  if (S.shortcutRecording || S.shortcutSaving) {
    var recBtn = e.target && e.target.closest ? e.target.closest('[data-act="shortcut-record"]') : null;
    if (recBtn) {
      e.preventDefault();
      if (!S.shortcutSaving) await cancelShortcutRecording();
      return;
    }
    if (S.shortcutSaving) { e.preventDefault(); return; }
    await cancelShortcutRecording({ silent:true });
  }

  var themeToggle = e.target.closest('#theme-toggle');
  if (themeToggle) { await toggleTheme(); return; }

  var navToggle = e.target.closest('#nav-toggle');
  if (navToggle) { await toggleNavLayout(); return; }

  var sideSettings = e.target.closest('#side-settings');
  if (sideSettings) {
    S.query.detail = '';
    S.renaming = null;
    openSettings();
    return;
  }

  var nav = e.target.closest('.navi');
  if (nav) {
    var page = nav.dataset.page;
    S.query.detail = '';
    S.renaming = null;
    if (page === 'detail') { await openDetailPage(); return; }
    if (page === 'settings') { openSettings(); return; }
    S.page = page;
    if (page === 'recent') S.selected = null;
    render();
    return;
  }

  // RC30 Phase A：显式「设为当前项目」按钮必须早于 [data-proj] 处理，
  // 否则点在项目行 / 卡片内部会被行级 data-proj 抢走；只有这个显式动作会切换当前激活并写盘。
  var setActiveEl = e.target.closest('[data-act="set-active"]');
  if (setActiveEl) {
    e.preventDefault();
    await setActiveFromUi(setActiveEl.dataset.id);
    return;
  }

  // RC30 Phase A：普通点击行 / 卡片本体或卡片箭头只进入项目详情查看（openProject 默认不激活），
  // 行 / 卡片内的嵌套按钮与控件（标记、打开文件夹、产出等 data-act / 分段 / 开关）交给各自处理器，
  // 不会被行级 data-proj 拦截，也不会冒泡触发设为当前。
  var proj = e.target.closest('[data-proj]');
  if (proj) {
    var projCtrl = e.target.closest('button, a, input, select, textarea, [role="button"], [data-act], [data-seg], [data-ui], [data-fold-group], [data-fold-month]');
    if (!projCtrl || projCtrl === proj) { await openProject(proj.dataset.proj); return; }
  }

  var seg = e.target.closest('[data-seg]');
  if (seg) {
    var type = seg.dataset.seg, val = seg.dataset.val;
    if (type === 'kind') { S.kind = val; reconcileRecentSel(); }
    else if (type === 'mark') {
      S.recentMark = (val === 'main' || val === 'key' || val === 'test') ? val : 'all';
      reconcileRecentSel();
    }
    else if (type === 'wall') {
      S.wallMode = val === 'list' ? 'list' : 'cards';
      if (S.state) {
        if (S.state.config) S.state.config.wallMode = S.wallMode;
        S.state.wallMode = S.wallMode;
      }
      if (seg.dataset.focusKey) S.focusKey = seg.dataset.focusKey;
      render();
      try { await window.api.setWallMode(S.wallMode); } catch (e) {}
      return;
    }
    else if (type === 'recentView') {
      var rv = val === 'outputs' ? 'outputs' : 'changes';
      S.recentView = rv;
      resetRecentOutShown();
      if (S.state) {
        if (S.state.config) S.state.config.recentView = rv;
        S.state.recentView = rv;
      }
      if (rv === 'outputs' && !S.recentOutputs.loaded) S.recentOutputs.loading = true;
      if (seg.dataset.focusKey) S.focusKey = seg.dataset.focusKey;
      render();
      try { await window.api.setRecentView(rv); } catch (e) {}
      if (rv === 'outputs') loadRecentOutputs(false);
      return;
    }
    else if (type === 'recentOutType') {
      S.recentOutType = (val === 'video' || val === 'image' || val === 'audio' || val === 'sequence' || val === 'other') ? val : 'all';
      resetRecentOutShown();
      if (seg.dataset.focusKey) S.focusKey = seg.dataset.focusKey;
      render();
      return;
    }
    else if (type === 'group') { await setWallGroup(val); return; }
    if (seg.dataset.focusKey) S.focusKey = seg.dataset.focusKey;
    render();
    return;
  }

  var fold = e.target.closest('[data-fold-group]');
  if (fold) { await toggleGroup(fold.dataset.foldGroup); return; }
  var foldLegacy = e.target.closest('[data-fold-month]');
  if (foldLegacy) { await toggleGroup(foldLegacy.dataset.foldMonth); return; }

  var uiBtn = e.target.closest('[data-ui]');
  if (uiBtn) {
    if (uiBtn.dataset.focusKey) S.focusKey = uiBtn.dataset.focusKey;
    await setUiChoice(uiBtn.dataset.ui, uiBtn.dataset.val);
    return;
  }

  var dv = e.target.closest('[data-dv]');
  if (dv) {
    S.detailView = dv.dataset.dv;
    S.renaming = null;
    S.detailSel = null;
    S.outSel = null;
    S.query.detail = '';
    if (dv.dataset.focusKey) S.focusKey = dv.dataset.focusKey;
    render();
    return;
  }

  var ek = e.target.closest('[data-ekind]');
  if (ek) {
    S.detailKind = ek.dataset.ekind;
    S.outSel = null;
    reconcileDetailSel();
    if (ek.dataset.focusKey) S.focusKey = ek.dataset.focusKey;
    render();
    return;
  }

  var em = e.target.closest('[data-emark]');
  if (em) {
    var emv = em.dataset.emark;
    S.detailMark = (emv === 'main' || emv === 'key' || emv === 'test') ? emv : 'all';
    S.outSel = null;
    reconcileDetailSel();
    if (em.dataset.focusKey) S.focusKey = em.dataset.focusKey;
    render();
    return;
  }

  var oc = e.target.closest('[data-ocat]');
  if (oc) {
    S.outCat = oc.dataset.ocat;
    S.outSel = null;
    if (oc.dataset.focusKey) S.focusKey = oc.dataset.focusKey;
    render();
    return;
  }

  var set = e.target.closest('[data-set]');
  if (set) {
    S.setting = set.dataset.set;
    S.setQ = '';
    S.setComposing = false;
    S.demoConfirm = false;
    S.defaults = { author:'', resolution:'' };
    S.resetConfirm = false;
    S.settingsForceTop = true;
    // 切换分区同样清空更新源的临时编辑态（未保存草稿 / 待保存选项 / 错误提示）。
    resetUpdateSourceTransient();
    render();
    try { await window.api.setSettingsSection(S.setting); } catch (err) {}
    return;
  }

  var dep = e.target.closest('[data-deploy-id]');
  if (dep) { await deployPluginTargets([dep.dataset.deployId]); return; }

  var act = e.target.closest('[data-act]');
  if (act) {
    var a = act.dataset.act;
    if (act.dataset.focusKey) S.focusKey = act.dataset.focusKey;
    if (a === 'focus-search') { focusPageSearch(); return; }
    if (a === 'settings-back') { settingsBack(); return; }
    if (a === 'ui-reset-open') { S.resetConfirm = true; S.focusKey = 'settings-ui-reset-confirm'; render(); return; }
    if (a === 'ui-reset-cancel') { S.resetConfirm = false; S.focusKey = 'settings-ui-reset-open'; render(); return; }
    if (a === 'ui-reset-confirm') { await resetUiSettings(); return; }
    if (a === 'insp-drag') { return; }
    if (a === 'goto-all') { S.page = 'all'; S.detail = null; render(); return; }
    if (a === 'rescan') {
      await loadState({ keepOnboarding:true, force:true });
      if (S.page === 'recent' && S.recentView === 'outputs') await loadRecentOutputs(true);
      toast('已重新扫描');
      return;
    }
    if (a === 'choose-root') { await chooseProjectsRoot(); return; }
    if (a === 'show-copy') { await showHiddenCopy(act.dataset.path); return; }
    if (a === 'reveal-config') { await window.api.revealConfig(); return; }
    if (a === 'load-demo') { await settingsLoadDemo(false); return; }
    if (a === 'rescan-plugins') { await refreshPluginStatus(true); await loadSoftwareIcons(true); toast('已重新检测插件状态'); return; }
    if (a === 'deploy-all') { await deployPluginTargets('all'); return; }
    if (a === 'deploy-one') { return; }
    if (a === 'only-active') { S.onlyActive = !S.onlyActive; reconcileRecentSel(); S.focusKey = 'recent-only-active'; render(); return; }
    if (a === 'recent-mark-all') { S.recentMark = 'all'; reconcileRecentSel(); S.focusKey = ['recent-empty-mark-all', 'recent-mark-all']; render(); return; }
    if (a === 'recent-filters-clear') {
      S.recentMark = 'all'; S.kind = 'all'; S.onlyActive = false; S.query.recent = ''; reconcileRecentSel(); S.focusKey = ['recent-empty-filters-clear', 'recent-kind-all']; render(); return;
    }
    if (a === 'recent-outs-retry') { await loadRecentOutputs(true); return; }
    if (a === 'recent-out-focus-current') {
      var wasFocusOn = !!S.recentOutFocus;
      var prevFocusId = currentFocusProjectId();
      if (window.api && typeof window.api.getFocusProject === 'function') {
        try {
          var fpr = await window.api.getFocusProject();
          if (fpr && fpr.ok && S.state) S.state.focusProject = fpr.focusProject || null;
        } catch (e) {}
      }
      var nextFocusId = currentFocusProjectId();
      if (!nextFocusId) {
        if (wasFocusOn) { S.recentOutFocus = false; resetRecentOutShown(); reconcileRecentOutSel(); render(); }
        toast('未确定当前项目，无法聚焦', true);
        return;
      }
      if (wasFocusOn && prevFocusId && nextFocusId !== prevFocusId) {
        // 已在聚焦态但当前打开工程已切到别的项目：跟随切到新项目，而不是误关聚焦
        resetRecentOutShown();
        reconcileRecentOutSel();
        S.focusKey = 'recent-out-focus-current';
        render();
        return;
      }
      S.recentOutFocus = !wasFocusOn;
      resetRecentOutShown();
      reconcileRecentOutSel();
      S.focusKey = 'recent-out-focus-current';
      render();
      return;
    }
    if (a === 'recent-out-focus-clear') {
      S.recentOutFocus = false;
      resetRecentOutShown();
      reconcileRecentOutSel();
      S.focusKey = 'recent-out-focus-current';
      render();
      return;
    }
    if (a === 'recent-outs-clear') {
      S.recentOutType = 'all'; S.query.out = ''; resetRecentOutShown(); S.focusKey = 'recent-out-type-all'; render(); return;
    }
    if (a === 'recent-outs-more') {
      S.recentOutShown = recentOutShownLimit() + RECENT_OUTS_PAGE_SIZE;
      S.focusKey = 'recent-outs-more';
      render();
      return;
    }
    if (a === 'open-recent-output') { await openRecentOutputAction(act, false); return; }
    if (a === 'open-recent-output-folder') { await openRecentOutputAction(act, true); return; }
    if (a === 'jump-recent-output') {
      if (!act.dataset.rproj) { toast('找不到所属项目', true); return; }
      await openRelatedOutput(act.dataset.rproj, act.dataset.outKey || '', act.dataset.outFull || '');
      return;
    }
    if (a === 'detail-filters-clear') { detailFiltersClear(); S.focusKey = ['detail-empty-filters-clear', 'detail-kind-all']; render(); return; }
    if (a === 'open-file') { openFile(act.dataset.key); return; }
    if (a === 'open-related-out') { await openRelatedOutput(act.dataset.rproj || '', act.dataset.key || '', act.dataset.outfull || ''); return; }
    if (a === 'retry-related-outs') { retryRelatedOutputs(); return; }
    if (a === 'open-source') {
      if (!act.dataset.path) return;
      var osr = await window.api.openFile(act.dataset.path);
      if (!osr || !osr.ok) toast('打开失败：' + ((osr && osr.error) || '未知错误'), true);
      return;
    }
    if (a === 'link-open') { openLinkPicker(); return; }
    if (a === 'link-cancel') { closeLinkPicker(); return; }
    if (a === 'link-confirm') { await confirmLinkPick(); return; }
    if (a === 'linkpick-item') {
      var lpi = act.closest('.linkpick-item');
      var lpiIdx = lpi ? Number(lpi.dataset.index) : -1;
      if (lpiIdx >= 0) await confirmLinkPick(lpiIdx);
      return;
    }
    if (a === 'open-file-out') {
      var ofr = await window.api.openFile(act.dataset.path);
      if (!ofr || !ofr.ok) toast('打开失败：' + ((ofr && ofr.error) || '未知错误'), true);
      return;
    }
    if (a === 'show-in-folder') {
      var sfr;
      if (act.dataset.outFolder === '1' && window.api && typeof window.api.openOutputFolder === 'function') {
        sfr = await window.api.openOutputFolder({
          projectPath: act.dataset.projectPath || '',
          fullPath: act.dataset.path || '',
          relPath: act.dataset.relPath || '',
          kind: act.dataset.kind || 'file',
          first: act.dataset.first || '',
          prefix: act.dataset.prefix || ''
        });
      } else {
        sfr = await window.api.showInFolder(act.dataset.path);
      }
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
    if (a === 'row-mark') {
      // 行内标记按钮不带 key；从所在行（最近改动 .rrow / 详情 .erow）取，两处共用。
      var rowEl = act.closest('.rrow, .erow');
      var rowIt = itemOf((rowEl && rowEl.dataset.key) || act.dataset.key);
      if (rowIt && act.dataset.mark) await toggleMark(rowIt, act.dataset.mark);
      return;
    }
    if (a === 'save-note') { await saveNote(false); return; }
    if (a === 'save-output-note') { await saveOutputNote(false); return; }
    if (a === 'rename-open') { await openRename(itemOf(currentEngKey())); return; }
    if (a === 'rename-cancel') { cancelRename(); return; }
    if (a === 'rename-confirm') { await confirmRename(itemOf(currentEngKey())); return; }
    if (a === 'close-insp') {
      if (S.page === 'detail') S.detailSel = null; else S.selected = null;
      render();
      return;
    }
    if (a === 'close-out-insp') { S.outSel = null; S.linkPicker = null; render(); return; }
    if (a === 'close-recent-out-insp') { S.recentOutSel = null; S.linkPicker = null; render(); return; }
    if (a === 'go-about') { openSettings('about'); return; }
    if (a === 'save-defaults') { await saveDefaultsFromUi(); return; }
    if (a === 'defaults-open') { openDefaultsModal(); return; }
    if (a === 'defaults-save') { await saveDefaultsFromUi(); return; }
    if (a === 'defaults-cancel') { closeDefaultsModal(); return; }
    if (a === 'new-project') { await openNewProjectModal(); return; }
    if (a === 'new-project-cancel') { if (!S.newProj.busy) closeNewProjectModal(); return; }
    if (a === 'new-project-create') { await submitNewProject(); return; }
    if (a === 'demo-overwrite') { await settingsLoadDemo(true); return; }
    if (a === 'demo-cancel') { S.demoConfirm = false; render(); return; }
    if (a === 'pick-blender') { toast('请在 Blender 安装后重新检测插件目录'); return; }
    if (a === 'plugin-help') { toast('插件只读取项目信息，不改动工程文件'); return; }
    if (a === 'check-update') { await checkForUpdatesFromUi(); return; }
    if (a === 'download-update') { await downloadUpdateFromUi(); return; }
    if (a === 'set-update-source') { await setUpdateSourceFromUi(act.dataset.val); return; }
    if (a === 'save-update-custom') { await saveUpdateCustomUrlFromUi(); return; }
    if (a === 'toggle-close-to-tray') { await setDesktopChoice('closeToTray', !desktopState().closeToTray); return; }
    if (a === 'toggle-global-shortcut') { await setDesktopChoice('globalShortcut', !desktopState().globalShortcut); return; }
    if (a === 'set-naming-mode') { await setNamingModeChoice(act.dataset.kind, act.dataset.val); return; }
    if (a === 'shortcut-record') { await startShortcutRecording(); return; }
    if (a === 'shortcut-reset') { await resetDesktopShortcut(); return; }
    if (a === 'restart-install') { toast('请关闭软件后运行下载好的安装包完成更新'); return; }
    if (a === 'ob-reopen') { openOnboarding(); return; }
    return;
  }

  /* RC39 反馈 E：最近产出行单击选中并在右侧打开产出详情（不跳项目详情）；行内按钮仍交给各自处理器。 */
  var outRow = e.target.closest('.recent-out-row[data-out-key]');
  if (outRow) {
    if (e.target.closest('button, a, input, select, textarea, [role="button"], [data-act], [data-seg]')) return;
    if (S.page !== 'recent' || S.recentView !== 'outputs') return;
    S.recentOutSel = outRow.dataset.outKey || null;
    render();
    return;
  }

  var row = e.target.closest('.rrow[data-key], .erow[data-key], .orow[data-key]');
  if (row) {
    if (row.classList.contains('orow')) {
      S.detailSel = null;
      S.outSel = row.dataset.key;
      S.scrollSel = true;
      render();
    } else if (S.page === 'detail') {
      S.detailSel = row.dataset.key;
      S.outSel = null;
      S.scrollSel = true;
      render();
    } else {
      selectRecent(row.dataset.key);
    }
    return;
  }
});

document.addEventListener('dblclick', async function(e){
  if (S.obOpen) return;
  var outRowDbl = e.target.closest('.recent-out-row[data-out-key]');
  if (outRowDbl) {
    if (e.target.closest('button, a, input, select, textarea, [role="button"], [data-act]')) return;
    var orr = recentOutputRowByKey(outRowDbl.dataset.outKey || '');
    if (!orr || orr.missing || orr.exists === false) return;
    var ro = await window.api.openRecentOutput({
      projectPath: orr.projPath || '', fullPath: orr.fullPath || '', relPath: orr.relPath || '',
      kind: orr.kind || 'file', first: orr.first || ''
    });
    if (!ro || !ro.ok) toast('打开文件失败：' + ((ro && ro.error) || '未知错误'), true);
    return;
  }
  var orow = e.target.closest('.orow[data-key]');
  if (orow && orow.dataset.key) {
    var lo = outputByKey(orow.dataset.key);
    var openPath = lo && lo.fullPath ? lo.fullPath : (orow.dataset.key.indexOf('ledger:') === 0 ? '' : orow.dataset.key);
    if (!openPath) return;
    var r0 = await window.api.openFile(openPath);
    if (!r0 || !r0.ok) toast('打开失败：' + ((r0 && r0.error) || '未知错误'), true);
    return;
  }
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
  if (wr && S.page === 'all' && !(e.target.closest && e.target.closest('[data-act="set-active"]'))) {
    var p = projectById(wr.dataset.proj);
    if (p) await window.api.openFolder(p.path);
  }
});

document.addEventListener('change', function(e){
  if (e.target && e.target.id === 'detail-proj-switch') {
    var pid = e.target.value;
    if (pid) openProject(pid);
  }
  if (e.target && e.target.id === 'output-status-select') {
    setOutputStatusFromUi(e.target.value);
  }
});

document.addEventListener('focusout', function(e){
  if (suppressNoteFocusSave) return;
  // 外部备注同步会整页重绘替换 textarea：被移除的旧输入框触发的 focusout 不算用户失焦，不能触发保存。
  var connected = e.target && (typeof e.target.isConnected === 'boolean' ? e.target.isConnected : document.documentElement.contains(e.target));
  if (!connected) return;
  if (e.target && e.target.id === 'note-edit') saveNote(true);
  if (e.target && e.target.id === 'output-note-edit') saveOutputNote(true);
});

document.addEventListener('input', function(e){
  if (e.target && (e.target.id === 'np-id' || e.target.id === 'np-name' || e.target.id === 'np-client')) {
    scheduleNewProjectPreview();
    return;
  }
  if (e.target && e.target.id === 'set-search') {
    S.setQ = e.target.value;
    S.resetConfirm = false;
    // 中文输入法组合期间不重绘，避免打断拼音与光标；组合结束后由 compositionend 更新。
    if (e.isComposing || S.setComposing) return;
    S.pendingHitScroll = true;
    updateSettingsContent();
    return;
  }
  var q = e.target.closest ? e.target.closest('[data-q]') : null;
  if (q) {
    S.query[q.dataset.q] = q.value;
    S.focusQ = q.dataset.q;
    if (q.dataset.q === 'detail') { reconcileDetailSel(); reconcileOutSel(); }
    else if (q.dataset.q === 'recent') reconcileRecentSel();
    else if (q.dataset.q === 'out') resetRecentOutShown();
    render();
    return;
  }
  if (e.target && e.target.id === 'note-edit') { updateNoteSaveState(); recordDraft(e.target); return; }
  if (e.target && e.target.id === 'update-custom-url') { S.updateCustomDraft = e.target.value; return; }
  if (e.target && e.target.id === 'output-note-edit') { updateOutputNoteSaveState(); recordDraft(e.target); return; }
  if (e.target && e.target.id === 'linkpick-search') {
    if (!S.linkPicker) return;
    if (e.isComposing || S.linkPickComposing) return;
    S.linkPicker.query = e.target.value;
    S.linkPicker.active = 0;
    S.linkPicker.error = '';
    S.focusKey = 'linkpick-search';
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

document.addEventListener('compositionstart', function(e){
  if (e.target && e.target.id === 'set-search') S.setComposing = true;
  if (e.target && e.target.id === 'linkpick-search') S.linkPickComposing = true;
  if (e.target && (e.target.id === 'set-author' || e.target.id === 'set-resolution')) S.defaultsComposing = true;
});
document.addEventListener('compositionend', function(e){
  if (e.target && (e.target.id === 'set-author' || e.target.id === 'set-resolution')) S.defaultsComposing = false;
  if (e.target && e.target.id === 'linkpick-search') {
    S.linkPickComposing = false;
    if (S.linkPicker) {
      S.linkPicker.query = e.target.value;
      S.linkPicker.active = 0;
      S.linkPicker.error = '';
      S.focusKey = 'linkpick-search';
      render();
    }
  }
  if (e.target && e.target.id === 'set-search') {
    S.setComposing = false;
    S.setQ = e.target.value;
    S.resetConfirm = false;
    S.pendingHitScroll = true;
    updateSettingsContent();
  }
});
/* ---------- 快捷键录制：捕获阶段拦截键盘，避免触发其它快捷键 / 搜索框快捷键 ---------- */
function onShortcutRecordKeydown(e){
  if (!S.shortcutRecording) return;
  e.preventDefault();
  e.stopPropagation();
  if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
  if (S.shortcutSaving) return;
  if (e.repeat) return;
  if (e.key === 'Escape' || e.key === 'Esc') {
    cancelShortcutRecording();
    return;
  }
  var mod = window.PstShortcutAccel;
  if (!mod || typeof mod.acceleratorFromEvent !== 'function') {
    S.shortcutRecording = false;
    S.shortcutPreview = '';
    setShortcutFeedback('err', '快捷键模块未加载，无法录制');
    try { window.api.endShortcutCapture(); } catch (err) {}
    render();
    toast('快捷键模块未加载，无法录制', true);
    return;
  }
  var res = mod.acceleratorFromEvent(e);
  if (res && res.ok) {
    submitRecordedShortcut(res.accelerator);
    return;
  }
  if (res && res.code === 'modifier-only') {
    S.shortcutPreview = res.preview || '';
    var hintEl = document.querySelector('[data-shortcut-record-hint]');
    if (hintEl) {
      hintEl.textContent = (S.shortcutPreview ? '当前按下：' + S.shortcutPreview + ' — ' : '') + '仅修饰键无效，请继续按下主键（Esc 取消）';
      hintEl.classList.add('is-err');
    }
    return;
  }
  if (res && res.code === 'escape') {
    cancelShortcutRecording();
    return;
  }
  S.shortcutPreview = '';
  setShortcutFeedback('err', (res && res.error) || '不支持的按键，请换一组组合键');
  render();
  focusShortcutControl('[data-act="shortcut-record"]');
}
function onShortcutRecordKeyup(e){
  if (!S.shortcutRecording && !S.shortcutSaving) return;
  e.preventDefault();
  e.stopPropagation();
  if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
}
window.addEventListener('keydown', onShortcutRecordKeydown, true);
window.addEventListener('keyup', onShortcutRecordKeyup, true);
window.addEventListener('blur', function(){
  if (S.shortcutRecording && !S.shortcutSaving) cancelShortcutRecording({ silent:true });
});
window.addEventListener('beforeunload', function(){
  if (S.shortcutRecording) { try { window.api.endShortcutCapture(); } catch (e) {} }
});
window.addEventListener('pagehide', function(){
  if (S.shortcutRecording) { try { window.api.endShortcutCapture(); } catch (e) {} }
});

document.addEventListener('keydown', function(e){
  if (e.key === 'Escape' && newProjectModalOpen()) {
    e.preventDefault();
    if (!S.newProj.busy) closeNewProjectModal();
    return;
  }
  if (newProjectModalOpen() && e.key === 'Enter' && e.target && /^np-(id|name|client)$/.test(e.target.id || '')) {
    if (e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submitNewProject();
    return;
  }
  if (e.key === 'Escape' && defaultsModalOpen()) {
    e.preventDefault();
    closeDefaultsModal();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && S.page === 'settings' && (e.key === 'f' || e.key === 'F')) {
    e.preventDefault();
    focusSettingsSearch();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    focusPageSearch();
    return;
  }
  if (S.obOpen) return;
  if (S.linkPicker) {
    // 中文输入法组合期间方向键 / Esc / Enter 均交给输入法处理，避免误移动高亮或关闭选择器。
    if (e.isComposing || e.keyCode === 229 || S.linkPickComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!S.linkPicker.busy) closeLinkPicker();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveLinkPick(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (e.key === 'Enter') {
      var lpTarget = e.target;
      if (lpTarget && lpTarget.id === 'linkpick-search') {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        confirmLinkPick();
      }
      // 其它（列表项 / 取消 / 确认按钮）走原生按钮点击
      return;
    }
  }
  var tag = (e.target.tagName || '').toLowerCase();
  var typing = tag === 'input' || tag === 'textarea' || tag === 'select';

  if (typing) {
    if ((e.target.id === 'set-author' || e.target.id === 'set-resolution') && e.key === 'Enter') {
      // 中文输入法回车确认候选时不保存，避免误关弹窗。
      if (e.isComposing || e.keyCode === 229 || S.defaultsComposing) return;
      e.preventDefault();
      saveDefaultsFromUi();
      return;
    }
    if (e.target.id === 'set-search') {
      if (e.key === 'Enter') { e.preventDefault(); settingsJumpFirst(); return; }
      if (e.key === 'Escape') { e.preventDefault(); settingsBack(); return; }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        var first = document.querySelector('.settings-shell .setnav-i:not(.set-item-hidden)');
        if (first) first.focus();
        return;
      }
    }
    if (e.target.id === 'update-custom-url' && e.key === 'Enter') {
      // 中文输入法回车确认候选时不保存。
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      saveUpdateCustomUrlFromUi();
      return;
    }
    if (e.target.id === 'note-edit' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      saveNote(false);
    }
    if (e.target.id === 'output-note-edit' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      saveOutputNote(false);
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
    if (S.page === 'settings') { settingsBack(); return; }
    if (S.page === 'detail') { S.detailSel = null; S.outSel = null; }
    else if (S.page === 'recent' && S.recentView === 'outputs') {
      if (S.recentOutSel) { S.recentOutSel = null; S.linkPicker = null; } else return;
    }
    else if (S.page === 'recent') S.selected = null;
    else return;
    render();
    return;
  }
  // RC24：卡片根节点从 <button> 改为 role="button"，补回键盘回车 / 空格进入项目。
  // RC30 Phase A：键盘进入项目详情同样只查看、不改变当前激活；卡片内部真实按钮（设为当前项目）自己处理键盘，不在这里抢。
  var cardKey = (e.key === 'Enter' || e.key === ' ') && e.target.closest && !e.target.closest('button')
    ? e.target.closest('.wcard[data-proj]') : null;
  if (cardKey) {
    e.preventDefault();
    openProject(cardKey.dataset.proj);
    return;
  }
  var foldKey = (e.key === 'Enter' || e.key === ' ') ? e.target.closest && e.target.closest('[data-fold-group]') : null;
  if (foldKey) {
    e.preventDefault();
    toggleGroup(foldKey.dataset.foldGroup);
    return;
  }
  var foldLegacyKey = (e.key === 'Enter' || e.key === ' ') ? e.target.closest && e.target.closest('[data-fold-month]') : null;
  if (foldLegacyKey) {
    e.preventDefault();
    toggleGroup(foldLegacyKey.dataset.foldMonth);
    return;
  }
  var setKey = (e.key === 'Enter' || e.key === ' ') ? e.target.closest && e.target.closest('[data-set]') : null;
  if (setKey) {
    e.preventDefault();
    setKey.click();
    return;
  }

  if ((S.page === 'recent' && S.recentView !== 'outputs') || S.page === 'detail') {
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
    var onInteractive = !!(e.target && e.target.closest && e.target.closest('button, a, select, input, textarea'));
    if (e.key === 'Enter' && idx >= 0 && !onInteractive) {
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
document.getElementById('tb-update').addEventListener('click', function(){
  openSettings('about');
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
if (window.api && typeof window.api.onPluginAutoSync === 'function') {
  try {
    window.api.onPluginAutoSync(function(result){ applyPluginAutoSyncResult(result); });
  } catch (e) {}
}

/* =====================================================================
   测试钩子（自动化用，正常界面不可见）
   ===================================================================== */
window.__pst = {
  hasState: function(){ return !!S.state; },
  stateRoot: function(){ return S.state ? S.state.root : ''; },
  stateStats: function(){ return S.state ? S.state.stats : null; },
  stateVersion: function(){ return S.state ? S.state.version : ''; },
  stateDesktop: function(){ return S.state ? (S.state.desktop || null) : null; },
  desktopState: function(){ return desktopState(); },
  desktopSettingsDom: function(){
    var card = document.querySelector('[data-desktop-settings]');
    if (!card) return null;
    function sw(act){
      var b = card.querySelector('[data-act="' + act + '"]');
      if (!b) return null;
      var s = b.querySelector('.sw');
      return {
        checked: b.getAttribute('aria-checked') === 'true',
        pressed: s ? s.getAttribute('aria-checked') === 'true' : null,
        text: b.textContent.trim()
      };
    }
    var statusEl = card.querySelector('[data-shortcut-status]');
    var labelEl = card.querySelector('[data-shortcut-label]');
    var recBtn = card.querySelector('[data-act="shortcut-record"]');
    var resetBtn = card.querySelector('[data-act="shortcut-reset"]');
    var hintEl = card.querySelector('[data-shortcut-record-hint]');
    var fbEl = card.querySelector('[data-shortcut-feedback]');
    var cfgEl = card.querySelector('[data-shortcut-configured]');
    return {
      present: true,
      closeToTray: sw('toggle-close-to-tray'),
      globalShortcut: sw('toggle-global-shortcut'),
      shortcutLabel: labelEl ? labelEl.textContent.trim() : '',
      shortcutAccelerator: labelEl ? (labelEl.getAttribute('data-shortcut-accelerator') || '') : '',
      shortcutStatus: statusEl ? (statusEl.getAttribute('data-shortcut-status') || '') : '',
      shortcutStatusText: statusEl ? statusEl.textContent.trim() : '',
      shortcutNotice: card.querySelector('[data-shortcut-notice]') ? card.querySelector('[data-shortcut-notice]').textContent.trim() : '',
      shortcutConfigured: cfgEl ? cfgEl.textContent.trim() : '',
      recordButton: recBtn ? {
        text: recBtn.textContent.trim(),
        pressed: recBtn.getAttribute('aria-pressed') === 'true',
        disabled: !!recBtn.disabled,
        focused: document.activeElement === recBtn
      } : null,
      resetButton: resetBtn ? {
        text: resetBtn.textContent.trim(),
        disabled: !!resetBtn.disabled
      } : null,
      recordingHint: hintEl ? hintEl.textContent.trim() : '',
      feedback: fbEl ? {
        kind: fbEl.getAttribute('data-shortcut-feedback') || '',
        text: fbEl.textContent.trim()
      } : null,
      trayNote: card.querySelector('.card-h .pill') ? card.querySelector('.card-h .pill').textContent.trim() : '',
      text: card.textContent
    };
  },
  shortcutRecording: function(){ return !!S.shortcutRecording; },
  shortcutPreview: function(){ return S.shortcutPreview || ''; },
  shortcutFeedback: function(){ return S.shortcutFeedback ? Object.assign({}, S.shortcutFeedback) : null; },
  closeButtonInfo: function(){
    var b = document.getElementById('win-close');
    return b ? { title: b.title || '', label: b.getAttribute('aria-label') || '' } : null;
  },
  stateProjects: function(){ return S.state ? S.state.projects : []; },
  stateRecent: function(){ return S.state ? S.state.recent : []; },
  stateActive: function(){ return S.state ? S.state.activeProject : null; },
  stateRules: function(){ return S.state ? S.state.rules : null; },
  stateNamingMode: function(){ return namingModeState(); },
  namingModeDom: function(){
    var card = document.querySelector('[data-naming-mode-card]');
    if (!card) return null;
    function readGroup(kind, key){
      var row = card.querySelector('[data-naming-row="' + key + '"]');
      if (!row) return null;
      var group = row.querySelector('[data-naming-mode-group]');
      var btns = Array.prototype.slice.call(row.querySelectorAll('[data-act="set-naming-mode"]')).map(function(b){
        return {
          kind: b.dataset.kind || '',
          val: b.dataset.val || '',
          text: b.textContent.trim(),
          pressed: b.getAttribute('aria-pressed') === 'true',
          tag: b.tagName || '',
          type: b.getAttribute('type') || '',
          disabled: !!b.disabled,
          tabIndex: b.tabIndex,
          focused: document.activeElement === b,
          focusKey: b.getAttribute('data-focus-key') || ''
        };
      });
      var cur = row.querySelector('[data-naming-mode-current]');
      return {
        present: true,
        key: key,
        role: group ? (group.getAttribute('role') || '') : '',
        ariaLabel: group ? (group.getAttribute('aria-label') || '') : '',
        buttons: btns,
        current: cur ? cur.textContent.trim() : '',
        text: row.textContent
      };
    }
    return {
      present: true,
      text: card.textContent,
      engineering: readGroup('engineering', 'namingModeEngineering'),
      output: readGroup('output', 'namingModeOutput')
    };
  },
  async setNamingMode(kind, val){
    await setNamingModeChoice(kind, val);
    var modes = namingModeState();
    return kind === 'output' ? modes.output : modes.engineering;
  },
  stateDemo: function(){ return S.state ? S.state.demo : null; },
  stateDefaults: function(){ return S.state ? { defaultAuthor:S.state.config.defaultAuthor, defaultResolution:S.state.config.defaultResolution } : null; },
  firstRun: function(){ return S.state ? S.state.onboardingCompleted : null; },
  onboardingCompleted: function(){ return S.state ? S.state.onboardingCompleted : null; },
  onboardingActive: function(){ return S.obOpen; },
  onboardingStep: function(){ return S.obStep; },
  settingsSection: function(){ return S.setting; },
  settingsSectionSaved: function(){ return S.state ? S.state.settingsSection : ''; },
  settingsMenuCount: function(){ return document.querySelectorAll('#settings-shell .setnav-i').length; },
  settingsMenuLabels: function(){ return Array.prototype.map.call(document.querySelectorAll('#settings-shell .setnav-i'), function(n){ return n.textContent.trim(); }); },
  settingsMenuSelected: function(){ var el = document.querySelector('#settings-shell .setnav-i[aria-current="true"]'); return el ? el.dataset.set : ''; },
  settingsMenuWidth: function(){ var el = document.querySelector('#settings-shell .set-side'); return el ? Math.round(el.getBoundingClientRect().width) : -1; },
  settingsGroupLabels: function(){ return Array.prototype.map.call(document.querySelectorAll('#settings-shell .set-group-label'), function(n){ return n.textContent.trim(); }); },
  settingsSearchValue: function(){ var el = document.getElementById('set-search'); return el ? el.value : ''; },
  settingsSearchVisibleItems: function(){ return document.querySelectorAll('#settings-shell .set-nav .setnav-i:not(.set-item-hidden)').length; },
  settingsSearchMarkCount: function(){ return document.querySelectorAll('#settings-shell .set-nav mark').length; },
  settingsEmptyShown: function(){ return !!document.querySelector('#settings-shell .set-empty'); },
  settingsVisible: function(){ return !!document.querySelector('#settings-shell:not([hidden])'); },
  settingsMainSidebarVisible: function(){
    var s = document.querySelector('.sidebar');
    if (!s) return false;
    var r = s.getBoundingClientRect();
    return !s.hidden && getComputedStyle(s).display !== 'none' && r.width > 0 && r.height > 0;
  },
  settingsRowCount: function(){ return document.querySelectorAll('#settings-shell .set-row').length; },
  settingsRowKeys: function(){ return Array.prototype.map.call(document.querySelectorAll('#settings-shell .set-row'), function(n){ return n.dataset.uiRow; }); },
  settingsTitle: function(){ var el = document.querySelector('#settings-shell .set-title'); return el ? el.textContent.trim() : ''; },
  settingsContentLeft: function(){ var el = document.querySelector('#settings-shell .set-page'); return el ? Math.round(el.getBoundingClientRect().left) : -1; },
  settingsContentWidth: function(){ var el = document.querySelector('#settings-shell .set-page'); return el ? Math.round(el.getBoundingClientRect().width) : -1; },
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
  wallGroup: function(){ return S.wallGroup; },
  wallMode: function(){ return S.wallMode; },
  wallModeSaved: function(){ return S.state ? ((S.state.config && S.state.config.wallMode) || S.state.wallMode || '') : ''; },
  recentViewMode: function(){ return S.recentView; },
  recentViewSaved: function(){ return S.state ? ((S.state.config && S.state.config.recentView) || S.state.recentView || '') : ''; },
  wallCollapsed: function(){ return S.wallCollapsed.slice(); },
  wallCollapsedSaved: function(){ return S.state && S.state.ui && Array.isArray(S.state.ui.wallCollapsedMonths) ? S.state.ui.wallCollapsedMonths.slice() : []; },
  wallGroupSaved: function(){ return S.state && S.state.ui ? S.state.ui.timeGroup : ''; },
  wallFoldableCount: function(){ return document.querySelectorAll('.page[data-page="all"] .gh-fold').length; },
  wallCollapsedCount: function(){ return document.querySelectorAll('.page[data-page="all"] .wall-group.is-collapsed').length; },
  activeBadges: function(){ return document.querySelectorAll('.pill.active').length; },
  sideSettingsExists: function(){ return !!document.querySelector('.sidebar #side-settings'); },
  sideSettingsAboveFoot: function(){
    var s = document.querySelector('.sidebar #side-settings');
    var f = document.querySelector('.sidebar .side-foot');
    if (!s || !f) return false;
    return s.getBoundingClientRect().top < f.getBoundingClientRect().top;
  },
  sideSettingsBelowRoot: function(){
    var s = document.querySelector('.sidebar #side-settings');
    var r = document.querySelector('.sidebar .side-root');
    if (!s || !r) return false;
    return s.getBoundingClientRect().top > r.getBoundingClientRect().bottom;
  },
  selectedKey: function(){ return S.selected; },
  detailSelectedKey: function(){ return S.detailSel; },
  outputSelectedKey: function(){ return S.outSel; },
  /* RC36 F4：详情页产出列表滚动定位（目标行是否真正滚入 .pagebody 可见区并选中高亮） */
  outputScrollInfo: function(){
    var page = document.querySelector('.page-detail');
    var sc = page ? page.querySelector('.pagebody') : null;
    var row = page ? page.querySelector('.orow[aria-selected="true"]') : null;
    var tab = page ? page.querySelector('.secbar [role="tab"][aria-selected="true"]') : null;
    var rr = row ? row.getBoundingClientRect() : null;
    var sr = sc ? sc.getBoundingClientRect() : null;
    return {
      scrollTop: sc ? Math.round(sc.scrollTop) : 0,
      scrollHeight: sc ? sc.scrollHeight : 0,
      clientHeight: sc ? sc.clientHeight : 0,
      rowSel: row ? (row.dataset.key || '') : '',
      rowCount: page ? page.querySelectorAll('.orow').length : 0,
      rowTop: rr ? Math.round(rr.top) : 0,
      rowBottom: rr ? Math.round(rr.bottom) : 0,
      scTop: sr ? Math.round(sr.top) : 0,
      scBottom: sr ? Math.round(sr.bottom) : 0,
      rowVisible: !!(rr && sr && rr.height > 0 && rr.top >= sr.top - 1 && rr.bottom <= sr.bottom + 1),
      rowBg: row ? getComputedStyle(row).backgroundColor : '',
      rowOutline: row ? getComputedStyle(row).outlineStyle : '',
      selectedTab: tab ? (tab.dataset.dv || '') : ''
    };
  },
  detailEngKeys: function(){ return ((S.detail && S.detail.eng) || []).map(function(e){ return { key:e.key, mark:e.mark, kind:e.kind }; }); },
  detailOutputKeys: function(){
    return ((S.detail && S.detail.outputs) || []).map(function(o){
      return {
        key: o.key,
        category: o.category,
        name: o.name,
        fullPath: o.fullPath,
        kind: o.kind || 'file',
        ledgerId: o.ledgerId || '',
        ledgerState: o.ledgerState || '',
        host: o.host || '',
        action: o.action || '',
        actionLabel: o.actionLabel || '',
        status: o.status || '',
        linkedBy: o.linkedBy || '',
        note: o.note || '',
        frameCount: o.frameCount || 0,
        source: o.source ? {
          displayName: o.source.displayName || '',
          version: o.source.version || '',
          relPath: o.source.relPath || '',
          kind: o.source.kind || '',
          host: o.source.host || '',
          action: o.source.action || '',
          linkedBy: o.source.linkedBy || '',
          exists: o.source.exists !== false
        } : null
      };
    });
  },
  ledgerInfo: function(){ return (S.detail && S.detail.ledger) || null; },
  outputRowSourceLines: function(){
    return Array.prototype.map.call(document.querySelectorAll('.page-detail .orow'), function(r){
      var el = r.querySelector('.osrc');
      var badge = r.querySelector('.osrc .obadge');
      var nameEl = r.querySelector('.rname');
      var seqMeta = r.querySelector('.oseq-meta');
      var useEl = r.querySelector('.pill.use');
      var txtEl = r.querySelector('.osrc .osrc-txt');
      return {
        key: r.dataset.key,
        cat: r.dataset.cat,
        name: nameEl ? nameEl.textContent.trim() : '',
        seqMeta: seqMeta ? seqMeta.textContent.trim() : '',
        use: useEl ? useEl.textContent.trim() : '',
        text: txtEl ? txtEl.textContent.trim() : (el ? el.textContent.trim() : ''),
        cls: el ? String(el.className || '') : '',
        title: el ? (el.getAttribute('title') || '') : '',
        manual: !!badge,
        height: Math.round(r.getBoundingClientRect().height)
      };
    });
  },
  outCatChips: function(){
    return Array.prototype.map.call(document.querySelectorAll('.page-detail [data-ocat]'), function(n){
      return { key: n.dataset.ocat, text: n.textContent.trim(), on: n.classList.contains('is-on') };
    });
  },
  outputInspectorInfo: function(){
    var insp = document.querySelector('#inspector');
    if (!insp) return null;
    var srcSec = insp.querySelector('.osrc-sec');
    var sel = document.getElementById('output-status-select');
    var openSrc = insp.querySelector('[data-act="open-source"]');
    var linkBtn = insp.querySelector('[data-act="link-open"]');
    var miss = insp.querySelector('.osrc-miss');
    var emptyTxt = insp.querySelector('.osrc-empty-txt');
    var cardPath = insp.querySelector('.osrc-path');
    var cardName = insp.querySelector('.osrc-name');
    var modeEl = insp.querySelector('.osrc-mode');
    var srcHost = insp.querySelector('.osrc-host');
    var ta = document.getElementById('output-note-edit');
    return {
      hasSourceSection: !!srcSec,
      sourceName: cardName ? cardName.textContent.trim() : '',
      sourcePath: cardPath ? cardPath.textContent.trim() : '',
      sourcePathTitle: cardPath ? (cardPath.getAttribute('title') || '') : '',
      sourceMode: modeEl ? modeEl.textContent.trim() : '',
      sourceHost: srcHost ? srcHost.textContent.trim() : '',
      hasOpenSource: !!openSrc,
      openSourceDisabled: !!(openSrc && openSrc.disabled),
      openSourcePath: openSrc ? (openSrc.dataset.path || '') : '',
      missingHint: miss ? miss.textContent.trim() : '',
      unlinkedText: emptyTxt ? emptyTxt.textContent.trim() : '',
      linkBtnText: linkBtn ? linkBtn.textContent.trim() : '',
      statusValue: sel ? sel.value : null,
      statusDisabled: !!(sel && sel.disabled),
      statusOptions: sel ? Array.prototype.map.call(sel.options, function(op){ return op.value + ':' + op.textContent; }) : [],
      noteOutKey: ta ? (ta.dataset.outKey || '') : '',
      noteLedgerId: ta ? (ta.dataset.ledgerId || '') : '',
      title: (insp.querySelector('.insp-title') || {}).textContent || ''
    };
  },
  /* RC36：工程/产出检查器「所属项目」色块 + 工程检查器「相关产出」断言钩子 */
  inspProjInfo: function(){
    var el = document.querySelector('#inspector .insp-proj');
    if (!el) return null;
    var mark = el.querySelector('.pmark');
    var nameEl = el.querySelector('.insp-proj-name');
    var r = el.getBoundingClientRect();
    var mr = mark ? mark.getBoundingClientRect() : null;
    var cls = mark ? String(mark.className || '') : '';
    var tm = cls.match(/tone-[a-z0-9-]+/i);
    var head = document.querySelector('.phead-icon');
    var rowSel = document.querySelector('.page[data-page="recent"] .rrow[aria-selected="true"] .pmark');
    function sig(m){
      if (!m) return '';
      var t = (String(m.className || '').match(/tone-[a-z0-9-]+/i) || [''])[0];
      var g = m.querySelector('svg g');
      return t + '|' + (g ? g.innerHTML : '');
    }
    return {
      present: true,
      text: nameEl ? nameEl.textContent.trim() : el.textContent.trim(),
      projId: el.dataset.proj || '',
      inspProj: el.dataset.inspProj || '',
      title: el.getAttribute('title') || '',
      arrowCount: el.querySelectorAll('svg').length,
      hasNameSpan: !!nameEl,
      hasMark: !!mark,
      markClass: cls,
      tone: tm ? tm[0] : '',
      markW: mr ? Math.round(mr.width) : 0,
      markH: mr ? Math.round(mr.height) : 0,
      markBg: mark ? getComputedStyle(mark).backgroundColor : '',
      markFg: mark ? getComputedStyle(mark).color : '',
      hasMotif: !!(mark && mark.querySelector('svg g') && mark.querySelector('svg g').children.length > 0),
      sig: sig(mark),
      headSig: sig(head),
      rowSig: sig(rowSel),
      visible: !!(r.width && r.height),
      insideHead: !!el.closest('.insp-head')
    };
  },
  inspRelatedInfo: function(){
    var insp = document.getElementById('inspector');
    var sec = insp ? insp.querySelector('[data-insp-outs]') : null;
    if (!insp || !sec) return { present: false, inspector: insp ? String(insp.getAttribute('aria-label') || '') : '', rows: [] };
    var head = sec.querySelector('.field-h');
    var hint = head ? head.querySelector('.hint') : null;
    var rows = Array.prototype.map.call(sec.querySelectorAll('.ro-row'), function(b){
      var icEl = b.querySelector('.ro-ic');
      var stEl = b.querySelector('.ro-status');
      var nameEl = b.querySelector('.ro-name');
      var r = b.getBoundingClientRect();
      return {
        key: b.dataset.key || '',
        rproj: b.dataset.rproj || '',
        act: b.dataset.act || '',
        hasProjAttr: b.hasAttribute('data-proj'),
        name: nameEl ? nameEl.textContent.trim() : '',
        icClass: icEl ? String(icEl.className || '') : '',
        icLabel: icEl ? (icEl.getAttribute('aria-label') || '') : '',
        icTitle: icEl ? (icEl.getAttribute('title') || '') : '',
        hasSvg: !!(icEl && icEl.querySelector('svg')),
        status: stEl ? stEl.textContent.trim() : '',
        statusClass: stEl ? String(stEl.className || '') : '',
        title: b.getAttribute('title') || '',
        w: Math.round(r.width),
        h: Math.round(r.height)
      };
    });
    var kvSec = null;
    var secs = Array.prototype.slice.call(sec.parentElement ? sec.parentElement.children : []);
    for (var i = 0; i < secs.length; i++) if (secs[i].querySelector && secs[i].querySelector('dl.kv')) kvSec = secs[i];
    var afterKv = !!(kvSec && (kvSec.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING));
    var empty = sec.querySelector('.ro-empty');
    var hintEl = sec.querySelector('.ro-hint');
    var loading = sec.querySelector('.ro-loading');
    var errEl = sec.querySelector('.ro-error');
    var staleEl = sec.querySelector('.ro-stale');
    var errMsg = sec.querySelector('.ro-err-msg');
    var retryBtn = sec.querySelector('[data-act="retry-related-outs"]');
    var uiState = loading ? 'loading' : (errEl ? 'error' : (empty ? 'empty' : (staleEl ? 'stale' : 'ready')));
    return {
      present: true,
      inspector: String(insp.getAttribute('aria-label') || ''),
      inBody: !!sec.closest('.insp-body'),
      afterKv: afterKv,
      fieldLabel: head && head.childNodes[0] ? String(head.childNodes[0].textContent || '').trim() : '',
      hintText: hint ? hint.textContent.trim() : '',
      uiState: uiState,
      loadingText: loading ? loading.textContent.trim() : '',
      errorText: errMsg ? errMsg.textContent.trim() : '',
      staleText: staleEl ? staleEl.textContent.trim() : '',
      hasRetry: !!retryBtn,
      retryAct: retryBtn ? (retryBtn.dataset.act || '') : '',
      emptyText: empty ? empty.textContent.trim() : '',
      emptyHint: hintEl ? hintEl.textContent.trim() : '',
      listCount: sec.querySelectorAll('.ro-list').length,
      rows: rows,
      markCount: sec.querySelectorAll('.pmark').length
    };
  },
  /* RC36：相关产出跨项目缓存 / 数据版本 / 请求次数（F2/F3/F5 回归钩子） */
  relatedOutsDebug: function(){
    var cache = {};
    Object.keys(S.projOutsCache || {}).forEach(function(k){
      var c = S.projOutsCache[k] || {};
      cache[k] = { loading: !!c.loading, loaded: !!c.loaded, error: c.error || '', ver: c.ver || 0, dirty: !!c.dirty, outputs: (c.outputs || []).length };
    });
    return {
      fetches: S.projOutsFetches || 0,
      ver: S.projOutsVer || 1,
      inspProj: inspectorEngProjKey(),
      detailProj: normPathKey(S.detail ? S.detail.path : ''),
      page: S.page,
      cache: cache
    };
  },
  setRelatedOutsDebugDelay: function(ms){ S.projOutsDebugDelay = Math.max(0, Number(ms) || 0); return S.projOutsDebugDelay; },
  setRelatedOutsDebugFail: function(projPath, msg){
    var key = normPathKey(projPath);
    if (!S.projOutsDebugFail) S.projOutsDebugFail = {};
    if (msg) S.projOutsDebugFail[key] = String(msg);
    else delete S.projOutsDebugFail[key];
    return (S.projOutsDebugFail && S.projOutsDebugFail[key]) || '';
  },
  projectListOutInfo: function(){
    var rows = Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .wrow'), function(n){
      return { text: n.textContent.replace(/\s+/g, ' ').trim(), cells: n.children.length, num: (n.querySelector('.r.num') || {}).textContent || '' };
    });
    var cards = Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .wcard'), function(n){
      var meta = n.querySelector('.wcard-meta');
      return { text: n.textContent.replace(/\s+/g, ' ').trim(), meta: meta ? meta.textContent.replace(/\s+/g, ' ').trim() : '' };
    });
    var badgeHits = document.querySelectorAll('.page[data-page="all"] .wrow [class*="out"], .page[data-page="all"] .wcard [class*="out"], .page[data-page="all"] [data-out-count]').length;
    var textHits = rows.concat(cards).filter(function(x){ return /产出/.test(x.text); }).length;
    var recentRows = Array.prototype.map.call(document.querySelectorAll('.page[data-page="recent"] .rrow'), function(n){ return n.textContent.replace(/\s+/g, ' ').trim(); });
    var recentTextHits = recentRows.filter(function(t){ return /产出/.test(t); }).length;
    var recentBadgeHits = document.querySelectorAll('.page[data-page="recent"] .rrow [class*="out"], .page[data-page="recent"] [data-out-count]').length;
    return { rows: rows, cards: cards, badgeHits: badgeHits, textHits: textHits, recentCount: recentRows.length, recentTextHits: recentTextHits, recentBadgeHits: recentBadgeHits };
  },
  linkPickerInfo: function(){
    var lp = S.linkPicker;
    var box = document.getElementById('linkpick');
    var search = document.getElementById('linkpick-search');
    var confirmBtn = document.getElementById('linkpick-confirm');
    var items = box ? Array.prototype.map.call(box.querySelectorAll('.linkpick-item'), function(n, i){
      return {
        index: i,
        rel: n.dataset.rel || '',
        text: n.textContent.replace(/\s+/g, ' ').trim(),
        active: n.classList.contains('is-active'),
        current: n.classList.contains('is-current'),
        selected: n.getAttribute('aria-selected') === 'true'
      };
    }) : [];
    var active = document.activeElement;
    return {
      open: !!lp,
      rendered: !!box,
      key: lp ? lp.key : '',
      query: lp ? lp.query : '',
      activeIndex: lp ? lp.active : -1,
      busy: !!(lp && lp.busy),
      error: lp ? (lp.error || '') : '',
      items: items,
      searchValue: search ? search.value : '',
      confirmDisabled: !!(confirmBtn && confirmBtn.disabled),
      selText: (box && box.querySelector('.linkpick-sel')) ? box.querySelector('.linkpick-sel').textContent.trim() : '',
      focused: active ? { id: active.id || '', cls: String(active.className || ''), focusKey: (active.dataset && active.dataset.focusKey) || '' } : null,
      layerCount: document.querySelectorAll('.linkpick-layer').length
    };
  },
  activeElementInfo: function(){
    var a = document.activeElement;
    if (!a) return null;
    return { id: a.id || '', tag: a.tagName || '', cls: String(a.className || ''), focusKey: (a.dataset && a.dataset.focusKey) || '', act: (a.dataset && a.dataset.act) || '' };
  },
  toastText: function(){ var t = document.querySelector('.toast'); return t ? t.textContent : ''; },
  detailPathValue: function(){ return S.detailPath || ''; },
  firstProjectPath: function(){ return (projects()[0] || {}).path || ''; },
  appearance: function(){ return { fontScale: S.ui.fontSize, density: S.ui.density }; },
  appliedFont: function(){ return document.documentElement.getAttribute('data-font'); },
  appliedDensity: function(){ return document.documentElement.getAttribute('data-density'); },
  appearanceSaved: function(){ return S.state && S.state.ui ? { fontScale: S.state.ui.fontSize, density: S.state.ui.density } : null; },
  uiSettings: function(){ return Object.assign({}, S.ui); },
  uiSettingsSaved: function(){
    if (!S.state || !S.state.ui) return null;
    var u = S.state.ui;
    return { theme:u.theme, zoomScale:u.zoomScale, fontFamily:u.fontFamily, fontSize:u.fontSize, density:u.density,
      accent:u.accent, motion:u.motion, sidebarWidth:u.sidebarWidth, timeFormat:u.timeFormat, timeGroup:u.timeGroup,
      navLayout:u.navLayout, ballStyle:u.ballStyle, showBall:u.showBall !== false };
  },
  appliedTheme: function(){ return document.documentElement.getAttribute('data-theme'); },
  appliedThemePref: function(){ return document.documentElement.getAttribute('data-theme-pref'); },
  appliedZoomScale: function(){ return S.ui.zoomScale; },
  appliedAccent: function(){ return document.documentElement.getAttribute('data-accent'); },
  appliedMotion: function(){ return document.documentElement.getAttribute('data-motion'); },
  appliedFontFamily: function(){ return document.documentElement.getAttribute('data-font-family'); },
  appliedTimeFormat: function(){ return document.documentElement.getAttribute('data-time'); },
  appliedCardCover: function(){ return (S.ui && S.ui.cardCover) || 'number'; },
  appliedBallStyle: function(){ var v = S.ui && S.ui.ballStyle; return ['helper','nib','porcelain','mark','ring','note'].indexOf(v) >= 0 ? v : 'helper'; },
  appliedShowBall: function(){ return !(S.ui && S.ui.showBall === false); },
  /* RC21 断言钩子：顶栏 56 / 四胶囊居中 / 240 侧栏 / navLayout 持久化 */
  appliedNavLayout: function(){ return document.body.getAttribute('data-nav') || 'top'; },
  /* RC21：配色审计 —— 暖纸色残留 / 令牌 / 对比度（WCAG 2.1） */
  themeAudit: function(){
    var root = document.documentElement;
    var cs = getComputedStyle(document.body);
    var v = function(k){ return getComputedStyle(root).getPropertyValue(k).trim(); };
    var warmSet = ['rgb(245, 245, 242)','rgb(246, 246, 243)','rgb(239, 239, 234)','rgb(251, 251, 249)','rgb(227, 227, 221)','rgb(21, 23, 26)','rgb(28, 31, 35)','rgb(36, 40, 45)','rgb(32, 35, 40)'];
    var warm = [];
    Array.prototype.forEach.call(document.querySelectorAll('body *'), function(el){
      var bg = getComputedStyle(el).backgroundColor;
      if (warmSet.indexOf(bg) >= 0) warm.push(String(el.className || el.tagName) + ':' + bg);
    });
    return { bodyBg: cs.backgroundColor, bodyFg: cs.color,
      tokens: { paper:v('--paper'), surface:v('--surface'), ink:v('--ink'), steel:v('--steel'), muted:v('--muted'), line:v('--line'), lineRow:v('--line-row'), accent:v('--accent'), accentText:v('--accent-text') },
      warmCount: warm.length, warmSamples: warm.slice(0, 8) };
  },
  contrastAudit: function(){
    function parse(c){
      c = String(c || '').trim();
      var m = c.match(/^#([0-9a-f]{6})$/i);
      if (m) return [parseInt(m[1].slice(0,2),16), parseInt(m[1].slice(2,4),16), parseInt(m[1].slice(4,6),16)];
      m = c.match(/^rgba?\(([^)]+)\)$/);
      if (m) { var p = m[1].split(',').map(function(x){ return parseFloat(x); }); return [p[0], p[1], p[2]]; }
      return [0, 0, 0];
    }
    function lum(c){
      var a = parse(c).map(function(x){ x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
      return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
    }
    function ratio(a, b){
      var l1 = lum(a), l2 = lum(b);
      return Math.round(((Math.max(l1,l2) + 0.05) / (Math.min(l1,l2) + 0.05)) * 100) / 100;
    }
    var v = function(k){ return getComputedStyle(document.documentElement).getPropertyValue(k).trim(); };
    return { inkPaper: ratio(v('--ink'), v('--paper')), inkSurface: ratio(v('--ink'), v('--surface')),
      steelPaper: ratio(v('--steel'), v('--paper')), steelSurface: ratio(v('--steel'), v('--surface')),
      mutedPaper: ratio(v('--muted'), v('--paper')), mutedSurface: ratio(v('--muted'), v('--surface')),
      mutedSunken: ratio(v('--muted'), v('--sunken')),
      pillActive: ratio(v('--pill-active-fg'), v('--pill-active-bg')),
      primaryHover: ratio('#FFFFFF', v('--primary-hover')),
      accentOnSoft: ratio(v('--accent-ink'), v('--accent-soft')),
      tokens: { muted:v('--muted'), pillBg:v('--pill-active-bg'), pillFg:v('--pill-active-fg'), primaryHover:v('--primary-hover') } };
  },
  /* RC22：全站文字对比度审计（正文 4.5:1，大字号 3:1；跳过禁用 / 隐藏 / 透明层）。 */
  textContrastAudit: function(){
    function parse(c){
      c = String(c || '').trim();
      var m = c.match(/^#([0-9a-f]{6})$/i);
      if (m) return [parseInt(m[1].slice(0,2),16), parseInt(m[1].slice(2,4),16), parseInt(m[1].slice(4,6),16), 1];
      m = c.match(/^rgba?\(([^)]+)\)$/);
      if (m) { var p = m[1].split(',').map(function(x){ return parseFloat(x); }); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
      return [0, 0, 0, 1];
    }
    function lum(c){
      var a = parse(c).slice(0,3).map(function(x){ x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
      return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
    }
    function ratio(a, b){
      var l1 = lum(a), l2 = lum(b);
      return Math.round(((Math.max(l1,l2) + 0.05) / (Math.min(l1,l2) + 0.05)) * 100) / 100;
    }
    function effBg(el){
      var e = el;
      while (e && e.nodeType === 1) {
        var cs = getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
        var c = parse(cs.backgroundColor);
        if (c[3] >= 0.9) return cs.backgroundColor;
        e = e.parentElement;
      }
      return getComputedStyle(document.body).backgroundColor;
    }
    function opaque(el){
      var e = el;
      while (e && e.nodeType === 1) {
        if (parseFloat(getComputedStyle(e).opacity) < 0.6) return false;
        e = e.parentElement;
      }
      return true;
    }
    var failures = [];
    var checked = 0;
    Array.prototype.forEach.call(document.querySelectorAll('body *'), function(el){
      if (el.closest('[aria-hidden="true"], [disabled], .sr-only, script, style')) return;
      if (!el.offsetParent && el.getClientRects().length === 0) return;
      var direct = '';
      Array.prototype.forEach.call(el.childNodes, function(n){ if (n.nodeType === 3) direct += n.nodeValue; });
      direct = direct.replace(/\s+/g, ' ').trim();
      if (!direct) return;
      if (!opaque(el)) return;
      var cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') return;
      var bg = effBg(el);
      if (!bg) return;
      var size = parseFloat(cs.fontSize) || 13;
      var weight = parseInt(cs.fontWeight, 10) || 400;
      var large = size >= 18.66 || (size >= 14 && weight >= 600);
      var need = large ? 3 : 4.5;
      var rr = ratio(cs.color, bg);
      checked++;
      if (rr < need) {
        failures.push({ text: direct.slice(0, 40), cls: String(el.className || el.tagName), color: cs.color, bg: bg, ratio: rr, need: need, size: size, weight: weight });
      }
    });
    failures.sort(function(a, b){ return a.ratio - b.ratio; });
    return { checked: checked, failures: failures, min: failures.length ? failures[0].ratio : null };
  },
  /* 占位符 / 版本号等辅助信息不得低于 3:1。 */
  placeholderAudit: function(){
    function parse(c){
      var m = String(c || '').match(/^rgba?\(([^)]+)\)$/);
      if (m) { var p = m[1].split(',').map(Number); return [p[0], p[1], p[2]]; }
      m = String(c || '').match(/^#([0-9a-f]{6})$/i);
      if (m) return [parseInt(m[1].slice(0,2),16), parseInt(m[1].slice(2,4),16), parseInt(m[1].slice(4,6),16)];
      return [0,0,0];
    }
    function lum(c){ var a = parse(c).map(function(x){ x/=255; return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4); }); return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]; }
    function ratio(a,b){ var l1=lum(a), l2=lum(b); return Math.round(((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05))*100)/100; }
    function bgOf(el){
      var e = el;
      while (e && e.nodeType === 1) {
        var cs = getComputedStyle(e);
        var c = cs.backgroundColor.match(/^rgba?\(([^)]+)\)$/);
        if (c) { var p = c[1].split(',').map(Number); if ((p.length < 4 ? 1 : p[3]) >= 0.9) return cs.backgroundColor; }
        e = e.parentElement;
      }
      return getComputedStyle(document.body).backgroundColor;
    }
    var inputs = [];
    var muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
    Array.prototype.forEach.call(document.querySelectorAll('input[placeholder]'), function(el){
      var ph = getComputedStyle(el, '::placeholder');
      var bg = bgOf(el);
      /* Electron 对 ::placeholder 的计算值可能回退成输入框文字色（#141416）；
         .search / .set-search 的占位符样式实际用 --muted，按令牌取真实颜色。 */
      var phColor = (muted && el.closest('.search, .set-search')) ? muted : ph.color;
      inputs.push({ placeholder: el.getAttribute('placeholder'), color: phColor, bg: bg, ratio: ratio(phColor, bg), visible: !!el.offsetParent });
    });
    var extra = [];
    Array.prototype.forEach.call(document.querySelectorAll('.side-ver,.set-side-ver,.ph-cur.is-off'), function(el){
      if (!el.offsetParent) return;
      var cs = getComputedStyle(el);
      extra.push({ text: el.textContent.trim(), color: cs.color, bg: bgOf(el), ratio: ratio(cs.color, bgOf(el)) });
    });
    var all = inputs.concat(extra);
    return { inputs: inputs, extra: extra, min: all.length ? Math.min.apply(null, all.map(function(x){ return x.ratio; })) : null };
  },
  /* RC22：阴影必须为 0（样式表声明 + 计算样式双重检查）。 */
  shadowAudit: function(){
    var css = [];
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sheet = document.styleSheets[i];
      var rules;
      try { rules = sheet.cssRules; } catch (e) { continue; }
      if (!rules) continue;
      for (var j = 0; j < rules.length; j++) {
        var t = rules[j].cssText || '';
        if (/box-shadow\s*:/i.test(t)) css.push(t.slice(0, 100));
      }
    }
    var computed = [];
    Array.prototype.forEach.call(document.querySelectorAll('body *'), function(el){
      var b = getComputedStyle(el).boxShadow;
      if (b && b !== 'none') computed.push(String(el.className || el.tagName) + ':' + b);
    });
    return { cssDecls: css.length, cssSamples: css.slice(0, 5), computed: computed.length, computedSamples: computed.slice(0, 5) };
  },
  /* RC22：顶栏四胶囊图标 / 间距 / 文字垂直居中。 */
  pillInfo: function(){
    return Array.prototype.map.call(document.querySelectorAll('.topnav .nav-pill'), function(btn){
      var br = btn.getBoundingClientRect();
      var icon = btn.querySelector('svg');
      var span = btn.querySelector('span');
      var ir = icon ? icon.getBoundingClientRect() : null;
      var sr = span ? span.getBoundingClientRect() : null;
      var cs = getComputedStyle(btn);
      var scs = span ? getComputedStyle(span) : null;
      return {
        page: btn.dataset.page,
        active: btn.getAttribute('aria-current') === 'true',
        bg: cs.backgroundColor, fg: cs.color,
        icon: !!icon, iconW: ir ? ir.width : 0, iconH: ir ? ir.height : 0,
        gap: ir && sr ? Math.round((sr.left - ir.right) * 100) / 100 : -1,
        textCenter: sr ? Math.round((sr.top + sr.bottom) / 2 * 100) / 100 : -1,
        pillCenter: Math.round((br.top + br.bottom) / 2 * 100) / 100,
        centerDelta: sr ? Math.round(Math.abs((sr.top + sr.bottom) / 2 - (br.top + br.bottom) / 2) * 100) / 100 : -1,
        lineHeight: scs ? scs.lineHeight : '',
        transition: cs.transitionDuration
      };
    });
  },
  /* RC22：全部项目 28px 字母牌（列表 + 卡片）。 */
  projectTilesInfo: function(){
    var info = function(n){
      var r = n.getBoundingClientRect();
      var cs = getComputedStyle(n);
      var card = n.closest('.wcard');
      var row = n.closest('.wrow');
      var host = card || row;
      var toneM = String(n.className || '').match(/tone-([a-z]+)/);
      var clientEl = host ? host.querySelector('.w-client, .wcard-client') : null;
      return {
        view: card ? 'cards' : (row ? 'list' : 'other'),
        text: n.textContent.trim(),
        client: clientEl ? clientEl.textContent.trim() : '',
        tone: toneM ? toneM[1] : '',
        w: Math.round(r.width), h: Math.round(r.height),
        bg: cs.backgroundColor, fg: cs.color, radius: parseFloat(cs.borderTopLeftRadius),
        active: n.classList.contains('is-active'),
        badge: !!(host && host.querySelector('.pill.active')),
        project: host ? (host.dataset.proj || '') : ''
      };
    };
    return {
      list: Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .wrow .ptile'), info),
      cards: Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .wcard .ptile'), info)
    };
  },
  /* RC23：全部项目列表的项目几何标识（w-mark，替代 RC22 字母牌断言）。 */
  projectMarksInfo: function(){
    var info = function(n){
      var r = n.getBoundingClientRect();
      var cs = getComputedStyle(n);
      var row = n.closest('.wrow');
      var host = row;
      var toneM = String(n.className || '').match(/tone-([a-z]+)/);
      var clientEl = host ? host.querySelector('.w-client') : null;
      return {
        view: row ? 'list' : 'other',
        client: clientEl ? clientEl.textContent.trim() : '',
        tone: toneM ? toneM[1] : '',
        w: Math.round(r.width), h: Math.round(r.height),
        bg: cs.backgroundColor, fg: cs.color, radius: parseFloat(cs.borderTopLeftRadius),
        active: host ? host.classList.contains('is-active') : false,
        badge: !!(host && host.querySelector('.pill.active')),
        project: host ? (host.dataset.proj || '') : '',
        motif: !!(n.querySelector('svg g'))
      };
    };
    return {
      list: Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .wrow .pmark'), info),
      cards: Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .wcard .pmark'), info),
      legacyTiles: document.querySelectorAll('.page[data-page="all"] .ptile').length
    };
  },
  softwareIconsInfo: function(){
    var imgs = Array.prototype.map.call(document.querySelectorAll('.plugin-logo'), function(img){
      var r = img.getBoundingClientRect();
      return {
        app: img.dataset.iconApp || '',
        source: img.dataset.iconSource || '',
        data: /^data:image\/png;base64,/.test(img.getAttribute('src') || ''),
        svg: /\.svg($|\?)/.test(img.getAttribute('src') || ''),
        loaded: img.complete && img.naturalWidth > 0,
        natural: { w: img.naturalWidth, h: img.naturalHeight },
        box: { w: Math.round(r.width), h: Math.round(r.height) },
        title: img.title
      };
    });
    return {
      loaded: !!S.softwareIcons,
      ok: !!(S.softwareIcons && S.softwareIcons.ok),
      icons: (S.softwareIcons && S.softwareIcons.icons) || {},
      sources: (S.softwareIcons && S.softwareIcons.sources) || {},
      fallbacks: (S.softwareIcons && S.softwareIcons.fallbacks) || [],
      apps: (S.softwareIcons && S.softwareIcons.apps) || [],
      scannedAt: S.softwareIcons && S.softwareIcons.scannedAt,
      imgs: imgs
    };
  },
  async refreshSoftwareIcons(force){ return await loadSoftwareIcons(force !== false); },
  navLayoutSaved: function(){ return S.state && S.state.ui ? (S.state.ui.navLayout || '') : ''; },
  navToggleInfo: function(){
    var el = document.getElementById('nav-toggle');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    return { pressed: el.getAttribute('aria-pressed'), width: Math.round(r.width), height: Math.round(r.height),
      left: Math.round(r.left), top: Math.round(r.top), displayed: cs.display !== 'none', title: el.title };
  },
  topbarInfo: function(){
    var el = document.querySelector('.titlebar');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var entry = function(n){ var b = n.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), width: Math.round(b.width), height: Math.round(b.height), text: n.textContent.trim() }; };
    var pills = Array.prototype.map.call(document.querySelectorAll('.topnav .nav-pill'), entry);
    var center = pills.length ? (pills[0].left + pills[pills.length - 1].right) / 2 : -1;
    return { height: Math.round(r.height), width: Math.round(r.width), bg: cs.backgroundColor, borderBottom: cs.borderBottomColor,
      appRegion: cs.getPropertyValue('-webkit-app-region'),
      pills: pills, pillCount: pills.length,
      pillCenter: Math.round(center * 100) / 100,
      viewportCenter: Math.round(window.innerWidth / 2 * 100) / 100,
      centerOffset: Math.round(Math.abs(center - window.innerWidth / 2) * 100) / 100,
      topnavVisible: (function(){ var n = document.querySelector('.topnav'); return !!n && getComputedStyle(n).display !== 'none'; })(),
      navToggle: window.__pst ? window.__pst.navToggleInfo() : null,
      update: (function(){ var u = document.getElementById('tb-update'); if (!u) return null; var cs2 = getComputedStyle(u); var b = u.getBoundingClientRect(); return { hidden: u.hidden, height: Math.round(b.height), bg: cs2.backgroundColor, border: cs2.borderTopColor, dot: !!u.querySelector('.update-dot'), text: u.textContent.trim() }; })(),
      windowRightGap: (function(){ var w = document.querySelector('.tb-win'); if (!w) return -1; return Math.round(window.innerWidth - w.getBoundingClientRect().right); })() };
  },
  railInfo: function(){
    var el = document.querySelector('.sidebar');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var active = el.querySelector('.navi[aria-current="true"], .side-settings[aria-current="true"]');
    var item = el.querySelector('.side-nav .navi');
    var ir = item ? item.getBoundingClientRect() : null;
    return { displayed: cs.display !== 'none', width: Math.round(r.width), bg: cs.backgroundColor, borderRight: cs.borderRightColor,
      navCount: el.querySelectorAll('.side-nav .navi').length,
      itemHeight: ir ? Math.round(ir.height) : -1,
      activeText: active ? active.textContent.trim() : '',
      activeBg: active ? getComputedStyle(active).backgroundColor : '',
      activeFg: active ? getComputedStyle(active).color : '',
      hasRootRow: !!el.querySelector('.side-root'),
      hasFoot: !!el.querySelector('.side-foot') };
  },
  sidebarWidthApplied: function(){ return getComputedStyle(document.documentElement).getPropertyValue('--side-w').trim(); },
  themeBg: function(){ return getComputedStyle(document.body).backgroundColor; },
  themeFg: function(){ return getComputedStyle(document.body).color; },
  timeTexts: function(){ return Array.prototype.map.call(document.querySelectorAll('.rtime'), function(n){ return n.textContent.trim(); }); },
  settingsReturnPage: function(){ return S.returnPage; },
  async setUi(key, val){ await setUiChoice(key, val); return Object.assign({}, S.ui); },
  demoConfirm: function(){ S.demoConfirm = true; render(); return true; },
  outputNotes: function(){
    var out = {};
    ((S.detail && S.detail.outputs) || []).forEach(function(o){ if (o.note) out[o.fullPath] = o.note; });
    return out;
  },
  pageName: function(){ return S.page; },
  detailReady: function(){
    var d = S.detail;
    return !!(d && !S.detailPending && S.detailPath &&
      String(d.path || '').toLowerCase() === String(S.detailPath).toLowerCase());
  },
  detailPending: function(){ return !!S.detailPending; },
  forgetDetail: function(){ S.detail = null; S.detailPath = ''; return true; },
  openProject: async function(pid){ await openProject(pid); return S.page; },
  recentTimeRows: function(){
    var byKey = {};
    recentFlat().forEach(function(it){ byKey[it.key] = it; });
    return Array.prototype.map.call(document.querySelectorAll('.page[data-page="recent"] .rrow'), function(r){
      var t = r.querySelector('.rtime');
      var it = byKey[r.dataset.key];
      return { text: t ? t.textContent.trim() : '', title: t ? (t.getAttribute('title') || '') : '', mtime: it ? it.mtime : 0 };
    });
  },
  detailTimeRows: function(){
    var byKey = {};
    ((S.detail && S.detail.eng) || []).forEach(function(e){ byKey[e.key] = e; });
    return Array.prototype.map.call(document.querySelectorAll('.page-detail .erow'), function(r){
      var t = r.querySelector('.mod');
      var e = byKey[r.dataset.key];
      return { text: t ? t.textContent.trim() : '', title: t ? (t.getAttribute('title') || '') : '', mtime: e ? e.mtime : 0 };
    });
  },
  outputTimeRows: function(){
    var byKey = {};
    ((S.detail && S.detail.outputs) || []).forEach(function(o){ byKey[o.key] = o; });
    return Array.prototype.map.call(document.querySelectorAll('.page-detail .orow'), function(r){
      var t = r.querySelector('.mod');
      var o = byKey[r.dataset.key];
      return { key: r.dataset.key, text: t ? t.textContent.trim() : '', title: t ? (t.getAttribute('title') || '') : '', mtime: o ? o.mtime : 0, date: o ? o.date : '' };
    });
  },
  detailNoteStats: function(){
    var rows = Array.prototype.slice.call(document.querySelectorAll('.page-detail .erow'));
    var notes = rows.map(function(r){ return r.querySelector('.rnote'); }).filter(Boolean);
    var cs = notes.length ? getComputedStyle(notes[0]) : null;
    var lh = cs ? (parseFloat(cs.lineHeight) || 0) : 0;
    return { rows: rows.length,
      heights: rows.map(function(r){ return Math.round(r.getBoundingClientRect().height); }),
      notes: notes.length,
      lines: lh ? notes.map(function(n){ return Math.round(n.getBoundingClientRect().height / lh); }) : [],
      whiteSpace: cs ? cs.whiteSpace : '',
      textOverflow: cs ? cs.textOverflow : '',
      titles: notes.map(function(n){ return n.getAttribute('title') || ''; }),
      overflows: notes.map(function(n){ return n.scrollWidth > n.clientWidth; }) };
  },
  detailKind: function(){ return S.detailKind; },
  detailOutCat: function(){ return S.outCat; },
  inspectorWidth: function(){ return S.inspW; },
  outputCatCount: function(){ return document.querySelectorAll('.page-detail [data-ocat]').length; },
  outputRowCats: function(){ return Array.prototype.map.call(document.querySelectorAll('.page-detail .orow'), function(r){ return r.dataset.cat; }); },
  engTypeCount: function(){ return document.querySelectorAll('.page-detail [data-ekind]').length; },
  renamingKey: function(){ return S.renaming; },
  pluginIdle: function(){ return !S.pluginBusy; },
  pluginResults: function(){ return S.pluginResults; },
  pluginAutoSync: function(){ return S.pluginAutoSync; },
  applyPluginAutoSync: function(result){ return applyPluginAutoSyncResult(result); },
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
  /* RC20 断言钩子：页头结构 / 工具条顺序 / 检查器几何 */
  recentHeaderInfo: function(){
    var page = document.querySelector('.page[data-page="recent"]');
    if (!page) return null;
    var chip = page.querySelector('.ph-cur');
    return {
      title: (page.querySelector('.ph-title') || {}).textContent || '',
      hasSub: !!page.querySelector('.ph-sub'),
      hasStats: !!page.querySelector('.ph-stats'),
      chip: chip ? { text: chip.textContent.replace(/\s+/g, ' ').trim(), off: chip.classList.contains('is-off'), clickable: chip.tagName === 'BUTTON' } : null,
      acts: Array.prototype.map.call(page.querySelectorAll('.ph-acts > *'), function(n){ return String(n.className || n.tagName); })
    };
  },
  allHeaderInfo: function(){
    var page = document.querySelector('.page[data-page="all"]');
    if (!page) return null;
    var tb = page.querySelector('.toolbar.all-toolbar');
    var search = tb ? tb.querySelector('.search') : null;
    var stats = page.querySelector('.pagehead .ph-stats');
    var rect = function(el){ if (!el) return null; var r = el.getBoundingClientRect(); return { left:Math.round(r.left), right:Math.round(r.right), top:Math.round(r.top), bottom:Math.round(r.bottom), width:Math.round(r.width), height:Math.round(r.height) }; };
    var children = tb ? Array.prototype.map.call(tb.children, function(n, i){
      return { i:i, cls: String(n.className || ''), tag: n.tagName, text: n.textContent.replace(/\s+/g, ' ').trim(), rect: rect(n) };
    }) : [];
    var sep = tb ? tb.querySelector('.tb-sep') : null;
    var def = tb ? tb.querySelector('[data-act="defaults-open"]') : null;
    var seg = tb ? tb.querySelector('.seg[role="group"][aria-label="显示方式"]') : null;
    var grp = tb ? tb.querySelector('.grpctl') : null;
    var sepCs = sep ? getComputedStyle(sep) : null;
    return {
      hasSub: !!page.querySelector('.ph-sub'),
      hasStats: !!stats,
      statsText: stats ? stats.textContent.replace(/\s+/g, ' ').trim() : '',
      toolbar: children,
      search: search ? rect(search) : null,
      defaults: def ? rect(def) : null,
      divider: sep ? Object.assign(rect(sep), { bg: sepCs.backgroundColor, borderLeft: sepCs.borderLeftWidth }) : null,
      groupRect: rect(grp),
      viewRect: rect(seg),
      toolbarRect: tb ? rect(tb) : null
    };
  },
  detailHeaderInfo: function(){
    var page = document.querySelector('.page-detail');
    if (!page) return null;
    var aux = page.querySelector('.phead-aux');
    var tabs = page.querySelector('.secbar .seg');
    var rect = function(el){ if (!el) return null; var r = el.getBoundingClientRect(); return { left:Math.round(r.left), right:Math.round(r.right), top:Math.round(r.top), bottom:Math.round(r.bottom), width:Math.round(r.width), height:Math.round(r.height) }; };
    var cs = aux ? getComputedStyle(aux) : null;
    return {
      hasPath: !!page.querySelector('.phead-path'),
      hasStatsBlock: !!page.querySelector('.phead-stats'),
      hasChips: !!page.querySelector('.phead-chips'),
      chipRows: page.querySelectorAll('.phead-chips').length,
      chipCount: page.querySelectorAll('.phead-chip').length,
      auxText: aux ? aux.textContent.replace(/\s+/g, ' ').trim() : '',
      auxRect: rect(aux),
      auxFontSize: cs ? cs.fontSize : '',
      auxColor: cs ? cs.color : '',
      tabsText: tabs ? tabs.textContent.replace(/\s+/g, ' ').trim() : '',
      tabCount: tabs ? tabs.querySelectorAll('button').length : 0,
      tabsRect: rect(tabs),
      icon: rect(page.querySelector('.phead-icon')),
      name: rect(page.querySelector('.phead-name')),
      id: rect(page.querySelector('.phead-id')),
      tools: rect(page.querySelector('.phead-tools')),
      phead: rect(page.querySelector('.phead'))
    };
  },
  /* RC22：辅助行必须是一行 12px 文字，文字盒不重叠、不裁切。 */
  detailAuxLayout: function(){
    var page = document.querySelector('.page-detail');
    var aux = page && page.querySelector('.phead-aux');
    if (!aux) return null;
    var ar = aux.getBoundingClientRect();
    var range = document.createRange();
    range.selectNodeContents(aux);
    // Range 可能为同一视觉行返回多个仅差 1–2px 的矩形（不同字体基线），按 3px 聚类。
    var tops = [];
    Array.prototype.forEach.call(range.getClientRects(), function(q){
      if (!q.height) return;
      if (!tops.some(function(t){ return Math.abs(t - q.top) <= 3; })) tops.push(q.top);
    });
    var kids = Array.prototype.map.call(aux.children, function(n){
      var r = n.getBoundingClientRect();
      return { text:n.textContent.trim(), left:r.left, right:r.right, top:r.top, bottom:r.bottom };
    });
    var overlaps = 0;
    for (var i = 0; i < kids.length; i++) {
      for (var j = i + 1; j < kids.length; j++) {
        var a = kids[i], b = kids[j];
        if (!(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5)) overlaps++;
      }
    }
    var tabs = page.querySelector('.secbar');
    var tr = tabs ? tabs.getBoundingClientRect() : null;
    var name = page.querySelector('.phead-name');
    var nr = name ? name.getBoundingClientRect() : null;
    var tools = page.querySelector('.phead-tools');
    var cr = tools ? tools.getBoundingClientRect() : null;
    var round = function(r){ return { left:Math.round(r.left), right:Math.round(r.right), top:Math.round(r.top), bottom:Math.round(r.bottom), width:Math.round(r.width), height:Math.round(r.height) }; };
    return {
      count: kids.length,
      lines: Math.max(1, tops.length),
      clientWidth: aux.clientWidth,
      scrollWidth: aux.scrollWidth,
      overflow: aux.scrollWidth > aux.clientWidth + 1,
      clipped: aux.scrollHeight > aux.clientHeight + 1,
      rect: round(ar),
      overlaps: overlaps,
      belowName: !!(nr && ar.top >= nr.bottom - 1),
      aboveTabs: !!(tr && ar.bottom <= tr.top + 1),
      toolsClear: !(cr && !(ar.right <= cr.left || ar.left >= cr.right || ar.bottom <= cr.top || ar.top >= cr.bottom)),
      insideViewport: ar.left >= 0 && ar.right <= window.innerWidth + 1 && ar.top >= 0 && ar.bottom <= window.innerHeight + 1,
      style: { fontSize: getComputedStyle(aux).fontSize, color: getComputedStyle(aux).color, bg: getComputedStyle(aux).backgroundColor, border: getComputedStyle(aux).borderTopWidth },
      viewport: { w: window.innerWidth, h: window.innerHeight }
    };
  },
  detailTabsInfo: function(){
    var seg = document.querySelector('.page-detail .secbar .seg');
    if (!seg) return null;
    return Array.prototype.map.call(seg.querySelectorAll('button'), function(b){
      var n = b.querySelector('.n');
      return { key:b.dataset.dv, text:b.textContent.replace(/\s+/g, ' ').trim(), count:n ? n.textContent.trim() : '', hasCount:!!n };
    });
  },
  /* RC20 断言钩子：工程表 / 产出表的修改时间单元格不折行、不截断。 */
  tableTimeLayout: function(){
    var nodes = Array.prototype.slice.call(document.querySelectorAll('.page-detail .erow .mod, .page-detail .orow .mod'));
    var cells = nodes.map(function(n){
      var r = n.getBoundingClientRect();
      var cs = getComputedStyle(n);
      var range = document.createRange();
      range.selectNodeContents(n);
      var tops = [];
      Array.prototype.forEach.call(range.getClientRects(), function(q){
        var key = Math.round(q.top);
        if (tops.indexOf(key) < 0) tops.push(key);
      });
      return {
        row: String(n.parentNode.className || '').split(' ')[0],
        text: n.textContent.replace(/\s+/g, ' ').trim(),
        width: Math.round(r.width), height: Math.round(r.height),
        clientWidth: n.clientWidth, scrollWidth: n.scrollWidth,
        whiteSpace: cs.whiteSpace,
        lineCount: Math.max(1, tops.length),
        overflow: n.scrollWidth > n.clientWidth + 1
      };
    });
    return {
      count: cells.length,
      wrapped: cells.filter(function(c){ return c.lineCount > 1; }).length,
      truncated: cells.filter(function(c){ return c.overflow; }).length,
      dated: cells.filter(function(c){ return /\d{4}-\d{2}-\d{2}/.test(c.text); }).length,
      cells: cells
    };
  },
  layoutMetrics: function(){
    var page = document.querySelector('.page[data-page="recent"], .page.page-detail');
    if (!page) return null;
    var content = page.querySelector('.content');
    var body = page.querySelector('.pagebody') || page.querySelector('.scroll');
    var insp = page.querySelector('#inspector');
    var table = page.querySelector('.dtable-scroll');
    var w = function(el){ return el ? Math.round(el.getBoundingClientRect().width) : -1; };
    var cr = content ? content.getBoundingClientRect() : null;
    return { page: w(page), content: w(content), contentLeft: cr ? Math.round(cr.left) : -1, contentRight: cr ? Math.round(cr.right) : -1,
      body: w(body), insp: w(insp),
      table: table ? { client: table.clientWidth, scroll: table.scrollWidth, overflow: table.scrollWidth > table.clientWidth + 1 } : null };
  },
  removedDom: function(){
    return {
      phSub: document.querySelectorAll('.ph-sub').length,
      recentStats: document.querySelectorAll('.page[data-page="recent"] .ph-stats').length,
      pheadStats: document.querySelectorAll('.phead-stats').length,
      pheadChips: document.querySelectorAll('.phead-chips').length,
      pheadPath: document.querySelectorAll('.phead-path').length,
      splitrow: document.querySelectorAll('.splitrow').length
    };
  },
  allStatsInfo: function(){
    var el = document.querySelector('.page[data-page="all"] .pagehead .ph-stats');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return { text: el.textContent.replace(/\s+/g, ' ').trim(), left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
  },
  currentProjectChip: function(){
    var el = document.querySelector('.page[data-page="recent"] .ph-cur');
    if (!el) return null;
    return { text: el.textContent.replace(/\s+/g, ' ').trim(), off: el.classList.contains('is-off'), clickable: el.tagName === 'BUTTON' };
  },
  recentCurrentBadges: function(){ return document.querySelectorAll('.page[data-page="recent"] .cur-badge').length; },
  pageGroupControlValue: function(){
    var el = document.querySelector('.pagehead .grpctl .seg button[aria-pressed="true"], .toolbar .grpctl .seg button[aria-pressed="true"]');
    return el ? el.textContent.trim() : '';
  },
  pageGroupControlCount: function(){ return document.querySelectorAll('.pagehead .grpctl, .toolbar .grpctl').length; },
  detailHasPathRow: function(){ return !!document.querySelector('.phead-path'); },
  inspectorBox: function(){
    var el = document.querySelector('#inspector');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    var page = el.closest('.page');
    var pr = page ? page.getBoundingClientRect() : null;
    var cs = getComputedStyle(el);
    return { position: cs.position, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
      width: Math.round(r.width), pageRight: pr ? Math.round(pr.right) : -1, pageTop: pr ? Math.round(pr.top) : -1, pageBottom: pr ? Math.round(pr.bottom) : -1 };
  },
  contentWidth: function(){ var el = document.querySelector('.page .content'); return el ? Math.round(el.getBoundingClientRect().width) : -1; },
  recentDomStats: function(){
    var rows = Array.prototype.slice.call(document.querySelectorAll('.page[data-page="recent"] .rrow'));
    var projs = {}, kinds = [];
    rows.forEach(function(r){
      var b = r.querySelector('.rproj');
      if (b && b.dataset.proj) projs[b.dataset.proj] = 1;
      var k = r.querySelector('.kicon img[data-kind]');
      if (!k) k = r.querySelector('.kind');
      kinds.push(k ? (k.dataset.kind || k.textContent.trim()) : '');
    });
    var notes = rows.map(function(r){ return r.querySelector('.rnote'); }).filter(Boolean);
    var lineH = notes.length ? (parseFloat(getComputedStyle(notes[0]).lineHeight) || 0) : 0;
    return { rows: rows.length, projects: Object.keys(projs).length, kinds: kinds,
      badges: document.querySelectorAll('.page[data-page="recent"] .cur-badge').length,
      notes: notes.length,
      noteTall: lineH ? notes.filter(function(n){ return n.getBoundingClientRect().height > lineH * 1.5; }).length : 0,
      noteTitles: notes.map(function(n){ return n.getAttribute('title') || ''; }),
      rowHeights: rows.map(function(r){ return Math.round(r.getBoundingClientRect().height); }),
      noteLines: lineH ? notes.map(function(n){ return Math.round(n.getBoundingClientRect().height / lineH); }) : [] };
  },
  /* RC20：检查器为并列整高面板，不得覆盖页头工具条；全部项目统计仍可见。 */
  overlayAudit: function(){
    var insp = document.querySelector('#inspector');
    var stats = document.querySelector('.pagehead .ph-stats');
    var acts = document.querySelector('.page-detail .phead-tools') || document.querySelector('.pagehead .ph-acts');
    var r = function(el){ if (!el) return null; var b = el.getBoundingClientRect(); return { left:Math.round(b.left), right:Math.round(b.right), top:Math.round(b.top), bottom:Math.round(b.bottom) }; };
    var inter = function(a, b){ return !!(a && b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)); };
    var ir = r(insp), sr = r(stats), ar = r(acts);
    var hit = null;
    if (stats && sr) {
      var el = document.elementFromPoint((sr.left + sr.right) / 2, (sr.top + sr.bottom) / 2);
      hit = !!(el && (el === stats || stats.contains(el)));
    }
    return { insp: ir, stats: sr, acts: ar, statsIntersect: inter(ir, sr), actsIntersect: inter(ir, ar), statsHitSelf: hit };
  },
  pheadToolsInfo: function(){
    var sel = document.querySelector('.page-detail .phead-switch select');
    var open = document.querySelector('.page-detail .phead-tools [data-act="open-folder"]');
    var info = function(el){
      if (!el) return null;
      var b = el.getBoundingClientRect();
      var cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
      var at = document.elementFromPoint(cx, cy);
      return { left:Math.round(b.left), right:Math.round(b.right), top:Math.round(b.top), bottom:Math.round(b.bottom),
        visible: b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth,
        hit: !!(at && (at === el || el.contains(at))), disabled: !!el.disabled };
    };
    return { select: info(sel), open: info(open) };
  },
  outputUseNote: function(){ var el = document.querySelector('.insp .kv-note'); return el ? el.textContent.trim() : ''; },
  outputUseValue: function(){ var el = document.querySelector('.insp .kv-use'); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; },
  pluginRows: function(){
    return Array.prototype.map.call(document.querySelectorAll('.ptarget'), function(n){
      var r = n.getBoundingClientRect();
      var pv = n.querySelector('.pver');
      return {
        app: n.closest('[data-plugin-group]') ? n.closest('[data-plugin-group]').dataset.pluginGroup : '',
        version: n.dataset.pluginVersion || '', path: (n.querySelector('.ppath') || {}).textContent || '',
        versionText: pv ? pv.textContent.trim() : '', versionTitle: pv ? pv.title : '',
        versionClipped: pv ? pv.scrollWidth > pv.clientWidth + 1 : false,
        openPath: (n.querySelector('.popen') || {}).dataset ? (n.querySelector('.popen').dataset.path || '') : '',
        openAct: (n.querySelector('.popen') || {}).dataset ? (n.querySelector('.popen').dataset.act || '') : '',
        openDisabled: !!(n.querySelector('.popen') && n.querySelector('.popen').disabled),
        status: n.dataset.pluginStatus || '', pill: (n.querySelector('.pill') || {}).textContent || '',
        action: (n.querySelector('.pdeploy') || {}).textContent || '', hasOpen: !!n.querySelector('.popen'),
        height: Math.round(r.height)
      };
    });
  },
  pluginHeadInfo: function(){
    return Array.prototype.map.call(document.querySelectorAll('[data-plugin-group]'), function(n){
      var img = n.querySelector('.plugin-logo');
      var top = n.querySelector('.plugin-top');
      return { app: n.dataset.pluginGroup, icon: img ? img.getAttribute('src') : '', iconLoaded: img ? (img.complete && img.naturalWidth > 0) : false,
        topText: top ? top.textContent.replace(/\s+/g, ' ').trim() : '', kindBadge: !!top && !!top.querySelector('.kind') };
    });
  },
  timeGroupExplicitSaved: function(){ return !!(S.state && S.state.ui && S.state.ui.timeGroupExplicit === true); },
  /* RC18 断言钩子 */
  titlebarAppRegion: function(){
    var el = document.querySelector('.titlebar');
    return el ? getComputedStyle(el).getPropertyValue('-webkit-app-region') : '';
  },
  titlebarButtonRegions: function(){
    return Array.prototype.map.call(document.querySelectorAll('.titlebar button'), function(b){
      return getComputedStyle(b).getPropertyValue('-webkit-app-region');
    });
  },
  /* 扫描当前界面，返回仍用 border-left 或 2–3px 伪元素竖条的元素。 */
  leftBarViolations: function(){
    var out = [];
    var nodes = document.querySelectorAll('.rrow,.erow,.orow,.wrow,.wcard,.navi,.setnav-i,.side-settings,.gh,.fchip,.seg button');
    Array.prototype.forEach.call(nodes, function(el){
      var cs = getComputedStyle(el);
      if (parseFloat(cs.borderLeftWidth) > 0 && cs.borderLeftStyle !== 'none') out.push('border:' + el.className);
      var pb = getComputedStyle(el, '::before');
      if (pb && pb.content && pb.content !== 'none') {
        var w = parseFloat(pb.width), h = parseFloat(pb.height);
        if (w > 0 && w <= 3.5 && h > 4) out.push('before:' + el.className + ':' + w);
      }
    });
    return out;
  },
  firstLastRowRadii: function(sel){
    var body = document.querySelector(sel || '.page[data-page="recent"] .grp-body');
    if (!body) return null;
    var first = body.firstElementChild, last = body.lastElementChild;
    var f = first ? getComputedStyle(first) : null, l = last ? getComputedStyle(last) : null;
    return {
      first: f ? { tl: parseFloat(f.borderTopLeftRadius), tr: parseFloat(f.borderTopRightRadius) } : null,
      last: l ? { bl: parseFloat(l.borderBottomLeftRadius), br: parseFloat(l.borderBottomRightRadius) } : null,
      overflow: getComputedStyle(body).overflow
    };
  },
  recentFoldableCount: function(){ return document.querySelectorAll('.page[data-page="recent"] .gh-fold').length; },
  recentCollapsedCount: function(){ return document.querySelectorAll('.page[data-page="recent"] .grp.is-collapsed').length; },
  recentGroupKeys: function(){ return Array.prototype.map.call(document.querySelectorAll('.page[data-page="recent"] .grp'), function(n){ return n.dataset.group; }); },
  activeTimeGroup: function(){ return timeGroupMode(); },
  appliedTimeGroup: function(){ return document.documentElement.getAttribute('data-time-group'); },
  timeGroupSaved: function(){ return S.state && S.state.ui ? S.state.ui.timeGroup : ''; },
  groupTitles: function(sel){
    return Array.prototype.map.call(document.querySelectorAll((sel || '.page') + ' .gh-t'), function(n){ return n.textContent.trim(); });
  },
  groupCollapsedKeys: function(){ return S.wallCollapsed.slice(); },
  groupCollapsedSaved: function(){ return S.state && S.state.ui && Array.isArray(S.state.ui.wallCollapsedMonths) ? S.state.ui.wallCollapsedMonths.slice() : []; },
  defaultsModalOpen: function(){ return defaultsModalOpen(); },
  defaultsModalValues: function(){
    var a = document.getElementById('set-author'), r = document.getElementById('set-resolution');
    if (!a || !r) return null;
    return { author: a.value, resolution: r.value };
  },
  openDefaultsModal: function(){ openDefaultsModal(); return true; },
  closeDefaultsModal: function(){ closeDefaultsModal(); return true; },
  markBadgeCount: function(){ return document.querySelectorAll('.mark svg').length; },
  markBadgeInfo: function(sel){
    var el = document.querySelector(sel || '.page[data-page="recent"] .rrow .mark');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), cls: el.className, svg: !!el.querySelector('svg'),
      color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor };
  },
  rowTintInfo: function(sel){
    var el = document.querySelector(sel || '.page[data-page="recent"] .rrow.is-main');
    if (!el) return null;
    var cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) };
  },
  markButtonInfo: function(){
    var el = document.querySelector('.markpick .markbtn[aria-pressed="true"]');
    if (!el) return null;
    var cs = getComputedStyle(el);
    return { count: document.querySelectorAll('.markpick .markbtn').length, bg: cs.backgroundColor, fg: cs.color, hasSvg: !!el.querySelector('svg') };
  },
  /* ── RC23 断言钩子 ─────────────────────────────────────────── */
  themeToggleInfo: function(){
    var el = document.getElementById('theme-toggle');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var icon = el.querySelector('svg');
    return { exists: true, width: Math.round(r.width), height: Math.round(r.height),
      displayed: cs.display !== 'none' && r.width > 0,
      title: el.title, aria: el.getAttribute('aria-label'), pressed: el.getAttribute('aria-pressed'),
      appRegion: cs.getPropertyValue('-webkit-app-region'),
      iconPaths: icon ? icon.innerHTML : '',
      iconSize: icon ? { w: Math.round(icon.getBoundingClientRect().width), h: Math.round(icon.getBoundingClientRect().height) } : null,
      rightZoneFits: r.right <= window.innerWidth - (document.querySelector('.tb-win') ? window.innerWidth - document.querySelector('.tb-win').getBoundingClientRect().right : 0) + 1 };
  },
  themeToggleLabel: function(){
    var el = document.getElementById('theme-toggle');
    return el ? el.getAttribute('aria-label') : '';
  },
  recentHeaderAudit: function(){
    var page = document.querySelector('.page[data-page="recent"]');
    if (!page) return null;
    var row = page.querySelector('.rrow');
    var rect = function(el){ if (!el) return null; var r = el.getBoundingClientRect(); return { left:Math.round(r.left), right:Math.round(r.right), top:Math.round(r.top), bottom:Math.round(r.bottom), width:Math.round(r.width), height:Math.round(r.height) }; };
    var toolbar = page.querySelector('.toolbar.recent-toolbar');
    var search = toolbar ? toolbar.querySelector('.search') : null;
    var seg = toolbar ? toolbar.querySelector('.seg') : null;
    var toggle = toolbar ? toolbar.querySelector('.toggle') : null;
    var groupRow = page.querySelector('.pagehead .grpctl');
    var ar = search ? search.getBoundingClientRect() : null;
    var gr = groupRow ? groupRow.getBoundingClientRect() : null;
    return {
      headers: page.querySelectorAll('.thead').length,
      flatHeaders: page.querySelectorAll('.thead-er, .thead-flat').length,
      rowCount: page.querySelectorAll('.rrow').length,
      search: rect(search), seg: rect(seg), toggle: rect(toggle), groupRow: rect(groupRow),
      searchRightAligned: !!(ar && toolbar && (function(){var cs=getComputedStyle(toolbar);var pr=parseFloat(cs.paddingRight)||0;var tr=toolbar.getBoundingClientRect();return Math.abs(ar.right - (tr.right - pr)) <= 2;})()),
      searchBelowGroup: !!(ar && gr && ar.top >= gr.bottom - 1),
      searchOnOwnLine: !!(ar && gr && ar.top >= gr.bottom - 1),
      toolbarOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth + 1 : null,
      row: row ? { height: Math.round(row.getBoundingClientRect().height), cols: getComputedStyle(row).gridTemplateColumns } : null,
      rowParts: row ? {
        mark: !!row.querySelector('.mark'), name: !!row.querySelector('.rname'), project: !!row.querySelector('.rproj'),
        kindIcon: !!row.querySelector('.kicon img'), kindText: !!row.querySelector('.kind'),
        time: !!row.querySelector('.rtime'), timeRight: (function(){ var t = row.querySelector('.rtime'); return t ? getComputedStyle(t).textAlign : ''; })()
      } : null
    };
  },
  /* RC30：最近改动按标记定位 / 详情定位 / 全部项目激活项目强调 审计钩子 */
  recentMarkInfo: function(){
    var page = document.querySelector('.page[data-page="recent"]');
    if (!page) return null;
    var toolbar = page.querySelector('.toolbar.recent-toolbar');
    var ctl = page.querySelector('.markctl');
    var chips = Array.prototype.map.call(page.querySelectorAll('.markctl [data-seg="mark"]'), function(b){
      var r = b.getBoundingClientRect();
      return { val:b.dataset.val || '', text:b.textContent.replace(/\s+/g, ' ').trim(),
        pressed:b.getAttribute('aria-pressed') === 'true', title:b.title || '',
        w:Math.round(r.width), h:Math.round(r.height), left:Math.round(r.left), right:Math.round(r.right) };
    });
    var rows = Array.prototype.map.call(page.querySelectorAll('.rrow'), function(r){
      return { key:r.dataset.key || '', cls:String(r.className || '') };
    });
    var empty = page.querySelector('.empty-state');
    var rowsByTop = {};
    if (toolbar) Array.prototype.forEach.call(toolbar.children, function(ch){
      var r = ch.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) rowsByTop[Math.round(r.top)] = 1;
    });
    return {
      current: S.recentMark || 'all',
      counts: recentMarkCounts(),
      chips: chips,
      rows: rows,
      rowCount: rows.length,
      emptyTitle: empty && empty.querySelector('.empty-title') ? empty.querySelector('.empty-title').textContent.trim() : '',
      emptyDesc: empty && empty.querySelector('.empty-desc') ? empty.querySelector('.empty-desc').textContent.trim() : '',
      emptyActions: Array.prototype.map.call(page.querySelectorAll('.empty-state .empty-actions button'), function(b){ return b.textContent.replace(/\s+/g, ' ').trim(); }),
      labelText: ctl && ctl.querySelector('.grpctl-label') ? ctl.querySelector('.grpctl-label').textContent.trim() : '',
      ariaLabel: ctl && ctl.querySelector('.seg') ? ctl.querySelector('.seg').getAttribute('aria-label') : '',
      toolbarOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth + 1 : null,
      toolbarLineCount: Object.keys(rowsByTop).length,
      selectedKey: S.selected || null,
      inspectorVisible: !!page.querySelector('#inspector'),
      activeEl: (function(){ var a = document.activeElement; return a ? { tag:a.tagName || '', seg:(a.dataset && a.dataset.seg) || '', val:(a.dataset && a.dataset.val) || '', focusKey:(a.dataset && a.dataset.focusKey) || '', cls:String(a.className || '') } : null; })(),
      groupCount: page.querySelectorAll('.grp').length
    };
  },
  /* RC39 Step 4：最近产出视图数据 / DOM 审计钩子。 */
  recentOutputsInfo: function(){
    var o = S.recentOutputs || {};
    var visRows = recentOutputsVisible();
    var shownCount = Math.min(visRows.length, recentOutShownLimit());
    return {
      count: (o.rows || []).length, loading: !!o.loading, loaded: !!o.loaded, partial: !!o.partial, scanning: !!o.scanning,
      generatedAt: o.generatedAt || 0, seq: o.seq || 0, error: o.error || '',
      total: o.total || (o.rows || []).length, capped: !!o.capped, projectCapped: !!o.projectCapped, globalCapped: !!o.globalCapped,
      perProjectLimit: o.perProjectLimit || 0, globalLimit: o.globalLimit || 0,
      renderedCount: shownCount, pageSize: RECENT_OUTS_PAGE_SIZE, hasMore: visRows.length > shownCount,
      activeType: S.recentOutType || 'all', query: S.query.out || '',
      visibleCount: visRows.length,
      focusActive: recentOutputFocusActive(), focusToggle: !!S.recentOutFocus,
      focusId: currentFocusProjectId(), focusName: (currentFocusProject() || {}).name || '',
      selectedKey: S.recentOutSel || '',
      counts: recentOutCounts(),
      rows: (o.rows || []).map(function(r){
        return { key:r.key || '', outputKey:r.outputKey || '', fileName:r.fileName || '', fullPath:r.fullPath || '', relPath:r.relPath || '',
          relDir:r.relDir || '', ext:r.ext || '', category:r.category || '',
          kind:r.kind || 'file', typeKey:r.typeKey || '', typeLabel:r.typeLabel || '', projId:r.projId || '', projName:r.projName || '',
          projPath:r.projPath || '', mtimeMs:r.mtimeMs || 0, missing:!!r.missing, exists:r.exists !== false,
          external:!!r.external, outsideProject:!!r.outsideProject, status:r.status || '', statusLabel:outStatusBadgeLabel(r),
          sourceLabel:r.sourceLabel || '', hasSource:!!r.hasSource, actionLabel:r.actionLabel || '', linkedBy:r.linkedBy || '',
          host:r.host || '', first:r.first || '', last:r.last || '', prefix:r.prefix || '',
          firstMtimeMs:Number(r.firstMtimeMs) || 0, firstSize:Number(r.firstSize) || 0,
          frameCount:Number(r.frameCount) || 0, sizeLabel:r.sizeLabel || '', note:r.note || '' };
      })
    };
  },
  recentThumbsInfo: function(){
    var nodes = document.querySelectorAll('[data-thumb-sig]');
    var domLoaded = 0, domFailed = 0;
    for (var i = 0; i < nodes.length; i++){
      if (nodes[i].classList.contains('is-loaded')) domLoaded++;
      else if (nodes[i].classList.contains('is-failed')) domFailed++;
    }
    var memOk = 0, memFail = 0, memLoading = 0;
    var keys = Object.keys(outThumbMem);
    keys.forEach(function(k){
      var st = outThumbMem[k];
      if (!st) return;
      if (st.status === 'ok') memOk++;
      else if (st.status === 'fail') memFail++;
      else if (st.status === 'loading') memLoading++;
    });
    return {
      requests: outThumbStats.requests, active: outThumbActive, maxActive: outThumbStats.maxActive, queue: outThumbQueue.length,
      domNodes: nodes.length, domLoaded: domLoaded, domFailed: domFailed,
      memTotal: keys.length, memOk: memOk, memFail: memFail, memLoading: memLoading,
      memChars: outThumbMemChars, memMaxChars: OUT_THUMB_MEM_MAX_CHARS, memMaxEntries: OUT_THUMB_MEM_MAX
    };
  },
  recentOutputsDom: function(){
    var page = document.querySelector('.page[data-page="recent"]');
    if (!page) return null;
    var viewBtns = Array.prototype.map.call(page.querySelectorAll('.viewswitch [data-seg="recentView"]'), function(b){
      var r = b.getBoundingClientRect();
      return { val:b.dataset.val || '', pressed:b.getAttribute('aria-pressed') === 'true', text:b.textContent.replace(/\s+/g, ' ').trim(),
        focusKey:b.dataset.focusKey || '', w:Math.round(r.width), h:Math.round(r.height), top:Math.round(r.top), left:Math.round(r.left), right:Math.round(r.right) };
    });
    var typeBtns = Array.prototype.map.call(page.querySelectorAll('.recent-outputs-toolbar [data-seg="recentOutType"]'), function(b){
      return { val:b.dataset.val || '', pressed:b.getAttribute('aria-pressed') === 'true', text:b.textContent.replace(/\s+/g, ' ').trim(), focusKey:b.dataset.focusKey || '' };
    });
    var rows = Array.prototype.map.call(page.querySelectorAll('.recent-out-row'), function(el){
      var r = el.getBoundingClientRect();
      var gh = el.querySelector('.rout-proj');
      var icEl = el.querySelector('.rout-ic');
      var ics = icEl ? getComputedStyle(icEl) : null;
      return { key:el.dataset.outKey || '', proj:el.dataset.proj || (gh ? (gh.dataset.proj || '') : ''), hasRowDataProj:el.hasAttribute('data-proj'),
        selected:el.classList.contains('is-selected'), ariaSelected:el.getAttribute('aria-selected') || '',
        cls:String(el.className || ''),
        name:(el.querySelector('.rout-name') || {}).textContent || '', time:(el.querySelector('.rout-time') || {}).textContent || '',
        tags:Array.prototype.map.call(el.querySelectorAll('.rout-tag'), function(t){ return { text:t.textContent.replace(/\s+/g, ' ').trim(), cls:String(t.className || '') }; }),
        projText:gh ? gh.textContent.replace(/\s+/g, ' ').trim() : '',
        srcs:Array.prototype.map.call(el.querySelectorAll('.rout-src'), function(t){ return t.textContent.replace(/\s+/g, ' ').trim(); }),
        sub:(el.querySelector('.rout-sub') || {}).textContent || '',
        ic: icEl ? { cls:String(icEl.className || ''), bg:ics.backgroundColor, color:ics.color, border:ics.borderColor,
          pathCount:icEl.querySelectorAll('path, circle, rect').length, svg:icEl.innerHTML, opacity:ics.opacity } : null,
        thumb: (function(){
          var th = el.querySelector('.rout-thumb');
          if (!th) return null;
          var im = th.querySelector('img.rout-thumb-img');
          var tr = th.getBoundingClientRect();
          var ts = getComputedStyle(th);
          return { sig: th.dataset.thumbSig || '', loaded: th.classList.contains('is-loaded'), failed: th.classList.contains('is-failed'),
            hasImg: !!im, imgSrc: im ? String(im.getAttribute('src') || '').slice(0, 32) : '', imgLen: im ? String(im.getAttribute('src') || '').length : 0,
            w: Math.round(tr.width), h: Math.round(tr.height), radius: ts.borderRadius, bg: ts.backgroundColor,
            imgW: im ? Math.round(im.getBoundingClientRect().width) : 0, imgH: im ? Math.round(im.getBoundingClientRect().height) : 0 };
        })(),
        acts:Array.prototype.map.call(el.querySelectorAll('.rout-acts button[data-act]'), function(b){
          return { act:b.dataset.act || '', text:b.textContent.replace(/\s+/g, ' ').trim(), disabled:!!b.disabled, focusKey:b.dataset.focusKey || '' };
        }),
        bg:getComputedStyle(el).backgroundColor,
        visible: r.width > 0 && r.height > 0, w:Math.round(r.width), h:Math.round(r.height) };
    });
    var fEl = page.querySelector('.recent-outputs-toolbar [data-act="recent-out-focus-current"]');
    var focusInfo = fEl ? {
      exists: true, disabled: !!fEl.disabled, pressed: fEl.getAttribute('aria-pressed') === 'true',
      checked: (fEl.querySelector('.sw') || {}).getAttribute ? fEl.querySelector('.sw').getAttribute('aria-checked') === 'true' : false,
      text: fEl.textContent.replace(/\s+/g, ' ').trim(), title: fEl.title || '',
      proj: (fEl.querySelector('.rout-focus-proj') || {}).textContent || '',
      on: fEl.classList.contains('is-on'), focusKey: fEl.dataset.focusKey || ''
    } : { exists: false };
    var inspEl = page.querySelector('#inspector[data-insp-kind="recent-output"]');
    var inspInfo = null;
    if (inspEl) {
      var kv = {};
      Array.prototype.forEach.call(inspEl.querySelectorAll('dl.kv'), function(dl){
        var kids = dl.children;
        for (var ki = 0; ki + 1 < kids.length; ki += 2) {
          if (kids[ki].tagName === 'DT' && kids[ki + 1].tagName === 'DD') kv[kids[ki].textContent.trim()] = kids[ki + 1].textContent.replace(/\s+/g, ' ').trim();
        }
      });
      inspInfo = {
        present: true, kind: inspEl.dataset.inspKind || '',
        title: (inspEl.querySelector('.insp-title') || {}).textContent || '',
        eyebrow: (inspEl.querySelector('.insp-eyebrow') || {}).textContent.replace(/\s+/g, ' ').trim() || '',
        typeLine: (inspEl.querySelector('.insp-type') || {}).textContent.replace(/\s+/g, ' ').trim() || '',
        projId: inspEl.querySelector('.insp-proj') ? (inspEl.querySelector('.insp-proj').dataset.proj || '') : '',
        projText: inspEl.querySelector('.insp-proj') ? inspEl.querySelector('.insp-proj').textContent.replace(/\s+/g, ' ').trim() : '',
        acts: Array.prototype.map.call(inspEl.querySelectorAll('.acts button[data-act]'), function(b){
          return { act:b.dataset.act || '', text:b.textContent.replace(/\s+/g, ' ').trim(), disabled:!!b.disabled, focusKey:b.dataset.focusKey || '',
            rproj:b.dataset.rproj || '', outKey:b.dataset.outKey || '', outFull:b.dataset.outFull || '', ariaLabel:b.getAttribute('aria-label') || '' };
        }),
        kv: kv,
        preview: (function(){
          var pv = inspEl.querySelector('.rout-preview');
          if (!pv) return null;
          var im = pv.querySelector('img.rout-thumb-img');
          var pr = pv.getBoundingClientRect();
          return { sig: pv.dataset.thumbSig || '', loaded: pv.classList.contains('is-loaded'), failed: pv.classList.contains('is-failed'),
            hasImg: !!im, imgSrc: im ? String(im.getAttribute('src') || '').slice(0, 32) : '', imgLen: im ? String(im.getAttribute('src') || '').length : 0,
            w: Math.round(pr.width), h: Math.round(pr.height) };
        })(),
        path: (inspEl.querySelector('.pathbox span') || {}).textContent || '',
        note: (inspEl.querySelector('.rout-insp-note') || {}).textContent || '',
        noteEmpty: !!inspEl.querySelector('[data-insp-sec="note"] .ro-empty'),
        sections: Array.prototype.map.call(inspEl.querySelectorAll('[data-insp-sec]'), function(s){ return s.dataset.inspSec || ''; }),
        closeBtn: !!inspEl.querySelector('[data-act="close-recent-out-insp"]'),
        rect: (function(){ var ir = inspEl.getBoundingClientRect(); return { w:Math.round(ir.width), h:Math.round(ir.height), left:Math.round(ir.left), top:Math.round(ir.top) }; })()
      };
    }
    var groups = Array.prototype.map.call(page.querySelectorAll('.grp'), function(sec){
      var fh = sec.querySelector('.gh-fold');
      return { key:sec.dataset.group || '', title:(sec.querySelector('.gh-t') || {}).textContent || '',
        count:(sec.querySelector('.gh-count') || {}).textContent || '',
        collapsed:sec.classList.contains('is-collapsed'), rows:sec.querySelectorAll('.recent-out-row').length,
        ariaExpanded:fh ? fh.getAttribute('aria-expanded') : null };
    });
    var sc = page.querySelector('.scroll');
    var emptyEl = page.querySelector('.empty-state');
    var tb = page.querySelector('.recent-outputs-toolbar');
    var sw = page.querySelector('.viewswitch-row');
    var swr = sw ? sw.getBoundingClientRect() : null;
    var ph = page.querySelector('.pagehead');
    var phr = ph ? ph.getBoundingClientRect() : null;
    return {
      present:true, viewSwitch:viewBtns, typeBtns:typeBtns, rows:rows, groups:groups,
      rowCount:rows.length, groupCount:groups.length,
      title:(page.querySelector('.ph-title') || {}).textContent || '',
      viewSwitchCentered: swr && phr ? Math.abs((swr.left + swr.right) / 2 - (phr.left + phr.right) / 2) <= 2 : false,
      toolbarOverflow: tb ? tb.scrollWidth > tb.clientWidth + 1 : null,
      toolbarText: tb ? tb.textContent.replace(/\s+/g, ' ').trim() : '',
      searchValue: (page.querySelector('[data-q="out"]') || {}).value || '',
      scrollTop: sc ? Math.round(sc.scrollTop) : 0,
      loading: !!page.querySelector('.rout-loading'),
      emptyTitle: emptyEl && emptyEl.querySelector('.empty-title') ? emptyEl.querySelector('.empty-title').textContent.trim() : '',
      emptyDesc: emptyEl && emptyEl.querySelector('.empty-desc') ? emptyEl.querySelector('.empty-desc').textContent.trim() : '',
      emptyActions: Array.prototype.map.call(page.querySelectorAll('.empty-state .empty-actions button'), function(b){ return b.textContent.replace(/\s+/g, ' ').trim(); }),
      streamEnd: (page.querySelector('.stream-end') || {}).textContent || '',
      groupControlCount: page.querySelectorAll('.pagehead .grpctl, .toolbar .grpctl').length,
      focus: focusInfo,
      inspector: inspInfo,
      inspectorVisible: !!inspEl
    };
  },
  async loadRecentOutputs(force){ await loadRecentOutputs(!!force); return true; },
  /* RC30：详情工程筛选（类型 + 标记 + 搜索）审计钩子。 */
  detailMarkFilterInfo: function(){
    var page = document.querySelector('.page-detail');
    if (!page) return null;
    var fr = page.querySelector('.filterrow');
    var frr = fr ? fr.getBoundingClientRect() : null;
    var box = function(el){
      var r = el.getBoundingClientRect();
      return {
        w: Math.round(r.width), h: Math.round(r.height),
        left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
        inside: !!(frr && r.left >= frr.left - 1 && r.right <= frr.right + 1 && r.top >= frr.top - 1 && r.bottom <= frr.bottom + 1)
      };
    };
    var chipParts = function(b){
      var nEl = b.querySelector('.n');
      var label = '';
      Array.prototype.forEach.call(b.childNodes, function(n){ if (n.nodeType === 3) label += n.nodeValue; });
      return { label: label.replace(/\s+/g, ''), count: nEl ? parseInt(nEl.textContent, 10) || 0 : 0 };
    };
    var markChips = Array.prototype.map.call(page.querySelectorAll('.filterrow .markf [data-emark]'), function(b){
      var info = box(b);
      var parts = chipParts(b);
      return {
        mark: b.dataset.emark || '', text: b.textContent.replace(/\s+/g, ' ').trim(),
        label: parts.label, count: parts.count,
        pressed: b.getAttribute('aria-pressed') === 'true', on: b.classList.contains('is-on'),
        disabled: !!b.disabled, title: b.title || '', icon: !!b.querySelector('svg'),
        w: info.w, h: info.h, left: info.left, right: info.right, top: info.top, bottom: info.bottom, inside: info.inside
      };
    });
    var kindChips = Array.prototype.map.call(page.querySelectorAll('.filterrow [data-ekind]'), function(b){
      var info = box(b);
      var parts = chipParts(b);
      return {
        kind: b.dataset.ekind || '', text: b.textContent.replace(/\s+/g, ' ').trim(),
        label: parts.label, count: parts.count,
        pressed: b.getAttribute('aria-pressed') === 'true', on: b.classList.contains('is-on'),
        disabled: !!b.disabled, w: info.w, h: info.h, inside: info.inside
      };
    });
    var rows = Array.prototype.map.call(page.querySelectorAll('.page-detail .erow'), function(r){
      var cls = String(r.className || '');
      return {
        key: r.dataset.key || '', kind: r.dataset.kind || '', mark: r.dataset.mark || '',
        name: (r.querySelector('.rname') || {}).textContent || '',
        selected: r.getAttribute('aria-selected') === 'true', cls: cls
      };
    });
    var empty = page.querySelector('.empty-state');
    var act = document.activeElement;
    return {
      present: !!fr,
      markChips: markChips,
      kindChips: kindChips,
      mark: S.detailMark || 'all',
      kind: S.detailKind || 'all',
      query: S.query.detail || '',
      counts: S.detail ? detailMarkCounts(S.detail) : null,
      kindCounts: S.detail ? detailKindCounts(S.detail) : null,
      totalEng: S.detail && S.detail.eng ? S.detail.eng.length : 0,
      rows: rows,
      rowCount: rows.length,
      selectedKey: S.detailSel || null,
      selectedVisible: rows.some(function(r){ return r.selected; }),
      inspectorVisible: !!document.getElementById('inspector'),
      emptyTitle: empty && empty.querySelector('.empty-title') ? empty.querySelector('.empty-title').textContent.trim() : '',
      emptyDesc: empty && empty.querySelector('.empty-desc') ? empty.querySelector('.empty-desc').textContent.trim() : '',
      emptyActions: Array.prototype.map.call(page.querySelectorAll('.empty-state .empty-actions button'), function(b){
        return { text: b.textContent.replace(/\s+/g, ' ').trim(), act: b.dataset.act || '' };
      }),
      groupCounts: Array.prototype.map.call(page.querySelectorAll('.dgroup .gh .n'), function(n){ return n.textContent.trim(); }),
      filterRowOverflow: fr ? fr.scrollWidth > fr.clientWidth + 1 : null,
      filterRowRect: frr ? { left: Math.round(frr.left), right: Math.round(frr.right), top: Math.round(frr.top), bottom: Math.round(frr.bottom), h: Math.round(frr.height) } : null,
      activeEl: act ? { tag: act.tagName || '', emark: (act.dataset && act.dataset.emark) || '', ekind: (act.dataset && act.dataset.ekind) || '', focusKey: (act.dataset && act.dataset.focusKey) || '', act: (act.dataset && act.dataset.act) || '', cls: String(act.className || '') } : null,
      hasShadow: Array.prototype.some.call(page.querySelectorAll('.filterrow *, .erow'), function(el){
        var sh = getComputedStyle(el).boxShadow; return !!(sh && sh !== 'none');
      }),
      clearFilterPresent: !!page.querySelector('.filterrow [data-act="detail-filters-clear"]')
    };
  },
  wallActiveAudit: function(){
    var page = document.querySelector('.page[data-page="all"]');
    if (!page) return null;
    var styleOf = function(el){
      if (!el) return null;
      var cs = getComputedStyle(el); var r = el.getBoundingClientRect();
      return { bg: cs.backgroundColor, borderColor: cs.borderTopColor, borderWidth: cs.borderTopWidth,
        outlineColor: cs.outlineColor, outlineWidth: cs.outlineStyle === 'none' ? '0px' : cs.outlineWidth, /* 新版 Chromium 在无描边时返回 3px */ outlineStyle: cs.outlineStyle,
        shadow: cs.boxShadow, leftBorderWidth: cs.borderLeftWidth,
        w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left) };
    };
    var activeRow = page.querySelector('.wrow.is-active');
    var plainRow = page.querySelector('.wrow:not(.is-active)');
    var activeCard = page.querySelector('.wcard.is-current');
    var plainCard = page.querySelector('.wcard:not(.is-current)');
    var rowName = activeRow ? activeRow.querySelector('.w-name') : null;
    var rowNameCs = rowName ? getComputedStyle(rowName) : null;
    var rowId = activeRow ? activeRow.querySelector('.w-id') : null;
    var rowIdCs = rowId ? getComputedStyle(rowId) : null;
    var rowBadge = activeRow ? activeRow.querySelector('.pill.active') : null;
    var rowBadgeCs = rowBadge ? getComputedStyle(rowBadge) : null;
    var cardBadge = activeCard ? activeCard.querySelector('.wcard-badge.current') : null;
    var cardBadgeCs = cardBadge ? getComputedStyle(cardBadge) : null;
    var cardOn = activeCard ? activeCard.querySelector('.wcard-on') : null;
    var cardOnCs = cardOn ? getComputedStyle(cardOn) : null;
    var cover = activeCard ? activeCard.querySelector('.wcard-cover') : null;
    var foot = activeCard ? activeCard.querySelector('.wcard-foot') : null;
    var nameEl = activeCard ? activeCard.querySelector('.wcard-name') : null;
    var plainName = plainCard ? plainCard.querySelector('.wcard-name') : null;
    var footOk = activeCard ? activeCard.querySelector('.wcard-foot .st-ok') : null;
    var plainFootOk = plainCard ? plainCard.querySelector('.wcard-foot .st-ok') : null;
    var scroll = page.querySelector('.scroll');
    return {
      listMode: !!page.querySelector('.wrow'),
      cardsMode: !!page.querySelector('.wcard'),
      activeRows: page.querySelectorAll('.wrow.is-active').length,
      activeCards: page.querySelectorAll('.wcard.is-current').length,
      activeRowId: activeRow ? activeRow.dataset.proj : '',
      activeCardId: activeCard ? activeCard.dataset.proj : '',
      activeRow: styleOf(activeRow),
      plainRow: styleOf(plainRow),
      rowNameColor: rowNameCs ? rowNameCs.color : '',
      rowNameWeight: rowNameCs ? rowNameCs.fontWeight : '',
      rowIdColor: rowIdCs ? rowIdCs.color : '',
      rowIdWeight: rowIdCs ? rowIdCs.fontWeight : '',
      rowBadge: rowBadge ? { text: rowBadge.textContent.replace(/\s+/g, ' ').trim(), bg: rowBadgeCs.backgroundColor, fg: rowBadgeCs.color, weight: rowBadgeCs.fontWeight, h: Math.round(rowBadge.getBoundingClientRect().height), hasIcon: !!rowBadge.querySelector('svg') } : null,
      activeCard: styleOf(activeCard),
      plainCard: styleOf(plainCard),
      cardBg: activeCard ? getComputedStyle(activeCard).backgroundColor : '',
      cardCoverBorder: cover ? getComputedStyle(cover).borderBottomColor : '',
      cardFootBorder: foot ? getComputedStyle(foot).borderTopColor : '',
      cardNameColor: nameEl ? getComputedStyle(nameEl).color : '',
      plainCardNameColor: plainName ? getComputedStyle(plainName).color : '',
      cardBadge: cardBadge ? { text: cardBadge.textContent.replace(/\s+/g, ' ').trim(), bg: cardBadgeCs.backgroundColor, fg: cardBadgeCs.color, weight: cardBadgeCs.fontWeight, h: Math.round(cardBadge.getBoundingClientRect().height), w: Math.round(cardBadge.getBoundingClientRect().width), hasIcon: !!cardBadge.querySelector('svg') } : null,
      cardOn: cardOn ? { text: cardOn.textContent.replace(/\s+/g, ' ').trim(), bg: cardOnCs.backgroundColor, fg: cardOnCs.color, border: cardOnCs.borderTopColor, weight: cardOnCs.fontWeight, h: Math.round(cardOn.getBoundingClientRect().height), hasIcon: !!cardOn.querySelector('svg') } : null,
      cardFootOkColor: footOk ? getComputedStyle(footOk).color : '',
      plainCardFootOkColor: plainFootOk ? getComputedStyle(plainFootOk).color : '',
      overflowX: scroll ? scroll.scrollWidth > scroll.clientWidth + 2 : null
    };
  },
  /* 全部项目 · 「墨玉反相」激活样式审计：激活 / 普通行与卡片的完整计算样式 + 令牌实色，
     供回归断言关键文字 / 背景对比度（正文 ≥4.5、大字 ≥3）与几何不变。 */
  dossierAudit: function(){
    var page = document.querySelector('.page[data-page="all"]');
    if (!page) return null;
    var tk = function(name){
      var d = document.createElement('div'); d.style.color = 'var(' + name + ')'; document.body.appendChild(d);
      var c = getComputedStyle(d).color; d.remove(); return c;
    };
    var info = function(el){
      if (!el) return null;
      var cs = getComputedStyle(el); var r = el.getBoundingClientRect();
      return {
        bg: cs.backgroundColor, color: cs.color, borderColor: cs.borderTopColor,
        borderBottomColor: cs.borderBottomColor, borderWidth: cs.borderTopWidth,
        borderStyle: cs.borderTopStyle, borderLeftWidth: cs.borderLeftWidth,
        outlineWidth: cs.outlineStyle === 'none' ? '0px' : cs.outlineWidth, /* 新版 Chromium 在无描边时返回 3px */ outlineStyle: cs.outlineStyle, outlineColor: cs.outlineColor,
        shadow: cs.boxShadow, display: cs.display, opacity: cs.opacity,
        weight: cs.fontWeight, size: cs.fontSize, radius: cs.borderTopLeftRadius,
        w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left),
        right: Math.round(r.right), bottom: Math.round(r.bottom),
        textOverflow: cs.textOverflow, whiteSpace: cs.whiteSpace, overflowX: cs.overflowX,
        scrollW: el.scrollWidth, clientW: el.clientWidth
      };
    };
    var pick = function(root, sel){ return root ? root.querySelector(sel) : null; };
    var rowInfo = function(row){
      if (!row) return null;
      return {
        box: info(row), cols: getComputedStyle(row).gridTemplateColumns.split(/\s+/).filter(Boolean).length,
        id: info(pick(row, '.w-id')), idText: info(pick(row, '.w-id > span:not(.w-mark)')), mark: info(pick(row, '.w-mark')),
        name: info(pick(row, '.w-name')), client: info(pick(row, '.w-client')), num: info(pick(row, '.r.num')),
        mod: info(pick(row, '.w-mod')), op: info(pick(row, '.w-op')),
        pillActive: info(pick(row, '.pill.active')), pillBlank: info(pick(row, '.pill.blank')),
        setBtn: !!pick(row, '[data-act="set-active"]')
      };
    };
    var cardInfo = function(card){
      if (!card) return null;
      return {
        box: info(card), cover: info(pick(card, '.wcard-cover')), motif: info(pick(card, '.wcard-motif')),
        client: info(pick(card, '.wcard-client')),
        badgeCurrent: info(pick(card, '.wcard-badge.current')), badgeBlank: info(pick(card, '.wcard-badge.blank')),
        badgeMiss: info(pick(card, '.wcard-badge.miss')), time: info(pick(card, '.wcard-time')),
        num: info(pick(card, '.wcard-num')), coverName: info(pick(card, '.wcard-cover-name')),
        body: info(pick(card, '.wcard-body')), name: info(pick(card, '.wcard-name')), go: info(pick(card, '.wcard-go')),
        no: info(pick(card, '.wcard-no')), meta: info(pick(card, '.wcard-meta')), metaTime: info(pick(card, '.wcard-meta .time')),
        foot: info(pick(card, '.wcard-foot')), stOk: info(pick(card, '.wcard-foot .st-ok')), stMiss: info(pick(card, '.wcard-foot .st-miss')),
        size: info(pick(card, '.wcard-size')), on: info(pick(card, '.wcard-on')),
        setBtn: !!pick(card, '[data-act="set-active"]')
      };
    };
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      accent: document.documentElement.getAttribute('data-accent'),
      tokens: {
        fill: tk('--dossier-fill'), onFill: tk('--dossier-on-fill'), bg: tk('--dossier-bg'), bg2: tk('--dossier-bg-2'),
        fg: tk('--dossier-fg'), fg2: tk('--dossier-fg-2'), line: tk('--dossier-line'),
        ok: tk('--dossier-ok'), danger: tk('--dossier-danger'),
        blankBg: tk('--dossier-blank-bg'), blankFg: tk('--dossier-blank-fg'),
        missBg: tk('--dossier-miss-bg'), missFg: tk('--dossier-miss-fg'),
        surface: tk('--surface'), ink: tk('--ink'), hairline: tk('--line'), accentSoft: tk('--accent-soft'), accentText: tk('--accent-text')
      },
      activeRows: page.querySelectorAll('.wrow.is-active').length,
      activeCards: page.querySelectorAll('.wcard.is-current').length,
      activeRow: rowInfo(page.querySelector('.wrow.is-active')), plainRow: rowInfo(page.querySelector('.wrow:not(.is-active)')),
      activeCard: cardInfo(page.querySelector('.wcard.is-current')), plainCard: cardInfo(page.querySelector('.wcard:not(.is-current)'))
    };
  },
  markRowAudit: function(){
    var out = { main: null, key: null, plain: null };
    var pick = function(sel){
      var el = document.querySelector(sel);
      if (!el) return null;
      var cs = getComputedStyle(el);
      var mark = el.querySelector('.mark');
      var label = el.querySelector('.mlabel');
      var mr = mark ? getComputedStyle(mark) : null;
      return { bg: cs.backgroundColor, label: label ? label.textContent.trim() : '',
        labelBg: label ? getComputedStyle(label).backgroundColor : '', labelFg: label ? getComputedStyle(label).color : '',
        markCls: mark ? mark.className : '', markClickable: !!(mark && mark.dataset && mark.dataset.act === 'row-mark'),
        markColor: mr ? mr.color : '', markBg: mr ? mr.backgroundColor : '' };
    };
    out.main = pick('.page[data-page="recent"] .rrow.is-main');
    out.key = pick('.page[data-page="recent"] .rrow.is-key');
    out.plain = pick('.page[data-page="recent"] .rrow:not(.is-main):not(.is-key)');
    var noneMark = document.querySelector('.page[data-page="recent"] .rrow .mark.none');
    if (noneMark) {
      var rowEl = noneMark.closest('.rrow');
      var labelEl = rowEl.querySelector('.mlabel');
      var mr2 = getComputedStyle(noneMark);
      out.none = { bg: getComputedStyle(rowEl).backgroundColor, label: labelEl ? labelEl.textContent.trim() : '',
        labelBg: labelEl ? getComputedStyle(labelEl).backgroundColor : '', labelFg: labelEl ? getComputedStyle(labelEl).color : '',
        markCls: noneMark.className, markClickable: !!(noneMark.dataset && noneMark.dataset.act === 'row-mark'),
        markColor: mr2.color, markBg: mr2.backgroundColor };
    }
    out.detailMain = pick('.page-detail .erow.is-main');
    out.detailKey = pick('.page-detail .erow.is-key');
    return out;
  },
  softwareKindAudit: function(){
    var nodes = document.querySelectorAll('.page[data-page="recent"] .rrow .kicon, .page-detail .erow .kicon, .insp-eyebrow .kicon');
    var imgs = Array.prototype.map.call(nodes, function(n){
      var img = n.querySelector('img');
      var r = img ? img.getBoundingClientRect() : null;
      return { kind: img ? img.dataset.kind : '', src: img ? img.getAttribute('src') : '',
        native: !!(img && /^data:image\/png;base64,/.test(img.getAttribute('src') || '')),
        svg: !!(img && /\.svg($|\?)/.test(img.getAttribute('src') || '')),
        loaded: !!(img && img.complete && img.naturalWidth > 0),
        box: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
        title: n.title, aria: n.getAttribute('aria-label'),
        wrapBg: getComputedStyle(n).backgroundColor, wrapBorder: getComputedStyle(n).borderTopColor };
    });
    return { count: imgs.length, textBadges: document.querySelectorAll('.page[data-page="recent"] .rrow .kind, .page-detail .erow .kind').length, imgs: imgs };
  },
  detailEngLayout: function(){
    var head = document.querySelector('.page-detail .thead-eng');
    var row = document.querySelector('.page-detail .erow');
    var tracks = [];
    if (row) {
      tracks = getComputedStyle(row).gridTemplateColumns.split(/\s+/).filter(Boolean).map(function(v){ return Math.round(parseFloat(v)); });
    }
    var name = row ? row.querySelector('.rname') : null;
    var nameCell = name ? (name.closest('.rname-wrap') || name.parentElement) : null;
    var nr = nameCell ? nameCell.getBoundingClientRect() : null;
    return {
      headerCount: head ? head.children.length : 0,
      headerText: head ? head.textContent.replace(/\s+/g, ' ').trim() : '',
      hasDirHeader: head ? /所在目录/.test(head.textContent) : false,
      rowCount: row ? row.children.length : 0,
      dirCells: document.querySelectorAll('.page-detail .erow .cell-ell.muted').length,
      tracks: tracks,
      nameWidth: nr ? Math.round(nr.width) : 0,
      modCount: document.querySelectorAll('.page-detail .erow .mod').length,
      sizeCount: document.querySelectorAll('.page-detail .erow .size').length
    };
  },
  settingsBackButtonExists: function(){ return !!document.querySelector('#settings-shell .set-back, #settings-shell [data-act="settings-back"]'); },
  settingsMenuOrder: function(){ return Array.prototype.map.call(document.querySelectorAll('#settings-shell .set-nav .setnav-i'), function(n){ return n.dataset.set; }); },
  settingsAboutInNav: function(){ return !!document.querySelector('#settings-shell .set-nav .setnav-i[data-set="about"]'); },
  newProjectModalOpen: function(){ return newProjectModalOpen(); },
  newProjectValues: function(){ return { id: npVal('np-id'), name: npVal('np-name'), client: npVal('np-client') }; },
  newProjectPreview: function(){
    var r = S.newProj && S.newProj.preview;
    if (!r) return null;
    return { id: r.id, folderName: r.folderName, path: r.path, canCreate: !!r.canCreate,
      errors: r.errors || {}, error: r.error || '', root: r.root, rootExists: !!r.rootExists,
      topDirs: r.topDirs || [], leafCount: r.leafCount || 0, suggestedId: r.suggestedId || '',
      date: r.date || '', template: r.template || '' };
  },
  newProjectDom: function(){
    return { open: newProjectModalOpen(), root: npEl('np-root') ? npEl('np-root').textContent.trim() : '',
      folder: npEl('np-folder') ? npEl('np-folder').textContent.trim() : '',
      path: npEl('np-path') ? npEl('np-path').textContent.trim() : '',
      dirs: Array.prototype.map.call(document.querySelectorAll('#np-dirs .np-dir'), function(n){ return n.textContent.trim(); }),
      createDisabled: !!(npEl('np-create') && npEl('np-create').disabled),
      hints: { id: npEl('np-hint-id') ? npEl('np-hint-id').textContent.trim() : '',
        name: npEl('np-hint-name') ? npEl('np-hint-name').textContent.trim() : '',
        client: npEl('np-hint-client') ? npEl('np-hint-client').textContent.trim() : '' },
      error: npEl('np-error') ? npEl('np-error').textContent.trim() : '',
      errorHidden: !!(npEl('np-error') && npEl('np-error').hidden) };
  },
  async refreshNewProjectPreview(){ await refreshNewProjectPreview(); return true; },
  projectList: function(){ return projects().map(function(p){ return { id:p.id, name:p.name, client:p.client, count:p.count, path:p.path }; }); },
  wallEmptyBadges: function(){ return document.querySelectorAll('.page[data-page="all"] .wrow .pill.blank, .page[data-page="all"] .wcard-badge.blank').length; },
  /* RC24：列表行审计 —— 列数（主/重列已删）、状态列是否提供「设为当前」。 */
  wallRowsAudit: function(){
    return Array.prototype.map.call(document.querySelectorAll('.page[data-page="all"] .wrow'), function(r){
      var cols = getComputedStyle(r).gridTemplateColumns.split(/\s+/).filter(Boolean).map(function(v){ return Math.round(parseFloat(v)); });
      var st = r.querySelector('.w-status');
      return {
        id: r.dataset.proj || '',
        current: r.classList.contains('is-active'),
        columns: cols.length,
        status: st ? st.textContent.replace(/\s+/g, ' ').trim() : '',
        setActive: !!r.querySelector('[data-act="set-active"]'),
        hasMainKeyCol: !!r.querySelector('.w-out')
      };
    });
  },
  wallCardsAudit: function(){
    var page = document.querySelector('.page[data-page="all"]');
    if (!page) return null;
    /* 卡片视图按时间分组，每组一个 .wall-group > .wall-cards 网格；统计全部组的卡片。 */
    var grids = Array.prototype.slice.call(page.querySelectorAll('.wall-cards'));
    var grid = grids[0] || null;
    var scroll = page.querySelector('.scroll');
    var cards = [];
    grids.forEach(function(g){ cards = cards.concat(Array.prototype.slice.call(g.querySelectorAll('.wcard'))); });
    var tracks = [];
    if (grid) tracks = getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).map(function(v){ return Math.round(parseFloat(v)); });
    var cardInfo = function(card){
      if (!card) return null;
      var rect = card.getBoundingClientRect();
      var cover = card.querySelector('.wcard-cover');
      var name = card.querySelector('.wcard-name');
      var meta = card.querySelector('.wcard-meta');
      var foot = card.querySelector('.wcard-foot');
      var badges = Array.prototype.map.call(card.querySelectorAll('.wcard-badge'), function(b){ return b.textContent.trim(); });
      var structure = foot ? foot.querySelector('.st-ok, .st-miss') : null;
      var cs = getComputedStyle(card);
      var motif = card.querySelector('.wcard-motif');
      var sec = card.closest('.wall-group');
      return {
        id: card.dataset.proj || '',
        group: sec ? (sec.getAttribute('data-group') || '') : '',
        groupTitle: sec && sec.querySelector('.gh-t') ? sec.querySelector('.gh-t').textContent.trim() : '',
        current: card.classList.contains('is-current'),
        tone: (String(card.className).match(/tone-([a-z]+)/) || [])[1] || '',
        width: Math.round(rect.width), height: Math.round(rect.height),
        top: Math.round(rect.top), left: Math.round(rect.left),
        coverHeight: cover ? Math.round(cover.getBoundingClientRect().height) : 0,
        coverBg: cover ? getComputedStyle(cover).backgroundColor : '',
        motif: !!motif, motifOpacity: motif ? getComputedStyle(motif).opacity : '',
        name: name ? name.textContent : '',
        nameClipped: !!(name && name.scrollWidth > name.clientWidth + 1),
        nameColor: name ? getComputedStyle(name).color : '',
        nameSize: name ? getComputedStyle(name).fontSize : '',
        number: (card.querySelector('.wcard-no') || {}).textContent || '',
        setActive: !!card.querySelector('[data-act="set-active"]'),
        coverMode: card.querySelector('.wcard-cover-name') ? 'name' : 'number',
        coverText: (function(){ var b = card.querySelector('.wcard-num, .wcard-cover-name'); return b ? b.textContent : ''; })(),
        coverSize: (function(){ var b = card.querySelector('.wcard-cover-name'); return b ? getComputedStyle(b).fontSize : ''; })(),
        coverTitle: (function(){ var b = card.querySelector('.wcard-cover-name'); return b ? (b.getAttribute('title') || '') : ''; })(),
        meta: meta ? meta.textContent.replace(/\s+/g, ' ').trim() : '',
        metaColor: meta ? getComputedStyle(meta).color : '',
        time: (card.querySelector('.wcard-time') || {}).textContent || '',
        badges: badges,
        foot: foot ? foot.textContent.replace(/\s+/g, ' ').trim() : '',
        structure: structure ? structure.textContent.trim() : '',
        bg: cs.backgroundColor, border: cs.borderTopColor, shadow: cs.boxShadow
      };
    };
    var infos = cards.map(cardInfo);
    var groups = Array.prototype.map.call(page.querySelectorAll('.wall-group'), function(sec){
      var head = sec.querySelector('.gh');
      var collapse = sec.querySelector('.grp-collapse');
      return {
        key: sec.getAttribute('data-group') || '',
        title: head && head.querySelector('.gh-t') ? head.querySelector('.gh-t').textContent.trim() : '',
        count: head && head.querySelector('.gh-count') ? head.querySelector('.gh-count').textContent.trim() : '',
        cards: sec.querySelectorAll('.wcard').length,
        collapsed: sec.classList.contains('is-collapsed'),
        ariaExpanded: head ? (head.getAttribute('aria-expanded') || '') : '',
        collapseHeight: collapse ? Math.round(collapse.getBoundingClientRect().height) : 0
      };
    });
    return {
      count: cards.length,
      columns: tracks.length,
      tracks: tracks,
      cards: infos,
      groups: groups,
      groupTitles: groups.map(function(g){ return g.title; }),
      current: infos.filter(function(c){ return c.current; })[0] || null,
      missing: infos.filter(function(c){ return /缺 \d+ 个目录/.test(c.badges.join(' ')); })[0] || null,
      blank: infos.filter(function(c){ return c.badges.indexOf('空项目') >= 0; })[0] || null,
      groupHeads: groups.length,
      headCount: page.querySelectorAll('.gh, .wgroup-head').length,
      overflowX: scroll ? scroll.scrollWidth > scroll.clientWidth + 2 : null,
      scroll: scroll ? { clientWidth: scroll.clientWidth, scrollWidth: scroll.scrollWidth } : null,
      shadows: infos.filter(function(c){ return c.shadow && c.shadow !== 'none'; }).length
    };
  },
  pluginBlocks: function(){
    return Array.prototype.map.call(document.querySelectorAll('[data-plugin-group]'), function(n){
      var r = n.getBoundingClientRect();
      var cs = getComputedStyle(n);
      return {
        app: n.dataset.pluginGroup,
        l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
        bg: cs.backgroundColor, borderW: cs.borderTopWidth, borderStyle: cs.borderTopStyle,
        radius: parseFloat(cs.borderTopLeftRadius),
        inCard: !!(n.parentElement && n.parentElement.closest('.card'))
      };
    });
  },
  settingsHitRow: function(){ var el = document.querySelector('#settings-shell ' + SETTINGS_HIT_SEL); return el ? el.dataset.uiRow : ''; },
  settingsHitRows: function(){
    return Array.prototype.map.call(document.querySelectorAll('#settings-shell ' + SETTINGS_HIT_SEL), function(el){ return el.dataset.uiRow || ''; });
  },
  settingsHitTimerPending: function(){ return !!settingsHitTimer; },
  settingsHitInView: function(){
    var el = document.querySelector('#settings-shell ' + SETTINGS_HIT_SEL);
    var m = document.querySelector('#settings-shell .set-main');
    if (!el || !m) return false;
    var er = el.getBoundingClientRect(), mr = m.getBoundingClientRect();
    return er.top >= mr.top - 1 && er.bottom <= mr.bottom + 1;
  },
  settingsPanelMarkCount: function(){ return document.querySelectorAll('#settings-shell .set-row mark, #settings-shell .set-row-inline mark').length; },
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
  toast: function(msg, isErr){ toast(msg, isErr); return true; },
  setUpdateState: function(u){
    if (!u) {
      S.update = null;
      renderUpdateBadge();
      if (S.page === 'settings' && S.setting === 'about') render();
      return null;
    }
    applyUpdateState(u);
    return S.update;
  },
  async checkUpdate(){ var r = await window.api.checkForUpdates(); if (r && r.state) applyUpdateState(r.state); return r; },
  async downloadUpdate(){ return window.api.downloadUpdate(); },
  async setUpdateSource(payload){ var r = await window.api.setUpdateSource(payload || {}); if (r && r.state) applyUpdateState(r.state); return r; },
  updateSourceConfigured: function(){ return updateSourceConfigured(); },
  updateSourceUi: function(){ return updateSourceUiState(); },
  async reloadState(){ await loadState({ keepOnboarding:true, force:true }); return true; },
  notesSignature: function(){ return currentNotesSignature(); },
  watchedNotes: function(){ return S._notesWatchKey || ''; },
  notesWatchInfo: function(){ return { key: S._notesWatchKey || '', actual: (S._notesWatchActual || []).slice(), synced: !!S._notesWatchSynced }; },
  noteEditor: function(){
    var el = document.getElementById('note-edit');
    if (!el) return null;
    var stEl = document.getElementById('note-status');
    return { key: el.dataset.key || '', value: el.value, saved: el.dataset.saved != null ? el.dataset.saved : '', status: stEl ? stEl.textContent : '' };
  },
  outputNoteEditor: function(){
    var el = document.getElementById('output-note-edit');
    if (!el) return null;
    var stEl = document.getElementById('output-note-status');
    return { path: el.dataset.path || '', value: el.value, saved: el.dataset.saved != null ? el.dataset.saved : '', status: stEl ? stEl.textContent : '' };
  },
  async syncNotes(){ await applyExternalNotesRefresh(true); return currentNotesSignature(); },
  async refreshPlugins(){ await refreshPluginStatus(true); return true; },
  async deployPlugins(ids){ await deployPluginTargets(ids); return S.pluginResults; },
  async apply(spec){
    if (!spec) return;
    S.linkPicker = null;
    if (spec.page) {
      if (spec.page === 'settings' && S.page !== 'settings') S.returnPage = S.page;
      S.page = spec.page;
    }
    if ('wallMode' in spec) S.wallMode = spec.wallMode === 'list' ? 'list' : 'cards';
    if ('recentView' in spec) S.recentView = spec.recentView === 'outputs' ? 'outputs' : 'changes';
    if ('recentOutType' in spec) S.recentOutType = spec.recentOutType || 'all';
    if ('recentOutQuery' in spec) S.query.out = spec.recentOutQuery || '';
    if ('navLayout' in spec) S.ui.navLayout = spec.navLayout === 'side' ? 'side' : 'top';
    if ('wallGroup' in spec) {
      S.wallGroup = spec.wallGroup === 'month' ? 'month' : 'time';
      S.ui.timeGroup = spec.wallGroup === 'month' ? 'month' : (spec.wallGroup === 'week' ? 'week' : 'day');
    }
    if ('appearance' in spec && spec.appearance) {
      if (spec.appearance.fontScale) S.ui.fontSize = spec.appearance.fontScale;
      if (spec.appearance.density) S.ui.density = spec.appearance.density;
      S.appearance = { fontScale: S.ui.fontSize, density: S.ui.density };
    }
    if ('ui' in spec && spec.ui) {
      Object.keys(UI_DEFAULTS).forEach(function(k){
        if (Object.prototype.hasOwnProperty.call(spec.ui, k)) S.ui[k] = spec.ui[k];
      });
      S.appearance = { fontScale: S.ui.fontSize, density: S.ui.density };
    }
    if ('settingsSection' in spec) {
      if (S.setting !== spec.settingsSection) resetUpdateSourceTransient();
      S.setting = spec.settingsSection;
    }
    if ('setQ' in spec) S.setQ = spec.setQ || '';
    if ('select' in spec) S.selected = spec.select;
    if ('onboardingStep' in spec) { S.obOpen = true; S.obStep = spec.onboardingStep; }
    if (spec.onboarding === false) S.obOpen = false;
    if ('detailPath' in spec) {
      S.page = 'detail';
      var p = projectByPath(spec.detailPath);
      S.detailId = p ? p.id : null;
      S.detailPath = spec.detailPath;
      var r = await window.api.getProjectDetail(spec.detailPath);
      if (r && r.ok) S.detail = adoptProjectDetail(r.detail);
      else S.detail = null;
      S.outSel = null;
      S.detailMark = 'all';
    }
    if (spec.clearDetail) { S.page = 'detail'; S.detail = null; S.detailId = null; S.detailPath = null; S.detailSel = null; S.outSel = null; S.detailMark = 'all'; }
    if ('detailView' in spec) { S.detailView = spec.detailView; }
    if ('detailKind' in spec) S.detailKind = spec.detailKind;
    if ('detailMark' in spec) {
      var dmv = spec.detailMark;
      S.detailMark = (dmv === 'main' || dmv === 'key' || dmv === 'test') ? dmv : 'all';
    }
    if ('detailQuery' in spec) S.query.detail = spec.detailQuery || '';
    if ('detailOutCat' in spec) S.outCat = spec.detailOutCat;
    if ('inspWidth' in spec) S.inspW = spec.inspWidth;
    if ('detailSelected' in spec) { S.detailSel = spec.detailSelected; if (spec.detailSelected) S.outSel = null; }
    if ('outputSelected' in spec) { S.outSel = spec.outputSelected; if (spec.outputSelected) S.detailSel = null; }
    if ('query' in spec) {
      var qScope = spec.page === 'detail' ? 'detail' : spec.page === 'all' ? 'all' : 'recent';
      S.query[qScope] = spec.query;
    }
    if ('recentMark' in spec) S.recentMark = (spec.recentMark === 'main' || spec.recentMark === 'key' || spec.recentMark === 'test' || spec.recentMark === 'all') ? spec.recentMark : 'all';
    if ('kind' in spec) S.kind = spec.kind || 'all';
    if ('onlyActive' in spec) S.onlyActive = !!spec.onlyActive;
    if (spec.page === 'settings' || 'settingsSection' in spec || 'setQ' in spec) S.settingsForceTop = true;
    render();
    // 测试钩子：窗口被遮挡时 rAF 可能不触发，用超时兜底避免回归脚本永久等待
    await new Promise(function(res){ var done=false; function fin(){ if(done) return; done=true; res(); } try { requestAnimationFrame(function(){ requestAnimationFrame(fin); }); } catch(e){} setTimeout(fin, 80); });
  }
};

/* 跟随系统主题：系统切换时立即重绘 */
if (systemThemeMq) {
  var onSystemTheme = function(){ if (S.ui && S.ui.theme === 'system') renderPreservingDrafts(); };
  if (typeof systemThemeMq.addEventListener === 'function') systemThemeMq.addEventListener('change', onSystemTheme);
  else if (typeof systemThemeMq.addListener === 'function') systemThemeMq.addListener(onSystemTheme);
}

/* =====================================================================
   悬浮球速记面板导航 / 激活项目变更（主进程 quicknote 面板 → 主窗口）
   ===================================================================== */
async function handleQuicknoteNavigate(payload){
  var p = payload || {};
  if (!S.state) {
    try { await loadState({ keepOnboarding: true }); } catch (e) {}
  }
  if (p.view === 'all') {
    S.obOpen = false;
    S.renaming = null;
    S.page = 'all';
    render();
    return;
  }
  if (p.view === 'home') {
    var active = activeProject();
    if (active) { await openProject(active.id); return; }
    S.obOpen = false;
    S.renaming = null;
    S.page = 'detail';
    S.detail = null;
    S.detailId = null;
    S.detailPath = null;
    S.detailSel = null;
    S.outSel = null;
    render();
    return;
  }
  if (p.view === 'project') {
    var proj = p.projectPath ? projectByPath(p.projectPath) : null;
    if (!proj && p.projectPath) {
      try {
        var r = await window.api.getState();
        if (r && r.ok && r.state) S.state = r.state;
      } catch (e) {}
      proj = projectByPath(p.projectPath);
    }
    if (!proj) {
      S.obOpen = false;
      S.page = 'all';
      render();
      return;
    }
    S.obOpen = false;
    await openProject(proj.id);
    if (S.page !== 'detail' || String(S.detailPath || '').toLowerCase() !== String(proj.path || '').toLowerCase()) return;
    var rel = String(p.relPath || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
    var hit = null;
    if (S.detail && Array.isArray(S.detail.eng) && rel) {
      for (var i = 0; i < S.detail.eng.length; i++) {
        var er = S.detail.eng[i];
        var rr = String(er.relPath || er.name || '').replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
        if (rr === rel) { hit = er; break; }
      }
      if (!hit) {
        var base = rel.split('\\').pop();
        for (var j = 0; j < S.detail.eng.length; j++) {
          if (String(S.detail.eng[j].name || '').toLowerCase() === base) { hit = S.detail.eng[j]; break; }
        }
      }
    }
    S.detailView = 'eng';
    S.detailKind = 'all';
    S.detailMark = 'all';
    S.outCat = 'all';
    S.query.detail = '';
    S.outSel = null;
    S.detailSel = hit ? hit.key : null;
    if (hit) S.scrollSel = true;
    render();
  }
}

function applyActiveChangedFromQuicknote(payload){
  if (!payload || !payload.projectPath || !S.state) return;
  var p = projectByPath(payload.projectPath);
  if (!p) return;
  S.state.activeId = p.id;
  S.state.activeProject = p;
  S.state.config = Object.assign({}, S.state.config || {}, {
    lastProjectPath: p.path,
    noActiveProject: false
  });
  if (!S.obOpen && S.page !== 'settings') renderPreservingDrafts();
}

/* =====================================================================
   外部备注变化监听：文件被其他软件（插件 / 编辑器）修改，或切回窗口时自动重读
   ===================================================================== */
if (window.api && typeof window.api.onNotesChanged === 'function') {
  try {
    window.api.onNotesChanged(function(payload){
      if (!S.state) return;
      scheduleExternalNotesRefresh(payload && payload.projectPath ? String(payload.projectPath) : '');
    });
  } catch (e) {}
}
var coreRefreshTimer = null;
if (window.api && typeof window.api.onCoreChanged === 'function') {
  window.api.onCoreChanged(function(batch){
    if (!S.state || !Array.isArray(batch)) return;
    var hit = false;
    batch.forEach(function(ev){
      if (ev.origin !== 'external' || (ev.type !== 'files' && ev.type !== 'projects')) return;
      hit = true;
      addExternalRefreshPath(ev.projectPath);
    });
    if (!hit || coreRefreshTimer) return;
    coreRefreshTimer = setTimeout(function(){
      coreRefreshTimer = null;
      if (externalRefreshTimer) return; // 已有备注刷新在排队，会一并处理
      applyExternalNotesRefresh(true, takeExternalRefreshPaths());
    }, 150);
  });
}
if (window.api && typeof window.api.onDetailStructure === 'function') {
  try {
    window.api.onDetailStructure(function(payload){ onDetailStructureUpdate(payload); });
  } catch (e) {}
}
if (window.api && typeof window.api.onQuicknoteNavigate === 'function') {
  try {
    window.api.onQuicknoteNavigate(function(payload){
      handleQuicknoteNavigate(payload).catch(function(){});
    });
  } catch (e) {}
}
if (window.api && typeof window.api.onActiveChanged === 'function') {
  try {
    window.api.onActiveChanged(function(payload){ applyActiveChangedFromQuicknote(payload); });
  } catch (e) {}
}
if (window.api && typeof window.api.onRecentOutputsUpdated === 'function') {
  try {
    window.api.onRecentOutputsUpdated(function(payload){
      if (!payload || !payload.ok || !S.state) return;
      var curRoot = String(S.state.root || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
      var pushRoot = String(payload.root || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
      if (curRoot && pushRoot && curRoot !== pushRoot) return;
      applyRecentOutputsPayload(payload, true);
    });
  } catch (e) {}
}
window.addEventListener('focus', function(){
  if (S.state) {
    scheduleExternalNotesRefresh();
    refreshFocusProjectFromMain().catch(function(){});
    syncRecentOutputsWatch();
    if (S.page === 'recent' && S.recentView === 'outputs') loadRecentOutputs(false);
  }
});
document.addEventListener('visibilitychange', function(){
  syncRecentOutputsWatch();
  if (!document.hidden && S.state) {
    scheduleExternalNotesRefresh();
    refreshFocusProjectFromMain().catch(function(){});
    if (S.page === 'recent' && S.recentView === 'outputs') loadRecentOutputs(false);
  }
});

/* =====================================================================
   启动
   ===================================================================== */
loadStoredDrafts().then(function(){ return loadState(); });
pullPluginAutoSyncResult();
