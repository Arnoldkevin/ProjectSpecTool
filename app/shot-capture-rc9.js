'use strict';

/* shot-capture-rc9.js — RC9 设置入口收进主侧栏验收。
 *
 * 由 run-rc9-shots.js 启动真实 Electron：
 *   mode = 'full'      侧栏展开 / 5 个子项 / 选中态 / 右侧无第二列 / 内容宽度 720 /
 *                      子项切换只换右侧内容 / 收起状态 / 切换主导航后收起；
 *   mode = 'remember'  重启后再次进入设置，自动展开到上次分项（默认值）。
 *
 * 截图输出：screenshots/v3.0-rc.9（由 runner 通过 PST_CAPTURE_DIR 指定）。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc9-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async name => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };

  const JADE = 'rgb(15, 118, 110)';
  const JADE_WASH = 'rgb(214, 241, 236)';

  fs.mkdirSync(dir, { recursive: true });
  const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
  check(ready, '界面状态加载完成');
  check((await js('window.__pst.stateVersion()')) === '3.0.0-rc.9', '运行版本为 3.0.0-rc.9', await js('window.__pst.stateVersion()'));

  if (mode === 'remember') {
    /* ---------------- 重启后记住上次分项 ---------------- */
    check((await js('window.__pst.settingsSectionSaved()')) === 'defaults', '重启后配置仍记住上次分项 defaults', await js('window.__pst.settingsSectionSaved()'));
    check((await js('window.__pst.settingsSubnavVisible()')) === false, '启动时（非设置页）侧栏子项收起');
    await click('.navi[data-page="settings"]');
    const opened = await waitJs('!!document.querySelector(".page-settings [data-set-panel=\\"defaults\\"]")', 10000);
    check(opened, '再次进入设置展开到上次分项「默认值」');
    check((await js('window.__pst.settingsExpanded()')) === true, '再次进入设置侧栏自动展开');
    check((await js('window.__pst.settingsSubnavSelected()')) === 'defaults', '侧栏选中项为上次分项 default');
    const rememberGeom = await js('(function(){var p=document.querySelector(".page-settings"),s=document.getElementById("side-subnav");' +
      'if(!p||!s||s.hidden)return null;var pr=p.getBoundingClientRect();return {left:Math.round(pr.left),width:Math.round(pr.width),count:s.querySelectorAll(".subnav-i").length};})()');
    check(!!rememberGeom && rememberGeom.left >= 240 && rememberGeom.left <= 241, '重启后设置内容仍从 240px 侧栏之后开始', rememberGeom && rememberGeom.left);
    check(!!rememberGeom && rememberGeom.count === 5, '重启后侧栏仍为 5 个子项', rememberGeom && rememberGeom.count);
    await shot('04-settings-remembered.png');
    return finish(checks, dir, mode, 'rc9-remember-report.json');
  }

  /* ---------------- 一、进入设置前：子项收起 ---------------- */
  await js('window.__pst.apply({ page: "recent", select: null })');
  await waitJs('!!document.querySelector(".page-recent")', 10000);
  const pageGeom = await js('(function(){var s=document.querySelector(".sidebar"),p=document.querySelector(".page-recent");if(!s||!p)return null;' +
    'var sr=s.getBoundingClientRect(),pr=p.getBoundingClientRect();return {sidebarWidth:Math.round(sr.width),pageLeft:Math.round(pr.left),pageWidth:Math.round(pr.width)};})()');
  check(!!pageGeom && pageGeom.sidebarWidth === 240, '主侧栏宽度 240px', pageGeom && pageGeom.sidebarWidth);
  check((await js('window.__pst.settingsSubnavVisible()')) === false, '非设置页侧栏子项默认收起');
  check((await js('window.__pst.settingsSubnavCount()')) === 0, '侧栏收起时不渲染子项');
  check((await js('document.querySelector(\'.navi[data-page="settings"]\').getAttribute("aria-expanded")')) === 'false', '设置入口 aria-expanded=false');
  const caretBefore = await js('getComputedStyle(document.querySelector(".navi[data-page=\\"settings\\"] .navi-caret")).transform');
  check(caretBefore === 'none' || caretBefore === 'matrix(1, 0, 0, 1, 0, 0)', '收起时设置箭头朝下', caretBefore);

  /* ---------------- 二、展开设置：5 个子项 ---------------- */
  await click('.navi[data-page="settings"]');
  await waitJs('!!document.querySelector(".page-settings .setmain")', 10000);
  check((await js('window.__pst.settingsExpanded()')) === true, '点击设置后侧栏展开');
  check((await js('window.__pst.settingsSubnavVisible()')) === true, '设置子项在侧栏内可见');
  check((await js('window.__pst.settingsSubnavCount()')) === 5, '侧栏展开 5 个子项');
  const labels = await js('window.__pst.settingsSubnavLabels()');
  check(JSON.stringify(labels) === JSON.stringify(['项目根目录', '默认值', '软件与插件', '规则模板', '关于']), '子项顺序正确', labels.join(' / '));
  check((await js('document.querySelector(\'.navi[data-page="settings"]\').getAttribute("aria-expanded")')) === 'true', '设置入口 aria-expanded=true');
  const caretAfter = await (async () => { await sleep(300); return js('getComputedStyle(document.querySelector(".navi[data-page=\\"settings\\"] .navi-caret")).transform'); })();
  check(caretAfter !== 'none' && caretAfter !== 'matrix(1, 0, 0, 1, 0, 0)', '展开时设置箭头旋转', caretAfter);

  const subGeom = await js('(function(){' +
    'var nav=document.querySelector(".navi[data-page=\\"settings\\"]"),s=document.getElementById("side-subnav");' +
    'var b=s.querySelector(".subnav-i"), cs=getComputedStyle(b), bs=getComputedStyle(b,"::before");' +
    'var off=s.querySelector(\'[data-setnav="defaults"]\'), obs=getComputedStyle(off,"::before");' +
    'return {indent:Math.round(b.getBoundingClientRect().left-nav.getBoundingClientRect().left),' +
    'height:Math.round(b.getBoundingClientRect().height),radius:cs.borderRadius,' +
    'barWidth:bs.width,barBg:bs.backgroundColor,offBarWidth:obs.width,offBarBg:obs.backgroundColor};})()');
  check(!!subGeom && subGeom.indent === 16, '子项相对主导航缩进 16px', subGeom && subGeom.indent);
  check(!!subGeom && subGeom.height === 36, '子项高度 36px', subGeom && subGeom.height);
  check(!!subGeom && parseFloat(subGeom.radius) === 8, '子项圆角 8px', subGeom && subGeom.radius);
  check(!!subGeom && (subGeom.offBarWidth === '0px' || subGeom.offBarWidth === 'auto'), '未选中子项没有左侧指示条', subGeom && subGeom.offBarWidth);

  /* ---------------- 三、选中态与右侧布局 ---------------- */
  check((await js('window.__pst.settingsSubnavSelected()')) === 'root', '默认选中「项目根目录」');
  const selStyle = await js('(function(){var b=document.querySelector("#side-subnav .subnav-i.is-on");if(!b)return null;' +
    'var cs=getComputedStyle(b),bs=getComputedStyle(b,"::before");return {bg:cs.backgroundColor,color:cs.color,bar:bs.width,barBg:bs.backgroundColor};})()');
  check(!!selStyle && selStyle.bg === JADE_WASH, '选中子项 Jade Wash 底色', selStyle && selStyle.bg);
  check(!!selStyle && selStyle.color === JADE, '选中子项 Jade 文字', selStyle && selStyle.color);
  check(!!selStyle && selStyle.bar === '3px' && selStyle.barBg === JADE, '选中子项 3px 左侧指示条', selStyle && (selStyle.bar + ' ' + selStyle.barBg));

  const layout = await js('(function(){' +
    'var p=document.querySelector(".page-settings"),m=document.querySelector(".page-settings .setmain");' +
    'if(!p||!m)return null;var pr=p.getBoundingClientRect(),mr=m.getBoundingClientRect();' +
    'return {left:Math.round(pr.left),width:Math.round(pr.width),main:Math.round(mr.width),' +
    'second:document.querySelectorAll(".page-settings .setnav,.page-settings .setwrap").length};})()');
  check(!!layout && layout.left === pageGeom.pageLeft, '设置内容与其它页面同一起点（侧栏之后）', layout && (layout.left + ' / ' + pageGeom.pageLeft));
  check(!!layout && layout.width === pageGeom.pageWidth, '设置内容区宽度与其它页面一致', layout && (layout.width + ' / ' + pageGeom.pageWidth));
  check(!!layout && layout.main <= 720 && layout.main > 0, '表单内容 max-width 720px', layout && layout.main);
  check(!!layout && layout.second === 0, '右侧没有第二列菜单');
  check((await js('window.__pst.settingsHasSecondColumn()')) === false, '设置页不存在 setnav / setwrap 第二列');
  check((await js('!!document.querySelector(".page-settings .card") && !!document.querySelector(\'[data-set-panel="root"]\')')) === true, '设置分项内容保持原样');
  const subtitle = await js('(document.querySelector(".page-settings [data-set-subtitle]")||{}).textContent');
  check(subtitle === '项目根目录', '页面副标题随分项更新', subtitle);
  await shot('01-settings-root.png');

  /* ---------------- 四、子项切换只换右侧内容 ---------------- */
  await js('window.__rc9Page = document.querySelector(".page-settings"); window.__rc9Panel = document.querySelector("[data-set-panel=\\"root\\"]"); true');
  await click('#side-subnav [data-setnav="defaults"]');
  const switched = await waitJs('!!document.querySelector(".page-settings [data-set-panel=\\"defaults\\"]")', 8000);
  check(switched, '切换到「默认值」后右侧内容更新');
  const onlyRight = await js('window.__rc9Page === document.querySelector(".page-settings") && window.__rc9Panel !== document.querySelector("[data-set-panel=\\"defaults\\"]")');
  check(onlyRight, '子项切换不重建整页，仅替换右侧内容');
  check((await js('window.__pst.settingsSubnavSelected()')) === 'defaults', '侧栏选中态切换到「默认值」');
  check((await js('window.__pst.settingsSection()')) === 'defaults', '当前分项状态为 defaults');
  const subtitle2 = await js('(document.querySelector(".page-settings [data-set-subtitle]")||{}).textContent');
  check(subtitle2 === '默认值', '副标题同步为「默认值」', subtitle2);
  check((await js('window.__pst.settingsSubnavCount()')) === 5 && (await js('window.__pst.settingsExpanded()')) === true, '切换分项后侧栏保持展开');
  const cfgPath = process.env.PST_USER_DATA ? path.join(process.env.PST_USER_DATA, 'config.json') : '';
  let cfgJson = null;
  for (let i = 0; i < 20; i++) {
    try { cfgJson = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) {}
    if (cfgJson && cfgJson.settingsSection === 'defaults') break;
    await sleep(100);
  }
  check(!!cfgJson && cfgJson.settingsSection === 'defaults', '上次分项写入用户配置', cfgJson && cfgJson.settingsSection);
  await shot('02-settings-defaults.png');

  /* ---------------- 五、收起与主导航联动 ---------------- */
  await click('.navi[data-page="settings"]');
  await sleep(250);
  check((await js('window.__pst.settingsExpanded()')) === false, '再次点击设置可收起子项');
  check((await js('window.__pst.settingsSubnavVisible()')) === false, '收起后子项不可见');
  check((await js('document.querySelector(\'.navi[data-page="settings"]\').getAttribute("aria-expanded")')) === 'false', '收起后 aria-expanded=false');
  check((await js('window.__pst.pageName()')) === 'settings' && (await js('window.__pst.settingsSection()')) === 'defaults', '收起子项不改变右侧设置内容');
  await shot('03-settings-collapsed.png');

  await js('window.__pst.apply({ page: "settings" })');
  await waitJs('!!document.querySelector("#side-subnav:not([hidden])")', 5000);
  await click('.navi[data-page="all"]');
  const onAll = await waitJs('window.__pst.pageName() === "all"', 8000);
  check(onAll, '点击「全部项目」切换主导航');
  check((await js('window.__pst.settingsExpanded()')) === false && (await js('window.__pst.settingsSubnavVisible()')) === false, '离开设置时子项收起');
  check((await js('document.querySelector(\'.navi[data-page="settings"]\').getAttribute("aria-expanded")')) === 'false', '离开设置后设置入口 aria-expanded=false');

  await click('.navi[data-page="settings"]');
  await waitJs('!!document.querySelector("#side-subnav:not([hidden])")', 5000);
  check((await js('window.__pst.settingsExpanded()')) === true, '再次点设置重新展开');
  check((await js('window.__pst.settingsSubnavSelected()')) === 'defaults', '重新展开仍选中上次分项 defaults');
  check((await js('window.__pst.settingsSubnavCount()')) === 5, '重新展开仍为 5 个子项');

  return finish(checks, dir, mode, 'rc9-shots-report.json');
}

function finish(checks, dir, mode, file) {
  const failed = checks.filter(c => !c.pass);
  console.log('[rc9-shots] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  fs.writeFileSync(path.join(dir, file), JSON.stringify({
    pass: failed.length === 0,
    mode,
    checks,
    finishedAt: new Date().toISOString()
  }, null, 2) + '\n', 'utf8');
}

module.exports = { runShotCapture };
