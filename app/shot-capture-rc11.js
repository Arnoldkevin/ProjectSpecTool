'use strict';

/* shot-capture-rc11.js — RC11 原型借鉴验收。
 *
 * 由 run-rc11-shots.js 启动真实 Electron，逐项验证本轮 6 条借鉴：
 *   1) 标题栏删除假搜索与 Ctrl K；
 *   2) 左侧更新胶囊出现 / 消失与点击定位「检查更新」；
 *   3) 最近改动：项目链接 ›、相对时间 + title 完整时间、行内小方标记；
 *   4) 检查器顺序与 16/600 工程名；
 *   5) 项目详情头部：标识块 + 名称 + 编号/客户/路径 + 三个大数字 + 工具行；
 *   6) 全部项目卡片信息顺序。
 *
 * 截图输出：screenshots/v3.0-rc.11（由 runner 通过 PST_CAPTURE_DIR 指定）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc11-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const css = (sel, prop) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');'
    + 'return e?getComputedStyle(e)[' + JSON.stringify(prop) + ']:null;})()');
  const textOf = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?e.textContent:"";})()');
  const rect = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;'
    + 'var r=e.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),left:Math.round(r.left),right:Math.round(r.right),top:Math.round(r.top),bottom:Math.round(r.bottom)};})()');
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
  await sleep(350);

  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.11', '运行版本为 3.0.0-rc.11', await js('window.__pst.stateVersion()'));

  /* ---------------- 1. 标题栏：无假搜索 / 无 Ctrl K ---------------- */
  const tb = await js('(function(){var t=document.querySelector(".titlebar");return {hasSearch:!!document.querySelector(".tb-search"),'
    + 'hasKbd:!!document.querySelector(".tb-kbd"),text:t?t.textContent:""};})()');
  check(!!tb && !tb.hasSearch && !tb.hasKbd, '标题栏没有搜索框与 Ctrl K 提示');
  check(!!tb && !/Ctrl\s*K/i.test(tb.text) && tb.text.indexOf('搜索项目或工程') < 0, '标题栏不再出现搜索文案');

  await js('window.__pst.apply({ page: "recent", select: null })');
  await waitJs('!!document.querySelector(".page-recent")', 10000);
  check(await js('!!document.querySelector("#recent-search")'), '最近改动页内搜索框保留');
  await shot('01-recent.png');

  /* ---------------- 3. 最近改动行内细节 ---------------- */
  const rel = await js('(function(){var e=document.querySelector(".page-recent .erow .c-time");if(!e)return null;'
    + 'return {text:e.textContent.trim(),title:e.getAttribute("title")};})()');
  check(!!rel && REL_RE.test(rel.text), '最近改动时间显示为相对时间', rel && rel.text);
  check(!!rel && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(rel.title || ''), '相对时间悬停 title 为完整日期时间', rel && rel.title);

  const link = await js('(function(){var e=document.querySelector(".page-recent .erow .plink");if(!e)return null;'
    + 'return {tag:e.tagName,text:e.textContent.trim(),proj:e.getAttribute("data-proj")||"",hasChev:!!e.querySelector(".plink-chev")};})()');
  check(!!link && link.tag === 'BUTTON' && link.hasChev && /›$/.test(link.text) && !!link.proj,
    '最近改动项目名为可点链接并以 › 结尾', link && link.text);

  const mark = await js('(function(){var e=document.querySelector(".page-recent .erow .mrow");if(!e)return null;'
    + 'var r=e.getBoundingClientRect(),cs=getComputedStyle(e);'
    + 'return {text:e.textContent.trim(),size:cs.fontSize,w:Math.round(r.width),h:Math.round(r.height)};})()');
  check(!!mark && mark.size === '11px' && Math.abs(mark.w - mark.h) <= 1 && /^[主重测–]$/.test(mark.text),
    '行内标记为 11px 小方刻度（主/重/测）', mark && (mark.text + ' ' + mark.w + '×' + mark.h + ' ' + mark.size));

  const rowGeom = await js('(function(){var e=document.querySelector(".page-recent .erow");if(!e)return null;'
    + 'var t=e.querySelector(".c-time"),n=e.querySelector(".c-name");'
    + 'return {h:Math.round(e.getBoundingClientRect().height),timeAlign:t?getComputedStyle(t).textAlign:null,'
    + 'nameAlign:n?getComputedStyle(n).textAlign:null};})()');
  check(!!rowGeom && rowGeom.h >= 56 && rowGeom.timeAlign === 'right' && rowGeom.nameAlign === 'left',
    '行高与数字右对齐 / 名称左对齐保持 RC10', rowGeom && (rowGeom.h + 'px ' + rowGeom.timeAlign + '/' + rowGeom.nameAlign));

  /* ---------------- 2. 顶部更新胶囊 ---------------- */
  check(await js('document.getElementById("tb-update").hidden === true'), '未发现新版本时不显示更新胶囊');
  await js('window.__pst.setUpdateState({ status: "available", currentVersion: "3.0.0-rc.11", latestVersion: "3.0.0-rc.12" })');
  const pill = await js('(function(){var e=document.getElementById("tb-update");if(!e)return null;'
    + 'var b=document.querySelector(".tb-brand").getBoundingClientRect(),r=e.getBoundingClientRect();'
    + 'return {hidden:e.hidden,text:e.textContent.trim(),left:Math.round(r.left),brandRight:Math.round(b.right)};})()');
  check(!!pill && !pill.hidden && pill.text.indexOf('发现新版本 v3.0.0-rc.12') >= 0, '发现新版本时标题栏显示「发现新版本 vX.Y.Z」', pill && pill.text);
  check(!!pill && pill.left >= pill.brandRight && pill.left < 420, '更新胶囊位于标题栏左侧（logo 右边）', pill && (pill.left + 'px / logo 右 ' + pill.brandRight + 'px'));
  await shot('05-update-pill.png');

  const clicked = await click('#tb-update');
  const aboutShown = await waitJs('!!document.querySelector(".page-settings [data-set-panel=\\"about\\"]")', 10000);
  const focused = await waitJs('(function(){var e=document.activeElement;return !!e && e.getAttribute && e.getAttribute("data-act")==="check-update";})()', 5000);
  check(clicked && aboutShown && (await js('window.__pst.pageName()')) === 'settings' && (await js('window.__pst.settingsSection()')) === 'about',
    '点击更新胶囊进入 设置 → 关于');
  check(focused, '更新胶囊点击后定位到「检查更新」按钮');

  await js('window.__pst.setUpdateState({ status: "up-to-date", currentVersion: "3.0.0-rc.11", latestVersion: "3.0.0-rc.11" })');
  check(await js('document.getElementById("tb-update").hidden === true'), '已是最新版本时不显示更新胶囊');
  await js('window.__pst.setUpdateState({ status: "error", error: "无法连接更新源" })');
  check(await js('document.getElementById("tb-update").hidden === true'), '检查更新失败时不显示更新胶囊');
  await js('window.__pst.setUpdateState({ status: "idle" })');

  /* ---------------- 4. 检查器顺序 ---------------- */
  const recentKey = await js('(function(){var gs=window.__pst.stateRecent(),out=null;'
    + 'gs.forEach(function(g){if(!out&&g.items&&g.items.length)out=g.items[0].key;});return out;})()');
  check(!!recentKey, '有可用的示例工程');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: recentKey }) + ')');
  await waitJs('!!document.querySelector("#inspector")', 10000);

  const insp = await js('(function(){var i=document.querySelector("#inspector");if(!i)return null;'
    + 'var head=i.querySelector(".insp-head"),kids=head?Array.prototype.map.call(head.children,function(e){return e.className;}):[];'
    + 'var fields=Array.prototype.map.call(i.querySelectorAll(".insp-body .ifield"),function(f){var h=f.querySelector(".ifield-h");return h?h.textContent.trim():"";});'
    + 'var acts=Array.prototype.map.call(i.querySelectorAll(".insp-acts .btn"),function(b){return b.textContent.trim();});'
    + 'var meta=Array.prototype.map.call(i.querySelectorAll(".meta-row > span"),function(s){return s.textContent.trim();});'
    + 'var title=i.querySelector(".insp-title"),path=i.querySelector(".pathbox"),copy=i.querySelector(\'[data-act="copy"]\');'
    + 'var cs=title?getComputedStyle(title):null;'
    + 'return {kids:kids,fields:fields,acts:acts,meta:meta,titleSize:cs?cs.fontSize:null,titleWeight:cs?cs.fontWeight:null,'
    + 'pathMono:path?getComputedStyle(path).fontFamily.indexOf("Mono")>=0:false,hasCopy:!!copy,'
    + 'width:Math.round(i.getBoundingClientRect().width),split:!!document.getElementById("insp-split")};})()');
  const titleIdx = insp ? insp.kids.findIndex(c => c.indexOf('insp-title') >= 0) : -1;
  const projIdx = insp ? insp.kids.findIndex(c => c.indexOf('insp-proj') >= 0) : -1;
  const actsIdx = insp ? insp.kids.findIndex(c => c.indexOf('insp-acts') >= 0) : -1;
  check(!!insp && titleIdx >= 0 && projIdx > titleIdx && actsIdx > projIdx, '检查器头部顺序：工程名 → 所属项目 → 操作按钮', insp && insp.kids.join(' | '));
  check(!!insp && insp.titleSize === '16px' && insp.titleWeight === '600', '检查器工程名 16px / 600', insp && (insp.titleSize + ' / ' + insp.titleWeight));
  check(!!insp && insp.acts.length === 2 && insp.acts[0] === '打开工程' && insp.acts[1] === '在文件夹中显示', '检查器提供打开工程 + 在文件夹中显示', insp && insp.acts.join(' | '));
  check(!!insp && insp.fields.length === 5 && insp.fields[0].indexOf('标记') === 0 && insp.fields[1].indexOf('备注') === 0 &&
    insp.fields[2].indexOf('工程改名') === 0 && insp.fields[3].indexOf('完整路径') === 0 && insp.fields[4].indexOf('元信息') === 0,
    '检查器字段顺序：标记 → 备注 → 工程改名 → 完整路径 → 元信息', insp && insp.fields.join(' | '));
  check(!!insp && insp.pathMono && insp.hasCopy, '完整路径等宽且可复制');
  const metaWant = ['最近修改', '大小', '所在目录', '工程类型', '所属项目'];
  check(!!insp && metaWant.every((t, i) => insp.meta[i] === t), '检查器元信息按最近修改 / 大小 / 所在目录 / 工程类型 / 所属项目排列', insp && insp.meta.join(' | '));
  const metaTime = await js('(function(){var rows=document.querySelectorAll("#inspector .meta-row");for(var i=0;i<rows.length;i++){'
    + 'var k=rows[i].querySelector("span"),v=rows[i].querySelector("b");if(k&&k.textContent.trim()==="最近修改")return v?v.textContent.trim():"";}return "";})()');
  check(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(metaTime), '检查器最近修改显示完整时间', metaTime);
  check(!!insp && insp.width === 380 && insp.split, '检查器默认宽度 380px 且可拖动', insp && insp.width);
  await shot('04-inspector.png');

  /* ---------------- 5. 项目详情头部 ---------------- */
  const projects = await js('window.__pst.stateProjects()');
  const proj = projects && projects[0];
  check(!!proj, '有可用的示例项目');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .phead-name")', 10000);
  const head = await js('(function(){var p=document.querySelector(".phead");if(!p)return null;'
    + 'var nums=Array.prototype.map.call(p.querySelectorAll(".phead-nums .pnum"),function(n){var b=n.querySelector("b"),s=n.querySelector("span");'
    + 'var bcs=b?getComputedStyle(b):null,scs=s?getComputedStyle(s):null;'
    + 'return {v:b?b.textContent.trim():"",l:s?s.textContent.trim():"",bf:bcs?bcs.fontSize:null,bw:bcs?bcs.fontWeight:null,lf:scs?scs.fontSize:null};});'
    + 'var r5=p.querySelector(".phead-row5"),kids=r5?Array.prototype.map.call(r5.children,function(e){return e.className;}):[];'
    + 'var r=p.getBoundingClientRect(),r1=p.querySelector(".phead-row1").getBoundingClientRect(),r5r=r5?r5.getBoundingClientRect():null;'
    + 'return {height:Math.round(r.height),gap:r5r?Math.round((r5r.top-r1.bottom)*10)/10:null,'
    + 'avatar:!!p.querySelector(".phead-idblock .pavatar"),name:(p.querySelector(".phead-name")||{}).textContent||"",'
    + 'meta:(p.querySelector(".phead-meta")||{}).textContent||"",path:!!p.querySelector(".phead-path"),'
    + 'nums:nums,kids:kids,search:!!r5&&!!r5.querySelector(".searchbox"),filter:!!r5&&!!r5.querySelector("[data-ekind]")};})()');
  check(!!head && head.height <= 200, '项目详情头部高度 ≤ 200px', head && head.height);
  check(!!head && head.avatar && head.name === proj.name && head.path, '详情头部左侧：标识色块 + 项目名 + 路径', head && head.name);
  check(!!head && head.meta.indexOf(proj.id) >= 0 && head.meta.indexOf(proj.client) >= 0, '详情头部副行显示编号 / 客户', head && head.meta.trim());
  check(!!head && head.nums.length === 3 && head.nums.map(n => n.l).join(',') === '工程,产出,标准目录', '右侧三个大数字为工程 / 产出 / 标准目录', head && JSON.stringify(head.nums));
  check(!!head && head.nums.every(n => n.bf === '20px' && n.bw === '600' && n.lf === '11px'), '大数字 20px/600，标签 11px 弱化', head && JSON.stringify(head.nums.map(n => n.bf + '/' + n.bw + ' ' + n.lf)));
  check(!!head && head.kids.length >= 3 && head.kids[0].indexOf('segseg') >= 0 && head.search && head.filter, '工具行依次为分段（工程/产出/结构）+ 搜索 + 类型筛选', head && head.kids.join(' | '));
  await shot('03-detail.png');

  /* ---------------- 6. 全部项目卡片 ---------------- */
  await js('window.__pst.apply({ page: "all", wallMode: "cards", wallGroup: "none" })');
  await waitJs('document.querySelectorAll(".wcard").length > 0', 10000);
  const card = await js('(function(){var cards=document.querySelectorAll(".wcard");if(!cards.length)return null;'
    + 'var c=cards[0],top=c.querySelector(".wcard-top"),name=c.querySelector(".wcard-name"),meta=c.querySelector(".wcard-meta"),foot=c.querySelector(".wcard-foot");'
    + 'if(!top||!name||!meta||!foot)return null;'
    + 'var active=document.querySelector(".wcard .badge-active");'
    + 'var actTop=active?active.closest(".wcard-top"):null;'
    + 'var ncs=getComputedStyle(name),ccs=getComputedStyle(c),fcs=getComputedStyle(foot);'
    + 'return {count:cards.length,kids:Array.prototype.map.call(c.children,function(e){return e.className;}),'
    + 'topKids:Array.prototype.map.call(top.children,function(e){return e.className;}),'
    + 'avatar:!!top.querySelector(".pavatar"),id:(top.querySelector(".wcard-id")||{}).textContent||"",'
    + 'client:(top.querySelector(".wcard-client")||{}).textContent||"",hasActive:!!active,activeAtEnd:!!actTop&&actTop.lastElementChild===active,'
    + 'nameSize:ncs.fontSize,nameWeight:ncs.fontWeight,'
    + 'meta:Array.prototype.map.call(meta.querySelectorAll("span"),function(s){return s.textContent.trim();}),'
    + 'footBorder:fcs.borderTopWidth,footText:foot.textContent.trim(),shadow:ccs.boxShadow,border:ccs.borderTopWidth,left:ccs.borderLeftWidth};})()');
  check(!!card && card.count === 8, '卡片视图显示 8 个项目', card && card.count);
  check(!!card && card.kids.length === 4 && card.kids[0].indexOf('wcard-top') === 0 && card.kids[1].indexOf('wcard-name') === 0 &&
    card.kids[2].indexOf('wcard-meta') === 0 && card.kids[3].indexOf('wcard-foot') === 0,
    '卡片顺序：编号行 → 项目名 → 统计 → 底部', card && card.kids.join(' | '));
  check(!!card && card.avatar && !!card.id && !!card.client && card.hasActive && card.activeAtEnd,
    '卡片第一行：编号色块 + 编号 + 客户（右侧当前激活）', card && (card.id + ' / ' + card.client));
  check(!!card && card.nameSize === '16px' && card.nameWeight === '500', '卡片项目名 16px / 500', card && (card.nameSize + ' / ' + card.nameWeight));
  check(!!card && card.meta.length === 3 && /工程$/.test(card.meta[0]) && /主$/.test(card.meta[1]) && /重点$/.test(card.meta[2]),
    '卡片第三行统计为工程 / 主 / 重点', card && card.meta.join(' | '));
  check(!!card && card.footBorder === '1px' && card.footText.indexOf('进入项目') >= 0 && card.footText.indexOf('›') >= 0,
    '卡片底部分隔线 + 最近时间 / 进入项目 ›', card && card.footText);
  check(!!card && card.shadow === 'none' && card.border === '1px' && card.left === '1px', '卡片无阴影、无左色条，保持 1px 描边', card && (card.shadow + ' / ' + card.border + ' / ' + card.left));
  await shot('02-all-cards.png');

  return finish(checks, dir, mode, 'rc11-shots-report.json');
}

function finish(checks, dir, mode, file) {
  const failed = checks.filter(c => !c.pass);
  console.log('[rc11-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, file), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
