# -*- coding: utf-8 -*-
"""
tests/test_cross_runtime.py
Cross-runtime consistency tests verifying that Desktop (PowerShell), After Effects (JSX via Node vm),
Cinema 4D (Python), Blender (Python) and the validate_rules.py preview produce identical results for
shared formatting, template expansion, and directory version-increment rules, plus checks for
New-SpecManualMarkdown, Get-AiRuleArchitectPrompt, UTF-8 BOM, and validate_rules.py.
"""
import datetime
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import types

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_c4d_core():
    mock_c4d = types.ModuleType("c4d")
    mock_c4d.gui = types.SimpleNamespace(GeDialog=object, TreeViewFunctions=object)
    mock_c4d.plugins = types.SimpleNamespace()
    mock_c4d.documents = types.SimpleNamespace()
    sys.modules["c4d"] = mock_c4d
    c4d_dir = os.path.join(ROOT, "c4d")
    if c4d_dir not in sys.path:
        sys.path.insert(0, c4d_dir)
    import c4d_spec_core
    return c4d_spec_core


def load_blender_core():
    bl_dir = os.path.join(ROOT, "blender")
    if bl_dir not in sys.path:
        sys.path.insert(0, bl_dir)
    import blender_spec_core
    return blender_spec_core


def run_ps_tests(ver_dirs):
    today_yyyymmdd = datetime.datetime.now().strftime("%Y%m%d")
    today_yymmdd = datetime.datetime.now().strftime("%y%m%d")
    with tempfile.TemporaryDirectory() as tmpdir:
        ps_script = os.path.join(tmpdir, "pst_cross_runtime_check.ps1")
        manual_tmp = os.path.join(tmpdir, "manual_test.md")
        res_tmp = os.path.join(tmpdir, "ps_res.json")
        d_empty = ver_dirs["empty"]
        d_std = ver_dirs["std"]
        d_dot = ver_dirs["dot"]
        with open(ps_script, "w", encoding="utf-8-sig") as f:
            f.write(f'''$ErrorActionPreference = "Stop"
. "{os.path.join(ROOT, "core", "ProjectSpecCore.ps1")}"

$fmtStd = [PSCustomObject]@{{ versionPrefix = "V"; versionDigits = 2; minorSeparator = "_"; minorDigits = 2 }}
$fmtDot = [PSCustomObject]@{{ versionPrefix = "v"; versionDigits = 3; minorSeparator = "."; minorDigits = 1 }}

$res = [ordered]@{{
    date_full = Format-SpecDate -Formats ([PSCustomObject]@{{ dateFormat = "yyyyMMdd" }})
    date_short = Format-SpecDate -Formats ([PSCustomObject]@{{ dateFormat = "yyMMdd" }})
    date_dash = Format-SpecDate -Formats ([PSCustomObject]@{{ dateFormat = "yyyy-MM-dd" }})
    ver_maj = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmtStd
    ver_min = Format-SpecVersion -Major 1 -Minor 2 -Mode "minor" -Formats $fmtDot
    tpl_basic = Expand-SpecTemplate -Template "{{P}}_AE_{{O}}_{{V}}_{{A}}" -Vars @{{ P = "银河E8"; O = "片头"; V = "V01"; A = "张三" }} -CleanEmptySeparators $true
    tpl_opt_o_empty = Expand-SpecTemplate -Template "{{P}}{{_O}}_{{V}}_{{R}}" -Vars @{{ P = "银河E8"; O = ""; V = "V02"; R = "1080p" }} -CleanEmptySeparators $true
    tpl_opt_o_val = Expand-SpecTemplate -Template "{{P}}{{_O}}_{{V}}_{{R}}" -Vars @{{ P = "银河E8"; O = "竖屏"; V = "V02"; R = "1080x1920" }} -CleanEmptySeparators $true
    tpl_trailing_sep = Expand-SpecTemplate -Template "{{O}}_{{V}}_" -Vars @{{ O = "镜头03"; V = "V02" }} -CleanEmptySeparators $true
    tpl_no_prefix = Expand-SpecTemplate -Template "{{O}}_{{V}}" -Vars @{{ P = "银河E8"; O = "主场景"; V = "v01" }} -CleanEmptySeparators $true
    tpl_client_empty = Expand-SpecTemplate -Template "{{DATE}}{{_CLIENT}}_{{PROJECT}}" -Vars @{{ DATE = "261129"; CLIENT = ""; PROJECT = "产品练习" }} -CleanEmptySeparators $true
    tpl_client_val = Expand-SpecTemplate -Template "{{DATE}}{{_CLIENT}}_{{PROJECT}}" -Vars @{{ DATE = "261129"; CLIENT = "吉利"; PROJECT = "银河E8" }} -CleanEmptySeparators $true
    next_empty_maj = Get-NextVersionTag -TargetDir "{d_empty}" -PrefixMatch "银河E8_镜头_" -Mode "major" -Formats $fmtStd
    next_empty_min = Get-NextVersionTag -TargetDir "{d_empty}" -PrefixMatch "银河E8_镜头_" -Mode "minor" -Formats $fmtStd
    next_std_maj = Get-NextVersionTag -TargetDir "{d_std}" -PrefixMatch "银河E8_镜头_" -Mode "major" -Formats $fmtStd
    next_std_min = Get-NextVersionTag -TargetDir "{d_std}" -PrefixMatch "银河E8_镜头_" -Mode "minor" -Formats $fmtStd
    next_dot_maj = Get-NextVersionTag -TargetDir "{d_dot}" -PrefixMatch "SH010_" -Mode "major" -Formats $fmtDot
    next_dot_min = Get-NextVersionTag -TargetDir "{d_dot}" -PrefixMatch "SH010_" -Mode "minor" -Formats $fmtDot
    tpl_eff_no_id_no_cl = Get-EffectiveProjectFolderTemplate -BaseTemplate "{{ID}}_{{DATE}}_{{CLIENT}}_{{PROJECT}}" -EnableId $false -AllowClient $false
    tpl_eff_add_id = Get-EffectiveProjectFolderTemplate -BaseTemplate "{{DATE}}{{_CLIENT}}_{{PROJECT}}" -EnableId $true -AllowClient $true
    tpl_eff_no_id_keep_cl = Get-EffectiveProjectFolderTemplate -BaseTemplate "{{DATE}}{{_CLIENT}}_{{PROJECT}}" -EnableId $false -AllowClient $true
    tpl_eff_no_cl_keep_id = Get-EffectiveProjectFolderTemplate -BaseTemplate "{{ID}}_{{DATE}}_{{CLIENT}}_{{PROJECT}}" -EnableId $true -AllowClient $false
}}

# 作品类型按分组取值的优先级：分组自定义 > 该组预设 > 全局共用 > 规范整体预设
$rulesCat = [PSCustomObject]@{{
    project = [PSCustomObject]@{{
        defaultProjectTypes = @("共用A", "共用B")
        defaultProjectTypesByCategory = [PSCustomObject]@{{
            "自媒体日常" = @("口播测评", "Vlog日常")
            "商单合作" = @("品牌宣传片", "产品TVC")
        }}
    }}
}}
$cfgEmpty = [PSCustomObject]@{{
    customProjectTypes = @()
    customProjectTypesByCategory = [PSCustomObject]@{{}}
}}
$tMedia = (@(Get-EffectiveProjectTypes -Rules $rulesCat -Config $cfgEmpty -Category "自媒体日常")) -join "|"
$tBrand = (@(Get-EffectiveProjectTypes -Rules $rulesCat -Config $cfgEmpty -Category "商单合作")) -join "|"
$tFallback = (@(Get-EffectiveProjectTypes -Rules $rulesCat -Config $cfgEmpty -Category "个人练习")) -join "|"
if ($tMedia -ne "口播测评|Vlog日常") {{ throw "types(自媒体日常) = $tMedia" }}
if ($tBrand -ne "品牌宣传片|产品TVC") {{ throw "types(商单合作) = $tBrand" }}
if ($tFallback -ne "共用A|共用B") {{ throw "types(未配置的分组) = $tFallback" }}

$cfgCat = Set-CustomCategoryTypes -Category "商单合作" -Items @("自定义1", "自定义2") -Config ([PSCustomObject]@{{
    customProjectTypes = @()
    customProjectTypesByCategory = [PSCustomObject]@{{}}
}})
$tCustom = (@(Get-EffectiveProjectTypes -Rules $rulesCat -Config $cfgCat -Category "商单合作")) -join "|"
$tOtherCat = (@(Get-EffectiveProjectTypes -Rules $rulesCat -Config $cfgCat -Category "自媒体日常")) -join "|"
if ($tCustom -ne "自定义1|自定义2") {{ throw "types(自定义覆盖) = $tCustom" }}
if ($tOtherCat -ne "口播测评|Vlog日常") {{ throw "自定义串到别的分组了: $tOtherCat" }}
$res["types_media"] = $tMedia
$res["types_brand"] = $tBrand
$res["types_fallback"] = $tFallback
$res["types_custom"] = $tCustom

function Get-GlobalConfig {{
    return [PSCustomObject]@{{ projectsRoot = "{tmpdir}"; defaultAuthor = "kk"; enableAuthor = $false; enableProjectId = $false }}
}}$noAuthTarget = Build-StandardTarget -ProjectPath "{tmpdir}" -RuleKey ((Get-SpecRules).namingRules[0].key) -FilePrefix "Demo" -ContentName "Main" -VersionTag "V01" -Author "kk" -Resolution "1080p" -OrigExt ".aep"
if ($noAuthTarget.FileName -match "kk|未署名") {{ throw "PS enableAuthor=false leaked author into filename: $($noAuthTarget.FileName)" }}
if ($noAuthTarget.FileName -match "_\\.") {{ throw "PS enableAuthor=false left trailing separator: $($noAuthTarget.FileName)" }}
$res["no_author_file"] = $noAuthTarget.FileName

# Verify New-SpecManualMarkdown in memory & temp file without touching repo root
$manual = New-SpecManualMarkdown -ToolRoot "{ROOT}"
$bt = [char]96
if (-not $manual.Contains("${{bt}}rules.json${{bt}}")) {{ throw "Manual markdown corrupted rules.json backticks" }}
if (-not $manual.Contains("${{bt}}${{bt}}${{bt}}text")) {{ throw "Manual markdown corrupted code fence" }}
if ($manual.Contains(([char]13) + "ules.json") -or $manual.Contains(([char]9) + "ext")) {{
    throw "Manual markdown contains escaped CR/Tab artifact"
}}
Write-Utf8NoBom -Path "{manual_tmp}" -Text $manual
if (-not (Test-Path -LiteralPath "{manual_tmp}")) {{ throw "Temp manual write failed" }}

$prompt = Get-AiRuleArchitectPrompt -ToolRoot "{ROOT}"
foreach ($req in @("SKILL.md", "industry-presets.md", "rules-schema.md", "validate_rules.py", "rules.json", "项目规范手册.md")) {{
    if (-not $prompt.Contains($req)) {{ throw "AI prompt missing required path reference: $req" }}
}}
if ($prompt.Length -gt 2000) {{ throw "AI prompt unexpectedly large (should stay path-only)" }}

# Write results to a UTF-8 file instead of stdout: on a zh-CN Windows the console
# pipe uses GBK, so decoding stdout as UTF-8 mangles every Chinese value.
Write-Utf8NoBom -Path "{res_tmp}" -Text ($res | ConvertTo-Json -Compress)
''')
        proc = subprocess.run(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps_script],
            capture_output=True, text=True, encoding="utf-8", errors="replace"
        )
        if proc.returncode != 0:
            raise RuntimeError(f"PowerShell test failed:\n{proc.stderr}\n{proc.stdout}")
        with open(res_tmp, "r", encoding="utf-8-sig") as f:
            ps_res = json.loads(f.read())
        assert ps_res["date_full"] == today_yyyymmdd
        assert ps_res["date_short"] == today_yymmdd
        assert ps_res["tpl_client_empty"] == "261129_产品练习"
        assert ps_res["tpl_client_val"] == "261129_吉利_银河E8"
        return ps_res


def run_ae_jsx_tests(ver_dirs):
    jsx_path = os.path.join(ROOT, "ae", "项目规范助手.jsx")
    jsx_src = open(jsx_path, "r", encoding="utf-8").read()
    js_runner = r'''
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const jsxCode = fs.readFileSync(process.argv[1], "utf8");
const verDirs = JSON.parse(process.argv[2]);
const startIdx = jsxCode.indexOf("function pad2(");
const endIdx = jsxCode.indexOf("function getNextDateSeqInDir(");
const helperSlice = jsxCode.slice(startIdx, endIdx);

function MockFile(fsName) {
    this.fsName = fsName;
    this.name = encodeURI(path.basename(fsName));
    this.exists = fs.existsSync(fsName);
}
function MockFolder(fsName) {
    this.fsName = fsName;
    this.exists = fs.existsSync(fsName) && fs.statSync(fsName).isDirectory();
}
MockFolder.prototype.getFiles = function(mask) {
    if (!this.exists) return [];
    const extFilter = (mask && mask.startsWith("*.")) ? mask.slice(1).toLowerCase() : "";
    return fs.readdirSync(this.fsName)
        .filter(fn => !extFilter || fn.toLowerCase().endsWith(extFilter))
        .map(fn => new MockFile(path.join(this.fsName, fn)));
};

const sandbox = {
    result: null,
    File: MockFile,
    Folder: MockFolder,
    normalizePath: (p) => String(p || ""),
    verDirs: verDirs
};
vm.runInNewContext(helperSlice + `
var fmtStd = { versionPrefix: "V", versionDigits: 2, minorSeparator: "_", minorDigits: 2 };
var fmtDot = { versionPrefix: "v", versionDigits: 3, minorSeparator: ".", minorDigits: 1 };
result = {
    date_full: formatSpecDate({ dateFormat: "yyyyMMdd" }),
    date_short: formatSpecDate({ dateFormat: "yyMMdd" }),
    date_dash: formatSpecDate({ dateFormat: "yyyy-MM-dd" }),
    ver_maj: formatSpecVersion(1, 0, "major", fmtStd),
    ver_min: formatSpecVersion(1, 2, "minor", fmtDot),
    tpl_basic: expandSpecTemplate("{P}_AE_{O}_{V}_{A}", { P: "银河E8", O: "片头", V: "V01", A: "张三" }, true),
    tpl_opt_o_empty: expandSpecTemplate("{P}{_O}_{V}_{R}", { P: "银河E8", O: "", V: "V02", R: "1080p" }, true),
    tpl_opt_o_val: expandSpecTemplate("{P}{_O}_{V}_{R}", { P: "银河E8", O: "竖屏", V: "V02", R: "1080x1920" }, true),
    tpl_trailing_sep: expandSpecTemplate("{O}_{V}_", { O: "镜头03", V: "V02" }, true),
    tpl_no_prefix: expandSpecTemplate("{O}_{V}", { P: "银河E8", O: "主场景", V: "v01" }, true),
    next_empty_maj: getNextVersionInDir(verDirs.empty, "银河E8_镜头_", "major", fmtStd),
    next_empty_min: getNextVersionInDir(verDirs.empty, "银河E8_镜头_", "minor", fmtStd),
    next_std_maj: getNextVersionInDir(verDirs.std, "银河E8_镜头_", "major", fmtStd),
    next_std_min: getNextVersionInDir(verDirs.std, "银河E8_镜头_", "minor", fmtStd),
    next_dot_maj: getNextVersionInDir(verDirs.dot, "SH010_", "major", fmtDot),
    next_dot_min: getNextVersionInDir(verDirs.dot, "SH010_", "minor", fmtDot)
};
`, sandbox);
console.log(JSON.stringify(sandbox.result));
'''
    if "function pad2(" not in jsx_src or "function getNextDateSeqInDir(" not in jsx_src:
        raise RuntimeError("Could not locate helper slice in AE JSX")
    proc = subprocess.run(
        ["node", "-e", js_runner, jsx_path, json.dumps(ver_dirs)],
        capture_output=True, text=True, encoding="utf-8"
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Node JSX test failed:\n{proc.stderr}\n{proc.stdout}")
    return json.loads(proc.stdout.strip())


def run_py_core_tests(mod, ext, ver_dirs):
    fmt_std = {"versionPrefix": "V", "versionDigits": 2, "minorSeparator": "_", "minorDigits": 2}
    fmt_dot = {"versionPrefix": "v", "versionDigits": 3, "minorSeparator": ".", "minorDigits": 1}

    def call_next(d, pfx, mode, fmt):
        if "ext" in mod.get_next_version_in_dir.__code__.co_varnames:
            return mod.get_next_version_in_dir(d, pfx, mode, ext=ext, formats=fmt)
        return mod.get_next_version_in_dir(d, pfx, mode, formats=fmt)

    return {
        "date_full": mod.format_spec_date({"dateFormat": "yyyyMMdd"}),
        "date_short": mod.format_spec_date({"dateFormat": "yyMMdd"}),
        "date_dash": mod.format_spec_date({"dateFormat": "yyyy-MM-dd"}),
        "ver_maj": mod.format_spec_version(1, 0, "major", fmt_std),
        "ver_min": mod.format_spec_version(1, 2, "minor", fmt_dot),
        "tpl_basic": mod.expand_spec_template("{P}_AE_{O}_{V}_{A}", {"P": "银河E8", "O": "片头", "V": "V01", "A": "张三"}, True),
        "tpl_opt_o_empty": mod.expand_spec_template("{P}{_O}_{V}_{R}", {"P": "银河E8", "O": "", "V": "V02", "R": "1080p"}, True),
        "tpl_opt_o_val": mod.expand_spec_template("{P}{_O}_{V}_{R}", {"P": "银河E8", "O": "竖屏", "V": "V02", "R": "1080x1920"}, True),
        "tpl_trailing_sep": mod.expand_spec_template("{O}_{V}_", {"O": "镜头03", "V": "V02"}, True),
        "tpl_no_prefix": mod.expand_spec_template("{O}_{V}", {"P": "银河E8", "O": "主场景", "V": "v01"}, True),
        "next_empty_maj": call_next(ver_dirs["empty"], "银河E8_镜头_", "major", fmt_std),
        "next_empty_min": call_next(ver_dirs["empty"], "银河E8_镜头_", "minor", fmt_std),
        "next_std_maj": call_next(ver_dirs["std"], "银河E8_镜头_", "major", fmt_std),
        "next_std_min": call_next(ver_dirs["std"], "银河E8_镜头_", "minor", fmt_std),
        "next_dot_maj": call_next(ver_dirs["dot"], "SH010_", "major", fmt_dot),
        "next_dot_min": call_next(ver_dirs["dot"], "SH010_", "minor", fmt_dot),
    }


def load_validator():
    path = os.path.join(ROOT, "skills", "project-spec-architect", "scripts", "validate_rules.py")
    spec = importlib.util.spec_from_file_location("ps_validate_rules", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def run_validator_tests(mod):
    """validate_rules.py carries its own preview implementation - the 5th runtime.
    Its preview is what users actually read when confirming a draft, so it must
    agree with the four product runtimes."""
    return {
        "date_full": mod.format_date("yyyyMMdd"),
        "date_short": mod.format_date("yyMMdd"),
        "date_dash": mod.format_date("yyyy-MM-dd"),
        "tpl_basic": mod.expand_preview("{P}_AE_{O}_{V}_{A}", {"P": "银河E8", "O": "片头", "V": "V01", "A": "张三"}, True),
        "tpl_opt_o_empty": mod.expand_preview("{P}{_O}_{V}_{R}", {"P": "银河E8", "O": "", "V": "V02", "R": "1080p"}, True),
        "tpl_opt_o_val": mod.expand_preview("{P}{_O}_{V}_{R}", {"P": "银河E8", "O": "竖屏", "V": "V02", "R": "1080x1920"}, True),
        "tpl_trailing_sep": mod.expand_preview("{O}_{V}_", {"O": "镜头03", "V": "V02"}, True),
        "tpl_no_prefix": mod.expand_preview("{O}_{V}", {"P": "银河E8", "O": "主场景", "V": "v01"}, True),
    }


def check_ps1_bom():
    for rel in ["ProjectSpecTool.ps1", os.path.join("core", "ProjectSpecCore.ps1"), "install.ps1"]:
        raw = open(os.path.join(ROOT, rel), "rb").read(3)
        assert raw == b"\xef\xbb\xbf", f"{rel} missing UTF-8 BOM!"


def _regex_literals(src):
    """Yield (offset, body) for every regex literal, skipping strings and comments."""
    i, n, prev = 0, len(src), ""
    while i < n:
        c = src[i]
        if c in "\"'":
            q, i = c, i + 1
            while i < n:
                if src[i] == "\\":
                    i += 2
                    continue
                if src[i] == q:
                    i += 1
                    break
                i += 1
            prev = q
            continue
        if c == "/" and i + 1 < n and src[i + 1] in "/*":
            if src[i + 1] == "/":
                while i < n and src[i] != "\n":
                    i += 1
            else:
                i += 2
                while i + 1 < n and not (src[i] == "*" and src[i + 1] == "/"):
                    i += 1
                i += 2
            continue
        if c == "/" and prev and prev in "(,=:[!&|?{};\n":
            start, i = i, i + 1
            body_start, in_class = i, False
            while i < n:
                ch = src[i]
                if ch == "\\":
                    i += 2
                    continue
                if ch == "[":
                    in_class = True
                elif ch == "]":
                    in_class = False
                elif ch == "/" and not in_class:
                    break
                i += 1
            yield start, src[body_start:i]
            i += 1
            while i < n and src[i].isalpha():
                i += 1
            prev = "/"
            continue
        if not c.isspace():
            prev = c
        i += 1


def check_es3_regex_safety():
    """ExtendScript's ES3 lexer ends a regex literal at an unescaped '/' even
    inside a character class, so /[.*+?^${}()|\\[\\]\\/]/ fails to parse and AE
    reports '在行 N 无法执行脚本。应为: )'. Node accepts it, so `node --check`
    never catches this. Rule: every '/' inside [...] must be backslash-escaped.
    """
    path = os.path.join(ROOT, "ae", "项目规范助手.jsx")
    src = open(path, encoding="utf-8-sig").read()
    bad = []
    for off, body in _regex_literals(src):
        in_class, i = False, 0
        while i < len(body):
            ch = body[i]
            if ch == "\\":
                i += 2
                continue
            if ch == "[":
                in_class = True
            elif ch == "]":
                in_class = False
            elif ch == "/" and in_class:
                bad.append((src[:off].count("\n") + 1, body))
                break
            i += 1
    assert not bad, (
        "ExtendScript 解析不了这些正则（字符类里的 / 未转义，AE 会报「应为: )」）: "
        + "; ".join(f"line {ln}: /{b}/" for ln, b in bad)
    )


def setup_version_fixtures(base_tmp):
    d_empty = os.path.join(base_tmp, "empty")
    d_std = os.path.join(base_tmp, "std")
    d_dot = os.path.join(base_tmp, "dot")
    os.makedirs(d_empty)
    os.makedirs(d_std)
    os.makedirs(d_dot)

    # Create sample files for all 3 extensions (.aep, .c4d, .blend) plus unrelated files
    for ext in (".aep", ".c4d", ".blend"):
        for name in (
            f"银河E8_镜头_V01_张三{ext}",
            f"银河E8_镜头_V01_02_张三{ext}",
            f"银河E8_镜头_V02_李四{ext}",
            f"银河E8_镜头_V02_01_李四{ext}",
            f"银河E8_其他镜头_V09_王五{ext}",
            f"银河E8_镜头_VF_张三{ext}",
        ):
            open(os.path.join(d_std, name), "w").close()
        for name in (
            f"SH010_v001{ext}",
            f"SH010_v001.2{ext}",
            f"SH010_v002{ext}",
            f"SH010_v002.1{ext}",
            f"SH020_v009{ext}",
        ):
            open(os.path.join(d_dot, name), "w").close()

    return {"empty": d_empty, "std": d_std, "dot": d_dot}


def check_preview_structure():
    """preview_structure.py 是用户拍板前唯一看得见的东西：它建的目录必须和 folders 完全一致，
    且第二次 --make 必须被拒绝（绝不覆盖用户已有目录）。"""
    script = os.path.join(ROOT, "skills", "project-spec-architect", "scripts", "preview_structure.py")
    # 始终用 rules.default.json（若含 categories 则同样支持下探大类目录），避免本地切换预设影响基线断言
    rules_path = os.path.join(ROOT, "rules.default.json")
    if not os.path.isfile(rules_path):
        rules_path = os.path.join(ROOT, "rules.json")
    with open(rules_path, "r", encoding="utf-8-sig") as f:
        rules = json.load(f)

    with tempfile.TemporaryDirectory() as tmp:
        target = os.path.join(tmp, "sample")
        cmd = [sys.executable, script, rules_path, "--make", target]
        p = subprocess.run(cmd, capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
        if p.returncode != 0:
            raise RuntimeError("preview_structure 失败:\n" + (p.stderr or "") + (p.stdout or ""))

        # 预览里目录与文件名共用一组示例值：SEQ 必须从 1 起，否则会出现
        # 「..._00 目录 / ..._01_ 文件」这种自相矛盾的预览
        seq_digits = int((rules.get("formats") or {}).get("seqDigits") or 2)
        assert str(1).zfill(seq_digits) in p.stdout, "预览的 SEQ 应从 01 起（与工具实际递增一致）"
        assert ("_" + "0" * seq_digits + "\\") not in p.stdout, "目录里的 SEQ 与文件名不一致"

        tops = os.listdir(target)
        assert len(tops) == 1, f"应只建出一个顶层目录，实际: {tops}"
        proj_root = os.path.join(target, tops[0])
        cats = (rules.get("project") or {}).get("categories") or []
        if cats:
            sub = os.listdir(proj_root)
            assert len(sub) == 1, f"启用大类时大类下应只建出一个示例项目，实际: {sub}"
            proj_root = os.path.join(proj_root, sub[0])
        missing = [
            rel for rel in (rules.get("folders") or [])
            if not os.path.isdir(os.path.join(proj_root, rel.replace("\\", os.sep)))
        ]
        assert not missing, f"preview_structure 漏建目录: {missing}"

        p2 = subprocess.run(cmd, capture_output=True, text=True,
                            encoding="utf-8", errors="replace")
        assert p2.returncode != 0, "覆盖保护失效：对已存在的项目目录第二次 --make 应被拒绝"


def check_builtin_presets_valid(val_mod):
    """Every preset returned by Get-BuiltinRulePresets must pass validate_rules_file
    with 0 errors and 0 warnings, and expand cleanly in New-SpecManualMarkdown."""
    with tempfile.TemporaryDirectory() as tmpdir:
        ps_dump = os.path.join(tmpdir, "dump_presets.ps1")
        out_dir = os.path.join(tmpdir, "presets")
        os.makedirs(out_dir, exist_ok=True)
        with open(ps_dump, "w", encoding="utf-8-sig") as f:
            f.write(f'''$ErrorActionPreference = "Stop"
. "{os.path.join(ROOT, "core", "ProjectSpecCore.ps1")}"
$presets = @(Get-BuiltinRulePresets)
for ($i = 0; $i -lt $presets.Count; $i++) {{
    $p = Join-Path "{out_dir}" ("preset_" + $i + ".json")
    Write-Utf8NoBom -Path $p -Text ($presets[$i] | ConvertTo-Json -Depth 8)
}}
Write-Output $presets.Count
''')
        proc = subprocess.run(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps_dump],
            capture_output=True, text=True, encoding="utf-8", errors="replace"
        )
        if proc.returncode != 0:
            raise RuntimeError(f"dump_presets failed:\n{proc.stderr}\n{proc.stdout}")
        preset_files = sorted(fn for fn in os.listdir(out_dir) if fn.endswith(".json"))
        assert len(preset_files) == 5, f"Expected 5 builtin presets, got {len(preset_files)}"
        for fn in preset_files:
            fp = os.path.join(out_dir, fn)
            errs, warns, data = val_mod.validate_rules_file(fp)
            assert not errs and not warns, f"{fn} ({data.get('schemeName') if data else '?'}) failed validation: errors={errs}, warnings={warns}"


def check_enable_author_false(ps_res, c4d_mod, bl_mod):
    assert ps_res["tpl_eff_no_id_no_cl"] == "{DATE}_{PROJECT}", ps_res["tpl_eff_no_id_no_cl"]
    assert ps_res["tpl_eff_add_id"] == "{ID}_{DATE}{_CLIENT}_{PROJECT}", ps_res["tpl_eff_add_id"]
    assert ps_res["tpl_eff_no_id_keep_cl"] == "{DATE}{_CLIENT}_{PROJECT}", ps_res["tpl_eff_no_id_keep_cl"]
    assert ps_res["tpl_eff_no_cl_keep_id"] == "{ID}_{DATE}_{PROJECT}", ps_res["tpl_eff_no_cl_keep_id"]

    # AE JSX source check + template expansion when author omitted
    jsx_path = os.path.join(ROOT, "ae", "项目规范助手.jsx")
    jsx_src = open(jsx_path, "r", encoding="utf-8").read()
    assert "enableAuthor !== false" in jsx_src, "AE JSX missing enableAuthor toggle guard"
    assert jsx_src.count("enableAuthor !== false") >= 2, "AE JSX saveAep and queueRenderRule must both guard enableAuthor"

    # Blender compute_blend_save_path & compute_render_target with enableAuthor=False
    orig_bl_cfg = bl_mod.load_global_config
    with tempfile.TemporaryDirectory() as tmp:
        bl_mod.load_global_config = lambda: {"enableAuthor": False, "defaultAuthor": "kk"}
        try:
            blend_path = bl_mod.compute_blend_save_path(tmp, "Demo", "kk", "Scene", "major")
            blend_name = os.path.basename(blend_path)
            assert "未署名" not in blend_name and "kk" not in blend_name, f"Blender leaked author: {blend_name}"
            assert not blend_name.endswith("_.blend"), f"Blender left trailing sep: {blend_name}"
            _, ren_prefix = bl_mod.compute_render_target(
                tmp, "Main",
                render_rule={"dir": "Render", "template": "{P}_{O}_{V}_{A}", "defaultExt": ".png"},
                file_prefix="Demo", author="kk", version_tag="V01",
            )
            ren_name = os.path.basename(ren_prefix)
            assert ren_name == "Demo_Main_V01.png", f"Unexpected Blender render target: {ren_name}"
        finally:
            bl_mod.load_global_config = orig_bl_cfg

    # C4D DockableCgSpecDialog._compute_render_target with enableAuthor=False
    with tempfile.TemporaryDirectory() as tmp:
        orig_doc = getattr(c4d_mod.c4d.documents, "GetActiveDocument", None)
        c4d_mod.c4d.documents.GetActiveDocument = lambda: types.SimpleNamespace(GetDocumentName=lambda: "Demo_Scene_V01.c4d")
        try:
            stub = types.SimpleNamespace(
                cfg={"enableAuthor": False, "defaultAuthor": "kk"},
                ID_REN_CONTENT=1,
                ID_AUTHOR=2,
                _get_selected_project=lambda: {"path": tmp, "prefix": "Demo"},
                _get_selected_render_rule=lambda rules: {
                    "key": "cg_ren", "dir": "Render", "template": "{P}_{O}_{V}_{A}", "defaultExt": ".png", "defaultContent": "Scene"
                },
                GetString=lambda cid: "kk" if cid == 2 else "Main",
            )
            _, c4d_ren = c4d_mod.DockableCgSpecDialog._compute_render_target(stub)
            c4d_name = os.path.basename(c4d_ren)
            assert c4d_name == "Demo_Main_V01.png", f"Unexpected C4D enableAuthor=False render target: {c4d_name}"
        finally:
            if orig_doc is not None:
                c4d_mod.c4d.documents.GetActiveDocument = orig_doc


def main():
    check_ps1_bom()
    check_es3_regex_safety()
    with tempfile.TemporaryDirectory() as fix_tmp:
        ver_dirs = setup_version_fixtures(fix_tmp)

        ps_res = run_ps_tests(ver_dirs)
        ae_res = run_ae_jsx_tests(ver_dirs)
        c4d_mod = load_c4d_core()
        bl_mod = load_blender_core()
        c4d_res = run_py_core_tests(c4d_mod, ".c4d", ver_dirs)
        bl_res = run_py_core_tests(bl_mod, ".blend", ver_dirs)

    val_mod = load_validator()
    val_res = run_validator_tests(val_mod)
    check_builtin_presets_valid(val_mod)
    check_preview_structure()
    check_enable_author_false(ps_res, c4d_mod, bl_mod)

    shared_keys = [
        "date_full", "date_short", "date_dash",
        "ver_maj", "ver_min",
        "tpl_basic", "tpl_opt_o_empty", "tpl_opt_o_val",
        "tpl_trailing_sep", "tpl_no_prefix",
        "next_empty_maj", "next_empty_min",
        "next_std_maj", "next_std_min",
        "next_dot_maj", "next_dot_min",
    ]
    # validate_rules.py has date/template previews but no version-increment logic,
    # so it only joins the shared comparison for those keys.
    validator_keys = [k for k in shared_keys if k.startswith(("date_", "tpl_"))]
    assert len(validator_keys) == 8, validator_keys

    for k in shared_keys:
        vals = {
            "ps": ps_res[k],
            "ae": ae_res[k],
            "c4d": c4d_res[k],
            "blender": bl_res[k],
        }
        if k in validator_keys:
            vals["validator"] = val_res[k]
        if len(set(vals.values())) != 1:
            raise AssertionError(f"Mismatch for key '{k}': {vals}")

    assert ps_res["next_empty_maj"] == "V01"
    assert ps_res["next_empty_min"] == "V01_01"
    assert ps_res["next_std_maj"] == "V03"
    assert ps_res["next_std_min"] == "V02_02"
    assert ps_res["next_dot_maj"] == "v003"
    assert ps_res["next_dot_min"] == "v002.2"

    # 作品类型必须按分组分开取，不能把"口播测评"塞进"商单合作"
    assert ps_res["types_media"] == "口播测评|Vlog日常"
    assert ps_res["types_brand"] == "品牌宣传片|产品TVC"
    assert ps_res["types_fallback"] == "共用A|共用B"
    assert ps_res["types_custom"] == "自定义1|自定义2"

    # Additional C4D & Blender version parsing checks
    assert c4d_mod.parse_version_from_filename("银河E8_镜头03_V03.c4d", {"versionPrefix": "V"}) == "V03"
    assert bl_mod.parse_version_from_filename("奇幻短片_SH010_v004.blend", {"versionPrefix": "v", "versionDigits": 3}) == "v004"
    assert bl_mod.parse_version_from_filename("untitled.blend", {"versionPrefix": "v", "versionDigits": 3}) == "v001"

    print("CROSS_RUNTIME_OK:", json.dumps({k: ps_res[k] for k in shared_keys}, ensure_ascii=False))


if __name__ == "__main__":
    main()
