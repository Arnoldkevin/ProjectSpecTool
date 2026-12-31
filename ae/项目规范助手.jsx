/*
 * 项目规范助手.jsx - Adobe After Effects 2025 / 2026 停靠面板
 * 功能：
 * 1. 自动识别当前工程所属项目（或使用桌面助手选定的当前项目）
 * 2. 锁定 AE 工程名（切合成不会乱改工程名），一键存小版本 / 正式版 / VF / 测试草稿
 * 3. 一键按用途匹配输出目录（AE过程小样 / 交付同事剪辑 / 整片草稿 / 审片 / 最终交付），
 *    自动防重名递增序号并跳转到渲染队列页面等待用户核对后手动渲染
 * 4. 项目、备注、台账和命名都通过本机接口交给桌面端处理，插件不直接写这些数据
 */
(function (thisObj) {

    var PLUGIN_VERSION = "4.0.0";
    var BRIDGE_PROTOCOL = 1;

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

    function isPlainObject(v) {
        return !!v && typeof v === "object" && !(v instanceof Array);
    }

    function storeRemoveFile(p) {
        try {
            var f = new File(p);
            return !f.exists || f.remove();
        } catch (eRm) { return false; }
    }

    function storeStamp(ms) {
        var d = new Date(ms);
        return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "-" +
            pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + "-" + ("00" + d.getMilliseconds()).slice(-3);
    }

    /* ---------- 与桌面端通信：数据读写、扫描和命名全部由桌面端完成 ---------- */
    var BRIDGE_TIMEOUT_MS = 2000;
    var BRIDGE_LAUNCH_WAIT_MS = 15000;
    var BRIDGE_LAUNCH_GAP_MS = 60000;
    var BRIDGE_STALE_MS = 30000;
    var BRIDGE_POLL_MS = 3000;
    var BRIDGE_POLL_MAX_MS = 30000;
    var BRIDGE_OFFLINE_TEXT = "无法连接项目规范助手";
    var BRIDGE_UPGRADE_TEXT = "桌面端版本过旧，请升级项目规范助手";

    var _bridge = {
        ep: null, seq: 0, launchedAt: 0, offline: false, problem: "", 
        pollAt: 0, pollGap: BRIDGE_POLL_MS, rev: null, outbox: false, lastFile: "", deadToken: ""
    };

    function bridgeNow() { return (new Date()).getTime(); }

    function getUserDataDir() {
        var appData = "";
        try { appData = $.getenv("APPDATA"); } catch (e0) { appData = ""; }
        if (!appData) {
            try { if (Folder.userData) appData = Folder.userData.fsName; } catch (e1) {}
        }
        if (!appData) return "";
        return normalizePath(trimStr(appData)).replace(/\/+$/, "") + "/项目规范助手";
    }

    function getBridgeDir() {
        var d = getUserDataDir();
        return d ? (d + "/bridge") : "";
    }

    function bridgeFail(code, message) {
        return { ok: false, code: code, message: message };
    }

    function bridgeIsDown(r) {
        return !!r && !r.ok && (r.code === "OFFLINE" || r.code === "TIMEOUT" || r.code === "UNSUPPORTED_VERSION");
    }

    /* 读取发现文件。异常退出留下的文件心跳会过期，这时不去连接。 */
    function bridgeReadEndpoint() {
        var dir = getBridgeDir();
        if (!dir) return null;
        var ep = null;
        try { ep = parseJsonSafe(readTextFile(dir + "/endpoint.json")); } catch (eEp) { ep = null; }
        if (!isPlainObject(ep)) return null;
        if (typeof ep.protocol === "number" && ep.protocol < BRIDGE_PROTOCOL) {
            _bridge.problem = BRIDGE_UPGRADE_TEXT;
            return null;
        }
        var port = Number(ep.port);
        if (!(port > 0 && port < 65536) || typeof ep.token !== "string" || !ep.token) return null;
        if (ep.token === _bridge.deadToken) return null;
        var beat = Number(ep.heartbeatAt) || 0;
        var limit = Math.max(BRIDGE_STALE_MS, (Number(ep.heartbeatMs) || 0) * 6);
        if (beat && bridgeNow() - beat > limit) return null;
        return { port: Math.floor(port), token: ep.token };
    }

    function bridgeToBytes(s) {
        try { return unescape(encodeURIComponent(s)); }
        catch (eEnc) { return unescape(encodeURIComponent(String(s).replace(/[\uD800-\uDFFF]/g, "\uFFFD"))); }
    }

    /* 返回 {body} 或 {err}。阻塞读取的超时按整秒触发，所以发送后改为非阻塞轮询；此模式下不读 eof。 */
    function bridgeHttp(port, text, timeoutMs) {
        var s = null, t0 = bridgeNow();
        try {
            var body = bridgeToBytes(text);
            s = new Socket();
            s.timeout = 2;
            if (!s.open("127.0.0.1:" + port, "BINARY")) return { err: "connect" };
            s.write("POST /rpc HTTP/1.0\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: " +
                body.length + "\r\nConnection: close\r\n\r\n" + body);
            s.timeout = 0;
            var parts = [], total = 0, headText = "", head = -1, want = -1, idle = 0;
            while (true) {
                var chunk = s.read(65536);
                if (chunk) {
                    parts.push(chunk);
                    total += chunk.length;
                    idle = 0;
                    if (head < 0) {
                        headText += chunk;
                        var i = headText.indexOf("\r\n\r\n");
                        if (i >= 0) {
                            head = i + 4;
                            var m = /content-length:\s*(\d+)/i.exec(headText.substr(0, i));
                            if (!m) return { err: "protocol" };
                            want = parseInt(m[1], 10);
                        }
                    }
                    if (head >= 0 && total - head >= want) break;
                } else {
                    idle++;
                }
                if (bridgeNow() - t0 >= timeoutMs) return { err: "timeout" };
                if (idle > 3) storeSleep(1);
            }
            return { body: decodeURIComponent(escape(parts.join("").substr(head, want))) };
        } catch (eHttp) {
            return { err: "io" };
        } finally {
            try { if (s) s.close(); } catch (eClose) {}
        }
    }

    function bridgeNewId() {
        _bridge.seq++;
        return getStatusInstanceId() + "-" + bridgeNow().toString(36) + "-" + _bridge.seq + "-" + Math.floor(Math.random() * 0xffffff).toString(36);
    }

    function bridgeSend(ep, method, params, timeoutMs, id) {
        var req = {
            v: BRIDGE_PROTOCOL, id: id, token: ep.token,
            client: { host: "ae", instanceId: getStatusInstanceId(), pluginVersion: PLUGIN_VERSION },
            method: method, params: params || {}
        };
        var r = bridgeHttp(ep.port, serializeCompactJson(req), timeoutMs || BRIDGE_TIMEOUT_MS);
        if (r.err === "connect") _bridge.deadToken = ep.token; // 每次启动令牌都不同，拒绝连接的端口不再重试
        if (r.err === "timeout") return bridgeFail("TIMEOUT", "项目规范助手响应超时，请稍后重试");
        if (r.err) return bridgeFail("OFFLINE", BRIDGE_OFFLINE_TEXT);
        var res = parseJsonSafe(r.body);
        if (!isPlainObject(res) || typeof res.ok !== "boolean") return bridgeFail("OFFLINE", BRIDGE_OFFLINE_TEXT);
        if (!res.ok && res.code === "UNSUPPORTED_VERSION") res.message = BRIDGE_UPGRADE_TEXT;
        return res;
    }

    function bridgeDrop(r) {
        _bridge.ep = null;
        _bridge.offline = true;
        _bridge.problem = (r && r.code === "UNSUPPORTED_VERSION") ? BRIDGE_UPGRADE_TEXT : (_bridge.problem || BRIDGE_OFFLINE_TEXT);
    }

    /* 连接已在运行的桌面端。 */
    function bridgeAttach() {
        _bridge.problem = "";
        var ep = bridgeReadEndpoint();
        if (!ep) {
            bridgeDrop(null);
            return bridgeFail(_bridge.problem === BRIDGE_UPGRADE_TEXT ? "UNSUPPORTED_VERSION" : "OFFLINE", _bridge.problem);
        }
        var r = bridgeSend(ep, "hello", {}, BRIDGE_TIMEOUT_MS, bridgeNewId());
        if (r.ok && Number(r.result.protocol) < BRIDGE_PROTOCOL) r = bridgeFail("UNSUPPORTED_VERSION", BRIDGE_UPGRADE_TEXT);
        if (!r.ok) {
            bridgeDrop(r);
            return bridgeIsDown(r) ? r : bridgeFail("OFFLINE", BRIDGE_OFFLINE_TEXT);
        }
        _bridge.ep = ep;
        _bridge.offline = false;
        _bridge.problem = "";
        _bridge.outbox = true;
        _qnStatusReported = false; // 桌面端可能刚重启，重新上报当前工程
        // 桌面端重启后，根目录之外的项目需要重新识别才会放行
        if (_bridge.lastFile) bridgeSend(ep, "project.resolve", { filePath: _bridge.lastFile }, BRIDGE_TIMEOUT_MS, bridgeNewId());
        return r;
    }

    /* 经资源管理器打开桌面端生成的快捷方式，在后台启动。 */
    function bridgeLaunch(manual) {
        var now = bridgeNow();
        if (!manual && _bridge.launchedAt && now - _bridge.launchedAt < BRIDGE_LAUNCH_GAP_MS && now >= _bridge.launchedAt) return false;
        var dir = getBridgeDir();
        if (!dir) return false;
        var lnk = new File(dir + "/launch.lnk");
        if (!lnk.exists) return false;
        var lnkPath = toWinSlash(lnk.fsName);
        if (/["%\r\n]/.test(lnkPath)) return false;
        _bridge.launchedAt = now;
        try { system.callSystem('cmd.exe /c explorer.exe "' + lnkPath + '"'); } catch (eLaunch) { return false; }
        var end = bridgeNow() + BRIDGE_LAUNCH_WAIT_MS;
        var tries = Math.ceil(BRIDGE_LAUNCH_WAIT_MS / 200);
        for (var i = 0; i < tries && bridgeNow() < end; i++) {
            if (bridgeReadEndpoint() && bridgeAttach().ok) return true;
            storeSleep(200);
        }
        return false;
    }

    /* 确保已连接。launch 为真时允许后台启动桌面端。 */
    function bridgeConnect(launch, manual) {
        if (_bridge.ep) return true;
        var r = bridgeAttach();
        if (r.ok) return true;
        if (!launch || r.code !== "OFFLINE") return false;
        return bridgeLaunch(manual);
    }

    /* 调用桌面端接口，总是返回 {ok, result} 或 {ok:false, code, message}。 */
    function bridgeCall(method, params, timeoutMs, id) {
        var reqId = id || bridgeNewId();
        var r;
        try {
            if (!_bridge.ep) {
                r = bridgeAttach();
                if (!r.ok) { r.id = reqId; return r; }
            }
            var used = _bridge.ep.token;
            r = bridgeSend(_bridge.ep, method, params, timeoutMs, reqId);
            if (!r.ok && (r.code === "OFFLINE" || r.code === "UNAUTHORIZED")) {
                // 桌面端可能已重启：换用新的端口和令牌，以同一编号重发一次
                bridgeDrop(null);
                var again = bridgeReadEndpoint();
                if (again && again.token !== used && bridgeAttach().ok) r = bridgeSend(_bridge.ep, method, params, timeoutMs, reqId);
                else r = bridgeFail("OFFLINE", _bridge.problem || BRIDGE_OFFLINE_TEXT);
            }
            if (bridgeIsDown(r)) bridgeDrop(r);
        } catch (eCall) {
            r = bridgeFail("OFFLINE", BRIDGE_OFFLINE_TEXT);
            bridgeDrop(r);
        }
        r.id = reqId;
        return r;
    }

    function bridgeMust(method, params, timeoutMs) {
        var r = bridgeCall(method, params, timeoutMs);
        if (r.ok) return r.result;
        throw new Error(r.message || BRIDGE_OFFLINE_TEXT);
    }

    /* ---------- 待补发的提交 ---------- */
    function outboxDir() { return getBridgeDir() + "/outbox"; }

    function outboxSave(method, params, id) {
        try {
            var dir = new Folder(outboxDir());
            if (!dir.exists && !dir.create()) return false;
            var name = bridgeNow() + "-" + String(id).replace(/[^A-Za-z0-9_-]/g, "");
            var tmp = new File(outboxDir() + "/" + name + ".tmp");
            tmp.encoding = "UTF-8";
            if (!tmp.open("w")) return false;
            var ok = tmp.write(serializeCompactJson({ v: BRIDGE_PROTOCOL, id: id, method: method, params: params }));
            tmp.close();
            if (ok === false || !tmp.rename(name + ".json")) { storeRemoveFile(tmp.fsName); return false; }
            _bridge.outbox = true;
            return true;
        } catch (eBox) { return false; }
    }

    function outboxRetryable(r) {
        return bridgeIsDown(r) || r.code === "LOCKED" || r.code === "IO_ERROR" || r.code === "INTERNAL" || r.code === "UNAUTHORIZED";
    }

    /* 提交已在宿主内完成的操作。暂时失败时存入 outbox，返回值带 queued。 */
    function bridgeCommit(method, params) {
        var r = bridgeCall(method, params);
        if (!r.ok && outboxRetryable(r)) r.queued = outboxSave(method, params, r.id);
        return r;
    }

    function outboxFlush() {
        if (!_bridge.outbox || !_bridge.ep) return 0;
        var sent = 0;
        _bridge.outbox = false;
        try {
            var dir = new Folder(outboxDir());
            if (!dir.exists) return 0;
            var files = dir.getFiles("*.json") || [];
            files.sort(function (a, b) { return a.fsName < b.fsName ? -1 : (a.fsName > b.fsName ? 1 : 0); });
            for (var i = 0; i < files.length; i++) {
                var f = files[i];
                var item = parseJsonSafe(readTextFile(f.fsName));
                var valid = isPlainObject(item) && typeof item.id === "string" && isPlainObject(item.params) &&
                    (item.method === "save.commit" || item.method === "output.commit" || item.method === "ledger.append");
                var r = valid ? bridgeCall(item.method, item.params, BRIDGE_TIMEOUT_MS, item.id) : bridgeFail("BAD_REQUEST", "");
                if (r.ok) { storeRemoveFile(f.fsName); sent++; continue; }
                if (outboxRetryable(r)) { _bridge.outbox = true; break; }
                // 无法再提交的记录留作排查，不再重试
                try { f.rename(safeDecodeUri(f.name) + ".failed"); } catch (eRen) {}
            }
        } catch (eFlush) { _bridge.outbox = true; }
        return sent;
    }

    /* ---------- 状态缓存 ---------- */
    var _state = null;          // 最近一次 state.get 的结果
    var _stateFile = "";        // 该结果对应的工程路径
    var _appliedConfigSig = null;
    var _appliedProjectsRoot = null;
    var _filesCache = { key: "", files: [], problem: "" };

    function normalizePath(p) {
        return String(p || "").replace(/\\/g, "/");
    }

    function normalizeRootKey(rootPath) {
        return normalizePath(rootPath || "").replace(/\/+$/, "").toLowerCase();
    }

    function emptyConfig() {
        return { projectsRoot: "", defaultAuthor: "", lastProjectPath: "", defaultResolution: "1080p", namingModeEngineering: "simple", namingModeOutput: "simple" };
    }

    /* 向桌面端取最新状态。失败时保留上一次结果并返回 false。 */
    function fetchState(previousProject) {
        var fp = getActiveAepFsPath();
        var params = {};
        if (fp) params.filePath = fp;
        if (_qnStatusDocId) params.docId = _qnStatusDocId;
        if (previousProject) params.previousProject = previousProject;
        _bridge.lastFile = fp;
        var r = bridgeCall("state.get", params);
        if (!r.ok) {
            if (!bridgeIsDown(r)) { bridgeDrop(null); _bridge.problem = r.message; }
            return false;
        }
        if (_state && r.result.config && r.result.config.problem) {
            // 配置损坏期间沿用上一次正常的配置和列表，写入由桌面端拒绝
            var problem = r.result.config.problem;
            r.result.config = _state.config;
            r.result.config.problem = problem;
            r.result.projects = _state.projects;
        }
        _state = r.result;
        _stateFile = normalizeRootKey(fp);
        _bridge.rev = r.result.rev;
        return true;
    }

    function loadGlobalConfig() {
        var src = _state && _state.config ? _state.config : {};
        var cfg = emptyConfig();
        for (var k in cfg) {
            if (Object.prototype.hasOwnProperty.call(cfg, k) && typeof src[k] === "string" && src[k]) cfg[k] = src[k];
        }
        cfg.namingModeEngineering = normalizeNamingMode(cfg.namingModeEngineering);
        cfg.namingModeOutput = normalizeNamingMode(cfg.namingModeOutput);
        if (src.problem) cfg.problem = String(src.problem);
        return cfg;
    }

    function currentConfigSignature() {
        return serializeCompactJson(loadGlobalConfig());
    }

    function applyWrittenConfig(cfg, wasFresh) {
        if (_state && cfg) _state.config = cfg;
        // 写入前已有外部改动时保留旧签名，让面板随后刷新
        if (wasFresh) _appliedConfigSig = currentConfigSignature();
        return loadGlobalConfig();
    }

    function configWasFresh() {
        if (_appliedConfigSig === null) return true;
        return fetchState() && _appliedConfigSig === currentConfigSignature();
    }

    function patchGlobalConfig(patch) {
        var wasFresh = configWasFresh();
        return applyWrittenConfig(bridgeMust("config.patch", { defaultAuthor: String(patch.defaultAuthor || "") }).config, wasFresh);
    }

    function activateProject(projPath) {
        var wasFresh = configWasFresh();
        return applyWrittenConfig(bridgeMust("project.activate", { projectPath: projPath }).config, wasFresh);
    }

    function listManagedProjects() {
        var out = [];
        var list = _state && _state.projects ? _state.projects : [];
        for (var i = 0; i < list.length; i++) out.push({ name: list[i].name, path: list[i].path, prefix: list[i].prefix });
        return out;
    }

    /* 当前工程的识别结果；缓存对应别的文件时重新识别。 */
    function currentDetection() {
        var fp = getActiveAepFsPath();
        if (!fp || !_state) return null;
        var key = normalizeRootKey(fp);
        if (key !== _stateFile) {
            _bridge.lastFile = fp;
            var r = bridgeCall("project.resolve", { filePath: fp });
            if (!r.ok) return null;
            _state.current = r.result;
            _stateFile = key;
        }
        return _state.current || null;
    }

    function resolveCurrentProjectDetection() {
        var c = currentDetection();
        if (!c || !c.projectPath) return null;
        return { path: c.projectPath, physicalPath: c.physicalPath || c.projectPath, remapped: !!c.remapped, project: c.project };
    }

    function detectedProjectInfo(det) {
        var p = det.project || {};
        var name = p.name || storeBaseName(det.path);
        return { name: name, path: det.path, prefix: p.prefix || name };
    }

    function parseModuleFromCurrentAep() {
        var c = currentDetection();
        return c ? String(c.module || "") : "";
    }

    function parseAeVersionLabel() {
        var c = currentDetection();
        return c ? String(c.versionLabel || "已保存") : "已保存";
    }

    /* ---------- 工程列表与备注 ---------- */
    function scanAeFiles(projPath, cached) {
        var key = normalizeRootKey(projPath);
        if (cached && _filesCache.key === key) return _filesCache.files;
        var r = bridgeCall("files.list", { projectPath: projPath, kind: "AE" });
        if (r.ok) _filesCache = { key: key, files: r.result.files || [], problem: r.result.notesProblem || "" };
        else if (_filesCache.key !== key) _filesCache = { key: "", files: [], problem: "" };
        return _filesCache.files;
    }

    function notesProblemText(projPath) {
        if (!projPath || _filesCache.key !== normalizeRootKey(projPath)) return "";
        if (_filesCache.problem === "corrupt") return "【警告】备注文件损坏，已停止写入";
        if (_filesCache.problem) return "【警告】无法读取备注文件，已停止写入";
        return "";
    }

    function isRelInside(relPath) {
        var r = String(relPath || "");
        return !!r && !/^([A-Za-z]:|[\\\/])/.test(r);
    }

    /* 读取一条备注。strict 为真时读取失败抛错，否则按空处理。 */
    function fetchNote(projPath, relPath, strict) {
        if (!isRelInside(relPath)) return { star: "", note: "", updatedAt: "" };
        var r = bridgeCall("notes.get", { projectPath: projPath, relPath: relPath });
        if (r.ok) return r.result;
        if (strict) throw new Error(r.message);
        return { star: "", note: "", updatedAt: "" };
    }

    function appendLedgerEvents(projPath, events) {
        if (!projPath || !events || !events.length) return false;
        // 分批发送，单次请求不超过接口上限
        var ok = true, batch = [], weight = 0;
        for (var i = 0; i <= events.length; i++) {
            var ev = i < events.length ? events[i] : null;
            var w = ev ? (ev.framePack ? ev.framePack.rows.length : (ev.frames ? ev.frames.length * 300 : 0)) + 2000 : 0;
            if (batch.length && (!ev || batch.length >= 100 || weight + w > 800000)) {
                var r = bridgeCommit("ledger.append", { projectPath: projPath, events: batch });
                if (!(r.ok || r.queued)) ok = false;
                batch = []; weight = 0;
            }
            if (ev) { batch.push(ev); weight += w; }
        }
        return ok;
    }

    function pad2(n) {
        return (n < 10 ? "0" : "") + n;
    }

    function sanitizeName(s) {
        return trimStr(s).replace(/[\\\/:*?"<>|]/g, "_");
    }

    /* ---------- 命名双模式：简洁（默认）/ 标准（沿用规则模板） ---------- */
    function normalizeNamingMode(v) {
        return v === "standard" ? "standard" : "simple";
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

    function outputPathKey(p) {
        return normalizePath(p).replace(/\/+/g, "/").replace(/\/+$/, "").toLowerCase();
    }

    // 序列帧名 name_[####] 只取前面的部分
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

    // === 当前打开工程状态上报：桌面端以窗口标题识别为主，这里的上报只作补充 ===
    var _qnStatusActive = false;
    var _qnStatusGen = "";
    var _qnStatusGenSeq = 0;
    var _qnStatusReported = false;
    var _qnStatusLastPath = null;
    var _qnStatusLastAt = 0;
    var _qnStatusHeartbeatMs = 60000;
    var _qnStatusTickIntervalMs = 2000;
    var _qnStatusTickStaleMs = 10000;
    var _qnStatusTickBusy = false;
    var _qnStatusTickBusyAt = 0;
    var _qnStatusTickBusyStaleMs = 30000;
    var _qnStatusLastTickAt = 0;
    var _qnStatusEnsureLastAt = 0;
    // app.cancelTask 只接受数字 id，传字符串会静默中止调用函数；0 表示没有可取消的任务
    var _qnStatusTickTaskId = 0;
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
    var _qnRqLastPollAt = 0;

    function getStatusDir() {
        return getUserDataDir();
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

    // targetPath 非空上报已保存状态；unsavedInfo 存在上报未保存状态；两者都没有则清除。
    function writeEngineeringStatus(targetPath, unsavedInfo) {
        try {
            if (!targetPath && !unsavedInfo) {
                _qnStatusActiveDocId = "";
                _qnStatusActiveAtMs = 0;
                if (!_bridge.ep) return false;
                return !!bridgeCall("status.report", { clear: true }).ok;
            }
            var nowMs = (new Date()).getTime();
            var docId = unsavedInfo ? String(unsavedInfo.docId || "") : getStatusDocId(targetPath);
            // activeAtMs 只在活动文档真正切换（docId 变化）或首次激活时更新；心跳只刷新 updatedAtMs
            var statusDocKey = docId || ("path:" + normalizePath(unsavedInfo ? "" : targetPath).toLowerCase());
            if (!_qnStatusActiveAtMs || _qnStatusActiveDocId !== statusDocKey) {
                _qnStatusActiveDocId = statusDocKey;
                _qnStatusActiveAtMs = nowMs;
            }
            if (!_bridge.ep) return false;
            var info = unsavedInfo ? { path: unsavedInfo.projectPath, name: unsavedInfo.projectName } : getStatusProjectInfo();
            var params = {
                filePath: unsavedInfo ? "" : String(targetPath),
                unsaved: !!unsavedInfo,
                projectPath: String(info.path || ""),
                projectName: String(info.name || ""),
                docId: docId,
                activeAtMs: _qnStatusActiveAtMs,
                updatedAtMs: nowMs
            };
            if (unsavedInfo) params.title = String(unsavedInfo.title || "无标题项目");
            return !!bridgeCall("status.report", params).ok;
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

    // 清空原生渲染队列跟踪状态（工程关闭/面板关闭时调用）；_qnRqScopeKey 为当前工程文档作用域标识
    function _qnRqReset() {
        _qnRqItems = {};
        _qnRqScope = null;
        _qnRqNeedsBaseline = false;
        _qnRqLastPollAt = 0;
    }

    function _qnRqCurrentScope() {
        try {
            return "doc:" + String(getStatusDocId(getActiveAepFsPath()) || "");
        } catch (eRqScope) {
            return "";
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

    // freshDone 序列识别：有渲染前快照时按差异挑选；没有快照时把全部帧交给桌面端，按台账历史基线挑选。
    function _qnRqMatchSequenceFresh(dirFull, baseName, baselineFiles, fallbackMinMtime, scanCache) {
        try {
            var scan = _qnRqScanTemplateHits(dirFull, baseName, scanCache);
            if (!scan || !scan.hits || !scan.hits.length) return null;
            var picked = [];
            for (var i = 0; i < scan.hits.length; i++) {
                var h = scan.hits[i];
                if (baselineFiles) {
                    var old = null;
                    if (Object.prototype.hasOwnProperty.call(baselineFiles, h.name)) old = baselineFiles[h.name];
                    if (old &&
                        Math.round(Number(old.mtimeMs) || 0) === h.mtimeMs &&
                        Math.floor(Number(old.size) || 0) === h.size) continue;
                }
                picked.push(h);
            }
            if (!picked.length) return null;
            var info = _qnRqSequenceInfoFromHits(scan, picked, dirFull);
            if (info && !baselineFiles) {
                var k;
                if (picked.length <= 1000) {
                    info.frames = [];
                    for (k = 0; k < picked.length; k++) info.frames.push([picked[k].name, picked[k].size, picked[k].mtimeMs]);
                } else {
                    var rows = [], t0 = picked[0].mtimeMs, preLen = info.prefix.length, cutEnd = info.suffix.length;
                    for (k = 0; k < picked.length; k++) {
                        var fn = picked[k].name;
                        rows.push(fn.substring(preLen, fn.length - cutEnd) + "," + picked[k].size + "," + (picked[k].mtimeMs - t0));
                    }
                    info.framePack = { pre: info.prefix, suf: info.suffix, t0: t0, rows: rows.join(";") };
                }
                info.fallbackMinMtime = fallbackMinMtime;
            }
            return info;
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
            return {
                at: ledgerNowMs(),
                projectPath: pinfo.path || "",
                projectName: pinfo.name || "",
                docId: docId || "",
                unsaved: !fp,
                filePath: fp || ""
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
            // 两次检查间隔较长（定时器停摆）时，把判断范围放宽到上一次检查
            var sinceAt = Number(rec.sinceAt) || 0;
            var sigSet = {};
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
                    var info = null;
                    if (tpl) {
                        if (tpl.prefix) {
                            var dirFull = _qnRqDirName(fullPath);
                            if (!freshDone) {
                                info = _qnRqMatchSequence(dirFull, baseName, startedAt, _qnRqToleranceMs, scanCache);
                            } else {
                                var baseFiles = (baselineEntry && baselineEntry.kind === "template") ? baselineEntry.files : null;
                                var seqMin = doneAt - _qnRqFreshUnseenWindowMs;
                                if (sinceAt > 0 && sinceAt < seqMin) seqMin = sinceAt;
                                info = _qnRqMatchSequenceFresh(dirFull, baseName, baseFiles, seqMin, scanCache);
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
                                } else if (mt >= ledgerNowMs() - _qnRqRerenderFallbackMs || (sinceAt > 0 && mt >= sinceAt)) {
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
                        produced: produced
                    };
                    if (ctx.filePath) ev.sourcePath = ctx.filePath;
                    if (info && (info.frames || info.framePack)) {
                        if (info.frames) ev.frames = info.frames; else ev.framePack = info.framePack;
                        ev.fallbackMinMtime = info.fallbackMinMtime;
                    }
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
            var pollAt = ledgerNowMs();
            var sinceAt = (!baselinePass && _qnRqLastPollAt > 0 && pollAt - _qnRqLastPollAt > 10000) ? _qnRqLastPollAt - _qnRqToleranceMs : 0;
            _qnRqLastPollAt = pollAt;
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
                            rec.sinceAt = sinceAt;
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

    // === 周期任务：一个重复任务，加上面板事件和用户操作触发的补查 ===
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

    function _qnStatusCancelTaskId(id) {
        try {
            if (typeof id !== "number" || !isFinite(id) || id <= 0) return false;
            if (!app || typeof app.cancelTask !== "function") return false;
            app.cancelTask(id);
            _qnStatusDebugLog("cancel", "id=" + id);
            return true;
        } catch (eCancelId) { return false; }
    }

    function _qnStatusOwnsRegistry() {
        try {
            var reg = $.global.__pstQnStatusTimerRegistry;
            return !reg || reg.gen === _qnStatusGen;
        } catch (eOwn) { return true; }
    }

    function _qnStatusMountTick(why) {
        _qnStatusCancelTaskId(_qnStatusTickTaskId);
        _qnStatusTickTaskId = 0;
        _qnStatusGenSeq += 1;
        _qnStatusGen = "g" + _qnStatusNowMs().toString(36) + "-" + _qnStatusGenSeq + "-" + getStatusInstanceId();
        _qnStatusLastTickAt = _qnStatusNowMs();
        try {
            $.global.__pstQnStatusTick = _qnStatusTick;
            if (_qnStatusHasScheduleFn()) {
                var code = 'try{if(typeof $.global.__pstQnStatusTick==="function")$.global.__pstQnStatusTick("' + _qnStatusGen + '");}catch(e){}';
                var id = app.scheduleTask(code, _qnStatusTickIntervalMs, true);
                if (typeof id === "number" && isFinite(id) && id > 0) _qnStatusTickTaskId = id;
            }
        } catch (eMount) { _qnStatusDebugLog("schedule", "err=" + _qnStatusErrText(eMount)); }
        try { $.global.__pstQnStatusTimerRegistry = { gen: _qnStatusGen, tickId: _qnStatusTickTaskId }; } catch (eReg) {}
        _qnStatusDebugLog("schedule", "kind=tick-repeat:" + why + " delayMs=" + _qnStatusTickIntervalMs + " id=" + _qnStatusTickTaskId);
    }

    function _qnStatusRunChecks() {
        var now = _qnStatusNowMs();
        if (!_qnStatusActive || _qnStatusBusyFresh(now)) return;
        _qnStatusTickBusy = true;
        _qnStatusTickBusyAt = now;
        try {
            try { if (typeof _qnConfigCheck === "function") _qnConfigCheck(); } catch (eCfgTick) { _qnStatusDebugLog("tick", "configCheck-err=" + _qnStatusErrText(eCfgTick)); }
            try { if (typeof _qnDocCheck === "function") _qnDocCheck(); } catch (eDocTick) { _qnStatusDebugLog("tick", "docCheck-err=" + _qnStatusErrText(eDocTick)); }
            if (!_qnStatusActive) return;
            try { reportCurrentEngineering(false); } catch (eReportTick) {}
            try { _qnPollRenderQueue(); } catch (eRqPoll) {}
        } finally {
            _qnStatusTickBusy = false;
            _qnStatusTickBusyAt = 0;
        }
    }

    function _qnStatusTick(gen) {
        if (!_qnStatusActive || gen !== _qnStatusGen) return;
        if (_qnStatusBusyFresh()) return;
        _qnStatusDebugLog("tick", "enter gen=" + gen);
        _qnStatusRunChecks();
        _qnStatusLastTickAt = _qnStatusNowMs();
        _qnStatusDebugLog("tick", "exit gen=" + gen);
    }

    function _qnStatusTickStalled(now) {
        return _qnStatusActive && (now - _qnStatusLastTickAt) > _qnStatusTickStaleMs && _qnStatusOwnsRegistry();
    }

    // 面板事件：周期任务停摆时补跑一轮并重新挂上
    function _qnStatusEnsureThrottled(reason) {
        try {
            var now = _qnStatusNowMs();
            if (!_qnStatusActive || _qnStatusBusyFresh(now)) return false;
            if (_qnStatusEnsureLastAt && now - _qnStatusEnsureLastAt < 1000) return false;
            _qnStatusEnsureLastAt = now;
            var stalled = _qnStatusTickStalled(now);
            _qnStatusDebugLog("ensure", "reason=" + reason + " stalled=" + (stalled ? 1 : 0));
            if (!stalled) return false;
            _qnStatusMountTick(reason);
            _qnStatusRunChecks();
            return true;
        } catch (eEnsure) { return false; }
    }

    // 用户操作和提交时补查渲染队列
    function _qnStatusCatchUp(reason) {
        try {
            if (!_qnStatusActive || _qnStatusBusyFresh()) return;
            if (_qnStatusTickStalled(_qnStatusNowMs())) _qnStatusMountTick(reason);
            _qnPollRenderQueue();
        } catch (eCatchUp) {}
    }

    function startEngineeringStatus() {
        try {
            var oldReg = $.global.__pstQnStatusTimerRegistry;
            if (oldReg && oldReg.gen !== _qnStatusGen) _qnStatusCancelTaskId(oldReg.tickId);
        } catch (eOldReg) {}
        _qnStatusActive = true;
        _qnStatusReported = false;
        _qnStatusTickBusy = false;
        _qnStatusTickBusyAt = 0;
        _qnStatusReportFailed = false;
        _qnStatusReportFailedAt = 0;
        _qnLastReportOk = true;
        _qnStatusEnsureLastAt = 0;
        _qnDocResetPendingState();
        _qnStatusMountTick("start");
        _qnStatusDebugLog("start", "instanceId=" + getStatusInstanceId() + " gen=" + _qnStatusGen +
            " appVersion=" + _qnStatusAppVersion() + " projectPath=" + getActiveAepFsPath() +
            " scheduleTask=" + (_qnStatusHasScheduleFn() ? 1 : 0));
        try { reportCurrentEngineering(true); } catch (eFirstReport) {}
        // 记下起点：周期任务一次都没跑过时，补查也能认出这之后完成的渲染
        try {
            if (_qnRqScope === null && _qnHasOpenProject()) {
                _qnRqScope = _qnRqCurrentScope() || null;
                _qnRqLastPollAt = ledgerNowMs();
            }
        } catch (eRqSeed) {}
    }

    function stopEngineeringStatus(clearFile) {
        _qnStatusDebugLog("stop", "gen=" + _qnStatusGen + " clearFile=" + (clearFile ? 1 : 0));
        if (_qnStatusGen && _qnStatusOwnsRegistry()) {
            try { $.global.__pstQnStatusTimerRegistry = null; } catch (eClearReg) {}
        }
        _qnStatusActive = false;
        _qnStatusGen = "";
        _qnStatusReported = false;
        _qnStatusLastPath = null;
        _qnStatusLastAt = 0;
        _qnStatusTickBusy = false;
        _qnStatusTickBusyAt = 0;
        _qnStatusLastTickAt = 0;
        _qnStatusReportFailed = false;
        _qnStatusReportFailedAt = 0;
        _qnDocResetPendingState();
        _qnStatusCancelTaskId(_qnStatusTickTaskId);
        _qnStatusTickTaskId = 0;
        _qnResetStatusDocIdentity();
        _qnRqReset();
        if (clearFile) {
            try { writeEngineeringStatus(""); } catch (eClearStatus) {}
        }
    }

    function isPathInsideDir(childPath, parentDir) {
        var c = normalizePath(childPath || "").replace(/\/+$/, "").toLowerCase();
        var p = normalizePath(parentDir || "").replace(/\/+$/, "").toLowerCase();
        if (!c || !p) return false;
        return c === p || c.indexOf(p + "/") === 0;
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
        // 这样写入新根项目的备注 key 与新根目录结构一致，不会写成旧根绝对路径的孤立条目。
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

        function refreshListUI(keepRel, useCache) {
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
            var allRows = scanAeFiles(p.path, useCache === true);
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

        // 向桌面端读取某工程最新的标记与备注
        function readDiskNoteForRel(projPath, relPath, strict) {
            var n = fetchNote(projPath, relPath, strict);
            return { star: normalizeStar(n.star), note: trimStr(n.note || "") };
        }

        function noteConflictText(subject, fields, disk) {
            var starC = false, noteC = false;
            for (var i = 0; i < fields.length; i++) {
                if (fields[i] === "star") starC = true;
                if (fields[i] === "note") noteC = true;
            }
            var lines = [];
            if (starC) lines.push("标记：" + starDisplayLabel(disk.star));
            if (noteC) lines.push("备注：" + (disk.note || "（空）"));
            return subject + "的" + ((starC && noteC) ? "标记和备注" : (starC ? "标记" : "备注")) + "刚在其他软件里更新过。\n\n磁盘上的最新内容：\n" + lines.join("\n") +
                "\n\n点“确定”：用面板里的内容覆盖最新内容。\n点“取消”：放弃面板里的改动，载入最新内容。";
        }

        // 只提交用户改过的字段；冲突时确认后强制覆盖。返回 false 表示用户放弃。
        function writeNoteChecked(projPath, relPath, subject, baseStar, baseNote, uiStar, uiNote) {
            var params = { projectPath: projPath, relPath: relPath };
            if (uiStar !== baseStar) { params.star = uiStar; params.baseStar = baseStar; }
            if (uiNote !== baseNote) { params.note = uiNote; params.baseNote = baseNote; }
            var r = bridgeCall("notes.set", params);
            if (r.ok) return true;
            if (r.code !== "CONFLICT" || !r.data) throw new Error(r.message);
            var disk = { star: normalizeStar(r.data.star), note: trimStr(r.data.note || "") };
            var ow = false;
            try { ow = confirm(noteConflictText(subject, r.data.fields || [], disk)); } catch (eOw) { ow = false; }
            if (!ow) return false;
            params.force = true;
            bridgeMust("notes.set", params);
            return true;
        }

        function setCurNoteFields(starVal, noteVal) {
            ddCurStar.selection = starToIdx(normalizeStar(starVal));
            etCurNote.text = noteVal || "";
        }

        // 存工程/输出前重读当前工程备注：干净字段更新为最新内容，用户输入保留不打断动作。
        function syncCurrentNoteBeforeAction(p, relPath) {
            var targetKey = noteActionKey(p.path, relPath);
            var disk = readDiskNoteForRel(p.path, relPath, true);
            var uiStar = normalizeStar(idxToStar(ddCurStar.selection ? ddCurStar.selection.index : 0));
            var uiNote = trimStr(etCurNote.text);
            var baseStar = normalizeStar(currentLoadedStar);
            var baseNote = trimStr(currentLoadedNote);
            var noteDirty = (uiNote !== baseNote);
            var starDirty = (uiStar !== baseStar);
            if (currentLoadedKey !== targetKey) {
                if (!noteDirty && !starDirty) {
                    setCurNoteFields(disk.star, disk.note);
                    noteBaseline(targetKey, disk.star, disk.note);
                }
                return;
            }
            if (!starDirty) {
                if (disk.star !== uiStar) ddCurStar.selection = starToIdx(disk.star);
                currentLoadedStar = disk.star;
            }
            if (!noteDirty) {
                if (disk.note !== uiNote) etCurNote.text = disk.note;
                currentLoadedNote = disk.note;
            }
        }

        function saveCurrentNote(p, relPath) {
            var targetKey = noteActionKey(p.path, relPath);
            var uiStar = normalizeStar(idxToStar(ddCurStar.selection ? ddCurStar.selection.index : 0));
            var uiNote = trimStr(etCurNote.text);
            var baseStar = normalizeStar(currentLoadedStar);
            var baseNote = trimStr(currentLoadedNote);
            if (currentLoadedKey === targetKey) return writeNoteChecked(p.path, relPath, "当前工程", baseStar, baseNote, uiStar, uiNote);
            var disk = readDiskNoteForRel(p.path, relPath, true);
            if (uiNote === baseNote && uiStar === baseStar) {
                bridgeMust("notes.set", { projectPath: p.path, relPath: relPath });
                return true;
            }
            var switchMsg = "当前 AE 工程或所属项目已经切换，面板里的备注/标记还没有保存。\n\n磁盘上当前工程的最新内容：\n标记：" + starDisplayLabel(disk.star) + "\n备注：" + (disk.note || "（空）") +
                "\n\n点“确定”：把面板里的内容保存到当前工程（覆盖最新内容）。\n点“取消”：放弃面板里的改动，改为载入最新内容。";
            var switchOw = false;
            try { switchOw = confirm(switchMsg); } catch (eSwitch) { switchOw = false; }
            if (!switchOw) return false;
            bridgeMust("notes.set", { projectPath: p.path, relPath: relPath, star: uiStar, note: uiNote, force: true });
            return true;
        }

        function saveListNote(p, item, uiStar, uiNote) {
            var lb = getListBaseline(item);
            return writeNoteChecked(p.path, item.relPath, "这个工程", normalizeStar(lb.star || ""), trimStr(lb.note || ""), uiStar, uiNote);
        }

        function refreshBookmarksUI() {
            var p = getSelectedProject();
            if (!p || !app.project || !app.project.file) {
                ddCurStar.selection = 0;
                etCurNote.text = "";
                noteBaseline("", "", "");
                return;
            }
            var curRelRaw = getCurrentAepRelInProject(p.path);
            var curRel = curRelRaw.toLowerCase();
            var curMatch = fetchNote(p.path, curRelRaw, false);
            if (!curMatch.star && !curMatch.note) curMatch = null;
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

        var offlineShown = false;

        function showOffline() {
            offlineShown = true;
            var msg = _bridge.problem || BRIDGE_OFFLINE_TEXT;
            btnRefresh.text = "重试";
            txtProjBadge.text = msg;
            setFeedback("error", "【连接失败】" + msg + "\n请确认桌面端可以正常打开，然后点右上角「重试」。", null);
        }

        function showOnline() {
            if (!offlineShown) return;
            offlineShown = false;
            btnRefresh.text = "刷新";
            setFeedback("", "");
        }

        // 取最新状态；连不上时按需在后台启动桌面端
        function syncState(launch, manual) {
            var prevSel = getSelectedProject();
            var prevPath = (prevSel && prevSel.path) ? prevSel.path : "";
            var ok = bridgeConnect(false) && fetchState(prevPath);
            if (!ok && launch && _bridge.problem !== BRIDGE_UPGRADE_TEXT) ok = bridgeConnect(true, manual) && fetchState(prevPath);
            if (!ok) { showOffline(); return false; }
            showOnline();
            outboxFlush();
            return true;
        }

        // 用户操作前确保连接可用
        function requireBridge() {
            if (_bridge.ep && !offlineShown) return true;
            if (!syncState(true)) { alert(_bridge.problem || BRIDGE_OFFLINE_TEXT); return false; }
            refreshState(true, true);
            return true;
        }

        function refreshIfConfigChanged() {
            if (_appliedConfigSig === null || currentConfigSignature() !== _appliedConfigSig) {
                // preserveEditor=true：仅配置变化触发的刷新保留未保存的备注/星标编辑（真正切文档/项目仍重置）
                refreshState(true, true);
                return true;
            }
            return false;
        }

        // 任何操作前都重新取一次最新状态
        function ensureConfigFresh(deferCatchUp) {
            try {
                if (!requireBridge()) return false;
                if (!syncState(true)) return false;
                var changed = refreshIfConfigChanged();
                if (!deferCatchUp) _qnStatusCatchUp("action");
                return changed;
            } catch (eFreshCfg) { return false; }
        }

        function pollChanges() {
            var now = bridgeNow();
            if (_bridge.pollAt && now >= _bridge.pollAt && now - _bridge.pollAt < _bridge.pollGap) return;
            _bridge.pollAt = now;
            var ok = false;
            if (!_bridge.ep || offlineShown || _bridge.rev === null) {
                ok = bridgeConnect(false) && fetchState();
                if (ok) { showOnline(); outboxFlush(); refreshState(true, true); }
            } else {
                var r = bridgeCall("changes.since", { rev: _bridge.rev });
                ok = r.ok;
                if (ok) {
                    var need = !!r.result.reset;
                    var list = r.result.changes || [];
                    for (var i = 0; i < list.length && !need; i++) {
                        var ty = list[i].type;
                        if (ty === "config" || ty === "active") need = true;
                    }
                    _bridge.rev = r.result.rev;
                    outboxFlush();
                    if (need) {
                        var sel = getSelectedProject();
                        ok = fetchState(sel ? sel.path : "");
                        if (ok) refreshIfConfigChanged();
                    }
                }
            }
            if (ok) _bridge.pollGap = BRIDGE_POLL_MS;
            else {
                _bridge.pollGap = Math.min(BRIDGE_POLL_MAX_MS, Math.max(BRIDGE_POLL_MS, _bridge.pollGap) * 2);
                if (_bridge.offline && !offlineShown) showOffline();
            }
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

        function refreshState(preserveEditor, fetched) {
            var wasOffline = offlineShown;
            // 离线期间切换工程：连接恢复后由 pollChanges 统一刷新，这里不绕过退避
            if (fetched !== true && preserveEditor === true && wasOffline) return;
            if (fetched !== true && !syncState(preserveEditor !== true)) return;
            if (wasOffline && _appliedConfigSig !== null) preserveEditor = true;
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
                    projects.push(detectedProjectInfo(detObj));
                }
            }
            ddProj.removeAll();
            ddProj.add("item", "（请选择项目...）");

            var lastPath = cfg.lastProjectPath || "";
            if (lastPath && !isPathInsideDir(lastPath, cfg.projectsRoot)) {
                // 仅本次会话内根目录切换过时，桌面端才给出新根下的对应项目
                lastPath = _state.mappedLastProject || "";
            }
            var targetPath = detectedPath || lastPath || "";
            var carriedOver = false;
            if (rootChanged && !detectedPath && !targetPath && prevSelPath) {
                // 根目录切换且桌面端清空了 lastProjectPath：沿用切换前选中项目在新根下的同名/同编号对应项目
                var remappedSel = _state.carriedProject || "";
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
            else if (cfg.problem) setBaseStatus("【警告】" + cfg.problem);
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
            try { _qnPanelDocKey = _qnCurrentDocSwitchKey(); } catch (eDocKeyRefresh) {}
            _qnStatusCatchUp("refresh");
        }

        // 动作前只读解析当前 AE 工程所属项目，不重建整个面板，避免点击保存/输出时界面被刷新打断。
        // 当前工程已归属某项目时以它为准并同步顶部下拉；未保存或不属于任何项目时沿用下拉里选的项目。
        // preserveNoteEdit：存备忘时保留用户刚输入的备注/标记；保存工程与输出时切项目后重新载入新项目备注，避免串项目。
        function resolveProjectForAction(preserveNoteEdit) {
            var resolved = syncProjectForAction(preserveNoteEdit);
            if (!offlineShown) _qnStatusCatchUp("action");
            return resolved;
        }

        function syncProjectForAction(preserveNoteEdit) {
            // 动作前先取最新状态：桌面端刚切换项目根目录时立即按新配置重建列表/识别项目
            ensureConfigFresh(true);
            if (offlineShown) return null;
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
                    projects.push(detectedProjectInfo(detObj));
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
            _qnStatusCatchUp("action");
            if (!lstFiles.selection || aeListRows.length === 0) return;
            var item = aeListRows[lstFiles.selection.index];
            if (!item) return;
            txtListSelInfo.text = "已选：" + item.fileName + (item.mtimeFull ? ("  (" + item.mtimeFull + ")") : "");
            ddListStar.selection = starToIdx(item.star);
            etListNote.text = item.note || "";
            setListBaseline(item, item.star, item.note);
        };

        etSearch.onChanging = function () { refreshListUI("", true); };
        ddFilter.onChange = function () { _qnStatusCatchUp("action"); refreshListUI("", true); };
        chkFullName.onClick = function () { _qnStatusCatchUp("action"); refreshListUI("", true); };

        btnSaveListNote.onClick = function () {
            if (!requireBridge()) return;
            ensureConfigFresh();
            if (offlineShown) return;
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
                if (!saveListNote(p, item, sVal, nVal)) {
                    refreshBookmarksUI();
                    refreshListUI(item.relPath);
                    setStatus("已载入别处的最新标记与备注，未覆盖");
                    return;
                }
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
            if (!requireBridge()) return;
            ensureConfigFresh();
            if (offlineShown) return;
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
            _qnStatusCatchUp("action");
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
            _qnStatusCatchUp("action");
            var fn = (app.project && app.project.file) ? safeDecodeUri(app.project.file.name) : "当前工程";
            openNotePopupDialog("编辑备注 - " + fn, etCurNote.text, function (newTxt) {
                etCurNote.text = newTxt;
                if (getSelectedProject() && app.project && app.project.file) {
                    btnSaveCurNote.onClick();
                }
            });
        };

        btnSaveCurNote.onClick = function () {
            if (!requireBridge()) return;
            var p = resolveProjectForAction(true);
            if (offlineShown) return;
            if (!p || !app.project || !app.project.file) {
                alert("请先保存当前 AE 工程，再保存备忘。");
                return;
            }
            var rel = getCurrentAepRelInProject(p.path);
            try {
                if (!saveCurrentNote(p, rel)) {
                    refreshBookmarksUI();
                    refreshListUI(rel);
                    setStatus("已载入别处的最新内容，未覆盖");
                    return;
                }
                refreshBookmarksUI();
                refreshListUI(rel);
                setStatus("已存备忘：" + safeDecodeUri(app.project.file.name));
                try { reportCurrentEngineering(true); } catch (eStatusCur) {}
            } catch (e) {
                alert(e.message);
            }
        };

        function openDesktopTool() {
            _qnStatusCatchUp("action");
            if (!requireBridge()) return;
            var r = bridgeCall("app.open", {});
            if (!r.ok) {
                if (bridgeIsDown(r)) showOffline();
                alert(r.message);
            }
        }

        btnSetGlobal.onClick = function () {
            if (!requireBridge()) return;
            ensureConfigFresh();
            if (offlineShown) return;
            var p = getSelectedProject();
            if (!p) {
                alert("请先在顶部下拉框选择一个项目。");
                return;
            }
            try {
                activateProject(p.path);
                txtProjBadge.text = "来源：已设为全局激活项目";
                setStatus("已将【" + p.name + "】设为全局激活项目");
            } catch (e) {
                alert(e.message);
            }
        };

        btnOpenDesktop.onClick = openDesktopTool;
        btnTopNewProj.onClick = openDesktopTool;

        ddProj.onChange = function () {
            _qnStatusCatchUp("action");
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

        btnRefresh.onClick = function () {
            if (offlineShown) {
                if (syncState(true, true)) refreshState(true, true);
                return;
            }
            refreshState();
        };

        btnSaveAuthor.onClick = function () {
            _qnStatusCatchUp("action");
            if (!requireBridge()) return;
            try {
                var cfg = patchGlobalConfig({ defaultAuthor: trimStr(etAuthor.text) });
                setStatus("已保存默认署名：" + cfg.defaultAuthor);
            } catch (e) {
                alert(e.message);
            }
        };

        btnDetectMod.onClick = function () {
            _qnStatusCatchUp("action");
            if (!requireBridge()) return;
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
            _qnStatusCatchUp("action");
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

        var heldPlan = null; // 本次操作占用的命名计划

        function releasePlan() {
            var held = heldPlan;
            heldPlan = null;
            if (held && held.planId && _bridge.ep) bridgeCall("plan.cancel", { planId: held.planId });
        }

        function requestPlan(method, params, hold) {
            if (hold) { if (heldPlan) params.replacePlanId = heldPlan.planId; }
            else params.preview = true;
            var plan = bridgeMust(method, params);
            if (hold) heldPlan = plan;
            return plan;
        }

        function planAep(projPath, mode, prefix, mod, author, hold) {
            return requestPlan("save.plan", { projectPath: projPath, mode: mode, prefix: prefix, content: mod, author: author }, hold);
        }

        function commitPlan(method, params) {
            params.planId = heldPlan.planId;
            heldPlan = null;
            var r = bridgeCommit(method, params);
            _qnStatusCatchUp("commit");
            return r;
        }

        function commitFailText(r) {
            return r.queued ? "记录暂未同步到项目规范助手，连接恢复后会自动补发" : ("记录未能同步到项目规范助手：" + r.message);
        }

        function updateNamePreview() {
            var p = getSelectedProject();
            if (!p) { txtNamePreview.text = ""; return; }
            var prefix = sanitizeName(etPrefix.text) || "项目";
            var mod = sanitizeName(etModule.text) || "主合成";
            var author = sanitizeName(etAuthor.text) || "未署名";
            try {
                var major = planAep(p.path, "major", prefix, mod, author, false);
                if (major.namingMode === "simple") {
                    txtNamePreview.text = "下次保存（简洁命名）：" + major.fileName + "\n测试草稿：" + planAep(p.path, "draft", prefix, mod, author, false).fileName;
                } else {
                    txtNamePreview.text = "下次正式版：" + major.fileName + "\n下次小版：" + planAep(p.path, "minor", prefix, mod, author, false).fileName;
                }
            } catch (ePrev) {
                txtNamePreview.text = _bridge.offline ? "" : ("预览生成失败：" + storeErrText(ePrev));
            }
        }

        // 输入停止 300ms 后才向桌面端请求预览
        var PREVIEW_DELAY_MS = 300;
        var previewJob = null, previewJobAt = 0, previewArmedAt = 0;
        var previewKey = "__pstPreview" + getStatusInstanceId().replace(/[^A-Za-z0-9]/g, "");

        function runPreviewJob() {
            var job = previewJob;
            previewJob = null;
            if (job) { try { job(); } catch (eJob) {} }
        }

        function armPreview(ms) {
            try {
                $.global[previewKey] = function () {
                    previewArmedAt = 0;
                    if (!previewJob) return;
                    var left = PREVIEW_DELAY_MS - (bridgeNow() - previewJobAt);
                    if (left > 20 && left <= PREVIEW_DELAY_MS && armPreview(left)) return;
                    runPreviewJob();
                };
                var id = app.scheduleTask('try{if($.global["' + previewKey + '"])$.global["' + previewKey + '"]();}catch(e){}', ms, false);
                if (id === false || id === null) return false;
                previewArmedAt = bridgeNow();
                return true;
            } catch (eArm) { return false; }
        }

        function deferPreview(job) {
            previewJob = job;
            previewJobAt = bridgeNow();
            // 无法延时就等失去焦点或确认时再计算
            if (!previewArmedAt || previewJobAt - previewArmedAt > 2000) armPreview(PREVIEW_DELAY_MS);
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
            etName.onChanging = function () {
                if (!dialogClosed) deferPreview(function () { if (!dialogClosed) refresh(); });
            };
            etName.onChange = function () {
                if (dialogClosed) return;
                previewJob = null;
                refresh();
            };
            btnOk.onClick = function () {
                // 防双击：第一次点击后立即锁住，避免重复计算/重复触发
                if (dialogClosed) return;
                dialogClosed = true;
                try { btnOk.enabled = false; } catch (eBtnOk) {}
                try {
                    previewJob = null;
                    var info = computeInfo(etName.text, true);
                    out.ok = true;
                    out.name = info.name;
                    out.targetPath = info.targetPath;
                    // RC26：补全返回字段（输出渲染路径需要 rawDir / fileName）
                    out.rawDir = info.rawDir;
                    out.fileName = info.fileName;
                    out.dir = info.dir;
                    out.exists = info.exists;
                    out.plan = info.plan;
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
            try { dlg.show(); } finally { dialogClosed = true; previewJob = null; }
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
                if (!confirmOverwrite(t.path, typeof extraLine === "function" ? extraLine(t) : extraLine)) return null;
                var again = compute();
                if (outputPathKey(again.path) === outputPathKey(t.path) && targetSignature(again.path) === sig) return again;
            }
            throw new Error("目标文件一直在变化，请稍后重试");
        }

        function backupAepBeforeOverwrite(backupDir, fullPath) {
            var src = new File(fullPath);
            var dir = normalizePath(backupDir);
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
            if (!actionBusy && !requireBridge()) return;
            if (actionBusy) {
                setFeedback("info", "【保存工程】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板");
                return;
            }
            setActionBusy(true);
            try {
                var p = resolveProjectForAction();
                if (offlineShown) return;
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
                    var predictedName = "（按当前命名规则生成的新版本）";
                    try {
                        predictedName = planAep(p.path, mode, prefix, sanitizeName(trimStr(etModule.text)) || "主合成", author, false).fileName;
                    } catch (ePred) {}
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
                var chosen = promptNameDialog("保存工程 · " + modeLbl, "工程名：", trimStr(etModule.text) || "主合成", hint, function (nm, hold) {
                    var plan = planAep(p.path, mode, prefix, sanitizeName(nm) || "主合成", author, hold === true);
                    return { name: plan.content, targetPath: plan.fullPath, fileName: plan.fileName, dir: toWinSlash(plan.dir), exists: !!plan.exists, plan: plan };
                }, "保存");
                if (!chosen) {
                    setFeedback("info", "【已取消】未保存工程");
                    return;
                }

                setFieldModuleNoEvent(chosen.name);
                moduleDirty = true;
                autoModuleText = etModule.text;
                var firstPlan = chosen.plan;
                var decided = resolveOverwrite(function () {
                    var plan = firstPlan || planAep(p.path, mode, prefix, chosen.name, author, true);
                    firstPlan = null;
                    return { path: plan.fullPath, taken: !!plan.exists || (new File(plan.fullPath)).exists, plan: plan };
                }, function (tg) { return "覆盖前会把原工程备份到：\n" + toWinSlash(tg.plan.backupDir); });
                if (!decided) {
                    setFeedback("info", "【已取消】未覆盖已有工程");
                    return;
                }
                var targetPath = decided.path;
                var saveDir = new Folder(decided.plan.dir);
                if (!saveDir.exists) saveDir.create();
                if (decided.taken) {
                    try {
                        backupAepBeforeOverwrite(decided.plan.backupDir, targetPath);
                    } catch (eBackup) {
                        setFeedback("error", "【保存失败】备份失败，未覆盖原工程\n" + storeErrText(eBackup));
                        alert("备份失败，已取消保存：\n" + storeErrText(eBackup));
                        return;
                    }
                }
                var outFile = new File(targetPath);
                var chosenFileName = safeDecodeUri(outFile.name);
                var dirLabel = formatDirLabelForProject(p.path, outFile.fsName, false);

                var sourcePath = getActiveAepFsPath();
                if (sourcePath) {
                    try { syncCurrentNoteBeforeAction(p, getCurrentAepRelInProject(p.path)); } catch (eSyncAep) {}
                }
                var starToSet = idxToStar(ddCurStar.selection ? ddCurStar.selection.index : 0);
                var noteStr = trimStr(etCurNote.text);
                if (noteStr === trimStr(currentLoadedNote)) noteStr = "";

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
                lastSyncedAepPath = normalizePath(outFile.fsName).toLowerCase();
                try { lastSyncedDocKey = currentDocIdentityKey(); } catch (eSavedDocKey) {}
                var savedDocKey = lastSyncedAepPath;
                var commitArgs = { savedPath: outFile.fsName, docId: getStatusDocId(getActiveAepFsPath() || outFile.fsName), star: starToSet, note: noteStr };
                if (sourcePath) commitArgs.sourcePath = sourcePath;
                var committed = commitPlan("save.commit", commitArgs);
                if (committed.ok && committed.result.current && _state) {
                    _state.current = committed.result.current;
                    _stateFile = normalizeRootKey(outFile.fsName);
                    _bridge.lastFile = outFile.fsName;
                }
                try { reportCurrentEngineering(true); } catch (eStatusSaveAep2) {}
                try { _qnPanelDocKey = _qnCurrentDocSwitchKey(); } catch (eDocKeySave) {}
                txtProjBadge.text = "来源：本工程所属项目（已识别）";

                var newRel = getRelPathInProject(p.path, outFile.fsName);
                var noteSaveError = committed.ok ? String(committed.result.noteError || "") : "";

                refreshBookmarksUI();
                if (noteSaveError || !committed.ok) setCurNoteFields(starToSet, noteStr);
                refreshListUI(newRel);
                updateNamePreview();
                refreshCurrentDocBadge();
                var savedAt = new Date().getTime();
                setFeedback("success", "【已保存工程 · " + modeLbl + "】" + chosenFileName + "\n目录：" + (dirLabel || "（未知目录）") + " · " + getDateTimeSecStr(), savedDocKey);
                if (!committed.ok) setFeedback("warn", "【警告】工程已保存，" + commitFailText(committed) + "\n" + chosenFileName, savedDocKey);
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
                releasePlan();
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
            deferPreview(updateNamePreview);
        }

        function flushPreview() {
            previewJob = null;
            updateNamePreview();
        }

        function markRenderEditedFromUser() {
            if (suppressFieldEvents) return;
            renderDirty = true;
            if (chkAutoGrab.value) chkAutoGrab.value = false;
        }

        etModule.onChanging = markModuleEdited;
        etModule.onChange = function () {
            if (suppressFieldEvents) return;
            moduleDirty = true;
            flushPreview();
        };
        etRenderName.onChanging = markRenderEditedFromUser;
        etRenderName.onChange = markRenderEditedFromUser;
        chkAutoGrab.onClick = function () {
            _qnStatusCatchUp("action");
            if (chkAutoGrab.value) {
                renderDirty = false;
                if (app.project && app.project.activeItem instanceof CompItem) {
                    setAutoRender(app.project.activeItem.name);
                } else {
                    autoRenderText = etRenderName.text;
                }
            }
        };
        etPrefix.onChanging = etAuthor.onChanging = function () { deferPreview(updateNamePreview); };
        etPrefix.onChange = etAuthor.onChange = flushPreview;

        function queueRender(mode) {
            if (!actionBusy && !requireBridge()) return;
            if (actionBusy) {
                setFeedback("info", "【输出】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板");
                return;
            }
            setActionBusy(true);
            try {
                var p = resolveProjectForAction();
                if (offlineShown) return;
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
                    try { syncCurrentNoteBeforeAction(p, getCurrentAepRelInProject(p.path)); } catch (eSyncRen) {}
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
                var rv = sanitizeName(etReviewVer.text) || "V02";
                var outExt = "";
                var reservedOutputs = collectQueuedOutputs(null);

                function computeRenderInfo(nm, hold) {
                    var args = {
                        projectPath: p.path, action: mode, content: sanitizeName(nm), fallback: sanitizeName(comp.name),
                        prefix: prefix, author: author, reviewVersion: rv, resTag: resTag, reserved: reservedOutputs
                    };
                    if (outExt) args.ext = outExt;
                    var plan = requestPlan("output.plan", args, hold === true);
                    return {
                        name: plan.content, targetPath: plan.fullPath, rawDir: plan.dir, fileName: plan.fileName,
                        dir: toWinSlash(plan.dir), exists: !!plan.exists, plan: plan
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
                var plannedExt = fileName.match(/\.[^.]+$/) ? fileName.match(/\.[^.]+$/)[0] : ".mp4";
                outExt = defaultExt;
                var firstOut = (defaultExt === plannedExt) ? rInfo : null;
                var decidedOut = null;
                try {
                    decidedOut = resolveOverwrite(function () {
                        reservedOutputs = collectQueuedOutputs(rqItem);
                        var info = firstOut || computeRenderInfo(rInfo.name, true);
                        firstOut = null;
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
                if (heldPlan && outputPathKey(heldPlan.dir) !== outputPathKey(targetDir)) {
                    folderObj = new Folder(heldPlan.dir);
                    if (!folderObj.exists) folderObj.create();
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
                var renderDirLabel = formatDirLabelForProject(p.path, folderObj.fsName, true);
                if (setSuccess) {
                    var outArgs = { finalPath: decidedOut.path };
                    var outSource = getActiveAepFsPath();
                    if (outSource) outArgs.sourcePath = outSource;
                    var outCommitted = commitPlan("output.commit", outArgs);
                    setFeedback("success", "【已加入渲染队列】" + finalFileName + "\n目录：" + (renderDirLabel || "（未知目录）") + " · " + getDateTimeSecStr() + "（请核对格式后点渲染）");
                    if (!outCommitted.ok) setFeedback("warn", "【警告】已加入渲染队列，" + commitFailText(outCommitted) + "\n" + finalFileName);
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
                releasePlan();
                setActionBusy(false);
            }
        }

        btnRenDraft.onClick = function () { queueRender("ae_draft"); };
        btnRenHandoff.onClick = function () { queueRender("ae_handoff"); };
        btnRenFilmDraft.onClick = function () { queueRender("film_draft"); };
        btnRenReview.onClick = function () { queueRender("film_review"); };
        btnRenFinal.onClick = function () { queueRender("film_final"); };

        // 定时向桌面端查询变更：桌面端切换项目根目录后自动重建列表/识别新根项目
        _qnConfigCheck = function () {
            if (actionBusy) return;
            pollChanges();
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
                _qnStatusDebugLog("docCheck", "switch old=" + _qnPanelDocKey + " new=" + cur + " pending=" + (_qnDocSwitchPending ? 1 : 0));
                // 新切换：刷新/强制上报重新开始，清空旧键退避与次数，不被旧退避卡住
                _qnPanelDocKey = cur;
                _qnDocRefreshPending = true;
                _qnDocReportPending = true;
                _qnDocReportRetryAt = 0;
                _qnDocReportAttempts = 0;
                _qnDocSwitchPending = true;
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
        function _qnStatusPanelEventEnsure(reason) {
            if (actionBusy) return false;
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
            previewJob = null;
            try { $.global[previewKey] = null; } catch (ePrevOff) {}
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

