'use strict';

/* shot-capture-rc15.js — RC15 交付验收（v4 版式整套重建）
 *
 * 由 run-rc15-shots.js 启动真实 Electron，按参考 design/prototype/shots 的 16 个页面
 * 逐一截图到 screenshots/v3.0-rc.15/01..16，并做量化校验：
 *   外壳：侧栏 240 / 标题栏 44 / 检查器 380（拖动 320–560，双击复位 380）
 *   搜索 320 / 表头 32（参考 CSS）/ 行高 52–54 / 设置内菜单 196（参考 CSS）
 *   关键颜色 / 圆角 / 字号
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc15-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const apply = async spec => {
    await js('window.__pst.apply(' + JSON.stringify(spec) + ')');
    await sleep(260);
  };
  const rect = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;'
    + 'var r=e.getBoundingClientRect();var cs=getComputedStyle(e);'
    + 'return {w:Math.round(r.width),h:Math.round(r.height),x:Math.round(r.left),y:Math.round(r.top),'
    + 'bg:cs.backgroundColor,color:cs.color,radius:cs.borderTopLeftRadius,fs:cs.fontSize,fw:cs.fontWeight};})()');

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1440, 900); } catch (e) {}
  await sleep(450);

  try {
    const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 25000);
    check(ready, '界面状态加载完成');
    const version = await js('window.__pst.stateVersion()');
    check(version === '3.0.0-rc.15', '运行版本为 3.0.0-rc.15', version);
    const stats = await js('window.__pst.stateStats()');
    check(stats && stats.totalProjects > 0, '扫描到真实项目', stats && stats.totalProjects);

    /* ---------------- 外壳量化 ---------------- */
    const side = await rect('.sidebar');
    check(side && side.w === 240, '侧栏宽度 240px', side && side.w);
    const tb = await rect('.titlebar');
    check(tb && tb.h >= 43 && tb.h <= 45, '标题栏高度 44px', tb && tb.h);
    check(await js('window.__pst.sidebarNavCount()') === 4, '侧栏有 4 个导航项', await js('window.__pst.sidebarNavCount()'));
    check(await js('window.__pst.titlebarHasNav()') === false, '标题栏不再有导航');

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
    check(rrow && rrow.h >= 52 && rrow.h <= 54, '最近改动行高 52–54px', rrow && rrow.h);
    const inspr = await rect('.insp');
    check(inspr && inspr.w === 380, '检查器默认 380px', inspr && inspr.w);
    const sel = await js('(function(){var e=document.querySelector(".rrow[aria-selected=\\"true\\"]");return e?getComputedStyle(e).backgroundColor:"";})()');
    check(/rgba?\(228,\s*240,\s*237/.test(sel), '选中行玉青浅底', sel);
    check(await js('window.__pst.recentGroupCount()') > 0, '最近改动按时间分组');
    const groupTitles = await js('window.__pst.recentGroupTitles()');
    check(groupTitles.every(t => ['今天', '昨天', '本周', '更早'].indexOf(t) >= 0), '分组标题为今天/昨天/本周/更早', groupTitles.join('/'));
    await shot('01-最近改动.png');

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
    await apply({ page: 'all', wallMode: 'list' });
    await waitJs('!!document.querySelector(".page[data-page=\\"all\\"] .wrow")', 10000);
    const wrow = await rect('.wrow');
    check(wrow && wrow.h >= 52 && wrow.h <= 54, '全部项目行高 52px', wrow && wrow.h);
    check(await js('window.__pst.wallGroupCount()') > 0, '全部项目按时间分组');
    await shot('02-全部项目-列表.png');
    await apply({ page: 'all', wallMode: 'cards' });
    await waitJs('!!document.querySelector(".wcard")', 8000);
    await shot('03-全部项目-卡片.png');

    /* ---------------- 04/05/06 项目详情 ---------------- */
    const projects = await js('window.__pst.stateProjects()');
    const proj = projects[0];
    await apply({ page: 'detail', detailPath: proj.path });
    await waitJs('!!document.querySelector(".phead")', 12000);
    const secbar = await rect('.secbar');
    check(!!secbar, '详情页有 工程/产出/结构 分段');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng' });
    const firstEng = await js('(function(){var e=document.querySelector(".erow");return e?e.dataset.key:"";})()');
    await apply({ page: 'detail', detailPath: proj.path, detailView: 'eng', detailSelected: firstEng });
    const erow = await rect('.erow');
    check(erow && erow.h >= 52 && erow.h <= 54, '详情工程行高 54px', erow && erow.h);
    const inspD = await rect('.insp');
    check(inspD && inspD.w === 380, '详情页检查器 380px', inspD && inspD.w);
    const headStats = await js('document.querySelectorAll(".phead-stats .pstat").length');
    check(headStats === 3, '详情页头 3 个统计数字', headStats);
    await shot('04-项目详情-工程.png');

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'out' });
    await waitJs('!!document.querySelector(".ocat-tab")', 8000);
    check(await js('window.__pst.outputCatCount()') === 5, '产出分类 5 个标签', await js('window.__pst.outputCatCount()'));
    const orowInfo = await js('(function(){var e=document.querySelector(".orow");if(!e)return null;'
      + 'var cs=getComputedStyle(e);var r=e.getBoundingClientRect();'
      + 'return {h:Math.round(r.height),cssH:cs.height,bg:cs.backgroundColor,parent:e.parentElement.className,'
      + 'mb:cs.marginBottom,mt:cs.marginTop,pad:cs.paddingTop};})()');
    check(!!orowInfo && orowInfo.h === 50, '产出行高 50px', JSON.stringify(orowInfo));
    await shot('05-项目详情-产出.png');

    await apply({ page: 'detail', detailPath: proj.path, detailView: 'struct' });
    await waitJs('!!document.querySelector(".srow")', 8000);
    const srow = await rect('.srow');
    check(srow && srow.h >= 42 && srow.h <= 46, '结构行高 44px', srow && srow.h);
    await shot('06-项目详情-结构.png');

    /* ---------------- 07..11 设置 ---------------- */
    await apply({ page: 'settings', settingsSection: 'root' });
    const setnav = await rect('.setnav');
    check(setnav && setnav.w === 196, '设置内菜单 196px（参考 CSS）', setnav && setnav.w);
    check(await js('window.__pst.settingsMenuCount()') === 5, '设置 5 个分节', await js('window.__pst.settingsMenuCount()'));
    await shot('07-设置-项目根目录.png');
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
    await shot('13-引导-欢迎.png');
    await apply({ onboardingStep: 2 });
    await shot('14-引导-根目录.png');
    await apply({ onboardingStep: 3 });
    await shot('15-引导-开始.png');
    await apply({ onboardingStep: 4 });
    await shot('16-引导-完成.png');
    await apply({ onboarding: false });

    /* ---------------- 表头 / 字号 ---------------- */
    await apply({ page: 'recent' });
    const thead = await rect('.page[data-page="recent"] .thead');
    check(thead && thead.h === 32, '表头高 32px（参考 CSS）', thead && thead.h);
    check(thead && thead.fs === '11px', '表头字号 11px', thead && thead.fs);
    const phTitle = await rect('.ph-title');
    check(phTitle && phTitle.fs === '19px' && phTitle.fw === '600', '页面标题 19px / 600', phTitle && (phTitle.fs + '/' + phTitle.fw));
    const navi = await rect('.navi[aria-current="true"]');
    check(navi && navi.h === 34, '侧栏导航项高 34px', navi && navi.h);

    const files = fs.readdirSync(dir).filter(n => /^\d{2}-.*\.png$/.test(n)).sort();
    check(files.length === 16, '输出 16 张截图', files.length);
  } catch (e) {
    check(false, 'RC15 截图执行异常', e && e.message || e);
  }

  const failed = checks.filter(c => !c.pass);
  console.log('[rc15-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, 'rc15-checks.json'), JSON.stringify({
      pass: failed.length === 0,
      checks,
      notes: [
        '参考 CSS 中 .thead 高 32px、.setnav 宽 196px，本机按参考实现；任务文字里的 36px / 210px 与参考不一致，以参考为准。',
        '参考 .insp 默认 380px（--insp-w），双击分隔条同样复位到 380px。'
      ],
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
  global.__rc15Result = { checks, pass: failed.length === 0 };
  return global.__rc15Result;
}

module.exports = { runShotCapture };
