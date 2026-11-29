# -*- coding: utf-8 -*-
"""
validate_rules.py - Validate ProjectSpecTool rules.json.

Two layers of checking:
  1. Schema: field types, required fields, legal values.
  2. Internal consistency: every path referenced by scanApps / namingRules / draftDir
     must actually live in `folders`, otherwise the tool silently creates nothing or
     scans an empty directory.

Exit code: 0 = no errors (warnings allowed), 1 = errors found.
"""
import datetime
import json
import os
import re
import sys

ILLEGAL_PATH_CHARS = set('*?"<>|')
VALID_APPS = {
    "desktop", "ae_save", "ae_output",
    "c4d_save", "c4d_render", "blender_save", "blender_render",
}
SAVE_APPS = ("ae_save", "c4d_save", "blender_save")
KNOWN_PLACEHOLDERS = {
    "P", "O", "V", "D", "A", "R", "SEQ",
    "ID", "DATE", "CLIENT", "PROJECT",
    "_O", "_ID", "_CLIENT", "_PROJECT",
}
PLACEHOLDER_RE = re.compile(r"\{([^{}]*)\}")


# ---------------------------------------------------------------- helpers
def norm_path(p):
    return str(p or "").replace("/", "\\").strip().strip("\\")


def segments(p):
    return [s for s in norm_path(p).split("\\") if s]


def fixed_prefix(p):
    """Path segments before the first placeholder, e.g.
    '04_CG\\04_RENDER\\{D}_{O}_{SEQ}' -> '04_CG\\04_RENDER'."""
    out = []
    for seg in segments(p):
        if "{" in seg:
            break
        out.append(seg)
    return "\\".join(out)


def covers(folder, target):
    """folder equals target or sits beneath it (target is the scan root)."""
    if not target:
        return True
    return folder == target or folder.startswith(target + "\\")


def related(a, b):
    """a and b are the same path, or one contains the other."""
    if not a or not b:
        return False
    return a == b or a.startswith(b + "\\") or b.startswith(a + "\\")


def format_date(fmt):
    now = datetime.datetime.now()
    return (
        (fmt or "yyyyMMdd")
        .replace("yyyy", now.strftime("%Y"))
        .replace("yy", now.strftime("%y"))
        .replace("MM", now.strftime("%m"))
        .replace("dd", now.strftime("%d"))
    )


def expand_preview(tpl, vars_dict, clean_sep=True):
    raw = tpl or ""
    ends_sep = raw.endswith(("_", "-"))
    out = raw
    for opt_k in ("O", "CLIENT", "ID", "PROJECT"):
        opt_v = str(vars_dict.get(opt_k) or "")
        out = out.replace("{_" + opt_k + "}", f"_{opt_v}" if opt_v else "")
    for k, v in vars_dict.items():
        out = out.replace("{" + k + "}", str(v or ""))
    if clean_sep:
        out = re.sub(r"_{2,}", "_", out)
        out = re.sub(r"-{2,}", "-", out)
        out = re.sub(r"[_-]{2,}", "_", out)
        out = out.lstrip("_-")
        if not ends_sep:
            out = out.rstrip("_-")
    return out


# ---------------------------------------------------------------- checks
def _check_formats(fmt, errors, warnings):
    for int_key, lo, hi in (("seqDigits", 1, 4), ("versionDigits", 1, 4), ("minorDigits", 1, 4)):
        if int_key in fmt:
            val = fmt[int_key]
            if not isinstance(val, int) or val < lo or val > hi:
                errors.append(f"formats.{int_key} 必须是 {lo}~{hi} 的整数，当前: {val!r}")
    sep = fmt.get("minorSeparator")
    if sep is not None and sep not in ("_", ".", "-"):
        warnings.append(f"formats.minorSeparator 建议使用 _ / . / - 之一，当前: {sep!r}")
    date_fmt = str(fmt.get("dateFormat") or "")
    if date_fmt and not all(tok in date_fmt for tok in ("y", "d")):
        warnings.append(f"formats.dateFormat 无法识别，将回退 yyyyMMdd，当前: {date_fmt!r}")
    if not fmt.get("finalTag"):
        warnings.append("formats.finalTag 为空，终版按钮与终版文件名将失去标记")


def _check_project(proj, errors, warnings):
    tpl = str(proj.get("folderTemplate") or "")
    if not tpl:
        errors.append("project.folderTemplate 不能为空")
        return
    if "{PROJECT}" not in tpl and "{_PROJECT}" not in tpl:
        warnings.append("project.folderTemplate 不含 {PROJECT} / {_PROJECT}，所有项目文件夹会缺少项目名")
    if "{DATE}" not in tpl and "{ID}" not in tpl:
        warnings.append("project.folderTemplate 不含 {DATE} 或 {ID}，同名项目会被合并进同一目录")

    cats = proj.get("categories")
    if cats is not None and not isinstance(cats, list):
        errors.append("project.categories 必须是字符串数组")
        cats = []
    cats = cats or []
    for idx, c in enumerate(cats):
        if not isinstance(c, str) or not c.strip():
            errors.append(f"project.categories[{idx}] 不能为空")
        elif any(ch in c for ch in "\\/:"):
            errors.append(f"project.categories[{idx}] 不能包含路径分隔符: {c!r}")
    if cats:
        if "{CLIENT}" in tpl:
            warnings.append(
                "project.categories 已启用分组，但 folderTemplate 使用必填 {CLIENT}；"
                "个人/无客户项目会被强制填写客户名，建议改为 {_CLIENT}"
            )
        elif "{_CLIENT}" not in tpl:
            warnings.append("project.categories 已启用，但根目录模板不含任何客户占位符，请确认是否有意")

    _check_types_by_category(proj, cats, errors, warnings)


def _check_types_by_category(proj, cats, errors, warnings):
    """作品类型按分组分开配置时的内部一致性：拼错的分组名会让整组静默回退到共用清单。"""
    mapping = proj.get("defaultProjectTypesByCategory")
    if mapping is None:
        if cats:
            warnings.append(
                "project.categories 已启用但未配置 defaultProjectTypesByCategory，"
                "所有分组会共用同一份作品类型清单"
            )
        return
    if not isinstance(mapping, dict):
        errors.append("project.defaultProjectTypesByCategory 必须是对象（分组名 -> 类型数组）")
        return

    cat_set = set(cats)
    for name, items in mapping.items():
        if cats and name not in cat_set:
            warnings.append(
                f"defaultProjectTypesByCategory 里的「{name}」不在 project.categories 中，这段配置不会生效"
            )
        if not isinstance(items, list):
            errors.append(f"defaultProjectTypesByCategory[{name!r}] 必须是字符串数组")
            continue
        if not items:
            warnings.append(f"defaultProjectTypesByCategory[{name!r}] 是空数组，该分组会回退到共用清单")
        for idx, t in enumerate(items):
            if not isinstance(t, str) or not t.strip():
                errors.append(f"defaultProjectTypesByCategory[{name!r}][{idx}] 不能为空")
            elif any(ch in t for ch in "\\/:"):
                errors.append(f"defaultProjectTypesByCategory[{name!r}][{idx}] 含路径分隔符，不能进文件夹名: {t!r}")

    if cats:
        for name in cats:
            if name not in mapping:
                warnings.append(
                    f"分组「{name}」没有单独的作品类型清单，会回退到共用清单"
                )


def _check_folders(folders, errors):
    folder_set = set()
    for idx, rel in enumerate(folders):
        if not isinstance(rel, str) or not rel.strip():
            errors.append(f"folders[{idx}] 不能为空")
            continue
        if os.path.isabs(rel) or ":" in rel or ".." in rel.split("\\") or ".." in rel.split("/"):
            errors.append(f"folders[{idx}] 必须是安全相对路径: {rel!r}")
        if any(ch in ILLEGAL_PATH_CHARS for ch in rel):
            errors.append(f"folders[{idx}] 包含非法路径字符: {rel!r}")
        if "{" in rel:
            errors.append(f"folders[{idx}] 不应包含占位符（建项时按字面创建）: {rel!r}")
        n = norm_path(rel)
        if not n:
            continue
        if n in folder_set:
            errors.append(f"folders[{idx}] 重复目录: {rel!r}")
        folder_set.add(n)
    return folder_set


def _check_scan_apps(scan_apps, folder_set, exclude_set, errors, warnings):
    for idx, sa in enumerate(scan_apps):
        if not isinstance(sa, dict):
            errors.append(f"scanApps[{idx}] 必须是对象")
            continue
        if not sa.get("kind") or not sa.get("dir") or (not sa.get("ext") and not sa.get("exts")):
            errors.append(f"scanApps[{idx}] 必须包含 kind, dir, ext(或 exts)")
            continue
        if "excludeDirs" in sa and not isinstance(sa["excludeDirs"], list):
            errors.append(f"scanApps[{idx}].excludeDirs 必须是数组")

        d = norm_path(sa.get("dir"))
        if d and not any(covers(f, d) for f in folder_set):
            errors.append(
                f"scanApps[{idx}]({sa.get('kind')}).dir 不在 folders 目录树中: {d!r} "
                f"—— 工程总览会扫描一个不存在的目录，永远扫不到文件"
            )
        hit = [s for s in segments(d) if s in exclude_set]
        if hit:
            errors.append(
                f"scanRoots.excludeDirs 含 {hit}，会把 scanApps[{idx}]({sa.get('kind')}) "
                f"的扫描目录整段跳过"
            )


def _check_naming_rules(rules, folder_set, exclude_set, errors, warnings, scan_apps=None):
    seen_keys = set()
    seen_targets = {}
    flags = {"ae_save": False, "c4d_save": False, "ae_output": False,
             "c4d_render": False, "desktop": False}

    for idx, nr in enumerate(rules):
        if not isinstance(nr, dict):
            errors.append(f"namingRules[{idx}] 必须是对象")
            continue
        key = nr.get("key", "")
        if not key or not re.match(r"^[A-Za-z0-9_]+$", key):
            errors.append(f"namingRules[{idx}].key 仅支持英文/数字/下划线: {key!r}")
        elif key in seen_keys:
            errors.append(f"namingRules[{idx}].key 重复: {key!r}")
        seen_keys.add(key)

        if not nr.get("label"):
            errors.append(f"namingRules[{idx}] ({key}) 缺少 label")
        dir_raw = nr.get("dir")
        tpl_raw = nr.get("template")
        if not dir_raw:
            errors.append(f"namingRules[{idx}] ({key}) 缺少 dir")
        if not tpl_raw:
            errors.append(f"namingRules[{idx}] ({key}) 缺少 template")

        apps = nr.get("targetApps")
        if apps is not None:
            if not isinstance(apps, list):
                errors.append(f"namingRules[{idx}] ({key}).targetApps 必须是数组")
                apps = []
            else:
                for a in apps:
                    if a not in VALID_APPS:
                        errors.append(f"namingRules[{idx}] ({key}) 包含未知 targetApps 值: {a!r}")
                    else:
                        flags[a] = True
        else:
            apps = []
        if "ae_save" in apps or key == "AE_PROJ":
            flags["ae_save"] = True
        if "c4d_save" in apps or key == "CG_PROJ":
            flags["c4d_save"] = True

        # -- 目录必须落在 folders 里，否则建项时不会创建
        if dir_raw:
            fixed = fixed_prefix(dir_raw)
            if fixed and not any(related(f, fixed) for f in folder_set):
                errors.append(
                    f"namingRules[{idx}] ({key}).dir 指向的目录不在 folders 中: {fixed!r} "
                    f"—— 建项时不会创建它，归档/保存会失败"
                )
            hit = [s for s in segments(fixed) if s in exclude_set]
            if hit and any(a in SAVE_APPS for a in apps):
                errors.append(
                    f"namingRules[{idx}] ({key}) 是工程保存规则，但目录含被 excludeDirs 排除的 "
                    f"{hit}，AE/C4D/Blender 面板会看不到刚存的工程"
                )

        # -- 占位符拼写
        for field_name, raw in (("dir", dir_raw), ("template", tpl_raw)):
            for ph in PLACEHOLDER_RE.findall(str(raw or "")):
                if ph not in KNOWN_PLACEHOLDERS:
                    warnings.append(
                        f"namingRules[{idx}] ({key}).{field_name} 含未知占位符 {{{ph}}}，将被原样保留"
                    )

        # -- 同一输出位置的重名风险
        if dir_raw and tpl_raw:
            sig = (norm_path(dir_raw), str(tpl_raw))
            if sig in seen_targets:
                warnings.append(
                    f"namingRules[{idx}] ({key}) 与 {seen_targets[sig]} 的 dir+template 完全相同，"
                    f"会输出到同一路径"
                )
            else:
                seen_targets[sig] = key

    # 只在用户真的会用到该软件时才提醒缺规则：纯剪辑团队看到「C4D 将回退默认」
    # 只会以为自己配错了。scanApps 为空说明没配扫描，无法判断，保持全部提醒。
    kinds = {str((sa or {}).get("kind") or "").strip().upper()
             for sa in (scan_apps or []) if isinstance(sa, dict)}
    cares_ae = (not kinds) or ("AE" in kinds)
    cares_cg = (not kinds) or bool(kinds & {"CG", "C4D", "BLENDER"})

    if cares_ae and not flags["ae_save"]:
        warnings.append("没有 targetApps 含 ae_save 的规则：AE 面板保存区会停用并提示补规则（不会偷偷存到内置目录）。"
                        "若规则写了 .aep 扩展名，面板会按扩展名认领，但仍建议显式标注")
    if cares_cg and not flags["c4d_save"]:
        warnings.append("未配置 CG_PROJ (c4d_save) 规则，C4D 工程保存将回退默认规则")
    if cares_ae and not flags["ae_output"]:
        warnings.append("没有 targetApps 含 ae_output 的规则：AE 面板不会显示输出按钮（会提示补规则）。"
                        "若输出规则写了 .mp4/.mov 等扩展名，面板会按扩展名认领")
    if cares_cg and not flags["c4d_render"]:
        warnings.append("没有 targetApps 包含 c4d_render 的规则，C4D 渲染区将回退默认规则")
    if not flags["desktop"]:
        warnings.append("没有 targetApps 包含 desktop 的规则，桌面端【3. 改名与归档】下拉将为空")

    # 草稿目录
    for nr in rules:
        if not isinstance(nr, dict):
            continue
        dd = nr.get("draftDir")
        if dd:
            fixed = fixed_prefix(dd)
            if fixed and not any(related(f, fixed) for f in folder_set):
                warnings.append(
                    f"namingRules({nr.get('key')}).draftDir 不在 folders 中: {fixed!r}，"
                    f"草稿目录将在首次保存时临时创建"
                )


def validate_rules_file(path):
    if not os.path.isfile(path):
        return [f"文件不存在: {path}"], [], None

    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            data = json.load(f)
    except Exception as exc:
        return [f"JSON 解析失败: {exc}"], [], None

    errors = []
    warnings = []

    if not isinstance(data, dict):
        return ["根节点必须是 JSON 对象"], [], None

    if not data.get("schemeName"):
        warnings.append("建议填写 schemeName（方案名称），桌面端与手册会直接显示它")

    fmt = data.get("formats", {})
    if not isinstance(fmt, dict):
        errors.append("formats 必须是对象")
        fmt = {}
    else:
        _check_formats(fmt, errors, warnings)

    proj = data.get("project")
    if not isinstance(proj, dict):
        errors.append("缺少 project 对象")
        proj = {}
    else:
        _check_project(proj, errors, warnings)

    folders = data.get("folders")
    folder_set = set()
    if not isinstance(folders, list) or len(folders) == 0:
        errors.append("folders 必须是非空字符串数组")
        folders = []
    else:
        folder_set = _check_folders(folders, errors)

    sr = data.get("scanRoots")
    excl = []
    if isinstance(sr, dict):
        if "excludeDirs" in sr and not isinstance(sr["excludeDirs"], list):
            errors.append("scanRoots.excludeDirs 必须是数组")
        else:
            excl = [x for x in (sr.get("excludeDirs") or []) if isinstance(x, str)]
    elif sr is not None:
        errors.append("scanRoots 必须是对象")

    scan_apps = data.get("scanApps")
    if scan_apps is not None:
        if not isinstance(scan_apps, list) or len(scan_apps) == 0:
            errors.append("scanApps 若提供则必须是非空数组")
            scan_apps = []
        else:
            _check_scan_apps(scan_apps, folder_set, set(excl), errors, warnings)
    else:
        scan_apps = []

    rules = data.get("namingRules")
    if not isinstance(rules, list) or len(rules) == 0:
        errors.append("namingRules 必须是非空数组")
        rules = []
    else:
        _check_naming_rules(rules, folder_set, set(excl), errors, warnings, scan_apps)

    return errors, warnings, data


def print_report(path):
    errors, warnings, data = validate_rules_file(path)
    if errors:
        print("[ERROR] 规则校验失败：")
        for e in errors:
            print(f"  - {e}")
        for w in warnings:
            print(f"[WARN] {w}")
        return 1

    print(f"[OK] 规则校验通过：{data.get('schemeName', '(未命名)')}")
    for w in warnings:
        print(f"[WARN] {w}")

    fmt = data.get("formats", {})
    today = format_date(fmt.get("dateFormat", "yyyyMMdd"))
    vp = fmt.get("versionPrefix", "V")
    vd = int(fmt.get("versionDigits", 2))
    sd = int(fmt.get("seqDigits", 2))
    clean_sep = fmt.get("cleanEmptySeparators", True) is not False
    v1 = f"{vp}{1:0{vd}d}"
    seq1 = f"{1:0{sd}d}"

    proj = data.get("project", {})
    id_p = proj.get("idPrefix", "P")
    id_d = int(proj.get("idDigits", 3))
    cats = proj.get("categories") or []
    ex_proj = expand_preview(
        proj.get("folderTemplate", ""),
        {"ID": f"{id_p}{1:0{id_d}d}", "DATE": today, "CLIENT": "示例客户", "PROJECT": "宣传片"},
        clean_sep,
    )
    if cats:
        print(f"项目大类：{' / '.join(str(c) for c in cats)}")
        print(f"示例项目：{cats[0]}\\{ex_proj}（共 {len(data.get('folders', []))} 个子目录）")
    else:
        print(f"示例项目目录：{ex_proj}（共 {len(data.get('folders', []))} 个子目录）")

    print("规则预览：")
    for nr in data.get("namingRules", []):
        o_val = nr.get("defaultContent") or "模块"
        vs = {"P": "示例片", "O": o_val, "V": v1, "D": today, "A": "张三", "R": "1080p", "SEQ": seq1}
        d_out = expand_preview(nr.get("dir", ""), vs, clean_sep)
        f_out = expand_preview(nr.get("template", ""), vs, clean_sep) + (nr.get("defaultExt") or "")
        apps = ",".join(nr.get("targetApps") or [])
        print(f"  [{nr.get('key')}] ({apps}) -> {d_out}\\{f_out}")
    return 0


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.getcwd(), "rules.json")
    sys.exit(print_report(target))
