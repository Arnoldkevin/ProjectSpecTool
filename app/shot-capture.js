'use strict';

/* shot-capture.js — RC5 交付截图（只使用纯示例数据，正常模式运行）。
 *
 * 由 run-rc5-shots.js 启动两次真实 Electron：
 *   mode=onboarding —— 老用户升级（已有 projectsRoot + firstRunCompleted，但没有
 *                      onboardingCompleted）应看到引导，根目录预填当前值。
 *   mode=shots      —— 正常主界面：最近改动四个时间组、全部项目卡片/列表、
 *                      项目详情工程筛选、产出分类筛选、检查器标记/拖宽、设置分项、插件页。
 *
 * 截图目录与报告写入 PST_CAPTURE_DIR（screenshots/v3.0-rc5）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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

  if (mode === 'onboarding') {
    const shown = await waitJs('!!document.querySelector(\'[data-ob-step]\')', 8000);
    check(shown, '老用户带 projectsRoot 升级后显示新手引导');
    check((await js('window.__pst.onboardingCompleted()')) === false, '升级前 onboardingCompleted=false');
    check((await js('window.__pst.stateRoot()')).toLowerCase() === String(state.root || '').toLowerCase(),
      '引导保留已有项目根目录', await js('window.__pst.stateRoot()'));
    await shot('onboarding-olduser-1-welcome.png');

    await click('[data-act="ob-next"]');
    const step2 = await waitJs('!!document.querySelector(".ob-root-path")', 6000);
    const prefill = await textOf('.ob-root-path');
    check(step2 && prefill && prefill.toLowerCase().indexOf(String(state.root || '').toLowerCase()) >= 0,
      '引导第 2 步预填当前项目根目录', prefill);
    await shot('onboarding-olduser-2-root.png');

    await click('[data-act="ob-next"]');
    await waitJs('!!document.querySelector(\'[data-ob-step="3"]\')', 6000);
    const step3Text = await bodyText();
    check(step3Text.indexOf('加载示例项目看看') >= 0 && step3Text.indexOf('我有自己的项目文件夹') >= 0,
      '引导第 3 步提供示例与自有目录两种选择');
    await shot('onboarding-olduser-3-choice.png');

    await click('[data-act="ob-skip"]');
    const left = await waitJs('!document.querySelector(\'[data-ob-step]\') && !!document.querySelector(".page-recent")', 10000);
    check(left, '跳过引导后进入最近改动');
    check((await js('window.__pst.onboardingCompleted()')) === true, '跳过引导写入 onboardingCompleted');
    await shot('onboarding-olduser-4-after-skip.png');
  } else {
    // ---------- 正常主界面：纯示例数据 ----------
    const projects = await js('window.__pst.stateProjects()');
    check(Array.isArray(projects) && projects.length === 8, '示例项目共 8 个', projects && projects.length);
    const names = (projects || []).map(p => p.name || p.folder || '');
    check(!names.some(n => /内部_|测试合成|测试剪辑|测试草稿/.test(n)), '示例项目名不含测试造数据', names.join(' | '));
    const recentGroups = await js('window.__pst.recentGroupTitles()');
    check(recentGroups.length === 4 && ['今天', '昨天', '本周', '更早'].every(t => recentGroups.indexOf(t) >= 0),
      '最近改动含四个时间分组', recentGroups.join(','));

    // 每个时间组各截一张，四组均可见
    const groupFiles = [
      ['今天', 'recent-1-today.png'],
      ['昨天', 'recent-2-yesterday.png'],
      ['本周', 'recent-3-week.png'],
      ['更早', 'recent-4-older.png']
    ];
    for (const [title, file] of groupFiles) {
      await js('window.__pst.apply({ page: "recent" })');
      await sleep(200);
      await js('(function(){var gs=document.querySelectorAll(".page-recent .grp");var sc=document.querySelector(".page-recent .scrollarea");for(var i=0;i<gs.length;i++){var t=gs[i].querySelector(".gh-t");if(t&&t.textContent.trim()===' + JSON.stringify(title) + '){if(sc){sc.scrollTop += gs[i].getBoundingClientRect().top - sc.getBoundingClientRect().top - 6;}return true;}}return false;})()');
      await sleep(250);
      await shot(file);
    }

    // 全部项目卡片 / 列表
    await js('window.__pst.apply({ page: "all", wallMode: "cards" })');
    await sleep(400);
    check((await js('window.__pst.wallGroupTitles()')).length === 4, '全部项目卡片按四个时间组展示');
    check((await js('window.__pst.activeBadges()')) >= 1, '卡片显示当前激活角标');
    await shot('all-projects-cards.png');
    await js('window.__pst.apply({ page: "all", wallMode: "list" })');
    await sleep(400);
    check((await js('window.__pst.wallGroupTitles()')).length === 4, '全部项目列表按四个时间组展示');
    await shot('all-projects-list.png');

    // 项目详情：工程筛选 + 产出分类点选
    const target = (projects || []).filter(p => /春季战役/.test(p.name || ''))[0] || (projects || [])[0];
    check(!!target, '找到用于详情截图的示例项目', target && target.name);
    if (target) {
      await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: target.path, detailView: 'proj', detailKind: 'all' }) + ')');
      await waitJs('!!document.querySelector(\'[data-ekind="AE"]\')', 8000);
      const chip = await js('(function(){var b=document.querySelector(\'[data-ekind="AE"]\');if(!b)return null;return {text:b.textContent.trim(),n:b.querySelector(".dchip-n")?b.querySelector(".dchip-n").textContent:""};})()');
      check(!!chip, '工程类型筛选按钮带数量', chip && chip.text);
      await click('[data-ekind="AE"]');
      await sleep(300);
      const kinds = await js('Array.prototype.map.call(document.querySelectorAll(".page-detail .erow-detail"),function(r){return r.getAttribute("data-kind");})');
      check(kinds.length > 0 && kinds.every(k => k === 'AE'), 'AE 筛选后只显示 AE 工程', kinds.length + ' 行');
      await shot('detail-eng-filter.png');

      await js('window.__pst.apply(' + JSON.stringify({ page: 'detail', detailPath: target.path, detailView: 'out', detailOutCat: 'all' }) + ')');
      await waitJs('!!document.querySelector(\'[data-ocat="DRAFT"]\')', 8000);
      check((await js('window.__pst.outputCatCount()')) === 5, '产出区含全部 + 4 个分类标签');
      await click('[data-ocat="DRAFT"]');
      await sleep(350);
      const cats = await js('window.__pst.outputRowCats()');
      check(cats.length > 0 && cats.every(c => c === 'DRAFT'), '点击 DRAFT 后只显示草稿产出', cats.length + ' 行');
      await shot('detail-outputs-draft.png');
    }

    // 检查器：选中 / 未选中 / 拖宽
    const marked = await js('window.__pst.markedRecentKey()');
    const unmarked = await js('(function(){var list=(window.__pst.stateRecent?window.__pst.stateRecent():[]);for(var i=0;i<list.length;i++){var items=list[i].items||[];for(var j=0;j<items.length;j++){if(!items[j].mark)return items[j].key;}}return null;})()');
    if (marked) {
      await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: marked }) + ')');
      await waitJs('!!document.querySelector(\'#inspector .mark.is-pick.is-on\')', 8000);
      await shot('inspector-mark-selected.png');
    } else {
      check(false, '示例数据中存在带标记的工程');
    }
    if (unmarked) {
      await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: unmarked }) + ')');
      await sleep(350);
      check(await js('!document.querySelector(\'#inspector .mark.is-pick.is-on\')'), '未选中标记状态可见');
      await shot('inspector-mark-unselected.png');
    } else {
      const anyKey = await js('(function(){var l=window.__pst.stateRecent?window.__pst.stateRecent():[];return l[0]&&l[0].items[0]?l[0].items[0].key:null;})()');
      if (anyKey) {
        await js('window.__pst.apply(' + JSON.stringify({ page: 'recent', select: anyKey }) + ')');
        await sleep(300);
        await shot('inspector-mark-unselected.png');
      }
    }
    const beforeW = await js('document.getElementById("inspector").getBoundingClientRect().width');
    await js('(function(){var s=document.getElementById("insp-split");var r=s.getBoundingClientRect();var x=r.left+3;function ev(t,cx){s.dispatchEvent(new PointerEvent(t,{bubbles:true,clientX:cx,pointerId:1}));}ev("pointerdown",x);ev("pointermove",x-110);ev("pointerup",x-110);return true;})()');
    await sleep(600);
    const afterW = await js('document.getElementById("inspector").getBoundingClientRect().width');
    check(afterW > beforeW + 60, '检查器可拖宽', Math.round(beforeW) + ' -> ' + Math.round(afterW));
    await shot('inspector-resized.png');
    await js('(function(){var s=document.getElementById("insp-split");s.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));return true;})()');
    await sleep(400);

    // 设置五个分项 + 插件页（正常检测，无测试重定向横幅）
    const sections = [
      ['root', 'settings-1-root.png'],
      ['defaults', 'settings-2-defaults.png'],
      ['plugins', 'settings-3-plugins.png'],
      ['rules', 'settings-4-rules.png'],
      ['about', 'settings-5-about.png']
    ];
    for (const [key, file] of sections) {
      await js('window.__pst.apply(' + JSON.stringify({ page: 'settings', settingsSection: key }) + ')');
      await sleep(key === 'plugins' ? 900 : 350);
      await shot(file);
    }
    const pluginsText = await bodyText();
    check(pluginsText.indexOf('测试重定向') < 0 && pluginsText.indexOf('PST_PLUGIN') < 0,
      '插件页不含测试重定向横幅/路径');
    const allText = await bodyText();
    check(allText.indexOf('测试重定向') < 0, '设置页不含测试重定向字样');
    check(allText.indexOf('\\Temp\\') < 0 && allText.indexOf('/Temp/') < 0, '界面不出现 Temp 临时路径');

    // 正常插件页单独留一张
    await shot('plugins-page.png');
  }

  const failed = checks.filter(c => !c.pass);
  const report = {
    pass: failed.length === 0,
    mode,
    root: state.root,
    checks,
    screenshots: fs.readdirSync(dir).filter(n => n.endsWith('.png')).sort(),
    finishedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(dir, mode === 'onboarding' ? 'rc5-onboarding-report.json' : 'rc5-shots-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log('[shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
}

module.exports = { runShotCapture };
