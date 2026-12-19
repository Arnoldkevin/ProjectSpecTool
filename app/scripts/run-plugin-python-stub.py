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


def make_project(root, name="P001_20261219_客户A_项目", prefix="KHXM"):
    proj = os.path.join(root, name)
    os.makedirs(proj, exist_ok=True)
    with open(os.path.join(proj, ".project_spec.json"), "w", encoding="utf-8") as f:
        json.dump({"projectId": "P001", "projectName": name, "filePrefix": prefix, "defaultAuthor": ""}, f, ensure_ascii=False)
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
        }, f, ensure_ascii=False, indent=2)
    if os.path.isfile(RULES_SRC):
        shutil.copyfile(RULES_SRC, os.path.join(toolroot, "rules.json"))
    os.environ["APPDATA"] = appdata
    os.environ["LOCALAPPDATA"] = local
    os.environ["PROJECT_SPEC_TOOL_ROOT"] = toolroot
    return SimpleNamespace(base=base, toolroot=toolroot, projects_root=projects_root, proj=proj, appdata=appdata)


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
# Blender helpers
# ============================================================================
def reset_blender_globals(helper):
    helper._LAST_SYNCED_FILEPATH = None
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
# Test runner
# ============================================================================
TESTS = [
    ("c4d manual names refresh/dialog/render/switch", lambda m: test_c4d_manual_names_refresh_and_dialog(m[0], m[3])),
    ("c4d recent-save confirm + double-click", lambda m: test_c4d_recent_save_confirm_and_double_click(m[0], m[3])),
    ("c4d failure feedback + badge states + notes + draft", lambda m: test_c4d_failure_and_badge_states(m[0], m[3])),
    ("blender manual names refresh/dialog/render/switch", lambda m: test_blender_manual_names_refresh_and_dialog(m[1], m[2], m[4])),
    ("blender recent-save confirm + double-click", lambda m: test_blender_recent_save_confirm_and_double_click(m[1], m[2], m[4])),
    ("blender failure feedback + badge states + notes + draft + vf", lambda m: test_blender_failure_and_badge_states(m[1], m[2], m[4])),
    ("blender name normalization writeback (F4)", lambda m: test_blender_name_normalization_writeback(m[1], m[2], m[4])),
    ("blender unsaved recent confirmation identity (F5)", lambda m: test_blender_unsaved_recent_confirmation_identity(m[2], m[4])),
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
