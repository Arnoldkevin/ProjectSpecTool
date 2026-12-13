'use strict';

/* RC21 第三轮导航/外壳静态稿生成器（新配色 + 顶部单条导航）
 * 输出两个自包含 HTML（CSS 全部内联，字体引用仓库内 app/renderer/fonts.css）：
 *   design/style-concepts/d1-pill-tabs.html — 56px 浅色单行顶栏，居中四枚胶囊
 *   design/style-concepts/d2-dark-bar.html   — 56px 深色单行顶栏，居中四个菜单文字
 * 两版共用同一套内容（最近改动 / 项目详情，取示例项目 P2026-018）与新的冷灰白配色。
 * 查看参数：?page=recent|detail & ?theme=light|dark & ?nav=top|side
 * 运行：node design/style-concepts/tools/build3.js
 */

const fs = require('fs');
const path = require('path');
const OUT_DIR = path.resolve(__dirname, '..');

const IC = {
  clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.8 1.6"/>',
  star: '<path d="M10 3.5l2 4.1 4.5.6-3.3 3.2.8 4.5-4-2.1-4 2.1.8-4.5L3.5 8.2 8 7.6z"/>',
  info: '<circle cx="10" cy="10" r="7"/><path d="M10 9v4M10 6.6v.1"/>',
  folderOpen: '<path d="M3 15V6.5A1.5 1.5 0 014.5 5h3l1.5 2h5A1.5 1.5 0 0115.5 8.5V10"/><path d="M3 15l2-5h13l-2 5z"/>',
  refresh: '<path d="M16 10a6 6 0 11-1.8-4.3M16 3.6V7h-3.4"/>',
  search: '<circle cx="9" cy="9" r="5.5"/><path d="M13 13l4 4"/>',
  chevronRight: '<path d="M8 5l5 5-5 5"/>',
  gear: '<circle cx="10" cy="10" r="2.6"/><path d="M10 3.2v1.9M10 14.9v1.9M16.8 10h-1.9M5.1 10H3.2M14.8 5.2l-1.3 1.3M6.5 13.5l-1.3 1.3M14.8 14.8l-1.3-1.3M6.5 6.5L5.2 5.2"/>',
  grid: '<rect x="3" y="3.5" width="6" height="6" rx="1.2"/><rect x="11" y="3.5" width="6" height="6" rx="1.2"/><rect x="3" y="10.5" width="6" height="6" rx="1.2"/><rect x="11" y="10.5" width="6" height="6" rx="1.2"/>',
  panels: '<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M3 8h14M8 8v8"/>',
  panelLeft: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M8 4v12"/>',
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

/* ── 最近改动静态数据（今天 5 条） ── */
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
  return '<div class="rrow' + (r.hover ? ' is-hover' : '') + '" aria-selected="false">' +
    markHtml(r.mark) +
    '<div style="min-width:0">' +
      '<div class="rname" title="' + r.name + '">' + r.name + '</div>' +
      '<div class="rnote' + (r.note ? '' : ' is-empty') + '">' + (r.note || '无备注') + '</div>' +
    '</div>' +
    '<span class="rproj" title="进入项目详情">' + avatar(r.proj) + '<span>' + r.proj + '</span>' +
      (r.cur ? '<span class="cur-badge" title="当前激活项目">当前</span>' : '') + ic('chevronRight', 12) + '</span>' +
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
    '<div class="grp-body">' + g.items.map(recentRow).join('') + '</div></section>';
}

function recentHead() {
  return '<div class="pagehead">' +
    '<div class="ph-title-row"><h1 class="ph-title">最近改动</h1>' +
      '<span class="ph-cur" title="进入当前项目详情">当前项目 <b>P2026-018</b><span>品牌片头_春季战役</span>' + ic('chevronRight', 12) + '</span>' +
    '</div>' +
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

function recentPage() {
  return '<div class="page pageview" data-view="recent">' +
    '<div class="content">' + recentHead() + recentToolbar() +
      '<div class="scroll">' +
        '<div class="thead thead-er">' +
          '<div aria-hidden="true"></div><div>工程</div><div>项目</div><div>类型</div><div>修改时间</div>' +
        '</div>' +
        RECENT_GROUPS.map(recentGroup).join('') +
        '<div class="stream-end">' + ic('info', 13) + ' 单击选中 · 双击打开 · ↑↓ 切换 · 回车打开 · Esc 收起</div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

/* ── 项目详情静态数据（P2026-018 品牌片头_春季战役，客户 星野品牌） ── */
const DETAIL_ROWS = [
  { mark: 'none', name: 'P2026-018_春季战役_剪辑_V04.prproj', note: '剪辑工程，注意代理文件路径', kind: 'PR', dir: '02_PRO剪辑工程\\01_主工程文件', time: '刚刚', size: '1.8 MB' },
  { mark: 'key', name: 'P2026-018_标题动画_V02.aep', note: '标题层待客户确认', kind: 'AE', dir: '03_AE合成工程\\01_主工程文件', time: '刚刚', size: '245 KB' },
  { mark: 'main', name: 'P2026-018_产品镜头_主工程_V05.c4d', note: '多通道输出', kind: 'C4D', dir: '04_CG三维工程\\01_三维源工程', time: '12 分钟前', size: '12.6 MB' }
];

function detailRow(r) {
  return '<div class="erow" aria-selected="false">' +
    markHtml(r.mark) +
    '<div style="min-width:0"><div class="rname" title="' + r.name + '">' + r.name + '</div>' +
      '<div class="rnote' + (r.note ? '' : ' is-empty') + '">' + (r.note || '无备注') + '</div></div>' +
    '<div>' + kindTag(r.kind) + '</div>' +
    '<div class="cell-ell" title="' + r.dir + '">' + r.dir + '</div>' +
    '<div class="mod">' + r.time + '</div>' +
    '<div class="size">' + r.size + '</div>' +
  '</div>';
}

function detailPage() {
  return '<div class="page page-detail pageview" data-view="detail">' +
    '<div class="content">' +
      '<header class="phead">' +
        '<div class="phead-main">' +
          '<div class="phead-icon" aria-hidden="true">品</div>' +
          '<div class="phead-txt">' +
            '<div class="phead-name" title="品牌片头_春季战役">品牌片头_春季战役</div>' +
            '<div class="phead-id"><span class="mono">P2026-018</span> · 星野品牌</div>' +
          '</div>' +
          '<div class="phead-right"><div class="phead-tools">' +
            '<label class="phead-switch"><span>切换项目</span>' +
              '<select class="input" aria-label="切换项目">' +
                '<option>P2026-017 · 星河汽车_品牌TVC</option>' +
                '<option>P2026-016 · 华为_企业宣传片</option>' +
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
        '<div class="thead thead-eng">' +
          '<div aria-hidden="true"></div><div>工程</div><div>类型</div><div>所在目录</div><div class="r">最近修改</div><div class="r">大小</div>' +
        '</div>' +
        '<section class="dgroup"><div class="gh"><span class="gh-t">今天</span><span class="ln"></span><span class="n">3 个工程</span></div>' +
          '<div class="grp-body">' + DETAIL_ROWS.map(detailRow).join('') + '</div>' +
        '</section>' +
      '</div></div>' +
    '</div>' +
  '</div>';
}

/* ── 顶栏与侧栏 ── */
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

function sideToggle() {
  return '<button class="side-toggle" id="side-toggle" type="button" title="切换到左侧栏导航" aria-label="切换导航模式" aria-pressed="false">' +
    ic('panelLeft', 17) + '</button>';
}

function updatePill() {
  return '<button class="update-pill" type="button" title="打开「设置 → 关于」查看更新">' +
    '<span class="update-dot" aria-hidden="true"></span><span>发现新版本</span></button>';
}

function topbarD1() {
  return '<header class="topbar topbar-light">' +
    '<div class="tb-left">' + sideToggle() + brand() + '</div>' +
    '<nav class="topnav" aria-label="主导航">' +
      '<button class="nav-pill" data-nav="recent" data-page-target="recent" type="button">最近改动</button>' +
      '<button class="nav-pill" data-nav="all" type="button">全部项目</button>' +
      '<button class="nav-pill" data-nav="detail" data-page-target="detail" type="button">项目详情</button>' +
      '<button class="nav-pill" data-nav="settings" type="button" title="设置（整窗页，静态稿不演示）">设置</button>' +
    '</nav>' +
    '<div class="tb-right">' + updatePill() + winButtons() + '</div>' +
  '</header>';
}

function topbarD2() {
  return '<header class="topbar topbar-dark">' +
    '<div class="tb-left">' + sideToggle() + brand() + '</div>' +
    '<nav class="topnav" aria-label="主导航">' +
      '<button class="menu-item" data-nav="recent" data-page-target="recent" type="button">最近改动</button>' +
      '<button class="menu-item" data-nav="all" type="button">全部项目</button>' +
      '<button class="menu-item" data-nav="detail" data-page-target="detail" type="button">项目详情</button>' +
      '<button class="menu-item" data-nav="settings" type="button" title="设置（整窗页，静态稿不演示）">设置</button>' +
    '</nav>' +
    '<div class="tb-right">' + updatePill() + winButtons() + '</div>' +
  '</header>';
}

function rail() {
  return '<aside class="rail" aria-label="左侧栏">' +
    '<div class="rail-label">工作区</div>' +
    '<nav class="rail-nav" aria-label="主导航">' +
      '<button class="navi" data-nav="recent" data-page-target="recent" type="button">' + ic('clock', 17) + '<span>最近改动</span></button>' +
      '<button class="navi" data-nav="all" type="button">' + ic('grid', 17) + '<span>全部项目</span></button>' +
      '<button class="navi" data-nav="detail" data-page-target="detail" type="button">' + ic('panels', 17) + '<span>项目详情</span></button>' +
    '</nav>' +
    '<div class="rail-bottom">' +
      '<div class="rail-divider"></div>' +
      '<button class="rail-settings" data-nav="settings" type="button" title="设置（整窗页，静态稿不演示）">' + ic('gear', 17) + '<span>设置</span></button>' +
      '<div class="rail-foot"><span class="rail-foot-dot" aria-hidden="true"></span><span class="mono">v3.0.0-rc.21</span><span>本地优先</span></div>' +
    '</div>' +
  '</aside>';
}

/* ── 新视觉语言令牌（冷灰近白 + 白卡片 + Jade 只做状态） ── */
const CSS = `
:root{
  --canvas:#F6F6F7; --surface:#FFFFFF; --raised:#FBFBFC; --sunken:#EFEFF1;
  --ink:#141416; --steel:#55585E; --muted:#8A8D93;
  --line:#E5E6E8; --line-2:#D6D8DC; --line-row:#ECEDEF;
  --accent:#0F766E; --accent-strong:#0B5C56; --accent-ink:#0B5C56;
  --accent-soft:#E6F2F0; --accent-hover:#EFF7F5; --accent-line:#BFDCD6; --accent-text:#0B5C56;
  --jade:var(--accent); --jade-ink:var(--accent-ink); --jade-soft:var(--accent-soft); --jade-hover:var(--accent-hover);
  --mark-main:#A55A08; --mark-main-bg:#F8EDDF; --mark-main-line:#EBD9C2;
  --mark-key:#1F4FD8; --mark-key-bg:#E7ECFB; --mark-key-line:#D4DCF7;
  --mark-test:#5A6068; --mark-test-bg:#EFEFF1; --mark-test-line:#DCDEE1;
  --kind-ae-bg:#E8E9FB; --kind-ae-fg:#3B3D9B;
  --kind-pr-bg:#F2E8FB; --kind-pr-fg:#6A2FA0;
  --kind-c4d-bg:#E4EFFA; --kind-c4d-fg:#15558F;
  --kind-bl-bg:#FBF0E4; --kind-bl-fg:#96510B;
  --ok:#157F4A; --red:#B3261E; --red-bg:#FBE9E7;
  --update-dot:#C77A12;
  --shadow-seg:0 1px 2px rgba(20,20,22,.07);
  --shadow-card:0 1px 2px rgba(20,20,22,.035);
  --shadow-row:0 2px 8px rgba(20,20,22,.06);
  --seg-active:#FFFFFF;
  --r-sm:7px; --r-md:9px; --r-lg:12px;
  --topbar-h:56px; --rail-w:240px; --pad-x:28px;
  --sans:"Geist","Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;
  --mono:"Geist Mono","SFMono-Regular",Consolas,monospace;
  --scroll-thumb:#D6D8DC;
  --fs-3xs:10px; --fs-2xs:11px; --fs-xs:11.5px; --fs-xs2:12px; --fs-sm:12.5px;
  --fs-body:13px; --fs-base:13px;
  --ic-size:15.5px; --avatar-size:20px; --mark-size:26px;
  --row-h:58px;
  --pill-active-bg:var(--ink); --pill-active-fg:#FFFFFF;
  color-scheme:light;
}
:root[data-theme="dark"]{
  --canvas:#111214; --surface:#1A1B1E; --raised:#1F2125; --sunken:#25272B;
  --ink:#ECEDEF; --steel:#A6A9AE; --muted:#8B8F95;
  --line:#2A2C31; --line-2:#3A3D43; --line-row:#272A2E;
  --accent:#0F766E; --accent-strong:#2FA396; --accent-ink:#8FF0E4;
  --accent-soft:#17322E; --accent-hover:#1C3B36; --accent-line:#3E8377; --accent-text:#5FD8CA;
  --mark-main:#F3BE7E; --mark-main-bg:#3B2B18; --mark-main-line:#5A4326;
  --mark-key:#B4C6FF; --mark-key-bg:#1F2A4D; --mark-key-line:#33436F;
  --mark-test:#CDD3DA; --mark-test-bg:#2B2F35; --mark-test-line:#454B53;
  --kind-ae-bg:#2A2D55; --kind-ae-fg:#C3C7FF;
  --kind-pr-bg:#3A2450; --kind-pr-fg:#D6A9F5;
  --kind-c4d-bg:#1E3247; --kind-c4d-fg:#9BCBF5;
  --kind-bl-bg:#3B2B18; --kind-bl-fg:#F2B678;
  --ok:#5BD69A; --red:#FF8A80; --red-bg:#3A1E1C;
  --update-dot:#F3BE7E;
  --shadow-seg:0 1px 2px rgba(0,0,0,.4);
  --shadow-card:0 1px 2px rgba(0,0,0,.22);
  --shadow-row:0 2px 8px rgba(0,0,0,.3);
  --seg-active:#2E3136;
  --scroll-thumb:#3A3F46;
  --pill-active-bg:var(--ink); --pill-active-fg:#111214;
  color-scheme:dark;
}

*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--canvas);color:var(--ink);font-family:var(--sans);font-size:var(--fs-base);line-height:1.55;-webkit-font-smoothing:antialiased;overflow:hidden}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
input,select{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent-text);outline-offset:2px;border-radius:6px}
.mono{font-family:var(--mono);font-size:var(--fs-xs2)}
.num{font-variant-numeric:tabular-nums}
.ic{width:var(--ic-size);height:var(--ic-size);flex:0 0 auto;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.muted{color:var(--muted)}
.sp{flex:1}
::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-thumb{background:var(--scroll-thumb);border-radius:8px;border:3px solid transparent;background-clip:content-box}
::-webkit-scrollbar-track{background:transparent}

/* ============ 骨架 ============ */
.app{display:flex;flex-direction:column;height:100%}
.shell{flex:1;min-height:0;min-width:0;display:flex}
.appbody{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}
.page{display:flex;flex:1;min-height:0;min-width:0}
.content{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;padding:0 var(--pad-x)}
.pageview{display:none}
html[data-page="recent"] .pageview[data-view="recent"],
html[data-page="detail"] .pageview[data-view="detail"]{display:flex}

/* ============ 56px 顶栏（公共） ============ */
.topbar{
  height:var(--topbar-h);flex:0 0 var(--topbar-h);display:grid;align-items:center;
  grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:12px;
  padding:0 12px;user-select:none;-webkit-app-region:drag;position:relative;z-index:10;
}
.topbar button{-webkit-app-region:no-drag}
.topnav{display:flex;align-items:center;justify-self:center;grid-column:2}
.tb-left{display:flex;align-items:center;gap:10px;min-width:0;justify-self:start;grid-column:1}
.tb-right{display:flex;align-items:center;gap:10px;justify-self:end;grid-column:3}
.tb-brand{display:flex;align-items:center;gap:8px;min-width:0;white-space:nowrap}
.tb-logo{width:22px;height:22px;border-radius:7px;background:var(--jade);color:#fff;display:grid;place-items:center;font-size:10.5px;font-weight:600;flex:0 0 22px}
.tb-name{font-size:13px;font-weight:600;letter-spacing:-.005em}
.side-toggle{width:30px;height:30px;border-radius:8px;display:grid;place-items:center;color:var(--steel);flex:0 0 30px;transition:background .14s ease,color .14s ease}
.side-toggle:hover{background:var(--sunken);color:var(--ink)}
.side-toggle[aria-pressed="true"]{background:var(--sunken);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.side-toggle .ic{width:17px;height:17px}
.update-pill{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 11px;border-radius:999px;background:var(--surface);border:1px solid var(--line);color:var(--steel);font-size:11.5px;white-space:nowrap;transition:border-color .14s ease,color .14s ease,background .14s ease}
.update-pill:hover{border-color:var(--line-2);color:var(--ink)}
.update-dot{width:6px;height:6px;border-radius:50%;background:var(--update-dot);flex:0 0 6px}
.tb-win{display:flex;gap:2px}
.winbtn{width:32px;height:28px;border-radius:6px;display:grid;place-items:center;color:var(--steel)}
.winbtn:hover{background:var(--sunken);color:var(--ink)}
.winbtn.close:hover{background:var(--red);color:#fff}

/* D1：浅色顶栏 + 居中胶囊（未选中透明，hover 白底，选中墨黑胶囊） */
.topbar-light{background:var(--canvas);border-bottom:1px solid var(--line)}
.topbar-light .topnav{gap:4px}
.nav-pill{
  height:30px;padding:0 14px;border-radius:999px;font-size:12.5px;font-weight:500;color:var(--steel);
  white-space:nowrap;transition:background .14s ease,color .14s ease,box-shadow .14s ease;
}
.nav-pill:hover{background:var(--surface);color:var(--ink);box-shadow:var(--shadow-seg)}
.nav-pill.is-active{background:var(--pill-active-bg);color:var(--pill-active-fg);font-weight:600;box-shadow:0 1px 2px rgba(20,20,22,.16)}
.nav-pill.is-active:hover{background:var(--pill-active-bg);color:var(--pill-active-fg)}

/* D2：深色顶栏 + 居中菜单文字（选中白色胶囊 + 深色字） */
.topbar-dark{background:#141416;border-bottom:1px solid #232427}
.topbar-dark .tb-name{color:#ECEDEF}
.topbar-dark .side-toggle{color:#C9CBCF}
.topbar-dark .side-toggle:hover{background:rgba(255,255,255,.08);color:#FFFFFF}
.topbar-dark .side-toggle[aria-pressed="true"]{background:rgba(255,255,255,.12);color:#FFFFFF}
.topbar-dark .update-pill{background:rgba(255,255,255,.08);border-color:transparent;color:#E6E7E9}
.topbar-dark .update-pill:hover{background:rgba(255,255,255,.13);color:#FFFFFF}
.topbar-dark .winbtn{color:#C9CBCF}
.topbar-dark .winbtn:hover{background:rgba(255,255,255,.1);color:#FFFFFF}
.topbar-dark .winbtn.close:hover{background:#B3261E;color:#FFFFFF}
.topbar-dark .topnav{gap:4px}
.menu-item{
  height:32px;padding:0 14px;border-radius:999px;font-size:12.5px;font-weight:500;color:rgba(236,237,239,.76);
  white-space:nowrap;transition:background .14s ease,color .14s ease;
}
.menu-item:hover{background:rgba(255,255,255,.08);color:#FFFFFF}
.menu-item.is-active{background:#F2F2F3;color:#141416;font-weight:600}
.menu-item.is-active:hover{background:#FFFFFF;color:#141416}
html[data-navpill="jade"] .topbar-dark .menu-item.is-active{background:var(--jade);color:#FFFFFF}

/* ============ 240px 左侧栏（?nav=side） ============ */
.rail{
  width:var(--rail-w);flex:0 0 var(--rail-w);min-height:0;display:flex;flex-direction:column;
  background:var(--surface);border-right:1px solid var(--line);padding:14px 10px 10px;
}
html[data-nav="top"] .rail{display:none}
html[data-nav="side"] .topnav{display:none}
.rail-label{font-size:11px;font-weight:500;color:var(--steel);letter-spacing:.05em;padding:0 10px 8px}
.rail-nav{display:flex;flex-direction:column;gap:2px}
.rail-nav .navi{display:flex;align-items:center;gap:10px;width:100%;height:36px;padding:0 10px;border-radius:9px;color:var(--steel);font-size:13px;text-align:left}
.rail-nav .navi .ic{width:17px;height:17px}
.rail-nav .navi:hover{background:var(--sunken);color:var(--ink)}
.rail-nav .navi.is-active{background:var(--accent-soft);color:var(--accent-ink);font-weight:500}
.rail-nav .navi.is-active:hover{background:var(--accent-hover);color:var(--accent-ink)}
.rail-bottom{margin-top:auto;display:flex;flex-direction:column;gap:2px}
.rail-divider{height:1px;background:var(--line);margin:8px 2px}
.rail-settings{display:flex;align-items:center;gap:10px;width:100%;height:36px;padding:0 10px;border-radius:9px;color:var(--steel);font-size:13px;text-align:left}
.rail-settings .ic{width:17px;height:17px}
.rail-settings:hover{background:var(--sunken);color:var(--ink)}
.rail-foot{display:flex;align-items:center;gap:7px;padding:8px 10px 2px;color:var(--muted);font-size:11px}
.rail-foot .mono{font-size:10.5px}
.rail-foot-dot{width:6px;height:6px;border-radius:50%;background:var(--jade);flex:0 0 6px}

/* ============ 页头 ============ */
.pagehead{display:flex;align-items:center;gap:16px;flex-wrap:wrap;row-gap:12px;padding-top:24px;margin-bottom:22px}
.ph-title-row{display:flex;align-items:center;gap:12px;min-width:0;flex-wrap:wrap}
.ph-title{font-size:24px;line-height:32px;font-weight:650;letter-spacing:-.012em;margin:0;color:var(--ink);white-space:nowrap}
.ph-cur{
  display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;
  max-width:min(360px,50vw);background:var(--accent-soft);color:var(--accent-ink);
  font-size:11.5px;font-weight:500;white-space:nowrap;
}
.ph-cur b{font-family:var(--mono);font-size:11px;font-weight:600}
.ph-cur span{overflow:hidden;text-overflow:ellipsis;color:var(--steel);font-weight:400}
.ph-cur .ic{opacity:.7;width:12px;height:12px}
.ph-acts{display:flex;align-items:center;gap:10px;margin-left:auto;flex:0 0 auto}
.grpctl{display:inline-flex;align-items:center;gap:6px}
.grpctl-label{color:var(--steel);font-size:11.5px;white-space:nowrap}

/* ============ 工具条 / 控件 ============ */
.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;row-gap:8px;margin-bottom:14px}
.search{
  display:flex;align-items:center;gap:7px;height:32px;padding:0 11px;background:var(--surface);
  border:1px solid var(--line);border-radius:var(--r-md);flex:0 1 320px;min-width:200px;transition:border-color .14s ease,box-shadow .14s ease;
}
.search:hover{border-color:var(--line-2)}
.search:focus-within{border-color:var(--accent-line);box-shadow:0 0 0 3px var(--accent-hover)}
.search input{border:0;outline:0;background:none;width:100%;font-size:13px;color:var(--ink)}
.search input::placeholder{color:var(--muted)}
.search .ic{stroke:var(--steel);width:14px;height:14px}
.seg{display:flex;background:var(--sunken);border-radius:var(--r-md);padding:2px;gap:2px}
.seg button{height:28px;padding:0 10px;border-radius:7px;font-size:12.5px;color:var(--steel);white-space:nowrap;display:inline-flex;align-items:center;gap:5px}
.seg button:hover{color:var(--ink)}
.seg button[aria-pressed="true"],.seg button[aria-selected="true"]{background:var(--seg-active);color:var(--ink);font-weight:600;box-shadow:var(--shadow-seg)}
.seg .n{font-family:var(--mono);font-size:10.5px;color:var(--steel)}
.seg button[aria-pressed="true"] .n,.seg button[aria-selected="true"] .n{color:var(--steel)}
.toggle{display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 10px;border-radius:var(--r-md);font-size:12.5px;color:var(--steel);white-space:nowrap}
.toggle:hover{background:var(--sunken);color:var(--ink)}
.sw{width:30px;height:17px;border-radius:999px;background:var(--line-2);position:relative;flex:0 0 30px}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(20,20,22,.18)}
.sw[aria-checked="true"]{background:var(--jade)}
.sw[aria-checked="true"]::after{transform:translateX(13px)}
.btn{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;
  border-radius:var(--r-md);border:1px solid var(--line);background:var(--surface);font-size:12.5px;white-space:nowrap;color:var(--ink);
}
.btn:hover{border-color:var(--line-2);background:var(--raised)}
.btn.ghost{border-color:transparent;background:transparent;color:var(--steel)}
.btn.ghost:hover{background:var(--sunken);color:var(--ink)}
.btn.sm{height:30px;padding:0 10px;font-size:12px}
.btn.icon{width:32px;height:32px;padding:0;flex:0 0 32px}

/* ============ 最近改动：分组列表 ============ */
.scroll{flex:1;min-height:0;overflow-y:auto;padding-bottom:24px}
.thead{display:grid;align-items:center;gap:12px;height:30px;padding:0 16px;color:var(--steel);font-size:11.5px;font-weight:500;border-bottom:1px solid var(--line);margin-bottom:10px}
.thead-er,.rrow{grid-template-columns:26px minmax(0,1fr) 200px 44px 76px}
.thead-er > div:nth-child(4),.thead-er > div:last-child{text-align:right}
.grp{margin-bottom:18px}
.gh{display:flex;align-items:center;gap:10px;height:26px;margin:0 0 6px;color:var(--steel);font-size:12px;font-weight:600}
.gh .ln{flex:1;height:1px;background:var(--line)}
.gh .gh-count{font-family:var(--mono);font-size:10.5px;font-weight:400;color:var(--steel)}
.gh .gh-arrow{width:14px;text-align:center;font-size:10px;color:var(--steel);flex:0 0 14px}
.gh.gh-fold{cursor:pointer;user-select:none;border-radius:6px;padding:2px 4px;margin:-2px -4px 4px}
.gh.gh-fold:hover{background:var(--sunken)}
.grp-body{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);overflow:hidden;box-shadow:var(--shadow-card)}
.rrow{
  display:grid;align-items:center;gap:12px;position:relative;height:var(--row-h);padding:0 16px;
  border-bottom:1px solid var(--line-row);cursor:pointer;transition:background .14s ease,box-shadow .14s ease;
}
.rrow:last-child{border-bottom:0}
.rrow:hover,.rrow.is-hover{background:var(--surface);box-shadow:inset 0 0 0 1px var(--line-2),var(--shadow-row);z-index:1}
.rrow[aria-selected="true"]{background:var(--accent-soft)}
.rrow[aria-selected="true"] .rname{color:var(--accent-ink)}
.rname{font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}
.rnote{font-size:11.5px;color:var(--steel);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}
.rnote.is-empty{color:var(--steel)}
.rproj{display:inline-flex;align-items:center;gap:6px;color:var(--steel);font-size:12px;min-width:0;max-width:100%}
.rproj span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rproj .cur-badge{overflow:visible}
.rtime{color:var(--steel);font-size:11.5px;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rrow > .kind{justify-self:end}
.avatar{width:20px;height:20px;flex:0 0 20px;border-radius:5px;background:var(--sunken);color:var(--steel);display:grid;place-items:center;font-size:10px;font-weight:500}
.cur-badge{display:inline-flex;align-items:center;height:15px;padding:0 5px;border-radius:4px;background:var(--accent-soft);color:var(--accent-ink);font-size:9.5px;font-weight:500;flex:0 0 auto}
.mark{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;flex:0 0 26px;border-radius:50%;padding:0;font-size:0;font-weight:600;white-space:nowrap}
.mark svg{width:15px;height:15px;display:block}
.mark.main{background:var(--mark-main-bg);color:var(--mark-main);border:1px solid var(--mark-main-line)}
.mark.key{background:var(--mark-key-bg);color:var(--mark-key);border:1px solid var(--mark-key-line)}
.mark.test{background:var(--mark-test-bg);color:var(--mark-test);border:1px solid var(--mark-test-line)}
.mark.none{color:var(--muted);border:1px solid transparent;background:transparent}
.kind{font-family:var(--mono);font-size:10px;padding:1px 5px;border-radius:4px;letter-spacing:.02em}
.kind.AE{background:var(--kind-ae-bg);color:var(--kind-ae-fg)}
.kind.PR{background:var(--kind-pr-bg);color:var(--kind-pr-fg)}
.kind.C4D{background:var(--kind-c4d-bg);color:var(--kind-c4d-fg)}
.kind.BL{background:var(--kind-bl-bg);color:var(--kind-bl-fg)}
.cell-ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--steel);font-family:var(--mono);font-size:11px}
.stream-end{display:flex;align-items:center;gap:6px;justify-content:center;color:var(--steel);font-size:11.5px;padding:12px 0 2px}

/* ============ 项目详情 ============ */
.phead{padding-top:24px;margin-bottom:20px}
.phead-main{display:flex;align-items:flex-start;gap:14px;flex-wrap:nowrap}
.phead-icon{width:48px;height:48px;flex:0 0 48px;border-radius:12px;background:var(--sunken);color:var(--ink);display:grid;place-items:center;font-size:18px;font-weight:650;margin-top:2px}
.phead-txt{min-width:0;flex:1;display:flex;flex-direction:column;gap:4px;padding-top:2px}
.phead-name{font-size:26px;line-height:34px;font-weight:650;letter-spacing:-.015em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}
.phead-id{color:var(--steel);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.phead-id .mono{font-size:11.5px}
.phead-right{display:flex;align-items:flex-start;flex:0 0 auto;padding-top:4px}
.phead-tools{display:flex;align-items:center;gap:8px}
.phead-switch{display:inline-flex;align-items:center;gap:8px;color:var(--steel);font-size:11.5px;white-space:nowrap}
.phead-switch select{height:32px;width:auto;max-width:240px;border:1px solid var(--line);border-radius:var(--r-md);background:var(--surface);padding:0 9px;font-size:12px;color:var(--ink)}
.phead-switch select:hover{border-color:var(--line-2)}
.phead-tools .btn.icon{color:var(--steel)}
.phead-tools .btn.icon:hover{color:var(--ink)}
.phead-chips{
  display:flex;align-items:stretch;height:54px;margin-top:20px;background:var(--surface);border:1px solid var(--line);
  border-radius:var(--r-lg);box-shadow:var(--shadow-card);overflow-x:auto;scrollbar-width:none;
}
.phead-chips::-webkit-scrollbar{display:none}
.phead-chip{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 14px;color:var(--steel);font-size:11.5px;white-space:nowrap;flex:1 1 0;min-width:max-content}
.phead-chip + .phead-chip{border-left:1px solid var(--line)}
.phead-chip b{color:var(--ink);font-weight:600;font-size:13px;font-variant-numeric:tabular-nums}
.phead-chip.mono b{font-family:var(--mono);font-size:12px}
.secbar{display:flex;align-items:center;justify-content:center;margin-bottom:16px}
.secbar .seg{width:min(372px,100%);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px}
.secbar .seg button{width:100%;justify-content:center;height:30px;font-size:12.5px}
.filterrow{display:flex;align-items:center;gap:10px;margin-bottom:12px;min-height:30px}
.fchips{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;flex-wrap:wrap}
.fchip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border-radius:999px;color:var(--steel);font-size:12px;white-space:nowrap;flex:0 0 auto}
.fchip .n{font-family:var(--mono);font-size:10px;color:var(--steel);min-width:1.2em;text-align:right}
.fchip:hover{background:var(--sunken);color:var(--ink)}
.fchip.is-on{background:var(--ink);color:var(--canvas);font-weight:600}
.fchip.is-on .n{color:var(--canvas);opacity:.72}
.filterrow .search{flex:0 1 280px;min-width:180px;margin-left:auto;height:32px}
.pagebody{flex:1;min-height:0;overflow-y:auto;padding-bottom:24px}
.dtable-scroll{overflow-x:auto;overflow-y:hidden;max-width:100%;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
.dtable-scroll .thead-eng,.dtable-scroll .erow{min-width:600px}
.dtable-scroll .grp-body{overflow:visible}
.thead-eng,.erow{grid-template-columns:26px minmax(0,1.5fr) 44px minmax(120px,1fr) 76px 68px}
.thead-eng > div:nth-last-child(-n+2){text-align:right}
.dgroup{margin-bottom:18px}
.erow{display:grid;align-items:center;gap:12px;height:var(--row-h);padding:0 16px;border-bottom:1px solid var(--line-row);cursor:pointer;position:relative;transition:background .14s ease,box-shadow .14s ease}
.erow:last-child{border-bottom:0}
.erow:hover{background:var(--surface);box-shadow:inset 0 0 0 1px var(--line-2),var(--shadow-row);z-index:1}
.erow[aria-selected="true"]{background:var(--accent-soft)}
.erow[aria-selected="true"] .rname{color:var(--accent-ink)}
.erow > div:last-child{justify-self:end}
.mod{color:var(--steel);font-size:11.5px;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.size{color:var(--steel);font-family:var(--mono);font-size:11px;text-align:right;white-space:nowrap}
.r{text-align:right}
@media (max-width:980px){
  .phead-main{flex-wrap:wrap}
  .phead-right{width:100%;padding-top:0}
}
`;

function doc(concept) {
  const isD2 = concept === 'd2';
  const file = isD2 ? 'd2-dark-bar.html' : 'd1-pill-tabs.html';
  const title = isD2
    ? '项目规范助手 · RC21 D2（深色顶栏）'
    : '项目规范助手 · RC21 D1（标题栏胶囊）';
  const conceptNote = isD2
    ? 'RC21 第三轮 D2：56px 深色单行顶栏 + 居中四个菜单 + 浅色左侧栏'
    : 'RC21 第三轮 D1：56px 浅色单行顶栏 + 居中四枚胶囊 + 浅色左侧栏';
  const bar = isD2 ? topbarD2() : topbarD1();

  return `<!DOCTYPE html>
<html lang="zh-CN" data-page="recent" data-theme="light" data-nav="top" data-navpill="white" data-concept="${concept}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<!-- ${conceptNote} · 静态稿；?page=recent|detail &amp; ?theme=light|dark &amp; ?nav=top|side -->
<link rel="stylesheet" href="../../app/renderer/fonts.css">
<script>
(function(){
  var q = new URLSearchParams(location.search);
  var page = q.get('page') === 'detail' ? 'detail' : 'recent';
  var theme = q.get('theme') === 'dark' ? 'dark' : 'light';
  var nav = q.get('nav') === 'side' ? 'side' : 'top';
  var navpill = q.get('navpill') === 'jade' ? 'jade' : 'white';
  var html = document.documentElement;
  html.setAttribute('data-page', page);
  html.setAttribute('data-theme', theme);
  html.setAttribute('data-nav', nav);
  html.setAttribute('data-navpill', navpill);
  document.title = document.title + (page === 'detail' ? ' · 项目详情' : ' · 最近改动')
    + (theme === 'dark' ? ' · 深色' : '') + (nav === 'side' ? ' · 侧栏' : '');
})();
</script>
<style>${CSS}</style>
</head>
<body>
<div class="app">
${bar}
<div class="shell">
${rail()}
<main class="appbody">
${recentPage()}
${detailPage()}
</main>
</div>
</div>
<script>
(function(){
  var html = document.documentElement;
  var page = html.getAttribute('data-page');
  var nav = html.getAttribute('data-nav');

  document.querySelectorAll('[data-nav]').forEach(function(el){
    if (el.getAttribute('data-nav') === page) {
      el.classList.add('is-active');
      el.setAttribute('aria-current', 'page');
    }
  });

  var toggle = document.getElementById('side-toggle');
  if (toggle) {
    toggle.setAttribute('aria-pressed', nav === 'side' ? 'true' : 'false');
    toggle.title = nav === 'side' ? '切换到顶部导航' : '切换到左侧栏导航';
    toggle.addEventListener('click', function(){
      var q = new URLSearchParams(location.search);
      if (nav === 'side') q.delete('nav'); else q.set('nav', 'side');
      location.search = q.toString();
    });
  }

  document.querySelectorAll('[data-page-target]').forEach(function(el){
    el.addEventListener('click', function(){
      var q = new URLSearchParams(location.search);
      q.set('page', el.getAttribute('data-page-target'));
      location.search = q.toString();
    });
  });
})();
</script>
</body>
</html>
`;
}

fs.writeFileSync(path.join(OUT_DIR, 'd1-pill-tabs.html'), doc('d1'), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'd2-dark-bar.html'), doc('d2'), 'utf8');
console.log('built: d1-pill-tabs.html, d2-dark-bar.html');
