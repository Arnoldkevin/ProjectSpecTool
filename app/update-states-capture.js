'use strict';

/* update-states-capture.js — 更新四态标题栏证据截图（注入状态，不发真实网络请求）
 *
 * 由 main.js 的 runCapture 在 PST_UPDATE_STATES_CAPTURE 模式下调用。
 * 通过渲染进程已有的注入接口 window.__pst.setUpdateState() 依次切换：
 *   1) 无更新（up-to-date）——标题栏不显示更新胶囊
 *   2) 发现新版本（available）——琥珀胶囊「发现新版本 vX」
 *   3) 下载中（downloading）——「正在下载更新 N%」
 *   4) 已下载（downloaded）——「更新已下载，重启安装」
 *
 * 更新状态由注入产生，不访问 GitHub、不读取 latest.yml、不下载安装包。
 * 同时校验 .tb-update[hidden] 的隐藏规则：无更新时计算样式必须是 display:none。
 */

const fs = require('fs');
const path = require('path');

async function runUpdateStateCapture({ win, dir }) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[update-states] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const js = (code) => win.webContents.executeJavaScript(code);
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 15000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(120);
    }
    return false;
  };
  const shot = async (name) => {
    await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const badge = () => js('(function(){var e=document.getElementById("tb-update");if(!e)return null;'
    + 'var cs=getComputedStyle(e);var r=e.getBoundingClientRect();var d=e.querySelector(".update-dot");'
    + 'return {hidden:!!e.hidden,display:cs.display,visibility:cs.visibility,'
    + 'width:Math.round(r.width),height:Math.round(r.height),border:cs.borderTopColor,'
    + 'text:(e.textContent||"").trim(),bg:cs.backgroundColor,color:cs.color,'
    + 'dot:!!d,dotBg:d?getComputedStyle(d).backgroundColor:""};})()');
  const setState = async (u) => {
    await js('window.__pst.setUpdateState(' + JSON.stringify(u) + ')');
    await sleep(220);
  };
  const lastCheckedLabel = '2026-12-13 10:24:36';
  const currentVersion = await js('window.__pst.stateVersion()');
  const nextVersion = '3.0.0-rc.23';
  const base = {
    currentVersion,
    latestVersion: currentVersion,
    lastCheckedAt: '2026-12-13T02:24:36.000Z',
    lastCheckedLabel,
    error: '',
    progress: 0,
    releaseNotes: '',
    feed: 'github',
    feedLabel: 'GitHub · Arnoldkevin/ProjectSpecTool',
    canCheck: true,
    canDownload: false
  };
  const state = (patch) => Object.assign({}, base, patch);

  fs.mkdirSync(dir, { recursive: true });
  try { win.setContentSize(1440, 900); } catch (e) {}
  await sleep(450);

  try {
    const ready = await waitJs('!!window.__pst && window.__pst.hasState()', 25000);
    check(ready, '界面状态加载完成');
    check(currentVersion === '3.0.0-rc.22', '运行版本为 3.0.0-rc.22', currentVersion);
    await js('window.__pst.apply({ page: "recent" })');
    await waitJs('!!document.querySelector(".page[data-page=\\"recent\\"]")', 10000);

    /* ---------------- 1 无更新：胶囊必须真正隐藏 ---------------- */
    await setState(state({ status: 'up-to-date' }));
    let b = await badge();
    check(!!b && b.hidden === true, '无更新时 tb-update 带 hidden 属性', b && JSON.stringify(b));
    check(!!b && b.display === 'none', '无更新时胶囊计算样式 display:none（修复点）', b && b.display);
    check(!!b && b.width === 0 && b.height === 0, '无更新时胶囊不占布局空间', b && (b.width + 'x' + b.height));
    check(!!b && b.text === '', '无更新时胶囊无文字', b && JSON.stringify(b.text));
    await shot('01-无更新.png');

    /* 其它非提示态同样不显示胶囊 */
    for (const status of ['idle', 'checking', 'error']) {
      await setState(state({ status, error: status === 'error' ? '无法连接更新源，请检查网络后重试' : '' }));
      const b2 = await badge();
      check(!!b2 && b2.display === 'none', status + ' 状态不显示胶囊', b2 && b2.display);
    }

    /* ---------------- 2 发现新版本：琥珀胶囊 ---------------- */
    await setState(state({ status: 'available', latestVersion: nextVersion, canDownload: true }));
    b = await badge();
    check(!!b && b.hidden === false, '发现新版本时胶囊显示', b && JSON.stringify(b));
    check(!!b && b.display !== 'none', '发现新版本时胶囊可见（flex 项按 flex 布局）', b && b.display);
    check(!!b && b.text === '发现新版本 v' + nextVersion, '胶囊文字为「发现新版本 v' + nextVersion + '」', b && b.text);
    check(!!b && b.bg === 'rgb(255, 255, 255)' && b.border === 'rgb(229, 230, 232)', '胶囊为白底 + 1px #E5E6E8 描边', b && (b.bg + ' / ' + b.border));
    check(!!b && b.dot && b.dotBg === 'rgb(199, 122, 18)', '胶囊带琥珀圆点 #C77A12', b && (b.dot + ' / ' + b.dotBg));
    check(!!b && b.height === 26, '胶囊高 26px', b && b.height);
    await shot('02-发现新版本.png');

    /* ---------------- 3 下载中 ---------------- */
    await setState(state({ status: 'downloading', latestVersion: nextVersion, progress: 42 }));
    b = await badge();
    check(!!b && b.display !== 'none', '下载中胶囊显示', b && b.display);
    check(!!b && b.text === '正在下载更新 42%', '胶囊文字为「正在下载更新 42%」', b && b.text);
    await shot('03-下载中.png');

    /* ---------------- 4 已下载 ---------------- */
    await setState(state({ status: 'downloaded', latestVersion: nextVersion, progress: 100 }));
    b = await badge();
    check(!!b && b.display !== 'none', '已下载胶囊显示', b && b.display);
    check(!!b && b.text === '更新已下载，重启安装', '胶囊文字为「更新已下载，重启安装」', b && b.text);
    await shot('04-已下载.png');

    /* 复原，避免影响后续界面 */
    await setState(state({ status: 'up-to-date' }));

    const files = fs.readdirSync(dir).filter((n) => /^\d{2}-.*\.png$/.test(n)).sort();
    check(files.length === 4, '输出 4 张更新状态截图', files.length);
  } catch (e) {
    check(false, '更新状态截图执行异常', e && e.message || e);
  }

  const failed = checks.filter((c) => !c.pass);
  console.log('[update-states] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, 'update-states-checks.json'), JSON.stringify({
      pass: failed.length === 0,
      currentVersion,
      nextVersion,
      injected: true,
      network: 'none',
      checks,
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
  global.__updateStatesResult = { checks, pass: failed.length === 0 };
  return global.__updateStatesResult;
}

module.exports = { runUpdateStateCapture };
