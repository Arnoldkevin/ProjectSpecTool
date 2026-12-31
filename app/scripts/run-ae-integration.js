#!/usr/bin/env node
/* 集成测试：模拟 AE 插件 ↔ 真实 HTTP 接口服务 ↔ 临时项目库。 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadHarness } = require('./lib/ae-harness');
const { createHttpHost } = require('./lib/ae-http-host');

const H = loadHarness(['parseJsonSafe', 'bridgeCall']);
const env = H.makeEnv('int');
const ud = path.join(env.appdata, '项目规范助手');
const dir = path.join(env.proj, '03_AE合成工程', '01_主工程文件');
const aep = H.writeBytes(path.join(dir, 'KHXM_AE_片头_V01_张三.aep'));
const host = createHttpHost({ userDataDir: ud, appDir: env.toolroot, testRoot: H.RUN_TMP });
let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e)); }
}

(async () => {
  let c, ep;
  await step('连接并识别项目', async () => {
    ep = await host.start();
    c = H.boot(env, aep, { bridge: host });
    assert.ok(c.ui.txtStatus.text.includes(path.basename(env.proj)), c.ui.txtStatus.text);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(ud, 'current_engineering_ae.json'), 'utf8')).filePath, aep);
  });
  await step('备注写入与冲突覆盖', () => {
    c.ui.etCurNote.text = '集成备注 😀';
    c.ui.btnSaveCurNote.onClick();
    assert.strictEqual(H.readNotesItems(env.proj).items[0].note, '集成备注 😀');
    const f = path.join(env.proj, '.project_notes.json');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('集成备注 😀', '外部修改'));
    c.ui.etCurNote.text = '最终';
    c.ui.btnSaveCurNote.onClick();
    assert.ok(c.confirms[0].includes('外部修改'));
    assert.strictEqual(H.readNotesItems(env.proj).items[0].note, '最终');
  });
  await step('保存工程并连续入队', () => {
    c.ui.btnSaveMajor.onClick();
    assert.strictEqual(path.basename(c.saveCalls[0].fsName), 'KHXM_AE_片头_V02_张三.aep');
    c.ui.btnRenDraft.onClick();
    c.ui.btnRenDraft.onClick();
    assert.notStrictEqual(c.renderQueue[0].om.file.fsName, c.renderQueue[1].om.file.fsName);
    assert.deepStrictEqual(H.ledgerOf(env.proj).events.map((e) => e.type), ['save', 'output', 'output']);
  });
  await step('较大的工程列表完整传输', () => {
    for (let i = 0; i < 300; i++) H.writeBytes(path.join(dir, `批量工程_${i}.aep`));
    c.ui.btnRefresh.onClick();
    assert.strictEqual(c.ui.lstFiles.items.length, 302);
  });
  await step('服务异常退出后提交进入 outbox，重启后补发', async () => {
    const save = c.app.project.save;
    const box = path.join(ud, 'bridge', 'outbox');
    // 保存完成后结束服务进程；进程退出前的间隙用拒绝连接模拟
    const real = c.sandbox.Socket;
    c.app.project.save = function (f) { save.call(this, f); process.kill(host.child.pid); c.sandbox.Socket = function () { this.open = () => false; this.close = () => {}; }; };
    c.ui.btnSaveMajor.onClick();
    c.app.project.save = save;
    c.sandbox.Socket = real;
    await host.stop(true);
    assert.strictEqual(fs.readdirSync(box).length, 1);
    H.runPendingTick(c);
    assert.ok(c.ui.txtStatus.text.includes('无法连接'), c.ui.txtStatus.text);
    const ep2 = await host.start();
    assert.notStrictEqual(ep2.token, ep.token);
    H.runPendingTick(c);
    assert.deepStrictEqual(fs.readdirSync(box), []);
    assert.strictEqual(H.ledgerOf(env.proj).events.length, 4);
  });
  await step('打开主窗口与正常退出', async () => {
    c.ui.btnTopNewProj.onClick();
    await host.stop();
    assert.strictEqual(host.opened.length, 1);
    assert.ok(!fs.existsSync(path.join(ud, 'bridge', 'endpoint.json')));
  });
  await host.stop(true);
  H.rmrf(H.RUN_TMP);
  console.log(`SUMMARY: passed=${passed} failed=${failed} total=${passed + failed}`);
  process.exit(failed ? 1 : 0);
})();
