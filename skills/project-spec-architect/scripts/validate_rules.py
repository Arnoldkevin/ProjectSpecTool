# -*- coding: utf-8 -*-
"""
validate_rules.py - Validate ProjectSpecTool rules.json schema & preview examples.
"""
import datetime
import json
import os
import re
import sys

ILLEGAL_PATH_CHARS = set('*?"<>|')
VALID_APPS = {"desktop", "ae_save", "ae_output", "c4d_save", "c4d_render", "blender_save", "blender_render"}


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
        warnings.append("建议填写 schemeName（方案名称）")

    # formats
    fmt = data.get("formats", {})
    if not isinstance(fmt, dict):
        errors.append("formats 必须是对象")
        fmt = {}
    else:
        for int_key in ("seqDigits", "versionDigits", "minorDigits"):
            if int_key in fmt:
                val = fmt[int_key]
                if not isinstance(val, int) or val < 1 or val > 4:
                    errors.append(f"formats.{int_key} 必须是 1~4 的整数，当前: {val!r}")

    # project
    proj = data.get("project")
    if not isinstance(proj, dict):
        errors.append("缺少 project 对象")
    else:
        if not proj.get("folderTemplate"):
            errors.append("project.folderTemplate 不能为空")
        if "categories" in proj and not isinstance(proj["categories"], list):
            errors.append("project.categories 必须是字符串数组")

    # folders
    folders = data.get("folders")
    if not isinstance(folders, list) or len(folders) == 0:
        errors.append("folders 必须是非空字符串数组")
    else:
        for idx, rel in enumerate(folders):
            if not isinstance(rel, str) or not rel.strip():
                errors.append(f"folders[{idx}] 不能为空")
                continue
            if os.path.isabs(rel) or ":" in rel or ".." in rel.split("\\") or ".." in rel.split("/"):
                errors.append(f"folders[{idx}] 必须是安全相对路径: {rel!r}")
            if any(ch in ILLEGAL_PATH_CHARS for ch in rel):
                errors.append(f"folders[{idx}] 包含非法路径字符: {rel!r}")

    # scanApps
    scan_apps = data.get("scanApps")
    if scan_apps is not None:
        if not isinstance(scan_apps, list) or len(scan_apps) == 0:
            errors.append("scanApps 若提供则必须是非空数组")
        else:
            for idx, sa in enumerate(scan_apps):
                if not isinstance(sa, dict) or not sa.get("kind") or not sa.get("dir") or (not sa.get("ext") and not sa.get("exts")):
                    errors.append(f"scanApps[{idx}] 必须包含 kind, dir, ext(或 exts)")
                if isinstance(sa, dict) and "excludeDirs" in sa and not isinstance(sa["excludeDirs"], list):
                    errors.append(f"scanApps[{idx}].excludeDirs 必须是数组")

    sr = data.get("scanRoots")
    if isinstance(sr, dict) and "excludeDirs" in sr and not isinstance(sr["excludeDirs"], list):
        errors.append("scanRoots.excludeDirs 必须是数组")

    # namingRules
    rules = data.get("namingRules")
    if not isinstance(rules, list) or len(rules) == 0:
        errors.append("namingRules 必须是非空数组")
    else:
        seen_keys = set()
        has_ae_save = False
        has_cg_save = False
        has_ae_out = False
        has_cg_render = False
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
            if not nr.get("dir"):
                errors.append(f"namingRules[{idx}] ({key}) 缺少 dir")
            if not nr.get("template"):
                errors.append(f"namingRules[{idx}] ({key}) 缺少 template")

            apps = nr.get("targetApps")
            if apps is not None:
                if not isinstance(apps, list):
                    errors.append(f"namingRules[{idx}] ({key}).targetApps 必须是数组")
                else:
                    for a in apps:
                        if a not in VALID_APPS:
                            errors.append(f"namingRules[{idx}] ({key}) 包含未知 targetApps 值: {a!r}")
                    if "ae_save" in apps or key == "AE_PROJ":
                        has_ae_save = True
                    if "c4d_save" in apps or key == "CG_PROJ":
                        has_cg_save = True
                    if "ae_output" in apps:
                        has_ae_out = True
                    if "c4d_render" in apps:
                        has_cg_render = True

        if not has_ae_save:
            warnings.append("未配置 AE_PROJ (ae_save) 规则，AE 工程保存将回退默认规则")
        if not has_cg_save:
            warnings.append("未配置 CG_PROJ (c4d_save) 规则，C4D 工程保存将回退默认规则")
        if not has_ae_out:
            warnings.append("没有 targetApps 包含 ae_output 的规则，AE 面板输出区将回退默认按钮")
        if not has_cg_render:
            warnings.append("没有 targetApps 包含 c4d_render 的规则，C4D 渲染区将回退默认规则")

    return errors, warnings, data


def print_report(path):
    errors, warnings, data = validate_rules_file(path)
    if errors:
        print("[ERROR] 规则校验失败：")
        for e in errors:
            print(f"  - {e}")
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

    proj_tpl = data.get("project", {}).get("folderTemplate", "")
    id_p = data.get("project", {}).get("idPrefix", "P")
    id_d = int(data.get("project", {}).get("idDigits", 3))
    ex_proj = expand_preview(
        proj_tpl,
        {"ID": f"{id_p}{1:0{id_d}d}", "DATE": today, "CLIENT": "示例客户", "PROJECT": "宣传片"},
        clean_sep,
    )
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
