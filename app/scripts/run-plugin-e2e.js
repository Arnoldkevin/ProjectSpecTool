'use strict';

/* run-plugin-e2e.js — 用真实的 Electron 应用跑插件部署 E2E。
 *
 *   cd app
 *   npm run e2e:plugins
 *
 * 可选环境变量：
 *   PST_PLUGIN_E2E_SHOTS=<目录>   截图与报告输出目录（默认临时目录）
 *   PST_PLUGIN_E2E_TARGETS=<目录> 部署目标临时树（默认临时目录）
 *
 * 测试期间所有部署目标都在临时目录内，不会写入真实 Program Files /
 * Adobe / Maxon / Blender 目录。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const appDir = path.resolve(__dirname, '..');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

const targets = process.env.PST_PLUGIN_E2E_TARGETS
  ? path.resolve(process.env.PST_PLUGIN_E2E_TARGETS)
  : path.join(os.tmpdir(), 'pst-plugin-e2e-' + stamp + '-targets');

const shots = process.env.PST_PLUGIN_E2E_SHOTS
  ? path.resolve(process.env.PST_PLUGIN_E2E_SHOTS)
  : path.join(os.tmpdir(), 'pst-plugin-e2e-' + stamp + '-shots');

fs.mkdirSync(targets, { recursive: true });
fs.mkdirSync(shots, { recursive: true });

console.log('[run-plugin-e2e] app      =', appDir);
console.log('[run-plugin-e2e] targets  =', targets);
console.log('[run-plugin-e2e] shots    =', shots);

let electronPath;
try {
  electronPath = require('electron');
} catch (e) {
  console.error('[run-plugin-e2e] 未找到 electron，请先在 app/ 下执行 npm install');
  process.exit(1);
}
if (typeof electronPath !== 'string') {
  console.error('[run-plugin-e2e] 无法解析 electron 可执行文件路径（该脚本需用 node 运行，不能在 electron 内运行）');
  process.exit(1);
}

const userData = path.join(os.tmpdir(), 'pst-plugin-e2e-' + stamp + '-userdata');
fs.mkdirSync(userData, { recursive: true });
fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
  projectsRoot: '',
  defaultAuthor: '插件验收',
  lastProjectPath: '',
  defaultResolution: '1080p',
  onboardingCompleted: true,
  firstRunCompleted: true
}, null, 2) + '\n', 'utf8');

const env = Object.assign({}, process.env, {
  PST_CAPTURE_DIR: shots,
  PST_PLUGIN_E2E: '1',
  PST_PLUGIN_TARGET_OVERRIDE: targets,
  PST_USER_DATA: userData
});
delete env.PST_E2E;
delete env.PST_E2E_ROOT;
delete env.PST_E2E_ROOT2;
delete env.PST_PLUGIN_FORCE_ELEVATE;
delete env.PST_PLUGIN_ELEVATION_STUB;
delete env.PST_INSTALL_DIR_OVERRIDE;

const res = spawnSync(electronPath, ['.'], {
  cwd: appDir,
  env,
  stdio: 'inherit',
  windowsHide: false
});

if (res.error) {
  console.error('[run-plugin-e2e] 启动应用失败：', res.error.message || res.error);
  process.exit(1);
}

const reportPath = path.join(shots, 'e2e-plugin-report.json');
let report = null;
try {
  report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
} catch (e) {
  console.error('[run-plugin-e2e] 未找到 E2E 报告：', reportPath);
  process.exit(1);
}

const failed = (report.checks || []).filter(c => !c.pass);
console.log('');
console.log('================ 插件部署 E2E 结果 ================');
for (const c of report.checks || []) {
  console.log((c.pass ? 'PASS' : 'FAIL') + '  ' + c.name + (c.detail ? '  ::  ' + c.detail : ''));
}
console.log('--------------------------------------------------');
console.log('总计 ' + (report.checks || []).length + ' 项，失败 ' + failed.length + ' 项');
console.log('报告：' + reportPath);
console.log('截图目录：' + shots);
console.log('==================================================');

process.exit(report.pass === true ? 0 : 1);
