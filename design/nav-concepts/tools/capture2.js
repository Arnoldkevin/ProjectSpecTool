'use strict';

/* RC21 第二轮导航概念静态稿截图器（真实 Electron 渲染，非手工拼图）
 * 运行：./app/node_modules/.bin/electron design/nav-concepts/tools/capture2.js
 * 输出：design/nav-concepts/shots/*.png + tools/capture-metrics-2.json
 */

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');

const A2 = 'a2-workbench-top.html';
const C = 'c-project-rail.html';

const SHOT_LIST = [
  // ── 交付截图 ──
  { file: A2, query: 'page=recent&theme=light', w: 1280, h: 800, name: 'a2-recent-light-1280.png' },
  { file: A2, query: 'page=detail&theme=light', w: 1280, h: 800, name: 'a2-detail-light-1280.png' },
  { file: A2, query: 'page=recent&theme=dark', w: 1280, h: 800, name: 'a2-recent-dark-1280.png' },
  { file: A2, query: 'page=recent&theme=light', w: 1100, h: 800, name: 'a2-recent-light-1100.png' },
  { file: C, query: 'page=recent&theme=light', w: 1280, h: 800, name: 'c-recent-light-1280.png' },
  { file: C, query: 'page=detail&theme=light', w: 1280, h: 800, name: 'c-detail-light-1280.png' },
  { file: C, query: 'page=recent&theme=dark', w: 1280, h: 800, name: 'c-recent-dark-1280.png' },
  { file: C, query: 'page=recent&theme=light', w: 1100, h: 800, name: 'c-recent-light-1100.png' },

  // ── 对比 / 自查补充截图 ──
  { file: A2, query: 'page=recent&theme=light&active=all', w: 1280, h: 800, name: 'a2-all-active-light-1280.png' },
  { file: A2, query: 'page=detail&theme=light&active=all', w: 1280, h: 800, name: 'a2-all-from-detail-light-1280.png' },
  { file: A2, query: 'page=recent&theme=light&navstyle=split', w: 1280, h: 800, name: 'a2-recent-split-light-1280.png' },
  { file: A2, query: 'page=recent&theme=dark&navstyle=split', w: 1280, h: 800, name: 'a2-recent-split-dark-1280.png' },
  { file: A2, query: 'page=recent&theme=light&hover=all', w: 1280, h: 800, name: 'a2-hover-summary-light-1280.png' },
  { file: A2, query: 'page=detail&theme=dark', w: 1280, h: 800, name: 'a2-detail-dark-1280.png' },
  { file: C, query: 'page=detail&theme=dark', w: 1280, h: 800, name: 'c-detail-dark-1280.png' },
  { file: C, query: 'page=recent&theme=light&active=detail', w: 1280, h: 800, name: 'c-nav-detail-active-light-1280.png' }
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
    const url = pathToFileURL(path.join(ROOT, s.file)).href + '?' + s.query;
    await win.loadURL(url);
    await sleep(500);
    try {
      await win.webContents.executeJavaScript('document.fonts.ready.then(function(){return true})');
    } catch (e) { /* font readiness is best-effort */ }
    await sleep(350);

    const metrics = await win.webContents.executeJavaScript(`(function(){
      var page = document.documentElement.getAttribute('data-page');
      var theme = document.documentElement.getAttribute('data-theme');
      var navStyle = document.documentElement.getAttribute('data-navstyle');
      var pageEl = document.querySelector('.pageview[data-view="' + page + '"]');
      var titlebar = document.querySelector('.titlebar');
      var nav = document.querySelector('.mainnav');
      var navcell = document.querySelector('.mainnav .navcell.is-active');
      var navCells = document.querySelectorAll('.mainnav .navcell');
      var rail = document.querySelector('.rail');
      var railNav = document.querySelector('.rail .navi.is-active');
      var railActiveBox = railNav ? railNav.getBoundingClientRect() : null;
      var prow = document.querySelector('.rail .prow');
      var prowCurrent = document.querySelector('.rail .prow.is-current');
      var prowCount = document.querySelectorAll('.rail .prow').length;
      var workbar = pageEl ? pageEl.querySelector('.workbar') : null;
      var pagehead = pageEl ? pageEl.querySelector('.pagehead') : null;
      var phead = pageEl ? pageEl.querySelector('.phead') : null;
      var firstContent = workbar || pagehead || phead;
      var phTitle = pageEl ? pageEl.querySelector('.ph-title') : null;
      var chip = pageEl ? pageEl.querySelector('.ph-cur') : null;
      var detailChips = pageEl ? pageEl.querySelector('.phead-chips') : null;
      var rect = function(el){ if(!el) return null; var r = el.getBoundingClientRect(); return {left:+r.left.toFixed(1),top:+r.top.toFixed(1),right:+r.right.toFixed(1),bottom:+r.bottom.toFixed(1),width:+r.width.toFixed(1),height:+r.height.toFixed(1)}; };
      var cs = function(el){ return el ? getComputedStyle(el) : null; };
      var activeCs = cs(navcell);
      var nameCs = navcell ? cs(navcell.querySelector('.nc-name')) : null;
      var sumCs = navcell ? cs(navcell.querySelector('.nc-sum')) : null;
      var numCs = navcell ? cs(navcell.querySelector('.nc-num')) : null;
      var railNavCs = cs(railNav);
      var prowCs = cs(prow);
      var prowCurCs = cs(prowCurrent);
      var prowName = prow ? prow.querySelector('.prow-name .t') : null;

      // 导航带三层文字是否重叠 / 裁切
      var cells = Array.prototype.map.call(navCells, function(c){
        var n = c.querySelector('.nc-num'), nm = c.querySelector('.nc-name'), su = c.querySelector('.nc-sum');
        var rn = n.getBoundingClientRect(), rnm = nm.getBoundingClientRect(), rs = su.getBoundingClientRect();
        return {
          nav: c.getAttribute('data-nav'),
          active: c.classList.contains('is-active'),
          rect: rect(c),
          num: rect(n), name: rect(nm), sum: rect(su),
          overlap: !(rn.bottom <= rnm.top + 0.5 && rnm.bottom <= rs.top + 0.5),
          nameClipped: nm.scrollWidth > nm.clientWidth + 1,
          sumClipped: su.scrollWidth > su.clientWidth + 1
        };
      });

      // 关键文本裁切审计
      var auditSel = '.nc-name,.nc-sum,.prow-name .t,.prow-id,.ph-title,.phead-name,.phead-id,.phead-chips,.workbar,.rail-label';
      var audit = Array.prototype.map.call(document.querySelectorAll(auditSel), function(el){
        return { sel: el.className || el.tagName, text: (el.textContent || '').trim().slice(0, 28),
          cw: el.clientWidth, sw: el.scrollWidth, clipped: el.scrollWidth > el.clientWidth + 1 };
      }).filter(function(x){ return x.clipped; });

      // 竖向分隔条 / 路径行 / 副标题 / 设置抽屉 审计
      var leftBorders = [];
      [navcell, railNav, prowCurrent].forEach(function(el){
        if (!el) return;
        var s = getComputedStyle(el);
        if (parseFloat(s.borderLeftWidth) > 0) leftBorders.push({ cls: el.className, w: s.borderLeftWidth });
      });

      return {
        page: page, theme: theme, navStyle: navStyle,
        viewport: { w: innerWidth, h: innerHeight },
        titlebar: rect(titlebar),
        nav: rect(nav),
        navHeight: nav ? +nav.getBoundingClientRect().height.toFixed(1) : null,
        navCells: cells,
        activeNav: navcell ? {
          nav: navcell.getAttribute('data-nav'),
          rect: rect(navcell),
          bg: activeCs.backgroundColor,
          color: activeCs.color,
          nameColor: nameCs ? nameCs.color : null,
          nameWeight: nameCs ? nameCs.fontWeight : null,
          nameSize: nameCs ? nameCs.fontSize : null,
          numColor: numCs ? numCs.color : null,
          numSize: numCs ? numCs.fontSize : null,
          sumColor: sumCs ? sumCs.color : null,
          sumSize: sumCs ? sumCs.fontSize : null,
          boxShadow: activeCs.boxShadow
        } : null,
        rail: rect(rail),
        railWidth: rail ? +rail.getBoundingClientRect().width.toFixed(1) : null,
        railNavActive: rect(railNav),
        railNavActiveBg: railNavCs ? railNavCs.backgroundColor : null,
        railNavLeftBorder: railNavCs ? railNavCs.borderLeftWidth : null,
        projectRow: rect(prow),
        projectRowHeight: prow ? +prow.getBoundingClientRect().height.toFixed(1) : null,
        projectRowCount: prowCount,
        projectRowNameSize: prowName ? getComputedStyle(prowName).fontSize : null,
        projectRowNameWeight: prowName ? getComputedStyle(prowName).fontWeight : null,
        currentRowBg: prowCurCs ? prowCurCs.backgroundColor : null,
        currentRowLeftBorder: prowCurCs ? prowCurCs.borderLeftWidth : null,
        firstContent: rect(firstContent),
        firstContentTop: firstContent ? +firstContent.getBoundingClientRect().top.toFixed(1) : null,
        visiblePhTitles: pageEl ? pageEl.querySelectorAll('.ph-title').length : 0,
        workbar: rect(workbar),
        pagehead: rect(pagehead),
        phead: rect(phead),
        detailChipsRect: rect(detailChips),
        detailChipsWrapped: detailChips ? detailChips.getBoundingClientRect().height > 24 : null,
        leftBorders: leftBorders,
        pathRows: document.querySelectorAll('.side-root,.side-root-path').length,
        subtitles: document.querySelectorAll('.ph-sub').length,
        settingsDrawer: document.querySelectorAll('.settings-shell:not([hidden]),.settings-drawer,.set-drawer').length,
        clipped: audit,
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
    const entry = { name: s.name, file: s.file, query: s.query, requested: { w: s.w, h: s.h }, captured: size, metrics };
    results.push(entry);
    console.log('[shot]', s.name, size.width + 'x' + size.height,
      'navH=' + (metrics.navHeight == null ? '-' : metrics.navHeight),
      'railW=' + (metrics.railWidth == null ? '-' : metrics.railWidth),
      'rowH=' + (metrics.projectRowHeight == null ? '-' : metrics.projectRowHeight),
      'phTitle=' + metrics.visiblePhTitles,
      'overflow=' + metrics.docOverflow,
      'clipped=' + metrics.clipped.length);
  }

  fs.writeFileSync(path.join(__dirname, 'capture-metrics-2.json'), JSON.stringify(results, null, 2) + '\n', 'utf8');
  console.log('[capture] done ->', SHOTS);
  app.quit();
}).catch(err => {
  console.error(err);
  app.exit(1);
});
