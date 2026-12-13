'use strict';

/* RC21 第三轮导航/外壳静态稿截图器（真实 Electron 渲染，非手工拼图）
 * 运行：./app/node_modules/.bin/electron design/style-concepts/tools/capture3.js
 * 输出：design/style-concepts/shots/*.png + tools/capture-metrics-3.json
 */

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');

const D1 = 'd1-pill-tabs.html';
const D2 = 'd2-dark-bar.html';

const SHOT_LIST = [
  /* ── 交付截图 1280×800 ── */
  { file: D1, query: 'page=recent&theme=light', w: 1280, h: 800, name: 'd1-recent-light-1280.png' },
  { file: D1, query: 'page=detail&theme=light', w: 1280, h: 800, name: 'd1-detail-light-1280.png' },
  { file: D1, query: 'page=recent&theme=dark', w: 1280, h: 800, name: 'd1-recent-dark-1280.png' },
  { file: D1, query: 'page=recent&theme=light&nav=side', w: 1280, h: 800, name: 'd1-sidebar-recent-light-1280.png' },
  { file: D2, query: 'page=recent&theme=light', w: 1280, h: 800, name: 'd2-recent-light-1280.png' },
  { file: D2, query: 'page=detail&theme=light', w: 1280, h: 800, name: 'd2-detail-light-1280.png' },
  { file: D2, query: 'page=recent&theme=dark', w: 1280, h: 800, name: 'd2-recent-dark-1280.png' },
  { file: D2, query: 'page=recent&theme=light&nav=side', w: 1280, h: 800, name: 'd2-sidebar-recent-light-1280.png' },

  /* ── 交付截图 1100×800 ── */
  { file: D1, query: 'page=recent&theme=light', w: 1100, h: 800, name: 'd1-recent-light-1100.png' },
  { file: D2, query: 'page=recent&theme=light', w: 1100, h: 800, name: 'd2-recent-light-1100.png' },

  /* ── 自查补充（深色详情 / 1100 详情 / 1100 侧栏 / D2 备选激活态） ── */
  { file: D1, query: 'page=detail&theme=dark', w: 1280, h: 800, name: 'd1-detail-dark-1280.png' },
  { file: D2, query: 'page=detail&theme=dark', w: 1280, h: 800, name: 'd2-detail-dark-1280.png' },
  { file: D1, query: 'page=detail&theme=light', w: 1100, h: 800, name: 'd1-detail-light-1100.png' },
  { file: D2, query: 'page=detail&theme=light', w: 1100, h: 800, name: 'd2-detail-light-1100.png' },
  { file: D1, query: 'page=recent&theme=light&nav=side', w: 1100, h: 800, name: 'd1-sidebar-recent-1100.png' },
  { file: D2, query: 'page=recent&theme=light&nav=side', w: 1100, h: 800, name: 'd2-sidebar-recent-1100.png' },
  { file: D1, query: 'page=detail&theme=light&nav=side', w: 1100, h: 800, name: 'd1-sidebar-detail-1100.png' },
  { file: D2, query: 'page=recent&theme=light&navpill=jade', w: 1280, h: 800, name: 'd2-recent-jadepill-light-1280.png' }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');

app.whenReady().then(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const win = new BrowserWindow({
    width: 1280, height: 800, useContentSize: true, show: false,
    paintWhenInitiallyHidden: true, backgroundColor: '#F6F6F7',
    webPreferences: { backgroundThrottling: false }
  });
  win.setMenuBarVisibility(false);

  const results = [];
  for (const s of SHOT_LIST) {
    win.setContentSize(s.w, s.h);
    try { win.setBackgroundColor(s.query.indexOf('theme=dark') >= 0 ? '#111214' : '#F6F6F7'); } catch (e) { /* optional */ }
    const url = pathToFileURL(path.join(ROOT, s.file)).href + '?' + s.query;
    await win.loadURL(url);
    await sleep(450);
    try {
      await win.webContents.executeJavaScript('document.fonts.ready.then(function(){return true})');
    } catch (e) { /* font readiness is best-effort */ }
    await sleep(300);

    const metrics = await win.webContents.executeJavaScript(`(function(){
      var rect = function(el){ if(!el) return null; var r = el.getBoundingClientRect();
        return {left:+r.left.toFixed(1),top:+r.top.toFixed(1),right:+r.right.toFixed(1),bottom:+r.bottom.toFixed(1),width:+r.width.toFixed(1),height:+r.height.toFixed(1)}; };
      var cs = function(el){ return el ? getComputedStyle(el) : null; };
      var visible = function(el){ return !!(el && el.getClientRects().length); };
      var all = function(sel, root){ return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
      var rgb = function(s){ var m = String(s).match(/rgba?\\(([^)]+)\\)/); if(!m) return null;
        var p = m[1].split(',').map(function(x){ return parseFloat(x); });
        return { r:p[0], g:p[1], b:p[2], a:p.length > 3 ? p[3] : 1 }; };
      var lum = function(c){ var f = [c.r, c.g, c.b].map(function(v){ var x = v/255; return x <= 0.04045 ? x/12.92 : Math.pow((x+0.055)/1.055, 2.4); }); return 0.2126*f[0]+0.7152*f[1]+0.0722*f[2]; };
      var contrast = function(fgStr, bgStr){
        var fg = rgb(fgStr), bg = rgb(bgStr);
        if (!fg || !bg) return null;
        var f = fg.a < 1 ? { r: fg.r*fg.a + bg.r*(1-fg.a), g: fg.g*fg.a + bg.g*(1-fg.a), b: fg.b*fg.a + bg.b*(1-fg.a) } : fg;
        var b = bg.a < 1 ? { r: bg.r*255, g: bg.g*255, b: bg.b*255 } : bg;
        var lf = lum(f), lb = lum(b);
        var hi = Math.max(lf, lb), lo = Math.min(lf, lb);
        return +((hi + 0.05) / (lo + 0.05)).toFixed(2);
      };
      var v = function(prop){ return getComputedStyle(document.documentElement).getPropertyValue(prop).trim(); };

      var page = document.documentElement.getAttribute('data-page');
      var theme = document.documentElement.getAttribute('data-theme');
      var navMode = document.documentElement.getAttribute('data-nav');
      var navPillMode = document.documentElement.getAttribute('data-navpill');
      var pageEl = document.querySelector('.pageview[data-view="' + page + '"]');
      var topbar = document.querySelector('.topbar');
      var topnav = document.querySelector('.topnav');
      var navItems = all('.topnav .nav-pill, .topnav .menu-item').filter(visible);
      var activeItem = navItems.filter(function(el){ return el.classList.contains('is-active'); })[0] || null;
      var rail = document.querySelector('.rail');
      var railVisible = visible(rail);
      var railNav = all('.rail .navi').filter(visible);
      var railActive = railNav.filter(function(el){ return el.classList.contains('is-active'); })[0] || null;
      var toggle = document.querySelector('.side-toggle');
      var tbRight = document.querySelector('.tb-right');
      var tbRightRect = rect(tbRight);
      var theadCol2 = pageEl ? pageEl.querySelector('.thead > div:nth-child(2)') : null;
      var firstRowName = pageEl ? pageEl.querySelector('.rrow .rname, .erow .rname') : null;
      var headerAlignDelta = (theadCol2 && firstRowName)
        ? +(firstRowName.getBoundingClientRect().left - theadCol2.getBoundingClientRect().left).toFixed(1) : null;

      var title = pageEl ? pageEl.querySelector(page === 'detail' ? '.phead-name' : '.ph-title') : null;
      var titleRow = pageEl ? pageEl.querySelector(page === 'detail' ? '.phead-main' : '.ph-title-row') : null;
      var firstToolbar = pageEl ? pageEl.querySelector(page === 'detail' ? '.secbar' : '.toolbar') : null;
      var chipsStrip = pageEl ? pageEl.querySelector('.phead-chips') : null;
      var pagehead = pageEl ? pageEl.querySelector(page === 'detail' ? '.phead' : '.pagehead') : null;
      var detailChips = pageEl ? all('.phead-chip', pageEl) : [];
      var pageheadRect = rect(pagehead);
      var titleRect = rect(title);
      var titleRowRect = rect(titleRow);
      var toolbarRect = rect(firstToolbar);
      var chipsRect = rect(chipsStrip);

      var gapTitleToolbar = null;
      if (titleRowRect && toolbarRect) gapTitleToolbar = +(toolbarRect.top - titleRowRect.bottom).toFixed(1);
      var gapTitleChips = null;
      if (page === 'detail' && titleRowRect && chipsRect) gapTitleChips = +(chipsRect.top - titleRowRect.bottom).toFixed(1);
      var gapChipsTabs = null;
      if (page === 'detail' && chipsRect && toolbarRect) gapChipsTabs = +(toolbarRect.top - chipsRect.bottom).toFixed(1);

      var bodyBg = cs(document.body).backgroundColor;
      var cardEl = pageEl ? pageEl.querySelector('.grp-body') : null;
      var cardBg = cardEl ? cs(cardEl).backgroundColor : null;
      var rname = pageEl ? pageEl.querySelector('.rname') : null;
      var rnote = pageEl ? pageEl.querySelector('.rnote') : null;
      var rtime = pageEl ? pageEl.querySelector('.rtime') : null;
      var kind = pageEl ? pageEl.querySelector('.kind') : null;
      var chipCur = pageEl ? pageEl.querySelector('.ph-cur') : null;
      var secondaryCanvasEl = pageEl ? pageEl.querySelector(page === 'detail' ? '.phead-id' : '.grpctl-label') : null;

      var contrastPairs = {
        primaryOnCanvas: title ? contrast(cs(title).color, bodyBg) : null,
        primaryOnCard: rname && cardBg ? contrast(cs(rname).color, cardBg) : null,
        secondaryOnCard: rnote && cardBg ? contrast(cs(rnote).color, cardBg) : null,
        secondaryOnCanvas: secondaryCanvasEl ? contrast(cs(secondaryCanvasEl).color, bodyBg) : null,
        timeOnCard: rtime && cardBg ? contrast(cs(rtime).color, cardBg) : null,
        typeChip: kind ? contrast(cs(kind).color, cs(kind).backgroundColor) : null,
        currentChip: chipCur ? contrast(cs(chipCur).color, cs(chipCur).backgroundColor) : null,
        topbarActive: activeItem ? contrast(cs(activeItem).color, cs(activeItem).backgroundColor) : null,
        topbarInactive: (function(){
          var idle = navItems.filter(function(el){ return !el.classList.contains('is-active'); })[0];
          return idle ? contrast(cs(idle).color, cs(topbar).backgroundColor) : null;
        })()
      };

      var clipSelectors = '.rname,.rnote,.rproj,.rtime,.ph-title,.phead-name,.phead-id,.phead-chip,.kind,.nav-pill,.menu-item,.rail-nav .navi,.update-pill,.grpctl-label,.phead-switch,.phead-switch select,.bt-name,.tb-name';
      var clipped = all(clipSelectors).filter(visible).filter(function(el){
        return el.scrollWidth > el.clientWidth + 1;
      }).map(function(el){
        return { cls: el.className || el.tagName, text: (el.textContent || '').trim().slice(0, 36), cw: el.clientWidth, sw: el.scrollWidth };
      });

      var overflowEls = all('.content,.pagehead,.toolbar,.filterrow,.phead,.phead-main,.phead-chips,.secbar,.thead,.grpctl').filter(visible).filter(function(el){
        return el.scrollWidth > el.clientWidth + 1;
      }).map(function(el){ return { cls: el.className, cw: el.clientWidth, sw: el.scrollWidth }; });

      var leftBorders = [];
      all('.navi,.rrow,.erow,.rproj,.prow').filter(visible).forEach(function(el){
        var s = cs(el);
        if (parseFloat(s.borderLeftWidth) > 0) leftBorders.push({ cls: el.className, w: s.borderLeftWidth, color: s.borderLeftColor });
      });

      var navItemData = navItems.map(function(el){
        var s = cs(el);
        return { text: (el.textContent || '').trim(), rect: rect(el), height: +el.getBoundingClientRect().height.toFixed(1),
          width: +el.getBoundingClientRect().width.toFixed(1), active: el.classList.contains('is-active'),
          bg: s.backgroundColor, color: s.color, fontSize: s.fontSize, fontWeight: s.fontWeight, radius: s.borderRadius };
      });

      var titleCs = title ? cs(title) : null;
      var toggleRect = rect(toggle);

      return {
        page: page, theme: theme, navMode: navMode, navPillMode: navPillMode,
        viewport: { w: innerWidth, h: innerHeight },
        tokens: { canvas: v('--canvas'), surface: v('--surface'), ink: v('--ink'), steel: v('--steel'), muted: v('--muted'), line: v('--line'), accent: v('--accent') },
        bodyBg: bodyBg, cardBg: cardBg, topbarBg: topbar ? cs(topbar).backgroundColor : null,
        topbar: rect(topbar), topbarHeight: topbar ? +topbar.getBoundingClientRect().height.toFixed(1) : null,
        topbarBorderBottom: topbar ? cs(topbar).borderBottomWidth + ' ' + cs(topbar).borderBottomColor : null,
        navWrap: rect(topnav),
        navCenterOffset: topnav && visible(topnav) ? +((topnav.getBoundingClientRect().left + topnav.getBoundingClientRect().width / 2) - innerWidth / 2).toFixed(2) : null,
        navItems: navItemData,
        activeNav: activeItem ? { text: (activeItem.textContent || '').trim(), rect: rect(activeItem), height: +activeItem.getBoundingClientRect().height.toFixed(1), bg: cs(activeItem).backgroundColor, color: cs(activeItem).color, fontSize: cs(activeItem).fontSize, fontWeight: cs(activeItem).fontWeight, radius: cs(activeItem).borderRadius } : null,
        sideToggle: toggle ? { rect: toggleRect, pressed: toggle.getAttribute('aria-pressed'), title: toggle.title } : null,
        tbRight: tbRightRect,
        tbRightGap: tbRightRect ? +(innerWidth - tbRightRect.right).toFixed(1) : null,
        headerAlignDelta: headerAlignDelta,
        rail: railVisible ? { rect: rect(rail), width: +rail.getBoundingClientRect().width.toFixed(1), navItemHeight: railNav[0] ? +railNav[0].getBoundingClientRect().height.toFixed(1) : null, activeBg: railActive ? cs(railActive).backgroundColor : null, activeColor: railActive ? cs(railActive).color : null } : null,
        title: title ? { text: (title.textContent || '').trim(), fontSize: titleCs.fontSize, fontWeight: titleCs.fontWeight, lineHeight: titleCs.lineHeight, color: titleCs.color, rect: titleRect } : null,
        pagehead: pageheadRect,
        toolbar: toolbarRect,
        gapTitleToolbar: gapTitleToolbar,
        gapTitleChips: gapTitleChips,
        gapChipsTabs: gapChipsTabs,
        detailChipsCount: detailChips.length,
        detailChips: chipsRect,
        detailChipsOverflow: chipsStrip ? chipsStrip.scrollWidth > chipsStrip.clientWidth + 1 : null,
        detailTabs: pageEl ? all('.secbar [role="tab"]', pageEl).length : 0,
        firstRow: pageEl ? rect(pageEl.querySelector('.rrow,.erow')) : null,
        rowCount: pageEl ? all('.rrow,.erow', pageEl).length : 0,
        contrast: contrastPairs,
        clipped: clipped,
        overflowEls: overflowEls,
        leftBorders: leftBorders,
        pathRows: all('.side-root,.side-root-path').filter(visible).length,
        subtitles: all('.ph-sub').filter(visible).length,
        fourCellNav: all('.navcell').filter(visible).length,
        settingsDrawer: all('.settings-shell:not([hidden]),.settings-drawer,.set-drawer').filter(visible).length,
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
    results.push({ name: s.name, file: s.file, query: s.query, requested: { w: s.w, h: s.h }, captured: size, metrics });
    console.log('[shot]', s.name, size.width + 'x' + size.height,
      'bar=' + (metrics.topbarHeight == null ? '-' : metrics.topbarHeight),
      'title=' + (metrics.title ? metrics.title.fontSize + '/' + metrics.title.fontWeight : '-'),
      'gap=' + (metrics.page === 'detail' ? metrics.gapTitleChips + '+' + metrics.gapChipsTabs : metrics.gapTitleToolbar),
      'chips=' + metrics.detailChipsCount,
      'rail=' + (metrics.rail ? metrics.rail.width : '-'),
      'overflow=' + metrics.docOverflow,
      'clipped=' + metrics.clipped.length);
  }

  fs.writeFileSync(path.join(__dirname, 'capture-metrics-3.json'), JSON.stringify(results, null, 2) + '\n', 'utf8');
  console.log('[capture] done ->', SHOTS);
  app.quit();
}).catch(err => {
  console.error(err);
  app.exit(1);
});
