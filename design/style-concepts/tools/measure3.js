'use strict';

/* RC21 第三轮：精确几何测量（列对齐 / 顶栏分组 / 详情 chips）
 * 运行：./app/node_modules/.bin/electron design/style-concepts/tools/measure3.js
 */

const { app, BrowserWindow } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CASES = [
  { file: 'd1-pill-tabs.html', query: 'page=recent&theme=light', w: 1280, h: 800, name: 'D1 recent 1280 top' },
  { file: 'd1-pill-tabs.html', query: 'page=recent&theme=light&nav=side', w: 1280, h: 800, name: 'D1 recent 1280 side' },
  { file: 'd1-pill-tabs.html', query: 'page=detail&theme=light', w: 1280, h: 800, name: 'D1 detail 1280 top' },
  { file: 'd1-pill-tabs.html', query: 'page=detail&theme=light&nav=side', w: 1100, h: 800, name: 'D1 detail 1100 side' },
  { file: 'd2-dark-bar.html', query: 'page=recent&theme=light', w: 1280, h: 800, name: 'D2 recent 1280 top' }
];

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 800, useContentSize: true, show: false, paintWhenInitiallyHidden: true });
  win.setMenuBarVisibility(false);
  for (const c of CASES) {
    win.setContentSize(c.w, c.h);
    await win.loadURL(pathToFileURL(path.join(ROOT, c.file)).href + '?' + c.query);
    await sleep(450);
    try { await win.webContents.executeJavaScript('document.fonts.ready.then(function(){return true})'); } catch (e) { /* best effort */ }
    await sleep(200);

    const data = await win.webContents.executeJavaScript(`(function(){
      var r = function(el){ if(!el) return null; var b = el.getBoundingClientRect();
        return { l:+b.left.toFixed(1), t:+b.top.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; };
      var page = document.documentElement.getAttribute('data-page');
      var pageEl = document.querySelector('.pageview[data-view="' + page + '"]');
      var thead = pageEl.querySelector('.thead');
      var row = pageEl.querySelector('.rrow, .erow');
      var name = pageEl.querySelector('.rname');
      var mark = pageEl.querySelector('.mark');
      var chips = pageEl.querySelector('.phead-chips');
      var chip = pageEl.querySelector('.phead-chip');
      return {
        topbar: r(document.querySelector('.topbar')),
        tbLeft: r(document.querySelector('.tb-left')),
        topnav: r(document.querySelector('.topnav')),
        tbRight: r(document.querySelector('.tb-right')),
        rail: r(document.querySelector('.rail')),
        content: r(pageEl.querySelector('.content')),
        thead: r(thead),
        theadCols: thead ? Array.prototype.map.call(thead.children, function(ch){ return r(ch); }) : [],
        row: r(row),
        rowCols: row ? Array.prototype.map.call(row.children, function(ch){ return r(ch); }) : [],
        mark: r(mark),
        name: r(name),
        chipStrip: r(chips),
        chipFirst: r(chip),
        chipLast: r(pageEl.querySelector('.phead-chip:last-child')),
        chipCount: pageEl.querySelectorAll('.phead-chip').length,
        viewport: { w: innerWidth, h: innerHeight }
      };
    })()`);
    console.log('\n===', c.name, c.w + 'x' + c.h, '===');
    console.log(JSON.stringify(data, null, 2));
  }
  app.quit();
}).catch(err => { console.error(err); app.exit(1); });
