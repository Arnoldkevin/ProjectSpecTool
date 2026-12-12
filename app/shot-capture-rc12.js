'use strict';

/* shot-capture-rc12.js — RC12 原型对齐验收（左侧导航版）。
 *
 * 由 run-rc12-shots.js 启动真实 Electron，逐项验证：
 *   1) 外壳：240px 左侧四项导航 + 44px 标题栏（logo / 版本 / 更新胶囊 / 窗口按钮），无搜索；
 *   2) 字重与字号：全站最大 500，行标题 15/500，页面标题 20/500，大数字 20/500；
 *   3) 最近改动：小号灰分组标题 + 数量、行内小方标记、项目色块链接、相对时间；
 *   4) 全部项目：页头统计 + 搜索/分组/视图，卡片与列表；
 *   5) 项目详情：标识块 + 三个大数字 + 切换项目 / 打开目录，工程 / 产出；
 *   6) 检查器：380px、可拖动、标记 / 备注 / 改名 / 完整路径；
 *   7) 设置：独立页面 + 页内 210px 菜单 + 返回；
 *   8) 引导：居中一屏一步，无左侧步骤菜单。
 *
 * 截图输出：screenshots/v3.0-rc.12（由 runner 通过 PST_CAPTURE_DIR 指定）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc12-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const rect = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;'
    + 'var r=e.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),left:Math.round(r.left),right:Math.round(r.right),top:Math.round(r.top),bottom:Math.round(r.bottom)};})()');
  const css = (sel, prop) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');'
    + 'return e?getComputedStyle(e)[' + JSON.stringify(prop) + ']:null;})()');
  const shot = async name => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const REL_RE = /^(刚刚|\d+ 分钟前|\d+ 小时前|昨天 \d{2}:\d{2}|周[一二三四五六日]|\d+ 天前|\d{4}-\d{2}-\d{2})$/;

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1440, 900); } catch (e) {}
  await sleep(400);

  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.12', '运行版本为 3.0.0-rc.12', await js('window.__pst.stateVersion()'));

  /* ---------------- 1. 外壳 ---------------- */
  const shell = await js('(function(){'
    + 'var sb=document.querySelector(".sidebar"),tb=document.querySelector(".titlebar");'
    + 'var navs=document.querySelectorAll(".sidebar .tb-nav .navi");'
    + 'var cs=sb?getComputedStyle(sb):null;'
    + 'var cur=document.querySelector(".sidebar .tb-nav .navi.is-cur");'
    + 'var bar=cur?getComputedStyle(cur,"::before"):null;'
    + 'return {sidebar:!!sb,sideW:sb?Math.round(sb.getBoundingClientRect().width):0,'
    + 'navCount:navs.length,navLabels:Array.prototype.map.call(navs,function(n){return n.textContent.trim();}),'
    + 'titlebar:!!tb,titlebarH:tb?Math.round(tb.getBoundingClientRect().height):0,'
    + 'titlebarNav:!!document.querySelector(".titlebar .tb-nav"),hasSearch:!!document.querySelector(".tb-search,.tb-kbd"),'
    + 'brand:!!document.querySelector(".tb-brand .tb-logo")&&!!document.querySelector(".tb-brand .tb-name"),'
    + 'ver:(document.getElementById("tb-ver")||{}).textContent||"",'
    + 'win:document.querySelectorAll(".tb-win .winbtn").length,'
    + 'curBg:cur?getComputedStyle(cur).backgroundColor:"",barW:bar?bar.width:"",barBg:bar?bar.backgroundColor:""};})()');
  check(shell.sidebar && shell.sideW === 240, '保留 240px 左侧导航栏', shell && shell.sideW);
  check(shell.navCount === 4 && shell.navLabels.join('/') === '最近改动/全部项目/项目详情/设置',
    '左侧导航垂直排列 4 项', shell.navLabels.join(' | '));
  check(shell.curBg === 'rgb(214, 241, 236)' && shell.barW === '3px' && shell.barBg !== 'rgba(0, 0, 0, 0)',
    '导航选中态为 Jade Wash + 左侧 3px 条', shell && (shell.curBg + ' / ' + shell.barW));
  check(shell.titlebar && shell.titlebarH >= 44 && shell.titlebarH <= 48, '标题栏高 44–48px', shell.titlebarH);
  check(!shell.titlebarNav, '导航不在标题栏里');
  check(!shell.hasSearch, '标题栏没有搜索框与 Ctrl K');
  check(shell.brand, '标题栏左侧有 logo + 产品名');
  check(shell.win === 3, '标题栏右侧有窗口按钮', shell.win);
  check(shell.ver === 'v3.0.0-rc.12', '标题栏显示版本号 v3.0.0-rc.12', shell.ver);

  const contentLeft = await js('(function(){var e=document.querySelector(".main");return e?Math.round(e.getBoundingClientRect().left):-1;})()');
  check(contentLeft === 240, '内容区紧接 240px 侧栏，无额外留白', contentLeft);

  // 更新胶囊：位于标题栏右侧（版本与窗口按钮之间）
  check(await js('document.getElementById("tb-update").hidden === true'), '未发现新版本时不显示更新胶囊');
  await js('window.__pst.setUpdateState({ status: "available", currentVersion: "3.0.0-rc.12", latestVersion: "3.0.0-rc.13" })');
  const pill = await js('(function(){var e=document.getElementById("tb-update");if(!e)return null;'
    + 'var r=e.getBoundingClientRect(),tb=document.querySelector(".titlebar").getBoundingClientRect();'
    + 'return {hidden:e.hidden,text:e.textContent.trim(),left:Math.round(r.left),right:Math.round(r.right),tbRight:Math.round(tb.right)};})()');
  check(!!pill && !pill.hidden && pill.text.indexOf('发现新版本 v3.0.0-rc.13') >= 0,
    '发现新版本时显示「发现新版本 vX.Y.Z」', pill && pill.text);
  check(!!pill && pill.left > 900 && pill.right < pill.tbRight, '更新胶囊位于标题栏右侧', pill && (pill.left + '–' + pill.right));
  await shot('10-update-pill.png');
  await js('window.__pst.setUpdateState({ status: "idle" })');

  /* ---------------- 2. 字重与字号 ---------------- */
  await js('window.__pst.apply({ page: "recent", select: null })');
  await waitJs('!!document.querySelector(".page-recent")', 10000);
  const typo = await js('(function(){'
    + 'function cs(s){var e=document.querySelector(s);return e?getComputedStyle(e):null;}'
    + 'var pt=cs(".ph-title"),rn=cs(".page-recent .erow .row-name"),note=cs(".page-recent .erow .row-note"),body=getComputedStyle(document.body);'
    + 'var max=0;document.querySelectorAll("body *").forEach(function(el){if(!el.textContent||!el.textContent.trim())return;'
    + 'var w=parseInt(getComputedStyle(el).fontWeight,10)||0;if(w>max)max=w;});'
    + 'return {max:max,body:body.fontSize,title:pt?pt.fontSize+"/"+pt.fontWeight:"",row:rn?rn.fontSize+"/"+rn.fontWeight:"",'
    + 'note:note?note.fontSize+"/"+note.fontWeight:"",titleLs:pt?pt.letterSpacing:null};})()');
  check(typo.max <= 500, '全站最大字重 500（无 600/700）', typo.max);
  check(typo.body === '13px', '正文 13px', typo.body);
  check(typo.title === '20px/500', '页面标题 20px / 500', typo.title);
  check(typo.row === '15px/500', '行标题 15px / 500', typo.row);
  check(typo.note === '12px/400', '次要文字 12px / 400', typo.note);
  check(typo.titleLs === 'normal' || typo.titleLs === '0px', '中文标题无字距', typo.titleLs);

  /* ---------------- 3. 最近改动 ---------------- */
  const recent = await js('(function(){'
    + 'var page=document.querySelector(".page-recent");if(!page)return null;'
    + 'var gh=page.querySelector(".gh"),ghT=gh?gh.querySelector(".gh-t"):null,ghN=gh?gh.querySelector(".gh-n"):null;'
    + 'var row=page.querySelector(".erow"),mark=row?row.querySelector(".mrow"):null,link=row?row.querySelector(".plink"):null;'
    + 'var time=row?row.querySelector(".c-time"):null;'
    + 'return {headH:Math.round(page.querySelector(".pagehead").getBoundingClientRect().height),'
    + 'thead:!!page.querySelector(".thead"),groups:page.querySelectorAll(".grp").length,'
    + 'ghT:ghT?ghT.textContent.trim():"",ghColor:ghT?getComputedStyle(ghT).color:"",ghWeight:ghT?getComputedStyle(ghT).fontWeight:"",'
    + 'ghCount:ghN?ghN.textContent.trim():"",ghLine:gh?!!gh.querySelector(".gh-line"):false,'
    + 'rowH:row?Math.round(row.getBoundingClientRect().height):0,'
    + 'mark:mark?{t:mark.textContent.trim(),w:Math.round(mark.getBoundingClientRect().width),h:Math.round(mark.getBoundingClientRect().height)}:null,'
    + 'avatar:!!(link&&link.querySelector(".pavatar")),linkText:link?link.textContent.trim():"",'
    + 'rel:time?time.textContent.trim():"",title:time?time.getAttribute("title"):""};})()');
  check(!!recent && recent.headH === 64, '页面头 64px', recent && recent.headH);
  check(!!recent && !recent.thead, '最近改动没有表头，直接按分组列出');
  check(!!recent && recent.groups >= 1 && /^(今天|昨天|本周|更早)$/.test(recent.ghT), '分组标题为今天 / 昨天 / 本周 / 更早', recent && recent.ghT);
  check(!!recent && recent.ghWeight === '500' && recent.ghColor === 'rgb(85, 90, 99)', '分组标题为小号灰字', recent && (recent.ghWeight + ' ' + recent.ghColor));
  check(!!recent && /^\d+ 条$/.test(recent.ghCount) && recent.ghLine, '分组右侧数量 + 细线', recent && recent.ghCount);
  check(!!recent && recent.rowH === 60, '最近改动行高 60px', recent && recent.rowH);
  check(!!recent && recent.mark && recent.mark.w === 22 && recent.mark.h === 22, '行左侧小方刻度标记 22×22', recent && JSON.stringify(recent.mark));
  check(!!recent && recent.avatar && /›$/.test(recent.linkText), '项目名带小方色块、可点并以 › 结尾', recent && recent.linkText);
  check(!!recent && REL_RE.test(recent.rel), '时间为相对时间', recent && recent.rel);
  check(!!recent && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(recent.title || ''), '悬停显示完整时间', recent && recent.title);
  await shot('01-recent.png');

  /* ---------------- 4. 全部项目 ---------------- */
  await js('window.__pst.apply({ page: "all", wallMode: "cards", wallGroup: "none" })');
  await waitJs('document.querySelectorAll(".wcard").length > 0', 10000);
  const cards = await js('(function(){var cs=document.querySelectorAll(".wcard");if(!cs.length)return null;'
    + 'var c=cs[0],name=c.querySelector(".wcard-name"),top=c.querySelector(".wcard-top"),foot=c.querySelector(".wcard-foot");'
    + 'var ncs=getComputedStyle(name),ccs=getComputedStyle(c);'
    + 'return {count:cs.length,name:ncs.fontSize+"/"+ncs.fontWeight,'
    + 'avatar:!!top.querySelector(".pavatar"),id:(top.querySelector(".wcard-id")||{}).textContent||"",'
    + 'client:(top.querySelector(".wcard-client")||{}).textContent||"",'
    + 'active:!!c.querySelector(".badge-active"),'
    + 'meta:(c.querySelector(".wcard-meta")||{}).textContent||"",'
    + 'border:getComputedStyle(foot).borderTopWidth,shadow:ccs.boxShadow,left:ccs.borderLeftWidth,go:foot.textContent.trim()};})()');
  check(!!cards && cards.count === 8, '全部项目卡片显示 8 个项目', cards && cards.count);
  check(!!cards && cards.avatar && !!cards.id && !!cards.client && cards.active,
    '卡片首行：编号色块 + 编号 + 客户 + 当前激活', cards && (cards.id + ' / ' + cards.client));
  check(!!cards && cards.name === '16px/500', '卡片项目名 16px / 500', cards && cards.name);
  check(!!cards && /工程/.test(cards.meta) && /主/.test(cards.meta) && /重点/.test(cards.meta), '卡片统计为工程 · 主 · 重点', cards && cards.meta);
  check(!!cards && cards.border === '1px' && cards.shadow === 'none' && cards.left === '1px',
    '卡片无阴影、无左色条', cards && (cards.border + ' / ' + cards.shadow + ' / ' + cards.left));
  check(!!cards && /进入项目.*›/.test(cards.go), '卡片底部：相对时间 + 进入项目 ›', cards && cards.go);
  await shot('02-all-cards.png');

  await js('window.__pst.apply({ page: "all", wallMode: "list" })');
  await waitJs('!!document.querySelector(".wrow")', 10000);
  const wall = await js('(function(){var page=document.querySelector(".page-wall");if(!page)return null;'
    + 'var head=page.querySelector(".pagehead-wall"),row=page.querySelector(".wrow"),thead=page.querySelector(".thead-wall");'
    + 'var sub=head?head.querySelector(".ph-sub"):null;'
    + 'return {sub:sub?sub.textContent.trim():"",search:!!head.querySelector(".searchbox"),'
    + 'groupSeg:(head.querySelector(".ph-groupseg")||{}).textContent||"",modeSeg:!!head.querySelector("[data-key=cards]"),'
    + 'thead:!!thead,cols:thead?thead.children.length:0,'
    + 'id:!!row.querySelector(".w-id .pavatar"),rowH:Math.round(row.getBoundingClientRect().height),'
    + 'mod:(row.querySelector(".w-mod")||{}).textContent||""};})()');
  check(!!wall && /\d+ 个项目 · \d+ 个工程 · /.test(wall.sub), '全部项目页头显示项目数 / 工程数 / 占用', wall && wall.sub);
  check(!!wall && wall.search && wall.groupSeg && wall.modeSeg, '页头右侧有搜索 + 分组切换 + 列表/卡片切换');
  check(!!wall && wall.thead && wall.cols === 7 && wall.id, '列表视图为 7 列表格，首列为编号色块', wall && wall.cols);
  check(!!wall && wall.rowH === 52, '列表行高 52px', wall && wall.rowH);
  check(!!wall && REL_RE.test(wall.mod), '列表最后改动为相对时间', wall && wall.mod);
  await shot('03-all-list.png');

  /* ---------------- 5. 项目详情 ---------------- */
  const projects = await js('window.__pst.stateProjects()');
  const proj = projects && projects[0];
  check(!!proj, '有可用的示例项目');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .phead-name")', 10000);
  const head = await js('(function(){var p=document.querySelector(".phead");if(!p)return null;'
    + 'var nums=Array.prototype.map.call(p.querySelectorAll(".phead-nums .pnum"),function(n){var b=n.querySelector("b"),s=n.querySelector("span");'
    + 'var bc=b?getComputedStyle(b):null,sc=s?getComputedStyle(s):null;'
    + 'return {v:b?b.textContent.trim():"",l:s?s.textContent.trim():"",f:bc?bc.fontSize+"/"+bc.fontWeight:"",lf:sc?sc.fontSize:null};});'
    + 'var seg=p.querySelector(".phead-row5 .segseg"),box=p.querySelector(".phead-row5 .searchbox");'
    + 'return {h:Math.round(p.getBoundingClientRect().height),avatar:!!p.querySelector(".phead-idblock .pavatar"),'
    + 'name:(p.querySelector(".phead-name")||{}).textContent||"",meta:(p.querySelector(".phead-meta")||{}).textContent||"",'
    + 'path:!!p.querySelector(".phead-path"),nums:nums,'
    + 'switch:(p.querySelector("#detail-proj-switch")||{}).tagName||"",switchOpts:p.querySelectorAll("#detail-proj-switch option").length,'
    + 'open:!!p.querySelector(\'.phead-actions [data-act="open-folder"]\'),'
    + 'segFirst:!!(seg&&box)&&seg.getBoundingClientRect().left<=box.getBoundingClientRect().left,'
    + 'filter:!!p.querySelector("[data-ekind]"),rows:document.querySelectorAll(".page-detail .erow").length,'
    + 'rowH:document.querySelector(".page-detail .erow")?Math.round(document.querySelector(".page-detail .erow").getBoundingClientRect().height):0};})()');
  check(!!head && head.h <= 200, '项目详情头部高度 ≤ 200px', head && head.h);
  check(!!head && head.avatar && head.name === proj.name && head.path, '详情头部：标识块 + 项目名 + 路径', head && head.name);
  check(!!head && head.meta.indexOf(proj.id) >= 0 && head.meta.indexOf(proj.client) >= 0, '详情头部显示编号 / 客户', head && head.meta.trim());
  check(!!head && head.nums.length === 3 && head.nums.map(n => n.l).join(',') === '工程,产出,标准目录',
    '右侧三个大数字：工程 / 产出 / 标准目录', head && JSON.stringify(head.nums));
  check(!!head && head.nums.every(n => n.f === '20px/500' && n.lf === '11px'), '大数字 20px / 500，标签 11px', head && JSON.stringify(head.nums.map(n => n.f)));
  check(!!head && head.switch === 'SELECT' && head.switchOpts === 8 && head.open, '右上切换项目下拉 + 打开项目目录', head && (head.switchOpts + ' / ' + head.open));
  check(!!head && head.segFirst && head.filter && head.rows > 0, '工程页：分段 + 搜索 + 类型筛选 + 工程行', head && head.rows);
  check(!!head && head.rowH === 60, '工程行高 60px', head && head.rowH);
  await shot('04-detail-eng.png');

  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .orow")', 10000);
  const out = await js('(function(){var p=document.querySelector(".page-detail");if(!p)return null;'
    + 'return {tabs:Array.prototype.map.call(p.querySelectorAll("[data-ocat]"),function(b){return b.textContent.trim();}),'
    + 'rows:p.querySelectorAll(".orow").length,final:!!p.querySelector(".orow .ocat-FINAL"),'
    + 'open:!!p.querySelector(\'.orow [data-act="open-file"]\'),folder:!!p.querySelector(\'.orow [data-act="show-in-folder"]\')};})()');
  check(!!out && out.tabs.length === 5 && out.tabs.some(t => /草稿/.test(t)) && out.tabs.some(t => /审片/.test(t)) &&
    out.tabs.some(t => /最终交付/.test(t)) && out.tabs.some(t => /封面/.test(t)),
    '产出页分类：草稿 / 审片 / 最终交付 / 封面（带数量）', out && out.tabs.join(' | '));
  check(!!out && out.rows > 0 && out.open && out.folder, '产出行含打开与在文件夹中显示', out && out.rows);
  await shot('05-detail-out.png');

  /* ---------------- 6. 检查器 ---------------- */
  const recentKey = await js('(function(){var gs=window.__pst.stateRecent(),out=null;'
    + 'gs.forEach(function(g){if(!out&&g.items&&g.items.length)out=g.items[0].key;});return out;})()');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailSelected: recentKey, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector("#inspector")', 10000);
  const insp = await js('(function(){var i=document.querySelector("#inspector");if(!i)return null;'
    + 'var fields=Array.prototype.map.call(i.querySelectorAll(".insp-body .ifield"),function(f){var h=f.querySelector(".ifield-h");return h?h.textContent.trim():"";});'
    + 'var meta=Array.prototype.map.call(i.querySelectorAll(".meta-row > span"),function(s){return s.textContent.trim();});'
    + 'var title=i.querySelector(".insp-title"),path=i.querySelector(".pathbox"),copy=i.querySelector(\'[data-act="copy"]\');'
    + 'var cs=title?getComputedStyle(title):null;'
    + 'return {w:Math.round(i.getBoundingClientRect().width),split:!!document.getElementById("insp-split"),'
    + 'title:cs?cs.fontSize+"/"+cs.fontWeight:null,fields:fields,meta:meta,'
    + 'pathMono:path?getComputedStyle(path).fontFamily.indexOf("Mono")>=0:false,copy:!!copy};})()');
  check(!!insp && insp.w === 380 && insp.split, '检查器默认 380px 且可拖动', insp && insp.w);
  check(!!insp && insp.title === '16px/500', '检查器工程名 16px / 500', insp && insp.title);
  check(!!insp && insp.fields.length === 5 && insp.fields[0].indexOf('标记') === 0 && insp.fields[1].indexOf('备注') === 0 &&
    insp.fields[2].indexOf('工程改名') === 0 && insp.fields[3].indexOf('完整路径') === 0 && insp.fields[4].indexOf('元信息') === 0,
    '检查器：标记 / 备注 / 改名 / 完整路径 / 元信息', insp && insp.fields.join(' | '));
  check(!!insp && insp.pathMono && insp.copy, '完整路径等宽且可复制');
  check(!!insp && insp.meta.join(',') === '最近修改,大小,所在目录,工程类型,所属项目', '检查器元信息完整', insp && insp.meta.join(' | '));
  await shot('06-inspector.png');

  /* ---------------- 7. 设置独立页面 ---------------- */
  await js('window.__pst.apply({ page: "settings", settingsSection: "root" })');
  await waitJs('!!document.querySelector(".page-settings .setnav")', 10000);
  const settings = await js('(function(){var page=document.querySelector(".page-settings");if(!page)return null;'
    + 'var nav=page.querySelector(".setnav"),items=page.querySelectorAll(".setnav-i"),on=page.querySelector(".setnav-i.is-on");'
    + 'var bar=on?getComputedStyle(on,"::before"):null;var main=page.querySelector(".setmain");'
    + 'var rows=Array.prototype.map.call(page.querySelectorAll(".formrow,.rules,.rtree"),function(e){return Math.round(e.getBoundingClientRect().width);});'
    + 'return {title:(page.querySelector(".ph-title")||{}).textContent||"",back:!!page.querySelector(\'[data-act="back-from-settings"]\'),'
    + 'navW:nav?Math.round(nav.getBoundingClientRect().width):0,count:items.length,'
    + 'labels:Array.prototype.map.call(items,function(n){return n.textContent.trim();}),'
    + 'on:(on||{}).textContent||"",barW:bar?bar.width:"",barBg:bar?bar.backgroundColor:"",'
    + 'mainW:main?Math.round(main.getBoundingClientRect().width):0,maxRow:rows.length?Math.max.apply(null,rows):0};})()');
  check(!!settings && settings.title === '设置' && settings.back, '设置是独立页面：标题「设置」+ 返回按钮', settings && settings.title);
  check(!!settings && settings.navW >= 200 && settings.navW <= 220, '设置页内菜单宽 200–220px', settings && settings.navW);
  check(!!settings && settings.count === 5 && ['项目根目录', '默认值', '软件与插件', '规则模板', '关于'].every(l => settings.labels.indexOf(l) >= 0),
    '设置页内菜单 5 个分项', settings && settings.labels.join(' | '));
  check(!!settings && settings.on === '项目根目录' && settings.barW === '3px' && settings.barBg !== 'rgba(0, 0, 0, 0)',
    '设置菜单选中态 Jade Wash + 左侧 3px 条', settings && (settings.on + ' / ' + settings.barW));
  check(!!settings && settings.maxRow <= 720, '设置表单最大宽度 720px', settings && settings.maxRow);
  await shot('07-settings-root.png');

  await click('[data-setnav="about"]');
  await waitJs('!!document.querySelector(\'[data-set-panel="about"]\')', 8000);
  check(await js('(function(){var e=document.querySelector(".setnav-i.is-on");return !!e&&e.textContent.trim()==="关于";})()'),
    '设置页内菜单可切换并保持选中态');
  await shot('08-settings-about.png');

  /* ---------------- 8. 引导 ---------------- */
  await js('window.__pst.apply({ onboardingStep: 1 })');
  await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 8000);
  const ob = await js('(function(){var card=document.querySelector(".ob-card"),stage=document.querySelector(".ob-stage");'
    + 'if(!card||!stage)return null;var r=card.getBoundingClientRect(),s=stage.getBoundingClientRect();'
    + 'return {side:!!document.querySelector(".ob-side,.ob-steps"),w:Math.round(r.width),'
    + 'center:Math.abs((r.left+r.width/2)-(s.left+s.width/2)),steps:document.querySelectorAll(".ob-dot").length};})()');
  check(!!ob && !ob.side && ob.center < 4, '引导为浅色居中一屏一步，无左侧步骤菜单', ob && ('center ' + ob.center));
  check(!!ob && ob.steps === 4, '引导共 4 步', ob && ob.steps);
  await shot('09-onboarding.png');
  await js('window.__pst.apply({ onboarding: false, page: "recent" })');

  return finish(checks, dir, mode, 'rc12-shots-report.json');
}

function finish(checks, dir, mode, file) {
  const failed = checks.filter(c => !c.pass);
  console.log('[rc12-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, file), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
