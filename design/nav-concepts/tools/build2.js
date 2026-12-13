'use strict';

/* RC21 前置第二轮导航概念静态稿生成器
 * 输出两个自包含 HTML（CSS 全部内联，字体引用仓库内 app/renderer/fonts.css）：
 *   design/nav-concepts/a2-workbench-top.html — 标题栏下 68px 三格工作台导航带 + 齿轮格
 *   design/nav-concepts/c-project-rail.html   — 248px 左侧项目栏（导航 + 8 个项目快速切换）
 * 页面内容静态复刻 RC20（最近改动 / 项目详情），数据取示例项目 P2026-018。
 * 运行：node design/nav-concepts/tools/build2.js
 */

const fs = require('fs');
const path = require('path');
const OUT_DIR = path.resolve(__dirname, '..');

const IC = {
  clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.8 1.6"/>',
  star: '<path d="M10 3.5l2 4.1 4.5.6-3.3 3.2.8 4.5-4-2.1-4 2.1.8-4.5L3.5 8.2 8 7.6z"/>',
  info: '<circle cx="10" cy="10" r="7"/><path d="M10 9v4M10 6.6v.1"/>',
  folderOpen: '<path d="M3 15V6.5A1.5 1.5 0 014.5 5h3l1.5 2h5A1.5 1.5 0 0115.5 8.5V10"/><path d="M3 15l2-5h13l-2 5z"/>',
  file: '<path d="M6 3h5l3 3v11H6z"/><path d="M11 3v3h3"/>',
  refresh: '<path d="M16 10a6 6 0 11-1.8-4.3M16 3.6V7h-3.4"/>',
  search: '<circle cx="9" cy="9" r="5.5"/><path d="M13 13l4 4"/>',
  chevronRight: '<path d="M8 5l5 5-5 5"/>',
  download: '<path d="M10 3v9M6 8.5l4 4 4-4M4 16h12"/>',
  gear: '<circle cx="10" cy="10" r="2.6"/><path d="M10 3.2v1.9M10 14.9v1.9M16.8 10h-1.9M5.1 10H3.2M14.8 5.2l-1.3 1.3M6.5 13.5l-1.3 1.3M14.8 14.8l-1.3-1.3M6.5 6.5L5.2 5.2"/>',
  grid: '<rect x="3" y="3.5" width="6" height="6" rx="1.2"/><rect x="11" y="3.5" width="6" height="6" rx="1.2"/><rect x="3" y="10.5" width="6" height="6" rx="1.2"/><rect x="11" y="10.5" width="6" height="6" rx="1.2"/>',
  panels: '<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M3 8h14M8 8v8"/>',
  alert: '<path d="M10 3.2l7 13H3z"/><path d="M10 8.2v3.6M10 14.5v.1"/>'
};

const MARK_SVG = {
  main: '<path d="M10 2.4l2.35 4.76 5.25.76-3.8 3.7.9 5.23L10 14.38l-4.7 2.47.9-5.23-3.8-3.7 5.25-.76z" fill="currentColor" stroke="none"/>',
  key: '<path d="M5.3 2.6v14.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"/><path d="M6.1 3.1h8.6l-1.9 3.35 1.9 3.35H6.1z" fill="currentColor" stroke="none"/>',
  test: '<path d="M8.1 3h3.8M8.5 3v4.2l-3.9 7.1A1.9 1.9 0 006.3 17.2h7.4a1.9 1.9 0 001.7-2.9L11.5 7.2V3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.4 11.6h7.2l1.5 2.6H4.9z" fill="currentColor" stroke="none"/>',
  none: '<circle cx="10" cy="10" r="2.7" fill="none" stroke="currentColor" stroke-width="1.4"/>'
};

function ic(name, size) {
  const s = size || 15;
  return '<svg class="ic" style="width:' + s + 'px;height:' + s + 'px" viewBox="0 0 20 20" aria-hidden="true">' + (IC[name] || '') + '</svg>';
}

function markHtml(m) {
  const k = (m === 'main' || m === 'key' || m === 'test') ? m : 'none';
  const label = k === 'none' ? '未标记' : (k === 'main' ? '主工程' : k === 'key' ? '重点' : '测试');
  return '<span class="mark ' + k + '" title="' + label + '" aria-label="' + label + '">' +
    '<svg viewBox="0 0 20 20" aria-hidden="true">' + MARK_SVG[k] + '</svg></span>';
}

function avatar(name) {
  const ch = String(name || '?').trim().charAt(0).toUpperCase();
  return '<span class="avatar">' + ch + '</span>';
}

function kindTag(k) {
  return k ? '<span class="kind ' + k + '">' + k + '</span>' : '';
}

function rowClass(mark, extra) {
  let cls = 'rrow';
  if (mark === 'main') cls += ' is-main';
  if (mark === 'key') cls += ' is-key';
  if (extra) cls += ' ' + extra;
  return cls;
}

/* ── 最近改动静态数据（今天 5 条，与导航摘要一致） ── */
const RECENT_GROUPS = [
  {
    title: '今天', count: 5,
    items: [
      { mark: 'none', name: 'P2026-018_春季战役_剪辑_V04.prproj', note: '剪辑工程，注意代理文件路径', proj: '品牌片头_春季战役', cur: true, kind: 'PR', time: '刚刚' },
      { mark: 'key', name: 'P2026-018_标题动画_V02.aep', note: '标题层待客户确认', proj: '品牌片头_春季战役', cur: true, kind: 'AE', time: '刚刚' },
      { mark: 'main', name: 'P2026-018_产品镜头_主工程_V05.c4d', note: '多通道输出', proj: '品牌片头_春季战役', cur: true, kind: 'C4D', time: '12 分钟前' },
      { mark: 'none', name: '云图科技_CG_灯光镜头_V01_小周.blend', note: 'Blender 补充镜头', proj: '产品形象片', kind: 'BL', time: '1 小时前' },
      { mark: 'test', name: '产品合成_20261212_01.aep', note: '早期版本，可随时删除', proj: '产品形象片', kind: 'AE', time: '2 小时前' }
    ]
  },
  {
    title: '昨天', count: 4,
    items: [
      { mark: 'main', name: '华为企业_CG_产品特写_V02_阿林.c4d', note: '主场景，灯光与材质已定稿', proj: '企业宣传片', kind: 'C4D', time: '昨天 16:48', hover: true },
      { mark: 'key', name: '星河汽车_AE_主合成_V04_凯文.aep', note: '主合成，渲染前核对输出用途', proj: '品牌TVC', kind: 'AE', time: '昨天 15:20' },
      { mark: 'none', name: '星河汽车_CG_车漆灯光_V02_凯文.c4d', note: '车漆材质第二版', proj: '品牌TVC', kind: 'C4D', time: '昨天 11:02' },
      { mark: 'none', name: '新岚科技_产品剪辑_V02_20261122_小周.prproj', note: '客户确认版', proj: '产品宣传片', kind: 'PR', time: '昨天 09:35' }
    ]
  },
  {
    title: '本周', count: 3,
    items: [
      { mark: 'none', name: '城市文旅_发布会_主视觉_V01.aep', note: '主视觉合成，画幅 16:9', proj: '发布会', kind: 'AE', time: '周三' },
      { mark: 'none', name: '咖啡品牌_短视频_剪辑_V02.prproj', note: '竖版 1080x1920', proj: '短视频', kind: 'PR', time: '周二' },
      { mark: 'none', name: '云图科技_AE_产品合成_V04_小周.aep', note: '合成工程，含客户修改意见', proj: '产品形象片', kind: 'AE', time: '周一' }
    ]
  }
];

function recentRow(r) {
  const isCur = !!r.cur;
  return '<div class="' + rowClass(r.mark, r.hover ? 'is-hover' : '') + '" aria-selected="false">' +
    markHtml(r.mark) +
    '<div style="min-width:0">' +
      '<div class="rname" title="' + r.name + '">' + r.name + '</div>' +
      '<div class="rnote' + (r.note ? '' : ' is-empty') + '">' + (r.note || '无备注') + '</div>' +
    '</div>' +
    '<span class="rproj" title="进入项目详情">' + avatar(r.proj) + '<span>' + r.proj + '</span>' +
      (isCur ? '<span class="cur-badge" title="当前激活项目">当前</span>' : '') + ic('chevronRight', 12) + '</span>' +
    kindTag(r.kind) +
    '<span class="rtime">' + r.time + '</span>' +
  '</div>';
}

function recentGroup(g) {
  return '<section class="grp">' +
    '<div class="gh gh-fold" role="button" tabindex="0" aria-expanded="true" title="折叠该组">' +
      '<span class="gh-t">' + g.title + '</span><span class="ln"></span>' +
      '<span class="gh-count">' + g.count + ' 条</span><span class="gh-arrow" aria-hidden="true">▾</span>' +
    '</div>' +
    '<div class="grp-collapse"><div class="grp-collapse-inner"><div class="grp-body">' +
      g.items.map(recentRow).join('') +
    '</div></div></div></section>';
}

function recentHead() {
  return '<div class="pagehead">' +
    '<div class="ph-txt"><div class="ph-title-row"><h1 class="ph-title">最近改动</h1>' +
      '<span class="ph-cur" title="进入当前项目详情">当前项目 <b>P2026-018</b><span>品牌片头_春季战役</span>' + ic('chevronRight', 12) + '</span>' +
    '</div></div>' +
    '<div class="ph-acts">' +
      '<button class="btn ghost sm" type="button">' + ic('refresh', 14) + '重新扫描</button>' +
      '<div class="grpctl">' +
        '<span class="grpctl-label">分组</span>' +
        '<div class="seg seg-sm" role="group" aria-label="时间分组方式">' +
          '<button type="button" aria-pressed="true">相对</button>' +
          '<button type="button" aria-pressed="false">按周</button>' +
          '<button type="button" aria-pressed="false">按月</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function recentToolbar() {
  return '<div class="toolbar">' +
    '<label class="search">' + ic('search', 14) +
      '<input value="" placeholder="搜索工程名、路径或备注" aria-label="搜索工程名、路径或备注">' +
    '</label>' +
    '<div class="seg" role="group" aria-label="按软件筛选">' +
      '<button type="button" aria-pressed="true">全部</button>' +
      '<button type="button" aria-pressed="false">AE</button>' +
      '<button type="button" aria-pressed="false">C4D</button>' +
      '<button type="button" aria-pressed="false">BL</button>' +
      '<button type="button" aria-pressed="false">PR</button>' +
    '</div>' +
    '<button class="toggle" type="button">' +
      '<span class="sw" role="switch" aria-checked="false" aria-label="只看当前项目"></span>只看当前项目</button>' +
    '<span class="sp"></span>' +
  '</div>';
}

function recentStream() {
  return '<div class="scroll">' +
    '<div class="thead thead-er thead-flat">' +
      '<div>标记</div><div>工程</div><div>项目</div><div>类型</div><div>修改时间</div>' +
    '</div>' +
    RECENT_GROUPS.map(recentGroup).join('') +
    '<div class="stream-end">' + ic('info', 13) + ' 单击选中 · 双击打开 · ↑↓ 切换 · 回车打开 · Esc 收起</div>' +
  '</div>';
}

/* C 版 / RC20：保留页头大标题。 */
function recentPage() {
  return '<div class="page pageview" data-view="recent" data-page="recent">' +
    '<div class="content">' + recentHead() + recentToolbar() + recentStream() + '</div>' +
  '</div>';
}

/* A2：导航带已承担页名，内容区不再重复大标题；页上下文与全部工具合并为一层工具条。 */
function recentToolbarA2() {
  return '<div class="toolbar toolbar-a2">' +
    '<span class="ph-cur wb-cur" title="进入当前项目详情"><span class="wb-prefix">当前项目 </span><b>P2026-018</b><span>品牌片头_春季战役</span>' + ic('chevronRight', 12) + '</span>' +
    '<label class="search wb-search">' + ic('search', 14) +
      '<input value="" placeholder="搜索工程名、路径或备注" aria-label="搜索工程名、路径或备注">' +
    '</label>' +
    '<div class="seg" role="group" aria-label="按软件筛选">' +
      '<button type="button" aria-pressed="true">全部</button>' +
      '<button type="button" aria-pressed="false">AE</button>' +
      '<button type="button" aria-pressed="false">C4D</button>' +
      '<button type="button" aria-pressed="false">BL</button>' +
      '<button type="button" aria-pressed="false">PR</button>' +
    '</div>' +
    '<button class="toggle" type="button">' +
      '<span class="sw" role="switch" aria-checked="false" aria-label="只看当前项目"></span>只看当前项目</button>' +
    '<div class="toolbar-acts">' +
      '<button class="btn ghost sm" type="button">' + ic('refresh', 14) + '重新扫描</button>' +
      '<div class="grpctl">' +
        '<span class="grpctl-label">分组</span>' +
        '<div class="seg seg-sm" role="group" aria-label="时间分组方式">' +
          '<button type="button" aria-pressed="true">相对</button>' +
          '<button type="button" aria-pressed="false">按周</button>' +
          '<button type="button" aria-pressed="false">按月</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function recentPageA2() {
  return '<div class="page pageview" data-view="recent" data-page="recent">' +
    '<div class="content">' + recentToolbarA2() + recentStream() + '</div>' +
  '</div>';
}

/* ── 项目详情静态数据（P2026-018 品牌片头_春季战役） ── */
const DETAIL_ROWS = [
  { mark: 'none', name: 'P2026-018_春季战役_剪辑_V04.prproj', note: '剪辑工程，注意代理文件路径', kind: 'PR', dir: '02_PRO剪辑工程\\01_主工程文件', time: '刚刚', size: '1.8 MB' },
  { mark: 'key', name: 'P2026-018_标题动画_V02.aep', note: '标题层待客户确认', kind: 'AE', dir: '03_AE合成工程\\01_主工程文件', time: '刚刚', size: '245 KB' },
  { mark: 'main', name: 'P2026-018_产品镜头_主工程_V05.c4d', note: '多通道输出', kind: 'C4D', dir: '04_CG三维工程\\01_三维源工程', time: '12 分钟前', size: '12.6 MB' }
];

function detailRow(r) {
  return '<div class="erow' + (r.mark === 'main' ? ' is-main' : r.mark === 'key' ? ' is-key' : '') + '" aria-selected="false">' +
    markHtml(r.mark) +
    '<div style="min-width:0"><div class="rname" title="' + r.name + '">' + r.name + '</div>' +
      '<div class="rnote' + (r.note ? '' : ' is-empty') + '">' + (r.note || '无备注') + '</div></div>' +
    '<div>' + kindTag(r.kind) + '</div>' +
    '<div class="cell-ell muted" style="font-family:var(--mono);font-size:var(--fs-xs)" title="' + r.dir + '">' + r.dir + '</div>' +
    '<div class="mod">' + r.time + '</div>' +
    '<div class="size">' + r.size + '</div>' +
  '</div>';
}

function detailPage() {
  return '<div class="page page-detail pageview" data-view="detail" data-page="detail">' +
    '<div class="content">' +
      '<header class="phead">' +
        '<div class="phead-main">' +
          '<div class="phead-icon" aria-hidden="true">品</div>' +
          '<div class="phead-txt">' +
            '<div class="phead-name" title="品牌片头_春季战役">品牌片头_春季战役</div>' +
            '<div class="phead-id"><span class="mono">P2026-018</span> · 品牌片头</div>' +
          '</div>' +
          '<div class="phead-right"><div class="phead-tools">' +
            '<label class="phead-switch"><span>切换项目</span>' +
              '<select class="input" aria-label="切换项目">' +
                '<option>P2026-014 · 星河汽车_品牌TVC</option>' +
                '<option>P2026-017 · 电商大促_主视觉KV</option>' +
                '<option selected>P2026-018 · 品牌片头_春季战役</option>' +
              '</select>' +
            '</label>' +
            '<button class="btn icon" type="button" title="打开项目目录" aria-label="打开项目目录">' + ic('folderOpen', 15) + '</button>' +
          '</div></div>' +
        '</div>' +
        '<div class="phead-chips">' +
          '<span class="phead-chip"><b>3</b>工程</span>' +
          '<span class="phead-chip"><b>0</b>产出</span>' +
          '<span class="phead-chip"><b>4/8</b>标准目录</span>' +
          '<span class="phead-chip"><b>1</b>主工程</span>' +
          '<span class="phead-chip"><b>1</b>重点</span>' +
          '<span class="phead-chip"><b>0</b>测试</span>' +
          '<span class="phead-chip">最后改动 <b>刚刚</b></span>' +
          '<span class="phead-chip mono">占用 <b>14.6 MB</b></span>' +
        '</div>' +
      '</header>' +
      '<div class="secbar"><div class="seg" role="tablist">' +
        '<button role="tab" aria-selected="true">工程 <span class="n">3</span></button>' +
        '<button role="tab" aria-selected="false">产出 <span class="n">0</span></button>' +
        '<button role="tab" aria-selected="false">结构</button>' +
      '</div></div>' +
      '<div class="filterrow">' +
        '<div class="fchips">' +
          '<button type="button" class="fchip is-on">全部<span class="n">3</span></button>' +
          '<button type="button" class="fchip">AE<span class="n">1</span></button>' +
          '<button type="button" class="fchip">C4D<span class="n">1</span></button>' +
          '<button type="button" class="fchip">BL<span class="n">0</span></button>' +
          '<button type="button" class="fchip">PR<span class="n">1</span></button>' +
        '</div>' +
        '<label class="search">' + ic('search', 14) +
          '<input value="" placeholder="搜索工程名、路径或备注" aria-label="搜索工程名、路径或备注">' +
        '</label>' +
      '</div>' +
      '<div class="pagebody"><div class="dtable-scroll">' +
        '<div class="thead thead-eng thead-flat">' +
          '<div>标记</div><div>工程</div><div>类型</div><div>所在目录</div><div class="r">最近修改</div><div class="r">大小</div>' +
        '</div>' +
        '<section class="dgroup"><div class="gh"><span class="gh-t">今天</span><span class="ln"></span><span class="n">3 个工程</span></div>' +
          '<div class="grp-body">' + DETAIL_ROWS.map(detailRow).join('') + '</div>' +
        '</section>' +
      '</div></div>' +
    '</div>' +
  '</div>';
}

/* ── 项目栏静态数据（8 个项目，3 个缺目录） ── */
const PROJECT_STATUS = { doing: '进行中', review: '待审', done: '已交付' };

const PROJECTS = [
  { id: 'P2026-018', name: '品牌片头_春季战役', status: 'doing', current: true },
  { id: 'P2026-017', name: '星河汽车_品牌TVC', status: 'doing' },
  { id: 'P2026-016', name: '华为_企业宣传片', status: 'review', missing: 2 },
  { id: 'P2026-015', name: '云图科技_产品形象片', status: 'doing' },
  { id: 'P2026-014', name: '电商大促_主视觉KV', status: 'review' },
  { id: 'P2026-013', name: '城市文旅_发布会', status: 'done', missing: 1 },
  { id: 'P2026-012', name: '咖啡品牌_短视频', status: 'done' },
  { id: 'P2026-011', name: '新岚科技_产品宣传片', status: 'review', missing: 3 }
];

function projectRow(p) {
  const status = PROJECT_STATUS[p.status];
  return '<button class="prow' + (p.current ? ' is-current' : '') + '" type="button"' +
      ' title="' + p.id + ' ' + p.name + ' · ' + status + (p.missing ? ' · 缺 ' + p.missing + ' 个标准目录' : '') + '">' +
    '<span class="prow-top">' +
      '<span class="pdot ' + p.status + '" title="' + status + '"></span>' +
      '<span class="prow-id">' + p.id + '</span>' +
      (p.current ? '<span class="prow-badge">当前</span>' : '') +
    '</span>' +
    '<span class="prow-name"><span class="t">' + p.name + '</span>' +
      (p.missing ? '<span class="pwarn" title="缺 ' + p.missing + ' 个标准目录" aria-label="缺 ' + p.missing + ' 个标准目录">' + ic('alert', 12) + '</span>' : '') +
    '</span>' +
  '</button>';
}

function projectRail() {
  return '<aside class="rail" aria-label="项目栏">' +
    '<nav class="tb-nav rail-nav" aria-label="主导航">' +
      '<button class="navi" data-nav="recent" type="button">' + ic('clock', 17) + '<span>最近改动</span></button>' +
      '<button class="navi" data-nav="all" type="button">' + ic('grid', 17) + '<span>全部项目</span></button>' +
      '<button class="navi" data-nav="detail" type="button">' + ic('panels', 17) + '<span>项目详情</span></button>' +
    '</nav>' +
    '<div class="rail-label">项目 <span class="mono">8</span></div>' +
    '<div class="rail-projects">' + PROJECTS.map(projectRow).join('') + '</div>' +
    '<div class="rail-bottom">' +
      '<div class="side-divider"></div>' +
      '<button class="side-settings" type="button" aria-label="设置">' + ic('gear', 17) + '<span>设置</span></button>' +
      '<div class="side-foot"><span class="side-ver">v3.0.0-rc.20</span><span>本地优先 · 只读取项目目录</span></div>' +
    '</div>' +
  '</aside>';
}

/* ── 标题栏 ── */
function winButtons() {
  return '<div class="tb-win">' +
    '<button class="winbtn" title="最小化" type="button"><svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 5h6" stroke="currentColor" stroke-width="1.2"/></svg></button>' +
    '<button class="winbtn" title="最大化" type="button"><svg width="10" height="10" viewBox="0 0 10 10"><rect x="2.2" y="2.2" width="5.6" height="5.6" fill="none" stroke="currentColor" stroke-width="1.1"/></svg></button>' +
    '<button class="winbtn close" title="关闭" type="button"><svg width="10" height="10" viewBox="0 0 10 10"><path d="M2.4 2.4l5.2 5.2M7.6 2.4L2.4 7.6" stroke="currentColor" stroke-width="1.2"/></svg></button>' +
  '</div>';
}

function brand() {
  return '<div class="tb-brand"><span class="tb-logo">规</span><span class="tb-name">项目规范助手</span></div>';
}

function updatePill() {
  return '<button class="tb-update" type="button" title="打开「设置 → 关于」查看更新">' + ic('download', 12) + '<span>发现新版本</span></button>';
}

function titlebarA() {
  return '<header class="titlebar">' +
    brand() + '<span class="tb-drag"></span>' +
    '<span class="tb-ver">v3.0.0-rc.20</span>' +
    updatePill() + winButtons() +
  '</header>';
}

/* A2：68px 工作台顶栏（三格三层信息 + 右侧 64px 齿轮格） */
function navA2() {
  const go = '<span class="nc-go" aria-hidden="true">' + ic('chevronRight', 11) + '</span>';
  return '<nav class="mainnav" aria-label="主导航">' +
    '<button class="navcell" data-nav="recent" type="button">' +
      '<span class="nc-num">01</span>' +
      '<span class="nc-name">最近改动</span>' +
      '<span class="nc-sum"><span class="nc-dot" aria-hidden="true"></span>今天 <b class="sum-jade">5 条</b><span class="nc-sep">·</span>共 279 个工程' + go + '</span>' +
    '</button>' +
    '<button class="navcell" data-nav="all" type="button">' +
      '<span class="nc-num">02</span>' +
      '<span class="nc-name">全部项目</span>' +
      '<span class="nc-sum">8 个项目<span class="nc-sep">·</span><b class="sum-warn">3 个缺目录</b>' + go + '</span>' +
    '</button>' +
    '<button class="navcell" data-nav="detail" type="button">' +
      '<span class="nc-num">03</span>' +
      '<span class="nc-name">项目详情</span>' +
      '<span class="nc-sum">当前 <b class="nc-mono">P2026-018</b><span class="nc-sep">·</span>品牌片头_春季战役' + go + '</span>' +
    '</button>' +
    '<button class="navgear" type="button" title="设置" aria-label="设置">' + ic('gear', 18) + '</button>' +
  '</nav>';
}

/* ── CSS（RC20 令牌与组件，去掉侧栏；两版共用） ── */
const CSS = `
/* ============ 设计令牌（RC20 成品基线） ============ */
:root{
  --paper:#F5F5F2; --surface:#FFFFFF; --sunken:#EFEFEA; --raised:#FBFBF9;
  --ink:#17181C; --steel:#5A6068; --muted:#666C73; --line:#E3E3DD; --line-2:#CFCFC7;
  --accent:#0F766E; --accent-strong:#0B5C56; --accent-ink:#0B5C56;
  --accent-soft:#E4F0ED; --accent-hover:#EAF5F2; --accent-line:#BFDCD6; --accent-text:#0B5C56;
  --jade:var(--accent); --jade-ink:var(--accent-ink); --jade-soft:var(--accent-soft); --jade-hover:var(--accent-hover);
  --mark-main:#A55A08; --mark-main-bg:#F8EDDF;
  --mark-key:#1F4FD8; --mark-key-bg:#E7ECFB;
  --mark-test:#5A6068; --mark-test-bg:#EDEDE9;
  --row-main-tint:rgba(165,90,8,.045); --row-key-tint:rgba(31,79,216,.04);
  --mark-main-fg:#8A4A05; --mark-main-line:#EBD9C2;
  --mark-key-fg:#1F4FD8; --mark-key-line:#D4DCF7;
  --mark-test-fg:#3F444B; --mark-test-line:#D9D9D3;
  --kind-ae-bg:#E8E9FB; --kind-ae-fg:#3B3D9B;
  --kind-pr-bg:#F0E6FB; --kind-pr-fg:#6A2FA0;
  --kind-c4d-bg:#E3EFFB; --kind-c4d-fg:#15558F;
  --kind-bl-bg:#FBEFE2; --kind-bl-fg:#96510B;
  --ok:#157F4A; --ok-bg:#E6F3EC; --red:#B3261E; --red-bg:#FBE9E7;
  --danger-bg:#B3261E; --danger-fg:#FFFFFF;
  --shadow-seg:0 1px 2px rgba(23,24,28,.08);
  --r-sm:6px; --r-md:8px; --r-lg:10px;
  --sans:"Geist","Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;
  --mono:"Geist Mono","SFMono-Regular",Consolas,monospace;
  --scroll-thumb:#D6D6CE;
  --fs-3xs:10px; --fs-2xs:11px; --fs-xs:11.5px; --fs-xs2:12px; --fs-sm:12.5px;
  --fs-body:13px; --fs-base:13px; --fs-lg:14px; --fs-xl:14.5px; --fs-2xl:15.5px;
  --fs-3xl:16.5px; --fs-6xl:20px; --fs-title:20px;
  --ic-size:15.5px; --avatar-size:20px; --mark-size:26px;
  --row-h:58px; --row-h-out:54px; --pad-x:22px; --pad-y:16px; --gap-group:18px;
  color-scheme:light;
}
:root[data-theme="dark"]{
  --paper:#15171A; --surface:#1C1F23; --sunken:#24282D; --raised:#202328;
  --ink:#ECEEF1; --steel:#B7BEC7; --muted:#969DA6; --line:#2E3339; --line-2:#3E454D;
  --accent:#0F766E; --accent-strong:#0B5C56; --accent-ink:#8FF0E4;
  --accent-soft:#1B4A42; --accent-hover:#183B36; --accent-line:#3E8377; --accent-text:#5FD8CA;
  --mark-main-bg:#3B2B18; --mark-key-bg:#1F2A4D; --mark-test-bg:#2B2F35;
  --row-main-tint:rgba(243,190,126,.065); --row-key-tint:rgba(180,198,255,.06);
  --mark-main-fg:#F3BE7E; --mark-main-line:#5A4326;
  --mark-key-fg:#B4C6FF; --mark-key-line:#33436F;
  --mark-test-fg:#CDD3DA; --mark-test-line:#454B53;
  --kind-ae-bg:#2A2D55; --kind-ae-fg:#C3C7FF;
  --kind-pr-bg:#3A2450; --kind-pr-fg:#D6A9F5;
  --kind-c4d-bg:#1E3247; --kind-c4d-fg:#9BCBF5;
  --kind-bl-bg:#3B2B18; --kind-bl-fg:#F2B678;
  --ok:#5BD69A; --ok-bg:#1C3328; --red:#FF8A80; --red-bg:#3A1E1C;
  --danger-bg:#3A1E1C; --danger-fg:#FFB4AB;
  --shadow-seg:0 1px 2px rgba(0,0,0,.35);
  --scroll-thumb:#454C55;
  color-scheme:dark;
}

*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--sans);font-size:var(--fs-base);line-height:1.55;-webkit-font-smoothing:antialiased;overflow:hidden}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
input,select{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent-text);outline-offset:2px;border-radius:4px}
.mono{font-family:var(--mono);font-size:var(--fs-xs2)}
.num{font-variant-numeric:tabular-nums}
.ic{width:var(--ic-size);height:var(--ic-size);flex:0 0 auto;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.muted{color:var(--muted)}
.sp{flex:1}
::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-thumb{background:var(--scroll-thumb);border-radius:8px;border:3px solid transparent;background-clip:content-box}
::-webkit-scrollbar-track{background:transparent}

/* ============ 应用骨架（无侧栏，内容全宽） ============ */
.app{display:flex;flex-direction:column;height:100%}
.appbody{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column}
.page{display:flex;flex:1;min-height:0;min-width:0;flex-direction:row}
.content{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}
.pageview{display:none}
html[data-page="recent"] .pageview[data-view="recent"],
html[data-page="detail"] .pageview[data-view="detail"]{display:flex}

/* ============ 44px 标题栏（可拖动；交互元素 no-drag） ============ */
.titlebar{
  height:44px;flex:0 0 44px;display:flex;align-items:center;gap:12px;
  padding-left:max(14px,env(safe-area-inset-left,0px));
  padding-right:max(8px,env(safe-area-inset-right,0px));
  background:var(--surface);border-bottom:1px solid var(--line);
  -webkit-app-region:drag;user-select:none;
}
.titlebar button,.titlebar input,.titlebar select,.titlebar textarea,.titlebar a,
.titlebar .winbtn,.titlebar .tb-update,.titlebar .tb-win,.titlebar .tb-tabs,.titlebar .tb-gear{-webkit-app-region:no-drag}
.tb-brand{display:flex;align-items:center;gap:8px;font-size:var(--fs-base);font-weight:600;white-space:nowrap}
.tb-logo{width:20px;height:20px;border-radius:6px;background:var(--jade);color:#fff;display:grid;place-items:center;font-size:var(--fs-3xs);font-weight:600}
.tb-drag{flex:1 1 0;min-width:6px}
.tb-ver{font-family:var(--mono);font-size:var(--fs-2xs);color:var(--muted);font-weight:400;white-space:nowrap}
.tb-update{
  display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:99px;
  background:var(--mark-main-bg);color:var(--mark-main-fg);font-size:var(--fs-xs2);white-space:nowrap;
}
.tb-update:hover{filter:brightness(.97)}
.tb-win{display:flex;gap:2px}
.winbtn{width:32px;height:28px;border-radius:5px;display:grid;place-items:center;color:var(--steel)}
.winbtn:hover{background:var(--sunken)}
.winbtn.close:hover{background:var(--danger-bg);color:var(--danger-fg)}

/* ============ 页头 ============ */
.pagehead{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap;padding:var(--pad-y) var(--pad-x) 12px}
.ph-txt{min-width:0}
.ph-title{font-size:var(--fs-6xl);line-height:27px;font-weight:600;letter-spacing:-.01em;margin:0}
.ph-title-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ph-cur{
  display:inline-flex;align-items:center;gap:5px;height:23px;padding:0 9px;border-radius:99px;
  max-width:min(360px,52vw);background:var(--jade-soft);color:var(--jade-ink);
  font-size:var(--fs-xs2);font-weight:500;white-space:nowrap;
}
.ph-cur b{font-family:var(--mono);font-weight:600}
.ph-cur span{overflow:hidden;text-overflow:ellipsis;color:var(--steel);font-weight:400}
.ph-cur .ic{opacity:.7}
.ph-acts{display:flex;align-items:center;gap:8px;flex-wrap:nowrap;margin-left:auto}
.grpctl{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto}
.grpctl-label{color:var(--muted);font-size:var(--fs-xs2);white-space:nowrap}
.seg-sm{padding:1px;gap:1px;border-radius:var(--r-sm)}
.seg-sm button{height:24px;padding:0 8px;font-size:var(--fs-xs);border-radius:5px}

/* ============ 工具条 / 控件 ============ */
.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:2px var(--pad-x) 10px}
.search{
  display:flex;align-items:center;gap:7px;height:30px;padding:0 10px;background:var(--surface);
  border:1px solid var(--line);border-radius:var(--r-md);flex:0 1 320px;min-width:200px;
}
.search input{border:0;outline:0;background:none;width:100%;font-size:var(--fs-body)}
.search input::placeholder{color:var(--muted)}
.search .ic{stroke:var(--muted);width:14px;height:14px}
.seg{display:flex;background:var(--sunken);border-radius:var(--r-md);padding:2px;gap:2px}
.seg button{height:26px;padding:0 10px;border-radius:6px;font-size:var(--fs-sm);color:var(--steel);white-space:nowrap;display:inline-flex;align-items:center;gap:5px}
.seg button:hover{color:var(--ink)}
.seg button[aria-pressed="true"],.seg button[aria-selected="true"]{background:var(--surface);color:var(--ink);font-weight:500;box-shadow:var(--shadow-seg)}
.seg .n{font-family:var(--mono);font-size:var(--fs-2xs);color:var(--muted)}
.seg button[aria-pressed="true"] .n,.seg button[aria-selected="true"] .n{color:var(--steel)}
.toggle{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 10px;border-radius:var(--r-md);font-size:var(--fs-sm);color:var(--steel)}
.toggle:hover{background:var(--sunken)}
.sw{width:30px;height:17px;border-radius:99px;background:var(--line-2);position:relative;flex:0 0 30px}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#fff}
.sw[aria-checked="true"]{background:var(--jade)}
.sw[aria-checked="true"]::after{transform:translateX(13px)}
.btn{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 11px;
  border-radius:var(--r-md);border:1px solid var(--line-2);background:var(--surface);font-size:var(--fs-body);white-space:nowrap;
}
.btn:hover{background:var(--raised);border-color:var(--line-2)}
.btn.primary{background:var(--jade);border-color:var(--jade);color:#fff}
.btn.ghost{border-color:transparent;background:transparent;color:var(--steel)}
.btn.ghost:hover{background:var(--sunken);color:var(--ink)}
.btn.sm{height:26px;padding:0 9px;font-size:var(--fs-sm)}
.btn.icon{width:30px;height:30px;padding:0;flex:0 0 30px}

/* ============ 分组与最近改动行 ============ */
.scroll{flex:1;min-height:0;overflow-y:auto;padding:0 var(--pad-x) 20px}
.grp{margin-bottom:var(--gap-group)}
.gh{display:flex;align-items:center;gap:10px;margin:0 0 6px;color:var(--steel);font-size:var(--fs-xs2);font-weight:500}
.gh .ln{flex:1;height:1px;background:var(--line)}
.gh .n{color:var(--muted);font-family:var(--mono);font-size:var(--fs-2xs);font-weight:400}
.gh .gh-t{color:var(--steel);font-weight:500}
.gh .gh-count{color:var(--muted);font-size:var(--fs-2xs);font-family:var(--mono)}
.gh .gh-arrow{color:var(--steel);width:14px;text-align:center;font-size:var(--fs-2xs);flex:0 0 14px}
.gh.gh-fold{cursor:pointer;user-select:none;border-radius:6px;padding:3px 4px;margin:-3px -4px 6px}
.gh.gh-fold:hover{background:var(--sunken)}
.grp-body{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);overflow:hidden}
.grp-body > :first-child{border-top-left-radius:var(--r-lg);border-top-right-radius:var(--r-lg)}
.grp-body > :last-child{border-bottom-left-radius:var(--r-lg);border-bottom-right-radius:var(--r-lg)}
.grp-collapse{display:grid;grid-template-rows:1fr}
.grp-collapse > .grp-collapse-inner{overflow:hidden;min-height:0}
.stream-end{display:flex;align-items:center;gap:6px;justify-content:center;color:var(--muted);font-size:var(--fs-xs);padding:10px 0 2px}
.thead-flat{background:transparent;border-bottom:1px solid var(--line);border-radius:0;margin-bottom:10px;padding:0 14px}
.thead{display:grid;align-items:center;height:32px;padding:0 14px;background:var(--raised);
  border-bottom:1px solid var(--line);color:var(--muted);font-size:var(--fs-xs);gap:12px}
.thead-er,.rrow{grid-template-columns:26px minmax(0,1fr) 208px 46px 88px}
.thead-er > div:nth-child(4),.thead-er > div:last-child{text-align:right}
.rrow{
  display:grid;align-items:center;gap:12px;position:relative;
  padding:0 14px;height:var(--row-h);border-bottom:1px solid var(--line);cursor:pointer;
  transition:background .14s ease;
}
.rrow:last-child{border-bottom:0}
.rrow.is-main{background:var(--row-main-tint)}
.rrow.is-key{background:var(--row-key-tint)}
.rrow:hover,.rrow.is-hover{background:var(--jade-hover);box-shadow:inset 0 0 0 1px var(--jade)}
.rrow[aria-selected="true"]{background:var(--jade-soft)}
.rrow[aria-selected="true"] .rname{color:var(--jade-ink)}
.rname{font-size:var(--fs-body);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rnote{font-size:var(--fs-xs2);color:var(--steel);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}
.rnote.is-empty{color:var(--muted)}
.rproj{display:inline-flex;align-items:center;gap:6px;color:var(--steel);font-size:var(--fs-sm);min-width:0;max-width:100%}
.rproj span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rproj .cur-badge{overflow:visible}
.rtime{color:var(--muted);font-size:var(--fs-xs2);text-align:right;font-variant-numeric:tabular-nums}
.rrow > .kind{justify-self:end}
.avatar{
  width:var(--avatar-size);height:var(--avatar-size);flex:0 0 var(--avatar-size);border-radius:5px;background:var(--sunken);color:var(--steel);
  display:grid;place-items:center;font-size:var(--fs-3xs);font-weight:500;
}
.cur-badge{
  display:inline-flex;align-items:center;height:15px;padding:0 5px;border-radius:4px;
  background:var(--jade-soft);color:var(--jade-ink);font-size:var(--fs-3xs);font-weight:500;flex:0 0 auto;
}
.mark{
  display:inline-flex;align-items:center;justify-content:center;
  width:var(--mark-size);height:var(--mark-size);flex:0 0 var(--mark-size);border-radius:50%;
  padding:0;font-size:0;font-weight:600;white-space:nowrap;
}
.mark svg{width:calc(var(--mark-size) - 11px);height:calc(var(--mark-size) - 11px);display:block}
.mark.main{background:var(--mark-main-bg);color:var(--mark-main);border:1px solid var(--mark-main-line)}
.mark.key{background:var(--mark-key-bg);color:var(--mark-key);border:1px solid var(--mark-key-line)}
.mark.test{background:var(--mark-test-bg);color:var(--mark-test);border:1px solid var(--mark-test-line)}
.mark.none{color:var(--muted);border:1px solid transparent;background:transparent;font-weight:400}
:root[data-theme="dark"] .mark.main{color:var(--mark-main-fg)}
:root[data-theme="dark"] .mark.key{color:var(--mark-key-fg)}
:root[data-theme="dark"] .mark.test{color:var(--mark-test-fg)}
.kind{font-family:var(--mono);font-size:var(--fs-3xs);padding:1px 5px;border-radius:3px;letter-spacing:.02em}
.kind.AE{background:var(--kind-ae-bg);color:var(--kind-ae-fg)}
.kind.PR{background:var(--kind-pr-bg);color:var(--kind-pr-fg)}
.kind.C4D{background:var(--kind-c4d-bg);color:var(--kind-c4d-fg)}
.kind.BL{background:var(--kind-bl-bg);color:var(--kind-bl-fg)}
.cell-ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* ============ 项目详情 ============ */
.phead{padding:var(--pad-y) var(--pad-x) 0}
.phead-main{display:flex;align-items:flex-start;gap:14px;flex-wrap:nowrap}
.phead-icon{
  width:42px;height:42px;flex:0 0 42px;border-radius:10px;background:var(--jade-soft);color:var(--jade-ink);
  display:grid;place-items:center;font-size:var(--fs-3xl);font-weight:600;margin-top:1px;
}
.phead-txt{min-width:0;flex:1;display:flex;flex-direction:column;gap:3px}
.phead-name{font-size:var(--fs-title);line-height:1.32;font-weight:600;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.phead-id{color:var(--steel);font-size:var(--fs-sm);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.phead-right{display:flex;flex-direction:column;align-items:flex-end;gap:10px;flex:0 0 auto;padding-top:1px}
.phead-tools{display:flex;align-items:center;gap:8px}
.phead-chips{display:flex;align-items:center;flex-wrap:wrap;gap:6px 16px;margin-top:10px;padding-bottom:2px}
.phead-chip{display:inline-flex;align-items:center;gap:5px;color:var(--muted);font-size:var(--fs-xs2);min-width:0;white-space:nowrap;flex:0 0 auto}
.phead-chip b{color:var(--steel);font-weight:500;font-variant-numeric:tabular-nums}
.phead-chip.mono{font-family:var(--mono);font-size:var(--fs-xs)}
.phead-switch{display:inline-flex;align-items:center;gap:7px;color:var(--muted);font-size:var(--fs-xs2);white-space:nowrap}
.phead-switch select{
  height:30px;width:auto;max-width:230px;border:1px solid var(--line);border-radius:var(--r-md);
  background:var(--surface);padding:0 8px;font-size:var(--fs-xs2);color:var(--steel);
}
.input{height:30px;width:100%;padding:0 9px;border:1px solid var(--line-2);border-radius:var(--r-md);background:var(--surface);font-size:var(--fs-body);outline:0}
.secbar{display:flex;align-items:center;justify-content:center;gap:10px;padding:calc(var(--pad-y) + 6px) var(--pad-x) 0;border-bottom:0}
.secbar .seg{width:min(372px,100%);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px}
.secbar .seg button{width:100%;justify-content:center;height:30px}
.filterrow{display:flex;align-items:flex-start;gap:10px;padding:24px var(--pad-x) 12px;min-height:40px}
.fchips{display:flex;align-items:center;gap:6px;row-gap:6px;flex:1 1 auto;min-width:0;min-height:28px;flex-wrap:wrap}
.fchip{
  display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:var(--r-md);
  color:var(--steel);font-size:var(--fs-xs2);white-space:nowrap;flex:0 0 auto;
}
.fchip .n{font-family:var(--mono);font-size:var(--fs-3xs);color:var(--muted);font-weight:400;min-width:1.2em;text-align:right}
.fchip:hover{background:var(--sunken);color:var(--ink)}
.fchip.is-on{background:var(--jade-soft);color:var(--jade-ink);font-weight:500}
.fchip.is-on .n{color:var(--accent-text)}
.filterrow .search{flex:0 1 260px;width:auto;min-width:180px;margin-left:auto;height:28px}
.pagebody{flex:1;min-height:0;overflow-y:auto;padding:0 var(--pad-x) 20px}
.dtable-scroll{overflow-x:auto;overflow-y:hidden;max-width:100%;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
.dtable-scroll .thead-eng,.dtable-scroll .erow{min-width:600px}
.dtable-scroll .grp-body{overflow:visible}
.dgroup{margin-bottom:var(--gap-group)}
.thead-eng,.erow{grid-template-columns:var(--mark-size) minmax(180px,1.4fr) 44px minmax(120px,1fr) 88px 72px}
.thead-eng > div:nth-last-child(-n+2){text-align:right}
.erow{display:grid;align-items:center;padding:0 14px;height:var(--row-h);border-bottom:1px solid var(--line);gap:12px;cursor:pointer;position:relative;transition:background .14s ease}
.erow:last-child{border-bottom:0}
.erow.is-main{background:var(--row-main-tint)}
.erow.is-key{background:var(--row-key-tint)}
.erow:hover{background:var(--jade-hover);box-shadow:inset 0 0 0 1px var(--jade)}
.erow[aria-selected="true"]{background:var(--jade-soft)}
.erow[aria-selected="true"] .rname{color:var(--jade-ink)}
.erow > div:last-child{justify-self:end}
.mod{color:var(--muted);font-size:var(--fs-xs2);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.size{color:var(--muted);font-family:var(--mono);font-size:var(--fs-xs);text-align:right;white-space:nowrap}
.r{text-align:right}
.page-detail .content{container-type:inline-size;container-name:detail}
@container detail (max-width:900px){
  .phead-switch select{max-width:190px}
}
@media (max-width:1180px){
  .phead-main{flex-wrap:wrap}
  .phead-right{flex-direction:row;align-items:flex-start;gap:14px;padding-top:4px}
}
`;

/* A2：68px 工作台顶栏（三格 × 三层信息 + 右侧 64px 齿轮格） */
const NAV_A2_CSS = `
/* ============ A2：工作台顶栏 ============ */
:root{
  --nav-active-bg:var(--ink); --nav-active-fg:var(--paper); --nav-active-hover:#24262B;
  --nav-active-dim:rgba(245,245,242,.62); --nav-active-num:rgba(245,245,242,.48);
  --nav-active-jade:#7BE0D2; --nav-active-warn:#F3BE7E;
}
:root[data-theme="dark"]{
  --nav-active-bg:var(--ink); --nav-active-fg:var(--paper); --nav-active-hover:#F4F5F7;
  --nav-active-dim:rgba(21,23,26,.62); --nav-active-num:rgba(21,23,26,.5);
  --nav-active-jade:#0B5C56; --nav-active-warn:#8A4A05;
}
.mainnav{
  height:68px;flex:0 0 68px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) 64px;
  background:var(--surface);border-bottom:1px solid var(--line);
  -webkit-app-region:no-drag;user-select:none;
}
.navcell{
  position:relative;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;
  min-width:0;padding:0 20px;text-align:left;border-right:1px solid var(--line);
  transition:background .14s ease,box-shadow .14s ease,color .14s ease;
}
.navcell:hover,.navcell.is-hover{background:var(--raised);box-shadow:inset 0 0 0 1px var(--line-2)}
.nc-num{font-family:var(--mono);font-size:9.5px;line-height:1;letter-spacing:.1em;color:var(--muted);font-weight:400}
.nc-name{
  font-size:17px;line-height:22px;font-weight:650;letter-spacing:-.01em;color:var(--ink);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;
}
.nc-sum{
  display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:100%;
  font-size:11.5px;line-height:15px;color:var(--steel);white-space:nowrap;overflow:hidden;
}
.nc-dot{width:5px;height:5px;border-radius:50%;background:var(--jade);flex:0 0 5px}
.nc-sep{color:var(--line-2);flex:0 0 auto}
.nc-mono{font-family:var(--mono);font-size:11px;font-weight:500;letter-spacing:.01em;color:var(--ink)}
.sum-jade{color:var(--accent-text);font-weight:600}
.sum-warn{color:var(--mark-main);font-weight:600}
:root[data-theme="dark"] .sum-warn{color:var(--mark-main-fg)}
.nc-go{display:inline-flex;opacity:0;transform:translateX(-2px);transition:opacity .14s ease,transform .14s ease;color:currentColor}
.nc-go .ic{width:11px;height:11px;stroke-width:2}
.navcell:hover .nc-sum,.navcell.is-hover .nc-sum{text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1px}
.navcell:hover .nc-go,.navcell.is-hover .nc-go{opacity:.75;transform:none}

/* 激活格：墨黑整块反白 */
.navcell.is-active{background:var(--nav-active-bg);color:var(--nav-active-fg)}
.navcell.is-active .nc-name{color:var(--nav-active-fg)}
.navcell.is-active .nc-num{color:var(--nav-active-num)}
.navcell.is-active .nc-sum{color:var(--nav-active-dim)}
.navcell.is-active .nc-mono{color:var(--nav-active-fg)}
.navcell.is-active .sum-jade{color:var(--nav-active-jade)}
.navcell.is-active .sum-warn{color:var(--nav-active-warn)}
.navcell.is-active .nc-dot{background:var(--nav-active-jade)}
.navcell.is-active .nc-sep{color:var(--nav-active-num)}
.navcell.is-active:hover{background:var(--nav-active-hover);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
:root[data-theme="dark"] .navcell.is-active:hover{box-shadow:inset 0 0 0 1px rgba(23,24,28,.2)}

/* 备选激活态：墨黑仅页名区 + 下方 Jade 2px 线（?navstyle=split） */
html[data-navstyle="split"] .navcell.is-active{background:var(--surface);color:var(--ink);box-shadow:inset 0 -2px 0 var(--accent)}
html[data-navstyle="split"] .navcell.is-active .nc-name{
  background:var(--ink);color:var(--paper);border-radius:5px;padding:0 8px;margin-left:-8px;
  width:max-content;max-width:calc(100% + 8px);
}
html[data-navstyle="split"] .navcell.is-active .nc-num{color:var(--muted)}
html[data-navstyle="split"] .navcell.is-active .nc-sum{color:var(--steel)}
html[data-navstyle="split"] .navcell.is-active .nc-mono{color:var(--ink)}
html[data-navstyle="split"] .navcell.is-active .sum-jade{color:var(--accent-text)}
html[data-navstyle="split"] .navcell.is-active .sum-warn{color:var(--mark-main)}
:root[data-theme="dark"][data-navstyle="split"] .navcell.is-active .sum-warn{color:var(--mark-main-fg)}
html[data-navstyle="split"] .navcell.is-active .nc-dot{background:var(--jade)}
html[data-navstyle="split"] .navcell.is-active .nc-sep{color:var(--line-2)}
html[data-navstyle="split"] .navcell.is-active:hover{background:var(--raised);box-shadow:inset 0 -2px 0 var(--accent),inset 0 0 0 1px var(--line-2)}

.navgear{display:grid;place-items:center;color:var(--steel);background:var(--surface);transition:background .14s ease,color .14s ease}
.navgear:hover{background:var(--sunken);color:var(--ink)}
.navgear .ic{width:18px;height:18px}

/* 内容区从一层工具条开始（不再重复页名大标题） */
.toolbar-a2{padding-top:12px;padding-bottom:10px;gap:8px;row-gap:8px}
.wb-cur{height:26px;padding:0 10px;font-size:var(--fs-xs2);flex:0 1 auto;min-width:0;max-width:min(330px,40vw)}
.wb-cur .wb-prefix{color:inherit;font-weight:500;overflow:visible;flex:0 0 auto}
.wb-cur span{min-width:0}
.wb-search{flex:0 1 260px;min-width:180px}
.toolbar-acts{display:inline-flex;align-items:center;gap:8px;margin-left:auto;flex:0 0 auto}
@media (max-width:1180px){
  .wb-cur .wb-prefix{display:none}
  .wb-search{flex-basis:220px}
  .toolbar-a2 .grpctl-label{display:none}
}
`;

/* C：248px 左侧项目栏（导航 + 项目快速切换） */
const RAIL_C_CSS = `
/* ============ C：项目栏 ============ */
.shell{flex:1;min-height:0;display:flex}
.rail{
  width:248px;flex:0 0 248px;min-height:0;display:flex;flex-direction:column;
  background:var(--surface);border-right:1px solid var(--line);padding:14px 10px 10px;
}
.rail-nav{display:flex;flex-direction:column;gap:2px;margin:0}
.rail-nav .navi{display:inline-flex;align-items:center;width:100%;height:34px;padding:0 10px;gap:9px;border-radius:8px;color:var(--steel);font-size:13px;justify-content:flex-start;text-align:left}
.rail-nav .navi .ic{width:17px;height:17px}
.rail-nav .navi:hover{background:var(--sunken);color:var(--ink)}
.rail-nav .navi.is-active{background:var(--jade-soft);color:var(--jade-ink);font-weight:500}
.rail-nav .navi.is-active:hover{background:var(--jade-hover);color:var(--jade-ink)}
.rail-label{
  display:flex;align-items:baseline;gap:6px;margin-top:16px;padding:0 10px 6px;
  font-size:11px;font-weight:500;color:var(--muted);letter-spacing:.06em;
}
.rail-label .mono{font-size:10.5px;color:var(--steel);letter-spacing:0}
.rail-projects{
  flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:2px;
  padding:0 2px 8px;margin:0 -2px;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent;
}
.prow{
  display:flex;flex-direction:column;justify-content:center;gap:2px;width:100%;height:46px;flex:0 0 46px;
  padding:0 9px;border-radius:8px;text-align:left;color:var(--ink);transition:background .14s ease;
}
.prow:hover{background:var(--sunken)}
.prow.is-current{background:var(--jade-soft)}
.prow.is-current:hover{background:var(--jade-hover)}
.prow-top{display:flex;align-items:center;gap:6px;min-width:0;height:14px}
.pdot{width:6px;height:6px;border-radius:50%;flex:0 0 6px;background:var(--muted)}
.pdot.doing{background:var(--jade)}
.pdot.review{background:var(--mark-main)}
:root[data-theme="dark"] .pdot.review{background:var(--mark-main-fg)}
.pdot.done{background:var(--muted)}
.prow-id{font-family:var(--mono);font-size:9.5px;line-height:1;color:var(--muted);letter-spacing:.02em;white-space:nowrap}
.prow.is-current .prow-id{color:var(--jade-ink)}
.prow-badge{
  display:inline-flex;align-items:center;height:14px;padding:0 5px;border-radius:4px;
  background:var(--jade);color:#fff;font-size:9.5px;font-weight:500;line-height:1;flex:0 0 auto;
}
.prow-name{display:flex;align-items:center;gap:6px;min-width:0;font-size:13px;font-weight:600;line-height:17px;color:var(--ink)}
.prow-name .t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.prow.is-current .prow-name{color:var(--jade-ink)}
.pwarn{display:inline-flex;align-items:center;color:var(--mark-main);flex:0 0 auto}
:root[data-theme="dark"] .pwarn{color:var(--mark-main-fg)}
.pwarn .ic{width:12px;height:12px;stroke-width:1.7}
.rail-bottom{margin-top:auto;flex:0 0 auto}
.side-divider{height:1px;background:var(--line);margin:4px 2px 6px}
.side-settings{
  display:flex;align-items:center;gap:9px;width:100%;height:34px;padding:0 10px;border-radius:8px;
  color:var(--steel);font-size:13px;text-align:left;
}
.side-settings .ic{width:17px;height:17px}
.side-settings:hover{background:var(--sunken);color:var(--ink)}
.side-foot{display:flex;align-items:center;gap:7px;padding:6px 10px 2px;color:var(--muted);font-size:11px;flex-wrap:wrap}
.side-foot::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--jade);flex:0 0 6px}
.side-ver{font-family:var(--mono);color:var(--muted)}
`;

function doc(variant) {
  const isA2 = variant === 'a2';
  const title = isA2
    ? '项目规范助手 · RC21 导航概念 A2（工作台顶栏）'
    : '项目规范助手 · RC21 导航概念 C（项目栏）';
  const concept = isA2
    ? 'RC21 导航概念 A2：68px 三格工作台顶栏（三层信息 + 墨黑激活格）'
    : 'RC21 导航概念 C：248px 项目栏（导航 + 8 个项目快速切换）';
  const header = titlebarA();
  const nav = isA2 ? navA2() : '';
  const pages = isA2 ? recentPageA2() : recentPage();
  const main = '<main class="appbody">' + pages + detailPage() + '</main>';
  const shell = isA2
    ? main
    : '<div class="shell">' + projectRail() + main + '</div>';
  const navCss = isA2 ? NAV_A2_CSS : RAIL_C_CSS;

  return `<!DOCTYPE html>
<html lang="zh-CN" data-page="recent" data-theme="light" data-navstyle="block">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<!-- ${concept} · 静态稿；?page=recent|detail &amp; ?theme=light|dark &amp; ?active=recent|all|detail &amp; ?navstyle=split -->
<link rel="stylesheet" href="../../app/renderer/fonts.css">
<script>
(function(){
  var q = new URLSearchParams(location.search);
  var page = q.get('page') === 'detail' ? 'detail' : 'recent';
  var theme = q.get('theme') === 'dark' ? 'dark' : 'light';
  var navStyle = q.get('navstyle') === 'split' ? 'split' : 'block';
  var active = q.get('active');
  if (['recent','all','detail'].indexOf(active) < 0) active = page;
  document.documentElement.setAttribute('data-page', page);
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-navstyle', navStyle);
  document.documentElement.setAttribute('data-active-nav', active);
  document.title = document.title + (page === 'detail' ? ' · 项目详情' : ' · 最近改动') + (theme === 'dark' ? ' · 深色' : '');
})();
</script>
<style>${CSS}${navCss}</style>
</head>
<body>
<div class="app">
${header}
${nav}
${shell}
</div>
<script>
(function(){
  var q = new URLSearchParams(location.search);
  var active = document.documentElement.getAttribute('data-active-nav');
  document.querySelectorAll('[data-nav]').forEach(function(n){
    if (n.getAttribute('data-nav') === active) {
      n.classList.add('is-active');
      n.setAttribute('aria-current', 'page');
    }
  });
  var hover = q.get('hover');
  if (hover) {
    var h = document.querySelector('.navcell[data-nav="' + hover + '"]');
    if (h) h.classList.add('is-hover');
  }
})();
</script>
</body>
</html>
`;
}

fs.writeFileSync(path.join(OUT_DIR, 'a2-workbench-top.html'), doc('a2'), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'c-project-rail.html'), doc('c'), 'utf8');
console.log('built: a2-workbench-top.html, c-project-rail.html');
