'use strict';

/* shot-capture-rc8.js — RC8 字重 / 行距 / 分组 / 详情头部验收。
 *
 * 由 run-rc8-shots.js 启动一次真实 Electron：
 *   1) 最近改动：行高 ≥56、工程名 500 / Ink、表头 40 sticky、备注间距 4–6px；
 *   2) 项目详情：头部 ≤200px，行距 8 / 12 / 16px，工程行与产出行 ≥56；
 *   3) 全部项目：默认平铺无分组；切「按月份」后按「YYYY 年 M 月 / 更早」分组并写入配置；
 *   4) 设置页保持现状；
 *   5) 全站无 700 及以上字重。
 *
 * 截图输出：screenshots/v3.0-rc.8（由 runner 通过 PST_CAPTURE_DIR 指定）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc8-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const rect = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var r=e.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height,bottom:r.bottom};})()');
  const css = (sel, prop) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?getComputedStyle(e).' + prop + ':"";})()');
  const shot = async name => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };

  const INK = 'rgb(23, 24, 28)';
  const JADE = 'rgb(15, 118, 110)';
  const JADE_WASH = 'rgb(214, 241, 236)';

  fs.mkdirSync(dir, { recursive: true });
  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.8', '运行版本为 3.0.0-rc.8', await js('window.__pst.stateVersion()'));

  /* ---------------- 一、最近改动：行距与字重 ---------------- */
  await js('window.__pst.apply({ page: "recent", select: null })');
  await waitJs('!!document.querySelector(".page-recent .erow")', 10000);
  const headH = await rect('.page-recent .thead-er');
  check(!!headH && Math.round(headH.height) === 40, '最近改动表头 40px', headH && Math.round(headH.height));
  check((await css('.page-recent .thead-er', 'position')) === 'sticky', '最近改动表头 sticky');

  const rowGeom = await js('(function(){' +
    'var e=document.querySelector(".page-recent .erow");if(!e)return null;' +
    'var s=getComputedStyle(e),n=e.querySelector(".row-name"),note=e.querySelector(".row-note");' +
    'if(!n||!note)return null;var nr=n.getBoundingClientRect(),tr=note.getBoundingClientRect();' +
    'return {h:e.getBoundingClientRect().height,pad:s.paddingTop+" / "+s.paddingBottom,' +
    'weight:getComputedStyle(n).fontWeight,color:getComputedStyle(n).color,' +
    'fs:getComputedStyle(n).fontSize,noteGap:tr.top-nr.bottom,' +
    'radius:s.borderRadius,border:s.borderBottomWidth+" "+s.borderBottomColor};})()');
  check(!!rowGeom && rowGeom.h >= 56, '最近改动工程行高 ≥ 56px', rowGeom && Math.round(rowGeom.h));
  check(!!rowGeom && rowGeom.weight === '500', '列表工程名字重 500', rowGeom && rowGeom.weight);
  check(!!rowGeom && rowGeom.color === INK, '列表工程名颜色 Ink #17181C', rowGeom && rowGeom.color);
  check(!!rowGeom && (rowGeom.fs === '15px' || rowGeom.fs === '16px'), '列表工程名字号 15–16px', rowGeom && rowGeom.fs);
  check(!!rowGeom && rowGeom.noteGap >= 3.5 && rowGeom.noteGap <= 6.5, '备注行与标题间距 4–6px', rowGeom && Math.round(rowGeom.noteGap * 10) / 10);
  check(!!rowGeom && parseFloat(rowGeom.radius) === 0 && rowGeom.border.indexOf('1px') === 0, '列表仍为行 + 1px 分隔线，不是卡片', rowGeom && (rowGeom.radius + ' / ' + rowGeom.border));

  const titleCss = await js('(function(){var e=document.querySelector(".page-recent .ph-title");if(!e)return null;var s=getComputedStyle(e);return {weight:s.fontWeight,ls:s.letterSpacing};})()');
  check(!!titleCss && titleCss.weight === '600', '页面大标题字重 600', titleCss && titleCss.weight);
  check(!!titleCss && (titleCss.ls === 'normal' || titleCss.ls === '0px'), '页面大标题无中文附加字距', titleCss && titleCss.ls);
  await shot('01-recent.png');

  /* ---------------- 二、项目详情：疏朗头部 ---------------- */
  const firstProj = state.projects && state.projects[0];
  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: firstProj.path, detailView: 'proj' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .phead-name")', 10000);

  const phead = await js('(function(){' +
    'function r(s){var e=document.querySelector(s);return e?e.getBoundingClientRect():null;}' +
    'var h=r(".phead"),r1=r(".phead-row1"),r2=r(".phead-meta"),r3=r(".phead-path"),r4=r(".phead-row4"),r5=r(".phead-row5");' +
    'if(!h||!r1||!r2||!r3||!r4||!r5)return null;' +
    'return {height:h.height,g12:r2.top-r1.bottom,g23:r3.top-r2.bottom,g34:r4.top-r3.bottom,g45:r5.top-r4.bottom,' +
    'nameWeight:getComputedStyle(document.querySelector(".phead-name")).fontWeight,' +
    'pathMono:/mono|Consolas|Cascadia|JetBrains|Geist/i.test(getComputedStyle(document.querySelector(".phead-path")).fontFamily),' +
    'pathSize:getComputedStyle(document.querySelector(".phead-path")).fontSize,' +
    'metaSize:getComputedStyle(document.querySelector(".phead-meta")).fontSize,' +
    'searchFilterSameRow:(function(){var q=document.querySelector(".phead-row5 .searchbox"),f=document.querySelector(".phead-row5 .phead-filters");return !!q&&!!f&&Math.abs(q.getBoundingClientRect().top-f.getBoundingClientRect().top)<=2;})()};' +
    '})()');
  check(!!phead && phead.height <= 200, '项目详情头部 ≤ 200px', phead && Math.round(phead.height));
  check(!!phead && phead.g12 >= 7.5, '详情名称 → 元信息行距 ≥ 8px', phead && Math.round(phead.g12 * 10) / 10);
  check(!!phead && phead.g23 >= 11.5, '元信息 → 路径行距 ≥ 12px', phead && Math.round(phead.g23 * 10) / 10);
  check(!!phead && phead.g34 >= 15.5, '路径 → 统计行距 ≥ 16px', phead && Math.round(phead.g34 * 10) / 10);
  check(!!phead && phead.nameWeight === '600', '详情项目名 20px / 600', phead && phead.nameWeight);
  check(!!phead && phead.pathMono && phead.pathSize === '12px', '详情路径等宽 12px 可复制', phead && phead.pathSize);
  check(!!phead && phead.metaSize === '12px', '详情元信息 12px 弱化', phead && phead.metaSize);
  check(!!phead && phead.searchFilterSameRow, '搜索与类型筛选同一行');
  check(await js('!!document.querySelector(".phead-row4 .segseg") && document.querySelector(".phead-row4 .segseg").getBoundingClientRect().right > document.querySelector(".phead-stats").getBoundingClientRect().right'), '分段控件位于统计行右端');
  const engRowH = await js('(function(){var e=document.querySelector(".page-detail .erow");return e?e.getBoundingClientRect().height:0;})()');
  check(engRowH >= 56, '详情工程行高 ≥ 56px', Math.round(engRowH));
  await shot('02-detail.png');

  await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: firstProj.path, detailView: 'out' }) + ')');
  await waitJs('!!document.querySelector(".page-detail .orow")', 10000);
  const outRowH = await js('(function(){var e=document.querySelector(".page-detail .orow");return e?e.getBoundingClientRect().height:0;})()');
  check(outRowH >= 56, '详情产出行高 ≥ 56px', Math.round(outRowH));
  check(await js('(function(){var q=document.querySelector(".phead-row5 .searchbox"),t=document.querySelector(".phead-row5 .outtabs");return !!q&&!!t&&Math.abs(q.getBoundingClientRect().top-t.getBoundingClientRect().top)<=2;})()'), '搜索与产出分类按钮同一行');

  /* ---------------- 三、全部项目：默认平铺 + 按月份 ---------------- */
  await js('window.__pst.apply({ page: "all", wallMode: "list", wallGroup: "none" })');
  await waitJs('!!document.querySelector(".page-wall .wrow")', 10000);
  check((await js('window.__pst.wallGroupMode()')) === 'none', '全部项目默认不分组');
  check((await js('window.__pst.wallGroupCount()')) === 0, '默认视图没有「今天 / 昨天 / 本周 / 更早」分组');
  check(!(await js('/今天|昨天|本周/.test(document.querySelector(".page-wall").textContent)')), '默认平铺不出现按天 / 周分组的文案');
  const wallHeadH = await rect('.page-wall .thead-wall');
  check(!!wallHeadH && Math.round(wallHeadH.height) === 40, '全部项目表头 40px', wallHeadH && Math.round(wallHeadH.height));
  const wallRowH = await js('(function(){var e=document.querySelector(".page-wall .wrow");return e?e.getBoundingClientRect().height:0;})()');
  check(wallRowH >= 56, '全部项目行高 ≥ 56px', Math.round(wallRowH));
  await shot('03-all-flat.png');

  await click('.ph-groupseg [data-key="month"]');
  await sleep(600);
  const monthTitles = await js('window.__pst.wallGroupTitles()');
  const monthOk = monthTitles.length > 0 && monthTitles.every(t => /年 \d+ 月/.test(t) || t === '更早');
  check(monthOk, '按月份分组标题为「YYYY 年 M 月 / 更早」', monthTitles.join(','));
  check((await js('document.querySelectorAll(".page-wall .gh-n").length')) === monthTitles.length, '按月份每组显示数量胶囊');
  const monthStyle = await js('(function(){var g=document.querySelector(".page-wall .wall-group"),t=g&&g.querySelector(".gh-t"),n=g&&g.querySelector(".gh-n");if(!g||!t||!n)return null;return {title:getComputedStyle(t).color,pill:getComputedStyle(n).backgroundColor,groupBg:getComputedStyle(g).backgroundColor};})()');
  check(!!monthStyle && monthStyle.title === JADE && monthStyle.pill === JADE_WASH, '分组标题深青 + 数量胶囊', monthStyle && (monthStyle.title + ' / ' + monthStyle.pill));
  check(!!monthStyle && (monthStyle.groupBg === 'rgba(0, 0, 0, 0)' || monthStyle.groupBg === 'transparent'), '分组不给整组染背景', monthStyle && monthStyle.groupBg);
  const cfgPath = process.env.PST_USER_DATA ? path.join(process.env.PST_USER_DATA, 'config.json') : '';
  let cfgJson = null;
  try { cfgJson = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) {}
  check(!!cfgJson && cfgJson.wallGroupMode === 'month', '按月份分组写入用户配置', cfgJson && cfgJson.wallGroupMode);
  await shot('04-all-month.png');

  await js('window.__pst.reloadState()');
  await sleep(700);
  check((await js('window.__pst.wallGroupMode()')) === 'month', '重新加载后保持上次分组方式');

  /* ---------------- 四、设置页保持现状 ---------------- */
  await click('[data-page="settings"]');
  await waitJs('!!document.querySelector(".page-settings")', 10000);
  check((await js('document.querySelectorAll(".setnav-i").length')) === 5, '设置页仍为 5 个分项');
  check(await js('!!document.querySelector(".page-settings .card") && !!document.querySelector(\'[data-set-panel="root"]\')'), '设置页结构未改动');
  await shot('05-settings.png');

  /* ---------------- 五、全站字重审计 ---------------- */
  const heavy = await js('(function(){var bad=[];document.querySelectorAll("#main *").forEach(function(e){' +
    'var s=getComputedStyle(e);var w=parseInt(s.fontWeight,10)||400;if(w>=700){' +
    'bad.push((e.tagName||"")+"."+(typeof e.className==="string"?e.className:"")+":"+w);}});return bad.slice(0,12);})()');
  check(heavy.length === 0, '全站没有 700 及以上字重', heavy.join(' | '));
  const boldWeights = await js('(function(){var out={};document.querySelectorAll("#main b,#main strong").forEach(function(e){var w=getComputedStyle(e).fontWeight;out[w]=(out[w]||0)+1;});return out;})()');
  check(!boldWeights['700'] && !boldWeights['bold'], '<b> / <strong> 不再使用浏览器默认 700', JSON.stringify(boldWeights));
  const btnWeight = await css('.page-settings .btn', 'fontWeight');
  check(btnWeight === '500', '按钮文字统一 500', btnWeight);

  const failed = checks.filter(c => !c.pass);
  console.log('[rc8-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, 'rc8-shots-report.json'), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
