# -*- coding: utf-8 -*-
"""
ProjectSpecHelper.pyp - Cinema 4D (2023-2026) Dockable Plugin
"""
import sys
import c4d

CORE_DIR = r"D:\Tools\ProjectSpecTool\c4d"
if CORE_DIR not in sys.path:
    sys.path.insert(0, CORE_DIR)

import c4d_spec_core

PLUGIN_ID = 1098421


class ProjectSpecCommand(c4d.plugins.CommandData):
    dlg = None

    def Execute(self, doc):
        if self.dlg is None:
            self.dlg = c4d_spec_core.DockableCgSpecDialog()
        ok = self.dlg.Open(
            c4d.DLG_TYPE_ASYNC,
            pluginid=PLUGIN_ID,
            defaultw=340,
            defaulth=430,
        )
        if ok:
            self.dlg.refresh_state()
        return ok

    def RestoreLayout(self, secret):
        if self.dlg is None:
            self.dlg = c4d_spec_core.DockableCgSpecDialog()
        return self.dlg.Restore(pluginid=PLUGIN_ID, secret=secret)


if __name__ == "__main__":
    c4d.plugins.RegisterCommandPlugin(
        id=PLUGIN_ID,
        str="项目规范助手",
        info=0,
        icon=None,
        help="按公司规范保存 CG 工程与设置渲染输出路径",
        dat=ProjectSpecCommand(),
    )
