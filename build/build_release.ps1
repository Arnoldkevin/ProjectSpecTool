# build_release.ps1 - Build portable ZIP and single-file GUI Setup.exe into a clean release folder outside the repo
param(
    [string]$Version = "v2.0",
    [string]$ToolRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$OutDir = ""
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $parentRoot = Split-Path -Parent $ToolRoot
    $OutDir = Join-Path (Join-Path $parentRoot "ProjectSpecTool_Releases") $Version
}
if (-not (Test-Path -LiteralPath $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$stageDir = Join-Path $env:TEMP ("pst_release_stage_" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

try {
    # 1. Stage clean distributable files (exclude .git, config.json, dist, build, caches)
    $copyItems = @(
        "ProjectSpecTool.ps1",
        "install.ps1",
        "一键安装部署.bat",
        "启动项目规范助手.bat",
        "项目规范助手.exe",
        "Launcher.cs",
        "app.ico",
        "config.example.json",
        "rules.default.json",
        "rules.json",
        "README.md",
        "ROADMAP.md",
        "LICENSE",
        "core",
        "ae",
        "c4d",
        "blender",
        "skills"
    )

    foreach ($rel in $copyItems) {
        $src = Join-Path $ToolRoot $rel
        if (-not (Test-Path -LiteralPath $src)) {
            throw "缺少打包所需文件：$src"
        }
        $dst = Join-Path $stageDir $rel
        if (Test-Path -LiteralPath $src -PathType Container) {
            New-Item -ItemType Directory -Path $dst -Force | Out-Null
            $subFiles = Get-ChildItem -LiteralPath $src -Recurse -File | Where-Object {
                ($_.DirectoryName -notmatch '(^|\\)__pycache__(\\|$)') -and
                ($_.Extension -notin @('.pyc', '.pyo'))
            }
            foreach ($f in $subFiles) {
                $subRel = $f.FullName.Substring($src.Length).TrimStart('\')
                $targetFile = Join-Path $dst $subRel
                $targetParent = Split-Path -Parent $targetFile
                if (-not (Test-Path -LiteralPath $targetParent)) {
                    New-Item -ItemType Directory -Path $targetParent -Force | Out-Null
                }
                Copy-Item -LiteralPath $f.FullName -Destination $targetFile -Force
            }
        } else {
            Copy-Item -LiteralPath $src -Destination $dst -Force
        }
    }

    foreach ($mustExist in @("ae\项目规范助手.jsx", "c4d\ProjectSpecHelper.pyp", "c4d\c4d_spec_core.py", "blender\project_spec_helper.py", "blender\blender_spec_core.py", "core\ProjectSpecCore.ps1", "skills\project-spec-architect\SKILL.md", "项目规范助手.exe")) {
        $chk = Join-Path $stageDir $mustExist
        if (-not (Test-Path -LiteralPath $chk)) {
            throw "暂存目录缺少关键文件：$mustExist"
        }
    }

    # 2. Build portable ZIP (UTF-8 filenames + POSIX forward slashes)
    $zipName = "ProjectSpecTool_${Version}_绿色免安装版.zip"
    $zipPath = Join-Path $OutDir $zipName
    if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
    $stagePrefixLen = $stageDir.TrimEnd('\').Length + 1
    $archive = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create, [System.Text.Encoding]::UTF8)
    try {
        $allFiles = Get-ChildItem -LiteralPath $stageDir -Recurse -File | Sort-Object FullName
        foreach ($item in $allFiles) {
            $entryName = $item.FullName.Substring($stagePrefixLen).Replace('\', '/')
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $item.FullName,
                $entryName,
                [System.IO.Compression.CompressionLevel]::Optimal
            )
        }
    } finally {
        $archive.Dispose()
    }

    # 3. Compile single-file Setup.exe embedding the payload ZIP + app.ico
    $csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    if (-not (Test-Path -LiteralPath $csc)) {
        throw "未找到 .NET C# 编译器：$csc"
    }
    $setupCs = Join-Path $PSScriptRoot "SetupLauncher.cs"
    $icoPath = Join-Path $ToolRoot "app.ico"
    $setupExeName = "ProjectSpecTool_${Version}_Setup.exe"
    $setupExePath = Join-Path $OutDir $setupExeName
    if (Test-Path -LiteralPath $setupExePath) { Remove-Item -LiteralPath $setupExePath -Force }

    $cscArgs = @(
        "/nologo",
        "/target:winexe",
        "/win32icon:$icoPath",
        "/reference:System.IO.Compression.dll",
        "/reference:System.IO.Compression.FileSystem.dll",
        "/resource:$zipPath,ProjectSpecTool.payload.zip",
        "/out:$setupExePath",
        $setupCs
    )
    & $csc @cscArgs
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $setupExePath)) {
        throw "编译安装包 EXE 失败 (退出码 $LASTEXITCODE)"
    }

    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host "  打包完成！（已归类存放于版本发布目录）" -ForegroundColor Cyan
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host "发布目录：$OutDir" -ForegroundColor Yellow
    Write-Host "1. 单文件安装程序：$setupExePath ($([math]::Round((Get-Item $setupExePath).Length / 1KB, 1)) KB)" -ForegroundColor Green
    Write-Host "2. 绿色免安装压缩包：$zipPath ($([math]::Round((Get-Item $zipPath).Length / 1KB, 1)) KB)" -ForegroundColor Green
} finally {
    Remove-Item -LiteralPath $stageDir -Recurse -Force -ErrorAction SilentlyContinue
}
