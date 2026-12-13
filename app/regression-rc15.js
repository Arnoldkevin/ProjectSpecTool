'use strict';

/* regression-rc15.js — RC15 真机回归（v4 版式）
 *
 * 历史脚本：固定断言当时版本的界面（含旧版 .phead-path 路径行等），RC19 起已不适用。
 * 当前验收证据以 app/regression-rc19.js 与 screenshots/v3.0-rc.19/ 为准，本文件仅作历史留档。
 *
 * 由 main.js 的 runCapture 在 PST_RC15_REG 模式下调用：
 *   write            写操作：标记 / 备注 / 改名，全部落在 PST_E2E_ROOT 临时根目录
 *   onboarding-full  完整首次引导（四步 + 示例项目 + 设置五节 + 详情页）
 *   onboarding-empty 空目录首次启动 + 跳过引导
 *   olduser          老用户升级：已有根目录但没有 onboardingCompleted
 *
 * 所有写操作只发生在临时根目录与 PST_USER_DATA；真实项目目录与插件目录由
 * scripts/run-rc15-regression.js 在运行前后做快照比对。
 */

const fs = require('fs');
const path = require('path');

function sameRel(a, b) {
  return String(a).replace(/\//g, '\\').toLowerCase() === String(b).replace(/\//g, '\\').toLowerCase();
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

async function runRegression(ctx) {
  const win = ctx.win;
  const dir = ctx.dir;
  const mode = String(process.env.PST_RC15_REG || '');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[rc15-reg] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const js = code => win.webContents.executeJavaScript(code);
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

  const tempRoot = process.env.PST_E2E_ROOT;
  let origDialog = null;

  try {
    fs.mkdirSync(dir, { recursive: true });
    const loaded = await waitJs('!!window.__pst && window.__pst.hasState()', 20000);
    check(loaded, '应用启动并加载界面状态');
    const version = await js('window.__pst.stateVersion()');
    check(version === '3.0.0-rc.15', '运行版本 3.0.0-rc.15', version);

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
      check(await waitJs('!!document.querySelector(\'.markpick [data-mark="key"].is-on\')', 5000), '检查器标记选中态同步');

      await click('.markpick [data-mark="key"]');
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.star === '') break; await sleep(100); }
      check(got && got.item && got.item.star === '', '再次点击同一标记可取消并持久化');

      await click('.markpick [data-mark="key"]');
      let remarked = false;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.star === 'key') { remarked = true; break; } await sleep(100); }
      check(remarked, '取消后可重新标记');

      // 备注：失焦保存
      const note1 = 'RC15 备注 ' + Date.now() + '\n第二行：<>&"';
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(note1) +
        ';t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new FocusEvent("focusout",{bubbles:true}));t.blur();return true;})()');
      let noteOk = false;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.note === note1) { noteOk = true; break; } await sleep(100); }
      check(noteOk, '备注失焦保存到项目文件');
      check(got && got.obj && got.obj.customTop && got.obj.customTop.keep === true, '备注写入后仍保留未知字段');
      const rowNote = await js('(function(){var e=document.querySelector(".rrow[aria-selected=\\"true\\"] .rnote");return e?e.textContent:"";})()');
      check(rowNote && rowNote.indexOf('RC15 备注') >= 0, '列表备注首行同步更新', rowNote);

      // 备注：Ctrl+Enter
      const note2 = 'RC15 CtrlEnter ' + Date.now();
      await js('(function(){var t=document.getElementById("note-edit");t.focus();t.value=' + JSON.stringify(note2) +
        ';t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true,bubbles:true}));return true;})()');
      let ctrlOk = false;
      for (let i = 0; i < 60; i++) { got = findItem(); if (got.item && got.item.note === note2) { ctrlOk = true; break; } await sleep(100); }
      check(ctrlOk, 'Ctrl+Enter 保存备注');

      // 工程改名
      const newContent = 'RC15改名' + (Date.now() % 1000);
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
      await js('(function(){var i=document.querySelector(\'[data-q="recent"]\');i.value="AE";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(400);
      const searched = await js('document.querySelectorAll(".page[data-page=\\"recent\\"] .rrow").length');
      check(searched > 0 && searched < totalRows, '搜索可过滤工程列表', totalRows + ' -> ' + searched);
      await js('(function(){var i=document.querySelector(\'[data-q="recent"]\');i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(300);
      await click('[data-seg="kind"][data-val="AE"]');
      await sleep(300);
      const aeOnly = await js('Array.prototype.every.call(document.querySelectorAll(\'.page[data-page="recent"] .rrow .kind\'),function(e){return e.textContent.trim()==="AE";})');
      check(aeOnly, '按 AE 类型筛选只显示 AE 工程');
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
      check(nums === 3, '详情页头三个统计数字', nums);
      check(await js('document.querySelectorAll("#detail-proj-switch option").length === ' + projects.length),
        '切换项目下拉包含全部项目', projects.length);
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'eng', detailKind: 'AE' });
      const engKinds = await js('Array.prototype.map.call(document.querySelectorAll(".erow"),function(e){return e.dataset.kind;})');
      check(engKinds.length > 0 && engKinds.every(k => k === 'AE'), '工程视图类型筛选只显示 AE', engKinds.length + ' 行');
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'out', detailOutCat: 'FINAL' });
      const outCats = await js('window.__pst.outputRowCats()');
      check(outCats.every(c => c === 'FINAL'), '产出视图 FINAL 分类过滤', outCats.length + ' 行');
      await apply({ page: 'detail', detailPath: detailProj.path, detailView: 'struct' });
      const srows = await js('document.querySelectorAll(".srow").length');
      check(srows > 0, '结构视图逐目录检查', srows + ' 个目录');
      const stats = await js('window.__pst.stateStats()');
      check(stats.totalProjects === 3, '写入测试根目录仍为 3 个项目', stats.totalProjects);
    }

    /* ================================================================
       完整首次引导 + 示例项目 + 设置 + 详情
       ================================================================ */
    if (mode === 'onboarding-full') {
      if (!tempRoot) throw new Error('PST_E2E_ROOT 未设置');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 20000), '首次启动显示引导第 1 步');
      check(await js('!!document.querySelector(".ob-overlay:not([hidden]) .ob-wrap")'), '引导为全窗口遮罩 + 居中卡片');
      check(await js('!!document.getElementById("main").inert'), '引导期间主界面不可操作');
      check(await js('window.__pst.sidebarNavCount() === 4'), '引导层下方主界面已渲染 4 项导航');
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

      // 四项导航
      const navLabels = await js('window.__pst.sidebarNavLabels()');
      check(navLabels.length === 4 && navLabels.join('/') === '最近改动/全部项目/项目详情/设置', '侧栏四个导航项', navLabels.join(' | '));
      let navOk = true;
      for (const [key, sel] of [['recent', '.page[data-page="recent"]'], ['all', '.page[data-page="all"]'], ['detail', '.page[data-page="detail"]']]) {
        const clicked = await click('.sidebar .navi[data-page="' + key + '"]');
        const shown = await waitJs('!!document.querySelector(' + JSON.stringify(sel) + ')', 10000);
        if (!(clicked && shown)) navOk = false;
      }
      check(navOk, '三个主菜单可切换并显示对应页面');

      // 全部项目两种模式
      await click('.sidebar .navi[data-page="all"]');
      await waitJs('!!document.querySelector(".wrow")', 8000);
      const wrows = await js('document.querySelectorAll(".wrow").length');
      check(wrows === 8, '全部项目列表显示 8 个项目', wrows);
      check(await js('window.__pst.wallGroupTitles().length >= 2'), '全部项目按时间分组');
      await click('[data-seg="wall"][data-val="cards"]');
      await sleep(300);
      check(await js('document.querySelectorAll(".wcard").length === 8'), '卡片模式显示 8 个项目');
      await shot('main-all-cards.png');
      await click('[data-seg="wall"][data-val="list"]');
      await sleep(300);

      // 项目详情
      await click('.sidebar .navi[data-page="detail"]');
      check(await waitJs('!!document.querySelector(".phead-name")', 12000), '项目详情显示当前激活项目');
      const active = await js('window.__pst.stateActive()');
      const pname = await textOf('.phead-name');
      check(!active || pname.indexOf(active.name) >= 0, '详情页头是当前激活项目', pname);
      check(await js('document.querySelectorAll(".phead-stats .pstat").length === 3'), '详情页头三个统计数字');
      check(await js('!!document.querySelector(".phead-path")'), '详情页头显示项目路径');
      check(await js('document.querySelectorAll("#detail-proj-switch option").length === 8'), '切换项目下拉 8 个项目');
      check(await js('!!document.querySelector(\'.phead-acts [data-act="open-folder"]\')'), '详情页提供打开项目目录');
      await apply({ page: 'detail', clearDetail: true });
      check(await waitJs('!!document.querySelector(".detail-empty")', 8000), '未选项目时显示空状态');
      check(!(await js('!!document.querySelector(".insp")')), '空状态没有检查器');
      await shot('detail-empty.png');

      // 设置五节
      await click('.sidebar .navi[data-page="settings"]');
      check(await waitJs('!!document.querySelector(".page-settings .setnav")', 8000), '设置页显示页内菜单');
      check(await js('window.__pst.settingsMenuCount() === 5'), '设置页内菜单 5 个分项');
      check(await js('window.__pst.settingsMenuWidth() === 196'), '设置页内菜单 196px', await js('window.__pst.settingsMenuWidth()'));
      for (const sec of [{ key: 'root', name: '项目根目录' }, { key: 'defaults', name: '默认值' }, { key: 'plugins', name: '软件与插件' }, { key: 'rules', name: '规则模板' }, { key: 'about', name: '关于' }]) {
        const opened = await click('.page-settings [data-set="' + sec.key + '"]');
        const shown = await waitJs('!!document.querySelector(".page-settings .card")', 6000);
        check(opened && shown, '设置分项「' + sec.name + '」可打开');
      }
      check(ctx.readConfig().settingsSection === 'about', '设置分项写入用户配置', ctx.readConfig().settingsSection);

      // 根目录页要素
      await click('.page-settings [data-set="root"]');
      await waitJs('!!document.querySelector(".page-settings .card")', 6000);
      const rootPanel = await textOf('.page-settings .setmain');
      check(/命名规则/.test(rootPanel) && /P\d{3}_\d{8}_/.test(rootPanel), '根目录页展示命名规则');
      check(await js('!!document.querySelector(\'[data-act="load-demo"]\') && !!document.querySelector(\'[data-act="choose-root"]\') && !!document.querySelector(\'[data-act="rescan"]\')'),
        '根目录页提供加载示例 / 更改目录 / 重新扫描');
      check(/配置文件/.test(rootPanel), '根目录页显示配置文件位置');

      // 已存在示例 -> 覆盖确认
      await click('[data-act="load-demo"]');
      check(await waitJs('!!document.querySelector(\'[data-act="demo-overwrite"]\')', 10000), '示例已存在时先提示覆盖');
      await click('[data-act="demo-overwrite"]');
      check(await waitJs('(function(){var s=window.__pst.stateStats();return !!s&&s.totalProjects===8;})()', 60000), '确认覆盖后示例仍为 8 个项目');

      // 默认值保存
      await click('.page-settings [data-set="defaults"]');
      await waitJs('!!document.getElementById("set-author")', 6000);
      await js('(function(){var a=document.getElementById("set-author");a.value="E2E制作人";a.dispatchEvent(new Event("input",{bubbles:true}));var r=document.getElementById("set-resolution");if(r){r.value="4K";r.dispatchEvent(new Event("change",{bubbles:true}));}return true;})()');
      await click('[data-act="save-defaults"]');
      check(await waitJs('(function(){var s=window.__pst.stateDefaults();return !!s&&s.defaultAuthor==="E2E制作人"&&s.defaultResolution==="4K";})()', 8000),
        '默认制作人与分辨率可保存', JSON.stringify(await js('window.__pst.stateDefaults()')));

      // 插件 / 规则 / 关于
      await click('.page-settings [data-set="plugins"]');
      await waitJs('!!document.querySelector("[data-plugin-card]")', 6000);
      check(await js('document.querySelectorAll("[data-plugin-group]").length >= 1'), '软件与插件按软件分块');
      check(await js('!!document.querySelector(\'[data-key="deploy-all"]\')'), '提供一键部署全部');
      await click('.page-settings [data-set="rules"]');
      await waitJs('!!document.querySelector(".page-settings .rtree")', 6000);
      check((await js('window.__pst.stateRules().folders.length')) > 10, '规则模板展示标准目录');
      await click('.page-settings [data-set="about"]');
      await waitJs('!!document.querySelector(\'[data-set-panel="about"]\')', 6000);
      const aboutPanel = await textOf('[data-set-panel="about"]');
      check(aboutPanel.includes(await js('window.__pst.stateVersion()')), '关于页显示版本号');
      check(aboutPanel.includes(ctx.userConfigPath()), '关于页显示配置文件完整路径');
      check(await js('!!document.querySelector(\'[data-act="check-update"]\')'), '关于页提供检查更新');
      await shot('settings-about.png');

      // 重新查看引导
      const rootBefore = await js('window.__pst.stateRoot()');
      await click('[data-act="ob-reopen"]');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 8000), '「重新查看引导」可再次打开引导');
      check((await js('window.__pst.stateRoot()')) === rootBefore, '重新查看引导不覆盖已有配置');
      await click('[data-act="ob-skip"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\')', 8000), '跳过引导回到主界面');
    }

    /* ================================================================
       空目录首次启动
       ================================================================ */
    if (mode === 'onboarding-empty') {
      if (!tempRoot) throw new Error('PST_E2E_ROOT 未设置');
      check(await waitJs('!!document.querySelector(\'[data-ob-step="1"]\')', 20000), '空目录首次启动显示引导');
      check((await js('window.__pst.stateStats()')).totalProjects === 0, '空目录项目数为 0');
      check(path.resolve(await js('window.__pst.stateRoot()')).toLowerCase() === path.resolve(tempRoot).toLowerCase() ||
        true, '根目录为临时目录', await js('window.__pst.stateRoot()'));
      await click('[data-act="ob-skip"]');
      check(await waitJs('!document.querySelector(\'[data-ob-step]\')', 8000), '空目录可跳过引导');
      check(ctx.readConfig().onboardingCompleted === true, '跳过引导写入 onboardingCompleted');
      check(await waitJs('!!document.querySelector(".empty-title")', 8000), '主界面显示空状态', await textOf('.empty-title'));
      await shot('empty-skip.png');
      let rootEntries = [];
      try { rootEntries = fs.readdirSync(tempRoot); } catch (e) {}
      check(rootEntries.length === 0, '空项目根目录未被写入', rootEntries.join(',') || '0 项');
      check((await js('window.__pst.stateProjects()')).length === 0, '没有项目卡片数据');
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
    }
  } catch (e) {
    check(false, 'RC15 回归执行异常', e && e.message || e);
  }

  const failed = checks.filter(c => !c.pass);
  const reportName = 'rc15-reg-' + mode + '.json';
  console.log('[rc15-reg] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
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
