# -*- coding: utf-8 -*-
"""
把 rules.json 变成人看得懂的「这棵树长什么样」。

用途：用户拍板前，让他看见自己将来真实的目录树和真实文件名，而不是靠想象。
不需要安装桌面端，不需要 Windows，只要有 Python 3.8+。

    python preview_structure.py rules.json
    python preview_structure.py rules.json --client 吉利 --project 银河E8 --id P001

真要建出样板目录（推荐先不带 --make 看一眼）：

    python preview_structure.py rules.json --client 吉利 --project 银河E8 --make D:\\临时样板

--make 只会新建，绝不覆盖、绝不删除；目标目录非空时直接拒绝。
"""
import argparse
import datetime
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate_rules import expand_preview, norm_path  # noqa: E402

# Windows 控制台常见 cp936，画不出制表符；能编码才用漂亮字符，否则降级 ASCII。
def _tree_chars():
    enc = (getattr(sys.stdout, "encoding", "") or "").lower()
    if enc.replace("-", "").replace("_", "") in ("utf8", "utf8sig"):
        return ("├─ ", "└─ ", "│  ", "   ")
    return ("+-- ", "\\-- ", "|   ", "    ")


def _fmt_date(fmt):
    now = datetime.date.today()
    table = {
        "yyyyMMdd": now.strftime("%Y%m%d"),
        "yyMMdd": now.strftime("%y%m%d"),
        "yyyy-MM-dd": now.strftime("%Y-%m-%d"),
        "yyyy_MM_dd": now.strftime("%Y_%m_%d"),
    }
    return table.get(fmt or "", now.strftime("%Y%m%d"))


def build_tree(folders):
    """相对路径列表 -> 嵌套 dict。父目录自动补齐，兄弟节点保持配置里的顺序。"""
    root = {}
    for rel in folders:
        parts = [p for p in norm_path(rel).split("\\") if p]
        node = root
        for p in parts:
            node = node.setdefault(p, {})
    return root


def render_tree(tree, b1, b2, v1, v2):
    lines = []

    def walk(node, prefix, is_last, depth):
        keys = list(node.keys())
        for i, k in enumerate(keys):
            last = (i == len(keys) - 1)
            branch = (b2 if last else b1) if depth >= 0 else ""
            lines.append(f"{prefix}{branch}{k}")
            walk(node[k], prefix + (v2 if last else v1), last, depth + 1)

    walk(tree, "", True, 0)
    return lines


def sample_vars(rules, args):
    """示例值要能一眼区分「项目前缀 / 内容名 / 日期」，否则展开出来全是同一个词，看不出规则。"""
    fmt = (rules.get("formats") or {})
    client = args.client if args.client is not None else "吉利"
    project = args.project if args.project is not None else "银河E8"
    pid = args.id if args.id is not None else "P001"
    date = _fmt_date(fmt.get("dateFormat"))
    vprefix = str(fmt.get("versionPrefix") or "V")
    vdigits = max(1, int(fmt.get("versionDigits") or 2))
    return {
        "ID": pid,
        "DATE": date,
        "D": date,              # 命名模板用 {D}
        "CLIENT": client,
        "PROJECT": project,
        "O": args.content if args.content is not None else "主片",
        "P": client[:3] if client else project[:4],   # 短前缀，贴真实使用
        "A": "<制作人>",
        "R": "1920x1080",
        "SEQ": "0" * int(fmt.get("seqDigits") or 2),
        "V": vprefix + str(1).zfill(vdigits),
    }


def main():
    ap = argparse.ArgumentParser(description="预览 rules.json 对应的目录树与文件名")
    ap.add_argument("rules", help="rules.json 路径")
    ap.add_argument("--client", default=None, help="示例客户名")
    ap.add_argument("--project", default=None, help="示例项目名")
    ap.add_argument("--content", default=None, help="示例内容名（镜头号 / 模块名，默认「主片」）")
    ap.add_argument("--id", default=None, help="示例项目编号")
    ap.add_argument("--category", default=None, help="示例所属大类")
    ap.add_argument("--make", default=None, metavar="DIR",
                    help="真的在 DIR 下建出这套样板目录（目标必须不存在或为空）")
    args = ap.parse_args()

    with open(args.rules, "r", encoding="utf-8-sig") as f:
        rules = json.load(f)

    proj = rules.get("project") or {}
    fmt = rules.get("formats") or {}
    clean = fmt.get("cleanEmptySeparators") is not False
    cats = proj.get("categories") or []
    vars_dict = sample_vars(rules, args)

    root_tpl = proj.get("folderTemplate") or "{PROJECT}"
    project_name = expand_preview(root_tpl, vars_dict, clean)
    category = args.category if args.category is not None else (cats[0] if cats else "")

    b1, b2, v1, v2 = _tree_chars()
    out = []
    out.append("规范方案：" + str(rules.get("schemeName") or "(未命名)"))
    if cats:
        out.append("项目大类：" + " / ".join(str(c) for c in cats))
    out.append("")
    example = (category + "\\" if category else "") + project_name
    out.append("示例项目：" + example)
    out.append("")

    tree = build_tree(rules.get("folders") or [])
    if not tree:
        out.append("（rules.json 里 folders 为空，建项时不会创建任何子目录）")
    else:
        out.extend(render_tree(tree, b1, b2, v1, v2))
    out.append("")

    # 命名示例：把每组规则的真实落点展开给人看
    rows = []
    seq = int(fmt.get("seqDigits") or 2)
    for nr in rules.get("namingRules") or []:
        d = expand_preview(str(nr.get("dir") or ""), vars_dict, clean)
        v = dict(vars_dict)
        v["SEQ"] = str(1).zfill(seq)
        n = expand_preview(str(nr.get("template") or ""), v, clean)
        ext = str(nr.get("defaultExt") or "")
        label = str(nr.get("label") or nr.get("key") or "")
        rows.append((label, (d + "\\" if d else "") + n + ext))

    if rows:
        out.append("命名示例（示例值，真实保存时按当天日期与版本自动变）")
        width = min(14, max(len(r[0]) for r in rows) + 2)
        for label, path in rows:
            out.append("  " + label.ljust(width) + path)
        out.append("")

    if not args.make:
        out.append("（以上只是预览。要真的建出这套目录，加 --make <目标目录>）")
        print("\n".join(out))
        return

    target = os.path.abspath(args.make)
    proj_root = os.path.join(target, category) if category else target
    proj_path = os.path.join(proj_root, project_name)

    if os.path.exists(proj_path) and os.listdir(proj_path):
        print(f"[拒绝] 目标已存在且非空，不会覆盖：{proj_path}")
        sys.exit(1)

    created = 0
    for rel in rules.get("folders") or []:
        full = os.path.join(proj_path, norm_path(rel))
        os.makedirs(full, exist_ok=True)
        created += 1
    print("\n".join(out))
    print(f"[建好] {proj_path}")
    print(f"       共 {created} 个子目录，未覆盖任何已有文件。")


if __name__ == "__main__":
    main()
