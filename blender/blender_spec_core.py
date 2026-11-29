# -*- coding: utf-8 -*-
"""
blender_spec_core.py - Shared Blender (2.80 ~ 4.x+) helper for ProjectSpecTool
"""
import datetime
import json
import os
import re
import subprocess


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


def get_global_cfg_path():
    root = get_tool_root()
    return os.path.join(root, "config.json") if root else ""


def load_global_config():
    cfg_path = get_global_cfg_path()
    if cfg_path and os.path.exists(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8-sig") as f:
                return json.load(f)
        except Exception:
            pass
    return {
        "projectsRoot": r"D:\Project\2026",
        "defaultAuthor": "",
        "lastProjectPath": "",
        "defaultResolution": "1080p",
    }


def save_global_config(cfg):
    cfg_path = get_global_cfg_path()
    if not cfg_path:
        raise RuntimeError("未定位到 ProjectSpecTool 工具目录，请先运行一次《项目规范助手.exe》或执行一键安装。")
    os.makedirs(os.path.dirname(cfg_path), exist_ok=True)
    with open(cfg_path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


def get_default_rules():
    return {
        "formats": {
            "dateFormat": "yyyyMMdd",
            "seqDigits": 2,
            "versionPrefix": "V",
            "versionDigits": 2,
            "minorSeparator": "_",
            "minorDigits": 2,
            "finalTag": "VF",
            "cleanEmptySeparators": True,
        },
        "scanApps": [
            {"kind": "CG", "label": "三维 (C4D+BL)", "dir": "04_CG三维工程", "ext": ".c4d", "exts": [".c4d", ".blend"]}
        ],
        "scanRoots": {
            "CG": {"dir": "04_CG三维工程", "ext": ".c4d", "exts": [".c4d", ".blend"]},
            "draftFolderName": "00_测试草稿",
        },
        "namingRules": [
            {
                "key": "CG_PROJ",
                "label": "三维源工程",
                "dir": r"04_CG三维工程\01_三维源工程",
                "template": "{P}_CG_{O}_{V}_{A}",
                "draftDir": r"04_CG三维工程\01_三维源工程\00_测试草稿",
                "draftTemplate": "{O}_{D}_{SEQ}",
                "defaultContent": "主场景",
                "defaultExt": ".c4d",
                "targetApps": ["desktop", "c4d_save"],
            },
            {
                "key": "CG_RENDER_DIR",
                "label": "CG 渲染输出序列",
                "dir": r"04_CG三维工程\04_渲染序列_RENDER\{D}_{O}_{SEQ}",
                "template": "{O}_{SEQ}_",
                "defaultContent": "场景渲染",
                "defaultExt": "",
                "targetApps": ["c4d_render"],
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
    if not isinstance(loaded.get("formats"), dict):
        loaded["formats"] = dict(default["formats"])
    else:
        for k, v in default["formats"].items():
            if loaded["formats"].get(k) in (None, ""):
                loaded["formats"][k] = v
    if not isinstance(loaded.get("scanRoots"), dict):
        loaded["scanRoots"] = default["scanRoots"]
    if not isinstance(loaded["scanRoots"].get("CG"), dict):
        loaded["scanRoots"]["CG"] = default["scanRoots"]["CG"]
    if not loaded["scanRoots"].get("draftFolderName"):
        loaded["scanRoots"]["draftFolderName"] = default["scanRoots"]["draftFolderName"]
    if not isinstance(loaded.get("namingRules"), list):
        loaded["namingRules"] = default["namingRules"]
    return loaded


def get_cg_scan_config(rules):
    for kind_target in ("BLENDER", "CG"):
        for sa in rules.get("scanApps", []):
            if isinstance(sa, dict) and sa.get("kind") == kind_target:
                return sa
    return rules.get("scanRoots", {}).get("CG", {"dir": "04_CG三维工程", "ext": ".c4d", "exts": [".c4d", ".blend"]})


def get_naming_rule(rules, key):
    for r in rules.get("namingRules", []):
        if isinstance(r, dict) and r.get("key") == key:
            return r
    for r in get_default_rules()["namingRules"]:
        if r.get("key") == key:
            return r
    return None


def get_blender_save_rule(rules):
    for target in ("blender_save", "c4d_save"):
        for r in rules.get("namingRules", []):
            if isinstance(r, dict) and isinstance(r.get("targetApps"), list) and target in r["targetApps"]:
                return r
    return get_naming_rule(rules, "BL_PROJ") or get_naming_rule(rules, "CG_PROJ")


def get_cg_render_rules(rules):
    bl_out = []
    cg_out = []
    for r in rules.get("namingRules", []):
        if not isinstance(r, dict):
            continue
        apps = r.get("targetApps")
        if isinstance(apps, list):
            if "blender_render" in apps:
                bl_out.append(r)
            if "c4d_render" in apps:
                cg_out.append(r)
        elif r.get("key") == "CG_RENDER_DIR":
            cg_out.append(r)
    if bl_out:
        return bl_out
    if cg_out:
        return cg_out
    fallback = get_naming_rule(rules, "CG_RENDER_DIR")
    return [fallback] if fallback else []


def format_spec_date(formats):
    fmt = (formats or {}).get("dateFormat") or "yyyyMMdd"
    now = datetime.datetime.now()
    return (
        fmt.replace("yyyy", now.strftime("%Y"))
        .replace("yy", now.strftime("%y"))
        .replace("MM", now.strftime("%m"))
        .replace("dd", now.strftime("%d"))
    )


def format_spec_version(maj, min_v, mode, formats):
    fmt = formats or {}
    vp = fmt.get("versionPrefix") or "V"
    vd = int(fmt.get("versionDigits") or 2)
    ms = fmt.get("minorSeparator") or "_"
    md = int(fmt.get("minorDigits") or 2)
    maj_str = f"{vp}{maj:0{vd}d}"
    if mode == "minor":
        return f"{maj_str}{ms}{min_v:0{md}d}"
    return maj_str


def expand_spec_template(tpl, vars_dict, clean_sep=True):
    raw = tpl or ""
    ends_with_sep = raw.endswith(("_", "-"))
    out = raw
    o_val = str(vars_dict.get("O") or "")
    out = out.replace("{_O}", f"_{o_val}" if o_val else "")
    for k in ("P", "O", "V", "D", "A", "R", "SEQ"):
        out = out.replace("{" + k + "}", str(vars_dict.get(k) or ""))
    if clean_sep:
        out = re.sub(r"_{2,}", "_", out)
        out = re.sub(r"-{2,}", "-", out)
        out = re.sub(r"[_-]{2,}", "_", out)
        out = out.lstrip("_-")
        if not ends_with_sep:
            out = out.rstrip("_-")
    return out


def get_version_prefix_from_template(tpl, vars_dict):
    if not tpl or "{V}" not in tpl:
        return ""
    before = tpl.split("{V}", 1)[0]
    return expand_spec_template(before, vars_dict, clean_sep=False)


def sanitize_name(s):
    return re.sub(r'[\\/:*?"<>|]', "_", (s or "").strip())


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


def find_project_from_filepath(filepath):
    if not filepath:
        return None
    cur = os.path.dirname(os.path.abspath(filepath))
    for _ in range(7):
        if not cur:
            break
        if os.path.exists(os.path.join(cur, ".project_spec.json")):
            return os.path.normpath(cur)
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    return None


def list_managed_projects(cfg=None):
    if cfg is None:
        cfg = load_global_config()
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
        meta = read_project_meta(norm)
        projects.append({
            "name": os.path.basename(norm),
            "path": norm,
            "prefix": meta.get("filePrefix") or os.path.basename(norm),
        })

    add_proj(cfg.get("lastProjectPath", ""))
    rules = load_spec_rules()
    id_pref = ((rules.get("project") or {}).get("idPrefix")) or "P"
    id_re = re.compile(rf"^(?:{re.escape(id_pref)}|P)\d+[_-]")
    root = cfg.get("projectsRoot") or r"D:\Project\2026"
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
            if has_meta or id_re.match(entry):
                add_proj(full)
            else:
                try:
                    for sub in sorted(os.listdir(full), reverse=True):
                        sfull = os.path.join(full, sub)
                        if os.path.isdir(sfull):
                            s_meta = os.path.exists(os.path.join(sfull, ".project_spec.json"))
                            if s_meta or id_re.match(sub):
                                add_proj(sfull)
                except Exception:
                    pass
    return projects


def parse_scene_from_filepath(filepath, rules=None, proj_prefix=""):
    if rules is None:
        rules = load_spec_rules()
    fmt = rules.get("formats", {})
    cg_rule = get_blender_save_rule(rules)
    default_c = (cg_rule.get("defaultContent") if cg_rule else None) or "主场景"
    if not filepath:
        return default_c
    nm = os.path.basename(filepath)
    low = nm.lower()
    if not nm or low.startswith("untitled") or nm.startswith("未标题"):
        return default_c
    if not proj_prefix:
        found_proj = find_project_from_filepath(filepath)
        if found_proj:
            proj_prefix = read_project_meta(found_proj).get("filePrefix") or ""
    base = re.sub(r"\.blend\d*$", "", nm, flags=re.IGNORECASE)
    vp = re.escape(fmt.get("versionPrefix") or "V")
    ft = re.escape(fmt.get("finalTag") or "VF")
    tpl = (cg_rule.get("template") if cg_rule else "") or ""
    if "{O}" in tpl:
        before_o, after_o = tpl.split("{O}", 1)
        if proj_prefix and "{P}" in before_o:
            before_o = before_o.replace("{P}", re.escape(proj_prefix))
            parts = re.split(r"(\{[^}]+\})", before_o)
            before_pat = "".join(".+?" if p.startswith("{") and p.endswith("}") else p for p in parts)
        else:
            parts = re.split(r"(\{[^}]+\})", before_o)
            before_pat = "".join(".+?" if p.startswith("{") and p.endswith("}") else re.escape(p) for p in parts)
        m_sep = re.match(r"^([^\{]*)", after_o)
        sep_after = re.escape(m_sep.group(1)) if m_sep else "_"
        if sep_after:
            m = re.match(rf"^{before_pat}(.+?){sep_after}(?:{vp}\d+|{ft})", base, flags=re.IGNORECASE)
            if m:
                return m.group(1)
    m = re.match(r"^.+?_CG_(.+?)_(?:V\d+|VF)", base, flags=re.IGNORECASE)
    if m:
        return m.group(1)
    ms = re.escape(fmt.get("minorSeparator") or "_")
    base = re.sub(rf"[_-](?:{vp}\d+(?:{ms}\d+)?|{ft}).*$", "", base, flags=re.IGNORECASE)
    return base or default_c


def parse_version_from_filename(name_or_path, formats=None):
    fmt = formats or {}
    vp = re.escape(fmt.get("versionPrefix") or "V")
    ms = re.escape(fmt.get("minorSeparator") or "_")
    ft = re.escape(fmt.get("finalTag") or "VF")
    if name_or_path:
        nm = os.path.basename(str(name_or_path))
        m = re.search(rf"(?:^|[_-])({vp}\d{{1,4}}(?:{ms}\d{{1,3}})?|{ft})(?:[_.-]|$)", nm, flags=re.IGNORECASE)
        if m:
            return m.group(1)
    return format_spec_version(1, 0, "major", fmt)


def get_next_version_in_dir(target_dir, prefix_filter, mode, ext=".blend", formats=None):
    fmt = formats or {"versionPrefix": "V", "versionDigits": 2, "minorSeparator": "_", "minorDigits": 2}
    vp = re.escape(fmt.get("versionPrefix") or "V")
    ms = re.escape(fmt.get("minorSeparator") or "_")
    ver_re = re.compile(rf"(?:^|[_-]){vp}(\d{{1,4}})(?:{ms}(\d{{1,3}}))?(?:[_.-]|$)", flags=re.IGNORECASE)
    max_maj = 0
    max_min = 0
    ext_low = (ext or ".blend").lower()
    if os.path.isdir(target_dir):
        for fn in os.listdir(target_dir):
            if not fn.lower().endswith(ext_low):
                continue
            if prefix_filter and not fn.startswith(prefix_filter):
                continue
            m = ver_re.search(fn)
            if m:
                maj = int(m.group(1))
                mn = int(m.group(2)) if m.group(2) else 0
                if maj > max_maj:
                    max_maj, max_min = maj, mn
                elif maj == max_maj and mn > max_min:
                    max_min = mn
    if max_maj == 0:
        return format_spec_version(1, 1, mode, fmt)
    if mode == "minor":
        return format_spec_version(max_maj, max_min + 1, "minor", fmt)
    return format_spec_version(max_maj + 1, 0, "major", fmt)


def get_next_date_seq(target_dir, date_str, seq_digits=2):
    sd = int(seq_digits or 2)
    max_seq = 0
    if os.path.isdir(target_dir):
        pat_dir = re.compile(rf"^{re.escape(date_str)}[_-].*[_-](\d{{2,4}})$")
        pat_file = re.compile(rf"{re.escape(date_str)}[_-](\d{{2,4}})(?:[_-]|$)")
        for fn in os.listdir(target_dir):
            base = os.path.splitext(fn)[0]
            m = pat_dir.match(base) or pat_file.search(base)
            if m:
                n = int(m.group(1))
                if n > max_seq:
                    max_seq = n
    return f"{max_seq + 1:0{sd}d}"


def compute_blend_save_path(proj_path, file_prefix, author, scene, mode, rules=None):
    if not proj_path:
        return ""
    if rules is None:
        rules = load_spec_rules()
    fmt = rules.get("formats", {})
    clean_sep = fmt.get("cleanEmptySeparators", True) is not False
    seq_digits = int(fmt.get("seqDigits") or 2)
    cg_rule = get_blender_save_rule(rules)
    ext = ".blend"
    default_c = (cg_rule.get("defaultContent") if cg_rule else None) or "主场景"
    prefix = sanitize_name(file_prefix) or "项目"
    author_enabled = load_global_config().get("enableAuthor", True) is not False
    safe_author = (sanitize_name(author) or "未署名") if author_enabled else ""
    safe_scene = sanitize_name(scene) or default_c
    today = format_spec_date(fmt)
    v1 = format_spec_version(1, 0, "major", fmt)
    vars_dict = {
        "P": prefix,
        "O": safe_scene,
        "V": v1,
        "D": today,
        "A": safe_author,
        "R": "1080p",
        "SEQ": f"{1:0{seq_digits}d}",
    }
    base_rel = (
        (cg_rule.get("dir") if cg_rule else r"04_CG三维工程\01_三维源工程")
        .replace("/", os.sep)
        .replace("\\", os.sep)
        .strip(os.sep)
    )
    base_dir = os.path.join(proj_path, expand_spec_template(base_rel, vars_dict, clean_sep))

    if mode == "draft":
        draft_rel = (
            (cg_rule.get("draftDir") if cg_rule and cg_rule.get("draftDir") else os.path.join(base_rel, "00_测试草稿"))
            .replace("/", os.sep)
            .replace("\\", os.sep)
            .strip(os.sep)
        )
        draft_dir = os.path.join(proj_path, expand_spec_template(draft_rel, vars_dict, clean_sep))
        vars_dict["SEQ"] = get_next_date_seq(draft_dir, today, seq_digits)
        draft_tpl = (cg_rule.get("draftTemplate") if cg_rule and cg_rule.get("draftTemplate") else "{O}_{D}_{SEQ}")
        return os.path.join(draft_dir, expand_spec_template(draft_tpl, vars_dict, clean_sep) + ext)

    tpl = (cg_rule.get("template") if cg_rule else "{P}_CG_{O}_{V}_{A}")
    if mode == "vf":
        vars_dict["V"] = fmt.get("finalTag") or "VF"
    else:
        ver_prefix = get_version_prefix_from_template(tpl, vars_dict) or f"{prefix}_CG_{safe_scene}_"
        vars_dict["V"] = get_next_version_in_dir(base_dir, ver_prefix, mode, ext=ext, formats=fmt)
    return os.path.join(base_dir, expand_spec_template(tpl, vars_dict, clean_sep) + ext)


def compute_render_target(proj_path, content, rules=None, render_rule=None, file_prefix="", author="", version_tag=""):
    if not proj_path:
        return None, None
    if rules is None:
        rules = load_spec_rules()
    fmt = rules.get("formats", {})
    clean_sep = fmt.get("cleanEmptySeparators", True) is not False
    seq_digits = int(fmt.get("seqDigits") or 2)
    if render_rule is None:
        r_list = get_cg_render_rules(rules)
        render_rule = r_list[0] if r_list else get_naming_rule(rules, "CG_RENDER_DIR")
    cg_cfg = get_cg_scan_config(rules)
    cg_rel = (cg_cfg.get("dir") or "04_CG三维工程").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)

    safe_content = sanitize_name(content) or (render_rule.get("defaultContent") if render_rule else None) or "场景渲染"
    today = format_spec_date(fmt)
    cur_ver = (version_tag or "").strip() or format_spec_version(1, 0, "major", fmt)
    author_enabled = load_global_config().get("enableAuthor", True) is not False
    vars_dict = {
        "P": sanitize_name(file_prefix) or "",
        "O": safe_content,
        "V": cur_ver,
        "D": today,
        "A": (sanitize_name(author) or "未署名") if author_enabled else "",
        "R": "1080p",
        "SEQ": f"{1:0{seq_digits}d}",
    }

    dir_tpl = (
        (render_rule.get("dir") if render_rule else os.path.join(cg_rel, "04_渲染序列_RENDER", "{D}_{O}_{SEQ}"))
        .replace("/", os.sep)
        .replace("\\", os.sep)
        .strip(os.sep)
    )
    file_tpl = (render_rule.get("template") if render_rule and render_rule.get("template") else "{O}_{SEQ}_")
    if "{SEQ}" in dir_tpl:
        segs = dir_tpl.split(os.sep)
        before_seq = []
        for seg in segs:
            if "{SEQ}" in seg:
                break
            before_seq.append(expand_spec_template(seg, vars_dict, clean_sep))
        scan_parent = os.path.join(proj_path, *before_seq) if before_seq else proj_path
        vars_dict["SEQ"] = get_next_date_seq(scan_parent, today, seq_digits)
        target_dir = os.path.join(proj_path, expand_spec_template(dir_tpl, vars_dict, clean_sep))
    else:
        target_dir = os.path.join(proj_path, expand_spec_template(dir_tpl, vars_dict, clean_sep))
        if "{SEQ}" in file_tpl:
            vars_dict["SEQ"] = get_next_date_seq(target_dir, today, seq_digits)

    ext = (render_rule.get("defaultExt") if render_rule else "") or ""
    prefix = os.path.join(target_dir, expand_spec_template(file_tpl, vars_dict, clean_sep) + ext)
    return target_dir, prefix


def get_rel_path_in_project(proj_path, file_path):
    root = os.path.normpath(proj_path).rstrip("\\/")
    full = os.path.normpath(file_path)
    if full.lower().startswith(root.lower() + os.sep):
        return full[len(root) + 1:].replace("/", "\\")
    return full.replace("/", "\\")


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


def upsert_project_note(proj_path, rel_path, kind, star_val, note_text):
    norm_rel = rel_path.replace("/", "\\").lstrip("\\")
    notes = load_project_notes(proj_path)
    new_items = [
        it for it in notes.get("items", [])
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() != norm_rel.lower()
    ]
    clean_star = star_val if star_val in ("main", "key", "test") else ""
    clean_note = (note_text or "").strip()
    if clean_star or clean_note:
        new_items.append({
            "relPath": norm_rel,
            "kind": kind or "BL",
            "star": clean_star,
            "note": clean_note,
            "updatedAt": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
        })
    notes["items"] = new_items
    save_project_notes(proj_path, notes)


def scan_blend_files(proj_path, rules=None):
    if not proj_path or not os.path.isdir(proj_path):
        return []
    if rules is None:
        rules = load_spec_rules()
    cg_cfg = get_cg_scan_config(rules)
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
    excluded_dirs_low = {"备份", "backup"}
    root_excl = (rules.get("scanRoots") or {}).get("excludeDirs")
    app_excl = cg_cfg.get("excludeDirs") if isinstance(cg_cfg, dict) else None
    if isinstance(root_excl, list) or isinstance(app_excl, list):
        for d_name in (root_excl or []) + (app_excl or []):
            if d_name:
                excluded_dirs_low.add(str(d_name).strip().lower())
    else:
        for d_name in ("02_模型资产_MODEL", "03_材质贴图_TEXTURE", "04_渲染序列_RENDER", "05_三维参考图_REF"):
            excluded_dirs_low.add(d_name.lower())
    rows = []
    for root, dirs, files in os.walk(cg_root):
        dirs[:] = [d for d in dirs if d.lower() not in excluded_dirs_low]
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
        m2 = re.match(rf"^{re.escape(proj_prefix)}_(.+)$", base, flags=re.IGNORECASE)
        if m2:
            return m2.group(1)
    return re.sub(r"^[^_]+_CG_", "", base, flags=re.IGNORECASE)


def launch_desktop_tool():
    root = get_tool_root()
    if not root:
        return False, "未定位到 ProjectSpecTool 目录"
    exe_path = os.path.join(root, "项目规范助手.exe")
    if os.path.isfile(exe_path):
        subprocess.Popen([exe_path], cwd=root)
        return True, exe_path
    ps1_path = os.path.join(root, "ProjectSpecTool.ps1")
    if os.path.isfile(ps1_path):
        subprocess.Popen(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1_path],
            cwd=root,
        )
        return True, ps1_path
    return False, exe_path
