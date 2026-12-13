'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');

async function snap(win, file, query) {
  await win.loadURL(pathToFileURL(path.join(ROOT, file)).href + '?' + query);
  await new Promise(r => setTimeout(r, 700));
  return win.webContents.executeJavaScript(`(function(){
    function r(el){ if(!el) return null; var b = el.getBoundingClientRect(); return { l:+b.left.toFixed(1), t:+b.top.toFixed(1), r:+b.right.toFixed(1), b:+b.bottom.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; }
    var page = document.documentElement.getAttribute('data-page');
    var pageEl = document.querySelector('.pageview[data-view="' + page + '"]');
    var rows = Array.prototype.map.call(pageEl.querySelectorAll('.rrow'), r);
    var visible = rows.filter(function(x){ return x.t >= 0 && x.b <= innerHeight; }).length;
    var partial = rows.filter(function(x){ return x.t < innerHeight && x.b > innerHeight; }).length;
    var workbar = pageEl.querySelector('.workbar');
    var pagehead = pageEl.querySelector('.pagehead');
    var toolbar = pageEl.querySelector('.toolbar');
    var tChildren = toolbar ? Array.prototype.map.call(toolbar.children, function(el){
      var b = el.getBoundingClientRect();
      return { cls: el.className, l:+b.left.toFixed(1), r:+b.right.toFixed(1), w:+b.width.toFixed(1), t:+b.top.toFixed(1) };
    }) : null;
    var thead = pageEl.querySelector('.thead');
    var nav = document.querySelector('.mainnav');
    var rail = document.querySelector('.rail');
    var prow = document.querySelector('.rail .prow');
    var railList = document.querySelector('.rail-projects');
    return {
      page: page,
      viewport: { w: innerWidth, h: innerHeight },
      navHeight: nav ? +nav.getBoundingClientRect().height.toFixed(1) : null,
      railWidth: rail ? +rail.getBoundingClientRect().width.toFixed(1) : null,
      railListRect: r(railList),
      projectRowHeight: prow ? +prow.getBoundingClientRect().height.toFixed(1) : null,
      workbar: r(workbar), pagehead: r(pagehead), toolbar: r(toolbar), toolbarChildren: tChildren, thead: r(thead),
      firstRowTop: rows.length ? rows[0].t : null,
      fullyVisibleRows: visible, partialRows: partial,
      rowCount: rows.length,
      topClippedTexts: Array.prototype.map.call(document.querySelectorAll('.nc-name,.nc-sum,.prow-name .t,.ph-title,.phead-name,.phead-chip'), function(el){
        return { t: (el.textContent||'').trim().slice(0,20), cw: el.clientWidth, sw: el.scrollWidth, clipped: el.scrollWidth > el.clientWidth + 1 };
      }).filter(function(x){ return x.clipped; })
    };
  })()`);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280, height: 800, useContentSize: true, show: false,
    paintWhenInitiallyHidden: true, webPreferences: { backgroundThrottling: false }
  });
  win.setMenuBarVisibility(false);
  const out = {};
  win.setContentSize(1280, 800);
  out.a2_1280 = await snap(win, 'a2-workbench-top.html', 'page=recent&theme=light');
  win.setContentSize(1100, 800);
  out.a2_1100 = await snap(win, 'a2-workbench-top.html', 'page=recent&theme=light');
  win.setContentSize(1280, 800);
  out.c_1280 = await snap(win, 'c-project-rail.html', 'page=recent&theme=light');
  win.setContentSize(1100, 800);
  out.c_1100 = await snap(win, 'c-project-rail.html', 'page=recent&theme=light');
  win.setContentSize(1280, 800);
  out.a_old_1280 = await snap(win, 'a-top-four-cell.html', 'page=recent&theme=light');
  console.log(JSON.stringify(out, null, 2));
  app.quit();
}).catch(e => { console.error(e); app.exit(1); });
