'use strict';
/* 项目发现与新建（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const { readJsonSafe, escapeRegExp, todayStamp } = require('./util');

function createProjects(ctx) {
  const { writeJsonAtomic } = ctx;
  // 其他模块提供的函数，调用时再解析，允许模块间互相依赖
  const {
    isTestMode, testWriteRoot, readConfigObject, loadConfig, loadRules, readNotes, isInsideOrEqual,
    expandTemplate, defaultFilePrefix, topLevelDirs,
  } = ctx.lazy;

  // 项目文件夹：Pxxx_YYYYMMDD_客户_项目名
  const PROJ_RE = /^P(\d+)_(\d{8})_(.+)$/;

  function parseProjectFolder(name) {
    const m = name.match(PROJ_RE);
    if (!m) return null;
    const id = 'P' + m[1];
    const date = m[2];
    const rest = m[3];
    const idx = rest.indexOf('_');
    const client = idx >= 0 ? rest.slice(0, idx) : rest;
    const pname = idx >= 0 ? rest.slice(idx + 1) : '';
    return { id, date, client, name: pname, fullName: name };
  }

  /* 分类文件夹穿透（RC24）：项目文件夹允许放在根目录下的分类子文件夹里，
     如 玄策电力/P043_20261105_玄策电力_企业宣传片。最多向下 2 层；
     一旦命中项目文件夹就不再深入，避免把项目内的备份 / 拷贝目录当成新项目。 */
  const PROJECT_SCAN_MAX_DEPTH = 2;
  const PROJECT_SCAN_SKIP_RE = /^(\.|~|__)|^(node_modules|\$RECYCLE\.BIN|System Volume Information)$|(备份|缓存|Backup|Cache)$/i;

  function scanProjects(root) {
    const out = [];
    if (!root || !fs.existsSync(root)) return out;
    /* 同编号只保留一个（RC24）：分类穿透后根目录 / 分类目录 / 副本目录
       可能出现重复编号，而界面与“当前激活”都按编号索引；浅层优先，
       即根目录的项目胜过分类目录里的同名编号。 */
    const seenIds = new Set();
    const walk = (dir, depth) => {
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      const subDirs = [];
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const full = path.join(dir, ent.name);
        const parsed = parseProjectFolder(ent.name);
        if (!parsed) {
          if (depth < PROJECT_SCAN_MAX_DEPTH && !PROJECT_SCAN_SKIP_RE.test(ent.name)) subDirs.push(full);
          continue;
        }
        if (seenIds.has(parsed.id)) continue;
        seenIds.add(parsed.id);
        let meta = readJsonSafe(path.join(full, '.project_spec.json'));
        const notes = readNotes(full);
        // 空项目没有工程文件，列表时间回退到项目文件夹自身的修改时间（而不是 0）。
        let dirMtimeMs = 0;
        try { dirMtimeMs = fs.statSync(full).mtimeMs; } catch (e) {}
        out.push({
          id: parsed.id,
          date: parsed.date,
          client: parsed.client,
          name: parsed.name,
          fullName: parsed.fullName,
          path: full,
          meta,
          dirMtimeMs,
          notesCount: notes.items.length,
          hasNotes: fs.existsSync(path.join(full, '.project_notes.json'))
        });
      }
      // 先收当前层的项目，再进入分类子目录，保证浅层编号优先。
      for (const sub of subDirs) walk(sub, depth + 1);
    };
    walk(root, 0);
    // 按编号倒序
    out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* 按模板新建项目（RC23）                                              */
  /* 模板与目录清单全部来自 rules.json，与扫描 / 结构检查共用一份定义；   */
  /* 只写入当前项目根目录内，创建前做完整校验，失败回滚已建目录。          */
  /* ------------------------------------------------------------------ */

  /* Windows 不允许出现在名称里的字符（含控制字符）。命中时直接拒绝创建，绝不静默替换。 */
  const PROJECT_PART_ILLEGAL_RE = /[\u0000-\u001f\\/:*?"<>|]/;

  /* 只做允许的清洗：首尾空格、连续空格、结尾的句点与空格。
   * 非法字符必须先由调用方拒绝，这里不再替换成 '-'，避免悄悄改名。 */
  function sanitizeProjectPart(v) {
    let s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    s = s.replace(/[. ]+$/g, '');
    return s;
  }

  function projectCreateRules(rules) {
    const p = rules.project || {};
    const prefix = String(p.idPrefix || 'P');
    const digits = Math.max(1, Math.min(8, Number(p.idDigits) || 3));
    return {
      prefix,
      digits,
      template: String(p.folderTemplate || '{ID}_{DATE}_{CLIENT}_{PROJECT}')
    };
  }

  function nextProjectId(rules, existing) {
    const r = projectCreateRules(rules);
    let max = 0;
    for (const p of existing || []) {
      const m = String(p.id || '').match(/^[A-Za-z]+(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return r.prefix + String(max + 1).padStart(r.digits, '0');
  }

  function friendlyFsError(e, action) {
    const code = e && e.code;
    if (code === 'EACCES' || code === 'EPERM') return action + '失败：没有写入权限，请检查项目根目录权限或换一个目录';
    if (code === 'ENOSPC') return action + '失败：磁盘空间不足';
    if (code === 'ENAMETOOLONG') return action + '失败：路径过长，请缩短项目名称或客户名';
    if (code === 'EEXIST') return action + '失败：目标文件夹已存在';
    if (code === 'ENOENT') return action + '失败：项目根目录不存在或已被移动';
    if (code === 'EROFS') return action + '失败：目标磁盘为只读';
    return action + '失败：' + (e && e.message || e);
  }

  /* 返回创建信息 + 计划。预览与创建共用同一套校验，避免两边规则漂移。 */
  function planProjectCreate(payload) {
    payload = payload || {};
    const config = loadConfig();
    const rules = loadRules();
    const rc = projectCreateRules(rules);
    const root = String(config.projectsRoot || '');
    let rootExists = false;
    try { rootExists = !!root && fs.statSync(root).isDirectory(); } catch (e) { rootExists = false; }
    const existing = rootExists ? scanProjects(root) : [];
    const suggestedId = nextProjectId(rules, existing);

    const rawId = String(payload.id == null ? '' : payload.id).trim();
    const idMatch = rawId.match(new RegExp('^' + escapeRegExp(rc.prefix) + '(\\d{' + rc.digits + '})$', 'i'));
    const id = idMatch ? rc.prefix + idMatch[1] : rawId.toUpperCase();
    // 原始输入（仅 trim）先做非法字符检查：命中即报错，不做静默替换。
    const rawName = String(payload.name == null ? '' : payload.name).trim();
    const rawClient = String(payload.client == null ? '' : payload.client).trim();
    const name = sanitizeProjectPart(rawName);
    const client = sanitizeProjectPart(rawClient);
    const date = todayStamp(new Date());

    const errors = { id: '', name: '', client: '', path: '' };
    if (!rawId) errors.id = '请输入项目编号';
    else if (!idMatch) errors.id = '编号格式：' + rc.prefix + ' + ' + rc.digits + ' 位数字（例如 ' + suggestedId + '）';
    else if (existing.some(p => String(p.id).toUpperCase() === id.toUpperCase())) errors.id = '项目编号 ' + id + ' 已存在';
    if (!rawName) errors.name = '请输入项目名称';
    else if (PROJECT_PART_ILLEGAL_RE.test(rawName)) errors.name = '项目名称包含非法字符（\\ / : * ? " < > | 或控制字符），请修改';
    else if (!name) errors.name = '项目名称清理后为空，请修改';
    if (!rawClient) errors.client = '请输入客户';
    // 客户段按第一个 '_' 与项目名分隔，客户名带 '_' 会导致列表/详情解析错位，必须在创建端拒绝。
    else if (rawClient.indexOf('_') >= 0) errors.client = '客户名称不能包含下划线 _（会与「编号_日期_客户_项目名」文件夹格式冲突），请修改';
    else if (PROJECT_PART_ILLEGAL_RE.test(rawClient)) errors.client = '客户名称包含非法字符（\\ / : * ? " < > | 或控制字符），请修改';
    else if (!client) errors.client = '客户名称清理后为空，请修改';

    let folderName = '';
    let target = '';
    if (!errors.id && !errors.name && !errors.client) {
      folderName = expandTemplate(rc.template, { ID: id, DATE: date, CLIENT: client, PROJECT: name });
      folderName = sanitizeProjectPart(folderName);
      if (!folderName || folderName === '.' || folderName === '..' || PROJECT_PART_ILLEGAL_RE.test(folderName)) {
        errors.path = '文件夹名为空或包含非法字符，请修改项目名称 / 客户名或检查 rules.json 的文件夹模板';
      } else {
        target = path.resolve(root, folderName);
        if (path.dirname(target).toLowerCase() !== path.resolve(root).toLowerCase() || !isInsideOrEqual(root, target)) {
          errors.path = '拒绝越界操作：目标文件夹不在当前项目根目录内';
        } else if (isTestMode() && !(testWriteRoot() && isInsideOrEqual(testWriteRoot(), target))) {
          // 防回归：测试模式只允许写入 PST_TEST_ROOT / PST_E2E_ROOT 之内。
          // 临时 userData 缺配置或配置被改坏时，宁可中止也不碰真实项目目录。
          errors.path = '测试模式：拒绝在测试根目录之外创建项目' + (testWriteRoot() ? '（' + target + '）' : '（未设置 PST_TEST_ROOT / PST_E2E_ROOT）');
        } else if (fs.existsSync(target)) {
          errors.path = '目标文件夹已存在：' + folderName;
        } else if (target.length > 240) {
          errors.path = '目标路径过长（' + target.length + ' 字符），请缩短项目名称或客户名';
        } else {
          for (const rel of rules.folders) {
            const full = path.resolve(target, String(rel).replace(/\//g, path.sep));
            if (!isInsideOrEqual(target, full) || full.toLowerCase() === target.toLowerCase()) {
              errors.path = '标准目录模板包含非法路径：' + rel;
              break;
            }
            if (full.length > 250) {
              errors.path = '标准目录路径过长（' + full.length + ' 字符），请缩短项目名称或客户名';
              break;
            }
          }
        }
      }
    }

    let firstField = '';
    for (const k of ['id', 'name', 'client', 'path']) { if (errors[k]) { firstField = k; break; } }
    const rootError = rootExists ? '' : (root ? '项目根目录不存在或不可访问：' + root : '尚未设置项目根目录，请先在 设置 → 项目根目录 中配置');
    const firstError = rootError || (firstField ? errors[firstField] : '');

    return {
      ok: true,
      root,
      rootExists,
      suggestedId,
      date,
      template: rc.template,
      idPrefix: rc.prefix,
      idDigits: rc.digits,
      id,
      name,
      client,
      filePrefix: defaultFilePrefix(client, name),
      folderName,
      path: target,
      topDirs: topLevelDirs(rules),
      leafDirs: rules.folders.slice(),
      leafCount: rules.folders.length,
      errors,
      field: rootExists ? firstField : 'root',
      error: firstError,
      canCreate: rootExists && !firstError
    };
  }

  function createProjectFromTemplate(payload) {
    const plan = planProjectCreate(payload);
    if (!plan.canCreate) return { ok: false, error: plan.error || '创建条件不满足', field: plan.field };
    let created = false;
    try {
      fs.mkdirSync(plan.path);
      created = true;
    } catch (e) {
      return { ok: false, error: friendlyFsError(e, '创建项目文件夹'), field: 'path' };
    }
    try {
      for (const top of plan.topDirs) {
        const full = path.join(plan.path, top);
        if (!isInsideOrEqual(plan.path, full)) throw new Error('标准目录越界：' + top);
        fs.mkdirSync(full, { recursive: true });
      }
      for (const rel of plan.leafDirs) {
        const full = path.resolve(plan.path, String(rel).replace(/\//g, path.sep));
        if (!isInsideOrEqual(plan.path, full)) throw new Error('标准目录越界：' + rel);
        fs.mkdirSync(full, { recursive: true });
      }
      // RC26：写入项目标识 .project_spec.json（与 v2.x 同一份结构），AE/C4D/Blender 插件靠它识别
      // 当前工程所属项目；此前 v3 新建项目不写此文件，插件无法识别，只能回退到“上一个项目”。
      const cfg = readConfigObject();
      const meta = {
        projectId: plan.id,
        startDate: plan.date,
        clientName: plan.client,
        projectName: plan.name,
        filePrefix: plan.filePrefix,
        defaultAuthor: String(cfg.defaultAuthor || '')
      };
      const metaPath = path.join(plan.path, '.project_spec.json');
      if (!isInsideOrEqual(plan.path, metaPath)) throw new Error('标准目录越界：.project_spec.json');
      writeJsonAtomic(metaPath, meta);
    } catch (e) {
      let rollback = '已删除本次创建的目录';
      try {
        if (created) fs.rmSync(plan.path, { recursive: true, force: true });
      } catch (e2) {
        rollback = '自动回滚失败，残留目录：' + plan.path;
      }
      return { ok: false, error: friendlyFsError(e, '创建标准目录') + '（' + rollback + '）', field: 'path', residual: rollback.indexOf('残留') >= 0 ? plan.path : '' };
    }
    return {
      ok: true,
      id: plan.id,
      folderName: plan.folderName,
      path: plan.path,
      topDirs: plan.topDirs,
      subdirCount: plan.leafDirs.length
    };
  }

  return {
    PROJ_RE, parseProjectFolder, PROJECT_SCAN_MAX_DEPTH, PROJECT_SCAN_SKIP_RE, scanProjects,
    PROJECT_PART_ILLEGAL_RE, sanitizeProjectPart, projectCreateRules, nextProjectId, friendlyFsError,
    planProjectCreate, createProjectFromTemplate,
  };
}

module.exports = { createProjects };
