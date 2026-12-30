'use strict';
/* 规则加载（由 main.js 拆出，不依赖 Electron）。 */
const fs = require('fs');
const path = require('path');
const { readJsonSafe } = require('./util');

function createRules(ctx) {
  const { APP_DIR } = ctx;

  function loadRulesPath() {
    return path.join(APP_DIR, 'rules.json');
  }

  function loadRules() {
    const rulesPath = loadRulesPath();
    const rules = readJsonSafe(rulesPath) || {};
    const sr = rules.scanRoots || {};
    return {
      sourcePath: rulesPath,
      schemeName: rules.schemeName || '',
      version: rules.version || 1,
      project: rules.project || {},
      scanRoots: {
        PR: { dir: (sr.PR && sr.PR.dir) || '02_PRO剪辑工程', exts: [(sr.PR && sr.PR.ext) || '.prproj'] },
        AE: { dir: (sr.AE && sr.AE.dir) || '03_AE合成工程', exts: [(sr.AE && sr.AE.ext) || '.aep'] },
        CG: {
          dir: (sr.CG && sr.CG.dir) || '04_CG三维工程',
          exts: normalizeExts(sr.CG && sr.CG.exts, (sr.CG && sr.CG.ext) || '.c4d', ['.c4d', '.blend'])
        }
      },
      draftFolderName: sr.draftFolderName || '00_测试草稿',
      folders: (rules.folders || []).map(s => String(s).trim()).filter(Boolean),
      namingRules: Array.isArray(rules.namingRules) ? rules.namingRules : []
    };
  }

  function normalizeExts(exts, single, fallback) {
    let list = [];
    if (Array.isArray(exts)) list = exts.map(s => String(s).trim().toLowerCase()).filter(Boolean);
    if (list.length === 0 && single) list.push(String(single).trim().toLowerCase());
    if (list.length === 0) list = fallback.slice();
    return list;
  }

  function topLevelDirs(rules) {
    const seen = new Set();
    const out = [];
    for (const f of rules.folders) {
      const top = f.split(/[\\/]/)[0];
      if (!top || seen.has(top)) continue;
      seen.add(top);
      out.push(top);
    }
    return out;
  }

  return {
    loadRulesPath, loadRules, normalizeExts, topLevelDirs,
  };
}

module.exports = { createRules };
