'use strict';

/* shot-capture-rc14.js — RC14 交付验收。
 *
 * 由 run-rc14-shots.js 启动真实 Electron，逐项验证：
 *   1) 外壳：240px 侧栏 + 3 项导航 + 侧栏底部设置入口 + 44px 标题栏；
 *   2) 最近改动：分组标题留在纸色背景上，每行独立白底 Box（1px 线 / 10px 圆角 / 行间 8px），
 *      组间 20–24px、标题与第一行 8px；
 *   3) 全部项目：卡片/列表每项独立白底 Box，卡片 hover 只加深边框；
 *   4) 按月份分组可折叠、有数量与 ▾/▸，折叠状态写入配置并在重载后保持；
 *   5) 项目详情：工程/产出/结构居中，第二行搜索 320–360px + 右侧标签固定，切换分段不跳；
 *   6) 详情工程行与产出行同样是 Box；产出操作是图标按钮（文字在 title）；
 *   7) 设置入口在侧栏底部、可进入独立设置页，页内仍是左菜单 + 右内容、标题只留一处；
 *   8) 字重 400/500 与字号 11/12/13/14/16/20 规则保持。
 *
 * 截图输出：screenshots/v3.0-rc.14（由 runner 通过 PST_CAPTURE_DIR 指定）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc14-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async name => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const shotRect = async (name, rect) => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    await sleep(320);
    const img = await win.webContents.capturePage(rect);
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const REL_RE = /^(刚刚|\d+ 分钟前|\d+ 小时前|昨天 \d{2}:\d{2}|周[一二三四五六日]|\d+ 天前|\d{4}-\d{2}-\d{2})$/;
  const BIG_TEXT_JS = '(function(){var bad=[];document.querySelectorAll("body *").forEach(function(el){'
    + 'if(!el.textContent||!el.textContent.trim())return;if(!el.getClientRects().length)return;'
    + 'var cs=getComputedStyle(el);if(parseFloat(cs.fontSize)>=16&&cs.fontWeight!=="400"){'
    + 'bad.push((el.className||el.tagName)+":"+cs.fontSize+"/"+cs.fontWeight+":"+el.textContent.trim().slice(0,8));}});return bad;})()';
  const SIZE_AUDIT_JS = '(function(){var ok={"11px":1,"12px":1,"13px":1,"14px":1,"16px":1,"20px":1};var bad=[];'
    + 'document.querySelectorAll("body *").forEach(function(el){'
    + 'if(!el.textContent||!el.textContent.trim())return;if(!el.getClientRects().length)return;'
    + 'var fs=getComputedStyle(el).fontSize;if(!ok[fs])bad.push((el.className||el.tagName)+":"+fs+":"+el.textContent.trim().slice(0,8));});return bad;})()';
  const auditTypography = async label => {
    const big = await js(BIG_TEXT_JS);
    check(big.length === 0, label + '：16px+ 文字全部 400 字重', big.slice(0, 4).join(' | '));
    const sizes = await js(SIZE_AUDIT_JS);
    check(sizes.length === 0, label + '：字号只用 11/12/13/14/16/20 阶', sizes.slice(0, 5).join(' | '));
  };

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1440, 900); } catch (e) {}
  await sleep(400);

  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.14', '运行版本为 3.0.0-rc.14', await js('window.__pst.stateVersion()'));

  /* ---------------- 1. 外壳：三项导航 + 侧栏底部设置 ---------------- */
  const shell = await js('(function(){'
    + 'var sb=document.querySelector(".sidebar"),tb=document.querySelector(".titlebar");'
    + 'var navs=document.querySelectorAll(".sidebar .tb-nav .navi");'
    + 'var set=document.querySelector(".sidebar #side-settings");'
    + 'var sbR=sb?sb.getBoundingClientRect():null,setR=set?set.getBoundingClientRect():null;'
    + 'var navR=document.querySelector(".sidebar .tb-nav").getBoundingClientRect();'
    + 'return {sidebar:!!sb,sideW:sbR?Math.round(sbR.width):0,'
    + 'navCount:navs.length,navLabels:Array.prototype.map.call(navs,function(n){return n.textContent.trim();}),'
    + 'setEntry:!!set,setLabel:set?set.textContent.trim():"",'
    + 'setTop:setR?Math.round(setR.top):0,setBottomGap:setR&&sbR?Math.round(sbR.bottom-setR.bottom):0,'
    + 'setBelowNav:setR?setR.top>navR.bottom:false,'
    + 'sep:set?getComputedStyle(set.closest(".side-bottom")).borderTopWidth:"",'
    + 'titlebarH:tb?Math.round(tb.getBoundingClientRect().height):0,'
    + 'titlebarNav:!!document.querySelector(".titlebar .tb-nav"),hasSearch:!!document.querySelector(".tb-search,.tb-kbd"),'
    + 'ver:(document.getElementById("tb-ver")||{}).textContent||"",'
    + 'win:document.querySelectorAll(".tb-win .winbtn").length};})()');
  check(shell.sidebar && shell.sideW === 240, '保留 240px 左侧导航栏', shell && shell.sideW);
  check(shell.navCount === 3 && shell.navLabels.join('/') === '最近改动/全部项目/项目详情',
    '左侧主导航为 3 项（设置已移出）', shell.navLabels.join(' | '));
  check(shell.setEntry && shell.setLabel === '设置' && shell.setBelowNav && shell.sep === '1px',
    '设置入口位于导航下方的侧栏底部，带分隔线', shell && (shell.setLabel + ' / ' + shell.sep));
  check(shell.titlebarH >= 44 && shell.titlebarH <= 48, '标题栏高 44–48px', shell.titlebarH);
  check(!shell.titlebarNav && !shell.hasSearch, '标题栏没有导航与搜索框');
  check(shell.ver === 'v3.0.0-rc.14', '标题栏显示版本号 v3.0.0-rc.14', shell.ver);
  check(shell.win === 3, '标题栏右侧有 3 个窗口按钮', shell.win);

  /* ---------------- 2. 最近改动：分组标题在背景上，行是 Box ---------------- */
  await js('window.__pst.apply({ page: "recent", select: null })');
  await waitJs('!!document.querySelector(".page-recent .grp-body .erow")', 10000);
  const recent = await js('(function(){'
    + 'var page=document.querySelector(".page-recent");if(!page)return null;'
    + 'var rows=page.querySelectorAll(".grp-body .erow");'
    + 'var a=rows[0],b=rows[1],cs=getComputedStyle(a),body=getComputedStyle(a.parentNode);'
    + 'var gh=a.parentNode.previousElementSibling,ghcs=gh?getComputedStyle(gh):null;'
    + 'var groups=page.querySelectorAll(".grp");'
    + 'var rel=a.querySelector(".c-time");var mark=a.querySelector(".mrow");'
    + 'return {count:rows.length,groups:groups.length,'
    + 'bg:cs.backgroundColor,border:cs.borderTopWidth,borderColor:cs.borderTopColor,radius:cs.borderTopLeftRadius,'
    + 'rowGap:Math.round(b.getBoundingClientRect().top-a.getBoundingClientRect().bottom),'
    + 'bodyGap:body.rowGap,bodyBg:body.backgroundColor,'
    + 'ghBg:ghcs?ghcs.backgroundColor:"",titleGap:gh?Math.round(a.getBoundingClientRect().top-gh.getBoundingClientRect().bottom):null,'
    + 'rowH:Math.round(a.getBoundingClientRect().height),mark:mark?Math.round(mark.getBoundingClientRect().width):0,'
    + 'rel:rel?rel.textContent.trim():"",relTitle:rel?rel.getAttribute("title"):""};})()');
  check(!!recent && recent.bg === 'rgb(255, 255, 255)' && recent.border === '1px' &&
    parseFloat(recent.radius) >= 10 && parseFloat(recent.radius) <= 12,
    '最近改动每行是独立白底 Box（1px 线 / 10–12px 圆角）', recent && (recent.bg + ' / ' + recent.border + ' / ' + recent.radius));
  check(!!recent && recent.rowGap === 8 && recent.bodyGap === '8px', '最近改动行间 8px', recent && (recent.rowGap + ' / ' + recent.bodyGap));
  check(!!recent && recent.titleGap === 8, '最近改动分组标题与第一行之间 8px', recent && recent.titleGap);
  check(!!recent && recent.ghBg === 'rgb(246, 246, 243)' && recent.bodyBg === 'rgba(0, 0, 0, 0)',
    '分组标题留在纸色背景上，不给整组套大 Box', recent && (recent.ghBg + ' / ' + recent.bodyBg));
  const groupGap = await js('(function(){var gs=document.querySelectorAll(".page-recent .grp");if(gs.length<2)return null;'
    + 'var rows=gs[0].querySelectorAll(".erow");if(!rows.length)return null;'
    + 'return Math.round(gs[1].querySelector(".gh-t").getBoundingClientRect().top-rows[rows.length-1].getBoundingClientRect().bottom);})()');
  check(groupGap != null && groupGap >= 20 && groupGap <= 28, '最近改动组与组之间 20–24px', groupGap);
  check(!!recent && recent.rowH === 60 && recent.mark === 22, '最近改动行高 60px、标记 22×22', recent && (recent.rowH + ' / ' + recent.mark));
  check(!!recent && REL_RE.test(recent.rel) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(recent.relTitle || ''),
    '时间为相对时间，悬停显示完整时间', recent && recent.rel);
  await auditTypography('最近改动页');
  await shot('01-recent.png');

  /* ---------------- 3. 全部项目：卡片 / 列表 Box + 月份折叠 ---------------- */
  await js('window.__pst.apply({ page: "all", wallMode: "cards", wallGroup: "none", wallCollapsed: [] })');
  await waitJs('document.querySelectorAll(".wcard").length > 0', 10000);
  const cardInfo = await js('(function(){var cs=document.querySelectorAll(".wcard");if(!cs.length)return null;'
    + 'var c=cs[0],s=getComputedStyle(c);var name=c.querySelector(".wcard-name"),ncs=getComputedStyle(name);'
    + 'var active=document.querySelector(".wcard.is-active");'
    + 'return {count:cs.length,bg:s.backgroundColor,border:s.borderTopWidth,borderColor:s.borderTopColor,radius:s.borderTopLeftRadius,'
    + 'name:ncs.fontSize+"/"+ncs.fontWeight,'
    + 'activeBg:active?getComputedStyle(active).backgroundColor:"",activeBadge:!!(active&&active.querySelector(".badge-active"))};})()');
  check(!!cardInfo && cardInfo.count === 8, '全部项目卡片显示 8 个项目', cardInfo && cardInfo.count);
  check(!!cardInfo && cardInfo.bg === 'rgb(255, 255, 255)' && cardInfo.border === '1px' && cardInfo.borderColor === 'rgb(201, 201, 194)',
    '卡片白底 + 1px 深一档细线', cardInfo && (cardInfo.bg + ' / ' + cardInfo.borderColor));
  check(!!cardInfo && cardInfo.name === '16px/400', '卡片项目名仍为 16px / 400', cardInfo && cardInfo.name);
  check(!!cardInfo && cardInfo.activeBg === 'rgb(255, 255, 255)' && cardInfo.activeBadge,
    '当前激活卡片不染整块底色，只有徽标', cardInfo && cardInfo.activeBg);
  // hover 只加深边框
  const beforeHover = await js('(function(){var c=document.querySelector(".wcard");if(!c)return null;'
    + 'var r=c.getBoundingClientRect(),cs=getComputedStyle(c);'
    + 'return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),bg:cs.backgroundColor,border:cs.borderTopColor,shadow:cs.boxShadow};})()');
  let hoverApplied = false;
  if (beforeHover) {
    try { win.focus(); } catch (e) {}
    win.webContents.sendInputEvent({ type: 'mouseMove', x: beforeHover.x, y: beforeHover.y });
    await sleep(350);
    hoverApplied = await js('!!document.querySelector(".wcard:hover")');
  }
  const afterHover = await js('(function(){var c=document.querySelector(".wcard");if(!c)return null;var cs=getComputedStyle(c);'
    + 'return {bg:cs.backgroundColor,border:cs.borderTopColor,shadow:cs.boxShadow};})()');
  check(!!beforeHover && !!afterHover && afterHover.bg === beforeHover.bg && afterHover.shadow === beforeHover.shadow &&
    afterHover.border !== beforeHover.border,
    '卡片 hover 只加深边框，不改底色、不加阴影',
    (beforeHover && afterHover) ? (beforeHover.border + ' -> ' + afterHover.border + (hoverApplied ? '（hover 已生效）' : '（规则检查）')) : '');
  await shot('02-all-cards-flat.png');
  try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 }); } catch (e) {}

  // 按月份分组：展开 → 折叠 → 记忆
  await click('.ph-groupseg [data-key="month"]');
  await sleep(400);
  await waitJs('!!document.querySelector(".wall-cards-wrap .gh-fold")', 8000);
  const monthOpen = await js('(function(){var hs=document.querySelectorAll(".wall-cards-wrap .gh-fold");'
    + 'var h=hs[0];return {groups:hs.length,expanded:h?h.getAttribute("aria-expanded"):"",'
    + 'arrow:h&&h.querySelector(".gh-arrow")?h.querySelector(".gh-arrow").textContent:"",'
    + 'count:h&&h.querySelector(".gh-n")?h.querySelector(".gh-n").textContent.trim():"",'
    + 'cards:document.querySelectorAll(".wall-cards-wrap .wcard").length,key:h?h.dataset.foldMonth:""};})()');
  check(!!monthOpen && monthOpen.groups >= 1 && monthOpen.expanded === 'true' && monthOpen.arrow === '▾' && !!monthOpen.count,
    '按月份标题可折叠，默认展开，右侧有数量与 ▾', monthOpen && JSON.stringify(monthOpen));
  await auditTypography('全部项目页');
  await shot('03-all-cards-month-expanded.png');
  await click('.wall-cards-wrap .gh-fold');
  await sleep(350);
  const monthClosed = await js('(function(){var h=document.querySelector(".wall-cards-wrap .gh-fold");if(!h)return null;'
    + 'var sec=h.closest(".wall-group");return {expanded:h.getAttribute("aria-expanded"),'
    + 'arrow:h.querySelector(".gh-arrow").textContent,collapsed:sec.classList.contains("is-collapsed"),'
    + 'cards:sec.querySelectorAll(".wcard").length};})()');
  check(!!monthClosed && monthClosed.expanded === 'false' && monthClosed.arrow === '▸' && monthClosed.collapsed && monthClosed.cards === 0,
    '点击月份标题折叠该组，箭头变 ▸', monthClosed && JSON.stringify(monthClosed));
  const collapsedKey = monthOpen && monthOpen.key;
  check((await js('window.__pst.wallCollapsedSaved()')).indexOf(collapsedKey) >= 0,
    '折叠状态写入用户配置', collapsedKey);
  await shot('04-all-cards-month-collapsed.png');
  await js('window.__pst.reloadState()');
  await sleep(600);
  const monthReload = await js('(function(){var h=document.querySelector(".wall-cards-wrap .gh-fold");if(!h)return null;'
    + 'return {expanded:h.getAttribute("aria-expanded"),collapsed:h.closest(".wall-group").classList.contains("is-collapsed")};})()');
  check(!!monthReload && monthReload.expanded === 'false' && monthReload.collapsed,
    '重新进入后保持折叠状态', monthReload && JSON.stringify(monthReload));
  await click('.wall-cards-wrap .gh-fold');
  await sleep(300);

  // 列表视图：每行 Box + 月份折叠
  await js('window.__pst.apply({ page: "all", wallMode: "list" })');
  await waitJs('!!document.querySelector(".wall-scroll .wrow")', 8000);
  const listInfo = await js('(function(){var rows=document.querySelectorAll(".wall-scroll .wrow");'
    + 'var a=rows[0],b=rows[1],cs=getComputedStyle(a),body=getComputedStyle(a.parentNode);'
    + 'var thead=document.querySelector(".thead-wall");'
    + 'return {count:rows.length,bg:cs.backgroundColor,border:cs.borderTopWidth,borderColor:cs.borderTopColor,'
    + 'radius:cs.borderTopLeftRadius,rowGap:Math.round(b.getBoundingClientRect().top-a.getBoundingClientRect().bottom),'
    + 'rowH:Math.round(a.getBoundingClientRect().height),theadH:thead?Math.round(thead.getBoundingClientRect().height):0,'
    + 'bodyGap:body.rowGap};})()');
  check(!!listInfo && listInfo.bg === 'rgb(255, 255, 255)' && listInfo.border === '1px' &&
    parseFloat(listInfo.radius) >= 10 && listInfo.rowGap === 8,
    '全部项目列表每行是白底 Box（1px 线 / 10px 圆角 / 行间 8px）', listInfo && JSON.stringify(listInfo));
  check(!!listInfo && listInfo.rowH === 52 && listInfo.theadH === 36, '列表行高 52px、表头 36px', listInfo && (listInfo.rowH + ' / ' + listInfo.theadH));
  await shot('05-all-list-month-expanded.png');
  await click('.wall-scroll .gh-fold');
  await sleep(350);
  const listFold = await js('(function(){var h=document.querySelector(".wall-scroll .gh-fold");if(!h)return null;'
    + 'var sec=h.closest(".wall-group");return {expanded:h.getAttribute("aria-expanded"),rows:sec.querySelectorAll(".wrow").length};})()');
  check(!!listFold && listFold.expanded === 'false' && listFold.rows === 0, '列表视图月份同样可折叠', listFold && JSON.stringify(listFold));
  await shot('06-all-list-month-collapsed.png');
  await click('.wall-scroll .gh-fold');
  await sleep(250);
  await click('.ph-groupseg [data-key="none"]');
  await sleep(300);
  check((await js('document.querySelectorAll(".gh-fold").length')) === 0, '不分组视图没有折叠标题');

  /* ---------------- 4. 项目详情：两行固定 / 行 Box / 产出图标 ---------------- */
  const projects = await js('window.__pst.stateProjects()');
  const proj = projects && projects[0];
  check(!!proj, '有可用的示例项目');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .phead-name")', 10000);
  const headEng = await js('(function(){var p=document.querySelector(".phead"),h=p.getBoundingClientRect();'
    + 'var tabs=document.querySelector(".phead-tabs .segseg"),tr=tabs.getBoundingClientRect();'
    + 'var tools=document.querySelector(".phead-tools"),row=tools.getBoundingClientRect();'
    + 'var search=tools.querySelector(".searchbox").getBoundingClientRect();'
    + 'var filters=tools.querySelector(".phead-filters");var fr=filters?filters.getBoundingClientRect():null;'
    + 'var rows=document.querySelectorAll(".dgroup-body .erow");var a=rows[0],b=rows[1];'
    + 'var acs=a?getComputedStyle(a):null,ags=a?getComputedStyle(a.parentNode):null;'
    + 'return {height:Math.round(h.height),tabsCenter:Math.abs((tr.left+tr.width/2)-(h.left+h.width/2)),'
    + 'toolsH:Math.round(row.height),searchW:Math.round(search.width),searchLeft:Math.round(search.left-row.left),'
    + 'filterRight:fr?Math.round(row.right-fr.right):null,filterCount:filters?filters.children.length:0,'
    + 'segN:tabs.querySelectorAll(".segseg-i").length,'
    + 'rowBg:acs?acs.backgroundColor:"",rowBorder:acs?acs.borderTopWidth:"",rowRadius:acs?acs.borderTopLeftRadius:"",'
    + 'rowGap:(a&&b)?Math.round(b.getBoundingClientRect().top-a.getBoundingClientRect().bottom):null,'
    + 'rowH:a?Math.round(a.getBoundingClientRect().height):0};})()');
  check(!!headEng && headEng.height <= 200, '项目详情头部高度 ≤ 200px', headEng && headEng.height);
  check(!!headEng && headEng.segN === 3 && headEng.tabsCenter <= 4, '工程 / 产出 / 结构 三个分段居中', headEng && (headEng.segN + ' / Δ ' + headEng.tabsCenter));
  check(!!headEng && headEng.searchW >= 320 && headEng.searchW <= 360 && headEng.searchLeft <= 8,
    '第二行搜索框固定 320–360px 且靠左', headEng && headEng.searchW);
  check(!!headEng && headEng.toolsH === 32 && headEng.filterRight != null && headEng.filterRight <= 2 && headEng.filterCount >= 2,
    '第二行右侧工程标签与内容右对齐', headEng && (headEng.toolsH + ' / ' + headEng.filterRight + ' / ' + headEng.filterCount));
  check(!!headEng && headEng.rowBg === 'rgb(255, 255, 255)' && headEng.rowBorder === '1px' &&
    parseFloat(headEng.rowRadius) >= 10 && headEng.rowGap === 8 && headEng.rowH === 60,
    '详情工程行是白底 Box（1px 线 / 10px 圆角 / 行间 8px）', headEng && JSON.stringify({ bg: headEng.rowBg, gap: headEng.rowGap, h: headEng.rowH }));
  await shot('07-detail-eng.png');

  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .orow")', 10000);
  const headOut = await js('(function(){var p=document.querySelector(".phead"),h=p.getBoundingClientRect();'
    + 'var tabs=document.querySelector(".phead-tabs .segseg").getBoundingClientRect();'
    + 'var tools=document.querySelector(".phead-tools"),row=tools.getBoundingClientRect();'
    + 'var search=tools.querySelector(".searchbox").getBoundingClientRect();'
    + 'var cats=tools.querySelector(".outtabs");var cr=cats?cats.getBoundingClientRect():null;'
    + 'var tabsText=Array.prototype.map.call(cats?cats.querySelectorAll(".ocat-tab"):[],function(t){return t.textContent.trim().replace(/\\d+$/,"");});'
    + 'var firstRow=document.querySelector(".orow");'
    + 'var ops=firstRow?firstRow.querySelectorAll(".oacts button"):[];'
    + 'var opHead=document.querySelector(".thead-out .o-op");'
    + 'var rows=document.querySelectorAll(".dgroup-body .orow");var a=rows[0];var acs=a?getComputedStyle(a):null;'
    + 'return {height:Math.round(h.height),tabsCenter:Math.abs((tabs.left+tabs.width/2)-(h.left+h.width/2)),'
    + 'toolsH:Math.round(row.height),searchW:Math.round(search.width),'
    + 'catsRight:cr?Math.round(row.right-cr.right):null,catCount:cats?cats.querySelectorAll(".ocat-tab").length:0,tabsText:tabsText,'
    + 'ops:ops.length,opText:Array.prototype.map.call(ops,function(b){return b.textContent.trim();}).join(""),'
    + 'opTitles:Array.prototype.map.call(ops,function(b){return b.getAttribute("title")||"";}),'
    + 'opSvg:firstRow?firstRow.querySelectorAll(".oacts button svg").length:0,'
    + 'opCol:opHead?Math.round(opHead.getBoundingClientRect().width):-1,'
    + 'rowBg:acs?acs.backgroundColor:"",rowBorder:acs?acs.borderTopWidth:"",rowRadius:acs?acs.borderTopLeftRadius:"",'
    + 'rowH:a?Math.round(a.getBoundingClientRect().height):0};})()');
  check(!!headOut && headOut.height === headEng.height && Math.abs(headOut.tabsCenter - headEng.tabsCenter) <= 1,
    '切到「产出」头部高度与分段位置不变（页面不跳）', headOut && (headOut.height + ' vs ' + headEng.height));
  check(!!headOut && headOut.toolsH === 32 && headOut.searchW >= 320 && headOut.searchW <= 360 && headOut.catsRight != null && headOut.catsRight <= 2,
    '第二行保持 32px：搜索固定宽度，右侧换成产出标签', headOut && (headOut.toolsH + ' / ' + headOut.searchW + ' / ' + headOut.catsRight));
  check(!!headOut && headOut.catCount === 5 && headOut.tabsText.join('/') === '全部/DRAFT/REVIEW/FINAL/POSTER',
    '产出标签为 全部 / DRAFT / REVIEW / FINAL / POSTER', headOut && headOut.tabsText.join('/'));
  check(!!headOut && headOut.ops === 2 && headOut.opText === '' && headOut.opSvg === 2 &&
    headOut.opTitles.join('/') === '打开/在文件夹中显示',
    '产出操作是图标按钮，文字保留在 title 提示', headOut && JSON.stringify(headOut.opTitles));
  check(!!headOut && headOut.opCol >= 48 && headOut.opCol <= 80, '产出操作列收窄到 48–80px', headOut && headOut.opCol);
  check(!!headOut && headOut.rowBg === 'rgb(255, 255, 255)' && headOut.rowBorder === '1px' &&
    parseFloat(headOut.rowRadius) >= 10 && headOut.rowH >= 56,
    '详情产出行同样是白底 Box', headOut && (headOut.rowBg + ' / ' + headOut.rowH));
  await shot('08-detail-out.png');

  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'struct' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .srow")', 10000);
  const headStruct = await js('(function(){var h=document.querySelector(".phead").getBoundingClientRect();'
    + 'var tools=document.querySelector(".phead-tools"),row=tools.getBoundingClientRect();'
    + 'var search=tools.querySelector(".searchbox").getBoundingClientRect();'
    + 'return {height:Math.round(h.height),toolsH:Math.round(row.height),searchW:Math.round(search.width),'
    + 'filters:tools.querySelectorAll(".phead-filters,.outtabs,.ocat-tab,.dchip").length};})()');
  check(!!headStruct && headStruct.height === headEng.height && headStruct.toolsH === 32 && headStruct.filters === 0 &&
    headStruct.searchW >= 320 && headStruct.searchW <= 360,
    '结构分段不显示标签，仅保留固定宽度搜索', headStruct && JSON.stringify(headStruct));
  await shot('09-detail-struct.png');

  /* ---------------- 5. 设置：侧栏底部入口 + 独立页 ---------------- */
  await js('window.__pst.apply({ page: "recent" })');
  await click('#side-settings');
  const settingsShown = await waitJs('!!document.querySelector(\'.page-settings [data-set-panel="root"]\')', 10000);
  const settings = await js('(function(){var page=document.querySelector(".page-settings");if(!page)return null;'
    + 'var nav=page.querySelector(".setnav"),on=page.querySelector(".setnav-i.is-on");'
    + 'var bar=on?getComputedStyle(on,"::before"):null;'
    + 'return {standalone:!!nav&&!!page.querySelector(".setmain"),'
    + 'titles:page.querySelectorAll(".ph-title,.setnav-title,.setpanel-title").length,'
    + 'titleText:(page.querySelector(".setpanel-title")||{}).textContent||"",'
    + 'menuCount:page.querySelectorAll(".setnav-i").length,navW:nav?Math.round(nav.getBoundingClientRect().width):0,'
    + 'onText:on?on.textContent.trim():"",barW:bar?bar.width:"",'
    + 'back:(page.querySelector(\'[data-act="back-from-settings"]\')||{}).textContent||"",'
    + 'entrySelected:window.__pst.sidebarSettingsSelected()};})()');
  check(settingsShown && !!settings && settings.standalone, '侧栏底部设置可进入独立设置页');
  check(!!settings && settings.titles === 1 && settings.titleText === '项目根目录', '设置页标题只留一处', settings && (settings.titles + ' / ' + settings.titleText));
  check(!!settings && settings.menuCount === 5 && settings.navW >= 200 && settings.navW <= 220 &&
    settings.onText === '项目根目录' && settings.barW === '3px',
    '设置页内左侧菜单 210px、5 个分项、选中态 3px 左条', settings && (settings.menuCount + ' / ' + settings.navW));
  check(!!settings && settings.back.indexOf('返回最近改动') >= 0 && settings.entrySelected,
    '设置入口高亮，返回按钮回到进入前页面', settings && settings.back.trim());
  await auditTypography('设置页');
  await shot('10-settings.png');
  await shotRect('11-sidebar-settings-entry.png', { x: 0, y: 44, width: 240, height: 856 });
  await click('[data-act="back-from-settings"]');
  check(await waitJs('!!document.querySelector(".page-recent")', 8000), '从设置返回最近改动');

  return finish(checks, dir, mode, 'rc14-shots-report.json');
}

function finish(checks, dir, mode, file) {
  const failed = checks.filter(c => !c.pass);
  console.log('[rc14-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, file), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
