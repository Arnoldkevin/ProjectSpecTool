'use strict';

/* shot-capture-rc22.js — RC22 交付验收
 *
 * 由 run-rc22-shots.js 启动真实 Electron：
 *   设置 → 软件与插件读取本机真实软件图标（app.getFileIcon，缺失回退随包 SVG）；
 *   项目详情删除 54px 统计条：计数进 tabs，主工程/重点/测试/最后改动/占用压成
 *   一行 12px 辅助行；全部项目工具条改为「分组 | 视图 … 搜索 默认值」，字母牌 28px；
 *   四枚顶栏胶囊加 14px 线性图标并严格垂直居中；全站移除 box-shadow。
 *
 * 所有操作只发生在临时 userData 与示例项目目录，真实项目 / 插件目录零写入由 runner 比对。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc22-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async name => {
    try { await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()'); } catch (e) {}
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const md5File = name => crypto.createHash('md5').update(fs.readFileSync(path.join(dir, name))).digest('hex');
  /* 按客户分组：同客户 ≥2 个非激活项目必须同底色（客户空 / — 的跳过）。 */
  const sameClientGroup = list => {
    const by = new Map();
    (list || []).filter(t => !t.active).forEach(t => {
      const key = String(t.client || '').trim();
      if (!key || key === '—') return;
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(t);
    });
    let group = null;
    by.forEach(v => { if (v.length >= 2 && (!group || v.length > group.length)) group = v; });
    return group;
  };
  const sideAlignCheck = async label => {
    const m = await js('(function(){var out=[];'
      + 'Array.prototype.forEach.call(document.querySelectorAll("#sidebar .side-nav .navi, #side-settings"),function(item){'
      + 'var b=item.getBoundingClientRect();var ic=item.querySelector("svg");var sp=item.querySelector("span");'
      + 'if(!ic||!sp)return;var ir=ic.getBoundingClientRect();var sr=sp.getBoundingClientRect();'
      + 'out.push({text:sp.textContent.trim(),icon:[Math.round(ir.width),Math.round(ir.height)],'
      + 'iconDelta:Math.round(Math.abs((ir.top+ir.bottom)/2-(b.top+b.bottom)/2)*100)/100,'
      + 'textDelta:Math.round(Math.abs((sr.top+sr.bottom)/2-(b.top+b.bottom)/2)*100)/100});});'
      + 'return {count:out.length,maxDelta:out.reduce(function(m2,x){return Math.max(m2,x.iconDelta,x.textDelta);},0),items:out};})()');
    check(!!m && m.count === 4 && m.maxDelta <= 0.5, label + '：侧栏四项图标/文字垂直居中（偏差 ≤0.5px）',
      JSON.stringify(m));
    return m;
  };
  const apply = async spec => { await js('window.__pst.apply(' + JSON.stringify(spec) + ')'); await sleep(320); };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const escClose = async () => {
    try { await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'); return true; }
    catch (e) { return false; }
  };
  const resize = async (w, h) => {
    if (win.isMaximized()) win.unmaximize();
    try { win.setMinimumSize(600, 600); } catch (e) {}
    win.setContentSize(w, h);
    await sleep(750);
  };
  const setTheme = async theme => { await js('window.__pst.setUi("theme",' + JSON.stringify(theme) + ')'); await sleep(650); };
  const setZoom = async scale => { await js('window.__pst.setUi("zoomScale",' + String(scale) + ')'); await sleep(850); };
  const round = r => r ? { left:Math.round(r.left), right:Math.round(r.right), top:Math.round(r.top), bottom:Math.round(r.bottom), width:Math.round(r.width), height:Math.round(r.height) } : null;
  const near = (a, b, tol) => a != null && b != null && Math.abs(a - b) <= (tol == null ? 1 : tol);

  const auxCheck = async (label, opts) => {
    const o = opts || {};
    const m = await js('window.__pst.detailAuxLayout()');
    const linesOk = o.maxLines ? m && m.lines >= 1 && m.lines <= o.maxLines : m && m.lines === 1;
    const ok = !!m && linesOk && !m.overflow && !m.clipped && m.overlaps === 0 &&
      m.belowName && m.aboveTabs && m.toolsClear && m.insideViewport &&
      m.style.fontSize === '12px' && m.style.bg === 'rgba(0, 0, 0, 0)' && m.style.border === '0px';
    check(ok, label + '：辅助行 12px、单行（或允许折行）、不重叠、不裁切、不压工具条',
      JSON.stringify(m && { lines: m.lines, cw: m.clientWidth, sw: m.scrollWidth, overflow: m.overflow, clipped: m.clipped, overlaps: m.overlaps,
        belowName: m.belowName, aboveTabs: m.aboveTabs, toolsClear: m.toolsClear, inView: m.insideViewport, style: m.style, vp: m.viewport }));
    return m;
  };
  const shadowCheck = async label => {
    const m = await js('window.__pst.shadowAudit()');
    check(!!m && m.cssDecls === 0 && m.computed === 0, label + '：阴影为 0',
      JSON.stringify(m && { css: m.cssDecls, computed: m.computed, cssSamples: m.cssSamples, computedSamples: m.computedSamples }));
    return m;
  };
  const contrastCheck = async label => {
    const c = await js('window.__pst.contrastAudit()');
    check(!!c && c.mutedPaper >= 4.5 && c.mutedSurface >= 4.5 && c.mutedSunken >= 4.5 && c.primaryHover >= 4.5,
      label + '：弱化文字 ≥4.5、主按钮 hover ≥4.5',
      JSON.stringify(c && { mutedPaper:c.mutedPaper, mutedSurface:c.mutedSurface, mutedSunken:c.mutedSunken, primaryHover:c.primaryHover, tokens:c.tokens }));
    const t = await js('window.__pst.textContrastAudit()');
    check(!!t && t.failures.length === 0, label + '：全站文字对比度全部达标',
      JSON.stringify(t && { checked: t.checked, failures: t.failures.slice(0, 4) }));
    const p = await js('window.__pst.placeholderAudit()');
    check(!!p && (p.min == null || p.min >= 3), label + '：占位符 / 版本号 ≥3:1',
      JSON.stringify(p && { min: p.min, inputs: p.inputs, extra: p.extra }));
    return c;
  };

  const out = { mode, checks, pass: false, finishedAt: '' };
  const finish = () => {
    out.pass = checks.every(c => c.pass);
    out.finishedAt = new Date().toISOString();
    const reportName = mode === 'full' ? 'rc22-checks.json' : ('rc22-checks-' + mode + '.json');
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log('[rc22-shots] report -> ' + reportName, out.pass ? 'PASS' : 'FAIL');
    return out;
  };

  await waitJs('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())', 20000);
  await sleep(500);

  if (mode === 'restart-nav') {
    await resize(1280, 900);
    await apply({ page: 'recent' });
    const navSaved = await js('window.__pst.navLayoutSaved()');
    const appliedNav = await js('window.__pst.appliedNavLayout()');
    const rail = await js('window.__pst.railInfo()');
    const tb2 = await js('window.__pst.topbarInfo()');
    check(navSaved === 'side', '重启后 config.ui.navLayout 仍为 side', navSaved);
    check(appliedNav === 'side', '重启后 body[data-nav=side] 生效', appliedNav);
    check(!!rail && rail.displayed && rail.width === 240 && rail.navCount === 3,
      '重启后左侧栏 240px、3 个导航项', JSON.stringify(rail));
    await sideAlignCheck('重启侧栏');
    check(!!tb2 && tb2.topnavVisible === false, '重启后顶栏中间胶囊仍隐藏', tb2 && tb2.topnavVisible);
    await shot('23-重启保留-侧栏模式.png');
    check(await click('#nav-toggle'), '重启后可切回顶部导航');
    await sleep(550);
    check((await js('window.__pst.appliedNavLayout()')) === 'top', '切回 top 生效', await js('window.__pst.appliedNavLayout()'));
    const backTb = await js('window.__pst.topbarInfo()');
    check(!!backTb && backTb.topnavVisible === true && backTb.pillCount === 4, 'top 模式顶栏四枚胶囊恢复', backTb && backTb.pillCount);
    await shot('24-重启后切回顶栏.png');
    return finish();
  }

  /* 真实模式（不设 PST_PLUGIN_TARGET_OVERRIDE）：软件与插件页不出现测试横幅，
     插件目标路径与软件图标都来自本机真实安装目录。 */
  if (mode === 'real-mode') {
    await resize(1280, 900);
    await apply({ page: 'settings', settingsSection: 'plugins', navLayout: 'top' });
    check(await waitJs('document.querySelectorAll(".plugin .plugin-logo").length >= 4', 12000),
      '真实模式：软件与插件页 4 张软件卡片');
    check(await waitJs('Array.prototype.every.call(document.querySelectorAll(".plugin .plugin-logo"),function(i){return i.complete&&i.naturalWidth>0;})', 12000),
      '真实模式：四个软件图标全部加载完成');
    const hasBanner = await js('document.body.textContent.indexOf("测试重定向模式") >= 0');
    check(hasBanner === false, '真实模式：无测试重定向横幅', hasBanner);
    const realRows = await js('window.__pst.pluginRows()');
    check(Array.isArray(realRows) && realRows.length >= 3 &&
      realRows.every(r => !/pst-rc22-plugin-targets|\\Temp\\/i.test(r.path || '')),
      '真实模式：插件目标路径为本机真实路径', JSON.stringify(realRows && realRows.map(r => ({ app: r.app, path: r.path }))));
    const swReal = await js('window.__pst.softwareIconsInfo()');
    check(!!swReal && ['AE', 'C4D', 'Blender'].every(a =>
      swReal.icons[a] && /^data:image\/png;base64,/.test(swReal.icons[a].dataUrl || '') && /\.exe$/i.test(swReal.icons[a].path || '')),
      '真实模式：软件图标为本机真实图标',
      JSON.stringify(swReal && ['AE', 'C4D', 'Blender'].map(a => ({ app: a, path: swReal.icons[a] && swReal.icons[a].path }))));
    await shadowCheck('真实模式-软件与插件');
    await shot('15c-设置-软件与插件-真实模式.png');
    return finish();
  }

  /* ============================================================
     0. RC22 外壳全局审计：56px 顶栏 / 四胶囊图标与居中 / 无阴影 / 对比度 / 无暖色
     ============================================================ */
  await resize(1280, 900);
  await apply({ page: 'recent', navLayout: 'top' });
  const tb1280 = await js('window.__pst.topbarInfo()');
  check(!!tb1280 && tb1280.height === 56, '顶栏高度 56px', tb1280 && tb1280.height);
  check(!!tb1280 && tb1280.pillCount === 4 && tb1280.centerOffset <= 0.5,
    '四枚胶囊严格居中（偏移 0）', tb1280 && JSON.stringify({ count: tb1280.pillCount, off: tb1280.centerOffset }));
  const pillsLight = await js('window.__pst.pillInfo()');
  check(Array.isArray(pillsLight) && pillsLight.length === 4 && pillsLight.every(p => p.icon && p.iconW >= 13.5 && p.iconW <= 15.5),
    '四胶囊均带 14px 线性图标', JSON.stringify(pillsLight && pillsLight.map(p => ({ page:p.page, w:p.iconW, h:p.iconH }))));
  check(Array.isArray(pillsLight) && pillsLight.every(p => p.gap >= 6.5 && p.gap <= 8.5),
    '图标与文字间距 7–8px', JSON.stringify(pillsLight && pillsLight.map(p => ({ page:p.page, gap:p.gap }))));
  check(Array.isArray(pillsLight) && pillsLight.every(p => p.centerDelta <= 0.5),
    '文字盒中心与胶囊中心偏差 ≤0.5px', JSON.stringify(pillsLight && pillsLight.map(p => ({ page:p.page, delta:p.centerDelta, pill:p.pillCenter, text:p.textCenter }))));
  const navIcons = await js('(function(){var q=function(sel){var e=document.querySelector(sel);return e?e.innerHTML:"";};'
    + 'return {topDetail:q(".topnav .nav-pill[data-page=\\"detail\\"] svg"),sideDetail:q("#sidebar .side-nav .navi[data-page=\\"detail\\"] svg"),'
    + 'topSettings:q(".topnav .nav-pill[data-page=\\"settings\\"] svg"),sideSettings:q("#side-settings svg")};})()');
  check(!!navIcons && /M7\.5 4\.5v11/.test(navIcons.topDetail) && navIcons.topDetail === navIcons.sideDetail &&
    /r="5\.4"/.test(navIcons.topSettings) && navIcons.topSettings === navIcons.sideSettings &&
    !/M10 3\.2v1\.9/.test(navIcons.topSettings),
    '详情=影片 / 设置=齿轮线性图标，顶部与侧栏同一套 SVG',
    JSON.stringify(navIcons && { topDetail: navIcons.topDetail.slice(0, 60), sameDetail: navIcons.topDetail === navIcons.sideDetail,
      topSettings: navIcons.topSettings.slice(0, 70), sameSettings: navIcons.topSettings === navIcons.sideSettings }));
  const activePill = pillsLight ? pillsLight.find(p => p.active) : null;
  check(!!activePill && activePill.bg === 'rgb(27, 28, 31)' && activePill.fg === 'rgb(255, 255, 255)',
    '浅色选中胶囊 #1B1C1F 底 + 白字', activePill && JSON.stringify({ bg: activePill.bg, fg: activePill.fg, page: activePill.page }));
  await shadowCheck('浅色最近改动');
  await contrastCheck('浅色最近改动');
  const auditLight = await js('window.__pst.themeAudit()');
  check(!!auditLight && auditLight.bodyBg === 'rgb(246, 246, 247)', '浅色画布 #F6F6F7', auditLight && auditLight.bodyBg);
  check(!!auditLight && auditLight.warmCount === 0, '浅色无暖纸色残留', auditLight && auditLight.warmSamples.join(' | '));

  await setTheme('dark');
  await apply({ page: 'recent' });
  const pillsDark = await js('window.__pst.pillInfo()');
  const activeDark = pillsDark ? pillsDark.find(p => p.active) : null;
  check(!!activeDark && activeDark.bg === 'rgb(236, 237, 239)' && activeDark.fg === 'rgb(20, 20, 22)',
    '深色选中胶囊浅色底 + 近黑字', activeDark && JSON.stringify({ bg: activeDark.bg, fg: activeDark.fg }));
  check(Array.isArray(pillsDark) && pillsDark.every(p => p.centerDelta <= 0.5), '深色四胶囊文字同样垂直居中',
    JSON.stringify(pillsDark && pillsDark.map(p => ({ page:p.page, delta:p.centerDelta }))));
  await shadowCheck('深色最近改动');
  await contrastCheck('深色最近改动');
  const auditDark = await js('window.__pst.themeAudit()');
  check(!!auditDark && auditDark.bodyBg === 'rgb(17, 18, 20)', '深色画布 #111214', auditDark && auditDark.bodyBg);
  check(!!auditDark && auditDark.warmCount === 0, '深色无旧暖色令牌残留', auditDark && auditDark.warmSamples.join(' | '));
  await setTheme('light');

  const active = state.activeProject || null;
  const projectPath = active ? active.path : (await js('window.__pst.firstProjectPath()'));

  /* ============================================================
     1. 最近改动浅 / 深
     ============================================================ */
  await resize(1440, 900);
  await apply({ page: 'recent' });
  const recentHead = await js('window.__pst.recentHeaderInfo()');
  const recentRemoved = await js('window.__pst.removedDom()');
  check(!!recentHead && !recentHead.hasSub && !recentHead.hasStats,
    '最近改动无副标题、无右上统计', JSON.stringify(recentHead && { sub: recentHead.hasSub, stats: recentHead.hasStats }));
  check(!!recentHead && recentHead.chip && !recentHead.chip.off && recentHead.chip.clickable && /当前项目/.test(recentHead.chip.text),
    '最近改动当前项目 chip 仍在且可点击', recentHead && JSON.stringify(recentHead.chip));
  check(!!recentRemoved && recentRemoved.phSub === 0 && recentRemoved.recentStats === 0 && recentRemoved.splitrow === 0,
    '最近改动无 .ph-sub / .ph-stats / .splitrow 遗留 DOM', JSON.stringify(recentRemoved));
  await shot('00-最近改动-浅色.png');

  await setTheme('dark');
  await apply({ page: 'recent' });
  const darkRecent = await js('window.__pst.recentHeaderInfo()');
  check(!!darkRecent && !darkRecent.hasSub && !darkRecent.hasStats, '深色最近改动无统计 / 副标题',
    JSON.stringify(darkRecent && { sub: darkRecent.hasSub, stats: darkRecent.hasStats }));
  await shot('01-最近改动-深色.png');
  await setTheme('light');

  /* 最近改动 1280 宽补齐（00/01 为 1440）。 */
  await resize(1280, 900);
  await apply({ page: 'recent' });
  await shot('01b-最近改动-1280-浅色.png');

  /* ============================================================
     2. 全部项目：工具条「分组 | 视图 … 搜索 默认值」+ 28px 字母牌
     ============================================================ */
  await resize(1280, 820);
  await apply({ page: 'all', wallMode: 'list' });
  const allInfo = await js('window.__pst.allHeaderInfo()');
  check(!!allInfo && !allInfo.hasSub, '全部项目无副标题', allInfo && allInfo.hasSub);
  check(!!allInfo && /个项目/.test(allInfo.statsText) && /个工程/.test(allInfo.statsText) && /工程占用/.test(allInfo.statsText),
    '全部项目右上统计保留', allInfo && allInfo.statsText);
  const tb = allInfo ? allInfo.toolbar : [];
  check(tb.length >= 6 && /grpctl/.test(tb[0].cls) && /tb-sep/.test(tb[1].cls) && /seg/.test(tb[2].cls) &&
    /search/.test(tb[tb.length - 2].cls) && /默认值/.test(tb[tb.length - 1].text),
    '工具条：分组 | 分隔线 | 视图 … 搜索 默认值',
    JSON.stringify(tb.map(t => t.cls + ':' + t.text)));
  check(!!allInfo && allInfo.divider && allInfo.divider.width === 1 && allInfo.divider.height === 18 &&
    allInfo.divider.left >= allInfo.groupRect.right - 1 && allInfo.divider.right <= allInfo.viewRect.left + 1,
    '分组与视图之间 1px 竖分隔线', JSON.stringify({ div: allInfo && allInfo.divider, group: allInfo && allInfo.groupRect, view: allInfo && allInfo.viewRect }));
  check(!!allInfo && !!allInfo.search && !!allInfo.defaults &&
    allInfo.search.right <= allInfo.defaults.left + 1 &&
    allInfo.defaults.right >= allInfo.toolbarRect.right - 26 &&
    allInfo.search.left > allInfo.toolbarRect.left + allInfo.toolbarRect.width / 2,
    '搜索 + 默认值右对齐、默认值最右', JSON.stringify({ search: allInfo && allInfo.search, def: allInfo && allInfo.defaults, bar: allInfo && allInfo.toolbarRect }));
  const tilesList = await js('window.__pst.projectTilesInfo()');
  check(!!tilesList && tilesList.list.length > 0 && tilesList.legacyAvatars === 0 &&
    tilesList.list.every(t => t.w === 28 && t.h === 28 && t.radius >= 6),
    '列表视图 28px 字母牌、无 20px 旧头像', JSON.stringify(tilesList && { n: tilesList.list.length, legacy: tilesList.legacyAvatars, first: tilesList.list[0] }));
  check(!!tilesList && new Set(tilesList.list.map(t => t.bg)).size >= 3,
    '字母牌 ≥3 种底色（不同客户颜色不同）', JSON.stringify(tilesList && Array.from(new Set(tilesList.list.map(t => t.bg)))));
  const clientGroupList = sameClientGroup(tilesList && tilesList.list);
  check(!!clientGroupList && clientGroupList.every(t => t.bg === clientGroupList[0].bg),
    '同客户项目字母牌同底色（按客户定色）',
    clientGroupList ? JSON.stringify({ client: clientGroupList[0].client, projects: clientGroupList.map(t => t.project), bgs: clientGroupList.map(t => t.bg) }) : 'no client group');
  check(!!tilesList && tilesList.list.filter(t => t.active).every(t => /230, 242, 240/.test(t.bg) && t.badge),
    '当前项目浅 Jade 字母牌 + 当前激活徽标', JSON.stringify(tilesList && tilesList.list.filter(t => t.active)));
  await shadowCheck('全部项目-列表');
  await shot('02-全部项目-列表-浅色.png');

  await apply({ page: 'all', wallMode: 'cards' });
  const tilesCards = await js('window.__pst.projectTilesInfo()');
  check(!!tilesCards && tilesCards.cards.length > 0 && tilesCards.legacyAvatars === 0 &&
    tilesCards.cards.every(t => t.w === 28 && t.h === 28),
    '卡片视图同样 28px 字母牌', JSON.stringify(tilesCards && { n: tilesCards.cards.length, first: tilesCards.cards[0] }));
  const clientGroupCards = sameClientGroup(tilesCards && tilesCards.cards);
  check(!!clientGroupCards && clientGroupCards.every(t => t.bg === clientGroupCards[0].bg),
    '卡片视图同客户字母牌同底色（按客户定色）',
    clientGroupCards ? JSON.stringify({ client: clientGroupCards[0].client, projects: clientGroupCards.map(t => t.project), bgs: clientGroupCards.map(t => t.bg) }) : 'no client group');
  await shot('03-全部项目-卡片-浅色.png');

  await setTheme('dark');
  await apply({ page: 'all', wallMode: 'list' });
  const tilesDark = await js('window.__pst.projectTilesInfo()');
  check(!!tilesDark && tilesDark.list.every(t => t.w === 28 && t.h === 28), '深色列表字母牌仍 28px',
    JSON.stringify(tilesDark && tilesDark.list[0]));
  await shadowCheck('全部项目-深色列表');
  await shot('04-全部项目-列表-深色.png');
  await apply({ page: 'all', wallMode: 'cards' });
  await shot('05-全部项目-卡片-深色.png');
  await setTheme('light');

  /* ============================================================
     3. 项目详情：54px 统计条删除；tabs 计数；一行 12px 辅助行
     ============================================================ */
  await resize(1280, 900);
  await setZoom(100);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  const headOff = await js('window.__pst.detailHeaderInfo()');
  const removed = await js('window.__pst.removedDom()');
  check(!!headOff && !headOff.hasStatsBlock, '详情右上无独立大数字块', headOff && headOff.hasStatsBlock);
  check(!!headOff && headOff.chipRows === 0 && headOff.chipCount === 0 && !!headOff.auxText,
    '详情无 54px 统计卡 / chips，标题下有辅助行', JSON.stringify({ rows: headOff && headOff.chipRows, count: headOff && headOff.chipCount }));
  check(!!removed && removed.pheadStats === 0 && removed.pheadChips === 0 && removed.pheadPath === 0 && removed.splitrow === 0,
    '详情无旧统计条 / 路径 / splitrow 遗留 DOM', JSON.stringify(removed));
  check(!!headOff && /主工程/.test(headOff.auxText) && /重点/.test(headOff.auxText) && /测试/.test(headOff.auxText) &&
    /最后改动/.test(headOff.auxText) && /占用/.test(headOff.auxText),
    '辅助行含 主工程/重点/测试/最后改动/占用', headOff && headOff.auxText);
  check(!!headOff && headOff.auxFontSize === '12px' && headOff.auxColor === 'rgb(85, 88, 94)',
    '辅助行 12px / #55585E', headOff && (headOff.auxFontSize + ' / ' + headOff.auxColor));
  const tabInfo = await js('window.__pst.detailTabsInfo()');
  check(Array.isArray(tabInfo) && tabInfo.length === 3 && tabInfo.every(t => t.hasCount && /\d/.test(t.count)),
    'tabs 三段均带计数（工程 / 产出 / 结构）', JSON.stringify(tabInfo));
  const aux1280 = await auxCheck('1280 / 100% / 无检查器');
  await shadowCheck('详情-检查器关');
  await shot('06-项目详情-浅色-检查器关.png');

  /* 打开检查器 380：辅助行不压叠、tabs 计数仍在 */
  const beforeInsp = await js('window.__pst.layoutMetrics()');
  const headBefore = await js('window.__pst.detailHeaderInfo()');
  check(await click('.page-detail .erow'), '详情工程行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '详情检查器打开');
  await sleep(350);
  const afterInsp = await js('window.__pst.layoutMetrics()');
  const headAfter = await js('window.__pst.detailHeaderInfo()');
  const insp380 = await js('window.__pst.inspectorBox()');
  check(!!beforeInsp && !!afterInsp && Math.abs((beforeInsp.content - afterInsp.content) - 380) <= 6,
    '检查器 380 内容区变窄约 380px（±6px）', beforeInsp && afterInsp && (beforeInsp.content + ' -> ' + afterInsp.content));
  check(!!insp380 && insp380.position === 'static' && near(insp380.top, 56, 1) && near(insp380.bottom, insp380.pageBottom, 1),
    '检查器整高、top 紧贴顶栏下沿', JSON.stringify(insp380));
  check(!!headBefore && !!headAfter && near(headBefore.icon.left, headAfter.icon.left, 1) && near(headBefore.name.left, headAfter.name.left, 1) &&
    near(headBefore.name.top, headAfter.name.top, 1) && near(headBefore.auxRect.left, headAfter.auxRect.left, 1),
    '检查器打开后页头左侧坐标不变', JSON.stringify({ name: [headBefore && headBefore.name, headAfter && headAfter.name], aux: [headBefore && headBefore.auxRect, headAfter && headAfter.auxRect] }));
  const aux380 = await auxCheck('1280 / 100% / 检查器 380');
  await shadowCheck('详情-检查器380');
  await shot('07-项目详情-浅色-检查器开.png');

  /* 拖动到 560：辅助行仍单行完整 */
  await js('(function(){var s=document.querySelector(".insp-split");if(!s)return false;var r=s.getBoundingClientRect();'
    + 's.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,clientX:Math.round(r.left+2),clientY:Math.round(r.top+80)}));'
    + 'document.dispatchEvent(new MouseEvent("mousemove",{bubbles:true,clientX:innerWidth-560,clientY:Math.round(r.top+80)}));'
    + 'document.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}));return true;})()');
  await sleep(380);
  check((await js('window.__pst.inspectorWidth()')) === 560, '检查器可拖动调宽到 560', await js('window.__pst.inspectorWidth()'));
  const aux560 = await auxCheck('1280 / 100% / 检查器 560');
  await shot('08-项目详情-浅色-检查器560.png');
  await js('(function(){var s=document.querySelector(".insp-split");if(!s)return false;s.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));return true;})()');
  await sleep(380);
  check((await js('window.__pst.inspectorWidth()')) === 380, '双击分隔条恢复默认 380', await js('window.__pst.inspectorWidth()'));
  await escClose();
  await sleep(350);
  check(!(await js('!!document.querySelector("#inspector")')), 'Esc 关闭检查器');

  /* 缩放 110% / 125% + 检查器 560：文字盒不重叠、不裁切 */
  const firstKey = await js('(function(){var e=document.querySelector(".page-detail .erow");return e?e.dataset.key:"";})()');
  check(!!firstKey, '取得详情工程行 key', firstKey);
  if (firstKey) {
    await setZoom(110);
    await resize(1280, 900);
    await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng', detailSelected: firstKey, inspWidth: 560 });
    const aux110 = await auxCheck('1280 / 110% / 检查器 560', { maxLines: 2 });
    await shot('09-项目详情-110%-检查器560.png');
    await setZoom(125);
    await resize(1280, 900);
    await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng', detailSelected: firstKey, inspWidth: 560 });
    const aux125 = await auxCheck('1280 / 125% / 检查器 560', { maxLines: 2 });
    await shot('10-项目详情-125%-检查器560.png');
    if (!aux110 || !aux125) check(false, '缩放 110%/125% 辅助行测量可用', JSON.stringify({ aux110, aux125 }));
  }
  await setZoom(100);

  /* 深色详情：检查器关 / 开（先清空选中并断言关闭，避免沿用上一段的检查器状态） */
  await setTheme('dark');
  await resize(1280, 900);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng', detailSelected: null });
  await escClose();
  await sleep(300);
  const darkInspClosed = await js('!!document.querySelector("#inspector")');
  check(darkInspClosed === false, '深色详情拍 11 前检查器已关闭（无选中）', darkInspClosed);
  const darkHead = await js('window.__pst.detailHeaderInfo()');
  check(!!darkHead && !!darkHead.auxText && darkHead.auxFontSize === '12px' && darkHead.chipRows === 0,
    '深色详情同样是 12px 辅助行、无统计卡', JSON.stringify({ text: darkHead && darkHead.auxText, size: darkHead && darkHead.auxFontSize }));
  await shadowCheck('深色详情');
  await shot('11-项目详情-深色-检查器关.png');
  check(await click('.page-detail .erow'), '深色详情行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '深色详情检查器打开');
  await sleep(350);
  check(await js('!!document.querySelector("#inspector")'), '深色详情拍 12 时检查器存在（检查器开）');
  await auxCheck('深色 / 1280 / 检查器 380');
  await shadowCheck('深色详情-检查器');
  await shot('12-项目详情-深色-检查器开.png');
  const md5DarkOff = md5File('11-项目详情-深色-检查器关.png');
  const md5DarkOn = md5File('12-项目详情-深色-检查器开.png');
  check(md5DarkOff !== md5DarkOn, '深色详情 11/12 截图 md5 不同（检查器关/开证据不同）',
    JSON.stringify({ off: md5DarkOff, on: md5DarkOn }));
  await escClose();
  await sleep(300);
  await setTheme('light');

  /* ============================================================
     4. 1100 详情 + 检查器 380 / 560：辅助行按文字盒测量
     ============================================================ */
  await setZoom(100);
  await resize(1100, 820);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng', inspWidth: 380 });
  check(await click('.page-detail .erow'), '1100 详情行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '1100 详情检查器打开');
  await sleep(350);
  check((await js('window.__pst.inspectorWidth()')) === 380, '详情检查器宽度为 380', await js('window.__pst.inspectorWidth()'));
  const aux1100_380 = await auxCheck('1100 / 100% / 检查器 380');
  await shot('13-详情-1100-检查器380.png');
  await apply({ inspWidth: 560, detailSelected: await js('window.__pst.detailSelectedKey()') });
  await sleep(250);
  check((await js('window.__pst.inspectorWidth()')) === 560, '详情检查器宽度切到 560', await js('window.__pst.inspectorWidth()'));
  const insp1100 = await js('window.__pst.inspectorBox()');
  check(!!insp1100 && near(insp1100.width, 560, 1), '1100 检查器实际宽 560', JSON.stringify(insp1100));
  const aux1100_560 = await auxCheck('1100 / 100% / 检查器 560');
  await shot('14-详情-1100-检查器560.png');
  if (!aux1100_380 || !aux1100_560) check(false, '1100 两种检查器宽度辅助行测量可用', JSON.stringify({ aux1100_380, aux1100_560 }));
  await escClose();
  await sleep(300);

  /* ============================================================
     5. 设置 → 软件与插件：本机真实图标
     ============================================================ */
  await resize(1280, 900);
  const sw = await js('window.__pst.refreshSoftwareIcons(true)');
  await sleep(800);
  check(!!sw && sw.ok === true, '软件图标扫描成功', JSON.stringify(sw && { ok: sw.ok, apps: (sw.apps || []).length }));
  const swInfo = await js('window.__pst.softwareIconsInfo()');
  check(!!swInfo && swInfo.loaded, '渲染进程已收到软件图标数据', swInfo && swInfo.loaded);
  for (const app of ['AE', 'C4D', 'Blender']) {
    const ic = swInfo && swInfo.icons ? swInfo.icons[app] : null;
    check(!!ic && /^data:image\/png;base64,/.test(ic.dataUrl || '') && /\.exe$/i.test(ic.path || '') && ic.width >= 24 && ic.height >= 24,
      app + ' 使用本机真实图标', ic && JSON.stringify({ path: ic.path, w: ic.width, h: ic.height, bytes: ic.bytes }));
  }
  check(!!swInfo && Array.isArray(swInfo.fallbacks), '缺失软件回退记录存在', JSON.stringify(swInfo && swInfo.fallbacks));
  await apply({ page: 'settings', settingsSection: 'plugins' });
  check(await waitJs('document.querySelectorAll(".plugin .plugin-logo").length >= 4', 10000), '软件与插件页 4 张软件卡片');
  check(await waitJs('Array.prototype.every.call(document.querySelectorAll(".plugin .plugin-logo"),function(i){return i.complete&&i.naturalWidth>0;})', 10000),
    '插件页软件图标全部加载完成');
  const swDom = await js('window.__pst.softwareIconsInfo()');
  check(!!swDom && swDom.imgs.length >= 4 && swDom.imgs.every(i => i.loaded && i.box.w >= 24 && i.box.w <= 28),
    '页面图标 24–28px 且已加载', JSON.stringify(swDom && swDom.imgs));
  const nativeImgs = swDom ? swDom.imgs.filter(i => i.source === 'native' && i.data) : [];
  check(nativeImgs.length >= 3, '至少 AE/C4D/Blender 三张为本机 data URL 图标',
    JSON.stringify(swDom && swDom.imgs.map(i => ({ app: i.app, source: i.source, data: i.data, loaded: i.loaded, box: i.box }))));
  check(!!swDom && swDom.imgs.filter(i => i.app === 'PR').every(i => i.loaded), 'Premiere Pro 卡片图标可加载');
  await shot('15-设置-软件与插件-真实图标.png');

  /* 15b：滚到 PR 卡片所在位置，确保 AE/C4D/Blender/PR 四个真实图标同时可见。 */
  const scrolledPlugins = await js('(function(){var main=document.querySelector("#settings-shell .set-main");'
    + 'var imgs=document.querySelectorAll(".plugin-logo");if(!main||imgs.length<4)return false;'
    + 'main.scrollTop=0;var mr=main.getBoundingClientRect();'
    + 'var firstTop=imgs[0].getBoundingClientRect().top;'
    + 'main.scrollTop=Math.max(0,firstTop-mr.top-8);return true;})()');
  check(scrolledPlugins, '滚动到 PR 卡片区域');
  await sleep(500);
  const iconViewport = await js('(function(){var main=document.querySelector("#settings-shell .set-main");'
    + 'var mr=main?main.getBoundingClientRect():{top:56,bottom:innerHeight};var out=[];'
    + 'Array.prototype.forEach.call(document.querySelectorAll(".plugin-logo"),function(img){'
    + 'var r=img.getBoundingClientRect();'
    + 'out.push({app:img.dataset.iconApp,top:Math.round(r.top),bottom:Math.round(r.bottom),'
    + 'visible:r.top>=mr.top-0.5&&r.bottom<=mr.bottom+0.5});});'
    + 'return {ok:out.length>=4&&out.every(function(x){return x.visible;}),imgs:out};})()');
  check(!!iconViewport && iconViewport.ok, '滚动后 AE/C4D/Blender/PR 四个真实图标均完整可见',
    JSON.stringify(iconViewport));
  await shot('15b-设置-软件与插件-PR卡片.png');

  /* ============================================================
     6. 设置外观 / 引导 / 默认值弹窗 / 1100 / 900
     ============================================================ */
  await apply({ page: 'settings', settingsSection: 'appearance' });
  const uiRows = await js('window.__pst.settingsRowCount()');
  const uiRowKeys = await js('window.__pst.settingsRowKeys()');
  check(uiRows === 10 && uiRowKeys.join(',') === 'theme,zoom,fontFamily,fontSize,density,accent,motion,sidebarWidth,timeFormat,timeGroup',
    '外观页 10 项设置齐全', uiRowKeys.join(' | '));
  await shadowCheck('设置-外观');
  await shot('16-设置-外观-浅色.png');
  await setTheme('dark');
  await apply({ page: 'settings', settingsSection: 'appearance' });
  const setAuditDark = await js('window.__pst.themeAudit()');
  check(!!setAuditDark && setAuditDark.bodyBg === 'rgb(17, 18, 20)', '设置页深色画布 #111214', setAuditDark && setAuditDark.bodyBg);
  check(!!setAuditDark && setAuditDark.warmCount === 0, '设置页深色无暖色残留', setAuditDark && setAuditDark.warmSamples.join(' | '));
  await shot('17-设置-外观-深色.png');
  await setTheme('light');

  await apply({ page: 'recent', onboardingStep: 1 });
  await shot('18-引导-1280.png');
  await apply({ onboarding: false });
  await sleep(250);

  await apply({ page: 'all' });
  await js('window.__pst.openDefaultsModal()');
  await sleep(400);
  check(await js('window.__pst.defaultsModalOpen()'), '默认值弹窗可打开');
  await shadowCheck('默认值弹窗');
  await shot('19-默认值弹窗-1280.png');
  await js('window.__pst.closeDefaultsModal()');
  await sleep(250);

  await resize(1100, 820);
  await apply({ page: 'recent', navLayout: 'top' });
  const tb1100 = await js('window.__pst.topbarInfo()');
  check(!!tb1100 && tb1100.height === 56 && tb1100.pillCount === 4 && tb1100.centerOffset <= 0.5,
    '1100 顶栏四胶囊居中（偏移 0）', tb1100 && JSON.stringify({ h: tb1100.height, off: tb1100.centerOffset }));
  check((await js('document.documentElement.scrollWidth')) === 1100, '1100 顶栏模式无横向溢出', await js('document.documentElement.scrollWidth'));
  await shadowCheck('1100-顶栏');
  await shot('20-1100-顶栏.png');
  await setTheme('dark');
  await apply({ page: 'recent', navLayout: 'top' });
  await shot('20b-1100-深色-顶栏.png');
  await setTheme('light');

  await apply({ page: 'recent', navLayout: 'side' });
  const rail1100 = await js('window.__pst.railInfo()');
  const tb1100s = await js('window.__pst.topbarInfo()');
  check(!!rail1100 && rail1100.displayed && rail1100.width === 240, '1100 侧栏 240px', rail1100 && rail1100.width);
  check(!!tb1100s && tb1100s.topnavVisible === false, '1100 侧栏模式顶栏胶囊隐藏', tb1100s && tb1100s.topnavVisible);
  check((await js('document.documentElement.scrollWidth')) === 1100, '1100 侧栏模式无横向溢出', await js('document.documentElement.scrollWidth'));
  await shadowCheck('1100-侧栏');
  await sideAlignCheck('1100 浅色侧栏');
  await shot('21-1100-侧栏.png');
  await setTheme('dark');
  await apply({ page: 'recent', navLayout: 'side' });
  await sideAlignCheck('1100 深色侧栏');
  await shot('21b-1100-深色-侧栏.png');
  await setTheme('light');

  await resize(900, 900);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng', navLayout: 'top' });
  check(await click('.page-detail .erow'), '900 详情行可打开浮层');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '900 详情检查器打开');
  await sleep(350);
  const insp900 = await js('window.__pst.inspectorBox()');
  const vp900 = await js('({w:innerWidth,h:innerHeight})');
  check(!!insp900 && insp900.position === 'fixed' && insp900.top >= 55 && insp900.top <= 57 && Math.abs(insp900.right - vp900.w) <= 1,
    '900 检查器为顶栏下沿 fixed 浮层、贴右缘', JSON.stringify({ insp: insp900, vp: vp900 }));
  await shadowCheck('900-详情浮层');
  await shot('22-900-详情-检查器浮层.png');
  await escClose();
  await sleep(300);

  /* 收尾：保存侧栏布局（供第二次启动验证持久化），回到最近改动浅色 */
  await resize(1280, 900);
  await setTheme('light');
  await js('window.__pst.setUi("navLayout","side")');
  await apply({ page: 'recent' });
  await sleep(900);
  check((await js('window.__pst.navLayoutSaved()')) === 'side', '侧栏布局写入 config.ui.navLayout', await js('window.__pst.navLayoutSaved()'));
  check((await js('window.__pst.appliedNavLayout()')) === 'side', '侧栏布局即时生效', await js('window.__pst.appliedNavLayout()'));

  return finish();
}

module.exports = { runShotCapture };
