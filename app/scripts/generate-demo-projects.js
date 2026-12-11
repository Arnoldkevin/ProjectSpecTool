'use strict';

/* generate-demo-projects.js — 生成内置示例项目到仓库根目录 demo-projects/。
 *
 *   cd app
 *   node scripts/generate-demo-projects.js
 *
 * 生成规则与 app/rules.json 保持一致：
 *   - 项目文件夹：{ID}_{DATE}_{CLIENT}_{PROJECT}，如 P001_20261101_星河汽车_品牌TVC
 *   - 每个项目都创建 rules.json 的完整标准目录树
 *   - 工程文件扩展名 .aep / .c4d / .prproj / .blend
 *   - 成片目录放 DRAFT / REVIEW / FINAL 小文件，04_POSTER封面截图 放封面占位图
 *   - .project_notes.json 备注只使用 main / key / test 三种标记
 *
 * RC4 重点：8 个示例项目的时间分散到今天 2 个、昨天 2 个、本周 2 个、更早 2 个，
 * 并同步设置所有工程/产出文件 mtime 与备注 updatedAt，让「最近改动」和「全部项目」
 * 都能出现 今天 / 昨天 / 本周 / 更早 四个分组。
 *
 * 示例体积目标：整套 ≤ 20MB。脚本是幂等的，重复运行会先删掉 demo-projects/ 再重建。
 * 生成结果需要提交到 git，供开发模式直接读取；打包时由 extraResources 复制。
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_ROOT = path.join(REPO_ROOT, 'demo-projects');
const RULES = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'app', 'rules.json'), 'utf8'));

const STANDARD_FOLDERS = RULES.folders.map(f => String(f).replace(/\\/g, path.sep));
const DRAFT_DIR = RULES.scanRoots.draftFolderName || '00_测试草稿';

const NOW = new Date();

function at(daysAgo, hour, minute) {
  const d = new Date(NOW);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d;
}
function ymd(d) {
  return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
}
function ymdhm(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') +
    ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/* 时间分布：今天 2 / 昨天 2 / 本周 2 / 更早 2（按当前日期动态计算）。 */
const PROJECT_SEED = [
  { id: 'P001', bucket: 'older', hour: 10, minute: 10, offsetDays: 45, when: at(45, 10, 10), client: '星河汽车', name: '品牌TVC', prefix: '星河汽车', author: '凯文', type: '企业宣传片', resolution: '4K',
    ae: '主合成', cg: '车漆灯光', pr: '品牌TVC', blend: '', marks: { ae: 'main', cg: 'key', pr: 'key', draft: 'test' } },
  { id: 'P002', bucket: 'older', hour: 15, minute: 20, offsetDays: 20, when: at(20, 15, 20), client: '新岚科技', name: '产品宣传片', prefix: '新岚科技', author: '凯文', type: '产品宣传片', resolution: '4K',
    ae: '产品合成', cg: '产品渲染', pr: '产品片', blend: '', marks: { ae: 'key', cg: 'key', pr: 'main', draft: '' } },
  { id: 'P003', bucket: 'week', hour: 9, minute: 40, when: at(3, 9, 40), client: '城市文旅', name: '发布会', prefix: '城市文旅', author: '阿林', type: '发布会主视觉', resolution: '1080x1920',
    ae: '大屏主视觉', cg: '城市三维', pr: '发布会', blend: '', marks: { ae: 'main', cg: 'test', pr: '', draft: 'test' } },
  { id: 'P004', bucket: 'week', hour: 14, minute: 15, when: at(2, 14, 15), client: '咖啡品牌', name: '短视频', prefix: '咖啡品牌', author: '小周', type: '短视频', resolution: '1080x1920',
    ae: '竖版合成', cg: '', pr: '短视频', blend: '拉花镜头', marks: { ae: 'key', cg: '', pr: 'main', draft: 'test' } },
  { id: 'P005', bucket: 'yesterday', hour: 11, minute: 5, when: at(1, 11, 5), client: '星河汽车', name: '大促KV', prefix: '星河汽车', author: '凯文', type: '发布会主视觉', resolution: '2K',
    ae: '主视觉合成', cg: '三维字', pr: '', blend: '', marks: { ae: 'key', cg: 'main', draft: '' } },
  { id: 'P006', bucket: 'yesterday', hour: 16, minute: 30, when: at(1, 16, 30), client: '华为', name: '企业宣传片', prefix: '华为企业', author: '阿林', type: '企业宣传片', resolution: '4K',
    ae: '企业合成', cg: '产品特写', pr: '企业片', blend: '', marks: { ae: 'main', cg: 'main', pr: 'key', draft: '' } },
  { id: 'P007', bucket: 'today', hour: 10, minute: 20, when: at(0, 10, 20), client: '星河汽车', name: '春季战役片头', prefix: '星河汽车', author: '小周', type: '片头', resolution: '1080p',
    ae: '标题动画', cg: '产品镜头', pr: '春季战役', blend: '粒子镜头', marks: { ae: 'main', cg: 'key', pr: '', draft: 'test' } },
  { id: 'P008', bucket: 'today', hour: 15, minute: 40, when: at(0, 15, 40), client: '云图科技', name: '产品形象片', prefix: '云图科技', author: '小周', type: '产品宣传片', resolution: '1080p',
    ae: '产品合成', cg: '产品渲染', pr: '产品剪辑', blend: '灯光镜头', marks: { ae: 'test', cg: 'test', pr: 'test', draft: 'test' } }
];

const PROJECTS = PROJECT_SEED.map(p => Object.assign({}, p, { date: ymd(p.when) }));

function pad2(n) { return String(n).padStart(2, '0'); }

/* 确定性伪随机文本：让文件大小可控，同时不会全部相同（便于哈希校验/演示）。 */
function makeContent(header, bytes, seed) {
  const lines = [header, '# 项目规范助手示例文件（占位内容，仅用于演示扫描与归类）', ''];
  let state = seed >>> 0;
  const words = ['镜头', '合成', '渲染', '素材', '版本', '客户', '审片', '交付', '时间线', '色彩'];
  let size = Buffer.byteLength(lines.join('\n'), 'utf8');
  let i = 0;
  while (size < bytes) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const w = words[state % words.length];
    const line = `[${pad2(i % 100)}] ${w} ${state.toString(16)} 示例占位数据，不包含真实工程内容。`;
    lines.push(line);
    size += Buffer.byteLength(line, 'utf8') + 1;
    i++;
  }
  let text = lines.join('\n');
  while (Buffer.byteLength(text, 'utf8') < bytes) text += ' ';
  return text;
}

function writeFile(filePath, header, bytes, seed) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, makeContent(header, bytes, seed), 'utf8');
}

function rel(p) {
  return p.split(path.sep).join('\\');
}

function setTimes(root, when) {
  const base = when.getTime();
  let i = 0;
  (function walk(dir) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(full); continue; }
      const t = new Date(base + (i++ % 40) * 60 * 1000);
      try { fs.utimesSync(full, t, t); } catch (e) {}
    }
  })(root);
  try { fs.utimesSync(root, when, when); } catch (e) {}
}

function buildProject(p, index) {
  const fullName = `${p.id}_${p.date}_${p.client}_${p.name}`;
  const root = path.join(OUT_ROOT, fullName);
  fs.mkdirSync(root, { recursive: true });

  // 1) 完整标准目录树 + 占位文件（git 与 electron-builder 都会忽略 .gitkeep，改用普通文件名）
  for (const folder of STANDARD_FOLDERS) {
    const dir = path.join(root, folder);
    fs.mkdirSync(dir, { recursive: true });
    const keep = path.join(dir, 'KEEP_空目录占位.txt');
    if (!fs.existsSync(keep)) fs.writeFileSync(keep, '占位文件：保留标准目录结构，可删除。\n', 'utf8');
  }

  const files = []; // { relPath, kind, star, note }
  const add = (folder, name, kind, star, note, bytes, header) => {
    const filePath = path.join(root, folder, name);
    writeFile(filePath, header || name, bytes, index * 131 + files.length * 17 + 7);
    files.push({ relPath: rel(path.join(folder, name)), kind, star, note });
  };

  const size = 24 * 1024 + index * 3 * 1024; // 24KB ~ 45KB

  // PR
  if (p.pr) {
    add(path.join('02_PRO剪辑工程', '01_主工程文件'),
      `${p.prefix}_${p.pr}_V03_${p.date}_${p.author}.prproj`,
      'PR', p.marks.pr, p.marks.pr === 'main' ? '主剪辑时间线，客户已确认结构' : '剪辑工程，注意代理文件路径',
      size, 'PST DEMO PREMIERE PROJECT');
  }
  // AE 主工程
  add(path.join('03_AE合成工程', '01_主工程文件'),
    `${p.prefix}_AE_${p.ae}_V04_${p.author}.aep`,
    'AE', p.marks.ae, p.marks.ae === 'main' ? '主合成，渲染前核对输出用途' : '合成工程，含客户修改意见',
    size, 'PST DEMO AFTER EFFECTS PROJECT');
  // AE 草稿
  add(path.join('03_AE合成工程', '01_主工程文件', DRAFT_DIR),
    `${p.ae}_${p.date}_01.aep`,
    'AE', p.marks.draft, p.marks.draft === 'test' ? '早期版本，可随时删除' : '',
    Math.max(20 * 1024, size - 4096), 'PST DEMO AE DRAFT');
  // AE 小样
  add(path.join('03_AE合成工程', '06_AE渲染输出', '01_测试小样'),
    `${p.prefix}_${p.ae}_S01_1080p.mp4`,
    '', '', '过程小样，供客户快速预览',
    size, 'PST DEMO AE PREVIEW');
  // C4D
  if (p.cg) {
    add(path.join('04_CG三维工程', '01_三维源工程'),
      `${p.prefix}_CG_${p.cg}_V02_${p.author}.c4d`,
      'C4D', p.marks.cg, p.marks.cg === 'main' ? '主场景，灯光与材质已定稿' : '三维工程，注意贴图相对路径',
      size, 'PST DEMO CINEMA 4D PROJECT');
  }
  // Blender
  if (p.blend) {
    add(path.join('04_CG三维工程', '01_三维源工程'),
      `${p.prefix}_CG_${p.blend}_V01_${p.author}.blend`,
      'BL', p.marks.cg || 'key', 'Blender 补充镜头',
      size, 'PST DEMO BLENDER PROJECT');
  }
  // 成片：DRAFT / REVIEW / FINAL，每个 20~200KB
  add(path.join('06_EXPORT输出成片', '01_DRAFT草稿版'),
    `${p.prefix}_草稿_${p.date}_01_${p.resolution}.mp4`,
    '', '', '草稿版，仅内部沟通',
    28 * 1024 + index * 1024, 'PST DEMO DRAFT VIDEO');
  add(path.join('06_EXPORT输出成片', '02_REVIEW审片版'),
    `${p.prefix}_V02_${p.resolution}.mp4`,
    '', '', '审片版，等待客户反馈',
    32 * 1024 + index * 1024, 'PST DEMO REVIEW VIDEO');
  add(path.join('06_EXPORT输出成片', '03_FINAL最终交付版'),
    `${p.prefix}_VF_${p.resolution}.mov`,
    '', '', '最终交付版，已归档',
    36 * 1024 + index * 1024, 'PST DEMO FINAL VIDEO');
  // POSTER 封面截图（RC4 产出分类新增）
  add(path.join('06_EXPORT输出成片', '04_POSTER封面截图'),
    `${p.prefix}_封面_${p.resolution}.jpg`,
    '', '', '封面截图，用于发布与归档',
    22 * 1024 + index * 512, 'PST DEMO POSTER IMAGE');

  // 目录里已经有真实文件时，不需要保留占位文件
  for (const folder of STANDARD_FOLDERS) {
    const dir = path.join(root, folder);
    const keep = path.join(dir, 'KEEP_空目录占位.txt');
    let entries = [];
    try { entries = fs.readdirSync(dir); } catch (e) {}
    if (entries.some(n => n !== 'KEEP_空目录占位.txt')) {
      try { fs.unlinkSync(keep); } catch (e) {}
    }
  }

  // 2) .project_spec.json
  const spec = {
    projectId: p.id,
    startDate: p.date,
    clientName: p.client,
    projectName: p.name,
    projectType: p.type,
    resolution: p.resolution,
    filePrefix: p.prefix,
    defaultAuthor: p.author
  };
  fs.writeFileSync(path.join(root, '.project_spec.json'), JSON.stringify(spec, null, 2) + '\n', 'utf8');

  // 3) .project_notes.json（只使用 main / key / test；updatedAt 与文件时间一致）
  const notes = {
    version: 1,
    items: files.filter(f => f.star).map(f => ({
      relPath: f.relPath,
      kind: f.kind,
      star: f.star,
      note: f.note || '',
      updatedAt: ymdhm(p.when)
    }))
  };
  fs.writeFileSync(path.join(root, '.project_notes.json'), JSON.stringify(notes, null, 2) + '\n', 'utf8');

  // 4) 统一 mtime：工程、产出、备注、占位文件全部落在该项目所属时间段
  setTimes(root, p.when);

  return { fullName, root, files: files.length, when: p.when };
}

function dirSize(dir) {
  let total = 0;
  (function walk(d) {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else { try { total += fs.statSync(full).size; } catch (e) {} }
    }
  })(dir);
  return total;
}

function main() {
  if (fs.existsSync(OUT_ROOT)) fs.rmSync(OUT_ROOT, { recursive: true, force: true });
  fs.mkdirSync(OUT_ROOT, { recursive: true });

  fs.writeFileSync(path.join(OUT_ROOT, '.demo_times.json'), JSON.stringify({
    version: 1,
    olderDays: 30,
    projects: PROJECTS.map(p => ({ name: p.id + '_' + p.date + '_' + p.client + '_' + p.name, bucket: p.bucket, hour: p.hour, minute: p.minute, offsetDays: p.offsetDays }))
  }, null, 2) + '\n', 'utf8');

  const out = PROJECTS.map(buildProject);
  let total = 0;
  let min = Infinity;
  let max = 0;
  for (const p of out) {
    const projectSize = dirSize(p.root);
    total += projectSize;
    (function walk(d) {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (!ent.name.startsWith('.') && ent.name !== 'KEEP_空目录占位.txt') {
          const s = fs.statSync(full).size;
          min = Math.min(min, s);
          max = Math.max(max, s);
        }
      }
    })(p.root);
    console.log('[demo]', p.fullName, 'at=' + ymdhm(p.when), 'files=' + p.files, 'size=' + (projectSize / 1024).toFixed(1) + 'KB');
  }
  console.log('[demo] total=' + (total / 1024 / 1024).toFixed(2) + 'MB', 'file-range=' + (min / 1024).toFixed(1) + '~' + (max / 1024).toFixed(1) + 'KB');

  if (total > 20 * 1024 * 1024) {
    console.error('[demo] 示例总大小超过 20MB 上限');
    process.exit(1);
  }
}

main();
