/*
 * ae_ui_smoke.js — 在没有 After Effects 的机器上跑一遍 buildUI，
 * 确认面板能建起来、按钮由 rules.json 决定。
 *
 * 用法：node tests/ae_ui_smoke.js <jsx 路径> <tool 根目录> <rules.json 路径>
 * 输出：一行 JSON，形如
 *   { "buttons": ["审片小样", ...], "saveEmpty": false, "preview": "...", "alerts": [] }
 *
 * 注意：这是 ScriptUI 的最小替身，只保证 buildUI 不抛异常、控件文本可读，
 * 不模拟像素布局。真正的视觉仍需在 AE 里看。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const os = require("os");

const JSX = process.argv[2];
const TOOL_ROOT = process.argv[3];

let lastWindow = null;

function mkItem(text, index) {
    return {
        type: "item",
        text: String(text == null ? "" : text),
        index: index,
        selected: false,
        subItems: [{ text: "" }, { text: "" }, { text: "" }, { text: "" }, { text: "" }, { text: "" }],
        children: []
    };
}

function mkCtrl(kind) {
    const c = {
        type: kind,
        text: "",
        value: "",
        visible: true,
        enabled: true,
        helpTip: "",
        children: [],
        items: [],
        subItems: [{ text: "" }],
        orientation: "",
        alignChildren: "",
        alignment: "",
        margins: 0,
        spacing: 0,
        preferredSize: { width: 0, height: 0 },
        minimumSize: { width: 0, height: 0 },
        maximumSize: { width: 0, height: 0 },
        size: { width: 0, height: 0 },
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        graphics: {
            newPen: () => ({}), newBrush: () => ({}), drawString: () => {},
            fillPath: () => {}, drawPath: () => {}, closePath: () => {},
            moveTo: () => {}, lineTo: () => {}, rectPath: () => {}, ellipsePath: () => {}
        },
        layout: { layout: () => {}, resize: () => {} },
        add: function (t, bounds, text) {
            const child = mkCtrl(t);
            if (text !== undefined && text !== null) child.text = String(text);
            this.children.push(child);
            return child;
        },
        remove: function (i) { this.children.splice(i, 1); },
        removeAll: function () { this.children = []; this.items = []; },
        addEventListener: () => {},
        center: () => {}, show: () => {}, close: () => {}, hide: () => {},
        notify: () => {}, update: () => {}
    };

    if (kind === "dropdownlist") {
        let sel = null;
        Object.defineProperty(c, "selection", {
            get: () => sel,
            set: (v) => {
                if (v === null || v === undefined) { sel = null; return; }
                if (typeof v === "number") { sel = c.items[v] || null; return; }
                sel = v;
            },
            configurable: true
        });
        const baseAdd = c.add;
        c.add = function (t, bounds, text) {
            if (t === "item") {
                const it = mkItem(text, c.items.length);
                c.items.push(it);
                c.children.push(it);
                return it;
            }
            return baseAdd.call(this, t, bounds, text);
        };
    }

    if (kind === "listbox") {
        let sel = null;
        Object.defineProperty(c, "selection", {
            get: () => sel,
            set: (v) => { sel = (typeof v === "number") ? (c.items[v] || null) : v; },
            configurable: true
        });
        const baseAdd = c.add;
        c.add = function (t, bounds, text) {
            if (t === "item") {
                const it = mkItem(text, c.items.length);
                c.items.push(it);
                c.children.push(it);
                return it;
            }
            return baseAdd.call(this, t, bounds, text);
        };
    }

    return c;
}

function Window(type, title) {
    const c = mkCtrl(type || "window");
    c.text = title || "";
    Object.setPrototypeOf(c, Window.prototype);
    lastWindow = c;
    return c;
}
Window.prototype = Object.create(Object.prototype);

function Panel() {}

function File(p) {
    this.fsName = String(p);
    this.name = path.basename(this.fsName);
    this.parent = new Folder(path.dirname(this.fsName));
    this.encoding = "";
    this._data = "";
    this.exists = false;
    try { this.exists = fs.statSync(this.fsName).isFile(); } catch (e) { this.exists = false; }
}
File.prototype.open = function (mode) {
    if (mode === "r") {
        try { this._data = fs.readFileSync(this.fsName, "utf8"); return true; } catch (e) { return false; }
    }
    return false;
};
File.prototype.read = function () { return this._data || ""; };
File.prototype.write = function () { return true; };
File.prototype.close = function () { return true; };
File.decode = (s) => decodeURI(String(s));
File.encode = (s) => encodeURI(String(s));

function Folder(p) {
    this.fsName = String(p);
    this.name = path.basename(this.fsName);
    this.exists = false;
    try { this.exists = fs.statSync(this.fsName).isDirectory(); } catch (e) { this.exists = false; }
}
Folder.prototype.getFiles = function () {
    if (!this.exists) return [];
    const self = this;
    let names = [];
    try { names = fs.readdirSync(self.fsName); } catch (e) { return []; }
    return names.map((fn) => {
        const full = path.join(self.fsName, fn);
        let st;
        try { st = fs.statSync(full); } catch (e) { return new File(full); }
        return st.isDirectory() ? new Folder(full) : new File(full);
    });
};
Folder.prototype.create = function () { return false; };
Folder.temp = new Folder(os.tmpdir());
Folder.userData = new Folder(os.tmpdir());
Folder.myDocuments = new Folder(os.tmpdir());
Folder.current = new Folder(process.cwd());

function CompItem() {}

const alerts = [];
const app = {
    version: "25.0",
    project: {
        file: null,
        numItems: 0,
        activeItem: null,
        item: () => null,
        renderQueue: {
            items: { add: () => ({ outputModule: () => ({ file: null, getSettings: () => ({}), setSettings: () => {}, applyTemplate: () => {} }) }) },
            showWindow: () => {}
        },
        save: () => {}
    },
    beginUndoGroup: () => {},
    endUndoGroup: () => {}
};

const dollar = {
    os: "Windows",
    version: "1.0",
    line: 0,
    level: 1,
    fileName: path.join(TOOL_ROOT, "ae", "项目规范助手.jsx"),
    getenv: (k) => {
        if (k === "PROJECT_SPEC_TOOL_ROOT") return TOOL_ROOT;
        if (k === "LOCALAPPDATA") return "";
        return "";
    }
};

const sandbox = {
    Window, Panel, File, Folder, CompItem, app,
    $: dollar,
    alert: (m) => alerts.push(String(m)),
    confirm: (m) => { alerts.push("[confirm] " + String(m)); return false; },
    prompt: () => null,
    localize: (s) => s,
    system: { callSystem: () => "" },
    WriteLn: () => {}
};

const src = fs.readFileSync(JSX, "utf8");
try {
    vm.runInNewContext(src, sandbox, { filename: "项目规范助手.jsx" });
} catch (e) {
    console.log(JSON.stringify({ buildError: String(e && e.stack ? e.stack : e), alerts }));
    process.exit(0);
}

if (!lastWindow) {
    console.log(JSON.stringify({ buildError: "buildUI never created a Window", alerts }));
    process.exit(0);
}

const buttons = [];
let saveEmptyVisible = false;
let savePreview = "";
let outInfo = "";
let saveInfo = "";
let saveTargetCount = 0;

function walk(node, parentVisible) {
    if (!node || !node.children) return;
    const selfVisible = parentVisible && node.visible !== false;
    for (const ch of node.children) {
        if (ch.type === "button" && ch.text && selfVisible) buttons.push(ch.text);
        if (ch.type === "dropdownlist" && ch.items && ch.items.length) {
            // 「存到」下拉是唯一一个带 ae 规则名字的
            const lower = ch.helpTip || "";
            if (lower.indexOf("多条 AE 工程规则") !== -1) saveTargetCount = ch.items.length;
        }
        if (ch.type === "statictext" && selfVisible) {
            if (ch.text && ch.text.indexOf("你的规范里没有「AE") === 0) {
                saveEmptyVisible = ch.visible !== false;
            }
            if (ch.text && ch.text.indexOf("→ ") === 0) savePreview = ch.text;
            if (ch.text && ch.text.indexOf("规范：") === 0) {
                if (saveInfo === "") saveInfo = ch.text; else outInfo = ch.text;
            }
        }
        walk(ch, selfVisible);
    }
}
walk(lastWindow, true);

console.log(JSON.stringify({
    buttons,
    saveEmptyVisible,
    savePreview,
    saveInfo,
    outInfo,
    saveTargetCount,
    alerts
}));
