# -*- coding: utf-8 -*-
"""
c4d_spec_core.py - Shared Cinema 4D (2023-2026) helper for ProjectSpecTool
"""
import datetime
import json
import os
import re
import subprocess
import time
import c4d

RECENT_SAVE_CONFIRM_SECONDS = 60

def _is_valid_tool_root(path):
    if not path or not os.path.isdir(path):
        return False
    return (
        os.path.isfile(os.path.join(path, "ProjectSpecTool.ps1"))
        or os.path.isfile(os.path.join(path, "config.json"))
        or os.path.isfile(os.path.join(path, "config.example.json"))
    )


def _read_root_marker(path):
    if not path or not os.path.isfile(path):
        return ""
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            val = f.read().strip()
        return val if _is_valid_tool_root(val) else ""
    except Exception:
        return ""


def get_tool_root():
    env_root = os.environ.get("PROJECT_SPEC_TOOL_ROOT", "").strip()
    if _is_valid_tool_root(env_root):
        return os.path.normpath(env_root)

    here = os.path.dirname(os.path.abspath(__file__))
    parent_root = os.path.dirname(here)
    if _is_valid_tool_root(parent_root):
        return os.path.normpath(parent_root)

    sidecar = _read_root_marker(os.path.join(here, "tool_root.txt"))
    if sidecar:
        return os.path.normpath(sidecar)

    local_app = os.environ.get("LOCALAPPDATA", "").strip()
    if local_app:
        marker = _read_root_marker(os.path.join(local_app, "ProjectSpecTool", "tool_root.txt"))
        if marker:
            return os.path.normpath(marker)

    return ""


def get_v3_config_path():
    appdata = os.environ.get("APPDATA", "").strip()
    if not appdata:
        return ""
    return os.path.join(appdata, "项目规范助手", "config.json")


def get_global_cfg_path():
    # RC26：优先读写 v3 桌面端配置（%APPDATA%\项目规范助手\config.json），
    # 与桌面端切换当前项目共用同一份配置；未装/未运行过 v3 时回退旧版工具目录 config.json。
    v3_path = get_v3_config_path()
    if v3_path and os.path.isfile(v3_path):
        return v3_path
    root = get_tool_root()
    return os.path.join(root, "config.json") if root else ""


def _read_json_dict(path):
    if not path or not os.path.isfile(path):
        return None
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def load_global_config():
    cfg_path = get_global_cfg_path()
    data = _read_json_dict(cfg_path)
    if data is None:
        # RC26：选中的 v3 配置损坏/为空（非 JSON 对象）时回退旧版工具目录配置
        v3_path = get_v3_config_path()
        if v3_path and cfg_path == v3_path:
            root = get_tool_root()
            if root:
                data = _read_json_dict(os.path.join(root, "config.json"))
    if data is None:
        data = {}
    if not isinstance(data.get("projectsRoot"), str) or not data.get("projectsRoot"):
        data["projectsRoot"] = r"D:\Project\2026"
    if not isinstance(data.get("defaultAuthor"), str):
        data["defaultAuthor"] = ""
    if not isinstance(data.get("lastProjectPath"), str):
        data["lastProjectPath"] = ""
    if not isinstance(data.get("defaultResolution"), str) or not data.get("defaultResolution"):
        data["defaultResolution"] = "1080p"
    data["namingModeEngineering"] = "standard" if data.get("namingModeEngineering") == "standard" else "simple"
    data["namingModeOutput"] = "standard" if data.get("namingModeOutput") == "standard" else "simple"
    return data


# ------------------------------------------------------------------
# 当前打开工程上报（供桌面端悬浮球速记面板识别「当前打开」）
# 新协议每实例一个文件：current_engineering_<host>.<instanceId>.json（避免同宿主多实例互相覆盖），
# 同时写旧固定名 current_engineering_<host>.json 兼容镜像（带 instanceId，旧桌面端可读）；
# 写到与配置相同的目录（优先 %APPDATA%\项目规范助手，v3 未装时回退旧工具目录）。
# ------------------------------------------------------------------
STATUS_HEARTBEAT_SEC = 8.0
_STATUS_REPORTED = False
_STATUS_LAST_PATH = None
_STATUS_LAST_SIG = None
_STATUS_LAST_TS = 0.0
# 未保存新工程识别：同一未保存文档保持 docId，保存成功后沿用同一 docId 供桌面端迁移待迁移备注
_STATUS_DOC_ID = ""
_STATUS_DOC_SEQ = 0
_STATUS_DOC_KEY = None
_STATUS_PROJECT_PROVIDER = None
# 多开文档：非激活文档的稳定 docId（按文档 key 缓存）与最近激活时间
_STATUS_DOC_IDS = {}
_STATUS_DOC_ACTIVE_AT = {}
# 本进程实例标识 / 当前活动文档 key（activeAtMs 仅在真正切换活动文档或首次激活时更新）
_STATUS_INSTANCE_IDS = {}
_STATUS_LAST_ACTIVE_KEY = None


def get_status_dir():
    cfg_path = get_global_cfg_path()
    return os.path.dirname(cfg_path) if cfg_path else ""


def get_status_file_path(host):
    """旧固定名状态文件路径（兼容旧桌面端/旧插件读取）。"""
    d = get_status_dir()
    if not d:
        return ""
    return os.path.join(d, "current_engineering_%s.json" % host)


def get_status_instance_id(host):
    key = str(host or "")
    inst = _STATUS_INSTANCE_IDS.get(key)
    if not inst:
        inst = "%s-%d-%x" % (key, os.getpid(), int(time.time() * 1000) & 0xffffffff)
        _STATUS_INSTANCE_IDS[key] = inst
    return inst


def get_status_instance_file_path(host):
    """当前宿主实例独立状态文件路径：current_engineering_<host>.<instanceId>.json。"""
    d = get_status_dir()
    if not d:
        return ""
    return os.path.join(d, "current_engineering_%s.%s.json" % (host, get_status_instance_id(host)))


def _write_status_with_mirror(host, payload):
    payload = dict(payload)
    payload["instanceId"] = get_status_instance_id(host)
    ok_instance = _write_status_payload(get_status_instance_file_path(host), payload)
    ok_legacy = _write_status_payload(get_status_file_path(host), payload)
    return bool(ok_instance or ok_legacy)


def _status_file_instance_owner(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            obj = json.load(f)
        if isinstance(obj, dict):
            return str(obj.get("instanceId") or "")
    except Exception:
        pass
    return ""


def _clear_own_status_files(host):
    """只清理本实例文件；旧固定名镜像仅当其中 instanceId 属于本实例时才删除。"""
    own_path = get_status_instance_file_path(host)
    try:
        if own_path and os.path.isfile(own_path):
            os.remove(own_path)
    except Exception:
        pass
    legacy_path = get_status_file_path(host)
    try:
        if legacy_path and os.path.isfile(legacy_path):
            if _status_file_instance_owner(legacy_path) == get_status_instance_id(host):
                os.remove(legacy_path)
    except Exception:
        pass


def set_status_project_provider(provider):
    """面板设置当前选中项目提供者，供状态上报写入 projectPath/projectName。"""
    global _STATUS_PROJECT_PROVIDER
    _STATUS_PROJECT_PROVIDER = provider if callable(provider) else None


def get_status_project_info():
    try:
        if callable(_STATUS_PROJECT_PROVIDER):
            info = _STATUS_PROJECT_PROVIDER()
            if isinstance(info, dict) and info.get("path"):
                return {"path": str(info.get("path") or ""), "name": str(info.get("name") or "")}
    except Exception:
        pass
    return {"path": "", "name": ""}


def _new_status_doc_id(host):
    global _STATUS_DOC_SEQ
    _STATUS_DOC_SEQ += 1
    return "%s-%x-%d" % (host, int(time.time() * 1000), _STATUS_DOC_SEQ)


def _reset_status_doc_identity():
    global _STATUS_DOC_ID, _STATUS_DOC_KEY, _STATUS_LAST_ACTIVE_KEY
    _STATUS_DOC_ID = ""
    _STATUS_DOC_KEY = None
    _STATUS_LAST_ACTIVE_KEY = None
    try:
        _STATUS_DOC_IDS.clear()
        _STATUS_DOC_ACTIVE_AT.clear()
    except Exception:
        pass


def get_status_doc_id(host, doc_key):
    """doc_key: 已保存文档为 file:<规范化路径>，未保存文档为 unsaved:<文档名>。
    未保存 -> 保存成功沿用同一 docId；已保存 -> 其他文档或已保存 -> 未保存重新生成。"""
    global _STATUS_DOC_ID, _STATUS_DOC_KEY
    key = str(doc_key or "")
    is_saved = key.startswith("file:")
    if not _STATUS_DOC_ID:
        _STATUS_DOC_ID = _new_status_doc_id(host)
    if _STATUS_DOC_KEY is None:
        _STATUS_DOC_KEY = key
    elif _STATUS_DOC_KEY != key:
        if not (is_saved and str(_STATUS_DOC_KEY).startswith("unsaved:")):
            _STATUS_DOC_ID = _new_status_doc_id(host)
        _STATUS_DOC_KEY = key
    return _STATUS_DOC_ID


def _write_status_payload(path, payload):
    tmp_path = path + ".tmp.%d" % os.getpid()
    try:
        folder = os.path.dirname(path)
        if folder:
            os.makedirs(folder, exist_ok=True)
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        os.replace(tmp_path, path)
        return True
    except Exception:
        try:
            if os.path.isfile(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass
        return False


def _get_active_doc_id(host, doc_key):
    """激活文档 docId：已知多开文档复用缓存；未保存 -> 保存沿用旧 docId（沿用原语义）。"""
    global _STATUS_DOC_ID, _STATUS_DOC_KEY
    cached = _STATUS_DOC_IDS.get(doc_key)
    if cached:
        _STATUS_DOC_ID = cached
        _STATUS_DOC_KEY = doc_key
        return cached
    prev_key = _STATUS_DOC_KEY
    prev_id = _STATUS_DOC_ID
    doc_id = get_status_doc_id(host, doc_key)
    if prev_key and prev_key != doc_key and doc_id == prev_id:
        _STATUS_DOC_IDS[prev_key] = doc_id
    _STATUS_DOC_IDS[doc_key] = doc_id
    return doc_id


def _status_doc_fields(doc):
    """返回 (filePath, title, doc_key, valid)；非真实文档对象（测试桩占位）返回 valid=False。"""
    try:
        dp = doc.GetDocumentPath()
        dn = doc.GetDocumentName()
    except Exception:
        return "", "", "", False
    if not isinstance(dp, str) and not isinstance(dn, str):
        return "", "", "", False
    dp = str(dp or "")
    dn = str(dn or "")
    low = dn.lower()
    fp = ""
    if dp and dn and not low.startswith("untitled") and not dn.startswith("未标题"):
        fp = os.path.join(dp, dn)
    title = dn or "无标题项目"
    doc_key = ("file:" + os.path.normpath(fp).lower()) if fp else ("unsaved:" + title.lower())
    return fp, title, doc_key, True


def _open_document_list():
    """安全枚举当前 C4D 进程打开的全部文档；老宿主/测试桩无 GetFirstDocument 时返回空表。"""
    out = []
    try:
        docs_mod = getattr(c4d, "documents", None)
        get_first = getattr(docs_mod, "GetFirstDocument", None)
        if not callable(get_first):
            return out
        cur = get_first()
        seen = set()
        steps = 0
        while cur is not None and steps < 64:
            steps += 1
            ident = id(cur)
            if ident in seen:
                break
            seen.add(ident)
            out.append(cur)
            get_next = getattr(cur, "GetNext", None)
            if not callable(get_next):
                get_next = getattr(cur, "GetNextDocument", None)
            nxt = get_next() if callable(get_next) else None
            if nxt is None or nxt is cur:
                break
            cur = nxt
    except Exception:
        pass
    return out


def _build_status_docs(host, active_doc, active_fp, active_title, active_key, active_id,
                       project_path, project_name, now_ms):
    """构造 docs 数组（按枚举顺序，当前激活文档 active:true），各文档独立 docId 稳定上报。
    activeAtMs 只在活动文档真正切换（active_key 变化）或首次激活时更新；心跳仅刷新 updatedAtMs。"""
    global _STATUS_LAST_ACTIVE_KEY
    docs = []
    seen_keys = set()
    active_added = False
    active_at_map = _STATUS_DOC_ACTIVE_AT
    if _STATUS_LAST_ACTIVE_KEY != active_key or active_key not in active_at_map:
        active_at_map[active_key] = now_ms
        _STATUS_LAST_ACTIVE_KEY = active_key
    active_at_ms = active_at_map.get(active_key, now_ms)
    for cur in _open_document_list():
        fp, title, key, valid = _status_doc_fields(cur)
        if not valid:
            break
        if key in seen_keys:
            continue
        seen_keys.add(key)
        is_active = (cur is active_doc) or (not active_added and key == active_key)
        if is_active:
            active_added = True
            did = active_id
            _STATUS_DOC_IDS[key] = did
            pp, pn = project_path, project_name
        else:
            did = _STATUS_DOC_IDS.get(key)
            if not did:
                did = _new_status_doc_id(host)
                _STATUS_DOC_IDS[key] = did
            pp, pn = "", ""
        docs.append({
            "docId": did,
            "filePath": fp,
            "unsaved": not bool(fp),
            "title": title,
            "projectPath": pp,
            "projectName": pn,
            "active": bool(is_active),
            "updatedAtMs": now_ms,
            "activeAtMs": active_at_ms if is_active else active_at_map.get(key, 0),
        })
    if not active_added:
        docs.insert(0, {
            "docId": active_id,
            "filePath": active_fp,
            "unsaved": not bool(active_fp),
            "title": active_title,
            "projectPath": project_path,
            "projectName": project_name,
            "active": True,
            "updatedAtMs": now_ms,
            "activeAtMs": active_at_ms,
        })
        _STATUS_DOC_IDS[active_key] = active_id
    return docs


def report_unsaved_engineering_status(host, title="", project_path="", project_name="", doc_id="", extra=None):
    """写未保存新工程状态：filePath 为空、unsaved:true，保留 host/title/projectPath/projectName/docId。"""
    path = get_status_file_path(host)
    if not path:
        return False
    now = datetime.datetime.now()
    payload = {
        "host": host,
        "filePath": "",
        "unsaved": True,
        "title": title or "无标题项目",
        "projectPath": project_path or "",
        "projectName": project_name or "",
        "docId": doc_id or "",
        "updatedAt": now.strftime("%Y-%m-%d %H:%M:%S"),
        "updatedAtMs": int(time.time() * 1000),
    }
    if isinstance(extra, dict):
        if extra.get("docs") is not None:
            payload["docs"] = extra.get("docs")
        if extra.get("activeDocId") is not None:
            payload["activeDocId"] = extra.get("activeDocId")
        if extra.get("activeAtMs") is not None:
            payload["activeAtMs"] = extra.get("activeAtMs")
    return _write_status_with_mirror(host, payload)


def report_engineering_status(host, file_path, extra=None):
    """写/清当前宿主打开工程状态。
    file_path 为空且未传 unsaved 扩展信息时视为无文档，删除状态文件；
    extra 可带 docId/projectPath/projectName；unsaved:true 时写未保存新工程状态。"""
    path = get_status_file_path(host)
    if not path:
        return False
    extra = extra if isinstance(extra, dict) else {}
    if extra.get("unsaved"):
        return report_unsaved_engineering_status(
            host,
            extra.get("title", ""),
            extra.get("projectPath", ""),
            extra.get("projectName", ""),
            extra.get("docId", ""),
            extra=extra,
        )
    try:
        if not file_path:
            _clear_own_status_files(host)
            return True
        now = datetime.datetime.now()
        payload = {
            "host": host,
            "filePath": file_path,
            "unsaved": False,
            "projectPath": extra.get("projectPath", "") or "",
            "projectName": extra.get("projectName", "") or "",
            "docId": extra.get("docId", "") or "",
            "updatedAt": now.strftime("%Y-%m-%d %H:%M:%S"),
            "updatedAtMs": int(time.time() * 1000),
        }
        if extra.get("docs") is not None:
            payload["docs"] = extra.get("docs")
        if extra.get("activeDocId") is not None:
            payload["activeDocId"] = extra.get("activeDocId")
        if extra.get("activeAtMs") is not None:
            payload["activeAtMs"] = extra.get("activeAtMs")
        return _write_status_with_mirror(host, payload)
    except Exception:
        return False


def clear_engineering_status(host):
    global _STATUS_REPORTED, _STATUS_LAST_PATH, _STATUS_LAST_SIG, _STATUS_LAST_TS
    _STATUS_REPORTED = False
    _STATUS_LAST_PATH = None
    _STATUS_LAST_SIG = None
    _STATUS_LAST_TS = 0.0
    _reset_status_doc_identity()
    return report_engineering_status(host, "")


def report_current_engineering_from_doc(doc=None, force=False):
    """按当前激活 C4D 文档上报（未保存写 unsaved 状态；无文档清除）；带心跳缓存避免每次消息都写盘。"""
    global _STATUS_REPORTED, _STATUS_LAST_PATH, _STATUS_LAST_SIG, _STATUS_LAST_TS
    try:
        if doc is None:
            doc = c4d.documents.GetActiveDocument()
        if doc is None:
            now = time.time()
            sig = ""
            if (not force) and _STATUS_REPORTED and _STATUS_LAST_SIG == sig and (now - _STATUS_LAST_TS) < STATUS_HEARTBEAT_SEC:
                return
            report_engineering_status("c4d", "")
            _reset_status_doc_identity()
            _STATUS_REPORTED = True
            _STATUS_LAST_PATH = ""
            _STATUS_LAST_SIG = sig
            _STATUS_LAST_TS = now
            return
        fp, title, doc_key, _valid = _status_doc_fields(doc)
        doc_id = _get_active_doc_id("c4d", doc_key)
        pinfo = get_status_project_info()
        proj_path = pinfo.get("path", "") or ""
        proj_name = pinfo.get("name", "") or ""
        # 打开文档集合变化（多开打开/关闭/切换）时立即重写，心跳仅按 8s 间隔刷新时间戳
        open_keys = []
        for od in _open_document_list():
            _ofp, _otitle, _okey, _ovalid = _status_doc_fields(od)
            if not _ovalid:
                break
            if _okey not in open_keys:
                open_keys.append(_okey)
        open_keys.sort()
        docs_sig = ",".join(open_keys)
        sig = "|".join([doc_id, doc_key, proj_path.lower(), proj_name, ("" if fp else title), docs_sig])
        now = time.time()
        if (not force) and _STATUS_REPORTED and _STATUS_LAST_SIG == sig and (now - _STATUS_LAST_TS) < STATUS_HEARTBEAT_SEC:
            return
        now_ms = int(now * 1000)
        docs = _build_status_docs("c4d", doc, fp, title, doc_key, doc_id, proj_path, proj_name, now_ms)
        active_at_ms = _STATUS_DOC_ACTIVE_AT.get(doc_key, now_ms)
        extra_state = {"docs": docs, "activeDocId": doc_id, "activeAtMs": active_at_ms}
        if fp:
            extra_state.update({"docId": doc_id, "projectPath": proj_path, "projectName": proj_name})
            report_engineering_status("c4d", fp, extra_state)
        else:
            report_unsaved_engineering_status("c4d", title, proj_path, proj_name, doc_id, extra=extra_state)
        _STATUS_REPORTED = True
        _STATUS_LAST_PATH = fp
        _STATUS_LAST_SIG = sig
        _STATUS_LAST_TS = now
    except Exception:
        pass


def current_config_signature():
    """当前全局配置签名：路径 + 原文；心跳/动作前比对，桌面端改配置后无需重启宿主。"""
    cfg_path = get_global_cfg_path()
    if not cfg_path:
        return ""
    raw = ""
    try:
        if os.path.isfile(cfg_path):
            with open(cfg_path, "r", encoding="utf-8-sig", errors="replace") as f:
                raw = f.read()
    except Exception:
        raw = ""
    return cfg_path + "\n" + raw


def save_global_config(cfg):
    cfg_path = get_global_cfg_path()
    if not cfg_path:
        raise RuntimeError("未定位到 ProjectSpecTool 工具目录，请先运行一次《项目规范助手.exe》或执行一键安装。")
    folder = os.path.dirname(cfg_path)
    if folder:
        os.makedirs(folder, exist_ok=True)
    tmp_path = cfg_path + ".tmp.%d" % os.getpid()
    try:
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, cfg_path)
    except Exception:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass
        raise

def get_default_rules():
    return {
        "scanRoots": {
            "CG": {"dir": "04_CG三维工程", "ext": ".c4d"},
            "draftFolderName": "00_测试草稿",
        },
        "namingRules": [
            {
                "key": "CG_PROJ",
                "dir": r"04_CG三维工程\01_三维源工程",
                "template": "{P}_CG_{O}_{V}_{A}",
                "draftDir": r"04_CG三维工程\01_三维源工程\00_测试草稿",
                "draftTemplate": "{O}_{D}_{SEQ}",
                "defaultContent": "主场景",
                "defaultExt": ".c4d",
            },
            {
                "key": "CG_RENDER_DIR",
                "dir": r"04_CG三维工程\04_渲染序列_RENDER\{D}_{O}_{SEQ}",
                "template": "{O}_{SEQ}_",
                "defaultContent": "场景渲染",
                "defaultExt": "",
            },
        ],
    }


def load_spec_rules():
    default = get_default_rules()
    root = get_tool_root()
    loaded = None
    if root:
        for fn in ("rules.json", "rules.default.json"):
            rp = os.path.join(root, fn)
            if os.path.isfile(rp):
                try:
                    with open(rp, "r", encoding="utf-8-sig") as f:
                        loaded = json.load(f)
                    break
                except Exception:
                    loaded = None
    if not isinstance(loaded, dict):
        return default
    if not isinstance(loaded.get("scanRoots"), dict):
        loaded["scanRoots"] = default["scanRoots"]
    if not isinstance(loaded["scanRoots"].get("CG"), dict):
        loaded["scanRoots"]["CG"] = default["scanRoots"]["CG"]
    if not loaded["scanRoots"].get("draftFolderName"):
        loaded["scanRoots"]["draftFolderName"] = default["scanRoots"]["draftFolderName"]
    if not isinstance(loaded.get("namingRules"), list):
        loaded["namingRules"] = default["namingRules"]
    return loaded


def get_naming_rule(rules, key):
    for r in rules.get("namingRules", []):
        if isinstance(r, dict) and r.get("key") == key:
            return r
    for r in get_default_rules()["namingRules"]:
        if r.get("key") == key:
            return r
    return None


def expand_spec_template(tpl, vars_dict):
    out = tpl or ""
    o_val = str(vars_dict.get("O") or "")
    out = out.replace("{_O}", f"_{o_val}" if o_val else "")
    for k in ("P", "O", "V", "D", "A", "R", "SEQ"):
        out = out.replace("{" + k + "}", str(vars_dict.get(k) or ""))
    return out


def get_version_prefix_from_template(tpl, vars_dict):
    if not tpl or "{V}" not in tpl:
        return ""
    before = tpl.split("{V}", 1)[0]
    return expand_spec_template(before, vars_dict)



def sanitize_name(s):
    return re.sub(r'[\\/:*?"<>|]', "_", (s or "").strip())


# ------------------------------------------------------------------
# 命名双模式：简洁（默认，内容名_MMDD[_序号]）/ 标准（沿用 rules.json 模板）
# ------------------------------------------------------------------
_SIMPLE_NAME_RE = re.compile(r"^(.*)_((?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?:_([1-9]\d*))?$")


def normalize_naming_mode(value):
    return "standard" if value == "standard" else "simple"


def get_current_naming_mode(kind="engineering"):
    key = "namingModeOutput" if kind == "output" else "namingModeEngineering"
    try:
        return normalize_naming_mode(load_global_config().get(key))
    except Exception:
        return "simple"


def get_today_mmdd(now=None):
    d = now or datetime.datetime.now()
    return d.strftime("%m%d")


def simple_sanitize_content(raw):
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", str(raw if raw is not None else ""))
    s = s.strip()
    s = re.sub(r"^[\s.]+|[\s.]+$", "", s)
    return s


def is_valid_simple_mmdd(mmdd):
    s = str(mmdd if mmdd is not None else "")
    if not re.match(r"^(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$", s):
        return False
    month = int(s[:2])
    day = int(s[2:4])
    days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return 1 <= day <= days[month - 1]


def parse_simple_name(stem):
    m = _SIMPLE_NAME_RE.match(str(stem if stem is not None else ""))
    if not m:
        return None
    if not is_valid_simple_mmdd(m.group(2)):
        return None
    content = m.group(1)
    if not content or not content.strip():
        return None
    return {
        "content": content,
        "mmdd": m.group(2),
        "seq": int(m.group(3)) if m.group(3) else 1,
        "bare": not bool(m.group(3)),
    }


def format_simple_stem(content, mmdd, seq):
    try:
        n = int(seq)
    except Exception:
        n = 1
    if n <= 1:
        n = 1
    return "%s_%s" % (content, mmdd) if n <= 1 else "%s_%s_%d" % (content, mmdd, n)


def format_simple_file_name(content, mmdd, seq, ext=""):
    return format_simple_stem(content, mmdd, seq) + (ext or "")


def _simple_strip_trailing(s):
    s = str(s or "")
    for _ in range(4):
        before = s
        s = re.sub(r"_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$", "", s, flags=re.IGNORECASE)
        s = re.sub(r"_\d{8}_\d{2,3}(?:_.*)?$", "", s)
        s = re.sub(r"[. ]+$", "", s)
        if s == before:
            break
    return s


def simple_prefix_list(prefixes):
    items = []
    if isinstance(prefixes, (list, tuple, set)):
        raw_list = list(prefixes)
    else:
        raw_list = [prefixes]
    seen = set()
    for raw in raw_list:
        s = simple_sanitize_content(raw)
        if not s:
            continue
        key = s.lower()
        if key in seen:
            continue
        seen.add(key)
        items.append(s)
    items.sort(key=lambda x: len(x), reverse=True)
    return items


def simple_content_name(raw, prefixes=None, fallback=""):
    s = simple_sanitize_content(raw)
    original = s
    if not s:
        return simple_sanitize_content(fallback)
    m = re.match(r"^.+?_(?:AE|CG|BL)_(.+)_(?:VF|V\d{2}(?:_\d{2})?)(?:_.*)?$", s, flags=re.IGNORECASE)
    if m and simple_sanitize_content(m.group(1)):
        s = simple_sanitize_content(m.group(1))
    m = re.match(r"^(.+)_\d{8}_\d{2,3}$", s)
    if m and simple_sanitize_content(m.group(1)):
        s = simple_sanitize_content(m.group(1))
    s = _simple_strip_trailing(s)
    m = re.match(r"^.+?_(?:AE|CG|BL)_(.+)$", s, flags=re.IGNORECASE)
    if m and simple_sanitize_content(m.group(1)):
        s = simple_sanitize_content(m.group(1))
    for p in simple_prefix_list(prefixes):
        guard = 0
        while guard < 3:
            guard += 1
            if len(s) >= len(p) + 1 and s[:len(p)].lower() == p.lower() and s[len(p)] == "_":
                s = simple_sanitize_content(s[len(p) + 1:])
            else:
                break
    s = _simple_strip_trailing(s)
    s = simple_sanitize_content(s)
    if s:
        return s
    fb = simple_sanitize_content(fallback)
    if fb:
        return fb
    return original


def simple_prefixes_for_project(proj_path, prefix=""):
    items = []
    if prefix:
        items.append(prefix)
    try:
        meta = read_project_meta(proj_path) or {}
        for k in ("filePrefix", "clientName", "projectName"):
            if meta.get(k):
                items.append(meta.get(k))
    except Exception:
        pass
    return simple_prefix_list(items)


def _simple_name_to_stem(name):
    s = str(name if name is not None else "")
    base = os.path.basename(s.replace("\\", "/"))
    dot = base.rfind(".")
    return base[:dot] if dot > 0 else base


def get_next_simple_seq_in_dir(target_dir, content, mmdd):
    max_seq = 0
    if target_dir and os.path.isdir(target_dir):
        try:
            names = os.listdir(target_dir)
        except Exception:
            names = []
        for fn in names:
            sp = parse_simple_name(_simple_name_to_stem(fn))
            if sp and sp["content"] == content and sp["mmdd"] == mmdd and sp["seq"] > max_seq:
                max_seq = sp["seq"]
    return max_seq + 1


def resolve_simple_target_in_dir(target_dir, content, mmdd, ext="", exclude_path=None):
    seq = get_next_simple_seq_in_dir(target_dir, content, mmdd)
    exclude = os.path.normpath(exclude_path).lower() if exclude_path else ""
    for _ in range(10000):
        stem = format_simple_stem(content, mmdd, seq)
        file_name = stem + (ext or "")
        full_path = os.path.join(target_dir, file_name)
        same_as_excluded = bool(exclude) and os.path.normpath(full_path).lower() == exclude
        if not same_as_excluded and not os.path.exists(full_path):
            return {"seq": seq, "stem": stem, "fileName": file_name, "fullPath": full_path}
        seq += 1
    stem = format_simple_stem(content, mmdd, seq)
    file_name = stem + (ext or "")
    return {"seq": seq, "stem": stem, "fileName": file_name, "fullPath": os.path.join(target_dir, file_name)}


def resolve_simple_dir_in_parent(parent_dir, content, mmdd):
    resolved = resolve_simple_target_in_dir(parent_dir, content, mmdd, "")
    return {
        "seq": resolved["seq"],
        "stem": resolved["stem"],
        "dirPath": resolved["fullPath"],
        "prefix": resolved["fullPath"] + os.sep,
    }


def _render_root_from_rule(proj_path, rule):
    dir_tpl = (rule.get("dir") if rule else r"04_CG三维工程\04_渲染序列_RENDER\{D}_{O}_{SEQ}") or r"04_CG三维工程\04_渲染序列_RENDER\{D}_{O}_{SEQ}"
    segs = dir_tpl.replace("/", os.sep).replace("\\", os.sep).strip(os.sep).split(os.sep)
    base_segs = []
    tokens = ("{D}", "{O}", "{SEQ}", "{P}", "{V}", "{A}", "{R}", "{_O}")
    for seg in segs:
        if any(tok in seg for tok in tokens):
            break
        base_segs.append(seg)
    if not base_segs:
        base_segs = ["04_CG三维工程", "04_渲染序列_RENDER"]
    return os.path.join(proj_path, *base_segs)


def build_simple_render_target(proj_path, raw_content, default_c=None, rule=None, prefix=""):
    content = simple_content_name(raw_content, simple_prefixes_for_project(proj_path, prefix), default_c or "场景渲染")
    render_root = _render_root_from_rule(proj_path, rule)
    info = resolve_simple_dir_in_parent(render_root, content, get_today_mmdd())
    ext = (rule.get("defaultExt") if rule else None) or ""
    target_dir = info["dirPath"]
    prefix_path = os.path.join(target_dir, info["stem"] + "_" + ext)
    return target_dir, prefix_path, content, info["stem"]


def default_prefix_from_folder(folder_name):
    m = re.match(r"^P\d+_\d+_([^_]+)_(.+)$", folder_name)
    if m:
        c = m.group(1)[:2] if len(m.group(1)) >= 4 else m.group(1)
        p = m.group(2)
        if p.startswith("企业") and len(p) > 2:
            p = p[2:]
        return c + p
    return folder_name


def read_project_meta(proj_path):
    meta_path = os.path.join(proj_path, ".project_spec.json")
    if os.path.exists(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8-sig") as f:
                return json.load(f)
        except Exception:
            pass
    name = os.path.basename(proj_path.rstrip("\\/"))
    return {
        "filePrefix": default_prefix_from_folder(name),
        "defaultAuthor": "",
    }


def is_project_root(path):
    if not path or not os.path.isdir(path):
        return False
    if os.path.exists(os.path.join(path, ".project_spec.json")):
        return True
    name = os.path.basename(path.rstrip("\\/"))
    # RC26：兼容 v3 新建但缺标识文件的项目目录（P044_20261214_客户_项目）
    return bool(re.match(r"^P\d+_\d{8}_", name))


def find_project_from_doc(doc):
    if not doc:
        return None
    cur = doc.GetDocumentPath()
    for _ in range(8):
        if not cur:
            break
        if is_project_root(cur):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    return None


def ensure_project_listed(projects, proj_path):
    """把当前工程所属项目并入列表（不在管理根目录里的项目也能选中）。返回是否新增。"""
    if not proj_path:
        return False
    norm = os.path.normpath(proj_path)
    key = norm.lower()
    for p in projects:
        if os.path.normpath(p.get("path", "")).lower() == key:
            return False
    name = os.path.basename(norm)
    meta = read_project_meta(norm) or {}
    projects.append({
        "name": name,
        "path": norm,
        "prefix": meta.get("filePrefix") or default_prefix_from_folder(name),
    })
    return True


def _norm_path_lower(path):
    return os.path.normpath(path).lower() if path else ""


def is_path_inside_dir(child_path, parent_dir):
    c = (child_path or "").strip()
    p = (parent_dir or "").strip()
    if not c or not p:
        return False
    try:
        c = os.path.normpath(c).rstrip("\\/").lower()
        p = os.path.normpath(p).rstrip("\\/").lower()
    except Exception:
        return False
    if not c or not p:
        return False
    return c == p or c.startswith(p + os.sep)


def extract_project_number_key(name):
    try:
        base = os.path.basename(str(name or "").rstrip("\\/"))
    except Exception:
        base = str(name or "")
    m = re.match(r"^(P\d+)(?:_|$)", base, flags=re.IGNORECASE)
    return m.group(1).upper() if m else ""


def scan_projects_under_root(root_path):
    """扫描当前项目根目录下受管项目（含特征文件或 P 编号目录），供列表与重映射共用。"""
    projects = []
    seen = set()

    def add_proj(path):
        if not path:
            return
        norm = os.path.normpath(path)
        key = norm.lower()
        if key in seen or not os.path.isdir(norm):
            return
        seen.add(key)
        meta = read_project_meta(norm) or {}
        projects.append({
            "name": os.path.basename(norm),
            "path": norm,
            "prefix": meta.get("filePrefix") or os.path.basename(norm),
            "projectId": str(meta.get("projectId") or ""),
        })

    root = root_path or r"D:\Project\2026"
    if os.path.isdir(root):
        try:
            entries = sorted(os.listdir(root), reverse=True)
        except Exception:
            entries = []
        for entry in entries:
            full = os.path.join(root, entry)
            if not os.path.isdir(full):
                continue
            has_meta = os.path.exists(os.path.join(full, ".project_spec.json"))
            if has_meta or re.match(r"^P\d+_", entry):
                add_proj(full)
            else:
                try:
                    for sub in sorted(os.listdir(full), reverse=True):
                        sfull = os.path.join(full, sub)
                        if os.path.isdir(sfull):
                            s_meta = os.path.exists(os.path.join(sfull, ".project_spec.json"))
                            if s_meta or re.match(r"^P\d+_", sub):
                                add_proj(sfull)
                except Exception:
                    pass
    return projects


def find_project_in_root_matching(root_path, src_proj_path):
    """在配置根目录下按 目录名 -> projectId -> P 编号 找与 src 对应的项目；无匹配返回空。"""
    try:
        if not root_path or not src_proj_path:
            return ""
        src_norm = os.path.normpath(src_proj_path)
        src_name = os.path.basename(src_norm).lower()
        if not src_name:
            return ""
        src_meta = read_project_meta(src_norm) or {}
        src_id = str(src_meta.get("projectId") or "").strip().upper()
        src_num = extract_project_number_key(src_name)
        candidates = scan_projects_under_root(root_path)
        for c in candidates:
            if os.path.basename(c.get("path", "")).lower() == src_name:
                return c["path"]
        if src_id:
            for c in candidates:
                if str(c.get("projectId") or "").strip().upper() == src_id:
                    return c["path"]
        if src_num:
            for c in candidates:
                if extract_project_number_key(c.get("name", "")) == src_num:
                    return c["path"]
    except Exception:
        pass
    return ""


def resolve_project_detection(cfg, physical_proj_path):
    """当前文档物理所属项目若在当前 projectsRoot 之外，尝试在新根按同名/同 ID/同 P 编号重映射。"""
    if not physical_proj_path:
        return None
    physical = os.path.normpath(physical_proj_path)
    root = ""
    try:
        root = os.path.normpath((cfg or {}).get("projectsRoot") or r"D:\Project\2026")
    except Exception:
        root = ""
    if not root or is_path_inside_dir(physical, root):
        return {"path": physical, "physicalPath": physical, "remapped": False}
    mapped = find_project_in_root_matching(root, physical)
    if mapped and _norm_path_lower(mapped) != _norm_path_lower(physical):
        return {"path": mapped, "physicalPath": physical, "remapped": True}
    return {"path": physical, "physicalPath": physical, "remapped": False}


def list_managed_projects(cfg=None):
    if cfg is None:
        cfg = load_global_config()
    projects = []
    seen = set()
    root = cfg.get("projectsRoot") or r"D:\Project\2026"

    # 只纳入当前配置根目录内的 lastProjectPath；根目录切换后的旧根残留不再进入列表
    last_path = cfg.get("lastProjectPath", "")
    if last_path and is_path_inside_dir(last_path, root):
        last_norm = os.path.normpath(last_path)
        if os.path.isdir(last_norm):
            meta = read_project_meta(last_norm) or {}
            projects.append({
                "name": os.path.basename(last_norm),
                "path": last_norm,
                "prefix": meta.get("filePrefix") or os.path.basename(last_norm),
            })
            seen.add(last_norm.lower())

    for item in scan_projects_under_root(root):
        key = item["path"].lower()
        if key in seen:
            continue
        seen.add(key)
        projects.append({
            "name": item["name"],
            "path": item["path"],
            "prefix": item["prefix"],
        })
    return projects


def parse_scene_from_doc(doc):
    if not doc:
        return "主场景"
    nm = doc.GetDocumentName() or ""
    low = nm.lower()
    if not nm or low.startswith("untitled") or nm.startswith("未标题"):
        return "主场景"
    base = re.sub(r"\.c4d$", "", nm, flags=re.IGNORECASE)
    m = re.match(r"^.+?_CG_(.+?)_(?:V\d+|VF)", base, flags=re.IGNORECASE)
    if m:
        return m.group(1)
    sp = parse_simple_name(base)
    if sp:
        return sp["content"]
    base = re.sub(r"_V\d+(_\d+)?.*$", "", base, flags=re.IGNORECASE)
    return base or "主场景"


def parse_version_label(file_name, rel_path="", draft_folder_name="00_测试草稿"):
    """当前工程版本/类型标签：V01_03 / V01 / VF / 测试草稿 / 已保存。"""
    if not file_name:
        return "未保存"
    rel_win = (rel_path or "").replace("/", "\\")
    if draft_folder_name and rel_win and draft_folder_name in rel_win:
        return "测试草稿"
    m = re.search(r"_V(\d{2})(?:_(\d{2}))?(?=[_.])", file_name, flags=re.IGNORECASE)
    if m:
        return "V%s%s" % (m.group(1), ("_" + m.group(2)) if m.group(2) else "")
    if re.search(r"[_\-]VF(?=[_.])", file_name, flags=re.IGNORECASE):
        return "VF"
    stem = re.sub(r"\.[^.]+$", "", file_name)
    if parse_simple_name(stem):
        return "简洁"
    return "已保存"


def format_dir_label(proj_path, target_path, is_dir=False):
    """相对项目根目录的文件夹名；不在项目内时退化为最后一级目录名。"""
    root = os.path.normpath(proj_path or "").rstrip("\\/")
    full = os.path.normpath(target_path or "")
    if root and full.lower().startswith(root.lower() + os.sep):
        rel = full[len(root) + 1:].replace("/", "\\")
        if is_dir:
            return rel or "项目根目录"
        idx = rel.rfind("\\")
        return rel[:idx] if idx >= 0 and rel[:idx] else "项目根目录"
    if is_dir:
        return os.path.basename(full.rstrip("\\/"))
    parent = os.path.dirname(full)
    return os.path.basename(parent) if parent else ""


def get_next_version_in_dir(target_dir, prefix_filter, mode):
    max_maj = 0
    max_min = 0
    if os.path.isdir(target_dir):
        for fn in os.listdir(target_dir):
            if not fn.lower().endswith(".c4d"):
                continue
            if prefix_filter and not fn.startswith(prefix_filter):
                continue
            m = re.search(r"_V(\d{2})(?:_(\d{2}))?(?:_|\.)", fn, flags=re.IGNORECASE)
            if m:
                maj = int(m.group(1))
                mn = int(m.group(2)) if m.group(2) else 0
                if maj > max_maj:
                    max_maj, max_min = maj, mn
                elif maj == max_maj and mn > max_min:
                    max_min = mn
    if max_maj == 0:
        return "V01_01" if mode == "minor" else "V01"
    if mode == "minor":
        return f"V{max_maj:02d}_{max_min + 1:02d}"
    return f"V{max_maj + 1:02d}"


def get_next_date_seq(target_dir, date_str):
    max_seq = 0
    if os.path.isdir(target_dir):
        pat_dir = re.compile(rf"^{re.escape(date_str)}_.*_(\d{{2,3}})$")
        pat_file = re.compile(rf"{re.escape(date_str)}_(\d{{2,3}})(?:_|$)")
        for fn in os.listdir(target_dir):
            base = os.path.splitext(fn)[0]
            m = pat_dir.match(base) or pat_file.search(base)
            if m:
                n = int(m.group(1))
                if n > max_seq:
                    max_seq = n
    return f"{max_seq + 1:02d}"


def _initial_project_target(cfg, detected):
    """弹窗初始选中项目：优先当前文档（已重映射），其次根目录内/映射后的 lastProjectPath。"""
    if detected:
        return detected
    root = cfg.get("projectsRoot") or r"D:\Project\2026"
    last_path = cfg.get("lastProjectPath", "")
    if last_path and not is_path_inside_dir(last_path, root):
        last_path = find_project_in_root_matching(root, last_path) or ""
    return last_path


class SaveCgDialog(c4d.gui.GeDialog):
    ID_PROJ = 1001
    ID_PREFIX = 1002
    ID_AUTHOR = 1003
    ID_SCENE = 1004
    ID_MODE = 1005
    ID_PREVIEW = 1006
    ID_BTN_SAVE = 1010
    ID_BTN_CANCEL = 1011

    MODE_MINOR = 0
    MODE_MAJOR = 1
    MODE_VF = 2
    MODE_DRAFT = 3

    def __init__(self, doc):
        super().__init__()
        self.doc = doc
        self.cfg = load_global_config()
        self.projects = list_managed_projects(self.cfg)
        det_obj = resolve_project_detection(self.cfg, find_project_from_doc(doc))
        self.detected = det_obj["path"] if det_obj else ""
        ensure_project_listed(self.projects, self.detected)

    def CreateLayout(self):
        self.SetTitle("规范保存 CG 工程")
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.GroupBorderSpace(10, 10, 10, 8)

        self.AddStaticText(0, c4d.BFH_LEFT, 90, 0, "所属项目：")
        self.AddComboBox(self.ID_PROJ, c4d.BFH_SCALEFIT, 280, 0)

        self.AddStaticText(0, c4d.BFH_LEFT, 90, 0, "文件前缀：")
        self.AddEditText(self.ID_PREFIX, c4d.BFH_SCALEFIT, 280, 0)

        self.AddStaticText(0, c4d.BFH_LEFT, 90, 0, "制作人署名：")
        self.AddEditText(self.ID_AUTHOR, c4d.BFH_SCALEFIT, 280, 0)

        self.AddStaticText(0, c4d.BFH_LEFT, 90, 0, "工程名(人话)：")
        self.AddEditText(self.ID_SCENE, c4d.BFH_SCALEFIT, 280, 0)

        self.AddStaticText(0, c4d.BFH_LEFT, 90, 0, "保存版本类型：")
        self.AddComboBox(self.ID_MODE, c4d.BFH_SCALEFIT, 280, 0)
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "")
        self.GroupBorderSpace(10, 0, 10, 8)
        self.AddStaticText(0, c4d.BFH_LEFT, 0, 0, "保存路径预览：")
        self.AddMultiLineEditText(self.ID_PREVIEW, c4d.BFH_SCALEFIT, 380, 48, c4d.DR_MULTILINE_READONLY)
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_RIGHT, 2, 0, "")
        self.GroupBorderSpace(10, 0, 10, 10)
        self.AddButton(self.ID_BTN_SAVE, c4d.BFH_RIGHT, 110, 22, "确认规范保存")
        self.AddButton(self.ID_BTN_CANCEL, c4d.BFH_RIGHT, 80, 22, "取消")
        self.GroupEnd()
        return True

    def InitValues(self):
        target = _initial_project_target(self.cfg, self.detected)
        sel_idx = 0
        for idx, p in enumerate(self.projects):
            self.AddChild(self.ID_PROJ, idx, p["name"])
            if target and os.path.normpath(p["path"]).lower() == os.path.normpath(target).lower():
                sel_idx = idx
        if self.projects:
            self.SetInt32(self.ID_PROJ, sel_idx)
            self.SetString(self.ID_PREFIX, self.projects[sel_idx]["prefix"])

        self.SetString(self.ID_AUTHOR, self.cfg.get("defaultAuthor", ""))
        self.SetString(self.ID_SCENE, parse_scene_from_doc(self.doc))

        self.AddChild(self.ID_MODE, self.MODE_MINOR, "存小版本 (+0.1，如 V01_01)")
        self.AddChild(self.ID_MODE, self.MODE_MAJOR, "存正式版 (V+1，如 V01 / V02)")
        self.AddChild(self.ID_MODE, self.MODE_VF, "存最终版 (VF)")
        self.AddChild(self.ID_MODE, self.MODE_DRAFT, "存测试草稿 (放入 00_测试草稿)")
        self.SetInt32(self.ID_MODE, self.MODE_MAJOR)

        self._update_preview()
        return True

    def _compute_target_path(self):
        if not self.projects:
            return None
        idx = self.GetInt32(self.ID_PROJ)
        if idx < 0 or idx >= len(self.projects):
            return None
        proj = self.projects[idx]
        prefix = sanitize_name(self.GetString(self.ID_PREFIX)) or "项目"
        author = sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名"
        scene = sanitize_name(self.GetString(self.ID_SCENE)) or "主场景"
        mode = self.GetInt32(self.ID_MODE)

        base_dir = os.path.join(proj["path"], "04_CG三维工程", "01_三维源工程")
        if get_current_naming_mode("engineering") == "simple":
            content = simple_content_name(scene, simple_prefixes_for_project(proj["path"], prefix), "主场景")
            target_dir = os.path.join(base_dir, "00_测试草稿") if mode == self.MODE_DRAFT else base_dir
            return resolve_simple_target_in_dir(target_dir, content, get_today_mmdd(), ".c4d")["fullPath"]

        if mode == self.MODE_DRAFT:
            draft_dir = os.path.join(base_dir, "00_测试草稿")
            today = datetime.datetime.now().strftime("%Y%m%d")
            seq = get_next_date_seq(draft_dir, today)
            return os.path.join(draft_dir, f"{scene}_{today}_{seq}.c4d")

        if mode == self.MODE_VF:
            ver = "VF"
        elif mode == self.MODE_MINOR:
            ver = get_next_version_in_dir(base_dir, f"{prefix}_CG_{scene}_", "minor")
        else:
            ver = get_next_version_in_dir(base_dir, f"{prefix}_CG_{scene}_", "major")
        return os.path.join(base_dir, f"{prefix}_CG_{scene}_{ver}_{author}.c4d")

    def _update_preview(self):
        path = self._compute_target_path()
        self.SetString(self.ID_PREVIEW, path or "未检测到项目，请先用桌面【项目规范助手】创建或关联项目。")

    def Command(self, id, msg):
        if id == self.ID_PROJ:
            idx = self.GetInt32(self.ID_PROJ)
            if 0 <= idx < len(self.projects):
                self.SetString(self.ID_PREFIX, self.projects[idx]["prefix"])
            self._update_preview()
        elif id in (self.ID_PREFIX, self.ID_AUTHOR, self.ID_SCENE, self.ID_MODE):
            self._update_preview()
        elif id == self.ID_BTN_CANCEL:
            self.Close()
        elif id == self.ID_BTN_SAVE:
            target = self._compute_target_path()
            if not target:
                c4d.gui.MessageDialog("未检测到项目，请先用桌面【项目规范助手】创建或关联项目。")
                return True
            if os.path.exists(target):
                if not c4d.gui.QuestionDialog(f"文件已存在，是否覆盖？\n{target}"):
                    return True
            os.makedirs(os.path.dirname(target), exist_ok=True)
            old_full_before_save = _ledger_doc_fullpath(self.doc)
            ok = c4d.documents.SaveDocument(self.doc, target, c4d.SAVEDOCUMENTFLAGS_0, c4d.FORMAT_C4DEXPORT)
            if ok:
                self.doc.SetDocumentPath(os.path.dirname(target))
                self.doc.SetDocumentName(os.path.basename(target))
                try:
                    idx_l = self.GetInt32(self.ID_PROJ)
                    proj_l = self.projects[idx_l] if 0 <= idx_l < len(self.projects) else None
                    proj_path_l = proj_l["path"] if proj_l else ""
                    if proj_path_l:
                        mode_map = {
                            self.MODE_MINOR: "minor",
                            self.MODE_MAJOR: "major",
                            self.MODE_VF: "vf",
                            self.MODE_DRAFT: "draft",
                        }
                        save_mode_l = mode_map.get(self.GetInt32(self.ID_MODE), "minor")
                        src_proj_l = find_project_from_doc(self.doc) or proj_path_l
                        src_l = _ledger_source_for_fullpath(src_proj_l, old_full_before_save, "C4D") if old_full_before_save else None
                        evt_l = _ledger_make_save_event(proj_path_l, save_mode_l, src_l, target)
                        if evt_l:
                            _ledger_append_events(proj_path_l, [evt_l])
                except Exception:
                    pass
                author_val = self.GetString(self.ID_AUTHOR).strip()
                if author_val and author_val != self.cfg.get("defaultAuthor", ""):
                    self.cfg = load_global_config()
                    self.cfg["defaultAuthor"] = author_val
                    save_global_config(self.cfg)
                c4d.EventAdd()
                self.Close()
                c4d.gui.MessageDialog(f"已规范保存工程：\n{target}")
            else:
                c4d.gui.MessageDialog("保存失败，请检查文件权限或路径。")
        return True


def _update_octane_pass_path(rd, full_prefix):
    vp = rd.GetFirstVideoPost()
    updated = False
    while vp:
        # Octane VideoPost ID = 1029525
        if vp.GetType() == 1029525:
            if hasattr(c4d, "SET_PASSES_SAVEPATH"):
                vp[c4d.SET_PASSES_SAVEPATH] = full_prefix
                updated = True
            else:
                desc = vp.GetDescription(c4d.DESCFLAGS_DESC_0)
                if desc:
                    for bc, paramid, _ in desc:
                        ident = bc[c4d.DESC_IDENT]
                        if ident in ("SET_PASSES_SAVEPATH", "VP_OCTANE_PASSES_SAVEPATH"):
                            vp[paramid] = full_prefix
                            updated = True
                            break
        vp = vp.GetNext()
    return updated


class SetCgRenderDialog(c4d.gui.GeDialog):
    ID_PROJ = 2001
    ID_CONTENT = 2002
    ID_SYNC_MP = 2003
    ID_PREVIEW = 2004
    ID_BTN_APPLY = 2010
    ID_BTN_CANCEL = 2011

    def __init__(self, doc):
        super().__init__()
        self.doc = doc
        self.cfg = load_global_config()
        self.projects = list_managed_projects(self.cfg)
        det_obj = resolve_project_detection(self.cfg, find_project_from_doc(doc))
        self.detected = det_obj["path"] if det_obj else ""
        ensure_project_listed(self.projects, self.detected)

    def CreateLayout(self):
        self.SetTitle("设置 CG 渲染输出（自动跳到渲染设置核对）")
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.GroupBorderSpace(10, 10, 10, 8)

        self.AddStaticText(0, c4d.BFH_LEFT, 100, 0, "所属项目：")
        self.AddComboBox(self.ID_PROJ, c4d.BFH_SCALEFIT, 300, 0)

        self.AddStaticText(0, c4d.BFH_LEFT, 100, 0, "渲染内容名：")
        self.AddEditText(self.ID_CONTENT, c4d.BFH_SCALEFIT, 300, 0)

        self.AddStaticText(0, c4d.BFH_LEFT, 100, 0, "多通道同步：")
        self.AddCheckbox(self.ID_SYNC_MP, c4d.BFH_LEFT, 0, 0, "同步设置 Multi-Pass / Octane 通道路径")
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "")
        self.GroupBorderSpace(10, 0, 10, 8)
        preview_label = "渲染目录与文件名前缀预览（简洁命名：内容名_MMDD[_序号]，同一天自动递增，不覆盖已有目录）：" if get_current_naming_mode("output") == "simple" else "渲染目录与文件名前缀预览（同一天自动递增 _01/_02）："
        self.AddStaticText(0, c4d.BFH_LEFT, 0, 0, preview_label)
        self.AddMultiLineEditText(self.ID_PREVIEW, c4d.BFH_SCALEFIT, 400, 48, c4d.DR_MULTILINE_READONLY)
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_RIGHT, 2, 0, "")
        self.GroupBorderSpace(10, 0, 10, 10)
        self.AddButton(self.ID_BTN_APPLY, c4d.BFH_RIGHT, 150, 22, "写入路径并打开渲染设置")
        self.AddButton(self.ID_BTN_CANCEL, c4d.BFH_RIGHT, 80, 22, "取消")
        self.GroupEnd()
        return True

    def InitValues(self):
        target = _initial_project_target(self.cfg, self.detected)
        sel_idx = 0
        for idx, p in enumerate(self.projects):
            self.AddChild(self.ID_PROJ, idx, p["name"])
            if target and os.path.normpath(p["path"]).lower() == os.path.normpath(target).lower():
                sel_idx = idx
        if self.projects:
            self.SetInt32(self.ID_PROJ, sel_idx)
        self.SetString(self.ID_CONTENT, parse_scene_from_doc(self.doc))
        self.SetBool(self.ID_SYNC_MP, True)
        self._update_preview()
        return True

    def _compute_render_target(self):
        if not self.projects:
            return None, None
        idx = self.GetInt32(self.ID_PROJ)
        if idx < 0 or idx >= len(self.projects):
            return None, None
        proj = self.projects[idx]
        raw_content = self.GetString(self.ID_CONTENT)
        if get_current_naming_mode("output") == "simple":
            rule = get_naming_rule(load_spec_rules(), "CG_RENDER_DIR")
            td, px, _c, _s = build_simple_render_target(proj["path"], raw_content, "场景渲染", rule, proj.get("prefix", ""))
            return td, px
        content = sanitize_name(raw_content) or "场景渲染"
        render_root = os.path.join(proj["path"], "04_CG三维工程", "04_渲染序列_RENDER")
        today = datetime.datetime.now().strftime("%Y%m%d")
        seq = get_next_date_seq(render_root, today)
        target_dir = os.path.join(render_root, f"{today}_{content}_{seq}")
        prefix = os.path.join(target_dir, f"{content}_{seq}_")
        return target_dir, prefix

    def _update_preview(self):
        _, prefix = self._compute_render_target()
        self.SetString(self.ID_PREVIEW, prefix or "未检测到项目，请先用桌面【项目规范助手】创建或关联项目。")

    def Command(self, id, msg):
        if id in (self.ID_PROJ, self.ID_CONTENT):
            self._update_preview()
        elif id == self.ID_BTN_CANCEL:
            self.Close()
        elif id == self.ID_BTN_APPLY:
            target_dir, prefix = self._compute_render_target()
            if not target_dir:
                c4d.gui.MessageDialog("未检测到项目，请先用桌面【项目规范助手】创建或关联项目。")
                return True
            os.makedirs(target_dir, exist_ok=True)
            rd = self.doc.GetActiveRenderData()
            rd[c4d.RDATA_SAVEIMAGE] = True
            rd[c4d.RDATA_PATH] = prefix
            if self.GetBool(self.ID_SYNC_MP):
                rd[c4d.RDATA_MULTIPASS_FILENAME] = prefix
                _update_octane_pass_path(rd, prefix)

            try:
                idx_l = self.GetInt32(self.ID_PROJ)
                proj_l = self.projects[idx_l] if 0 <= idx_l < len(self.projects) else None
                if proj_l:
                    doc_full_l = _ledger_doc_fullpath(self.doc)
                    src_proj_l = find_project_from_doc(self.doc) or proj_l["path"]
                    src_l = _ledger_source_for_fullpath(src_proj_l, doc_full_l, "C4D") if doc_full_l else None
                    evt_l = _ledger_make_output_event(proj_l["path"], "cg_render", src_l, target_dir, prefix)
                    if evt_l:
                        _ledger_append_events(proj_l["path"], [evt_l])
            except Exception:
                pass

            c4d.EventAdd()
            self.Close()
            # Open C4D Render Settings window for user inspection
            c4d.CallCommand(12161)
        return True


def run_save_dialog():
    doc = c4d.documents.GetActiveDocument()
    dlg = SaveCgDialog(doc)
    dlg.Open(c4d.DLG_TYPE_MODAL, defaultw=420, defaulth=240)


def run_render_dialog():
    doc = c4d.documents.GetActiveDocument()
    dlg = SetCgRenderDialog(doc)
    dlg.Open(c4d.DLG_TYPE_MODAL, defaultw=440, defaulth=210)


def _get_rel_path_in_project(proj_path, file_path):
    root = os.path.normpath(proj_path).rstrip("\\/")
    full = os.path.normpath(file_path)
    if full.lower().startswith(root.lower() + os.sep):
        return full[len(root) + 1:].replace("/", "\\")
    return full.replace("/", "\\")


# ------------------------------------------------------------------
# 产出关联 / 台账 2A：<项目根>/.project_ledger.ndjson
# 只追加事件（UTF-8 无 BOM、LF、紧凑 JSON 一行一条）；任何失败都吞掉，
# 绝不阻断保存 / 渲染路径写入 / 反馈。
# ------------------------------------------------------------------
LEDGER_FILE = ".project_ledger.ndjson"
LEDGER_VERSION = 1


def _ledger_now_ms():
    return int(time.time() * 1000)


def _ledger_new_id(at_ms, host):
    try:
        rnd = os.urandom(4).hex()
    except Exception:
        rnd = "%08x" % int((time.time() * 1000000) & 0xffffffff)
    return "%d-%s-%s" % (int(at_ms), host, rnd)


def _ledger_ext(name):
    ext = os.path.splitext(str(name or ""))[1].lstrip(".").lower()
    return ext if re.match(r"^[a-z0-9]{1,12}$", ext or "") else ""


def _ledger_rel_path(proj_path, full_path):
    try:
        if not proj_path or not full_path:
            return ""
        root = os.path.normpath(str(proj_path)).rstrip("\\/")
        full = os.path.normpath(str(full_path))
        if not root or not full:
            return ""
        if not full.lower().startswith(root.lower() + os.sep):
            return ""
        rel = full[len(root) + 1:].replace("\\", "/")
        segs = rel.split("/")
        if not segs:
            return ""
        for s in segs:
            if (not s) or s in (".", "..") or ":" in s:
                return ""
        return rel
    except Exception:
        return ""


def _ledger_file_produced(proj_path, full_path):
    try:
        if not full_path or not os.path.isfile(full_path):
            return None
        rel = _ledger_rel_path(proj_path, full_path)
        if not rel:
            return None
        st = os.stat(full_path)
        size = int(st.st_size)
        mtime_ms = int(round(st.st_mtime * 1000))
        out = {"kind": "file", "relPath": rel}
        ext = _ledger_ext(rel)
        if ext:
            out["ext"] = ext
        out["size"] = size
        out["mtimeMs"] = mtime_ms
        out["fp"] = {"size": size, "mtimeMs": mtime_ms}
        return out
    except Exception:
        return None


def _ledger_doc_fullpath(doc):
    try:
        if not doc:
            return ""
        dp = doc.GetDocumentPath() or ""
        dn = doc.GetDocumentName() or ""
        if dp and dn and not dn.lower().startswith("untitled") and not dn.startswith("未标题"):
            return os.path.join(dp, dn)
    except Exception:
        pass
    return ""


def _ledger_source_content_from_filename(file_name):
    base = re.sub(r"\.[^.]+$", "", str(file_name or ""))
    m = re.match(r"^.+?_CG_(.+?)_(?:V\d+|VF)", base, flags=re.IGNORECASE)
    if m:
        return m.group(1)
    try:
        sp = parse_simple_name(base)
        if sp:
            return sp["content"]
    except Exception:
        pass
    return re.sub(r"_V\d+(_\d+)?.*$", "", base, flags=re.IGNORECASE)


def _ledger_source_for_fullpath(proj_path, full_path, kind="C4D"):
    try:
        rel = _ledger_rel_path(proj_path, full_path)
        if not rel:
            return None
        file_name = os.path.basename(str(full_path or ""))
        content_name = _ledger_source_content_from_filename(file_name)
        draft_name = "00_测试草稿"
        try:
            rules = load_spec_rules()
            draft_name = (rules.get("scanRoots") or {}).get("draftFolderName") or draft_name
        except Exception:
            pass
        try:
            version = parse_version_label(file_name, rel, draft_name)
        except Exception:
            version = ""
        return {
            "relPath": rel,
            "kind": kind,
            "contentName": content_name or "",
            "version": version or "",
        }
    except Exception:
        return None


def _ledger_append_events(proj_path, events):
    try:
        if not proj_path or not events:
            return False
        root_name = os.path.basename(str(proj_path).rstrip("\\/"))
        if not (
            os.path.isfile(os.path.join(proj_path, ".project_spec.json"))
            or re.match(r"^P\d+_\d{8}_", root_name)
        ):
            return False
        ledger_path = os.path.join(proj_path, LEDGER_FILE)
        prefix = ""
        if os.path.isfile(ledger_path) and os.path.getsize(ledger_path) > 0:
            with open(ledger_path, "rb") as rf:
                rf.seek(-1, os.SEEK_END)
                if rf.read(1) != b"\n":
                    prefix = "\n"
        payload = prefix + "".join(
            json.dumps(e, ensure_ascii=False, separators=(",", ":")) + "\n"
            for e in events if e
        )
        if payload == prefix:
            return False
        with open(ledger_path, "ab") as f:
            f.write(payload.encode("utf-8"))
        return True
    except Exception:
        return False


def _ledger_make_save_event(proj_path, save_mode, source, target_path):
    try:
        produced = _ledger_file_produced(proj_path, target_path)
        if not produced:
            return None
        at_ms = _ledger_now_ms()
        return {
            "v": LEDGER_VERSION,
            "id": _ledger_new_id(at_ms, "c4d"),
            "at": at_ms,
            "type": "save",
            "host": "c4d",
            "saveMode": save_mode,
            "namingMode": get_current_naming_mode("engineering"),
            "source": source if source else None,
            "produced": produced,
            "note": "",
        }
    except Exception:
        return None


def _ledger_make_output_event(proj_path, action, source, target_dir, prefix):
    try:
        if not source:
            return None
        dir_rel = _ledger_rel_path(proj_path, target_dir)
        if not dir_rel:
            return None
        prefix_name = os.path.basename(str(prefix or "").rstrip("\\/"))
        if not prefix_name or prefix_name in (".", "..") or any(c in prefix_name for c in "\\/:"):
            return None
        at_ms = _ledger_now_ms()
        return {
            "v": LEDGER_VERSION,
            "id": _ledger_new_id(at_ms, "c4d"),
            "at": at_ms,
            "type": "output",
            "host": "c4d",
            "action": action,
            "state": "pending",
            "namingMode": get_current_naming_mode("output"),
            "source": source,
            "produced": {"kind": "sequence", "dir": dir_rel, "prefix": prefix_name},
            "status": "",
            "note": "",
            "linkedBy": "auto",
        }
    except Exception:
        return None


def load_project_notes(proj_path):
    notes_path = os.path.join(proj_path, ".project_notes.json")
    if os.path.exists(notes_path):
        try:
            with open(notes_path, "r", encoding="utf-8-sig") as f:
                data = json.load(f)
                if isinstance(data, dict) and isinstance(data.get("items"), list):
                    return data
        except Exception:
            pass
    return {"version": 1, "items": []}


def save_project_notes(proj_path, notes_obj):
    notes_path = os.path.join(proj_path, ".project_notes.json")
    with open(notes_path, "w", encoding="utf-8") as f:
        json.dump(notes_obj, f, ensure_ascii=False, indent=2)

    items = list(notes_obj.get("items", []))
    items.sort(key=lambda x: x.get("updatedAt", ""), reverse=True)
    items.sort(key=lambda x: 0 if x.get("star") == "main" else (1 if x.get("star") == "key" else (3 if x.get("star") == "test" else 2)))

    lines = [
        "项目重点工程与版本备忘（由《项目规范助手》自动同步）",
        "================================================",
    ]
    for it in items:
        star = it.get("star", "")
        tag = "[★主工程]" if star == "main" else ("[☆重点]" if star == "key" else ("[测试]" if star == "test" else "[备注]"))
        rel = it.get("relPath", "").replace("/", "\\")
        fn = os.path.basename(rel)
        note_txt = it.get("note") or ""
        note_lines = [ln.rstrip() for ln in note_txt.splitlines() if ln.strip()]
        if len(note_lines) <= 1:
            suffix = f" —— {note_lines[0]}" if note_lines else ""
            lines.append(f"{tag} [{it.get('kind', '')}] {fn}{suffix}")
        else:
            lines.append(f"{tag} [{it.get('kind', '')}] {fn}")
            for ln in note_lines:
                lines.append(f"   {ln}")
        lines.append(f"   路径: {rel}  (更新: {it.get('updatedAt', '')})")
    if not items:
        lines.append("（暂无重点工程标注或备注）")
    memo_path = os.path.join(proj_path, "工程备忘.txt")
    with open(memo_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def _note_updated_at_now_sec():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _backfill_note_updated_at(item):
    """旧数据缺 noteUpdatedAt 且有非空备注时，用旧 updatedAt 回填（不改已有值）。"""
    if not isinstance(item, dict):
        return
    if (item.get("note") or "").strip() and not item.get("noteUpdatedAt") and item.get("updatedAt"):
        item["noteUpdatedAt"] = str(item.get("updatedAt"))


def upsert_project_note(proj_path, rel_path, kind, star, note):
    norm_rel = rel_path.replace("/", "\\").lstrip("\\")
    data = load_project_notes(proj_path)
    prev = None
    next_items = []
    for it in data.get("items", []):
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() != norm_rel.lower():
            next_items.append(it)
        else:
            prev = it
    clean_star = star if star in ("main", "key", "test") else ""
    clean_note = (note or "").strip()
    if clean_star or clean_note:
        now_min = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
        new_item = {
            "relPath": norm_rel,
            "kind": kind,
            "star": clean_star,
            "note": clean_note,
            "updatedAt": now_min,
        }
        if clean_note:
            prev_note = (prev.get("note") or "").strip() if isinstance(prev, dict) else None
            if prev is not None and prev_note == clean_note:
                # 备注文本未变：保留既有备注时间；旧数据缺 noteUpdatedAt 时用旧 updatedAt 回填
                nua = prev.get("noteUpdatedAt") or prev.get("updatedAt")
                if nua:
                    new_item["noteUpdatedAt"] = str(nua)
            else:
                new_item["noteUpdatedAt"] = _note_updated_at_now_sec()
        elif isinstance(prev, dict):
            # 只改星标等且无备注：不带 noteUpdatedAt
            pass
        next_items.append(new_item)
    data["items"] = next_items
    save_project_notes(proj_path, data)


def clear_star_for_rel(proj_path, rel_path):
    """保存新版本时把标记从旧文件摘掉（备注保留）。只改星标不改 noteUpdatedAt。"""
    norm_rel = rel_path.replace("/", "\\").lstrip("\\").lower()
    data = load_project_notes(proj_path)
    next_items = []
    changed = False
    for it in data.get("items", []):
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() == norm_rel:
            if it.get("star"):
                _backfill_note_updated_at(it)
                it["star"] = ""
                it["updatedAt"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
                changed = True
            if not it.get("star") and not (it.get("note") or "").strip():
                changed = True
                continue
        next_items.append(it)
    if changed:
        data["items"] = next_items
        save_project_notes(proj_path, data)
    return changed


def clear_main_except(proj_path, keep_rel_path):
    """主工程全项目唯一：设新主工程时，把其它 main 降为普通。只改星标不改 noteUpdatedAt。"""
    keep = keep_rel_path.replace("/", "\\").lstrip("\\").lower()
    data = load_project_notes(proj_path)
    next_items = []
    changed = False
    for it in data.get("items", []):
        k = it.get("relPath", "").replace("/", "\\").lstrip("\\").lower()
        if it.get("star") == "main" and k != keep:
            _backfill_note_updated_at(it)
            it["star"] = ""
            it["updatedAt"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
            changed = True
            if not (it.get("note") or "").strip():
                continue
        next_items.append(it)
    if changed:
        data["items"] = next_items
        save_project_notes(proj_path, data)
    return changed


def build_cg_target(proj_path, mode, prefix, scene, author, cg_rule, today):
    """按规则算出目标路径（不创建目录，供预览和保存共用）。"""
    ext = (cg_rule.get("defaultExt") if cg_rule else None) or ".c4d"
    default_c = (cg_rule.get("defaultContent") if cg_rule else None) or "主场景"
    base_rel = (cg_rule.get("dir") if cg_rule else r"04_CG三维工程\01_三维源工程").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)

    if get_current_naming_mode("engineering") == "simple":
        content = simple_content_name(scene, simple_prefixes_for_project(proj_path, prefix), default_c)
        vars_dict = {"P": prefix, "O": content, "V": "V01", "D": today, "A": author, "R": "1080p", "SEQ": "01"}
        if mode == "draft":
            draft_rel = (cg_rule.get("draftDir") if cg_rule and cg_rule.get("draftDir") else os.path.join(base_rel, "00_测试草稿")).replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
            target_dir = os.path.join(proj_path, expand_spec_template(draft_rel, vars_dict))
        else:
            target_dir = os.path.join(proj_path, expand_spec_template(base_rel, vars_dict))
        return resolve_simple_target_in_dir(target_dir, content, get_today_mmdd(), ext)["fullPath"]

    scene = sanitize_name(scene) or default_c
    vars_dict = {"P": prefix, "O": scene, "V": "V01", "D": today, "A": author, "R": "1080p", "SEQ": "01"}
    base_dir = os.path.join(proj_path, expand_spec_template(base_rel, vars_dict))

    if mode == "draft":
        draft_rel = (cg_rule.get("draftDir") if cg_rule and cg_rule.get("draftDir") else os.path.join(base_rel, "00_测试草稿")).replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
        draft_dir = os.path.join(proj_path, expand_spec_template(draft_rel, vars_dict))
        vars_dict["SEQ"] = get_next_date_seq(draft_dir, today)
        draft_tpl = (cg_rule.get("draftTemplate") if cg_rule and cg_rule.get("draftTemplate") else "{O}_{D}_{SEQ}")
        return os.path.join(draft_dir, expand_spec_template(draft_tpl, vars_dict) + ext)

    tpl = (cg_rule.get("template") if cg_rule else "{P}_CG_{O}_{V}_{A}")
    if mode == "vf":
        vars_dict["V"] = "VF"
        return os.path.join(base_dir, expand_spec_template(tpl, vars_dict) + ext)

    ver_prefix = get_version_prefix_from_template(tpl, vars_dict) or f"{prefix}_CG_{scene}_"
    vars_dict["V"] = get_next_version_in_dir(base_dir, ver_prefix, mode)
    return os.path.join(base_dir, expand_spec_template(tpl, vars_dict) + ext)


def format_cg_display_name(file_name, proj_prefix="", show_full=False):
    if show_full or not file_name:
        return file_name
    base = re.sub(r"\.c4d$", "", file_name, flags=re.IGNORECASE)
    if proj_prefix:
        stripped = re.sub(rf"^{re.escape(proj_prefix)}_CG_", "", base, flags=re.IGNORECASE)
        if stripped != base:
            return stripped
        stripped2 = re.sub(rf"^{re.escape(proj_prefix)}_", "", base, flags=re.IGNORECASE)
        if stripped2 != base:
            return stripped2
    return re.sub(r"^[^_]+_CG_", "", base, flags=re.IGNORECASE)


def scan_cg_files(proj_path):
    rules = load_spec_rules()
    cg_cfg = rules.get("scanRoots", {}).get("CG", {})
    cg_rel = (cg_cfg.get("dir") or "04_CG三维工程").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
    cg_ext = (cg_cfg.get("ext") or ".c4d").lower()
    draft_name = rules.get("scanRoots", {}).get("draftFolderName") or "00_测试草稿"
    cg_root = os.path.join(proj_path, cg_rel)
    if not os.path.isdir(cg_root):
        return []
    notes = load_project_notes(proj_path)
    note_map = {
        it.get("relPath", "").replace("/", "\\").lstrip("\\").lower(): it
        for it in notes.get("items", [])
    }
    excluded_dirs = {"备份", "02_模型资产_MODEL", "03_材质贴图_TEXTURE", "04_渲染序列_RENDER", "05_三维参考图_REF"}
    rows = []
    for root, dirs, files in os.walk(cg_root):
        dirs[:] = [d for d in dirs if d not in excluded_dirs]
        for fn in files:
            if not fn.lower().endswith(cg_ext):
                continue
            full = os.path.join(root, fn)
            rel = _get_rel_path_in_project(proj_path, full)
            meta = note_map.get(rel.lower())
            star = meta.get("star", "") if meta else ""
            note = meta.get("note", "") if meta else ""
            is_draft = (draft_name in rel) if draft_name else False
            rank = 0 if star == "main" else (1 if star == "key" else (3 if (star == "test" or is_draft) else 2))
            try:
                mtime = os.path.getmtime(full)
                dt = datetime.datetime.fromtimestamp(mtime)
                mtime_short = dt.strftime("%m-%d %H:%M")
                mtime_full = dt.strftime("%Y-%m-%d %H:%M")
            except Exception:
                mtime = 0
                mtime_short = ""
                mtime_full = ""
            rows.append({
                "relPath": rel,
                "fullPath": full,
                "fileName": fn,
                "star": star,
                "note": note,
                "isDraft": is_draft,
                "rank": rank,
                "mtime": mtime,
                "mtimeStr": mtime_short,
                "mtimeFull": mtime_full,
            })
    rows.sort(key=lambda x: x["mtime"], reverse=True)
    rows.sort(key=lambda x: x["rank"])
    return rows


class CgFilesTreeModel(c4d.gui.TreeViewFunctions):
    def __init__(self, on_select=None, on_doubleclick=None):
        super().__init__()
        self.on_select = on_select
        self.on_doubleclick = on_doubleclick

    def GetFirst(self, root, userdata):
        return root[0] if root else None

    def GetDown(self, root, userdata, obj):
        return None

    def GetNext(self, root, userdata, obj):
        try:
            idx = root.index(obj)
            return root[idx + 1] if idx + 1 < len(root) else None
        except ValueError:
            return None

    def GetPred(self, root, userdata, obj):
        try:
            idx = root.index(obj)
            return root[idx - 1] if idx > 0 else None
        except ValueError:
            return None

    def GetId(self, root, userdata, obj):
        return obj["id"]

    def GetName(self, root, userdata, obj):
        return obj["fileName"]

    def IsSelected(self, root, userdata, obj):
        return bool(obj.get("selected", False))

    def Select(self, root, userdata, obj, mode):
        if obj is None:
            return
        if mode == c4d.SELECTION_NEW:
            for item in root:
                item["selected"] = False
            obj["selected"] = True
        elif mode == c4d.SELECTION_ADD:
            obj["selected"] = True
        elif mode == c4d.SELECTION_SUB:
            obj["selected"] = False
        if self.on_select:
            self.on_select(obj)

    def IsResizeColAllowed(self, root, userdata, lColID):
        return True

    def IsMoveColAllowed(self, root, userdata, lColID):
        return True

    def GetColumnWidth(self, root, userdata, obj, col, area):
        if col == 0:
            return 46
        if col == 1:
            return 118
        if col == 2:
            return 78
        return 170

    def GetLineHeight(self, root, userdata, obj, col, area):
        try:
            fh = area.DrawGetFontHeight() if area else 14
        except Exception:
            fh = 14
        return max(24, fh + 10)

    def GetBackgroundColor(self, root, userdata, obj, line, col):
        if obj.get("selected"):
            return c4d.Vector(0.22, 0.35, 0.56)
        return c4d.COLOR_BG_DARK1 if (line % 2 == 0) else c4d.COLOR_BG_DARK2

    def _fit_text(self, frame, txt, max_w):
        if not txt or max_w <= 12:
            return ""
        if frame.DrawGetTextWidth(txt) <= max_w:
            return txt
        ell = "..."
        ell_w = frame.DrawGetTextWidth(ell)
        lo, hi = 0, len(txt)
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if frame.DrawGetTextWidth(txt[:mid]) + ell_w <= max_w:
                lo = mid
            else:
                hi = mid - 1
        return txt[:lo] + ell

    def DrawCell(self, root, userdata, obj, col, drawinfo, bgcolor):
        frame = drawinfo["frame"]
        xpos = int(drawinfo.get("xpos", 0))
        ypos = int(drawinfo.get("ypos", 0))
        width = int(drawinfo.get("width", 100))
        height = int(drawinfo.get("height", 24))
        is_sel = bool(obj.get("selected"))

        star = obj.get("star", "")
        if col == 0:
            txt = "★主" if star == "main" else ("☆重" if star == "key" else ("测试" if (star == "test" or obj.get("isDraft")) else "-"))
        elif col == 1:
            txt = obj.get("displayName", obj.get("fileName", ""))
        elif col == 2:
            txt = obj.get("mtimeStr", "")
        else:
            raw_note = obj.get("note", "") or ""
            txt = "  ".join(ln.strip() for ln in raw_note.splitlines() if ln.strip())

        if is_sel:
            fg = c4d.Vector(1.0, 1.0, 1.0)
        elif col == 0 and star == "main":
            fg = c4d.Vector(1.0, 0.82, 0.35)
        elif col == 0 and star == "key":
            fg = c4d.Vector(0.55, 0.82, 1.0)
        elif col == 0 and (star == "test" or obj.get("isDraft")):
            fg = c4d.Vector(0.65, 0.65, 0.65)
        elif col == 2:
            fg = c4d.Vector(0.68, 0.68, 0.68)
        else:
            fg = c4d.Vector(0.88, 0.88, 0.88)

        frame.SetClippingRegion(xpos, ypos, max(1, width - 2), max(1, height))
        try:
            frame.DrawSetTextCol(fg, c4d.COLOR_TRANS)
            fitted = self._fit_text(frame, txt, width - 10)
            try:
                fh = frame.DrawGetFontHeight()
            except Exception:
                fh = 14
            text_y = ypos + max(2, (height - fh) // 2)
            frame.DrawText(fitted, xpos + 5, text_y)
        finally:
            frame.ClearClippingRegion()

    def DoubleClick(self, root, userdata, obj, col, mouseinfo):
        if self.on_doubleclick:
            self.on_doubleclick(obj)
        return True


class NotePopupDialog(c4d.gui.GeDialog):
    ID_EDIT = 4001
    ID_BTN_OK = 4002
    ID_BTN_CANCEL = 4003

    def __init__(self, title, initial_text):
        super().__init__()
        self._title = title
        self._text = initial_text
        self.confirmed = False

    def CreateLayout(self):
        self.SetTitle(self._title)
        self.GroupBegin(0, c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT, 1, 0, "")
        self.GroupBorderSpace(8, 8, 8, 8)
        self.AddMultiLineEditText(self.ID_EDIT, c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT, 360, 220, 0)
        self.GroupBegin(0, c4d.BFH_RIGHT, 2, 0, "")
        self.AddButton(self.ID_BTN_OK, c4d.BFH_RIGHT, 90, 22, "保存备注")
        self.AddButton(self.ID_BTN_CANCEL, c4d.BFH_RIGHT, 70, 22, "取消")
        self.GroupEnd()
        self.GroupEnd()
        return True

    def InitValues(self):
        self.SetString(self.ID_EDIT, self._text or "")
        return True

    def Command(self, id, msg):
        if id == self.ID_BTN_OK:
            self._text = self.GetString(self.ID_EDIT)
            self.confirmed = True
            self.Close()
        elif id == self.ID_BTN_CANCEL:
            self.Close()
        return True


class SaveNameDialog(c4d.gui.GeDialog):
    """可编辑名称 + 实时文件名预览的确认框（保存工程 / 渲染输出共用）。"""

    ID_NAME = 4101
    ID_PREVIEW = 4102
    ID_DIR = 4103
    ID_WARN = 4104
    ID_BTN_OK = 4105
    ID_BTN_CANCEL = 4106

    def __init__(self, title, label, initial_name, hint, compute_cb, ok_text="确定"):
        super().__init__()
        self._title = title
        self._label = label
        self._initial = initial_name or ""
        self._hint = hint or ""
        self._compute = compute_cb
        self._ok_text = ok_text
        self._last_name = None
        self.result = None
        self._closed = False

    def CreateLayout(self):
        self.SetTitle(self._title)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "")
        self.GroupBorderSpace(10, 10, 10, 8)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 64, 0, self._label)
        self.AddEditText(self.ID_NAME, c4d.BFH_SCALEFIT, 300, 0)
        self.GroupEnd()
        self.AddStaticText(self.ID_PREVIEW, c4d.BFH_SCALEFIT, 460, 0, "", c4d.BORDER_NONE)
        self.AddStaticText(self.ID_DIR, c4d.BFH_SCALEFIT, 460, 0, "", c4d.BORDER_NONE)
        self.AddStaticText(self.ID_WARN, c4d.BFH_SCALEFIT, 460, 0, "", c4d.BORDER_NONE)
        self.AddStaticText(0, c4d.BFH_SCALEFIT, 460, 0, self._hint, c4d.BORDER_NONE)
        self.GroupBegin(0, c4d.BFH_RIGHT, 2, 0, "")
        self.AddButton(self.ID_BTN_OK, c4d.BFH_RIGHT, 96, 24, self._ok_text)
        self.AddButton(self.ID_BTN_CANCEL, c4d.BFH_RIGHT, 70, 24, "取消")
        self.GroupEnd()
        self.GroupEnd()
        return True

    def InitValues(self):
        self.SetString(self.ID_NAME, self._initial)
        self._refresh()
        self.SetTimer(200)
        return True

    def Timer(self, msg):
        if self._closed:
            return
        self._refresh()

    def _refresh(self):
        if self._closed:
            return
        try:
            name = self.GetString(self.ID_NAME)
        except Exception:
            return
        if name == self._last_name:
            return
        self._last_name = name
        try:
            info = self._compute(name)
        except Exception:
            return
        self.SetString(self.ID_PREVIEW, "文件名：" + info.get("fileName", ""))
        self.SetString(self.ID_DIR, "目录：" + info.get("dir", ""))
        self.SetString(self.ID_WARN, "⚠ 目标文件已存在，继续会覆盖原文件" if info.get("exists") else "")

    def Command(self, id, msg):
        if self._closed:
            return True
        if id == self.ID_BTN_OK:
            # 防双击：第一次确认先刷新最终预览并锁住，后续重复点击不再触发
            self._refresh()
            self._closed = True
            self.result = self.GetString(self.ID_NAME)
            self.Close()
            return True
        if id == self.ID_BTN_CANCEL:
            self._closed = True
            self.Close()
            return True
        return False

    def DestroyWindow(self):
        self.SetTimer(0)
        return True


class DockableCgSpecDialog(c4d.gui.GeDialog):
    ID_SCROLL = 3999
    ID_SCROLL_VIEW = 3997
    ID_GRP_PAGES = 3998
    ID_QUICKTAB = 3900
    ID_GRP_SAVE_RENDER = 3901
    ID_GRP_VIEW_FILES = 3902
    ID_GRP_SETTINGS = 3903

    ID_PROJ_BADGE = 3000
    ID_CUR_DOC_BADGE = 3031
    ID_ACTION_FEEDBACK = 3032
    ID_PROJ = 3001
    ID_BTN_REFRESH = 3002
    ID_BTN_NEW_PROJ = 3008
    ID_BTN_SET_GLOBAL = 3014
    ID_PREFIX = 3003
    ID_AUTHOR = 3004
    ID_BTN_SAVE_AUTHOR = 3005
    ID_BTN_OPEN_DESKTOP = 3009

    ID_SCENE = 3006
    ID_BTN_DETECT_SCENE = 3007
    ID_BTN_SAVE_MINOR = 3010
    ID_BTN_SAVE_MAJOR = 3011
    ID_BTN_SAVE_VF = 3012
    ID_BTN_SAVE_DRAFT = 3013
    ID_REN_CONTENT = 3020
    ID_BTN_SYNC_SCENE = 3021
    ID_SYNC_MP = 3022
    ID_REN_PREVIEW = 3023
    ID_BTN_APPLY_RENDER = 3024
    ID_CUR_STAR = 3034
    ID_CUR_NOTE = 3035
    ID_BTN_SAVE_CUR_NOTE = 3036
    ID_SAVE_PREVIEW = 3060
    ID_STATUS = 3030

    ID_SEARCH = 3040
    ID_FILTER_MODE = 3041
    ID_BTN_SCAN_TREE = 3042
    ID_CHK_FULLNAME = 3050
    ID_BTN_PREV_PAGE = 3051
    ID_TXT_PAGE = 3052
    ID_BTN_NEXT_PAGE = 3053
    ID_CHK_SHOW_ALL = 3054
    ID_TREE = 3043
    PAGE_SIZE = 6
    ID_TREE_SEL_NAME = 3048
    ID_TREE_STAR = 3044
    ID_TREE_NOTE = 3045
    ID_BTN_POPUP_NOTE = 3049
    ID_BTN_SAVE_TREE_NOTE = 3046
    ID_BTN_OPEN_TREE_FILE = 3047

    def __init__(self):
        super().__init__()
        self.cfg = load_global_config()
        self.projects = []
        self.tree_items = []
        self.quick_tab = None
        self.tree_gui = None
        self.tree_model = CgFilesTreeModel(
            on_select=self._on_tree_select,
            on_doubleclick=self._on_tree_doubleclick,
        )
        self._active_tab = 0
        self._tree_page = 0
        self._total_pages = 1
        self._last_doc_fullpath = None
        self._auto_scene = "主场景"
        self._auto_ren = "场景渲染"
        self._scene_edited = False
        self._ren_edited = False
        self._save_busy = False
        self._render_busy = False
        self._last_save = None
        self._feedback_kind = ""
        self._loaded_note = ""
        self._loaded_star = ""
        self._loaded_key = ""
        self._tree_loaded_key = ""
        self._tree_loaded_star = ""
        self._tree_loaded_note = ""
        self._manual_proj_path = ""
        self._popup_note_target = None
        self._preview_key = None
        # 配置签名只在真正完成一次 refresh_state 后推进（CreateLayout/Timer 刷新都会写入）
        self._applied_config_sig = None
        try:
            set_status_project_provider(self._status_project_info)
        except Exception:
            pass

    def _status_project_info(self):
        try:
            p = self._get_selected_project()
            if p:
                return {"path": p.get("path", "") or "", "name": p.get("name", "") or ""}
        except Exception:
            pass
        return {"path": "", "name": ""}

    def DestroyWindow(self):
        # 面板关闭：停止 400ms 轮询并清理本宿主「当前打开工程」状态
        try:
            self.SetTimer(0)
        except Exception:
            pass
        try:
            set_status_project_provider(None)
        except Exception:
            pass
        try:
            clear_engineering_status("c4d")
        except Exception:
            pass
        return True

    def CreateLayout(self):
        self.SetTitle("项目规范助手")

        self.GroupBegin(0, c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT, 1, 0, "")
        self.GroupBorderSpace(6, 4, 8, 4)

        # Compact header: visible project dropdown + refresh/new + source badge + set-global button
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 4, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 48, 0, "项目：")
        self.AddComboBox(self.ID_PROJ, c4d.BFH_SCALEFIT, 120, 0)
        self.AddButton(self.ID_BTN_REFRESH, c4d.BFH_RIGHT, 42, 16, "刷新")
        self.AddButton(self.ID_BTN_NEW_PROJ, c4d.BFH_RIGHT, 42, 16, "新建")
        self.GroupEnd()
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddStaticText(self.ID_PROJ_BADGE, c4d.BFH_SCALEFIT, 80, 0, "来源：检测中...")
        self.AddButton(self.ID_BTN_SET_GLOBAL, c4d.BFH_RIGHT, 56, 16, "设为全局")
        self.GroupEnd()

        # 当前打开工程与版本：固定显示在面板顶部，切换/保存/刷新后都会更新
        self.AddMultiLineEditText(self.ID_CUR_DOC_BADGE, c4d.BFH_SCALEFIT, 380, 56, c4d.DR_MULTILINE_READONLY)

        qt_bc = c4d.BaseContainer()
        qt_bc.SetBool(c4d.QUICKTAB_BAR, False)
        qt_bc.SetBool(c4d.QUICKTAB_NOMULTISELECT, True)
        self.quick_tab = self.AddCustomGui(
            self.ID_QUICKTAB,
            c4d.CUSTOMGUI_QUICKTAB,
            "",
            c4d.BFH_SCALEFIT,
            100,
            20,
            qt_bc,
        )
        if self.quick_tab:
            self.quick_tab.AppendString(0, "保存与渲染", True)
            self.quick_tab.AppendString(1, "查看工程", False)
            self.quick_tab.AppendString(2, "项目设置", False)
            self.quick_tab.DoLayoutChange()

        # 最近保存/输出反馈：醒目停留，不被刷新冲掉（切换文档时清空）
        self.AddMultiLineEditText(self.ID_ACTION_FEEDBACK, c4d.BFH_SCALEFIT, 380, 60, c4d.DR_MULTILINE_READONLY)

        self.GroupBegin(self.ID_GRP_PAGES, c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT, 1, 0, "")

        # --- Page 0: Save & Render (scrolls safely when docked in a short panel) ---
        self.GroupBegin(self.ID_GRP_SAVE_RENDER, c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT, 1, 0, "")
        self.ScrollGroupBegin(
            self.ID_SCROLL,
            c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT,
            c4d.SCROLLGROUP_VERT | c4d.SCROLLGROUP_AUTOVERT,
            0,
            0,
        )
        self.GroupBegin(0, c4d.BFH_SCALEFIT | c4d.BFV_TOP, 1, 0, "")
        self.GroupBorderSpace(2, 4, 8, 2)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "CG 工程规范保存（平时仍可 Ctrl+S）")
        self.GroupBorder(c4d.BORDER_GROUP_IN)
        self.GroupBorderSpace(6, 4, 6, 6)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 64, 0, "工程名：")
        self.AddEditText(self.ID_SCENE, c4d.BFH_SCALEFIT, 60, 0)
        self.AddButton(self.ID_BTN_DETECT_SCENE, c4d.BFH_RIGHT, 62, 18, "读文件名")
        self.GroupEnd()
        self.AddStaticText(self.ID_SAVE_PREVIEW, c4d.BFH_SCALEFIT, 80, 0, "", c4d.BORDER_NONE)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddButton(self.ID_BTN_SAVE_MINOR, c4d.BFH_SCALEFIT, 90, 20, "存小版本 (+0.1)")
        self.AddButton(self.ID_BTN_SAVE_MAJOR, c4d.BFH_SCALEFIT, 90, 20, "存正式版 (V+1)")
        self.AddButton(self.ID_BTN_SAVE_VF, c4d.BFH_SCALEFIT, 90, 20, "存最终版 (VF)")
        self.AddButton(self.ID_BTN_SAVE_DRAFT, c4d.BFH_SCALEFIT, 90, 20, "存测试草稿")
        self.GroupEnd()
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "渲染输出（自动防重名并打开渲染设置）")
        self.GroupBorder(c4d.BORDER_GROUP_IN)
        self.GroupBorderSpace(6, 4, 6, 6)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 64, 0, "渲染名：")
        self.AddEditText(self.ID_REN_CONTENT, c4d.BFH_SCALEFIT, 60, 0)
        self.AddButton(self.ID_BTN_SYNC_SCENE, c4d.BFH_RIGHT, 62, 18, "同工程名")
        self.GroupEnd()

        self.AddCheckbox(self.ID_SYNC_MP, c4d.BFH_LEFT, 0, 0, "同步 Multi-Pass / Octane 路径")
        self.AddEditText(self.ID_REN_PREVIEW, c4d.BFH_SCALEFIT, 80, 0, c4d.BORDER_NONE)
        self.AddButton(self.ID_BTN_APPLY_RENDER, c4d.BFH_SCALEFIT, 100, 22, "写入渲染路径并打开渲染设置")
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "当前工程标记与备忘（支持多行 1/2/3 分点）")
        self.GroupBorder(c4d.BORDER_GROUP_IN)
        self.GroupBorderSpace(6, 4, 6, 6)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddComboBox(self.ID_CUR_STAR, c4d.BFH_LEFT, 82, 0)
        self.AddButton(self.ID_BTN_SAVE_CUR_NOTE, c4d.BFH_RIGHT, 68, 18, "存备注")
        self.GroupEnd()
        self.AddMultiLineEditText(self.ID_CUR_NOTE, c4d.BFH_SCALEFIT, 100, 76, 0)
        self.AddStaticText(self.ID_STATUS, c4d.BFH_SCALEFIT, 80, 0, "就绪")
        self.GroupEnd()

        self.GroupEnd()  # end inner Save & Render
        self.GroupEnd()  # end ScrollGroup
        self.GroupEnd()  # end Page 0

        # --- Page 1: View & Edit All CG Files inside C4D (ScrollGroup unlocks Attribute Manager; 6-row pagination keeps note visible) ---
        self.GroupBegin(self.ID_GRP_VIEW_FILES, c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT, 1, 0, "")
        self.ScrollGroupBegin(
            self.ID_SCROLL_VIEW,
            c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT,
            c4d.SCROLLGROUP_VERT | c4d.SCROLLGROUP_AUTOVERT,
            0,
            0,
        )
        self.GroupBegin(0, c4d.BFH_SCALEFIT | c4d.BFV_TOP, 1, 0, "")
        self.GroupBorderSpace(2, 4, 8, 2)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 4, 0, "")
        self.AddEditText(self.ID_SEARCH, c4d.BFH_SCALEFIT, 50, 0)
        self.AddComboBox(self.ID_FILTER_MODE, c4d.BFH_RIGHT, 70, 0)
        self.AddCheckbox(self.ID_CHK_FULLNAME, c4d.BFH_RIGHT, 0, 0, "全名")
        self.AddButton(self.ID_BTN_SCAN_TREE, c4d.BFH_RIGHT, 40, 18, "刷新")
        self.GroupEnd()

        tv_bc = c4d.BaseContainer()
        tv_bc.SetBool(c4d.TREEVIEW_BORDER, True)
        tv_bc.SetBool(c4d.TREEVIEW_HAS_HEADER, True)
        tv_bc.SetBool(c4d.TREEVIEW_ALTERNATE_BG, True)
        tv_bc.SetBool(c4d.TREEVIEW_NO_MULTISELECT, True)
        tv_bc.SetBool(c4d.TREEVIEW_RESIZE_HEADER, True)
        tv_bc.SetBool(c4d.TREEVIEW_MOVE_COLUMN, True)
        self.tree_gui = self.AddCustomGui(
            self.ID_TREE,
            c4d.CUSTOMGUI_TREEVIEW,
            "",
            c4d.BFH_SCALEFIT | c4d.BFV_TOP,
            100,
            140,
            tv_bc,
        )

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 4, 0, "")
        self.AddButton(self.ID_BTN_PREV_PAGE, c4d.BFH_LEFT, 36, 16, "上页")
        self.AddStaticText(self.ID_TXT_PAGE, c4d.BFH_SCALEFIT, 70, 0, "1/1页 (0)")
        self.AddButton(self.ID_BTN_NEXT_PAGE, c4d.BFH_RIGHT, 36, 16, "下页")
        self.AddCheckbox(self.ID_CHK_SHOW_ALL, c4d.BFH_RIGHT, 0, 0, "全部")
        self.GroupEnd()

        self.AddStaticText(self.ID_TREE_SEL_NAME, c4d.BFH_SCALEFIT, 100, 0, "未选中工程")
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 44, 0, "标记：")
        self.AddComboBox(self.ID_TREE_STAR, c4d.BFH_SCALEFIT, 80, 0)
        self.AddButton(self.ID_BTN_POPUP_NOTE, c4d.BFH_RIGHT, 62, 18, "大窗编辑")
        self.GroupEnd()

        self.AddMultiLineEditText(self.ID_TREE_NOTE, c4d.BFH_SCALEFIT | c4d.BFV_TOP, 100, 62, 0)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddButton(self.ID_BTN_SAVE_TREE_NOTE, c4d.BFH_SCALEFIT, 90, 20, "保存标记与备注")
        self.AddButton(self.ID_BTN_OPEN_TREE_FILE, c4d.BFH_RIGHT, 68, 20, "打开工程")
        self.GroupEnd()
        self.GroupEnd()  # end inner View Files
        self.GroupEnd()  # end ScrollGroup View
        self.GroupEnd()  # end Page 1

        # --- Page 2: Project & Author Settings ---
        self.GroupBegin(self.ID_GRP_SETTINGS, c4d.BFH_SCALEFIT | c4d.BFV_TOP, 1, 0, "")
        self.GroupBorderSpace(2, 4, 2, 2)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 46, 0, "前缀：")
        self.AddEditText(self.ID_PREFIX, c4d.BFH_SCALEFIT, 80, 0)
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 46, 0, "署名：")
        self.AddEditText(self.ID_AUTHOR, c4d.BFH_SCALEFIT, 60, 0)
        self.AddButton(self.ID_BTN_SAVE_AUTHOR, c4d.BFH_RIGHT, 52, 18, "保存")
        self.GroupEnd()

        self.AddButton(self.ID_BTN_OPEN_DESKTOP, c4d.BFH_SCALEFIT, 100, 20, "打开桌面端《项目规范助手》")
        self.GroupEnd()  # end Page 2

        self.GroupEnd()  # end ID_GRP_PAGES
        self.GroupEnd()  # end outer Group
        return True

    def InitValues(self):
        self.SetBool(self.ID_SYNC_MP, True)
        for cid in (self.ID_CUR_STAR, self.ID_TREE_STAR):
            self.FreeChildren(cid)
            self.AddChild(cid, 0, "普通")
            self.AddChild(cid, 1, "★主工程")
            self.AddChild(cid, 2, "☆重点")
            self.AddChild(cid, 3, "测试")
        self.FreeChildren(self.ID_FILTER_MODE)
        self.AddChild(self.ID_FILTER_MODE, 0, "全部")
        self.AddChild(self.ID_FILTER_MODE, 1, "★主工程")
        self.AddChild(self.ID_FILTER_MODE, 2, "☆重点")
        self.AddChild(self.ID_FILTER_MODE, 3, "测试")
        self.SetInt32(self.ID_FILTER_MODE, 0)
        self._set_feedback("", "最近操作反馈：暂无")

        if self.tree_gui:
            layout = c4d.BaseContainer()
            layout.SetInt32(0, c4d.LV_USER)
            layout.SetInt32(1, c4d.LV_USER)
            layout.SetInt32(2, c4d.LV_USER)
            layout.SetInt32(3, c4d.LV_USER)
            self.tree_gui.SetLayout(4, layout)
            self.tree_gui.SetHeaderText(0, "标记")
            self.tree_gui.SetHeaderText(1, "文件名")
            self.tree_gui.SetHeaderText(2, "修改时间")
            self.tree_gui.SetHeaderText(3, "备注")

        self._switch_tab(0)
        self.refresh_state()
        report_current_engineering_from_doc()
        self.SetTimer(400)
        return True

    def Timer(self, msg):
        try:
            if not self._save_busy and not self._render_busy:
                self._refresh_if_config_changed()
        except Exception:
            pass
        self._update_save_preview()
        report_current_engineering_from_doc()
        return True

    def _refresh_if_config_changed(self):
        """比对配置签名；桌面端切换项目根目录/改配置后自动刷新状态与重映射。"""
        sig = current_config_signature()
        if self._applied_config_sig is not None and sig == self._applied_config_sig:
            return False
        # 只有真正执行 refresh_state 并成功走到末尾时才推进签名；异常时保留旧签名下次重试
        self.refresh_state(preserve_note_edit=bool(self._applied_config_sig is not None))
        return True

    def _ensure_config_fresh(self):
        try:
            return self._refresh_if_config_changed()
        except Exception:
            return False

    def _save_cfg_field_and_mark_applied(self, field, value):
        """写入单个配置字段并更新内存 cfg；仅当其它字段与界面已应用状态一致时才推进配置签名。

        若保存期间外部已改了 projectsRoot/lastProjectPath 等其它字段，不吞掉新签名，
        留给下一次 Timer / 动作前刷新按根目录切换逻辑处理。
        """
        applied_cfg = dict(self.cfg) if isinstance(self.cfg, dict) else {}
        latest = load_global_config()
        latest[field] = value
        save_global_config(latest)
        ui_cfg = dict(applied_cfg)
        ui_cfg[field] = value
        self.cfg = ui_cfg
        latest_rest = {k: v for k, v in latest.items() if k != field}
        applied_rest = {k: v for k, v in applied_cfg.items() if k != field}
        if latest_rest == applied_rest:
            try:
                self._applied_config_sig = current_config_signature()
            except Exception:
                pass

    def _get_doc_rel_in_proj(self, proj, doc):
        """当前文档相对项目的 relPath：按物理文档所属项目（旧根）为基准，避免重映射后写成绝对路径。"""
        cur_full = self._get_doc_fullpath(doc)
        if not cur_full:
            return ""
        physical = find_project_from_doc(doc)
        if physical:
            return _get_rel_path_in_project(physical, cur_full)
        if proj:
            return _get_rel_path_in_project(proj["path"], cur_full)
        return cur_full.replace("/", "\\")

    def _parse_note_key(self, key):
        if not key or "|" not in key:
            return "", ""
        proj, rel = key.split("|", 1)
        return proj, rel

    def _note_key_can_migrate(self, old_key, new_key, root_path=None):
        """未保存备注基线 key 是否可从 old 迁到 new：同项目同 rel，或旧项目在当前根下重映射到新项目同 rel。"""
        if old_key == new_key:
            return True
        old_proj, old_rel = self._parse_note_key(old_key)
        new_proj, new_rel = self._parse_note_key(new_key)
        if not old_proj or not new_proj or not old_rel or old_rel != new_rel:
            return False
        if _norm_path_lower(old_proj) == _norm_path_lower(new_proj):
            return True
        root = root_path
        if root is None:
            root = (self.cfg.get("projectsRoot") if isinstance(self.cfg, dict) else "") or r"D:\Project\2026"
        mapped = find_project_in_root_matching(root, old_proj)
        return bool(mapped and _norm_path_lower(mapped) == _norm_path_lower(new_proj))

    def _note_key_belongs_to_project(self, loaded_key, proj_path, root_path=None):
        """备注 key 是否属于目标项目（同项目或其根切换重映射后的新项目）；空 key 沿用旧行为视为可写。"""
        if not loaded_key:
            return True
        old_proj, _old_rel = self._parse_note_key(loaded_key)
        if not old_proj or not proj_path:
            return False
        if _norm_path_lower(old_proj) == _norm_path_lower(proj_path):
            return True
        root = root_path
        if root is None:
            root = (self.cfg.get("projectsRoot") if isinstance(self.cfg, dict) else "") or r"D:\Project\2026"
        mapped = find_project_in_root_matching(root, old_proj)
        return bool(mapped and _norm_path_lower(mapped) == _norm_path_lower(proj_path))

    def _resolve_note_target_project_path(self, remembered_proj_path):
        """解析弹窗记住的目标项目在当前配置下的有效路径；根切换时映射到新根，无匹配保留仍存在的外部旧项目。"""
        if not remembered_proj_path:
            return ""
        root = (self.cfg.get("projectsRoot") if isinstance(self.cfg, dict) else "") or r"D:\Project\2026"
        if not is_path_inside_dir(remembered_proj_path, root):
            mapped = find_project_in_root_matching(root, remembered_proj_path)
            if mapped and os.path.isdir(mapped):
                return os.path.normpath(mapped)
        if os.path.isdir(remembered_proj_path):
            return os.path.normpath(remembered_proj_path)
        return ""

    def _switch_tab(self, tab_idx):
        self._active_tab = tab_idx
        if self.quick_tab:
            self.quick_tab.ClearStrings()
            self.quick_tab.AppendString(0, "保存与渲染", tab_idx == 0)
            self.quick_tab.AppendString(1, "查看工程", tab_idx == 1)
            self.quick_tab.AppendString(2, "项目设置", tab_idx == 2)
            self.quick_tab.DoLayoutChange()
        self.HideElement(self.ID_GRP_SAVE_RENDER, tab_idx != 0)
        self.HideElement(self.ID_GRP_VIEW_FILES, tab_idx != 1)
        self.HideElement(self.ID_GRP_SETTINGS, tab_idx != 2)
        self.LayoutChanged(self.ID_GRP_PAGES)

    def _get_doc_fullpath(self, doc):
        if not doc:
            return ""
        dp = doc.GetDocumentPath() or ""
        dn = doc.GetDocumentName() or ""
        low = dn.lower()
        if dp and dn and not low.startswith("untitled") and not dn.startswith("未标题"):
            return os.path.join(dp, dn)
        return ""

    def _norm_doc_key(self, doc):
        full = self._get_doc_fullpath(doc) if doc is not None else ""
        return os.path.normpath(full).lower() if full else ""

    def _set_feedback(self, kind, text):
        self._feedback_kind = kind or ""
        try:
            self.SetString(self.ID_ACTION_FEEDBACK, text or "")
        except Exception:
            pass

    def _clear_feedback(self):
        self._set_feedback("", "最近操作反馈：暂无")

    def _set_busy_controls(self, busy):
        for cid in (
            self.ID_BTN_SAVE_MINOR,
            self.ID_BTN_SAVE_MAJOR,
            self.ID_BTN_SAVE_VF,
            self.ID_BTN_SAVE_DRAFT,
            self.ID_BTN_APPLY_RENDER,
        ):
            try:
                self.Enable(cid, not busy)
            except Exception:
                pass

    def _detect_name_edits(self):
        try:
            cur_scene = self.GetString(self.ID_SCENE) or ""
        except Exception:
            cur_scene = ""
        try:
            cur_ren = self.GetString(self.ID_REN_CONTENT) or ""
        except Exception:
            cur_ren = ""
        if cur_scene != self._auto_scene:
            self._scene_edited = True
        if cur_ren != self._auto_ren:
            self._ren_edited = True

    def _sync_name_fields(self, doc, doc_changed):
        """同步 工程名/渲染名：只自动带入未手改字段；切文档时重置旧文档手填值。"""
        scene = parse_scene_from_doc(doc)
        render = scene if scene and scene != "主场景" else "场景渲染"
        if doc_changed:
            self._scene_edited = False
            self._ren_edited = False
            self._auto_scene = scene
            self._auto_ren = render
            self.SetString(self.ID_SCENE, scene)
            self.SetString(self.ID_REN_CONTENT, render)
            return
        self._detect_name_edits()
        cur_scene_val = self.GetString(self.ID_SCENE) or ""
        cur_ren_val = self.GetString(self.ID_REN_CONTENT) or ""
        if not self._scene_edited or not cur_scene_val.strip():
            self._scene_edited = False
            self._auto_scene = scene
            if cur_scene_val != scene:
                self.SetString(self.ID_SCENE, scene)
        if not self._ren_edited or not cur_ren_val.strip():
            self._ren_edited = False
            self._auto_ren = render
            if cur_ren_val != render:
                self.SetString(self.ID_REN_CONTENT, render)

    def _build_current_doc_badge(self):
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        det_obj = resolve_project_detection(self.cfg, find_project_from_doc(doc))
        detected = det_obj["path"] if det_obj else ""
        physical = det_obj["physicalPath"] if det_obj else ""
        remapped = bool(det_obj and det_obj.get("remapped"))
        sel = self._get_selected_project()
        sel_name = sel.get("name", "") if sel else ""
        if not cur_full:
            proj_name = sel_name or "未选定项目"
            return "【⚠ 未保存】项目：%s\n当前：尚未保存的新工程（保存后归入本项目）" % proj_name
        fn = os.path.basename(cur_full)
        if not detected:
            return "【⚠ 不属于受管项目】未识别项目\n文件：%s（不在任何受管项目内）" % fn
        proj_name = os.path.basename(os.path.normpath(detected))
        if remapped:
            proj_name += "（已按当前根目录匹配）"
        # 相对路径按物理文档所属项目根计算（根目录切换后旧根工程仍能正确解析版本/草稿目录）
        rel = _get_rel_path_in_project(physical or detected, cur_full)
        rules = load_spec_rules()
        draft_name = rules.get("scanRoots", {}).get("draftFolderName") or "00_测试草稿"
        ver = parse_version_label(fn, rel, draft_name)
        suffix = ""
        if sel and os.path.normpath(sel.get("path", "")).lower() != os.path.normpath(detected).lower():
            suffix = "（面板所选：%s）" % sel_name
        return "【已保存 · %s】项目：%s%s\n文件：%s" % (ver, proj_name, suffix, fn)

    def _update_current_doc_badge(self):
        try:
            self.SetString(self.ID_CUR_DOC_BADGE, self._build_current_doc_badge())
        except Exception:
            pass

    def _get_selected_tree_item(self):
        for it in self.tree_items:
            if it.get("selected"):
                return it
        return None

    def _star_to_idx(self, star):
        return {"main": 1, "key": 2, "test": 3}.get(star, 0)

    def _idx_to_star(self, idx):
        return {1: "main", 2: "key", 3: "test"}.get(idx, "")

    def _on_tree_select(self, obj):
        star = obj.get("star", "")
        mtime_full = obj.get("mtimeFull", "")
        suffix = f"  ({mtime_full})" if mtime_full else ""
        self.SetString(self.ID_TREE_SEL_NAME, f"已选：{obj.get('fileName', '')}{suffix}")
        self.SetInt32(self.ID_TREE_STAR, self._star_to_idx(star))
        self.SetString(self.ID_TREE_NOTE, obj.get("note", ""))
        proj = self._get_selected_project()
        if proj:
            self._tree_loaded_key = self._note_action_key(proj["path"], obj.get("relPath", ""))
            self._tree_loaded_star = self._normalize_star(star)
            self._tree_loaded_note = (obj.get("note", "") or "").strip()
        else:
            self._tree_loaded_key = ""
            self._tree_loaded_star = ""
            self._tree_loaded_note = ""

    def _sync_tree_note_before_save(self, proj, item, ui_star, ui_note):
        """列表页保存标记/备注前的轻量重读与防覆盖，返回 (proceed, star, note)。"""
        rel = item.get("relPath", "")
        target_key = self._note_action_key(proj["path"], rel)
        disk_star, disk_note = self._read_disk_note_for_rel(proj["path"], rel)
        if self._tree_loaded_key == target_key:
            base_star = self._normalize_star(self._tree_loaded_star)
            base_note = (self._tree_loaded_note or "").strip()
        else:
            base_star = self._normalize_star(item.get("star", ""))
            base_note = (item.get("note", "") or "").strip()
        star_dirty = (ui_star != base_star)
        note_dirty = (ui_note != base_note)
        star_conflict = star_dirty and (disk_star != base_star)
        note_conflict = note_dirty and (disk_note != base_note)
        if star_conflict or note_conflict:
            lines = []
            if star_conflict:
                lines.append(f"标记：{self._star_display_label(disk_star)}")
            if note_conflict:
                lines.append(f"备注：{disk_note or '（空）'}")
            what = "标记和备注" if (star_conflict and note_conflict) else ("标记" if star_conflict else "备注")
            msg = (
                f"这个工程的{what}刚在其他软件里更新过。\n\n"
                "磁盘上的最新内容：\n" + "\n".join(lines) + "\n\n"
                "点“是”：用面板里的内容覆盖最新内容。\n"
                "点“否”：放弃面板里的改动，载入最新内容。"
            )
            try:
                overwrite = bool(c4d.gui.QuestionDialog(msg))
            except Exception:
                overwrite = False
            if not overwrite:
                return False, disk_star, disk_note
        next_star = ui_star if star_dirty else disk_star
        next_note = ui_note if note_dirty else disk_note
        if not star_dirty:
            self.SetInt32(self.ID_TREE_STAR, self._star_to_idx(disk_star))
            self._tree_loaded_star = disk_star
        if not note_dirty:
            self.SetString(self.ID_TREE_NOTE, disk_note)
            self._tree_loaded_note = disk_note
        self._tree_loaded_key = target_key
        return True, next_star, next_note

    def _confirm_and_open_item(self, item):
        if not item:
            return
        fp = item.get("fullPath", "")
        if not fp or not os.path.exists(fp):
            c4d.gui.MessageDialog(f"找不到文件：\n{fp}")
            return
        fn = item.get("fileName", os.path.basename(fp))
        mt = item.get("mtimeFull", "")
        time_line = f"\n修改时间：{mt}" if mt else ""
        if not c4d.gui.QuestionDialog(
            f"即将打开 C4D 工程：\n文件名：{fn}{time_line}\n\n"
            f"确认打开此工程吗？（若当前场景有未保存改动，请先保存）"
        ):
            return
        c4d.documents.LoadFile(fp)
        self.refresh_state()

    def _on_tree_doubleclick(self, obj):
        try:
            changed = bool(self._ensure_config_fresh())
        except Exception:
            changed = False
        item = obj
        rel = (obj or {}).get("relPath", "")
        if changed and rel:
            # 配置变化刷新后列表可能已按新根目录重映射：按相对路径定位刷新后的行
            item = None
            for it in self.tree_items:
                if (it.get("relPath", "") or "").lower() == rel.lower():
                    item = it
                    break
            if item is None:
                c4d.gui.MessageDialog("原选中的工程文件在当前根目录列表中不存在，未打开。")
                return
        self._confirm_and_open_item(item)

    def refresh_tree_list(self, keep_rel="", keep_page=False, preserve_note_edit=False):
        old_selected_item = self._get_selected_tree_item()
        old_tree_loaded_key = self._tree_loaded_key
        old_tree_loaded_star = self._tree_loaded_star
        old_tree_loaded_note = self._tree_loaded_note
        old_tree_dirty = False
        ui_star = self._normalize_star(old_tree_loaded_star)
        ui_note = (old_tree_loaded_note or "").strip()
        if preserve_note_edit and (old_tree_loaded_key or old_selected_item):
            try:
                ui_star = self._normalize_star(self._idx_to_star(self.GetInt32(self.ID_TREE_STAR)))
                ui_note = (self.GetString(self.ID_TREE_NOTE) or "").strip()
                old_tree_dirty = (
                    ui_star != self._normalize_star(old_tree_loaded_star)
                    or ui_note != (old_tree_loaded_note or "").strip()
                )
            except Exception:
                old_tree_dirty = False
        old_tree_proj_path, old_tree_key_rel = self._parse_note_key(old_tree_loaded_key)
        old_tree_rel = (old_selected_item.get("relPath", "") if old_selected_item else "") or old_tree_key_rel
        old_tree_file_name = (old_selected_item.get("fileName", "") if old_selected_item else "") or os.path.basename(old_tree_rel or "")
        proj = self._get_selected_project()
        if not proj:
            self.tree_items = []
            self._total_pages = 1
            self._tree_page = 0
            if self.tree_gui:
                self.tree_gui.SetRoot(self.tree_items, self.tree_model, None)
                self.tree_gui.Refresh()
            self.SetString(self.ID_TXT_PAGE, "0/0页")
            if preserve_note_edit and old_tree_dirty:
                # 配置变化刷新：保留用户尚未保存的列表备注/星标输入与基线 key，不静默清空
                self._tree_loaded_key = old_tree_loaded_key
                self._tree_loaded_star = old_tree_loaded_star
                self._tree_loaded_note = old_tree_loaded_note
                self.SetString(self.ID_TREE_SEL_NAME, f"未选中工程（保留未保存备注：{old_tree_file_name or '原文件'}）")
                return
            self._tree_loaded_key = ""
            self._tree_loaded_star = ""
            self._tree_loaded_note = ""
            self.SetString(self.ID_TREE_SEL_NAME, "未选中工程")
            return

        root = (self.cfg.get("projectsRoot") if isinstance(self.cfg, dict) else "") or r"D:\Project\2026"
        mapped_selection = False
        mapped_old_rel = old_tree_rel
        if preserve_note_edit and old_tree_rel:
            if not old_tree_proj_path or _norm_path_lower(old_tree_proj_path) == _norm_path_lower(proj["path"]):
                mapped_selection = True
            else:
                mapped_proj = find_project_in_root_matching(root, old_tree_proj_path)
                if mapped_proj and _norm_path_lower(mapped_proj) == _norm_path_lower(proj["path"]):
                    mapped_selection = True

        kw = self.GetString(self.ID_SEARCH).strip().lower()
        fmode = self.GetInt32(self.ID_FILTER_MODE)
        show_full = self.GetBool(self.ID_CHK_FULLNAME)
        show_all = self.GetBool(self.ID_CHK_SHOW_ALL)
        proj_prefix = proj.get("prefix", "")
        rows = scan_cg_files(proj["path"])
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        cur_rel = self._get_doc_rel_in_proj(proj, doc).lower() if cur_full else ""
        target_rel = (keep_rel or cur_rel).lower()
        if preserve_note_edit and mapped_selection:
            # 配置变化刷新：按切换前选中的树行（项目+rel）保留；根切换时 rel 不变、项目已映射到新根
            target_rel = mapped_old_rel.lower()

        filtered = []
        match_pos = -1
        for idx, row in enumerate(rows):
            if fmode == 1 and row["star"] != "main":
                continue
            if fmode == 2 and row["star"] != "key":
                continue
            if fmode == 3 and not (row["star"] == "test" or row["isDraft"]):
                continue
            if kw:
                hay = f"{row['fileName']} {row['note']} {row['relPath']}".lower()
                if kw not in hay:
                    continue
            row["id"] = idx + 1
            row["displayName"] = format_cg_display_name(row["fileName"], proj_prefix, show_full)
            row["selected"] = False
            if target_rel and row["relPath"].lower() == target_rel:
                match_pos = len(filtered)
            filtered.append(row)

        if show_all:
            self._total_pages = 1
            self._tree_page = 0
            visible = filtered
            self.SetString(self.ID_TXT_PAGE, f"共{len(filtered)}个")
        else:
            self._total_pages = max(1, (len(filtered) + self.PAGE_SIZE - 1) // self.PAGE_SIZE)
            if not keep_page and match_pos >= 0:
                self._tree_page = match_pos // self.PAGE_SIZE
            self._tree_page = max(0, min(self._tree_page, self._total_pages - 1))
            start = self._tree_page * self.PAGE_SIZE
            visible = filtered[start : start + self.PAGE_SIZE]
            self.SetString(self.ID_TXT_PAGE, f"{self._tree_page + 1}/{self._total_pages}页 (共{len(filtered)})")

        selected_item = None
        for r in visible:
            if target_rel and r["relPath"].lower() == target_rel:
                r["selected"] = True
                selected_item = r
                break
        # 配置变化刷新时若原选中行在新列表/新根中不存在，不用其它行（尤其当前文档行）顶替
        allow_fallback = not (preserve_note_edit and mapped_selection and old_tree_rel)
        if not selected_item and allow_fallback and visible:
            visible[0]["selected"] = True
            selected_item = visible[0]
        selection_missing = bool(preserve_note_edit and old_tree_rel and selected_item is None)

        self.tree_items = visible
        if self.tree_gui:
            self.tree_gui.SetRoot(self.tree_items, self.tree_model, None)
            self.tree_gui.Refresh()
        self.LayoutChanged(self.ID_SCROLL_VIEW)

        if selected_item:
            new_key = self._note_action_key(proj["path"], selected_item.get("relPath", ""))
            keep_tree_ui = bool(
                preserve_note_edit
                and old_tree_dirty
                and old_tree_loaded_key
                and selected_item.get("relPath", "").lower() == target_rel
                and self._note_key_can_migrate(old_tree_loaded_key, new_key)
            )
            self._on_tree_select(selected_item)
            if keep_tree_ui:
                self.SetInt32(self.ID_TREE_STAR, self._star_to_idx(ui_star))
                self.SetString(self.ID_TREE_NOTE, ui_note)
                self._tree_loaded_key = new_key
                self._tree_loaded_star = old_tree_loaded_star
                self._tree_loaded_note = old_tree_loaded_note
        elif selection_missing:
            if preserve_note_edit and old_tree_dirty:
                # 原选中行在新根目录/当前列表不存在：保留未保存输入与基线 key，等待用户重新选择目标
                pending_key = self._note_action_key(proj["path"], mapped_old_rel) if mapped_selection else old_tree_loaded_key
                self._tree_loaded_key = pending_key
                self._tree_loaded_star = old_tree_loaded_star
                self._tree_loaded_note = old_tree_loaded_note
                self.SetString(self.ID_TREE_SEL_NAME, f"原选中文件在当前列表未找到（保留未保存备注）：{old_tree_file_name or mapped_old_rel}")
            else:
                self.SetString(self.ID_TREE_SEL_NAME, "未选中工程（原选中文件不在当前列表）")
                self.SetInt32(self.ID_TREE_STAR, 0)
                self.SetString(self.ID_TREE_NOTE, "")
                self._tree_loaded_key = self._note_action_key(proj["path"], mapped_old_rel) if mapped_selection else ""
                self._tree_loaded_star = ""
                self._tree_loaded_note = ""
        elif preserve_note_edit and old_tree_dirty:
            # 列表为空/未找到行但仍有未保存输入：保留内容，不静默丢弃
            pending_key = self._note_action_key(proj["path"], mapped_old_rel) if mapped_selection else old_tree_loaded_key
            self._tree_loaded_key = pending_key
            self._tree_loaded_star = old_tree_loaded_star
            self._tree_loaded_note = old_tree_loaded_note
            self.SetString(self.ID_TREE_SEL_NAME, f"原选中文件在当前列表未找到（保留未保存备注）：{old_tree_file_name or mapped_old_rel}")
        else:
            self.SetString(self.ID_TREE_SEL_NAME, "未选中工程")
            self.SetInt32(self.ID_TREE_STAR, 0)
            self.SetString(self.ID_TREE_NOTE, "")
            self._tree_loaded_key = ""
            self._tree_loaded_star = ""
            self._tree_loaded_note = ""

    def _normalize_star(self, star):
        return star if star in ("main", "key", "test") else ""

    def _star_display_label(self, star):
        if star == "main":
            return "★主工程"
        if star == "key":
            return "☆重点"
        if star == "test":
            return "测试"
        return "普通"

    def _note_action_key(self, proj_path, rel_path):
        r = (rel_path or "").replace("/", "\\").lstrip("\\").lower()
        return os.path.normpath(proj_path or "").lower() + "|" + r

    def _read_disk_note_for_rel(self, proj_path, rel_path):
        notes = load_project_notes(proj_path)
        rel = (rel_path or "").replace("/", "\\").lstrip("\\").lower()
        for it in notes.get("items", []):
            if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() == rel:
                return self._normalize_star(it.get("star", "")), (it.get("note", "") or "").strip()
        return "", ""

    def _get_cur_note_ui(self):
        ui_star = self._normalize_star(self._idx_to_star(self.GetInt32(self.ID_CUR_STAR)))
        ui_note = (self.GetString(self.ID_CUR_NOTE) or "").strip()
        return ui_star, ui_note

    def _set_cur_note_fields(self, star, note):
        self.SetInt32(self.ID_CUR_STAR, self._star_to_idx(self._normalize_star(star)))
        self.SetString(self.ID_CUR_NOTE, note or "")

    def _sync_current_note_before_action(self, proj, rel_path, interactive):
        """动作前轻量重读当前工程备注，返回 (proceed, star, note, changed)。

        interactive=True（存备注）：干净字段采用磁盘最新；用户改过的字段若磁盘也变了则询问，
        确认才覆盖，取消则载入磁盘最新内容。
        interactive=False（存工程/渲染）：只把干净字段更新为磁盘最新，用户输入保留、不打断动作。
        """
        if not proj:
            return True, "", "", False
        target_key = self._note_action_key(proj["path"], rel_path)
        disk_star, disk_note = self._read_disk_note_for_rel(proj["path"], rel_path)
        ui_star, ui_note = self._get_cur_note_ui()
        same_target = (self._loaded_key == target_key)
        base_star = self._normalize_star(self._loaded_star)
        base_note = (self._loaded_note or "").strip()
        ui_note_changed = (ui_note != base_note)
        ui_star_changed = (ui_star != base_star)
        if not same_target:
            if not ui_note_changed and not ui_star_changed:
                self._set_cur_note_fields(disk_star, disk_note)
                self._loaded_key = target_key
                self._loaded_star = disk_star
                self._loaded_note = disk_note
                return True, disk_star, disk_note, True
            if interactive:
                msg = (
                    "当前 C4D 工程或所属项目已经切换，面板里的备注/标记还没有保存。\n\n"
                    "磁盘上当前工程的最新内容：\n"
                    f"标记：{self._star_display_label(disk_star)}\n"
                    f"备注：{disk_note or '（空）'}\n\n"
                    "点“是”：把面板里的内容保存到当前工程（覆盖最新内容）。\n"
                    "点“否”：放弃面板里的改动，改为载入最新内容。"
                )
                try:
                    overwrite = bool(c4d.gui.QuestionDialog(msg))
                except Exception:
                    overwrite = False
                if overwrite:
                    self._loaded_key = target_key
                    self._loaded_star = disk_star
                    self._loaded_note = disk_note
                    return True, ui_star, ui_note, True
                self._set_cur_note_fields(disk_star, disk_note)
                self._loaded_key = target_key
                self._loaded_star = disk_star
                self._loaded_note = disk_note
                return False, disk_star, disk_note, True
            return True, ui_star, ui_note, False

        note_dirty = (ui_note != base_note)
        star_dirty = (ui_star != base_star)
        note_conflict = note_dirty and (disk_note != base_note)
        star_conflict = star_dirty and (disk_star != base_star)
        if interactive and (note_conflict or star_conflict):
            lines = []
            if star_conflict:
                lines.append(f"标记：{self._star_display_label(disk_star)}")
            if note_conflict:
                lines.append(f"备注：{disk_note or '（空）'}")
            what = "标记和备注" if (star_conflict and note_conflict) else ("标记" if star_conflict else "备注")
            msg = (
                f"当前工程的{what}刚在其他软件里更新过。\n\n"
                "磁盘上的最新内容：\n" + "\n".join(lines) + "\n\n"
                "点“是”：用面板里的内容覆盖最新内容。\n"
                "点“否”：放弃面板里的改动，载入最新内容。"
            )
            try:
                overwrite = bool(c4d.gui.QuestionDialog(msg))
            except Exception:
                overwrite = False
            if not overwrite:
                self._set_cur_note_fields(disk_star, disk_note)
                self._loaded_key = target_key
                self._loaded_star = disk_star
                self._loaded_note = disk_note
                return False, disk_star, disk_note, True
        next_star = ui_star if star_dirty else disk_star
        next_note = ui_note if note_dirty else disk_note
        if not star_dirty:
            if disk_star != ui_star:
                self.SetInt32(self.ID_CUR_STAR, self._star_to_idx(disk_star))
            self._loaded_star = disk_star
        if not note_dirty:
            if disk_note != ui_note:
                self.SetString(self.ID_CUR_NOTE, disk_note)
            self._loaded_note = disk_note
        self._loaded_key = target_key
        return True, next_star, next_note, (disk_star != base_star or disk_note != base_note)

    def refresh_current_doc_note(self, preserve_edit=False):
        proj = self._get_selected_project()
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        ui_dirty = False
        if preserve_edit:
            try:
                ui_star, ui_note = self._get_cur_note_ui()
                base_star = self._normalize_star(self._loaded_star)
                base_note = (self._loaded_note or "").strip()
                ui_dirty = (ui_star != base_star) or (ui_note != base_note)
            except Exception:
                ui_dirty = False
        if not proj or not cur_full:
            if preserve_edit and ui_dirty:
                # 配置变化刷新：保留用户尚未保存的备注/星标输入
                return
            self.SetInt32(self.ID_CUR_STAR, 0)
            self.SetString(self.ID_CUR_NOTE, "")
            self._loaded_note = ""
            self._loaded_star = ""
            self._loaded_key = ""
            self.SetString(self.ID_STATUS, "未保存工程（存后可写备注）")
            return
        rel = self._get_doc_rel_in_proj(proj, doc).lower()
        target_key = self._note_action_key(proj["path"], rel)
        if preserve_edit and ui_dirty:
            # 配置变化刷新：保留用户尚未保存的备注/星标输入；仅当同一项目或物理文档项目根切换重映射时迁移基线 key
            if self._loaded_key and self._note_key_can_migrate(self._loaded_key, target_key):
                self._loaded_key = target_key
            return
        notes = load_project_notes(proj["path"])
        match = None
        for it in notes.get("items", []):
            if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() == rel:
                match = it
                break
        if match:
            star = self._normalize_star(match.get("star", ""))
            self.SetInt32(self.ID_CUR_STAR, self._star_to_idx(star))
            self.SetString(self.ID_CUR_NOTE, match.get("note", ""))
            self._loaded_note = (match.get("note", "") or "").strip()
            self._loaded_star = star
            self._loaded_key = target_key
            lbl = "★主工程" if star == "main" else ("☆重点" if star == "key" else ("测试" if star == "test" else "已备注"))
            self.SetString(self.ID_STATUS, f"当前：{lbl}")
        else:
            self.SetInt32(self.ID_CUR_STAR, 0)
            self.SetString(self.ID_CUR_NOTE, "")
            self._loaded_note = ""
            self._loaded_star = ""
            self._loaded_key = target_key
            self.SetString(self.ID_STATUS, f"当前：{os.path.basename(cur_full)}")

    def refresh_state(self, preserve_note_edit=False):
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        prev_full = self._last_doc_fullpath
        doc_changed = (cur_full != prev_full)
        if doc_changed and prev_full is not None:
            self._clear_feedback()
        self._last_doc_fullpath = cur_full
        report_current_engineering_from_doc(doc)
        prev_sel = self._get_selected_project()
        prev_sel_path = prev_sel.get("path", "") if prev_sel else ""
        prev_manual = self._manual_proj_path or ""
        prev_root = self.cfg.get("projectsRoot", "") if isinstance(self.cfg, dict) else ""
        self.cfg = load_global_config()
        root = self.cfg.get("projectsRoot") or r"D:\Project\2026"
        root_changed = bool(prev_root) and _norm_path_lower(prev_root) != _norm_path_lower(root)
        self.projects = list_managed_projects(self.cfg)
        self.FreeChildren(self.ID_PROJ)
        self.AddChild(self.ID_PROJ, 0, "（请选择项目...）")

        det_obj = resolve_project_detection(self.cfg, find_project_from_doc(doc))
        detected = det_obj["path"] if det_obj else ""
        detected_remapped = bool(det_obj and det_obj.get("remapped"))
        # RC26：当前工程所属项目若不在项目根目录列表里（如工程被移到别处），
        # 也加入下拉列表并按它选中，绝不回退到上一个项目。
        # 根目录切换时：当前工程仍在旧根但新根有同名/同编号项目，detected 已重映射到新根项目。
        ensure_project_listed(self.projects, detected)
        # 规则：手动选择只在配置变化刷新（且当前文档未切换）时保留；
        # 首次加载 / 真正切文档 / 用户主动刷新 / 动作前根切换但无手动选择时，仍走自动识别与根切换重映射优先级。
        preserve_manual = bool(preserve_note_edit and not doc_changed and prev_manual)
        manual_mode = ""
        carried_over = False
        target = ""
        if preserve_manual:
            manual_src = prev_manual
            if root_changed:
                remapped_manual = find_project_in_root_matching(root, manual_src)
                if remapped_manual:
                    target = remapped_manual
                    manual_mode = "remapped"
                else:
                    target = manual_src
                    manual_mode = "unmatched"
            else:
                target = manual_src
                manual_mode = "kept"
            self._manual_proj_path = target
            ensure_project_listed(self.projects, target)
        else:
            self._manual_proj_path = ""
            last_path = self.cfg.get("lastProjectPath", "")
            if last_path and not is_path_inside_dir(last_path, root):
                last_path = find_project_in_root_matching(root, last_path) or ""
            target = detected or last_path or ""
            if not detected and not target and prev_sel_path and root_changed:
                # 根目录切换且桌面端清空了 lastProjectPath：沿用切换前选中项目在新根下的同名/同编号对应项目
                remapped_sel = find_project_in_root_matching(root, prev_sel_path)
                if remapped_sel:
                    target = remapped_sel
                    carried_over = True
        sel_idx = 0
        for idx, p in enumerate(self.projects):
            self.AddChild(self.ID_PROJ, idx + 1, p["name"])
            if target and os.path.normpath(p["path"]).lower() == os.path.normpath(target).lower():
                sel_idx = idx + 1
        self.SetInt32(self.ID_PROJ, sel_idx)
        if sel_idx > 0:
            active_proj = self.projects[sel_idx - 1]
            self.SetString(self.ID_PREFIX, active_proj["prefix"])
            target_is_detected = bool(detected and _norm_path_lower(active_proj["path"]) == _norm_path_lower(detected))
            if preserve_manual and not target_is_detected:
                if manual_mode == "remapped":
                    self.SetString(self.ID_PROJ_BADGE, "来源：手动所选项目（已按当前根目录匹配；新工程请核对）")
                elif manual_mode == "unmatched":
                    self.SetString(self.ID_PROJ_BADGE, "来源：手动所选项目（当前根目录未找到匹配，保留原项目；新工程请核对）")
                else:
                    self.SetString(self.ID_PROJ_BADGE, "来源：手动所选项目（仅当前 C4D 面板切换，不影响其他软件）")
            elif detected:
                if detected_remapped:
                    self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已按当前根目录匹配）")
                else:
                    self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已识别）")
            elif carried_over:
                self.SetString(self.ID_PROJ_BADGE, "来源：沿用原选中项目（已按当前根目录匹配，新工程请核对）")
            else:
                self.SetString(self.ID_PROJ_BADGE, "来源：桌面端全局激活项目（新工程请核对）")
        else:
            self._manual_proj_path = ""
            self.SetString(self.ID_PREFIX, "")
            if self.projects:
                self.SetString(self.ID_PROJ_BADGE, "无全局激活项目：请先在上方选项目或点【新建】")
            else:
                self.SetString(self.ID_PROJ_BADGE, "未找到项目，请点【新建】创建或关联")
                self.SetString(self.ID_STATUS, "请先用桌面助手建项/关联")

        self.SetString(self.ID_AUTHOR, self.cfg.get("defaultAuthor", ""))
        self._sync_name_fields(doc, doc_changed)
        keep_note_edit = bool(preserve_note_edit and not doc_changed)
        self.refresh_current_doc_note(preserve_edit=keep_note_edit)
        self.refresh_tree_list(preserve_note_edit=keep_note_edit)
        self._preview_key = None
        self._update_save_preview()
        self._update_render_preview()
        self._update_current_doc_badge()
        self._applied_config_sig = current_config_signature()
        # 项目列表/下拉选中已更新：按最新选中项目刷新状态里的 projectPath/projectName
        try:
            report_current_engineering_from_doc(doc, force=True)
        except Exception:
            pass

    def _get_selected_project(self):
        if not self.projects:
            return None
        idx = self.GetInt32(self.ID_PROJ)
        if 1 <= idx <= len(self.projects):
            return self.projects[idx - 1]
        return None

    def _compute_render_target(self, content_name=None):
        proj = self._get_selected_project()
        if not proj:
            return None, None
        rules = load_spec_rules()
        rule = get_naming_rule(rules, "CG_RENDER_DIR")
        default_c = (rule.get("defaultContent") if rule else None) or "场景渲染"
        if content_name is None:
            content_name = self.GetString(self.ID_REN_CONTENT)
        if get_current_naming_mode("output") == "simple":
            td, px, _c, _s = build_simple_render_target(proj["path"], content_name, default_c, rule, proj.get("prefix", ""))
            return td, px
        content = sanitize_name(content_name) or default_c
        today = datetime.datetime.now().strftime("%Y%m%d")
        vars_dict = {"P": proj.get("prefix", ""), "O": content, "V": "V01", "D": today, "A": sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名", "R": "1080p", "SEQ": "01"}
        dir_tpl = (rule.get("dir") if rule else r"04_CG三维工程\04_渲染序列_RENDER\{D}_{O}_{SEQ}").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
        file_tpl = (rule.get("template") if rule else "{O}_{SEQ}_")
        if "{SEQ}" in dir_tpl:
            segs = dir_tpl.split(os.sep)
            before = [expand_spec_template(s, vars_dict) for s in segs[:next(i for i, s in enumerate(segs) if "{SEQ}" in s)]]
            scan_parent = os.path.join(proj["path"], *before) if before else proj["path"]
            vars_dict["SEQ"] = get_next_date_seq(scan_parent, today)
            target_dir = os.path.join(proj["path"], expand_spec_template(dir_tpl, vars_dict))
        else:
            target_dir = os.path.join(proj["path"], expand_spec_template(dir_tpl, vars_dict))
            if "{SEQ}" in file_tpl:
                vars_dict["SEQ"] = get_next_date_seq(target_dir, today)
        prefix = os.path.join(target_dir, expand_spec_template(file_tpl, vars_dict) + (rule.get("defaultExt") or ""))
        return target_dir, prefix

    def _update_render_preview(self):
        _, prefix = self._compute_render_target()
        self.SetString(self.ID_REN_PREVIEW, prefix or "请先在【项目设置】选项目")

    def _open_desktop_tool(self):
        tool_root = get_tool_root()
        if not tool_root:
            c4d.gui.MessageDialog("未定位到 ProjectSpecTool 工具目录。\n请先手动运行一次《项目规范助手.exe》或执行一键安装脚本。")
            return
        # RC26：v3 桌面端部署后工具目录是 <安装目录>/resources/plugin-src，exe 在往上两级
        exe_candidates = [
            os.path.join(tool_root, "项目规范助手.exe"),
            os.path.normpath(os.path.join(tool_root, "..", "..", "项目规范助手.exe")),
        ]
        bat_path = os.path.join(tool_root, "启动项目规范助手.bat")
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        for exe_path in exe_candidates:
            if os.path.exists(exe_path):
                subprocess.Popen([exe_path], cwd=os.path.dirname(exe_path))
                return
        if os.path.exists(bat_path):
            subprocess.Popen(["cmd.exe", "/c", bat_path], cwd=tool_root, creationflags=flags)
        else:
            c4d.gui.MessageDialog(f"找不到桌面端启动程序：\n{exe_candidates[0]}")

    def _update_save_preview(self):
        proj = self._get_selected_project()
        if not proj:
            self.SetString(self.ID_SAVE_PREVIEW, "")
            return
        prefix = sanitize_name(self.GetString(self.ID_PREFIX)) or "项目"
        scene = sanitize_name(self.GetString(self.ID_SCENE)) or "主场景"
        author = sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名"
        naming_mode_now = get_current_naming_mode("engineering")
        key = (proj["path"], prefix, scene, author, naming_mode_now)
        if key == self._preview_key:
            return
        self._preview_key = key
        rules = load_spec_rules()
        cg_rule = get_naming_rule(rules, "CG_PROJ")
        today = datetime.datetime.now().strftime("%Y%m%d")
        try:
            if naming_mode_now == "simple":
                simple_name = os.path.basename(build_cg_target(proj["path"], "major", prefix, scene, author, cg_rule, today))
                self.SetString(self.ID_SAVE_PREVIEW, f"下次保存（简洁命名）：{simple_name}")
            else:
                major = os.path.basename(build_cg_target(proj["path"], "major", prefix, scene, author, cg_rule, today))
                minor = os.path.basename(build_cg_target(proj["path"], "minor", prefix, scene, author, cg_rule, today))
                self.SetString(self.ID_SAVE_PREVIEW, f"正式版：{major}    小版：{minor}")
        except Exception:
            self.SetString(self.ID_SAVE_PREVIEW, "")

    def _save_project(self, mode):
        if self._save_busy or self._render_busy:
            self._set_feedback("info", "【保存工程】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板")
            return
        self._save_busy = True
        self._set_busy_controls(True)
        mode_lbl = {"minor": "小版本 (+0.1)", "major": "正式版 (V+1)", "vf": "最终版 (VF)", "draft": "测试草稿"}.get(mode, mode)
        try:
            try:
                self._ensure_config_fresh()
            except Exception:
                pass
            doc = c4d.documents.GetActiveDocument()
            proj = self._get_selected_project()
            if not proj:
                self._set_feedback("error", "【保存失败】未选择项目\n请先在顶部下拉框选择项目或点【新建】。")
                c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目（或点【新建】创建项目）。")
                return
            self._detect_name_edits()
            rules = load_spec_rules()
            cg_rule = get_naming_rule(rules, "CG_PROJ")
            default_c = (cg_rule.get("defaultContent") if cg_rule else None) or "主场景"
            prefix = sanitize_name(self.GetString(self.ID_PREFIX)) or "项目"
            author = sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名"
            scene = sanitize_name(self.GetString(self.ID_SCENE)) or default_c
            today = datetime.datetime.now().strftime("%Y%m%d")

            det_obj = resolve_project_detection(self.cfg, find_project_from_doc(doc))
            detected = det_obj["path"] if det_obj else ""
            detected_remapped = bool(det_obj and det_obj.get("remapped"))
            in_proj = bool(detected and os.path.normpath(detected).lower() == os.path.normpath(proj["path"]).lower())
            naming_mode_now = get_current_naming_mode("engineering")
            hint = "简洁命名：内容名_MMDD（同一天同一内容名自动递增 _2、_3…，不会覆盖已有文件）。" if naming_mode_now == "simple" else "版本号由保存按钮自动计算，不需要写进工程名。"
            if not in_proj:
                hint = f"当前工程尚未保存或不在所选项目内，保存后会归入【{proj['name']}】。\n" + hint

            def compute(name):
                if naming_mode_now == "simple":
                    sc = simple_content_name(name, simple_prefixes_for_project(proj["path"], prefix), default_c)
                else:
                    sc = sanitize_name(name) or default_c
                tp = build_cg_target(proj["path"], mode, prefix, sc, author, cg_rule, today)
                return {
                    "name": sc,
                    "targetPath": tp,
                    "fileName": os.path.basename(tp),
                    "dir": os.path.dirname(tp),
                    "exists": os.path.exists(tp),
                }

            # 防重复：同一文档短时间内再次保存先确认，点“否”不保存、不生成新文件
            cur_doc_key = self._norm_doc_key(doc) or (os.path.normpath(self._last_doc_fullpath).lower() if self._last_doc_fullpath else "")
            last = self._last_save
            if last and cur_doc_key and last.get("doc_key") == cur_doc_key:
                try:
                    elapsed = time.time() - float(last.get("time", 0))
                except Exception:
                    elapsed = 9999
                if 0 <= elapsed <= RECENT_SAVE_CONFIRM_SECONDS:
                    predicted = compute(scene)
                    try:
                        proceed = bool(c4d.gui.QuestionDialog(
                            "刚才已保存为：\n  %s\n\n再次保存会生成：\n  %s\n目录：%s\n\n"
                            "确定继续保存吗？\n如果刚才已经保存成功，请点“否”取消，以免生成多余版本。"
                            % (last.get("file_name", ""), predicted["fileName"], predicted["dir"])
                        ))
                    except Exception:
                        proceed = False
                    if not proceed:
                        self._set_feedback("info", "已取消再次保存（刚才已保存为：%s）。" % last.get("file_name", ""))
                        return

            self._set_feedback("info", "【保存工程】请在弹出的命名窗口确认文件名与目录（确认后才会写入磁盘）")
            dlg = SaveNameDialog(f"保存工程 · {mode_lbl}", "工程名：", scene, hint, compute, "保存")
            dlg.Open(c4d.DLG_TYPE_MODAL, 0, -1, -1, 560, 260)
            # RC26：空名称 = 使用默认工程名继续（取消时 result 为 None）
            if dlg.result is None:
                self._set_feedback("info", "【已取消】未保存工程")
                return

            try:
                self._ensure_config_fresh()
            except Exception:
                pass
            proj = self._get_selected_project()
            if not proj:
                self._set_feedback("error", "【保存失败】未选择项目\n请先在顶部下拉框选择项目或点【新建】。")
                c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目（或点【新建】创建项目）。")
                return
            prefix = sanitize_name(self.GetString(self.ID_PREFIX)) or "项目"
            det_obj = resolve_project_detection(self.cfg, find_project_from_doc(doc))
            detected = det_obj["path"] if det_obj else ""
            detected_remapped = bool(det_obj and det_obj.get("remapped"))
            # 模态确认期间配置可能已变化（如命名模式/根目录）：重读后再计算目标文件名
            naming_mode_now = get_current_naming_mode("engineering")
            info = compute(dlg.result)
            scene = info["name"]
            self.SetString(self.ID_SCENE, scene)
            self._scene_edited = True
            self._auto_scene = scene
            target = info["targetPath"]
            fn = info["fileName"]

            old_rel = ""
            cur_full = self._get_doc_fullpath(doc)
            if cur_full:
                old_rel = self._get_doc_rel_in_proj(proj, doc)
                try:
                    self._sync_current_note_before_action(proj, old_rel, False)
                except Exception:
                    pass

            err_msg = ""
            try:
                os.makedirs(os.path.dirname(target), exist_ok=True)
                ok = bool(c4d.documents.SaveDocument(doc, target, c4d.SAVEDOCUMENTFLAGS_0, c4d.FORMAT_C4DEXPORT))
            except Exception as exc:
                ok = False
                err_msg = str(exc)
            if ok and not os.path.exists(target):
                ok = False
                err_msg = "保存后未找到目标文件"
            if not ok:
                reason = err_msg or "SaveDocument 返回失败"
                self._set_feedback("error", f"【保存失败】{fn}\n{reason}\n请检查磁盘空间、权限或路径是否被占用。")
                c4d.gui.MessageDialog(f"保存失败：{fn}\n{reason}\n请检查权限或路径。")
                return

            try:
                src_proj_path = find_project_from_doc(doc) or proj["path"]
                ledger_src = _ledger_source_for_fullpath(src_proj_path, cur_full, "C4D") if cur_full else None
                ledger_evt = _ledger_make_save_event(proj["path"], mode, ledger_src, target)
                if ledger_evt:
                    _ledger_append_events(proj["path"], [ledger_evt])
            except Exception:
                pass

            doc.SetDocumentPath(os.path.dirname(target))
            doc.SetDocumentName(os.path.basename(target))
            self._last_doc_fullpath = target
            report_current_engineering_from_doc(doc, force=True)
            self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已识别）")
            author_val = self.GetString(self.ID_AUTHOR).strip()
            if author_val and author_val != self.cfg.get("defaultAuthor", ""):
                try:
                    self._save_cfg_field_and_mark_applied("defaultAuthor", author_val)
                except Exception:
                    pass

            rel = _get_rel_path_in_project(proj["path"], target)
            owner_ok = self._note_key_belongs_to_project(self._loaded_key, proj["path"])
            if owner_ok:
                star_val = self._idx_to_star(self.GetInt32(self.ID_CUR_STAR))
                ui_note_raw = (self.GetString(self.ID_CUR_NOTE) or "").strip()
                loaded_note_trim = (self._loaded_note or "").strip()
                note_str = "" if ui_note_raw == loaded_note_trim else ui_note_raw
            else:
                # 面板未保存备注/星标归属其他项目（非当前保存项目及其根切换重映射）：绝不写入本项目
                star_val = ""
                ui_note_raw = ""
                loaded_note_trim = ""
                note_str = ""
            legacy_note = ""
            if owner_ok and old_rel and old_rel.lower() != rel.lower():
                try:
                    # 重映射工程保存进新根后：旧根相对路径的备注条目从新项目中移除，避免孤儿条目
                    if not os.path.exists(os.path.join(proj["path"], old_rel)):
                        _old_star, old_note = self._read_disk_note_for_rel(proj["path"], old_rel)
                        legacy_note = old_note
                        upsert_project_note(proj["path"], old_rel, "CG", "", "")
                except Exception:
                    legacy_note = ""
            if owner_ok and not note_str and legacy_note and ui_note_raw == loaded_note_trim:
                note_str = legacy_note
            if owner_ok and star_val and old_rel and old_rel.lower() != rel.lower():
                clear_star_for_rel(proj["path"], old_rel)
            if owner_ok and star_val == "main":
                clear_main_except(proj["path"], rel)
            if owner_ok and (star_val or note_str):
                upsert_project_note(proj["path"], rel, "CG", star_val, note_str)

            self.refresh_current_doc_note()
            self.refresh_tree_list()
            self._preview_key = None
            self._update_save_preview()
            c4d.EventAdd()
            self.SetString(self.ID_STATUS, f"已保存：{fn}")
            dir_label = format_dir_label(proj["path"], target, False)
            now_str = datetime.datetime.now().strftime("%H:%M:%S")
            self._set_feedback(
                "success",
                f"【已保存 · {mode_lbl}】{fn}\n目录：{dir_label or '（未知目录）'} · {now_str}",
            )
            self._last_save = {
                "doc_key": os.path.normpath(target).lower(),
                "time": time.time(),
                "file_name": fn,
                "path": target,
                "mode": mode,
            }
            self._update_current_doc_badge()
        except Exception as exc:
            self._set_feedback("error", f"【保存失败】{mode_lbl}\n{exc}")
            try:
                c4d.gui.MessageDialog(f"保存失败：\n{exc}")
            except Exception:
                pass
        finally:
            self._save_busy = False
            self._set_busy_controls(self._save_busy or self._render_busy)

    def _save_current_note(self):
        try:
            self._ensure_config_fresh()
        except Exception:
            pass
        doc = c4d.documents.GetActiveDocument()
        proj = self._get_selected_project()
        cur_full = self._get_doc_fullpath(doc)
        if not proj or not cur_full:
            c4d.gui.MessageDialog("请先保存当前 C4D 工程，再保存备注。")
            return
        rel = self._get_doc_rel_in_proj(proj, doc)
        proceed, star_val, note_val, _changed = self._sync_current_note_before_action(proj, rel, True)
        if not proceed:
            self.refresh_current_doc_note()
            self.refresh_tree_list(keep_rel=rel)
            self.SetString(self.ID_STATUS, "已载入别处的最新内容，未覆盖")
            return
        upsert_project_note(proj["path"], rel, "CG", star_val, note_val)
        self.refresh_current_doc_note()
        self.refresh_tree_list(keep_rel=rel)
        self.SetString(self.ID_STATUS, f"已存备注：{os.path.basename(cur_full)}")

    def _save_tree_item_note(self):
        try:
            self._ensure_config_fresh()
        except Exception:
            pass
        proj = self._get_selected_project()
        item = self._get_selected_tree_item()
        if not proj or not item:
            c4d.gui.MessageDialog("请先在列表里点选一个工程文件。")
            return
        target_key = self._note_action_key(proj["path"], item.get("relPath", ""))
        if self._tree_loaded_key and not self._note_key_can_migrate(self._tree_loaded_key, target_key):
            # 原选中行已因配置/根目录变化失效或未映射到当前行：不把未保存备注写到其他文件
            c4d.gui.MessageDialog(
                "原选中的工程文件与当前列表行不一致，未保存的备注/标记没有写入任何文件。\n"
                "请重新在列表里选择目标文件后再保存（若原文件仍在旧根目录，可切回原项目保存）。"
            )
            self.SetString(self.ID_STATUS, "原选中工程已变化，未写入备注")
            return
        ui_star = self._normalize_star(self._idx_to_star(self.GetInt32(self.ID_TREE_STAR)))
        ui_note = (self.GetString(self.ID_TREE_NOTE) or "").strip()
        proceed, star_val, note_val = self._sync_tree_note_before_save(proj, item, ui_star, ui_note)
        if not proceed:
            self.refresh_current_doc_note()
            self.refresh_tree_list(keep_rel=item["relPath"])
            self.SetString(self.ID_STATUS, "已载入别处的最新标记与备注，未覆盖")
            return
        upsert_project_note(proj["path"], item["relPath"], "CG", star_val, note_val)
        self.refresh_current_doc_note(preserve_edit=True)
        self.refresh_tree_list(keep_rel=item["relPath"])

    def _confirm_popup_note(self, text):
        """大窗编辑确认：写入弹窗打开时记住的目标行（项目路径+rel），目标失效时明确提示不写错行。"""
        target = self._popup_note_target
        if not isinstance(target, dict):
            return
        try:
            self._ensure_config_fresh()
        except Exception:
            pass
        rel = target.get("rel", "")
        file_name = target.get("file_name", "") or os.path.basename(rel or "")
        resolved_proj = self._resolve_note_target_project_path(target.get("proj_path", ""))
        invalid_reason = ""
        if not resolved_proj or not rel:
            invalid_reason = "原目标项目已失效（可能已切换根目录且新根无对应项目）"
        elif not os.path.isfile(os.path.join(resolved_proj, rel)):
            invalid_reason = "原目标文件不存在（可能已切换根目录且新根无对应文件）"
        if invalid_reason:
            self._set_feedback(
                "error",
                f"【备注未保存】{file_name}\n{invalid_reason}。\n本次备注没有写入任何文件，请重新在列表里选择目标文件。",
            )
            self.SetString(self.ID_STATUS, "原目标已失效，未写入备注")
            c4d.gui.MessageDialog(
                f"{invalid_reason}：\n{file_name}\n\n本次备注没有写入任何文件。\n请重新在列表里选择目标文件后再编辑保存。"
            )
            return
        ui_note = (text or "").strip()
        target_key = self._note_action_key(resolved_proj, rel)
        same_target = bool(self._tree_loaded_key == target_key)
        current_ui_matches = same_target or self._note_key_can_migrate(self._tree_loaded_key, target_key)
        if current_ui_matches:
            ui_star = self._normalize_star(self._idx_to_star(self.GetInt32(self.ID_TREE_STAR)))
        else:
            ui_star = self._normalize_star(target.get("ui_star", ""))
        base_star = self._normalize_star(target.get("base_star", ""))
        base_note = (target.get("base_note", "") or "").strip()
        disk_star, disk_note = self._read_disk_note_for_rel(resolved_proj, rel)
        star_dirty = (ui_star != base_star)
        note_dirty = (ui_note != base_note)
        star_conflict = star_dirty and (disk_star != base_star)
        note_conflict = note_dirty and (disk_note != base_note)
        if star_conflict or note_conflict:
            lines = []
            if star_conflict:
                lines.append(f"标记：{self._star_display_label(disk_star)}")
            if note_conflict:
                lines.append(f"备注：{disk_note or '（空）'}")
            what = "标记和备注" if (star_conflict and note_conflict) else ("标记" if star_conflict else "备注")
            msg = (
                f"这个工程的{what}刚在其他软件里更新过。\n\n"
                "磁盘上的最新内容：\n" + "\n".join(lines) + "\n\n"
                "点“是”：用面板里的内容覆盖最新内容。\n"
                "点“否”：放弃面板里的改动，载入最新内容。"
            )
            try:
                overwrite = bool(c4d.gui.QuestionDialog(msg))
            except Exception:
                overwrite = False
            if not overwrite:
                if current_ui_matches:
                    if same_target:
                        self.SetInt32(self.ID_TREE_STAR, self._star_to_idx(disk_star))
                        self.SetString(self.ID_TREE_NOTE, disk_note)
                    self._tree_loaded_key = target_key
                    self._tree_loaded_star = disk_star
                    self._tree_loaded_note = disk_note
                self.SetString(self.ID_STATUS, "已载入别处的最新标记与备注，未覆盖")
                return
        next_star = ui_star if star_dirty else disk_star
        next_note = ui_note if note_dirty else disk_note
        upsert_project_note(resolved_proj, rel, "CG", next_star, next_note)
        if current_ui_matches:
            self._tree_loaded_key = target_key
            self._tree_loaded_star = next_star
            self._tree_loaded_note = next_note
            self.SetInt32(self.ID_TREE_STAR, self._star_to_idx(next_star))
            self.SetString(self.ID_TREE_NOTE, next_note)
        cur_proj = self._get_selected_project()
        if cur_proj and _norm_path_lower(cur_proj.get("path", "")) == _norm_path_lower(resolved_proj):
            self.refresh_current_doc_note(preserve_edit=True)
            self.refresh_tree_list(keep_rel=rel, preserve_note_edit=True)
        self.SetString(self.ID_STATUS, f"已存备注：{file_name}")

    def _open_tree_item(self):
        try:
            self._ensure_config_fresh()
        except Exception:
            pass
        item = self._get_selected_tree_item()
        if not item:
            c4d.gui.MessageDialog("请先在列表里点选一个工程文件。")
            return
        self._confirm_and_open_item(item)

    def _apply_render(self):
        if self._save_busy or self._render_busy:
            self._set_feedback("info", "【输出】正在处理上一次操作，请稍候再试；若长时间无响应请重开面板")
            return
        self._render_busy = True
        self._set_busy_controls(True)
        try:
            try:
                self._ensure_config_fresh()
            except Exception:
                pass
            doc = c4d.documents.GetActiveDocument()
            proj = self._get_selected_project()
            if not proj:
                self._set_feedback("error", "【输出失败】未选择项目\n请先在顶部下拉框选择项目或点【新建】。")
                c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目（或点【新建】创建项目）。")
                return
            self._detect_name_edits()
            rules = load_spec_rules()
            rule = get_naming_rule(rules, "CG_RENDER_DIR")
            default_c = (rule.get("defaultContent") if rule else None) or "场景渲染"
            initial = sanitize_name(self.GetString(self.ID_REN_CONTENT)) or default_c
            cur_full = self._get_doc_fullpath(doc)
            if cur_full:
                try:
                    self._sync_current_note_before_action(proj, self._get_doc_rel_in_proj(proj, doc), False)
                except Exception:
                    pass

            naming_mode_now = get_current_naming_mode("output")

            def compute(name):
                if naming_mode_now == "simple":
                    clean = simple_content_name(name, simple_prefixes_for_project(proj["path"], proj.get("prefix", "")), default_c)
                else:
                    clean = sanitize_name(name) or default_c
                td, px = self._compute_render_target(clean)
                return {
                    "name": clean,
                    "targetPath": px or "",
                    "fileName": (os.path.basename(px or "") or "") + "<帧号>",
                    "dir": td or "",
                    "exists": False,
                }

            render_hint = "简洁命名：内容名_MMDD（同一天同一内容名自动递增 _2、_3…，不覆盖已有目录）；自动建立内容目录与序列前缀。" if naming_mode_now == "simple" else "渲染序列会按日期和序号自动建立目录，不需要手动写序号。"
            self._set_feedback("info", "【输出命名】请在弹出的命名窗口确认输出目录与文件名（确认后才会写入渲染队列）")
            dlg = SaveNameDialog("输出命名 · CG 渲染序列", "渲染名：", initial,
                                 render_hint, compute, "写入路径")
            dlg.Open(c4d.DLG_TYPE_MODAL, 0, -1, -1, 560, 260)
            # RC26：空名称 = 使用默认渲染名继续（取消时 result 为 None）
            if dlg.result is None:
                self._set_feedback("info", "【已取消】未加入渲染队列")
                return

            try:
                self._ensure_config_fresh()
            except Exception:
                pass
            proj = self._get_selected_project()
            if not proj:
                self._set_feedback("error", "【输出失败】未选择项目\n请先在顶部下拉框选择项目或点【新建】。")
                c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目（或点【新建】创建项目）。")
                return
            # 模态确认期间配置可能已变化：重读当前命名模式再计算渲染路径
            naming_mode_now = get_current_naming_mode("output")
            info = compute(dlg.result)
            self.SetString(self.ID_REN_CONTENT, info["name"])
            self._ren_edited = True
            self._auto_ren = info["name"]
            target_dir = info["dir"]
            _, prefix = self._compute_render_target(info["name"])
            if naming_mode_now == "simple" and prefix:
                target_dir = os.path.dirname(prefix)
            if not target_dir or not prefix:
                self._set_feedback("error", "【输出失败】无法生成渲染路径\n请检查项目设置或渲染名。")
                c4d.gui.MessageDialog("无法生成渲染路径，请检查项目设置。")
                return
            doc = c4d.documents.GetActiveDocument()
            final_name = os.path.basename(prefix) + "<帧号>"
            try:
                os.makedirs(target_dir, exist_ok=True)
                rd = doc.GetActiveRenderData()
                if rd is None:
                    raise RuntimeError("未找到渲染设置")
                rd[c4d.RDATA_SAVEIMAGE] = True
                rd[c4d.RDATA_PATH] = prefix
                if self.GetBool(self.ID_SYNC_MP):
                    rd[c4d.RDATA_MULTIPASS_FILENAME] = prefix
                    _update_octane_pass_path(rd, prefix)
            except Exception as exc:
                self._set_feedback("error", f"【输出失败】{final_name}\n{exc}\n请检查磁盘空间、权限或渲染设置。")
                c4d.gui.MessageDialog(f"写入渲染路径失败：\n{exc}")
                return
            try:
                src_full_l = self._get_doc_fullpath(doc)
                src_proj_l = find_project_from_doc(doc) or proj["path"]
                ledger_src = _ledger_source_for_fullpath(src_proj_l, src_full_l, "C4D") if src_full_l else None
                ledger_evt = _ledger_make_output_event(proj["path"], "cg_render", ledger_src, target_dir, prefix)
                if ledger_evt:
                    _ledger_append_events(proj["path"], [ledger_evt])
            except Exception:
                pass
            c4d.EventAdd()
            self.SetString(self.ID_STATUS, "已写入路径，请核对渲染设置")
            dir_label = format_dir_label(proj["path"], target_dir, is_dir=True)
            now_str = datetime.datetime.now().strftime("%H:%M:%S")
            self._set_feedback(
                "success",
                f"【已写入渲染路径】{final_name}\n目录：{dir_label or '（未知目录）'} · {now_str}（请核对渲染设置）",
            )
            self._update_current_doc_badge()
            c4d.CallCommand(12161)
        except Exception as exc:
            self._set_feedback("error", f"【输出失败】\n{exc}")
            try:
                c4d.gui.MessageDialog(f"写入渲染路径失败：\n{exc}")
            except Exception:
                pass
        finally:
            self._render_busy = False
            self._set_busy_controls(self._save_busy or self._render_busy)

    def CoreMessage(self, id, msg):
        if id == c4d.EVMSG_DOCUMENTRECALCULATED or id == c4d.EVMSG_CHANGE:
            if self._save_busy or self._render_busy:
                return super().CoreMessage(id, msg)
            doc = c4d.documents.GetActiveDocument()
            report_current_engineering_from_doc(doc)
            cur_full = self._get_doc_fullpath(doc)
            prev_full = self._last_doc_fullpath
            if cur_full != prev_full:
                # 切文档统一走 refresh_state：同时读取最新配置、按当前根目录重映射并重置旧文档手填名
                self.refresh_state()
        return super().CoreMessage(id, msg)

    def Command(self, id, msg):
        if id == self.ID_QUICKTAB and self.quick_tab:
            new_tab = self._active_tab
            for i in (0, 1, 2):
                if i != self._active_tab and self.quick_tab.IsSelected(i):
                    new_tab = i
                    break
            self._switch_tab(new_tab)
        elif id == self.ID_PROJ:
            p = self._get_selected_project()
            self._manual_proj_path = p["path"] if p else ""
            if p:
                self.SetString(self.ID_PREFIX, p["prefix"])
                det_obj = resolve_project_detection(self.cfg, find_project_from_doc(c4d.documents.GetActiveDocument()))
                detected = det_obj["path"] if det_obj else ""
                if detected and os.path.normpath(detected).lower() == os.path.normpath(p["path"]).lower():
                    if det_obj.get("remapped"):
                        self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已按当前根目录匹配）")
                    else:
                        self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已识别）")
                else:
                    self.SetString(self.ID_PROJ_BADGE, "来源：手动所选项目（仅当前 C4D 面板切换，不影响其他软件）")
            else:
                self.SetString(self.ID_PREFIX, "")
                self.SetString(self.ID_PROJ_BADGE, "未选定项目：请在上方下拉选择或点【新建】")
            # 真正切换项目：旧项目的手填工程名/渲染名不带到新项目，重新带入当前文档解析值
            self._sync_name_fields(c4d.documents.GetActiveDocument(), True)
            self.refresh_current_doc_note()
            self.refresh_tree_list()
            self._preview_key = None
            self._update_save_preview()
            self._update_render_preview()
            self._update_current_doc_badge()
            try:
                report_current_engineering_from_doc(c4d.documents.GetActiveDocument(), force=True)
            except Exception:
                pass
        elif id in (self.ID_BTN_NEW_PROJ, self.ID_BTN_OPEN_DESKTOP):
            self._open_desktop_tool()
        elif id == self.ID_BTN_SET_GLOBAL:
            try:
                self._ensure_config_fresh()
            except Exception:
                pass
            p = self._get_selected_project()
            if not p:
                c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目。")
                return True
            self._save_cfg_field_and_mark_applied("lastProjectPath", p["path"])
            self.SetString(self.ID_PROJ_BADGE, "来源：已设为全局激活项目")
            self.SetString(self.ID_STATUS, f"已设为全局：{p['name']}")
        elif id == self.ID_BTN_POPUP_NOTE:
            try:
                self._ensure_config_fresh()
            except Exception:
                pass
            item = self._get_selected_tree_item()
            proj = self._get_selected_project()
            if not item or not proj:
                c4d.gui.MessageDialog("请先在列表里点选一个工程文件。")
                return True
            target_key = self._note_action_key(proj["path"], item.get("relPath", ""))
            same_loaded = bool(self._tree_loaded_key == target_key)
            # 记住弹窗打开时的目标行（项目路径+rel），确认时只写该目标，不改写当前文档/当前选中行
            self._popup_note_target = {
                "proj_path": proj["path"],
                "rel": item.get("relPath", ""),
                "key": target_key,
                "file_name": item.get("fileName", ""),
                "star": self._normalize_star(item.get("star", "")),
                "base_star": self._normalize_star(self._tree_loaded_star) if same_loaded else self._normalize_star(item.get("star", "")),
                "base_note": (self._tree_loaded_note or "").strip() if same_loaded else (item.get("note", "") or "").strip(),
                "ui_star": self._normalize_star(self._idx_to_star(self.GetInt32(self.ID_TREE_STAR))),
            }
            pop = NotePopupDialog(f"编辑备注 - {item['fileName']}", self.GetString(self.ID_TREE_NOTE))
            pop.Open(c4d.DLG_TYPE_MODAL_RESIZEABLE, defaultw=420, defaulth=300)
            if pop.confirmed:
                self._confirm_popup_note(pop._text)
            self._popup_note_target = None
        elif id in (self.ID_SEARCH, self.ID_FILTER_MODE):
            self._tree_page = 0
            self.refresh_tree_list(keep_page=True)
        elif id in (self.ID_CHK_FULLNAME, self.ID_CHK_SHOW_ALL):
            self.refresh_tree_list(keep_page=True)
        elif id == self.ID_BTN_SCAN_TREE:
            changed = False
            try:
                changed = bool(self._ensure_config_fresh())
            except Exception:
                changed = False
            if not changed:
                self.refresh_tree_list(keep_page=True)
        elif id == self.ID_BTN_PREV_PAGE:
            if self._tree_page > 0:
                self._tree_page -= 1
                self.refresh_tree_list(keep_page=True)
        elif id == self.ID_BTN_NEXT_PAGE:
            if self._tree_page + 1 < self._total_pages:
                self._tree_page += 1
                self.refresh_tree_list(keep_page=True)
        elif id == self.ID_BTN_SAVE_TREE_NOTE:
            self._save_tree_item_note()
        elif id == self.ID_BTN_OPEN_TREE_FILE:
            self._open_tree_item()
        elif id == self.ID_BTN_SAVE_CUR_NOTE:
            self._save_current_note()
        elif id == self.ID_BTN_REFRESH:
            self.refresh_state()
        elif id == self.ID_BTN_SAVE_AUTHOR:
            try:
                self._save_cfg_field_and_mark_applied("defaultAuthor", self.GetString(self.ID_AUTHOR).strip())
            except Exception:
                pass
            self.SetString(self.ID_STATUS, f"已保存署名：{self.cfg.get('defaultAuthor', '')}")
        elif id == self.ID_SCENE:
            self._detect_name_edits()
            self._preview_key = None
            self._update_save_preview()
        elif id == self.ID_BTN_DETECT_SCENE:
            scene = parse_scene_from_doc(c4d.documents.GetActiveDocument())
            self.SetString(self.ID_SCENE, scene)
            self._auto_scene = scene
            self._scene_edited = True
            self._preview_key = None
            self._update_save_preview()
        elif id == self.ID_BTN_SYNC_SCENE:
            self.SetString(self.ID_REN_CONTENT, self.GetString(self.ID_SCENE))
            self._detect_name_edits()
            self._ren_edited = True
            self._update_render_preview()
        elif id == self.ID_REN_CONTENT:
            self._detect_name_edits()
            self._update_render_preview()
        elif id == self.ID_BTN_SAVE_MINOR:
            self._save_project("minor")
        elif id == self.ID_BTN_SAVE_MAJOR:
            self._save_project("major")
        elif id == self.ID_BTN_SAVE_VF:
            self._save_project("vf")
        elif id == self.ID_BTN_SAVE_DRAFT:
            self._save_project("draft")
        elif id == self.ID_BTN_APPLY_RENDER:
            self._apply_render()
        return True
