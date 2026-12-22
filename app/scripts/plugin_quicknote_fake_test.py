# -*- coding: utf-8 -*-
"""Fake-host tests for plugin "current engineering" status reporting + noteUpdatedAt.

Covers c4d/c4d_spec_core.py, c4d/ProjectSpecHelper.pyp, blender/blender_spec_core.py,
blender/project_spec_helper.py with fake c4d / bpy modules and temp APPDATA / project dirs.
NEVER touches real %APPDATA%/项目规范助手, real D:/Project, or installed hosts.
"""
import importlib.util
import importlib.machinery
import re
import json
import os
import shutil
import sys
import tempfile
import time
import types
import datetime

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TMP = tempfile.mkdtemp(prefix="pst-plugin-quicknote-")
RESULTS = []


def check(cond, name, detail=""):
    RESULTS.append({"ok": bool(cond), "name": name, "detail": detail})
    print(("PASS " if cond else "FAIL ") + name + ((" :: " + str(detail)) if (detail and not cond) else ""))


def read_json(path):
    with open(path, "r", encoding="utf-8-sig") as f:
        return json.load(f)


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)


APPDATA = os.path.join(TMP, "appdata")
LOCALAPPDATA = os.path.join(TMP, "localappdata")
LEGACY_ROOT = os.path.join(TMP, "legacy-tool-root")
os.makedirs(APPDATA, exist_ok=True)
os.makedirs(LOCALAPPDATA, exist_ok=True)
os.makedirs(LEGACY_ROOT, exist_ok=True)
# legacy tool root marker (for fallback resolution)
write_json(os.path.join(LEGACY_ROOT, "config.json"), {"projectsRoot": "D:\\Project\\2026", "defaultAuthor": "", "lastProjectPath": "", "defaultResolution": "1080p", "projects": []})
os.environ["APPDATA"] = APPDATA
os.environ["LOCALAPPDATA"] = LOCALAPPDATA
os.environ["PROJECT_SPEC_TOOL_ROOT"] = LEGACY_ROOT

V3_DIR = os.path.join(APPDATA, "项目规范助手")
V3_CFG = os.path.join(V3_DIR, "config.json")


def enable_v3():
    write_json(V3_CFG, {"projectsRoot": "D:\\Project\\2026", "defaultAuthor": "测试", "lastProjectPath": "", "defaultResolution": "1080p"})


def disable_v3():
    try:
        os.remove(V3_CFG)
    except FileNotFoundError:
        pass


def make_project(name):
    p = os.path.join(TMP, "projects", name)
    os.makedirs(p, exist_ok=True)
    write_json(os.path.join(p, ".project_spec.json"), {"projectId": "P101", "filePrefix": "Test", "defaultAuthor": "测试"})
    return p


def now_ms():
    return int(time.time() * 1000)


# ---------------- fake c4d ----------------
class _Dummy:
    def __init__(self, *a, **k):
        pass

    def __getattr__(self, n):
        return _Dummy()

    def __call__(self, *a, **k):
        return _Dummy()


class FakeGeDialog:
    def __init__(self, *a, **k):
        self._strings = {}
        self._ints = {}
        self._timers = []
        self._children = []
        self._selected_quicktab = None

    def SetString(self, k, v):
        self._strings[k] = v

    def GetString(self, k):
        return self._strings.get(k, "")

    def SetInt32(self, k, v):
        self._ints[k] = v

    def GetInt32(self, k):
        return self._ints.get(k, 0)

    def SetTimer(self, ms):
        self._timers.append(ms)

    def Open(self, *a, **k):
        return True

    def Restore(self, *a, **k):
        return True

    def CoreMessage(self, cid, msg):
        return True

    def AddChild(self, *a, **k):
        return True

    def FreeChildren(self, *a, **k):
        return True

    def __getattr__(self, n):
        return lambda *a, **k: _Dummy()


class FakeTreeViewFunctions:
    pass


def install_fake_c4d():
    gui = types.ModuleType("c4d.gui")
    gui.GeDialog = FakeGeDialog
    gui.TreeViewFunctions = FakeTreeViewFunctions
    gui.__getattr__ = lambda name: _Dummy
    plugins = types.ModuleType("c4d.plugins")
    plugins.CommandData = type("CommandData", (), {})
    plugins.__getattr__ = lambda name: _Dummy
    documents = types.ModuleType("c4d.documents")
    doc_holder = {"doc": None}
    documents.GetActiveDocument = lambda: doc_holder["doc"]
    documents.__getattr__ = lambda name: (lambda *a, **k: _Dummy())
    c4d = types.ModuleType("c4d")
    c4d.gui = gui
    c4d.plugins = plugins
    c4d.documents = documents
    c4d.BaseContainer = type("BaseContainer", (), {"__init__": lambda self: None, "__setattr__": lambda self, k, v: None})
    c4d.EVMSG_DOCUMENTRECALCULATED = 9001
    c4d.EVMSG_CHANGE = 9002
    c4d.__getattr__ = lambda name: _Dummy
    sys.modules["c4d"] = c4d
    sys.modules["c4d.gui"] = gui
    sys.modules["c4d.plugins"] = plugins
    sys.modules["c4d.documents"] = documents
    return c4d, doc_holder


class FakeC4DDoc:
    def __init__(self, path, name, next_doc=None):
        self._path = path
        self._name = name
        self._next_doc = next_doc

    def GetDocumentPath(self):
        return self._path

    def GetDocumentName(self):
        return self._name

    def GetNext(self):
        return self._next_doc


def load_module_from_file(name, path):
    loader = importlib.machinery.SourceFileLoader(name, path)
    spec = importlib.util.spec_from_loader(name, loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def run_c4d_tests():
    c4d, doc_holder = install_fake_c4d()
    if os.path.join(REPO, "c4d") not in sys.path:
        sys.path.insert(0, os.path.join(REPO, "c4d"))
    import c4d_spec_core as core

    check(core.get_v3_config_path() == V3_CFG, "C4D v3 配置路径定位到 %APPDATA%/项目规范助手")
    enable_v3()
    check(core.get_status_dir() == V3_DIR, "C4D 状态目录优先 v3 配置目录", core.get_status_dir())
    status_path = os.path.join(V3_DIR, "current_engineering_c4d.json")
    docA = FakeC4DDoc(os.path.join(TMP, "projects", "A"), "scene_A.c4d")
    docB = FakeC4DDoc(os.path.join(TMP, "projects", "B"), "scene_B.c4d")
    doc_holder["doc"] = docA
    core._STATUS_REPORTED = False
    core.report_current_engineering_from_doc(docA, force=True)
    check(os.path.isfile(status_path), "C4D 上报写入 current_engineering_c4d.json")
    st = read_json(status_path)
    check(st.get("host") == "c4d" and st.get("filePath") == os.path.join(docA.GetDocumentPath(), docA.GetDocumentName()),
          "C4D 状态包含 host/c4d 与绝对 filePath", st)
    check(isinstance(st.get("updatedAt"), str) and len(st.get("updatedAt")) >= 19 and ":" in st.get("updatedAt"),
          "C4D updatedAt 为可解析时间字符串", st.get("updatedAt"))
    check(isinstance(st.get("updatedAtMs"), (int, float)) and abs(st.get("updatedAtMs") - now_ms()) < 5000,
          "C4D updatedAtMs 接近当前毫秒时间", st.get("updatedAtMs"))
    c4d_docs0 = st.get("docs")
    check(isinstance(c4d_docs0, list) and len(c4d_docs0) == 1 and c4d_docs0[0].get("docId") == st.get("docId")
          and c4d_docs0[0].get("filePath") == st.get("filePath") and c4d_docs0[0].get("unsaved") is False
          and c4d_docs0[0].get("active") is True and st.get("activeDocId") == st.get("docId")
          and isinstance(st.get("activeAtMs"), (int, float)),
          "C4D 状态追加 docs/activeDocId/activeAtMs 协议字段并保留旧顶层字段", st)
    check(not [n for n in os.listdir(V3_DIR) if n.endswith(".tmp") or ".tmp." in n], "C4D 原子写入后无残留临时文件")

    # debounce + heartbeat + force
    calls = []
    orig_report = core.report_engineering_status
    core.report_engineering_status = lambda h, p, extra=None: (calls.append((h, p, extra)), orig_report(h, p, extra))[1]
    try:
        core._STATUS_REPORTED = False
        core.report_current_engineering_from_doc(docA)
        core.report_current_engineering_from_doc(docA)
        check(len(calls) == 1, "C4D 同路径短时间重复调用不重复写盘", len(calls))
        core.report_current_engineering_from_doc(docB)
        check(len(calls) == 2 and read_json(status_path).get("filePath").endswith("scene_B.c4d"),
              "C4D 切换文档路径立即更新状态")
        core.report_current_engineering_from_doc(docB)
        check(len(calls) == 2, "C4D 新路径短时间内第二次不重复写盘", len(calls))
        core._STATUS_LAST_TS -= 9.0
        core.report_current_engineering_from_doc(docB)
        check(len(calls) == 3, "C4D 超过心跳间隔后重写更新时间戳", len(calls))
        core.report_current_engineering_from_doc(docB, force=True)
        check(len(calls) == 4, "C4D force=True 强制上报")
    finally:
        core.report_engineering_status = orig_report

    # 同进程多开：GetFirstDocument/GetNext 枚举多个打开文档，docs 聚合 + active 标记
    docM1 = FakeC4DDoc(os.path.join(TMP, "projects", "M1"), "multi_1.c4d")
    docM2 = FakeC4DDoc(os.path.join(TMP, "projects", "M2"), "multi_2.c4d")
    docM3 = FakeC4DDoc(os.path.join(TMP, "projects", "M3"), "multi_3.c4d")
    docM1._next_doc = docM2
    doc_holder["doc"] = docM1
    c4d.documents.GetFirstDocument = lambda: docM1
    try:
        core._STATUS_REPORTED = False
        core.report_current_engineering_from_doc(docM1, force=True)
        st_m1 = read_json(status_path)
        dm1 = st_m1.get("docs") or []
        check(len(dm1) == 2 and dm1[0].get("filePath", "").endswith("multi_1.c4d") and dm1[0].get("active") is True
              and dm1[1].get("filePath", "").endswith("multi_2.c4d") and dm1[1].get("active") is False
              and st_m1.get("activeDocId") == dm1[0].get("docId") and dm1[0].get("docId") != dm1[1].get("docId")
              and st_m1.get("docId") == dm1[0].get("docId"),
              "C4D 多开状态上报 docs 列表含非活动文档且 activeDocId 指向当前文档", st_m1)
        m1_id = dm1[0].get("docId")
        m2_id = dm1[1].get("docId")
        core.report_current_engineering_from_doc(docM2, force=True)
        st_m2 = read_json(status_path)
        dm2 = st_m2.get("docs") or []
        m2_active = [d for d in dm2 if d.get("filePath", "").endswith("multi_2.c4d")]
        m1_inactive = [d for d in dm2 if d.get("filePath", "").endswith("multi_1.c4d")]
        check(len(dm2) == 2 and len(m2_active) == 1 and m2_active[0].get("active") is True
              and m2_active[0].get("docId") == m2_id and st_m2.get("activeDocId") == m2_id
              and len(m1_inactive) == 1 and m1_inactive[0].get("active") is False
              and m1_inactive[0].get("docId") == m1_id,
              "C4D 多开切换活动文档后 docs 激活标记更新且各文档 docId 稳定", st_m2)
        docM2._next_doc = docM3
        core.report_current_engineering_from_doc(docM2)
        st_m3 = read_json(status_path)
        dm3 = st_m3.get("docs") or []
        m3_item = [d for d in dm3 if d.get("filePath", "").endswith("multi_3.c4d")]
        check(len(dm3) == 3 and len(m3_item) == 1 and m3_item[0].get("active") is False and m3_item[0].get("docId")
              and [d.get("active") for d in dm3 if d.get("docId") == m2_id] == [True],
              "C4D 多开新增打开文档时立即刷新状态 docs", st_m3)
    finally:
        c4d.documents.GetFirstDocument = lambda: None
        doc_holder["doc"] = docA
        core._STATUS_REPORTED = False

    # unsaved / untitled -> keep status with unsaved:true, stable docId, project info, then migrate to saved
    proj_u = make_project("c4d_unsaved_proj")
    proj_u2 = make_project("c4d_unsaved_proj2")
    core.set_status_project_provider(lambda: {"path": proj_u, "name": "C4D测试项目"})
    try:
        core.report_current_engineering_from_doc(FakeC4DDoc("", "Untitled 1"), force=True)
        st_u = read_json(status_path)
        check(st_u.get("unsaved") is True and st_u.get("filePath") == "" and st_u.get("title") == "Untitled 1"
              and st_u.get("projectPath") == proj_u and st_u.get("projectName") == "C4D测试项目" and st_u.get("docId"),
              "C4D 未保存新工程写 unsaved:true 状态并带项目信息", st_u)
        c4d_docs_u = st_u.get("docs") or []
        check(len(c4d_docs_u) == 1 and c4d_docs_u[0].get("unsaved") is True and c4d_docs_u[0].get("active") is True
              and c4d_docs_u[0].get("filePath") == "" and c4d_docs_u[0].get("docId") == st_u.get("docId")
              and st_u.get("activeDocId") == st_u.get("docId"),
              "C4D 未保存状态 docs 标记 unsaved/active 且与顶层一致", st_u)
        unsaved_id = st_u.get("docId")
        core._STATUS_LAST_TS -= 9.0
        core.report_current_engineering_from_doc(FakeC4DDoc("", "Untitled 1"))
        st_u2 = read_json(status_path)
        check(st_u2.get("unsaved") is True and st_u2.get("docId") == unsaved_id
              and st_u2.get("updatedAtMs", 0) >= st_u.get("updatedAtMs", 0),
              "C4D 未保存心跳保持同一 docId 并刷新时间", st_u2)
        core.set_status_project_provider(lambda: {"path": proj_u2, "name": "C4D新项目"})
        core.report_current_engineering_from_doc(FakeC4DDoc("", "Untitled 1"))
        st_u3 = read_json(status_path)
        check(st_u3.get("projectPath") == proj_u2 and st_u3.get("projectName") == "C4D新项目"
              and st_u3.get("docId") == unsaved_id and st_u3.get("unsaved") is True,
              "C4D 未保存切换项目刷新 projectPath/projectName 且 docId 不变", st_u3)
        saved_doc = FakeC4DDoc(proj_u2, "scene_new.c4d")
        core.report_current_engineering_from_doc(saved_doc, force=True)
        st_s = read_json(status_path)
        check(st_s.get("unsaved") is False and st_s.get("filePath") == os.path.join(proj_u2, "scene_new.c4d")
              and st_s.get("docId") == unsaved_id and st_s.get("projectPath") == proj_u2,
              "C4D 未保存保存成功后写正常状态并沿用 docId", st_s)
        other_doc = FakeC4DDoc(proj_u2, "scene_other.c4d")
        core.report_current_engineering_from_doc(other_doc, force=True)
        st_o = read_json(status_path)
        check(st_o.get("filePath") == os.path.join(proj_u2, "scene_other.c4d") and st_o.get("docId") != unsaved_id,
              "C4D 切到另一已保存文档重新生成 docId", st_o)
    finally:
        core.set_status_project_provider(None)
    core.report_current_engineering_from_doc(docA, force=True)
    doc_holder["doc"] = None
    core.report_current_engineering_from_doc(force=True)
    check(not os.path.isfile(status_path), "C4D 无活动文档清除状态文件")

    # fallback legacy root when v3 config absent
    disable_v3()
    core._STATUS_REPORTED = False
    core.report_current_engineering_from_doc(docA, force=True)
    legacy_status = os.path.join(LEGACY_ROOT, "current_engineering_c4d.json")
    check(os.path.isfile(legacy_status), "C4D v3 未装时回退旧工具目录写状态", legacy_status)
    check(not os.path.isfile(status_path), "C4D 回退时不在 v3 目录写状态")
    try:
        os.remove(legacy_status)
    except FileNotFoundError:
        pass
    enable_v3()

    # Dialog Timer / CoreMessage / DestroyWindow hooks (fake GeDialog)
    core._STATUS_REPORTED = False
    dlg = core.DockableCgSpecDialog()
    dlg.projects = []
    dlg._preview_key = None
    doc_holder["doc"] = docA
    dlg.Timer(None)
    check(os.path.isfile(status_path) and read_json(status_path).get("filePath").endswith("scene_A.c4d"),
          "C4D Dialog.Timer 定时上报当前文档")
    try:
        os.remove(status_path)
    except FileNotFoundError:
        pass
    core._STATUS_REPORTED = False
    core._STATUS_LAST_PATH = None
    dlg._last_doc_fullpath = os.path.join(docA.GetDocumentPath(), docA.GetDocumentName())
    dlg.CoreMessage(c4d.EVMSG_CHANGE, None)
    check(os.path.isfile(status_path), "C4D CoreMessage(EVMSG_CHANGE) 触发上报")
    dlg.DestroyWindow()
    check(not os.path.isfile(status_path), "C4D DestroyWindow 清理状态并停 Timer", dlg._timers)

    # pyp startup + Execute + RestoreLayout
    pyp_path = os.path.join(REPO, "c4d", "ProjectSpecHelper.pyp")
    doc_holder["doc"] = docB
    core._STATUS_REPORTED = False
    try:
        os.remove(status_path)
    except FileNotFoundError:
        pass
    pyp = load_module_from_file("pst_c4d_helper_test", pyp_path)
    st = read_json(status_path) if os.path.isfile(status_path) else {}
    check(st.get("filePath") == os.path.join(docB.GetDocumentPath(), docB.GetDocumentName()),
          "C4D .pyp 加载(启动)时上报当前打开工程", st)
    calls = []
    orig_report = core.report_engineering_status
    core.report_engineering_status = lambda h, p, extra=None: (calls.append((h, p, extra)), orig_report(h, p, extra))[1]
    try:
        class FakeDlg:
            def Open(self, *a, **k):
                return True

            def Restore(self, *a, **k):
                return True

            def refresh_state(self):
                return True

        orig_dlg_cls = core.DockableCgSpecDialog
        core.DockableCgSpecDialog = FakeDlg
        try:
            cmd = pyp.ProjectSpecCommand()
            docC = FakeC4DDoc(os.path.join(TMP, "projects", "C"), "scene_C.c4d")
            doc_holder["doc"] = docC
            cmd.Execute(docC)
            check(len(calls) >= 1 and calls[-1][1] == os.path.join(docC.GetDocumentPath(), docC.GetDocumentName()),
                  "C4D Command.Execute 强制上报当前文档", calls)
        finally:
            core.DockableCgSpecDialog = orig_dlg_cls
    finally:
        core.report_engineering_status = orig_report

    # noteUpdatedAt behavior
    proj = make_project("c4d_notes")
    rel_old = "04_CG三维工程\\01_三维源工程\\Old_V01.c4d"
    rel_new = "04_CG三维工程\\01_三维源工程\\New_V01.c4d"
    legacy_notes = {
        "version": 1,
        "items": [
            {"relPath": rel_old, "kind": "CG", "star": "", "note": "旧多行\n第二行", "updatedAt": "2026-12-15 11:00"},
            {"relPath": "04_CG三维工程\\01_三维源工程\\Other_V01.c4d", "kind": "CG", "star": "", "note": "别条", "updatedAt": "2026-12-16 09:00", "noteUpdatedAt": "2026-12-16 09:00:05"},
        ],
    }
    write_json(os.path.join(proj, ".project_notes.json"), legacy_notes)
    core.upsert_project_note(proj, rel_old, "CG", "main", "旧多行\n第二行")
    notes = read_json(os.path.join(proj, ".project_notes.json"))
    it = [x for x in notes["items"] if x["relPath"] == rel_old][0]
    check(it["star"] == "main" and it["note"] == "旧多行\n第二行" and it["noteUpdatedAt"] == "2026-12-15 11:00"
          and it["updatedAt"] != "2026-12-15 11:00",
          "C4D 只改星标(备注未变)保留/回填旧 noteUpdatedAt", it)
    old_nua = it["noteUpdatedAt"]
    core.upsert_project_note(proj, rel_old, "CG", "key", "旧多行\n第二行\n追加一行")
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(bool(re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$", it.get("noteUpdatedAt", ""))),
          "C4D 备注文本变化写入秒级 noteUpdatedAt", it.get("noteUpdatedAt"))
    changed_nua = it["noteUpdatedAt"]
    core.upsert_project_note(proj, rel_old, "CG", "test", "旧多行\n第二行\n追加一行")
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(it["noteUpdatedAt"] == changed_nua and it["updatedAt"] != "",
          "C4D 备注未变仅改星标保留 noteUpdatedAt", it)
    core.upsert_project_note(proj, rel_new, "CG", "main", "")
    new_it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_new][0]
    check("noteUpdatedAt" not in new_it, "C4D 仅星标无备注条目不写 noteUpdatedAt", new_it)
    # clear_star_for_rel backfill
    core.upsert_project_note(proj, rel_old, "CG", "main", "旧多行\n第二行\n追加一行")
    notes = read_json(os.path.join(proj, ".project_notes.json"))
    for x in notes["items"]:
        if x["relPath"] == rel_old:
            x.pop("noteUpdatedAt", None)
            x["star"] = "main"
            x["updatedAt"] = "2026-12-14 08:00"
    write_json(os.path.join(proj, ".project_notes.json"), notes)
    core.clear_star_for_rel(proj, rel_old)
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(it["star"] == "" and it["note"] == "旧多行\n第二行\n追加一行" and it["noteUpdatedAt"] == "2026-12-14 08:00"
          and it["updatedAt"] != "2026-12-14 08:00",
          "C4D clear_star_for_rel 摘星保留备注并回填旧 noteUpdatedAt", it)
    # clear_main_except preserve noteUpdatedAt
    core.upsert_project_note(proj, rel_old, "CG", "main", "旧多行\n第二行\n追加一行")
    notes = read_json(os.path.join(proj, ".project_notes.json"))
    preserved = "2026-12-13 12:34:56"
    for x in notes["items"]:
        if x["relPath"] == rel_old:
            x["noteUpdatedAt"] = preserved
    write_json(os.path.join(proj, ".project_notes.json"), notes)
    core.clear_main_except(proj, rel_new)
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(it["star"] == "" and it["noteUpdatedAt"] == preserved and it["updatedAt"] != "2026-12-13 12:34:56",
          "C4D clear_main_except 降级主工程不改 noteUpdatedAt", it)
    memo = open(os.path.join(proj, "工程备忘.txt"), encoding="utf-8").read()
    check("项目重点工程与版本备忘" in memo and "追加一行" in memo and rel_old in memo and "noteUpdatedAt" not in memo,
          "C4D 工程备忘.txt 格式保持且不混入 noteUpdatedAt")


def install_fake_bpy():
    class Dummy:
        def __init__(self, *a, **k):
            pass

        def __getattr__(self, n):
            return Dummy()

        def __call__(self, *a, **k):
            return Dummy()

    class Base:
        pass

    props = types.ModuleType("bpy.props")
    props.__getattr__ = lambda n: (lambda *a, **k: Dummy())
    types_mod = types.ModuleType("bpy.types")
    types_mod.__getattr__ = lambda n: type(n, (Base,), {})
    types_mod.WindowManager = type("WindowManager", (Base,), {})
    utils = types.ModuleType("bpy.utils")
    utils.register_class = lambda cls: None
    utils.unregister_class = lambda cls: None
    app = types.ModuleType("bpy.app")
    handlers = types.ModuleType("bpy.app.handlers")
    handlers.load_post = []
    handlers.save_post = []
    handlers.persistent = lambda fn: fn
    app.handlers = handlers
    timers = types.ModuleType("bpy.app.timers")
    reg = {}

    def t_register(fn, first_interval=0, persistent=False):
        reg[fn] = {"first_interval": first_interval, "persistent": persistent}

    def t_unregister(fn):
        if fn not in reg:
            raise ValueError("not registered")
        reg.pop(fn, None)

    def t_is_registered(fn):
        return fn in reg

    timers.register = t_register
    timers.unregister = t_unregister
    timers.is_registered = t_is_registered
    timers._reg = reg
    app.timers = timers
    data = types.ModuleType("bpy.data")
    data.filepath = ""
    context = types.ModuleType("bpy.context")
    context.window_manager = None
    bpy = types.ModuleType("bpy")
    bpy.props = props
    bpy.types = types_mod
    bpy.utils = utils
    bpy.app = app
    bpy.data = data
    bpy.context = context
    for n, m in [("bpy", bpy), ("bpy.props", props), ("bpy.types", types_mod), ("bpy.utils", utils),
                 ("bpy.app", app), ("bpy.app.handlers", handlers), ("bpy.app.timers", timers),
                 ("bpy.data", data), ("bpy.context", context)]:
        sys.modules[n] = m
    return bpy


def run_blender_tests():
    bpy = install_fake_bpy()
    if os.path.join(REPO, "blender") not in sys.path:
        sys.path.insert(0, os.path.join(REPO, "blender"))
    import blender_spec_core as core

    enable_v3()
    check(core.get_status_dir() == V3_DIR, "Blender 状态目录优先 v3 配置目录", core.get_status_dir())
    status_path = os.path.join(V3_DIR, "current_engineering_blender.json")
    proj = make_project("blender_notes")
    blendA = os.path.join(proj, "04_CG三维工程", "01_三维源工程", "A_V01.blend")
    blendB = os.path.join(proj, "04_CG三维工程", "01_三维源工程", "B_V01.blend")
    blendC = os.path.join(proj, "04_CG三维工程", "01_三维源工程", "C_V01.blend")
    for p in (blendA, blendB, blendC):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "w", encoding="utf-8").write("fake blend\n")

    # core report/clear + fallback
    core.report_engineering_status("blender", blendA)
    st = read_json(status_path)
    check(st.get("host") == "blender" and st.get("filePath") == blendA and abs(st.get("updatedAtMs") - now_ms()) < 5000,
          "Blender core 上报写入状态文件", st)
    core.clear_engineering_status("blender")
    check(not os.path.isfile(status_path), "Blender core clear 删除状态文件")
    disable_v3()
    core.report_engineering_status("blender", blendA)
    legacy_status = os.path.join(LEGACY_ROOT, "current_engineering_blender.json")
    check(os.path.isfile(legacy_status) and not os.path.isfile(status_path),
          "Blender v3 未装时回退旧工具目录写状态", legacy_status)
    try:
        os.remove(legacy_status)
    except FileNotFoundError:
        pass
    enable_v3()

    # helper integration
    helper = load_module_from_file("pst_blender_helper_test", os.path.join(REPO, "blender", "project_spec_helper.py"))
    bpy.data.filepath = blendA
    helper.register()
    check(helper._on_load_post in bpy.app.handlers.load_post, "Blender register 注册 load_post")
    check(helper._on_save_post in bpy.app.handlers.save_post, "Blender register 注册 save_post")
    check(helper._status_heartbeat_tick in bpy.app.timers._reg, "Blender register 注册低频心跳 timer")
    check(helper._deferred_startup_sync in bpy.app.timers._reg, "Blender register 保留延迟初始化 timer")
    st = read_json(status_path) if os.path.isfile(status_path) else {}
    check(st.get("filePath") == blendA, "Blender register 启动上报当前打开工程", st)
    bl_docs = st.get("docs") or []
    check(len(bl_docs) == 1 and bl_docs[0].get("docId") == st.get("docId") and bl_docs[0].get("filePath") == blendA
          and bl_docs[0].get("unsaved") is False and bl_docs[0].get("active") is True
          and st.get("activeDocId") == st.get("docId") and isinstance(st.get("activeAtMs"), (int, float)),
          "Blender 状态追加 docs/activeDocId/activeAtMs 协议字段并保留旧顶层字段", st)

    calls = []
    orig_report = core.report_engineering_status
    core.report_engineering_status = lambda h, p, extra=None: (calls.append((h, p, extra)), orig_report(h, p, extra))[1]
    try:
        helper._STATUS_REPORTED = True
        helper._STATUS_LAST_TS = time.time()
        rv = helper._status_heartbeat_tick()
        check(rv == 2.0 and len(calls) == 0, "Blender 心跳 tick 同路径未过期不写盘并返回下次间隔", (rv, calls))
        helper._STATUS_LAST_TS -= 9.0
        rv = helper._status_heartbeat_tick()
        check(rv == 2.0 and len(calls) == 1, "Blender 心跳 tick 过期后重写状态", (rv, calls))
        bpy.data.filepath = blendB
        rv = helper._status_heartbeat_tick()
        check(rv == 2.0 and len(calls) == 2 and read_json(status_path).get("filePath") == blendB,
              "Blender 心跳 tick 检测到文件切换并更新状态", calls)
        # load_post: open another file / unsaved new project / re-ensure timer
        bpy.data.filepath = ""
        helper._on_load_post(None)
        st_lp_u = read_json(status_path) if os.path.isfile(status_path) else {}
        check(os.path.isfile(status_path) and st_lp_u.get("unsaved") is True and st_lp_u.get("filePath") == ""
              and st_lp_u.get("docId"), "Blender load_post 无路径写 unsaved:true 状态", st_lp_u)
        bl_docs_u = st_lp_u.get("docs") or []
        check(len(bl_docs_u) == 1 and bl_docs_u[0].get("unsaved") is True and bl_docs_u[0].get("active") is True
              and bl_docs_u[0].get("filePath") == "" and bl_docs_u[0].get("docId") == st_lp_u.get("docId")
              and st_lp_u.get("activeDocId") == st_lp_u.get("docId"),
              "Blender 未保存状态 docs 标记 unsaved/active 且与顶层一致", st_lp_u)
        bpy.data.filepath = blendB
        bpy.app.timers.unregister(helper._status_heartbeat_tick)
        helper._on_load_post(None)
        check(os.path.isfile(status_path) and helper._status_heartbeat_tick in bpy.app.timers._reg,
              "Blender load_post 重新上报并补注册心跳 timer")
        # save_post: Save As changes path
        bpy.data.filepath = blendC
        helper._on_save_post(None)
        check(read_json(status_path).get("filePath") == blendC, "Blender save_post 保存/另存后上报新路径")
        # deferred startup
        bpy.data.filepath = blendA
        helper._STATUS_REPORTED = False
        helper._deferred_startup_sync()
        check(read_json(status_path).get("filePath") == blendA, "Blender 延迟启动同步上报当前工程")
    finally:
        core.report_engineering_status = orig_report

    # unregister cleanup
    helper.unregister()
    check(helper._on_load_post not in bpy.app.handlers.load_post and helper._on_save_post not in bpy.app.handlers.save_post,
          "Blender unregister 移除 load_post/save_post handler")
    check(helper._status_heartbeat_tick not in bpy.app.timers._reg, "Blender unregister 注销心跳 timer")
    check(not os.path.isfile(status_path), "Blender unregister 清理状态文件")
    check(helper._STATUS_TIMER_RUNNING is False and helper._status_heartbeat_tick() is None,
          "Blender unregister 后心跳停止返回 None")
    # register with empty filepath writes unsaved:true status (replaces stale content)
    open(status_path, "w", encoding="utf-8").write("{}")
    bpy.data.filepath = ""
    helper.register()
    st_reg_u = read_json(status_path) if os.path.isfile(status_path) else {}
    check(os.path.isfile(status_path) and st_reg_u.get("unsaved") is True and st_reg_u.get("filePath") == ""
          and st_reg_u.get("docId"), "Blender 启动时未打开工程写 unsaved:true 状态", st_reg_u)
    helper.unregister()

    # unsaved new project docId: heartbeat stable, project switch refresh, save preserves docId
    bpy.data.filepath = ""
    helper.register()
    st_bu = read_json(status_path)
    bu_id = st_bu.get("docId")
    check(st_bu.get("unsaved") is True and bu_id, "Blender 未保存新工程生成 docId", st_bu)
    helper._STATUS_LAST_TS -= 9.0
    helper._status_heartbeat_tick()
    st_bu2 = read_json(status_path)
    check(st_bu2.get("unsaved") is True and st_bu2.get("docId") == bu_id and st_bu2.get("updatedAtMs", 0) >= st_bu.get("updatedAtMs", 0),
          "Blender 未保存心跳保持同一 docId 并刷新时间", st_bu2)
    fake_props = types.SimpleNamespace(project_path=proj)
    bpy.context.window_manager = types.SimpleNamespace(pst_props=fake_props)
    helper._report_engineering_status(force=True)
    st_bu3 = read_json(status_path)
    check(st_bu3.get("projectPath") == proj and st_bu3.get("projectName") == os.path.basename(proj)
          and st_bu3.get("docId") == bu_id and st_bu3.get("unsaved") is True,
          "Blender 未保存切换项目刷新 projectPath/projectName 且 docId 不变", st_bu3)
    bpy.data.filepath = blendA
    helper._on_save_post(None)
    st_bs = read_json(status_path)
    check(st_bs.get("unsaved") is False and st_bs.get("filePath") == blendA and st_bs.get("docId") == bu_id,
          "Blender 未保存保存成功后写正常状态并沿用 docId", st_bs)
    bpy.data.filepath = blendB
    helper._on_save_post(None)
    st_bo = read_json(status_path)
    check(st_bo.get("filePath") == blendB and st_bo.get("docId") != bu_id,
          "Blender 切到另一已保存文档重新生成 docId", st_bo)
    bpy.context.window_manager = None
    helper.unregister()

    # noteUpdatedAt behavior
    rel_old = "04_CG三维工程\\01_三维源工程\\Old_V01.blend"
    rel_new = "04_CG三维工程\\01_三维源工程\\New_V01.blend"
    legacy_notes = {
        "version": 1,
        "items": [
            {"relPath": rel_old, "kind": "BL", "star": "", "note": "旧多行\n第二行", "updatedAt": "2026-12-15 11:00"},
            {"relPath": "04_CG三维工程\\01_三维源工程\\Other_V01.blend", "kind": "BL", "star": "", "note": "别条", "updatedAt": "2026-12-16 09:00", "noteUpdatedAt": "2026-12-16 09:00:05"},
        ],
    }
    write_json(os.path.join(proj, ".project_notes.json"), legacy_notes)
    core.upsert_project_note(proj, rel_old, "BL", "main", "旧多行\n第二行")
    notes = read_json(os.path.join(proj, ".project_notes.json"))
    it = [x for x in notes["items"] if x["relPath"] == rel_old][0]
    check(it["star"] == "main" and it["note"] == "旧多行\n第二行" and it["noteUpdatedAt"] == "2026-12-15 11:00"
          and it["updatedAt"] != "2026-12-15 11:00",
          "Blender 只改星标(备注未变)保留/回填旧 noteUpdatedAt", it)
    core.upsert_project_note(proj, rel_old, "BL", "key", "旧多行\n第二行\n追加一行")
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(bool(re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$", it.get("noteUpdatedAt", ""))),
          "Blender 备注文本变化写入秒级 noteUpdatedAt", it.get("noteUpdatedAt"))
    changed_nua = it["noteUpdatedAt"]
    core.upsert_project_note(proj, rel_old, "BL", "test", "旧多行\n第二行\n追加一行")
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(it["noteUpdatedAt"] == changed_nua, "Blender 备注未变仅改星标保留 noteUpdatedAt", it)
    core.upsert_project_note(proj, rel_new, "BL", "main", "")
    new_it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_new][0]
    check("noteUpdatedAt" not in new_it, "Blender 仅星标无备注条目不写 noteUpdatedAt", new_it)
    # clear_star_for_rel backfill
    core.upsert_project_note(proj, rel_old, "BL", "main", "旧多行\n第二行\n追加一行")
    notes = read_json(os.path.join(proj, ".project_notes.json"))
    for x in notes["items"]:
        if x["relPath"] == rel_old:
            x.pop("noteUpdatedAt", None)
            x["star"] = "main"
            x["updatedAt"] = "2026-12-14 08:00"
    write_json(os.path.join(proj, ".project_notes.json"), notes)
    core.clear_star_for_rel(proj, rel_old)
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(it["star"] == "" and it["note"] == "旧多行\n第二行\n追加一行" and it["noteUpdatedAt"] == "2026-12-14 08:00",
          "Blender clear_star_for_rel 摘星保留备注并回填旧 noteUpdatedAt", it)
    # clear_main_except preserve
    core.upsert_project_note(proj, rel_old, "BL", "main", "旧多行\n第二行\n追加一行")
    notes = read_json(os.path.join(proj, ".project_notes.json"))
    preserved = "2026-12-13 12:34:56"
    for x in notes["items"]:
        if x["relPath"] == rel_old:
            x["noteUpdatedAt"] = preserved
    write_json(os.path.join(proj, ".project_notes.json"), notes)
    core.clear_main_except(proj, rel_new)
    it = [x for x in read_json(os.path.join(proj, ".project_notes.json"))["items"] if x["relPath"] == rel_old][0]
    check(it["star"] == "" and it["noteUpdatedAt"] == preserved, "Blender clear_main_except 不改 noteUpdatedAt", it)
    memo = open(os.path.join(proj, "工程备忘.txt"), encoding="utf-8").read()
    check("项目重点工程与版本备忘" in memo and "追加一行" in memo and "noteUpdatedAt" not in memo,
          "Blender 工程备忘.txt 格式保持且不混入 noteUpdatedAt")


try:
    run_c4d_tests()
    run_blender_tests()
except Exception as e:
    import traceback
    traceback.print_exc()
    check(False, "测试脚本异常中止", repr(e))
finally:
    shutil.rmtree(TMP, ignore_errors=True)

passed = sum(1 for r in RESULTS if r["ok"])
failed = len(RESULTS) - passed
print("RESULT %d/%d PASS" % (passed, len(RESULTS)))
sys.exit(0 if failed == 0 else 1)
