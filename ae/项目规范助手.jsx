/*
 * 项目规范助手.jsx - Adobe After Effects 2025 / 2026 停靠面板
 *
 * 面板上有什么按钮，由 rules.json 决定，不由这份脚本决定：
 *   - targetApps 含 "ae_save"   的规则 -> 保存区（多条时出现「存到」下拉）
 *   - targetApps 含 "ae_output" 的规则 -> 输出按钮（按规范顺序排列）
 *   - 一条都没有 -> 明确提示「你的规范里没有 AE 工程文件」，并停用按钮
 * 任何情况下都不会退回写死的 03_AE合成工程。
 *
 * 功能：
 * 1. 自动识别当前工程所属项目（或使用桌面助手选定的当前项目）
 * 2. 锁定 AE 工程模块名（切合成不会乱改工程名），按规范存小版本 / 正式版 / VF / 草稿
 * 3. 输出时按规范填目录与文件名，自动防重名递增序号，跳到渲染队列等人工核对
 */
(function (thisObj) {

    // 面板构建标记。AE 加载的是 ScriptUI Panels 目录里的副本，不是仓库里的这份；
    // 两边不同步时，屏幕上这个时间就是证据。改完 jsx 记得跑 build/sync_panel.ps1。
    var PANEL_BUILD = "2026-11-29 22:36";

    // --- Minimal ES3 JSON utilities ---
    function trimStr(s) {
        return String(s || "").replace(/^\s+|\s+$/g, "");
    }

    function stripBom(s) {
        if (!s) return "";
        if (s.charCodeAt(0) === 0xFEFF) return s.slice(1);
        return s;
    }

    function readTextFile(path) {
        var f = new File(path);
        if (!f.exists) return null;
        f.encoding = "UTF-8";
        if (!f.open("r")) return null;
        var txt = f.read();
        f.close();
        return stripBom(txt);
    }

    function writeTextFile(path, content) {
        var f = new File(path);
        var folder = f.parent;
        if (folder && !folder.exists) folder.create();
        f.encoding = "UTF-8";
        if (!f.open("w")) {
            throw new Error("无法写入文件：" + path + "\n请确认 AE【编辑 -> 首选项 -> 脚本和表达式 -> 允许脚本写入文件和访问网络】已勾选。");
        }
        f.write(content);
        f.close();
    }

    function parseJsonSafe(raw) {
        if (!raw) return null;
        try {
            return eval("(" + stripBom(raw) + ")");
        } catch (e) {
            return null;
        }
    }

    function jsonEscape(str) {
        return String(str || "")
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n");
    }

    function serializeJson(val, indentLevel) {
        var lvl = indentLevel || 0;
        var pad = "";
        for (var p = 0; p < lvl; p++) pad += "  ";
        var nextPad = pad + "  ";

        if (val === null || val === undefined) return "null";
        var t = typeof val;
        if (t === "boolean" || t === "number") return String(val);
        if (t === "string") return '"' + jsonEscape(val) + '"';
        if (val instanceof Array) {
            if (val.length === 0) return "[]";
            var arrParts = [];
            for (var i = 0; i < val.length; i++) {
                arrParts.push(nextPad + serializeJson(val[i], lvl + 1));
            }
            return "[\n" + arrParts.join(",\n") + "\n" + pad + "]";
        }
        var objParts = [];
        for (var k in val) {
            if (val.hasOwnProperty(k)) {
                objParts.push(nextPad + '"' + jsonEscape(k) + '": ' + serializeJson(val[k], lvl + 1));
            }
        }
        if (objParts.length === 0) return "{}";
        return "{\n" + objParts.join(",\n") + "\n" + pad + "}";
    }

    function serializeFlatJson(obj) {
        return serializeJson(obj, 0) + "\n";
    }

    function getDateTimeStr() {
        var d = new Date();
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }

    function toWinSlash(p) {
        return String(p || "").replace(/\//g, "\\");
    }

    function getRelPathInProject(projPath, fileFsPath) {
        var root = normalizePath(projPath).replace(/\/+$/, "");
        var full = normalizePath(fileFsPath);
        if (full.toLowerCase().indexOf(root.toLowerCase() + "/") === 0) {
            return toWinSlash(full.substring(root.length + 1));
        }
        return toWinSlash(fileFsPath);
    }

    function loadProjectNotes(projPath) {
        if (!projPath) return { version: 1, items: [] };
        var p = normalizePath(projPath).replace(/\/+$/, "");
        var data = parseJsonSafe(readTextFile(p + "/.project_notes.json"));
        if (!data || !(data.items instanceof Array)) {
            return { version: 1, items: [] };
        }
        return data;
    }

    function saveProjectNotes(projPath, notesObj) {
        var p = normalizePath(projPath).replace(/\/+$/, "");
        writeTextFile(p + "/.project_notes.json", serializeJson(notesObj, 0) + "\n");

        // Sync human-readable memo file
        var items = (notesObj && notesObj.items) ? notesObj.items.slice(0) : [];
        items.sort(function (a, b) {
            var ra = a.star === "main" ? 0 : (a.star === "key" ? 1 : (a.star === "test" ? 3 : 2));
            var rb = b.star === "main" ? 0 : (b.star === "key" ? 1 : (b.star === "test" ? 3 : 2));
            if (ra !== rb) return ra - rb;
            return String(b.updatedAt || "") > String(a.updatedAt || "") ? 1 : -1;
        });
        var lines = [
            "项目重点工程与版本备忘（由《项目规范助手》自动同步）",
            "================================================"
        ];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var tag = it.star === "main" ? "[★主工程]" : (it.star === "key" ? "[☆重点]" : (it.star === "test" ? "[测试]" : "[备注]"));
            var parts = toWinSlash(it.relPath).split("\\");
            var fn = parts[parts.length - 1];
            var rawNote = String(it.note || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
            var noteLines = [];
            if (rawNote) {
                var splitLines = rawNote.split("\n");
                for (var j = 0; j < splitLines.length; j++) {
                    if (trimStr(splitLines[j])) noteLines.push(splitLines[j].replace(/\s+$/, ""));
                }
            }
            if (noteLines.length <= 1) {
                var oneNote = noteLines.length === 1 ? (" —— " + noteLines[0]) : "";
                lines.push(tag + " [" + (it.kind || "") + "] " + fn + oneNote);
            } else {
                lines.push(tag + " [" + (it.kind || "") + "] " + fn);
                for (var k = 0; k < noteLines.length; k++) {
                    lines.push("   " + noteLines[k]);
                }
            }
            lines.push("   路径: " + toWinSlash(it.relPath) + "  (更新: " + (it.updatedAt || "") + ")");
        }
        if (items.length === 0) lines.push("（暂无重点工程标注或备注）");
        writeTextFile(p + "/工程备忘.txt", lines.join("\n") + "\n");
    }

    function upsertProjectNote(projPath, relPath, kind, star, note) {
        var normRel = toWinSlash(relPath).replace(/^\\+/, "");
        var data = loadProjectNotes(projPath);
        var nextItems = [];
        for (var i = 0; i < data.items.length; i++) {
            var it = data.items[i];
            if (toWinSlash(it.relPath).replace(/^\\+/, "").toLowerCase() !== normRel.toLowerCase()) {
                nextItems.push(it);
            }
        }
        var cleanStar = (star === "main" || star === "key" || star === "test") ? star : "";
        var cleanNote = trimStr(note);
        if (cleanStar || cleanNote) {
            nextItems.push({
                relPath: normRel,
                kind: kind,
                star: cleanStar,
                note: cleanNote,
                updatedAt: getDateTimeStr()
            });
        }
        data.items = nextItems;
        saveProjectNotes(projPath, data);
    }

    function scanAeFiles(projPath) {
        var rules = loadSpecRules();
        var aeCfg = getAeScanConfig(rules);
        // 规范里没有 AE 工程文件，就真的没有可扫的东西。以前这里会退回
        // 03_AE合成工程，于是面板显示一堆别的规范遗留的旧工程，反而误导人。
        if (!aeCfg || !aeCfg.dir) return [];
        var aeRelDir = normalizePath(aeCfg.dir);
        var aeExtRe = new RegExp(escapeRegexGlobal((aeCfg && aeCfg.ext) ? aeCfg.ext : ".aep") + "$", "i");
        var draftName = (rules.scanRoots && rules.scanRoots.draftFolderName) ? String(rules.scanRoots.draftFolderName) : "00_测试草稿";
        var aeRoot = new Folder(normalizePath(projPath) + "/" + aeRelDir.replace(/^\/+/, ""));
        if (!aeRoot.exists) return [];
        var notes = loadProjectNotes(projPath);
        var noteMap = {};
        for (var i = 0; i < notes.items.length; i++) {
            var it = notes.items[i];
            var k = toWinSlash(it.relPath).replace(/^\\+/, "").toLowerCase();
            noteMap[k] = it;
        }
        var results = [];
        var skipAlwaysRe = /^(Adobe After Effects 自动保存|Adobe After Effects Auto-Save|备份|backup)$/i;
        var exclMap = {};
        var customExcl = (aeCfg && aeCfg.excludeDirs instanceof Array) ? aeCfg.excludeDirs : null;
        var rootExcl = (rules.scanRoots && rules.scanRoots.excludeDirs instanceof Array) ? rules.scanRoots.excludeDirs : null;
        if (customExcl || rootExcl) {
            if (rootExcl) { for (var e1 = 0; e1 < rootExcl.length; e1++) exclMap[String(rootExcl[e1]).toLowerCase()] = true; }
            if (customExcl) { for (var e2 = 0; e2 < customExcl.length; e2++) exclMap[String(customExcl[e2]).toLowerCase()] = true; }
        } else {
            var legacyExcl = ["02_工程素材", "03_AE模版", "04_工程缓存", "05_工程备份", "06_AE渲染输出"];
            for (var e3 = 0; e3 < legacyExcl.length; e3++) exclMap[legacyExcl[e3].toLowerCase()] = true;
        }

        function walk(folder) {
            var children = folder.getFiles();
            for (var c = 0; c < children.length; c++) {
                var item = children[c];
                if (item instanceof Folder) {
                    var dn = decodeURI(item.name);
                    if (!skipAlwaysRe.test(dn) && !exclMap[dn.toLowerCase()]) {
                        walk(item);
                    }
                } else if (item instanceof File) {
                    var fn = decodeURI(item.name);
                    if (aeExtRe.test(fn)) {
                        var rel = getRelPathInProject(projPath, item.fsName);
                        var meta = noteMap[rel.toLowerCase()];
                        var star = meta ? (meta.star || "") : "";
                        var note = meta ? (meta.note || "") : "";
                        var isDraft = (draftName !== "" && rel.indexOf(draftName) !== -1);
                        var rank = star === "main" ? 0 : (star === "key" ? 1 : ((star === "test" || isDraft) ? 3 : 2));
                        var modTime = item.modified ? item.modified.getTime() : 0;
                        var mtimeShort = modTime ? (pad2(item.modified.getMonth() + 1) + "-" + pad2(item.modified.getDate()) + " " + pad2(item.modified.getHours()) + ":" + pad2(item.modified.getMinutes())) : "";
                        var mtimeFull = modTime ? (item.modified.getFullYear() + "-" + mtimeShort) : "";
                        results.push({
                            relPath: rel,
                            fsName: item.fsName,
                            fileName: fn,
                            star: star,
                            note: note,
                            isDraft: isDraft,
                            rank: rank,
                            mtime: modTime,
                            mtimeShort: mtimeShort,
                            mtimeFull: mtimeFull
                        });
                    }
                }
            }
        }
        walk(aeRoot);
        results.sort(function (a, b) {
            if (a.rank !== b.rank) return a.rank - b.rank;
            return b.mtime - a.mtime;
        });
        return results;
    }

    function pad2(n) {
        return (n < 10 ? "0" : "") + n;
    }

    function getTodayStr() {
        var d = new Date();
        return "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
    }

    function sanitizeName(s) {
        return trimStr(s).replace(/[\\\/:*?"<>|]/g, "_");
    }

    function normalizePath(p) {
        return String(p || "").replace(/\\/g, "/");
    }

    function isValidToolRootDir(dirPath) {
        if (!dirPath) return false;
        var norm = normalizePath(trimStr(dirPath)).replace(/\/+$/, "");
        if (!norm) return false;
        var f = new Folder(norm);
        if (!f.exists) return false;
        return (new File(norm + "/ProjectSpecTool.ps1")).exists ||
               (new File(norm + "/config.json")).exists ||
               (new File(norm + "/config.example.json")).exists;
    }

    function resolveToolRoot() {
        var envRoot = "";
        try { envRoot = $.getenv("PROJECT_SPEC_TOOL_ROOT"); } catch (e0) { envRoot = ""; }
        if (isValidToolRootDir(envRoot)) {
            return normalizePath(trimStr(envRoot)).replace(/\/+$/, "");
        }
        try {
            var selfFile = new File($.fileName);
            var selfDir = selfFile.parent;
            if (selfDir) {
                var sidecar = readTextFile(selfDir.fsName + "/ProjectSpecTool_root.txt");
                if (sidecar && isValidToolRootDir(sidecar)) {
                    return normalizePath(trimStr(sidecar)).replace(/\/+$/, "");
                }
                if (selfDir.parent && isValidToolRootDir(selfDir.parent.fsName)) {
                    return normalizePath(selfDir.parent.fsName).replace(/\/+$/, "");
                }
            }
        } catch (e1) {}
        var localApp = "";
        try { localApp = $.getenv("LOCALAPPDATA"); } catch (e2) { localApp = ""; }
        if (!localApp && Folder.userData && Folder.userData.parent) {
            localApp = Folder.userData.parent.fsName + "/Local";
        }
        if (localApp) {
            var markerPath = normalizePath(localApp).replace(/\/+$/, "") + "/ProjectSpecTool/tool_root.txt";
            var markerRoot = readTextFile(markerPath);
            if (markerRoot && isValidToolRootDir(markerRoot)) {
                return normalizePath(trimStr(markerRoot)).replace(/\/+$/, "");
            }
        }
        return "";
    }

    function getGlobalConfigPath() {
        var root = resolveToolRoot();
        return root ? (root + "/config.json") : "";
    }

    function loadGlobalConfig() {
        var cfgPath = getGlobalConfigPath();
        var cfg = cfgPath ? parseJsonSafe(readTextFile(cfgPath)) : null;
        if (!cfg) {
            cfg = {
                projectsRoot: "D:\\Project\\2026",
                defaultAuthor: "",
                lastProjectPath: "",
                defaultResolution: "1080p"
            };
        }
        return cfg;
    }

    function saveGlobalConfig(cfg) {
        var cfgPath = getGlobalConfigPath();
        if (!cfgPath) {
            throw new Error("未定位到 ProjectSpecTool 工具目录。\n请先运行一次《项目规范助手.exe》或执行一键安装脚本。");
        }
        writeTextFile(cfgPath, serializeFlatJson(cfg));
    }

    function getDefaultSpecRules() {
        return {
            formats: {
                dateFormat: "yyyyMMdd",
                seqDigits: 2,
                versionPrefix: "V",
                versionDigits: 2,
                minorSeparator: "_",
                minorDigits: 2,
                finalTag: "VF",
                cleanEmptySeparators: true
            },
            scanApps: [
                { kind: "AE", label: "AE 工程", dir: "03_AE合成工程", ext: ".aep" }
            ],
            scanRoots: {
                AE: { dir: "03_AE合成工程", ext: ".aep" },
                draftFolderName: "00_测试草稿"
            },
            namingRules: [
                { key: "AE_PROJ", label: "AE 合成工程", dir: "03_AE合成工程\\01_主工程文件", template: "{P}_AE_{O}_{V}_{A}", draftDir: "03_AE合成工程\\01_主工程文件\\00_测试草稿", draftTemplate: "{O}_{D}_{SEQ}", defaultContent: "主合成", defaultExt: ".aep", targetApps: ["desktop", "ae_save"] },
                { key: "AE_DRAFT", label: "AE 过程小样", dir: "03_AE合成工程\\06_AE渲染输出\\01_测试小样", template: "{P}_{O}_{D}_{SEQ}_{R}", defaultContent: "小样", defaultExt: ".mp4", targetApps: ["desktop", "ae_output"] },
                { key: "AE_HANDOFF", label: "AE 交付同事/剪辑", dir: "03_AE合成工程\\06_AE渲染输出\\02_交付合成与剪辑", template: "{P}_{O}_{D}_{SEQ}_{A}", defaultContent: "合成片段", defaultExt: ".mov", targetApps: ["desktop", "ae_output"] },
                { key: "EXPORT_DRAFT", label: "整片 · 草稿版", dir: "06_EXPORT输出成片\\01_DRAFT草稿版", template: "{P}{_O}_{D}_{SEQ}_{R}", defaultContent: "", defaultExt: ".mp4", targetApps: ["desktop", "ae_output"] },
                { key: "EXPORT_REVIEW", label: "整片 · 审片版", dir: "06_EXPORT输出成片\\02_REVIEW审片版", template: "{P}_{V}_{R}", conflictTemplate: "{P}_{V}_{D}_{SEQ}_{R}", defaultContent: "", defaultExt: ".mp4", targetApps: ["desktop", "ae_output"] },
                { key: "EXPORT_FINAL", label: "整片 · 最终交付", dir: "06_EXPORT输出成片\\03_FINAL最终交付版", template: "{P}_VF_{R}", defaultContent: "", defaultExt: ".mp4", targetApps: ["desktop", "ae_output"] }
            ]
        };
    }

    function padNum(n, digits) {
        var s = String(n);
        var d = digits || 2;
        while (s.length < d) s = "0" + s;
        return s;
    }

    function arrayContains(arr, val) {
        if (!(arr instanceof Array)) return false;
        for (var i = 0; i < arr.length; i++) {
            if (arr[i] === val) return true;
        }
        return false;
    }

    function loadSpecRules() {
        var def = getDefaultSpecRules();
        var root = resolveToolRoot();
        var loaded = null;
        if (root) {
            loaded = parseJsonSafe(readTextFile(root + "/rules.json"));
            if (!loaded) loaded = parseJsonSafe(readTextFile(root + "/rules.default.json"));
        }
        if (!loaded) {
            def._source = "builtin";
            return def;
        }
        loaded._source = "rules.json";
        if (!loaded.formats) loaded.formats = def.formats;
        else {
            var fk = ["dateFormat", "seqDigits", "versionPrefix", "versionDigits", "minorSeparator", "minorDigits", "finalTag"];
            for (var i = 0; i < fk.length; i++) {
                if (loaded.formats[fk[i]] === undefined || loaded.formats[fk[i]] === null || loaded.formats[fk[i]] === "") {
                    loaded.formats[fk[i]] = def.formats[fk[i]];
                }
            }
            if (loaded.formats.cleanEmptySeparators === undefined) loaded.formats.cleanEmptySeparators = true;
        }
        if (!loaded.scanRoots) loaded.scanRoots = def.scanRoots;
        if (!loaded.scanRoots.AE) loaded.scanRoots.AE = def.scanRoots.AE;
        if (!loaded.scanRoots.draftFolderName) loaded.scanRoots.draftFolderName = def.scanRoots.draftFolderName;
        if (!(loaded.namingRules instanceof Array)) loaded.namingRules = def.namingRules;
        return loaded;
    }

    // 能被 AE 渲染出来的扩展名。仅在规范没有显式 targetApps 标记时，用来把规则
    // 认成「AE 输出」，属于对用户自己规则的推断，不是内置默认值。
    var AE_MEDIA_EXTS = [
        ".mp4", ".mov", ".mxf", ".avi", ".mkv", ".m4v",
        ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".exr", ".psd",
        ".wav", ".mp3", ".aif"
    ];

    function normRuleExt(rule) {
        var e = (rule && rule.defaultExt) ? String(rule.defaultExt) : "";
        if (!e) return "";
        if (e.charAt(0) !== ".") e = "." + e;
        return e.toLowerCase();
    }

    function getNamingRule(rules, key) {
        if (!key) return null;
        if (rules && (rules.namingRules instanceof Array)) {
            for (var i = 0; i < rules.namingRules.length; i++) {
                if (rules.namingRules[i] && rules.namingRules[i].key === key) {
                    return rules.namingRules[i];
                }
            }
        }
        return null;
    }

    function hasOtherAppTag(rule) {
        if (!(rule && rule.targetApps instanceof Array)) return false;
        for (var i = 0; i < rule.targetApps.length; i++) {
            var t = String(rule.targetApps[i] || "").toLowerCase();
            if (!t || t === "desktop" || t === "ae") continue;
            if (t.indexOf("ae_") === 0) continue;
            // 规则已经明说是别的软件的（c4d_render / blender_save / pr_export…），
            // 就不能再按扩展名把它硬拉进 AE 面板。.png 谁都可能是。
            return true;
        }
        return false;
    }

    /*
     * resolveAePanelPlan（纯函数，不碰文件系统，测试可直接跑）
     *
     * 面板上画什么，全部由规范决定：
     *   1. targetApps 含 "ae_save"   -> 保存入口
     *   2. targetApps 含 "ae_output" -> 输出按钮
     *   3. 一条显式标记都没有时，按 defaultExt 推断（.aep -> 保存，视频/图片 -> 输出），
     *      并把 inferred* 置 true，让界面能坦白写出「按扩展名推断」。
     *
     * 这里刻意不查内置默认规范：规范里没有 AE，就是没有 AE，面板如实说没有。
     * 以前那套「找不到就悄悄用 03_AE合成工程」正是让人适配工具的原因。
     */
    function resolveAePanelPlan(rules) {
        var list = (rules && rules.namingRules instanceof Array) ? rules.namingRules : [];
        var saveRules = [];
        var outRules = [];
        var i, r, ta;

        for (i = 0; i < list.length; i++) {
            r = list[i];
            if (!r) continue;
            ta = (r.targetApps instanceof Array) ? r.targetApps : null;
            if (ta && arrayContains(ta, "ae_save")) saveRules.push(r);
            else if (ta && arrayContains(ta, "ae_output")) outRules.push(r);
        }

        var inferredSave = false;
        var inferredOutput = false;

        if (saveRules.length === 0 && outRules.length === 0) {
            for (i = 0; i < list.length; i++) {
                r = list[i];
                if (!r || hasOtherAppTag(r)) continue;
                var ext = normRuleExt(r);
                if (ext === ".aep" || ext === ".aet") {
                    saveRules.push(r);
                    inferredSave = true;
                }
            }
            for (i = 0; i < list.length; i++) {
                r = list[i];
                if (!r || hasOtherAppTag(r)) continue;
                if (arrayContains(saveRules, r)) continue;
                var ext2 = normRuleExt(r);
                if (ext2 && arrayContains(AE_MEDIA_EXTS, ext2)) {
                    outRules.push(r);
                    inferredOutput = true;
                }
            }
        }

        return {
            saveRules: saveRules,
            outputRules: outRules,
            inferredSave: inferredSave,
            inferredOutput: inferredOutput,
            hasSave: saveRules.length > 0,
            hasOutput: outRules.length > 0,
            source: (rules && rules._source) ? String(rules._source) : "unknown"
        };
    }

    function getAeSaveRule(rules, idx) {
        var plan = resolveAePanelPlan(rules);
        var i = parseInt(idx || 0, 10);
        if (isNaN(i) || i < 0 || i >= plan.saveRules.length) i = 0;
        return plan.saveRules.length > 0 ? plan.saveRules[i] : null;
    }

    function getAeOutputRules(rules) {
        return resolveAePanelPlan(rules).outputRules;
    }

    function getAeScanConfig(rules) {
        if (rules && (rules.scanApps instanceof Array)) {
            for (var i = 0; i < rules.scanApps.length; i++) {
                var sa = rules.scanApps[i];
                if (sa && sa.kind === "AE") return sa;
            }
        }
        // 规范没写 scanApps.AE 时，用「AE 保存规则所在的目录」当扫描起点。
        // 这仍然是用户自己的规范，不是内置的 03_AE合成工程。
        var plan = resolveAePanelPlan(rules);
        if (plan.saveRules.length > 0 && plan.saveRules[0].dir) {
            return {
                kind: "AE",
                label: plan.saveRules[0].label || "AE 工程",
                dir: plan.saveRules[0].dir,
                ext: plan.saveRules[0].defaultExt || ".aep",
                inferred: true
            };
        }
        return null;
    }

    function formatSpecDate(formats) {
        var fmt = (formats && formats.dateFormat) ? String(formats.dateFormat) : "yyyyMMdd";
        var d = new Date();
        var yyyy = String(d.getFullYear());
        var yy = yyyy.substring(2);
        var mm = pad2(d.getMonth() + 1);
        var dd = pad2(d.getDate());
        return fmt.split("yyyy").join(yyyy).split("yy").join(yy).split("MM").join(mm).split("dd").join(dd);
    }

    function formatSpecVersion(maj, min, mode, formats) {
        var vp = (formats && formats.versionPrefix) ? String(formats.versionPrefix) : "V";
        var vd = (formats && formats.versionDigits) ? parseInt(formats.versionDigits, 10) : 2;
        var ms = (formats && formats.minorSeparator) ? String(formats.minorSeparator) : "_";
        var md = (formats && formats.minorDigits) ? parseInt(formats.minorDigits, 10) : 2;
        var majStr = vp + padNum(maj, vd);
        if (mode === "minor") return majStr + ms + padNum(min, md);
        return majStr;
    }

    function expandSpecTemplate(tpl, vars, cleanSep) {
        var raw = String(tpl || "");
        var endsWithSep = /[_-]$/.test(raw);
        var out = raw;
        var oVal = (vars && vars.O) ? String(vars.O) : "";
        var optO = oVal ? ("_" + oVal) : "";
        out = out.split("{_O}").join(optO);
        var keys = ["P", "O", "V", "D", "A", "R", "SEQ"];
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var v = (vars && vars[k] !== undefined && vars[k] !== null) ? String(vars[k]) : "";
            out = out.split("{" + k + "}").join(v);
        }
        if (cleanSep !== false) {
            out = out.replace(/_{2,}/g, "_").replace(/-{2,}/g, "-").replace(/[_-]{2,}/g, "_");
            out = out.replace(/^[_-]+/, "");
            if (!endsWithSep) out = out.replace(/[_-]+$/, "");
        }
        return out;
    }

    function getVersionPrefixFromTemplate(tpl, vars) {
        var s = String(tpl || "");
        var idx = s.indexOf("{V}");
        if (idx <= 0) return "";
        return expandSpecTemplate(s.substring(0, idx), vars, false);
    }

    function escapeRegexGlobal(str) {
        // ExtendScript 的 ES3 正则词法器会把这行原来写法里的 \/ 当成正则结束符，
        // 报「在行 533 无法执行脚本。应为: )」。改成逐字符转义，任何引擎都能解析，
        // 转义字符集与原来完全一致：. * + ? ^ $ { } ( ) | [ ] \ /
        var s = String(str || "");
        var special = "\\^$.*+?()[]{}|/";
        var out = "";
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            out += (special.indexOf(ch) >= 0) ? ("\\" + ch) : ch;
        }
        return out;
    }

    function findProjectFromCurrentAep() {
        if (!app.project || !app.project.file) return null;
        var cur = app.project.file.parent;
        for (var i = 0; i < 6 && cur; i++) {
            var metaFile = new File(cur.fsName + "/.project_spec.json");
            if (metaFile.exists) {
                return cur.fsName;
            }
            cur = cur.parent;
        }
        return null;
    }

    function readProjectMeta(projPath) {
        if (!projPath) return null;
        var p = normalizePath(projPath);
        var meta = parseJsonSafe(readTextFile(p + "/.project_spec.json"));
        if (meta) return meta;
        var folder = new Folder(p);
        var name = decodeURI(folder.name);
        var prefix = name;
        var m = name.match(/^P\d+_\d+_([^_]+)_(.+)$/);
        if (m) {
            var c = m[1].length >= 4 ? m[1].substring(0, 2) : m[1];
            var pn = m[2].indexOf("企业") === 0 && m[2].length > 2 ? m[2].substring(2) : m[2];
            prefix = c + pn;
        }
        return {
            projectId: "",
            clientName: "",
            projectName: name,
            filePrefix: prefix,
            defaultAuthor: ""
        };
    }

    function listManagedProjects(cfg) {
        var list = [];
        var seen = {};
        function addProj(fsPath) {
            var norm = normalizePath(fsPath);
            var key = norm.toLowerCase();
            if (seen[key]) return;
            var f = new Folder(norm);
            if (!f.exists) return;
            seen[key] = true;
            var meta = readProjectMeta(f.fsName);
            list.push({
                name: decodeURI(f.name),
                path: f.fsName,
                prefix: meta && meta.filePrefix ? meta.filePrefix : decodeURI(f.name)
            });
        }

        if (cfg.lastProjectPath) addProj(cfg.lastProjectPath);
        var rulesObj = loadSpecRules();
        var idPref = (rulesObj && rulesObj.project && rulesObj.project.idPrefix) ? String(rulesObj.project.idPrefix) : "P";
        var idRe = new RegExp("^(?:" + escapeRegexGlobal(idPref) + "|P)\\d+[_-]");
        var rootFolder = new Folder(normalizePath(cfg.projectsRoot || "D:/Project/2026"));
        if (rootFolder.exists) {
            var items = rootFolder.getFiles();
            items.sort(function (a, b) { return a.name < b.name ? 1 : -1; });
            for (var i = 0; i < items.length; i++) {
                if (items[i] instanceof Folder) {
                    var nm = decodeURI(items[i].name);
                    var hasMeta = (new File(items[i].fsName + "/.project_spec.json")).exists;
                    if (hasMeta || idRe.test(nm)) {
                        addProj(items[i].fsName);
                    } else {
                        var subItems = items[i].getFiles();
                        for (var j = 0; j < subItems.length; j++) {
                            if (subItems[j] instanceof Folder) {
                                var snm = decodeURI(subItems[j].name);
                                var sMeta = (new File(subItems[j].fsName + "/.project_spec.json")).exists;
                                if (sMeta || idRe.test(snm)) {
                                    addProj(subItems[j].fsName);
                                }
                            }
                        }
                    }
                }
            }
        }
        return list;
    }

    function parseModuleFromCurrentAep() {
        if (!app.project || !app.project.file) return "";
        var rules = loadSpecRules();
        var fmt = rules.formats || {};
        var aeRule = getAeSaveRule(rules);
        var extRe = new RegExp(escapeRegexGlobal((aeRule && aeRule.defaultExt) ? aeRule.defaultExt : ".aep") + "$", "i");
        var nm = decodeURI(app.project.file.name).replace(extRe, "");
        var vp = escapeRegexGlobal(fmt.versionPrefix || "V");
        var ft = escapeRegexGlobal(fmt.finalTag || "VF");
        if (aeRule && aeRule.template) {
            var tpl = String(aeRule.template);
            var oi = tpl.indexOf("{O}");
            if (oi !== -1) {
                var projFound = findProjectFromCurrentAep();
                var projPref = projFound ? (readProjectMeta(projFound).filePrefix || "") : "";
                var beforeO = tpl.substring(0, oi);
                if (projPref && beforeO.indexOf("{P}") !== -1) {
                    beforeO = beforeO.split("{P}").join(escapeRegexGlobal(projPref));
                }
                beforeO = beforeO.replace(/\{[^}]+\}/g, ".+?");
                var afterO = tpl.substring(oi + 3);
                var nextTok = afterO.match(/^([^\{]*)/);
                var sepAfter = nextTok ? escapeRegexGlobal(nextTok[1]) : "_";
                if (sepAfter) {
                    var dynRe = new RegExp("^" + beforeO + "(.+?)" + sepAfter + "(?:" + vp + "\\d+|" + ft + ")", "i");
                    var dm = nm.match(dynRe);
                    if (dm) return dm[1];
                }
            }
        }
        var m = nm.match(/^.+?_AE_(.+?)_V\d+/i);
        if (m) return m[1];
        var m2 = nm.match(/^.+?_AE_(.+?)_VF/i);
        if (m2) return m2[1];
        var ms = escapeRegexGlobal(fmt.minorSeparator || "_");
        var stripRe = new RegExp("[_-](?:" + vp + "\\d+(?:" + ms + "\\d+)?|" + ft + ").*$", "i");
        nm = nm.replace(stripRe, "");
        return nm;
    }

    function getNextVersionInDir(dirPath, prefixFilter, mode, formats) {
        var fmt = formats || { versionPrefix: "V", versionDigits: 2, minorSeparator: "_", minorDigits: 2 };
        var vp = escapeRegexGlobal(fmt.versionPrefix || "V");
        var ms = escapeRegexGlobal(fmt.minorSeparator || "_");
        var verRe = new RegExp("(?:^|[_-])" + vp + "(\\d{1,4})(?:" + ms + "(\\d{1,3}))?(?:[_.-]|$)", "i");
        var folder = new Folder(normalizePath(dirPath));
        var maxMaj = 0;
        var maxMin = 0;
        if (folder.exists) {
            var files = folder.getFiles("*.aep");
            for (var i = 0; i < files.length; i++) {
                if (!(files[i] instanceof File)) continue;
                var nm = decodeURI(files[i].name);
                if (prefixFilter && nm.indexOf(prefixFilter) !== 0) continue;
                var m = nm.match(verRe);
                if (m) {
                    var maj = parseInt(m[1], 10);
                    var min = m[2] ? parseInt(m[2], 10) : 0;
                    if (maj > maxMaj) {
                        maxMaj = maj;
                        maxMin = min;
                    } else if (maj === maxMaj && min > maxMin) {
                        maxMin = min;
                    }
                }
            }
        }
        if (maxMaj === 0) {
            return formatSpecVersion(1, 1, mode, fmt);
        }
        if (mode === "minor") {
            return formatSpecVersion(maxMaj, maxMin + 1, "minor", fmt);
        }
        return formatSpecVersion(maxMaj + 1, 0, "major", fmt);
    }

    function getNextDateSeqInDir(dirPath, dateStr, seqDigits) {
        var sd = seqDigits || 2;
        var escD = escapeRegexGlobal(dateStr);
        var folder = new Folder(normalizePath(dirPath));
        var maxSeq = 0;
        if (folder.exists) {
            var files = folder.getFiles();
            var re = new RegExp(escD + "[_-](\\d{2,4})(?:[_-]|$|\\.)");
            for (var i = 0; i < files.length; i++) {
                var nm = decodeURI(files[i].name);
                var m = nm.match(re);
                if (m) {
                    var n = parseInt(m[1], 10);
                    if (n > maxSeq) maxSeq = n;
                }
            }
        }
        return padNum(maxSeq + 1, sd);
    }

    function getCompResTag(comp, fallback) {
        if (!comp) return fallback || "1080p";
        if (comp.width === 3840 && comp.height === 2160) return "4K";
        if (comp.width === 1920 && comp.height === 1080) return "1080p";
        if (comp.width === 1280 && comp.height === 720) return "720p";
        return comp.width + "x" + comp.height;
    }

    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel)
            ? thisObj
            : new Window("palette", "项目规范助手", undefined, { resizeable: true });

        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.spacing = 6;
        win.margins = 6;

        // Compact top bar with visible project selector + source status
        var rowTop = win.add("group");
        rowTop.orientation = "row";
        rowTop.alignment = ["fill", "top"];
        rowTop.maximumSize.height = 26;
        rowTop.spacing = 4;
        rowTop.alignChildren = ["fill", "center"];
        rowTop.add("statictext", undefined, "项目:").preferredSize.width = 32;
        var ddProj = rowTop.add("dropdownlist", undefined, []);
        ddProj.preferredSize.width = 90;
        ddProj.alignment = ["fill", "center"];
        var btnRefresh = rowTop.add("button", undefined, "刷新");
        btnRefresh.preferredSize = [38, 22];
        btnRefresh.alignment = ["right", "center"];
        var btnTopNewProj = rowTop.add("button", undefined, "新建");
        btnTopNewProj.preferredSize = [38, 22];
        btnTopNewProj.alignment = ["right", "center"];
        btnTopNewProj.helpTip = "打开桌面端《项目规范助手》新建或管理项目";

        var rowBadge = win.add("group");
        rowBadge.orientation = "row";
        rowBadge.alignment = ["fill", "top"];
        rowBadge.maximumSize.height = 22;
        rowBadge.spacing = 4;
        rowBadge.alignChildren = ["fill", "center"];
        var txtProjBadge = rowBadge.add("statictext", undefined, "来源：检测中...");
        txtProjBadge.preferredSize.width = 110;
        txtProjBadge.alignment = ["fill", "center"];
        var btnSetGlobal = rowBadge.add("button", undefined, "设为全局");
        btnSetGlobal.preferredSize = [58, 20];
        btnSetGlobal.alignment = ["right", "center"];
        btnSetGlobal.helpTip = "把当前下拉选中的项目设为全局激活项目（其他软件和桌面端也会同步默认用它）";

        var tabs = win.add("tabbedpanel");
        tabs.alignment = ["fill", "fill"];
        tabs.alignChildren = ["fill", "top"];

        // === Tab 0: Save & Render ===
        var tabMain = tabs.add("tab", undefined, "保存与输出");
        tabMain.orientation = "column";
        tabMain.alignChildren = ["fill", "top"];
        tabMain.spacing = 12;
        tabMain.margins = 10;

        var grpSave = tabMain.add("panel", undefined, "工程保存");
        grpSave.orientation = "column";
        grpSave.alignChildren = ["fill", "top"];
        grpSave.spacing = 4;
        grpSave.margins = 8;

        // 规范里给这条 AE 规则起的名字（不是代码里写死的「模块名」）
        var txtSaveRuleInfo = grpSave.add("statictext", undefined, "");
        txtSaveRuleInfo.alignment = ["fill", "top"];

        var rowPick = grpSave.add("group");
        rowPick.orientation = "row";
        rowPick.alignChildren = ["fill", "center"];
        var lblPick = rowPick.add("statictext", undefined, "存到:");
        lblPick.preferredSize.width = 50;
        var ddSaveTarget = rowPick.add("dropdownlist", undefined, []);
        ddSaveTarget.alignment = ["fill", "center"];
        ddSaveTarget.helpTip = "规范里有多条 AE 工程规则时，在这里选存到哪一类";

        var rowMod = grpSave.add("group");
        rowMod.orientation = "row";
        rowMod.alignChildren = ["fill", "center"];
        var lblModule = rowMod.add("statictext", undefined, "模块名:");
        lblModule.preferredSize.width = 50;
        var etModule = rowMod.add("edittext", undefined, "");
        etModule.preferredSize.width = 110;
        etModule.alignment = ["fill", "center"];
        var btnDetectMod = rowMod.add("button", undefined, "读名");
        btnDetectMod.preferredSize = [46, 20];

        var rowSaveBtns1 = grpSave.add("group");
        rowSaveBtns1.orientation = "row";
        rowSaveBtns1.alignChildren = ["fill", "center"];
        var btnSaveMinor = rowSaveBtns1.add("button", undefined, "存小版(+0.1)");
        var btnSaveMajor = rowSaveBtns1.add("button", undefined, "存正式(V+1)");

        var rowSaveBtns2 = grpSave.add("group");
        rowSaveBtns2.orientation = "row";
        rowSaveBtns2.alignChildren = ["fill", "center"];
        var btnSaveVF = rowSaveBtns2.add("button", undefined, "存终版(VF)");
        var btnSaveDraft = rowSaveBtns2.add("button", undefined, "存测试草稿");

        // 存之前就能看见文件会落在哪，不用猜规范写成什么样
        var txtSavePreview = grpSave.add("statictext", undefined, "", { multiline: true });
        txtSavePreview.preferredSize.height = 26;
        txtSavePreview.alignment = ["fill", "top"];

        var txtSaveEmpty = grpSave.add("statictext", undefined, "", { multiline: true });
        txtSaveEmpty.alignment = ["fill", "top"];
        txtSaveEmpty.visible = false;

        var btnSaveEmptyHelp = grpSave.add("button", undefined, "打开桌面端，补一条 AE 工程规则");
        btnSaveEmptyHelp.visible = false;

        var grpRender = tabMain.add("panel", undefined, "输出");
        grpRender.orientation = "column";
        grpRender.alignChildren = ["fill", "top"];
        grpRender.spacing = 4;
        grpRender.margins = 8;

        var txtOutRuleInfo = grpRender.add("statictext", undefined, "");
        txtOutRuleInfo.alignment = ["fill", "top"];

        var rowRenName = grpRender.add("group");
        rowRenName.orientation = "row";
        rowRenName.alignChildren = ["fill", "center"];
        rowRenName.add("statictext", undefined, "渲染名:").preferredSize.width = 46;
        var etRenderName = rowRenName.add("edittext", undefined, "");
        etRenderName.preferredSize.width = 110;
        etRenderName.alignment = ["fill", "center"];
        var btnGrabComp = rowRenName.add("button", undefined, "抓当前");
        btnGrabComp.preferredSize = [52, 20];

        var rowRenOpt = grpRender.add("group");
        rowRenOpt.orientation = "row";
        rowRenOpt.alignChildren = ["left", "center"];
        var chkAutoGrab = rowRenOpt.add("checkbox", undefined, "跟随当前合成");
        chkAutoGrab.value = true;
        rowRenOpt.add("statictext", undefined, "审片:");
        var etReviewVer = rowRenOpt.add("edittext", undefined, "V02");
        etReviewVer.preferredSize.width = 40;

        var pnlOutBtns = grpRender.add("group");
        pnlOutBtns.orientation = "column";
        pnlOutBtns.alignChildren = ["fill", "top"];
        pnlOutBtns.spacing = 4;
        pnlOutBtns.margins = 0;

        var txtOutEmpty = grpRender.add("statictext", undefined, "", { multiline: true });
        txtOutEmpty.alignment = ["fill", "top"];
        txtOutEmpty.visible = false;

        var grpCurNote = tabMain.add("panel", undefined, "当前工程标记与备忘（支持多行 1/2/3 分点）");
        grpCurNote.orientation = "column";
        grpCurNote.alignChildren = ["fill", "top"];
        grpCurNote.spacing = 4;
        grpCurNote.margins = 8;

        var rowCurNote1 = grpCurNote.add("group");
        rowCurNote1.orientation = "row";
        rowCurNote1.alignChildren = ["fill", "center"];
        var ddCurStar = rowCurNote1.add("dropdownlist", undefined, ["普通", "★主工程", "☆重点", "测试"]);
        ddCurStar.selection = 0;
        ddCurStar.preferredSize.width = 82;
        ddCurStar.alignment = ["left", "center"];
        var btnPopupCurNote = rowCurNote1.add("button", undefined, "大窗编辑");
        btnPopupCurNote.preferredSize = [64, 22];
        btnPopupCurNote.alignment = ["right", "center"];
        btnPopupCurNote.helpTip = "打开可随意拖拉边角调整大小的窗口来编辑长备注";
        var btnSaveCurNote = rowCurNote1.add("button", undefined, "存备忘");
        btnSaveCurNote.preferredSize = [56, 22];
        btnSaveCurNote.alignment = ["right", "center"];

        function openNotePopupDialog(title, initialText, onConfirm) {
            var dlg = new Window("dialog", title, undefined, { resizeable: true });
            dlg.orientation = "column";
            dlg.alignChildren = ["fill", "fill"];
            dlg.margins = 10;
            dlg.spacing = 8;
            dlg.preferredSize = [460, 320];

            var et = dlg.add("edittext", undefined, initialText || "", { multiline: true, wantReturn: true });
            et.alignment = ["fill", "fill"];
            et.minimumSize = [260, 160];

            var rowBtns = dlg.add("group");
            rowBtns.orientation = "row";
            rowBtns.alignment = ["right", "bottom"];
            var btnOk = rowBtns.add("button", undefined, "保存备注");
            var btnCancel = rowBtns.add("button", undefined, "取消");
            btnOk.onClick = function () {
                if (onConfirm) onConfirm(et.text);
                dlg.close(1);
            };
            btnCancel.onClick = function () { dlg.close(0); };
            dlg.onResizing = dlg.onResize = function () { this.layout.resize(); };
            dlg.layout.layout(true);
            dlg.center();
            dlg.show();
        }

        var etCurNote = grpCurNote.add("edittext", undefined, "", { multiline: true, wantReturn: true });
        etCurNote.preferredSize.height = 92;

        var txtStatus = tabMain.add("statictext", undefined, "就绪", { multiline: true });
        txtStatus.preferredSize.height = 30;

        // === Tab 1: View & Edit All AE Files inside AE ===
        var tabView = tabs.add("tab", undefined, "查看工程");
        tabView.orientation = "column";
        tabView.alignChildren = ["fill", "top"];
        tabView.spacing = 5;
        tabView.margins = 8;

        var rowSearch = tabView.add("group");
        rowSearch.orientation = "row";
        rowSearch.alignment = ["fill", "top"];
        rowSearch.spacing = 4;
        rowSearch.alignChildren = ["fill", "center"];
        var etSearch = rowSearch.add("edittext", undefined, "");
        etSearch.preferredSize.width = 80;
        etSearch.alignment = ["fill", "center"];
        etSearch.helpTip = "输入关键词筛选工程名或备注";
        var ddFilter = rowSearch.add("dropdownlist", undefined, ["全部", "★主工程", "☆重点", "测试"]);
        ddFilter.selection = 0;
        ddFilter.preferredSize.width = 72;
        var chkFullName = rowSearch.add("checkbox", undefined, "全名");
        chkFullName.value = false;
        chkFullName.alignment = ["right", "center"];
        chkFullName.helpTip = "勾选后在列表里显示带项目前缀与后缀的完整文件名";

        var lstFiles = tabView.add("listbox", undefined, undefined, {
            numberOfColumns: 4,
            showHeaders: true,
            columnTitles: ["  标记", "文件名", "修改时间", "备注"],
            columnWidths: [54, 128, 82, 165],
            multiselect: false
        });
        lstFiles.preferredSize.height = 220;
        lstFiles.minimumSize.height = 150;
        lstFiles.alignment = ["fill", "fill"];

        var txtListSelInfo = tabView.add("statictext", undefined, "未选中工程");
        txtListSelInfo.alignment = ["fill", "top"];

        var rowListStar = tabView.add("group");
        rowListStar.orientation = "row";
        rowListStar.alignment = ["fill", "top"];
        rowListStar.alignChildren = ["fill", "center"];
        rowListStar.add("statictext", undefined, "标记:").preferredSize.width = 34;
        var ddListStar = rowListStar.add("dropdownlist", undefined, ["普通", "★主工程", "☆重点", "测试"]);
        ddListStar.selection = 0;
        ddListStar.alignment = ["fill", "center"];
        var btnPopupListNote = rowListStar.add("button", undefined, "大窗编辑");
        btnPopupListNote.preferredSize = [64, 20];
        btnPopupListNote.alignment = ["right", "center"];
        btnPopupListNote.helpTip = "打开可拖拉边角调大小的窗口来编辑长备注";

        var etListNote = tabView.add("edittext", undefined, "", { multiline: true, wantReturn: true });
        etListNote.preferredSize.height = 72;
        etListNote.minimumSize.height = 54;
        etListNote.alignment = ["fill", "top"];

        var rowListBtns = tabView.add("group");
        rowListBtns.orientation = "row";
        rowListBtns.alignment = ["fill", "top"];
        var btnSaveListNote = rowListBtns.add("button", undefined, "保存标记与备注");
        var btnOpenListFile = rowListBtns.add("button", undefined, "打开");
        btnOpenListFile.preferredSize.width = 50;

        // === Tab 2: Project & Author Settings ===
        var tabCfg = tabs.add("tab", undefined, "项目设置");
        tabCfg.orientation = "column";
        tabCfg.alignChildren = ["fill", "top"];
        tabCfg.spacing = 6;
        tabCfg.margins = 8;

        var rowPrefix = tabCfg.add("group");
        rowPrefix.orientation = "row";
        rowPrefix.alignChildren = ["fill", "center"];
        rowPrefix.add("statictext", undefined, "前缀:").preferredSize.width = 36;
        var etPrefix = rowPrefix.add("edittext", undefined, "");
        etPrefix.alignment = ["fill", "center"];

        var rowAuthor = tabCfg.add("group");
        rowAuthor.orientation = "row";
        rowAuthor.alignChildren = ["fill", "center"];
        rowAuthor.add("statictext", undefined, "署名:").preferredSize.width = 36;
        var etAuthor = rowAuthor.add("edittext", undefined, "");
        etAuthor.alignment = ["fill", "center"];
        var btnSaveAuthor = rowAuthor.add("button", undefined, "保存");
        btnSaveAuthor.preferredSize = [48, 22];

        var btnOpenDesktop = tabCfg.add("button", undefined, "打开桌面端《项目规范助手》");

        var txtBuildInfo = tabCfg.add("statictext", undefined, "面板版本：" + PANEL_BUILD, { multiline: true });
        txtBuildInfo.alignment = ["fill", "top"];
        txtBuildInfo.helpTip = "这个时间来自脚本文件本身。如果它比仓库里的旧，说明 AE 加载的是 ScriptUI Panels 里的旧副本，"
            + "需要同步一次（桌面端黄色提示条 -> 一键同步，或运行 build/sync_panel.ps1）";

        tabs.selection = tabMain;

        // State
        var projects = [];
        var aeListRows = [];
        var lastRuleSig = "";
        var selectedSaveIdx = 0;
        var cachedRules = null;
        var lastAutoModule = "";

        // 规则换了，就把「模块名」输入框切到这条规则自己的默认内容；
        // 用户手改过的值不动（只有输入框为空、或还停在上一条的默认值时才会被替换）
        function applySaveRuleToForm(rule, rules) {
            if (!rule) return;
            lblModule.text = ((rule.contentLabel ? String(rule.contentLabel) : "模块名")) + ":";
            var dc = rule.defaultContent ? String(rule.defaultContent) : "";
            if (dc && (!trimStr(etModule.text) || etModule.text === lastAutoModule)) {
                etModule.text = dc;
                lastAutoModule = dc;
            }
            txtSavePreview.text = previewSavePath(rule, rules);
        }

        function bindOutButton(btn, ruleObj) {
            btn.onClick = function () { queueRenderRule(ruleObj); };
        }

        function currentSaveRule(rules) {
            var plan = resolveAePanelPlan(rules);
            if (plan.saveRules.length === 0) return null;
            if (selectedSaveIdx < 0 || selectedSaveIdx >= plan.saveRules.length) selectedSaveIdx = 0;
            return plan.saveRules[selectedSaveIdx];
        }

        // 把「会存成什么名字、落在哪个目录」直接摆出来，不让人去猜规范写了什么
        function previewSavePath(rule, rules) {
            if (!rule) return "";
            rules = rules || loadSpecRules();
            var fmt = rules.formats || {};
            var cleanSep = (fmt.cleanEmptySeparators !== false);
            var seqDigits = parseInt(fmt.seqDigits || 2, 10);
            var prefix = sanitizeName(etPrefix.text) || "项目";
            var mod = sanitizeName(etModule.text) || sanitizeName(rule.defaultContent || "") || "模块名";
            var vars = {
                P: prefix,
                O: mod,
                V: formatSpecVersion(1, 0, "major", fmt),
                D: formatSpecDate(fmt),
                A: "署名",
                R: "1080p",
                SEQ: padNum(1, seqDigits)
            };
            var dir = expandSpecTemplate(normalizePath(rule.dir || "").replace(/^\/+/, ""), vars, cleanSep);
            var tpl = rule.template || "{O}";
            var ext = rule.defaultExt ? String(rule.defaultExt) : ".aep";
            return "→ " + toWinSlash(dir) + "\\" + expandSpecTemplate(tpl, vars, cleanSep) + ext;
        }

        function rebuildRuleDrivenUI() {
            var rules = loadSpecRules();
            var fmt = rules.formats || {};
            var finalTag = fmt.finalTag || "VF";
            var plan = resolveAePanelPlan(rules);
            var i, r;

            btnSaveVF.text = "存终版(" + finalTag + ")";

            var sigParts = [
                finalTag,
                plan.source,
                plan.hasSave ? "1" : "0",
                plan.inferredSave ? "i" : "e",
                plan.hasOutput ? "1" : "0",
                plan.inferredOutput ? "i" : "e"
            ];
            for (i = 0; i < plan.saveRules.length; i++) {
                r = plan.saveRules[i];
                sigParts.push("S" + [r.key || "", r.label || "", r.dir || "", r.template || "", r.defaultExt || "", r.defaultContent || "", r.contentLabel || "", r.draftDir || "", r.draftTemplate || ""].join("~"));
            }
            for (i = 0; i < plan.outputRules.length; i++) {
                r = plan.outputRules[i];
                sigParts.push("O" + [r.key || "", r.label || "", r.dir || "", r.template || "", r.defaultExt || ""].join("~"));
            }
            var sig = sigParts.join("|");
            var changed = (sig !== lastRuleSig);
            lastRuleSig = sig;

            if (changed) {
                // ---------- 保存区 ----------
                var hasSave = plan.hasSave;
                txtSaveRuleInfo.visible = hasSave;
                rowPick.visible = false;
                rowMod.visible = hasSave;
                rowSaveBtns1.visible = hasSave;
                rowSaveBtns2.visible = hasSave;
                txtSavePreview.visible = hasSave;
                txtSaveEmpty.visible = !hasSave;
                btnSaveEmptyHelp.visible = !hasSave;

                if (!hasSave) {
                    txtSaveEmpty.text = (plan.source === "builtin")
                        ? "没读到 rules.json，现在用的是内置示例规范，所以没有你的 AE 规则。\n先运行一次桌面端《项目规范助手》生成规范，这块才会跟着你的目录走。"
                        : "你的规范里没有「AE 工程文件」这一类，所以这里不给保存按钮。\n不会偷偷往别的目录存。让 AI 或桌面端补一条带 ae_save 的规则，这里会自己长出来。";
                } else {
                    var cur = plan.saveRules[selectedSaveIdx >= plan.saveRules.length ? 0 : selectedSaveIdx];
                    ddSaveTarget.removeAll();
                    for (i = 0; i < plan.saveRules.length; i++) {
                        ddSaveTarget.add("item", plan.saveRules[i].label || plan.saveRules[i].key || ("规则 " + (i + 1)));
                    }
                    if (selectedSaveIdx >= plan.saveRules.length) selectedSaveIdx = 0;
                    ddSaveTarget.selection = selectedSaveIdx;
                    rowPick.visible = (plan.saveRules.length > 1);

                    if (plan.saveRules.length > 1) {
                        txtSaveRuleInfo.text = "这个规范里有 " + plan.saveRules.length + " 类 AE 工程，选一类存：";
                    } else {
                        txtSaveRuleInfo.text = "规范：" + (cur.label || cur.key || "") + (plan.inferredSave ? "（按 .aep 推断，规范里没标 ae_save）" : "");
                    }

                    applySaveRuleToForm(cur, rules);

                    // 草稿目录也是规范里的一项，没写就没有这个按钮，不再替它编一个 00_测试草稿
                    btnSaveDraft.visible = !!(cur.draftDir || cur.draftTemplate);
                }

                // ---------- 输出区 ----------
                while (pnlOutBtns.children.length > 0) {
                    pnlOutBtns.remove(0);
                }
                var curRow = null;
                for (i = 0; i < plan.outputRules.length; i++) {
                    r = plan.outputRules[i];
                    if (i % 2 === 0) {
                        curRow = pnlOutBtns.add("group");
                        curRow.orientation = "row";
                        curRow.alignChildren = ["fill", "center"];
                    }
                    var b = curRow.add("button", undefined, r.label || r.key || "输出");
                    b.helpTip = toWinSlash(r.dir || "") + "  ·  " + (r.template || "") + (r.defaultExt || "");
                    bindOutButton(b, r);
                }
                txtOutEmpty.visible = !plan.hasOutput;
                txtOutRuleInfo.visible = plan.hasOutput;
                if (!plan.hasOutput) {
                    txtOutEmpty.text = (plan.source === "builtin")
                        ? "内置示例规范里的输出规则没读到。"
                        : "你的规范里没有「AE 输出」这一类文件，所以这里没有输出按钮。\n补一条带 ae_output 的规则，或者给输出规则写上 .mp4 / .mov 扩展名，按钮就会出现。";
                } else {
                    txtOutRuleInfo.text = "规范：" + plan.outputRules.length + " 类输出" + (plan.inferredOutput ? "（按扩展名推断，规范里没标 ae_output）" : "");
                }
            }

            if (plan.hasSave) {
                txtSavePreview.text = previewSavePath(currentSaveRule(rules), rules);
            }

            cachedRules = rules;
            try { win.layout.layout(true); } catch (eLay) {}
        }

        ddSaveTarget.onChange = function () {
            selectedSaveIdx = ddSaveTarget.selection ? ddSaveTarget.selection.index : 0;
            var rules = cachedRules || loadSpecRules();
            applySaveRuleToForm(currentSaveRule(rules), rules);
        };

        etModule.onChanging = function () {
            var rules = cachedRules || loadSpecRules();
            txtSavePreview.text = previewSavePath(currentSaveRule(rules), rules);
        };

        function starToIdx(star) {
            if (star === "main") return 1;
            if (star === "key") return 2;
            if (star === "test") return 3;
            return 0;
        }

        function idxToStar(idx) {
            if (idx === 1) return "main";
            if (idx === 2) return "key";
            if (idx === 3) return "test";
            return "";
        }

        function escapeRegex(str) {
            return String(str || "").replace(/([.*+?^${}()|\[\]\\\/])/g, "\\$1");
        }

        function formatAeDisplayName(fileName, projPrefix, showFull) {
            if (showFull || !fileName) return fileName;
            var base = String(fileName).replace(/\.aep$/i, "");
            if (projPrefix) {
                var rePref = new RegExp("^" + escapeRegex(projPrefix) + "_AE_", "i");
                var stripped = base.replace(rePref, "");
                if (stripped !== base) return stripped;
                var rePref2 = new RegExp("^" + escapeRegex(projPrefix) + "_", "i");
                var stripped2 = base.replace(rePref2, "");
                if (stripped2 !== base) return stripped2;
            }
            return base.replace(/^[^_]+_AE_/i, "");
        }

        function getSelectedProject() {
            if (!ddProj.selection || ddProj.selection.index <= 0) return null;
            return projects[ddProj.selection.index - 1];
        }

        function refreshListUI(keepRel) {
            lstFiles.removeAll();
            aeListRows = [];
            var p = getSelectedProject();
            if (!p) {
                ddListStar.selection = 0;
                etListNote.text = "";
                return;
            }
            var kw = trimStr(etSearch.text).toLowerCase();
            var fIdx = ddFilter.selection ? ddFilter.selection.index : 0;
            var allRows = scanAeFiles(p.path);
            var curRel = (app.project && app.project.file) ? getRelPathInProject(p.path, app.project.file.fsName) : "";
            var targetRel = (keepRel || curRel).toLowerCase();
            var selIdx = -1;

            for (var i = 0; i < allRows.length; i++) {
                var r = allRows[i];
                if (fIdx === 1 && r.star !== "main") continue;
                if (fIdx === 2 && r.star !== "key") continue;
                if (fIdx === 3 && !(r.star === "test" || r.isDraft)) continue;
                if (kw) {
                    var hay = (r.fileName + " " + r.note + " " + r.relPath).toLowerCase();
                    if (hay.indexOf(kw) === -1) continue;
                }
                var colTag = r.star === "main" ? "  ★主" : (r.star === "key" ? "  ☆重" : ((r.star === "test" || r.isDraft) ? "  测试" : "  -"));
                var dispName = formatAeDisplayName(r.fileName, p.prefix, chkFullName.value);
                var li = lstFiles.add("item", colTag);
                li.subItems[0].text = dispName;
                li.subItems[1].text = r.mtimeShort || "";
                li.subItems[2].text = trimStr(String(r.note || "").replace(/[\r\n]+/g, "  "));
                if (targetRel && r.relPath.toLowerCase() === targetRel) {
                    selIdx = aeListRows.length;
                }
                aeListRows.push(r);
            }
            if (aeListRows.length > 0) {
                lstFiles.selection = selIdx >= 0 ? selIdx : 0;
                var activeItem = aeListRows[lstFiles.selection.index];
                txtListSelInfo.text = "已选：" + activeItem.fileName + (activeItem.mtimeFull ? ("  (" + activeItem.mtimeFull + ")") : "");
                ddListStar.selection = starToIdx(activeItem.star);
                etListNote.text = activeItem.note || "";
            } else {
                txtListSelInfo.text = "未选中工程";
                ddListStar.selection = 0;
                etListNote.text = "";
            }
        }

        function refreshBookmarksUI() {
            var p = getSelectedProject();
            if (!p || !app.project || !app.project.file) {
                ddCurStar.selection = 0;
                etCurNote.text = "";
                return;
            }
            var notes = loadProjectNotes(p.path);
            var curRel = getRelPathInProject(p.path, app.project.file.fsName).toLowerCase();
            var curMatch = null;
            for (var i = 0; i < notes.items.length; i++) {
                var it = notes.items[i];
                if (toWinSlash(it.relPath).replace(/^\\+/, "").toLowerCase() === curRel) {
                    curMatch = it;
                    break;
                }
            }
            if (curMatch) {
                ddCurStar.selection = starToIdx(curMatch.star);
                etCurNote.text = curMatch.note || "";
                if (curMatch.star || curMatch.note) {
                    var lbl = curMatch.star === "main" ? "★主工程" : (curMatch.star === "key" ? "☆重点" : (curMatch.star === "test" ? "测试" : "已备注"));
                    var noteOneLine = trimStr(String(curMatch.note || "").replace(/[\r\n]+/g, "  "));
                    txtStatus.text = "当前[" + lbl + "]" + (noteOneLine ? (" | " + noteOneLine) : "");
                }
            } else {
                ddCurStar.selection = 0;
                etCurNote.text = "";
            }
        }

        function refreshState() {
            rebuildRuleDrivenUI();
            var cfg = loadGlobalConfig();
            projects = listManagedProjects(cfg);
            ddProj.removeAll();
            ddProj.add("item", "（请选择项目...）");

            var detectedPath = findProjectFromCurrentAep();
            var targetPath = detectedPath || cfg.lastProjectPath || "";
            var selIdx = 0;

            for (var i = 0; i < projects.length; i++) {
                ddProj.add("item", projects[i].name);
                if (targetPath && normalizePath(projects[i].path).toLowerCase() === normalizePath(targetPath).toLowerCase()) {
                    selIdx = i + 1;
                }
            }
            ddProj.selection = selIdx;
            if (selIdx > 0) {
                var activeProj = projects[selIdx - 1];
                etPrefix.text = activeProj.prefix;
                if (detectedPath) {
                    txtProjBadge.text = "来源：本工程所属项目（已识别）";
                } else {
                    txtProjBadge.text = "来源：桌面端全局激活项目（新工程请核对）";
                }
            } else {
                etPrefix.text = "";
                txtProjBadge.text = projects.length > 0
                    ? "无全局激活项目：请先在上方选项目或点【新建】"
                    : "未找到项目，请点右侧【新建】创建或关联项目";
            }
            etAuthor.text = cfg.defaultAuthor || "";

            var parsedMod = parseModuleFromCurrentAep();
            if (parsedMod) etModule.text = parsedMod;

            if (chkAutoGrab.value && app.project && app.project.activeItem instanceof CompItem) {
                etRenderName.text = app.project.activeItem.name;
            }
            txtStatus.text = selIdx > 0
                ? ("就绪：" + projects[selIdx - 1].name)
                : (projects.length > 0 ? "当前未选定项目（请在顶部下拉选择）" : "未找到项目，请先用桌面【项目规范助手】建项");
            refreshBookmarksUI();
            refreshListUI("");
        }

        lstFiles.onChange = function () {
            if (!lstFiles.selection || aeListRows.length === 0) return;
            var item = aeListRows[lstFiles.selection.index];
            if (!item) return;
            txtListSelInfo.text = "已选：" + item.fileName + (item.mtimeFull ? ("  (" + item.mtimeFull + ")") : "");
            ddListStar.selection = starToIdx(item.star);
            etListNote.text = item.note || "";
        };

        etSearch.onChanging = function () { refreshListUI(""); };
        ddFilter.onChange = function () { refreshListUI(""); };
        chkFullName.onClick = function () { refreshListUI(""); };

        btnSaveListNote.onClick = function () {
            var p = getSelectedProject();
            if (!p || !lstFiles.selection || aeListRows.length === 0) {
                alert("请先在列表里选中一个 AE 工程。");
                return;
            }
            var item = aeListRows[lstFiles.selection.index];
            var sIdx = ddListStar.selection ? ddListStar.selection.index : 0;
            var sVal = idxToStar(sIdx);
            var nVal = trimStr(etListNote.text);
            try {
                upsertProjectNote(p.path, item.relPath, "AE", sVal, nVal);
                refreshBookmarksUI();
                refreshListUI(item.relPath);
                txtStatus.text = "已存备忘：" + item.fileName;
            } catch (e) {
                alert(e.message);
            }
        };

        function confirmAndOpenListItem(item) {
            if (!item) return;
            var targetFile = new File(item.fsName);
            if (!targetFile.exists) {
                alert("找不到文件：\n" + targetFile.fsName);
                return;
            }
            var timeLine = item.mtimeFull ? ("\n修改时间：" + item.mtimeFull) : "";
            if (!confirm(
                "即将打开 AE 工程：\n文件名：" + item.fileName + timeLine + "\n\n" +
                "确认打开此工程吗？（若当前工程有未保存改动请先保存）"
            )) {
                return;
            }
            app.open(targetFile);
            refreshState();
        }

        btnOpenListFile.onClick = function () {
            if (!lstFiles.selection || aeListRows.length === 0) {
                alert("请先在列表里选中一个 AE 工程。");
                return;
            }
            confirmAndOpenListItem(aeListRows[lstFiles.selection.index]);
        };

        lstFiles.onDoubleClick = function () {
            if (!lstFiles.selection || aeListRows.length === 0) return;
            confirmAndOpenListItem(aeListRows[lstFiles.selection.index]);
        };

        btnPopupListNote.onClick = function () {
            if (!lstFiles.selection || aeListRows.length === 0) {
                alert("请先在列表里选中一个 AE 工程。");
                return;
            }
            var item = aeListRows[lstFiles.selection.index];
            openNotePopupDialog("编辑备注 - " + item.fileName, etListNote.text, function (newTxt) {
                etListNote.text = newTxt;
                btnSaveListNote.onClick();
            });
        };

        btnPopupCurNote.onClick = function () {
            var fn = (app.project && app.project.file) ? decodeURI(app.project.file.name) : "当前工程";
            openNotePopupDialog("编辑备注 - " + fn, etCurNote.text, function (newTxt) {
                etCurNote.text = newTxt;
                if (getSelectedProject() && app.project && app.project.file) {
                    btnSaveCurNote.onClick();
                }
            });
        };

        btnSaveCurNote.onClick = function () {
            var p = getSelectedProject();
            if (!p || !app.project || !app.project.file) {
                alert("请先保存当前 AE 工程，再保存备忘。");
                return;
            }
            var rel = getRelPathInProject(p.path, app.project.file.fsName);
            var starIdx = ddCurStar.selection ? ddCurStar.selection.index : 0;
            var starVal = idxToStar(starIdx);
            var noteVal = trimStr(etCurNote.text);
            try {
                upsertProjectNote(p.path, rel, "AE", starVal, noteVal);
                refreshBookmarksUI();
                refreshListUI(rel);
                txtStatus.text = "已存备忘：" + decodeURI(app.project.file.name);
            } catch (e) {
                alert(e.message);
            }
        };

        function openDesktopTool() {
            var root = resolveToolRoot();
            if (!root) {
                alert("未定位到 ProjectSpecTool 工具目录。\n请先手动运行一次《项目规范助手.exe》或执行一键安装脚本以登记目录位置。");
                return;
            }
            var exeFile = new File(root + "/项目规范助手.exe");
            if (exeFile.exists) {
                exeFile.execute();
                return;
            }
            var batFile = new File(root + "/启动项目规范助手.bat");
            if (batFile.exists) {
                batFile.execute();
            } else {
                alert("找不到桌面助手启动文件：" + toWinSlash(root + "/项目规范助手.exe"));
            }
        }

        btnSetGlobal.onClick = function () {
            var p = getSelectedProject();
            if (!p) {
                alert("请先在顶部下拉框选择一个项目。");
                return;
            }
            try {
                var cfg = loadGlobalConfig();
                cfg.lastProjectPath = p.path;
                saveGlobalConfig(cfg);
                txtProjBadge.text = "来源：已设为全局激活项目";
                txtStatus.text = "已将【" + p.name + "】设为全局激活项目";
            } catch (e) {
                alert(e.message);
            }
        };

        btnOpenDesktop.onClick = openDesktopTool;
        btnTopNewProj.onClick = openDesktopTool;
        btnSaveEmptyHelp.onClick = openDesktopTool;

        ddProj.onChange = function () {
            var p = getSelectedProject();
            if (p) {
                etPrefix.text = p.prefix;
                var detected = findProjectFromCurrentAep();
                if (detected && normalizePath(detected).toLowerCase() === normalizePath(p.path).toLowerCase()) {
                    txtProjBadge.text = "来源：本工程所属项目（已识别）";
                } else {
                    txtProjBadge.text = "来源：仅当前 AE 面板切换（不影响其他软件）";
                }
                refreshBookmarksUI();
                refreshListUI("");
                txtStatus.text = "当前 AE 项目：" + p.name;
            } else {
                etPrefix.text = "";
                txtProjBadge.text = "未选定项目：请在上方下拉选择或点【新建】";
                refreshBookmarksUI();
                refreshListUI("");
                txtStatus.text = "当前未选定项目";
            }
        };

        btnRefresh.onClick = refreshState;

        btnSaveAuthor.onClick = function () {
            try {
                var cfg = loadGlobalConfig();
                cfg.defaultAuthor = trimStr(etAuthor.text);
                saveGlobalConfig(cfg);
                txtStatus.text = "已保存默认署名：" + cfg.defaultAuthor;
            } catch (e) {
                alert(e.message);
            }
        };

        btnDetectMod.onClick = function () {
            var parsed = parseModuleFromCurrentAep();
            if (parsed) {
                etModule.text = parsed;
            } else {
                alert("当前工程尚未保存或未能识别模块名，请直接输入。");
            }
        };

        btnGrabComp.onClick = function () {
            if (app.project && app.project.activeItem instanceof CompItem) {
                etRenderName.text = app.project.activeItem.name;
            } else {
                alert("请先在项目面板或时间线中激活一个合成(Comp)。");
            }
        };

        function confirmTargetProject(p, actionLabel, targetPath) {
            var curDetected = findProjectFromCurrentAep();
            if (curDetected && normalizePath(curDetected).toLowerCase() === normalizePath(p.path).toLowerCase()) {
                return true;
            }
            return confirm(
                "当前工程尚未保存（或不在所选项目文件夹内）。\n\n" +
                "即将按项目【" + p.name + "】" + actionLabel + "到：\n" + targetPath + "\n\n" +
                "确认保存/归入这个项目吗？\n" +
                "（如果是新项目，请点“否”，先在顶部下拉切换项目，或点【新建】在桌面端创建新项目）"
            );
        }

        function saveAep(mode) {
            var p = getSelectedProject();
            if (!p) {
                alert("请先在上方选择一个项目！");
                return;
            }
            var prefix = sanitizeName(etPrefix.text) || "项目";
            var mod = sanitizeName(etModule.text) || "";
            var cfg;
            try {
                cfg = loadGlobalConfig();
            } catch (e) {
                alert(e.message);
                return;
            }
            var authorEnabled = (!cfg || cfg.enableAuthor !== false);
            var author = authorEnabled ? (sanitizeName(etAuthor.text) || "未署名") : "";

            if (authorEnabled && trimStr(etAuthor.text) && trimStr(etAuthor.text) !== (cfg.defaultAuthor || "")) {
                try {
                    cfg.defaultAuthor = trimStr(etAuthor.text);
                    saveGlobalConfig(cfg);
                } catch (eSave) {}
            }

            var rules = loadSpecRules();
            var fmt = rules.formats || {};
            var cleanSep = (fmt.cleanEmptySeparators !== false);
            var seqDigits = parseInt(fmt.seqDigits || 2, 10);
            var aeRule = currentSaveRule(rules);
            if (!aeRule) {
                alert("你的规范里没有「AE 工程文件」这一类，所以没有地方可存。\n\n"
                    + "请让 AI 或桌面端补一条 targetApps 含 ae_save 的命名规则（要有 dir 和 template），"
                    + "再回到这个面板。\n\n"
                    + "这里不会替你存到内置的 03_AE合成工程。");
                return;
            }
            if (!aeRule.dir) {
                alert("规范里这条 AE 规则没写目录（dir）：\n\n" + (aeRule.label || aeRule.key || "")
                    + "\n\n补上目录后再存。");
                return;
            }
            if (mode !== "draft" && !aeRule.template) {
                alert("规范里这条 AE 规则没写文件名模板（template）：\n\n" + (aeRule.label || aeRule.key || "")
                    + "\n\n补上模板后再存。");
                return;
            }
            var ext = aeRule.defaultExt ? String(aeRule.defaultExt) : ".aep";
            if (!mod) mod = sanitizeName(aeRule.defaultContent || "") || "未命名";
            var today = formatSpecDate(fmt);
            var baseRelDir = normalizePath(aeRule.dir).replace(/^\/+/, "");
            var initSeq = padNum(1, seqDigits);
            var baseVars = { P: prefix, O: mod, V: formatSpecVersion(1, 0, "major", fmt), D: today, A: author, R: "1080p", SEQ: initSeq };
            var baseDir = normalizePath(p.path) + "/" + expandSpecTemplate(baseRelDir, baseVars, cleanSep);
            var targetPath = "";

            if (mode === "draft") {
                if (!aeRule.draftDir && !aeRule.draftTemplate) {
                    alert("这条规则没配草稿位置（draftDir / draftTemplate）：\n\n" + (aeRule.label || aeRule.key || ""));
                    return;
                }
                var draftRel = aeRule.draftDir ? normalizePath(aeRule.draftDir).replace(/^\/+/, "") : baseRelDir;
                var draftDir = normalizePath(p.path) + "/" + expandSpecTemplate(draftRel, baseVars, cleanSep);
                var df = new Folder(draftDir);
                if (!df.exists) df.create();
                var seq = getNextDateSeqInDir(draftDir, today, seqDigits);
                var draftTpl = aeRule.draftTemplate || aeRule.template || "{O}_{D}_{SEQ}";
                targetPath = draftDir + "/" + expandSpecTemplate(draftTpl, { P: prefix, O: mod, V: baseVars.V, D: today, A: author, R: "1080p", SEQ: seq }, cleanSep) + ext;
            } else {
                var mf = new Folder(baseDir);
                if (!mf.exists) mf.create();
                var fileTpl = aeRule.template;
                var ver = (fmt && fmt.finalTag) ? String(fmt.finalTag) : "VF";
                if (mode === "minor" || mode === "major") {
                    var verPrefix = getVersionPrefixFromTemplate(fileTpl, baseVars);
                    ver = getNextVersionInDir(baseDir, verPrefix || (prefix + "_" + mod + "_"), mode, fmt);
                }
                targetPath = baseDir + "/" + expandSpecTemplate(fileTpl, { P: prefix, O: mod, V: ver, D: today, A: author, R: "1080p", SEQ: initSeq }, cleanSep) + ext;
            }

            var finalTagLbl = (fmt && fmt.finalTag) ? String(fmt.finalTag) : "VF";
            var modeLabels = {
                minor: "小版本 (+0.1)",
                major: "正式版 (V+1)",
                vf: "最终版 (" + finalTagLbl + ")",
                draft: "测试草稿"
            };
            var modeLbl = modeLabels[mode] || mode;
            var curDetected = findProjectFromCurrentAep();
            var inProj = Boolean(curDetected && normalizePath(curDetected).toLowerCase() === normalizePath(p.path).toLowerCase());
            var outFile = new File(targetPath);
            var msgParts = [];
            if (!inProj) {
                msgParts.push("当前工程尚未保存（或不在所选项目文件夹内）。\n");
            }
            msgParts.push("即将另存为【" + modeLbl + "】：");
            msgParts.push("文件名：" + decodeURI(outFile.name));
            msgParts.push("目录：" + toWinSlash(outFile.parent ? outFile.parent.fsName : ""));
            msgParts.push("项目：" + p.name);
            if (outFile.exists) {
                msgParts.push("\n⚠️ 注意：目标文件已存在，继续将覆盖原文件！");
            }
            msgParts.push("\n确认执行保存吗？（防卡顿误触保护；日常保存请继续 Ctrl+S）");
            if (!inProj) {
                msgParts.push("（如果是新项目，请点“否”，先在顶部下拉切换项目，或点【新建】创建新项目）");
            }
            if (!confirm(msgParts.join("\n"))) return;
            app.project.save(outFile);
            txtProjBadge.text = "来源：本工程所属项目（已识别）";
            var starIdxSave = ddCurStar.selection ? ddCurStar.selection.index : 0;
            var starToSet = idxToStar(starIdxSave);
            var noteStr = trimStr(etCurNote.text);
            if (starToSet || noteStr) {
                try {
                    var rel = getRelPathInProject(p.path, outFile.fsName);
                    upsertProjectNote(p.path, rel, "AE", starToSet, noteStr);
                } catch (eNote) {}
            }
            refreshBookmarksUI();
            refreshListUI(getRelPathInProject(p.path, outFile.fsName));
            txtStatus.text = "已保存工程：" + decodeURI(outFile.name);
        }

        btnSaveMinor.onClick = function () { saveAep("minor"); };
        btnSaveMajor.onClick = function () { saveAep("major"); };
        btnSaveVF.onClick = function () { saveAep("vf"); };
        btnSaveDraft.onClick = function () { saveAep("draft"); };

        function queueRenderRule(rule) {
            var p = getSelectedProject();
            if (!p) {
                alert("请先在上方选择一个项目！");
                return;
            }
            var comp = app.project.activeItem;
            if (!(comp instanceof CompItem)) {
                alert("请先打开或选中要渲染的合成(Comp)！");
                return;
            }

            if (chkAutoGrab.value || !trimStr(etRenderName.text)) {
                etRenderName.text = comp.name;
            }

            if (!rule || !rule.template) {
                alert("这条输出规则不完整（缺 template），没法拼文件名：\n\n" + (rule ? (rule.label || rule.key || "") : "(没有规则)")
                    + "\n\n去桌面端或让 AI 补上模板。");
                return;
            }
            if (!rule.dir) {
                alert("这条输出规则没写目录（dir），不会给你存到项目根目录里乱放：\n\n" + (rule.label || rule.key || ""));
                return;
            }

            var rules = loadSpecRules();
            var fmt = rules.formats || {};
            var cleanSep = (fmt.cleanEmptySeparators !== false);
            var seqDigits = parseInt(fmt.seqDigits || 2, 10);
            var prefix = sanitizeName(etPrefix.text) || "项目";
            var rName = sanitizeName(etRenderName.text) || sanitizeName(comp.name);
            var cfgOut = null;
            try { cfgOut = loadGlobalConfig(); } catch (eCfg) {}
            var authorOutEnabled = (!cfgOut || cfgOut.enableAuthor !== false);
            var author = authorOutEnabled ? (sanitizeName(etAuthor.text) || "未署名") : "";
            var resTag = getCompResTag(comp, "1080p");
            var today = formatSpecDate(fmt);
            var root = normalizePath(p.path);

            var rv = sanitizeName(etReviewVer.text) || formatSpecVersion(2, 0, "major", fmt);
            var finalTag = fmt.finalTag ? String(fmt.finalTag) : "VF";
            // 「用终版标记」不该靠 key 名字猜：规则自己声明 useFinalTag，或者模板里就写着 VF
            var useFinalTag = (rule.useFinalTag === true)
                || (rule.key === "EXPORT_FINAL")
                || (String(rule.template).indexOf(finalTag) !== -1);
            var verForRule = useFinalTag ? finalTag : rv;
            var outExt = rule.defaultExt ? String(rule.defaultExt) : ".mp4";
            var relDir = normalizePath(rule.dir).replace(/^\/+/, "");
            var vars = { P: prefix, O: rName, V: verForRule, D: today, A: author, R: resTag, SEQ: padNum(1, seqDigits) };
            var targetDir = root + "/" + expandSpecTemplate(relDir, vars, cleanSep);
            if (rule && rule.template && rule.template.indexOf("{SEQ}") !== -1) {
                vars.SEQ = getNextDateSeqInDir(targetDir, today, seqDigits);
            }
            var fileName = expandSpecTemplate(rule.template, vars, cleanSep) + outExt;
            if (rule && rule.conflictTemplate) {
                var testF = new File(targetDir + "/" + fileName);
                if (testF.exists) {
                    vars.SEQ = getNextDateSeqInDir(targetDir, today, seqDigits);
                    fileName = expandSpecTemplate(rule.conflictTemplate, vars, cleanSep) + outExt;
                }
            }

            var folderFs = toWinSlash(targetDir);
            var outPreviewFs = folderFs + "\\" + fileName + "_...";
            if (!confirmTargetProject(p, "设置渲染输出", outPreviewFs)) return;

            var folderObj = new Folder(targetDir);
            if (!folderObj.exists) {
                if (!folderObj.create()) {
                    alert("无法创建目录：\n" + targetDir + "\n请确认 AE【编辑 -> 首选项 -> 脚本和表达式 -> 允许脚本写入文件和访问网络】已勾选。");
                    return;
                }
            }

            var rqItem = app.project.renderQueue.items.add(comp);
            var om = rqItem.outputModule(1);

            // Match active output module's file extension if present (e.g. .mp4 for H.264, .mov for ProRes)
            var baseNoExt = fileName.replace(/\.[^.]+$/, "");
            var defaultExt = fileName.match(/\.[^.]+$/) ? fileName.match(/\.[^.]+$/)[0] : ".mp4";
            if (om.file && om.file.name) {
                var curNameDec = File.decode(om.file.name);
                var em = curNameDec.match(/(\.[^.]+)$/);
                if (em) defaultExt = em[1];
            }
            var finalFileName = baseNoExt + defaultExt;
            var sep = ($.os.indexOf("Windows") !== -1) ? "\\" : "/";
            var nativeFsPath = folderObj.fsName + sep + finalFileName;

            var setSuccess = false;
            try {
                var curSettings = om.getSettings(GetSettingsFormat.STRING_SETTABLE);
                var infoKey = null;
                var flatKey = null;
                for (var k in curSettings) {
                    if (curSettings.hasOwnProperty(k) && typeof curSettings[k] === "object" && curSettings[k] !== null) {
                        var sub = curSettings[k];
                        if (sub.hasOwnProperty("Full Flat Path")) {
                            infoKey = k; flatKey = "Full Flat Path"; break;
                        }
                        if (sub.hasOwnProperty("完整平面路径")) {
                            infoKey = k; flatKey = "完整平面路径"; break;
                        }
                    }
                }
                if (infoKey && flatKey) {
                    var payload = {};
                    payload[infoKey] = {};
                    payload[infoKey][flatKey] = nativeFsPath;
                    om.setSettings(payload);
                } else {
                    om.setSettings({ "Output File Info": { "Full Flat Path": nativeFsPath } });
                }
                if (om.file) {
                    var checkFull = File.decode(om.file.fsName);
                    if (checkFull.indexOf(baseNoExt) !== -1 && checkFull.indexOf(folderObj.fsName) !== -1) {
                        setSuccess = true;
                    }
                }
            } catch (errSet) {
                setSuccess = false;
            }

            if (!setSuccess) {
                try {
                    om.file = new File(folderObj.fsName + sep + finalFileName);
                    var chk2 = om.file ? File.decode(om.file.fsName) : "";
                    if (chk2.indexOf(baseNoExt) !== -1 && chk2.indexOf(folderObj.fsName) !== -1) setSuccess = true;
                } catch (errFile) {}
            }

            app.project.renderQueue.showWindow(true);
            if (setSuccess) {
                txtStatus.text = "已加入渲染队列，请核对格式后点渲染：\n" + finalFileName;
            } else {
                // Avoid AE showing 'directory no longer exists' alert for mangled underscore path
                try {
                    om.file = new File(Folder.temp.fsName + sep + "paste_ctrl_v" + defaultExt);
                } catch (eReset) {}
                try {
                    var tmpClip = new File(Folder.temp.fsName + sep + "ae_spec_clip.txt");
                    tmpClip.encoding = "UTF-8";
                    if (tmpClip.open("w")) {
                        tmpClip.write(nativeFsPath);
                        tmpClip.close();
                        system.callSystem('powershell -NoProfile -WindowStyle Hidden -Command "Set-Clipboard -Value ([IO.File]::ReadAllText(\'' + tmpClip.fsName + '\', [Text.Encoding]::UTF8))"');
                    }
                } catch (eClip) {}
                txtStatus.text = "AE 脚本接口限制中文路径，已复制完整路径到剪贴板，点蓝字 Ctrl+V 粘贴：\n" + finalFileName;
                alert("提示：AE 2025/2026 脚本接口写入中文路径会被系统替换成下划线。\n\n已自动把正确路径和规范文件名复制到你的剪贴板：\n" + nativeFsPath + "\n\n请在下方渲染队列点一下蓝色的【输出到】，直接按 Ctrl+V 粘贴并回车即可。");
            }
        }

        rebuildRuleDrivenUI();

        refreshState();
        win.layout.layout(true);
        win.onResizing = win.onResize = function () { this.layout.resize(); };
        if (win instanceof Window) {
            win.center();
            win.show();
        }
        return win;
    }

    buildUI(thisObj);
})(this);
