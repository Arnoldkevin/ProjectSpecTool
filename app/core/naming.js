'use strict';
/* 命名与改名计划（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const quicknoteCore = require('../quicknote-core');
const namingCore = require('../naming-core');
const { readJsonSafe, pad2 } = require('./util');

function createNaming(ctx) {
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    loadConfig, loadRules, parseProjectFolder, isInsideOrEqual, assertProjectPath, resolveFileInProject,
  } = ctx.lazy;

  const ILLEGAL_NAME_RE = /[\\/:*?"<>|\u0000-\u001f]/;
  const RESERVED_NAME_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

  function expandTemplate(template, vars) {
    let out = String(template || '');
    if (!out) return '';
    const oVal = vars && vars.O ? String(vars.O) : '';
    out = out.split('{_O}').join(oVal ? '_' + oVal : '');
    Object.keys(vars || {}).forEach(k => {
      out = out.split('{' + k + '}').join(vars[k] == null ? '' : String(vars[k]));
    });
    return out;
  }

  // 与 v2.2 core/ProjectSpecCore.ps1 Get-DefaultFilePrefix 一致
  function defaultFilePrefix(clientName, projectName) {
    const c = String(clientName || '').replace(/\s+/g, '').trim();
    let p = String(projectName || '').replace(/\s+/g, '').trim();
    if (!c && !p) return '';
    const cShort = c.length >= 4 ? c.slice(0, 2) : c;
    if (p.startsWith('企业') && p.length > 2) p = p.slice(2);
    return cShort + p;
  }

  function namingRuleFor(rules, key) {
    return (rules.namingRules || []).find(r => r && r.key === key) || null;
  }

  function renameRuleForFile(projectPath, relPath, kind) {
    const rules = loadRules();
    const inDraft = /(^|[\\/])00_测试草稿([\\/]|$)/.test(relPath);
    let key = 'CG_PROJ';
    if (kind === 'AE') key = 'AE_PROJ';
    else if (kind === 'PR') key = 'PR_PROJ';
    else if (kind === 'C4D' || kind === 'BL') key = 'CG_PROJ';
    const rule = namingRuleFor(rules, key);
    if (!rule) return { rule: null, template: '', ext: path.extname(relPath) };
    if (inDraft && rule.draftTemplate) {
      return { rule, template: rule.draftTemplate, ext: path.extname(relPath), draft: true };
    }
    return { rule, template: rule.template || '', ext: path.extname(relPath) };
  }

  /* 文件名解析统一由 quicknote-core 提供，主窗口改名与悬浮球显示共用同一口径。 */
  function parseEngineeringName(stem, kind, opts) {
    return quicknoteCore.parseEngineeringName(stem, kind, opts);
  }

  function quicknoteKindForFileName(fileName) {
    const ext = path.extname(String(fileName || '')).toLowerCase();
    if (ext === '.aep') return 'AE';
    if (ext === '.c4d') return 'C4D';
    if (ext === '.blend') return 'BL';
    if (ext === '.prproj') return 'PR';
    return '';
  }

  function prefixForProject(projectPath) {
    const meta = readJsonSafe(path.join(projectPath, '.project_spec.json'));
    if (meta && meta.filePrefix) return String(meta.filePrefix).trim();
    const parsed = parseProjectFolder(path.basename(projectPath));
    if (parsed) {
      const p = defaultFilePrefix(parsed.client, parsed.name);
      if (p) return p;
    }
    return path.basename(projectPath);
  }

  function projectPrefixCandidates(projectPath) {
    const meta = readJsonSafe(path.join(projectPath, '.project_spec.json')) || {};
    const out = [];
    const push = (v) => {
      const s = String(v == null ? '' : v).trim();
      if (s && out.indexOf(s) < 0) out.push(s);
    };
    push(meta.filePrefix);
    push(prefixForProject(projectPath));
    push(meta.clientName);
    push(meta.projectName);
    return out;
  }

  function todayStr() {
    const d = new Date();
    return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }

  /* 计算改名方案；newContent 为 null 时返回解析出的当前名称，供界面初始化。 */
  function computeRenamePlan(projectPath, relPath, newContent) {
    const chk = assertProjectPath(projectPath);
    if (!chk.ok) return chk;
    const project = chk.project;
    const oldPath = resolveFileInProject(project, relPath);
    if (!oldPath) return { ok: false, error: '拒绝越界操作：文件不在项目目录内' };
    let st = null;
    try { st = fs.statSync(oldPath); } catch (e) { return { ok: false, error: '工程文件不存在，可能已被移动或删除' }; }
    if (!st.isFile()) return { ok: false, error: '目标不是工程文件' };

    const fileName = path.basename(oldPath);
    const stem = fileName.slice(0, fileName.length - path.extname(fileName).length);
    const kind = kindForRelPath(relPath);
    const pick = renameRuleForFile(project, relPath, kind);
    const parsed = parseEngineeringName(stem, kind, { draft: pick.draft });
    const initContent = parsed.matched ? parsed.content : parsed.content;

    if (newContent == null) {
      return {
        ok: true,
        init: true,
        content: initContent,
        fileName: fileName,
        previewName: fileName,
        previewPath: oldPath,
        ruleKey: pick.rule ? pick.rule.key : '',
        ruleLabel: pick.rule ? pick.rule.label : '',
        draft: !!pick.draft,
        warnings: parsed.matched ? [] : ['当前文件名不符合 v2.2 命名模板，保存时将按规则重建文件名']
      };
    }

    const content = String(newContent).trim();
    if (!content) return { ok: false, error: '工程名不能为空' };
    if (ILLEGAL_NAME_RE.test(content)) {
      const bad = Array.from(new Set(content.match(new RegExp(ILLEGAL_NAME_RE.source, 'g')) || []));
      return { ok: false, error: '工程名包含非法字符：' + bad.join(' ') };
    }
    if (content.length > 120) return { ok: false, error: '工程名过长（最多 120 个字符）' };

    // 工程命名模式：简洁（默认）生成 内容名_MMDD[_序号]，绝不覆盖已有文件；标准模式完全沿用下方模板逻辑。
    const namingMode = namingCore.normalizeNamingMode(loadConfig().namingModeEngineering);
    if (namingMode === 'simple') {
      const simpleParsed = namingCore.parseSimpleName(stem);
      const targetContent = namingCore.simpleContentName(content, projectPrefixCandidates(project), content);
      if (!targetContent) return { ok: false, error: '工程名不能为空' };
      if (simpleParsed && targetContent === simpleParsed.content) {
        return { ok: false, error: '新文件名与当前文件名一致', unchanged: true, previewName: fileName, content: targetContent };
      }
      const mmdd = simpleParsed ? simpleParsed.mmdd : namingCore.getTodayMmdd();
      const dir = path.dirname(oldPath);
      const target = namingCore.resolveSimpleTargetInDir(dir, targetContent, mmdd, pick.ext, oldPath);
      const newName = target.fileName;
      const newPath = target.fullPath;
      if (!isInsideOrEqual(project, newPath)) return { ok: false, error: '拒绝越界操作：目标路径不在项目目录内' };
      if (newPath.toLowerCase() === oldPath.toLowerCase()) {
        return { ok: false, error: '新文件名与当前文件名一致', unchanged: true, previewName: newName, content: targetContent };
      }
      if (fs.existsSync(newPath)) {
        return { ok: false, error: '同名文件已存在：' + newName, conflict: true, previewName: newName, content: targetContent };
      }
      const lockedSimple = probeWriteLock(oldPath);
      if (lockedSimple) return { ok: false, error: lockedSimple, previewName: newName, content: targetContent };
      return {
        ok: true,
        content: targetContent,
        fileName: fileName,
        previewName: newName,
        previewPath: newPath,
        ruleKey: pick.rule ? pick.rule.key : '',
        ruleLabel: pick.rule ? pick.rule.label : '',
        draft: !!pick.draft,
        namingMode: 'simple',
        warnings: []
      };
    }

    let newStem;
    const templateMatched = parsed.matched && !parsed.simple;
    if (templateMatched && pick.template) {
      // 只替换 O 段，避免改动版本 / 日期 / 署名等其它字段；
      // 原文件名没有 O 段时，补上下划线再接新工程名。
      const anchor = parsed.content ? content : '_' + content;
      newStem = stem.slice(0, parsed.contentStart) + anchor + stem.slice(parsed.contentEnd);
    } else {
      const meta = readJsonSafe(path.join(project, '.project_spec.json')) || {};
      const cfg = loadConfig();
      const prefix = parsed.prefix || prefixForProject(project);
      const version = parsed.version || 'V01';
      const author = parsed.author || meta.defaultAuthor || cfg.defaultAuthor || '未署名';
      const date = parsed.date || todayStr();
      const vars = {
        P: prefix,
        O: content,
        V: version,
        D: date,
        A: author,
        R: cfg.defaultResolution || '1080p',
        SEQ: parsed.seq || '01'
      };
      newStem = expandTemplate(pick.template || '{P}_AE_{O}_{V}_{A}', vars);
    }

    if (!newStem) return { ok: false, error: '无法按命名规则生成文件名' };
    if (/[. ]$/.test(newStem)) return { ok: false, error: '文件名不能以空格或句点结尾' };
    if (RESERVED_NAME_RE.test(newStem)) return { ok: false, error: '文件名是 Windows 保留名，请换一个工程名' };
    const newName = newStem + pick.ext;
    const newPath = path.join(path.dirname(oldPath), newName);

    if (!isInsideOrEqual(project, newPath)) return { ok: false, error: '拒绝越界操作：目标路径不在项目目录内' };
    if (newPath.toLowerCase() === oldPath.toLowerCase()) {
      return { ok: false, error: '新文件名与当前文件名一致', unchanged: true, previewName: newName, content };
    }
    if (fs.existsSync(newPath)) {
      return { ok: false, error: '同名文件已存在：' + newName, conflict: true, previewName: newName, content };
    }
    const locked = probeWriteLock(oldPath);
    if (locked) return { ok: false, error: locked, previewName: newName, content };

    return {
      ok: true,
      content,
      fileName: fileName,
      previewName: newName,
      previewPath: newPath,
      ruleKey: pick.rule ? pick.rule.key : '',
      ruleLabel: pick.rule ? pick.rule.label : '',
      draft: !!pick.draft,
      namingMode: 'standard',
      warnings: templateMatched ? [] : ['当前文件名不符合 v2.2 命名模板，将按规则重建']
    };
  }

  function probeWriteLock(filePath) {
    try {
      const fd = fs.openSync(filePath, 'r+');
      fs.closeSync(fd);
      return '';
    } catch (e) {
      const code = e && e.code;
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
        return '工程文件可能正被其他程序占用或没有写入权限（' + code + '），请关闭后重试';
      }
      return '无法检查文件写入权限：' + (e && e.message || e);
    }
  }

  function kindForRelPath(relPath) {
    const ext = path.extname(String(relPath || '')).toLowerCase();
    if (ext === '.aep' || ext === '.aepx') return 'AE';
    if (ext === '.prproj') return 'PR';
    if (ext === '.blend') return 'BL';
    return 'C4D';
  }


  /* ------------------------------------------------------------------ */
  /* 命名服务：与 AE 插件的命名逻辑逐条对齐（只计算，不创建目录）            */
  /* ------------------------------------------------------------------ */

  const slash = (p) => String(p || '').replace(/\\/g, '/');
  const trimStr = (s) => String(s || '').replace(/^\s+|\s+$/g, '');
  const sanitizeName = (s) => trimStr(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
  const nowDate = () => (ctx.namingNow ? new Date(ctx.namingNow) : new Date());
  const todayOf = (d) => '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  const SPEC_KEYS = ['P', 'O', 'V', 'D', 'A', 'R', 'SEQ'];
  const OUTPUT_RULE_KEYS = { ae_draft: 'AE_DRAFT', ae_handoff: 'AE_HANDOFF', film_draft: 'EXPORT_DRAFT', film_review: 'EXPORT_REVIEW', film_final: 'EXPORT_FINAL' };
  const DEFAULT_SPEC_RULES = [
    { key: 'AE_PROJ', dir: '03_AE合成工程\\01_主工程文件', template: '{P}_AE_{O}_{V}_{A}', draftDir: '03_AE合成工程\\01_主工程文件\\00_测试草稿', draftTemplate: '{O}_{D}_{SEQ}', defaultContent: '主合成', defaultExt: '.aep' },
    { key: 'AE_DRAFT', dir: '03_AE合成工程\\06_AE渲染输出\\01_测试小样', template: '{P}_{O}_{D}_{SEQ}_{R}', defaultContent: '小样', defaultExt: '.mp4' },
    { key: 'AE_HANDOFF', dir: '03_AE合成工程\\06_AE渲染输出\\02_交付合成与剪辑', template: '{P}_{O}_{D}_{SEQ}_{A}', defaultContent: '合成片段', defaultExt: '.mov' },
    { key: 'EXPORT_DRAFT', dir: '06_EXPORT输出成片\\01_DRAFT草稿版', template: '{P}{_O}_{D}_{SEQ}_{R}', defaultContent: '', defaultExt: '.mp4' },
    { key: 'EXPORT_REVIEW', dir: '06_EXPORT输出成片\\02_REVIEW审片版', template: '{P}_{V}_{R}', conflictTemplate: '{P}_{V}_{D}_{SEQ}_{R}', defaultContent: '', defaultExt: '.mp4' },
    { key: 'EXPORT_FINAL', dir: '06_EXPORT输出成片\\03_FINAL最终交付版', template: '{P}_VF_{R}', defaultContent: '', defaultExt: '.mp4' }
  ];
  const specRule = (rules, key) => namingRuleFor(rules, key) || DEFAULT_SPEC_RULES.find((r) => r.key === key) || null;

  function expandSpecTemplate(tpl, vars) {
    const v = vars || {};
    let out = String(tpl || '').split('{_O}').join(v.O ? '_' + v.O : '');
    for (const k of SPEC_KEYS) out = out.split('{' + k + '}').join(v[k] == null ? '' : String(v[k]));
    return out;
  }
  function getVersionPrefixFromTemplate(tpl, vars) {
    const s = String(tpl || '');
    const i = s.indexOf('{V}');
    return i <= 0 ? '' : expandSpecTemplate(s.slice(0, i), vars);
  }
  function specMeta(projPath) {
    const meta = readJsonSafe(path.join(projPath, '.project_spec.json'));
    if (meta) return meta;
    const name = path.basename(projPath);
    let prefix = name;
    const m = name.match(/^P\d+_\d+_([^_]+)_(.+)$/);
    if (m) prefix = (m[1].length >= 4 ? m[1].slice(0, 2) : m[1]) + (m[2].startsWith('企业') && m[2].length > 2 ? m[2].slice(2) : m[2]);
    return { projectId: '', clientName: '', projectName: name, filePrefix: prefix, defaultAuthor: '' };
  }
  function simplePrefixesForProject(projPath, prefix) {
    const meta = specMeta(projPath);
    return [prefix, meta.filePrefix, meta.clientName, meta.projectName].filter(Boolean);
  }

  const listDir = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; } };
  const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } };
  const stemOf = (nm) => { const i = nm.lastIndexOf('.'); return i > 0 ? nm.slice(0, i) : nm; };
  const outKey = (p) => slash(p).replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase();
  const stripFrames = (stem) => { const s = String(stem || ''); const i = s.search(/\[#+\]/); return i > 0 ? s.slice(0, i).replace(/[_.\- ]+$/, '') : s; };
  const outStemKey = (p) => { const k = outKey(p); const i = k.lastIndexOf('.'); return stripFrames(i > k.lastIndexOf('/') + 1 ? k.slice(0, i) : k); };
  function reservedIn(dir, reserved) {
    const dk = outKey(dir), out = [];
    for (const r of reserved || []) {
      const f = slash(r), i = f.lastIndexOf('/');
      if (i > 0 && outKey(f.slice(0, i)) === dk) out.push(f.slice(i + 1));
    }
    return out;
  }
  function isReserved(full, reserved) {
    const k = outKey(full);
    return (reserved || []).some((r) => { const x = outKey(r); return x === k || (/\[#+\]/.test(x) && outStemKey(x) === outStemKey(k)); });
  }

  function getNextVersionInDir(dir, prefixFilter, mode, reserved) {
    let maj = 0, min = 0;
    const names = listDir(dir).filter((e) => !e.isDirectory()).map((e) => e.name).concat(reservedIn(dir, reserved));
    for (const nm of names) {
      if (!/\.aep$/i.test(nm) || (prefixFilter && !nm.startsWith(prefixFilter))) continue;
      const m = nm.match(/_V(\d{2})(?:_(\d{2}))?(?:_|\.)/i);
      if (!m) continue;
      const a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : 0;
      if (a > maj) { maj = a; min = b; } else if (a === maj && b > min) min = b;
    }
    if (maj === 0) return mode === 'minor' ? 'V01_01' : 'V01';
    return mode === 'minor' ? 'V' + pad2(maj) + '_' + pad2(min + 1) : 'V' + pad2(maj + 1);
  }
  function getNextDateSeqInDir(dir, dateStr, reserved) {
    const re = new RegExp(dateStr + '_(\\d{2,3})(?:_|$|\\.)');
    let max = 0;
    for (const nm of listDir(dir).map((e) => e.name).concat(reservedIn(dir, reserved).map(stripFrames))) {
      const m = nm.match(re);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return pad2(max + 1);
  }
  function simpleTarget(dir, content, mmdd, ext, reserved) {
    const want = String(content || '').toLowerCase();
    let seq = 0;
    const stems = listDir(dir).map((e) => (e.isDirectory() ? e.name : stemOf(e.name))).concat(reservedIn(dir, reserved).map((n) => stripFrames(stemOf(n))));
    for (const s of stems) {
      const sp = namingCore.parseSimpleName(s);
      if (sp && sp.content.toLowerCase() === want && sp.mmdd === mmdd && sp.seq > seq) seq = sp.seq;
    }
    const base = slash(dir).replace(/\/+$/, '');
    for (let g = 0, n = seq + 1; g < 10000; g++, n++) {
      const fileName = namingCore.formatSimpleStem(content, mmdd, n) + (ext || '');
      const full = base + '/' + fileName;
      if (!fs.existsSync(full) && !isReserved(full, reserved)) return { fileName, full };
    }
    throw new Error('无法生成不重复的文件名');
  }

  function buildAepTarget(projPath, mode, prefix, mod, author, env) {
    const rule = specRule(env.rules, 'AE_PROJ');
    const ext = rule.defaultExt || '.aep';
    if (!trimStr(mod) && rule.defaultContent) mod = sanitizeName(rule.defaultContent);
    const today = todayOf(env.now);
    const baseRel = rule.dir ? slash(rule.dir).replace(/^\/+/, '') : '03_AE合成工程/01_主工程文件';
    const draftRel = rule.draftDir ? slash(rule.draftDir).replace(/^\/+/, '') : baseRel + '/00_测试草稿';
    const rel = mode === 'draft' ? draftRel : baseRel;
    const vars = { P: prefix, O: mod, V: 'V01', D: today, A: author, R: '1080p', SEQ: '01' };
    if (env.namingMode === 'simple') {
      vars.O = namingCore.simpleContentName(mod, simplePrefixesForProject(projPath, prefix), rule.defaultContent || '主合成');
      const dir = slash(projPath) + '/' + expandSpecTemplate(rel, vars);
      return Object.assign({ dir, content: vars.O }, simpleTarget(dir, vars.O, today.slice(4), ext, env.reserved));
    }
    const dir = slash(projPath) + '/' + expandSpecTemplate(rel, vars);
    let tpl;
    if (mode === 'draft') {
      tpl = rule.draftTemplate || '{O}_{D}_{SEQ}';
      vars.SEQ = getNextDateSeqInDir(dir, today, env.reserved);
    } else {
      tpl = rule.template || '{P}_AE_{O}_{V}_{A}';
      vars.V = 'VF';
      if (mode === 'minor' || mode === 'major') {
        vars.V = getNextVersionInDir(dir, getVersionPrefixFromTemplate(tpl, vars) || (prefix + '_AE_' + mod + '_'), mode, env.reserved);
      }
    }
    const fileName = expandSpecTemplate(tpl, vars) + ext;
    return { dir, fileName, full: dir + '/' + fileName, content: mod };
  }

  function computeRenderInfo(projPath, nm, o, env) {
    const rule = specRule(env.rules, OUTPUT_RULE_KEYS[o.action]);
    const today = todayOf(env.now);
    const ext = o.ext || rule.defaultExt || '.mp4';
    const rel = rule.dir ? slash(rule.dir).replace(/^\/+/, '') : '';
    const vars = { P: o.prefix, O: nm, V: o.action === 'film_final' ? 'VF' : o.reviewVersion, D: today, A: o.author, R: o.resTag, SEQ: '01' };
    if (env.namingMode === 'simple') {
      vars.O = namingCore.simpleContentName(nm, simplePrefixesForProject(projPath, o.prefix), o.fallback || '合成');
      const dir = slash(projPath) + '/' + expandSpecTemplate(rel, vars);
      return Object.assign({ dir, content: vars.O, exists: false }, simpleTarget(dir, vars.O, today.slice(4), ext, env.reserved));
    }
    if (!rule.template) throw new Error('命名规则缺少模板：' + OUTPUT_RULE_KEYS[o.action]);
    const dir = slash(projPath) + '/' + expandSpecTemplate(rel, vars);
    const taken = (f) => isFile(f) || isReserved(f, env.reserved);
    if (rule.template.indexOf('{SEQ}') !== -1) vars.SEQ = getNextDateSeqInDir(dir, today, env.reserved);
    let fileName = expandSpecTemplate(rule.template, vars) + ext;
    if (o.action === 'film_review' && rule.conflictTemplate && taken(dir + '/' + fileName)) {
      vars.SEQ = getNextDateSeqInDir(dir, today, env.reserved);
      fileName = expandSpecTemplate(rule.conflictTemplate, vars) + ext;
    }
    const full = dir + '/' + fileName;
    return { dir, fileName, full, content: nm, exists: taken(full) };
  }

  /* 目标必须在项目内；已存在的上级目录也不能经链接逃出项目。 */
  function safeInside(project, full) {
    const root = path.resolve(project);
    if (!isInsideOrEqual(root, full) || full.toLowerCase() === root.toLowerCase()) return false;
    let cur = full;
    while (!fs.existsSync(cur)) { const up = path.dirname(cur); if (up === cur) return false; cur = up; }
    try { return isInsideOrEqual(fs.realpathSync(root), fs.realpathSync(cur)); } catch (e) { return false; }
  }
  function planWith(input, modeKey, fn) {
    const a = input || {};
    try {
      if (String(a.host || 'ae').toLowerCase() !== 'ae') return { ok: false, error: '暂不支持该宿主的命名：' + a.host };
      const chk = assertProjectPath(a.projectPath);
      if (!chk.ok) return chk;
      const project = chk.project;
      const cfg = loadConfig();
      const meta = specMeta(project);
      const prefix = sanitizeName(a.prefix != null ? a.prefix : meta.filePrefix) || '项目';
      const author = sanitizeName(a.author != null ? a.author : cfg.defaultAuthor) || '未署名';
      const reserved = (Array.isArray(a.reserved) ? a.reserved : []).filter((r) => typeof r === 'string' && r)
        .map((r) => slash(path.isAbsolute(r) ? r : path.join(project, r)));
      const env = { rules: loadRules(), now: nowDate(), namingMode: namingCore.normalizeNamingMode(cfg[modeKey]), reserved };
      const t = fn(project, prefix, author, env);
      if (t.error) return { ok: false, error: t.error };
      if (ILLEGAL_NAME_RE.test(t.fileName) || stemOf(t.fileName) === '' || RESERVED_NAME_RE.test(t.fileName)) return { ok: false, error: '生成的文件名无效：' + t.fileName };
      const fullPath = path.resolve(t.full);
      if (!safeInside(project, fullPath)) return { ok: false, error: '拒绝越界操作：目标路径不在项目目录内' };
      const exists = t.exists != null ? t.exists : (isFile(fullPath) || isReserved(fullPath, reserved));
      return {
        ok: true, fileName: t.fileName, dir: path.dirname(fullPath), fullPath, relPath: path.relative(project, fullPath),
        exists, content: t.content, warnings: exists ? ['目标文件已存在，继续会覆盖原文件'] : []
      };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function planSave(input) {
    const a = input || {};
    return planWith(a, 'namingModeEngineering', (project, prefix, author, env) => {
      if (['minor', 'major', 'vf', 'draft'].indexOf(a.mode) < 0) return { error: '未知的保存方式：' + a.mode };
      let stored = sanitizeName(a.content) || '主合成';
      if (env.namingMode === 'simple') stored = namingCore.simpleContentName(stored, simplePrefixesForProject(project, prefix), '主合成');
      return Object.assign(buildAepTarget(project, a.mode, prefix, stored, author, env), { content: stored });
    });
  }
  function planOutput(input) {
    const a = input || {};
    return planWith(a, 'namingModeOutput', (project, prefix, author, env) => {
      if (!Object.prototype.hasOwnProperty.call(OUTPUT_RULE_KEYS, a.action)) return { error: '未知的输出类型：' + a.action };
      let ext = '';
      if (a.ext) {
        ext = '.' + String(a.ext).replace(/^\./, '');
        if (!/^\.[A-Za-z0-9]{1,10}$/.test(ext)) return { error: '扩展名无效：' + a.ext };
      }
      const fallback = sanitizeName(a.fallback);
      return computeRenderInfo(project, sanitizeName(a.content) || fallback, {
        action: a.action, prefix, author, ext, fallback,
        reviewVersion: sanitizeName(a.reviewVersion) || 'V02', resTag: sanitizeName(a.resTag) || '1080p'
      }, env);
    });
  }

  return {
    planSave, planOutput, buildAepTarget, computeRenderInfo, getNextVersionInDir, getNextDateSeqInDir,
    expandSpecTemplate, getVersionPrefixFromTemplate, simplePrefixesForProject,
    ILLEGAL_NAME_RE, RESERVED_NAME_RE, expandTemplate, defaultFilePrefix, namingRuleFor,
    renameRuleForFile, parseEngineeringName, quicknoteKindForFileName, prefixForProject,
    projectPrefixCandidates, todayStr, computeRenamePlan, probeWriteLock, kindForRelPath,
  };
}

module.exports = { createNaming };
