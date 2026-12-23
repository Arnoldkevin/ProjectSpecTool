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

import time
import os
import re
import sys
import json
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

RECENT_SAVE_CONFIRM_SECONDS = 60
_AUTO_SCENE_NAME = "主场景"
_AUTO_RENDER_CONTENT = "场景渲染"
_SCENE_NAME_EDITED = False
_RENDER_CONTENT_EDITED = False
_SETTING_NAME_FIELDS = False
_IN_SYNC = False
_LAST_SAVE = None
_SAVE_BUSY = False
_SAVE_EXECUTING = False
_RENDER_BUSY = False
_RENDER_EXECUTING = False
_DRAFT_FOLDER_NAME = "00_测试草稿"

# 当前打开工程状态上报（桌面端悬浮球速记面板读取 current_engineering_blender[.<instance>].json）
_STATUS_LAST_PATH = None
_STATUS_LAST_SIG = None
_STATUS_LAST_TS = 0.0
_STATUS_REPORTED = False
_STATUS_HEARTBEAT_SEC = 8.0
_STATUS_TIMER_INTERVAL = 2.0
_STATUS_TIMER_RUNNING = False
# 未保存新工程识别：同一未保存文档保持 docId，保存成功后沿用同一 docId 供桌面端迁移待迁移备注
_STATUS_DOC_ID = ""
_STATUS_DOC_SEQ = 0
_STATUS_DOC_KEY = None
# 文档激活时间：仅在活动文档真正切换（docId 变化）或首次激活时更新；心跳只更新 updatedAtMs
_STATUS_ACTIVE_DOC_ID = ""
_STATUS_ACTIVE_AT_MS = 0
# 原生渲染（Ctrl+F12 / Render）自动关联：render_init 记录绑定工程与开始时间，render_complete 仅在完成时登记；
# render_cancel / 失败不登记。任何异常吞掉，不影响渲染/面板/心跳/保存/备注。
_NATIVE_RENDER_STATE = None
_NATIVE_RENDER_LAST_CANCEL_AT = 0.0
_NATIVE_RENDER_TOLERANCE_MS = 5000


def _new_status_doc_id():
    global _STATUS_DOC_SEQ
    _STATUS_DOC_SEQ += 1
    return "blender-%x-%d" % (int(time.time() * 1000), _STATUS_DOC_SEQ)


def _reset_status_doc_identity():
    global _STATUS_DOC_ID, _STATUS_DOC_KEY, _STATUS_ACTIVE_DOC_ID, _STATUS_ACTIVE_AT_MS
    _STATUS_DOC_ID = ""
    _STATUS_DOC_KEY = None
    _STATUS_ACTIVE_DOC_ID = ""
    _STATUS_ACTIVE_AT_MS = 0


def _get_status_doc_id(fp):
    """未保存文档 key=unsaved；已保存文档 key=file:<规范化路径>。
    未保存 -> 保存成功沿用同一 docId；已保存 -> 未保存或切到另一已保存文件重新生成。"""
    global _STATUS_DOC_ID, _STATUS_DOC_KEY
    fp_key = os.path.normpath(fp).lower() if fp else ""
    key = ("file:" + fp_key) if fp_key else "unsaved"
    if not _STATUS_DOC_ID:
        _STATUS_DOC_ID = _new_status_doc_id()
    if _STATUS_DOC_KEY is None:
        _STATUS_DOC_KEY = key
    elif _STATUS_DOC_KEY != key:
        if not (fp_key and str(_STATUS_DOC_KEY) == "unsaved"):
            _STATUS_DOC_ID = _new_status_doc_id()
        _STATUS_DOC_KEY = key
    return _STATUS_DOC_ID


def _get_status_project_info(props=None):
    try:
        if props is None:
            wm = getattr(getattr(bpy, "context", None), "window_manager", None)
            props = getattr(wm, "pst_props", None) if wm is not None else None
        if props is None:
            return "", ""
        p = None
        try:
            p = _get_active_project(props)
        except Exception:
            p = None
        if p:
            return str(p.get("path", "") or ""), str(p.get("name", "") or "")
        pp = str(getattr(props, "project_path", "") or "")
        if pp and pp != "__NONE__":
            return pp, os.path.basename(os.path.normpath(pp))
    except Exception:
        pass
    return "", ""


def _report_engineering_status(force=False):
    global _STATUS_LAST_PATH, _STATUS_LAST_SIG, _STATUS_LAST_TS, _STATUS_REPORTED
    global _STATUS_ACTIVE_DOC_ID, _STATUS_ACTIVE_AT_MS
    try:
        fp = bpy.data.filepath or ""
        now = time.time()
        doc_id = _get_status_doc_id(fp)
        proj_path, proj_name = _get_status_project_info()
        title = "无标题项目"
        sig = "|".join([
            doc_id,
            os.path.normpath(fp).lower() if fp else "",
            proj_path.lower(),
            proj_name,
            ("" if fp else title),
        ])
        if (not force) and _STATUS_REPORTED and sig == _STATUS_LAST_SIG and (now - _STATUS_LAST_TS) < _STATUS_HEARTBEAT_SEC:
            return
        now_ms = int(now * 1000)
        if not _STATUS_ACTIVE_AT_MS or _STATUS_ACTIVE_DOC_ID != doc_id:
            _STATUS_ACTIVE_DOC_ID = doc_id
            _STATUS_ACTIVE_AT_MS = now_ms
        active_at_ms = _STATUS_ACTIVE_AT_MS
        doc_title = os.path.basename(os.path.normpath(fp)) if fp else title
        # Blender 单实例单文档：保留旧顶层字段，追加单元素 docs/activeDocId/activeAtMs 与桌面端聚合协议一致
        docs = [{
            "docId": doc_id,
            "filePath": fp,
            "unsaved": not bool(fp),
            "title": doc_title,
            "projectPath": proj_path,
            "projectName": proj_name,
            "active": True,
            "updatedAtMs": now_ms,
            "activeAtMs": active_at_ms,
        }]
        extra_state = {
            "docId": doc_id,
            "projectPath": proj_path,
            "projectName": proj_name,
            "docs": docs,
            "activeDocId": doc_id,
            "activeAtMs": active_at_ms,
        }
        if fp:
            core.report_engineering_status("blender", fp, extra_state)
        else:
            core.report_unsaved_engineering_status("blender", title, proj_path, proj_name, doc_id, extra=extra_state)
        _STATUS_REPORTED = True
        _STATUS_LAST_PATH = fp
        _STATUS_LAST_SIG = sig
        _STATUS_LAST_TS = now
    except Exception:
        pass


def _status_heartbeat_tick():
    if not _STATUS_TIMER_RUNNING:
        return None
    try:
        if (not _SAVE_BUSY) and (not _RENDER_BUSY) and (not _SAVE_EXECUTING) and (not _RENDER_EXECUTING) and (_EDIT_DIALOG_BASE is None):
            # 心跳顺带比对配置签名：桌面端切换项目根目录后自动重建列表并重映射当前工程
            _refresh_if_config_changed(getattr(bpy, "context", None), allow_busy=False)
    except Exception:
        pass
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
_APPLIED_CONFIG_SIG = None
_LAST_PROJECTS_ROOT = None
_MANUAL_PROJECT_PATH = ""


def _norm_path_key(path):
    return os.path.normpath(path).lower() if path else ""


def _config_signature_now():
    try:
        return core.current_config_signature()
    except Exception:
        return ""


def _refresh_if_config_changed(context=None, allow_busy=False):
    """比对配置签名；桌面端切换项目根目录/改配置后自动刷新状态与重映射。"""
    global _APPLIED_CONFIG_SIG
    sig = _config_signature_now()
    if _APPLIED_CONFIG_SIG is not None and sig == _APPLIED_CONFIG_SIG:
        return False
    if (not allow_busy) and (_SAVE_BUSY or _RENDER_BUSY or _SAVE_EXECUTING or _RENDER_EXECUTING):
        return False
    if context is None:
        context = getattr(bpy, "context", None)
    wm = getattr(context, "window_manager", None)
    if wm is None or not hasattr(wm, "pst_props"):
        # 拿不到窗口管理器时未执行任何同步：不推进配置签名，下一次心跳/动作会重试
        return False
    prev_fp = _LAST_SYNCED_FILEPATH
    cur_fp = bpy.data.filepath or ""
    doc_switched = bool(prev_fp is not None and prev_fp != cur_fp)
    # 配置变化刷新：保留备注框里尚未保存的编辑；未改动的备注从新根项目重新载入。
    # 只有真正的文档切换才重置编辑框（重新读取新文档备注）。
    ok = sync_all_state(context, force_reset_fields=False, reload_note=False, applied_sig=sig)
    if not ok:
        return False
    try:
        refresh_current_doc_note(context, preserve_edit=not doc_switched)
    except Exception:
        pass
    return True


def _ensure_config_fresh(context=None):
    try:
        return _refresh_if_config_changed(context, allow_busy=True)
    except Exception:
        return False


def _doc_rel_path(proj_path, cur_fp=None):
    """当前文档相对项目的 relPath：按物理文档所属项目（旧根）为基准，避免重映射后写成绝对路径。"""
    fp = cur_fp if cur_fp is not None else (bpy.data.filepath or "")
    if not fp:
        return ""
    physical = core.find_project_from_filepath(fp)
    if physical:
        return core.get_rel_path_in_project(physical, fp)
    if proj_path and proj_path != "__NONE__":
        return core.get_rel_path_in_project(proj_path, fp)
    return fp.replace("/", "\\")


def _now_stamp():
    return time.strftime("%H:%M:%S")


def _assign_name_fields(props, scene=None, render=None, scene_edited=None, render_edited=None):
    """程序写入工程名/渲染名，避免 update 回调把手动编辑标记误置为 True。"""
    global _SETTING_NAME_FIELDS, _AUTO_SCENE_NAME, _AUTO_RENDER_CONTENT
    global _SCENE_NAME_EDITED, _RENDER_CONTENT_EDITED
    _SETTING_NAME_FIELDS = True
    try:
        if scene is not None:
            props.scene_name = scene
            _AUTO_SCENE_NAME = scene
        if render is not None:
            props.render_content = render
            _AUTO_RENDER_CONTENT = render
    finally:
        _SETTING_NAME_FIELDS = False
    if scene_edited is not None:
        _SCENE_NAME_EDITED = bool(scene_edited)
    if render_edited is not None:
        _RENDER_CONTENT_EDITED = bool(render_edited)


def _detect_name_edits(props):
    global _SCENE_NAME_EDITED, _RENDER_CONTENT_EDITED
    if (props.scene_name or "") != _AUTO_SCENE_NAME:
        _SCENE_NAME_EDITED = True
    if (props.render_content or "") != _AUTO_RENDER_CONTENT:
        _RENDER_CONTENT_EDITED = True


def _on_scene_name_changed(self, context):
    global _SCENE_NAME_EDITED
    if not _SETTING_NAME_FIELDS:
        _SCENE_NAME_EDITED = True


def _on_render_content_changed(self, context):
    global _RENDER_CONTENT_EDITED
    if not _SETTING_NAME_FIELDS:
        _RENDER_CONTENT_EDITED = True


def _clear_feedback(props):
    try:
        props.feedback_kind = ""
        props.feedback_text = ""
        props.feedback_detail = ""
    except Exception:
        pass


def _set_feedback(props, kind, text, detail=""):
    try:
        props.feedback_kind = kind or ""
        props.feedback_text = text or ""
        props.feedback_detail = detail or ""
    except Exception:
        pass


def _parse_current_names(cur_fp, proj_path=None):
    scene_name = "主场景"
    if cur_fp:
        draft_parsed = False
        # 相对路径按物理文档所属项目根解析（根目录切换重映射后旧根草稿文件名仍能正确识别）
        rel_proj = core.find_project_from_filepath(cur_fp) or proj_path
        if rel_proj:
            try:
                rel = core.get_rel_path_in_project(rel_proj, cur_fp).replace("/", "\\")
                if _DRAFT_FOLDER_NAME and _DRAFT_FOLDER_NAME in rel:
                    base = os.path.splitext(os.path.basename(cur_fp))[0]
                    m = re.match(r"^(.+)_\d{8}_\d{2,3}$", base)
                    if m:
                        scene_name = m.group(1)
                        draft_parsed = True
                    else:
                        sp = core.parse_simple_name(base)
                        if sp:
                            scene_name = sp["content"]
                            draft_parsed = True
                        elif base:
                            scene_name = base
                            draft_parsed = True
            except Exception:
                draft_parsed = False
        if not draft_parsed:
            scene_name = core.parse_scene_from_filepath(cur_fp)
    render_name = scene_name if scene_name != "主场景" else "场景渲染"
    return scene_name, render_name


def _current_doc_badge_info(context=None, props=None):
    """当前打开工程与版本信息（供面板顶部醒目提示；只读，不修改状态）。"""
    cur_fp = bpy.data.filepath or ""
    physical = core.find_project_from_filepath(cur_fp) if cur_fp else None
    if not cur_fp:
        proj_name = "未选定项目"
        if props is not None:
            try:
                p = _get_active_project(props)
                if p:
                    proj_name = p.get("name") or proj_name
            except Exception:
                pass
        return {
            "state": "unsaved",
            "headline": "当前工程：⚠ 未保存（新工程）",
            "project": proj_name,
            "file": "尚未保存，保存后归入所选项目",
            "version": "未保存",
        }
    fn = os.path.basename(cur_fp)
    if not physical:
        return {
            "state": "external",
            "headline": "当前工程：⚠ 不属于受管项目",
            "project": "未识别项目",
            "file": fn + "（不在任何受管项目内）",
            "version": "不受管",
        }
    cfg = core.load_global_config()
    det_obj = core.resolve_project_detection(cfg, physical)
    detected = det_obj["path"] if det_obj else physical
    remapped = bool(det_obj and det_obj.get("remapped"))
    rel = core.get_rel_path_in_project(physical or detected, cur_fp)
    ver = core.parse_version_label(fn, rel, _DRAFT_FOLDER_NAME)
    proj_name = os.path.basename(os.path.normpath(detected))
    if remapped:
        proj_name += "（已按当前根目录匹配）"
    return {
        "state": "saved",
        "headline": "当前工程：已保存 · " + ver,
        "project": proj_name,
        "file": fn,
        "version": ver,
    }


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
    global _MANUAL_PROJECT_PATH, _PROJECT_SOURCE_LABEL
    if _IN_SYNC:
        return
    proj_path = self.project_path
    if proj_path and proj_path != "__NONE__":
        # 记录用户手动选择项目：后续配置变化刷新保留/按根切换重映射它，不静默回退到自动识别项目
        _MANUAL_PROJECT_PATH = proj_path
        _PROJECT_SOURCE_LABEL = "来源：手动所选项目（仅当前 Blender 面板切换，不影响其他软件）"
        try:
            cfg = core.load_global_config()
            det_obj = core.resolve_project_detection(cfg, core.find_project_from_filepath(bpy.data.filepath or ""))
            detected = det_obj["path"] if det_obj else ""
            if detected and _norm_path_key(detected) == _norm_path_key(proj_path):
                _PROJECT_SOURCE_LABEL = (
                    "来源：本工程所属项目（已按当前根目录匹配）"
                    if det_obj.get("remapped")
                    else "来源：本工程所属项目（已自动识别）"
                )
        except Exception:
            pass
    else:
        _MANUAL_PROJECT_PATH = ""
        _PROJECT_SOURCE_LABEL = "来源：未选择项目"
    proj = _PROJECTS_BY_PATH.get(proj_path)
    if proj:
        self.file_prefix = proj.get("prefix") or os.path.basename(proj_path)
    # 真正切换到另一个项目：旧项目的手填工程名/渲染名不带到新项目，重新带入当前文档解析值
    scene_name, render_name = _parse_current_names(bpy.data.filepath or "", proj_path)
    _assign_name_fields(self, scene=scene_name, render=render_name, scene_edited=False, render_edited=False)
    refresh_current_doc_note(context)
    refresh_blend_file_list(context)
    try:
        _report_engineering_status(force=True)
    except Exception:
        pass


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


def _note_key_can_migrate(old_key, new_key, root_path=None):
    """未保存备注基线 key 是否可从 old 迁到 new：同项目同 rel，或旧项目在当前根下重映射到新项目同 rel。"""
    if old_key == new_key:
        return True
    if not old_key or not new_key or "|" not in old_key or "|" not in new_key:
        return False
    old_proj, old_rel = old_key.split("|", 1)
    new_proj, new_rel = new_key.split("|", 1)
    if not old_proj or not new_proj or not old_rel or old_rel != new_rel:
        return False
    if _norm_path_key(old_proj) == _norm_path_key(new_proj):
        return True
    root = root_path
    if root is None:
        root = _LAST_PROJECTS_ROOT or ""
        if not root:
            try:
                root = core.load_global_config().get("projectsRoot") or ""
            except Exception:
                root = ""
    mapped = core.find_project_in_root_matching(root, old_proj)
    return bool(mapped and _norm_path_key(mapped) == _norm_path_key(new_proj))


def _resolve_note_target_project_path(remembered_proj_path):
    """解析列表/弹窗记住的目标项目在当前配置下的有效路径；根切换时映射到新根，无匹配保留仍存在的外部旧项目。"""
    if not remembered_proj_path:
        return ""
    try:
        cfg = core.load_global_config()
        root = cfg.get("projectsRoot") or ""
        if root and not core.is_path_inside_dir(remembered_proj_path, root):
            mapped = core.find_project_in_root_matching(root, remembered_proj_path)
            if mapped and os.path.isdir(mapped):
                return os.path.normpath(mapped)
        if os.path.isdir(remembered_proj_path):
            return os.path.normpath(remembered_proj_path)
    except Exception:
        pass
    return ""


def _note_key_belongs_to_project(loaded_key, proj_path, root_path=None):
    """备注 key 是否属于目标项目（同项目或其根切换重映射后的新项目）；空 key 沿用旧行为视为可写。"""
    if not loaded_key:
        return True
    if "|" not in loaded_key or not proj_path:
        return False
    old_proj, _old_rel = loaded_key.split("|", 1)
    if not old_proj:
        return False
    if _norm_path_key(old_proj) == _norm_path_key(proj_path):
        return True
    root = root_path
    if root is None:
        root = _LAST_PROJECTS_ROOT or ""
        if not root:
            try:
                root = core.load_global_config().get("projectsRoot") or ""
            except Exception:
                root = ""
    mapped = core.find_project_in_root_matching(root, old_proj)
    return bool(mapped and _norm_path_key(mapped) == _norm_path_key(proj_path))


def refresh_current_doc_note(context, preserve_edit=False):
    global _LOADED_NOTE, _LOADED_STAR, _LOADED_KEY, _PENDING_OVERWRITE
    wm = getattr(context, "window_manager", None)
    if wm is None or not hasattr(wm, "pst_props"):
        return
    props = wm.pst_props
    proj_path = props.project_path
    cur_fp = bpy.data.filepath or ""
    ui_dirty = False
    if preserve_edit:
        try:
            ui_star = _normalize_star("" if props.cur_star == "NONE" else props.cur_star)
            ui_note = (props.cur_note or "").strip()
            ui_dirty = (ui_star != _normalize_star(_LOADED_STAR)) or (ui_note != (_LOADED_NOTE or "").strip())
        except Exception:
            ui_dirty = False
    if preserve_edit and ui_dirty:
        rel = _doc_rel_path(proj_path, cur_fp) if (proj_path and proj_path != "__NONE__" and cur_fp) else ""
        target_key = _note_action_key(proj_path, rel) if cur_fp else ""
        if preserve_edit and ui_dirty:
            # 配置变化刷新：保留未保存的备注/星标输入；仅当同一项目或物理文档项目根切换重映射时迁移基线 key
            if _LOADED_KEY and target_key and _note_key_can_migrate(_LOADED_KEY, target_key):
                _LOADED_KEY = target_key
            return
    _PENDING_OVERWRITE = None
    if not proj_path or proj_path == "__NONE__":
        props.cur_star = "NONE"
        props.cur_note = ""
        _LOADED_NOTE = ""
        _LOADED_STAR = ""
        _LOADED_KEY = ""
        return
    rel = _doc_rel_path(proj_path, cur_fp) if cur_fp else ""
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


def sync_all_state(context, force_reset_fields=True, reload_note=None, reset_manual=False, applied_sig=None):
    global _PROJECT_SOURCE_LABEL, _LAST_SYNCED_FILEPATH, _PROJECTS_BY_PATH, _PROJECT_ENUM_CACHE, _IN_SYNC, _DRAFT_FOLDER_NAME
    global _APPLIED_CONFIG_SIG, _LAST_PROJECTS_ROOT, _MANUAL_PROJECT_PATH
    wm = getattr(context, "window_manager", None)
    if wm is None or not hasattr(wm, "pst_props"):
        # 没有窗口管理器时未同步任何界面/状态：不推进配置签名，留给下一次心跳/动作重试
        return False
    sig_before = applied_sig if applied_sig is not None else _config_signature_now()
    props = wm.pst_props
    cur_fp = bpy.data.filepath or ""
    prev_fp = _LAST_SYNCED_FILEPATH
    fp_changed = prev_fp != cur_fp
    doc_switched = bool(fp_changed and prev_fp is not None)
    if reload_note is None:
        # RC26：动作前同步时若当前文件没变，不要把面板里尚未保存的备注/星标改动覆盖掉
        reload_note = bool(force_reset_fields) or fp_changed

    prev_root = _LAST_PROJECTS_ROOT
    prev_sel_path = props.project_path if props.project_path and props.project_path != "__NONE__" else ""
    prev_manual = _MANUAL_PROJECT_PATH or ""
    cfg, projects = _rebuild_projects_cache()
    root = cfg.get("projectsRoot") or ""
    root_changed = bool(prev_root) and _norm_path_key(prev_root) != _norm_path_key(root)
    try:
        rules = core.load_spec_rules()
        _DRAFT_FOLDER_NAME = (rules.get("scanRoots", {}) or {}).get("draftFolderName") or "00_测试草稿"
    except Exception:
        pass

    def ensure_cached(proj_path):
        if not proj_path:
            return ""
        norm_d = os.path.normpath(proj_path)
        found = _find_cached_project_key(norm_d)
        if found:
            return found
        det_name = os.path.basename(norm_d)
        det_meta = core.read_project_meta(norm_d) or {}
        det_entry = {
            "name": det_name,
            "path": norm_d,
            "prefix": det_meta.get("filePrefix") or core.default_prefix_from_folder(det_name),
        }
        _PROJECTS_BY_PATH[norm_d] = det_entry
        _PROJECT_ENUM_CACHE.append((norm_d, det_name, norm_d, len(_PROJECT_ENUM_CACHE)))
        return norm_d

    det_obj = core.resolve_project_detection(cfg, core.find_project_from_filepath(cur_fp))
    detected = det_obj["path"] if det_obj else ""
    detected_remapped = bool(det_obj and det_obj.get("remapped"))
    global_last = cfg.get("lastProjectPath", "")
    if global_last and not core.is_path_inside_dir(global_last, root):
        global_last = core.find_project_in_root_matching(root, global_last) or ""
    if global_last and not os.path.isdir(global_last):
        global_last = ""

    # 规则：用户手动选择的项目只在配置变化刷新且未真正换文档/显式刷新时保留；
    # 根目录未变保持原选择；根切换按 目录名->projectId->P编号 重映射到新根匹配项目，
    # 新根无匹配时保留原选中为外部项目并明确提示，绝不静默回退到自动识别项目。
    preserve_manual = bool(prev_manual and not (reset_manual or force_reset_fields or fp_changed))
    manual_mode = ""
    target_proj = ""
    if preserve_manual:
        manual_src = prev_manual
        if root_changed:
            remapped_manual = core.find_project_in_root_matching(root, manual_src)
            if remapped_manual:
                target_proj = remapped_manual
                manual_mode = "remapped"
            else:
                target_proj = manual_src
                manual_mode = "unmatched"
        else:
            target_proj = manual_src
            manual_mode = "kept"
        target_proj = ensure_cached(target_proj)
        _MANUAL_PROJECT_PATH = target_proj
        if detected and _norm_path_key(detected) == _norm_path_key(target_proj):
            _PROJECT_SOURCE_LABEL = (
                "来源：本工程所属项目（已按当前根目录匹配）"
                if detected_remapped
                else "来源：本工程所属项目（已自动识别）"
            )
        elif manual_mode == "remapped":
            _PROJECT_SOURCE_LABEL = "来源：手动所选项目（已按当前根目录匹配；新工程请核对）"
        elif manual_mode == "unmatched":
            _PROJECT_SOURCE_LABEL = "来源：手动所选项目（当前根目录未找到匹配，保留原项目；新工程请核对）"
        else:
            _PROJECT_SOURCE_LABEL = "来源：手动所选项目（仅当前 Blender 面板切换，不影响其他软件）"
    else:
        _MANUAL_PROJECT_PATH = ""
        if detected:
            _PROJECT_SOURCE_LABEL = (
                "来源：本工程所属项目（已按当前根目录匹配）"
                if detected_remapped
                else "来源：本工程所属项目（已自动识别）"
            )
            target_proj = detected
            # RC26：当前工程所属项目若不在管理根目录列表里（如工程被移到别处），补进缓存与下拉枚举
            target_proj = ensure_cached(target_proj)
        elif global_last:
            _PROJECT_SOURCE_LABEL = "来源：全局激活项目"
            target_proj = ensure_cached(global_last)
        elif root_changed and prev_sel_path:
            # 根目录确实切换且桌面端清空了 lastProjectPath：沿用切换前选中项目在新根下的同名/同编号对应项目
            remapped_sel = core.find_project_in_root_matching(root, prev_sel_path)
            if remapped_sel:
                target_proj = ensure_cached(remapped_sel)
                _PROJECT_SOURCE_LABEL = "来源：沿用原选中项目（已按当前根目录匹配，新工程请核对）"
        if not target_proj:
            if projects:
                _PROJECT_SOURCE_LABEL = "来源：默认列表首项（暂无全局激活）"
                target_proj = projects[0]["path"]
            else:
                _PROJECT_SOURCE_LABEL = "来源：未发现项目，请先用桌面助手创建/关联"

    project_changed = False
    if target_proj:
        norm_t = _norm_path_key(target_proj)
        for k in _PROJECTS_BY_PATH:
            if _norm_path_key(k) == norm_t:
                if props.project_path != k:
                    _IN_SYNC = True
                    try:
                        props.project_path = k
                    finally:
                        _IN_SYNC = False
                    project_changed = True
                break

    if force_reset_fields or fp_changed:
        _LAST_SYNCED_FILEPATH = cur_fp
        proj = _PROJECTS_BY_PATH.get(props.project_path)
        if proj:
            props.file_prefix = proj.get("prefix") or os.path.basename(proj["path"])
        props.author = cfg.get("defaultAuthor", "") or ""
        scene_name, render_name = _parse_current_names(cur_fp, detected or props.project_path)
        _assign_name_fields(props, scene=scene_name, render=render_name, scene_edited=False, render_edited=False)
        if doc_switched or force_reset_fields:
            _clear_feedback(props)
    else:
        _detect_name_edits(props)
        proj = _PROJECTS_BY_PATH.get(props.project_path)
        if proj and project_changed:
            props.file_prefix = proj.get("prefix") or os.path.basename(proj["path"])
        scene_name, render_name = _parse_current_names(cur_fp, detected or props.project_path)
        if not _SCENE_NAME_EDITED or not (props.scene_name or "").strip():
            _assign_name_fields(props, scene=scene_name, scene_edited=False)
        if not _RENDER_CONTENT_EDITED or not (props.render_content or "").strip():
            _assign_name_fields(props, render=render_name, render_edited=False)

    if reload_note:
        refresh_current_doc_note(context)
    refresh_blend_file_list(context)
    _LAST_PROJECTS_ROOT = root
    # 只记录本次实际应用到的配置签名（不重新读取当前磁盘签名，避免吞掉同步期间的新配置变化）
    _APPLIED_CONFIG_SIG = sig_before
    # 选中项目/文档路径可能已更新：刷新状态里的 projectPath/projectName/docId
    try:
        _report_engineering_status(force=True)
    except Exception:
        pass
    return True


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


def _normalize_scene_name(raw, props=None):
    """按实际落盘规则规范化工程名（非法字符替换为 _；空/全空白回退默认工程名）。"""
    default_c = "主场景"
    try:
        rule = core.get_naming_rule(core.load_spec_rules(), "CG_PROJ")
        if rule and rule.get("defaultContent"):
            default_c = rule["defaultContent"]
    except Exception:
        pass
    if core.get_current_naming_mode("engineering") == "simple":
        prefixes = []
        try:
            if props is not None:
                proj = _get_active_project(props)
                if proj:
                    prefixes = core.simple_prefixes_for_project(proj["path"], props.file_prefix or "")
                elif props.file_prefix:
                    prefixes = [props.file_prefix]
        except Exception:
            prefixes = []
        return core.simple_content_name(raw or "", prefixes, default_c)
    safe = core.sanitize_name(raw or "")
    if safe:
        return safe
    return default_c or "主场景"


def _normalize_render_name(raw, props=None):
    """按实际落盘规则规范化渲染名（与 core.compute_render_target 同一规则）。"""
    default_c = "场景渲染"
    try:
        rule = core.get_naming_rule(core.load_spec_rules(), "CG_RENDER_DIR")
        if rule and rule.get("defaultContent"):
            default_c = rule["defaultContent"]
    except Exception:
        pass
    if core.get_current_naming_mode("output") == "simple":
        prefixes = []
        try:
            if props is not None:
                proj = _get_active_project(props)
                if proj:
                    prefixes = core.simple_prefixes_for_project(proj["path"], props.file_prefix or "")
                elif props.file_prefix:
                    prefixes = [props.file_prefix]
        except Exception:
            prefixes = []
        return core.simple_content_name(raw or "", prefixes, default_c)
    safe = core.sanitize_name(raw or "")
    if safe:
        return safe
    return default_c or "场景渲染"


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
    scene_name: bpy.props.StringProperty(
        name="工程名",
        default="主场景",
        update=_on_scene_name_changed,
    )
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

    render_content: bpy.props.StringProperty(
        name="渲染内容名",
        default="场景渲染",
        update=_on_render_content_changed,
    )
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
    feedback_kind: bpy.props.StringProperty(default="")
    feedback_text: bpy.props.StringProperty(default="")
    feedback_detail: bpy.props.StringProperty(default="")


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
        # 刷新按钮：强制从磁盘重读当前工程备注/星标；显式刷新回到自动识别/默认全局优先级
        sync_all_state(context, force_reset_fields=False, reload_note=True, reset_manual=True)
        context.window_manager.pst_props.status_text = "已刷新项目与规范状态"
        return {"FINISHED"}


class PST_OT_SetGlobalProject(bpy.types.Operator):
    bl_idname = "pst.set_global_project"
    bl_label = "设为全局"
    bl_description = "将该设为全局激活项目，同步给桌面端、AE 与 C4D"

    def execute(self, context):
        _ensure_config_fresh(context)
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
        _ensure_config_fresh(context)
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
        _ensure_config_fresh(context)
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
    _confirm_recent = False
    _last_saved_name = ""

    def invoke(self, context, event):
        global _SAVE_BUSY
        props = context.window_manager.pst_props
        if _SAVE_BUSY or _RENDER_BUSY:
            _set_feedback(props, "info", "【保存工程】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板", "")
            self.report({"WARNING"}, "正在保存或写入渲染路径，请稍候再试")
            return {"CANCELLED"}
        _ensure_config_fresh(context)
        proj = _get_active_project(props)
        if not proj:
            _set_feedback(props, "error", "保存失败：未选择项目", "请先选择项目（或点击“桌面助手”新建项目）")
            self.report({"WARNING"}, "请先选择一个项目（或点击“桌面助手”新建项目）")
            return {"CANCELLED"}
        _detect_name_edits(props)
        scene_name = (props.scene_name or "").strip() or "主场景"
        self.save_name = scene_name
        self._proj_name = proj["name"]
        det_obj = core.resolve_project_detection(core.load_global_config(), core.find_project_from_filepath(bpy.data.filepath or ""))
        detected = det_obj["path"] if det_obj else ""
        self._in_proj = bool(detected and _norm_path_key(detected) == _norm_path_key(proj["path"]))
        # 防重复：同一文档短时间内再次保存，在确认弹窗顶部明确提醒并列出将生成的文件名
        self._confirm_recent = False
        self._last_saved_name = ""
        cur_key = _norm_path_key(bpy.data.filepath or "")
        last = _LAST_SAVE
        if last:
            # F5：仅当当前文档确有文件路径且与上次保存的目标一致才算同一文档；
            # 新未标题文档 filepath 为空，不能靠 was_unsaved 回退误报为同一文档。
            same_doc = bool(cur_key) and cur_key == last.get("doc_key")
            if same_doc:
                try:
                    elapsed = time.time() - float(last.get("time", 0))
                except Exception:
                    elapsed = 9999
                if 0 <= elapsed <= RECENT_SAVE_CONFIRM_SECONDS:
                    self._confirm_recent = True
                    self._last_saved_name = last.get("file_name", "")
        _SAVE_BUSY = True
        try:
            _set_feedback(props, "info", "【保存工程】请在弹出的命名窗口确认工程名与目录（确认后才会写入磁盘）", "")
            return context.window_manager.invoke_props_dialog(self, width=560)
        except Exception:
            _SAVE_BUSY = False
            raise

    def cancel(self, context):
        global _SAVE_BUSY
        _SAVE_BUSY = False
        try:
            props = context.window_manager.pst_props
            _set_feedback(props, "info", "【已取消】未保存工程", "")
        except Exception:
            pass

    def draw(self, context):
        layout = self.layout
        props = context.window_manager.pst_props
        if self._confirm_recent:
            box_dup = layout.box()
            try:
                box_dup.alert = True
            except Exception:
                pass
            box_dup.label(text="防重复提醒：刚才已保存过这个工程", icon="ERROR")
            box_dup.label(text=f"刚才已保存为：{self._last_saved_name}")
            predicted = _compute_save_target_named(props, self.save_name)
            if predicted:
                box_dup.label(text=f"再次保存会生成：{os.path.basename(predicted)}")
            box_dup.label(text="确定继续保存吗？点“取消”可避免生成多余版本。")
        if not self._in_proj:
            layout.label(text="提示：当前工程尚未保存（或不在所选项目目录内），保存后会归入该项目", icon="INFO")
        layout.prop(self, "save_name")
        target = _compute_save_target_named(props, self.save_name)
        if target:
            layout.label(text=f"文件名：{os.path.basename(target)}")
            layout.label(text=f"目录：{os.path.dirname(target)}")
            if os.path.exists(target):
                layout.label(text="警告：目标文件已存在，确认后将覆盖原文件！", icon="ERROR")
        if core.get_current_naming_mode("engineering") == "simple":
            layout.label(text="简洁命名：内容名_MMDD（同一天同一内容名自动递增 _2、_3…，不会覆盖已有文件）。")
        else:
            layout.label(text="版本号由保存类型自动计算，不需要写进工程名。")
        layout.label(text="日常小改请直接 Ctrl+S；确认按上述规范另存吗？")

    def execute(self, context):
        global _LAST_SYNCED_FILEPATH, _SAVE_BUSY, _SAVE_EXECUTING, _LAST_SAVE
        if _SAVE_EXECUTING:
            return {"CANCELLED"}
        _SAVE_EXECUTING = True
        _SAVE_BUSY = True
        props = context.window_manager.pst_props
        try:
            _ensure_config_fresh(context)
            proj = _get_active_project(props)
            _detect_name_edits(props)
            scene_name = _normalize_scene_name(self.save_name, props)
            old_fp = bpy.data.filepath or ""
            target = _compute_save_target_named(props, scene_name)
            if not proj or not target:
                _set_feedback(props, "error", "保存失败：无效的项目或目标路径", "")
                props.status_text = "保存失败：无效的项目或目标路径"
                self.report({"ERROR"}, "无效的项目或目标路径")
                return {"CANCELLED"}

            _assign_name_fields(props, scene=scene_name, scene_edited=True)
            det_obj = core.resolve_project_detection(core.load_global_config(), core.find_project_from_filepath(old_fp)) if old_fp else None
            detected_remapped = bool(
                det_obj
                and det_obj.get("remapped")
                and proj
                and _norm_path_key(det_obj.get("path")) == _norm_path_key(proj["path"])
            )
            old_rel = _doc_rel_path(proj["path"], old_fp) if old_fp else ""
            if old_fp:
                try:
                    _sync_current_note_before_action(props, proj["path"], old_rel, False)
                except Exception:
                    pass

            fn = os.path.basename(target)
            try:
                os.makedirs(os.path.dirname(target), exist_ok=True)
                bpy.ops.wm.save_as_mainfile(filepath=target)
                if not os.path.exists(target):
                    raise RuntimeError("保存后未找到目标文件")
            except Exception as exc:
                _set_feedback(props, "error", f"保存失败：{fn}", str(exc))
                props.status_text = f"保存失败：{fn}"
                self.report({"ERROR"}, f"保存失败：{fn}（{exc}）")
                return {"CANCELLED"}

            # 台账 2A：保存成功后追加 save 事件（source 取保存前的旧工程；失败不影响保存）
            try:
                src_proj = core.find_project_from_filepath(old_fp) if old_fp else None
                old_src = core.get_ledger_source_for_fullpath(src_proj or proj["path"], old_fp, "BL") if old_fp else None
                core.append_ledger_save_event(proj["path"], props.save_mode, old_src, target)
            except Exception:
                pass

            author_val = (props.author or "").strip()
            if author_val:
                cfg = core.load_global_config()
                if author_val != cfg.get("defaultAuthor", ""):
                    cfg["defaultAuthor"] = author_val
                    core.save_global_config(cfg)

            owner_ok = _note_key_belongs_to_project(_LOADED_KEY, proj["path"])
            if owner_ok:
                star_val = "" if props.cur_star == "NONE" else props.cur_star
                ui_note_raw = (props.cur_note or "").strip()
                loaded_note_trim = _LOADED_NOTE.strip()
                note_str = "" if ui_note_raw == loaded_note_trim else ui_note_raw
            else:
                # 面板未保存备注/星标归属其他项目（非当前保存项目及其根切换重映射）：绝不写入本项目
                star_val = ""
                ui_note_raw = ""
                loaded_note_trim = ""
                note_str = ""
            rel = core.get_rel_path_in_project(proj["path"], target)
            legacy_note = ""
            if owner_ok and old_rel and old_rel.lower() != rel.lower():
                try:
                    # 重映射工程保存进新根后：旧根相对路径的备注条目从新项目中移除，避免孤儿条目
                    if not os.path.exists(os.path.join(proj["path"], old_rel)):
                        _old_star, old_note = _read_disk_note_for_rel(proj["path"], old_rel)
                        legacy_note = old_note
                        core.upsert_project_note(proj["path"], old_rel, "BL", "", "")
                except Exception:
                    legacy_note = ""
            if owner_ok and not note_str and legacy_note and ui_note_raw == loaded_note_trim:
                note_str = legacy_note
            if owner_ok and star_val and old_rel and old_rel.lower() != rel.lower():
                core.clear_star_for_rel(proj["path"], old_rel)
            if owner_ok and star_val == "main":
                core.clear_main_except(proj["path"], rel)
            if owner_ok and (star_val or note_str):
                core.upsert_project_note(proj["path"], rel, "BL", star_val, note_str)

            # 保存后同步时按新路径重读列表，但不重置刚确认的工程名/渲染名
            _LAST_SYNCED_FILEPATH = bpy.data.filepath or ""
            try:
                _report_engineering_status(force=True)
            except Exception:
                pass
            sync_all_state(context, force_reset_fields=False)
            refresh_current_doc_note(context)
            props.status_text = f"已规范保存：{fn}"
            mode_labels = {
                "minor": "小版本 (+0.1)",
                "major": "正式版 (V+1)",
                "vf": "最终版 (VF)",
                "draft": "测试草稿",
            }
            mode_lbl = mode_labels.get(props.save_mode, props.save_mode)
            dir_label = core.format_dir_label(proj["path"], target, False)
            _set_feedback(
                props,
                "success",
                f"已保存工程：{fn}",
                f"{mode_lbl} · 目录：{dir_label or '（未知目录）'} · {_now_stamp()}",
            )
            _LAST_SAVE = {
                "doc_key": _norm_path_key(bpy.data.filepath or target),
                "time": time.time(),
                "file_name": fn,
                "path": target,
                "mode": props.save_mode,
            }
            self.report({"INFO"}, f"已规范保存：{target}")
            return {"FINISHED"}
        except Exception as exc:
            try:
                _set_feedback(props, "error", f"保存失败：{exc}", "")
                props.status_text = f"保存失败：{exc}"
            except Exception:
                pass
            try:
                self.report({"ERROR"}, f"保存失败：{exc}")
            except Exception:
                pass
            return {"CANCELLED"}
        finally:
            _SAVE_BUSY = False
            _SAVE_EXECUTING = False


class PST_OT_ApplyRenderPath(bpy.types.Operator):
    bl_idname = "pst.apply_render_path"
    bl_label = "写入渲染输出路径"
    bl_description = "按规范生成渲染序列目录并写入 Blender 渲染输出路径"

    render_name: bpy.props.StringProperty(
        name="渲染名",
        description="渲染序列里的内容名，目录和序号由工具自动生成",
    )

    def invoke(self, context, event):
        global _RENDER_BUSY
        props = context.window_manager.pst_props
        if _RENDER_BUSY or _SAVE_BUSY:
            _set_feedback(props, "info", "【输出】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板", "")
            self.report({"WARNING"}, "正在保存或写入渲染路径，请稍候再试")
            return {"CANCELLED"}
        _ensure_config_fresh(context)
        if not _get_active_project(props):
            _set_feedback(props, "error", "输出失败：未选择项目", "请先选择一个项目")
            self.report({"WARNING"}, "请先选择一个项目")
            return {"CANCELLED"}
        _detect_name_edits(props)
        self.render_name = (props.render_content or "").strip() or "场景渲染"
        _RENDER_BUSY = True
        try:
            _set_feedback(props, "info", "【输出命名】请在弹出的命名窗口确认渲染名（确认后才会写入渲染路径）", "")
            return context.window_manager.invoke_props_dialog(self, width=560)
        except Exception:
            _RENDER_BUSY = False
            raise

    def cancel(self, context):
        global _RENDER_BUSY
        _RENDER_BUSY = False
        try:
            props = context.window_manager.pst_props
            _set_feedback(props, "info", "【已取消】未写入渲染路径", "")
        except Exception:
            pass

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
        if core.get_current_naming_mode("output") == "simple":
            layout.label(text="简洁命名：内容名_MMDD（同一天同一内容名自动递增 _2、_3…，不覆盖已有目录）。")
        else:
            layout.label(text="日期、序号由工具自动生成，不需要写进渲染名。")

    def execute(self, context):
        global _RENDER_BUSY, _RENDER_EXECUTING
        if _RENDER_EXECUTING:
            return {"CANCELLED"}
        _RENDER_EXECUTING = True
        _RENDER_BUSY = True
        props = context.window_manager.pst_props
        try:
            _ensure_config_fresh(context)
            proj = _get_active_project(props)
            if not proj:
                _set_feedback(props, "error", "输出失败：未选择项目", "请先选择一个项目")
                self.report({"WARNING"}, "请先选择一个项目")
                return {"CANCELLED"}
            _detect_name_edits(props)
            if bpy.data.filepath:
                try:
                    _sync_current_note_before_action(
                        props, proj["path"], _doc_rel_path(proj["path"], bpy.data.filepath), False
                    )
                except Exception:
                    pass

            render_name = _normalize_render_name(self.render_name, props)
            _assign_name_fields(props, render=render_name, render_edited=True)
            target_dir, prefix = core.compute_render_target(proj["path"], render_name)
            if not target_dir or not prefix:
                _set_feedback(props, "error", "输出失败：无法生成渲染输出路径", "请检查项目设置或渲染名")
                props.status_text = "输出失败：无法生成渲染输出路径"
                self.report({"ERROR"}, "无法生成渲染输出路径")
                return {"CANCELLED"}

            final_name = os.path.basename(prefix) + "<帧号>"
            try:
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
            except Exception as exc:
                _set_feedback(props, "error", f"输出失败：{final_name}", str(exc))
                props.status_text = f"输出失败：{final_name}"
                self.report({"ERROR"}, f"写入渲染路径失败：{exc}")
                return {"CANCELLED"}

            # 台账 2A：渲染路径写入成功后追加 output pending（取不到当前工程来源则不写；失败不影响写入）
            try:
                cur_fp = bpy.data.filepath or ""
                src_proj = core.find_project_from_filepath(cur_fp) if cur_fp else None
                src = core.get_ledger_source_for_fullpath(src_proj or proj["path"], cur_fp, "BL") if cur_fp else None
                core.append_ledger_output_event(proj["path"], "blender_render", src, target_dir, prefix)
            except Exception:
                pass

            msg = f"已写入渲染路径：{prefix}"
            if updated_nodes > 0:
                msg += f"（并同步 {updated_nodes} 个合成器 File Output 节点）"
            props.status_text = f"已设置渲染：{os.path.basename(target_dir)}"
            dir_label = core.format_dir_label(proj["path"], target_dir, is_dir=True)
            detail = f"目录：{dir_label or '（未知目录）'} · {_now_stamp()}"
            if updated_nodes > 0:
                detail += f" · 已同步 {updated_nodes} 个合成器节点"
            _set_feedback(props, "success", f"已写入渲染路径：{final_name}", detail)
            self.report({"INFO"}, msg)
            return {"FINISHED"}
        except Exception as exc:
            try:
                _set_feedback(props, "error", f"输出失败：{exc}", "")
                props.status_text = f"输出失败：{exc}"
            except Exception:
                pass
            try:
                self.report({"ERROR"}, f"写入渲染路径失败：{exc}")
            except Exception:
                pass
            return {"CANCELLED"}
        finally:
            _RENDER_BUSY = False
            _RENDER_EXECUTING = False


class PST_OT_SaveCurrentNote(bpy.types.Operator):
    bl_idname = "pst.save_current_note"
    bl_label = "保存当前工程备忘"
    bl_description = "为当前打开的 .blend 文件保存星标与备忘（同步到 .project_notes.json 与 工程备忘.txt）"

    def execute(self, context):
        _ensure_config_fresh(context)
        props = context.window_manager.pst_props
        proj = _get_active_project(props)
        cur_fp = bpy.data.filepath or ""
        if not proj or not cur_fp:
            self.report({"WARNING"}, "请先保存当前 .blend 工程，再保存备忘")
            return {"CANCELLED"}
        rel = _doc_rel_path(proj["path"], cur_fp)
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
        _ensure_config_fresh(context)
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
        try:
            sync_all_state(context, force_reset_fields=True)
        except Exception:
            pass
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
        _ensure_config_fresh(context)
        props = context.window_manager.pst_props
        if not (0 <= props.file_index < len(props.file_items)):
            self.report({"WARNING"}, "请先在工程列表里选择一项")
            return {"CANCELLED"}
        item = props.file_items[props.file_index]
        proj = _get_active_project(props)
        rel = item.rel_path
        target_proj_path = proj["path"] if proj else ""
        # 打开编辑弹窗前先轻量重读一次，弹窗里直接显示磁盘最新内容
        disk_star, disk_note = _read_disk_note_for_rel(target_proj_path, rel) if target_proj_path else ("", (item.note or "").strip())
        item.star = disk_star
        item.note = disk_note
        self.star_val = disk_star if disk_star in ("main", "key", "test") else "NONE"
        self.note_text = disk_note
        # 记住弹窗打开时的目标行（项目路径+rel），确认时只写该目标，不改写当前文档或其他选中行
        _EDIT_DIALOG_BASE = {
            "key": _note_action_key(target_proj_path, rel) if target_proj_path else "",
            "proj_path": target_proj_path,
            "rel": rel,
            "file_name": item.file_name,
            "star": disk_star,
            "note": disk_note,
        }
        return context.window_manager.invoke_props_dialog(self, width=440)

    def cancel(self, context):
        global _EDIT_DIALOG_BASE
        _EDIT_DIALOG_BASE = None

    def draw(self, context):
        layout = self.layout
        props = context.window_manager.pst_props
        if 0 <= props.file_index < len(props.file_items):
            layout.label(text=props.file_items[props.file_index].file_name)
        layout.prop(self, "star_val")
        layout.prop(self, "note_text")

    def execute(self, context):
        global _EDIT_DIALOG_BASE
        _ensure_config_fresh(context)
        props = context.window_manager.pst_props
        base = _EDIT_DIALOG_BASE
        _EDIT_DIALOG_BASE = None
        if isinstance(base, dict):
            remembered_proj = base.get("proj_path", "")
            rel = base.get("rel", "")
            file_name = base.get("file_name", "") or os.path.basename(rel or "")
        else:
            proj0 = _get_active_project(props)
            if not proj0 or not (0 <= props.file_index < len(props.file_items)):
                return {"CANCELLED"}
            item0 = props.file_items[props.file_index]
            remembered_proj = proj0["path"]
            rel = item0.rel_path
            file_name = item0.file_name
            base = {
                "key": _note_action_key(remembered_proj, rel),
                "proj_path": remembered_proj,
                "rel": rel,
                "file_name": file_name,
                "star": item0.star,
                "note": item0.note,
            }
        resolved_proj = _resolve_note_target_project_path(remembered_proj)
        invalid_reason = ""
        if not resolved_proj or not rel:
            invalid_reason = "原目标项目已失效（可能已切换根目录且新根无对应项目）"
        elif not os.path.isfile(os.path.join(resolved_proj, rel)):
            invalid_reason = "原目标文件不存在（可能已切换根目录且新根无对应文件）"
        if invalid_reason:
            props.status_text = "原目标已失效，本次备注未保存；请重新选择目标"
            self.report({"WARNING"}, f"{invalid_reason}：{file_name}，本次备注未保存；请重新选择目标")
            try:
                refresh_current_doc_note(context, preserve_edit=True)
            except Exception:
                pass
            refresh_blend_file_list(context)
            return {"CANCELLED"}
        key = _note_action_key(resolved_proj, rel)
        disk_star, disk_note = _read_disk_note_for_rel(resolved_proj, rel)
        if base and (disk_star != base.get("star", "") or disk_note != base.get("note", "")):
            props.status_text = "别处已更新，本次未覆盖；请重新打开编辑载入最新内容"
            self.report({"WARNING"}, "这个工程的备注/标记刚在其他软件里更新过，本次未保存；请重新打开编辑")
            try:
                refresh_current_doc_note(context, preserve_edit=True)
            except Exception:
                pass
            refresh_blend_file_list(context)
            return {"CANCELLED"}
        st = "" if self.star_val == "NONE" else self.star_val
        core.upsert_project_note(resolved_proj, rel, "BL", st, self.note_text)
        try:
            refresh_current_doc_note(context, preserve_edit=True)
        except Exception:
            pass
        cur_proj = _get_active_project(props)
        cur_matches = bool(cur_proj and _norm_path_key(cur_proj.get("path", "")) == _norm_path_key(resolved_proj))
        refresh_blend_file_list(context, keep_rel=rel if cur_matches else "")
        props.status_text = f"已更新备注：{file_name}"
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

        # 0. 当前打开工程与版本提示 + 最近操作反馈（固定在面板顶部，不自动消失）
        info = _current_doc_badge_info(context, props)
        box_doc = layout.box()
        try:
            if info["state"] != "saved":
                box_doc.alert = True
        except Exception:
            pass
        box_doc.label(text=info["headline"], icon="CHECKMARK" if info["state"] == "saved" else "ERROR")
        box_doc.label(text="项目：" + info["project"])
        if info["state"] == "saved":
            box_doc.label(text="文件：" + info["file"])
        else:
            box_doc.label(text=info["file"])
        fb_text = props.feedback_text or ""
        if fb_text:
            kind = props.feedback_kind or "info"
            box_fb = layout.box()
            try:
                if kind in ("error", "warn"):
                    box_fb.alert = True
            except Exception:
                pass
            fb_icon = "CHECKMARK" if kind == "success" else ("ERROR" if kind == "error" else "INFO")
            box_fb.label(text=fb_text, icon=fb_icon)
            if props.feedback_detail:
                box_fb.label(text=props.feedback_detail)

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


def _native_handler_list(name):
    try:
        h = getattr(bpy.app.handlers, name, None)
        if isinstance(h, list):
            return h
        try:
            setattr(bpy.app.handlers, name, [])
            h = getattr(bpy.app.handlers, name, None)
            if isinstance(h, list):
                return h
        except Exception:
            pass
    except Exception:
        pass
    return None


def _native_resolve_output_path(raw, blend_fp=""):
    try:
        s = str(raw or "").strip()
        if not s:
            return ""
        if s.startswith("//"):
            base = os.path.dirname(os.path.normpath(str(blend_fp or ""))) if blend_fp else ""
            if base:
                s = os.path.join(base, s[2:])
        try:
            ab = bpy.path.abspath(s)
            if ab:
                s = str(ab)
        except Exception:
            pass
        return os.path.normpath(s) if s else ""
    except Exception:
        return ""


def _native_format_ext(scene):
    """输出格式对应扩展名；视频按 scene.render.ffmpeg.format 映射，未知格式返回空串（绝不默认 .png 猜测）。"""
    mapping = {
        "PNG": ".png", "JPEG": ".jpg", "JPG": ".jpg", "OPEN_EXR": ".exr",
        "OPEN_EXR_MULTILAYER": ".exr", "TIFF": ".tif", "TARGA": ".tga",
        "BMP": ".bmp", "WEBP": ".webp", "AVIF": ".avif",
    }
    video_mapping = {
        "MPEG4": ".mp4", "MPEG1": ".mpg", "MPEG2": ".mpeg", "AVI": ".avi",
        "QUICKTIME": ".mov", "DV": ".dv", "OGG": ".ogv", "MKV": ".mkv",
        "WEBM": ".webm", "FLV": ".flv",
    }
    try:
        r = getattr(scene, "render", None)
        iset = getattr(r, "image_settings", None)
        fmt = str(getattr(iset, "file_format", "") or "").upper()
        if fmt.startswith("FFMPEG") or fmt.startswith("AVI_"):
            ff = getattr(r, "ffmpeg", None)
            ffmt = str(getattr(ff, "format", "") or "").upper()
            if ffmt in video_mapping:
                return video_mapping[ffmt]
            if fmt in ("AVI_JPEG", "AVI_RAW"):
                return ".avi"
            return ""
        if fmt in mapping:
            return mapping[fmt]
        return ""
    except Exception:
        return ""


def _native_scene_frame_path(scene, frame, blend_fp=""):
    try:
        r = getattr(scene, "render", None)
        fn = getattr(r, "frame_path", None)
        if callable(fn):
            try:
                p = fn(frame=int(frame))
            except Exception:
                p = fn()
            if p:
                return _native_resolve_output_path(str(p), blend_fp)
    except Exception:
        pass
    return ""


def _native_template_from_path(path):
    try:
        s = str(path or "")
        if not s:
            return None
        d = os.path.dirname(s)
        base = os.path.basename(s)
        if not base:
            return None
        m = re.search(r"(#+)", base)
        if m:
            return {"dir": d or ".", "prefix": base[:m.start()], "suffix": base[m.end():]}
        m2 = re.search(r"%0?(\d*)d", base)
        if m2:
            return {"dir": d or ".", "prefix": base[:m2.start()], "suffix": base[m2.end():]}
    except Exception:
        pass
    return None


def _native_capture_render_context(scene):
    try:
        fp = ""
        try:
            fp = str(getattr(bpy.data, "filepath", "") or "")
        except Exception:
            fp = ""
        proj_path, proj_name = _get_status_project_info()
        source = None
        try:
            if proj_path and fp:
                source = core.get_ledger_source_for_fullpath(proj_path, fp, "BL")
        except Exception:
            source = None
        raw_fp = ""
        try:
            r = getattr(scene, "render", None)
            raw_fp = getattr(r, "filepath", "") or ""
        except Exception:
            raw_fp = ""
        return {
            "startedAt": time.time(),
            "projectPath": str(proj_path or ""),
            "projectName": str(proj_name or ""),
            "filePath": fp,
            "source": source,
            "filepath": _native_resolve_output_path(raw_fp, fp),
            "docId": _get_status_doc_id(fp),
            "unsaved": not bool(fp),
        }
    except Exception:
        return None


def _native_produced_sig(p):
    try:
        if not isinstance(p, dict):
            return ""
        kind = p.get("kind")
        external = p.get("external") is True
        if kind == "file":
            if external:
                base = "extfile|" + str(p.get("absPath", "")).lower()
            else:
                base = "file|" + str(p.get("relPath", "")).lower()
        elif kind == "sequence":
            if external:
                base = "extseq|" + str(p.get("absDir", "")).lower() + "|" + str(p.get("prefix", "")).lower()
            else:
                base = "seq|" + str(p.get("dir", "")).lower() + "|" + str(p.get("prefix", "")).lower()
        else:
            return ""
        try:
            mt = int(round(float(p.get("mtimeMs") or 0)))
        except Exception:
            mt = 0
        try:
            sz = int(p.get("size") or 0)
        except Exception:
            sz = 0
        try:
            fc = int(p.get("frameCount") or 0)
        except Exception:
            fc = 0
        return "%s|%d|%d|%d|%s" % (base, mt, sz, fc, str(p.get("first", "") or ""))
    except Exception:
        return ""


def _native_read_ledger_sigs(proj_path):
    sigs = set()
    try:
        if not proj_path:
            return sigs
        lp = os.path.join(proj_path, ".project_ledger.ndjson")
        if not os.path.isfile(lp):
            return sigs
        with open(lp, "r", encoding="utf-8-sig", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    ev = json.loads(line)
                except Exception:
                    continue
                if not isinstance(ev, dict) or ev.get("type") != "output":
                    continue
                sig = _native_produced_sig(ev.get("produced"))
                if sig:
                    sigs.add(sig)
    except Exception:
        pass
    return sigs


def _native_scan_sequence(dir_path, prefix, suffix, min_mtime_ms):
    try:
        if not dir_path or not prefix or not os.path.isdir(dir_path):
            return None
        pre_l = str(prefix).lower()
        suf = str(suffix or "")
        suf_l = suf.lower()
        hits = []
        for name in os.listdir(dir_path):
            if not name:
                continue
            nl = name.lower()
            if not nl.startswith(pre_l):
                continue
            full = os.path.join(dir_path, name)
            try:
                if not os.path.isfile(full):
                    continue
            except Exception:
                continue
            rest = name[len(prefix):]
            if suf_l:
                if len(rest) <= len(suf) or not rest.lower().endswith(suf_l):
                    continue
                mid = rest[:len(rest) - len(suf)]
                if not mid.isdigit():
                    continue
                digits = mid
            else:
                stem, ext = os.path.splitext(rest)
                if stem.isdigit():
                    digits = stem
                elif rest.isdigit():
                    digits = rest
                else:
                    continue
            try:
                st = os.stat(full)
                mt = int(round(st.st_mtime * 1000))
                sz = int(st.st_size)
            except Exception:
                continue
            if mt < min_mtime_ms:
                continue
            hits.append({"name": name, "num": int(digits), "size": sz, "mtimeMs": mt})
        if not hits:
            return None
        hits.sort(key=lambda h: (h["num"], h["name"].lower()))
        total = 0
        max_mt = 0
        exts = set()
        for h in hits:
            total += h["size"]
            if h["mtimeMs"] > max_mt:
                max_mt = h["mtimeMs"]
            e = os.path.splitext(h["name"])[1].lstrip(".").lower()
            if re.match(r"^[a-z0-9]{1,12}$", e or ""):
                exts.add(e)
        ext = ""
        if len(exts) == 1:
            ext = next(iter(exts))
        return {
            "frameCount": len(hits),
            "size": total,
            "mtimeMs": max_mt,
            "ext": ext,
            "first": hits[0]["name"],
            "last": hits[-1]["name"],
        }
    except Exception:
        return None


def _native_build_outputs(scene, state, min_mtime_ms, fresh):
    """根据 render_init 捕获的路径与当前 scene 输出设置，枚举实际存在且新鲜的产出。"""
    produced_list = []
    root = str(state.get("projectPath") or "")
    if not root:
        return produced_list
    fp = str(state.get("filepath") or "")
    blend_fp = str(state.get("filePath") or "")
    if not fp:
        return produced_list
    now_ms = int(time.time() * 1000)
    ext_fmt = _native_format_ext(scene)

    def add_seq(dir_path, prefix, suffix):
        info = _native_scan_sequence(dir_path, prefix, suffix, min_mtime_ms)
        if not info:
            return False
        prod = core.build_native_sequence_produced(
            root, dir_path, prefix,
            ext=info.get("ext") or (suffix.lstrip(".") if suffix else ext_fmt.lstrip(".")),
            frame_count=info.get("frameCount", 0), size=info.get("size", 0),
            first=info.get("first", ""), last=info.get("last", ""),
            mtime_ms=info.get("mtimeMs", 0),
        )
        if prod:
            produced_list.append(prod)
            return True
        return False

    def add_file(path, require_fresh=True):
        try:
            if not path or not os.path.isfile(path):
                return False
            st = os.stat(path)
            mt = int(round(st.st_mtime * 1000))
            if require_fresh and mt < min_mtime_ms:
                return False
            prod = core.build_native_file_produced(root, path, size=int(st.st_size), mtime_ms=mt)
            if prod:
                produced_list.append(prod)
                return True
        except Exception:
            pass
        return False

    # 1) 显式模板（# / %04d）
    tpl = _native_template_from_path(fp)
    if tpl:
        if tpl.get("prefix") and add_seq(tpl["dir"], tpl["prefix"], tpl.get("suffix", "")):
            return produced_list
        if not fresh:
            prod = core.build_native_file_produced(root, fp, size=0, mtime_ms=now_ms)
            if prod:
                produced_list.append(prod)
        return produced_list

    # 2) 现成单文件（Render Image / 已落盘路径）
    if os.path.isfile(fp):
        if add_file(fp, require_fresh=True):
            return produced_list
        return produced_list

    # 3) Blender frame_path 推断（动画路径解析 / 单帧解析）
    frame_candidates = []
    try:
        fs = int(getattr(scene, "frame_start", 1))
        fc = int(getattr(scene, "frame_current", fs))
        for fr in (fc, fs):
            p = _native_scene_frame_path(scene, fr, blend_fp)
            if p and p not in frame_candidates:
                frame_candidates.append(p)
    except Exception:
        pass
    for cand in frame_candidates:
        if os.path.isfile(cand):
            base = os.path.basename(cand)
            m = re.match(r"^(.*?)(\d+)(\D*)$", base)
            if m and m.group(1):
                if add_seq(os.path.dirname(cand) or ".", m.group(1), m.group(3)):
                    return produced_list
            if add_file(cand, require_fresh=True):
                return produced_list

    # 4) 无扩展前缀路径（插件设置的渲染序列前缀如 .../动画_1201_）或动画帧路径推断
    #    未知/无法映射的输出格式（如 FFMPEG 视频未识别）不按 .png 猜测扫描
    d = os.path.dirname(fp)
    base = os.path.basename(fp)
    if base and "." not in base:
        if ext_fmt:
            if add_seq(d or ".", base, ext_fmt):
                return produced_list
            if add_seq(d or ".", base, ""):
                return produced_list
    for cand in frame_candidates:
        if not os.path.isfile(cand):
            continue
        basec = os.path.basename(cand)
        m = re.match(r"^(.*?)(\d+)(\D*)$", basec)
        if m and m.group(1) and add_seq(os.path.dirname(cand) or ".", m.group(1), m.group(3)):
            return produced_list

    # 5) 没有任何实际产出：已观察 RENDERING->DONE 保留缺失路径；fresh DONE 视为旧队列项不登记
    #    未知/无法映射输出格式（ext_fmt 为空）显式跳过，不伪造缺失登记
    if not fresh and ext_fmt:
        prod = core.build_native_file_produced(root, fp, size=0, mtime_ms=now_ms)
        if prod:
            produced_list.append(prod)
    return produced_list


def _native_process_render_complete(scene, state):
    try:
        if not isinstance(state, dict) or not scene:
            return
        root = str(state.get("projectPath") or "")
        if not root:
            return
        fresh = state.get("freshDone") is True
        try:
            started_ms = int(round(float(state.get("startedAt") or time.time()) * 1000))
        except Exception:
            started_ms = int(time.time() * 1000)
        if fresh:
            started_ms = int(time.time() * 1000) - 30000
        min_mt = started_ms - _NATIVE_RENDER_TOLERANCE_MS
        produced_list = _native_build_outputs(scene, state, min_mt, fresh)
        if not produced_list:
            return
        sigs = _native_read_ledger_sigs(root)
        for prod in produced_list:
            sig = _native_produced_sig(prod)
            if not sig or sig in sigs:
                continue
            sigs.add(sig)
            core.append_ledger_native_output_event(root, "blender", "blender_render", state.get("source"), prod)
    except Exception:
        pass


@persistent
def _on_render_init(scene):
    global _NATIVE_RENDER_STATE, _NATIVE_RENDER_LAST_CANCEL_AT
    _NATIVE_RENDER_LAST_CANCEL_AT = 0.0
    try:
        _NATIVE_RENDER_STATE = _native_capture_render_context(scene)
    except Exception:
        _NATIVE_RENDER_STATE = None


@persistent
def _on_render_complete(scene):
    global _NATIVE_RENDER_STATE
    state = _NATIVE_RENDER_STATE
    _NATIVE_RENDER_STATE = None
    try:
        if state is None:
            # 刚被取消/失败的渲染即使收到迟到 complete 也不登记
            try:
                if _NATIVE_RENDER_LAST_CANCEL_AT > 0 and (time.time() - _NATIVE_RENDER_LAST_CANCEL_AT) < 30.0:
                    return
            except Exception:
                pass
            # 未经过 render_init（插件中途加载/脚本渲染）：按完成时刻回溯 30 秒新鲜度，仅登记刚生成的产出
            state = _native_capture_render_context(scene)
            if isinstance(state, dict):
                state["freshDone"] = True
                state["startedAt"] = time.time() - 30.0
        if isinstance(state, dict):
            _native_process_render_complete(scene, state)
    except Exception:
        pass


@persistent
def _on_render_cancel(scene):
    global _NATIVE_RENDER_STATE, _NATIVE_RENDER_LAST_CANCEL_AT
    # 取消/失败：清空本次上下文并记录取消时刻，不登记为产出
    _NATIVE_RENDER_STATE = None
    try:
        _NATIVE_RENDER_LAST_CANCEL_AT = time.time()
    except Exception:
        _NATIVE_RENDER_LAST_CANCEL_AT = 0.0


@persistent
def _on_load_post(dummy):
    try:
        # 新打开/新建文档：重置未保存 docId，避免沿用上一个文档的身份
        _reset_status_doc_identity()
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
    for hn, hfn in (("render_init", _on_render_init), ("render_complete", _on_render_complete), ("render_cancel", _on_render_cancel)):
        hl = _native_handler_list(hn)
        if hl is not None and hfn not in hl:
            hl.append(hfn)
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
    global _STATUS_TIMER_RUNNING, _STATUS_REPORTED, _STATUS_LAST_PATH, _STATUS_LAST_SIG, _STATUS_LAST_TS
    global _APPLIED_CONFIG_SIG, _LAST_PROJECTS_ROOT, _MANUAL_PROJECT_PATH, _NATIVE_RENDER_STATE, _NATIVE_RENDER_LAST_CANCEL_AT
    _STATUS_TIMER_RUNNING = False
    _NATIVE_RENDER_STATE = None
    _NATIVE_RENDER_LAST_CANCEL_AT = 0.0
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
    for hn, hfn in (("render_init", _on_render_init), ("render_complete", _on_render_complete), ("render_cancel", _on_render_cancel)):
        hl = _native_handler_list(hn)
        if hl is not None and hfn in hl:
            hl.remove(hfn)
    try:
        core.clear_engineering_status("blender")
    except Exception:
        pass
    _STATUS_REPORTED = False
    _STATUS_LAST_PATH = None
    _STATUS_LAST_SIG = None
    _STATUS_LAST_TS = 0.0
    _reset_status_doc_identity()
    _APPLIED_CONFIG_SIG = None
    _LAST_PROJECTS_ROOT = None
    _MANUAL_PROJECT_PATH = ""
    if hasattr(bpy.types.WindowManager, "pst_props"):
        del bpy.types.WindowManager.pst_props
    for cls in reversed(_CLASSES):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    register()
