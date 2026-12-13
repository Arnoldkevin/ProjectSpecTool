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
  check(!!rh && rh.rowParts && rh.rowParts.mark && rh.rowParts.file && rh.rowParts.name && rh.rowParts.project &&
    rh.rowParts.kindIcon && rh.rowParts.time && !rh.rowParts.kindText && rh.rowParts.timeRight === 'right',
    '行内容自解释：标记 / 文件图标 / 文件名+备注 / 项目 chip / 软件图标 / 时间右对齐',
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

  /* 非法字符替换 */
  await setInput('#np-name', '非法/名称*测试');
  await waitJs('window.__pst.newProjectPreview() && window.__pst.newProjectPreview().folderName.indexOf("非法-名称-测试") >= 0', 6000);
  const npIllegal = await js('window.__pst.newProjectPreview()');
  check(!!npIllegal && !/[\\/:*?"<>|]/.test(npIllegal.folderName) && npIllegal.folderName.indexOf('非法-名称-测试') >= 0,
    '项目名称非法字符被替换，不产生路径分隔符', npIllegal && npIllegal.folderName);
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
  const createdFs = npCreated ? fileCount(npCreated.path) : null;
  check(!!createdFs && createdFs.files === 0 && createdFs.dirs >= 6,
    '创建后目录存在、文件数为 0、标准子目录已建', JSON.stringify(createdFs));
  const tops = await js('window.__pst.newProjectDom().dirs');
  const createdTopDirs = fs.readdirSync(npCreated.path).filter(n => fs.statSync(path.join(npCreated.path, n)).isDirectory());
  check(createdTopDirs.length >= 5 && createdTopDirs.every(d => /^\d{2}_/.test(d)),
    '一级标准目录按 01–08 模板创建', JSON.stringify(createdTopDirs));
  await waitJs('window.__pst.pageName()==="detail"', 8000);
  check((await js('window.__pst.pageName()')) === 'detail', '创建后直接进入新项目详情', await js('window.__pst.pageName()'));
  const emptyDetail = await js('(function(){var el=document.querySelector(".empty-title");return el?el.textContent:"";})()');
  check(/空项目/.test(emptyDetail || ''), '空项目详情标成「空项目 · 待建工程」', emptyDetail);
  await apply({ page: 'all', wallMode: 'list', query: '' });
  const emptyBadges = await js('window.__pst.wallEmptyBadges()');
  check(emptyBadges > 0, '全部项目列表为空项目显示「空项目」标记', emptyBadges);
  await js("(function(){var s=document.querySelector('.page[data-page=\\\"all\\\"] .scroll');if(s)s.scrollTop=s.scrollHeight;return true;})()");
  await sleep(250);
  await shot('17-创建成功-全部项目-浅色.png');
  await setTheme('dark');
  await apply({ page: 'all', wallMode: 'list', query: '' });
  await js("(function(){var s=document.querySelector('.page[data-page=\\\"all\\\"] .scroll');if(s)s.scrollTop=s.scrollHeight;return true;})()");
  await sleep(250);
  await shot('19-创建成功-全部项目-深色.png');
  await setTheme('light');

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
