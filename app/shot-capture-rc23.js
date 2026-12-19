'use strict';

/* shot-capture-rc23.js — RC23 交付验收
 *
 * 由 run-rc23-shots.js 启动真实 Electron：
 *   最近改动：搜索框移到分组行右下方、删除四列表头、行内文件图标 / 软件真实图标；
 *   顶栏深浅色快捷开关；主工程 / 重点行实心图标 + 名称标签 + 极淡双色调底；
 *   设置：去掉「返回应用」、关于移入左侧导航「外观」下、时间分组文案「相对」；
 *   按模板新建项目（全部项目入口）：空白 / 填写 / 错误 / 创建成功全流程。
 *
 * 所有操作只发生在临时 demo 根目录与临时 userData；真实项目 / 插件目录零写入由 runner 比对。
 */

const fs = require('fs');
const path = require('path');

async function runShotCapture({ win, dir, mode, state }) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc23-shots] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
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
  const shot = async name => {
    try { await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()'); } catch (e) {}
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(320);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const clipShot = async (name, sel) => {
    const rect = await js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;var r=e.getBoundingClientRect();'
      + 'return {x:Math.max(0,Math.round(r.left)-8),y:Math.max(0,Math.round(r.top)-8),width:Math.round(r.width)+16,height:Math.round(r.height)+16};})()');
    if (!rect) { check(false, '特写截图目标存在：' + sel); return; }
    try { await js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()'); } catch (e) {}
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(260);
    const img = await win.webContents.capturePage(rect);
    fs.writeFileSync(path.join(dir, name), img.toPNG());
    console.log('[capture]', name);
  };
  const apply = async spec => { await js('window.__pst.apply(' + JSON.stringify(spec) + ')'); await sleep(320); };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const setInput = (sel, value) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return false;e.value=' + JSON.stringify(value) + ';e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
  const resize = async (w, h) => {
    if (win.isMaximized()) win.unmaximize();
    try { win.setMinimumSize(600, 600); } catch (e) {}
    win.setContentSize(w, h);
    await sleep(750);
  };
  const apiCall = expr => js('(async function(){try{return await (' + expr + ')}catch(e){return {__err:String(e && (e.stack || e))}}})()');
  const setTheme = async theme => { await js('window.__pst.setUi("theme",' + JSON.stringify(theme) + ')'); await sleep(650); };
  const round = r => r ? { left:Math.round(r.left), right:Math.round(r.right), top:Math.round(r.top), bottom:Math.round(r.bottom), width:Math.round(r.width), height:Math.round(r.height) } : null;
  const fileCount = root => {
    let files = 0, dirs = 0;
    (function walk(d, depth) {
      if (depth > 8) return;
      let entries = [];
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      for (const ent of entries) {
        if (ent.isDirectory()) { dirs++; walk(path.join(d, ent.name), depth + 1); }
        else files++;
      }
    })(root, 0);
    return { files, dirs };
  };
  const testRoot = process.env.PST_TEST_ROOT ? path.resolve(process.env.PST_TEST_ROOT) : '';
  const insideTestRoot = p => {
    if (!testRoot || !p) return false;
    const r = testRoot.toLowerCase();
    const x = path.resolve(p).toLowerCase();
    return x === r || x.indexOf(r + path.sep) === 0;
  };

  const out = { mode, checks, pass: false, finishedAt: '' };
  const finish = () => {
    out.pass = checks.every(c => c.pass);
    out.finishedAt = new Date().toISOString();
    const reportName = mode === 'full' ? 'rc23-checks.json' : ('rc23-checks-' + mode + '.json');
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log('[rc23-shots] report -> ' + reportName, out.pass ? 'PASS' : 'FAIL');
    return out;
  };

  await waitJs('!!(window.__pst && window.__pst.hasState && window.__pst.hasState())', 20000);
  await sleep(600);


  if (mode === 'restart-nav') {
    await resize(1280, 900);
    await apply({ page: 'recent' });
    check((await js('window.__pst.navLayoutSaved()')) === 'side', '重启后 config.ui.navLayout 仍为 side', await js('window.__pst.navLayoutSaved()'));
    check((await js('window.__pst.appliedNavLayout()')) === 'side', '重启后 body[data-nav=side] 生效', await js('window.__pst.appliedNavLayout()'));
    const rail = await js('window.__pst.railInfo()');
    check(!!rail && rail.displayed && rail.width === 240 && rail.navCount === 3, '重启后左侧栏 240px / 3 项', JSON.stringify(rail));
    const tt = await js('window.__pst.themeToggleInfo()');
    check(!!tt && tt.displayed && tt.width === 30 && tt.height === 30, '侧栏模式下顶栏深浅色开关仍可见可用', JSON.stringify(tt));
    await shot('20-重启保留-侧栏模式.png');
    return finish();
  }

  /* ============================================================
     0. 外壳：顶栏 56 / 四胶囊居中 / 深浅色开关
     ============================================================ */
  await resize(1280, 900);
  await apply({ page: 'recent', navLayout: 'top' });
  const tb = await js('window.__pst.topbarInfo()');
  check(!!tb && tb.height === 56 && tb.pillCount === 4 && tb.centerOffset <= 0.5,
    '1280：顶栏 56px、四胶囊居中（深浅色开关不挤占）', tb && JSON.stringify({ h: tb.height, pills: tb.pillCount, off: tb.centerOffset }));
  const tt = await js('window.__pst.themeToggleInfo()');
  check(!!tt && tt.displayed && tt.width === 30 && tt.height === 30, '深浅色开关 30×30（28–32 区间）', JSON.stringify(tt));
  check(!!tt && tt.title === '切换深浅色' && tt.aria === '切换深浅色', '深浅色开关 tooltip / aria-label 为「切换深浅色」', tt && (tt.title + ' / ' + tt.aria));
  check(!!tt && tt.appRegion === 'no-drag', '深浅色开关 no-drag', tt && tt.appRegion);
  check(!!tt && tt.iconSize && tt.iconSize.w === 16 && tt.iconSize.h === 16, '深浅色图标 16px 线性 currentColor', JSON.stringify(tt && tt.iconSize));
  const lightIcon = tt ? tt.iconPaths : '';
  check(/M16\.2 12\.4/.test(lightIcon || ''), '浅色下显示月亮（点击转深色）', String(lightIcon).slice(0, 40));

  await resize(1100, 820);
  const tb1100 = await js('window.__pst.topbarInfo()');
  const tt1100 = await js('window.__pst.themeToggleInfo()');
  check(!!tb1100 && tb1100.centerOffset <= 0.5 && !!tt1100 && tt1100.displayed, '1100：四胶囊仍居中且深浅色开关可见', JSON.stringify({ off: tb1100 && tb1100.centerOffset, tt: tt1100 && tt1100.displayed }));
  await resize(1280, 900);

  /* ============================================================
     1. 最近改动：搜索右置到下一行右端 + 无表头 + 行内自解释
     ============================================================ */
  await apply({ page: 'recent', query: '' });
  const rh = await js('window.__pst.recentHeaderAudit()');
  check(!!rh && rh.headers === 0 && rh.flatHeaders === 0, '最近改动删除四列表头（无 .thead / .thead-er）', rh && JSON.stringify({ headers: rh.headers, flat: rh.flatHeaders }));
  check(!!rh && rh.searchOnOwnLine, '搜索框位于「分组 / 相对 / 按周 / 按月」下一行', rh && JSON.stringify({ search: rh.search, seg: rh.seg }));
  check(!!rh && rh.searchRightAligned, '搜索框在该行右对齐', rh && JSON.stringify({ search: rh.search, seg: rh.seg, toggle: rh.toggle }));
  check(!!rh && rh.seg && rh.toggle && rh.search && rh.seg.right < rh.search.left && rh.toggle.left > rh.seg.right - 1,
    '左侧保留 全部/AE/C4D/BL/PR 与「只看当前项目」', rh && JSON.stringify({ seg: rh.seg, toggle: rh.toggle, search: rh.search }));
  check(!!rh && rh.toolbarOverflow === false, '1280：工具条不溢出、不换行乱掉', rh && rh.toolbarOverflow);
  check(!!rh && rh.rowParts && rh.rowParts.mark && rh.rowParts.name && rh.rowParts.project &&
    rh.rowParts.kindIcon && rh.rowParts.time && !rh.rowParts.kindText && rh.rowParts.timeRight === 'right',
    '行内容自解释：标记 / 文件名+备注 / 项目 chip / 软件图标 / 时间右对齐',
    rh && JSON.stringify(rh.rowParts));
  check(!!rh && rh.row && rh.row.height === 58, '最近改动行高保持 58px（标准间距）', rh && rh.row && rh.row.height);
  const sw = await js('window.__pst.softwareKindAudit()');
  check(!!sw && sw.count > 0 && sw.textBadges === 0, '类型位置全部使用软件图标，无 AE/C4D/BL/PR 文本徽标', sw && JSON.stringify({ icons: sw.count, text: sw.textBadges }));
  check(!!sw && sw.imgs.every(i => (i.native || i.svg) && i.loaded && i.box && i.box.w >= 16 && i.box.w <= 18 &&
    i.title && i.aria), '软件图标 16–18px、已加载、带 title/aria-label', JSON.stringify(sw && sw.imgs.slice(0, 4)));
  const lb = await js('window.__pst.leftBarViolations()');
  check(Array.isArray(lb) && lb.length === 0, '最近改动无左侧竖条', JSON.stringify(lb));
  const radii = await js('window.__pst.firstLastRowRadii()');
  check(!!radii && radii.first.tl >= 10 && radii.last.bl >= 10, '分组首末行保留 10px 圆角', JSON.stringify(radii));
  await shot('00-最近改动-浅色.png');

  await resize(1100, 820);
  await apply({ page: 'recent', query: '' });
  const rh1100 = await js('window.__pst.recentHeaderAudit()');
  check(!!rh1100 && rh1100.searchRightAligned && rh1100.searchOnOwnLine && rh1100.toolbarOverflow === false,
    '1100：搜索仍右对齐、不溢出', JSON.stringify({ search: rh1100 && rh1100.search, seg: rh1100 && rh1100.seg }));
  await shot('02-最近改动-1100.png');
  await resize(1280, 900);

  /* 深色最近改动 */
  await setTheme('dark');
  await apply({ page: 'recent', query: '' });
  const swDark = await js('window.__pst.softwareKindAudit()');
  check(!!swDark && swDark.count > 0 && swDark.imgs.every(i => i.loaded), '深色最近改动软件图标正常加载', swDark && swDark.count);
  check(!!swDark && swDark.imgs.every(i => /rgb\(31, 33, 37\)/.test(i.wrapBg) && /rgb\(42, 44, 49\)/.test(i.wrapBorder)),
    '深色软件图标底色 / 边框使用深色令牌', swDark && swDark.imgs[0] && (swDark.imgs[0].wrapBg + ' / ' + swDark.imgs[0].wrapBorder));
  await shot('01-最近改动-深色.png');
  await setTheme('light');

  /* ============================================================
     2. 主工程 / 重点强化（最近改动 + 详情）
     ============================================================ */
  await apply({ page: 'recent', query: '' });
  const plainMarks = await js('window.__pst.markRowAudit()');
  check(!!plainMarks && plainMarks.none && !plainMarks.none.label && plainMarks.none.markCls.indexOf('none') >= 0 &&
    plainMarks.none.markClickable === false, '未标记行保持现状（无标签、空心点、行内不可点标记）', plainMarks && JSON.stringify(plainMarks.none));
  await apply({ page: 'recent', query: '星河汽车' });
  const marks = await js('window.__pst.markRowAudit()');
  check(!!marks && marks.main && marks.main.label === '主工程' && marks.main.markClickable,
    '最近改动主工程行：标签「主工程」+ 图标可点击切换', marks && JSON.stringify(marks.main));
  check(!!marks && marks.key && marks.key.label === '重点' && marks.key.markClickable,
    '最近改动重点行：标签「重点」+ 图标可点击切换', marks && JSON.stringify(marks.key));
  check(!!marks && marks.main && marks.key && marks.main.bg !== marks.key.bg,
    '主工程 / 重点行极淡底色不同色调', marks && JSON.stringify({ main: marks.main.bg, key: marks.key.bg }));
  await clipShot('05-主工程重点行-特写-浅色.png', '.page[data-page="recent"] .grp');
  await setTheme('dark');
  await apply({ page: 'recent', query: '星河汽车' });
  const marksDark = await js('window.__pst.markRowAudit()');
  check(!!marksDark && marksDark.main && marksDark.key && marksDark.main.bg !== marksDark.key.bg,
    '深色下主工程 / 重点行底色仍可区分', marksDark && JSON.stringify({ main: marksDark.main.bg, key: marksDark.key.bg }));
  check(!!marksDark && marksDark.main && /rgb\(243, 190, 126\)/.test(marksDark.main.labelFg) &&
    /rgb\(180, 198, 255\)/.test(marksDark.key.labelFg), '深色下主 / 重标签使用浅色标记前景，清晰可读',
    marksDark && JSON.stringify({ main: marksDark.main.labelFg, key: marksDark.key.labelFg }));
  await clipShot('06-主工程重点行-特写-深色.png', '.page[data-page="recent"] .grp');
  await setTheme('light');

  /* ============================================================
     3. 详情：主 / 重标签 + 类型软件图标
     ============================================================ */
  const projects = await js('window.__pst.stateProjects()');
  const markedProj = projects.find(p => /P007/.test(p.id)) || projects[0];
  await resize(1280, 900);
  await apply({ page: 'detail', detailPath: markedProj.path, detailView: 'eng' });
  const detailMarks = await js('window.__pst.markRowAudit()');
  check(!!detailMarks && detailMarks.detailMain && detailMarks.detailMain.label === '主工程' &&
    detailMarks.detailKey && detailMarks.detailKey.label === '重点',
    '详情工程列表主工程 / 重点名称旁标签', JSON.stringify({ main: detailMarks && detailMarks.detailMain, key: detailMarks && detailMarks.detailKey }));
  const detailIcons = await js('window.__pst.softwareKindAudit()');
  check(!!detailIcons && detailIcons.count > 0 && detailIcons.textBadges === 0 &&
    detailIcons.imgs.every(i => i.loaded && i.box && i.box.w >= 16 && i.box.w <= 18),
    '详情「类型」列为真实软件图标（16–18px）', detailIcons && JSON.stringify({ icons: detailIcons.count, text: detailIcons.textBadges }));
  const detailCols = await js('window.__pst.detailEngLayout()');
  check(!!detailCols && detailCols.headerCount === 5 && !detailCols.hasDirHeader && detailCols.rowCount === 5 && detailCols.dirCells === 0,
    '详情工程列表无「所在目录」列与表头', detailCols && JSON.stringify({ head: detailCols.headerText, cols: detailCols.rowCount, dirCells: detailCols.dirCells }));
  check(!!detailCols && detailCols.tracks.length === 5 && detailCols.nameWidth > 0 &&
    detailCols.tracks[1] > Math.max(detailCols.tracks[2], detailCols.tracks[3], detailCols.tracks[4]),
    '腾出的宽度给工程名（第二列最宽）', detailCols && JSON.stringify({ tracks: detailCols.tracks, nameWidth: detailCols.nameWidth }));
  const detailLeft = await js('window.__pst.leftBarViolations()');
  check(Array.isArray(detailLeft) && detailLeft.length === 0, '详情行无左侧竖条', JSON.stringify(detailLeft));
  await shot('03-项目详情-浅色.png');
  await setTheme('dark');
  await apply({ page: 'detail', detailPath: markedProj.path, detailView: 'eng' });
  const detailDark = await js('window.__pst.markRowAudit()');
  check(!!detailDark && detailDark.detailMain && detailDark.detailKey && detailDark.detailMain.bg !== detailDark.detailKey.bg,
    '深色详情主 / 重行仍可区分', detailDark && JSON.stringify({ main: detailDark.detailMain && detailDark.detailMain.bg, key: detailDark.detailKey && detailDark.detailKey.bg }));
  await shot('04-项目详情-深色.png');
  await setTheme('light');

  /* ============================================================
     3b. 全部项目 C1-F 连续卡片
     ============================================================ */
  const rgbSum = s => (String(s).match(/\d+/g) || []).slice(0, 3).reduce((a, b) => a + Number(b), 0);
  await resize(1280, 900);
  await setTheme('light');
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const cards1280 = await js('window.__pst.wallCardsAudit()');
  check(!!cards1280 && cards1280.count === 8, '卡片视图显示 8 个项目', cards1280 && cards1280.count);
  check(!!cards1280 && cards1280.columns === 4, '1280 下卡片 4 列', cards1280 && JSON.stringify(cards1280.tracks));
  check(!!cards1280 && cards1280.cards.every(c => c.width >= 290 && c.width <= 300),
    '1280 单卡宽 290–300px', cards1280 && JSON.stringify(cards1280.cards.map(c => c.width)));
  check(!!cards1280 && cards1280.cards.every(c => c.height === 186), '1280 单卡高 186px', cards1280 && JSON.stringify(cards1280.cards.map(c => c.height)));
  check(!!cards1280 && cards1280.cards.every(c => c.coverHeight === 96), '封面高 96px', cards1280 && JSON.stringify(cards1280.cards.map(c => c.coverHeight)));
  check(!!cards1280 && cards1280.groupHeads === 0 && cards1280.headCount === 0, '卡片视图无分组标题行', cards1280 && JSON.stringify({ groups: cards1280.groupHeads, heads: cards1280.headCount }));
  check(!!cards1280 && cards1280.overflowX === false, '1280 卡片网格无横向溢出', cards1280 && JSON.stringify(cards1280.scroll));
  check(!!cards1280 && cards1280.cards.every(c => c.tone && c.motif) && new Set(cards1280.cards.map(c => c.tone)).size >= 3,
    '每张卡片有客户色 + 稳定几何母题', cards1280 && JSON.stringify(cards1280.cards.map(c => ({ id: c.id, tone: c.tone, motif: c.motif }))));
  check(!!cards1280 && cards1280.cards.every(c => /^(今天|昨天|本周|更早)$/.test(c.time)),
    '相对分组：封面角标为今天/昨天/本周/更早', cards1280 && JSON.stringify(cards1280.cards.map(c => c.time)));
  check(!!cards1280 && cards1280.current && cards1280.current.badges.indexOf('当前激活') >= 0 &&
    cards1280.cards.some(c => !c.current && c.border !== cards1280.current.border),
    '当前项目 Jade 描边 +「当前激活」徽标', cards1280 && (cards1280.current && JSON.stringify({ border: cards1280.current.border, badges: cards1280.current.badges })));
  check(!!cards1280 && cards1280.cards.every(c => /^结构 \d+\/\d+$/.test(c.structure) && /工程/.test(c.meta) && !/主|重/.test(c.meta) && (c.setActive || c.current)),
    'RC24 卡身：工程数 / 时间 / 结构 / 设为当前（不再显示主重数量）', cards1280 && cards1280.cards[0] && JSON.stringify({ meta: cards1280.cards[0].meta, foot: cards1280.cards[0].foot, set: cards1280.cards[0].setActive }));
  check(!!cards1280 && cards1280.cards.every(c => c.coverMode === 'number' && c.coverText === c.id && parseFloat(c.nameSize) >= 17),
    'RC24 卡片：封面编号 + 卡身大号项目名（默认「编号」封面）', cards1280 && cards1280.cards[0] && JSON.stringify({ id: cards1280.cards[0].id, cover: cards1280.cards[0].coverText, size: cards1280.cards[0].nameSize }));
  await shot('20-全部项目卡片-浅色-1280.png');

  /* RC24：外观 → 卡片封面切换为「项目名」：封面大字换成项目名，卡身标题行显示编号 */
  await js('window.__pst.setUi("cardCover","name")');
  await sleep(450);
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const cardsCoverName = await js('window.__pst.wallCardsAudit()');
  const coverProjIndex = {};
  (await js('window.__pst.stateProjects()')).forEach(p => { coverProjIndex[p.id] = p; });
  check(!!cardsCoverName && cardsCoverName.cards.every(c => c.coverMode === 'name' && coverProjIndex[c.id] &&
      c.coverText === coverProjIndex[c.id].name && c.number === c.id && parseFloat(c.coverSize) >= 19),
    '卡片封面切换为项目名：封面大字 = 该项目真实项目名，卡身显示编号', cardsCoverName && cardsCoverName.cards[0] && JSON.stringify({ cover: cardsCoverName.cards[0].coverText, no: cardsCoverName.cards[0].number, size: cardsCoverName.cards[0].coverSize }));
  await shot('33-全部项目卡片-封面项目名.png');
  await js('window.__pst.setUi("cardCover","number")');
  await sleep(450);
  await apply({ page: 'all', wallMode: 'cards', query: '' });

  await apply({ page: 'all', wallMode: 'cards', wallGroup: 'week', query: '' });
  const cardsWeek = await js('window.__pst.wallCardsAudit()');
  check(!!cardsWeek && cardsWeek.cards.length === 8 && cardsWeek.cards.every(c => /^(本周|上周|\d{4} 年第 \d+ 周)$/.test(c.time)),
    '按周分组：封面角标为本/上周或第 N 周', cardsWeek && JSON.stringify(cardsWeek.cards.map(c => c.time)));
  await apply({ page: 'all', wallMode: 'cards', wallGroup: 'month', query: '' });
  const cardsMonth = await js('window.__pst.wallCardsAudit()');
  check(!!cardsMonth && cardsMonth.cards.length === 8 && cardsMonth.cards.every(c => /^(本月|上月|\d{4} 年 \d{1,2} 月)$/.test(c.time)),
    '按月分组：封面角标为本月/上月或年月', cardsMonth && JSON.stringify(cardsMonth.cards.map(c => c.time)));
  await apply({ page: 'all', wallMode: 'cards', wallGroup: 'day', query: '' });

  await setTheme('dark');
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const cardsDark = await js('window.__pst.wallCardsAudit()');
  const lightCard = cards1280 && cards1280.cards[0];
  const darkCard = cardsDark && cardsDark.cards[0];
  check(!!darkCard && rgbSum(darkCard.nameColor) > rgbSum(lightCard.nameColor) && rgbSum(darkCard.coverBg) < rgbSum(lightCard.coverBg),
    '深色下卡片文字提亮、封面保持客户色', JSON.stringify({ lightName: lightCard && lightCard.nameColor, darkName: darkCard && darkCard.nameColor, lightCover: lightCard && lightCard.coverBg, darkCover: darkCard && darkCard.coverBg }));
  check(!!cardsDark && cardsDark.shadows === 0, '卡片无阴影（深色）', cardsDark && cardsDark.shadows);
  await shot('21-全部项目卡片-深色-1280.png');
  await setTheme('light');

  await resize(1100, 900);
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const cards1100 = await js('window.__pst.wallCardsAudit()');
  check(!!cards1100 && cards1100.columns === 4 && cards1100.cards.every(c => c.width >= 245 && c.width <= 260),
    '1100 下卡片仍 4 列、单卡约 252px', cards1100 && JSON.stringify({ cols: cards1100.columns, widths: cards1100.cards.map(c => c.width) }));
  check(!!cards1100 && cards1100.overflowX === false && cards1100.cards.every(c => c.height === 186),
    '1100 无溢出且卡片高度不变', cards1100 && JSON.stringify({ scroll: cards1100.scroll, heights: cards1100.cards.map(c => c.height) }));
  await shot('22-全部项目卡片-1100.png');

  await resize(900, 900);
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const cards900 = await js('window.__pst.wallCardsAudit()');
  check(!!cards900 && cards900.columns >= 2 && cards900.columns <= 3, '900 下降级为 3/2 列', cards900 && JSON.stringify(cards900.tracks));
  check(!!cards900 && cards900.overflowX === false && cards900.cards.every(c => c.height === 186),
    '900 不横向溢出且卡片高度不变', cards900 && JSON.stringify({ scroll: cards900.scroll, heights: cards900.cards.map(c => c.height) }));
  await shot('23-全部项目卡片-900.png');

  await resize(1280, 900);
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const cardsAgain = await js('window.__pst.wallCardsAudit()');
  await clipShot('24-全部项目卡片-当前态.png', '.page[data-page="all"] .wcard.is-current');
  const hoverId = await js('(function(){var c=document.querySelector(\'.page[data-page="all"] .wcard:not(.is-current)\');if(!c)return "";c.classList.add("is-hover");return c.dataset.proj;})()');
  await sleep(300);
  const hoverAudit = await js('window.__pst.wallCardsAudit()');
  const hoverBefore = cardsAgain && cardsAgain.cards.find(c => c.id === hoverId);
  const hoverAfter = hoverAudit && hoverAudit.cards.find(c => c.id === hoverId);
  check(!!hoverBefore && !!hoverAfter && hoverAfter.nameColor !== hoverBefore.nameColor &&
    Number(hoverAfter.motifOpacity) > Number(hoverBefore.motifOpacity),
    'hover 时标题转 Jade、封面母题提亮', JSON.stringify({ before: hoverBefore && hoverBefore.nameColor, after: hoverAfter && hoverAfter.nameColor,
      motif: [hoverBefore && hoverBefore.motifOpacity, hoverAfter && hoverAfter.motifOpacity] }));
  await clipShot('25-全部项目卡片-hover态.png', '.page[data-page="all"] .wcard.is-hover');
  await js('(function(){var c=document.querySelector(".page[data-page=\\"all\\"] .wcard.is-hover");if(c)c.classList.remove("is-hover");return true;})()');

  // 缺目录边界：把某个项目的 08 目录临时改名（保留内容），扫描后应显示「缺 1 个目录 / 结构 7/8」
  const missProj = (await js('window.__pst.projectList()')).find(p => p.id === 'P004') || (await js('window.__pst.projectList()')).find(p => p.id !== 'P008');
  const missDirName = missProj ? fs.readdirSync(missProj.path).find(n => /^08_/.test(n) && fs.statSync(path.join(missProj.path, n)).isDirectory()) : '';
  check(!!missProj && !!missDirName, '找到缺目录测试项目与 08 目录', JSON.stringify({ proj: missProj && missProj.id, dir: missDirName }));
  if (missProj && missDirName) {
    const missFrom = path.join(missProj.path, missDirName);
    const missTo = path.join(missProj.path, '__rc23_missing_' + missDirName);
    fs.renameSync(missFrom, missTo);
    try {
      await js('window.__pst.reloadState()');
      await waitJs('window.__pst.wallCardsAudit() && window.__pst.wallCardsAudit().missing', 10000);
      await apply({ page: 'all', wallMode: 'cards', query: '' });
      const missAudit = await js('window.__pst.wallCardsAudit()');
      check(!!missAudit && !!missAudit.missing && missAudit.missing.badges.join(' ').indexOf('缺 1 个目录') >= 0 &&
        /7\/8/.test(missAudit.missing.structure), '缺少目录的卡片显示「缺 1 个目录 / 结构 7/8」',
        missAudit && missAudit.missing && JSON.stringify({ badges: missAudit.missing.badges, structure: missAudit.missing.structure }));
      await shot('26-全部项目卡片-缺目录边界.png');
    } finally {
      fs.renameSync(missTo, missFrom);
      await js('window.__pst.reloadState()');
      await sleep(400);
    }
  }

  /* ============================================================
     4. 设置：无「返回应用」/ 关于位于外观下 / 时间分组文案「相对」
     ============================================================ */
  await resize(1280, 900);
  await apply({ page: 'settings', settingsSection: 'appearance' });
  check(await js('window.__pst.settingsVisible()'), '设置以独立页打开');
  check((await js('window.__pst.settingsBackButtonExists()')) === false, '设置页不再有「返回应用」按钮');
  const order = await js('window.__pst.settingsMenuOrder()');
  check(Array.isArray(order) && order.join('/') === 'root/plugins/rules/appearance/about',
    '设置导航顺序：项目根目录 / 软件与插件 / 规则模板 / 外观 / 关于', JSON.stringify(order));
  const aboutPos = await js('(function(){var a=document.querySelector(\'#settings-shell .setnav-i[data-set="appearance"]\');var b=document.querySelector(\'#settings-shell .setnav-i[data-set="about"]\');'
    + 'if(!a||!b)return null;var ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();'
    + 'return {aboutBelowAppearance:br.top>ar.bottom-1, sameGroup:!!b.closest(".set-nav")&&!!a.closest(".set-nav"), aboutTop:Math.round(br.top), appearanceBottom:Math.round(ar.bottom)};})()');
  check(!!aboutPos && aboutPos.aboutBelowAppearance && aboutPos.sameGroup, '「关于」位于左侧导航「外观」下方', JSON.stringify(aboutPos));
  await shot('07-设置导航-无返回应用-关于在外观下.png');
  const tglabel = await js('(function(){var b=document.querySelector(\'[data-ui="timeGroup"][data-val="day"]\');return b?b.textContent.trim():"";})()');
  check(tglabel === '相对', '外观 → 时间分组方式首项文案为「相对」', tglabel);
  await js('(function(){var m=document.querySelector(\'#settings-shell .set-main\');if(m)m.scrollTop=m.scrollHeight;return true;})()');
  await sleep(350);
  await shot('08-设置-外观-相对.png');
  check(await js('!!document.querySelector(\'#settings-shell [data-set="about"]\')'), '「关于」仍可点击进入独立页');
  await js('(function(){var e=document.querySelector(\'#settings-shell [data-set="about"]\');if(e)e.click();return true;})()');
  await sleep(350);
  check((await js('window.__pst.settingsTitle()')) === '关于', '关于页独立打开且标题正确', await js('window.__pst.settingsTitle()'));
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await sleep(350);
  check(await js('!window.__pst.settingsVisible()'), 'Esc 仍可返回应用');

  /* ============================================================
     5. 深浅色开关：立即生效 + 持久化 + 设置同步
     ============================================================ */
  await apply({ page: 'recent', ui: { theme: 'light' } });
  const beforeToggle = await js('window.__pst.appliedTheme()');
  check(beforeToggle === 'light', '切换前为浅色', beforeToggle);
  await shot('09-主题切换前-浅色.png');
  check(await click('#theme-toggle'), '点击顶栏深浅色开关');
  check(await waitJs('window.__pst.appliedTheme()==="dark"', 5000), '点击后立即切到深色', await js('window.__pst.appliedTheme()'));
  check(await js('window.__pst.uiSettingsSaved().theme === "dark"'), 'theme=dark 写入 config.ui（持久化）', JSON.stringify(await js('window.__pst.uiSettingsSaved()')));
  await apply({ page: 'settings', settingsSection: 'appearance' });
  const themePressed = await js('(function(){var b=document.querySelector(\'[data-ui="theme"][data-val="dark"]\');return b?b.getAttribute("aria-pressed"):null;})()');
  check(themePressed === 'true', '设置→外观主题开关同步为深色', themePressed);
  await apply({ page: 'recent' });
  await shot('10-主题切换后-深色.png');
  await click('#theme-toggle');
  await sleep(500);
  check((await js('window.__pst.appliedTheme()')) === 'light', '再次点击切回浅色', await js('window.__pst.appliedTheme()'));

  /* 顶部 / 侧栏两种导航模式下开关都可见 */
  await apply({ page: 'recent', navLayout: 'top', query: '' });
  await shot('11-顶部导航模式.png');
  await apply({ page: 'recent', navLayout: 'side', query: '' });
  const sideTt = await js('window.__pst.themeToggleInfo()');
  check(!!sideTt && sideTt.displayed && sideTt.width === 30, '侧栏模式顶栏开关仍可见', JSON.stringify(sideTt));
  await shot('12-侧栏导航模式.png');
  await apply({ page: 'settings', settingsSection: 'appearance', navLayout: 'top' });
  const setTt = await js('window.__pst.themeToggleInfo()');
  check(!!setTt && setTt.displayed, '设置页顶栏开关仍可见可用', JSON.stringify(setTt));
  await apply({ page: 'recent' });

  /* ============================================================
     6. 按模板新建项目
     ============================================================ */
  await resize(1280, 900);
  await apply({ page: 'all', wallMode: 'list', query: '' });
  check(await js('!!document.querySelector(\'.page[data-page="all"] [data-act="new-project"]\')'), '全部项目页头提供「新建项目」主按钮');
  check(await click('.page[data-page="all"] .toolbar [data-act="new-project"]'), '点击「新建项目」打开弹窗');
  check(await waitJs('window.__pst.newProjectModalOpen()', 6000), '新建项目弹窗已打开');
  await waitJs('window.__pst.newProjectDom() && window.__pst.newProjectDom().folder !== "—"', 8000);
  const npEmpty = await js('window.__pst.newProjectDom()');
  const npVals = await js('window.__pst.newProjectValues()');
  check(!!npEmpty && npEmpty.open && npEmpty.dirs.length >= 5 && npEmpty.root.length > 0,
    '弹窗显示只读根目录与标准目录清单', JSON.stringify({ root: npEmpty && npEmpty.root, dirs: npEmpty && npEmpty.dirs.length }));
  check(!!testRoot && insideTestRoot(npEmpty.root), '测试根目录位于 PST_TEST_ROOT 内（防真实根回退）',
    JSON.stringify({ testRoot, root: npEmpty && npEmpty.root }));
  check(!!npVals && /^P\d+$/.test(npVals.id) && npVals.id.length > 1, '编号自动填入下一个可用值', npVals && npVals.id);
  const npBlankPreview = await js('window.__pst.newProjectPreview()');
  check(!!npBlankPreview && !!npBlankPreview.errors.name && !!npBlankPreview.errors.client && npBlankPreview.canCreate === false,
    '空表单预览提示缺少名称与客户、禁止创建', npBlankPreview && JSON.stringify(npBlankPreview.errors));
  check(!!npEmpty && npEmpty.createDisabled, '空表单时创建按钮禁用', npEmpty && npEmpty.createDisabled);
  await shot('13-新建项目-空白-浅色.png');

  await setInput('#np-name', '新建验证片');
  await setInput('#np-client', '测试客户');
  await waitJs('window.__pst.newProjectPreview() && window.__pst.newProjectPreview().canCreate === true', 8000);
  const npFilled = await js('window.__pst.newProjectPreview()');
  check(!!npFilled && /^P\d+_\d{8}_测试客户_新建验证片$/.test(npFilled.folderName || ''),
    '文件夹名按 编号_日期_客户_项目名 生成', npFilled && npFilled.folderName);
  check(!!npFilled && !!npFilled.path && npFilled.path.indexOf(npEmpty.root) === 0,
    '显示完整文件夹名与路径预览', npFilled && npFilled.path);
  check(!!npFilled && insideTestRoot(npFilled.path), '预览目标路径位于测试根之内（写入前断言）', npFilled && npFilled.path);
  check(!!npFilled && npFilled.topDirs.length >= 5 && npFilled.leafCount >= 10,
    '目录清单来自现有标准目录模板', npFilled && JSON.stringify({ tops: npFilled.topDirs, leaf: npFilled.leafCount }));
  await shot('14-新建项目-填写-浅色.png');

  /* 非法字符拒绝：名称不得静默替换，直接报错并禁止创建 */
  await setInput('#np-name', '非法/名称*测试');
  await waitJs('window.__pst.newProjectPreview() && !!window.__pst.newProjectPreview().errors.name', 6000);
  const npIllegal = await js('window.__pst.newProjectPreview()');
  const npIllegalDom = await js('window.__pst.newProjectDom()');
  check(!!npIllegal && npIllegal.canCreate === false && /非法字符/.test(npIllegal.errors.name || '') && !npIllegal.folderName,
    '项目名称含非法字符时明确报错且禁止创建（不静默替换）',
    npIllegal && JSON.stringify({ name: npIllegal.errors.name, folder: npIllegal.folderName, canCreate: npIllegal.canCreate }));
  check(!!npIllegalDom && npIllegalDom.createDisabled && /非法字符/.test(npIllegalDom.hints.name || ''),
    '非法字符错误就近显示在项目名称下方且创建按钮禁用',
    npIllegalDom && JSON.stringify({ hint: npIllegalDom.hints.name, disabled: npIllegalDom.createDisabled }));
  const illegalBackend = await apiCall('window.api.createProject(' +
    JSON.stringify({ id: npFilled.id, name: '非法/名称*测试', client: '测试客户' }) + ')');
  check(!!illegalBackend && illegalBackend.ok === false && /非法字符/.test(illegalBackend.error || ''),
    '后端同样拒绝含非法字符的名称', JSON.stringify(illegalBackend));
  await shot('15b-新建项目-错误-非法字符-浅色.png');

  /* 客户名下划线：与 编号_日期_客户_项目名 解析冲突，必须拒绝 */
  await setInput('#np-name', 'A_片');
  await setInput('#np-client', '客户_A');
  await waitJs('window.__pst.newProjectPreview() && !!window.__pst.newProjectPreview().errors.client', 6000);
  const npUnderscore = await js('window.__pst.newProjectPreview()');
  check(!!npUnderscore && npUnderscore.canCreate === false && /下划线/.test(npUnderscore.errors.client || ''),
    '客户名含下划线时报错并禁止创建（说明与文件夹格式冲突）',
    npUnderscore && JSON.stringify({ client: npUnderscore.errors.client, canCreate: npUnderscore.canCreate }));
  const underscoreBackend = await apiCall('window.api.createProject(' +
    JSON.stringify({ id: npFilled.id, name: 'A_片', client: '客户_A' }) + ')');
  check(!!underscoreBackend && underscoreBackend.ok === false && /下划线/.test(underscoreBackend.error || ''),
    '后端同样拒绝含下划线的客户名', JSON.stringify(underscoreBackend));
  await shot('15c-新建项目-错误-客户下划线-浅色.png');
  await setInput('#np-client', '测试客户');
  await setInput('#np-name', '新建验证片');

  /* 重复编号：预览报错 + 创建被拒 */
  const existingId = (await js('window.__pst.projectList()'))[0].id;
  await setInput('#np-id', existingId);
  await waitJs('window.__pst.newProjectPreview() && !!window.__pst.newProjectPreview().errors.id', 6000);
  const npDup = await js('window.__pst.newProjectPreview()');
  check(!!npDup && npDup.errors.id.indexOf('已存在') >= 0 && npDup.canCreate === false,
    '重复编号被识别并禁止创建', npDup && JSON.stringify(npDup.errors));
  const npDupDom = await js('window.__pst.newProjectDom()');
  check(!!npDupDom && npDupDom.open && npDupDom.hints.id.indexOf('已存在') >= 0 && npDupDom.createDisabled,
    '重复编号在输入框下方明确报错且创建按钮禁用', npDupDom && JSON.stringify({ hint: npDupDom.hints.id, disabled: npDupDom.createDisabled }));
  const directDup = await apiCall('window.api.createProject(' +
    JSON.stringify({ id: existingId, name: '新建验证片', client: '测试客户' }) + ')');
  check(!!directDup && directDup.ok === false && /已存在/.test(directDup.error || ''),
    '后端直接拒绝重复编号（绕过界面也无法创建）', JSON.stringify(directDup));
  await shot('15-新建项目-错误-重复编号-浅色.png');

  /* 目标文件夹已存在：禁止创建、绝不覆盖 */
  const stamp = npFilled.date;
  const occupiedPath = path.join(npEmpty.root, 'P020_' + stamp + '_占用客户_已存在目录');
  check(insideTestRoot(occupiedPath), '占位文件位于测试根之内（写入前断言）', occupiedPath);
  if (!insideTestRoot(occupiedPath)) throw new Error('占位文件不在测试根内，已中止写入：' + occupiedPath);
  // 用同名文件占位：scanProjects 只认目录，不会触发重复编号，从而单独验证「目标已存在」分支。
  fs.writeFileSync(occupiedPath, 'keep', 'utf8');
  await setInput('#np-id', 'P020');
  await setInput('#np-name', '已存在目录');
  await setInput('#np-client', '占用客户');
  await waitJs('window.__pst.newProjectPreview() && window.__pst.newProjectPreview().errors.path.indexOf("已存在") >= 0', 6000);
  const npExist = await js('window.__pst.newProjectPreview()');
  check(!!npExist && npExist.errors.path.indexOf('已存在') >= 0 && npExist.canCreate === false,
    '目标文件夹已存在时明确报错并禁止创建', npExist && npExist.errors.path);
  const directExist = await apiCall('window.api.createProject(' +
    JSON.stringify({ id: 'P020', name: '已存在目录', client: '占用客户' }) + ')');
  check(!!directExist && directExist.ok === false && /已存在/.test(directExist.error || ''),
    '后端拒绝覆盖已存在文件夹', JSON.stringify(directExist));
  check(fs.existsSync(occupiedPath) && fs.readFileSync(occupiedPath, 'utf8') === 'keep',
    '已存在路径内容未被改动（零覆盖）');
  fs.rmSync(occupiedPath, { force: true });
  await js('window.__pst.refreshNewProjectPreview()');
  await sleep(300);

  /* 深色弹窗 */
  await setTheme('dark');
  const validId = await js('window.__pst.newProjectPreview().suggestedId');
  await setInput('#np-id', validId);
  await setInput('#np-name', '新建验证片');
  await setInput('#np-client', '测试客户');
  await waitJs('window.__pst.newProjectPreview() && window.__pst.newProjectPreview().canCreate === true', 6000);
  await shot('16-新建项目-填写-深色.png');
  await setTheme('light');

  /* 创建成功：目录存在、文件数 0、刷新列表可见、进入详情 */
  const beforeProjects = (await js('window.__pst.projectList()')).length;
  check(await click('#np-create'), '点击「新建项目」提交');
  check(await waitJs('!window.__pst.newProjectModalOpen()', 10000), '创建成功后弹窗关闭');
  const projectCountNow = () => js('window.__pst.projectList().length');
  check(await waitJs('window.__pst.projectList().length === ' + (beforeProjects + 1), 10000), '刷新后项目数量 +1',
    (await projectCountNow()) + ' / 原 ' + beforeProjects);
  const npCreated = (await js('window.__pst.projectList()')).find(p => p.id === validId);
  check(!!npCreated, '新项目出现在项目列表（空项目也可扫描到）', JSON.stringify(npCreated));
  check(!!npCreated && insideTestRoot(npCreated.path), '新项目创建路径位于测试根内', npCreated && npCreated.path);
  const createdState = (await js('window.__pst.stateProjects()')).find(p => p.id === validId);
  check(!!createdState && createdState.modified > 0, '新建空项目 modified 取文件夹时间且 > 0', createdState && createdState.modified);
  check(!!createdState && createdState.dirsPresent === createdState.dirsTotal,
    '新建空项目标准目录存在数为 8/8', createdState && (createdState.dirsPresent + '/' + createdState.dirsTotal));
  const createdFs = npCreated ? fileCount(npCreated.path) : null;
  check(!!createdFs && createdFs.files === 1 && createdFs.dirs >= 6,
    '创建后目录存在、仅 1 个 .project_spec.json 标识文件、标准子目录已建', JSON.stringify(createdFs));
  let npMeta = null;
  try { npMeta = JSON.parse(fs.readFileSync(path.join(npCreated.path, '.project_spec.json'), 'utf8')); } catch (e) {}
  check(!!npMeta && npMeta.projectId === validId && npMeta.projectName === '新建验证片' && !!npMeta.filePrefix && /^\d{8}$/.test(String(npMeta.startDate || '')),
    '新建项目写入 .project_spec.json（插件识别当前工程所属项目）', JSON.stringify(npMeta));
  const tops = await js('window.__pst.newProjectDom().dirs');
  const createdTopDirs = fs.readdirSync(npCreated.path).filter(n => fs.statSync(path.join(npCreated.path, n)).isDirectory());
  check(createdTopDirs.length >= 5 && createdTopDirs.every(d => /^\d{2}_/.test(d)),
    '一级标准目录按 01–08 模板创建', JSON.stringify(createdTopDirs));
  await waitJs('window.__pst.pageName()==="detail"', 8000);
  check((await js('window.__pst.pageName()')) === 'detail', '创建后直接进入新项目详情', await js('window.__pst.pageName()'));
  await waitJs('window.__pst.detailReady()', 15000);
  const emptyDetail = await js('(function(){var el=document.querySelector(".empty-title");return el?el.textContent:"";})()');
  check(/空项目/.test(emptyDetail || ''), '空项目详情标成「空项目 · 待建工程」', emptyDetail);
  const emptyStructTab = await js('(function(){var b=document.querySelector(\'.page-detail .seg button[data-dv="struct"] .n\');return b?b.textContent.trim():"";})()');
  check(emptyStructTab === '8/8', '空项目详情 tab 显示结构 8/8', emptyStructTab);
  await apply({ page: 'all', wallMode: 'list', query: '' });
  const emptyBadges = await js('window.__pst.wallEmptyBadges()');
  check(emptyBadges > 0, '全部项目列表为空项目显示「空项目」标记', emptyBadges);
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const emptyCardAudit = await js('window.__pst.wallCardsAudit()');
  check(!!emptyCardAudit && !!emptyCardAudit.blank && emptyCardAudit.blank.badges.indexOf('空项目') >= 0 &&
    /^0 工程/.test(emptyCardAudit.blank.meta) && emptyCardAudit.blank.height === 186,
    '空项目卡片：0 工程 +「空项目」徽标、高度仍 186px',
    emptyCardAudit && emptyCardAudit.blank && JSON.stringify({ badges: emptyCardAudit.blank.badges, meta: emptyCardAudit.blank.meta, h: emptyCardAudit.blank.height }));
  check(!!emptyCardAudit && emptyCardAudit.blank && emptyCardAudit.blank.shadow === 'none' && emptyCardAudit.overflowX === false,
    '空项目卡片无阴影、网格无溢出', emptyCardAudit && JSON.stringify({ shadow: emptyCardAudit.blank && emptyCardAudit.blank.shadow, scroll: emptyCardAudit.scroll }));
  const createdCard = emptyCardAudit && emptyCardAudit.cards.find(c => c.id === validId);
  check(!!createdCard && createdCard.structure === '结构 8/8' && !/缺 \d+ 个目录/.test(createdCard.badges.join(' ')),
    '新建空项目卡片显示结构 8/8 且无缺目录告警',
    createdCard && JSON.stringify({ structure: createdCard.structure, badges: createdCard.badges }));
  check(!!createdCard && createdCard.time === '今天' && !/—/.test(createdCard.meta),
    '新建空项目卡片角标为今天、卡身时间不是 —',
    createdCard && JSON.stringify({ time: createdCard.time, meta: createdCard.meta }));
  await shot('27-全部项目卡片-空项目边界.png');
  await apply({ page: 'all', wallMode: 'list', query: '' });
  // 新建空项目现在按文件夹时间归入「今天」并排在最前，截图滚到顶部展示。
  await js("(function(){var s=document.querySelector('.page[data-page=\\\"all\\\"] .scroll');if(s)s.scrollTop=0;return true;})()");
  await sleep(250);
  const createdRowTime = await js('(function(){var r=document.querySelector(\'.wrow[data-proj="' + validId + '"] .w-mod\');return r?r.textContent.trim():"";})()');
  check(!!createdRowTime && createdRowTime !== '—', '新建空项目在列表中的最后改动不是 —', createdRowTime);
  await shot('17-创建成功-全部项目-浅色.png');
  await setTheme('dark');
  await apply({ page: 'all', wallMode: 'list', query: '' });
  await js("(function(){var s=document.querySelector('.page[data-page=\\\"all\\\"] .scroll');if(s)s.scrollTop=0;return true;})()");
  await sleep(250);
  await shot('19-创建成功-全部项目-深色.png');
  await setTheme('light');

  /* 长名称边界：临时项目（仅测试根内），验证标题省略、卡片高度与无溢出 */
  const longId = 'P030';
  const longFolder = longId + '_' + stamp + '_长名称客户_这是一个特别长的项目名称用于验证标题省略显示是否正常';
  const longPath = path.join(npEmpty.root, longFolder);
  check(insideTestRoot(longPath), '长名称测试项目位于测试根内（写入前断言）', longPath);
  if (!insideTestRoot(longPath)) throw new Error('长名称测试项目不在测试根内，已中止写入：' + longPath);
  (npFilled.topDirs || []).forEach(d => fs.mkdirSync(path.join(longPath, d), { recursive: true }));
  fs.writeFileSync(path.join(longPath, (npFilled.topDirs || ['01_RAW原始素材'])[0], '长名称验证.aep'), 'x', 'utf8');
  await js('window.__pst.reloadState()');
  await sleep(500);
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const longProj = (await js('window.__pst.projectList()')).find(p => p.id === longId);
  check(!!longProj, '长名称临时项目已扫描到', longProj && longProj.path);
  const longAudit = await js('window.__pst.wallCardsAudit()');
  const longCard = longAudit && longAudit.cards.find(c => c.id === longId);
  check(!!longCard && longCard.nameClipped && longCard.height === 186 && longAudit.overflowX === false,
    '长项目名卡片标题省略、高度 186px、不溢出',
    JSON.stringify(longCard && { name: longCard.name, clipped: longCard.nameClipped, h: longCard.height, scroll: longAudit.scroll }));
  await clipShot('28-全部项目卡片-长名称边界.png', '.page[data-page="all"] .wcard[data-proj="' + longId + '"]');
  fs.rmSync(longPath, { recursive: true, force: true });
  await js('window.__pst.reloadState()');
  await sleep(500);

  /* ============================================================
     RC24：分类文件夹穿透 / 备注单行 / 设为当前 / 标题栏图标 / C4D 图标；RC25：纯时间排序 / 时间显示 / 立即切页
     ============================================================ */

  // 0) 排序：RC25 恢复纯修改时间倒序（组内），重要度不再参与
  const sortGroups = state.recent || [];
  check(sortGroups.length > 0 && sortGroups.every(g => g.items.every((it, i, a) => i === 0 || Number(it.mtime) <= Number(a[i - 1].mtime))),
    '最近改动组内严格按修改时间倒序（重要度不参与排序）');

  // 1) 分类文件夹穿透：项目多套一层（客户分类/Pxxx_...）仍能被扫描到
  const nestedCategory = path.join(npEmpty.root, '客户分类');
  const nestedFolder = 'P031_' + stamp + '_分类客户_嵌套验证片';
  const nestedPath = path.join(nestedCategory, nestedFolder);
  check(insideTestRoot(nestedPath), '嵌套项目位于测试根内（写入前断言）', nestedPath);
  if (!insideTestRoot(nestedPath)) throw new Error('嵌套项目不在测试根内，已中止写入：' + nestedPath);
  fs.mkdirSync(path.join(nestedPath, '03_AE合成工程', '01_主工程文件'), { recursive: true });
  fs.writeFileSync(path.join(nestedPath, '03_AE合成工程', '01_主工程文件', '嵌套验证_主合成.aep'), 'x', 'utf8');
  await js('window.__pst.reloadState()');
  await sleep(600);
  const nestedProj = (await js('window.__pst.projectList()')).find(p => p.id === 'P031');
  check(!!nestedProj && path.resolve(nestedProj.path) === path.resolve(nestedPath),
    '分类文件夹穿透：客户分类/P031 被识别为项目', nestedProj && nestedProj.path);
  check(!!nestedProj && nestedProj.count === 1, '穿透项目内的工程文件被扫描', nestedProj && nestedProj.count);
  await apply({ page: 'all', wallMode: 'list', query: '嵌套' });
  const nestedRow = await js('(function(){var r=document.querySelector(\'.wrow[data-proj="P031"]\');return r?{name:r.querySelector(".w-name").textContent.trim(),meta:r.querySelector(".w-mod").textContent.trim()}:null;})()');
  check(!!nestedRow && nestedRow.name === '嵌套验证片' && nestedRow.meta !== '—', '穿透项目在列表中显示名称与时间', JSON.stringify(nestedRow));
  await shot('29-分类文件夹穿透-嵌套项目.png');

  // 2) 全部项目：设为当前（列表行 / 卡片） + 不再显示主重数量
  await apply({ page: 'all', wallMode: 'list', query: '' });
  const projIndex = {};
  (await js('window.__pst.stateProjects()')).forEach(p => { projIndex[p.id] = p; });
  const rowsAudit = await js('window.__pst.wallRowsAudit()');
  check(Array.isArray(rowsAudit) && rowsAudit.every(r => r.columns === 7 && !r.hasMainKeyCol), '列表删除「主/重」列（7 列）', JSON.stringify(rowsAudit && rowsAudit[0]));
  const activeNow = await js('window.__pst.stateActive()');
  const otherRow = rowsAudit.find(r => !r.current && r.setActive && activeNow && r.id !== activeNow.id);
  check(!!otherRow, '非当前项目的列表行提供「设为当前」按钮', otherRow && otherRow.id);
  if (otherRow) {
    await js('document.querySelector(\'.wrow[data-proj="' + otherRow.id + '"] [data-act="set-active"]\').click()');
    await sleep(650);
    const afterRowSet = await js('window.__pst.stateActive()');
    const rowPersist = await apiCall('window.api.getState()');
    check(!!afterRowSet && afterRowSet.id === otherRow.id, '列表行「设为当前」切换当前激活项目', afterRowSet && afterRowSet.id);
    check(!!rowPersist && rowPersist.ok && projIndex[otherRow.id] &&
      !!((rowPersist.state.config || {}).lastProjectPath) &&
      path.resolve(rowPersist.state.config.lastProjectPath) === path.resolve(projIndex[otherRow.id].path),
      '列表行「设为当前」写入 config.lastProjectPath', rowPersist && rowPersist.state && rowPersist.state.config && rowPersist.state.config.lastProjectPath);
    check(await js('window.__pst.pageName()') === 'all', '列表行「设为当前」不离开全部项目页');
  }
  await apply({ page: 'all', wallMode: 'cards', query: '' });
  const cardAudit24 = await js('window.__pst.wallCardsAudit()');
  check(!!cardAudit24 && cardAudit24.cards.every(c => c.coverMode === 'number' && c.coverText === c.id && parseFloat(c.nameSize) >= 17 && c.setActive !== c.current),
    '卡片封面编号 + 大号项目名，且每张卡有设为当前 / 当前激活', cardAudit24 && JSON.stringify(cardAudit24.cards[0] && { id: cardAudit24.cards[0].id, cover: cardAudit24.cards[0].coverText, size: cardAudit24.cards[0].nameSize, set: cardAudit24.cards[0].setActive }));
  check(!!cardAudit24 && cardAudit24.cards.every(c => !/主|重/.test(c.meta)), '卡片不再显示主工程 / 重点数量', cardAudit24 && JSON.stringify(cardAudit24.cards.map(c => c.meta)));
  check(!!cardAudit24 && cardAudit24.cards.every(c => projIndex[c.id] && (c.coverMode === 'name' ? c.coverText === projIndex[c.id].name : c.coverText === c.id)),
    '卡片封面大字与项目数据一致（编号 / 项目名）');
  const cardTarget = cardAudit24 && cardAudit24.cards.find(c => !c.current && c.setActive);
  if (cardTarget) {
    await js('document.querySelector(\'.wcard[data-proj="' + cardTarget.id + '"] .wcard-set\').click()');
    await sleep(650);
    const afterCardSet = await js('window.__pst.stateActive()');
    const cardPersist = await apiCall('window.api.getState()');
    check(!!afterCardSet && afterCardSet.id === cardTarget.id, '卡片「设为当前」切换当前激活项目', afterCardSet && afterCardSet.id);
    check(!!cardPersist && cardPersist.ok && projIndex[cardTarget.id] &&
      !!((cardPersist.state.config || {}).lastProjectPath) &&
      path.resolve(cardPersist.state.config.lastProjectPath) === path.resolve(projIndex[cardTarget.id].path),
      '卡片「设为当前」写入 config.lastProjectPath', cardPersist && cardPersist.state && cardPersist.state.config && cardPersist.state.config.lastProjectPath);
    check(await js('window.__pst.pageName()') === 'all', '卡片「设为当前」不离开全部项目页');
  }
  await apply({ page: 'all', wallMode: 'list', query: '' });
  await shot('30-全部项目-设为当前.png');

  // 3) 项目详情：页头当前激活 / 设为当前按钮
  const detailOther = projects.find(p => p.id !== markedProj.id) || projects[0];
  await apiCall('window.api.setActiveProject(' + JSON.stringify(markedProj.path) + ')');
  await js('window.__pst.reloadState()');
  await sleep(500);
  await apply({ page: 'detail', detailPath: detailOther.path, detailView: 'eng' });
  const pheadSet = await js('!!document.querySelector(\'.phead-tools [data-act="set-active"]\')');
  check(pheadSet, '详情页头对非当前项目显示「设为当前」按钮');
  if (pheadSet) {
    await js('document.querySelector(\'.phead-tools [data-act="set-active"]\').click()');
    await sleep(650);
    const pheadActive = await js('document.querySelector(".phead-tools .phead-active") ? document.querySelector(".phead-tools .phead-active").textContent.trim() : ""');
    const afterDetailSet = await js('window.__pst.stateActive()');
    const detailPersist = await apiCall('window.api.getState()');
    check(!!afterDetailSet && afterDetailSet.id === detailOther.id && /当前激活/.test(pheadActive),
      '详情页头「设为当前」生效并切换为当前激活状态', JSON.stringify({ active: afterDetailSet && afterDetailSet.id, chip: pheadActive }));
    check(!!detailPersist && detailPersist.ok &&
      !!((detailPersist.state.config || {}).lastProjectPath) &&
      path.resolve(detailPersist.state.config.lastProjectPath) === path.resolve(detailOther.path),
      '详情页头「设为当前」写入 config.lastProjectPath', detailPersist && detailPersist.state && detailPersist.state.config && detailPersist.state.config.lastProjectPath);
  }
  await shot('31-项目详情-当前激活.png');

  // 4) 备注单行：写一条多行备注，列表固定一行 + title 带完整内容
  const noteDetail = await apiCall('window.api.getProjectDetail(' + JSON.stringify(markedProj.path) + ')');
  const noteEng = noteDetail && noteDetail.detail && noteDetail.detail.eng && noteDetail.detail.eng[0];
  check(!!noteEng, '备注测试工程存在', noteEng && noteEng.name);
  if (noteEng) {
    const oldNote = noteEng.note || '';
    const longNote = '第一行：主合成进度与镜头说明\n第二行：注意代理文件路径与字体缺失\n第三行：交付前核对渲染队列、输出用途、代理文件路径、字体缺失、插件版本与客户交付清单，确认无误后再提交最终交付；同时复核代理文件是否全部转码、字体是否打包、输出命名是否符合客户交付规范。';
    const saved = await apiCall('window.api.saveNote(' + JSON.stringify({ projectPath: markedProj.path, relPath: noteEng.relPath, note: longNote, kind: noteEng.kind }) + ')');
    check(!!saved && saved.ok, '多行备注写入成功', JSON.stringify(saved));
    await js('window.__pst.reloadState()');
    await sleep(600);
    await apply({ page: 'recent', query: '' });
    const noteAudit = await js('window.__pst.recentDomStats()');
    const hitTitle = (noteAudit.noteTitles || []).some(t => t.indexOf('第三行') >= 0);
    const heightsOk = Array.isArray(noteAudit.rowHeights) && noteAudit.rowHeights.length > 0 &&
      noteAudit.rowHeights.every(h => h >= 57 && h <= 59);
    const linesOk = Array.isArray(noteAudit.noteLines) && noteAudit.noteLines.length > 0 &&
      noteAudit.noteLines.every(n => n === 1);
    check(heightsOk && linesOk && noteAudit.noteTall === 0 && hitTitle,
      '备注保持单行：行高固定 58px、不因备注拉高，title 含完整内容',
      JSON.stringify({ heights: noteAudit.rowHeights && noteAudit.rowHeights.slice(0, 4), lines: noteAudit.noteLines && noteAudit.noteLines.slice(0, 4), tall: noteAudit.noteTall }));
    const noteMetrics = await js('(function(){var rows=document.querySelectorAll(".page[data-page=recent] .rrow");'
      + 'for(var i=0;i<rows.length;i++){var e=rows[i].querySelector(".rnote");if(!e)continue;'
      + 'var t=e.getAttribute("title")||"";if(t.indexOf("第三行")>=0){var lh=parseFloat(getComputedStyle(e).lineHeight)||16;'
      + 'return {client:e.clientHeight,clientW:e.clientWidth,scrollW:e.scrollWidth,lh:lh,titleLen:t.length};}}return null;})()');
    check(!!noteMetrics && noteMetrics.client <= noteMetrics.lh * 1.5 && noteMetrics.scrollW > noteMetrics.clientW,
      '长备注单行显示并以省略号截断（不撑高行）', JSON.stringify(noteMetrics));
    check(!!noteMetrics && noteMetrics.titleLen >= longNote.length, 'title 携带完整备注（不截断）', noteMetrics && noteMetrics.titleLen);
    await shot('32-最近改动-备注单行.png');
    // 项目详情里的备注同样固定单行、行高 58px（不因备注拉高）。
    await js('window.__pst.openProject(' + JSON.stringify(markedProj.id) + ')');
    check(await waitJs('window.__pst.detailReady()', 15000), '长备注项目的详情读取完成');
    const dNote = await js('window.__pst.detailNoteStats()');
    const dHit = !!(dNote && (dNote.titles || []).some(t => t.indexOf('第三行') >= 0));
    check(!!dNote && dNote.notes > 0 && dNote.whiteSpace === 'nowrap' && dNote.textOverflow === 'ellipsis',
      '项目详情备注 CSS 为单行省略', JSON.stringify({ ws: dNote && dNote.whiteSpace, to: dNote && dNote.textOverflow }));
    check(!!dNote && dNote.heights.length > 0 && dNote.heights.every(h => h >= 57 && h <= 59) &&
      dNote.lines.length > 0 && dNote.lines.every(n => n === 1) && dHit,
      '项目详情备注不拉高行高（58px、单行、title 含完整内容）',
      JSON.stringify({ heights: dNote && dNote.heights.slice(0, 4), lines: dNote && dNote.lines.slice(0, 4), hit: dHit }));
    check(!!dNote && dNote.overflows.some((v, i) => v && String(dNote.titles[i] || '').indexOf('第三行') >= 0),
      '项目详情长备注以省略号截断', JSON.stringify(dNote && dNote.overflows));
    await apiCall('window.api.saveNote(' + JSON.stringify({ projectPath: markedProj.path, relPath: noteEng.relPath, note: oldNote, kind: noteEng.kind }) + ')');
    await js('window.__pst.reloadState()');
    await sleep(500);
  }

  // 5) 时间显示：今天 HH:MM / 昨天 HH:MM / 具体日期（更早保持原格式）；顶部标签立即切页
  await apply({ page: 'recent', query: '' });
  const relExpect = (ms) => {
    const n = Number(ms) || 0;
    if (!isFinite(n) || n <= 0) return '—';
    const now = Date.now();
    const sod = x => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const today = sod(now), mday = sod(n);
    const d = new Date(n), p2 = x => (x < 10 ? '0' : '') + x;
    const hm = p2(d.getHours()) + ':' + p2(d.getMinutes());
    if (mday >= today) return '今天 ' + hm;
    if (mday >= today - 86400000) return '昨天 ' + hm;
    if (d.getFullYear() === new Date(now).getFullYear()) {
      return p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + hm;
    }
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  };
  const timeRows = await js('window.__pst.recentTimeRows()');
  const timeMismatch = Array.isArray(timeRows)
    ? timeRows.filter(r => !r || r.text !== relExpect(r.mtime)).slice(0, 5) : [{ text: 'n/a' }];
  const timeTexts = (timeRows || []).map(r => r && r.text);
  check(Array.isArray(timeRows) && timeRows.length > 0 && timeMismatch.length === 0,
    '最近改动逐行时间与修改时间一致（今天 HH:MM / 昨天 HH:MM / MM-DD HH:mm）', JSON.stringify(timeMismatch));
  check(timeTexts.some(t => /^今天 \d{2}:\d{2}$/.test(t)) && timeTexts.some(t => /^昨天 \d{2}:\d{2}$/.test(t)),
    '最近改动同时出现「今天 HH:MM」与「昨天 HH:MM」', JSON.stringify(timeTexts.slice(0, 8)));
  check(timeTexts.some(t => /^\d{2}-\d{2} \d{2}:\d{2}$/.test(t)) || timeTexts.some(t => /^\d{4}-\d{2}-\d{2}$/.test(t)),
    '超过两天的工程显示具体日期（同年带时分）', JSON.stringify(timeTexts.slice(-6)));
  await apply({ page: 'all', wallMode: 'list', query: '' });
  // 清掉已缓存的详情，确保点击「项目详情」时一定先显示加载占位，再异步到位。
  await js('window.__pst.forgetDetail()');
  const navNow = await js('(function(){var t0=performance.now();var el=document.querySelector(".navi[data-page=detail]");if(!el)return {ms:-1,page:""};el.click();'
    + 'var d=document.querySelector(".page[data-page=detail] .detail-loading");'
    + 'return {ms:performance.now()-t0,page:window.__pst.pageName(),loading:!!d,text:d?d.textContent.trim():""};})()');
  check(!!navNow && navNow.page === 'detail' && navNow.loading === true && /正在读取工程/.test(navNow.text) && navNow.ms < 250,
    '点击顶部「项目详情」立即切页并显示「正在读取工程…」占位', JSON.stringify(navNow));
  check(await waitJs('window.__pst.detailReady()', 15000), '详情数据异步加载完成，detailPending 已清除', await js('window.__pst.detailPending()'));
  const detailTimes = await js('window.__pst.detailTimeRows()');
  const detailTimeMismatch = Array.isArray(detailTimes)
    ? detailTimes.filter(r => !r || r.text !== relExpect(r.mtime)).slice(0, 5) : [{ text: 'n/a' }];
  check(Array.isArray(detailTimes) && detailTimes.length > 0 && detailTimeMismatch.length === 0,
    '项目详情工程时间与修改时间一致（今天 HH:MM / 昨天 HH:MM / 具体日期）', JSON.stringify(detailTimeMismatch));
  await waitJs('!!document.querySelector(".phead-name")', 15000);

  // 6) 标题栏图标 = 软件图标；C4D 图标不再回退到通用 32×32 Windows 图标
  const brandIcon = await js('(function(){var i=document.querySelector(".tb-brand .tb-logo");return i?{tag:i.tagName,src:i.getAttribute("src"),w:i.naturalWidth,h:i.naturalHeight}:null;})()');
  check(!!brandIcon && brandIcon.tag === 'IMG' && /app-icon\.png$/.test(brandIcon.src) && brandIcon.w >= 128,
    '标题栏左上角使用软件图标（非文字占位）', JSON.stringify(brandIcon));
  const c4dIcon = await js('(function(){var i=document.querySelector(\'.rrow .kicon img[data-kind="C4D"], .erow .kicon img[data-kind="C4D"]\');if(!i)return null;return {src:i.getAttribute("src"),w:i.naturalWidth,h:i.naturalHeight};})()');
  check(!!c4dIcon && (/icons\/c4d\.svg$/.test(c4dIcon.src) || (c4dIcon.w >= 40 && c4dIcon.h >= 40)),
    'C4D 工程图标使用随包品牌图标或 ≥40px 真实图标，不再显示通用 32×32', JSON.stringify(c4dIcon));

  /* ============================================================
     7. 回归：外壳 / 无阴影 / 对比度
     ============================================================ */
  await apply({ page: 'detail', detailPath: npCreated ? npCreated.path : markedProj.path, detailView: 'eng' });
  await shot('18-创建成功-详情-浅色.png');

  const shadow = await js('window.__pst.shadowAudit()');
  check(!!shadow && shadow.cssDecls === 0 && shadow.computed === 0, '全站阴影为 0', JSON.stringify(shadow && { css: shadow.cssDecls, computed: shadow.computed }));
  const contrast = await js('window.__pst.textContrastAudit()');
  check(!!contrast && contrast.failures.length === 0, '全站文字对比度全部达标', JSON.stringify(contrast && { checked: contrast.checked, failures: contrast.failures.slice(0, 3) }));

  return finish();
}

module.exports = { runShotCapture };
