'use strict';

/* shot-capture-rc21.js — RC21 交付验收
 *
 * 由 run-rc21-shots.js 启动真实 Electron：
 *   最近改动删右上统计与副标题；全部项目删副标题并重排工具条；
 *   项目详情统计 chips 并入标题下、右上无独立数字块；
 *   检查器恢复 RC18 整高右侧面板（内容变窄、页头左侧不动）；
 *   ≤900px 仍为 fixed 浮层；1280 打开检查器时表格列宽压缩无横向滚动。
 *
 * 所有操作只发生在临时 userData 与示例项目目录，真实项目 / 插件目录零写入由 runner 比对。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc21-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async (name) => {
    try { await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()'); } catch (e) {}
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const apply = async spec => { await js('window.__pst.apply(' + JSON.stringify(spec) + ')'); await sleep(300); };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const escClose = async () => {
    try { await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'); return true; }
    catch (e) { return false; }
  };
  const resize = async (w, h) => {
    if (win.isMaximized()) win.unmaximize();
    try { win.setMinimumSize(600, 600); } catch (e) {}
    win.setContentSize(w, h);
    await sleep(700);
  };
  const rect = r => r ? { left:Math.round(r.left), right:Math.round(r.right), top:Math.round(r.top), bottom:Math.round(r.bottom) } : null;
  const near = (a, b, tol) => a != null && b != null && Math.abs(a - b) <= (tol == null ? 1 : tol);
  const sameLeftTop = (a, b, tol) => !!(a && b && near(a.left, b.left, tol) && near(a.top, b.top, tol));
  /* 详情 8 个统计 chips：不横向溢出、不重叠、最后一个「占用」完整可见。 */
  const chipsCheck = async label => {
    const m = await js('window.__pst.detailChipsLayout()');
    const ok = !!m && m.count === 8 && !m.overflow && m.lastInside && m.lastInViewport &&
      m.overlaps === 0 && /占用/.test(m.lastText);
    check(ok, label + '：8 个 chips 不溢出、无重叠、占用完整可见',
      JSON.stringify(m && { lines: m.lines, clientWidth: m.clientWidth, scrollWidth: m.scrollWidth, last: m.last, lastText: m.lastText, overlaps: m.overlaps, viewport: m.viewport }));
    return m;
  };
  /* 工程表 / 产出表修改时间：单行完整显示绝对日期。 */
  const timeCellsCheck = async (label, expectDate) => {
    const m = await js('window.__pst.tableTimeLayout()');
    const ok = !!m && m.count > 0 && m.wrapped === 0 && m.truncated === 0 &&
      (!expectDate || m.dated === m.count);
    check(ok, label + '：修改时间单元格单行、不截断',
      JSON.stringify(m && { count: m.count, wrapped: m.wrapped, truncated: m.truncated, dated: m.dated, sample: m.cells[0], content: (await js('window.__pst.layoutMetrics()')).content }));
    return m;
  };
  const out = { mode, checks, pass: false, finishedAt: '' };
  const finish = () => {
    out.pass = checks.every(c => c.pass);
    out.finishedAt = new Date().toISOString();
    const reportName = mode === 'full' ? 'rc21-checks.json' : ('rc21-checks-' + mode + '.json');
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log('[rc21-shots] report -> ' + reportName, out.pass ? 'PASS' : 'FAIL');
    return out;
  };

  await waitJs('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())', 20000);
  await sleep(500);

  if (mode === 'restart') {
    await apply({ page: 'recent' });
    check((await js('window.__pst.activeTimeGroup()')) === 'day', '重启后默认相对分组', await js('window.__pst.activeTimeGroup()'));
    return finish();
  }

  /* 第二次启动：验证 navLayout=side 已从 config.ui 读回并保留 */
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
    check(!!tb2 && tb2.topnavVisible === false, '重启后顶栏中间胶囊仍隐藏', tb2 && tb2.topnavVisible);
    await shot('rc21-重启保留-侧栏模式.png');
    check(await click('#nav-toggle'), '重启后可切回顶部导航');
    await sleep(500);
    check((await js('window.__pst.appliedNavLayout()')) === 'top', '切回 top 生效', await js('window.__pst.appliedNavLayout()'));
    const backTb = await js('window.__pst.topbarInfo()');
    check(!!backTb && backTb.topnavVisible === true && backTb.pillCount === 4, 'top 模式顶栏四枚胶囊恢复', backTb && backTb.pillCount);
    return finish();
  }

  /* ============================================================
     0. RC21 外壳：56px 顶栏 / 四胶囊居中 / 30px 切换 / 新配色
     ============================================================ */
  await resize(1280, 900);
  await apply({ page: 'recent', navLayout: 'top' });
  const tb1280 = await js('window.__pst.topbarInfo()');
  check(!!tb1280 && tb1280.height === 56, '顶栏高度 56px', tb1280 && tb1280.height);
  check(!!tb1280 && tb1280.pillCount === 4, '顶栏四枚导航胶囊', tb1280 && tb1280.pillCount);
  check(!!tb1280 && tb1280.centerOffset <= 0.5, '1280 四胶囊严格居中（偏移 0）', tb1280 && tb1280.centerOffset);
  check(!!tb1280 && tb1280.navToggle && tb1280.navToggle.width === 30 && tb1280.navToggle.height === 30,
    '侧栏切换按钮 30×30', tb1280 && JSON.stringify(tb1280.navToggle));
  check(!!tb1280 && tb1280.windowRightGap === 12, '窗口按钮右缘距窗口 12px', tb1280 && tb1280.windowRightGap);
  check(!!tb1280 && tb1280.appRegion === 'drag', '顶栏整条可拖动', tb1280 && tb1280.appRegion);
  const navRegions = await js('window.__pst.titlebarButtonRegions()');
  check(Array.isArray(navRegions) && navRegions.length >= 8 && navRegions.every(r => r === 'no-drag'),
    '顶栏全部按钮 no-drag', JSON.stringify(navRegions));
  const auditLight = await js('window.__pst.themeAudit()');
  check(!!auditLight && auditLight.bodyBg === 'rgb(246, 246, 247)', '浅色画布为 #F6F6F7', auditLight && auditLight.bodyBg);
  check(!!auditLight && auditLight.tokens.paper === '#F6F6F7' && auditLight.tokens.surface === '#FFFFFF',
    '浅色令牌：画布 #F6F6F7 / 卡片 #FFFFFF', auditLight && JSON.stringify(auditLight.tokens));
  check(!!auditLight && auditLight.warmCount === 0, '浅色无 RC20 暖纸色 / 旧令牌残留', auditLight && auditLight.warmSamples.join(' | '));
  const contrastLight = await js('window.__pst.contrastAudit()');
  check(!!contrastLight && contrastLight.inkPaper >= 7 && contrastLight.steelPaper >= 4.5,
    '浅色对比度：正文 ' + (contrastLight && contrastLight.inkPaper) + ':1，次级 ' + (contrastLight && contrastLight.steelPaper) + ':1',
    JSON.stringify(contrastLight));
  await js('window.__pst.setUi("theme","dark")');
  await sleep(600);
  await apply({ page: 'recent' });
  const auditDark = await js('window.__pst.themeAudit()');
  check(!!auditDark && auditDark.bodyBg === 'rgb(17, 18, 20)', '深色画布为 #111214', auditDark && auditDark.bodyBg);
  check(!!auditDark && auditDark.warmCount === 0, '深色无旧暖色令牌残留', auditDark && auditDark.warmSamples.join(' | '));
  const contrastDark = await js('window.__pst.contrastAudit()');
  check(!!contrastDark && contrastDark.inkPaper >= 7 && contrastDark.steelPaper >= 4.5,
    '深色对比度：正文 ' + (contrastDark && contrastDark.inkPaper) + ':1，次级 ' + (contrastDark && contrastDark.steelPaper) + ':1',
    JSON.stringify(contrastDark));
  await js('window.__pst.setUi("theme","light")');
  await sleep(600);

  /* 侧栏模式：240px、激活浅 Jade、无路径行 */
  await apply({ page: 'recent', navLayout: 'side' });
  const railTop = await js('window.__pst.railInfo()');
  check(!!railTop && railTop.displayed && railTop.width === 240, '侧栏模式左栏 240px', railTop && railTop.width);
  check(!!railTop && railTop.navCount === 3 && railTop.itemHeight === 36, '侧栏 3 个导航项、行高 36px', railTop && JSON.stringify({ nav: railTop.navCount, h: railTop.itemHeight }));
  check(!!railTop && !railTop.hasRootRow, '侧栏没有路径行', railTop && railTop.hasRootRow);
  check(!!railTop && /最近改动/.test(railTop.activeText) && /230, 242, 240/.test(railTop.activeBg) && /11, 92, 86/.test(railTop.activeFg),
    '侧栏激活态 #E6F2F0 底 + #0B5C56 字', railTop && JSON.stringify({ bg: railTop.activeBg, fg: railTop.activeFg }));
  const tbSide = await js('window.__pst.topbarInfo()');
  check(!!tbSide && tbSide.topnavVisible === false, '侧栏模式隐藏顶栏胶囊', tbSide && tbSide.topnavVisible);
  check(!!tbSide && tbSide.navToggle && tbSide.navToggle.pressed === 'true', '侧栏模式切换按钮为按下态', tbSide && tbSide.navToggle && tbSide.navToggle.pressed);
  await apply({ page: 'recent', navLayout: 'top' });
  const tbTop = await js('window.__pst.topbarInfo()');
  check(!!tbTop && tbTop.topnavVisible === true && tbTop.pillCount === 4, '顶栏模式恢复四枚胶囊', tbTop && tbTop.pillCount);

  const active = state.activeProject || null;
  const projectPath = active ? active.path : (await js('window.__pst.firstProjectPath()'));

  /* ============================================================
     1. 最近改动：无右上统计 / 无副标题 / 当前项目 chip 仍在
     ============================================================ */
  await resize(1440, 900);
  await apply({ page: 'recent' });
  const recentHead = await js('window.__pst.recentHeaderInfo()');
  const recentRemoved = await js('window.__pst.removedDom()');
  check(!!recentHead && !recentHead.hasSub && !recentHead.hasStats,
    '最近改动无副标题、无右上统计', JSON.stringify(recentHead && { sub: recentHead.hasSub, stats: recentHead.hasStats }));
  check(!!recentHead && recentHead.title === '最近改动', '最近改动标题仍在', recentHead && recentHead.title);
  check(!!recentHead && recentHead.chip && !recentHead.chip.off && recentHead.chip.clickable && /当前项目/.test(recentHead.chip.text),
    '最近改动当前项目 chip 仍在且可点击', recentHead && JSON.stringify(recentHead.chip));
  check(!!recentRemoved && recentRemoved.phSub === 0 && recentRemoved.recentStats === 0 && recentRemoved.splitrow === 0,
    '最近改动无 .ph-sub / .ph-stats / .splitrow 遗留 DOM', JSON.stringify(recentRemoved));
  check(!!recentHead && recentHead.acts.some(c => /grpctl/.test(c)) && recentHead.acts.some(c => /btn/.test(c)),
    '最近改动保留重新扫描与分组控件', JSON.stringify(recentHead && recentHead.acts));
  await shot('00-最近改动-浅色.png');

  await js('window.__pst.setUi("theme","dark")');
  await sleep(650);
  await apply({ page: 'recent' });
  const darkHead = await js('window.__pst.recentHeaderInfo()');
  check(!!darkHead && !darkHead.hasSub && !darkHead.hasStats && darkHead.chip && !darkHead.chip.off,
    '深色下最近改动同样无统计 / 副标题，chip 可见', JSON.stringify(darkHead && { sub: darkHead.hasSub, stats: darkHead.hasStats, chip: darkHead.chip }));
  await shot('01-最近改动-深色.png');
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);

  /* ============================================================
     2. 全部项目：无副标题；左组 + 右侧搜索；1280 / 900
     ============================================================ */
  await resize(1280, 820);
  await apply({ page: 'all' });
  const allInfo = await js('window.__pst.allHeaderInfo()');
  check(!!allInfo && !allInfo.hasSub, '全部项目无副标题', JSON.stringify(allInfo && { sub: allInfo.hasSub }));
  check(!!allInfo && /个项目/.test(allInfo.statsText) && /个工程/.test(allInfo.statsText) && /工程占用/.test(allInfo.statsText),
    '全部项目右上统计保留（项目 / 工程 / 占用）', allInfo && allInfo.statsText);
  const tb = allInfo ? allInfo.toolbar : [];
  check(tb.length >= 4 && /grpctl/.test(tb[0].cls) && /seg/.test(tb[1].cls) && /默认值/.test(tb[2].text) &&
    /search/.test(tb[tb.length - 1].cls),
    '全部项目工具条顺序：分组 → 列表/卡片 → 默认值 → 搜索', JSON.stringify(tb));
  check(!!allInfo && !!allInfo.search && !!allInfo.toolbarRect &&
    allInfo.search.right <= allInfo.toolbarRect.right && allInfo.search.right >= allInfo.toolbarRect.right - 26 &&
    allInfo.search.left > allInfo.toolbarRect.left,
    '全部项目搜索框位于工具条右侧', JSON.stringify({ search: allInfo && allInfo.search, toolbar: allInfo && allInfo.toolbarRect }));
  await shot('02-全部项目-1280.png');

  await resize(900, 820);
  await apply({ page: 'all' });
  const all900 = await js('window.__pst.allHeaderInfo()');
  const all900Order = all900 ? all900.toolbar.map(t => t.cls || t.text).join('|') : '';
  check(!!all900 && !all900.hasSub && /grpctl/.test(all900.toolbar[0].cls) && /search/.test(all900.toolbar[all900.toolbar.length - 1].cls),
    '900 宽全部项目仍无副标题，左组在左、搜索在右', all900Order);
  check(!!all900 && !!all900.search && !!all900.toolbarRect && all900.search.right >= all900.toolbarRect.right - 26,
    '900 宽搜索框仍右对齐', JSON.stringify({ search: all900 && all900.search, toolbar: all900 && all900.toolbarRect }));
  await shot('03-全部项目-900.png');

  /* ============================================================
     3. 项目详情：无路径行；标题下一行 chips；右上无大数字
     ============================================================ */
  await resize(1280, 900);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  const detailHead = await js('window.__pst.detailHeaderInfo()');
  const detailRemoved = await js('window.__pst.removedDom()');
  check(!!detailHead && !detailHead.hasPath, '项目详情无路径行', JSON.stringify(detailHead && { path: detailHead.hasPath }));
  check(!!detailHead && !detailHead.hasStatsBlock, '项目详情右上无独立大数字块', JSON.stringify(detailHead && { stats: detailHead.hasStatsBlock }));
  check(!!detailHead && detailHead.chipRows === 1 && detailHead.chipCount === 8,
    '项目详情标题下只有一行 8 个 chips', JSON.stringify({ rows: detailHead && detailHead.chipRows, count: detailHead && detailHead.chipCount }));
  check(!!detailHead && /工程/.test(detailHead.chipText) && /产出/.test(detailHead.chipText) && /标准目录/.test(detailHead.chipText) &&
    /主工程/.test(detailHead.chipText) && /重点/.test(detailHead.chipText) && /测试/.test(detailHead.chipText) &&
    /最后改动/.test(detailHead.chipText) && /占用/.test(detailHead.chipText),
    'chips 含 工程/产出/标准目录/主/重/测/最后改动/占用', detailHead && detailHead.chipText);
  check(!!detailHead && detailHead.chipsRect.left >= detailHead.icon.left &&
    detailHead.chipsRect.top >= detailHead.name.bottom - 1 &&
    detailHead.tools && detailHead.tools.top <= detailHead.chipsRect.top,
    'chips 位于标题下方，切换项目/打开目录仍在第一行右侧', JSON.stringify({ chips: detailHead && detailHead.chipsRect, tools: detailHead && detailHead.tools }));
  check(!!detailRemoved && detailRemoved.pheadStats === 0 && detailRemoved.pheadPath === 0 && detailRemoved.splitrow === 0,
    '项目详情无旧 stats / 路径 / splitrow 遗留 DOM', JSON.stringify(detailRemoved));
  await shot('04-项目详情-检查器前.png');

  /* 打开检查器：整高右侧面板，内容变窄，页头左侧不动 */
  const before = await js('window.__pst.layoutMetrics()');
  const headBefore = await js('window.__pst.detailHeaderInfo()');
  check(await click('.page-detail .erow'), '详情工程行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '详情检查器打开');
  await sleep(350);
  const after = await js('window.__pst.layoutMetrics()');
  const headAfter = await js('window.__pst.detailHeaderInfo()');
  const inspBox = await js('window.__pst.inspectorBox()');
  const audit = await js('window.__pst.overlayAudit()');
  const tools = await js('window.__pst.pheadToolsInfo()');
  check(!!before && !!after && Math.abs((before.content - after.content) - 380) <= 6,
    '打开检查器后内容区宽度减少约 380px（±6px）', before && after && (before.content + ' -> ' + after.content));
  check(!!inspBox && inspBox.position === 'static' && near(inspBox.top, 56, 1) && near(inspBox.bottom, inspBox.pageBottom, 1),
    '检查器 top=56 紧贴顶栏下沿、高度到底部', JSON.stringify(inspBox));
  check(!!inspBox && near(inspBox.width, 380, 1), '检查器默认宽 380px', inspBox && inspBox.width);
  check(!!headBefore && !!headAfter && sameLeftTop(headBefore.icon, headAfter.icon, 1) &&
    sameLeftTop(headBefore.name, headAfter.name, 1) && near(headBefore.chipsRect.left, headAfter.chipsRect.left, 1) &&
    near(headBefore.tools.top, headAfter.tools.top, 1) &&
    near(before.contentRight - headBefore.tools.right, 22, 2) && near(after.contentRight - headAfter.tools.right, 22, 2),
    '检查器打开后页头左侧坐标不变，右侧仅剩切换项目/打开目录',
    JSON.stringify({ icon: [headBefore && headBefore.icon, headAfter && headAfter.icon], name: [headBefore && headBefore.name, headAfter && headAfter.name], tools: [headBefore && headBefore.tools, headAfter && headAfter.tools] }));
  check(!!audit && !audit.actsIntersect, '检查器不与页头工具条相交', JSON.stringify(audit && audit.acts));
  check(!!tools && tools.select && tools.select.visible && tools.select.hit && !tools.select.disabled,
    '「切换项目」打开检查器后仍可见可点', JSON.stringify(tools && tools.select));
  check(!!tools && tools.open && tools.open.visible && tools.open.hit && !tools.open.disabled,
    '「打开项目目录」打开检查器后仍可见可点', JSON.stringify(tools && tools.open));
  check(!!after && !!after.table && !after.table.overflow,
    '1280 打开检查器后工程表无横向滚动', after && JSON.stringify(after.table));
  await shot('05-项目详情-检查器后.png');
  await chipsCheck('1280/100% + 检查器 380');
  await shot('08-详情-chips-1280-检查器380.png');

  /* 拖动到 560：chips 仍完整，分隔条与默认值复位仍可用 */
  await js('(function(){var s=document.querySelector(".insp-split");if(!s)return false;var r=s.getBoundingClientRect();'
    + 's.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,clientX:Math.round(r.left+2),clientY:Math.round(r.top+80)}));'
    + 'document.dispatchEvent(new MouseEvent("mousemove",{bubbles:true,clientX:innerWidth-560,clientY:Math.round(r.top+80)}));'
    + 'document.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}));return true;})()');
  await sleep(350);
  check((await js('window.__pst.inspectorWidth()')) === 560, '检查器仍可拖动调宽到 560', await js('window.__pst.inspectorWidth()'));
  await chipsCheck('1280/100% + 检查器 560');
  await shot('09-详情-chips-检查器560.png');
  await js('(function(){var s=document.querySelector(".insp-split");if(!s)return false;s.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));return true;})()');
  await sleep(350);
  check((await js('window.__pst.inspectorWidth()')) === 380, '双击分隔条恢复默认 380', await js('window.__pst.inspectorWidth()'));
  await escClose();
  await sleep(350);
  check(!(await js('!!document.querySelector("#inspector")')), 'Esc 关闭检查器');

  /* ============================================================
     3b. chips 在缩放 / 绝对时间 / 最窄窗口下仍完整
     ============================================================ */
  await js('window.__pst.setUi("zoomScale", 110)');
  await sleep(750);
  await resize(1280, 900);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '110% 缩放详情行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '110% 缩放详情检查器打开');
  await chipsCheck('1280 + 110% 缩放 + 检查器 380');
  await shot('10-详情-chips-110%.png');
  await escClose();
  await sleep(300);

  await js('window.__pst.setUi("zoomScale", 125)');
  await sleep(750);
  await resize(1280, 900);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '125% 缩放详情行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '125% 缩放详情检查器打开');
  await chipsCheck('1280 + 125% 缩放 + 检查器 380');
  await shot('11-详情-chips-125%.png');
  await escClose();
  await sleep(300);
  await js('window.__pst.setUi("zoomScale", 100)');
  await sleep(700);

  const oldest = (state.projects || []).find(p => /^P001/.test(String(p.id || '')));
  const oldestPath = oldest ? oldest.path : projectPath;
  await js('window.__pst.setUi("timeFormat", "absolute")');
  await sleep(500);
  await resize(1280, 900);
  await apply({ page: 'detail', detailPath: oldestPath, detailView: 'eng' });
  const absHead = await js('window.__pst.detailHeaderInfo()');
  check(!!absHead && /最后改动 2026-10-29/.test(absHead.chipText), '绝对时间下最后改动显示 2026-10-29', absHead && absHead.chipText);
  check(await click('.page-detail .erow'), '绝对时间详情行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '绝对时间详情检查器打开');
  await chipsCheck('timeFormat=absolute + 2026-10-29 + 检查器 380');
  await timeCellsCheck('1280/100% + 检查器 380 工程表绝对时间', true);
  await shot('12-详情-chips-绝对时间-2026-10-29.png');
  await escClose();
  await sleep(300);

  /* 产出台同样使用绝对时间，确认修改时间不折行。 */
  await apply({ page: 'detail', detailPath: oldestPath, detailView: 'out' });
  check(await click('.page-detail .orow'), '绝对时间产出行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '绝对时间产出检查器打开');
  await timeCellsCheck('1280/100% + 检查器 380 产出表绝对时间', true);
  await shot('12b-产出-绝对时间-2026-10-29.png');
  await escClose();
  await sleep(300);

  await resize(1100, 820);
  await apply({ page: 'detail', detailPath: oldestPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '窗口 1100 详情行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '窗口 1100 详情检查器打开');
  await chipsCheck('窗口 1100 最窄 + 检查器 380');
  await timeCellsCheck('窗口 1100 工程表绝对时间', true);
  await shot('13-详情-chips-窗口1100.png');
  await escClose();
  await sleep(300);

  /* 窗口 1100 产出表也验证一次（不另出图）。 */
  await apply({ page: 'detail', detailPath: oldestPath, detailView: 'out' });
  check(await click('.page-detail .orow'), '窗口 1100 产出行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '窗口 1100 产出检查器打开');
  await timeCellsCheck('窗口 1100 产出表绝对时间', true);
  await escClose();
  await sleep(300);
  await js('window.__pst.setUi("timeFormat", "relative")');
  await sleep(500);

  /* 产出检查器同样整高、无横向滚动 */
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'out' });
  const outBefore = await js('window.__pst.layoutMetrics()');
  check(await click('.page-detail .orow'), '产出行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '产出检查器打开');
  await sleep(300);
  const outAfter = await js('window.__pst.layoutMetrics()');
  const outInsp = await js('window.__pst.inspectorBox()');
  check(!!outBefore && !!outAfter && Math.abs((outBefore.content - outAfter.content) - 380) <= 6,
    '产出检查器打开后内容区同样变窄约 380px', outBefore && outAfter && (outBefore.content + ' -> ' + outAfter.content));
  check(!!outInsp && near(outInsp.top, 56, 1) && near(outInsp.bottom, outInsp.pageBottom, 1),
    '产出检查器同样整高贴右', JSON.stringify(outInsp));
  check(!!outAfter && !!outAfter.table && !outAfter.table.overflow,
    '1280 打开产出检查器后产出表无横向滚动', outAfter && JSON.stringify(outAfter.table));
  await escClose();
  await sleep(300);

  /* ============================================================
     4. 最近改动打开检查器（整高面板）
     ============================================================ */
  await apply({ page: 'recent' });
  const recentBefore = await js('window.__pst.layoutMetrics()');
  const recentHeadBefore = await js('window.__pst.recentHeaderInfo()');
  check(await click('.page[data-page="recent"] .rrow'), '最近改动行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '最近改动检查器打开');
  await sleep(300);
  const recentAfter = await js('window.__pst.layoutMetrics()');
  const recentInsp = await js('window.__pst.inspectorBox()');
  const recentHeadAfter = await js('window.__pst.recentHeaderInfo()');
  check(!!recentBefore && !!recentAfter && Math.abs((recentBefore.content - recentAfter.content) - 380) <= 6,
    '最近改动打开检查器后内容区宽度减少约 380px（±6px）', recentBefore && recentAfter && (recentBefore.content + ' -> ' + recentAfter.content));
  check(!!recentInsp && near(recentInsp.top, 56, 1) && near(recentInsp.bottom, recentInsp.pageBottom, 1),
    '最近改动检查器整高贴右', JSON.stringify(recentInsp));
  check(!!recentHeadAfter && !recentHeadAfter.hasStats && !recentHeadAfter.hasSub && recentHeadAfter.chip && !recentHeadAfter.chip.off,
    '最近改动检查器打开后仍无统计 / 副标题，chip 仍在', JSON.stringify({ stats: recentHeadAfter && recentHeadAfter.hasStats, sub: recentHeadAfter && recentHeadAfter.hasSub }));
  await shot('06-最近改动-检查器.png');
  await escClose();
  await sleep(300);

  /* ============================================================
     5. 900px 详情检查器：fixed 整页浮层
     ============================================================ */
  await resize(900, 820);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '900 宽详情行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '900 宽详情检查器打开');
  await sleep(300);
  const nearInsp = await js('window.__pst.inspectorBox()');
  const viewport = await js('({ w: innerWidth, h: innerHeight })');
  check(!!nearInsp && nearInsp.position === 'fixed' && nearInsp.top >= 55 && nearInsp.top <= 57 &&
    Math.abs(nearInsp.right - viewport.w) <= 1,
    '900 宽详情检查器为 fixed 浮层、贴视口右侧自标题栏下沿', JSON.stringify({ insp: nearInsp, viewport }));
  check(!!nearInsp && nearInsp.bottom >= viewport.h - 1, '900 宽检查器高度到底部', JSON.stringify({ bottom: nearInsp && nearInsp.bottom, viewport }));
  await shot('07-项目详情-900-检查器.png');
  await escClose();
  await sleep(300);

  /* ============================================================
     6. P3 证据：900 最近改动浮层 / 未激活 chip / 深色详情头 / 分组同步
     ============================================================ */
  await resize(900, 820);
  await apply({ page: 'recent' });
  check(await click('.page[data-page="recent"] .rrow'), '900 宽最近改动行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '900 宽最近改动检查器打开');
  await sleep(300);
  const recentNear = await js('window.__pst.inspectorBox()');
  check(!!recentNear && recentNear.position === 'fixed' && recentNear.top >= 55 && recentNear.top <= 57 &&
    Math.abs(recentNear.right - viewport.w) <= 1,
    '900 宽最近改动检查器为 fixed 浮层', JSON.stringify(recentNear));
  await shot('14-最近改动-900-浮层.png');
  await escClose();
  await sleep(300);

  await js('window.api.clearActiveProject()');
  await js('window.__pst.reloadState()');
  await sleep(700);
  await apply({ page: 'recent' });
  const offChip = await js('window.__pst.currentProjectChip()');
  check(!!offChip && offChip.off && !offChip.clickable && /未激活项目/.test(offChip.text),
    '无激活项目时显示灰色「未激活项目」chip', offChip && JSON.stringify(offChip));
  await shot('15-最近改动-未激活项目.png');
  await js('window.api.setActiveProject(' + JSON.stringify(projectPath) + ')');
  await js('window.__pst.reloadState()');
  await sleep(700);

  await resize(1280, 900);
  await js('window.__pst.setUi("theme", "dark")');
  await sleep(650);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  const darkDetailHead = await js('window.__pst.detailHeaderInfo()');
  check(!!darkDetailHead && darkDetailHead.chipRows === 1 && darkDetailHead.chipCount === 8 && /占用/.test(darkDetailHead.chipText),
    '深色详情头部 8 个 chips 完整', darkDetailHead && darkDetailHead.chipText);
  await chipsCheck('深色详情头部 1280');
  await shot('16-项目详情-深色头部.png');
  await js('window.__pst.setUi("theme", "light")');
  await sleep(550);

  await resize(1280, 820);
  await apply({ page: 'all' });
  check(await click('.page[data-page="all"] .toolbar [data-ui="timeGroup"][data-val="week"]'), '全部项目可点击「按周」分组');
  await sleep(500);
  check((await js('window.__pst.activeTimeGroup()')) === 'week', '全部项目点击按周后全站分组生效', await js('window.__pst.activeTimeGroup()'));
  check((await js('window.__pst.pageGroupControlValue()')) === '按周', '全部项目分组控件显示「按周」', await js('window.__pst.pageGroupControlValue()'));
  const weekTitles = await js('window.__pst.wallGroupTitles()');
  check(weekTitles.length > 0 && weekTitles.every(t => /周|更早/.test(t)), '全部项目已按周分组', JSON.stringify(weekTitles));
  await shot('17-全部项目-点击分组同步.png');
  check(await click('.page[data-page="all"] .toolbar [data-ui="timeGroup"][data-val="day"]'), '全部项目可切回「相对」分组');
  await sleep(450);
  check((await js('window.__pst.activeTimeGroup()')) === 'day', '全部项目切回相对分组', await js('window.__pst.activeTimeGroup()'));

  /* ============================================================
     7. RC21 交付截图：新视觉全站（浅/深、列表/卡片、设置、引导、弹窗、插件、更新）
     ============================================================ */
  await resize(1280, 900);
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);

  await apply({ page: 'recent', navLayout: 'top' });
  await shot('rc21-最近改动-浅色-1280.png');
  await js('window.__pst.setUi("theme","dark")');
  await sleep(550);
  await apply({ page: 'recent' });
  await shot('rc21-最近改动-深色-1280.png');
  await js('window.__pst.setUi("theme","light")');
  await sleep(450);

  await apply({ page: 'all', wallMode: 'list' });
  await shot('rc21-全部项目-列表-浅色-1280.png');
  await js('window.__pst.setUi("theme","dark")');
  await sleep(500);
  await apply({ page: 'all', wallMode: 'list' });
  await shot('rc21-全部项目-列表-深色-1280.png');
  await apply({ page: 'all', wallMode: 'cards' });
  await shot('rc21-全部项目-卡片-深色-1280.png');
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);
  await apply({ page: 'all', wallMode: 'cards' });
  await shot('rc21-全部项目-卡片-浅色-1280.png');

  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  await shot('rc21-项目详情-浅色-检查器关-1280.png');
  check(await click('.page-detail .erow'), '交付截图：详情行打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '交付截图：详情检查器打开');
  await sleep(300);
  await shot('rc21-项目详情-浅色-检查器开-1280.png');
  await escClose();
  await sleep(250);
  await js('window.__pst.setUi("theme","dark")');
  await sleep(550);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  await shot('rc21-项目详情-深色-检查器关-1280.png');
  check(await click('.page-detail .erow'), '交付截图：深色详情行打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '交付截图：深色详情检查器打开');
  await sleep(300);
  await shot('rc21-项目详情-深色-检查器开-1280.png');
  await escClose();
  await sleep(250);

  /* 设置整窗页：顶栏保留、胶囊可见、设置胶囊激活、侧栏切换隐藏（回到浅色再截） */
  await js('window.__pst.setUi("theme","light")');
  await sleep(550);
  await apply({ page: 'settings', settingsSection: 'root' });
  const setTb = await js('window.__pst.topbarInfo()');
  const setPillActive = await js('!!document.querySelector(".topnav .navi[data-page=settings][aria-current=true]")');
  check(!!setTb && setTb.topnavVisible && setTb.pillCount === 4, '设置页保留顶栏四枚胶囊', setTb && setTb.pillCount);
  check(!!setTb && setTb.navToggle && setTb.navToggle.displayed === false, '设置页隐藏侧栏切换按钮', setTb && JSON.stringify(setTb.navToggle));
  check(setPillActive === true, '设置页「设置」胶囊激活');
  check(await js('!!document.querySelector("#settings-shell .set-back")'), '设置页保留「返回应用」');
  await shot('rc21-设置-浅色-1280.png');
  await apply({ page: 'settings', settingsSection: 'appearance' });
  const uiRows = await js('window.__pst.settingsRowCount()');
  const uiRowKeys = await js('window.__pst.settingsRowKeys()');
  check(uiRows === 10 && uiRowKeys.join(',') === 'theme,zoom,fontFamily,fontSize,density,accent,motion,sidebarWidth,timeFormat,timeGroup', '外观页 10 项设置齐全', uiRowKeys.join(' | '));
  await shot('rc21-设置-外观-浅色-1280.png');
  await js('window.__pst.setUi("theme","dark")');
  await sleep(550);
  await apply({ page: 'settings', settingsSection: 'appearance' });
  const darkAuditSet = await js('window.__pst.themeAudit()');
  check(!!darkAuditSet && darkAuditSet.bodyBg === 'rgb(17, 18, 20)', '设置页深色画布 #111214', darkAuditSet && darkAuditSet.bodyBg);
  await shot('rc21-设置-外观-深色-1280.png');
  await apply({ page: 'settings', settingsSection: 'root' });
  await shot('rc21-设置-深色-1280.png');
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);

  /* 插件页 */
  await apply({ page: 'settings', settingsSection: 'plugins' });
  await js('window.__pst.refreshPlugins()');
  await sleep(900);
  const plugRows = await js('window.__pst.pluginRows()');
  const plugHeads = await js('window.__pst.pluginHeadInfo()');
  check(Array.isArray(plugHeads) && plugHeads.length >= 2, '插件页按软件分行', plugHeads && plugHeads.length);
  check(Array.isArray(plugRows) && plugRows.length >= 2, '插件页有安装目标行', plugRows && plugRows.length);
  await shot('rc21-插件页-1280.png');

  /* 默认值弹窗 */
  await apply({ page: 'all' });
  await js('window.__pst.openDefaultsModal()');
  await sleep(350);
  check(await js('window.__pst.defaultsModalOpen()'), '默认值弹窗可打开');
  await shot('rc21-默认值弹窗-1280.png');
  await js('window.__pst.closeDefaultsModal()');
  await sleep(200);

  /* 引导 */
  await apply({ page: 'recent', onboardingStep: 1 });
  await shot('rc21-引导-1280.png');
  await apply({ onboarding: false });
  await sleep(250);

  /* 更新条：顶栏胶囊 + 设置关于页 */
  await js('window.__pst.setUpdateState({ status:"available", latestVersion:"3.0.0-rc.22", currentVersion:"3.0.0-rc.21", canCheck:true, canDownload:true, feed:"github", feedLabel:"GitHub · Arnoldkevin/ProjectSpecTool" })');
  await apply({ page: 'recent' });
  await sleep(250);
  const tbUpdate = await js('window.__pst.topbarInfo()');
  check(!!tbUpdate && tbUpdate.update && !tbUpdate.update.hidden && tbUpdate.update.height === 26 && tbUpdate.update.dot,
    '更新胶囊 26px、白底描边 + 琥珀点', tbUpdate && JSON.stringify(tbUpdate.update));
  await shot('rc21-更新条-1280.png');
  await apply({ page: 'settings', settingsSection: 'about' });
  await shot('rc21-更新条-关于页-1280.png');
  await js('window.__pst.setUpdateState(null)');
  await sleep(200);

  /* 1100 顶栏 / 1100 侧栏模式 */
  await resize(1100, 820);
  await apply({ page: 'recent', navLayout: 'top' });
  const tb1100 = await js('window.__pst.topbarInfo()');
  check(!!tb1100 && tb1100.height === 56 && tb1100.pillCount === 4 && tb1100.centerOffset <= 0.5,
    '1100 顶栏四胶囊居中（偏移 0）', tb1100 && JSON.stringify({ h: tb1100.height, off: tb1100.centerOffset }));
  const overflow1100 = await js('document.documentElement.scrollWidth');
  check(overflow1100 === 1100, '1100 顶栏模式无横向溢出', overflow1100);
  await shot('rc21-1100-顶栏-最近改动.png');
  await apply({ page: 'recent', navLayout: 'side' });
  const rail1100 = await js('window.__pst.railInfo()');
  const tb1100s = await js('window.__pst.topbarInfo()');
  check(!!rail1100 && rail1100.displayed && rail1100.width === 240, '1100 侧栏 240px', rail1100 && rail1100.width);
  check(!!tb1100s && tb1100s.topnavVisible === false, '1100 侧栏模式顶栏胶囊隐藏', tb1100s && tb1100s.topnavVisible);
  const overflow1100s = await js('document.documentElement.scrollWidth');
  check(overflow1100s === 1100, '1100 侧栏模式无横向溢出', overflow1100s);
  await shot('rc21-1100-侧栏-最近改动.png');
  /* 1100 + 侧栏下详情 8 chips 单行 */
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  const chips1100s = await js('window.__pst.detailChipsLayout()');
  check(!!chips1100s && chips1100s.count === 8 && chips1100s.lines === 1 && !chips1100s.overflow,
    '1100 + 240 侧栏：8 chips 单行不溢出', chips1100s && JSON.stringify({ lines: chips1100s.lines, cw: chips1100s.clientWidth, sw: chips1100s.scrollWidth }));
  await shot('rc21-1100-侧栏-项目详情.png');
  await apply({ page: 'recent', navLayout: 'top' });

  /* 900 详情浮层交付图（另存一份带 rc21 前缀） */
  await resize(900, 900);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '900 详情行可打开浮层');
  check(await waitJs('!!document.querySelector("#inspector")', 6000), '900 详情检查器打开');
  await sleep(300);
  const insp900 = await js('window.__pst.inspectorBox()');
  check(!!insp900 && insp900.position === 'fixed' && insp900.top >= 55 && insp900.top <= 57,
    '900 详情检查器为顶栏下沿浮层', insp900 && JSON.stringify({ pos: insp900.position, top: insp900.top }));
  await shot('rc21-900-详情-检查器浮层.png');
  await escClose();
  await sleep(250);

  /* 收尾：保存侧栏布局（供第二次启动验证持久化），回到最近改动浅色 */
  await resize(1280, 900);
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);
  await js('window.__pst.setUi("navLayout","side")');
  await sleep(900);
  check((await js('window.__pst.navLayoutSaved()')) === 'side', '侧栏布局写入 config.ui.navLayout', await js('window.__pst.navLayoutSaved()'));
  check((await js('window.__pst.appliedNavLayout()')) === 'side', '侧栏布局即时生效', await js('window.__pst.appliedNavLayout()'));

  return finish();
}

module.exports = { runShotCapture };
