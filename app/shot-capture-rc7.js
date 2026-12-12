'use strict';

/* shot-capture-rc7.js — RC7 视觉体系验收（slate + jade，依据 app/design/design.md）。
 *
 * 由 run-rc7-shots.js 启动一次真实 Electron：
 *   1) 老用户配置（有根目录、firstRunCompleted=true、无 onboardingCompleted）
 *      → 引导四步：纸色画布、白卡、细进度、无暗色遮罩、无侧栏。
 *   2) 完成引导后验收主界面：
 *      侧栏 4 项、最近改动列对齐 / 分组配色 / 表头 36px、
 *      全部项目卡片无左色条、项目详情头部 ≤200px、产出分类按钮、
 *      检查器 380px 可拖拽、设置页。
 *
 * 报告与截图写入 PST_CAPTURE_DIR（screenshots/v3.0-rc7）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc7-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const js = code => win.webContents.executeJavaScript(code);
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 15000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(150);
    }
    return false;
  };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return false;e.click();return true;})()');
  const textOf = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?e.textContent:"";})()');
  const css = (sel, prop) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?getComputedStyle(e).' + prop + ':"";})()');
  const rect = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var r=e.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height};})()');
  const shot = async name => {
    // 交付截图不带提示气泡
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };

  const PAPER = 'rgb(246, 246, 243)';
  const WHITE = 'rgb(255, 255, 255)';
  const JADE = 'rgb(15, 118, 110)';
  const AMBER = 'rgb(217, 119, 6)';
  const BLUE = 'rgb(37, 99, 235)';
  const MUTED = 'rgb(138, 143, 152)';

  fs.mkdirSync(dir, { recursive: true });
  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.7', '运行版本为 3.0.0-rc.7', await js('window.__pst.stateVersion()'));

  /* ---------------- 一、引导：浅色整窗 + 居中白卡 ---------------- */
  const shown = await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 12000);
  check(shown, '老用户升级后显示引导');
  check((await js('window.__pst.onboardingCompleted()')) === false, '升级前 onboardingCompleted=false');

  const overlay = await js('(function(){var o=document.querySelector(".ob-overlay:not([hidden])");if(!o)return null;var s=getComputedStyle(o);var r=o.getBoundingClientRect();var c=document.querySelector(".ob-card[data-ob-step]");var cr=c?c.getBoundingClientRect():null;return {bg:s.backgroundColor,blur:s.backdropFilter||s.webkitBackdropFilter||"none",top:r.top,height:r.height,card:cr?{top:cr.top,height:cr.height,width:cr.width,left:cr.left}:null};})()');
  check(!!overlay && overlay.bg === PAPER, '引导画布为纸色 #F6F6F3，无暗色遮罩', overlay && overlay.bg);
  check(!!overlay && overlay.blur === 'none', '引导不使用背景模糊', overlay && overlay.blur);
  check(!!overlay && overlay.top === 44, '引导内容位于 44px 标题栏之下，铺满整窗', overlay && overlay.top + ' / ' + Math.round(overlay.height));
  check(await js('getComputedStyle(document.querySelector(".sidebar")).display === "none"'), '引导期间不显示侧边栏');
  check(await js('!!document.getElementById("main").inert'), '引导期间主界面 inert 不可操作');
  check(await js('document.querySelectorAll(".ob-dot").length === 4'), '引导显示 4 步进度');
  check((await js('document.querySelectorAll(".ob-dot.is-cur").length')) === 1, '只有当前步高亮');
  check((await textOf('.ob-progress-text')).replace(/\s/g, '') === '1/4', '右上角显示 1 / 4');
  check(!(await js('!!document.querySelector(\'[data-act="ob-back"]\')')), '第 1 步没有「上一步」');
  check(await js('!!document.querySelector(\'[data-act="ob-skip"]\')'), '右上角有「跳过」');
  check(await js('(function(){var c=document.querySelector(".ob-card");if(!c)return false;var s=getComputedStyle(c);return s.backgroundColor==="rgb(255, 255, 255)"&&s.boxShadow==="none"&&parseFloat(s.borderRadius)>=12;})()'), '引导卡片白底、1px 描边、无大阴影');
  await shot('01-onboarding-1-welcome.png');

  await click('[data-act="ob-next"]');
  check(await waitJs('!!document.querySelector(\'[data-ob-step="2"]\')', 6000), '进入引导第 2 步');
  check(await js('!!document.querySelector(\'[data-act="ob-back"]\')'), '第 2 步显示上一步');
  const prefill = await textOf('.ob-root-path');
  check(!!prefill && prefill.toLowerCase().indexOf(String(state.root || '').toLowerCase()) >= 0, '第 2 步保留并预填项目根目录', prefill);
  await shot('02-onboarding-2-root.png');

  await click('[data-act="ob-next"]');
  check(await waitJs('!!document.querySelector(\'[data-ob-step="3"]\')', 6000), '进入引导第 3 步');
  const s3 = await textOf('.ob-body');
  check(/示例项目/.test(s3) && /自己的项目/.test(s3), '第 3 步保留示例项目 / 自有目录两种选择');
  await shot('03-onboarding-3-choice.png');

  await click('[data-act="ob-next"]');
  check(await waitJs('!!document.querySelector(\'[data-ob-step="4"]\')', 6000), '进入引导第 4 步');
  await shot('04-onboarding-4-done.png');

  await click('[data-act="ob-finish"]');
  const entered = await waitJs('!document.querySelector(\'[data-ob-step]\') && !!document.querySelector(".page-recent")', 12000);
  check(entered, '完成引导后进入主界面');
  check((await js('window.__pst.onboardingCompleted()')) === true, '完成引导后持久化 onboardingCompleted');

  /* ---------------- 二、App shell / 侧栏导航 ---------------- */
  const navItems = await js('window.__pst.navItems()');
  const navKeys = (navItems || []).map(s => s.split(':')[0]);
  check(navKeys.length === 4 && ['recent', 'all', 'detail', 'settings'].every(k => navKeys.indexOf(k) >= 0),
    '侧边栏主导航为 4 项', (navItems || []).join(' | '));
  const sb = await rect('.sidebar');
  check(!!sb && Math.round(sb.width) === 240, '侧边栏固定 240px', sb && Math.round(sb.width));
  const navh = await rect('.navi');
  check(!!navh && Math.round(navh.height) === 36, '导航项高度 36px', navh && Math.round(navh.height));
  const activeNav = await js('(function(){var n=document.querySelector(".navi.is-cur");if(!n)return null;var s=getComputedStyle(n);return {bg:s.backgroundColor,color:s.color};})()');
  check(!!activeNav && activeNav.bg === 'rgb(214, 241, 236)' && activeNav.color === JADE, '选中导航 = Jade Wash 底 + Jade 文字', activeNav && (activeNav.bg + ' / ' + activeNav.color));
  const titlebar = await rect('.titlebar');
  check(!!titlebar && Math.round(titlebar.height) === 44, '标题栏高 44px', titlebar && Math.round(titlebar.height));

  /* ---------------- 三、最近改动：列对齐 + 分组配色 ---------------- */
  await click('[data-page="recent"]');
  await waitJs('!!document.querySelector(".page-recent")', 8000);

  const headH = await rect('.page-recent .thead-er');
  check(!!headH && Math.round(headH.height) === 36, '最近改动表头 36px', headH && Math.round(headH.height));
  const headSticky = await css('.page-recent .thead-er', 'position');
  check(headSticky === 'sticky', '表头 sticky', headSticky);
  const headFont = await css('.page-recent .thead-er', 'fontSize');
  check(headFont === '11px', '表头 11px', headFont);

  const colAlign = await js('(function(){' +
    'var h=document.querySelector(".page-recent .thead-er");var r=document.querySelector(".page-recent .erow");' +
    'if(!h||!r)return null;var hs=h.children,rs=r.children;var out=[];' +
    'for(var i=0;i<hs.length&&i<rs.length;i++){var a=hs[i].getBoundingClientRect(),b=rs[i].getBoundingClientRect();out.push({i:i,dx:Math.round(b.left-a.left),align:getComputedStyle(rs[i]).textAlign});}' +
    'return out;})()');
  const aligned = Array.isArray(colAlign) && colAlign.every(c => Math.abs(c.dx) <= 1) && colAlign.every(c => c.align === 'left' || c.align === 'start');
  check(aligned, '最近改动各列左对齐且与表头同一竖线', JSON.stringify(colAlign));

  const rowH = await rect('.page-recent .erow');
  check(!!rowH && rowH.height >= 44 && rowH.height <= 56, '工程行高度在 44–56px 之间', rowH && Math.round(rowH.height));
  const nameFont = await css('.page-recent .row-name', 'fontSize');
  const nameWeight = await css('.page-recent .row-name', 'fontWeight');
  check((nameFont === '15px' || nameFont === '16px') && nameWeight === '600', '工程名 15–16px / 600', nameFont + ' / ' + nameWeight);
  const timeFont = await css('.page-recent .erow .c-time', 'fontFamily');
  check(/mono|Consolas|Cascadia|JetBrains|Geist/i.test(timeFont), '时间列使用等宽字体', timeFont);
  const tabular = await css('.page-recent .c-time', 'fontVariantNumeric');
  check(/tabular/.test(tabular), '时间列 tabular 数字', tabular);

  const groupColors = await js('(function(){var out={};["today","yesterday","week","older"].forEach(function(k){var t=document.querySelector(".gh-"+k+" .gh-t");var n=document.querySelector(".gh-"+k+" .gh-n");if(t)out[k]={title:getComputedStyle(t).color,pill:getComputedStyle(n).backgroundColor};});return out;})()');
  check(!!groupColors.today && groupColors.today.title === JADE, '今天分组标题 = Jade', groupColors.today && groupColors.today.title);
  check(!!groupColors.yesterday && groupColors.yesterday.title === AMBER, '昨天分组标题 = 琥珀', groupColors.yesterday && groupColors.yesterday.title);
  check(!!groupColors.week && groupColors.week.title === BLUE, '本周分组标题 = 蓝', groupColors.week && groupColors.week.title);
  check(!!groupColors.older && groupColors.older.title === MUTED, '更早分组标题 = 弱化灰', groupColors.older && groupColors.older.title);
  const pillsWash = !!groupColors.today && groupColors.today.pill !== 'rgba(0, 0, 0, 0)' && groupColors.today.pill !== groupColors.today.title;
  check(pillsWash, '分组数量使用同色系 wash 胶囊', groupColors.today && groupColors.today.pill);

  const starChip = await js('(function(){var a=document.querySelector(".page-recent .mark-main");var k=document.querySelector(".page-recent .mark-key");var t=document.querySelector(".page-recent .mark-test");return {main:a?getComputedStyle(a).backgroundColor:null,key:k?getComputedStyle(k).backgroundColor:null,test:t?getComputedStyle(t).backgroundColor:null,radius:a?getComputedStyle(a).borderRadius:null,height:a?getComputedStyle(a).height:null};})()');
  check(starChip.main === 'rgb(251, 238, 219)' && starChip.key === 'rgb(219, 234, 254)', '星级 chip 使用琥珀 / 蓝 wash', JSON.stringify(starChip));

  await js('(function(){var gs=document.querySelectorAll(".page-recent .grp");var sc=document.querySelector(".page-recent .scrollarea");if(gs[1]&&sc){sc.scrollTop += gs[1].getBoundingClientRect().top - sc.getBoundingClientRect().top - 52;}return true;})()');
  await sleep(250);
  await shot('05-recent-groups.png');

  /* ---------------- 四、全部项目卡片 ---------------- */
  await click('[data-page="all"]');
  await waitJs('!!document.querySelector(".page-wall")', 8000);
  await js('window.__pst.apply({ page: "all", wallMode: "cards" })');
  await waitJs('!!document.querySelector(".wcard")', 8000);
  const card = await js('(function(){var c=document.querySelector(".wcard:not(.is-active)");if(!c)return null;var s=getComputedStyle(c),b=getComputedStyle(c,"::before");return {bg:s.backgroundColor,border:s.borderTopWidth+" "+s.borderTopColor,radius:s.borderRadius,pad:s.padding,"before":b.content,beforeW:b.width};})()');
  check(!!card && card.bg === WHITE && card.border === '1px rgb(226, 226, 220)', '项目卡片白底 + 1px hairline', card && card.border);
  check(!!card && card.radius === '12px' && card.pad === '20px', '项目卡片 12px 圆角 / 20px 内边距', card && (card.radius + ' / ' + card.pad));
  check(!!card && (card['before'] === 'none' || card.beforeW === 'auto'), '卡片没有左侧彩色竖条', card && (card['before'] + ' / ' + card.beforeW));
  const activeCard = await js('(function(){var c=document.querySelector(".wcard.is-active");if(!c)return null;var s=getComputedStyle(c);return {border:s.borderTopColor,badge:!!c.querySelector(".badge-active")};})()');
  check(!!activeCard && activeCard.border === JADE && activeCard.badge, '当前激活卡片为 Jade 描边 + Jade 胶囊', activeCard && activeCard.border);
  const cardName = await css('.wcard-name', 'fontSize');
  check(cardName === '16px', '卡片项目名 16px', cardName);
  const cardGroups = await js('(function(){var out={};["today","yesterday","week","older"].forEach(function(k){var t=document.querySelector(".wall-cards-wrap .gh-"+k+" .gh-t");if(t)out[k]=getComputedStyle(t).color;});return out;})()');
  check(!!cardGroups.today && cardGroups.today === JADE, '卡片分组标题沿用配色（今天 Jade）', cardGroups.today);
  await shot('06-all-cards.png');

  /* ---------------- 五、项目详情头部 ≤200px ---------------- */
  const firstProj = state.projects && state.projects[0];
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: firstProj.path, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .phead-name")', 8000);
  const phead = await rect('.phead');
  check(!!phead && phead.height <= 200, '项目详情头部高度 ≤ 200px', phead && Math.round(phead.height));
  const pheadRows = await js('(function(){var p=document.querySelector(".phead");if(!p)return null;return {path:!!document.querySelector(".phead-path.mono"),stats:!!document.querySelector(".phead-statline"),seg:!!document.querySelector(".phead-row4 .segseg"),search:!!document.querySelector(".phead-row4 .searchbox")};})()');
  check(!!pheadRows && pheadRows.path && pheadRows.stats && pheadRows.seg && pheadRows.search, '详情头部四行齐备（名称 / 路径 / 统计 / 分段 + 搜索）', JSON.stringify(pheadRows));
  const headTop = await js('(function(){var s=document.querySelector(".phead-row4 .segseg");var q=document.querySelector(".phead-row4 .searchbox");if(!s||!q)return null;return Math.abs(s.getBoundingClientRect().top-q.getBoundingClientRect().top);})()');
  check(typeof headTop === 'number' && headTop <= 2, '分段与搜索在同一行', headTop);
  check(await js('!!document.querySelector("#detail-proj-switch option") && document.querySelectorAll("#detail-proj-switch option").length === ' + (state.projects || []).length), '项目详情可切换全部项目');
  await shot('07-detail.png');

  /* 产出分类按钮 */
  await js('window.__pst.apply({ page: "detail", detailPath: ' + JSON.stringify(firstProj.path) + ', detailView: "out" })');
  await waitJs('!!document.querySelector(".ocat-tab")', 8000);
  const tab = await js('(function(){var t=document.querySelector(".ocat-tab");if(!t)return null;var s=getComputedStyle(t);return {h:s.height,r:s.borderRadius};})()');
  check(!!tab && tab.h === '32px' && tab.r === '8px', '产出分类按钮 32px / 8px 圆角', tab && (tab.h + ' / ' + tab.r));
  await click('[data-ocat="DRAFT"]');
  await sleep(250);
  const onTab = await js('(function(){var t=document.querySelector(".ocat-tab.is-on");if(!t)return null;return {bg:getComputedStyle(t).backgroundColor,color:getComputedStyle(t).color};})()');
  check(!!onTab && onTab.bg === JADE && onTab.color === WHITE, '产出分类选中 = Jade', onTab && (onTab.bg + ' / ' + onTab.color));
  check(await js('!!document.querySelector(".page-detail .thead-out") && !!document.querySelector(".page-detail .orow")'), '产出列表为表头 + 分隔线行');
  const outAlign = await js('(function(){var h=document.querySelector(".page-detail .thead-out .o-name");var r=document.querySelector(".page-detail .orow .omain");var rw=document.querySelector(".page-detail .orow");if(!h||!r||!rw)return null;return {dx:Math.round(r.getBoundingClientRect().left-h.getBoundingClientRect().left),border:getComputedStyle(rw).borderBottomWidth};})()');
  check(!!outAlign && Math.abs(outAlign.dx) <= 1 && outAlign.border === '1px', '产出列与表头对齐、行间 1px 分隔线', JSON.stringify(outAlign));
  await shot('08-outputs.png');

  /* ---------------- 六、检查器 380px 可拖拽 ---------------- */
  await js('window.__pst.apply({ page: "recent" })');
  const markedKey = await js('window.__pst.markedRecentKey()');
  if (markedKey) {
    await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: markedKey }) + ')');
    await waitJs('!!document.getElementById("inspector")', 8000);
    const inspW = await js('document.getElementById("inspector").getBoundingClientRect().width');
    check(Math.round(inspW) === 380, '检查器默认宽度 380px', Math.round(inspW));
    const inspBg = await css('#inspector', 'backgroundColor');
    check(inspBg === WHITE, '检查器为白色表面', inspBg);
    const inspCols = await js('(function(){var n=document.querySelector(".page-recent.has-insp .erow .row-name");var p=document.querySelector(".page-recent.has-insp .c-proj");return {name:n?Math.round(n.getBoundingClientRect().width):0,projHidden:!p||getComputedStyle(p).display==="none"};})()');
    check(!!inspCols && inspCols.name >= 150 && inspCols.projHidden, '检查器打开时工程名仍有足够宽度', JSON.stringify(inspCols));
    await shot('09-inspector.png');
    await js('(function(){var s=document.getElementById("insp-split");var r=s.getBoundingClientRect();var x=r.left+3;function ev(t,cx){s.dispatchEvent(new PointerEvent(t,{bubbles:true,clientX:cx,pointerId:1}));}ev("pointerdown",x);ev("pointermove",x-140);ev("pointerup",x-140);return true;})()');
    await sleep(700);
    const wide = await js('document.getElementById("inspector").getBoundingClientRect().width');
    check(wide > inspW + 80, '拖动分隔条可加宽检查器', Math.round(inspW) + ' -> ' + Math.round(wide));
    await js('(function(){var s=document.getElementById("insp-split");s.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));return true;})()');
    await sleep(400);
    const reset = await js('document.getElementById("inspector").getBoundingClientRect().width');
    check(Math.round(reset) === 380, '双击分隔条恢复 380px', Math.round(reset));
  } else {
    check(false, '检查器默认宽度 380px', '示例数据中没有带标记的工程');
  }

  /* ---------------- 七、设置 ---------------- */
  await click('[data-page="settings"]');
  await waitJs('!!document.querySelector(".page-settings")', 8000);
  check(await js('document.querySelectorAll(".setnav-i").length === 5'), '设置左侧保留 5 个分项');
  const settingsCard = await js('(function(){var c=document.querySelector(".page-settings .card");if(!c)return null;var s=getComputedStyle(c);return {bg:s.backgroundColor,r:s.borderRadius,border:s.borderTopWidth+" "+s.borderTopColor};})()');
  check(!!settingsCard && settingsCard.bg === WHITE && settingsCard.r === '12px', '设置面板为白卡 / 12px 圆角', settingsCard && settingsCard.r);
  await shot('10-settings.png');

  /* ---------------- 八、侧栏 4 项逐一切换 ---------------- */
  let navAllOk = true;
  const navTargets = [
    ['recent', '.page-recent'],
    ['all', '.page-wall'],
    ['detail', '.page-detail'],
    ['settings', '.page-settings']
  ];
  for (const [key, sel] of navTargets) {
    const clicked = await click('[data-page="' + key + '"]');
    const shownNow = await waitJs('!!document.querySelector(' + JSON.stringify(sel) + ')', 10000);
    if (!(clicked && shownNow)) navAllOk = false;
  }
  check(navAllOk, '侧边栏 4 项均可切换并显示对应页面');

  /* ---------------- 九、设计变量抽查 ---------------- */
  const tokens = await js('(function(){var s=getComputedStyle(document.documentElement);return {bg:s.getPropertyValue("--bg").trim(),jade:s.getPropertyValue("--jade").trim(),amber:s.getPropertyValue("--amber").trim(),blue:s.getPropertyValue("--blue").trim(),line:s.getPropertyValue("--line").trim()};})()');
  check(tokens.bg === '#F6F6F3' && tokens.jade === '#0F766E' && tokens.amber === '#D97706' && tokens.blue === '#2563EB' && tokens.line === '#E2E2DC',
    '设计变量与 design.md 一致', JSON.stringify(tokens));

  const failed = checks.filter(c => !c.pass);
  console.log('[rc7-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, 'rc7-shots-report.json'), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
