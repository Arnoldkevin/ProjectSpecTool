#!/usr/bin/env node
/*
 * 命名双模式（工程 / 产出各自独立：默认简洁，可选标准）纯 Node 单元测试。
 *
 * 不启动 Electron / 宿主软件；覆盖共享纯函数 app/naming-core.js、quicknote 解析兼容，
 * 以及当前目录下的真实临时文件读写（不覆盖已有文件）。
 *
 * Run: node app/scripts/run-naming-unit.js
 * 可用 PST_NAMING_TEST_TMP 指定临时目录（例如 D 盘）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const naming = require(path.join(REPO_ROOT, 'app', 'naming-core.js'));
const quick = require(path.join(REPO_ROOT, 'app', 'quicknote-core.js'));

const BASE_TMP = process.env.PST_NAMING_TEST_TMP || require('os').tmpdir();
fs.mkdirSync(BASE_TMP, { recursive: true });
const RUN_TMP = fs.mkdtempSync(path.join(BASE_TMP, 'pst-naming-node-'));

let total = 0;
let passed = 0;
const failures = [];

function check(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function test(name, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log('PASS  ' + name);
  } catch (e) {
    failures.push({ name, error: e });
    console.log('FAIL  ' + name + ' -> ' + (e && e.message ? e.message : e));
  }
}

function mkDir(name) {
  const dir = path.join(RUN_TMP, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeFile(dir, name, content) {
  const p = path.join(dir, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content === undefined ? 'seed' : content, 'utf8');
  return p;
}

const YEAR = new Date().getFullYear();

// ---------------------------------------------------------------------------
// 配置默认与键名
// ---------------------------------------------------------------------------
test('配置示例含工程/产出两个独立开关且默认简洁', () => {
  const example = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'app', 'config.example.json'), 'utf8'));
  check(example.namingModeEngineering === 'simple', 'config.example.json namingModeEngineering 应为 simple');
  check(example.namingModeOutput === 'simple', 'config.example.json namingModeOutput 应为 simple');
  check(!Object.prototype.hasOwnProperty.call(example, 'namingMode'), '不应保留旧单开关 namingMode');
});

test('normalizeNamingMode 缺失/无效值回落到 simple，仅精确 standard 生效', () => {
  const simpleVals = [undefined, null, '', 'simple', 'Standard', 'STANDARD', 'standard ', 0, false, {}, [], 'weird'];
  simpleVals.forEach((v) => {
    check(naming.normalizeNamingMode(v) === 'simple', '期望 simple: ' + JSON.stringify(v) + ' -> ' + naming.normalizeNamingMode(v));
  });
  check(naming.normalizeNamingMode('standard') === 'standard', '精确 standard 应为 standard');

  // 工程/产出两个键各自独立规范化（模拟：工程 standard + 产出缺失 -> 标准/简洁）。
  const keyEng = 'namingModeEngineering';
  const keyOut = 'namingModeOutput';
  const cfg = { [keyEng]: 'standard', [keyOut]: undefined };
  check(naming.normalizeNamingMode(cfg[keyEng]) === 'standard', '工程开关独立读取 standard');
  check(naming.normalizeNamingMode(cfg[keyOut]) === 'simple', '产出开关缺省回落 simple');
  cfg[keyEng] = 'bad';
  cfg[keyOut] = 'standard';
  check(naming.normalizeNamingMode(cfg[keyEng]) === 'simple', '工程开关无效回落 simple');
  check(naming.normalizeNamingMode(cfg[keyOut]) === 'standard', '产出开关独立读取 standard');
});

// ---------------------------------------------------------------------------
// MMDD 日期格式
// ---------------------------------------------------------------------------
test('getTodayMmdd 输出本地 4 位 MMDD（含补零）', () => {
  check(naming.getTodayMmdd(new Date(2026, 11, 1, 10, 0, 0)) === '1201', '12月1日 -> 1201');
  check(naming.getTodayMmdd(new Date(2026, 0, 5, 23, 59, 59)) === '0105', '1月5日 -> 0105');
  check(naming.getTodayMmdd(new Date(2026, 9, 9, 0, 0, 0)) === '1009', '10月9日 -> 1009');
  check(naming.getTodayMmdd(new Date(2024, 1, 29, 12, 0, 0)) === '0229', '闰日 -> 0229');
  const today = naming.getTodayMmdd();
  check(/^(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(today), '今天 MMDD 格式正确: ' + today);
  check(naming.isValidSimpleMmdd('1201') === true && naming.isValidSimpleMmdd('0229') === true, '合法 MMDD');
  check(naming.isValidSimpleMmdd('1301') === false && naming.isValidSimpleMmdd('0000') === false &&
    naming.isValidSimpleMmdd('0231') === false && naming.isValidSimpleMmdd('0431') === false,
    '非法 MMDD 拒绝');
});

// ---------------------------------------------------------------------------
// 简洁名解析与格式化
// ---------------------------------------------------------------------------
test('parseSimpleName 识别 内容名_MMDD[_序号] 且不误判其他形态', () => {
  const a = naming.parseSimpleName('基地边缘测试_1201');
  check(a && a.content === '基地边缘测试' && a.mmdd === '1201' && a.seq === 1 && a.bare === true, '裸日期: ' + JSON.stringify(a));
  const b = naming.parseSimpleName('基地边缘测试_1201_2');
  check(b && b.content === '基地边缘测试' && b.mmdd === '1201' && b.seq === 2 && b.bare === false, '序号2: ' + JSON.stringify(b));
  const c = naming.parseSimpleName('客户A_精修_0105_10');
  check(c && c.content === '客户A_精修' && c.mmdd === '0105' && c.seq === 10, '含下划线内容+两位序号: ' + JSON.stringify(c));
  const invalid = [
    '基地边缘测试', '基地边缘测试_V01', '基地边缘测试_1201_01', '基地边缘测试_1201_0',
    '基地边缘测试_1301', '基地边缘测试_0000', '基地边缘测试_0231', '基地边缘测试_0431',
    '基地边缘测试_1201_', '_1201', '基地边缘测试_1201_2_3', '基地边缘测试_20261203_01',
    'KHXM_AE_主合成_V01_张三', '主合成_20261203_01'
  ];
  invalid.forEach((s) => {
    check(naming.parseSimpleName(s) === null, '不应解析为简洁名: ' + s + ' -> ' + JSON.stringify(naming.parseSimpleName(s)));
  });
});

test('formatSimpleStem / formatSimpleFileName / nameToStem 规则', () => {
  check(naming.formatSimpleStem('基地边缘测试', '1201', 1) === '基地边缘测试_1201', 'seq=1 无后缀');
  check(naming.formatSimpleStem('基地边缘测试', '1201', 2) === '基地边缘测试_1201_2', 'seq=2 后缀 _2');
  check(naming.formatSimpleStem('基地边缘测试', '1201', 10) === '基地边缘测试_1201_10', 'seq=10 不补零');
  check(naming.formatSimpleStem('基地边缘测试', '1201', 0) === '基地边缘测试_1201', '非法 seq 回落 1');
  check(naming.formatSimpleFileName('动画', '1201', 3, '.mp4') === '动画_1201_3.mp4', '文件名拼接扩展名');
  check(naming.nameToStem('D:/proj/动画_1201_3.mp4') === '动画_1201_3', '路径提取 stem');
  check(naming.nameToStem('动画_1201') === '动画_1201', '无扩展名保持');
  check(naming.nameToStem('动画.测试.mp4') === '动画.测试', '只去掉最后扩展名');
});

// ---------------------------------------------------------------------------
// 内容名提取（去前缀 / 去标准模板 / 保留手填内容）
// ---------------------------------------------------------------------------
test('simpleContentName 去除项目/客户前缀与标准模板部件', () => {
  check(naming.simpleContentName('KHXM_主合成', ['KHXM']) === '主合成', '前缀剥离');
  check(naming.simpleContentName('khxm_主合成', ['KHXM']) === '主合成', '前缀大小写不敏感');
  check(naming.simpleContentName('P001_20261219_客户A_项目_内容', ['KHXM', 'P001_20261219_客户A_项目']) === '内容', '长前缀优先');
  check(naming.simpleContentName('项目_客户_内容', ['项目', '客户']) === '内容', '重复剥离多前缀');
  check(naming.simpleContentName('客户_客户_内容', ['客户']) === '内容', '同前缀重复剥离');
  check(naming.simpleContentName('KHXM_AE_主合成_V01_张三', ['KHXM']) === '主合成', '标准 AE 全名');
  check(naming.simpleContentName('KHXM_CG_主场景_V02_01_李四', ['KHXM']) === '主场景', '标准 CG 小版名');
  check(naming.simpleContentName('KHXM_BL_镜头_VF_王五', ['KHXM']) === '镜头', '标准 BL 终版名');
  check(naming.simpleContentName('主场景_20261203_01', []) === '主场景', '标准草稿名');
  check(naming.simpleContentName('KHXM_动画_20261203_01_1080p', ['KHXM']) === '动画', '标准输出名');
  check(naming.simpleContentName('预告版_V02_20261214_凯文', ['星河汽车']) === '预告版', '带版本/日期/作者后缀');
  check(naming.simpleContentName('KHXM_品牌片_V01', ['KHXM']) === '品牌片', '带版本后缀');
  check(naming.simpleContentName('KHXM_AE_主合成', ['KHXM']) === '主合成', '带类型标记');
  check(naming.simpleContentName('KHXM_主合成_V01_02_张三', ['KHXM']) === '主合成', '小版号后缀');
  check(naming.simpleContentName('KHXM_主合成_VF', ['KHXM']) === '主合成', 'VF 后缀');
});

test('simpleContentName 保留手填内容、清理非法字符并兜底', () => {
  check(naming.simpleContentName('客户A精修', ['KHXM']) === '客户A精修', '普通手填内容原样保留');
  check(naming.simpleContentName('客户A_精修版', ['KHXM', '项目']) === '客户A_精修版', '含下划线手填保留');
  check(naming.simpleContentName('S01_镜头', ['KHXM']) === 'S01_镜头', '编号+内容保留');
  check(naming.simpleContentName('KHXM内容', ['KHXM']) === 'KHXM内容', '非前缀边界不误删');
  check(naming.simpleContentName('新/内容:测试*?"<>|\\', []) === '新_内容_测试_______', '非法字符替换为下划线');
  check(naming.simpleContentName('  ..带空格内容..  ', []) === '带空格内容', '去首尾空白与句点');
  check(naming.simpleContentName('   ', [], '主合成') === '主合成', '空白回退默认');
  check(naming.simpleContentName('', ['KHXM'], '主合成') === '主合成', '空字符串回退默认');
  check(naming.simpleContentName('KHXM_', ['KHXM'], '主合成') === '主合成', '仅前缀回退默认');
  check(naming.simpleContentName('KHXM_AE_主合成_V01_张三', ['KHXM'], '兜底') === '主合成', '标准名优先提取内容而非兜底');
  const once = naming.simpleContentName('KHXM_AE_主合成_V01_张三', ['KHXM']);
  check(naming.simpleContentName(once, ['KHXM']) === once, '提取结果幂等');
});

// ---------------------------------------------------------------------------
// 序号计算、同日递增不覆盖、跨天重置、目录隔离
// ---------------------------------------------------------------------------
test('nextSimpleSeqFromNames 同日取最大序号+1，跨天/跨内容/跨目录互不影响', () => {
  const names = [
    '基地边缘测试_1201.aep',
    '基地边缘测试_1201_2.aep',
    '基地边缘测试_1201_4.mov',
    '基地边缘测试_1202.aep',
    '基地边缘测试_1202_9.aep',
    '其他内容_1201_7.aep',
    { name: '基地边缘测试_1201_3.aep' },
    '动画_0105_2.mp4'
  ];
  check(naming.nextSimpleSeqFromNames(names, '基地边缘测试', '1201') === 5, '同日跨扩展名取最大+1');
  check(naming.nextSimpleSeqFromNames(names, '基地边缘测试', '1202') === 10, '不同日期独立');
  check(naming.nextSimpleSeqFromNames(names, '基地边缘测试', '1203') === 1, '跨天从裸日期重新开始');
  check(naming.nextSimpleSeqFromNames(names, '其他内容', '1201') === 8, '不同内容独立');
  check(naming.nextSimpleSeqFromNames(names, '动画', '0105') === 3, '不同内容日期组合');
  check(naming.nextSimpleSeqFromNames([], '全新内容', '1201') === 1, '空目录裸序号 1');
  check(naming.nextSimpleSeqFromNames(['Logo_1201_3.mov'], 'logo', '1201') === 4, '内容名不区分大小写');
});

test('resolveSimpleTargetInDir 绝不覆盖已有文件，跨天重置，跨目录独立', () => {
  const dirA = mkDir('target_a');
  const dirB = mkDir('target_b');
  const seed1 = writeFile(dirA, '基地边缘测试_1201.aep', 'KEEP-AEP');
  const seed2 = writeFile(dirA, '基地边缘测试_1201_2.aep', 'KEEP-AEP-2');
  const seed4 = writeFile(dirA, '基地边缘测试_1201_4.mov', 'KEEP-MOV-4');
  writeFile(dirA, '其他内容_1201.aep', 'KEEP-OTHER');

  const t1 = naming.resolveSimpleTargetInDir(dirA, '基地边缘测试', '1201', '.aep');
  check(t1.seq === 5 && t1.fileName === '基地边缘测试_1201_5.aep' && t1.stem === '基地边缘测试_1201_5', '同日最大+1: ' + JSON.stringify(t1));
  check(!fs.existsSync(t1.fullPath), '返回路径尚不存在');
  check(fs.readFileSync(seed1, 'utf8') === 'KEEP-AEP' && fs.readFileSync(seed2, 'utf8') === 'KEEP-AEP-2' &&
    fs.readFileSync(seed4, 'utf8') === 'KEEP-MOV-4', '已有文件内容未被改动');

  // 模拟实际写入后再解析：必须继续递增，不覆盖刚写入的文件。
  fs.writeFileSync(t1.fullPath, 'NEW-5', 'utf8');
  const t2 = naming.resolveSimpleTargetInDir(dirA, '基地边缘测试', '1201', '.aep');
  check(t2.seq === 6 && t2.fileName === '基地边缘测试_1201_6.aep', '再次解析递增: ' + JSON.stringify(t2));
  check(fs.readFileSync(t1.fullPath, 'utf8') === 'NEW-5', '刚写入文件保持 intact');

  // 跨天：同内容不同 MMDD 重新从裸日期开始，旧日期文件不受影响。
  const crossDay = naming.resolveSimpleTargetInDir(dirA, '基地边缘测试', '1202', '.aep');
  check(crossDay.seq === 1 && crossDay.fileName === '基地边缘测试_1202.aep', '跨天重置裸日期: ' + JSON.stringify(crossDay));
  check(!fs.existsSync(crossDay.fullPath), '跨天目标不存在');
  fs.writeFileSync(crossDay.fullPath, 'DAY2', 'utf8');
  check(fs.readFileSync(seed1, 'utf8') === 'KEEP-AEP', '跨天保存不动旧日期文件');

  // 目录隔离：空目录同内容同日仍为裸日期，不受 dirA 的序号影响。
  const dirB1 = naming.resolveSimpleTargetInDir(dirB, '基地边缘测试', '1201', '.aep');
  check(dirB1.seq === 1 && dirB1.fileName === '基地边缘测试_1201.aep', '不同目录独立从裸日期开始: ' + JSON.stringify(dirB1));
  writeFile(dirB, '基地边缘测试_1201.aep', 'DIRB');
  const dirB2 = naming.resolveSimpleTargetInDir(dirB, '基地边缘测试', '1201', '.aep');
  check(dirB2.seq === 2 && dirB2.fileName === '基地边缘测试_1201_2.aep', 'dirB 自行递增: ' + JSON.stringify(dirB2));
  check(fs.readFileSync(path.join(dirA, '基地边缘测试_1201.aep'), 'utf8') === 'KEEP-AEP', 'dirA 不受 dirB 影响');

  // 其他内容独立；即使存在无法解析为同内容的旧文件也不会被覆盖。
  const other = naming.resolveSimpleTargetInDir(dirA, '其他内容', '1201', '.aep');
  check(other.seq === 2 && other.fileName === '其他内容_1201_2.aep', '跨内容独立: ' + JSON.stringify(other));

  // 排除旧路径：桌面端改名场景不会把自己当成冲突，且改到相同内容会递增。
  const exclude = naming.resolveSimpleTargetInDir(dirA, '基地边缘测试', '1201', '.aep', seed1);
  check(exclude.seq === 6 && exclude.fileName === '基地边缘测试_1201_6.aep', 'excludePath 与现有扫描一致: ' + JSON.stringify(exclude));
});

test('resolveSimpleDirInParent 生成 内容名_MMDD[_序号] 渲染目录且不覆盖已有目录/文件', () => {
  const parent = mkDir('render_parent');
  fs.mkdirSync(path.join(parent, '动画_1201'), { recursive: true });
  writeFile(parent, '动画_1201_2', 'a-file-with-same-stem');
  writeFile(parent, '动画_1202_5.mp4', 'other-day');

  const d1 = naming.resolveSimpleDirInParent(parent, '动画', '1201');
  check(d1.seq === 3 && d1.stem === '动画_1201_3' && path.basename(d1.dirPath) === '动画_1201_3', '目录序号取最大+1: ' + JSON.stringify(d1));
  check(d1.prefix === d1.dirPath + path.sep, '前缀以目录分隔符结尾');
  check(!fs.existsSync(d1.dirPath), '目录尚不存在');

  const day2 = naming.resolveSimpleDirInParent(parent, '动画', '1202');
  check(day2.seq === 6 && day2.stem === '动画_1202_6', '跨天仍独立按该日已有目录/文件递增: ' + JSON.stringify(day2));

  const freshParent = mkDir('render_parent_fresh');
  const fresh = naming.resolveSimpleDirInParent(freshParent, '动画', '1201');
  check(fresh.seq === 1 && fresh.stem === '动画_1201' && path.basename(fresh.dirPath) === '动画_1201', '新父目录裸日期: ' + JSON.stringify(fresh));
  fs.mkdirSync(fresh.dirPath, { recursive: true });
  const next = naming.resolveSimpleDirInParent(freshParent, '动画', '1201');
  check(next.seq === 2 && path.basename(next.dirPath) === '动画_1201_2', '已有目录后递增: ' + JSON.stringify(next));
});

// ---------------------------------------------------------------------------
// quicknote 解析 / 展示兼容
// ---------------------------------------------------------------------------
test('quicknote 标准命名解析与展示保持不变（含旧 _V01 标准模板）', () => {
  const ae = quick.parseEngineeringName('星河汽车_AE_主合成_V05_凯文', 'AE');
  check(ae.matched === true && ae.simple !== true && ae.content === '主合成' && ae.version === 'V05' &&
    ae.author === '凯文' && ae.prefix === '星河汽车', 'AE 标准解析: ' + JSON.stringify(ae));
  check(quick.engineeringDisplayName('星河汽车_AE_主合成_V05_凯文.aep', 'AE') === '主合成 · V05', 'AE 标准展示');
  check(quick.engineeringDisplayName('星河汽车_CG_主场景_V01_李四.c4d', 'C4D') === '主场景 · V01', 'C4D 标准展示');
  check(quick.engineeringDisplayName('星河汽车_CG_场景_V03_王五.blend', 'BL') === '场景 · V03', 'BL 标准展示');
  check(quick.engineeringDisplayName('星河汽车_主剪辑_V02_20261203_凯文.prproj', 'PR') === '主剪辑 · V02', 'PR 标准展示');
  const oldV = quick.parseEngineeringName('KHXM_AE_旧工程_V01_张三', 'AE');
  check(oldV.matched === true && oldV.content === '旧工程' && oldV.version === 'V01', '旧 _V01 模板兼容解析: ' + JSON.stringify(oldV));
  const draft = quick.parseEngineeringName('场景_20261203_01', 'AE', { draft: true });
  check(draft.matched === true && draft.simple !== true && draft.content === '场景' && draft.date === '20261203', '标准草稿解析不误判简洁: ' + JSON.stringify(draft));
  const plain = quick.parseEngineeringName('灯光测试_最终版', 'C4D');
  check(plain.matched === false && plain.content === '灯光测试_最终版', '旧非标准文件展示不变: ' + JSON.stringify(plain));
  check(quick.engineeringDisplayName('灯光测试_最终版.c4d', 'C4D') === '灯光测试_最终版', '旧非标准显示名不变');
});

test('quicknote 识别简洁命名并单独展示内容名（不误判版本号）', () => {
  const p1 = quick.parseEngineeringName('基地边缘测试_1201', 'AE');
  check(p1.matched === true && p1.simple === true && p1.content === '基地边缘测试' &&
    p1.contentStart === 0 && p1.contentEnd === 6 && p1.version === '' && p1.mmdd === '1201' &&
    p1.date === '1201' && p1.seq === 1, 'AE 简洁裸日期解析: ' + JSON.stringify(p1));
  const p2 = quick.parseEngineeringName('基地边缘测试_1201_2', 'AE');
  check(p2.matched === true && p2.simple === true && p2.content === '基地边缘测试' &&
    p2.version === '' && p2.seq === 2, 'AE 简洁带序号解析: ' + JSON.stringify(p2));
  check(quick.engineeringDisplayName('基地边缘测试_1201_2.aep', 'AE') === '基地边缘测试', '简洁显示内容名（无 · 版本）');
  const pc = quick.parseEngineeringName('场景_1220_3', 'C4D');
  check(pc.matched === true && pc.simple === true && pc.content === '场景' && pc.seq === 3, 'C4D 简洁解析: ' + JSON.stringify(pc));
  check(quick.engineeringDisplayName('场景_1220_3.c4d', 'C4D') === '场景', 'C4D 简洁展示');
  const pb = quick.parseEngineeringName('镜头_0105', 'BL');
  check(pb.matched === true && pb.simple === true && pb.content === '镜头', 'BL 简洁解析: ' + JSON.stringify(pb));
  check(quick.engineeringDisplayName('镜头_0105.blend', 'BL') === '镜头', 'BL 简洁展示');
  const pp = quick.parseEngineeringName('剪辑_0105_2', 'PR');
  check(pp.matched === true && pp.simple === true && pp.content === '剪辑', 'PR 简洁解析: ' + JSON.stringify(pp));
  check(quick.engineeringDisplayName('剪辑_0105_2.prproj', 'PR') === '剪辑', 'PR 简洁展示');
  const pd = quick.parseEngineeringName('草稿场景_1201_2', 'AE', { draft: true });
  check(pd.matched === true && pd.simple === true && pd.content === '草稿场景' && pd.seq === 2, '简洁草稿解析: ' + JSON.stringify(pd));
  // 标准模板优先于简洁解析，不会被误判为简洁。
  const std = quick.parseEngineeringName('星河汽车_AE_主合成_V05_凯文', 'AE');
  check(std.simple !== true, '标准模板不会被误判为简洁');
});

// ---------------------------------------------------------------------------
// 结果汇总与清理
// ---------------------------------------------------------------------------
try {
  fs.rmSync(RUN_TMP, { recursive: true, force: true });
} catch (e) {}

console.log('SUMMARY: passed=' + passed + ' failed=' + failures.length + ' total=' + total);
if (failures.length) {
  failures.forEach((f) => {
    console.log('--- ' + f.name);
    if (f.error && f.error.stack) console.log(f.error.stack);
  });
  process.exit(1);
}
process.exit(0);
