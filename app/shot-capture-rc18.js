'use strict';

/* shot-capture-rc18.js — RC18 交付验收（设置全窗 / 9 项外观 / 深色 / 缩放 / 强调色 / 侧栏 / 时间）
 *
 * 由 run-rc18-shots.js 启动真实 Electron：
 *   1) 设置整窗独立页：外观（浅/深）、9 项外观、常规四页、关于、搜索（有/无结果）；
 *   2) 深色主界面：最近改动 / 全部项目 / 详情-工程 / 详情-产出-选中 / 检查器 / 引导 / 弹窗；
 *   3) 浅色 16 页基线（标准字号 + 标准间距）；
 *   4) 缩放 90% / 125%（1280 与 1440 两档断言，1280 截图）；
 *   5) 强调色三种、侧栏 220/240/260、时间相对/绝对。
 * 所有操作只发生在临时 userData 与示例项目目录，真实项目 / 插件目录零写入由 runner 比对。
 */

const fs = require('fs');
const crypto = require('crypto');
const { app, nativeTheme, screen } = require('electron');
const { spawnSync, spawn } = require('child_process');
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
    console.log('[rc18-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const settingsSectionFor = key => (key === 'theme' || key === 'zoomScale' || key === 'zoom' || key === 'fontFamily' ||
    key === 'fontSize' || key === 'density' || key === 'accent' || key === 'motion' ||
    key === 'sidebarWidth' || key === 'timeFormat' || key === 'timeGroup') ? 'appearance' : key;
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
  const hoverSel = async sel => {
    const pt = await js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var r=e.getBoundingClientRect();return {x:Math.round(r.left+Math.min(r.width-8,Math.max(8,r.width/2))),y:Math.round(r.top+Math.min(r.height-6,r.height/2))};})()');
    if (!pt) return false;
    win.webContents.sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
    await sleep(260);
    return true;
  };
  /* 标题栏拖动 / 双击最大化必须走系统级输入：sendInputEvent 只到渲染进程，
     不会触发 Windows 的非客户区拖动与双击行为。 */
  const PSDEF = 'Add-Type -TypeDefinition \'using System;using System.Runtime.InteropServices;' +
    'public class WU{[DllImport("user32.dll")]public static extern bool SetCursorPos(int X,int Y);' +
    '[DllImport("user32.dll")]public static extern void mouse_event(uint f,uint dx,uint dy,uint d,IntPtr e);' +
    '[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);' +
    '[DllImport("user32.dll")]public static extern bool BringWindowToTop(IntPtr h);' +
    '[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int c);' +
    '[DllImport("user32.dll")]public static extern void SwitchToThisWindow(IntPtr h,bool alt);' +
    '[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();' +
    '[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out RECT r);' +
    '[StructLayout(LayoutKind.Sequential)]public struct RECT{public int L,T,R,B;}}\';';
  const screenPoint = (cssX, cssY) => {
    const b = win.getContentBounds();
    const d = screen.getDisplayMatching(b);
    const sf = d.scaleFactor || 1;
    const z = win.webContents.getZoomFactor();
    return { x: Math.round(b.x + cssX * z * sf), y: Math.round(b.y + cssY * z * sf), sf: sf };
  };
  const osDrag = (x, y, dx, dy) => {
    const script = PSDEF +
      '[WU]::SetCursorPos(' + x + ',' + y + ');Start-Sleep -Milliseconds 200;' +
      '[WU]::mouse_event(2,0,0,0,[IntPtr]::Zero);[WU]::mouse_event(4,0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 250;' +
      '[WU]::mouse_event(1,30,50,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 700;' +
      '[WU]::SetCursorPos(' + x + ',' + y + ');Start-Sleep -Milliseconds 150;' +
      '[WU]::mouse_event(2,0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 250;' +
      'for($i=1;$i -le 12;$i++){[WU]::mouse_event(1,[int](' + dx + '/12),[int](' + dy + '/12),0,[IntPtr]::Zero);Start-Sleep -Milliseconds 55};' +
      'Start-Sleep -Milliseconds 250;[WU]::mouse_event(4,0,0,0,[IntPtr]::Zero);';
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000 });
  };
  const winHandle = () => {
    try {
      const b = win.getNativeWindowHandle();
      return b.length >= 8 ? Number(b.readBigUInt64LE(0)) : b.readUInt32LE(0);
    } catch (e) { return 0; }
  };
  /* 异步拖动：按住后分批移动，同时轮询窗口坐标，能观察到拖动过程中的中间位置。 */
  const osDragAsync = (hwnd, x, y, dx, dy, onTick) => new Promise(resolve => {
    const stepX = Math.round(dx / 10), stepY = Math.round(dy / 10);
    let moves = '';
    for (let i = 1; i <= 10; i++) {
      moves += '[WU]::SetCursorPos(' + (x + stepX * i) + ',' + (y + stepY * i) + ');' +
        '[WU]::mouse_event(1,' + stepX + ',' + stepY + ',0,[IntPtr]::Zero);Start-Sleep -Milliseconds 160;';
    }
    const script = PSDEF +
      '$r0=New-Object WU+RECT;[WU]::GetWindowRect([IntPtr]' + hwnd + ',[ref]$r0)|Out-Null;' +
      '[WU]::ShowWindow([IntPtr]' + hwnd + ',9) | Out-Null;[WU]::SwitchToThisWindow([IntPtr]' + hwnd + ',$true);' +
      '[WU]::SetForegroundWindow([IntPtr]' + hwnd + ') | Out-Null;[WU]::BringWindowToTop([IntPtr]' + hwnd + ') | Out-Null;' +
      'Start-Sleep -Milliseconds 500;' +
      'Write-Output ("FG=" + [WU]::GetForegroundWindow().ToInt64() + ";HWND=' + hwnd + ';RECT0=" + $r0.L + "," + $r0.T);' +
      '[WU]::SetCursorPos(' + x + ',' + y + ');Start-Sleep -Milliseconds 300;' +
      '[WU]::mouse_event(2,0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 800;' +
      moves +
      'Start-Sleep -Milliseconds 400;[WU]::mouse_event(4,0,0,0,[IntPtr]::Zero);' +
      'Start-Sleep -Milliseconds 400;$r1=New-Object WU+RECT;[WU]::GetWindowRect([IntPtr]' + hwnd + ',[ref]$r1)|Out-Null;' +
      'Write-Output ("RECT1=" + $r1.L + "," + $r1.T);';
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
    let out = '';
    child.stdout.on('data', d => { out += String(d); });
    child.stderr.on('data', d => { out += String(d); });
    const timer = setInterval(() => { try { onTick(win.getPosition()); } catch (e) {} }, 90);
    const done = () => { clearInterval(timer); setTimeout(() => resolve(out.trim()), 500); };
    child.on('exit', done);
    child.on('error', done);
  });
  const osClick = (x, y) => {
    const script = PSDEF + '[WU]::SetCursorPos(' + x + ',' + y + ');Start-Sleep -Milliseconds 200;' +
      '[WU]::mouse_event(2,0,0,0,[IntPtr]::Zero);[WU]::mouse_event(4,0,0,0,[IntPtr]::Zero);';
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 10000 });
  };
  const osDoubleClick = (x, y) => {
    const script = PSDEF +
      '[WU]::SetCursorPos(' + x + ',' + y + ');Start-Sleep -Milliseconds 150;' +
      '[WU]::mouse_event(2,0,0,0,[IntPtr]::Zero);[WU]::mouse_event(4,0,0,0,[IntPtr]::Zero);' +
      'Start-Sleep -Milliseconds 70;' +
      '[WU]::mouse_event(2,0,0,0,[IntPtr]::Zero);[WU]::mouse_event(4,0,0,0,[IntPtr]::Zero);';
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000 });
  };
  const segInfo = () => js('(function(){var seg=document.querySelector(".page-detail .secbar .seg");var fr=document.querySelector(".page-detail .filterrow");'
    + 'var content=document.querySelector(".page-detail .content");'
    + 'if(!seg||!fr||!content)return null;var sr=seg.getBoundingClientRect(),frr=fr.getBoundingClientRect(),cr=content.getBoundingClientRect();'
    + 'var label=document.querySelector(".page-detail .filterrow .fchip")||document.querySelector(".page-detail .filterrow .fsummary");'
    + 'var lr=label?label.getBoundingClientRect():null;'
    + 'return {segL:Math.round(sr.left),segR:Math.round(sr.right),segW:Math.round(sr.width),segH:Math.round(sr.height),'
    + 'centerDiff:Math.round(Math.abs((sr.left+sr.right)/2-(cr.left+cr.right)/2)),'
    + 'gap:lr?Math.round(lr.top-sr.bottom):-1,'
    + 'padTop:parseFloat(getComputedStyle(fr).paddingTop),'
    + 'chipT:lr?Math.round(lr.top):-1,firstChipL:lr?Math.round(lr.left):-1,filterH:Math.round(frr.height)};})()');

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1280, 900); } catch (e) {}
  await sleep(450);

  try {
    const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 25000);
    check(ready, '应用启动并加载界面状态');
    const version = await js('window.__pst.stateVersion()');
    check(version === '3.0.0-rc.18', '运行版本 3.0.0-rc.18', version);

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
    check(defs.timeGroup === 'day', '默认时间分组 今天/昨天/本周/更早', defs.timeGroup);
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
    const expectLabels = ['项目根目录', '软件与插件', '规则模板', '外观', '关于'];
    check(JSON.stringify(labels) === JSON.stringify(expectLabels), '设置菜单 5 项与顺序正确（外观单入口）', JSON.stringify(labels));

    await gotoSettings('appearance');
    check((await textOf('#settings-shell .set-title')) === '外观', '外观总览页标题');
    check(await js('!document.querySelector("#settings-shell .set-eyebrow")'), '设置页不再显示小字面包屑');
    check((await js('document.querySelectorAll("#settings-shell .set-title").length')) === 1, '设置页只有一个大标题');
    const rowKeys = await js('window.__pst.settingsRowKeys()');
    check(rowKeys.length === 10, '外观总览 10 项设置', JSON.stringify(rowKeys));
    check(rowKeys.join(',') === 'theme,zoom,fontFamily,fontSize,density,accent,motion,sidebarWidth,timeFormat,timeGroup', '10 项顺序与预期一致', rowKeys.join(','));
    const lay = await layout();
    check(lay.pageW <= 760 && lay.pageW > 600, '内容最大宽 760', lay.pageW);
    check(lay.pageL > 0 && lay.pageL < (lay.win - lay.pageW), '内容居中偏左', lay.pageL + '/' + lay.win);
    const ctlRight = await js('(function(){var rows=document.querySelectorAll("#settings-shell .set-row");var last=rows[rows.length-1];var c=last.querySelector(".set-row-ctl");var r=last.getBoundingClientRect();var cr=c.getBoundingClientRect();return {rowR:Math.round(r.right),ctlR:Math.round(cr.right)};})()');
    check(ctlRight.rowR - ctlRight.ctlR <= 20, '控件右侧对齐', JSON.stringify(ctlRight));
    await shot('01-设置-外观-浅色.png');

    for (const item of [
      { key: 'root', name: '02-设置-项目根目录.png' },
      { key: 'plugins', name: '03-设置-软件与插件.png' },
      { key: 'rules', name: '04-设置-规则模板.png' },
      { key: 'about', name: '05-设置-关于.png' }
    ]) {
      await gotoSettings(item.key);
      check((await textOf('#settings-shell .set-title')) === (item.key === 'root' ? '项目根目录' : item.key === 'plugins' ? '软件与插件' : item.key === 'rules' ? '规则模板' : '关于'), '设置分页可打开：' + item.key, await textOf('#settings-shell .set-title'));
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
    check((await js('window.__pst.settingsPanelMarkCount()')) >= 1, '搜索关键词在外观页高亮');
    check((await textOf('#settings-shell .set-title')) === '外观', '搜索有结果时显示外观页');
    check((await js('window.__pst.settingsHitRow()')) === 'fontSize', '搜索「字号」定位到字号项', await js('window.__pst.settingsHitRow()'));
    check(await js('window.__pst.settingsHitInView()'), '命中项滚动到可视区');
    await shot('06-设置-搜索-字号.png');
    await js('(function(){var e=document.getElementById("set-search");e.value="主题";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(400);
    check((await js('window.__pst.settingsSearchVisibleItems()')) === 1, '搜索「主题」过滤为 1 项', await js('window.__pst.settingsSearchVisibleItems()'));
    check((await js('window.__pst.settingsHitRow()')) === 'theme', '搜索「主题」定位到主题项', await js('window.__pst.settingsHitRow()'));
    check(await js('window.__pst.settingsHitInView()'), '搜索「主题」命中项在可视区');
    await shot('06b-设置-搜索-主题.png');
    await js('(function(){var e=document.getElementById("set-search");e.value="字号";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(300);
    await js('(function(){var e=document.getElementById("set-search");e.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));return true;})()');
    await sleep(300);
    check((await js('window.__pst.settingsSection()')) === 'appearance', '回车跳到外观页', await js('window.__pst.settingsSection()'));
    await js('(function(){var e=document.getElementById("set-search");e.value="zzzz";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(400);
    check(await js('window.__pst.settingsEmptyShown()'), '搜索无结果显示空状态');
    await shot('07-设置-搜索-无结果.png');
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
    check(imeMid.nav === 4, '输入法组合期间不重建筛选结果', imeMid.nav);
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
    check(imeEnd.visible === 1 && imeEnd.title === '外观', '组合结束后才更新搜索结果', JSON.stringify(imeEnd));

    /* 搜索有结果时点左侧常驻「关于」：应清空搜索并进入关于，而不是跳回第一个匹配项 */
    await gotoSettings('appearance');
    await js('(function(){var e=document.getElementById("set-search");e.value="字号";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(350);
    check((await js('window.__pst.settingsSearchVisibleItems()')) === 1, '点「关于」前搜索处于有结果状态');
    await js('document.querySelector(\'.set-side-foot [data-set="about"]\').click(); true');
    await sleep(350);
    const aboutFromSearch = await js('({section:window.__pst.settingsSection(),title:(document.querySelector("#settings-shell .set-title")||{}).textContent,q:(document.getElementById("set-search")||{}).value,nav:window.__pst.settingsSearchVisibleItems()})');
    check(aboutFromSearch.section === 'about' && aboutFromSearch.title === '关于', '搜索时点「关于」不会被跳回第一个匹配项', JSON.stringify(aboutFromSearch));
    check(aboutFromSearch.q === '' && aboutFromSearch.nav === 4, '点「关于」清空搜索并恢复完整菜单', JSON.stringify(aboutFromSearch));

    /* 无结果空状态下点左侧分项同样直接生效 */
    await gotoSettings('appearance');
    await js('(function(){var e=document.getElementById("set-search");e.value="zzzz";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
    await sleep(300);
    check(await js('window.__pst.settingsEmptyShown()'), '无结果空状态已显示');
    await js('document.querySelector(\'.set-nav [data-set="plugins"]\').click(); true');
    await sleep(350);
    check((await js('window.__pst.settingsSection()')) === 'plugins' && (await textOf('#settings-shell .set-title')) === '软件与插件', '无结果时点左侧分项不会被空页面卡住');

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
    const engRows = engFit ? new Set(engFit.chips.map(x => x.t0)).size : 0;
    check(!!engFit && engFit.wrap === 'wrap' && engFit.cr.h >= 28 && (engFit.cr.h > 34 || engRows === 1),
      '工程筛选行允许换行且高度自适应', engFit && (engFit.wrap + '/' + engFit.cr.h + '/rows=' + engRows));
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
       2. 10 项设置写入并实际生效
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
      ['timeFormat', 'absolute'],
      ['timeGroup', 'week']
    ];
    for (const [key, val] of uiWrites) {
      const ok = await clickUi(key, val);
      check(ok, '可点击设置：' + key + ' = ' + val);
      check(await waitUi(key, val), '写入 config.ui：' + key + ' = ' + val, JSON.stringify(readUi()));
    }
    const applied = await js('window.__pst.uiSettings()');
    check(applied.theme === 'dark' && applied.zoomScale === 110 && applied.fontFamily === 'system' &&
      applied.fontSize === 'xlarge' && applied.density === 'relaxed' && applied.accent === 'indigo' &&
      applied.motion === 'reduced' && applied.sidebarWidth === 260 && applied.timeFormat === 'absolute' &&
      applied.timeGroup === 'week',
      '10 项设置即时生效', JSON.stringify(applied));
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
      resetUi.motion === 'standard' && resetUi.sidebarWidth === 240 && resetUi.timeFormat === 'relative' &&
      resetUi.timeGroup === 'day',
      '恢复默认 10 项全部生效', JSON.stringify(resetUi));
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
    await gotoSettings('plugins'); await shot('30-浅色-08-设置-软件与插件.png');
    await gotoSettings('rules'); await shot('31-浅色-09-设置-规则模板.png');
    await gotoSettings('about'); await shot('32-浅色-10-设置-关于.png');
    await apply({ page: 'detail', clearDetail: true });
    await shot('34-浅色-12-项目详情-未选项目.png');
    await apply({ page: 'recent', onboardingStep: 1 }); await shot('35-浅色-13-引导-欢迎.png');
    await apply({ onboardingStep: 2 }); await shot('36-浅色-14-引导-根目录.png');
    await apply({ onboardingStep: 3 }); await shot('37-浅色-15-引导-开始.png');
    await apply({ onboardingStep: 4 }); await shot('38-浅色-16-引导-完成.png');
    await apply({ onboarding: false, page: 'recent' });

    /* ============================================================
       RC18-A. 标题栏拖动 / 双击最大化
       ============================================================ */
    check((await js('window.__pst.titlebarAppRegion()')) === 'drag', '标题栏整条为 drag 区', await js('window.__pst.titlebarAppRegion()'));
    const tbRegions = await js('window.__pst.titlebarButtonRegions()');
    check(tbRegions.length >= 3 && tbRegions.every(r => r === 'no-drag'), '标题栏按钮全部 no-drag', JSON.stringify(tbRegions));
    if (win.isMaximized()) win.unmaximize();
    await sleep(300);
    try { win.focus(); win.moveTop(); } catch (e) {}
    await sleep(300);
    const posBefore = win.getPosition();
    const boundsBefore = win.getContentBounds();
    const dragPt = screenPoint(610, 22);
    const sampled = [];
    let posAfter = posBefore;
    let attempts = 0;
    const fgLog = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      attempts = attempt;
      if (attempt > 1) { osClick(screenPoint(300, 22).x, screenPoint(300, 22).y); await sleep(800); }
      const fg = await osDragAsync(winHandle(), dragPt.x, dragPt.y, Math.round(120 * dragPt.sf), Math.round(70 * dragPt.sf), p => sampled.push(p));
      if (fg) fgLog.push('attempt' + attempt + ' ' + fg.split(/\r?\n/).filter(l => /FG=|RECT/.test(l)).join(' '));
      await sleep(400);
      posAfter = win.getPosition();
      if (posAfter[0] !== posBefore[0] || posAfter[1] !== posBefore[1] || sampled.some(p => p[0] !== posBefore[0] || p[1] !== posBefore[1])) break;
      try { win.setPosition(posBefore[0], posBefore[1]); } catch (e) {}
      await sleep(500);
    }
    const moved = posAfter[0] !== posBefore[0] || posAfter[1] !== posBefore[1] || sampled.some(p => p[0] !== posBefore[0] || p[1] !== posBefore[1]);
    const deltaX = posAfter[0] - posBefore[0], deltaY = posAfter[1] - posBefore[1];
    check(moved, '标题栏拖动后窗口坐标变化', JSON.stringify({ before: posBefore, after: posAfter, attempts: attempts, sampled: sampled.slice(0, 6) }));
    if (moved) { try { win.setPosition(posBefore[0], posBefore[1]); } catch (e) {} }
    await sleep(500);

    /* 设置页同样要能实际拖动，而不只是样式断言。 */
    await gotoSettings('root');
    await sleep(300);
    const setPosBefore = win.getPosition();
    const setDragPt = screenPoint(610, 22);
    let setPosAfter = setPosBefore;
    const setSampled = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const fg = await osDragAsync(winHandle(), setDragPt.x, setDragPt.y, Math.round(100 * setDragPt.sf), Math.round(60 * setDragPt.sf), p => setSampled.push(p));
      if (fg) fgLog.push('settings-attempt' + attempt + ' ' + fg.split(/\r?\n/).filter(l => /FG=|RECT/.test(l)).join(' '));
      await sleep(400);
      setPosAfter = win.getPosition();
      if (setPosAfter[0] !== setPosBefore[0] || setPosAfter[1] !== setPosBefore[1]) break;
      try { win.setPosition(setPosBefore[0], setPosBefore[1]); } catch (e) {}
      await sleep(400);
    }
    const setMoved = setPosAfter[0] !== setPosBefore[0] || setPosAfter[1] !== setPosBefore[1] || setSampled.some(p => p[0] !== setPosBefore[0] || p[1] !== setPosBefore[1]);
    check(setMoved, '设置页标题栏拖动后窗口坐标变化', JSON.stringify({ before: setPosBefore, after: setPosAfter, sampled: setSampled.slice(0, 6) }));
    if (setMoved) { try { win.setPosition(setPosBefore[0], setPosBefore[1]); } catch (e) {} }
    await sleep(400);

    /* 系统双击：最大化与还原都必须由真实双击触发。 */
    if (win.isMaximized()) { win.unmaximize(); await sleep(450); }
    const wasMax = win.isMaximized();
    const dblPt = screenPoint(610, 22);
    osDoubleClick(dblPt.x, dblPt.y);
    await sleep(950);
    const maxAfterFirst = win.isMaximized();
    /* 最大化后窗口原点变了，必须按新窗口坐标重新换算双击点。 */
    const dblPt2 = screenPoint(610, 22);
    osDoubleClick(dblPt2.x, dblPt2.y);
    await sleep(950);
    const maxAfterSecond = win.isMaximized();
    check(maxAfterFirst !== wasMax, '双击标题栏进入最大化', JSON.stringify({ before: wasMax, after: maxAfterFirst, pt: dblPt }));
    check(maxAfterSecond !== maxAfterFirst, '再次双击标题栏还原（非程序调用）', JSON.stringify({ afterFirst: maxAfterFirst, afterSecond: maxAfterSecond, pt: dblPt2 }));
    if (win.isMaximized()) { win.unmaximize(); await sleep(450); }
    fs.writeFileSync(path.join(dir, 'titlebar-drag.txt'),
      '标题栏拖动验收（截图无法呈现拖动过程，记录窗口坐标变化）\r\n' +
      '窗口内容区：' + JSON.stringify(boundsBefore) + '，DPI 缩放 ' + dragPt.sf + '，页面缩放 ' + win.webContents.getZoomFactor() + '\r\n' +
      '主界面拖拽点：标题栏 (610, 22) CSS px → 屏幕 ' + dragPt.x + ',' + dragPt.y + '\r\n' +
      '主界面请求位移：CSS +120,+70 → 屏幕 +' + Math.round(120 * dragPt.sf) + ',+' + Math.round(70 * dragPt.sf) + '；实际窗口位移：+' + deltaX + ',+' + deltaY + '（系统 DPI 取整后可能略小），按住后分 10 段移动\r\n' +
      '主界面尝试次数：' + attempts + '，前台窗口：' + (fgLog.filter(x => x.indexOf('settings-') < 0).join(' | ') || '未记录') + '\r\n' +
      '主界面窗口坐标：拖动前 ' + JSON.stringify(posBefore) + ' → 拖动后 ' + JSON.stringify(posAfter) + '\r\n' +
      '主界面拖动过程采样：' + JSON.stringify(sampled) + '\r\n' +
      '设置页请求位移：CSS +100,+60 → 屏幕 +' + Math.round(100 * setDragPt.sf) + ',+' + Math.round(60 * setDragPt.sf) + '；实际窗口位移：+' + (setPosAfter[0] - setPosBefore[0]) + ',+' + (setPosAfter[1] - setPosBefore[1]) + '（系统 DPI 取整后可能略小）\r\n' +
      '设置页窗口坐标：拖动前 ' + JSON.stringify(setPosBefore) + ' → 拖动后 ' + JSON.stringify(setPosAfter) + '\r\n' +
      '设置页拖动过程采样：' + JSON.stringify(setSampled) + '\r\n' +
      '双击结果：第一次 ' + wasMax + ' → ' + maxAfterFirst + '（最大化），第二次 ' + maxAfterFirst + ' → ' + maxAfterSecond + '（还原），均由系统双击触发。\r\n' +
      '同时断言：标题栏计算样式 -webkit-app-region = drag，标题栏内按钮 = no-drag。\r\n');
    if (process.env.PST_RC18_TITLEBAR_ONLY) {
      const failedEarly = checks.filter(c => !c.pass);
      return { pass: failedEarly.length === 0, checks };
    }

    /* ============================================================
       RC18-B. 无左侧竖条 / 首末行圆角
       ============================================================ */
    await apply({ page: 'recent' });
    const barsRecent = await js('window.__pst.leftBarViolations()');
    check(Array.isArray(barsRecent) && barsRecent.length === 0, '最近改动无 border-left / 伪元素竖条', JSON.stringify(barsRecent));
    const radiiRecent = await js('window.__pst.firstLastRowRadii(".page[data-page=recent] .grp-body")');
    check(radiiRecent && radiiRecent.first.tl >= 10 && radiiRecent.first.tr >= 10 && radiiRecent.last.bl >= 10 && radiiRecent.last.br >= 10,
      '最近改动分组首末行自身保留 10px 圆角', JSON.stringify(radiiRecent));
    await hoverSel('.page[data-page="recent"] .grp-body .rrow:first-child');
    const hovFirst = await js('(function(){var e=document.querySelector(".page[data-page=\\"recent\\"] .grp-body .rrow:first-child");var s=getComputedStyle(e);return {tl:parseFloat(s.borderTopLeftRadius),bg:s.backgroundColor};})()');
    check(hovFirst.tl >= 10 && hovFirst.bg !== 'rgba(0, 0, 0, 0)', '首行 hover 圆角不变且背景可见', JSON.stringify(hovFirst));
    await shot('61-hover-首行-浅色.png', { keepMouse: true });
    await hoverSel('.page[data-page="recent"] .grp-body .rrow:last-child');
    const hovLast = await js('(function(){var e=document.querySelector(".page[data-page=\\"recent\\"] .grp-body .rrow:last-child");var s=getComputedStyle(e);return {bl:parseFloat(s.borderBottomLeftRadius),br:parseFloat(s.borderBottomRightRadius),bg:s.backgroundColor};})()');
    check(hovLast.bl >= 10 && hovLast.br >= 10 && hovLast.bg !== 'rgba(0, 0, 0, 0)', '末行 hover 圆角不变且背景可见', JSON.stringify(hovLast));
    await shot('62-hover-末行-浅色.png', { keepMouse: true });
    await apply({ page: 'all', wallMode: 'cards' });
    const cardSel = '.page[data-page="all"] .wcard:not(.is-active)';
    const cardTopBefore = await js('(function(){var e=document.querySelector(' + JSON.stringify(cardSel) + ');return e?e.getBoundingClientRect().top:-1;})()');
    await hoverSel(cardSel);
    const cardHover = await js('(function(){var e=document.querySelector(' + JSON.stringify(cardSel) + ');if(!e)return null;var s=getComputedStyle(e);return {r:parseFloat(s.borderTopLeftRadius),bg:s.backgroundColor,borderW:s.borderTopWidth,borderColor:s.borderTopColor,top:e.getBoundingClientRect().top,transform:s.transform};})()');
    check(!!cardHover && cardHover.r >= 10 && cardHover.borderW === '1px' && Math.abs(cardHover.top - cardTopBefore) < 0.6 && cardHover.transform === 'none',
      '非激活卡片 hover 不位移且 1px 边框完整', JSON.stringify({ before: cardTopBefore, hover: cardHover }));
    await shot('65-hover-卡片-浅色.png', { keepMouse: true });
    await apply({ page: 'all', wallMode: 'list' });
    await clickUi('theme', 'dark');
    await apply({ page: 'recent' });
    await hoverSel('.page[data-page="recent"] .grp-body .rrow:first-child');
    const darkHovFirst = await js('(function(){var e=document.querySelector(".page[data-page=\\"recent\\"] .grp-body .rrow:first-child");var s=getComputedStyle(e);return {tl:parseFloat(s.borderTopLeftRadius),bg:s.backgroundColor};})()');
    check(darkHovFirst.tl >= 10 && darkHovFirst.bg !== 'rgba(0, 0, 0, 0)', '深色首行 hover 圆角不变且背景可见', JSON.stringify(darkHovFirst));
    await shot('63-hover-首行-深色.png', { keepMouse: true });
    await hoverSel('.page[data-page="recent"] .grp-body .rrow:last-child');
    const darkHovLast = await js('(function(){var e=document.querySelector(".page[data-page=\\"recent\\"] .grp-body .rrow:last-child");var s=getComputedStyle(e);return {bl:parseFloat(s.borderBottomLeftRadius),br:parseFloat(s.borderBottomRightRadius),bg:s.backgroundColor};})()');
    check(darkHovLast.bl >= 10 && darkHovLast.br >= 10 && darkHovLast.bg !== 'rgba(0, 0, 0, 0)', '深色末行 hover 圆角不变且背景可见', JSON.stringify(darkHovLast));
    await shot('64-hover-末行-深色.png', { keepMouse: true });
    await apply({ page: 'all', wallMode: 'cards' });
    const darkCardSel = '.page[data-page="all"] .wcard:not(.is-active)';
    const darkCardTopBefore = await js('(function(){var e=document.querySelector(' + JSON.stringify(darkCardSel) + ');return e?e.getBoundingClientRect().top:-1;})()');
    await hoverSel(darkCardSel);
    const darkCardHover = await js('(function(){var e=document.querySelector(' + JSON.stringify(darkCardSel) + ');if(!e)return null;var s=getComputedStyle(e);return {r:parseFloat(s.borderTopLeftRadius),bg:s.backgroundColor,borderW:s.borderTopWidth,borderColor:s.borderTopColor,top:e.getBoundingClientRect().top,transform:s.transform};})()');
    check(!!darkCardHover && darkCardHover.r >= 10 && darkCardHover.bg !== 'rgba(0, 0, 0, 0)' && darkCardHover.borderW === '1px' &&
      Math.abs(darkCardHover.top - darkCardTopBefore) < 0.6 && darkCardHover.transform === 'none',
      '深色非激活卡片 hover 不位移且 1px 边框完整', JSON.stringify({ before: darkCardTopBefore, hover: darkCardHover }));
    await shot('66-hover-卡片-深色.png', { keepMouse: true });

    /* 深色下选中态与 hover 必须可区分：选中底色更亮 + 2px 强调色内描边（首/末行截图）。 */
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'out', detailOutCat: 'all' });
    await sleep(220);
    const darkOutKeys = await js('window.__pst.detailOutputKeys()');
    check(darkOutKeys.length > 1, '深色产出列表至少两行用于选中取证', darkOutKeys.length);
    if (darkOutKeys.length > 1) {
      await apply({ page: 'detail', detailPath: firstPath, detailView: 'out', detailOutCat: 'all', outputSelected: darkOutKeys[0].key });
      await sleep(250);
      const darkSelFirst = await js('(function(){var rows=document.querySelectorAll(".ogrp > .orow");var sel=document.querySelector(".orow[aria-selected=\\"true\\"]");'
        + 'if(!rows.length||!sel)return null;var s=getComputedStyle(sel);return {selFirst:rows[0]===sel,tl:parseFloat(getComputedStyle(rows[0]).borderTopLeftRadius),bl:parseFloat(getComputedStyle(rows[rows.length-1]).borderBottomLeftRadius),bg:s.backgroundColor,shadow:s.boxShadow};})()');
      check(!!darkSelFirst && darkSelFirst.selFirst && darkSelFirst.tl >= 10 && /2px/.test(darkSelFirst.shadow) && darkSelFirst.bg !== darkCardHover.bg,
        '深色选中首行 2px 描边且与 hover 底色可区分', JSON.stringify({ sel: darkSelFirst, hoverBg: darkCardHover.bg }));
      await shot('94-深色-产出-选中首行.png');
      await apply({ page: 'detail', detailPath: firstPath, detailView: 'out', detailOutCat: 'all', outputSelected: darkOutKeys[darkOutKeys.length - 1].key });
      await sleep(250);
      const darkSelLast = await js('(function(){var rows=document.querySelectorAll(".ogrp > .orow");var sel=document.querySelector(".orow[aria-selected=\\"true\\"]");'
        + 'if(!rows.length||!sel)return null;var s=getComputedStyle(sel);return {selLast:rows[rows.length-1]===sel,bl:parseFloat(getComputedStyle(rows[rows.length-1]).borderBottomLeftRadius),br:parseFloat(getComputedStyle(rows[rows.length-1]).borderBottomRightRadius),bg:s.backgroundColor,shadow:s.boxShadow};})()');
      check(!!darkSelLast && darkSelLast.selLast && darkSelLast.bl >= 10 && darkSelLast.br >= 10 && /2px/.test(darkSelLast.shadow) && darkSelLast.bg !== darkCardHover.bg,
        '深色选中末行 2px 描边且与 hover 底色可区分', JSON.stringify({ sel: darkSelLast, hoverBg: darkCardHover.bg }));
      await shot('95-深色-产出-选中末行.png');
    }
    await clickUi('theme', 'light');
    await apply({ page: 'all', wallMode: 'list' });
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng' });
    const barsDetail = await js('window.__pst.leftBarViolations()');
    check(Array.isArray(barsDetail) && barsDetail.length === 0, '详情页无 border-left / 伪元素竖条', JSON.stringify(barsDetail));
    const radiiDetail = await js('window.__pst.firstLastRowRadii(".page-detail .grp-body")');
    check(radiiDetail && radiiDetail.first.tl >= 10 && radiiDetail.last.bl >= 10, '详情分组首末行保留圆角', JSON.stringify(radiiDetail));

    /* ============================================================
       RC18-C. 详情 工程/产出/结构 分段居中（1280 / 1440）
       ============================================================ */
    const segViews = [['eng', '工程'], ['out', '产出'], ['struct', '结构']];
    let segHRef = -1, segWRef = -1;
    for (const [view, label] of segViews) {
      await apply({ page: 'detail', detailPath: firstPath, detailView: view });
      await sleep(220);
      const si = await segInfo();
      check(!!si && si.centerDiff <= 1, label + ' 分段水平居中（1280）', si && JSON.stringify(si));
      check(!!si && si.gap === 24, label + ' 分段与筛选行间距 24px（1280）', si && JSON.stringify({ padTop: si.padTop, gap: si.gap }));
      if (segHRef < 0) { segHRef = si.segH; segWRef = si.segW; }
      check(!!si && si.segH === segHRef && si.segW === segWRef, label + ' 分段位置/高度与其它段一致（1280）', si && JSON.stringify({ h: si.segH, w: si.segW }));
      await shot('67-详情-分段-' + label + '-1280.png');
    }
    try { win.setContentSize(1440, 900); } catch (e) {}
    await sleep(450);
    for (const [view, label] of segViews) {
      await apply({ page: 'detail', detailPath: firstPath, detailView: view });
      await sleep(220);
      const si = await segInfo();
      check(!!si && si.centerDiff <= 1, label + ' 分段水平居中（1440）', si && JSON.stringify(si));
      check(!!si && si.gap === 24, label + ' 分段与筛选行间距 24px（1440）', si && JSON.stringify({ padTop: si.padTop, gap: si.gap }));
      await shot('70-详情-分段-' + label + '-1440.png');
    }
    try { win.setContentSize(1280, 900); } catch (e) {}
    await sleep(400);

    /* ============================================================
       RC18-D. 时间分组折叠 + 按周 / 按月
       ============================================================ */
    await apply({ page: 'recent' });
    check((await js('window.__pst.recentFoldableCount()')) >= 2, '最近改动每个时间分组都可折叠', await js('window.__pst.recentFoldableCount()'));
    const recentTitles0 = await js('window.__pst.recentGroupTitles()');
    check(recentTitles0.length >= 2 && recentTitles0.indexOf('今天') >= 0, '最近改动时间分组标题正确', JSON.stringify(recentTitles0));
    await js('(function(){var h=document.querySelector(".page[data-page=\\"recent\\"] .gh-fold");h.click();return true;})()');
    await sleep(450);
    check((await js('window.__pst.recentCollapsedCount()')) === 1, '点击标题折叠最近改动分组');
    const savedCollapsed = await js('window.__pst.groupCollapsedSaved()');
    check(Array.isArray(savedCollapsed) && savedCollapsed.length >= 1, '折叠状态写入 config', JSON.stringify(savedCollapsed));
    await shot('73-最近改动-时间折叠.png');
    await js('(function(){var h=document.querySelector(".page[data-page=\\"recent\\"] .gh-fold");h.click();return true;})()');
    await sleep(450);
    check((await js('window.__pst.recentCollapsedCount()')) === 0, '再次点击展开最近改动分组');
    await shot('74-最近改动-全部展开.png');
    await apply({ page: 'all' });
    check((await js('window.__pst.wallFoldableCount()')) >= 2, '全部项目时间分组同样可折叠', await js('window.__pst.wallFoldableCount()'));
    await js('(function(){var h=document.querySelector(".page[data-page=\\"all\\"] .gh-fold");h.click();return true;})()');
    await sleep(450);
    check((await js('window.__pst.wallCollapsedCount()')) >= 1, '点击标题折叠全部项目时间分组');
    await shot('75-全部项目-时间折叠.png');
    await js('(function(){var h=document.querySelector(".page[data-page=\\"all\\"] .gh-fold");h.click();return true;})()');
    await sleep(350);

    await clickUi('timeGroup', 'week');
    await apply({ page: 'recent' });
    const weekRecent = await js('window.__pst.recentGroupTitles()');
    check(weekRecent.some(t => /周/.test(t)), '按周分组在最近改动生效', JSON.stringify(weekRecent));
    await shot('77-最近改动-按周.png');
    await apply({ page: 'all' });
    const weekAll = await js('window.__pst.groupTitles(\'.page[data-page="all"]\')');
    check(weekAll.some(t => /周/.test(t)), '按周分组在全部项目生效', JSON.stringify(weekAll));
    await shot('76-全部项目-按周.png');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng', detailKind: 'all', detailQuery: '' });
    const weekDetail = await js('window.__pst.groupTitles(".page-detail")');
    check(weekDetail.length > 0 && weekDetail.some(t => /周/.test(t)), '详情工程按周分组生效', JSON.stringify(weekDetail));
    await shot('92-详情-按周.png');

    await clickUi('timeGroup', 'month');
    await apply({ page: 'recent' });
    const monthRecent = await js('window.__pst.recentGroupTitles()');
    check(monthRecent.some(t => /年/.test(t) && /月/.test(t)), '按月分组在最近改动生效', JSON.stringify(monthRecent));
    await shot('79-最近改动-按月.png');
    await apply({ page: 'all' });
    const monthAll = await js('window.__pst.groupTitles(\'.page[data-page="all"]\')');
    check(monthAll.some(t => /年/.test(t) && /月/.test(t)), '按月分组在全部项目生效', JSON.stringify(monthAll));
    await js('(function(){var h=document.querySelector(".page[data-page=\\"all\\"] .gh-fold");h.click();return true;})()');
    await sleep(400);
    await shot('78-全部项目-按月.png');
    await js('(function(){var h=document.querySelector(".page[data-page=\\"all\\"] .gh-fold");h.click();return true;})()');
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng', detailKind: 'all', detailQuery: '' });
    const monthDetail = await js('window.__pst.groupTitles(".page-detail")');
    check(monthDetail.length > 0 && monthDetail.some(t => /年/.test(t) && /月/.test(t)), '详情工程按月分组生效', JSON.stringify(monthDetail));
    await shot('93-详情-按月.png');
    await clickUi('timeGroup', 'day');

    /* ============================================================
       RC18-E. 标记图标 / 淡底 / 检查器按钮
       ============================================================ */
    const markProj = await js('(async function(){var ps=window.__pst.stateProjects();'
      + 'for(var i=0;i<ps.length;i++){var r=await window.api.getProjectDetail(ps[i].path);if(!r||!r.ok||!r.detail)continue;'
      + 'var eng=r.detail.eng||[];var has=function(m){return eng.some(function(e){return e.mark===m;});};'
      + 'if(has("main")&&has("key")&&has("test")){var m=eng.filter(function(e){return e.mark==="main";})[0];return {path:ps[i].path,key:m.key};}}return null;})()');
    check(!!markProj, '找到同时含主工程 / 重点 / 测试标记的项目', markProj && markProj.path);
    const markPath = markProj ? markProj.path : firstPath;
    await apply({ page: 'detail', detailPath: markPath, detailView: 'eng', detailSelected: markProj && markProj.key });
    await sleep(300);
    const badge = await js('window.__pst.markBadgeInfo(".page-detail .erow.is-main .mark")');
    check(!!badge && badge.w === 26 && badge.h === 26 && badge.svg, '标记为 26px 圆形 SVG 图标', JSON.stringify(badge));
    check(!!badge && contrastRatio(badge.color, badge.bg) >= 3, '主工程图标对比度 ≥ 3', badge && contrastRatio(badge.color, badge.bg).toFixed(2));
    const allMarks = await js('(function(){var out={};["main","key","test","none"].forEach(function(k){var e=document.querySelector(".page-detail .erow.is-"+k+" .mark")||document.querySelector(".page-detail .mark."+k);if(!e)return;out[k]={color:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor,svg:!!e.querySelector("svg")};});return out;})()');
    check(!!allMarks && ['main', 'key', 'test', 'none'].every(k => allMarks[k] && allMarks[k].svg), '标记四态都使用 SVG 图标', JSON.stringify(allMarks));
    check(!!allMarks && ['main', 'key', 'test'].every(k => contrastRatio(allMarks[k].color, allMarks[k].bg) >= 3), '标记三色对比度均 ≥ 3', JSON.stringify(allMarks));
    const tintMain = await js('window.__pst.rowTintInfo(".page-detail .erow.is-main")');
    const tintKey = await js('window.__pst.rowTintInfo(".page-detail .erow.is-key")');
    check(!!tintMain && tintMain.bg !== 'rgba(0, 0, 0, 0)', '主工程行有极淡琥珀底', JSON.stringify(tintMain));
    check(!!tintKey && tintKey.bg !== 'rgba(0, 0, 0, 0)', '重点行有极淡蓝底', JSON.stringify(tintKey));
    const selMainBg = await js('(function(){var e=document.querySelector(".page-detail .erow[aria-selected=\\"true\\"]");return e?getComputedStyle(e).backgroundColor:"";})()');
    const jadeSoft = await js('getComputedStyle(document.documentElement).getPropertyValue("--jade-soft").trim()');
    check(!!selMainBg && selMainBg !== 'rgba(0, 0, 0, 0)', '选中行底色优先于标记底色', selMainBg + ' / ' + jadeSoft);
    const markBtns = await js('window.__pst.markButtonInfo()');
    check(!!markBtns && markBtns.count === 3 && markBtns.hasSvg && /rgb\(255, 255, 255\)/.test(markBtns.fg), '检查器标记为三个图标按钮且选中态白字', JSON.stringify(markBtns));
    await shot('80-标记-四态.png');
    /* 81 单独拍检查器标记按钮 hover 态，避免与 80 同图。 */
    await hoverSel('#inspector .markpick .markbtn[data-mark="key"]');
    await sleep(220);
    const markBtnHover = await js('(function(){var e=document.querySelector(\'#inspector .markpick .markbtn[data-mark="key"]\');if(!e)return null;var s=getComputedStyle(e);return {bg:s.backgroundColor,fg:s.color,border:s.borderTopColor};})()');
    check(!!markBtnHover && markBtnHover.bg !== 'rgba(0, 0, 0, 0)', '检查器标记按钮 hover 态可见', JSON.stringify(markBtnHover));
    await shot('81-标记-检查器.png', { keepMouse: true });
    const md5File = n => crypto.createHash('md5').update(fs.readFileSync(path.join(dir, n))).digest('hex');
    check(md5File('80-标记-四态.png') !== md5File('81-标记-检查器.png'), '80 与 81 截图不再相同',
      md5File('80-标记-四态.png').slice(0, 8) + ' / ' + md5File('81-标记-检查器.png').slice(0, 8));
    await clickUi('theme', 'dark');
    await apply({ page: 'detail', detailPath: markPath, detailView: 'eng', detailSelected: markProj && markProj.key });
    const darkMarks = await js('(function(){var out={};["main","key","test"].forEach(function(k){var e=document.querySelector(".page-detail .erow.is-"+k+" .mark")||document.querySelector(".page-detail .mark."+k);if(!e)return;out[k]={color:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor};});return out;})()');
    check(!!darkMarks && ['main', 'key', 'test'].every(k => darkMarks[k] && contrastRatio(darkMarks[k].color, darkMarks[k].bg) >= 3), '深色下标记三色对比度均 ≥ 3', JSON.stringify(darkMarks));
    const darkBtns = await js('window.__pst.markButtonInfo()');
    check(!!darkBtns && contrastRatio(darkBtns.fg, darkBtns.bg) >= 3, '深色下检查器标记按钮对比度 ≥ 3', darkBtns && contrastRatio(darkBtns.fg, darkBtns.bg).toFixed(2));
    await shot('81-标记-检查器-深色.png');
    await clickUi('theme', 'light');

    /* ============================================================
       RC18-F. 软件与插件：一个软件一行
       ============================================================ */
    await gotoSettings('plugins');
    await sleep(300);
    const pblocks = await js('window.__pst.pluginBlocks()');
    check(pblocks.length >= 3, '软件与插件至少三块', JSON.stringify(pblocks.map(b => b.app)));
    const topsOk = pblocks.every((b, i) => i === 0 || b.t >= pblocks[i - 1].t + pblocks[i - 1].h);
    check(topsOk, '三块纵向排列互不重叠', JSON.stringify(pblocks));
    const widthOk = pblocks.every(b => b.w > 700);
    check(widthOk, '每块占满一行宽度', JSON.stringify(pblocks.map(b => b.w)));
    check(pblocks.every(b => b.bg === 'rgb(255, 255, 255)' && b.borderW === '1px' && b.borderStyle === 'solid' && b.radius === 10),
      '每个软件是独立白底卡片（1px 线 / 10px 圆角）',
      JSON.stringify(pblocks.map(b => ({ app: b.app, bg: b.bg, border: b.borderW + ' ' + b.borderStyle, radius: b.radius }))));
    check(pblocks.every(b => !b.inCard), '插件卡片不再套在同一个大容器内', JSON.stringify(pblocks.map(b => b.inCard)));
    const pGaps = pblocks.slice(1).map((b, i) => b.t - (pblocks[i].t + pblocks[i].h));
    check(pGaps.length >= 2 && pGaps.every(g => Math.abs(g - 12) <= 1), '插件卡片之间间距 12px', JSON.stringify(pGaps));
    await shot('82-插件-纵向-浅色.png');
    await clickUi('theme', 'dark');
    await gotoSettings('plugins');
    await sleep(300);
    const darkBlocks = await js('window.__pst.pluginBlocks()');
    check(darkBlocks.every(b => b.bg === 'rgb(28, 31, 35)' && b.borderW === '1px' && b.borderStyle === 'solid' && b.radius === 10),
      '深色下每个软件为独立深色卡片（1px 线 / 10px 圆角）',
      JSON.stringify(darkBlocks.map(b => ({ app: b.app, bg: b.bg, radius: b.radius }))));
    const darkGaps = darkBlocks.slice(1).map((b, i) => b.t - (darkBlocks[i].t + darkBlocks[i].h));
    check(darkGaps.length >= 2 && darkGaps.every(g => Math.abs(g - 12) <= 1), '深色插件卡片之间间距 12px', JSON.stringify(darkGaps));
    await shot('83-插件-纵向-深色.png');
    try { win.setContentSize(1100, 720); } catch (e) {}
    await sleep(450);
    const narrowBlocks = await js('window.__pst.pluginBlocks()');
    check(narrowBlocks.length >= 3 && narrowBlocks.every(b => b.w > 700), '窄窗口下插件块仍占满一行', JSON.stringify(narrowBlocks.map(b => b.w)));
    check(narrowBlocks.every(b => b.bg === 'rgb(28, 31, 35)' && b.borderW === '1px' && b.radius === 10 && !b.inCard),
      '窄窗口下插件仍是独立卡片', JSON.stringify(narrowBlocks.map(b => ({ bg: b.bg, radius: b.radius, inCard: b.inCard }))));
    const narrowGaps = narrowBlocks.slice(1).map((b, i) => b.t - (narrowBlocks[i].t + narrowBlocks[i].h));
    check(narrowGaps.length >= 2 && narrowGaps.every(g => Math.abs(g - 12) <= 1), '窄窗口插件卡片间距 12px', JSON.stringify(narrowGaps));
    const narrowLay = await layout();
    check(noOverflow(narrowLay), '窄窗口插件页无横向溢出', JSON.stringify(narrowLay));
    await shot('84-插件-纵向-窄窗口.png');
    try { win.setContentSize(1280, 900); } catch (e) {}
    await clickUi('theme', 'light');
    await sleep(400);

    /* ============================================================
       RC18-G. 全部项目页头「默认值」+ 弹窗
       ============================================================ */
    await apply({ page: 'all', wallMode: 'list' });
    check(await js('!!document.querySelector(\'.page[data-page="all"] [data-act="defaults-open"]\')'), '全部项目页头有「默认值」按钮');
    await shot('85-默认值-按钮.png');
    check(await click('[data-act="defaults-open"]'), '点击「默认值」打开弹窗');
    await sleep(300);
    check(await js('window.__pst.defaultsModalOpen()'), '默认值弹窗已打开');
    const defBefore = await js('window.__pst.defaultsModalValues()');
    check(!!defBefore && typeof defBefore.author === 'string', '弹窗读回当前默认值', JSON.stringify(defBefore));
    await shot('86-默认值-弹窗.png');
    /* 取消：改了输入也不落盘 */
    await js('(function(){document.getElementById("set-author").value="取消测试";return true;})()');
    await sleep(120);
    await shot('88-默认值-取消.png');
    await click('[data-act="defaults-cancel"]');
    await sleep(250);
    check(!(await js('window.__pst.defaultsModalOpen()')), '取消关闭默认值弹窗');
    const defAfterCancel = await js('window.__pst.stateDefaults()');
    check(defAfterCancel.defaultAuthor === defBefore.author && defAfterCancel.defaultResolution === defBefore.resolution,
      '取消不写入默认值', JSON.stringify(defAfterCancel));
    /* 空值：输入清空后显示空态，不保存 */
    await click('[data-act="defaults-open"]');
    await sleep(250);
    await js('(function(){document.getElementById("set-author").value="";document.getElementById("set-resolution").value="";return true;})()');
    await sleep(150);
    const defEmpty = await js('window.__pst.defaultsModalValues()');
    check(!!defEmpty && defEmpty.author === '' && defEmpty.resolution === '', '默认值弹窗可显示空值', JSON.stringify(defEmpty));
    await shot('89-默认值-空值.png');
    await click('[data-act="defaults-cancel"]');
    await sleep(200);
    /* 深色 */
    await clickUi('theme', 'dark');
    await apply({ page: 'all', wallMode: 'list' });
    await click('[data-act="defaults-open"]');
    await sleep(250);
    await shot('90-默认值-深色.png');
    await click('[data-act="defaults-cancel"]');
    await sleep(200);
    await clickUi('theme', 'light');
    /* 窄窗口 */
    try { win.setContentSize(1100, 720); } catch (e) {}
    await sleep(400);
    await click('[data-act="defaults-open"]');
    await sleep(250);
    const narrowModal = await js('(function(){var m=document.querySelector("#defaults-modal .modal");if(!m)return null;var r=m.getBoundingClientRect();return {l:Math.round(r.left),t:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom),w:innerWidth,h:innerHeight,docW:document.documentElement.scrollWidth};})()');
    check(!!narrowModal && narrowModal.l >= 0 && narrowModal.r <= narrowModal.w && narrowModal.docW <= narrowModal.w + 1,
      '窄窗口默认值弹窗不溢出', JSON.stringify(narrowModal));
    await shot('91-默认值-窄窗口.png');
    await click('[data-act="defaults-cancel"]');
    try { win.setContentSize(1280, 900); } catch (e) {}
    await sleep(400);
    /* 中文输入法回车确认候选不应保存并关闭 */
    await click('[data-act="defaults-open"]');
    await sleep(250);
    await js('(function(){var e=document.getElementById("set-author");e.focus();e.value="pinyin";'
      + 'e.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:""}));'
      + 'e.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",keyCode:229,which:229,bubbles:true,cancelable:true}));return true;})()');
    await sleep(300);
    check(await js('window.__pst.defaultsModalOpen()'), '输入法回车确认候选不保存弹窗');
    await js('(function(){var e=document.getElementById("set-author");e.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"拼音"}));return true;})()');
    await click('[data-act="defaults-cancel"]');
    await sleep(200);
    await click('[data-act="defaults-open"]');
    await sleep(250);
    await js('(function(){document.getElementById("set-author").value="RC18验收";document.getElementById("set-resolution").value="4K";return true;})()');
    await click('[data-act="defaults-save"]');
    await sleep(900);
    check(!(await js('window.__pst.defaultsModalOpen()')), '保存后弹窗关闭');
    const defState = await js('window.__pst.stateDefaults()');
    check(!!defState && defState.defaultAuthor === 'RC18验收' && defState.defaultResolution === '4K', '默认值保存并读回', JSON.stringify(defState));
    check(await waitJs('!!document.querySelector(".toast")', 4000), '默认值保存后出现提示 toast', await js('(function(){var t=document.querySelector(".toast");return t?t.textContent:"";})()'));
    await click('[data-act="defaults-open"]');
    await sleep(250);
    const defReopen = await js('window.__pst.defaultsModalValues()');
    check(!!defReopen && defReopen.author === 'RC18验收' && defReopen.resolution === '4K', '重新打开弹窗值保持', JSON.stringify(defReopen));
    await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));true');
    await sleep(250);
    check(!(await js('window.__pst.defaultsModalOpen()')), 'Esc 关闭默认值弹窗');
    check(!(await js('!!document.querySelector(\'#settings-shell [data-set="defaults"]\')')), '设置页不再有默认值入口');

    /* ============================================================
       RC18-H. 设置菜单外观单入口
       ============================================================ */
    await gotoSettings('appearance');
    const labels2 = await js('window.__pst.settingsMenuLabels()');
    check(JSON.stringify(labels2) === JSON.stringify(['项目根目录', '软件与插件', '规则模板', '外观', '关于']), '设置菜单最终 5 项', JSON.stringify(labels2));
    await shot('87-设置-外观-单入口.png');
    await clickUi('theme', 'light');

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
    await waitJs('!!document.querySelector(".w-mod")', 6000);
    const wallTimes = await js('(function(){return Array.prototype.map.call(document.querySelectorAll(".w-mod"),function(n){return n.textContent.trim();});})()');
    const wallBad = wallTimes.filter(t => !/^(\d{2}:\d{2}|\d{4}-\d{2}-\d{2}|—)$/.test(t));
    check(wallBad.length === 0, '全部项目时间格式与设置一致', JSON.stringify(wallBad));
    await apply({ page: 'detail', detailPath: firstPath, detailView: 'eng', detailKind: 'all', detailQuery: '' });
    await waitJs('!!document.querySelector(".erow .mod")', 6000);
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

    /* 默认值真正生效：在示例根目录临时建一个「无项目级 defaultAuthor」的项目，用不含作者/分辨率的
       文件名跑一次真实改名，确保作者只能来自全局默认值。临时项目与文件改名后立即整体删除。 */
    const renameProject = process.env.PST_RC18_RENAME_PROJECT || '';
    const renameRel = process.env.PST_RC18_RENAME_RELPATH || '';
    if (renameProject && renameRel) {
      const fixturePath = path.join(renameProject, renameRel);
      let renamedPath = '';
      try {
        fs.mkdirSync(renameProject, { recursive: true });
        fs.writeFileSync(path.join(renameProject, '.project_spec.json'), JSON.stringify({
          projectId: 'P999', startDate: '20261212', clientName: 'RC18', projectName: '默认值验证',
          projectType: '临时验收', resolution: '1080p', filePrefix: 'RC18临时'
        }, null, 2), 'utf8');
        fs.writeFileSync(fixturePath, 'RC18 defaults rename fixture\n', 'utf8');
        const renameSpec = JSON.stringify({ projectPath: renameProject, relPath: renameRel, newContent: '默认值验证' });
        const preview = await js('window.api.previewRename(' + renameSpec + ')');
        check(!!preview && preview.ok && /RC18验收/.test(preview.previewName || ''),
          '保存默认值后改名生成名包含默认制作人', JSON.stringify(preview && { name: preview.previewName, path: preview.previewPath }));
        const renamed = await js('window.api.renameProjectFile(' + renameSpec + ')');
        renamedPath = (renamed && renamed.newPath) || '';
        check(!!renamed && renamed.ok && /RC18验收/.test(renamedPath),
          '默认值实际应用到改名', JSON.stringify(renamed && { path: renamed.newPath }));
        const savedDef = await js('window.__pst.stateDefaults()');
        check(!!savedDef && savedDef.defaultAuthor === 'RC18验收' && savedDef.defaultResolution === '4K',
          '改名后默认作者与分辨率仍为保存值', JSON.stringify(savedDef));
      } finally {
        try { fs.rmSync(renameProject, { recursive: true, force: true }); } catch (e) {}
      }
    } else {
      check(false, '默认值改名验证 fixture 未提供', JSON.stringify({ renameProject, renameRel }));
    }
  } catch (e) {
    check(false, '截图验收执行异常', e && (e.stack || e.message) || e);
  }

  const failed = checks.filter(c => !c.pass);
  const pass = failed.length === 0;
  fs.writeFileSync(path.join(dir, 'rc18-checks.json'), JSON.stringify({ pass, checks, generatedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8');
  console.log('[rc18-shots] RESULT ' + (pass ? 'PASS' : 'FAIL') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
}

module.exports = { runShotCapture };
