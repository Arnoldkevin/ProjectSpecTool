'use strict';

/* update-source-e2e.js — RC37 更新源切换验收（在真实 Electron 应用内运行）
 *
 * 由 main.js 的 runCapture 在 PST_UPDATE_SOURCE_E2E 模式下调用（见 scripts/run-update-source-e2e.js）。
 * 覆盖：
 *   run              — 默认国内源（旧配置无字段）→ 切换 GitHub → 非法自定义地址被拒 → 合法自定义地址保存 →
 *                      切回国内源 → 再切回自定义（一键复用已保存地址）
 *   restart-custom   — 复用上一轮 userData 重启：启动即为自定义源；随后切到 GitHub
 *   restart-github   — 再次重启：启动即为 GitHub 源；点「自定义地址」一键切回已保存地址
 *   fallback-http    — 手改配置 custom + http 地址：规范化回落国内源（不自动回退 GitHub），不改写 config.json
 *   fallback-bogus   — 手改配置非法 updateSource：规范化回落国内源
 *   override         — PST_UPDATE_FEED_URL 本地测试源最高优先：覆盖用户选择，切换只写配置不切实际 feed
 *
 * 不访问真实更新源、不下载、不安装；只读/写临时 userData（PST_USER_DATA）中的 config.json。
 */

const fs = require('fs');
const path = require('path');

const DOMESTIC_URL = 'https://www.notionreminder.fun/projectspectool-updates/';
const DOMESTIC_LABEL = '国内源 · notionreminder.fun';
const GITHUB_LABEL = 'GitHub · Arnoldkevin/ProjectSpecTool';
const TEST_LABEL = '本地测试更新源';
const CUSTOM_URL = 'https://updates.example.com/pst/';

let electronAutoUpdater = null;
try { electronAutoUpdater = require('electron-updater').autoUpdater; } catch (e) { electronAutoUpdater = null; }

async function runUpdateSourceScenarios(ctx) {
  const win = ctx.win;
  const dir = ctx.dir;
  const updater = ctx.updater;
  const mode = String(process.env.PST_UPDATE_SOURCE_E2E || '');
  const envFeedUrl = String(process.env.PST_UPDATE_FEED_URL || '').trim();
  const userData = process.env.PST_USER_DATA ? path.resolve(String(process.env.PST_USER_DATA)) : '';
  const cfgFile = userData ? path.join(userData, 'config.json') : '';

  const checks = [];
  const check = (pass, name, detail) => {
    checks.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
    console.log('[update-source-e2e] ' + (pass ? 'PASS' : 'FAIL') + ' ' + name + (detail == null ? '' : ' :: ' + detail));
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const waitJs = async (expr, timeout) => {
    const end = Date.now() + (timeout || 10000);
    while (Date.now() < end) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(120);
    }
    return false;
  };
  const waitFor = async (fn, timeout) => {
    const end = Date.now() + (timeout || 8000);
    while (Date.now() < end) {
      try { if (fn()) return true; } catch (e) {}
      await sleep(100);
    }
    return false;
  };
  const click = (sel) => js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e||e.disabled)return false;e.click();return true;})()');
  const setInput = (sel, value) => js('(function(){var el=document.querySelector(' + JSON.stringify(sel) + ');if(!el)return false;el.focus();el.value=' + JSON.stringify(value) + ';el.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
  const readConfigText = () => (cfgFile && fs.existsSync(cfgFile)) ? fs.readFileSync(cfgFile, 'utf8') : '';
  const readConfig = () => { try { return JSON.parse(readConfigText()); } catch (e) { return null; } };
  const hasKey = (obj, k) => !!obj && Object.prototype.hasOwnProperty.call(obj, k);
  const activeInfo = () => js('(function(){var a=document.activeElement;return a?{id:a.id||"",tag:a.tagName||"",act:(a.dataset&&a.dataset.act)||"",val:(a.dataset&&a.dataset.val)||"",focusKey:(a.dataset&&a.dataset.focusKey)||""}:null;})()');
  const uiInfo = () => js('(function(){' +
    'function btn(val){var b=document.querySelector(\'[data-act="set-update-source"][data-val="\'+val+\'"]\');return b?b.getAttribute("aria-pressed"):null;}' +
    'var g=document.querySelector("[data-update-source-group]");' +
    'var feed=document.querySelector("[data-update-feed]");' +
    'var inp=document.getElementById("update-custom-url");' +
    'var err=document.querySelector("[data-update-source-error]");' +
    'var ov=document.querySelector("[data-update-source-override]");' +
    'return {' +
      'feedText: feed ? (feed.textContent||"").trim() : "",' +
      'domestic: btn("domestic"), github: btn("github"), custom: btn("custom"),' +
      'groupLabel: g ? (g.getAttribute("aria-label")||"") : "",' +
      'segLabels: g ? Array.prototype.map.call(g.querySelectorAll("button"),function(b){return (b.textContent||"").trim();}) : [],' +
      'customRow: !!document.querySelector("[data-update-custom-row]"),' +
      'saveBtn: !!document.querySelector(\'[data-act="save-update-custom"]\'),' +
      'input: inp ? { value: inp.value, type: inp.getAttribute("type")||"", invalid: inp.getAttribute("aria-invalid")||"", describedBy: inp.getAttribute("aria-describedby")||"", labelFor: (document.querySelector(\'label[for="update-custom-url"]\')||{}).textContent||"" } : null,' +
      'error: err ? (err.textContent||"").trim() : "",' +
      'errorRole: err ? (err.getAttribute("role")||"") : "",' +
      'hint: (document.querySelector("[data-update-source-hint]")||{}).textContent||"",' +
      'override: !!ov,' +
      'overrideText: ov ? (ov.textContent||"").trim() : ""' +
    '};' +
  '})()');
  const updateEvents = () => js('window.__srcUpdateEvents || []');
  const waitUiFeed = (label) => waitJs('(function(){var e=document.querySelector("[data-update-feed]");return !!e && (e.textContent||"").trim() === ' + JSON.stringify(label) + ';})()', 8000);

  async function providerSnapshot() {
    try {
      if (!electronAutoUpdater || !electronAutoUpdater.clientPromise) return null;
      const p = await electronAutoUpdater.clientPromise;
      if (!p) return null;
      const cfg = p.configuration || p.options || {};
      return {
        ctor: (p.constructor && p.constructor.name) || '',
        provider: cfg.provider || '',
        url: cfg.url || '',
        owner: cfg.owner || '',
        repo: cfg.repo || '',
        baseUrl: p.baseUrl ? String(p.baseUrl) : ''
      };
    } catch (e) {
      return { error: String(e && e.message || e) };
    }
  }

  /* 校验 state + 实际传给 setFeedURL 的参数 + electron-updater 当前持有的 provider。 */
  async function verifyFeed(opt) {
    const tag = opt.tag;
    const st = updater.getState();
    check(st.feed === opt.feed, tag + '：state.feed=' + opt.feed, st.feed);
    check(st.feedLabel === opt.feedLabel, tag + '：state.feedLabel=' + opt.feedLabel, st.feedLabel);
    if (opt.updateSource != null) check(st.updateSource === opt.updateSource, tag + '：state.updateSource=' + opt.updateSource, st.updateSource);
    if (opt.updateCustomUrl != null) check(st.updateCustomUrl === opt.updateCustomUrl, tag + '：state.updateCustomUrl 正确', JSON.stringify(st.updateCustomUrl));
    const af = updater.getAppliedFeed();
    const ao = (af && af.options) ? af.options : {};
    check(!!af && ao.provider === opt.applied.provider, tag + '：实际 setFeedURL provider=' + opt.applied.provider, JSON.stringify(ao));
    if (opt.applied.url != null) {
      check(ao.url === opt.applied.url, tag + '：实际 setFeedURL url=' + opt.applied.url, ao.url);
    }
    if (opt.applied.owner != null) {
      check(ao.owner === opt.applied.owner && ao.repo === opt.applied.repo, tag + '：实际 setFeedURL owner/repo=' + opt.applied.owner + '/' + opt.applied.repo, JSON.stringify(ao));
    }
    if (opt.provider) {
      const pv = await providerSnapshot();
      check(!!pv && pv.ctor === opt.provider.ctor, tag + '：electron-updater 当前 provider=' + opt.provider.ctor, JSON.stringify(pv));
      if (opt.provider.baseUrl) check(!!pv && pv.baseUrl === opt.provider.baseUrl, tag + '：provider.baseUrl 正确', pv && pv.baseUrl);
      if (opt.provider.url) check(!!pv && pv.url === opt.provider.url, tag + '：provider 配置 url 正确', pv && pv.url);
      if (opt.provider.owner) check(!!pv && pv.owner === opt.provider.owner && pv.repo === opt.provider.repo, tag + '：provider 配置 owner/repo 正确', JSON.stringify(pv));
    }
  }

  async function boot() {
    const loaded = await waitJs('!!window.__pst && !!window.__pst.hasState && window.__pst.hasState()', 20000);
    check(loaded, '应用启动并加载主界面（' + mode + '）');
    await js('(function(){ window.__srcUpdateEvents = []; if (window.api && window.api.onUpdateState) { window.api.onUpdateState(function(u){ window.__srcUpdateEvents.push({ feed: u && u.feed, feedLabel: u && u.feedLabel, updateSource: u && u.updateSource, updateCustomUrl: u && u.updateCustomUrl, status: u && u.status }); }); } return true; })()');
    await js('window.__pst.apply({ page: "settings", settingsSection: "about" })');
    const aboutShown = await waitJs('!!document.querySelector(\'[data-set-panel="about"]\')', 8000);
    check(aboutShown, '设置 → 关于页可打开（' + mode + '）');
  }

  /* 点击更新源分段按钮并等待 state.feed 变为期望值。 */
  async function clickSource(val, expectedFeed) {
    const clicked = await click('[data-act="set-update-source"][data-val="' + val + '"]');
    const ok = await waitFor(() => updater.getState().feed === expectedFeed, 8000);
    return { clicked: clicked, ok: ok };
  }

  /* 在自定义地址输入框填入地址并点「保存地址」，等待保存流程结束（saving=false）。 */
  async function attemptCustomSave(raw) {
    const typed = await setInput('#update-custom-url', raw);
    const clicked = await click('[data-act="save-update-custom"]');
    const settled = await waitJs('(function(){var u=window.__pst.updateSourceUi();return !!u && u.saving === false;})()', 8000);
    await sleep(60);
    const ui = await uiInfo();
    return { typed: typed, clicked: clicked, settled: settled, ui: ui };
  }

  try {
    if (mode === 'run') {
      await boot();
      const cfgText0 = readConfigText();
      check(cfgText0.length > 0, '临时 userData 中已写入初始 config.json');

      /* ---------- 1) 默认：旧配置无 updateSource 字段 → 国内源 ---------- */
      const st0 = updater.getState();
      check(st0.feed === 'domestic', '旧配置（无 updateSource 字段）默认走国内源', st0.feed);
      check(st0.feedLabel === DOMESTIC_LABEL, '默认 feedLabel 为国内源', st0.feedLabel);
      check(st0.updateSource === 'domestic' && st0.updateCustomUrl === '', '默认 updateSource=domestic、无自定义地址', JSON.stringify({ source: st0.updateSource, customUrl: st0.updateCustomUrl }));
      await verifyFeed({
        tag: '默认国内源',
        feed: 'domestic', feedLabel: DOMESTIC_LABEL, updateSource: 'domestic', updateCustomUrl: '',
        applied: { provider: 'generic', url: DOMESTIC_URL },
        provider: { ctor: 'GenericProvider', url: DOMESTIC_URL, baseUrl: DOMESTIC_URL }
      });
      const ui0 = await uiInfo();
      check(ui0.feedText === DOMESTIC_LABEL, '关于页「更新源」一行显示国内源 feedLabel（data-update-feed）', ui0.feedText);
      check(ui0.domestic === 'true' && ui0.github === 'false' && ui0.custom === 'false', '更新源控件默认选中「国内源（默认）」', JSON.stringify([ui0.domestic, ui0.github, ui0.custom]));
      check(ui0.segLabels.length === 3 && ui0.segLabels.join('/') === '国内源（默认）/GitHub/自定义地址', '更新源提供 3 个选项：国内源（默认）/ GitHub / 自定义地址', ui0.segLabels.join('/'));
      check(ui0.groupLabel === '更新源', '更新源控件 aria-label=更新源', ui0.groupLabel);
      check(ui0.customRow === false && ui0.input === null, '默认不显示自定义地址输入框');
      check(/国内源/.test(ui0.hint), '默认显示国内源说明', ui0.hint);
      const cfg0 = readConfig();
      check(!!cfg0 && !hasKey(cfg0, 'updateSource'), '读取旧配置不写回 updateSource 字段', JSON.stringify(cfg0 && { updateSource: cfg0.updateSource }));
      check(readConfigText() === cfgText0, '启动与默认读取未修改临时 config.json（逐字节一致）');

      // 设置搜索「更新源」命中「关于」
      await js('(function(){var e=document.getElementById("set-search");e.value="更新源";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(320);
      const searchLabels = await js('window.__pst.settingsMenuLabels()');
      check(Array.isArray(searchLabels) && searchLabels.indexOf('关于') >= 0, '设置搜索「更新源」命中「关于」', JSON.stringify(searchLabels));
      check(await js('!!document.querySelector("[data-update-source-row]")'), '搜索「更新源」时关于页显示更新源设置控件');
      await js('(function(){var e=document.getElementById("set-search");e.value="";e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await sleep(280);

      // IPC 拒绝未知更新源选项：不写配置、不切源
      const badSource = await js('window.api.setUpdateSource({ source: "bogus" })');
      check(!!badSource && badSource.ok === false && /未知的更新源选项/.test(badSource.error || ''), 'IPC 拒绝未知更新源选项并返回可读错误', JSON.stringify({ ok: badSource && badSource.ok, error: badSource && badSource.error }));
      check(updater.getState().feed === 'domestic' && readConfigText() === cfgText0, '未知更新源选项不写入 config.json、不切换 feed');
      const badType = await js('window.api.setUpdateSource("github")');
      check(!!badType && badType.ok === false && /未知的更新源选项/.test(badType.error || ''), 'IPC 拒绝非对象负载（返回可读错误）', JSON.stringify({ ok: badType && badType.ok, error: badType && badType.error }));

      /* ---------- 2) 切换 GitHub ---------- */
      check(await click('[data-act="set-update-source"][data-val="github"]'), '点击「GitHub」选项');
      check(await waitFor(() => updater.getState().feed === 'github', 8000), '切换 GitHub 后 state.feed=github');
      check(await waitUiFeed(GITHUB_LABEL), '切换 GitHub 后界面「更新源」一行刷新为 GitHub feedLabel');
      await verifyFeed({
        tag: '切换 GitHub',
        feed: 'github', feedLabel: GITHUB_LABEL, updateSource: 'github', updateCustomUrl: '',
        applied: { provider: 'github', owner: 'Arnoldkevin', repo: 'ProjectSpecTool' },
        provider: { ctor: 'GitHubProvider', owner: 'Arnoldkevin', repo: 'ProjectSpecTool', baseUrl: 'https://github.com/' }
      });
      const uiGh = await uiInfo();
      check(uiGh.feedText === GITHUB_LABEL && uiGh.github === 'true' && uiGh.domestic === 'false' && uiGh.customRow === false, 'GitHub 选中态正确且不显示自定义输入框', JSON.stringify({ feedText: uiGh.feedText, dom: uiGh.domestic, gh: uiGh.github, customRow: uiGh.customRow }));
      const cfgGh = readConfig();
      check(!!cfgGh && cfgGh.updateSource === 'github', '切换 GitHub 写入 config.json（updateSource=github）', cfgGh && cfgGh.updateSource);
      check(!hasKey(cfgGh, 'updateCustomUrl'), '未保存过自定义地址时不写入 updateCustomUrl', JSON.stringify(cfgGh && cfgGh.updateCustomUrl));
      const evGh = await updateEvents();
      check(evGh.some((e) => e.feed === 'github' && e.feedLabel === GITHUB_LABEL && e.updateSource === 'github'), '切换 GitHub 触发 update:state（feed/feedLabel/updateSource 同步）', JSON.stringify(evGh));
      const actGh = await activeInfo();
      check(actGh.focusKey === 'settings-update-source-github', '切换后焦点落在 GitHub 选项（键盘 / 无障碍）', JSON.stringify(actGh));

      /* ---------- 3) 自定义地址：进入编辑、非法地址被拒 ---------- */
      const cfgAfterGh = readConfigText();
      check(await click('[data-act="set-update-source"][data-val="custom"]'), '点击「自定义地址」选项（尚未保存过自定义地址）');
      check(await waitJs('!!document.getElementById("update-custom-url")', 6000), '选择自定义地址后显示 URL 输入框');
      const uiC0 = await uiInfo();
      check(uiC0.custom === 'true' && uiC0.customRow === true && uiC0.saveBtn === true, '自定义地址呈选中编辑态并显示「保存地址」按钮', JSON.stringify({ custom: uiC0.custom, row: uiC0.customRow, save: uiC0.saveBtn }));
      check(!!uiC0.input && uiC0.input.value === '' && uiC0.input.labelFor === '自定义地址' && uiC0.input.type === 'url', '自定义地址输入框为空、type=url、带可见 label「自定义地址」', JSON.stringify(uiC0.input));
      check(/https:\/\//.test(uiC0.hint), '自定义地址说明提示仅支持 https://', uiC0.hint);
      const actC0 = await activeInfo();
      check(actC0.id === 'update-custom-url', '进入自定义编辑后焦点落在地址输入框', JSON.stringify(actC0));
      check(updater.getState().feed === 'github' && updater.getState().feedLabel === GITHUB_LABEL && readConfigText() === cfgAfterGh, '仅选中自定义（未填地址）不保存、不切源、不改 config.json');

      const invalidCases = [
        ['', /请输入/],
        ['https://example.com/up dates/', /空格/],
        ['http://example.com/projectspectool-updates/', /https:\/\//],
        ['ftp://example.com/updates/', /https:\/\//],
        ['javascript:alert(1)', /https:\/\//],
        ['https://', /格式|主机|地址/],
        ['https://exa mple.com/updates/', /空格/],
        ['https://example.com/up<dates>/', /非法字符/],
        ['https://example.com/%zz', /%|非法/]
      ];
      let invalidAllRejected = true;
      for (let i = 0; i < invalidCases.length; i++) {
        const raw = invalidCases[i][0];
        const re = invalidCases[i][1];
        const res = await attemptCustomSave(raw);
        const errOk = res.settled && re.test(res.ui.error || '');
        const stateKept = updater.getState().feed === 'github' && updater.getState().feedLabel === GITHUB_LABEL && updater.getState().updateSource === 'github';
        const cfgKept = readConfigText() === cfgAfterGh;
        const inputKept = !!res.ui.input && res.ui.input.value === raw && res.ui.input.invalid === 'true';
        const pass = res.typed && res.clicked && errOk && stateKept && cfgKept && inputKept;
        if (!pass) invalidAllRejected = false;
        check(pass, '非法自定义地址被拒：' + JSON.stringify(raw), JSON.stringify({ error: res.ui.error, role: res.ui.errorRole, stateKept: stateKept, cfgKept: cfgKept, inputKept: inputKept }));
      }
      check(invalidAllRejected, '全部 ' + invalidCases.length + ' 个非法自定义地址均未保存、未切源', invalidCases.length + ' 条');
      const uiErr = await uiInfo();
      check(uiErr.errorRole === 'alert' && uiErr.input && uiErr.input.describedBy === 'update-source-msg', '错误提示 role=alert 且输入框 aria-describedby 指向错误信息', JSON.stringify({ role: uiErr.errorRole, describedBy: uiErr.input && uiErr.input.describedBy }));
      check(readConfigText() === cfgAfterGh && updater.getState().feed === 'github', '非法尝试后 config.json 仍为 GitHub 且 feed 不变');

      // IPC 层同样拒绝非法自定义地址
      const badCustom = await js('window.api.setUpdateSource({ source: "custom", customUrl: "http://plain.example/updates/" })');
      check(!!badCustom && badCustom.ok === false && /https:\/\//.test(badCustom.error || ''), 'IPC 层拒绝 http 自定义地址', JSON.stringify({ ok: badCustom && badCustom.ok, error: badCustom && badCustom.error }));
      const badCustom2 = await js('window.api.setUpdateSource({ source: "custom", customUrl: "   " })');
      check(!!badCustom2 && badCustom2.ok === false && /请输入/.test(badCustom2.error || ''), 'IPC 层拒绝空白自定义地址', JSON.stringify({ ok: badCustom2 && badCustom2.ok, error: badCustom2 && badCustom2.error }));
      check(readConfigText() === cfgAfterGh, 'IPC 拒绝后 config.json 未被改写');

      /* ---------- 4) 合法自定义地址：trim 后保存并立即生效 ---------- */
      const typedCustom = '  ' + CUSTOM_URL + '  ';
      const okRes = await attemptCustomSave(typedCustom);
      check(okRes.settled && updater.getState().feed === 'custom', '保存合法自定义地址后 state.feed=custom', updater.getState().feed);
      check(await waitUiFeed(CUSTOM_URL), '保存后界面「更新源」一行显示自定义地址');
      await verifyFeed({
        tag: '自定义地址',
        feed: 'custom', feedLabel: CUSTOM_URL, updateSource: 'custom', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: CUSTOM_URL },
        provider: { ctor: 'GenericProvider', url: CUSTOM_URL, baseUrl: CUSTOM_URL }
      });
      const uiCu = await uiInfo();
      check(uiCu.custom === 'true' && uiCu.domestic === 'false' && uiCu.github === 'false' && uiCu.customRow === true, '自定义地址保存后保持选中并显示输入框', JSON.stringify({ dom: uiCu.domestic, gh: uiCu.github, cu: uiCu.custom, row: uiCu.customRow }));
      check(uiCu.error === '' && !!uiCu.input && uiCu.input.value === CUSTOM_URL && uiCu.input.invalid === 'false', '保存成功后错误清除、输入框回填 trim 后的地址', JSON.stringify({ error: uiCu.error, input: uiCu.input }));
      const actCu = await activeInfo();
      check(actCu.focusKey === 'settings-update-source-custom', '保存后焦点回到「自定义地址」选项', JSON.stringify(actCu));
      const cfgCu = readConfig();
      check(!!cfgCu && cfgCu.updateSource === 'custom' && cfgCu.updateCustomUrl === CUSTOM_URL, '自定义地址持久化到 config.json（trim 后）', JSON.stringify({ source: cfgCu && cfgCu.updateSource, url: cfgCu && cfgCu.updateCustomUrl }));
      const evCu = await updateEvents();
      check(evCu.some((e) => e.feed === 'custom' && e.feedLabel === CUSTOM_URL && e.updateSource === 'custom' && e.updateCustomUrl === CUSTOM_URL), '保存自定义地址触发 update:state（feed/feedLabel 同步）', JSON.stringify(evCu));

      /* ---------- 5) 切回国内源：保留已保存的自定义地址（仅 custom 用） ---------- */
      const swDom = await clickSource('domestic', 'domestic');
      check(swDom.clicked && swDom.ok, '点击「国内源（默认）」切回国内源');
      check(await waitUiFeed(DOMESTIC_LABEL), '切回国内源后界面「更新源」一行刷新');
      await verifyFeed({
        tag: '切回国内源',
        feed: 'domestic', feedLabel: DOMESTIC_LABEL, updateSource: 'domestic', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: DOMESTIC_URL },
        provider: { ctor: 'GenericProvider', url: DOMESTIC_URL, baseUrl: DOMESTIC_URL }
      });
      const cfgDom = readConfig();
      check(!!cfgDom && cfgDom.updateSource === 'domestic' && cfgDom.updateCustomUrl === CUSTOM_URL, '国内源写入 config.json 且保留已保存的自定义地址', JSON.stringify({ source: cfgDom && cfgDom.updateSource, url: cfgDom && cfgDom.updateCustomUrl }));
      const uiDom = await uiInfo();
      check(uiDom.domestic === 'true' && uiDom.custom === 'false' && uiDom.customRow === false && uiDom.input === null, '切回国内源后隐藏自定义输入框、国内源选中', JSON.stringify({ dom: uiDom.domestic, cu: uiDom.custom, row: uiDom.customRow }));
      const evDom = await updateEvents();
      check(evDom.some((e) => e.feed === 'domestic' && e.feedLabel === DOMESTIC_LABEL && e.updateSource === 'domestic'), '切回国内源触发 update:state 且保留 updateCustomUrl', JSON.stringify(evDom));

      /* ---------- 6) 点「自定义地址」一键切回已保存地址 ---------- */
      const swCu = await clickSource('custom', 'custom');
      check(swCu.clicked && swCu.ok, '再次点击「自定义地址」一键切回已保存地址');
      check(await waitUiFeed(CUSTOM_URL), '一键切回自定义地址后界面「更新源」一行刷新');
      await verifyFeed({
        tag: '一键切回自定义',
        feed: 'custom', feedLabel: CUSTOM_URL, updateSource: 'custom', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: CUSTOM_URL },
        provider: { ctor: 'GenericProvider', url: CUSTOM_URL, baseUrl: CUSTOM_URL }
      });
      const cfgCu2 = readConfig();
      check(!!cfgCu2 && cfgCu2.updateSource === 'custom' && cfgCu2.updateCustomUrl === CUSTOM_URL, '一键切回自定义写入 config.json 且地址不变', JSON.stringify({ source: cfgCu2 && cfgCu2.updateSource, url: cfgCu2 && cfgCu2.updateCustomUrl }));
      const uiCu2 = await uiInfo();
      check(uiCu2.custom === 'true' && uiCu2.customRow === true && !!uiCu2.input && uiCu2.input.value === CUSTOM_URL, '一键切回后显示输入框并回填已保存地址', JSON.stringify({ custom: uiCu2.custom, row: uiCu2.customRow, value: uiCu2.input && uiCu2.input.value }));

      /* ---------- 7) IPC 层 trim：前后空白由主进程去掉后保存并生效 ---------- */
      const trimUrl = 'https://trim.example.com/pst-feed/';
      const trimRes = await js('window.api.setUpdateSource({ source: "custom", customUrl: "  ' + trimUrl + '  " })');
      check(!!trimRes && trimRes.ok === true && !!trimRes.state && trimRes.state.updateCustomUrl === trimUrl && trimRes.state.feedLabel === trimUrl,
        'IPC 层 trim 自定义地址前后空白后保存并生效', JSON.stringify(trimRes && trimRes.state && { ok: trimRes.ok, url: trimRes.state.updateCustomUrl, label: trimRes.state.feedLabel }));
      check(await waitFor(() => updater.getState().feed === 'custom' && updater.getState().updateCustomUrl === trimUrl && updater.getState().feedLabel === trimUrl, 6000), 'trim 后自定义地址成为当前生效 feed', updater.getState().feedLabel);
      const cfgTrim = readConfig();
      check(!!cfgTrim && cfgTrim.updateSource === 'custom' && cfgTrim.updateCustomUrl === trimUrl, 'trim 后的地址写入 config.json', JSON.stringify({ source: cfgTrim && cfgTrim.updateSource, url: cfgTrim && cfgTrim.updateCustomUrl }));
      await verifyFeed({
        tag: 'trim 后自定义',
        feed: 'custom', feedLabel: trimUrl, updateSource: 'custom', updateCustomUrl: trimUrl,
        applied: { provider: 'generic', url: trimUrl },
        provider: { ctor: 'GenericProvider', url: trimUrl, baseUrl: trimUrl }
      });
      // 恢复为持久化验证地址，供 restart-custom / restart-github 复用
      const backRes = await js('window.api.setUpdateSource({ source: "custom", customUrl: ' + JSON.stringify(CUSTOM_URL) + ' })');
      check(!!backRes && backRes.ok === true && !!backRes.state && backRes.state.updateCustomUrl === CUSTOM_URL && backRes.state.feedLabel === CUSTOM_URL, '恢复自定义地址为持久化验证地址', JSON.stringify(backRes && backRes.state && { url: backRes.state.updateCustomUrl, label: backRes.state.feedLabel }));
      await waitFor(() => updater.getState().feedLabel === CUSTOM_URL, 6000);
      // 结束时停留在自定义源，供 restart-custom 验证重启保持
    } else if (mode === 'restart-custom') {
      await boot();
      /* 复用 run 的 userData：启动即应用上次保存的自定义地址 */
      await verifyFeed({
        tag: '重启保持自定义',
        feed: 'custom', feedLabel: CUSTOM_URL, updateSource: 'custom', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: CUSTOM_URL },
        provider: { ctor: 'GenericProvider', url: CUSTOM_URL, baseUrl: CUSTOM_URL }
      });
      const ui = await uiInfo();
      check(ui.feedText === CUSTOM_URL, '重启后关于页「更新源」一行显示已保存的自定义地址', ui.feedText);
      check(ui.custom === 'true' && ui.customRow === true && !!ui.input && ui.input.value === CUSTOM_URL, '重启后控件选中自定义地址并回填 URL', JSON.stringify({ custom: ui.custom, row: ui.customRow, value: ui.input && ui.input.value }));
      const cfg = readConfig();
      check(!!cfg && cfg.updateSource === 'custom' && cfg.updateCustomUrl === CUSTOM_URL, '重启后 config.json 仍为自定义源', JSON.stringify({ source: cfg && cfg.updateSource, url: cfg && cfg.updateCustomUrl }));

      /* 切到 GitHub，供 restart-github 验证重启保持 */
      const gh = await clickSource('github', 'github');
      check(gh.clicked && gh.ok, '重启后切换 GitHub 生效');
      check(await waitUiFeed(GITHUB_LABEL), '重启后切换 GitHub 界面刷新');
      await verifyFeed({
        tag: '重启后切 GitHub',
        feed: 'github', feedLabel: GITHUB_LABEL, updateSource: 'github', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'github', owner: 'Arnoldkevin', repo: 'ProjectSpecTool' },
        provider: { ctor: 'GitHubProvider', owner: 'Arnoldkevin', repo: 'ProjectSpecTool', baseUrl: 'https://github.com/' }
      });
      const cfgGh = readConfig();
      check(!!cfgGh && cfgGh.updateSource === 'github' && cfgGh.updateCustomUrl === CUSTOM_URL, '切 GitHub 持久化并保留已保存的自定义地址', JSON.stringify({ source: cfgGh && cfgGh.updateSource, url: cfgGh && cfgGh.updateCustomUrl }));
    } else if (mode === 'restart-github') {
      await boot();
      await verifyFeed({
        tag: '重启保持 GitHub',
        feed: 'github', feedLabel: GITHUB_LABEL, updateSource: 'github', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'github', owner: 'Arnoldkevin', repo: 'ProjectSpecTool' },
        provider: { ctor: 'GitHubProvider', owner: 'Arnoldkevin', repo: 'ProjectSpecTool', baseUrl: 'https://github.com/' }
      });
      const ui = await uiInfo();
      check(ui.feedText === GITHUB_LABEL, '重启后关于页「更新源」一行显示 GitHub feedLabel', ui.feedText);
      check(ui.github === 'true' && ui.domestic === 'false' && ui.custom === 'false' && ui.customRow === false && ui.input === null, '重启后控件选中 GitHub、不显示自定义输入框', JSON.stringify({ dom: ui.domestic, gh: ui.github, cu: ui.custom, row: ui.customRow }));
      const cfg = readConfig();
      check(!!cfg && cfg.updateSource === 'github' && cfg.updateCustomUrl === CUSTOM_URL, '重启后 config.json 仍为 GitHub 源（保留自定义地址）', JSON.stringify({ source: cfg && cfg.updateSource, url: cfg && cfg.updateCustomUrl }));

      /* 已有已保存地址时点「自定义地址」不需再填：一键切回 */
      const cu = await clickSource('custom', 'custom');
      check(cu.clicked && cu.ok, '重启后点「自定义地址」一键切回已保存地址');
      check(await waitUiFeed(CUSTOM_URL), '重启后一键切回自定义地址界面刷新');
      await verifyFeed({
        tag: '重启后一键切回自定义',
        feed: 'custom', feedLabel: CUSTOM_URL, updateSource: 'custom', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: CUSTOM_URL },
        provider: { ctor: 'GenericProvider', url: CUSTOM_URL, baseUrl: CUSTOM_URL }
      });
      const ui2 = await uiInfo();
      check(ui2.custom === 'true' && ui2.customRow === true && !!ui2.input && ui2.input.value === CUSTOM_URL, '一键切回后输入框回填已保存地址', JSON.stringify({ custom: ui2.custom, value: ui2.input && ui2.input.value }));
    } else if (mode === 'fallback-http' || mode === 'fallback-bogus') {
      const cfgTextBefore = readConfigText();
      await boot();
      await verifyFeed({
        tag: mode + ' 规范化回落',
        feed: 'domestic', feedLabel: DOMESTIC_LABEL, updateSource: 'domestic', updateCustomUrl: '',
        applied: { provider: 'generic', url: DOMESTIC_URL },
        provider: { ctor: 'GenericProvider', url: DOMESTIC_URL, baseUrl: DOMESTIC_URL }
      });
      const ui = await uiInfo();
      check(ui.feedText === DOMESTIC_LABEL && ui.domestic === 'true' && ui.customRow === false, mode + '：关于页与控件回落为国内源', JSON.stringify({ feedText: ui.feedText, dom: ui.domestic, row: ui.customRow }));
      check(readConfigText() === cfgTextBefore, mode + '：规范化只读不写，config.json 逐字节保持不变');
    } else if (mode === 'override') {
      await boot();
      const startupDone = await waitJs('(function(){var u=window.__pst.updateState();return !!u && !!u.lastCheckedAt && u.status!=="checking" && u.status!=="idle";})()', 45000);
      check(startupDone, 'PST_UPDATE_FEED_URL 模式下启动静默检查完成');
      check(await waitFor(() => updater.getState().status === 'up-to-date', 15000), '本地测试源返回已是最新（status=up-to-date）', updater.getState().status);
      const localBase = envFeedUrl.replace(/\/+$/, '') + '/';
      await verifyFeed({
        tag: 'PST_UPDATE_FEED_URL 覆盖',
        feed: 'test', feedLabel: TEST_LABEL, updateSource: 'github', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: envFeedUrl },
        provider: { ctor: 'GenericProvider', url: envFeedUrl, baseUrl: localBase }
      });
      check(updater.getState().updateSource === 'github', '测试源覆盖时仍保留配置的更新源（GitHub）', updater.getState().updateSource);
      await waitUiFeed(TEST_LABEL);
      const ui = await uiInfo();
      check(ui.feedText === TEST_LABEL, '关于页「更新源」显示本地测试更新源', ui.feedText);
      check(ui.github === 'true' && ui.domestic === 'false', '测试源下控件仍显示配置的 GitHub 选中', JSON.stringify({ dom: ui.domestic, gh: ui.github }));
      check(ui.override === true && /PST_UPDATE_FEED_URL/.test(ui.overrideText), '测试源下显示环境变量覆盖提示', ui.overrideText);
      check(await waitJs('!!document.querySelector("[data-update-source-row]")', 4000), '测试源下仍可打开更新源设置控件');

      /* 测试源下切换用户选择：写 config，但实际 feed 仍为本地测试源 */
      const cfgBefore = readConfigText();
      const sw = await clickSource('domestic', 'test');
      check(sw.clicked && sw.ok, '测试源下点击「国内源（默认）」（实际 feed 保持 test）');
      check(await waitFor(() => updater.getState().updateSource === 'domestic', 6000), '测试源下保存国内源写入 state.updateSource=domestic');
      await sleep(250);
      await verifyFeed({
        tag: '测试源覆盖下的新选择',
        feed: 'test', feedLabel: TEST_LABEL, updateSource: 'domestic', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: envFeedUrl },
        provider: { ctor: 'GenericProvider', url: envFeedUrl, baseUrl: localBase }
      });
      const cfgAfter = readConfig();
      check(!!cfgAfter && cfgAfter.updateSource === 'domestic', '测试源下保存的选择仍写入 config.json', JSON.stringify({ source: cfgAfter && cfgAfter.updateSource, url: cfgAfter && cfgAfter.updateCustomUrl }));
      check(readConfigText() !== cfgBefore, '测试源下切换更新源确实改写了 config.json');
      const ui2 = await uiInfo();
      check(ui2.feedText === TEST_LABEL && ui2.domestic === 'true' && ui2.override === true, '测试源下控件选中新保存的国内源，「更新源」一行仍显示本地测试源', JSON.stringify({ feedText: ui2.feedText, dom: ui2.domestic, override: ui2.override }));
      const ev = await updateEvents();
      check(ev.some((e) => e.feed === 'test' && e.updateSource === 'domestic'), '测试源下切换触发 update:state（feed=test / updateSource=domestic）', JSON.stringify(ev));

      /* 再次检查：仍走本地测试源（PST_UPDATE_FEED_URL 不被国内源配置覆盖） */
      const checkedMsBefore = updater.getState().lastCheckedMs;
      check(await click('[data-act="check-update"]'), '测试源下点击「检查更新」');
      const rechecked = await waitFor(() => updater.getState().lastCheckedMs > checkedMsBefore && updater.getState().status === 'up-to-date', 20000);
      check(rechecked, '再次检查仍使用本地测试源并完成', JSON.stringify({ status: updater.getState().status, label: updater.getState().feedLabel }));
      check(updater.getState().feed === 'test' && updater.getState().feedLabel === TEST_LABEL, '再次检查后 feed 仍为 test / 本地测试更新源', JSON.stringify({ feed: updater.getState().feed, label: updater.getState().feedLabel }));
      await verifyFeed({
        tag: '再次检查后',
        feed: 'test', feedLabel: TEST_LABEL, updateSource: 'domestic', updateCustomUrl: CUSTOM_URL,
        applied: { provider: 'generic', url: envFeedUrl },
        provider: { ctor: 'GenericProvider', url: envFeedUrl, baseUrl: localBase }
      });
    } else {
      check(false, '未知的 PST_UPDATE_SOURCE_E2E 模式', mode);
    }
  } catch (e) {
    check(false, '更新源 E2E 执行异常', e && e.stack || e);
  }

  const failed = checks.filter((c) => !c.pass);
  console.log('[update-source-e2e] RESULT ' + (failed.length ? 'FAIL' : 'PASS') + ' (' + (checks.length - failed.length) + '/' + checks.length + ')');
  try {
    fs.writeFileSync(path.join(dir, 'e2e-update-source-report.json'), JSON.stringify({
      pass: failed.length === 0,
      mode,
      checks,
      finishedAt: new Date().toISOString()
    }, null, 2));
  } catch (e) {}
}

module.exports = { runUpdateSourceScenarios };
