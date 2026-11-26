# -*- coding: utf-8 -*-
"""
c4d_spec_core.py - Shared Cinema 4D (2023-2026) helper for ProjectSpecTool
"""
import datetime
import json
import os
import re
import c4d

GLOBAL_CFG_PATH = r"D:\Tools\ProjectSpecTool\config.json"


def load_global_config():
    if os.path.exists(GLOBAL_CFG_PATH):
        try:
            with open(GLOBAL_CFG_PATH, "r", encoding="utf-8-sig") as f:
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
    os.makedirs(os.path.dirname(GLOBAL_CFG_PATH), exist_ok=True)
    with open(GLOBAL_CFG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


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


def parse_scene_from_doc(doc):
    if not doc:
        return "主场景"
    nm = doc.GetDocumentName() or ""
    if not nm or nm.lower().startswith("untitled"):
        return "主场景"
    base = re.sub(r"\.c4d$", "", nm, flags=re.IGNORECASE)
    m = re.match(r"^.+?_CG_(.+?)_(?:V\d+|VF)", base, flags=re.IGNORECASE)
    if m:
        return m.group(1)
    base = re.sub(r"_V\d+(_\d+)?.*$", "", base, flags=re.IGNORECASE)
    return base or "主场景"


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
        author = sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名"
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
                idx = self.GetInt32(self.ID_PROJ)
                self.cfg["lastProjectPath"] = self.projects[idx]["path"]
                author_val = self.GetString(self.ID_AUTHOR).strip()
                if author_val:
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

            idx = self.GetInt32(self.ID_PROJ)
            self.cfg["lastProjectPath"] = self.projects[idx]["path"]
            save_global_config(self.cfg)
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
    items.sort(key=lambda x: 0 if x.get("star") == "main" else (1 if x.get("star") == "key" else 2))

    lines = [
        "项目重点工程与版本备忘（由《项目规范助手》自动同步）",
        "================================================",
    ]
    for it in items:
        star = it.get("star", "")
        tag = "[★主工程]" if star == "main" else ("[☆重点]" if star == "key" else "[备注]")
        rel = it.get("relPath", "").replace("/", "\\")
        fn = os.path.basename(rel)
        note_txt = f" —— {it['note']}" if it.get("note") else ""
        lines.append(f"{tag} [{it.get('kind', '')}] {fn}{note_txt}")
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
    clean_star = star if star in ("main", "key") else ""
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


def scan_cg_files(proj_path):
    cg_root = os.path.join(proj_path, "04_CG三维工程")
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
            if not fn.lower().endswith(".c4d"):
                continue
            full = os.path.join(root, fn)
            rel = _get_rel_path_in_project(proj_path, full)
            meta = note_map.get(rel.lower())
            star = meta.get("star", "") if meta else ""
            note = meta.get("note", "") if meta else ""
            is_draft = ("00_测试草稿" in rel)
            rank = 0 if star == "main" else (1 if star == "key" else (3 if is_draft else 2))
            try:
                mtime = os.path.getmtime(full)
            except Exception:
                mtime = 0
            rows.append({
                "relPath": rel,
                "fullPath": full,
                "fileName": fn,
                "star": star,
                "note": note,
                "isDraft": is_draft,
                "rank": rank,
                "mtime": mtime,
            })
    rows.sort(key=lambda x: x["mtime"], reverse=True)
    rows.sort(key=lambda x: x["rank"])
    return rows


class DockableCgSpecDialog(c4d.gui.GeDialog):
    ID_SCROLL = 3999
    ID_PROJ = 3001
    ID_BTN_REFRESH = 3002
    ID_PREFIX = 3003
    ID_AUTHOR = 3004
    ID_BTN_SAVE_AUTHOR = 3005
    ID_SCENE = 3006
    ID_BTN_DETECT_SCENE = 3007
    ID_SAVE_NOTE = 3018
    ID_CHK_MARK_STAR = 3019
    ID_BTN_SAVE_MINOR = 3010
    ID_BTN_SAVE_MAJOR = 3011
    ID_BTN_SAVE_VF = 3012
    ID_BTN_SAVE_DRAFT = 3013
    ID_REN_CONTENT = 3020
    ID_BTN_SYNC_SCENE = 3021
    ID_SYNC_MP = 3022
    ID_REN_PREVIEW = 3023
    ID_BTN_APPLY_RENDER = 3024
    ID_STATUS = 3030
    ID_BTN_TOGGLE_INSPECT = 3031
    ID_GRP_INSPECT = 3032
    ID_ALL_FILES = 3033
    ID_INSPECT_STAR = 3034
    ID_INSPECT_NOTE = 3035
    ID_BTN_SAVE_INSPECT = 3036
    ID_BTN_OPEN_INSPECT = 3037

    def __init__(self):
        super().__init__()
        self.cfg = load_global_config()
        self.projects = []
        self.cg_files = []
        self._last_doc_fullpath = None
        self._inspect_expanded = False

    def CreateLayout(self):
        self.SetTitle("项目规范助手")

        # ScrollGroup allows docking in narrow sidebars without crushing panels below
        self.ScrollGroupBegin(
            self.ID_SCROLL,
            c4d.BFH_SCALEFIT | c4d.BFV_SCALEFIT,
            c4d.SCROLLGROUP_VERT | c4d.SCROLLGROUP_AUTOVERT,
            0,
            0,
        )
        self.GroupBegin(0, c4d.BFH_SCALEFIT | c4d.BFV_TOP, 1, 0, "")
        self.GroupBorderSpace(6, 6, 6, 6)

        # 1. Project & Author
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "项目与署名")
        self.GroupBorder(c4d.BORDER_GROUP_IN)
        self.GroupBorderSpace(6, 5, 6, 6)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 40, 0, "项目:")
        self.AddComboBox(self.ID_PROJ, c4d.BFH_SCALEFIT, 80, 0)
        self.AddButton(self.ID_BTN_REFRESH, c4d.BFH_RIGHT, 42, 18, "刷新")
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 5, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 36, 0, "前缀:")
        self.AddEditText(self.ID_PREFIX, c4d.BFH_SCALEFIT, 50, 0)
        self.AddStaticText(0, c4d.BFH_LEFT, 36, 0, "署名:")
        self.AddEditText(self.ID_AUTHOR, c4d.BFH_SCALEFIT, 45, 0)
        self.AddButton(self.ID_BTN_SAVE_AUTHOR, c4d.BFH_RIGHT, 28, 18, "记")
        self.GroupEnd()
        self.GroupEnd()

        # 2. Save CG Project (Primary)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "CG 工程规范保存（平时仍可 Ctrl+S）")
        self.GroupBorder(c4d.BORDER_GROUP_IN)
        self.GroupBorderSpace(6, 5, 6, 6)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 48, 0, "场景名:")
        self.AddEditText(self.ID_SCENE, c4d.BFH_SCALEFIT, 70, 0)
        self.AddButton(self.ID_BTN_DETECT_SCENE, c4d.BFH_RIGHT, 58, 18, "读文件名")
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 38, 0, "备注:")
        self.AddEditText(self.ID_SAVE_NOTE, c4d.BFH_SCALEFIT, 70, 0)
        self.AddCheckbox(self.ID_CHK_MARK_STAR, c4d.BFH_RIGHT, 0, 0, "标☆重点")
        self.GroupEnd()

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddButton(self.ID_BTN_SAVE_MINOR, c4d.BFH_SCALEFIT, 80, 20, "存小版本(+0.1)")
        self.AddButton(self.ID_BTN_SAVE_MAJOR, c4d.BFH_SCALEFIT, 80, 20, "存正式版(V+1)")
        self.AddButton(self.ID_BTN_SAVE_VF, c4d.BFH_SCALEFIT, 80, 20, "存最终版(VF)")
        self.AddButton(self.ID_BTN_SAVE_DRAFT, c4d.BFH_SCALEFIT, 80, 20, "存测试草稿")
        self.GroupEnd()
        self.GroupEnd()

        # 3. Render Output (Primary)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 1, 0, "渲染输出（自动防重名并打开渲染设置）")
        self.GroupBorder(c4d.BORDER_GROUP_IN)
        self.GroupBorderSpace(6, 5, 6, 6)

        self.GroupBegin(0, c4d.BFH_SCALEFIT, 3, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 48, 0, "渲染名:")
        self.AddEditText(self.ID_REN_CONTENT, c4d.BFH_SCALEFIT, 70, 0)
        self.AddButton(self.ID_BTN_SYNC_SCENE, c4d.BFH_RIGHT, 58, 18, "同场景名")
        self.GroupEnd()

        self.AddCheckbox(self.ID_SYNC_MP, c4d.BFH_LEFT, 0, 0, "同步 Multi-Pass / Octane 路径")
        self.AddMultiLineEditText(self.ID_REN_PREVIEW, c4d.BFH_SCALEFIT, 100, 36, c4d.DR_MULTILINE_READONLY)
        self.AddButton(self.ID_BTN_APPLY_RENDER, c4d.BFH_SCALEFIT, 100, 22, "写入渲染路径并打开渲染设置")
        self.GroupEnd()

        # Status bar
        self.AddMultiLineEditText(self.ID_STATUS, c4d.BFH_SCALEFIT, 100, 30, c4d.DR_MULTILINE_READONLY)

        # 4. Auxiliary collapsible section at BOTTOM: View & Edit All CG Files + Notes
        self.AddButton(self.ID_BTN_TOGGLE_INSPECT, c4d.BFH_SCALEFIT, 100, 20, "▸ 查看本项目全部 CG 工程与备忘（辅助）")
        self.GroupBegin(self.ID_GRP_INSPECT, c4d.BFH_SCALEFIT, 1, 0, "工程清单与备忘")
        self.GroupBorder(c4d.BORDER_GROUP_IN)
        self.GroupBorderSpace(6, 5, 6, 6)

        self.AddComboBox(self.ID_ALL_FILES, c4d.BFH_SCALEFIT, 100, 0)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddStaticText(0, c4d.BFH_LEFT, 42, 0, "标记:")
        self.AddComboBox(self.ID_INSPECT_STAR, c4d.BFH_SCALEFIT, 80, 0)
        self.GroupEnd()
        self.AddMultiLineEditText(self.ID_INSPECT_NOTE, c4d.BFH_SCALEFIT, 100, 44, 0)
        self.GroupBegin(0, c4d.BFH_SCALEFIT, 2, 0, "")
        self.AddButton(self.ID_BTN_SAVE_INSPECT, c4d.BFH_SCALEFIT, 90, 20, "保存标记与备注")
        self.AddButton(self.ID_BTN_OPEN_INSPECT, c4d.BFH_SCALEFIT, 60, 20, "打开")
        self.GroupEnd()
        self.GroupEnd()

        self.GroupEnd()
        self.GroupEnd()
        return True

    def InitValues(self):
        self.SetBool(self.ID_SYNC_MP, True)
        self.SetBool(self.ID_CHK_MARK_STAR, False)
        self.AddChild(self.ID_INSPECT_STAR, 0, "普通")
        self.AddChild(self.ID_INSPECT_STAR, 1, "★ 主工程")
        self.AddChild(self.ID_INSPECT_STAR, 2, "☆ 重点工程")
        self._inspect_expanded = False
        self.HideElement(self.ID_GRP_INSPECT, True)
        self.refresh_state()
        return True

    def _get_doc_fullpath(self, doc):
        if not doc:
            return ""
        dp = doc.GetDocumentPath() or ""
        dn = doc.GetDocumentName() or ""
        if dp and dn and not dn.lower().startswith("untitled"):
            return os.path.join(dp, dn)
        return ""

    def _load_selected_inspect_details(self):
        if not self.cg_files:
            self.SetInt32(self.ID_INSPECT_STAR, 0)
            self.SetString(self.ID_INSPECT_NOTE, "")
            return
        idx = self.GetInt32(self.ID_ALL_FILES)
        if idx < 0 or idx >= len(self.cg_files):
            return
        item = self.cg_files[idx]
        star_idx = 1 if item["star"] == "main" else (2 if item["star"] == "key" else 0)
        self.SetInt32(self.ID_INSPECT_STAR, star_idx)
        self.SetString(self.ID_INSPECT_NOTE, item.get("note", ""))

    def refresh_all_files_ui(self, keep_rel=""):
        self.FreeChildren(self.ID_ALL_FILES)
        self.cg_files = []
        proj = self._get_selected_project()
        if not proj:
            self.SetString(self.ID_INSPECT_NOTE, "")
            return

        rows = scan_cg_files(proj["path"])
        self.cg_files = rows
        doc = c4d.documents.GetActiveDocument()
        cur_full = self._get_doc_fullpath(doc)
        cur_rel = _get_rel_path_in_project(proj["path"], cur_full) if cur_full else ""
        target_rel = (keep_rel or cur_rel).lower()
        sel_idx = 0
        cur_match = None

        for idx, row in enumerate(rows):
            prefix_tag = "★ " if row["star"] == "main" else ("☆ " if row["star"] == "key" else ("[草稿] " if row["isDraft"] else ""))
            self.AddChild(self.ID_ALL_FILES, idx, prefix_tag + row["fileName"])
            if target_rel and row["relPath"].lower() == target_rel:
                sel_idx = idx
            if cur_rel and row["relPath"].lower() == cur_rel.lower():
                cur_match = row

        if rows:
            self.SetInt32(self.ID_ALL_FILES, sel_idx)
        self._load_selected_inspect_details()

        if cur_match and (cur_match["star"] or cur_match["note"]):
            lbl = "★主工程" if cur_match["star"] == "main" else ("☆重点" if cur_match["star"] == "key" else "已备注")
            note_txt = f" | {cur_match['note']}" if cur_match["note"] else ""
            self.SetString(self.ID_STATUS, f"当前[{lbl}]{note_txt}")
        else:
            self.SetString(self.ID_STATUS, f"项目共 {len(rows)} 个 CG 工程（点下方可查全部与写备注）")

    def refresh_state(self):
        doc = c4d.documents.GetActiveDocument()
        self._last_doc_fullpath = self._get_doc_fullpath(doc)
        self.cfg = load_global_config()
        self.projects = list_managed_projects(self.cfg)
        self.FreeChildren(self.ID_PROJ)

        detected = find_project_from_doc(doc)
        target = detected or self.cfg.get("lastProjectPath", "")
        sel_idx = 0
        for idx, p in enumerate(self.projects):
            self.AddChild(self.ID_PROJ, idx, p["name"])
            if target and os.path.normpath(p["path"]).lower() == os.path.normpath(target).lower():
                sel_idx = idx
        if self.projects:
            self.SetInt32(self.ID_PROJ, sel_idx)
            self.SetString(self.ID_PREFIX, self.projects[sel_idx]["prefix"])
        else:
            self.SetString(self.ID_STATUS, "未检测到项目，请先用桌面【项目规范助手】创建或关联项目。")

        self.SetString(self.ID_AUTHOR, self.cfg.get("defaultAuthor", ""))
        scene = parse_scene_from_doc(doc)
        self.SetString(self.ID_SCENE, scene)
        self.SetString(self.ID_REN_CONTENT, scene)
        self.refresh_all_files_ui()
        self._update_render_preview()

    def _get_selected_project(self):
        if not self.projects:
            return None
        idx = self.GetInt32(self.ID_PROJ)
        if 0 <= idx < len(self.projects):
            return self.projects[idx]
        return None

    def _compute_render_target(self):
        proj = self._get_selected_project()
        if not proj:
            return None, None
        content = sanitize_name(self.GetString(self.ID_REN_CONTENT)) or "场景渲染"
        render_root = os.path.join(proj["path"], "04_CG三维工程", "04_渲染序列_RENDER")
        today = datetime.datetime.now().strftime("%Y%m%d")
        seq = get_next_date_seq(render_root, today)
        target_dir = os.path.join(render_root, f"{today}_{content}_{seq}")
        prefix = os.path.join(target_dir, f"{content}_{seq}_")
        return target_dir, prefix

    def _update_render_preview(self):
        _, prefix = self._compute_render_target()
        self.SetString(self.ID_REN_PREVIEW, prefix or "请先在上方选择项目")

    def _save_project(self, mode):
        proj = self._get_selected_project()
        if not proj:
            c4d.gui.MessageDialog("未检测到项目，请先用桌面【项目规范助手】创建或关联项目。")
            return
        doc = c4d.documents.GetActiveDocument()
        prefix = sanitize_name(self.GetString(self.ID_PREFIX)) or "项目"
        author = sanitize_name(self.GetString(self.ID_AUTHOR)) or "未署名"
        scene = sanitize_name(self.GetString(self.ID_SCENE)) or "主场景"
        base_dir = os.path.join(proj["path"], "04_CG三维工程", "01_三维源工程")

        if mode == "draft":
            draft_dir = os.path.join(base_dir, "00_测试草稿")
            today = datetime.datetime.now().strftime("%Y%m%d")
            seq = get_next_date_seq(draft_dir, today)
            target = os.path.join(draft_dir, f"{scene}_{today}_{seq}.c4d")
        elif mode == "vf":
            target = os.path.join(base_dir, f"{prefix}_CG_{scene}_VF_{author}.c4d")
        else:
            ver = get_next_version_in_dir(base_dir, f"{prefix}_CG_{scene}_", mode)
            target = os.path.join(base_dir, f"{prefix}_CG_{scene}_{ver}_{author}.c4d")

        if os.path.exists(target):
            if not c4d.gui.QuestionDialog(f"文件已存在，是否覆盖？\n{target}"):
                return
        os.makedirs(os.path.dirname(target), exist_ok=True)
        ok = c4d.documents.SaveDocument(doc, target, c4d.SAVEDOCUMENTFLAGS_0, c4d.FORMAT_C4DEXPORT)
        if ok:
            doc.SetDocumentPath(os.path.dirname(target))
            doc.SetDocumentName(os.path.basename(target))
            self._last_doc_fullpath = target
            self.cfg["lastProjectPath"] = proj["path"]
            author_val = self.GetString(self.ID_AUTHOR).strip()
            if author_val:
                self.cfg["defaultAuthor"] = author_val
            save_global_config(self.cfg)

            note_str = self.GetString(self.ID_SAVE_NOTE).strip()
            mark_star = self.GetBool(self.ID_CHK_MARK_STAR)
            if mark_star or note_str:
                rel = _get_rel_path_in_project(proj["path"], target)
                upsert_project_note(proj["path"], rel, "CG", "key" if mark_star else "", note_str)

            self.refresh_all_files_ui()
            c4d.EventAdd()
            self.SetString(self.ID_STATUS, f"已保存：{os.path.basename(target)}")
        else:
            c4d.gui.MessageDialog("保存失败，请检查权限或路径。")

    def _save_inspect_note(self):
        proj = self._get_selected_project()
        if not proj or not self.cg_files:
            c4d.gui.MessageDialog("当前没有可编辑的工程文件。")
            return
        idx = self.GetInt32(self.ID_ALL_FILES)
        if idx < 0 or idx >= len(self.cg_files):
            return
        item = self.cg_files[idx]
        star_idx = self.GetInt32(self.ID_INSPECT_STAR)
        star_val = "main" if star_idx == 1 else ("key" if star_idx == 2 else "")
        note_val = self.GetString(self.ID_INSPECT_NOTE).strip()
        upsert_project_note(proj["path"], item["relPath"], "CG", star_val, note_val)
        self.refresh_all_files_ui(keep_rel=item["relPath"])
        self.SetString(self.ID_STATUS, f"已保存备注：{item['fileName']}")

    def _open_selected_inspect(self):
        if not self.cg_files:
            return
        idx = self.GetInt32(self.ID_ALL_FILES)
        if 0 <= idx < len(self.cg_files):
            fp = self.cg_files[idx]["fullPath"]
            if os.path.exists(fp):
                c4d.documents.LoadFile(fp)
            else:
                c4d.gui.MessageDialog(f"找不到文件：\n{fp}")

    def _apply_render(self):
        target_dir, prefix = self._compute_render_target()
        if not target_dir:
            c4d.gui.MessageDialog("未检测到项目，请先用桌面【项目规范助手】创建或关联项目。")
            return
        doc = c4d.documents.GetActiveDocument()
        os.makedirs(target_dir, exist_ok=True)
        rd = doc.GetActiveRenderData()
        rd[c4d.RDATA_SAVEIMAGE] = True
        rd[c4d.RDATA_PATH] = prefix
        if self.GetBool(self.ID_SYNC_MP):
            rd[c4d.RDATA_MULTIPASS_FILENAME] = prefix
            _update_octane_pass_path(rd, prefix)
        proj = self._get_selected_project()
        if proj:
            self.cfg["lastProjectPath"] = proj["path"]
            save_global_config(self.cfg)
        c4d.EventAdd()
        self.SetString(self.ID_STATUS, f"已写入渲染路径：{target_dir}")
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
                            self.SetInt32(self.ID_PROJ, idx)
                            self.SetString(self.ID_PREFIX, p["prefix"])
                            break
                scene = parse_scene_from_doc(doc)
                self.SetString(self.ID_SCENE, scene)
                self.SetString(self.ID_REN_CONTENT, scene)
                self.SetString(self.ID_SAVE_NOTE, "")
                self.refresh_all_files_ui()
                self._update_render_preview()
        return super().CoreMessage(id, msg)

    def Command(self, id, msg):
        if id == self.ID_PROJ:
            p = self._get_selected_project()
            if p:
                self.SetString(self.ID_PREFIX, p["prefix"])
                self.cfg["lastProjectPath"] = p["path"]
                save_global_config(self.cfg)
            self.refresh_all_files_ui()
            self._update_render_preview()
        elif id == self.ID_BTN_TOGGLE_INSPECT:
            self._inspect_expanded = not self._inspect_expanded
            self.HideElement(self.ID_GRP_INSPECT, not self._inspect_expanded)
            self.SetString(
                self.ID_BTN_TOGGLE_INSPECT,
                "▾ 收起工程清单与备忘" if self._inspect_expanded else "▸ 查看本项目全部 CG 工程与备忘（辅助）",
            )
            self.LayoutChanged(self.ID_SCROLL)
        elif id == self.ID_ALL_FILES:
            self._load_selected_inspect_details()
        elif id == self.ID_BTN_SAVE_INSPECT:
            self._save_inspect_note()
        elif id == self.ID_BTN_OPEN_INSPECT:
            self._open_selected_inspect()
        elif id == self.ID_BTN_REFRESH:
            self.refresh_state()
        elif id == self.ID_BTN_SAVE_AUTHOR:
            self.cfg = load_global_config()
            self.cfg["defaultAuthor"] = self.GetString(self.ID_AUTHOR).strip()
            save_global_config(self.cfg)
            self.SetString(self.ID_STATUS, f"已保存默认署名：{self.cfg['defaultAuthor']}")
        elif id == self.ID_BTN_DETECT_SCENE:
            scene = parse_scene_from_doc(c4d.documents.GetActiveDocument())
            self.SetString(self.ID_SCENE, scene)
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
