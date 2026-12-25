'use strict';

/* regression-rc23.js — RC23 真机回归（v4 版式 + 新建项目）
 *
 * 由 main.js 的 runCapture 在 PST_RC23_REG 模式下调用：
 *   write            写操作：标记 / 备注 / 改名，全部落在 PST_E2E_ROOT 临时根目录
 *   onboarding-full  完整首次引导（四步 + 示例项目 + 设置五节 + 详情页）
 *   onboarding-empty 空目录首次启动 + 跳过引导
 *   olduser          老用户升级：已有根目录但没有 onboardingCompleted
 *
 * 所有写操作只发生在临时根目录与 PST_USER_DATA；真实项目目录与插件目录由
 * scripts/run-rc23-regression.js 在运行前后做快照比对。
 */

const fs = require('fs');
const path = require('path');

function sameRel(a, b) {
  return String(a).replace(/\//g, '\\').toLowerCase() === String(b).replace(/\//g, '\\').toLowerCase();
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}
function countTree(root) {
  let files = 0, dirs = 0;
  (function walk(d, depth) {
    if (depth > 9) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      if (ent.isDirectory()) { dirs++; walk(path.join(d, ent.name), depth + 1); }
      else files++;
    }
  })(root, 0);
  return { files, dirs };
}

async function runRegression(ctx) {
  const win = ctx.win;
  const dir = ctx.dir;
  const mode = String(process.env.PST_RC23_REG || '');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc23-reg] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const js = code => win.webContents.executeJavaScript(code);
  const apiCall = expr => js('(async function(){try{return await (' + expr + ')}catch(e){return {__err:String(e && (e.stack || e))}}})()');
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 12000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(120);
    }
    return false;
  };
  const click = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const textOf = sel => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');return e?e.textContent:"";})()');
  const apply = async spec => {
    await js('window.__pst.apply(' + JSON.stringify(spec) + ')');
    await sleep(240);
  };
  const shot = async name => {
    try { win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); } catch (e) {}
    await sleep(260);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name), img.toPNG());
  };
  const rectLike = (a, b) => !!(a && b && Math.abs(a.left - b.left) <= 1 && Math.abs(a.right - b.right) <= 1);

  /* Item 21：时间显示期望（与主进程 fmtRelative / 渲染层 relFromMs 同一规则）。
     今天 -> 今天 HH:MM；昨天 -> 昨天 HH:MM（本地自然日）；更早保持原格式；title 为完整 YYYY-MM-DD HH:MM:SS。 */
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const startOfDayLocal = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const hmOfLocal = d => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const dayBucketLocal = (ms, now) => {
    const today = startOfDayLocal(now == null ? Date.now() : now);
    const mday = startOfDayLocal(Number(ms) || 0);
    if (mday >= today) return 'today';
    if (mday >= today - 86400000) return 'yesterday';
    return 'earlier';
  };
  const relExpect = (ms, now) => {
    const t = Number(ms) || 0;
    if (!isFinite(t) || t <= 0) return '—';
    const ref = now == null ? Date.now() : now;
    const d = new Date(t);
    const bucket = dayBucketLocal(t, ref);
    if (bucket === 'today') return '今天 ' + hmOfLocal(d);
    if (bucket === 'yesterday') return '昨天 ' + hmOfLocal(d);
    if (d.getFullYear() === new Date(ref).getFullYear()) return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + hmOfLocal(d);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };
  const fullExpect = ms => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  };
  const timeRowsAudit = (rows, now) => {
    const list = rows || [];
    const res = { count: list.length, today: 0, yesterday: 0, earlier: 0, todayFormatted: 0, yesterdayFormatted: 0,
      olderShapeOk: true, titlesOk: true, bareDay: 0, problems: [] };
    list.forEach((r, i) => {
      const t = Number(r.mtime) || 0;
      const bucket = dayBucketLocal(t, now);
      res[bucket]++;
      const exp = relExpect(t, now);
      const expTitle = fullExpect(t);
      const text = String(r.text || '');
      const title = String(r.title || '');
      if (text === '今天' || text === '昨天') res.bareDay++;
      if (bucket === 'today') {
        if (/^今天 (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) && text === exp) res.todayFormatted++;
      } else if (bucket === 'yesterday') {
        if (/^昨天 (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) && text === exp) res.yesterdayFormatted++;
      } else {
        const d = new Date(t);
        const sameYear = d.getFullYear() === new Date(now).getFullYear();
        const shapeOk = sameYear ? /^\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/.test(text) : /^\d{4}-\d{2}-\d{2}$/.test(text);
        if (!shapeOk || text !== exp) res.olderShapeOk = false;
      }
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(title) || title !== expTitle) res.titlesOk = false;
      if (text !== exp || title !== expTitle) res.problems.push({ i, text, exp, title, expTitle, mtime: t });
    });
    return res;
  };

  const tempRoot = process.env.PST_E2E_ROOT;
  const insidePath = (parent, child) => {
    if (!parent || !child) return false;
    const p = path.resolve(parent).toLowerCase();
    const c = path.resolve(child).toLowerCase();
    return c === p || c.indexOf(p + path.sep) === 0;
  };
  let origDialog = null;

  try {
    fs.mkdirSync(dir, { recursive: true });
    const loaded = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
    check(loaded, '应用启动并加载界面状态');
    const version = await js('window.__pst.stateVersion()');
    check(version === '3.0.0-rc.46', '运行版本 3.0.0-rc.46', version);

    /* RC23 全局静态审计：顶栏胶囊 / 去阴影 / 对比度 / 无暖纸色 */
    // 顶栏胶囊只在 top 布局可见；重启保留侧栏的用例先临时切回 top 测量，测完恢复。
    const navAtStart = await js('window.__pst.appliedNavLayout()');
    if (navAtStart === 'side') await apply({ navLayout: 'top' });
    const tb0 = await js('window.__pst.topbarInfo()');
    check(!!tb0 && tb0.height === 56 && tb0.pillCount === 4 && tb0.centerOffset <= 0.5,
      'RC23 顶栏 56px、四胶囊居中', tb0 && JSON.stringify({ h: tb0.height, count: tb0.pillCount, off: tb0.centerOffset }));
    const pills0 = await js('window.__pst.pillInfo()');
    check(Array.isArray(pills0) && pills0.length === 4 && pills0.every(p => p.icon && p.iconW >= 13.5 && p.iconW <= 15.5 && p.gap >= 6.5 && p.gap <= 8.5 && p.centerDelta <= 0.5),
      '四胶囊 14px 图标、7–8px 间距、文字中心偏差 ≤0.5px',
      JSON.stringify(pills0 && pills0.map(p => ({ page:p.page, w:p.iconW, gap:p.gap, delta:p.centerDelta }))));
    const shadow0 = await js('window.__pst.shadowAudit()');
    check(!!shadow0 && shadow0.cssDecls === 0 && shadow0.computed === 0, '全站阴影为 0', JSON.stringify(shadow0));
    const contrast0 = await js('window.__pst.contrastAudit()');
    check(!!contrast0 && contrast0.mutedPaper >= 4.5 && contrast0.mutedSurface >= 4.5 && contrast0.mutedSunken >= 4.5 && contrast0.primaryHover >= 4.5,
      'RC23 弱化文字 ≥4.5、主按钮 hover ≥4.5', JSON.stringify(contrast0 && { mutedPaper:contrast0.mutedPaper, mutedSurface:contrast0.mutedSurface, mutedSunken:contrast0.mutedSunken, primaryHover:contrast0.primaryHover }));
    const warm0 = await js('window.__pst.themeAudit()');
    check(!!warm0 && warm0.warmCount === 0, '无 RC20 暖纸色残留', warm0 && warm0.warmSamples.join(' | '));
    if (navAtStart === 'side') {
      await apply({ navLayout: 'side' });
      check((await js('window.__pst.appliedNavLayout()')) === 'side', '审计后恢复侧栏布局', await js('window.__pst.appliedNavLayout()'));
    }

    /* ================================================================
       写操作
       ================================================================ */
    if (mode === 'write') {
      const root = await js('window.__pst.stateRoot()');
      check(!!tempRoot && root && path.resolve(root).toLowerCase() === path.resolve(tempRoot).toLowerCase(),
        '写入测试运行在临时根目录', root);
      if (!tempRoot || path.resolve(root).toLowerCase() !== path.resolve(tempRoot).toLowerCase()) {
        throw new Error('拒绝在非临时根目录执行写入测试');
      }

      const all = [];
      for (const g of await js('window.__pst.stateRecent()')) for (const it of g.items) all.push(it);
      const ae = all.find(it => it.kind === 'AE' && it.projId !== 'P018' && !/(^|[\\/])00_测试草稿([\\/]|$)/.test(it.relPath))
        || all.find(it => it.kind === 'AE' && !/(^|[\\/])00_测试草稿([\\/]|$)/.test(it.relPath))
        || all.find(it => it.kind === 'AE');
      check(!!ae, '找到可测试的 AE 工程', ae && ae.relPath);
      if (!ae) throw new Error('没有可测试的 AE 工程');

      const notesPath = path.join(ae.projPath, '.project_notes.json');
      const findItem = () => {
        const obj = readJson(notesPath);
        return { obj, item: obj && Array.isArray(obj.items) ? obj.items.find(x => sameRel(x.relPath, ae.relPath)) : null };
      };

      await apply({ page: 'recent', select: ae.key });
      check(await waitJs('!!document.querySelector(".insp .notebox")', 8000), '选中工程后右侧展开检查器');

      // 标记写入 / 取消 / 恢复
      check(await click('.markpick [data-mark="key"]'), '检查器提供标记按钮');
      let got = null;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.star === 'key') break; await sleep(100); }
      check(got && got.item && got.item.star === 'key', '标记写入 .project_notes.json', got && got.item && got.item.star);
      check(got && got.obj && got.obj.customTop && got.obj.customTop.keep === true, '标记写入保留顶层未知字段');
      check(got && got.item && got.item.extraFlag === 'keep-me', '标记写入保留条目未知字段');
      check(await waitJs('!!document.querySelector(\'.markpick [data-mark="key"][aria-pressed="true"]\')', 5000), '检查器标记选中态同步');

      await click('.markpick [data-mark="key"]');
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.star === '') break; await sleep(100); }
      check(got && got.item && got.item.star === '', '再次点击同一标记可取消并持久化');

      await click('.markpick [data-mark="key"]');
      let remarked = false;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.star === 'key') { remarked = true; break; } await sleep(100); }
      check(remarked, '取消后可重新标记');

      const badgeInfo = await js('window.__pst.markBadgeInfo()');
      check(!!badgeInfo && badgeInfo.w === 26 && badgeInfo.svg, '标记为 26px SVG 图标徽章', JSON.stringify(badgeInfo));
      check(await js('window.__pst.markBadgeCount()') > 0, '列表渲染标记图标', await js('window.__pst.markBadgeCount()'));

      // 备注：失焦保存
      const note1 = 'RC23 备注 ' + Date.now() + '\n第二行：<>&"';
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(note1) +
        ';t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new FocusEvent("focusout",{bubbles:true}));t.blur();return true;})()');
      let noteOk = false;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.note === note1) { noteOk = true; break; } await sleep(100); }
      check(noteOk, '备注失焦保存到项目文件');
      check(got && got.obj && got.obj.customTop && got.obj.customTop.keep === true, '备注写入后仍保留未知字段');
      const rowNote = await js('(function(){var e=document.querySelector(".rrow[aria-selected=\\"true\\"] .rnote");return e?e.textContent:"";})()');
      check(rowNote && rowNote.indexOf('RC23 备注') >= 0, '列表备注首行同步更新', rowNote);

      // 备注：Ctrl+Enter
      const note2 = 'RC23 CtrlEnter ' + Date.now();
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(note2) +
        ';t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true,bubbles:true}));return true;})()');
      let ctrlOk = false;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.note === note2) { ctrlOk = true; break; } await sleep(100); }
      check(ctrlOk, 'Ctrl+Enter 保存备注');

      // 备注：保存按钮（未改动禁用 / 改动可用 / 保存后禁用）
      check(await js('!!document.getElementById("note-save")'), '工程备注提供保存按钮');
      check(await js('document.getElementById("note-save").disabled') === true, '工程备注未改动时保存按钮禁用');
      const note3 = 'RC23 按钮保存 ' + Date.now();
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(note3) +
        ';t.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await js('!document.getElementById("note-save").disabled'), '工程备注改动后保存按钮可用');
      await click('#note-save');
      let btnSaved = false;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.note === note3) { btnSaved = true; break; } await sleep(100); }
      check(btnSaved, '保存按钮写入工程备注');
      check(await js('document.getElementById("note-save").disabled') === true, '保存后工程备注按钮回到禁用');
      check((await textOf('#note-status')) === '已保存', '保存后显示「已保存」', await textOf('#note-status'));

      // 保存竞态：改 A 后立刻点 B，B 不能被写成「已保存 / 按钮可用」
      await apply({ page: 'recent' });
      const raceKeys = await js('Array.prototype.map.call(document.querySelectorAll(".rrow"),function(e){return e.dataset.key;}).slice(0,2)');
      check(raceKeys.length === 2, '竞态用例找到两个工程 A/B', raceKeys.join(' | '));
      if (raceKeys.length === 2) {
        const raceA = raceKeys[0], raceB = raceKeys[1];
        const raceItem = all.find(x => x.key === raceA);
        await apply({ page: 'recent', select: raceA });
        const raceNote = 'RC23 竞态 A ' + Date.now();
        await js('(function(){var t=document.getElementById("note-edit");if(!t)return false;'
          + 't.value=' + JSON.stringify(raceNote) + ';t.dispatchEvent(new Event("input",{bubbles:true}));'
          + 't.dispatchEvent(new FocusEvent("focusout",{bubbles:true}));'
          + 'var rows=document.querySelectorAll(".rrow");for(var i=0;i<rows.length;i++){if(rows[i].dataset.key!==' + JSON.stringify(raceA) + '){rows[i].dispatchEvent(new MouseEvent("click",{bubbles:true}));break;}}'
          + 'return true;})()');
        await waitJs('(function(){var t=document.getElementById("note-edit");return !!t&&t.dataset.key!==' + JSON.stringify(raceA) + ';})()', 4000);
        const raceUi = await js('(function(){var t=document.getElementById("note-edit");var s=document.getElementById("note-status");var b=document.getElementById("note-save");'
          + 'return {key:t?t.dataset.key:"",status:s?s.textContent:"",disabled:b?b.disabled:null};})()');
        check(raceUi.key === raceB, '竞态：点 B 后检查器切换到 B', raceUi.key);
        let raceSaved = false;
        for (let i = 0; i < 80; i++) {
          if (raceItem) {
            const obj = readJson(path.join(raceItem.projPath, '.project_notes.json'));
            const itm = obj && Array.isArray(obj.items) ? obj.items.find(x => sameRel(x.relPath, raceItem.relPath)) : null;
            if (itm && itm.note === raceNote) { raceSaved = true; break; }
          }
          await sleep(100);
        }
        check(raceSaved, '竞态：A 的备注仍然成功落盘');
        const raceUi2 = await js('(function(){var t=document.getElementById("note-edit");var s=document.getElementById("note-status");var b=document.getElementById("note-save");'
          + 'return {key:t?t.dataset.key:"",status:s?s.textContent:"",disabled:b?b.disabled:null};})()');
        check(raceUi2.key === raceB && raceUi2.status !== '已保存', '竞态：B 不出现「已保存」', raceUi2.key + ' / ' + raceUi2.status);
        check(raceUi2.disabled === true, '竞态：B 保存按钮不为可用', raceUi2.disabled);
      }

      // 工程改名
      await apply({ page: 'recent', select: ae.key });
      const newContent = 'RC23改名' + (Date.now() % 1000);
      const plan = ctx.computeRenamePlan(ae.projPath, ae.relPath, newContent);
      check(plan && plan.ok, '改名预览通过校验', plan && (plan.previewName || plan.error));

      await click('[data-act="rename-open"]');
      check(await waitJs('!!document.getElementById("rename-input")', 6000), '检查器可打开改名面板');

      await js('(function(){var i=document.getElementById("rename-input");i.focus();i.value="bad/name";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(800);
      const badErr = await textOf('#rename-err');
      const badDisabled = await js('document.getElementById("rename-confirm").disabled');
      check(/非法字符/.test(badErr), '界面提示非法字符', badErr);
      check(badDisabled === true, '非法名称时确认按钮禁用');

      await js('(function(){var i=document.getElementById("rename-input");i.focus();i.value=' + JSON.stringify(newContent) +
        ';i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(800);
      const prevName = await textOf('#rename-prev-name');
      check(prevName === plan.previewName, '实时文件名预览正确', prevName);

      const oldPath = path.join(ae.projPath, ae.relPath);
      await click('#rename-confirm');
      let renamed = false;
      for (let i = 0; i < 80; i++) {
        if (plan.ok && fs.existsSync(plan.previewPath) && !fs.existsSync(oldPath)) { renamed = true; break; }
        await sleep(100);
      }
      check(renamed, '确认后真实重命名工程文件', plan && plan.previewName);
      check((await js('window.__pst.renamingKey()')) === null, '改名完成后退出编辑态');
      const renamedNote = readJson(notesPath);
      const newRelPath = path.relative(ae.projPath, plan.previewPath);
      const newItem = renamedNote && renamedNote.items && renamedNote.items.find(x => sameRel(x.relPath, newRelPath));
      check(!!newItem, '改名后备注条目跟随新文件名', plan && plan.previewName);
      const selectedAfter = await js('window.__pst.selectedKey()');
      check(selectedAfter && String(selectedAfter).toLowerCase().indexOf(String(newContent).toLowerCase()) >= 0,
        '改名后列表选中新文件', selectedAfter);
      await shot('write-rename.png');

      // 筛选 / 搜索 / 键盘 / Esc
      await apply({ page: 'recent' });
      const totalRows = await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length');
      check(totalRows > 0, '最近改动渲染真实工程行', totalRows);
      const rcRecentTimes = await js('window.__pst.recentTimeRows()');
      const rcRecentAudit = timeRowsAudit(rcRecentTimes, Date.now());
      check(rcRecentAudit.count === totalRows && rcRecentAudit.count > 0 && rcRecentAudit.today > 0 &&
        rcRecentAudit.todayFormatted === rcRecentAudit.today && rcRecentAudit.problems.length === 0 &&
        rcRecentAudit.bareDay === 0 && rcRecentAudit.titlesOk,
        '最近改动行：今天工程显示具体「今天 HH:MM」而非仅「今天」，title 完整日期时间',
        JSON.stringify({ audit: { today: rcRecentAudit.today, todayFormatted: rcRecentAudit.todayFormatted, titlesOk: rcRecentAudit.titlesOk }, problems: rcRecentAudit.problems.slice(0, 5), sample: rcRecentTimes.slice(0, 4) }));
      await js('(function(){var i=document.querySelector(\'[data-q="recent"]\');i.value="AE";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(400);
      const searched = await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length');
      check(searched > 0 && searched < totalRows, '搜索可过滤工程列表', totalRows + ' -> ' + searched);
      await js('(function(){var i=document.querySelector(\'[data-q="recent"]\');i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(300);
      await click('[data-seg="kind"][data-val="AE"]');
      await sleep(300);
      const aeOnly = await js('Array.prototype.every.call(document.querySelectorAll(\'.page[data-page="recent"] .rrow .kicon img[data-kind]\'),function(e){return e.dataset.kind==="AE";})');
      check(aeOnly, '按 AE 类型筛选只显示 AE 工程（行内软件图标）');
      await click('[data-seg="kind"][data-val="all"]');
      await sleep(300);

      await js('(function(){var e=document.querySelector(".rrow");e.dispatchEvent(new MouseEvent("click",{bubbles:true}));return true;})()');
      await sleep(300);
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))');
      await sleep(300);
      const navSel = await js('window.__pst.selectedKey()');
      check(!!navSel, '↑↓ 可在工程间切换选中', navSel);
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      await sleep(300);
      check(!(await js('!!document.querySelector(".insp")')), 'Esc 收起检查器');

      // 详情页三视图
      const projects = await js('window.__pst.stateProjects()');
      const detailProj = projects.find(p => all.some(it => it.projId === p.id && it.kind === 'AE')) || projects[0];
      await apply({ page: 'detail', detailPath: detailProj.path });
      check(await waitJs('!!document.querySelector(".phead-name")', 10000), '项目详情渲染页头');
      const nums = await js('document.querySelectorAll(".phead-stats .pstat").length');
      check(nums === 0, '详情页头不再有右上独立大数字块', nums);
      check(await js('!document.querySelector(".phead-chips") && !!document.querySelector(".phead-aux")'), '详情页头无 54px 统计条，改为辅助行');
      check(await js('getComputedStyle(document.querySelector(".phead-aux")).fontSize === "12px"'), '详情辅助行字号 12px');
      check(await js('Array.prototype.every.call(document.querySelectorAll(".page-detail .secbar .seg button"),function(b){return !!b.querySelector(".n");})'), '详情 tabs 三段都带计数');
      check(await js('document.querySelectorAll("#detail-proj-switch option").length === ' + projects.length),
        '切换项目下拉包含全部项目', projects.length);
      /* Item 21：相对时间模式下详情工程表今天项目显示「今天 HH:MM」而非仅「今天」，title 完整日期时间 */
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'eng' });
      await waitJs('!!document.querySelector(".page-detail .erow")', 8000);
      const rcEngTimes = await js('window.__pst.detailTimeRows()');
      const rcEngAudit = timeRowsAudit(rcEngTimes, Date.now());
      check(rcEngAudit.count > 0 && rcEngAudit.today > 0 && rcEngAudit.todayFormatted === rcEngAudit.today &&
        rcEngAudit.problems.length === 0 && rcEngAudit.bareDay === 0 && rcEngAudit.titlesOk,
        '详情工程表：今天工程显示具体「今天 HH:MM」而非仅「今天」，title 完整日期时间',
        JSON.stringify({ audit: { count: rcEngAudit.count, today: rcEngAudit.today, todayFormatted: rcEngAudit.todayFormatted, titlesOk: rcEngAudit.titlesOk }, problems: rcEngAudit.problems.slice(0, 5), sample: rcEngTimes.slice(0, 4) }));
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'eng', detailKind: 'AE' });
      const engKinds = await js('Array.prototype.map.call(document.querySelectorAll(".erow"),function(e){return e.dataset.kind;})');
      check(engKinds.length > 0 && engKinds.every(k => k === 'AE'), '工程视图类型筛选只显示 AE', engKinds.length + ' 行');
      const segGap = await js('(function(){var s=document.querySelector(".page-detail .secbar .seg"),c=document.querySelector(".page-detail .filterrow .fchip");'
        + 'if(!s||!c)return -1;return Math.round(c.getBoundingClientRect().top-s.getBoundingClientRect().bottom);})()');
      check(segGap === 24, '详情分段与筛选行间距 24px', segGap);
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'out', detailOutCat: 'FINAL' });
      const outCats = await js('window.__pst.outputRowCats()');
      check(outCats.every(c => c === 'FINAL'), '产出视图 FINAL 分类过滤', outCats.length + ' 行');
      let styleOutProj = null, outKeys = [];
      for (const p of projects) {
        await apply({ page: 'detail', detailPath: p.path, detailView: 'out', detailOutCat: 'all' });
        await sleep(180);
        const ks = await js('window.__pst.detailOutputKeys()');
        if (ks && ks.length) { styleOutProj = p; outKeys = ks; break; }
      }
      check(!!styleOutProj, '找到含产出文件的测试项目', outKeys.length + ' 个产出');
      if (styleOutProj) await apply({ page: 'detail', detailPath: styleOutProj.path, detailView: 'out', detailOutCat: 'all', outputSelected: outKeys[outKeys.length - 1].key });
      await sleep(250);
      const outStyle = await js('(function(){var rows=document.querySelectorAll(".ogrp > .orow");if(!rows.length)return null;'
        + 'var f=getComputedStyle(rows[0]),l=getComputedStyle(rows[rows.length-1]);'
        + 'var sel=document.querySelector(".orow[aria-selected=\\"true\\"]");'
        + 'var scs=sel?getComputedStyle(sel):null;'
        + 'return {tl:f.borderTopLeftRadius,bl:l.borderBottomLeftRadius,sel:!!sel,shadow:scs?scs.boxShadow:"",outline:scs?scs.outlineWidth+" "+scs.outlineStyle:""};})()');
      check(!!outStyle && parseInt(outStyle.tl, 10) >= 10 && parseInt(outStyle.bl, 10) >= 10 && outStyle.sel &&
        outStyle.shadow === 'none' && /^1px solid/.test(outStyle.outline),
        '产出列表首末行 10px 圆角且选中 1px 描边（无阴影）', JSON.stringify(outStyle));
      /* Item 21：产出列表与产出检查器今天/昨天显示具体修改时间（今天 HH:MM / 昨天 HH:MM），更早保持原格式 */
      if (styleOutProj && outKeys.length) {
        const selOutKey = outKeys[outKeys.length - 1].key;
        const outTimeRows = await js('window.__pst.outputTimeRows()');
        const outTimeNow = Date.now();
        const outTimeAudit = timeRowsAudit(outTimeRows, outTimeNow);
        const outTimeTl = await js('window.__pst.tableTimeLayout()');
        const outInspTime = await js('(function(){var dts=document.querySelectorAll("#inspector dl.kv dt");for(var i=0;i<dts.length;i++){if(dts[i].textContent.trim()==="修改时间"){var dd=dts[i].nextElementSibling;return dd?{text:dd.textContent.trim(),title:dd.getAttribute("title")||""}:null;}}return null;})()');
        const selOutRow = outTimeRows.find(r => r.key === selOutKey);
        const outInspOk = !!selOutRow && !!outInspTime && outInspTime.text === selOutRow.text &&
          outInspTime.title === fullExpect(selOutRow.mtime) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(outInspTime.title);
        check(outTimeAudit.count === 2 && outTimeAudit.today >= 1 && outTimeAudit.yesterday >= 1 &&
          outTimeAudit.todayFormatted === outTimeAudit.today && outTimeAudit.yesterdayFormatted === outTimeAudit.yesterday &&
          outTimeAudit.olderShapeOk && outTimeAudit.titlesOk && outTimeAudit.bareDay === 0 &&
          outTimeAudit.problems.length === 0 &&
          outTimeTl && outTimeTl.count === 2 && outTimeTl.wrapped === 0 && outTimeTl.truncated === 0 &&
          outInspOk,
          '产出列表与产出检查器：今天「今天 HH:MM」/ 昨天「昨天 HH:MM」/ 更早保持原格式，title 完整日期时间，产出表时间单元格不折行不截断，检查器「修改时间」与选中行一致',
          JSON.stringify({ audit: { today: outTimeAudit.today, yesterday: outTimeAudit.yesterday, todayFormatted: outTimeAudit.todayFormatted, yesterdayFormatted: outTimeAudit.yesterdayFormatted, titlesOk: outTimeAudit.titlesOk }, rows: outTimeRows, tl: outTimeTl && { count: outTimeTl.count, wrapped: outTimeTl.wrapped, truncated: outTimeTl.truncated }, insp: outInspTime, problems: outTimeAudit.problems.slice(0, 5) }));
      }
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'struct' });
      const srows = await js('document.querySelectorAll(".srow").length');
      check(srows > 0, '结构视图逐目录检查', srows + ' 个目录');
      const stats = await js('window.__pst.stateStats()');
      check(stats.totalProjects === 5, '写入测试根目录为 5 个项目（含 2 个同客户空项目）', stats.totalProjects);

      /* ---- RC23：全窗设置 / 单外观入口 11 项（RC24 增加卡片封面） / 时间分组折叠 / 产出检查器与备注 ---- */
      check(await js('window.__pst.titlebarHasSearch()') === false, '标题栏 DOM 中没有假搜索框');
      const shellTb = await js('window.__pst.topbarInfo()');
      check(!!shellTb && shellTb.height === 56 && shellTb.pillCount === 4 && shellTb.centerOffset <= 0.5,
        '顶栏 56px、四枚胶囊居中', shellTb && JSON.stringify({ h: shellTb.height, pills: shellTb.pillCount, off: shellTb.centerOffset }));
      check(await js('window.__pst.appliedNavLayout()') === 'top', '默认顶部导航 data-nav=top');
      const shellTgl = await js('window.__pst.navToggleInfo()');
      check(!!shellTgl && shellTgl.displayed && shellTgl.width === 30 && shellTgl.height === 30, '侧栏切换按钮 30×30', JSON.stringify(shellTgl));
      check(await click('.topnav .navi[data-page="all"]'), '顶栏胶囊可导航');
      check(await waitJs('window.__pst.pageName()==="all"', 5000), '点击「全部项目」胶囊切换页面');
      check(await click('.topnav .navi[data-page="recent"]'), '顶栏胶囊可返回最近改动');
      check(await waitJs('window.__pst.pageName()==="recent"', 5000), '返回最近改动');

      // RC23：标题栏拖动区 / 无左竖条 / 首末行圆角 / 标记图标
      check(await js('window.__pst.titlebarAppRegion()') === 'drag', '标题栏整条可拖动', await js('window.__pst.titlebarAppRegion()'));
      const tbRegions = await js('window.__pst.titlebarButtonRegions()');
      check(tbRegions.length >= 3 && tbRegions.every(r => r === 'no-drag'), '标题栏按钮不参与拖动', JSON.stringify(tbRegions));
      check(await click('#nav-toggle'), '可切换为左侧栏导航');
      check(await waitJs('window.__pst.appliedNavLayout()==="side"', 4000), '切换后 data-nav=side');
      const railTop = await js('window.__pst.railInfo()');
      check(!!railTop && railTop.displayed && railTop.width === 240 && railTop.navCount === 3 && railTop.itemHeight === 36 && !railTop.hasRootRow,
        '侧栏 240px / 3 项 / 36px 行高 / 无路径行', JSON.stringify(railTop));
      check(!!railTop && railTop.activeBg === 'rgb(230, 242, 240)' && railTop.activeFg === 'rgb(11, 92, 86)',
        '侧栏当前项浅玉底 + 深玉字', railTop && (railTop.activeBg + ' / ' + railTop.activeFg));
      check(await waitJs('window.__pst.navLayoutSaved()==="side"', 5000), 'navLayout 写入 config.ui', await js('window.__pst.navLayoutSaved()'));
      await apply({ page: 'recent' });
      check((await js('window.__pst.leftBarViolations()')).length === 0, '最近改动无 border-left / 伪元素竖条', JSON.stringify(await js('window.__pst.leftBarViolations()')));
      const rr = await js('window.__pst.firstLastRowRadii()');
      check(!!rr && rr.first.tl >= 10 && rr.last.bl >= 10, '分组首末行保留圆角', JSON.stringify(rr));

      // 设置整窗：无主侧栏 / 左栏 260px / 5 个菜单项 / 记住来源页
      await apply({ page: 'recent' });
      check(await click('#side-settings'), '可从侧栏进入设置');
      check(await waitJs('window.__pst.settingsVisible()', 8000), '设置以整窗独立页显示');
      check(await js('window.__pst.settingsMainSidebarVisible()') === false, '设置页不显示主界面侧栏');
      check(await js('!!document.querySelector(".titlebar")'), '设置页保留标题栏');
      const setTb = await js('window.__pst.topbarInfo()');
      check(!!setTb && setTb.topnavVisible && setTb.pillCount === 4, '设置页保留顶栏四枚胶囊', setTb && setTb.pillCount);
      check(!!setTb && setTb.navToggle && setTb.navToggle.displayed === false, '设置页隐藏侧栏切换按钮');
      check(await js('!!document.querySelector(".topnav .navi[data-page=settings][aria-current=true]")'), '设置胶囊处于激活态');
      check(await js('window.__pst.settingsBackButtonExists()') === false, '设置页不再提供「返回应用」按钮（顶栏胶囊已有入口）');
      const setOrder = await js('window.__pst.settingsMenuOrder()');
      check(setOrder.join('/') === 'root/plugins/rules/appearance/about', '设置导航顺序：根目录 / 插件 / 规则 / 外观 / 关于', JSON.stringify(setOrder));
      const aboutInNav = await js('(function(){var a=document.querySelector(\'#settings-shell .setnav-i[data-set="appearance"]\');var b=document.querySelector(\'#settings-shell .setnav-i[data-set="about"]\');'
        + 'if(!a||!b)return null;var ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();'
        + 'return {below:br.top>=ar.bottom-1, sameGroup:!!a.closest(".set-nav")&&!!b.closest(".set-nav")};})()');
      check(!!aboutInNav && aboutInNav.below && aboutInNav.sameGroup, '「关于」位于左侧导航「外观」下方', JSON.stringify(aboutInNav));
      check((await js('window.__pst.settingsMenuWidth()')) === 260, '设置左栏 260px', await js('window.__pst.settingsMenuWidth()'));
      const setLabels = await js('window.__pst.settingsMenuLabels()');
      check(setLabels.join('/') === '项目根目录/软件与插件/规则模板/外观/关于',
        '设置菜单 5 项且顺序正确', setLabels.join(' | '));
      check(setLabels.indexOf('默认值') < 0, '设置菜单不再单独列出默认值', setLabels.join(' | '));
      check(setLabels.filter(x => x === '外观').length === 1, '外观只有一个入口', setLabels.join(' | '));
      await js('(function(){var e=document.getElementById("set-search");e.value="版本";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(350);
      const aboutHit = await js('window.__pst.settingsMenuLabels().some(function(t){return t.indexOf("关于")>=0;})');
      check(aboutHit, '设置搜索「版本」可命中关于/更新', JSON.stringify(await js('window.__pst.settingsMenuLabels()')));
      await js('(function(){var e=document.getElementById("set-search");e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(350);
      const setGroups = await js('window.__pst.settingsGroupLabels()');
      check(setGroups.filter(x => x === '常规').length === 1 && setGroups.filter(x => x === '外观').length === 1,
        '设置菜单含「常规」「外观」分组且各一次', setGroups.join(' | '));
      check(await js('window.__pst.settingsReturnPage()') === 'recent', '进入设置时记住来源页 recent');

      // 外观页：RC38 起 12 张卡片（13 个设置项；「显示悬浮球」并入「悬浮球样式」卡片内开关行，不再单独成卡片）
      check(await click('#settings-shell [data-set="appearance"]'), '外观入口可打开外观总览');
      check(await waitJs('window.__pst.settingsTitle()==="外观"', 5000), '外观总览标题正确', await js('window.__pst.settingsTitle()'));
      const appearDom = await js('(function(){var keys=window.__pst.settingsRowKeys();var ball=document.querySelector(\'#settings-shell .set-row[data-ui-row="ballStyle"]\');var inline=ball?ball.querySelector(\'.set-row-inline[data-ui-row="showBall"]\'):null;return {keys:keys,cards:window.__pst.settingsRowCount(),inlineInBall:!!inline,inlineToggle:!!(inline&&inline.querySelector(\'.toggle[data-ui="showBall"]\')),separateRow:!!document.querySelector(\'#settings-shell .set-row[data-ui-row="showBall"]\'),descCount:document.querySelectorAll(\'#settings-shell .set-row-desc, #settings-shell .set-desc, #settings-shell .card-desc\').length};})()');
      check(appearDom.keys.join('/') === 'theme/zoom/fontFamily/fontSize/density/accent/motion/sidebarWidth/timeFormat/timeGroup/cardCover/ballStyle' &&
        appearDom.cards === 12 && appearDom.inlineInBall && appearDom.inlineToggle && appearDom.separateRow === false && appearDom.descCount === 0,
        '外观页 12 张设置卡片齐全且顺序正确；显示悬浮球并入悬浮球样式卡片内（无独立卡片、无解释性说明）', JSON.stringify(appearDom));
      check((await js('window.__pst.settingsContentWidth()')) === 760, '设置内容宽度 760', await js('window.__pst.settingsContentWidth()'));

      // 搜索「悬浮球」直达外观页，同时高亮「悬浮球样式」卡片与卡内「显示悬浮球」开关行，并自动滚动到首行（6 个可视选项）
      await js('(function(){var e=document.getElementById("set-search");e.value="悬浮球";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(320);
      const ballSearch = await js('(function(){var appNav=document.querySelector(\'#settings-shell .setnav-i[data-set="appearance"]\');var opts=document.querySelectorAll(\'#settings-shell .bs-opt\');return {title:window.__pst.settingsTitle(), hitRow:window.__pst.settingsHitRow(), hitRows:window.__pst.settingsHitRows(), hitCount:document.querySelectorAll(\'#settings-shell .set-row.is-hit, #settings-shell .set-row-inline.is-hit\').length, hitInView:window.__pst.settingsHitInView(), appVisible:!!appNav&&!appNav.classList.contains("set-item-hidden"), opts:opts.length, previews:document.querySelectorAll(\'#settings-shell .bs-opt .bs-ball\').length, marks:window.__pst.settingsPanelMarkCount()};})()');
      check(ballSearch.title === '外观' && ballSearch.hitRow === 'ballStyle' && ballSearch.hitRows.join('/') === 'ballStyle/showBall' && ballSearch.hitCount === 2 &&
        ballSearch.hitInView === true && ballSearch.appVisible === true && ballSearch.opts === 6 && ballSearch.previews === 6 && ballSearch.marks > 0,
        '设置搜索「悬浮球」命中外观页并同时高亮悬浮球样式卡片与卡内显示悬浮球开关行（自动滚动到首行；6 个选项 + 预览球）', JSON.stringify(ballSearch));
      // RC36/RC38：搜索「显示悬浮球」只命中悬浮球样式卡片内的显示开关行
      await js('(function(){var e=document.getElementById("set-search");e.value="显示悬浮球";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(320);
      const showBallSearch = await js('(function(){var appNav=document.querySelector(\'#settings-shell .setnav-i[data-set="appearance"]\');var row=document.querySelector(\'#settings-shell .set-row[data-ui-row="ballStyle"] .set-row-inline[data-ui-row="showBall"]\');var tg=row?row.querySelector(\'.toggle[data-ui="showBall"]\'):null;return {title:window.__pst.settingsTitle(), hitRow:window.__pst.settingsHitRow(), hitRows:window.__pst.settingsHitRows(), appVisible:!!appNav&&!appNav.classList.contains("set-item-hidden"), rowText:row?row.textContent:"", hasToggle:!!tg, checked:tg?tg.getAttribute("aria-checked"):"", val:tg?tg.dataset.val:"", marks:window.__pst.settingsPanelMarkCount()};})()');
      check(showBallSearch.title === '外观' && showBallSearch.hitRow === 'showBall' && showBallSearch.hitRows.join('/') === 'showBall' && showBallSearch.appVisible === true &&
        showBallSearch.rowText.indexOf('显示悬浮球') >= 0 && showBallSearch.hasToggle === true && showBallSearch.checked === 'true' && showBallSearch.val === 'false' && showBallSearch.marks > 0,
        '设置搜索「显示悬浮球」命中外观页并高亮悬浮球样式卡片内的显示悬浮球开关（默认开启）', JSON.stringify(showBallSearch));
      // RC36 F1：命中高亮 1.8s 后清除（多命中两行一并清除）
      await sleep(2000);
      const hitClearedRows = await js('window.__pst.settingsHitRows()');
      check(hitClearedRows.length === 0 && (await js('document.querySelectorAll(\'#settings-shell .set-row.is-hit, #settings-shell .set-row-inline.is-hit\').length')) === 0,
        '搜索命中高亮 1.8s 后全部清除（悬浮球样式卡片 + 显示悬浮球开关行）', JSON.stringify(hitClearedRows));
      await js('(function(){var e=document.getElementById("set-search");e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(300);
      // RC36 P3②：清除搜索时取消命中高亮定时器（旧定时器不能残留并抹掉下一次搜索的高亮）
      await js('(function(){var e=document.getElementById("set-search");e.value="悬浮球";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(140);
      const kHitBeforeClear = await js('window.__pst.settingsHitRows()');
      const kTimerBeforeClear = await js('window.__pst.settingsHitTimerPending()');
      await js('(function(){var e=document.getElementById("set-search");e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(120);
      const kHitAfterClear = await js('window.__pst.settingsHitRows()');
      const kTimerAfterClear = await js('window.__pst.settingsHitTimerPending()');
      check(kHitBeforeClear.join('/') === 'ballStyle/showBall' && kTimerBeforeClear === true && kHitAfterClear.length === 0 && kTimerAfterClear === false,
        '清除搜索时命中高亮立即移除并取消 1.8s 清除定时器（定时器不残留）', JSON.stringify({ before: kHitBeforeClear, t1: kTimerBeforeClear, after: kHitAfterClear, t2: kTimerAfterClear }));
      // 定时器取消的时序验证：第一次搜索的旧定时器（约 1.8s）不得提前清除第二次搜索的新高亮
      await js('(function(){var e=document.getElementById("set-search");e.value="悬浮球";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(900);
      await js('(function(){var e=document.getElementById("set-search");e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(60);
      await js('(function(){var e=document.getElementById("set-search");e.value="显示悬浮球";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(1150); // 此时距第一次搜索约 2.1s（>1.8s），距第二次搜索约 1.2s
      const kHitStillAfterOldTimer = await js('window.__pst.settingsHitRows()');
      const kTimerStillPending = await js('window.__pst.settingsHitTimerPending()');
      check(kHitStillAfterOldTimer.join('/') === 'showBall' && kTimerStillPending === true,
        '清除后重新搜索：旧高亮定时器不会提前清除新搜索的高亮（新命中保持到自己的 1.8s）', JSON.stringify({ hits: kHitStillAfterOldTimer, pending: kTimerStillPending }));
      await sleep(950);
      const kHitClearedAgain = await js('window.__pst.settingsHitRows()');
      const kTimerClearedAgain = await js('window.__pst.settingsHitTimerPending()');
      check(kHitClearedAgain.length === 0 && kTimerClearedAgain === false,
        '新搜索的高亮在其 1.8s 后正常清除', JSON.stringify({ hits: kHitClearedAgain, pending: kTimerClearedAgain }));
      await js('(function(){var e=document.getElementById("set-search");e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(300);

      /* RC38：外观页滚动到下方后调整任一外观项，不跳回页面顶部；触发控件仍可见并保留键盘焦点 */
      await js('(function(){var m=document.querySelector("#settings-shell .set-main");if(!m)return false;m.scrollTop=m.scrollHeight;return true;})()');
      await sleep(140);
      const scrollTop0 = await js('(function(){var m=document.querySelector("#settings-shell .set-main");var b=document.querySelector(\'#settings-shell .bs-opt[data-val="nib"]\');var r=b?b.getBoundingClientRect():null;var mr=m.getBoundingClientRect();return {top:Math.round(m.scrollTop),max:Math.round(m.scrollHeight-m.clientHeight),inView:!!r&&r.top>=mr.top-1&&r.bottom<=mr.bottom+1};})()');
      check(scrollTop0.top > 40 && scrollTop0.inView, '外观页可滚动到下方且悬浮球样式选项可见', JSON.stringify(scrollTop0));
      const scrollProbe = sel => js('(function(){var m=document.querySelector("#settings-shell .set-main");var b=document.querySelector(' + JSON.stringify(sel) + ');var r=b?b.getBoundingClientRect():null;var mr=m?m.getBoundingClientRect():null;var ae=document.activeElement;return {top:m?Math.round(m.scrollTop):-1,inView:!!(r&&mr&&r.top>=mr.top-1&&r.bottom<=mr.bottom+1),focusKey:ae&&ae.dataset?(ae.dataset.focusKey||""):"",checked:b?b.getAttribute("aria-checked"):"",pressed:b?b.getAttribute("aria-pressed"):""};})()');
      // 1) 悬浮球样式切换（便签 → 恢复小助手）
      check(await click('#settings-shell .bs-opt[data-val="note"]'), '滚动后点击悬浮球样式「便签」');
      check(await waitJs('window.__pst.appliedBallStyle()==="note"', 5000), '滚动后悬浮球样式即时生效 note', await js('window.__pst.appliedBallStyle()'));
      const scroll1 = await scrollProbe('#settings-shell .bs-opt[data-val="note"]');
      check(Math.abs(scroll1.top - scrollTop0.top) <= 1 && scroll1.inView && scroll1.pressed === 'true' && scroll1.focusKey === 'settings-ui-ballStyle-note',
        '滚动后切换悬浮球样式：不跳回顶部（误差 ≤1px）、选项仍可见、焦点留在新选项', JSON.stringify({ before: scrollTop0.top, after: scroll1 }));
      check(await click('#settings-shell .bs-opt[data-val="helper"]'), '滚动后恢复悬浮球样式「小助手」');
      check(await waitJs('window.__pst.appliedBallStyle()==="helper"', 5000), '悬浮球样式恢复 helper', await js('window.__pst.appliedBallStyle()'));
      const scroll1b = await scrollProbe('#settings-shell .bs-opt[data-val="helper"]');
      check(Math.abs(scroll1b.top - scrollTop0.top) <= 1 && scroll1b.focusKey === 'settings-ui-ballStyle-helper',
        '连续切换悬浮球样式：滚动位置保持、焦点跟随', JSON.stringify({ before: scrollTop0.top, after: scroll1b }));
      // 2) 显示悬浮球开关（关闭 → 重新开启）
      check(await click('#settings-shell [data-ui-row="showBall"] [data-ui="showBall"]'), '滚动后点击「显示悬浮球」开关');
      check(await waitJs('window.__pst.appliedShowBall()===false', 5000), '滚动后显示悬浮球开关即时关闭', await js('window.__pst.appliedShowBall()'));
      const scroll2 = await scrollProbe('#settings-shell [data-ui-row="showBall"] [data-ui="showBall"]');
      check(Math.abs(scroll2.top - scrollTop0.top) <= 1 && scroll2.inView && scroll2.checked === 'false' && scroll2.focusKey === 'settings-ui-showBall',
        '滚动后点击显示悬浮球开关：不跳回顶部（误差 ≤1px）、开关仍可见、焦点留在开关', JSON.stringify({ before: scrollTop0.top, after: scroll2 }));
      check(await click('#settings-shell [data-ui-row="showBall"] [data-ui="showBall"]'), '滚动后再次点击「显示悬浮球」开关重新开启');
      check(await waitJs('window.__pst.appliedShowBall()===true', 5000), '显示悬浮球开关恢复开启', await js('window.__pst.appliedShowBall()'));
      const scroll2b = await scrollProbe('#settings-shell [data-ui-row="showBall"] [data-ui="showBall"]');
      check(Math.abs(scroll2b.top - scrollTop0.top) <= 1 && scroll2b.inView && scroll2b.checked === 'true' && scroll2b.focusKey === 'settings-ui-showBall',
        '再次开启显示悬浮球：滚动位置保持、开关仍可见、焦点保持', JSON.stringify({ before: scrollTop0.top, after: scroll2b }));
      // 3) 另一外观项：滚动到强调色行可见后点击「靛蓝」
      await js('(function(){var m=document.querySelector("#settings-shell .set-main");var row=document.querySelector(\'#settings-shell [data-ui-row="accent"]\');if(!m||!row)return false;var mr=m.getBoundingClientRect(), rr=row.getBoundingClientRect();m.scrollTop += Math.round(rr.top - mr.top - 120);return true;})()');
      await sleep(140);
      const scrollAcc0 = await scrollProbe('#settings-shell [data-ui-row="accent"] [data-ui="accent"][data-val="indigo"]');
      check(scrollAcc0.top > 40 && scrollAcc0.inView, '外观页滚动到强调色行可见位置', JSON.stringify(scrollAcc0));
      check(await click('#settings-shell [data-ui-row="accent"] [data-ui="accent"][data-val="indigo"]'), '滚动后点击强调色「靛蓝」');
      check(await waitJs('window.__pst.appliedAccent()==="indigo"', 5000), '滚动后强调色即时生效 indigo', await js('window.__pst.appliedAccent()'));
      const scrollAcc1 = await scrollProbe('#settings-shell [data-ui-row="accent"] [data-ui="accent"][data-val="indigo"]');
      check(Math.abs(scrollAcc1.top - scrollAcc0.top) <= 1 && scrollAcc1.inView && scrollAcc1.pressed === 'true' && scrollAcc1.focusKey === 'settings-ui-accent-indigo',
        '滚动后切换强调色：不跳回顶部（误差 ≤1px）、控件仍可见、焦点留在新按钮', JSON.stringify({ before: scrollAcc0.top, after: scrollAcc1 }));
      // 切回页面顶部仍按既有行为工作（切分区回顶）
      await click('#settings-shell [data-set="root"]');
      await waitJs('!!document.querySelector("#settings-shell [data-set-panel=\\"root\\"]")', 5000);
      await sleep(120);
      const rootTop = await js('(function(){var m=document.querySelector("#settings-shell .set-main");return m?Math.round(m.scrollTop):-1;})()');
      check(rootTop === 0, '切换设置分区仍回到顶部', rootTop);
      await click('#settings-shell [data-set="appearance"]');
      await waitJs('window.__pst.settingsTitle()==="外观"', 5000);
      await sleep(150);
      check(await js('(function(){var m=document.querySelector("#settings-shell .set-main");return !!m&&Math.round(m.scrollTop)===0;})()'), '切回外观分区回到顶部');

      // 13 项逐一真实点击：即时生效 + 写入 config.ui
      check(await click('[data-ui="theme"][data-val="dark"]'), '可点击主题「深色」');
      check(await waitJs('window.__pst.appliedTheme()==="dark"', 5000), '主题即时生效 data-theme=dark');
      check(await click('[data-ui="zoomScale"][data-val="110"]'), '可点击界面缩放 110%');
      check(await waitJs('window.__pst.appliedZoomScale()===110', 5000), '缩放即时生效 110');
      check(await click('[data-ui="fontFamily"][data-val="system"]'), '可点击字体「系统」');
      check(await waitJs('window.__pst.appliedFontFamily()==="system"', 5000), '字体即时生效 data-font-family=system');
      check(await click('[data-ui="fontSize"][data-val="small"]'), '可点击字号「小」');
      check(await waitJs('document.documentElement.getAttribute("data-font")==="small"', 5000), '字号即时生效 data-font=small');
      check((await js('getComputedStyle(document.body).fontSize')) === '12px', '小档正文字号 12px', await js('getComputedStyle(document.body).fontSize'));
      check(await click('[data-ui="density"][data-val="relaxed"]'), '可点击间距「宽松」');
      check(await waitJs('document.documentElement.getAttribute("data-density")==="relaxed"', 5000), '间距即时生效 data-density=relaxed');
      check((await js('getComputedStyle(document.documentElement).getPropertyValue("--row-h").trim()')) === '62px', '宽松档行高 62px');
      check(await click('[data-ui="accent"][data-val="indigo"]'), '可点击强调色「靛蓝」');
      check(await waitJs('window.__pst.appliedAccent()==="indigo"', 5000), '强调色即时生效 data-accent=indigo');
      check(await click('[data-ui="motion"][data-val="reduced"]'), '可点击动效「减少」');
      check(await waitJs('window.__pst.appliedMotion()==="reduced"', 5000), '动效即时生效 data-motion=reduced');
      check(await click('[data-ui="sidebarWidth"][data-val="260"]'), '可点击侧栏宽度 260');
      check(await waitJs('window.__pst.sidebarWidthApplied()==="260px"', 5000), '侧栏宽度即时生效 260px', await js('window.__pst.sidebarWidthApplied()'));
      check(await click('[data-ui="timeFormat"][data-val="absolute"]'), '可点击时间「绝对」');
      check(await waitJs('window.__pst.appliedTimeFormat()==="absolute"', 5000), '时间格式即时生效 data-time=absolute');
      check(await click('[data-ui="timeGroup"][data-val="month"]'), '可点击时间分组方式「按月」');
      check(await waitJs('window.__pst.appliedTimeGroup()==="month"', 5000), '时间分组即时生效 data-time-group=month', await js('window.__pst.appliedTimeGroup()'));
      check(await click('[data-ui="cardCover"][data-val="name"]'), '可点击卡片封面「项目名」');
      check(await waitJs('window.__pst.appliedCardCover()==="name"', 5000), '卡片封面即时生效 name', await js('window.__pst.appliedCardCover()'));
      const ballOptsBefore = await js('(function(){return Array.prototype.map.call(document.querySelectorAll(\'#settings-shell .bs-opt\'),function(b){return {val:b.dataset.val,name:(b.querySelector(".bs-name")||{}).textContent||"",pressed:b.getAttribute("aria-pressed"),hasPreview:!!b.querySelector(".bs-ball")};});})()');
      check(ballOptsBefore.length === 6 && ballOptsBefore.map(o => o.val).join(',') === 'helper,nib,porcelain,mark,ring,note' &&
        ballOptsBefore.map(o => o.name).join('/') === '小助手/墨章笔尖/白瓷笔尖/应用印记/状态环/便签' &&
        ballOptsBefore.every(o => o.hasPreview) && ballOptsBefore[0].pressed === 'true' && ballOptsBefore.slice(1).every(o => o.pressed === 'false'),
        '悬浮球样式选择器 6 个选项齐全、默认小助手高亮', JSON.stringify(ballOptsBefore));
      check(await click('[data-ui="ballStyle"][data-val="note"]'), '可点击悬浮球样式「便签」');
      check(await waitJs('window.__pst.appliedBallStyle()==="note"', 5000), '悬浮球样式即时生效 note', await js('window.__pst.appliedBallStyle()'));
      check(await js('(function(){var b=document.querySelector(\'[data-ui="ballStyle"][data-val="note"]\');return !!b&&b.getAttribute("aria-pressed")==="true"&&document.querySelectorAll(\'[data-ui="ballStyle"][aria-pressed="true"]\').length===1;})()'),
        '点击后便签选项高亮且唯一');
      // RC36：「显示悬浮球」开关默认开启，点击后立即关闭并切换为「已关闭」
      const showBallBefore = await js('(function(){var b=document.querySelector(\'[data-ui="showBall"]\');return b?{checked:b.getAttribute("aria-checked"), val:b.dataset.val, text:b.textContent, sw:b.querySelector(".sw")?b.querySelector(".sw").getAttribute("aria-checked"):""}:null;})()');
      check(!!showBallBefore && showBallBefore.checked === 'true' && showBallBefore.val === 'false' && showBallBefore.sw === 'true' && showBallBefore.text.indexOf('已开启') >= 0,
        '「显示悬浮球」默认开启（开关 aria-checked=true、文案已开启）', JSON.stringify(showBallBefore));
      check(await click('[data-ui="showBall"]'), '可点击「显示悬浮球」开关关闭');
      check(await waitJs('window.__pst.appliedShowBall()===false', 5000), '显示悬浮球开关即时生效 false', await js('window.__pst.appliedShowBall()'));
      const showBallAfter = await js('(function(){var b=document.querySelector(\'[data-ui="showBall"]\');return b?{checked:b.getAttribute("aria-checked"), val:b.dataset.val, text:b.textContent, sw:b.querySelector(".sw")?b.querySelector(".sw").getAttribute("aria-checked"):""}:null;})()');
      check(!!showBallAfter && showBallAfter.checked === 'false' && showBallAfter.val === 'true' && showBallAfter.sw === 'false' && showBallAfter.text.indexOf('已关闭') >= 0,
        '关闭后开关 aria-checked=false、文案已关闭、再次点击可重新开启', JSON.stringify(showBallAfter));

      let cfg = null;
      const uiComplete = c => !!(c && c.ui && c.ui.theme === 'dark' && c.ui.zoomScale === 110 &&
        c.ui.fontFamily === 'system' && c.ui.fontSize === 'small' && c.ui.density === 'relaxed' &&
        c.ui.accent === 'indigo' && c.ui.motion === 'reduced' && c.ui.sidebarWidth === 260 && c.ui.timeFormat === 'absolute' &&
        c.ui.timeGroup === 'month' && c.ui.cardCover === 'name' && c.ui.ballStyle === 'note' && c.ui.showBall === false);
      for (let i = 0; i < 80; i++) { cfg = ctx.readConfig(); if (uiComplete(cfg)) break; await sleep(100); }
      check(uiComplete(cfg), '13 项设置写入 config.json ui', cfg && JSON.stringify(cfg.ui));
      check(uiComplete(ctx.readConfig()) || uiComplete(cfg), 'config.ui 结构包含全部 13 个键', cfg && Object.keys(cfg.ui || {}).join(','));
      await shot('write-appearance.png');

      // 返回应用（Esc）回到来源页
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      check(await waitJs('!window.__pst.settingsVisible() && window.__pst.pageName()==="recent"', 6000), 'Esc 返回应用回到来源页 recent');
      check(await click('#side-settings'), '可再次进入设置');
      check(await waitJs('window.__pst.settingsVisible()', 5000), '设置再次打开');
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      check(await waitJs('!window.__pst.settingsVisible() && window.__pst.pageName()==="recent"', 6000), 'Esc 再次返回应用并回到来源页');

      // 月份分组（外观「时间分组方式」全站生效）+ 折叠记住
      await click('.sidebar .navi[data-page="all"]');
      await waitJs('!!document.querySelector(".wrow")', 8000);
      check(await waitJs('!!document.querySelector(".gh-fold")', 8000), '全部项目按月份分组（跟随外观设置）');
      check((await js('window.__pst.wallGroupTitles()')).some(t => /年/.test(t) && /月/.test(t)), '月份分组标题形如「YYYY 年 M 月」', JSON.stringify(await js('window.__pst.wallGroupTitles()')));
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'eng' });
      await sleep(350);
      const detailGroupTitles = await js('window.__pst.groupTitles(".page-detail")');
      check(detailGroupTitles.length > 0 && detailGroupTitles.some(t => /年/.test(t) && /月/.test(t)),
        '详情工程列表跟随按月分组', JSON.stringify(detailGroupTitles));
      await click('.sidebar .navi[data-page="all"]');
      await waitJs('!!document.querySelector(".wrow")', 8000);
      const foldKey = await js('(function(){var e=document.querySelector(".gh-fold");return e?e.dataset.foldGroup:"";})()');
      check(/^\d{4}-\d{2}$/.test(foldKey || '') || foldKey === 'older', '月份分组标题带 YYYY-MM 键', foldKey);
      await click('.gh-fold');
      check(await waitJs('!!document.querySelector(".wall-group.is-collapsed")', 6000), '点击标题折叠整组');
      for (let i = 0; i < 60; i++) {
        cfg = ctx.readConfig();
        if (cfg && Array.isArray(cfg.wallCollapsedMonths) && cfg.wallCollapsedMonths.indexOf(foldKey) >= 0) break;
        await sleep(100);
      }
      check(cfg && Array.isArray(cfg.wallCollapsedMonths) && cfg.wallCollapsedMonths.indexOf(foldKey) >= 0,
        '折叠状态写入 config.json wallCollapsedMonths', cfg && JSON.stringify(cfg.wallCollapsedMonths));
      await shot('write-month-collapsed.png');

      // 产出检查器 + 备注写入 / 主进程读回
      const outProj = await js('(async function(){var ps=window.__pst.stateProjects();'
        + 'for(var i=0;i<ps.length;i++){var r=await window.api.getProjectDetail(ps[i].path);'
        + 'if(r&&r.ok&&r.detail&&(r.detail.outputs||[]).length)return {path:ps[i].path,key:r.detail.outputs[0].key,name:r.detail.outputs[0].name};}'
        + 'return null;})()');
      check(!!outProj, '找到带产出的项目', outProj && outProj.name);
      if (outProj) {
        await apply({ page: 'detail', detailPath: outProj.path, detailView: 'out', detailOutCat: 'all', outputSelected: outProj.key });
        check(await waitJs('!!document.getElementById("output-note-edit")', 8000), '点击产出弹出产出检查器');
        check(await js('!!document.querySelector(".insp-title") && !!document.querySelector(".insp [data-act=\\"open-file-out\\"]") && !!document.querySelector(".insp [data-act=\\"show-in-folder\\"]")'),
          '产出检查器提供文件名 / 打开 / 在文件夹中显示');
        const outNote = 'RC23 产出备注 ' + Date.now() + '\n第二行：<>&"';
        await js('(function(){var t=document.getElementById("output-note-edit");t.focus();t.value=' + JSON.stringify(outNote) +
          ';t.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
        check(await js('!document.getElementById("output-note-save").disabled'), '产出备注改动后保存按钮可用');
        await js('(function(){var t=document.getElementById("output-note-edit");t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true,bubbles:true}));return true;})()');
        let noteSaved = false;
        for (let i = 0; i < 60; i++) {
          cfg = ctx.readConfig();
          if (cfg && cfg.outputNotes && Object.keys(cfg.outputNotes).some(k => cfg.outputNotes[k] === outNote)) { noteSaved = true; break; }
          await sleep(100);
        }
        check(noteSaved, '产出备注写入 config.json outputNotes');
        // 重新从主进程取详情，确认读回
        const readBack = await js('(async function(){var r=await window.api.getProjectDetail(' + JSON.stringify(outProj.path) + ');'
          + 'if(!r||!r.ok||!r.detail)return null;var o=(r.detail.outputs||[]).filter(function(x){return x.key===' + JSON.stringify(outProj.key) + ';})[0];'
          + 'return o?o.note:null;})()');
        check(readBack === outNote, '产出备注从主进程读回一致', readBack && readBack.split('\n')[0]);
        await apply({ page: 'detail', detailPath: outProj.path, detailView: 'out', detailOutCat: 'all', outputSelected: outProj.key });
        const taVal = await js('(function(){var t=document.getElementById("output-note-edit");return t?t.value:null;})()');
        check(taVal === outNote, '重新打开检查器备注仍为写入内容');
        check(await js('document.getElementById("output-note-save").disabled') === true, '保存后保存按钮回到禁用');
        await shot('write-output-note.png');

        // 6) 产出备注 key 改为相对 projectsRoot 的路径
        cfg = ctx.readConfig();
        const outKeys = Object.keys((cfg && cfg.outputNotes) || {});
        const rootNow = String((cfg && cfg.projectsRoot) || '');
        const expectedRel = path.relative(rootNow, outProj.key).replace(/\//g, '\\');
        check(outKeys.length > 0 && outKeys.every(k => !path.isAbsolute(k)), '产出备注 key 为相对路径', outKeys.join(' | '));
        check(outKeys.every(k => k.toLowerCase().indexOf(rootNow.toLowerCase()) < 0), '产出备注 key 不含项目根绝对前缀', rootNow);
        check(outKeys.some(k => k.replace(/\//g, '\\').toLowerCase() === expectedRel.toLowerCase()),
          '产出备注 key 与相对 projectsRoot 路径一致', expectedRel);

        // 5) 产出分类切换后检查器清空
        await apply({ page: 'detail', detailPath: outProj.path, detailView: 'out', detailOutCat: 'all', outputSelected: outProj.key });
        await waitJs('!!document.querySelector(".orow")', 6000);
        const selOutCat = await js('(function(){var e=document.querySelector(".orow[aria-selected=\\"true\\"]");return e?e.dataset.cat:"";})()');
        const otherCat = selOutCat === 'POSTER' ? 'DRAFT' : 'POSTER';
        await click('[data-ocat="' + otherCat + '"]');
        await sleep(320);
        check(await js('window.__pst.outputSelectedKey()') === null, '切换产出分类后 S.outSel 清空', await js('window.__pst.outputSelectedKey()'));
        check(!(await js('!!document.querySelector(".insp")')), '切换产出分类后不显示已被筛掉的产出检查器');

        // 产出备注保存竞态：改 A 后立刻点 B
        await apply({ page: 'detail', detailPath: outProj.path, detailView: 'out', detailOutCat: 'all', outputSelected: outProj.key });
        await waitJs('!!document.getElementById("output-note-edit")', 6000);
        const outRaceB = await js('(function(){var a=' + JSON.stringify(outProj.key) + ';var rows=document.querySelectorAll(".orow");for(var i=0;i<rows.length;i++){if(rows[i].dataset.key!==a)return rows[i].dataset.key;}return "";})()');
        check(!!outRaceB, '产出竞态找到第二条产出 B', outRaceB);
        if (outRaceB) {
          const outRaceNote = 'RC23 产出竞态 A ' + Date.now();
          await js('(function(){var t=document.getElementById("output-note-edit");if(!t)return false;'
            + 't.value=' + JSON.stringify(outRaceNote) + ';t.dispatchEvent(new Event("input",{bubbles:true}));'
            + 't.dispatchEvent(new FocusEvent("focusout",{bubbles:true}));'
            + 'var rows=document.querySelectorAll(".orow");for(var i=0;i<rows.length;i++){if(rows[i].dataset.key===' + JSON.stringify(outRaceB) + '){rows[i].dispatchEvent(new MouseEvent("click",{bubbles:true}));break;}}'
            + 'return true;})()');
          await waitJs('(function(){var t=document.getElementById("output-note-edit");return !!t&&t.dataset.path===' + JSON.stringify(outRaceB) + ';})()', 4000);
          let outRaceSaved = false;
          for (let i = 0; i < 80; i++) {
            cfg = ctx.readConfig();
            if (cfg && cfg.outputNotes && Object.keys(cfg.outputNotes).some(k => cfg.outputNotes[k] === outRaceNote)) { outRaceSaved = true; break; }
            await sleep(100);
          }
          check(outRaceSaved, '产出竞态：A 的备注仍然成功落盘');
          const outRaceUi = await js('(function(){var t=document.getElementById("output-note-edit");var s=document.getElementById("output-note-status");var b=document.getElementById("output-note-save");'
            + 'return {key:t?t.dataset.path:"",status:s?s.textContent:"",disabled:b?b.disabled:null};})()');
          check(outRaceUi.key === outRaceB && outRaceUi.status !== '已保存', '产出竞态：B 不出现「已保存」', outRaceUi.key + ' / ' + outRaceUi.status);
          check(outRaceUi.disabled === true, '产出竞态：B 保存按钮不为可用', outRaceUi.disabled);
        }
      }

      /* ---- RC23：页内分组 / 统计口径 / 当前项目 / 分栏检查器 / 用途说明 / 插件行 ---- */
      await apply({ page: 'recent' });
      check((await js('window.__pst.pageGroupControlCount()')) === 1, '最近改动页头有页内分组控件');
      check((await js('window.__pst.activeTimeGroup()')) === 'month', '外观设置的按月分组已全站生效', await js('window.__pst.activeTimeGroup()'));
      check((await js('window.__pst.pageGroupControlValue()')) === '按月', '页内分组控件与外观设置同步', await js('window.__pst.pageGroupControlValue()'));

      check(await click('.page[data-page="recent"] [data-ui="timeGroup"][data-val="week"]'), '页内分组可切「按周」');
      check(await waitJs('window.__pst.appliedTimeGroup()==="week"', 5000), '页内按周即时生效', await js('window.__pst.appliedTimeGroup()'));
      let groupCfg = null;
      for (let i = 0; i < 60; i++) {
        groupCfg = ctx.readConfig();
        if (groupCfg && groupCfg.ui && groupCfg.ui.timeGroup === 'week' && groupCfg.ui.timeGroupExplicit === true) break;
        await sleep(100);
      }
      check(!!groupCfg && groupCfg.ui && groupCfg.ui.timeGroup === 'week', '页内按周写入 config.ui.timeGroup', groupCfg && JSON.stringify(groupCfg.ui));
      check(!!groupCfg && groupCfg.ui && groupCfg.ui.timeGroupExplicit === true, '页内按周写入 ui.timeGroupExplicit=true', groupCfg && String(groupCfg.ui.timeGroupExplicit));
      check(await click('.page[data-page="recent"] [data-ui="timeGroup"][data-val="month"]'), '页内分组可切回「按月」');
      check(await waitJs('window.__pst.appliedTimeGroup()==="month"', 5000), '页内按月即时生效');
      for (let i = 0; i < 60; i++) { groupCfg = ctx.readConfig(); if (groupCfg && groupCfg.ui && groupCfg.ui.timeGroup === 'month') break; await sleep(100); }
      check(!!groupCfg && groupCfg.ui && groupCfg.ui.timeGroup === 'month' && groupCfg.ui.timeGroupExplicit === true, '切回按月仍保持 explicit', groupCfg && JSON.stringify({ timeGroup: groupCfg.ui.timeGroup, explicit: groupCfg.ui.timeGroupExplicit }));

      // RC23：最近改动页头不再有统计 / 副标题；当前项目 chip 保留
      const rcHead = await js('window.__pst.recentHeaderInfo()');
      const rcRemoved = await js('window.__pst.removedDom()');
      check(!!rcHead && !rcHead.hasStats && !rcHead.hasSub, '最近改动无右上统计 / 副标题', JSON.stringify(rcHead && { stats: rcHead.hasStats, sub: rcHead.hasSub }));
      const rcChip = await js('window.__pst.currentProjectChip()');
      check(!!rcChip && !rcChip.off && rcChip.clickable && /当前项目/.test(rcChip.text), '页头显示可点击的当前项目 chip', rcChip && JSON.stringify(rcChip));
      check(!!rcRemoved && rcRemoved.phSub === 0 && rcRemoved.recentStats === 0 && rcRemoved.splitrow === 0,
        '最近改动无旧统计 / 副标题 / splitrow 遗留 DOM', JSON.stringify(rcRemoved));
      check(!!rcHead && rcHead.acts.some(c => /grpctl/.test(c)) && rcHead.acts.some(c => /btn/.test(c)),
        '最近改动保留重新扫描与分组控件', JSON.stringify(rcHead && rcHead.acts));

      // 列表筛选能力不回归：搜索 / 软件 / 只看当前项目
      const rcBaseDom = await js('window.__pst.recentDomStats()');
      await apply({ page: 'recent', query: '星河' });
      const rcSearchDom = await js('window.__pst.recentDomStats()');
      check(rcSearchDom.rows > 0 && rcSearchDom.rows < rcBaseDom.rows, '最近改动搜索过滤列表仍生效', JSON.stringify({ base: rcBaseDom.rows, search: rcSearchDom.rows }));
      await apply({ page: 'recent', query: '' });
      for (const k of ['AE', 'C4D', 'BL', 'PR']) {
        await apply({ page: 'recent', kind: k });
        const kDom = await js('window.__pst.recentDomStats()');
        check(kDom.kinds.every(x => x === k), '按 ' + k + ' 筛选后列表类型一致', JSON.stringify(kDom));
      }
      // I-4 后，空项目（文件夹 mtime 最新）可能成为默认当前项目；过滤用例先显式选一个有工程的项目。
      const engProjects23 = (await js('window.__pst.stateProjects()')).filter(p => (p.count || 0) > 0);
      if (engProjects23.length) {
        await apiCall('window.api.setActiveProject(' + JSON.stringify(engProjects23[0].path) + ')');
        await js('window.__pst.reloadState()');
        await sleep(200);
      }
      await apply({ page: 'recent', kind: 'all', onlyActive: true });
      const rcOaDom = await js('window.__pst.recentDomStats()');
      check(rcOaDom.rows > 0 && rcOaDom.badges === rcOaDom.rows, '只看当前项目：行内「当前」徽标与行数一致', JSON.stringify(rcOaDom));
      await apply({ page: 'recent', onlyActive: false });

      // 全部项目：无副标题；左「分组 | 视图」，右侧「搜索 默认值」；列表项目几何标识
      await apply({ page: 'all', wallMode: 'list' });
      const rcAll = await js('window.__pst.allHeaderInfo()');
      check(!!rcAll && !rcAll.hasSub, '全部项目无副标题', JSON.stringify(rcAll && { sub: rcAll.hasSub }));
      const allHead23 = await js('(function(){var p=document.querySelector(\'.page[data-page="all"]\');var t=p?p.querySelector(\'.pagehead .ph-title\'):null;var st=p?p.querySelector(\'.statusbar\'):null;return {title:t?t.textContent.trim():"",stats:p?p.querySelectorAll(".pagehead .ph-stats, .pagehead .phstat").length:-1,status:st?st.textContent.replace(/\\s+/g," ").trim():""};})()');
      check(!!rcAll && rcAll.hasStats === false && rcAll.statsText === '' && allHead23 && allHead23.title === '全部项目' && allHead23.stats === 0 &&
        /个项目/.test(allHead23.status) && /个工程/.test(allHead23.status),
        '全部项目页头去掉 ph-stats 统计块、保留标题；底部状态栏仍保留 项目 / 工程 计数', JSON.stringify({ head: allHead23, hasStats: rcAll && rcAll.hasStats, statsText: rcAll && rcAll.statsText }));
      const rcTb = rcAll ? rcAll.toolbar : [];
      check(rcTb.length >= 7 && /grpctl/.test(rcTb[0].cls) && /tb-sep/.test(rcTb[1].cls) && /seg/.test(rcTb[2].cls) &&
        /search/.test(rcTb[rcTb.length - 3].cls) && /新建项目/.test(rcTb[rcTb.length - 2].text) && /默认值/.test(rcTb[rcTb.length - 1].text),
        '全部项目工具条：分组 | 分隔线 | 视图 … 搜索 新建项目 默认值', JSON.stringify(rcTb.map(t => t.cls + ':' + t.text)));
      check(!!rcAll && rcAll.divider && rcAll.divider.width === 1 && rcAll.divider.height === 18 &&
        rcAll.divider.left >= rcAll.groupRect.right - 1 && rcAll.divider.right <= rcAll.viewRect.left + 1,
        '工具条 1px 分隔线位于分组与视图之间', JSON.stringify({ div: rcAll && rcAll.divider, group: rcAll && rcAll.groupRect, view: rcAll && rcAll.viewRect }));
      check(!!rcAll && rcAll.defaults && rcAll.search && rcAll.search.right <= rcAll.defaults.left + 1 &&
        rcAll.defaults.right >= rcAll.toolbarRect.right - 26 && rcAll.search.left > rcAll.toolbarRect.left + (rcAll.toolbarRect.width / 2),
        '搜索与默认值在右侧、默认值最右', JSON.stringify({ search: rcAll && rcAll.search, def: rcAll && rcAll.defaults, bar: rcAll && rcAll.toolbarRect }));
      const tilesList = await js('window.__pst.projectMarksInfo()');
      const legacyAvatarNodes = await js('document.querySelectorAll(".avatar").length');
      check(!!tilesList && tilesList.list.length > 0 && tilesList.legacyTiles === 0 && legacyAvatarNodes === 0 &&
        tilesList.list.every(t => t.w === 28 && t.h === 28 && t.radius >= 6 && t.motif),
        '全部项目列表：28px 项目几何标识、无字母牌 / 首字头像',
        JSON.stringify(tilesList && { n: tilesList.list.length, tiles: tilesList.legacyTiles, avatarNodes: legacyAvatarNodes, first: tilesList.list[0] }));
      check(!!tilesList && new Set(tilesList.list.map(t => t.tone)).size >= 2,
        '项目标识按客户取色（≥2 种色调）', JSON.stringify(tilesList && Array.from(new Set(tilesList.list.map(t => t.tone)))));
      const toneByClient = {};
      (tilesList ? tilesList.list : []).filter(t => !t.active).forEach(t => {
        const key = String(t.client || '').trim();
        if (!key || key === '—') return;
        (toneByClient[key] = toneByClient[key] || []).push(t);
      });
      const multiClientGroups = Object.keys(toneByClient).map(k => toneByClient[k]).filter(g => g.length >= 2);
      check(multiClientGroups.length > 0 && multiClientGroups.every(g => g.every(t => t.bg === g[0].bg)),
        '同一客户的项目标识底色相同（按客户定色）',
        JSON.stringify(multiClientGroups.map(g => ({ client: g[0].client, projects: g.map(t => t.project), bgs: g.map(t => t.bg) }))));
      await apply({ page: 'all', wallMode: 'list' });
      const tilesAgain = await js('window.__pst.projectMarksInfo()');
      check(!!tilesList && !!tilesAgain && JSON.stringify(tilesList.list.map(t => t.project + ':' + t.tone)) === JSON.stringify(tilesAgain.list.map(t => t.project + ':' + t.tone)),
        '同一项目重新渲染后标识色调不变（确定性）', JSON.stringify(tilesAgain && tilesAgain.list.map(t => t.project + ':' + t.tone)));
      check(!!tilesList && tilesList.list.filter(t => t.active).length > 0 &&
        tilesList.list.filter(t => t.active).every(t => t.badge),
        '当前项目标识带「当前激活」徽标', JSON.stringify(tilesList && tilesList.list.filter(t => t.active)));

      await js('(function(){try{window.resizeTo(1280,900);}catch(e){}return true;})()');
      ctx.win.setContentSize(1280, 900);
      await sleep(600);

      // 最近改动检查器：整高右侧面板，内容区变窄
      await apply({ page: 'recent' });
      const recentBefore = await js('window.__pst.layoutMetrics()');
      check(await js('(function(){var e=document.querySelector(".page[data-page=\\"recent\\"] .rrow");if(!e)return false;e.click();return true;})()'), '最近改动行可打开检查器');
      check(await waitJs('!!document.querySelector("#inspector")', 6000), '最近改动检查器打开');
      await sleep(300);
      const recentAfter = await js('window.__pst.layoutMetrics()');
      const recentInsp = await js('window.__pst.inspectorBox()');
      const recentAudit = await js('window.__pst.overlayAudit()');
      check(!!recentBefore && !!recentAfter && Math.abs((recentBefore.content - recentAfter.content) - 380) <= 6,
        '最近改动打开检查器后内容区宽度减少约 380px（±6px）', recentBefore && recentAfter && (recentBefore.content + ' -> ' + recentAfter.content));
      check(!!recentInsp && recentInsp.position === 'static' && Math.abs(recentInsp.top - 56) <= 1 && Math.abs(recentInsp.bottom - recentInsp.pageBottom) <= 1,
        '最近改动检查器整高、top 紧贴标题栏下沿', JSON.stringify(recentInsp));
      check(!!recentAudit && !recentAudit.actsIntersect, '最近改动检查器不遮重新扫描 / 分组控件', JSON.stringify(recentAudit && recentAudit.acts));
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      await sleep(280);

      // 详情：无路径行 / 无右上大数字 / 无统计条；辅助行 + tabs 计数；整高检查器
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'eng' });
      const detailHead = await js('window.__pst.detailHeaderInfo()');
      const detailRemoved = await js('window.__pst.removedDom()');
      check(!detailHead.hasPath, '项目详情不再有路径行');
      check(!detailHead.hasStatsBlock, '项目详情右上无独立大数字块');
      check(detailHead.chipRows === 0 && detailHead.chipCount === 0 && !!detailHead.auxText, '项目详情无统计条，标题下有辅助行', JSON.stringify({ rows: detailHead.chipRows, count: detailHead.chipCount }));
      check(/主工程/.test(detailHead.auxText) && /重点/.test(detailHead.auxText) && /测试/.test(detailHead.auxText) &&
        /最后改动/.test(detailHead.auxText) && /占用/.test(detailHead.auxText),
        '详情辅助行含 主工程/重点/测试/最后改动/占用', detailHead.auxText);
      check(detailHead.auxFontSize === '12px' && /^rgb\((85, 88, 94|166, 169, 174)\)$/.test(detailHead.auxColor),
        '详情辅助行 12px / 次级色（浅 #55585E / 深 #A6A9AE）', detailHead.auxFontSize + ' / ' + detailHead.auxColor);
      check(/工程/.test(detailHead.tabsText) && /产出/.test(detailHead.tabsText) && /结构/.test(detailHead.tabsText) && /\d+\/\d+/.test(detailHead.tabsText),
        '详情 tabs 含 工程/产出/结构计数', detailHead.tabsText);
      check(!!detailRemoved && detailRemoved.pheadStats === 0 && detailRemoved.pheadChips === 0 && detailRemoved.pheadPath === 0 && detailRemoved.splitrow === 0,
        '项目详情无旧统计条 / 路径 / splitrow 遗留 DOM', JSON.stringify(detailRemoved));
      const detailCols = await js('window.__pst.detailEngLayout()');
      check(!!detailCols && detailCols.headerCount === 5 && !detailCols.hasDirHeader && detailCols.rowCount === 5 && detailCols.dirCells === 0,
        '详情工程列表删除「所在目录」列与表头', JSON.stringify({ head: detailCols && detailCols.headerText, cols: detailCols && detailCols.rowCount, dirCells: detailCols && detailCols.dirCells }));
      check(!!detailCols && detailCols.tracks.length === 5 && detailCols.nameWidth > 0 &&
        detailCols.tracks[1] > Math.max(detailCols.tracks[2], detailCols.tracks[3], detailCols.tracks[4]),
        '腾出的宽度给工程名（第二列最宽）', JSON.stringify({ tracks: detailCols && detailCols.tracks, nameWidth: detailCols && detailCols.nameWidth }));
      const detailBefore = await js('window.__pst.layoutMetrics()');
      const detailHeadBefore = await js('window.__pst.detailHeaderInfo()');
      check(await click('.page-detail .erow'), '详情工程行可打开检查器');
      check(await waitJs('!!document.querySelector("#inspector")', 6000), '详情检查器打开');
      await sleep(300);
      const detailInspText = await textOf('#inspector');
      check(/所在目录/.test(detailInspText), '检查器仍显示完整「所在目录」', detailInspText.slice(0, 160));
      const detailAfter = await js('window.__pst.layoutMetrics()');
      const detailHeadAfter = await js('window.__pst.detailHeaderInfo()');
      const detailInsp = await js('window.__pst.inspectorBox()');
      const detailAux = await js('window.__pst.detailAuxLayout()');
      const detailTimes = await js('window.__pst.tableTimeLayout()');
      const detailAudit = await js('window.__pst.overlayAudit()');
      const detailTools = await js('window.__pst.pheadToolsInfo()');
      check(!!detailBefore && !!detailAfter && Math.abs((detailBefore.content - detailAfter.content) - 380) <= 6,
        '打开检查器后详情内容区变窄约 380px（±6px）', detailBefore && detailAfter && (detailBefore.content + ' -> ' + detailAfter.content));
      check(!!detailAfter && !!detailAfter.table && !detailAfter.table.overflow,
        '打开检查器后工程表无横向滚动', detailAfter && JSON.stringify(detailAfter.table));
      check(!!detailInsp && detailInsp.position === 'static' && Math.abs(detailInsp.top - 56) <= 1 &&
        Math.abs(detailInsp.bottom - detailInsp.pageBottom) <= 1,
        '详情检查器整高、top 紧贴标题栏下沿', JSON.stringify(detailInsp));
      check(!!detailAux && detailAux.lines === 1 && !detailAux.overflow && !detailAux.clipped && detailAux.overlaps === 0 &&
        detailAux.belowName && detailAux.aboveTabs && detailAux.toolsClear,
        '检查器 380 时辅助行单行、不裁切、不压叠',
        JSON.stringify(detailAux && { lines: detailAux.lines, clientWidth: detailAux.clientWidth, scrollWidth: detailAux.scrollWidth, overlaps: detailAux.overlaps }));
      check(!!detailTimes && detailTimes.count > 0 && detailTimes.wrapped === 0 && detailTimes.truncated === 0,
        '检查器 380 时工程表修改时间单行、不截断',
        JSON.stringify(detailTimes && { count: detailTimes.count, wrapped: detailTimes.wrapped, truncated: detailTimes.truncated, sample: detailTimes.cells[0] }));
      /* 此时外观已切到「绝对」时间（见上方设置项测试）：详情工程表今天应显示 HH:MM，title 仍为完整日期时间 */
      const rcDetailTimes = await js('window.__pst.detailTimeRows()');
      const rcDetailNow = Date.now();
      const rcDetailTodayDate = new Date(rcDetailNow);
      const rcDetailTodayKey = rcDetailTodayDate.getFullYear() + '-' + pad2(rcDetailTodayDate.getMonth() + 1) + '-' + pad2(rcDetailTodayDate.getDate());
      const rcDetailAbsBad = [];
      rcDetailTimes.forEach((r, i) => {
        const d = new Date(Number(r.mtime) || 0);
        const dayKey = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
        const expText = dayKey === rcDetailTodayKey ? hmOfLocal(d) : dayKey;
        const expTitle = fullExpect(r.mtime);
        if (String(r.text || '') !== expText || String(r.title || '') !== expTitle) rcDetailAbsBad.push({ i, text: r.text, expText, title: r.title, expTitle });
      });
      check(rcDetailTimes.length > 0 && rcDetailAbsBad.length === 0,
        '详情工程表（绝对时间模式）：今天显示 HH:MM，title 仍为完整日期时间',
        JSON.stringify({ count: rcDetailTimes.length, bad: rcDetailAbsBad.slice(0, 5), sample: rcDetailTimes.slice(0, 4) }));
      check(Math.abs(detailHeadBefore.icon.left - detailHeadAfter.icon.left) <= 1 && Math.abs(detailHeadBefore.icon.top - detailHeadAfter.icon.top) <= 1 &&
        Math.abs(detailHeadBefore.name.left - detailHeadAfter.name.left) <= 1 && Math.abs(detailHeadBefore.name.top - detailHeadAfter.name.top) <= 1 &&
        Math.abs(detailHeadBefore.auxRect.left - detailHeadAfter.auxRect.left) <= 1,
        '检查器打开后页头左侧坐标不变', JSON.stringify({ before: detailHeadBefore, after: detailHeadAfter }));
      check(!!detailAudit && !detailAudit.actsIntersect, '检查器与页头工具条无交集', JSON.stringify(detailAudit && detailAudit.acts));
      check(!!detailTools && detailTools.select && detailTools.select.visible && detailTools.select.hit && !detailTools.select.disabled,
        '「切换项目」可见可点', JSON.stringify(detailTools && detailTools.select));
      check(!!detailTools && detailTools.open && detailTools.open.visible && detailTools.open.hit && !detailTools.open.disabled,
        '「打开项目目录」可见可点', JSON.stringify(detailTools && detailTools.open));
      // 整高检查器仍可拖动调宽、双击恢复 380
      await js('(function(){var s=document.querySelector(".insp-split");if(!s)return false;var r=s.getBoundingClientRect();'
        + 's.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,clientX:Math.round(r.left+2),clientY:Math.round(r.top+80)}));'
        + 'document.dispatchEvent(new MouseEvent("mousemove",{bubbles:true,clientX:innerWidth-500,clientY:Math.round(r.top+80)}));'
        + 'document.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}));return true;})()');
      await sleep(350);
      const draggedW = await js('window.__pst.inspectorWidth()');
      check(draggedW === 500, '检查器仍可拖动调宽', draggedW);
      await js('(function(){var s=document.querySelector(".insp-split");if(!s)return false;s.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));return true;})()');
      await sleep(350);
      check((await js('window.__pst.inspectorWidth()')) === 380, '双击检查器分隔条恢复默认 380', await js('window.__pst.inspectorWidth()'));
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      await sleep(300);
      check(!(await js('!!document.querySelector("#inspector")')), 'Esc 关闭整高检查器');

      // 产出检查器用途说明 + 无横向滚动
      check(!!outProj, 'RC23 用途说明测试找到产出项目');
      if (outProj) {
        await apply({ page: 'detail', detailPath: outProj.path, detailView: 'out', detailOutCat: 'all', outputSelected: outProj.key });
        check(await waitJs('!!document.querySelector("#inspector .kv-use")', 6000), '产出检查器打开');
        const outSplit = await js('window.__pst.layoutMetrics()');
        check(!!outSplit && !!outSplit.table && !outSplit.table.overflow, '产出检查器打开时产出表无横向滚动', outSplit && JSON.stringify(outSplit.table));
        const useNote = await js('window.__pst.outputUseNote()');
        check(useNote === '按所在目录与扩展名推断，不读取画面内容', '产出用途下方显示识别口径说明', useNote);
        await shot('rc23-output-use-note.png');
      }

      // 插件：品牌图标 + 每版本一行
      await apply({ page: 'settings', settingsSection: 'plugins' });
      check(await waitJs('document.querySelectorAll("[data-plugin-group]").length >= 4', 8000), '插件页显示四张软件卡片（含 Premiere Pro）');
      check(await waitJs('document.querySelectorAll(".ptarget[data-plugin-id]").length >= 4', 8000), '每个安装目标合并成一行');
      await waitJs('Array.prototype.every.call(document.querySelectorAll(".plugin-logo"),function(i){return i.complete&&i.naturalWidth>0;})', 5000);
      const rcHeads = await js('window.__pst.pluginHeadInfo()');
      check(rcHeads.length >= 3 && rcHeads.every(h => (/^data:image\/png;base64,/.test(h.icon) || /icons\/(ae|c4d|blender|pr)\.svg$/.test(h.icon)) && h.iconLoaded),
        '软件卡片头使用本机真实图标（缺失时回退品牌 SVG）', JSON.stringify(rcHeads.map(h => ({ app: h.app, native: /^data:/.test(h.icon), loaded: h.iconLoaded }))));
      check(rcHeads.every(h => !h.kindBadge), '卡片头不再用文字 AE/C4D/BL 徽标充当图标');
      const rcRows = await js('window.__pst.pluginRows()');
      const pluginRows = rcRows.filter(r => r.app !== 'PR');
      check(pluginRows.length >= 4 && pluginRows.every(r => r.version && r.path && r.pill && r.action && r.hasOpen),
        '插件行包含版本徽标 / 路径 / 状态 / 操作 / 定位', JSON.stringify(pluginRows));
      const prRow = rcRows.find(r => r.app === 'PR');
      check(!!prRow && !prRow.hasOpen && /无需部署插件/.test(prRow.path), 'Premiere Pro 为「无需插件」说明行', JSON.stringify(prRow));
      check(rcRows.every(r => r.height <= 42), '插件目标为单行布局', JSON.stringify(rcRows.map(r => r.height)));
      await shot('rc23-plugins-rows.png');

      /* ==============================================================
         RC23：最近改动无表头 / 搜索右置 / 主重强化 / 软件图标
         ============================================================== */
      await apply({ page: 'recent', query: '' });
      const r23Head = await js('window.__pst.recentHeaderAudit()');
      check(!!r23Head && r23Head.headers === 0 && r23Head.flatHeaders === 0,
        '最近改动删除四列表头（无 .thead / .thead-er）', r23Head && JSON.stringify({ headers: r23Head.headers, flat: r23Head.flatHeaders }));
      check(!!r23Head && r23Head.searchBelowGroup && r23Head.searchRightAligned && r23Head.toolbarOverflow === false,
        '搜索框位于分组行下一行右端、工具条不溢出', r23Head && JSON.stringify({ group: r23Head.groupRow, search: r23Head.search, overflow: r23Head.toolbarOverflow }));
      check(!!r23Head && r23Head.rowParts && r23Head.rowParts.mark && r23Head.rowParts.name &&
        r23Head.rowParts.project && r23Head.rowParts.kindIcon && !r23Head.rowParts.kindText && r23Head.rowParts.timeRight === 'right',
        '最近改动行自解释：标记 / 名称+备注 / 项目 / 软件图标 / 时间右对齐', r23Head && JSON.stringify(r23Head.rowParts));
      const r23Sw = await js('window.__pst.softwareKindAudit()');
      check(!!r23Sw && r23Sw.count > 0 && r23Sw.textBadges === 0 &&
        r23Sw.imgs.every(i => i.loaded && i.box && i.box.w >= 16 && i.box.w <= 18 && i.title && i.aria &&
          (i.native || i.svg)),
        '最近改动类型列使用 16–18px 真实软件图标（无文字徽标）',
        r23Sw && JSON.stringify({ icons: r23Sw.count, text: r23Sw.textBadges, sample: r23Sw.imgs[0] }));
      const r23Plain = await js('window.__pst.markRowAudit()');
      check(!!r23Plain && r23Plain.none && !r23Plain.none.label && r23Plain.none.markCls.indexOf('none') >= 0 &&
        !r23Plain.none.markClickable, '未标记行保持空心点、无标签', r23Plain && JSON.stringify(r23Plain.none));

      // 主工程：检查器标记 → 行内标签 + 极淡底 → 行内标记按钮可取消
      const mainTarget = await js('(function(){var rows=document.querySelectorAll(".rrow");'
        + 'for(var i=0;i<rows.length;i++){if(rows[i].querySelector(".mark.none"))return rows[i].dataset.key;}return "";})()');
      check(!!mainTarget, '找到未标记行用于主工程标记', mainTarget);
      if (mainTarget) {
        await apply({ page: 'recent', select: mainTarget });
        check(await waitJs('!!document.querySelector(".markpick [data-mark=\\"main\\"]")', 6000), '选中行打开检查器标记按钮');
        check(await click('.markpick [data-mark="main"]'), '检查器可设为主工程');
        check(await waitJs('!!document.querySelector(".page[data-page=\\"recent\\"] .rrow.is-main")', 6000), '行更新为主工程样式');
        await apply({ page: 'recent', query: '', select: null });
        const r23Marks = await js('window.__pst.markRowAudit()');
        check(!!r23Marks && r23Marks.main && r23Marks.main.label === '主工程' && r23Marks.main.markClickable,
          '主工程行名称旁「主工程」标签、图标可点击', r23Marks && JSON.stringify(r23Marks.main));
        check(!!r23Marks && r23Marks.key && r23Marks.key.label === '重点' && r23Marks.key.markClickable,
          '重点行名称旁「重点」标签、图标可点击', r23Marks && JSON.stringify(r23Marks.key));
        const tint = await js('(function(){function a(s){var m=String(s).match(/rgba?\\(([^)]+)\\)/);if(!m)return 1;var p=m[1].split(",").map(Number);return p.length>3?p[3]:1;}'
          + 'var m=document.querySelector(".rrow.is-main"),k=document.querySelector(".rrow.is-key");if(!m||!k)return null;'
          + 'return {mainBg:getComputedStyle(m).backgroundColor,keyBg:getComputedStyle(k).backgroundColor,mainA:a(getComputedStyle(m).backgroundColor),keyA:a(getComputedStyle(k).backgroundColor)};})()');
        check(!!tint && tint.mainBg !== tint.keyBg && tint.mainA > 0 && tint.mainA <= 0.08 && tint.keyA > 0 && tint.keyA <= 0.08,
          '主工程 / 重点行极淡双色调底（透明度 ≤0.08）', tint && JSON.stringify(tint));
        check(await click('.page[data-page="recent"] .rrow.is-main .mark'), '行内主工程标记可点击');
        check(await waitJs('!document.querySelector(".page[data-page=\\"recent\\"] .rrow.is-main")', 6000), '再次点击取消主工程');
        const afterToggle = await js('window.__pst.markRowAudit()');
        check(!afterToggle || !afterToggle.main, '取消后主工程标签与底色消失', afterToggle && JSON.stringify(afterToggle.main));
      }

      /* ==============================================================
         RC23：顶栏深浅色快捷开关（顶部 / 侧栏 / 设置页）
         ============================================================== */
      const beforeTheme = await js('window.__pst.appliedTheme()');
      const ttDark = await js('window.__pst.themeToggleInfo()');
      check(!!ttDark && ttDark.displayed && ttDark.width === 30 && ttDark.height === 30 &&
        ttDark.title === '切换深浅色' && ttDark.aria === '切换深浅色' && ttDark.appRegion === 'no-drag' &&
        ttDark.iconSize && ttDark.iconSize.w === 16 && ttDark.iconSize.h === 16,
        '侧栏模式顶栏深浅色开关 30×30 / 16px / tooltip / no-drag', ttDark && JSON.stringify(ttDark));
      check(beforeTheme === 'dark' && /circle/.test(ttDark.iconPaths || ''), '深色下显示太阳图标（点击转浅色）', beforeTheme);
      await apply({ page: 'recent', navLayout: 'top', query: '' });
      const tb23 = await js('window.__pst.topbarInfo()');
      check(!!tb23 && tb23.height === 56 && tb23.pillCount === 4 && tb23.centerOffset <= 0.5,
        '顶部模式四胶囊仍居中（开关不挤占）', tb23 && JSON.stringify({ h: tb23.height, off: tb23.centerOffset }));
      check((await js('window.__pst.themeToggleInfo()')).displayed, '顶部模式开关可见');
      check(await click('#theme-toggle'), '点击顶栏深浅色开关');
      check(await waitJs('window.__pst.appliedTheme()==="light"', 5000), '点击后立即切到浅色', await js('window.__pst.appliedTheme()'));
      let lightCfg = null;
      for (let i = 0; i < 60; i++) { lightCfg = ctx.readConfig(); if (lightCfg && lightCfg.ui && lightCfg.ui.theme === 'light') break; await sleep(100); }
      check(!!lightCfg && lightCfg.ui.theme === 'light', '开关写入 config.ui.theme=light（持久化）', lightCfg && lightCfg.ui.theme);
      await apply({ page: 'settings', settingsSection: 'appearance' });
      check(await js('window.__pst.themeToggleInfo().displayed'), '设置页顶栏开关可见可用');
      check(await js('(function(){var b=document.querySelector(\'[data-ui="theme"][data-val="light"]\');return b?b.getAttribute("aria-pressed"):null;})()') === 'true',
        '设置→外观主题开关同步为浅色');
      await apply({ page: 'recent', ui: {} });
      await click('#theme-toggle');
      check(await waitJs('window.__pst.appliedTheme()==="dark"', 5000), '再次点击切回深色');
      let darkCfg = null;
      for (let i = 0; i < 60; i++) { darkCfg = ctx.readConfig(); if (darkCfg && darkCfg.ui && darkCfg.ui.theme === 'dark') break; await sleep(100); }
      check(!!darkCfg && darkCfg.ui.theme === 'dark', '再次切换写回 config.ui.theme=dark', darkCfg && darkCfg.ui.theme);
      await apply({ page: 'recent', navLayout: 'side' });

      /* ==============================================================
         RC23：设置导航 / 相对文案
         ============================================================== */
      await apply({ page: 'settings', settingsSection: 'appearance' });
      check(await js('window.__pst.settingsBackButtonExists()') === false, '设置页无「返回应用」按钮');
      const setOrder23 = await js('window.__pst.settingsMenuOrder()');
      check(setOrder23.join('/') === 'root/plugins/rules/appearance/about', '设置导航顺序（关于在外观下）', JSON.stringify(setOrder23));
      check(await js('(function(){var b=document.querySelector(\'[data-ui="timeGroup"][data-val="day"]\');return b?b.textContent.trim():"";})()') === '相对',
        '时间分组首项文案为「相对」');
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      await sleep(300);
      check(!(await js('window.__pst.settingsVisible()')), 'Esc 仍可从设置返回应用');

      /* ==============================================================
         RC23：按模板新建项目（临时根目录内）
         ============================================================== */
      await apply({ page: 'all', wallMode: 'list', query: '' });
      const projBefore = await js('window.__pst.projectList()');
      check(await js('!!document.querySelector(\'.page[data-page="all"] [data-act="new-project"]\')'), '全部项目工具条提供「新建项目」主按钮');
      check(await click('.page[data-page="all"] .toolbar [data-act="new-project"]'), '打开新建项目弹窗');
      check(await waitJs('window.__pst.newProjectModalOpen()', 6000), '新建项目弹窗已打开');
      await waitJs('window.__pst.newProjectDom().dirs.length >= 5', 8000);
      const npDom0 = await js('window.__pst.newProjectDom()');
      const npV0 = await js('window.__pst.newProjectValues()');
      const npP0 = await js('window.__pst.newProjectPreview()');
      check(!!npDom0 && npDom0.open && npDom0.dirs.length === 8 && npDom0.root.length > 0,
        '弹窗展示只读根目录与 8 个标准一级目录', JSON.stringify({ root: npDom0 && npDom0.root, dirs: npDom0 && npDom0.dirs.length }));
      check(!!tempRoot && insidePath(tempRoot, npDom0 && npDom0.root),
        '测试模式根目录位于 PST_E2E_ROOT 内（防真实根回退）', JSON.stringify({ tempRoot, root: npDom0 && npDom0.root }));
      check(/^P\d+$/.test(npV0.id || '') && npP0 && npP0.date && npP0.template === '{ID}_{DATE}_{CLIENT}_{PROJECT}',
        '编号自动建议、日期与命名模板来自 rules.json', JSON.stringify({ id: npV0.id, date: npP0 && npP0.date, template: npP0 && npP0.template }));
      check(!!npDom0 && npDom0.createDisabled && !!npP0 && !!npP0.errors.name && !!npP0.errors.client,
        '空表单禁止创建并提示缺少名称 / 客户', npP0 && JSON.stringify(npP0.errors));
      await js('(function(){var e=document.getElementById("np-name");e.value="回归新建片";e.dispatchEvent(new Event("input",{bubbles:true}));'
        + 'var c=document.getElementById("np-client");c.value="回归客户";c.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&p.canCreate;})()', 8000), '填写名称 / 客户后可创建');
      const npP1 = await js('window.__pst.newProjectPreview()');
      check(!!npP1 && new RegExp('^P\\d+_' + npP1.date + '_回归客户_回归新建片$').test(npP1.folderName || '') &&
        npP1.topDirs.length === 8 && npP1.leafCount === 36 && npP1.path.indexOf(npDom0.root) === 0,
        '文件夹名 / 完整路径 / 8+36 目录预览正确', JSON.stringify({ folder: npP1 && npP1.folderName, tops: npP1 && npP1.topDirs.length, leaf: npP1 && npP1.leafCount }));
      check(!!tempRoot && !!npP1 && insidePath(tempRoot, npP1.path), '预览目标路径位于测试根之内（写入前断言）', npP1 && npP1.path);

      // I-1：非法字符必须拒绝（不再静默替换成 '-'），且后端同样拒绝。
      await js('(function(){var e=document.getElementById("np-name");e.value="非法/名称*测试";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&!!p.errors.name&&p.canCreate===false;})()', 6000),
        '名称含非法字符时明确报错并禁止创建', await js('(function(){var p=window.__pst.newProjectPreview();return p?p.errors.name:"";})()'));
      const npIllegal = await js('window.__pst.newProjectPreview()');
      const npIllegalDom = await js('window.__pst.newProjectDom()');
      check(!!npIllegal && /非法字符/.test(npIllegal.errors.name || '') && npIllegal.canCreate === false && !npIllegal.folderName,
        '非法字符名称不再生成文件夹预览，也不替换成 -',
        npIllegal && JSON.stringify({ name: npIllegal.errors.name, folder: npIllegal.folderName, canCreate: npIllegal.canCreate }));
      check(!!npIllegalDom && npIllegalDom.createDisabled && /非法字符/.test(npIllegalDom.hints.name || ''),
        '非法字符错误就近显示在项目名称下方且创建按钮禁用',
        npIllegalDom && JSON.stringify({ hint: npIllegalDom.hints.name, disabled: npIllegalDom.createDisabled }));
      const illegalBackend = await apiCall('window.api.createProject(' + JSON.stringify({ id: npP1.id, name: '非法/名称*测试', client: '回归客户' }) + ')');
      check(!!illegalBackend && illegalBackend.ok === false && /非法字符/.test(illegalBackend.error || ''),
        '主进程直接拒绝含非法字符的名称', JSON.stringify(illegalBackend));
      const ctrlBackend = await apiCall('window.api.createProject(' + JSON.stringify({ id: npP1.id, name: '非法\u0001名称', client: '回归客户' }) + ')');
      check(!!ctrlBackend && ctrlBackend.ok === false && /非法字符/.test(ctrlBackend.error || ''),
        '主进程拒绝含控制字符的名称', JSON.stringify(ctrlBackend));

      // 允许的清洗：连续空格 / 首尾空格不算非法字符。
      await js('(function(){var e=document.getElementById("np-name");e.value="  回归  新建片  ";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&p.canCreate===true&&p.folderName.indexOf("_回归 新建片")>=0;})()', 6000),
        '首尾与连续空格被清洗但允许创建', await js('(function(){var p=window.__pst.newProjectPreview();return p?p.folderName:"";})()'));

      // I-2：客户名不得含下划线（与 编号_日期_客户_项目名 解析冲突）；项目名允许下划线。
      await js('(function(){var n=document.getElementById("np-name");n.value="A_片";n.dispatchEvent(new Event("input",{bubbles:true}));'
        + 'var c=document.getElementById("np-client");c.value="客户_A";c.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&!!p.errors.client&&p.canCreate===false;})()', 6000),
        '客户名含下划线时明确报错并禁止创建', await js('(function(){var p=window.__pst.newProjectPreview();return p?p.errors.client:"";})()'));
      const npUnderscore = await js('window.__pst.newProjectPreview()');
      check(!!npUnderscore && /下划线/.test(npUnderscore.errors.client || '') && npUnderscore.canCreate === false,
        '下划线错误文案说明与文件夹格式冲突',
        npUnderscore && JSON.stringify({ client: npUnderscore.errors.client, canCreate: npUnderscore.canCreate }));
      const underscoreBackend = await apiCall('window.api.createProject(' + JSON.stringify({ id: npP1.id, name: 'A_片', client: '客户_A' }) + ')');
      check(!!underscoreBackend && underscoreBackend.ok === false && /下划线/.test(underscoreBackend.error || ''),
        '主进程直接拒绝含下划线的客户名', JSON.stringify(underscoreBackend));
      // 项目名带下划线仍可创建，并能按 客户 / 项目名 正确解析。
      await js('(function(){var c=document.getElementById("np-client");c.value="回归客户";c.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&p.canCreate===true&&/_回归客户_A_片$/.test(p.folderName||"");})()', 6000),
        '客户合法时项目名 A_片 可创建', await js('(function(){var p=window.__pst.newProjectPreview();return p?p.folderName:"";})()'));
      const underscoreCreate = await apiCall('window.api.createProject(' + JSON.stringify({ id: 'P032', name: 'A_片', client: '回归客户' }) + ')');
      check(!!underscoreCreate && underscoreCreate.ok === true, '后端可创建项目名带下划线的项目', JSON.stringify(underscoreCreate));
      let parsedUnderscore = null;
      if (underscoreCreate && underscoreCreate.ok) {
        check(!!tempRoot && insidePath(tempRoot, underscoreCreate.path), '下划线解析测试项目位于测试根内', underscoreCreate.path);
        await js('window.__pst.reloadState()');
        parsedUnderscore = (await js('window.__pst.stateProjects()')).find(p => p.id === 'P032');
        check(!!parsedUnderscore && parsedUnderscore.client === '回归客户' && parsedUnderscore.name === 'A_片',
          '项目名 A_片 解析为客户 / 项目名不串位',
          parsedUnderscore && JSON.stringify({ client: parsedUnderscore.client, name: parsedUnderscore.name }));
        if (tempRoot && insidePath(tempRoot, underscoreCreate.path)) fs.rmSync(underscoreCreate.path, { recursive: true, force: true });
        await js('window.__pst.reloadState()');
      }
      await js('(function(){var e=document.getElementById("np-name");e.value="回归新建片";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');

      const dupId = projBefore[0].id;
      await js('(function(){var e=document.getElementById("np-id");e.value=' + JSON.stringify(dupId) + ';e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&!!p.errors.id&&p.canCreate===false;})()', 6000),
        '重复编号被识别并禁止创建', await js('(function(){var p=window.__pst.newProjectPreview();return p?p.errors.id:"";})()'));
      const dupBackend = await apiCall('window.api.createProject(' + JSON.stringify({ id: dupId, name: '回归新建片', client: '回归客户' }) + ')');
      check(!!dupBackend && dupBackend.ok === false && /已存在/.test(dupBackend.error || ''),
        '主进程直接拒绝重复编号', JSON.stringify(dupBackend));

      // 目标路径已存在：用同名文件占位（scanProjects 只认目录，从而单独验证 existsSync 分支）
      const stamp23 = npP1.date;
      const occupied23 = path.join(npDom0.root, 'P030_' + stamp23 + '_占位客户_已存在目录');
      check(!!tempRoot && insidePath(tempRoot, occupied23), '占位文件位于测试根之内（写入前断言）', occupied23);
      if (!tempRoot || !insidePath(tempRoot, occupied23)) throw new Error('占位文件不在测试根内，已中止写入：' + occupied23);
      fs.writeFileSync(occupied23, 'keep', 'utf8');
      await js('(function(){var i=document.getElementById("np-id");i.value="P030";i.dispatchEvent(new Event("input",{bubbles:true}));'
        + 'var n=document.getElementById("np-name");n.value="已存在目录";n.dispatchEvent(new Event("input",{bubbles:true}));'
        + 'var c=document.getElementById("np-client");c.value="占位客户";c.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&p.errors.path.indexOf("已存在")>=0&&p.canCreate===false;})()', 6000),
        '目标路径已存在时明确报错并禁止创建', await js('(function(){var p=window.__pst.newProjectPreview();return p?p.errors.path:"";})()'));
      const existBackend = await apiCall('window.api.createProject(' + JSON.stringify({ id: 'P030', name: '已存在目录', client: '占位客户' }) + ')');
      check(!!existBackend && existBackend.ok === false && /已存在/.test(existBackend.error || ''), '主进程拒绝覆盖已存在路径', JSON.stringify(existBackend));
      check(fs.existsSync(occupied23) && fs.readFileSync(occupied23, 'utf8') === 'keep', '已存在路径内容零改动');
      fs.rmSync(occupied23, { force: true });

      // 防回归：把根临时指向测试根之外的临时目录，主进程必须拒绝创建（绝不落盘）
      const cfgFile23 = ctx.userConfigPath();
      const cfgBackup23 = fs.readFileSync(cfgFile23);
      const outputNotesBefore23 = Object.keys((JSON.parse(cfgBackup23.toString('utf8')).outputNotes) || {}).sort();
      const outsideRoot23 = path.join(path.dirname(tempRoot), 'rc23-outside-test-root');
      fs.mkdirSync(outsideRoot23, { recursive: true });
      // I-5：测试根之外的项目目录，用于验证标记 / 备注 / 产出备注 / 改名全部被拒。
      const outsideProject23 = path.join(outsideRoot23, 'P033_' + stamp23 + '_越界客户_越界项目');
      const outsideDir23 = path.join(outsideProject23, npP1.topDirs[0]);
      const outsideFile23 = path.join(outsideDir23, '越界素材.aep');
      const outsideRel23 = npP1.topDirs[0] + '/越界素材.aep';
      fs.mkdirSync(outsideDir23, { recursive: true });
      fs.writeFileSync(outsideFile23, 'keep', 'utf8');
      try {
        const cfgObj23 = JSON.parse(cfgBackup23.toString('utf8'));
        cfgObj23.projectsRoot = outsideRoot23;
        fs.writeFileSync(cfgFile23, JSON.stringify(cfgObj23, null, 2) + '\n', 'utf8');
        const outsideCreate23 = await apiCall('window.api.createProject(' + JSON.stringify({ id: 'P031', name: '越界测试', client: '测试客户' }) + ')');
        check(!!outsideCreate23 && outsideCreate23.ok === false && /测试根/.test(outsideCreate23.error || ''),
          '测试模式拒绝在测试根之外创建项目', JSON.stringify(outsideCreate23));
        const outsideTarget23 = path.join(outsideRoot23, 'P031_' + stamp23 + '_测试客户_越界测试');
        check(!fs.existsSync(outsideTarget23), '测试根之外没有留下目录', outsideTarget23);

        const markOutside23 = await apiCall('window.api.setMark(' + JSON.stringify({ projectPath: outsideProject23, relPath: outsideRel23, mark: 'main' }) + ')');
        check(!!markOutside23 && markOutside23.ok === false && /测试模式/.test(markOutside23.error || ''),
          '测试模式拒绝在测试根之外写标记', JSON.stringify(markOutside23));
        const noteOutside23 = await apiCall('window.api.saveNote(' + JSON.stringify({ projectPath: outsideProject23, relPath: outsideRel23, note: '越界备注' }) + ')');
        check(!!noteOutside23 && noteOutside23.ok === false && /测试模式/.test(noteOutside23.error || ''),
          '测试模式拒绝在测试根之外写备注', JSON.stringify(noteOutside23));
        const outputOutside23 = await apiCall('window.api.saveOutputNote(' + JSON.stringify({ projectPath: outsideProject23, filePath: outsideFile23, note: '越界产出备注' }) + ')');
        check(!!outputOutside23 && outputOutside23.ok === false && /测试模式/.test(outputOutside23.error || ''),
          '测试模式拒绝在测试根之外写产出备注', JSON.stringify(outputOutside23));
        const previewOutside23 = await apiCall('window.api.previewRename(' + JSON.stringify({ projectPath: outsideProject23, relPath: outsideRel23, newContent: '越界改名' }) + ')');
        check(!!previewOutside23 && previewOutside23.ok === false && /测试模式/.test(previewOutside23.error || ''),
          '测试模式拒绝测试根之外的改名预览', JSON.stringify(previewOutside23));
        const renameOutside23 = await apiCall('window.api.renameProjectFile(' + JSON.stringify({ projectPath: outsideProject23, relPath: outsideRel23, newContent: '越界改名' }) + ')');
        check(!!renameOutside23 && renameOutside23.ok === false && /测试模式/.test(renameOutside23.error || ''),
          '测试模式拒绝测试根之外的重命名', JSON.stringify(renameOutside23));
        check(!fs.existsSync(path.join(outsideProject23, '.project_notes.json')), '越界标记 / 备注没有生成 .project_notes.json');
        const outsideFiles23 = fs.readdirSync(outsideDir23);
        check(outsideFiles23.length === 1 && outsideFiles23[0] === '越界素材.aep',
          '越界重命名未执行，原工程文件仍在', JSON.stringify(outsideFiles23));
        const cfgOutside23 = JSON.parse(fs.readFileSync(cfgFile23, 'utf8'));
        const outputNotesAfter23 = Object.keys(cfgOutside23.outputNotes || {}).sort();
        check(JSON.stringify(outputNotesBefore23) === JSON.stringify(outputNotesAfter23),
          '越界产出备注未新增 config 条目', JSON.stringify({ before: outputNotesBefore23.length, after: outputNotesAfter23.length }));
      } finally {
        fs.writeFileSync(cfgFile23, cfgBackup23);
      }
      await js('window.__pst.refreshNewProjectPreview()');
      await sleep(300);

      const createId = await js('window.__pst.newProjectPreview().suggestedId');
      await js('(function(){var i=document.getElementById("np-id");i.value=' + JSON.stringify(createId) + ';i.dispatchEvent(new Event("input",{bubbles:true}));'
        + 'var n=document.getElementById("np-name");n.value="回归新建片";n.dispatchEvent(new Event("input",{bubbles:true}));'
        + 'var c=document.getElementById("np-client");c.value="回归客户";c.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      check(await waitJs('(function(){var p=window.__pst.newProjectPreview();return !!p&&p.canCreate===true;})()', 8000), '恢复合法输入后可创建');
      check(await click('#np-create'), '点击「新建项目」提交');
      check(await waitJs('!window.__pst.newProjectModalOpen()', 10000), '创建后弹窗关闭');
      check(await waitJs('window.__pst.projectList().length === ' + (projBefore.length + 1), 10000), '项目列表刷新并新增 1 个',
        await js('window.__pst.projectList().length') + ' / 原 ' + projBefore.length);
      const createdProj = (await js('window.__pst.projectList()')).find(p => p.id === createId);
      check(!!createdProj, '空项目也出现在项目列表（扫描可见）', JSON.stringify(createdProj));
      check(!!createdProj && insidePath(tempRoot, createdProj.path), '新项目创建路径位于测试根内', createdProj && createdProj.path);
      const tree = createdProj ? countTree(createdProj.path) : null;
      check(!!tree && tree.files === 1 && tree.dirs >= 40, '新建目录仅含标准子目录 + 1 个 .project_spec.json 标识文件', JSON.stringify(tree));
      let newProjMeta = null;
      try { newProjMeta = JSON.parse(fs.readFileSync(path.join(createdProj.path, '.project_spec.json'), 'utf8')); } catch (e) {}
      check(!!newProjMeta && newProjMeta.projectId === createId && newProjMeta.clientName === '回归客户' &&
        newProjMeta.projectName === '回归新建片' && newProjMeta.filePrefix === '回归回归新建片' &&
        /^\d{8}$/.test(String(newProjMeta.startDate || '')) && typeof newProjMeta.defaultAuthor === 'string',
        '新建项目写入 .project_spec.json（插件据此识别当前工程所属项目与文件前缀）', JSON.stringify(newProjMeta));
      const topDirs23 = createdProj ? fs.readdirSync(createdProj.path).filter(n => {
        try { return fs.statSync(path.join(createdProj.path, n)).isDirectory(); } catch (e) { return false; }
      }) : [];
      check(topDirs23.length === 8 && topDirs23.every(n => /^\d{2}_/.test(n)), '一级目录按 01–08 现有模板创建', JSON.stringify(topDirs23));
      check(await waitJs('window.__pst.pageName()==="detail" && window.__pst.detailReady()', 15000), '创建成功后直接进入新项目详情');
      check(/空项目/.test(await textOf('.empty-title')), '空项目详情显示「空项目 · 待建工程」', await textOf('.empty-title'));
      // I-3：详情 tab 的「结构 X/8」与卡片同口径（目录存在数），空项目应为 8/8。
      const detailStructTab = await js('(function(){var b=document.querySelector(\'.page-detail .seg button[data-dv="struct"] .n\');return b?b.textContent.trim():"";})()');
      check(detailStructTab === '8/8', '空项目详情 tab 显示结构 8/8', detailStructTab);
      // I-4：空项目时间取项目文件夹 mtime，而不是 0。
      const createdState = (await js('window.__pst.stateProjects()')).find(p => p.id === createId);
      check(!!createdState && createdState.modified > 0, '空项目 modified 取文件夹时间且 > 0', createdState && createdState.modified);
      check(!!createdState && createdState.dirsPresent === createdState.dirsTotal,
        '空项目标准目录存在数为 8/8', createdState && (createdState.dirsPresent + '/' + createdState.dirsTotal));
      await apply({ page: 'all', wallMode: 'list', query: '' });
      check((await js('window.__pst.wallEmptyBadges()')) > 0, '全部项目列表为空项目显示「空项目」标记');
      const createdRowTime = await js('(function(){var r=document.querySelector(\'.wrow[data-proj="' + createId + '"] .w-mod\');return r?r.textContent.trim():"";})()');
      check(!!createdRowTime && createdRowTime !== '—', '新建空项目列表时间不是 —', createdRowTime);

      /* RC23：C1-F 连续卡片（临时恢复 100% 缩放 + 顶部导航以获得 1280 全宽，测完还原） */
      await js('window.__pst.setUi("zoomScale",100)');
      await sleep(500);
      await apply({ page: 'all', wallMode: 'cards', query: '', navLayout: 'top' });
      const rcCards = await js('window.__pst.wallCardsAudit()');
      check(!!rcCards && rcCards.count === projBefore.length + 1, '卡片视图项目数与列表一致', rcCards && rcCards.count);
      check(!!rcCards && rcCards.columns === 4 && rcCards.cards.every(c => c.width >= 290 && c.width <= 300 && c.height === 186 && c.coverHeight === 96),
        '1280：卡片连续 4 列、单卡约 298×186、封面 96px',
        rcCards && JSON.stringify({ cols: rcCards.columns, cards: rcCards.cards.map(c => [c.width, c.height, c.coverHeight]) }));
      check(!!rcCards && rcCards.groupHeads >= 1 && rcCards.headCount === rcCards.groupHeads &&
        rcCards.groups.every(gr => gr.title && gr.cards > 0 && (gr.ariaExpanded === 'true' || gr.ariaExpanded === 'false')) && rcCards.overflowX === false,
        '卡片按时间分组显示可折叠组头、网格自适应且无横向溢出',
        rcCards && JSON.stringify({ groups: rcCards.groupHeads, heads: rcCards.headCount, titles: rcCards.groupTitles, collapsed: rcCards.groups.map(gr => gr.collapsed), scroll: rcCards.scroll }));
      check(!!rcCards && rcCards.cards.every(c => c.tone && c.motif && /^结构 \d+\/\d+$/.test(c.structure) && (c.setActive || c.current)),
        '卡片含客户色封面 / 固定母题 / 结构 X/8 / 设为当前（RC24 起不再显示主重数量）',
        rcCards && rcCards.cards[0] && JSON.stringify({ tone: rcCards.cards[0].tone, structure: rcCards.cards[0].structure, set: rcCards.cards[0].setActive }));
      check(!!rcCards && !!rcCards.blank && rcCards.blank.badges.indexOf('空项目') >= 0 && rcCards.blank.height === 186 &&
        rcCards.blank.shadow === 'none', '空项目卡片显示「空项目」、高度 186px、无阴影',
        rcCards && rcCards.blank && JSON.stringify({ badges: rcCards.blank.badges, h: rcCards.blank.height, shadow: rcCards.blank.shadow }));
      // I-3 / I-4：新建空项目卡片的结构值与时间必须与详情一致。
      const createdCard = rcCards && rcCards.cards.find(c => c.id === createId);
      check(!!createdCard && createdCard.structure === '结构 8/8' && !/缺 \d+ 个目录/.test(createdCard.badges.join(' ')),
        '空项目卡片显示结构 8/8 且无缺目录告警',
        createdCard && JSON.stringify({ structure: createdCard.structure, badges: createdCard.badges }));
      check(!!createdCard && createdCard.time !== '更早' && !/—/.test(createdCard.meta),
        '空项目卡片角标不是更早、卡身时间不是 —',
        createdCard && JSON.stringify({ time: createdCard.time, meta: createdCard.meta }));
      check(!!rcCards && rcCards.cards.every(c => c.border && c.border !== 'rgba(0, 0, 0, 0)') && !!rcCards.current,
        '卡片使用 1px 边框且当前项目存在专属描边', rcCards && rcCards.current && JSON.stringify({ current: rcCards.current.border, other: rcCards.cards.filter(c => !c.current)[0] }));
      await apply({ page: 'all', wallMode: 'list', query: '', navLayout: 'side' });
      await js('window.__pst.setUi("zoomScale",110)');
      await sleep(400);

      // 命名模式双开关：写入 config.json 并在重启后保持
      await apply({ page: 'settings', settingsSection: 'rules' });
      check(await waitJs('!!document.querySelector("#settings-shell [data-naming-mode-card]")', 6000), '写操作进入设置规则模板页');
      // 命名模式：工程命名 / 产出命名两个独立开关，缺省简洁，点击持久化并保持焦点
      const nm0 = await js('window.__pst.stateNamingMode()');
      const nd0 = await js('window.__pst.namingModeDom()');
      const nmBtn = (g, val) => ((g && g.buttons) || []).filter(b => b.val === val)[0] || null;
      const nmBtnOk = b => !!b && b.tag === 'BUTTON' && b.type === 'button' && b.disabled === false && b.tabIndex >= 0;
      check(nm0.engineering === 'simple' && nm0.output === 'simple', '命名模式两开关缺省按简洁生效', JSON.stringify(nm0));
      const nmClean = await js('(function(){var c=document.querySelector("#settings-shell [data-naming-mode-card]");return c?{cardDesc:c.querySelectorAll(".card-desc").length,rowDesc:c.querySelectorAll("[data-naming-row] .muted:not([data-naming-mode-current])").length}:null;})()');
      check(!!nd0 && nd0.engineering && nd0.output &&
        nd0.engineering.key === 'namingModeEngineering' && nd0.output.key === 'namingModeOutput' &&
        nd0.engineering.role === 'group' && nd0.engineering.ariaLabel === '工程命名' &&
        nd0.output.role === 'group' && nd0.output.ariaLabel === '产出命名' &&
        /命名模式/.test(nd0.text) && /工程命名/.test(nd0.engineering.text) && /产出命名/.test(nd0.output.text) &&
        !/namingModeEngineering/.test(nd0.text) && !/namingModeOutput/.test(nd0.text) &&
        !/不会重命名已有文件/.test(nd0.text) && !/基地边缘测试_1201/.test(nd0.text) && !/动画_1201/.test(nd0.text) &&
        !/三端插件/.test(nd0.text) && !!nmClean && nmClean.cardDesc === 0 && nmClean.rowDesc === 0,
        '设置页规则模板命名模式卡片精简为标题 / 按钮 / 当前生效（移除键名与示例说明文字）', JSON.stringify({ eng: nd0 && nd0.engineering && nd0.engineering.text, out: nd0 && nd0.output && nd0.output.text, clean: nmClean }));
      for (const [name, g] of [['工程命名', nd0 && nd0.engineering], ['产出命名', nd0 && nd0.output]]) {
        const bS = nmBtn(g, 'simple'), bT = nmBtn(g, 'standard');
        check(!!g && g.buttons.length === 2 && nmBtnOk(bS) && nmBtnOk(bT) &&
          bS.text === '简洁（默认）' && bT.text === '标准' &&
          bS.pressed === true && bT.pressed === false &&
          bS.focusKey === 'settings-naming-' + (name === '工程命名' ? 'engineering' : 'output') + '-simple' &&
          bT.focusKey === 'settings-naming-' + (name === '工程命名' ? 'engineering' : 'output') + '-standard' &&
          g.current === '当前生效：简洁（内容名_MMDD[_序号]）',
          '「' + name + '」两个原生按钮控件（简洁默认 / 标准）且初始选中简洁', JSON.stringify(g && { b: g.buttons, cur: g.current }));
      }

      check(await click('#settings-shell [data-act="set-naming-mode"][data-kind="engineering"][data-val="standard"]'), '点击工程命名「标准」');
      check(await waitJs('window.__pst.stateNamingMode().engineering==="standard"', 5000), '工程命名切换为标准即时生效');
      await sleep(120);
      let nmCfg = ctx.readConfig();
      check(nmCfg.namingModeEngineering === 'standard' && nmCfg.namingModeOutput === undefined, '工程命名写入 config.namingModeEngineering 且不影响产出命名键', JSON.stringify({ e: nmCfg.namingModeEngineering, o: nmCfg.namingModeOutput }));
      let nd1 = await js('window.__pst.namingModeDom()');
      check(nmBtn(nd1.engineering, 'standard').pressed === true && nmBtn(nd1.engineering, 'simple').pressed === false &&
        nmBtn(nd1.engineering, 'standard').focused === true && nd1.engineering.current === '当前生效：标准（按 rules.json 模板）' &&
        nmBtn(nd1.output, 'simple').pressed === true && nmBtn(nd1.output, 'standard').pressed === false &&
        nd1.output.current === '当前生效：简洁（内容名_MMDD[_序号]）',
        '工程命名切标准后焦点回到同按钮，产出命名仍为简洁', JSON.stringify({ e: nd1.engineering, o: nd1.output }));

      check(await click('#settings-shell [data-act="set-naming-mode"][data-kind="output"][data-val="standard"]'), '点击产出命名「标准」');
      check(await waitJs('window.__pst.stateNamingMode().output==="standard"', 5000), '产出命名切换为标准即时生效');
      await sleep(120);
      nmCfg = ctx.readConfig();
      check(nmCfg.namingModeEngineering === 'standard' && nmCfg.namingModeOutput === 'standard', '两开关同时为标准时分别写入两个配置键', JSON.stringify({ e: nmCfg.namingModeEngineering, o: nmCfg.namingModeOutput }));
      let nd2 = await js('window.__pst.namingModeDom()');
      check(nmBtn(nd2.output, 'standard').pressed === true && nmBtn(nd2.output, 'standard').focused === true && nd2.output.current === '当前生效：标准（按 rules.json 模板）',
        '产出命名切标准后焦点回到同按钮', JSON.stringify(nd2.output));

      check(await click('#settings-shell [data-act="set-naming-mode"][data-kind="engineering"][data-val="simple"]'), '点击工程命名「简洁」');
      check(await waitJs('window.__pst.stateNamingMode().engineering==="simple" && window.__pst.stateNamingMode().output==="standard"', 5000), '仅工程命名切回简洁，产出命名保持标准');
      await sleep(120);
      nmCfg = ctx.readConfig();
      check(nmCfg.namingModeEngineering === 'simple' && nmCfg.namingModeOutput === 'standard', '两开关独立持久化（简洁 / 标准）', JSON.stringify({ e: nmCfg.namingModeEngineering, o: nmCfg.namingModeOutput }));
      let nd3 = await js('window.__pst.namingModeDom()');
      check(nmBtn(nd3.engineering, 'simple').pressed === true && nmBtn(nd3.engineering, 'simple').focused === true &&
        nd3.engineering.current === '当前生效：简洁（内容名_MMDD[_序号]）' &&
        nmBtn(nd3.output, 'standard').pressed === true && nd3.output.current === '当前生效：标准（按 rules.json 模板）',
        '工程简洁 / 产出标准组合的选中态与当前生效文案', JSON.stringify({ e: nd3.engineering, o: nd3.output }));

      check(await click('#settings-shell [data-act="set-naming-mode"][data-kind="engineering"][data-val="standard"]'), '再次点击工程命名「标准」');
      check(await waitJs('window.__pst.stateNamingMode().engineering==="standard" && window.__pst.stateNamingMode().output==="standard"', 5000), '工程命名再次切标准');
      await sleep(100);
      check(await click('#settings-shell [data-act="set-naming-mode"][data-kind="output"][data-val="simple"]'), '点击产出命名「简洁」留作重启保持状态');
      check(await waitJs('window.__pst.stateNamingMode().engineering==="standard" && window.__pst.stateNamingMode().output==="simple"', 5000), '最终保持工程标准 / 产出简洁');
      await sleep(120);
      nmCfg = ctx.readConfig();
      check(nmCfg.namingModeEngineering === 'standard' && nmCfg.namingModeOutput === 'simple', '最终命名双开关写入 config.json', JSON.stringify({ e: nmCfg.namingModeEngineering, o: nmCfg.namingModeOutput }));
      await apply({ page: 'recent', query: '' });

      // 防回归：配置缺失时测试模式必须播种测试根，绝不能继承开发机真实根
      const cfgPath23 = ctx.userConfigPath();
      const cfgBackupFinal = fs.readFileSync(cfgPath23);
      try {
        fs.unlinkSync(cfgPath23);
        const missingInfo23 = await apiCall('window.api.getCreateProjectInfo()');
        check(!!missingInfo23 && missingInfo23.ok && insidePath(tempRoot, missingInfo23.root),
          '配置缺失时强制使用测试根，不回退真实项目根', JSON.stringify({ root: missingInfo23 && missingInfo23.root, tempRoot }));
        check(!!missingInfo23 && path.resolve(missingInfo23.root || '').toLowerCase() !== path.resolve('D:\\Project\\2026').toLowerCase(),
          '配置缺失时未命中开发机真实项目根');
      } finally {
        fs.writeFileSync(cfgPath23, cfgBackupFinal);
      }
      await apply({ page: 'recent', query: '' });

      await apply({ page: 'recent' });

      /* ================================================================
         RC39 Step 4：最近改动页「最近改动 | 最近产出」视图切换 + 全部项目默认卡片
         ================================================================ */
      const waitCfg4 = async (fn, ms) => {
        const end = Date.now() + (ms || 5000);
        while (Date.now() < end) { try { if (fn()) return true; } catch (e) {} await sleep(100); }
        return false;
      };
      const cfg4 = () => { try { return ctx.readConfig() || {}; } catch (e) { return {}; } };

      /* 1) 最近改动默认视图 = 最近改动；页内居中胶囊切换（无副标题 / 无竖条） */
      await apply({ page: 'recent', query: '' });
      const rvDefault = await js('window.__pst.recentViewMode()');
      const rvDom0 = await js('window.__pst.recentOutputsDom()');
      check(rvDefault === 'changes' && !!rvDom0 && rvDom0.title === '最近动态' && rvDom0.viewSwitch.length === 2 &&
        rvDom0.viewSwitch[0].val === 'changes' && rvDom0.viewSwitch[0].pressed === true &&
        rvDom0.viewSwitch[0].text === '最近改动' && rvDom0.viewSwitch[1].val === 'outputs' &&
        rvDom0.viewSwitch[1].pressed === false && rvDom0.viewSwitch[1].text === '最近产出' &&
        rvDom0.viewSwitchCentered === true &&
        (await js('!!document.querySelector(".page[data-page=\\"recent\\"] .recent-toolbar") && !document.querySelector(".page[data-page=\\"recent\\"] .recent-outputs-toolbar")')) === true &&
        (await js('window.__pst.recentMarkInfo().rows.length')) > 0 &&
        (await js('window.__pst.visibleRecentCount ? true : document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length')) > 0,
        '最近改动默认显示「最近改动」+ 页内居中胶囊「最近改动 | 最近产出」，原分组/标记/搜索工具栏保留',
        JSON.stringify({ rvDefault, switch: rvDom0 && rvDom0.viewSwitch, centered: rvDom0 && rvDom0.viewSwitchCentered }));

      /* 2) 切到最近产出（真实点击）：跨项目汇总 P014 产出 + 视图状态写入配置 */
      const rvClickOut = await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="outputs"]');
      const rvOutReady = await waitJs('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return !!(i&&i.loaded&&!i.loading&&!i.scanning&&!i.partial&&d&&d.rowCount>0);})()', 15000);
      const rvCfgOut = await waitCfg4(() => cfg4().recentView === 'outputs');
      const rvDom1 = await js('window.__pst.recentOutputsDom()');
      const rvInfo1 = await js('window.__pst.recentOutputsInfo()');
      const rvNames1 = (rvInfo1 && rvInfo1.rows || []).map(r => r.fileName);
      check(rvClickOut && rvOutReady && rvCfgOut && (await js('window.__pst.recentViewMode()')) === 'outputs',
        '点击「最近产出」立即切换并写入 config.recentView=outputs', JSON.stringify({ hit: rvClickOut, cfg: cfg4().recentView, ready: rvOutReady }));
      check(!!rvDom1 && rvDom1.viewSwitch[1].pressed === true && rvDom1.viewSwitch[0].pressed === false &&
        rvDom1.title === '最近动态' && rvDom1.viewSwitchCentered === true &&
        (await js('!!document.querySelector(".page[data-page=\\"recent\\"] .recent-outputs-toolbar") && !document.querySelector(".page[data-page=\\"recent\\"] .recent-toolbar")')) === true &&
        rvDom1.groupControlCount === 1 && rvDom1.typeBtns.length === 6,
        '最近产出视图：胶囊选中态切换、类型筛选 + 搜索、页头分组控件仍只有 1 个、无原最近改动工具栏',
        JSON.stringify({ switch: rvDom1 && rvDom1.viewSwitch, types: rvDom1 && rvDom1.typeBtns.map(b => b.text), grp: rvDom1 && rvDom1.groupControlCount }));
      check(!!rvInfo1 && rvInfo1.count > 0 && rvInfo1.rows.every(r => !!r.projId && !!r.projName && !!r.projPath) &&
        rvInfo1.rows.some(r => r.fileName === '星河汽车_VF_1080p.mp4' && r.projId === 'P014' && r.typeKey === 'video') &&
        rvInfo1.rows.some(r => r.fileName === '星河汽车_草稿_1080p.mp4' && r.projId === 'P014' && r.typeKey === 'video') &&
        rvInfo1.rows.every(r => ['video','image','audio','sequence'].indexOf(r.typeKey) >= 0) &&
        rvInfo1.rows.every(r => !/\.(aep|c4d|prproj|blend)$/i.test(r.fileName)),
        '最近产出只汇总产出（P014 视频等），带所属项目字段，不含工程文件 / 改动',
        JSON.stringify({ count: rvInfo1 && rvInfo1.count, rows: rvInfo1 && rvInfo1.rows.map(r => r.projId + ':' + r.fileName + ':' + r.typeKey) }));
      check(!!rvDom1 && rvDom1.rows.length === rvInfo1.count && rvDom1.rows.every(r =>
        r.acts.length === 2 && r.acts[0].act === 'open-recent-output' && r.acts[1].act === 'open-recent-output-folder' && !r.acts[0].disabled && r.hasRowDataProj === false) &&
        rvDom1.groups.length > 0 && rvDom1.groups.every(g => g.rows > 0 && /条$/.test(g.count)) &&
        /按修改时间倒序/.test(rvDom1.streamEnd) && rvDom1.groupControlCount === 1,
        '最近产出行：每条 2 个操作（打开文件 / 打开文件夹），行点击改为右侧详情、「项目产出」按钮移入详情；时间分组 + 倒序说明',
        JSON.stringify({ rows: rvDom1 && rvDom1.rows.length, groups: rvDom1 && rvDom1.groups.map(g => [g.title, g.rows, g.count]), end: rvDom1 && rvDom1.streamEnd }));

      /* 3) 切回最近改动：原视图能力与 DOM 保留 */
      const rvClickCh = await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="changes"]');
      const rvChCfg = await waitCfg4(() => cfg4().recentView === 'changes');
      const rvDom2 = await js('window.__pst.recentOutputsDom()');
      check(rvClickCh && rvChCfg && (await js('window.__pst.recentViewMode()')) === 'changes' &&
        !!rvDom2 && rvDom2.viewSwitch[0].pressed === true && rvDom2.viewSwitch[1].pressed === false &&
        (await js('!!document.querySelector(".page[data-page=\\"recent\\"] .recent-toolbar") && !document.querySelector(".page[data-page=\\"recent\\"] .recent-outputs-toolbar")')) === true &&
        (await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length')) > 0,
        '点击「最近改动」切回原视图并写入 config.recentView=changes（原列表 / 分组 / 标记 / 搜索恢复）',
        JSON.stringify({ hit: rvClickCh, cfg: cfg4().recentView }));

      /* 4) 全部项目默认卡片模式（配置未手动选择 wallMode 时） */
      await apply({ page: 'all', query: '' });
      await js('window.__pst.reloadState()');
      await sleep(420);
      const allDefDom = await js('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");if(!p)return null;var s=p.querySelector(".scroll");var cards=Array.prototype.map.call(p.querySelectorAll(".wcard"),function(c){var r=c.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height)};});return {cards:cards.length,rows:p.querySelectorAll(".wrow").length,wallCards:!!p.querySelector(".wall-cards"),cardRectsOk:cards.every(c=>c.w>0&&c.h>0),gh:p.querySelectorAll(".gh-fold").length,overflowX:s?s.scrollWidth>s.clientWidth+2:null,seg:p.querySelector(".all-toolbar [data-seg=\\"wall\\"][aria-pressed=\\"true\\"]")?p.querySelector(".all-toolbar [data-seg=\\"wall\\"][aria-pressed=\\"true\\"]").dataset.val:""};})()');
      const allMode0 = await js('window.__pst.wallMode()');
      const allModeSaved0 = await js('window.__pst.wallModeSaved()');
      check(allMode0 === 'cards' && allModeSaved0 === 'cards' && !!allDefDom && allDefDom.cards > 0 && allDefDom.rows === 0 &&
        allDefDom.wallCards === true && allDefDom.cardRectsOk === true && allDefDom.gh > 0 && allDefDom.overflowX === false && allDefDom.seg === 'cards',
        '全部项目默认卡片模式：有卡片无列表行、卡片按钮选中、保留分组组头、无横向溢出',
        JSON.stringify({ mode: allMode0, saved: allModeSaved0, dom: allDefDom, cfg: cfg4().wallMode || '' }));
      await shot('rc39-step4-default-cards.png');

      /* 5) 卡片模式内：分组（相对/按周/按月）/ 搜索 / 空态 / 窄窗 */
      await apply({ page: 'all', wallMode: 'cards', query: '', ui: { timeGroup: 'day' } });
      const allDayDom = await js('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");if(!p)return null;return {cards:p.querySelectorAll(".wcard").length,rows:p.querySelectorAll(".wrow").length,gh:p.querySelectorAll(".gh-fold").length,titles:Array.prototype.map.call(p.querySelectorAll(".gh-t"),function(n){return n.textContent;}),overflowX:(function(){var s=p.querySelector(".scroll");return s?s.scrollWidth>s.clientWidth+2:null;})()};})()');
      check(!!allDayDom && allDayDom.cards > 0 && allDayDom.rows === 0 && allDayDom.gh > 0 && allDayDom.overflowX === false,
        '卡片模式按相对分组：组头 + 卡片网格，无列表行、无溢出', JSON.stringify(allDayDom));
      await apply({ page: 'all', wallMode: 'cards', query: '星河汽车', ui: { timeGroup: 'day' } });
      const allSearchDom = await js('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");return p?{cards:p.querySelectorAll(".wcard").length,rows:p.querySelectorAll(".wrow").length,empty:!!p.querySelector(".empty-state")}:null;})()');
      check(!!allSearchDom && allSearchDom.cards > 0 && allSearchDom.rows === 0 && allSearchDom.empty === false,
        '卡片模式搜索「星河汽车」：仍为卡片网格（无列表行）', JSON.stringify(allSearchDom));
      await apply({ page: 'all', wallMode: 'cards', query: '不存在的项目关键词zzz', ui: { timeGroup: 'day' } });
      const allEmptyDom = await js('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");if(!p)return null;var es=p.querySelector(".empty-state");var s=p.querySelector(".scroll");return {cards:p.querySelectorAll(".wcard").length,rows:p.querySelectorAll(".wrow").length,emptyTitle:es&&es.querySelector(".empty-title")?es.querySelector(".empty-title").textContent.trim():"",newBtn:!!(es&&es.querySelector("[data-act=\\"new-project\\"]")),overflowX:s?s.scrollWidth>s.clientWidth+2:null};})()');
      check(!!allEmptyDom && allEmptyDom.cards === 0 && allEmptyDom.rows === 0 && allEmptyDom.emptyTitle === '没有项目' && allEmptyDom.newBtn === true && allEmptyDom.overflowX === false,
        '卡片模式搜索无结果：显示「没有项目」空态与新建项目按钮', JSON.stringify(allEmptyDom));
      await apply({ page: 'all', wallMode: 'cards', query: '', ui: { timeGroup: 'day' } });
      ctx.win.setMinimumSize(760, 600);
      ctx.win.setContentSize(760, 900);
      await sleep(520);
      const allNarrowDom = await js('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");if(!p)return null;var cards=Array.prototype.map.call(p.querySelectorAll(".wcard"),function(c){var r=c.getBoundingClientRect();return {w:Math.round(r.width),left:Math.round(r.left),right:Math.round(r.right)};});var s=p.querySelector(".scroll");var tb=p.querySelector(".all-toolbar");return {win:window.innerWidth,cards:cards.length,rectsOk:cards.every(c=>c.w>0&&c.left>=-1&&c.right<=window.innerWidth+1),overflowX:s?s.scrollWidth>s.clientWidth+2:null,toolbarOverflow:tb?tb.scrollWidth>tb.clientWidth+2:null};})()');
      check(!!allNarrowDom && allNarrowDom.win <= 760 && allNarrowDom.cards > 0 && allNarrowDom.rectsOk === true && allNarrowDom.overflowX === false,
        '窄窗（760px）卡片模式：卡片仍在视口内、列表与工具条无横向溢出', JSON.stringify(allNarrowDom));
      await shot('rc39-step4-cards-narrow.png');
      ctx.win.setMinimumSize(1100, 720);
      ctx.win.setContentSize(1280, 900);
      await sleep(420);
      await apply({ page: 'all', wallMode: 'cards', query: '', ui: { timeGroup: 'month' } });

      /* 6) 手动选择 列表 / 卡片 写入配置并在重载状态后保持（持久化） */
      const clickList4 = await click('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="list"]');
      const list4Cfg = await waitCfg4(() => cfg4().wallMode === 'list');
      const list4Dom = await js('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");return p?{rows:p.querySelectorAll(".wrow").length,cards:p.querySelectorAll(".wcard").length,seg:p.querySelector(".all-toolbar [data-seg=\\"wall\\"][aria-pressed=\\"true\\"]").dataset.val}:null;})()');
      check(clickList4 && list4Cfg && (await js('window.__pst.wallMode()')) === 'list' && !!list4Dom && list4Dom.rows > 0 &&
        list4Dom.cards === 0 && list4Dom.seg === 'list',
        '手动切列表写入 config.wallMode=list 并更新界面', JSON.stringify({ hit: clickList4, cfg: cfg4().wallMode, dom: list4Dom }));
      await js('window.__pst.reloadState()');
      const list4Reload = await waitJs('window.__pst.wallMode()==="list" && !!document.querySelector(".page[data-page=\\"all\\"] .wrow") && !document.querySelector(".page[data-page=\\"all\\"] .wcard")', 8000);
      check(!!list4Reload, '重新加载状态后保持手动列表选择（不被默认卡片覆盖）');
      const clickCards4 = await click('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="cards"]');
      const cards4Cfg = await waitCfg4(() => cfg4().wallMode === 'cards');
      const cards4Dom = await js('(function(){var p=document.querySelector(".page[data-page=\\"all\\"]");return p?{rows:p.querySelectorAll(".wrow").length,cards:p.querySelectorAll(".wcard").length,seg:p.querySelector(".all-toolbar [data-seg=\\"wall\\"][aria-pressed=\\"true\\"]").dataset.val}:null;})()');
      check(clickCards4 && cards4Cfg && !!cards4Dom && cards4Dom.cards > 0 && cards4Dom.rows === 0 && cards4Dom.seg === 'cards',
        '手动切回卡片写入 config.wallMode=cards 并更新界面', JSON.stringify({ hit: clickCards4, cfg: cfg4().wallMode, dom: cards4Dom }));
      await js('window.__pst.reloadState()');
      const cards4Reload = await waitJs('window.__pst.wallMode()==="cards" && !!document.querySelector(".page[data-page=\\"all\\"] .wcard") && !document.querySelector(".page[data-page=\\"all\\"] .wrow")', 8000);
      check(!!cards4Reload, '重新加载状态后保持手动卡片选择');

      /* 7) 收尾留给 persist 重启验证：列表选择 + 最近产出视图 */
      await click('.page[data-page="all"] .all-toolbar [data-seg="wall"][data-val="list"]');
      const endListCfg = await waitCfg4(() => cfg4().wallMode === 'list');
      check(endListCfg && (await js('window.__pst.wallMode()')) === 'list', 'write 收尾保存手动列表选择供重启验证');
      await apply({ page: 'recent', query: '' });
      await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="outputs"]');
      const endOutCfg = await waitCfg4(() => cfg4().recentView === 'outputs');
      check(endOutCfg && (await js('window.__pst.recentViewMode()')) === 'outputs', 'write 收尾保存最近产出视图供重启验证');
      await sleep(200);
    }

    /* ================================================================
       外部备注同步 / 防覆盖（独立模式：notes-sync）
       ================================================================ */
    if (mode === 'notes-sync') {
      const root = await js('window.__pst.stateRoot()');
      check(!!tempRoot && root && path.resolve(root).toLowerCase() === path.resolve(tempRoot).toLowerCase(),
        '备注同步测试运行在临时根目录', root);
      if (!tempRoot || path.resolve(root).toLowerCase() !== path.resolve(tempRoot).toLowerCase()) {
        throw new Error('拒绝在非临时根目录执行备注同步测试');
      }
      const all = [];
      for (const g of await js('window.__pst.stateRecent()')) for (const it of g.items) all.push(it);
      const ae = all.find(it => it.kind === 'AE' && !/(^|[\\/])00_测试草稿([\\/]|$)/.test(it.relPath))
        || all.find(it => it.kind === 'AE');
      check(!!ae, '找到可测试的 AE 工程', ae && ae.relPath);
      if (!ae) throw new Error('没有可测试的 AE 工程');
      const notesPath = path.join(ae.projPath, '.project_notes.json');
      const diskItem = () => {
        const obj = readJson(notesPath) || {};
        const items = Array.isArray(obj.items) ? obj.items : [];
        return { obj, item: items.find(x => sameRel(x.relPath, ae.relPath)) || null };
      };
      const mutateDisk = fn => {
        const obj = readJson(notesPath) || { version: 1, items: [] };
        if (!Array.isArray(obj.items)) obj.items = [];
        let it = obj.items.find(x => sameRel(x.relPath, ae.relPath));
        if (!it) {
          it = { relPath: ae.relPath, kind: ae.kind || 'AE', star: '', note: '', updatedAt: '2026-01-01 00:00' };
          obj.items.push(it);
        }
        fn(it, obj);
        fs.writeFileSync(notesPath, JSON.stringify(obj, null, 2) + '\n', 'utf8');
        return it;
      };

      await apply({ page: 'recent', select: ae.key });
      check(await waitJs('!!document.getElementById("note-edit")', 8000), '选中工程后备注编辑器就绪');
      await sleep(350); // 等待渲染层下发 watchNotesProjects 到主进程
      const watched = await js('window.__pst.watchedNotes()');
      check(watched.indexOf(path.resolve(ae.projPath).toLowerCase()) >= 0,
        '当前选中工程所属项目已登记备注监听', watched);

      // 1) 干净状态：别处写入后，不切窗口也自动重读
      const ext1 = '别处更新-自动重读 ' + Date.now();
      mutateDisk(it => { it.note = ext1; });
      let refreshed = false;
      for (let i = 0; i < 50; i++) {
        const ed = await js('window.__pst.noteEditor()');
        if (ed && ed.value === ext1 && ed.saved === ext1) { refreshed = true; break; }
        await sleep(120);
      }
      check(refreshed, '其他软件写入备注后桌面端自动重读（无需切回窗口）', JSON.stringify(await js('window.__pst.noteEditor()')));

      // 2) 未保存草稿：外部更新自动刷新列表，但保留正在输入的内容并提示冲突
      const draft1 = '我的未保存草稿 ' + Date.now();
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(draft1) +
        ';t.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      const ext2 = '别处再次更新 ' + Date.now();
      mutateDisk(it => { it.note = ext2; });
      let dirtyKept = false;
      let lastEd = null;
      for (let i = 0; i < 50; i++) {
        lastEd = await js('window.__pst.noteEditor()');
        if (lastEd && lastEd.value === draft1 && /别处已更新|保存时会确认/.test(lastEd.status || '')) { dirtyKept = true; break; }
        await sleep(120);
      }
      check(dirtyKept, '外部更新时保留未保存草稿并提示保存前会确认', JSON.stringify(lastEd));

      // 3) 保存冲突选“取消”：不覆盖磁盘，载入最新内容
      await js('(function(){window.__confirmCalls=0;window.confirm=function(){window.__confirmCalls++;return false;};return true;})()');
      await click('#note-save');
      let cancelOk = false;
      for (let i = 0; i < 50; i++) {
        const ed = await js('window.__pst.noteEditor()');
        const di = diskItem();
        if (ed && ed.value === ext2 && ed.saved === ext2 && di.item && di.item.note === ext2) { cancelOk = true; break; }
        await sleep(100);
      }
      const cancelCalls = await js('window.__confirmCalls');
      const cancelStatus = await js('(function(){var e=document.getElementById("note-status");return e?e.textContent:"";})()');
      check(cancelOk && cancelCalls >= 1, '保存冲突取消后未覆盖别处内容，并载入最新备注', JSON.stringify({ ok: cancelOk, calls: cancelCalls, status: cancelStatus }));
      check(cancelStatus === '已载入最新内容', '冲突取消后状态提示「已载入最新内容」', cancelStatus);

      // 4) 保存冲突选“覆盖”：用户确认后才写入
      const draft2 = '确认覆盖后的备注 ' + Date.now();
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(draft2) +
        ';t.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      const ext3 = '覆盖前的别处更新 ' + Date.now();
      mutateDisk(it => { it.note = ext3; });
      let dirty2 = false;
      for (let i = 0; i < 50; i++) {
        const ed = await js('window.__pst.noteEditor()');
        if (ed && ed.value === draft2 && /别处已更新|保存时会确认/.test(ed.status || '')) { dirty2 = true; break; }
        await sleep(120);
      }
      check(dirty2, '再次外部更新仍保留草稿', JSON.stringify(await js('window.__pst.noteEditor()')));
      await js('(function(){window.__confirmCalls=0;window.confirm=function(){window.__confirmCalls++;return true;};return true;})()');
      await click('#note-save');
      let overwriteOk = false;
      for (let i = 0; i < 60; i++) {
        const di = diskItem();
        const ed = await js('window.__pst.noteEditor()');
        if (di.item && di.item.note === draft2 && ed && ed.saved === draft2) { overwriteOk = true; break; }
        await sleep(100);
      }
      const overwriteCalls = await js('window.__confirmCalls');
      check(overwriteOk && overwriteCalls >= 1, '用户确认覆盖后才把草稿写入备注', JSON.stringify({ ok: overwriteOk, calls: overwriteCalls }));

      // 5) 标记冲突：界面基线过期时，别处刚改的标记不会被静默覆盖
      await apply({ page: 'recent', select: ae.key });
      const stNow = await js('window.__pst.stateRecent()');
      let uiMark = '';
      for (const g of stNow) for (const it of (g.items || [])) if (it.key === ae.key) uiMark = it.mark || '';
      const extStar = uiMark === 'main' ? 'test' : 'main';
      const directMark = await apiCall('window.api.setMark(' + JSON.stringify({ projectPath: ae.projPath, relPath: ae.relPath, mark: extStar, kind: ae.kind }) + ')');
      check(!!directMark && directMark.ok === true, '模拟其他软件先把标记改为 ' + extStar, JSON.stringify(directMark));
      await click('.markpick [data-mark="key"]');
      let markConflictOk = false;
      for (let i = 0; i < 60; i++) {
        const di = diskItem();
        const pressed = await js('(function(){var e=document.querySelector(\'.markpick [data-mark="' + extStar + '"][aria-pressed="true"]\');return !!e;})()');
        if (di.item && di.item.star === extStar && pressed) { markConflictOk = true; break; }
        await sleep(100);
      }
      const markAfter = diskItem();
      check(markConflictOk, '标记冲突时保留别处最新值并刷新界面为最新标记', JSON.stringify({ diskStar: markAfter.item && markAfter.item.star, expected: extStar }));
    }

    /* ================================================================
       完整首次引导 + 示例项目 + 设置 + 详情
       ================================================================ */
    if (mode === 'onboarding-full') {
      if (!tempRoot) throw new Error('PST_E2E_ROOT 未设置');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 20000), '首次启动显示引导第 1 步');
      check(await js('!!document.querySelector(".ob-overlay:not([hidden]) .ob-wrap")'), '引导为全窗口遮罩 + 居中卡片');
      check(await js('!!document.getElementById("main").inert'), '引导期间主界面不可操作');
      check(await js('window.__pst.sidebarNavCount() === 3'), '引导层下方主界面已渲染 3 项导航');
      await shot('ob-1.png');

      await click('[data-act="ob-next"]');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="2"]\')', 8000), '进入第 2 步（项目根目录）');
      const ruleText = await textOf('.ob-body');
      check(/命名/.test(ruleText) && /P\d{3}_\d{8}_/.test(ruleText), '第 2 步说明命名规则');
      origDialog = ctx.dialog.showOpenDialog;
      ctx.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [tempRoot] });
      await click('[data-act="ob-choose-root"]');
      check(await waitJs('window.__pst.stateRoot() && window.__pst.stateRoot().toLowerCase()===' +
        JSON.stringify(path.resolve(tempRoot).toLowerCase()), 15000), '选择文件夹可设置项目根目录', await js('window.__pst.stateRoot()'));
      await shot('ob-2.png');

      await click('[data-act="ob-next"]');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="3"]\')', 8000), '进入第 3 步（示例 / 自有目录）');
      await click('[data-act="ob-load-demo"]');
      const demoLoaded = await waitJs('(function(){var s=window.__pst.stateStats();return !!s&&s.totalProjects===8;})()', 60000);
      const demoStats = await js('window.__pst.stateStats()');
      check(demoLoaded, '加载示例项目后扫描出 8 个项目', demoStats && demoStats.totalProjects);
      check(/demo-projects/i.test(await js('window.__pst.stateRoot()')), '项目根目录切到示例目录', await js('window.__pst.stateRoot()'));
      await shot('ob-3.png');

      await click('[data-act="ob-next"]');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="4"]\')', 8000), '进入第 4 步（完成）');
      await shot('ob-4.png');
      await click('[data-act="ob-finish"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\') && !!document.querySelector(\'.page[data-page="recent"]\')', 10000), '完成引导后进入最近改动');
      check(ctx.readConfig().onboardingCompleted === true, '完成引导写入 onboardingCompleted');
      await shot('main-recent.png');

      // 三项主导航 + 左下角设置入口
      const obTb = await js('window.__pst.topbarInfo()');
      check(!!obTb && obTb.height === 56 && obTb.pillCount === 4 && obTb.centerOffset <= 0.5,
        '新用户默认顶栏 56px 四胶囊居中', obTb && JSON.stringify({ h: obTb.height, pills: obTb.pillCount, off: obTb.centerOffset }));
      check(await js('window.__pst.appliedNavLayout()') === 'top', '新用户默认顶部导航');
      check(await click('#nav-toggle'), '引导完成后可切换左侧栏导航');
      check(await waitJs('window.__pst.appliedNavLayout()==="side"', 4000), '切换后侧栏导航生效');
      const navLabels = await js('window.__pst.sidebarNavLabels()');
      check(navLabels.length === 3 && navLabels.join('/') === '最近动态/全部项目/项目详情', '侧栏三个主导航项', navLabels.join(' | '));
      check(await js('window.__pst.titlebarHasSearch()') === false, '标题栏没有假搜索框');
      check(await js('window.__pst.sideSettingsExists()') === true, '设置入口在侧栏底部');
      const obRail = await js('window.__pst.railInfo()');
      check(!!obRail && obRail.displayed && obRail.width === 240 && obRail.navCount === 3 && !obRail.hasRootRow, '侧栏 240px、3 个导航项、无路径行', JSON.stringify(obRail));
      check(await js('window.__pst.sideSettingsAboveFoot()') === true, '设置入口在版本/本地优先之上');
      check(await js('!!document.querySelector(".sidebar .side-divider")'), '设置入口有分隔线');
      let navOk = true;
      for (const [key, sel] of [['recent', '.page[data-page="recent"]'], ['all', '.page[data-page="all"]'], ['detail', '.page[data-page="detail"]']]) {
        const clicked = await click('.sidebar .navi[data-page="' + key + '"]');
        const shown = await waitJs('!!document.querySelector(' + JSON.stringify(sel) + ')', 10000);
        // 项目详情先显示加载占位，等异步数据到位再按 Ctrl K，避免聚焦不到详情搜索框。
        if (key === 'detail') await waitJs('window.__pst.detailReady()', 15000);
        if (!(clicked && shown)) navOk = false;
        await js('(function(){document.body.focus();document.dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true,bubbles:true}));return true;})()');
        await sleep(220);
        const focused = await js('document.activeElement && document.activeElement.getAttribute("data-q")');
        check(focused === key, 'Ctrl K 聚焦「' + key + '」页搜索框', focused);
      }
      check(navOk, '三个主菜单可切换并显示对应页面');

      // 全部项目默认卡片模式（RC39 Step 4），手动切列表显示 8 行
      await click('.sidebar .navi[data-page="all"]');
      await waitJs('!!document.querySelector(".wcard")', 8000);
      check(await js('window.__pst.wallMode() === "cards"'), '全部项目默认进入卡片模式');
      check(await js('document.querySelectorAll(".wcard").length === 8 && document.querySelectorAll(".wrow").length === 0'), '全部项目默认卡片显示 8 个项目');
      check(await js('window.__pst.wallGroupTitles().length >= 2'), '全部项目按时间分组');
      await shot('main-all-cards.png');
      await click('[data-seg="wall"][data-val="cards"]');
      await sleep(300);
      await click('[data-seg="wall"][data-val="list"]');
      await waitJs('!!document.querySelector(".wrow")', 8000);
      const wrows = await js('document.querySelectorAll(".wrow").length');
      check(wrows === 8, '全部项目列表显示 8 个项目', wrows);
      await sleep(120);

      // 项目详情
      await click('.sidebar .navi[data-page="detail"]');
      check(await waitJs('!!document.querySelector(".phead-name")', 12000), '项目详情显示当前激活项目');
      const active = await js('window.__pst.stateActive()');
      const pname = await textOf('.phead-name');
      check(!active || pname.indexOf(active.name) >= 0, '详情页头是当前激活项目', pname);
      check(await js('document.querySelectorAll(".phead-stats .pstat").length === 0 && !document.querySelector(".phead-chips") && !!document.querySelector(".phead-aux")'), '详情页头无独立大数字 / 无统计条，辅助行存在');
      check(!(await js('!!document.querySelector(".phead-path")')), '详情页头不再显示重复的项目路径行');
      check(await js('document.querySelectorAll("#detail-proj-switch option").length === 8'), '切换项目下拉 8 个项目');
      check(await js('!!document.querySelector(\'.phead-tools [data-act="open-folder"]\')'), '详情页提供打开项目目录');
      await apply({ page: 'detail', clearDetail: true });
      check(await waitJs('!!document.querySelector(".detail-empty")', 8000), '未选项目时显示空状态');
      check(!(await js('!!document.querySelector(".insp")')), '空状态没有检查器');
      await shot('detail-empty.png');

      // 设置：整窗独立页 + 5 项菜单 + 单一外观入口
      await click('#side-settings');
      check(await waitJs('!!document.querySelector("#settings-shell .set-nav")', 8000), '设置页显示页内菜单');
      check(await js('window.__pst.settingsMainSidebarVisible()') === false, '设置页不显示主界面侧栏');
      check(await js('window.__pst.settingsMenuCount() === 5'), '设置页内菜单 5 个分项', await js('window.__pst.settingsMenuCount()'));
      check(await js('window.__pst.settingsMenuWidth() === 260'), '设置左栏 260px', await js('window.__pst.settingsMenuWidth()'));
      check(await js('window.__pst.settingsReturnPage()') === 'detail', '记住来源页 detail', await js('window.__pst.settingsReturnPage()'));
      for (const sec of [
        { key: 'root', name: '项目根目录' }, { key: 'plugins', name: '软件与插件' },
        { key: 'rules', name: '规则模板' }, { key: 'appearance', name: '外观' },
        { key: 'about', name: '关于' }
      ]) {
        const opened = await click('#settings-shell [data-set="' + sec.key + '"]');
        const shown = await waitJs('!!document.querySelector("#settings-shell .set-page")', 6000);
        check(opened && shown, '设置分项「' + sec.name + '」可打开');
      }
      check(ctx.readConfig().settingsSection === 'about', '设置分项写入用户配置', ctx.readConfig().settingsSection);
      await click('#settings-shell [data-set="appearance"]');
      check(await waitJs('window.__pst.settingsTitle()==="外观"', 5000), '外观入口直达外观单页');
      const apRowKeys = await js('window.__pst.settingsRowKeys()');
      const apInline = await js('!!document.querySelector(\'#settings-shell .set-row[data-ui-row="ballStyle"] .set-row-inline[data-ui-row="showBall"]\')');
      check(apRowKeys.length === 12 && apInline === true, '外观单页承载 12 张设置卡片（显示悬浮球并入悬浮球样式卡片内）', JSON.stringify({ keys: apRowKeys, inline: apInline }));

      // 根目录页要素
      await click('#settings-shell [data-set="root"]');
      await waitJs('!!document.querySelector("#settings-shell .set-page")', 6000);
      const rootPanel = await textOf('#settings-shell .set-main');
      check(/命名规则/.test(rootPanel) && /P\d{3}_\d{8}_/.test(rootPanel), '根目录页展示命名规则');
      check(!/不符合这个命名的文件夹不会显示在列表里/.test(rootPanel) && !/换个关键词/.test(rootPanel) &&
        (await js('document.querySelectorAll(\'#settings-shell [data-set-panel="root"] > section > .setrules .sr\').length')) === 3,
        '根目录页保留命名规则 / 文件夹格式 / 示例项目三行，移除说明性文字');
      check(await js('!!document.querySelector(\'[data-act="load-demo"]\') && !!document.querySelector(\'[data-act="choose-root"]\') && !!document.querySelector(\'[data-act="rescan"]\')'),
        '根目录页提供加载示例 / 更改目录 / 重新扫描');
      check(/配置文件/.test(rootPanel), '根目录页显示配置文件位置');

      // 已存在示例 -> 覆盖确认
      await click('[data-act="load-demo"]');
      check(await waitJs('!!document.querySelector(\'[data-act="demo-overwrite"]\')', 10000), '示例已存在时先提示覆盖');
      await click('[data-act="demo-overwrite"]');
      check(await waitJs('(function(){var s=window.__pst.stateStats();return !!s&&s.totalProjects===8;})()', 60000), '确认覆盖后示例仍为 8 个项目');

      // 默认值：全部项目页头按钮 + 弹窗保存
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      check(await waitJs('!window.__pst.settingsVisible()', 6000), 'Esc 退出设置以测试默认值弹窗');
      await click('.sidebar .navi[data-page="all"]');
      check(await waitJs('!!document.querySelector(\'.page[data-page="all"] [data-act="defaults-open"]\')', 8000), '全部项目页头提供「默认值」按钮');
      check(await click('[data-act="defaults-open"]'), '点击「默认值」打开弹窗');
      check(await waitJs('window.__pst.defaultsModalOpen()', 5000), '默认值弹窗已打开');
      await js('(function(){var a=document.getElementById("set-author");a.value="E2E制作人";a.dispatchEvent(new Event("input",{bubbles:true}));var r=document.getElementById("set-resolution");if(r){r.value="4K";r.dispatchEvent(new Event("change",{bubbles:true}));}return true;})()');
      await click('[data-act="defaults-save"]');
      check(await waitJs('(function(){var s=window.__pst.stateDefaults();return !!s&&s.defaultAuthor==="E2E制作人"&&s.defaultResolution==="4K";})()', 8000),
        '默认制作人与分辨率可保存', JSON.stringify(await js('window.__pst.stateDefaults()')));
      check(!(await js('window.__pst.defaultsModalOpen()')), '保存后默认值弹窗关闭');
      await apply({ page: 'detail' });
      await click('#side-settings');
      check(await waitJs('window.__pst.settingsVisible()', 6000), '重新进入设置继续后续检查');

      // 插件 / 规则 / 关于
      await click('#settings-shell [data-set="plugins"]');
      await waitJs('!!document.querySelector("[data-plugin-card]")', 6000);
      check(await js('document.querySelectorAll("[data-plugin-group]").length >= 1'), '软件与插件按软件分块');
      const pblocks = await js('window.__pst.pluginBlocks()');
      check(pblocks.length >= 3, '软件与插件至少三块（AE / C4D / Blender）', JSON.stringify(pblocks.map(b => b.app)));
      check(pblocks.every((b, i) => i === 0 || b.t >= pblocks[i - 1].t + pblocks[i - 1].h), '三块纵向排列互不重叠', JSON.stringify(pblocks));
      check(pblocks.every(b => Math.abs(b.l - pblocks[0].l) <= 1 && b.w > 600), '每块占满一行宽度', JSON.stringify(pblocks));
      check(pblocks.every(b => b.bg && b.bg !== 'rgba(0, 0, 0, 0)' && b.borderW === '1px' && b.borderStyle === 'solid' && b.radius === 12),
        '每个软件卡片有独立底色 / 1px 线 / 12px 圆角',
        JSON.stringify(pblocks.map(b => ({ app: b.app, bg: b.bg, border: b.borderW + ' ' + b.borderStyle, radius: b.radius }))));
      check(pblocks.every(b => !b.inCard), '三个软件卡片不在同一个大容器内', JSON.stringify(pblocks.map(b => b.inCard)));
      const pGaps = pblocks.slice(1).map((b, i) => b.t - (pblocks[i].t + pblocks[i].h));
      check(pGaps.length >= 2 && pGaps.every(g => Math.abs(g - 12) <= 1), '软件卡片之间间距 12px', JSON.stringify(pGaps));
      check(await js('!!document.querySelector(\'[data-key="deploy-all"]\')'), '提供一键部署全部');
      const pluginsClean = await js('(function(){var p=document.querySelector(\'#settings-shell [data-set-panel="plugins"]\');if(!p)return null;var t=p.textContent||"";return {cardDesc:p.querySelectorAll(".card-desc").length,hasRecord:/部署记录/.test(t),hasLog:!!p.querySelector(".deploylog"),oldHint:/点右上角「一键部署全部」开始/.test(t)||/本次启动的最近一次部署结果/.test(t)};})()');
      check(!!pluginsClean && pluginsClean.cardDesc === 0 && pluginsClean.hasRecord && pluginsClean.hasLog && pluginsClean.oldHint === false,
        '插件页保留软件卡片 / 部署记录状态，移除卡片说明与启动部署引导文字', JSON.stringify(pluginsClean));
      await click('#settings-shell [data-set="rules"]');
      await waitJs('!!document.querySelector("#settings-shell .rtree")', 6000);
      check((await js('window.__pst.stateRules().folders.length')) > 10, '规则模板展示标准目录');
      const rulesPanel = await textOf('#settings-shell [data-set-panel="rules"]');
      check(/当前方案/.test(rulesPanel) && /规则来源/.test(rulesPanel) && /命名模板/.test(rulesPanel) && !/来源说明/.test(rulesPanel) &&
        !/安装包内置 rules\.json（只读）/.test(rulesPanel),
        '规则模板页保留功能值行并移除「来源说明」解释行');
      await click('#settings-shell [data-set="about"]');
      await waitJs('!!document.querySelector(\'#settings-shell [data-set-panel="about"]\')', 6000);
      const aboutPanel = await textOf('#settings-shell [data-set-panel="about"]');
      check(aboutPanel.includes(await js('window.__pst.stateVersion()')), '关于页显示版本号');
      check(aboutPanel.includes(ctx.userConfigPath()), '关于页显示配置文件完整路径');
      check(await js('!!document.querySelector(\'[data-act="check-update"]\')'), '关于页提供检查更新');
      const aboutSrKeys = await js('Array.prototype.map.call(document.querySelectorAll(\'#settings-shell [data-set-panel="about"] .setrules .sr .k\'),function(n){return n.textContent.trim();})');
      check(aboutSrKeys.join('/') === '当前版本/最近检查/更新状态/更新源/配置文件',
        '关于页只保留功能状态行（当前版本 / 最近检查 / 更新状态 / 更新源 / 配置文件），移除安装方式 / 写入范围 / 说明 / 安全', JSON.stringify(aboutSrKeys));
      const aboutClean = await js('(function(){var p=document.querySelector(\'#settings-shell [data-set-panel="about"]\');var t=p?p.textContent:"";var d=document.querySelector("[data-desktop-settings]");var dt=d?d.textContent:"";var q=function(s){return document.querySelector(s);};return {explanations:/NSIS 安装包增量更新/.test(t)||/更新不会修改用户设置/.test(t)||/这是你的用户设置文件/.test(t)||/所有写路径都校验/.test(t)||/启动时静默检查一次/.test(t)||/示例项目会复制到用户数据目录/.test(t),hintEl:!!q("[data-update-source-hint]"),customHelp:!!q("#update-source-custom-help"),cardDesc:(p?p.querySelectorAll(".card-desc").length:1),desktopCardDesc:d?d.querySelectorAll(".card-desc").length:-1,desktopSr:d?d.querySelectorAll(".setrules .sr").length:-1,desktopText:dt,configured:(q("[data-desktop-settings] [data-shortcut-configured]")||{}).textContent||"",keyLabel:(q("[data-desktop-settings] [data-shortcut-label]")||{}).textContent||"",status:(q("[data-desktop-settings] [data-shortcut-status]")||{}).textContent||"",toggleOn:(q("[data-desktop-settings] [data-act=\\"toggle-close-to-tray\\"]")||{}).textContent||""};})()');
      check(!!aboutClean && aboutClean.explanations === false && aboutClean.hintEl === false && aboutClean.customHelp === false && aboutClean.cardDesc === 0 &&
        aboutClean.desktopCardDesc === 0 && aboutClean.desktopSr === 0 &&
        !/右键菜单「退出」/.test(aboutClean.desktopText) && !/再次启动/.test(aboutClean.desktopText) && !/首次提示/.test(aboutClean.desktopText) &&
        !/左键单击/.test(aboutClean.desktopText) && !/在任意程序下按/.test(aboutClean.desktopText) && !/点右上角关闭/.test(aboutClean.desktopText) &&
        /已配置快捷键/.test(aboutClean.configured) && aboutClean.keyLabel.length > 0 && aboutClean.status.length > 0 && /已开启/.test(aboutClean.toggleOn),
        '关于页与后台卡片移除防御性说明 / 更新源提示 / 托盘与单实例解释行，保留快捷键标签、已配置/状态与开关等功能信息',
        JSON.stringify({ explanations: aboutClean && aboutClean.explanations, hintEl: aboutClean && aboutClean.hintEl, customHelp: aboutClean && aboutClean.customHelp, cardDesc: aboutClean && aboutClean.cardDesc, desktopCardDesc: aboutClean && aboutClean.desktopCardDesc, desktopSr: aboutClean && aboutClean.desktopSr, configured: aboutClean && aboutClean.configured, keyLabel: aboutClean && aboutClean.keyLabel, status: aboutClean && aboutClean.status, toggleOn: aboutClean && aboutClean.toggleOn }));
      await shot('settings-about.png');

      // 返回应用回到来源页 detail（Esc）
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      check(await waitJs('!window.__pst.settingsVisible() && window.__pst.pageName()==="detail"', 6000), 'Esc 返回应用回到来源页 detail');

      // 重新查看引导（再次进入设置，仍停在关于页）
      check(await click('#side-settings'), '可再次进入设置');
      check(await waitJs('window.__pst.settingsVisible()', 5000), '设置再次打开');
      const rootBefore = await js('window.__pst.stateRoot()');
      await click('[data-act="ob-reopen"]');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 8000), '「重新查看引导」可再次打开引导');
      check((await js('window.__pst.stateRoot()')) === rootBefore, '重新查看引导不覆盖已有配置');
      await click('[data-act="ob-skip"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\') && window.__pst.pageName()==="recent"', 10000), '跳过引导回到主界面');
    }

    /* ================================================================
       重启保持（复用 write 的 userData / 临时根）
       ================================================================ */
    if (mode === 'persist') {
      if (!tempRoot) throw new Error('PST_E2E_ROOT 未设置');
      const cfg = ctx.readConfig();
      /* RC39 Step 4：重启恢复 write 收尾保存的手动列表选择与最近产出视图 */
      const p4wall = await js('window.__pst.wallMode()');
      const p4rv = await js('window.__pst.recentViewMode()');
      const p4rvDom = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&d.viewSwitch&&d.viewSwitch[1]&&d.viewSwitch[1].pressed&&d.rowCount>0);})()', 12000);
      check(p4wall === 'list' && cfg.wallMode === 'list', '重启后恢复手动列表选择 wallMode=list（配置与渲染一致）', JSON.stringify({ ui: p4wall, cfg: cfg.wallMode }));
      check(p4rv === 'outputs' && cfg.recentView === 'outputs' && !!p4rvDom,
        '重启后恢复最近产出视图（config.recentView=outputs，视图胶囊与产出列表已渲染）', JSON.stringify({ ui: p4rv, cfg: cfg.recentView, dom: !!p4rvDom }));
      await js('(function(){var b=document.querySelector(".viewswitch [data-seg=\\"recentView\\"][data-val=\\"changes\\"]");if(b)b.click();return true;})()');
      check(await waitJs('window.__pst.recentViewMode()==="changes" && !!document.querySelector(".page[data-page=\\"recent\\"] .recent-toolbar")', 8000),
        '重启后切回最近改动视图正常');
      const ui = (cfg && cfg.ui) || {};
      check(ui.theme === 'dark' && ui.zoomScale === 110 && ui.fontFamily === 'system' && ui.fontSize === 'small' &&
        ui.density === 'relaxed' && ui.accent === 'indigo' && ui.motion === 'reduced' && ui.sidebarWidth === 260 &&
        ui.timeFormat === 'absolute' && ui.timeGroup === 'month' && ui.cardCover === 'name' && ui.ballStyle === 'note' && ui.showBall === false && ui.navLayout === 'side',
        '重启后 config.ui 13 项 + navLayout 全部保持', JSON.stringify(ui));
      check(await js('window.__pst.appliedCardCover()') === 'name', '重启后应用卡片封面「项目名」', await js('window.__pst.appliedCardCover()'));
      check(await js('window.__pst.appliedBallStyle()') === 'note', '重启后应用悬浮球样式「便签」', await js('window.__pst.appliedBallStyle()'));
      check(await js('window.__pst.appliedShowBall()') === false, '重启后应用显示悬浮球开关（关闭）', await js('window.__pst.appliedShowBall()'));
      check(await js('window.__pst.appliedTimeGroup()') === 'month', '重启后应用按月分组', await js('window.__pst.appliedTimeGroup()'));
      check(await js('window.__pst.appliedTheme()') === 'dark', '重启后应用深色主题');
      check(await js('window.__pst.appliedAccent()') === 'indigo', '重启后应用靛蓝强调色');
      check(await js('window.__pst.appliedMotion()') === 'reduced', '重启后应用减少动效');
      check(await js('window.__pst.appliedFontFamily()') === 'system', '重启后应用系统字体');
      check(await js('window.__pst.appliedTimeFormat()') === 'absolute', '重启后应用绝对时间');
      check(await js('document.documentElement.getAttribute("data-font")') === 'small', '重启后应用小字号');
      check(await js('document.documentElement.getAttribute("data-density")') === 'relaxed', '重启后应用宽松间距');
      check(await js('window.__pst.sidebarWidthApplied()') === '260px', '重启后侧栏 260px', await js('window.__pst.sidebarWidthApplied()'));
      check(Math.abs(ctx.win.webContents.getZoomFactor() - 1.1) < 0.01, '重启后窗口缩放 110%', ctx.win.webContents.getZoomFactor());
      check((await js('getComputedStyle(document.body).fontSize')) === '12px', '重启后正文 12px', await js('getComputedStyle(document.body).fontSize'));
      check(await js('window.__pst.sideSettingsExists()') === true, '重启后设置入口仍在左下角');
      check(await js('window.__pst.appliedNavLayout()') === 'side', '重启后保留左侧栏导航');
      const prRail = await js('window.__pst.railInfo()');
      check(!!prRail && prRail.displayed && prRail.width === 260 && prRail.navCount === 3, '重启后侧栏 260px（外观侧栏宽度）、3 项导航', JSON.stringify(prRail));

      // 命名双开关重启保持：配置键 + 主进程加载状态 + 设置页控件回显
      check(cfg.namingModeEngineering === 'standard' && cfg.namingModeOutput === 'simple', '重启后 config.json 保持工程标准 / 产出简洁双开关', JSON.stringify({ e: cfg.namingModeEngineering, o: cfg.namingModeOutput }));
      const nmPersist = await js('window.__pst.stateNamingMode()');
      check(nmPersist.engineering === 'standard' && nmPersist.output === 'simple', '重启后主进程加载命名双开关一致', JSON.stringify(nmPersist));
      await apply({ page: 'settings', settingsSection: 'rules' });
      check(await waitJs('!!document.querySelector("#settings-shell [data-naming-mode-card]")', 6000), '重启后打开设置规则模板页');
      const ndP = await js('window.__pst.namingModeDom()');
      const pBtn = (g, val) => ((g && g.buttons) || []).filter(b => b.val === val)[0] || null;
      check(!!ndP && pBtn(ndP.engineering, 'standard').pressed === true && pBtn(ndP.engineering, 'simple').pressed === false &&
        ndP.engineering.current === '当前生效：标准（按 rules.json 模板）' &&
        pBtn(ndP.output, 'simple').pressed === true && pBtn(ndP.output, 'standard').pressed === false &&
        ndP.output.current === '当前生效：简洁（内容名_MMDD[_序号]）',
        '重启后设置页命名双开关回显持久化状态', JSON.stringify({ e: ndP && ndP.engineering, o: ndP && ndP.output }));

      await apply({ page: 'all', wallMode: 'list' });
      check(await js('window.__pst.wallGroupSaved()') === 'month', '重启后仍为月份分组', await js('window.__pst.wallGroupSaved()'));
      check(await waitJs('!!document.querySelector(".gh-fold")', 8000), '月份分组标题存在');
      const collapsedSaved = await js('window.__pst.wallCollapsedSaved()');
      check(Array.isArray(collapsedSaved) && collapsedSaved.length > 0, '重启后仍记得折叠月份', JSON.stringify(collapsedSaved));
      check(await js('window.__pst.wallCollapsedCount()') === collapsedSaved.length, '折叠组数量与配置一致', await js('window.__pst.wallCollapsedCount()'));
      check((await js('Math.round(document.querySelector(".wrow").getBoundingClientRect().height)')) === 62, '重启后列表行高 62px');
      check((await js('getComputedStyle(document.querySelector(".ph-title")).fontSize')) === '23px', '小字号下页面标题 23px（24px 缩一档）');
      await apply({ onboardingStep: 1 });
      const obFont = await js('getComputedStyle(document.querySelector(".ob-h1")).fontSize');
      const obOver = await js('(function(){var e=document.querySelector(".ob-body");return e?e.scrollHeight-e.clientHeight:0;})()');
      check(obFont === '27px' && obOver <= 2, '引导页字号跟随外观且不溢出', obFont + ' / overflow ' + obOver);
      await apply({ onboarding: false });
      await shot('persist-month.png');

      const noted = await js('(async function(){var ps=window.__pst.stateProjects();'
        + 'for(var i=0;i<ps.length;i++){var r=await window.api.getProjectDetail(ps[i].path);if(!r||!r.ok||!r.detail)continue;'
        + 'var o=(r.detail.outputs||[]).filter(function(x){return x.note;})[0];'
        + 'if(o)return {path:ps[i].path,key:o.key,note:o.note};}return null;})()');
      check(!!noted, '重启后主进程仍返回产出备注', noted && noted.note && noted.note.split('\n')[0]);
      if (noted) {
        await apply({ page: 'detail', detailPath: noted.path, detailView: 'out', detailOutCat: 'all', outputSelected: noted.key });
        const taVal = await js('(function(){var t=document.getElementById("output-note-edit");return t?t.value:null;})()');
        check(taVal === noted.note, '重启后产出检查器读回备注', taVal && taVal.split('\n')[0]);
        check(await js('document.getElementById("output-note-save").disabled') === true, '重启后备注保存按钮为禁用');
        await shot('persist-output-note.png');
      }
    }

    /* ================================================================
       空目录首次启动
       ================================================================ */
    if (mode === 'onboarding-empty') {
      if (!tempRoot) throw new Error('PST_E2E_ROOT 未设置');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 20000), '空目录首次启动显示引导');
      check((await js('window.__pst.stateStats()')).totalProjects === 0, '空目录项目数为 0');
      check(path.resolve(await js('window.__pst.stateRoot()')).toLowerCase() === path.resolve(tempRoot).toLowerCase(),
        '根目录为临时目录', await js('window.__pst.stateRoot()'));
      await click('[data-act="ob-skip"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\')', 8000), '空目录可跳过引导');
      check(ctx.readConfig().onboardingCompleted === true, '跳过引导写入 onboardingCompleted');
      check(await waitJs('!!document.querySelector(".empty-title")', 8000), '主界面显示空状态', await textOf('.empty-title'));
      await shot('empty-skip.png');
      let rootEntries = [];
      try { rootEntries = fs.readdirSync(tempRoot); } catch (e) {}
      check(rootEntries.length === 0, '空项目根目录未被写入', rootEntries.join(',') || '0 项');
      check((await js('window.__pst.stateProjects()')).length === 0, '没有项目卡片数据');
      check(await click('.topnav .navi[data-page="all"]'), '空目录可进入全部项目');
      check(await waitJs('!!document.querySelector(\'.page[data-page="all"] [data-act="new-project"]\')', 8000), '空状态提供「新建项目」入口');

      // 新用户默认值：标准字号 + 标准间距
      check((await js('getComputedStyle(document.body).fontSize')) === '13px', '新用户默认标准字号 13px', await js('getComputedStyle(document.body).fontSize'));
      check(await js('document.documentElement.getAttribute("data-font")') === 'standard', '新用户默认 data-font=standard');
      check(await js('document.documentElement.getAttribute("data-density")') === 'standard', '新用户默认 data-density=standard');
      check((await js('getComputedStyle(document.documentElement).getPropertyValue("--row-h").trim()')) === '58px', '新用户默认行高 58px');
    }

    /* ================================================================
       老用户升级
       ================================================================ */
    if (mode === 'olduser') {
      if (!tempRoot) throw new Error('PST_E2E_ROOT 未设置');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 20000), '老用户升级首次启动显示引导');
      check((await js('window.__pst.onboardingCompleted()')) === false, '升级前 onboardingCompleted 未完成');
      await click('[data-act="ob-next"]');
      check(await waitJs('!!document.querySelector(".ob-root-path")', 6000), '第 2 步预填项目根目录');
      const prefill = await textOf('.ob-root-path');
      check(prefill.toLowerCase().indexOf(String(tempRoot).toLowerCase()) >= 0, '预填的是老用户原根目录', prefill);
      await shot('olduser-onboarding.png');
      await click('[data-act="ob-skip"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\') && !!document.querySelector(\'.page[data-page="recent"]\')', 10000), '跳过引导后进入最近改动');
      check(ctx.readConfig().onboardingCompleted === true, '跳过引导写入 onboardingCompleted');
      check((await js('window.__pst.stateRoot()')).toLowerCase() === path.resolve(tempRoot).toLowerCase(), '保留原项目根目录');

      // 旧配置迁移：fontScale / density 保留到 ui
      const legacyUi = await js('window.__pst.uiSettings()');
      check(legacyUi.fontSize === 'large' && legacyUi.density === 'compact', '旧配置 fontScale/density 迁移到 ui', JSON.stringify(legacyUi));
      check(await js('document.documentElement.getAttribute("data-font")') === 'large', '迁移后应用大字号');
      check(await js('document.documentElement.getAttribute("data-density")') === 'compact', '迁移后应用紧凑间距');
      check((await js('getComputedStyle(document.body).fontSize')) === '14px', '大字号正文 14px', await js('getComputedStyle(document.body).fontSize'));
      check((await js('getComputedStyle(document.documentElement).getPropertyValue("--row-h").trim()')) === '54px', '紧凑档行高 54px');
      check(await js('window.__pst.appliedTheme()') === 'light', '未设置主题时默认浅色');
      check(await js('window.__pst.sidebarWidthApplied()') === '240px', '未设置侧栏时默认 240px', await js('window.__pst.sidebarWidthApplied()'));
      check(await js('window.__pst.appliedTimeFormat()') === 'relative', '未设置时间时默认相对');
      check(await js('window.__pst.appliedNavLayout()') === 'top', '旧配置未设置 navLayout 时默认 top');
      check((await js('window.__pst.uiSettings()')).navLayout === 'top', '旧配置迁移补 ui.navLayout=top');
      check(legacyUi.ballStyle === 'helper' && (await js('window.__pst.appliedBallStyle()')) === 'helper',
        '旧配置缺少 ballStyle 时默认 helper（小助手）', JSON.stringify({ legacy: legacyUi.ballStyle, applied: await js('window.__pst.appliedBallStyle()') }));
      check(legacyUi.showBall === true && (await js('window.__pst.appliedShowBall()')) === true,
        '旧配置缺少 showBall 时默认显示悬浮球（true）', JSON.stringify({ legacy: legacyUi.showBall, applied: await js('window.__pst.appliedShowBall()') }));

      // v3.0：非法 ballStyle 回落 helper；外观页 6 选项、点击写入、恢复默认重置为小助手
      const badBall = await js('window.api.setUiSettings({ballStyle:"bogus"})');
      check(!!badBall && badBall.ok === true && badBall.ui && badBall.ui.ballStyle === 'helper',
        '非法 ballStyle 回落 helper', JSON.stringify(badBall && badBall.ui));
      let cfgBadBall = null;
      for (let i = 0; i < 40; i++) { cfgBadBall = ctx.readConfig(); if (cfgBadBall && cfgBadBall.ui && cfgBadBall.ui.ballStyle === 'helper') break; await sleep(100); }
      check(!!cfgBadBall && cfgBadBall.ui && cfgBadBall.ui.ballStyle === 'helper', '非法 ballStyle 写入配置时回落 helper', cfgBadBall && JSON.stringify(cfgBadBall.ui));
      await apply({ page: 'settings', settingsSection: 'appearance' });
      check(await waitJs('window.__pst.settingsTitle()==="外观"', 5000), '老用户可打开设置 → 外观');
      const oldBallOpts = await js('(function(){return Array.prototype.map.call(document.querySelectorAll(\'#settings-shell .bs-opt\'),function(b){return {val:b.dataset.val,name:(b.querySelector(".bs-name")||{}).textContent||"",pressed:b.getAttribute("aria-pressed"),hasPreview:!!b.querySelector(".bs-ball .bs-core")};});})()');
      check(oldBallOpts.length === 6 && oldBallOpts.map(o => o.val).join(',') === 'helper,nib,porcelain,mark,ring,note' &&
        oldBallOpts.map(o => o.name).join('/') === '小助手/墨章笔尖/白瓷笔尖/应用印记/状态环/便签' &&
        oldBallOpts.every(o => o.hasPreview) && oldBallOpts[0].pressed === 'true' && oldBallOpts.slice(1).every(o => o.pressed === 'false'),
        '外观页显示悬浮球样式 6 个选项（预览球 + 名称），默认小助手', JSON.stringify(oldBallOpts));
      check(await click('#settings-shell .bs-opt[data-val="note"]'), '老用户可点击悬浮球样式「便签」');
      check(await waitJs('window.__pst.appliedBallStyle()==="note"', 5000), '悬浮球样式即时生效 note', await js('window.__pst.appliedBallStyle()'));
      let cfgBallNote = null;
      for (let i = 0; i < 60; i++) { cfgBallNote = ctx.readConfig(); if (cfgBallNote && cfgBallNote.ui && cfgBallNote.ui.ballStyle === 'note') break; await sleep(100); }
      check(!!cfgBallNote && cfgBallNote.ui && cfgBallNote.ui.ballStyle === 'note', '点击悬浮球样式写入 config.ui.ballStyle=note', cfgBallNote && JSON.stringify(cfgBallNote.ui));
      check(await js('(function(){var b=document.querySelector(\'#settings-shell .bs-opt[data-val="note"]\');return !!b&&b.getAttribute("aria-pressed")==="true"&&document.querySelectorAll(\'#settings-shell .bs-opt[aria-pressed="true"]\').length===1;})()'),
        '点击后便签选项高亮且唯一');
      // RC36/RC38：老用户可关闭悬浮球样式卡片内的显示悬浮球开关 → 写入配置 → 恢复默认回到开启
      check(await click('#settings-shell [data-ui-row="showBall"] [data-ui="showBall"]'), '老用户可点击「显示悬浮球」开关');
      check(await waitJs('window.__pst.appliedShowBall()===false', 5000), '显示悬浮球开关即时生效 false', await js('window.__pst.appliedShowBall()'));
      let cfgShowBallOff = null;
      for (let i = 0; i < 60; i++) { cfgShowBallOff = ctx.readConfig(); if (cfgShowBallOff && cfgShowBallOff.ui && cfgShowBallOff.ui.showBall === false) break; await sleep(100); }
      check(!!cfgShowBallOff && cfgShowBallOff.ui && cfgShowBallOff.ui.showBall === false, '关闭显示悬浮球写入 config.ui.showBall=false', cfgShowBallOff && JSON.stringify(cfgShowBallOff.ui));
      check(await click('#settings-shell [data-act="ui-reset-open"]'), '可打开恢复默认确认');
      check(await waitJs('!!document.querySelector("#settings-shell [data-ui-reset-confirm]")', 3000), '显示恢复默认确认条');
      const resetWarnText = await textOf('#settings-shell [data-ui-reset-confirm]');
      check(resetWarnText.indexOf('13 项') >= 0 && resetWarnText.indexOf('悬浮球样式') >= 0 && resetWarnText.indexOf('显示悬浮球') >= 0,
        '恢复默认提示重置 13 项并点名悬浮球样式、显示悬浮球', resetWarnText);
      check(await click('#settings-shell [data-act="ui-reset-confirm"]'), '确认恢复默认');
      check(await waitJs('window.__pst.appliedBallStyle()==="helper"', 5000), '恢复默认后悬浮球样式回到 helper', await js('window.__pst.appliedBallStyle()'));
      check(await waitJs('window.__pst.appliedShowBall()===true', 5000), '恢复默认后显示悬浮球回到开启', await js('window.__pst.appliedShowBall()'));
      let cfgBallReset = null;
      for (let i = 0; i < 60; i++) { cfgBallReset = ctx.readConfig(); if (cfgBallReset && cfgBallReset.ui && cfgBallReset.ui.ballStyle === 'helper' && cfgBallReset.ui.showBall === true) break; await sleep(100); }
      check(!!cfgBallReset && cfgBallReset.ui && cfgBallReset.ui.ballStyle === 'helper', '恢复默认写入 config.ui.ballStyle=helper', cfgBallReset && JSON.stringify(cfgBallReset.ui));
      check(!!cfgBallReset && cfgBallReset.ui && cfgBallReset.ui.showBall === true, '恢复默认写入 config.ui.showBall=true', cfgBallReset && JSON.stringify(cfgBallReset.ui));
      check(await js('(function(){var b=document.querySelector(\'#settings-shell .bs-opt[data-val="helper"]\');return !!b&&b.getAttribute("aria-pressed")==="true";})()'),
        '恢复默认后小助手选项高亮');
      check(await js('(function(){var b=document.querySelector(\'#settings-shell [data-ui="showBall"]\');return !!b&&b.getAttribute("aria-checked")==="true"&&b.textContent.indexOf("已开启")>=0;})()'),
        '恢复默认后显示悬浮球开关回到已开启');
      check((await js('window.__pst.uiSettingsSaved()')).ballStyle === 'helper', '恢复默认后 S.state.ui.ballStyle=helper');
      check((await js('window.__pst.uiSettingsSaved()')).showBall === true, '恢复默认后 S.state.ui.showBall=true');
    }

    /* ================================================================
       RC23：老配置回正 + 页面切换后重启保持
       ================================================================ */
    if (mode === 'migrate') {
      check(await waitJs('!!document.querySelector(".page[data-page=\\"recent\\"]")', 15000), '老配置启动进入最近改动');
      check((await js('window.__pst.activeTimeGroup()')) === 'day', '老配置 timeGroup=month 回正为 day', await js('window.__pst.activeTimeGroup()'));
      check((await js('window.__pst.uiSettings()')).timeGroup === 'day', '界面设置读到回正后的 day');
      check((await js('window.__pst.uiSettings()')).navLayout === 'top', '迁移配置 navLayout 默认 top');
      check(await js('window.__pst.appliedNavLayout()') === 'top', '迁移后应用顶部导航');
      check((await js('window.__pst.pageGroupControlValue()')) === '相对', '页内分组控件显示「相对」', await js('window.__pst.pageGroupControlValue()'));
      const migCfgBefore = ctx.readConfig();
      check(!!migCfgBefore && migCfgBefore.ui && migCfgBefore.ui.timeGroup === 'month' && migCfgBefore.ui.timeGroupExplicit !== true,
        '未显式选择过的老配置不会被直接信任', migCfgBefore && JSON.stringify({ timeGroup: migCfgBefore.ui.timeGroup, explicit: migCfgBefore.ui.timeGroupExplicit }));
      const migTitles = await js('window.__pst.recentGroupTitles()');
      check(migTitles.length > 0 && migTitles.some(t => /今天|昨天|本周|更早/.test(t)), '最近改动按相对时间分组', JSON.stringify(migTitles));
      await shot('rc23-migrate-relative.png');

      check(await click('.page[data-page="recent"] [data-ui="timeGroup"][data-val="month"]'), '页面内可切「按月」');
      check(await waitJs('window.__pst.appliedTimeGroup()==="month"', 5000), '切按月即时生效');
      let migCfg = null;
      for (let i = 0; i < 60; i++) {
        migCfg = ctx.readConfig();
        if (migCfg && migCfg.ui && migCfg.ui.timeGroup === 'month' && migCfg.ui.timeGroupExplicit === true) break;
        await sleep(100);
      }
      check(!!migCfg && migCfg.ui && migCfg.ui.timeGroup === 'month' && migCfg.ui.timeGroupExplicit === true,
        '切按月写入 ui.timeGroup=month 与 timeGroupExplicit=true', migCfg && JSON.stringify({ timeGroup: migCfg.ui.timeGroup, explicit: migCfg.ui.timeGroupExplicit }));
      await shot('rc23-migrate-month.png');
    }

    if (mode === 'migrate-persist') {
      check(await waitJs('!!document.querySelector(".page[data-page=\\"recent\\"]")', 15000), '重启后进入最近改动');
      check((await js('window.__pst.activeTimeGroup()')) === 'month', '重启后保持按月分组', await js('window.__pst.activeTimeGroup()'));
      check((await js('window.__pst.pageGroupControlValue()')) === '按月', '重启后页内控件显示「按月」');
      const keepCfg = ctx.readConfig();
      check(!!keepCfg && keepCfg.ui && keepCfg.ui.timeGroup === 'month' && keepCfg.ui.timeGroupExplicit === true,
        '重启后 config.ui 仍为 month + explicit', keepCfg && JSON.stringify({ timeGroup: keepCfg.ui.timeGroup, explicit: keepCfg.ui.timeGroupExplicit }));
      const keepTitles = await js('window.__pst.recentGroupTitles()');
      check(keepTitles.length > 0 && keepTitles.every(t => /年.*月/.test(t) || /更早/.test(t)), '重启后仍按月分组', JSON.stringify(keepTitles));
      await shot('rc23-migrate-persist.png');
    }

    /* 迁移只回正「RC18 自动写入的 month」；week 与用户显式选择必须保留。 */
    if (mode === 'migrate-week') {
      check(await waitJs('!!document.querySelector(".page[data-page=\\"recent\\"]")', 15000), 'week 老配置启动进入最近改动');
      check((await js('window.__pst.activeTimeGroup()')) === 'week', 'week 未被回正，保留按周', await js('window.__pst.activeTimeGroup()'));
      check((await js('window.__pst.pageGroupControlValue()')) === '按周', '页内分组控件显示「按周」', await js('window.__pst.pageGroupControlValue()'));
      check((await js('window.__pst.uiSettings()')).timeGroup === 'week', '界面设置读到 week');
      check(await js('window.__pst.timeGroupExplicitSaved()'), 'week 自动视为用户显式选择（不再重置）');
      const wkCfg = ctx.readConfig();
      check(!!wkCfg && wkCfg.ui && wkCfg.ui.timeGroup === 'week' && wkCfg.ui.timeGroupExplicit !== true,
        '启动只读不写盘，原配置保持 week', wkCfg && JSON.stringify({ timeGroup: wkCfg.ui.timeGroup, explicit: wkCfg.ui.timeGroupExplicit }));
      const wkTitles = await js('window.__pst.recentGroupTitles()');
      check(wkTitles.length > 0 && wkTitles.every(t => /周/.test(t)), '最近改动按周分组', JSON.stringify(wkTitles));
      await shot('rc23-migrate-week.png');
    }

    if (mode === 'migrate-user-month') {
      check(await waitJs('!!document.querySelector(".page[data-page=\\"recent\\"]")', 15000), '显式 month 老配置启动进入最近改动');
      check((await js('window.__pst.activeTimeGroup()')) === 'month', '用户显式选择的 month 保留', await js('window.__pst.activeTimeGroup()'));
      check((await js('window.__pst.pageGroupControlValue()')) === '按月', '页内分组控件显示「按月」', await js('window.__pst.pageGroupControlValue()'));
      check((await js('window.__pst.uiSettings()')).timeGroup === 'month', '界面设置读到 month');
      check(await js('window.__pst.timeGroupExplicitSaved()'), '显式选择标记仍为 true');
      const umCfg = ctx.readConfig();
      check(!!umCfg && umCfg.ui && umCfg.ui.timeGroup === 'month' && umCfg.ui.timeGroupExplicit === true,
        '显式 month 配置原样保留', umCfg && JSON.stringify({ timeGroup: umCfg.ui.timeGroup, explicit: umCfg.ui.timeGroupExplicit }));
      await shot('rc23-migrate-user-month.png');
    }

    /* ================================================================
       输出关联 / 台账 2A（PST_E2E_ROOT 临时根；仅读写 fixture）
       ================================================================ */
    if (mode === 'ledger') {
      const ledgerRoot = path.resolve(String(tempRoot || ''));
      const meta = readJson(path.join(ledgerRoot, '__fixture_meta.json'));
      check(!!meta && !!ledgerRoot, '台账 fixture 元数据可读', meta ? ledgerRoot : 'missing');
      if (!meta) throw new Error('缺少台账 fixture 元数据');
      const p101 = path.join(ledgerRoot, meta.p101);
      const p102 = path.join(ledgerRoot, meta.p102);
      const pNon = path.join(ledgerRoot, meta.pNon);
      const ids = meta.ids;
      const rels = meta.rels;
      check(insidePath(ledgerRoot, p101) && insidePath(ledgerRoot, p102) && insidePath(ledgerRoot, pNon), '台账 fixture 均位于临时根内', ledgerRoot);
      const ledgerFileOf = proj => path.join(proj, '.project_ledger.ndjson');
      const ledgerTextOf = proj => { try { return fs.readFileSync(ledgerFileOf(proj), 'utf8'); } catch (e) { return ''; } };
      const ledgerLinesOf = proj => ledgerTextOf(proj).split('\n').map(s => s.trim()).filter(Boolean);
      const addedEvents = (proj, before) => ledgerLinesOf(proj).slice(before).map(s => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean);
      const detailOf = async proj => {
        const r = await apiCall('window.api.getProjectDetail(' + JSON.stringify(proj) + ')');
        return (r && r.ok) ? r.detail : null;
      };
      const byKey = (outs, key) => (outs || []).filter(o => o.key === key)[0] || null;
      const fullIn = (proj, rel) => path.join(proj, ...String(rel).split('/'));
      const clickRow = key => js('(function(){var rows=document.querySelectorAll(".orow");for(var i=0;i<rows.length;i++){if(rows[i].dataset.key===' + JSON.stringify(key) + '){rows[i].dispatchEvent(new MouseEvent("click",{bubbles:true}));return true;}}return false;})()');
      const outNoteSet = async note => {
        await js('(function(){var t=document.getElementById("output-note-edit");if(!t)return false;t.focus();t.value=' + JSON.stringify(note) + ';t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true,bubbles:true}));return true;})()');
      };

      const nonRawBefore = ledgerTextOf(pNon);
      const p101Before = ledgerLinesOf(p101).length;

      /* A. 主进程详情：坏行容错 / 来源 / 备注回退 / 序列归并 / 缺失不列 */
      const d101a = await detailOf(p101);
      check(!!d101a, '读取 P101 项目详情');
      const l101 = d101a && d101a.ledger;
      check(!!l101 && l101.standard === true && l101.exists === true && l101.truncated === false,
        'P101 标准项目读取到台账', JSON.stringify(l101 && { standard: l101.standard, exists: l101.exists, events: l101.events, items: l101.items }));
      const iss = (l101 && l101.issues) || {};
      check(iss.badJson === 1 && iss.invalid === 2 && iss.duplicates === 1 && iss.semanticDuplicates === 1 && iss.orphanUpdates === 1 && iss.emptyLines === 2 && iss.skipped === 5,
        '台账坏行/无效/重复 id/语义重复/orphan update 被容错跳过并计数', JSON.stringify(iss));
      check(ledgerLinesOf(p101).length === p101Before, '初始详情读取（pending 未落盘）不追加台账', ledgerLinesOf(p101).length + ' vs ' + p101Before);
      const outs101 = (d101a && d101a.outputs) || [];
      check(outs101.length === 7, 'P101 产出 7 行（扫描 4 + 台账序列 2 + 手动补记 1；同路径/同序列重复确认各只留 1 行）', outs101.map(o => o.name + ':' + o.kind + ':' + o.category).join(' | '));
      const oFinal = byKey(outs101, fullIn(p101, rels.finalRel));
      const oReview = byKey(outs101, fullIn(p101, rels.reviewRel));
      const oDraft = byKey(outs101, fullIn(p101, rels.draftRel));
      const oCg = byKey(outs101, 'ledger:' + ids.sCg1Id);
      const oManual = byKey(outs101, 'ledger:' + ids.mManId);
      const oDupFile = byKey(outs101, fullIn(p101, rels.dupFinalRel));
      const oDupSeq = byKey(outs101, 'ledger:' + ids.dSeqNewId);
      check(!!oFinal && !!oFinal.source && oFinal.source.displayName === '品牌TVC' && oFinal.source.version === 'V04' && oFinal.source.linkedBy === 'auto' && oFinal.source.exists === true,
        '已关联终稿显示来源名+版本（自动）', oFinal && JSON.stringify(oFinal.source));
      check(!!oFinal && oFinal.ledgerId === ids.oFinalId && oFinal.ledgerState === 'confirmed' && oFinal.status === 'final' && oFinal.note === '台账备注：终稿' && oFinal.category === 'FINAL',
        '终稿多条 update 折叠最后一条（备注：终稿，状态 final）', oFinal && JSON.stringify({ st: oFinal.status, note: oFinal.note }));
      check(!!oReview && !!oReview.source && oReview.source.displayName === '品牌TVC' && oReview.note === '旧配置备注',
        '审片版来源已关联；无台账备注时回退旧配置 outputNotes', oReview && oReview.note);
      check(!!oDraft && oDraft.source === null && oDraft.ledgerId === '' && oDraft.status === '' && oDraft.kind === 'file',
        '纯扫描产出未关联：source 为空', oDraft && JSON.stringify({ src: oDraft.source, lid: oDraft.ledgerId }));
      check(!!oCg && oCg.kind === 'sequence' && oCg.frameCount === 3 && oCg.size === 600 && oCg.category === 'CG' && oCg.name === 'CG镜头_已确认_<帧号>' &&
        !!oCg.source && oCg.source.displayName === '车漆灯光' && oCg.source.version === 'V02' && oCg.host === 'c4d' && oCg.action === 'cg_render' && oCg.status === 'in_progress',
        '已确认 CG 序列归并整行：3 帧 / 600 B / 来源 车漆灯光 · V02 / CG 渲染 / 进行中', oCg && JSON.stringify({ n: oCg.name, fc: oCg.frameCount, sz: oCg.size, st: oCg.status }));
      check(!!oManual && oManual.name === '手动画外小样.mp4' && !!oManual.source && oManual.source.displayName === '品牌TVC' && oManual.linkedBy === 'manual',
        '台账独有手动补记产出列出并显示来源', oManual && JSON.stringify({ name: oManual.name, linkedBy: oManual.linkedBy }));
      check(!!oDupFile && oDupFile.ledgerId === ids.dFileNewId && !!oDupFile.source && oDupFile.source.displayName === '品牌TVC' && oDupFile.source.version === 'V05' &&
        oDupFile.status === 'final' && oDupFile.note === '重复确认新记录' && oDupFile.category === 'FINAL' &&
        outs101.filter(o => o.fullPath === fullIn(p101, rels.dupFinalRel)).length === 1 &&
        !outs101.some(o => o.ledgerId === ids.dFileOldId || o.key === 'ledger:' + ids.dFileOldId),
        '同路径重复确认文件只合并 1 行且取最新来源/状态/备注，旧记录不列出',
        oDupFile && JSON.stringify({ lid: oDupFile.ledgerId, src: oDupFile.source && { d: oDupFile.source.displayName, v: oDupFile.source.version }, st: oDupFile.status, n: oDupFile.note, same: outs101.filter(o => o.fullPath === fullIn(p101, rels.dupFinalRel)).length }));
      check(!!oDupSeq && oDupSeq.kind === 'sequence' && oDupSeq.name === rels.dupSeqPrefix + '<帧号>' && oDupSeq.frameCount === 3 && oDupSeq.size === 660 && oDupSeq.category === 'CG' &&
        oDupSeq.ledgerId === ids.dSeqNewId && !!oDupSeq.source && oDupSeq.source.displayName === '车漆灯光' && oDupSeq.source.version === 'V03' &&
        oDupSeq.status === 'in_progress' && oDupSeq.note === '新序列重复记录' &&
        outs101.filter(o => o.name === rels.dupSeqPrefix + '<帧号>').length === 1 &&
        !outs101.some(o => o.ledgerId === ids.dSeqOldId || o.key === 'ledger:' + ids.dSeqOldId),
        '同 dir+prefix 序列重复确认只合并 1 行且取最新来源/状态/备注，旧记录不列出',
        oDupSeq && JSON.stringify({ lid: oDupSeq.ledgerId, n: oDupSeq.name, fc: oDupSeq.frameCount, sz: oDupSeq.size, src: oDupSeq.source && { d: oDupSeq.source.displayName, v: oDupSeq.source.version }, st: oDupSeq.status, same: outs101.filter(o => o.name === rels.dupSeqPrefix + '<帧号>').length }));
      check(!outs101.some(o => o.name === '已删除产出.mp4' || o.name === '待确认_小样.mp4' || o.name === '旧文件_未确认.mp4' || o.name === 'CG镜头_待确认_<帧号>'),
        '缺失文件、未确认 pending、过期 pending 均不列出', outs101.map(o => o.name).join(' | '));
      check(!!d101a && !!d101a.stats && !!d101a.stats.outCats && d101a.stats.outCats.CG === 2 && d101a.stats.outCats.FINAL === 2 && d101a.stats.outCats.REVIEW === 1 && d101a.stats.outCats.DRAFT === 2,
        '产出统计含 CG:2 / FINAL:2，既有 REVIEW/DRAFT 不变', JSON.stringify(d101a && d101a.stats && d101a.stats.outCats));

      const d102 = await detailOf(p102);
      const o102 = d102 && (d102.outputs || [])[0];
      check(!!o102 && o102.name === '品牌片头_1220.mp4' && !!o102.source && o102.source.displayName === '品牌片头' && o102.source.version === '简洁' && o102.ledgerId === ids.sOutId && o102.status === 'delivered',
        '简洁命名项目：来源 品牌片头 · 简洁、状态 已交付', o102 && JSON.stringify({ n: o102.name, src: o102.source && { d: o102.source.displayName, v: o102.source.version }, st: o102.status }));

      /* 非标准项目：不读不写台账、不显示来源；备注仍走旧配置 */
      const dNon = await detailOf(pNon);
      const oNon = dNon && (dNon.outputs || [])[0];
      const nonFull = fullIn(pNon, rels.nonOutRel);
      check(!!dNon && !!dNon.ledger && dNon.ledger.standard === false && dNon.ledger.exists === false && dNon.ledger.events === 0 && dNon.ledger.items === 0,
        '非标准项目不读台账（即使目录内有台账文件）', JSON.stringify(dNon && dNon.ledger));
      check(!!oNon && oNon.source === null && oNon.ledgerId === '' && oNon.status === '' && oNon.note === '',
        '非标准项目产出不显示来源/状态/台账备注', oNon && JSON.stringify({ src: oNon.source, lid: oNon.ledgerId, st: oNon.status, note: oNon.note }));
      const rNonLink = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: pNon, outputKey: nonFull, sourceRelPath: rels.nonAeRel }) + ')');
      const rNonStatus = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: pNon, outputKey: nonFull, status: 'final' }) + ')');
      check(!!rNonLink && rNonLink.ok === false && /不是标准项目/.test(rNonLink.error || ''), '非标准项目关联被拒绝', rNonLink && rNonLink.error);
      check(!!rNonStatus && rNonStatus.ok === false && /不是标准项目/.test(rNonStatus.error || ''), '非标准项目状态写入被拒绝', rNonStatus && rNonStatus.error);
      const rNonNote = await apiCall('window.api.saveOutputNote(' + JSON.stringify({ projectPath: pNon, filePath: nonFull, note: '非标准配置备注' }) + ')');
      check(!!rNonNote && rNonNote.ok === true && rNonNote.ledgerUpdated === false, '非标准项目备注仅写旧配置', JSON.stringify(rNonNote).slice(0, 120));
      check(ledgerTextOf(pNon) === nonRawBefore, '非标准项目台账文件完全未改动（不读不写）');
      const cfgNon = ctx.readConfig();
      check(!!cfgNon && !!cfgNon.outputNotes && Object.keys(cfgNon.outputNotes).some(k => cfgNon.outputNotes[k] === '非标准配置备注'), '非标准项目备注写入 config.outputNotes');
      const dNon2 = await detailOf(pNon);
      const oNon2 = dNon2 && (dNon2.outputs || [])[0];
      check(!!oNon2 && oNon2.note === '非标准配置备注' && oNon2.source === null, '非标准项目备注从旧配置读回', oNon2 && oNon2.note);

      /* B. 界面：产出页第二行 / CG chip / 行高与溢出 */
      await apply({ page: 'detail', detailPath: p101, detailView: 'out', detailOutCat: 'all' });
      check(await waitJs('!!document.querySelector(".page-detail .orow")', 8000), 'P101 详情产出页渲染');
      const chips101 = await js('window.__pst.outCatChips()');
      const chipKeys = chips101.map(c => c.key);
      const chipCg = chips101.filter(c => c.key === 'CG')[0] || {};
      check(chipKeys.join(',') === 'all,DRAFT,REVIEW,FINAL,POSTER,CG' && /CG渲染/.test(String(chipCg.text || '')) && /2$/.test(String(chipCg.text || '').replace(/\s+/g, '')),
        '产出分类 chips 保持 4 类并在有 CG 时追加「CG渲染 2」', JSON.stringify(chips101));
      const rows101 = await js('window.__pst.outputRowSourceLines()');
      check(rows101.length === 7, '产出页渲染 7 行', rows101.length);
      const rowOf = (lines, key) => lines.filter(r => r.key === key)[0] || null;
      const rowFinal = rowOf(rows101, fullIn(p101, rels.finalRel));
      const rowReview = rowOf(rows101, fullIn(p101, rels.reviewRel));
      const rowDraft = rowOf(rows101, fullIn(p101, rels.draftRel));
      const rowCg = rowOf(rows101, 'ledger:' + ids.sCg1Id);
      const rowManual = rowOf(rows101, 'ledger:' + ids.mManId);
      const rowDupFile = rowOf(rows101, fullIn(p101, rels.dupFinalRel));
      const rowDupSeq = rowOf(rows101, 'ledger:' + ids.dSeqNewId);
      check(!!rowFinal && rowFinal.name === '星河汽车_VF_1080p.mp4' && rowFinal.text === '来源：品牌TVC · V04' && !rowFinal.manual && rowFinal.cls.indexOf('is-unlinked') < 0 && rowFinal.title === rels.aeRel,
        '终稿行第二行显示「来源：品牌TVC · V04」，title 为来源相对路径', rowFinal && JSON.stringify({ t: rowFinal.text, title: rowFinal.title }));
      check(!!rowReview && rowReview.text === '来源：品牌TVC · V04', '审片版行显示来源', rowReview && rowReview.text);
      check(!!rowDraft && rowDraft.text === '未关联 · 选择来源工程' && rowDraft.cls.indexOf('is-unlinked') >= 0 && !rowDraft.manual,
        '未关联行显示「未关联 · 选择来源工程」', rowDraft && rowDraft.text);
      check(!!rowCg && rowCg.name === 'CG镜头_已确认_<帧号>' && rowCg.seqMeta === '3 帧' && rowCg.text === '来源：车漆灯光 · V02' && rowCg.use === 'CG 渲染' && rowCg.cat === 'CG',
        'CG 序列行显示 3 帧、来源 车漆灯光 · V02、用途 CG 渲染', rowCg && JSON.stringify({ n: rowCg.name, m: rowCg.seqMeta, u: rowCg.use, t: rowCg.text }));
      check(!!rowManual && rowManual.text === '来源：品牌TVC · V04' && rowManual.manual === true,
        '手动补记行来源带「手动」徽标', rowManual && JSON.stringify({ t: rowManual.text, m: rowManual.manual }));
      check(!!rowDupFile && rowDupFile.name === '星河汽车_重复确认_1080p.mp4' && rowDupFile.text === '来源：品牌TVC · V05' && !rowDupFile.manual &&
        rows101.filter(r => r.key === fullIn(p101, rels.dupFinalRel)).length === 1 && !rows101.some(r => r.key === 'ledger:' + ids.dFileOldId),
        '同路径重复确认界面只显示 1 行且来源取最新（V05）', rowDupFile && JSON.stringify({ n: rowDupFile.name, t: rowDupFile.text, same: rows101.filter(r => r.key === fullIn(p101, rels.dupFinalRel)).length }));
      check(!!rowDupSeq && rowDupSeq.name === rels.dupSeqPrefix + '<帧号>' && rowDupSeq.seqMeta === '3 帧' && rowDupSeq.text === '来源：车漆灯光 · V03' &&
        rows101.filter(r => r.name === rels.dupSeqPrefix + '<帧号>').length === 1 && !rows101.some(r => r.key === 'ledger:' + ids.dSeqOldId),
        '同序列目录重复确认界面只显示 1 行且来源取最新（V03）', rowDupSeq && JSON.stringify({ n: rowDupSeq.name, m: rowDupSeq.seqMeta, t: rowDupSeq.text, same: rows101.filter(r => r.name === rels.dupSeqPrefix + '<帧号>').length }));
      check(rows101.every(r => r.height >= 48 && r.height <= 64), '新增第二行后行高保持既有密度（无撑高）', rows101.map(r => r.height).join(','));
      const cellFit = await js('(function(){var out=[];var cs=document.querySelectorAll(".page-detail .orow-file");for(var i=0;i<cs.length;i++){out.push({sh:cs[i].scrollHeight,ch:cs[i].clientHeight});}return out;})()');
      check(cellFit.length === 7 && cellFit.every(c => c.sh <= c.ch + 1), '产出文件格两行内容未纵向溢出', JSON.stringify(cellFit));
      await shot('ledger-rows.png');
      check(await click('.page-detail [data-ocat="CG"]'), '点击 CG渲染 分类筛选');
      await sleep(300);
      const rowsCgOnly = await js('window.__pst.outputRowSourceLines()');
      const cgKeys = rowsCgOnly.map(r => r.key).sort().join(',');
      check(rowsCgOnly.length === 2 && cgKeys === ['ledger:' + ids.sCg1Id, 'ledger:' + ids.dSeqNewId].sort().join(','), 'CG 分类显示 2 行已确认序列（含重复确认合并行）', rowsCgOnly.map(r => r.name).join(' | '));
      check(await click('.page-detail [data-ocat="all"]'), '切回全部分类');
      await sleep(300);

      /* C. 检查器：来源工程区块 / 状态 / 未关联入口 */
      check(await clickRow('ledger:' + ids.sCg1Id), '选中 CG 序列行');
      await waitJs('!!window.__pst.outputInspectorInfo()', 5000);
      const insCg = await js('window.__pst.outputInspectorInfo()');
      check(!!insCg && insCg.hasSourceSection === true && insCg.sourceName === '车漆灯光' && insCg.sourcePath === rels.c4dRel &&
        insCg.sourceMode === '自动关联' && /Cinema 4D/.test(insCg.sourceHost) && /CG 渲染/.test(insCg.sourceHost) &&
        insCg.hasOpenSource === true && insCg.openSourceDisabled === false && insCg.openSourcePath === fullIn(p101, rels.c4dRel) && insCg.title === 'CG镜头_已确认_<帧号>',
        '序列检查器来源区块：名称/路径/自动关联/Cinema 4D · CG 渲染/可打开工程', insCg && JSON.stringify({ n: insCg.sourceName, p: insCg.sourcePath, m: insCg.sourceMode, h: insCg.sourceHost, d: insCg.openSourceDisabled }));
      check(!!insCg && insCg.statusValue === 'in_progress' && insCg.statusOptions.join('|') === ':未标记|in_progress:进行中|final:定稿|delivered:已交付' && insCg.noteLedgerId === ids.sCg1Id,
        '检查器状态下拉 4 项且当前为进行中；备注框带 ledgerId', insCg && JSON.stringify({ v: insCg.statusValue, o: insCg.statusOptions }));

      /* RC39 复核 P2-3：项目详情「产出」列表 / 检查器的序列行「在文件夹中显示」选中首帧而非序列目录；首帧缺失回退打开序列目录 */
      const sCgDirFull = fullIn(p101, rels.cgDir);
      const sCgFirstFull = path.join(sCgDirFull, rels.cgPrefix + '0001.png');
      const p23ClickSel = sel => js('(function(){var b=document.querySelector(' + JSON.stringify(sel) + ');if(!b||b.disabled)return false;b.click();return true;})()');
      const p23WaitHook = async () => {
        let h = null;
        for (let i = 0; i < 40; i++) { h = global.__pstProjectOutputLastOpened; if (h) break; await sleep(100); }
        await sleep(160);
        return h;
      };
      global.__pstProjectOutputLastOpened = null;
      const p23InspClick = await p23ClickSel('.page-detail #inspector[aria-label="产出检查器"] [data-act="show-in-folder"]');
      const p23InspHook = await p23WaitHook();
      check(p23InspClick === true && !!p23InspHook && p23InspHook.type === 'outputFolder' &&
        path.resolve(p23InspHook.path) === path.resolve(sCgDirFull) &&
        path.resolve(p23InspHook.fullPath) === path.resolve(sCgDirFull) &&
        path.resolve(p23InspHook.selectedPath) === path.resolve(sCgFirstFull) &&
        p23InspHook.via === 'showItemInFolder' && p23InspHook.kind === 'sequence' &&
        path.resolve(p23InspHook.projectPath) === path.resolve(p101),
        'P2-3 项目详情产出检查器序列行「在文件夹中显示」：真实点击经统一校验接口选中首帧（showItemInFolder）而非序列目录',
        JSON.stringify({ click: p23InspClick, hook: p23InspHook, expectFirst: sCgFirstFull }));
      global.__pstProjectOutputLastOpened = null;
      const p23RowClick = await p23ClickSel('.page-detail .orow[data-key="ledger:' + ids.sCg1Id + '"] [data-act="show-in-folder"]');
      const p23RowHook = await p23WaitHook();
      check(p23RowClick === true && !!p23RowHook && p23RowHook.type === 'outputFolder' &&
        path.resolve(p23RowHook.path) === path.resolve(sCgDirFull) &&
        path.resolve(p23RowHook.selectedPath) === path.resolve(sCgFirstFull) &&
        p23RowHook.via === 'showItemInFolder',
        'P2-3 项目详情产出列表序列行「在文件夹中显示」：真实点击选中首帧',
        JSON.stringify({ click: p23RowClick, hook: p23RowHook }));
      const p23AutoFirst = await apiCall('window.api.openOutputFolder(' + JSON.stringify({ projectPath: p101, fullPath: sCgDirFull, relPath: rels.cgDir, kind: 'sequence', first: '', prefix: rels.cgPrefix }) + ')');
      check(!!p23AutoFirst && p23AutoFirst.ok === true && p23AutoFirst.suppressed === true &&
        p23AutoFirst.via === 'showItemInFolder' && path.resolve(p23AutoFirst.selectedPath || '') === path.resolve(sCgFirstFull) &&
        path.resolve(p23AutoFirst.dir || '') === path.resolve(sCgDirFull),
        'P3-5 序列未显式提供首帧时按目录扫描推断首帧并选中',
        JSON.stringify(p23AutoFirst));
      global.__pstProjectOutputLastOpened = null;
      const p23Fallback = await apiCall('window.api.openOutputFolder(' + JSON.stringify({ projectPath: p101, fullPath: sCgDirFull, relPath: rels.cgDir, kind: 'sequence', first: '', prefix: '不存在的帧前缀_' }) + ')');
      const p23FallbackHook = global.__pstProjectOutputLastOpened;
      check(!!p23Fallback && p23Fallback.ok === true && p23Fallback.suppressed === true &&
        p23Fallback.via === 'openPath' && (p23Fallback.selectedPath || '') === '' &&
        path.resolve(p23Fallback.dir || '') === path.resolve(sCgDirFull) &&
        !!p23FallbackHook && p23FallbackHook.type === 'outputFolder' &&
        path.resolve(p23FallbackHook.path) === path.resolve(sCgDirFull) &&
        (p23FallbackHook.selectedPath || '') === '' && p23FallbackHook.via === 'openPath',
        'P2-3 序列首帧缺失（无法推断）回退打开序列目录本身（不选中父目录/不报错）',
        JSON.stringify({ res: p23Fallback, hook: p23FallbackHook }));
      global.__pstProjectOutputLastOpened = null;
      await shot('ledger-seq-inspector.png');

      check(await clickRow(fullIn(p101, rels.draftRel)), '选中未关联草稿行');
      await sleep(340);
      const insDraft = await js('window.__pst.outputInspectorInfo()');
      check(!!insDraft && insDraft.hasSourceSection === true && insDraft.sourceName === '' && insDraft.hasOpenSource === false &&
        insDraft.unlinkedText.indexOf('尚未关联来源工程') === 0 && insDraft.unlinkedText.indexOf('哪一版做的') >= 0 &&
        insDraft.linkBtnText === '关联到工程 / 版本…' && insDraft.statusValue === '',
        '未关联检查器显示说明与「关联到工程 / 版本…」入口', insDraft && JSON.stringify({ t: insDraft.unlinkedText, b: insDraft.linkBtnText }));
      await shot('ledger-unlinked-inspector.png');

      check(await clickRow(fullIn(p101, rels.finalRel)), '选中终稿行');
      await sleep(340);
      const insFinal0 = await js('window.__pst.outputInspectorInfo()');
      check(!!insFinal0 && insFinal0.sourceName === '品牌TVC' && insFinal0.sourceMode === '自动关联' && insFinal0.statusValue === 'final' && insFinal0.noteLedgerId === ids.oFinalId,
        '终稿检查器显示自动关联来源与状态 final', JSON.stringify(insFinal0 && { n: insFinal0.sourceName, m: insFinal0.sourceMode, st: insFinal0.statusValue }));

      /* D. 状态修改（UI → IPC → update 追加 → 刷新 → 幂等 / 非法拒绝） */
      let beforeCount = ledgerLinesOf(p101).length;
      await js('(function(){var s=document.getElementById("output-status-select");if(!s)return false;s.value="delivered";s.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
      let statusLines = [];
      for (let i = 0; i < 60; i++) { statusLines = addedEvents(p101, beforeCount); if (statusLines.length >= 1) break; await sleep(100); }
      const stEv = statusLines[0];
      check(statusLines.length === 1 && !!stEv && stEv.type === 'update' && stEv.host === 'desktop' && stEv.targetId === ids.oFinalId && !!stEv.patch && stEv.patch.status === 'delivered',
        '界面改交付状态追加一条 update{status:delivered}', stEv && JSON.stringify({ t: stEv.type, id: stEv.targetId, p: stEv.patch }));
      await waitJs('(function(){var i=window.__pst.outputInspectorInfo();return !!i&&i.statusValue==="delivered";})()', 5000);
      const insFinal1 = await js('window.__pst.outputInspectorInfo()');
      check(!!insFinal1 && insFinal1.statusValue === 'delivered', '状态更新后界面刷新为 已交付', insFinal1 && insFinal1.statusValue);
      const toastSt = await js('window.__pst.toastText()');
      check(toastSt.indexOf('已交付') >= 0, '状态更新提示 toast', toastSt);
      const stIdem = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, outputKey: fullIn(p101, rels.finalRel), status: 'delivered' }) + ')');
      check(!!stIdem && stIdem.ok === true && stIdem.ledgerUpdated === false && ledgerLinesOf(p101).length === beforeCount + 1,
        '同状态重复设置幂等（不再追加台账）', JSON.stringify({ ok: stIdem && stIdem.ok, upd: stIdem && stIdem.ledgerUpdated }));
      const stBad = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, ledgerId: ids.oFinalId, status: 'bogus' }) + ')');
      check(!!stBad && stBad.ok === false && /无效的产出状态/.test(stBad.error || ''), '非法状态值被拒绝', stBad && stBad.error);
      const pendingStatus = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, ledgerId: ids.sCg2Id, status: 'final' }) + ')');
      const pendingLink = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, ledgerId: ids.pAeId, sourceRelPath: rels.aeRel }) + ')');
      check(!!pendingStatus && pendingStatus.ok === false && /尚未确认落盘/.test(pendingStatus.error || ''), 'pending 产出拒绝状态写入', pendingStatus && pendingStatus.error);
      check(!!pendingLink && pendingLink.ok === false && /尚未确认落盘/.test(pendingLink.error || ''), 'pending 产出拒绝关联', pendingLink && pendingLink.error);

      /* E. 选择器关联（搜索 / ↑↓ / Enter / Esc / 焦点还原 / 幂等） */
      check(await clickRow(fullIn(p101, rels.draftRel)), '重新选中未关联草稿行');
      await sleep(300);
      check(await click('[data-act="link-open"]'), '点击「关联到工程 / 版本…」打开选择器');
      await waitJs('window.__pst.linkPickerInfo().rendered', 5000);
      const pick0 = await js('window.__pst.linkPickerInfo()');
      check(!!pick0 && pick0.open === true && pick0.layerCount === 1 && pick0.items.length === 4 && !!pick0.focused && pick0.focused.id === 'linkpick-search' && pick0.confirmDisabled === false,
        '选择器列出 4 个工程文件并自动聚焦搜索框', JSON.stringify(pick0 && { n: pick0.items.length, f: pick0.focused }));
      check(!!pick0 && pick0.items[0].active === true && pick0.items.filter(it => it.active).length === 1, '默认高亮第 1 项', JSON.stringify(pick0 && pick0.items.map(it => it.active)));
      const imeGuard = await js('(function(){var i=document.getElementById("linkpick-search");if(!i)return null;i.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true}));var down=new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true,cancelable:true});i.dispatchEvent(down);var esc=new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true});i.dispatchEvent(esc);i.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true}));return {downPrevented:down.defaultPrevented,escPrevented:esc.defaultPrevented};})()');
      await sleep(80);
      const pickIme = await js('window.__pst.linkPickerInfo()');
      check(!!imeGuard && imeGuard.downPrevented === false && imeGuard.escPrevented === false && !!pickIme && pickIme.open === true && pickIme.activeIndex === 0,
        'IME 组合期间 ArrowDown/Escape 不拦截（不移动高亮、不关闭选择器）', JSON.stringify({ g: imeGuard, open: pickIme && pickIme.open, ai: pickIme && pickIme.activeIndex }));
      await js('(function(){var i=document.getElementById("linkpick-search");i.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true,cancelable:true}));return true;})()');
      await sleep(80);
      let pickNav = await js('window.__pst.linkPickerInfo()');
      check(pickNav.activeIndex === 1 && pickNav.items[1].active === true && pickNav.items[0].active === false, 'ArrowDown 移动高亮到第 2 项', pickNav.activeIndex);
      await js('(function(){var i=document.getElementById("linkpick-search");i.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowUp",bubbles:true,cancelable:true}));return true;})()');
      await sleep(80);
      pickNav = await js('window.__pst.linkPickerInfo()');
      check(pickNav.activeIndex === 0 && pickNav.items[0].active === true, 'ArrowUp 回到第 1 项', pickNav.activeIndex);
      await js('(function(){var i=document.getElementById("linkpick-search");i.focus();i.value="车漆";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await waitJs('(function(){var p=window.__pst.linkPickerInfo();return p.query==="车漆"&&p.items.length===1;})()', 5000);
      const pick1 = await js('window.__pst.linkPickerInfo()');
      const normRel = x => String(x || '').replace(/\\/g, '/').toLowerCase();
      check(!!pick1 && pick1.items.length === 1 && normRel(pick1.items[0].rel) === normRel(rels.c4dRel) && pick1.items[0].active === true && pick1.selText.indexOf('车漆灯光') >= 0,
        '搜索「车漆」筛出 C4D 来源并同步选中摘要', pick1 && JSON.stringify({ n: pick1.items.length, rel: pick1.items[0] && pick1.items[0].rel, sel: pick1.selText }));
      await shot('ledger-picker.png');
      beforeCount = ledgerLinesOf(p101).length;
      await js('(function(){var i=document.getElementById("linkpick-search");i.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));return true;})()');
      const pickClosed = await waitJs('!window.__pst.linkPickerInfo().open && !document.getElementById("linkpick")', 8000);
      check(pickClosed, '选择器确认后关闭');
      const linkEvs = addedEvents(p101, beforeCount);
      const linkEv = linkEvs[0];
      check(linkEvs.length === 1 && !!linkEv && linkEv.type === 'output' && linkEv.host === 'desktop' && linkEv.action === 'manual' && linkEv.state === 'confirmed' &&
        !!linkEv.source && linkEv.source.relPath === rels.c4dRel && !!linkEv.produced && linkEv.produced.kind === 'file' && linkEv.produced.relPath === rels.draftRel &&
        linkEv.linkedBy === 'manual' && linkEv.namingMode === 'simple' && typeof linkEv.id === 'string' && linkEv.id.length > 8,
        '选择器确认追加 output confirmed（host desktop / action manual / 来源 C4D / linkedBy manual）', linkEv && JSON.stringify({ t: linkEv.type, h: linkEv.host, a: linkEv.action, src: linkEv.source && linkEv.source.relPath, l: linkEv.linkedBy, nm: linkEv.namingMode }));
      await sleep(300);
      const rowsLinked = await js('window.__pst.outputRowSourceLines()');
      const rowDraftLinked = rowOf(rowsLinked, fullIn(p101, rels.draftRel));
      check(!!rowDraftLinked && rowDraftLinked.text === '来源：车漆灯光 · V02' && rowDraftLinked.manual === true,
        '关联后产出行即时显示来源（车漆灯光 · V02）与「手动」徽标', rowDraftLinked && JSON.stringify({ t: rowDraftLinked.text, m: rowDraftLinked.manual }));
      const insLinked = await js('window.__pst.outputInspectorInfo()');
      check(!!insLinked && insLinked.sourceName === '车漆灯光' && insLinked.sourceMode === '手动关联' && insLinked.sourcePath === rels.c4dRel && insLinked.openSourceDisabled === false,
        '关联后检查器显示来源卡片（手动关联、可打开）', insLinked && JSON.stringify({ n: insLinked.sourceName, m: insLinked.sourceMode }));
      const toastLink = await js('window.__pst.toastText()');
      check(toastLink.indexOf('已关联到 车漆灯光') >= 0, '关联成功 toast 提示', toastLink);
      const activeAfterLink = await js('window.__pst.activeElementInfo()');
      check(!!activeAfterLink && activeAfterLink.focusKey === 'output-link-btn', '关联完成焦点回到「更换来源…」', JSON.stringify(activeAfterLink));
      await shot('ledger-linked.png');
      const beforeIdem = ledgerLinesOf(p101).length;
      const linkAgain = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: fullIn(p101, rels.draftRel), sourceRelPath: rels.c4dRel }) + ')');
      check(!!linkAgain && linkAgain.ok === true && linkAgain.ledgerUpdated === false && ledgerLinesOf(p101).length === beforeIdem,
        '相同手动关联重复调用幂等（不追加台账）', JSON.stringify({ ok: linkAgain && linkAgain.ok, u: linkAgain && linkAgain.ledgerUpdated }));

      check(await click('[data-act="link-open"]'), '再次打开选择器（更换来源）');
      await waitJs('window.__pst.linkPickerInfo().rendered', 5000);
      const pick2 = await js('window.__pst.linkPickerInfo()');
      check(!!pick2 && pick2.open === true && pick2.items.some(it => normRel(it.rel) === normRel(rels.c4dRel) && it.current === true && it.active === true),
        '当前来源在选择器中预高亮', JSON.stringify(pick2 && pick2.items.filter(it => it.current || it.active).map(it => ({ r: it.rel, c: it.current, a: it.active }))));
      const beforeEsc = ledgerLinesOf(p101).length;
      await js('(function(){var i=document.getElementById("linkpick-search");i.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));return true;})()');
      await waitJs('!window.__pst.linkPickerInfo().open', 4000);
      const escInfo = await js('window.__pst.activeElementInfo()');
      check(ledgerLinesOf(p101).length === beforeEsc && !(await js('!!document.getElementById("linkpick")')) && !!escInfo && escInfo.focusKey === 'output-link-btn',
        'Esc 取消关闭选择器、不写台账、焦点还原', JSON.stringify(escInfo));

      /* 越界 / 不存在 / 非工程 / 非产出目标拒绝，且零写入 */
      const beforeBad = ledgerLinesOf(p101).length;
      const badLinkRel = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: fullIn(p101, rels.draftRel), sourceRelPath: '../evil.aep' }) + ')');
      const badLinkAbs = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: fullIn(p101, rels.draftRel), sourceRelPath: 'C:/Windows/win.ini' }) + ')');
      const badLinkMiss = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: fullIn(p101, rels.draftRel), sourceRelPath: '03_AE合成工程/01_主工程文件/不存在_V01_凯文.aep' }) + ')');
      const txtInside = path.join(p101, '说明.txt');
      fs.writeFileSync(txtInside, 'not an engineering file\n', 'utf8');
      const badLinkExt = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: fullIn(p101, rels.draftRel), sourceRelPath: '说明.txt' }) + ')');
      const badTargetOut = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: path.join(ledgerRoot, 'outside.mp4'), sourceRelPath: rels.aeRel }) + ')');
      const badTargetRel = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputRelPath: '../outside.mp4', sourceRelPath: rels.aeRel }) + ')');
      const badTargetExt = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputRelPath: '说明.txt', sourceRelPath: rels.aeRel }) + ')');
      check(!!badLinkRel && badLinkRel.ok === false && /路径无效/.test(badLinkRel.error || '') && !!badLinkAbs && badLinkAbs.ok === false && /路径无效/.test(badLinkAbs.error || ''),
        '越界来源（.. / 绝对路径）被拒绝', (badLinkRel && badLinkRel.error) + ' | ' + (badLinkAbs && badLinkAbs.error));
      check(!!badLinkMiss && badLinkMiss.ok === false && /不存在/.test(badLinkMiss.error || '') && !!badLinkExt && badLinkExt.ok === false && /不是可识别的工程文件/.test(badLinkExt.error || ''),
        '不存在来源 / 非工程文件被拒绝', (badLinkMiss && badLinkMiss.error) + ' | ' + (badLinkExt && badLinkExt.error));
      check(!!badTargetOut && badTargetOut.ok === false && /拒绝越界操作/.test(badTargetOut.error || '') && !!badTargetRel && badTargetRel.ok === false && /拒绝越界操作/.test(badTargetRel.error || '') &&
        !!badTargetExt && badTargetExt.ok === false && /不是可识别的产出文件/.test(badTargetExt.error || ''),
        '越界产出目标 / 非产出扩展被拒绝', [badTargetOut, badTargetRel, badTargetExt].map(r => r && r.error).join(' | '));
      check(ledgerLinesOf(p101).length === beforeBad, '被拒绝的关联请求不产生任何台账写入', ledgerLinesOf(p101).length + ' vs ' + beforeBad);

      /* F. pending 文件落盘 → 首次读取详情确认一次（幂等） */
      const pendFileFull = fullIn(p101, meta.pendingCreate.pAeRel);
      fs.mkdirSync(path.dirname(pendFileFull), { recursive: true });
      fs.writeFileSync(pendFileFull, Buffer.alloc(222, 0x42));
      const beforePendFile = ledgerLinesOf(p101).length;
      const dPend1 = await detailOf(p101);
      const pendFileEvs = addedEvents(p101, beforePendFile);
      const pev = pendFileEvs[0];
      check(pendFileEvs.length === 1 && !!pev && pev.type === 'update' && pev.targetId === ids.pAeId && !!pev.patch && pev.patch.state === 'confirmed' &&
        !!pev.patch.produced && pev.patch.produced.kind === 'file' && pev.patch.produced.relPath === meta.pendingCreate.pAeRel && pev.patch.produced.size === 222,
        'pending 文件落盘后首次详情追加一条 update 确认（含 produced/fp）', pev && JSON.stringify({ t: pev.type, id: pev.targetId, p: pev.patch && { st: pev.patch.state, sz: pev.patch.produced && pev.patch.produced.size } }));
      const rowPend = byKey(dPend1 && dPend1.outputs, pendFileFull);
      check(!!rowPend && rowPend.name === '待确认_小样.mp4' && rowPend.ledgerId === ids.pAeId && rowPend.ledgerState === 'confirmed' && !!rowPend.source && rowPend.source.displayName === '品牌TVC' && rowPend.source.version === 'V04' && rowPend.status === '',
        '确认后的文件产出进入列表并显示来源', rowPend && JSON.stringify({ n: rowPend.name, s: rowPend.source && rowPend.source.displayName, st: rowPend.ledgerState }));
      const beforePendAgain = ledgerLinesOf(p101).length;
      await detailOf(p101);
      check(ledgerLinesOf(p101).length === beforePendAgain, '已确认 pending 再次读取幂等（不重复追加）', ledgerLinesOf(p101).length + ' vs ' + beforePendAgain);
      check(!ledgerLinesOf(p101).some(l => l.indexOf(ids.pOldId) >= 0 && l.indexOf('"type":"update"') >= 0), '过期 pending（mtime 早于 at-5s）未被确认');

      /* G. pending 序列帧落盘 → 首次读取详情确认一次（幂等） */
      const pCgDirFull = fullIn(p101, meta.pendingCreate.pCgDir);
      fs.mkdirSync(pCgDirFull, { recursive: true });
      const frameSizes = [50, 60, 70];
      for (let i = 0; i < frameSizes.length; i++) fs.writeFileSync(path.join(pCgDirFull, meta.pendingCreate.pCgPrefix + '000' + (i + 1) + '.png'), Buffer.alloc(frameSizes[i], 0x43));
      const beforePendSeq = ledgerLinesOf(p101).length;
      const dSeq1 = await detailOf(p101);
      const pendSeqEvs = addedEvents(p101, beforePendSeq);
      const sev = pendSeqEvs[0];
      check(pendSeqEvs.length === 1 && !!sev && sev.type === 'update' && sev.targetId === ids.sCg2Id && !!sev.patch && sev.patch.state === 'confirmed' &&
        !!sev.patch.produced && sev.patch.produced.kind === 'sequence' && sev.patch.produced.frameCount === 3 && sev.patch.produced.size === 180 &&
        sev.patch.produced.first === 'CG镜头_待确认_0001.png' && sev.patch.produced.last === 'CG镜头_待确认_0003.png' && sev.patch.produced.ext === 'png',
        'pending 序列帧落盘后首次详情追加一条 update 确认（3 帧 / 180 B / 首末帧）', sev && JSON.stringify({ t: sev.type, id: sev.targetId, p: sev.patch && { st: sev.patch.state, fc: sev.patch.produced && sev.patch.produced.frameCount, sz: sev.patch.produced && sev.patch.produced.size } }));
      const rowPendSeq = byKey(dSeq1 && dSeq1.outputs, 'ledger:' + ids.sCg2Id);
      check(!!rowPendSeq && rowPendSeq.kind === 'sequence' && rowPendSeq.frameCount === 3 && rowPendSeq.size === 180 && rowPendSeq.category === 'CG' && !!rowPendSeq.source && rowPendSeq.source.displayName === '车漆灯光' && rowPendSeq.status === '',
        '确认后的 CG 序列归并成行并显示来源 车漆灯光', rowPendSeq && JSON.stringify({ fc: rowPendSeq.frameCount, sz: rowPendSeq.size, cat: rowPendSeq.category }));
      check(!!dSeq1 && !!dSeq1.stats && !!dSeq1.stats.outCats && dSeq1.stats.outCats.CG === 3, '三行 CG 序列统计为 CG:3', dSeq1 && JSON.stringify(dSeq1.stats && dSeq1.stats.outCats));
      const beforeSeqAgain = ledgerLinesOf(p101).length;
      await detailOf(p101);
      check(ledgerLinesOf(p101).length === beforeSeqAgain, '已确认 pending 序列再次读取幂等', ledgerLinesOf(p101).length + ' vs ' + beforeSeqAgain);

      /* H. 备注：序列仅台账；台账产出双写 config+台账；纯扫描仅配置 */
      const cfgBeforeSeqNote = ctx.readConfig();
      const outKeysBeforeSeq = Object.keys((cfgBeforeSeqNote && cfgBeforeSeqNote.outputNotes) || {});
      await apply({ page: 'detail', detailPath: p101, detailView: 'out', detailOutCat: 'all' });
      await waitJs('!!document.querySelector(".page-detail .orow")', 6000);
      check(await clickRow('ledger:' + ids.sCg1Id), '选中 CG 已确认序列行（备注）');
      check(await waitJs('!!document.getElementById("output-note-edit")', 5000), '序列产出检查器备注框就绪');
      const seqNote = '序列备注 ' + Date.now() + '\n第二行';
      const beforeSeqNote = ledgerLinesOf(p101).length;
      await outNoteSet(seqNote);
      let seqNoteEv = null;
      for (let i = 0; i < 60; i++) { const evs = addedEvents(p101, beforeSeqNote); if (evs.length >= 1) { seqNoteEv = evs[0]; break; } await sleep(100); }
      check(!!seqNoteEv && seqNoteEv.type === 'update' && seqNoteEv.targetId === ids.sCg1Id && !!seqNoteEv.patch && seqNoteEv.patch.note === seqNote,
        '序列备注追加 update{note}', seqNoteEv && JSON.stringify({ t: seqNoteEv.type, id: seqNoteEv.targetId }));
      const cfgAfterSeqNote = ctx.readConfig();
      const outKeysAfterSeq = Object.keys((cfgAfterSeqNote && cfgAfterSeqNote.outputNotes) || {});
      check(outKeysAfterSeq.length === outKeysBeforeSeq.length && !outKeysAfterSeq.some(k => k.indexOf('CG镜头_已确认') >= 0),
        '序列备注不写 config.outputNotes（仅台账）', outKeysBeforeSeq.length + ' -> ' + outKeysAfterSeq.length);
      const dSeqNote = await detailOf(p101);
      const seqRowNote = byKey(dSeqNote && dSeqNote.outputs, 'ledger:' + ids.sCg1Id);
      check(!!seqRowNote && seqRowNote.note === seqNote, '序列备注从台账读回', seqRowNote && seqRowNote.note);

      const finalRelKey = path.relative(ledgerRoot, fullIn(p101, rels.finalRel)).replace(/\//g, '\\');
      check(await clickRow(fullIn(p101, rels.finalRel)), '选中终稿行（备注双写）');
      check(await waitJs('!!document.getElementById("output-note-edit")', 5000), '终稿检查器备注框就绪');
      const finalNote = '台账+配置双写备注 ' + Date.now() + '\n第二行：<>&"';
      const beforeFinalNote = ledgerLinesOf(p101).length;
      await outNoteSet(finalNote);
      let finalNoteEv = null;
      let finalNoteCfg = false;
      for (let i = 0; i < 60; i++) {
        const evs = addedEvents(p101, beforeFinalNote);
        if (evs.length >= 1) {
          const cfgNow = ctx.readConfig();
          finalNoteCfg = !!(cfgNow && cfgNow.outputNotes && Object.keys(cfgNow.outputNotes).some(k => k.toLowerCase() === finalRelKey.toLowerCase() && cfgNow.outputNotes[k] === finalNote));
          if (finalNoteCfg) { finalNoteEv = evs[0]; break; }
        }
        await sleep(100);
      }
      check(!!finalNoteEv && finalNoteEv.type === 'update' && finalNoteEv.targetId === ids.oFinalId && !!finalNoteEv.patch && finalNoteEv.patch.note === finalNote,
        '台账产出备注双写：追加 update{note}', finalNoteEv && JSON.stringify({ t: finalNoteEv.type, id: finalNoteEv.targetId }));
      check(finalNoteCfg, '台账产出备注双写：config.outputNotes 同步更新', finalRelKey);
      const dFinalNote = await detailOf(p101);
      const rowFinalNote = byKey(dFinalNote && dFinalNote.outputs, fullIn(p101, rels.finalRel));
      check(!!rowFinalNote && rowFinalNote.note === finalNote && rowFinalNote.status === 'delivered', '备注/状态从主进程读回一致', rowFinalNote && JSON.stringify({ n: rowFinalNote.note && rowFinalNote.note.split('\n')[0], st: rowFinalNote.status }));

      const pureNoteRel = '06_EXPORT输出成片/01_DRAFT草稿版/纯扫描_仅备注.mp4';
      const pureStatusRel = '06_EXPORT输出成片/01_DRAFT草稿版/纯扫描_状态.mp4';
      const pureNoteFull = fullIn(p101, pureNoteRel);
      const pureStatusFull = fullIn(p101, pureStatusRel);
      fs.writeFileSync(pureNoteFull, Buffer.alloc(111, 0x44));
      fs.writeFileSync(pureStatusFull, Buffer.alloc(120, 0x45));
      const dPure = await detailOf(p101);
      const rPureNote = byKey(dPure && dPure.outputs, pureNoteFull);
      const rPureStatus = byKey(dPure && dPure.outputs, pureStatusFull);
      check(!!rPureNote && rPureNote.source === null && rPureNote.ledgerId === '' && rPureNote.kind === 'file' && !!rPureStatus && rPureStatus.ledgerId === '',
        '纯扫描新产出无台账记录（未关联）', JSON.stringify({ a: rPureNote && rPureNote.name, b: rPureStatus && rPureStatus.name }));
      const beforePureNote = ledgerLinesOf(p101).length;
      await apply({ page: 'detail', detailPath: p101, detailView: 'out', detailOutCat: 'all' });
      await waitJs('!!document.querySelector(".page-detail .orow")', 6000);
      check(await clickRow(pureNoteFull), '选中纯扫描产出（仅备注）');
      check(await waitJs('!!document.getElementById("output-note-edit")', 5000), '纯扫描检查器就绪');
      const pureNote = '纯扫描仅配置备注 ' + Date.now();
      await outNoteSet(pureNote);
      let pureNoteCfg = false;
      for (let i = 0; i < 60; i++) { const c2 = ctx.readConfig(); if (c2 && c2.outputNotes && Object.values(c2.outputNotes).some(v => v === pureNote)) { pureNoteCfg = true; break; } await sleep(100); }
      check(pureNoteCfg, '纯扫描产出备注写入 config.outputNotes');
      check(ledgerLinesOf(p101).length === beforePureNote, '纯扫描产出仅备注不写台账', ledgerLinesOf(p101).length + ' vs ' + beforePureNote);
      const dPure2 = await detailOf(p101);
      const rPureNote2 = byKey(dPure2 && dPure2.outputs, pureNoteFull);
      check(!!rPureNote2 && rPureNote2.note === pureNote && rPureNote2.ledgerId === '', '纯扫描备注从旧配置读回', rPureNote2 && rPureNote2.note);

      const beforePureStatus = ledgerLinesOf(p101).length;
      const rPureSt = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, outputKey: pureStatusFull, status: 'in_progress' }) + ')');
      const pureStEvs = addedEvents(p101, beforePureStatus);
      const psev = pureStEvs[0];
      check(!!rPureSt && rPureSt.ok === true && rPureSt.ledgerUpdated === true && pureStEvs.length === 1 && !!psev &&
        psev.type === 'output' && psev.host === 'desktop' && psev.action === 'manual' && psev.state === 'confirmed' &&
        psev.source === null && psev.linkedBy === '' && psev.status === 'in_progress' && psev.namingMode === 'simple' &&
        !!psev.produced && psev.produced.kind === 'file' && psev.produced.relPath === pureStatusRel,
        '纯扫描产出改状态补记 confirmed output（source null / linkedBy 空）', psev && JSON.stringify({ t: psev.type, h: psev.host, st: psev.status, src: psev.source, lb: psev.linkedBy }));
      const rPureSt2 = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, outputKey: pureStatusFull, status: 'in_progress' }) + ')');
      check(!!rPureSt2 && rPureSt2.ok === true && rPureSt2.ledgerUpdated === false && ledgerLinesOf(p101).length === beforePureStatus + 1,
        '补记后相同状态幂等', JSON.stringify({ ok: rPureSt2 && rPureSt2.ok, u: rPureSt2 && rPureSt2.ledgerUpdated }));
      const rPureRow = byKey(rPureSt && rPureSt.detail && rPureSt.detail.outputs, pureStatusFull);
      check(!!rPureRow && rPureRow.status === 'in_progress' && rPureRow.source === null && !!psev && rPureRow.ledgerId === psev.id,
        '补记后详情返回状态且仍为未关联', rPureRow && JSON.stringify({ st: rPureRow.status, src: rPureRow.source, lid: rPureRow.ledgerId }));

      /* I. 外部追加台账 → watcher 自动刷新详情 */
      await apply({ page: 'detail', detailPath: p101, detailView: 'out', detailOutCat: 'all', outputSelected: fullIn(p101, rels.finalRel) });
      await waitJs('!!document.getElementById("output-note-edit")', 6000);
      const watchId = Date.now() + '-desktop-watch';
      fs.appendFileSync(ledgerFileOf(p101), JSON.stringify({ v: 1, id: watchId, at: Date.now(), type: 'update', host: 'desktop', targetId: ids.oFinalId, patch: { status: 'final', note: '外部追加台账备注' } }) + '\n', 'utf8');
      const watchSeen = await waitJs('(function(){var d=window.__pst.detailOutputKeys();var o=d.filter(function(x){return x.key===' + JSON.stringify(fullIn(p101, rels.finalRel)) + ';})[0];return !!o&&o.status==="final"&&o.note==="外部追加台账备注";})()', 8000);
      check(watchSeen, '外部追加台账事件经 watcher 自动刷新详情（状态/备注同步）', JSON.stringify(await js('(function(){var d=window.__pst.detailOutputKeys();var o=d.filter(function(x){return x.key===' + JSON.stringify(fullIn(p101, rels.finalRel)) + ';})[0];return o?{st:o.status,n:o.note}:null;})()')));

      /* J. 路径型台账查找与展示口径一致：重复确认取最新记录，pending 仍拒绝 */
      const dupFileFull = fullIn(p101, rels.dupFinalRel);
      const beforePathSt = ledgerLinesOf(p101).length;
      const pathSt = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, outputRelPath: rels.dupFinalRel, status: 'delivered' }) + ')');
      const pathStEvs = addedEvents(p101, beforePathSt);
      const pathStEv = pathStEvs[0];
      const pathStRow = byKey(pathSt && pathSt.detail && pathSt.detail.outputs, dupFileFull);
      check(!!pathSt && pathSt.ok === true && pathSt.ledgerId === ids.dFileNewId && pathSt.ledgerUpdated === true &&
        pathStEvs.length === 1 && !!pathStEv && pathStEv.type === 'update' && pathStEv.targetId === ids.dFileNewId && !!pathStEv.patch && pathStEv.patch.status === 'delivered' &&
        !pathStEvs.some(e => e && e.targetId === ids.dFileOldId) &&
        !!pathStRow && pathStRow.ledgerId === ids.dFileNewId && pathStRow.status === 'delivered',
        '路径型 resolveOutputTarget（outputRelPath）改状态命中最新重复确认记录，不改旧记录',
        pathStEv && JSON.stringify({ lid: pathSt.ledgerId, t: pathStEv.targetId, p: pathStEv.patch, row: pathStRow && { lid: pathStRow.ledgerId, st: pathStRow.status } }));

      const dupPathNote = '路径兜底备注 ' + Date.now();
      const dupFileRelKey = path.relative(ledgerRoot, dupFileFull).replace(/\//g, '\\');
      const beforePathNote = ledgerLinesOf(p101).length;
      const pathNote = await apiCall('window.api.saveOutputNote(' + JSON.stringify({ projectPath: p101, filePath: dupFileFull, note: dupPathNote }) + ')');
      const pathNoteEvs = addedEvents(p101, beforePathNote);
      const pathNoteEv = pathNoteEvs[0];
      const dPathNote = await detailOf(p101);
      const pathNoteRow = byKey(dPathNote && dPathNote.outputs, dupFileFull);
      const cfgPathNote = ctx.readConfig();
      const cfgPathNoteHit = !!(cfgPathNote && cfgPathNote.outputNotes && Object.keys(cfgPathNote.outputNotes).some(k => k.toLowerCase() === dupFileRelKey.toLowerCase() && cfgPathNote.outputNotes[k] === dupPathNote));
      check(!!pathNote && pathNote.ok === true && pathNote.ledgerUpdated === true && String(pathNote.key || '').toLowerCase() === dupFileRelKey.toLowerCase() &&
        pathNoteEvs.length === 1 && !!pathNoteEv && pathNoteEv.type === 'update' && pathNoteEv.targetId === ids.dFileNewId && !!pathNoteEv.patch && pathNoteEv.patch.note === dupPathNote &&
        !pathNoteEvs.some(e => e && e.targetId === ids.dFileOldId) &&
        !!pathNoteRow && pathNoteRow.ledgerId === ids.dFileNewId && pathNoteRow.note === dupPathNote && pathNoteRow.status === 'delivered' && cfgPathNoteHit,
        '路径型 matchLedgerOutputByRel（saveOutputNote 绝对路径兜底）写备注落到最新记录并双写配置，不改旧记录',
        pathNoteEv && JSON.stringify({ u: pathNote.ledgerUpdated, t: pathNoteEv.targetId, p: pathNoteEv.patch, row: pathNoteRow && { lid: pathNoteRow.ledgerId, note: pathNoteRow.note, st: pathNoteRow.status }, cfg: cfgPathNoteHit }));

      const beforePathLink = ledgerLinesOf(p101).length;
      const pathLink = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: dupFileFull, sourceRelPath: rels.aeRel }) + ')');
      const pathLinkEvs = addedEvents(p101, beforePathLink);
      const pathLinkEv = pathLinkEvs[0];
      const pathLinkRow = byKey(pathLink && pathLink.detail && pathLink.detail.outputs, dupFileFull);
      check(!!pathLink && pathLink.ok === true && pathLink.ledgerId === ids.dFileNewId && pathLink.ledgerUpdated === true &&
        pathLinkEvs.length === 1 && !!pathLinkEv && pathLinkEv.type === 'update' && pathLinkEv.targetId === ids.dFileNewId &&
        !!pathLinkEv.patch && pathLinkEv.patch.linkedBy === 'manual' && !!pathLinkEv.patch.source && pathLinkEv.patch.source.relPath === rels.aeRel &&
        !pathLinkEvs.some(e => e && e.targetId === ids.dFileOldId) &&
        !!pathLinkRow && pathLinkRow.ledgerId === ids.dFileNewId && pathLinkRow.source && pathLinkRow.source.linkedBy === 'manual',
        '路径型 resolveOutputTarget（绝对 outputKey）手动关联命中最新重复确认记录，不改旧记录',
        pathLinkEv && JSON.stringify({ lid: pathLink.ledgerId, t: pathLinkEv.targetId, lb: pathLinkEv.patch && pathLinkEv.patch.linkedBy, row: pathLinkRow && { lid: pathLinkRow.ledgerId, lb: pathLinkRow.source && pathLinkRow.source.linkedBy } }));

      const dupSeqFrameRel = rels.dupSeqDir + '/' + rels.dupSeqPrefix + '0001.png';
      const beforeSeqPathSt = ledgerLinesOf(p101).length;
      const seqPathSt = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, outputRelPath: dupSeqFrameRel, status: 'delivered' }) + ')');
      const seqPathStEvs = addedEvents(p101, beforeSeqPathSt);
      const seqPathStEv = seqPathStEvs[0];
      const seqPathStRow = byKey(seqPathSt && seqPathSt.detail && seqPathSt.detail.outputs, 'ledger:' + ids.dSeqNewId);
      check(!!seqPathSt && seqPathSt.ok === true && seqPathSt.ledgerId === ids.dSeqNewId && seqPathSt.ledgerUpdated === true &&
        seqPathStEvs.length === 1 && !!seqPathStEv && seqPathStEv.type === 'update' && seqPathStEv.targetId === ids.dSeqNewId &&
        !!seqPathStEv.patch && seqPathStEv.patch.status === 'delivered' && !seqPathStEvs.some(e => e && e.targetId === ids.dSeqOldId) &&
        !!seqPathStRow && seqPathStRow.ledgerId === ids.dSeqNewId && seqPathStRow.status === 'delivered',
        '同 dir+prefix 序列重复确认路径型改状态命中最新记录，不改旧记录',
        seqPathStEv && JSON.stringify({ lid: seqPathSt.ledgerId, t: seqPathStEv.targetId, p: seqPathStEv.patch, row: seqPathStRow && { lid: seqPathStRow.ledgerId, st: seqPathStRow.status } }));

      const seqPathLinkFull = fullIn(p101, dupSeqFrameRel);
      const beforeSeqPathLink = ledgerLinesOf(p101).length;
      const seqPathLink = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: seqPathLinkFull, sourceRelPath: rels.c4dRel }) + ')');
      const seqPathLinkEvs = addedEvents(p101, beforeSeqPathLink);
      const seqPathLinkEv = seqPathLinkEvs[0];
      check(!!seqPathLink && seqPathLink.ok === true && seqPathLink.ledgerId === ids.dSeqNewId && seqPathLink.ledgerUpdated === true &&
        seqPathLinkEvs.length === 1 && !!seqPathLinkEv && seqPathLinkEv.type === 'update' && seqPathLinkEv.targetId === ids.dSeqNewId &&
        !!seqPathLinkEv.patch && seqPathLinkEv.patch.linkedBy === 'manual' && !seqPathLinkEvs.some(e => e && e.targetId === ids.dSeqOldId),
        '同 dir+prefix 序列重复确认绝对路径手动关联命中最新记录，不改旧记录',
        seqPathLinkEv && JSON.stringify({ lid: seqPathLink.ledgerId, t: seqPathLinkEv.targetId, lb: seqPathLinkEv.patch && seqPathLinkEv.patch.linkedBy }));

      const beforePathPend = ledgerLinesOf(p101).length;
      const pathPendSt = await apiCall('window.api.setOutputStatus(' + JSON.stringify({ projectPath: p101, outputRelPath: rels.staleRel, status: 'final' }) + ')');
      const pathPendLink = await apiCall('window.api.linkOutput(' + JSON.stringify({ projectPath: p101, outputKey: fullIn(p101, rels.staleRel), sourceRelPath: rels.aeRel }) + ')');
      check(!!pathPendSt && pathPendSt.ok === false && /尚未确认落盘/.test(pathPendSt.error || '') &&
        !!pathPendLink && pathPendLink.ok === false && /尚未确认落盘/.test(pathPendLink.error || '') &&
        ledgerLinesOf(p101).length === beforePathPend,
        '路径兜底仍匹配 pending 并拒绝状态/关联且零写入', JSON.stringify({ st: pathPendSt && pathPendSt.error, link: pathPendLink && pathPendLink.error, lines: ledgerLinesOf(p101).length + ' vs ' + beforePathPend }));

      /* K. RC36：工程检查器「所属项目」客户色块 + 「相关产出」区块 / 跨项目点击 / 列表不加产出数量 */
      const kAeKey = fullIn(p101, rels.aeRel);
      const kC4dKey = fullIn(p101, rels.c4dRel);
      const kPrKey = fullIn(p101, rels.prRel);
      const kRelInfo = () => js('window.__pst.inspRelatedInfo()');
      const kWaitRows = n => waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.present&&r.inspector==="工程检查器"&&r.rows&&r.rows.length===' + n + ');})()', 10000);
      const kExpRel = (outs, relPath) => (outs || []).filter(o => o && o.source && normRel(o.source.relPath) === normRel(relPath) && (!o.ledgerState || o.ledgerState === 'confirmed'))
        .slice().sort((a, b) => ((Number(b.mtime) || 0) - (Number(a.mtime) || 0)) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
      const kStatusText = st => ({ in_progress: '进行中', final: '定稿', delivered: '已交付' })[st || ''] || '';
      const kVideoRe = /^(mp4|mov|mxf|avi|mkv|webm|flv|mpg|mpeg|wmv|m4v)$/i;
      const kTypeOf = o => o.kind === 'sequence'
        ? { cls: 'ro-ic-sequence', label: '序列帧' }
        : (kVideoRe.test(String(o.ext || '')) ? { cls: 'ro-ic-video', label: '视频' } : { cls: 'ro-ic-file', label: (o.ext ? String(o.ext).toUpperCase() + ' 文件' : '文件') });
      const kCheckRows = (info, expOuts, projId) => {
        if (!info || !Array.isArray(info.rows) || info.rows.length !== expOuts.length) return false;
        for (let i = 0; i < expOuts.length; i++) {
          const o = expOuts[i], r = info.rows[i];
          const ty = kTypeOf(o), st = kStatusText(o.status);
          if (r.key !== o.key || r.name !== o.name) return false;
          if (r.rproj !== projId || r.act !== 'open-related-out' || r.hasProjAttr !== false) return false;
          if (r.icClass.indexOf(ty.cls) < 0 || r.icLabel !== ty.label || r.icTitle !== ty.label || !r.hasSvg) return false;
          if (st) { if (r.status !== st || r.statusClass.indexOf('st-' + o.status) < 0) return false; }
          else if (r.status !== '' || r.statusClass !== '') return false;
          if (r.title.indexOf(o.name) < 0) return false;
          if (!(r.w > 120 && r.h >= 24)) return false;
        }
        return true;
      };
      const kClickRelRow = key => js('(function(){var bs=document.querySelectorAll("#inspector .ro-row");for(var i=0;i<bs.length;i++){if(bs[i].dataset.key===' + JSON.stringify(key) + '){bs[i].click();return true;}}return false;})()');
      const kOuts101 = ((await detailOf(p101)) || {}).outputs || [];
      const kAeExp = kExpRel(kOuts101, rels.aeRel);
      const kC4dExp = kExpRel(kOuts101, rels.c4dRel);
      const kPrExp = kExpRel(kOuts101, rels.prRel);

      await apply({ page: 'detail', detailPath: p101, detailView: 'eng', detailSelected: kAeKey });
      check(await kWaitRows(kAeExp.length), '详情工程检查器渲染「相关产出」区块（AE 工程）', '期望 ' + kAeExp.length + ' 条');
      const kAeInfo = await kRelInfo();
      const kAeProj = await js('window.__pst.inspProjInfo()');
      check(kAeInfo.present && kAeInfo.inspector === '工程检查器' && kAeInfo.inBody && kAeInfo.afterKv && kAeInfo.fieldLabel === '相关产出' &&
        kAeInfo.hintText === (kAeExp.length + ' 条 · 按修改时间') && kAeInfo.listCount === 1 && kAeInfo.markCount === 0 &&
        kCheckRows(kAeInfo, kAeExp, 'P101'),
        '「相关产出」位于「完整路径 / 所属项目」之后：名称 + 类型图标 + 仅标过才显示状态，按修改时间从新到旧',
        JSON.stringify({ hint: kAeInfo.hintText, rows: kAeInfo.rows.map(r => r.name + '|' + r.icLabel + '|' + r.status) }));
      check(kAeInfo.rows.map(r => r.name).join(' | ') === '待确认_小样.mp4 | 星河汽车_重复确认_1080p.mp4 | 手动画外小样.mp4 | 星河汽车_审片_VF.mp4 | 星河汽车_VF_1080p.mp4' &&
        kAeInfo.rows.map(r => r.status).join('/') === '/已交付///定稿' &&
        kAeInfo.rows.filter(r => r.name === '星河汽车_重复确认_1080p.mp4').length === 1 &&
        kAeInfo.rows.filter(r => r.name === '手动画外小样.mp4').length === 1 &&
        !kAeInfo.rows.some(r => /草稿|纯扫描|已删除|旧文件_未确认/.test(r.name)) &&
        kAeInfo.rows.map(r => r.key).join('|') === kAeExp.map(o => o.key).join('|'),
        'AE 相关产出：仅已确认关联（自动 + 手动），同路径重复记录合并为 1 条，与产出列表口径一致，未关联 / 已删 / 过期 pending 不列出',
        JSON.stringify({ names: kAeInfo.rows.map(r => r.name), status: kAeInfo.rows.map(r => r.status) }));
      check(!!kAeProj && kAeProj.hasMark && /\bpmark\b/.test(kAeProj.markClass) && /insp-proj-mark/.test(kAeProj.markClass) && /^tone-/.test(kAeProj.tone) &&
        kAeProj.hasMotif && kAeProj.markW === 20 && kAeProj.markH === 20 &&
        kAeProj.text === '台账标准' && kAeProj.hasNameSpan && kAeProj.insideHead && kAeProj.visible && kAeProj.arrowCount >= 1 &&
        !!kAeProj.headSig && kAeProj.sig === kAeProj.headSig,
        '工程检查器「所属项目」改用客户色块 + 固定母题（与详情页头同色同母题、20px），不再用首字头像',
        JSON.stringify({ cls: kAeProj && kAeProj.markClass, w: kAeProj && kAeProj.markW, h: kAeProj && kAeProj.markH, tone: kAeProj && kAeProj.tone, sameAsHead: !!(kAeProj && kAeProj.headSig && kAeProj.sig === kAeProj.headSig) }));
      const kScrollRel = () => js('(function(){var b=document.querySelector("#inspector .insp-body");if(b){b.scrollTop=b.scrollHeight;}return true;})()');
      await kScrollRel();
      await sleep(140);
      await shot('rc36-eng-insp-related-light.png');

      await apply({ page: 'detail', detailPath: p101, detailView: 'eng', detailSelected: kC4dKey });
      check(await kWaitRows(kC4dExp.length), 'C4D 工程检查器渲染相关产出', '期望 ' + kC4dExp.length + ' 条');
      const kC4dInfo = await kRelInfo();
      check(kCheckRows(kC4dInfo, kC4dExp, 'P101') &&
        kC4dInfo.rows.map(r => r.name).join(' | ') === 'CG镜头_待确认_<帧号> | 星河汽车_草稿_1080p.mp4 | CG镜头_重复确认_<帧号> | CG镜头_已确认_<帧号>' &&
        kC4dInfo.rows.map(r => r.status).join('/') === '//已交付/进行中' &&
        kC4dInfo.rows.filter(r => r.name === 'CG镜头_重复确认_<帧号>').length === 1 &&
        kC4dInfo.rows.filter(r => r.name === 'CG镜头_已确认_<帧号>').length === 1,
        'C4D 相关产出：序列帧 / 视频图标 + 状态（已交付 / 进行中 / 未标不显示）+ 手动关联草稿，重复确认序列合并为 1 条',
        JSON.stringify(kC4dInfo.rows.map(r => r.name + '|' + r.icLabel + '|' + r.status)));

      await apply({ page: 'detail', detailPath: p101, detailView: 'eng', detailSelected: kPrKey });
      await sleep(220);
      const kPrInfo = await kRelInfo();
      check(kPrInfo.present && kPrInfo.rows.length === 0 && kPrInfo.listCount === 0 && kPrInfo.emptyText === '暂无相关产出' &&
        kPrInfo.emptyHint === '到「产出」页把产出关联到这个工程后会出现在这里' && kPrInfo.hintText === '已确认关联' && kPrInfo.afterKv &&
        kPrExp.length === 0 && kAeExp.length > 0,
        '无关联产出的工程显示空状态「暂无相关产出」+ 关联提示', JSON.stringify({ e: kPrInfo.emptyText, h: kPrInfo.emptyHint }));
      await shot('rc36-eng-insp-related-empty-light.png');

      await apply({ page: 'detail', detailPath: p101, detailView: 'eng', detailSelected: kAeKey });
      check(await kWaitRows(kAeExp.length), '再次选中 AE 工程（同项目点击前）');
      const kFinalOutKey = fullIn(p101, rels.finalRel);
      /* RC36 F4：把窗口压到最小高度 720，使产出列表必然可滚动，再点最底部（最早修改）的终稿相关产出 */
      const kOrigSize = win.getContentSize();
      win.setContentSize(1280, 720);
      await sleep(340);
      check(await kClickRelRow(kFinalOutKey), '点击相关产出「星河汽车_VF_1080p.mp4」');
      check(await waitJs('window.__pst.pageName()==="detail" && window.__pst.detailSelectedKey()===null && window.__pst.outputSelectedKey()===' + JSON.stringify(kFinalOutKey) + ' && !!window.__pst.outputInspectorInfo() && window.__pst.outputInspectorInfo().title==="星河汽车_VF_1080p.mp4"', 10000),
        '点击相关产出：切到项目详情「产出」页签、选中该产出并打开产出检查器（复用现有选中逻辑）');
      await sleep(200);
      const kScrollInfo = await js('window.__pst.outputScrollInfo()');
      check(kScrollInfo.rowSel === kFinalOutKey && kScrollInfo.selectedTab === 'out' && kScrollInfo.rowVisible === true &&
        kScrollInfo.scrollHeight > kScrollInfo.clientHeight + 2 && kScrollInfo.scrollTop > 0 && kScrollInfo.rowCount >= 6 &&
        kScrollInfo.rowBg && kScrollInfo.rowBg !== 'rgba(0, 0, 0, 0)' && kScrollInfo.rowOutline !== 'none',
        '点击相关产出后目标产出行确实滚入可见区并选中高亮（滚动定位命中产出行而非页签）',
        JSON.stringify(kScrollInfo));
      win.setContentSize(kOrigSize[0], kOrigSize[1]);
      await sleep(380);
      const kClickState = await js('(function(){var el=document.getElementById("inspector");var tab=document.querySelector(".page-detail .secbar [data-dv=\\"out\\"]");var row=document.querySelector(".page-detail .orow[aria-selected=\\"true\\"]");var cat=document.querySelector(".page-detail [data-ocat].is-on");var q=document.querySelector(\'[data-q="detail"]\');return {tab:tab?tab.getAttribute("aria-selected"):"",rowSel:row?row.dataset.key:"",cat:cat?cat.dataset.ocat:"",outRows:document.querySelectorAll(".page-detail .orow").length,inspLabel:el?el.getAttribute("aria-label"):"",q:q?q.value:"",sel:window.__pst.outputSelectedKey(),detail:window.__pst.detailPathValue()};})()');
      const kClickOutInfo = await js('window.__pst.outputInspectorInfo()');
      const kClickProj = await js('window.__pst.inspProjInfo()');
      const kClickRel = await kRelInfo();
      check(kClickState.tab === 'true' && kClickState.rowSel === kFinalOutKey && kClickState.cat === 'all' && kClickState.q === '' &&
        kClickState.inspLabel === '产出检查器' && kClickState.sel === kFinalOutKey && normRel(kClickState.detail) === normRel(p101) &&
        !!kClickOutInfo && kClickOutInfo.title === '星河汽车_VF_1080p.mp4' && kClickOutInfo.sourceName === '品牌TVC' &&
        kClickRel.present === false,
        '点击后：产出页签选中、产出行选中、产出检查器打开；相关产出区块只在工程检查器出现', JSON.stringify(kClickState));
      check(!!kClickProj && kClickProj.hasMark && /insp-proj-mark/.test(kClickProj.markClass) && kClickProj.tone === kAeProj.tone && kClickProj.sig === kAeProj.sig &&
        kClickProj.sig === kClickProj.headSig && kClickProj.text === '台账标准' && kClickProj.markW === 20 && kClickProj.markH === 20,
        '产出检查器「所属项目」同为客户色块 + 固定母题（与详情页头 / 工程检查器一致，无首字头像）',
        JSON.stringify({ cls: kClickProj && kClickProj.markClass, tone: kClickProj && kClickProj.tone, sameAsHead: !!(kClickProj && kClickProj.sig === kClickProj.headSig) }));
      await shot('rc36-out-insp-proj-light.png');

      await apply({ ui: { theme: 'dark' } });
      check(await waitJs('window.__pst.appliedTheme()==="dark"', 5000), '切到深色主题校验检查器（暗色）');
      await apply({ page: 'detail', detailPath: p101, detailView: 'eng', detailSelected: kAeKey });
      check(await kWaitRows(kAeExp.length), '深色主题下 AE 工程相关产出就绪');
      const kDarkInfo = await kRelInfo();
      const kDarkProj = await js('window.__pst.inspProjInfo()');
      check(kCheckRows(kDarkInfo, kAeExp, 'P101') && !!kDarkProj && kDarkProj.hasMark && kDarkProj.sig === kDarkProj.headSig &&
        kDarkProj.sig === kAeProj.sig && !!kDarkProj.markBg && kDarkProj.markBg !== kAeProj.markBg && kDarkProj.markBg !== 'rgba(0, 0, 0, 0)' && kDarkProj.markBg !== 'transparent',
        '深色主题：所属项目色块换暗色底、母题不变；相关产出列表正常', JSON.stringify({ light: kAeProj.markBg, dark: kDarkProj.markBg }));
      await kScrollRel();
      await sleep(140);
      await shot('rc36-eng-insp-related-dark.png');
      check(await kClickRelRow(kFinalOutKey), '深色下点击相关产出');
      check(await waitJs('window.__pst.detailSelectedKey()===null && window.__pst.outputSelectedKey()===' + JSON.stringify(kFinalOutKey) + ' && !!window.__pst.outputInspectorInfo() && window.__pst.outputInspectorInfo().title==="星河汽车_VF_1080p.mp4"', 10000),
        '深色下点击相关产出进入产出检查器');
      await sleep(260);
      const kDarkOutProj = await js('window.__pst.inspProjInfo()');
      const kDarkOutRel = await kRelInfo();
      check(!!kDarkOutProj && kDarkOutProj.hasMark && /insp-proj-mark/.test(kDarkOutProj.markClass) && kDarkOutProj.sig === kAeProj.sig &&
        kDarkOutProj.markBg === kDarkProj.markBg && kDarkOutProj.markW === 20 && kDarkOutProj.markH === 20 &&
        kDarkOutProj.text === '台账标准' && kDarkOutRel.present === false,
        '深色主题产出检查器所属项目色块与工程检查器一致', JSON.stringify({ cls: kDarkOutProj && kDarkOutProj.markClass, bg: kDarkOutProj && kDarkOutProj.markBg }));
      await shot('rc36-out-insp-proj-dark.png');
      await apply({ ui: { theme: 'light' } });
      check(await waitJs('window.__pst.appliedTheme()==="light"', 5000), '恢复浅色主题');

      const kP102Outs = ((await detailOf(p102)) || {}).outputs || [];
      const kP102Exp = kExpRel(kP102Outs, rels.sAeRel);
      const kP102EngKey = fullIn(p102, rels.sAeRel);
      const kNormPath = x => String(x || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
      const kClickInspBtn = act => js('(function(){var b=document.querySelector(\'#inspector [data-act="' + act + '"]\');if(!b)return false;b.click();return true;})()');

      /* K5b. RC36 F5（修订）：相关产出加载失败 → 独立失败状态（错误信息 + 重试），与「暂无相关产出」空态区分；
         失败持续时点「重试」→ 加载后回到可重试的错误态（P2-1，不卡在「正在读取…」）；
         目录恢复后重试成功，且备注 / 台账监听重新登记（P3④） */
      const kDbgBeforeErr = await js('window.__pst.relatedOutsDebug()');
      const kP102Bak = p102 + '_tmp_fail';
      const kP102NormKey = kNormPath(p102);
      let kErrInfo = null;
      let kErrApplyThrown = '';
      let kErrDbg = null;
      let kErrDbg2 = null;
      let kErrRetryClickOk = false;
      let kErrRetryDone = false;
      let kErrRetryInfo = null;
      let kErrRetryDbg = null;
      let kErrRetryDbg2 = null;
      let kErrRetryInfo2 = null;
      try {
        fs.renameSync(p102, kP102Bak);
        try {
          kErrInfo = await js('(async function(){ try { await window.__pst.apply(' + JSON.stringify({ page: 'recent', select: kP102EngKey }) + '); } catch(e) {} var r=window.__pst.inspRelatedInfo(); for (var i=0;i<60 && !(r && r.uiState==="error"); i++){ await new Promise(function(res){ setTimeout(res, 25); }); r=window.__pst.inspRelatedInfo(); } return r; })()');
        } catch (e) { kErrApplyThrown = String(e && e.message || e); }
        kErrDbg = await js('window.__pst.relatedOutsDebug()');
        await shot('rc36-eng-insp-related-error-light.png');
        await sleep(620);
        kErrDbg2 = await js('window.__pst.relatedOutsDebug()');
        // P2-1：失败持续时点击「重试」→ 失败后必须回到可重试的错误态，不能永久停在「正在读取相关产出…」
        kErrRetryClickOk = await kClickInspBtn('retry-related-outs');
        kErrRetryDone = await waitJs('(function(){var d=window.__pst.relatedOutsDebug();var c=d.cache[' + JSON.stringify(kP102NormKey) + ']||{};var r=window.__pst.inspRelatedInfo();return d.fetches===' + (kErrDbg.fetches + 1) + ' && c.loading===false && !!r && r.uiState==="error" && !!r.hasRetry;})()', 10000);
        kErrRetryInfo = await kRelInfo();
        kErrRetryDbg = await js('window.__pst.relatedOutsDebug()');
        await sleep(500);
        kErrRetryInfo2 = await kRelInfo();
        kErrRetryDbg2 = await js('window.__pst.relatedOutsDebug()');
      } finally {
        try { fs.renameSync(kP102Bak, p102); } catch (e) {}
      }
      const kErrCache = kErrDbg.cache[kP102NormKey] || {};
      check(!kErrApplyThrown && !!kErrInfo && kErrInfo.present === true && kErrInfo.inspector === '工程检查器' && kErrInfo.uiState === 'error' &&
        kErrInfo.afterKv === true && kErrInfo.fieldLabel === '相关产出' && kErrInfo.hintText === '读取失败' &&
        kErrInfo.errorText.indexOf('读取相关产出失败') >= 0 && kErrInfo.errorText.indexOf('项目文件夹不存在') >= 0 &&
        kErrInfo.hasRetry === true && kErrInfo.retryAct === 'retry-related-outs' &&
        kErrInfo.emptyText === '' && kErrInfo.emptyHint === '' && kErrInfo.listCount === 0 && kErrInfo.rows.length === 0 &&
        kErrDbg.fetches === kDbgBeforeErr.fetches + 1 && kErrCache.loaded === false && kErrCache.ver === kErrDbg.ver && !!kErrCache.error &&
        kErrDbg.inspProj === kP102NormKey && kErrDbg.detailProj === kNormPath(p101),
        '相关产出读取失败显示失败状态（错误信息 + 重试按钮），不显示「暂无相关产出」空态',
        JSON.stringify({ state: kErrInfo && kErrInfo.uiState, err: kErrInfo && kErrInfo.errorText, retry: kErrInfo && kErrInfo.hasRetry, fetches: kErrDbg.fetches, thrown: kErrApplyThrown }));
      check(kErrDbg2.fetches === kErrDbg.fetches && (await kRelInfo()).uiState === 'error',
        '相关产出失败状态不自动循环重读（等待 620ms 请求数不变）', kErrDbg2.fetches + ' vs ' + kErrDbg.fetches);
      const kErrRetryCache = kErrRetryDbg.cache[kP102NormKey] || {};
      check(kErrRetryClickOk && kErrRetryDone && !!kErrRetryInfo && kErrRetryInfo.uiState === 'error' && kErrRetryInfo.loadingText === '' &&
        kErrRetryInfo.hintText === '读取失败' && kErrRetryInfo.errorText.indexOf('读取相关产出失败') >= 0 && kErrRetryInfo.errorText.indexOf('项目文件夹不存在') >= 0 &&
        kErrRetryInfo.hasRetry === true && kErrRetryInfo.emptyText === '' && kErrRetryInfo.rows.length === 0 &&
        kErrRetryDbg.fetches === kErrDbg.fetches + 1 && kErrRetryCache.loading === false && kErrRetryCache.loaded === false && !!kErrRetryCache.error && kErrRetryCache.ver === kErrRetryDbg.ver &&
        kErrRetryInfo2.uiState === 'error' && kErrRetryDbg2.fetches === kErrRetryDbg.fetches,
        '失败持续时点击「重试」：加载失败后回到可重试的错误态（不卡在「正在读取相关产出…」、不丢错误提示、不自动循环）',
        JSON.stringify({ click: kErrRetryClickOk, done: kErrRetryDone, state: kErrRetryInfo && kErrRetryInfo.uiState, loadingText: kErrRetryInfo && kErrRetryInfo.loadingText, err: kErrRetryInfo && kErrRetryInfo.errorText, fetches: kErrDbg.fetches + '->' + kErrRetryDbg.fetches, after: kErrRetryDbg2.fetches }));
      check(await kClickInspBtn('retry-related-outs'), '目录恢复后相关产出失败状态可点击「重试」');
      check(await kWaitRows(kP102Exp.length), '重试后相关产出加载成功', '期望 ' + kP102Exp.length + ' 条');
      const kRetryInfo = await kRelInfo();
      const kRetryDbg = await js('window.__pst.relatedOutsDebug()');
      const kRetryCache = kRetryDbg.cache[kP102NormKey] || {};
      check(kCheckRows(kRetryInfo, kP102Exp, 'P102') && kRetryInfo.uiState === 'ready' && kRetryInfo.hasRetry === false &&
        kRetryInfo.errorText === '' && kRetryInfo.hintText === '1 条 · 按修改时间' &&
        kRetryDbg.fetches === kErrRetryDbg.fetches + 1 && kRetryCache.loaded === true && kRetryCache.error === '' && kRetryCache.ver === kRetryDbg.ver,
        '重试后恢复：文件名 + 视频图标 + 已交付，错误提示消失且缓存回到当前数据版本',
        JSON.stringify({ state: kRetryInfo.uiState, rows: kRetryInfo.rows.map(r => r.name + '|' + r.status), fetches: kRetryDbg.fetches }));
      // P3④：目录临时不可用期间登记失败的 watcher，恢复后应自动重新登记（不能停留在「渲染层以为已监听」）
      const kWatchRecovered = await waitJs('(function(){var w=window.__pst.notesWatchInfo();return !!(w&&w.synced===true&&w.actual&&w.actual.some(function(p){return String(p).toLowerCase().indexOf(' + JSON.stringify(p102.toLowerCase()) + ')>=0;}));})()', 6000);
      const kWatchRecoveredInfo = await js('window.__pst.notesWatchInfo()');
      check(kWatchRecovered === true && kWatchRecoveredInfo.synced === true,
        '目录恢复后 P102 备注 / 台账监听重新登记成功（按主进程实际登记列表确认）', JSON.stringify(kWatchRecoveredInfo));

      /* K5c. RC36 F5/P2-1/P2-2 + P3⑤：已有旧结果时刷新失败 → 保留旧列表 + .ro-stale 过期提示 + 重试；
         失败持续时重试 → 过期提示保持、仍可重试；目录恢复后重试成功清除过期提示。
         触发方式：外部改 P101 备注 → 备注签名变化 → 全局递增数据版本（P2-2）→ 当前跨项目 P102 缓存被重读但读取失败。
         失败通过回归钩子 setRelatedOutsDebugFail 注入（不改磁盘、不改项目路径，保持最近改动选中项不丢），
         真实目录缺失路径已在 K5b 覆盖。 */
      const kNotesFileOf = proj => path.join(proj, '.project_notes.json');
      const kWriteProjNote = (proj, relVal, noteText) => {
        const f = kNotesFileOf(proj);
        let obj = null;
        try { obj = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { obj = null; }
        if (!obj || typeof obj !== 'object') obj = { version: 1, items: [] };
        if (!Array.isArray(obj.items)) obj.items = [];
        const wantRel = normRel(relVal);
        let it = obj.items.find(x => x && normRel(x.relPath) === wantRel);
        if (!it) { it = { relPath: String(relVal).split('/').join('\\'), kind: 'AE', star: '', note: '', updatedAt: '2026-12-10 09:00' }; obj.items.push(it); }
        it.note = noteText;
        fs.writeFileSync(f, JSON.stringify(obj, null, 2) + '\n', 'utf8');
      };
      const kStaleFailMsg = '测试注入：项目文件夹不存在';
      const kStaleNote1 = 'P101 外部备注（触发全局签名变化） ' + Date.now();
      const kPreStaleDbg = await js('window.__pst.relatedOutsDebug()');
      let kStaleSeen = false;
      let kStaleInfo = null;
      let kStaleDbg = null;
      let kStaleRetryClickOk = false;
      let kStaleRetryDone = false;
      let kStaleRetryInfo = null;
      let kStaleRetryInfo2 = null;
      let kStaleRetryDbg = null;
      let kStaleRetryDbg2 = null;
      try {
        await js('window.__pst.setRelatedOutsDebugFail(' + JSON.stringify(p102) + ',' + JSON.stringify(kStaleFailMsg) + ')');
        kWriteProjNote(p101, rels.aeRel, kStaleNote1);
        kStaleSeen = await waitJs('(function(){var r=window.__pst.inspRelatedInfo();var d=window.__pst.relatedOutsDebug();var c=d.cache[' + JSON.stringify(kP102NormKey) + ']||{};return !!(r&&r.uiState==="stale"&&c.loading===false&&c.loaded===true&&!!c.error&&d.ver>' + kPreStaleDbg.ver + ');})()', 12000);
        kStaleInfo = await kRelInfo();
        kStaleDbg = await js('window.__pst.relatedOutsDebug()');
        await shot('rc36-eng-insp-related-stale-light.png');
        kStaleRetryClickOk = await kClickInspBtn('retry-related-outs');
        kStaleRetryDone = await waitJs('(function(){var d=window.__pst.relatedOutsDebug();var c=d.cache[' + JSON.stringify(kP102NormKey) + ']||{};var r=window.__pst.inspRelatedInfo();return d.fetches===' + (kStaleDbg.fetches + 1) + ' && c.loading===false && !!r && r.uiState==="stale" && !!r.hasRetry;})()', 10000);
        kStaleRetryInfo = await kRelInfo();
        kStaleRetryDbg = await js('window.__pst.relatedOutsDebug()');
        await sleep(500);
        kStaleRetryInfo2 = await kRelInfo();
        kStaleRetryDbg2 = await js('window.__pst.relatedOutsDebug()');
      } finally {
        try { await js('window.__pst.setRelatedOutsDebugFail(' + JSON.stringify(p102) + ',"")'); } catch (e) {}
      }
      const kStaleCache = (kStaleDbg && kStaleDbg.cache[kP102NormKey]) || {};
      check(kStaleSeen && !!kStaleInfo && kCheckRows(kStaleInfo, kP102Exp, 'P102') &&
        kStaleInfo.uiState === 'stale' && kStaleInfo.hintText === '1 条 · 按修改时间' && kStaleInfo.errorText === '' &&
        kStaleInfo.staleText.indexOf('刷新失败') >= 0 && kStaleInfo.staleText.indexOf('项目文件夹不存在') >= 0 && kStaleInfo.staleText.indexOf('显示上次结果') >= 0 &&
        kStaleInfo.hasRetry === true && kStaleInfo.retryAct === 'retry-related-outs' && kStaleInfo.emptyText === '' && kStaleInfo.listCount === 1 && kStaleInfo.rows.length === 1 &&
        kStaleDbg.ver === kPreStaleDbg.ver + 1 && kStaleDbg.fetches === kPreStaleDbg.fetches + 1 &&
        kStaleCache.loading === false && kStaleCache.loaded === true && !!kStaleCache.error && kStaleCache.ver === kStaleDbg.ver &&
        kStaleDbg.inspProj === kP102NormKey && kStaleDbg.detailProj === kNormPath(p101),
        '已有旧结果时刷新失败：保留上次结果 + .ro-stale 过期提示 + 重试（备注签名变化 → 全局递增数据版本并重读）',
        JSON.stringify({ state: kStaleInfo && kStaleInfo.uiState, staleText: kStaleInfo && kStaleInfo.staleText, rows: kStaleInfo && kStaleInfo.rows.map(r => r.name + '|' + r.status), ver: kPreStaleDbg.ver + '->' + (kStaleDbg && kStaleDbg.ver), fetches: kPreStaleDbg.fetches + '->' + (kStaleDbg && kStaleDbg.fetches) }));
      check(kStaleRetryClickOk && kStaleRetryDone && !!kStaleRetryInfo && kStaleRetryInfo.uiState === 'stale' && kStaleRetryInfo.loadingText === '' && kStaleRetryInfo.errorText === '' &&
        kStaleRetryInfo.staleText.indexOf('刷新失败') >= 0 && kStaleRetryInfo.staleText.indexOf('显示上次结果') >= 0 && kStaleRetryInfo.hasRetry === true &&
        kCheckRows(kStaleRetryInfo, kP102Exp, 'P102') && kStaleRetryInfo.listCount === 1 &&
        kStaleRetryDbg.fetches === kStaleDbg.fetches + 1 && (kStaleRetryDbg.cache[kP102NormKey] || {}).loading === false && !!((kStaleRetryDbg.cache[kP102NormKey] || {}).error) &&
        kStaleRetryInfo2.uiState === 'stale' && kStaleRetryInfo2.hasRetry === true && kStaleRetryDbg2.fetches === kStaleRetryDbg.fetches && kStaleRetryDbg2.ver === kStaleRetryDbg.ver,
        '过期态失败持续时点击「重试」：旧列表与「刷新失败」过期提示保持并可重试（不丢提示、不卡在加载中、不自动循环）',
        JSON.stringify({ click: kStaleRetryClickOk, done: kStaleRetryDone, state: kStaleRetryInfo && kStaleRetryInfo.uiState, staleText: kStaleRetryInfo && kStaleRetryInfo.staleText, fetches: (kStaleDbg && kStaleDbg.fetches) + '->' + (kStaleRetryDbg && kStaleRetryDbg.fetches) }));
      check(await kClickInspBtn('retry-related-outs'), 'P102 目录恢复后过期态可点击「重试」');
      const kStaleAfterRows = await kWaitRows(kP102Exp.length);
      const kStaleAfterState = await waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.uiState==="ready"&&!r.hasRetry&&r.staleText===""&&r.hintText==="1 条 · 按修改时间");})()', 10000);
      const kStaleAfterInfo = await kRelInfo();
      const kStaleAfterDbg = await js('window.__pst.relatedOutsDebug()');
      const kStaleAfterCache = kStaleAfterDbg.cache[kP102NormKey] || {};
      const kStaleWatchOk = await waitJs('(function(){var w=window.__pst.notesWatchInfo();return !!(w&&w.synced===true&&w.actual&&w.actual.some(function(p){return String(p).toLowerCase().indexOf(' + JSON.stringify(p102.toLowerCase()) + ')>=0;}));})()', 6000);
      check(kStaleAfterRows && kStaleAfterState && kCheckRows(kStaleAfterInfo, kP102Exp, 'P102') && kStaleAfterInfo.uiState === 'ready' && kStaleAfterInfo.hasRetry === false &&
        kStaleAfterInfo.staleText === '' && kStaleAfterInfo.errorText === '' && kStaleAfterInfo.hintText === '1 条 · 按修改时间' &&
        kStaleAfterDbg.fetches === kStaleRetryDbg.fetches + 1 && kStaleAfterCache.loading === false && kStaleAfterCache.loaded === true && kStaleAfterCache.error === '' && kStaleAfterCache.ver === kStaleAfterDbg.ver &&
        kStaleWatchOk === true,
        '目录恢复后重试成功：过期提示消失、相关产出恢复「已交付」，备注监听重新登记',
        JSON.stringify({ state: kStaleAfterInfo.uiState, rows: kStaleAfterInfo.rows.map(r => r.name + '|' + r.status), fetches: kStaleAfterDbg.fetches, ver: kStaleAfterDbg.ver }));
      await apply({ page: 'recent', select: fullIn(p102, rels.sAeRel) });
      check(await waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.present&&r.inspector==="工程检查器"&&r.rows&&r.rows.length===' + kP102Exp.length + ');})()', 10000),
        '最近改动选中 P102 工程：跨项目懒加载相关产出', '期望 ' + kP102Exp.length + ' 条');
      const kRecInfo = await kRelInfo();
      const kRecProj = await js('window.__pst.inspProjInfo()');
      check(kP102Exp.length === 1 && kP102Exp[0].name === '品牌片头_1220.mp4' && kCheckRows(kRecInfo, kP102Exp, 'P102') &&
        kRecInfo.hintText === '1 条 · 按修改时间' && kRecInfo.afterKv && kRecInfo.inBody,
        '跨项目（最近改动）工程检查器同样显示相关产出：文件名 + 视频图标 + 已交付状态',
        JSON.stringify(kRecInfo.rows.map(r => r.name + '|' + r.icLabel + '|' + r.status)));
      check(!!kRecProj && kRecProj.hasMark && /insp-proj-mark/.test(kRecProj.markClass) && kRecProj.hasMotif &&
        kRecProj.markW === 20 && kRecProj.markH === 20 && kRecProj.text === '台账简洁' && kRecProj.hasNameSpan &&
        kRecProj.insideHead && kRecProj.visible && !!kRecProj.rowSig && kRecProj.sig === kRecProj.rowSig,
        '最近改动工程检查器「所属项目」色块与列表行同色同母题', JSON.stringify({ cls: kRecProj && kRecProj.markClass, row: !!(kRecProj && kRecProj.rowSig) }));
      await shot('rc36-recent-p102-related-light.png');
      const kP102OutKey = kP102Exp[0].key;
      check(await js('(function(){var b=document.querySelector("#inspector .ro-row");if(!b)return false;b.click();return true;})()'), '点击跨项目相关产出条目');
      check(await waitJs('window.__pst.pageName()==="detail" && window.__pst.detailSelectedKey()===null && window.__pst.outputSelectedKey()===' + JSON.stringify(kP102OutKey) + ' && !!window.__pst.outputInspectorInfo() && window.__pst.outputInspectorInfo().title==="品牌片头_1220.mp4"', 12000),
        '点击后切到所属项目 P102 详情「产出」页签并选中该产出');
      await sleep(320);
      const kCrossState = await js('(function(){var tab=document.querySelector(".page-detail .secbar [data-dv=\\"out\\"]");var row=document.querySelector(".page-detail .orow[aria-selected=\\"true\\"]");var cat=document.querySelector(".page-detail [data-ocat].is-on");return {tab:tab?tab.getAttribute("aria-selected"):"",rowSel:row?row.dataset.key:"",cat:cat?cat.dataset.ocat:"",outRows:document.querySelectorAll(".page-detail .orow").length,sel:window.__pst.outputSelectedKey(),detail:window.__pst.detailPathValue(),engSel:window.__pst.detailSelectedKey()};})()');
      const kCrossOut = await js('window.__pst.outputInspectorInfo()');
      const kCrossProj = await js('window.__pst.inspProjInfo()');
      check(normRel(kCrossState.detail) === normRel(p102) && kCrossState.tab === 'true' && kCrossState.rowSel === kP102OutKey && kCrossState.cat === 'all' &&
        kCrossState.outRows === 1 && kCrossState.sel === kP102OutKey && kCrossState.engSel === null &&
        !!kCrossOut && kCrossOut.title === '品牌片头_1220.mp4' && kCrossOut.sourceName === '品牌片头' && kCrossOut.sourceMode === '自动关联' && kCrossOut.statusValue === 'delivered',
        '跨项目点击：详情切到 P102、产出页签选中该产出并打开产出检查器', JSON.stringify(kCrossState));
      check(!!kCrossProj && kCrossProj.hasMark && /insp-proj-mark/.test(kCrossProj.markClass) && kCrossProj.text === '台账简洁' &&
        kCrossProj.markW === 20 && kCrossProj.markH === 20 && kCrossProj.sig === kCrossProj.headSig && kCrossProj.sig === kRecProj.sig,
        '跨项目打开后产出检查器「所属项目」与 P102 页头 / 最近改动行同色同母题', JSON.stringify({ cls: kCrossProj && kCrossProj.markClass }));
      await shot('rc36-cross-open-output-light.png');

      const kD101 = await detailOf(p101);
      const kEngCount101 = ((kD101 && kD101.eng) || []).length;
      await apply({ page: 'all', wallMode: 'list' });
      const kAllList = await js('window.__pst.projectListOutInfo()');
      const kRow101 = kAllList.rows.filter(r => r.text.indexOf('台账标准') >= 0)[0] || null;
      check(kAllList.rows.length === 2 && kAllList.textHits === 0 && kAllList.badgeHits === 0 &&
        kAllList.cards.every(c => !/产出/.test(c.meta)) && !!kRow101 && kRow101.num === String(kEngCount101) && kEngCount101 === 4 &&
        (kAllList.cards.length === 0 || kAllList.cards.every(c => /工程/.test(c.meta))),
        '工程列表行 / 卡片不加产出数量标记（仍只显示工程数）',
        JSON.stringify({ rows: kAllList.rows.map(r => r.num + ':' + r.text.slice(0, 24)), hits: kAllList.textHits, badges: kAllList.badgeHits, cards: kAllList.cards.length }));
      await apply({ page: 'recent' });
      const kRecList = await js('window.__pst.projectListOutInfo()');
      check(kRecList.recentCount > 0 && kRecList.recentTextHits === 0 && kRecList.recentBadgeHits === 0,
        '最近改动列表行不加产出数量标记', kRecList.recentCount + ' 行');

      /* K8. RC36 F3：相关产出缓存按「项目路径 + 数据版本」稳定命中 —— 同项目切换选中项不重复读取项目详情 */
      const kRecentItems = [];
      for (const g of await js('window.__pst.stateRecent()')) for (const it of g.items) kRecentItems.push(it);
      const kP101AeRecent = kRecentItems.filter(it => it.projId === 'P101' && normRel(it.relPath) === normRel(rels.aeRel))[0] || null;
      const kP101C4dRecent = kRecentItems.filter(it => it.projId === 'P101' && normRel(it.relPath) === normRel(rels.c4dRel))[0] || null;
      check(!!kP101AeRecent && !!kP101C4dRecent && kP101AeRecent.key !== kP101C4dRecent.key,
        '最近改动包含 P101 的多个工程（可切换同一项目选中项）', JSON.stringify({ ae: kP101AeRecent && kP101AeRecent.key, c4d: kP101C4dRecent && kP101C4dRecent.key }));
      await apply({ page: 'detail', detailPath: p102, detailView: 'eng', detailSelected: kP102EngKey });
      check(await waitJs('window.__pst.pageName()==="detail" && window.__pst.detailPathValue()===' + JSON.stringify(p102) + '', 8000),
        '缓存稳定性测试：详情切到 P102（P101 走跨项目缓存）');
      await apply({ page: 'recent', select: kP101AeRecent.key });
      check(await waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.present&&r.inspector==="工程检查器"&&r.rows&&r.rows.length===' + kAeExp.length + ');})()', 10000),
        '跨项目选中 P101 AE 工程：相关产出就绪', '期望 ' + kAeExp.length + ' 条');
      const kDbg1 = await js('window.__pst.relatedOutsDebug()');
      const kAeRecInfo = await kRelInfo();
      check(kDbg1.page === 'recent' && kDbg1.detailProj === kNormPath(p102) && kDbg1.inspProj === kNormPath(p101) &&
        kCheckRows(kAeRecInfo, kAeExp, 'P101') &&
        (kDbg1.cache[kNormPath(p101)] || {}).loaded === true && (kDbg1.cache[kNormPath(p101)] || {}).ver === kDbg1.ver,
        '跨项目选中 P101 工程：相关产出走项目缓存（已读且版本 = 当前数据版本）',
        JSON.stringify({ fetches: kDbg1.fetches, ver: kDbg1.ver, cache: kDbg1.cache[kNormPath(p101)] }));
      await apply({ page: 'recent', select: kP101C4dRecent.key });
      check(await waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.present&&r.inspector==="工程检查器"&&r.rows&&r.rows.length===' + kC4dExp.length + ');})()', 10000),
        '同项目切换选中项到 P101 C4D 工程：相关产出就绪', '期望 ' + kC4dExp.length + ' 条');
      const kDbg2 = await js('window.__pst.relatedOutsDebug()');
      const kC4dRecInfo = await kRelInfo();
      check(kDbg2.fetches === kDbg1.fetches && kDbg2.inspProj === kNormPath(p101) && kCheckRows(kC4dRecInfo, kC4dExp, 'P101'),
        '同项目切换选中项命中缓存：不重复读取项目详情（请求数不变），列表按新工程重算',
        JSON.stringify({ before: kDbg1.fetches, after: kDbg2.fetches, rows: kC4dRecInfo.rows.map(r => r.name) }));
      await apply({ page: 'recent', select: kP101AeRecent.key });
      check(await waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.present&&r.inspector==="工程检查器"&&r.rows&&r.rows.length===' + kAeExp.length + ');})()', 10000),
        '同项目切回 P101 AE 工程：相关产出就绪');
      const kDbg3 = await js('window.__pst.relatedOutsDebug()');
      check(kDbg3.fetches === kDbg2.fetches && kCheckRows(await kRelInfo(), kAeExp, 'P101'),
        '同项目多次切换始终复用缓存（无额外项目详情读取）', JSON.stringify({ before: kDbg2.fetches, after: kDbg3.fetches }));

      /* K9. RC36 F2：外部台账变化（notes:changed）→ 只失效被改项目的跨项目相关产出缓存并自动重读当前检查器工程 */
      await apply({ page: 'detail', detailPath: p101, detailView: 'eng', detailSelected: kAeKey });
      check(await waitJs('window.__pst.pageName()==="detail" && window.__pst.detailPathValue()===' + JSON.stringify(p101) + '', 8000),
        '外部刷新测试：当前详情为 P101（被外部修改的是另一个项目 P102）');
      await apply({ page: 'recent', select: null });
      await sleep(140);
      await apply({ page: 'recent', select: kP102EngKey });
      check(await waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.present&&r.inspector==="工程检查器"&&r.rows&&r.rows.length===1&&r.rows[0].status==="已交付");})()', 10000),
        '最近改动选中 P102 工程（跨项目）：相关产出显示「已交付」');
      await sleep(420); // 等待渲染层把 P102 登记为备注 / 台账监听项目
      const kWatchKey = await js('window.__pst.watchedNotes()');
      const kWatchActualOk = await waitJs('(function(){var w=window.__pst.notesWatchInfo();return !!(w&&w.synced===true&&w.actual&&w.actual.some(function(p){return String(p).toLowerCase().indexOf(' + JSON.stringify(p102.toLowerCase()) + ')>=0;}));})()', 6000);
      check(String(kWatchKey).toLowerCase().indexOf(p102.toLowerCase()) >= 0 && kWatchActualOk === true,
        'P102 已登记备注 / 台账监听（最近改动跨项目选中工程，主进程实际登记列表确认）', JSON.stringify({ key: kWatchKey, info: await js('window.__pst.notesWatchInfo()') }));
      const kDbgExt0 = await js('window.__pst.relatedOutsDebug()');
      const kExtNow = Date.now();
      fs.appendFileSync(ledgerFileOf(p102), JSON.stringify({
        v: 1, id: 'ext-update-' + kExtNow, at: kExtNow, type: 'update', host: 'desktop',
        targetId: ids.sOutId, patch: { status: 'final' }
      }) + '\n', 'utf8');
      const kExtOk = await waitJs('(function(){var r=window.__pst.inspRelatedInfo();return !!(r&&r.present&&r.rows&&r.rows.length===1&&r.rows[0].name==="品牌片头_1220.mp4"&&r.rows[0].status==="定稿");})()', 12000);
      const kExtInfo = await kRelInfo();
      const kExtDbg = await js('window.__pst.relatedOutsDebug()');
      const kExtFinalExp = [Object.assign({}, kP102Exp[0], { status: 'final' })];
      check(kExtOk && kCheckRows(kExtInfo, kExtFinalExp, 'P102') &&
        kExtInfo.hintText === '1 条 · 按修改时间' && kExtInfo.uiState === 'ready' && kExtInfo.rows[0].key === kP102OutKey &&
        /st-final/.test(kExtInfo.rows[0].statusClass) &&
        kExtDbg.detailProj === kNormPath(p101) && kExtDbg.inspProj === kNormPath(p102) &&
        kExtDbg.fetches === kDbgExt0.fetches + 1 && (kExtDbg.cache[kNormPath(p102)] || {}).ver === kExtDbg.ver &&
        (kExtDbg.cache[kNormPath(p101)] || {}).ver === kExtDbg.ver,
        '外部台账变更后自动失效 P102 缓存并重读 1 次（P101 缓存保持有效），相关产出状态更新为「定稿」',
        JSON.stringify({ rows: kExtInfo.rows.map(r => r.name + '|' + r.status), fetches: kDbgExt0.fetches + '->' + kExtDbg.fetches, p102Ver: (kExtDbg.cache[kNormPath(p102)] || {}).ver, p101Ver: (kExtDbg.cache[kNormPath(p101)] || {}).ver, ver: kExtDbg.ver }));
      await sleep(600);
      const kExtDbgStable = await js('window.__pst.relatedOutsDebug()');
      check(kExtDbgStable.fetches === kExtDbg.fetches && kExtDbgStable.ver === kExtDbg.ver,
        '外部刷新完成后缓存保持稳定（无重复读取 / 版本不再变动）', JSON.stringify({ fetches: kExtDbgStable.fetches, ver: kExtDbgStable.ver }));

      /* K9b. RC36 P2-2：备注签名与台账 / 产出同时变化 → 全局递增数据版本 + 定向失效被改项目并重读（不再因签名变化跳过），
         且刷新 / 重读过程中保留正在输入的备注草稿 */
      const kCombNote = 'P102 同时外部备注 ' + Date.now();
      const kDraftBase = (await js('window.__pst.noteEditor()')).saved;
      const kCombDraft = '我的未保存草稿（相关产出重读中保留） ' + Date.now();
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(kCombDraft) + ';t.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      const kDbgBeforeComb = await js('window.__pst.relatedOutsDebug()');
      const kCombNow = Date.now();
      kWriteProjNote(p102, rels.sAeRel, kCombNote);
      fs.appendFileSync(ledgerFileOf(p102), JSON.stringify({
        v: 1, id: 'ext-comb-' + kCombNow, at: kCombNow, type: 'update', host: 'desktop',
        targetId: ids.sOutId, patch: { status: 'in_progress' }
      }) + '\n', 'utf8');
      const kCombDone = await waitJs('(function(){var r=window.__pst.inspRelatedInfo();var d=window.__pst.relatedOutsDebug();var c=d.cache[' + JSON.stringify(kP102NormKey) + ']||{};return !!(r&&r.uiState==="ready"&&r.rows&&r.rows.length===1&&r.rows[0].status==="进行中"&&c.loading===false&&c.loaded===true&&c.error===""&&c.ver===d.ver);})()', 15000);
      await sleep(520);
      const kCombInfo = await kRelInfo();
      const kCombDbg = await js('window.__pst.relatedOutsDebug()');
      const kCombEd = await js('window.__pst.noteEditor()');
      const kCombRecentItems = [];
      for (const g of await js('window.__pst.stateRecent()')) for (const it of (g.items || [])) kCombRecentItems.push(it);
      const kCombRecent = kCombRecentItems.filter(it => it.key === kP102EngKey)[0] || null;
      const kCombExp = [Object.assign({}, kP102Exp[0], { status: 'in_progress' })];
      check(kCombDone && kCheckRows(kCombInfo, kCombExp, 'P102') && /st-in_progress/.test(kCombInfo.rows[0].statusClass) &&
        kCombInfo.hintText === '1 条 · 按修改时间' && kCombInfo.uiState === 'ready' &&
        kCombDbg.ver === kDbgBeforeComb.ver + 1 && kCombDbg.fetches === kDbgBeforeComb.fetches + 1 &&
        (kCombDbg.cache[kP102NormKey] || {}).ver === kCombDbg.ver && (kCombDbg.cache[kP102NormKey] || {}).dirty === false &&
        !!kCombRecent && kCombRecent.note === kCombNote &&
        kCombDbg.inspProj === kP102NormKey && kCombDbg.detailProj === kNormPath(p101),
        '备注签名与台账同时变化：全局递增数据版本 + 定向失效 P102 并重读，相关产出更新为「进行中」',
        JSON.stringify({ rows: kCombInfo.rows.map(r => r.name + '|' + r.status), ver: kDbgBeforeComb.ver + '->' + kCombDbg.ver, fetches: kDbgBeforeComb.fetches + '->' + kCombDbg.fetches, note: kCombRecent && kCombRecent.note }));
      check(!!kCombEd && kCombEd.value === kCombDraft && kCombEd.saved === kDraftBase && kCombEd.value !== kCombEd.saved,
        '相关产出失效重读 + 备注同时外部更新时：正在输入的备注草稿保留（未保存状态仍在）',
        JSON.stringify({ value: kCombEd && kCombEd.value, saved: kCombEd && kCombEd.saved, base: kDraftBase }));
      const kCombStable = await js('window.__pst.relatedOutsDebug()');
      check(kCombStable.fetches === kCombDbg.fetches && kCombStable.ver === kCombDbg.ver,
        '同批变化完成后缓存稳定（不重复读取 / 版本不再变动）', JSON.stringify({ fetches: kCombStable.fetches, ver: kCombStable.ver }));

      /* K10. RC36 P3①：读取进行中收到外部失效 → 标记 dirty，完成后自动再读一次，最终得到最新状态 */
      await js('window.__pst.setRelatedOutsDebugDelay(800)');
      const kRace0 = await js('window.__pst.relatedOutsDebug()');
      const kRaceNow1 = Date.now();
      fs.appendFileSync(ledgerFileOf(p102), JSON.stringify({
        v: 1, id: 'ext-race1-' + kRaceNow1, at: kRaceNow1, type: 'update', host: 'desktop',
        targetId: ids.sOutId, patch: { status: 'final' }
      }) + '\n', 'utf8');
      const kRaceLoading = await waitJs('(function(){var d=window.__pst.relatedOutsDebug();var c=d.cache[' + JSON.stringify(kP102NormKey) + ']||{};return d.fetches===' + (kRace0.fetches + 1) + ' && c.loading===true;})()', 10000);
      const kRaceNow2 = Date.now();
      fs.appendFileSync(ledgerFileOf(p102), JSON.stringify({
        v: 1, id: 'ext-race2-' + kRaceNow2, at: kRaceNow2, type: 'update', host: 'desktop',
        targetId: ids.sOutId, patch: { status: 'delivered' }
      }) + '\n', 'utf8');
      const kRaceDone = await waitJs('(function(){var r=window.__pst.inspRelatedInfo();var d=window.__pst.relatedOutsDebug();var c=d.cache[' + JSON.stringify(kP102NormKey) + ']||{};return !!(r&&r.uiState==="ready"&&r.rows&&r.rows.length===1&&r.rows[0].status==="已交付"&&c.loading===false&&c.loaded===true&&c.error===""&&c.ver===d.ver);})()', 25000);
      const kRaceInfo = await kRelInfo();
      const kRaceDbg = await js('window.__pst.relatedOutsDebug()');
      await js('window.__pst.setRelatedOutsDebugDelay(0)');
      await sleep(700);
      const kRaceDbg2 = await js('window.__pst.relatedOutsDebug()');
      check(kRaceLoading && kRaceDone && kCheckRows(kRaceInfo, [Object.assign({}, kP102Exp[0], { status: 'delivered' })], 'P102') &&
        kRaceDbg.fetches === kRace0.fetches + 2 && kRaceDbg.ver === kRace0.ver &&
        (kRaceDbg.cache[kP102NormKey] || {}).ver === kRaceDbg.ver && (kRaceDbg.cache[kP102NormKey] || {}).loading === false && (kRaceDbg.cache[kP102NormKey] || {}).dirty === false &&
        kRaceDbg2.fetches === kRaceDbg.fetches && kRaceDbg2.ver === kRaceDbg.ver,
        '读取进行中收到外部失效：完成后自动重读一次并得到最新「已交付」（不把脏缓存当最新、不卡在加载中、无多余重读）',
        JSON.stringify({ loading: kRaceLoading, done: kRaceDone, rows: kRaceInfo.rows.map(r => r.name + '|' + r.status), fetches: kRace0.fetches + '->' + kRaceDbg.fetches, ver: kRaceDbg.ver }));

      /* ================================================================
         RC39 Step 4：最近改动页「最近产出」跨项目汇总 / 首屏快照 / 操作权限 / 分组搜索 / 视图切换
         ================================================================ */
      const waitCfgS4 = async (fn, ms) => {
        const end = Date.now() + (ms || 5000);
        while (Date.now() < end) { try { if (fn()) return true; } catch (e) {} await sleep(100); }
        return false;
      };
      const cfgS4 = () => { try { return ctx.readConfig() || {}; } catch (e) { return {}; } };
      const s4Fresh = { rv: await js('window.__pst.recentViewMode()'), cfg: cfgS4().recentView || '' };
      check(s4Fresh.rv === 'changes' && s4Fresh.cfg === '',
        '最近产出视图默认「最近改动」（旧配置未设置 recentView 时不改变原行为）', JSON.stringify(s4Fresh));

      const s4Now = Date.now();
      const s4AudioRel = '06_EXPORT输出成片/01_DRAFT草稿版/星河汽车_配音_V01.wav';
      const s4ImageRel = '06_EXPORT输出成片/04_POSTER封面/星河汽车_封面_1080p.png';
      const s4OldRel = '06_EXPORT输出成片/01_DRAFT草稿版/星河汽车_旧版混剪.mp4';
      const s4AudioFull = fullIn(p101, s4AudioRel);
      const s4ImageFull = fullIn(p101, s4ImageRel);
      const s4OldFull = fullIn(p101, s4OldRel);
      const s4Yest = new Date(s4Now); s4Yest.setDate(s4Yest.getDate() - 1); s4Yest.setHours(12, 0, 0, 0);
      const s4Older = new Date(s4Now); s4Older.setDate(s4Older.getDate() - 10); s4Older.setHours(12, 0, 0, 0);
      fs.mkdirSync(path.dirname(s4AudioFull), { recursive: true });
      fs.writeFileSync(s4AudioFull, Buffer.alloc(320, 0x57)); fs.utimesSync(s4AudioFull, new Date(s4Now), new Date(s4Now));
      fs.mkdirSync(path.dirname(s4ImageFull), { recursive: true });
      fs.writeFileSync(s4ImageFull, Buffer.alloc(420, 0x49)); fs.utimesSync(s4ImageFull, s4Yest, s4Yest);
      fs.writeFileSync(s4OldFull, Buffer.alloc(520, 0x56)); fs.utimesSync(s4OldFull, s4Older, s4Older);

      /* 1) 首屏快路径（仅缓存项目清单 + 已确认台账，不扫盘） */
      const s4t0 = Date.now();
      const s4Fast = await apiCall('window.api.getRecentOutputs({})');
      const s4FastMs = Date.now() - s4t0;
      const s4FastNames = ((s4Fast && s4Fast.rows) || []).map(r => r.fileName);
      check(!!s4Fast && s4Fast.ok === true && s4Fast.partial === true && s4Fast.scanning === true && s4Fast.rows.length > 0 &&
        s4Fast.rows.every(r => !!r.projId && !!r.projName && !!r.projPath) &&
        s4Fast.rows.some(r => r.fileName === '星河汽车_VF_1080p.mp4' && r.projId === 'P101') &&
        s4Fast.rows.some(r => r.fileName === '品牌片头_1220.mp4' && r.projId === 'P102') &&
        s4Fast.rows.some(r => r.fileName === '已删除产出.mp4' && r.missing === true && r.exists === false) &&
        s4FastNames.indexOf('星河汽车_配音_V01.wav') < 0 && s4FastNames.indexOf('星河汽车_封面_1080p.png') < 0 && s4FastNames.indexOf('星河汽车_旧版混剪.mp4') < 0,
        '最近产出首屏快照（仅已确认台账）：partial/scanning 标记、跨项目含缺失行、不含尚未扫描到的纯文件产出',
        JSON.stringify({ ms: s4FastMs, count: s4Fast && s4Fast.rows && s4Fast.rows.length, partial: s4Fast && s4Fast.partial, scanning: s4Fast && s4Fast.scanning, hasNewFiles: s4FastNames.indexOf('星河汽车_配音_V01.wav') >= 0 }));

      /* 2) 最近改动视图默认 + 点击切到最近产出（写入配置） */
      await apply({ page: 'recent', recentView: 'changes', query: '' });
      const s4ChDom0 = await js('window.__pst.recentOutputsDom()');
      check(!!s4ChDom0 && s4ChDom0.viewSwitch.length === 2 && s4ChDom0.viewSwitch[0].pressed === true && s4ChDom0.viewSwitch[0].text === '最近改动' &&
        s4ChDom0.viewSwitch[1].text === '最近产出' && s4ChDom0.viewSwitchCentered === true &&
        (await js('!!document.querySelector(".page[data-page=\\"recent\\"] .recent-toolbar") && !document.querySelector(".page[data-page=\\"recent\\"] .recent-outputs-toolbar")')) === true &&
        (await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length')) > 0,
        '最近改动视图：页内居中胶囊「最近改动 | 最近产出」，原工具栏与最近改动列表保留',
        JSON.stringify({ sw: s4ChDom0 && s4ChDom0.viewSwitch, centered: s4ChDom0 && s4ChDom0.viewSwitchCentered }));
      const s4ClickOut = await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="outputs"]');
      const s4OutReady = await waitJs('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return !!(i&&i.loaded&&!i.loading&&!i.partial&&!i.scanning&&d&&d.rowCount>0);})()', 25000);
      const s4CfgOut = await waitCfgS4(() => cfgS4().recentView === 'outputs');
      check(s4ClickOut && s4OutReady && s4CfgOut && (await js('window.__pst.recentViewMode()')) === 'outputs',
        '点击「最近产出」：切换并异步加载完整扫描结果，写入 config.recentView=outputs',
        JSON.stringify({ hit: s4ClickOut, ready: s4OutReady, cfg: cfgS4().recentView }));

      const s4Dom1 = await js('window.__pst.recentOutputsDom()');
      const s4Info1 = await js('window.__pst.recentOutputsInfo()');
      check(!!s4Dom1 && s4Dom1.title === '最近动态' && s4Dom1.viewSwitch[1].pressed === true && s4Dom1.viewSwitch[0].pressed === false &&
        s4Dom1.viewSwitchCentered === true && s4Dom1.groupControlCount === 1 && s4Dom1.typeBtns.length === 6 &&
        s4Dom1.toolbarOverflow === false &&
        (await js('!!document.querySelector(".page[data-page=\\"recent\\"] .recent-outputs-toolbar") && !document.querySelector(".page[data-page=\\"recent\\"] .recent-toolbar") && !document.querySelector(".page[data-page=\\"recent\\"] #inspector")')) === true,
        '最近产出视图：胶囊选中「最近产出」、6 类筛选 + 搜索、无旧工具栏 / 检查器、无横向溢出',
        JSON.stringify({ sw: s4Dom1 && s4Dom1.viewSwitch, types: s4Dom1 && s4Dom1.typeBtns.map(b => b.text), grp: s4Dom1 && s4Dom1.groupControlCount, overflow: s4Dom1 && s4Dom1.toolbarOverflow }));
      await shot('rc39-step4-recent-outputs-ledger.png');

      /* 3) 跨项目 / 去重 / 分类 / 元数据 */
      const s4ByName = {};
      s4Info1.rows.forEach(r => { if (!s4ByName[r.fileName]) s4ByName[r.fileName] = []; s4ByName[r.fileName].push(r); });
      const s4One = name => (s4ByName[name] || [])[0] || null;
      const s4FinalRow = s4One('星河汽车_VF_1080p.mp4');
      const s4DupFileRow = s4One('星河汽车_重复确认_1080p.mp4');
      const s4CgRow = s4One('CG镜头_已确认_<帧号>');
      const s4DupCgRow = s4One('CG镜头_重复确认_<帧号>');
      const s4BrandRow = s4One('品牌片头_1220.mp4');
      const s4AudioRow = s4One('星河汽车_配音_V01.wav');
      const s4ImageRow = s4One('星河汽车_封面_1080p.png');
      const s4OldRow = s4One('星河汽车_旧版混剪.mp4');
      const s4ManualRow = s4One('手动画外小样.mp4');
      const s4MissRow = s4One('已删除产出.mp4');
      const s4DraftRow = s4One('星河汽车_草稿_1080p.mp4');
      const s4Keys = s4Info1.rows.map(r => r.key);
      const s4Sorted = s4Info1.rows.every((r, i, arr) => i === 0 || (Number(arr[i - 1].mtimeMs) || 0) >= (Number(r.mtimeMs) || 0));
      const s4Projs = Array.from(new Set(s4Info1.rows.map(r => r.projId))).sort();
      const s4Cnt = s4Info1.counts;
      const s4TypeSum = (s4Cnt.video || 0) + (s4Cnt.image || 0) + (s4Cnt.audio || 0) + (s4Cnt.sequence || 0) + (s4Cnt.other || 0);
      check(!!s4FinalRow && !!s4BrandRow && s4Projs.join(',') === 'P101,P102' &&
        !s4Info1.rows.some(r => r.fileName === '杂项输出.mp4' || /非标准/.test(r.projName)) &&
        s4Info1.rows.every(r => !/\.(aep|c4d|prproj|blend)$/i.test(r.fileName)) &&
        s4Info1.rows.every(r => ['video','image','audio','sequence'].indexOf(r.typeKey) >= 0) &&
        s4Info1.rows.every(r => !!r.projId && !!r.projName && !!r.projPath) &&
        new Set(s4Keys).size === s4Keys.length && s4Sorted && s4Cnt.all === s4Info1.count && s4TypeSum === s4Info1.count &&
        s4Cnt.video >= 1 && s4Cnt.image >= 1 && s4Cnt.audio >= 1 && s4Cnt.sequence >= 1,
        '最近产出跨项目汇总（仅标准项目 P101/P102、仅产出类型、唯一键、按 mtime 倒序、类型计数合计一致）',
        JSON.stringify({ projs: s4Projs, count: s4Info1.count, counts: s4Cnt, sorted: s4Sorted, unique: new Set(s4Keys).size === s4Keys.length }));
      check((s4ByName['星河汽车_VF_1080p.mp4'] || []).length === 1 && !!s4FinalRow && s4FinalRow.projId === 'P101' &&
        s4FinalRow.statusLabel === '定稿' && s4FinalRow.note === '外部追加台账备注' && /品牌TVC/.test(s4FinalRow.sourceLabel) &&
        (s4ByName['星河汽车_重复确认_1080p.mp4'] || []).length === 1 && !!s4DupFileRow && s4DupFileRow.projId === 'P101' &&
        s4DupFileRow.statusLabel === '已交付' && s4DupFileRow.linkedBy === 'manual' && s4DupFileRow.note === dupPathNote && /品牌TVC/.test(s4DupFileRow.sourceLabel),
        '重复确认文件 / 台账与扫描合并去重为 1 行（保留最新状态、备注、来源与手动关联）',
        JSON.stringify({ final: s4FinalRow && { st: s4FinalRow.statusLabel, note: s4FinalRow.note, src: s4FinalRow.sourceLabel }, dup: s4DupFileRow && { st: s4DupFileRow.statusLabel, note: s4DupFileRow.note, src: s4DupFileRow.sourceLabel, lb: s4DupFileRow.linkedBy } }));
      check(!!s4CgRow && s4CgRow.projId === 'P101' && s4CgRow.kind === 'sequence' && s4CgRow.typeKey === 'sequence' && s4CgRow.frameCount === 3 &&
        s4CgRow.statusLabel === '进行中' && /车漆灯光/.test(s4CgRow.sourceLabel) &&
        (s4ByName['CG镜头_已确认_<帧号>'] || []).length === 1 &&
        !!s4DupCgRow && s4DupCgRow.kind === 'sequence' && s4DupCgRow.frameCount === 3 && s4DupCgRow.statusLabel === '已交付' &&
        s4DupCgRow.note === '新序列重复记录' && /车漆灯光/.test(s4DupCgRow.sourceLabel) &&
        (s4ByName['CG镜头_重复确认_<帧号>'] || []).length === 1 &&
        !!s4BrandRow && s4BrandRow.projId === 'P102' && s4BrandRow.projName === '台账简洁' && s4BrandRow.typeKey === 'video' &&
        s4BrandRow.statusLabel === '已交付' && s4BrandRow.sourceLabel === '品牌片头 · 简洁' &&
        !!s4ManualRow && s4ManualRow.linkedBy === 'manual' && !!s4DraftRow && s4DraftRow.typeKey === 'video',
        '序列行归并帧数 / 状态 / 来源；P102 项目名与来源；手动关联与扫描产出行齐全',
        JSON.stringify({ cg: s4CgRow && [s4CgRow.frameCount, s4CgRow.statusLabel, s4CgRow.sourceLabel], dupCg: s4DupCgRow && [s4DupCgRow.frameCount, s4DupCgRow.statusLabel, s4DupCgRow.note, s4DupCgRow.sourceLabel], brand: s4BrandRow && [s4BrandRow.projName, s4BrandRow.statusLabel, s4BrandRow.sourceLabel] }));
      check(!!s4AudioRow && s4AudioRow.projId === 'P101' && s4AudioRow.typeKey === 'audio' && s4AudioRow.typeLabel === '音频' && /星河汽车_配音_V01\.wav$/.test(s4AudioRow.fullPath) &&
        !!s4ImageRow && s4ImageRow.typeKey === 'image' && s4ImageRow.typeLabel === '图片' && /星河汽车_封面_1080p\.png$/.test(s4ImageRow.fullPath) &&
        !!s4OldRow && s4OldRow.typeKey === 'video' && s4OldRow.typeLabel === '视频' && /星河汽车_旧版混剪\.mp4$/.test(s4OldRow.fullPath) &&
        !!s4MissRow && s4MissRow.missing === true && s4MissRow.exists === false,
        '异步扫描补全纯文件产出：音频 WAV / 图片 PNG / 旧视频 MP4 分类正确；缺失台账行保留并标记 missing',
        JSON.stringify({ audio: s4AudioRow && [s4AudioRow.typeKey, s4AudioRow.typeLabel], image: s4ImageRow && [s4ImageRow.typeKey, s4ImageRow.typeLabel], old: s4OldRow && [s4OldRow.typeKey, s4OldRow.typeLabel], miss: s4MissRow && [s4MissRow.missing, s4MissRow.exists] }));

      /* 4) 时间分组（今天 / 昨天 / 更早）+ 全站分组设置（按月）+ 折叠记忆 */
      const s4DomInfo = await js('window.__pst.recentOutputsDom()');
      const s4G = (s4DomInfo && s4DomInfo.groups) || [];
      check(!!s4DomInfo && s4DomInfo.rows.length === s4Info1.count && s4G.length >= 3 &&
        s4G.map(g => g.title).join('|') === '今天|昨天|更早' &&
        s4G.reduce((n, g) => n + g.rows, 0) === s4Info1.count &&
        s4G.every(g => g.rows > 0 && /条$/.test(g.count)) &&
        /按修改时间倒序/.test(s4DomInfo.streamEnd) && s4DomInfo.groupControlCount === 1,
        '最近产出按修改时间分组（今天 / 昨天 / 更早）并标注倒序与条数',
        JSON.stringify({ titles: s4G.map(g => g.title), counts: s4G.map(g => g.count), rows: s4G.map(g => g.rows), total: s4Info1.count, end: s4DomInfo && s4DomInfo.streamEnd }));
      await apply({ page: 'recent', recentView: 'outputs', query: '', ui: { timeGroup: 'month' } });
      const s4MonthDom = await js('window.__pst.recentOutputsDom()');
      const s4MonthTitles = ((s4MonthDom && s4MonthDom.groups) || []).map(g => g.title);
      check(!!s4MonthDom && s4MonthTitles.length > 0 && s4MonthTitles.every(t => t === '更早' || /^\d{4} 年 \d{1,2} 月$/.test(t)) &&
        s4MonthDom.viewSwitchCentered === true && s4MonthDom.groupControlCount === 1,
        '最近产出分组跟随全站时间分组设置（按月）', JSON.stringify(s4MonthTitles));
      await apply({ page: 'recent', recentView: 'outputs', query: '', ui: { timeGroup: 'day' } });
      const s4ReadGrp0 = '(function(){var g=document.querySelector(".page[data-page=\\"recent\\"] .grp");if(!g)return null;var f=g.querySelector(".gh-fold");return {key:g.dataset.group||"",collapsed:g.classList.contains("is-collapsed"),aria:f?f.getAttribute("aria-expanded"):"",rows:g.querySelectorAll(".recent-out-row").length};})()';
      const s4ClickGrp0 = () => js('(function(){var g=document.querySelector(".page[data-page=\\"recent\\"] .grp");var f=g&&g.querySelector(".gh-fold");if(!f)return false;f.click();return true;})()');
      let s4Grp0Before = await js(s4ReadGrp0);
      if (s4Grp0Before && s4Grp0Before.collapsed) { await s4ClickGrp0(); await sleep(240); s4Grp0Before = await js(s4ReadGrp0); }
      const s4FoldKey = s4Grp0Before && s4Grp0Before.key || '';
      const s4FoldClick = await s4ClickGrp0();
      const s4ColCfg = await waitCfgS4(() => { const c = cfgS4(); return Array.isArray(c.wallCollapsedMonths) && c.wallCollapsedMonths.indexOf(s4FoldKey) >= 0; });
      const s4ColDom = await js(s4ReadGrp0);
      check(!!s4Grp0Before && s4Grp0Before.collapsed === false && s4FoldClick && s4ColCfg && !!s4ColDom &&
        s4ColDom.collapsed === true && s4ColDom.aria === 'false' && s4ColDom.rows > 0,
        '最近产出分组可折叠：点击组头折叠并写入 config.wallCollapsedMonths（行仍在组内）',
        JSON.stringify({ key: s4FoldKey, before: s4Grp0Before, cfg: cfgS4().wallCollapsedMonths, after: s4ColDom }));
      await s4ClickGrp0();
      const s4ExpandCfg = await waitCfgS4(() => { const c = cfgS4(); return !(Array.isArray(c.wallCollapsedMonths) && c.wallCollapsedMonths.indexOf(s4FoldKey) >= 0); });
      const s4ExpDom = await js(s4ReadGrp0);
      check(s4ExpandCfg && !!s4ExpDom && s4ExpDom.collapsed === false && s4ExpDom.aria === 'true',
        '最近产出分组展开：移除折叠记录并恢复 aria-expanded=true', JSON.stringify({ cfg: cfgS4().wallCollapsedMonths, dom: s4ExpDom }));

      /* 5) 类型筛选 / 搜索 / 空结果 / 清除筛选 */
      const s4Seg = val => '.page[data-page="recent"] .recent-outputs-toolbar [data-seg="recentOutType"][data-val="' + val + '"]';
      const s4SetQuery = async function(val){
        await js('(function(){var i=document.querySelector(".page[data-page=\\"recent\\"] [data-q=\\"out\\"]");if(!i)return false;i.focus();i.value=' + JSON.stringify(val) + ';i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
        await sleep(230);
      };
      check(await click(s4Seg('sequence')), '点击类型筛选「序列帧」');
      await sleep(230);
      const s4SeqInfo = await js('window.__pst.recentOutputsInfo()');
      const s4SeqDom = await js('window.__pst.recentOutputsDom()');
      check(s4SeqInfo.activeType === 'sequence' && s4SeqInfo.visibleCount === s4Cnt.sequence && s4SeqInfo.visibleCount >= 2 &&
        s4SeqDom.rows.length === s4SeqInfo.visibleCount &&
        s4SeqDom.rows.every(r => r.tags.some(t => /序列/.test(t.text))) &&
        s4SeqDom.typeBtns.filter(b => b.pressed).length === 1 && s4SeqDom.typeBtns.filter(b => b.pressed)[0].val === 'sequence',
        '类型筛选「序列帧」：只显示序列行、按钮单选、可见数与计数一致',
        JSON.stringify({ visible: s4SeqInfo.visibleCount, names: s4SeqDom.rows.map(r => r.name), pressed: s4SeqDom.typeBtns.filter(b => b.pressed).map(b => b.val) }));
      await click(s4Seg('audio'));
      await sleep(230);
      const s4AudInfo = await js('window.__pst.recentOutputsInfo()');
      const s4AudDom = await js('window.__pst.recentOutputsDom()');
      check(s4AudInfo.activeType === 'audio' && s4AudInfo.visibleCount === 1 && s4AudDom.rows.length === 1 &&
        s4AudDom.rows[0].name === '星河汽车_配音_V01.wav' && !!s4AudioRow && s4AudioRow.typeKey === 'audio',
        '类型筛选「音频」：只显示扫描到的 WAV 产出', JSON.stringify({ visible: s4AudInfo.visibleCount, name: s4AudDom.rows[0] && s4AudDom.rows[0].name }));
      await s4SetQuery('配音');
      const s4QAudio = await js('window.__pst.recentOutputsInfo()');
      check(s4QAudio.activeType === 'audio' && s4QAudio.query === '配音' && s4QAudio.visibleCount === 1,
        '搜索「配音」保留类型筛选并命中音频产出', JSON.stringify({ type: s4QAudio.activeType, q: s4QAudio.query, visible: s4QAudio.visibleCount }));
      await click(s4Seg('all'));
      await sleep(230);
      await s4SetQuery('台账简洁');
      const s4QProj = await js('window.__pst.recentOutputsInfo()');
      const s4QProjDom = await js('window.__pst.recentOutputsDom()');
      check(s4QProj.activeType === 'all' && s4QProj.query === '台账简洁' && s4QProj.visibleCount === 1 &&
        s4QProjDom.rowCount === 1 && s4QProjDom.rows[0].name === '品牌片头_1220.mp4' &&
        /P102/.test(s4QProjDom.rows[0].projText) && /台账简洁/.test(s4QProjDom.rows[0].projText),
        '搜索项目名「台账简洁」命中 P102 产出（不限文件名）',
        JSON.stringify({ q: s4QProj.query, row: s4QProjDom.rows[0] && { n: s4QProjDom.rows[0].name, p: s4QProjDom.rows[0].projText } }));
      await s4SetQuery('不存在zzz');
      const s4EmptyDom = await js('window.__pst.recentOutputsDom()');
      check(!!s4EmptyDom && s4EmptyDom.rowCount === 0 && s4EmptyDom.emptyTitle === '没有匹配的产出' && s4EmptyDom.emptyActions.some(a => a.indexOf('清除筛选') >= 0),
        '最近产出搜索无结果：显示「没有匹配的产出」空态与「清除筛选」按钮',
        JSON.stringify({ title: s4EmptyDom && s4EmptyDom.emptyTitle, actions: s4EmptyDom && s4EmptyDom.emptyActions }));
      const s4ClearClick = await click('.page[data-page="recent"] [data-act="recent-outs-clear"]');
      await sleep(240);
      const s4Cleared = await js('window.__pst.recentOutputsInfo()');
      const s4ClearedDom = await js('window.__pst.recentOutputsDom()');
      check(s4ClearClick && s4Cleared.activeType === 'all' && s4Cleared.query === '' && s4Cleared.visibleCount === s4Cleared.count &&
        s4ClearedDom.rowCount > 0 && s4ClearedDom.searchValue === '',
        '「清除筛选」恢复全部类型 / 空搜索 / 全部产出', JSON.stringify({ type: s4Cleared.activeType, q: s4Cleared.query, visible: s4Cleared.visibleCount, rows: s4ClearedDom.rowCount }));

      /* 6) 行操作 / 主进程路径校验 / 缺失与越界拒绝 / 跳转项目产出 */
      const s4ClearToast = () => js('(function(){var t=document.querySelector(".toast");if(t)t.remove();return true;})()');
      const s4ClickRowBtn = async function(name, act){
        return await js('(function(){var rows=document.querySelectorAll(".page[data-page=\\"recent\\"] .recent-out-row");for(var i=0;i<rows.length;i++){var nm=rows[i].querySelector(".rout-name");if(nm&&nm.textContent===' + JSON.stringify(name) + '){var bs=rows[i].querySelectorAll(".rout-acts button[data-act]");for(var j=0;j<bs.length;j++){if(bs[j].dataset.act===' + JSON.stringify(act) + '){if(bs[j].disabled)return false;bs[j].click();return true;}}}}return false;})()');
      };
      const s4ToastNow = () => js('(function(){var t=document.querySelector(".toast");return t?{text:t.textContent,cls:String(t.className)}:null;})()');
      await s4ClearToast();
      const s4ClickOpen = await s4ClickRowBtn('星河汽车_配音_V01.wav', 'open-recent-output');
      await sleep(380);
      const s4ToastOpen = await s4ToastNow();
      check(s4ClickOpen && !s4ToastOpen && (await js('window.__pst.pageName()')) === 'recent' && (await js('window.__pst.recentViewMode()')) === 'outputs',
        '行「打开文件」按钮经主进程校验成功返回（测试环境抑制系统打开、无失败提示）', JSON.stringify({ hit: s4ClickOpen, toast: s4ToastOpen }));
      await s4ClearToast();
      const s4ClickFolder = await s4ClickRowBtn('星河汽车_配音_V01.wav', 'open-recent-output-folder');
      await sleep(380);
      const s4ToastFolder = await s4ToastNow();
      check(s4ClickFolder && !s4ToastFolder && (await js('window.__pst.pageName()')) === 'recent',
        '行「打开文件夹」按钮经主进程校验成功返回（测试环境抑制系统打开、无失败提示）', JSON.stringify({ hit: s4ClickFolder, toast: s4ToastFolder }));

      const s4AudioRelInfo = s4AudioRow ? s4AudioRow.relPath : '';
      const s4CgInfo = s4CgRow || { fullPath: '', relPath: '', first: '' };
      const s4MissInfo = s4MissRow || { fullPath: '', relPath: '' };
      const s4BrandInfo = s4BrandRow || { outputKey: '' };
      const s4PosFile = await apiCall('window.api.openRecentOutput(' + JSON.stringify({ projectPath: p101, fullPath: s4AudioFull, relPath: s4AudioRelInfo, kind: 'file', first: '' }) + ')');
      const s4PosFolder = await apiCall('window.api.openRecentOutputFolder(' + JSON.stringify({ projectPath: p101, fullPath: s4AudioFull, relPath: s4AudioRelInfo, kind: 'file', first: '' }) + ')');
      const s4PosSeq = await apiCall('window.api.openRecentOutput(' + JSON.stringify({ projectPath: p101, fullPath: s4CgInfo.fullPath, relPath: s4CgInfo.relPath, kind: 'sequence', first: s4CgInfo.first }) + ')');
      const s4PosSeqFolder = await apiCall('window.api.openRecentOutputFolder(' + JSON.stringify({ projectPath: p101, fullPath: s4CgInfo.fullPath, relPath: s4CgInfo.relPath, kind: 'sequence', first: s4CgInfo.first }) + ')');
      const s4PosSeqFolderSel = s4CgInfo.fullPath && s4CgInfo.first ? path.join(s4CgInfo.fullPath, s4CgInfo.first) : '';
      check(!!s4PosFile && s4PosFile.ok === true && s4PosFile.suppressed === true &&
        !!s4PosFolder && s4PosFolder.ok === true && s4PosFolder.suppressed === true &&
        s4PosFolder.via === 'showItemInFolder' && path.resolve(s4PosFolder.selectedPath || '') === path.resolve(s4AudioFull) &&
        !!s4PosSeq && s4PosSeq.ok === true && s4PosSeq.suppressed === true &&
        !!s4PosSeqFolder && s4PosSeqFolder.ok === true && s4PosSeqFolder.suppressed === true &&
        s4PosSeqFolder.via === 'showItemInFolder' && path.resolve(s4PosSeqFolder.selectedPath || '') === path.resolve(s4PosSeqFolderSel),
        '主进程打开校验（RC39 反馈 D）：音频/序列首帧通过；「打开文件夹」走 showItemInFolder 并传入完整目标文件路径（序列传首帧）',
        JSON.stringify({ file: s4PosFile, folder: s4PosFolder, seq: s4PosSeq, seqFolder: s4PosSeqFolder, seqSel: s4PosSeqFolderSel }));

      const s4MissDom = await js('(function(){var row=document.querySelector(".page[data-page=\\"recent\\"] .recent-out-row.is-missing");if(!row)return null;var bs=Array.prototype.map.call(row.querySelectorAll(".rout-acts button[data-act]"),function(b){return {act:b.dataset.act,disabled:!!b.disabled};});return {name:(row.querySelector(".rout-name")||{}).textContent||"",missTag:!!row.querySelector(".rout-tag-miss"),sub:(row.querySelector(".rout-sub")||{}).textContent||"",acts:bs};})()');
      check(!!s4MissDom && s4MissDom.name === '已删除产出.mp4' && s4MissDom.missTag === true && /已不存在/.test(s4MissDom.sub) &&
        s4MissDom.acts.filter(b => b.act === 'open-recent-output' || b.act === 'open-recent-output-folder').every(b => b.disabled === true),
        '缺失产出保留置灰：「已不存在」标签 + 打开文件 / 打开文件夹禁用',
        JSON.stringify(s4MissDom));
      const s4MissOpen = await apiCall('window.api.openRecentOutput(' + JSON.stringify({ projectPath: p101, fullPath: s4MissInfo.fullPath, relPath: s4MissInfo.relPath, kind: 'file', first: '' }) + ')');
      const s4MissFolder = await apiCall('window.api.openRecentOutputFolder(' + JSON.stringify({ projectPath: p101, fullPath: s4MissInfo.fullPath, relPath: s4MissInfo.relPath, kind: 'file', first: '' }) + ')');
      const s4OutsideFull = path.join(ledgerRoot, 'evil_not_in_project.mp4');
      const s4Forged = await apiCall('window.api.openRecentOutput(' + JSON.stringify({ projectPath: p101, fullPath: s4OutsideFull, relPath: 'evil_not_in_project.mp4', kind: 'file', first: '' }) + ')');
      const s4ForgedFolder = await apiCall('window.api.openRecentOutputFolder(' + JSON.stringify({ projectPath: p101, fullPath: s4OutsideFull, relPath: 'evil_not_in_project.mp4', kind: 'file', first: '' }) + ')');
      const s4ForgedFolderExt = await apiCall('window.api.openRecentOutputFolder(' + JSON.stringify({ projectPath: p101, fullPath: fullIn(p101, rels.cgDir), relPath: rels.cgDir, kind: 'sequence', first: '..\\..\\evil.exe' }) + ')');
      const s4Traversal = await apiCall('window.api.openRecentOutput(' + JSON.stringify({ projectPath: p101, fullPath: fullIn(p101, rels.cgDir), relPath: rels.cgDir, kind: 'sequence', first: '..\\..\\evil.exe' }) + ')');
      check(!!s4MissOpen && s4MissOpen.ok === false && /产出文件不存在/.test(s4MissOpen.error || '') &&
        !!s4MissFolder && (s4MissFolder.ok === false || (s4MissFolder.via === 'openPath' && s4MissFolder.selectedPath === '')) &&
        !!s4Forged && s4Forged.ok === false && /拒绝越界操作/.test(s4Forged.error || '') &&
        !!s4ForgedFolder && s4ForgedFolder.ok === false && /拒绝越界操作/.test(s4ForgedFolder.error || '') &&
        !!s4ForgedFolderExt && s4ForgedFolderExt.ok === false && /序列帧不在产出目录内/.test(s4ForgedFolderExt.error || '') &&
        !!s4Traversal && s4Traversal.ok === false && /序列帧不在产出目录内/.test(s4Traversal.error || ''),
        '主进程拒绝缺失文件打开 / 项目外未登记路径 / 序列首帧目录穿越（文件夹动作也不信任渲染层路径，缺失回退不选中）',
        JSON.stringify({ miss: s4MissOpen && s4MissOpen.error, missFolder: s4MissFolder, forged: s4Forged && s4Forged.error, forgedFolder: s4ForgedFolder && s4ForgedFolder.error, forgedFolderExt: s4ForgedFolderExt && s4ForgedFolderExt.error, traversal: s4Traversal && s4Traversal.error }));

      /* RC39 反馈 E：单击行打开右侧产出详情，再由详情「在项目中查看」跳转所属项目 P102 产出页签 */
      const s4SelectRow = async function(name){
        return await js('(function(){var rows=document.querySelectorAll(".page[data-page=\\"recent\\"] .recent-out-row");for(var i=0;i<rows.length;i++){var nm=rows[i].querySelector(".rout-name");if(nm&&nm.textContent===' + JSON.stringify(name) + '){nm.click();return true;}}return false;})()');
      };
      const s4SelectClick = await s4SelectRow('品牌片头_1220.mp4');
      const s4SelDom = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&d.inspectorVisible&&d.inspector&&d.inspector.title==="品牌片头_1220.mp4"&&window.__pst.pageName()==="recent");})()', 6000);
      const s4SelState = await js('(function(){var d=window.__pst.recentOutputsDom();var selRow=null;for(var i=0;i<d.rows.length;i++){if(d.rows[i].selected)selRow=d.rows[i];}return {page:window.__pst.pageName(),view:window.__pst.recentViewMode(),selKey:selRow?selRow.key:"",aria:selRow?selRow.ariaSelected:"",insp:d.inspector};})()');
      check(s4SelectClick && !!s4SelDom && s4SelState.page === 'recent' && s4SelState.view === 'outputs' &&
        s4SelState.selKey === s4BrandInfo.key && s4SelState.aria === 'true' &&
        s4SelState.insp && s4SelState.insp.present === true && s4SelState.insp.kind === 'recent-output' &&
        s4SelState.insp.title === '品牌片头_1220.mp4' && s4SelState.insp.projId === 'P102' &&
        s4SelState.insp.path === s4BrandInfo.fullPath && s4SelState.insp.kv['文件名'] === '品牌片头_1220.mp4' &&
        s4SelState.insp.kv['存在性'] === '存在' && !!s4SelState.insp.kv['类型'] &&
        s4SelState.insp.sections.indexOf('project') >= 0 && s4SelState.insp.sections.indexOf('file') >= 0 && s4SelState.insp.sections.indexOf('path') >= 0 && s4SelState.insp.sections.indexOf('note') >= 0 &&
        s4SelState.insp.closeBtn === true &&
        s4SelState.insp.acts.length >= 3 && s4SelState.insp.acts.some(a => a.act === 'open-recent-output' && a.disabled === false) &&
        s4SelState.insp.acts.some(a => a.act === 'open-recent-output-folder' && a.disabled === false && /在文件夹中显示/.test(a.ariaLabel)) &&
        s4SelState.insp.acts.some(a => a.act === 'jump-recent-output' && a.disabled === false && a.rproj === 'P102' && a.outKey === s4BrandInfo.outputKey && a.outFull === s4BrandInfo.fullPath),
        '单击最近产出行：不跳转项目，行高亮选中并打开右侧产出详情（标题/类型/所属项目/路径/存在性/操作齐全，含「在项目中查看」）',
        JSON.stringify({ sel: s4SelState.selKey, aria: s4SelState.aria, page: s4SelState.page, insp: s4SelState.insp && { title: s4SelState.insp.title, proj: s4SelState.insp.projId, kv: s4SelState.insp.kv, acts: s4SelState.insp.acts, sections: s4SelState.insp.sections } }));

      /* RC39 复核 P1-1：右侧详情「打开产出 / 在文件夹中显示」按钮不在 .recent-out-row 内，真实点击也要能按 data-out-key 找到行并调起 IPC */
      const s4InspClick = act => js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"] [data-act=\\"' + act + '\\"]");if(!b||b.disabled)return false;b.click();return true;})()');
      const s4WaitRecentHook = async () => {
        let h = null;
        for (let i = 0; i < 40; i++) { h = global.__pstRecentOutputLastOpened; if (h) break; await sleep(100); }
        await sleep(160);
        return h;
      };
      await s4ClearToast();
      global.__pstRecentOutputLastOpened = null;
      const s4InspOpenClick = await s4InspClick('open-recent-output');
      const s4InspOpenHook = await s4WaitRecentHook();
      const s4InspOpenToast = await s4ToastNow();
      check(s4InspOpenClick === true && !!s4InspOpenHook && s4InspOpenHook.type === 'output' &&
        path.resolve(s4InspOpenHook.path) === path.resolve(s4BrandInfo.fullPath) &&
        path.resolve(s4InspOpenHook.fullPath) === path.resolve(s4BrandInfo.fullPath) &&
        path.resolve(s4InspOpenHook.projectPath) === path.resolve(p102) &&
        s4InspOpenHook.kind === 'file' && !s4InspOpenToast,
        'P1-1 最近产出详情「打开产出」真实点击：按 data-out-key 找到选中行并调用 app:openRecentOutput（无「找不到该产出行」提示）',
        JSON.stringify({ click: s4InspOpenClick, hook: s4InspOpenHook, toast: s4InspOpenToast, full: s4BrandInfo.fullPath }));
      await s4ClearToast();
      global.__pstRecentOutputLastOpened = null;
      const s4InspFolderClick = await s4InspClick('open-recent-output-folder');
      const s4InspFolderHook = await s4WaitRecentHook();
      const s4InspFolderToast = await s4ToastNow();
      check(s4InspFolderClick === true && !!s4InspFolderHook && s4InspFolderHook.type === 'outputFolder' &&
        path.resolve(s4InspFolderHook.path) === path.resolve(path.dirname(s4BrandInfo.fullPath)) &&
        path.resolve(s4InspFolderHook.selectedPath || '') === path.resolve(s4BrandInfo.fullPath) &&
        s4InspFolderHook.via === 'showItemInFolder' &&
        path.resolve(s4InspFolderHook.projectPath) === path.resolve(p102) && !s4InspFolderToast,
        'P1-1 最近产出详情「在文件夹中显示」真实点击：按 data-out-key 找到选中行并经主进程 showItemInFolder 选中文件（无失败提示）',
        JSON.stringify({ click: s4InspFolderClick, hook: s4InspFolderHook, toast: s4InspFolderToast }));

      const s4JumpClick = await js('(function(){var insp=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"]");if(!insp)return false;var b=insp.querySelector("[data-act=\\"jump-recent-output\\"]");if(!b||b.disabled)return false;b.click();return true;})()');
      const s4JumpOk = await waitJs('window.__pst.pageName()==="detail" && window.__pst.detailPathValue()===' + JSON.stringify(p102) + ' && window.__pst.outputSelectedKey()===' + JSON.stringify(s4BrandInfo.outputKey) + ' && !!window.__pst.outputInspectorInfo() && window.__pst.outputInspectorInfo().title==="品牌片头_1220.mp4"', 12000);
      const s4JumpState = await js('(function(){var tab=document.querySelector(".page-detail .secbar [data-dv=\\"out\\"]");var row=document.querySelector(".page-detail .orow[aria-selected=\\"true\\"]");return {tab:tab?tab.getAttribute("aria-selected"):"",rowSel:row?row.dataset.key:"",outRows:document.querySelectorAll(".page-detail .orow").length,detail:window.__pst.detailPathValue(),insp:window.__pst.outputInspectorInfo()?window.__pst.outputInspectorInfo().title:""};})()');
      check(s4JumpClick && s4JumpOk && s4JumpState.tab === 'true' && s4JumpState.rowSel === s4BrandInfo.outputKey && s4JumpState.outRows >= 1,
        '产出详情「在项目中查看」跳转：切到所属项目 P102 详情「产出」页签并选中该产出',
        JSON.stringify({ hit: s4JumpClick, state: s4JumpState, outKey: s4BrandInfo.outputKey }));
      await apply({ page: 'recent', query: '' });
      const s4BackOk = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(window.__pst.pageName()==="recent"&&window.__pst.recentViewMode()==="outputs"&&d&&d.rowCount>0);})()', 8000);
      check(!!s4BackOk, '从项目详情返回最近改动页仍保持最近产出视图与数据');

      /* RC39 反馈 E：详情关闭按钮 / Esc 收起；缺失行详情禁用打开但保留「在项目中查看」 */
      const s4CloseBtn = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"] [data-act=\\"close-recent-out-insp\\"]");if(!b)return false;b.click();return true;})()');
      const s4Closed = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&!d.inspectorVisible&&!d.inspector&&window.__pst.recentOutputsInfo().selectedKey==="");})()', 5000);
      const s4ClosedDom = await js('(function(){var d=window.__pst.recentOutputsDom();return {insp:!!d.inspector,vis:d.inspectorVisible,sel:window.__pst.recentOutputsInfo().selectedKey,selRows:d.rows.filter(function(r){return r.selected;}).length};})()');
      check(s4CloseBtn && !!s4Closed && s4ClosedDom.insp === false && s4ClosedDom.selRows === 0,
        '产出详情关闭按钮：收起右侧详情并清除行选中态', JSON.stringify(s4ClosedDom));

      await s4SelectRow('星河汽车_VF_1080p.mp4');
      const s4EscOpen = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&d.inspectorVisible&&d.inspector&&d.inspector.title==="星河汽车_VF_1080p.mp4");})()', 5000);
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
      const s4EscClosed = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&!d.inspectorVisible&&!d.inspector&&window.__pst.recentOutputsInfo().selectedKey==="");})()', 5000);
      check(s4EscOpen && !!s4EscClosed, '产出详情按 Esc：收起右侧详情并清除行选中态（不跳转页面）');

      await s4SelectRow('已删除产出.mp4');
      const s4MissInspOk = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&d.inspectorVisible&&d.inspector&&d.inspector.title==="已删除产出.mp4");})()', 5000);
      const s4MissInsp = await js('(function(){var d=window.__pst.recentOutputsDom();var sel=null;for(var i=0;i<d.rows.length;i++){if(d.rows[i].selected)sel=d.rows[i];}return {insp:d.inspector,selRow:sel?{key:sel.key,cls:sel.cls,missing:sel.tags.some(function(t){return /已不存在/.test(t.text);})}:null};})()');
      const s4MissInspActs = (s4MissInsp.insp && s4MissInsp.insp.acts) || [];
      check(!!s4MissInspOk && !!s4MissInsp.selRow && s4MissInsp.selRow.cls.indexOf('is-missing') >= 0 && s4MissInsp.selRow.missing === true &&
        s4MissInsp.insp.kv['存在性'] && /已不存在/.test(s4MissInsp.insp.kv['存在性']) && /已不存在/.test(s4MissInsp.insp.typeLine || '') &&
        s4MissInsp.insp.acts.some(a => a.act === 'open-recent-output' && a.disabled === true) &&
        s4MissInsp.insp.acts.some(a => a.act === 'open-recent-output-folder' && a.disabled === true) &&
        s4MissInsp.insp.acts.some(a => a.act === 'jump-recent-output' && a.disabled === false && a.rproj === 'P101'),
        '缺失产出行：单击选中并打开详情，标注已不存在，打开产出 / 在文件夹中显示禁用，「在项目中查看」仍可用',
        JSON.stringify({ ok: s4MissInspOk, kv: s4MissInsp.insp && s4MissInsp.insp.kv, acts: s4MissInspActs }));
      const s4MissInspClose = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector [data-act=\\"close-recent-out-insp\\"]");if(!b)return false;b.click();return true;})()');
      const s4MissInspClosed = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&!d.inspectorVisible&&window.__pst.recentOutputsInfo().selectedKey==="");})()', 4000);
      check(s4MissInspClose && !!s4MissInspClosed, '缺失产出详情可关闭（关闭后清除选中，不残留检查器）');

      /* RC39 反馈 F：桌面端最近产出类型图标（形状 + 配色，亮/暗令牌 + 对比度） */
      const s4DomF = await js('window.__pst.recentOutputsDom()');
      const s4InfoF = await js('window.__pst.recentOutputsInfo()');
      const s4TypeOfKey = {};
      const s4MissingKeys = {};
      s4InfoF.rows.forEach(r => { s4TypeOfKey[r.key] = r.typeKey; if (r.missing) s4MissingKeys[r.key] = true; });
      const s4IconByType = {};
      s4DomF.rows.forEach(r => { const t = s4TypeOfKey[r.key]; if (t && !s4MissingKeys[r.key] && !s4IconByType[t] && r.ic) s4IconByType[t] = r.ic; });
      const s4FTypes = ['video', 'image', 'audio', 'sequence'];
      const s4Uniq = arr => new Set(arr.filter(Boolean)).size;
      const s4IBg = s4FTypes.map(t => s4IconByType[t] && s4IconByType[t].bg);
      const s4IFg = s4FTypes.map(t => s4IconByType[t] && s4IconByType[t].color);
      const s4ISvg = s4FTypes.map(t => s4IconByType[t] && s4IconByType[t].svg);
      const s4IconMap = await js('(function(){var t=["video","image","audio","sequence","other","weird"];return t.map(function(k){return {k:k,key:recentOutTypeKey({typeKey:k}),icon:recentOutTypeIcon({typeKey:k})};});})()');
      const s4IconShapes = ['video', 'image', 'audio', 'sequence', 'other'].map(k => { const m = s4IconMap.find(x => x.k === k); return m ? m.icon : ''; });
      check(s4FTypes.every(t => !!s4IconByType[t] && s4IconByType[t].cls.indexOf('rout-ic-' + t) >= 0 &&
          !!s4IconByType[t].bg && s4IconByType[t].bg !== 'rgba(0, 0, 0, 0)' && s4IconByType[t].bg !== 'transparent' &&
          !!s4IconByType[t].color && s4IconByType[t].pathCount >= 1) &&
        s4Uniq(s4IBg) === 4 && s4Uniq(s4IFg) === 4 && s4Uniq(s4ISvg) === 4 &&
        s4Uniq(s4IconShapes) === 5 && s4IconMap.find(x => x.k === 'weird').key === 'other' && s4IconMap.find(x => x.k === 'weird').icon === 'file',
        'F 桌面端最近产出类型图标：视频/图片/音频/序列 4 类图标形状与底色/前景色两两不同，其他类归为中性 file 图标（5 种形状互异）',
        JSON.stringify({ types: Object.fromEntries(s4FTypes.map(t => [t, s4IconByType[t] && { cls: s4IconByType[t].cls, bg: s4IconByType[t].bg, fg: s4IconByType[t].color, border: s4IconByType[t].border, paths: s4IconByType[t].pathCount }])), shapes: s4IconShapes, map: s4IconMap }));

      const s4IconShape = await js('(function(){var el=document.querySelector(".page[data-page=\\"recent\\"] .recent-out-row .rout-ic");if(!el)return null;var r=el.getBoundingClientRect();var cs=getComputedStyle(el);return {w:Math.round(r.width),h:Math.round(r.height),bl:cs.borderLeftWidth,br:cs.borderRightWidth,bt:cs.borderTopWidth,bb:cs.borderBottomWidth,radius:cs.borderTopLeftRadius};})()');
      check(!!s4IconShape && s4IconShape.w >= 28 && s4IconShape.h >= 28 && Math.abs(s4IconShape.w - s4IconShape.h) <= 2 &&
        s4IconShape.bl === s4IconShape.br && s4IconShape.bt === s4IconShape.bb && s4IconShape.bl !== '0px' && parseFloat(s4IconShape.radius) >= 6,
        'F 桌面端图标为圆角方形色块（四边等宽边框 + 底色），不是左侧竖条', JSON.stringify(s4IconShape));

      const s4CssF = await js('(function(){var out={rules:{},light:{},dark:{}};var keys=["--type-video-bg","--type-video-fg","--type-image-bg","--type-image-fg","--type-audio-bg","--type-audio-fg","--type-seq-bg","--type-seq-fg"];var grab=function(r,dst){keys.forEach(function(k){var v=String(r.style.getPropertyValue(k)||"").trim();if(v&&dst[k]!==v)dst[k]=v;});};var walk=function(rules){for(var i=0;i<rules.length;i++){var r=rules[i];if(r.cssRules&&r.cssRules.length){walk(r.cssRules);continue;}var sel=String(r.selectorText||"");if(sel.indexOf(".rout-ic-")>=0)out.rules[sel]=String(r.cssText||"");if(sel===":root")grab(r,out.light);if(sel===":root[data-theme=\\"dark\\"]")grab(r,out.dark);}};for(var s=0;s<document.styleSheets.length;s++){try{walk(document.styleSheets[s].cssRules);}catch(e){}}return out;})()');
      const s4Lum = hex => { const h = String(hex || '').replace('#', ''); if (h.length !== 6) return null; const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
      const s4Contrast = (a, b) => { const la = s4Lum(a), lb = s4Lum(b); if (la == null || lb == null) return 0; const hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); };
      const s4FgKeys = ['--type-video-fg', '--type-image-fg', '--type-audio-fg', '--type-seq-fg'];
      const s4BgKeys = ['--type-video-bg', '--type-image-bg', '--type-audio-bg', '--type-seq-bg'];
      const s4Contrasts = {
        light: s4FgKeys.map((fk, i) => s4Contrast(s4CssF.light[fk], s4CssF.light[s4BgKeys[i]])),
        dark: s4FgKeys.map((fk, i) => s4Contrast(s4CssF.dark[fk], s4CssF.dark[s4BgKeys[i]]))
      };
      const s4CssRuleKeys = Object.keys(s4CssF.rules || {});
      check(['.rout-ic-video', '.rout-ic-image', '.rout-ic-audio', '.rout-ic-sequence', '.rout-ic-other'].every(k => s4CssRuleKeys.indexOf(k) >= 0) &&
        s4CssF.rules['.rout-ic-video'].indexOf('--type-video-bg') >= 0 && s4CssF.rules['.rout-ic-sequence'].indexOf('--type-seq-bg') >= 0 &&
        s4CssF.rules['.rout-ic-other'].indexOf('--sunken') >= 0 && s4CssF.rules['.rout-ic-other'].indexOf('--type-') < 0 &&
        s4BgKeys.every(k => s4CssF.light[k] && s4CssF.dark[k] && s4CssF.light[k] !== s4CssF.dark[k]) &&
        s4FgKeys.every(k => s4CssF.light[k] && s4CssF.dark[k] && s4CssF.light[k] !== s4CssF.dark[k]) &&
        new Set(s4BgKeys.map(k => s4CssF.light[k])).size === 4 && new Set(s4BgKeys.map(k => s4CssF.dark[k])).size === 4 &&
        new Set(s4FgKeys.map(k => s4CssF.light[k])).size === 4 && new Set(s4FgKeys.map(k => s4CssF.dark[k])).size === 4 &&
        s4Contrasts.light.every(v => v >= 4.5) && s4Contrasts.dark.every(v => v >= 4.5),
        'F 桌面端图标 CSS 回归：video/image/audio/sequence 各自独立令牌、other 用中性色，亮/暗主题 4 套色互异且前景/底色对比度均 ≥ 4.5',
        JSON.stringify({ contrasts: s4Contrasts, light: s4CssF.light, dark: s4CssF.dark, rules: s4CssRuleKeys }));

      /* RC39 反馈 G：桌面端最近产出「聚焦当前项目」（统一以 P101 为激活项目验证，结束后恢复原激活项目） */
      const s4GStartActive = await js('window.__pst.stateActive()');
      try { await apiCall('window.api.setActiveProject(' + JSON.stringify(p101) + ')'); } catch (e) {}
      await js('window.__pst.reloadState()');
      await sleep(280);
      await apply({ page: 'recent', recentView: 'outputs', query: '' });
      await waitJs('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return !!(i&&i.loaded&&!i.loading&&d&&d.rowCount>0);})()', 15000);
      const s4G0 = await js('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return {info:i,dom:d};})()');
      const s4GFocusId = s4G0.info.focusId;
      const s4GProjs = Array.from(new Set(s4G0.info.rows.map(r => r.projId)));
      check(!!s4GFocusId && s4G0.dom.focus && s4G0.dom.focus.exists === true && s4G0.dom.focus.disabled === false &&
        s4G0.dom.focus.pressed === false && s4G0.dom.focus.checked === false && s4G0.dom.focus.on === false &&
        /聚焦当前项目/.test(s4G0.dom.focus.text || '') && s4G0.dom.focus.proj === s4GFocusId &&
        s4GProjs.indexOf(s4GFocusId) >= 0 && s4GProjs.length >= 2 && s4G0.dom.toolbarOverflow === false,
        'G 最近产出工具栏提供「聚焦当前项目」开关（默认未按下，显示当前项目编号；全部项目产出同屏）',
        JSON.stringify({ focusId: s4GFocusId, focus: s4G0.dom.focus, projs: s4GProjs, counts: s4G0.info.counts, overflow: s4G0.dom.toolbarOverflow }));

      await click('[data-act="recent-out-focus-current"]');
      await sleep(300);
      const s4GOn = await js('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return {info:i,dom:d};})()');
      const s4GOnExpected = s4GOn.info.rows.filter(r => r.projId === s4GFocusId).length;
      const s4GOnDomRows = s4GOn.dom.rows || [];
      const s4GOnCountSum = ['video', 'image', 'audio', 'sequence', 'other'].reduce((n, k) => n + (Number(s4GOn.info.counts[k]) || 0), 0);
      check(s4GOn.info.focusActive === true && s4GOn.info.focusToggle === true && s4GOn.info.focusId === s4GFocusId &&
        s4GOn.dom.focus.pressed === true && s4GOn.dom.focus.checked === true && s4GOn.dom.focus.on === true &&
        s4GOn.info.visibleCount === s4GOnExpected && s4GOnExpected > 0 && s4GOnExpected < s4GOn.info.count &&
        s4GOnDomRows.length === s4GOnExpected && s4GOnDomRows.every(r => r.proj === s4GFocusId) &&
        s4GOn.info.counts.all === s4GOnExpected && s4GOnCountSum === s4GOnExpected &&
        s4GOn.dom.viewSwitch[1].pressed === true && s4GOn.dom.inspectorVisible === false &&
        s4GOn.dom.toolbarOverflow === false,
        'G 点击「聚焦当前项目」：只显示当前项目产出，行/类型计数同步收窄且合计一致，工具栏不溢出',
        JSON.stringify({ focusId: s4GFocusId, focusActive: s4GOn.info.focusActive, visible: s4GOn.info.visibleCount, expected: s4GOnExpected, total: s4GOn.info.count, counts: s4GOn.info.counts, overflow: s4GOn.dom.toolbarOverflow }));

      /* 聚焦态下筛选 / 搜索 / 分组折叠仍正常 */
      const s4GPickType = ['video', 'image', 'audio', 'sequence'].find(t => (s4GOn.info.counts[t] || 0) > 0) || 'video';
      await click('.page[data-page="recent"] .recent-outputs-toolbar [data-seg="recentOutType"][data-val="' + s4GPickType + '"]');
      await sleep(280);
      const s4GTypeInfo = await js('window.__pst.recentOutputsInfo()');
      const s4GTypeDom = await js('window.__pst.recentOutputsDom()');
      const s4GTypeRows = s4GTypeInfo.rows.filter(r => r.projId === s4GFocusId && r.typeKey === s4GPickType).length;
      const s4GTypeKeyMap = {};
      s4GTypeInfo.rows.forEach(r => { s4GTypeKeyMap[r.key] = r.typeKey; });
      check(s4GTypeInfo.focusActive === true && s4GTypeInfo.activeType === s4GPickType && s4GTypeInfo.visibleCount === s4GTypeRows &&
        s4GTypeDom.rows.length === s4GTypeRows && s4GTypeDom.rows.every(r => r.proj === s4GFocusId && s4GTypeKeyMap[r.key] === s4GPickType) &&
        s4GTypeInfo.counts[s4GPickType] === s4GTypeRows,
        'G 聚焦态下类型筛选正常：仅当前项目且命中类型，可见数与范围计数一致',
        JSON.stringify({ type: s4GPickType, visible: s4GTypeInfo.visibleCount, rows: s4GTypeRows, counts: s4GTypeInfo.counts }));
      await click('.page[data-page="recent"] .recent-outputs-toolbar [data-seg="recentOutType"][data-val="all"]');
      await sleep(240);

      const s4GSearchRow = s4GOn.info.rows.find(r => r.projId === s4GFocusId && !r.missing) || s4GOn.info.rows.find(r => r.projId === s4GFocusId);
      const s4GQuery = s4GSearchRow ? s4GSearchRow.fileName : '';
      await js('(function(){var i=document.querySelector(".page[data-page=\\"recent\\"] [data-q=\\"out\\"]");if(!i)return false;i.focus();i.value=' + JSON.stringify(s4GQuery) + ';i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(300);
      const s4GQInfo = await js('window.__pst.recentOutputsInfo()');
      const s4GQDom = await js('window.__pst.recentOutputsDom()');
      check(!!s4GQuery && s4GQInfo.focusActive === true && s4GQInfo.query === s4GQuery && s4GQInfo.visibleCount >= 1 &&
        s4GQDom.rows.length === s4GQInfo.visibleCount && s4GQDom.rows.every(r => r.proj === s4GFocusId) &&
        s4GQInfo.rows.some(r => r.key === s4GSearchRow.key && r.projId === s4GFocusId),
        'G 聚焦态下搜索正常：仅当前项目且命中目标产出，不混入其他项目',
        JSON.stringify({ q: s4GQuery, visible: s4GQInfo.visibleCount, rows: s4GQDom.rowCount }));
      await js('(function(){var i=document.querySelector(".page[data-page=\\"recent\\"] [data-q=\\"out\\"]");if(!i)return false;i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(260);

      const s4GReadGrp = '(function(){var g=document.querySelector(".page[data-page=\\"recent\\"] .grp");if(!g)return null;var f=g.querySelector(".gh-fold");return {key:g.dataset.group||"",collapsed:g.classList.contains("is-collapsed"),aria:f?f.getAttribute("aria-expanded"):"",rows:g.querySelectorAll(".recent-out-row").length};})()';
      let s4GGroupBefore = await js(s4GReadGrp);
      if (s4GGroupBefore && s4GGroupBefore.collapsed) {
        await js('(function(){var g=document.querySelector(".page[data-page=\\"recent\\"] .grp");var f=g&&g.querySelector(".gh-fold");if(f)f.click();return true;})()');
        await sleep(240);
        s4GGroupBefore = await js(s4GReadGrp);
      }
      await js('(function(){var g=document.querySelector(".page[data-page=\\"recent\\"] .grp");var f=g&&g.querySelector(".gh-fold");if(f)f.click();return true;})()');
      await sleep(280);
      const s4GGroupCollapsed = await js(s4GReadGrp);
      const s4GGroupInfoCollapsed = await js('window.__pst.recentOutputsInfo()');
      await js('(function(){var g=document.querySelector(".page[data-page=\\"recent\\"] .grp");var f=g&&g.querySelector(".gh-fold");if(f)f.click();return true;})()');
      await sleep(280);
      const s4GGroupExpanded = await js(s4GReadGrp);
      check(!!s4GGroupBefore && s4GGroupBefore.collapsed === false && !!s4GGroupCollapsed && s4GGroupCollapsed.collapsed === true &&
        s4GGroupCollapsed.aria === 'false' && s4GGroupCollapsed.rows > 0 &&
        s4GGroupInfoCollapsed.focusActive === true && s4GGroupInfoCollapsed.visibleCount === s4GOnExpected &&
        !!s4GGroupExpanded && s4GGroupExpanded.collapsed === false && s4GGroupExpanded.aria === 'true',
        'G 聚焦态下分组折叠/展开正常：折叠不丢行、展开恢复，分组数据仍限于当前项目',
        JSON.stringify({ before: s4GGroupBefore, collapsed: s4GGroupCollapsed, expanded: s4GGroupExpanded }));

      /* 聚焦态下单击行查看右侧详情（详情所属项目一致），再关闭 */
      const s4GFocusRow = s4GOn.info.rows.find(r => r.projId === s4GFocusId && !r.missing) || s4GOn.info.rows.find(r => r.projId === s4GFocusId);
      const s4GSelClick = s4GFocusRow ? await s4SelectRow(s4GFocusRow.fileName) : false;
      const s4GInspOk = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&d.inspectorVisible&&d.inspector&&d.inspector.title===' + JSON.stringify(s4GFocusRow ? s4GFocusRow.fileName : '') + ');})()', 5000);
      const s4GInspDom = await js('(function(){var d=window.__pst.recentOutputsDom();var sel=null;for(var i=0;i<d.rows.length;i++){if(d.rows[i].selected)sel=d.rows[i];}return {insp:d.inspector,selProj:sel?sel.proj:"",rows:d.rows.length,allFocus:d.rows.every(function(r){return r.proj===' + JSON.stringify(s4GFocusId) + ';})};})()');
      check(s4GSelClick === true && !!s4GInspOk && !!s4GInspDom.insp && s4GInspDom.insp.projId === s4GFocusId &&
        s4GInspDom.rows === s4GOnExpected && s4GInspDom.allFocus === true && s4GInspDom.selProj === s4GFocusId,
        'G 聚焦态下单击行仍打开右侧产出详情，详情/选中行所属项目与当前项目一致',
        JSON.stringify({ click: s4GSelClick, proj: s4GInspDom.insp && s4GInspDom.insp.projId, rows: s4GInspDom.rows, selProj: s4GInspDom.selProj }));
      await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector [data-act=\\"close-recent-out-insp\\"]");if(b)b.click();return true;})()');
      await sleep(220);

      await click('[data-act="recent-out-focus-current"]');
      await sleep(300);
      const s4GOff = await js('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return {info:i,dom:d};})()');
      const s4GOffProjs = Array.from(new Set((s4GOff.dom.rows || []).map(r => r.proj)));
      check(s4GOff.info.focusActive === false && s4GOff.info.focusToggle === false && s4GOff.dom.focus.pressed === false &&
        s4GOff.dom.focus.on === false && s4GOff.info.visibleCount === s4GOff.info.count &&
        s4GOff.dom.rowCount === s4GOff.info.count && s4GOffProjs.length >= 2 &&
        s4GOff.info.counts.all === s4GOff.info.count,
        'G 再点「聚焦当前项目」按钮：恢复全部项目产出与原始计数', JSON.stringify({ active: s4GOff.info.focusActive, visible: s4GOff.info.visibleCount, count: s4GOff.info.count, projs: s4GOffProjs }));

      /* G 口径与悬浮球一致：有聚焦打开工程（P102 AE）时优先按所属项目 P102（即使激活项目仍是 P101），关闭上报后回退激活项目 */
      const s4GStatusDir = path.dirname(ctx.userConfigPath());
      const s4GStatusFile = path.join(s4GStatusDir, 'current_engineering_ae.json');
      const s4GP102Ae = fullIn(p102, rels.sAeRel);
      const s4GPrevActive = await js('window.__pst.stateActive()');
      let s4GfpInfo = null, s4GfpState = null, s4GfpFocus = null;
      try {
        await apiCall('window.api.setActiveProject(' + JSON.stringify(p101) + ')');
        await js('window.__pst.reloadState()');
        await sleep(260);
        fs.mkdirSync(s4GStatusDir, { recursive: true });
        fs.writeFileSync(s4GStatusFile, JSON.stringify({ host: 'ae', filePath: s4GP102Ae, updatedAt: new Date().toISOString(), updatedAtMs: Date.now() }, null, 2) + '\n', 'utf8');
        for (let i = 0; i < 50; i++) {
          const fp = await apiCall('window.api.getFocusProject()');
          if (fp && fp.ok && fp.focusProject && fp.focusProject.id === 'P102') { s4GfpInfo = fp; break; }
          await sleep(150);
        }
        await js('window.__pst.reloadState()');
        await sleep(300);
        s4GfpState = await js('(function(){var s=window.__pst.stateActive();var i=window.__pst.recentOutputsInfo();return {active:s?{id:s.id,name:s.name}:null,focusId:i.focusId,focusName:i.focusName};})()');
        if (!!s4GfpInfo && s4GfpInfo.ok === true && s4GfpInfo.focusProject && s4GfpInfo.focusProject.id === 'P102' &&
          s4GfpState && s4GfpState.focusId === 'P102' && s4GfpState.active && s4GfpState.active.id === 'P101') {
          await click('[data-act="recent-out-focus-current"]');
          await sleep(320);
          const fi = await js('window.__pst.recentOutputsInfo()');
          const fd = await js('window.__pst.recentOutputsDom()');
          s4GfpFocus = { focusId: fi.focusId, focusName: fi.focusName, focusActive: fi.focusActive, visible: fi.visibleCount, domRows: fd.rowCount, allP102: (fd.rows || []).length > 0 && (fd.rows || []).every(r => r.proj === 'P102'), expects: fi.rows.filter(r => r.projId === 'P102').length, toggle: fd.focus };
        }
      } catch (e) {
        s4GfpFocus = { error: String(e && (e.stack || e)) };
      } finally {
        try { fs.unlinkSync(s4GStatusFile); } catch (e) {}
      }
      for (let i = 0; i < 50; i++) {
        const fp = await apiCall('window.api.getFocusProject()');
        if (!fp || !fp.focusProject) break;
        await sleep(150);
      }
      await js('window.__pst.reloadState()');
      await sleep(300);
      const s4GfpAfter = await js('(function(){var i=window.__pst.recentOutputsInfo();return {focusId:i.focusId,focusName:i.focusName,focusActive:i.focusActive,focusToggle:i.focusToggle,visible:i.visibleCount,count:i.count};})()');
      if (s4GfpAfter.focusActive || s4GfpAfter.focusToggle) { await click('[data-act="recent-out-focus-current"]'); await sleep(280); }
      const s4GfpAfterOff = await js('(function(){var i=window.__pst.recentOutputsInfo();return {focusId:i.focusId,focusActive:i.focusActive,visible:i.visibleCount,count:i.count};})()');
      if (s4GPrevActive && s4GPrevActive.path) {
        await apiCall('window.api.setActiveProject(' + JSON.stringify(s4GPrevActive.path) + ')');
        await js('window.__pst.reloadState()');
        await sleep(280);
      }
      check(!!s4GfpInfo && s4GfpInfo.ok === true && s4GfpInfo.focusProject && s4GfpInfo.focusProject.id === 'P102' &&
        !!s4GfpState && s4GfpState.active && s4GfpState.active.id === 'P101' && s4GfpState.focusId === 'P102' &&
        !!s4GfpFocus && s4GfpFocus.focusActive === true && s4GfpFocus.focusId === 'P102' && s4GfpFocus.focusName === '台账简洁' &&
        s4GfpFocus.visible > 0 && s4GfpFocus.visible === s4GfpFocus.expects && s4GfpFocus.domRows === s4GfpFocus.visible && s4GfpFocus.allP102 === true &&
        s4GfpFocus.toggle && s4GfpFocus.toggle.pressed === true && s4GfpFocus.toggle.proj === 'P102' &&
        s4GfpAfterOff.focusId === 'P101' && s4GfpAfterOff.focusActive === false && s4GfpAfterOff.visible === s4GfpAfterOff.count,
        'G 当前项目判定与悬浮球一致：聚焦打开 P102 AE 工程时优先按所属项目 P102 聚焦（激活项目仍为 P101），上报清除后回退激活项目 P101',
        JSON.stringify({ fp: s4GfpInfo, state: s4GfpState, focus: s4GfpFocus, after: s4GfpAfterOff }));

      /* P3-1：已开启「聚焦当前项目」时悬浮球/AE 切换了打开工程，再点按钮应重新拉取最新聚焦项目并切到新项目（而不是关掉聚焦）；
         窗口重新获得焦点 / 可见时也自动刷新聚焦项目 */
      let s4GP31On = null, s4GP31StaleBefore = null, s4GP31AfterClick = null, s4GP31AfterFocus = null, s4GP31AfterVis = null, s4GP31VisSkipped = null;
      const s4GP31PrevActive = await js('window.__pst.stateActive()');
      const s4GP31P101Ae = fullIn(p101, rels.aeRel);
      try {
        await apiCall('window.api.setActiveProject(' + JSON.stringify(p101) + ')');
        await js('window.__pst.reloadState()');
        await sleep(260);
        await apply({ page: 'recent', recentView: 'outputs', query: '' });
        await waitJs('window.__pst.recentOutputsInfo().rows.length > 0', 6000);
        const s4GP31Init = await js('window.__pst.recentOutputsInfo()');
        if (s4GP31Init.focusActive || s4GP31Init.focusToggle) {
          await click('[data-act="recent-out-focus-current"]');
          await sleep(300);
        }
        await click('[data-act="recent-out-focus-current"]');
        await waitJs('window.__pst.recentOutputsInfo().focusActive === true && window.__pst.recentOutputsInfo().focusId === "P101"', 3000);
        await sleep(160);
        const onInfo = await js('window.__pst.recentOutputsInfo()');
        const onDom = await js('window.__pst.recentOutputsDom()');
        s4GP31On = { focusId: onInfo.focusId, focusActive: onInfo.focusActive, toggle: onDom.focus, visible: onInfo.visibleCount };

        /* 模拟悬浮球/AE 切到 P102 工程：主进程 focusProject 变为 P102，但渲染层尚未 reloadState（信息过期） */
        fs.mkdirSync(s4GStatusDir, { recursive: true });
        fs.writeFileSync(s4GStatusFile, JSON.stringify({ host: 'ae', filePath: s4GP102Ae, updatedAt: new Date().toISOString(), updatedAtMs: Date.now() }, null, 2) + '\n', 'utf8');
        for (let i = 0; i < 50; i++) {
          const fp = await apiCall('window.api.getFocusProject()');
          if (fp && fp.ok && fp.focusProject && fp.focusProject.id === 'P102') break;
          await sleep(150);
        }
        const staleInfo = await js('window.__pst.recentOutputsInfo()');
        s4GP31StaleBefore = { focusId: staleInfo.focusId, focusActive: staleInfo.focusActive };

        /* 点击已按下的聚焦按钮：应重新拉取主进程最新 focusProject 并切到 P102，仍保持聚焦开启 */
        const p31Clicked = await click('[data-act="recent-out-focus-current"]');
        await waitJs('window.__pst.recentOutputsInfo().focusId === "P102" && window.__pst.recentOutputsInfo().focusActive === true', 3000);
        await sleep(200);
        const clickInfo = await js('window.__pst.recentOutputsInfo()');
        const clickDom = await js('window.__pst.recentOutputsDom()');
        const clickExpect = clickInfo.rows.filter(r => r.projId === 'P102').length;
        s4GP31AfterClick = {
          clicked: p31Clicked, focusId: clickInfo.focusId, focusActive: clickInfo.focusActive, focusToggle: clickInfo.focusToggle,
          visible: clickInfo.visibleCount, expects: clickExpect, domRows: clickDom.rowCount,
          allP102: (clickDom.rows || []).length > 0 && (clickDom.rows || []).every(r => r.proj === 'P102'),
          toggle: clickDom.focus
        };

        /* 窗口重新获得焦点：主进程 focusProject 变回 P101，dispatch focus 后渲染层自动刷新，无需 reloadState */
        fs.writeFileSync(s4GStatusFile, JSON.stringify({ host: 'ae', filePath: s4GP31P101Ae, updatedAt: new Date().toISOString(), updatedAtMs: Date.now() }, null, 2) + '\n', 'utf8');
        for (let i = 0; i < 50; i++) {
          const fp = await apiCall('window.api.getFocusProject()');
          if (fp && fp.ok && fp.focusProject && fp.focusProject.id === 'P101') break;
          await sleep(150);
        }
        const staleFocusInfo = await js('window.__pst.recentOutputsInfo()');
        await js('window.dispatchEvent(new Event("focus"))');
        await waitJs('window.__pst.recentOutputsInfo().focusId === "P101" && window.__pst.recentOutputsInfo().focusActive === true', 3000);
        await sleep(200);
        const focusInfo = await js('window.__pst.recentOutputsInfo()');
        const focusDom = await js('window.__pst.recentOutputsDom()');
        s4GP31AfterFocus = {
          staleFocusIdBefore: staleFocusInfo.focusId, focusId: focusInfo.focusId, focusActive: focusInfo.focusActive, focusToggle: focusInfo.focusToggle,
          visible: focusInfo.visibleCount, domRows: focusDom.rowCount,
          allP101: (focusDom.rows || []).length > 0 && (focusDom.rows || []).every(r => r.proj === 'P101'),
          toggle: focusDom.focus
        };

        /* 可见性变化：主进程 focusProject 切到 P102，visibilitychange（文档可见时）同样自动刷新 */
        fs.writeFileSync(s4GStatusFile, JSON.stringify({ host: 'ae', filePath: s4GP102Ae, updatedAt: new Date().toISOString(), updatedAtMs: Date.now() }, null, 2) + '\n', 'utf8');
        for (let i = 0; i < 50; i++) {
          const fp = await apiCall('window.api.getFocusProject()');
          if (fp && fp.ok && fp.focusProject && fp.focusProject.id === 'P102') break;
          await sleep(150);
        }
        const visHidden = await js('document.hidden === true');
        if (visHidden) {
          s4GP31VisSkipped = 'document.hidden=true（跳过可见性事件派发）';
        } else {
          await js('document.dispatchEvent(new Event("visibilitychange"))');
          await waitJs('window.__pst.recentOutputsInfo().focusId === "P102" && window.__pst.recentOutputsInfo().focusActive === true', 3000);
          await sleep(200);
          const visInfo = await js('window.__pst.recentOutputsInfo()');
          const visDom = await js('window.__pst.recentOutputsDom()');
          s4GP31AfterVis = {
            focusId: visInfo.focusId, focusActive: visInfo.focusActive, visible: visInfo.visibleCount,
            allP102: (visDom.rows || []).length > 0 && (visDom.rows || []).every(r => r.proj === 'P102'), toggle: visDom.focus
          };
        }
      } catch (e) {
        s4GP31AfterClick = s4GP31AfterClick || { error: String(e && (e.stack || e)) };
      } finally {
        try { fs.unlinkSync(s4GStatusFile); } catch (e) {}
      }
      for (let i = 0; i < 50; i++) {
        const fp = await apiCall('window.api.getFocusProject()');
        if (!fp || !fp.focusProject) break;
        await sleep(150);
      }
      await js('window.__pst.reloadState()');
      await sleep(280);
      const s4GP31After = await js('window.__pst.recentOutputsInfo()');
      if (s4GP31After.focusActive || s4GP31After.focusToggle) { await click('[data-act="recent-out-focus-current"]'); await sleep(280); }
      if (s4GP31PrevActive && s4GP31PrevActive.path) {
        await apiCall('window.api.setActiveProject(' + JSON.stringify(s4GP31PrevActive.path) + ')');
        await js('window.__pst.reloadState()');
        await sleep(280);
      }
      check(!!s4GP31On && s4GP31On.focusActive === true && s4GP31On.focusId === 'P101' && s4GP31On.toggle && s4GP31On.toggle.pressed === true &&
        !!s4GP31AfterClick && s4GP31AfterClick.clicked === true && s4GP31AfterClick.focusActive === true && s4GP31AfterClick.focusToggle === true &&
        s4GP31AfterClick.focusId === 'P102' && s4GP31AfterClick.visible > 0 && s4GP31AfterClick.visible === s4GP31AfterClick.expects &&
        s4GP31AfterClick.domRows === s4GP31AfterClick.visible && s4GP31AfterClick.allP102 === true &&
        s4GP31AfterClick.toggle && s4GP31AfterClick.toggle.pressed === true && s4GP31AfterClick.toggle.proj === 'P102',
        'P3-1 聚焦已开启时再点按钮：重新拉取最新聚焦项目并由 P101 切到 P102（仍保持聚焦开启，不误关闭）',
        JSON.stringify({ on: s4GP31On, stale: s4GP31StaleBefore, after: s4GP31AfterClick }));
      check(!!s4GP31AfterFocus && s4GP31AfterFocus.focusActive === true && s4GP31AfterFocus.focusToggle === true &&
        s4GP31AfterFocus.focusId === 'P101' && s4GP31AfterFocus.visible > 0 && s4GP31AfterFocus.domRows === s4GP31AfterFocus.visible &&
        s4GP31AfterFocus.allP101 === true && s4GP31AfterFocus.toggle && s4GP31AfterFocus.toggle.proj === 'P101',
        'P3-1 窗口获得焦点（focus 事件）：自动刷新聚焦项目 P102→P101 并重绘聚焦产出',
        JSON.stringify(s4GP31AfterFocus));
      check(s4GP31VisSkipped ? true : (!!s4GP31AfterVis && s4GP31AfterVis.focusActive === true && s4GP31AfterVis.focusId === 'P102' &&
        s4GP31AfterVis.visible > 0 && s4GP31AfterVis.allP102 === true && s4GP31AfterVis.toggle && s4GP31AfterVis.toggle.proj === 'P102'),
        'P3-1 页面可见性变化（visibilitychange）：自动刷新聚焦项目 P101→P102 并重绘聚焦产出',
        JSON.stringify(s4GP31VisSkipped ? { skipped: s4GP31VisSkipped } : s4GP31AfterVis));

      /* G 空态：临时标准项目 P900 无产出，聚焦时显示「当前项目暂无产出」+「查看全部项目」，点击恢复全部 */
      const s4GOrigActive = await js('window.__pst.stateActive()');
      const s4GP900 = path.join(ledgerRoot, 'P900_20261223_星河汽车_空产出验证');
      let s4GEmpty = null, s4GEmptyOk = false, s4GEmptyRestore = false;
      try {
        fs.mkdirSync(s4GP900, { recursive: true });
        fs.writeFileSync(path.join(s4GP900, '.project_spec.json'), JSON.stringify({
          projectId: 'P900', startDate: '20261223', clientName: '星河汽车', projectName: '空产出验证', filePrefix: '星河汽车', defaultAuthor: '凯文'
        }, null, 2) + '\n', 'utf8');
        const s4GSet = await apiCall('window.api.setActiveProject(' + JSON.stringify(s4GP900) + ')');
        await js('window.__pst.reloadState()');
        await sleep(320);
        await apply({ page: 'recent', recentView: 'outputs', query: '' });
        const actP900 = await js('window.__pst.stateActive()');
        const i0 = await js('window.__pst.recentOutputsInfo()');
        const d0 = await js('window.__pst.recentOutputsDom()');
        s4GEmpty = { set: s4GSet, active: actP900 && actP900.id, focusId0: i0.focusId, total: i0.count, visible0: i0.visibleCount, toggle0: d0 && d0.focus };
        if (s4GSet && s4GSet.ok === true && actP900 && actP900.id === 'P900' && i0.focusId === 'P900' && i0.count > 0) {
          await click('[data-act="recent-out-focus-current"]');
          await sleep(320);
          const i1 = await js('window.__pst.recentOutputsInfo()');
          const d1 = await js('window.__pst.recentOutputsDom()');
          s4GEmpty.focusActive = i1.focusActive;
          s4GEmpty.focusId = i1.focusId;
          s4GEmpty.visible = i1.visibleCount;
          s4GEmpty.emptyTitle = d1 && d1.emptyTitle;
          s4GEmpty.emptyDesc = d1 && d1.emptyDesc;
          s4GEmpty.emptyActions = d1 && d1.emptyActions;
          s4GEmpty.toggle1 = d1 && d1.focus;
          s4GEmptyOk = i1.focusActive === true && i1.focusId === 'P900' && i1.visibleCount === 0 && d1 && d1.rowCount === 0 &&
            d1.emptyTitle === '当前项目暂无产出' && /P900/.test(d1.emptyDesc || '') &&
            d1.emptyActions.some(a => a.indexOf('查看全部项目') >= 0) &&
            d1.focus && d1.focus.pressed === true && d1.focus.proj === 'P900';
          const s4GClearHit = await click('.page[data-page="recent"] [data-act="recent-out-focus-clear"]');
          await sleep(320);
          const i2 = await js('window.__pst.recentOutputsInfo()');
          const d2 = await js('window.__pst.recentOutputsDom()');
          s4GEmpty.cleared = { hit: s4GClearHit, focusActive: i2.focusActive, visible: i2.visibleCount, rows: d2 && d2.rowCount };
          s4GEmptyRestore = s4GClearHit === true && i2.focusActive === false && i2.visibleCount === i2.count && i2.count > 0 && d2 && d2.rowCount > 0;
        }
      } catch (e) {
        s4GEmpty = Object.assign({}, s4GEmpty || {}, { error: String(e && (e.stack || e)) });
      } finally {
        try { fs.rmSync(s4GP900, { recursive: true, force: true }); } catch (e) {}
        try { if (s4GOrigActive && s4GOrigActive.path) await apiCall('window.api.setActiveProject(' + JSON.stringify(s4GOrigActive.path) + ')'); } catch (e) {}
        await js('window.__pst.reloadState()');
        await sleep(320);
      }
      const s4GAfterP900 = await js('(function(){var a=window.__pst.stateActive();var i=window.__pst.recentOutputsInfo();return {active:a&&a.id,focusId:i.focusId,focusActive:i.focusActive,visible:i.visibleCount,count:i.count};})()');
      check(s4GEmptyOk && s4GEmptyRestore && s4GAfterP900.active === (s4GOrigActive && s4GOrigActive.id) &&
        s4GAfterP900.focusActive === false && s4GAfterP900.visible === s4GAfterP900.count,
        'G 聚焦空态：无产出项目聚焦时显示「当前项目暂无产出」与「查看全部项目」，点击恢复全部；移除临时项目后恢复原激活项目',
        JSON.stringify({ empty: s4GEmpty, after: s4GAfterP900, orig: s4GOrigActive && s4GOrigActive.id }));
      if (s4GStartActive && s4GStartActive.path) {
        try { await apiCall('window.api.setActiveProject(' + JSON.stringify(s4GStartActive.path) + ')'); } catch (e) {}
        await js('window.__pst.reloadState()');
        await sleep(280);
      }

      /* 7) 再切回最近改动 / 切回最近产出（配置持久化） */
      const s4ClickCh = await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="changes"]');
      const s4CfgCh = await waitCfgS4(() => cfgS4().recentView === 'changes');
      const s4ChDom = await js('window.__pst.recentOutputsDom()');
      check(s4ClickCh && s4CfgCh && (await js('window.__pst.recentViewMode()')) === 'changes' && !!s4ChDom && s4ChDom.viewSwitch[0].pressed === true &&
        (await js('!!document.querySelector(".page[data-page=\\"recent\\"] .recent-toolbar") && !document.querySelector(".page[data-page=\\"recent\\"] .recent-outputs-toolbar")')) === true,
        '切回最近改动：写入 config.recentView=changes 且原工具栏 / 最近改动列表恢复',
        JSON.stringify({ hit: s4ClickCh, cfg: cfgS4().recentView }));
      const s4ClickOut2 = await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="outputs"]');
      const s4CfgOut2 = await waitCfgS4(() => cfgS4().recentView === 'outputs');
      check(s4ClickOut2 && s4CfgOut2 && (await js('window.__pst.recentViewMode()')) === 'outputs',
        '再次切到最近产出并写入 config.recentView=outputs', JSON.stringify({ hit: s4ClickOut2, cfg: cfgS4().recentView }));
      /* ================================================================
         RC39 P2-2：最近产出序列折叠 / 每项目 Top N + 全局 Top M 上限 / 懒渲染分页 /
         非激活视图不重扫不推送不重绘 / 激活后按需刷新 / 缺失与打开动作无回归
         ================================================================ */
      await js('(function(){window.__rc39RecentPushes=[];if(!window.__rc39RecentPushHook){window.__rc39RecentPushHook=true;window.api.onRecentOutputsUpdated(function(p){try{window.__rc39RecentPushes.push({active:!!(p&&p.active),pushCount:Number(p&&p.pushCount)||0,scanCount:Number(p&&p.scanCount)||0,generatedAt:Number(p&&p.generatedAt)||0,lastScanMs:Number(p&&p.lastScanMs)||0,count:(p&&p.rows||[]).length,total:Number(p&&p.total)||0,capped:!!(p&&p.capped),projectCapped:!!(p&&p.projectCapped),globalCapped:!!(p&&p.globalCapped)});}catch(e){}});}return true;})()');
      await waitJs('(function(){var i=window.__pst.recentOutputsInfo();return !!(i&&i.loaded&&!i.loading&&!i.scanning&&!i.partial);})()', 15000);
      await js('window.__rc39RecentPushes.length = 0');
      await js('window.__pst.loadRecentOutputs(true)');
      const p22BaseOk = await waitJs('window.__rc39RecentPushes.length > 0 && window.__rc39RecentPushes[window.__rc39RecentPushes.length - 1].active === true', 20000);
      await sleep(320);
      const p22BasePush = await js('window.__rc39RecentPushes[window.__rc39RecentPushes.length - 1] || null');
      check(p22BaseOk && !!p22BasePush, 'P2-2 最近产出激活态强制刷新完成后收到推送（非激活过滤基线）', JSON.stringify(p22BasePush));

      const p22Now = Date.now();
      const p22Letters = function(n){ var s = ''; do { s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); } while (n > 0); return s; };
      const p22MakeBulk = function(projDir, count, baseMs) {
        const outDir = path.join(projDir, '06_EXPORT输出成片', '07_RC39上限测试');
        fs.mkdirSync(outDir, { recursive: true });
        for (let i = 0; i < count; i++) {
          const f = path.join(outDir, 'rc39_bulk_' + p22Letters(i) + '_final.mp4');
          fs.writeFileSync(f, Buffer.alloc(24, 0x42));
          const d = new Date(baseMs + i);
          fs.utimesSync(f, d, d);
        }
      };
      const p22MakeProj = function(id, name) {
        const proj = path.join(ledgerRoot, [id, '20261220', '星河汽车', name].join('_'));
        fs.mkdirSync(proj, { recursive: true });
        fs.writeFileSync(path.join(proj, '.project_spec.json'), JSON.stringify({
          projectId: id, startDate: '20261220', clientName: '星河汽车', projectName: name,
          filePrefix: '星河汽车', defaultAuthor: '凯文'
        }, null, 2) + '\n', 'utf8');
        return proj;
      };
      p22MakeBulk(p101, 130, p22Now - 100000);
      p22MakeBulk(p102, 85, p22Now - 200000);
      const p22p103 = p22MakeProj('P103', '上限测试三');
      const p22p104 = p22MakeProj('P104', '上限测试四');
      const p22p105 = p22MakeProj('P105', '上限测试五');
      p22MakeBulk(p22p103, 80, p22Now - 300000);
      p22MakeBulk(p22p104, 80, p22Now - 400000);
      p22MakeBulk(p22p105, 80, p22Now - 500000);
      const p22MissName = '缺失_RC39.mp4';
      const p22MissRel = '06_EXPORT输出成片/07_RC39上限测试/' + p22MissName;
      fs.writeFileSync(path.join(p22p103, '.project_ledger.ndjson'), JSON.stringify({
        v: 1, id: 'rc39-p22-missing-1', at: p22Now - 5000, type: 'output', host: 'desktop', action: 'manual',
        state: 'confirmed', namingMode: 'standard', source: null,
        produced: { kind: 'file', relPath: p22MissRel, ext: 'mp4', mtimeMs: p22Now - 500 },
        status: '', note: 'RC39 缺失行', linkedBy: 'manual'
      }) + '\n', 'utf8');
      const p22SeqDir = path.join(p101, '06_EXPORT输出成片', '05_RC39序列测试');
      fs.mkdirSync(p22SeqDir, { recursive: true });
      const p22SeqPrefix = 'RC39采样_';
      const p22SeqFrames = 240;
      const p22SeqTime = new Date(p22Now - 1000);
      for (let i = 1; i <= p22SeqFrames; i++) {
        const f = path.join(p22SeqDir, p22SeqPrefix + String(i).padStart(4, '0') + '.png');
        fs.writeFileSync(f, Buffer.alloc(8, i & 0xff));
        fs.utimesSync(f, p22SeqTime, p22SeqTime);
      }

      await js('window.__rc39RecentPushes.length = 0');
      await js('window.__pst.loadRecentOutputs(true)');
      const p22BigReady = await waitJs('(function(){var ps=window.__rc39RecentPushes;var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return !!(ps.length>0&&ps[ps.length-1].capped&&ps[ps.length-1].count===300&&i&&i.loaded&&!i.scanning&&!i.partial&&i.count===300&&i.capped&&d&&d.rowCount===60);})()', 30000);
      await sleep(260);
      const p22BigPush = await js('window.__rc39RecentPushes[window.__rc39RecentPushes.length - 1] || null');
      const p22Info = await js('window.__pst.recentOutputsInfo()');
      const p22Dom = await js('window.__pst.recentOutputsDom()');
      const p22SeqName = p22SeqPrefix + '<帧号>';
      const p22SeqRow = (p22Info.rows || []).filter(function(r){ return r.kind === 'sequence' && r.fileName === p22SeqName; })[0] || null;
      const p22MissRow = (p22Info.rows || []).filter(function(r){ return r.fileName === p22MissName; })[0] || null;
      const p22ProjCounts = {};
      (p22Info.rows || []).forEach(function(r){ p22ProjCounts[r.projId] = (p22ProjCounts[r.projId] || 0) + 1; });
      const p22UniqueKeys = new Set((p22Info.rows || []).map(function(r){ return r.key; })).size;
      const p22Sorted = (p22Info.rows || []).every(function(r, idx, arr){ return idx === 0 || (Number(arr[idx - 1].mtimeMs) || 0) >= (Number(r.mtimeMs) || 0); });
      const p22SeqNoRaw = !(p22Info.rows || []).some(function(r){ return /^RC39采样_\d+\.png$/.test(r.fileName || ''); });
      check(p22BigReady && !!p22BigPush && p22BigPush.capped === true && p22BigPush.projectCapped === true && p22BigPush.globalCapped === true &&
        p22BigPush.count === 300 && p22BigPush.total >= 460 && p22BigPush.lastScanMs > 0,
        'P2-2 大目录扫描后主进程推送受上限保护：rows=300、stats.total 保留总数、每项目/全局截断标记齐全',
        JSON.stringify({ push: p22BigPush }));
      check(!!p22SeqRow && p22SeqRow.frameCount === 240 && p22SeqRow.typeKey === 'sequence' && p22SeqRow.projId === 'P101' && p22SeqRow.projPath === p101 &&
        p22SeqRow.fullPath === p22SeqDir && p22SeqRow.first === (p22SeqPrefix + '0001.png') && p22SeqNoRaw,
        'P2-2 同目录同前缀 240 帧 PNG 折叠为单条序列行（帧数/首帧/类型/路径正确，不产生 240 条散帧行）',
        JSON.stringify({ seq: p22SeqRow && { name: p22SeqRow.fileName, fc: p22SeqRow.frameCount, t: p22SeqRow.typeKey, proj: p22SeqRow.projId, first: p22SeqRow.first, full: p22SeqRow.fullPath }, rawFrames: p22SeqNoRaw }));
      check(p22Info.count === 300 && p22Info.total >= 460 && p22Info.capped === true && p22Info.projectCapped === true && p22Info.globalCapped === true &&
        p22Info.perProjectLimit === 100 && p22Info.globalLimit === 300 && p22UniqueKeys === 300 && p22Sorted &&
        p22ProjCounts.P101 === 100 && p22ProjCounts.P102 >= 86 && p22ProjCounts.P102 <= 100 && p22ProjCounts.P103 === 81 &&
        (p22ProjCounts.P104 || 0) <= 100 && (p22ProjCounts.P105 || 0) <= 100 &&
        Object.keys(p22ProjCounts).reduce(function(n, k){ return n + p22ProjCounts[k]; }, 0) === 300,
        'P2-2 上限生效：P101 命中每项目 100 上限、P103=81、P102 全保留；全局截断到 300 且 key 唯一、mtime 倒序、无项目超 100',
        JSON.stringify({ projCounts: p22ProjCounts, total: p22Info.total, count: p22Info.count, capped: p22Info.capped, unique: p22UniqueKeys, sorted: p22Sorted, limits: [p22Info.perProjectLimit, p22Info.globalLimit] }));
      check(!!p22MissRow && p22MissRow.missing === true && p22MissRow.exists === false && p22MissRow.projId === 'P103' && p22MissRow.projPath === p22p103,
        'P2-2 缺失台账行在截断后仍保留 missing/exists=false 状态（P103 缺失_RC39.mp4）',
        JSON.stringify(p22MissRow && { name: p22MissRow.fileName, missing: p22MissRow.missing, exists: p22MissRow.exists, proj: p22MissRow.projId, mtime: p22MissRow.mtimeMs }));
      const p22DomSeq = (p22Dom.rows || []).filter(function(r){ return r.name === p22SeqName; })[0] || null;
      const p22DomMiss = (p22Dom.rows || []).filter(function(r){ return r.name === p22MissName; })[0] || null;
      check(p22Dom.rowCount === 60 && p22Info.renderedCount === 60 && p22Info.hasMore === true && p22Info.pageSize === 60 &&
        p22Dom.groups.reduce(function(n, g){ return n + g.rows; }, 0) === 60 &&
        /仅显示最近 300 条/.test(p22Dom.streamEnd || '') && /共 300 条最近产出/.test(p22Dom.streamEnd || '') && /按修改时间倒序/.test(p22Dom.streamEnd || ''),
        'P2-2 首屏懒渲染：300 行仅渲染 60 行 + 分组只含已渲染行；stream-end 标注共 300 条 / 按修改时间倒序 / 仅显示最近 300 条',
        JSON.stringify({ rowCount: p22Dom.rowCount, rendered: p22Info.renderedCount, hasMore: p22Info.hasMore, pageSize: p22Info.pageSize, groupRows: (p22Dom.groups || []).reduce(function(n, g){ return n + g.rows; }, 0), streamEnd: p22Dom.streamEnd }));
      const p22MoreText0 = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] .rout-more [data-act=\\"recent-outs-more\\"]");return b?{text:b.textContent.replace(/\\s+/g," ").trim(),disabled:!!b.disabled}:null;})()');
      check(!!p22MoreText0 && /显示更多（剩余 240 条）/.test(p22MoreText0.text) && p22MoreText0.disabled === false,
        'P2-2 分页按钮显示「显示更多（剩余 240 条）」', JSON.stringify(p22MoreText0));
      check(!!p22DomSeq && p22DomSeq.tags.some(function(t){ return /序列 240 帧/.test(t.text); }) && p22DomSeq.acts.length === 2 && p22DomSeq.acts.every(function(a){ return a.disabled === false; }) && /P101/.test(p22DomSeq.projText),
        'P2-2 序列行 DOM：标签「序列 240 帧」、2 个行内操作可用（打开/文件夹，跳转在右侧详情）、所属 P101', JSON.stringify(p22DomSeq));
      const p22MissOpenActs = p22DomMiss ? p22DomMiss.acts.filter(function(a){ return a.act === 'open-recent-output' || a.act === 'open-recent-output-folder'; }) : [];
      check(!!p22DomMiss && /is-missing/.test(p22DomMiss.cls || '') && p22DomMiss.tags.some(function(t){ return /已不存在/.test(t.text); }) && p22MissOpenActs.length === 2 && p22MissOpenActs.every(function(a){ return a.disabled === true; }) && /已不存在/.test(p22DomMiss.sub || ''),
        'P2-2 上限视图内缺失行仍呈现「已不存在」且打开文件/文件夹按钮置灰',
        JSON.stringify(p22DomMiss && { name: p22DomMiss.name, cls: p22DomMiss.cls, tags: p22DomMiss.tags.map(function(t){ return t.text; }), acts: p22DomMiss.acts, sub: p22DomMiss.sub }));

      const p22P101Bulk = (p22Info.rows || []).filter(function(r){ return r.projId === 'P101' && /^rc39_bulk_/.test(r.fileName); })[0] || null;
      const p22SeqOpen = p22SeqRow ? await apiCall('window.api.openRecentOutput(' + JSON.stringify({ projectPath: p22SeqRow.projPath, fullPath: p22SeqRow.fullPath, relPath: p22SeqRow.relPath, kind: 'sequence', first: p22SeqRow.first }) + ')') : null;
      const p22BulkFolder = p22P101Bulk ? await apiCall('window.api.openRecentOutputFolder(' + JSON.stringify({ projectPath: p22P101Bulk.projPath, fullPath: p22P101Bulk.fullPath, relPath: p22P101Bulk.relPath, kind: 'file', first: '' }) + ')') : null;
      const p22MissOpenApi = p22MissRow ? await apiCall('window.api.openRecentOutput(' + JSON.stringify({ projectPath: p22MissRow.projPath, fullPath: p22MissRow.fullPath, relPath: p22MissRow.relPath, kind: 'file', first: '' }) + ')') : null;
      check(!!p22P101Bulk && !!p22SeqOpen && p22SeqOpen.ok === true && p22SeqOpen.suppressed === true &&
        !!p22BulkFolder && p22BulkFolder.ok === true && p22BulkFolder.suppressed === true &&
        !!p22MissOpenApi && p22MissOpenApi.ok === false && /产出文件不存在/.test(p22MissOpenApi.error || ''),
        'P2-2 上限/折叠后打开动作无回归：序列首帧打开、批量产出行打开文件夹成功（测试抑制系统打开），缺失行被主进程拒绝',
        JSON.stringify({ seq: p22SeqOpen, folder: p22BulkFolder, miss: p22MissOpenApi && p22MissOpenApi.error }));

      let p22MoreOk = true;
      const p22MoreSnap = [];
      for (let k = 0; k < 4; k++) {
        const clicked = await click('.page[data-page="recent"] .rout-more [data-act="recent-outs-more"]');
        await sleep(180);
        const di = await js('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();var b=document.querySelector(".page[data-page=\\"recent\\"] .rout-more [data-act=\\"recent-outs-more\\"]");return {rendered:i.renderedCount,hasMore:i.hasMore,rows:d.rowCount,btn:b?b.textContent.replace(/\\s+/g," ").trim():""};})()');
        p22MoreSnap.push(Object.assign({ clicked: clicked, step: k + 1 }, di));
        if (!clicked || di.rows !== Math.min(300, 120 + k * 60) || di.rendered !== di.rows) p22MoreOk = false;
      }
      const p22FinalMore = await js('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return {rendered:i.renderedCount,hasMore:i.hasMore,rows:d.rowCount,moreBtn:!!document.querySelector(".page[data-page=\\"recent\\"] .rout-more [data-act=\\"recent-outs-more\\"]"),count:i.count};})()');
      check(p22MoreOk && p22FinalMore.rows === 300 && p22FinalMore.rendered === 300 && p22FinalMore.hasMore === false && p22FinalMore.count === 300 && p22FinalMore.moreBtn === false,
        'P2-2 分页加载：每次 +60 行（120/180/240/300），全部加载后按钮消失、无重复/遗漏',
        JSON.stringify({ steps: p22MoreSnap, final: p22FinalMore }));

      /* G 补充：聚焦当前项目后分页仍按当前项目范围工作（P102 86 行 → 首 60 行 → 展开全部 86 行 → 取消聚焦恢复 300 行/首屏 60 行） */
      const p22FocusClick = await click('[data-act="recent-out-focus-current"]');
      await sleep(320);
      const p22Focus0 = await js('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();var b=document.querySelector(".page[data-page=\\"recent\\"] .rout-more [data-act=\\"recent-outs-more\\"]");return {focusId:i.focusId,focusActive:i.focusActive,visible:i.visibleCount,rendered:i.renderedCount,hasMore:i.hasMore,rows:d.rowCount,more:b?b.textContent.replace(/\\s+/g," ").trim():"",allFocus:(d.rows||[]).every(function(r){return r.proj===i.focusId;}),counts:i.counts,count:i.count};})()');
      const p22FocusMore = await click('.page[data-page="recent"] .rout-more [data-act="recent-outs-more"]');
      await sleep(240);
      const p22Focus1 = await js('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();return {visible:i.visibleCount,rendered:i.renderedCount,hasMore:i.hasMore,rows:d.rowCount,moreBtn:!!document.querySelector(".page[data-page=\\"recent\\"] .rout-more [data-act=\\"recent-outs-more\\"]"),allFocus:(d.rows||[]).every(function(r){return r.proj===i.focusId;})};})()');
      await click('[data-act="recent-out-focus-current"]');
      await sleep(300);
      const p22FocusOff = await js('(function(){var i=window.__pst.recentOutputsInfo();return {focusActive:i.focusActive,visible:i.visibleCount,rendered:i.renderedCount,rows:window.__pst.recentOutputsDom().rowCount,count:i.count};})()');
      check(p22FocusClick && p22Focus0.focusActive === true && p22Focus0.visible > 60 && p22Focus0.visible <= 100 && p22Focus0.visible < p22Focus0.count &&
        p22Focus0.rendered === 60 && p22Focus0.rows === 60 && p22Focus0.hasMore === true && /显示更多（剩余 \d+ 条）/.test(p22Focus0.more || '') &&
        p22Focus0.allFocus === true && p22Focus0.counts.all === p22Focus0.visible &&
        p22FocusMore === true && p22Focus1.rendered === p22Focus0.visible && p22Focus1.rows === p22Focus0.visible && p22Focus1.hasMore === false && p22Focus1.moreBtn === false && p22Focus1.allFocus === true &&
        p22FocusOff.focusActive === false && p22FocusOff.visible === p22FocusOff.count && p22FocusOff.rendered === 60 && p22FocusOff.rows === 60,
        'G 聚焦态下分页正常：聚焦当前项目后仅渲染该项目首 60 行并提供「显示更多」，展开至项目内全部命中行后按钮消失；取消聚焦恢复全部产出并重置首屏',
        JSON.stringify({ click: p22FocusClick, more: p22FocusMore, f0: p22Focus0, f1: p22Focus1, off: p22FocusOff }));

      const p22ChClick = await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="changes"]');
      const p22ChCfg = await waitCfgS4(() => cfgS4().recentView === 'changes');
      await sleep(360);
      const p22Peek0 = await apiCall('window.api.getRecentOutputs({})');
      check(p22ChClick && p22ChCfg && !!p22Peek0 && p22Peek0.ok === true && p22Peek0.active === false && p22Peek0.scanCount === p22BigPush.scanCount,
        'P2-2 切到最近改动视图：主进程 active=false（不触发重扫），扫描计数与基线一致',
        JSON.stringify({ click: p22ChClick, cfg: cfgS4().recentView, active: p22Peek0 && p22Peek0.active, scanCount: p22Peek0 && p22Peek0.scanCount, baseScan: p22BigPush.scanCount, pushCount: p22Peek0 && p22Peek0.pushCount }));
      const p22InactiveSetup = await js('(function(){window.__rc39RecentPushes = [];window.__rc39ChangesRowRef = document.querySelector(".page[data-page=\\"recent\\"] .rrow");window.__rc39ChangesRowCount = document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length;return {hasRef:!!window.__rc39ChangesRowRef,count:window.__rc39ChangesRowCount,gen:window.__pst.recentOutputsInfo().generatedAt};})()');
      const p22NoteSave = await apiCall('window.api.saveOutputNote(' + JSON.stringify({ projectPath: p101, ledgerId: meta.ids.sCg1Id, filePath: s4CgRow ? s4CgRow.fullPath : '', note: 'RC39 P2-2 非激活保存备注 ' + p22Now }) + ')');
      await sleep(1100);
      const p22Idle = await js('(function(){var r=document.querySelector(".page[data-page=\\"recent\\"] .rrow");var i=window.__pst.recentOutputsInfo();return {pushes:window.__rc39RecentPushes.length,sameRow:!!r&&r===window.__rc39ChangesRowRef&&r.isConnected,rows:document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length,gen:i.generatedAt,loaded:i.loaded};})()');
      check(!!s4CgRow && !!p22NoteSave && p22NoteSave.ok === true && p22InactiveSetup.hasRef === true &&
        p22Idle.pushes === 0 && p22Idle.sameRow === true && p22Idle.rows === p22InactiveSetup.count && p22Idle.gen === p22InactiveSetup.gen && p22Idle.loaded === true,
        'P2-2 最近产出视图未激活时保存台账/产出备注：不推送、不重扫、原最近改动视图 DOM 不重绘、缓存代次不变',
        JSON.stringify({ save: p22NoteSave && { ok: p22NoteSave.ok, ledgerUpdated: p22NoteSave.ledgerUpdated, error: p22NoteSave.error }, idle: p22Idle, setup: p22InactiveSetup }));

      const p22BackClick = await click('.page[data-page="recent"] .viewswitch [data-seg="recentView"][data-val="outputs"]');
      const p22BackCfg = await waitCfgS4(() => cfgS4().recentView === 'outputs');
      const p22BackPushOk = await waitJs('window.__rc39RecentPushes.length > 0', 20000);
      await sleep(320);
      const p22BackPushes = await js('window.__rc39RecentPushes.slice()');
      const p22BackPush = p22BackPushes[p22BackPushes.length - 1] || null;
      const p22BackInfo = await js('window.__pst.recentOutputsInfo()');
      const p22BackDom = await js('window.__pst.recentOutputsDom()');
      const p22Peek1 = await apiCall('window.api.getRecentOutputs({})');
      // 推送 payload 中的 pushCount 是本次推送前计数（emit 在 send 前自增）；用 peek 读取刷新后的主进程最终计数
      check(p22BackClick && p22BackCfg && p22BackPushOk && p22BackPushes.length === 1 && !!p22BackPush &&
        p22BackPush.active === true && p22BackPush.pushCount === (Number(p22Peek0.pushCount) || 0) &&
        p22BackPush.scanCount === (Number(p22Peek0.scanCount) || 0) + 1 &&
        !!p22Peek1 && p22Peek1.ok === true && p22Peek1.active === true && p22Peek1.scanCount === (Number(p22Peek0.scanCount) || 0) + 1 &&
        p22Peek1.pushCount === (Number(p22Peek0.pushCount) || 0) + 1 &&
        p22BackPush.count === 300 && p22BackPush.capped === true && p22BackPush.generatedAt > p22InactiveSetup.gen &&
        !!p22BackInfo && p22BackInfo.loaded === true && !p22BackInfo.scanning && !p22BackInfo.partial && p22BackInfo.count === 300 &&
        p22BackInfo.generatedAt > p22InactiveSetup.gen && p22BackInfo.renderedCount === 60 && p22BackDom.rowCount === 60,
        'P2-2 回到最近产出视图按需刷新一次：dirty 触发扫描并推送 active=true（主进程 scan/push 计数各 +1），不重复扫描、DOM 重绘分页回到 60 行',
        JSON.stringify({ back: { click: p22BackClick, cfg: cfgS4().recentView, pushes: p22BackPushes.length, push: p22BackPush, peek1: { active: p22Peek1 && p22Peek1.active, scanCount: p22Peek1 && p22Peek1.scanCount, pushCount: p22Peek1 && p22Peek1.pushCount, dirty: p22Peek1 && p22Peek1.dirty }, info: { count: p22BackInfo.count, gen: p22BackInfo.generatedAt, rendered: p22BackInfo.renderedCount, scanning: p22BackInfo.scanning, partial: p22BackInfo.partial }, domRows: p22BackDom.rowCount, idleGen: p22InactiveSetup.gen, peek0: { active: p22Peek0.active, scanCount: p22Peek0.scanCount, pushCount: p22Peek0.pushCount } } }));

      /* ================================================================
         RC44 缩略图（桌面端最近产出列表 96×54 + 右侧详情预览 240×135 + 懒加载/缓存/安全）
         全部使用临时根内的真实 PNG 文件（zlib 生成）；不写真实项目/配置/插件。
         ================================================================ */
      const tzlib = require('zlib');
      const tCrcTable = (() => {
        const t = new Int32Array(256);
        for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; }
        return t;
      })();
      const tCrc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = tCrcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
      const tChunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
        const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(tCrc32(td), 0);
        return Buffer.concat([len, td, crc]);
      };
      const tMakePng = (file, w, h, rgb) => {
        const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
        const ihdr = Buffer.alloc(13);
        ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
        const stride = w * 3;
        const raw = Buffer.alloc((stride + 1) * h);
        for (let y = 0; y < h; y++) {
          const off = y * (stride + 1);
          raw[off] = 0;
          for (let x = 0; x < w; x++) {
            const p = off + 1 + x * 3;
            const band = Math.floor((x * 6) / w);
            raw[p] = (rgb[0] + band * 12) & 255;
            raw[p + 1] = (rgb[1] + Math.floor((y * 20) / h)) & 255;
            raw[p + 2] = (rgb[2] + band * 8) & 255;
          }
        }
        const png = Buffer.concat([sig, tChunk('IHDR', ihdr), tChunk('IDAT', tzlib.deflateSync(raw)), tChunk('IEND', Buffer.alloc(0))]);
        fs.writeFileSync(file, png);
      };
      const tDir = path.join(p101, '06_EXPORT输出成片', '08_RC40缩略图');
      const tSeqDir = path.join(tDir, 'RC40缩略图序列');
      const tDirNamedMp4 = path.join(tDir, 'RC40目录.mp4');
      const tOutsideFile = path.join(ledgerRoot, 'rc40_outside_not_ledger.png');
      const tUserData = String(process.env.PST_USER_DATA || '');
      const tCacheDir = tUserData ? path.join(tUserData, 'thumbnails') : '';
      const tState = { restored: false };
      try {
        fs.rmSync(tDir, { recursive: true, force: true });
        fs.mkdirSync(tSeqDir, { recursive: true });
        fs.mkdirSync(tDirNamedMp4, { recursive: true });
        const tImg = path.join(tDir, 'RC40缩略图_横图.png');
        const tPortrait = path.join(tDir, 'RC40缩略图_竖图.png');
        const tBad = path.join(tDir, 'RC40缩略图_坏图.png');
        const tAudio = path.join(tDir, 'RC40缩略图_音频.wav');
        const tText = path.join(tDir, 'RC40缩略图_文本.txt');
        const tSeq1 = path.join(tSeqDir, 'rc40seq_0001.png');
        const tSeq2 = path.join(tSeqDir, 'rc40seq_0002.png');
        tMakePng(tImg, 480, 270, [200, 60, 60]);
        tMakePng(tPortrait, 180, 360, [50, 110, 210]);
        tMakePng(tSeq1, 320, 180, [40, 180, 90]);
        tMakePng(tSeq2, 320, 180, [180, 150, 40]);
        tMakePng(tOutsideFile, 160, 90, [90, 90, 90]);
        fs.writeFileSync(tBad, Buffer.from('not a real png image'));
        fs.writeFileSync(tAudio, Buffer.alloc(128, 3));
        fs.writeFileSync(tText, 'not media');
        const tBase = Date.now() + 500;
        [[tImg, 0], [tPortrait, 1], [tBad, 2], [tAudio, 3], [tText, 4], [tSeq2, 5], [tSeq1, 6]].forEach(([f, i]) => {
          const d = new Date(tBase - i * 1000);
          fs.utimesSync(f, d, d);
        });

        await js('window.__pst.loadRecentOutputs(true)');
        const tScanOk = await waitJs('(function(){var i=window.__pst.recentOutputsInfo();return !!(i&&i.loaded&&!i.loading&&!i.scanning&&!i.partial&&i.rows&&i.rows.some(function(r){return r.fileName==="RC40缩略图_横图.png";})&&i.rows.some(function(r){return r.kind==="sequence"&&r.first==="rc40seq_0001.png";}));})()', 20000);
        await sleep(260);
        const tInfo1 = await js('window.__pst.recentOutputsInfo()');
        const tFindInfo = fn => (tInfo1.rows || []).filter(fn)[0] || null;
        const tRowImg = tFindInfo(r => r.fileName === 'RC40缩略图_横图.png');
        const tRowPortrait = tFindInfo(r => r.fileName === 'RC40缩略图_竖图.png');
        const tRowBad = tFindInfo(r => r.fileName === 'RC40缩略图_坏图.png');
        const tRowAudio = tFindInfo(r => r.fileName === 'RC40缩略图_音频.wav');
        const tRowSeq = tFindInfo(r => r.kind === 'sequence' && r.first === 'rc40seq_0001.png');
        const tRowMiss = tFindInfo(r => r.fileName === '缺失_RC39.mp4');
        const tRowKeysOk = !!(tRowImg && tRowPortrait && tRowBad && tRowAudio && tRowSeq);
        check(!!tRowSeq && Math.abs(Number(tRowSeq.firstMtimeMs) - fs.statSync(tSeq1).mtimeMs) < 0.01 && Number(tRowSeq.firstSize) === fs.statSync(tSeq1).size,
          'RC40 缩略图 P3：桌面最近产出序列行携带首帧 mtime/size（供渲染签名与缓存键跟随首帧）',
          JSON.stringify({ firstMtimeMs: tRowSeq && tRowSeq.firstMtimeMs, statMtimeMs: fs.statSync(tSeq1).mtimeMs, firstSize: tRowSeq && tRowSeq.firstSize, statSize: fs.statSync(tSeq1).size }));
        const tSeqProbe = await js('(function(){var base={projPath:' + JSON.stringify(p101) + ',fullPath:' + JSON.stringify(tSeqDir) + ',relPath:"",kind:"sequence",first:"rc40seq_0001.png",last:"rc40seq_0002.png",prefix:"rc40seq_",typeKey:"sequence",mtimeMs:111,size:222,firstMtimeMs:333,firstSize:444};var a=recentOutThumbInfo(base);var b=recentOutThumbInfo(Object.assign({},base,{mtimeMs:9999,size:8888}));var c=recentOutThumbInfo(Object.assign({},base,{firstMtimeMs:334}));var d=recentOutThumbInfo(Object.assign({},base,{firstSize:445}));var e=recentOutThumbInfo(Object.assign({},base,{firstMtimeMs:0,firstSize:0,mtimeMs:555,size:666}));var f=recentOutThumbInfo(Object.assign({},base,{firstMtimeMs:0,firstSize:0,mtimeMs:777,size:888}));var h=recentOutThumbInfo(Object.assign({},base,{firstMtimeMs:555,firstSize:666,mtimeMs:999,size:888}));var g=recentOutThumbInfo(Object.assign({},base,{first:""}));return {sig:a&&a.sig,sameAgg:!!(a&&b&&a.sig===b.sig),diffFirstM:!!(a&&c&&a.sig!==c.sig),diffFirstSize:!!(a&&d&&a.sig!==d.sig),fallback:!!(e&&f&&h&&e.sig!==f.sig&&e.sig===h.sig),noFirst:g===null,payload:a&&a.payload};})()');
        check(!!tSeqProbe && !!tSeqProbe.sig && tSeqProbe.sameAgg === true && tSeqProbe.diffFirstM === true && tSeqProbe.diffFirstSize === true && tSeqProbe.fallback === true && tSeqProbe.noFirst === true && !!tSeqProbe.payload && tSeqProbe.payload.kind === 'sequence' && tSeqProbe.payload.first === 'rc40seq_0001.png',
          'RC40 缩略图 P3：渲染层序列缩略图签名优先使用首帧路径/mtime/size（聚合 mtime/size 变化不换签名；首帧变化换签名；无首帧不发请求）',
          JSON.stringify(tSeqProbe));
        const tDrain0 = await waitJs('(function(){var t=window.__pst.recentThumbsInfo();return !!(t&&t.active===0&&t.queue===0);})()', 4000).catch(() => false);
        await js('(function(){var sc=document.querySelector(".page[data-page=\\"recent\\"] .scroll");if(sc)sc.scrollTop=0;return true;})()');
        const tWaitPrefix = '(function(){var d=window.__pst.recentOutputsDom();if(!d)return false;var by={};d.rows.forEach(function(r){by[r.key]=r;});var a=by[' + JSON.stringify(tRowImg ? tRowImg.key : '') + '],p=by[' + JSON.stringify(tRowPortrait ? tRowPortrait.key : '') + '],s=by[' + JSON.stringify(tRowSeq ? tRowSeq.key : '') + '],b=by[' + JSON.stringify(tRowBad ? tRowBad.key : '') + '];return !!(a&&a.thumb&&a.thumb.loaded&&a.thumb.hasImg&&p&&p.thumb&&p.thumb.loaded&&p.thumb.hasImg&&s&&s.thumb&&s.thumb.loaded&&s.thumb.hasImg&&b&&b.thumb&&b.thumb.failed&&!b.thumb.hasImg);})()';
        const tLoadedOk = await waitJs(tWaitPrefix, 20000);
        await sleep(220);
        const tDom1 = await js('window.__pst.recentOutputsDom()');
        const tThumbs1 = await js('window.__pst.recentThumbsInfo()');
        const tDomByKey = {};
        (tDom1.rows || []).forEach(r => { tDomByKey[r.key] = r; });
        const dImg = tDomByKey[tRowImg && tRowImg.key];
        const dPortrait = tDomByKey[tRowPortrait && tRowPortrait.key];
        const dBad = tDomByKey[tRowBad && tRowBad.key];
        const dAudio = tDomByKey[tRowAudio && tRowAudio.key];
        const dSeq = tDomByKey[tRowSeq && tRowSeq.key];
        const dMiss = tDomByKey[tRowMiss && tRowMiss.key];
        const tMainStats1 = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        check(tScanOk && tRowKeysOk && tLoadedOk && !!dImg && !!dPortrait && !!dBad && !!dAudio && !!dSeq,
          'RC40 缩略图：真实 PNG/序列产出刷新后自动懒加载，横图/竖图/序列加载成功，坏图失败回退',
          JSON.stringify({ scan: tScanOk, loaded: tLoadedOk, keys: tRowKeysOk, rows: { img: tRowImg && tRowImg.key, portrait: tRowPortrait && tRowPortrait.key, seq: tRowSeq && tRowSeq.key, bad: tRowBad && tRowBad.key, audio: tRowAudio && tRowAudio.key }, dom: { img: dImg && dImg.thumb, portrait: dPortrait && dPortrait.thumb, seq: dSeq && dSeq.thumb, bad: dBad && dBad.thumb, audioThumb: dAudio && dAudio.thumb }, stats: tThumbs1, main: tMainStats1 }));
        check(!!dImg && !!dImg.thumb && dImg.thumb.loaded && dImg.thumb.hasImg &&
          /^data:image\/jpeg;base64,/.test(dImg.thumb.imgSrc || '') && dImg.thumb.imgLen > 100 &&
          dImg.thumb.w === 96 && dImg.thumb.h === 54 && parseFloat(dImg.thumb.radius) >= 5 &&
          dImg.thumb.imgW > 50 && dImg.thumb.imgH > 25 && dImg.thumb.imgW <= 96 && dImg.thumb.imgH <= 54 &&
          !!dImg.ic && dImg.ic.opacity === '0' && dImg.ic.pathCount > 0,
          'RC44 缩略图：桌面最近产出横图行盒子 96×54、圆角、data:image/jpeg 生效，底下的彩色类型图标保留 DOM 但透明隐藏',
          JSON.stringify({ thumb: dImg && dImg.thumb, ic: dImg && dImg.ic && { opacity: dImg.ic.opacity, pathCount: dImg.ic.pathCount } }));
        check(!!dPortrait && !!dPortrait.thumb && dPortrait.thumb.loaded && dPortrait.thumb.w === 96 && dPortrait.thumb.h === 54 &&
          !!dSeq && !!dSeq.thumb && dSeq.thumb.loaded && dSeq.thumb.w === 96 && dSeq.thumb.h === 54 &&
          !!dSeq.ic && dSeq.ic.opacity === '0',
          'RC44 缩略图：竖图与序列行同样使用 96×54 缩略图（序列取首帧生成）',
          JSON.stringify({ portrait: dPortrait && dPortrait.thumb, seq: dSeq && dSeq.thumb }));
        check(!!dBad && !!dBad.thumb && dBad.thumb.failed === true && dBad.thumb.hasImg === false && dBad.thumb.loaded === false &&
          !!dBad.ic && dBad.ic.opacity !== '0' && dBad.ic.pathCount > 0 && dBad.thumb.w === 96 && dBad.thumb.h === 54,
          'RC40 缩略图：坏图生成失败时回退原彩色类型图标（无破图 img、图标可见、盒子不抖动）',
          JSON.stringify({ bad: dBad && dBad.thumb, ic: dBad && dBad.ic && { opacity: dBad.ic.opacity, cls: dBad.ic.cls } }));
        check(!!dAudio && dAudio.thumb === null && !!dAudio.ic && dAudio.ic.cls.indexOf('rout-ic-audio') >= 0 && dAudio.ic.opacity !== '0',
          'RC40 缩略图：音频行不请求缩略图，保持原彩色类型图标与原 34×34 图标布局',
          JSON.stringify({ audio: dAudio && { thumb: dAudio.thumb, ic: dAudio.ic && { cls: dAudio.ic.cls, opacity: dAudio.ic.opacity } } }));
        check((!dMiss || dMiss.thumb === null) && tRowMiss && tRowMiss.missing === true,
          'RC40 缩略图：缺失产出行不请求缩略图（缺失行保留原置灰图标）',
          JSON.stringify({ hasRow: !!dMiss, missing: tRowMiss && tRowMiss.missing, thumb: dMiss && dMiss.thumb }));
        check(!!dImg && !!dAudio && Math.abs((dImg.h || 0) - (dAudio.h || 0)) <= 1 && (dImg.h || 0) >= 40 && (dAudio.h || 0) >= 40,
          'RC44 缩略图：带缩略图行高与普通行一致，不撑高列表行（96×54 盒子适配既有行密度）',
          JSON.stringify({ imgRowH: dImg && dImg.h, audioRowH: dAudio && dAudio.h }));
        check(!!tThumbs1 && tThumbs1.maxActive <= 3 && tThumbs1.requests > 0 && tThumbs1.requests < 60 && tThumbs1.domNodes > 0 &&
          tThumbs1.memOk >= 3 && tThumbs1.memFail >= 1,
          'RC40 缩略图：仅对当前可见/近邻行懒加载（请求数远小于总行数），并发上限 ≤3，渲染层内存缓存记录成功/失败',
          JSON.stringify(tThumbs1));
        check(!!tMainStats1 && tMainStats1.generated === 3 && tMainStats1.failures >= 1 && tMainStats1.maxActive <= 2 &&
          !!tThumbs1 && tMainStats1.requests === tThumbs1.requests,
          'RC40 缩略图：主进程按需生成并缓存（横图/竖图/序列首帧各 1 次，渲染层缓存避免重复请求），并发队列默认 ≤2',
          JSON.stringify({ main: tMainStats1, renderer: tThumbs1 && { requests: tThumbs1.requests } }));

        /* 右侧详情预览：与行缩略图同源、同尺寸盒 240×135；重绘不重复生成 */
        const tGenBeforeInsp = tMainStats1 ? tMainStats1.generated : 0;
        const tClickImg = await js('(function(){var rows=document.querySelectorAll(".page[data-page=\\"recent\\"] .recent-out-row");for(var i=0;i<rows.length;i++){if(rows[i].dataset.outKey===' + JSON.stringify(tRowImg ? tRowImg.key : '') + '){rows[i].click();return true;}}return false;})()');
        const tInspLoaded = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&d.inspectorVisible&&d.inspector&&d.inspector.preview&&d.inspector.preview.loaded&&d.inspector.preview.hasImg);})()', 8000);
        await sleep(220);
        const tDom2 = await js('window.__pst.recentOutputsDom()');
        const tMainStats2 = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        const tInspPrev = tDom2 && tDom2.inspector && tDom2.inspector.preview;
        check(tClickImg === true && tInspLoaded && !!tInspPrev && tInspPrev.loaded && tInspPrev.hasImg &&
          /^data:image\/jpeg;base64,/.test(tInspPrev.imgSrc || '') && tInspPrev.imgLen > 100 &&
          tInspPrev.w === 240 && tInspPrev.h === 135 &&
          !!tMainStats2 && tMainStats2.generated === tGenBeforeInsp,
          'RC44 缩略图：点击行打开右侧详情，顶部 240×135 预览使用同一份缓存 data URL；重绘不重复生成',
          JSON.stringify({ click: tClickImg, preview: tInspPrev, before: tGenBeforeInsp, after: tMainStats2 && tMainStats2.generated, stats: tMainStats2 }));

        /* 直接 IPC：缓存命中、尺寸比例、连续两次不重复生成 */
        const tImgPayload = { projectPath: p101, fullPath: tImg, relPath: '', kind: 'file', first: '', prefix: '' };
        const tImgR1 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tImgPayload) + ')');
        const tImgR2 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tImgPayload) + ')');
        const tPortraitPayload = { projectPath: p101, fullPath: tPortrait, relPath: '', kind: 'file', first: '', prefix: '' };
        const tPortraitR = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tPortraitPayload) + ')');
        const tSeqPayload = { projectPath: p101, fullPath: tSeqDir, relPath: '', kind: 'sequence', first: 'rc40seq_0001.png', prefix: 'rc40seq_' };
        const tSeqR1 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tSeqPayload) + ')');
        const tMainStats3 = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        check(!!tImgR1 && tImgR1.ok === true && tImgR1.cacheHit === true && !!tImgR2 && tImgR2.ok === true && tImgR2.cacheHit === true &&
          tImgR1.dataUrl === tImgR2.dataUrl && tImgR1.width <= 480 && tImgR1.height <= 480 && tImgR1.width > 0 && tImgR1.height > 0 &&
          tImgR1.width === 480 && tImgR1.height === 270 && /^v2-480-[0-9a-f]{40}$/.test(String(tImgR1.key || '')) &&
          Math.abs(tImgR1.width / tImgR1.height - 16 / 9) <= 0.08 &&
          (!tMainStats3 || tMainStats3.generated === tGenBeforeInsp),
          'RC44 缩略图 IPC：已加载图片再次请求直接命中缓存（cacheHit=true、不增加生成次数），横图保持 16:9 且最长边 480（键 v2-480-<sha1>）',
          JSON.stringify({ r1: { ok: tImgR1 && tImgR1.ok, hit: tImgR1 && tImgR1.cacheHit, w: tImgR1 && tImgR1.width, h: tImgR1 && tImgR1.height, bytes: tImgR1 && tImgR1.bytes, key: tImgR1 && tImgR1.key }, r2: { hit: tImgR2 && tImgR2.cacheHit }, portrait: { ok: tPortraitR && tPortraitR.ok, w: tPortraitR && tPortraitR.width, h: tPortraitR && tPortraitR.height }, seq: { ok: tSeqR1 && tSeqR1.ok, hit: tSeqR1 && tSeqR1.cacheHit, w: tSeqR1 && tSeqR1.width, h: tSeqR1 && tSeqR1.height }, main: tMainStats3 }));
        check(!!tPortraitR && tPortraitR.ok === true && tPortraitR.width > 0 && tPortraitR.height > 0 &&
          tPortraitR.width <= 480 && tPortraitR.height <= 480 && tPortraitR.width === 240 && tPortraitR.height === 480 &&
          Math.abs(tPortraitR.width / tPortraitR.height - 0.5) <= 0.08,
          'RC44 缩略图 IPC：竖图缩略图保持竖图比例（最长边 480，不拉伸变形）',
          JSON.stringify({ portrait: tPortraitR && { ok: tPortraitR.ok, w: tPortraitR.width, h: tPortraitR.height, bytes: tPortraitR.bytes } }));
        check(!!tSeqR1 && tSeqR1.ok === true && tSeqR1.cacheHit === true && tSeqR1.width > 0 && tSeqR1.height > 0 &&
          tSeqR1.width === 480 && tSeqR1.height === 270 && /^v2-480-[0-9a-f]{40}$/.test(String(tSeqR1.key || '')),
          'RC40 缩略图 IPC：序列行（首帧）命中缓存并返回有效缩略图',
          JSON.stringify({ seq: tSeqR1 && { ok: tSeqR1.ok, hit: tSeqR1.cacheHit, w: tSeqR1.width, h: tSeqR1.height, key: tSeqR1.key } }));

        /* 序列：第二帧 mtime 变化不失效；首帧 mtime 变化换键重新生成 */
        const tSeqKey1 = tSeqR1 && tSeqR1.key;
        const tOld2 = new Date(Date.now() - 60000);
        fs.utimesSync(tSeq2, tOld2, tOld2);
        const tSeqR2 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tSeqPayload) + ')');
        const tOld1 = new Date(Date.now() - 120000);
        fs.utimesSync(tSeq1, tOld1, tOld1);
        const tSeqR3 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tSeqPayload) + ')');
        const tMainStats4 = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        check(!!tSeqR2 && tSeqR2.ok === true && tSeqR2.cacheHit === true && tSeqR2.key === tSeqKey1 &&
          !!tSeqR3 && tSeqR3.ok === true && tSeqR3.cacheHit === false && tSeqR3.key !== tSeqKey1 &&
          (!tMainStats3 || !tMainStats4 || tMainStats4.generated === tMainStats3.generated + 1),
          'RC40 缩略图：序列缓存键跟随首帧（改第二帧命中旧缓存；改首帧 mtime 换键并重新生成，生成次数 +1）',
          JSON.stringify({ key1: tSeqKey1, r2: tSeqR2 && { ok: tSeqR2.ok, hit: tSeqR2.cacheHit, key: tSeqR2.key }, r3: tSeqR3 && { ok: tSeqR3.ok, hit: tSeqR3.cacheHit, key: tSeqR3.key, w: tSeqR3.width, h: tSeqR3.height }, genBefore: tMainStats3 && tMainStats3.generated, genAfter: tMainStats4 && tMainStats4.generated }));

        /* 直接 IPC 安全：.. / 外部未登记 / 缺失 / 目录 / 音频 / 文本 / 序列无首帧 / 坏图 均失败且不生成 */
        const tOutsidePayload = { projectPath: p101, fullPath: tOutsideFile, relPath: '', kind: 'file', first: '', prefix: '' };
        const tDotDotPath = p101 + path.sep + '06_EXPORT输出成片' + path.sep + '..' + path.sep + '..' + path.sep + 'rc40_escape.png';
        const tDotDotPayload = { projectPath: p101, fullPath: tDotDotPath, relPath: '', kind: 'file', first: '', prefix: '' };
        const tMissingPayload = { projectPath: p101, fullPath: path.join(tDir, 'rc40_missing.png'), relPath: '', kind: 'file', first: '', prefix: '' };
        const tDirPayload = { projectPath: p101, fullPath: tDirNamedMp4, relPath: '', kind: 'file', first: '', prefix: '' };
        const tAudioPayload = { projectPath: p101, fullPath: tAudio, relPath: '', kind: 'file', first: '', prefix: '' };
        const tTextPayload = { projectPath: p101, fullPath: tText, relPath: '', kind: 'file', first: '', prefix: '' };
        const tSeqNoFirstPayload = { projectPath: p101, fullPath: tSeqDir, relPath: '', kind: 'sequence', first: '', prefix: 'rc40seq_' };
        const tSeqEscapePayload = { projectPath: p101, fullPath: tSeqDir, relPath: '', kind: 'sequence', first: '../escape.png', prefix: 'rc40seq_' };
        const tBadPayload = { projectPath: p101, fullPath: tBad, relPath: '', kind: 'file', first: '', prefix: '' };
        const tSecR = {};
        for (const [key, payload] of [['dotdot', tDotDotPayload], ['outside', tOutsidePayload], ['missing', tMissingPayload], ['dir', tDirPayload], ['audio', tAudioPayload], ['text', tTextPayload], ['seqNoFirst', tSeqNoFirstPayload], ['seqEscape', tSeqEscapePayload], ['bad', tBadPayload]]) {
          tSecR[key] = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(payload) + ')');
        }
        check(Object.keys(tSecR).every(k => tSecR[k] && tSecR[k].ok === false && !tSecR[k].dataUrl),
          'RC40 缩略图 IPC 安全：.. 路径 / 未登记项目外文件 / 缺失 / 目录 / 音频 / 文本 / 序列无首帧 / 首帧越界 / 坏图 全部返回 ok:false 且不返回数据',
          JSON.stringify(tSecR));

        /* 主题 / 缩放 / 窄窗（默认 1280 已命中 ≤1360 响应式）下缩略图盒子与布局稳定 */
        const tThemeBefore = await js('document.documentElement.getAttribute("data-theme")');
        await apply({ theme: 'dark' });
        await waitJs('(function(){return document.documentElement.getAttribute("data-theme")==="dark";})()', 4000);
        const tDarkOk = await waitJs('(function(){var d=window.__pst.recentOutputsDom();if(!d)return false;var row=d.rows.filter(function(r){return r.name==="RC40缩略图_横图.png";})[0];return !!(row&&row.thumb&&row.thumb.loaded&&row.thumb.w===96&&row.thumb.h===54);})()', 6000);
        const tDarkDom = await js('window.__pst.recentOutputsDom()');
        const tDarkRow = (tDarkDom.rows || []).filter(r => r.name === 'RC40缩略图_横图.png')[0] || null;
        const tOverflow = await js('(function(){var sc=document.querySelector(".page[data-page=\\"recent\\"] .scroll");return sc?{sw:sc.scrollWidth,cw:sc.clientWidth}:null;})()');
        check(tThemeBefore !== 'dark' ? (tDarkOk && !!tDarkRow && tDarkRow.thumb.loaded && tDarkRow.thumb.w === 96 && tDarkRow.thumb.h === 54 && !!tDarkRow.thumb.bg && tDarkRow.thumb.bg !== 'rgba(0, 0, 0, 0)') : (!!tDarkRow && tDarkRow.thumb.loaded),
          'RC44 缩略图：暗色主题下列表行缩略图保持 96×54 与有效底色，不破坏行布局',
          JSON.stringify({ themeBefore: tThemeBefore, row: tDarkRow && { thumb: tDarkRow.thumb, ic: tDarkRow.ic && { opacity: tDarkRow.ic.opacity } } }));
        check(!!tOverflow && tOverflow.sw <= tOverflow.cw + 2,
          'RC40 缩略图：默认 1280 窗口（命中 ≤1360 响应式）列表无横向溢出',
          JSON.stringify(tOverflow));
        if (tThemeBefore && tThemeBefore !== 'dark') await apply({ theme: tThemeBefore });
        else await apply({ theme: 'light' });

        /* 图片 mtime 变化 → 重新扫描后按新签名重新生成并加载（端到端失效） */
        const tGenBeforeMtime = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats().generated : 0;
        const tNewMtime = new Date(Date.now() + 5000);
        fs.utimesSync(tImg, tNewMtime, tNewMtime);
        await js('window.__pst.loadRecentOutputs(true)');
        const tMtimeReloaded = await waitJs('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();if(!i||!d)return false;var row=i.rows.filter(function(r){return r.fileName==="RC40缩略图_横图.png";})[0];if(!row)return false;var dr=d.rows.filter(function(r){return r.key===row.key;})[0];return !!(dr&&dr.thumb&&dr.thumb.loaded&&dr.thumb.sig&&dr.thumb.sig!==' + JSON.stringify(dImg ? dImg.thumb.sig : '') + ');})()', 20000);
        await sleep(180);
        const tGenAfterMtime = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats().generated : 0;
        const tMtimeDom = await js('window.__pst.recentOutputsDom()');
        const tMtimeRow = (tMtimeDom.rows || []).filter(r => r.name === 'RC40缩略图_横图.png')[0] || null;
        check(tMtimeReloaded && !!tMtimeRow && tMtimeRow.thumb && tMtimeRow.thumb.loaded && tGenAfterMtime > tGenBeforeMtime,
          'RC40 缩略图：图片 mtime 变化后刷新最近产出，渲染层签名更新并重新请求/生成缩略图',
          JSON.stringify({ reloaded: tMtimeReloaded, before: tGenBeforeMtime, after: tGenAfterMtime, row: tMtimeRow && tMtimeRow.thumb }));

        /* P2：坏缓存（仅首尾 JPEG 标记）不得当命中；主进程校验后删除并重新生成/失败 */
        const tCrypto = require('crypto');
        const tKeyOf = f => { const st = fs.statSync(f); return 'v2-480-' + tCrypto.createHash('sha1').update('v2-480|' + path.resolve(String(f)).toLowerCase() + '|' + st.size + '|' + st.mtimeMs).digest('hex'); };
        const tWeakJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);
        try { fs.mkdirSync(tCacheDir, { recursive: true }); } catch (e) {}
        const tCacheRegen = path.join(tDir, 'RC40缩略图_坏缓存重生成.png');
        const tCacheBadSrc = path.join(tDir, 'RC40缩略图_坏缓存坏源.png');
        const tCacheDisk = path.join(tDir, 'RC40缩略图_磁盘命中.png');
        tMakePng(tCacheRegen, 300, 200, [90, 170, 120]);
        tMakePng(tCacheDisk, 320, 180, [160, 90, 170]);
        fs.writeFileSync(tCacheBadSrc, Buffer.from('not a png for corrupt cache'));
        const tKeyRegen = tKeyOf(tCacheRegen);
        const tRegenCachePath = path.join(tCacheDir, tKeyRegen + '.jpg');
        fs.writeFileSync(tRegenCachePath, tWeakJpeg);
        const tStatsBeforeRegen = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        const tRegenPayload = { projectPath: p101, fullPath: tCacheRegen, relPath: '', kind: 'file', first: '', prefix: '' };
        const tRegenR1 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tRegenPayload) + ')');
        const tRegenBuf = fs.existsSync(tRegenCachePath) ? fs.readFileSync(tRegenCachePath) : null;
        const tRegenR2 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tRegenPayload) + ')');
        const tStatsAfterRegen = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        check(!!tRegenR1 && tRegenR1.ok === true && tRegenR1.cacheHit === false && /^data:image\/jpeg;base64,/.test(tRegenR1.dataUrl || '') &&
          tRegenR1.width === 480 && tRegenR1.height === 320 &&
          !!tRegenBuf && tRegenBuf.length > tWeakJpeg.length && tRegenBuf[0] === 0xff && tRegenBuf[1] === 0xd8 && tRegenBuf[tRegenBuf.length - 2] === 0xff && tRegenBuf[tRegenBuf.length - 1] === 0xd9 &&
          !!tStatsBeforeRegen && !!tStatsAfterRegen && tStatsAfterRegen.generated === tStatsBeforeRegen.generated + 1 && tStatsAfterRegen.failures === tStatsBeforeRegen.failures &&
          !!tRegenR2 && tRegenR2.ok === true && tRegenR2.cacheHit === true && tRegenR2.dataUrl === tRegenR1.dataUrl,
          'RC40 缩略图 P2：磁盘缓存仅有 JPEG 首尾标记（结构/解码无效）时不被当作命中，主进程校验失败删除并重新生成有效 JPEG，随后命中内存缓存',
          JSON.stringify({ r1: tRegenR1 && { ok: tRegenR1.ok, hit: tRegenR1.cacheHit, w: tRegenR1.width, h: tRegenR1.height, bytes: tRegenR1.bytes }, cacheBytes: tRegenBuf && tRegenBuf.length, weakBytes: tWeakJpeg.length, before: tStatsBeforeRegen && { gen: tStatsBeforeRegen.generated, fail: tStatsBeforeRegen.failures, diskHits: tStatsBeforeRegen.diskHits }, after: tStatsAfterRegen && { gen: tStatsAfterRegen.generated, fail: tStatsAfterRegen.failures, diskHits: tStatsAfterRegen.diskHits }, r2: tRegenR2 && { ok: tRegenR2.ok, hit: tRegenR2.cacheHit } }));
        const tKeyBadSrc = tKeyOf(tCacheBadSrc);
        const tBadSrcCachePath = path.join(tCacheDir, tKeyBadSrc + '.jpg');
        fs.writeFileSync(tBadSrcCachePath, tWeakJpeg);
        const tStatsBeforeBadSrc = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        const tBadSrcPayload = { projectPath: p101, fullPath: tCacheBadSrc, relPath: '', kind: 'file', first: '', prefix: '' };
        const tBadSrcR1 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tBadSrcPayload) + ')');
        const tBadSrcRemoved = !fs.existsSync(tBadSrcCachePath);
        const tBadSrcR2 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tBadSrcPayload) + ')');
        const tStatsAfterBadSrc = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        check(!!tBadSrcR1 && tBadSrcR1.ok === false && !tBadSrcR1.dataUrl && tBadSrcRemoved &&
          !!tBadSrcR2 && tBadSrcR2.ok === false && !tBadSrcR2.dataUrl &&
          !!tStatsBeforeBadSrc && !!tStatsAfterBadSrc && tStatsAfterBadSrc.failures === tStatsBeforeBadSrc.failures + 1 && tStatsAfterBadSrc.negativeHits === tStatsBeforeBadSrc.negativeHits + 1,
          'RC40 缩略图 P2：损坏缓存 + 无法解码的源文件返回失败并删除坏缓存，不产生空白成功结果；第二次请求走失败负缓存不重复生成',
          JSON.stringify({ r1: tBadSrcR1 && { ok: tBadSrcR1.ok, error: tBadSrcR1.error }, cacheRemoved: tBadSrcRemoved, r2: tBadSrcR2 && { ok: tBadSrcR2.ok, error: tBadSrcR2.error }, before: tStatsBeforeBadSrc, after: tStatsAfterBadSrc }));
        const tKeyDisk = tKeyOf(tCacheDisk);
        const tDiskCachePath = path.join(tCacheDir, tKeyDisk + '.jpg');
        fs.copyFileSync(tRegenCachePath, tDiskCachePath);
        const tStatsBeforeDisk = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        const tDiskPayload = { projectPath: p101, fullPath: tCacheDisk, relPath: '', kind: 'file', first: '', prefix: '' };
        const tDiskR = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(tDiskPayload) + ')');
        const tStatsAfterDisk = global.__pstThumbnailCache && global.__pstThumbnailCache.getStats ? global.__pstThumbnailCache.getStats() : null;
        check(!!tDiskR && tDiskR.ok === true && tDiskR.cacheHit === true && /^data:image\/jpeg;base64,/.test(tDiskR.dataUrl || '') &&
          tDiskR.width === tRegenR1.width && tDiskR.height === tRegenR1.height &&
          !!tStatsBeforeDisk && !!tStatsAfterDisk && tStatsAfterDisk.diskHits === tStatsBeforeDisk.diskHits + 1 && tStatsAfterDisk.generated === tStatsBeforeDisk.generated,
          'RC40 缩略图 P2：真实 Electron 生成的 JPEG 缓存再次从磁盘读取时结构解析与 nativeImage 解码一致，磁盘命中不重新生成',
          JSON.stringify({ disk: tDiskR && { ok: tDiskR.ok, hit: tDiskR.cacheHit, w: tDiskR.width, h: tDiskR.height }, before: tStatsBeforeDisk && { diskHits: tStatsBeforeDisk.diskHits, gen: tStatsBeforeDisk.generated }, after: tStatsAfterDisk && { diskHits: tStatsAfterDisk.diskHits, gen: tStatsAfterDisk.generated } }));

        /* P2：渲染端 img error → 隐藏破图、恢复原彩色类型图标、记录失败且重绘不重复请求 */
        const tErrInfoBefore = await js('window.__pst.recentThumbsInfo()');
        const tErrKey = (tMtimeRow && tMtimeRow.key) || (tRowImg && tRowImg.key) || '';
        const tErrRes = await js('(function(){var key=' + JSON.stringify(tErrKey) + ';var page=document.querySelector(".page[data-page=\\"recent\\"]");if(!page)return {ok:false,step:"no-page"};var rows=page.querySelectorAll(".recent-out-row");var row=null;for(var i=0;i<rows.length;i++){if(rows[i].dataset.outKey===key){row=rows[i];break;}}if(!row)return {ok:false,step:"no-row"};var th=row.querySelector(".rout-thumb");if(!th)return {ok:false,step:"no-thumb"};var img=th.querySelector("img.rout-thumb-img");if(!img)return {ok:false,step:"no-img"};img.dispatchEvent(new Event("error"));return {ok:true,key:key,sig:th.dataset.thumbSig||"",cls:String(th.className||""),hasImgAfter:!!th.querySelector("img.rout-thumb-img")};})()');
        await sleep(80);
        const tErrDom = await js('window.__pst.recentOutputsDom()');
        const tErrRow = (tErrDom.rows || []).filter(r => r.key === tErrKey)[0] || null;
        const tErrInfo = await js('window.__pst.recentThumbsInfo()');
        check(!!tErrRes && tErrRes.ok === true && tErrRes.hasImgAfter === false &&
          !!tErrRow && !!tErrRow.thumb && tErrRow.thumb.failed === true && tErrRow.thumb.loaded === false && tErrRow.thumb.hasImg === false &&
          tErrRow.thumb.w === 96 && tErrRow.thumb.h === 54 && !!tErrRow.ic && tErrRow.ic.opacity !== '0' && tErrRow.ic.pathCount > 0 &&
          !!tErrInfo && tErrInfo.requests === (tErrInfoBefore && tErrInfoBefore.requests) &&
          tErrInfo.memFail >= ((tErrInfoBefore && tErrInfoBefore.memFail) || 0) + 1 &&
          tErrInfo.memMaxChars === 4 * 1024 * 1024 && tErrInfo.memMaxEntries === 400 && tErrInfo.memChars <= tErrInfo.memMaxChars,
          'RC40 缩略图 P2：渲染层 img 解码失败（error）时移除破图并回退原彩色类型图标，内存缓存标记失败且不重复请求，内存缓存有字符上限',
          JSON.stringify({ res: tErrRes, row: tErrRow && { thumb: tErrRow.thumb, ic: tErrRow.ic && { opacity: tErrRow.ic.opacity, pathCount: tErrRow.ic.pathCount } }, before: tErrInfoBefore, after: tErrInfo }));
        const tErrReqBeforeRender = (tErrInfo && tErrInfo.requests) || 0;
        await js('(function(){render();return true;})()');
        const tErrRenderOk = await waitJs('(function(){var i=window.__pst.recentOutputsInfo();var d=window.__pst.recentOutputsDom();if(!i||!d||!i.loaded)return false;var key=' + JSON.stringify(tErrKey) + ';var dr=d.rows.filter(function(r){return r.key===key;})[0];return !!(dr&&dr.thumb&&dr.thumb.failed&&!dr.thumb.hasImg&&dr.ic&&dr.ic.opacity!=="0");})()', 4000);
        await sleep(120);
        const tErrInfo2 = await js('window.__pst.recentThumbsInfo()');
        check(tErrRenderOk && !!tErrInfo2 && tErrInfo2.requests === tErrReqBeforeRender && tErrInfo2.memFail >= ((tErrInfoBefore && tErrInfoBefore.memFail) || 0) + 1,
          'RC40 缩略图 P2：重绘后失败缩略图仍回退原彩色类型图标且从内存失败缓存恢复，不重复发 IPC 请求',
          JSON.stringify({ rendered: tErrRenderOk, reqBefore: tErrReqBeforeRender, after: tErrInfo2 }));

        /* 缓存只写 userData/thumbnails，且无残留 .tmp / 不写项目目录 */
        const tCacheNames = tCacheDir && fs.existsSync(tCacheDir) ? fs.readdirSync(tCacheDir) : [];
        const tJpgNames = tCacheNames.filter(n => /^v2-480-[0-9a-f]{40}\.jpg$/.test(n));
        const tTmpNames = tCacheNames.filter(n => /\.tmp$/i.test(n));
        const tJpegMagicOk = tJpgNames.length > 0 && tJpgNames.every(n => {
          try { const b = fs.readFileSync(path.join(tCacheDir, n)); return b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9; } catch (e) { return false; }
        });
        const tDirNames = fs.readdirSync(tDir);
        check(!!tCacheDir && fs.existsSync(tCacheDir) && tJpgNames.length >= 3 && tTmpNames.length === 0 && tJpegMagicOk &&
          !tDirNames.some(n => /\.jpg$/i.test(n)) && !tDirNames.includes('thumbnails'),
          'RC44 缩略图缓存只落在临时 userData/thumbnails（v2-480-<40hex>.jpg 合法 JPEG、无残留 .tmp），项目目录不写缓存文件',
          JSON.stringify({ cacheDir: tCacheDir, jpgs: tJpgNames.length, tmps: tTmpNames, magic: tJpegMagicOk, projectEntries: tDirNames }));
      } catch (e) {
        check(false, 'RC40 缩略图（桌面端）执行异常', e && (e.stack || e.message || e));
      } finally {
        if (tState) {
          try { fs.rmSync(tDir, { recursive: true, force: true }); } catch (e) {}
          try { fs.rmSync(tOutsideFile, { force: true }); } catch (e) {}
        }
      }

      /* ================================================================
         RC44 桌面端：最近动态命名 / 产出检查器统一 + 240×135 预览 / 来源工程 .ro-row 统一 /
         列表缩略图（最近产出 96×54、项目详情 64×36、失败回退）/ 编辑状态与备注跨视图一致 /
         空态·缺失来源态 / 缩略图 v2-480 键与旧缓存不再命中
         ================================================================ */
      const r44Crypto = require('crypto');
      const r44Dir = path.join(p101, '06_EXPORT输出成片', '09_RC44桌面检查');
      const r44Png = path.join(r44Dir, 'RC44桌面_检查器图.png');
      const r44Bad = path.join(r44Dir, 'RC44桌面_坏图.png');
      let r44RestoreSrc = null;
      let r44LegacyCleanup = '';
      try {
        fs.mkdirSync(r44Dir, { recursive: true });
        tMakePng(r44Png, 480, 270, [70, 140, 200]);
        fs.writeFileSync(r44Bad, Buffer.from('not a png image'));
        const r44Base = Date.now() + 400;
        fs.utimesSync(r44Png, new Date(r44Base), new Date(r44Base));
        fs.utimesSync(r44Bad, new Date(r44Base - 1200), new Date(r44Base - 1200));
        /* 全量回归中 fixture 生成与台账模式启动可能相隔数分钟：抬高终稿文件 mtime，避免被后续大目录测试的新文件挤出最近产出上限。 */
        try { const r44FinT = new Date(r44Base + 600); fs.utimesSync(fullIn(p101, rels.finalRel), r44FinT, r44FinT); } catch (e) {}

        await js('(function(){window.__rc44Push=[];if(!window.__rc44PushHook){window.__rc44PushHook=true;window.api.onRecentOutputsUpdated(function(p){try{window.__rc44Push.push({active:!!(p&&p.active),pushCount:Number(p&&p.pushCount)||0,scanCount:Number(p&&p.scanCount)||0,rows:(p&&p.rows||[]).map(function(r){return {key:r.key||"",outputKey:r.outputKey||"",projId:r.projId||"",fileName:r.fileName||"",status:r.status||"",note:r.note||"",sourceLabel:r.sourceLabel||"",hasSource:!!r.hasSource};})});}catch(e){}});}return true;})()');

        /* 1) 最近动态命名：页头 / 侧栏导航改名，子页签保持「最近改动 | 最近产出」 */
        await apply({ page: 'recent', recentView: 'changes', query: '' });
        const r44Head = await js('(function(){var page=document.querySelector(".page[data-page=\\"recent\\"]");var sw=page?Array.prototype.map.call(page.querySelectorAll(".viewswitch [data-seg=\\"recentView\\"]"),function(b){return b.textContent.replace(/\\s+/g," ").trim();}):[];var grp=page?page.querySelector(".viewswitch"):null;var h=page?page.querySelector(".ph-title"):null;return {title:h?h.textContent.trim():"",tag:h?h.tagName:"",nav:window.__pst.sidebarNavLabels(),navItems:window.__pst.navItems(),sw:sw,swAria:grp?grp.getAttribute("aria-label"):""};})()');
        check(!!r44Head && r44Head.title === '最近动态' && r44Head.tag === 'H1' &&
          r44Head.nav.join('/') === '最近动态/全部项目/项目详情' &&
          r44Head.navItems.indexOf('recent:最近动态') >= 0 &&
          r44Head.sw.join('/') === '最近改动/最近产出' && r44Head.swAria === '最近改动与最近产出',
          'RC44 B5：页头 H1 与主导航改名「最近动态」，子页签保持「最近改动 | 最近产出」',
          JSON.stringify(r44Head));

        /* 2) 准备：刷新最近产出（关闭聚焦过滤），找到 P101 新图与台账终稿行 */
        await apply({ page: 'recent', recentView: 'outputs', recentOutQuery: '' });
        const r44Focus0 = await js('window.__pst.recentOutputsInfo()');
        if (r44Focus0 && r44Focus0.focusActive) {
          await click('.recent-outputs-toolbar [data-act="recent-out-focus-current"]');
          await sleep(220);
        }
        await js('window.__pst.loadRecentOutputs(true)');
        const r44Loaded = await waitJs('(function(){var i=window.__pst.recentOutputsInfo();return !!(i&&i.loaded&&!i.loading&&!i.scanning&&!i.partial&&i.rows.some(function(r){return r.fileName==="RC44桌面_检查器图.png"&&r.projId==="P101";})&&i.rows.some(function(r){return r.fileName==="星河汽车_VF_1080p.mp4"&&r.projId==="P101";}));})()', 30000);
        const r44Info0 = await js('window.__pst.recentOutputsInfo()');
        const r44ImgRow = (r44Info0.rows || []).filter(r => r.projId === 'P101' && r.fileName === 'RC44桌面_检查器图.png')[0] || null;
        const r44BadRow = (r44Info0.rows || []).filter(r => r.projId === 'P101' && r.fileName === 'RC44桌面_坏图.png')[0] || null;
        const r44FinalRow = (r44Info0.rows || []).filter(r => r.projId === 'P101' && r.fileName === '星河汽车_VF_1080p.mp4')[0] || null;
        check(r44Loaded && !!r44ImgRow && !!r44BadRow && !!r44FinalRow && r44ImgRow.projPath === p101 &&
          r44ImgRow.typeKey === 'image' && r44BadRow.typeKey === 'image' &&
          !!r44FinalRow.fullPath && r44FinalRow.fullPath === fullIn(p101, rels.finalRel) && r44FinalRow.hasSource === true,
          'RC44 桌面端准备：临时 P101 新图/坏图/台账终稿行进入最近产出',
          JSON.stringify({ loaded: r44Loaded, img: r44ImgRow && { k: r44ImgRow.key, t: r44ImgRow.typeKey }, bad: r44BadRow && { k: r44BadRow.key, t: r44BadRow.typeKey }, fin: r44FinalRow && { k: r44FinalRow.key, ok: r44FinalRow.outputKey, src: r44FinalRow.sourceLabel } }));

        const r44SelectKey = key => js('(function(){var rows=document.querySelectorAll(".page[data-page=\\"recent\\"] .recent-out-row");for(var i=0;i<rows.length;i++){if(rows[i].dataset.outKey===' + JSON.stringify(key) + '){var n=rows[i].querySelector(".rout-name");if(n){n.click();return true;}rows[i].click();return true;}}return false;})()');
        const r44InspSel = async kind => (kind === 'recent'
          ? '.page[data-page="recent"] #inspector[data-insp-kind="recent-output"]'
          : '.page-detail #inspector[data-insp-kind="output"]');
        const r44ProbeJs = sel => '(function(){var insp=document.querySelector(' + JSON.stringify(sel) + ');if(!insp)return null;var pv=insp.querySelector(".rout-preview");var im=pv?pv.querySelector("img.rout-thumb-img"):null;var pr=pv?pv.getBoundingClientRect():null;var srcRow=insp.querySelector("[data-insp-sec=\\"source\\"] .ro-row.osrc-row");var acts=Array.prototype.map.call(insp.querySelectorAll(".acts button[data-act]"),function(b){return {act:b.dataset.act||"",text:b.textContent.replace(/\\s+/g," ").trim(),disabled:!!b.disabled,aria:b.getAttribute("aria-label")||""};});var kv={};Array.prototype.forEach.call(insp.querySelectorAll("dl.kv"),function(dl){var kids=dl.children;for(var ki=0;ki+1<kids.length;ki+=2){if(kids[ki].tagName==="DT"&&kids[ki+1].tagName==="DD")kv[kids[ki].textContent.trim()]=kids[ki+1].textContent.replace(/\\s+/g," ").trim();}});var selEl=insp.querySelector("#output-status-select");var ta=insp.querySelector("#output-note-edit");return {kind:insp.dataset.inspKind||"",title:(insp.querySelector(".insp-title")||{}).textContent||"",sections:Array.prototype.map.call(insp.querySelectorAll("[data-insp-sec]"),function(s){return s.dataset.inspSec||"";}),preview:pv?{scope:pv.dataset.thumbScope||"",sig:pv.dataset.thumbSig||"",loaded:pv.classList.contains("is-loaded"),failed:pv.classList.contains("is-failed"),hasImg:!!im,imgSrc:im?String(im.getAttribute("src")||"").slice(0,32):"",imgLen:im?String(im.getAttribute("src")||"").length:0,w:Math.round(pr.width),h:Math.round(pr.height)}:null,acts:acts,statusOptions:selEl?Array.prototype.map.call(selEl.options,function(o){return o.value+":"+o.textContent;}):[],statusValue:selEl?selEl.value:null,hasNote:!!ta,noteVal:ta?ta.value:"",hasSave:!!insp.querySelector("#output-note-save"),kv:kv,source:srcRow?{rowCls:String(srcRow.className||""),name:(insp.querySelector(".osrc-name")||{}).textContent||"",ver:(insp.querySelector(".osrc-ver")||{}).textContent||"",mode:(insp.querySelector(".osrc-mode")||{}).textContent||"",host:(insp.querySelector(".osrc-host")||{}).textContent||"",path:(insp.querySelector(".osrc-path")||{}).textContent||"",pathTitle:(insp.querySelector(".osrc-path")||{}).title||"",iconCount:insp.querySelectorAll("[data-insp-sec=\\"source\\"] .ro-ic").length,openDisabled:!!(insp.querySelector("[data-act=\\"open-source\\"]")&&insp.querySelector("[data-act=\\"open-source\\"]").disabled),linkText:(insp.querySelector("[data-act=\\"link-open\\"]")||{}).textContent||"",miss:(insp.querySelector(".osrc-miss")||{}).textContent||""}:null,emptyTxt:(insp.querySelector(".osrc-empty-txt")||{}).textContent||"",hasOldCard:!!insp.querySelector(".osrc-card")};})()';
        const r44InspProbe = sel => js(r44ProbeJs(sel));
        const r44DetailThumbJs = (key, name) => '(function(){var rows=document.querySelectorAll(".page-detail .orow");for(var i=0;i<rows.length;i++){var hit=' + JSON.stringify(key) + '?rows[i].dataset.key===' + JSON.stringify(key) + ':(rows[i].querySelector(".rname")||{}).textContent===' + JSON.stringify(name) + ';if(hit){var th=rows[i].querySelector(".orow-thumb.rout-thumb");if(!th)return {row:true,thumb:false};var r=th.getBoundingClientRect();var im=th.querySelector("img.rout-thumb-img");var ic=th.querySelector(".rout-ic");return {row:true,thumb:true,cls:String(th.className||""),scope:th.dataset.thumbScope||"",sig:th.dataset.thumbSig||"",loaded:th.classList.contains("is-loaded"),failed:th.classList.contains("is-failed"),hasImg:!!im,imgSrc:im?String(im.getAttribute("src")||"").slice(0,32):"",imgLen:im?String(im.getAttribute("src")||"").length:0,w:Math.round(r.width),h:Math.round(r.height),icOpacity:ic?getComputedStyle(ic).opacity:"",icCount:ic?ic.querySelectorAll("path,circle,rect").length:0};}}return {row:false};})()';
        const r44DetailThumb = (key, name) => js(r44DetailThumbJs(key, name));
        const r44DetailScrollTo = (key, name) => js('(function(){var rows=document.querySelectorAll(".page-detail .orow");for(var i=0;i<rows.length;i++){var hit=' + JSON.stringify(key) + '?rows[i].dataset.key===' + JSON.stringify(key) + ':(rows[i].querySelector(".rname")||{}).textContent===' + JSON.stringify(name) + ';if(hit){try{rows[i].scrollIntoView({block:"center"});}catch(e){}return true;}}return false;})()');

        /* 3) 最近产出检查器：240×135 预览、列表 96×54 缩略图（坏图回退图标）、未关联来源空态 */
        const r44ClickImg = await r44SelectKey(r44ImgRow.key);
        const r44RecImgReady = await waitJs('(function(){var d=window.__pst.recentOutputsDom();if(!d||!d.inspector)return false;var by={};d.rows.forEach(function(x){by[x.key]=x;});var r=by[' + JSON.stringify(r44ImgRow.key) + '],b=by[' + JSON.stringify(r44BadRow.key) + '];return !!(d.inspectorVisible&&d.inspector.title==="RC44桌面_检查器图.png"&&d.inspector.preview&&d.inspector.preview.loaded&&r&&r.thumb&&r.thumb.loaded&&r.thumb.w===96&&r.thumb.h===54&&b&&b.thumb&&b.thumb.failed&&b.thumb.w===96&&b.thumb.h===54);})()', 20000);
        await sleep(200);
        const r44RecDom1 = await js('window.__pst.recentOutputsDom()');
        const r44RecImgRowDom = ((r44RecDom1 && r44RecDom1.rows) || []).filter(r => r.key === r44ImgRow.key)[0] || null;
        const r44RecBadRowDom = ((r44RecDom1 && r44RecDom1.rows) || []).filter(r => r.key === r44BadRow.key)[0] || null;
        const r44RecImgInsp = await r44InspProbe(await r44InspSel('recent'));
        const r44RecImgInfo = await js('window.__pst.outputInspectorInfo()');
        check(r44ClickImg && r44RecImgReady && !!r44RecImgRowDom && !!r44RecImgRowDom.thumb && r44RecImgRowDom.thumb.loaded &&
          r44RecImgRowDom.thumb.w === 96 && r44RecImgRowDom.thumb.h === 54 && r44RecImgRowDom.thumb.hasImg &&
          /^data:image\/jpeg;base64,/.test(r44RecImgRowDom.thumb.imgSrc || '') && r44RecImgRowDom.thumb.imgLen > 100 &&
          !!r44RecBadRowDom && !!r44RecBadRowDom.thumb && r44RecBadRowDom.thumb.failed === true && r44RecBadRowDom.thumb.hasImg === false &&
          r44RecBadRowDom.thumb.w === 96 && r44RecBadRowDom.thumb.h === 54 && !!r44RecBadRowDom.ic && r44RecBadRowDom.ic.opacity !== '0' && r44RecBadRowDom.ic.pathCount > 0,
          'RC44 B7：最近产出列表缩略图 96×54 加载成功；坏图行失败回退彩色类型图标（同 96×54 不塌陷）',
          JSON.stringify({ ready: r44RecImgReady, img: r44RecImgRowDom && { thumb: r44RecImgRowDom.thumb, ic: r44RecImgRowDom.ic && { op: r44RecImgRowDom.ic.opacity, pc: r44RecImgRowDom.ic.pathCount } }, bad: r44RecBadRowDom && { thumb: r44RecBadRowDom.thumb, ic: r44RecBadRowDom.ic && { op: r44RecBadRowDom.ic.opacity, pc: r44RecBadRowDom.ic.pathCount } } }));
        check(!!r44RecImgInsp && r44RecImgInsp.kind === 'recent-output' &&
          r44RecImgInsp.sections.join('/') === 'project/source/file/path/status/note' &&
          !!r44RecImgInsp.preview && r44RecImgInsp.preview.loaded && r44RecImgInsp.preview.hasImg &&
          r44RecImgInsp.preview.scope === 'recent' && r44RecImgInsp.preview.w === 240 && r44RecImgInsp.preview.h === 135 &&
          /^data:image\/jpeg;base64,/.test(r44RecImgInsp.preview.imgSrc || '') && r44RecImgInsp.preview.imgLen > 100 &&
          /按所在目录与扩展名推断/.test(r44RecImgInsp.kv['用途'] || '') &&
          r44RecImgInsp.acts.length === 3 &&
          r44RecImgInsp.acts.some(a => a.act === 'open-recent-output' && a.text === '打开产出' && a.disabled === false) &&
          r44RecImgInsp.acts.some(a => a.act === 'open-recent-output-folder' && a.disabled === false && /在文件夹中显示/.test(a.aria)) &&
          r44RecImgInsp.acts.some(a => a.act === 'jump-recent-output' && a.text === '在项目中查看' && a.disabled === false) &&
          r44RecImgInsp.statusOptions.join('|') === ':未标记|in_progress:进行中|final:定稿|delivered:已交付' &&
          r44RecImgInsp.hasNote === true && r44RecImgInsp.hasSave === true &&
          r44RecImgInsp.source === null && /尚未关联来源工程/.test(r44RecImgInsp.emptyTxt) && r44RecImgInsp.hasOldCard === false &&
          !!r44RecImgInfo && r44RecImgInfo.hasSourceSection === true && r44RecImgInfo.hasOpenSource === false &&
          /尚未关联来源工程/.test(r44RecImgInfo.unlinkedText || '') && r44RecImgInfo.linkBtnText === '关联到工程 / 版本…',
          'RC44 B6：最近产出检查器统一模板（240×135 预览 / 三操作 / 所属项目 / 文件信息 / 完整路径 / 状态 / 备注；未关联来源空态 + 入口）',
          JSON.stringify({ insp: r44RecImgInsp && { kind: r44RecImgInsp.kind, sec: r44RecImgInsp.sections, pv: r44RecImgInsp.preview, acts: r44RecImgInsp.acts, empty: r44RecImgInsp.emptyTxt, statusOpts: r44RecImgInsp.statusOptions }, info: r44RecImgInfo }));
        await shot('rc44-desktop-recent-inspector.png');

        /* 4) 最近产出检查器「在项目中查看」→ 项目详情「产出」页签：统一检查器 + 240×135 预览 + 列表 64×36 缩略图与坏图回退 */
        const r44JumpImg = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"] [data-act=\\"jump-recent-output\\"]");if(!b||b.disabled)return false;b.click();return true;})()');
        const r44DetailImgOk = await waitJs('(function(){return window.__pst.pageName()==="detail"&&window.__pst.detailPathValue()===' + JSON.stringify(p101) + '&&window.__pst.outputSelectedKey()===' + JSON.stringify(r44ImgRow.outputKey || r44ImgRow.fullPath) + '&&!!window.__pst.outputInspectorInfo()&&window.__pst.outputInspectorInfo().title==="RC44桌面_检查器图.png";})()', 15000);
        const r44DetImgKey = (await js('window.__pst.outputSelectedKey()')) || r44ImgRow.key;
        await r44DetailScrollTo(r44DetImgKey, '');
        await r44DetailScrollTo('', 'RC44桌面_坏图.png');
        const r44DetImgReady = await waitJs('(function(){var insp=document.querySelector(".page-detail #inspector[data-insp-kind=\\"output\\"]");var pv=insp?insp.querySelector(".rout-preview"):null;if(!pv||!pv.classList.contains("is-loaded"))return false;var rows=document.querySelectorAll(".page-detail .orow");for(var i=0;i<rows.length;i++){if(rows[i].dataset.key===' + JSON.stringify(r44DetImgKey) + '){var th=rows[i].querySelector(".orow-thumb.rout-thumb");return !!(th&&th.classList.contains("is-loaded"));}}return false;})()', 20000);
        const r44DetBadReady = await waitJs('(function(){var rows=document.querySelectorAll(".page-detail .orow");for(var i=0;i<rows.length;i++){if((rows[i].querySelector(".rname")||{}).textContent==="RC44桌面_坏图.png"){var th=rows[i].querySelector(".orow-thumb.rout-thumb");return !!(th&&th.classList.contains("is-failed"));}}return false;})()', 15000);
        await sleep(200);
        const r44DetImgInsp = await r44InspProbe(await r44InspSel('detail'));
        const r44DetImgInfo = await js('window.__pst.outputInspectorInfo()');
        const r44DetImgThumb = await r44DetailThumb(r44DetImgKey, '');
        const r44DetBadThumb = await r44DetailThumb('', 'RC44桌面_坏图.png');
        const r44DetRowsH = await js('(function(){var rows=document.querySelectorAll(".page-detail .orow");var out=[];for(var i=0;i<rows.length;i++){out.push({key:rows[i].dataset.key,h:Math.round(rows[i].getBoundingClientRect().height),name:(rows[i].querySelector(".rname")||{}).textContent||""});}return out;})()');
        const r44DetImgRowH = (r44DetRowsH || []).filter(r => r.key === r44DetImgKey)[0] || null;
        const r44DetBadRowH = (r44DetRowsH || []).filter(r => r.name === 'RC44桌面_坏图.png')[0] || null;
        check(r44JumpImg && r44DetailImgOk && r44DetImgReady && r44DetBadReady &&
          !!r44DetImgInsp && r44DetImgInsp.kind === 'output' &&
          r44DetImgInsp.sections.join('/') === r44RecImgInsp.sections.join('/') &&
          !!r44DetImgInsp.preview && r44DetImgInsp.preview.loaded && r44DetImgInsp.preview.hasImg &&
          r44DetImgInsp.preview.scope === 'detail' && r44DetImgInsp.preview.w === 240 && r44DetImgInsp.preview.h === 135 &&
          /^data:image\/jpeg;base64,/.test(r44DetImgInsp.preview.imgSrc || '') && r44DetImgInsp.preview.imgLen > 100 &&
          r44DetImgInsp.acts.length === 3 &&
          r44DetImgInsp.acts.some(a => a.act === 'open-file-out' && a.text === '打开产出' && a.disabled === false) &&
          r44DetImgInsp.acts.some(a => a.act === 'show-in-folder' && a.disabled === false && /在文件夹中显示/.test(a.aria)) &&
          r44DetImgInsp.acts.some(a => a.act === 'jump-recent-output' && a.text === '在项目中查看' && a.disabled === false) &&
          r44DetImgInsp.statusOptions.join('|') === r44RecImgInsp.statusOptions.join('|') &&
          r44DetImgInsp.hasNote && r44DetImgInsp.hasSave &&
          /按所在目录与扩展名推断/.test(r44DetImgInsp.kv['用途'] || '') &&
          !!r44DetImgInfo && r44DetImgInfo.hasSourceSection === true && r44DetImgInfo.hasOpenSource === false &&
          r44DetImgInsp.source === null && /尚未关联来源工程/.test(r44DetImgInsp.emptyTxt) && r44DetImgInsp.hasOldCard === false,
          'RC44 B6：项目详情产出检查器与最近产出检查器同模板同结构（240×135 同源预览 / 三操作 / 状态 / 备注 / 来源空态一致）',
          JSON.stringify({ jump: r44JumpImg, ok: r44DetailImgOk, ready: r44DetImgReady, badReady: r44DetBadReady, insp: r44DetImgInsp && { kind: r44DetImgInsp.kind, sec: r44DetImgInsp.sections, pv: r44DetImgInsp.preview, acts: r44DetImgInsp.acts, src: r44DetImgInsp.source, empty: r44DetImgInsp.emptyTxt }, info: r44DetImgInfo }));
        check(!!r44DetImgThumb && r44DetImgThumb.row && r44DetImgThumb.thumb === true && r44DetImgThumb.scope === 'detail' &&
          r44DetImgThumb.loaded && r44DetImgThumb.hasImg && r44DetImgThumb.w === 64 && r44DetImgThumb.h === 36 && r44DetImgThumb.sig === r44DetImgInsp.preview.sig &&
          /^data:image\/jpeg;base64,/.test(r44DetImgThumb.imgSrc || '') && r44DetImgThumb.imgLen > 100 &&
          !!r44DetBadThumb && r44DetBadThumb.row && r44DetBadThumb.thumb === true && r44DetBadThumb.failed === true &&
          r44DetBadThumb.hasImg === false && r44DetBadThumb.w === 64 && r44DetBadThumb.h === 36 &&
          r44DetBadThumb.icOpacity !== '0' && r44DetBadThumb.icCount > 0 &&
          !!r44DetImgRowH && !!r44DetBadRowH && Math.abs(r44DetImgRowH.h - r44DetBadRowH.h) <= 1,
          'RC44 B6/B7：项目详情产出列表小缩略图 64×36 加载成功；失败行回退彩色类型图标且行高一致',
          JSON.stringify({ img: r44DetImgThumb, bad: r44DetBadThumb, rowH: { img: r44DetImgRowH && r44DetImgRowH.h, bad: r44DetBadRowH && r44DetBadRowH.h } }));
        await shot('rc44-desktop-detail-inspector.png');
        const r44RecSig4 = (r44RecImgInsp && r44RecImgInsp.preview && r44RecImgInsp.preview.sig) || '';
        const r44DetSig4 = (r44DetImgInsp && r44DetImgInsp.preview && r44DetImgInsp.preview.sig) || '';
        const r44RecRowSig4 = (r44RecImgRowDom && r44RecImgRowDom.thumb && r44RecImgRowDom.thumb.sig) || '';
        const r44DetRowSig4 = (r44DetImgThumb && r44DetImgThumb.sig) || '';
        check(!!r44RecSig4 && r44RecSig4 === r44DetSig4 && r44RecRowSig4 === r44RecSig4 && r44DetRowSig4 === r44DetSig4 &&
          r44RecImgInsp.preview.loaded === true && r44DetImgInsp.preview.loaded === true && r44DetImgThumb.loaded === true,
          'RC44 P3 修复：同一文件产出在最近产出（列表 96×54/预览 240×135）与项目详情（列表 64×36/预览 240×135）的缩略图签名一致（详情缺 mtimeMs 时回退 mtime）',
          JSON.stringify({ recRow: r44RecRowSig4, recPreview: r44RecSig4, detRow: r44DetRowSig4, detPreview: r44DetSig4 }));

        /* 5) 来源工程统一 .insp-outs/.ro-row 设计：最近产出与项目详情同源同展示；打开/更换入口 + 卡片结构 */
        await apply({ page: 'recent', recentView: 'outputs', recentOutQuery: '' });
        const r44ClickFin = await r44SelectKey(r44FinalRow.key);
        const r44FinReady = await waitJs('(function(){var d=window.__pst.recentOutputsDom();return !!(d&&d.inspectorVisible&&d.inspector&&d.inspector.title==="星河汽车_VF_1080p.mp4");})()', 8000);
        const r44RecFinInsp = await r44InspProbe(await r44InspSel('recent'));
        const r44RecFinInfo = await js('window.__pst.outputInspectorInfo()');
        check(r44ClickFin && r44FinReady && !!r44RecFinInsp &&
          r44RecFinInsp.sections.join('/') === r44RecImgInsp.sections.join('/') &&
          !!r44RecFinInsp.source && r44RecFinInsp.source.rowCls.indexOf('ro-row') >= 0 && r44RecFinInsp.source.rowCls.indexOf('osrc-row') >= 0 &&
          r44RecFinInsp.source.rowCls.indexOf('is-missing') < 0 &&
          r44RecFinInsp.source.name === '品牌TVC' && r44RecFinInsp.source.ver === 'V04' &&
          r44RecFinInsp.source.mode === '自动关联' && /After Effects/.test(r44RecFinInsp.source.host || '') && /成片终稿/.test(r44RecFinInsp.source.host || '') &&
          r44RecFinInsp.source.path.length > 0 && r44RecFinInsp.source.pathTitle === r44RecFinInsp.source.path &&
          r44RecFinInsp.source.iconCount === 1 && r44RecFinInsp.source.openDisabled === false &&
          /更换来源/.test(r44RecFinInsp.source.linkText) && r44RecFinInsp.hasOldCard === false &&
          !!r44RecFinInfo && r44RecFinInfo.hasSourceSection === true &&
          r44RecFinInfo.sourceName === '品牌TVC' && r44RecFinInfo.sourceMode === '自动关联' &&
          r44RecFinInfo.hasOpenSource === true && r44RecFinInfo.openSourceDisabled === false &&
          r44RecFinInfo.openSourcePath.length > 0 && /\.aep$/i.test(r44RecFinInfo.openSourcePath),
          'RC44 B6：来源工程统一为 .insp-outs/.ro-row 行（图标 + 名称/版本 + 自动关联徽标 + 宿主·动作 + 路径 + 打开工程/更换来源），非旧卡片',
          JSON.stringify({ click: r44ClickFin, ready: r44FinReady, src: r44RecFinInsp && r44RecFinInsp.source, info: r44RecFinInfo && { n: r44RecFinInfo.sourceName, m: r44RecFinInfo.sourceMode, h: r44RecFinInfo.sourceHost, d: r44RecFinInfo.openSourceDisabled, op: r44RecFinInfo.openSourcePath } }));
        const r44RecFinPreview = r44RecFinInsp && r44RecFinInsp.preview;
        check(!!r44RecFinPreview && r44RecFinPreview.w === 240 && r44RecFinPreview.h === 135,
          'RC44 B7：最近产出检查器预览盒 240×135（台账终稿行同样）',
          JSON.stringify(r44RecFinPreview));

        /* 6) 跨视图编辑：详情改状态 → 最近产出索引重新扫描并一致；最近检查器改备注 → 详情与主进程一致 */
        const r44JumpFin = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"] [data-act=\\"jump-recent-output\\"]");if(!b||b.disabled)return false;b.click();return true;})()');
        const r44DetFinOk = await waitJs('(function(){return window.__pst.pageName()==="detail"&&window.__pst.detailPathValue()===' + JSON.stringify(p101) + '&&!!document.querySelector(".page-detail #inspector[data-insp-kind=\\"output\\"]")&&window.__pst.outputInspectorInfo()&&window.__pst.outputInspectorInfo().title==="星河汽车_VF_1080p.mp4";})()', 15000);
        const r44DetFinInsp0 = await r44InspProbe(await r44InspSel('detail'));
        const r44DetFinInfo0 = await js('window.__pst.outputInspectorInfo()');
        check(r44JumpFin && r44DetFinOk && !!r44DetFinInsp0 && !!r44DetFinInsp0.source &&
          r44DetFinInsp0.source.rowCls.indexOf('osrc-row') >= 0 && r44DetFinInsp0.source.name === '品牌TVC' &&
          r44DetFinInsp0.source.ver === r44RecFinInsp.source.ver && r44DetFinInsp0.source.mode === r44RecFinInsp.source.mode &&
          r44DetFinInsp0.source.host === r44RecFinInsp.source.host && r44DetFinInsp0.source.path === r44RecFinInsp.source.path &&
          r44DetFinInsp0.source.openDisabled === r44RecFinInsp.source.openDisabled &&
          r44DetFinInsp0.sections.join('/') === r44RecFinInsp.sections.join('/') &&
          r44DetFinInsp0.statusOptions.join('|') === r44RecFinInsp.statusOptions.join('|') &&
          r44DetFinInsp0.preview.w === 240 && r44DetFinInsp0.preview.h === 135 &&
          !!r44DetFinInfo0 && r44DetFinInfo0.sourceName === r44RecFinInfo.sourceName &&
          r44DetFinInfo0.sourceMode === r44RecFinInfo.sourceMode && r44DetFinInfo0.sourceHost === r44RecFinInfo.sourceHost &&
          r44DetFinInfo0.openSourcePath === r44RecFinInfo.openSourcePath,
          'RC44 B6：同一台账产出在最近产出检查器与项目详情检查器显示完全一致的来源工程行与模板区块',
          JSON.stringify({ recent: r44RecFinInsp && { src: r44RecFinInsp.source, sec: r44RecFinInsp.sections }, detail: r44DetFinInsp0 && { src: r44DetFinInsp0.source, sec: r44DetFinInsp0.sections }, ri: r44RecFinInfo && { n: r44RecFinInfo.sourceName, h: r44RecFinInfo.sourceHost, p: r44RecFinInfo.openSourcePath }, di: r44DetFinInfo0 && { n: r44DetFinInfo0.sourceName, h: r44DetFinInfo0.sourceHost, p: r44DetFinInfo0.openSourcePath } }));

        const r44OrigStatus = r44DetFinInsp0 ? r44DetFinInsp0.statusValue : '';
        const r44NewStatus = r44OrigStatus === 'in_progress' ? 'final' : 'in_progress';
        const r44StatusSet = await js('(function(){var s=document.getElementById("output-status-select");if(!s||s.disabled)return false;s.value=' + JSON.stringify(r44NewStatus) + ';s.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
        const r44StatusUiOk = await waitJs('(function(){var i=window.__pst.outputInspectorInfo();return !!(i&&i.statusValue===' + JSON.stringify(r44NewStatus) + ');})()', 12000);
        const r44DetAfterStatus = await detailOf(p101);
        const r44MainFinalStatus = byKey(r44DetAfterStatus && r44DetAfterStatus.outputs, fullIn(p101, rels.finalRel));
        const r44LocalAfterStatus = await js('window.__pst.recentOutputsInfo()');
        const r44LocalFinal1 = ((r44LocalAfterStatus && r44LocalAfterStatus.rows) || []).filter(r => r.key === r44FinalRow.key)[0] || null;
        check(r44StatusSet && r44StatusUiOk && !!r44MainFinalStatus && r44MainFinalStatus.status === r44NewStatus && r44MainFinalStatus.ledgerId === ids.oFinalId &&
          !!r44LocalFinal1 && r44LocalFinal1.status === r44NewStatus,
          'RC44 B6：详情检查器修改交付状态写回台账并即时同步最近产出行本地状态',
          JSON.stringify({ orig: r44OrigStatus, next: r44NewStatus, ui: r44StatusUiOk, main: r44MainFinalStatus && { st: r44MainFinalStatus.status, lid: r44MainFinalStatus.ledgerId }, local: r44LocalFinal1 && { st: r44LocalFinal1.status, key: r44LocalFinal1.key } }));

        const r44PushesBeforeA = await js('window.__rc44Push.length');
        await apply({ page: 'recent', recentView: 'outputs', recentOutQuery: '' });
        const r44BackFinClick = await r44SelectKey(r44FinalRow.key);
        const r44BackFinInsp = await waitJs('(function(){var d=window.__pst.recentOutputsDom();var i=window.__pst.outputInspectorInfo();return !!(d&&d.inspectorVisible&&d.inspector&&d.inspector.title==="星河汽车_VF_1080p.mp4"&&i&&i.statusValue===' + JSON.stringify(r44NewStatus) + ');})()', 10000);
        await js('window.__pst.loadRecentOutputs(true)');
        const r44PushStatusOk = await waitJs('(function(){var list=window.__rc44Push.slice(' + r44PushesBeforeA + ');return list.some(function(p){return p.active&&p.rows.some(function(r){return r.projId==="P101"&&r.fileName==="星河汽车_VF_1080p.mp4"&&r.status===' + JSON.stringify(r44NewStatus) + ';});});})()', 25000);
        await sleep(260);
        const r44RecentAfterStatus = await js('window.__pst.recentOutputsInfo()');
        const r44RecentFinal2 = ((r44RecentAfterStatus && r44RecentAfterStatus.rows) || []).filter(r => r.key === r44FinalRow.key)[0] || null;
        const r44BackDomAfterStatus = await js('window.__pst.recentOutputsDom()');
        const r44BackDomRow2 = ((r44BackDomAfterStatus && r44BackDomAfterStatus.rows) || []).filter(r => r.key === r44FinalRow.key)[0] || null;
        check(r44BackFinClick && r44BackFinInsp && r44PushStatusOk && !!r44RecentFinal2 && r44RecentFinal2.status === r44NewStatus &&
          !!r44BackDomRow2 && r44BackDomRow2.tags.some(t => t.text === (r44NewStatus === 'in_progress' ? '进行中' : (r44NewStatus === 'final' ? '定稿' : '已交付'))),
          'RC44 B6：返回最近产出后检查器与行标签保持新状态；主进程重新扫描索引并推送包含新状态的行',
          JSON.stringify({ back: r44BackFinClick, insp: r44BackFinInsp, push: r44PushStatusOk, local: r44RecentFinal2 && r44RecentFinal2.status, tags: r44BackDomRow2 && r44BackDomRow2.tags }));

        const r44NoteReady = await waitJs('(function(){var e=window.__pst.outputNoteEditor();var i=window.__pst.outputInspectorInfo();return !!(e&&i&&i.statusValue===' + JSON.stringify(r44NewStatus) + ');})()', 8000);
        const r44Note = 'RC44 最近检查器备注 ' + r44Base;
        const r44PushesBeforeB = await js('window.__rc44Push.length');
        await outNoteSet(r44Note);
        let r44NoteSeen = null;
        for (let ni = 0; ni < 50; ni++) {
          r44NoteSeen = await js('(function(){var e=window.__pst.outputNoteEditor();var st=document.getElementById("output-note-status");return {saved:e?e.saved:"",status:st?st.textContent:"",ok:st?st.classList.contains("is-ok"):false};})()');
          if (r44NoteSeen && r44NoteSeen.saved === r44Note && (r44NoteSeen.status === '已保存' || r44NoteSeen.ok)) break;
          await sleep(60);
        }
        const r44NoteUiOk = !!r44NoteSeen && r44NoteSeen.saved === r44Note && r44NoteSeen.status === '已保存' && r44NoteSeen.ok === true;
        const r44PushNoteOk = await waitJs('(function(){var list=window.__rc44Push.slice(' + r44PushesBeforeB + ');return list.some(function(p){return p.active&&p.rows.some(function(r){return r.projId==="P101"&&r.fileName==="星河汽车_VF_1080p.mp4"&&r.note===' + JSON.stringify(r44Note) + ';});});})()', 25000);
        await sleep(260);
        const r44RecentAfterNote = await js('window.__pst.recentOutputsInfo()');
        const r44RecentFinal3 = ((r44RecentAfterNote && r44RecentAfterNote.rows) || []).filter(r => r.key === r44FinalRow.key)[0] || null;
        const r44RecNoteInspProbe = await r44InspProbe(await r44InspSel('recent'));
        check(r44NoteReady && r44NoteUiOk && r44PushNoteOk && !!r44RecentFinal3 && r44RecentFinal3.note === r44Note && r44RecentFinal3.status === r44NewStatus &&
          !!r44RecNoteInspProbe && r44RecNoteInspProbe.noteVal === r44Note && r44RecNoteInspProbe.statusValue === r44NewStatus,
          'RC44 B6：最近产出检查器编辑备注保存（台账+配置）并刷新索引，保存反馈/行数据/检查器/状态保持一致',
          JSON.stringify({ ready: r44NoteReady, seen: r44NoteSeen, ui: r44NoteUiOk, push: r44PushNoteOk, row: r44RecentFinal3 && { n: r44RecentFinal3.note, st: r44RecentFinal3.status }, insp: r44RecNoteInspProbe && { n: r44RecNoteInspProbe.noteVal, st: r44RecNoteInspProbe.statusValue } }));

        const r44JumpFin2 = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"] [data-act=\\"jump-recent-output\\"]");if(!b||b.disabled)return false;b.click();return true;})()');
        const r44DetFin2Ok = await waitJs('(function(){return window.__pst.pageName()==="detail"&&window.__pst.detailPathValue()===' + JSON.stringify(p101) + '&&!!document.querySelector(".page-detail #inspector[data-insp-kind=\\"output\\"]")&&window.__pst.outputInspectorInfo()&&window.__pst.outputInspectorInfo().title==="星河汽车_VF_1080p.mp4";})()', 15000);
        const r44DetFinInsp2 = await r44InspProbe(await r44InspSel('detail'));
        const r44DetAfterNote = await detailOf(p101);
        const r44MainFinalNote = byKey(r44DetAfterNote && r44DetAfterNote.outputs, fullIn(p101, rels.finalRel));
        check(r44JumpFin2 && r44DetFin2Ok && !!r44DetFinInsp2 && r44DetFinInsp2.noteVal === r44Note && r44DetFinInsp2.statusValue === r44NewStatus &&
          !!r44MainFinalNote && r44MainFinalNote.note === r44Note && r44MainFinalNote.status === r44NewStatus &&
          r44DetFinInsp2.source.name === r44RecFinInsp.source.name && r44DetFinInsp2.source.mode === r44RecFinInsp.source.mode,
          'RC44 B6：最近产出编辑后跳到项目详情，检查器与主进程详情读出同一状态/备注（最近产出编辑写回工程产出与台账）',
          JSON.stringify({ ok: r44DetFin2Ok, insp: r44DetFinInsp2 && { n: r44DetFinInsp2.noteVal, st: r44DetFinInsp2.statusValue, src: r44DetFinInsp2.source && r44DetFinInsp2.source.name }, main: r44MainFinalNote && { n: r44MainFinalNote.note, st: r44MainFinalNote.status } }));

        /* 7) 来源工程缺失态：临时移走来源文件 → 两处检查器均显示缺失（行删除态 + 打开工程禁用 + 更换来源可用）→ 还原 */
        const r44SrcDetail0 = await detailOf(p101);
        const r44SrcRow0 = byKey(r44SrcDetail0 && r44SrcDetail0.outputs, fullIn(p101, rels.finalRel));
        const r44SrcFull = String(r44SrcRow0 && r44SrcRow0.source && r44SrcRow0.source.fullPath || '');
        const r44SrcBak = r44SrcFull ? (r44SrcFull + '.rc44bak') : '';
        const r44SrcExisted = !!r44SrcFull && fs.existsSync(r44SrcFull);
        check(r44SrcExisted && !!r44SrcRow0 && r44SrcRow0.source && r44SrcRow0.source.exists === true &&
          fs.existsSync(r44SrcBak) === false,
          'RC44 B6：终稿来源工程文件存在于临时根内（可验证缺失态）',
          JSON.stringify({ rel: r44SrcRow0 && r44SrcRow0.source && r44SrcRow0.source.relPath, full: r44SrcFull }));
        if (r44SrcExisted) {
          fs.renameSync(r44SrcFull, r44SrcBak);
          r44RestoreSrc = () => { try { if (fs.existsSync(r44SrcBak) && !fs.existsSync(r44SrcFull)) fs.renameSync(r44SrcBak, r44SrcFull); } catch (e) {} };
          const r44MissGen0 = (await js('window.__pst.recentOutputsInfo()')).generatedAt;
          await apply({ page: 'recent', recentView: 'outputs', recentOutQuery: '' });
          await r44SelectKey(r44FinalRow.key);
          await js('window.__pst.loadRecentOutputs(true)');
          const r44MissInspOk = await waitJs('(function(){var insp=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"]");var i=window.__pst.recentOutputsInfo();return !!(insp&&i&&i.generatedAt>' + r44MissGen0 + '&&!i.scanning&&insp.querySelector("[data-insp-sec=\\"source\\"] .ro-row.osrc-row.is-missing")&&insp.querySelector(".osrc-miss"));})()', 30000);
          const r44MissRecInsp = await r44InspProbe(await r44InspSel('recent'));
          const r44MissRecInfo = await js('window.__pst.outputInspectorInfo()');
          check(r44MissInspOk && !!r44MissRecInsp && !!r44MissRecInsp.source &&
            r44MissRecInsp.source.rowCls.indexOf('osrc-row') >= 0 && r44MissRecInsp.source.rowCls.indexOf('is-missing') >= 0 &&
            r44MissRecInsp.source.name === '品牌TVC' && r44MissRecInsp.source.openDisabled === true &&
            /更换来源/.test(r44MissRecInsp.source.linkText) && /来源工程文件已不在/.test(r44MissRecInsp.source.miss || '') &&
            !!r44MissRecInfo && r44MissRecInfo.hasOpenSource === true && r44MissRecInfo.openSourceDisabled === true &&
            /来源工程文件已不在/.test(r44MissRecInfo.missingHint || ''),
            'RC44 B6：来源工程缺失时最近产出检查器显示缺失态（.osrc-row.is-missing、提示「来源工程文件已不在」、打开工程禁用、更换来源可用）',
            JSON.stringify({ ready: r44MissInspOk, src: r44MissRecInsp && r44MissRecInsp.source, info: r44MissRecInfo && { d: r44MissRecInfo.openSourceDisabled, h: r44MissRecInfo.missingHint } }));
          await shot('rc44-desktop-source-missing.png');
          const r44MissJump = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"] [data-act=\\"jump-recent-output\\"]");if(!b||b.disabled)return false;b.click();return true;})()');
          const r44MissDetOk = await waitJs('(function(){var insp=document.querySelector(".page-detail #inspector[data-insp-kind=\\"output\\"]");return !!(window.__pst.pageName()==="detail"&&insp&&insp.querySelector("[data-insp-sec=\\"source\\"] .ro-row.osrc-row.is-missing")&&insp.querySelector(".osrc-miss"));})()', 15000);
          const r44MissDetInsp = await r44InspProbe(await r44InspSel('detail'));
          const r44MissDetInfo = await js('window.__pst.outputInspectorInfo()');
          check(r44MissJump && r44MissDetOk && !!r44MissDetInsp && !!r44MissDetInsp.source &&
            r44MissDetInsp.source.rowCls.indexOf('is-missing') >= 0 && r44MissDetInsp.source.openDisabled === true &&
            /来源工程文件已不在/.test(r44MissDetInsp.source.miss || '') &&
            r44MissDetInsp.source.name === r44MissRecInsp.source.name && r44MissDetInsp.source.mode === r44MissRecInsp.source.mode &&
            !!r44MissDetInfo && r44MissDetInfo.openSourceDisabled === true && /来源工程文件已不在/.test(r44MissDetInfo.missingHint || ''),
            'RC44 B6：项目详情检查器同样显示来源缺失态（与最近产出检查器一致）',
            JSON.stringify({ ok: r44MissDetOk, src: r44MissDetInsp && r44MissDetInsp.source, info: r44MissDetInfo && { d: r44MissDetInfo.openSourceDisabled, h: r44MissDetInfo.missingHint } }));
          r44RestoreSrc();
          r44RestoreSrc = null;
          const r44RestoreGen0 = (await js('window.__pst.recentOutputsInfo()')).generatedAt;
          await apply({ page: 'recent', recentView: 'outputs', recentOutQuery: '' });
          await r44SelectKey(r44FinalRow.key);
          await js('window.__pst.loadRecentOutputs(true)');
          const r44RestoreInspOk = await waitJs('(function(){var insp=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"]");var i=window.__pst.recentOutputsInfo();var info=window.__pst.outputInspectorInfo();return !!(insp&&i&&i.generatedAt>' + r44RestoreGen0 + '&&!i.scanning&&insp.querySelector("[data-insp-sec=\\"source\\"] .ro-row.osrc-row:not(.is-missing)")&&!insp.querySelector(".osrc-miss")&&info&&info.openSourceDisabled===false);})()', 30000);
          const r44RestoreSrcInfo = await js('window.__pst.outputInspectorInfo()');
          check(r44RestoreInspOk && fs.existsSync(r44SrcFull) && !!r44RestoreSrcInfo &&
            r44RestoreSrcInfo.openSourceDisabled === false && r44RestoreSrcInfo.sourceName === '品牌TVC' && r44RestoreSrcInfo.missingHint === '',
            'RC44 B6：还原来源文件并刷新后，来源行恢复正常（非缺失、打开工程可用）',
            JSON.stringify({ ok: r44RestoreInspOk, exists: fs.existsSync(r44SrcFull), info: r44RestoreSrcInfo && { d: r44RestoreSrcInfo.openSourceDisabled, n: r44RestoreSrcInfo.sourceName, h: r44RestoreSrcInfo.missingHint } }));
        }

        /* 8) 缩略图 v2-480 缓存键：旧版 240 缓存(<40hex>.jpg / 旧 sha1 不匹配)不再命中，新键 v2-480-<sha1> 生成并落盘 */
        if (tCacheDir) {
          const r44KeyOf = (f, legacy) => {
            const st = fs.statSync(f);
            const abs = path.resolve(String(f)).toLowerCase();
            const h = legacy
              ? r44Crypto.createHash('sha1').update(abs + '|' + st.size + '|' + st.mtimeMs).digest('hex')
              : 'v2-480-' + r44Crypto.createHash('sha1').update('v2-480|' + abs + '|' + st.size + '|' + st.mtimeMs).digest('hex');
            return h;
          };
          const r44ThumbFile = path.join(r44Dir, 'RC44桌面_缓存旧版不命中.png');
          tMakePng(r44ThumbFile, 640, 480, [150, 90, 190]);
          const r44LegacyKey = r44KeyOf(r44ThumbFile, true);
          const r44V2Key = r44KeyOf(r44ThumbFile, false);
          const r44LegacyPath = path.join(tCacheDir, r44LegacyKey + '.jpg');
          r44LegacyCleanup = r44LegacyPath;
          let r44SeedJpg = null;
          try {
            const names = fs.readdirSync(tCacheDir);
            for (const n of names) { if (/^v2-480-[0-9a-f]{40}\.jpg$/.test(n)) { r44SeedJpg = path.join(tCacheDir, n); break; } }
          } catch (e) {}
          let r44LegacySeedOk = false;
          if (r44SeedJpg) {
            try { fs.copyFileSync(r44SeedJpg, r44LegacyPath); r44LegacySeedOk = true; } catch (e) {}
          }
          const r44ThumbPayload = { projectPath: p101, fullPath: r44ThumbFile, relPath: '', kind: 'file', first: '', prefix: '' };
          const r44V2Res = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(r44ThumbPayload) + ')');
          const r44V2Path = path.join(tCacheDir, r44V2Key + '.jpg');
          const r44V2Stored = fs.existsSync(r44V2Path);
          const r44V2Res2 = await apiCall('window.api.getOutputThumbnail(' + JSON.stringify(r44ThumbPayload) + ')');
          check(r44LegacySeedOk && !!r44V2Res && r44V2Res.ok === true && r44V2Res.cacheHit === false &&
            r44V2Res.key === r44V2Key && /^v2-480-[0-9a-f]{40}$/.test(String(r44V2Res.key || '')) &&
            r44V2Res.width === 480 && r44V2Res.height === 360 &&
            r44V2Stored && fs.existsSync(r44LegacyPath) &&
            !!r44V2Res2 && r44V2Res2.ok === true && r44V2Res2.cacheHit === true && r44V2Res2.key === r44V2Key && r44V2Res2.dataUrl === r44V2Res.dataUrl,
            'RC44 B7：旧版 240 缓存键（无 v2-480 前缀）不被命中，新键 v2-480-<sha1> 重新生成 480×360 并落盘，其后命中 v2 缓存',
            JSON.stringify({ seed: r44LegacySeedOk, legacyKey: r44LegacyKey, v2Key: r44V2Key, r1: r44V2Res && { ok: r44V2Res.ok, hit: r44V2Res.cacheHit, key: r44V2Res.key, w: r44V2Res.width, h: r44V2Res.height }, stored: r44V2Stored, legacyStill: fs.existsSync(r44LegacyPath), r2: r44V2Res2 && { ok: r44V2Res2.ok, hit: r44V2Res2.cacheHit, key: r44V2Res2.key } }));
        }
        /* 9) P3 修复：同大小覆盖（仅 mtime 变化）后两视图缩略图签名同步变化并保持一致 */
        const r44OvOldRecSig = (r44RecImgInsp && r44RecImgInsp.preview && r44RecImgInsp.preview.sig) || '';
        const r44OvOldRecRowSig = (r44RecImgRowDom && r44RecImgRowDom.thumb && r44RecImgRowDom.thumb.sig) || '';
        const r44OvOldDetSig = (r44DetImgInsp && r44DetImgInsp.preview && r44DetImgInsp.preview.sig) || '';
        const r44OvOldDetRowSig = (r44DetImgThumb && r44DetImgThumb.sig) || '';
        const r44OvStat0 = fs.statSync(r44Png);
        const r44OvSize0 = r44OvStat0.size;
        const r44OvMtime0 = Math.round(r44OvStat0.mtimeMs);
        const r44OvBuf = fs.readFileSync(r44Png);
        fs.writeFileSync(r44Png, r44OvBuf);
        const r44OvMtime1 = r44OvMtime0 + 5000;
        fs.utimesSync(r44Png, new Date(r44OvMtime1), new Date(r44OvMtime1));
        const r44OvSize1 = fs.statSync(r44Png).size;
        await apply({ page: 'recent', recentView: 'outputs', recentOutQuery: '' });
        await js('window.__pst.loadRecentOutputs(true)');
        const r44OvRecRowUpdated = await waitJs('(function(){var info=window.__pst.recentOutputsInfo();if(!info||info.loading||info.scanning||info.partial)return false;var row=(info.rows||[]).filter(function(r){return r.key===' + JSON.stringify(r44ImgRow.key) + ';})[0];return !!(row&&row.mtimeMs===' + JSON.stringify(r44OvMtime1) + ');})()', 25000);
        const r44OvRecSel = await r44SelectKey(r44ImgRow.key);
        const r44OvRecReady = await waitJs('(function(){var info=window.__pst.recentOutputsInfo();var dom=window.__pst.recentOutputsDom();var insp=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"]");if(!info||info.loading||info.scanning||!dom||!dom.rows||!insp)return false;var r=dom.rows.filter(function(x){return x.key===' + JSON.stringify(r44ImgRow.key) + ';})[0];var pv=insp.querySelector(".rout-preview");return !!(r&&r.thumb&&r.thumb.loaded&&r.thumb.sig&&r.thumb.sig!==' + JSON.stringify(r44OvOldRecSig) + '&&pv&&pv.classList.contains("is-loaded")&&pv.dataset.thumbSig&&pv.dataset.thumbSig!==' + JSON.stringify(r44OvOldRecSig) + ');})()', 20000);
        await sleep(200);
        const r44OvRecDom = await js('window.__pst.recentOutputsDom()');
        const r44OvRecRow = ((r44OvRecDom && r44OvRecDom.rows) || []).filter(r => r.key === r44ImgRow.key)[0] || null;
        const r44OvRecInsp = await r44InspProbe(await r44InspSel('recent'));
        const r44OvJump = await js('(function(){var b=document.querySelector(".page[data-page=\\"recent\\"] #inspector[data-insp-kind=\\"recent-output\\"] [data-act=\\"jump-recent-output\\"]");if(!b||b.disabled)return false;b.click();return true;})()');
        const r44OvDetReady = await waitJs('(function(){return window.__pst.pageName()==="detail"&&window.__pst.detailPathValue()===' + JSON.stringify(p101) + '&&!!document.querySelector(".page-detail #inspector[data-insp-kind=\\"output\\"]")&&window.__pst.outputInspectorInfo()&&window.__pst.outputInspectorInfo().title==="RC44桌面_检查器图.png";})()', 15000);
        const r44OvDetPreviewUpdated = await waitJs('(function(){var pv=document.querySelector(".page-detail #inspector[data-insp-kind=\\"output\\"] .rout-preview");return !!(pv&&pv.classList.contains("is-loaded")&&pv.dataset.thumbSig&&pv.dataset.thumbSig!==' + JSON.stringify(r44OvOldDetSig) + ');})()', 20000);
        const r44OvDetRowUpdated = await waitJs('(function(){var rows=document.querySelectorAll(".page-detail .orow");for(var i=0;i<rows.length;i++){if(rows[i].dataset.key===' + JSON.stringify(r44DetImgKey) + '){var th=rows[i].querySelector(".orow-thumb.rout-thumb");return !!(th&&th.classList.contains("is-loaded")&&th.dataset.thumbSig&&th.dataset.thumbSig!==' + JSON.stringify(r44OvOldDetSig) + ');}}return false;})()', 20000);
        await sleep(200);
        const r44OvDetInsp = await r44InspProbe(await r44InspSel('detail'));
        const r44OvDetThumb = await r44DetailThumb(r44DetImgKey, '');
        const r44OvRecNewRowSig = (r44OvRecRow && r44OvRecRow.thumb && r44OvRecRow.thumb.sig) || '';
        const r44OvRecNewPvSig = (r44OvRecInsp && r44OvRecInsp.preview && r44OvRecInsp.preview.sig) || '';
        const r44OvDetNewPvSig = (r44OvDetInsp && r44OvDetInsp.preview && r44OvDetInsp.preview.sig) || '';
        const r44OvDetNewRowSig = (r44OvDetThumb && r44OvDetThumb.sig) || '';
        check(r44OvRecRowUpdated && r44OvRecSel && r44OvRecReady && !!r44OvRecRow && !!r44OvRecRow.thumb && r44OvRecRow.thumb.loaded === true &&
          r44OvJump && r44OvDetReady && r44OvDetPreviewUpdated && r44OvDetRowUpdated &&
          !!r44OvRecInsp && !!r44OvRecInsp.preview && r44OvRecInsp.preview.loaded === true &&
          !!r44OvDetInsp && !!r44OvDetInsp.preview && r44OvDetInsp.preview.loaded === true &&
          !!r44OvDetThumb && r44OvDetThumb.loaded === true &&
          r44OvSize0 === r44OvSize1 && r44OvSize0 === r44OvBuf.length &&
          !!r44OvRecNewRowSig && r44OvRecNewRowSig !== r44OvOldRecSig && r44OvRecNewRowSig !== r44OvOldRecRowSig &&
          !!r44OvRecNewPvSig && r44OvRecNewPvSig !== r44OvOldRecSig &&
          !!r44OvDetNewPvSig && r44OvDetNewPvSig !== r44OvOldDetSig && r44OvDetNewPvSig !== r44OvOldDetRowSig &&
          !!r44OvDetNewRowSig && r44OvDetNewRowSig !== r44OvOldDetRowSig &&
          r44OvRecNewRowSig === r44OvRecNewPvSig && r44OvRecNewPvSig === r44OvDetNewPvSig && r44OvDetNewPvSig === r44OvDetNewRowSig,
          'RC44 P3 修复：同大小覆盖（仅 mtime 变化）后最近产出与项目详情两视图缩略图签名同步变化且完全一致，旧签名缓存不再命中',
          JSON.stringify({ size: [r44OvSize0, r44OvSize1], mtime: [r44OvMtime0, r44OvMtime1], old: { recRow: r44OvOldRecRowSig, recPv: r44OvOldRecSig, detRow: r44OvOldDetRowSig, detPv: r44OvOldDetSig }, next: { recRow: r44OvRecNewRowSig, recPv: r44OvRecNewPvSig, detRow: r44OvDetNewRowSig, detPv: r44OvDetNewPvSig }, flags: { recRowUpdated: r44OvRecRowUpdated, recSel: r44OvRecSel, recReady: r44OvRecReady, jump: r44OvJump, detReady: r44OvDetReady, detPvUpdated: r44OvDetPreviewUpdated, detRowUpdated: r44OvDetRowUpdated } }));
      } catch (e) {
        check(false, 'RC44 桌面端回归执行异常', e && (e.stack || e.message || e));
      } finally {
        if (r44RestoreSrc) { try { r44RestoreSrc(); } catch (e) {} }
        if (r44LegacyCleanup) { try { if (fs.existsSync(r44LegacyCleanup)) fs.unlinkSync(r44LegacyCleanup); } catch (e) {} }
        try { fs.rmSync(r44Dir, { recursive: true, force: true }); } catch (e) {}
      }

    }

  } catch (e) {
    check(false, 'RC23 回归执行异常', e && e.message || e);
  }

  const failed = checks.filter(c => !c.pass);
  const reportName = 'rc23-reg-' + mode + '.json';
  console.log('[rc23-reg] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, reportName), JSON.stringify({
      pass: failed.length === 0,
      mode,
      checks,
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
  return { pass: failed.length === 0, checks };
}

module.exports = { runRegression };
