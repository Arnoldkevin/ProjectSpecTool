# -*- coding: utf-8 -*-
"""
project_spec_helper.py - Blender Add-on (2.80 ~ 4.x+) for ProjectSpecTool
"""
bl_info = {
    "name": "ProjectSpecTool 项目规范助手",
    "author": "ProjectSpecTool",
    "version": (2, 2, 0),
    "blender": (2, 80, 0),
    "location": "3D 视图 > 侧边栏 (N) > 项目规范",
    "description": "按团队规范保存 .blend 工程、设置渲染输出序列目录、查看工程列表与云同步备忘",
    "category": "System",
}

import os
import sys
import time
import bpy
from bpy.app.handlers import persistent

# 当前工程加载进备注框时的原文、标记与工程 key，用来判断用户是否真的改过以及别处是否更新过
_LOADED_NOTE = ""
_LOADED_STAR = ""
_LOADED_KEY = ""
# Blender 的 execute 里不方便弹原生确认框：检测到别处已更新时先警告一次，
# 记住「目标 + 用户输入 + 磁盘最新值」，只有用户对同一内容再点一次保存才覆盖。
_PENDING_OVERWRITE = None
# 列表「编辑所选备注」弹窗打开时的基线，防止弹窗期间别处修改被静默覆盖
_EDIT_DIALOG_BASE = None

# 当前打开工程状态上报（桌面端悬浮球速记面板读取 current_engineering_blender.json）
_STATUS_LAST_PATH = None
_STATUS_LAST_TS = 0.0
_STATUS_REPORTED = False
_STATUS_HEARTBEAT_SEC = 8.0
_STATUS_TIMER_INTERVAL = 2.0
_STATUS_TIMER_RUNNING = False


def _report_engineering_status(force=False):
    global _STATUS_LAST_PATH, _STATUS_LAST_TS, _STATUS_REPORTED
    try:
        fp = bpy.data.filepath or ""
        now = time.time()
        if (not force) and _STATUS_REPORTED and fp == _STATUS_LAST_PATH and (now - _STATUS_LAST_TS) < _STATUS_HEARTBEAT_SEC:
            return
        core.report_engineering_status("blender", fp)
        _STATUS_REPORTED = True
        _STATUS_LAST_PATH = fp
        _STATUS_LAST_TS = now
    except Exception:
        pass


def _status_heartbeat_tick():
    if not _STATUS_TIMER_RUNNING:
        return None
    try:
        _report_engineering_status(False)
    except Exception:
        pass
    return _STATUS_TIMER_INTERVAL if _STATUS_TIMER_RUNNING else None


def _ensure_status_timer():
    if not _STATUS_TIMER_RUNNING:
        return
    timers = getattr(bpy.app, "timers", None)
    if timers is None:
        return
    try:
        is_reg = getattr(timers, "is_registered", None)
        if callable(is_reg) and is_reg(_status_heartbeat_tick):
            return
        timers.register(_status_heartbeat_tick, first_interval=_STATUS_TIMER_INTERVAL, persistent=True)
    except Exception:
        pass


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
        candidates.append(os.path.join(env_root, "blender"))

    sidecar = _read_root_file(os.path.join(here, "tool_root.txt"))
    if sidecar:
        candidates.append(os.path.join(sidecar, "blender"))

    local_app = os.environ.get("LOCALAPPDATA", "").strip()
    if local_app:
        marker = _read_root_file(os.path.join(local_app, "ProjectSpecTool", "tool_root.txt"))
        if marker:
            candidates.append(os.path.join(marker, "blender"))

    candidates.append(here)

    for d in candidates:
        if d and os.path.isfile(os.path.join(d, "blender_spec_core.py")):
            return d
    return ""


CORE_DIR = _resolve_core_dir()
if not CORE_DIR:
    raise RuntimeError("ProjectSpecTool: 无法定位 blender_spec_core.py，请重新运行一键安装脚本或先启动一次《项目规范助手.exe》。")
if CORE_DIR not in sys.path:
    sys.path.insert(0, CORE_DIR)

import blender_spec_core as core  # noqa: E402


# Keep Python references alive for Blender dynamic EnumProperty items
_PROJECT_ENUM_CACHE = [("__NONE__", "（未发现受管项目，请先用桌面端创建）", "", 0)]
_PROJECTS_BY_PATH = {}
_PROJECT_SOURCE_LABEL = "来源：未关联项目"
_LAST_SYNCED_FILEPATH = None


def _star_to_label(star_val, is_draft=False):
    if star_val == "main":
        return "★"
    if star_val == "key":
        return "☆"
    if star_val == "test" or is_draft:
        return "测"
    return "·"


def _rebuild_projects_cache():
    global _PROJECT_ENUM_CACHE, _PROJECTS_BY_PATH
    cfg = core.load_global_config()
    projects = core.list_managed_projects(cfg)
    _PROJECTS_BY_PATH = {}
    items = []
    for idx, p in enumerate(projects):
        key = p["path"]
        _PROJECTS_BY_PATH[key] = p
        items.append((key, p["name"], key, idx))
    if not items:
        items = [("__NONE__", "（未发现受管项目，请先用桌面端创建）", "", 0)]
    _PROJECT_ENUM_CACHE = items
    return cfg, projects


def _project_enum_items(self, context):
    return _PROJECT_ENUM_CACHE


def _on_project_changed(self, context):
    proj_path = self.project_path
    proj = _PROJECTS_BY_PATH.get(proj_path)
    if proj:
        self.file_prefix = proj.get("prefix") or os.path.basename(proj_path)
    refresh_blend_file_list(context)


def _normalize_star(star):
    return star if star in ("main", "key", "test") else ""


def _star_display_label(star):
    if star == "main":
        return "★主工程"
    if star == "key":
        return "☆重点"
    if star == "test":
        return "测试"
    return "普通"


def _note_action_key(proj_path, rel_path):
    r = (rel_path or "").replace("/", "\\").lstrip("\\").lower()
    return os.path.normpath(proj_path or "").lower() + "|" + r


def _read_disk_note_for_rel(proj_path, rel_path):
    notes = core.load_project_notes(proj_path)
    rel = (rel_path or "").replace("/", "\\").lstrip("\\").lower()
    for it in notes.get("items", []):
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() == rel:
            return _normalize_star(it.get("star", "")), (it.get("note", "") or "").strip()
    return "", ""


def _set_cur_note_fields(props, star, note):
    props.cur_star = _normalize_star(star) if _normalize_star(star) else "NONE"
    props.cur_note = note or ""


def _sync_current_note_before_action(props, proj_path, rel_path, interactive):
    """动作前轻量重读当前工程备注，返回 (proceed, star, note, status)。

    interactive=True（保存当前备忘）：干净字段采用磁盘最新；用户改过的字段若磁盘也变了，
    第一次返回 proceed=False 并记下待确认状态，用户对同一内容再点一次才覆盖；
    点“刷新”可放弃改动载入最新。
    interactive=False（保存工程/写入渲染路径）：只把干净字段更新为磁盘最新，用户输入保留。
    """
    global _PENDING_OVERWRITE, _LOADED_NOTE, _LOADED_STAR
    target_key = _note_action_key(proj_path, rel_path)
    disk_star, disk_note = _read_disk_note_for_rel(proj_path, rel_path)
    ui_star = _normalize_star("" if props.cur_star == "NONE" else props.cur_star)
    ui_note = (props.cur_note or "").strip()
    same_target = (_LOADED_KEY == target_key)
    base_star = _normalize_star(_LOADED_STAR)
    base_note = (_LOADED_NOTE or "").strip()
    ui_note_changed = (ui_note != base_note)
    ui_star_changed = (ui_star != base_star)

    if not same_target:
        if not ui_note_changed and not ui_star_changed:
            _set_cur_note_fields(props, disk_star, disk_note)
            return True, disk_star, disk_note, ("loaded", disk_star, disk_note)
        if interactive:
            pending_key = (target_key, ui_star, ui_note, disk_star, disk_note)
            if _PENDING_OVERWRITE != pending_key:
                _PENDING_OVERWRITE = pending_key
                return False, disk_star, disk_note, ("conflict", disk_star, disk_note)
            _PENDING_OVERWRITE = None
            return True, ui_star, ui_note, ("overwrite", disk_star, disk_note)
        return True, ui_star, ui_note, ("keep", disk_star, disk_note)

    note_dirty = (ui_note != base_note)
    star_dirty = (ui_star != base_star)
    note_conflict = note_dirty and (disk_note != base_note)
    star_conflict = star_dirty and (disk_star != base_star)
    if interactive and (note_conflict or star_conflict):
        pending_key = (target_key, ui_star, ui_note, disk_star, disk_note)
        if _PENDING_OVERWRITE != pending_key:
            _PENDING_OVERWRITE = pending_key
            return False, disk_star, disk_note, ("conflict", disk_star, disk_note)
        _PENDING_OVERWRITE = None
    else:
        _PENDING_OVERWRITE = None

    next_star = ui_star if star_dirty else disk_star
    next_note = ui_note if note_dirty else disk_note
    if not star_dirty:
        if disk_star != ui_star:
            props.cur_star = disk_star if disk_star else "NONE"
        _LOADED_STAR = disk_star
    if not note_dirty:
        if disk_note != ui_note:
            props.cur_note = disk_note
        _LOADED_NOTE = disk_note
    return True, next_star, next_note, ("ok", disk_star, disk_note)


def refresh_current_doc_note(context):
    global _LOADED_NOTE, _LOADED_STAR, _LOADED_KEY, _PENDING_OVERWRITE
    _PENDING_OVERWRITE = None
    wm = getattr(context, "window_manager", None)
    if wm is None or not hasattr(wm, "pst_props"):
        return
    props = wm.pst_props
    proj_path = props.project_path
    cur_fp = bpy.data.filepath or ""
    if not proj_path or proj_path == "__NONE__":
        props.cur_star = "NONE"
        props.cur_note = ""
        _LOADED_NOTE = ""
        _LOADED_STAR = ""
        _LOADED_KEY = ""
        return
    rel = core.get_rel_path_in_project(proj_path, cur_fp) if cur_fp else ""
    target_key = _note_action_key(proj_path, rel) if cur_fp else ""
    if not cur_fp:
        props.cur_star = "NONE"
        props.cur_note = ""
        _LOADED_NOTE = ""
        _LOADED_STAR = ""
        _LOADED_KEY = ""
        return
    notes = core.load_project_notes(proj_path)
    rel_lower = rel.lower()
    matched = None
    for it in notes.get("items", []):
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() == rel_lower:
            matched = it
            break
    if matched:
        st = _normalize_star(matched.get("star", ""))
        note_val = matched.get("note", "") or ""
        props.cur_star = st if st else "NONE"
        props.cur_note = note_val
        _LOADED_NOTE = note_val.strip()
        _LOADED_STAR = st
        _LOADED_KEY = target_key
    else:
        props.cur_star = "NONE"
        props.cur_note = ""
        _LOADED_NOTE = ""
        _LOADED_STAR = ""
        _LOADED_KEY = target_key


def refresh_blend_file_list(context, keep_rel=""):
    wm = getattr(context, "window_manager", None)
    if wm is None or not hasattr(wm, "pst_props"):
        return
    props = wm.pst_props
    prev_rel = keep_rel
    if not prev_rel and 0 <= props.file_index < len(props.file_items):
        prev_rel = props.file_items[props.file_index].rel_path

    props.file_items.clear()
    proj_path = props.project_path
    if not proj_path or proj_path == "__NONE__" or not os.path.isdir(proj_path):
        props.file_index = 0
        return

    rows = core.scan_blend_files(proj_path)
    kw = (props.search_kw or "").strip().lower()
    starred_only = bool(props.starred_only)

    filtered = []
    for r in rows:
        if starred_only and not r["star"]:
            continue
        if kw:
            hay = (r["fileName"] + "\n" + r["relPath"] + "\n" + r["note"]).lower()
            if kw not in hay:
                continue
        filtered.append(r)

    new_idx = 0
    for i, r in enumerate(filtered):
        item = props.file_items.add()
        item.file_name = r["fileName"]
        item.rel_path = r["relPath"]
        item.full_path = r["fullPath"]
        item.star = r["star"]
        item.note = r["note"]
        item.is_draft = bool(r["isDraft"])
        item.mtime_str = r["mtimeStr"]
        item.mtime_full = r["mtimeFull"]
        if prev_rel and r["relPath"].lower() == prev_rel.lower():
            new_idx = i

    props.file_index = new_idx if len(props.file_items) > 0 else 0


def sync_all_state(context, force_reset_fields=True, reload_note=None):
    global _PROJECT_SOURCE_LABEL, _LAST_SYNCED_FILEPATH, _PROJECTS_BY_PATH, _PROJECT_ENUM_CACHE
    wm = getattr(context, "window_manager", None)
    if wm is None or not hasattr(wm, "pst_props"):
        return
    props = wm.pst_props
    cfg, projects = _rebuild_projects_cache()

    cur_fp = bpy.data.filepath or ""
    fp_changed = _LAST_SYNCED_FILEPATH != cur_fp
    if reload_note is None:
        # RC26：动作前同步时若当前文件没变，不要把面板里尚未保存的备注/星标改动覆盖掉
        reload_note = bool(force_reset_fields) or fp_changed
    detected = core.find_project_from_filepath(cur_fp)
    global_last = cfg.get("lastProjectPath", "")

    target_proj = None
    if detected:
        _PROJECT_SOURCE_LABEL = "来源：本工程所属项目（已自动识别）"
        target_proj = detected
        # RC26：当前工程所属项目若不在管理根目录列表里（如工程被移到别处），补进缓存与下拉枚举
        norm_d = os.path.normpath(detected)
        if not _find_cached_project_key(norm_d):
            det_name = os.path.basename(norm_d)
            det_meta = core.read_project_meta(norm_d) or {}
            det_entry = {
                "name": det_name,
                "path": norm_d,
                "prefix": det_meta.get("filePrefix") or core.default_prefix_from_folder(det_name),
            }
            _PROJECTS_BY_PATH[norm_d] = det_entry
            _PROJECT_ENUM_CACHE.append((norm_d, det_name, norm_d, len(_PROJECT_ENUM_CACHE)))
    elif global_last and os.path.isdir(global_last):
        _PROJECT_SOURCE_LABEL = "来源：全局激活项目"
        target_proj = global_last
    elif projects:
        _PROJECT_SOURCE_LABEL = "来源：默认列表首项（暂无全局激活）"
        target_proj = projects[0]["path"]
    else:
        _PROJECT_SOURCE_LABEL = "来源：未发现项目，请先用桌面助手创建/关联"

    if target_proj:
        norm_t = os.path.normpath(target_proj).lower()
        for k in _PROJECTS_BY_PATH:
            if os.path.normpath(k).lower() == norm_t:
                props.project_path = k
                break

    if force_reset_fields or _LAST_SYNCED_FILEPATH != cur_fp:
        _LAST_SYNCED_FILEPATH = cur_fp
        proj = _PROJECTS_BY_PATH.get(props.project_path)
        if proj:
            props.file_prefix = proj.get("prefix") or os.path.basename(proj["path"])
        props.author = cfg.get("defaultAuthor", "") or ""
        scene_name = core.parse_scene_from_filepath(cur_fp)
        props.scene_name = scene_name
        props.render_content = scene_name if scene_name != "主场景" else "场景渲染"

    if reload_note:
        refresh_current_doc_note(context)
    refresh_blend_file_list(context)


def _find_cached_project_key(proj_path):
    """按 Windows 路径大小写不敏感匹配缓存里的项目 key，返回原 key 或空字符串。"""
    norm = os.path.normpath(proj_path).lower()
    for k in _PROJECTS_BY_PATH:
        if os.path.normpath(k).lower() == norm:
            return k
    return ""


def _get_active_project(props):
    return _PROJECTS_BY_PATH.get(props.project_path)


def _compute_save_target(props):
    return _compute_save_target_named(props, props.scene_name)


def _compute_save_target_named(props, scene_name):
    proj = _get_active_project(props)
    if not proj:
        return ""
    return core.compute_blend_save_path(
        proj["path"],
        props.file_prefix,
        props.author,
        scene_name,
        props.save_mode,
    )


class PST_BlendFileItem(bpy.types.PropertyGroup):
    file_name: bpy.props.StringProperty()
    rel_path: bpy.props.StringProperty()
    full_path: bpy.props.StringProperty()
    star: bpy.props.StringProperty()
    note: bpy.props.StringProperty()
    is_draft: bpy.props.BoolProperty()
    mtime_str: bpy.props.StringProperty()
    mtime_full: bpy.props.StringProperty()


class PST_WindowProperties(bpy.types.PropertyGroup):
    project_path: bpy.props.EnumProperty(
        name="所属项目",
        description="选择当前操作的规范项目",
        items=_project_enum_items,
        update=_on_project_changed,
    )
    file_prefix: bpy.props.StringProperty(name="文件前缀", default="")
    author: bpy.props.StringProperty(name="制作人署名", default="")
    scene_name: bpy.props.StringProperty(name="工程名", default="主场景")
    save_mode: bpy.props.EnumProperty(
        name="保存类型",
        items=[
            ("major", "正式版 (V+1)", "自动递增正式版本，如 V01 / V02"),
            ("minor", "小版本 (+0.1)", "递增子版本，如 V01_01"),
            ("vf", "最终版 (VF)", "保存为 VF 最终版本"),
            ("draft", "测试草稿", "存入 00_测试草稿 并按日期递增序号"),
        ],
        default="major",
    )

    render_content: bpy.props.StringProperty(name="渲染内容名", default="场景渲染")
    sync_compositor: bpy.props.BoolProperty(
        name="同步合成器输出节点",
        description="同时更新当前场景合成器里的 File Output 节点路径",
        default=True,
    )

    cur_star: bpy.props.EnumProperty(
        name="当前标星",
        items=[
            ("NONE", "不标星", ""),
            ("main", "★ 主工程", ""),
            ("key", "☆ 重点", ""),
            ("test", "测试", ""),
        ],
        default="NONE",
    )
    cur_note: bpy.props.StringProperty(name="当前备注", default="")

    search_kw: bpy.props.StringProperty(
        name="搜索",
        default="",
        update=lambda self, ctx: refresh_blend_file_list(ctx),
    )
    starred_only: bpy.props.BoolProperty(
        name="仅看★/☆",
        default=False,
        update=lambda self, ctx: refresh_blend_file_list(ctx),
    )
    show_full_name: bpy.props.BoolProperty(name="显示全名", default=False)

    file_items: bpy.props.CollectionProperty(type=PST_BlendFileItem)
    file_index: bpy.props.IntProperty(default=0)
    status_text: bpy.props.StringProperty(default="就绪")


class PST_UL_BlendFiles(bpy.types.UIList):
    def draw_item(self, context, layout, data, item, icon, active_data, active_propname, index=0):
        wm = getattr(context, "window_manager", None)
        props = getattr(wm, "pst_props", None) if wm else None
        proj = _get_active_project(props) if props else None
        proj_prefix = proj.get("prefix", "") if proj else ""
        show_full = bool(props.show_full_name) if props else False
        display_name = core.format_display_name(item.file_name, proj_prefix=proj_prefix, show_full=show_full)

        badge = _star_to_label(item.star, item.is_draft)
        note_one = (item.note or "").replace("\r", " ").replace("\n", " ").strip()
        row = layout.row(align=True)
        row.label(text=f"[{badge}] {display_name}")
        if note_one:
            sub = row.row()
            sub.alignment = "RIGHT"
            sub.label(text=note_one[:22])


class PST_OT_RefreshAll(bpy.types.Operator):
    bl_idname = "pst.refresh_all"
    bl_label = "刷新项目与文件"
    bl_description = "重新读取全局配置、规范规则和工程文件列表"

    def execute(self, context):
        # 刷新按钮：强制从磁盘重读当前工程备注/星标
        sync_all_state(context, force_reset_fields=False, reload_note=True)
        context.window_manager.pst_props.status_text = "已刷新项目与规范状态"
        return {"FINISHED"}


class PST_OT_SetGlobalProject(bpy.types.Operator):
    bl_idname = "pst.set_global_project"
    bl_label = "设为全局"
    bl_description = "将该设为全局激活项目，同步给桌面端、AE 与 C4D"

    def execute(self, context):
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        if not proj:
            self.report({"WARNING"}, "请先选择一个有效项目")
            return {"CANCELLED"}
        cfg = core.load_global_config()
        cfg["lastProjectPath"] = proj["path"]
        core.save_global_config(cfg)
        sync_all_state(context, force_reset_fields=False)
        props.status_text = f"已设为全局：{proj['name']}"
        self.report({"INFO"}, f"已设为全局激活项目：{proj['name']}")
        return {"FINISHED"}


class PST_OT_ClearGlobalProject(bpy.types.Operator):
    bl_idname = "pst.clear_global_project"
    bl_label = "取消全局"
    bl_description = "清空全局激活项目（已保存工程仍可自动识别所属项目）"

    def execute(self, context):
        props = context.window_manager.pst_props
        cfg = core.load_global_config()
        cfg["lastProjectPath"] = ""
        core.save_global_config(cfg)
        sync_all_state(context, force_reset_fields=False)
        props.status_text = "已取消全局激活项目"
        self.report({"INFO"}, "已取消全局激活项目")
        return {"FINISHED"}


class PST_OT_OpenProjectDir(bpy.types.Operator):
    bl_idname = "pst.open_project_dir"
    bl_label = "打开目录"
    bl_description = "在资源管理器中打开当前所选项目目录"

    def execute(self, context):
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        if not proj or not os.path.isdir(proj["path"]):
            self.report({"WARNING"}, "当前未选定有效项目目录")
            return {"CANCELLED"}
        os.startfile(proj["path"])
        return {"FINISHED"}


class PST_OT_LaunchDesktop(bpy.types.Operator):
    bl_idname = "pst.launch_desktop"
    bl_label = "桌面助手"
    bl_description = "打开《项目规范助手.exe》新建或关联项目"

    def execute(self, context):
        ok, info = core.launch_desktop_tool()
        if ok:
            return {"FINISHED"}
        self.report({"ERROR"}, f"未找到桌面助手：{info}")
        return {"CANCELLED"}


class PST_OT_SaveBlendSpec(bpy.types.Operator):
    bl_idname = "pst.save_blend_spec"
    bl_label = "确认规范保存 (.blend)"
    bl_description = "按团队规范生成路径并另存当前 Blender 工程（保存前可修改工程名并预览最终文件名）"

    save_name: bpy.props.StringProperty(
        name="工程名",
        description="文件名里的工程名，版本号由保存类型自动计算",
    )

    _proj_name = ""
    _in_proj = True

    def invoke(self, context, event):
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        if not proj:
            self.report({"WARNING"}, "请先选择一个项目（或点击“桌面助手”新建项目）")
            return {"CANCELLED"}
        self.save_name = props.scene_name or "主场景"
        self._proj_name = proj["name"]
        detected = core.find_project_from_filepath(bpy.data.filepath or "")
        self._in_proj = bool(detected and os.path.normpath(detected).lower() == os.path.normpath(proj["path"]).lower())
        return context.window_manager.invoke_props_dialog(self, width=560)

    def draw(self, context):
        layout = self.layout
        props = context.window_manager.pst_props
        if not self._in_proj:
            layout.label(text="提示：当前工程尚未保存（或不在所选项目目录内），保存后会归入该项目", icon="INFO")
        layout.prop(self, "save_name")
        target = _compute_save_target_named(props, self.save_name)
        if target:
            layout.label(text=f"文件名：{os.path.basename(target)}")
            layout.label(text=f"目录：{os.path.dirname(target)}")
            if os.path.exists(target):
                layout.label(text="警告：目标文件已存在，确认后将覆盖原文件！", icon="ERROR")
        layout.label(text="版本号由保存类型自动计算，不需要写进工程名。")
        layout.label(text="日常小改请直接 Ctrl+S；确认按上述规范另存吗？")

    def execute(self, context):
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        scene_name = (self.save_name or "").strip() or "主场景"
        target = _compute_save_target_named(props, scene_name)
        if not proj or not target:
            self.report({"ERROR"}, "无效的项目或目标路径")
            return {"CANCELLED"}

        props.scene_name = scene_name
        old_fp = bpy.data.filepath or ""
        old_rel = core.get_rel_path_in_project(proj["path"], old_fp) if old_fp else ""
        if old_fp:
            try:
                _sync_current_note_before_action(props, proj["path"], old_rel, False)
            except Exception:
                pass

        os.makedirs(os.path.dirname(target), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=target)

        author_val = (props.author or "").strip()
        if author_val:
            cfg = core.load_global_config()
            if author_val != cfg.get("defaultAuthor", ""):
                cfg["defaultAuthor"] = author_val
                core.save_global_config(cfg)

        star_val = "" if props.cur_star == "NONE" else props.cur_star
        note_str = (props.cur_note or "").strip()
        if note_str == _LOADED_NOTE.strip():
            note_str = ""
        rel = core.get_rel_path_in_project(proj["path"], target)
        if star_val and old_rel and old_rel.lower() != rel.lower():
            core.clear_star_for_rel(proj["path"], old_rel)
        if star_val == "main":
            core.clear_main_except(proj["path"], rel)
        if star_val or note_str:
            core.upsert_project_note(proj["path"], rel, "BL", star_val, note_str)

        sync_all_state(context, force_reset_fields=False)
        refresh_current_doc_note(context)
        props.status_text = f"已规范保存：{os.path.basename(target)}"
        self.report({"INFO"}, f"已规范保存：{target}")
        return {"FINISHED"}


class PST_OT_ApplyRenderPath(bpy.types.Operator):
    bl_idname = "pst.apply_render_path"
    bl_label = "写入渲染输出路径"
    bl_description = "按规范生成渲染序列目录并写入 Blender 渲染输出路径"

    render_name: bpy.props.StringProperty(
        name="渲染名",
        description="渲染序列里的内容名，目录和序号由工具自动生成",
    )

    def invoke(self, context, event):
        props = context.window_manager.pst_props
        if not _get_active_project(props):
            self.report({"WARNING"}, "请先选择一个项目")
            return {"CANCELLED"}
        self.render_name = props.render_content or "场景渲染"
        return context.window_manager.invoke_props_dialog(self, width=560)

    def draw(self, context):
        layout = self.layout
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        layout.prop(self, "render_name")
        if proj:
            target_dir, prefix = core.compute_render_target(proj["path"], self.render_name)
            if target_dir and prefix:
                layout.label(text=f"序列目录：{os.path.basename(target_dir)}")
                layout.label(text=f"文件前缀：{os.path.basename(prefix)}<帧号>")
        layout.label(text="日期、序号由工具自动生成，不需要写进渲染名。")

    def execute(self, context):
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        if not proj:
            self.report({"WARNING"}, "请先选择一个项目")
            return {"CANCELLED"}
        if bpy.data.filepath:
            try:
                _sync_current_note_before_action(
                    props, proj["path"], core.get_rel_path_in_project(proj["path"], bpy.data.filepath), False
                )
            except Exception:
                pass

        render_name = (self.render_name or "").strip() or "场景渲染"
        props.render_content = render_name
        target_dir, prefix = core.compute_render_target(proj["path"], render_name)
        if not target_dir or not prefix:
            self.report({"ERROR"}, "无法生成渲染输出路径")
            return {"CANCELLED"}

        os.makedirs(target_dir, exist_ok=True)
        scene = context.scene
        scene.render.filepath = prefix

        updated_nodes = 0
        if props.sync_compositor and getattr(scene, "use_nodes", False) and getattr(scene, "node_tree", None):
            for node in scene.node_tree.nodes:
                if getattr(node, "type", "") == "OUTPUT_FILE":
                    node.base_path = target_dir
                    updated_nodes += 1

        try:
            for area in context.screen.areas:
                if area.type == "PROPERTIES":
                    for space in area.spaces:
                        if space.type == "PROPERTIES":
                            space.context = "OUTPUT"
                            break
                    break
        except Exception:
            pass

        msg = f"已写入渲染路径：{prefix}"
        if updated_nodes > 0:
            msg += f"（并同步 {updated_nodes} 个合成器 File Output 节点）"
        props.status_text = f"已设置渲染：{os.path.basename(target_dir)}"
        self.report({"INFO"}, msg)
        return {"FINISHED"}


class PST_OT_SaveCurrentNote(bpy.types.Operator):
    bl_idname = "pst.save_current_note"
    bl_label = "保存当前工程备忘"
    bl_description = "为当前打开的 .blend 文件保存星标与备忘（同步到 .project_notes.json 与 工程备忘.txt）"

    def execute(self, context):
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        cur_fp = bpy.data.filepath or ""
        if not proj or not cur_fp:
            self.report({"WARNING"}, "请先保存当前 .blend 工程，再保存备忘")
            return {"CANCELLED"}
        rel = core.get_rel_path_in_project(proj["path"], cur_fp)
        proceed, star_val, note_val, _info = _sync_current_note_before_action(props, proj["path"], rel, True)
        if not proceed:
            props.status_text = "检测到别处已更新：再点一次保存将覆盖；点「刷新」可载入最新内容"
            self.report({"WARNING"}, "当前工程备注/标记刚在其他软件里更新过：再点一次保存将覆盖；点「刷新」可改为载入最新内容")
            return {"CANCELLED"}
        core.upsert_project_note(proj["path"], rel, "BL", star_val, note_val)
        refresh_current_doc_note(context)
        refresh_blend_file_list(context, keep_rel=rel)
        props.status_text = f"已存备注：{os.path.basename(cur_fp)}"
        self.report({"INFO"}, "已保存当前工程备忘")
        return {"FINISHED"}


class PST_OT_OpenSelectedBlend(bpy.types.Operator):
    bl_idname = "pst.open_selected_blend"
    bl_label = "打开所选工程"
    bl_description = "在 Blender 中打开列表中选中的 .blend 文件（弹窗二次确认）"

    _item_name = ""
    _item_path = ""

    def invoke(self, context, event):
        props = context.window_manager.pst_props
        if not (0 <= props.file_index < len(props.file_items)):
            self.report({"WARNING"}, "请先在工程列表里选择一项")
            return {"CANCELLED"}
        item = props.file_items[props.file_index]
        if not os.path.isfile(item.full_path):
            self.report({"ERROR"}, f"文件不存在：{item.full_path}")
            return {"CANCELLED"}
        self._item_name = item.file_name
        self._item_path = item.full_path
        return context.window_manager.invoke_props_dialog(self, width=480)

    def draw(self, context):
        layout = self.layout
        layout.label(text=f"确认切换打开以下 .blend 工程？")
        layout.label(text=self._item_name)
        layout.label(text="注意：请先确保当前工程已保存，避免丢失修改。", icon="INFO")

    def execute(self, context):
        if not os.path.isfile(self._item_path):
            self.report({"ERROR"}, "目标文件不存在")
            return {"CANCELLED"}
        bpy.ops.wm.open_mainfile(filepath=self._item_path)
        return {"FINISHED"}


class PST_OT_EditSelectedNote(bpy.types.Operator):
    bl_idname = "pst.edit_selected_note"
    bl_label = "编辑所选星标/备注"
    bl_description = "修改列表中选中工程的星标等级和备注（支持同步桌面端/C4D/AE）"

    star_val: bpy.props.EnumProperty(
        name="星标等级",
        items=[
            ("NONE", "不标星", ""),
            ("main", "★ 主工程", ""),
            ("key", "☆ 重点", ""),
            ("test", "测试", ""),
        ],
        default="NONE",
    )
    note_text: bpy.props.StringProperty(name="工程备注", default="")

    def invoke(self, context, event):
        global _EDIT_DIALOG_BASE
        props = context.window_manager.pst_props
        if not (0 <= props.file_index < len(props.file_items)):
            self.report({"WARNING"}, "请先在工程列表里选择一项")
            return {"CANCELLED"}
        item = props.file_items[props.file_index]
        proj = _get_active_project(props)
        rel = item.rel_path
        # 打开编辑弹窗前先轻量重读一次，弹窗里直接显示磁盘最新内容
        disk_star, disk_note = _read_disk_note_for_rel(proj["path"], rel) if proj else ("", (item.note or "").strip())
        item.star = disk_star
        item.note = disk_note
        self.star_val = disk_star if disk_star in ("main", "key", "test") else "NONE"
        self.note_text = disk_note
        _EDIT_DIALOG_BASE = {
            "key": _note_action_key(proj["path"], rel) if proj else "",
            "star": disk_star,
            "note": disk_note,
        }
        return context.window_manager.invoke_props_dialog(self, width=440)

    def draw(self, context):
        layout = self.layout
        props = context.window_manager.pst_props
        if 0 <= props.file_index < len(props.file_items):
            layout.label(text=props.file_items[props.file_index].file_name)
        layout.prop(self, "star_val")
        layout.prop(self, "note_text")

    def execute(self, context):
        global _EDIT_DIALOG_BASE
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        if not proj or not (0 <= props.file_index < len(props.file_items)):
            _EDIT_DIALOG_BASE = None
            return {"CANCELLED"}
        item = props.file_items[props.file_index]
        rel = item.rel_path
        base = _EDIT_DIALOG_BASE
        _EDIT_DIALOG_BASE = None
        disk_star, disk_note = _read_disk_note_for_rel(proj["path"], rel)
        key = _note_action_key(proj["path"], rel)
        if base and base.get("key") == key and (disk_star != base.get("star", "") or disk_note != base.get("note", "")):
            props.status_text = "别处已更新，本次未覆盖；请重新打开编辑载入最新内容"
            self.report({"WARNING"}, "这个工程的备注/标记刚在其他软件里更新过，本次未保存；请重新打开编辑")
            refresh_current_doc_note(context)
            refresh_blend_file_list(context, keep_rel=rel)
            return {"CANCELLED"}
        st = "" if self.star_val == "NONE" else self.star_val
        core.upsert_project_note(proj["path"], rel, "BL", st, self.note_text)
        refresh_current_doc_note(context)
        refresh_blend_file_list(context, keep_rel=rel)
        props.status_text = f"已更新备注：{item.file_name}"
        return {"FINISHED"}


class PST_PT_MainPanel(bpy.types.Panel):
    bl_label = "项目规范助手 v2.2"
    bl_idname = "PST_PT_main_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "项目规范"

    def draw(self, context):
        layout = self.layout
        wm = context.window_manager
        props = wm.pst_props

        # 1. Active Project
        box_proj = layout.box()
        box_proj.label(text="当前项目上下文", icon="FILE_FOLDER")
        box_proj.prop(props, "project_path", text="")
        box_proj.label(text=_PROJECT_SOURCE_LABEL)
        row_pbtn = box_proj.row(align=True)
        row_pbtn.operator("pst.set_global_project", text="设为全局")
        row_pbtn.operator("pst.clear_global_project", text="取消全局")
        row_pbtn.operator("pst.refresh_all", text="", icon="FILE_REFRESH")
        row_pbtn2 = box_proj.row(align=True)
        row_pbtn2.operator("pst.open_project_dir", text="打开项目目录", icon="FOLDER_REDIRECT")
        row_pbtn2.operator("pst.launch_desktop", text="打开桌面助手", icon="WINDOW")

        # 2. Standardized Save
        box_save = layout.box()
        box_save.label(text="规范保存 .blend 工程", icon="FILE_TICK")
        box_save.prop(props, "file_prefix")
        box_save.prop(props, "author")
        box_save.prop(props, "scene_name")
        box_save.prop(props, "save_mode")
        preview = _compute_save_target(props)
        if preview:
            col_pre = box_save.column(align=True)
            col_pre.label(text=f"将保存为：{os.path.basename(preview)}")
        box_save.operator("pst.save_blend_spec", text="按规范保存工程 (.blend)", icon="EXPORT")

        # 3. Render Output Path
        box_rnd = layout.box()
        box_rnd.label(text="CG 渲染序列输出", icon="RENDER_ANIMATION")
        box_rnd.prop(props, "render_content")
        box_rnd.prop(props, "sync_compositor")
        proj = _get_active_project(props)
        if proj:
            _, rprefix = core.compute_render_target(proj["path"], props.render_content)
            if rprefix:
                box_rnd.label(text=f"序列：{os.path.basename(os.path.dirname(rprefix))}\\{os.path.basename(rprefix)}")
        box_rnd.operator("pst.apply_render_path", text="写入渲染输出路径", icon="OUTPUT")

        # 4. Current File Note + Blend Files List
        box_list = layout.box()
        box_list.label(text="备忘与 .blend 工程查看", icon="LINENUMBERS_ON")
        row_cn = box_list.row(align=True)
        row_cn.prop(props, "cur_star", text="")
        row_cn.prop(props, "cur_note", text="")
        row_cn.operator("pst.save_current_note", text="", icon="CHECKMARK")

        row_flt = box_list.row(align=True)
        row_flt.prop(props, "search_kw", text="", icon="VIEWZOOM")
        row_flt.prop(props, "starred_only", text="仅★/☆", toggle=True)
        row_flt.prop(props, "show_full_name", text="全名", toggle=True)

        box_list.template_list(
            "PST_UL_BlendFiles",
            "",
            props,
            "file_items",
            props,
            "file_index",
            rows=5,
        )

        if 0 <= props.file_index < len(props.file_items):
            sel = props.file_items[props.file_index]
            box_list.label(text=f"时间：{sel.mtime_full} | {sel.rel_path}")

        row_act = box_list.row(align=True)
        row_act.operator("pst.open_selected_blend", text="打开所选工程", icon="FILE_BLEND")
        row_act.operator("pst.edit_selected_note", text="编辑所选备注", icon="GREASEPENCIL")

        layout.label(text=props.status_text, icon="INFO")


@persistent
def _on_load_post(dummy):
    try:
        _report_engineering_status(force=True)
    except Exception:
        pass
    try:
        _ensure_status_timer()
    except Exception:
        pass
    try:
        ctx = bpy.context
        if ctx and hasattr(ctx, "window_manager"):
            sync_all_state(ctx, force_reset_fields=True)
    except Exception:
        pass


@persistent
def _on_save_post(dummy):
    try:
        _report_engineering_status(force=True)
    except Exception:
        pass


_CLASSES = (
    PST_BlendFileItem,
    PST_WindowProperties,
    PST_UL_BlendFiles,
    PST_OT_RefreshAll,
    PST_OT_SetGlobalProject,
    PST_OT_ClearGlobalProject,
    PST_OT_OpenProjectDir,
    PST_OT_LaunchDesktop,
    PST_OT_SaveBlendSpec,
    PST_OT_ApplyRenderPath,
    PST_OT_SaveCurrentNote,
    PST_OT_OpenSelectedBlend,
    PST_OT_EditSelectedNote,
    PST_PT_MainPanel,
)


def _deferred_startup_sync():
    try:
        _report_engineering_status(force=True)
    except Exception:
        pass
    try:
        _ensure_status_timer()
    except Exception:
        pass
    try:
        ctx = bpy.context
        if ctx and hasattr(ctx, "window_manager"):
            sync_all_state(ctx, force_reset_fields=True)
    except Exception:
        pass
    return None


def register():
    global _STATUS_TIMER_RUNNING
    for cls in _CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.WindowManager.pst_props = bpy.props.PointerProperty(type=PST_WindowProperties)
    if _on_load_post not in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.append(_on_load_post)
    if _on_save_post not in bpy.app.handlers.save_post:
        bpy.app.handlers.save_post.append(_on_save_post)
    _STATUS_TIMER_RUNNING = True
    try:
        if bpy.context and hasattr(bpy.context, "window_manager"):
            sync_all_state(bpy.context, force_reset_fields=True)
    except Exception:
        pass
    try:
        _report_engineering_status(force=True)
    except Exception:
        pass
    try:
        _ensure_status_timer()
    except Exception:
        pass
    try:
        if hasattr(bpy.app, "timers"):
            bpy.app.timers.register(_deferred_startup_sync, first_interval=0.2)
    except Exception:
        pass


def unregister():
    global _STATUS_TIMER_RUNNING, _STATUS_REPORTED, _STATUS_LAST_PATH, _STATUS_LAST_TS
    _STATUS_TIMER_RUNNING = False
    try:
        timers = getattr(bpy.app, "timers", None)
        if timers is not None:
            is_reg = getattr(timers, "is_registered", None)
            if (not callable(is_reg)) or is_reg(_status_heartbeat_tick):
                timers.unregister(_status_heartbeat_tick)
    except Exception:
        pass
    if _on_load_post in bpy.app.handlers.load_post:
        bpy.app.handlers.load_post.remove(_on_load_post)
    if _on_save_post in bpy.app.handlers.save_post:
        bpy.app.handlers.save_post.remove(_on_save_post)
    try:
        core.clear_engineering_status("blender")
    except Exception:
        pass
    _STATUS_REPORTED = False
    _STATUS_LAST_PATH = None
    _STATUS_LAST_TS = 0.0
    if hasattr(bpy.types.WindowManager, "pst_props"):
        del bpy.types.WindowManager.pst_props
    for cls in reversed(_CLASSES):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
