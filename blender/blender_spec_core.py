# -*- coding: utf-8 -*-
"""
blender_spec_core.py - Shared Blender (2.80 ~ 4.x+) helper for ProjectSpecTool
"""
import datetime
import json
import os
import ntpath
import posixpath
import re
import subprocess
import time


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


# ------------------------------------------------------------------
# 当前打开工程上报（供桌面端悬浮球速记面板识别「当前打开」）
# 新协议每实例一个文件：current_engineering_<host>.<instanceId>.json（避免同宿主多实例互相覆盖），
# 同时写旧固定名 current_engineering_<host>.json 兼容镜像（带 instanceId，旧桌面端可读）；
# 写到与配置相同的目录（优先 %APPDATA%\项目规范助手，v3 未装时回退旧工具目录）。
# ------------------------------------------------------------------
def get_status_dir():
    cfg_path = get_global_cfg_path()
    return os.path.dirname(cfg_path) if cfg_path else ""


_STATUS_INSTANCE_IDS = {}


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
    return report_engineering_status(host, "")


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
            "CG": {"dir": "04_CG三维工程", "ext": ".c4d", "exts": [".c4d", ".blend"]},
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
    if isinstance(prefixes, (list, tuple, set)):
        raw_list = list(prefixes)
    else:
        raw_list = [prefixes]
    seen = set()
    items = []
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


def _render_root_from_rule(proj_path, rules=None, render_rule=None):
    if render_rule is None and rules is not None:
        render_rule = get_naming_rule(rules, "CG_RENDER_DIR")
    cg_cfg = (rules or {}).get("scanRoots", {}).get("CG", {}) if rules else {}
    cg_rel = (cg_cfg.get("dir") or "04_CG三维工程").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
    default_dir = os.path.join(cg_rel, "04_渲染序列_RENDER", "{D}_{O}_{SEQ}")
    dir_tpl = (render_rule.get("dir") if render_rule and render_rule.get("dir") else default_dir)
    dir_tpl = dir_tpl.replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
    segs = dir_tpl.split(os.sep)
    base_segs = []
    tokens = ("{D}", "{O}", "{SEQ}", "{P}", "{V}", "{A}", "{R}", "{_O}")
    for seg in segs:
        if any(tok in seg for tok in tokens):
            break
        base_segs.append(seg)
    if not base_segs:
        base_segs = [s for s in cg_rel.split(os.sep) if s] + ["04_渲染序列_RENDER"]
    return os.path.join(proj_path, *base_segs)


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


def find_project_from_filepath(filepath):
    if not filepath:
        return None
    cur = os.path.dirname(os.path.abspath(filepath))
    for _ in range(8):
        if not cur:
            break
        if is_project_root(cur):
            return os.path.normpath(cur)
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


def parse_scene_from_filepath(filepath):
    if not filepath:
        return "主场景"
    nm = os.path.basename(filepath)
    low = nm.lower()
    if not nm or low.startswith("untitled") or nm.startswith("未标题"):
        return "主场景"
    base = re.sub(r"\.blend\d*$", "", nm, flags=re.IGNORECASE)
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


def get_next_version_in_dir(target_dir, prefix_filter, mode, ext=".blend"):
    max_maj = 0
    max_min = 0
    ext_low = (ext or ".blend").lower()
    if os.path.isdir(target_dir):
        for fn in os.listdir(target_dir):
            if not fn.lower().endswith(ext_low):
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


def compute_blend_save_path(proj_path, file_prefix, author, scene, mode, rules=None):
    if not proj_path:
        return ""
    if rules is None:
        rules = load_spec_rules()
    cg_rule = get_naming_rule(rules, "CG_PROJ")
    ext = ".blend"
    default_c = (cg_rule.get("defaultContent") if cg_rule else None) or "主场景"
    prefix = sanitize_name(file_prefix) or "项目"
    safe_author = sanitize_name(author) or "未署名"
    safe_scene = sanitize_name(scene) or default_c
    base_rel = (
        (cg_rule.get("dir") if cg_rule else r"04_CG三维工程\01_三维源工程")
        .replace("/", os.sep)
        .replace("\\", os.sep)
        .strip(os.sep)
    )
    if get_current_naming_mode("engineering") == "simple":
        simple_scene = simple_content_name(scene, simple_prefixes_for_project(proj_path, prefix), default_c)
        today_mmdd = get_today_mmdd()
        vars_simple = {
            "P": prefix,
            "O": simple_scene,
            "V": "V01",
            "D": datetime.datetime.now().strftime("%Y%m%d"),
            "A": safe_author,
            "R": "1080p",
            "SEQ": "01",
        }
        if mode == "draft":
            draft_rel = (
                (cg_rule.get("draftDir") if cg_rule and cg_rule.get("draftDir") else os.path.join(base_rel, "00_测试草稿"))
                .replace("/", os.sep)
                .replace("\\", os.sep)
                .strip(os.sep)
            )
            target_dir = os.path.join(proj_path, expand_spec_template(draft_rel, vars_simple))
        else:
            target_dir = os.path.join(proj_path, expand_spec_template(base_rel, vars_simple))
        return resolve_simple_target_in_dir(target_dir, simple_scene, today_mmdd, ext)["fullPath"]

    today = datetime.datetime.now().strftime("%Y%m%d")
    vars_dict = {
        "P": prefix,
        "O": safe_scene,
        "V": "V01",
        "D": today,
        "A": safe_author,
        "R": "1080p",
        "SEQ": "01",
    }
    base_dir = os.path.join(proj_path, expand_spec_template(base_rel, vars_dict))

    if mode == "draft":
        draft_rel = (
            (cg_rule.get("draftDir") if cg_rule and cg_rule.get("draftDir") else os.path.join(base_rel, "00_测试草稿"))
            .replace("/", os.sep)
            .replace("\\", os.sep)
            .strip(os.sep)
        )
        draft_dir = os.path.join(proj_path, expand_spec_template(draft_rel, vars_dict))
        vars_dict["SEQ"] = get_next_date_seq(draft_dir, today)
        draft_tpl = (cg_rule.get("draftTemplate") if cg_rule and cg_rule.get("draftTemplate") else "{O}_{D}_{SEQ}")
        return os.path.join(draft_dir, expand_spec_template(draft_tpl, vars_dict) + ext)

    tpl = (cg_rule.get("template") if cg_rule else "{P}_CG_{O}_{V}_{A}")
    if mode == "vf":
        vars_dict["V"] = "VF"
    else:
        ver_prefix = get_version_prefix_from_template(tpl, vars_dict) or f"{prefix}_CG_{safe_scene}_"
        vars_dict["V"] = get_next_version_in_dir(base_dir, ver_prefix, mode, ext=ext)
    return os.path.join(base_dir, expand_spec_template(tpl, vars_dict) + ext)


def compute_render_target(proj_path, content, rules=None):
    if not proj_path:
        return None, None
    if rules is None:
        rules = load_spec_rules()
    render_rule = get_naming_rule(rules, "CG_RENDER_DIR")
    cg_cfg = rules.get("scanRoots", {}).get("CG", {})
    cg_rel = (cg_cfg.get("dir") or "04_CG三维工程").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
    default_c = (render_rule.get("defaultContent") if render_rule else None) or "场景渲染"

    if get_current_naming_mode("output") == "simple":
        simple_content = simple_content_name(content, simple_prefixes_for_project(proj_path, ""), default_c)
        render_root = _render_root_from_rule(proj_path, rules, render_rule)
        info = resolve_simple_dir_in_parent(render_root, simple_content, get_today_mmdd())
        target_dir = info["dirPath"]
        prefix = os.path.join(target_dir, info["stem"] + "_")
        return target_dir, prefix

    safe_content = sanitize_name(content) or default_c
    today = datetime.datetime.now().strftime("%Y%m%d")
    vars_dict = {"P": "", "O": safe_content, "V": "V01", "D": today, "A": "", "R": "1080p", "SEQ": "01"}

    dir_tpl = (
        (render_rule.get("dir") if render_rule else os.path.join(cg_rel, "04_渲染序列_RENDER", "{D}_{O}_{SEQ}"))
        .replace("/", os.sep)
        .replace("\\", os.sep)
        .strip(os.sep)
    )
    segs = dir_tpl.split(os.sep)
    before_seq = []
    for seg in segs:
        if "{SEQ}" in seg:
            break
        before_seq.append(expand_spec_template(seg, vars_dict))
    scan_parent = os.path.join(proj_path, *before_seq) if before_seq else proj_path
    vars_dict["SEQ"] = get_next_date_seq(scan_parent, today)

    target_dir = os.path.join(proj_path, expand_spec_template(dir_tpl, vars_dict))
    file_tpl = (render_rule.get("template") if render_rule and render_rule.get("template") else "{O}_{SEQ}_")
    prefix = os.path.join(target_dir, expand_spec_template(file_tpl, vars_dict))
    return target_dir, prefix


def get_rel_path_in_project(proj_path, file_path):
    root = os.path.normpath(proj_path).rstrip("\\/")
    full = os.path.normpath(file_path)
    if full.lower().startswith(root.lower() + os.sep):
        return full[len(root) + 1:].replace("/", "\\")
    return full.replace("/", "\\")


# ------------------------------------------------------------------
# 产出关联 / 台账 2A：<项目根>/.project_ledger.ndjson
# 只追加事件（UTF-8 无 BOM、LF、紧凑 JSON 一行一条）；任何失败都吞掉，
# 绝不阻断保存 / 渲染路径写入 / 反馈。Ctrl+S（_on_save_post）不写台账。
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


def _ledger_source_content_from_filename(file_name):
    try:
        base = re.sub(r"\.blend\d*$", "", str(file_name or ""), flags=re.IGNORECASE)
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
    except Exception:
        return ""


def get_ledger_source_for_fullpath(proj_path, full_path, kind="BL"):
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
            "id": _ledger_new_id(at_ms, "blender"),
            "at": at_ms,
            "type": "save",
            "host": "blender",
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
            "id": _ledger_new_id(at_ms, "blender"),
            "at": at_ms,
            "type": "output",
            "host": "blender",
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


def append_ledger_save_event(proj_path, save_mode, source, target_path):
    try:
        evt = _ledger_make_save_event(proj_path, save_mode, source, target_path)
        if not evt:
            return False
        return _ledger_append_events(proj_path, [evt])
    except Exception:
        return False


def ledger_abs_path(raw):
    try:
        if not isinstance(raw, str):
            return ""
        s = raw.strip()
        if not s or len(s) > 2048:
            return ""
        if any(ord(c) < 32 for c in s):
            return ""
        if re.match(r"^[A-Za-z]:[\\/]", s) or s.startswith("\\\\"):
            out = ntpath.normpath(s.replace("/", "\\")).replace("\\", "/")
        elif s.startswith("/"):
            out = posixpath.normpath(s)
        else:
            return ""
        if len(out) > 1 and out.endswith("/"):
            out = out[:-1]
        if not out or out == "/" or re.match(r"^[A-Za-z]:/$", out):
            return ""
        return out
    except Exception:
        return ""


def build_native_file_produced(proj_path, full_path, size=None, mtime_ms=None):
    """构建原生渲染单文件 produced：项目内记录相对路径，项目外记录 external 绝对路径。"""
    try:
        full = os.path.normpath(str(full_path or ""))
        if not full:
            return None
        rel = _ledger_rel_path(proj_path, full)
        if rel:
            out = {"kind": "file", "relPath": rel}
        else:
            abs_path = ledger_abs_path(full)
            if not abs_path:
                return None
            out = {"kind": "file", "external": True, "absPath": abs_path}
        ext = _ledger_ext(rel or full)
        if ext:
            out["ext"] = ext
        try:
            sz = int(size) if size is not None else 0
        except Exception:
            sz = 0
        try:
            mt = int(round(float(mtime_ms))) if mtime_ms is not None else 0
        except Exception:
            mt = 0
        if sz < 0:
            sz = 0
        if mt <= 0:
            mt = _ledger_now_ms()
        out["size"] = sz
        out["mtimeMs"] = mt
        out["fp"] = {"size": sz, "mtimeMs": mt}
        return out
    except Exception:
        return None


def build_native_sequence_produced(proj_path, dir_full, prefix, ext="", frame_count=0, size=0, first="", last="", mtime_ms=0):
    """构建原生渲染序列 produced（项目内 dir / 项目外 external absDir）。"""
    try:
        if not isinstance(prefix, str):
            return None
        prefix = str(prefix)
        if (not prefix) or len(prefix) > 240 or re.search(r"[\\/:]", prefix) or prefix in (".", ".."):
            return None
        if any(ord(c) < 32 for c in prefix):
            return None
        full_dir = os.path.normpath(str(dir_full or ""))
        if not full_dir:
            return None
        rel_dir = _ledger_rel_path(proj_path, full_dir)
        if rel_dir:
            out = {"kind": "sequence", "dir": rel_dir, "prefix": prefix}
        else:
            abs_dir = ledger_abs_path(full_dir)
            if not abs_dir:
                return None
            out = {"kind": "sequence", "external": True, "absDir": abs_dir, "prefix": prefix}
        ex = _ledger_ext("x." + str(ext or "").lstrip(".")) if ext else ""
        if ex:
            out["ext"] = ex
        try:
            fc = int(frame_count)
        except Exception:
            fc = 0
        if fc < 0:
            fc = 0
        out["frameCount"] = fc
        try:
            sz = int(size)
        except Exception:
            sz = 0
        if sz < 0:
            sz = 0
        out["size"] = sz
        if first:
            out["first"] = str(first)
        if last:
            out["last"] = str(last)
        try:
            mt = int(round(float(mtime_ms)))
        except Exception:
            mt = 0
        if mt <= 0:
            mt = _ledger_now_ms()
        out["mtimeMs"] = mt
        out["fp"] = {"size": sz, "mtimeMs": mt}
        return out
    except Exception:
        return None


def append_ledger_native_output_event(proj_path, host, action, source, produced):
    """原生渲染（Ctrl+M / Blender Render）完成后的 confirmed output 事件；任何失败吞掉。"""
    try:
        if not proj_path or not produced or not isinstance(produced, dict):
            return False
        if host not in ("ae", "c4d", "blender"):
            return False
        if action not in ("ae_draft", "ae_handoff", "ae_render", "film_draft", "film_review", "film_final", "cg_render", "blender_render", "manual"):
            return False
        at_ms = _ledger_now_ms()
        ev = {
            "v": LEDGER_VERSION,
            "id": _ledger_new_id(at_ms, host),
            "at": at_ms,
            "type": "output",
            "host": host,
            "action": action,
            "state": "confirmed",
            "namingMode": get_current_naming_mode("output"),
            "source": source if source else None,
            "produced": produced,
            "status": "",
            "note": "",
            "linkedBy": "auto",
        }
        return _ledger_append_events(proj_path, [ev])
    except Exception:
        return False


def append_ledger_output_event(proj_path, action, source, target_dir, prefix):
    try:
        evt = _ledger_make_output_event(proj_path, action, source, target_dir, prefix)
        if not evt:
            return False
        return _ledger_append_events(proj_path, [evt])
    except Exception:
        return False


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
    rank_map = {"main": 0, "key": 1, "test": 3}
    items.sort(key=lambda x: x.get("updatedAt", ""), reverse=True)
    items.sort(key=lambda x: rank_map.get(x.get("star", ""), 2))

    lines = [
        "项目重点工程与版本备忘（由《项目规范助手》自动同步）",
        "================================================",
    ]
    for it in items:
        st = it.get("star", "")
        tag = "[★主工程]" if st == "main" else ("[☆重点]" if st == "key" else ("[测试]" if st == "test" else "[备注]"))
        fn = os.path.basename(it.get("relPath", ""))
        kind = it.get("kind", "BL")
        raw_note = (it.get("note") or "").replace("\r\n", "\n").replace("\r", "\n")
        note_lines = [ln.rstrip() for ln in raw_note.split("\n") if ln.strip()]
        if len(note_lines) <= 1:
            tail = f" —— {note_lines[0]}" if note_lines else ""
            lines.append(f"{tag} [{kind}] {fn}{tail}")
        else:
            lines.append(f"{tag} [{kind}] {fn}")
            for ln in note_lines:
                lines.append(f"   {ln}")
        lines.append(f"   路径: {it.get('relPath', '')}  (更新: {it.get('updatedAt', '')})")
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


def upsert_project_note(proj_path, rel_path, kind, star_val, note_text):
    norm_rel = rel_path.replace("/", "\\").lstrip("\\")
    notes = load_project_notes(proj_path)
    prev = None
    new_items = []
    for it in notes.get("items", []):
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() != norm_rel.lower():
            new_items.append(it)
        else:
            prev = it
    clean_star = star_val if star_val in ("main", "key", "test") else ""
    clean_note = (note_text or "").strip()
    if clean_star or clean_note:
        now_min = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
        new_item = {
            "relPath": norm_rel,
            "kind": kind or "BL",
            "star": clean_star,
            "note": clean_note,
            "updatedAt": now_min,
        }
        if clean_note:
            prev_note = (prev.get("note") or "").strip() if isinstance(prev, dict) else None
            if prev is not None and prev_note == clean_note:
                nua = prev.get("noteUpdatedAt") or prev.get("updatedAt")
                if nua:
                    new_item["noteUpdatedAt"] = str(nua)
            else:
                new_item["noteUpdatedAt"] = _note_updated_at_now_sec()
        new_items.append(new_item)
    notes["items"] = new_items
    save_project_notes(proj_path, notes)


def clear_star_for_rel(proj_path, rel_path):
    """保存新版本时把标记从旧文件摘掉（备注保留）。只改星标不改 noteUpdatedAt。"""
    norm_rel = rel_path.replace("/", "\\").lstrip("\\").lower()
    notes = load_project_notes(proj_path)
    new_items = []
    changed = False
    for it in notes.get("items", []):
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() == norm_rel:
            if it.get("star"):
                _backfill_note_updated_at(it)
                it["star"] = ""
                it["updatedAt"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
                changed = True
            if not it.get("star") and not (it.get("note") or "").strip():
                changed = True
                continue
        new_items.append(it)
    if changed:
        notes["items"] = new_items
        save_project_notes(proj_path, notes)
    return changed


def clear_main_except(proj_path, keep_rel_path):
    """主工程全项目唯一：设新主工程时，把其它 main 降为普通。只改星标不改 noteUpdatedAt。"""
    keep = keep_rel_path.replace("/", "\\").lstrip("\\").lower()
    notes = load_project_notes(proj_path)
    new_items = []
    changed = False
    for it in notes.get("items", []):
        k = it.get("relPath", "").replace("/", "\\").lstrip("\\").lower()
        if it.get("star") == "main" and k != keep:
            _backfill_note_updated_at(it)
            it["star"] = ""
            it["updatedAt"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
            changed = True
            if not (it.get("note") or "").strip():
                continue
        new_items.append(it)
    if changed:
        notes["items"] = new_items
        save_project_notes(proj_path, notes)
    return changed


def scan_blend_files(proj_path, rules=None):
    if not proj_path or not os.path.isdir(proj_path):
        return []
    if rules is None:
        rules = load_spec_rules()
    cg_cfg = rules.get("scanRoots", {}).get("CG", {})
    cg_rel = (cg_cfg.get("dir") or "04_CG三维工程").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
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
            # Exact .blend only — automatically ignores Blender .blend1/.blend2 backup files
            if not fn.lower().endswith(".blend"):
                continue
            full = os.path.join(root, fn)
            rel = get_rel_path_in_project(proj_path, full)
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


def format_display_name(file_name, proj_prefix="", show_full=False):
    if show_full:
        return file_name
    base = re.sub(r"\.blend$", "", file_name, flags=re.IGNORECASE)
    if proj_prefix:
        m = re.match(rf"^{re.escape(proj_prefix)}_CG_(.+)$", base, flags=re.IGNORECASE)
        if m:
            return m.group(1)
    return re.sub(r"^[^_]+_CG_", "", base, flags=re.IGNORECASE)


def launch_desktop_tool():
    root = get_tool_root()
    if not root:
        return False, "未定位到 ProjectSpecTool 目录"
    # RC26：v3 桌面端部署后工具目录是 <安装目录>/resources/plugin-src，exe 在往上两级
    exe_candidates = [
        os.path.join(root, "项目规范助手.exe"),
        os.path.normpath(os.path.join(root, "..", "..", "项目规范助手.exe")),
    ]
    for exe_path in exe_candidates:
        if os.path.isfile(exe_path):
            subprocess.Popen([exe_path], cwd=os.path.dirname(exe_path))
            return True, exe_path
    ps1_path = os.path.join(root, "ProjectSpecTool.ps1")
    if os.path.isfile(ps1_path):
        subprocess.Popen(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1_path],
            cwd=root,
        )
        return True, ps1_path
    return False, exe_candidates[0]
