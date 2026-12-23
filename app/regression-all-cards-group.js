'use strict';

/* regression-all-cards-group.js — 全部项目「卡片模式 + 分组调整」真实 Electron 回归
 *
 * 由 main.js 的 runCapture 在 PST_CARDS_GROUP_REG 模式下调用
 *（见 scripts/run-cards-group-regression.js，只使用临时 userData + 临时项目根）：
 *   write    示例项目（今天/昨天/本周/更早各 2 个）：
 *            默认卡片（RC39 Step 4）→ 手动切列表（列表基准 + 写入 wallMode=list）→ 切卡片（组头 + 分组网格）→
 *            卡片内真实点击 按周 / 按月 / 相对 → 卡片内真实点击组头折叠 / 展开 → 切列表同步 → 回卡片 →
 *            收尾「按月 + 折叠本月」→ 切列表收尾（验证手动选择列表持久化）
 *   persist  复用 write 的 userData 重启：恢复手动选择的列表（非默认卡片）+ 按月 + 折叠 →
 *            切卡片仍折叠 → 展开 → 卡片内改按周 / 相对 → 列表同步 → 回卡片收尾按月
 */

const fs = require('fs');
const path = require('path');

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function monthKeyOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }

/* Item 21：工程时间文案期望（与主进程 fmtRelative / 渲染层 relFromMs 同一规则）。 */
function startOfDayLocal(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function hmOfLocal(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function dayBucketLocal(ms, now) {
  const today = startOfDayLocal(now == null ? Date.now() : now);
  const mday = startOfDayLocal(Number(ms) || 0);
  if (mday >= today) return 'today';
  if (mday >= today - 86400000) return 'yesterday';
  return 'earlier';
}
function relExpect(ms, now) {
  const t = Number(ms) || 0;
  if (!isFinite(t) || t <= 0) return '—';
  const ref = now == null ? Date.now() : now;
  const d = new Date(t);
  const bucket = dayBucketLocal(t, ref);
  if (bucket === 'today') return '今天 ' + hmOfLocal(d);
  if (bucket === 'yesterday') return '昨天 ' + hmOfLocal(d);
  if (d.getFullYear() === new Date(ref).getFullYear()) return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hmOfLocal(d);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function fullExpect(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
    pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

async function runRegression(ctx) {
  const win = ctx.win;
  const dir = ctx.dir;
  const mode = String(process.env.PST_CARDS_GROUP_REG || 'write');
  /* 固定测试时钟到 2026-12-20 18:00（周日）：示例项目 freshen 后的 今天/昨天/本周/更早 与 本月/上月
     期望不随真实星期和日期漂移（自然日分组在周一/周二无法同时出现 今天/昨天/本周 三组）。
     仅替换本测试进程与渲染页的 Date，结束前恢复，不改系统时间与生产代码。 */
  const RealDate = Date;
  const FIXED_NOW_MS = new RealDate(2026, 11, 20, 18, 0, 0).getTime();
  class FixedDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(FIXED_NOW_MS); else super(...args); }
    static now() { return FIXED_NOW_MS; }
  }
  global.Date = FixedDate;
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[cards-group] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const js = code => win.webContents.executeJavaScript(code);
  try {
    await js('(function(){var R=Date,FIXED=' + FIXED_NOW_MS + ';class D extends R{constructor(){var a=Array.prototype.slice.call(arguments);if(!a.length)super(FIXED);else super(...a);}static now(){return FIXED;}}window.Date=D;})()');
  } catch (e) {}
  const waitFor = async (fn, timeout, interval) => {
    const end = RealDate.now() + (timeout || 12000);
    while (RealDate.now() < end) {
      try { const v = await fn(); if (v) return v; } catch (e) {}
      await sleep(interval || 120);
    }
    return false;
  };
  const waitJs = (expr, timeout) => waitFor(() => js(expr), timeout);

  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const rectOf = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:r.width,h:r.height};})()');

  /* 真实鼠标点击（走 Chromium 命中测试，可暴露浮层遮挡等 DOM click 测不出的问题）。 */
  const realClick = async sel => {
    const r = await rectOf(sel);
    if (!r || r.w <= 0 || r.h <= 0) return { ok: false, why: 'missing', rect: r };
    const x = Math.round(r.x), y = Math.round(r.y);
    const hit = await js('(function(){var e=document.elementFromPoint(' + x + ',' + y + ');if(!e)return "";var ui=e.closest("[data-ui]");var seg=e.closest("[data-seg]");var fold=e.closest("[data-fold-group]");return e.tagName+"."+String(e.className||"")+"|"+(ui?ui.getAttribute("data-ui")+":"+ui.getAttribute("data-val"):"")+"|"+(seg?seg.getAttribute("data-seg")+":"+seg.getAttribute("data-val"):"")+"|"+(fold?fold.getAttribute("data-fold-group"):"");})()');
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x, y }); } catch (e) {}
    await sleep(40);
    try { win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); } catch (e) {}
    await sleep(30);
    try { win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); } catch (e) {}
    await sleep(140);
    return { ok: true, x, y, hit };
  };

  const shot = async name => {
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(260);
    const img = await win.webContents.capturePage();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), img.toPNG());
  };

  const readCfg = () => { try { return ctx.readConfig(); } catch (e) { return null; } };
  const cfgUi = () => {
    const c = readCfg();
    return c && c.ui ? { timeGroup: c.ui.timeGroup, explicit: c.ui.timeGroupExplicit === true } : null;
  };
  const cfgCollapsed = () => {
    const c = readCfg();
    return c && Array.isArray(c.wallCollapsedMonths) ? c.wallCollapsedMonths.slice() : [];
  };
  const cfgWallMode = () => { const c = readCfg(); return c && c.wallMode ? c.wallMode : ''; };

  /* 页面状态采集（列表 / 卡片通用）：组头、卡片、折叠、角标、控件、溢出。 */
  const groupState = () => js('(function(){' +
    'var page=document.querySelector(".page[data-page=\\"all\\"]");' +
    'if(!page)return null;' +
    'var btn=page.querySelector(".all-toolbar .grpctl .seg button[aria-pressed=\\"true\\"]");' +
    'var groups=Array.prototype.map.call(page.querySelectorAll(".wall-group"),function(sec){' +
      'var head=sec.querySelector(".gh");' +
      'var collapse=sec.querySelector(".grp-collapse");' +
      'var cards=Array.prototype.slice.call(sec.querySelectorAll(".wcard"));' +
      'var rows=sec.querySelectorAll(".wrow");' +
      'var hr=head?head.getBoundingClientRect():null;' +
      'return {key:sec.getAttribute("data-group")||"",' +
        'title:head&&head.querySelector(".gh-t")?head.querySelector(".gh-t").textContent.trim():"",' +
        'count:head&&head.querySelector(".gh-count")?head.querySelector(".gh-count").textContent.trim():"",' +
        'cards:cards.length,rows:rows.length,' +
        'collapsed:sec.classList.contains("is-collapsed"),' +
        'ariaExpanded:head?head.getAttribute("aria-expanded"):"",' +
        'arrow:head&&head.querySelector(".gh-arrow")?head.querySelector(".gh-arrow").textContent.trim():"",' +
        'collapseH:collapse?Math.round(collapse.getBoundingClientRect().height):0,' +
        'headH:hr?Math.round(hr.height):0,' +
        'cardIds:cards.map(function(c){return c.dataset.proj||"";}),' +
        'cardTimes:cards.map(function(c){var t=c.querySelector(".wcard-time");return t?t.textContent.trim():"";})};' +
    '});' +
    'var cards=Array.prototype.map.call(page.querySelectorAll(".wcard"),function(c){' +
      'var t=c.querySelector(".wcard-time");var tr=t?t.getBoundingClientRect():null;var rect=c.getBoundingClientRect();' +
      'var sec=c.closest(".wall-group");var cv=c.querySelector(".wcard-cover");' +
      'var mt=c.querySelector(".wcard-meta .time");var mr=mt?mt.getBoundingClientRect():null;' +
      'return {id:c.dataset.proj||"",group:sec?sec.getAttribute("data-group"):"",' +
        'groupTitle:sec&&sec.querySelector(".gh-t")?sec.querySelector(".gh-t").textContent.trim():"",' +
        'time:t?t.textContent.trim():"",timeW:tr?Math.round(tr.width):0,' +
        'timeClip:!!(t&&(t.scrollWidth>t.clientWidth+1||t.clientWidth<6)),' +
        'metaText:mt?mt.textContent.replace(/\\s+/g," ").trim():"",metaTitle:mt?mt.getAttribute("title")||"":"",' +
        'metaW:mr?Math.round(mr.width):0,metaH:mr?Math.round(mr.height):0,' +
        'metaClip:!!(mt&&(mt.scrollWidth>mt.clientWidth+1||mt.clientWidth<6)),' +
        'metaInside:!!(mt&&mr&&mr.left>=rect.left-1&&mr.right<=rect.right+1&&mr.top>=rect.top-1&&mr.bottom<=rect.bottom+1),' +
        'w:Math.round(rect.width),h:Math.round(rect.height),' +
        'coverH:cv?Math.round(cv.getBoundingClientRect().height):0};' +
    '});' +
    'var rowTimes=Array.prototype.map.call(page.querySelectorAll(".wrow"),function(r){' +
      'var t=r.querySelector(".w-mod");var rr=r.getBoundingClientRect();var tr=t?t.getBoundingClientRect():null;' +
      'return {id:r.dataset.proj||"",text:t?t.textContent.replace(/\\s+/g," ").trim():"",title:t?t.getAttribute("title")||"":"",' +
        'w:tr?Math.round(tr.width):0,clip:!!(t&&(t.scrollWidth>t.clientWidth+1||t.clientWidth<6)),' +
        'inside:!!(t&&tr&&tr.left>=rr.left-1&&tr.right<=rr.right+1&&tr.top>=rr.top-1&&tr.bottom<=rr.bottom+1)};' +
    '});' +
    'var tb=page.querySelector(".all-toolbar");' +
    'var scroll=page.querySelector(".scroll");' +
    'return {' +
      'groupBtn:btn?btn.textContent.trim():"",groupVal:btn?btn.getAttribute("data-val"):"",' +
      'groupPills:Array.prototype.map.call(page.querySelectorAll(".all-toolbar [data-ui=\\"timeGroup\\"]"),function(b){' +
        'var r=b.getBoundingClientRect();' +
        'return {val:b.dataset.val||"",text:b.textContent.trim(),pressed:b.getAttribute("aria-pressed"),' +
          'x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)};' +
      '}),' +
      'segButtons:Array.prototype.map.call(page.querySelectorAll(".all-toolbar .seg button"),function(b){' +
        'return {seg:b.dataset.seg||"",ui:b.dataset.ui||"",val:b.dataset.val||"",pressed:b.getAttribute("aria-pressed")};' +
      '}),' +
      'cardsMode:!!page.querySelector(".wall-cards"),listMode:!!page.querySelector(".wrow"),' +
      'cardCount:cards.length,cards:cards,groups:groups,rowTimes:rowTimes,' +
      'groupTitles:groups.map(function(g){return g.title;}),' +
      'overflowX:scroll?scroll.scrollWidth>scroll.clientWidth+2:null,' +
      'scrollW:scroll?{clientWidth:scroll.clientWidth,scrollWidth:scroll.scrollWidth}:null' +
    '};' +
  '})()');

  /* 不等待 requestAnimationFrame 的页面切换：apply() 在 render() 之后才等两帧，
     后台/遮挡窗口里 rAF 可能被 Chromium 暂停，这里只触发同步 render 再靠 DOM 条件等待。 */
  const fireApply = async spec => {
    await js('void window.__pst.apply(' + JSON.stringify(spec) + ')');
    await sleep(160);
  };

  const reportName = 'cards-group-' + mode + '.json';
  const writeReport = (extra) => {
    const failed = checks.filter(c => !c.pass);
    const report = Object.assign({
      pass: failed.length === 0,
      mode,
      total: checks.length,
      passed: checks.length - failed.length,
      failed: failed.map(c => c.name + ' :: ' + c.detail),
      checks,
      finishedAt: new RealDate().toISOString()
    }, extra || {});
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  };

  /** 分组断言：期望每组标题与卡片数；角标按分组方式校验。 */
  const checkGroups = (st, label, opt) => {
    const groups = st ? st.groups : [];
    const titles = st ? st.groupTitles : [];
    check(!!st && groups.length === opt.titles.length,
      label + '：分组数量 ' + opt.titles.length, JSON.stringify({ got: titles }));
    check(!!st && opt.titles.every((t, i) => titles[i] === t),
      label + '：组头标题依次为 ' + opt.titles.join(' / '), JSON.stringify(titles));
    check(!!st && groups.every((g, i) => g.cards === opt.cards[i] && g.count === opt.cards[i] + ' 个项目'),
      label + '：各组卡片数与组头数量一致', JSON.stringify(groups.map(g => [g.title, g.cards, g.count])));
    check(!!st && st.cardCount === opt.cards.reduce((a, b) => a + b, 0) && st.cardsMode === true,
      label + '：卡片模式共 ' + opt.cards.reduce((a, b) => a + b, 0) + ' 张卡片', st && ('cards=' + st.cardCount + ' cardsMode=' + st.cardsMode));
    const allBadges = [];
    groups.forEach((g, i) => {
      const exp = opt.badges[i];
      g.cardTimes.forEach(t => allBadges.push(t));
      check(g.cardTimes.length === opt.cards[i] && g.cardTimes.every(t => exp.test(t)),
        label + '：组「' + opt.titles[i] + '」内卡片角标为 ' + exp, JSON.stringify(g.cardTimes));
    });
    check(!!st && st.cards.every(c => c.w >= 244 && c.h === 186 && c.coverH === 96),
      label + '：卡片几何保持（≥244×186、封面 96）', st && JSON.stringify(st.cards.slice(0, 2).map(c => [c.w, c.h, c.coverH])));
    check(!!st && st.cards.every(c => !c.timeClip && c.timeW >= 12),
      label + '：卡片分组角标可见未被裁切', st && JSON.stringify(st.cards.map(c => ({ id: c.id, t: c.time, w: c.timeW, clip: c.timeClip }))));
    check(!!st && st.overflowX === false,
      label + '：无横向溢出', st && JSON.stringify(st.scrollW));
  };

  /* Item 21：全部项目列表行 / 卡片元信息时间审计（今天/昨天具体 HH:MM，更早保持原格式，title 完整日期时间）。 */
  const projectModMap = async () => {
    const ps = await js('window.__pst.stateProjects()');
    const m = {};
    (ps || []).forEach(p => { m[p.id] = Number(p.modified) || 0; });
    return m;
  };
  const timeEntriesAudit = (entries, projMods, nowMs, kind) => {
    const res = { count: 0, today: 0, yesterday: 0, todayFormatted: 0, yesterdayFormatted: 0,
      earlierOk: true, titlesOk: true, geometryOk: true, problems: [], bareDay: 0 };
    (entries || []).forEach((e, i) => {
      const ms = Number(projMods[e.id]) || 0;
      const bucket = dayBucketLocal(ms, nowMs);
      const exp = relExpect(ms, nowMs);
      const expTitle = fullExpect(ms);
      const text = String(e.text || '');
      const title = String(e.title || '');
      res.count++;
      res[bucket]++;
      if (text === '今天' || text === '昨天') res.bareDay++;
      if (bucket === 'today' && /^今天 (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) && text === exp) res.todayFormatted++;
      if (bucket === 'yesterday' && /^昨天 (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) && text === exp) res.yesterdayFormatted++;
      if (bucket === 'earlier' && text !== exp) res.earlierOk = false;
      if (text !== exp || title !== expTitle) res.problems.push({ i, id: e.id, text, exp, title, expTitle, ms });
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(title) || title !== expTitle) res.titlesOk = false;
      if (kind === 'card') {
        if (!e.metaW || !e.metaH || e.metaClip || !e.metaInside) res.geometryOk = false;
      } else {
        if (!e.w || e.clip || !e.inside) res.geometryOk = false;
      }
    });
    return res;
  };

  /* 某（月/周/日）分组方式下的角标与组头期望。 */
  const now = new Date();
  const curMonthKey = monthKeyOf(now);
  const prevMonthKey = monthKeyOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const curMonthTitle = now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月';
  const prevMonthTitle = new Date(now.getFullYear(), now.getMonth() - 1, 1).getFullYear() + ' 年 ' + (new Date(now.getFullYear(), now.getMonth() - 1, 1).getMonth() + 1) + ' 月';

  const EXPECT = {
    day: {
      key: 'day', btn: '相对', val: 'day',
      titles: ['今天', '昨天', '本周', '更早'], cards: [2, 2, 2, 2],
      badges: [/^(今天|昨天|本周|更早)$/, /^(今天|昨天|本周|更早)$/, /^(今天|昨天|本周|更早)$/, /^(今天|昨天|本周|更早)$/],
      // 逐组精确角标：第 i 组内卡片角标 = 该组标题
      exact: { 今天: /^今天$/, 昨天: /^昨天$/, 本周: /^本周$/, 更早: /^更早$/ }
    },
    week: {
      key: 'week', btn: '按周', val: 'week',
      titles: ['本周', '2026 年第 48 周', '2026 年第 45 周'], cards: [6, 1, 1],
      badge: [/^本周$/, /^\d{4} 年第 \d+ 周$/]
    },
    month: {
      key: 'month', btn: '按月', val: 'month',
      titles: [curMonthTitle, prevMonthTitle], cards: [6, 2],
      badge: [/^本月$/, /^上月$/]
    }
  };
  // 周标题随日期变化：只硬编码结构，具体周数按当天渲染出来的标题校验。
  EXPECT.week.titles = null;
  EXPECT.week.titleTest = [t => t === '本周', t => /^\d{4} 年第 \d+ 周$/.test(t), t => /^\d{4} 年第 \d+ 周$/.test(t)];

  const checkWeekGroups = (st, label) => {
    const groups = st ? st.groups : [];
    const titles = st ? st.groupTitles : [];
    check(!!st && groups.length === 3 && titles[0] === '本周' && titles.slice(1).every(t => /^\d{4} 年第 \d+ 周$/.test(t)),
      label + '：按周组头为 本周 / 年-第 N 周', JSON.stringify(titles));
    check(!!st && groups.map(g => g.cards).join('/') === '6/1/1' && groups.every(g => g.count === g.cards + ' 个项目'),
      label + '：各组卡片数 6/1/1 与组头数量一致', JSON.stringify(groups.map(g => [g.cards, g.count])));
    check(!!st && groups[0].cardTimes.every(t => t === '本周') && groups[0].title === '本周',
      label + '：本周组卡片角标均为「本周」', JSON.stringify(groups[0] && groups[0].cardTimes));
    check(!!st && groups.slice(1).every(g => g.cardTimes.length === 1 && /^\d{4} 年第 \d+ 周$/.test(g.cardTimes[0]) && g.cardTimes[0] === g.title),
      label + '：更早各周卡片角标与组头一致', JSON.stringify(groups.slice(1).map(g => [g.title, g.cardTimes])));
    check(!!st && st.cardCount === 8 && st.cardsMode === true &&
      st.cards.every(c => c.w >= 244 && c.h === 186 && c.coverH === 96 && !c.timeClip && c.timeW >= 12) && st.overflowX === false,
      label + '：8 张卡片几何 / 角标可见 / 无横向溢出', st && JSON.stringify({ n: st.cardCount, overflow: st.overflowX, cards: st.cards.slice(0, 2).map(c => [c.w, c.h, c.coverH]) }));
  };

  let stateSaved = {};

  try {
    fs.mkdirSync(dir, { recursive: true });
    const loaded = await waitFor(() => js('!!window.__pst && window.__pst.hasState && window.__pst.hasState()'), 25000);
    check(loaded, '应用启动并加载界面状态');
    if (!loaded) { writeReport(); return { pass: false }; }
    /* 主进程与渲染页已切换固定时钟：重新取状态，确保首次渲染/分组都使用测试时钟。 */
    await js('window.__pst.reloadState && window.__pst.reloadState()');
    await sleep(350);

    const tempRoot = process.env.PST_E2E_ROOT;
    check(!!tempRoot, 'PST_E2E_ROOT 已设置', tempRoot);

    console.log('[cards-group] mode=' + mode + ' start');

    if (mode === 'write') {
      /* 用内置示例项目（复制到 PST_DEMO_DEST 并 freshen 出 今天/昨天/本周/更早 各 2 个） */
      const demo = await js('window.api.loadSampleProjects({overwrite:true})');
      check(!!demo && demo.ok === true, '加载示例项目到临时目录', demo && (demo.error || (demo.info && demo.info.targetDir)));
      await js('window.__pst.reloadState()');
      await waitJs('(function(){var s=window.__pst.stateStats();return !!s&&s.totalProjects===8;})()', 30000);
      const stats = await js('window.__pst.stateStats()');
      check(!!stats && stats.totalProjects === 8, '示例项目扫描出 8 个项目', JSON.stringify(stats));
      const root = await js('window.__pst.stateRoot()');
      check(!!tempRoot && !!root && path.resolve(root).toLowerCase().indexOf(path.resolve(tempRoot).toLowerCase()) === 0,
        '项目根位于临时目录内', root);
    } else {
      /* persist 启动：配置保持 write 结束时的按月 + 折叠本月 */
      const savedUi = cfgUi();
      check(!!savedUi && savedUi.timeGroup === 'month' && savedUi.explicit === true,
        '重启后配置仍为按月且显式为用户选择', JSON.stringify(savedUi));
      const savedCol = cfgCollapsed();
      check(savedCol.indexOf(curMonthKey) >= 0, '重启后折叠状态仍含本月分组键 ' + curMonthKey, JSON.stringify(savedCol));
      check((await js('window.__pst.wallMode()')) === 'list' && cfgWallMode() === 'list',
        '重启后恢复手动选择的列表模式（非默认卡片），配置 wallMode=list', JSON.stringify({ ui: await js('window.__pst.wallMode()'), cfg: cfgWallMode() }));
    }

    /* ---------- 进入全部项目 ---------- */
    await fireApply({ page: 'all', query: '' });
    await waitJs('!!document.querySelector(".page[data-page=\\"all\\"]")', 10000);
    await sleep(260);
    const s0 = await groupState();
    check(!!s0, '全部项目页面已渲染');

    if (mode === 'write') {
      /* RC39 Step 4：全新用户配置下，全部项目默认卡片模式（不再默认列表）。 */
      check(!!s0 && s0.cardsMode === true && !s0.listMode && s0.cardCount === 8,
        '默认进入卡片模式（无需点击，8 张卡片，无列表行）', s0 && JSON.stringify({ cardsMode: s0.cardsMode, listMode: s0.listMode, n: s0.cardCount }));
      check((await js('window.__pst.wallMode()')) === 'cards' && (await js('window.__pst.wallModeSaved()')) === 'cards',
        '默认卡片模式与保存配置 wallMode=cards 一致', JSON.stringify({ ui: await js('window.__pst.wallMode()'), saved: await js('window.__pst.wallModeSaved()'), cfg: cfgWallMode() }));
      check((await js('(function(){var b=document.querySelector(".page[data-page=\\"all\\"] [data-seg=\\"wall\\"][data-val=\\"cards\\"]");return !!b&&b.getAttribute("aria-pressed")==="true";})()')) === true,
        '默认卡片按钮为选中态（aria-pressed=true）');
      await shot('00-default-cards.png');

      /* 手动切到列表：既恢复列表基准检查，也验证手动选择写入配置。 */
      const toList0 = await realClick('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="list"]');
      const list0Ready = await waitFor(async () => { const s = await groupState(); return s && s.listMode && s.cardCount === 0 ? s : false; }, 8000);
      const sList0 = list0Ready || await groupState();
      check(!!toList0 && toList0.ok && /wall:list/.test(String(toList0.hit)) && !!list0Ready,
        '真实点击「列表」切到列表模式（手动选择）', JSON.stringify(toList0));
      check((await js('window.__pst.wallMode()')) === 'list' && cfgWallMode() === 'list',
        '手动选择列表写入配置 wallMode=list', JSON.stringify({ ui: await js('window.__pst.wallMode()'), cfg: cfgWallMode() }));
      check(!!sList0 && sList0.segButtons.some(b => b.seg === 'wall' && b.val === 'list' && b.pressed === 'true') &&
        sList0.segButtons.some(b => b.seg === 'wall' && b.val === 'cards' && b.pressed === 'false'),
        '手动切换后列表按钮选中、卡片按钮取消选中');
      check(!!sList0 && sList0.groupBtn === '相对' && sList0.groupVal === 'day', '初始分组控件为「相对」', sList0 && (sList0.groupBtn + ' / ' + sList0.groupVal));
      check(!!sList0 && sList0.groups.length === 4 && sList0.groups.map(g => g.rows).join('/') === '2/2/2/2' &&
        sList0.groupTitles.join('/') === '今天/昨天/本周/更早',
        '列表基准：相对分组 今天/昨天/本周/更早 各 2 行', sList0 && JSON.stringify({ titles: sList0.groupTitles, rows: sList0.groups.map(g => g.rows) }));
      const mods0 = await projectModMap();
      const s0Times = timeEntriesAudit(sList0 && sList0.rowTimes, mods0, Date.now(), 'list');
      check(s0Times.count === 8 && s0Times.today === 2 && s0Times.yesterday === 2 &&
        s0Times.todayFormatted === 2 && s0Times.yesterdayFormatted === 2 &&
        s0Times.earlierOk && s0Times.titlesOk && s0Times.geometryOk &&
        s0Times.bareDay === 0 && s0Times.problems.length === 0,
        '列表·相对：今天 2 行显示「今天 HH:MM」/ 昨天 2 行显示「昨天 HH:MM」/ 更早保持原格式，title 完整日期时间，时间列不折行不截断不溢出；分组标题不变',
        JSON.stringify({ audit: s0Times, rows: sList0 && sList0.rowTimes }));
      await shot('01-list-day.png');

      /* ---------- 列表切卡片（真实鼠标点击） ---------- */
      const toCards = await realClick('.page[data-page="all"] [data-seg="wall"][data-val="cards"]');
      const cardReady = await waitFor(async () => { const s = await groupState(); return s && s.cardsMode && s.cardCount === 8 ? s : false; }, 8000);
      const s1 = cardReady || await groupState();
      check(!!toCards && toCards.ok && /wall:cards/.test(String(toCards.hit)), '真实点击「卡片」按钮命中', JSON.stringify(toCards));
      check(!!s1 && s1.cardsMode === true && s1.cardCount === 8, '卡片模式显示 8 张卡片', s1 && s1.cardCount);
      check(!!s1 && s1.segButtons.some(b => b.seg === 'wall' && b.val === 'cards' && b.pressed === 'true'), '卡片按钮为选中态');
      check((await js('window.__pst.wallMode()')) === 'cards' && cfgWallMode() === 'cards',
        '再次手动切卡片写入配置 wallMode=cards', JSON.stringify({ ui: await js('window.__pst.wallMode()'), cfg: cfgWallMode() }));

      /* 修复点：卡片模式也按时间分组显示组头（不再是只靠角标）且组头可折叠 */
      check(!!s1 && s1.groups.length === 4 && s1.groups.every(g => g.headH >= 14 && g.ariaExpanded === 'true'),
        '卡片模式显示 4 个时间组头（今天/昨天/本周/更早）', s1 && JSON.stringify(s1.groups.map(g => [g.title, g.cards, g.ariaExpanded, g.headH])));
      checkGroups(s1, '卡片·相对', {
        titles: ['今天', '昨天', '本周', '更早'], cards: [2, 2, 2, 2],
        badges: [/^今天$/, /^昨天$/, /^本周$/, /^更早$/]
      });
      const s1CardTimes = (s1 ? s1.cards : []).map(c => ({
        id: c.id, text: c.metaText, title: c.metaTitle,
        metaW: c.metaW, metaH: c.metaH, metaClip: c.metaClip, metaInside: c.metaInside
      }));
      const s1Times = timeEntriesAudit(s1CardTimes, mods0, Date.now(), 'card');
      check(s1Times.count === 8 && s1Times.today === 2 && s1Times.yesterday === 2 &&
        s1Times.todayFormatted === 2 && s1Times.yesterdayFormatted === 2 &&
        s1Times.earlierOk && s1Times.titlesOk && s1Times.geometryOk &&
        s1Times.bareDay === 0 && s1Times.problems.length === 0,
        '卡片·相对：今天 2 张卡片元信息显示「今天 HH:MM」/ 昨天 2 张显示「昨天 HH:MM」/ 更早保持原格式，title 完整日期时间，元信息时间可见不截断不溢出；封面分组角标仍为今天/昨天',
        JSON.stringify({ audit: s1Times, cards: s1CardTimes }));
      await shot('02-cards-day.png');
      console.log('[cards-group] write: day cards ok');

      /* ---------- 卡片模式内真实点击分组：按周 ---------- */
      const wkSel = '.page[data-page="all"] .all-toolbar [data-ui="timeGroup"][data-val="week"]';
      const wkRect = await rectOf(wkSel);
      const wkClick = await realClick(wkSel);
      const wkReady = await waitFor(async () => {
        const s = await groupState();
        if (!s || s.groupVal !== 'week') return false;
        const u = cfgUi();
        return u && u.timeGroup === 'week' && u.explicit === true ? s : false;
      }, 8000);
      const sWk = wkReady || await groupState();
      check(!!wkClick && wkClick.ok && /timeGroup:week/.test(String(wkClick.hit)), '卡片模式真实点击「按周」命中分组按钮（无遮挡）', JSON.stringify(wkClick));
      check(!!wkReady, '卡片模式「按周」即时生效并写入配置 ui.timeGroup=week + explicit', JSON.stringify({ btn: sWk && sWk.groupBtn, cfg: cfgUi() }));
      checkWeekGroups(sWk, '卡片·按周');
      check(!!sWk && sWk.groupBtn === '按周' && sWk.groupPills.some(p => p.val === 'week' && p.pressed === 'true' && p.val !== 'day'), '分组控件选中态切到「按周」', sWk && sWk.groupBtn);
      await shot('03-cards-week.png');
      console.log('[cards-group] write: week cards ok');

      /* ---------- 卡片模式内真实点击分组：按月 ---------- */
      const moSel = '.page[data-page="all"] .all-toolbar [data-ui="timeGroup"][data-val="month"]';
      const moClick = await realClick(moSel);
      const moReady = await waitFor(async () => {
        const s = await groupState();
        if (!s || s.groupVal !== 'month') return false;
        const u = cfgUi();
        return u && u.timeGroup === 'month' && u.explicit === true ? s : false;
      }, 8000);
      const sMo = moReady || await groupState();
      check(!!moClick && moClick.ok && /timeGroup:month/.test(String(moClick.hit)), '卡片模式真实点击「按月」命中分组按钮', JSON.stringify(moClick));
      check(!!moReady, '卡片模式「按月」即时生效并写入配置 ui.timeGroup=month + explicit', JSON.stringify({ btn: sMo && sMo.groupBtn, cfg: cfgUi() }));
      checkGroups(sMo, '卡片·按月', {
        titles: [curMonthTitle, prevMonthTitle], cards: [6, 2],
        badges: [/^本月$/, /^上月$/]
      });
      check(!!sMo && sMo.groups[0].key === curMonthKey && sMo.groups[1].key === prevMonthKey,
        '按月组键为 ' + curMonthKey + ' / ' + prevMonthKey, sMo && JSON.stringify(sMo.groups.map(g => g.key)));
      await shot('04-cards-month.png');
      console.log('[cards-group] write: month cards ok');

      /* ---------- 卡片模式内折叠 / 展开分组（真实点击组头） ---------- */
      const foldSel = '.page[data-page="all"] .wall-group[data-group="' + curMonthKey + '"] .gh-fold';
      const foldClick = await realClick(foldSel);
      const folded = await waitFor(async () => {
        const s = await groupState();
        if (!s || !s.groups[0] || !s.groups[0].collapsed) return false;
        return cfgCollapsed().indexOf(curMonthKey) >= 0 ? s : false;
      }, 8000);
      await sleep(380); // 等折叠动画（0.2s）结束再量高度
      const sFold = await groupState();
      check(!!foldClick && foldClick.ok && String(foldClick.hit).indexOf('|' + curMonthKey) >= 0, '真实点击卡片模式组头命中折叠控件', JSON.stringify(foldClick));
      check(!!folded, '卡片模式点击组头折叠立即生效并写入 wallCollapsedMonths', JSON.stringify({ col: cfgCollapsed(), g0: sFold && sFold.groups[0] }));
      check(!!sFold && sFold.groups[0].collapsed === true && sFold.groups[0].ariaExpanded === 'false' &&
        sFold.groups[0].collapseH <= 1 && sFold.groups[0].headH >= 14 && sFold.groups[0].arrow === '▸',
        '折叠组内容收起（高度 0）、组头保留、箭头变 ▸', sFold && JSON.stringify({ col: sFold.groups[0].collapsed, h: sFold.groups[0].collapseH, head: sFold.groups[0].headH, arrow: sFold.groups[0].arrow }));
      check(!!sFold && sFold.groups[1].collapsed === false && sFold.groups[1].collapseH > 50,
        '未折叠组（上月）仍正常展开显示卡片', sFold && JSON.stringify({ c1: sFold.groups[1].collapsed, h1: sFold.groups[1].collapseH }));
      await shot('05-cards-month-folded.png');

      const unfoldClick = await realClick(foldSel);
      const unfolded = await waitFor(async () => {
        const s = await groupState();
        if (!s || !s.groups[0] || s.groups[0].collapsed) return false;
        return cfgCollapsed().indexOf(curMonthKey) < 0 ? s : false;
      }, 8000);
      await sleep(380);
      const sUnfold = await groupState();
      check(!!unfoldClick && unfoldClick.ok && !!unfolded, '再次点击组头展开并同步配置', JSON.stringify({ col: cfgCollapsed(), g0: sUnfold && sUnfold.groups[0] && { collapsed: sUnfold.groups[0].collapsed, h: sUnfold.groups[0].collapseH, arrow: sUnfold.groups[0].arrow } }));
      check(!!sUnfold && sUnfold.groups[0].ariaExpanded === 'true' && sUnfold.groups[0].collapseH > 50 && sUnfold.groups[0].arrow === '▾',
        '展开后组内容恢复高度、箭头变 ▾', sUnfold && JSON.stringify({ h: sUnfold.groups[0].collapseH, arrow: sUnfold.groups[0].arrow }));

      /* ---------- 卡片模式内切回相对（真实点击） ---------- */
      const daySel = '.page[data-page="all"] .all-toolbar [data-ui="timeGroup"][data-val="day"]';
      const dayClick = await realClick(daySel);
      const dayReady = await waitFor(async () => {
        const s = await groupState();
        if (!s || s.groupVal !== 'day') return false;
        const u = cfgUi();
        return u && u.timeGroup === 'day' && u.explicit === true ? s : false;
      }, 8000);
      const sDay = dayReady || await groupState();
      check(!!dayClick && dayClick.ok && /timeGroup:day/.test(String(dayClick.hit)) && !!dayReady,
        '卡片模式切回「相对」即时重排为 4 个时间组并写入配置', JSON.stringify({ hit: dayClick && dayClick.hit, cfg: cfgUi() }));
      checkGroups(sDay, '卡片·相对（切换后）', {
        titles: ['今天', '昨天', '本周', '更早'], cards: [2, 2, 2, 2],
        badges: [/^今天$/, /^昨天$/, /^本周$/, /^更早$/]
      });
      await shot('06-cards-day-again.png');

      /* ---------- 卡片模式折叠「今天」，切列表验证折叠与分组同步 ---------- */
      const todayFoldSel = '.page[data-page="all"] .wall-group[data-group="today"] .gh-fold';
      const tfClick = await realClick(todayFoldSel);
      const tfDone = await waitFor(async () => {
        const s = await groupState();
        if (!s || !s.groups[0] || s.groups[0].key !== 'today' || !s.groups[0].collapsed) return false;
        return cfgCollapsed().indexOf('today') >= 0 ? s : false;
      }, 8000);
      check(!!tfClick && tfClick.ok && !!tfDone, '卡片模式折叠「今天」组并写入 wallCollapsedMonths', JSON.stringify({ col: cfgCollapsed(), hit: tfClick && tfClick.hit }));

      const toList = await realClick('.page[data-page="all"] [data-seg="wall"][data-val="list"]');
      const listReady = await waitFor(async () => { const s = await groupState(); return s && s.listMode && s.cardCount === 0 ? s : false; }, 8000);
      const sList = listReady || await groupState();
      check(!!toList && toList.ok && /wall:list/.test(String(toList.hit)) && !!listReady, '真实点击切回列表模式');
      check(!!sList && sList.groupBtn === '相对' && sList.groupTitles.join('/') === '今天/昨天/本周/更早' &&
        sList.groups.map(g => g.rows).join('/') === '2/2/2/2',
        '列表模式同步显示相对分组（组头与行一致）', sList && JSON.stringify({ titles: sList.groupTitles, rows: sList.groups.map(g => g.rows) }));
      check(!!sList && sList.groups[0].key === 'today' && sList.groups[0].collapsed === true && sList.groups[0].collapseH <= 1 &&
        sList.groups[1].collapsed === false,
        '列表模式沿用卡片模式的折叠状态（今天折叠）', sList && JSON.stringify(sList.groups.map(g => [g.key, g.collapsed, g.collapseH])));
      await shot('07-list-day-today-folded.png');

      const backCards = await realClick('.page[data-page="all"] [data-seg="wall"][data-val="cards"]');
      const cardsAgain = await waitFor(async () => { const s = await groupState(); return s && s.cardsMode && s.cardCount === 8 ? s : false; }, 8000);
      const sAgain = cardsAgain || await groupState();
      check(!!backCards && backCards.ok && !!cardsAgain && !!sAgain && sAgain.groups[0].key === 'today' && sAgain.groups[0].collapsed === true,
        '从列表回卡片仍保持相对分组与「今天」折叠', sAgain && JSON.stringify(sAgain.groups.map(g => [g.key, g.collapsed])));
      // 展开今天，收尾准备按月 + 折叠本月
      await realClick(todayFoldSel);
      await waitFor(async () => { const s = await groupState(); return s && s.groups[0] && !s.groups[0].collapsed; }, 8000);

      /* ---------- 收尾：卡片内切回按月并折叠本月（供 persist 重启验证） ---------- */
      const moClick2 = await realClick(moSel);
      const moReady2 = await waitFor(async () => {
        const s = await groupState();
        if (!s || s.groupVal !== 'month') return false;
        const u = cfgUi();
        return u && u.timeGroup === 'month' && u.explicit === true ? s : false;
      }, 8000);
      const sMo2 = moReady2 || await groupState();
      check(!!moClick2 && moClick2.ok && !!moReady2, '收尾：卡片内切回「按月」并写入配置');
      checkGroups(sMo2, '卡片·按月（收尾）', {
        titles: [curMonthTitle, prevMonthTitle], cards: [6, 2],
        badges: [/^本月$/, /^上月$/]
      });
      const foldClick2 = await realClick(foldSel);
      const folded2 = await waitFor(async () => {
        const s = await groupState();
        if (!s || !s.groups[0] || !s.groups[0].collapsed) return false;
        return cfgCollapsed().indexOf(curMonthKey) >= 0 ? s : false;
      }, 8000);
      check(!!foldClick2 && foldClick2.ok && !!folded2, '收尾：卡片内折叠本月分组并写入配置', JSON.stringify({ col: cfgCollapsed() }));
      await shot('08-cards-month-folded-end.png');

      const endUi = cfgUi();
      const endCol = cfgCollapsed();
      check(!!endUi && endUi.timeGroup === 'month' && endUi.explicit === true,
        '结束时配置 ui.timeGroup=month + timeGroupExplicit=true', JSON.stringify(endUi));
      check(endCol.indexOf(curMonthKey) >= 0 && endCol.indexOf('today') < 0,
        '结束时折叠配置只保留 ' + curMonthKey, JSON.stringify(endCol));

      /* ---------- 收尾：手动切回列表（供 persist 重启验证手动选择持久化） ---------- */
      const endListClick = await realClick('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="list"]');
      const endListReady = await waitFor(async () => { const s = await groupState(); return s && s.listMode && s.cardCount === 0 ? s : false; }, 8000);
      const sEndList = endListReady || await groupState();
      check(!!endListClick && endListClick.ok && /wall:list/.test(String(endListClick.hit)) && !!endListReady,
        '收尾：真实点击切回列表模式', JSON.stringify(endListClick));
      check((await js('window.__pst.wallMode()')) === 'list' && cfgWallMode() === 'list',
        '收尾：手动选择列表写入配置 wallMode=list（供重启验证）', JSON.stringify({ ui: await js('window.__pst.wallMode()'), cfg: cfgWallMode() }));
      check(!!sEndList && sEndList.groups[0].key === curMonthKey && sEndList.groups[0].collapsed === true,
        '收尾：列表仍保持按月分组与本月折叠', sEndList && JSON.stringify(sEndList.groups.map(g => [g.key, g.collapsed])));
      await shot('09-list-month-folded-end.png');
      stateSaved = { curMonthKey, prevMonthKey, curMonthTitle, prevMonthTitle, endUi, endCol, wallMode: 'list' };
    } else {
      /* ---------- persist：重启后保持手动选择的列表 + 按月 + 折叠；卡片内继续调整 ---------- */
      check(!!s0 && s0.listMode === true && !s0.cardsMode && s0.cardCount === 0,
        '重启后保持手动选择的列表模式（未被默认卡片覆盖）', s0 && JSON.stringify({ listMode: s0.listMode, cardsMode: s0.cardsMode, n: s0.cardCount }));
      check(!!s0 && s0.groupBtn === '按月' && s0.groupVal === 'month', '重启后全部项目页分组控件为「按月」', s0 && (s0.groupBtn + ' / ' + s0.groupVal));
      check(!!s0 && s0.groupTitles.join('/') === curMonthTitle + '/' + prevMonthTitle && s0.groups.map(g => g.rows).join('/') === '6/2',
        '重启后列表按月分组标题为 ' + curMonthTitle + ' / ' + prevMonthTitle, s0 && JSON.stringify({ titles: s0.groupTitles, rows: s0.groups.map(g => g.rows) }));
      check(!!s0 && s0.groups[0].key === curMonthKey && s0.groups[0].collapsed === true && s0.groups[0].collapseH <= 1 &&
        s0.groups[1].collapsed === false && s0.groups[1].rows === 2,
        '重启后列表保持「本月」折叠、上月展开', s0 && JSON.stringify(s0.groups.map(g => [g.key, g.collapsed, g.collapseH, g.rows])));
      await shot('11-persist-list-month-folded.png');

      const toCards = await realClick('.page[data-page="all"] [data-seg="wall"][data-val="cards"]');
      const cardReady = await waitFor(async () => { const s = await groupState(); return s && s.cardsMode && s.cardCount === 8 ? s : false; }, 8000);
      const s1 = cardReady || await groupState();
      check(!!toCards && toCards.ok && !!cardReady, '重启后真实点击切到卡片模式');
      check(!!s1 && s1.groups.length === 2 && s1.groups[0].key === curMonthKey && s1.groups[0].collapsed === true &&
        s1.groups[0].collapseH <= 1 && s1.groups[0].cardTimes.length === 6 &&
        s1.groups[1].collapsed === false && s1.groups[1].cardTimes.length === 2,
        '重启后卡片模式沿用按月分组与本月折叠', s1 && JSON.stringify(s1.groups.map(g => [g.key, g.cards, g.collapsed, g.collapseH])));
      check(!!s1 && s1.groups[0].cardTimes.every(t => t === '本月') && s1.groups[1].cardTimes.every(t => t === '上月') &&
        s1.groups[0].title === curMonthTitle && s1.groups[1].title === prevMonthTitle && s1.overflowX === false,
        '重启后卡片按月角标 本月/上月 与组头一致', s1 && JSON.stringify({ titles: s1.groupTitles, badges: s1.groups.map(g => g.cardTimes) }));
      await shot('12-persist-cards-month-folded.png');

      /* 展开本月 */
      const foldSel = '.page[data-page="all"] .wall-group[data-group="' + curMonthKey + '"] .gh-fold';
      const unfoldClick = await realClick(foldSel);
      const unfolded = await waitFor(async () => {
        const s = await groupState();
        if (!s || !s.groups[0] || s.groups[0].collapsed) return false;
        return cfgCollapsed().indexOf(curMonthKey) < 0 ? s : false;
      }, 8000);
      await sleep(380);
      const sUnfold = await groupState();
      check(!!unfoldClick && unfoldClick.ok && !!unfolded && sUnfold.groups[0].collapseH > 50 && sUnfold.groups[0].ariaExpanded === 'true',
        '重启后卡片内点击组头展开本月并同步配置', JSON.stringify({ col: cfgCollapsed(), g0: sUnfold && sUnfold.groups[0] && { collapsed: sUnfold.groups[0].collapsed, h: sUnfold.groups[0].collapseH } }));
      await shot('13-persist-cards-month-expanded.png');

      /* 卡片内按周 */
      const wkSel = '.page[data-page="all"] .all-toolbar [data-ui="timeGroup"][data-val="week"]';
      const wkClick = await realClick(wkSel);
      const wkReady = await waitFor(async () => {
        const s = await groupState();
        if (!s || s.groupVal !== 'week') return false;
        const u = cfgUi();
        return u && u.timeGroup === 'week' && u.explicit === true ? s : false;
      }, 8000);
      const sWk = wkReady || await groupState();
      check(!!wkClick && wkClick.ok && /timeGroup:week/.test(String(wkClick.hit)) && !!wkReady,
        '重启后卡片内切「按周」即时生效并写入配置', JSON.stringify({ hit: wkClick && wkClick.hit, cfg: cfgUi() }));
      checkWeekGroups(sWk, '重启后卡片·按周');
      await shot('14-persist-cards-week.png');

      /* 卡片内相对 */
      const daySel = '.page[data-page="all"] .all-toolbar [data-ui="timeGroup"][data-val="day"]';
      const dayClick = await realClick(daySel);
      const dayReady = await waitFor(async () => {
        const s = await groupState();
        if (!s || s.groupVal !== 'day') return false;
        const u = cfgUi();
        return u && u.timeGroup === 'day' && u.explicit === true ? s : false;
      }, 8000);
      const sDay = dayReady || await groupState();
      check(!!dayClick && dayClick.ok && !!dayReady, '重启后卡片内切「相对」即时生效并写入配置', JSON.stringify({ hit: dayClick && dayClick.hit, cfg: cfgUi() }));
      checkGroups(sDay, '重启后卡片·相对', {
        titles: ['今天', '昨天', '本周', '更早'], cards: [2, 2, 2, 2],
        badges: [/^今天$/, /^昨天$/, /^本周$/, /^更早$/]
      });
      const modsP = await projectModMap();
      const sDayCardTimes = (sDay ? sDay.cards : []).map(c => ({
        id: c.id, text: c.metaText, title: c.metaTitle,
        metaW: c.metaW, metaH: c.metaH, metaClip: c.metaClip, metaInside: c.metaInside
      }));
      const sDayTimes = timeEntriesAudit(sDayCardTimes, modsP, Date.now(), 'card');
      check(sDayTimes.count === 8 && sDayTimes.today === 2 && sDayTimes.yesterday === 2 &&
        sDayTimes.todayFormatted === 2 && sDayTimes.yesterdayFormatted === 2 &&
        sDayTimes.earlierOk && sDayTimes.titlesOk && sDayTimes.geometryOk &&
        sDayTimes.bareDay === 0 && sDayTimes.problems.length === 0,
        '重启后卡片·相对：今天/昨天元信息时间仍显示具体 HH:MM，更早保持原格式，title 完整日期时间，不截断不溢出',
        JSON.stringify({ audit: sDayTimes, cards: sDayCardTimes }));
      await shot('15-persist-cards-day.png');

      /* 切列表验证同步，再回卡片收尾按月 */
      const toList = await realClick('.page[data-page="all"] [data-seg="wall"][data-val="list"]');
      const listReady = await waitFor(async () => { const s = await groupState(); return s && s.listMode && s.cardCount === 0 ? s : false; }, 8000);
      const sList = listReady || await groupState();
      check(!!toList && toList.ok && !!listReady && sList.groupBtn === '相对' &&
        sList.groupTitles.join('/') === '今天/昨天/本周/更早' && sList.groups.map(g => g.rows).join('/') === '2/2/2/2',
        '重启后列表模式同步显示相对分组', sList && JSON.stringify({ btn: sList.groupBtn, titles: sList.groupTitles, rows: sList.groups.map(g => g.rows) }));
      const sListTimes = timeEntriesAudit(sList && sList.rowTimes, modsP, Date.now(), 'list');
      check(sListTimes.count === 8 && sListTimes.today === 2 && sListTimes.yesterday === 2 &&
        sListTimes.todayFormatted === 2 && sListTimes.yesterdayFormatted === 2 &&
        sListTimes.earlierOk && sListTimes.titlesOk && sListTimes.geometryOk &&
        sListTimes.bareDay === 0 && sListTimes.problems.length === 0,
        '重启后列表·相对：今天/昨天行仍显示具体 HH:MM，更早保持原格式，title 完整日期时间，不折行不截断不溢出',
        JSON.stringify({ audit: sListTimes, rows: sList && sList.rowTimes }));
      await shot('16-persist-list-day.png');

      const backCards = await realClick('.page[data-page="all"] [data-seg="wall"][data-val="cards"]');
      const cardsAgain = await waitFor(async () => { const s = await groupState(); return s && s.cardsMode && s.cardCount === 8 ? s : false; }, 8000);
      check(!!backCards && backCards.ok && !!cardsAgain, '重启后列表切回卡片保持 8 张卡片');

      const moSel = '.page[data-page="all"] .all-toolbar [data-ui="timeGroup"][data-val="month"]';
      const moClick = await realClick(moSel);
      const moReady = await waitFor(async () => {
        const s = await groupState();
        if (!s || s.groupVal !== 'month') return false;
        const u = cfgUi();
        return u && u.timeGroup === 'month' && u.explicit === true ? s : false;
      }, 8000);
      const sMoEnd = moReady || await groupState();
      check(!!moClick && moClick.ok && !!moReady, '重启后卡片内切回「按月」收尾');
      checkGroups(sMoEnd, '重启后卡片·按月收尾', {
        titles: [curMonthTitle, prevMonthTitle], cards: [6, 2],
        badges: [/^本月$/, /^上月$/]
      });
      await shot('17-persist-cards-month-end.png');

      const endUi = cfgUi();
      check(!!endUi && endUi.timeGroup === 'month' && endUi.explicit === true,
        'persist 结束配置 ui.timeGroup=month + explicit=true', JSON.stringify(endUi));
    }
  } catch (e) {
    check(false, '回归脚本异常', e && (e.stack || e.message || e));
  }

  global.Date = RealDate;
  const report = writeReport({ stateSaved });
  return { pass: report.pass };
}

module.exports = { runRegression };
