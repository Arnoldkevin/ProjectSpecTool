'use strict';

/* shot-capture-rc19.js — RC19 交付验收
 *
 * 历史脚本：固定断言 RC19 的页头统计 / 副标题 / 分栏检查器，RC20 起已不适用。
 * 当前验收证据以 shot-capture-rc20.js 与 screenshots/v3.0-rc.20/ 为准。
 *
 * 由 run-rc19-shots.js 启动真实 Electron：
 *   full    老配置（wallGroupMode=month + ui.timeGroup=month，无 explicit）启动 →
 *           验证回正为「相对」；页内切按周/按月并写入 explicit；全部项目与设置同步；
 *           统计口径、当前项目 chip、行内「当前」徽标；详情去路径行、分栏检查器；
 *           产出用途说明；插件品牌图标与每版本一行（浅/深/1280/900/640）。
 *   restart 同一 userData 重启，验证按月分组保持。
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
    console.log('[rc19-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const apply = async spec => { await js('window.__pst.apply(' + JSON.stringify(spec) + ')'); await sleep(280); };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const cfgFile = path.join(process.env.PST_USER_DATA || '', 'config.json');
  const readCfg = () => { try { return JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch (e) { return null; } };
  const readUi = () => { const c = readCfg(); return c && c.ui ? c.ui : null; };
  const waitUi = async (key, val, timeout) => {
    const end = Date.now() + (timeout || 8000);
    while (Date.now() < end) {
      const ui = readUi();
      if (ui && String(ui[key]) === String(val)) return true;
      await sleep(120);
    }
    return false;
  };
  const escClose = () => js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); true');
  const resize = async (w, h) => {
    if (win.isMaximized()) win.unmaximize();
    try { win.setMinimumSize(600, 600); } catch (e) {}
    win.setContentSize(w, h);
    await sleep(700);
  };
  const currentMode = () => js('window.__pst.activeTimeGroup()');
  const pageGroup = () => js('window.__pst.pageGroupControlValue()');
  const statRects = () => js('window.__pst.statsRects()');
  const rectClose = (a, b) => a && b && Math.abs(a.left - b.left) <= 1 && Math.abs(a.right - b.right) <= 1;
  const out = { mode, checks, pass: false, finishedAt: '' };
  const finish = () => {
    out.pass = checks.every(c => c.pass);
    out.finishedAt = new Date().toISOString();
    const reportName = mode === 'restart' ? 'rc19-checks-restart.json' : 'rc19-checks.json';
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log('[rc19-shots] report ->', reportName, out.pass ? 'PASS' : 'FAIL');
    return out;
  };

  await waitJs('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())', 20000);
  await sleep(500);

  /* ============================================================
     restart：分组方式重启保持
     ============================================================ */
  if (mode === 'restart') {
    await apply({ page: 'recent' });
    check((await currentMode()) === 'month', '重启后保持按月分组', await currentMode());
    check((await pageGroup()) === '按月', '重启后页内分组控件显示「按月」', await pageGroup());
    const ui = readUi();
    check(!!ui && ui.timeGroup === 'month' && ui.timeGroupExplicit === true, '重启后 config.ui.timeGroup=month 且 explicit=true', JSON.stringify(ui && { timeGroup: ui.timeGroup, explicit: ui.timeGroupExplicit }));
    const titles = await js('window.__pst.recentGroupTitles()');
    check(titles.length > 0 && titles.every(t => /年.*月/.test(t) || /更早/.test(t)), '重启后最近改动仍按月分组', JSON.stringify(titles));
    await shot('26-重启-按月保持.png');
    return finish();
  }

  /* ============================================================
     full：老配置迁移回正
     ============================================================ */
  await apply({ page: 'recent' });
  check((await currentMode()) === 'day', '老配置（timeGroup=month）启动回正为相对分组', await currentMode());
  check((await pageGroup()) === '相对', '页内分组控件默认「相对」', await pageGroup());
  check((await js('window.__pst.pageGroupControlCount()')) === 1, '最近改动页头有 1 个分组控件');
  const subtitle = await js('document.querySelector(".page[data-page=\\"recent\\"] .ph-sub").textContent.trim()');
  check(/今天 \/ 昨天 \/ 本周 \/ 更早/.test(subtitle), '页头副标题跟随相对分组', subtitle);
  await shot('00-老配置迁移-相对分组.png');

  /* 统计口径 / 当前项目 chip / 行内当前徽标 */
  const stats = await js('window.__pst.recentStatsInfo()');
  const chip = await js('window.__pst.currentProjectChip()');
  check(!!stats && /个工程/.test(stats.text) && /个项目/.test(stats.text) && /主/.test(stats.text) && /重/.test(stats.text) && /测/.test(stats.text),
    '统计显示 工程/项目/主/重/测', stats && stats.text);
  check(!!stats && /^当前筛选结果：\d+ 个工程，来自 \d+ 个项目$/.test(stats.title), '统计 title 说明筛选结果', stats && stats.title);
  check(!!chip && !chip.off && chip.clickable && /当前项目/.test(chip.text), '页头显示当前项目 chip', chip && JSON.stringify(chip));
  const statRowCount = t => Number((String(t).match(/^(\d+)\s*个工程/) || [0, -1])[1]);
  const statProjCount = t => Number((String(t).match(/个工程\s*(\d+)\s*个项目/) || [0, -1])[1]);
  const statTitle = (n, p) => '当前筛选结果：' + n + ' 个工程，来自 ' + p + ' 个项目';
  const baseDom = await js('window.__pst.recentDomStats()');
  check(baseDom.rows > 0 && statRowCount(stats.text) === baseDom.rows && statProjCount(stats.text) === baseDom.projects,
    '未筛选时统计工程数 / 去重项目数与列表一致', JSON.stringify({ stats: stats.text, dom: baseDom }));
  check(baseDom.badges > 0, '当前项目行内「当前」徽标渲染', baseDom.badges);
  await shot('01-最近改动-统计与当前项目徽标.png');

  // 搜索过滤：统计与列表同步（含项目去重）
  await apply({ page: 'recent', query: '云图' });
  const searchStats = await js('window.__pst.recentStatsInfo()');
  const searchDom = await js('window.__pst.recentDomStats()');
  check(searchDom.rows > 0 && searchDom.rows < baseDom.rows &&
    statRowCount(searchStats.text) === searchDom.rows && statProjCount(searchStats.text) === searchDom.projects &&
    searchStats.title === statTitle(searchDom.rows, searchDom.projects),
    '搜索过滤后统计行数 / 项目去重与列表一致', JSON.stringify({ stats: searchStats.text, dom: searchDom }));

  // 软件筛选：AE / C4D / BL / PR
  await apply({ page: 'recent', query: '' });
  for (const k of ['AE', 'C4D', 'BL', 'PR']) {
    await apply({ page: 'recent', kind: k });
    const kStats = await js('window.__pst.recentStatsInfo()');
    const kDom = await js('window.__pst.recentDomStats()');
    check(kDom.rows > 0 && statRowCount(kStats.text) === kDom.rows && statProjCount(kStats.text) === kDom.projects &&
      kDom.kinds.every(x => x === k) && kStats.title === statTitle(kDom.rows, kDom.projects),
      '按 ' + k + ' 筛选后统计与列表一致', JSON.stringify({ stats: kStats.text, dom: kDom }));
  }

  // 只看当前项目：项目数收敛为 1，行内徽标数与行数一致
  await apply({ page: 'recent', kind: 'all', onlyActive: true });
  const oaStats = await js('window.__pst.recentStatsInfo()');
  const oaDom = await js('window.__pst.recentDomStats()');
  check(oaDom.rows > 0 && statRowCount(oaStats.text) === oaDom.rows && statProjCount(oaStats.text) === 1 &&
    oaDom.badges === oaDom.rows, '只看当前项目：统计行数 / 项目数 / 当前徽标一致', JSON.stringify({ stats: oaStats.text, dom: oaDom }));
  await apply({ page: 'recent', onlyActive: false });

  /* 页内切按周 / 按月，写入配置与 explicit */
  const weekOk = await click('.page[data-page="recent"] [data-ui="timeGroup"][data-val="week"]');
  await sleep(450);
  check(weekOk, '最近改动页内可点「按周」');
  check((await currentMode()) === 'week', '页内切换后按周生效', await currentMode());
  check(await waitUi('timeGroup', 'week'), '按周写入 config.ui.timeGroup', JSON.stringify(readUi()));
  check(readUi() && readUi().timeGroupExplicit === true, '按周写入 config.ui.timeGroupExplicit=true');
  await shot('02-最近改动-页内按周.png');

  const monthOk = await click('.page[data-page="recent"] [data-ui="timeGroup"][data-val="month"]');
  await sleep(450);
  check(monthOk, '最近改动页内可点「按月」');
  check((await currentMode()) === 'month', '页内切换后按月生效', await currentMode());
  check(await waitUi('timeGroup', 'month'), '按月写入 config.ui.timeGroup', JSON.stringify(readUi()));
  await shot('03-最近改动-页内按月.png');

  /* 全部项目同步 */
  await apply({ page: 'all' });
  check((await pageGroup()) === '按月', '全部项目页内分组同步为「按月」', await pageGroup());
  const wallTitles = await js('window.__pst.wallGroupTitles()');
  check(wallTitles.length > 0 && wallTitles.every(t => /年.*月/.test(t) || /更早/.test(t)), '全部项目按月份分组', JSON.stringify(wallTitles));
  await shot('04-全部项目-按月同步.png');

  /* 设置→外观→时间分组方式同步 */
  await apply({ page: 'settings', settingsSection: 'appearance' });
  const pressed = await js('(function(){var e=document.querySelector("[data-ui=\\"timeGroup\\"][aria-pressed=\\"true\\"]");return e?e.textContent.trim():"";})()');
  check(pressed === '按月', '设置→外观时间分组同步为「按月」', pressed);
  await js('(function(){var e=document.querySelector("[data-ui-row=\\"timeGroup\\"]");if(e)e.scrollIntoView({block:"center"});return true;})()');
  await sleep(300);
  await shot('05-设置-外观-分组同步按月.png');

  /* ============================================================
     项目详情：无路径行 + 页头下方分栏检查器
     ============================================================ */
  const active = state.activeProject || null;
  const projectPath = active ? active.path : (await js('window.__pst.firstProjectPath()'));
  await resize(1280, 900);
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(!(await js('window.__pst.detailHasPathRow()')), '项目详情标题下不再有路径行');
  await shot('06-项目详情-无路径行.png');

  const statsBefore = (await statRects()).detail;
  const engSplitBefore = await js('window.__pst.splitMetrics()');
  const rowClicked = await click('.page-detail .erow');
  check(rowClicked, '详情工程行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '详情工程检查器打开');
  await sleep(300);
  const statsAfter = (await statRects()).detail;
  const engSplitAfter = await js('window.__pst.splitMetrics()');
  const inspBox = await js('window.__pst.inspectorBox()');
  const detailAudit = await js('window.__pst.overlayAudit()');
  const detailTools = await js('window.__pst.pheadToolsInfo()');
  check(rectClose(statsBefore, statsAfter), '打开检查器前后 .phead-stats 坐标不变（±1px）', JSON.stringify({ before: statsBefore, after: statsAfter }));
  check(!!engSplitBefore && !!engSplitAfter && Math.abs((engSplitBefore.body - engSplitAfter.body) - 380) <= 4,
    '打开检查器后详情主体实际收缩约 380px（±4px）', engSplitBefore && engSplitAfter && (engSplitBefore.body + ' -> ' + engSplitAfter.body));
  check(!!engSplitAfter && !!engSplitAfter.table && !engSplitAfter.table.overflow,
    '1280 打开检查器后工程表无横向滚动', engSplitAfter && JSON.stringify(engSplitAfter.table));
  check(!!detailAudit && !detailAudit.statsIntersect && detailAudit.statsHitSelf, '检查器与页头统计无交集，统计中心点可见', JSON.stringify(detailAudit));
  check(!!detailAudit && !detailAudit.actsIntersect, '检查器与页头工具条无交集', JSON.stringify(detailAudit && detailAudit.acts));
  check(!!detailTools && detailTools.select && detailTools.select.visible && detailTools.select.hit && !detailTools.select.disabled,
    '「切换项目」可见可点', JSON.stringify(detailTools && detailTools.select));
  check(!!detailTools && detailTools.open && detailTools.open.visible && detailTools.open.hit && !detailTools.open.disabled,
    '「打开项目目录」可见可点', JSON.stringify(detailTools && detailTools.open));
  check(!!inspBox && inspBox.top > (statsAfter ? statsAfter.bottom : 0) - 1, '检查器从页头下方开始，不再盖住统计', inspBox && JSON.stringify(inspBox));
  await shot('07-项目详情-检查器-打开后.png');
  await escClose();
  await sleep(350);
  check(!(await js('!!document.querySelector("#inspector")')), 'Esc 关闭检查器');

  /* 产出检查器 + 用途说明（1280 下同样不得出现横向滚动） */
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'out' });
  const outSplitBefore = await js('window.__pst.splitMetrics()');
  check(await click('.page-detail .orow'), '产出行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '产出检查器打开');
  await sleep(300);
  const outSplitAfter = await js('window.__pst.splitMetrics()');
  check(!!outSplitBefore && !!outSplitAfter && Math.abs((outSplitBefore.body - outSplitAfter.body) - 380) <= 4,
    '产出检查器打开后详情主体实际收缩约 380px（±4px）', outSplitBefore && outSplitAfter && (outSplitBefore.body + ' -> ' + outSplitAfter.body));
  check(!!outSplitAfter && !!outSplitAfter.table && !outSplitAfter.table.overflow,
    '1280 打开检查器后产出表无横向滚动', outSplitAfter && JSON.stringify(outSplitAfter.table));
  const useNote = await js('window.__pst.outputUseNote()');
  check(useNote === '按所在目录与扩展名推断，不读取画面内容', '产出检查器用途下方有口径说明', useNote);
  await shot('08-产出检查器-用途说明.png');
  await escClose();
  await sleep(300);

  /* 最近改动检查器（页头统计与分组控件必须完整可见） */
  await apply({ page: 'recent' });
  const recentStatsBefore = (await statRects()).page;
  const recentSplitBefore = await js('window.__pst.splitMetrics()');
  check(await click('.page[data-page="recent"] .rrow'), '最近改动行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '最近改动检查器打开');
  await sleep(300);
  const recentStatsAfter = (await statRects()).page;
  const recentSplitAfter = await js('window.__pst.splitMetrics()');
  const recentAudit = await js('window.__pst.overlayAudit()');
  check(rectClose(recentStatsBefore, recentStatsAfter), '最近改动打开检查器前后 .ph-stats 坐标不变（±1px）', JSON.stringify({ before: recentStatsBefore, after: recentStatsAfter }));
  check(!!recentSplitBefore && !!recentSplitAfter && Math.abs((recentSplitBefore.body - recentSplitAfter.body) - 380) <= 4,
    '最近改动打开检查器后列表主体实际收缩约 380px（±4px）', recentSplitBefore && recentSplitAfter && (recentSplitBefore.body + ' -> ' + recentSplitAfter.body));
  check(!!recentAudit && !recentAudit.statsIntersect && recentAudit.statsHitSelf, '最近改动检查器不遮统计，「测」计数可见', JSON.stringify(recentAudit));
  check(!!recentAudit && !recentAudit.actsIntersect && !!(await js('!!document.querySelector(".pagehead .grpctl")')), '重新扫描 / 分组控件完整可见', JSON.stringify(recentAudit && recentAudit.acts));
  check((await js('window.__pst.recentDomStats()')).badges > 0, '最近改动检查器存在时行内「当前」徽标仍在');
  await shot('09-最近改动-检查器-头部完整.png');
  // 补一拍 1280：更窄窗口下页头统计、重新扫描与分组控件仍完整可见
  await resize(1280, 820);
  await sleep(300);
  const narrowStats = (await statRects()).page;
  const narrowAudit = await js('window.__pst.overlayAudit()');
  const narrowSplit = await js('window.__pst.splitMetrics()');
  check(rectClose(recentStatsBefore, narrowStats) && !!narrowAudit && !narrowAudit.statsIntersect && narrowAudit.statsHitSelf && !narrowAudit.actsIntersect,
    '1280 下检查器仍不遮页头统计与分组控件', JSON.stringify({ stats: narrowStats, audit: narrowAudit }));
  check(!!narrowSplit && Math.abs(narrowSplit.insp - 380) <= 1 && narrowSplit.body > 0,
    '1280 下检查器仍为贴右分栏且主体独立', JSON.stringify(narrowSplit));
  await shot('09b-最近改动-检查器-1280-头部统计与分组完整.png');
  await escClose();
  await sleep(300);

  /* 全部项目进入详情（检查器） */
  await apply({ page: 'all', wallMode: 'list' });
  check(await click('.page[data-page="all"] .wrow'), '全部项目行可进入项目详情');
  await waitJs('window.__pst.pageName() === "detail"', 6000);
  await sleep(400);
  check(await click('.page-detail .erow'), '从全部项目进入详情后可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '全部项目路径下检查器打开');
  const allPathSplit = await js('window.__pst.splitMetrics()');
  check(!!allPathSplit && Math.abs(allPathSplit.insp - 380) <= 1 && allPathSplit.body > 0 &&
    allPathSplit.body < allPathSplit.row - 300, '检查器位于主体右侧分栏，主体已收缩', JSON.stringify(allPathSplit));
  await shot('10-全部项目-进入详情-检查器.png');
  await escClose();
  await sleep(300);

  /* ============================================================
     插件：品牌图标 + 每版本一行
     ============================================================ */
  await apply({ page: 'settings', settingsSection: 'plugins' });
  check(await waitJs('document.querySelectorAll("[data-plugin-group]").length >= 3', 8000), '插件页显示三张软件卡片');
  check(await waitJs('document.querySelectorAll(".ptarget[data-plugin-id]").length >= 4', 8000), '每个安装目标合并为一行');
  await waitJs('Array.prototype.every.call(document.querySelectorAll(".plugin-logo"),function(i){return i.complete&&i.naturalWidth>0;})', 5000);
  const heads = await js('window.__pst.pluginHeadInfo()');
  check(heads.length >= 3 && heads.every(h => /icons\/(ae|c4d|blender)\.svg$/.test(h.icon) && h.iconLoaded), '卡片头使用品牌 SVG 图标且加载成功', JSON.stringify(heads));
  check(heads.every(h => !h.kindBadge), '卡片头不再用文字 AE/C4D/BL 徽标充当图标');
  check(heads.every(h => /ExtendScript 面板|Python 3 脚本面板|Python 插件/.test(h.topText) && /检测状态/.test(h.topText)), '卡片头保留类型与检测状态', JSON.stringify(heads.map(h => h.topText)));
  const rows = await js('window.__pst.pluginRows()');
  check(rows.filter(r => r.version).length >= 4, '每行都有版本徽标', JSON.stringify(rows.map(r => r.version)));
  check(rows.every(r => r.path && r.pill && r.action && r.hasOpen), '每行都有路径、状态、操作与定位按钮', JSON.stringify(rows));
  check(rows.every(r => r.height <= 42), '安装目标单行高度正常', JSON.stringify(rows.map(r => r.height)));
  // 「在文件夹中显示」：未安装行回退到存在的目录，不得指向不存在的插件文件
  check(rows.every(r => r.openDisabled || (r.openPath && r.openAct === (r.status === 'missing' ? 'open-folder' : 'show-in-folder'))),
    '未安装行的定位按钮回退到已存在目录', JSON.stringify(rows.map(r => ({ s: r.status, p: r.openPath, a: r.openAct, d: r.openDisabled }))));
  // 旧版 C4D：优先 target.version，名称缺版本时解析 R 系列
  const c4dRows = rows.filter(r => r.app === 'C4D');
  check(c4dRows.length === 5 && c4dRows.every(r => /^(R\d{2}|20\d{2})$/.test(r.versionText)),
    'C4D 5 个版本（含 R 系列）版本徽标正确', JSON.stringify(c4dRows.map(r => r.versionText)));
  check(rows.every(r => !r.versionClipped), '版本徽标超长时省略而非撑破行', JSON.stringify(rows.map(r => r.versionClipped)));
  await shot('11-插件-品牌图标-浅色.png');

  await js('window.__pst.setUi("theme","dark")');
  await sleep(600);
  await apply({ page: 'settings', settingsSection: 'plugins' });
  check(await waitJs('document.querySelectorAll(".ptarget[data-plugin-id]").length >= 4', 6000), '深色下插件行仍渲染');
  const darkHeads = await js('window.__pst.pluginHeadInfo()');
  check(darkHeads.every(h => h.iconLoaded), '深色下品牌图标加载成功', JSON.stringify(darkHeads.map(h => h.icon)));
  await shot('12-插件-品牌图标-深色.png');
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);

  for (const [w, h, name] of [[1280, 820, '13-插件-窄窗-1280.png'], [900, 820, '14-插件-窄窗-900.png'], [640, 820, '15-插件-窄窗-640.png']]) {
    await resize(w, h);
    await apply({ page: 'settings', settingsSection: 'plugins' });
    await waitJs('document.querySelectorAll(".ptarget[data-plugin-id]").length >= 4', 6000);
    const info = await js('(function(){var card=document.querySelector(".plugins-shell");var rows=Array.prototype.map.call(document.querySelectorAll(".ptarget[data-plugin-id]"),function(n){var r=n.getBoundingClientRect();var b=n.querySelector(".popen");var br=b?b.getBoundingClientRect():null;return {h:Math.round(r.height),right:Math.round(r.right),btnRight:br?Math.round(br.right):-1};});return {win:innerWidth,docW:document.documentElement.scrollWidth,cardRight:card?Math.round(card.getBoundingClientRect().right):-1,rows:rows};})()');
    const ok = info && info.docW <= info.win + 1 && info.rows.every(r => r.h <= 42 && r.btnRight <= info.cardRight + 1 && r.btnRight > 0);
    check(ok, '窄窗口 ' + w + ' 插件路径省略且按钮不挤压', JSON.stringify(info));
    await shot(name);
  }
  // C4D 5 个版本在 640 窄窗下的版本徽标（fixture 见 PST_PLUGIN_E2E_C4D_EXTRA）
  await js('(function(){var e=document.querySelector("[data-plugin-group=\\"C4D\\"]");if(e)e.scrollIntoView({block:"start"});return !!e;})()');
  await sleep(300);
  const narrowRows = await js('window.__pst.pluginRows()');
  const narrowC4d = narrowRows.filter(r => r.app === 'C4D');
  check(narrowC4d.length === 5 && narrowC4d.every(r => !r.versionClipped && /^(R\d{2}|20\d{2})$/.test(r.versionText)),
    '640 窄窗下 C4D 5 个版本徽标完整', JSON.stringify(narrowC4d.map(r => r.versionText)));
  await shot('16-C4D-版本徽标-640.png');

  /* ============================================================
     ≤900px：检查器 fixed 相对视口（详情页不受 container-type 影响）
     ============================================================ */
  await resize(900, 820);
  await apply({ page: 'recent' });
  check(await click('.page[data-page="recent"] .rrow'), '900 宽最近改动行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '900 宽最近改动检查器打开');
  await sleep(300);
  const nearRecent = await js('window.__pst.inspectorBox()');
  check(!!nearRecent && nearRecent.position === 'fixed' && nearRecent.top >= 42 && nearRecent.top <= 46 &&
    Math.abs(nearRecent.right - nearRecent.pageRight) <= 1,
    '900 宽最近改动检查器 fixed 贴视口右侧、自标题栏下沿开始', JSON.stringify(nearRecent));
  await shot('17-最近改动-900-检查器.png');
  await escClose();
  await sleep(300);

  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '900 宽详情工程行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '900 宽详情检查器打开');
  await sleep(300);
  const nearDetail = await js('window.__pst.inspectorBox()');
  check(!!nearDetail && nearDetail.position === 'fixed' && nearDetail.top >= 42 && nearDetail.top <= 46 &&
    Math.abs(nearDetail.right - nearDetail.pageRight) <= 1,
    '900 宽详情检查器 fixed 相对视口（container-type 不再偏移）', JSON.stringify(nearDetail));
  await shot('18-项目详情-900-检查器.png');
  await escClose();
  await sleep(300);

  /* 125% 缩放：CSS 视口更窄，fixed 检查器仍贴视口 */
  await js('window.__pst.setUi("zoomScale", 125)');
  await sleep(700);
  await resize(900, 820);
  await apply({ page: 'recent' });
  check(await click('.page[data-page="recent"] .rrow'), '125% 缩放最近改动行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '125% 缩放最近改动检查器打开');
  await sleep(300);
  const zoomRecent = await js('window.__pst.inspectorBox()');
  check(!!zoomRecent && zoomRecent.position === 'fixed' && zoomRecent.top >= 42 && zoomRecent.top <= 46 &&
    Math.abs(zoomRecent.right - zoomRecent.pageRight) <= 1,
    '125% 缩放下最近改动检查器贴视口', JSON.stringify(zoomRecent));
  await shot('19-最近改动-125%-检查器.png');
  await escClose();
  await sleep(300);

  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '125% 缩放详情工程行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '125% 缩放详情检查器打开');
  await sleep(300);
  const zoomDetail = await js('window.__pst.inspectorBox()');
  check(!!zoomDetail && zoomDetail.position === 'fixed' && zoomDetail.top >= 42 && zoomDetail.top <= 46 &&
    Math.abs(zoomDetail.right - zoomDetail.pageRight) <= 1,
    '125% 缩放下详情检查器贴视口（不偏移）', JSON.stringify(zoomDetail));
  await shot('20-项目详情-125%-检查器.png');
  await escClose();
  await sleep(300);
  await js('window.__pst.setUi("zoomScale", 100)');
  await sleep(600);
  await resize(1440, 900);

  /* ============================================================
     深色证据：最近改动页头 / 检查器 / 详情 / 用途说明
     ============================================================ */
  await js('window.__pst.setUi("theme","dark")');
  await sleep(600);
  await apply({ page: 'recent' });
  const darkChip = await js('window.__pst.currentProjectChip()');
  const darkDom = await js('window.__pst.recentDomStats()');
  check(!!darkChip && !darkChip.off && darkChip.clickable && darkDom.badges > 0 && (await pageGroup()) === '按月' &&
    (await js('window.__pst.pageGroupControlCount()')) === 1,
    '深色下当前项目 chip / 「当前」徽标 / 分组控件均可见', JSON.stringify({ chip: darkChip, dom: darkDom }));
  await shot('21-最近改动-深色-页头.png');
  check(await click('.page[data-page="recent"] .rrow'), '深色最近改动行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '深色最近改动检查器打开');
  await sleep(300);
  await shot('22-最近改动-深色-检查器.png');
  await escClose();
  await sleep(300);

  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(await click('.page-detail .erow'), '深色详情工程行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '深色详情检查器打开');
  await sleep(300);
  await shot('23-项目详情-深色-检查器.png');
  await escClose();
  await sleep(300);

  await apply({ page: 'detail', detailPath: projectPath, detailView: 'out' });
  check(await click('.page-detail .orow'), '深色产出行可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '深色产出检查器打开');
  await sleep(300);
  check((await js('window.__pst.outputUseNote()')) === '按所在目录与扩展名推断，不读取画面内容', '深色下用途说明小字仍在');
  await shot('24-产出-深色-用途说明.png');
  await escClose();
  await sleep(300);
  await js('window.__pst.setUi("theme","light")');
  await sleep(500);

  /* ============================================================
     无激活项目：灰色「未激活项目」chip
     ============================================================ */
  await js('window.api.clearActiveProject()');
  await js('window.__pst.reloadState()');
  await sleep(700);
  await apply({ page: 'recent' });
  const offChip = await js('window.__pst.currentProjectChip()');
  const offDom = await js('window.__pst.recentDomStats()');
  check(!!offChip && offChip.off && !offChip.clickable && /未激活项目/.test(offChip.text),
    '无激活项目时显示灰色「未激活项目」chip', offChip && JSON.stringify(offChip));
  check(offDom.badges === 0 && (await pageGroup()) === '按月' && (await js('window.__pst.pageGroupControlCount()')) === 1,
    '无激活项目时无「当前」徽标，分组控件仍在', JSON.stringify(offDom));
  await shot('25-最近改动-未激活项目-灰色chip.png');
  await js('window.api.setActiveProject(' + JSON.stringify(projectPath) + ')');
  await js('window.__pst.reloadState()');
  await sleep(500);

  /* 收尾：确认按月配置保持（restart 阶段验证） */
  const finalUi = readUi();
  check(!!finalUi && finalUi.timeGroup === 'month' && finalUi.timeGroupExplicit === true, '结束时 config.ui 保持按月且 explicit', JSON.stringify(finalUi && { timeGroup: finalUi.timeGroup, explicit: finalUi.timeGroupExplicit }));

  return finish();
}

module.exports = { runShotCapture };
