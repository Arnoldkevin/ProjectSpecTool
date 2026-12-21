#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Stub/fake-host regression tests for C4D + Blender save-loop fixes.

No real C4D / Blender host is started. All temp files live under
PST_PLUGIN_TEST_TMP (or the OS temp dir), never in the repo.
Run: python app/scripts/run-plugin-python-stub.py
"""
import datetime
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
import time
import traceback
import types
from types import SimpleNamespace

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RULES_SRC = os.path.join(REPO_ROOT, "rules.json")
C4D_CORE = os.path.join(REPO_ROOT, "c4d", "c4d_spec_core.py")
BLENDER_CORE = os.path.join(REPO_ROOT, "blender", "blender_spec_core.py")
BLENDER_HELPER = os.path.join(REPO_ROOT, "blender", "project_spec_helper.py")

ENV_KEYS = ("APPDATA", "LOCALAPPDATA", "PROJECT_SPEC_TOOL_ROOT")
_SAVED_ENV = {k: os.environ.get(k) for k in ENV_KEYS}

BASE_TMP = os.environ.get("PST_PLUGIN_TEST_TMP") or tempfile.gettempdir()
os.makedirs(BASE_TMP, exist_ok=True)
RUN_TMP = tempfile.mkdtemp(prefix="pst-plugin-py-", dir=BASE_TMP)

TODAY = datetime.datetime.now().strftime("%Y%m%d")
RESULTS = []


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def read_json(path):
    with open(path, "r", encoding="utf-8-sig") as f:
        return json.load(f)


def make_project(root, name="P001_20261219_客户A_项目", prefix="KHXM"):
    proj = os.path.join(root, name)
    os.makedirs(proj, exist_ok=True)
    m = re.match(r"^(P\d+)(?:_|$)", name, flags=re.IGNORECASE)
    project_id = m.group(1).upper() if m else "P001"
    with open(os.path.join(proj, ".project_spec.json"), "w", encoding="utf-8") as f:
        json.dump({"projectId": project_id, "projectName": name, "filePrefix": prefix, "defaultAuthor": ""}, f, ensure_ascii=False)
    return proj


def write_bytes(path, data=b"fake-document"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return path


def make_tool_env(prefix):
    base = os.path.join(RUN_TMP, prefix)
    toolroot = os.path.join(base, "toolroot")
    projects_root = os.path.join(base, "projects")
    appdata = os.path.join(base, "appdata")
    local = os.path.join(base, "localappdata")
    for d in (toolroot, projects_root, appdata, local):
        os.makedirs(d, exist_ok=True)
    proj = make_project(projects_root)
    with open(os.path.join(toolroot, "config.json"), "w", encoding="utf-8") as f:
        json.dump({
            "projectsRoot": projects_root,
            "lastProjectPath": proj,
            "defaultAuthor": "张三",
            "defaultResolution": "1080p",
            # 既有标准命名回归用例显式使用标准模式；简洁/缺省/四组合由新增命名双模式用例覆盖。
            "namingModeEngineering": "standard",
            "namingModeOutput": "standard",
        }, f, ensure_ascii=False, indent=2)
    if os.path.isfile(RULES_SRC):
        shutil.copyfile(RULES_SRC, os.path.join(toolroot, "rules.json"))
    os.environ["APPDATA"] = appdata
    os.environ["LOCALAPPDATA"] = local
    os.environ["PROJECT_SPEC_TOOL_ROOT"] = toolroot
    return SimpleNamespace(base=base, toolroot=toolroot, projects_root=projects_root, proj=proj, appdata=appdata)



_MISSING = object()


def set_naming_config(env, eng=_MISSING, out=_MISSING):
    """改写临时工具目录 config.json 的工程/产出命名开关；_MISSING 表示删除该键（测试缺省）。"""
    cfg_path = os.path.join(env.toolroot, "config.json")
    with open(cfg_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if eng is _MISSING:
        data.pop("namingModeEngineering", None)
    else:
        data["namingModeEngineering"] = eng
    if out is _MISSING:
        data.pop("namingModeOutput", None)
    else:
        data["namingModeOutput"] = out
    data.pop("namingMode", None)
    with open(cfg_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


# ============================================================================
# 产出关联 / 台账 2A helpers
# ============================================================================
def make_raw_tool_env(prefix, proj_name, with_meta=False):
    """自建项目目录 + 工具目录（支持非标准项目/无 .project_spec.json 场景）。"""
    base = os.path.join(RUN_TMP, prefix)
    toolroot = os.path.join(base, "toolroot")
    projects_root = os.path.join(base, "projects")
    appdata = os.path.join(base, "appdata")
    local = os.path.join(base, "localappdata")
    for d in (toolroot, projects_root, appdata, local):
        os.makedirs(d, exist_ok=True)
    proj = os.path.join(projects_root, proj_name)
    os.makedirs(proj, exist_ok=True)
    if with_meta:
        with open(os.path.join(proj, ".project_spec.json"), "w", encoding="utf-8") as f:
            json.dump({"projectId": "P102", "projectName": proj_name, "filePrefix": "KHXM", "defaultAuthor": ""}, f, ensure_ascii=False)
    with open(os.path.join(toolroot, "config.json"), "w", encoding="utf-8") as f:
        json.dump({
            "projectsRoot": projects_root,
            "lastProjectPath": proj,
            "defaultAuthor": "张三",
            "defaultResolution": "1080p",
            "namingModeEngineering": "standard",
            "namingModeOutput": "standard",
        }, f, ensure_ascii=False, indent=2)
    if os.path.isfile(RULES_SRC):
        shutil.copyfile(RULES_SRC, os.path.join(toolroot, "rules.json"))
    os.environ["APPDATA"] = appdata
    os.environ["LOCALAPPDATA"] = local
    os.environ["PROJECT_SPEC_TOOL_ROOT"] = toolroot
    return SimpleNamespace(base=base, toolroot=toolroot, projects_root=projects_root, proj=proj, appdata=appdata)


def ledger_of(proj):
    path = os.path.join(proj, ".project_ledger.ndjson")
    if not os.path.exists(path) or not os.path.isfile(path):
        return {"exists": os.path.exists(path), "path": path, "raw": b"", "text": "", "lines": [], "events": []}
    with open(path, "rb") as f:
        raw = f.read()
    text = raw.decode("utf-8")
    lines = [ln for ln in text.split("\n") if ln.strip()]
    events = []
    for ln in lines:
        try:
            events.append(json.loads(ln))
        except Exception:
            events.append(None)
    return {"exists": True, "path": path, "raw": raw, "text": text, "lines": lines, "events": events}


def check_ledger_file_shape(info):
    check(info["exists"], "ledger file exists: " + info["path"])
    raw = info["raw"]
    check(not raw.startswith(b"\xef\xbb\xbf"), "ledger 无 BOM")
    check(raw.endswith(b"\n"), "ledger 以 LF 结尾")
    check(b"\r\n" not in raw, "ledger 不含 CRLF")
    check(all(ev is not None for ev in info["events"]), "ledger 所有行合法 JSON: %r" % info["lines"])
    check(all(isinstance(ev, dict) and ev.get("v") == 1 for ev in info["events"]), "ledger 事件 v=1")


def check_event_line_compact(info, idx):
    ev = info["events"][idx]
    line = info["lines"][idx]
    check(json.dumps(ev, ensure_ascii=False, separators=(",", ":")) == line, "ledger 紧凑单行 JSON: %r" % line[:120])


def check_event_base(ev, host, ev_type, at_before, at_after):
    check(isinstance(ev, dict), "event 是对象: %r" % (ev,))
    check(ev.get("v") == 1 and ev.get("host") == host and ev.get("type") == ev_type,
          "事件基础字段 v/host/type: %r" % ev)
    eid = str(ev.get("id", ""))
    check(re.match(r"^\d+-%s-[0-9a-f]{8}$" % host, eid), "事件 id 格式: %r" % eid)
    check(eid.startswith("%s-%s-" % (ev.get("at"), host)), "事件 id 以 at-host 开头: %r / %r" % (eid, ev.get("at")))
    check(at_before <= ev.get("at", 0) <= at_after, "事件 at 为当前毫秒时间: %r not in [%r,%r]" % (ev.get("at"), at_before, at_after))


def check_produced_file(produced, proj, rel, ext, size):
    full = os.path.join(proj, *rel.split("/"))
    check(os.path.isfile(full), "produced 文件存在: " + full)
    st = os.stat(full)
    mtime_ms = int(round(st.st_mtime * 1000))
    check(produced == {
        "kind": "file",
        "relPath": rel,
        "ext": ext,
        "size": size,
        "mtimeMs": mtime_ms,
        "fp": {"size": size, "mtimeMs": mtime_ms},
    }, "produced 文件字段: %r" % produced)


def check_source(src, rel, kind, content_name, version):
    check(src == {
        "relPath": rel,
        "kind": kind,
        "contentName": content_name,
        "version": version,
    }, "source 字段: %r" % src)


def yy_mmdd_of(dt):
    return dt.strftime("%m%d")


def today_mmdd():
    return datetime.datetime.now().strftime("%m%d")


# ============================================================================
# Fake c4d module
# ============================================================================
class FakeC4DModule(types.ModuleType):
    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return 0


def build_fake_c4d():
    mod = FakeC4DModule("c4d")
    mod.BFH_LEFT = 0
    mod.BFH_RIGHT = 1
    mod.BFH_SCALEFIT = 2
    mod.BFV_SCALEFIT = 4
    mod.BFV_TOP = 8
    mod.DLG_TYPE_MODAL = 1
    mod.DLG_TYPE_MODAL_RESIZEABLE = 2
    mod.SAVEDOCUMENTFLAGS_0 = 0
    mod.FORMAT_C4DEXPORT = 0
    mod.RDATA_SAVEIMAGE = 1001
    mod.RDATA_PATH = 1002
    mod.RDATA_MULTIPASS_FILENAME = 1003
    mod.EVMSG_CHANGE = 2001
    mod.EVMSG_DOCUMENTRECALCULATED = 2002
    mod.DR_MULTILINE_READONLY = 1
    mod.SET_PASSES_SAVEPATH = 3001
    mod.LV_USER = 0
    mod.SELECTION_NEW = 0
    mod.SELECTION_ADD = 1
    mod.SELECTION_SUB = 2

    STATE = {
        "doc": None,
        "dialog_inits": [],
        "dialog_action": None,
        "question_fn": None,
        "questions": [],
        "messages": [],
        "save_fn": None,
        "saved": [],
        "calls": [],
        "multiline_layouts": [],
    }
    mod.STATE = STATE

    class FakeBaseContainer:
        def __init__(self):
            self._d = {}

        def SetBool(self, k, v):
            self._d[k] = v

        def SetInt32(self, k, v):
            self._d[k] = v

    mod.BaseContainer = FakeBaseContainer

    class Vector:
        def __init__(self, *a):
            self.v = a

    mod.Vector = Vector

    class FakeGeDialog:
        def __init__(self, *a, **kw):
            self._vals = {}
            self._enabled = {}
            self._timer = 0
            self.tree_gui = None
            self.quick_tab = None

        def SetTitle(self, *a):
            return True
        def GroupBegin(self, *a, **kw):
            return True
        def GroupEnd(self, *a, **kw):
            return True
        def GroupBorderSpace(self, *a, **kw):
            return True
        def GroupBorder(self, *a, **kw):
            return True
        def ScrollGroupBegin(self, *a, **kw):
            return True
        def AddStaticText(self, *a, **kw):
            return True
        def AddEditText(self, *a, **kw):
            return True
        def AddMultiLineEditText(self, *a, **kw):
            if a:
                STATE.setdefault("multiline_layouts", []).append(a[:4])
            return True
        def AddButton(self, *a, **kw):
            return True
        def AddComboBox(self, *a, **kw):
            return True
        def AddCheckbox(self, *a, **kw):
            return True
        def AddCustomGui(self, *a, **kw):
            return None
        def AddChild(self, *a, **kw):
            return True
        def FreeChildren(self, *a, **kw):
            return True
        def HideElement(self, *a, **kw):
            return True
        def LayoutChanged(self, *a, **kw):
            return True
        def SetTimer(self, ms):
            self._timer = ms
            return True
        def Open(self, *a, **kw):
            return True
        def Close(self):
            return True
        def Enable(self, cid, flag):
            self._enabled[cid] = bool(flag)
            return True
        def CoreMessage(self, cid, msg):
            return True
        def SetString(self, cid, s):
            self._vals[("s", cid)] = s if s is not None else ""
            return True
        def GetString(self, cid):
            return self._vals.get(("s", cid), "")
        def SetInt32(self, cid, v):
            self._vals[("i", cid)] = int(v)
            return True
        def GetInt32(self, cid):
            return self._vals.get(("i", cid), 0)
        def SetBool(self, cid, v):
            self._vals[("b", cid)] = bool(v)
            return True
        def GetBool(self, cid):
            return self._vals.get(("b", cid), False)

    class FakeTreeViewFunctions:
        pass

    mod.gui = SimpleNamespace(
        GeDialog=FakeGeDialog,
        TreeViewFunctions=FakeTreeViewFunctions,
    )

    def MessageDialog(msg, *a, **kw):
        STATE["messages"].append(str(msg))
        return True

    def QuestionDialog(msg, *a, **kw):
        STATE["questions"].append(str(msg))
        fn = STATE.get("question_fn")
        if fn is not None:
            return bool(fn(str(msg)))
        return True

    mod.gui.MessageDialog = MessageDialog
    mod.gui.QuestionDialog = QuestionDialog

    class FakeRenderData(dict):
        def GetFirstVideoPost(self):
            return None

    class FakeDoc:
        def __init__(self, path="", name=""):
            self._path = path.replace("/", "\\") if path else ""
            self._name = name
            self._rd = FakeRenderData()
            self._active_rd = True

        def GetDocumentPath(self):
            return self._path

        def GetDocumentName(self):
            return self._name

        def SetDocumentPath(self, p):
            self._path = p
            return True

        def SetDocumentName(self, n):
            self._name = n
            return True

        def GetActiveRenderData(self):
            return self._rd if self._active_rd else None
            return self._rd

    mod.FakeDoc = FakeDoc

    def make_doc(fp):
        if not fp:
            return FakeDoc("", "Untitled 1")
        return FakeDoc(os.path.dirname(fp), os.path.basename(fp))

    mod.make_doc = make_doc

    def GetActiveDocument():
        return STATE["doc"]

    def _default_save(doc, target):
        write_bytes(target, b"fake-c4d")

    def SaveDocument(doc, target, flags=0, fmt=0):
        fn = STATE.get("save_fn")
        if fn is not None:
            ok = fn(doc, target)
            if ok:
                STATE["saved"].append(target)
            return ok
        _default_save(doc, target)
        STATE["saved"].append(target)
        return True

    def LoadFile(fp, *a, **kw):
        if os.path.exists(fp):
            STATE["doc"] = make_doc(fp)
            return True
        return False

    mod.documents = SimpleNamespace(
        GetActiveDocument=GetActiveDocument,
        SaveDocument=SaveDocument,
        LoadFile=LoadFile,
    )

    def EventAdd():
        STATE["calls"].append("EventAdd")

    def CallCommand(cid):
        STATE["calls"].append(("CallCommand", cid))

    mod.EventAdd = EventAdd
    mod.CallCommand = CallCommand
    return mod


# ============================================================================
# Fake bpy module
# ============================================================================
class _Prop:
    def __init__(self, default=None, update=None, items=None, prop_type=None, **kw):
        self.name = None
        self.default = default
        self.update = update
        self.items = items
        self.prop_type = prop_type

    def __set_name__(self, owner, name):
        self.name = name

    def _default_value(self):
        if self.prop_type == "collection":
            return FakeCollection(self.items)
        if self.default is not None:
            return self.default
        if self.prop_type == "bool":
            return False
        if self.prop_type == "int":
            return 0
        if self.prop_type in ("enum",):
            return ""
        return ""

    def __get__(self, obj, owner=None):
        if obj is None:
            return self
        if self.name not in obj.__dict__:
            obj.__dict__[self.name] = self._default_value()
        return obj.__dict__[self.name]

    def __set__(self, obj, value):
        if self.prop_type == "collection":
            obj.__dict__[self.name] = value
            return
        obj.__dict__[self.name] = value
        if self.update is not None:
            cb = self.update
            ctx = getattr(_FAKE_BPY, "context", None)
            if callable(cb):
                try:
                    cb(obj, ctx)
                except Exception:
                    pass


class FakeCollection:
    def __init__(self, item_prop=None, item_type=None):
        self._items = []
        self._item_type = item_type

    def add(self):
        item = SimpleNamespace()
        self._items.append(item)
        return item

    def clear(self):
        self._items = []

    def __len__(self):
        return len(self._items)

    def __iter__(self):
        return iter(self._items)

    def __getitem__(self, idx):
        return self._items[idx]


_FAKE_BPY = None
BLENDER_STATE = {"data": None, "save_fn": None, "save_calls": []}


def _make_prop_factory(kind, default=None):
    def factory(**kw):
        items = kw.get("type") if kind == "collection" else kw.get("items")
        extra = {k: v for k, v in kw.items() if k not in ("default", "update", "items", "type")}
        return _Prop(default=kw.get("default", default), update=kw.get("update"), items=items, prop_type=kind, **extra)
    return factory


def build_fake_bpy():
    global _FAKE_BPY
    mod = types.ModuleType("bpy")
    _FAKE_BPY = mod

    def _consume_annotations(cls):
        for name, val in getattr(cls, "__annotations__", {}).items():
            if isinstance(val, _Prop):
                val.__set_name__(cls, name)
                setattr(cls, name, val)

    class FakePropertyGroup:
        def __init_subclass__(cls, **kw):
            super().__init_subclass__(**kw)
            _consume_annotations(cls)

    class FakeOperator:
        def __init_subclass__(cls, **kw):
            super().__init_subclass__(**kw)
            _consume_annotations(cls)

        def __init__(self):
            self.layout = None
            self._reports = []

        def report(self, level, msg):
            self._reports.append((set(level), str(msg)))
            try:
                _BLENDER_REPORTS.append((set(level), str(msg)))
            except Exception:
                pass

    class FakePanel:
        def __init_subclass__(cls, **kw):
            super().__init_subclass__(**kw)
            _consume_annotations(cls)

    class FakeUIList:
        def __init_subclass__(cls, **kw):
            super().__init_subclass__(**kw)
            _consume_annotations(cls)

    class FakeWindowManager:
        def __init_subclass__(cls, **kw):
            super().__init_subclass__(**kw)
            _consume_annotations(cls)

    mod.types = SimpleNamespace(
        PropertyGroup=FakePropertyGroup,
        Operator=FakeOperator,
        Panel=FakePanel,
        UIList=FakeUIList,
        WindowManager=FakeWindowManager,
    )

    # prop factories
    mod.props = SimpleNamespace(
        StringProperty=_make_prop_factory("string", ""),
        BoolProperty=_make_prop_factory("bool", False),
        IntProperty=_make_prop_factory("int", 0),
        EnumProperty=_make_prop_factory("enum", ""),
        CollectionProperty=_make_prop_factory("collection"),
        PointerProperty=_make_prop_factory("pointer"),
    )

    data = SimpleNamespace(filepath="")
    BLENDER_STATE["data"] = data
    mod.data = data

    def save_as_mainfile(filepath="", **kw):
        BLENDER_STATE["save_calls"].append(filepath)
        fn = BLENDER_STATE.get("save_fn")
        if fn is not None:
            return fn(filepath)
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, "wb") as f:
            f.write(b"fake-blend")
        data.filepath = filepath
        return {"FINISHED"}

    def open_mainfile(filepath="", **kw):
        if not os.path.exists(filepath):
            raise RuntimeError("missing blend: " + filepath)
        data.filepath = filepath
        return {"FINISHED"}

    mod.ops = SimpleNamespace(wm=SimpleNamespace(save_as_mainfile=save_as_mainfile, open_mainfile=open_mainfile))
    app_mod = types.ModuleType("bpy.app")
    handlers_mod = types.ModuleType("bpy.app.handlers")
    handlers_mod.load_post = []
    handlers_mod.persistent = lambda fn: fn
    app_mod.handlers = handlers_mod
    app_mod.timers = SimpleNamespace(register=lambda *a, **k: None)
    mod.app = app_mod
    sys.modules["bpy.app"] = app_mod
    sys.modules["bpy.app.handlers"] = handlers_mod
    mod.utils = SimpleNamespace(register_class=lambda cls: None, unregister_class=lambda cls: None)
    mod.context = None
    return mod


_BLENDER_REPORTS = []


def load_modules():
    fake_c4d = build_fake_c4d()
    sys.modules["c4d"] = fake_c4d
    spec = importlib.util.spec_from_file_location("c4d_spec_core_under_test", C4D_CORE)
    c4d_core = importlib.util.module_from_spec(spec)
    sys.modules["c4d_spec_core_under_test"] = c4d_core
    spec.loader.exec_module(c4d_core)

    fake_bpy = build_fake_bpy()
    sys.modules["bpy"] = fake_bpy
    if "blender_spec_core" in sys.modules:
        del sys.modules["blender_spec_core"]
    spec2 = importlib.util.spec_from_file_location("blender_spec_core", BLENDER_CORE)
    bl_core = importlib.util.module_from_spec(spec2)
    sys.modules["blender_spec_core"] = bl_core
    spec2.loader.exec_module(bl_core)

    if "project_spec_helper_under_test" in sys.modules:
        del sys.modules["project_spec_helper_under_test"]
    spec3 = importlib.util.spec_from_file_location("project_spec_helper_under_test", BLENDER_HELPER)
    bl_helper = importlib.util.module_from_spec(spec3)
    sys.modules["project_spec_helper_under_test"] = bl_helper
    spec3.loader.exec_module(bl_helper)
    return c4d_core, bl_core, bl_helper, fake_c4d, fake_bpy


# ============================================================================
# C4D helpers
# ============================================================================
def reset_c4d_state(fake_c4d, doc):
    st = fake_c4d.STATE
    st["doc"] = doc
    st["dialog_inits"] = []
    st["dialog_action"] = None
    st["question_fn"] = None
    st["questions"] = []
    st["messages"] = []
    st["save_fn"] = None
    st["saved"] = []
    st["calls"] = []
    st["multiline_layouts"] = []


def c4d_fake_open(c4d_core, fake_c4d):
    def fake_open(self, *args, **kwargs):
        self.CreateLayout()
        self.InitValues()
        initial = self.GetString(self.ID_NAME)
        fake_c4d.STATE["dialog_inits"].append(initial)
        action = fake_c4d.STATE.get("dialog_action")
        if action == "cancel":
            self.Command(self.ID_BTN_CANCEL, None)
        elif callable(action):
            res = action(self, initial)
            if res == "cancel":
                self.Command(self.ID_BTN_CANCEL, None)
            elif isinstance(res, str):
                self.SetString(self.ID_NAME, res)
                self.Command(self.ID_BTN_OK, None)
            elif res is None:
                self.Command(self.ID_BTN_OK, None)
            else:
                self.Command(self.ID_BTN_OK, None)
        else:
            self.Command(self.ID_BTN_OK, None)
        return True
    return fake_open


def new_c4d_dialog(c4d_core):
    dlg = c4d_core.DockableCgSpecDialog()
    dlg.CreateLayout()
    dlg.InitValues()
    return dlg


def c4d_config_paths(c4d_core):
    return c4d_core.get_global_cfg_path()



# ============================================================================
# 命名双模式（工程 / 产出各自独立）：C4D / Blender 共用纯函数与配置缺省测试
# ============================================================================
def test_naming_helpers_both_hosts(c4d_core, bl_core, fake_c4d):
    env = make_tool_env("naming_helpers")
    proj = env.proj
    mmdd = today_mmdd()
    mods = [("c4d", c4d_core), ("blender", bl_core)]

    # 1) 配置缺省/无效/旧单键：两个开关均回落 simple；精确 standard 才生效；四组合独立。
    for eng, out, exp_eng, exp_out in [
        (_MISSING, _MISSING, "simple", "simple"),
        ("bogus", "STANDARD", "simple", "simple"),
        ("standard", _MISSING, "standard", "simple"),
        (_MISSING, "standard", "simple", "standard"),
        ("standard", "standard", "standard", "standard"),
        ("simple", "simple", "simple", "simple"),
    ]:
        set_naming_config(env, eng, out)
        for label, mod in mods:
            cfg = mod.load_global_config()
            check(cfg.get("namingModeEngineering") == exp_eng and cfg.get("namingModeOutput") == exp_out,
                  "%s config normalization (%r,%r): %r" % (label, eng, out, cfg))
            check(mod.get_current_naming_mode() == exp_eng and mod.get_current_naming_mode("engineering") == exp_eng,
                  "%s engineering switch (%r,%r): %r/%r" % (label, eng, out, mod.get_current_naming_mode(), mod.get_current_naming_mode("engineering")))
            check(mod.get_current_naming_mode("output") == exp_out,
                  "%s output switch (%r,%r): %r" % (label, eng, out, mod.get_current_naming_mode("output")))

    # 未发布的旧单开关 namingMode 不应当作新开关：缺失新键 -> simple。
    set_naming_config(env, _MISSING, _MISSING)
    cfg_path = os.path.join(env.toolroot, "config.json")
    raw_cfg = json.load(open(cfg_path, "r", encoding="utf-8"))
    raw_cfg["namingMode"] = "standard"
    with open(cfg_path, "w", encoding="utf-8") as f:
        json.dump(raw_cfg, f, ensure_ascii=False)
    for label, mod in mods:
        check(mod.get_current_naming_mode() == "simple" and mod.get_current_naming_mode("output") == "simple",
              "%s legacy single namingMode ignored -> simple" % label)

    # 2) 纯函数规则（两端实现语义一致）
    invalid_simple = [
        "基地边缘测试", "基地边缘测试_V01", "基地边缘测试_1201_01", "基地边缘测试_1201_0",
        "基地边缘测试_1301", "基地边缘测试_0000", "基地边缘测试_0231", "基地边缘测试_0431",
        "基地边缘测试_1201_", "_1201", "基地边缘测试_1201_2_3", "基地边缘测试_20261203_01",
        "KHXM_AE_主合成_V01_张三", "主合成_20261203_01", "",
    ]
    for label, mod in mods:
        # MMDD 格式
        check(mod.get_today_mmdd(datetime.datetime(2026, 12, 1, 10, 0, 0)) == "1201", label + " mmdd 1201")
        check(mod.get_today_mmdd(datetime.datetime(2026, 1, 5, 23, 59, 59)) == "0105", label + " mmdd 0105")
        check(mod.get_today_mmdd(datetime.datetime(2026, 10, 9)) == "1009", label + " mmdd 1009")
        check(mod.get_today_mmdd(datetime.datetime(2024, 2, 29)) == "0229", label + " mmdd 0229")
        check(mod.is_valid_simple_mmdd("1201") and mod.is_valid_simple_mmdd("0229"), label + " valid mmdd")
        check(not mod.is_valid_simple_mmdd("1301") and not mod.is_valid_simple_mmdd("0231") and not mod.is_valid_simple_mmdd("0431"),
              label + " invalid mmdd rejected")
        check(mod.parse_simple_name("基地边缘测试_1201") == {"content": "基地边缘测试", "mmdd": "1201", "seq": 1, "bare": True},
              label + " parse bare")
        check(mod.parse_simple_name("基地边缘测试_1201_2") == {"content": "基地边缘测试", "mmdd": "1201", "seq": 2, "bare": False},
              label + " parse seq2")
        check(mod.parse_simple_name("客户A_精修_0105_10") == {"content": "客户A_精修", "mmdd": "0105", "seq": 10, "bare": False},
              label + " parse seq10")
        for s in invalid_simple:
            check(mod.parse_simple_name(s) is None, "%s should not parse simple: %r -> %r" % (label, s, mod.parse_simple_name(s)))
        check(mod.format_simple_stem("基地边缘测试", "1201", 1) == "基地边缘测试_1201", label + " format seq1")
        check(mod.format_simple_stem("基地边缘测试", "1201", 2) == "基地边缘测试_1201_2", label + " format seq2")
        check(mod.format_simple_stem("基地边缘测试", "1201", 10) == "基地边缘测试_1201_10", label + " format seq10")
        check(mod.format_simple_stem("基地边缘测试", "1201", 0) == "基地边缘测试_1201", label + " format seq0 fallback")
        check(mod.format_simple_file_name("动画", "1201", 3, ".mp4") == "动画_1201_3.mp4", label + " format filename")
        check(mod._simple_name_to_stem("D:/proj/动画_1201_3.mp4") == "动画_1201_3", label + " name to stem")
        # 内容名提取
        cases = [
            ("KHXM_主合成", ["KHXM"], "", "主合成"),
            ("khxm_主合成", ["KHXM"], "", "主合成"),
            ("P001_20261219_客户A_项目_内容", ["KHXM", "P001_20261219_客户A_项目"], "", "内容"),
            ("项目_客户_内容", ["项目", "客户"], "", "内容"),
            ("客户_客户_内容", ["客户"], "", "内容"),
            ("KHXM_AE_主合成_V01_张三", ["KHXM"], "", "主合成"),
            ("KHXM_CG_主场景_V02_01_李四", ["KHXM"], "", "主场景"),
            ("KHXM_BL_镜头_VF_王五", ["KHXM"], "", "镜头"),
            ("主场景_20261203_01", [], "", "主场景"),
            ("KHXM_动画_20261203_01_1080p", ["KHXM"], "", "动画"),
            ("预告版_V02_20261214_凯文", ["星河汽车"], "", "预告版"),
            ("KHXM_AE_主合成", ["KHXM"], "", "主合成"),
            ("客户A精修", ["KHXM"], "", "客户A精修"),
            ("客户A_精修版", ["KHXM", "项目"], "", "客户A_精修版"),
            ("KHXM内容", ["KHXM"], "", "KHXM内容"),
            ("新/内容:测试*?\"<>|\\", [], "", "新_内容_测试_______"),
            ("  ..带空格内容..  ", [], "", "带空格内容"),
            ("   ", [], "主合成", "主合成"),
            ("", ["KHXM"], "主合成", "主合成"),
            ("KHXM_", ["KHXM"], "主合成", "主合成"),
        ]
        for raw, prefixes, fallback, expect in cases:
            got = mod.simple_content_name(raw, prefixes, fallback)
            check(got == expect, "%s simple_content_name(%r) expected %r got %r" % (label, raw, expect, got))
        once = mod.simple_content_name("KHXM_AE_主合成_V01_张三", ["KHXM"])
        check(mod.simple_content_name(once, ["KHXM"]) == once, label + " content extract idempotent")
        # 前缀候选包含项目元数据 filePrefix
        pref_list = mod.simple_prefixes_for_project(proj, "KHXM")
        check("KHXM" in pref_list, label + " project prefixes include KHXM: %r" % (pref_list,))

        # 3) 序号计算：同日最大+1、跨扩展名、跨天重置、跨内容/目录独立、绝不覆盖
        work = os.path.join(RUN_TMP, "naming_helpers_" + label)
        dir_a = os.path.join(work, "target_a")
        dir_b = os.path.join(work, "target_b")
        os.makedirs(dir_a, exist_ok=True)
        os.makedirs(dir_b, exist_ok=True)
        seed1 = write_bytes(os.path.join(dir_a, "基地边缘测试_1201.aep"), b"KEEP-AEP")
        seed2 = write_bytes(os.path.join(dir_a, "基地边缘测试_1201_2.aep"), b"KEEP-AEP-2")
        seed4 = write_bytes(os.path.join(dir_a, "基地边缘测试_1201_4.mov"), b"KEEP-MOV-4")
        write_bytes(os.path.join(dir_a, "其他内容_1201.aep"), b"KEEP-OTHER")
        check(mod.get_next_simple_seq_in_dir(dir_a, "基地边缘测试", "1201") == 5, label + " next seq max+1")
        check(mod.get_next_simple_seq_in_dir(dir_a, "基地边缘测试", "1202") == 1, label + " next seq cross-day reset")
        check(mod.get_next_simple_seq_in_dir(dir_a, "其他内容", "1201") == 2, label + " next seq other content")
        t1 = mod.resolve_simple_target_in_dir(dir_a, "基地边缘测试", "1201", ".aep")
        check(t1["seq"] == 5 and t1["fileName"] == "基地边缘测试_1201_5.aep" and not os.path.exists(t1["fullPath"]),
              label + " resolve target seq5: %r" % (t1,))
        check(open(seed1, "rb").read() == b"KEEP-AEP" and open(seed2, "rb").read() == b"KEEP-AEP-2" and open(seed4, "rb").read() == b"KEEP-MOV-4",
              label + " existing files untouched")
        write_bytes(t1["fullPath"], b"NEW-5")
        t2 = mod.resolve_simple_target_in_dir(dir_a, "基地边缘测试", "1201", ".aep")
        check(t2["seq"] == 6 and t2["fileName"] == "基地边缘测试_1201_6.aep" and open(t1["fullPath"], "rb").read() == b"NEW-5",
              label + " resolve target increments/no overwrite: %r" % (t2,))
        cross = mod.resolve_simple_target_in_dir(dir_a, "基地边缘测试", "1202", ".aep")
        check(cross["seq"] == 1 and cross["fileName"] == "基地边缘测试_1202.aep" and not os.path.exists(cross["fullPath"]),
              label + " cross-day target bare: %r" % (cross,))
        write_bytes(cross["fullPath"], b"DAY2")
        check(open(seed1, "rb").read() == b"KEEP-AEP", label + " cross-day save keeps old file")
        dirb1 = mod.resolve_simple_target_in_dir(dir_b, "基地边缘测试", "1201", ".aep")
        check(dirb1["seq"] == 1 and dirb1["fileName"] == "基地边缘测试_1201.aep", label + " dir isolation: %r" % (dirb1,))
        write_bytes(dirb1["fullPath"], b"DIRB")
        dirb2 = mod.resolve_simple_target_in_dir(dir_b, "基地边缘测试", "1201", ".aep")
        check(dirb2["seq"] == 2 and dirb2["fileName"] == "基地边缘测试_1201_2.aep", label + " dirB self increment: %r" % (dirb2,))
        other = mod.resolve_simple_target_in_dir(dir_a, "其他内容", "1201", ".aep")
        check(other["seq"] == 2 and other["fileName"] == "其他内容_1201_2.aep", label + " other content independent: %r" % (other,))
        excl = mod.resolve_simple_target_in_dir(dir_a, "基地边缘测试", "1201", ".aep", exclude_path=seed1)
        check(excl["seq"] == 6 and excl["fileName"] == "基地边缘测试_1201_6.aep", label + " excludePath consistent with scan: %r" % (excl,))

        parent = os.path.join(work, "render_parent")
        os.makedirs(os.path.join(parent, "动画_1201"), exist_ok=True)
        write_bytes(os.path.join(parent, "动画_1201_2"), b"file-blocks-stem")
        write_bytes(os.path.join(parent, "动画_1202_5.mp4"), b"other-day")
        d1 = mod.resolve_simple_dir_in_parent(parent, "动画", "1201")
        check(d1["seq"] == 3 and d1["stem"] == "动画_1201_3" and os.path.basename(d1["dirPath"]) == "动画_1201_3",
              label + " render dir seq3: %r" % (d1,))
        check(d1["prefix"] == d1["dirPath"] + os.sep and not os.path.exists(d1["dirPath"]), label + " render dir prefix/not created")
        day2 = mod.resolve_simple_dir_in_parent(parent, "动画", "1202")
        check(day2["seq"] == 6 and day2["stem"] == "动画_1202_6", label + " render dir cross-day: %r" % (day2,))
        fresh_parent = os.path.join(work, "render_parent_fresh")
        os.makedirs(fresh_parent, exist_ok=True)
        fresh = mod.resolve_simple_dir_in_parent(fresh_parent, "动画", "1201")
        check(fresh["seq"] == 1 and os.path.basename(fresh["dirPath"]) == "动画_1201", label + " fresh render dir bare: %r" % (fresh,))
        os.makedirs(fresh["dirPath"], exist_ok=True)
        nxt = mod.resolve_simple_dir_in_parent(fresh_parent, "动画", "1201")
        check(nxt["seq"] == 2 and os.path.basename(nxt["dirPath"]) == "动画_1201_2", label + " existing render dir increments: %r" % (nxt,))

        # 4) 版本/徽标/解析兼容
        check(mod.parse_version_label("基地边缘测试_1201_2.c4d", "") == "简洁", label + " simple badge label")
        check(mod.parse_version_label("基地边缘测试_1201_2.c4d", "03_AE合成工程\\01_主工程文件\\00_测试草稿\\基地边缘测试_1201_2.c4d") == "测试草稿",
              label + " simple draft badge label")
        check(mod.parse_version_label("KHXM_CG_主场景_V01_张三.c4d", "") == "V01", label + " standard V01 label unchanged")
        check(mod.parse_version_label("KHXM_CG_主场景_V01_02_张三.c4d", "") == "V01_02", label + " standard minor label unchanged")
        check(mod.parse_version_label("KHXM_CG_主场景_VF_张三.c4d", "") == "VF", label + " standard VF label unchanged")
        if label == "c4d":
            doc_std = fake_c4d.make_doc("D:/p/04_CG三维工程/01_三维源工程/KHXM_CG_旧工程_V01_张三.c4d")
            check(mod.parse_scene_from_doc(doc_std) == "旧工程", "c4d old _V01 parse")
            doc_simple = fake_c4d.make_doc("D:/p/04_CG三维工程/01_三维源工程/基地边缘测试_1201_2.c4d")
            check(mod.parse_scene_from_doc(doc_simple) == "基地边缘测试", "c4d simple parse")
        else:
            check(mod.parse_scene_from_filepath("D:/p/04_CG三维工程/01_三维源工程/KHXM_CG_旧工程_V01_张三.blend") == "旧工程", "blender old _V01 parse")
            check(mod.parse_scene_from_filepath("D:/p/04_CG三维工程/01_三维源工程/基地边缘测试_1201_2.blend") == "基地边缘测试", "blender simple parse")

    # 5) core 构建路径：工程/产出分别受各自开关控制；标准模式与旧 _V01 递增不变
    build_proj = make_project(os.path.join(RUN_TMP, "naming_helper_build", "projects"), "P009_20261219_测试_工程", "KHXM")
    src_dir = os.path.join(build_proj, "04_CG三维工程", "01_三维源工程")
    write_bytes(os.path.join(src_dir, "KHXM_CG_增量场景_V01_张三.c4d"), b"V01")
    write_bytes(os.path.join(src_dir, "KHXM_CG_增量场景_V01_张三.blend"), b"V01")
    c4d_rules = c4d_core.load_spec_rules()
    c4d_cg_rule = c4d_core.get_naming_rule(c4d_rules, "CG_PROJ")
    bl_rules = bl_core.load_spec_rules()
    today8 = datetime.datetime.now().strftime("%Y%m%d")

    def c4d_legacy_render_target(content, doc_name):
        doc_for_render = fake_c4d.make_doc(os.path.join(src_dir, doc_name))
        render_dlg = c4d_core.SetCgRenderDialog(doc_for_render)
        render_dlg.CreateLayout()
        render_dlg.InitValues()
        render_dlg.SetString(render_dlg.ID_CONTENT, content)
        render_dlg.Command(render_dlg.ID_CONTENT, None)
        return render_dlg._compute_render_target(), render_dlg

    # 组合一：工程简洁 + 产出简洁
    set_naming_config(env, "simple", "simple")
    c4d_simple = c4d_core.build_cg_target(build_proj, "major", "KHXM", "增量场景", "张三", c4d_cg_rule, today8)
    check(os.path.basename(c4d_simple) == "增量场景_%s.c4d" % mmdd, "c4d build_cg_target simple: %r" % c4d_simple)
    bl_simple = bl_core.compute_blend_save_path(build_proj, "KHXM", "张三", "增量场景", "major", rules=bl_rules)
    check(os.path.basename(bl_simple) == "增量场景_%s.blend" % mmdd, "blender compute_blend_save_path simple: %r" % bl_simple)
    (td_c4d, px_c4d), _rd1 = c4d_legacy_render_target("简洁动画", "KHXM_CG_增量场景_V01_张三.c4d")
    check(os.path.basename(td_c4d) == "简洁动画_%s" % mmdd and os.path.basename(px_c4d) == "简洁动画_%s_" % mmdd,
          "c4d simple render target: %r %r" % (td_c4d, px_c4d))
    td_bl, px_bl = bl_core.compute_render_target(build_proj, "简洁动画", rules=bl_rules)
    check(os.path.basename(td_bl) == "简洁动画_%s" % mmdd and os.path.basename(px_bl) == "简洁动画_%s_" % mmdd,
          "blender simple render target: %r %r" % (td_bl, px_bl))
    os.makedirs(td_c4d, exist_ok=True)
    (td_c4d2, px_c4d2), _rd2 = c4d_legacy_render_target("简洁动画", "KHXM_CG_增量场景_V01_张三.c4d")
    check(os.path.basename(td_c4d2) == "简洁动画_%s_2" % mmdd and os.path.basename(px_c4d2) == "简洁动画_%s_2_" % mmdd,
          "c4d render dir increments: %r %r" % (td_c4d2, px_c4d2))
    td_bl2, px_bl2 = bl_core.compute_render_target(build_proj, "简洁动画", rules=bl_rules)
    check(os.path.basename(td_bl2) == "简洁动画_%s_2" % mmdd and os.path.basename(px_bl2) == "简洁动画_%s_2_" % mmdd,
          "blender render dir increments: %r %r" % (td_bl2, px_bl2))

    # 组合二：工程简洁 + 产出标准（工程仍简洁；产出按标准模板）
    set_naming_config(env, "simple", "standard")
    c4d_simple2 = c4d_core.build_cg_target(build_proj, "major", "KHXM", "增量场景", "张三", c4d_cg_rule, today8)
    check(os.path.basename(c4d_simple2) == "增量场景_%s.c4d" % mmdd, "combo ST c4d engineering simple: %r" % c4d_simple2)
    bl_simple2 = bl_core.compute_blend_save_path(build_proj, "KHXM", "张三", "增量场景", "major", rules=bl_rules)
    check(os.path.basename(bl_simple2) == "增量场景_%s.blend" % mmdd, "combo ST blender engineering simple: %r" % bl_simple2)
    (td_c4d_std, px_c4d_std), _rd3 = c4d_legacy_render_target("标准产出", "KHXM_CG_增量场景_V01_张三.c4d")
    check(os.path.basename(td_c4d_std) == "%s_标准产出_01" % today8 and os.path.basename(px_c4d_std) == "标准产出_01_",
          "combo ST c4d output standard: %r %r" % (td_c4d_std, px_c4d_std))
    td_bl_std, px_bl_std = bl_core.compute_render_target(build_proj, "标准产出", rules=bl_rules)
    check(os.path.basename(td_bl_std) == "%s_标准产出_01" % today8 and os.path.basename(px_bl_std) == "标准产出_01_",
          "combo ST blender output standard: %r %r" % (td_bl_std, px_bl_std))

    # 组合三：工程标准 + 产出简洁（旧 _V01 标准工程递增 V02 不变；产出按简洁目录）
    set_naming_config(env, "standard", "simple")
    c4d_std = c4d_core.build_cg_target(build_proj, "major", "KHXM", "增量场景", "张三", c4d_cg_rule, today8)
    check(os.path.basename(c4d_std) == "KHXM_CG_增量场景_V02_张三.c4d", "combo TS c4d standard old V01 increments to V02: %r" % c4d_std)
    bl_std = bl_core.compute_blend_save_path(build_proj, "KHXM", "张三", "增量场景", "major", rules=bl_rules)
    check(os.path.basename(bl_std) == "KHXM_CG_增量场景_V02_张三.blend", "combo TS blender standard old V01 increments to V02: %r" % bl_std)
    (td_c4d_ts, px_c4d_ts), _rd4 = c4d_legacy_render_target("简洁产出", "KHXM_CG_增量场景_V02_张三.c4d")
    check(os.path.basename(td_c4d_ts) == "简洁产出_%s" % mmdd and os.path.basename(px_c4d_ts) == "简洁产出_%s_" % mmdd,
          "combo TS c4d output simple: %r %r" % (td_c4d_ts, px_c4d_ts))
    td_bl_ts, px_bl_ts = bl_core.compute_render_target(build_proj, "简洁产出", rules=bl_rules)
    check(os.path.basename(td_bl_ts) == "简洁产出_%s" % mmdd and os.path.basename(px_bl_ts) == "简洁产出_%s_" % mmdd,
          "combo TS blender output simple: %r %r" % (td_bl_ts, px_bl_ts))

    # 组合四：工程标准 + 产出标准（均保持标准模板）
    set_naming_config(env, "standard", "standard")
    c4d_std2 = c4d_core.build_cg_target(build_proj, "major", "KHXM", "增量场景", "张三", c4d_cg_rule, today8)
    check(os.path.basename(c4d_std2) == "KHXM_CG_增量场景_V02_张三.c4d", "combo TT c4d engineering standard: %r" % c4d_std2)
    bl_std2 = bl_core.compute_blend_save_path(build_proj, "KHXM", "张三", "增量场景", "major", rules=bl_rules)
    check(os.path.basename(bl_std2) == "KHXM_CG_增量场景_V02_张三.blend", "combo TT blender engineering standard: %r" % bl_std2)
    (td_c4d_tt, px_c4d_tt), _rd5 = c4d_legacy_render_target("双标准产出", "KHXM_CG_增量场景_V02_张三.c4d")
    check(os.path.basename(td_c4d_tt) == "%s_双标准产出_01" % today8 and os.path.basename(px_c4d_tt) == "双标准产出_01_",
          "combo TT c4d output standard: %r %r" % (td_c4d_tt, px_c4d_tt))
    td_bl_tt, px_bl_tt = bl_core.compute_render_target(build_proj, "双标准产出", rules=bl_rules)
    check(os.path.basename(td_bl_tt) == "%s_双标准产出_01" % today8 and os.path.basename(px_bl_tt) == "双标准产出_01_",
          "combo TT blender output standard: %r %r" % (td_bl_tt, px_bl_tt))

# ============================================================================
# C4D tests
# ============================================================================
def test_c4d_manual_names_refresh_and_dialog(c4d_core, fake_c4d):
    env = make_tool_env("c4d_manual")
    proj = env.proj
    src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.c4d"))
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)
    try:
        dlg = new_c4d_dialog(c4d_core)
        layout_by_id = {row[0]: row for row in fake_c4d.STATE["multiline_layouts"]}
        check(dlg.ID_CUR_DOC_BADGE in layout_by_id and layout_by_id[dlg.ID_CUR_DOC_BADGE][3] == 56,
              "F1 C4D badge height fits 3 lines: %r" % (layout_by_id.get(dlg.ID_CUR_DOC_BADGE),))
        check(dlg.ID_ACTION_FEEDBACK in layout_by_id and layout_by_id[dlg.ID_ACTION_FEEDBACK][3] == 60,
              "F1 C4D feedback height fits 3 lines: %r" % (layout_by_id.get(dlg.ID_ACTION_FEEDBACK),))
        check(dlg.GetString(dlg.ID_SCENE) == "原场景", "initial scene parsed: %r" % dlg.GetString(dlg.ID_SCENE))
        check(dlg.GetString(dlg.ID_REN_CONTENT) == "原场景", "initial render parsed")
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("已保存" in badge and "V01" in badge and "KHXM_CG_原场景_V01_张三.c4d" in badge, "badge initial: %r" % badge)

        # manual edit both fields, refreshState must not overwrite
        dlg.SetString(dlg.ID_SCENE, "客户A精修")
        dlg.Command(dlg.ID_SCENE, None)
        dlg.SetString(dlg.ID_REN_CONTENT, "客户A输出")
        dlg.Command(dlg.ID_REN_CONTENT, None)
        dlg.refresh_state()
        check(dlg.GetString(dlg.ID_SCENE) == "客户A精修", "manual scene survives refresh")
        check(dlg.GetString(dlg.ID_REN_CONTENT) == "客户A输出", "manual render survives refresh")

        # save dialog default uses manual scene value; final filename uses dialog's final name
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "最终场景名"
        dlg._save_project("major")
        check(fake_c4d.STATE["dialog_inits"][-1] == "客户A精修", "save dialog initial: %r" % fake_c4d.STATE["dialog_inits"][-1])
        expected = os.path.join(src_dir, "KHXM_CG_最终场景名_V01_张三.c4d")
        check(os.path.exists(expected), "major file created: " + expected)
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("已保存" in fb and "KHXM_CG_最终场景名_V01_张三.c4d" in fb, "save feedback: %r" % fb)
        check("04_CG三维工程\\01_三维源工程" in fb, "feedback dir label: %r" % fb)
        check(fb.count(":") >= 2, "feedback includes time: %r" % fb)
        check("已保存" in dlg.GetString(dlg.ID_STATUS), "status success")
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("已保存 · V01" in badge and "KHXM_CG_最终场景名_V01_张三.c4d" in badge, "badge after save: %r" % badge)
        check(dlg.GetString(dlg.ID_SCENE) == "最终场景名", "panel scene synced to final dialog name")
        dlg.refresh_state()
        check(dlg.GetString(dlg.ID_SCENE) == "最终场景名", "saved final scene survives refresh")

        # render dialog initial uses manual render name; final output uses dialog final value
        dlg.SetString(dlg.ID_REN_CONTENT, "客户A输出")
        dlg.Command(dlg.ID_REN_CONTENT, None)
        dlg.refresh_state()
        check(dlg.GetString(dlg.ID_REN_CONTENT) == "客户A输出", "manual render before render action")
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "渲染名X"
        dlg._apply_render()
        check(fake_c4d.STATE["dialog_inits"][-1] == "客户A输出", "render dialog initial: %r" % fake_c4d.STATE["dialog_inits"][-1])
        rd = fake_c4d.STATE["doc"].GetActiveRenderData()
        path = rd[c4d_core.c4d.RDATA_PATH]
        check("渲染名X" in path and "202" in path and path.endswith("渲染名X_01_"), "render path: %r" % path)
        check(os.path.isdir(os.path.dirname(path)), "render dir created")
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("已写入渲染路径" in fb and "渲染名X" in fb and "<帧号>" in fb, "render feedback: %r" % fb)
        check("04_CG三维工程\\04_渲染序列_RENDER" in fb, "render feedback dir: %r" % fb)
        check(("CallCommand", 12161) in fake_c4d.STATE["calls"], "render settings command called")
        check(dlg.GetString(dlg.ID_REN_CONTENT) == "渲染名X", "panel render synced to final dialog value")

        # switch to another saved doc: old manual names must not leak; badge updates
        other = write_bytes(os.path.join(src_dir, "KHXM_CG_新场景_V03_张三.c4d"))
        fake_c4d.STATE["doc"] = fake_c4d.make_doc(other)
        dlg.CoreMessage(c4d_core.c4d.EVMSG_CHANGE, None)
        check(dlg.GetString(dlg.ID_SCENE) == "新场景", "doc switch resets scene: %r" % dlg.GetString(dlg.ID_SCENE))
        check(dlg.GetString(dlg.ID_REN_CONTENT) == "新场景", "doc switch resets render")
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("V03" in badge and "KHXM_CG_新场景_V03_张三.c4d" in badge, "badge after switch: %r" % badge)
        check("暂无" in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "feedback cleared on doc switch")

        # project switch resets manual names to parsed doc defaults
        dlg.SetString(dlg.ID_SCENE, "临时手填")
        dlg.Command(dlg.ID_SCENE, None)
        dlg.refresh_state()
        check(dlg.GetString(dlg.ID_SCENE) == "临时手填", "manual before project switch")
        dlg.Command(dlg.ID_PROJ, None)
        check(dlg.GetString(dlg.ID_SCENE) == "新场景", "project switch resets scene")
    finally:
        c4d_core.SaveNameDialog.Open = orig_open


def test_c4d_recent_save_confirm_and_double_click(c4d_core, fake_c4d):
    env = make_tool_env("c4d_dup")
    src = write_bytes(os.path.join(env.proj, "04_CG三维工程", "01_三维源工程", "KHXM_CG_原场景_V01_张三.c4d"))
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)
    try:
        dlg = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = lambda d, initial: ""
        dlg._save_project("major")
        first = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程", "KHXM_CG_主场景_V01_张三.c4d")
        check(os.path.exists(first), "first save file: " + first)
        # second click within 60s: cancel -> question shown, no new file, no dialog
        fake_c4d.STATE["question_fn"] = lambda msg: False
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "不应生成"
        dialogs_before = len(fake_c4d.STATE["dialog_inits"])
        dlg._save_project("major")
        check(len(fake_c4d.STATE["questions"]) == 1, "recent save question asked")
        q = fake_c4d.STATE["questions"][0]
        check("刚才已保存为" in q and "KHXM_CG_主场景_V01_张三.c4d" in q, "question lists last saved: %r" % q)
        check("再次保存会生成" in q and "KHXM_CG_主场景_V02_张三.c4d" in q, "question lists predicted target: %r" % q)
        check(len(fake_c4d.STATE["dialog_inits"]) == dialogs_before, "cancel does not open dialog")
        check(not os.path.exists(os.path.join(env.proj, "04_CG三维工程", "01_三维源工程", "KHXM_CG_主场景_V02_张三.c4d")), "cancel creates no file")
        check("已取消再次保存" in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "cancel feedback shown")

        # confirm -> save proceeds
        fake_c4d.STATE["question_fn"] = lambda msg: True
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "确认后"
        dlg._save_project("major")
        second = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程", "KHXM_CG_确认后_V01_张三.c4d")
        check(os.path.exists(second), "confirm creates file")

        # after >60s no recent warning
        dlg._last_save["time"] = time.time() - (c4d_core.RECENT_SAVE_CONFIRM_SECONDS + 5)
        fake_c4d.STATE["question_fn"] = lambda msg: (_ for _ in ()).throw(AssertionError("should not ask"))
        fake_c4d.STATE["dialog_action"] = "cancel"
        dlg._save_project("major")
        check(len(fake_c4d.STATE["questions"]) == 2, "no question after cooldown")

        # double-click: reentrant _save_project while busy is ignored; dialog OK double click guarded
        inner_called = {"n": 0}
        def action_double_click(d, initial):
            inner_called["n"] += 1
            d.Command(d.ID_BTN_OK, None)
            d.Command(d.ID_BTN_OK, None)
            return False
        fake_c4d.STATE["question_fn"] = None
        fake_c4d.STATE["dialog_action"] = action_double_click
        fake_c4d.STATE["saved"] = []
        dlg._save_project("minor")
        check(inner_called["n"] == 1, "dialog opened once")
        check(len(fake_c4d.STATE["saved"]) == 1, "double confirm saves once: %r" % fake_c4d.STATE["saved"])

        # SaveNameDialog.Command double click computes only once for OK
        calls = {"n": 0}
        def compute(name):
            calls["n"] += 1
            return {"fileName": "f.c4d", "dir": "d", "exists": False, "name": name, "targetPath": "d/f.c4d"}
        sd = c4d_core.SaveNameDialog("t", "n", "x", "", compute, "ok")
        sd.CreateLayout()
        sd.InitValues()
        base_calls = calls["n"]
        sd.SetString(sd.ID_NAME, "y")
        sd.Command(sd.ID_BTN_OK, None)
        after_first = calls["n"]
        sd.Command(sd.ID_BTN_OK, None)
        check(calls["n"] == after_first, "second OK ignored")
        check(after_first - base_calls == 1, "first OK refreshes once")
        check(sd.result == "y", "dialog result kept")
    finally:
        c4d_core.SaveNameDialog.Open = orig_open


def test_c4d_failure_and_badge_states(c4d_core, fake_c4d):
    env = make_tool_env("c4d_fail")
    src_dir = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.c4d"))
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)

    def count_c4d_files():
        return [f for f in os.listdir(src_dir) if f.endswith(".c4d")]

    try:
        # unsaved -> badge unsaved
        unsaved = fake_c4d.FakeDoc("", "Untitled 1")
        fake_c4d.STATE["doc"] = unsaved
        dlg = new_c4d_dialog(c4d_core)
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("未保存" in badge, "unsaved badge: %r" % badge)
        check(dlg.GetString(dlg.ID_SCENE) == "主场景" and dlg.GetString(dlg.ID_REN_CONTENT) == "场景渲染", "unsaved defaults")
        # external -> badge not managed
        ext = write_bytes(os.path.join(env.base, "outside", "随便工程.c4d"))
        fake_c4d.STATE["doc"] = fake_c4d.make_doc(ext)
        dlg.refresh_state()
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("不属于受管项目" in badge and "随便工程.c4d" in badge, "external badge: %r" % badge)
        # draft -> badge draft
        draft = write_bytes(os.path.join(src_dir, "00_测试草稿", "草稿A_%s_01.c4d" % TODAY))
        fake_c4d.STATE["doc"] = fake_c4d.make_doc(draft)
        dlg.refresh_state()
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("测试草稿" in badge, "draft badge: %r" % badge)
        # VF -> badge VF
        vf = write_bytes(os.path.join(src_dir, "KHXM_CG_主场景_VF_张三.c4d"))
        fake_c4d.STATE["doc"] = fake_c4d.make_doc(vf)
        dlg.refresh_state()
        check("VF" in dlg.GetString(dlg.ID_CUR_DOC_BADGE), "vf badge")
        # minor V01_03 -> badge V01_03
        minor = write_bytes(os.path.join(src_dir, "KHXM_CG_主场景_V01_03_张三.c4d"))
        fake_c4d.STATE["doc"] = fake_c4d.make_doc(minor)
        dlg.refresh_state()
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("V01_03" in badge, "minor badge: %r" % badge)

        # save failure: exception
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
        dlg = new_c4d_dialog(c4d_core)
        before = count_c4d_files()
        fake_c4d.STATE["save_fn"] = lambda doc, target: (_ for _ in ()).throw(RuntimeError("disk full"))
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "失败工程"
        dlg._save_project("minor")
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("保存失败" in fb and "disk full" in fb and "已保存" not in fb, "failure feedback: %r" % fb)
        check("已保存" not in dlg.GetString(dlg.ID_STATUS), "no success status on failure")
        check(fake_c4d.STATE["saved"] == [], "no success recorded")
        check(any("保存失败" in m for m in fake_c4d.STATE["messages"]), "failure message dialog")
        check(dlg._last_save is None, "last save not set on failure")

        # save failure: returns True but file missing
        fake_c4d.STATE["save_fn"] = lambda doc, target: True
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "缺文件"
        dlg._save_project("minor")
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("保存失败" in fb and "未找到目标文件" in fb, "missing target failure: %r" % fb)

        # render failure: no render data
        fake_c4d.STATE["doc"]._active_rd = False
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "渲染失败"
        dlg._apply_render()
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("输出失败" in fb and "已写入" not in fb, "render failure feedback: %r" % fb)
        check("已写入" not in dlg.GetString(dlg.ID_STATUS), "render failure status not success")
        fake_c4d.STATE["doc"]._active_rd = True

        # draft save preserves chosen scene/render name after post-save refresh
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(""))
        dlg = new_c4d_dialog(c4d_core)
        dlg.SetString(dlg.ID_SCENE, "草稿场景")
        dlg.Command(dlg.ID_SCENE, None)
        dlg.SetString(dlg.ID_REN_CONTENT, "草稿渲染")
        dlg.Command(dlg.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "草稿场景"
        dlg._save_project("draft")
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("测试草稿" in fb and ("草稿场景_%s_" % TODAY) in fb and ".c4d" in fb, "draft save feedback: %r" % fb)
        check(dlg.GetString(dlg.ID_SCENE) == "草稿场景", "draft scene preserved after sync")
        check("测试草稿" in dlg.GetString(dlg.ID_CUR_DOC_BADGE), "draft badge after save")
        dlg.refresh_state()
        check(dlg.GetString(dlg.ID_SCENE) == "草稿场景", "draft scene survives refresh")

        # existing note migration non-regression
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
        dlg = new_c4d_dialog(c4d_core)
        dlg.SetInt32(dlg.ID_CUR_STAR, 1)
        dlg.SetString(dlg.ID_CUR_NOTE, "重点备注")
        fake_c4d.STATE["question_fn"] = None
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "带备注"
        dlg._save_project("major")
        notes_path = os.path.join(env.proj, ".project_notes.json")
        check(os.path.isfile(notes_path), "notes file written")
        data = json.load(open(notes_path, "r", encoding="utf-8"))
        matched = [it for it in data.get("items", []) if it.get("relPath", "").endswith("KHXM_CG_带备注_V01_张三.c4d")]
        check(len(matched) == 1 and matched[0].get("star") == "main" and "重点备注" in matched[0].get("note", ""), "note saved: %r" % data)
    finally:
        c4d_core.SaveNameDialog.Open = orig_open



# ============================================================================
# 命名双模式（工程 / 产出独立）：C4D 面板集成（缺省简洁 + 四组合 + 旧标准兼容）
# ============================================================================
def test_c4d_naming_dual_mode_default_simple(c4d_core, fake_c4d):
    env = make_tool_env("c4d_name_simple")
    set_naming_config(env)  # 两个开关缺省 -> 简洁
    proj = env.proj
    src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
    draft_dir = os.path.join(src_dir, "00_测试草稿")
    render_root = os.path.join(proj, "04_CG三维工程", "04_渲染序列_RENDER")
    mmdd = today_mmdd()
    yday_mmdd = yy_mmdd_of(datetime.datetime.now() - datetime.timedelta(days=1))
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-STANDARD")
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)
    try:
        dlg = new_c4d_dialog(c4d_core)
        check(dlg.GetString(dlg.ID_SCENE) == "原场景", "缺省简洁：旧标准 _V01 工程解析: %r" % dlg.GetString(dlg.ID_SCENE))
        check(dlg.GetString(dlg.ID_REN_CONTENT) == "原场景", "缺省简洁：初始渲染名: %r" % dlg.GetString(dlg.ID_REN_CONTENT))
        preview = dlg.GetString(dlg.ID_SAVE_PREVIEW)
        check(preview.startswith("下次保存（简洁命名）：") and ("原场景_%s.c4d" % mmdd) in preview and "KHXM_CG" not in preview and "_V01" not in preview,
              "缺省简洁保存预览: %r" % preview)
        ren_prev = dlg.GetString(dlg.ID_REN_PREVIEW)
        check(ren_prev.endswith("原场景_%s_" % mmdd) and os.path.basename(os.path.dirname(ren_prev)) == "原场景_%s" % mmdd,
              "缺省简洁渲染预览: %r" % ren_prev)
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("已保存" in badge and "V01" in badge and "KHXM_CG_原场景_V01_张三.c4d" in badge, "旧标准 _V01 徽标保持: %r" % badge)

        # 第一次保存：对话框默认带入内容名；文件名 内容名_MMDD.c4d，不覆盖旧标准文件
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "基地边缘测试"
        dlg._save_project("major")
        check(fake_c4d.STATE["dialog_inits"][-1] == "原场景", "保存对话框初始内容名: %r" % fake_c4d.STATE["dialog_inits"][-1])
        simple1 = os.path.join(src_dir, "基地边缘测试_%s.c4d" % mmdd)
        check(os.path.exists(simple1), "简洁工程落盘: " + simple1)
        check(open(simple1, "rb").read() == b"fake-c4d", "简洁工程内容写入")
        check(open(src, "rb").read() == b"OLD-STANDARD", "旧标准文件未被覆盖")
        check(dlg.GetString(dlg.ID_SCENE) == "基地边缘测试", "保存后字段同步内容名: %r" % dlg.GetString(dlg.ID_SCENE))
        badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("已保存 · 简洁" in badge and ("基地边缘测试_%s.c4d" % mmdd) in badge, "简洁工程徽标: %r" % badge)
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("【已保存 · 正式版 (V+1)】" in fb and ("基地边缘测试_%s.c4d" % mmdd) in fb and "04_CG三维工程\\01_三维源工程" in fb,
              "简洁保存反馈: %r" % fb)
        check("已保存" in dlg.GetString(dlg.ID_STATUS) and ("基地边缘测试_%s.c4d" % mmdd) in dlg.GetString(dlg.ID_STATUS), "简洁保存状态")

        # 60 秒内再次保存：确认预测 _2；取消不生成；确认生成 _2 且不覆盖第一份
        fake_c4d.STATE["question_fn"] = lambda msg: False
        fake_c4d.STATE["dialog_action"] = None
        inits_before = len(fake_c4d.STATE["dialog_inits"])
        dlg._save_project("major")
        check(len(fake_c4d.STATE["questions"]) == 1, "再次保存显示确认")
        q = fake_c4d.STATE["questions"][0]
        check(("基地边缘测试_%s.c4d" % mmdd) in q and ("基地边缘测试_%s_2.c4d" % mmdd) in q, "确认提示列出上次/预测 _2: %r" % q)
        check(len(fake_c4d.STATE["dialog_inits"]) == inits_before, "取消确认不弹命名框")
        simple2 = os.path.join(src_dir, "基地边缘测试_%s_2.c4d" % mmdd)
        check(not os.path.exists(simple2), "取消确认不生成 _2")
        check("已取消再次保存" in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "取消确认反馈")
        fake_c4d.STATE["question_fn"] = lambda msg: True
        dlg._save_project("major")
        check(os.path.exists(simple2), "确认后生成 _2: " + simple2)
        check(open(simple1, "rb").read() == b"fake-c4d", "第一份简洁工程不被覆盖")
        check(("基地边缘测试_%s_2.c4d" % mmdd) in dlg.GetString(dlg.ID_CUR_DOC_BADGE), "徽标更新为 _2: %r" % dlg.GetString(dlg.ID_CUR_DOC_BADGE))

        # 跨天重置：预置前一天同内容文件；今天保存从裸日期重新开始，不动旧文件
        cross_old = write_bytes(os.path.join(src_dir, "跨天内容_%s.c4d" % yday_mmdd), b"OLD-DAY")
        dlg._last_save = None
        fake_c4d.STATE["question_fn"] = None
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "跨天内容"
        dlg._save_project("major")
        cross_new = os.path.join(src_dir, "跨天内容_%s.c4d" % mmdd)
        check(os.path.exists(cross_new), "跨天保存裸日期新名: " + cross_new)
        check(open(cross_old, "rb").read() == b"OLD-DAY", "跨天保存不动旧日文件")

        # 手动内容保留 / 前缀与标准模板剥离 / 非法字符清理
        for raw, expect in [("客户A精修", "客户A精修"), ("KHXM_前缀内容", "前缀内容"),
                            ("KHXM_CG_模板内容_V01_张三", "模板内容"), ("新/名", "新_名")]:
            dlg._last_save = None
            fake_c4d.STATE["dialog_action"] = (lambda r: (lambda d, initial: r))(raw)
            dlg._save_project("major")
            fp = os.path.join(src_dir, "%s_%s.c4d" % (expect, mmdd))
            check(os.path.exists(fp), "手动/前缀/模板内容落盘: " + fp)
            check(dlg.GetString(dlg.ID_SCENE) == expect, "字段同步规范化内容名: %r" % dlg.GetString(dlg.ID_SCENE))
            base = os.path.basename(fp)
            check("KHXM" not in base and "_V01" not in base and "CG_" not in base, "落盘名不含前缀/标准部件: " + base)

        # 目录隔离：草稿目录同内容同日从裸日期开始
        dlg._last_save = None
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "草稿内容"
        dlg._save_project("draft")
        draft_file = os.path.join(draft_dir, "草稿内容_%s.c4d" % mmdd)
        check(os.path.exists(draft_file), "草稿独立目录简洁文件: " + draft_file)
        check("测试草稿" in dlg.GetString(dlg.ID_CUR_DOC_BADGE) and ("草稿内容_%s.c4d" % mmdd) in dlg.GetString(dlg.ID_CUR_DOC_BADGE),
              "简洁草稿徽标: %r" % dlg.GetString(dlg.ID_CUR_DOC_BADGE))
        check("草稿内容_%s.c4d" % mmdd in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "简洁草稿反馈")

        # 旧标准 _V01 工程：识别内容名，另存为简洁名且不覆盖旧标准文件
        old_std = write_bytes(os.path.join(src_dir, "KHXM_CG_旧工程_V03_张三.c4d"), b"OLD-V03")
        fake_c4d.STATE["doc"] = fake_c4d.make_doc(old_std)
        dlg._last_save = None
        dlg.refresh_state()
        check(dlg.GetString(dlg.ID_SCENE) == "旧工程", "旧标准工程内容解析: %r" % dlg.GetString(dlg.ID_SCENE))
        check("V03" in dlg.GetString(dlg.ID_CUR_DOC_BADGE), "旧标准 V03 徽标: %r" % dlg.GetString(dlg.ID_CUR_DOC_BADGE))
        fake_c4d.STATE["dialog_action"] = None
        dlg._save_project("major")
        legacy_simple = os.path.join(src_dir, "旧工程_%s.c4d" % mmdd)
        check(os.path.exists(legacy_simple), "旧标准另存简洁名: " + legacy_simple)
        check(open(old_std, "rb").read() == b"OLD-V03", "旧标准工程文件不被覆盖")
        check("已保存 · 简洁" in dlg.GetString(dlg.ID_CUR_DOC_BADGE), "另存后简洁徽标")

        # 产出简洁命名：手动渲染名去前缀 -> 内容名_MMDD 目录 + 前缀；第二次递增 _2
        dlg.SetString(dlg.ID_REN_CONTENT, "KHXM_动画")
        dlg.Command(dlg.ID_REN_CONTENT, None)
        ren_prev = dlg.GetString(dlg.ID_REN_PREVIEW)
        check(ren_prev.endswith("动画_%s_" % mmdd) and os.path.basename(os.path.dirname(ren_prev)) == "动画_%s" % mmdd,
              "简洁渲染目录/前缀预览: %r" % ren_prev)
        fake_c4d.STATE["dialog_action"] = None
        dlg._apply_render()
        rd = fake_c4d.STATE["doc"].GetActiveRenderData()
        path1 = rd[c4d_core.c4d.RDATA_PATH]
        dir1 = os.path.join(render_root, "动画_%s" % mmdd)
        check(path1 == os.path.join(dir1, "动画_%s_" % mmdd), "简洁渲染路径: %r" % path1)
        check(os.path.isdir(dir1), "简洁渲染目录创建: " + dir1)
        check(dlg.GetString(dlg.ID_REN_CONTENT) == "动画", "简洁输出字段同步内容名: %r" % dlg.GetString(dlg.ID_REN_CONTENT))
        fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
        check("已写入渲染路径" in fb and ("动画_%s_<帧号>" % mmdd) in fb and "04_CG三维工程\\04_渲染序列_RENDER" in fb,
              "简洁渲染反馈: %r" % fb)
        check(("CallCommand", 12161) in fake_c4d.STATE["calls"], "渲染设置命令调用")

        dlg.SetString(dlg.ID_REN_CONTENT, "动画")
        dlg.Command(dlg.ID_REN_CONTENT, None)
        ren_prev2 = dlg.GetString(dlg.ID_REN_PREVIEW)
        check(ren_prev2.endswith("动画_%s_2_" % mmdd) and os.path.basename(os.path.dirname(ren_prev2)) == "动画_%s_2" % mmdd,
              "已有渲染目录递增预览: %r" % ren_prev2)
        fake_c4d.STATE["dialog_action"] = None
        dlg._apply_render()
        path2 = rd[c4d_core.c4d.RDATA_PATH]
        dir2 = os.path.join(render_root, "动画_%s_2" % mmdd)
        check(path2 == os.path.join(dir2, "动画_%s_2_" % mmdd), "第二次简洁渲染路径 _2: %r" % path2)
        check(os.path.isdir(dir2) and os.path.isdir(dir1), "两次渲染目录均保留")
        check(("动画_%s_2_<帧号>" % mmdd) in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "第二次简洁渲染反馈")

        dlg.SetString(dlg.ID_REN_CONTENT, "客户输出")
        dlg.Command(dlg.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg._apply_render()
        path3 = rd[c4d_core.c4d.RDATA_PATH]
        check(os.path.basename(os.path.dirname(path3)) == "客户输出_%s" % mmdd and os.path.basename(path3) == "客户输出_%s_" % mmdd,
              "手动渲染名保留: %r" % path3)
        check(os.path.isdir(os.path.dirname(path3)), "手动渲染目录创建")

        # 旧版保存/渲染对话框同样读取工程/产出开关
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
        legacy_save = c4d_core.SaveCgDialog(fake_c4d.STATE["doc"])
        legacy_save.CreateLayout()
        legacy_save.InitValues()
        check(legacy_save.GetString(legacy_save.ID_SCENE) == "原场景", "legacy SaveCgDialog 解析旧标准名")
        legacy_save.SetString(legacy_save.ID_SCENE, "旧版手动")
        legacy_save.Command(legacy_save.ID_SCENE, None)
        legacy_target = legacy_save._compute_target_path()
        check(os.path.basename(legacy_target) == "旧版手动_%s.c4d" % mmdd, "legacy SaveCgDialog 简洁目标: %r" % legacy_target)
        check(os.path.basename(legacy_target) in legacy_save.GetString(legacy_save.ID_PREVIEW), "legacy 保存预览简洁名")
        legacy_save.Command(legacy_save.ID_BTN_SAVE, None)
        check(os.path.exists(legacy_target), "legacy 简洁保存落盘: " + legacy_target)
        check(open(src, "rb").read() == b"OLD-STANDARD", "legacy 保存不覆盖旧标准文件")

        reset_c4d_state(fake_c4d, fake_c4d.make_doc(legacy_target))
        legacy_ren = c4d_core.SetCgRenderDialog(fake_c4d.STATE["doc"])
        legacy_ren.CreateLayout()
        legacy_ren.InitValues()
        legacy_ren.SetString(legacy_ren.ID_CONTENT, "KHXM_图渲染")
        legacy_ren.Command(legacy_ren.ID_CONTENT, None)
        ltd, lpx = legacy_ren._compute_render_target()
        check(os.path.basename(ltd) == "图渲染_%s" % mmdd and os.path.basename(lpx) == "图渲染_%s_" % mmdd,
              "legacy 渲染简洁目标: %r %r" % (ltd, lpx))
        check(lpx in legacy_ren.GetString(legacy_ren.ID_PREVIEW), "legacy 渲染预览简洁前缀")
        legacy_ren.Command(legacy_ren.ID_BTN_APPLY, None)
        lrd = fake_c4d.STATE["doc"].GetActiveRenderData()
        check(lrd[c4d_core.c4d.RDATA_PATH] == lpx and os.path.isdir(ltd), "legacy 渲染写入简洁路径")
    finally:
        c4d_core.SaveNameDialog.Open = orig_open


def test_c4d_naming_four_combinations(c4d_core, fake_c4d):
    mmdd = today_mmdd()
    today8 = datetime.datetime.now().strftime("%Y%m%d")
    combos = [("SS", "simple", "simple"), ("TT", "standard", "standard"), ("ST", "simple", "standard"), ("TS", "standard", "simple")]
    for tag, eng, out in combos:
        env = make_tool_env("c4d_naming_combo_" + tag)
        set_naming_config(env, eng, out)
        proj = env.proj
        src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
        render_root = os.path.join(proj, "04_CG三维工程", "04_渲染序列_RENDER")
        src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
        orig_open = c4d_core.SaveNameDialog.Open
        c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)
        try:
            dlg = new_c4d_dialog(c4d_core)
            eng_content = "工程%s内容" % tag
            out_content = "产出%s内容" % tag
            dlg.SetString(dlg.ID_SCENE, eng_content)
            dlg.Command(dlg.ID_SCENE, None)
            sp = dlg.GetString(dlg.ID_SAVE_PREVIEW)
            if eng == "simple":
                check(("下次保存（简洁命名）：%s_%s.c4d" % (eng_content, mmdd)) in sp and "KHXM_CG" not in sp, tag + " 工程简洁预览: %r" % sp)
            else:
                check(("正式版：KHXM_CG_%s_V01_张三.c4d" % eng_content) in sp, tag + " 工程标准预览: %r" % sp)
            fake_c4d.STATE["dialog_action"] = None
            dlg._save_project("major")
            c4d_simple_path = os.path.join(src_dir, "%s_%s.c4d" % (eng_content, mmdd))
            c4d_std_path = os.path.join(src_dir, "KHXM_CG_%s_V01_张三.c4d" % eng_content)
            if eng == "simple":
                check(os.path.exists(c4d_simple_path) and not os.path.exists(c4d_std_path), tag + " 工程简洁落盘")
                check(("【已保存 · 正式版 (V+1)】" in dlg.GetString(dlg.ID_ACTION_FEEDBACK)) and
                      (os.path.basename(c4d_simple_path) in dlg.GetString(dlg.ID_ACTION_FEEDBACK)), tag + " 工程简洁反馈")
            else:
                check(os.path.exists(c4d_std_path) and not os.path.exists(c4d_simple_path), tag + " 工程标准落盘")
                check(("【已保存 · 正式版 (V+1)】" in dlg.GetString(dlg.ID_ACTION_FEEDBACK)) and
                      (os.path.basename(c4d_std_path) in dlg.GetString(dlg.ID_ACTION_FEEDBACK)), tag + " 工程标准反馈")

            dlg.SetString(dlg.ID_REN_CONTENT, out_content)
            dlg.Command(dlg.ID_REN_CONTENT, None)
            rp = dlg.GetString(dlg.ID_REN_PREVIEW)
            if out == "simple":
                exp_dir_name = "%s_%s" % (out_content, mmdd)
                exp_prefix_name = "%s_%s_" % (out_content, mmdd)
                check(os.path.basename(os.path.dirname(rp)) == exp_dir_name and os.path.basename(rp) == exp_prefix_name,
                      tag + " 产出简洁预览: %r" % rp)
            else:
                exp_dir_name = "%s_%s_01" % (today8, out_content)
                exp_prefix_name = "%s_01_" % out_content
                check(os.path.basename(os.path.dirname(rp)) == exp_dir_name and os.path.basename(rp) == exp_prefix_name,
                      tag + " 产出标准预览: %r" % rp)
            fake_c4d.STATE["dialog_action"] = None
            dlg._apply_render()
            rd = fake_c4d.STATE["doc"].GetActiveRenderData()
            path = rd[c4d_core.c4d.RDATA_PATH]
            exp_dir = os.path.join(render_root, exp_dir_name)
            check(path == os.path.join(exp_dir, exp_prefix_name), tag + " 产出落盘路径: %r" % path)
            check(os.path.isdir(exp_dir), tag + " 产出目录创建")
            check(dlg.GetString(dlg.ID_REN_CONTENT) == out_content, tag + " 产出字段同步: %r" % dlg.GetString(dlg.ID_REN_CONTENT))
            fb = dlg.GetString(dlg.ID_ACTION_FEEDBACK)
            check("已写入渲染路径" in fb and (exp_prefix_name + "<帧号>") in fb, tag + " 产出反馈: %r" % fb)
            opposite_name = ("%s_%s" % (out_content, mmdd)) if out == "standard" else ("%s_%s_01" % (today8, out_content))
            check(not os.path.exists(os.path.join(render_root, opposite_name)), tag + " 不应生成本模式外目录")
        finally:
            c4d_core.SaveNameDialog.Open = orig_open


def test_c4d_ledger_save_render_events(c4d_core, fake_c4d):
    """C4D 台账 2A：保存/渲染成功追加事件、失败不写、旧版对话框、模式、换行前缀、不可写与非标准。"""
    mmdd = today_mmdd()
    today8 = datetime.datetime.now().strftime("%Y%m%d")
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)
    try:
        # ---------- 1) 标准模式：保存 major（含取消不写/再次确认）+ 渲染 pending 递增 ----------
        env = make_tool_env("c4d_ledger_std")
        proj = env.proj
        src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
        src_rel = "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V01_张三.c4d"
        src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-C4D")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
        check(not ledger_of(proj)["exists"], "初始无台账")
        dlg = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        t0 = int(time.time() * 1000)
        dlg._save_project("major")
        t1 = int(time.time() * 1000)
        check("已保存 · 正式版 (V+1)" in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "标准保存成功反馈: %r" % dlg.GetString(dlg.ID_ACTION_FEEDBACK))
        info = ledger_of(proj)
        check_ledger_file_shape(info)
        check(len(info["events"]) == 1, "标准保存追加 1 条: %r" % info["lines"])
        check_event_line_compact(info, 0)
        ev = info["events"][0]
        check_event_base(ev, "c4d", "save", t0 - 2000, t1 + 2000)
        v02_rel = "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V02_张三.c4d"
        check(ev.get("saveMode") == "major" and ev.get("namingMode") == "standard", "save 事件模式字段: %r" % ev)
        check_source(ev.get("source"), src_rel, "C4D", "原场景", "V01")
        check_produced_file(ev.get("produced"), proj, v02_rel, "c4d", len(b"fake-c4d"))
        check(ev.get("note") == "", "save note 为空: %r" % ev.get("note"))
        check(set(ev.keys()) == {"v", "id", "at", "type", "host", "saveMode", "namingMode", "source", "produced", "note"}, "save 事件字段集合: %r" % sorted(ev.keys()))
        v02 = os.path.join(proj, *v02_rel.split("/"))
        check(os.path.isfile(v02) and open(src, "rb").read() == b"OLD-C4D", "V02 已生成且旧 V01 未被覆盖")

        # 60 秒内再次保存取消 -> 不追加台账
        before_raw = info["raw"]
        fake_c4d.STATE["question_fn"] = lambda msg: False
        fake_c4d.STATE["dialog_action"] = None
        dlg._save_project("major")
        check("已取消再次保存" in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "取消再次保存反馈: %r" % dlg.GetString(dlg.ID_ACTION_FEEDBACK))
        check(ledger_of(proj)["raw"] == before_raw, "取消保存不追加台账")

        # 确认再次保存 -> V03，source 取保存前 V02
        fake_c4d.STATE["question_fn"] = None
        fake_c4d.STATE["dialog_action"] = None
        dlg._save_project("major")
        info = ledger_of(proj)
        check(len(info["lines"]) == 2, "确认再次保存追加 1 条: %r" % info["lines"])
        ev2 = info["events"][1]
        check_event_base(ev2, "c4d", "save", ev["at"] - 1000, int(time.time() * 1000) + 2000)
        v03_rel = "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V03_张三.c4d"
        check_source(ev2.get("source"), v02_rel, "C4D", "原场景", "V02")
        check_produced_file(ev2.get("produced"), proj, v03_rel, "c4d", len(b"fake-c4d"))
        check(ev2.get("saveMode") == "major" and ev2.get("namingMode") == "standard", "第二次 save 模式字段: %r" % ev2)

        # 标准渲染：图渲染 -> 01；第二次 -> 02；source 当前 doc V03
        dlg.SetString(dlg.ID_REN_CONTENT, "图渲染")
        dlg.Command(dlg.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg._apply_render()
        check("已写入渲染路径" in dlg.GetString(dlg.ID_ACTION_FEEDBACK), "标准渲染成功反馈: %r" % dlg.GetString(dlg.ID_ACTION_FEEDBACK))
        info = ledger_of(proj)
        check(len(info["lines"]) == 3, "标准渲染追加 1 条: %r" % info["lines"])
        ev3 = info["events"][2]
        check_event_base(ev3, "c4d", "output", ev2["at"] - 1000, int(time.time() * 1000) + 2000)
        dir3_rel = "04_CG三维工程/04_渲染序列_RENDER/%s_图渲染_01" % today8
        check(os.path.isdir(os.path.join(proj, *dir3_rel.split("/"))), "标准渲染目录已建")
        check(ev3.get("action") == "cg_render" and ev3.get("state") == "pending" and ev3.get("namingMode") == "standard", "标准 output 字段: %r" % ev3)
        check(ev3.get("linkedBy") == "auto" and ev3.get("status") == "" and ev3.get("note") == "", "标准 output 默认字段: %r" % ev3)
        check_source(ev3.get("source"), v03_rel, "C4D", "原场景", "V03")
        check(ev3.get("produced") == {"kind": "sequence", "dir": dir3_rel, "prefix": "图渲染_01_"}, "标准 output produced: %r" % ev3.get("produced"))
        check(set(ev3.keys()) == {"v", "id", "at", "type", "host", "action", "state", "namingMode", "source", "produced", "status", "note", "linkedBy"}, "output 事件字段集合: %r" % sorted(ev3.keys()))

        fake_c4d.STATE["dialog_action"] = None
        dlg._apply_render()
        info = ledger_of(proj)
        check(len(info["lines"]) == 4, "第二次标准渲染追加 1 条: %r" % info["lines"])
        ev4 = info["events"][3]
        dir4_rel = "04_CG三维工程/04_渲染序列_RENDER/%s_图渲染_02" % today8
        check(ev4.get("produced") == {"kind": "sequence", "dir": dir4_rel, "prefix": "图渲染_02_"}, "第二次标准 output produced: %r" % ev4.get("produced"))
        check_source(ev4.get("source"), v03_rel, "C4D", "原场景", "V03")

        # ---------- 2) 简洁模式（缺省）：保存 major/draft + 渲染递增；source 简洁/草稿标签 ----------
        env_s = make_tool_env("c4d_ledger_simple")
        set_naming_config(env_s)  # 缺省 -> 简洁
        proj_s = env_s.proj
        src_dir_s = os.path.join(proj_s, "04_CG三维工程", "01_三维源工程")
        src_s = write_bytes(os.path.join(src_dir_s, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-SIMPLE")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_s))
        dlg_s = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        dlg_s._save_project("major")
        check("已保存 · 正式版 (V+1)" in dlg_s.GetString(dlg_s.ID_ACTION_FEEDBACK), "简洁保存成功反馈: %r" % dlg_s.GetString(dlg_s.ID_ACTION_FEEDBACK))
        simple_rel = "04_CG三维工程/01_三维源工程/原场景_%s.c4d" % mmdd
        simple_path = os.path.join(proj_s, *simple_rel.split("/"))
        check(os.path.isfile(simple_path) and open(src_s, "rb").read() == b"OLD-SIMPLE", "简洁保存生成新名且不覆盖旧标准文件: " + simple_path)
        info_s = ledger_of(proj_s)
        check_ledger_file_shape(info_s)
        check(len(info_s["events"]) == 1, "简洁保存追加 1 条: %r" % info_s["lines"])
        evs1 = info_s["events"][0]
        check_event_base(evs1, "c4d", "save", int(time.time() * 1000) - 10000, int(time.time() * 1000) + 2000)
        check(evs1.get("saveMode") == "major" and evs1.get("namingMode") == "simple", "简洁 save 模式字段: %r" % evs1)
        check_source(evs1.get("source"), "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V01_张三.c4d", "C4D", "原场景", "V01")
        check_produced_file(evs1.get("produced"), proj_s, simple_rel, "c4d", len(b"fake-c4d"))

        dlg_s.SetString(dlg_s.ID_REN_CONTENT, "KHXM_动画")
        dlg_s.Command(dlg_s.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg_s._apply_render()
        info_s = ledger_of(proj_s)
        check(len(info_s["events"]) == 2, "简洁渲染追加 1 条: %r" % info_s["lines"])
        evs2 = info_s["events"][1]
        check_event_base(evs2, "c4d", "output", evs1["at"] - 1000, int(time.time() * 1000) + 2000)
        dir_s1_rel = "04_CG三维工程/04_渲染序列_RENDER/动画_%s" % mmdd
        check(evs2.get("action") == "cg_render" and evs2.get("state") == "pending" and evs2.get("namingMode") == "simple", "简洁 output 字段: %r" % evs2)
        check_source(evs2.get("source"), simple_rel, "C4D", "原场景", "简洁")
        check(evs2.get("produced") == {"kind": "sequence", "dir": dir_s1_rel, "prefix": "动画_%s_" % mmdd}, "简洁 output produced: %r" % evs2.get("produced"))

        fake_c4d.STATE["dialog_action"] = None
        dlg_s._apply_render()
        info_s = ledger_of(proj_s)
        evs3 = info_s["events"][2]
        dir_s2_rel = "04_CG三维工程/04_渲染序列_RENDER/动画_%s_2" % mmdd
        check(evs3.get("produced") == {"kind": "sequence", "dir": dir_s2_rel, "prefix": "动画_%s_2_" % mmdd}, "第二次简洁 output produced: %r" % evs3.get("produced"))
        check_source(evs3.get("source"), simple_rel, "C4D", "原场景", "简洁")

        # 简洁草稿保存：目录隔离 00_测试草稿，source 仍为当前简洁工程，namingMode simple
        fake_c4d.STATE["dialog_action"] = None
        dlg_s._save_project("draft")
        info_s = ledger_of(proj_s)
        check(len(info_s["events"]) == 4, "简洁草稿追加 1 条: %r" % info_s["lines"])
        evs4 = info_s["events"][3]
        check_event_base(evs4, "c4d", "save", evs3["at"] - 1000, int(time.time() * 1000) + 2000)
        draft_s_rel = "04_CG三维工程/01_三维源工程/00_测试草稿/原场景_%s.c4d" % mmdd
        check(evs4.get("saveMode") == "draft" and evs4.get("namingMode") == "simple", "简洁草稿 save 模式字段: %r" % evs4)
        check_source(evs4.get("source"), simple_rel, "C4D", "原场景", "简洁")
        check_produced_file(evs4.get("produced"), proj_s, draft_s_rel, "c4d", len(b"fake-c4d"))

        # ---------- 3) 混合开关：工程 standard / 产出 simple 各自独立写入 namingMode ----------
        env_m = make_tool_env("c4d_ledger_mixed")
        set_naming_config(env_m, "standard", "simple")
        proj_m = env_m.proj
        src_dir_m = os.path.join(proj_m, "04_CG三维工程", "01_三维源工程")
        src_m = write_bytes(os.path.join(src_dir_m, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-MIX")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_m))
        dlg_m = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        dlg_m._save_project("major")
        dlg_m.SetString(dlg_m.ID_REN_CONTENT, "混合输出")
        dlg_m.Command(dlg_m.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg_m._apply_render()
        info_m = ledger_of(proj_m)
        check(len(info_m["events"]) == 2, "混合模式追加 2 条: %r" % info_m["lines"])
        check(info_m["events"][0].get("namingMode") == "standard" and info_m["events"][0].get("saveMode") == "major", "混合工程 standard: %r" % info_m["events"][0])
        check(info_m["events"][1].get("namingMode") == "simple" and info_m["events"][1].get("action") == "cg_render", "混合产出 simple: %r" % info_m["events"][1])
        check(info_m["events"][1].get("produced") == {"kind": "sequence", "dir": "04_CG三维工程/04_渲染序列_RENDER/混合输出_%s" % mmdd, "prefix": "混合输出_%s_" % mmdd}, "混合产出 produced: %r" % info_m["events"][1].get("produced"))

        # ---------- 4) 无来源/外部工程：保存 source=null；渲染无来源跳过（仍成功） ----------
        env_u = make_tool_env("c4d_ledger_nosrc")
        proj_u = env_u.proj
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(""))
        dlg_u = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        dlg_u._save_project("major")
        check("已保存 · 正式版 (V+1)" in dlg_u.GetString(dlg_u.ID_ACTION_FEEDBACK), "未保存文档保存成功: %r" % dlg_u.GetString(dlg_u.ID_ACTION_FEEDBACK))
        info_u = ledger_of(proj_u)
        check_ledger_file_shape(info_u)
        check(len(info_u["events"]) == 1 and info_u["events"][0].get("source") is None, "无来源保存 source=null: %r" % info_u["events"])
        v01_rel_u = "04_CG三维工程/01_三维源工程/KHXM_CG_主场景_V01_张三.c4d"
        check_produced_file(info_u["events"][0].get("produced"), proj_u, v01_rel_u, "c4d", len(b"fake-c4d"))
        # 渲染前把文档路径清空（无来源）：仍写入渲染路径、反馈成功，但不追加 output 事件
        fake_c4d.STATE["doc"].SetDocumentPath("")
        fake_c4d.STATE["doc"].SetDocumentName("Untitled 1")
        dlg_u.SetString(dlg_u.ID_REN_CONTENT, "无来源渲染")
        dlg_u.Command(dlg_u.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg_u._apply_render()
        check("已写入渲染路径" in dlg_u.GetString(dlg_u.ID_ACTION_FEEDBACK), "无来源渲染仍成功: %r" % dlg_u.GetString(dlg_u.ID_ACTION_FEEDBACK))
        check(os.path.isdir(os.path.join(proj_u, "04_CG三维工程", "04_渲染序列_RENDER", "%s_无来源渲染_01" % today8)), "无来源渲染目录已建")
        check(len(ledger_of(proj_u)["lines"]) == 1, "无来源渲染不写 output 事件")
        # 渲染失败（无渲染设置）：不追加
        fake_c4d.STATE["doc"]._active_rd = False
        fake_c4d.STATE["dialog_action"] = None
        dlg_u._apply_render()
        check("输出失败" in dlg_u.GetString(dlg_u.ID_ACTION_FEEDBACK), "渲染失败反馈: %r" % dlg_u.GetString(dlg_u.ID_ACTION_FEEDBACK))
        check(len(ledger_of(proj_u)["lines"]) == 1, "渲染失败不写 output 事件")
        fake_c4d.STATE["doc"]._active_rd = True

        # ---------- 5) 保存失败（返回 False / 未生成文件）：不写台账 ----------
        env_f = make_tool_env("c4d_ledger_fail")
        proj_f = env_f.proj
        src_dir_f = os.path.join(proj_f, "04_CG三维工程", "01_三维源工程")
        src_f = write_bytes(os.path.join(src_dir_f, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-FAIL")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_f))
        dlg_f = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["save_fn"] = lambda doc, target: False
        fake_c4d.STATE["dialog_action"] = None
        dlg_f._save_project("major")
        check("保存失败" in dlg_f.GetString(dlg_f.ID_ACTION_FEEDBACK), "保存失败反馈: %r" % dlg_f.GetString(dlg_f.ID_ACTION_FEEDBACK))
        check(not ledger_of(proj_f)["exists"], "保存返回 False 不创建台账")
        fake_c4d.STATE["save_fn"] = lambda doc, target: True  # 返回成功但未生成文件
        fake_c4d.STATE["dialog_action"] = None
        dlg_f._save_project("major")
        check("保存失败" in dlg_f.GetString(dlg_f.ID_ACTION_FEEDBACK), "缺文件失败反馈: %r" % dlg_f.GetString(dlg_f.ID_ACTION_FEEDBACK))
        check(not ledger_of(proj_f)["exists"], "保存缺目标文件不创建台账")
        fake_c4d.STATE["save_fn"] = None

        # ---------- 6) 既有台账无结尾换行：追加前补 LF；旧行原样保留 ----------
        env_p = make_tool_env("c4d_ledger_prefix")
        proj_p = env_p.proj
        src_dir_p = os.path.join(proj_p, "04_CG三维工程", "01_三维源工程")
        src_p = write_bytes(os.path.join(src_dir_p, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-PFX")
        old_line = '{"v":1,"type":"legacy","note":"旧行保留"}'
        with open(os.path.join(proj_p, ".project_ledger.ndjson"), "wb") as lf:
            lf.write(old_line.encode("utf-8"))  # 无结尾 \n
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_p))
        dlg_p = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        dlg_p._save_project("major")
        info_p = ledger_of(proj_p)
        check_ledger_file_shape(info_p)
        check(len(info_p["lines"]) == 2 and info_p["lines"][0] == old_line, "无换行前缀保留旧行: %r" % info_p["lines"])
        check(info_p["raw"].startswith((old_line + "\n").encode("utf-8")), "追加前补一个 LF: %r" % info_p["raw"][:80])
        check(info_p["events"][1].get("type") == "save" and info_p["events"][1].get("host") == "c4d", "前缀后新事件正确")
        # 台账已以换行结尾后再渲染：不产生空行
        dlg_p.SetString(dlg_p.ID_REN_CONTENT, "前缀渲染")
        dlg_p.Command(dlg_p.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg_p._apply_render()
        info_p = ledger_of(proj_p)
        check(len(info_p["lines"]) == 3 and "\n\n" not in info_p["text"], "已有换行不再补空行: %r" % info_p["text"])

        # ---------- 7) 台账不可写（路径被目录占用）：保存/渲染仍成功 ----------
        env_w = make_tool_env("c4d_ledger_unwritable")
        proj_w = env_w.proj
        src_dir_w = os.path.join(proj_w, "04_CG三维工程", "01_三维源工程")
        src_w = write_bytes(os.path.join(src_dir_w, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-UNW")
        os.makedirs(os.path.join(proj_w, ".project_ledger.ndjson"), exist_ok=True)
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_w))
        dlg_w = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        dlg_w._save_project("major")
        check("已保存 · 正式版 (V+1)" in dlg_w.GetString(dlg_w.ID_ACTION_FEEDBACK), "台账不可写仍保存成功: %r" % dlg_w.GetString(dlg_w.ID_ACTION_FEEDBACK))
        check(os.path.isfile(os.path.join(src_dir_w, "KHXM_CG_原场景_V02_张三.c4d")), "台账不可写仍生成 V02")
        dlg_w.SetString(dlg_w.ID_REN_CONTENT, "不可写渲染")
        dlg_w.Command(dlg_w.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg_w._apply_render()
        check("已写入渲染路径" in dlg_w.GetString(dlg_w.ID_ACTION_FEEDBACK), "台账不可写仍写入渲染路径: %r" % dlg_w.GetString(dlg_w.ID_ACTION_FEEDBACK))
        check(os.path.isdir(os.path.join(proj_w, "04_CG三维工程", "04_渲染序列_RENDER", "%s_不可写渲染_01" % today8)), "台账不可写仍建渲染目录")

        # ---------- 8) 旧版对话框（SaveCgDialog / SetCgRenderDialog）：同样写台账 ----------
        env_l = make_tool_env("c4d_ledger_legacy")
        proj_l = env_l.proj
        src_dir_l = os.path.join(proj_l, "04_CG三维工程", "01_三维源工程")
        src_l = write_bytes(os.path.join(src_dir_l, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-LEGACY")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_l))
        legacy_save = c4d_core.SaveCgDialog(fake_c4d.STATE["doc"])
        legacy_save.CreateLayout()
        legacy_save.InitValues()
        legacy_save.SetString(legacy_save.ID_SCENE, "旧版台账")
        legacy_save.Command(legacy_save.ID_SCENE, None)
        legacy_target = legacy_save._compute_target_path()
        legacy_save.Command(legacy_save.ID_BTN_SAVE, None)
        check(os.path.isfile(legacy_target), "旧版保存落盘: " + str(legacy_target))
        info_l = ledger_of(proj_l)
        check_ledger_file_shape(info_l)
        check(len(info_l["events"]) == 1, "旧版保存追加 1 条: %r" % info_l["lines"])
        evl1 = info_l["events"][0]
        check_event_base(evl1, "c4d", "save", int(time.time() * 1000) - 10000, int(time.time() * 1000) + 2000)
        check(evl1.get("saveMode") == "major" and evl1.get("namingMode") == "standard", "旧版 save 模式字段: %r" % evl1)
        legacy_rel = "04_CG三维工程/01_三维源工程/KHXM_CG_旧版台账_V01_张三.c4d"
        check_source(evl1.get("source"), "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V01_张三.c4d", "C4D", "原场景", "V01")
        check_produced_file(evl1.get("produced"), proj_l, legacy_rel, "c4d", len(b"fake-c4d"))

        legacy_ren = c4d_core.SetCgRenderDialog(fake_c4d.STATE["doc"])
        legacy_ren.CreateLayout()
        legacy_ren.InitValues()
        legacy_ren.SetString(legacy_ren.ID_CONTENT, "图渲染")
        legacy_ren.Command(legacy_ren.ID_CONTENT, None)
        ltd, lpx = legacy_ren._compute_render_target()
        legacy_ren.Command(legacy_ren.ID_BTN_APPLY, None)
        info_l = ledger_of(proj_l)
        check(len(info_l["lines"]) == 2, "旧版渲染追加 1 条: %r" % info_l["lines"])
        evl2 = info_l["events"][1]
        check_event_base(evl2, "c4d", "output", evl1["at"] - 1000, int(time.time() * 1000) + 2000)
        ldir_rel = os.path.relpath(ltd, proj_l).replace("\\", "/")
        check(evl2.get("action") == "cg_render" and evl2.get("state") == "pending" and evl2.get("namingMode") == "standard", "旧版 output 字段: %r" % evl2)
        check(evl2.get("linkedBy") == "auto" and evl2.get("status") == "" and evl2.get("note") == "", "旧版 output 默认字段: %r" % evl2)
        check_source(evl2.get("source"), legacy_rel, "C4D", "旧版台账", "V01")
        check(evl2.get("produced") == {"kind": "sequence", "dir": ldir_rel, "prefix": os.path.basename(lpx)}, "旧版 output produced: %r / %r" % (evl2.get("produced"), lpx))

        # 旧版保存失败：不追加
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_l))
        legacy_fail = c4d_core.SaveCgDialog(fake_c4d.STATE["doc"])
        legacy_fail.CreateLayout()
        legacy_fail.InitValues()
        fake_c4d.STATE["save_fn"] = lambda doc, target: False
        legacy_fail.SetString(legacy_fail.ID_SCENE, "旧版失败")
        legacy_fail.Command(legacy_fail.ID_SCENE, None)
        before_l = info_l["raw"]
        legacy_fail.Command(legacy_fail.ID_BTN_SAVE, None)
        check(any("保存失败" in m for m in fake_c4d.STATE["messages"]), "旧版失败提示")
        check(ledger_of(proj_l)["raw"] == before_l, "旧版保存失败不追加台账")
        fake_c4d.STATE["save_fn"] = None

        # ---------- 9) 非标准项目（无 .project_spec.json 且目录名不匹配 P#_YYYYMMDD_）：不写台账 ----------
        env_n = make_raw_tool_env("c4d_ledger_nonstd", "杂项项目_非标准", with_meta=False)
        proj_n = env_n.proj
        src_dir_n = os.path.join(proj_n, "04_CG三维工程", "01_三维源工程")
        src_n = write_bytes(os.path.join(src_dir_n, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-NONSTD")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_n))
        dlg_n = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        dlg_n._save_project("major")
        check("已保存 · 正式版 (V+1)" in dlg_n.GetString(dlg_n.ID_ACTION_FEEDBACK), "非标准项目保存仍成功: %r" % dlg_n.GetString(dlg_n.ID_ACTION_FEEDBACK))
        new_files_n = [fn for fn in os.listdir(src_dir_n) if fn.endswith(".c4d") and fn != "KHXM_CG_原场景_V01_张三.c4d"]
        check(len(new_files_n) == 1, "非标准项目仍落盘新版本: %r" % new_files_n)
        dlg_n.SetString(dlg_n.ID_REN_CONTENT, "非标准渲染")
        dlg_n.Command(dlg_n.ID_REN_CONTENT, None)
        fake_c4d.STATE["dialog_action"] = None
        dlg_n._apply_render()
        check("已写入渲染路径" in dlg_n.GetString(dlg_n.ID_ACTION_FEEDBACK), "非标准项目渲染仍成功: %r" % dlg_n.GetString(dlg_n.ID_ACTION_FEEDBACK))
        check(os.path.isdir(os.path.join(proj_n, "04_CG三维工程", "04_渲染序列_RENDER", "%s_非标准渲染_01" % today8)), "非标准项目仍建渲染目录")
        check(not os.path.exists(os.path.join(proj_n, ".project_ledger.ndjson")), "非标准项目不创建台账")

        # 无 .project_spec.json 但目录名匹配 P#_YYYYMMDD_：视为标准项目，正常写台账
        env_b = make_raw_tool_env("c4d_ledger_bname", "P102_20261219_星河_无标识", with_meta=False)
        proj_b = env_b.proj
        src_dir_b = os.path.join(proj_b, "04_CG三维工程", "01_三维源工程")
        src_b = write_bytes(os.path.join(src_dir_b, "KHXM_CG_原场景_V01_张三.c4d"), b"OLD-BNAME")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src_b))
        dlg_b = new_c4d_dialog(c4d_core)
        fake_c4d.STATE["dialog_action"] = None
        dlg_b._save_project("major")
        check("已保存 · 正式版 (V+1)" in dlg_b.GetString(dlg_b.ID_ACTION_FEEDBACK), "目录名标准项目保存成功: %r" % dlg_b.GetString(dlg_b.ID_ACTION_FEEDBACK))
        info_b = ledger_of(proj_b)
        check_ledger_file_shape(info_b)
        check(len(info_b["events"]) == 1 and info_b["events"][0].get("type") == "save", "目录名标准项目写台账: %r" % info_b["lines"])
        new_files_b = [fn for fn in os.listdir(src_dir_b) if fn.endswith(".c4d") and fn != "KHXM_CG_原场景_V01_张三.c4d"]
        check(len(new_files_b) == 1, "目录名标准项目生成一个 V02 文件: %r" % new_files_b)
        b_rel = "04_CG三维工程/01_三维源工程/" + new_files_b[0]
        check_source(info_b["events"][0].get("source"), "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V01_张三.c4d", "C4D", "原场景", "V01")
        check_produced_file(info_b["events"][0].get("produced"), proj_b, b_rel, "c4d", len(b"fake-c4d"))
    finally:
        c4d_core.SaveNameDialog.Open = orig_open


# ============================================================================
# Blender helpers
# ============================================================================
def reset_blender_globals(helper):
    helper._LAST_SYNCED_FILEPATH = None
    helper._APPLIED_CONFIG_SIG = None
    helper._LAST_PROJECTS_ROOT = None
    helper._MANUAL_PROJECT_PATH = ""
    helper._LAST_SAVE = None
    helper._SAVE_BUSY = False
    helper._SAVE_EXECUTING = False
    helper._RENDER_BUSY = False
    helper._RENDER_EXECUTING = False
    helper._SCENE_NAME_EDITED = False
    helper._RENDER_CONTENT_EDITED = False
    helper._SETTING_NAME_FIELDS = False
    helper._IN_SYNC = False
    helper._AUTO_SCENE_NAME = "主场景"
    helper._AUTO_RENDER_CONTENT = "场景渲染"
    helper._DRAFT_FOLDER_NAME = "00_测试草稿"
    helper._PROJECTS_BY_PATH = {}
    helper._PROJECT_ENUM_CACHE = [("__NONE__", "（未发现受管项目，请先用桌面端创建）", "", 0)]
    helper._PROJECT_SOURCE_LABEL = "来源：未关联项目"
    helper._LOADED_NOTE = ""
    helper._LOADED_STAR = ""
    helper._LOADED_KEY = ""
    helper._PENDING_OVERWRITE = None
    helper._EDIT_DIALOG_BASE = None
    BLENDER_STATE["save_fn"] = None
    BLENDER_STATE["save_calls"] = []
    _BLENDER_REPORTS.clear()


class FakeRender:
    def __init__(self):
        self.filepath = ""


class FakeScene:
    def __init__(self):
        self.render = FakeRender()
        self.use_nodes = False
        self.node_tree = None


class FakeArea:
    def __init__(self, atype="VIEW_3D"):
        self.type = atype
        self.spaces = []


class FakeScreen:
    def __init__(self):
        self.areas = [FakeArea("PROPERTIES")]


class FakeLayout:
    def __init__(self, entries=None):
        self.entries = entries if entries is not None else []
        self.alert = False

    def _child(self):
        return FakeLayout(self.entries)

    def box(self):
        self.entries.append(("box", ""))
        return self._child()

    def row(self, align=False):
        return self._child()

    def column(self, align=False):
        return self._child()

    def label(self, text="", icon=None):
        self.entries.append(("label", text, icon))
        return self

    def prop(self, obj, attr, text=None, icon=None, toggle=False):
        self.entries.append(("prop", attr, text))
        return self

    def operator(self, idname, text="", icon=None):
        self.entries.append(("operator", idname, text))
        return self

    def template_list(self, *a, **k):
        self.entries.append(("template_list", "", ""))
        return self

    def texts(self):
        out = []
        for e in self.entries:
            if e[0] == "label":
                out.append(e[1] or "")
        return out


class FakeWM:
    def __init__(self, props):
        self.pst_props = props
        self.dialogs = []

    def invoke_props_dialog(self, operator, width=560):
        self.dialogs.append(operator)
        return {"RUNNING_MODAL"}


class FakeContext:
    def __init__(self, props):
        self.window_manager = FakeWM(props)
        self.scene = FakeScene()
        self.screen = FakeScreen()


def fresh_blender_env(helper, fake_bpy, prefix, initial_fp="", proj=None, tool_env=None):
    if tool_env is None:
        tool_env = make_tool_env(prefix)
    reset_blender_globals(helper)
    fake_bpy.data.filepath = initial_fp or ""
    props = helper.PST_WindowProperties()
    ctx = FakeContext(props)
    fake_bpy.context = ctx
    # inner functions use bpy.context and fake bpy module attributes
    helper.bpy = fake_bpy
    helper.sync_all_state(ctx, force_reset_fields=True)
    return SimpleNamespace(ctx=ctx, props=props, env=tool_env, proj=proj or tool_env.proj, fake_bpy=fake_bpy, helper=helper)


def bl_panel_texts(helper, ctx):
    panel = helper.PST_PT_MainPanel()
    panel.layout = FakeLayout()
    panel.draw(ctx)
    return panel.layout.texts()


def test_blender_manual_names_refresh_and_dialog(bl_core, helper, fake_bpy):
    env = make_tool_env("bl_manual")
    proj = env.proj
    src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"))
    se = fresh_blender_env(helper, fake_bpy, "bl_manual_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx
    check(props.scene_name == "原场景", "initial scene parsed: %r" % props.scene_name)
    check(props.render_content == "原场景", "initial render parsed: %r" % props.render_content)
    check("已保存" in props.feedback_text or props.feedback_text == "", "feedback cleared on initial load")
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · V01" in t for t in texts), "panel badge saved: %r" % texts)
    check(any("KHXM_CG_原场景_V01_张三.blend" in t for t in texts), "panel shows current filename: %r" % texts)

    # manual edit + refresh must preserve names
    props.scene_name = "客户A精修"
    props.render_content = "客户A输出"
    check(helper._SCENE_NAME_EDITED and helper._RENDER_CONTENT_EDITED, "update callbacks mark edited")
    helper.PST_OT_RefreshAll().execute(ctx)
    helper.sync_all_state(ctx, force_reset_fields=False, reload_note=True)
    check(props.scene_name == "客户A精修", "manual scene survives refresh: %r" % props.scene_name)
    check(props.render_content == "客户A输出", "manual render survives refresh: %r" % props.render_content)

    # save dialog initial = manual field; final filename uses dialog's final name
    op = helper.PST_OT_SaveBlendSpec()
    res = op.invoke(ctx, None)
    check(res == {"RUNNING_MODAL"} and op in ctx.window_manager.dialogs, "save dialog invoked")
    check(op.save_name == "客户A精修", "save dialog initial: %r" % op.save_name)
    # draw duplicate confirm absent; normal dialog draw should show target using manual name
    op.layout = FakeLayout()
    op.draw(ctx)
    check(any("客户A精修" in t for t in op.layout.texts()), "dialog preview uses manual name")
    op.save_name = "最终场景名"
    res = op.execute(ctx)
    check(res == {"FINISHED"}, "save finished")
    expected = os.path.join(src_dir, "KHXM_CG_最终场景名_V01_张三.blend")
    check(os.path.exists(expected), "major file created: " + expected)
    check(props.scene_name == "最终场景名", "panel synced to final dialog name: %r" % props.scene_name)
    check(props.feedback_kind == "success", "success feedback kind")
    check("已保存工程" in props.feedback_text and "KHXM_CG_最终场景名_V01_张三.blend" in props.feedback_text, "save feedback text: %r" % props.feedback_text)
    check("04_CG三维工程\\01_三维源工程" in props.feedback_detail, "save feedback dir: %r" % props.feedback_detail)
    check(":" in props.feedback_detail, "save feedback time: %r" % props.feedback_detail)
    check("已规范保存" in props.status_text, "status text success")
    check(op._reports and any("INFO" in "".join(r[0]) for r in op._reports), "INFO report")

    # post-save refresh preserves names and badge updates to new version
    helper.sync_all_state(ctx, force_reset_fields=False, reload_note=True)
    check(props.scene_name == "最终场景名", "saved final scene survives post-save refresh")
    check(props.render_content == "客户A输出", "manual render preserved after save sync: %r" % props.render_content)
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · V01" in t for t in texts), "badge after save V01: %r" % texts)
    check(any("已保存工程" in t for t in texts), "feedback stays visible in panel: %r" % texts)

    # render dialog initial uses manual render name; final output uses final value
    props.render_content = "客户A输出"
    helper.sync_all_state(ctx, force_reset_fields=False)
    check(props.render_content == "客户A输出", "manual render before render action")
    rop = helper.PST_OT_ApplyRenderPath()
    res = rop.invoke(ctx, None)
    check(res == {"RUNNING_MODAL"} and rop in ctx.window_manager.dialogs, "render dialog invoked")
    check(rop.render_name == "客户A输出", "render dialog initial: %r" % rop.render_name)
    rop.render_name = "渲染名X"
    res = rop.execute(ctx)
    check(res == {"FINISHED"}, "render apply finished")
    fpath = ctx.scene.render.filepath
    check("渲染名X" in fpath and fpath.endswith("渲染名X_01_"), "render filepath: %r" % fpath)
    check(os.path.isdir(os.path.dirname(fpath)), "render dir created")
    check(props.render_content == "渲染名X", "panel render synced to final render name")
    check(props.feedback_kind == "success", "render success feedback kind")
    check("已写入渲染路径" in props.feedback_text and "渲染名X" in props.feedback_text and "<帧号>" in props.feedback_text, "render feedback: %r" % props.feedback_text)
    check("04_CG三维工程\\04_渲染序列_RENDER" in props.feedback_detail, "render feedback dir: %r" % props.feedback_detail)

    # switch document: old manual names must not leak; badge updates live
    other = write_bytes(os.path.join(src_dir, "KHXM_CG_新场景_V03_张三.blend"))
    fake_bpy.data.filepath = other
    helper.sync_all_state(ctx, force_reset_fields=False)
    check(props.scene_name == "新场景", "doc switch resets scene: %r" % props.scene_name)
    check(props.render_content == "新场景", "doc switch resets render: %r" % props.render_content)
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · V03" in t for t in texts) and any("KHXM_CG_新场景_V03_张三.blend" in t for t in texts), "badge after switch: %r" % texts)
    check(props.feedback_text == "", "feedback cleared on doc switch")

    # project switch resets manual names
    props.scene_name = "临时手填"
    helper.sync_all_state(ctx, force_reset_fields=False)
    check(props.scene_name == "临时手填", "manual before project switch")
    helper._on_project_changed(props, ctx)
    check(props.scene_name == "新场景", "project switch resets scene: %r" % props.scene_name)


def test_blender_recent_save_confirm_and_double_click(bl_core, helper, fake_bpy):
    env = make_tool_env("bl_dup")
    src_dir = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"))
    se = fresh_blender_env(helper, fake_bpy, "bl_dup_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx

    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(ctx, None)
    op.save_name = ""
    res = op.execute(ctx)
    check(res == {"FINISHED"}, "first save finished")
    first = os.path.join(src_dir, "KHXM_CG_主场景_V01_张三.blend")
    check(os.path.exists(first), "first save file: " + first)

    # second invoke within 60s -> confirm flag + draw warning; cancel -> no file, busy reset
    op2 = helper.PST_OT_SaveBlendSpec()
    op2.invoke(ctx, None)
    check(op2._confirm_recent is True, "recent confirm flag set")
    check(op2._last_saved_name == "KHXM_CG_主场景_V01_张三.blend", "last saved name listed")
    op2.layout = FakeLayout()
    op2.draw(ctx)
    texts = op2.layout.texts()
    check(any("刚才已保存为" in t and "KHXM_CG_主场景_V01_张三.blend" in t for t in texts), "dup warning last name: %r" % texts)
    check(any("再次保存会生成" in t and "KHXM_CG_主场景_V02_张三.blend" in t for t in texts), "dup warning predicted name: %r" % texts)
    check(any("取消" in t for t in texts), "dup warning mentions cancel")
    op2.cancel(ctx)
    check(helper._SAVE_BUSY is False, "cancel resets busy")
    check(not os.path.exists(os.path.join(src_dir, "KHXM_CG_主场景_V02_张三.blend")), "cancel creates no file")

    # confirm -> save proceeds (new op)
    op3 = helper.PST_OT_SaveBlendSpec()
    op3.invoke(ctx, None)
    check(op3._confirm_recent is True, "confirm op recent flag")
    op3.save_name = "确认后"
    res = op3.execute(ctx)
    check(res == {"FINISHED"}, "confirm save finished")
    check(os.path.exists(os.path.join(src_dir, "KHXM_CG_确认后_V01_张三.blend")), "confirm creates new version")

    # after >60s no recent warning
    helper._LAST_SAVE["time"] = time.time() - (helper.RECENT_SAVE_CONFIRM_SECONDS + 5)
    op4 = helper.PST_OT_SaveBlendSpec()
    op4.invoke(ctx, None)
    check(op4._confirm_recent is False, "no recent warning after cooldown")
    op4.cancel(ctx)

    # busy guard: second invoke while dialog open is cancelled, no dialog opened
    op5 = helper.PST_OT_SaveBlendSpec()
    res5 = op5.invoke(ctx, None)
    check(res5 == {"RUNNING_MODAL"}, "invoke opens dialog")
    wm_before = len(ctx.window_manager.dialogs)
    op6 = helper.PST_OT_SaveBlendSpec()
    res6 = op6.invoke(ctx, None)
    check(res6 == {"CANCELLED"}, "second invoke blocked while busy")
    check(len(ctx.window_manager.dialogs) == wm_before, "no second dialog while busy")
    op5.cancel(ctx)
    check(helper._SAVE_BUSY is False, "cancel clears busy")

    # reentrant execute while saving blocked via _SAVE_EXECUTING
    reentrant = {"res": None}
    def save_hook(filepath):
        inner = helper.PST_OT_SaveBlendSpec()
        inner.save_name = "重入"
        reentrant["res"] = inner.execute(ctx)
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, "wb") as f:
            f.write(b"fake-blend")
        fake_bpy.data.filepath = filepath
        return {"FINISHED"}
    BLENDER_STATE["save_fn"] = save_hook
    op7 = helper.PST_OT_SaveBlendSpec()
    op7.invoke(ctx, None)
    op7.save_name = "重入外层"
    res7 = op7.execute(ctx)
    check(res7 == {"FINISHED"}, "outer save finished")
    check(reentrant["res"] == {"CANCELLED"}, "reentrant execute blocked: %r" % (reentrant["res"],))
    BLENDER_STATE["save_fn"] = None


def test_blender_failure_and_badge_states(bl_core, helper, fake_bpy):
    env = make_tool_env("bl_fail")
    src_dir = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"))
    se = fresh_blender_env(helper, fake_bpy, "bl_fail_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx

    # badge parsing: unsaved / external / draft / VF / minor V01_03
    fake_bpy.data.filepath = ""
    helper.sync_all_state(ctx, force_reset_fields=True)
    info = helper._current_doc_badge_info(ctx, props)
    check(info["state"] == "unsaved" and "未保存" in info["headline"], "unsaved badge: %r" % info)
    check(props.scene_name == "主场景" and props.render_content == "场景渲染", "unsaved defaults")
    texts = bl_panel_texts(helper, ctx)
    check(any("未保存" in t for t in texts), "panel unsaved warning: %r" % texts)

    ext = write_bytes(os.path.join(env.base, "outside", "随便工程.blend"))
    fake_bpy.data.filepath = ext
    helper.sync_all_state(ctx, force_reset_fields=True)
    info = helper._current_doc_badge_info(ctx, props)
    check(info["state"] == "external" and "不属于受管项目" in info["headline"], "external badge: %r" % info)

    draft = write_bytes(os.path.join(src_dir, "00_测试草稿", "草稿A_%s_01.blend" % TODAY))
    fake_bpy.data.filepath = draft
    helper.sync_all_state(ctx, force_reset_fields=True)
    info = helper._current_doc_badge_info(ctx, props)
    check(info["state"] == "saved" and info["version"] == "测试草稿", "draft badge: %r" % info)
    check(props.scene_name == "草稿A", "draft scene parsed from date seq file: %r" % props.scene_name)

    vf = write_bytes(os.path.join(src_dir, "KHXM_CG_主场景_VF_张三.blend"))
    fake_bpy.data.filepath = vf
    helper.sync_all_state(ctx, force_reset_fields=True)
    check(helper._current_doc_badge_info(ctx, props)["version"] == "VF", "vf badge")

    minor = write_bytes(os.path.join(src_dir, "KHXM_CG_主场景_V01_03_张三.blend"))
    fake_bpy.data.filepath = minor
    helper.sync_all_state(ctx, force_reset_fields=True)
    check(helper._current_doc_badge_info(ctx, props)["version"] == "V01_03", "minor badge")

    # save failure: exception
    se = fresh_blender_env(helper, fake_bpy, "bl_fail_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx
    def boom(filepath):
        raise RuntimeError("disk full")
    BLENDER_STATE["save_fn"] = boom
    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(ctx, None)
    op.save_name = "失败工程"
    res = op.execute(ctx)
    check(res == {"CANCELLED"}, "save failure cancelled")
    check(props.feedback_kind == "error", "error feedback kind: %r" % props.feedback_kind)
    check("保存失败" in props.feedback_text and "disk full" in props.feedback_detail, "failure feedback: %r / %r" % (props.feedback_text, props.feedback_detail))
    check("保存失败" in props.status_text and "已规范保存" not in props.status_text, "failure status")
    check(any("ERROR" in "".join(r[0]) for r in op._reports), "ERROR report on failure")
    check(helper._LAST_SAVE is None, "last save not set on failure")
    check(helper._SAVE_BUSY is False and helper._SAVE_EXECUTING is False, "busy flags reset after failure")
    texts = bl_panel_texts(helper, ctx)
    check(any("保存失败" in t for t in texts), "panel shows error feedback: %r" % texts)

    # save failure: returns without creating target file
    BLENDER_STATE["save_fn"] = lambda filepath: {"FINISHED"}
    op2 = helper.PST_OT_SaveBlendSpec()
    op2.invoke(ctx, None)
    op2.save_name = "缺文件"
    res = op2.execute(ctx)
    check(res == {"CANCELLED"} and "未找到目标文件" in props.feedback_detail, "missing file failure: %r" % props.feedback_detail)
    BLENDER_STATE["save_fn"] = None

    # render failure: scene.render missing
    rop = helper.PST_OT_ApplyRenderPath()
    rop.invoke(ctx, None)
    rop.render_name = "渲染失败"
    ctx.scene.render = None
    res = rop.execute(ctx)
    check(res == {"CANCELLED"}, "render failure cancelled")
    check(props.feedback_kind == "error" and "输出失败" in props.feedback_text, "render failure feedback: %r %r" % (props.feedback_kind, props.feedback_text))
    check("输出失败" in props.status_text and "已设置渲染" not in props.status_text, "render failure status")
    check(helper._RENDER_BUSY is False, "render busy reset")
    ctx.scene.render = FakeRender()

    # draft save: chosen scene/render preserved, badge 测试草稿, date-seq name
    se = fresh_blender_env(helper, fake_bpy, "bl_fail_parent", initial_fp="", tool_env=env)
    props, ctx = se.props, se.ctx
    props.scene_name = "草稿场景"
    props.render_content = "草稿渲染"
    props.save_mode = "draft"
    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(ctx, None)
    check(op.save_name == "草稿场景", "draft dialog initial uses manual name")
    op.save_name = "草稿场景"
    res = op.execute(ctx)
    check(res == {"FINISHED"}, "draft save finished")
    draft_dir = os.path.join(src_dir, "00_测试草稿")
    draft_files = [f for f in os.listdir(draft_dir) if f.startswith("草稿场景_%s_" % TODAY) and f.endswith(".blend")]
    check(len(draft_files) == 1, "draft file created: %r" % os.listdir(draft_dir))
    check(props.scene_name == "草稿场景", "draft scene preserved after sync: %r" % props.scene_name)
    check(props.render_content == "草稿渲染", "manual draft render preserved after sync: %r" % props.render_content)
    check("测试草稿" in props.feedback_detail and draft_files[0] in props.feedback_text, "draft feedback: %r / %r" % (props.feedback_text, props.feedback_detail))
    check(helper._current_doc_badge_info(ctx, props)["version"] == "测试草稿", "draft badge after save")
    helper.sync_all_state(ctx, force_reset_fields=False, reload_note=True)
    check(props.scene_name == "草稿场景", "draft scene survives refresh")

    # VF save naming + feedback non-regression
    se = fresh_blender_env(helper, fake_bpy, "bl_fail_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx
    props.scene_name = "终版场景"
    props.save_mode = "vf"
    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(ctx, None)
    op.save_name = "终版场景"
    res = op.execute(ctx)
    check(res == {"FINISHED"}, "vf save finished")
    check(os.path.exists(os.path.join(src_dir, "KHXM_CG_终版场景_VF_张三.blend")), "vf file created")
    check("最终版 (VF)" in props.feedback_detail, "vf feedback mode: %r" % props.feedback_detail)

    # existing note migration non-regression
    se = fresh_blender_env(helper, fake_bpy, "bl_fail_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx
    props.scene_name = "带备注"
    props.cur_star = "main"
    props.cur_note = "重点备注"
    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(ctx, None)
    op.save_name = "带备注"
    res = op.execute(ctx)
    check(res == {"FINISHED"}, "note save finished")
    data = json.load(open(os.path.join(env.proj, ".project_notes.json"), "r", encoding="utf-8"))
    matched = [it for it in data.get("items", []) if it.get("relPath", "").endswith("KHXM_CG_带备注_V01_张三.blend")]
    check(len(matched) == 1 and matched[0].get("star") == "main" and "重点备注" in matched[0].get("note", ""), "blender note saved: %r" % data)

    # open selected blend operator updates badge & resets old names
    other = write_bytes(os.path.join(src_dir, "KHXM_CG_打开目标_V04_张三.blend"))
    props.scene_name = "旧手填名"
    helper.sync_all_state(ctx, force_reset_fields=False)
    props.file_items.clear()
    item = props.file_items.add()
    item.file_name = "KHXM_CG_打开目标_V04_张三.blend"
    item.rel_path = "04_CG三维工程\\01_三维源工程\\KHXM_CG_打开目标_V04_张三.blend"
    item.full_path = other
    props.file_index = 0
    oop = helper.PST_OT_OpenSelectedBlend()
    oop._item_path = other
    res = oop.execute(ctx)
    check(res == {"FINISHED"}, "open selected finished")
    check(fake_bpy.data.filepath == other, "filepath updated")
    check(props.scene_name == "打开目标", "open selected resets manual scene: %r" % props.scene_name)
    check(helper._current_doc_badge_info(ctx, props)["version"] == "V04", "badge after open V04")


def test_blender_name_normalization_writeback(bl_core, helper, fake_bpy):
    """F4：保存/写渲染路径后把规范化名回写面板字段，与磁盘实际命名一致。"""
    env = make_tool_env("bl_norm")
    proj = env.proj
    src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"))
    se = fresh_blender_env(helper, fake_bpy, "bl_norm_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx

    # 1) 保存弹窗输入非法字符 -> 磁盘与字段均为规范化名
    op = helper.PST_OT_SaveBlendSpec()
    check(op.invoke(ctx, None) == {"RUNNING_MODAL"}, "F4 save dialog invoked")
    op.save_name = "新/名"
    res = op.execute(ctx)
    check(res == {"FINISHED"}, "F4 normalized save finished")
    expected = os.path.join(src_dir, "KHXM_CG_新_名_V01_张三.blend")
    check(os.path.exists(expected), "F4 normalized disk file created: " + expected)
    check(props.scene_name == "新_名", "F4 scene_name written back normalized: %r" % props.scene_name)
    check("KHXM_CG_新_名_V01_张三.blend" in props.feedback_text, "F4 feedback uses normalized filename: %r" % props.feedback_text)
    helper.sync_all_state(ctx, force_reset_fields=False, reload_note=True)
    check(props.scene_name == "新_名", "F4 normalized scene survives post-save sync: %r" % props.scene_name)

    # 2) 写渲染路径输入非法字符 -> 字段回写规范化名，路径/前缀与回写一致
    props.render_content = "渲染/名"
    rop = helper.PST_OT_ApplyRenderPath()
    check(rop.invoke(ctx, None) == {"RUNNING_MODAL"}, "F4 render dialog invoked")
    rop.render_name = "渲染/名"
    res = rop.execute(ctx)
    check(res == {"FINISHED"}, "F4 normalized render finished")
    fpath = ctx.scene.render.filepath
    check(os.path.basename(os.path.dirname(fpath)).endswith("_渲染_名_01"), "F4 normalized render dir: %r" % fpath)
    check(os.path.basename(fpath) == "渲染_名_01_", "F4 normalized render prefix: %r" % os.path.basename(fpath))
    check(props.render_content == "渲染_名", "F4 render_content written back normalized: %r" % props.render_content)
    check("渲染_名" in props.feedback_text and "渲染/名" not in props.feedback_text, "F4 render feedback normalized: %r" % props.feedback_text)

    # 3) 空/全空白回退默认名（与 core 规则一致）
    op2 = helper.PST_OT_SaveBlendSpec()
    check(op2.invoke(ctx, None) == {"RUNNING_MODAL"}, "F4 whitespace save dialog invoked")
    op2.save_name = "   "
    check(op2.execute(ctx) == {"FINISHED"}, "F4 whitespace save finished")
    default_save = os.path.join(src_dir, "KHXM_CG_主场景_V01_张三.blend")
    check(os.path.exists(default_save), "F4 whitespace fallback file: " + default_save)
    check(props.scene_name == "主场景", "F4 whitespace scene fallback: %r" % props.scene_name)

    props.render_content = "   "
    exp_dir, exp_prefix = bl_core.compute_render_target(proj, "场景渲染")
    rop2 = helper.PST_OT_ApplyRenderPath()
    check(rop2.invoke(ctx, None) == {"RUNNING_MODAL"}, "F4 whitespace render dialog invoked")
    rop2.render_name = "   "
    check(rop2.execute(ctx) == {"FINISHED"}, "F4 whitespace render finished")
    check(props.render_content == "场景渲染", "F4 whitespace render fallback: %r" % props.render_content)
    check(ctx.scene.render.filepath == exp_prefix and os.path.isdir(exp_dir), "F4 whitespace render matches core target: %r vs %r" % (ctx.scene.render.filepath, exp_prefix))

    # 4) 全非法字符 "///"：sanitize_name 实际映射为 "___"，字段必须与实际落盘名一致
    check(bl_core.sanitize_name("///") == "___", "F4 sanitizer maps /// to ___")
    exp_save3 = bl_core.compute_blend_save_path(proj, props.file_prefix, props.author, "///", "major")
    op3 = helper.PST_OT_SaveBlendSpec()
    check(op3.invoke(ctx, None) == {"RUNNING_MODAL"}, "F4 illegal-only save dialog invoked")
    op3.save_name = "///"
    check(op3.execute(ctx) == {"FINISHED"}, "F4 illegal-only save finished")
    check(os.path.basename(exp_save3) == "KHXM_CG_____V01_张三.blend", "F4 illegal-only disk name: %r" % exp_save3)
    check(os.path.exists(exp_save3) and BLENDER_STATE["save_calls"][-1] == exp_save3, "F4 illegal-only actual disk path matches core: %r" % BLENDER_STATE["save_calls"][-1])
    check(props.scene_name == "___", "F4 illegal-only scene_name matches disk sanitize: %r" % props.scene_name)

    props.render_content = "///"
    exp_dir3, exp_prefix3 = bl_core.compute_render_target(proj, "///")
    rop3 = helper.PST_OT_ApplyRenderPath()
    check(rop3.invoke(ctx, None) == {"RUNNING_MODAL"}, "F4 illegal-only render dialog invoked")
    rop3.render_name = "///"
    check(rop3.execute(ctx) == {"FINISHED"}, "F4 illegal-only render finished")
    check(ctx.scene.render.filepath == exp_prefix3 and os.path.isdir(exp_dir3), "F4 illegal-only render matches core target: %r vs %r" % (ctx.scene.render.filepath, exp_prefix3))
    seq3 = os.path.basename(exp_dir3).rsplit("_", 1)[-1]
    check(os.path.basename(exp_dir3) == TODAY + "_____" + seq3, "F4 illegal-only render dir actual: %r" % exp_prefix3)
    check(os.path.basename(exp_prefix3) == "____" + seq3 + "_", "F4 illegal-only render prefix actual: %r" % exp_prefix3)
    check(props.render_content == "___", "F4 illegal-only render_content matches disk sanitize: %r" % props.render_content)


def test_blender_unsaved_recent_confirmation_identity(helper, fake_bpy):
    """F5：未保存工程首存后 60 秒内仍防重；另开新未标题工程不误报。"""
    env = make_tool_env("bl_unsaved_recent")
    se = fresh_blender_env(helper, fake_bpy, "bl_unsaved_recent_parent", initial_fp="", tool_env=env)
    props, ctx = se.props, se.ctx
    src_dir = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程")
    check(fake_bpy.data.filepath == "", "F5 starts from unsaved doc")

    # 1) 未保存文档 A 首次保存
    op = helper.PST_OT_SaveBlendSpec()
    check(op.invoke(ctx, None) == {"RUNNING_MODAL"}, "F5 first save dialog invoked")
    check(op._confirm_recent is False, "F5 first save no duplicate confirm")
    op.save_name = "未存A"
    check(op.execute(ctx) == {"FINISHED"}, "F5 first unsaved save finished")
    saved_a = os.path.join(src_dir, "KHXM_CG_未存A_V01_张三.blend")
    check(os.path.exists(saved_a), "F5 first unsaved file created: " + saved_a)
    check(fake_bpy.data.filepath == saved_a, "F5 save_as_mainfile updates filepath: %r" % fake_bpy.data.filepath)
    check(bool(helper._LAST_SAVE and helper._LAST_SAVE.get("doc_key")), "F5 last save records doc key: %r" % helper._LAST_SAVE)

    # 2) 同一文档（已获得保存路径）60s 内再次保存 -> 必须仍然确认
    op2 = helper.PST_OT_SaveBlendSpec()
    check(op2.invoke(ctx, None) == {"RUNNING_MODAL"}, "F5 same doc second dialog invoked")
    check(op2._confirm_recent is True, "F5 same doc first->second save still confirms within 60s")
    check(op2._last_saved_name == "KHXM_CG_未存A_V01_张三.blend", "F5 same doc lists last saved: %r" % op2._last_saved_name)
    op2.cancel(ctx)
    check(helper._SAVE_BUSY is False, "F5 cancel resets busy")

    # 3) 另开新的未标题文档 B（filepath 为空）-> 不得误报为同一文档
    fake_bpy.data.filepath = ""
    helper.sync_all_state(ctx, force_reset_fields=True)
    op3 = helper.PST_OT_SaveBlendSpec()
    check(op3.invoke(ctx, None) == {"RUNNING_MODAL"}, "F5 new untitled dialog invoked")
    check(op3._confirm_recent is False, "F5 new untitled doc no false recent confirm")
    check(op3._last_saved_name == "", "F5 new untitled doc no stale last saved: %r" % op3._last_saved_name)
    op3.layout = FakeLayout()
    op3.draw(ctx)
    check(not any("防重复提醒" in t or "刚才已保存为" in t for t in op3.layout.texts()), "F5 new untitled draw has no duplicate warning: %r" % op3.layout.texts())
    op3.save_name = "未存B"
    check(op3.execute(ctx) == {"FINISHED"}, "F5 new untitled saves normally")
    saved_b = os.path.join(src_dir, "KHXM_CG_未存B_V01_张三.blend")
    check(os.path.exists(saved_b), "F5 new untitled file created: " + saved_b)



# ============================================================================
# 命名双模式（工程 / 产出独立）：Blender 插件集成（缺省简洁 + 四组合 + 旧标准兼容）
# ============================================================================
def test_blender_naming_dual_mode_default_simple(bl_core, helper, fake_bpy):
    env = make_tool_env("bl_name_simple")
    set_naming_config(env)  # 两开关缺省 -> 简洁
    proj = env.proj
    src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
    draft_dir = os.path.join(src_dir, "00_测试草稿")
    render_root = os.path.join(proj, "04_CG三维工程", "04_渲染序列_RENDER")
    mmdd = today_mmdd()
    yday_mmdd = yy_mmdd_of(datetime.datetime.now() - datetime.timedelta(days=1))
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-STANDARD")
    se = fresh_blender_env(helper, fake_bpy, "bl_name_simple_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx

    check(props.scene_name == "原场景" and props.render_content == "原场景", "缺省简洁：旧标准工程/渲染解析: %r/%r" % (props.scene_name, props.render_content))
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · V01" in t for t in texts), "旧标准 _V01 徽标保持: %r" % texts)

    # 第一次保存：对话框默认内容名；预览/提示简洁；落盘 内容名_MMDD.blend，不覆盖旧标准文件
    op = helper.PST_OT_SaveBlendSpec()
    check(op.invoke(ctx, None) == {"RUNNING_MODAL"}, "保存对话框打开")
    check(op.save_name == "原场景", "保存对话框初始内容名: %r" % op.save_name)
    op.save_name = "基地边缘测试"
    op.layout = FakeLayout()
    op.draw(ctx)
    texts = op.layout.texts()
    check(any(("文件名：基地边缘测试_%s.blend" % mmdd) in t for t in texts), "保存对话框简洁文件名预览: %r" % texts)
    check(any("简洁命名：内容名_MMDD" in t for t in texts), "保存对话框简洁提示: %r" % texts)
    check(not any("版本号由保存类型自动计算" in t for t in texts), "简洁模式不出现标准提示")
    check(op.execute(ctx) == {"FINISHED"}, "简洁保存成功")
    simple1 = os.path.join(src_dir, "基地边缘测试_%s.blend" % mmdd)
    check(os.path.exists(simple1), "简洁工程落盘: " + simple1)
    check(open(simple1, "rb").read() == b"fake-blend", "简洁工程内容写入")
    check(open(src, "rb").read() == b"OLD-STANDARD", "旧标准文件未被覆盖")
    check(props.scene_name == "基地边缘测试", "保存后字段同步内容名: %r" % props.scene_name)
    check(props.feedback_kind == "success" and ("基地边缘测试_%s.blend" % mmdd) in props.feedback_text, "简洁保存反馈: %r" % props.feedback_text)
    check("正式版 (V+1)" in props.feedback_detail and "04_CG三维工程\\01_三维源工程" in props.feedback_detail, "简洁保存反馈目录: %r" % props.feedback_detail)
    check("已规范保存" in props.status_text and ("基地边缘测试_%s.blend" % mmdd) in props.status_text, "简洁保存状态: %r" % props.status_text)
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · 简洁" in t for t in texts) and any(("基地边缘测试_%s.blend" % mmdd) in t for t in texts), "简洁工程徽标: %r" % texts)

    # 60 秒内再次保存：防重复提醒列出上次与预测 _2；确认后生成 _2，不覆盖第一份
    op2 = helper.PST_OT_SaveBlendSpec()
    check(op2.invoke(ctx, None) == {"RUNNING_MODAL"}, "第二次保存对话框打开")
    check(op2._confirm_recent is True and op2._last_saved_name == "基地边缘测试_%s.blend" % mmdd, "防重复提醒状态: %r/%r" % (op2._confirm_recent, op2._last_saved_name))
    op2.save_name = "基地边缘测试"
    op2.layout = FakeLayout()
    op2.draw(ctx)
    texts2 = op2.layout.texts()
    check(any("防重复提醒" in t for t in texts2), "防重复提醒绘制: %r" % texts2)
    check(any(("刚才已保存为：基地边缘测试_%s.blend" % mmdd) in t for t in texts2), "提醒列出上次文件名: %r" % texts2)
    check(any(("再次保存会生成：基地边缘测试_%s_2.blend" % mmdd) in t for t in texts2), "提醒列出预测 _2: %r" % texts2)
    check(op2.execute(ctx) == {"FINISHED"}, "确认后简洁保存成功")
    simple2 = os.path.join(src_dir, "基地边缘测试_%s_2.blend" % mmdd)
    check(os.path.exists(simple2), "同日同内容递增 _2: " + simple2)
    check(open(simple1, "rb").read() == b"fake-blend", "第一次文件不被覆盖")
    texts = bl_panel_texts(helper, ctx)
    check(any(("基地边缘测试_%s_2.blend" % mmdd) in t for t in texts), "徽标更新为 _2: %r" % texts)

    # 跨天重置：预置前一天同内容文件；今天保存从裸日期重新开始，不动旧日文件
    cross_old = write_bytes(os.path.join(src_dir, "跨天内容_%s.blend" % yday_mmdd), b"OLD-DAY")
    helper._LAST_SAVE = None
    op3 = helper.PST_OT_SaveBlendSpec()
    check(op3.invoke(ctx, None) == {"RUNNING_MODAL"}, "跨天保存对话框打开")
    op3.save_name = "跨天内容"
    check(op3.execute(ctx) == {"FINISHED"}, "跨天保存成功")
    cross_new = os.path.join(src_dir, "跨天内容_%s.blend" % mmdd)
    check(os.path.exists(cross_new), "跨天保存裸日期新名: " + cross_new)
    check(open(cross_old, "rb").read() == b"OLD-DAY", "跨天保存不动旧日文件")

    # 手动内容保留 / 前缀与标准模板剥离 / 非法字符清理
    for raw, expect in [("客户A精修", "客户A精修"), ("KHXM_前缀内容", "前缀内容"),
                        ("KHXM_CG_模板内容_V01_张三", "模板内容"), ("新/名", "新_名")]:
        helper._LAST_SAVE = None
        opm = helper.PST_OT_SaveBlendSpec()
        check(opm.invoke(ctx, None) == {"RUNNING_MODAL"}, "手动内容保存对话框打开: " + raw)
        opm.save_name = raw
        check(opm.execute(ctx) == {"FINISHED"}, "手动内容保存完成: " + raw)
        fp = os.path.join(src_dir, "%s_%s.blend" % (expect, mmdd))
        check(os.path.exists(fp), "手动/前缀/模板内容落盘: " + fp)
        check(props.scene_name == expect, "字段同步规范化内容名: %r" % props.scene_name)
        base = os.path.basename(fp)
        check("KHXM" not in base and "_V01" not in base and "CG_" not in base, "落盘名不含前缀/标准部件: " + base)

    # 目录隔离：草稿目录同内容同日从裸日期开始，不受主目录影响
    helper._LAST_SAVE = None
    props.save_mode = "draft"
    opd = helper.PST_OT_SaveBlendSpec()
    check(opd.invoke(ctx, None) == {"RUNNING_MODAL"}, "草稿保存对话框打开")
    opd.save_name = "草稿内容"
    check(opd.execute(ctx) == {"FINISHED"}, "简洁草稿保存成功")
    props.save_mode = "major"
    draft_file = os.path.join(draft_dir, "草稿内容_%s.blend" % mmdd)
    check(os.path.exists(draft_file), "草稿独立目录简洁文件: " + draft_file)
    check(props.scene_name == "草稿内容", "草稿字段保持内容名: %r" % props.scene_name)
    check("测试草稿" in props.feedback_detail and "草稿内容_%s.blend" % mmdd in props.feedback_text, "简洁草稿反馈: %r / %r" % (props.feedback_text, props.feedback_detail))
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · 测试草稿" in t for t in texts) and any(("草稿内容_%s.blend" % mmdd) in t for t in texts), "简洁草稿徽标: %r" % texts)

    # 旧标准 _V01 工程：识别内容名，另存为简洁名且不覆盖旧标准文件
    old_std = write_bytes(os.path.join(src_dir, "KHXM_CG_旧工程_V03_张三.blend"), b"OLD-V03")
    helper._LAST_SAVE = None
    fake_bpy.data.filepath = old_std
    helper.sync_all_state(ctx, force_reset_fields=False)
    check(props.scene_name == "旧工程", "旧标准工程内容解析: %r" % props.scene_name)
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · V03" in t for t in texts), "旧标准 V03 徽标: %r" % texts)
    opl = helper.PST_OT_SaveBlendSpec()
    check(opl.invoke(ctx, None) == {"RUNNING_MODAL"}, "旧标准保存对话框打开")
    opl.save_name = "旧工程"
    check(opl.execute(ctx) == {"FINISHED"}, "旧标准另存成功")
    legacy_simple = os.path.join(src_dir, "旧工程_%s.blend" % mmdd)
    check(os.path.exists(legacy_simple), "旧标准另存简洁名: " + legacy_simple)
    check(open(old_std, "rb").read() == b"OLD-V03", "旧标准工程文件不被覆盖")
    texts = bl_panel_texts(helper, ctx)
    check(any("已保存 · 简洁" in t for t in texts), "另存后简洁徽标: %r" % texts)

    # 产出简洁命名：手动渲染名去前缀 -> 内容名_MMDD 目录 + 前缀；第二次递增 _2
    props.render_content = "KHXM_动画"
    rop = helper.PST_OT_ApplyRenderPath()
    check(rop.invoke(ctx, None) == {"RUNNING_MODAL"}, "渲染对话框打开")
    check(rop.render_name == "KHXM_动画", "渲染对话框初始手填名: %r" % rop.render_name)
    rop.layout = FakeLayout()
    rop.draw(ctx)
    rtexts = rop.layout.texts()
    check(any("序列目录：动画_%s" % mmdd == t.split("：", 1)[-1] or ("序列目录：动画_%s" % mmdd) in t for t in rtexts), "简洁序列目录预览: %r" % rtexts)
    check(any(("文件前缀：动画_%s_<帧号>" % mmdd) in t for t in rtexts), "简洁文件前缀预览: %r" % rtexts)
    check(any("简洁命名：内容名_MMDD" in t for t in rtexts), "渲染简洁提示: %r" % rtexts)
    check(rop.execute(ctx) == {"FINISHED"}, "简洁渲染路径写入成功")
    dir1 = os.path.join(render_root, "动画_%s" % mmdd)
    prefix1 = os.path.join(dir1, "动画_%s_" % mmdd)
    check(ctx.scene.render.filepath == prefix1, "简洁渲染路径: %r" % ctx.scene.render.filepath)
    check(os.path.isdir(dir1), "简洁渲染目录创建: " + dir1)
    check(props.render_content == "动画", "简洁输出字段同步内容名: %r" % props.render_content)
    check("已写入渲染路径：动画_%s_<帧号>" % mmdd in props.feedback_text, "简洁渲染反馈: %r" % props.feedback_text)
    check("04_CG三维工程\\04_渲染序列_RENDER" in props.feedback_detail, "简洁渲染反馈目录: %r" % props.feedback_detail)
    check("已设置渲染：动画_%s" % mmdd in props.status_text, "简洁渲染状态: %r" % props.status_text)

    rop2 = helper.PST_OT_ApplyRenderPath()
    check(rop2.invoke(ctx, None) == {"RUNNING_MODAL"}, "第二次渲染对话框打开")
    check(rop2.render_name == "动画", "第二次渲染初始内容名: %r" % rop2.render_name)
    rop2.layout = FakeLayout()
    rop2.draw(ctx)
    rtexts2 = rop2.layout.texts()
    check(any(("序列目录：动画_%s_2" % mmdd) in t for t in rtexts2), "已有目录后简洁预览 _2: %r" % rtexts2)
    check(any(("文件前缀：动画_%s_2_<帧号>" % mmdd) in t for t in rtexts2), "已有目录后前缀预览 _2: %r" % rtexts2)
    check(rop2.execute(ctx) == {"FINISHED"}, "第二次简洁渲染路径写入成功")
    dir2 = os.path.join(render_root, "动画_%s_2" % mmdd)
    prefix2 = os.path.join(dir2, "动画_%s_2_" % mmdd)
    check(ctx.scene.render.filepath == prefix2, "第二次简洁渲染路径 _2: %r" % ctx.scene.render.filepath)
    check(os.path.isdir(dir2) and os.path.isdir(dir1), "两次渲染目录均保留")
    check(props.render_content == "动画", "输出后字段保持内容名: %r" % props.render_content)
    check("已写入渲染路径：动画_%s_2_<帧号>" % mmdd in props.feedback_text, "第二次简洁渲染反馈: %r" % props.feedback_text)

    # 手动渲染名去前缀并保留内容
    props.render_content = "KHXM_手动渲染"
    rop3 = helper.PST_OT_ApplyRenderPath()
    check(rop3.invoke(ctx, None) == {"RUNNING_MODAL"}, "手填渲染名对话框打开")
    check(rop3.render_name == "KHXM_手动渲染", "对话框初始保留手填渲染名: %r" % rop3.render_name)
    check(rop3.execute(ctx) == {"FINISHED"}, "手填渲染名写入成功")
    check(props.render_content == "手动渲染", "渲染字段同步去前缀内容名: %r" % props.render_content)
    dir3 = os.path.join(render_root, "手动渲染_%s" % mmdd)
    check(ctx.scene.render.filepath == os.path.join(dir3, "手动渲染_%s_" % mmdd) and os.path.isdir(dir3),
          "手动渲染名简洁路径: %r" % ctx.scene.render.filepath)


def test_blender_naming_four_combinations(bl_core, helper, fake_bpy):
    mmdd = today_mmdd()
    today8 = datetime.datetime.now().strftime("%Y%m%d")
    combos = [("SS", "simple", "simple"), ("TT", "standard", "standard"), ("ST", "simple", "standard"), ("TS", "standard", "simple")]
    for tag, eng, out in combos:
        env = make_tool_env("bl_naming_combo_" + tag)
        set_naming_config(env, eng, out)
        proj = env.proj
        src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
        render_root = os.path.join(proj, "04_CG三维工程", "04_渲染序列_RENDER")
        src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"), b"OLD")
        se = fresh_blender_env(helper, fake_bpy, "bl_naming_combo_" + tag + "_parent", initial_fp=src, tool_env=env)
        props, ctx = se.props, se.ctx
        eng_content = "工程%s内容" % tag
        out_content = "产出%s内容" % tag

        # 工程命名开关
        op = helper.PST_OT_SaveBlendSpec()
        check(op.invoke(ctx, None) == {"RUNNING_MODAL"}, tag + " 保存对话框打开")
        op.save_name = eng_content
        op.layout = FakeLayout()
        op.draw(ctx)
        texts = op.layout.texts()
        if eng == "simple":
            check(any(("文件名：%s_%s.blend" % (eng_content, mmdd)) in t for t in texts), tag + " 工程简洁预览: %r" % texts)
            check(any("简洁命名：内容名_MMDD" in t for t in texts), tag + " 工程简洁提示: %r" % texts)
        else:
            check(any(("文件名：KHXM_CG_%s_V01_张三.blend" % eng_content) in t for t in texts), tag + " 工程标准预览: %r" % texts)
            check(any("版本号由保存类型自动计算" in t for t in texts), tag + " 工程标准提示: %r" % texts)
        check(op.execute(ctx) == {"FINISHED"}, tag + " 工程保存完成")
        simple_path = os.path.join(src_dir, "%s_%s.blend" % (eng_content, mmdd))
        std_path = os.path.join(src_dir, "KHXM_CG_%s_V01_张三.blend" % eng_content)
        if eng == "simple":
            check(os.path.exists(simple_path) and not os.path.exists(std_path), tag + " 工程简洁落盘")
            check(os.path.basename(simple_path) in props.feedback_text, tag + " 工程简洁反馈: %r" % props.feedback_text)
        else:
            check(os.path.exists(std_path) and not os.path.exists(simple_path), tag + " 工程标准落盘")
            check(os.path.basename(std_path) in props.feedback_text, tag + " 工程标准反馈: %r" % props.feedback_text)
        check(props.scene_name == eng_content, tag + " 工程字段同步: %r" % props.scene_name)

        # 产出命名开关
        props.render_content = out_content
        rop = helper.PST_OT_ApplyRenderPath()
        check(rop.invoke(ctx, None) == {"RUNNING_MODAL"}, tag + " 渲染对话框打开")
        check(rop.render_name == out_content, tag + " 渲染对话框初始名: %r" % rop.render_name)
        rop.layout = FakeLayout()
        rop.draw(ctx)
        rtexts = rop.layout.texts()
        if out == "simple":
            exp_dir_name = "%s_%s" % (out_content, mmdd)
            exp_prefix_name = "%s_%s_" % (out_content, mmdd)
            check(any(("序列目录：%s" % exp_dir_name) in t for t in rtexts), tag + " 产出简洁目录预览: %r" % rtexts)
            check(any(("文件前缀：%s<帧号>" % exp_prefix_name) in t for t in rtexts), tag + " 产出简洁前缀预览: %r" % rtexts)
            check(any("简洁命名：内容名_MMDD" in t for t in rtexts), tag + " 产出简洁提示: %r" % rtexts)
        else:
            exp_dir_name = "%s_%s_01" % (today8, out_content)
            exp_prefix_name = "%s_01_" % out_content
            check(any(("序列目录：%s" % exp_dir_name) in t for t in rtexts), tag + " 产出标准目录预览: %r" % rtexts)
            check(any(("文件前缀：%s<帧号>" % exp_prefix_name) in t for t in rtexts), tag + " 产出标准前缀预览: %r" % rtexts)
            check(any("日期、序号由工具自动生成" in t for t in rtexts), tag + " 产出标准提示: %r" % rtexts)
        check(rop.execute(ctx) == {"FINISHED"}, tag + " 渲染写入完成")
        exp_dir = os.path.join(render_root, exp_dir_name)
        exp_prefix = os.path.join(exp_dir, exp_prefix_name)
        check(ctx.scene.render.filepath == exp_prefix, tag + " 产出路径: %r" % ctx.scene.render.filepath)
        check(os.path.isdir(exp_dir), tag + " 产出目录创建")
        check(props.render_content == out_content, tag + " 产出字段同步: %r" % props.render_content)
        check(("已写入渲染路径：%s<帧号>" % exp_prefix_name) in props.feedback_text, tag + " 产出反馈: %r" % props.feedback_text)
        check("04_CG三维工程\\04_渲染序列_RENDER" in props.feedback_detail, tag + " 产出反馈目录: %r" % props.feedback_detail)
        opposite_name = ("%s_%s" % (out_content, mmdd)) if out == "standard" else ("%s_%s_01" % (today8, out_content))
        check(not os.path.exists(os.path.join(render_root, opposite_name)), tag + " 不应生成本模式外目录")


def test_blender_ledger_save_render_events(bl_core, helper, fake_bpy):
    """Blender 台账 2A：保存/渲染追加、Ctrl+S _on_save_post 不写、失败不写、换行前缀、不可写、非标准、双模式。"""
    mmdd = today_mmdd()
    today8 = datetime.datetime.now().strftime("%Y%m%d")

    # ---------- 1) 标准模式：保存 major V01->V02、再次 V02->V03；原生 _on_save_post 不写台账 ----------
    env = make_tool_env("bl_ledger_std")
    proj = env.proj
    src_dir = os.path.join(proj, "04_CG三维工程", "01_三维源工程")
    src_rel = "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V01_张三.blend"
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-BLEND")
    BLENDER_STATE["save_fn"] = None
    se = fresh_blender_env(helper, fake_bpy, "bl_ledger_std_parent", initial_fp=src, tool_env=env)
    props, ctx = se.props, se.ctx
    # 原生保存回调不写台账
    helper._on_save_post(None)
    check(not ledger_of(proj)["exists"], "Ctrl+S _on_save_post 不创建台账")
    props.save_mode = "major"
    op = helper.PST_OT_SaveBlendSpec()
    check(op.invoke(ctx, None) == {"RUNNING_MODAL"}, "标准保存对话框打开")
    op.save_name = "原场景"
    t0 = int(time.time() * 1000)
    check(op.execute(ctx) == {"FINISHED"}, "标准保存成功")
    check(props.feedback_kind == "success", "标准保存成功反馈: %r" % props.feedback_text)
    info = ledger_of(proj)
    check_ledger_file_shape(info)
    check(len(info["events"]) == 1, "标准保存追加 1 条: %r" % info["lines"])
    check_event_line_compact(info, 0)
    ev = info["events"][0]
    check_event_base(ev, "blender", "save", t0 - 2000, int(time.time() * 1000) + 2000)
    v02_rel = "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V02_张三.blend"
    check(ev.get("saveMode") == "major" and ev.get("namingMode") == "standard", "blender save 模式字段: %r" % ev)
    check_source(ev.get("source"), src_rel, "BL", "原场景", "V01")
    check_produced_file(ev.get("produced"), proj, v02_rel, "blend", len(b"fake-blend"))
    check(ev.get("note") == "", "blender save note 为空: %r" % ev.get("note"))
    check(set(ev.keys()) == {"v", "id", "at", "type", "host", "saveMode", "namingMode", "source", "produced", "note"}, "blender save 字段集合: %r" % sorted(ev.keys()))
    v02 = os.path.join(proj, *v02_rel.split("/"))
    check(os.path.isfile(v02) and open(src, "rb").read() == b"OLD-BLEND", "V02 已生成且旧 V01 未被覆盖")

    # 保存后再模拟原生保存回调：台账不变
    raw_after_save = ledger_of(proj)["raw"]
    helper._on_save_post(None)
    check(ledger_of(proj)["raw"] == raw_after_save, "保存后 _on_save_post 不追加事件")

    # 再次保存同内容 -> V03，source 取保存前 V02
    helper._LAST_SAVE = None
    props.save_mode = "major"
    op2 = helper.PST_OT_SaveBlendSpec()
    check(op2.invoke(ctx, None) == {"RUNNING_MODAL"}, "第二次保存对话框打开")
    op2.save_name = "原场景"
    check(op2.execute(ctx) == {"FINISHED"}, "第二次保存成功")
    info = ledger_of(proj)
    check(len(info["lines"]) == 2, "第二次保存追加 1 条: %r" % info["lines"])
    ev2 = info["events"][1]
    check_event_base(ev2, "blender", "save", ev["at"] - 1000, int(time.time() * 1000) + 2000)
    v03_rel = "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V03_张三.blend"
    check_source(ev2.get("source"), v02_rel, "BL", "原场景", "V02")
    check_produced_file(ev2.get("produced"), proj, v03_rel, "blend", len(b"fake-blend"))
    check(ev2.get("saveMode") == "major" and ev2.get("namingMode") == "standard", "第二次 blender save 模式字段: %r" % ev2)

    # 标准渲染：图渲染 -> 01；第二次 -> 02；source 当前 V03
    render_root = os.path.join(proj, "04_CG三维工程", "04_渲染序列_RENDER")
    props.render_content = "图渲染"
    rop = helper.PST_OT_ApplyRenderPath()
    check(rop.invoke(ctx, None) == {"RUNNING_MODAL"}, "标准渲染对话框打开")
    rop.render_name = "图渲染"
    check(rop.execute(ctx) == {"FINISHED"}, "标准渲染写入成功")
    check(props.feedback_kind == "success", "标准渲染成功反馈: %r" % props.feedback_text)
    info = ledger_of(proj)
    check(len(info["lines"]) == 3, "标准渲染追加 1 条: %r" % info["lines"])
    ev3 = info["events"][2]
    check_event_base(ev3, "blender", "output", ev2["at"] - 1000, int(time.time() * 1000) + 2000)
    dir3_rel = "04_CG三维工程/04_渲染序列_RENDER/%s_图渲染_01" % today8
    dir3 = os.path.join(render_root, "%s_图渲染_01" % today8)
    check(os.path.isdir(dir3), "blender 标准渲染目录已建")
    check(ctx.scene.render.filepath == os.path.join(dir3, "图渲染_01_"), "blender 标准渲染路径: %r" % ctx.scene.render.filepath)
    check(ev3.get("action") == "blender_render" and ev3.get("state") == "pending" and ev3.get("namingMode") == "standard", "blender output 字段: %r" % ev3)
    check(ev3.get("linkedBy") == "auto" and ev3.get("status") == "" and ev3.get("note") == "", "blender output 默认字段: %r" % ev3)
    check_source(ev3.get("source"), v03_rel, "BL", "原场景", "V03")
    check(ev3.get("produced") == {"kind": "sequence", "dir": dir3_rel, "prefix": "图渲染_01_"}, "blender output produced: %r" % ev3.get("produced"))
    check(set(ev3.keys()) == {"v", "id", "at", "type", "host", "action", "state", "namingMode", "source", "produced", "status", "note", "linkedBy"}, "blender output 字段集合: %r" % sorted(ev3.keys()))

    rop2 = helper.PST_OT_ApplyRenderPath()
    check(rop2.invoke(ctx, None) == {"RUNNING_MODAL"}, "第二次渲染对话框打开")
    rop2.render_name = "图渲染"
    check(rop2.execute(ctx) == {"FINISHED"}, "第二次渲染写入成功")
    info = ledger_of(proj)
    check(len(info["lines"]) == 4, "第二次渲染追加 1 条: %r" % info["lines"])
    ev4 = info["events"][3]
    dir4_rel = "04_CG三维工程/04_渲染序列_RENDER/%s_图渲染_02" % today8
    check(ev4.get("produced") == {"kind": "sequence", "dir": dir4_rel, "prefix": "图渲染_02_"}, "第二次 blender output produced: %r" % ev4.get("produced"))
    check_source(ev4.get("source"), v03_rel, "BL", "原场景", "V03")

    # 无来源（未保存文档）渲染：路径写入成功、不写台账
    fake_bpy.data.filepath = ""
    helper.sync_all_state(ctx, force_reset_fields=True)
    props.render_content = "无来源渲染"
    rop_u = helper.PST_OT_ApplyRenderPath()
    check(rop_u.invoke(ctx, None) == {"RUNNING_MODAL"}, "无来源渲染对话框打开")
    rop_u.render_name = "无来源渲染"
    check(rop_u.execute(ctx) == {"FINISHED"}, "无来源渲染仍成功")
    check(props.feedback_kind == "success", "无来源渲染成功反馈: %r" % props.feedback_text)
    fp_u = ctx.scene.render.filepath
    dir_u = os.path.dirname(fp_u)
    check(os.path.isdir(dir_u) and os.path.basename(dir_u).startswith("%s_无来源渲染_" % today8) and os.path.basename(fp_u).startswith("无来源渲染_"), "无来源渲染目录已建: %r" % fp_u)
    check(len(ledger_of(proj)["lines"]) == 4, "无来源渲染不追加 output 事件")

    # 外部工程（不在项目内）渲染：同样跳过台账
    ext = write_bytes(os.path.join(env.base, "outside", "外部工程.blend"), b"EXT")
    fake_bpy.data.filepath = ext
    helper.sync_all_state(ctx, force_reset_fields=True)
    props.render_content = "外部渲染"
    rop_e = helper.PST_OT_ApplyRenderPath()
    check(rop_e.invoke(ctx, None) == {"RUNNING_MODAL"}, "外部渲染对话框打开")
    rop_e.render_name = "外部渲染"
    check(rop_e.execute(ctx) == {"FINISHED"}, "外部渲染仍成功")
    check(len(ledger_of(proj)["lines"]) == 4, "外部渲染不追加 output 事件")

    # 渲染失败（render 为空）：不追加
    ctx.scene.render = None
    props.render_content = "失败渲染"
    rop_f = helper.PST_OT_ApplyRenderPath()
    check(rop_f.invoke(ctx, None) == {"RUNNING_MODAL"}, "失败渲染对话框打开")
    rop_f.render_name = "失败渲染"
    res = rop_f.execute(ctx)
    check(res == {"CANCELLED"} and props.feedback_kind == "error", "渲染失败取消: %r" % props.feedback_text)
    check(len(ledger_of(proj)["lines"]) == 4, "渲染失败不追加 output 事件")
    ctx.scene.render = FakeRender()

    # ---------- 2) 简洁模式（缺省）：保存/渲染/草稿；source 简洁/草稿标签 ----------
    env_s = make_tool_env("bl_ledger_simple")
    set_naming_config(env_s)  # 缺省 -> 简洁
    proj_s = env_s.proj
    src_dir_s = os.path.join(proj_s, "04_CG三维工程", "01_三维源工程")
    src_s = write_bytes(os.path.join(src_dir_s, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-SIMPLE")
    BLENDER_STATE["save_fn"] = None
    se_s = fresh_blender_env(helper, fake_bpy, "bl_ledger_simple_parent", initial_fp=src_s, tool_env=env_s)
    props_s, ctx_s = se_s.props, se_s.ctx
    props_s.save_mode = "major"
    ops = helper.PST_OT_SaveBlendSpec()
    check(ops.invoke(ctx_s, None) == {"RUNNING_MODAL"}, "简洁保存对话框打开")
    ops.save_name = "基地边缘测试"
    check(ops.execute(ctx_s) == {"FINISHED"}, "简洁保存成功")
    check(props_s.feedback_kind == "success", "简洁保存成功反馈: %r" % props_s.feedback_text)
    simple_rel = "04_CG三维工程/01_三维源工程/基地边缘测试_%s.blend" % mmdd
    check(os.path.isfile(os.path.join(proj_s, *simple_rel.split("/"))) and open(src_s, "rb").read() == b"OLD-SIMPLE", "简洁保存生成新名且不覆盖旧标准文件")
    info_s = ledger_of(proj_s)
    check_ledger_file_shape(info_s)
    check(len(info_s["events"]) == 1, "简洁保存追加 1 条: %r" % info_s["lines"])
    evs1 = info_s["events"][0]
    check_event_base(evs1, "blender", "save", int(time.time() * 1000) - 10000, int(time.time() * 1000) + 2000)
    check(evs1.get("saveMode") == "major" and evs1.get("namingMode") == "simple", "简洁 save 模式字段: %r" % evs1)
    check_source(evs1.get("source"), "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V01_张三.blend", "BL", "原场景", "V01")
    check_produced_file(evs1.get("produced"), proj_s, simple_rel, "blend", len(b"fake-blend"))

    props_s.render_content = "KHXM_动画"
    rops = helper.PST_OT_ApplyRenderPath()
    check(rops.invoke(ctx_s, None) == {"RUNNING_MODAL"}, "简洁渲染对话框打开")
    rops.render_name = "KHXM_动画"
    check(rops.execute(ctx_s) == {"FINISHED"}, "简洁渲染写入成功")
    info_s = ledger_of(proj_s)
    check(len(info_s["lines"]) == 2, "简洁渲染追加 1 条: %r" % info_s["lines"])
    evs2 = info_s["events"][1]
    check_event_base(evs2, "blender", "output", evs1["at"] - 1000, int(time.time() * 1000) + 2000)
    dir_s1_rel = "04_CG三维工程/04_渲染序列_RENDER/动画_%s" % mmdd
    check(evs2.get("action") == "blender_render" and evs2.get("state") == "pending" and evs2.get("namingMode") == "simple", "简洁 output 字段: %r" % evs2)
    check_source(evs2.get("source"), simple_rel, "BL", "基地边缘测试", "简洁")
    check(evs2.get("produced") == {"kind": "sequence", "dir": dir_s1_rel, "prefix": "动画_%s_" % mmdd}, "简洁 output produced: %r" % evs2.get("produced"))

    rops2 = helper.PST_OT_ApplyRenderPath()
    check(rops2.invoke(ctx_s, None) == {"RUNNING_MODAL"}, "第二次简洁渲染对话框打开")
    rops2.render_name = "动画"
    check(rops2.execute(ctx_s) == {"FINISHED"}, "第二次简洁渲染写入成功")
    info_s = ledger_of(proj_s)
    evs3 = info_s["events"][2]
    dir_s2_rel = "04_CG三维工程/04_渲染序列_RENDER/动画_%s_2" % mmdd
    check(evs3.get("produced") == {"kind": "sequence", "dir": dir_s2_rel, "prefix": "动画_%s_2_" % mmdd}, "第二次简洁 output produced: %r" % evs3.get("produced"))
    check_source(evs3.get("source"), simple_rel, "BL", "基地边缘测试", "简洁")

    # 简洁草稿保存：目录 00_测试草稿，source 当前简洁工程，namingMode simple
    props_s.save_mode = "draft"
    opd = helper.PST_OT_SaveBlendSpec()
    check(opd.invoke(ctx_s, None) == {"RUNNING_MODAL"}, "简洁草稿对话框打开")
    opd.save_name = "草稿内容"
    check(opd.execute(ctx_s) == {"FINISHED"}, "简洁草稿保存成功")
    info_s = ledger_of(proj_s)
    check(len(info_s["lines"]) == 4, "简洁草稿追加 1 条: %r" % info_s["lines"])
    evs4 = info_s["events"][3]
    check_event_base(evs4, "blender", "save", evs3["at"] - 1000, int(time.time() * 1000) + 2000)
    draft_s_rel = "04_CG三维工程/01_三维源工程/00_测试草稿/草稿内容_%s.blend" % mmdd
    check(evs4.get("saveMode") == "draft" and evs4.get("namingMode") == "simple", "简洁草稿 save 模式字段: %r" % evs4)
    check_source(evs4.get("source"), simple_rel, "BL", "基地边缘测试", "简洁")
    check_produced_file(evs4.get("produced"), proj_s, draft_s_rel, "blend", len(b"fake-blend"))

    # ---------- 3) 混合开关：工程 standard / 产出 simple ----------
    env_m = make_tool_env("bl_ledger_mixed")
    set_naming_config(env_m, "standard", "simple")
    proj_m = env_m.proj
    src_dir_m = os.path.join(proj_m, "04_CG三维工程", "01_三维源工程")
    src_m = write_bytes(os.path.join(src_dir_m, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-MIX")
    BLENDER_STATE["save_fn"] = None
    se_m = fresh_blender_env(helper, fake_bpy, "bl_ledger_mixed_parent", initial_fp=src_m, tool_env=env_m)
    props_m, ctx_m = se_m.props, se_m.ctx
    props_m.save_mode = "major"
    opm = helper.PST_OT_SaveBlendSpec()
    opm.invoke(ctx_m, None)
    opm.save_name = "原场景"
    check(opm.execute(ctx_m) == {"FINISHED"}, "混合模式保存成功")
    props_m.render_content = "混合输出"
    ropm = helper.PST_OT_ApplyRenderPath()
    ropm.invoke(ctx_m, None)
    ropm.render_name = "混合输出"
    check(ropm.execute(ctx_m) == {"FINISHED"}, "混合模式渲染成功")
    info_m = ledger_of(proj_m)
    check(len(info_m["events"]) == 2, "混合模式追加 2 条: %r" % info_m["lines"])
    check(info_m["events"][0].get("namingMode") == "standard" and info_m["events"][0].get("saveMode") == "major", "混合工程 standard: %r" % info_m["events"][0])
    check(info_m["events"][1].get("namingMode") == "simple" and info_m["events"][1].get("action") == "blender_render", "混合产出 simple: %r" % info_m["events"][1])
    check(info_m["events"][1].get("produced") == {"kind": "sequence", "dir": "04_CG三维工程/04_渲染序列_RENDER/混合输出_%s" % mmdd, "prefix": "混合输出_%s_" % mmdd}, "混合产出 produced: %r" % info_m["events"][1].get("produced"))
    check_source(info_m["events"][1].get("source"), "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V02_张三.blend", "BL", "原场景", "V02")

    # ---------- 4) 保存失败：不写台账 ----------
    env_f = make_tool_env("bl_ledger_fail")
    proj_f = env_f.proj
    src_dir_f = os.path.join(proj_f, "04_CG三维工程", "01_三维源工程")
    src_f = write_bytes(os.path.join(src_dir_f, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-FAIL")
    se_f = fresh_blender_env(helper, fake_bpy, "bl_ledger_fail_parent", initial_fp=src_f, tool_env=env_f)
    props_f, ctx_f = se_f.props, se_f.ctx
    def boom_fp(filepath):
        raise RuntimeError("disk full")
    BLENDER_STATE["save_fn"] = boom_fp
    opf = helper.PST_OT_SaveBlendSpec()
    opf.invoke(ctx_f, None)
    opf.save_name = "失败工程"
    check(opf.execute(ctx_f) == {"CANCELLED"}, "保存异常取消")
    check(props_f.feedback_kind == "error" and "保存失败" in props_f.feedback_text, "保存异常反馈: %r" % props_f.feedback_text)
    check(not ledger_of(proj_f)["exists"], "保存异常不创建台账")
    BLENDER_STATE["save_fn"] = lambda filepath: {"FINISHED"}  # 返回成功但未生成文件
    opf2 = helper.PST_OT_SaveBlendSpec()
    opf2.invoke(ctx_f, None)
    opf2.save_name = "缺文件"
    check(opf2.execute(ctx_f) == {"CANCELLED"}, "缺目标文件取消")
    check(not ledger_of(proj_f)["exists"], "缺目标文件不创建台账")
    BLENDER_STATE["save_fn"] = None

    # ---------- 5) 既有台账无结尾换行：追加前补 LF；后续不补空行 ----------
    env_p = make_tool_env("bl_ledger_prefix")
    proj_p = env_p.proj
    src_dir_p = os.path.join(proj_p, "04_CG三维工程", "01_三维源工程")
    src_p = write_bytes(os.path.join(src_dir_p, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-PFX")
    old_line = '{"v":1,"type":"legacy","note":"旧行保留"}'
    with open(os.path.join(proj_p, ".project_ledger.ndjson"), "wb") as lf:
        lf.write(old_line.encode("utf-8"))
    se_p = fresh_blender_env(helper, fake_bpy, "bl_ledger_prefix_parent", initial_fp=src_p, tool_env=env_p)
    props_p, ctx_p = se_p.props, se_p.ctx
    props_p.save_mode = "major"
    opp = helper.PST_OT_SaveBlendSpec()
    opp.invoke(ctx_p, None)
    opp.save_name = "原场景"
    check(opp.execute(ctx_p) == {"FINISHED"}, "前缀模式保存成功")
    info_p = ledger_of(proj_p)
    check_ledger_file_shape(info_p)
    check(len(info_p["lines"]) == 2 and info_p["lines"][0] == old_line, "blender 无换行前缀保留旧行: %r" % info_p["lines"])
    check(info_p["raw"].startswith((old_line + "\n").encode("utf-8")), "blender 追加前补一个 LF: %r" % info_p["raw"][:80])
    check(info_p["events"][1].get("type") == "save" and info_p["events"][1].get("host") == "blender", "blender 前缀后新事件正确")
    props_p.render_content = "前缀渲染"
    ropp = helper.PST_OT_ApplyRenderPath()
    ropp.invoke(ctx_p, None)
    ropp.render_name = "前缀渲染"
    check(ropp.execute(ctx_p) == {"FINISHED"}, "前缀模式渲染成功")
    info_p = ledger_of(proj_p)
    check(len(info_p["lines"]) == 3 and "\n\n" not in info_p["text"], "blender 已有换行不再补空行: %r" % info_p["text"])

    # ---------- 6) 台账不可写（路径被目录占用）：保存/渲染仍成功 ----------
    env_w = make_tool_env("bl_ledger_unwritable")
    proj_w = env_w.proj
    src_dir_w = os.path.join(proj_w, "04_CG三维工程", "01_三维源工程")
    src_w = write_bytes(os.path.join(src_dir_w, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-UNW")
    os.makedirs(os.path.join(proj_w, ".project_ledger.ndjson"), exist_ok=True)
    se_w = fresh_blender_env(helper, fake_bpy, "bl_ledger_unwritable_parent", initial_fp=src_w, tool_env=env_w)
    props_w, ctx_w = se_w.props, se_w.ctx
    props_w.save_mode = "major"
    opw = helper.PST_OT_SaveBlendSpec()
    opw.invoke(ctx_w, None)
    opw.save_name = "原场景"
    check(opw.execute(ctx_w) == {"FINISHED"}, "台账不可写仍保存成功")
    check(props_w.feedback_kind == "success" and os.path.isfile(os.path.join(src_dir_w, "KHXM_CG_原场景_V02_张三.blend")), "台账不可写仍落盘并反馈成功: %r" % props_w.feedback_text)
    props_w.render_content = "不可写渲染"
    ropw = helper.PST_OT_ApplyRenderPath()
    ropw.invoke(ctx_w, None)
    ropw.render_name = "不可写渲染"
    check(ropw.execute(ctx_w) == {"FINISHED"}, "台账不可写仍写入渲染路径")
    check(props_w.feedback_kind == "success" and os.path.isdir(os.path.join(proj_w, "04_CG三维工程", "04_渲染序列_RENDER", "%s_不可写渲染_01" % today8)), "台账不可写仍建渲染目录")

    # ---------- 7) 非标准项目：不写台账；目录名符合 P#_YYYYMMDD_ 仍按标准写 ----------
    env_n = make_raw_tool_env("bl_ledger_nonstd", "杂项项目_非标准", with_meta=False)
    proj_n = env_n.proj
    src_dir_n = os.path.join(proj_n, "04_CG三维工程", "01_三维源工程")
    src_n = write_bytes(os.path.join(src_dir_n, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-NONSTD")
    se_n = fresh_blender_env(helper, fake_bpy, "bl_ledger_nonstd_parent", initial_fp=src_n, tool_env=env_n)
    props_n, ctx_n = se_n.props, se_n.ctx
    props_n.save_mode = "major"
    opn = helper.PST_OT_SaveBlendSpec()
    check(opn.invoke(ctx_n, None) == {"RUNNING_MODAL"}, "非标准项目保存对话框打开")
    opn.save_name = "原场景"
    check(opn.execute(ctx_n) == {"FINISHED"}, "非标准项目保存仍成功")
    check(props_n.feedback_kind == "success", "非标准项目保存成功反馈: %r" % props_n.feedback_text)
    props_n.render_content = "非标准渲染"
    ropn = helper.PST_OT_ApplyRenderPath()
    check(ropn.invoke(ctx_n, None) == {"RUNNING_MODAL"}, "非标准项目渲染对话框打开")
    ropn.render_name = "非标准渲染"
    check(ropn.execute(ctx_n) == {"FINISHED"}, "非标准项目渲染仍成功")
    check(props_n.feedback_kind == "success", "非标准项目渲染成功反馈: %r" % props_n.feedback_text)
    check(os.path.isdir(os.path.join(proj_n, "04_CG三维工程", "04_渲染序列_RENDER", "%s_非标准渲染_01" % today8)), "非标准项目仍建渲染目录")
    check(not os.path.exists(os.path.join(proj_n, ".project_ledger.ndjson")), "非标准项目 blender 不创建台账")

    env_b = make_raw_tool_env("bl_ledger_bname", "P102_20261219_星河_无标识", with_meta=False)
    proj_b = env_b.proj
    src_dir_b = os.path.join(proj_b, "04_CG三维工程", "01_三维源工程")
    src_b = write_bytes(os.path.join(src_dir_b, "KHXM_CG_原场景_V01_张三.blend"), b"OLD-BNAME")
    se_b = fresh_blender_env(helper, fake_bpy, "bl_ledger_bname_parent", initial_fp=src_b, tool_env=env_b)
    props_b, ctx_b = se_b.props, se_b.ctx
    props_b.save_mode = "major"
    opb = helper.PST_OT_SaveBlendSpec()
    check(opb.invoke(ctx_b, None) == {"RUNNING_MODAL"}, "目录名标准项目保存对话框打开")
    opb.save_name = "原场景"
    check(opb.execute(ctx_b) == {"FINISHED"}, "目录名标准项目保存成功")
    info_b = ledger_of(proj_b)
    check_ledger_file_shape(info_b)
    check(len(info_b["events"]) == 1 and info_b["events"][0].get("type") == "save" and info_b["events"][0].get("host") == "blender", "目录名标准项目 blender 写台账: %r" % info_b["lines"])
    new_files_b = [fn for fn in os.listdir(src_dir_b) if fn.endswith(".blend") and fn != "KHXM_CG_原场景_V01_张三.blend"]
    check(len(new_files_b) == 1, "目录名标准项目生成一个 V02 文件: %r" % new_files_b)
    b_rel = "04_CG三维工程/01_三维源工程/" + new_files_b[0]
    check_source(info_b["events"][0].get("source"), "04_CG三维工程/01_三维源工程/KHXM_CG_原场景_V01_张三.blend", "BL", "原场景", "V01")
    check_produced_file(info_b["events"][0].get("produced"), proj_b, b_rel, "blend", len(b"fake-blend"))


# ============================================================================
# 根目录切换刷新 / 重映射回归（C4D + Blender 各一组）
# ============================================================================
def write_tool_cfg(env, projects_root, last_path="", author="张三"):
    cfg_path = os.path.join(env.toolroot, "config.json")
    with open(cfg_path, "w", encoding="utf-8") as f:
        json.dump({
            "projectsRoot": projects_root,
            "lastProjectPath": last_path,
            "defaultAuthor": author,
            "defaultResolution": "1080p",
            "namingModeEngineering": "standard",
            "namingModeOutput": "standard",
        }, f, ensure_ascii=False, indent=2)


def set_project_meta(proj_path, project_id=None, prefix=None):
    meta_path = os.path.join(proj_path, ".project_spec.json")
    with open(meta_path, "r", encoding="utf-8-sig") as f:
        data = json.load(f)
    if project_id is not None:
        data["projectId"] = project_id
    if prefix is not None:
        data["filePrefix"] = prefix
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)


def read_notes(proj_path):
    notes_path = os.path.join(proj_path, ".project_notes.json")
    if not os.path.isfile(notes_path):
        return []
    with open(notes_path, "r", encoding="utf-8-sig") as f:
        return json.load(f).get("items", [])


def test_c4d_root_switch_refresh_and_remap(c4d_core, fake_c4d):
    env = make_tool_env("c4d_root_switch")
    base = env.base
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)
    try:
        # ---- 纯函数：重映射优先级（目录名 -> projectId -> P 编号）与列表过滤 ----
        pri_old = make_project(os.path.join(base, "pri_old"), "P007_20261219_原项目", "KHXM")
        set_project_meta(pri_old, project_id="ID-OLD")
        pri_new = os.path.join(base, "pri_new")
        pri_same = make_project(pri_new, "P007_20261219_原项目", "KHXM")
        set_project_meta(pri_same, project_id="ID-OTHER")
        pri_id = make_project(pri_new, "P099_20261219_不同名", "KHXM")
        set_project_meta(pri_id, project_id="ID-OLD")
        check(c4d_core.find_project_in_root_matching(pri_new, pri_old) == pri_same, "c4d remap dir name has top priority")

        id_old = make_project(os.path.join(base, "id_old"), "P050_20261219_旧名", "KHXM")
        set_project_meta(id_old, project_id="ID-PID")
        id_new_root = os.path.join(base, "id_new")
        id_match = make_project(id_new_root, "P099_20261219_别名", "KHXM")
        set_project_meta(id_match, project_id="ID-PID")
        id_pnum = make_project(id_new_root, "P050_20261219_另一", "KHXM")
        set_project_meta(id_pnum, project_id="ID-OTHER")
        check(c4d_core.find_project_in_root_matching(id_new_root, id_old) == id_match, "c4d remap projectId beats P number")

        num_old = make_project(os.path.join(base, "num_old"), "P060_20261219_旧", "KHXM")
        set_project_meta(num_old, project_id="ID-A")
        num_new_root = os.path.join(base, "num_new")
        num_match = make_project(num_new_root, "P060_20261219_新", "KHXM")
        set_project_meta(num_match, project_id="ID-B")
        check(c4d_core.find_project_in_root_matching(num_new_root, num_old) == num_match, "c4d remap P number fallback")

        nomatch_root = os.path.join(base, "nomatch_new")
        make_project(nomatch_root, "P099_20261219_无关", "KHXM")
        det_none = c4d_core.resolve_project_detection({"projectsRoot": nomatch_root}, num_old)
        check(det_none and det_none["path"] == num_old and not det_none["remapped"], "c4d no match returns physical not remapped")

        # ---- ① 根目录切换 old->new（lastProjectPath 清空，未保存新工程）：Timer 刷新沿用原选中项目 ----
        r1_old, r1_new = os.path.join(base, "r1_old"), os.path.join(base, "r1_new")
        p1_old = make_project(r1_old, "P007_20261219_客户A_项目", "KHXM")
        p1_new = make_project(r1_new, "P007_20261219_客户A_项目", "KHXM")
        write_tool_cfg(env, r1_old, p1_old)
        reset_c4d_state(fake_c4d, fake_c4d.FakeDoc("", "Untitled 1"))
        dlg = new_c4d_dialog(c4d_core)
        check((dlg._get_selected_project() or {}).get("path") == p1_old, "c4d ① initial selects old project")
        write_tool_cfg(env, r1_new, "")
        dlg.Timer(None)
        check((dlg._get_selected_project() or {}).get("path") == p1_new, "c4d ① Timer refresh selects remapped new-root project")
        badge = dlg.GetString(dlg.ID_PROJ_BADGE)
        check("沿用原选中项目（已按当前根目录匹配" in badge and "新工程请核对" in badge, "c4d ① carried-over badge: %r" % badge)

        # ---- ② 未保存新工程 + 根切换 + 原选中 P007 -> 新根按 P 编号匹配；保存/渲染前动作刷新写新根 ----
        r2_old, r2_new = os.path.join(base, "r2_old"), os.path.join(base, "r2_new")
        p2_old = make_project(r2_old, "P007_20261219_客户A_项目", "KHXM")
        p2_new = make_project(r2_new, "P007_20261219_客户A_改名项目", "KHXM")
        write_tool_cfg(env, r2_old, p2_old)
        reset_c4d_state(fake_c4d, fake_c4d.FakeDoc("", "Untitled 1"))
        dlg = new_c4d_dialog(c4d_core)
        check((dlg._get_selected_project() or {}).get("path") == p2_old, "c4d ② initial old selection")
        write_tool_cfg(env, r2_new, "")
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "刷新后保存"
        saved_before = len(fake_c4d.STATE["saved"])
        dlg._save_project("major")
        check(len(fake_c4d.STATE["saved"]) == saved_before + 1, "c4d ② save succeeded after action refresh")
        saved_path = fake_c4d.STATE["saved"][-1]
        check(os.path.normpath(saved_path).lower().startswith(os.path.normpath(p2_new).lower() + os.sep),
              "c4d ② unsaved save maps to new root: %r" % saved_path)
        check(os.path.isfile(saved_path) and not saved_path.lower().startswith(p2_old.lower()), "c4d ② old root untouched")
        check((dlg._get_selected_project() or {}).get("path") == p2_new, "c4d ② selection remapped to new-root P007")
        write_tool_cfg(env, r2_old, p2_old)
        reset_c4d_state(fake_c4d, fake_c4d.FakeDoc("", "Untitled 1"))
        dlg = new_c4d_dialog(c4d_core)
        write_tool_cfg(env, r2_new, "")
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "刷新后渲染"
        dlg._apply_render()
        rd = fake_c4d.STATE["doc"].GetActiveRenderData()
        render_path = rd[c4d_core.c4d.RDATA_PATH]
        check(os.path.normpath(render_path).lower().startswith(os.path.normpath(p2_new).lower() + os.sep),
              "c4d ② unsaved render maps to new root: %r" % render_path)
        check("刷新后渲染" in render_path and os.path.isdir(os.path.dirname(render_path)), "c4d ② render dir created in new root")
        check(not render_path.lower().startswith(p2_old.lower()), "c4d ② render does not write old root")

        # ---- ③ 旧根已保存文档物理路径 + 新根同名项目 -> 重映射；渲染/保存都写新根 ----
        r3_old, r3_new = os.path.join(base, "r3_old"), os.path.join(base, "r3_new")
        p3_old = make_project(r3_old, "P007_20261219_客户A_项目", "KHXM")
        p3_new = make_project(r3_new, "P007_20261219_客户A_项目", "KHXM")
        rel_old3 = os.path.join("04_CG三维工程", "01_三维源工程", "KHXM_CG_旧场景_V01_张三.c4d")
        old_doc3 = write_bytes(os.path.join(p3_old, rel_old3), b"old-c4d")
        write_tool_cfg(env, r3_old, p3_old)
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(old_doc3))
        dlg = new_c4d_dialog(c4d_core)
        check((dlg._get_selected_project() or {}).get("path") == p3_old, "c4d ③ initial physical project selected")
        write_tool_cfg(env, r3_new, "")
        dlg.Timer(None)
        check((dlg._get_selected_project() or {}).get("path") == p3_new, "c4d ③ remapped selection in new root")
        badge = dlg.GetString(dlg.ID_PROJ_BADGE)
        check("已按当前根目录匹配" in badge, "c4d ③ remap source badge: %r" % badge)
        doc_badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("已保存 · V01" in doc_badge and "已按当前根目录匹配" in doc_badge, "c4d ③ doc badge remapped: %r" % doc_badge)
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "重映射渲染"
        dlg._apply_render()
        render_path = fake_c4d.STATE["doc"].GetActiveRenderData()[c4d_core.c4d.RDATA_PATH]
        check(os.path.normpath(render_path).lower().startswith(os.path.normpath(p3_new).lower() + os.sep),
              "c4d ③ render writes new root: %r" % render_path)
        check(not render_path.lower().startswith(p3_old.lower()), "c4d ③ render not old root")
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "重映射保存"
        dlg._save_project("major")
        saved3 = fake_c4d.STATE["saved"][-1]
        check(os.path.normpath(saved3).lower().startswith(os.path.normpath(p3_new).lower() + os.sep) and os.path.isfile(saved3),
              "c4d ③ save writes new root: %r" % saved3)
        old_root_files3 = []
        for _r, _d, _fs in os.walk(p3_old):
            old_root_files3.extend(_fs)
        check(not any("重映射保存" in fn for fn in old_root_files3), "c4d ③ old root has no new saved file: %r" % old_root_files3)

        # ---- ④ 新根无匹配 -> 保持 RC26：当前文档物理项目仍识别并选中 ----
        r4_old, r4_new = os.path.join(base, "r4_old"), os.path.join(base, "r4_new")
        p4_old = make_project(r4_old, "P007_20261219_客户A_项目", "KHXM")
        make_project(r4_new, "P099_20261219_别的项目", "KHXM")
        old_doc4 = write_bytes(os.path.join(p4_old, rel_old3), b"old-c4d-rc26")
        write_tool_cfg(env, r4_old, p4_old)
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(old_doc4))
        dlg = new_c4d_dialog(c4d_core)
        check((dlg._get_selected_project() or {}).get("path") == p4_old, "c4d ④ initial old project selected")
        write_tool_cfg(env, r4_new, p4_old)
        listed = c4d_core.list_managed_projects(c4d_core.load_global_config())
        check(not any(os.path.normpath(p["path"]).lower() == os.path.normpath(p4_old).lower() for p in listed),
              "c4d list_managed_projects excludes out-of-root lastProjectPath: %r" % listed)
        check(all(os.path.normpath(p["path"]).lower().startswith(os.path.normpath(r4_new).lower() + os.sep) for p in listed),
              "c4d list only under new root: %r" % listed)
        dlg.Timer(None)
        check((dlg._get_selected_project() or {}).get("path") == p4_old, "c4d ④ RC26 keeps physical project selected")
        badge = dlg.GetString(dlg.ID_PROJ_BADGE)
        check("已识别" in badge and "已按当前根目录匹配" not in badge, "c4d ④ RC26 badge: %r" % badge)
        doc_badge = dlg.GetString(dlg.ID_CUR_DOC_BADGE)
        check("V01" in doc_badge and "已按当前根目录匹配" not in doc_badge, "c4d ④ RC26 doc badge: %r" % doc_badge)
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "RC26保存"
        dlg._save_project("major")
        saved4 = fake_c4d.STATE["saved"][-1]
        check(os.path.normpath(saved4).lower().startswith(os.path.normpath(p4_old).lower() + os.sep) and os.path.isfile(saved4),
              "c4d ④ RC26 saves into physical project: %r" % saved4)

        # ---- ⑤ 根未变只清空 lastProjectPath：不误报匹配，维持无全局激活项目语义 ----
        r5_old = os.path.join(base, "r5_old")
        p5_p7 = make_project(r5_old, "P007_20261219_客户A_项目", "KHXM")
        make_project(r5_old, "P050_20261219_客户B_项目", "KHXM")
        write_tool_cfg(env, r5_old, p5_p7)
        reset_c4d_state(fake_c4d, fake_c4d.FakeDoc("", "Untitled 1"))
        dlg = new_c4d_dialog(c4d_core)
        check((dlg._get_selected_project() or {}).get("path") == p5_p7, "c4d ⑤ initial active P007")
        write_tool_cfg(env, r5_old, "")
        dlg.Timer(None)
        check(dlg._get_selected_project() is None, "c4d ⑤ clearing lastProjectPath without root change selects nothing")
        badge = dlg.GetString(dlg.ID_PROJ_BADGE)
        check("无全局激活项目" in badge and "沿用" not in badge, "c4d ⑤ no false match badge: %r" % badge)

        # ---- ⑥ 配置变化刷新保留备注框/树备注框未保存编辑 ----
        r6_old, r6_new = os.path.join(base, "r6_old"), os.path.join(base, "r6_new")
        p6_old = make_project(r6_old, "P007_20261219_客户A_项目", "KHXM")
        p6_new = make_project(r6_new, "P007_20261219_客户A_项目", "KHXM")
        old_doc6 = write_bytes(os.path.join(p6_old, rel_old3), b"old-c4d-edit")
        write_bytes(os.path.join(p6_new, rel_old3), b"new-c4d-edit")
        write_tool_cfg(env, r6_old, p6_old)
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(old_doc6))
        dlg = new_c4d_dialog(c4d_core)
        rel_old3_win = rel_old3.replace("/", "\\")
        check(any(it.get("relPath") == rel_old3_win for it in dlg.tree_items), "c4d ⑥ tree selected doc: %r" % [it.get("relPath") for it in dlg.tree_items])
        dlg.SetString(dlg.ID_CUR_NOTE, "未保存当前备注")
        dlg.SetInt32(dlg.ID_CUR_STAR, dlg._star_to_idx("key"))
        dlg.SetString(dlg.ID_TREE_NOTE, "未保存列表备注")
        dlg.SetInt32(dlg.ID_TREE_STAR, dlg._star_to_idx("test"))
        write_tool_cfg(env, r6_new, "")
        dlg.Timer(None)
        check((dlg._get_selected_project() or {}).get("path") == p6_new, "c4d ⑥ remap happened during config refresh")
        check(dlg.GetString(dlg.ID_CUR_NOTE) == "未保存当前备注", "c4d ⑥ cur note edit preserved: %r" % dlg.GetString(dlg.ID_CUR_NOTE))
        check(dlg.GetInt32(dlg.ID_CUR_STAR) == dlg._star_to_idx("key"), "c4d ⑥ cur star edit preserved")
        check(dlg.GetString(dlg.ID_TREE_NOTE) == "未保存列表备注", "c4d ⑥ tree note edit preserved: %r" % dlg.GetString(dlg.ID_TREE_NOTE))
        check(dlg.GetInt32(dlg.ID_TREE_STAR) == dlg._star_to_idx("test"), "c4d ⑥ tree star edit preserved")
        # 同根仅改配置（署名）时也保留
        dlg.SetString(dlg.ID_CUR_NOTE, "再次未保存备注")
        write_tool_cfg(env, r6_new, "", author="李四")
        dlg.Timer(None)
        check(dlg.GetString(dlg.ID_CUR_NOTE) == "再次未保存备注", "c4d ⑥ cur note survives same-root config refresh")

        # ---- ⑦ 重映射备注 relPath 基于物理旧项目相对路径；保存进新根后相对新根且不留孤儿条目 ----
        r7_old, r7_new = os.path.join(base, "r7_old"), os.path.join(base, "r7_new")
        p7_old = make_project(r7_old, "P007_20261219_客户A_项目", "KHXM")
        p7_new = make_project(r7_new, "P007_20261219_客户A_项目", "KHXM")
        old_doc7 = write_bytes(os.path.join(p7_old, rel_old3), b"old-c4d-note")
        write_tool_cfg(env, r7_old, p7_old)
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(old_doc7))
        dlg = new_c4d_dialog(c4d_core)
        dlg.SetInt32(dlg.ID_CUR_STAR, dlg._star_to_idx("key"))
        dlg.SetString(dlg.ID_CUR_NOTE, "重映射备注")
        write_tool_cfg(env, r7_new, "")
        dlg._save_current_note()
        items7 = read_notes(p7_new)
        matched7 = [it for it in items7 if it.get("relPath", "").replace("/", "\\").lower() == rel_old3_win.lower()]
        check(len(matched7) == 1 and matched7[0].get("star") == "key" and matched7[0].get("note") == "重映射备注",
              "c4d ⑦ remapped note uses physical relative relPath: %r" % items7)
        check(all(":" not in it.get("relPath", "") for it in items7), "c4d ⑦ no absolute path in new root notes: %r" % items7)
        check(not read_notes(p7_old), "c4d ⑦ old root notes untouched: %r" % read_notes(p7_old))
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "重映射备注保存"
        dlg._save_project("major")
        saved7 = fake_c4d.STATE["saved"][-1]
        check(os.path.normpath(saved7).lower().startswith(os.path.normpath(p7_new).lower() + os.sep) and os.path.isfile(saved7),
              "c4d ⑦ project saved into new root: %r" % saved7)
        new_rel7 = os.path.relpath(saved7, p7_new).replace("/", "\\")
        items7b = read_notes(p7_new)
        matched7b = [it for it in items7b if it.get("relPath", "").replace("/", "\\").lower() == new_rel7.lower()]
        check(len(matched7b) == 1 and matched7b[0].get("note") == "重映射备注" and matched7b[0].get("star") == "key",
              "c4d ⑦ note relPath relative to new root after save: %r" % items7b)
        check(all(":" not in it.get("relPath", "") for it in items7b), "c4d ⑦ no absolute path after save: %r" % items7b)
        check(not [it for it in items7b if it.get("relPath", "").replace("/", "\\").lower() == rel_old3_win.lower()],
              "c4d ⑦ old remapped rel entry removed (no orphan): %r" % items7b)
    finally:
        c4d_core.SaveNameDialog.Open = orig_open


def test_blender_root_switch_refresh_and_remap(bl_core, helper, fake_bpy):
    env = make_tool_env("bl_root_switch")
    base = env.base
    # ---- 纯函数：重映射优先级（目录名 -> projectId -> P 编号）与列表过滤 ----
    pri_old = make_project(os.path.join(base, "pri_old"), "P007_20261219_原项目", "KHXM")
    set_project_meta(pri_old, project_id="ID-OLD")
    pri_new = os.path.join(base, "pri_new")
    pri_same = make_project(pri_new, "P007_20261219_原项目", "KHXM")
    set_project_meta(pri_same, project_id="ID-OTHER")
    pri_id = make_project(pri_new, "P099_20261219_不同名", "KHXM")
    set_project_meta(pri_id, project_id="ID-OLD")
    check(bl_core.find_project_in_root_matching(pri_new, pri_old) == pri_same, "blender remap dir name has top priority")
    id_old = make_project(os.path.join(base, "id_old"), "P050_20261219_旧名", "KHXM")
    set_project_meta(id_old, project_id="ID-PID")
    id_new_root = os.path.join(base, "id_new")
    id_match = make_project(id_new_root, "P099_20261219_别名", "KHXM")
    set_project_meta(id_match, project_id="ID-PID")
    id_pnum = make_project(id_new_root, "P050_20261219_另一", "KHXM")
    set_project_meta(id_pnum, project_id="ID-OTHER")
    check(bl_core.find_project_in_root_matching(id_new_root, id_old) == id_match, "blender remap projectId beats P number")
    num_old = make_project(os.path.join(base, "num_old"), "P060_20261219_旧", "KHXM")
    set_project_meta(num_old, project_id="ID-A")
    num_new_root = os.path.join(base, "num_new")
    num_match = make_project(num_new_root, "P060_20261219_新", "KHXM")
    set_project_meta(num_match, project_id="ID-B")
    check(bl_core.find_project_in_root_matching(num_new_root, num_old) == num_match, "blender remap P number fallback")
    nomatch_root = os.path.join(base, "nomatch_new")
    make_project(nomatch_root, "P099_20261219_无关", "KHXM")
    det_none = bl_core.resolve_project_detection({"projectsRoot": nomatch_root}, num_old)
    check(det_none and det_none["path"] == num_old and not det_none["remapped"], "blender no match returns physical not remapped")

    # ---- ① 根目录切换 old->new（last 清空，未保存新工程）：心跳刷新沿用原选中项目 ----
    r1_old, r1_new = os.path.join(base, "r1_old"), os.path.join(base, "r1_new")
    p1_old = make_project(r1_old, "P007_20261219_客户A_项目", "KHXM")
    p1_new = make_project(r1_new, "P007_20261219_客户A_项目", "KHXM")
    write_tool_cfg(env, r1_old, p1_old)
    se = fresh_blender_env(helper, fake_bpy, "bl_r1", initial_fp="", tool_env=env)
    check(se.props.project_path == p1_old and "全局激活" in helper._PROJECT_SOURCE_LABEL, "blender ① initial old global project")
    write_tool_cfg(env, r1_new, "")
    helper._STATUS_TIMER_RUNNING = True
    try:
        rv = helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(rv == 2.0, "blender ① heartbeat returned interval")
    check(se.props.project_path == p1_new, "blender ① heartbeat refresh selects new-root matched project: %r" % se.props.project_path)
    check("沿用原选中项目（已按当前根目录匹配" in helper._PROJECT_SOURCE_LABEL and "新工程请核对" in helper._PROJECT_SOURCE_LABEL,
          "blender ① carried-over source label: %r" % helper._PROJECT_SOURCE_LABEL)
    texts = bl_panel_texts(helper, se.ctx)
    check(any("沿用原选中项目" in t for t in texts), "blender ① panel shows carried-over source: %r" % texts)

    # ---- ② 未保存新工程 + 根切换 + 原选中 P007 -> 新根 P 编号匹配；保存/渲染动作前刷新 ----
    r2_old, r2_new = os.path.join(base, "r2_old"), os.path.join(base, "r2_new")
    p2_old = make_project(r2_old, "P007_20261219_客户A_项目", "KHXM")
    p2_new = make_project(r2_new, "P007_20261219_客户A_改名项目", "KHXM")
    write_tool_cfg(env, r2_old, p2_old)
    se = fresh_blender_env(helper, fake_bpy, "bl_r2", initial_fp="", tool_env=env)
    check(se.props.project_path == p2_old, "blender ② initial old selection")
    write_tool_cfg(env, r2_new, "")
    op = helper.PST_OT_SaveBlendSpec()
    res = op.invoke(se.ctx, None)
    check(res == {"RUNNING_MODAL"}, "blender ② save dialog invoked after action-before refresh")
    op.save_name = "刷新后保存"
    res = op.execute(se.ctx)
    check(res == {"FINISHED"}, "blender ② unsaved save finished")
    saved2 = BLENDER_STATE["save_calls"][-1]
    check(os.path.normpath(saved2).lower().startswith(os.path.normpath(p2_new).lower() + os.sep) and os.path.isfile(saved2),
          "blender ② unsaved save maps to new root: %r" % saved2)
    check(not any("刷新后保存" in fn for _r, _d, fs in os.walk(p2_old) for fn in fs), "blender ② old root untouched")
    check(se.props.project_path == p2_new, "blender ② selection remapped to new-root P007")
    write_tool_cfg(env, r2_old, p2_old)
    se2 = fresh_blender_env(helper, fake_bpy, "bl_r2b", initial_fp="", tool_env=env)
    write_tool_cfg(env, r2_new, "")
    rop = helper.PST_OT_ApplyRenderPath()
    res = rop.invoke(se2.ctx, None)
    check(res == {"RUNNING_MODAL"}, "blender ② render dialog invoked after action-before refresh")
    rop.render_name = "刷新后渲染"
    res = rop.execute(se2.ctx)
    check(res == {"FINISHED"}, "blender ② unsaved render finished")
    fpath2 = se2.ctx.scene.render.filepath
    check(os.path.normpath(fpath2).lower().startswith(os.path.normpath(p2_new).lower() + os.sep),
          "blender ② unsaved render maps to new root: %r" % fpath2)
    check("刷新后渲染" in fpath2 and os.path.isdir(os.path.dirname(fpath2)), "blender ② render dir created in new root")
    check(not fpath2.lower().startswith(p2_old.lower()), "blender ② render does not write old root")
    check(se2.props.project_path == p2_new, "blender ② render action remapped selection")

    # ---- ③ 旧根已保存文档 + 新根同名项目 -> 重映射；渲染/保存均写新根 ----
    r3_old, r3_new = os.path.join(base, "r3_old"), os.path.join(base, "r3_new")
    p3_old = make_project(r3_old, "P007_20261219_客户A_项目", "KHXM")
    p3_new = make_project(r3_new, "P007_20261219_客户A_项目", "KHXM")
    rel_old3 = os.path.join("04_CG三维工程", "01_三维源工程", "KHXM_CG_旧场景_V01_张三.blend")
    old_doc3 = write_bytes(os.path.join(p3_old, rel_old3), b"old-blend")
    write_tool_cfg(env, r3_old, p3_old)
    se = fresh_blender_env(helper, fake_bpy, "bl_r3", initial_fp=old_doc3, tool_env=env)
    check(se.props.project_path == p3_old and "已自动识别" in helper._PROJECT_SOURCE_LABEL, "blender ③ initial detected old project")
    check(helper._current_doc_badge_info(se.ctx, se.props)["version"] == "V01", "blender ③ initial badge V01")
    write_tool_cfg(env, r3_new, "")
    helper._STATUS_TIMER_RUNNING = True
    try:
        helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(se.props.project_path == p3_new, "blender ③ remapped new-root project selected: %r" % se.props.project_path)
    check("已按当前根目录匹配" in helper._PROJECT_SOURCE_LABEL, "blender ③ remap source label: %r" % helper._PROJECT_SOURCE_LABEL)
    info3 = helper._current_doc_badge_info(se.ctx, se.props)
    check(info3["version"] == "V01" and "已按当前根目录匹配" in info3["project"] and info3["file"] == os.path.basename(old_doc3),
          "blender ③ doc badge remapped physical rel: %r" % info3)
    rop = helper.PST_OT_ApplyRenderPath()
    rop.invoke(se.ctx, None)
    rop.render_name = "重映射渲染"
    check(rop.execute(se.ctx) == {"FINISHED"}, "blender ③ render finished")
    fpath3 = se.ctx.scene.render.filepath
    check(os.path.normpath(fpath3).lower().startswith(os.path.normpath(p3_new).lower() + os.sep),
          "blender ③ render writes new root: %r" % fpath3)
    check(not fpath3.lower().startswith(p3_old.lower()), "blender ③ render not old root")
    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(se.ctx, None)
    op.save_name = "重映射保存"
    check(op.execute(se.ctx) == {"FINISHED"}, "blender ③ save finished")
    saved3 = BLENDER_STATE["save_calls"][-1]
    check(os.path.normpath(saved3).lower().startswith(os.path.normpath(p3_new).lower() + os.sep) and os.path.isfile(saved3),
          "blender ③ save writes new root: %r" % saved3)
    check(not any("重映射保存" in fn for _r, _d, fs in os.walk(p3_old) for fn in fs), "blender ③ old root has no new saved file")
    info3b = helper._current_doc_badge_info(se.ctx, se.props)
    check("已保存" in info3b["headline"] and "已按当前根目录匹配" not in info3b["project"], "blender ③ badge after save: %r" % info3b)

    # ---- ④ 新根无匹配 -> 保持 RC26：当前文档物理项目仍识别并选中 ----
    r4_old, r4_new = os.path.join(base, "r4_old"), os.path.join(base, "r4_new")
    p4_old = make_project(r4_old, "P007_20261219_客户A_项目", "KHXM")
    make_project(r4_new, "P099_20261219_别的项目", "KHXM")
    old_doc4 = write_bytes(os.path.join(p4_old, rel_old3), b"old-blend-rc26")
    write_tool_cfg(env, r4_old, p4_old)
    se = fresh_blender_env(helper, fake_bpy, "bl_r4", initial_fp=old_doc4, tool_env=env)
    check(se.props.project_path == p4_old, "blender ④ initial physical project selected")
    write_tool_cfg(env, r4_new, p4_old)
    listed = bl_core.list_managed_projects(bl_core.load_global_config())
    check(not any(os.path.normpath(p["path"]).lower() == os.path.normpath(p4_old).lower() for p in listed),
          "blender list_managed_projects excludes out-of-root lastProjectPath: %r" % listed)
    check(all(os.path.normpath(p["path"]).lower().startswith(os.path.normpath(r4_new).lower() + os.sep) for p in listed),
          "blender list only under new root: %r" % listed)
    helper._STATUS_TIMER_RUNNING = True
    try:
        helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(se.props.project_path == p4_old, "blender ④ RC26 keeps physical project selected: %r" % se.props.project_path)
    check("已自动识别" in helper._PROJECT_SOURCE_LABEL and "已按当前根目录匹配" not in helper._PROJECT_SOURCE_LABEL,
          "blender ④ RC26 source label: %r" % helper._PROJECT_SOURCE_LABEL)
    info4 = helper._current_doc_badge_info(se.ctx, se.props)
    check(info4["version"] == "V01" and "已按当前根目录匹配" not in info4["project"], "blender ④ RC26 doc badge: %r" % info4)
    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(se.ctx, None)
    op.save_name = "RC26保存"
    check(op.execute(se.ctx) == {"FINISHED"}, "blender ④ RC26 save finished")
    saved4 = BLENDER_STATE["save_calls"][-1]
    check(os.path.normpath(saved4).lower().startswith(os.path.normpath(p4_old).lower() + os.sep) and os.path.isfile(saved4),
          "blender ④ RC26 saves into physical project: %r" % saved4)

    # ---- ⑤ 根未变只清空 lastProjectPath：不误报匹配，维持默认列表首项语义 ----
    r5_old = os.path.join(base, "r5_old")
    p5_p7 = make_project(r5_old, "P007_20261219_客户A_项目", "KHXM")
    p5_p50 = make_project(r5_old, "P050_20261219_客户B_项目", "KHXM")
    write_tool_cfg(env, r5_old, p5_p7)
    se = fresh_blender_env(helper, fake_bpy, "bl_r5", initial_fp="", tool_env=env)
    check(se.props.project_path == p5_p7, "blender ⑤ initial active P007")
    write_tool_cfg(env, r5_old, "")
    helper._STATUS_TIMER_RUNNING = True
    try:
        helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(se.props.project_path == p5_p50, "blender ⑤ clearing lastProjectPath without root change falls back to first project: %r" % se.props.project_path)
    check("默认列表首项（暂无全局激活）" in helper._PROJECT_SOURCE_LABEL and "沿用" not in helper._PROJECT_SOURCE_LABEL,
          "blender ⑤ no false match source: %r" % helper._PROJECT_SOURCE_LABEL)
    texts = bl_panel_texts(helper, se.ctx)
    check(any("默认列表首项" in t for t in texts) and not any("沿用" in t for t in texts), "blender ⑤ panel source: %r" % texts)

    # ---- ⑥ 配置变化刷新保留备注框/树备注框未保存编辑 ----
    r6_old, r6_new = os.path.join(base, "r6_old"), os.path.join(base, "r6_new")
    p6_old = make_project(r6_old, "P007_20261219_客户A_项目", "KHXM")
    p6_new = make_project(r6_new, "P007_20261219_客户A_项目", "KHXM")
    old_doc6 = write_bytes(os.path.join(p6_old, rel_old3), b"old-blend-edit")
    write_bytes(os.path.join(p6_new, rel_old3), b"new-blend-edit")
    write_tool_cfg(env, r6_old, p6_old)
    se = fresh_blender_env(helper, fake_bpy, "bl_r6", initial_fp=old_doc6, tool_env=env)
    check(se.props.project_path == p6_old, "blender ⑥ initial old project")
    se.props.cur_note = "未保存当前备注"
    se.props.cur_star = "key"
    write_tool_cfg(env, r6_new, "")
    helper._STATUS_TIMER_RUNNING = True
    try:
        helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(se.props.project_path == p6_new, "blender ⑥ remap happened during config refresh")
    check(se.props.cur_note == "未保存当前备注" and se.props.cur_star == "key",
          "blender ⑥ cur note/star edit preserved: %r / %r" % (se.props.cur_note, se.props.cur_star))
    se.props.cur_note = "再次未保存备注"
    write_tool_cfg(env, r6_new, "", author="李四")
    helper._STATUS_TIMER_RUNNING = True
    try:
        helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(se.props.cur_note == "再次未保存备注" and se.props.cur_star == "key",
          "blender ⑥ note/star survive same-root config refresh")

    # 列表备注编辑弹窗（树备注框）在配置变化心跳时不被覆盖，确认后写入
    write_tool_cfg(env, r6_new, p6_new, author="王五")
    se2 = fresh_blender_env(helper, fake_bpy, "bl_r6b", initial_fp=os.path.join(p6_new, rel_old3), tool_env=env)
    check(len(se2.props.file_items) >= 1, "blender ⑥ tree list has doc item")
    eop = helper.PST_OT_EditSelectedNote()
    check(eop.invoke(se2.ctx, None) == {"RUNNING_MODAL"} and helper._EDIT_DIALOG_BASE is not None, "blender ⑥ edit note dialog opened")
    eop.star_val = "main"
    eop.note_text = "未保存列表备注"
    write_tool_cfg(env, r6_new, p6_new, author="赵六")
    helper._STATUS_TIMER_RUNNING = True
    try:
        helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(helper._EDIT_DIALOG_BASE is not None and eop.note_text == "未保存列表备注",
          "blender ⑥ heartbeat skip keeps tree note edit dialog intact")
    res = eop.execute(se2.ctx)
    check(res == {"FINISHED"}, "blender ⑥ edit note saved after config refresh: %r" % res)
    rel_old3_win = rel_old3.replace("/", "\\")
    items6 = read_notes(p6_new)
    matched6 = [it for it in items6 if it.get("relPath", "").replace("/", "\\").lower() == rel_old3_win.lower()]
    check(len(matched6) == 1 and matched6[0].get("note") == "未保存列表备注" and matched6[0].get("star") == "main",
          "blender ⑥ tree note saved: %r" % items6)
    # 配置变化同时真实切换文档：才重置备注编辑框并从新文档对应项目备注载入
    write_tool_cfg(env, r6_new, p6_new, author="钱七")
    se3 = fresh_blender_env(helper, fake_bpy, "bl_r6c", initial_fp=os.path.join(p6_new, rel_old3), tool_env=env)
    se3.props.cur_note = "旧文档未保存备注"
    se3.props.cur_star = "key"
    write_tool_cfg(env, r6_new, p6_new, author="孙八")
    fake_bpy.data.filepath = old_doc6
    helper._STATUS_TIMER_RUNNING = True
    try:
        helper._status_heartbeat_tick()
    finally:
        helper._STATUS_TIMER_RUNNING = False
    check(se3.props.project_path == p6_new, "blender ⑥ doc switch + config change remaps/selects new root project")
    check(se3.props.cur_note == "未保存列表备注" and se3.props.cur_star == "main",
          "blender ⑥ real doc switch resets editor and loads note: %r / %r" % (se3.props.cur_note, se3.props.cur_star))

    # ---- ⑦ 重映射备注 relPath 基于物理旧项目相对路径；保存进新根后相对新根且不留孤儿条目 ----
    r7_old, r7_new = os.path.join(base, "r7_old"), os.path.join(base, "r7_new")
    p7_old = make_project(r7_old, "P007_20261219_客户A_项目", "KHXM")
    p7_new = make_project(r7_new, "P007_20261219_客户A_项目", "KHXM")
    old_doc7 = write_bytes(os.path.join(p7_old, rel_old3), b"old-blend-note")
    write_tool_cfg(env, r7_old, p7_old)
    se = fresh_blender_env(helper, fake_bpy, "bl_r7", initial_fp=old_doc7, tool_env=env)
    se.props.cur_note = "重映射备注"
    se.props.cur_star = "key"
    write_tool_cfg(env, r7_new, "")
    res = helper.PST_OT_SaveCurrentNote().execute(se.ctx)
    check(res == {"FINISHED"}, "blender ⑦ save current note after remap finished (action-before refresh): %r" % res)
    items7 = read_notes(p7_new)
    matched7 = [it for it in items7 if it.get("relPath", "").replace("/", "\\").lower() == rel_old3_win.lower()]
    check(len(matched7) == 1 and matched7[0].get("star") == "key" and matched7[0].get("note") == "重映射备注",
          "blender ⑦ remapped note uses physical relative relPath: %r" % items7)
    check(all(":" not in it.get("relPath", "") for it in items7), "blender ⑦ no absolute path in new root notes: %r" % items7)
    check(not read_notes(p7_old), "blender ⑦ old root notes untouched: %r" % read_notes(p7_old))
    op = helper.PST_OT_SaveBlendSpec()
    op.invoke(se.ctx, None)
    op.save_name = "重映射备注保存"
    res = op.execute(se.ctx)
    check(res == {"FINISHED"}, "blender ⑦ save project into new root finished: %r" % res)
    saved7 = BLENDER_STATE["save_calls"][-1]
    check(os.path.normpath(saved7).lower().startswith(os.path.normpath(p7_new).lower() + os.sep) and os.path.isfile(saved7),
          "blender ⑦ project saved into new root: %r" % saved7)
    new_rel7 = os.path.relpath(saved7, p7_new).replace("/", "\\")
    items7b = read_notes(p7_new)
    matched7b = [it for it in items7b if it.get("relPath", "").replace("/", "\\").lower() == new_rel7.lower()]
    check(len(matched7b) == 1 and matched7b[0].get("note") == "重映射备注" and matched7b[0].get("star") == "key",
          "blender ⑦ note relPath relative to new root after save: %r" % items7b)
    check(all(":" not in it.get("relPath", "") for it in items7b), "blender ⑦ no absolute path after save: %r" % items7b)
    check(not [it for it in items7b if it.get("relPath", "").replace("/", "\\").lower() == rel_old3_win.lower()],
          "blender ⑦ old remapped rel entry removed (no orphan): %r" % items7b)


# ============================================================================
# 第 2 轮复核修复回归（F1 树备注目标/保留、F2 手动选项目归属、F3 签名、F4 窄窗口）
# ============================================================================
def _notes_for_rel(proj_path, rel):
    want = (rel or "").replace("/", "\\").lstrip("\\").lower()
    out = []
    for it in read_notes(proj_path):
        r = (it.get("relPath", "") or "").replace("/", "\\").lstrip("\\").lower()
        if r == want:
            out.append(it)
    return out


def _norm_same(a, b):
    return bool(a and b and os.path.normpath(a).lower() == os.path.normpath(b).lower())


def _clear_project_notes(proj_path):
    fp = os.path.join(proj_path, ".project_notes.json")
    if os.path.isfile(fp):
        os.remove(fp)


def test_c4d_tree_note_preserve_noncurrent_row_f1(c4d_core, fake_c4d):
    env = make_tool_env("c4d_f1")
    base = env.base
    r_old, r_new, r_missing = (
        os.path.join(base, "r_old"),
        os.path.join(base, "r_new"),
        os.path.join(base, "r_missing"),
    )
    p_old = make_project(r_old, "P007_20261219_客户A_项目", "KHXM")
    p_new = make_project(r_new, "P007_20261219_客户A_项目", "KHXM")
    p_missing = make_project(r_missing, "P007_20261219_客户A_项目", "KHXM")
    rel_doc = os.path.join("04_CG三维工程", "01_三维源工程", "KHXM_CG_当前文档_V01_张三.c4d")
    rel_other = os.path.join("04_CG三维工程", "01_三维源工程", "KHXM_CG_其他工程_V01_李四.c4d")
    doc_old = write_bytes(os.path.join(p_old, rel_doc), b"doc-old")
    write_bytes(os.path.join(p_old, rel_other), b"other-old")
    write_bytes(os.path.join(p_new, rel_doc), b"doc-new")
    write_bytes(os.path.join(p_new, rel_other), b"other-new")
    write_bytes(os.path.join(p_missing, rel_doc), b"doc-missing-root")
    other_name = os.path.basename(rel_other)
    doc_name = os.path.basename(rel_doc)

    def open_old_dialog():
        for _p in (p_old, p_new, p_missing):
            _clear_project_notes(_p)
        write_tool_cfg(env, r_old, p_old, author="张三")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(doc_old))
        dlg = new_c4d_dialog(c4d_core)
        other = [it for it in dlg.tree_items if it.get("fileName") == other_name][0]
        dlg.tree_model.Select(dlg.tree_items, None, other, c4d_core.c4d.SELECTION_NEW)
        return dlg, other

    # A) 同根仅改署名配置：非当前文档的选中树行 + 未保存备注/星标保持，不跳到当前文档行
    dlg, _ = open_old_dialog()
    dlg.SetString(dlg.ID_TREE_NOTE, "未保存其他工程备注")
    dlg.SetInt32(dlg.ID_TREE_STAR, dlg._star_to_idx("main"))
    write_tool_cfg(env, r_old, p_old, author="李四")
    dlg.Timer(None)
    sel = dlg._get_selected_tree_item() or {}
    check(sel.get("fileName") == other_name, "c4d F1 same-root keeps selected non-current row: %r" % sel)
    check((dlg._get_selected_project() or {}).get("path") == p_old, "c4d F1 same-root project unchanged")
    check(dlg.GetString(dlg.ID_TREE_NOTE) == "未保存其他工程备注", "c4d F1 same-root tree note preserved: %r" % dlg.GetString(dlg.ID_TREE_NOTE))
    check(dlg.GetInt32(dlg.ID_TREE_STAR) == dlg._star_to_idx("main"), "c4d F1 same-root tree star preserved")
    check(dlg._tree_loaded_key == dlg._note_action_key(p_old, rel_other), "c4d F1 same-root loaded key stable: %r" % dlg._tree_loaded_key)
    dlg._save_tree_item_note()
    m = _notes_for_rel(p_old, rel_other)
    check(len(m) == 1 and m[0].get("note") == "未保存其他工程备注" and m[0].get("star") == "main",
          "c4d F1 same-root save writes selected other row: %r" % read_notes(p_old))
    check(not _notes_for_rel(p_old, rel_doc), "c4d F1 same-root current doc row untouched")

    # B) 根切换 old->new（新根同名项目含同 rel 文件）：选中行与未保存输入映射到新根项目同 rel 行
    dlg, _ = open_old_dialog()
    dlg.SetString(dlg.ID_TREE_NOTE, "根切换保留其他备注")
    dlg.SetInt32(dlg.ID_TREE_STAR, dlg._star_to_idx("key"))
    write_tool_cfg(env, r_new, "", author="张三")
    dlg.Timer(None)
    sel = dlg._get_selected_tree_item() or {}
    check((dlg._get_selected_project() or {}).get("path") == p_new, "c4d F1 root switch remaps project")
    check(sel.get("fileName") == other_name, "c4d F1 root switch keeps same rel row, not doc row: %r" % sel)
    check(dlg.GetString(dlg.ID_TREE_NOTE) == "根切换保留其他备注" and dlg.GetInt32(dlg.ID_TREE_STAR) == dlg._star_to_idx("key"),
          "c4d F1 root switch preserves tree note/star")
    check(dlg._tree_loaded_key == dlg._note_action_key(p_new, rel_other),
          "c4d F1 root switch migrated tree loaded key: %r" % dlg._tree_loaded_key)
    dlg._save_tree_item_note()
    m = _notes_for_rel(p_new, rel_other)
    check(len(m) == 1 and m[0].get("note") == "根切换保留其他备注" and m[0].get("star") == "key",
          "c4d F1 root switch save writes new-root other row: %r" % read_notes(p_new))
    check(not _notes_for_rel(p_old, rel_other), "c4d F1 root switch old root notes untouched")
    check(not _notes_for_rel(p_new, rel_doc), "c4d F1 root switch new-root doc row untouched")

    # C) 新根有同名项目但没有原选中 rel 行：不强行跳到当前文档行，保留编辑内容，不写错文件
    dlg, _ = open_old_dialog()
    dlg.SetString(dlg.ID_TREE_NOTE, "新根无行也要保留")
    dlg.SetInt32(dlg.ID_TREE_STAR, dlg._star_to_idx("test"))
    write_tool_cfg(env, r_missing, "", author="张三")
    dlg.Timer(None)
    check((dlg._get_selected_project() or {}).get("path") == p_missing, "c4d F1 missing-row root switch remaps project")
    check(dlg._get_selected_tree_item() is None, "c4d F1 missing-row does not force select current doc row: %r" % dlg._get_selected_tree_item())
    check(dlg.GetString(dlg.ID_TREE_NOTE) == "新根无行也要保留" and dlg.GetInt32(dlg.ID_TREE_STAR) == dlg._star_to_idx("test"),
          "c4d F1 missing-row preserves edit content")
    check(dlg._tree_loaded_key == dlg._note_action_key(p_missing, rel_other),
          "c4d F1 missing-row pending key mapped to new project rel: %r" % dlg._tree_loaded_key)
    fake_c4d.STATE["messages"] = []
    dlg._save_tree_item_note()
    check(not read_notes(p_missing) and not read_notes(p_old), "c4d F1 missing-row save writes no wrong project/file")
    check(any("点选一个工程文件" in m for m in fake_c4d.STATE["messages"]), "c4d F1 missing-row save shows explicit message")
    check(dlg.GetString(dlg.ID_TREE_NOTE) == "新根无行也要保留", "c4d F1 missing-row note still preserved after blocked save")
    # 用户主动点选另一行（当前文档行）：保持既有行为，载入所点行磁盘内容
    doc_row = [it for it in dlg.tree_items if it.get("fileName") == doc_name][0]
    dlg.tree_model.Select(dlg.tree_items, None, doc_row, c4d_core.c4d.SELECTION_NEW)
    check(dlg.GetString(dlg.ID_TREE_NOTE) == "" and dlg._tree_loaded_key == dlg._note_action_key(p_missing, rel_doc),
          "c4d F1 user row click keeps existing reset behavior: %r" % dlg.GetString(dlg.ID_TREE_NOTE))

    # D) 大窗编辑记住打开时目标行：弹出期间配置切根，确认写入记住目标的新根同 rel 行，不写当前文档行
    dlg, _ = open_old_dialog()
    orig_popup = c4d_core.NotePopupDialog

    class PopupSwitchRoot(orig_popup):
        def Open(self, *a, **kw):
            write_tool_cfg(env, r_new, "", author="张三")
            self._text = "大窗记住目标备注"
            self.confirmed = True
            return True

    c4d_core.NotePopupDialog = PopupSwitchRoot
    try:
        dlg.Command(dlg.ID_BTN_POPUP_NOTE, None)
    finally:
        c4d_core.NotePopupDialog = orig_popup
    m = _notes_for_rel(p_new, rel_other)
    check(len(m) == 1 and m[0].get("note") == "大窗记住目标备注", "c4d F1 popup writes remembered target new-root row: %r" % read_notes(p_new))
    check(not _notes_for_rel(p_new, rel_doc), "c4d F1 popup does not write current doc row")
    check(not _notes_for_rel(p_old, rel_other), "c4d F1 popup does not write old root row")
    check(dlg._popup_note_target is None, "c4d F1 popup target cleared after confirm")

    # E) 大窗目标已失效（新根无对应文件）：明确提示且绝不写到当前文档/其他行
    dlg, _ = open_old_dialog()

    class PopupInvalidTarget(orig_popup):
        def Open(self, *a, **kw):
            write_tool_cfg(env, r_missing, "", author="张三")
            self._text = "失效目标备注"
            self.confirmed = True
            return True

    c4d_core.NotePopupDialog = PopupInvalidTarget
    fake_c4d.STATE["messages"] = []
    try:
        dlg.Command(dlg.ID_BTN_POPUP_NOTE, None)
    finally:
        c4d_core.NotePopupDialog = orig_popup
    check(not read_notes(p_missing) and not read_notes(p_old), "c4d F1 popup invalid target writes nowhere: %r / %r" % (read_notes(p_missing), read_notes(p_old)))
    check(any("没有写入任何文件" in m for m in fake_c4d.STATE["messages"]),
          "c4d F1 popup invalid target shows explicit message: %r" % fake_c4d.STATE["messages"])
    check(dlg._popup_note_target is None and "未写入" in dlg.GetString(dlg.ID_STATUS),
          "c4d F1 popup invalid target status explicit: %r" % dlg.GetString(dlg.ID_STATUS))


def test_c4d_manual_project_switch_note_ownership_f2(c4d_core, fake_c4d):
    env = make_tool_env("c4d_f2")
    base = env.base
    r_old = os.path.join(base, "r_old")
    p7 = make_project(r_old, "P007_20261219_客户A_项目", "KHXM")
    p8 = make_project(r_old, "P008_20261219_客户B_项目", "KHXM")
    rel = os.path.join("04_CG三维工程", "01_三维源工程", "KHXM_CG_当前文档_V01_张三.c4d")
    doc7 = write_bytes(os.path.join(p7, rel), b"doc-p7")

    def fresh_old():
        for _p in (p7, p8):
            _clear_project_notes(_p)
        write_tool_cfg(env, r_old, p7, author="张三")
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(doc7))
        dlg = new_c4d_dialog(c4d_core)
        idx8 = [i for i, p in enumerate(dlg.projects) if _norm_same(p["path"], p8)][0]
        dlg.SetInt32(dlg.ID_PROJ, idx8 + 1)
        dlg.Command(dlg.ID_PROJ, None)
        return dlg

    # A) 手动切到 P008 + 写当前备注/星标 -> 同根改署名配置刷新 -> 仍选 P008，备注仍归 P008
    dlg = fresh_old()
    check((dlg._get_selected_project() or {}).get("path") == p8, "c4d F2 manual switch selects P008")
    check("手动" in dlg.GetString(dlg.ID_PROJ_BADGE), "c4d F2 manual badge explicit: %r" % dlg.GetString(dlg.ID_PROJ_BADGE))
    dlg.SetString(dlg.ID_CUR_NOTE, "给P008的备注")
    dlg.SetInt32(dlg.ID_CUR_STAR, dlg._star_to_idx("key"))
    check(dlg._loaded_key == dlg._note_action_key(p8, rel), "c4d F2 manual P008 note loaded key: %r" % dlg._loaded_key)
    write_tool_cfg(env, r_old, p7, author="李四")
    dlg.Timer(None)
    check((dlg._get_selected_project() or {}).get("path") == p8, "c4d F2 same-root config refresh keeps manual P008: %r" % (dlg._get_selected_project() or {}).get("path"))
    check("手动" in dlg.GetString(dlg.ID_PROJ_BADGE), "c4d F2 same-root manual badge preserved: %r" % dlg.GetString(dlg.ID_PROJ_BADGE))
    check(dlg.GetString(dlg.ID_CUR_NOTE) == "给P008的备注" and dlg.GetInt32(dlg.ID_CUR_STAR) == dlg._star_to_idx("key"),
          "c4d F2 same-root note/star preserved: %r/%r" % (dlg.GetString(dlg.ID_CUR_NOTE), dlg.GetInt32(dlg.ID_CUR_STAR)))
    check(dlg._loaded_key == dlg._note_action_key(p8, rel), "c4d F2 same-root loaded key stays P008: %r" % dlg._loaded_key)
    dlg._save_current_note()
    m8 = _notes_for_rel(p8, rel)
    check(len(m8) == 1 and m8[0].get("note") == "给P008的备注" and m8[0].get("star") == "key",
          "c4d F2 save writes P008 notes: %r" % read_notes(p8))
    check(not read_notes(p7), "c4d F2 P007 notes stay empty: %r" % read_notes(p7))

    # B) 根切换且新根有同名 P008 -> 选区与未保存备注映射到新根 P008，而不是自动识别的 P007
    r_new = os.path.join(base, "r_new")
    n7 = make_project(r_new, "P007_20261219_客户A_项目", "KHXM")
    n8 = make_project(r_new, "P008_20261219_客户B_项目", "KHXM")
    dlg = fresh_old()
    dlg.SetString(dlg.ID_CUR_NOTE, "映射到新根P008")
    dlg.SetInt32(dlg.ID_CUR_STAR, dlg._star_to_idx("main"))
    write_tool_cfg(env, r_new, "", author="张三")
    dlg.Timer(None)
    check((dlg._get_selected_project() or {}).get("path") == n8, "c4d F2 root switch maps manual P008 to new root P008: %r" % (dlg._get_selected_project() or {}).get("path"))
    check("手动" in dlg.GetString(dlg.ID_PROJ_BADGE) and "已按当前根目录匹配" in dlg.GetString(dlg.ID_PROJ_BADGE),
          "c4d F2 remapped manual badge: %r" % dlg.GetString(dlg.ID_PROJ_BADGE))
    check(dlg.GetString(dlg.ID_CUR_NOTE) == "映射到新根P008" and dlg.GetInt32(dlg.ID_CUR_STAR) == dlg._star_to_idx("main"),
          "c4d F2 remap preserves note/star")
    check(dlg._loaded_key == dlg._note_action_key(n8, rel), "c4d F2 remap migrates loaded key to new P008: %r" % dlg._loaded_key)
    dlg._save_current_note()
    check(len(_notes_for_rel(n8, rel)) == 1 and _notes_for_rel(n8, rel)[0].get("note") == "映射到新根P008",
          "c4d F2 remap save writes new P008: %r" % read_notes(n8))
    check(not read_notes(p8) and not read_notes(n7), "c4d F2 remap does not write old P008 or new P007: %r / %r" % (read_notes(p8), read_notes(n7)))

    # C) 根切换新根无 P008 匹配（但新根有同名 P007 会被自动识别）-> 保留原选 P008 为外部项目，不静默回退自动识别的 P007；保存写回原 P008
    r_none = os.path.join(base, "r_none")
    none7 = make_project(r_none, "P007_20261219_客户A_项目", "KHXM")
    none99 = make_project(r_none, "P099_20261219_无关项目", "KHXM")
    dlg = fresh_old()
    dlg.SetString(dlg.ID_CUR_NOTE, "无匹配保留原P008")
    dlg.SetInt32(dlg.ID_CUR_STAR, dlg._star_to_idx("test"))
    write_tool_cfg(env, r_none, "", author="张三")
    dlg.Timer(None)
    check((dlg._get_selected_project() or {}).get("path") == p8, "c4d F2 unmatched root switch keeps manual P008 external: %r" % (dlg._get_selected_project() or {}).get("path"))
    check("手动" in dlg.GetString(dlg.ID_PROJ_BADGE) and ("未找到匹配" in dlg.GetString(dlg.ID_PROJ_BADGE) or "保留原项目" in dlg.GetString(dlg.ID_PROJ_BADGE)),
          "c4d F2 unmatched manual badge: %r" % dlg.GetString(dlg.ID_PROJ_BADGE))
    check(dlg.GetString(dlg.ID_CUR_NOTE) == "无匹配保留原P008" and dlg.GetInt32(dlg.ID_CUR_STAR) == dlg._star_to_idx("test"),
          "c4d F2 unmatched preserves note/star")
    check(dlg._loaded_key == dlg._note_action_key(p8, rel), "c4d F2 unmatched loaded key stays original P008: %r" % dlg._loaded_key)
    dlg._save_current_note()
    check(len(_notes_for_rel(p8, rel)) == 1 and _notes_for_rel(p8, rel)[0].get("note") == "无匹配保留原P008",
          "c4d F2 unmatched writes original P008: %r" % read_notes(p8))
    check(not read_notes(p7) and not read_notes(none7) and not read_notes(none99), "c4d F2 unmatched does not write auto P007 or P099")

    # D) 用户主动刷新回到自动识别优先级；设为全局作用于当前手动所选 P008
    dlg = fresh_old()
    dlg.SetString(dlg.ID_CUR_NOTE, "刷新前手动备注")
    dlg.Command(dlg.ID_BTN_REFRESH, None)
    check((dlg._get_selected_project() or {}).get("path") == p7, "c4d F2 explicit refresh resets manual selection to auto-detected P007: %r" % (dlg._get_selected_project() or {}).get("path"))
    check(dlg._manual_proj_path == "", "c4d F2 explicit refresh clears manual state")
    dlg = fresh_old()
    write_tool_cfg(env, r_old, p7, author="李四")
    dlg.Command(dlg.ID_BTN_SET_GLOBAL, None)
    with open(os.path.join(env.toolroot, "config.json"), "r", encoding="utf-8") as f:
        cfg_after = json.load(f)
    check(_norm_same(cfg_after.get("lastProjectPath", ""), p8),
          "c4d F2 SetGlobal after config change targets manual P008: %r" % cfg_after.get("lastProjectPath"))


def test_blender_manual_project_switch_note_ownership_f2(bl_core, bl_helper, fake_bpy):
    env = make_tool_env("bl_f2")
    base = env.base
    r_old = os.path.join(base, "r_old")
    p7 = make_project(r_old, "P007_20261219_客户A_项目", "KHXM")
    p8 = make_project(r_old, "P008_20261219_客户B_项目", "KHXM")
    rel = os.path.join("04_CG三维工程", "01_三维源工程", "KHXM_CG_当前文档_V01_张三.blend")
    doc7 = write_bytes(os.path.join(p7, rel), b"blend-p7")

    def fresh_old():
        for _p in (p7, p8):
            _clear_project_notes(_p)
        write_tool_cfg(env, r_old, p7, author="张三")
        se = fresh_blender_env(bl_helper, fake_bpy, "bl_f2_env", initial_fp=doc7, tool_env=env)
        se.props.project_path = p8
        bl_helper._on_project_changed(se.props, se.ctx)
        return se

    def tick():
        bl_helper._STATUS_TIMER_RUNNING = True
        try:
            return bl_helper._status_heartbeat_tick()
        finally:
            bl_helper._STATUS_TIMER_RUNNING = False

    # A) 手动切到 P008 + 写当前备注/星标 -> 同根改署名配置刷新 -> 仍选 P008，备注仍归 P008
    se = fresh_old()
    check(_norm_same(se.props.project_path, p8), "bl F2 manual switch selects P008: %r" % se.props.project_path)
    check("手动" in bl_helper._PROJECT_SOURCE_LABEL, "bl F2 manual source label explicit: %r" % bl_helper._PROJECT_SOURCE_LABEL)
    se.props.cur_note = "给P008的备注"
    se.props.cur_star = "key"
    check(bl_helper._LOADED_KEY == bl_helper._note_action_key(p8, rel), "bl F2 manual P008 loaded key: %r" % bl_helper._LOADED_KEY)
    write_tool_cfg(env, r_old, p7, author="李四")
    tick()
    check(_norm_same(se.props.project_path, p8), "bl F2 same-root config refresh keeps manual P008: %r" % se.props.project_path)
    check("手动" in bl_helper._PROJECT_SOURCE_LABEL, "bl F2 same-root manual source preserved: %r" % bl_helper._PROJECT_SOURCE_LABEL)
    check(se.props.cur_note == "给P008的备注" and se.props.cur_star == "key",
          "bl F2 same-root note/star preserved: %r/%r" % (se.props.cur_note, se.props.cur_star))
    check(bl_helper._LOADED_KEY == bl_helper._note_action_key(p8, rel), "bl F2 same-root loaded key stays P008: %r" % bl_helper._LOADED_KEY)
    res = bl_helper.PST_OT_SaveCurrentNote().execute(se.ctx)
    check(res == {"FINISHED"}, "bl F2 save current note finished: %r" % res)
    m8 = _notes_for_rel(p8, rel)
    check(len(m8) == 1 and m8[0].get("note") == "给P008的备注" and m8[0].get("star") == "key",
          "bl F2 save writes P008 notes: %r" % read_notes(p8))
    check(not read_notes(p7), "bl F2 P007 notes stay empty: %r" % read_notes(p7))

    # B) 根切换且新根有同名 P008 -> 选区与未保存备注映射到新根 P008，而不是自动识别的 P007
    r_new = os.path.join(base, "r_new")
    n7 = make_project(r_new, "P007_20261219_客户A_项目", "KHXM")
    n8 = make_project(r_new, "P008_20261219_客户B_项目", "KHXM")
    se = fresh_old()
    se.props.cur_note = "映射到新根P008"
    se.props.cur_star = "main"
    write_tool_cfg(env, r_new, "", author="张三")
    tick()
    check(_norm_same(se.props.project_path, n8), "bl F2 root switch maps manual P008 to new root P008: %r" % se.props.project_path)
    check("手动" in bl_helper._PROJECT_SOURCE_LABEL and "已按当前根目录匹配" in bl_helper._PROJECT_SOURCE_LABEL,
          "bl F2 remapped manual source: %r" % bl_helper._PROJECT_SOURCE_LABEL)
    check(se.props.cur_note == "映射到新根P008" and se.props.cur_star == "main",
          "bl F2 remap preserves note/star: %r/%r" % (se.props.cur_note, se.props.cur_star))
    check(bl_helper._LOADED_KEY == bl_helper._note_action_key(n8, rel), "bl F2 remap migrates loaded key to new P008: %r" % bl_helper._LOADED_KEY)
    res = bl_helper.PST_OT_SaveCurrentNote().execute(se.ctx)
    check(res == {"FINISHED"}, "bl F2 remap save finished: %r" % res)
    check(len(_notes_for_rel(n8, rel)) == 1 and _notes_for_rel(n8, rel)[0].get("note") == "映射到新根P008",
          "bl F2 remap save writes new P008: %r" % read_notes(n8))
    check(not read_notes(p8) and not read_notes(n7), "bl F2 remap does not write old P008 or new P007: %r / %r" % (read_notes(p8), read_notes(n7)))

    # C) 根切换新根无 P008 匹配（但新根有同名 P007 会被自动识别）-> 保留原选 P008 为外部项目，不静默回退自动识别的 P007；保存写回原 P008
    r_none = os.path.join(base, "r_none")
    none7 = make_project(r_none, "P007_20261219_客户A_项目", "KHXM")
    none99 = make_project(r_none, "P099_20261219_无关项目", "KHXM")
    se = fresh_old()
    se.props.cur_note = "无匹配保留原P008"
    se.props.cur_star = "test"
    write_tool_cfg(env, r_none, "", author="张三")
    tick()
    check(_norm_same(se.props.project_path, p8), "bl F2 unmatched root switch keeps manual P008 external: %r" % se.props.project_path)
    check("手动" in bl_helper._PROJECT_SOURCE_LABEL and ("未找到匹配" in bl_helper._PROJECT_SOURCE_LABEL or "保留原项目" in bl_helper._PROJECT_SOURCE_LABEL),
          "bl F2 unmatched manual source: %r" % bl_helper._PROJECT_SOURCE_LABEL)
    check(se.props.cur_note == "无匹配保留原P008" and se.props.cur_star == "test",
          "bl F2 unmatched preserves note/star: %r/%r" % (se.props.cur_note, se.props.cur_star))
    check(bl_helper._LOADED_KEY == bl_helper._note_action_key(p8, rel), "bl F2 unmatched loaded key stays original P008: %r" % bl_helper._LOADED_KEY)
    res = bl_helper.PST_OT_SaveCurrentNote().execute(se.ctx)
    check(res == {"FINISHED"}, "bl F2 unmatched save finished: %r" % res)
    check(len(_notes_for_rel(p8, rel)) == 1 and _notes_for_rel(p8, rel)[0].get("note") == "无匹配保留原P008",
          "bl F2 unmatched writes original P008: %r" % read_notes(p8))
    check(not read_notes(p7) and not read_notes(none7) and not read_notes(none99), "bl F2 unmatched does not write auto P007 or P099")

    # D) 用户主动刷新按钮回到自动识别优先级
    write_tool_cfg(env, r_old, p7, author="张三")
    se = fresh_blender_env(bl_helper, fake_bpy, "bl_f2_env_r", initial_fp=doc7, tool_env=env)
    se.props.project_path = p8
    bl_helper._on_project_changed(se.props, se.ctx)
    check(_norm_same(se.props.project_path, p8), "bl F2 before explicit refresh manual P008")
    res = bl_helper.PST_OT_RefreshAll().execute(se.ctx)
    check(res == {"FINISHED"}, "bl F2 refresh all finished")
    check(_norm_same(se.props.project_path, p7), "bl F2 explicit refresh resets manual to auto-detected P007: %r" % se.props.project_path)
    check(bl_helper._MANUAL_PROJECT_PATH == "", "bl F2 explicit refresh clears manual state")


def test_blender_wm_missing_does_not_mark_config_signature_f3(bl_core, bl_helper, fake_bpy):
    env = make_tool_env("bl_f3")
    base = env.base
    r_old, r_new = os.path.join(base, "r_old"), os.path.join(base, "r_new")
    p_old = make_project(r_old, "P007_20261219_客户A_项目", "KHXM")
    p_new = make_project(r_new, "P007_20261219_客户A_项目", "KHXM")
    write_tool_cfg(env, r_old, p_old, author="张三")
    se = fresh_blender_env(bl_helper, fake_bpy, "bl_f3_env", initial_fp="", tool_env=env)
    check(_norm_same(se.props.project_path, p_old), "bl F3 initial selects old project")
    sig_old = bl_helper._APPLIED_CONFIG_SIG
    check(bool(sig_old), "bl F3 initial applied signature recorded: %r" % sig_old)
    write_tool_cfg(env, r_new, "", author="张三")
    sig_new = bl_helper._config_signature_now()
    check(sig_new and sig_new != sig_old, "bl F3 config signature changed")
    wm = se.ctx.window_manager
    se.ctx.window_manager = None
    # sync_all_state 在拿不到 wm 的早退路径不得推进签名
    ret_sync = bl_helper.sync_all_state(se.ctx, force_reset_fields=False)
    check(ret_sync is False and bl_helper._APPLIED_CONFIG_SIG == sig_old,
          "bl F3 sync wm-missing early return keeps applied signature: %r" % bl_helper._APPLIED_CONFIG_SIG)
    # 心跳拿不到 wm 也不得标记签名
    bl_helper._STATUS_TIMER_RUNNING = True
    try:
        rv = bl_helper._status_heartbeat_tick()
    finally:
        bl_helper._STATUS_TIMER_RUNNING = False
    check(rv == 2.0, "bl F3 heartbeat returned interval while wm missing: %r" % rv)
    check(bl_helper._APPLIED_CONFIG_SIG == sig_old, "bl F3 heartbeat wm-missing keeps signature: %r" % bl_helper._APPLIED_CONFIG_SIG)
    check(_norm_same(se.props.project_path, p_old), "bl F3 wm-missing does not partially sync project")
    # 恢复 wm 后下一次心跳应真正刷新到新根并更新签名
    se.ctx.window_manager = wm
    bl_helper._STATUS_TIMER_RUNNING = True
    try:
        rv = bl_helper._status_heartbeat_tick()
    finally:
        bl_helper._STATUS_TIMER_RUNNING = False
    check(_norm_same(se.props.project_path, p_new), "bl F3 restored wm next tick refreshes to new root: %r" % se.props.project_path)
    check(bl_helper._APPLIED_CONFIG_SIG == sig_new, "bl F3 restored wm updates applied signature: %r" % bl_helper._APPLIED_CONFIG_SIG)


def test_c4d_f4_action_precheck_and_config_signature_window(c4d_core, fake_c4d):
    env = make_tool_env("c4d_f4")
    base = env.base
    r_old, r_new = os.path.join(base, "r_old"), os.path.join(base, "r_new")
    p_old = make_project(r_old, "P007_20261219_客户A_项目", "KHXM")
    p_new = make_project(r_new, "P007_20261219_客户A_项目", "KHXM")
    rel_doc = os.path.join("04_CG三维工程", "01_三维源工程", "KHXM_CG_当前文档_V01_张三.c4d")
    doc_old = write_bytes(os.path.join(p_old, rel_doc), b"old-f4")
    doc_new = write_bytes(os.path.join(p_new, rel_doc), b"new-f4")

    # A) 列表页刷新按钮先确保配置最新（根切换后点击直接刷新到新根）
    write_tool_cfg(env, r_old, p_old, author="张三")
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(doc_old))
    dlg = new_c4d_dialog(c4d_core)
    write_tool_cfg(env, r_new, "", author="张三")
    dlg.Command(dlg.ID_BTN_SCAN_TREE, None)
    check((dlg._get_selected_project() or {}).get("path") == p_new, "c4d F4 scan button refreshes config first: %r" % (dlg._get_selected_project() or {}).get("path"))
    check(any(it.get("relPath", "").lower() == rel_doc.lower() for it in dlg.tree_items), "c4d F4 scan button lists new-root files: %r" % [it.get("relPath") for it in dlg.tree_items])

    # B) 列表行双击先确保配置最新，并按刷新后的新根行打开
    write_tool_cfg(env, r_old, p_old, author="张三")
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(doc_old))
    dlg = new_c4d_dialog(c4d_core)
    old_row = dlg._get_selected_tree_item()
    write_tool_cfg(env, r_new, "", author="张三")
    fake_c4d.STATE["question_fn"] = lambda msg: True
    dlg._on_tree_doubleclick(old_row)
    opened = fake_c4d.STATE["doc"]
    opened_full = os.path.join(opened.GetDocumentPath(), opened.GetDocumentName())
    check(_norm_same(opened_full, doc_new), "c4d F4 double-click opens refreshed new-root file: %r" % opened_full)
    check(len(fake_c4d.STATE["questions"]) == 1, "c4d F4 double-click confirms once")

    # C) 保存署名/配置的窄窗口不吞掉外部根目录切换签名
    write_tool_cfg(env, r_old, p_old, author="张三")
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(doc_old))
    dlg = new_c4d_dialog(c4d_core)
    sig_old = dlg._applied_config_sig
    write_tool_cfg(env, r_new, "", author="李四")
    dlg.SetString(dlg.ID_AUTHOR, "王五")
    dlg.Command(dlg.ID_BTN_SAVE_AUTHOR, None)
    check(dlg._applied_config_sig == sig_old, "c4d F4 save author does not swallow newer root-switch signature: %r" % dlg._applied_config_sig)
    dlg.Timer(None)
    check((dlg._get_selected_project() or {}).get("path") == p_new, "c4d F4 subsequent Timer still refreshes root switch: %r" % (dlg._get_selected_project() or {}).get("path"))
    with open(os.path.join(env.toolroot, "config.json"), "r", encoding="utf-8") as f:
        cfg_after = json.load(f)
    check(cfg_after.get("defaultAuthor") == "王五" and _norm_same(cfg_after.get("projectsRoot", ""), r_new),
          "c4d F4 save author merged without losing new root: %r" % cfg_after)

    # D) 模态确认后重读命名模式：标准 -> 简洁变化后保存按简洁命名落盘
    write_tool_cfg(env, r_old, p_old, author="张三")
    reset_c4d_state(fake_c4d, fake_c4d.make_doc(doc_old))
    dlg = new_c4d_dialog(c4d_core)
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)

    def switch_simple(d, initial):
        set_naming_config(env, "simple", "standard")
        return "切简洁保存"

    fake_c4d.STATE["dialog_action"] = switch_simple
    try:
        dlg._save_project("major")
    finally:
        c4d_core.SaveNameDialog.Open = orig_open
    simple_path = os.path.join(p_old, "04_CG三维工程", "01_三维源工程", "切简洁保存_%s.c4d" % today_mmdd())
    check(os.path.exists(simple_path), "c4d F4 naming mode re-read after modal writes simple target: %r" % simple_path)
    check(not any("_V01_" in fn and "切简洁保存" in fn for _r, _d, fs in os.walk(p_old) for fn in fs),
          "c4d F4 modal naming switch does not fall back to stale standard target")


# ============================================================================
# Test runner
# ============================================================================
# ============================================================================
# Task A/B: C4D / Blender dialog feedback hardening + unsaved new project status
# ============================================================================
def test_c4d_feedback_and_unsaved_status(c4d_core, fake_c4d):
    env = make_tool_env("c4d_newproj_fb")
    proj2 = make_project(env.projects_root, "P002_20261219_客户B_项目", "KHXB")
    src_dir = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.c4d"))
    status_path = c4d_core.get_status_file_path("c4d")
    orig_open = c4d_core.SaveNameDialog.Open
    c4d_core.SaveNameDialog.Open = c4d_fake_open(c4d_core, fake_c4d)
    try:
        # --- Task A: cancel/pre-dialog/busy feedback ---
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(src))
        dlg = new_c4d_dialog(c4d_core)
        dialogs_before = len(fake_c4d.STATE["dialog_inits"])
        pre_fb = {"save": "", "render": ""}
        fake_c4d.STATE["dialog_action"] = lambda d, initial: (pre_fb.__setitem__("save", dlg.GetString(dlg.ID_ACTION_FEEDBACK)), "cancel")[1]
        dlg._save_project("major")
        check(pre_fb["save"].startswith("【保存工程】请在弹出的命名窗口确认"), "C4D 保存命名窗口打开前有提示: %r" % pre_fb["save"])
        check(dlg.GetString(dlg.ID_ACTION_FEEDBACK) == "【已取消】未保存工程", "C4D 保存取消有可见反馈: %r" % dlg.GetString(dlg.ID_ACTION_FEEDBACK))
        check(dlg._save_busy is False and dlg._render_busy is False, "C4D 保存取消后忙碌状态恢复")
        check(dlg._enabled.get(dlg.ID_BTN_SAVE_MAJOR, True) is True and dlg._enabled.get(dlg.ID_BTN_APPLY_RENDER, True) is True,
              "C4D 保存取消后按钮恢复可用: %r" % dlg._enabled)
        check(len(fake_c4d.STATE["dialog_inits"]) == dialogs_before + 1, "C4D 保存取消只弹一次命名窗口")

        fake_c4d.STATE["dialog_action"] = lambda d, initial: (pre_fb.__setitem__("render", dlg.GetString(dlg.ID_ACTION_FEEDBACK)), "cancel")[1]
        dlg._apply_render()
        check(pre_fb["render"].startswith("【输出命名】请在弹出的命名窗口确认"), "C4D 输出命名窗口打开前有提示: %r" % pre_fb["render"])
        check(dlg.GetString(dlg.ID_ACTION_FEEDBACK) == "【已取消】未加入渲染队列", "C4D 输出取消有可见反馈: %r" % dlg.GetString(dlg.ID_ACTION_FEEDBACK))
        check(dlg._render_busy is False and dlg._enabled.get(dlg.ID_BTN_APPLY_RENDER, True) is True, "C4D 输出取消后忙碌与按钮恢复")

        # busy guards give visible feedback, no extra dialog
        inits_before = len(fake_c4d.STATE["dialog_inits"])
        dlg._save_busy = True
        dlg._save_project("major")
        check(dlg.GetString(dlg.ID_ACTION_FEEDBACK).startswith("【保存工程】正在处理上一次操作"), "C4D 保存忙碌点击有可见提示: %r" % dlg.GetString(dlg.ID_ACTION_FEEDBACK))
        dlg._save_busy = False
        dlg._render_busy = True
        dlg._apply_render()
        check(dlg.GetString(dlg.ID_ACTION_FEEDBACK).startswith("【输出】正在处理上一次操作"), "C4D 输出忙碌点击有可见提示: %r" % dlg.GetString(dlg.ID_ACTION_FEEDBACK))
        dlg._render_busy = False
        check(len(fake_c4d.STATE["dialog_inits"]) == inits_before, "C4D 忙碌点击不弹新命名窗口")

        # --- Task B: unsaved new project status, project switch, save keeps docId ---
        reset_c4d_state(fake_c4d, fake_c4d.make_doc(""))
        dlg = new_c4d_dialog(c4d_core)
        check(os.path.isfile(status_path), "C4D 未保存新工程也写状态文件: %s" % status_path)
        st = read_json(status_path)
        check(st.get("host") == "c4d" and st.get("unsaved") is True and st.get("filePath") == ""
              and st.get("title") == "Untitled 1" and st.get("docId"), "C4D 未保存状态字段: %r" % st)
        check(os.path.normpath(st.get("projectPath", "")).lower() == os.path.normpath(env.proj).lower()
              and st.get("projectName") == os.path.basename(env.proj),
              "C4D 未保存状态上报当前选中项目: %r" % st)
        unsaved_id = st.get("docId")
        dlg.Timer(None)
        st2 = read_json(status_path)
        check(st2.get("unsaved") is True and st2.get("docId") == unsaved_id and st2.get("updatedAtMs", 0) >= st.get("updatedAtMs", 0),
              "C4D 未保存心跳保持同一 docId: %r" % st2)
        # switch project dropdown -> projectPath/projectName refresh, docId stays
        dlg.refresh_state()
        sel_idx = 0
        for idx, p in enumerate(dlg.projects):
            if os.path.normpath(p["path"]).lower() == os.path.normpath(proj2).lower():
                sel_idx = idx + 1
                break
        check(sel_idx > 0, "C4D 第二项目已进入下拉列表: %r" % [p["path"] for p in dlg.projects])
        dlg.SetInt32(dlg.ID_PROJ, sel_idx)
        dlg.Command(dlg.ID_PROJ, None)
        st3 = read_json(status_path)
        check(st3.get("unsaved") is True and os.path.normpath(st3.get("projectPath", "")).lower() == os.path.normpath(proj2).lower()
              and st3.get("projectName") == os.path.basename(proj2) and st3.get("docId") == unsaved_id,
              "C4D 未保存切换项目刷新 projectPath/projectName 且 docId 不变: %r" % st3)
        # save from unsaved -> normal status same docId
        fake_c4d.STATE["dialog_action"] = lambda d, initial: "未保存转正式"
        dlg._save_project("major")
        st4 = read_json(status_path)
        saved_fp = st4.get("filePath", "")
        check(st4.get("unsaved") is False and os.path.isfile(saved_fp) and st4.get("docId") == unsaved_id,
              "C4D 未保存保存成功后写正常状态并沿用 docId: %r" % st4)
        check(os.path.normpath(saved_fp).lower().startswith(os.path.normpath(proj2).lower() + os.sep.lower())
              and os.path.normpath(st4.get("projectPath", "")).lower() == os.path.normpath(proj2).lower(),
              "C4D 保存文件落在新选项目并上报 projectPath: %r" % st4)
        # switch to another saved doc -> new docId
        other = write_bytes(os.path.join(src_dir, "KHXM_CG_另一已保存_V01_张三.c4d"))
        fake_c4d.STATE["doc"] = fake_c4d.make_doc(other)
        dlg.CoreMessage(c4d_core.c4d.EVMSG_CHANGE, None)
        st5 = read_json(status_path)
        check(st5.get("unsaved") is False and os.path.normpath(st5.get("filePath", "")).lower() == os.path.normpath(other).lower()
              and st5.get("docId") and st5.get("docId") != unsaved_id,
              "C4D 切到另一已保存文档重新生成 docId: %r" % st5)
        dlg.DestroyWindow()
        check(not os.path.isfile(status_path), "C4D DestroyWindow 清理状态文件")
    finally:
        c4d_core.SaveNameDialog.Open = orig_open


def test_blender_feedback_and_unsaved_status(bl_core, helper, fake_bpy):
    env = make_tool_env("bl_newproj_fb")
    proj2 = make_project(env.projects_root, "P002_20261219_客户B_项目", "KHXB")
    src_dir = os.path.join(env.proj, "04_CG三维工程", "01_三维源工程")
    src = write_bytes(os.path.join(src_dir, "KHXM_CG_原场景_V01_张三.blend"))
    status_path = bl_core.get_status_file_path("blender")

    # --- Task A: pre-dialog / cancel / busy feedback ---
    se = fresh_blender_env(helper, fake_bpy, "bl_fb_parent", initial_fp=src, proj=env.proj, tool_env=env)
    props, ctx = se.props, se.ctx
    op = helper.PST_OT_SaveBlendSpec()
    res = op.invoke(ctx, None)
    check(res == {"RUNNING_MODAL"} and props.feedback_text.startswith("【保存工程】请在弹出的命名窗口确认"), "Blender 保存命名窗口打开前有提示: %r" % props.feedback_text)
    check(helper._SAVE_BUSY is True, "Blender 保存弹窗期间忙碌标志置位")
    op.cancel(ctx)
    check(props.feedback_text == "【已取消】未保存工程", "Blender 保存取消有可见反馈: %r" % props.feedback_text)
    check(helper._SAVE_BUSY is False, "Blender 保存取消后忙碌恢复")
    op_busy = helper.PST_OT_SaveBlendSpec()
    check(op_busy.invoke(ctx, None) == {"RUNNING_MODAL"}, "Blender 再次打开保存弹窗")
    dialogs_before = len(ctx.window_manager.dialogs)
    op_blocked = helper.PST_OT_SaveBlendSpec()
    check(op_blocked.invoke(ctx, None) == {"CANCELLED"}, "Blender 保存忙碌时再次 invoke 被拒绝")
    check(props.feedback_text.startswith("【保存工程】正在处理上一次操作"), "Blender 保存忙碌点击有可见提示: %r" % props.feedback_text)
    check(len(ctx.window_manager.dialogs) == dialogs_before, "Blender 保存忙碌点击不弹新窗口")
    op_busy.cancel(ctx)

    rop = helper.PST_OT_ApplyRenderPath()
    res = rop.invoke(ctx, None)
    check(res == {"RUNNING_MODAL"} and props.feedback_text.startswith("【输出命名】请在弹出的命名窗口确认"), "Blender 输出命名窗口打开前有提示: %r" % props.feedback_text)
    rop_blocked = helper.PST_OT_ApplyRenderPath()
    check(rop_blocked.invoke(ctx, None) == {"CANCELLED"}, "Blender 输出忙碌时再次 invoke 被拒绝")
    check(props.feedback_text.startswith("【输出】正在处理上一次操作"), "Blender 输出忙碌点击有可见提示: %r" % props.feedback_text)
    rop.cancel(ctx)
    check(props.feedback_text == "【已取消】未写入渲染路径", "Blender 输出取消有可见反馈: %r" % props.feedback_text)
    check(helper._RENDER_BUSY is False and helper._SAVE_BUSY is False, "Blender 输出取消后忙碌恢复")

    # --- Task B: unsaved new project status, project switch, save keeps docId ---
    helper._STATUS_REPORTED = False
    helper._STATUS_LAST_SIG = None
    helper._STATUS_LAST_TS = 0.0
    helper._reset_status_doc_identity()
    se2 = fresh_blender_env(helper, fake_bpy, "bl_newproj_parent", initial_fp="", proj=env.proj, tool_env=env)
    props2, ctx2 = se2.props, se2.ctx
    check(os.path.isfile(status_path), "Blender 未保存新工程也写状态文件: %s" % status_path)
    st = read_json(status_path)
    check(st.get("host") == "blender" and st.get("unsaved") is True and st.get("filePath") == ""
          and st.get("title") == "无标题项目" and st.get("docId"), "Blender 未保存状态字段: %r" % st)
    check(os.path.normpath(st.get("projectPath", "")).lower() == os.path.normpath(env.proj).lower()
          and st.get("projectName") == os.path.basename(env.proj),
          "Blender 未保存状态上报当前选中项目: %r" % st)
    unsaved_id = st.get("docId")
    helper._STATUS_LAST_TS -= 9.0
    helper._status_heartbeat_tick()
    st2 = read_json(status_path)
    check(st2.get("unsaved") is True and st2.get("docId") == unsaved_id and st2.get("updatedAtMs", 0) >= st.get("updatedAtMs", 0),
          "Blender 未保存心跳保持同一 docId: %r" % st2)
    # switch project -> projectPath/projectName refresh, docId stays
    props2.project_path = proj2
    helper._report_engineering_status(force=True)
    st3 = read_json(status_path)
    check(st3.get("unsaved") is True and os.path.normpath(st3.get("projectPath", "")).lower() == os.path.normpath(proj2).lower()
          and st3.get("projectName") == os.path.basename(proj2) and st3.get("docId") == unsaved_id,
          "Blender 未保存切换项目刷新 projectPath/projectName 且 docId 不变: %r" % st3)
    # save from unsaved -> normal status same docId
    op2 = helper.PST_OT_SaveBlendSpec()
    check(op2.invoke(ctx2, None) == {"RUNNING_MODAL"}, "Blender 未保存保存弹窗打开")
    op2.save_name = "未保存转正式"
    res = op2.execute(ctx2)
    check(res == {"FINISHED"}, "Blender 未保存保存成功: %r" % (res,))
    st4 = read_json(status_path)
    saved_fp = st4.get("filePath", "")
    check(st4.get("unsaved") is False and os.path.isfile(saved_fp) and st4.get("docId") == unsaved_id,
          "Blender 未保存保存成功后写正常状态并沿用 docId: %r" % st4)
    check(os.path.normpath(saved_fp).lower().startswith(os.path.normpath(proj2).lower() + os.sep.lower()),
          "Blender 保存文件落在新选项目: %r" % st4)
    # switch to another saved doc -> new docId
    other = write_bytes(os.path.join(src_dir, "KHXM_CG_另一已保存_V01_张三.blend"))
    fake_bpy.data.filepath = other
    helper._on_load_post(None)
    st5 = read_json(status_path)
    check(st5.get("unsaved") is False and os.path.normpath(st5.get("filePath", "")).lower() == os.path.normpath(other).lower()
          and st5.get("docId") and st5.get("docId") != unsaved_id,
          "Blender 切到另一已保存文档重新生成 docId: %r" % st5)


TESTS = [
    ("naming dual-mode pure helpers (C4D + Blender)", lambda m: test_naming_helpers_both_hosts(m[0], m[1], m[3])),
    ("c4d manual names refresh/dialog/render/switch", lambda m: test_c4d_manual_names_refresh_and_dialog(m[0], m[3])),
    ("c4d recent-save confirm + double-click", lambda m: test_c4d_recent_save_confirm_and_double_click(m[0], m[3])),
    ("c4d failure feedback + badge states + notes + draft", lambda m: test_c4d_failure_and_badge_states(m[0], m[3])),
    ("c4d naming dual-mode default simple + legacy dialogs", lambda m: test_c4d_naming_dual_mode_default_simple(m[0], m[3])),
    ("c4d naming four engineering/output combinations", lambda m: test_c4d_naming_four_combinations(m[0], m[3])),
    ("c4d ledger 2A save/render events + legacy + unwritable + non-standard", lambda m: test_c4d_ledger_save_render_events(m[0], m[3])),
    ("blender manual names refresh/dialog/render/switch", lambda m: test_blender_manual_names_refresh_and_dialog(m[1], m[2], m[4])),
    ("blender recent-save confirm + double-click", lambda m: test_blender_recent_save_confirm_and_double_click(m[1], m[2], m[4])),
    ("blender failure feedback + badge states + notes + draft + vf", lambda m: test_blender_failure_and_badge_states(m[1], m[2], m[4])),
    ("blender name normalization writeback (F4)", lambda m: test_blender_name_normalization_writeback(m[1], m[2], m[4])),
    ("blender unsaved recent confirmation identity (F5)", lambda m: test_blender_unsaved_recent_confirmation_identity(m[2], m[4])),
    ("blender naming dual-mode default simple + increment/legacy/output", lambda m: test_blender_naming_dual_mode_default_simple(m[1], m[2], m[4])),
    ("blender naming four engineering/output combinations", lambda m: test_blender_naming_four_combinations(m[1], m[2], m[4])),
    ("blender ledger 2A save/render events + native save + unwritable + non-standard", lambda m: test_blender_ledger_save_render_events(m[1], m[2], m[4])),
    ("c4d root switch refresh + remap + preserve edits + notes", lambda m: test_c4d_root_switch_refresh_and_remap(m[0], m[3])),
    ("blender root switch refresh + remap + preserve edits + notes", lambda m: test_blender_root_switch_refresh_and_remap(m[1], m[2], m[4])),
    ("c4d F1 tree note non-current row preserve/map/popup", lambda m: test_c4d_tree_note_preserve_noncurrent_row_f1(m[0], m[3])),
    ("c4d F2 manual project switch + note ownership", lambda m: test_c4d_manual_project_switch_note_ownership_f2(m[0], m[3])),
    ("blender F2 manual project switch + note ownership", lambda m: test_blender_manual_project_switch_note_ownership_f2(m[1], m[2], m[4])),
    ("blender F3 wm-missing does not mark applied signature", lambda m: test_blender_wm_missing_does_not_mark_config_signature_f3(m[1], m[2], m[4])),
    ("c4d F4 action precheck + signature window + naming re-read", lambda m: test_c4d_f4_action_precheck_and_config_signature_window(m[0], m[3])),
    ("c4d feedback hardening + unsaved new project status", lambda m: test_c4d_feedback_and_unsaved_status(m[0], m[3])),
    ("blender feedback hardening + unsaved new project status", lambda m: test_blender_feedback_and_unsaved_status(m[1], m[2], m[4])),
]


def main():
    mods = load_modules()
    passed = 0
    failed = 0
    t0 = time.time()
    for name, fn in TESTS:
        st = time.time()
        try:
            fn(mods)
            passed += 1
            print("PASS  %s (%.3fs)" % (name, time.time() - st))
        except Exception:
            failed += 1
            print("FAIL  %s (%.3fs)" % (name, time.time() - st))
            traceback.print_exc()
    total_ms = int((time.time() - t0) * 1000)
    print("SUMMARY: passed=%d failed=%d total=%d elapsed_ms=%d" % (passed, failed, len(TESTS), total_ms))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    finally:
        for k, v in _SAVED_ENV.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(RUN_TMP, ignore_errors=True)
