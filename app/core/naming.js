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

  return {
    ILLEGAL_NAME_RE, RESERVED_NAME_RE, expandTemplate, defaultFilePrefix, namingRuleFor,
    renameRuleForFile, parseEngineeringName, quicknoteKindForFileName, prefixForProject,
    projectPrefixCandidates, todayStr, computeRenamePlan, probeWriteLock, kindForRelPath,
  };
}

module.exports = { createNaming };
