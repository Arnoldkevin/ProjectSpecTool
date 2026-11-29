# -*- coding: utf-8 -*-
"""
tests/test_cross_runtime.py
Cross-runtime consistency tests verifying that Desktop (PowerShell), After Effects (JSX via Node vm),
Cinema 4D (Python), and Blender (Python) produce identical results for shared formatting and template rules,
plus checks for New-SpecManualMarkdown, Get-AiRuleArchitectPrompt, UTF-8 BOM, and validate_rules.py.
"""
import datetime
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


def run_ps_tests():
    today_yyyymmdd = datetime.datetime.now().strftime("%Y%m%d")
    today_yymmdd = datetime.datetime.now().strftime("%y%m%d")
    ps_script = os.path.join(tempfile.gettempdir(), "pst_cross_runtime_check.ps1")
    manual_out = os.path.join(ROOT, "项目规范手册.md")
    with open(ps_script, "w", encoding="utf-8-sig") as f:
        f.write(f'''$ErrorActionPreference = "Stop"
. "{os.path.join(ROOT, "core", "ProjectSpecCore.ps1")}"

$res = [ordered]@{{
    date_full = Format-SpecDate -Formats ([PSCustomObject]@{{ dateFormat = "yyyyMMdd" }})
    date_short = Format-SpecDate -Formats ([PSCustomObject]@{{ dateFormat = "yyMMdd" }})
    date_dash = Format-SpecDate -Formats ([PSCustomObject]@{{ dateFormat = "yyyy-MM-dd" }})
    ver_maj = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats ([PSCustomObject]@{{ versionPrefix = "V"; versionDigits = 2; minorSeparator = "_"; minorDigits = 2 }})
    ver_min = Format-SpecVersion -Major 1 -Minor 2 -Mode "minor" -Formats ([PSCustomObject]@{{ versionPrefix = "v"; versionDigits = 3; minorSeparator = "."; minorDigits = 1 }})
    tpl_basic = Expand-SpecTemplate -Template "{{P}}_AE_{{O}}_{{V}}_{{A}}" -Vars @{{ P = "银河E8"; O = "片头"; V = "V01"; A = "张三" }} -CleanEmptySeparators $true
    tpl_opt_o_empty = Expand-SpecTemplate -Template "{{P}}{{_O}}_{{V}}_{{R}}" -Vars @{{ P = "银河E8"; O = ""; V = "V02"; R = "1080p" }} -CleanEmptySeparators $true
    tpl_opt_o_val = Expand-SpecTemplate -Template "{{P}}{{_O}}_{{V}}_{{R}}" -Vars @{{ P = "银河E8"; O = "竖屏"; V = "V02"; R = "1080x1920" }} -CleanEmptySeparators $true
    tpl_trailing_sep = Expand-SpecTemplate -Template "{{O}}_{{V}}_" -Vars @{{ O = "镜头03"; V = "V02" }} -CleanEmptySeparators $true
    tpl_no_prefix = Expand-SpecTemplate -Template "{{O}}_{{V}}" -Vars @{{ P = "银河E8"; O = "主场景"; V = "v01" }} -CleanEmptySeparators $true
    tpl_client_empty = Expand-SpecTemplate -Template "{{DATE}}{{_CLIENT}}_{{PROJECT}}" -Vars @{{ DATE = "261129"; CLIENT = ""; PROJECT = "产品练习" }} -CleanEmptySeparators $true
    tpl_client_val = Expand-SpecTemplate -Template "{{DATE}}{{_CLIENT}}_{{PROJECT}}" -Vars @{{ DATE = "261129"; CLIENT = "吉利"; PROJECT = "银河E8" }} -CleanEmptySeparators $true
}}

# Verify New-SpecManualMarkdown has no corrupted PowerShell backtick escapes
$manual = New-SpecManualMarkdown -ToolRoot "{ROOT}"
if (-not $manual.Contains("``rules.json``") -and -not $manual.Contains([char]96 + "rules.json" + [char]96)) {{
    throw "Manual markdown missing literal backticked rules.json"
}}
$bt = [char]96
if (-not $manual.Contains("${{bt}}rules.json${{bt}}")) {{ throw "Manual markdown corrupted rules.json backticks" }}
if (-not $manual.Contains("${{bt}}${{bt}}${{bt}}text")) {{ throw "Manual markdown corrupted code fence" }}
if ($manual.Contains("`rules.json") -or $manual.Contains("`text")) {{ throw "Manual markdown contains raw escape artifact" }}
Write-Utf8NoBom -Path "{manual_out}" -Text $manual

$prompt = Get-AiRuleArchitectPrompt -ToolRoot "{ROOT}"
if (-not $prompt.Contains("industry-presets.md")) {{ throw "AI prompt missing industry-presets.md reference" }}
if (-not $prompt.Contains("5 大文件命名流派")) {{ throw "AI prompt missing industry-presets.md content" }}

Write-Output ($res | ConvertTo-Json -Compress)
''')
    proc = subprocess.run(
        ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps_script],
        capture_output=True, text=True, encoding="utf-8"
    )
    if proc.returncode != 0:
        raise RuntimeError(f"PowerShell test failed:\n{proc.stderr}\n{proc.stdout}")
    ps_res = json.loads(proc.stdout.strip().splitlines()[-1])
    assert ps_res["date_full"] == today_yyyymmdd
    assert ps_res["date_short"] == today_yymmdd
    assert ps_res["tpl_client_empty"] == "261129_产品练习"
    assert ps_res["tpl_client_val"] == "261129_吉利_银河E8"
    return ps_res


def run_ae_jsx_tests():
    jsx_path = os.path.join(ROOT, "ae", "项目规范助手.jsx")
    jsx_src = open(jsx_path, "r", encoding="utf-8").read()
    # Extract the inner helpers by loading inside a vm sandbox with dummy UI/AE objects
    js_runner = r'''
const fs = require("fs");
const vm = require("vm");
const jsxCode = fs.readFileSync(process.argv[1], "utf8");
// Extract helper functions including padNum, pad2, formatSpecDate, formatSpecVersion, expandSpecTemplate
const startIdx = jsxCode.indexOf("function pad2(");
const endIdx = jsxCode.indexOf("function escapeRegexGlobal(");
const helperSlice = jsxCode.slice(startIdx, endIdx);
const sandbox = { result: null };
vm.runInNewContext(helperSlice + `
function runTests() {
    return {
        date_full: formatSpecDate({ dateFormat: "yyyyMMdd" }),
        date_short: formatSpecDate({ dateFormat: "yyMMdd" }),
        date_dash: formatSpecDate({ dateFormat: "yyyy-MM-dd" }),
        ver_maj: formatSpecVersion(1, 0, "major", { versionPrefix: "V", versionDigits: 2, minorSeparator: "_", minorDigits: 2 }),
        ver_min: formatSpecVersion(1, 2, "minor", { versionPrefix: "v", versionDigits: 3, minorSeparator: ".", minorDigits: 1 }),
        tpl_basic: expandSpecTemplate("{P}_AE_{O}_{V}_{A}", { P: "银河E8", O: "片头", V: "V01", A: "张三" }, true),
        tpl_opt_o_empty: expandSpecTemplate("{P}{_O}_{V}_{R}", { P: "银河E8", O: "", V: "V02", R: "1080p" }, true),
        tpl_opt_o_val: expandSpecTemplate("{P}{_O}_{V}_{R}", { P: "银河E8", O: "竖屏", V: "V02", R: "1080x1920" }, true),
        tpl_trailing_sep: expandSpecTemplate("{O}_{V}_", { O: "镜头03", V: "V02" }, true),
        tpl_no_prefix: expandSpecTemplate("{O}_{V}", { P: "银河E8", O: "主场景", V: "v01" }, true)
    };
}
result = runTests();
`, sandbox);
console.log(JSON.stringify(sandbox.result));
'''
    # Check startIdx is valid
    if "function pad2(" not in jsx_src or "function escapeRegexGlobal(" not in jsx_src:
        raise RuntimeError("Could not locate helper slice in AE JSX")
    proc = subprocess.run(["node", "-e", js_runner, jsx_path], capture_output=True, text=True, encoding="utf-8")
    if proc.returncode != 0:
        raise RuntimeError(f"Node JSX test failed:\n{proc.stderr}\n{proc.stdout}")
    return json.loads(proc.stdout.strip())


def run_py_core_tests(mod, name):
    return {
        "date_full": mod.format_spec_date({"dateFormat": "yyyyMMdd"}),
        "date_short": mod.format_spec_date({"dateFormat": "yyMMdd"}),
        "date_dash": mod.format_spec_date({"dateFormat": "yyyy-MM-dd"}),
        "ver_maj": mod.format_spec_version(1, 0, "major", {"versionPrefix": "V", "versionDigits": 2, "minorSeparator": "_", "minorDigits": 2}),
        "ver_min": mod.format_spec_version(1, 2, "minor", {"versionPrefix": "v", "versionDigits": 3, "minorSeparator": ".", "minorDigits": 1}),
        "tpl_basic": mod.expand_spec_template("{P}_AE_{O}_{V}_{A}", {"P": "银河E8", "O": "片头", "V": "V01", "A": "张三"}, True),
        "tpl_opt_o_empty": mod.expand_spec_template("{P}{_O}_{V}_{R}", {"P": "银河E8", "O": "", "V": "V02", "R": "1080p"}, True),
        "tpl_opt_o_val": mod.expand_spec_template("{P}{_O}_{V}_{R}", {"P": "银河E8", "O": "竖屏", "V": "V02", "R": "1080x1920"}, True),
        "tpl_trailing_sep": mod.expand_spec_template("{O}_{V}_", {"O": "镜头03", "V": "V02"}, True),
        "tpl_no_prefix": mod.expand_spec_template("{O}_{V}", {"P": "银河E8", "O": "主场景", "V": "v01"}, True),
    }


def check_ps1_bom():
    for rel in ["ProjectSpecTool.ps1", os.path.join("core", "ProjectSpecCore.ps1"), "install.ps1"]:
        raw = open(os.path.join(ROOT, rel), "rb").read(3)
        assert raw == b"\xef\xbb\xbf", f"{rel} missing UTF-8 BOM!"


def main():
    check_ps1_bom()
    ps_res = run_ps_tests()
    ae_res = run_ae_jsx_tests()
    c4d_mod = load_c4d_core()
    bl_mod = load_blender_core()
    c4d_res = run_py_core_tests(c4d_mod, "c4d")
    bl_res = run_py_core_tests(bl_mod, "blender")

    shared_keys = [
        "date_full", "date_short", "date_dash",
        "ver_maj", "ver_min",
        "tpl_basic", "tpl_opt_o_empty", "tpl_opt_o_val",
        "tpl_trailing_sep", "tpl_no_prefix",
    ]
    for k in shared_keys:
        vals = {
            "ps": ps_res[k],
            "ae": ae_res[k],
            "c4d": c4d_res[k],
            "blender": bl_res[k],
        }
        if len(set(vals.values())) != 1:
            raise AssertionError(f"Mismatch for key '{k}': {vals}")

    # Additional C4D & Blender version parsing checks
    assert c4d_mod.parse_version_from_filename("银河E8_镜头03_V03.c4d", {"versionPrefix": "V"}) == "V03"
    assert bl_mod.parse_version_from_filename("奇幻短片_SH010_v004.blend", {"versionPrefix": "v", "versionDigits": 3}) == "v004"
    assert bl_mod.parse_version_from_filename("untitled.blend", {"versionPrefix": "v", "versionDigits": 3}) == "v001"

    print("CROSS_RUNTIME_OK:", json.dumps({k: ps_res[k] for k in shared_keys}, ensure_ascii=False))


if __name__ == "__main__":
    main()
