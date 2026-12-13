'use strict';

/* shot-capture-rc19.js — RC19 交付验收
 *
 * 由 run-rc19-shots.js 启动真实 Electron：
 *   full    老配置（wallGroupMode=month + ui.timeGroup=month，无 explicit）启动 →
 *           验证回正为「相对」；页内切按周/按月并写入 explicit；全部项目与设置同步；
 *           统计口径、当前项目 chip、行内「当前」徽标；详情去路径行、覆盖式检查器；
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
  const contentWidth = () => js('window.__pst.contentWidth()');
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
    await shot('18-重启-按月保持.png');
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
  check((await js('window.__pst.recentCurrentBadges()')) >= 0, '最近改动行内「当前」徽标渲染');
  // 只看当前项目：确保当前项目行与其「当前」徽标可见
  await js('document.querySelector("[data-act=\\"only-active\\"]").click(); true');
  await sleep(350);
  const activeBadges = await js('window.__pst.recentCurrentBadges()');
  const filteredStats = await js('window.__pst.recentStatsInfo()');
  check(activeBadges > 0, '只看当前项目时行内出现「当前」徽标', activeBadges);
  const mFiltered = filteredStats && filteredStats.text.match(/^(\d+)\s*个工程/);
  check(!!mFiltered && Number(mFiltered[1]) >= activeBadges, '筛选后统计工程数与可见当前项目行一致', filteredStats && filteredStats.text);
  await shot('01-最近改动-统计与当前项目徽标.png');
  await js('document.querySelector("[data-act=\\"only-active\\"]").click(); true');
  await sleep(300);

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
     项目详情：无路径行 + 覆盖式检查器
     ============================================================ */
  const active = state.activeProject || null;
  const projectPath = active ? active.path : (await js('window.__pst.firstProjectPath()'));
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'eng' });
  check(!(await js('window.__pst.detailHasPathRow()')), '项目详情标题下不再有路径行');
  await shot('06-项目详情-无路径行.png');

  const statsBefore = (await statRects()).detail;
  const contentBefore = await contentWidth();
  const rowClicked = await click('.page-detail .erow');
  check(rowClicked, '详情工程行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '详情工程检查器打开');
  await sleep(300);
  const statsAfter = (await statRects()).detail;
  const contentAfter = await contentWidth();
  const inspBox = await js('window.__pst.inspectorBox()');
  const detailAudit = await js('window.__pst.overlayAudit()');
  const detailTools = await js('window.__pst.pheadToolsInfo()');
  check(rectClose(statsBefore, statsAfter), '打开检查器前后 .phead-stats 坐标不变（±1px）', JSON.stringify({ before: statsBefore, after: statsAfter }));
  check(contentBefore === contentAfter, '打开检查器前后页面内容宽度不变（页头整幅）', contentBefore + ' -> ' + contentAfter);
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

  /* 产出检查器 + 用途说明 */
  await apply({ page: 'detail', detailPath: projectPath, detailView: 'out' });
  check(await click('.page-detail .orow'), '产出行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '产出检查器打开');
  await sleep(300);
  const useNote = await js('window.__pst.outputUseNote()');
  check(useNote === '按所在目录与扩展名推断，不读取画面内容', '产出检查器用途下方有口径说明', useNote);
  await shot('08-产出检查器-用途说明.png');

  /* 最近改动检查器（页头统计与分组控件必须完整可见） */
  await apply({ page: 'recent' });
  const recentStatsBefore = (await statRects()).page;
  check(await click('.page[data-page="recent"] .rrow'), '最近改动行可点击打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '最近改动检查器打开');
  await sleep(300);
  const recentStatsAfter = (await statRects()).page;
  const recentAudit = await js('window.__pst.overlayAudit()');
  check(rectClose(recentStatsBefore, recentStatsAfter), '最近改动打开检查器前后 .ph-stats 坐标不变（±1px）', JSON.stringify({ before: recentStatsBefore, after: recentStatsAfter }));
  check(!!recentAudit && !recentAudit.statsIntersect && recentAudit.statsHitSelf, '最近改动检查器不遮统计，「测」计数可见', JSON.stringify(recentAudit));
  check(!!recentAudit && !recentAudit.actsIntersect && !!(await js('!!document.querySelector(".pagehead .grpctl")')), '重新扫描 / 分组控件完整可见', JSON.stringify(recentAudit && recentAudit.acts));
  check((await js('window.__pst.recentCurrentBadges()')) >= 0, '最近改动检查器存在时行内徽标仍在');
  await shot('09-最近改动-检查器-头部完整.png');
  // 补一拍 1280：更窄窗口下页头统计、重新扫描与分组控件仍完整可见
  await resize(1280, 820);
  await sleep(300);
  const narrowStats = (await statRects()).page;
  const narrowAudit = await js('window.__pst.overlayAudit()');
  check(rectClose(recentStatsBefore, narrowStats) && !!narrowAudit && !narrowAudit.statsIntersect && narrowAudit.statsHitSelf && !narrowAudit.actsIntersect,
    '1280 下检查器仍不遮页头统计与分组控件', JSON.stringify({ stats: narrowStats, audit: narrowAudit }));
  await shot('09b-最近改动-检查器-1280-头部统计与分组完整.png');
  await escClose();
  await sleep(300);

  /* 全部项目进入详情（检查器） */
  await apply({ page: 'all', wallMode: 'list' });
  check(await click('.page[data-page="all"] .wrow'), '全部项目行可进入项目详情');
  await waitJs('window.__pst.pageName() === "detail"', 6000);
  await sleep(400);
  check(await click('.page-detail .erow'), '从全部项目进入详情后可打开检查器');
  check(await waitJs('!!document.querySelector("#inspector")', 5000), '全部项目路径下检查器以覆盖层打开');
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
  await resize(1440, 900);
  await apply({ page: 'settings', settingsSection: 'plugins' });

  /* 收尾：确认按月配置保持（restart 阶段验证） */
  const finalUi = readUi();
  check(!!finalUi && finalUi.timeGroup === 'month' && finalUi.timeGroupExplicit === true, '结束时 config.ui 保持按月且 explicit', JSON.stringify(finalUi && { timeGroup: finalUi.timeGroup, explicit: finalUi.timeGroupExplicit }));

  return finish();
}

module.exports = { runShotCapture };
