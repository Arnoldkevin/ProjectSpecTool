'use strict';

/* shot-capture-rc6.js — RC6 交付截图与结构验收（纯示例数据、正常模式）。
 *
 * 由 run-rc6-shots.js 启动一次真实 Electron：
 *   1) 以 RC1–RC5 老用户配置启动（已有 projectsRoot + firstRunCompleted，但没有
 *      onboardingCompleted）→ 应看到全窗口遮罩 + 居中卡片的引导；四步各截一张。
 *   2) 完成引导后进入主界面：验证「一行一条」列表、项目名在右侧、V14 分组标题，
 *      截取最近改动、项目详情-工程、项目详情-产出、全部项目、检查器。
 *
 * 报告与截图写入 PST_CAPTURE_DIR（screenshots/v3.0-rc6）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc6-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async name => {
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const bodyText = () => js('document.body.innerText');

  fs.mkdirSync(dir, { recursive: true });
  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.6', '运行版本为 3.0.0-rc.6', await js('window.__pst.stateVersion()'));

  // ---------- 一、引导：遮罩 + 居中卡片，一次一步 ----------
  const shown = await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 12000);
  check(shown, '老用户升级后显示引导');
  check((await js('window.__pst.onboardingCompleted()')) === false, '升级前 onboardingCompleted=false');
  const overlay = await js('(function(){var o=document.querySelector(".ob-overlay:not([hidden])");var c=document.querySelector(".ob-card[data-ob-step]");if(!o||!c)return null;var os=getComputedStyle(o),cs=c.getBoundingClientRect(),w=window.innerWidth,h=window.innerHeight;return {blur:os.backdropFilter||os.webkitBackdropFilter,bg:os.backgroundColor,centered:Math.abs((cs.left+cs.right)/2-w/2)<3&&Math.abs((cs.top+cs.bottom)/2-h/2)<6,left:cs.left,top:cs.top,width:cs.width,height:cs.height};})()');
  check(!!overlay && /blur\(/.test(overlay.blur || ''), '引导遮罩带轻微模糊', overlay && overlay.blur);
  check(!!overlay && overlay.centered, '引导卡片居中', overlay && (Math.round(overlay.width) + 'x' + Math.round(overlay.height) + ' @ ' + Math.round(overlay.left) + ',' + Math.round(overlay.top)));
  check(await js('document.querySelectorAll(".ob-dot").length === 4'), '底部显示 4 个步骤点');
  check(await js('!!document.querySelector("[data-act=\'ob-back\']") === false && !!document.querySelector(".ob-close")'), '第 1 步无上一步、右上角有关闭');
  check(await js('!!document.getElementById("main").inert'), '引导期间主界面 inert 不可操作');
  check(await js('getComputedStyle(document.querySelector(".tb-nav")).display === "none"'), '引导期间隐藏软件顶部导航');
  check(await js('!document.querySelector(".ob-side, .ob-steps")'), '引导不渲染左侧四步菜单');
  await shot('01-onboarding-1-welcome.png');

  await click('[data-act="ob-next"]');
  check(await waitJs('!!document.querySelector(\'[data-ob-step="2"]\')', 6000), '进入引导第 2 步');
  check(await js('!!document.querySelector(\'[data-act="ob-back"]\')'), '第 2 步显示上一步');
  const prefill = await textOf('.ob-root-path');
  check(!!prefill && prefill.toLowerCase().indexOf(String(state.root || '').toLowerCase()) >= 0, '第 2 步保留并预填项目根目录', prefill);
  await shot('02-onboarding-2-root.png');

  await click('[data-act="ob-next"]');
  check(await waitJs('!!document.querySelector(\'[data-ob-step="3"]\')', 6000), '进入引导第 3 步');
  const s3 = await textOf('.ob-body');
  check(/示例项目/.test(s3) && /自己的项目/.test(s3), '第 3 步保留示例项目 / 自有目录两种选择');
  await shot('03-onboarding-3-choice.png');

  await click('[data-act="ob-next"]');
  check(await waitJs('!!document.querySelector(\'[data-ob-step="4"]\')', 6000), '进入引导第 4 步');
  const dotsCur = await js('document.querySelectorAll(".ob-dot").length && document.querySelectorAll(".ob-dot.is-cur").length');
  check(dotsCur === 1, '步骤点只有当前步高亮');
  await shot('04-onboarding-4-done.png');

  await click('[data-act="ob-finish"]');
  check(await waitJs('document.querySelector(".ob-overlay").hidden && !!document.querySelector(".page-recent .erow")', 10000), '完成引导后进入最近改动');
  check((await js('window.__pst.onboardingCompleted()')) === true, '完成引导写入 onboardingCompleted');
  check(await js('!document.getElementById("main").inert'), '引导结束后主界面恢复操作');

  // ---------- 二、最近改动：行样式 + 项目名在右 + 分组标题 ----------
  const groups = await js('window.__pst.recentGroupTitles()');
  check(groups.length === 4 && ['今天', '昨天', '本周', '更早'].every(t => groups.indexOf(t) >= 0),
    '最近改动含四个时间分组', groups.join(','));

  const rowAudit = await js('(function(){' +
    'var rows=[].slice.call(document.querySelectorAll(".page-recent .erow"));' +
    'if(!rows.length)return null;' +
    'var r=rows[0],cs=getComputedStyle(r);' +
    'var name=r.querySelector(".row-name"),note=r.querySelector(".row-note");' +
    'var main=r.querySelector(".erow-main"),side=r.querySelector(".erow-side"),chip=side?side.querySelector(".pchip"):null;' +
    'return {count:rows.length,radius:cs.borderRadius,borderTop:cs.borderTopWidth,borderBottom:cs.borderBottomWidth,' +
    'paddingTop:cs.paddingTop,paddingBottom:cs.paddingBottom,marginBottom:cs.marginBottom,boxShadow:cs.boxShadow,' +
    'nameSize:getComputedStyle(name).fontSize,nameWeight:getComputedStyle(name).fontWeight,' +
    'noteSize:getComputedStyle(note).fontSize,noteColor:getComputedStyle(note).color,' +
    'chipOnRight:!!chip,chipUnderTitle:!!(main&&main.querySelector(".pchip")),chipText:chip?chip.textContent.trim():""};' +
  '})()');
  check(!!rowAudit && rowAudit.count > 0, '最近改动渲染工程行', rowAudit && rowAudit.count);
  check(!!rowAudit && rowAudit.radius === '0px', '行不是圆角卡片', rowAudit && rowAudit.radius);
  check(!!rowAudit && rowAudit.borderTop === '0px' && rowAudit.borderBottom === '1px',
    '行与行之间只用 1px 分隔线', rowAudit && (rowAudit.borderTop + ' / ' + rowAudit.borderBottom));
  check(!!rowAudit && rowAudit.marginBottom === '0px' && /none/.test(rowAudit.boxShadow || 'none'),
    '行无卡片间距与阴影', rowAudit && (rowAudit.marginBottom + ' / ' + rowAudit.boxShadow));
  check(!!rowAudit && rowAudit.paddingTop === '14px' && rowAudit.paddingBottom === '14px',
    '每行上下 padding 14px', rowAudit && (rowAudit.paddingTop + ' / ' + rowAudit.paddingBottom));
  check(!!rowAudit && rowAudit.nameSize === '16px' && Number(rowAudit.nameWeight) >= 600,
    '工程名字号 16px、字重 600', rowAudit && (rowAudit.nameSize + ' / ' + rowAudit.nameWeight));
  check(!!rowAudit && rowAudit.noteSize === '12px', '备注为小号灰字', rowAudit && (rowAudit.noteSize + ' / ' + rowAudit.noteColor));
  check(!!rowAudit && rowAudit.chipOnRight === true && rowAudit.chipUnderTitle === false,
    '项目名在行右侧，不在工程名下面', rowAudit && rowAudit.chipText);

  const ghAudit = await js('(function(){var gh=document.querySelector(".page-recent .gh");if(!gh)return null;var cs=getComputedStyle(gh);var t=gh.querySelector(".gh-t");return {position:cs.position,radius:cs.borderRadius,shadow:cs.boxShadow,bg:cs.backgroundColor,titleSize:getComputedStyle(t).fontSize,titleWeight:getComputedStyle(t).fontWeight,hasLine:!!gh.querySelector(".gh-line"),countText:gh.querySelector(".gh-n")?gh.querySelector(".gh-n").textContent.trim():""};})()');
  check(!!ghAudit && ghAudit.position === 'sticky', '分组标题滚动吸顶', ghAudit && ghAudit.position);
  check(!!ghAudit && ghAudit.titleSize === '20px' && Number(ghAudit.titleWeight) >= 700,
    '分组标题为大号粗体', ghAudit && (ghAudit.titleSize + ' / ' + ghAudit.titleWeight));
  check(!!ghAudit && ghAudit.radius === '0px' && /none/.test(ghAudit.shadow || 'none'),
    '分组标题不是卡片/背景块', ghAudit && (ghAudit.radius + ' / ' + ghAudit.shadow));
  check(!!ghAudit && ghAudit.hasLine === true && /\d+\s*条/.test(ghAudit.countText || ''),
    '分组标题下方有细分隔线并显示数量', ghAudit && ghAudit.countText);

  await js('window.__pst.apply({ page: "recent" })');
  await sleep(2600);
  await js('(function(){var sc=document.querySelector(".page-recent .scrollarea");if(sc)sc.scrollTop=0;return true;})()');
  await sleep(300);
  await shot('05-recent-rows.png');
  // 滚动到第一组末尾 / 第二组开头，同时看到两个分组标题
  await js('(function(){' +
    'var gs=document.querySelectorAll(".page-recent .grp");var sc=document.querySelector(".page-recent .scrollarea");' +
    'if(!gs[1]||!sc)return false;' +
    'sc.scrollTop += gs[1].getBoundingClientRect().top - sc.getBoundingClientRect().top - 300;' +
    'var gh=gs[0].querySelector(".gh");var hb=gh?gh.getBoundingClientRect().bottom:0;' +
    'var rows=gs[0].querySelectorAll(".erow");' +
    'for(var i=0;i<rows.length;i++){var rt=rows[i].getBoundingClientRect();if(rt.bottom>hb){sc.scrollTop -= (hb-rt.top);break;}}' +
    'return true;})()');
  await sleep(350);
  const visibleGh = await js('(function(){var sc=document.querySelector(".page-recent .scrollarea").getBoundingClientRect();var n=0;document.querySelectorAll(".page-recent .gh").forEach(function(g){var r=g.getBoundingClientRect();if(r.bottom>sc.top&&r.top<sc.bottom)n++;});return n;})()');
  check(visibleGh >= 2, '最近改动截图可见至少两个分组标题', visibleGh + ' 个');
  await shot('06-recent-two-groups.png');

  // ---------- 三、全部项目：卡片保留，分组标题统一 ----------
  await js('window.__pst.apply({ page: "all", wallMode: "cards" })');
  await waitJs('!!document.querySelector(".page-wall .wcard")', 8000);
  check((await js('document.querySelectorAll(".page-wall .wcard").length')) === 8, '全部项目保留 8 张项目卡片');
  check((await js('window.__pst.wallGroupTitles()')).length === 4, '全部项目使用同一套时间分组标题');
  check((await js('window.__pst.activeBadges()')) >= 1, '全部项目保留当前激活强标识');
  await shot('09-all-projects.png');

  // ---------- 四、项目详情：工程 / 产出统一行样式与分组标题 ----------
  const projects = await js('window.__pst.stateProjects()');
  const target = (projects || []).filter(p => /春季战役/.test(p.name || ''))[0] || (projects || [])[0];
  check(!!target, '找到用于详情截图的示例项目', target && target.name);
  if (target) {
    await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: target.path, detailView: 'proj', detailKind: 'all', detailSelected: null }) + ')');
    await waitJs('!!document.querySelector(".page-detail .erow-detail")', 10000);
    const dRow = await js('(function(){var r=document.querySelector(".page-detail .erow-detail");if(!r)return null;var cs=getComputedStyle(r);var side=r.querySelector(".erow-side"),main=r.querySelector(".erow-main");return {radius:cs.borderRadius,borderBottom:cs.borderBottomWidth,paddingTop:cs.paddingTop,nameSize:getComputedStyle(r.querySelector(".row-name")).fontSize,chipOnRight:!!(side&&side.querySelector(".pchip")),chipUnderTitle:!!(main&&main.querySelector(".pchip"))};})()');
    check(!!dRow && dRow.radius === '0px' && dRow.borderBottom === '1px' && dRow.paddingTop === '14px',
      '项目详情-工程使用行样式', dRow && (dRow.radius + ' / ' + dRow.paddingTop));
    check(!!dRow && dRow.nameSize === '16px' && dRow.chipOnRight && !dRow.chipUnderTitle,
      '项目详情-工程项目名在右侧', dRow && dRow.nameSize);
    check((await js('document.querySelectorAll(".page-detail .dgroup .gh").length')) >= 1, '项目详情-工程使用统一分组标题');
    await shot('07-detail-eng.png');

    await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: target.path, detailView: 'out', detailOutCat: 'all' }) + ')');
    await waitJs('!!document.querySelector(".page-detail .orow")', 10000);
    const oRow = await js('(function(){var r=document.querySelector(".page-detail .orow");if(!r)return null;var cs=getComputedStyle(r);return {radius:cs.borderRadius,borderBottom:cs.borderBottomWidth,paddingTop:cs.paddingTop};})()');
    check(!!oRow && oRow.radius === '0px' && oRow.borderBottom === '1px', '项目详情-产出使用行样式', oRow && (oRow.radius + ' / ' + oRow.paddingTop));
    check((await js('document.querySelectorAll(".page-detail .dgroup .gh").length')) >= 1, '项目详情-产出使用统一分组标题');
    await shot('08-detail-outputs.png');
  }

  // ---------- 五、检查器 ----------
  const marked = await js('window.__pst.markedRecentKey()');
  check(!!marked, '示例数据中存在带标记的工程');
  if (marked) {
    await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: marked }) + ')');
    await waitJs('!!document.querySelector("#inspector .mark.is-pick.is-on")', 8000);
    check(await js('!!document.getElementById("insp-split")'), '检查器保留拖拽分隔条');
    await shot('10-inspector.png');
  }

  // ---------- 六、界面无测试痕迹 ----------
  const allText = await bodyText();
  check(allText.indexOf('测试重定向') < 0 && allText.indexOf('PST_PLUGIN') < 0, '界面不出现测试重定向横幅');
  check(allText.indexOf('\\Temp\\') < 0 && allText.indexOf('/Temp/') < 0, '界面不出现 Temp 临时路径');
  check(allText.indexOf('内部_') < 0 && allText.indexOf('测试合成') < 0, '示例数据不出现测试造数据文件');

  const failed = checks.filter(c => !c.pass);
  const report = {
    pass: failed.length === 0,
    mode,
    root: state.root,
    checks,
    screenshots: fs.readdirSync(dir).filter(n => n.endsWith('.png')).sort(),
    finishedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(dir, 'rc6-shots-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log('[rc6-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
}

module.exports = { runShotCapture };
