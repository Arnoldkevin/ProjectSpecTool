'use strict';

/* shot-capture-rc10.js — RC10 版式收尾验收。
 *
 * 由 run-rc10-shots.js 启动真实 Electron，逐项验证本轮 12 条修改：
 *   详情头部去重 / 标题字重 500 / 设置父项展开不叠选中 / 设置 880px 与路径换行 /
 *   全部项目页头与窄窗工具行 / 规则区同网格 / 默认值表单同宽 / 数字列右对齐 /
 *   字号 16·11·11 / 设置无整页卡片 / 编号列 96px / 无 linear-gradient。
 *
 * 截图输出：screenshots/v3.0-rc.10（由 runner 通过 PST_CAPTURE_DIR 指定）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc10-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const rect = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;'
    + 'var r=e.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),left:Math.round(r.left),right:Math.round(r.right)};})()');
  const shot = async name => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const JADE_WASH = 'rgb(214, 241, 236)';

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1440, 900); } catch (e) {}
  await sleep(350);

  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.10', '运行版本为 3.0.0-rc.10', await js('window.__pst.stateVersion()'));

  /* ---------------- 一、最近改动：标题字重 / 数字列 / 字号 ---------------- */
  await js('window.__pst.apply({ page: "recent", select: null })');
  await waitJs('!!document.querySelector(".page-recent")', 10000);
  await shot('01-recent.png');
  check((await css('.page-recent .ph-title', 'fontWeight')) === '500', '页面标题字重 500', await css('.page-recent .ph-title', 'fontWeight'));
  const recentAlign = await js('(function(){var h=document.querySelector(".page-recent .thead .c-time"),'
    + 'r=document.querySelector(".page-recent .erow .c-time");'
    + 'return {h:h&&getComputedStyle(h).textAlign,r:r&&getComputedStyle(r).textAlign};})()');
  check(!!recentAlign && recentAlign.h === 'right' && recentAlign.r === 'right', '最近改动修改时间列右对齐', JSON.stringify(recentAlign));
  check((await css('.tb-kbd', 'fontSize')) === '11px', '标题栏快捷键提示字号 11px', await css('.tb-kbd', 'fontSize'));

  /* ---------------- 二、全部项目：页头 / 工具行 / 编号列 ---------------- */
  await js('window.__pst.apply({ page: "all", wallMode: "list", wallGroup: "none" })');
  await waitJs('!!document.querySelector(".page-wall")', 10000);
  check((await js('!document.querySelector(".pagehead-wall .ph-stats")')) === true, '全部项目页头不再重复统计');
  const statusText = await js('(document.querySelector(".page-wall .statusbar")||{}).textContent||""');
  check(/工程占用/.test(statusText), '占用信息并入底部状态栏', statusText.trim().slice(0, 60));
  check((await css('.pagehead-wall .ph-wallsegs', 'display')) === 'flex', '宽窗页头保留两个分段控件');
  check((await css('.wall-toolbar', 'display')) === 'none', '宽窗不显示 48px 工具行');
  const wId = await rect('.page-wall .w-id');
  check(!!wId && wId.w === 96, '项目编号列宽 96px', wId && wId.w);
  const wallAlign = await js('(function(){var o={};["w-cnt","w-out","w-mod"].forEach(function(k){'
    + 'var e=document.querySelector(".page-wall .wrow ."+k);o[k]=e?getComputedStyle(e).textAlign:null;});return o;})()');
  check(!!wallAlign && wallAlign['w-cnt'] === 'right' && wallAlign['w-out'] === 'right' && wallAlign['w-mod'] === 'right', '全部项目数字列右对齐', JSON.stringify(wallAlign));
  await shot('02-all-flat.png');

  await click('.pagehead-wall .ph-wallsegs [data-key="month"]');
  await waitJs('window.__pst.wallGroupMode() === "month"', 8000);
  check((await js('window.__pst.wallGroupTitles()')).length > 0, '按月份分组可用');
  await shot('03-all-month.png');

  /* 窄窗：两个分段移到 48px 工具行 */
  try { win.setContentSize(1280, 900); } catch (e) {}
  await sleep(350);
  check((await css('.pagehead-wall .ph-wallsegs', 'display')) === 'none', '窄窗页头隐藏两个分段');
  check((await css('.wall-toolbar', 'display')) === 'flex', '窄窗显示工具行');
  const tbRect = await rect('.page-wall .wall-toolbar');
  check(!!tbRect && tbRect.h === 48, '工具行高度 48px', tbRect && tbRect.h);
  check((await rect('.page-wall .w-id')).w === 88, '窄窗编号列宽 88px', (await rect('.page-wall .w-id')).w);
  await shot('04-all-narrow.png');
  await click('.wall-toolbar [data-key="list"]');
  await sleep(200);
  try { win.setContentSize(1440, 900); } catch (e) {}
  await sleep(350);

  /* ---------------- 三、项目详情头部 ---------------- */
  const projects = await js('window.__pst.stateProjects()');
  const proj = projects && projects[0];
  check(!!proj, '有可用的示例项目');
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: proj.path, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .phead-name")', 10000);
  const head = await js('(function(){'
    + 'var p=document.querySelector(".phead"),tl=p.querySelector(".phead-titleline"),sw=p.querySelector("#detail-proj-switch");'
    + 'var meta=p.querySelector(".phead-meta"),r4=p.querySelector(".phead-row4"),r5=p.querySelector(".phead-row5");'
    + 'var seg=r5.querySelector(":scope > .segseg"),sel=sw.options[sw.selectedIndex];'
    + 'return {nameCount:p.querySelectorAll(".phead-name").length,titleline:tl.textContent.trim(),'
    + 'switchLabel:p.textContent.indexOf("切换项目"),selectWidth:Math.round(sw.getBoundingClientRect().width),'
    + 'optionText:sel.textContent.trim(),badgeInTitle:tl.querySelectorAll(".badge-active").length,'
    + 'badgeInMeta:meta.querySelectorAll(".badge-active").length,'
    + 'date:(meta.querySelectorAll(".mono")[1]||{}).textContent||"",'
    + 'segInRow4:r4.querySelectorAll(".segseg").length,segInRow5:r5.querySelectorAll(":scope > .segseg").length,'
    + 'segGap:seg?Math.round(r5.getBoundingClientRect().right-seg.getBoundingClientRect().right):null,'
    + 'nameWeight:getComputedStyle(p.querySelector(".phead-name")).fontWeight,'
    + 'statsGap:getComputedStyle(p.querySelector(".phead-stats")).columnGap};})()');
  check(!!head && head.nameCount === 1, '详情头部只有一个项目名标题', head && head.nameCount);
  check(!!head && head.switchLabel === -1, '详情头部没有「切换项目」文字');
  check(!!head && head.titleline === proj.name, '标题行只留项目名', head && head.titleline);
  check(!!head && head.selectWidth === 160, '项目切换下拉宽 160px', head && head.selectWidth);
  check(!!head && head.optionText === proj.name, '下拉选项只显示项目名', head && head.optionText);
  check(!!head && head.badgeInTitle === 0 && head.badgeInMeta === 1, '「当前激活」徽标移到元信息行', head && (head.badgeInTitle + '/' + head.badgeInMeta));
  check(!!head && /^\d{4}-\d{2}-\d{2}$/.test(head.date), '日期显示为 YYYY-MM-DD', head && head.date);
  check(!!head && head.segInRow4 === 0 && head.segInRow5 === 1 && head.segGap != null && Math.abs(head.segGap) <= 1, '分段 tabs 移到第五行右端', head && (head.segInRow4 + '/' + head.segInRow5 + ' 距右 ' + head.segGap + 'px'));
  check(!!head && head.nameWeight === '500', '详情项目名字重 500', head && head.nameWeight);
  check(!!head && head.statsGap === '12px', '统计行 gap 12px', head && head.statsGap);
  const engName = await css('.page-detail .erow .row-name', 'fontSize');
  check(engName === '16px', '工程名字号 16px', engName);
  const kindStyle = await js('(function(){var k=document.querySelector(".page-detail .kind");if(!k)return null;'
    + 'var cs=getComputedStyle(k);return {size:cs.fontSize,min:cs.minWidth};})()');
  check(!!kindStyle && kindStyle.size === '11px' && kindStyle.min === '40px', '类型徽标 11px / 最小 40px', kindStyle && (kindStyle.size + ' / ' + kindStyle.min));
  const detailAlign = await js('(function(){var o={};["c-time","c-size"].forEach(function(k){'
    + 'var e=document.querySelector(".page-detail .erow ."+k);o[k]=e?getComputedStyle(e).textAlign:null;});return o;})()');
  check(!!detailAlign && detailAlign['c-time'] === 'right' && detailAlign['c-size'] === 'right', '详情时间/大小列右对齐', JSON.stringify(detailAlign));
  await shot('05-detail.png');

  /* ---------------- 四、设置：无整页卡片 / 宽度 / 路径 / 规则区 ---------------- */
  await js('window.__pst.apply({ page: "settings", settingsSection: "root" })');
  await waitJs('!!document.querySelector(".page-settings [data-set-panel=\\"root\\"]")', 10000);
  check((await js('document.querySelectorAll(".page-settings .card").length')) === 0, '设置页不再有整页 .card');
  const mainW = await rect('.page-settings .setmain');
  check(!!mainW && mainW.w === 880, '设置内容区宽 880px', mainW && mainW.w);
  const parentNav = await js('(function(){var n=document.querySelector(\'.navi[data-page="settings"]\');'
    + 'var cs=getComputedStyle(n),bs=getComputedStyle(n,"::before");'
    + 'return {open:n.classList.contains("is-open"),cur:n.classList.contains("is-cur"),bg:cs.backgroundColor,bar:bs.display};})()');
  check(!!parentNav && parentNav.open && parentNav.cur, '设置父项处于展开 + 当前页状态');
  check(!!parentNav && parentNav.bg === 'rgba(0, 0, 0, 0)' && parentNav.bar === 'none', '展开时父项没有 Jade Wash 与指示条', parentNav && (parentNav.bg + ' / ' + parentNav.bar));
  const formGeom = await js('(function(){var l=document.querySelector(".setpanel .formrow label"),r=document.querySelector(".setpanel .rules");'
    + 'if(!l||!r)return null;var cs=getComputedStyle(r);'
    + 'return {label:Math.round(l.getBoundingClientRect().width),display:cs.display,cols:cs.gridTemplateColumns,border:cs.borderTopWidth};})()');
  check(!!formGeom && formGeom.label === 112, '表单标签列宽 112px', formGeom && formGeom.label);
  check(!!formGeom && formGeom.display === 'grid' && /^112px /.test(formGeom.cols), '规则区与表单同一网格', formGeom && formGeom.cols);
  check(!!formGeom && formGeom.border === '1px', '规则区上方 1px 分隔线', formGeom && formGeom.border);
  const pathStyle = await js('(function(){var v=document.querySelector(".setpanel .input-path .path-v");if(!v)return null;'
    + 'var cs=getComputedStyle(v);return {wrap:cs.whiteSpace,brk:cs.wordBreak,mono:cs.fontFamily.indexOf("Mono")>=0};})()');
  check(!!pathStyle && pathStyle.wrap === 'normal' && pathStyle.brk === 'break-all' && pathStyle.mono, '配置/示例路径可换行且等宽', pathStyle && (pathStyle.wrap + ' / ' + pathStyle.brk));
  check((await js('!document.querySelector(".demo-loc-row .input .demo-badge") && !!document.querySelector(".demo-loc-row .demo-badge")')) === true, '回退徽标移到路径框之外');
  const placeRules = await js('Array.prototype.map.call(document.querySelectorAll(".setrules .rule-v.mono"),function(e){return e.textContent.trim();})');
  check(placeRules.filter(t => /DemoProjects/.test(t)).length >= 3, '放置规则拆成多条独立路径', placeRules.join(' | ').slice(0, 120));
  await shot('06-settings-root.png');

  await click('#side-subnav [data-setnav="defaults"]');
  await waitJs('!!document.querySelector(".page-settings [data-set-panel=\\"defaults\\"]")', 8000);
  const dCtl = await js('(function(){var a=document.getElementById("set-author"),s=document.getElementById("set-resolution"),b=document.querySelector(\'[data-act="save-defaults"]\');'
    + 'if(!a||!s||!b)return null;var ar=a.getBoundingClientRect(),sr=s.getBoundingClientRect(),br=b.getBoundingClientRect();'
    + 'return {aw:Math.round(ar.width),sw:Math.round(sr.width),ah:Math.round(ar.height),sh:Math.round(sr.height),'
    + 'af:getComputedStyle(a).fontSize,sf:getComputedStyle(s).fontSize,bh:Math.round(br.height),sm:b.classList.contains("btn-sm")};})()');
  check(!!dCtl && dCtl.aw === dCtl.sw && dCtl.aw === 460, '默认值两个控件同宽 460px', dCtl && (dCtl.aw + ' / ' + dCtl.sw));
  check(!!dCtl && dCtl.ah === 32 && dCtl.sh === 32 && dCtl.af === '13px' && dCtl.sf === '13px', '默认值控件 32px 高 / 13px 字', dCtl && (dCtl.ah + '/' + dCtl.sh + ' ' + dCtl.af + '/' + dCtl.sf));
  check(!!dCtl && dCtl.bh === 32 && !dCtl.sm, '保存按钮使用 32px .btn', dCtl && dCtl.bh);
  await shot('07-settings-defaults.png');

  await click('#side-subnav [data-setnav="rules"]');
  await waitJs('!!document.querySelector(".page-settings [data-set-panel=\\"rules\\"]")', 8000);
  const rulePath = await js('(function(){var v=document.querySelector(\'[data-set-panel="rules"] .rules .rule-v.mono\');'
    + 'if(!v)return null;var cs=getComputedStyle(v);return {mono:cs.fontFamily.indexOf("Mono")>=0,size:cs.fontSize};})()');
  check(!!rulePath && rulePath.mono, '规则区路径值使用等宽字体', rulePath && rulePath.size);
  await shot('08-settings-rules.png');

  /* 收起设置：父项恢复选中样式 */
  await click('.navi[data-page="settings"]');
  await sleep(250);
  const collapsed = await js('(function(){var n=document.querySelector(\'.navi[data-page="settings"]\');'
    + 'var cs=getComputedStyle(n),bs=getComputedStyle(n,"::before");'
    + 'return {open:n.classList.contains("is-open"),cur:n.classList.contains("is-cur"),bg:cs.backgroundColor,bar:bs.width};})()');
  check(!!collapsed && !collapsed.open && collapsed.cur && collapsed.bg === JADE_WASH && collapsed.bar === '3px', '收起后父项保留选中样式', collapsed && (collapsed.bg + ' / ' + collapsed.bar));

  /* ---------------- 五、无渐变 ---------------- */
  // 切回默认值分项，页面上有下拉框可供检查
  await js('window.__pst.apply({ page: "settings", settingsSection: "defaults" })');
  await waitJs('!!document.getElementById("set-resolution")', 8000);
  const gradientRules = await js('(function(){var hits=0;for(var i=0;i<document.styleSheets.length;i++){'
    + 'var rules;try{rules=document.styleSheets[i].cssRules}catch(e){continue}'
    + 'for(var j=0;j<rules.length;j++){var t=rules[j].cssText||"";if(t.indexOf("linear-gradient")>=0)hits++;}}return hits;})()');
  check(gradientRules === 0, '样式中没有 linear-gradient', gradientRules);
  const logo = await js('(function(){var l=document.querySelector(".tb-logo");if(!l)return null;'
    + 'return {svg:!!l.querySelector("svg"),bg:getComputedStyle(l).backgroundImage};})()');
  check(!!logo && logo.svg && logo.bg === 'none', '标题栏 logo 使用品牌 SVG、无渐变', logo && logo.bg);
  const selStyle = await js('(function(){var s=document.getElementById("set-resolution");if(!s)return null;'
    + 'var cs=getComputedStyle(s);return {img:cs.backgroundImage,size:cs.backgroundSize,pos:cs.backgroundPosition};})()');
  check(!!selStyle && selStyle.img.indexOf('data:image/svg+xml') >= 0 && selStyle.img.indexOf('linear-gradient') < 0 && selStyle.size === '16px 16px', '下拉箭头为 16px SVG', selStyle && (selStyle.size + ' ' + selStyle.pos));

  /* ---------------- 六、引导 ---------------- */
  await js('window.__pst.apply({ onboardingStep: 1 })');
  await waitJs('!!document.querySelector("#ob-layer:not([hidden]) .ob-card")', 8000);
  await shot('09-onboarding.png');
  await js('window.__pst.apply({ onboarding: false })');
  await sleep(200);

  return finish(checks, dir, mode, 'rc10-shots-report.json');
}

function finish(checks, dir, mode, file) {
  const failed = checks.filter(c => !c.pass);
  console.log('[rc10-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, file), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
