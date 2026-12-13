'use strict';

/* RC21 导航概念静态稿截图器（真实 Electron 渲染，非手工拼图）
 * 运行：./app/node_modules/.bin/electron design/nav-concepts/tools/capture.js
 * 输出：design/nav-concepts/shots/*.png + tools/capture-metrics.json
 */

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');

const SHOT_LIST = [
  { file: 'a-top-four-cell.html', page: 'recent', theme: 'light', w: 1280, h: 800, name: 'a-recent-light-1280.png' },
  { file: 'a-top-four-cell.html', page: 'recent', theme: 'dark', w: 1280, h: 800, name: 'a-recent-dark-1280.png' },
  { file: 'a-top-four-cell.html', page: 'detail', theme: 'light', w: 1280, h: 800, name: 'a-detail-light-1280.png' },
  { file: 'a-top-four-cell.html', page: 'recent', theme: 'light', w: 1100, h: 800, name: 'a-recent-light-1100.png' },
  { file: 'b-titlebar-tabs.html', page: 'recent', theme: 'light', w: 1280, h: 800, name: 'b-recent-light-1280.png' },
  { file: 'b-titlebar-tabs.html', page: 'recent', theme: 'dark', w: 1280, h: 800, name: 'b-recent-dark-1280.png' },
  { file: 'b-titlebar-tabs.html', page: 'detail', theme: 'light', w: 1280, h: 800, name: 'b-detail-light-1280.png' },
  { file: 'b-titlebar-tabs.html', page: 'recent', theme: 'light', w: 1100, h: 800, name: 'b-recent-light-1100.png' }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');

app.whenReady().then(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const win = new BrowserWindow({
    width: 1280, height: 800, useContentSize: true, show: false,
    paintWhenInitiallyHidden: true, backgroundColor: '#F5F5F2',
    webPreferences: { backgroundThrottling: false }
  });
  win.setMenuBarVisibility(false);

  const results = [];
  for (const s of SHOT_LIST) {
    win.setContentSize(s.w, s.h);
    const url = pathToFileURL(path.join(ROOT, s.file)).href + '?page=' + s.page + '&theme=' + s.theme;
    await win.loadURL(url);
    await sleep(500);
    try {
      await win.webContents.executeJavaScript('document.fonts.ready.then(function(){return true})');
    } catch (e) { /* font readiness is best-effort */ }
    await sleep(350);

    const metrics = await win.webContents.executeJavaScript(`(function(){
      var page = document.documentElement.getAttribute('data-page');
      var theme = document.documentElement.getAttribute('data-theme');
      var nav = document.querySelector('.mainnav');
      var tabs = document.querySelector('.tb-tabs');
      var lastTab = document.querySelector('.tb-tab[data-nav="detail"]');
      var gear = document.querySelector('.tb-gear');
      var titlebar = document.querySelector('.titlebar');
      var activeCell = document.querySelector('.navcell[data-nav="' + page + '"]');
      var activeTab = document.querySelector('.tb-tab[data-nav="' + page + '"]');
      var appbody = document.querySelector('.appbody');
      var scroll = document.querySelector('.pageview[data-view="' + page + '"] .scroll, .pageview[data-view="' + page + '"] .pagebody');
      var rect = function(el){ if(!el) return null; var r = el.getBoundingClientRect(); return {left:+r.left.toFixed(1),top:+r.top.toFixed(1),right:+r.right.toFixed(1),bottom:+r.bottom.toFixed(1),width:+r.width.toFixed(1),height:+r.height.toFixed(1)}; };
      var cs = activeCell ? getComputedStyle(activeCell) : (activeTab ? getComputedStyle(activeTab) : null);
      return {
        page: page, theme: theme,
        viewport: { w: innerWidth, h: innerHeight },
        titlebar: rect(titlebar),
        nav: rect(nav),
        navCells: nav ? Array.prototype.map.call(nav.querySelectorAll('.navcell'), function(c){ return rect(c); }) : null,
        tabs: rect(tabs),
        tabsScrollWidth: tabs ? tabs.scrollWidth : null,
        tabsClientWidth: tabs ? tabs.clientWidth : null,
        titlebarScrollWidth: titlebar ? titlebar.scrollWidth : null,
        titlebarClientWidth: titlebar ? titlebar.clientWidth : null,
        lastTab: rect(lastTab),
        gear: rect(gear),
        dragGap: (lastTab && gear) ? +(gear.getBoundingClientRect().left - lastTab.getBoundingClientRect().right).toFixed(1) : null,
        activeBg: cs ? cs.backgroundColor : null,
        activeColor: cs ? cs.color : null,
        activeShadow: cs ? cs.boxShadow : null,
        content: rect(appbody),
        scroll: rect(scroll),
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        docOverflow: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth,
        fonts: {
          geist: document.fonts.check('13px Geist', 'P2026-018'),
          noto: document.fonts.check('13px "Noto Sans SC"', '最近改动品牌片头春季战役'),
          mono: document.fonts.check('11px "Geist Mono"', '01'),
          status: document.fonts.status
        }
      };
    })()`);

    const img = await win.webContents.capturePage();
    const size = img.getSize();
    fs.writeFileSync(path.join(SHOTS, s.name), img.toPNG());
    const entry = { name: s.name, file: s.file, requested: { w: s.w, h: s.h }, captured: size, metrics };
    results.push(entry);
    console.log('[shot]', s.name, size.width + 'x' + size.height,
      'navH=' + (metrics.nav ? metrics.nav.height : '-'),
      'tabs=' + (metrics.tabs ? metrics.tabs.width : '-'),
      'overflow=' + metrics.docOverflow,
      'fonts=' + JSON.stringify(metrics.fonts));
  }

  fs.writeFileSync(path.join(__dirname, 'capture-metrics.json'), JSON.stringify(results, null, 2) + '\n', 'utf8');
  console.log('[capture] done ->', SHOTS);
  app.quit();
}).catch(err => {
  console.error(err);
  app.exit(1);
});
