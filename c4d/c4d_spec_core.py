# -*- coding: utf-8 -*-
"""
c4d_spec_core.py - Shared Cinema 4D (2023-2026) helper for ProjectSpecTool
"""
import datetime
import json
import os
import re
import subprocess
import c4d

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
            {"kind": "CG", "label": "C4D 工程", "dir": "04_CG三维工程", "ext": ".c4d"}
        ],
        "scanRoots": {
            "CG": {"dir": "04_CG三维工程", "ext": ".c4d"},
            "draftFolderName": "00_测试草稿",
        },
        "namingRules": [
            {
                "key": "CG_PROJ",
                "label": "C4D 三维工程",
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
                "label": "C4D 渲染输出序列",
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
    for kind_target in ("C4D", "CG"):
        for sa in rules.get("scanApps", []):
            if isinstance(sa, dict) and sa.get("kind") == kind_target:
                return sa
    return rules.get("scanRoots", {}).get("CG", {"dir": "04_CG三维工程", "ext": ".c4d"})


def get_naming_rule(rules, key):
    for r in rules.get("namingRules", []):
        if isinstance(r, dict) and r.get("key") == key:
            return r
    for r in get_default_rules()["namingRules"]:
        if r.get("key") == key:
            return r
    return None


def get_cg_save_rule(rules):
    for r in rules.get("namingRules", []):
        if isinstance(r, dict) and isinstance(r.get("targetApps"), list) and "c4d_save" in r["targetApps"]:
            return r
    return get_naming_rule(rules, "CG_PROJ")


def get_c4d_render_rules(rules):
    out = []
    for r in rules.get("namingRules", []):
        if not isinstance(r, dict):
            continue
        apps = r.get("targetApps")
        if isinstance(apps, list):
            if "c4d_render" in apps:
                out.append(r)
        elif r.get("key") == "CG_RENDER_DIR":
            out.append(r)
    if not out:
        out = [get_naming_rule(rules, "CG_RENDER_DIR")]
    return out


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


def find_project_from_doc(doc):
    if not doc:
        return None
    cur = doc.GetDocumentPath()
    for _ in range(6):
        if not cur:
            break
        if os.path.exists(os.path.join(cur, ".project_spec.json")):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    return None


def list_managed_projects(cfg):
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


def parse_scene_from_doc(doc):
    rules = load_spec_rules()
    fmt = rules.get("formats", {})
    cg_rule = get_cg_save_rule(rules)
    default_c = (cg_rule.get("defaultContent") if cg_rule else None) or "主场景"
    if not doc:
        return default_c
    nm = doc.GetDocumentName() or ""
    low = nm.lower()
    if not nm or low.startswith("untitled") or nm.startswith("未标题"):
        return default_c
    proj_prefix = ""
    found_proj = find_project_from_doc(doc)
    if found_proj:
        proj_prefix = read_project_meta(found_proj).get("filePrefix") or ""
    ext = (cg_rule.get("defaultExt") if cg_rule else None) or ".c4d"
    base = re.sub(rf"{re.escape(ext)}$", "", nm, flags=re.IGNORECASE)
    vp = re.escape(fmt.get("versionPrefix") or "V")
    ft = re.escape(fmt.get("finalTag") or "VF")
    tpl = (cg_rule.get("template") if cg_rule else "") or ""
    if "{O}" in tpl:
        before_o, after_o = tpl.split("{O}", 1)
        parts = re.split(r"(\{[^}]+\})", before_o)
        before_pat = "".join(
            (re.escape(proj_prefix) if (p == "{P}" and proj_prefix) else (".+?" if p.startswith("{") and p.endswith("}") else re.escape(p)))
            for p in parts
        )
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


def get_next_version_in_dir(target_dir, prefix_filter, mode, formats=None):
    fmt = formats or {"versionPrefix": "V", "versionDigits": 2, "minorSeparator": "_", "minorDigits": 2}
    vp = re.escape(fmt.get("versionPrefix") or "V")
    ms = re.escape(fmt.get("minorSeparator") or "_")
    ver_re = re.compile(rf"(?:^|[_-]){vp}(\d{{1,4}})(?:{ms}(\d{{1,3}}))?(?:[_.-]|$)", flags=re.IGNORECASE)
    max_maj = 0
    max_min = 0
    if os.path.isdir(target_dir):
        for fn in os.listdir(target_dir):
            if not fn.lower().endswith(".c4d"):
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
        self.detected = find_project_from_doc(doc)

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

        self.AddStaticText(0, c4d.BFH_LEFT, 90, 0, "场景名(人话)：")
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
        target = self.detected or self.cfg.get("lastProjectPath", "")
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
        author_enabled = self.cfg.get("enableAuthor", True) is not False
        author = (sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名") if author_enabled else ""
        scene = sanitize_name(self.GetString(self.ID_SCENE)) or "主场景"
        mode = self.GetInt32(self.ID_MODE)

        base_dir = os.path.join(proj["path"], "04_CG三维工程", "01_三维源工程")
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
            ok = c4d.documents.SaveDocument(self.doc, target, c4d.SAVEDOCUMENTFLAGS_0, c4d.FORMAT_C4DEXPORT)
            if ok:
                self.doc.SetDocumentPath(os.path.dirname(target))
                self.doc.SetDocumentName(os.path.basename(target))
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
        self.detected = find_project_from_doc(doc)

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
        self.AddStaticText(0, c4d.BFH_LEFT, 0, 0, "渲染目录与文件名前缀预览（同一天自动递增 _01/_02）：")
        self.AddMultiLineEditText(self.ID_PREVIEW, c4d.BFH_SCALEFIT, 400, 48, c4d.DR_MULTILINE_READONLY)
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_RIGHT, 2, 0, "")
        self.GroupBorderSpace(10, 0, 10, 10)
        self.AddButton(self.ID_BTN_APPLY, c4d.BFH_RIGHT, 150, 22, "写入路径并打开渲染设置")
        self.AddButton(self.ID_BTN_CANCEL, c4d.BFH_RIGHT, 80, 22, "取消")
        self.GroupEnd()
        return True

    def InitValues(self):
        target = self.detected or self.cfg.get("lastProjectPath", "")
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
        content = sanitize_name(self.GetString(self.ID_CONTENT)) or "场景渲染"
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


def upsert_project_note(proj_path, rel_path, kind, star, note):
    norm_rel = rel_path.replace("/", "\\").lstrip("\\")
    data = load_project_notes(proj_path)
    next_items = [
        it for it in data.get("items", [])
        if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() != norm_rel.lower()
    ]
    clean_star = star if star in ("main", "key", "test") else ""
    clean_note = (note or "").strip()
    if clean_star or clean_note:
        next_items.append({
            "relPath": norm_rel,
            "kind": kind,
            "star": clean_star,
            "note": clean_note,
            "updatedAt": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
        })
    data["items"] = next_items
    save_project_notes(proj_path, data)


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
    cg_cfg = get_cg_scan_config(rules)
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


class DockableCgSpecDialog(c4d.gui.GeDialog):
    ID_SCROLL = 3999
    ID_SCROLL_VIEW = 3997
    ID_GRP_PAGES = 3998
    ID_QUICKTAB = 3900
    ID_GRP_SAVE_RENDER = 3901
    ID_GRP_VIEW_FILES = 3902
    ID_GRP_SETTINGS = 3903

    ID_PROJ_BADGE = 3000
    ID_PROJ = 3001
    ID_BTN_REFRESH = 3002
    ID_BTN_NEW_PROJ = 3008
    ID_BTN_SET_GLOBAL = 3014
    ID_PREFIX = 3003
    ID_AUTHOR = 3004
    ID_BTN_SAVE_AUTHOR = 3005
    ID_BTN_OPEN_DESKTOP = 3009

    ID_SCENE = 3006
    ID_SCENE_LABEL = 3015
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
    ID_REN_RULE = 3025
    ID_REN_RULE_ROW = 3026
    ID_CUR_STAR = 3034
    ID_CUR_NOTE = 3035
    ID_BTN_SAVE_CUR_NOTE = 3036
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
        self.render_rules = []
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
        self.AddStaticText(self.ID_SCENE_LABEL, c4d.BFH_LEFT, 64, 0, "场景名：")
        self.AddEditText(self.ID_SCENE, c4d.BFH_SCALEFIT, 60, 0)
        self.AddButton(self.ID_BTN_DETECT_SCENE, c4d.BFH_RIGHT, 62, 18, "读文件名")
        self.GroupEnd()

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

        self.GroupBegin(self.ID_REN_RULE_ROW, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 64, 0, "输出规则：")
        self.AddComboBox(self.ID_REN_RULE, c4d.BFH_SCALEFIT, 100, 0)
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 64, 0, "渲染名：")
        self.AddEditText(self.ID_REN_CONTENT, c4d.BFH_SCALEFIT, 60, 0)
        self.AddButton(self.ID_BTN_SYNC_SCENE, c4d.BFH_RIGHT, 62, 18, "同场景名")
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
        return True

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

    def _on_tree_doubleclick(self, obj):
        self._confirm_and_open_item(obj)

    def refresh_tree_list(self, keep_rel="", keep_page=False):
        proj = self._get_selected_project()
        if not proj:
            self.tree_items = []
            self._total_pages = 1
            self._tree_page = 0
            if self.tree_gui:
                self.tree_gui.SetRoot(self.tree_items, self.tree_model, None)
                self.tree_gui.Refresh()
            self.SetString(self.ID_TXT_PAGE, "0/0页")
            self.SetString(self.ID_TREE_SEL_NAME, "未选中工程")
            return

        kw = self.GetString(self.ID_SEARCH).strip().lower()
        fmode = self.GetInt32(self.ID_FILTER_MODE)
        show_full = self.GetBool(self.ID_CHK_FULLNAME)
        show_all = self.GetBool(self.ID_CHK_SHOW_ALL)
        proj_prefix = proj.get("prefix", "")
        rows = scan_cg_files(proj["path"])
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        cur_rel = _get_rel_path_in_project(proj["path"], cur_full).lower() if cur_full else ""
        target_rel = (keep_rel or cur_rel).lower()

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
        if not selected_item and visible:
            visible[0]["selected"] = True
            selected_item = visible[0]

        self.tree_items = visible
        if self.tree_gui:
            self.tree_gui.SetRoot(self.tree_items, self.tree_model, None)
            self.tree_gui.Refresh()
        self.LayoutChanged(self.ID_SCROLL_VIEW)

        if selected_item:
            self._on_tree_select(selected_item)
        else:
            self.SetString(self.ID_TREE_SEL_NAME, "未选中工程")
            self.SetInt32(self.ID_TREE_STAR, 0)
            self.SetString(self.ID_TREE_NOTE, "")

    def refresh_current_doc_note(self):
        proj = self._get_selected_project()
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        if not proj or not cur_full:
            self.SetInt32(self.ID_CUR_STAR, 0)
            self.SetString(self.ID_CUR_NOTE, "")
            self.SetString(self.ID_STATUS, "未保存工程（存后可写备注）")
            return
        notes = load_project_notes(proj["path"])
        rel = _get_rel_path_in_project(proj["path"], cur_full).lower()
        match = None
        for it in notes.get("items", []):
            if it.get("relPath", "").replace("/", "\\").lstrip("\\").lower() == rel:
                match = it
                break
        if match:
            star = match.get("star", "")
            self.SetInt32(self.ID_CUR_STAR, self._star_to_idx(star))
            self.SetString(self.ID_CUR_NOTE, match.get("note", ""))
            lbl = "★主工程" if star == "main" else ("☆重点" if star == "key" else ("测试" if star == "test" else "已备注"))
            self.SetString(self.ID_STATUS, f"当前：{lbl}")
        else:
            self.SetInt32(self.ID_CUR_STAR, 0)
            self.SetString(self.ID_CUR_NOTE, "")
            self.SetString(self.ID_STATUS, f"当前：{os.path.basename(cur_full)}")

    def refresh_state(self):
        doc = c4d.documents.GetActiveDocument()
        self._last_doc_fullpath = self._get_doc_fullpath(doc)
        rules = load_spec_rules()
        fmt = rules.get("formats", {})
        final_tag = fmt.get("finalTag") or "VF"
        self.SetString(self.ID_BTN_SAVE_VF, f"存最终版 ({final_tag})")
        cg_save_rule = get_cg_save_rule(rules)
        scene_lbl = (cg_save_rule.get("contentLabel") if cg_save_rule else None) or "场景名"
        self.SetString(self.ID_SCENE_LABEL, f"{scene_lbl}：")
        self.render_rules = get_c4d_render_rules(rules)
        self.FreeChildren(self.ID_REN_RULE)
        for idx_r, rr in enumerate(self.render_rules):
            self.AddChild(self.ID_REN_RULE, idx_r, rr.get("label") or rr.get("key") or "渲染输出")
        self.SetInt32(self.ID_REN_RULE, 0)
        self.HideElement(self.ID_REN_RULE_ROW, len(self.render_rules) <= 1)
        self.LayoutChanged(self.ID_GRP_SAVE_RENDER)

        self.cfg = load_global_config()
        self.projects = list_managed_projects(self.cfg)
        self.FreeChildren(self.ID_PROJ)
        self.AddChild(self.ID_PROJ, 0, "（请选择项目...）")

        detected = find_project_from_doc(doc)
        target = detected or self.cfg.get("lastProjectPath", "")
        sel_idx = 0
        for idx, p in enumerate(self.projects):
            self.AddChild(self.ID_PROJ, idx + 1, p["name"])
            if target and os.path.normpath(p["path"]).lower() == os.path.normpath(target).lower():
                sel_idx = idx + 1
        self.SetInt32(self.ID_PROJ, sel_idx)
        if sel_idx > 0:
            active_proj = self.projects[sel_idx - 1]
            self.SetString(self.ID_PREFIX, active_proj["prefix"])
            if detected:
                self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已识别）")
            else:
                self.SetString(self.ID_PROJ_BADGE, "来源：桌面端全局激活项目（新工程请核对）")
        else:
            self.SetString(self.ID_PREFIX, "")
            if self.projects:
                self.SetString(self.ID_PROJ_BADGE, "无全局激活项目：请先在上方选项目或点【新建】")
            else:
                self.SetString(self.ID_PROJ_BADGE, "未找到项目，请点【新建】创建或关联")
                self.SetString(self.ID_STATUS, "请先用桌面助手建项/关联")

        self.SetString(self.ID_AUTHOR, self.cfg.get("defaultAuthor", ""))
        scene = parse_scene_from_doc(doc)
        self.SetString(self.ID_SCENE, scene)
        self.SetString(self.ID_REN_CONTENT, scene)
        self.refresh_current_doc_note()
        self.refresh_tree_list()
        self._update_render_preview()

    def _get_selected_project(self):
        if not self.projects:
            return None
        idx = self.GetInt32(self.ID_PROJ)
        if 1 <= idx <= len(self.projects):
            return self.projects[idx - 1]
        return None

    def _get_selected_render_rule(self, rules):
        r_list = self.render_rules or get_c4d_render_rules(rules)
        idx = self.GetInt32(self.ID_REN_RULE)
        if 0 <= idx < len(r_list):
            return r_list[idx]
        return r_list[0]

    def _compute_render_target(self):
        proj = self._get_selected_project()
        if not proj:
            return None, None
        rules = load_spec_rules()
        fmt = rules.get("formats", {})
        clean_sep = fmt.get("cleanEmptySeparators", True) is not False
        seq_digits = int(fmt.get("seqDigits") or 2)
        rule = self._get_selected_render_rule(rules)
        default_c = (rule.get("defaultContent") if rule else None) or "场景渲染"
        content = sanitize_name(self.GetString(self.ID_REN_CONTENT)) or default_c
        today = format_spec_date(fmt)
        doc = c4d.documents.GetActiveDocument()
        cur_ver = parse_version_from_filename(doc.GetDocumentName() if doc else "", fmt)
        author_enabled = self.cfg.get("enableAuthor", True) is not False
        cur_author = (sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名") if author_enabled else ""
        vars_dict = {"P": proj.get("prefix", ""), "O": content, "V": cur_ver, "D": today, "A": cur_author, "R": "1080p", "SEQ": f"{1:0{seq_digits}d}"}
        dir_tpl = (rule.get("dir") if rule else r"04_CG三维工程\04_渲染序列_RENDER\{D}_{O}_{SEQ}").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
        file_tpl = (rule.get("template") if rule else "{O}_{SEQ}_")
        if "{SEQ}" in dir_tpl:
            segs = dir_tpl.split(os.sep)
            before = [expand_spec_template(s, vars_dict, clean_sep) for s in segs[:next(i for i, s in enumerate(segs) if "{SEQ}" in s)]]
            scan_parent = os.path.join(proj["path"], *before) if before else proj["path"]
            vars_dict["SEQ"] = get_next_date_seq(scan_parent, today, seq_digits)
            target_dir = os.path.join(proj["path"], expand_spec_template(dir_tpl, vars_dict, clean_sep))
        else:
            target_dir = os.path.join(proj["path"], expand_spec_template(dir_tpl, vars_dict, clean_sep))
            if "{SEQ}" in file_tpl:
                vars_dict["SEQ"] = get_next_date_seq(target_dir, today, seq_digits)
        prefix = os.path.join(target_dir, expand_spec_template(file_tpl, vars_dict, clean_sep) + (rule.get("defaultExt") or ""))
        return target_dir, prefix

    def _update_render_preview(self):
        _, prefix = self._compute_render_target()
        self.SetString(self.ID_REN_PREVIEW, prefix or "请先在【项目设置】选项目")

    def _open_desktop_tool(self):
        tool_root = get_tool_root()
        if not tool_root:
            c4d.gui.MessageDialog("未定位到 ProjectSpecTool 工具目录。\n请先手动运行一次《项目规范助手.exe》或执行一键安装脚本。")
            return
        exe_path = os.path.join(tool_root, "项目规范助手.exe")
        bat_path = os.path.join(tool_root, "启动项目规范助手.bat")
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        if os.path.exists(exe_path):
            subprocess.Popen([exe_path], cwd=tool_root)
        elif os.path.exists(bat_path):
            subprocess.Popen(["cmd.exe", "/c", bat_path], cwd=tool_root, creationflags=flags)
        else:
            c4d.gui.MessageDialog(f"找不到桌面端启动程序：\n{exe_path}")

    def _confirm_target_project(self, proj, action_label, target_path):
        doc = c4d.documents.GetActiveDocument()
        detected = find_project_from_doc(doc)
        if detected and os.path.normpath(detected).lower() == os.path.normpath(proj["path"]).lower():
            return True
        return c4d.gui.QuestionDialog(
            f"当前工程尚未保存（或不在所选项目目录内）。\n\n"
            f"即将按项目【{proj['name']}】{action_label}到：\n{target_path}\n\n"
            f"确认保存到这个项目吗？\n"
            f"（如果是做新项目，请点“否”，先在顶部下拉切换项目，或点“新建”打开桌面端建项）"
        )

    def _save_project(self, mode):
        proj = self._get_selected_project()
        if not proj:
            c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目（或点【新建】创建项目）。")
            return
        doc = c4d.documents.GetActiveDocument()
        rules = load_spec_rules()
        fmt = rules.get("formats", {})
        clean_sep = fmt.get("cleanEmptySeparators", True) is not False
        seq_digits = int(fmt.get("seqDigits") or 2)
        cg_rule = get_cg_save_rule(rules)
        ext = (cg_rule.get("defaultExt") if cg_rule else None) or ".c4d"
        default_c = (cg_rule.get("defaultContent") if cg_rule else None) or "主场景"
        prefix = sanitize_name(self.GetString(self.ID_PREFIX)) or "项目"
        author_enabled = self.cfg.get("enableAuthor", True) is not False
        author = (sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名") if author_enabled else ""
        scene = sanitize_name(self.GetString(self.ID_SCENE)) or default_c
        today = format_spec_date(fmt)
        v1 = format_spec_version(1, 0, "major", fmt)
        vars_dict = {"P": prefix, "O": scene, "V": v1, "D": today, "A": author, "R": "1080p", "SEQ": f"{1:0{seq_digits}d}"}
        base_rel = (cg_rule.get("dir") if cg_rule else r"04_CG三维工程\01_三维源工程").replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
        base_dir = os.path.join(proj["path"], expand_spec_template(base_rel, vars_dict, clean_sep))

        if mode == "draft":
            draft_rel = (cg_rule.get("draftDir") if cg_rule and cg_rule.get("draftDir") else os.path.join(base_rel, "00_测试草稿")).replace("/", os.sep).replace("\\", os.sep).strip(os.sep)
            draft_dir = os.path.join(proj["path"], expand_spec_template(draft_rel, vars_dict, clean_sep))
            vars_dict["SEQ"] = get_next_date_seq(draft_dir, today, seq_digits)
            draft_tpl = (cg_rule.get("draftTemplate") if cg_rule and cg_rule.get("draftTemplate") else "{O}_{D}_{SEQ}")
            target = os.path.join(draft_dir, expand_spec_template(draft_tpl, vars_dict, clean_sep) + ext)
        elif mode == "vf":
            vars_dict["V"] = fmt.get("finalTag") or "VF"
            tpl = (cg_rule.get("template") if cg_rule else "{P}_CG_{O}_{V}_{A}")
            target = os.path.join(base_dir, expand_spec_template(tpl, vars_dict, clean_sep) + ext)
        else:
            tpl = (cg_rule.get("template") if cg_rule else "{P}_CG_{O}_{V}_{A}")
            ver_prefix = get_version_prefix_from_template(tpl, vars_dict) or f"{prefix}_CG_{scene}_"
            vars_dict["V"] = get_next_version_in_dir(base_dir, ver_prefix, mode, fmt)
            target = os.path.join(base_dir, expand_spec_template(tpl, vars_dict, clean_sep) + ext)

        final_tag = fmt.get("finalTag") or "VF"
        mode_labels = {
            "minor": "小版本 (+0.1)",
            "major": "正式版 (V+1)",
            "vf": f"最终版 ({final_tag})",
            "draft": "测试草稿",
        }
        mode_lbl = mode_labels.get(mode, mode)
        detected = find_project_from_doc(doc)
        in_proj = bool(detected and os.path.normpath(detected).lower() == os.path.normpath(proj["path"]).lower())
        fn = os.path.basename(target)
        parent_dir = os.path.dirname(target)
        parts = []
        if not in_proj:
            parts.append("当前工程尚未保存（或不在所选项目目录内）。\n")
        parts.append(f"即将另存为【{mode_lbl}】：")
        parts.append(f"文件名：{fn}")
        parts.append(f"目录：{parent_dir}")
        parts.append(f"项目：{proj['name']}")
        if os.path.exists(target):
            parts.append("\n⚠️ 注意：目标文件已存在，继续将覆盖原文件！")
        parts.append("\n确认执行保存吗？（防卡顿误触保护；日常保存请继续 Ctrl+S）")
        if not in_proj:
            parts.append("（如果是做新项目，请点“否”，先在顶部切换项目或点“新建”）")
        if not c4d.gui.QuestionDialog("\n".join(parts)):
            return
        os.makedirs(os.path.dirname(target), exist_ok=True)
        ok = c4d.documents.SaveDocument(doc, target, c4d.SAVEDOCUMENTFLAGS_0, c4d.FORMAT_C4DEXPORT)
        if ok:
            doc.SetDocumentPath(os.path.dirname(target))
            doc.SetDocumentName(os.path.basename(target))
            self._last_doc_fullpath = target
            self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已识别）")
            author_val = self.GetString(self.ID_AUTHOR).strip()
            if author_val and author_val != self.cfg.get("defaultAuthor", ""):
                self.cfg = load_global_config()
                self.cfg["defaultAuthor"] = author_val
                save_global_config(self.cfg)

            star_val = self._idx_to_star(self.GetInt32(self.ID_CUR_STAR))
            note_str = self.GetString(self.ID_CUR_NOTE).strip()
            if star_val or note_str:
                rel = _get_rel_path_in_project(proj["path"], target)
                upsert_project_note(proj["path"], rel, "CG", star_val, note_str)

            self.refresh_current_doc_note()
            self.refresh_tree_list()
            c4d.EventAdd()
            self.SetString(self.ID_STATUS, f"已保存：{os.path.basename(target)}")
        else:
            c4d.gui.MessageDialog("保存失败，请检查权限或路径。")

    def _save_current_note(self):
        proj = self._get_selected_project()
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        if not proj or not cur_full:
            c4d.gui.MessageDialog("请先保存当前 C4D 工程，再保存备注。")
            return
        rel = _get_rel_path_in_project(proj["path"], cur_full)
        star_val = self._idx_to_star(self.GetInt32(self.ID_CUR_STAR))
        note_val = self.GetString(self.ID_CUR_NOTE).strip()
        upsert_project_note(proj["path"], rel, "CG", star_val, note_val)
        self.refresh_current_doc_note()
        self.refresh_tree_list(keep_rel=rel)
        self.SetString(self.ID_STATUS, f"已存备注：{os.path.basename(cur_full)}")

    def _save_tree_item_note(self):
        proj = self._get_selected_project()
        item = self._get_selected_tree_item()
        if not proj or not item:
            c4d.gui.MessageDialog("请先在列表里点选一个工程文件。")
            return
        star_val = self._idx_to_star(self.GetInt32(self.ID_TREE_STAR))
        note_val = self.GetString(self.ID_TREE_NOTE).strip()
        upsert_project_note(proj["path"], item["relPath"], "CG", star_val, note_val)
        self.refresh_current_doc_note()
        self.refresh_tree_list(keep_rel=item["relPath"])

    def _open_tree_item(self):
        item = self._get_selected_tree_item()
        if not item:
            c4d.gui.MessageDialog("请先在列表里点选一个工程文件。")
            return
        self._confirm_and_open_item(item)

    def _apply_render(self):
        proj = self._get_selected_project()
        target_dir, prefix = self._compute_render_target()
        if not proj or not target_dir:
            c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目（或点【新建】创建项目）。")
            return
        if not self._confirm_target_project(proj, "设置渲染输出", target_dir):
            return
        doc = c4d.documents.GetActiveDocument()
        os.makedirs(target_dir, exist_ok=True)
        rd = doc.GetActiveRenderData()
        rd[c4d.RDATA_SAVEIMAGE] = True
        rd[c4d.RDATA_PATH] = prefix
        if self.GetBool(self.ID_SYNC_MP):
            rd[c4d.RDATA_MULTIPASS_FILENAME] = prefix
            _update_octane_pass_path(rd, prefix)
        c4d.EventAdd()
        self.SetString(self.ID_STATUS, "已写入路径，请核对渲染设置")
        c4d.CallCommand(12161)

    def CoreMessage(self, id, msg):
        if id == c4d.EVMSG_DOCUMENTRECALCULATED or id == c4d.EVMSG_CHANGE:
            doc = c4d.documents.GetActiveDocument()
            cur_full = self._get_doc_fullpath(doc)
            if cur_full != self._last_doc_fullpath:
                self._last_doc_fullpath = cur_full
                detected = find_project_from_doc(doc)
                if detected:
                    for idx, p in enumerate(self.projects):
                        if os.path.normpath(p["path"]).lower() == os.path.normpath(detected).lower():
                            self.SetInt32(self.ID_PROJ, idx + 1)
                            self.SetString(self.ID_PREFIX, p["prefix"])
                            self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已识别）")
                            break
                else:
                    self.cfg = load_global_config()
                    last_p = self.cfg.get("lastProjectPath", "")
                    matched_idx = 0
                    for idx, p in enumerate(self.projects):
                        if last_p and os.path.normpath(p["path"]).lower() == os.path.normpath(last_p).lower():
                            matched_idx = idx + 1
                            break
                    self.SetInt32(self.ID_PROJ, matched_idx)
                    if matched_idx > 0:
                        self.SetString(self.ID_PREFIX, self.projects[matched_idx - 1]["prefix"])
                        self.SetString(self.ID_PROJ_BADGE, "来源：桌面端全局激活项目（新工程请核对）")
                    else:
                        self.SetString(self.ID_PREFIX, "")
                        self.SetString(self.ID_PROJ_BADGE, "无全局激活项目：请先在上方选项目或点【新建】")
                scene = parse_scene_from_doc(doc)
                self.SetString(self.ID_SCENE, scene)
                self.SetString(self.ID_REN_CONTENT, scene)
                self.refresh_current_doc_note()
                self.refresh_tree_list()
                self._update_render_preview()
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
            if p:
                self.SetString(self.ID_PREFIX, p["prefix"])
                detected = find_project_from_doc(c4d.documents.GetActiveDocument())
                if detected and os.path.normpath(detected).lower() == os.path.normpath(p["path"]).lower():
                    self.SetString(self.ID_PROJ_BADGE, "来源：本工程所属项目（已识别）")
                else:
                    self.SetString(self.ID_PROJ_BADGE, "来源：仅当前 C4D 面板切换（不影响其他软件）")
            else:
                self.SetString(self.ID_PREFIX, "")
                self.SetString(self.ID_PROJ_BADGE, "未选定项目：请在上方下拉选择或点【新建】")
            self.refresh_current_doc_note()
            self.refresh_tree_list()
            self._update_render_preview()
        elif id in (self.ID_BTN_NEW_PROJ, self.ID_BTN_OPEN_DESKTOP):
            self._open_desktop_tool()
        elif id == self.ID_BTN_SET_GLOBAL:
            p = self._get_selected_project()
            if not p:
                c4d.gui.MessageDialog("请先在顶部下拉框选择一个项目。")
                return True
            self.cfg = load_global_config()
            self.cfg["lastProjectPath"] = p["path"]
            save_global_config(self.cfg)
            self.SetString(self.ID_PROJ_BADGE, "来源：已设为全局激活项目")
            self.SetString(self.ID_STATUS, f"已设为全局：{p['name']}")
        elif id == self.ID_BTN_POPUP_NOTE:
            item = self._get_selected_tree_item()
            if not item:
                c4d.gui.MessageDialog("请先在列表里点选一个工程文件。")
                return True
            pop = NotePopupDialog(f"编辑备注 - {item['fileName']}", self.GetString(self.ID_TREE_NOTE))
            pop.Open(c4d.DLG_TYPE_MODAL_RESIZEABLE, defaultw=420, defaulth=300)
            if pop.confirmed:
                self.SetString(self.ID_TREE_NOTE, pop._text)
                self._save_tree_item_note()
        elif id in (self.ID_SEARCH, self.ID_FILTER_MODE):
            self._tree_page = 0
            self.refresh_tree_list(keep_page=True)
        elif id in (self.ID_CHK_FULLNAME, self.ID_CHK_SHOW_ALL, self.ID_BTN_SCAN_TREE):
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
            self.cfg = load_global_config()
            self.cfg["defaultAuthor"] = self.GetString(self.ID_AUTHOR).strip()
            save_global_config(self.cfg)
            self.SetString(self.ID_STATUS, f"已保存署名：{self.cfg['defaultAuthor']}")
        elif id == self.ID_BTN_DETECT_SCENE:
            scene = parse_scene_from_doc(c4d.documents.GetActiveDocument())
            self.SetString(self.ID_SCENE, scene)
        elif id == self.ID_REN_RULE:
            self._update_render_preview()
        elif id == self.ID_BTN_SYNC_SCENE:
            self.SetString(self.ID_REN_CONTENT, self.GetString(self.ID_SCENE))
            self._update_render_preview()
        elif id == self.ID_REN_CONTENT:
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
