/*
 * 项目规范助手.jsx - Adobe After Effects 2025 / 2026 停靠面板
 * 功能：
 * 1. 自动识别当前工程所属项目（或使用桌面助手选定的当前项目）
 * 2. 锁定 AE 工程名（切合成不会乱改工程名），一键存小版本 / 正式版 / VF / 测试草稿
 * 3. 一键按用途匹配输出目录（AE过程小样 / 交付同事剪辑 / 整片草稿 / 审片 / 最终交付），
 *    自动防重名递增序号并跳转到渲染队列页面等待用户核对后手动渲染
 */
(function (thisObj) {

    // --- Minimal ES3 JSON utilities ---
    function trimStr(s) {
        return String(s || "").replace(/^\s+|\s+$/g, "");
    }

    // O1：File/Folder 名称可能已被 decodeURI 处理过，已解码文本中的字面 % 再 decodeURI 会抛 URIError；
    // 失败时原样返回，正常中文/空格/%xx 编码名的行为保持不变。
    function safeDecodeUri(s) {
        var t = (s === undefined || s === null) ? "" : String(s);
        try {
            return decodeURI(t);
        } catch (eDec) {
            return t;
        }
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

    /* ---------- 产出关联 / 台账 2A：<项目根>/.project_ledger.ndjson ----------
     * 只追加事件（UTF-8 无 BOM、LF、紧凑 JSON 一行一条）；任何失败都吞掉，
     * 绝不阻断保存 / 入队 / 反馈；原生 Ctrl+S 不经过这里，不记录。 */
    var LEDGER_FILE_NAME = ".project_ledger.ndjson";

    function serializeCompactJson(val) {
        if (val === null || val === undefined) return "null";
        var t = typeof val;
        if (t === "boolean") return val ? "true" : "false";
        if (t === "number") return isFinite(val) ? String(val) : "null";
        if (t === "string") return '"' + jsonEscape(val) + '"';
        if (val instanceof Array) {
            var arr = [];
            for (var i = 0; i < val.length; i++) arr.push(serializeCompactJson(val[i]));
            return "[" + arr.join(",") + "]";
        }
        var parts = [];
        for (var k in val) {
            if (Object.prototype.hasOwnProperty.call(val, k) && val[k] !== undefined) {
                parts.push('"' + jsonEscape(k) + '":' + serializeCompactJson(val[k]));
            }
        }
        return "{" + parts.join(",") + "}";
    }

    function ledgerNowMs() {
        return (new Date()).getTime();
    }

    function ledgerNewId(atMs, host) {
        var rnd = "";
        for (var i = 0; i < 8; i++) {
            rnd += Math.floor(Math.random() * 16).toString(16);
        }
        return String(atMs) + "-" + host + "-" + rnd;
    }

    function ledgerRelPath(projPath, fullPath) {
        var root = normalizePath(projPath).replace(/\/+$/, "");
        var full = normalizePath(fullPath);
        if (!root || !full) return "";
        if (full.toLowerCase().indexOf(root.toLowerCase() + "/") !== 0) return "";
        var rel = full.substring(root.length + 1);
        var segs = rel.split("/");
        if (!segs.length) return "";
        for (var i = 0; i < segs.length; i++) {
            var s = segs[i];
            if (!s || s === "." || s === ".." || s.indexOf(":") >= 0) return "";
        }
        return rel;
    }

    function ledgerExtOf(relOrName) {
        var s = String(relOrName || "");
        var base = s.substring(Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\")) + 1);
        var dot = base.lastIndexOf(".");
        if (dot <= 0 || dot >= base.length - 1) return "";
        var ext = base.substring(dot + 1).toLowerCase();
        if (!/^[a-z0-9]{1,12}$/.test(ext)) return "";
        return ext;
    }

    function ledgerDecodeName(fileObj) {
        if (!fileObj) return "";
        try { return safeDecodeUri(fileObj.name || ""); } catch (e1) { return String(fileObj.name || ""); }
    }

    function ledgerStatFile(fileObj, fallbackAt) {
        var size = 0;
        var mtimeMs = fallbackAt || ledgerNowMs();
        try {
            var len = Number(fileObj.length);
            if (isFinite(len) && len >= 0) size = Math.floor(len);
        } catch (e1) {}
        try {
            var md = fileObj.modified;
            if (md && md.getTime) {
                var t = md.getTime();
                if (isFinite(t) && t > 0) mtimeMs = t;
            }
        } catch (e2) {}
        return { size: size, mtimeMs: mtimeMs };
    }

    function parseAeContentFromFileName(fileName) {
        var nm = safeDecodeUri(String(fileName || "")).replace(/\.aep$/i, "");
        var m = nm.match(/^.+?_AE_(.+?)_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$/i);
        if (m && trimStr(m[1])) return m[1];
        var sp = parseSimpleName(nm);
        if (sp) return sp.content;
        return nm.replace(/_V\d+(_\d+)?.*$/i, "");
    }

    function ledgerBuildSource(projPath, aepFile) {
        try {
            if (!aepFile) return null;
            var full = "";
            try { full = aepFile.fsName || ""; } catch (e0) { full = ""; }
            if (!full) return null;
            var rel = ledgerRelPath(projPath, full);
            if (!rel) return null;
            var fileName = ledgerDecodeName(aepFile);
            var contentName = parseAeContentFromFileName(fileName);
            var version = "已保存";
            try { version = parseAeVersionLabel(fileName, rel); } catch (eV) { version = "已保存"; }
            return {
                relPath: rel,
                kind: "AE",
                contentName: contentName || "",
                version: version || ""
            };
        } catch (eSrc) {
            return null;
        }
    }

    function ledgerProducedFile(projPath, fileObj) {
        try {
            if (!fileObj) return null;
            var full = fileObj.fsName || "";
            var rel = ledgerRelPath(projPath, full);
            if (!rel) return null;
            var stat = ledgerStatFile(fileObj);
            var out = { kind: "file", relPath: rel };
            var ext = ledgerExtOf(rel);
            if (ext) out.ext = ext;
            var size = Math.floor(Number(stat.size) || 0);
            var mt = Math.round(Number(stat.mtimeMs) || 0);
            out.size = size;
            out.mtimeMs = mt;
            out.fp = { size: size, mtimeMs: mt };
            return out;
        } catch (eProd) {
            return null;
        }
    }

    function ledgerIsStandardRoot(root) {
        try {
            if (!root) return false;
            if ((new File(root + "/.project_spec.json")).exists) return true;
            var nm = root.substring(root.lastIndexOf("/") + 1);
            return /^P\d+_\d{8}_/.test(nm);
        } catch (eStd) {
            return false;
        }
    }

    function appendLedgerEvents(projPath, events) {
        if (!projPath || !events || !events.length) return false;
        try {
            var root = normalizePath(projPath).replace(/\/+$/, "");
            if (!root) return false;
            if (!ledgerIsStandardRoot(root)) return false;
            var ledgerPath = root + "/" + LEDGER_FILE_NAME;
            var prefix = "";
            try {
                var oldFile = new File(ledgerPath);
                if (oldFile.exists) {
                    oldFile.encoding = "UTF-8";
                    if (oldFile.open("r")) {
                        var oldText = oldFile.read();
                        oldFile.close();
                        if (oldText && oldText.length && oldText.charAt(oldText.length - 1) !== "\n") prefix = "\n";
                    } else {
                        try { oldFile.close(); } catch (eClose) {}
                    }
                }
            } catch (eReadOld) {
                prefix = "";
            }
            var payload = prefix;
            for (var i = 0; i < events.length; i++) {
                if (!events[i]) continue;
                payload += serializeCompactJson(events[i]) + "\n";
            }
            if (payload === prefix) return false;
            var f = new File(ledgerPath);
            f.encoding = "UTF-8";
            if (!f.open("a")) return false;
            f.write(payload);
            f.close();
            return true;
        } catch (eLedger) {
            return false;
        }
    }

    function ledgerBuildSaveEvent(projPath, mode, source, targetFile) {
        try {
            var produced = ledgerProducedFile(projPath, targetFile);
            if (!produced) return null;
            var at = ledgerNowMs();
            return {
                v: 1,
                id: ledgerNewId(at, "ae"),
                at: at,
                type: "save",
                host: "ae",
                saveMode: mode,
                namingMode: getEngineeringNamingMode(),
                source: source || null,
                produced: produced,
                note: ""
            };
        } catch (eB) {
            return null;
        }
    }

    function ledgerBuildOutputEvent(projPath, action, source, fullOutputPath) {
        try {
            if (!source) return null;
            var rel = ledgerRelPath(projPath, fullOutputPath);
            if (!rel) return null;
            var produced = { kind: "file", relPath: rel };
            var ext = ledgerExtOf(rel);
            if (ext) produced.ext = ext;
            var at = ledgerNowMs();
            return {
                v: 1,
                id: ledgerNewId(at, "ae"),
                at: at,
                type: "output",
                host: "ae",
                action: action,
                state: "pending",
                namingMode: getOutputNamingMode(),
                source: source,
                produced: produced,
                status: "",
                note: "",
                linkedBy: "auto"
            };
        } catch (eB2) {
            return null;
        }
    }

    /* 纯 ES3 递归下降 JSON 解析器：只接受标准 JSON，绝不执行文本。 */
    var JSON_MAX_DEPTH = 64;
    var JSON_ESCAPES = { '"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t" };

    function parseJsonDocument(text) {
        var pos = 0;
        var len = text.length;
        var wsRe = /[ \t\n\r]*/g;
        var strRe = /[^"\\\x00-\x1f]*/g;
        var numRe = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/g;

        function fail(msg) { throw new Error("JSON " + msg + " @" + pos); }
        function scan(re) {
            re.lastIndex = pos;
            var m = re.exec(text);
            if (!m || m.index !== pos) return null;
            pos += m[0].length;
            return m[0];
        }
        function skipWs() { if (pos < len) scan(wsRe); }
        function parseString() {
            if (text.charAt(pos) !== '"') fail("缺少字符串");
            pos++;
            var out = [];
            while (true) {
                if (pos >= len) fail("字符串未结束");
                out.push(scan(strRe));
                var ch = text.charAt(pos);
                if (ch === '"') { pos++; return out.join(""); }
                if (ch !== "\\") fail("字符串含非法字符或未结束");
                var esc = text.charAt(pos + 1);
                pos += 2;
                if (esc === "u") {
                    var hex = text.substr(pos, 4);
                    if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("非法转义");
                    out.push(String.fromCharCode(parseInt(hex, 16)));
                    pos += 4;
                } else if (esc !== "" && Object.prototype.hasOwnProperty.call(JSON_ESCAPES, esc)) {
                    out.push(JSON_ESCAPES[esc]);
                } else {
                    fail("非法转义");
                }
            }
        }
        function parseValue(depth) {
            skipWs();
            var ch = text.charAt(pos);
            if (ch === '"') return parseString();
            if (ch === "{") {
                if (depth >= JSON_MAX_DEPTH) fail("嵌套过深");
                pos++;
                var obj = {};
                skipWs();
                if (text.charAt(pos) === "}") { pos++; return obj; }
                while (true) {
                    skipWs();
                    var key = parseString();
                    skipWs();
                    if (text.charAt(pos) !== ":") fail("缺少冒号");
                    pos++;
                    var val = parseValue(depth + 1);
                    if (key !== "__proto__" && key !== "constructor" && key !== "prototype") obj[key] = val;
                    skipWs();
                    ch = text.charAt(pos);
                    pos++;
                    if (ch === "}") return obj;
                    if (ch !== ",") fail("对象格式错误");
                }
            }
            if (ch === "[") {
                if (depth >= JSON_MAX_DEPTH) fail("嵌套过深");
                pos++;
                var arr = [];
                skipWs();
                if (text.charAt(pos) === "]") { pos++; return arr; }
                while (true) {
                    arr.push(parseValue(depth + 1));
                    skipWs();
                    ch = text.charAt(pos);
                    pos++;
                    if (ch === "]") return arr;
                    if (ch !== ",") fail("数组格式错误");
                }
            }
            if (text.substr(pos, 4) === "true") { pos += 4; return true; }
            if (text.substr(pos, 5) === "false") { pos += 5; return false; }
            if (text.substr(pos, 4) === "null") { pos += 4; return null; }
            if (ch === "-" || (ch >= "0" && ch <= "9")) {
                var num = scan(numRe);
                if (num) return Number(num);
            }
            fail("无法识别的值");
        }
        var result = parseValue(0);
        skipWs();
        if (pos < len) fail("存在多余内容");
        return result;
    }

    function parseJsonStrict(raw) {
        if (raw === null || raw === undefined || raw === "") return { ok: false, value: null, error: "内容为空" };
        var text = stripBom(String(raw));
        try {
            return { ok: true, value: parseJsonDocument(text), error: "" };
        } catch (e) {
            try {
                // 与桌面端一致的容错：把 Windows 路径里未转义的单反斜杠补成双反斜杠再试一次
                var repaired = text.replace(/\\([^"\\\/bfnrtu])/g, "\\\\$1");
                if (repaired !== text) return { ok: true, value: parseJsonDocument(repaired), error: "" };
            } catch (e2) {}
            return { ok: false, value: null, error: String(e && e.message ? e.message : e) };
        }
    }

    function parseJsonSafe(raw) {
        if (!raw) return null;
        var r = parseJsonStrict(raw);
        return r.ok ? r.value : null;
    }

    function jsonEscape(str) {
        return String(str || "")
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n")
            .replace(/\t/g, "\\t")
            .replace(/\f/g, "\\f")
            .replace(/[\x00-\x08\x0b\x0e-\x1f]/g, function (ch) {
                var hex = ch.charCodeAt(0).toString(16);
                return "\\u" + ("0000" + hex).slice(-4);
            });
    }

    function serializeJson(val, indentLevel) {
        var lvl = indentLevel || 0;
        var pad = "";
        for (var p = 0; p < lvl; p++) pad += "  ";
        var nextPad = pad + "  ";

        if (val === null || val === undefined) return "null";
        var t = typeof val;
        if (t === "boolean") return String(val);
        if (t === "number") return isFinite(val) ? String(val) : "null";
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
            if (Object.prototype.hasOwnProperty.call(val, k) && val[k] !== undefined) {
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

    function getDateTimeSecStr(d) {
        if (!d) d = new Date();
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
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

    /* ---------- 安全存储：锁协议与备份目录命名和 app/core/json-store.js 一致 ---------- */
    var STORE_LOCK_WAIT_MS = 1500;
    var STORE_LOCK_STALE_MS = 15000;
    var STORE_SWAP_SUFFIX = ".bak-swap";
    var STORE_BACKUP_KEEP = 10;
    var _storeHeldLocks = {};

    function storeErrText(e) {
        return String(e && e.message ? e.message : e);
    }

    function storeSleep(ms) {
        try { $.sleep(ms); } catch (eSleep) {}
    }

    function storeBaseName(p) {
        var s = normalizePath(p).replace(/\/+$/, "");
        return s.substring(s.lastIndexOf("/") + 1);
    }

    function storeDirName(p) {
        var s = normalizePath(p).replace(/\/+$/, "");
        return s.substring(0, s.lastIndexOf("/"));
    }

    function storeRand() {
        return (new Date()).getTime().toString(36) + Math.floor(Math.random() * 0x7fffffff).toString(36);
    }

    function isPlainObject(v) {
        return !!v && typeof v === "object" && !(v instanceof Array);
    }

    function hasItemsArray(v) {
        return isPlainObject(v) && (v.items === undefined || (v.items instanceof Array));
    }

    function storeRemoveFile(p) {
        try {
            var f = new File(p);
            return !f.exists || f.remove();
        } catch (eRm) { return false; }
    }

    function storeRename(p, newName, retries) {
        var tries = retries || 0;
        for (var i = 0; i <= tries; i++) {
            try {
                if ((new File(p)).rename(newName)) return true;
            } catch (eRen) {}
            if (i < tries) storeSleep(50 * (i + 1));
        }
        return false;
    }

    function storeRecoverSwap(p) {
        var swap = p + STORE_SWAP_SUFFIX;
        if ((new File(p)).exists || !(new File(swap)).exists) return;
        if (!storeRename(swap, storeBaseName(p), 2)) _qnStatusDebugLog("store", "recover-swap-failed " + p);
    }

    function storeReadResult(status, data, raw, error) {
        return { status: status, data: data, raw: raw, error: error || "" };
    }

    /* 返回 {status: missing|ok|corrupt|unreadable, data, raw, error} */
    function readJsonFileChecked(path, validate) {
        var p = normalizePath(path);
        var f = new File(p);
        if (!f.exists && (new File(p + STORE_SWAP_SUFFIX)).exists) {
            try {
                withStoreLock(p, function () { storeRecoverSwap(p); });
            } catch (eRec) {
                return storeReadResult("unreadable", null, "", "文件正在被替换");
            }
            f = new File(p);
            if (!f.exists && (new File(p + STORE_SWAP_SUFFIX)).exists) {
                return storeReadResult("unreadable", null, "", "无法恢复中断的写入");
            }
        }
        if (!f.exists) return storeReadResult("missing", null, "");
        var raw = null;
        for (var i = 0; i < 4; i++) {
            try {
                f = new File(p);
                f.encoding = "UTF-8";
                if (f.open("r")) {
                    raw = stripBom(f.read());
                    f.close();
                    break;
                }
            } catch (eRead) {
                try { f.close(); } catch (eClose) {}
            }
            if (i < 3) storeSleep(50);
        }
        if (raw === null) return storeReadResult("unreadable", null, "", "文件被占用或没有权限");
        if (!trimStr(raw)) return storeReadResult("corrupt", null, raw, "文件为空");
        var parsed = parseJsonStrict(raw);
        if (!parsed.ok) return storeReadResult("corrupt", null, raw, "不是合法 JSON");
        if (validate && !validate(parsed.value)) return storeReadResult("corrupt", null, raw, "内容格式异常");
        return storeReadResult("ok", parsed.value, raw);
    }

    function storeSameText(a, b) {
        if (a === null || b === null) return false;
        return a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");
    }

    /* 先写临时文件并读回校验，再分两步替换；失败时恢复原文件并抛错。 */
    function writeTextFileAtomic(path, text) {
        var p = normalizePath(path);
        var name = storeBaseName(p);
        var tmp = p + ".tmp-" + storeRand();
        var swap = p + STORE_SWAP_SUFFIX;
        try {
            writeTextFile(tmp, text);
        } catch (eTmp) {
            storeRemoveFile(tmp);
            throw new Error("无法写入文件 " + name + "：" + storeErrText(eTmp));
        }
        if (!storeSameText(readTextFile(tmp), text)) {
            storeRemoveFile(tmp);
            throw new Error("写入 " + name + " 失败：临时文件校验不通过");
        }
        var swapped = false;
        if ((new File(p)).exists) {
            if ((new File(swap)).exists) storeRemoveFile(swap);
            if (!storeRename(p, name + STORE_SWAP_SUFFIX, 4)) {
                storeRemoveFile(tmp);
                throw new Error("写入 " + name + " 失败：文件被占用或为只读");
            }
            swapped = true;
        }
        if (!storeRename(tmp, name, 4)) {
            storeRemoveFile(tmp);
            if (swapped && !storeRename(swap, name, 4)) {
                throw new Error("写入 " + name + " 失败，原内容保留在 " + toWinSlash(swap));
            }
            throw new Error("写入 " + name + " 失败：无法替换原文件");
        }
        if (swapped) storeRemoveFile(swap);
    }

    function storeDropLockDir(dir) {
        try {
            var folder = new Folder(dir);
            if (!folder.exists) return;
            var kids = folder.getFiles() || [];
            for (var i = 0; i < kids.length; i++) {
                try { kids[i].remove(); } catch (eKid) {}
            }
            folder.remove();
        } catch (eDrop) {
            _qnStatusDebugLog("store", "drop-lock-failed " + dir);
        }
    }

    function storeLockIsStale(dir) {
        try {
            var md = (new Folder(dir)).modified;
            if (!md) return false;
            return (new Date()).getTime() - md.getTime() > STORE_LOCK_STALE_MS;
        } catch (eStale) { return false; }
    }

    /* ExtendScript 的 Folder.create 不独占，所以先建私有目录，再改名为锁目录（目标已存在时改名失败）。 */
    function withStoreLock(path, fn) {
        var p = normalizePath(path);
        var key = p.toLowerCase();
        if (_storeHeldLocks[key] === true) return fn();
        var lockName = storeBaseName(p) + ".lock";
        var lock = p + ".lock";
        var stage = lock + "-" + storeRand();
        var ownerText = serializeCompactJson({ owner: "ae", pid: 0, at: (new Date()).getTime(), id: storeRand() });
        var staged = false;
        try {
            staged = (new Folder(stage)).create();
            if (staged) writeTextFile(stage + "/owner.json", ownerText);
        } catch (eStage) { staged = false; }
        if (!staged) {
            storeDropLockDir(stage);
            throw new Error("无法写入 " + toWinSlash(storeDirName(p)) + "。\n请确认目录可写，且 AE【编辑 -> 首选项 -> 脚本和表达式 -> 允许脚本写入文件和访问网络】已勾选。");
        }
        var waited = 0;
        while (true) {
            var got = false;
            if (!(new Folder(lock)).exists) {
                try { got = (new Folder(stage)).rename(lockName); } catch (eLock) { got = false; }
            }
            if (got) break;
            if (storeLockIsStale(lock)) {
                storeDropLockDir(lock);
                if (!(new Folder(lock)).exists) continue;
            }
            if (waited >= STORE_LOCK_WAIT_MS) {
                storeDropLockDir(stage);
                throw new Error("文件正被其他程序写入，请稍后重试");
            }
            storeSleep(25);
            waited += 25;
        }
        _storeHeldLocks[key] = true;
        try {
            return fn();
        } finally {
            delete _storeHeldLocks[key];
            if (readTextFile(lock + "/owner.json") === ownerText) storeDropLockDir(lock);
        }
    }

    /* FNV-1a 32 位，与 json-store.js 的 shortKey 相同。 */
    function storeShortKey(p) {
        var s = toWinSlash(p).replace(/\\+$/, "").toLowerCase();
        var h = 0x811c9dc5;
        for (var i = 0; i < s.length; i++) {
            h = (h ^ s.charCodeAt(i)) >>> 0;
            h = (h * 0x193 + (h % 256) * 16777216) % 4294967296;
        }
        return ("00000000" + h.toString(16)).slice(-8);
    }

    function storeStamp(ms) {
        var d = new Date(ms);
        return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "-" +
            pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + "-" + ("00" + d.getMilliseconds()).slice(-3);
    }

    function storeStampMs(name) {
        var m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})/.exec(name);
        if (!m) return 0;
        var n = [];
        for (var i = 1; i < 8; i++) n.push(parseInt(m[i], 10));
        return (new Date(n[0], n[1] - 1, n[2], n[3], n[4], n[5], n[6])).getTime();
    }

    /* 备份失败不影响写入。与桌面端共用目录，轮转时不动 .guard.json。 */
    function storeBackup(p, raw, category, minIntervalMs) {
        try {
            var base = getStatusDir();
            if (!base) return;
            var abs = normalizePath((new File(p)).fsName);
            var dir = storeDirName(abs);
            var key = category === "notes" ? (storeBaseName(dir) + "-" + storeShortKey(dir)) : storeBaseName(abs).replace(/\.json$/i, "");
            var bdir = base + "/backups/" + category + "/" + key;
            var folder = new Folder(bdir);
            if (!folder.exists && !folder.create()) throw new Error("mkdir");
            if (!(new File(bdir + "/origin.json")).exists) writeTextFile(bdir + "/origin.json", serializeJson({ path: toWinSlash(abs) }, 0));
            var names = [];
            var files = folder.getFiles() || [];
            for (var i = 0; i < files.length; i++) {
                var nm = String(files[i].name);
                if (/^\d{8}-\d{6}-\d{3}\.json$/.test(nm)) names.push(nm);
            }
            names.sort();
            names.reverse();
            var t = (new Date()).getTime();
            if (names.length) {
                var last = storeStampMs(names[0]);
                if (minIntervalMs && t - last < minIntervalMs) return;
                if (storeSameText(readTextFile(bdir + "/" + names[0]), raw)) return;
                if (last >= t) t = last + 1;
            }
            if (!(new File(abs)).copy(bdir + "/" + storeStamp(t) + ".json")) throw new Error("copy");
            for (var j = STORE_BACKUP_KEEP - 1; j < names.length; j++) storeRemoveFile(bdir + "/" + names[j]);
        } catch (eBak) {
            _qnStatusDebugLog("store", "backup-failed " + p + " " + storeErrText(eBak));
        }
    }

    function storeRefuse(r, label) {
        if (r.status === "corrupt") throw new Error(label + "已损坏（" + r.error + "），为避免丢数据已停止写入");
        if (r.status === "unreadable") throw new Error("无法读取" + label + "：" + r.error);
    }

    /* 在锁内重读并修改。mutator(data) 返回 false 表示无需写入。 */
    function updateJsonFile(path, opts, mutator) {
        var p = normalizePath(path);
        return withStoreLock(p, function () {
            storeRecoverSwap(p);
            for (var attempt = 0; attempt <= 3; attempt++) {
                var r = readJsonFileChecked(p, opts.validate);
                storeRefuse(r, opts.label);
                var data = r.status === "ok" ? r.data : opts.defaults();
                if (mutator(data) === false) return null;
                var text = serializeJson(data, 0) + "\n";
                if (r.status === "ok") storeBackup(p, r.raw, opts.category, opts.minIntervalMs);
                var again = readTextFile(p);
                if (r.status === "ok" ? again !== r.raw : again !== null) continue;
                writeTextFileAtomic(p, text);
                return data;
            }
            throw new Error("文件正被其他程序频繁修改，请稍后重试");
        });
    }

    function projectNotesPath(projPath) {
        return normalizePath(projPath).replace(/\/+$/, "") + "/.project_notes.json";
    }

    function updateProjectNotes(projPath, mutator) {
        var saved = updateJsonFile(projectNotesPath(projPath), {
            label: "备注文件",
            category: "notes",
            validate: hasItemsArray,
            defaults: function () { return { version: 1, items: [] }; }
        }, function (data) {
            if (!(data.items instanceof Array)) data.items = [];
            return mutator(data);
        });
        if (saved) writeNotesMemo(projPath, saved);
    }

    function assertNotesWritable(projPath) {
        storeRefuse(readJsonFileChecked(projectNotesPath(projPath), hasItemsArray), "备注文件");
    }

    function notesProblemText(projPath) {
        if (!projPath) return "";
        try {
            var r = readJsonFileChecked(projectNotesPath(projPath), hasItemsArray);
            if (r.status === "corrupt") return "【警告】备注文件损坏，已停止写入";
            if (r.status === "unreadable") return "【警告】无法读取备注文件，已停止写入";
        } catch (eProb) {}
        return "";
    }

    // 仅供只读展示；写入一律走 updateProjectNotes
    function loadProjectNotes(projPath) {
        if (!projPath) return { version: 1, items: [] };
        var r = readJsonFileChecked(projectNotesPath(projPath), hasItemsArray);
        if (r.status !== "ok" || !(r.data.items instanceof Array)) {
            return { version: 1, items: [] };
        }
        return r.data;
    }

    function saveProjectNotes(projPath, notesObj) {
        updateProjectNotes(projPath, function (data) {
                var k;
                for (k in data) if (Object.prototype.hasOwnProperty.call(data, k)) delete data[k];
                for (k in notesObj) if (Object.prototype.hasOwnProperty.call(notesObj, k)) data[k] = notesObj[k];
        });
    }

    // 工程备忘.txt 可随时重新生成，写入失败不打断操作
    function writeNotesMemo(projPath, notesObj) {
        var p = normalizePath(projPath).replace(/\/+$/, "");
        try {
        // Sync     human-readable memo file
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
        } catch (eMemo) {
            _qnStatusDebugLog("store", "memo-failed " + storeErrText(eMemo));
        }
    }

    function upsertProjectNote(projPath, relPath, kind, star, note) {
        var normRel = toWinSlash(relPath).replace(/^\\+/, "");
        updateProjectNotes(projPath, function (data) {
            var nextItems = [];
            var prev = null;
            for (var i = 0; i < data.items.length; i++) {
                var it = data.items[i];
                if (toWinSlash(it.relPath).replace(/^\\+/, "").toLowerCase() !== normRel.toLowerCase()) {
                    nextItems.push(it);
                } else {
                    prev = it;
                }
            }
            var cleanStar = (star === "main" || star === "key" || star === "test") ? star : "";
            var cleanNote = trimStr(note);
            if (cleanStar || cleanNote) {
                // 在原条目上修改，保留其他软件写入的未知字段
                var newItem = prev || {};
                var prevUpdatedAt = prev ? prev.updatedAt : "";
                var prevNote = prev ? trimStr(prev.note || "") : null;
                newItem.relPath = normRel;
                newItem.kind = kind;
                newItem.star = cleanStar;
                newItem.note = cleanNote;
                newItem.updatedAt = getDateTimeStr();
                if (!cleanNote) delete newItem.noteUpdatedAt;
                if (cleanNote) {
                    if (prev && prevNote === cleanNote) {
                        // 备注文本未变：保留既有备注时间；旧数据缺 noteUpdatedAt 时用旧 updatedAt 回填
                        var keptNua = prev.noteUpdatedAt || prevUpdatedAt;
                        if (keptNua) newItem.noteUpdatedAt = String(keptNua);
                    } else {
                        newItem.noteUpdatedAt = getDateTimeSecStr();
                    }
                }
                nextItems.push(newItem);
            }
            data.items = nextItems;
        });
    }

    // 保存新版本时，把标记从旧文件迁移到新文件：旧文件只摘星，备注保留（不改 noteUpdatedAt）
    function clearStarForRel(projPath, relPath) {
        var normRel = toWinSlash(relPath).replace(/^\\+/, "").toLowerCase();
        var changed = false;
        updateProjectNotes(projPath, function (data) {
            var nextItems = [];
            changed = false;
            for (var i = 0; i < data.items.length; i++) {
                var it = data.items[i];
                if (toWinSlash(it.relPath).replace(/^\\+/, "").toLowerCase() === normRel) {
                    if (it.star) {
                        if (trimStr(it.note) && !it.noteUpdatedAt && it.updatedAt) it.noteUpdatedAt = String(it.updatedAt);
                        it.star = "";
                        it.updatedAt = getDateTimeStr();
                        changed = true;
                    }
                    if (!it.star && !trimStr(it.note)) { changed = true; continue; }
                }
                nextItems.push(it);
            }
            if (!changed) return false;
            data.items = nextItems;
        });
        return changed;
    }

    // 主工程全项目唯一：设新主工程时，自动把其它 main 降为普通（不改 noteUpdatedAt）
    function clearMainExcept(projPath, keepRelPath) {
        var keep = toWinSlash(keepRelPath).replace(/^\\+/, "").toLowerCase();
        var changed = false;
        updateProjectNotes(projPath, function (data) {
            var nextItems = [];
            changed = false;
            for (var i = 0; i < data.items.length; i++) {
                var it = data.items[i];
                var k = toWinSlash(it.relPath).replace(/^\\+/, "").toLowerCase();
                if (it.star === "main" && k !== keep) {
                    if (trimStr(it.note) && !it.noteUpdatedAt && it.updatedAt) it.noteUpdatedAt = String(it.updatedAt);
                    it.star = "";
                    it.updatedAt = getDateTimeStr();
                    changed = true;
                    if (!it.star && !trimStr(it.note)) { continue; }
                }
                nextItems.push(it);
            }
            if (!changed) return false;
            data.items = nextItems;
        });
        return changed;
    }

    function scanAeFiles(projPath) {
        var rules = loadSpecRules();
        var aeRelDir = (rules.scanRoots && rules.scanRoots.AE && rules.scanRoots.AE.dir) ? normalizePath(rules.scanRoots.AE.dir) : "03_AE合成工程";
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
        var skipRe = /(Adobe After Effects 自动保存|Adobe After Effects Auto-Save|02_工程素材|03_AE模版|04_工程缓存|05_工程备份|06_AE渲染输出)/i;

        function walk(folder) {
            var children = folder.getFiles();
            for (var c = 0; c < children.length; c++) {
                var item = children[c];
                if (item instanceof Folder) {
                    var dn = safeDecodeUri(item.name);
                    if (!skipRe.test(dn)) {
                        walk(item);
                    }
                } else if (item instanceof File) {
                    var fn = safeDecodeUri(item.name);
                    if (/\.aep$/i.test(fn)) {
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

    /* ---------- 命名双模式：简洁（默认）/ 标准（沿用 rules.json 模板） ---------- */
    function normalizeNamingMode(v) {
        return v === "standard" ? "standard" : "simple";
    }

    function getTodayMmdd() {
        var d = new Date();
        return pad2(d.getMonth() + 1) + pad2(d.getDate());
    }

    function getEngineeringNamingMode() {
        try {
            return normalizeNamingMode(loadGlobalConfig().namingModeEngineering);
        } catch (eMode) {
            return "simple";
        }
    }

    function getOutputNamingMode() {
        try {
            return normalizeNamingMode(loadGlobalConfig().namingModeOutput);
        } catch (eMode) {
            return "simple";
        }
    }

    function simpleSanitizeContent(raw) {
        var s = trimStr(raw == null ? "" : String(raw));
        s = s.replace(/[\\\/:*?"<>|\x00-\x1f]/g, "_");
        s = s.replace(/^[\s.]+|[\s.]+$/g, "");
        return s;
    }

    function isValidSimpleMmdd(mmdd) {
        var s = String(mmdd || "");
        if (!/^(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(s)) return false;
        var month = parseInt(s.substring(0, 2), 10);
        var day = parseInt(s.substring(2, 4), 10);
        var days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        return day >= 1 && day <= days[month - 1];
    }

    function parseSimpleName(stem) {
        var m = String(stem == null ? "" : stem).match(/^(.*)_((?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?:_([1-9]\d*))?$/);
        if (!m) return null;
        if (!isValidSimpleMmdd(m[2])) return null;
        if (!m[1] || !trimStr(m[1])) return null;
        return { content: m[1], mmdd: m[2], seq: m[3] ? parseInt(m[3], 10) : 1 };
    }

    function formatSimpleStem(content, mmdd, seq) {
        var n = parseInt(seq, 10) || 1;
        return n <= 1 ? (content + "_" + mmdd) : (content + "_" + mmdd + "_" + n);
    }

    function simplePrefixList(prefixes) {
        var list = [];
        var seen = {};
        function addOne(v) {
            var s = simpleSanitizeContent(v);
            if (!s) return;
            var key = s.toLowerCase();
            if (seen[key]) return;
            seen[key] = true;
            list.push(s);
        }
        if (prefixes instanceof Array) {
            for (var i = 0; i < prefixes.length; i++) addOne(prefixes[i]);
        } else {
            addOne(prefixes);
        }
        for (var a = 0; a < list.length; a++) {
            for (var b = a + 1; b < list.length; b++) {
                if (list[b].length > list[a].length) {
                    var tmp = list[a]; list[a] = list[b]; list[b] = tmp;
                }
            }
        }
        return list;
    }

    function simpleStripTrailingStandard(sIn) {
        var s = String(sIn || "");
        for (var i = 0; i < 4; i++) {
            var before = s;
            s = s.replace(/_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$/i, "");
            s = s.replace(/_\d{8}_\d{2,3}(?:_.*)?$/, "");
            s = s.replace(/[. ]+$/, "");
            if (s === before) break;
        }
        return s;
    }

    function simpleContentName(raw, prefixes, fallback) {
        var s = simpleSanitizeContent(raw);
        var original = s;
        if (!s) return simpleSanitizeContent(fallback);
        var full = s.match(/^.+?_(?:AE|CG|BL)_(.+)_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$/i);
        if (full && simpleSanitizeContent(full[1])) s = simpleSanitizeContent(full[1]);
        var draft = s.match(/^(.+)_\d{8}_\d{2,3}$/);
        if (draft && simpleSanitizeContent(draft[1])) s = simpleSanitizeContent(draft[1]);
        s = simpleStripTrailingStandard(s);
        var marked = s.match(/^.+?_(?:AE|CG|BL)_(.+)$/i);
        if (marked && simpleSanitizeContent(marked[1])) s = simpleSanitizeContent(marked[1]);
        var list = simplePrefixList(prefixes);
        for (var i = 0; i < list.length; i++) {
            var p = list[i];
            var guard = 0;
            while (guard++ < 3) {
                if (s.length > p.length && s.substring(0, p.length).toLowerCase() === p.toLowerCase() && s.charAt(p.length) === "_") {
                    s = simpleSanitizeContent(s.substring(p.length + 1));
                } else {
                    break;
                }
            }
        }
        s = simpleStripTrailingStandard(s);
        s = simpleSanitizeContent(s);
        if (s) return s;
        var fb = simpleSanitizeContent(fallback);
        if (fb) return fb;
        return original;
    }

    function simplePrefixesForProject(projPath, prefix) {
        var arr = [];
        if (prefix) arr.push(prefix);
        try {
            var meta = readProjectMeta(projPath);
            if (meta) {
                if (meta.filePrefix) arr.push(meta.filePrefix);
                if (meta.clientName) arr.push(meta.clientName);
                if (meta.projectName) arr.push(meta.projectName);
            }
        } catch (eMeta) {}
        return arr;
    }

    /* ---------- 渲染队列占名 ---------- */
    function outputPathKey(p) {
        return normalizePath(p).replace(/\/+/g, "/").replace(/\/+$/, "").toLowerCase();
    }

    // 序列帧名 name_[####] 只取前面的部分
    function stripFramePattern(stem) {
        var s = String(stem || "");
        var idx = s.search(/\[#+\]/);
        return idx > 0 ? s.substring(0, idx).replace(/[_.\- ]+$/, "") : s;
    }

    function outputStemKey(p) {
        var k = outputPathKey(p);
        var dot = k.lastIndexOf(".");
        if (dot > k.lastIndexOf("/") + 1) k = k.substring(0, dot);
        return stripFramePattern(k);
    }

    // 剪贴板兜底给出的路径，整个 AE 会话内有效
    function sessionReservedOutputs() {
        try {
            if (!($.global.__pstReservedOutputs instanceof Array)) $.global.__pstReservedOutputs = [];
            return $.global.__pstReservedOutputs;
        } catch (eRes) { return []; }
    }

    function isPendingRqStatus(st) {
        if (typeof RQItemStatus === "undefined" || !RQItemStatus) return false;
        return st === RQItemStatus.QUEUED || st === RQItemStatus.RENDERING ||
            st === RQItemStatus.NEEDS_OUTPUT || st === RQItemStatus.WILL_CONTINUE;
    }

    /* 收集渲染队列中尚未完成的输出路径。excludeItem 为刚添加的项。 */
    function collectQueuedOutputs(excludeItem) {
        var out = [];
        try {
            var rq = app.project.renderQueue;
            var total = rq.numItems;
            for (var i = 1; i <= total; i++) {
                try {
                    // 新添加的项总在队列末尾，按序号排除，避免比较宿主对象引用
                    if (excludeItem && i === total) continue;
                    var item = rq.item(i);
                    if (!item) continue;
                    if (!isPendingRqStatus(item.status)) continue;
                    var mods = item.numOutputModules;
                    for (var j = 1; j <= mods; j++) {
                        try {
                            var f = item.outputModule(j).file;
                            if (f && f.fsName) out.push(normalizePath(f.fsName));
                        } catch (eMod) {}
                    }
                } catch (eItem) {}
            }
        } catch (eRq) {}
        var extra = sessionReservedOutputs();
        for (var x = 0; x < extra.length; x++) out.push(extra[x]);
        return out;
    }

    function reservedNamesInDir(dirPath, reserved) {
        var names = [];
        if (!reserved || !reserved.length) return names;
        var dirKey = outputPathKey(dirPath);
        for (var i = 0; i < reserved.length; i++) {
            var full = normalizePath(reserved[i]);
            var cut = full.lastIndexOf("/");
            if (cut > 0 && outputPathKey(full.substring(0, cut)) === dirKey) names.push(full.substring(cut + 1));
        }
        return names;
    }

    function isOutputReserved(fullPath, reserved) {
        if (!reserved) return false;
        var key = outputPathKey(fullPath);
        for (var i = 0; i < reserved.length; i++) {
            var r = outputPathKey(reserved[i]);
            if (r === key) return true;
            if (/\[#+\]/.test(r) && outputStemKey(r) === outputStemKey(key)) return true;
        }
        return false;
    }

    function getNextSimpleSeqInDir(dirPath, content, mmdd, reserved) {
        var folder = new Folder(normalizePath(dirPath));
        var maxSeq = 0;
        var want = String(content || "").toLowerCase();
        function consider(stem) {
            var sp = parseSimpleName(stem);
            if (sp && sp.content.toLowerCase() === want && sp.mmdd === mmdd && sp.seq > maxSeq) maxSeq = sp.seq;
        }
        function stemOf(nm) {
            var dot = nm.lastIndexOf(".");
            return dot > 0 ? nm.substring(0, dot) : nm;
        }
        if (folder.exists) {
            var files = folder.getFiles();
            for (var i = 0; i < files.length; i++) {
                var nm = safeDecodeUri(files[i].name);
                consider((files[i] instanceof File) ? stemOf(nm) : nm);
            }
        }
        var taken = reservedNamesInDir(dirPath, reserved);
        for (var t = 0; t < taken.length; t++) consider(stripFramePattern(stemOf(taken[t])));
        return maxSeq + 1;
    }

    function resolveSimpleTargetInDir(dirPath, content, mmdd, ext, reserved) {
        var seq = getNextSimpleSeqInDir(dirPath, content, mmdd, reserved);
        var baseDir = normalizePath(dirPath).replace(/\/+$/, "");
        for (var guard = 0; guard < 10000; guard++) {
            var stem = formatSimpleStem(content, mmdd, seq);
            var fileName = stem + (ext || "");
            var fullPath = baseDir + "/" + fileName;
            if (!(new File(fullPath)).exists && !(new Folder(fullPath)).exists && !isOutputReserved(fullPath, reserved)) {
                return { seq: seq, stem: stem, fileName: fileName, fullPath: fullPath };
            }
            seq++;
        }
        var stemFallback = formatSimpleStem(content, mmdd, seq);
        var nameFallback = stemFallback + (ext || "");
        return { seq: seq, stem: stemFallback, fileName: nameFallback, fullPath: baseDir + "/" + nameFallback };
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

    function getV3ConfigPath() {
        var appData = "";
        try { appData = $.getenv("APPDATA"); } catch (e0) { appData = ""; }
        if (!appData) {
            try { if (Folder.userData) appData = Folder.userData.fsName; } catch (e1) {}
        }
        if (!appData) return "";
        return normalizePath(trimStr(appData)).replace(/\/+$/, "") + "/项目规范助手/config.json";
    }

    function getGlobalConfigPath() {
        // RC26：优先读写 v3 桌面端配置（%APPDATA%\项目规范助手\config.json），
        // 与桌面端切换当前项目共用同一份配置；未装/未运行过 v3 时回退旧版工具目录 config.json。
        var v3Path = getV3ConfigPath();
        if (v3Path && ((new File(v3Path)).exists || (new File(v3Path + STORE_SWAP_SUFFIX)).exists)) return v3Path;
        var root = resolveToolRoot();
        return root ? (root + "/config.json") : "";
    }

    function loadGlobalConfig() {
        var cfgPath = getGlobalConfigPath();
        var cfg = cfgPath ? readJsonFileChecked(cfgPath, isPlainObject).data : null;
        if (!cfg || typeof cfg !== "object" || (cfg instanceof Array)) {
            // RC26：v3 配置损坏/为空时回退旧版工具目录配置，不直接丢成默认值
            var v3Path = getV3ConfigPath();
            var root = resolveToolRoot();
            var legacyPath = root ? (root + "/config.json") : "";
            if (v3Path && cfgPath === v3Path && legacyPath) {
                var legacyCfg = parseJsonSafe(readTextFile(legacyPath));
                if (legacyCfg && typeof legacyCfg === "object" && !(legacyCfg instanceof Array)) cfg = legacyCfg;
            }
        }
        if (!cfg || typeof cfg !== "object" || (cfg instanceof Array)) cfg = {};
        if (!cfg.projectsRoot) cfg.projectsRoot = "";
        if (typeof cfg.defaultAuthor !== "string") cfg.defaultAuthor = "";
        if (typeof cfg.lastProjectPath !== "string") cfg.lastProjectPath = "";
        if (typeof cfg.defaultResolution !== "string" || !cfg.defaultResolution) cfg.defaultResolution = "1080p";
        cfg.namingModeEngineering = normalizeNamingMode(cfg.namingModeEngineering);
        cfg.namingModeOutput = normalizeNamingMode(cfg.namingModeOutput);
        return cfg;
    }

    // 在锁内重读磁盘配置，只修改 patch 里的键
    function patchGlobalConfig(patch) {
        var cfgPath = getGlobalConfigPath();
        if (!cfgPath) {
            throw new Error("未定位到 ProjectSpecTool 工具目录。\n请先运行一次《项目规范助手.exe》或执行一键安装脚本。");
        }
        var wasFresh = false;
        try { wasFresh = (_appliedConfigSig === null || _appliedConfigSig === currentConfigSignature()); } catch (eSig0) {}
        var saved = updateJsonFile(cfgPath, {
            label: "配置文件",
            category: "config",
            validate: isPlainObject,
            minIntervalMs: 10 * 60 * 1000,
            defaults: function () { return {}; }
        }, function (cfg) {
            for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) cfg[k] = patch[k];
        });
        // 写入前已有外部改动时保留旧签名，让面板随后刷新
        if (wasFresh) { try { _appliedConfigSig = currentConfigSignature(); } catch (eSigWrite) {} }
        return saved;
    }

    // 配置签名：轻量心跳/动作前比对 config.json 路径与内容，桌面端切换项目根目录后无需重启面板
    var _appliedConfigSig = null;
    var _appliedProjectsRoot = null;
    var _rootRemapActive = false;
    function normalizeRootKey(rootPath) {
        return normalizePath(rootPath || "").replace(/\/+$/, "").toLowerCase();
    }
    function currentConfigSignature() {
        var cfgPath = getGlobalConfigPath();
        if (!cfgPath) return "";
        var raw = readTextFile(cfgPath);
        return cfgPath + "\n" + (raw === null ? "" : raw);
    }

    // === 当前打开工程状态上报（桌面端悬浮球速记面板读取 current_engineering_ae[.<instance>].json） ===
    // RC45：_qnStatusActive 只表示「本脚本会话曾启动且未调用 stopEngineeringStatus」。
    // 真机事实（2026-12-24 复核）：停靠面板关闭不触发 onClose/stop，_qnStatusActive 仍保持 true（旧会话任务停、闭包在但不再跑），
    // 因此它不能代表面板可见/定时器仍在工作；关闭面板后的恢复判定只能靠状态文件是否推进 + 桌面端强信号。
    var _qnStatusActive = false;
    // RC45：面板窗口引用（用于 best-effort 可见性信号；真机未验证前 unknown/false 一律不自动恢复）
    var _qnStatusWin = null;
    // RC41：面板会话标识（含实例唯一随机段，跨面板重开/脚本重载也不复用）；旧会话残留回调 gen 不匹配即空转/自取消
    var _qnStatusGen = "";
    var _qnStatusGenSeq = 0;
    var _qnStatusReported = false;
    var _qnStatusLastPath = null;
    var _qnStatusLastAt = 0;
    // RC41 补充2：心跳 8s→60s（桌面端 TTL 按宿主区分：AE 180s ≈ 3 次心跳，C4D/Blender 60s）；
    // 切换工程/保存/标题变化仍立即写状态文件，不等心跳
    var _qnStatusHeartbeatMs = 60000;
    // 固定名兼容镜像只在内容变化（切换/保存/标题/项目变化）时写；心跳周期只写实例文件
    var _qnStatusMirrorWritten = false;
    var _qnStatusMirrorPath = "";
    var _qnStatusMirrorKey = "";
    // RC41：心跳调度可靠化（重复任务优先 + 一次性自预约兜底链 + 独立 watchdog + 重入保护）
    var _qnStatusTickIntervalMs = 2000;
    var _qnStatusExternalFreshMs = 6000; // RC45：外部 revive 判定「心跳仍新鲜」阈值（跳过无谓重挂）
    var _qnStatusWatchdogIntervalMs = 5000;
    var _qnStatusWatchdogStaleMs = 6500;
    var _qnStatusWatchdogRescueMs = 15000;
    var _qnStatusRepeatOk = false;
    var _qnStatusOneShotPending = false;
    var _qnStatusTickBusy = false;
    var _qnStatusLastTickAt = 0;
    var _qnStatusWatchdogRepeatOk = false;
    var _qnStatusWatchdogPending = false;
    // RC42：taskID 全链路数字化（AE app.scheduleTask 返回数字 id，cancelTask 只接受数字 id；
    // 传字符串会被宿主静默中止调用函数）。0 表示宿主未返回数字 id（旧/假宿主），取消时跳过。
    var _qnStatusTickTaskId = 0;
    var _qnStatusTickTaskIsRepeat = false;
    var _qnStatusTickOneShotId = 0;
    var _qnStatusWatchdogTaskId = 0;
    var _qnStatusWatchdogTaskIsRepeat = false;
    var _qnStatusWatchdogOneShotId = 0;
    // RC42 fix1：一次性兜底任务调度时间戳（无数字 id 宿主判断 pending 是否新鲜/丢拍；新鲜 pending 不重复重挂）
    var _qnStatusTickOneShotAt = 0;
    var _qnStatusWatchdogOneShotAt = 0;
    var _qnStatusTickOneShotStaleMs = 5000;
    var _qnStatusWatchdogOneShotStaleMs = 10000;
    // RC42：busy 时间戳重入保护（宿主静默中止导致 finally 不执行时，30s 后自愈重置）
    var _qnStatusTickBusyAt = 0;
    var _qnStatusTickBusyStaleMs = 30000;
    var _qnStatusLastWatchdogAt = 0;
    var _qnStatusEnsureLastAt = 0;
    // RC44：启动自动恢复会话自愈——链式一次性 probe 阶梯 + 周期 probe pulse 兜底（数字 id、registry 同步、stop 取消）
    //  - boot/doc 阶梯改为「上一条真正触发后再排下一条」的链式一次性任务（不再启动时一次预排全部）；
    //  - 独立 repeat 的 probe pulse（15s）周期巡检：清理过期未触发记录（missed）、推进被丢弃的链步、
    //    补挂 tail probe，并在 tick/watchdog 失联时恢复它们（宿主清空全部 pending 一次性任务时仍可自愈）；
    //  - tail probe 触发后续挂下一条形成长期低开销尾链；全部任务同样参与 registry/restart/stop 数字 id 取消。
    var _qnStatusBootstrapProbeDelaysMs = [3000, 8000, 15000, 30000, 60000];
    var _qnStatusDocProbeDelaysMs = [1200, 3000, 6000, 12000, 24000];
    var _qnStatusProbeTailMs = 30000;
    var _qnStatusProbeOverdueGraceMs = 5000;
    var _qnStatusProbeSeq = 0;
    var _qnStatusProbeTasks = [];
    var _qnStatusProbeLastAt = 0;
    var _qnStatusProbeLastTag = "";
    var _qnStatusProbeFireCount = 0;
    var _qnStatusLastDocSwitchAt = 0;
    // RC44 review fix：链式阶梯状态（getter/setter 按 source 访问；null 表示无进行中阶梯）
    // chain.id 唯一标识一轮阶梯：probe 记录带 chainId，避免新一轮阶梯误把旧轮记录的触发当成自己的步进
    var _qnStatusProbeChainBoot = null;
    var _qnStatusProbeChainDoc = null;
    var _qnStatusProbeChainSeq = 0;
    // RC44 review4 P3-4：boot 阶梯是否已完整走完（非首次打开整轮重挂后不再从 step0 重开，改用 tail/短链）
    var _qnStatusBootProbeDone = false;
    var _qnStatusProbeMaintAt = 0;
    // RC44 review fix：独立周期 probe pulse（repeat 任务；即使 pending 一次性任务被宿主全部清空也能兜底）
    var _qnStatusProbePulseMs = 15000;
    var _qnStatusProbePulseStaleMs = 35000;
    var _qnStatusProbePulseTaskId = 0;
    var _qnStatusProbePulseIsRepeat = false;
    var _qnStatusProbePulseToken = "";
    var _qnStatusProbePulseTokenSeq = 0;
    var _qnStatusProbePulseLastAt = 0;
    var _qnStatusProbePulseFireCount = 0;
    // RC44 review2：不支持 repeat 的宿主上 pulse 挂载失败后的退避（避免每次 ensure 都重试/刷日志）
    var _qnStatusProbePulseLastFailAt = 0;
    var _qnStatusProbePulseRetryAt = 0;
    var _qnStatusProbePulseFailCount = 0;
    var _qnStatusProbePulseRetryMs = 60000;
    // RC44 review2：启动后首次「无工程/未保存 → 打开工程」时主动重挂全部任务（新数字 id；只在首次做一次）
    var _qnStatusFirstOpenRemountDone = false;
    var _qnStatusFirstOpenRemountAt = 0;
    var _qnStatusFirstOpenRemountCount = 0;
    // RC44 review3：面板事件快速失联检测与整轮重挂（不再只等旧 6.5s/15s/35s 阈值），
    // 以及首次打开重挂的延迟执行（tick/docCheck 路径不 cancel 当前正在执行的 tick 自身）
    var _qnStatusStartedAt = 0;
    var _qnStatusLastFullRemountAt = 0;
    // RC44 review4 P2-1：面板快检不在 tick 单独 >3s 时整轮重挂——tick 显著延迟(>6s)且 watchdog/pulse/
    // probe 链等旁证也失联才整轮重挂；否则只轻量补挂 tick / 等下一拍。healthy tick 抖动 3.5~4s 不取消存活任务。
    var _qnStatusPanelTickStaleMs = 6000;
    var _qnStatusPanelWatchdogStaleMs = 7500;
    var _qnStatusPanelPulseStaleMs = 22500;
    var _qnStatusHostClearStartMs = 10000;
    var _qnStatusHostClearEndMs = 15000;
    // RC44 review4 P3-3：cut 收到 startedAt+10000（不再 10.5s 重叠），并有最小重挂间隔，避免首开与清窗双重重挂
    var _qnStatusHostClearRemountCutMs = 10000;
    var _qnStatusFullRemountMinGapMs = 1000;
    // RC44 review4 P2-2：面板事件早到（清空后 tickAge<3s / deferred fresh 窗口）安排短延迟独立复核一次性任务；
    // 复核发现 tick 确实未在预期到期点后再触发（等 watchdog/pulse 旁证或超时确认）才整轮恢复，不因一次延迟误重挂
    var _qnStatusRecheckId = 0;
    var _qnStatusRecheckPending = false;
    var _qnStatusRecheckAt = 0;
    var _qnStatusRecheckStartAt = 0;
    var _qnStatusRecheckTargetAt = 0;
    var _qnStatusRecheckToken = "";
    var _qnStatusRecheckSeq = 0;
    var _qnStatusRecheckBaselineTickAt = 0;
    var _qnStatusRecheckReason = "";
    var _qnStatusRecheckSource = "";
    var _qnStatusRecheckDeferred = false;
    var _qnStatusRecheckChecks = 0;
    var _qnStatusPanelRecheckMinAgeMs = 400;
    var _qnStatusPanelRecheckSlackMs = 300;
    var _qnStatusPanelRecheckMaxDelayMs = 1300;
    var _qnStatusPanelRecheckMinDelayMs = 300;
    var _qnStatusPanelRecheckStepMs = 800;
    var _qnStatusPanelRecheckStaleMs = 10000;
    var _qnStatusPanelRecheckMaxWaitMs = 20000;
    var _qnStatusDeferredRemountId = 0;
    var _qnStatusDeferredRemountPending = false;
    var _qnStatusDeferredRemountAt = 0;
    var _qnStatusDeferredRemountToken = "";
    var _qnStatusDeferredRemountSeq = 0;
    var _qnStatusDeferredRemountReason = "";
    var _qnStatusDeferredRemountSource = "";
    var _qnStatusDeferredRemountArmDoc = false;
    var _qnStatusDeferredRemountIsFirstOpen = false;
    var _qnStatusDeferredRemountMs = 800;
    // RC44 review3 P3-1：被过期 prune 移除记录的 probe id 暂存这里，stop/restart/整轮重挂时按数字 id 取消，
    // 防止宿主只是延迟回调而非丢弃时 stop 后旧任务仍触发一次
    // RC44 review4 P3-2：并行记录 tag；orphan 延迟触发时按 tag 移除已触发 id，列表带上限避免会话内无限增长
    var _qnStatusPrunedProbeIds = [];
    var _qnStatusPrunedProbeTags = [];
    var _qnStatusPrunedProbeMax = 32;
    // RC44：挂载令牌——同 gen 旧任务若被宿主复活，因令牌过期直接忽略，保证只有最新一轮 tick/watchdog/pulse 在跑
    var _qnStatusTickToken = "";
    var _qnStatusTickTokenSeq = 0;
    var _qnStatusWatchdogToken = "";
    var _qnStatusWatchdogTokenSeq = 0;
    // RC42 fix1：上报连续失败退避（正常 tick force=false 至少间隔 5s 再试，避免每 tick 写盘；成功即恢复）
    var _qnStatusReportFailed = false;
    var _qnStatusReportFailedAt = 0;
    var _qnStatusReportFailBackoffMs = 5000;
    // 最近一次 reportCurrentEngineering 的返回结果（null=本次尚未调用），供 docCheck 区分 refresh 内部上报是否执行/成功
    var _qnLastReportOk = true;
    var _qnConfigCheck = null;
    var _qnStatusInstanceId = "";
    var _qnStatusActiveDocId = "";
    var _qnStatusActiveAtMs = 0;
    // 未保存新工程识别：同一次面板会话内跟随 app.project 对象引用给文档一个稳定 docId；
    // 同一未保存工程心跳/项目切换/标题变化保持 docId，未保存 -> 保存成功沿用同一 docId 供桌面端迁移待迁移备注
    var _qnStatusDocId = "";
    var _qnStatusDocSeq = 0;
    var _qnStatusDocKey = null;
    // RC43 修复：缓存的上一个 app.project 宿主引用仅用于 _qnSameProjectRef 比较；
    // 是否已缓存改由独立布尔标志判断，禁止对宿主引用直接做 === null / == 等比较
    // （真实 AE 切换工程后旧宿主引用失效，直接比较会抛"对象无效"且每轮在刷新缓存前中断）。
    var _qnStatusDocProject = null;
    var _qnStatusHasDocProjectRef = false;
    // RC39 修复：真实 AE 切换工程后旧 app.project 宿主引用可能失效，引用比较可能抛异常；
    // 记录连续比较失败次数，避免引用比较不可用时每次心跳都重新生成 docId。
    var _qnStatusRefNullStreak = 0;
    var _qnStatusProjectProvider = null;
    var _qnDocCheck = null;
    // 面板当前已同步的文档切换键（模块级：无工程心跳稳定为 "none"，避免每次 2 秒 tick 误判切换）
    var _qnPanelDocKey = null;
    // RC42 fix1：docCheck 拆分“面板刷新待重试”与“强制上报待重试”；上报失败按 5s 退避、最多 3 次后交给正常 tick/心跳
    var _qnDocSwitchPending = false;
    var _qnDocRefreshPending = false;
    var _qnDocReportPending = false;
    var _qnDocReportRetryAt = 0;
    var _qnDocReportAttempts = 0;
    var _qnDocReportRetryMs = 5000;
    var _qnDocReportMaxAttempts = 3;
    // 原生渲染队列（Ctrl+M）自动关联：按 RQ item 记录观测到的状态/开始时间/渲染开始时绑定的工程上下文
    var _qnRqItems = {};
    // 当前轮询所属文档作用域（docId）：app.project 切换后 docId 变化，据此清空旧队列记录并重建基线
    var _qnRqScope = null;
    var _qnRqNeedsBaseline = false;
    var _qnRqToleranceMs = 5000;
    var _qnRqRerenderFallbackMs = 30000;
    var _qnRqFreshUnseenWindowMs = 15000;
    // 台账签名缓存：按项目根缓存 { key: mtime:size, readBytes, sigs, seqBaselines }，同批 DONE 项共享，变化时优先读取尾部增量
    var _qnRqLedgerCache = {};

    function getStatusDir() {
        var cfgPath = getGlobalConfigPath();
        if (!cfgPath) return "";
        var idx = cfgPath.lastIndexOf("/");
        return idx > 0 ? cfgPath.substring(0, idx) : "";
    }

    // 旧固定名保留为兼容镜像（旧桌面端读取）；新桌面端优先读带实例标识的实例文件，避免同宿主多实例互相覆盖
    function getStatusFilePath() {
        var d = getStatusDir();
        return d ? (d + "/current_engineering_ae.json") : "";
    }

    function getStatusInstanceId() {
        if (!_qnStatusInstanceId) {
            _qnStatusInstanceId = "s" + (new Date()).getTime().toString(36) + "-" +
                Math.floor(Math.random() * 0x7fffffff).toString(36);
        }
        return _qnStatusInstanceId;
    }

    function getStatusInstanceFilePath() {
        var d = getStatusDir();
        return d ? (d + "/current_engineering_ae." + getStatusInstanceId() + ".json") : "";
    }

    function _qnRemoveStatusFile(path) {
        if (!path) return;
        try {
            var f = new File(path);
            if (f.exists) f.remove();
        } catch (eRemoveStatus) {}
    }

    // 只清理本实例状态文件；旧固定名镜像仅当其中 instanceId 属于本实例时才删除
    function _qnClearOwnStatusFiles() {
        _qnRemoveStatusFile(getStatusInstanceFilePath());
        var legacyPath = getStatusFilePath();
        if (legacyPath) {
            var owner = "";
            try {
                var obj = parseJsonSafe(readTextFile(legacyPath));
                if (obj && typeof obj.instanceId === "string") owner = obj.instanceId;
            } catch (eOwner) {}
            if (owner && owner === getStatusInstanceId()) _qnRemoveStatusFile(legacyPath);
        }
        _qnStatusActiveDocId = "";
        _qnStatusActiveAtMs = 0;
        // 清理后重置镜像缓存，下次上报无条件重建旧固定名镜像
        _qnStatusMirrorWritten = false;
        _qnStatusMirrorPath = "";
        _qnStatusMirrorKey = "";
    }

    function getActiveAepFsPath() {
        try {
            if (app.project && app.project.file && app.project.file.fsName) return String(app.project.file.fsName);
        } catch (e) {}
        return "";
    }

    function _qnHasOpenProject() {
        try { return !!(app.project); } catch (eHasProj) { return false; }
    }

    function _qnNewDocId() {
        _qnStatusDocSeq += 1;
        return "ae-" + (new Date()).getTime().toString(36) + "-" + _qnStatusDocSeq;
    }

    function _qnGetAppProject() {
        try { return app.project || null; } catch (eGetProj) { return null; }
    }

    // 安全比较 app.project 宿主对象引用：true/false 为确定结果；null 表示比较本身抛异常（旧宿主引用失效等）
    function _qnSameProjectRef(a, b) {
        try {
            if (a === b) return true;
            return false;
        } catch (eCmp) {
            return null;
        }
    }

    // RC43 修复：安全缓存当前 app.project 宿主引用；是否持有引用由布尔标志记录，
    // 任何宿主引用访问/赋值异常都在此吞掉并降级为"未持有引用"，绝不向调用方抛出。
    function _qnCacheStatusDocProjectRef(proj) {
        try {
            if (!proj) {
                _qnStatusDocProject = null;
                _qnStatusHasDocProjectRef = false;
                return false;
            }
            _qnStatusDocProject = proj;
            _qnStatusHasDocProjectRef = true;
            return true;
        } catch (eCacheProjRef) {
            try { _qnStatusDocProject = null; } catch (eCacheProjRefNull) {}
            _qnStatusHasDocProjectRef = false;
            return false;
        }
    }

    // docId 规则（跟随 app.project 对象引用 + 文件路径/未保存键）：
    //  - 首次上报或 app.project 对象引用变化（同一面板会话内切到另一个未保存工程 / 已保存 -> 未保存 / 打开另一已保存工程）重新生成；
    //  - 同一工程引用下心跳、项目下拉切换、标题变化保持 docId；
    //  - 同一工程引用下未保存 -> 保存成功（filePath 空变非空）沿用同一 docId；
    //  - 同一工程引用下已保存 -> 未保存、已保存 -> 另一已保存文件重新生成。
    // RC39 修复：每次调用都把缓存引用刷新为当前 app.project（旧引用失效后不再持续比较失败）；
    // 引用比较抛异常时视为已切换工程生成新 docId，连续失败则退回只按路径/未保存键判断，绝不抛出中断状态上报。
    // RC43 修复：不再对缓存的 _qnStatusDocProject 做 === null 等直接比较（改查 _qnStatusHasDocProjectRef 标志），
    // 旧引用只交给 _qnSameProjectRef 比较，且无论比较是否抛异常都在当轮刷新缓存引用；函数体整体兜底不向外抛异常。
    function getStatusDocId(filePath) {
        var curKey = "unsaved";
        var curProj = null;
        try {
            var fpKey = "";
            try { fpKey = filePath ? normalizePath(filePath).toLowerCase() : ""; } catch (eFpKey) { fpKey = ""; }
            curKey = fpKey ? ("file:" + fpKey) : "unsaved";
            curProj = _qnGetAppProject();
        } catch (eDocIdPre) {
            curProj = null;
        }
        try {
            if (!_qnStatusDocId) {
                _qnStatusDocId = _qnNewDocId();
                _qnStatusDocKey = curKey;
                _qnCacheStatusDocProjectRef(curProj);
                _qnStatusRefNullStreak = 0;
                return _qnStatusDocId;
            }
            if (!_qnStatusHasDocProjectRef) {
                // 尚未缓存有效工程引用（无工程恢复/缓存曾失效）：先刷新引用，再按路径/未保存键判断，避免每轮漂移 docId
                _qnCacheStatusDocProjectRef(curProj);
                if (_qnStatusDocKey === curKey) return _qnStatusDocId;
                if (_qnStatusDocKey === "unsaved" && curKey !== "unsaved") {
                    _qnStatusDocKey = curKey;
                    return _qnStatusDocId;
                }
                _qnStatusDocId = _qnNewDocId();
                _qnStatusDocKey = curKey;
                return _qnStatusDocId;
            }
            var sameRef = _qnSameProjectRef(curProj, _qnStatusDocProject);
            _qnCacheStatusDocProjectRef(curProj);
            if (sameRef === null) {
                _qnStatusRefNullStreak += 1;
                if (_qnStatusRefNullStreak <= 1) {
                    _qnStatusDocId = _qnNewDocId();
                    _qnStatusDocKey = curKey;
                    return _qnStatusDocId;
                }
                // 连续两次比较失败：宿主引用比较不可用，下面按路径/未保存键判断
            } else {
                _qnStatusRefNullStreak = 0;
                if (sameRef === false) {
                    _qnStatusDocId = _qnNewDocId();
                    _qnStatusDocKey = curKey;
                    return _qnStatusDocId;
                }
            }
            if (_qnStatusDocKey === curKey) return _qnStatusDocId;
            if (_qnStatusDocKey === "unsaved" && curKey !== "unsaved") {
                _qnStatusDocKey = curKey;
                return _qnStatusDocId;
            }
            _qnStatusDocId = _qnNewDocId();
            _qnStatusDocKey = curKey;
            return _qnStatusDocId;
        } catch (eDocIdAll) {
            try {
                _qnStatusRefNullStreak = 0;
                _qnCacheStatusDocProjectRef(curProj);
                if (!_qnStatusDocId) {
                    _qnStatusDocId = _qnNewDocId();
                    _qnStatusDocKey = curKey;
                }
                _qnStatusDebugLog("docId", "recover err=" + _qnStatusErrText(eDocIdAll));
            } catch (eDocIdRecover) {}
            return _qnStatusDocId || "";
        }
    }

    function _qnResetStatusDocIdentity() {
        _qnStatusDocId = "";
        _qnStatusDocKey = null;
        _qnStatusDocProject = null;
        _qnStatusHasDocProjectRef = false;
        _qnStatusRefNullStreak = 0;
        _qnStatusActiveDocId = "";
        _qnStatusActiveAtMs = 0;
    }

    function getUnsavedDocTitle() {
        try {
            if (app.project && app.project.name && typeof app.project.name === "string" && trimStr(app.project.name)) {
                return String(app.project.name);
            }
        } catch (eDocTitle) {}
        return "无标题项目";
    }

    function getStatusProjectInfo() {
        try {
            if (typeof _qnStatusProjectProvider === "function") {
                var info = _qnStatusProjectProvider();
                if (info && info.path) return { path: String(info.path), name: String(info.name || "") };
            }
        } catch (eProjInfo) {}
        return { path: "", name: "" };
    }

    // targetPath 非空写正常已保存状态；unsavedInfo 存在写未保存新工程状态（filePath 为空、unsaved:true）；
    // 两者都没有则删除状态文件（无工程/面板关闭）。
    // RC41：心跳周期只写实例文件（紧凑单行 JSON）；旧固定名兼容镜像只在语义内容变化
    // （切换工程/未保存状态/保存/标题或项目变化）时写，心跳不重写。
    function writeEngineeringStatus(targetPath, unsavedInfo) {
        var statusPath = getStatusFilePath();
        if (!statusPath) return false;
        try {
            if (!targetPath && !unsavedInfo) {
                _qnClearOwnStatusFiles();
                return true;
            }
            var now = new Date();
            var nowMs = now.getTime();
            var docId = unsavedInfo ? String(unsavedInfo.docId || "") : getStatusDocId(targetPath);
            // activeAtMs 只在活动文档真正切换（docId 变化）或首次激活时更新；心跳只刷新 updatedAtMs
            var statusDocKey = docId || ("path:" + normalizePath(unsavedInfo ? "" : targetPath).toLowerCase());
            if (!_qnStatusActiveAtMs || _qnStatusActiveDocId !== statusDocKey) {
                _qnStatusActiveDocId = statusDocKey;
                _qnStatusActiveAtMs = nowMs;
            }
            var activeAtMs = _qnStatusActiveAtMs;
            var instanceId = getStatusInstanceId();
            var instancePath = getStatusInstanceFilePath();
            var docTitle = unsavedInfo
                ? String(unsavedInfo.title || "无标题项目")
                : (function (p) {
                    var s = String(p || "");
                    return s.substring(Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\")) + 1) || s;
                })(targetPath);
            var docProjectPath = unsavedInfo ? String(unsavedInfo.projectPath || "") : "";
            var docProjectName = unsavedInfo ? String(unsavedInfo.projectName || "") : "";
            var pinfoSaved = unsavedInfo ? null : getStatusProjectInfo();
            var topProjectPath = unsavedInfo ? docProjectPath : String(pinfoSaved.path || "");
            var topProjectName = unsavedInfo ? docProjectName : String(pinfoSaved.name || "");
            // 多开识别：AE 每实例仅一个打开工程；保留旧顶层字段，追加 activeDocId/activeAtMs/docs 供桌面端聚合
            var docsJson = "[{\"docId\":\"" + jsonEscape(docId) +
                "\",\"filePath\":\"" + jsonEscape(unsavedInfo ? "" : targetPath) +
                "\",\"unsaved\":" + (unsavedInfo ? "true" : "false") +
                ",\"title\":\"" + jsonEscape(docTitle) +
                "\",\"projectPath\":\"" + jsonEscape(topProjectPath) +
                "\",\"projectName\":\"" + jsonEscape(topProjectName) +
                "\",\"active\":true,\"updatedAtMs\":" + nowMs +
                ",\"activeAtMs\":" + activeAtMs + "}]";
            var payloadHead = unsavedInfo
                ? ("{\"host\":\"ae\",\"filePath\":\"\",\"unsaved\":true,\"title\":\"" + jsonEscape(docTitle) +
                    "\",\"projectPath\":\"" + jsonEscape(topProjectPath) +
                    "\",\"projectName\":\"" + jsonEscape(topProjectName) +
                    "\",\"docId\":\"" + jsonEscape(docId) + "\",")
                : ("{\"host\":\"ae\",\"filePath\":\"" + jsonEscape(targetPath) +
                    "\",\"unsaved\":false,\"projectPath\":\"" + jsonEscape(topProjectPath) +
                    "\",\"projectName\":\"" + jsonEscape(topProjectName) +
                    "\",\"docId\":\"" + jsonEscape(docId) + "\",");
            var payload = payloadHead +
                "\"instanceId\":\"" + jsonEscape(instanceId) + "\"," +
                "\"activeDocId\":\"" + jsonEscape(docId) + "\"," +
                "\"activeAtMs\":" + activeAtMs + "," +
                "\"docs\":" + docsJson + "," +
                "\"updatedAt\":\"" + getDateTimeSecStr(now) + "\"," +
                "\"updatedAtMs\":" + nowMs + "}\n";
            // 心跳周期只写实例文件
            if (instancePath) writeTextFile(instancePath, payload);
            // 旧固定名兼容镜像：仅在语义内容（不含 updatedAt/updatedAtMs 时间戳）变化时写
            var mirrorKey = statusPath + "|" + instanceId + "|" + (unsavedInfo ? "u" : "f") + "|" +
                normalizePath(targetPath || "").toLowerCase() + "|" + docId + "|" +
                (unsavedInfo ? docTitle : "") + "|" + normalizePath(topProjectPath || "").toLowerCase() + "|" +
                topProjectName + "|" + activeAtMs;
            if (!_qnStatusMirrorWritten || _qnStatusMirrorPath !== statusPath || _qnStatusMirrorKey !== mirrorKey) {
                writeTextFile(statusPath, payload);
                _qnStatusMirrorWritten = true;
                _qnStatusMirrorPath = statusPath;
                _qnStatusMirrorKey = mirrorKey;
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    // RC43 修复：整体兜底并记录失败阶段；任何宿主/内部异常都只让本次上报返回 false 并写
    // [report] err stage=<阶段> err=<错误>，不再把异常抛给心跳/切换检查导致状态永久卡死。
    function reportCurrentEngineering(force) {
        var stage = "init";
        try {
            var now = (new Date()).getTime();
            stage = "has-project";
            if (!_qnHasOpenProject()) {
                // 无打开的工程（未打开项目/已关闭文档）：沿用旧行为清除状态文件，并重置文档身份
                // RC41：无工程稳态（已清理过且上次签名已为空）不再每 2s tick 重复检查/读取状态目录
                var clearOk = true;
                var didClear = false;
                if (!force && _qnStatusReportFailed && (now - _qnStatusReportFailedAt) < _qnStatusReportFailBackoffMs) {
                    _qnStatusDebugLog("report", "result=skip-clear-backoff project=none");
                    _qnLastReportOk = true;
                    return true;
                }
                if (!_qnStatusReported || _qnStatusLastPath !== "" || _qnStatusReportFailed) {
                    didClear = true;
                    stage = "clear-write";
                    try {
                        if (writeEngineeringStatus("") === false) clearOk = false;
                    } catch (eClearWrite) {
                        clearOk = false;
                        _qnStatusDebugLog("report", "clear-err=" + _qnStatusErrText(eClearWrite) + " project=none");
                    }
                }
                stage = "clear-reset";
                _qnResetStatusDocIdentity();
                _qnPanelDocKey = "none";
                _qnRqReset();
                _qnStatusReported = true;
                _qnStatusLastPath = "";
                _qnStatusLastAt = now;
                if (clearOk) {
                    _qnStatusReportFailed = false;
                    _qnStatusReportFailedAt = 0;
                } else {
                    _qnStatusReportFailed = true;
                    _qnStatusReportFailedAt = now;
                }
                _qnLastReportOk = clearOk;
                _qnStatusDebugLog("report", "result=" + (clearOk ? (didClear ? "clear" : "clear-skip") : "fail") + " project=none");
                return clearOk;
            }
            stage = "active-path";
            var fp = getActiveAepFsPath();
            stage = "project-info";
            var pinfo = getStatusProjectInfo();
            var projPath = pinfo.path || "";
            var projName = pinfo.name || "";
            stage = "docId";
            var docId = getStatusDocId(fp);
            stage = "title";
            var title = fp ? "" : getUnsavedDocTitle();
            stage = "sig";
            var sig = fp
                ? ("file|" + normalizePath(fp).toLowerCase() + "|" + docId + "|" + normalizePath(projPath).toLowerCase() + "|" + projName)
                : ("unsaved|" + docId + "|" + title + "|" + normalizePath(projPath).toLowerCase() + "|" + projName);
            stage = "gate";
            if (!force) {
                if (_qnStatusReportFailed) {
                    if ((now - _qnStatusReportFailedAt) < _qnStatusReportFailBackoffMs) {
                        _qnStatusDebugLog("report", "result=skip-fail-backoff docId=" + docId + " unsaved=" + (fp ? 0 : 1));
                        _qnLastReportOk = true;
                        return true;
                    }
                } else if (_qnStatusReported && sig === _qnStatusLastPath && (now - _qnStatusLastAt) < _qnStatusHeartbeatMs) {
                    _qnStatusDebugLog("report", "result=skip-heartbeat docId=" + docId + " unsaved=" + (fp ? 0 : 1));
                    _qnLastReportOk = true;
                    return true;
                }
            }
            stage = "write";
            var writeOk = true;
            if (fp) {
                if (writeEngineeringStatus(fp) === false) writeOk = false;
            } else {
                if (writeEngineeringStatus("", {
                    title: title || "无标题项目",
                    projectPath: projPath,
                    projectName: projName,
                    docId: docId
                }) === false) writeOk = false;
            }
            _qnStatusReported = true;
            _qnStatusLastPath = sig;
            _qnStatusLastAt = now;
            if (writeOk) {
                _qnStatusReportFailed = false;
                _qnStatusReportFailedAt = 0;
            } else {
                _qnStatusReportFailed = true;
                _qnStatusReportFailedAt = now;
            }
            _qnLastReportOk = writeOk;
            _qnStatusDebugLog("report", "result=" + (writeOk ? (fp ? "write-file" : "write-unsaved") : "fail") + " docId=" + docId + " unsaved=" + (fp ? 0 : 1));
            return writeOk;
        } catch (eReport) {
            _qnLastReportOk = false;
            _qnStatusDebugLog("report", "err stage=" + stage + " err=" + _qnStatusErrText(eReport));
            return false;
        }
    }

    function _qnRqStatusKind(st) {
        try {
            if (typeof RQItemStatus !== "undefined" && RQItemStatus) {
                if (st === RQItemStatus.RENDERING) return "RENDERING";
                if (st === RQItemStatus.DONE) return "DONE";
                if (st === RQItemStatus.USER_STOPPED || st === RQItemStatus.ERR_STOPPED) return "STOPPED";
                if (st === RQItemStatus.QUEUED) return "QUEUED";
                if (st === RQItemStatus.NEEDS_OUTPUT) return "NEEDS_OUTPUT";
            }
        } catch (eRqEnum) {}
        var t = String(st === undefined || st === null ? "" : st).toUpperCase();
        if (t.indexOf("RENDERING") >= 0) return "RENDERING";
        if (t === "DONE" || t.indexOf("DONE") >= 0) return "DONE";
        if (t.indexOf("STOPPED") >= 0 || t.indexOf("ERR_") === 0) return "STOPPED";
        if (t.indexOf("QUEUED") >= 0) return "QUEUED";
        if (t.indexOf("NEEDS_OUTPUT") >= 0) return "NEEDS_OUTPUT";
        return "";
    }

    function _qnRqItemKey(item, idx) {
        try {
            if (item && item.id !== undefined && item.id !== null) return "id:" + String(item.id);
        } catch (eKey) {}
        // 无 id 的旧队列项：附带合成名降低队列增删后 idx 错位复用旧记录的概率（配合轮询结束清理已移除项）
        try {
            var cn = "";
            try { if (item && item.comp && item.comp.name) cn = String(item.comp.name); } catch (eCompKey) { cn = ""; }
            if (cn) return "nocomp:" + cn.toLowerCase() + ":" + String(idx);
        } catch (eKey2) {}
        return "idx:" + String(idx);
    }

    function _qnRqBaseName(fullPath) {
        var s = normalizePath(fullPath || "");
        var i = s.lastIndexOf("/");
        return i >= 0 ? s.substring(i + 1) : s;
    }

    function _qnRqDirName(fullPath) {
        var s = normalizePath(fullPath || "");
        var i = s.lastIndexOf("/");
        if (i < 0) return "";
        if (i === 0) return "/";
        if (i === 2 && s.charAt(1) === ":") return s.substring(0, 3);
        return s.substring(0, i);
    }

    function _qnRqAbsPath(p) {
        var s = normalizePath(trimStr(p));
        if (!s) return "";
        while (s.length > 1 && s.charAt(s.length - 1) === "/" && !/^[A-Za-z]:\/$/.test(s)) {
            s = s.substring(0, s.length - 1);
        }
        return s;
    }

    function _qnRqProducedSig(p) {
        try {
            if (!p || !p.kind) return "";
            var base = "";
            if (p.kind === "file") {
                base = p.external ? ("extfile|" + String(p.absPath || "").toLowerCase())
                    : ("file|" + String(p.relPath || "").toLowerCase());
            } else if (p.kind === "sequence") {
                base = p.external
                    ? ("extseq|" + String(p.absDir || "").toLowerCase() + "|" + String(p.prefix || "").toLowerCase())
                    : ("seq|" + String(p.dir || "").toLowerCase() + "|" + String(p.prefix || "").toLowerCase());
            } else {
                return "";
            }
            var mt = Math.round(Number(p.mtimeMs) || 0);
            var sz = Math.round(Number(p.size) || 0);
            var fc = Math.round(Number(p.frameCount) || 0);
            return base + "|" + mt + "|" + sz + "|" + fc + "|" + String(p.first || "");
        } catch (eSig) {
            return "";
        }
    }

    function _qnRqCopyMap(src) {
        var out = {};
        try {
            for (var k in src) {
                if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
            }
        } catch (eCopy) {}
        return out;
    }

    // 清空原生渲染队列跟踪状态（工程关闭/面板关闭时调用）；_qnRqScopeKey 为当前工程文档作用域标识
    function _qnRqReset() {
        _qnRqItems = {};
        _qnRqScope = null;
        _qnRqNeedsBaseline = false;
    }

    function _qnRqCurrentScope() {
        try {
            return "doc:" + String(getStatusDocId(getActiveAepFsPath()) || "");
        } catch (eRqScope) {
            return "";
        }
    }

    function _qnRqLedgerSeqKey(p) {
        try {
            if (!p || p.kind !== "sequence") return "";
            var pre = String(p.prefix || "").toLowerCase();
            if (p.external) {
                var ad = _qnRqAbsPath(p.absDir || "").toLowerCase();
                return ad ? ("extseq|" + ad + "|" + pre) : "";
            }
            var dd = normalizePath(p.dir || "").replace(/^\/+|\/+$/g, "").toLowerCase();
            return dd ? ("seq|" + dd + "|" + pre) : "";
        } catch (eKey) { return ""; }
    }

    function _qnRqCurrentSeqKey(projPath, dirFull, prefix) {
        try {
            var pre = String(prefix || "").toLowerCase();
            var rel = ledgerRelPath(projPath, dirFull);
            if (rel) {
                var rr = normalizePath(rel).replace(/^\/+|\/+$/g, "").toLowerCase();
                if (rr) return "seq|" + rr + "|" + pre;
            }
            var ad = _qnRqAbsPath(dirFull).toLowerCase();
            return ad ? ("extseq|" + ad + "|" + pre) : "";
        } catch (eCur) { return ""; }
    }

    function _qnRqParseLedgerText(text, sigs, seqBaselines) {
        try {
            var raw = stripBom(String(text || ""));
            var lines = raw.split("\n");
            for (var i = 0; i < lines.length; i++) {
                var line = String(lines[i] || "").replace(/\r$/, "");
                if (!trimStr(line)) continue;
                var ev = parseJsonSafe(line);
                if (!ev || ev.type !== "output" || !ev.produced) continue;
                var sig = _qnRqProducedSig(ev.produced);
                if (sig) sigs[sig] = true;
                var bk = _qnRqLedgerSeqKey(ev.produced);
                if (bk) {
                    var mt = Math.round(Number(ev.produced.mtimeMs) || 0);
                    if (!(seqBaselines[bk] >= mt)) seqBaselines[bk] = mt;
                }
            }
        } catch (eParse) {}
    }

    // 读取台账签名 + 已有序列基线（同 dir/prefix 历史产出的最大 mtimeMs），缓存命中不重读；变化时尝试 seek 只读追加尾部
    function _qnRqReadLedgerInfo(projPath) {
        var empty = { sigs: {}, seqBaselines: {} };
        try {
            if (!projPath) return empty;
            var root = normalizePath(projPath).replace(/\/+$/, "");
            if (!root) return empty;
            var lp = root + "/" + LEDGER_FILE_NAME;
            var f = new File(lp);
            if (!f.exists) {
                _qnRqLedgerCache[root] = null;
                return empty;
            }
            var st = ledgerStatFile(f, 0);
            var key = String(Math.round(Number(st.mtimeMs) || 0)) + ":" + String(Math.floor(Number(st.size) || 0));
            var prev = _qnRqLedgerCache[root];
            if (prev && prev.key === key) {
                return { sigs: _qnRqCopyMap(prev.sigs), seqBaselines: _qnRqCopyMap(prev.seqBaselines) };
            }
            var sigs = {};
            var seqBaselines = {};
            var usedIncremental = false;
            if (prev && prev.readBytes > 0 && st.size > prev.readBytes) {
                try {
                    var tf = new File(lp);
                    tf.encoding = "UTF-8";
                    if (tf.open("r")) {
                        var canSeek = false;
                        try { canSeek = (typeof tf.seek === "function"); } catch (eSeekType) { canSeek = false; }
                        if (canSeek) {
                            try {
                                tf.seek(prev.readBytes, 0);
                                var tail = tf.read();
                                tf.close();
                                if (tail !== null && tail !== undefined && String(tail).length > 0) {
                                    sigs = _qnRqCopyMap(prev.sigs);
                                    seqBaselines = _qnRqCopyMap(prev.seqBaselines);
                                    _qnRqParseLedgerText(tail, sigs, seqBaselines);
                                    usedIncremental = true;
                                }
                            } catch (eSeekRun) { try { tf.close(); } catch (eClose1) {} }
                        } else {
                            try { tf.close(); } catch (eClose2) {}
                        }
                    }
                } catch (eInc) { usedIncremental = false; }
            }
            if (!usedIncremental) {
                sigs = {};
                seqBaselines = {};
                var allText = readTextFile(lp);
                if (allText) _qnRqParseLedgerText(allText, sigs, seqBaselines);
            }
            _qnRqLedgerCache[root] = {
                key: key,
                readBytes: Math.floor(Number(st.size) || 0),
                sigs: sigs,
                seqBaselines: seqBaselines
            };
            return { sigs: _qnRqCopyMap(sigs), seqBaselines: _qnRqCopyMap(seqBaselines) };
        } catch (eRead) {
            return empty;
        }
    }

    // 枚举输出目录内所有匹配模板前缀/后缀/纯数字的帧（不按时间过滤），供快照 / freshDone 差异比较使用
    // RC41：可选 tick 内扫描缓存（同一次轮询内 DONE 登记与完成后快照复用同一次 getFiles/逐帧 stat）
    function _qnRqScanTemplateHits(dirFull, baseName, scanCache) {
        var cacheKey = "";
        try {
            if (scanCache) {
                cacheKey = normalizePath(dirFull).toLowerCase() + "|" + String(baseName || "").toLowerCase();
                if (Object.prototype.hasOwnProperty.call(scanCache, cacheKey)) return scanCache[cacheKey];
            }
        } catch (eScanKey) { cacheKey = ""; }
        var scanRes = _qnRqScanTemplateHitsRaw(dirFull, baseName);
        if (scanCache && cacheKey) {
            try { scanCache[cacheKey] = scanRes; } catch (eScanStore) {}
        }
        return scanRes;
    }

    function _qnRqScanTemplateHitsRaw(dirFull, baseName) {
        try {
            var parts = _qnRqTemplateParts(baseName);
            if (!parts || !parts.prefix) return null;
            var folder = new Folder(dirFull);
            if (!folder.exists) return { parts: parts, hits: [] };
            var files = null;
            try { files = folder.getFiles(); } catch (eFiles2) { files = null; }
            if (!files || !files.length) return { parts: parts, hits: [] };
            var preL = String(parts.prefix).toLowerCase();
            var sufL = String(parts.suffix).toLowerCase();
            var hits = [];
            for (var i = 0; i < files.length; i++) {
                var f = files[i];
                if (!f) continue;
                try { if (f instanceof Folder) continue; } catch (eFolder2) {}
                var nm = "";
                try { nm = safeDecodeUri(String(f.name || "")); } catch (eName2) { nm = String(f.name || ""); }
                if (!nm) continue;
                var nl = nm.toLowerCase();
                if (nl.indexOf(preL) !== 0) continue;
                if (sufL) {
                    if (nl.length < preL.length + sufL.length) continue;
                    if (nl.lastIndexOf(sufL) !== nl.length - sufL.length) continue;
                }
                var mid = nm.substring(parts.prefix.length, nm.length - parts.suffix.length);
                if (!mid || !/^\d+$/.test(mid)) continue;
                var st = ledgerStatFile(f);
                hits.push({
                    name: nm,
                    num: parseInt(mid, 10),
                    size: Math.floor(Number(st.size) || 0),
                    mtimeMs: Math.round(Number(st.mtimeMs) || 0)
                });
            }
            hits.sort(function (a, b) {
                if (a.num !== b.num) return a.num - b.num;
                var al = a.name.toLowerCase(), bl = b.name.toLowerCase();
                return al < bl ? -1 : (al > bl ? 1 : 0);
            });
            return { parts: parts, hits: hits };
        } catch (eScan2) {
            return null;
        }
    }

    function _qnRqSequenceInfoFromHits(scan, hits, dirFull) {
        try {
            if (!scan || !scan.parts || !hits || !hits.length) return null;
            var total = 0;
            var maxMt = 0;
            var exts = {};
            var extCount = 0;
            var singleExt = "";
            for (var j = 0; j < hits.length; j++) {
                total += hits[j].size;
                if (hits[j].mtimeMs > maxMt) maxMt = hits[j].mtimeMs;
                var e = ledgerExtOf(hits[j].name);
                if (e) {
                    if (!exts[e]) { exts[e] = true; extCount++; singleExt = e; }
                }
            }
            return {
                prefix: scan.parts.prefix,
                suffix: scan.parts.suffix,
                frameCount: hits.length,
                size: total,
                mtimeMs: maxMt,
                ext: extCount === 1 ? singleExt : "",
                first: hits[0].name,
                last: hits[hits.length - 1].name,
                dirFull: dirFull
            };
        } catch (eInfo) { return null; }
    }

    // freshDone 序列识别：优先按渲染前/上次完成文件快照差异（新增或 mtime/size 变化），其次台账同序列历史 mtime 基线；
    // 仅当完全没有基线（首次渲染且渲染期间未轮询到、也无历史台账）时才退回短时间窗口；该不可验证场景见交接真机验收。
    function _qnRqMatchSequenceFresh(dirFull, baseName, baselineFiles, ledgerBaseMtime, fallbackMinMtime, scanCache) {
        try {
            var scan = _qnRqScanTemplateHits(dirFull, baseName, scanCache);
            if (!scan || !scan.hits || !scan.hits.length) return null;
            var hasBaseline = !!baselineFiles;
            var picked = [];
            for (var i = 0; i < scan.hits.length; i++) {
                var h = scan.hits[i];
                if (hasBaseline) {
                    var old = null;
                    if (Object.prototype.hasOwnProperty.call(baselineFiles, h.name)) old = baselineFiles[h.name];
                    if (old &&
                        Math.round(Number(old.mtimeMs) || 0) === h.mtimeMs &&
                        Math.floor(Number(old.size) || 0) === h.size) continue;
                    picked.push(h);
                } else if (ledgerBaseMtime > 0) {
                    if (h.mtimeMs > ledgerBaseMtime) picked.push(h);
                } else if (h.mtimeMs >= fallbackMinMtime) {
                    picked.push(h);
                }
            }
            if (!picked.length) return null;
            return _qnRqSequenceInfoFromHits(scan, picked, dirFull);
        } catch (eFresh) { return null; }
    }

    // 输出模块当前落盘快照 / 指纹：用于检测两次轮询之间完成的重渲染，以及 freshDone 文件差异基线
    function _qnRqOutputSnapshot(item, scanCache) {
        var outputs = {};
        var fpParts = [];
        try {
            if (!item) return { fp: "", outputs: outputs };
            var modCount = 1;
            try {
                if (item.numOutputModules !== undefined && item.numOutputModules !== null) {
                    modCount = Math.floor(Number(item.numOutputModules));
                }
            } catch (eModN) { modCount = 1; }
            if (!(modCount > 0)) modCount = 1;
            for (var j = 1; j <= modCount; j++) {
                try {
                    var om = null;
                    try { om = item.outputModule(j); } catch (eOmG) { om = null; }
                    if (!om) continue;
                    var fobj = null;
                    try { fobj = om.file; } catch (eOmF) { fobj = null; }
                    if (!fobj) continue;
                    var rawFs = "";
                    try { rawFs = String(fobj.fsName || ""); } catch (eOmFs) { rawFs = ""; }
                    if (!trimStr(rawFs)) continue;
                    var fullPath = _qnRqAbsPath(rawFs);
                    if (!fullPath) continue;
                    var baseName = _qnRqBaseName(fullPath);
                    var key = normalizePath(fullPath).toLowerCase();
                    var tpl = _qnRqTemplateParts(baseName);
                    if (tpl && tpl.prefix) {
                        var dirFull = _qnRqDirName(fullPath);
                        var scan = _qnRqScanTemplateHits(dirFull, baseName, scanCache);
                        var files = {};
                        var count = 0;
                        var total = 0;
                        var maxMt = 0;
                        var firstName = "";
                        if (scan && scan.hits) {
                            for (var h = 0; h < scan.hits.length; h++) {
                                var hit = scan.hits[h];
                                files[hit.name] = { size: hit.size, mtimeMs: hit.mtimeMs };
                                count++;
                                total += hit.size;
                                if (hit.mtimeMs > maxMt) maxMt = hit.mtimeMs;
                                if (!firstName) firstName = hit.name;
                            }
                        }
                        outputs[key] = { kind: "template", files: files };
                        fpParts.push("t|" + normalizePath(dirFull).toLowerCase() + "|" + String(tpl.prefix).toLowerCase() + "|" + String(tpl.suffix).toLowerCase() + "|" + String(count) + "|" + String(total) + "|" + String(maxMt) + "|" + firstName);
                    } else {
                        var ex = false;
                        var sz = 0;
                        var mt = 0;
                        try {
                            var nf = new File(rawFs);
                            ex = !!nf.exists;
                            if (ex) {
                                var st = ledgerStatFile(nf, 0);
                                sz = Math.floor(Number(st.size) || 0);
                                mt = Math.round(Number(st.mtimeMs) || 0);
                            }
                        } catch (eStat) {}
                        outputs[key] = { kind: "file", exists: ex, size: sz, mtimeMs: mt };
                        fpParts.push("f|" + key + "|" + (ex ? "1" : "0") + "|" + String(sz) + "|" + String(mt));
                    }
                } catch (eOneMod) {}
            }
        } catch (eSnap) {}
        return { fp: fpParts.join(";"), outputs: outputs };
    }

    function _qnRqCaptureContext() {
        try {
            var fp = getActiveAepFsPath();
            var pinfo = getStatusProjectInfo();
            var docId = getStatusDocId(fp);
            var src = null;
            try {
                if (app.project && app.project.file && pinfo.path) {
                    src = ledgerBuildSource(pinfo.path, app.project.file);
                }
            } catch (eSrc) { src = null; }
            return {
                at: ledgerNowMs(),
                projectPath: pinfo.path || "",
                projectName: pinfo.name || "",
                docId: docId || "",
                unsaved: !fp,
                filePath: fp || "",
                source: src
            };
        } catch (eCtx) {
            return null;
        }
    }

    function _qnRqBuildFileProduced(projPath, fullPath, size, mtimeMs) {
        try {
            var ext = ledgerExtOf(fullPath);
            var rel = ledgerRelPath(projPath, fullPath);
            var out;
            if (rel) out = { kind: "file", relPath: rel };
            else out = { kind: "file", external: true, absPath: _qnRqAbsPath(fullPath) };
            if (ext) out.ext = ext;
            var sz = Math.floor(Number(size) || 0);
            if (!(sz >= 0)) sz = 0;
            var mt = Math.round(Number(mtimeMs) || 0);
            if (!(mt > 0)) mt = ledgerNowMs();
            out.size = sz;
            out.mtimeMs = mt;
            out.fp = { size: sz, mtimeMs: mt };
            return out;
        } catch (eBuildFile) {
            return null;
        }
    }

    function _qnRqBuildSequenceProduced(projPath, dirFull, prefix, info) {
        try {
            var relDir = ledgerRelPath(projPath, dirFull);
            var out;
            if (relDir) out = { kind: "sequence", dir: relDir, prefix: prefix };
            else out = { kind: "sequence", external: true, absDir: _qnRqAbsPath(dirFull), prefix: prefix };
            if (info.ext) out.ext = info.ext;
            out.frameCount = Math.floor(Number(info.frameCount) || 0);
            out.size = Math.floor(Number(info.size) || 0);
            if (info.first) out.first = info.first;
            if (info.last) out.last = info.last;
            var mt = Math.round(Number(info.mtimeMs) || 0);
            if (!(mt > 0)) mt = ledgerNowMs();
            out.mtimeMs = mt;
            out.fp = { size: out.size, mtimeMs: mt };
            return out;
        } catch (eBuildSeq) {
            return null;
        }
    }

    // 识别输出模块文件名模板：AE 常见 [####] / [###] / [##] / [#]，兼容 %04d 写法。
    function _qnRqTemplateParts(baseName) {
        try {
            var nm = safeDecodeUri(String(baseName || ""));
            var m = nm.match(/\[(#+)\]/);
            if (m) {
                return {
                    prefix: nm.substring(0, m.index),
                    suffix: nm.substring(m.index + m[0].length)
                };
            }
            var m2 = nm.match(/%0?(\d*)d/);
            if (m2) {
                return {
                    prefix: nm.substring(0, m2.index),
                    suffix: nm.substring(m2.index + m2[0].length)
                };
            }
            return null;
        } catch (eTpl) {
            return null;
        }
    }

    // 在输出目录按模板前缀/后缀/中间纯数字匹配实际帧，且 mtime >= 开始时间 - 容差；返回统计。
    // RC41：复用 _qnRqScanTemplateHits（带 tick 内缓存），与完成后的快照共用同一次目录扫描/逐帧 stat
    function _qnRqMatchSequence(dirFull, baseName, startedAtMs, toleranceMs, scanCache) {
        try {
            var scan = _qnRqScanTemplateHits(dirFull, baseName, scanCache);
            if (!scan || !scan.parts || !scan.parts.prefix || !scan.hits || !scan.hits.length) return null;
            var minMtime = Number(startedAtMs) - (Number(toleranceMs) || _qnRqToleranceMs);
            var picked = [];
            for (var i = 0; i < scan.hits.length; i++) {
                var h = scan.hits[i];
                if (!h || h.mtimeMs < minMtime) continue;
                picked.push(h);
            }
            if (!picked.length) return null;
            return _qnRqSequenceInfoFromHits(scan, picked, dirFull);
        } catch (eMatch) {
            return null;
        }
    }

    function _qnRqProcessItemDone(item, rec, scanCache) {
        try {
            if (!item || !rec) return;
            var ctx = rec.ctx || _qnRqCaptureContext();
            if (!ctx || !ctx.projectPath) return;
            var projPath = normalizePath(ctx.projectPath).replace(/\/+$/, "");
            if (!projPath) return;
            var startedAt = Number(rec.startedAt) || ledgerNowMs();
            var freshDone = !!rec.freshDone;
            var doneAt = Number(rec.doneAt) || ledgerNowMs();
            var minMtime = startedAt - _qnRqToleranceMs;
            var ledgerInfo = _qnRqReadLedgerInfo(projPath);
            var sigSet = ledgerInfo.sigs;
            var seqBaselines = ledgerInfo.seqBaselines || {};
            var baselineOutputs = rec.baselineOutputs || null;
            var events = [];
            var modCount = 1;
            try {
                if (item.numOutputModules !== undefined && item.numOutputModules !== null) {
                    modCount = Math.floor(Number(item.numOutputModules));
                }
            } catch (eModCount) { modCount = 1; }
            if (!(modCount > 0)) modCount = 1;
            for (var j = 1; j <= modCount; j++) {
                try {
                    var om = null;
                    try { om = item.outputModule(j); } catch (eOmGet) { om = null; }
                    if (!om) continue;
                    var fobj = null;
                    try { fobj = om.file; } catch (eOmFile) { fobj = null; }
                    if (!fobj) continue;
                    var rawFs = "";
                    try { rawFs = String(fobj.fsName || ""); } catch (eOmFs) { rawFs = ""; }
                    if (!trimStr(rawFs)) continue;
                    var fullPath = _qnRqAbsPath(rawFs);
                    if (!fullPath) continue;
                    var baseName = _qnRqBaseName(fullPath);
                    var tpl = _qnRqTemplateParts(baseName);
                    var modKey = normalizePath(fullPath).toLowerCase();
                    var baselineEntry = null;
                    if (baselineOutputs && Object.prototype.hasOwnProperty.call(baselineOutputs, modKey)) {
                        baselineEntry = baselineOutputs[modKey];
                    }
                    var produced = null;
                    if (tpl) {
                        if (tpl.prefix) {
                            var dirFull = _qnRqDirName(fullPath);
                            var info = null;
                            if (!freshDone) {
                                info = _qnRqMatchSequence(dirFull, baseName, startedAt, _qnRqToleranceMs, scanCache);
                            } else {
                                var baseFiles = (baselineEntry && baselineEntry.kind === "template") ? baselineEntry.files : null;
                                var seqKey = _qnRqCurrentSeqKey(projPath, dirFull, tpl.prefix);
                                var ledgerBaseMtime = (seqKey && seqBaselines[seqKey]) ? (Number(seqBaselines[seqKey]) || 0) : 0;
                                info = _qnRqMatchSequenceFresh(dirFull, baseName, baseFiles, ledgerBaseMtime, doneAt - _qnRqFreshUnseenWindowMs, scanCache);
                            }
                            if (info) {
                                produced = _qnRqBuildSequenceProduced(projPath, dirFull, info.prefix, info);
                            } else if (!freshDone) {
                                // DONE 但没有匹配到实际帧：保留模板路径并标记缺失，不伪造帧
                                produced = _qnRqBuildFileProduced(projPath, fullPath, 0, doneAt);
                            }
                        } else if (!freshDone) {
                            produced = _qnRqBuildFileProduced(projPath, fullPath, 0, doneAt);
                        }
                    } else {
                        var exists = false;
                        try { exists = (new File(rawFs)).exists; } catch (eExists) { exists = false; }
                        if (exists) {
                            var st = ledgerStatFile(fobj, doneAt);
                            var mt = Math.round(Number(st.mtimeMs) || 0);
                            var sz = Math.floor(Number(st.size) || 0);
                            if (freshDone) {
                                if (baselineEntry && baselineEntry.kind === "file") {
                                    // 与渲染前快照比较：新增文件或 mtime/size 变化才算本次新产出
                                    if (!baselineEntry.exists ||
                                        Math.round(Number(baselineEntry.mtimeMs) || 0) !== mt ||
                                        Math.floor(Number(baselineEntry.size) || 0) !== sz) {
                                        produced = _qnRqBuildFileProduced(projPath, fullPath, sz, mt);
                                    }
                                } else if (mt >= ledgerNowMs() - _qnRqRerenderFallbackMs) {
                                    produced = _qnRqBuildFileProduced(projPath, fullPath, sz, mt);
                                }
                            } else if (mt >= minMtime) {
                                produced = _qnRqBuildFileProduced(projPath, fullPath, sz, mt);
                            }
                        } else if (!freshDone) {
                            produced = _qnRqBuildFileProduced(projPath, fullPath, 0, doneAt);
                        }
                    }
                    if (!produced) continue;
                    var sig = _qnRqProducedSig(produced);
                    if (!sig || sigSet[sig]) continue;
                    sigSet[sig] = true;
                    var at = ledgerNowMs();
                    var ev = {
                        v: 1,
                        id: ledgerNewId(at, "ae"),
                        at: at,
                        type: "output",
                        host: "ae",
                        action: "ae_render",
                        state: "confirmed",
                        namingMode: getOutputNamingMode(),
                        source: ctx.source || null,
                        produced: produced,
                        status: "",
                        note: "",
                        linkedBy: "auto"
                    };
                    events.push(ev);
                } catch (eMod) {}
            }
            if (events.length) appendLedgerEvents(projPath, events);
        } catch (eDoneProc) {}
    }

    // RC41：稳态已处理 DONE 项的探测策略——彻底取消模板序列目录扫描：
    //  - 纯模板序列输出项：稳态零磁盘访问（不再每 tick 调 Folder.getFiles/逐帧 stat），
    //    重渲染依靠 AE 状态转换（QUEUED / RENDERING -> DONE）重新登记；
    //  - 普通文件输出项：仍每 tick 做轻量 exists/length/modified 检查（不列目录），用于兜底快速重渲染；
    //  - 文件+序列混合输出项：稳态只探测文件输出，仅当文件输出变化才触发一次完整快照/重新登记。
    function _qnRqOutputsHaveFile(outputs) {
        if (!outputs) return false;
        try {
            for (var k in outputs) {
                if (!Object.prototype.hasOwnProperty.call(outputs, k)) continue;
                var o = outputs[k];
                if (o && o.kind === "file") return true;
            }
        } catch (eHaveFile) {}
        return false;
    }

    function _qnRqFileFpFromOutputs(outputs) {
        if (!outputs) return "";
        try {
            var keys = [];
            for (var k in outputs) {
                if (!Object.prototype.hasOwnProperty.call(outputs, k)) continue;
                var o = outputs[k];
                if (o && o.kind === "file") keys.push(k);
            }
            keys.sort();
            var parts = [];
            for (var i = 0; i < keys.length; i++) {
                var kk = keys[i];
                var oo = outputs[kk];
                parts.push("f|" + kk + "|" + (oo.exists ? "1" : "0") + "|" +
                    String(Math.floor(Number(oo.size) || 0)) + "|" + String(Math.round(Number(oo.mtimeMs) || 0)));
            }
            return parts.join(";");
        } catch (eFileFp) {
            return "";
        }
    }

    // 稳态探测：只读普通文件输出（不列目录、跳过模板序列），返回与 _qnRqFileFpFromOutputs 同格式指纹
    function _qnRqProbeFileOutputsFp(item) {
        try {
            if (!item) return "";
            var modCount = 1;
            try {
                if (item.numOutputModules !== undefined && item.numOutputModules !== null) {
                    modCount = Math.floor(Number(item.numOutputModules));
                }
            } catch (eModN) { modCount = 1; }
            if (!(modCount > 0)) modCount = 1;
            var cur = {};
            for (var j = 1; j <= modCount; j++) {
                try {
                    var om = null;
                    try { om = item.outputModule(j); } catch (eOmG) { om = null; }
                    if (!om) continue;
                    var fobj = null;
                    try { fobj = om.file; } catch (eOmF) { fobj = null; }
                    if (!fobj) continue;
                    var rawFs = "";
                    try { rawFs = String(fobj.fsName || ""); } catch (eOmFs) { rawFs = ""; }
                    if (!trimStr(rawFs)) continue;
                    var fullPath = _qnRqAbsPath(rawFs);
                    if (!fullPath) continue;
                    var baseName = _qnRqBaseName(fullPath);
                    var tpl = _qnRqTemplateParts(baseName);
                    if (tpl && tpl.prefix) continue;
                    var key = normalizePath(fullPath).toLowerCase();
                    var ex = false;
                    var sz = 0;
                    var mt = 0;
                    try {
                        var nf = new File(rawFs);
                        ex = !!nf.exists;
                        if (ex) {
                            var st = ledgerStatFile(nf, 0);
                            sz = Math.floor(Number(st.size) || 0);
                            mt = Math.round(Number(st.mtimeMs) || 0);
                        }
                    } catch (eStat) {}
                    cur[key] = { kind: "file", exists: ex, size: sz, mtimeMs: mt };
                } catch (eOneMod) {}
            }
            return _qnRqFileFpFromOutputs(cur);
        } catch (eProbe) {
            return "";
        }
    }

    // 心跳内轮询 app.project.renderQueue：任何异常都吞掉，绝不影响心跳/面板/保存/备注。
    function _qnPollRenderQueue() {
        try {
            var proj = null;
            try { proj = app.project; } catch (eNoProj) { return; }
            if (!proj) return;
            // RC39 修复：跟踪当前工程文档作用域（docId 随 app.project 切换重新生成）。
            // 切换工程后 app.project.renderQueue 已换成新工程的队列，item id 从 1 重新编号：
            // 必须清空旧工程项记录（否则旧工程 RENDERING 记录会与新工程同 id 项串用、把新工程产出写进旧工程台账），
            // 并把新工程队列当前已有项仅采样为基线（旧 DONE 项绝不登记为新渲染）。
            var scope = _qnRqCurrentScope();
            if (!scope) return;
            if (_qnRqScope === null) {
                _qnRqScope = scope;
            } else if (scope !== _qnRqScope) {
                _qnRqScope = scope;
                _qnRqItems = {};
                _qnRqNeedsBaseline = true;
            }
            var rq = null;
            try { rq = proj.renderQueue; } catch (eNoRq) { return; }
            if (!rq) return;
            var n = 0;
            try { n = Math.floor(Number(rq.numItems) || 0); } catch (eNum) { _qnRqNeedsBaseline = false; return; }
            var baselinePass = _qnRqNeedsBaseline;
            _qnRqNeedsBaseline = false;
            if (!(n > 0)) return;
            var now = ledgerNowMs();
            var activeKeys = {};
            // RC41：同一次 tick 内 DONE 登记与完成后快照共享模板序列目录扫描（避免同一目录 getFiles/逐帧 stat 两次）
            var tickScanCache = {};
            for (var i = 1; i <= n; i++) {
                try {
                    var item = null;
                    try { item = rq.item(i); } catch (eItemGet) { item = null; }
                    if (!item) continue;
                    var key = scope + "||" + _qnRqItemKey(item, i);
                    activeKeys[key] = true;
                    var st = null;
                    try { st = item.status; } catch (eItemStatus) { st = null; }
                    var kind = _qnRqStatusKind(st);
                    if (!kind) continue;
                    var rec = _qnRqItems[key];
                    if (!rec) {
                        rec = {
                            lastKind: "", startedAt: 0, ctx: null, failed: false, doneHandled: false,
                            freshDone: false, doneAt: 0, doneFingerprint: "", doneOutputs: null,
                            doneFileFp: "", preDoneSnapshot: null, baselineOutputs: null
                        };
                        _qnRqItems[key] = rec;
                    }
                    if (baselinePass) {
                        // 切换工程后的首次轮询：只记录新工程队列当前状态作为基线，不登记任何已有产出
                        rec.lastKind = kind;
                        rec.startedAt = 0;
                        rec.ctx = null;
                        rec.failed = (kind === "STOPPED");
                        rec.doneHandled = (kind === "DONE");
                        rec.freshDone = false;
                        rec.doneAt = 0;
                        rec.doneFingerprint = "";
                        rec.doneOutputs = null;
                        rec.doneFileFp = "";
                        rec.preDoneSnapshot = null;
                        rec.baselineOutputs = null;
                        if (kind === "DONE") {
                            var baseSnap = _qnRqOutputSnapshot(item, tickScanCache);
                            rec.doneAt = now;
                            rec.doneFingerprint = baseSnap.fp;
                            rec.doneOutputs = baseSnap.outputs;
                            rec.doneFileFp = _qnRqFileFpFromOutputs(baseSnap.outputs);
                        } else if (kind === "QUEUED" || kind === "NEEDS_OUTPUT") {
                            rec.preDoneSnapshot = _qnRqOutputSnapshot(item, tickScanCache);
                        } else if (kind === "RENDERING") {
                            // 正在渲染的新工程队列项：绑定当前（新）工程上下文，DONE 时正常登记
                            rec.startedAt = now;
                            rec.ctx = _qnRqCaptureContext();
                            rec.doneHandled = false;
                        }
                        continue;
                    }
                    if (kind === "RENDERING") {
                        if (rec.lastKind !== "RENDERING" || !rec.startedAt) {
                            rec.startedAt = now;
                            rec.ctx = _qnRqCaptureContext();
                            rec.failed = false;
                            rec.doneHandled = false;
                            rec.freshDone = false;
                            rec.doneAt = 0;
                            rec.doneFileFp = "";
                            rec.preDoneSnapshot = null;
                            rec.baselineOutputs = null;
                        }
                        rec.lastKind = "RENDERING";
                    } else if (kind === "DONE") {
                        if (rec.lastKind !== "DONE") {
                            var wasRendering = (rec.lastKind === "RENDERING" && !!rec.ctx);
                            if (!rec.failed && !rec.doneHandled) {
                                if (!wasRendering) {
                                    rec.ctx = _qnRqCaptureContext();
                                    rec.startedAt = now - 10000;
                                    rec.freshDone = true;
                                    if ((rec.lastKind === "QUEUED" || rec.lastKind === "NEEDS_OUTPUT") &&
                                        rec.preDoneSnapshot && rec.preDoneSnapshot.outputs) {
                                        rec.baselineOutputs = rec.preDoneSnapshot.outputs;
                                    } else if (rec.doneOutputs) {
                                        rec.baselineOutputs = rec.doneOutputs;
                                    } else {
                                        rec.baselineOutputs = rec.baselineOutputs || null;
                                    }
                                } else {
                                    rec.freshDone = false;
                                    rec.baselineOutputs = null;
                                }
                                rec.doneAt = now;
                                rec.doneHandled = true;
                                try { _qnRqProcessItemDone(item, rec, tickScanCache); } catch (eDoneOne) {}
                            }
                            rec.lastKind = "DONE";
                            rec.doneAt = now;
                            var doneSnap = _qnRqOutputSnapshot(item, tickScanCache);
                            rec.doneFingerprint = doneSnap.fp;
                            rec.doneOutputs = doneSnap.outputs;
                            rec.doneFileFp = _qnRqFileFpFromOutputs(doneSnap.outputs);
                            rec.preDoneSnapshot = null;
                            rec.baselineOutputs = null;
                        } else {
                            // 已处理 DONE 稳态：模板序列输出零磁盘访问（不列目录、不逐帧 stat）。
                            // 重渲染正常路径：AE 状态变 QUEUED / RENDERING -> DONE 时重新登记；
                            // 仅普通文件输出保留每 tick 轻量 exists/length/modified 探测兜底快速重渲染。
                            var needFullSnap = false;
                            if (rec.doneFingerprint && _qnRqOutputsHaveFile(rec.doneOutputs)) {
                                var probeFp = _qnRqProbeFileOutputsFp(item);
                                if (probeFp !== rec.doneFileFp) needFullSnap = true;
                            }
                            if (needFullSnap) {
                                var curSnap = _qnRqOutputSnapshot(item, tickScanCache);
                                if (rec.doneFingerprint && curSnap && curSnap.fp && curSnap.fp !== rec.doneFingerprint) {
                                    rec.ctx = _qnRqCaptureContext();
                                    rec.startedAt = now - 10000;
                                    rec.freshDone = true;
                                    rec.failed = false;
                                    rec.doneAt = now;
                                    rec.baselineOutputs = rec.doneOutputs || null;
                                    rec.doneHandled = true;
                                    try { _qnRqProcessItemDone(item, rec, tickScanCache); } catch (eDoneAgain) {}
                                    rec.doneFingerprint = curSnap.fp;
                                    rec.doneOutputs = curSnap.outputs;
                                    rec.doneFileFp = _qnRqFileFpFromOutputs(curSnap.outputs);
                                    rec.baselineOutputs = null;
                                } else if (curSnap && curSnap.fp) {
                                    rec.doneFingerprint = curSnap.fp;
                                    rec.doneOutputs = curSnap.outputs;
                                    rec.doneFileFp = _qnRqFileFpFromOutputs(curSnap.outputs);
                                }
                            }
                        }
                    } else if (kind === "STOPPED") {
                        rec.failed = true;
                        rec.doneHandled = false;
                        rec.lastKind = "STOPPED";
                    } else if (kind === "QUEUED" || kind === "NEEDS_OUTPUT") {
                        if (rec.lastKind !== "QUEUED" && rec.lastKind !== "NEEDS_OUTPUT") {
                            // 新一轮入队：记录渲染前的旧产出快照，并允许本项再次进入 DONE 处理（即使未观察到 RENDERING）
                            rec.doneHandled = false;
                            rec.failed = false;
                            rec.freshDone = false;
                            rec.baselineOutputs = null;
                            rec.doneFileFp = "";
                            rec.preDoneSnapshot = _qnRqOutputSnapshot(item, tickScanCache);
                        } else if (!rec.preDoneSnapshot) {
                            rec.preDoneSnapshot = _qnRqOutputSnapshot(item, tickScanCache);
                        }
                        rec.lastKind = kind;
                    }
                } catch (eItemPoll) {}
            }
            // 清理已从渲染队列移除的项，避免旧记录残留 / 队列项增删后无 id 键错位复用
            for (var oldKey in _qnRqItems) {
                if (!Object.prototype.hasOwnProperty.call(_qnRqItems, oldKey)) continue;
                if (!activeKeys[oldKey]) delete _qnRqItems[oldKey];
            }
        } catch (ePollAll) {}
    }

    // RC41：心跳调度可靠化
    //  - 主循环：app.scheduleTask(code, 2000, true) 真正重复任务（code 含面板会话 gen，稳定复用/取消）；
    //  - 兜底：宿主不支持重复任务/返回失败/抛异常时，退回原有一次性自预约链（链内同一时刻最多挂 1 个待触发任务）；
    //  - watchdog：不同 code 每 5s 检查上次 tick 时间，超过 6.5s 未 tick（如 AE 忙时丢 tick）则恢复重复任务并补跑一轮；
    //  - 重入保护：上一轮 tick 未结束时跳过本轮，不叠加；任何异常都被隔离，不中断后续调度；
    // RC42：
    //  - AE app.scheduleTask 返回数字 taskID，app.cancelTask 只接受数字 id（传字符串会静默中止调用它的函数）；
    //    所有取消统一走 _qnStatusCancelTaskId，全文件不再向 cancelTask 传字符串；
    //  - busy 带时间戳（30s 视为上一轮被宿主中止并自愈重置）；doc 切换 pending 重试；tick/watchdog 互救 + ensure 自愈；
    //  - 旧面板会话残留回调：gen 不匹配直接 return，不触碰宿主任务；
    //  - 受控诊断日志：默认关闭，仅 Folder.temp/pst-ae-status-debug.on 存在时追加写 pst-ae-status-debug.log。
    function _qnStatusNowMs() {
        try { return (new Date()).getTime(); } catch (eNow) { return 0; }
    }

    // RC42 fix1：busy 是否仍在新鲜重入窗口内（30s 阈值）；busy=true 但无时间戳/已超时均视为陈旧可恢复
    function _qnStatusBusyFresh(nowMs) {
        try {
            if (!_qnStatusTickBusy) return false;
            var at = Number(_qnStatusTickBusyAt) || 0;
            if (at <= 0) return false;
            var now = (nowMs === undefined || nowMs === null) ? _qnStatusNowMs() : nowMs;
            return (now - at) < _qnStatusTickBusyStaleMs;
        } catch (eBusyFresh) { return false; }
    }

    // 非 fresh 的 stale busy 清零（记日志），返回是否确实清理；供 watchdog/ensure/tick 共用
    function _qnStatusClearStaleBusy(nowMs, tag, extra) {
        try {
            if (!_qnStatusTickBusy || _qnStatusBusyFresh(nowMs)) return false;
            var at = Number(_qnStatusTickBusyAt) || 0;
            var elapsed = at > 0 ? (nowMs - at) : -1;
            _qnStatusTickBusy = false;
            _qnStatusTickBusyAt = 0;
            _qnStatusDebugLog(tag, "busy=stale-reset" + (extra ? (" " + extra) : "") + " elapsedMs=" + elapsed);
            return true;
        } catch (eClearBusy) { return false; }
    }

    // 无数字 id 宿主的一次性兜底 pending 是否新鲜（有调度时间戳且未超过时限；无时间戳视为不可信/陈旧）
    function _qnStatusOneShotFresh(pending, atMs, staleMs, nowMs) {
        if (!pending) return false;
        var at = Number(atMs) || 0;
        if (at <= 0) return false;
        var now = (nowMs === undefined || nowMs === null) ? _qnStatusNowMs() : nowMs;
        return (now - at) < staleMs;
    }

    function _qnDocResetPendingState() {
        _qnDocSwitchPending = false;
        _qnDocRefreshPending = false;
        _qnDocReportPending = false;
        _qnDocReportRetryAt = 0;
        _qnDocReportAttempts = 0;
    }

    function _qnStatusErrText(e) {
        try {
            if (!e) return "";
            if (e.message !== undefined && e.message !== null && String(e.message) !== "") return String(e.message);
            return String(e);
        } catch (eTxt) { return "err"; }
    }

    function _qnStatusFlatVal(v) {
        try {
            if (v === null) return "null";
            if (v === undefined) return "undefined";
            var t = typeof v;
            if (t === "number" || t === "boolean") return String(v);
            var s = (t === "object" || t === "function") ? ("[" + t + "]") : String(v);
            s = s.replace(/[\r\n]+/g, " ");
            if (s.length > 120) s = s.substring(0, 120) + "...";
            return s;
        } catch (eV) { return "?"; }
    }

    function _qnStatusAppVersion() {
        try {
            if (app && app.version !== undefined && app.version !== null) return String(app.version);
        } catch (eVer) {}
        return "";
    }

    function _qnStatusHasScheduleFn() {
        try { return !!(app && typeof app.scheduleTask === "function"); } catch (eHasSched) { return false; }
    }

    // 受控诊断日志（默认完全关闭）：开关文件不存在时只做一次 File.exists 检查，不创建任何文件
    function _qnStatusDebugLog(tag, text) {
        try {
            var tf = Folder.temp;
            if (!tf || !tf.fsName) return;
            var base = String(tf.fsName);
            if (!(new File(base + "/pst-ae-status-debug.on")).exists) return;
            var f = new File(base + "/pst-ae-status-debug.log");
            f.encoding = "UTF-8";
            if (!f.open("a")) return;
            f.write((new Date()).getTime() + " [" + String(tag) + "] " +
                String(text === undefined || text === null ? "" : text) + "\n");
            f.close();
        } catch (eDebugLog) {}
    }

    function _qnStatusSafeGenToken(gen) {
        try {
            var s = String(gen === undefined || gen === null ? "" : gen);
            var out = "";
            for (var i = 0; i < s.length; i++) {
                var c = s.charAt(i);
                if ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "-") {
                    out += c;
                } else {
                    out += "_";
                }
            }
            return out || "g";
        } catch (eTok) { return "g"; }
    }

    // RC44 review2：scheduled code 自带诊断（不依赖模块闭包/$.global 回调）：
    // 仅在诊断开关 .on 存在时追加 [task] 行（格式与 _qnStatusDebugLog 一致），
    // 回调缺失写 callback-missing、回调抛异常写 callback-exception，绝不静默吞掉。
    function _qnStatusTaskDiagHead() {
        return "(function(){var g=$.global;" +
            "var _tl=function(m){try{var tf=Folder.temp;if(!tf||!tf.fsName)return;var b=String(tf.fsName);" +
            "if(!(new File(b+\"/pst-ae-status-debug.on\")).exists)return;" +
            "var f=new File(b+\"/pst-ae-status-debug.log\");f.encoding=\"UTF-8\";if(!f.open(\"a\"))return;" +
            "f.write((new Date()).getTime()+\" [task] \"+m+\"\\n\");f.close();}catch(e){}};";
    }

    // 统一生成 tick/watchdog/pulse/probe 的 scheduled code 字符串：
    //  - 自带 .on 门控诊断日志（不依赖原 $.global 回调存在）；
    //  - 回调缺失时若 $.global.__pstQnStatusRevive 仍在，调用它做最小重装/补跑（不 eval 整脚本、不重建 UI）；
    //  - 边界：若 $.global 全部被宿主清空（连 revive 也不存在），code string 只能写 callback-missing revive=0，
    //    无法自行恢复面板闭包；若全部任务被宿主清空则 code 根本不会执行（需依赖首工程打开/面板事件/外部桌面端）。
    function _qnStatusBuildTaskCode(kind, gen, tokenOrTag) {
        var gTok = _qnStatusSafeGenToken(gen);
        var tTok = _qnStatusSafeGenToken(tokenOrTag || "");
        var marker = kind === "tick" ? "__pstQnStatusTick" :
            (kind === "watchdog" ? "__pstQnStatusWatchdog" :
                (kind === "pulse" ? "__pstQnStatusPulse" :
                    (kind === "remount" ? "__pstQnStatusRemount" :
                        (kind === "recheck" ? "__pstQnStatusRecheck" : "__pstQnStatusProbe"))));
        var refName = kind === "probe" ? "tag" : "token";
        var kv = "kind=" + kind + " gen=" + gTok + " " + refName + "=" + tTok;
        var call = kind === "tick"
            ? ("\"" + gTok + "\",false,\"" + tTok + "\"")
            : ("\"" + gTok + "\",\"" + tTok + "\"");
        return _qnStatusTaskDiagHead() +
            "var cb=g&&g." + marker + ";" +
            "if(typeof cb!==\"function\"){" +
            "_tl(\"callback-missing " + kv + " revive=\"+(g&&typeof g.__pstQnStatusRevive===\"function\"?1:0));" +
            "if(g&&typeof g.__pstQnStatusRevive===\"function\"){try{g.__pstQnStatusRevive(\"" + kind + "\",\"" + gTok + "\",\"" + tTok + "\",\"missing\")}" +
            "catch(_re){_tl(\"revive-exception kind=" + kind + " gen=" + gTok + " err=\"+(_re&&_re.message?_re.message:String(_re)))}}" +
            "return;}" +
            "try{g." + marker + "(" + call + ")}catch(_e){" +
            "_tl(\"callback-exception " + kv + " err=\"+(_e&&_e.message?_e.message:String(_e)));" +
            "}})();";
    }

    function _qnStatusTickCode(gen, token) {
        // 参数位：gen, fromWatchdog=false, token；内部调用 _qnStatusTick(gen, true) 不带 token（不受令牌限制）
        return _qnStatusBuildTaskCode("tick", gen, token);
    }

    function _qnStatusWatchdogCode(gen, token) {
        return _qnStatusBuildTaskCode("watchdog", gen, token);
    }

    // RC44：一次性自检 probe 回调（独立 code；gen 校验 + tag 用于日志/待触发记录匹配）
    function _qnStatusProbeCode(gen, tag) {
        return _qnStatusBuildTaskCode("probe", gen, tag);
    }

    // RC44 review fix：独立周期 probe pulse 回调（repeat 任务；独立 code + 令牌，与 tick/watchdog 三路互救）
    function _qnStatusPulseCode(gen, token) {
        return _qnStatusBuildTaskCode("pulse", gen, token);
    }

    // RC44 review3：延迟整轮重挂一次性任务（postOpenRemount / rearm）回调；同样带 .on 诊断与 revive
    function _qnStatusRemountCode(gen, token) {
        return _qnStatusBuildTaskCode("remount", gen, token);
    }

    // RC44 review4 P2-2：面板事件短延迟独立复核一次性任务回调（gen + 令牌 + 诊断/revive）
    function _qnStatusRecheckCode(gen, token) {
        return _qnStatusBuildTaskCode("recheck", gen, token);
    }

    // 只有数字 taskID 才调用 app.cancelTask；字符串/对象/0 一律跳过（AE 收到非数字会静默中止调用函数）
    function _qnStatusCancelTaskId(id, why) {
        try {
            if (typeof id !== "number" || !isFinite(id) || id <= 0) {
                if (id !== 0 && id !== undefined && id !== null) {
                    _qnStatusDebugLog("cancel", "why=" + (why || "") + " skip=non-numeric id=" + _qnStatusFlatVal(id));
                }
                return false;
            }
            if (!app || typeof app.cancelTask !== "function") return false;
            app.cancelTask(id);
            _qnStatusDebugLog("cancel", "why=" + (why || "") + " id=" + id + " ok=1");
            return true;
        } catch (eCancelId) {
            _qnStatusDebugLog("cancel", "why=" + (why || "") + " id=" + _qnStatusFlatVal(id) + " ok=0 err=" + _qnStatusErrText(eCancelId));
            return false;
        }
    }

    // RC44：当前待触发的 bootstrap/doc/tail probe 数字 id 列表（无数字 id 宿主 id=0 不列入）
    function _qnStatusPendingProbeIds() {
        var out = [];
        try {
            for (var i = 0; i < _qnStatusProbeTasks.length; i++) {
                var rec = _qnStatusProbeTasks[i];
                if (rec && typeof rec.id === "number" && isFinite(rec.id) && rec.id > 0) out.push(rec.id);
            }
        } catch (eProbeIds) {}
        return out;
    }

    // 当前会话已挂任务数字 id 同步到 $.global（脚本重新求值/新面板会话可据此清理旧会话残留数字任务）
    function _qnStatusSyncTimerRegistry(gen) {
        try {
            var g = (gen !== undefined && gen !== null && gen !== "") ? gen : _qnStatusGen;
            if (!g) return;
            $.global.__pstQnStatusTimerRegistry = {
                gen: g,
                tickId: _qnStatusTickTaskId,
                tickIsRepeat: !!_qnStatusTickTaskIsRepeat,
                tickOneShotId: _qnStatusTickOneShotId,
                watchdogId: _qnStatusWatchdogTaskId,
                watchdogIsRepeat: !!_qnStatusWatchdogTaskIsRepeat,
                watchdogOneShotId: _qnStatusWatchdogOneShotId,
                probePulseId: _qnStatusProbePulseTaskId,
                probePulseIsRepeat: !!_qnStatusProbePulseIsRepeat,
                probeIds: _qnStatusPendingProbeIds(),
                remountId: _qnStatusDeferredRemountId,
                recheckId: _qnStatusRecheckId,
                prunedProbeIds: _qnStatusPrunedProbeIds.slice()
            };
        } catch (eSyncReg) {}
    }

    function _qnStatusClearTimerRegistry(gen) {
        try {
            var reg = $.global.__pstQnStatusTimerRegistry;
            if (reg && gen && reg.gen === gen) {
                $.global.__pstQnStatusTimerRegistry = null;
            }
        } catch (eRegClr) {}
    }

    function _qnStatusCancelRegistryTasks(reg) {
        if (!reg) return;
        _qnStatusCancelTaskId(reg.tickId, "old-registry-tick");
        _qnStatusCancelTaskId(reg.tickOneShotId, "old-registry-tick-oneshot");
        _qnStatusCancelTaskId(reg.watchdogId, "old-registry-watchdog");
        _qnStatusCancelTaskId(reg.watchdogOneShotId, "old-registry-watchdog-oneshot");
        // RC44 review fix：旧 registry 若含 probePulseId 同样按数字 id 取消；旧版无此字段时 undefined 安全跳过
        _qnStatusCancelTaskId(reg.probePulseId, "old-registry-probe-pulse");
        // RC44 review3：延迟重挂任务与待取消的过期 probe id 同样从旧 registry 清理
        _qnStatusCancelTaskId(reg.remountId, "old-registry-remount");
        // RC44 review4 P2-2：旧 registry 中的短延迟复核任务同样按数字 id 清理
        _qnStatusCancelTaskId(reg.recheckId, "old-registry-recheck");
        try {
            if (reg.prunedProbeIds && typeof reg.prunedProbeIds.length === "number") {
                for (var pj = 0; pj < reg.prunedProbeIds.length; pj++) {
                    _qnStatusCancelTaskId(reg.prunedProbeIds[pj], "old-registry-probe-pruned");
                }
            }
        } catch (eRegPruned) {}
        // RC44：旧 registry 可能来自 RC43 及更早（无 probeIds 字段），必须判空/判长度安全读取
        try {
            if (reg.probeIds && typeof reg.probeIds.length === "number") {
                for (var pi = 0; pi < reg.probeIds.length; pi++) {
                    _qnStatusCancelTaskId(reg.probeIds[pi], "old-registry-probe");
                }
            }
        } catch (eRegProbes) {}
    }

    // 返回 { ok: true/false, id: 数字 taskID 或 0 }
    // false/null → 调度失败；数字 → 成功并保存 id；true/undefined → 兼容旧/假宿主，视为成功但无 id（id 记 0）
    function _qnStatusScheduleRaw(kind, code, delayMs, repeat) {
        var info = { ok: false, id: 0, resType: "none", resVal: "undefined" };
        try {
            if (!_qnStatusHasScheduleFn()) {
                info.resType = "noschedule";
                info.resVal = "noschedule";
                _qnStatusDebugLog("schedule", "kind=" + kind + " delayMs=" + delayMs + " repeat=" + (repeat ? 1 : 0) + " ok=0 resType=noschedule id=0");
                return info;
            }
            var res = app.scheduleTask(code, delayMs, !!repeat);
            info.resType = typeof res;
            info.resVal = _qnStatusFlatVal(res);
            if (res === false || res === null) {
                _qnStatusDebugLog("schedule", "kind=" + kind + " delayMs=" + delayMs + " repeat=" + (repeat ? 1 : 0) +
                    " ok=0 resType=" + info.resType + " resVal=" + info.resVal + " id=0");
                return info;
            }
            info.ok = true;
            if (typeof res === "number" && isFinite(res) && res > 0) info.id = res;
            _qnStatusDebugLog("schedule", "kind=" + kind + " delayMs=" + delayMs + " repeat=" + (repeat ? 1 : 0) +
                " ok=1 resType=" + info.resType + " resVal=" + info.resVal + " id=" + info.id);
            return info;
        } catch (eSched) {
            info.ok = false;
            info.id = 0;
            _qnStatusDebugLog("schedule", "kind=" + kind + " delayMs=" + delayMs + " repeat=" + (repeat ? 1 : 0) +
                " ok=0 err=" + _qnStatusErrText(eSched) + " id=0");
            return info;
        }
    }

    // 统一挂任务入口：所有 scheduleTask 调用经此，保证新数字 id 写回模块变量并同步 $.global registry
    // slot: "tick"（repeat 主心跳）| "tickOneShot" | "watchdog"（repeat watchdog）| "watchdogOneShot" | "probePulse"（repeat 周期 probe 兜底）
    function _qnStatusMountTask(slot, gen, delayMs, repeat, why) {
        var isTick = (slot === "tick" || slot === "tickOneShot");
        var isPulse = (slot === "probePulse");
        var defaultMs = isTick ? _qnStatusTickIntervalMs : (isPulse ? _qnStatusProbePulseMs : _qnStatusWatchdogIntervalMs);
        var ms = Math.max(50, Math.floor(Number(delayMs) || defaultMs));
        // RC44：每次挂载生成新令牌写入 code；同 gen 旧任务若被宿主复活，令牌不匹配直接忽略，避免重复 tick/watchdog/pulse 循环
        var token = "";
        if (isTick) {
            _qnStatusTickTokenSeq += 1;
            token = "k" + _qnStatusTickTokenSeq;
            _qnStatusTickToken = token;
        } else if (isPulse) {
            _qnStatusProbePulseTokenSeq += 1;
            token = "p" + _qnStatusProbePulseTokenSeq;
            _qnStatusProbePulseToken = token;
        } else {
            _qnStatusWatchdogTokenSeq += 1;
            token = "w" + _qnStatusWatchdogTokenSeq;
            _qnStatusWatchdogToken = token;
        }
        var code = isTick ? _qnStatusTickCode(gen, token) :
            (isPulse ? _qnStatusPulseCode(gen, token) : _qnStatusWatchdogCode(gen, token));
        var kind = slot + (repeat ? "-repeat" : "-oneshot") + (why ? (":" + why) : "");
        var info = _qnStatusScheduleRaw(kind, code, ms, !!repeat);
        if (slot === "tick") {
            _qnStatusTickTaskId = info.ok ? info.id : 0;
            _qnStatusTickTaskIsRepeat = !!info.ok;
        } else if (slot === "tickOneShot") {
            _qnStatusTickOneShotId = info.ok ? info.id : 0;
            _qnStatusTickOneShotAt = info.ok ? _qnStatusNowMs() : 0;
        } else if (slot === "watchdog") {
            _qnStatusWatchdogTaskId = info.ok ? info.id : 0;
            _qnStatusWatchdogTaskIsRepeat = !!info.ok;
        } else if (slot === "probePulse") {
            _qnStatusProbePulseTaskId = info.ok ? info.id : 0;
            _qnStatusProbePulseIsRepeat = !!info.ok;
        } else {
            _qnStatusWatchdogOneShotId = info.ok ? info.id : 0;
            _qnStatusWatchdogOneShotAt = info.ok ? _qnStatusNowMs() : 0;
        }
        _qnStatusSyncTimerRegistry(gen);
        return info;
    }

    // === RC44：bootstrap / probe 启动自愈 ===
    // 删除指定 tag 的待触发 probe 记录，返回被移除记录（未找到返回 null）
    function _qnStatusRemoveProbeRecord(tag) {
        var keep = [];
        var found = null;
        var t = String(tag === undefined || tag === null ? "" : tag);
        try {
            for (var i = 0; i < _qnStatusProbeTasks.length; i++) {
                var rec = _qnStatusProbeTasks[i];
                if (rec && String(rec.tag) === t) {
                    if (!found) found = rec;
                    continue;
                }
                if (rec) keep.push(rec);
            }
            _qnStatusProbeTasks = keep;
        } catch (eRmProbe) {}
        // RC44 review2 P3：probe 已触发即不再是待触发任务，立即刷新 registry.probeIds，
        // 避免旧会话取消 old-registry probe 时误取消宿主复用的同号新任务
        if (found && _qnStatusActive && _qnStatusGen) {
            try { _qnStatusSyncTimerRegistry(_qnStatusGen); } catch (eRmProbeSync) {}
        }
        return found;
    }

    // RC44 review4 P3-2：记录被 prune 的 probe 数字 id 与 tag（带最小上限），供 orphan 延迟触发时反查移除
    function _qnStatusTrackPrunedProbe(id, tag) {
        try {
            if (typeof id !== "number" || !isFinite(id) || id <= 0) return false;
            for (var i = 0; i < _qnStatusPrunedProbeIds.length; i++) {
                if (_qnStatusPrunedProbeIds[i] === id) return false;
            }
            _qnStatusPrunedProbeIds.push(id);
            _qnStatusPrunedProbeTags.push(String(tag === undefined || tag === null ? "" : tag));
            var maxN = Number(_qnStatusPrunedProbeMax) || 32;
            var overflow = _qnStatusPrunedProbeIds.length - maxN;
            if (overflow > 0) {
                _qnStatusPrunedProbeIds.splice(0, overflow);
                _qnStatusPrunedProbeTags.splice(0, overflow);
            }
            return true;
        } catch (eTrackPruned) { return false; }
    }

    // 被 prune 的旧 probe 若只是延迟触发（orphan，无记录），按 tag 从待取消列表移除，避免稍后 stop/重挂误取消已触发 id
    function _qnStatusUntrackPrunedProbeByTag(tag) {
        try {
            var t = String(tag === undefined || tag === null ? "" : tag);
            if (!t || _qnStatusPrunedProbeIds.length <= 0) return 0;
            var keepIds = [];
            var keepTags = [];
            var removed = 0;
            for (var i = 0; i < _qnStatusPrunedProbeIds.length; i++) {
                var rtag = i < _qnStatusPrunedProbeTags.length ? String(_qnStatusPrunedProbeTags[i] || "") : "";
                if (rtag === t) {
                    removed += 1;
                } else {
                    keepIds.push(_qnStatusPrunedProbeIds[i]);
                    keepTags.push(rtag);
                }
            }
            if (removed > 0) {
                _qnStatusPrunedProbeIds = keepIds;
                _qnStatusPrunedProbeTags = keepTags;
            }
            return removed;
        } catch (eUntrackPruned) { return 0; }
    }

    // 清理已过触发时间仍未回调的 probe 记录（宿主丢弃/取消未生效）：移除记录并写诊断日志；
    // RC44 review3 P3-1：不在此处立刻 cancelTask（避免健康会话误报 cancel 日志），但把数字 id 记入待取消列表，
    // stop / restart / 整轮重挂时统一 cancelTask，防止旧任务只是延迟回调而在 stop 后仍触发一次
    function _qnStatusPruneOverdueProbes(nowMs) {
        var keep = [];
        var pruned = 0;
        try {
            var now = Number(nowMs) || _qnStatusNowMs();
            for (var i = 0; i < _qnStatusProbeTasks.length; i++) {
                var rec = _qnStatusProbeTasks[i];
                if (!rec) continue;
                var due = Number(rec.dueAtMs) || 0;
                if (due > 0 && (now - due) > _qnStatusProbeOverdueGraceMs) {
                    pruned += 1;
                    if (typeof rec.id === "number" && isFinite(rec.id) && rec.id > 0) {
                        _qnStatusTrackPrunedProbe(rec.id, rec.tag);
                    }
                    _qnStatusDebugLog("probe", "missed tag=" + rec.tag + " id=" + rec.id + " source=" + rec.source +
                        " step=" + rec.step + " overdueMs=" + (now - due));
                } else {
                    keep.push(rec);
                }
            }
            _qnStatusProbeTasks = keep;
            if (pruned > 0) _qnStatusSyncTimerRegistry(_qnStatusGen);
        } catch (ePruneProbe) {}
        return pruned;
    }

    // RC44 review3 P3-1：取消所有被 prune 移除但宿主可能仍在延迟队列里的 probe 数字 id
    function _qnStatusCancelPrunedProbeIds(why) {
        var list = _qnStatusPrunedProbeIds;
        _qnStatusPrunedProbeIds = [];
        _qnStatusPrunedProbeTags = [];
        var cancelled = 0;
        try {
            for (var i = 0; i < list.length; i++) {
                if (_qnStatusCancelTaskId(list[i], why || "probe-pruned")) cancelled += 1;
            }
        } catch (eCancelPruned) {}
        return cancelled;
    }

    // 取消指定来源的待触发 probe（如文档再次切换时替换旧 doc 梯），返回成功取消数字 id 数
    function _qnStatusCancelProbesBySource(source, why) {
        var keep = [];
        var cancelled = 0;
        try {
            var src = String(source === undefined || source === null ? "" : source);
            for (var i = 0; i < _qnStatusProbeTasks.length; i++) {
                var rec = _qnStatusProbeTasks[i];
                if (!rec) continue;
                if (String(rec.source) === src) {
                    if (_qnStatusCancelTaskId(rec.id, why)) cancelled += 1;
                } else {
                    keep.push(rec);
                }
            }
            _qnStatusProbeTasks = keep;
            _qnStatusSyncTimerRegistry(_qnStatusGen);
        } catch (eCancelSrcProbe) {}
        return cancelled;
    }

    // 取消全部待触发 probe（start 重启 / stop 关闭），返回成功取消数字 id 数
    function _qnStatusCancelAllProbes(why) {
        var list = _qnStatusProbeTasks;
        _qnStatusProbeTasks = [];
        var cancelled = 0;
        try {
            for (var i = 0; i < list.length; i++) {
                if (!list[i]) continue;
                if (_qnStatusCancelTaskId(list[i].id, why)) cancelled += 1;
            }
        } catch (eCancelAllProbe) {}
        return cancelled;
    }

    // 挂一个一次性 probe（scheduleTask(code, delay, false)）；数字 id 记入 _qnStatusProbeTasks 并同步 registry
    // step >= 0 表示链式阶梯步号（boot/doc）；-1 表示独立周期 probe（tail 等）
    // chainId 仅链式阶梯记录使用（标识所属那一轮阶梯）
    function _qnStatusScheduleProbe(delayMs, source, gen, step, chainId) {
        try {
            if (!_qnStatusActive) return false;
            var g = gen || _qnStatusGen;
            if (!g || g !== _qnStatusGen) return false;
            var ms = Math.max(50, Math.floor(Number(delayMs) || 3000));
            var src = String(source || "probe");
            var stepNum = (step === undefined || step === null) ? -1 : Math.floor(Number(step));
            if (!isFinite(stepNum)) stepNum = -1;
            var cid = (chainId === undefined || chainId === null) ? "" : String(chainId);
            _qnStatusProbeSeq += 1;
            var tag = src + "-" + _qnStatusProbeSeq;
            var code = _qnStatusProbeCode(g, tag);
            var info = _qnStatusScheduleRaw("probe:" + tag, code, ms, false);
            if (!info.ok) {
                _qnStatusDebugLog("bootstrap", "probe-schedule-failed source=" + src + " tag=" + tag +
                    " step=" + stepNum + " delayMs=" + ms + " gen=" + _qnStatusSafeGenToken(g));
                return false;
            }
            var nowMs = _qnStatusNowMs();
            _qnStatusProbeTasks.push({
                tag: tag,
                id: info.id,
                source: src,
                step: stepNum,
                chainId: cid,
                delayMs: ms,
                schedAtMs: nowMs,
                dueAtMs: nowMs + ms
            });
            _qnStatusSyncTimerRegistry(g);
            _qnStatusDebugLog("bootstrap", "probe-scheduled source=" + src + " tag=" + tag + " step=" + stepNum +
                " id=" + info.id + " delayMs=" + ms + " dueInMs=" + ms + " gen=" + _qnStatusSafeGenToken(g) +
                " chain=" + cid + " pendingProbes=" + _qnStatusProbeTasks.length);
            return true;
        } catch (eSchedProbe) {
            _qnStatusDebugLog("bootstrap", "probe-schedule-err=" + _qnStatusErrText(eSchedProbe));
            return false;
        }
    }

    // RC44 review fix：链式阶梯只排第一步；后续步骤由「上一条真正触发后」或 pulse 发现失联时再排下一条
    // 返回 1 表示链首已挂上，0 表示失败；不再一次性预排全部阶梯
    function _qnStatusScheduleProbeLadder(delays, source, gen) {
        var n = 0;
        try {
            if (!delays || typeof delays.length !== "number" || delays.length <= 0) return 0;
            var g = gen || _qnStatusGen;
            var src = String(source || "boot");
            var copy = [];
            for (var i = 0; i < delays.length; i++) copy.push(delays[i]);
            _qnStatusProbeChainSeq += 1;
            var cid = "c" + _qnStatusProbeChainSeq;
            var firstDelay = _qnStatusProbeStepDelay(copy, 0);
            if (!_qnStatusScheduleProbe(firstDelay, src, g, 0, cid)) {
                _qnStatusSetProbeChain(src, null);
                return 0;
            }
            _qnStatusSetProbeChain(src, { id: cid, source: src, delays: copy, nextIdx: 1, gen: g });
            n = 1;
            _qnStatusDebugLog("bootstrap", "probe-chain-armed source=" + src + " firstDelayMs=" + firstDelay +
                " totalSteps=" + copy.length + " chain=" + cid + " gen=" + _qnStatusSafeGenToken(g));
        } catch (eLadder) {
            _qnStatusDebugLog("bootstrap", "probe-ladder-err=" + _qnStatusErrText(eLadder));
        }
        return n;
    }

    // RC44 review fix：链式阶梯状态（boot/doc）
    function _qnStatusGetProbeChain(source) {
        if (source === "boot") return _qnStatusProbeChainBoot;
        if (source === "doc") return _qnStatusProbeChainDoc;
        return null;
    }

    function _qnStatusSetProbeChain(source, chain) {
        if (source === "boot") _qnStatusProbeChainBoot = chain;
        else if (source === "doc") _qnStatusProbeChainDoc = chain;
    }

    // 链式阶梯第 step 步（0 基）相对上一步的延迟：delays 为累计毫秒（如 [3000,8000,15000,...] → 3s,5s,7s,...）
    function _qnStatusProbeStepDelay(delays, step) {
        var idx = Math.floor(Number(step) || 0);
        if (idx < 0) idx = 0;
        var cur = Number(delays[idx]);
        if (!(cur > 0)) cur = 3000;
        var prev = idx > 0 ? (Number(delays[idx - 1]) || 0) : 0;
        var gap = cur - prev;
        if (!(gap > 0)) gap = cur;
        return Math.max(50, Math.floor(gap));
    }

    // 链式阶梯补排：某条链当前步无存活待触发记录（被宿主清空/丢弃/过期 prune）时推进到下一个阶梯步
    function _qnStatusEnsureOneProbeChain(source, reason) {
        try {
            var chain = _qnStatusGetProbeChain(source);
            if (!chain) return false;
            if (!_qnStatusActive || chain.gen !== _qnStatusGen) {
                _qnStatusSetProbeChain(source, null);
                return false;
            }
            var expectStep = chain.nextIdx - 1;
            var pending = false;
            for (var i = 0; i < _qnStatusProbeTasks.length; i++) {
                var r = _qnStatusProbeTasks[i];
                if (r && String(r.source) === source && Number(r.step) === expectStep &&
                    String(r.chainId || "") === String(chain.id || "")) { pending = true; break; }
            }
            if (pending) return false;
            if (chain.nextIdx >= chain.delays.length) {
                _qnStatusSetProbeChain(source, null);
                if (source === "boot") _qnStatusBootProbeDone = true;
                _qnStatusDebugLog("bootstrap", "probe-chain-done source=" + source + " reason=" + (reason || ""));
                return false;
            }
            var step = chain.nextIdx;
            var delayMs = _qnStatusProbeStepDelay(chain.delays, step);
            var ok = _qnStatusScheduleProbe(delayMs, source, _qnStatusGen, step, chain.id);
            if (ok) chain.nextIdx = step + 1;
            _qnStatusDebugLog("bootstrap", "probe-chain-advance source=" + source + " step=" + step +
                " delayMs=" + delayMs + " ok=" + (ok ? 1 : 0) + " chain=" + String(chain.id || "") + " reason=" + (reason || ""));
            return ok;
        } catch (eOneChain) {
            _qnStatusDebugLog("bootstrap", "probe-chain-err=" + _qnStatusErrText(eOneChain));
            return false;
        }
    }

    function _qnStatusEnsureProbeChains(reason) {
        var did = false;
        if (_qnStatusEnsureOneProbeChain("boot", reason)) did = true;
        if (_qnStatusEnsureOneProbeChain("doc", reason)) did = true;
        return did;
    }

    // RC44 review2 P3：记录 pulse 挂载失败并设置退避窗口；期间 tick/面板 ensure 不再重复 scheduleTask/刷日志，
    // 仅下一次 probe/pulse 回调（force=true）或超过长间隔后再试
    function _qnStatusMarkProbePulseFail(nowMs) {
        var now = Number(nowMs) || _qnStatusNowMs();
        _qnStatusProbePulseLastFailAt = now;
        _qnStatusProbePulseRetryAt = now + _qnStatusProbePulseRetryMs;
        _qnStatusProbePulseFailCount += 1;
    }

    // 确保独立周期 probe pulse 在跑：repeat 任务丢失/未挂（> 2 个周期无触发）时按数字 id 重挂并换新令牌
    // force=true 时忽略失败退避（由 probe/pulse 回调触发）
    // staleLimitMs：调用方（面板事件快检）可传更短周期阈值；0/缺省用默认 35s
    function _qnStatusEnsureProbePulse(reason, force, staleLimitMs) {
        try {
            if (!_qnStatusActive) return false;
            var gen = _qnStatusGen;
            var nowMs = _qnStatusNowMs();
            var lastAt = Number(_qnStatusProbePulseLastAt) || 0;
            var age = lastAt > 0 ? (nowMs - lastAt) : -1;
            var staleLimit = (Number(staleLimitMs) > 0) ? Number(staleLimitMs) : _qnStatusProbePulseStaleMs;
            if (_qnStatusProbePulseIsRepeat && age >= 0 && age <= staleLimit) return false;
            var retryAt = Number(_qnStatusProbePulseRetryAt) || 0;
            if (!force && retryAt > 0 && nowMs < retryAt) return false;
            var oldId = _qnStatusProbePulseTaskId;
            _qnStatusProbePulseTaskId = 0;
            _qnStatusProbePulseIsRepeat = false;
            if (oldId > 0) _qnStatusCancelTaskId(oldId, "restore-probe-pulse");
            var info = _qnStatusMountTask("probePulse", gen, _qnStatusProbePulseMs, true, "restore");
            _qnStatusProbePulseIsRepeat = !!info.ok;
            if (info.ok) {
                _qnStatusProbePulseLastAt = _qnStatusNowMs();
                _qnStatusProbePulseLastFailAt = 0;
                _qnStatusProbePulseRetryAt = 0;
                _qnStatusProbePulseFailCount = 0;
            } else {
                _qnStatusMarkProbePulseFail(nowMs);
            }
            _qnStatusDebugLog("remount", "target=probePulse oldId=" + oldId + " newId=" + info.id + " ok=" + (info.ok ? 1 : 0) +
                " ageMs=" + age + " reason=" + (reason || "") + " gen=" + _qnStatusSafeGenToken(gen) +
                (info.ok ? "" : (" failCount=" + _qnStatusProbePulseFailCount + " retryInMs=" + _qnStatusProbePulseRetryMs)));
            return !!info.ok;
        } catch (eEnsurePulse) {
            _qnStatusDebugLog("remount", "target=probePulse err=" + _qnStatusErrText(eEnsurePulse) + " reason=" + (reason || ""));
            return false;
        }
    }

    // 周期巡检（pulse/tick/watchdog/面板事件共用）：按“是否真正存活待触发”判断 probe 链，而不是历史记录数：
    //  1) prune 过期未触发记录（记 missed）；2) 确保 pulse 自身在跑；3) 推进被清空/丢弃的链式阶梯步；
    //  4) 仍无存活待触发 probe 时补挂 tail probe（tail 触发后自续形成周期尾链，30s 一次低开销）
    function _qnStatusProbeMaintain(reason, nowMs, forcePulse) {
        var did = false;
        var why = String(reason || "maint");
        try {
            if (!_qnStatusActive) return false;
            var now = Number(nowMs) || _qnStatusNowMs();
            _qnStatusProbeMaintAt = now;
            var pruned = _qnStatusPruneOverdueProbes(now);
            var pulseDid = _qnStatusEnsureProbePulse("maint-" + why, !!forcePulse);
            if (pulseDid) did = true;
            var chainDid = _qnStatusEnsureProbeChains("maint-" + why);
            if (chainDid) did = true;
            var pending = _qnStatusProbeTasks.length;
            if (pending === 0) {
                var tailOk = _qnStatusScheduleProbe(_qnStatusProbeTailMs, "tail", _qnStatusGen, -1);
                if (tailOk) did = true;
                _qnStatusDebugLog("probe", "rearm reason=" + why + " action=tail ok=" + (tailOk ? 1 : 0) +
                    " delayMs=" + _qnStatusProbeTailMs + " pending=0");
                pending = _qnStatusProbeTasks.length;
            }
            if (why === "pulse" || did || pruned > 0) {
                _qnStatusDebugLog("probe", "maint reason=" + why + " pruned=" + pruned + " pulse=" + (pulseDid ? 1 : 0) +
                    " chain=" + (chainDid ? 1 : 0) + " pending=" + pending + " did=" + (did ? 1 : 0));
            }
        } catch (eMaint) {
            _qnStatusDebugLog("probe", "maint-err reason=" + why + " err=" + _qnStatusErrText(eMaint));
        }
        return did;
    }

    // 周期 probe pulse 回调（repeat 15s，独立 code + 令牌）：
    //  - 先做 probe 链巡检（missed/链推进/tail 兜底），再走 ensure 恢复失联的 tick/watchdog；
    //  - 宿主启动收尾清空全部 pending 一次性任务且丢弃 tick/watchdog 时，本条 repeat 触发即可整体自愈。
    function _qnStatusProbePulse(gen, token) {
        var genTok = _qnStatusSafeGenToken(gen);
        try {
            _qnStatusDebugLog("pulse", "enter gen=" + genTok + " match=" + ((_qnStatusActive && gen === _qnStatusGen) ? 1 : 0) +
                " token=" + (token ? _qnStatusSafeGenToken(token) : "-"));
            if (!_qnStatusActive || gen !== _qnStatusGen) {
                _qnStatusDebugLog("pulse", "ignore-stale gen=" + genTok);
                return;
            }
            if (token !== undefined && token !== null && token !== "" && token !== _qnStatusProbePulseToken) {
                _qnStatusDebugLog("pulse", "ignore-stale-token gen=" + genTok + " token=" + _qnStatusSafeGenToken(token) +
                    " current=" + _qnStatusSafeGenToken(_qnStatusProbePulseToken));
                return;
            }
            var nowMs = _qnStatusNowMs();
            _qnStatusProbePulseLastAt = nowMs;
            _qnStatusProbePulseFireCount += 1;
            var didMaint = _qnStatusProbeMaintain("pulse", nowMs, false);
            var ensured = false;
            try { ensured = _qnEnsureStatusTimers("probePulse"); } catch (ePulseEnsure) {
                _qnStatusDebugLog("pulse", "ensure-err=" + _qnStatusErrText(ePulseEnsure));
            }
            _qnStatusDebugLog("pulse", "fire gen=" + genTok + " token=" + _qnStatusSafeGenToken(token) +
                " maint=" + (didMaint ? 1 : 0) + " ensure=" + (ensured ? 1 : 0) +
                " tickId=" + _qnStatusTickTaskId + " wdId=" + _qnStatusWatchdogTaskId +
                " pulseId=" + _qnStatusProbePulseTaskId + " pendingProbes=" + _qnStatusProbeTasks.length);
        } catch (ePulse) {
            _qnStatusDebugLog("pulse", "err gen=" + genTok + " err=" + _qnStatusErrText(ePulse));
        }
    }

    // RC44 review2：scheduled code 的最小自愈入口（挂在 $.global.__pstQnStatusRevive）：
    // 只重装闭包回调并按当前令牌补跑一次；不 eval 整个面板脚本、不创建 UI；
    // 边界：若 $.global 整体被清空（连本入口也不存在）或全部任务被宿主清空，则 code string 无法恢复面板。
    function _qnStatusTaskRevive(kind, gen, tokenOrTag, reason) {
        var genTok = _qnStatusSafeGenToken(gen);
        var tok = String(tokenOrTag === undefined || tokenOrTag === null ? "" : tokenOrTag);
        try {
            if (!_qnStatusActive || gen !== _qnStatusGen) {
                _qnStatusDebugLog("task", "revive-ignore kind=" + kind + " gen=" + genTok + " reason=" + (reason || "") +
                    " active=" + (_qnStatusActive ? 1 : 0));
                return false;
            }
            try { $.global.__pstQnStatusTick = _qnStatusTick; } catch (eRInstallT) {}
            try { $.global.__pstQnStatusWatchdog = _qnStatusWatchdog; } catch (eRInstallW) {}
            try { $.global.__pstQnStatusProbe = _qnStatusProbe; } catch (eRInstallP) {}
            try { $.global.__pstQnStatusPulse = _qnStatusProbePulse; } catch (eRInstallPu) {}
            try { $.global.__pstQnStatusRemount = _qnStatusDeferredRemount; } catch (eRInstallRm) {}
            try { $.global.__pstQnStatusRecheck = _qnStatusPanelRecheck; } catch (eRInstallRc) {}
            try { $.global.__pstQnStatusRevive = _qnStatusTaskRevive; } catch (eRInstallR) {}
            _qnStatusDebugLog("task", "revive kind=" + kind + " gen=" + genTok + " ref=" + _qnStatusSafeGenToken(tok) +
                " reason=" + (reason || ""));
            if (kind === "tick") {
                if (tokenOrTag === _qnStatusTickToken) _qnStatusTick(gen, false, tokenOrTag);
                else _qnStatusDebugLog("task", "revive-skip kind=tick stale-token ref=" + _qnStatusSafeGenToken(tok));
            } else if (kind === "watchdog") {
                if (tokenOrTag === _qnStatusWatchdogToken) _qnStatusWatchdog(gen, tokenOrTag);
                else _qnStatusDebugLog("task", "revive-skip kind=watchdog stale-token ref=" + _qnStatusSafeGenToken(tok));
            } else if (kind === "pulse") {
                if (tokenOrTag === _qnStatusProbePulseToken) _qnStatusProbePulse(gen, tokenOrTag);
                else _qnStatusDebugLog("task", "revive-skip kind=pulse stale-token ref=" + _qnStatusSafeGenToken(tok));
            } else if (kind === "probe") {
                _qnStatusProbe(gen, tokenOrTag);
            } else if (kind === "remount") {
                if (tokenOrTag === _qnStatusDeferredRemountToken) _qnStatusDeferredRemount(gen, tokenOrTag);
                else _qnStatusDebugLog("task", "revive-skip kind=remount stale-token ref=" + _qnStatusSafeGenToken(tok));
            } else if (kind === "recheck") {
                if (tokenOrTag === _qnStatusRecheckToken) _qnStatusPanelRecheck(gen, tokenOrTag);
                else _qnStatusDebugLog("task", "revive-skip kind=recheck stale-token ref=" + _qnStatusSafeGenToken(tok));
            }
            return true;
        } catch (eRevive) {
            _qnStatusDebugLog("task", "revive-err kind=" + kind + " gen=" + genTok + " err=" + _qnStatusErrText(eRevive));
            return false;
        }
    }

    // RC45：桌面端外部恢复入口（AfterFX.exe -r 把脚本送进正在运行的 AE，共享 ExtendScript 全局环境）。
    // 真实语义（2026-12-24 复核更正）：
    //   - 停靠面板关闭不会调用 stopEngineeringStatus，_qnStatusActive 仍为 true，不能据此判断面板开着/定时器健康；
    //     心跳是否存活看 __pstQnStatusExternalState().tickAgeMs（状态文件每 60s 心跳写一次，健康年龄通常 0–61s）。
    //   - visible：best-effort 面板可见性（true/false/unknown）。真机未验证前不得把它当作可靠的放行依据；
    //     外部恢复只在 visible === true 时软重挂，false/unknown 一律跳过（宁可不救，避免关闭面板后被自动复活）。
    // - __pstQnStatusExternalState：只读快照（基础类型字段），供外部脚本判断本面板会话心跳是否新鲜。
    // - __pstQnStatusExternalRevive：外部触发的整轮重挂（轮换 gen/取消旧数字任务/重挂主循环+watchdog+pulse+probe 链）
    //   并立即 force 上报一轮刷新状态文件；不重建 UI、不 eval 整脚本。busy/不新鲜/不可见时跳过，异常一律吞掉返回 false。
    function _qnStatusPanelVisibleSignal() {
        try {
            var w = _qnStatusWin;
            if (!w) return "unknown";
            try {
                var v = w.visible;
                if (v === true) {
                    try {
                        if (w.shown === false) return "false";
                    } catch (eVisShown) {}
                    return "true";
                }
                if (v === false) return "false";
                try {
                    if (w.shown === true) return "true";
                    if (w.shown === false) return "false";
                } catch (eVisShown2) {}
            } catch (eVisRead) {
                return "unknown";
            }
            return "unknown";
        } catch (eVis) {
            return "unknown";
        }
    }

    function _qnStatusExternalState() {
        var out = {
            ok: true,
            active: false,
            visible: "unknown",
            gen: "",
            instanceId: "",
            lastTickAt: 0,
            lastWatchdogAt: 0,
            startedAt: 0,
            nowMs: 0,
            tickAgeMs: -1,
            busy: false,
            statusPath: "",
            // RC46：watchdog/调度任务状态诊断（只读快照，供桌面日志 [enter]/[state]/[result] 摘要）
            watchdogAgeMs: -1,
            tickRepeatOk: false,
            watchdogRepeatOk: false,
            oneShotPending: false,
            watchdogPending: false,
            tickBusy: false,
            probeCount: 0,
            lastProbeAt: 0,
            lastProbeTag: "",
            pendingProbes: 0,
            lastDocSwitchAt: 0,
            bootProbeDone: false,
            probePulseFireCount: 0,
            taskState: ""
        };
        try {
            var nowMs = _qnStatusNowMs();
            var lastTickAt = Number(_qnStatusLastTickAt) || 0;
            var lastWatchdogAt = Number(_qnStatusLastWatchdogAt) || 0;
            var pendingProbes = _qnStatusProbeTasks ? _qnStatusProbeTasks.length : 0;
            out.active = !!_qnStatusActive;
            out.visible = _qnStatusPanelVisibleSignal();
            out.gen = String(_qnStatusGen || "");
            out.instanceId = String(getStatusInstanceId() || "");
            out.lastTickAt = lastTickAt;
            out.lastWatchdogAt = lastWatchdogAt;
            out.startedAt = Number(_qnStatusStartedAt) || 0;
            out.nowMs = nowMs;
            out.tickAgeMs = lastTickAt > 0 ? (nowMs - lastTickAt) : -1;
            out.watchdogAgeMs = lastWatchdogAt > 0 ? (nowMs - lastWatchdogAt) : -1;
            out.busy = _qnStatusBusyFresh(nowMs);
            out.statusPath = String(getStatusInstanceFilePath() || "");
            out.tickRepeatOk = !!_qnStatusRepeatOk;
            out.watchdogRepeatOk = !!_qnStatusWatchdogRepeatOk;
            out.oneShotPending = !!_qnStatusOneShotPending;
            out.watchdogPending = !!_qnStatusWatchdogPending;
            out.tickBusy = !!_qnStatusTickBusy;
            out.probeCount = Number(_qnStatusProbeFireCount) || 0;
            out.lastProbeAt = Number(_qnStatusProbeLastAt) || 0;
            out.lastProbeTag = String(_qnStatusProbeLastTag || "");
            out.pendingProbes = pendingProbes;
            out.lastDocSwitchAt = Number(_qnStatusLastDocSwitchAt) || 0;
            out.bootProbeDone = !!_qnStatusBootProbeDone;
            out.probePulseFireCount = Number(_qnStatusProbePulseFireCount) || 0;
            out.taskState = "tick=" + (_qnStatusRepeatOk ? "repeat" : "off") +
                ",wd=" + (_qnStatusWatchdogRepeatOk ? "repeat" : "off") +
                ",oneShot=" + (_qnStatusOneShotPending ? 1 : 0) +
                ",wdPending=" + (_qnStatusWatchdogPending ? 1 : 0) +
                ",probes=" + pendingProbes;
        } catch (eExtState) {
            out.ok = false;
            out.err = _qnStatusErrText(eExtState);
        }
        return out;
    }

    function _qnStatusExternalRevive(reason, force) {
        var tag = String(reason === undefined || reason === null ? "" : reason);
        if (tag.length > 80) tag = tag.substring(0, 80);
        try {
            var nowMs = _qnStatusNowMs();
            var tickAt = Number(_qnStatusLastTickAt) || 0;
            var tickAge = tickAt > 0 ? (nowMs - tickAt) : -1;
            var vis = _qnStatusPanelVisibleSignal();
            _qnStatusDebugLog("external", "revive-request reason=" + tag + " active=" + (_qnStatusActive ? 1 : 0) +
                " visible=" + vis + " gen=" + _qnStatusSafeGenToken(_qnStatusGen) + " tickAgeMs=" + tickAge + " force=" + (force ? 1 : 0));
            if (!_qnStatusActive) {
                _qnStatusDebugLog("external", "revive-skip reason=" + tag + " why=inactive");
                return false;
            }
            if (vis !== "true") {
                // 面板不可见或无法确认（关闭停靠面板/_qnStatusActive 仍为 true）：绝不自动恢复
                _qnStatusDebugLog("external", "revive-skip reason=" + tag + " why=visible-" + vis);
                return false;
            }
            _qnStatusClearStaleBusy(nowMs, "external", "reason=" + tag);
            if (_qnStatusBusyFresh(nowMs)) {
                // 已有新鲜 tick 在执行中：宿主还能跑脚本，不打断；仅记日志返回 false
                _qnStatusDebugLog("external", "revive-skip reason=" + tag + " why=busy-fresh");
                return false;
            }
            if (!force && tickAge >= 0 && tickAge < _qnStatusExternalFreshMs) {
                _qnStatusDebugLog("external", "revive-skip reason=" + tag + " why=tick-fresh tickAgeMs=" + tickAge);
                return false;
            }
            var ok = _qnStatusFullRemount("external-revive", "external", true, false);
            if (ok) {
                try { reportCurrentEngineering(true); } catch (eExtReport) {
                    _qnStatusDebugLog("external", "report-err=" + _qnStatusErrText(eExtReport));
                }
            }
            _qnStatusDebugLog("external", "revive-result reason=" + tag + " ok=" + (ok ? 1 : 0) +
                " visible=" + vis + " gen=" + _qnStatusSafeGenToken(_qnStatusGen) +
                " lastTickAt=" + (Number(_qnStatusLastTickAt) || 0));
            return !!ok;
        } catch (eExtRevive) {
            _qnStatusDebugLog("external", "revive-err reason=" + tag + " err=" + _qnStatusErrText(eExtRevive));
            return false;
        }
    }

    // 文档切换时：替换/安排短延迟 doc probe 链 + 不节流健康校验（fromTick=true 表示就在本轮 tick 内调用，跳过 busy 自阻塞）
    function _qnStatusHandleDocSwitch(gen) {
        try {
            if (!_qnStatusActive || gen !== _qnStatusGen) return false;
            var g = gen || _qnStatusGen;
            var gTok = _qnStatusSafeGenToken(g);
            _qnStatusLastDocSwitchAt = _qnStatusNowMs();
            var replaced = _qnStatusCancelProbesBySource("doc", "doc-switch-replace");
            _qnStatusSetProbeChain("doc", null);
            var scheduled = _qnStatusScheduleProbeLadder(_qnStatusDocProbeDelaysMs, "doc", g);
            var ensured = false;
            try { ensured = _qnEnsureStatusTimers("docSwitch", true); } catch (eDocSwitchEnsure) {
                _qnStatusDebugLog("bootstrap", "docSwitch-ensure-err=" + _qnStatusErrText(eDocSwitchEnsure));
            }
            _qnStatusDebugLog("bootstrap", "docSwitch gen=" + gTok + " replacedProbes=" + replaced +
                " scheduledProbes=" + scheduled + " chainSteps=" + _qnStatusDocProbeDelaysMs.length +
                " chain=" + String((_qnStatusGetProbeChain("doc") || {}).id || "") +
                " ensure=" + (ensured ? 1 : 0) + " lastTickAt=" + _qnStatusLastTickAt);
            return ensured;
        } catch (eDocSwitch) {
            _qnStatusDebugLog("bootstrap", "docSwitch-err=" + _qnStatusErrText(eDocSwitch));
            return false;
        }
    }

    // probe 回调：只在诊断日志写 [probe]，失联时走 ensure 恢复（数字 id 取消旧任务 + 重挂 + 补跑 tick）；
    // 链式阶梯：本条真正触发后再排下一条（boot/doc）；tail 触发后自续下一条 tail；
    // 若触发后既无链步也无其它存活待触发 probe，则补挂 tail（按 prune 后的存活记录判断，不看历史记录数）。
    function _qnStatusProbe(gen, tag) {
        var genTok = _qnStatusSafeGenToken(gen);
        var tagStr = String(tag === undefined || tag === null ? "" : tag);
        var nowMs = _qnStatusNowMs();
        try {
            _qnStatusDebugLog("probe", "enter tag=" + tagStr + " gen=" + genTok + " match=" +
                ((_qnStatusActive && gen === _qnStatusGen) ? 1 : 0));
            if (!_qnStatusActive || gen !== _qnStatusGen) {
                _qnStatusDebugLog("probe", "ignore-stale tag=" + tagStr + " gen=" + genTok);
                return;
            }
            var rec = _qnStatusRemoveProbeRecord(tagStr);
            if (rec) {
                _qnStatusDebugLog("probe", "fire tag=" + tagStr + " id=" + rec.id + " source=" + rec.source +
                    " step=" + rec.step + " sinceSchedMs=" + (nowMs - (Number(rec.schedAtMs) || nowMs)) +
                    " lateMs=" + (nowMs - (Number(rec.dueAtMs) || nowMs)));
            } else {
                var untrackedPruned = _qnStatusUntrackPrunedProbeByTag(tagStr);
                _qnStatusDebugLog("probe", "fire tag=" + tagStr + " id=orphan source=unknown" +
                    (untrackedPruned > 0 ? (" untrackedPruned=" + untrackedPruned) : ""));
                if (untrackedPruned > 0) {
                    try { _qnStatusSyncTimerRegistry(_qnStatusGen); } catch (eOrphanSync) {}
                }
            }
            _qnStatusProbeFireCount += 1;
            _qnStatusProbeLastAt = nowMs;
            _qnStatusProbeLastTag = tagStr;
            var pruned = _qnStatusPruneOverdueProbes(nowMs);
            var tickAt = Number(_qnStatusLastTickAt) || 0;
            var wdAt = Number(_qnStatusLastWatchdogAt) || 0;
            var tickAge = tickAt > 0 ? (nowMs - tickAt) : -1;
            var wdAge = wdAt > 0 ? (nowMs - wdAt) : -1;
            var busyFresh = _qnStatusBusyFresh(nowMs);
            _qnStatusDebugLog("probe", "health tag=" + tagStr + " tickAgeMs=" + tickAge + " wdAgeMs=" + wdAge +
                " tickRepeatOk=" + (_qnStatusRepeatOk ? 1 : 0) + " wdRepeatOk=" + (_qnStatusWatchdogRepeatOk ? 1 : 0) +
                " busy=" + (busyFresh ? 1 : 0) + " tickId=" + _qnStatusTickTaskId + " wdId=" + _qnStatusWatchdogTaskId +
                " pendingProbes=" + _qnStatusProbeTasks.length + " pruned=" + pruned);
            var did = false;
            if (busyFresh) {
                _qnStatusDebugLog("probe", "result tag=" + tagStr + " action=busy-skip");
            } else {
                did = _qnEnsureStatusTimers("probe-" + (rec ? rec.source : "orphan"));
                var afterTickAt = Number(_qnStatusLastTickAt) || 0;
                _qnStatusDebugLog("probe", "result tag=" + tagStr + " action=" + (did ? "recover" : "healthy") +
                    " tickId=" + _qnStatusTickTaskId + " wdId=" + _qnStatusWatchdogTaskId +
                    " tickAgeAfterMs=" + (afterTickAt > 0 ? (_qnStatusNowMs() - afterTickAt) : -1));
            }
            // 1) 链式阶梯：上一条真正触发后再排下一条（boot/doc）；不再一次性预排全部 step
            var rearmed = "skip";
            var src = rec ? String(rec.source || "") : "";
            if (rec && (src === "boot" || src === "doc")) {
                var chain = _qnStatusGetProbeChain(src);
                var recStep = Number(rec.step);
                if (chain && chain.gen === _qnStatusGen && String(rec.chainId || "") === String(chain.id || "") &&
                    recStep + 1 === chain.nextIdx) {
                    if (chain.nextIdx < chain.delays.length) {
                        var nextStep = chain.nextIdx;
                        var nextDelay = _qnStatusProbeStepDelay(chain.delays, nextStep);
                        if (_qnStatusScheduleProbe(nextDelay, src, _qnStatusGen, nextStep, chain.id)) {
                            chain.nextIdx = nextStep + 1;
                            rearmed = "chain";
                            _qnStatusDebugLog("probe", "chain tag=" + tagStr + " source=" + src + " nextStep=" + nextStep +
                                " delayMs=" + nextDelay + " nextIdx=" + chain.nextIdx + " chain=" + String(chain.id || ""));
                        } else {
                            _qnStatusDebugLog("bootstrap", "probe-chain-sched-failed source=" + src + " step=" + nextStep);
                        }
                    } else {
                        _qnStatusSetProbeChain(src, null);
                        if (src === "boot") _qnStatusBootProbeDone = true;
                        _qnStatusDebugLog("bootstrap", "probe-chain-done source=" + src + " tag=" + tagStr);
                    }
                }
            }
            // 2) tail 周期尾链：tail 触发后自续下一条（30s 一次，低开销；被丢弃时由 pulse 按存活判断补挂）
            if (rec && src === "tail") {
                if (_qnStatusScheduleProbe(_qnStatusProbeTailMs, "tail", _qnStatusGen, -1)) rearmed = "tail-chain";
            }
            // 3) 顺带推进其它无存活待触发记录的链（例如本轮 prune 掉了某条链的唯一记录）
            if (_qnStatusEnsureProbeChains("probe-" + (rec ? src : "orphan"))) {
                if (rearmed === "skip") rearmed = "chain";
            }
            // 4) 独立周期 pulse 若也丢失/未挂，借本次 probe 触发补挂回来（force=true：忽略失败退避，下一次 probe 即重试）
            var pulseOk = _qnStatusEnsureProbePulse("probe-" + (rec ? src : "orphan"), true);
            // 5) 仍无存活待触发 probe（按 prune 后的存活记录数，不看历史累计）→ 补挂 tail
            var pending = _qnStatusProbeTasks.length;
            if (pending === 0) {
                var tailOk = _qnStatusScheduleProbe(_qnStatusProbeTailMs, "tail", _qnStatusGen, -1);
                _qnStatusDebugLog("probe", "rearm tag=" + tagStr + " action=tail ok=" + (tailOk ? 1 : 0) +
                    " delayMs=" + _qnStatusProbeTailMs + " pending=0");
            } else {
                _qnStatusDebugLog("probe", "rearm tag=" + tagStr + " action=" + rearmed + " pending=" + pending +
                    " pulseRemount=" + (pulseOk ? 1 : 0));
            }
        } catch (eProbe) {
            _qnStatusDebugLog("probe", "err tag=" + tagStr + " err=" + _qnStatusErrText(eProbe));
        }
    }

    // 兜底一次性自预约链：同一时刻最多 1 个待触发 tick，防止叠加/雪崩
    function _qnScheduleStatusTick(delayMs) {
        if (!_qnStatusActive) return false;
        if (_qnStatusRepeatOk) return false;
        if (_qnStatusOneShotPending) return false;
        var gen = _qnStatusGen;
        var ms = Math.max(50, Math.floor(Number(delayMs) || _qnStatusTickIntervalMs));
        _qnStatusOneShotPending = true;
        var info = _qnStatusMountTask("tickOneShot", gen, ms, false, "oneshot");
        if (info.ok) return true;
        _qnStatusOneShotPending = false;
        _qnStatusTickOneShotId = 0;
        _qnStatusTickOneShotAt = 0;
        return false;
    }

    function _qnScheduleStatusWatchdog(delayMs) {
        if (!_qnStatusActive) return false;
        if (_qnStatusWatchdogRepeatOk) return false;
        if (_qnStatusWatchdogPending) return false;
        var gen = _qnStatusGen;
        var ms = Math.max(50, Math.floor(Number(delayMs) || _qnStatusWatchdogIntervalMs));
        _qnStatusWatchdogPending = true;
        var info = _qnStatusMountTask("watchdogOneShot", gen, ms, false, "oneshot");
        if (info.ok) return true;
        _qnStatusWatchdogPending = false;
        _qnStatusWatchdogOneShotId = 0;
        _qnStatusWatchdogOneShotAt = 0;
        return false;
    }

    // 恢复主重复任务：先取消当前已挂 tick 数字 id（重复或一次性兜底），再重新安装 repeat=true
    function _qnRestoreStatusRepeat(gen) {
        if (!_qnStatusActive || gen !== _qnStatusGen) return false;
        var oldTickId = _qnStatusTickTaskId;
        var oldOneShotId = _qnStatusTickOneShotId;
        _qnStatusTickTaskId = 0;
        _qnStatusTickTaskIsRepeat = false;
        _qnStatusTickOneShotId = 0;
        _qnStatusTickOneShotAt = 0;
        // RC42 fix1：无论旧一次性任务是否有数字 id（无 id 宿主 id=0），恢复时都清 pending；
        // 否则重挂 repeat 仍失败时 _qnScheduleStatusTick 因 pending 无法重挂新的一次性兜底
        _qnStatusOneShotPending = false;
        _qnStatusCancelTaskId(oldTickId, "restore-tick-repeat");
        if (oldOneShotId > 0) _qnStatusCancelTaskId(oldOneShotId, "restore-tick-oneshot");
        var info = _qnStatusMountTask("tick", gen, _qnStatusTickIntervalMs, true, "restore");
        _qnStatusRepeatOk = info.ok;
        // 仅新重复任务真正挂上才刷新健康时间戳；失败时不刷新，交由调用方重挂一次性兜底/后续重试，
        // 避免调度全部失败时 lastTickAt 被反复刷新导致永远不 stale
        if (_qnStatusRepeatOk) _qnStatusLastTickAt = _qnStatusNowMs();
        _qnStatusDebugLog("restore", "kind=tick repeatOk=" + (_qnStatusRepeatOk ? 1 : 0) + " id=" + info.id + " gen=" + _qnStatusSafeGenToken(gen));
        _qnStatusDebugLog("remount", "target=tick oldId=" + oldTickId + " oldOneShotId=" + oldOneShotId +
            " newId=" + info.id + " ok=" + (_qnStatusRepeatOk ? 1 : 0) + " gen=" + _qnStatusSafeGenToken(gen));
        return _qnStatusRepeatOk;
    }

    function _qnRestoreStatusWatchdogRepeat(gen) {
        if (!_qnStatusActive || gen !== _qnStatusGen) return false;
        var oldWdId = _qnStatusWatchdogTaskId;
        var oldOneShotId = _qnStatusWatchdogOneShotId;
        _qnStatusWatchdogTaskId = 0;
        _qnStatusWatchdogTaskIsRepeat = false;
        _qnStatusWatchdogOneShotId = 0;
        _qnStatusWatchdogOneShotAt = 0;
        _qnStatusWatchdogPending = false;
        _qnStatusCancelTaskId(oldWdId, "restore-watchdog-repeat");
        if (oldOneShotId > 0) _qnStatusCancelTaskId(oldOneShotId, "restore-watchdog-oneshot");
        var info = _qnStatusMountTask("watchdog", gen, _qnStatusWatchdogIntervalMs, true, "restore");
        _qnStatusWatchdogRepeatOk = info.ok;
        if (_qnStatusWatchdogRepeatOk) _qnStatusLastWatchdogAt = _qnStatusNowMs();
        _qnStatusDebugLog("restore", "kind=watchdog repeatOk=" + (_qnStatusWatchdogRepeatOk ? 1 : 0) + " id=" + info.id + " gen=" + _qnStatusSafeGenToken(gen));
        _qnStatusDebugLog("remount", "target=watchdog oldId=" + oldWdId + " oldOneShotId=" + oldOneShotId +
            " newId=" + info.id + " ok=" + (_qnStatusWatchdogRepeatOk ? 1 : 0) + " gen=" + _qnStatusSafeGenToken(gen));
        return _qnStatusWatchdogRepeatOk;
    }

    function _qnStatusTick(gen, fromWatchdog, token) {
        var genTok = _qnStatusSafeGenToken(gen);
        _qnStatusDebugLog("tick", "enter gen=" + genTok + " match=" + ((_qnStatusActive && gen === _qnStatusGen) ? 1 : 0) +
            " fromWd=" + (fromWatchdog ? 1 : 0) + " busy=" + (_qnStatusTickBusy ? 1 : 0) +
            " token=" + (token ? _qnStatusSafeGenToken(token) : "-"));
        if (!_qnStatusActive || gen !== _qnStatusGen) {
            // 旧面板会话残留回调：gen 不匹配直接 return（不再触碰宿主 cancelTask）
            _qnStatusDebugLog("tick", "ignore-stale gen=" + genTok + " active=" + (_qnStatusActive ? 1 : 0));
            return;
        }
        // RC44：同 gen 旧任务（已重挂/被宿主复活）令牌过期直接忽略，确保只有一个活跃 tick 循环
        if (token !== undefined && token !== null && token !== "" && token !== _qnStatusTickToken) {
            _qnStatusDebugLog("tick", "ignore-stale-token gen=" + genTok + " token=" + _qnStatusSafeGenToken(token) +
                " current=" + _qnStatusSafeGenToken(_qnStatusTickToken));
            return;
        }
        if (!fromWatchdog) {
            // 当前 tick 已触发：清除兜底链“待触发”标记与已触发一次性任务 id/时间戳
            _qnStatusOneShotPending = false;
            _qnStatusTickOneShotAt = 0;
            if (_qnStatusTickOneShotId) {
                _qnStatusTickOneShotId = 0;
                _qnStatusSyncTimerRegistry(_qnStatusGen);
            }
        }
        var nowTick = _qnStatusNowMs();
        if (_qnStatusBusyFresh(nowTick)) {
            var busyElapsed = nowTick - (Number(_qnStatusTickBusyAt) || 0);
            // 重入保护：上一轮 tick 尚未结束（AE 忙/同步耗时），跳过本轮不叠加；兜底链补挂下一轮避免断链
            _qnStatusDebugLog("tick", "busy=skip gen=" + genTok + " elapsedMs=" + busyElapsed);
            if (!_qnStatusRepeatOk) _qnScheduleStatusTick(_qnStatusTickIntervalMs);
            return;
        }
        if (_qnStatusTickBusy) {
            // RC42：busy 超过阈值（宿主静默中止导致 finally 未执行），上一轮已死，重置后继续本次 tick
            _qnStatusClearStaleBusy(nowTick, "tick", "gen=" + genTok);
        }
        _qnStatusTickBusy = true;
        _qnStatusTickBusyAt = nowTick;
        var wdRescued = false;
        try {
            if (typeof _qnConfigCheck === "function") {
                try { _qnConfigCheck(); } catch (eCfgTick) { _qnStatusDebugLog("tick", "configCheck-err=" + _qnStatusErrText(eCfgTick)); }
            }
            if (!_qnStatusActive || gen !== _qnStatusGen) return;
            // RC39：切换工程后不关闭面板也自动重新识别项目并刷新面板状态（放在上报之前，保证同一次 tick 用新项目上下文上报）
            if (typeof _qnDocCheck === "function") {
                try { _qnDocCheck(); } catch (eDocTick) { _qnStatusDebugLog("tick", "docCheck-err=" + _qnStatusErrText(eDocTick)); }
            }
            if (!_qnStatusActive || gen !== _qnStatusGen) return;
            var repRes = "err";
            try { repRes = reportCurrentEngineering(false) === false ? "fail" : "ok"; } catch (eReportTick) {
                repRes = "err";
                _qnStatusDebugLog("tick", "report-err=" + _qnStatusErrText(eReportTick));
            }
            _qnStatusDebugLog("tick", "report gen=" + genTok + " result=" + repRes);
            if (!_qnStatusActive || gen !== _qnStatusGen) return;
            try { _qnPollRenderQueue(); } catch (eRqPoll) { _qnStatusDebugLog("tick", "rqPoll-err=" + _qnStatusErrText(eRqPoll)); }
            if (!_qnStatusActive || gen !== _qnStatusGen) return;
            // RC42：watchdog 互救——watchdog 长时间未触发（3 个周期）、兜底链断裂/丢拍时重挂 watchdog
            if (!fromWatchdog) {
                var wdNow = _qnStatusNowMs();
                var wdLast = Number(_qnStatusLastWatchdogAt) || 0;
                var wdSilent = (wdLast <= 0) || ((wdNow - wdLast) > _qnStatusWatchdogRescueMs);
                var wdPendingFresh = !_qnStatusWatchdogRepeatOk &&
                    _qnStatusOneShotFresh(_qnStatusWatchdogPending, _qnStatusWatchdogOneShotAt, _qnStatusWatchdogOneShotStaleMs, wdNow);
                var wdChainBroken = !_qnStatusWatchdogRepeatOk && !_qnStatusWatchdogPending;
                var wdPendingStale = !_qnStatusWatchdogRepeatOk && _qnStatusWatchdogPending && !wdPendingFresh;
                if (!wdPendingFresh && (wdSilent || wdChainBroken || wdPendingStale)) {
                    _qnStatusDebugLog("tick", "watchdog-rescue gen=" + genTok + " silentMs=" + (wdLast > 0 ? (wdNow - wdLast) : -1) +
                        " repeatOk=" + (_qnStatusWatchdogRepeatOk ? 1 : 0) + " pending=" + (_qnStatusWatchdogPending ? 1 : 0) +
                        " pendingFresh=" + (wdPendingFresh ? 1 : 0));
                    wdRescued = true;
                    _qnRestoreStatusWatchdogRepeat(gen);
                    if (!_qnStatusWatchdogRepeatOk) _qnScheduleStatusWatchdog(_qnStatusWatchdogIntervalMs);
                }
            }
            // RC44 review2：tick 也对称巡检 pulse/tail/待触发 probe（pulse+tail 同时被丢但 tick 存活时自动补挂）
            if (!fromWatchdog) {
                try { _qnStatusProbeMaintain("tick", _qnStatusNowMs(), false); } catch (eTickProbe) {
                    _qnStatusDebugLog("tick", "probe-maint-err=" + _qnStatusErrText(eTickProbe));
                }
            }
        } catch (eTickAll) {
            _qnStatusDebugLog("tick", "err=" + _qnStatusErrText(eTickAll));
        } finally {
            _qnStatusTickBusy = false;
            _qnStatusTickBusyAt = 0;
            _qnStatusLastTickAt = _qnStatusNowMs();
            // 兜底：仅当重复任务未生效且会话仍活跃时，才安排下一次一次性 tick
            if (_qnStatusActive && gen === _qnStatusGen && !_qnStatusRepeatOk) {
                _qnScheduleStatusTick(_qnStatusTickIntervalMs);
            }
            _qnStatusDebugLog("tick", "exit gen=" + genTok + " lastTickAt=" + _qnStatusLastTickAt + " repeatOk=" + (_qnStatusRepeatOk ? 1 : 0) + " wdRescued=" + (wdRescued ? 1 : 0));
        }
    }

    // 轻量 watchdog：每 5s 检查主 tick 时间；主循环被 AE 丢弃/重复任务未生效时恢复主重复任务并立即补跑一轮
    function _qnStatusWatchdog(gen, token) {
        var genTok = _qnStatusSafeGenToken(gen);
        _qnStatusDebugLog("watchdog", "enter gen=" + genTok + " match=" + ((_qnStatusActive && gen === _qnStatusGen) ? 1 : 0) +
            " token=" + (token ? _qnStatusSafeGenToken(token) : "-"));
        if (!_qnStatusActive || gen !== _qnStatusGen) {
            _qnStatusDebugLog("watchdog", "ignore-stale gen=" + genTok);
            return;
        }
        // RC44：同 gen 旧 watchdog（已重挂/被宿主复活）令牌过期直接忽略，确保只有一个活跃 watchdog 循环
        if (token !== undefined && token !== null && token !== "" && token !== _qnStatusWatchdogToken) {
            _qnStatusDebugLog("watchdog", "ignore-stale-token gen=" + genTok + " token=" + _qnStatusSafeGenToken(token) +
                " current=" + _qnStatusSafeGenToken(_qnStatusWatchdogToken));
            return;
        }
        _qnStatusWatchdogPending = false;
        _qnStatusWatchdogOneShotAt = 0;
        if (_qnStatusWatchdogOneShotId) {
            _qnStatusWatchdogOneShotId = 0;
            _qnStatusSyncTimerRegistry(_qnStatusGen);
        }
        var nowMs = _qnStatusNowMs();
        _qnStatusLastWatchdogAt = nowMs;
        try {
            // RC42 fix1：busy 仅在新鲜窗口内阻止自愈；stale busy 先清零，再恢复主任务并补跑
            var busyFresh = _qnStatusBusyFresh(nowMs);
            var busyStaleCleared = _qnStatusClearStaleBusy(nowMs, "watchdog", "gen=" + genTok);
            var lastAt = Number(_qnStatusLastTickAt) || 0;
            var age = lastAt > 0 ? (nowMs - lastAt) : -1;
            if (!busyFresh && (busyStaleCleared || (lastAt > 0 && age > _qnStatusWatchdogStaleMs))) {
                // 先清掉可能已丢失的待触发标记，再恢复重复任务并补跑一轮
                _qnStatusDebugLog("watchdog", "gen=" + genTok + " tickAgeMs=" + age + " action=restore busyStale=" + (busyStaleCleared ? 1 : 0));
                _qnRestoreStatusRepeat(gen);
                _qnStatusTick(gen, true);
            } else {
                _qnStatusDebugLog("watchdog", "gen=" + genTok + " tickAgeMs=" + age + " action=none busy=" + (busyFresh ? 1 : 0) + " busyStale=" + (busyStaleCleared ? 1 : 0));
            }
        } catch (eWdBody) {
            _qnStatusDebugLog("watchdog", "gen=" + genTok + " err=" + _qnStatusErrText(eWdBody));
        }
        // RC44 review2：watchdog 也对称巡检 pulse/tail/待触发 probe（不只 pulse 救 tick/watchdog）
        try { _qnStatusProbeMaintain("watchdog", _qnStatusNowMs(), false); } catch (eWdProbe) {
            _qnStatusDebugLog("watchdog", "probe-maint-err=" + _qnStatusErrText(eWdProbe));
        }
        if (_qnStatusActive && gen === _qnStatusGen && !_qnStatusWatchdogRepeatOk) {
            _qnScheduleStatusWatchdog(_qnStatusWatchdogIntervalMs);
        }
    }

    // RC42：幂等自愈入口——仅补挂失效/丢失的调度任务；健康时不取消、不新建任务
    // RC44：fromTick=true 表示调用方就在当前 tick 体内（如 docSwitch 强制健康校验）：
    //       跳过 busy 自阻塞、不清自己的 busy，恢复成功后也不再嵌套补跑 tick（当前 tick 正在执行）。
    function _qnEnsureStatusTimers(reason, fromTick, panelFast) {
        if (!_qnStatusActive) return false;
        var did = false;
        var insideTick = !!fromTick;
        var fastPanel = !!panelFast && !insideTick;
        try {
            var gen = _qnStatusGen;
            var genTok = _qnStatusSafeGenToken(gen);
            var nowMs = _qnStatusNowMs();
            // RC42 fix1：新鲜 busy 才视为 tick 运行中；stale busy 先清零并走恢复+补跑
            if (_qnStatusBusyFresh(nowMs)) {
                if (!insideTick) {
                    _qnStatusDebugLog("ensure", "reason=" + reason + " action=busy-skip gen=" + genTok);
                    return false;
                }
                _qnStatusDebugLog("ensure", "reason=" + reason + " busy=from-tick gen=" + genTok);
            }
            var busyStaleCleared = insideTick ? false : _qnStatusClearStaleBusy(nowMs, "ensure", "reason=" + reason + " gen=" + genTok);
            // RC44 review3 P1：面板事件路径不等待旧 6.5s/15s/35s 阈值；失联或处于启动清理窗口时直接整轮重挂
            if (fastPanel) {
                var fullReason = _qnStatusPanelFullRemountReason(nowMs, busyStaleCleared);
                if (fullReason) {
                    _qnStatusDebugLog("ensure", "reason=" + reason + " action=full-remount trigger=" + fullReason + " gen=" + genTok);
                    var fullRemounted = _qnStatusFullRemount(fullReason, "panel-" + reason, false, false);
                    return fullRemounted;
                }
            }
            var lastTickAt = Number(_qnStatusLastTickAt) || 0;
            var tickAge = lastTickAt > 0 ? (nowMs - lastTickAt) : -1;
            var tickPending = !_qnStatusRepeatOk && _qnStatusOneShotPending;
            var tickPendingFresh = tickPending &&
                _qnStatusOneShotFresh(_qnStatusOneShotPending, _qnStatusTickOneShotAt, _qnStatusTickOneShotStaleMs, nowMs);
            var tickPendingStale = tickPending && !tickPendingFresh;
            var tickStaleLimit = fastPanel ? _qnStatusPanelTickStaleMs : _qnStatusWatchdogStaleMs;
            var tickStale = lastTickAt > 0 && tickAge > tickStaleLimit && !tickPendingFresh;
            var tickChainBroken = !_qnStatusRepeatOk && !_qnStatusOneShotPending;
            if (busyStaleCleared || tickStale || tickChainBroken || tickPendingStale) {
                _qnStatusDebugLog("ensure", "reason=" + reason + " action=tick stale=" + (tickStale ? 1 : 0) +
                    " chainBroken=" + (tickChainBroken ? 1 : 0) + " pendingStale=" + (tickPendingStale ? 1 : 0) +
                    " busyStale=" + (busyStaleCleared ? 1 : 0) + " tickAgeMs=" + tickAge + " gen=" + genTok);
                _qnRestoreStatusRepeat(gen);
                var tickRecovered = !!_qnStatusRepeatOk;
                if (!_qnStatusRepeatOk) {
                    if (_qnScheduleStatusTick(_qnStatusTickIntervalMs)) tickRecovered = true;
                }
                if (tickRecovered) {
                    did = true;
                    // 恢复成功后立即补跑一轮 tick（避免等下一轮/下一周期）；fromWatchdog=true 不破坏兜底 pending
                    if (!insideTick) {
                        _qnStatusTick(gen, true);
                        nowMs = _qnStatusNowMs();
                    }
                } else {
                    _qnStatusDebugLog("ensure", "reason=" + reason + " tick-recover-failed gen=" + genTok);
                }
            }
            var lastWdAt = Number(_qnStatusLastWatchdogAt) || 0;
            var wdAge = (nowMs - lastWdAt);
            var wdPending = !_qnStatusWatchdogRepeatOk && _qnStatusWatchdogPending;
            var wdPendingFresh = wdPending &&
                _qnStatusOneShotFresh(_qnStatusWatchdogPending, _qnStatusWatchdogOneShotAt, _qnStatusWatchdogOneShotStaleMs, nowMs);
            var wdPendingStale = wdPending && !wdPendingFresh;
            var wdStaleLimit = fastPanel ? _qnStatusPanelWatchdogStaleMs : _qnStatusWatchdogRescueMs;
            var wdStale = (lastWdAt <= 0 || wdAge > wdStaleLimit) && !wdPendingFresh;
            var wdChainBroken = !_qnStatusWatchdogRepeatOk && !_qnStatusWatchdogPending;
            if (wdStale || wdChainBroken || wdPendingStale) {
                _qnStatusDebugLog("ensure", "reason=" + reason + " action=watchdog stale=" + (wdStale ? 1 : 0) +
                    " chainBroken=" + (wdChainBroken ? 1 : 0) + " pendingStale=" + (wdPendingStale ? 1 : 0) +
                    " wdAgeMs=" + wdAge + " gen=" + genTok);
                _qnRestoreStatusWatchdogRepeat(gen);
                var wdRecovered = !!_qnStatusWatchdogRepeatOk;
                if (!_qnStatusWatchdogRepeatOk) {
                    if (_qnScheduleStatusWatchdog(_qnStatusWatchdogIntervalMs)) wdRecovered = true;
                }
                if (wdRecovered) did = true;
                else _qnStatusDebugLog("ensure", "reason=" + reason + " watchdog-recover-failed gen=" + genTok);
            }
            // RC44 review fix：周期 probe pulse 若丢失/未挂（超 2 周期无触发），ensure 一并重挂（数字 id 取消 + 新令牌）
            var pulseRecovered = false;
            try { pulseRecovered = _qnStatusEnsureProbePulse("ensure-" + reason, false, fastPanel ? _qnStatusPanelPulseStaleMs : 0); } catch (eEnsurePulse2) {
                _qnStatusDebugLog("ensure", "reason=" + reason + " pulse-err=" + _qnStatusErrText(eEnsurePulse2));
            }
            if (pulseRecovered) did = true;
            if (!did) {
                _qnStatusDebugLog("ensure", "reason=" + reason + " action=none gen=" + genTok);
            }
            return did;
        } catch (eEnsure) {
            _qnStatusDebugLog("ensure", "reason=" + reason + " err=" + _qnStatusErrText(eEnsure));
            return did;
        }
    }

    // RC44 review4 P2-1：tick 单独延迟/停滞时寻找“多路同时失联”旁证（watchdog 超 1.5 周期/pulse 超 1.5 周期/
    // pulse 未挂且退避已到期），避免仅凭 tick 抖动就取消全部存活任务；返回空串表示尚无旁证。
    function _qnStatusPanelLostCorroboration(nowMs) {
        try {
            var now = Number(nowMs) || _qnStatusNowMs();
            var lastWdAt = Number(_qnStatusLastWatchdogAt) || 0;
            var wdAge = lastWdAt > 0 ? (now - lastWdAt) : -1;
            var wdPending = !_qnStatusWatchdogRepeatOk && _qnStatusWatchdogPending;
            var wdPendingFresh = wdPending &&
                _qnStatusOneShotFresh(_qnStatusWatchdogPending, _qnStatusWatchdogOneShotAt, _qnStatusWatchdogOneShotStaleMs, now);
            var wdChainBroken = !_qnStatusWatchdogRepeatOk && !_qnStatusWatchdogPending;
            if ((lastWdAt <= 0 || wdAge > _qnStatusPanelWatchdogStaleMs) && !wdPendingFresh) return "watchdog-stale";
            if (wdChainBroken) return "watchdog-chain-broken";
            if (wdPending && !wdPendingFresh) return "watchdog-pending-stale";
            var pulseLastAt = Number(_qnStatusProbePulseLastAt) || 0;
            var pulseAge = pulseLastAt > 0 ? (now - pulseLastAt) : -1;
            if (_qnStatusProbePulseIsRepeat && (pulseLastAt <= 0 || pulseAge > _qnStatusPanelPulseStaleMs)) return "pulse-stale";
            if (!_qnStatusProbePulseIsRepeat) {
                var pulseRetryAt = Number(_qnStatusProbePulseRetryAt) || 0;
                if (pulseRetryAt <= 0 || now >= pulseRetryAt) return "pulse-missing";
            }
        } catch (ePanelCorr) {}
        return "";
    }

    // RC44 review3：面板事件快速失联检测（非 busy/非 actionBusy 时）：
    //  - 启动清理窗口（真机约启动后 10s 清空任务）内的面板事件直接触发整轮重挂；
    //  - RC44 review4 P2-1：tick 延迟超过 6s（或兜底链断/过期）且 watchdog/pulse 旁证也失联才整轮重挂；
    //    仅 tick 单独慢/失联时不整轮重挂/不取消存活任务，由 fastPanel ensure 轻量补挂 tick 或等下一拍；
    //  - RC44 review4 P3-3：启动窗口 cut 收至 startedAt+10000，且整轮重挂后 1s 内不重复整轮重挂（避免首开+清窗双重重挂）；
    //  - watchdog/pulse 单独失联按各自周期在 _qnEnsureStatusTimers 的 fastPanel 阈值里单独补挂。
    function _qnStatusPanelFullRemountReason(nowMs, busyStaleCleared) {
        try {
            if (!_qnStatusActive) return "";
            if (_qnStatusDeferredRemountPending) {
                if (_qnStatusDeferredPendingFresh(nowMs)) return "";
                _qnStatusDeferredRemountPending = false;
                _qnStatusDebugLog("remount", "deferred-stale-panel ageMs=" + (nowMs - (Number(_qnStatusDeferredRemountAt) || 0)) +
                    " id=" + _qnStatusDeferredRemountId);
            }
            var lastFull = Number(_qnStatusLastFullRemountAt) || 0;
            if (lastFull > 0 && nowMs >= lastFull && (nowMs - lastFull) < _qnStatusFullRemountMinGapMs) return "";
            var startedAt = Number(_qnStatusStartedAt) || 0;
            if (startedAt > 0 && nowMs >= startedAt + _qnStatusHostClearStartMs &&
                nowMs <= startedAt + _qnStatusHostClearEndMs &&
                lastFull < startedAt + _qnStatusHostClearRemountCutMs) {
                return "startup-clear-window";
            }
            if (busyStaleCleared) return "tick-lost";
            var lastTickAt = Number(_qnStatusLastTickAt) || 0;
            var tickAge = lastTickAt > 0 ? (nowMs - lastTickAt) : -1;
            var tickPending = !_qnStatusRepeatOk && _qnStatusOneShotPending;
            var tickPendingFresh = tickPending &&
                _qnStatusOneShotFresh(_qnStatusOneShotPending, _qnStatusTickOneShotAt, _qnStatusTickOneShotStaleMs, nowMs);
            var tickPendingStale = tickPending && !tickPendingFresh;
            var tickChainBroken = !_qnStatusRepeatOk && !_qnStatusOneShotPending;
            var tickBad = tickChainBroken || tickPendingStale ||
                (!tickPendingFresh && (lastTickAt <= 0 || tickAge >= _qnStatusPanelTickStaleMs));
            if (!tickBad) return "";
            var corr = _qnStatusPanelLostCorroboration(nowMs);
            if (!corr) return "";
            _qnStatusDebugLog("remount", "panel-full-corroborated trigger=tick-lost corr=" + corr +
                " tickAgeMs=" + tickAge + " wdAgeMs=" + ((Number(_qnStatusLastWatchdogAt) || 0) > 0 ?
                    (nowMs - (Number(_qnStatusLastWatchdogAt) || 0)) : -1) +
                " pulseAgeMs=" + ((Number(_qnStatusProbePulseLastAt) || 0) > 0 ?
                    (nowMs - (Number(_qnStatusProbePulseLastAt) || 0)) : -1));
            return "tick-lost";
        } catch (ePanelRemountReason) {
            _qnStatusDebugLog("remount", "panel-reason-err=" + _qnStatusErrText(ePanelRemountReason));
        }
        return "";
    }

    // RC44 review4 P2-2：调度短延迟独立复核一次性任务（带 gen/令牌、registry、stop/重挂取消）。
    // baselineTickAt 记录事件时的 lastTickAt；复核时若 tick 已推进则视为健康；若未推进且已过预期到期点，
    // 需等 watchdog/pulse 旁证（或总等待超时）确认不是单次 tick 延迟后才整轮恢复。
    function _qnStatusSchedulePanelRecheckAt(reason, source, baselineTickAt, targetAt, deferredFlag, startAt, checks) {
        try {
            if (!_qnStatusActive) return false;
            var nowMs = _qnStatusNowMs();
            var gen = _qnStatusGen;
            var delay = Math.floor(Number(targetAt) - nowMs);
            if (!(delay > 0) || delay < _qnStatusPanelRecheckMinDelayMs) delay = _qnStatusPanelRecheckMinDelayMs;
            if (delay > _qnStatusPanelRecheckMaxDelayMs) delay = _qnStatusPanelRecheckMaxDelayMs;
            if (_qnStatusRecheckId > 0) _qnStatusCancelTaskId(_qnStatusRecheckId, "panel-recheck-replace");
            _qnStatusRecheckSeq += 1;
            var token = "v" + _qnStatusRecheckSeq;
            var code = _qnStatusRecheckCode(gen, token);
            var info = _qnStatusScheduleRaw("panel-recheck:" + String(reason || "event"), code, delay, false);
            if (!info.ok) {
                _qnStatusDebugLog("recheck", "sched-failed reason=" + (reason || "") + " delayMs=" + delay +
                    " gen=" + _qnStatusSafeGenToken(gen));
                return false;
            }
            _qnStatusRecheckId = info.id;
            _qnStatusRecheckPending = true;
            _qnStatusRecheckAt = nowMs;
            _qnStatusRecheckStartAt = (Number(startAt) > 0) ? Number(startAt) : nowMs;
            _qnStatusRecheckTargetAt = nowMs + delay;
            _qnStatusRecheckToken = token;
            _qnStatusRecheckBaselineTickAt = Number(baselineTickAt) || 0;
            _qnStatusRecheckReason = String(reason || "");
            _qnStatusRecheckSource = String(source || "panel");
            _qnStatusRecheckDeferred = !!deferredFlag;
            _qnStatusRecheckChecks = Number(checks) || 0;
            _qnStatusSyncTimerRegistry(gen);
            _qnStatusDebugLog("recheck", "scheduled source=" + _qnStatusRecheckSource + " reason=" + _qnStatusRecheckReason +
                " id=" + info.id + " delayMs=" + delay + " dueAt=" + _qnStatusRecheckTargetAt +
                " baselineTickAt=" + _qnStatusRecheckBaselineTickAt + " startAt=" + _qnStatusRecheckStartAt +
                " deferred=" + (deferredFlag ? 1 : 0) + " checks=" + _qnStatusRecheckChecks +
                " gen=" + _qnStatusSafeGenToken(gen) + " token=" + token);
            return true;
        } catch (eSchedRecheck) {
            _qnStatusDebugLog("recheck", "sched-err=" + _qnStatusErrText(eSchedRecheck));
            return false;
        }
    }

    function _qnStatusEnsurePanelRecheck(reason, source) {
        try {
            if (!_qnStatusActive) return false;
            var nowMs = _qnStatusNowMs();
            if (_qnStatusBusyFresh(nowMs) || _qnStatusTickBusy) return false;
            var lastFullRecheck = Number(_qnStatusLastFullRemountAt) || 0;
            if (lastFullRecheck > 0 && nowMs >= lastFullRecheck &&
                (nowMs - lastFullRecheck) < 2000) return false;
            if (_qnStatusDeferredRemountPending) {
                if (_qnStatusRecheckPending && _qnStatusRecheckAt > 0 &&
                    nowMs >= _qnStatusRecheckAt && (nowMs - _qnStatusRecheckAt) < _qnStatusPanelRecheckStaleMs) {
                    _qnStatusDebugLog("recheck", "already-pending reason=" + (reason || "") +
                        " id=" + _qnStatusRecheckId + " deferred=1");
                    return false;
                }
                var dAt = Number(_qnStatusDeferredRemountAt) || 0;
                var dTarget = dAt + _qnStatusDeferredRemountMs + 400;
                if (dTarget < nowMs + _qnStatusPanelRecheckMinDelayMs) dTarget = nowMs + _qnStatusPanelRecheckMinDelayMs;
                if (_qnStatusRecheckPending) {
                    if (_qnStatusRecheckId > 0) _qnStatusCancelTaskId(_qnStatusRecheckId, "panel-recheck-replace");
                    _qnStatusRecheckPending = false;
                    _qnStatusRecheckId = 0;
                }
                return _qnStatusSchedulePanelRecheckAt(reason, source, Number(_qnStatusLastTickAt) || 0,
                    dTarget, true, nowMs, 0);
            }
            var lastTickAt = Number(_qnStatusLastTickAt) || 0;
            if (lastTickAt <= 0) return false;
            var tickAge = nowMs - lastTickAt;
            if (tickAge >= 0 && tickAge < _qnStatusPanelRecheckMinAgeMs) return false;
            if (!_qnStatusRepeatOk && _qnStatusOneShotPending) {
                var fallbackFresh = _qnStatusOneShotFresh(_qnStatusOneShotPending, _qnStatusTickOneShotAt,
                    _qnStatusTickOneShotStaleMs, nowMs);
                if (fallbackFresh) return false;
            }
            if (_qnStatusRecheckPending && _qnStatusRecheckAt > 0 &&
                nowMs >= _qnStatusRecheckAt && (nowMs - _qnStatusRecheckAt) < _qnStatusPanelRecheckStaleMs) {
                _qnStatusDebugLog("recheck", "already-pending reason=" + (reason || "") +
                    " id=" + _qnStatusRecheckId + " deferred=" + (_qnStatusRecheckDeferred ? 1 : 0));
                return false;
            }
            if (_qnStatusRecheckPending) {
                if (_qnStatusRecheckId > 0) _qnStatusCancelTaskId(_qnStatusRecheckId, "panel-recheck-replace");
                _qnStatusRecheckPending = false;
                _qnStatusRecheckId = 0;
                _qnStatusRecheckToken = "";
            }
            var target = lastTickAt + _qnStatusTickIntervalMs + _qnStatusPanelRecheckSlackMs;
            if (target < nowMs + _qnStatusPanelRecheckMinDelayMs) target = nowMs + _qnStatusPanelRecheckMinDelayMs;
            return _qnStatusSchedulePanelRecheckAt(reason, source, lastTickAt, target, false, nowMs, 0);
        } catch (eEnsureRecheck) {
            _qnStatusDebugLog("recheck", "ensure-err=" + _qnStatusErrText(eEnsureRecheck));
            return false;
        }
    }

    // 面板事件短延迟复核回调：独立 code + gen/令牌，只恢复确实失联的会话；健康 tick 推进则直接结束。
    function _qnStatusPanelRecheck(gen, token) {
        var genTok = _qnStatusSafeGenToken(gen);
        try {
            _qnStatusDebugLog("recheck", "enter gen=" + genTok + " token=" + _qnStatusSafeGenToken(token || "") +
                " match=" + ((_qnStatusActive && gen === _qnStatusGen) ? 1 : 0));
            if (!_qnStatusActive || gen !== _qnStatusGen) {
                _qnStatusDebugLog("recheck", "ignore-stale gen=" + genTok);
                return;
            }
            if (token !== undefined && token !== null && token !== "" && token !== _qnStatusRecheckToken) {
                _qnStatusDebugLog("recheck", "ignore-stale-token gen=" + genTok +
                    " token=" + _qnStatusSafeGenToken(token) + " current=" + _qnStatusSafeGenToken(_qnStatusRecheckToken));
                return;
            }
            var nowMs = _qnStatusNowMs();
            var oldId = _qnStatusRecheckId;
            var baseline = Number(_qnStatusRecheckBaselineTickAt) || 0;
            var startAt = Number(_qnStatusRecheckStartAt) || nowMs;
            var reason = _qnStatusRecheckReason || "";
            var source = _qnStatusRecheckSource || "panel";
            var deferred = !!_qnStatusRecheckDeferred;
            var checks = (Number(_qnStatusRecheckChecks) || 0) + 1;
            _qnStatusRecheckId = 0;
            _qnStatusRecheckPending = false;
            _qnStatusRecheckAt = 0;
            _qnStatusRecheckStartAt = 0;
            _qnStatusRecheckTargetAt = 0;
            _qnStatusRecheckToken = "";
            _qnStatusRecheckBaselineTickAt = 0;
            _qnStatusRecheckReason = "";
            _qnStatusRecheckSource = "";
            _qnStatusRecheckDeferred = false;
            _qnStatusRecheckChecks = 0;
            _qnStatusSyncTimerRegistry(gen);
            _qnStatusDebugLog("recheck", "fire id=" + oldId + " gen=" + genTok + " token=" + _qnStatusSafeGenToken(token || "") +
                " checks=" + checks + " reason=" + reason + " source=" + source + " deferred=" + (deferred ? 1 : 0) +
                " tickAgeMs=" + ((Number(_qnStatusLastTickAt) || 0) > 0 ? (nowMs - (Number(_qnStatusLastTickAt) || 0)) : -1));
            if (_qnStatusBusyFresh(nowMs) || _qnStatusTickBusy) {
                _qnStatusDebugLog("recheck", "busy-wait id=" + oldId + " checks=" + checks);
                _qnStatusSchedulePanelRecheckAt(reason, source, baseline, nowMs + _qnStatusPanelRecheckStepMs,
                    deferred, startAt, checks);
                return;
            }
            if (_qnStatusDeferredRemountPending) {
                var dAt = Number(_qnStatusDeferredRemountAt) || 0;
                var dDue = dAt + _qnStatusDeferredRemountMs;
                if (nowMs < dDue + 300) {
                    _qnStatusDebugLog("recheck", "deferred-wait id=" + oldId + " dueInMs=" + (dDue + 400 - nowMs));
                    _qnStatusSchedulePanelRecheckAt(reason, source, baseline, dDue + 400, true, startAt, checks);
                    return;
                }
                var defReason = _qnStatusDeferredRemountReason || "first-open";
                var defSource = _qnStatusDeferredRemountSource || "deferred";
                var defArm = !!_qnStatusDeferredRemountArmDoc;
                var defFirst = !!_qnStatusDeferredRemountIsFirstOpen;
                _qnStatusDebugLog("recheck", "deferred-confirmed id=" + oldId + " deferredId=" + _qnStatusDeferredRemountId +
                    " reason=" + defReason + " source=" + defSource + " firstOpen=" + (defFirst ? 1 : 0) +
                    " ageMs=" + (nowMs - dAt) + " checks=" + checks);
                var defDone = _qnStatusFullRemount(defReason, "panel-recheck-" + defSource, defArm, defFirst);
                if (!defDone) {
                    _qnStatusDeferredRemountPending = false;
                    _qnStatusDeferredRemountId = 0;
                    _qnStatusDeferredRemountAt = 0;
                    _qnStatusDeferredRemountToken = "";
                    _qnStatusSyncTimerRegistry(gen);
                }
                return;
            }
            if (deferred) {
                _qnStatusDebugLog("recheck", "deferred-healthy id=" + oldId + " checks=" + checks);
                return;
            }
            var curTickAt = Number(_qnStatusLastTickAt) || 0;
            if (curTickAt !== baseline) {
                _qnStatusDebugLog("recheck", "tick-advanced id=" + oldId + " checks=" + checks +
                    " baselineTickAt=" + baseline + " currentTickAt=" + curTickAt);
                return;
            }
            var expectedDue = curTickAt + _qnStatusTickIntervalMs + _qnStatusPanelRecheckSlackMs;
            if (curTickAt <= 0 || nowMs < expectedDue) {
                var waitTarget = expectedDue;
                if (waitTarget < nowMs + _qnStatusPanelRecheckMinDelayMs) waitTarget = nowMs + _qnStatusPanelRecheckMinDelayMs;
                _qnStatusDebugLog("recheck", "wait-due id=" + oldId + " checks=" + checks +
                    " dueInMs=" + (expectedDue - nowMs));
                _qnStatusSchedulePanelRecheckAt(reason, source, baseline, waitTarget, false, startAt, checks);
                return;
            }
            var corr = _qnStatusPanelLostCorroboration(nowMs);
            var elapsed = nowMs - startAt;
            var timedOut = elapsed > _qnStatusPanelRecheckMaxWaitMs;
            if (corr || timedOut) {
                _qnStatusDebugLog("recheck", "confirmed id=" + oldId + " checks=" + checks +
                    " corr=" + (corr || "timeout") + " timedOut=" + (timedOut ? 1 : 0) +
                    " tickAgeMs=" + (nowMs - curTickAt) + " elapsedMs=" + elapsed +
                    " wdAgeMs=" + ((Number(_qnStatusLastWatchdogAt) || 0) > 0 ?
                        (nowMs - (Number(_qnStatusLastWatchdogAt) || 0)) : -1) +
                    " pulseAgeMs=" + ((Number(_qnStatusProbePulseLastAt) || 0) > 0 ?
                        (nowMs - (Number(_qnStatusProbePulseLastAt) || 0)) : -1));
                _qnStatusFullRemount("tick-lost", "panel-recheck-" + source, false, false);
                return;
            }
            _qnStatusDebugLog("recheck", "waiting id=" + oldId + " checks=" + checks +
                " tickAgeMs=" + (nowMs - curTickAt) + " elapsedMs=" + elapsed +
                " nextInMs=" + _qnStatusPanelRecheckStepMs);
            _qnStatusSchedulePanelRecheckAt(reason, source, baseline, nowMs + _qnStatusPanelRecheckStepMs,
                false, startAt, checks);
        } catch (ePanelRecheck) {
            _qnStatusDebugLog("recheck", "err gen=" + genTok + " err=" + _qnStatusErrText(ePanelRecheck));
        }
    }

    // 面板 resize/show/refreshState 等轻量时机节流调用（1s 内最多一次）
    function _qnStatusEnsureThrottled(reason) {
        try {
            if (!_qnStatusActive) return false;
            var nowMs = _qnStatusNowMs();
            // RC42 fix1：仅新鲜 busy 阻止节流自愈；stale busy 必须允许进入 ensure 清理并恢复
            if (_qnStatusBusyFresh(nowMs)) return false;
            if (_qnStatusEnsureLastAt > 0 && (nowMs - _qnStatusEnsureLastAt) < 1000) return false;
            _qnStatusEnsureLastAt = nowMs;
            // RC44 review3：面板事件走 fastPanel 失联检测（不再只等旧 6.5s/15s/35s 阈值）
            var didEnsure = _qnEnsureStatusTimers(reason, false, true);
            // RC44 review2：面板事件到达时除 tick/watchdog/pulse 外，一并恢复 probe 链/tail（全部任务被清空时一次事件恢复全部）
            var didProbe = false;
            try { didProbe = _qnStatusProbeMaintain("event-" + reason, _qnStatusNowMs(), false); } catch (eEventProbe) {
                _qnStatusDebugLog("ensure", "reason=" + reason + " probe-maint-err=" + _qnStatusErrText(eEventProbe));
            }
            // RC44 review4 P2-2：早到面板事件（清空后 tickAge<3s / deferred 仍 fresh）安排短延迟独立复核
            var didRecheck = false;
            if (String(reason || "") !== "hide" && String(reason || "") !== "show") {
                try { didRecheck = _qnStatusEnsurePanelRecheck(reason, "panel-" + String(reason || "")); } catch (eEventRecheck) {
                    _qnStatusDebugLog("recheck", "ensure-call-err=" + _qnStatusErrText(eEventRecheck));
                }
            }
            return didEnsure || didProbe || didRecheck;
        } catch (eEnsureThrottle) {
            _qnStatusDebugLog("ensure", "reason=" + reason + " err=" + _qnStatusErrText(eEnsureThrottle));
            return false;
        }
    }

    // RC44 review3 P2 加固：延迟重挂任务是否仍在正常延迟窗口内（正常约 800ms 触发；超出 2s 视为被宿主丢弃/卡死，
    // 面板事件不再被陈旧 pending 挡住，可立即同步整轮重挂或重新调度）
    function _qnStatusDeferredPendingFresh(nowMs) {
        try {
            if (!_qnStatusDeferredRemountPending) return false;
            var at = Number(_qnStatusDeferredRemountAt) || 0;
            if (at <= 0) return false;
            var now = Number(nowMs) || _qnStatusNowMs();
            var age = now - at;
            return age >= 0 && age < (_qnStatusDeferredRemountMs + 1200);
        } catch (eDeferredFresh) {
            return false;
        }
    }

    // RC44 review3：调度独立的延迟整轮重挂一次性任务（postOpenRemount）。
    // 用于 tick/docCheck 同步路径中检测到首次打开工程时：不直接 cancel 当前正在执行的 tick 自身，
    // 而是等当前 tick 正常结束（+800ms）后由独立数字 id 一次性任务执行全量取消 + 重挂。
    function _qnStatusScheduleDeferredRemount(reason, source, armDoc, isFirstOpen, delayMs) {
        try {
            if (!_qnStatusActive) return false;
            var nowMs = _qnStatusNowMs();
            var ms = Math.max(100, Math.floor(Number(delayMs) || _qnStatusDeferredRemountMs));
            if (_qnStatusDeferredPendingFresh(nowMs)) {
                _qnStatusDebugLog("remount", "deferred-already-pending source=" + (source || "") +
                    " reason=" + (reason || "") + " id=" + _qnStatusDeferredRemountId);
                return false;
            }
            if (_qnStatusDeferredRemountId > 0) {
                _qnStatusCancelTaskId(_qnStatusDeferredRemountId, "deferred-replace");
            }
            var gen = _qnStatusGen;
            _qnStatusDeferredRemountSeq += 1;
            var token = "r" + _qnStatusDeferredRemountSeq;
            var code = _qnStatusRemountCode(gen, token);
            var info = _qnStatusScheduleRaw("remount-deferred:" + String(reason || "first-open"), code, ms, false);
            if (!info.ok) {
                _qnStatusDebugLog("remount", "deferred-schedule-failed source=" + (source || "") +
                    " reason=" + (reason || "") + " delayMs=" + ms + " gen=" + _qnStatusSafeGenToken(gen));
                return false;
            }
            _qnStatusDeferredRemountId = info.id;
            _qnStatusDeferredRemountPending = true;
            _qnStatusDeferredRemountAt = nowMs;
            _qnStatusDeferredRemountToken = token;
            _qnStatusDeferredRemountReason = String(reason || "first-open");
            _qnStatusDeferredRemountSource = String(source || "deferred");
            _qnStatusDeferredRemountArmDoc = !!armDoc;
            _qnStatusDeferredRemountIsFirstOpen = !!isFirstOpen;
            _qnStatusSyncTimerRegistry(gen);
            _qnStatusDebugLog("remount", "deferred-scheduled source=" + _qnStatusDeferredRemountSource +
                " reason=" + _qnStatusDeferredRemountReason + " firstOpen=" + (isFirstOpen ? 1 : 0) +
                " armDoc=" + (armDoc ? 1 : 0) + " id=" + info.id + " delayMs=" + ms +
                " gen=" + _qnStatusSafeGenToken(gen) + " token=" + _qnStatusSafeGenToken(token));
            return true;
        } catch (eSchedDeferred) {
            _qnStatusDebugLog("remount", "deferred-schedule-err=" + _qnStatusErrText(eSchedDeferred));
            return false;
        }
    }

    // 延迟重挂任务回调（独立 code + 令牌 + gen 校验；gen 在整轮重挂后会轮换，旧回调直接忽略）
    function _qnStatusDeferredRemount(gen, token) {
        var genTok = _qnStatusSafeGenToken(gen);
        try {
            if (!_qnStatusActive || gen !== _qnStatusGen) {
                _qnStatusDebugLog("remount", "deferred-ignore gen=" + genTok + " active=" + (_qnStatusActive ? 1 : 0));
                return;
            }
            if (token !== undefined && token !== null && token !== "" && token !== _qnStatusDeferredRemountToken) {
                _qnStatusDebugLog("remount", "deferred-ignore-token gen=" + genTok + " token=" + _qnStatusSafeGenToken(token) +
                    " current=" + _qnStatusSafeGenToken(_qnStatusDeferredRemountToken));
                return;
            }
            var reason = _qnStatusDeferredRemountReason || "first-open";
            var source = _qnStatusDeferredRemountSource || "deferred";
            var armDoc = !!_qnStatusDeferredRemountArmDoc;
            var isFirstOpen = !!_qnStatusDeferredRemountIsFirstOpen;
            var oldId = _qnStatusDeferredRemountId;
            _qnStatusDeferredRemountId = 0;
            _qnStatusDeferredRemountPending = false;
            _qnStatusDeferredRemountAt = 0;
            _qnStatusDeferredRemountToken = "";
            _qnStatusDeferredRemountReason = "";
            _qnStatusDeferredRemountSource = "";
            _qnStatusDeferredRemountArmDoc = false;
            _qnStatusDeferredRemountIsFirstOpen = false;
            _qnStatusDebugLog("remount", "deferred-fire source=" + source + " reason=" + reason +
                " firstOpen=" + (isFirstOpen ? 1 : 0) + " armDoc=" + (armDoc ? 1 : 0) +
                " id=" + oldId + " gen=" + genTok);
            _qnStatusFullRemount(reason, source + "-deferred", armDoc, isFirstOpen);
        } catch (eDeferredRun) {
            _qnStatusDebugLog("remount", "deferred-err gen=" + genTok + " err=" + _qnStatusErrText(eDeferredRun));
        }
    }

    // RC44 review3：整轮重挂（取消旧数字 id + 轮换 gen/令牌 + 新数字 id + 保留/重建 probe 链）。
    // - isFirstOpen=true：首次打开工程触发，重置 boot/doc 链并记录 firstOpenRemountAt/Count；
    //   同步调用方（refreshState/面板事件）可传 armDoc=false 后自行调用 _qnStatusHandleDocSwitch，
    //   延迟任务（tick/docCheck 路径）传 armDoc=true 由本函数内部挂 doc 短链。
    // - isFirstOpen=false：面板事件检测到失联/清空后的再次重挂；保留进行中的 boot/doc 链进度继续推进，
    //   实现首次重挂后再次被清空的重新武装（rearmed=1）。
    function _qnStatusFullRemount(reason, source, armDoc, isFirstOpen) {
        try {
            if (!_qnStatusActive) return false;
            var oldGen = _qnStatusGen;
            var oldGenTok = _qnStatusSafeGenToken(oldGen);
            var nowMs = _qnStatusNowMs();
            var src = String(source || (isFirstOpen ? "first-open" : "remount"));
            var why = String(reason || src);
            var oldTick = _qnStatusTickTaskId;
            var oldTickOne = _qnStatusTickOneShotId;
            var oldWd = _qnStatusWatchdogTaskId;
            var oldWdOne = _qnStatusWatchdogOneShotId;
            var oldPulse = _qnStatusProbePulseTaskId;
            var oldProbes = _qnStatusPendingProbeIds();
            var oldPrunedCount = _qnStatusPrunedProbeIds.length;
            var oldDeferred = _qnStatusDeferredRemountId;
            var oldRecheck = _qnStatusRecheckId;
            var wasFirstOpenDone = _qnStatusFirstOpenRemountDone;
            var bootDoneBefore = !!_qnStatusBootProbeDone;
            var savedBoot = _qnStatusProbeChainBoot;
            var savedDoc = _qnStatusProbeChainDoc;
            var hadDocChain = !!savedDoc;
            if (!hadDocChain) {
                try {
                    for (var hdi = 0; hdi < _qnStatusProbeTasks.length; hdi++) {
                        if (_qnStatusProbeTasks[hdi] && String(_qnStatusProbeTasks[hdi].source) === "doc") { hadDocChain = true; break; }
                    }
                } catch (eHadDoc) {}
            }
            var keepBoot = (!isFirstOpen && savedBoot && savedBoot.gen === oldGen &&
                Number(savedBoot.nextIdx) > 0 && Number(savedBoot.nextIdx) < savedBoot.delays.length);
            var keepDoc = (!isFirstOpen && savedDoc && savedDoc.gen === oldGen &&
                Number(savedDoc.nextIdx) > 0 && Number(savedDoc.nextIdx) < savedDoc.delays.length);
            // 轮换 gen：旧会话/旧任务（含被宿主延迟的旧 probe/remount 回调）gen 不匹配直接忽略
            _qnStatusGenSeq += 1;
            var gen = "g" + _qnStatusSafeGenToken(getStatusInstanceId()) + "-" + String(_qnStatusGenSeq);
            _qnStatusGen = gen;
            var genTok = _qnStatusSafeGenToken(gen);
            _qnStatusCancelTaskId(oldTick, "full-remount-tick");
            _qnStatusCancelTaskId(oldTickOne, "full-remount-tick-oneshot");
            _qnStatusCancelTaskId(oldWd, "full-remount-watchdog");
            _qnStatusCancelTaskId(oldWdOne, "full-remount-watchdog-oneshot");
            _qnStatusCancelTaskId(oldPulse, "full-remount-probe-pulse");
            _qnStatusCancelTaskId(oldDeferred, "full-remount-deferred");
            _qnStatusCancelTaskId(oldRecheck, "full-remount-recheck");
            _qnStatusCancelAllProbes("full-remount-probe");
            _qnStatusCancelPrunedProbeIds("full-remount-probe-pruned");
            _qnStatusDeferredRemountId = 0;
            _qnStatusDeferredRemountPending = false;
            _qnStatusDeferredRemountAt = 0;
            _qnStatusDeferredRemountToken = "";
            _qnStatusDeferredRemountReason = "";
            _qnStatusDeferredRemountSource = "";
            _qnStatusDeferredRemountArmDoc = false;
            _qnStatusDeferredRemountIsFirstOpen = false;
            _qnStatusRecheckId = 0;
            _qnStatusRecheckPending = false;
            _qnStatusRecheckAt = 0;
            _qnStatusRecheckStartAt = 0;
            _qnStatusRecheckTargetAt = 0;
            _qnStatusRecheckToken = "";
            _qnStatusRecheckBaselineTickAt = 0;
            _qnStatusRecheckReason = "";
            _qnStatusRecheckSource = "";
            _qnStatusRecheckDeferred = false;
            _qnStatusRecheckChecks = 0;
            _qnStatusOneShotPending = false;
            _qnStatusTickOneShotId = 0;
            _qnStatusTickOneShotAt = 0;
            _qnStatusTickTaskId = 0;
            _qnStatusTickTaskIsRepeat = false;
            _qnStatusRepeatOk = false;
            _qnStatusWatchdogPending = false;
            _qnStatusWatchdogOneShotId = 0;
            _qnStatusWatchdogOneShotAt = 0;
            _qnStatusWatchdogTaskId = 0;
            _qnStatusWatchdogTaskIsRepeat = false;
            _qnStatusWatchdogRepeatOk = false;
            _qnStatusProbePulseTaskId = 0;
            _qnStatusProbePulseIsRepeat = false;
            _qnStatusProbePulseToken = "";
            _qnStatusTickBusy = false;
            _qnStatusTickBusyAt = 0;
            _qnStatusTickToken = "";
            _qnStatusWatchdogToken = "";
            _qnStatusProbeChainBoot = null;
            _qnStatusProbeChainDoc = null;
            _qnStatusLastTickAt = nowMs;
            _qnStatusLastWatchdogAt = nowMs;
            _qnStatusProbePulseLastAt = nowMs;
            _qnStatusProbePulseLastFailAt = 0;
            _qnStatusProbePulseRetryAt = 0;
            _qnStatusProbePulseFailCount = 0;
            _qnStatusProbeMaintAt = 0;
            var mountWhy = isFirstOpen ? "first-open" : "full-remount";
            var tickInfo = _qnStatusMountTask("tick", gen, _qnStatusTickIntervalMs, true, mountWhy);
            _qnStatusRepeatOk = tickInfo.ok;
            if (!_qnStatusRepeatOk) _qnScheduleStatusTick(_qnStatusTickIntervalMs);
            var wdInfo = _qnStatusMountTask("watchdog", gen, _qnStatusWatchdogIntervalMs, true, mountWhy);
            _qnStatusWatchdogRepeatOk = wdInfo.ok;
            if (!_qnStatusWatchdogRepeatOk) _qnScheduleStatusWatchdog(_qnStatusWatchdogIntervalMs);
            var pulseInfo = _qnStatusMountTask("probePulse", gen, _qnStatusProbePulseMs, true, mountWhy);
            _qnStatusProbePulseIsRepeat = pulseInfo.ok;
            _qnStatusProbePulseLastAt = _qnStatusNowMs();
            if (pulseInfo.ok) {
                _qnStatusProbePulseLastFailAt = 0;
                _qnStatusProbePulseRetryAt = 0;
                _qnStatusProbePulseFailCount = 0;
            } else {
                _qnStatusMarkProbePulseFail(_qnStatusProbePulseLastAt);
            }
            var bootProbes = 0;
            var bootDoneKept = false;
            if (keepBoot) {
                _qnStatusBootProbeDone = false;
                _qnStatusSetProbeChain("boot", {
                    id: savedBoot.id, source: "boot", delays: savedBoot.delays,
                    nextIdx: Number(savedBoot.nextIdx), gen: gen
                });
                if (_qnStatusEnsureOneProbeChain("boot", "full-remount-" + src)) bootProbes = 1;
                if (!bootProbes) {
                    _qnStatusSetProbeChain("boot", null);
                    _qnStatusBootProbeDone = false;
                    bootProbes = _qnStatusScheduleProbeLadder(_qnStatusBootstrapProbeDelaysMs, "boot", gen);
                }
            } else if (!isFirstOpen && bootDoneBefore) {
                // RC44 review4 P3-4：boot 阶梯已完成，非首开恢复不再从 step0 重开整套 boot 阶梯；改用 tail/短链
                bootDoneKept = true;
                _qnStatusBootProbeDone = true;
            } else {
                _qnStatusBootProbeDone = false;
                bootProbes = _qnStatusScheduleProbeLadder(_qnStatusBootstrapProbeDelaysMs, "boot", gen);
            }
            var doArmDoc = isFirstOpen ? !!armDoc : (!!armDoc || hadDocChain);
            var docProbes = 0;
            if (doArmDoc) {
                if (keepDoc) {
                    _qnStatusSetProbeChain("doc", {
                        id: savedDoc.id, source: "doc", delays: savedDoc.delays,
                        nextIdx: Number(savedDoc.nextIdx), gen: gen
                    });
                    if (_qnStatusEnsureOneProbeChain("doc", "full-remount-" + src)) docProbes = 1;
                    if (!docProbes) {
                        _qnStatusSetProbeChain("doc", null);
                        docProbes = _qnStatusScheduleProbeLadder(_qnStatusDocProbeDelaysMs, "doc", gen);
                    }
                } else {
                    docProbes = _qnStatusScheduleProbeLadder(_qnStatusDocProbeDelaysMs, "doc", gen);
                }
                _qnStatusLastDocSwitchAt = nowMs;
                _qnStatusDebugLog("bootstrap", "docSwitch gen=" + genTok + " source=full-remount-" + src +
                    " replacedProbes=0 scheduledProbes=" + docProbes + " chainSteps=" + _qnStatusDocProbeDelaysMs.length +
                    " chain=" + String((_qnStatusGetProbeChain("doc") || {}).id || "") +
                    " ensure=0 lastTickAt=" + _qnStatusLastTickAt);
            }
            var tailProbes = 0;
            if (bootDoneKept && _qnStatusProbeTasks.length === 0) {
                if (_qnStatusScheduleProbe(_qnStatusProbeTailMs, "tail", gen, -1)) tailProbes = 1;
                _qnStatusDebugLog("bootstrap", "boot-done-tail gen=" + genTok + " source=full-remount-" + src +
                    " tailProbes=" + tailProbes + " delayMs=" + _qnStatusProbeTailMs);
            }
            _qnStatusLastFullRemountAt = nowMs;
            if (isFirstOpen) {
                _qnStatusFirstOpenRemountDone = true;
            }
            var rearmed = (!isFirstOpen && wasFirstOpenDone) ? 1 : 0;
            if (isFirstOpen || wasFirstOpenDone) {
                _qnStatusFirstOpenRemountAt = nowMs;
                _qnStatusFirstOpenRemountCount += 1;
            }
            _qnStatusSyncTimerRegistry(gen);
            var tickOk = !!_qnStatusRepeatOk || _qnStatusOneShotPending || _qnStatusTickOneShotId > 0;
            var wdOk = !!_qnStatusWatchdogRepeatOk || _qnStatusWatchdogPending || _qnStatusWatchdogOneShotId > 0;
            var pulseOk = !!_qnStatusProbePulseIsRepeat;
            var result = (tickOk && wdOk) ? (pulseOk ? "ok" : "partial-no-pulse") : "partial";
            _qnStatusDebugLog("remount", "target=tick oldId=" + oldTick + " oldOneShotId=" + oldTickOne +
                " newId=" + _qnStatusTickTaskId + " ok=" + (_qnStatusRepeatOk ? 1 : 0) +
                " source=" + src + " reason=" + why + " gen=" + genTok);
            _qnStatusDebugLog("remount", "target=watchdog oldId=" + oldWd + " oldOneShotId=" + oldWdOne +
                " newId=" + _qnStatusWatchdogTaskId + " ok=" + (_qnStatusWatchdogRepeatOk ? 1 : 0) +
                " source=" + src + " reason=" + why + " gen=" + genTok);
            _qnStatusDebugLog("remount", "target=probePulse oldId=" + oldPulse +
                " newId=" + _qnStatusProbePulseTaskId + " ok=" + (pulseInfo.ok ? 1 : 0) +
                " ageMs=" + 0 + " reason=" + why + " source=" + src + " gen=" + genTok +
                (pulseInfo.ok ? "" : (" failCount=" + _qnStatusProbePulseFailCount + " retryInMs=" + _qnStatusProbePulseRetryMs)));
            _qnStatusDebugLog("remount", "full source=" + src + " reason=" + why +
                " firstOpen=" + (isFirstOpen ? 1 : 0) + " rearmed=" + rearmed +
                " wasFirstOpenDone=" + (wasFirstOpenDone ? 1 : 0) + " resetChains=" + (isFirstOpen ? 1 : 0) +
                " oldGen=" + oldGenTok + " newGen=" + genTok +
                " oldTick=" + oldTick + " oldTickOne=" + oldTickOne + " oldWd=" + oldWd + " oldWdOne=" + oldWdOne +
                " oldPulse=" + oldPulse + " oldProbes=" + oldProbes.length + " oldPruned=" + oldPrunedCount +
                " oldDeferred=" + oldDeferred + " oldRecheck=" + oldRecheck +
                " newTick=" + _qnStatusTickTaskId + " newWd=" + _qnStatusWatchdogTaskId + " newPulse=" + _qnStatusProbePulseTaskId +
                " newPulseRepeat=" + (pulseInfo.ok ? 1 : 0) + " bootProbes=" + bootProbes + " docProbes=" + docProbes +
                " bootDone=" + (bootDoneKept ? 1 : 0) + " tailProbes=" + tailProbes +
                " armDoc=" + (doArmDoc ? 1 : 0) + " result=" + result +
                " remountCount=" + _qnStatusFirstOpenRemountCount);
            if (isFirstOpen) {
                _qnStatusDebugLog("bootstrap", "first-open-remount gen=" + genTok +
                    " source=" + src + " reason=" + why +
                    " oldTick=" + oldTick + " oldTickOne=" + oldTickOne +
                    " oldWd=" + oldWd + " oldWdOne=" + oldWdOne + " oldPulse=" + oldPulse +
                    " oldProbes=" + oldProbes.length + " newTick=" + _qnStatusTickTaskId +
                    " newWd=" + _qnStatusWatchdogTaskId + " newPulse=" + _qnStatusProbePulseTaskId +
                    " bootProbes=" + bootProbes + " docProbes=" + docProbes +
                    " chain=" + String((_qnStatusGetProbeChain("boot") || {}).id || "") +
                    " rearmed=" + rearmed + " result=" + result);
            }
            // 非首次打开（失联恢复）：立即补跑一轮 tick 刷新状态（与旧 ensure 恢复后补跑行为一致）；
            // 首次打开由调用方/后续 tick 处理，避免在重挂回调内再嵌套刷新。
            if (!isFirstOpen) {
                try { _qnStatusTick(gen, true); } catch (eRemTick) {
                    _qnStatusDebugLog("remount", "full-tick-err=" + _qnStatusErrText(eRemTick));
                }
            }
            return true;
        } catch (eFullRemount) {
            _qnStatusDebugLog("remount", "full-err source=" + (source || "") + " reason=" + (reason || "") +
                " err=" + _qnStatusErrText(eFullRemount));
            return false;
        }
    }

    // 兼容旧调用名：首次打开工程主动整轮重挂（tick/docCheck 同步路径由 _qnStatusMaybeRemountFirstOpen 改为延迟调度）
    function _qnStatusRemountAfterFirstOpen(reason) {
        return _qnStatusFullRemount("first-open", reason || "first-open", false, true);
    }

    // 返回 0=未触发，1=已同步完成整轮重挂，2=已调度/重排延迟重挂（tick 内不取消自身）
    function _qnStatusMaybeRemountFirstOpen(prevKey, newKey, source) {
        try {
            if (!_qnStatusActive) return 0;
            var nowMaybe = _qnStatusNowMs();
            var staleFirstOpen = false;
            if (_qnStatusDeferredRemountPending && _qnStatusDeferredRemountIsFirstOpen) {
                if (_qnStatusDeferredPendingFresh(nowMaybe)) return 2;
                // 延迟任务超出正常触发窗口仍未执行（可能被宿主清掉/卡住）：不永久阻塞首次打开恢复
                _qnStatusDeferredRemountPending = false;
                staleFirstOpen = true;
                _qnStatusDebugLog("remount", "deferred-stale source=" + String(source || "") +
                    " reason=" + _qnStatusDeferredRemountReason +
                    " ageMs=" + (nowMaybe - (Number(_qnStatusDeferredRemountAt) || 0)) +
                    " id=" + _qnStatusDeferredRemountId + " tickBusy=" + (_qnStatusTickBusy ? 1 : 0));
            }
            if (_qnStatusFirstOpenRemountDone) return 0;
            var src = String(source || "first-open");
            if (staleFirstOpen) {
                if (_qnStatusTickBusy) {
                    var staleScheduled = _qnStatusScheduleDeferredRemount("first-open", src, true, true, _qnStatusDeferredRemountMs);
                    _qnStatusDebugLog("remount", "first-open-rescheduled source=" + src +
                        " scheduled=" + (staleScheduled ? 1 : 0) + " stale=1 tickBusy=1");
                    return staleScheduled ? 2 : 0;
                }
                return _qnStatusRemountAfterFirstOpen("deferred-stale-" + src) ? 1 : 0;
            }
            var oldK = String(prevKey === null || prevKey === undefined ? "" : prevKey);
            var newK = String(newKey === null || newKey === undefined ? "" : newKey);
            if ((oldK === "none" || oldK.indexOf("unsaved") === 0) && newK.indexOf("file:") === 0) {
                if (_qnStatusTickBusy) {
                    // RC44 review3 P2：tick/docCheck 正在执行时不能 cancel 当前 tick 自身（真机可能静默中止当前函数），
                    // 改为只调度独立的一次性 postOpenRemount 数字 id 任务，等当前 tick 正常结束再全量取消+重挂
                    var scheduled = _qnStatusScheduleDeferredRemount("first-open", src, true, true, _qnStatusDeferredRemountMs);
                    _qnStatusDebugLog("remount", "first-open-deferred source=" + src + " scheduled=" + (scheduled ? 1 : 0) +
                        " oldKey=" + oldK + " newKey=" + newK + " tickBusy=1");
                    return scheduled ? 2 : 0;
                }
                return _qnStatusRemountAfterFirstOpen(src) ? 1 : 0;
            }
        } catch (eMaybeOpen) {
            _qnStatusDebugLog("bootstrap", "first-open-check-err=" + _qnStatusErrText(eMaybeOpen));
        }
        return 0;
    }

    function startEngineeringStatus() {
        var prevGen = _qnStatusGen;
        // 新会话启动前取消旧会话残留调度：只用数字 taskID；脚本重新求值（模块变量为空）时由 registry 兜底
        if (prevGen) {
            _qnStatusCancelTaskId(_qnStatusTickTaskId, "restart-tick");
            _qnStatusCancelTaskId(_qnStatusTickOneShotId, "restart-tick-oneshot");
            _qnStatusCancelTaskId(_qnStatusWatchdogTaskId, "restart-watchdog");
            _qnStatusCancelTaskId(_qnStatusWatchdogOneShotId, "restart-watchdog-oneshot");
            // RC44：旧会话残留的 bootstrap/doc/tail probe 与周期 probe pulse 也按数字 id 一并取消
            _qnStatusCancelTaskId(_qnStatusProbePulseTaskId, "restart-probe-pulse");
            _qnStatusCancelAllProbes("restart-probe");
            // RC44 review3：重启时同样取消延迟重挂任务与待取消的已 prune probe id
            _qnStatusCancelTaskId(_qnStatusDeferredRemountId, "restart-remount");
            // RC44 review4 P2-2：重启时同样取消待触发的面板短延迟复核任务
            _qnStatusCancelTaskId(_qnStatusRecheckId, "restart-recheck");
            _qnStatusCancelPrunedProbeIds("restart-probe-pruned");
        }
        _qnStatusGenSeq += 1;
        var newGen = "g" + _qnStatusSafeGenToken(getStatusInstanceId()) + "-" + String(_qnStatusGenSeq);
        try {
            var oldReg = $.global.__pstQnStatusTimerRegistry;
            if (oldReg && oldReg.gen && oldReg.gen !== newGen && oldReg.gen !== prevGen) {
                _qnStatusCancelRegistryTasks(oldReg);
            }
        } catch (eOldReg) {}
        _qnStatusGen = newGen;
        _qnStatusActive = true;
        _qnStatusReported = false;
        _qnStatusOneShotPending = false;
        _qnStatusTickBusy = false;
        _qnStatusTickBusyAt = 0;
        _qnStatusRepeatOk = false;
        _qnStatusWatchdogRepeatOk = false;
        _qnStatusWatchdogPending = false;
        _qnStatusTickTaskId = 0;
        _qnStatusTickTaskIsRepeat = false;
        _qnStatusTickOneShotId = 0;
        _qnStatusTickOneShotAt = 0;
        _qnStatusWatchdogTaskId = 0;
        _qnStatusWatchdogTaskIsRepeat = false;
        _qnStatusWatchdogOneShotId = 0;
        _qnStatusWatchdogOneShotAt = 0;
        _qnStatusReportFailed = false;
        _qnStatusReportFailedAt = 0;
        _qnLastReportOk = true;
        _qnDocResetPendingState();
        _qnStatusEnsureLastAt = 0;
        _qnStatusProbeTasks = [];
        _qnStatusProbeLastAt = 0;
        _qnStatusProbeLastTag = "";
        _qnStatusProbeFireCount = 0;
        _qnStatusLastDocSwitchAt = 0;
        _qnStatusProbeChainBoot = null;
        _qnStatusProbeChainDoc = null;
        _qnStatusProbeChainSeq = 0;
        _qnStatusBootProbeDone = false;
        _qnStatusProbeMaintAt = 0;
        _qnStatusProbePulseTaskId = 0;
        _qnStatusProbePulseIsRepeat = false;
        _qnStatusProbePulseToken = "";
        _qnStatusProbePulseLastAt = 0;
        _qnStatusProbePulseFireCount = 0;
        _qnStatusProbePulseLastFailAt = 0;
        _qnStatusProbePulseRetryAt = 0;
        _qnStatusProbePulseFailCount = 0;
        _qnStatusFirstOpenRemountDone = false;
        _qnStatusFirstOpenRemountAt = 0;
        _qnStatusFirstOpenRemountCount = 0;
        _qnStatusStartedAt = _qnStatusNowMs();
        _qnStatusLastFullRemountAt = _qnStatusStartedAt;
        _qnStatusRecheckId = 0;
        _qnStatusRecheckPending = false;
        _qnStatusRecheckAt = 0;
        _qnStatusRecheckStartAt = 0;
        _qnStatusRecheckTargetAt = 0;
        _qnStatusRecheckToken = "";
        _qnStatusRecheckBaselineTickAt = 0;
        _qnStatusRecheckReason = "";
        _qnStatusRecheckSource = "";
        _qnStatusRecheckDeferred = false;
        _qnStatusRecheckChecks = 0;
        _qnStatusDeferredRemountId = 0;
        _qnStatusDeferredRemountPending = false;
        _qnStatusDeferredRemountAt = 0;
        _qnStatusDeferredRemountToken = "";
        _qnStatusDeferredRemountSeq = 0;
        _qnStatusDeferredRemountReason = "";
        _qnStatusDeferredRemountSource = "";
        _qnStatusDeferredRemountArmDoc = false;
        _qnStatusDeferredRemountIsFirstOpen = false;
        _qnStatusPrunedProbeIds = [];
        _qnStatusPrunedProbeTags = [];
        _qnStatusTickToken = "";
        _qnStatusWatchdogToken = "";
        _qnStatusLastTickAt = _qnStatusNowMs();
        _qnStatusLastWatchdogAt = _qnStatusLastTickAt;
        try { $.global.__pstQnStatusTick = _qnStatusTick; } catch (eInstallTick) {}
        try { $.global.__pstQnStatusWatchdog = _qnStatusWatchdog; } catch (eInstallWd) {}
        try { $.global.__pstQnStatusProbe = _qnStatusProbe; } catch (eInstallProbe) {}
        try { $.global.__pstQnStatusPulse = _qnStatusProbePulse; } catch (eInstallPulse) {}
        try { $.global.__pstQnStatusRemount = _qnStatusDeferredRemount; } catch (eInstallRemount) {}
        try { $.global.__pstQnStatusRecheck = _qnStatusPanelRecheck; } catch (eInstallRecheck) {}
        try { $.global.__pstQnStatusRevive = _qnStatusTaskRevive; } catch (eInstallRevive) {}
        // RC45：外部（桌面端 AfterFX.exe -r）恢复入口。真机停靠面板关闭不触发 onClose/stop，_qnStatusActive 仍为 true，
        // 不能代表面板可见/定时器健康；ExternalState.visible 为 best-effort（unknown/false 一律不自动恢复）。
        try { $.global.__pstQnStatusExternalState = _qnStatusExternalState; } catch (eInstallExtState) {}
        try { $.global.__pstQnStatusExternalRevive = _qnStatusExternalRevive; } catch (eInstallExtRevive) {}
        _qnStatusDebugLog("start", "instanceId=" + getStatusInstanceId() + " gen=" + _qnStatusGen +
            " appVersion=" + _qnStatusAppVersion() + " projectPath=" + _qnStatusFlatVal(getActiveAepFsPath()) +
            " scheduleTask=" + (_qnStatusHasScheduleFn() ? 1 : 0));
        try { reportCurrentEngineering(true); } catch (eFirstReport) {
            _qnStatusDebugLog("start", "firstReport-err=" + _qnStatusErrText(eFirstReport));
        }
        // 主循环优先真正重复任务（每 2s）；失败/异常退回一次性自预约链
        var tickInfo = _qnStatusMountTask("tick", _qnStatusGen, _qnStatusTickIntervalMs, true, "start");
        _qnStatusRepeatOk = tickInfo.ok;
        if (!_qnStatusRepeatOk) _qnScheduleStatusTick(_qnStatusTickIntervalMs);
        // 独立 code 的轻量 watchdog（每 5s）；重复任务失败时退回一次性链
        var wdInfo = _qnStatusMountTask("watchdog", _qnStatusGen, _qnStatusWatchdogIntervalMs, true, "start");
        _qnStatusWatchdogRepeatOk = wdInfo.ok;
        _qnStatusLastWatchdogAt = _qnStatusNowMs();
        if (!_qnStatusWatchdogRepeatOk) _qnScheduleStatusWatchdog(_qnStatusWatchdogIntervalMs);
        // RC44 review fix：独立周期 probe pulse（repeat 15s）——即使宿主清空全部 pending 一次性任务并丢弃
        // tick/watchdog，本条 repeat 触发仍会做 missed 清理/链推进/tail 兜底与 tick/watchdog 重挂
        var pulseInfo = _qnStatusMountTask("probePulse", _qnStatusGen, _qnStatusProbePulseMs, true, "start");
        _qnStatusProbePulseIsRepeat = pulseInfo.ok;
        _qnStatusProbePulseLastAt = _qnStatusNowMs();
        // RC44 review2 P3：repeat 不可用/挂载失败时记录一次失败并进入退避，避免随后 ensure 每次都重试刷日志
        if (!pulseInfo.ok) _qnStatusMarkProbePulseFail(_qnStatusProbePulseLastAt);
        _qnEnsureStatusTimers("start");
        // RC44 review fix：启动自愈引导改为链式阶梯——启动只排第一步（3s），后续由已触发 probe 逐条续排
        // （5s/7s/15s/30s）；被宿主清空/丢弃的链步由周期 pulse 按存活记录发现并补排/恢复
        var bootProbes = _qnStatusScheduleProbeLadder(_qnStatusBootstrapProbeDelaysMs, "boot", _qnStatusGen);
        _qnStatusDebugLog("bootstrap", "start gen=" + _qnStatusSafeGenToken(_qnStatusGen) + " bootProbes=" + bootProbes +
            " chainSteps=" + _qnStatusBootstrapProbeDelaysMs.length +
            " delaysMs=" + _qnStatusBootstrapProbeDelaysMs.join(",") + " tickId=" + _qnStatusTickTaskId +
            " wdId=" + _qnStatusWatchdogTaskId + " pulseId=" + _qnStatusProbePulseTaskId);
    }

    function stopEngineeringStatus(clearFile) {
        var gen = _qnStatusGen;
        var deferredId = _qnStatusDeferredRemountId;
        var recheckId = _qnStatusRecheckId;
        _qnStatusDebugLog("stop", "gen=" + gen + " clearFile=" + (clearFile ? 1 : 0));
        _qnStatusActive = false;
        _qnStatusGen = "";
        _qnStatusReported = false;
        _qnStatusLastPath = null;
        _qnStatusLastAt = 0;
        _qnStatusRepeatOk = false;
        _qnStatusOneShotPending = false;
        _qnStatusTickBusy = false;
        _qnStatusTickBusyAt = 0;
        _qnStatusLastTickAt = 0;
        _qnStatusTickOneShotAt = 0;
        _qnStatusWatchdogRepeatOk = false;
        _qnStatusWatchdogPending = false;
        _qnStatusWatchdogOneShotAt = 0;
        _qnStatusLastWatchdogAt = 0;
        _qnStatusReportFailed = false;
        _qnStatusReportFailedAt = 0;
        _qnLastReportOk = true;
        _qnDocResetPendingState();
        _qnStatusEnsureLastAt = 0;
        _qnStatusProbeLastAt = 0;
        _qnStatusProbeLastTag = "";
        _qnStatusProbeFireCount = 0;
        _qnStatusLastDocSwitchAt = 0;
        _qnStatusProbeChainBoot = null;
        _qnStatusProbeChainDoc = null;
        _qnStatusProbeChainSeq = 0;
        _qnStatusBootProbeDone = false;
        _qnStatusProbeMaintAt = 0;
        _qnStatusProbePulseIsRepeat = false;
        _qnStatusProbePulseToken = "";
        _qnStatusProbePulseLastAt = 0;
        _qnStatusProbePulseFireCount = 0;
        _qnStatusProbePulseLastFailAt = 0;
        _qnStatusProbePulseRetryAt = 0;
        _qnStatusProbePulseFailCount = 0;
        _qnStatusFirstOpenRemountDone = false;
        _qnStatusFirstOpenRemountAt = 0;
        _qnStatusFirstOpenRemountCount = 0;
        _qnStatusStartedAt = 0;
        _qnStatusLastFullRemountAt = 0;
        _qnStatusRecheckId = 0;
        _qnStatusRecheckPending = false;
        _qnStatusRecheckAt = 0;
        _qnStatusRecheckStartAt = 0;
        _qnStatusRecheckTargetAt = 0;
        _qnStatusRecheckToken = "";
        _qnStatusRecheckBaselineTickAt = 0;
        _qnStatusRecheckReason = "";
        _qnStatusRecheckSource = "";
        _qnStatusRecheckDeferred = false;
        _qnStatusRecheckChecks = 0;
        _qnStatusDeferredRemountId = 0;
        _qnStatusDeferredRemountPending = false;
        _qnStatusDeferredRemountAt = 0;
        _qnStatusDeferredRemountToken = "";
        _qnStatusDeferredRemountReason = "";
        _qnStatusDeferredRemountSource = "";
        _qnStatusDeferredRemountArmDoc = false;
        _qnStatusDeferredRemountIsFirstOpen = false;
        _qnStatusTickToken = "";
        _qnStatusWatchdogToken = "";
        var probeList = _qnStatusProbeTasks;
        _qnStatusProbeTasks = [];
        var tickId = _qnStatusTickTaskId;
        var tickOneId = _qnStatusTickOneShotId;
        var wdId = _qnStatusWatchdogTaskId;
        var wdOneId = _qnStatusWatchdogOneShotId;
        var pulseId = _qnStatusProbePulseTaskId;
        _qnStatusTickTaskId = 0;
        _qnStatusTickTaskIsRepeat = false;
        _qnStatusTickOneShotId = 0;
        _qnStatusWatchdogTaskId = 0;
        _qnStatusWatchdogTaskIsRepeat = false;
        _qnStatusWatchdogOneShotId = 0;
        _qnStatusProbePulseTaskId = 0;
        if (gen) {
            // 只用数字 taskID 取消；取消异常被吞掉，保证后续 doc 身份/reset/清状态文件一定执行
            _qnStatusCancelTaskId(tickId, "stop-tick");
            _qnStatusCancelTaskId(tickOneId, "stop-tick-oneshot");
            _qnStatusCancelTaskId(wdId, "stop-watchdog");
            _qnStatusCancelTaskId(wdOneId, "stop-watchdog-oneshot");
            // RC44 review fix：周期 probe pulse 同样按数字 id 取消（id=0 的无 id 宿主跳过）
            _qnStatusCancelTaskId(pulseId, "stop-probe-pulse");
            // RC44 review3：延迟重挂一次性任务同样按数字 id 取消
            _qnStatusCancelTaskId(deferredId, "stop-remount");
            // RC44 review4 P2-2：待触发的面板短延迟复核任务同样按数字 id 取消
            _qnStatusCancelTaskId(recheckId, "stop-recheck");
            // RC44：待触发的 bootstrap/doc/tail probe 同样按数字 id 取消（id=0 的无 id 宿主跳过）
            for (var pi = 0; pi < probeList.length; pi++) {
                if (probeList[pi]) _qnStatusCancelTaskId(probeList[pi].id, "stop-probe");
            }
            // RC44 review3 P3-1：已 prune 记录对应数字 id 也在此取消（防延迟旧任务 stop 后再触发一次）
            _qnStatusCancelPrunedProbeIds("stop-probe-pruned");
            _qnStatusClearTimerRegistry(gen);
        } else {
            _qnStatusPrunedProbeIds = [];
            _qnStatusPrunedProbeTags = [];
        }
        _qnResetStatusDocIdentity();
        _qnRqReset();
        // 不删除 $.global.__pstQnStatusTick / __pstQnStatusWatchdog：若宿主仍有旧会话残留回调，
        // 旧 gen 回调进入后因 gen 不匹配直接 return；新会话已安装时保持新回调不动。
        if (clearFile) {
            try { writeEngineeringStatus(""); } catch (eClearStatus) {
                _qnStatusDebugLog("stop", "clearFile-err=" + _qnStatusErrText(eClearStatus));
            }
        }
        _qnStatusDebugLog("stop", "done gen=" + gen + " clearFile=" + (clearFile ? 1 : 0));
    }

    function getDefaultSpecRules() {
        return {
            scanRoots: {
                AE: { dir: "03_AE合成工程", ext: ".aep" },
                draftFolderName: "00_测试草稿"
            },
            namingRules: [
                { key: "AE_PROJ", dir: "03_AE合成工程\\01_主工程文件", template: "{P}_AE_{O}_{V}_{A}", draftDir: "03_AE合成工程\\01_主工程文件\\00_测试草稿", draftTemplate: "{O}_{D}_{SEQ}", defaultContent: "主合成", defaultExt: ".aep" },
                { key: "AE_DRAFT", dir: "03_AE合成工程\\06_AE渲染输出\\01_测试小样", template: "{P}_{O}_{D}_{SEQ}_{R}", defaultContent: "小样", defaultExt: ".mp4" },
                { key: "AE_HANDOFF", dir: "03_AE合成工程\\06_AE渲染输出\\02_交付合成与剪辑", template: "{P}_{O}_{D}_{SEQ}_{A}", defaultContent: "合成片段", defaultExt: ".mov" },
                { key: "EXPORT_DRAFT", dir: "06_EXPORT输出成片\\01_DRAFT草稿版", template: "{P}{_O}_{D}_{SEQ}_{R}", defaultContent: "", defaultExt: ".mp4" },
                { key: "EXPORT_REVIEW", dir: "06_EXPORT输出成片\\02_REVIEW审片版", template: "{P}_{V}_{R}", conflictTemplate: "{P}_{V}_{D}_{SEQ}_{R}", defaultContent: "", defaultExt: ".mp4" },
                { key: "EXPORT_FINAL", dir: "06_EXPORT输出成片\\03_FINAL最终交付版", template: "{P}_VF_{R}", defaultContent: "", defaultExt: ".mp4" }
            ]
        };
    }

    function loadSpecRules() {
        var def = getDefaultSpecRules();
        var root = resolveToolRoot();
        var loaded = null;
        if (root) {
            loaded = parseJsonSafe(readTextFile(root + "/rules.json"));
            if (!loaded) loaded = parseJsonSafe(readTextFile(root + "/rules.default.json"));
        }
        if (!loaded) return def;
        if (!loaded.scanRoots) loaded.scanRoots = def.scanRoots;
        if (!loaded.scanRoots.AE) loaded.scanRoots.AE = def.scanRoots.AE;
        if (!loaded.scanRoots.draftFolderName) loaded.scanRoots.draftFolderName = def.scanRoots.draftFolderName;
        if (!(loaded.namingRules instanceof Array)) loaded.namingRules = def.namingRules;
        return loaded;
    }

    function getNamingRule(rules, key) {
        var i;
        if (rules && (rules.namingRules instanceof Array)) {
            for (i = 0; i < rules.namingRules.length; i++) {
                if (rules.namingRules[i] && rules.namingRules[i].key === key) {
                    return rules.namingRules[i];
                }
            }
        }
        var def = getDefaultSpecRules();
        for (i = 0; i < def.namingRules.length; i++) {
            if (def.namingRules[i].key === key) return def.namingRules[i];
        }
        return null;
    }

    function expandSpecTemplate(tpl, vars) {
        var out = String(tpl || "");
        var oVal = (vars && vars.O) ? String(vars.O) : "";
        var optO = oVal ? ("_" + oVal) : "";
        out = out.split("{_O}").join(optO);
        var keys = ["P", "O", "V", "D", "A", "R", "SEQ"];
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var v = (vars && vars[k] !== undefined && vars[k] !== null) ? String(vars[k]) : "";
            out = out.split("{" + k + "}").join(v);
        }
        return out;
    }

    function getVersionPrefixFromTemplate(tpl, vars) {
        var s = String(tpl || "");
        var idx = s.indexOf("{V}");
        if (idx <= 0) return "";
        return expandSpecTemplate(s.substring(0, idx), vars);
    }

    function isProjectRootFolder(folderObj) {
        if (!folderObj) return false;
        if ((new File(folderObj.fsName + "/.project_spec.json")).exists) return true;
        var nm = safeDecodeUri(folderObj.name);
        // RC26：兼容 v3 新建但缺标识文件的项目目录（P044_20261214_客户_项目）
        return /^P\d+_\d{8}_/.test(nm);
    }

    function findProjectFromCurrentAep() {
        if (!app.project || !app.project.file) return null;
        var cur = app.project.file.parent;
        for (var i = 0; i < 8 && cur; i++) {
            if (isProjectRootFolder(cur)) {
                return cur.fsName;
            }
            var parent = cur.parent;
            if (!parent || parent.fsName === cur.fsName) break;
            cur = parent;
        }
        return null;
    }

    function isPathInsideDir(childPath, parentDir) {
        var c = normalizePath(childPath || "").replace(/\/+$/, "").toLowerCase();
        var p = normalizePath(parentDir || "").replace(/\/+$/, "").toLowerCase();
        if (!c || !p) return false;
        return c === p || c.indexOf(p + "/") === 0;
    }

    function extractProjectNumberKey(name) {
        var m = safeDecodeUri(String(name || "")).match(/^(P\d+)(?:_|$)/i);
        return m ? m[1].toUpperCase() : "";
    }

    function readProjectMeta(projPath) {
        if (!projPath) return null;
        var p = normalizePath(projPath);
        var meta = parseJsonSafe(readTextFile(p + "/.project_spec.json"));
        if (meta) return meta;
        var folder = new Folder(p);
        var name = safeDecodeUri(folder.name);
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

    function scanProjectsUnderRoot(rootPath) {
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
                name: safeDecodeUri(f.name),
                path: f.fsName,
                prefix: meta && meta.filePrefix ? meta.filePrefix : safeDecodeUri(f.name),
                projectId: meta && meta.projectId ? String(meta.projectId) : ""
            });
        }

        if (!trimStr(rootPath)) return list;
        var rootFolder = new Folder(normalizePath(rootPath));
        if (rootFolder.exists) {
            var items = rootFolder.getFiles();
            items.sort(function (a, b) { return a.name < b.name ? 1 : -1; });
            for (var i = 0; i < items.length; i++) {
                if (items[i] instanceof Folder) {
                    var nm = safeDecodeUri(items[i].name);
                    var hasMeta = (new File(items[i].fsName + "/.project_spec.json")).exists;
                    if (hasMeta || /^P\d+_/.test(nm)) {
                        addProj(items[i].fsName);
                    } else {
                        var subItems = items[i].getFiles();
                        for (var j = 0; j < subItems.length; j++) {
                            if (subItems[j] instanceof Folder) {
                                var snm = safeDecodeUri(subItems[j].name);
                                var sMeta = (new File(subItems[j].fsName + "/.project_spec.json")).exists;
                                if (sMeta || /^P\d+_/.test(snm)) {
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

    // 根目录切换后：当前 AEP 还在旧根时，在配置根目录下找同名/同编号项目作为保存与输出目标；
    // 新根下找不到对应项目则返回空，保持 RC26「当前工程所属项目为准，不丢项目」。
    function findProjectInRootMatching(rootPath, srcProjPath) {
        try {
            if (!rootPath || !srcProjPath) return "";
            var srcFolder = new Folder(normalizePath(srcProjPath));
            var srcName = safeDecodeUri(srcFolder.name).toLowerCase();
            if (!srcName) return "";
            var srcMeta = readProjectMeta(normalizePath(srcProjPath));
            // 仅用 ES3 的 trimStr（ExtendScript 没有 String.prototype.trim）
            var srcId = (srcMeta && srcMeta.projectId) ? trimStr(String(srcMeta.projectId)).toUpperCase() : "";
            var srcNum = extractProjectNumberKey(srcName);
            var candidates = scanProjectsUnderRoot(rootPath);
            var i, c;
            for (i = 0; i < candidates.length; i++) {
                c = candidates[i];
                if (safeDecodeUri(c.name).toLowerCase() === srcName) return c.path;
            }
            if (srcId) {
                for (i = 0; i < candidates.length; i++) {
                    c = candidates[i];
                    if (c.projectId && trimStr(String(c.projectId)).toUpperCase() === srcId) return c.path;
                }
            }
            if (srcNum) {
                for (i = 0; i < candidates.length; i++) {
                    c = candidates[i];
                    if (extractProjectNumberKey(c.name) === srcNum) return c.path;
                }
            }
        } catch (eMatch) {}
        return "";
    }

    function resolveCurrentProjectDetection(cfg) {
        var physical = findProjectFromCurrentAep();
        if (!physical) return null;
        var root = (cfg && cfg.projectsRoot) ? normalizePath(cfg.projectsRoot).replace(/\/+$/, "") : "";
        if (!root || isPathInsideDir(physical, root)) {
            return { path: physical, physicalPath: physical, remapped: false };
        }
        // 仅当项目根目录确实发生变化（或面板首次按当前配置启动）时才重映射旧根工程；
        // 根本未切换时保持 RC26：物理文档所属项目为准，不按根目录同名项目替换。
        var curRootKey = normalizeRootKey(root);
        var prevRoot = _appliedProjectsRoot;
        var rootChanged = (prevRoot !== null && prevRoot !== curRootKey);
        if (rootChanged) _rootRemapActive = true;
        var allowRemap = (prevRoot === null) || rootChanged || _rootRemapActive;
        if (!allowRemap) {
            return { path: physical, physicalPath: physical, remapped: false };
        }
        var mapped = findProjectInRootMatching(root, physical);
        if (mapped && normalizePath(mapped).toLowerCase() !== normalizePath(physical).toLowerCase()) {
            _rootRemapActive = true;
            return { path: mapped, physicalPath: physical, remapped: true };
        }
        return { path: physical, physicalPath: physical, remapped: false };
    }

    function listManagedProjects(cfg) {
        var list = [];
        var seen = {};
        function addItem(it) {
            if (!it || !it.path) return;
            var key = normalizePath(it.path).toLowerCase();
            if (seen[key]) return;
            seen[key] = true;
            list.push({
                name: it.name,
                path: it.path,
                prefix: it.prefix
            });
        }

        var root = normalizePath(cfg.projectsRoot || "");
        if (!trimStr(root)) return list;
        // 只纳入当前配置根目录内的 lastProjectPath；根目录切换后的旧根残留不再进入列表
        if (cfg.lastProjectPath && isPathInsideDir(cfg.lastProjectPath, root)) {
            var lastFolder = new Folder(normalizePath(cfg.lastProjectPath));
            if (lastFolder.exists) {
                var lastMeta = readProjectMeta(lastFolder.fsName);
                addItem({
                    name: safeDecodeUri(lastFolder.name),
                    path: lastFolder.fsName,
                    prefix: lastMeta && lastMeta.filePrefix ? lastMeta.filePrefix : safeDecodeUri(lastFolder.name)
                });
            }
        }
        var under = scanProjectsUnderRoot(root);
        for (var i = 0; i < under.length; i++) addItem(under[i]);
        return list;
    }

    function parseModuleFromCurrentAep() {
        if (!app.project || !app.project.file) return "";
        var nm = safeDecodeUri(app.project.file.name).replace(/\.aep$/i, "");
        // Match <prefix>_AE_<module>_V...
        var m = nm.match(/^.+?_AE_(.+?)_V\d+/i);
        if (m) return m[1];
        var m2 = nm.match(/^.+?_AE_(.+?)_VF/i);
        if (m2) return m2[1];
        // 简洁命名：内容名_MMDD[_序号]
        var sp = parseSimpleName(nm);
        if (sp) return sp.content;
        // Strip trailing _V01 etc.
        nm = nm.replace(/_V\d+(_\d+)?.*$/i, "");
        return nm;
    }

    // 当前工程版本/类型标签：V01_03 / V01 / VF / 测试草稿 / 已保存
    function parseAeVersionLabel(fileName, relPath) {
        var nm = safeDecodeUri(String(fileName || ""));
        if (!nm) return "未保存";
        var draftName = "";
        try {
            var rules = loadSpecRules();
            if (rules && rules.scanRoots && rules.scanRoots.draftFolderName) {
                draftName = String(rules.scanRoots.draftFolderName);
            }
        } catch (eDraft) {
            draftName = "";
        }
        if (!draftName) draftName = "00_测试草稿";
        var relWin = toWinSlash(relPath || "");
        if (relWin && relWin.indexOf(draftName) !== -1) return "测试草稿";
        var m = nm.match(/_V(\d{2})(?:_(\d{2}))?(?=[_.])/i);
        if (m) return "V" + m[1] + (m[2] ? ("_" + m[2]) : "");
        if (/[_\-]VF(?=[_.])/i.test(nm)) return "VF";
        var dot = nm.lastIndexOf(".");
        var stem = dot > 0 ? nm.substring(0, dot) : nm;
        if (parseSimpleName(stem)) return "简洁";
        return "已保存";
    }

    // 相对项目根目录的文件夹名（绝对路径不在项目内时只显示最后一级目录）
    function formatDirLabelForProject(projPath, targetPath, isDir) {
        var root = normalizePath(projPath).replace(/\/+$/, "");
        var full = normalizePath(targetPath);
        if (root && full.toLowerCase().indexOf(root.toLowerCase() + "/") === 0) {
            var rel = toWinSlash(full.substring(root.length + 1));
            if (isDir) return rel || "项目根目录";
            var idx = rel.lastIndexOf("\\");
            return idx >= 0 ? (rel.substring(0, idx) || "项目根目录") : "项目根目录";
        }
        var f = new File(full);
        try {
            if (isDir) return safeDecodeUri(f.name);
            if (f.parent && f.parent.name) return safeDecodeUri(f.parent.name);
        } catch (eDir) {}
        return "";
    }

    function getNextVersionInDir(dirPath, prefixFilter, mode) {
        var folder = new Folder(normalizePath(dirPath));
        var maxMaj = 0;
        var maxMin = 0;
        if (folder.exists) {
            var files = folder.getFiles("*.aep");
            for (var i = 0; i < files.length; i++) {
                if (!(files[i] instanceof File)) continue;
                var nm = safeDecodeUri(files[i].name);
                if (prefixFilter && nm.indexOf(prefixFilter) !== 0) continue;
                var m = nm.match(/_V(\d{2})(?:_(\d{2}))?(?:_|\.)/i);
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
            return mode === "minor" ? "V01_01" : "V01";
        }
        if (mode === "minor") {
            return "V" + pad2(maxMaj) + "_" + pad2(maxMin + 1);
        }
        return "V" + pad2(maxMaj + 1);
    }

    function getNextDateSeqInDir(dirPath, dateStr, reserved) {
        var folder = new Folder(normalizePath(dirPath));
        var maxSeq = 0;
        var names = [];
        if (folder.exists) {
            var files = folder.getFiles();
            for (var f = 0; f < files.length; f++) names.push(safeDecodeUri(files[f].name));
        }
        var taken = reservedNamesInDir(dirPath, reserved);
        for (var t = 0; t < taken.length; t++) names.push(stripFramePattern(taken[t]));
        var re = new RegExp(dateStr + "_(\\d{2,3})(?:_|$|\\.)");
        for (var i = 0; i < names.length; i++) {
            var m = names[i].match(re);
            if (m) {
                var n = parseInt(m[1], 10);
                if (n > maxSeq) maxSeq = n;
            }
        }
        return pad2(maxSeq + 1);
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
        // RC45：记录面板窗口供可见性信号读取（失败不影响 UI 构建）
        try { _qnStatusWin = win; } catch (eBindStatusWin) {}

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

        // 当前打开工程与版本：固定在面板顶部，打开/切换/保存/刷新后都会更新
        var grpCurDoc = win.add("panel", undefined, "当前打开工程与版本");
        grpCurDoc.orientation = "column";
        grpCurDoc.alignChildren = ["fill", "top"];
        grpCurDoc.spacing = 2;
        grpCurDoc.margins = 5;
        var txtCurDoc = grpCurDoc.add("statictext", undefined, "当前工程：检测中...", { multiline: true });
        txtCurDoc.alignment = ["fill", "top"];
        txtCurDoc.preferredSize.height = 52;

        var tabs = win.add("tabbedpanel");
        tabs.alignment = ["fill", "fill"];
        tabs.alignChildren = ["fill", "top"];

        // === Tab 0: Save & Render ===
        var tabMain = tabs.add("tab", undefined, "保存与输出");
        tabMain.orientation = "column";
        tabMain.alignChildren = ["fill", "top"];
        tabMain.spacing = 6;
        tabMain.margins = 8;

        // 操作反馈统一显示在底部的 txtStatus（不再在标签栏下方预留空白反馈区）
        var grpSave = tabMain.add("panel", undefined, "工程保存（锁定工程名，切合成不改名）");
        grpSave.orientation = "column";
        grpSave.alignChildren = ["fill", "top"];
        grpSave.spacing = 4;
        grpSave.margins = 8;

        var rowMod = grpSave.add("group");
        rowMod.orientation = "row";
        rowMod.alignChildren = ["fill", "center"];
        rowMod.add("statictext", undefined, "工程名:").preferredSize.width = 46;
        var etModule = rowMod.add("edittext", undefined, "主合成");
        etModule.preferredSize.width = 110;
        etModule.alignment = ["fill", "center"];
        var btnDetectMod = rowMod.add("button", undefined, "读名");
        btnDetectMod.preferredSize = [46, 20];
        btnDetectMod.helpTip = "从当前工程文件名反解工程名";

        var txtNamePreview = grpSave.add("statictext", undefined, "", { multiline: true });
        txtNamePreview.alignment = ["fill", "top"];
        txtNamePreview.preferredSize.height = 42;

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

        var grpRender = tabMain.add("panel", undefined, "一键输出（自动填路径并跳到渲染队列）");
        grpRender.orientation = "column";
        grpRender.alignChildren = ["fill", "top"];
        grpRender.spacing = 4;
        grpRender.margins = 8;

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

        var rowRenBtns1 = grpRender.add("group");
        rowRenBtns1.orientation = "row";
        rowRenBtns1.alignChildren = ["fill", "center"];
        var btnRenDraft = rowRenBtns1.add("button", undefined, "AE 试看小样");
        btnRenDraft.helpTip = "03_AE合成工程\\06_AE渲染输出\\01_测试小样";
        var btnRenHandoff = rowRenBtns1.add("button", undefined, "交付同事/剪辑");
        btnRenHandoff.helpTip = "03_AE合成工程\\06_AE渲染输出\\02_交付合成与剪辑";

        var rowRenBtns2 = grpRender.add("group");
        rowRenBtns2.orientation = "row";
        rowRenBtns2.alignChildren = ["fill", "center"];
        var btnRenFilmDraft = rowRenBtns2.add("button", undefined, "整片草稿");
        btnRenFilmDraft.helpTip = "06_EXPORT输出成片\\01_DRAFT草稿版";
        var btnRenReview = rowRenBtns2.add("button", undefined, "整片审片");
        btnRenReview.helpTip = "06_EXPORT输出成片\\02_REVIEW审片版";

        var btnRenFinal = grpRender.add("button", undefined, "整片最终交付 (VF)");
        btnRenFinal.helpTip = "06_EXPORT输出成片\\03_FINAL最终交付版";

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
            // RC45（复核 P3-4）：layout.resize 加保护，避免宿主边距/缩放异常向上冒泡中断脚本
            dlg.onResizing = dlg.onResize = function () {
                try { this.layout.resize(); } catch (eDlgResize) {
                    try { _qnStatusDebugLog("panel", "dlg-resize-err=" + _qnStatusErrText(eDlgResize)); } catch (eDlgResizeLog) {}
                }
            };
            dlg.layout.layout(true);
            dlg.center();
            dlg.show();
        }

        var etCurNote = grpCurNote.add("edittext", undefined, "", { multiline: true, wantReturn: true });
        etCurNote.preferredSize.height = 92;
        var currentLoadedNote = "";
        // 轻量防覆盖：记录编辑器当前载入的工程 key 与标记，动作前对照磁盘最新内容
        var currentLoadedStar = "";
        var currentLoadedKey = "";

        var txtStatus = tabMain.add("statictext", undefined, "就绪", { multiline: true });
        txtStatus.alignment = ["fill", "top"];
        txtStatus.preferredSize.height = 54;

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

        tabs.selection = tabMain;

        // State
        var projects = [];
        var aeListRows = [];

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

        // 状态上报读取当前下拉选中的项目，供桌面端把未保存新工程归入对应项目
        _qnStatusProjectProvider = function () {
            var sp = getSelectedProject();
            return sp ? { path: sp.path, name: sp.name } : null;
        };

        // 当前打开文档在指定项目下的备注相对路径。
        // 根目录切换重映射时，物理文档仍在旧根项目里：按物理文档所属项目根计算相对路径，
        // 这样写入新根项目 .project_notes.json 的 key 与新根目录结构一致，不会写成旧根绝对路径的孤立条目。
        function getCurrentAepRelInProject(projPath) {
            if (!app.project || !app.project.file) return "";
            var curProj = projPath || "";
            try {
                var det = resolveCurrentProjectDetection(loadGlobalConfig());
                if (det && det.remapped && det.physicalPath && curProj &&
                        normalizePath(det.path).toLowerCase() === normalizePath(curProj).toLowerCase()) {
                    return getRelPathInProject(det.physicalPath, app.project.file.fsName);
                }
            } catch (eRel) {}
            return getRelPathInProject(curProj, app.project.file.fsName);
        }

        // 列表编辑区正在编辑那一行的基线，与列表显示的数据分开保存
        var listBase = null;
        function setListBaseline(item, star, note) {
            listBase = item ? { rel: String(item.relPath || "").toLowerCase(), star: star || "", note: note || "" } : null;
        }
        function getListBaseline(item) {
            if (listBase && listBase.rel === String(item.relPath || "").toLowerCase()) return listBase;
            return { star: item.star || "", note: item.note || "" };
        }

        function refreshListUI(keepRel) {
            listBase = null;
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
            var curRel = (app.project && app.project.file) ? getCurrentAepRelInProject(p.path) : "";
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
                setListBaseline(activeItem, activeItem.star, activeItem.note);
            } else {
                txtListSelInfo.text = "未选中工程";
                ddListStar.selection = 0;
                etListNote.text = "";
            }
        }

        function normalizeStar(star) {
            return (star === "main" || star === "key" || star === "test") ? star : "";
        }

        function starDisplayLabel(star) {
            if (star === "main") return "★主工程";
            if (star === "key") return "☆重点";
            if (star === "test") return "测试";
            return "普通";
        }

        function noteActionKey(projPath, relPath) {
            var pNorm = normalizePath(projPath || "").replace(/\/+$/, "").toLowerCase();
            var rNorm = toWinSlash(relPath || "").replace(/^\\+/, "").toLowerCase();
            return pNorm + "|" + rNorm;
        }

        function noteBaseline(key, star, note) {
            currentLoadedKey = key || "";
            currentLoadedStar = normalizeStar(star || "");
            currentLoadedNote = trimStr(note || "");
        }

        // 读取某工程在磁盘 .project_notes.json 里的最新标记与备注
        function readDiskNoteForRel(projPath, relPath) {
            var data = loadProjectNotes(projPath);
            var normRel = toWinSlash(relPath || "").replace(/^\\+/, "").toLowerCase();
            var items = (data && data.items instanceof Array) ? data.items : [];
            for (var i = 0; i < items.length; i++) {
                var it = items[i];
                if (!it) continue;
                if (toWinSlash(it.relPath || "").replace(/^\\+/, "").toLowerCase() === normRel) {
                    return { star: normalizeStar(it.star), note: trimStr(it.note || "") };
                }
            }
            return { star: "", note: "" };
        }

        function setCurNoteFields(starVal, noteVal) {
            ddCurStar.selection = starToIdx(normalizeStar(starVal));
            etCurNote.text = noteVal || "";
        }

        // 动作前轻量重读当前工程备注：
        // interactive=true（存备忘）：干净字段采用磁盘最新；用户改过的字段若磁盘也变了，确认后才覆盖，取消则载入最新。
        // interactive=false（存工程/输出）：只把干净字段更新为磁盘最新，用户输入保留不打断动作。
        function syncCurrentNoteBeforeAction(p, relPath, interactive) {
            var targetKey = noteActionKey(p.path, relPath);
            var disk = readDiskNoteForRel(p.path, relPath);
            var uiStar = normalizeStar(idxToStar(ddCurStar.selection ? ddCurStar.selection.index : 0));
            var uiNote = trimStr(etCurNote.text);
            var sameTarget = (currentLoadedKey === targetKey);
            var uiNoteChanged = (uiNote !== trimStr(currentLoadedNote));
            var uiStarChanged = (uiStar !== normalizeStar(currentLoadedStar));
            if (!sameTarget) {
                if (!uiNoteChanged && !uiStarChanged) {
                    setCurNoteFields(disk.star, disk.note);
                    noteBaseline(targetKey, disk.star, disk.note);
                    return { proceed: true, star: disk.star, note: disk.note, changed: true };
                }
                if (interactive) {
                    var switchMsg = "当前 AE 工程或所属项目已经切换，面板里的备注/标记还没有保存。\n\n磁盘上当前工程的最新内容：\n标记：" + starDisplayLabel(disk.star) + "\n备注：" + (disk.note || "（空）") +
                        "\n\n点“确定”：把面板里的内容保存到当前工程（覆盖最新内容）。\n点“取消”：放弃面板里的改动，改为载入最新内容。";
                    var switchOw = false;
                    try { switchOw = confirm(switchMsg); } catch (eSwitch) { switchOw = false; }
                    if (switchOw) {
                        noteBaseline(targetKey, disk.star, disk.note);
                        return { proceed: true, star: uiStar, note: uiNote, changed: true };
                    }
                    setCurNoteFields(disk.star, disk.note);
                    noteBaseline(targetKey, disk.star, disk.note);
                    return { proceed: false, star: disk.star, note: disk.note, changed: true };
                }
                // 存工程/输出时若已手工改过字段，保留输入不打断
                return { proceed: true, star: uiStar, note: uiNote, changed: false };
            }
            var baseStar = normalizeStar(currentLoadedStar);
            var baseNote = trimStr(currentLoadedNote);
            var noteDirty = (uiNote !== baseNote);
            var starDirty = (uiStar !== baseStar);
            var noteConflict = noteDirty && (disk.note !== baseNote);
            var starConflict = starDirty && (disk.star !== baseStar);
            if (interactive && (noteConflict || starConflict)) {
                var lines = [];
                if (starConflict) lines.push("标记：" + starDisplayLabel(disk.star));
                if (noteConflict) lines.push("备注：" + (disk.note || "（空）"));
                var msg = "当前工程的" + ((starConflict && noteConflict) ? "标记和备注" : (starConflict ? "标记" : "备注")) + "刚在其他软件里更新过。\n\n磁盘上的最新内容：\n" + lines.join("\n") +
                    "\n\n点“确定”：用面板里的内容覆盖最新内容。\n点“取消”：放弃面板里的改动，载入最新内容。";
                var ow = false;
                try { ow = confirm(msg); } catch (eOw) { ow = false; }
                if (!ow) {
                    setCurNoteFields(disk.star, disk.note);
                    noteBaseline(targetKey, disk.star, disk.note);
                    return { proceed: false, star: disk.star, note: disk.note, changed: true };
                }
            }
            var nextStar = starDirty ? uiStar : disk.star;
            var nextNote = noteDirty ? uiNote : disk.note;
            // 用户没改过的字段自动采用磁盘最新内容，并更新界面
            if (!starDirty) {
                if (disk.star !== uiStar) ddCurStar.selection = starToIdx(disk.star);
                currentLoadedStar = disk.star;
            }
            if (!noteDirty) {
                if (disk.note !== uiNote) etCurNote.text = disk.note;
                currentLoadedNote = disk.note;
            }
            currentLoadedKey = targetKey;
            return { proceed: true, star: nextStar, note: nextNote, changed: (disk.star !== baseStar || disk.note !== baseNote) };
        }

        // 列表页保存标记/备注前的轻量重读与防覆盖（与当前工程逻辑一致）
        function syncListNoteBeforeSave(p, item, uiStar, uiNote) {
            var disk = readDiskNoteForRel(p.path, item.relPath);
            var lb = getListBaseline(item);
            var baseStar = normalizeStar(lb.star || "");
            var baseNote = trimStr(lb.note || "");
            var starDirty = (uiStar !== baseStar);
            var noteDirty = (uiNote !== baseNote);
            var starConflict = starDirty && (disk.star !== baseStar);
            var noteConflict = noteDirty && (disk.note !== baseNote);
            if (starConflict || noteConflict) {
                var lines = [];
                if (starConflict) lines.push("标记：" + starDisplayLabel(disk.star));
                if (noteConflict) lines.push("备注：" + (disk.note || "（空）"));
                var msg = "这个工程的" + ((starConflict && noteConflict) ? "标记和备注" : (starConflict ? "标记" : "备注")) + "刚在其他软件里更新过。\n\n磁盘上的最新内容：\n" + lines.join("\n") +
                    "\n\n点“确定”：用面板里的内容覆盖最新内容。\n点“取消”：放弃面板里的改动，载入最新内容。";
                var ow = false;
                try { ow = confirm(msg); } catch (eOw) { ow = false; }
                if (!ow) {
                    ddListStar.selection = starToIdx(disk.star);
                    etListNote.text = disk.note;
                    setListBaseline(item, disk.star, disk.note);
                    return { proceed: false, star: disk.star, note: disk.note };
                }
            }
            var nextStar = starDirty ? uiStar : disk.star;
            var nextNote = noteDirty ? uiNote : disk.note;
            if (!starDirty) ddListStar.selection = starToIdx(disk.star);
            if (!noteDirty) etListNote.text = disk.note;
            setListBaseline(item, starDirty ? baseStar : disk.star, noteDirty ? baseNote : disk.note);
            return { proceed: true, star: nextStar, note: nextNote };
        }

        function refreshBookmarksUI() {
            var p = getSelectedProject();
            if (!p || !app.project || !app.project.file) {
                ddCurStar.selection = 0;
                etCurNote.text = "";
                noteBaseline("", "", "");
                return;
            }
            var notes = loadProjectNotes(p.path);
            var curRel = getCurrentAepRelInProject(p.path).toLowerCase();
            var curMatch = null;
            for (var i = 0; i < notes.items.length; i++) {
                var it = notes.items[i];
                if (toWinSlash(it.relPath).replace(/^\\+/, "").toLowerCase() === curRel) {
                    curMatch = it;
                    break;
                }
            }
            if (curMatch) {
                var matchStar = normalizeStar(curMatch.star);
                ddCurStar.selection = starToIdx(matchStar);
                etCurNote.text = curMatch.note || "";
                noteBaseline(noteActionKey(p.path, curRel), matchStar, curMatch.note || "");
                if (matchStar || curMatch.note) {
                    var lbl = matchStar === "main" ? "★主工程" : (matchStar === "key" ? "☆重点" : (matchStar === "test" ? "测试" : "已备注"));
                    var noteOneLine = trimStr(String(curMatch.note || "").replace(/[\r\n]+/g, "  "));
                    setBaseStatus("当前[" + lbl + "]" + (noteOneLine ? (" | " + noteOneLine) : ""));
                }
            } else {
                ddCurStar.selection = 0;
                etCurNote.text = "";
                noteBaseline(noteActionKey(p.path, curRel), "", "");
            }
        }

        var lastSyncedAepPath = null;
        var lastSyncedDocKey = null;
        var moduleDirty = false;
        var renderDirty = false;
        var autoModuleText = trimStr(etModule.text) || "主合成";
        var autoRenderText = trimStr(etRenderName.text);
        var actionBusy = false;
        var lastSaveInfo = null;
        var RECENT_SAVE_CONFIRM_MS = 60000;

        function currentAepPathKey() {
            // RC43：宿主工程切换/关闭瞬间访问 app.project/file 可能抛"对象无效"，此处吞掉按空路径处理
            try {
                if (!app.project || !app.project.file) return "";
                return normalizePath(app.project.file.fsName).toLowerCase();
            } catch (eCurPathKey) {
                return "";
            }
        }

        // 当前文档身份键：路径 + docId（未保存工程按 app.project 引用生成稳定 docId）。
        // 用于识别「未保存 A -> 未保存 B」这类路径同为空串、但实际已切换文档的情况，
        // 防止旧文档未保存的备注/星标/手填模块名/渲染名串到新文档。
        function currentDocIdentityKey() {
            if (!_qnHasOpenProject()) return "none";
            var fpKey = currentAepPathKey();
            var docId = "";
            try { docId = getStatusDocId(fpKey); } catch (eDocId) { docId = ""; }
            return (fpKey ? ("file:" + fpKey) : "unsaved") + "|" + docId;
        }

        // 真实 ScriptUI 的 statictext 通常没有可写的 graphics（仅自定义 onDraw 才可靠），
        // 以下颜色仅为 best-effort；状态语义始终由文本中的【已保存/未保存/保存失败/输出失败/提示/警告】前缀保证。
        function setControlColor(ctrl, rgb) {
            try {
                if (ctrl && ctrl.graphics) ctrl.graphics.foregroundColor = rgb;
            } catch (eColor) {}
        }

        // 保存/输出等操作反馈统一显示在底部 txtStatus：持久保留到下一次操作或切换文档，
        // 普通刷新/心跳重读配置只更新“基础状态”，不会冲掉用户还没看到的成功/失败结果。
        var _baseStatusText = "就绪";
        var _feedbackState = { kind: "", text: "", docKey: null };

        function paintStatusLine() {
            if (!txtStatus) return;
            if (_feedbackState && _feedbackState.text) {
                txtStatus.text = _feedbackState.text;
                if (_feedbackState.kind === "success") setControlColor(txtStatus, [0.45, 0.95, 0.55]);
                else if (_feedbackState.kind === "error") setControlColor(txtStatus, [1.0, 0.45, 0.40]);
                else if (_feedbackState.kind === "warn") setControlColor(txtStatus, [1.0, 0.78, 0.30]);
                else setControlColor(txtStatus, [0.85, 0.90, 1.0]);
            } else {
                txtStatus.text = _baseStatusText || "";
                setControlColor(txtStatus, [0.85, 0.90, 1.0]);
            }
        }

        function setBaseStatus(text) {
            _baseStatusText = text || "";
            if (!_feedbackState || !_feedbackState.text) paintStatusLine();
        }

        // 普通状态提示（非保存/输出结果），开始新动作时清除上一次的反馈
        function setStatus(text) {
            _feedbackState = { kind: "", text: "", docKey: null };
            _baseStatusText = text || "";
            paintStatusLine();
        }

        function setFeedback(kind, text, docKey) {
            var t = text || "";
            if (!t) {
                _feedbackState = { kind: "", text: "", docKey: null };
                paintStatusLine();
                return;
            }
            _feedbackState = {
                kind: kind || "info",
                text: t,
                docKey: (docKey === undefined ? lastSyncedAepPath : docKey)
            };
            paintStatusLine();
        }

        function refreshIfConfigChanged() {
            var sig = currentConfigSignature();
            if (_appliedConfigSig === null) {
                _appliedConfigSig = sig;
                return false;
            }
            if (sig === _appliedConfigSig) return false;
            // preserveEditor=true：仅配置变化触发的刷新保留未保存的备注/星标编辑（真正切文档/项目仍重置）
            refreshState(true);
            return true;
        }

        function ensureConfigFresh() {
            try { return refreshIfConfigChanged(); } catch (eFreshCfg) { return false; }
        }

        function setActionBusy(b) {
            actionBusy = b;
            var ctrls = [btnSaveMinor, btnSaveMajor, btnSaveVF, btnSaveDraft,
                         btnRenDraft, btnRenHandoff, btnRenFilmDraft, btnRenReview, btnRenFinal];
            for (var ci = 0; ci < ctrls.length; ci++) {
                try { ctrls[ci].enabled = !b; } catch (eBusy) {}
            }
        }

        function setAutoModule(text) {
            setFieldModuleNoEvent(text);
            autoModuleText = text;
        }

        function setAutoRender(text) {
            setFieldRenderNoEvent(text);
            autoRenderText = text;
        }

        var suppressFieldEvents = false;
        function setFieldModuleNoEvent(text) {
            suppressFieldEvents = true;
            try { etModule.text = text; } finally { suppressFieldEvents = false; }
        }

        function setFieldRenderNoEvent(text) {
            suppressFieldEvents = true;
            try { etRenderName.text = text; } finally { suppressFieldEvents = false; }
        }

        // 真正切换文档/项目时：旧文档或旧项目的手填名作废，重新带入当前文档的解析默认值
        function resetNameFieldsForCurrentDoc() {
            moduleDirty = false;
            renderDirty = false;
            var parsedMod = parseModuleFromCurrentAep();
            setAutoModule(parsedMod || "主合成");
            if (chkAutoGrab.value && app.project && app.project.activeItem instanceof CompItem) {
                setAutoRender(app.project.activeItem.name);
            } else {
                setAutoRender("");
            }
        }

        function detectManualFieldEdits() {
            if (etModule.text !== autoModuleText) moduleDirty = true;
            if (etRenderName.text !== autoRenderText) {
                renderDirty = true;
                if (chkAutoGrab.value) chkAutoGrab.value = false;
            }
        }

        function findProjectInfoByPath(path) {
            if (!path) return null;
            var key = normalizePath(path).toLowerCase();
            for (var pi = 0; pi < projects.length; pi++) {
                if (normalizePath(projects[pi].path).toLowerCase() === key) return projects[pi];
            }
            return null;
        }

        function buildCurrentDocInfo() {
            var sel = getSelectedProject();
            var hasFile = Boolean(app.project && app.project.file);
            var cfg = loadGlobalConfig();
            var detObj = resolveCurrentProjectDetection(cfg);
            var detected = detObj ? detObj.path : "";
            var physical = detObj ? (detObj.physicalPath || detObj.path) : "";
            if (!hasFile) {
                var detInfo = findProjectInfoByPath(detected);
                var unsavedProj = sel ? sel.name : (detInfo ? detInfo.name : "");
                return {
                    state: "unsaved",
                    projectName: unsavedProj || "未选定项目",
                    fileName: "尚未保存的新工程",
                    versionLabel: "未保存"
                };
            }
            var curFile = app.project.file;
            var fileName = safeDecodeUri(curFile.name);
            if (!detected) {
                return {
                    state: "external",
                    projectName: sel ? sel.name : "未识别项目",
                    fileName: fileName,
                    versionLabel: "不属于受管项目"
                };
            }
            var projInfo = findProjectInfoByPath(detected);
            var projName = projInfo ? projInfo.name : safeDecodeUri(new Folder(detected).name);
            // 相对路径按当前文件实际所在项目根计算（根目录切换后旧根工程仍能正确解析版本/草稿目录）
            var rel = getRelPathInProject(physical || detected, curFile.fsName);
            return {
                state: "saved",
                projectName: projName,
                fileName: fileName,
                versionLabel: parseAeVersionLabel(fileName, rel),
                relPath: rel
            };
        }

        function refreshCurrentDocBadge() {
            if (!txtCurDoc) return;
            var info = buildCurrentDocInfo();
            if (info.state === "saved") {
                txtCurDoc.text = "【已保存 · " + info.versionLabel + "】项目：" + info.projectName + "\n文件：" + info.fileName;
                setControlColor(txtCurDoc, [0.45, 0.95, 0.55]);
            } else if (info.state === "unsaved") {
                txtCurDoc.text = "【未保存】项目：" + info.projectName + "（保存后归入）\n当前：尚未保存的新工程";
                setControlColor(txtCurDoc, [1.0, 0.78, 0.30]);
            } else {
                txtCurDoc.text = "【不属于受管项目】未识别项目\n文件：" + info.fileName;
                setControlColor(txtCurDoc, [1.0, 0.45, 0.40]);
            }
        }

        function refreshState(preserveEditor) {
            var prevKey = lastSyncedAepPath;
            var curKey = currentAepPathKey();
            var prevDocKey = lastSyncedDocKey;
            var curDocKey = currentDocIdentityKey();
            var docChanged = (prevDocKey !== null && curDocKey !== prevDocKey);
            var aepChanged = (prevKey !== null && curKey !== prevKey) || docChanged;
            if (aepChanged || prevKey === null) {
                moduleDirty = false;
                renderDirty = false;
                if (aepChanged) setFeedback("", "");
            } else {
                detectManualFieldEdits();
            }
            var prevSel = getSelectedProject();
            var prevSelPath = (prevSel && prevSel.path) ? prevSel.path : "";
            var cfg = loadGlobalConfig();
            var prevRootKey = _appliedProjectsRoot;
            var curRootKey = normalizeRootKey(cfg.projectsRoot);
            var rootChanged = (prevRootKey !== null && prevRootKey !== curRootKey);
            if (rootChanged) _rootRemapActive = true;
            var detObj = resolveCurrentProjectDetection(cfg);
            var detectedPath = detObj ? detObj.path : "";
            var detectedRemapped = Boolean(detObj && detObj.remapped);
            projects = listManagedProjects(cfg);
            // RC26：当前工程所属项目若不在项目根目录列表里（如工程被移到别处），
            // 也加入下拉列表并按它选中，绝不回退到上一个项目。
            // 根目录切换时：当前工程仍在旧根但新根有同名/同编号项目，detectedPath 已重映射到新根项目。
            if (detectedPath) {
                var detFound = false;
                for (var di = 0; di < projects.length; di++) {
                    if (normalizePath(projects[di].path).toLowerCase() === normalizePath(detectedPath).toLowerCase()) {
                        detFound = true;
                        break;
                    }
                }
                if (!detFound) {
                    var detFolder = new Folder(detectedPath);
                    var detMeta = readProjectMeta(detectedPath);
                    projects.push({
                        name: safeDecodeUri(detFolder.name),
                        path: detFolder.fsName,
                        prefix: (detMeta && detMeta.filePrefix) ? detMeta.filePrefix : safeDecodeUri(detFolder.name)
                    });
                }
            }
            ddProj.removeAll();
            ddProj.add("item", "（请选择项目...）");

            var lastPath = cfg.lastProjectPath || "";
            if (lastPath && !isPathInsideDir(lastPath, cfg.projectsRoot)) {
                // 仅根目录确实切换过时才把根外旧 lastProjectPath 按新根匹配；否则视为无效旧值
                lastPath = (rootChanged || _rootRemapActive) ? (findProjectInRootMatching(cfg.projectsRoot, lastPath) || "") : "";
            }
            var targetPath = detectedPath || lastPath || "";
            var carriedOver = false;
            if (rootChanged && !detectedPath && !targetPath && prevSelPath) {
                // 根目录切换且桌面端清空了 lastProjectPath：沿用切换前选中项目在新根下的同名/同编号对应项目
                var remappedSel = findProjectInRootMatching(cfg.projectsRoot, prevSelPath);
                if (remappedSel) {
                    targetPath = remappedSel;
                    carriedOver = true;
                }
            }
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
                    txtProjBadge.text = detectedRemapped
                        ? "来源：本工程所属项目（已按当前根目录匹配）"
                        : "来源：本工程所属项目（已识别）";
                } else if (carriedOver) {
                    txtProjBadge.text = "来源：沿用原选中项目（已按当前根目录匹配，新工程请核对）";
                } else {
                    txtProjBadge.text = "来源：桌面端全局激活项目（新工程请核对）";
                }
            } else {
                etPrefix.text = "";
                txtProjBadge.text = projects.length > 0
                    ? "无全局激活项目：请先在上方选项目或点【新建】"
                    : (cfg.projectsRoot ? "未找到项目，请点右侧【新建】创建或关联项目" : "请先在桌面端设置项目根目录");
            }
            etAuthor.text = cfg.defaultAuthor || "";

            var parsedMod = parseModuleFromCurrentAep();
            if (!moduleDirty || !trimStr(etModule.text)) {
                moduleDirty = false;
                if (parsedMod) {
                    setAutoModule(parsedMod);
                } else if (aepChanged || prevKey === null || !trimStr(etModule.text)) {
                    // 切到未保存的新工程时，不沿用上一个工程的模块名
                    setAutoModule("主合成");
                } else {
                    autoModuleText = etModule.text;
                }
            }
            updateNamePreview();

            if (!renderDirty || !trimStr(etRenderName.text)) {
                renderDirty = false;
                var activeCompState = (app.project && app.project.activeItem instanceof CompItem) ? app.project.activeItem : null;
                if (chkAutoGrab.value && activeCompState) {
                    setAutoRender(activeCompState.name);
                } else if (!trimStr(etRenderName.text) && activeCompState) {
                    setAutoRender(activeCompState.name);
                } else if (aepChanged || prevKey === null || !trimStr(etRenderName.text)) {
                    setAutoRender("");
                } else {
                    autoRenderText = etRenderName.text;
                }
            }
            setBaseStatus(selIdx > 0
                ? ("就绪：" + projects[selIdx - 1].name)
                : (projects.length > 0 ? "当前未选定项目（请在顶部下拉选择）" : (cfg.projectsRoot ? "未找到项目，请先用桌面【项目规范助手】建项" : "请先在桌面端设置项目根目录")));
            var newSelPath = selIdx > 0 ? projects[selIdx - 1].path : "";
            var sameSelPath = (normalizePath(prevSelPath).toLowerCase() === normalizePath(newSelPath).toLowerCase());
            // 仅配置内容变化、未切换文档/项目时：保留用户正在编辑但未保存的备注与星标（含列表页编辑框）
            var contextChanged = (aepChanged || prevKey === null || !sameSelPath);
            var keepNoteUi = null;
            if (preserveEditor === true) {
                var uiCurStarSel = ddCurStar.selection ? ddCurStar.selection.index : 0;
                var uiCurStar = normalizeStar(idxToStar(uiCurStarSel));
                var uiCurNoteRaw = etCurNote.text || "";
                var curNoteDirty = (trimStr(uiCurNoteRaw) !== trimStr(currentLoadedNote));
                var curStarDirty = (uiCurStar !== normalizeStar(currentLoadedStar));
                var listSnap = null;
                if (lstFiles.selection && aeListRows.length > 0 && aeListRows[lstFiles.selection.index]) {
                    var rowSnap = aeListRows[lstFiles.selection.index];
                    var uiListStarSel = ddListStar.selection ? ddListStar.selection.index : 0;
                    var uiListStar = normalizeStar(idxToStar(uiListStarSel));
                    var uiListNoteRaw = etListNote.text || "";
                    var rowBase = getListBaseline(rowSnap);
                    listSnap = {
                        relPath: rowSnap.relPath || "",
                        baseStar: rowBase.star,
                        baseNote: rowBase.note,
                        starSel: uiListStarSel,
                        starDirty: (uiListStar !== normalizeStar(rowBase.star)),
                        noteRaw: uiListNoteRaw,
                        noteDirty: (trimStr(uiListNoteRaw) !== trimStr(rowBase.note))
                    };
                }
                keepNoteUi = {
                    baseKey: currentLoadedKey,
                    baseStar: currentLoadedStar,
                    baseNote: currentLoadedNote,
                    curStarSel: uiCurStarSel,
                    curStarDirty: curStarDirty,
                    curNoteRaw: uiCurNoteRaw,
                    curNoteDirty: curNoteDirty,
                    list: listSnap
                };
            }
            refreshBookmarksUI();
            refreshListUI("");
            var notesProblem = notesProblemText(newSelPath);
            if (notesProblem) setBaseStatus(notesProblem);
            if (preserveEditor === true && keepNoteUi && !contextChanged) {
                // 保留用户输入的字段同时保留刷新前的基线，保存时才能发现冲突
                var sameBase = (keepNoteUi.baseKey === currentLoadedKey);
                if (keepNoteUi.curStarDirty) {
                    ddCurStar.selection = keepNoteUi.curStarSel;
                    if (sameBase) currentLoadedStar = keepNoteUi.baseStar;
                }
                if (keepNoteUi.curNoteDirty) {
                    etCurNote.text = keepNoteUi.curNoteRaw;
                    if (sameBase) currentLoadedNote = keepNoteUi.baseNote;
                }
                if (keepNoteUi.list && aeListRows.length > 0) {
                    var snapList = keepNoteUi.list;
                    var snapRelLower = String(snapList.relPath || "").toLowerCase();
                    var snapIdx = -1;
                    for (var si = 0; si < aeListRows.length; si++) {
                        if (String(aeListRows[si].relPath || "").toLowerCase() === snapRelLower) { snapIdx = si; break; }
                    }
                    if (snapIdx >= 0) {
                        lstFiles.selection = snapIdx;
                        var snapRow = aeListRows[snapIdx];
                        ddListStar.selection = snapList.starDirty ? snapList.starSel : starToIdx(normalizeStar(snapRow.star));
                        etListNote.text = snapList.noteDirty ? snapList.noteRaw : (snapRow.note || "");
                        setListBaseline(snapRow, snapList.starDirty ? snapList.baseStar : snapRow.star, snapList.noteDirty ? snapList.baseNote : snapRow.note);
                        txtListSelInfo.text = "已选：" + snapRow.fileName + (snapRow.mtimeFull ? ("  (" + snapRow.mtimeFull + ")") : "");
                    }
                }
            }
            lastSyncedAepPath = curKey;
            lastSyncedDocKey = curDocKey;
            _appliedProjectsRoot = curRootKey;
            _appliedConfigSig = currentConfigSignature();
            refreshCurrentDocBadge();
            try { reportCurrentEngineering(true); } catch (eStatusRefresh) { _qnLastReportOk = false; }
            try {
                var refreshDocKey = _qnCurrentDocSwitchKey();
                var refreshPrevDocKey = _qnPanelDocKey;
                var refreshRemount = _qnStatusMaybeRemountFirstOpen(refreshPrevDocKey, refreshDocKey, "refreshState");
                _qnPanelDocKey = refreshDocKey;
                // RC44 review3 P3-2：refreshState 路径首次打开重挂后与 docCheck 对齐，补挂 doc 短延迟 probe 链
                if (refreshRemount === 1) {
                    try { _qnStatusHandleDocSwitch(_qnStatusGen); } catch (eDocSwitchRefresh) {
                        _qnStatusDebugLog("bootstrap", "docSwitch-refresh-err=" + _qnStatusErrText(eDocSwitchRefresh));
                    }
                }
            } catch (eDocKeyRefresh) {
                _qnStatusDebugLog("bootstrap", "refresh-first-open-err=" + _qnStatusErrText(eDocKeyRefresh));
            }
            // RC42：面板刷新后顺手幂等自愈（健康时不新建/不取消任务；tick 执行中自动跳过避免重入）
            try { _qnStatusEnsureThrottled("refreshState"); } catch (eEnsureRefresh) {}
        }

        // 动作前只读解析当前 AE 工程所属项目，不重建整个面板，避免点击保存/输出时界面被刷新打断。
        // 当前工程已归属某项目时以它为准并同步顶部下拉；未保存或不属于任何项目时沿用下拉里选的项目。
        // preserveNoteEdit：存备忘时保留用户刚输入的备注/标记；保存工程与输出时切项目后重新载入新项目备注，避免串项目。
        function resolveProjectForAction(preserveNoteEdit) {
            // 动作前先轻量检查配置签名：桌面端刚切换项目根目录时立即按新配置重建列表/识别项目
            ensureConfigFresh();
            var cfg = loadGlobalConfig();
            var detObj = resolveCurrentProjectDetection(cfg);
            var detectedPath = detObj ? detObj.path : "";
            var detectedRemapped = Boolean(detObj && detObj.remapped);
            if (detectedPath) {
                var idx = -1;
                for (var i = 0; i < projects.length; i++) {
                    if (normalizePath(projects[i].path).toLowerCase() === normalizePath(detectedPath).toLowerCase()) {
                        idx = i;
                        break;
                    }
                }
                if (idx < 0) {
                    var detFolder = new Folder(detectedPath);
                    var detMeta = readProjectMeta(detectedPath);
                    var detName = safeDecodeUri(detFolder.name);
                    projects.push({
                        name: detName,
                        path: detFolder.fsName,
                        prefix: (detMeta && detMeta.filePrefix) ? detMeta.filePrefix : detName
                    });
                    idx = projects.length - 1;
                    ddProj.add("item", projects[idx].name);
                }
                var curSel = getSelectedProject();
                var sameSel = Boolean(curSel && normalizePath(curSel.path).toLowerCase() === normalizePath(detectedPath).toLowerCase());
                var curKey = currentAepPathKey();
                var curDocKey = currentDocIdentityKey();
                var docChanged = (lastSyncedDocKey !== null && curDocKey !== lastSyncedDocKey);
                var aepChanged = (lastSyncedAepPath !== null && curKey !== lastSyncedAepPath) || docChanged;
                if (aepChanged) {
                    // 真正切换到另一个文档：旧文档的手填名作废，按新文档重新带入默认/解析值
                    moduleDirty = false;
                    renderDirty = false;
                    setFeedback("", "");
                } else {
                    detectManualFieldEdits();
                }
                if (!sameSel) {
                    ddProj.selection = idx + 1;
                    etPrefix.text = projects[idx].prefix;
                    if (!preserveNoteEdit) refreshBookmarksUI();
                    // 真正切换项目：旧项目的手填工程名/渲染名不带到新项目
                    moduleDirty = false;
                    renderDirty = false;
                }
                if (!sameSel || aepChanged || detectedRemapped) {
                    var parsedMod = parseModuleFromCurrentAep();
                    if (!moduleDirty || !trimStr(etModule.text)) {
                        moduleDirty = false;
                        setAutoModule(parsedMod || "主合成");
                    }
                    if (!renderDirty || !trimStr(etRenderName.text)) {
                        renderDirty = false;
                        var activeCompResolve = (app.project && app.project.activeItem instanceof CompItem) ? app.project.activeItem : null;
                        if (chkAutoGrab.value && activeCompResolve) {
                            setAutoRender(activeCompResolve.name);
                        } else if (!trimStr(etRenderName.text) && activeCompResolve) {
                            setAutoRender(activeCompResolve.name);
                        } else if (aepChanged || !sameSel) {
                            setAutoRender("");
                        } else {
                            autoRenderText = etRenderName.text;
                        }
                    }
                    txtProjBadge.text = detectedRemapped
                        ? "来源：本工程所属项目（已按当前根目录匹配）"
                        : "来源：本工程所属项目（已识别）";
                    updateNamePreview();
                    lastSyncedAepPath = curKey;
                    lastSyncedDocKey = curDocKey;
                }
                refreshCurrentDocBadge();
                try { reportCurrentEngineering(true); } catch (eStatusResolve1) {}
                return projects[idx];
            }
            // 当前工程未保存或不在受管项目内：若刚从别的文档切到新（未保存）工程，也要重置旧文档手填名
            var curKeyNoProj = currentAepPathKey();
            var curDocKeyNoProj = currentDocIdentityKey();
            var changedNoProj = (lastSyncedAepPath !== null && curKeyNoProj !== lastSyncedAepPath) ||
                (lastSyncedDocKey !== null && curDocKeyNoProj !== lastSyncedDocKey);
            if (changedNoProj) {
                setFeedback("", "");
                resetNameFieldsForCurrentDoc();
                updateNamePreview();
                lastSyncedAepPath = curKeyNoProj;
                lastSyncedDocKey = curDocKeyNoProj;
            } else if (lastSyncedAepPath === null) {
                lastSyncedAepPath = curKeyNoProj;
                lastSyncedDocKey = curDocKeyNoProj;
            } else {
                if (lastSyncedDocKey === null) lastSyncedDocKey = curDocKeyNoProj;
                detectManualFieldEdits();
            }
            refreshCurrentDocBadge();
            try { reportCurrentEngineering(true); } catch (eStatusResolve2) {}
            return getSelectedProject();
        }

        lstFiles.onChange = function () {
            if (!lstFiles.selection || aeListRows.length === 0) return;
            var item = aeListRows[lstFiles.selection.index];
            if (!item) return;
            txtListSelInfo.text = "已选：" + item.fileName + (item.mtimeFull ? ("  (" + item.mtimeFull + ")") : "");
            ddListStar.selection = starToIdx(item.star);
            etListNote.text = item.note || "";
            setListBaseline(item, item.star, item.note);
        };

        etSearch.onChanging = function () { refreshListUI(""); };
        ddFilter.onChange = function () { refreshListUI(""); };
        chkFullName.onClick = function () { refreshListUI(""); };

        btnSaveListNote.onClick = function () {
            ensureConfigFresh();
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
                assertNotesWritable(p.path);
                var syncedList = syncListNoteBeforeSave(p, item, sVal, nVal);
                if (!syncedList.proceed) {
                    refreshBookmarksUI();
                    refreshListUI(item.relPath);
                    setStatus("已载入别处的最新标记与备注，未覆盖");
                    return;
                }
                upsertProjectNote(p.path, item.relPath, "AE", syncedList.star, syncedList.note);
                refreshBookmarksUI();
                refreshListUI(item.relPath);
                setStatus("已存备忘：" + item.fileName);
                try { reportCurrentEngineering(true); } catch (eStatusList) {}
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
            var fn = (app.project && app.project.file) ? safeDecodeUri(app.project.file.name) : "当前工程";
            openNotePopupDialog("编辑备注 - " + fn, etCurNote.text, function (newTxt) {
                etCurNote.text = newTxt;
                if (getSelectedProject() && app.project && app.project.file) {
                    btnSaveCurNote.onClick();
                }
            });
        };

        btnSaveCurNote.onClick = function () {
            var p = resolveProjectForAction(true);
            if (!p || !app.project || !app.project.file) {
                alert("请先保存当前 AE 工程，再保存备忘。");
                return;
            }
            var rel = getCurrentAepRelInProject(p.path);
            try {
                assertNotesWritable(p.path);
                var syncedCur = syncCurrentNoteBeforeAction(p, rel, true);
                if (!syncedCur.proceed) {
                    refreshBookmarksUI();
                    refreshListUI(rel);
                    setStatus("已载入别处的最新内容，未覆盖");
                    return;
                }
                upsertProjectNote(p.path, rel, "AE", syncedCur.star, syncedCur.note);
                refreshBookmarksUI();
                refreshListUI(rel);
                setStatus("已存备忘：" + safeDecodeUri(app.project.file.name));
                try { reportCurrentEngineering(true); } catch (eStatusCur) {}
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
            var exeCandidates = [
                root + "/项目规范助手.exe",
                normalizePath(root).replace(/\/+$/, "") + "/../../项目规范助手.exe"
            ];
            for (var ei = 0; ei < exeCandidates.length; ei++) {
                var exeFile = new File(exeCandidates[ei]);
                if (exeFile.exists) {
                    exeFile.execute();
                    return;
                }
            }
            var batFile = new File(root + "/启动项目规范助手.bat");
            if (batFile.exists) {
                batFile.execute();
            } else {
                alert("找不到桌面助手启动文件：" + toWinSlash(root + "/项目规范助手.exe"));
            }
        }

        btnSetGlobal.onClick = function () {
            ensureConfigFresh();
            var p = getSelectedProject();
            if (!p) {
                alert("请先在顶部下拉框选择一个项目。");
                return;
            }
            try {
                patchGlobalConfig({ lastProjectPath: p.path });
                txtProjBadge.text = "来源：已设为全局激活项目";
                setStatus("已将【" + p.name + "】设为全局激活项目");
            } catch (e) {
                alert(e.message);
            }
        };

        btnOpenDesktop.onClick = openDesktopTool;
        btnTopNewProj.onClick = openDesktopTool;

        ddProj.onChange = function () {
            var p = getSelectedProject();
            if (p) {
                etPrefix.text = p.prefix;
                var ddDetObj = resolveCurrentProjectDetection(loadGlobalConfig());
                var detected = ddDetObj ? ddDetObj.path : "";
                if (detected && normalizePath(detected).toLowerCase() === normalizePath(p.path).toLowerCase()) {
                    txtProjBadge.text = ddDetObj.remapped
                        ? "来源：本工程所属项目（已按当前根目录匹配）"
                        : "来源：本工程所属项目（已识别）";
                } else {
                    txtProjBadge.text = "来源：仅当前 AE 面板切换（不影响其他软件）";
                }
                // 真正切换项目：旧项目的手填工程名/渲染名不带到新项目，重新带入当前文档解析值
                resetNameFieldsForCurrentDoc();
                updateNamePreview();
                refreshBookmarksUI();
                refreshListUI("");
                setStatus(notesProblemText(p.path) || ("当前 AE 项目：" + p.name));
            } else {
                etPrefix.text = "";
                txtProjBadge.text = "未选定项目：请在上方下拉选择或点【新建】";
                resetNameFieldsForCurrentDoc();
                updateNamePreview();
                refreshBookmarksUI();
                refreshListUI("");
                setStatus("当前未选定项目");
            }
            refreshCurrentDocBadge();
            try { reportCurrentEngineering(true); } catch (eStatusDd) {}
        };

        btnRefresh.onClick = refreshState;

        btnSaveAuthor.onClick = function () {
            try {
                var cfg = patchGlobalConfig({ defaultAuthor: trimStr(etAuthor.text) });
                setStatus("已保存默认署名：" + cfg.defaultAuthor);
            } catch (e) {
                alert(e.message);
            }
        };

        btnDetectMod.onClick = function () {
            var parsed = parseModuleFromCurrentAep();
            if (parsed) {
                setFieldModuleNoEvent(parsed);
                moduleDirty = true;
                updateNamePreview();
            } else {
                alert("当前工程尚未保存或未能识别工程名，请直接输入。");
            }
        };

        btnGrabComp.onClick = function () {
            if (app.project && app.project.activeItem instanceof CompItem) {
                setFieldRenderNoEvent(app.project.activeItem.name);
                if (chkAutoGrab.value) {
                    renderDirty = false;
                    autoRenderText = etRenderName.text;
                } else {
                    renderDirty = true;
                }
            } else {
                alert("请先在项目面板或时间线中激活一个合成(Comp)。");
            }
        };

        function buildAepTarget(projPath, mode, prefix, mod, author, createDirs) {
            var rules = loadSpecRules();
            var aeRule = getNamingRule(rules, "AE_PROJ");
            var ext = (aeRule && aeRule.defaultExt) ? aeRule.defaultExt : ".aep";
            if (!trimStr(mod) && aeRule && aeRule.defaultContent) mod = sanitizeName(aeRule.defaultContent);
            var today = getTodayStr();
            var namingMode = getEngineeringNamingMode();
            var baseRelDir = (aeRule && aeRule.dir) ? normalizePath(aeRule.dir).replace(/^\/+/, "") : "03_AE合成工程/01_主工程文件";
            var isDraft = (mode === "draft");
            var draftRel = (aeRule && aeRule.draftDir) ? normalizePath(aeRule.draftDir).replace(/^\/+/, "") : (baseRelDir + "/00_测试草稿");

            if (namingMode === "simple") {
                var defaultContent = (aeRule && aeRule.defaultContent) ? aeRule.defaultContent : "主合成";
                var simpleContent = simpleContentName(mod, simplePrefixesForProject(projPath, prefix), defaultContent);
                var simpleVars = { P: prefix, O: simpleContent, V: "V01", D: today, A: author, R: "1080p", SEQ: "01" };
                var simpleRelDir = isDraft ? draftRel : baseRelDir;
                var simpleDir = normalizePath(projPath) + "/" + expandSpecTemplate(simpleRelDir, simpleVars);
                var sf = new Folder(simpleDir);
                if (createDirs && !sf.exists) sf.create();
                var simpleTarget = resolveSimpleTargetInDir(simpleDir, simpleContent, getTodayMmdd(), ext);
                return simpleTarget.fullPath;
            }

            var baseDir = normalizePath(projPath) + "/" + expandSpecTemplate(baseRelDir, { P: prefix, O: mod, V: "V01", D: today, A: author, R: "1080p", SEQ: "01" });

            if (isDraft) {
                var draftDir = normalizePath(projPath) + "/" + expandSpecTemplate(draftRel, { P: prefix, O: mod, V: "V01", D: today, A: author, R: "1080p", SEQ: "01" });
                var df = new Folder(draftDir);
                if (createDirs && !df.exists) df.create();
                var seq = getNextDateSeqInDir(draftDir, today);
                var draftTpl = (aeRule && aeRule.draftTemplate) ? aeRule.draftTemplate : "{O}_{D}_{SEQ}";
                return draftDir + "/" + expandSpecTemplate(draftTpl, { P: prefix, O: mod, V: "V01", D: today, A: author, R: "1080p", SEQ: seq }) + ext;
            }

            var mf = new Folder(baseDir);
            if (createDirs && !mf.exists) mf.create();
            var fileTpl = (aeRule && aeRule.template) ? aeRule.template : "{P}_AE_{O}_{V}_{A}";
            var ver = "VF";
            if (mode === "minor" || mode === "major") {
                var verPrefix = getVersionPrefixFromTemplate(fileTpl, { P: prefix, O: mod, D: today, A: author, R: "1080p", SEQ: "01" });
                ver = getNextVersionInDir(baseDir, verPrefix || (prefix + "_AE_" + mod + "_"), mode);
            }
            return baseDir + "/" + expandSpecTemplate(fileTpl, { P: prefix, O: mod, V: ver, D: today, A: author, R: "1080p", SEQ: "01" }) + ext;
        }

        function updateNamePreview() {
            var p = getSelectedProject();
            if (!p) { txtNamePreview.text = ""; return; }
            var prefix = sanitizeName(etPrefix.text) || "项目";
            var mod = sanitizeName(etModule.text) || "主合成";
            var author = sanitizeName(etAuthor.text) || "未署名";
            if (getEngineeringNamingMode() === "simple") {
                var simpleMajorName = safeDecodeUri(new File(buildAepTarget(p.path, "major", prefix, mod, author, false)).name);
                var simpleDraftName = safeDecodeUri(new File(buildAepTarget(p.path, "draft", prefix, mod, author, false)).name);
                txtNamePreview.text = "下次保存（简洁命名）：" + simpleMajorName + "\n测试草稿：" + simpleDraftName;
                return;
            }
            var majorName = safeDecodeUri(new File(buildAepTarget(p.path, "major", prefix, mod, author, false)).name);
            var minorName = safeDecodeUri(new File(buildAepTarget(p.path, "minor", prefix, mod, author, false)).name);
            txtNamePreview.text = "下次正式版：" + majorName + "\n下次小版：" + minorName;
        }

        function promptNameDialog(titleText, labelText, initialName, hintText, computeInfo, okText) {
            var out = { ok: false, name: initialName, targetPath: "" };
            var dlg = null;
            var etName = null;
            var txtFile = null;
            var txtDir = null;
            var txtWarn = null;
            var btnOk = null;
            var btnCancel = null;
            try {
                dlg = new Window("dialog", titleText);
                dlg.orientation = "column";
                dlg.alignChildren = ["fill", "top"];
                dlg.margins = 14;
                dlg.spacing = 8;
                dlg.preferredSize.width = 520;

                var rowName = dlg.add("group");
                rowName.orientation = "row";
                rowName.alignChildren = ["left", "center"];
                rowName.add("statictext", undefined, labelText || "名称：").preferredSize.width = 56;
                etName = rowName.add("edittext", undefined, initialName);
                etName.preferredSize.width = 330;
                etName.alignment = ["fill", "center"];

                txtFile = dlg.add("statictext", undefined, "", { multiline: true });
                txtFile.preferredSize.width = 480;
                txtFile.preferredSize.height = 34;
                txtDir = dlg.add("statictext", undefined, "", { multiline: true });
                txtDir.preferredSize.width = 480;
                txtDir.preferredSize.height = 34;
                txtWarn = dlg.add("statictext", undefined, "");
                var txtHint = dlg.add("statictext", undefined, hintText || "", { multiline: true });
                txtHint.preferredSize.width = 480;

                var rowBtn = dlg.add("group");
                rowBtn.alignment = ["right", "center"];
                btnOk = rowBtn.add("button", undefined, okText || "确定");
                btnCancel = rowBtn.add("button", undefined, "取消");
            } catch (eDlgCreate) {
                try { if (dlg) dlg.close(0); } catch (eDlgClose) {}
                throw new Error("无法打开命名窗口：" + (eDlgCreate && eDlgCreate.message ? eDlgCreate.message : eDlgCreate));
            }

            function showPreviewError(err) {
                try { txtFile.text = "预览生成失败：" + (err && err.message ? err.message : err); } catch (eTxt1) {}
                try { txtDir.text = ""; } catch (eTxt2) {}
                try { txtWarn.text = ""; } catch (eTxt3) {}
            }

            function refresh() {
                try {
                    var info = computeInfo(etName.text);
                    txtFile.text = "文件名：" + info.fileName;
                    txtDir.text = "目录：" + info.dir;
                    txtWarn.text = info.exists ? "⚠ 目标文件已存在，继续会覆盖原文件" : "";
                } catch (eRefresh) {
                    // 预览计算失败时在预览区显示原因，对话框仍可继续（确定时重算）或取消
                    showPreviewError(eRefresh);
                }
            }

            var dialogClosed = false;
            etName.onChanging = refresh;
            btnOk.onClick = function () {
                // 防双击：第一次点击后立即锁住，避免重复计算/重复触发
                if (dialogClosed) return;
                dialogClosed = true;
                try { btnOk.enabled = false; } catch (eBtnOk) {}
                try {
                    var info = computeInfo(etName.text);
                    out.ok = true;
                    out.name = info.name;
                    out.targetPath = info.targetPath;
                    // RC26：补全返回字段（输出渲染路径需要 rawDir / fileName）
                    out.rawDir = info.rawDir;
                    out.fileName = info.fileName;
                    out.dir = info.dir;
                    out.exists = info.exists;
                    dlg.close(1);
                } catch (eOk) {
                    dialogClosed = false;
                    try { btnOk.enabled = true; } catch (eBtnOk2) {}
                    // 计算失败不关闭窗口：在预览区显示错误，用户可修改后重试或取消
                    showPreviewError(eOk);
                }
            };
            btnCancel.onClick = function () {
                if (dialogClosed) return;
                dialogClosed = true;
                dlg.close(0);
            };
            try { refresh(); } catch (eRefresh0) {}
            try { dlg.center(); } catch (eCenter) {}
            try { if (typeof dlg.front === "function") dlg.front(); } catch (eFront) {}
            // show() 抛错交由 saveAep / queueRender 的统一 catch 处理
            dlg.show();
            return out.ok ? out : null;
        }

        function targetSignature(fullPath) {
            var f = new File(fullPath);
            if (!f.exists) return "";
            var t = f.modified ? f.modified.getTime() : 0;
            return t + ":" + f.length;
        }

        // 覆盖前的二次确认，默认不覆盖
        function confirmOverwrite(fullPath, extraLine) {
            var f = new File(fullPath);
            var when = (f.exists && f.modified) ? getDateTimeSecStr(f.modified) : "（尚未生成，已被渲染队列占用）";
            var accepted = false;
            var dlg = new Window("dialog", "确认覆盖");
            dlg.orientation = "column";
            dlg.alignChildren = ["fill", "top"];
            dlg.margins = 14;
            dlg.spacing = 8;
            var body = dlg.add("statictext", undefined,
                "目标文件已存在，继续会覆盖它：\n" + toWinSlash(f.fsName) + "\n修改时间：" + when + (extraLine ? ("\n\n" + extraLine) : ""),
                { multiline: true });
            body.preferredSize.width = 480;
            body.preferredSize.height = 130;
            var row = dlg.add("group");
            row.alignment = ["right", "center"];
            var btnNo = row.add("button", undefined, "取消", { name: "cancel" });
            var btnYes = row.add("button", undefined, "覆盖");
            btnNo.onClick = function () { dlg.close(2); };
            btnYes.onClick = function () { accepted = true; dlg.close(1); };
            try { dlg.defaultElement = btnNo; dlg.cancelElement = btnNo; btnNo.active = true; } catch (eDef) {}
            try { dlg.center(); } catch (eC) {}
            dlg.show();
            return accepted;
        }

        /* 反复计算目标并在需要覆盖时确认。compute() 返回 {path, taken}。取消返回 null。 */
        function resolveOverwrite(compute, extraLine) {
            for (var i = 0; i < 5; i++) {
                var t = compute();
                if (!t.taken) return t;
                var sig = targetSignature(t.path);
                if (!confirmOverwrite(t.path, extraLine)) return null;
                var again = compute();
                if (outputPathKey(again.path) === outputPathKey(t.path) && targetSignature(again.path) === sig) return again;
            }
            throw new Error("目标文件一直在变化，请稍后重试");
        }

        function aepBackupDir(projPath) {
            var rules = loadSpecRules();
            var aeRelDir = (rules.scanRoots && rules.scanRoots.AE && rules.scanRoots.AE.dir) ? normalizePath(rules.scanRoots.AE.dir) : "03_AE合成工程";
            return normalizePath(projPath).replace(/\/+$/, "") + "/" + aeRelDir.replace(/^\/+|\/+$/g, "") + "/05_工程备份";
        }

        function backupAepBeforeOverwrite(projPath, fullPath) {
            var src = new File(fullPath);
            var dir = aepBackupDir(projPath);
            var folder = new Folder(dir);
            if (!folder.exists && !folder.create()) throw new Error("无法创建备份目录 " + toWinSlash(dir));
            var name = storeBaseName(src.fsName);
            var dot = name.lastIndexOf(".");
            var stem = dot > 0 ? name.substring(0, dot) : name;
            var ext = dot > 0 ? name.substring(dot) : "";
            var base = dir + "/" + stem + "_" + storeStamp((new Date()).getTime()).substring(0, 15);
            var dst = base + ext;
            for (var n = 2; (new File(dst)).exists; n++) dst = base + "_" + n + ext;
            var ok = false;
            try { ok = src.copy(dst) && (new File(dst)).length === src.length; } catch (eCopy) { ok = false; }
            if (!ok) {
                storeRemoveFile(dst);
                throw new Error("无法备份原工程到 " + toWinSlash(dst));
            }
            return dst;
        }

        function saveAep(mode) {
            if (actionBusy) {
                setFeedback("info", "【保存工程】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板");
                return;
            }
            setActionBusy(true);
            try {
                var p = resolveProjectForAction();
                if (!p) {
                    setFeedback("error", "【保存失败】请先在上方选择一个项目");
                    alert("请先在上方选择一个项目！");
                    return;
                }
                var prefix = sanitizeName(etPrefix.text) || "项目";
                var author = sanitizeName(etAuthor.text) || "未署名";
                var modeLabels = {
                    minor: "小版本 (+0.1)",
                    major: "正式版 (V+1)",
                    vf: "最终版 (VF)",
                    draft: "测试草稿"
                };
                var modeLbl = modeLabels[mode] || mode;
                var curDetObj = resolveCurrentProjectDetection(loadGlobalConfig());
                var curDetected = curDetObj ? curDetObj.path : "";
                var inProj = Boolean(curDetected && normalizePath(curDetected).toLowerCase() === normalizePath(p.path).toLowerCase());
                var hint = getEngineeringNamingMode() === "simple"
                    ? "简洁命名：内容名_MMDD（同一天同一内容名自动递增 _2、_3…，不会覆盖已有文件）。"
                    : "版本号由保存按钮自动计算，不需要写进工程名。";
                if (!inProj) hint = "当前工程尚未保存或不在所选项目内，保存后会归入【" + p.name + "】。\n" + hint;

                // 短时间（60 秒）内对同一工程再次点保存：先确认，避免“以为没保存又点一次”生成多余版本
                var saveDocKey = currentAepPathKey();
                var nowMs = new Date().getTime();
                if (lastSaveInfo && lastSaveInfo.docKey === saveDocKey &&
                        (nowMs - lastSaveInfo.time) <= RECENT_SAVE_CONFIRM_MS && nowMs >= lastSaveInfo.time) {
                    var predictedTarget = "";
                    try {
                        var predMod = sanitizeName(trimStr(etModule.text)) || "主合成";
                        predictedTarget = buildAepTarget(p.path, mode, prefix, predMod, author, false);
                    } catch (ePred) {
                        predictedTarget = "";
                    }
                    var predictedName = predictedTarget ? safeDecodeUri(new File(predictedTarget).name) : "（按当前命名规则生成的新版本）";
                    var recentMsg = "刚才已保存为：\n" + lastSaveInfo.fileName +
                        "\n\n再次保存会生成：\n" + predictedName +
                        "\n\n确定继续保存吗？\n如果刚才已经保存成功，请点“取消”以免生成多余版本。";
                    var goOn = false;
                    try { goOn = confirm(recentMsg); } catch (eRecent) { goOn = false; }
                    if (!goOn) {
                        setFeedback("info", "【提示】已取消再次保存（刚才已保存：" + lastSaveInfo.fileName + "）");
                        return;
                    }
                }

                try {
                    var cfg = loadGlobalConfig();
                    if (trimStr(etAuthor.text) && trimStr(etAuthor.text) !== (cfg.defaultAuthor || "")) {
                        patchGlobalConfig({ defaultAuthor: trimStr(etAuthor.text) });
                    }
                } catch (eCfg) {
                    setFeedback("error", "【保存失败】无法写入配置\n" + (eCfg && eCfg.message ? eCfg.message : eCfg));
                    alert(eCfg && eCfg.message ? eCfg.message : String(eCfg));
                    return;
                }

                setFeedback("info", "【保存工程】请在弹出的命名窗口确认文件名与目录（确认后才会写入磁盘）");
                var chosen = promptNameDialog("保存工程 · " + modeLbl, "工程名：", trimStr(etModule.text) || "主合成", hint, function (nm) {
                    var clean = sanitizeName(nm) || "主合成";
                    var stored = getEngineeringNamingMode() === "simple"
                        ? simpleContentName(clean, simplePrefixesForProject(p.path, prefix), "主合成")
                        : clean;
                    var tp = buildAepTarget(p.path, mode, prefix, stored, author, false);
                    var f = new File(tp);
                    return {
                        name: stored,
                        targetPath: tp,
                        fileName: safeDecodeUri(f.name),
                        dir: toWinSlash(f.parent ? f.parent.fsName : ""),
                        exists: f.exists
                    };
                }, "保存");
                if (!chosen) {
                    setFeedback("info", "【已取消】未保存工程");
                    return;
                }

                setFieldModuleNoEvent(chosen.name);
                moduleDirty = true;
                autoModuleText = etModule.text;
                var decided = resolveOverwrite(function () {
                    var tp = buildAepTarget(p.path, mode, prefix, chosen.name, author, true);
                    return { path: tp, taken: (new File(tp)).exists };
                }, "覆盖前会把原工程备份到：\n" + toWinSlash(aepBackupDir(p.path)));
                if (!decided) {
                    setFeedback("info", "【已取消】未覆盖已有工程");
                    return;
                }
                var targetPath = decided.path;
                if (decided.taken) {
                    try {
                        backupAepBeforeOverwrite(p.path, targetPath);
                    } catch (eBackup) {
                        setFeedback("error", "【保存失败】备份失败，未覆盖原工程\n" + storeErrText(eBackup));
                        alert("备份失败，已取消保存：\n" + storeErrText(eBackup));
                        return;
                    }
                }
                var outFile = new File(targetPath);
                var chosenFileName = safeDecodeUri(outFile.name);
                var dirLabel = formatDirLabelForProject(p.path, outFile.fsName, false);

                var oldRel = "";
                if (app.project && app.project.file) {
                    oldRel = getCurrentAepRelInProject(p.path);
                    try { assertNotesWritable(p.path); syncCurrentNoteBeforeAction(p, oldRel, false); } catch (eSyncAep) {}
                }

                // 台账：保存前工程作为 source（保存后 app.project.file 已指向新文件）
                var ledgerSourceBefore = null;
                try {
                    if (app.project && app.project.file) ledgerSourceBefore = ledgerBuildSource(p.path, app.project.file);
                } catch (eLedgerSrc) { ledgerSourceBefore = null; }

                try {
                    app.project.save(outFile);
                } catch (eSave) {
                    setFeedback("error", "【保存失败】" + chosenFileName + "\n" + (eSave && eSave.message ? eSave.message : eSave));
                    alert("保存失败：\n" + (eSave && eSave.message ? eSave.message : String(eSave)));
                    return;
                }
                if (!outFile.exists) {
                    setFeedback("error", "【保存失败】保存后未找到目标文件\n" + chosenFileName + "\n目录：" + (dirLabel || "（未知目录）"));
                    alert("保存失败：保存后未找到目标文件，请检查磁盘空间或写入权限。\n" + toWinSlash(outFile.fsName));
                    return;
                }
                try {
                    var ledgerSaveEvt = ledgerBuildSaveEvent(p.path, mode, ledgerSourceBefore, outFile);
                    if (ledgerSaveEvt) appendLedgerEvents(p.path, [ledgerSaveEvt]);
                } catch (eLedgerSave) {}

                lastSyncedAepPath = normalizePath(outFile.fsName).toLowerCase();
                try { lastSyncedDocKey = currentDocIdentityKey(); } catch (eSavedDocKey) {}
                var savedDocKey = lastSyncedAepPath;
                try { reportCurrentEngineering(true); } catch (eStatusSaveAep2) {}
                try { _qnPanelDocKey = _qnCurrentDocSwitchKey(); } catch (eDocKeySave) {}
                txtProjBadge.text = "来源：本工程所属项目（已识别）";

                var newRel = getRelPathInProject(p.path, outFile.fsName);
                var starToSet = idxToStar(ddCurStar.selection ? ddCurStar.selection.index : 0);
                var noteStr = trimStr(etCurNote.text);
                if (noteStr === trimStr(currentLoadedNote)) noteStr = "";
                var noteSaveError = "";

                try {
                    if (starToSet && oldRel && oldRel.toLowerCase() !== newRel.toLowerCase()) {
                        clearStarForRel(p.path, oldRel);
                    }
                    if (starToSet === "main") {
                        clearMainExcept(p.path, newRel);
                    }
                    if (starToSet || noteStr) {
                        upsertProjectNote(p.path, newRel, "AE", starToSet, noteStr);
                    }
                } catch (eNote) {
                    noteSaveError = storeErrText(eNote);
                }

                refreshBookmarksUI();
                if (noteSaveError) setCurNoteFields(starToSet, noteStr);
                refreshListUI(newRel);
                updateNamePreview();
                refreshCurrentDocBadge();
                var savedAt = new Date().getTime();
                setFeedback("success", "【已保存工程 · " + modeLbl + "】" + chosenFileName + "\n目录：" + (dirLabel || "（未知目录）") + " · " + getDateTimeSecStr(), savedDocKey);
                if (noteSaveError) {
                    setFeedback("warn", "【警告】工程已保存，但备注未写入：" + noteSaveError + "\n" + chosenFileName, savedDocKey);
                    alert("工程已保存，但备注未写入：" + noteSaveError);
                }
                lastSaveInfo = {
                    docKey: savedDocKey,
                    time: savedAt,
                    fileName: chosenFileName,
                    path: outFile.fsName,
                    mode: mode
                };
            } catch (eOuter) {
                setFeedback("error", "【保存失败】\n" + (eOuter && eOuter.message ? eOuter.message : eOuter));
                alert("保存失败：\n" + (eOuter && eOuter.message ? eOuter.message : String(eOuter)));
            } finally {
                setActionBusy(false);
            }
        }

        btnSaveMinor.onClick = function () { saveAep("minor"); };
        btnSaveMajor.onClick = function () { saveAep("major"); };
        btnSaveVF.onClick = function () { saveAep("vf"); };
        btnSaveDraft.onClick = function () { saveAep("draft"); };

        function markModuleEdited() {
            if (suppressFieldEvents) return;
            moduleDirty = true;
            updateNamePreview();
        }

        function markRenderEditedFromUser() {
            if (suppressFieldEvents) return;
            renderDirty = true;
            if (chkAutoGrab.value) chkAutoGrab.value = false;
        }

        etModule.onChanging = markModuleEdited;
        etModule.onChange = markModuleEdited;
        etRenderName.onChanging = markRenderEditedFromUser;
        etRenderName.onChange = markRenderEditedFromUser;
        chkAutoGrab.onClick = function () {
            if (chkAutoGrab.value) {
                renderDirty = false;
                if (app.project && app.project.activeItem instanceof CompItem) {
                    setAutoRender(app.project.activeItem.name);
                } else {
                    autoRenderText = etRenderName.text;
                }
            }
        };
        etPrefix.onChanging = function () { updateNamePreview(); };
        etAuthor.onChanging = function () { updateNamePreview(); };

        function queueRender(mode) {
            if (actionBusy) {
                setFeedback("info", "【输出】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板");
                return;
            }
            setActionBusy(true);
            try {
                var p = resolveProjectForAction();
                if (!p) {
                    setFeedback("error", "【输出失败】请先在上方选择一个项目");
                    alert("请先在上方选择一个项目！");
                    return;
                }
                var comp = app.project.activeItem;
                if (!(comp instanceof CompItem)) {
                    setFeedback("error", "【输出失败】请先打开或选中要渲染的合成(Comp)");
                    alert("请先打开或选中要渲染的合成(Comp)！");
                    return;
                }
                detectManualFieldEdits();
                if (app.project && app.project.file) {
                    try { syncCurrentNoteBeforeAction(p, getCurrentAepRelInProject(p.path), false); } catch (eSyncRen) {}
                }

                // 只有未手改过渲染名（或字段为空）时才自动带入当前合成名；用户手填/已确认过的渲染名必须保留
                if (!renderDirty || !trimStr(etRenderName.text)) {
                    if (chkAutoGrab.value || !trimStr(etRenderName.text)) {
                        renderDirty = false;
                        setAutoRender(comp.name);
                    } else {
                        autoRenderText = etRenderName.text;
                    }
                }

                var prefix = sanitizeName(etPrefix.text) || "项目";
                var author = sanitizeName(etAuthor.text) || "未署名";
                var resTag = getCompResTag(comp, "1080p");
                var today = getTodayStr();
                var root = normalizePath(p.path);

                var rules = loadSpecRules();
                var ruleKeyMap = {
                    ae_draft: "AE_DRAFT",
                    ae_handoff: "AE_HANDOFF",
                    film_draft: "EXPORT_DRAFT",
                    film_review: "EXPORT_REVIEW",
                    film_final: "EXPORT_FINAL"
                };
                var rk = ruleKeyMap[mode];
                var rule = getNamingRule(rules, rk);
                var rv = sanitizeName(etReviewVer.text) || "V02";
                var verForRule = (mode === "film_final") ? "VF" : rv;
                var outExt = (rule && rule.defaultExt) ? rule.defaultExt : ".mp4";
                var relDir = (rule && rule.dir) ? normalizePath(rule.dir).replace(/^\/+/, "") : "";

                var reservedOutputs = collectQueuedOutputs(null);
                function outputTaken(fullPath) {
                    return (new File(fullPath)).exists || isOutputReserved(fullPath, reservedOutputs);
                }

                function computeRenderInfo(nm) {
                    var rName2 = sanitizeName(nm) || sanitizeName(comp.name);
                    var vars = { P: prefix, O: rName2, V: verForRule, D: today, A: author, R: resTag, SEQ: "01" };
                    if (getOutputNamingMode() === "simple") {
                        var simpleRenderContent = simpleContentName(rName2, simplePrefixesForProject(p.path, prefix), sanitizeName(comp.name) || "合成");
                        vars.O = simpleRenderContent;
                        var simpleTargetDir = root + "/" + expandSpecTemplate(relDir, vars);
                        var simpleTarget = resolveSimpleTargetInDir(simpleTargetDir, simpleRenderContent, getTodayMmdd(), outExt, reservedOutputs);
                        return {
                            name: simpleRenderContent,
                            targetPath: simpleTarget.fullPath,
                            rawDir: simpleTargetDir,
                            fileName: simpleTarget.fileName,
                            dir: toWinSlash(simpleTargetDir),
                            exists: false
                        };
                    }
                    var targetDir2 = root + "/" + expandSpecTemplate(relDir, vars);
                    if (rule && rule.template && rule.template.indexOf("{SEQ}") !== -1) {
                        vars.SEQ = getNextDateSeqInDir(targetDir2, today, reservedOutputs);
                    }
                    var fileName2 = expandSpecTemplate(rule.template, vars) + outExt;
                    if (mode === "film_review" && rule && rule.conflictTemplate) {
                        if (outputTaken(targetDir2 + "/" + fileName2)) {
                            vars.SEQ = getNextDateSeqInDir(targetDir2, today, reservedOutputs);
                            fileName2 = expandSpecTemplate(rule.conflictTemplate, vars) + outExt;
                        }
                    }
                    return {
                        name: rName2,
                        targetPath: targetDir2 + "/" + fileName2,
                        rawDir: targetDir2,
                        fileName: fileName2,
                        dir: toWinSlash(targetDir2),
                        exists: outputTaken(targetDir2 + "/" + fileName2)
                    };
                }

                var renderModeLabels = {
                    ae_draft: "AE 试看小样",
                    ae_handoff: "交付同事/剪辑",
                    film_draft: "整片草稿",
                    film_review: "整片审片",
                    film_final: "整片最终交付"
                };
                var renderHint = getOutputNamingMode() === "simple"
                    ? "简洁命名：内容名_MMDD（同一天同一内容名自动递增 _2、_3…，不覆盖已有文件）；扩展名以 AE 输出模块为准。"
                    : "输出文件名会自动拼接日期、序号、分辨率；扩展名以 AE 输出模块为准。";
                setFeedback("info", "【输出命名】请在弹出的命名窗口确认输出目录与文件名（确认后才会写入渲染队列）");
                var rInfo = promptNameDialog(
                    "输出命名 · " + (renderModeLabels[mode] || mode),
                    "渲染名：",
                    trimStr(etRenderName.text) || sanitizeName(comp.name),
                    renderHint,
                    computeRenderInfo,
                    "写入队列"
                );
                if (!rInfo) {
                    setFeedback("info", "【已取消】未加入渲染队列");
                    return;
                }
                setFieldRenderNoEvent(rInfo.name);
                if (renderDirty || rInfo.name !== comp.name) {
                    renderDirty = true;
                    chkAutoGrab.value = false;
                } else {
                    autoRenderText = etRenderName.text;
                }

                var targetDir = rInfo.rawDir;
                var fileName = rInfo.fileName;

                var folderObj = new Folder(targetDir);
                if (!folderObj.exists) {
                    if (!folderObj.create()) {
                        setFeedback("error", "【输出失败】无法创建目录\n" + toWinSlash(targetDir));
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
                // 用输出模块的真实扩展名重新计算，并排除刚添加的这一项
                outExt = defaultExt;
                var decidedOut = null;
                try {
                    decidedOut = resolveOverwrite(function () {
                        reservedOutputs = collectQueuedOutputs(rqItem);
                        var info = computeRenderInfo(rInfo.name);
                        return { path: info.targetPath, taken: info.exists, fileName: info.fileName };
                    }, "渲染时会覆盖这个输出文件。");
                } catch (eDecide) {
                    try { rqItem.remove(); } catch (eRm0) {}
                    throw eDecide;
                }
                if (!decidedOut) {
                    try { rqItem.remove(); } catch (eRm1) { _qnStatusDebugLog("render", "remove-item-failed"); }
                    setFeedback("info", "【已取消】未覆盖已有输出，未加入渲染队列");
                    return;
                }
                baseNoExt = decidedOut.fileName.replace(/\.[^.]+$/, "");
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
                var renderDirLabel = formatDirLabelForProject(p.path, folderObj.fsName, true);
                if (setSuccess) {
                    try {
                        var ledgerSrcRen = null;
                        if (app.project && app.project.file) ledgerSrcRen = ledgerBuildSource(p.path, app.project.file);
                        var ledgerOutEvt = ledgerBuildOutputEvent(p.path, mode, ledgerSrcRen, folderObj.fsName + sep + finalFileName);
                        if (ledgerOutEvt) appendLedgerEvents(p.path, [ledgerOutEvt]);
                    } catch (eLedgerOut) {}
                    setFeedback("success", "【已加入渲染队列】" + finalFileName + "\n目录：" + (renderDirLabel || "（未知目录）") + " · " + getDateTimeSecStr() + "（请核对格式后点渲染）");
                } else {
                    sessionReservedOutputs().push(normalizePath(nativeFsPath));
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
                    setFeedback("warn", "【警告】未能直接写入渲染队列（AE 中文路径限制），已复制路径到剪贴板\n" + finalFileName + "\n目录：" + (renderDirLabel || "（未知目录）") + "（请点“输出到”后 Ctrl+V 粘贴）");
                    alert("提示：AE 2025/2026 脚本接口写入中文路径会被系统替换成下划线。\n\n已自动把正确路径和规范文件名复制到你的剪贴板：\n" + nativeFsPath + "\n\n请在下方渲染队列点一下蓝色的【输出到】，直接按 Ctrl+V 粘贴并回车即可。");
                }
                refreshCurrentDocBadge();
            } catch (eOuterRen) {
                setFeedback("error", "【输出失败】\n" + (eOuterRen && eOuterRen.message ? eOuterRen.message : eOuterRen));
                alert("输出失败：\n" + (eOuterRen && eOuterRen.message ? eOuterRen.message : String(eOuterRen)));
            } finally {
                setActionBusy(false);
            }
        }

        btnRenDraft.onClick = function () { queueRender("ae_draft"); };
        btnRenHandoff.onClick = function () { queueRender("ae_handoff"); };
        btnRenFilmDraft.onClick = function () { queueRender("film_draft"); };
        btnRenReview.onClick = function () { queueRender("film_review"); };
        btnRenFinal.onClick = function () { queueRender("film_final"); };

        // 心跳每 2 秒顺带检查配置签名：桌面端切换项目根目录后自动重建列表/识别新根项目
        _qnConfigCheck = function () {
            if (actionBusy) return;
            refreshIfConfigChanged();
        };
        // RC39：心跳每 2 秒检查当前 AE 文档是否切换（File→Open/最近工程/新建未保存工程）：
        // 切换后不关闭面板也自动按新工程重新识别项目、刷新下拉/列表/当前文档信息，并立即强制上报状态文件。
        function _qnCurrentDocSwitchKey() {
            // 无打开工程时返回稳定键：不调用 getStatusDocId，避免每 2 秒心跳生成新 docId 触发整面板刷新
            if (!_qnHasOpenProject()) return "none";
            var fpKey = currentAepPathKey();
            var docId = "";
            try { docId = getStatusDocId(fpKey); } catch (eDocIdKey) { docId = ""; }
            return (fpKey ? ("file:" + fpKey) : "unsaved") + "|" + docId;
        }
        _qnDocCheck = function () {
            if (actionBusy) return;
            var cur = "";
            try { cur = _qnCurrentDocSwitchKey(); } catch (eDocKey) {
                _qnStatusDebugLog("docCheck", "key-err=" + _qnStatusErrText(eDocKey));
                return;
            }
            if (_qnPanelDocKey === null) {
                _qnPanelDocKey = cur;
                _qnDocResetPendingState();
                return;
            }
            var keyChanged = (cur !== _qnPanelDocKey);
            if (keyChanged) {
                var prevPanelDocKey = _qnPanelDocKey;
                _qnStatusDebugLog("docCheck", "switch old=" + _qnPanelDocKey + " new=" + cur + " pending=" + (_qnDocSwitchPending ? 1 : 0));
                // 新切换：刷新/强制上报重新开始，清空旧键退避与次数，不被旧退避卡住
                _qnPanelDocKey = cur;
                _qnDocRefreshPending = true;
                _qnDocReportPending = true;
                _qnDocReportRetryAt = 0;
                _qnDocReportAttempts = 0;
                _qnDocSwitchPending = true;
                // RC44 review2：启动后首次「无工程/未保存 → 打开工程」时，先主动重挂 tick/watchdog/pulse/boot 链（新数字 id）
                try { _qnStatusMaybeRemountFirstOpen(prevPanelDocKey, cur, "docCheck"); } catch (eFirstOpenHook) {
                    _qnStatusDebugLog("bootstrap", "first-open-hook-err=" + _qnStatusErrText(eFirstOpenHook));
                }
                // RC44：切换工程时强制健康校验 + 安排短延迟 doc probe（工程加载期间任务被宿主丢弃后自动重挂）
                try { _qnStatusHandleDocSwitch(_qnStatusGen); } catch (eDocBootSched) {
                    _qnStatusDebugLog("bootstrap", "docSwitch-call-err=" + _qnStatusErrText(eDocBootSched));
                }
            } else if (!_qnDocSwitchPending && !_qnDocRefreshPending && !_qnDocReportPending) {
                return;
            }
            var nowMs = _qnStatusNowMs();
            if (_qnDocRefreshPending) {
                // 刷新面板与强制上报拆成独立状态：刷新只做一次，成功提交后不再因上报失败重复 refreshState
                _qnDocRefreshPending = false;
                _qnLastReportOk = null;
                var refreshOk = true;
                try {
                    refreshState(true);
                } catch (eDocRefresh) {
                    refreshOk = false;
                    _qnDocRefreshPending = true;
                    _qnStatusDebugLog("docCheck", "refresh-err=" + _qnStatusErrText(eDocRefresh));
                }
                var reportDone = (_qnLastReportOk === true || _qnLastReportOk === false);
                if (!reportDone) {
                    // refreshState 受异常/宿主打断未走到末尾内部 report：沿用 RC42 当轮仍尝试一次强制上报
                    var syncOk = true;
                    try {
                        if (reportCurrentEngineering(true) === false) syncOk = false;
                    } catch (eDocReportSync) {
                        syncOk = false;
                        _qnStatusDebugLog("docCheck", "report-err=" + _qnStatusErrText(eDocReportSync));
                    }
                    _qnLastReportOk = syncOk;
                }
                if (_qnLastReportOk === true) {
                    _qnDocReportPending = false;
                    _qnDocReportAttempts = 0;
                    _qnDocReportRetryAt = 0;
                } else {
                    // refreshState 内部已上报但仍失败（或补报失败）：转入上报重试退避
                    _qnDocReportPending = true;
                    if (_qnDocReportAttempts <= 0) _qnDocReportAttempts = 1;
                    _qnDocReportRetryAt = nowMs + _qnDocReportRetryMs;
                    _qnStatusDebugLog("docCheck", "report-fail refreshOk=" + (refreshOk ? 1 : 0) +
                        " attempts=" + _qnDocReportAttempts + " retryInMs=" + _qnDocReportRetryMs);
                }
            } else if (_qnDocReportPending) {
                if (nowMs >= _qnDocReportRetryAt) {
                    var retryOk = true;
                    try {
                        if (reportCurrentEngineering(true) === false) retryOk = false;
                    } catch (eDocReportRetry) {
                        retryOk = false;
                        _qnStatusDebugLog("docCheck", "report-retry-err=" + _qnStatusErrText(eDocReportRetry));
                    }
                    _qnLastReportOk = retryOk;
                    if (retryOk) {
                        _qnDocReportPending = false;
                        _qnDocReportAttempts = 0;
                        _qnDocReportRetryAt = 0;
                        _qnStatusDebugLog("docCheck", "report-retry-ok");
                    } else {
                        _qnDocReportAttempts += 1;
                        if (_qnDocReportAttempts >= _qnDocReportMaxAttempts) {
                            // 有限重试后交给正常 tick 的 reportCurrentEngineering(false)/心跳退避路径，避免 pending 永真
                            _qnDocReportPending = false;
                            _qnDocReportRetryAt = 0;
                            _qnStatusDebugLog("docCheck", "report-giveup attempts=" + _qnDocReportAttempts);
                        } else {
                            _qnDocReportRetryAt = nowMs + _qnDocReportRetryMs;
                            _qnStatusDebugLog("docCheck", "report-retry-fail attempts=" + _qnDocReportAttempts + " retryInMs=" + _qnDocReportRetryMs);
                        }
                    }
                } else {
                    _qnStatusDebugLog("docCheck", "report-wait remainMs=" + (_qnDocReportRetryAt - nowMs));
                }
            }
            // 刷新/上报期间若文档再次变化或进入无工程态：立即为新键重新开始（不被旧退避卡住）
            var cur2 = cur;
            var keyOk = true;
            try {
                cur2 = _qnCurrentDocSwitchKey();
            } catch (eDocKeyAfter) {
                keyOk = false;
                _qnStatusDebugLog("docCheck", "keyAfter-err=" + _qnStatusErrText(eDocKeyAfter));
            }
            if (keyOk) {
                if (cur2 !== cur) {
                    _qnPanelDocKey = cur2;
                    _qnDocRefreshPending = true;
                    _qnDocReportPending = true;
                    _qnDocReportRetryAt = 0;
                    _qnDocReportAttempts = 0;
                    _qnDocSwitchPending = true;
                    _qnStatusDebugLog("docCheck", "switch-during old=" + cur + " new=" + cur2);
                    // RC44 review2：刷新/上报期间首次打开工程同样先主动重挂
                    try { _qnStatusMaybeRemountFirstOpen(cur, cur2, "docCheck-during"); } catch (eFirstOpenDuring) {
                        _qnStatusDebugLog("bootstrap", "first-open-during-err=" + _qnStatusErrText(eFirstOpenDuring));
                    }
                    // RC44：刷新/上报期间再次切换同样补挂 doc probe 与健康校验
                    try { _qnStatusHandleDocSwitch(_qnStatusGen); } catch (eDocBootDuring) {
                        _qnStatusDebugLog("bootstrap", "docSwitch-during-err=" + _qnStatusErrText(eDocBootDuring));
                    }
                } else {
                    _qnPanelDocKey = cur;
                    _qnDocSwitchPending = (_qnDocRefreshPending || _qnDocReportPending);
                }
            } else {
                _qnDocSwitchPending = true;
            }
            _qnStatusDebugLog("docCheck", "done cur=" + cur + " panelKey=" + _qnPanelDocKey + " pending=" + (_qnDocSwitchPending ? 1 : 0) +
                " refreshPending=" + (_qnDocRefreshPending ? 1 : 0) + " reportPending=" + (_qnDocReportPending ? 1 : 0) +
                " attempts=" + _qnDocReportAttempts);
        };
        // RC44 review3：面板事件路径（非 actionBusy/busy）快速检测首次打开工程与任务失联/清空：
        // 首次打开同步整轮重挂并对齐 doc 短链；tick 内触发的首次打开改为延迟一次性任务，不取消当前 tick 自身。
        function _qnStatusPanelEventEnsure(reason) {
            try {
                if (actionBusy) return false;
                if (_qnStatusActive) {
                    var liveDocKey = _qnCurrentDocSwitchKey();
                    var panelRemount = _qnStatusMaybeRemountFirstOpen(_qnPanelDocKey, liveDocKey, "panel-" + reason);
                    if (panelRemount === 1) {
                        try { _qnStatusHandleDocSwitch(_qnStatusGen); } catch (ePanelDocSwitch) {
                            _qnStatusDebugLog("bootstrap", "panel-docSwitch-err=" + _qnStatusErrText(ePanelDocSwitch));
                        }
                    }
                }
            } catch (ePanelFirstOpen) {
                _qnStatusDebugLog("bootstrap", "panel-first-open-err=" + _qnStatusErrText(ePanelFirstOpen));
            }
            return _qnStatusEnsureThrottled(reason);
        }
        refreshState();
        try { _qnPanelDocKey = _qnCurrentDocSwitchKey(); } catch (eInitDocKey) { _qnPanelDocKey = null; }
        win.layout.layout(true);
        win.onResizing = win.onResize = function () {
            // RC45：layout.resize 加保护；面板事件回调里任何异常都不应中断 ScriptUI 事件分发
            try { this.layout.resize(); } catch (eResizeLayout) {
                try { _qnStatusDebugLog("panel", "resize-layout-err=" + _qnStatusErrText(eResizeLayout)); } catch (eResizeLog) {}
            }
            // RC42：面板缩放等时机幂等自愈（节流 1s；健康时不打扰现有任务）
            try { _qnStatusPanelEventEnsure("resize"); } catch (eResizeEnsure) {}
        };
        // RC44：面板被拖动/激活/隐藏等非缩放交互也触发幂等自愈（ScriptUI 支持则生效，不支持静默跳过）
        try {
            win.onMove = function () {
                try { _qnStatusPanelEventEnsure("move"); } catch (eMoveEnsure) {}
            };
        } catch (eOnMoveBind) {}
        try {
            win.onActivate = function () {
                try { _qnStatusPanelEventEnsure("activate"); } catch (eActivateEnsure) {}
            };
        } catch (eOnActivateBind) {}
        // RC42：show/hide 事件自愈（ScriptUI 支持则挂，不支持静默跳过）
        try {
            if (typeof win.addEventListener === "function") {
                win.addEventListener("show", function () {
                    try { _qnStatusPanelEventEnsure("show"); } catch (eShowEnsure) {}
                });
                try {
                    win.addEventListener("hide", function () {
                        try { _qnStatusPanelEventEnsure("hide"); } catch (eHideEnsure) {}
                    });
                } catch (eHideBind) {}
            }
        } catch (eShowBind) {}
        try {
            win.onShow = function () {
                try { _qnStatusPanelEventEnsure("show"); } catch (eShowEnsure2) {}
            };
        } catch (eOnShowBind) {}
        if (win instanceof Window) {
            win.center();
            win.show();
        }
        var onPanelClose = function () {
            _qnStatusDebugLog("panelClose", "gen=" + _qnStatusGen + " active=" + (_qnStatusActive ? 1 : 0));
            _qnConfigCheck = null;
            _qnDocCheck = null;
            _qnPanelDocKey = null;
            _qnDocResetPendingState();
            try { stopEngineeringStatus(true); } catch (ePanelCloseStatus) {
                _qnStatusDebugLog("panelClose", "stop-err=" + _qnStatusErrText(ePanelCloseStatus));
            }
        };
        // RC41：绑定的 onClose/close 事件仅在宿主真正销毁面板/脚本结束时触发；真机停靠面板关闭不触发（RC45 复核：active 仍 true、定时器停跑），
        // 因此这里只做显式 stop 时的清理，不能依赖它在关闭面板时被调用。
        try {
            win.onClose = onPanelClose;
            if (win.addEventListener) {
                win.addEventListener("close", onPanelClose);
            }
        } catch (eCloseBind) {}
        try {
            startEngineeringStatus();
        } catch (eStatusStart) {}
        return win;
    }

    buildUI(thisObj);
})(this);
