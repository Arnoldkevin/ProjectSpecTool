'use strict';
/* 复用 run-plugin-ae-stub.js 的模拟宿主，并把插件内部函数暴露给测试。 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const NAMES = ['fs', 'path', 'AE_JSX', 'RUN_TMP', 'TODAY', 'RQ_STATUS', 'FakeFile', 'FakeFolder', 'FakeCompItem', 'makeEnv', 'makeProjectDir',
  'createAeContext', 'updateConfig', 'readConfig', 'writeBytes', 'readNotesItems', 'ledgerOf', 'saveDialogHandler', 'setEdit', 'findButton',
  'findControl', 'allControls', 'runPendingTick', 'findPendingTask', 'runScheduledTask', 'defaultDialogAction', 'clickDialogButton',
  'makeRenderQueueItem', 'openDoc', 'selectProjectByName', 'listFilesRec', 'rmrf'];

function loadHarness(expose) {
  const dir = path.resolve(__dirname, '..');
  const file = path.join(dir, 'run-plugin-ae-stub.js');
  let src = fs.readFileSync(file, 'utf8');
  const cut = src.indexOf('// Test 1:');
  const hook = 'new vm.Script(code, { filename: AE_JSX }).runInContext(sandbox);';
  if (cut < 0 || !src.includes(hook)) throw new Error('无法定位模拟宿主环境');
  src = src.slice(0, cut).replace(hook, 'if (opts.prepare) code = opts.prepare(code, ctx);\n    ' + hook);
  src += '\nmodule.exports = { ' + NAMES.join(', ') + ' };\n';
  const m = new Module(file, module);
  m.filename = file;
  m.paths = Module._nodeModulePaths(dir);
  m._compile(src, file);
  const H = m.exports;
  H.boot = (env, file2, opts) => {
    const o = Object.assign({ es3Strict: true }, opts);
    const user = o.prepare;
    o.prepare = (code, ctx) => {
      ctx.onSleep = (ms) => { ctx.timeOffsetMs += ms; };
      const inj = '\n    $.global.__api = {' + expose.map((n) => n + ':' + n).join(',') + '};\n    buildUI(thisObj);\n})(this);';
      const out = code.replace(/\n    buildUI\(thisObj\);\s*\n\}\)\(this\);\s*$/, () => inj);
      return user ? user(out, ctx) : out;
    };
    const ctx = H.createAeContext(env, file2, '片头', o);
    ctx.fn = ctx.sandbox.$.global.__api;
    // 跨 realm 的数组不被插件识别，参数先在插件内解析
    ctx.inner = (v) => ctx.fn.parseJsonSafe(JSON.stringify(v));
    ctx.rpc = (method, params, timeout, id) => JSON.parse(JSON.stringify(ctx.fn.bridgeCall(method, ctx.inner(params || {}), timeout, id)));
    return ctx;
  };
  return H;
}

module.exports = { loadHarness };
