'use strict';

/* shot-capture-rc17.js — RC17 交付验收（设置全窗 / 9 项外观 / 深色 / 缩放 / 强调色 / 侧栏 / 时间）
 *
 * 由 run-rc17-shots.js 启动真实 Electron：
 *   1) 设置整窗独立页：外观（浅/深）、9 项外观、常规四页、关于、搜索（有/无结果）；
 *   2) 深色主界面：最近改动 / 全部项目 / 详情-工程 / 详情-产出-选中 / 检查器 / 引导 / 弹窗；
 *   3) 浅色 16 页基线（标准字号 + 标准间距）；
 *   4) 缩放 90% / 125%（1280 与 1440 两档断言，1280 截图）；
 *   5) 强调色三种、侧栏 220/240/260、时间相对/绝对。
 * 所有操作只发生在临时 userData 与示例项目目录，真实项目 / 插件目录零写入由 runner 比对。
 */

const fs = require('fs');
const crypto = require('crypto');
const { app, nativeTheme } = require('electron');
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
    console.log('[rc17-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async (name, opts) => {
    opts = opts || {};
    if (!opts.keepToast) await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    if (!opts.keepMouse) {
      try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    }
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const colorPair = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var s=getComputedStyle(e);return {fg:s.color,bg:s.backgroundColor};})()');
  const apply = async spec => {
    await js('window.__pst.apply(' + JSON.stringify(spec) + ')');
    await sleep(300);
  };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const textOf = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?e.textContent.trim():"";})()');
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
  const gotoSettings = async section => { await apply({ page: 'settings', settingsSection: section }); await sleep(220); };
  const settingsSectionFor = key => (key === 'sidebarWidth' || key === 'timeFormat') ? 'sidebarTime' : key;
  const clickUi = async (key, val) => {
    await gotoSettings(key === 'zoomScale' ? 'zoom' : settingsSectionFor(key));
    const ok = await click('[data-ui="' + key + '"][data-val="' + val + '"]');
    await sleep(380);
    return ok;
  };
  const currentPage = () => js('window.__pst.pageName()');
  const layout = () => js('(function(){' +
    'var d=document.documentElement;var b=document.body;' +
    'var p=document.querySelector("#settings-shell .set-page");var pr=p?p.getBoundingClientRect():null;' +
    'var c=document.querySelector(".page .content");var cr=c?c.getBoundingClientRect():null;' +
    'var sb=document.querySelector(".sidebar");var sr=sb?sb.getBoundingClientRect():null;' +
    'var insp=document.querySelector("#inspector");var ir=insp?insp.getBoundingClientRect():null;' +
    'return {win:innerWidth,winH:innerHeight,docW:d.scrollWidth,bodyW:b.scrollWidth,' +
    'pageW:pr?Math.round(pr.width):-1,pageL:pr?Math.round(pr.left):-1,pageR:pr?Math.round(pr.right):-1,' +
    'contentR:cr?Math.round(cr.right):-1,sidebarW:sr?Math.round(sr.width):-1,' +
    'inspR:ir?Math.round(ir.right):-1};})()');
  const noOverflow = l => l && l.docW <= l.win + 1 && l.bodyW <= l.win + 1;
  const fontSize = () => js('getComputedStyle(document.body).fontSize');
  const rowHeight = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?Math.round(e.getBoundingClientRect().height):-1;})()');
  const bodyColors = () => js('(function(){var b=getComputedStyle(document.body);var r=document.querySelector(".rrow .rname")||document.querySelector(".set-row-title")||document.body;var rc=getComputedStyle(r);return {fg:b.color,bg:b.backgroundColor,rowFg:rc.color,rowBg:getComputedStyle(r.closest(".grp-body")||r.closest(".set-row")||document.body).backgroundColor};})()');

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1280, 900); } catch (e) {}
  await sleep(450);

  try {
    const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 25000);
    check(ready, '应用启动并加载界面状态');
    const version = await js('window.__pst.stateVersion()');
    check(version === '3.0.0-rc.17', '运行版本 3.0.0-rc.17', version);

    /* ============================================================
       0. 默认值
       ============================================================ */
    const defs = await js('window.__pst.uiSettings()');
    check(defs.theme === 'light', '默认主题浅色', defs.theme);
    check(defs.zoomScale === 100, '默认缩放 100%', defs.zoomScale);
    check(defs.fontFamily === 'default', '默认随包字体', defs.fontFamily);
    check(defs.fontSize === 'standard', '默认字号标准（RC15 字号）', defs.fontSize);
    check(defs.density === 'standard', '默认间距标准', defs.density);
    check(defs.accent === 'jade', '默认强调色玉青', defs.accent);
    check(defs.motion === 'standard', '默认动效标准', defs.motion);
    check(defs.sidebarWidth === 240, '默认侧栏 240', defs.sidebarWidth);
    check(defs.timeFormat === 'relative', '默认时间相对', defs.timeFormat);
    check((await js('window.__pst.appliedFont()')) === 'standard', '实际应用标准字号');
    check((await js('window.__pst.appliedDensity()')) === 'standard', '实际应用标准间距');

    /* ============================================================
       1. 设置整窗独立页
       ============================================================ */
    await apply({ page: 'detail', clearDetail: true });
    await apply({ page: 'recent' });
    await js('document.getElementById("side-settings").click(); true');
    await sleep(400);
    check(await js('window.__pst.settingsVisible()'), '点左下角设置进入设置页');
    check(!(await js('window.__pst.settingsMainSidebarVisible()')), '设置页没有主界面侧栏');
    const shellHidden = await js('document.getElementById("shell").hidden === true');
    check(shellHidden, '主界面骨架整体隐藏（不是在主内容区套一页）');
    check(await js('!!document.querySelector(".titlebar")'), '设置页保留可拖动标题栏');
    check(await js('!!document.getElementById("set-search")'), '设置页有搜索设置输入框');
    check((await js('window.__pst.settingsMenuWidth()')) === 260, '设置侧栏 260px', await js('window.__pst.settingsMenuWidth()'));
    const groups = await js('window.__pst.settingsGroupLabels()');
    check(groups.length === 2 && groups[0] === '常规' && groups[1].indexOf('外观') === 0, '分组标题「常规」「外观」', JSON.stringify(groups));
    const labels = await js('window.__pst.settingsMenuLabels()');
    const expectLabels = ['项目根目录', '默认值', '软件与插件', '规则模板', '主题', '界面缩放', '字体', '字号', '间距', '强调色', '动效', '侧栏与时间', '关于'];
    check(JSON.stringify(labels) === JSON.stringify(expectLabels), '设置菜单 13 项与顺序正确', JSON.stringify(labels));

    await gotoSettings('appearance');
    check((await textOf('#settings-shell .set-title')) === '外观', '外观总览页标题');
    check(await js('!document.querySelector("#settings-shell .set-eyebrow")'), '设置页不再显示小字面包屑');
    check((await js('document.querySelectorAll("#settings-shell .set-title").length')) === 1, '设置页只有一个大标题');
    const rowKeys = await js('window.__pst.settingsRowKeys()');
    check(rowKeys.length === 9, '外观总览 9 项设置', JSON.stringify(rowKeys));
    check(rowKeys.join(',') === 'theme,zoom,fontFamily,fontSize,density,accent,motion,sidebarWidth,timeFormat', '9 项顺序与预期一致', rowKeys.join(','));
    const lay = await layout();
    check(lay.pageW <= 760 && lay.pageW > 600, '内容最大宽 760', lay.pageW);
    check(lay.pageL > 0 && lay.pageL < (lay.win - lay.pageW), '内容居中偏左', lay.pageL + '/' + lay.win);
    const ctlRight = await js('(function(){var rows=document.querySelectorAll("#settings-shell .set-row");var last=rows[rows.length-1];var c=last.querySelector(".set-row-ctl");var r=last.getBoundingClientRect();var cr=c.getBoundingClientRect();return {rowR:Math.round(r.right),ctlR:Math.round(cr.right)};})()');
    check(ctlRight.rowR - ctlRight.ctlR <= 20, '控件右侧对齐', JSON.stringify(ctlRight));
    await shot('01-设置-外观-浅色.png');

    for (const item of [
      { key: 'root', name: '02-设置-项目根目录.png' },
      { key: 'defaults', name: '03-设置-默认值.png' },
      { key: 'plugins', name: '04-设置-软件与插件.png' },
      { key: 'rules', name: '05-设置-规则模板.png' },
      { key: 'about', name: '06-设置-关于.png' },
      { key: 'theme', name: '07-设置-主题.png' },
      { key: 'sidebarTime', name: '08-设置-侧栏与时间.png' }
    ]) {
      await gotoSettings(item.key);
      check((await textOf('#settings-shell .set-title')) === (item.key === 'root' ? '项目根目录' : item.key === 'plugins' ? '软件与插件' : item.key === 'rules' ? '规则模板' : item.key === 'about' ? '关于' : item.key === 'sidebarTime' ? '侧栏与时间' : item.key === 'defaults' ? '默认值' : '主题'), '设置分页可打开：' + item.key, await textOf('#settings-shell .set-title'));
      check(await js('!document.querySelector("#settings-shell .set-eyebrow")'), '设置分页无重复面包屑：' + item.key);
      check((await js('document.querySelectorAll("#settings-shell .set-title").length')) === 1, '设置分页只有一个大标题：' + item.key);
      await shot(item.name);
      if (item.key === 'rules') {
        const rulesState = await js('window.__pst.stateRules()');
        if (app.isPackaged) {
          check(/安装包内置/.test(rulesState.sourceLabel || '') && /app\.asar/i.test(rulesState.sourcePath || ''),
            '打包版规则模板显示安装包内置来源', JSON.stringify({ label: rulesState.sourceLabel, path: rulesState.sourcePath }));
        } else {
          check(/开发模式/.test(rulesState.sourceLabel || '') && /app[\\/]rules\.json$/.test(rulesState.sourcePath || ''),
            '源码运行规则模板来源为仓库文件', JSON.stringify({ label: rulesState.sourceLabel, path: rulesState.sourcePath }));
        }
      }
    }

    /* 搜索设置：有结果 / 回车跳转 / 无结果 / Ctrl+F */
    await gotoSettings('appearance');
    await js('(function(){var e=document.getElementById("set-search");e.value="字号";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(400);
    check((await js('window.__pst.settingsSearchVisibleItems()')) === 1, '搜索「字号」过滤为 1 项', await js('window.__pst.settingsSearchVisibleItems()'));
    check((await js('window.__pst.settingsSearchMarkCount()')) >= 1, '搜索关键词高亮');
    check((await textOf('#settings-shell .set-title')) === '字号', '搜索有结果时显示对应设置页');
    await shot('09-设置-搜索-有结果.png');
    await js('(function(){var e=document.getElementById("set-search");e.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));return true;})()');
    await sleep(300);
    check((await js('window.__pst.settingsSection()')) === 'fontSize', '回车跳到第一项（字号）', await js('window.__pst.settingsSection()'));
    await js('(function(){var e=document.getElementById("set-search");e.value="zzzz";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(400);
    check(await js('window.__pst.settingsEmptyShown()'), '搜索无结果显示空状态');
    await shot('10-设置-搜索-无结果.png');
    await js('(function(){var e=document.getElementById("set-search");e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(300);
    await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"f",ctrlKey:true,bubbles:true}));true');
    await sleep(200);
    check(await js('document.activeElement && document.activeElement.id === "set-search"'), 'Ctrl+F 聚焦搜索设置');

    /* 中文输入法：组合期间只记录关键词，不重建输入框 / 不打断焦点与光标 */
    await gotoSettings('appearance');
    const imeMid = await js(`(function(){
      var e=document.getElementById('set-search');
      e.focus(); e.value='z'; e.setSelectionRange(1,1);
      window.__imeNode = e;
      e.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));
      e.value='zh'; e.setSelectionRange(2,2);
      e.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,data:'h'}));
      e.value='zhong'; e.setSelectionRange(5,5);
      e.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,data:'ong'}));
      return {
        same: document.getElementById('set-search')===window.__imeNode,
        focused: document.activeElement===window.__imeNode,
        caret: window.__imeNode.selectionStart,
        nav: window.__pst.settingsSearchVisibleItems()
      };
    })()`);
    check(imeMid.same && imeMid.focused && imeMid.caret === 5, '输入法组合期间输入框不重建、焦点与光标保留', JSON.stringify(imeMid));
    check(imeMid.nav === 12, '输入法组合期间不重建筛选结果', imeMid.nav);
    const imeEnd = await js(`(function(){
      var e=window.__imeNode;
      e.value='字号'; e.setSelectionRange(2,2);
      e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'字号'}));
      return {
        same: document.getElementById('set-search')===e,
        focused: document.activeElement===e,
        caret: e.selectionStart,
        visible: window.__pst.settingsSearchVisibleItems(),
        title: (document.querySelector('#settings-shell .set-title')||{}).textContent
      };
    })()`);
    check(imeEnd.same && imeEnd.focused && imeEnd.caret === 2, '组合结束后焦点与光标仍在输入框', JSON.stringify(imeEnd));
    check(imeEnd.visible === 1 && imeEnd.title === '字号', '组合结束后才更新搜索结果', JSON.stringify(imeEnd));

    /* 搜索有结果时点左侧常驻「关于」：应清空搜索并进入关于，而不是跳回第一个匹配项 */
    await gotoSettings('appearance');
    await js('(function(){var e=document.getElementById("set-search");e.value="字号";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(350);
    check((await js('window.__pst.settingsSearchVisibleItems()')) === 1, '点「关于」前搜索处于有结果状态');
    await js('document.querySelector(\'.set-side-foot [data-set="about"]\').click(); true');
    await sleep(350);
    const aboutFromSearch = await js('({section:window.__pst.settingsSection(),title:(document.querySelector("#settings-shell .set-title")||{}).textContent,q:(document.getElementById("set-search")||{}).value,nav:window.__pst.settingsSearchVisibleItems()})');
    check(aboutFromSearch.section === 'about' && aboutFromSearch.title === '关于', '搜索时点「关于」不会被跳回第一个匹配项', JSON.stringify(aboutFromSearch));
    check(aboutFromSearch.q === '' && aboutFromSearch.nav === 12, '点「关于」清空搜索并恢复完整菜单', JSON.stringify(aboutFromSearch));

    /* 无结果空状态下点左侧分项同样直接生效 */
    await gotoSettings('appearance');
    await js('(function(){var e=document.getElementById("set-search");e.value="zzzz";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(300);
    check(await js('window.__pst.settingsEmptyShown()'), '无结果空状态已显示');
    await js('document.querySelector(\'.set-nav [data-set="theme"]\').click(); true');
    await sleep(350);
    check((await js('window.__pst.settingsSection()')) === 'theme' && (await textOf('#settings-shell .set-title')) === '主题', '无结果时点左侧分项不会被空页面卡住');

    /* 返回应用：回到进入前的页面（详情） */
    await apply({ page: 'recent' });
    await apply({ page: 'detail', detailPath: (await js('window.__pst.firstProjectPath()')), detailView: 'eng' });
    check((await currentPage()) === 'detail', '进入设置前位于项目详情');
    await js('document.getElementById("side-settings").click(); true');
    await sleep(350);
    await js('document.querySelector(\'[data-act="settings-back"]\').click(); true');
    await sleep(400);
    check((await currentPage()) === 'detail', '「返回应用」回到进入前的项目详情', await currentPage());
    await js('document.getElementById("side-settings").click(); true');
    await sleep(350);
    await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));true');
    await sleep(400);
    check((await currentPage()) === 'detail', 'Esc 也可返回应用', await currentPage());

    /* ============================================================
       2. 深色（默认外观：玉青 / 相对时间 / 标准字号 + 标准间距 / 100%）
       ============================================================ */
    await gotoSettings('appearance');
    check(await clickUi('theme', 'dark'), '切换到深色主题');
    check(await waitUi('theme', 'dark'), '深色主题写入 config.ui', JSON.stringify(readUi()));
    const darkUi = await js('window.__pst.uiSettings()');
    check(darkUi.accent === 'jade' && darkUi.timeFormat === 'relative' && darkUi.fontSize === 'standard' &&
      darkUi.density === 'standard' && darkUi.zoomScale === 100 && darkUi.sidebarWidth === 240 &&
      darkUi.motion === 'standard' && darkUi.fontFamily === 'default',
      '深色截图处于默认外观状态', JSON.stringify(darkUi));
    check(await js('window.__pst.appliedTheme()') === 'dark', '深色主题实际应用');
    await gotoSettings('appearance');
    await sleep(250);
    await shot('11-设置-外观-深色.png');
    const darkColors = await bodyColors();
    check(contrastRatio(darkColors.fg, darkColors.bg) >= 4.5, '深色正文对比度 ≥ 4.5', contrastRatio(darkColors.fg, darkColors.bg).toFixed(2));
    check(contrastRatio(darkColors.rowFg, darkColors.rowBg) >= 4.5, '深色设置行文字对比度 ≥ 4.5', contrastRatio(darkColors.rowFg, darkColors.rowBg).toFixed(2));

    const firstPath = await js('window.__pst.firstProjectPath()');
    const firstRecentKey = await js('(function(){var g=window.__pst.stateRecent();return g&&g.length&&g[0].items.length?g[0].items[0].key:"";})()');
    await apply({ page: 'recent' });
    let layDark = await layout();
    check(noOverflow(layDark), '深色最近改动无横向溢出', JSON.stringify(layDark));
    await shot('12-深色-最近改动.png');
    await apply({ page: 'all' });
    await shot('13-深色-全部项目.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng', detailSelected: firstRecentKey });
    check(await js('!!document.querySelector("#inspector")'), '深色详情检查器打开');
    await shot('14-深色-详情-工程-检查器.png');
    const outs = await js('window.__pst.detailOutputKeys()');
    const outSel = outs && outs.length ? outs[outs.length - 1].key : '';
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'out', outputSelected: outSel });
    check(await js('!!document.querySelector("#inspector")'), '深色产出检查器打开');
    await shot('15-深色-详情-产出-选中.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'struct' });
    await shot('16-深色-详情-结构.png');

    await apply({ page: 'recent', onboardingStep: 1 });
    check(await js('window.__pst.onboardingActive()'), '深色引导打开');
    await shot('17-深色-引导-欢迎.png');
    await apply({ onboardingStep: 2 });
    await shot('18-深色-引导-根目录.png');
    await apply({ onboardingStep: 4 });
    await shot('19-深色-引导-完成.png');
    await apply({ onboarding: false, page: 'recent' });

    await js('window.__pst.toast("无法连接更新源，请检查网络后重试", true); true');
    await sleep(250);
    const errToast = await colorPair('.toast.err');
    check(!!errToast && contrastRatio(errToast.fg, errToast.bg) >= 4.5, '深色错误 toast 对比度 ≥ 4.5',
      errToast && (contrastRatio(errToast.fg, errToast.bg).toFixed(2) + ' ' + JSON.stringify(errToast)));
    await shot('20-深色-弹窗提示.png', { keepToast: true });
    const closeRect = await js('(function(){var b=document.querySelector(".winbtn.close");if(!b)return null;var r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()');
    let closeC = null;
    if (closeRect) {
      win.webContents.sendInputEvent({ type: 'mouseMove', x: closeRect.x, y: closeRect.y });
      await sleep(220);
      closeC = await colorPair('.winbtn.close');
      try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    }
    check(!!closeC && contrastRatio(closeC.fg, closeC.bg) >= 4.5, '深色窗口关闭按钮 hover 对比度 ≥ 4.5',
      closeC && (contrastRatio(closeC.fg, closeC.bg).toFixed(2) + ' ' + JSON.stringify(closeC)));
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');

    /* 跟随系统主题：用 nativeTheme 模拟系统浅色 / 深色 */
    await gotoSettings('appearance');
    check(await clickUi('theme', 'system'), '可切换到「跟随系统」主题');
    nativeTheme.themeSource = 'light';
    check(await waitJs('window.__pst.appliedThemePref()==="system" && window.__pst.appliedTheme()==="light"', 8000),
      '系统浅色时应用浅色主题', await js('window.__pst.appliedTheme()'));
    await sleep(220);
    await shot('51-主题-跟随系统-浅色.png');
    nativeTheme.themeSource = 'dark';
    check(await waitJs('window.__pst.appliedThemePref()==="system" && window.__pst.appliedTheme()==="dark"', 8000),
      '系统深色时应用深色主题', await js('window.__pst.appliedTheme()'));
    await sleep(220);
    await shot('52-主题-跟随系统-深色.png');
    nativeTheme.themeSource = 'system';
    check(await clickUi('theme', 'dark'), '系统主题验证后恢复深色');
    check(await waitUi('theme', 'dark'), '深色主题写回 config.ui');

    /* 深色更新徽标对比度 */
    await js('window.__pst.setUpdateState({status:"available",latestVersion:"3.0.0-rc.18",lastCheckedMs:' + Date.now() + ',lastCheckedLabel:"2026-12-12 17:00:00",canDownload:true})');
    await apply({ page: 'recent' });
    const darkBadge = await colorPair('#tb-update');
    check(!!darkBadge && contrastRatio(darkBadge.fg, darkBadge.bg) >= 4.5, '深色更新徽标对比度 ≥ 4.5',
      darkBadge && (contrastRatio(darkBadge.fg, darkBadge.bg).toFixed(2) + ' ' + JSON.stringify(darkBadge)));
    await shot('53-深色-更新徽标.png');
    await js('window.__pst.setUpdateState(null)');

    /* 深色「示例项目已存在」确认条对比度 */
    await gotoSettings('root');
    await js('window.__pst.demoConfirm(); true');
    check(await waitJs('!!document.querySelector(".ob-confirm")', 5000), '示例覆盖确认条显示');
    const darkConfirm = await colorPair('.ob-confirm');
    check(!!darkConfirm && contrastRatio(darkConfirm.fg, darkConfirm.bg) >= 4.5, '深色示例覆盖确认条对比度 ≥ 4.5',
      darkConfirm && (contrastRatio(darkConfirm.fg, darkConfirm.bg).toFixed(2) + ' ' + JSON.stringify(darkConfirm)));
    await shot('54-深色-示例覆盖确认.png');
    await click('[data-act="demo-cancel"]');

    /* 深色统计色点对比度 */
    await apply({ page: 'recent' });
    const darkDots = await js('(function(){var bg=getComputedStyle(document.body).backgroundColor;var out={bg:bg};["main","key","test"].forEach(function(k){var e=document.querySelector(".phstat .dot."+k);out[k]=e?getComputedStyle(e).backgroundColor:"";});return out;})()');
    const dotOk = darkDots && ['main', 'key', 'test'].every(k => contrastRatio(darkDots[k], darkDots.bg) >= 4.5);
    check(dotOk, '深色统计色点对比度 ≥ 4.5', darkDots && JSON.stringify({
      main: contrastRatio(darkDots.main, darkDots.bg).toFixed(2),
      key: contrastRatio(darkDots.key, darkDots.bg).toFixed(2),
      test: contrastRatio(darkDots.test, darkDots.bg).toFixed(2)
    }));
    await shot('55-深色-统计色点.png');

    /* ============================================================
       2b. 深色 + 特大 + 1280 + 检查器 380：筛选行换行后全部可见
       ============================================================ */
    try { win.setContentSize(1280, 900); } catch (e) {}
    await gotoSettings('appearance');
    check(await clickUi('fontSize', 'xlarge'), '为筛选行验证切换到特大字号');
    check(await waitUi('fontSize', 'xlarge'), '特大字号写入 config.ui', JSON.stringify(readUi()));
    const filterFit = view => js('(function(){var view=' + JSON.stringify(view) + ';var f=document.querySelector(".page-detail .filterrow");'
      + 'if(!f)return null;var c=f.querySelector(".fchips");var s=f.querySelector(".search");if(!c||!s)return null;'
      + 'var fr=f.getBoundingClientRect(),cr=c.getBoundingClientRect(),sr=s.getBoundingClientRect();'
      + 'var chips=Array.prototype.map.call(c.querySelectorAll(".fchip"),function(x){var r=x.getBoundingClientRect();'
      + 'return {t:x.textContent.trim(),l:Math.round(r.left),r:Math.round(r.right),t0:Math.round(r.top),b:Math.round(r.bottom),vis:r.width>0&&r.height>0};});'
      + 'return {wrap:getComputedStyle(c).flexWrap,fr:{l:Math.round(fr.left),r:Math.round(fr.right),h:Math.round(fr.height)},'
      + 'cr:{l:Math.round(cr.left),r:Math.round(cr.right),h:Math.round(cr.height)},'
      + 'sr:{l:Math.round(sr.left),r:Math.round(sr.right),w:Math.round(sr.width)},chips:chips};})()');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng', inspWidth: 380, detailSelected: firstRecentKey });
    await sleep(350);
    const engFit = await filterFit('eng');
    check(!!engFit && engFit.chips.length === 5, '工程筛选行 5 个筛选项齐全', engFit && JSON.stringify(engFit.chips.map(x => x.t)));
    check(!!engFit && engFit.chips.every(x => x.vis && x.l >= engFit.cr.l - 1 && x.r <= engFit.cr.r + 1),
      '工程筛选行 BL/PR 全部在可视区内', JSON.stringify(engFit && engFit.chips));
    check(!!engFit && engFit.sr.r <= engFit.fr.r + 1 && engFit.sr.l > engFit.cr.r - 2,
      '工程筛选行搜索框保持右侧且不覆盖筛选项', JSON.stringify(engFit && { fr: engFit.fr, cr: engFit.cr, sr: engFit.sr }));
    check(!!engFit && engFit.wrap === 'wrap' && engFit.cr.h >= 34, '工程筛选行允许换行且高度自适应', engFit && (engFit.wrap + '/' + engFit.cr.h));
    check(!!engFit && engFit.fr.l >= 0 && engFit.fr.r <= 1280, '工程筛选行无横向溢出', engFit && JSON.stringify(engFit.fr));
    await shot('49-深色-特大-筛选行-工程.png');

    const outs2 = await js('window.__pst.detailOutputKeys()');
    const outSel2 = outs2 && outs2.length ? outs2[outs2.length - 1].key : '';
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'out', inspWidth: 380, outputSelected: outSel2 });
    await sleep(350);
    const outFit = await filterFit('out');
    check(!!outFit && outFit.chips.length === 5, '产出筛选行 5 个筛选项齐全', outFit && JSON.stringify(outFit.chips.map(x => x.t)));
    check(!!outFit && outFit.chips.every(x => x.vis && x.l >= outFit.cr.l - 1 && x.r <= outFit.cr.r + 1),
      '产出 DRAFT/REVIEW/FINAL/POSTER 全部在可视区内', JSON.stringify(outFit && outFit.chips));
    check(!!outFit && outFit.sr.r <= outFit.fr.r + 1 && outFit.sr.l > outFit.cr.r - 2,
      '产出筛选行搜索框保持右侧且不覆盖筛选项', JSON.stringify(outFit && { fr: outFit.fr, cr: outFit.cr, sr: outFit.sr }));
    check(!!outFit && outFit.cr.h > 34, '产出筛选行高度随换行自适应', outFit && outFit.cr.h);
    check(!!outFit && outFit.fr.l >= 0 && outFit.fr.r <= 1280, '产出筛选行无横向溢出', outFit && JSON.stringify(outFit.fr));
    await shot('50-深色-特大-筛选行-产出.png');

    await gotoSettings('appearance');
    check(await clickUi('fontSize', 'standard'), '筛选行验证后恢复标准字号');
    check(await waitUi('fontSize', 'standard'), '标准字号写入 config.ui', JSON.stringify(readUi()));


    /* ============================================================
       2. 9 项设置写入并实际生效
       ============================================================ */
    await gotoSettings('appearance');
    const uiWrites = [
      ['theme', 'dark'],
      ['zoomScale', '110'],
      ['fontFamily', 'system'],
      ['fontSize', 'xlarge'],
      ['density', 'relaxed'],
      ['accent', 'indigo'],
      ['motion', 'reduced'],
      ['sidebarWidth', '260'],
      ['timeFormat', 'absolute']
    ];
    for (const [key, val] of uiWrites) {
      const ok = await clickUi(key, val);
      check(ok, '可点击设置：' + key + ' = ' + val);
      check(await waitUi(key, val), '写入 config.ui：' + key + ' = ' + val, JSON.stringify(readUi()));
    }
    const applied = await js('window.__pst.uiSettings()');
    check(applied.theme === 'dark' && applied.zoomScale === 110 && applied.fontFamily === 'system' &&
      applied.fontSize === 'xlarge' && applied.density === 'relaxed' && applied.accent === 'indigo' &&
      applied.motion === 'reduced' && applied.sidebarWidth === 260 && applied.timeFormat === 'absolute',
      '9 项设置即时生效', JSON.stringify(applied));
    check((await js('window.__pst.appliedTheme()')) === 'dark', '深色主题实际应用');
    check((await js('window.__pst.appliedFontFamily()')) === 'system', '系统字体实际应用');
    check((await js('window.__pst.appliedAccent()')) === 'indigo', '靛蓝强调色实际应用');
    check((await js('window.__pst.appliedMotion()')) === 'reduced', '减少动效实际应用');
    check((await js('window.__pst.appliedTimeFormat()')) === 'absolute', '绝对时间实际应用');
    const ff = await js('getComputedStyle(document.body).fontFamily');
    check(/Microsoft YaHei|微软雅黑/i.test(ff), '系统字体族包含微软雅黑', ff);
    check((await fontSize()) === '15px', '特大字号实际应用 15px', await fontSize());

    /* 恢复默认（二次确认） */
    await gotoSettings('appearance');
    check(await click('[data-act="ui-reset-open"]'), '「恢复默认」按钮可点击');
    check(await js('!!document.querySelector("[data-ui-reset-confirm]")'), '恢复默认需要二次确认');
    await js('(function(){var m=document.getElementById("set-main");if(m)m.scrollTop=m.scrollHeight;return true;})()');
    await sleep(120);
    check(await js('(function(){var m=document.getElementById("set-main");var b=document.querySelector("[data-ui-reset-confirm]");if(!m||!b)return false;var mr=m.getBoundingClientRect(),br=b.getBoundingClientRect();return br.top>=mr.top-1&&br.bottom<=mr.bottom+1;})()'), '恢复默认确认条在可视区内');
    await shot('21-设置-恢复默认-二次确认.png');
    await click('[data-act="ui-reset-confirm"]');
    await sleep(800);
    const resetUi = await js('window.__pst.uiSettings()');
    check(resetUi.theme === 'light' && resetUi.zoomScale === 100 && resetUi.fontFamily === 'default' &&
      resetUi.fontSize === 'standard' && resetUi.density === 'standard' && resetUi.accent === 'jade' &&
      resetUi.motion === 'standard' && resetUi.sidebarWidth === 240 && resetUi.timeFormat === 'relative',
      '恢复默认 9 项全部生效', JSON.stringify(resetUi));
    await sleep(400);
    check(await waitUi('theme', 'light'), '恢复默认写入 config.ui');
    check((await js('window.__pst.appliedTheme()')) === 'light', '恢复默认后回到浅色');
    await shot('22-设置-恢复默认-已恢复.png');

    /* ============================================================
       4. 浅色 16 页基线（标准字号 + 标准间距）
       ============================================================ */
    await apply({ page: 'recent' });
    check((await fontSize()) === '13px', '浅色基线标准字号 13px', await fontSize());
    check((await rowHeight('.page[data-page="recent"] .rrow')) === 58, '浅色基线标准行高 58', await rowHeight('.page[data-page="recent"] .rrow'));
    await shot('23-浅色-01-最近改动.png');
    const lightDots = await js('(function(){var bg=getComputedStyle(document.body).backgroundColor;var out={bg:bg};["main","key","test"].forEach(function(k){var e=document.querySelector(".phstat .dot."+k);out[k]=e?getComputedStyle(e).backgroundColor:"";});return out;})()');
    const lightDotOk = lightDots && ['main', 'key', 'test'].every(k => contrastRatio(lightDots[k], lightDots.bg) >= 4.5);
    check(lightDotOk, '浅色统计色点对比度 ≥ 4.5', lightDots && JSON.stringify({
      main: contrastRatio(lightDots.main, lightDots.bg).toFixed(2),
      key: contrastRatio(lightDots.key, lightDots.bg).toFixed(2),
      test: contrastRatio(lightDots.test, lightDots.bg).toFixed(2)
    }));
    await js('window.__pst.setUpdateState({status:"available",latestVersion:"3.0.0-rc.18",lastCheckedMs:' + Date.now() + ',lastCheckedLabel:"2026-12-12 17:00:00",canDownload:true})');
    await sleep(200);
    const lightBadge = await colorPair('#tb-update');
    check(!!lightBadge && contrastRatio(lightBadge.fg, lightBadge.bg) >= 4.5, '浅色更新徽标对比度 ≥ 4.5',
      lightBadge && (contrastRatio(lightBadge.fg, lightBadge.bg).toFixed(2) + ' ' + JSON.stringify(lightBadge)));
    await js('window.__pst.setUpdateState(null)');
    await apply({ page: 'all', wallMode: 'list' });
    await shot('24-浅色-02-全部项目-列表.png');
    await apply({ page: 'all', wallMode: 'cards' });
    await shot('25-浅色-03-全部项目-卡片.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng' });
    await shot('26-浅色-04-项目详情-工程.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'out' });
    await shot('27-浅色-05-项目详情-产出.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'struct' });
    await shot('28-浅色-06-项目详情-结构.png');
    await gotoSettings('root'); await shot('29-浅色-07-设置-项目根目录.png');
    await js('window.__pst.demoConfirm(); true');
    check(await waitJs('!!document.querySelector(".ob-confirm")', 5000), '浅色示例覆盖确认条显示');
    const lightConfirm = await colorPair('.ob-confirm');
    check(!!lightConfirm && contrastRatio(lightConfirm.fg, lightConfirm.bg) >= 4.5, '浅色示例覆盖确认条对比度 ≥ 4.5',
      lightConfirm && (contrastRatio(lightConfirm.fg, lightConfirm.bg).toFixed(2) + ' ' + JSON.stringify(lightConfirm)));
    await click('[data-act="demo-cancel"]');
    await gotoSettings('defaults'); await shot('30-浅色-08-设置-默认值.png');
    await gotoSettings('plugins'); await shot('31-浅色-09-设置-软件与插件.png');
    await gotoSettings('rules'); await shot('32-浅色-10-设置-规则模板.png');
    await gotoSettings('about'); await shot('33-浅色-11-设置-关于.png');
    await apply({ page: 'detail', clearDetail: true });
    await shot('34-浅色-12-项目详情-未选项目.png');
    await apply({ page: 'recent', onboardingStep: 1 }); await shot('35-浅色-13-引导-欢迎.png');
    await apply({ onboardingStep: 2 }); await shot('36-浅色-14-引导-根目录.png');
    await apply({ onboardingStep: 3 }); await shot('37-浅色-15-引导-开始.png');
    await apply({ onboardingStep: 4 }); await shot('38-浅色-16-引导-完成.png');
    await apply({ onboarding: false, page: 'recent' });

    /* ============================================================
       5. 界面缩放：90% / 125%，1280 与 1440 两档
       ============================================================ */
    try { win.setContentSize(1280, 900); } catch (e) {}
    await sleep(400);
    await clickUi('zoomScale', '90');
    await apply({ page: 'recent' });
    let z90 = await layout();
    check((await js('window.__pst.appliedZoomScale()')) === 90, '缩放 90% 生效');
    check(noOverflow(z90), '缩放 90%（1280）不裁切/不溢出', JSON.stringify(z90));
    await shot('39-缩放90-最近改动.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng' });
    let z90d = await layout();
    check(noOverflow(z90d), '缩放 90%（1280）详情不裁切', JSON.stringify(z90d));
    await shot('40-缩放90-详情.png');
    await clickUi('zoomScale', '125');
    await apply({ page: 'recent' });
    let z125 = await layout();
    check((await js('window.__pst.appliedZoomScale()')) === 125, '缩放 125% 生效');
    check(noOverflow(z125), '缩放 125%（1280）不裁切/不溢出', JSON.stringify(z125));
    await shot('41-缩放125-最近改动.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng' });
    let z125d = await layout();
    check(noOverflow(z125d), '缩放 125%（1280）详情不裁切', JSON.stringify(z125d));
    await shot('42-缩放125-详情.png');
    try { win.setContentSize(1440, 900); } catch (e) {}
    await sleep(500);
    await clickUi('zoomScale', '90'); await apply({ page: 'recent' });
    let z90w = await layout();
    check(noOverflow(z90w), '缩放 90%（1440）不裁切/不溢出', JSON.stringify(z90w));
    await clickUi('zoomScale', '125'); await apply({ page: 'recent' });
    let z125w = await layout();
    check(noOverflow(z125w), '缩放 125%（1440）不裁切/不溢出', JSON.stringify(z125w));
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'out' });
    let z125wd = await layout();
    check(noOverflow(z125wd), '缩放 125%（1440）详情不裁切', JSON.stringify(z125wd));
    await clickUi('zoomScale', '100');
    try { win.setContentSize(1280, 900); } catch (e) {}
    await sleep(400);

    /* ============================================================
       6. 强调色三种：按钮 / 选中态一屏对比
       ============================================================ */
    const accentExpect = { jade: 'rgb(15, 118, 110)', indigo: 'rgb(37, 87, 214)', graphite: 'rgb(63, 70, 80)' };
    const accentShots = { jade: '43-强调色-玉青.png', indigo: '44-强调色-靛蓝.png', graphite: '45-强调色-石墨.png' };
    for (const key of ['jade', 'indigo', 'graphite']) {
      await clickUi('accent', key);
      await apply({ page: 'recent', select: firstRecentKey });
      const btnBg = await js('(function(){var b=document.querySelector("#inspector .btn.primary");return b?getComputedStyle(b).backgroundColor:"";})()');
      check(btnBg === accentExpect[key], '强调色 ' + key + ' 影响主按钮', btnBg);
      check((await js('window.__pst.appliedAccent()')) === key, '强调色 ' + key + ' 实际应用');
      const selBg = await js('(function(){var r=document.querySelector(".rrow[aria-selected=\\"true\\"]");return r?getComputedStyle(r).backgroundColor:"";})()');
      check(!!rgbOf(selBg), '强调色 ' + key + ' 选中态有底色', selBg);
      await shot(accentShots[key]);
    }
    /* 标记三色不随强调色改变 */
    const markBgs = await js('(function(){var out={};["main","key","test"].forEach(function(k){var e=document.querySelector(".mark."+k);out[k]=e?getComputedStyle(e).backgroundColor:"";});return out;})()');
    check(markBgs.main && markBgs.key && markBgs.test, '标记三色仍独立存在', JSON.stringify(markBgs));

    /* 侧栏 / 时间证据统一回到玉青 + 相对时间 + 标准字号间距 + 100% */
    await clickUi('accent', 'jade');
    await clickUi('timeFormat', 'relative');

    /* ============================================================
       7. 侧栏宽度 220 / 240 / 260
       ============================================================ */
    for (const w of [220, 240, 260]) {
      await clickUi('sidebarWidth', String(w));
      await apply({ page: 'recent', select: '' });
      const l = await layout();
      check(l.sidebarW === w, '侧栏宽度 ' + w + 'px 生效', l.sidebarW);
      check(noOverflow(l) && l.contentR <= l.win + 1, '侧栏 ' + w + ' 内容区不溢出', JSON.stringify(l));
      await shot('46-侧栏' + w + '.png');
    }

    /* ============================================================
       8. 时间显示：相对 / 绝对，全站统一
       ============================================================ */
    await clickUi('sidebarWidth', '240');
    await clickUi('timeFormat', 'relative');
    await apply({ page: 'recent', select: firstRecentKey });
    let times = await js('window.__pst.timeTexts()');
    check(times.length > 0 && times.some(t => /刚刚|分钟前|小时前|昨天|周.|天前/.test(t)), '相对时间显示「刚刚 / N 小时前」等', JSON.stringify(times.slice(0, 4)));
    const relPatternBad = times.filter(t => !(t === '' || /刚刚|分钟前|小时前|昨天|周.|天前|^\d{4}-\d{2}-\d{2}$/.test(t)));
    check(relPatternBad.length === 0, '相对模式时间格式统一', JSON.stringify(relPatternBad));
    await shot('47-时间-相对.png');
    await clickUi('timeFormat', 'absolute');
    await apply({ page: 'recent', select: firstRecentKey });
    times = await js('window.__pst.timeTexts()');
    const absBad = times.filter(t => !/^(\d{2}:\d{2}|\d{4}-\d{2}-\d{2})$/.test(t));
    check(times.length > 0 && absBad.length === 0, '最近改动绝对时间显示 16:48 / 2026-12-12', JSON.stringify(absBad));
    await shot('48-时间-绝对.png');

    /* 关于页「最近检查」跟随时间设置 */
    await js('window.__pst.setUpdateState({status:"up-to-date",lastCheckedMs:' + (Date.now() - 3600000) + ',lastCheckedLabel:"2026-12-12 16:00:00",canDownload:false})');
    await gotoSettings('about');
    const aboutAbs = await textOf('[data-update-checked]');
    check(/^(\d{2}:\d{2}|\d{4}-\d{2}-\d{2})$/.test(aboutAbs), '关于页最近检查跟随绝对时间', aboutAbs);
    await clickUi('timeFormat', 'relative');
    await gotoSettings('about');
    const aboutRel = await textOf('[data-update-checked]');
    check(/刚刚|分钟前|小时前|昨天|天前/.test(aboutRel), '关于页最近检查跟随相对时间', aboutRel);
    await js('window.__pst.setUpdateState(null)');

    /* 证据文件必须互不相同：20 与 46–48 */
    const md5 = n => crypto.createHash('md5').update(fs.readFileSync(path.join(dir, n))).digest('hex');
    const md5Names = ['12-深色-最近改动.png', '20-深色-弹窗提示.png', '46-侧栏220.png', '46-侧栏240.png', '46-侧栏260.png', '47-时间-相对.png', '48-时间-绝对.png'];
    const md5s = md5Names.map(n => md5(n));
    check(new Set(md5s).size === md5Names.length, '12/20 与 46–48 截图 md5 互不相同', md5Names.map((n, i) => n.split('-')[0] + ':' + md5s[i].slice(0, 8)).join(' '));
    /* 关于页相对时间验证后恢复绝对时间，继续验证全站时间一致 */
    await clickUi('timeFormat', 'absolute');
    await apply({ page: 'all' });
    const wallTimes = await js('(function(){return Array.prototype.map.call(document.querySelectorAll(".w-mod"),function(n){return n.textContent.trim();});})()');
    const wallBad = wallTimes.filter(t => !/^(\d{2}:\d{2}|\d{4}-\d{2}-\d{2}|—)$/.test(t));
    check(wallBad.length === 0, '全部项目时间格式与设置一致', JSON.stringify(wallBad));
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng' });
    const modTimes = await js('(function(){return Array.prototype.map.call(document.querySelectorAll(".erow .mod"),function(n){return n.textContent.trim();});})()');
    const modBad = modTimes.filter(t => !/^(\d{2}:\d{2}|\d{4}-\d{2}-\d{2})$/.test(t));
    check(modTimes.length > 0 && modBad.length === 0, '详情工程时间格式与设置一致', JSON.stringify(modBad));
    await apply({ page: 'recent', select: firstRecentKey });
    const inspTime = await js('(function(){var e=document.querySelector("#inspector .field-row span");return e?e.textContent.trim():"";})()');
    check(/最后修改 (\d{2}:\d{2}|\d{4}-\d{2}-\d{2})/.test(inspTime), '检查器时间格式与设置一致', inspTime);
    await clickUi('timeFormat', 'relative');

    /* 最终回到默认外观，避免污染后续手动使用 */
    await gotoSettings('appearance');
    await click('[data-act="ui-reset-open"]');
    await sleep(200);
    await click('[data-act="ui-reset-confirm"]');
    await sleep(600);
  } catch (e) {
    check(false, '截图验收执行异常', e && (e.stack || e.message) || e);
  }

  const failed = checks.filter(c => !c.pass);
  const pass = failed.length === 0;
  fs.writeFileSync(path.join(dir, 'rc17-checks.json'), JSON.stringify({ pass, checks, generatedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8');
  console.log('[rc17-shots] RESULT ' + (pass ? 'PASS' : 'FAIL') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
}

module.exports = { runShotCapture };
