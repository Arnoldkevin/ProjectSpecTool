'use strict';

/* shot-capture-rc20.js — RC20 交付验收
 *
 * 由 run-rc20-shots.js 启动真实 Electron：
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
    console.log('[rc20-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const escClose = () => js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); true');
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
    fs.writeFileSync(path.join(dir, 'rc20-checks.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log('[rc20-shots] report -> rc20-checks.json', out.pass ? 'PASS' : 'FAIL');
    return out;
  };

  await waitJs('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())', 20000);
  await sleep(500);

  if (mode === 'restart') {
    await apply({ page: 'recent' });
    check((await js('window.__pst.activeTimeGroup()')) === 'day', '重启后默认相对分组', await js('window.__pst.activeTimeGroup()'));
    return finish();
  }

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
  check(!!inspBox && inspBox.position === 'static' && near(inspBox.top, 44, 1) && near(inspBox.bottom, inspBox.pageBottom, 1),
    '检查器 top=44 紧贴标题栏下沿、高度到底部', JSON.stringify(inspBox));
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
  check(!!outInsp && near(outInsp.top, 44, 1) && near(outInsp.bottom, outInsp.pageBottom, 1),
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
  check(!!recentInsp && near(recentInsp.top, 44, 1) && near(recentInsp.bottom, recentInsp.pageBottom, 1),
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
  check(!!nearInsp && nearInsp.position === 'fixed' && nearInsp.top >= 42 && nearInsp.top <= 46 &&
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
  check(!!recentNear && recentNear.position === 'fixed' && recentNear.top >= 42 && recentNear.top <= 46 &&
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

  /* 收尾：回到最近改动，保持浅色 */
  await resize(1440, 900);
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);
  await apply({ page: 'recent' });

  return finish();
}

module.exports = { runShotCapture };
