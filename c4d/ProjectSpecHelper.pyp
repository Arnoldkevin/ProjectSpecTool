# -*- coding: utf-8 -*-
"""
ProjectSpecHelper.pyp - Cinema 4D (2023-2026) Dockable Plugin
"""
import os
import sys
import c4d


def _read_root_file(path):
    if not path or not os.path.isfile(path):
        return ""
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            return f.read().strip()
    except Exception:
        return ""


def _resolve_core_dir():
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = []

    env_root = os.environ.get("PROJECT_SPEC_TOOL_ROOT", "").strip()
    if env_root:
        candidates.append(os.path.join(env_root, "c4d"))

    sidecar_root = _read_root_file(os.path.join(here, "tool_root.txt"))
    if sidecar_root:
        candidates.append(os.path.join(sidecar_root, "c4d"))

    local_app = os.environ.get("LOCALAPPDATA", "").strip()
    if local_app:
        marker_root = _read_root_file(os.path.join(local_app, "ProjectSpecTool", "tool_root.txt"))
        if marker_root:
            candidates.append(os.path.join(marker_root, "c4d"))

    candidates.append(here)

    for d in candidates:
        if d and os.path.isfile(os.path.join(d, "c4d_spec_core.py")):
            return d
    return ""


CORE_DIR = _resolve_core_dir()
if not CORE_DIR:
    raise RuntimeError("ProjectSpecHelper: 无法定位 c4d_spec_core.py，请重新运行一键安装脚本或先启动一次《项目规范助手.exe》。")
if CORE_DIR not in sys.path:
    sys.path.insert(0, CORE_DIR)

import c4d_spec_core

PLUGIN_ID = 1098421

# C4D 启动加载插件时先上报一次当前打开工程（无文档/未保存会清空状态）
try:
    c4d_spec_core.report_current_engineering_from_doc()
except Exception:
    pass


class ProjectSpecCommand(c4d.plugins.CommandData):
    dlg = None

    def Execute(self, doc):
        if self.dlg is None:
            self.dlg = c4d_spec_core.DockableCgSpecDialog()
        ok = self.dlg.Open(
            c4d.DLG_TYPE_ASYNC,
            pluginid=PLUGIN_ID,
            defaultw=400,
            defaulth=580,
        )
        if ok:
            self.dlg.refresh_state()
        try:
            c4d_spec_core.report_current_engineering_from_doc(doc, force=True)
        except Exception:
            pass
        return ok

    def RestoreLayout(self, secret):
        if self.dlg is None:
            self.dlg = c4d_spec_core.DockableCgSpecDialog()
        ok = self.dlg.Restore(pluginid=PLUGIN_ID, secret=secret)
        try:
            c4d_spec_core.report_current_engineering_from_doc(force=True)
        except Exception:
            pass
        return ok


if __name__ == "__main__":
    c4d.plugins.RegisterCommandPlugin(
        id=PLUGIN_ID,
        str="项目规范助手",
        info=0,
        icon=None,
        help="按公司规范保存 CG 工程与设置渲染输出路径",
        dat=ProjectSpecCommand(),
    )
