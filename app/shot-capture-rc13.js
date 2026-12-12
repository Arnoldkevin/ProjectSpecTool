'use strict';

/* shot-capture-rc13.js — RC13 字号阶 / 表格 / 设置 / 引导细节验收。
 *
 * 由 run-rc13-shots.js 启动真实 Electron，逐项验证：
 *   1) 16px+ 中文一律 400，500 只留给 11–13px 标签/按钮/选中态；
 *   2) 字号只用 11/12/13/14/16/20 阶；
 *   3) 设置页只有内容区一个标题、页内菜单选中态为 3px 左条 + 深色文字；
 *   4) 最近改动无页内标题，统计/重新扫描/搜索/筛选同处一条 48px 工具栏；
 *   5) 表头 36px、--low 凹陷底色、11px/500；
 *   6) 产出大小与时间列右对齐，表头与单元格同类名；
 *   7) 全部项目当前激活行无整行底色，只有徽标 + Jade 编号；卡片同一规则；
 *   8) 设置根目录页不再直接展示「放置规则 / 回退 1 / 回退 2」；
 *   9) 引导进度只保留顶部进度条 + 正文步数；
 *  10) 卡片 hover 只改边框，不改底色、不加阴影。
 *
 * 截图输出：screenshots/v3.0-rc.13（由 runner 通过 PST_CAPTURE_DIR 指定）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc13-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.13', '运行版本为 3.0.0-rc.13', await js('window.__pst.stateVersion()'));

  /* ---------------- 1. 外壳回归 ---------------- */
  const shell = await js('(function(){'
    + 'var sb=document.querySelector(".sidebar"),tb=document.querySelector(".titlebar");'
    + 'var navs=document.querySelectorAll(".sidebar .tb-nav .navi");'
    + 'var cur=document.querySelector(".sidebar .tb-nav .navi.is-cur");'
    + 'var bar=cur?getComputedStyle(cur,"::before"):null;'
    + 'return {sidebar:!!sb,sideW:sb?Math.round(sb.getBoundingClientRect().width):0,'
    + 'navCount:navs.length,navLabels:Array.prototype.map.call(navs,function(n){return n.textContent.trim();}),'
    + 'titlebarH:tb?Math.round(tb.getBoundingClientRect().height):0,'
    + 'titlebarNav:!!document.querySelector(".titlebar .tb-nav"),hasSearch:!!document.querySelector(".tb-search,.tb-kbd"),'
    + 'ver:(document.getElementById("tb-ver")||{}).textContent||"",'
    + 'win:document.querySelectorAll(".tb-win .winbtn").length,barW:bar?bar.width:""};})()');
  check(shell.sidebar && shell.sideW === 240, '保留 240px 左侧导航栏', shell && shell.sideW);
  check(shell.navCount === 4 && shell.navLabels.join('/') === '最近改动/全部项目/项目详情/设置',
    '左侧导航垂直排列 4 项', shell.navLabels.join(' | '));
  check(shell.titlebarH >= 44 && shell.titlebarH <= 48, '标题栏高 44–48px', shell.titlebarH);
  check(!shell.titlebarNav && !shell.hasSearch, '标题栏没有导航与搜索框');
  check(shell.ver === 'v3.0.0-rc.13', '标题栏显示版本号 v3.0.0-rc.13', shell.ver);
  check(shell.win === 3, '标题栏右侧有 3 个窗口按钮', shell.win);

  /* ---------------- 2. 字号阶与字重 ---------------- */
  await js('window.__pst.apply({ page: "recent", select: null })');
  await waitJs('!!document.querySelector(".page-recent")', 10000);

  const typo = await js('(function(){'
    + 'function cs(s){var e=document.querySelector(s);return e?getComputedStyle(e):null;}'
    + 'var rn=cs(".page-recent .erow .row-name"),note=cs(".page-recent .erow .row-note"),body=getComputedStyle(document.body);'
    + 'var max=0;document.querySelectorAll("body *").forEach(function(el){if(!el.textContent||!el.textContent.trim())return;'
    + 'var w=parseInt(getComputedStyle(el).fontWeight,10)||0;if(w>max)max=w;});'
    + 'return {max:max,body:body.fontSize,row:rn?rn.fontSize+"/"+rn.fontWeight:"",note:note?note.fontSize+"/"+note.fontWeight:""};})()');
  check(typo.max <= 500, '全站最大字重 500（无 600/700）', typo.max);
  check(typo.body === '13px', '正文 13px', typo.body);
  check(typo.row === '14px/400', '列表行名 14px / 400', typo.row);
  check(typo.note === '12px/400', '次要文字 12px / 400', typo.note);
  await auditTypography('最近改动页');

  /* ---------------- 3. 最近改动：单行工具栏，无页内标题 ---------------- */
  const recent = await js('(function(){'
    + 'var page=document.querySelector(".page-recent");if(!page)return null;'
    + 'var tb=page.querySelector(".toolbar"),gh=page.querySelector(".gh"),ghT=gh?gh.querySelector(".gh-t"):null;'
    + 'var row=page.querySelector(".erow"),mark=row?row.querySelector(".mrow"):null,time=row?row.querySelector(".c-time"):null;'
    + 'var toolTops=[];if(tb){Array.prototype.forEach.call(tb.querySelectorAll(".phstat,.searchbox,.segseg,.toggle,[data-act=rescan]"),function(k){toolTops.push(Math.round(k.getBoundingClientRect().top));});}'
    + 'return {pagehead:!!page.querySelector(".pagehead"),title:!!page.querySelector(".ph-title"),'
    + 'toolbarH:tb?Math.round(tb.getBoundingClientRect().height):0,'
    + 'stats:page.querySelectorAll(".toolbar .phstat").length,statsText:(page.querySelector(".rstats")||{}).textContent||"",'
    + 'rescan:!!page.querySelector(\'.toolbar [data-act="rescan"]\'),search:!!page.querySelector(".toolbar .searchbox"),'
    + 'seg:!!page.querySelector(".toolbar .segseg"),toggle:!!page.querySelector(".toolbar .toggle"),'
    + 'oneRow:toolTops.length>=5&&Math.max.apply(null,toolTops)-Math.min.apply(null,toolTops)<=6,'
    + 'thead:!!page.querySelector(".thead"),groups:page.querySelectorAll(".grp").length,ghT:ghT?ghT.textContent.trim():"",'
    + 'rowH:row?Math.round(row.getBoundingClientRect().height):0,'
    + 'mark:mark?{w:Math.round(mark.getBoundingClientRect().width),h:Math.round(mark.getBoundingClientRect().height)}:null,'
    + 'rel:time?time.textContent.trim():"",relTitle:time?time.getAttribute("title"):""};})()');
  check(!!recent && !recent.pagehead && !recent.title, '最近改动没有页内标题与说明文字');
  check(!!recent && recent.toolbarH === 48 && recent.stats === 4, '最近改动为 48px 工具栏，含 4 项统计', recent && (recent.toolbarH + ' / ' + recent.stats));
  check(!!recent && /^\d+改动/.test((recent.statsText || '').replace(/\s+/g, '')) && /主工程/.test(recent.statsText) && /重点/.test(recent.statsText) && /测试/.test(recent.statsText),
    '统计为改动 / 主工程 / 重点 / 测试', recent && recent.statsText.replace(/\s+/g, ' ').trim());
  check(!!recent && recent.rescan && recent.search && recent.seg && recent.toggle && recent.oneRow,
    '统计、重新扫描、搜索、类型分段、只看当前项目同处一行');
  check(!!recent && !recent.thead && recent.groups >= 1 && /^(今天|昨天|本周|更早)$/.test(recent.ghT),
    '最近改动无表头，直接按时间分组', recent && recent.ghT);
  check(!!recent && recent.rowH === 60 && recent.mark && recent.mark.w === 22 && recent.mark.h === 22,
    '行高 60px、标记 22×22', recent && (recent.rowH + ' / ' + JSON.stringify(recent.mark)));
  check(!!recent && REL_RE.test(recent.rel) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(recent.relTitle || ''),
    '时间为相对时间，悬停显示完整时间', recent && recent.rel);
  await shot('01-recent.png');

  /* ---------------- 4. 全部项目：卡片 / 列表 / 激活行 / hover ---------------- */
  await js('window.__pst.apply({ page: "all", wallMode: "cards", wallGroup: "none" })');
  await waitJs('document.querySelectorAll(".wcard").length > 0', 10000);
  const cardInfo = await js('(function(){var cs=document.querySelectorAll(".wcard");if(!cs.length)return null;'
    + 'var c=cs[0],name=c.querySelector(".wcard-name"),ncs=getComputedStyle(name);'
    + 'var active=document.querySelector(".wcard.is-active");'
    + 'return {count:cs.length,name:ncs.fontSize+"/"+ncs.fontWeight,'
    + 'activeBg:active?getComputedStyle(active).backgroundColor:"",activeId:active&&active.querySelector(".wcard-id")?getComputedStyle(active.querySelector(".wcard-id")).color:"",'
    + 'activeBadge:!!(active&&active.querySelector(".badge-active"))};})()');
  check(!!cardInfo && cardInfo.count === 8, '全部项目卡片显示 8 个项目', cardInfo && cardInfo.count);
  check(!!cardInfo && cardInfo.name === '16px/400', '卡片项目名 16px / 400', cardInfo && cardInfo.name);
  check(!!cardInfo && cardInfo.activeBg === 'rgb(255, 255, 255)' && cardInfo.activeBadge && cardInfo.activeId === 'rgb(15, 118, 110)',
    '卡片当前激活只有徽标 + Jade 编号，无整块底色', cardInfo && (cardInfo.activeBg + ' / ' + cardInfo.activeId));
  await auditTypography('全部项目页');

  // hover 只改边框：先取基础值，再把鼠标移到卡片上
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
  const hoverRuleClean = await js('(function(){var bad=[];'
    + 'for(var i=0;i<document.styleSheets.length;i++){var rules;try{rules=document.styleSheets[i].cssRules;}catch(e){continue;}'
    + 'for(var j=0;j<rules.length;j++){var r=rules[j];if(!r.selectorText||r.selectorText.indexOf(".wcard:hover")<0)continue;'
    + 'var t=r.style;if(t.background||t.backgroundColor||t.backgroundImage||t.boxShadow)bad.push(r.selectorText+":"+(t.background||t.backgroundColor||t.backgroundImage||t.boxShadow));}}return bad;})()');
  check(hoverRuleClean.length === 0 && !!beforeHover && !!afterHover && afterHover.bg === beforeHover.bg && afterHover.shadow === beforeHover.shadow,
    '卡片 hover 只改边框，不改底色、不加阴影', (beforeHover && afterHover) ? (beforeHover.bg + ' -> ' + afterHover.bg + (hoverApplied ? '（hover 已生效）' : '（规则检查）')) : '');
  await shot('02-all-cards.png');
  try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 }); } catch (e) {}

  await js('window.__pst.apply({ page: "all", wallMode: "list" })');
  await waitJs('!!document.querySelector(".wrow")', 10000);
  const wall = await js('(function(){var page=document.querySelector(".page-wall");if(!page)return null;'
    + 'var thead=page.querySelector(".thead-wall"),row=page.querySelector(".wrow");'
    + 'var active=page.querySelector(".wrow.is-active");'
    + 'var tcs=thead?getComputedStyle(thead):null,acs=active?getComputedStyle(active):null,ncs=row?getComputedStyle(row):null;'
    + 'return {cols:thead?thead.children.length:0,theadH:thead?Math.round(thead.getBoundingClientRect().height):0,'
    + 'theadBg:tcs?tcs.backgroundColor:"",theadWeight:tcs?tcs.fontWeight:"",theadSize:tcs?tcs.fontSize:"",'
    + 'activeBg:acs?acs.backgroundColor:"",plainBg:ncs?ncs.backgroundColor:"",'
    + 'activeBadge:!!(active&&active.querySelector(".badge-active")),'
    + 'activeId:active&&active.querySelector(".w-id")?getComputedStyle(active.querySelector(".w-id")).color:"",'
    + 'rowH:row?Math.round(row.getBoundingClientRect().height):0};})()');
  check(!!wall && wall.cols === 7 && wall.rowH === 52, '列表为 7 列表格，行高 52px', wall && (wall.cols + ' / ' + wall.rowH));
  check(!!wall && wall.theadH === 36 && wall.theadBg === 'rgb(241, 241, 237)' && wall.theadWeight === '500' && wall.theadSize === '11px',
    '表头 36px、--low 凹陷底色、11px/500', wall && (wall.theadH + ' / ' + wall.theadBg + ' / ' + wall.theadWeight + ' ' + wall.theadSize));
  check(!!wall && wall.activeBg === wall.plainBg && wall.activeBadge && wall.activeId === 'rgb(15, 118, 110)',
    '列表当前激活行无整行底色，只有徽标 + Jade 编号', wall && (wall.activeBg + ' / ' + wall.activeId));
  await shot('03-all-list.png');

  /* ---------------- 5. 项目详情：字重 / 表头 / 产出右对齐 ---------------- */
  const projects = await js('window.__pst.stateProjects()');
  const proj = projects && projects[0];
  check(!!proj, '有可用的示例项目');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .phead-name")', 10000);
  const head = await js('(function(){var p=document.querySelector(".phead");if(!p)return null;'
    + 'var nm=p.querySelector(".phead-name"),ncs=nm?getComputedStyle(nm):null;'
    + 'var nums=Array.prototype.map.call(p.querySelectorAll(".phead-nums .pnum b"),function(b){var cs=getComputedStyle(b);return cs.fontSize+"/"+cs.fontWeight;});'
    + 'var thead=document.querySelector(".page-detail .thead");'
    + 'return {h:Math.round(p.getBoundingClientRect().height),name:ncs?ncs.fontSize+"/"+ncs.fontWeight:"",nums:nums,'
    + 'switchOpts:p.querySelectorAll("#detail-proj-switch option").length,'
    + 'open:!!p.querySelector(\'.phead-actions [data-act="open-folder"]\'),'
    + 'theadH:thead?Math.round(thead.getBoundingClientRect().height):0,rows:document.querySelectorAll(".page-detail .erow").length};})()');
  check(!!head && head.h <= 200, '项目详情头部高度 ≤ 200px', head && head.h);
  check(!!head && head.name === '20px/400', '详情项目名 20px / 400', head && head.name);
  check(!!head && head.nums.length === 3 && head.nums.every(f => f === '20px/400'), '三个大数字 20px / 400', head && head.nums.join(','));
  check(!!head && head.switchOpts === 8 && head.open, '切换项目下拉（8 个）+ 打开项目目录', head && head.switchOpts);
  check(!!head && head.theadH === 36 && head.rows > 0, '工程表头 36px 且工程行存在', head && head.theadH);
  await shot('04-detail-eng.png');

  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .orow")', 10000);
  const out = await js('(function(){var p=document.querySelector(".page-detail");if(!p)return null;'
    + 'var hs=p.querySelector(".thead-out .osize"),hc=p.querySelector(".thead-out .otime");'
    + 'var rs=p.querySelector(".orow .osize"),rc=p.querySelector(".orow .otime");'
    + 'var hcs=hs?getComputedStyle(hs):null,rcs=rs?getComputedStyle(rs):null;'
    + 'return {tabs:p.querySelectorAll("[data-ocat]").length,rows:p.querySelectorAll(".orow").length,'
    + 'sameSizeClass:!!hs&&!!rs,sameTimeClass:!!hc&&!!rc,'
    + 'hSizeAlign:hcs?hcs.textAlign:"",rSizeAlign:rcs?rcs.textAlign:"",'
    + 'rSizeTab:rcs?rcs.fontVariantNumeric:"",theadH:(function(){var t=p.querySelector(".thead-out");return t?Math.round(t.getBoundingClientRect().height):0;})()};})()');
  check(!!out && out.tabs === 5 && out.rows > 0, '产出分类 5 个标签且产出行存在', out && out.tabs);
  check(!!out && out.sameSizeClass && out.sameTimeClass, '产出表头与单元格使用同类名（osize / otime）');
  check(!!out && out.hSizeAlign === 'right' && out.rSizeAlign === 'right' && /tabular-nums/.test(out.rSizeTab),
    '产出大小 / 时间列右对齐并保留 tabular-nums', out && (out.hSizeAlign + ' / ' + out.rSizeAlign + ' / ' + out.rSizeTab));
  check(!!out && out.theadH === 36, '产出表头 36px', out && out.theadH);
  await shot('05-detail-out.png');

  /* ---------------- 6. 检查器 ---------------- */
  const recentKey = await js('(function(){var gs=window.__pst.stateRecent(),out=null;'
    + 'gs.forEach(function(g){if(!out&&g.items&&g.items.length)out=g.items[0].key;});return out;})()');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailSelected: recentKey, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector("#inspector")', 10000);
  const insp = await js('(function(){var i=document.querySelector("#inspector");if(!i)return null;'
    + 'var t=i.querySelector(".insp-title"),cs=t?getComputedStyle(t):null;'
    + 'var fields=Array.prototype.map.call(i.querySelectorAll(".insp-body .ifield .ifield-h"),function(h){return h.textContent.trim();});'
    + 'return {w:Math.round(i.getBoundingClientRect().width),title:cs?cs.fontSize+"/"+cs.fontWeight:"",fields:fields};})()');
  check(!!insp && insp.w === 380, '检查器默认 380px', insp && insp.w);
  check(!!insp && insp.title === '16px/400', '检查器工程名 16px / 400', insp && insp.title);
  check(!!insp && insp.fields.length === 5, '检查器保留标记 / 备注 / 改名 / 完整路径 / 元信息', insp && insp.fields.length);
  await auditTypography('项目详情 / 检查器');
  await shot('06-inspector.png');

  /* ---------------- 7. 设置：单标题 / 菜单选中态 / 无回退三行 ---------------- */
  await js('window.__pst.apply({ page: "recent" })');
  await click('[data-page="settings"]');
  await waitJs('!!document.querySelector(\'.page-settings [data-set-panel="root"]\')', 10000);
  const settings = await js('(function(){var page=document.querySelector(".page-settings");if(!page)return null;'
    + 'var nav=page.querySelector(".setnav"),items=page.querySelectorAll(".setnav-i"),on=page.querySelector(".setnav-i.is-on");'
    + 'var bar=on?getComputedStyle(on,"::before"):null,ocs=on?getComputedStyle(on):null;'
    + 'var title=page.querySelector(".setpanel-title"),first=items[0];'
    + 'var adv=page.querySelector(".setadv");'
    + 'function visible(txt){var found=false;page.querySelectorAll(".rule-k").forEach(function(k){'
    + 'var d=k.closest("details");if(d&&!d.open)return;'
    + 'if(k.textContent.trim().indexOf(txt)===0&&k.getClientRects().length)found=true;});return found;}'
    + 'return {titles:page.querySelectorAll(".ph-title,.setnav-title,.setpanel-title").length,'
    + 'titleText:title?title.textContent.trim():"",'
    + 'back:(page.querySelector(\'[data-act="back-from-settings"]\')||{}).textContent||"",'
    + 'navW:nav?Math.round(nav.getBoundingClientRect().width):0,count:items.length,'
    + 'onText:on?on.textContent.trim():"",onBg:ocs?ocs.backgroundColor:"",onColor:ocs?ocs.color:"",'
    + 'barW:bar?bar.width:"",barBg:bar?bar.backgroundColor:"",'
    + 'alignDelta:(title&&first)?Math.round(Math.abs(first.getBoundingClientRect().top-title.getBoundingClientRect().top)):999,'
    + 'hasAdv:!!adv,advOpen:adv?adv.open:null,'
    + 'fallbackVisible:visible("放置规则")||visible("回退 1")||visible("回退 2"),'
    + 'namingVisible:visible("命名规则")};})()');
  check(!!settings && settings.titles === 1 && settings.titleText === '项目根目录', '设置页只有内容区一个标题（项目根目录）', settings && (settings.titles + ' / ' + settings.titleText));
  check(!!settings && settings.back.indexOf('返回最近改动') >= 0, '返回按钮明确回到上次页面', settings && settings.back.trim());
  check(!!settings && settings.navW >= 200 && settings.navW <= 220 && settings.count === 5, '页内菜单 210px、5 个分项', settings && (settings.navW + ' / ' + settings.count));
  check(!!settings && settings.onBg === 'rgba(0, 0, 0, 0)' && settings.onColor === 'rgb(23, 24, 28)' && settings.barW === '3px' && settings.barBg === 'rgb(15, 118, 110)',
    '菜单选中态为深色文字 + 3px 主色左条（非整行 Jade Wash）', settings && (settings.onBg + ' / ' + settings.barW));
  check(!!settings && settings.alignDelta <= 2, '首个菜单项与内容标题对齐', settings && ('Δ ' + settings.alignDelta + 'px'));
  check(!!settings && settings.namingVisible && !settings.fallbackVisible && settings.hasAdv && settings.advOpen === false,
    '根目录页不再直接展示放置规则 / 回退 1 / 回退 2（收进默认收起的高级 / 诊断）', settings && ('fallback ' + settings.fallbackVisible + ' / open ' + settings.advOpen));
  await auditTypography('设置页');
  await shot('07-settings-root.png');

  await click('[data-setnav="about"]');
  await waitJs('!!document.querySelector(\'[data-set-panel="about"]\')', 8000);
  check(await js('(function(){var t=document.querySelector(".page-settings .setpanel-title");return !!t&&t.textContent.trim()==="关于";})()'),
    '切换设置分项后内容区标题同步更新');
  await shot('08-settings-about.png');

  await click('[data-act="back-from-settings"]');
  const backOk = await waitJs('!!document.querySelector(".page-recent") && !document.querySelector(".page-settings")', 8000);
  check(backOk, '返回按钮回到进入设置前的页面（最近改动）');

  /* ---------------- 8. 引导：只留一套进度 ---------------- */
  await js('window.__pst.apply({ onboardingStep: 1 })');
  await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 8000);
  const ob = await js('(function(){var card=document.querySelector(".ob-card"),stage=document.querySelector(".ob-stage");'
    + 'if(!card||!stage)return null;var r=card.getBoundingClientRect(),s=stage.getBoundingClientRect();'
    + 'return {top:document.querySelectorAll(".ob-progress").length,dots:document.querySelectorAll(".ob-dots,.ob-dot").length,'
    + 'stepLabel:(document.querySelector(".ob-step-label")||{}).textContent||"",'
    + 'center:Math.abs((r.left+r.width/2)-(s.left+s.width/2))};})()');
  check(!!ob && ob.top === 1 && ob.dots === 0, '引导进度只保留顶部一套（无底部圆点）', ob && (ob.top + ' / ' + ob.dots));
  check(!!ob && /第 1 步 \/ 共 4 步/.test(ob.stepLabel), '正文显示第 1 步 / 共 4 步', ob && ob.stepLabel);
  check(!!ob && ob.center < 4, '引导保持居中一屏一步', ob && ob.center);
  await auditTypography('引导页');
  await shot('09-onboarding.png');
  await js('window.__pst.apply({ onboarding: false, page: "recent" })');

  return finish(checks, dir, mode, 'rc13-shots-report.json');
}

function finish(checks, dir, mode, file) {
  const failed = checks.filter(c => !c.pass);
  console.log('[rc13-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, file), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
