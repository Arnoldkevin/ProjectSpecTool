'use strict';
/* 后台启动信息：插件经 explorer.exe 打开 <userData>/bridge/launch.lnk 拉起桌面端。 */
const fs = require('fs');
const path = require('path');

const FLAG = '--background';
const isBackground = (argv) => Array.isArray(argv) && argv.includes(FLAG);
const quote = (a) => (/[\s"]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a);

function writeLauncher(core, o) {
  const env = o.env || process.env;
  const testMode = Object.keys(env).some((k) => k.startsWith('PST_'));
  // 资源管理器启动的进程不继承 PST_* 环境，测试模式下只允许指向自带隔离的入口脚本。
  const entry = testMode ? String(env.PST_BRIDGE_LAUNCH_SCRIPT || '') : (o.packaged ? '' : o.appDir);
  const args = (entry ? [entry] : []).concat(FLAG);
  const dir = path.join(core.userDataDir, 'bridge');
  const lnk = path.join(dir, 'launch.lnk');
  fs.mkdirSync(dir, { recursive: true });
  core.writeFileAtomic(path.join(dir, 'launcher.json'), JSON.stringify({ exePath: o.exePath, args, appVersion: core.APP_VERSION }, null, 2) + '\n');
  let ok = false;
  if (o.writeShortcut && (!testMode || entry)) {
    try { ok = !!o.writeShortcut(lnk, { target: o.exePath, args: args.map(quote).join(' '), cwd: path.dirname(o.exePath), description: '项目规范助手' }); }
    catch (e) { core.logger.warn('bridge', '生成后台启动快捷方式失败', e); }
  }
  if (!ok) fs.rmSync(lnk, { force: true });
  return ok;
}

module.exports = { FLAG, isBackground, writeLauncher };
