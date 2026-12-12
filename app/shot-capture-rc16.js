'use strict';

/* shot-capture-rc16.js — RC16 交付验收（v4 版式 + 外观 / 月份折叠 / 检查器 / 标记）
 *
 * 由 run-rc16-shots.js 启动真实 Electron：
 *   - 01..16 与 RC15 相同的 16 页；
 *   - 17..37 新增证据：外观四档字号 / 三档间距、月份分组展开折叠（列表+卡片）、
 *     hover 与当前激活（列表+卡片）、详情头部（检查器开/关）、产出检查器、
 *     标记四态、检查器标记选中态、无标题栏搜索框。
 * 所有操作只发生在临时 userData 与 D:\ProjectSpecTool\DemoProjects 示例目录。
 */

const fs = require('fs');
const path = require('path');

function rgbOf(s) {
  const m = String(s).match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function relLum(c) {
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
function contrastRatio(a, b) {
  const ca = rgbOf(a), cb = rgbOf(b);
  if (!ca || !cb) return 0;
  const la = relLum(ca), lb = relLum(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc16-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async (name, keepMouse) => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    if (!keepMouse) {
      try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    }
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const shotRect = async (name, x, y, width, height) => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(260);
    const img = await win.webContents.capturePage({ x, y, width, height });
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const apply = async spec => {
    await js('window.__pst.apply(' + JSON.stringify(spec) + ')');
    await sleep(280);
  };
  const rect = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;'
    + 'var r=e.getBoundingClientRect();var cs=getComputedStyle(e);'
    + 'return {w:Math.round(r.width),h:Math.round(r.height),x:Math.round(r.left),y:Math.round(r.top),'
    + 'bg:cs.backgroundColor,color:cs.color,radius:cs.borderTopLeftRadius,fs:cs.fontSize,fw:cs.fontWeight};})()');
  const hover = async sel => {
    const r = await js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;'
      + 'var b=e.getBoundingClientRect();return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)};})()');
    if (!r) return false;
    try {
      win.webContents.sendInputEvent({ type: 'mouseMove', x: r.x - 2, y: r.y - 2 });
      await sleep(60);
      win.webContents.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y });
    } catch (e) { return false; }
    await sleep(240);
    return true;
  };
  const clickChoice = async (kind, val) => {
    const ok = await js('(function(){var e=document.querySelector(\'[data-appearance="' + kind + '"][data-val="' + val + '"]\');if(!e)return false;e.click();return true;})()');
    await sleep(320);
    return ok;
  };
  const bodyFont = () => js('getComputedStyle(document.body).fontSize');
  const rowHeight = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?Math.round(e.getBoundingClientRect().height):-1;})()');
  const auditDetail = () => js('(function(){' +
    'var doc=document.documentElement;' +
    'var content=document.querySelector(".page-detail .content");' +
    'var fc=document.querySelector(".filterrow .fchips");' +
    'var fcr=fc?fc.getBoundingClientRect():null;' +
    'var chips=Array.prototype.map.call(document.querySelectorAll(".filterrow .fchip"),function(e){var r=e.getBoundingClientRect();return {t:e.textContent.trim(),x:Math.round(r.left),right:Math.round(r.right),w:Math.round(r.width)};});' +
    'var wrap=document.querySelector(".dtable-scroll")||document.querySelector(".tablewrap");' +
    'var wr=wrap?wrap.getBoundingClientRect():null;' +
    'var phead=document.querySelector(".phead");var pr=phead?phead.getBoundingClientRect():null;' +
    'var pn=document.querySelector(".phead-name");var pnr=pn?pn.getBoundingClientRect():null;' +
    'var pRight=document.querySelector(".phead-right");var prr=pRight?pRight.getBoundingClientRect():null;' +
    'var pChips=document.querySelector(".phead-chips");var pcr=pChips?pChips.getBoundingClientRect():null;' +
    'var pTools=document.querySelector(".phead-tools");var ptr=pTools?pTools.getBoundingClientRect():null;' +
    'var firstCell=document.querySelector(".erow .rname")||document.querySelector(".orow .rname");var fcw=firstCell?Math.round(firstCell.getBoundingClientRect().width):-1;' +
    'var openLabel=document.querySelector(".orow [data-act=\\"open-file-out\\"] .oact-label");' +
    'return {win:innerWidth,doc:doc.scrollWidth,content:content?Math.round(content.getBoundingClientRect().width):-1,' +
    'fchips:fcr?{left:Math.round(fcr.left),right:Math.round(fcr.right),w:Math.round(fcr.width),sw:fc.scrollWidth,cw:fc.clientWidth}:null,' +
    'chips:chips,' +
    'wrap:wrap&&wr?{left:Math.round(wr.left),right:Math.round(wr.right),w:Math.round(wr.width),sw:wrap.scrollWidth,cw:wrap.clientWidth}:null,' +
    'phead:pr?{left:Math.round(pr.left),right:Math.round(pr.right)}:null,' +
    'name:pnr?{left:Math.round(pnr.left),right:Math.round(pnr.right),top:Math.round(pnr.top),bottom:Math.round(pnr.bottom),w:Math.round(pnr.width)}:null,' +
    'right:prr?{top:Math.round(prr.top),bottom:Math.round(prr.bottom),left:Math.round(prr.left),right:Math.round(prr.right),w:Math.round(prr.width)}:null,' +
    'chipsBox:pcr?{top:Math.round(pcr.top),right:Math.round(pcr.right),h:Math.round(pcr.height)}:null,' +
    'tools:ptr?{left:Math.round(ptr.left),right:Math.round(ptr.right)}:null,' +
    'firstCellW:fcw,openLabel:openLabel?getComputedStyle(openLabel).display:"none"};})()');
  const clickChip = async key => {
    const ok = await js('(function(){var e=document.querySelector(\'[data-ocat="' + key + '"]\');if(!e)return false;e.click();return true;})()');
    await sleep(280);
    return ok;
  };

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1440, 900); } catch (e) {}
  await sleep(450);

  try {
    const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 25000);
    check(ready, '界面状态加载完成');
    const version = await js('window.__pst.stateVersion()');
    check(version === '3.0.0-rc.16', '运行版本为 3.0.0-rc.16', version);
    const stats = await js('window.__pst.stateStats()');
    check(stats && stats.totalProjects > 0, '扫描到真实项目', stats && stats.totalProjects);

    /* ---------------- 外壳量化 ---------------- */
    const side = await rect('.sidebar');
    check(side && side.w === 240, '侧栏宽度 240px', side && side.w);
    const tb = await rect('.titlebar');
    check(tb && tb.h >= 43 && tb.h <= 45, '标题栏高度 44px', tb && tb.h);
    check(await js('window.__pst.sidebarNavCount()') === 3, '侧栏导航只保留 3 项', await js('window.__pst.sidebarNavCount()'));
    const navLabels = await js('window.__pst.sidebarNavLabels()');
    check(navLabels.join('/') === '最近改动/全部项目/项目详情', '侧栏导航为 最近改动/全部项目/项目详情', navLabels.join(' | '));
    check(await js('window.__pst.titlebarHasNav()') === false, '标题栏不再有导航');
    check(await js('window.__pst.titlebarHasSearch()') === false, '标题栏没有假搜索框');
    check(await js('window.__pst.sideSettingsExists()') === true, '设置入口在侧栏底部');
    check(await js('window.__pst.sideSettingsBelowRoot()') === true, '设置入口在根目录信息块之下');
    check(await js('window.__pst.sideSettingsAboveFoot()') === true, '设置入口在版本/本地优先状态之上');
    check(await js('!!document.querySelector(".sidebar .side-divider")'), '设置入口与上方用分隔线隔开');

    const theme = await js('(function(){var cs=getComputedStyle(document.documentElement);'
      + 'return {paper:cs.getPropertyValue("--paper").trim(),surface:cs.getPropertyValue("--surface").trim(),'
      + 'ink:cs.getPropertyValue("--ink").trim(),jade:cs.getPropertyValue("--jade").trim(),'
      + 'line:cs.getPropertyValue("--line").trim(),rsm:cs.getPropertyValue("--r-sm").trim(),'
      + 'rmd:cs.getPropertyValue("--r-md").trim(),rlg:cs.getPropertyValue("--r-lg").trim()};})()');
    check(theme.paper.toUpperCase() === '#F5F5F2', '纸白 #F5F5F2', theme.paper);
    check(theme.jade.toUpperCase() === '#0F766E', '玉青 #0F766E', theme.jade);
    check(theme.line.toUpperCase() === '#E3E3DD', '分隔线 #E3E3DD', theme.line);
    check(theme.rsm === '6px' && theme.rmd === '8px' && theme.rlg === '10px', '圆角 6/8/10', theme.rsm + '/' + theme.rmd + '/' + theme.rlg);

    /* ---------------- 01 最近改动 ---------------- */
    await apply({ page: 'recent' });
    await waitJs('!!document.querySelector(".page[data-page=\\"recent\\"] .rrow")', 10000);
    const rrows = await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length');
    check(rrows > 0, '最近改动列出工程', rrows);
    const firstKey = await js('(function(){var e=document.querySelector(".page[data-page=\\"recent\\"] .rrow");return e?e.dataset.key:"";})()');
    await apply({ page: 'recent', select: firstKey });

    const search = await rect('.page[data-page="recent"] .search');
    check(search && search.w === 320, '工具栏搜索框 320px', search && search.w);
    const rrow = await rect('.rrow');
    check(rrow && rrow.h === 58, '最近改动行高（间距标准）58px', rrow && rrow.h);
    const inspr = await rect('.insp');
    check(inspr && inspr.w === 380, '检查器默认 380px', inspr && inspr.w);
    const sel = await js('(function(){var e=document.querySelector(".rrow[aria-selected=\\"true\\"]");return e?getComputedStyle(e).backgroundColor:"";})()');
    check(/rgba?\(228,\s*240,\s*237/.test(sel), '选中行玉青浅底', sel);
    check(await js('window.__pst.recentGroupCount()') > 0, '最近改动按时间分组');
    const groupTitles = await js('window.__pst.recentGroupTitles()');
    check(groupTitles.every(t => ['今天', '昨天', '本周', '更早'].indexOf(t) >= 0), '分组标题为今天/昨天/本周/更早', groupTitles.join('/'));
    check(await js('!document.querySelector(".page[data-page=\\"recent\\"] .gh-d")'), '最近改动组头只留标题与数量');
    const recentSub = await js('(function(){var e=document.querySelector(".page[data-page=\\"recent\\"] .ph-sub");return e?e.textContent:"";})()');
    check(/今天/.test(recentSub) && /更早/.test(recentSub), '分组提示只在页面副标题出现一次', recentSub);
    await shot('01-最近改动.png');

    /* ---------------- Ctrl K 聚焦页面搜索 ---------------- */
    await js('(function(){document.body.focus();document.dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true,bubbles:true}));return true;})()');
    await sleep(240);
    const focusRecent = await js('document.activeElement && document.activeElement.getAttribute("data-q")');
    check(focusRecent === 'recent', 'Ctrl K 聚焦最近改动搜索框', focusRecent);

    /* ---------------- 检查器拖动 320–560 / 双击复位 ---------------- */
    const dragTo = async clientX => {
      await js('(function(){var s=document.querySelector(".insp-split");if(!s)return false;'
        + 'var r=s.getBoundingClientRect();var x=r.left+r.width/2,y=r.top+20;'
        + 's.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,clientX:x,clientY:y}));'
        + 'document.dispatchEvent(new MouseEvent("mousemove",{bubbles:true,clientX:' + clientX + ',clientY:y}));'
        + 'document.dispatchEvent(new MouseEvent("mouseup",{bubbles:true,clientX:' + clientX + ',clientY:y}));'
        + 'return true;})()');
      await sleep(150);
      return rect('.insp');
    };
    const wide = await dragTo(1440 - 320);
    check(wide && wide.w === 320, '拖动到最窄 320px', wide && wide.w);
    const wider = await dragTo(1440 - 560);
    check(wider && wider.w === 560, '拖动到最宽 560px', wider && wider.w);
    await js('(function(){var s=document.querySelector(".insp-split");if(s)s.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));return true;})()');
    await sleep(200);
    const reset = await rect('.insp');
    check(reset && reset.w === 380, '双击分隔条恢复 380px', reset && reset.w);

    /* ---------------- 02/03 全部项目 ---------------- */
    await apply({ page: 'all', wallMode: 'list', wallGroup: 'time' });
    await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .wrow")', 10000);
    const wrow = await rect('.wrow');
    check(wrow && wrow.h === 58, '全部项目行高 58px', wrow && wrow.h);
    check(await js('window.__pst.wallGroupCount()') > 0, '全部项目默认按时间分组');
    check(await js('window.__pst.activeBadges()') > 0, '当前激活项目有实心徽标', await js('window.__pst.activeBadges()'));
    const activeRow = await js('(function(){var e=document.querySelector(".wrow.is-active");if(!e)return null;var cs=getComputedStyle(e);return {bg:cs.backgroundColor,name:getComputedStyle(e.querySelector(".w-name")).color};})()');
    check(activeRow && /rgba?\(228,\s*240,\s*237/.test(activeRow.bg), '当前激活列表浅玉青底', activeRow && activeRow.bg);
    check(await js('!!document.querySelector(".wrow.is-active .pill.active")'), '列表当前激活徽标为实心');
    await shot('02-全部项目-列表.png');
    await apply({ page: 'all', wallMode: 'cards', wallGroup: 'time' });
    await waitJs('!!document.querySelector(".wcard")', 8000);
    const cardGeom = await js('(function(){var q=function(s){var e=document.querySelector(s);return e?Math.round(e.getBoundingClientRect().width):-1;};'
      + 'return {scroll:q(".page[data-page=\\"all\\"] .scroll"),group:q(".wall-group"),inner:q(".grp-collapse-inner"),cards:q(".wall-cards"),card:q(".wcard")};})()');
    check(cardGeom.cards > 900 && cardGeom.card > 240, '卡片网格铺满内容宽度', JSON.stringify(cardGeom));
    await shot('03-全部项目-卡片.png');

    /* ---------------- 04/05/06 项目详情 ---------------- */
    const projects = await js('window.__pst.stateProjects()');
    const proj = projects[0];
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng' });
    await waitJs('!!document.querySelector(".phead")', 12000);
    const header = await rect('.phead');
    check(!!header, '详情页有头部');
    const pIcon = await rect('.phead-icon');
    check(pIcon && pIcon.w >= 40 && pIcon.w <= 44, '项目图标 40–44px 圆角方块', pIcon && pIcon.w);
    check(await js('(function(){var e=document.querySelector(".phead-icon");return e?getComputedStyle(e).transform:"none";})()') === 'none', '项目图标不旋转');
    const pName = await rect('.phead-name');
    check(pName && pName.fs === '21px' && pName.fw === '600', '项目名 21px（大档）/ 600', pName && (pName.fs + '/' + pName.fw));
    check(await js('document.querySelectorAll(".phead-stats .pstat").length') === 3, '详情页头三个统计数字');
    check(await js('document.querySelectorAll(".phead-chips .phead-chip").length') === 5, '详情元信息横排 5 个 chips');
    check(await js('!!document.querySelector(".phead-tools .btn.icon[aria-label=\\"打开项目目录\\"]")'), '打开项目目录为纯图标按钮且保留 aria-label');
    const filterHeights = [];
    const filterSearchWidths = [];
    for (const view of ['eng', 'out', 'struct']) {
      await apply({ page: 'detail', detailPath: proj.path, detailView: view });
      await sleep(180);
      const fr = await rect('.filterrow');
      filterHeights.push(fr ? fr.h : -1);
      const fsr = await rect('.filterrow .search');
      filterSearchWidths.push(fsr ? fsr.w : -1);
    }
    check(filterHeights.every(h => h === filterHeights[0]) && filterHeights[0] > 0, '三段筛选行高度完全一致', filterHeights.join('/'));
    check(filterSearchWidths.every(w => w === 320), '三段搜索框固定 320px', filterSearchWidths.join('/'));
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng' });
    const secGap = await js('(function(){var a=document.querySelector(".secbar .seg").getBoundingClientRect();var b=document.querySelector(".filterrow .fchip").getBoundingClientRect();return Math.round(b.top-a.bottom);})()');
    check(secGap >= 20 && secGap <= 24, '分段与筛选行间距 20–24px', secGap);
    const engChipCount = await js('document.querySelectorAll(".page-detail [data-ekind]").length');
    check(engChipCount === 5, '工程筛选 全部/AE/C4D/BL/PR 五项', engChipCount);
    const fchipH = await rowHeight('.filterrow .fchip');
    check(fchipH === 28, '筛选 chip 统一高 28px', fchipH);

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng' });
    const firstEng = await js('(function(){var e=document.querySelector(".erow");return e?e.dataset.key:"";})()');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: firstEng });
    const erow = await rect('.erow');
    check(erow && erow.h === 58, '详情工程行高 58px', erow && erow.h);
    const inspD = await rect('.insp');
    check(inspD && inspD.w === 380, '详情页检查器 380px', inspD && inspD.w);
    const markD = await rect('.erow .mark');
    check(markD && markD.w >= 24 && markD.w <= 26, '列表标记圆形直径 24–26px', markD && markD.w);
    await shot('04-项目详情-工程.png');

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out' });
    await waitJs('!!document.querySelector(".orow")', 8000);
    check(await js('document.querySelectorAll(".page-detail [data-ocat]").length') === 5, '产出筛选 5 个分类', await js('document.querySelectorAll(".page-detail [data-ocat]").length'));
    const orow = await rect('.orow');
    check(orow && orow.h === 54, '产出行高 54px', orow && orow.h);
    check(!(await js('!!document.querySelector(".insp")')), '未选中产出时不显示检查器');
    const outOrderBefore = await js('Array.prototype.map.call(document.querySelectorAll(".orow"),function(e){return e.dataset.key;})');
    const firstOut = await js('(function(){var e=document.querySelector(".orow");return e?e.dataset.key:"";})()');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out', outputSelected: firstOut });
    await waitJs('!!document.getElementById("output-note-edit")', 8000);
    check(await js('window.__pst.outputSelectedKey()') === firstOut, '点击产出选中并弹出检查器', firstOut);
    const outOrderAfter = await js('Array.prototype.map.call(document.querySelectorAll(".orow"),function(e){return e.dataset.key;})');
    check(JSON.stringify(outOrderBefore) === JSON.stringify(outOrderAfter), '选中产出不改变排序/筛选结果', outOrderBefore.length + ' 行');
    const outGeom = await js('(function(){var r=function(s){var e=document.querySelector(s);if(!e)return null;var b=e.getBoundingClientRect();var cs=getComputedStyle(e);'
      + 'return {x:Math.round(b.left),w:Math.round(b.width),right:Math.round(b.right),pad:cs.padding,ow:e.offsetWidth,cw:e.clientWidth,sw:e.scrollWidth};};'
      + 'return {win:innerWidth,doc:document.documentElement.scrollWidth,page:r(".page-detail"),content:r(".page-detail .content"),insp:r(".insp"),body:r(".insp-body"),save:r("#output-note-save"),kv:r(".kv"),path:r(".pathbox")};})()');
    check(outGeom.doc <= outGeom.win && outGeom.insp.right <= outGeom.win && outGeom.save.right < outGeom.insp.right,
      '详情内容不横向溢出、检查器完整可见', JSON.stringify(outGeom));
    await shot('05-项目详情-产出.png');

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'struct' });
    await waitJs('!!document.querySelector(".srow")', 8000);
    const srow = await rect('.srow');
    check(srow && srow.h === 48, '结构行高 48px', srow && srow.h);
    await shot('06-项目详情-结构.png');

    /* ---------------- 07..12 设置（含外观） ---------------- */
    await apply({ page: 'settings', settingsSection: 'root' });
    const setnav = await rect('.setnav');
    check(setnav && setnav.w === 196, '设置内菜单 196px（参考 CSS）', setnav && setnav.w);
    check(await js('window.__pst.settingsMenuCount()') === 6, '设置 6 个分节（含外观）', await js('window.__pst.settingsMenuCount()'));
    const setLabels = await js('window.__pst.settingsMenuLabels()');
    check(setLabels.join('/') === '项目根目录/外观/默认值/软件与插件/规则模板/关于', '设置菜单含「外观」', setLabels.join(' | '));
    await shot('07-设置-项目根目录.png');
    await apply({ page: 'settings', settingsSection: 'appearance' });
    await waitJs('!!document.querySelector("[data-set-panel=\\"appearance\\"]")', 6000);
    check(await js('document.querySelectorAll("[data-appearance=\\"fontScale\\"]").length') === 4, '外观字号四档');
    check(await js('document.querySelectorAll("[data-appearance=\\"density\\"]").length') === 3, '外观间距三档');
    check((await bodyFont()) === '14px', '默认字号大档 14px', await bodyFont());
    check((await rowHeight('.ap-row')) === 58, '默认间距标准行高 58px', await rowHeight('.ap-row'));

    /* 四档字号各一张 */
    const fontExpect = { small: '12px', standard: '13px', large: '14px', xlarge: '15px' };
    for (const f of ['small', 'standard', 'large', 'xlarge']) {
      const ok = await clickChoice('fontScale', f);
      const got = await bodyFont();
      const applied = await js('window.__pst.appliedFont()');
      check(ok && got === fontExpect[f] && applied === f, '字号「' + f + '」即时生效 ' + fontExpect[f], got + ' / ' + applied);
      await shot('17-外观-字号-' + ({ small: '小', standard: '标准', large: '大', xlarge: '特大' }[f]) + '.png');
    }
    /* 三档间距各一张（字号回到大） */
    await clickChoice('fontScale', 'large');
    const densityExpect = { compact: '54px', standard: '58px', relaxed: '62px' };
    for (const d of ['compact', 'standard', 'relaxed']) {
      const ok = await clickChoice('density', d);
      const cssH = await js('getComputedStyle(document.documentElement).getPropertyValue("--row-h").trim()');
      const applied = await js('window.__pst.appliedDensity()');
      check(ok && cssH === densityExpect[d] && applied === d, '间距「' + d + '」行高 ' + densityExpect[d], cssH + ' / ' + applied);
      await shot('21-外观-间距-' + ({ compact: '紧凑', standard: '标准', relaxed: '宽松' }[d]) + '.png');
    }
    const savedAppearance = await js('window.__pst.appearanceSaved()');
    check(savedAppearance && savedAppearance.fontScale === 'large' && savedAppearance.density === 'relaxed', '字号/间距写入用户配置', JSON.stringify(savedAppearance));
    await clickChoice('density', 'standard');

    await apply({ page: 'settings', settingsSection: 'defaults' });
    await shot('08-设置-默认值.png');
    await apply({ page: 'settings', settingsSection: 'plugins' });
    await shot('09-设置-软件与插件.png');
    await apply({ page: 'settings', settingsSection: 'rules' });
    await shot('10-设置-规则模板.png');
    await apply({ page: 'settings', settingsSection: 'about' });
    await shot('11-设置-关于.png');

    /* ---------------- 12 详情空状态 ---------------- */
    await apply({ page: 'detail', clearDetail: true });
    await waitJs('!!document.querySelector(".detail-empty")', 8000);
    check(await js('!document.querySelector(".insp")'), '未选项目时没有检查器');
    await shot('12-项目详情-未选项目.png');

    /* ---------------- 13..16 引导 ---------------- */
    await apply({ page: 'recent', onboarding: false });
    await apply({ page: 'recent', onboardingStep: 1 });
    await waitJs('!!document.querySelector(".ob-wrap")', 8000);
    check(await js('!!document.querySelector(".appbody").inert'), '引导时主界面不可操作（inert）');
    const obOverflow = await js('(function(){var e=document.querySelector(".ob-body");return e?e.scrollHeight-e.clientHeight:0;})()');
    check(obOverflow <= 2, '默认字号下引导页不溢出', obOverflow);
    await shot('13-引导-欢迎.png');
    await apply({ onboardingStep: 2 });
    await shot('14-引导-根目录.png');
    await apply({ onboardingStep: 3 });
    await shot('15-引导-开始.png');
    await apply({ onboardingStep: 4 });
    await shot('16-引导-完成.png');
    await apply({ onboarding: false });

    /* ---------------- 月份分组：列表 + 卡片 ---------------- */
    await apply({ page: 'all', wallMode: 'list', wallGroup: 'month' });
    await waitJs('!!document.querySelector(".gh-fold")', 8000);
    check(await js('window.__pst.wallFoldableCount()') > 0, '月份分组标题可折叠', await js('window.__pst.wallFoldableCount()'));
    const monthTitles = await js('window.__pst.wallGroupTitles()');
    check(monthTitles.every(t => t === '更早' || /^\d{4} 年 \d{1,2} 月$/.test(t)), '月份标题为 YYYY 年 M 月', monthTitles.join('/'));
    check(await js('!document.querySelector(".page[data-page=\\"all\\"] .gh-d")'), '全部项目组头只留标题与数量');
    const monthHeadTexts = await js('Array.prototype.map.call(document.querySelectorAll(".page[data-page=\\"all\\"] .gh"),function(e){return e.textContent.replace(/\\s+/g," ").trim();})');
    check(monthHeadTexts.every(t => !/按最后修改月份|更早的|更早 更早|今天修改|昨天修改/.test(t)),
      '组头无重复分组提示（含「更早」不重复）', monthHeadTexts.join(' | '));
    await shot('24-全部项目-月份展开-列表.png');
    await js('(function(){var e=document.querySelector(".gh-fold");if(e)e.click();return true;})()');
    await sleep(360);
    check(await js('window.__pst.wallCollapsedCount()') === 1, '点击标题折叠整组', await js('window.__pst.wallCollapsedCount()'));
    check((await js('window.__pst.wallCollapsedSaved()')).length === 1, '折叠状态写入用户配置', JSON.stringify(await js('window.__pst.wallCollapsedSaved()')));
    await shot('25-全部项目-月份折叠-列表.png');

    await apply({ page: 'all', wallMode: 'cards', wallGroup: 'month' });
    await waitJs('!!document.querySelector(".wcard")', 8000);
    const collapsedCards = await js('window.__pst.wallCollapsedCount()');
    if (collapsedCards > 0) {
      await js('(function(){var e=document.querySelector(".wall-group.is-collapsed .gh-fold");if(e)e.click();return true;})()');
      await sleep(340);
    }
    await shot('26-全部项目-月份展开-卡片.png');
    await js('(function(){var e=document.querySelector(".gh-fold");if(e)e.click();return true;})()');
    await sleep(340);
    await shot('27-全部项目-月份折叠-卡片.png');
    await js('(function(){var e=document.querySelector(".wall-group.is-collapsed .gh-fold");if(e)e.click();return true;})()');
    await sleep(300);

    /* 恢复时间分组 */
    await apply({ page: 'all', wallMode: 'list', wallGroup: 'time' });

    /* ---------------- hover / 当前激活 ---------------- */
    await hover('.wrow:not(.is-active)');
    const hoverRow = await js('(function(){var e=document.querySelector(".wrow:hover");if(!e)return null;var cs=getComputedStyle(e);var pb=getComputedStyle(e,"::before");'
      + 'var act=document.querySelector(".wrow.is-active");var acs=act?getComputedStyle(act):null;var apb=act?getComputedStyle(act,"::before"):null;'
      + 'return {bg:cs.backgroundColor,shadow:cs.boxShadow,bar:pb.width,activeBg:acs?acs.backgroundColor:"",activeBar:apb?apb.width:""};})()');
    const rowHoverContrast = hoverRow ? contrastRatio(hoverRow.bg, 'rgb(255,255,255)') : 0;
    const rowBorderContrast = hoverRow ? contrastRatio('rgb(15,118,110)', 'rgb(255,255,255)') : 0;
    check(hoverRow && /rgb\(234,\s*245,\s*242\)/.test(hoverRow.bg), '列表 hover 为浅玉青底', hoverRow && hoverRow.bg);
    check(hoverRow && /rgb\(15,\s*118,\s*110\)/.test(hoverRow.shadow), '列表 hover 有 1px 玉青边框', hoverRow && hoverRow.shadow);
    check(hoverRow && hoverRow.bar === '2px', '列表 hover 左侧 2px 竖条', hoverRow && hoverRow.bar);
    check(rowHoverContrast >= 1.1 && rowBorderContrast >= 4.5,
      '列表 hover 对比可测（底色 vs 白 ' + rowHoverContrast.toFixed(2) + ':1，边框 vs 白 ' + rowBorderContrast.toFixed(2) + ':1）');
    check(hoverRow && hoverRow.activeBg && hoverRow.activeBg !== hoverRow.bg && hoverRow.activeBar === '3px',
      'hover 仍弱于 active（active 3px + 浅玉青底）', hoverRow && (hoverRow.activeBg + ' / ' + hoverRow.activeBar));
    await shot('28-全部项目-hover-列表.png', true);
    await hover('.whead');
    await shot('29-全部项目-激活-列表.png');
    await apply({ page: 'all', wallMode: 'cards', wallGroup: 'time' });
    await waitJs('!!document.querySelector(".wcard")', 6000);
    await hover('.wcard:not(.is-active)');
    const hoverCard = await js('(function(){var e=document.querySelector(".wcard:hover");if(!e)return null;var cs=getComputedStyle(e);var pb=getComputedStyle(e,"::before");'
      + 'var act=document.querySelector(".wcard.is-active");var acs=act?getComputedStyle(act):null;var apb=act?getComputedStyle(act,"::before"):null;'
      + 'return {bg:cs.backgroundColor,border:cs.borderTopColor,bar:pb.width,activeBg:acs?acs.backgroundColor:"",activeBar:apb?apb.width:""};})()');
    const cardHoverContrast = hoverCard ? contrastRatio(hoverCard.bg, 'rgb(255,255,255)') : 0;
    const cardBorderContrast = hoverCard ? contrastRatio(hoverCard.border, 'rgb(255,255,255)') : 0;
    check(hoverCard && /rgb\(234,\s*245,\s*242\)/.test(hoverCard.bg), '卡片 hover 为浅玉青底', hoverCard && hoverCard.bg);
    check(hoverCard && /rgb\(15,\s*118,\s*110\)/.test(hoverCard.border), '卡片 hover 有 1px 玉青边框', hoverCard && hoverCard.border);
    check(hoverCard && hoverCard.bar === '2px', '卡片 hover 左侧 2px 竖条', hoverCard && hoverCard.bar);
    check(cardHoverContrast >= 1.1 && cardBorderContrast >= 4.5,
      '卡片 hover 对比可测（底色 vs 白 ' + cardHoverContrast.toFixed(2) + ':1，边框 vs 白 ' + cardBorderContrast.toFixed(2) + ':1）');
    check(hoverCard && hoverCard.activeBg && hoverCard.activeBg !== hoverCard.bg && hoverCard.activeBar === '3px',
      '卡片 hover 仍弱于 active（active 3px + 浅玉青底）', hoverCard && (hoverCard.activeBg + ' / ' + hoverCard.activeBar));
    await shot('30-全部项目-hover-卡片.png', true);
    await hover('.whead');
    await shot('31-全部项目-激活-卡片.png');
    const cardActive = await js('(function(){var e=document.querySelector(".wcard.is-active");if(!e)return null;return {bg:getComputedStyle(e).backgroundColor,badge:!!e.querySelector(".pill.active")};})()');
    check(cardActive && /rgba?\(228,\s*240,\s*237/.test(cardActive.bg) && cardActive.badge, '卡片当前激活：浅玉青底 + 实心徽标', JSON.stringify(cardActive));

    /* ---------------- 详情头部 / 产出检查器 / 标记 ---------------- */
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: null });
    await waitJs('!!document.querySelector(".phead")', 8000);
    check(!(await js('!!document.querySelector(".insp")')), '详情头部检查器关闭');
    await shot('32-详情头部-检查器关.png');
    const someEng = await js('(function(){var e=document.querySelector(".erow");return e?e.dataset.key:"";})()');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: someEng });
    check(await js('!!document.querySelector(".insp")'), '详情头部检查器打开');
    await shot('33-详情头部-检查器开.png');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: someEng, inspWidth: 360 });
    const head360 = await js('(function(){var c=document.querySelector(".page-detail .content").getBoundingClientRect();'
      + 'var t=document.querySelector(".phead-tools").getBoundingClientRect();var n=document.querySelector(".phead-name").getBoundingClientRect();'
      + 'var ch=document.querySelector(".phead-chips").getBoundingClientRect();'
      + 'return {insp:window.__pst.inspectorWidth(),contentRight:Math.round(c.right),toolsRight:Math.round(t.right),'
      + 'nameW:Math.round(n.width),chipsRight:Math.round(ch.right),win:innerWidth,doc:document.documentElement.scrollWidth};})()');
    check(head360.insp === 360 && head360.doc <= head360.win && head360.toolsRight <= head360.contentRight && head360.chipsRight <= head360.contentRight,
      '360px 检查器下详情头部不溢出、工具完整', JSON.stringify(head360));
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: someEng, inspWidth: 380 });

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out' });
    const outForNote = await js('(function(){var e=document.querySelector(".orow");return e?e.dataset.key:"";})()');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out', outputSelected: outForNote });
    await waitJs('!!document.getElementById("output-note-edit")', 8000);
    check(await js('!!document.querySelector(".insp .insp-title")'), '产出检查器显示文件名');
    const outTitle = await js('(function(){var e=document.querySelector(".insp .insp-title");return e?e.textContent:"";})()');
    check(outTitle && outTitle.length > 0, '产出检查器标题为文件名', outTitle);
    check(await js('!!document.querySelector(".insp .insp-proj")'), '产出检查器副行显示所属项目');
    check(await js('!!document.querySelector(".insp [data-act=\\"open-file-out\\"]") && !!document.querySelector(".insp [data-act=\\"show-in-folder\\"]")'), '产出检查器提供打开 / 在文件夹中显示');
    await js('(function(){var t=document.getElementById("output-note-edit");t.focus();t.value="客户确认这一版调色\\n第二行：交付说明 <>&\\"";t.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(200);
    check(await js('!document.getElementById("output-note-save").disabled'), '产出备注有改动时保存按钮可用');
    await js('(function(){var t=document.getElementById("output-note-edit");t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true,bubbles:true}));return true;})()');
    await waitJs('!!document.getElementById("output-note-save") && document.getElementById("output-note-save").disabled', 8000);
    check(await js('document.getElementById("output-note-save").disabled') === true, 'Ctrl+Enter 保存后按钮禁用');
    await shot('34-详情-产出-选中.png');
    await js('(function(){var t=document.getElementById("output-note-edit");t.blur();return true;})()');

    /* 找一个同时包含 主/重/测/未标记 的项目 */
    const markProj = await js('(async function(){var ps=window.__pst.stateProjects();'
      + 'for(var i=0;i<ps.length;i++){var r=await window.api.getProjectDetail(ps[i].path);if(!r||!r.ok||!r.detail)continue;'
      + 'var e=r.detail.eng||[];var s={main:0,key:0,test:0,none:0};e.forEach(function(x){if(x.mark==="main")s.main++;else if(x.mark==="key")s.key++;else if(x.mark==="test")s.test++;else s.none++;});'
      + 'if(s.main&&s.key&&s.test&&s.none)return ps[i].path;}return ps[0].path;})()');
    await apply({ page: 'detail', detailPath: markProj, detailView: 'eng' });
    await waitJs('!!document.querySelector(".erow")', 10000);
    const markKinds = await js('(function(){return Array.prototype.map.call(document.querySelectorAll(".erow .mark"),function(e){return e.className.replace("mark ","");});})()');
    check(markKinds.indexOf('main') >= 0 && markKinds.indexOf('key') >= 0 && markKinds.indexOf('test') >= 0 && markKinds.indexOf('none') >= 0,
      '列表标记四态齐全（未标/主/重/测）', Array.from(new Set(markKinds)).join('/'));
    const markColors = await js('(function(){var out={};document.querySelectorAll(".erow .mark").forEach(function(e){var c=e.className.replace("mark ","");if(!out[c]){var cs=getComputedStyle(e);out[c]={bg:cs.backgroundColor,color:cs.color,w:Math.round(e.getBoundingClientRect().width)};}});return out;})()');
    check(markColors.main && markColors.main.w >= 24, '标记直径不小于 24px', JSON.stringify(markColors));
    await shot('35-标记-四种状态.png');

    const markedKey = await js('(function(){var e=document.querySelector(".erow .mark.main");return e?e.closest(".erow").dataset.key:"";})()');
    await apply({ page: 'detail', detailPath: markProj, detailView: 'eng', detailSelected: markedKey });
    await waitJs('!!document.querySelector(".markpick [aria-pressed=\\"true\\"]")', 6000);
    const pickH = await rowHeight('.markpick .mark');
    check(pickH === 30, '检查器标记按钮高 30px', pickH);
    const pickBg = await js('(function(){var e=document.querySelector(".markpick .mark[aria-pressed=\\"true\\"]");return e?getComputedStyle(e).backgroundColor:"";})()');
    check(/rgb\(165,\s*90,\s*8\)/.test(pickBg), '检查器标记选中态对应标记色实底', pickBg);
    await shot('36-检查器-标记选中态.png');

    /* ---------------- 无标题栏搜索框 ---------------- */
    await apply({ page: 'recent', onboarding: false });
    await shotRect('37-标题栏-无搜索框.png', 0, 0, 1440, 44);
    check(await js('!document.querySelector("#tb-search")'), '标题栏 DOM 中没有搜索胶囊');

    /* ---------------- 38..44 窄宽度 / 宽检查器 ---------------- */
    const setSize = async (w, h) => { try { win.setContentSize(w, h); } catch (e) {} await sleep(480); };
    const chipsWithin = a => !!(a.fchips && a.chips.length === 5 && a.chips.every(c => c.right <= a.fchips.right + 1 && c.x >= a.fchips.left - 1));
    const noDocOverflow = a => a.doc <= a.win;

    await setSize(1280, 800);
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: firstEng, inspWidth: 380 });
    await waitJs('!!document.querySelector(".phead") && !!document.querySelector(".insp")', 10000);
    const a1280eng = await auditDetail();
    check(a1280eng.content >= 620 && a1280eng.content <= 700, '1280 + 380：内容区约 660px', a1280eng.content);
    check(noDocOverflow(a1280eng), '1280 + 380：页面无横向溢出', a1280eng.win + '/' + a1280eng.doc);
    check(chipsWithin(a1280eng), '1280 + 380：工程筛选 5 项全部可见不被裁', JSON.stringify(a1280eng.chips));
    check(a1280eng.fchips && a1280eng.fchips.sw <= a1280eng.fchips.cw + 1, '1280 + 380：工程筛选无需横向滚动', a1280eng.fchips && (a1280eng.fchips.sw + '/' + a1280eng.fchips.cw));
    await shot('38-1280-工程筛选行.png');

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all', inspWidth: 380 });
    await waitJs('!!document.querySelector(".orow")', 8000);
    const firstOutNarrow = await js('(function(){var e=document.querySelector(".orow");return e?e.dataset.key:"";})()');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all', outputSelected: firstOutNarrow, inspWidth: 380 });
    const a1280out = await auditDetail();
    check(noDocOverflow(a1280out), '1280 + 380：产出页无横向溢出', a1280out.win + '/' + a1280out.doc);
    check(chipsWithin(a1280out), '1280 + 380：产出筛选 5 项全部可见（含 POSTER）', JSON.stringify(a1280out.chips));
    const posterChip = a1280out.chips.find(c => /POSTER/.test(c.t));
    check(!!posterChip && posterChip.right <= a1280out.fchips.right + 1, '1280 + 380：POSTER 可见', posterChip && JSON.stringify(posterChip));
    await shot('39-1280-产出筛选行.png');
    check(await clickChip('POSTER'), '1280 + 380：POSTER 可点击');
    const posterCats = await js('window.__pst.outputRowCats()');
    check(posterCats.length > 0 && posterCats.every(c => c === 'POSTER'), '1280 + 380：点击 POSTER 后只剩封面', posterCats.join('/'));
    check(await js('window.__pst.outputSelectedKey()') === null, '切换产出分类后检查器清空（1280）');
    check(!(await js('!!document.querySelector(".insp")')), '切换产出分类后不显示旧产出检查器（1280）');

    await setSize(1280, 800);
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: firstEng, inspWidth: 560 });
    await waitJs('!!document.querySelector(".insp")', 8000);
    const a1280w = await auditDetail();
    check(noDocOverflow(a1280w), '1280 + 560：页面无横向溢出', a1280w.win + '/' + a1280w.doc);
    check(a1280w.right && a1280w.name && a1280w.right.top >= a1280w.name.top, '1280 + 560：右侧计数/动作换到下一行', JSON.stringify(a1280w.right));
    check(a1280w.name && a1280w.name.right <= a1280w.phead.right + 1, '1280 + 560：项目名不超出头部', a1280w.name && a1280w.name.right + '/' + a1280w.phead.right);
    check(a1280w.tools && a1280w.tools.right <= a1280w.phead.right + 1, '1280 + 560：头部工具不溢出', a1280w.tools && a1280w.tools.right);
    check(a1280w.chipsBox && a1280w.chipsBox.right <= a1280w.phead.right + 1, '1280 + 560：头部 chips 不裁切', a1280w.chipsBox && a1280w.chipsBox.right);
    check(a1280w.wrap && a1280w.wrap.sw > a1280w.wrap.cw, '1280 + 560：工程表格可横向滚动（表头与行同步）', a1280w.wrap && (a1280w.wrap.sw + '/' + a1280w.wrap.cw));
    check(a1280w.firstCellW >= 170, '1280 + 560：工程名称列不被压缩', a1280w.firstCellW);
    check(await rowHeight('.dtable-scroll .thead-eng') > 0, '1280 + 560：表头在滚动容器内');
    await shot('40-1280-560-详情.png');

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all', outputSelected: firstOutNarrow, inspWidth: 560 });
    await waitJs('!!document.querySelector(".orow")', 8000);
    const a1280wo = await auditDetail();
    check(noDocOverflow(a1280wo), '1280 + 560：产出页无横向溢出', a1280wo.win + '/' + a1280wo.doc);
    check(a1280wo.openLabel === 'none', '1280 + 560：产出打开按钮只留图标', a1280wo.openLabel);
    check(await js('!!document.querySelector(".orow .rname[title]") && !!document.querySelector(".orow [data-act=\\"open-file-out\\"][title]")'),
      '1280 + 560：窄产出列保留 title 提示');
    check(a1280wo.firstCellW >= 170, '1280 + 560：产出文件名列优先', a1280wo.firstCellW);
    check(a1280wo.wrap && a1280wo.wrap.sw > a1280wo.wrap.cw, '1280 + 560：产出表格可横向滚动', a1280wo.wrap && (a1280wo.wrap.sw + '/' + a1280wo.wrap.cw));
    check(a1280wo.fchips && a1280wo.fchips.sw > a1280wo.fchips.cw, '1280 + 560：筛选项可横向滚动不被裁', a1280wo.fchips && (a1280wo.fchips.sw + '/' + a1280wo.fchips.cw));
    const posterAfterScroll = await js('(function(){var fc=document.querySelector(".filterrow .fchips");var e=document.querySelector(\'[data-ocat="POSTER"]\');if(!fc||!e)return null;fc.scrollLeft=fc.scrollWidth;var r=e.getBoundingClientRect(),f=fc.getBoundingClientRect();return {right:Math.round(r.right),fr:Math.round(f.right),x:Math.round(r.left),fl:Math.round(f.left)};})()');
    check(posterAfterScroll && posterAfterScroll.right <= posterAfterScroll.fr + 1 && posterAfterScroll.x >= posterAfterScroll.fl - 1,
      '1280 + 560：滚到末尾后 POSTER 可见', JSON.stringify(posterAfterScroll));
    check(await clickChip('POSTER'), '1280 + 560：POSTER 可点击');
    const posterCats560 = await js('window.__pst.outputRowCats()');
    check(posterCats560.length > 0 && posterCats560.every(c => c === 'POSTER'), '1280 + 560：POSTER 筛选生效', posterCats560.join('/'));
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all', outputSelected: firstOutNarrow, inspWidth: 560 });
    await shot('41-1280-560-产出.png');

    await setSize(1440, 900);
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: firstEng, inspWidth: 560 });
    const a1440w = await auditDetail();
    check(noDocOverflow(a1440w), '1440 + 560：页面无横向溢出', a1440w.win + '/' + a1440w.doc);
    check(a1440w.right && a1440w.name && a1440w.right.top >= a1440w.name.top, '1440 + 560：头部右侧换到下一行', JSON.stringify(a1440w.right));
    check(a1440w.name && a1440w.name.right <= a1440w.phead.right + 1 && a1440w.tools.right <= a1440w.phead.right + 1,
      '1440 + 560：项目名与工具不溢出', a1440w.name && (a1440w.name.right + '/' + a1440w.phead.right));
    check(a1440w.wrap && a1440w.wrap.sw > a1440w.wrap.cw, '1440 + 560：工程表格横向滚动而非裁列', a1440w.wrap && (a1440w.wrap.sw + '/' + a1440w.wrap.cw));
    check(a1440w.firstCellW >= 170, '1440 + 560：工程名称列完整', a1440w.firstCellW);
    await shot('42-1440-560-详情头部与表格.png');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out', detailOutCat: 'all', outputSelected: firstOutNarrow, inspWidth: 560 });
    const a1440wo = await auditDetail();
    check(noDocOverflow(a1440wo), '1440 + 560：产出页无横向溢出', a1440wo.win + '/' + a1440wo.doc);
    check(a1440wo.openLabel === 'none', '1440 + 560：产出打开按钮只留图标', a1440wo.openLabel);
    check(a1440wo.firstCellW >= 200, '1440 + 560：产出文件名列优先', a1440wo.firstCellW);
    await shot('43-1440-560-产出.png');

    await setSize(1280, 800);
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'struct', inspWidth: 380 });
    await waitJs('!!document.querySelector(".filterrow .fsummary")', 8000);
    const structSummary = await js('(function(){var e=document.querySelector(".filterrow .fsummary");return e?e.textContent.replace(/\\s+/g," ").trim():"";})()');
    check(/个标准目录/.test(structSummary) && /正常/.test(structSummary) && /空/.test(structSummary) && /缺失/.test(structSummary),
      '结构页筛选行左侧有摘要', structSummary);
    const structFilter = await auditDetail();
    check(noDocOverflow(structFilter), '结构页筛选行不溢出', structFilter.win + '/' + structFilter.doc);
    await shot('44-1280-结构筛选行.png');
    const filterHeightsNarrow = [];
    for (const view of ['eng', 'out', 'struct']) {
      await apply({ page: 'detail', detailPath: proj.path, detailView: view, inspWidth: 380 });
      await sleep(160);
      filterHeightsNarrow.push(await rowHeight('.filterrow'));
    }
    check(filterHeightsNarrow.every(h => h === filterHeightsNarrow[0]) && filterHeightsNarrow[0] > 0,
      '1280 + 380：三段筛选行高度一致', filterHeightsNarrow.join('/'));

    await setSize(1440, 900);
    await apply({ page: 'recent', onboarding: false });

    /* ---------------- 表头 / 字号 ---------------- */
    await apply({ page: 'recent' });
    const thead = await rect('.page[data-page="recent"] .thead');
    check(thead && thead.h === 32, '表头高 32px（参考 CSS）', thead && thead.h);
    const phTitle = await rect('.ph-title');
    check(phTitle && phTitle.fs === '21px', '页面标题跟随字号档 21px（大档）', phTitle && phTitle.fs);
    check(phTitle && phTitle.fw === '600', '页面标题字重 600', phTitle && phTitle.fw);
    const navi = await rect('.navi[aria-current="true"]');
    check(navi && navi.h === 34, '侧栏导航项高 34px', navi && navi.h);

    const files = fs.readdirSync(dir).filter(n => /^\d{2}-.*\.png$/.test(n)).sort();
    check(files.length >= 44, '输出 16 页 + 28 张证据截图（含窄宽度/宽检查器）', files.length);
  } catch (e) {
    check(false, 'RC16 截图执行异常', e && e.message || e);
  }

  const failed = checks.filter(c => !c.pass);
  console.log('[rc16-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, 'rc16-checks.json'), JSON.stringify({
      pass: failed.length === 0,
      checks,
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
  global.__rc16Result = { checks, pass: failed.length === 0 };
  return global.__rc16Result;
}

module.exports = { runShotCapture };
