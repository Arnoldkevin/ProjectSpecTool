# ProjectSpecCore.ps1 - Core project scaffolding & naming logic

$Script:ToolRoot = if ($env:PROJECT_SPEC_TOOL_ROOT) {
    $env:PROJECT_SPEC_TOOL_ROOT
} else {
    Split-Path -Parent $PSScriptRoot
}
$Script:GlobalConfigPath = Join-Path $Script:ToolRoot "config.json"

function Get-ToolRootMarkerPath {
    $localApp = $env:LOCALAPPDATA
    if (-not $localApp) {
        $localApp = [Environment]::GetFolderPath("LocalApplicationData")
    }
    return (Join-Path $localApp "ProjectSpecTool\tool_root.txt")
}

function Save-ToolRootMarker {
    param([string]$ToolRoot = $Script:ToolRoot)
    if ($env:PROJECT_SPEC_NO_MARKER -eq "1") { return }
    if (-not $ToolRoot -or -not (Test-Path -LiteralPath $ToolRoot)) { return }
    Write-Utf8NoBom -Path (Get-ToolRootMarkerPath) -Text $ToolRoot.Trim()
}

function New-ProjectSpecDesktopShortcut {
    param(
        [string]$ToolRoot = $Script:ToolRoot,
        [string]$ShortcutDir
    )
    $desktop = if ($ShortcutDir) { $ShortcutDir } else { [Environment]::GetFolderPath("Desktop") }
    $lnkPath = Join-Path $desktop "项目规范助手.lnk"
    $exePath = Join-Path $ToolRoot "项目规范助手.exe"
    $batPath = Join-Path $ToolRoot "启动项目规范助手.bat"
    $targetPath = if (Test-Path -LiteralPath $exePath) { $exePath } else { $batPath }
    $icoPath = Join-Path $ToolRoot "app.ico"

    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut($lnkPath)
    $sc.TargetPath = $targetPath
    $sc.WorkingDirectory = $ToolRoot
    if (Test-Path -LiteralPath $icoPath) {
        $sc.IconLocation = "$icoPath,0"
    }
    $sc.Description = "视频后期项目规范助手"
    $sc.Save()
    return $lnkPath
}
function Test-IsAdministrator {
    $id = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    $p = New-Object System.Security.Principal.WindowsPrincipal($id)
    return $p.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Test-DirectoryWritable {
    param([string]$DirPath)
    $checkDir = $DirPath
    while ($checkDir -and -not (Test-Path -LiteralPath $checkDir)) {
        $parent = Split-Path -Parent $checkDir
        if ($parent -eq $checkDir) { break }
        $checkDir = $parent
    }
    if (-not $checkDir -or -not (Test-Path -LiteralPath $checkDir)) { return $false }
    $probe = Join-Path $checkDir (".pst_probe_" + [guid]::NewGuid().ToString("N") + ".tmp")
    try {
        [System.IO.File]::WriteAllText($probe, "1")
        Remove-Item -LiteralPath $probe -Force -ErrorAction SilentlyContinue
        return $true
    } catch {
        return $false
    }
}

function Test-FilesEqual {
    param([string]$PathA, [string]$PathB)
    if (-not (Test-Path -LiteralPath $PathA) -or -not (Test-Path -LiteralPath $PathB)) {
        return $false
    }
    try {
        $fa = Get-Item -LiteralPath $PathA
        $fb = Get-Item -LiteralPath $PathB
        if ($fa.Length -ne $fb.Length) { return $false }
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $sa = [System.IO.File]::OpenRead($PathA)
            $sb = [System.IO.File]::OpenRead($PathB)
            try {
                $ha = [BitConverter]::ToString($sha.ComputeHash($sa))
                $hb = [BitConverter]::ToString($sha.ComputeHash($sb))
                return ($ha -eq $hb)
            } finally {
                $sa.Dispose()
                $sb.Dispose()
            }
        } finally {
            $sha.Dispose()
        }
    } catch {
        return $false
    }
}

function Initialize-ToolConfig {
    param([string]$ToolRoot = $Script:ToolRoot)
    $cfgPath = Join-Path $ToolRoot "config.json"
    if (Test-Path -LiteralPath $cfgPath) {
        return "exists"
    }
    $examplePath = Join-Path $ToolRoot "config.example.json"
    if (Test-Path -LiteralPath $examplePath) {
        $raw = [System.IO.File]::ReadAllText($examplePath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
        Write-Utf8NoBom -Path $cfgPath -Text $raw
    } else {
        $defaultCfg = [PSCustomObject]@{
            projectsRoot = "D:\Project\2026"
            defaultAuthor = ""
            lastProjectPath = ""
            defaultResolution = "1080p"
        }
        Write-Utf8NoBom -Path $cfgPath -Text ($defaultCfg | ConvertTo-Json -Depth 5)
    }
    return "created"
}

function Find-AfterEffectsTargets {
    param(
        [string]$ToolRoot = $Script:ToolRoot,
        [string[]]$SearchRoots
    )
    $srcJsx = Join-Path $ToolRoot "ae\项目规范助手.jsx"
    $candidates = New-Object System.Collections.Generic.List[string]

    if ($SearchRoots -and $SearchRoots.Count -gt 0) {
        foreach ($sr in $SearchRoots) {
            if ($sr -and (Test-Path -LiteralPath $sr)) {
                $dirs = Get-ChildItem -LiteralPath $sr -Directory -Filter "Adobe After Effects*" -ErrorAction SilentlyContinue
                foreach ($d in $dirs) { $candidates.Add($d.FullName) }
            }
        }
    } else {
        # 1. Registry discovery
        foreach ($regRoot in @("HKLM:\SOFTWARE\Adobe\After Effects", "HKLM:\SOFTWARE\WOW6432Node\Adobe\After Effects")) {
            if (Test-Path $regRoot) {
                Get-ChildItem $regRoot -ErrorAction SilentlyContinue | ForEach-Object {
                    $props = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
                    if ($props -and $props.InstallPath) {
                        $p = $props.InstallPath.TrimEnd('\', '/')
                        if ((Split-Path -Leaf $p) -ieq "Support Files") {
                            $p = Split-Path -Parent $p
                        }
                        if ($p) { $candidates.Add($p) }
                    }
                }
            }
        }
        # 2. Fixed drive scan across standard install locations
        $drives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady }
        foreach ($drv in $drives) {
            foreach ($sub in @("Program Files\Adobe", "Program Files (x86)\Adobe", "Adobe", "Program Files")) {
                $base = Join-Path $drv.RootDirectory.FullName $sub
                if (Test-Path -LiteralPath $base) {
                    Get-ChildItem -LiteralPath $base -Directory -Filter "Adobe After Effects*" -ErrorAction SilentlyContinue | ForEach-Object {
                        $candidates.Add($_.FullName)
                    }
                }
            }
        }
    }

    $seen = @{}
    $results = @()
    foreach ($aeRoot in $candidates) {
        $normRoot = $aeRoot.TrimEnd('\', '/')
        $supportDir = Join-Path $normRoot "Support Files"
        $exePath = Join-Path $supportDir "AfterFX.exe"
        $scriptsDir = Join-Path $supportDir "Scripts"
        if (-not (Test-Path -LiteralPath $exePath) -or -not (Test-Path -LiteralPath $scriptsDir)) {
            continue
        }
        $panelDir = Join-Path $scriptsDir "ScriptUI Panels"
        $key = $panelDir.ToLowerInvariant()
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true

        $targetFile = Join-Path $panelDir "项目规范助手.jsx"
        $installed = Test-Path -LiteralPath $targetFile
        $upToDate = if ($installed -and (Test-Path -LiteralPath $srcJsx)) {
            Test-FilesEqual -PathA $srcJsx -PathB $targetFile
        } else { $false }

        $results += [PSCustomObject]@{
            App = "AE"
            Name = Split-Path -Leaf $normRoot
            TargetDir = $panelDir
            TargetFile = $targetFile
            Installed = $installed
            UpToDate = $upToDate
            NeedsAdmin = (-not (Test-DirectoryWritable -DirPath $panelDir))
        }
    }
    return @($results | Sort-Object Name)
}

function Find-Cinema4DTargets {
    param(
        [string]$ToolRoot = $Script:ToolRoot,
        [string]$AppDataMaxonOverride,
        [string[]]$ProgramSearchRoots
    )
    $srcPyp = Join-Path $ToolRoot "c4d\ProjectSpecHelper.pyp"
    $maxonAppData = if ($AppDataMaxonOverride) { $AppDataMaxonOverride } else { Join-Path $env:APPDATA "Maxon" }

    $seen = @{}
    $coveredVersions = @{}
    $results = @()

    # 1. User AppData GUI profiles (Python 3 C4D: R23+ / 2023+)
    if ($maxonAppData -and (Test-Path -LiteralPath $maxonAppData)) {
        $dirs = Get-ChildItem -LiteralPath $maxonAppData -Directory -ErrorAction SilentlyContinue | Sort-Object Name
        foreach ($d in $dirs) {
            if ($d.Name -match '^Maxon Cinema 4D (R2[3-9]|20[2-9]\d)_[0-9A-Fa-f]{8}$') {
                $verToken = $Matches[1]
                $coveredVersions[$verToken.ToUpperInvariant()] = $true
                $pluginDir = Join-Path $d.FullName "plugins\ProjectSpecHelper"
                $key = $pluginDir.ToLowerInvariant()
                if ($seen.ContainsKey($key)) { continue }
                $seen[$key] = $true

                $targetFile = Join-Path $pluginDir "ProjectSpecHelper.pyp"
                $installed = Test-Path -LiteralPath $targetFile
                $upToDate = if ($installed -and (Test-Path -LiteralPath $srcPyp)) {
                    Test-FilesEqual -PathA $srcPyp -PathB $targetFile
                } else { $false }

                $results += [PSCustomObject]@{
                    App = "C4D"
                    Name = $d.Name
                    TargetDir = $pluginDir
                    TargetFile = $targetFile
                    Installed = $installed
                    UpToDate = $upToDate
                    NeedsAdmin = (-not (Test-DirectoryWritable -DirPath $pluginDir))
                }
            }
        }
    }

    # 2. Fallback: installed C4D executables with no AppData profile yet (avoids duplicate PLUGIN_ID)
    $progRoots = @()
    if ($ProgramSearchRoots -and $ProgramSearchRoots.Count -gt 0) {
        $progRoots = $ProgramSearchRoots
    } else {
        $drives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady }
        foreach ($drv in $drives) {
            foreach ($sub in @("Program Files", "Program Files (x86)")) {
                $p = Join-Path $drv.RootDirectory.FullName $sub
                if (Test-Path -LiteralPath $p) { $progRoots += $p }
            }
            $progRoots += $drv.RootDirectory.FullName
        }
    }

    foreach ($pr in $progRoots) {
        if (-not (Test-Path -LiteralPath $pr)) { continue }
        Get-ChildItem -LiteralPath $pr -Directory -Filter "Maxon Cinema 4D*" -ErrorAction SilentlyContinue | ForEach-Object {
            $exe = Join-Path $_.FullName "Cinema 4D.exe"
            if (-not (Test-Path -LiteralPath $exe)) { return }
            if ($_.Name -match '(R2[3-9]|20[2-9]\d)') {
                $verToken = $Matches[1].ToUpperInvariant()
                if ($coveredVersions.ContainsKey($verToken)) { return }
            }
            $pluginDir = Join-Path $_.FullName "plugins\ProjectSpecHelper"
            $key = $pluginDir.ToLowerInvariant()
            if ($seen.ContainsKey($key)) { return }
            $seen[$key] = $true

            $targetFile = Join-Path $pluginDir "ProjectSpecHelper.pyp"
            $installed = Test-Path -LiteralPath $targetFile
            $upToDate = if ($installed -and (Test-Path -LiteralPath $srcPyp)) {
                Test-FilesEqual -PathA $srcPyp -PathB $targetFile
            } else { $false }

            $results += [PSCustomObject]@{
                App = "C4D"
                Name = $_.Name + " (安装目录)"
                TargetDir = $pluginDir
                TargetFile = $targetFile
                Installed = $installed
                UpToDate = $upToDate
                NeedsAdmin = (-not (Test-DirectoryWritable -DirPath $pluginDir))
            }
        }
    }

    return @($results)
}
function Find-BlenderTargets {
    param(
        [string]$ToolRoot = $Script:ToolRoot,
        [string]$AppDataBlenderOverride,
        [string[]]$ProgramSearchRoots
    )
    $srcPy = Join-Path $ToolRoot "blender\project_spec_helper.py"
    $blenderAppData = if ($AppDataBlenderOverride) { $AppDataBlenderOverride } else { Join-Path $env:APPDATA "Blender Foundation\Blender" }

    $seen = @{}
    $coveredVersions = @{}
    $results = @()

    # 1. User AppData Blender profiles (2.80 ~ 4.x+)
    if ($blenderAppData -and (Test-Path -LiteralPath $blenderAppData)) {
        $dirs = Get-ChildItem -LiteralPath $blenderAppData -Directory -ErrorAction SilentlyContinue | Sort-Object Name
        foreach ($d in $dirs) {
            if ($d.Name -match '^(\d+\.\d+)$') {
                $verToken = $Matches[1]
                $coveredVersions[$verToken] = $true
                $addonDir = Join-Path $d.FullName "scripts\addons"
                $key = $addonDir.ToLowerInvariant()
                if ($seen.ContainsKey($key)) { continue }
                $seen[$key] = $true

                $targetFile = Join-Path $addonDir "project_spec_helper.py"
                $installed = Test-Path -LiteralPath $targetFile
                $upToDate = if ($installed -and (Test-Path -LiteralPath $srcPy)) {
                    Test-FilesEqual -PathA $srcPy -PathB $targetFile
                } else { $false }

                $results += [PSCustomObject]@{
                    App = "Blender"
                    Name = "Blender " + $verToken
                    TargetDir = $addonDir
                    TargetFile = $targetFile
                    Installed = $installed
                    UpToDate = $upToDate
                    NeedsAdmin = (-not (Test-DirectoryWritable -DirPath $addonDir))
                }
            }
        }
    }

    # 2. Fallback: installed Blender executables without AppData profile yet
    $progRoots = @()
    if ($ProgramSearchRoots -and $ProgramSearchRoots.Count -gt 0) {
        $progRoots = $ProgramSearchRoots
    } else {
        $drives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady }
        foreach ($drv in $drives) {
            foreach ($sub in @("Program Files\Blender Foundation", "Program Files (x86)\Blender Foundation", "Blender Foundation")) {
                $p = Join-Path $drv.RootDirectory.FullName $sub
                if (Test-Path -LiteralPath $p) { $progRoots += $p }
            }
        }
    }

    foreach ($pr in $progRoots) {
        if (-not (Test-Path -LiteralPath $pr)) { continue }
        Get-ChildItem -LiteralPath $pr -Directory -Filter "Blender*" -ErrorAction SilentlyContinue | ForEach-Object {
            $exe = Join-Path $_.FullName "blender.exe"
            if (-not (Test-Path -LiteralPath $exe)) { return }
            $verDir = Get-ChildItem -LiteralPath $_.FullName -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(\d+\.\d+)$' } | Select-Object -First 1
            if (-not $verDir) { return }
            if ($coveredVersions.ContainsKey($verDir.Name)) { return }

            $addonDir = Join-Path $verDir.FullName "scripts\addons"
            $key = $addonDir.ToLowerInvariant()
            if ($seen.ContainsKey($key)) { continue }
            $seen[$key] = $true

            $targetFile = Join-Path $addonDir "project_spec_helper.py"
            $installed = Test-Path -LiteralPath $targetFile
            $upToDate = if ($installed -and (Test-Path -LiteralPath $srcPy)) {
                Test-FilesEqual -PathA $srcPy -PathB $targetFile
            } else { $false }

            $results += [PSCustomObject]@{
                App = "Blender"
                Name = $_.Name + " (安装目录)"
                TargetDir = $addonDir
                TargetFile = $targetFile
                Installed = $installed
                UpToDate = $upToDate
                NeedsAdmin = (-not (Test-DirectoryWritable -DirPath $addonDir))
            }
        }
    }

    return @($results)
}

function Install-ProjectSpecPlugins {
    param(
        [string]$ToolRoot = $Script:ToolRoot,
        [array]$AeTargets,
        [array]$C4dTargets,
        [array]$BlenderTargets
    )
    if ($null -eq $AeTargets) { $AeTargets = Find-AfterEffectsTargets -ToolRoot $ToolRoot }
    if ($null -eq $C4dTargets) { $C4dTargets = Find-Cinema4DTargets -ToolRoot $ToolRoot }
    if ($null -eq $BlenderTargets) { $BlenderTargets = Find-BlenderTargets -ToolRoot $ToolRoot }

    $srcJsx = Join-Path $ToolRoot "ae\项目规范助手.jsx"
    $srcPyp = Join-Path $ToolRoot "c4d\ProjectSpecHelper.pyp"
    $srcBlender = Join-Path $ToolRoot "blender\project_spec_helper.py"
    $report = @()

    $batches = @(
        @{ App = "AE";      Src = $srcJsx;     Targets = @($AeTargets) },
        @{ App = "C4D";     Src = $srcPyp;     Targets = @($C4dTargets) },
        @{ App = "Blender"; Src = $srcBlender; Targets = @($BlenderTargets) }
    )
    foreach ($b in $batches) {
        foreach ($t in $b.Targets) {
            try {
                if (-not (Test-Path -LiteralPath $b.Src)) { throw "源文件不存在：$($b.Src)" }
                if (-not (Test-Path -LiteralPath $t.TargetDir)) {
                    New-Item -ItemType Directory -Path $t.TargetDir -Force | Out-Null
                }
                Copy-Item -LiteralPath $b.Src -Destination $t.TargetFile -Force
                $report += [PSCustomObject]@{ App = $b.App; Name = $t.Name; TargetFile = $t.TargetFile; Status = "ok"; Message = "已安装/更新" }
            } catch [System.UnauthorizedAccessException] {
                $report += [PSCustomObject]@{ App = $b.App; Name = $t.Name; TargetFile = $t.TargetFile; Status = "needs_admin"; Message = "需要管理员权限" }
            } catch {
                $msg = $_.Exception.Message
                $st = if ($msg -match 'Access.*denied|拒绝访问|Unauthorized') { "needs_admin" } else { "error" }
                $report += [PSCustomObject]@{ App = $b.App; Name = $t.Name; TargetFile = $t.TargetFile; Status = $st; Message = $msg }
            }
        }
    }

    return $report
}

function Invoke-OneClickDeploy {
    param(
        [string]$ToolRoot = $Script:ToolRoot,
        [switch]$SkipShortcut,
        [array]$AeTargets,
        [array]$C4dTargets,
        [array]$BlenderTargets
    )
    Save-ToolRootMarker -ToolRoot $ToolRoot
    $cfgState = Initialize-ToolConfig -ToolRoot $ToolRoot
    Initialize-ToolRules -ToolRoot $ToolRoot | Out-Null
    $pluginReport = Install-ProjectSpecPlugins -ToolRoot $ToolRoot -AeTargets $AeTargets -C4dTargets $C4dTargets -BlenderTargets $BlenderTargets
    $shortcutPath = ""
    if (-not $SkipShortcut) {
        $shortcutPath = New-ProjectSpecDesktopShortcut -ToolRoot $ToolRoot
    }
    return [PSCustomObject]@{
        ToolRoot = $ToolRoot
        MarkerPath = (Get-ToolRootMarkerPath)
        ConfigState = $cfgState
        Plugins = $pluginReport
        ShortcutPath = $shortcutPath
    }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Text)
    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Text, $enc)
}

function Read-Utf8Json {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $raw = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
    if (-not $raw) { return $null }
    $raw = $raw.TrimStart([char]0xFEFF)
    return ($raw | ConvertFrom-Json)
}

function Get-GlobalConfig {
    $cfg = Read-Utf8Json -Path $Script:GlobalConfigPath
    if (-not $cfg) {
        $cfg = [PSCustomObject]@{
            projectsRoot = "D:\Project\2026"
            defaultAuthor = ""
            lastProjectPath = ""
            defaultResolution = "1080p"
        }
        Save-GlobalConfig -Config $cfg
    }
    return $cfg
}

function Save-GlobalConfig {
    param($Config)
    $json = $Config | ConvertTo-Json -Depth 5
    Write-Utf8NoBom -Path $Script:GlobalConfigPath -Text $json
}
function Get-DefaultSpecRules {
    return [PSCustomObject]@{
        version = 2
        schemeName = "标准后期项目规范（默认）"
        formats = [PSCustomObject]@{
            dateFormat = "yyyyMMdd"
            seqDigits = 2
            versionPrefix = "V"
            versionDigits = 2
            minorSeparator = "_"
            minorDigits = 2
            finalTag = "VF"
            prefixMode = "smart_cn"
            cleanEmptySeparators = $true
        }
        project = [PSCustomObject]@{
            idPrefix = "P"
            idDigits = 3
            folderTemplate = "{ID}_{DATE}_{CLIENT}_{PROJECT}"
            categories = @()
            defaultProjectTypes = @("企业宣传片", "产品宣传片", "片头", "片尾", "三维动画", "发布会主视觉", "短视频")
            defaultResolutions = @("1080p", "4K", "1080x1920", "2K")
        }
        scanApps = @(
            [PSCustomObject]@{ kind = "PR"; label = "PR 工程"; dir = "02_PRO剪辑工程"; ext = ".prproj" },
            [PSCustomObject]@{ kind = "AE"; label = "AE 工程"; dir = "03_AE合成工程"; ext = ".aep" },
            [PSCustomObject]@{ kind = "CG"; label = "三维 (C4D+BL)"; dir = "04_CG三维工程"; ext = ".c4d"; exts = @(".c4d", ".blend") }
        )
        scanRoots = [PSCustomObject]@{
            PR = [PSCustomObject]@{ dir = "02_PRO剪辑工程"; ext = ".prproj" }
            AE = [PSCustomObject]@{ dir = "03_AE合成工程"; ext = ".aep" }
            CG = [PSCustomObject]@{ dir = "04_CG三维工程"; ext = ".c4d"; exts = @(".c4d", ".blend") }
            draftFolderName = "00_测试草稿"
            excludeDirs = @(
                "02_工程素材", "02_工程缓存", "03_工程备份", "03_AE模版", "04_工程缓存", "05_工程备份", "06_AE渲染输出",
                "02_模型资产_MODEL", "03_材质贴图_TEXTURE", "04_渲染序列_RENDER", "05_三维参考图_REF", "备份", "backup"
            )
        }
        folders = @(
            "01_RAW原始素材\01_CAM拍摄原片",
            "01_RAW原始素材\02_CLIENT客户提供素材",
            "01_RAW原始素材\03_AUDIO音频素材",
            "01_RAW原始素材\04_IMG图片素材",
            "02_PRO剪辑工程\01_主工程文件",
            "02_PRO剪辑工程\02_工程缓存",
            "02_PRO剪辑工程\03_工程备份",
            "03_AE合成工程\01_主工程文件",
            "03_AE合成工程\01_主工程文件\00_测试草稿",
            "03_AE合成工程\02_工程素材",
            "03_AE合成工程\03_AE模版",
            "03_AE合成工程\04_工程缓存",
            "03_AE合成工程\05_工程备份",
            "03_AE合成工程\06_AE渲染输出\01_测试小样",
            "03_AE合成工程\06_AE渲染输出\02_交付合成与剪辑",
            "04_CG三维工程\01_三维源工程",
            "04_CG三维工程\01_三维源工程\00_测试草稿",
            "04_CG三维工程\02_模型资产_MODEL",
            "04_CG三维工程\03_材质贴图_TEXTURE",
            "04_CG三维工程\04_渲染序列_RENDER",
            "04_CG三维工程\05_三维参考图_REF",
            "05_AI生成内容\01_AI图片_IMG",
            "05_AI生成内容\02_AI视频_CLIP",
            "05_AI生成内容\03_AI提示词文档_PROMPT",
            "05_AI生成内容\04_AI草稿版本_DRAFT",
            "06_EXPORT输出成片\01_DRAFT草稿版",
            "06_EXPORT输出成片\02_REVIEW审片版",
            "06_EXPORT输出成片\03_FINAL最终交付版",
            "06_EXPORT输出成片\04_POSTER封面截图",
            "07_ASSET包装资产\01_LOGO图形",
            "07_ASSET包装资产\02_LUT调色文件",
            "07_ASSET包装资产\03_动态图形素材",
            "08_DOC资料文档\01_脚本分镜方案",
            "08_DOC资料文档\02_客户修改记录",
            "08_DOC资料文档\03_交付清单",
            "08_DOC资料文档\04_合同授权文件"
        )
        namingRules = @(
            [PSCustomObject]@{ key = "AE_DRAFT"; label = "AE 过程小样"; dir = "03_AE合成工程\06_AE渲染输出\01_测试小样"; template = "{P}_{O}_{D}_{SEQ}_{R}"; defaultContent = "小样"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "AE_HANDOFF"; label = "AE 交付同事/剪辑"; dir = "03_AE合成工程\06_AE渲染输出\02_交付合成与剪辑"; template = "{P}_{O}_{D}_{SEQ}_{A}"; defaultContent = "合成片段"; defaultExt = ".mov"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "EXPORT_DRAFT"; label = "整片 · 草稿版"; dir = "06_EXPORT输出成片\01_DRAFT草稿版"; template = "{P}{_O}_{D}_{SEQ}_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "EXPORT_REVIEW"; label = "整片 · 审片版"; dir = "06_EXPORT输出成片\02_REVIEW审片版"; template = "{P}_{V}_{R}"; conflictTemplate = "{P}_{V}_{D}_{SEQ}_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "EXPORT_FINAL"; label = "整片 · 最终交付"; dir = "06_EXPORT输出成片\03_FINAL最终交付版"; template = "{P}_VF_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "PR_PROJ"; label = "PR 剪辑工程"; dir = "02_PRO剪辑工程\01_主工程文件"; template = "{P}{_O}_{V}_{D}_{A}"; defaultContent = ""; defaultExt = ".prproj"; showInDesktop = $true; targetApps = @("desktop") },
            [PSCustomObject]@{ key = "AE_PROJ"; label = "AE 合成工程"; dir = "03_AE合成工程\01_主工程文件"; template = "{P}_AE_{O}_{V}_{A}"; draftDir = "03_AE合成工程\01_主工程文件\00_测试草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "主合成"; defaultExt = ".aep"; showInDesktop = $true; targetApps = @("desktop", "ae_save") },
            [PSCustomObject]@{ key = "CG_PROJ"; label = "C4D 三维工程"; dir = "04_CG三维工程\01_三维源工程"; template = "{P}_CG_{O}_{V}_{A}"; draftDir = "04_CG三维工程\01_三维源工程\00_测试草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "主场景"; defaultExt = ".c4d"; showInDesktop = $true; targetApps = @("desktop", "c4d_save") },
            [PSCustomObject]@{ key = "CG_RENDER_DIR"; label = "C4D 渲染输出序列"; dir = "04_CG三维工程\04_渲染序列_RENDER\{D}_{O}_{SEQ}"; template = "{O}_{SEQ}_"; defaultContent = "场景渲染"; defaultExt = ""; showInDesktop = $false; targetApps = @("c4d_render") },
            [PSCustomObject]@{ key = "AI_IMG"; label = "AI 图片"; dir = "05_AI生成内容\01_AI图片_IMG"; template = "{P}_AI_IMG_{O}_{V}"; defaultContent = "参考图"; defaultExt = ".png"; showInDesktop = $true; targetApps = @("desktop") },
            [PSCustomObject]@{ key = "AI_CLIP"; label = "AI 视频"; dir = "05_AI生成内容\02_AI视频_CLIP"; template = "{P}_AI_CLIP_{O}_{V}"; defaultContent = "S01"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop") },
            [PSCustomObject]@{ key = "AI_PROMPT"; label = "AI 提示词"; dir = "05_AI生成内容\03_AI提示词文档_PROMPT"; template = "{P}_AI_PROMPT_{O}"; defaultContent = "S01"; defaultExt = ".docx"; showInDesktop = $true; targetApps = @("desktop") },
            [PSCustomObject]@{ key = "DOC_GENERAL"; label = "文档（修改记录等）"; dir = "08_DOC资料文档\02_客户修改记录"; template = "{P}_{O}_{D}"; defaultContent = "修改记录"; defaultExt = ".docx"; showInDesktop = $true; targetApps = @("desktop") }
        )
    }
}

function Get-BuiltinRulePresets {
    $p1 = Get-DefaultSpecRules

    $p2 = [PSCustomObject]@{
        version = 2
        schemeName = "短视频 / 自媒体轻量版"
        formats = [PSCustomObject]@{
            dateFormat = "yyMMdd"
            seqDigits = 2
            versionPrefix = "v"
            versionDigits = 2
            minorSeparator = "."
            minorDigits = 1
            finalTag = "FINAL"
            prefixMode = "project_only"
            cleanEmptySeparators = $true
        }
        project = [PSCustomObject]@{
            idPrefix = "V"
            idDigits = 3
            folderTemplate = "{DATE}_{CLIENT}_{PROJECT}"
            defaultProjectTypes = @("抖音口播", "产品种草", "Vlog", "横屏科普", "混剪")
            defaultResolutions = @("1080x1920", "1080p", "4K")
        }
        scanApps = @(
            [PSCustomObject]@{ kind = "PR"; label = "PR 剪辑"; dir = "02_工程文件"; ext = ".prproj" },
            [PSCustomObject]@{ kind = "AE"; label = "AE 包装"; dir = "02_工程文件"; ext = ".aep" },
            [PSCustomObject]@{ kind = "CG"; label = "三维 (C4D+BL)"; dir = "02_工程文件"; ext = ".c4d"; exts = @(".c4d", ".blend") }
        )
        scanRoots = [PSCustomObject]@{
            PR = [PSCustomObject]@{ dir = "02_工程文件"; ext = ".prproj" }
            AE = [PSCustomObject]@{ dir = "02_工程文件"; ext = ".aep" }
            CG = [PSCustomObject]@{ dir = "02_工程文件"; ext = ".c4d"; exts = @(".c4d", ".blend") }
            draftFolderName = "00_草稿"
            excludeDirs = @("03_输出成片", "备份", "backup")
        }
        folders = @(
            "01_原始素材\视频",
            "01_原始素材\音频配乐",
            "01_原始素材\图片贴纸",
            "02_工程文件",
            "02_工程文件\00_草稿",
            "03_输出成片\01_审片小样",
            "03_输出成片\02_最终成片"
        )
        namingRules = @(
            [PSCustomObject]@{ key = "AE_PROJ"; label = "AE 工程"; dir = "02_工程文件"; template = "{P}_{O}_{V}"; draftDir = "02_工程文件\00_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "包装"; defaultExt = ".aep"; showInDesktop = $true; targetApps = @("desktop", "ae_save") },
            [PSCustomObject]@{ key = "PR_PROJ"; label = "PR 工程"; dir = "02_工程文件"; template = "{P}_{O}_{V}_{D}"; defaultContent = "剪辑"; defaultExt = ".prproj"; showInDesktop = $true; targetApps = @("desktop") },
            [PSCustomObject]@{ key = "CG_PROJ"; label = "C4D 工程"; dir = "02_工程文件"; template = "{P}_{O}_{V}"; draftDir = "02_工程文件\00_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "三维"; defaultExt = ".c4d"; showInDesktop = $true; targetApps = @("desktop", "c4d_save") },
            [PSCustomObject]@{ key = "CG_RENDER_DIR"; label = "C4D 渲染序列"; dir = "03_输出成片\01_审片小样\{D}_{O}_{SEQ}"; template = "{O}_{SEQ}_"; defaultContent = "CG片段"; defaultExt = ""; showInDesktop = $false; targetApps = @("c4d_render") },
            [PSCustomObject]@{ key = "OUT_PREVIEW"; label = "审片小样"; dir = "03_输出成片\01_审片小样"; template = "{P}_{O}_{D}_{SEQ}"; defaultContent = "预览"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "OUT_LANDSCAPE"; label = "横屏成片(16:9)"; dir = "03_输出成片\02_最终成片"; template = "{P}_{O}_{V}_横屏_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "OUT_VERTICAL"; label = "竖屏成片(9:16)"; dir = "03_输出成片\02_最终成片"; template = "{P}_{O}_{V}_竖屏_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") }
        )
    }

    $p3 = [PSCustomObject]@{
        version = 2
        schemeName = "CG / 视效工作室版"
        formats = [PSCustomObject]@{
            dateFormat = "yyyy-MM-dd"
            seqDigits = 3
            versionPrefix = "v"
            versionDigits = 3
            minorSeparator = "_"
            minorDigits = 2
            finalTag = "Master"
            prefixMode = "client_project"
            cleanEmptySeparators = $true
        }
        project = [PSCustomObject]@{
            idPrefix = "PRJ"
            idDigits = 3
            folderTemplate = "{ID}_{CLIENT}_{PROJECT}"
            defaultProjectTypes = @("CG短片", "产品三维", "裸眼3D", "特效镜头")
            defaultResolutions = @("4K", "2K", "1080p")
        }
        scanApps = @(
            [PSCustomObject]@{ kind = "CG"; label = "三维 (C4D+BL)"; dir = "02_CG"; ext = ".c4d"; exts = @(".c4d", ".blend") },
            [PSCustomObject]@{ kind = "AE"; label = "AE 合成"; dir = "03_COMP"; ext = ".aep" },
            [PSCustomObject]@{ kind = "PR"; label = "PR 剪辑"; dir = "04_EDIT"; ext = ".prproj" }
        )
        scanRoots = [PSCustomObject]@{
            PR = [PSCustomObject]@{ dir = "04_EDIT"; ext = ".prproj" }
            AE = [PSCustomObject]@{ dir = "03_COMP"; ext = ".aep" }
            CG = [PSCustomObject]@{ dir = "02_CG"; ext = ".c4d"; exts = @(".c4d", ".blend") }
            draftFolderName = "_WIP"
            excludeDirs = @("02_RENDERS", "02_OUT", "_STILL", "MODELS", "TEXTURES", "备份", "backup")
        }
        folders = @(
            "01_ASSETS\MODELS",
            "01_ASSETS\TEXTURES",
            "02_CG\01_SCENES",
            "02_CG\01_SCENES\_WIP",
            "02_CG\02_RENDERS",
            "03_COMP\01_AEP",
            "03_COMP\01_AEP\_WIP",
            "03_COMP\02_OUT",
            "04_EDIT",
            "05_DELIVERY"
        )
        namingRules = @(
            [PSCustomObject]@{ key = "CG_PROJ"; label = "C4D 场景工程"; dir = "02_CG\01_SCENES"; template = "{P}_{O}_{V}_{A}"; draftDir = "02_CG\01_SCENES\_WIP"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "SH010"; contentLabel = "镜头号"; defaultExt = ".c4d"; showInDesktop = $true; targetApps = @("desktop", "c4d_save") },
            [PSCustomObject]@{ key = "CG_RENDER_EXR"; label = "动画序列 (3D Render)"; dir = "02_CG\02_RENDERS\{O}\{D}_{SEQ}"; template = "{P}_{O}_{SEQ}_"; defaultContent = "SH010"; defaultExt = ""; showInDesktop = $false; targetApps = @("c4d_render") },
            [PSCustomObject]@{ key = "CG_RENDER_STILL"; label = "单帧静帧测试"; dir = "02_CG\02_RENDERS\_STILL\{D}"; template = "{P}_{O}_{SEQ}_"; defaultContent = "Lookdev"; defaultExt = ""; showInDesktop = $false; targetApps = @("c4d_render") },
            [PSCustomObject]@{ key = "AE_PROJ"; label = "AE 合成工程"; dir = "03_COMP\01_AEP"; template = "{P}_{O}_comp_{V}_{A}"; draftDir = "03_COMP\01_AEP\_WIP"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "SH010"; contentLabel = "镜头号"; defaultExt = ".aep"; showInDesktop = $true; targetApps = @("desktop", "ae_save") },
            [PSCustomObject]@{ key = "AE_WIP"; label = "合成 WIP 试看"; dir = "03_COMP\02_OUT"; template = "{P}_{O}_{D}_{SEQ}_{R}"; defaultContent = "SH010"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "DELIVERY_MASTER"; label = "母版交付 (Master)"; dir = "05_DELIVERY"; template = "{P}_{O}_{V}_{R}"; defaultContent = "Full"; defaultExt = ".mov"; showInDesktop = $true; targetApps = @("desktop", "ae_output") }
        )
    }

    return @($p1, $p2, $p3)
}

function Get-AiRuleArchitectPrompt {
    param([string]$ToolRoot = $Script:ToolRoot)
    $skillPath = Join-Path $ToolRoot "skills\project-spec-architect\SKILL.md"
    $schemaPath = Join-Path $ToolRoot "skills\project-spec-architect\references\rules-schema.md"
    $presetsPath = Join-Path $ToolRoot "skills\project-spec-architect\references\industry-presets.md"
    $validatorPath = Join-Path $ToolRoot "skills\project-spec-architect\scripts\validate_rules.py"
    $rulesPath = Join-Path $ToolRoot "rules.json"
    $manualPath = Join-Path $ToolRoot "项目规范手册.md"

    $skillText = if (Test-Path -LiteralPath $skillPath) {
        [System.IO.File]::ReadAllText($skillPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
    } else { "" }
    $schemaText = if (Test-Path -LiteralPath $schemaPath) {
        [System.IO.File]::ReadAllText($schemaPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
    } else { "" }
    $presetsText = if (Test-Path -LiteralPath $presetsPath) {
        [System.IO.File]::ReadAllText($presetsPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
    } else { "" }

    return @"
请阅读并执行以下 ProjectSpecTool 规范架构师 Skill，先像同行搭档一样与我一起分析并定型一套贴合我个人/团队工作习惯的「项目文件夹结构 + 命名体系」；等我拍板确认后，再让 ProjectSpecTool 适配我的这套规范。

【当前工具目录】
ToolRoot: $ToolRoot
规范配置文件: $rulesPath
团队规范手册: $manualPath
行业参考与命名流派库: $presetsPath
校验脚本: python "$validatorPath" "$rulesPath"

【执行原则（两段式）】
1. 第一阶段（只谈习惯，一起分析利弊，不讲工具配置术语）：
   - 如果我提供了老项目文件夹或现有文档：只读扫描，分析现状与潜在摩擦，整理成完整多层目录树与真实文件名示例一起探讨定稿。
   - 如果我还没有规范：参考下方骨架与命名流派（仅作积木启发，不强行套用），从业务大类、软件流程、文件边界与找文件习惯一起分析取舍，反复微调直到我确认“以后就按这套规范来”。
2. 第二阶段（我确认后再适配工具）：
   - 同时生成/更新：$manualPath（给人看的项目规范手册）和 $rulesPath（给桌面端、AE、C4D、Blender 适配执行的规则文件）。
   - 运行校验脚本确保通过，并提醒我在桌面端点击「重新加载规范」。

---
$skillText

---
$presetsText

---
$schemaText
"@
}

function Get-SpecRulesPath {
    param([string]$ToolRoot = $Script:ToolRoot)
    return (Join-Path $ToolRoot "rules.json")
}

function Get-DefaultSpecRulesPath {
    param([string]$ToolRoot = $Script:ToolRoot)
    return (Join-Path $ToolRoot "rules.default.json")
}

function Get-ScanAppsSpec {
    param($Rules)
    if (-not $Rules) { $Rules = Get-SpecRules }
    if ($Rules.scanApps -and @($Rules.scanApps).Count -gt 0) {
        return @($Rules.scanApps)
    }
    $sr = $Rules.scanRoots
    $list = @()
    if ($sr) {
        if ($sr.PR) { $list += [PSCustomObject]@{ kind = "PR"; label = "PR 工程"; dir = [string]$sr.PR.dir; ext = [string]$sr.PR.ext } }
        if ($sr.AE) { $list += [PSCustomObject]@{ kind = "AE"; label = "AE 工程"; dir = [string]$sr.AE.dir; ext = [string]$sr.AE.ext } }
        if ($sr.CG) {
            $cgExts = if ($sr.CG.exts) { @($sr.CG.exts) } else { @([string]$sr.CG.ext, ".blend") | Select-Object -Unique }
            $cgLabel = if ($cgExts.Count -gt 1) { "三维 (C4D+BL)" } else { "C4D 工程" }
            $list += [PSCustomObject]@{ kind = "CG"; label = $cgLabel; dir = [string]$sr.CG.dir; ext = [string]$sr.CG.ext; exts = $cgExts }
        }
    }
    if ($list.Count -eq 0) { return @((Get-DefaultSpecRules).scanApps) }
    return $list
}

function Merge-SpecRulesWithDefaults {
    param($Loaded)
    $def = Get-DefaultSpecRules
    if (-not $Loaded) { return $def }
    if (-not $Loaded.schemeName) { $Loaded | Add-Member -NotePropertyName schemeName -NotePropertyValue $def.schemeName -Force }
    if (-not $Loaded.formats) {
        $Loaded | Add-Member -NotePropertyName formats -NotePropertyValue $def.formats -Force
    } else {
        foreach ($prop in @("dateFormat", "seqDigits", "versionPrefix", "versionDigits", "minorSeparator", "minorDigits", "finalTag", "prefixMode", "cleanEmptySeparators")) {
            if ($null -eq $Loaded.formats.$prop -or ($Loaded.formats.$prop -is [string] -and -not $Loaded.formats.$prop)) {
                $Loaded.formats | Add-Member -NotePropertyName $prop -NotePropertyValue $def.formats.$prop -Force
            }
        }
    }
    if (-not $Loaded.project) { $Loaded | Add-Member -NotePropertyName project -NotePropertyValue $def.project -Force }
    else {
        foreach ($prop in @("idPrefix", "idDigits", "folderTemplate", "categories", "defaultProjectTypes", "defaultResolutions")) {
            if ($null -eq $Loaded.project.$prop -or ($Loaded.project.$prop -is [string] -and -not $Loaded.project.$prop)) {
                $Loaded.project | Add-Member -NotePropertyName $prop -NotePropertyValue $def.project.$prop -Force
            }
        }
    }
    if (-not $Loaded.scanRoots) { $Loaded | Add-Member -NotePropertyName scanRoots -NotePropertyValue $def.scanRoots -Force }
    else {
        foreach ($prop in @("PR", "AE", "CG", "draftFolderName")) {
            if ($null -eq $Loaded.scanRoots.$prop) {
                $Loaded.scanRoots | Add-Member -NotePropertyName $prop -NotePropertyValue $def.scanRoots.$prop -Force
            }
        }
        if ($null -eq $Loaded.scanRoots.excludeDirs) {
            $Loaded.scanRoots | Add-Member -NotePropertyName excludeDirs -NotePropertyValue $def.scanRoots.excludeDirs -Force
        }
        if ($Loaded.scanRoots.CG -and $null -eq $Loaded.scanRoots.CG.exts) {
            $baseExt = if ($Loaded.scanRoots.CG.ext) { [string]$Loaded.scanRoots.CG.ext } else { ".c4d" }
            $mergedExts = @($baseExt, ".blend") | Select-Object -Unique
            $Loaded.scanRoots.CG | Add-Member -NotePropertyName exts -NotePropertyValue $mergedExts -Force
        }
    }
    if (-not $Loaded.scanApps -or @($Loaded.scanApps).Count -eq 0) {
        $Loaded | Add-Member -NotePropertyName scanApps -NotePropertyValue (Get-ScanAppsSpec -Rules $Loaded) -Force
    } else {
        foreach ($sa in @($Loaded.scanApps)) {
            if ($sa.kind -eq "CG" -and $null -eq $sa.exts) {
                $baseExt = if ($sa.ext) { [string]$sa.ext } else { ".c4d" }
                $cgExts = if ($Loaded.scanRoots.CG -and $Loaded.scanRoots.CG.exts) { @($Loaded.scanRoots.CG.exts) } else { @($baseExt, ".blend") | Select-Object -Unique }
                $sa | Add-Member -NotePropertyName exts -NotePropertyValue $cgExts -Force
            }
        }
    }
    if (-not $Loaded.folders -or @($Loaded.folders).Count -eq 0) {
        $Loaded | Add-Member -NotePropertyName folders -NotePropertyValue $def.folders -Force
    }
    if (-not $Loaded.namingRules -or @($Loaded.namingRules).Count -eq 0) {
        $Loaded | Add-Member -NotePropertyName namingRules -NotePropertyValue $def.namingRules -Force
    } else {
        foreach ($nr in @($Loaded.namingRules)) {
            if (-not $nr.targetApps -or @($nr.targetApps).Count -eq 0) {
                $apps = @()
                if ($nr.showInDesktop -ne $false) { $apps += "desktop" }
                if ($nr.key -in @("AE_DRAFT", "AE_HANDOFF", "EXPORT_DRAFT", "EXPORT_REVIEW", "EXPORT_FINAL")) { $apps += "ae_output" }
                elseif ($nr.key -eq "AE_PROJ") { $apps += "ae_save" }
                elseif ($nr.key -eq "CG_PROJ") { $apps += "c4d_save" }
                elseif ($nr.key -eq "BL_PROJ") { $apps += "blender_save" }
                elseif ($nr.key -eq "CG_RENDER_DIR") { $apps += "c4d_render" }
                elseif ($nr.key -eq "BL_RENDER_DIR") { $apps += "blender_render" }
                $nr | Add-Member -NotePropertyName targetApps -NotePropertyValue $apps -Force
            }
        }
    }
    return $Loaded
}

function Get-SpecRules {
    param([string]$ToolRoot = $Script:ToolRoot)
    $rulesPath = Get-SpecRulesPath -ToolRoot $ToolRoot
    $loaded = Read-Utf8Json -Path $rulesPath
    if (-not $loaded) {
        $loaded = Read-Utf8Json -Path (Get-DefaultSpecRulesPath -ToolRoot $ToolRoot)
    }
    return (Merge-SpecRulesWithDefaults -Loaded $loaded)
}

function Save-SpecRules {
    param($RulesObj, [string]$ToolRoot = $Script:ToolRoot)
    $merged = Merge-SpecRulesWithDefaults -Loaded $RulesObj
    # Keep scanRoots synced for legacy readers
    foreach ($sa in @($merged.scanApps)) {
        if ($sa.kind -in @("PR", "AE", "CG")) {
            $srObj = [PSCustomObject]@{ dir = $sa.dir; ext = $sa.ext }
            if ($sa.exts -and @($sa.exts).Count -gt 0) {
                $srObj | Add-Member -NotePropertyName exts -NotePropertyValue @($sa.exts) -Force
            }
            $merged.scanRoots | Add-Member -NotePropertyName $sa.kind -NotePropertyValue $srObj -Force
        }
    }
    $json = $merged | ConvertTo-Json -Depth 8
    Write-Utf8NoBom -Path (Get-SpecRulesPath -ToolRoot $ToolRoot) -Text $json
}

function Initialize-ToolRules {
    param([string]$ToolRoot = $Script:ToolRoot)
    $rulesPath = Get-SpecRulesPath -ToolRoot $ToolRoot
    if (Test-Path -LiteralPath $rulesPath) { return "exists" }
    $defPath = Get-DefaultSpecRulesPath -ToolRoot $ToolRoot
    if (Test-Path -LiteralPath $defPath) {
        $raw = [System.IO.File]::ReadAllText($defPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
        Write-Utf8NoBom -Path $rulesPath -Text $raw
    } else {
        Save-SpecRules -RulesObj (Get-DefaultSpecRules) -ToolRoot $ToolRoot
    }
    return "created"
}

function Reset-SpecRules {
    param([string]$ToolRoot = $Script:ToolRoot)
    $defPath = Get-DefaultSpecRulesPath -ToolRoot $ToolRoot
    $rulesPath = Get-SpecRulesPath -ToolRoot $ToolRoot
    if (Test-Path -LiteralPath $defPath) {
        $raw = [System.IO.File]::ReadAllText($defPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
        Write-Utf8NoBom -Path $rulesPath -Text $raw
        return (Get-SpecRules -ToolRoot $ToolRoot)
    }
    $def = Get-DefaultSpecRules
    Save-SpecRules -RulesObj $def -ToolRoot $ToolRoot
    return $def
}

function Get-NamingRule {
    param($Rules, [string]$RuleKey)
    if (-not $Rules) { $Rules = Get-SpecRules }
    foreach ($r in @($Rules.namingRules)) {
        if ($r.key -eq $RuleKey) { return $r }
    }
    foreach ($r in @((Get-DefaultSpecRules).namingRules)) {
        if ($r.key -eq $RuleKey) { return $r }
    }
    return $null
}

function Format-SpecDate {
    param($Formats)
    $fmt = if ($Formats -and $Formats.dateFormat) { [string]$Formats.dateFormat } else { "yyyyMMdd" }
    try {
        return (Get-Date -Format $fmt)
    } catch {
        return (Get-Date -Format "yyyyMMdd")
    }
}

function Format-SpecVersion {
    param(
        [int]$Major = 1,
        [int]$Minor = 0,
        [string]$Mode = "major",
        $Formats = $null
    )
    $vp = if ($Formats -and $Formats.versionPrefix) { [string]$Formats.versionPrefix } else { "V" }
    $vd = if ($Formats -and $Formats.versionDigits -and [int]$Formats.versionDigits -gt 0) { [int]$Formats.versionDigits } else { 2 }
    $ms = if ($Formats -and $Formats.minorSeparator) { [string]$Formats.minorSeparator } else { "_" }
    $md = if ($Formats -and $Formats.minorDigits -and [int]$Formats.minorDigits -gt 0) { [int]$Formats.minorDigits } else { 2 }
    $majStr = $vp + $Major.ToString("D$vd")
    if ($Mode -eq "minor") {
        return ($majStr + $ms + $Minor.ToString("D$md"))
    }
    return $majStr
}

function Expand-SpecTemplate {
    param(
        [string]$Template,
        [hashtable]$Vars,
        [bool]$CleanEmptySeparators = $true
    )
    if (-not $Template) { return "" }
    $endsWithSep = ($Template -match '[_-]$')
    $out = $Template
    foreach ($optKey in @("O", "CLIENT", "ID", "PROJECT")) {
        $optVal = if ($Vars.ContainsKey($optKey) -and $Vars[$optKey]) { [string]$Vars[$optKey] } else { "" }
        $out = $out.Replace("{_${optKey}}", $(if ($optVal) { "_$optVal" } else { "" }))
    }
    foreach ($k in $Vars.Keys) {
        if ($k -like "_*") { continue }
        $v = if ($null -ne $Vars[$k]) { [string]$Vars[$k] } else { "" }
        $out = $out.Replace("{$k}", $v)
    }
    if ($CleanEmptySeparators) {
        $out = $out -replace '_{2,}', '_' -replace '-{2,}', '-' -replace '[_-]{2,}', '_'
        $out = $out -replace '^[_-]+', ''
        if (-not $endsWithSep) {
            $out = $out -replace '[_-]+$', ''
        }
    }
    return $out
}

function Get-DefaultFilePrefix {
    param([string]$ClientName, [string]$ProjectName, [string]$PrefixMode = "")
    if (-not $PrefixMode) {
        try { $PrefixMode = [string](Get-SpecRules).formats.prefixMode } catch {}
    }
    $c = ($ClientName -replace '\s+', '').Trim()
    $p = ($ProjectName -replace '\s+', '').Trim()
    if (-not $c -and -not $p) { return "" }
    if ($PrefixMode -eq "project_only") { return $(if ($p) { $p } else { $c }) }
    if ($PrefixMode -eq "client_only") { return $(if ($c) { $c } else { $p }) }
    if ($PrefixMode -eq "client_project") { return "$c$p" }
    $cShort = if ($c.Length -ge 4) { $c.Substring(0, 2) } else { $c }
    $pShort = $p
    if ($pShort.StartsWith("企业") -and $pShort.Length -gt 2) {
        $pShort = $pShort.Substring(2)
    }
    return "$cShort$pShort"
}

function Get-NextProjectNumber {
    param([string]$ProjectsRoot)
    $rules = Get-SpecRules
    $idPrefix = if ($rules.project.idPrefix) { [string]$rules.project.idPrefix } else { "P" }
    $idDigits = if ($rules.project.idDigits -and [int]$rules.project.idDigits -gt 0) { [int]$rules.project.idDigits } else { 3 }
    $escPrefix = [regex]::Escape($idPrefix)
    $maxNum = 0
    if (Test-Path -LiteralPath $ProjectsRoot) {
        $dirs = Get-ChildItem -LiteralPath $ProjectsRoot -Directory -Depth 1 -ErrorAction SilentlyContinue
        foreach ($d in $dirs) {
            if ($d.Name -match "^${escPrefix}(\d+)[_-]") {
                $num = [int]$Matches[1]
                if ($num -gt $maxNum) { $maxNum = $num }
            }
        }
    }
    $next = $maxNum + 1
    return ($idPrefix + $next.ToString("D$idDigits"))
}

function Get-ProjectFoldersSpec {
    $rules = Get-SpecRules
    return @($rules.folders | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ -ne "" })
}

function New-ReadmeContent {
    param(
        [string]$ProjectId,
        [string]$ClientName,
        [string]$ProjectName,
        [string]$Author,
        [string]$FilePrefix
    )
    $rules = Get-SpecRules
    $fmt = $rules.formats
    $cleanSep = if ($fmt) { ($fmt.cleanEmptySeparators -ne $false) } else { $true }
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $v2 = Format-SpecVersion -Major 2 -Minor 0 -Mode "major" -Formats $fmt
    $vf = if ($fmt -and $fmt.finalTag) { [string]$fmt.finalTag } else { "VF" }
    $todayStr = Format-SpecDate -Formats $fmt
    $sd = if ($fmt -and $fmt.seqDigits) { [int]$fmt.seqDigits } else { 2 }
    $seq1 = (1).ToString("D$sd")

    $examplePrefix = if ($FilePrefix) { $FilePrefix } else { "示例片" }
    $authorName = if ($Author) { $Author } else { "制作人" }
    $ruleLines = New-Object System.Text.StringBuilder
    foreach ($nr in @($rules.namingRules)) {
        $exO = if ($nr.defaultContent) { [string]$nr.defaultContent } else { "模块" }
        $exVars = @{ P = $examplePrefix; O = $exO; V = $v1; D = $todayStr; A = $authorName; R = "1080p"; SEQ = $seq1 }
        $exDir = Expand-SpecTemplate -Template ([string]$nr.dir) -Vars $exVars -CleanEmptySeparators $cleanSep
        $exName = Expand-SpecTemplate -Template ([string]$nr.template) -Vars $exVars -CleanEmptySeparators $cleanSep
        [void]$ruleLines.AppendLine("$($nr.label)：$($nr.template)$($nr.defaultExt)  （存于 $exDir）")
        [void]$ruleLines.AppendLine("  例：${exName}$($nr.defaultExt)")
    }
    $folderLines = New-Object System.Text.StringBuilder
    foreach ($fd in @($rules.folders)) {
        [void]$folderLines.AppendLine("  - $fd")
    }
    $draftDirName = if ($rules.scanRoots.draftFolderName) { [string]$rules.scanRoots.draftFolderName } else { "00_测试草稿" }
    $idLine = if ($ProjectId) { "项目编号：$ProjectId`r`n" } else { "" }
    return @"
项目归档与规范说明（README）
================================
规范方案：$($rules.schemeName)
${idLine}客户：$ClientName
项目名称：$ProjectName
文件名前缀：$examplePrefix
负责人：$Author
交付日期：
版本体系：$v1 / $v2 ... ｜ 终版：$vf

【归档自检清单】（交付归档前逐项核对）
□ 原始素材与工程依赖（贴图 / 模型 / 字体 / 音频）已完整归位
□ 主工程文件已按规范保存最新正式/终版（$vf）
□ 交付成片、客户修改记录与交付清单已留存
□ 临时草稿（$draftDirName）、渲染缓存等大体积临时文件已按需清理

【项目目录结构】
$($folderLines.ToString().TrimEnd())

【当前命名规范速查】
项目根文件夹：$($rules.project.folderTemplate)
$($ruleLines.ToString().TrimEnd())
"@
}

function New-SpecManualMarkdown {
    param([string]$ToolRoot = $Script:ToolRoot)
    $rules = Get-SpecRules -ToolRoot $ToolRoot
    $fmt = $rules.formats
    $cleanSep = if ($fmt) { ($fmt.cleanEmptySeparators -ne $false) } else { $true }
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $v1Min = Format-SpecVersion -Major 1 -Minor 1 -Mode "minor" -Formats $fmt
    $vf = if ($fmt -and $fmt.finalTag) { [string]$fmt.finalTag } else { "VF" }
    $today = Format-SpecDate -Formats $fmt
    $sd = if ($fmt -and $fmt.seqDigits) { [int]$fmt.seqDigits } else { 2 }
    $seq1 = (1).ToString("D$sd")

    $folderBlock = (@($rules.folders) | ForEach-Object { "├── $_" }) -join "`r`n"
    $rows = New-Object System.Text.StringBuilder
    foreach ($nr in @($rules.namingRules)) {
        $oVal = if ($nr.defaultContent) { [string]$nr.defaultContent } else { "主内容" }
        $vars = @{ P = "示例项目"; O = $oVal; V = $v1; D = $today; A = "张三"; R = "1080p"; SEQ = $seq1 }
        $dOut = Expand-SpecTemplate -Template ([string]$nr.dir) -Vars $vars -CleanEmptySeparators $cleanSep
        $fOut = (Expand-SpecTemplate -Template ([string]$nr.template) -Vars $vars -CleanEmptySeparators $cleanSep) + ([string]$nr.defaultExt)
        [void]$rows.AppendLine("| $($nr.label) | ``$dOut`` | ``$fOut`` |")
    }
    $draftName = if ($rules.scanRoots.draftFolderName) { [string]$rules.scanRoots.draftFolderName } else { "00_测试草稿" }
    $cats = if ($rules.project -and $rules.project.categories) { @($rules.project.categories | Where-Object { $_ }) } else { @() }
    $catLine = if ($cats.Count -gt 0) { "- **项目大类分组**：$($cats -join ' / ')`r`n" } else { "" }
    $bt = [char]96
    $fence = "$bt$bt$bt"
    return @"
# 项目文件夹与文件命名规范手册

> 当前方案：**$($rules.schemeName)**  
> 本文档由 **ProjectSpecTool** 自动同步自 ${bt}rules.json${bt}，供团队成员日常建项、归档与交接对照使用。

---

## 一、项目根文件夹与目录结构

${catLine}- **根目录命名**：${bt}$($rules.project.folderTemplate)${bt}
- **日期与序号格式**：${bt}$($fmt.dateFormat)${bt} / $sd 位流水号（示例：${bt}$today${bt} / ${bt}$seq1${bt}）
- **版本号体系**：正式版 ${bt}$v1${bt} · 小版本 ${bt}$v1Min${bt} · 终版 ${bt}$vf${bt}
- **测试草稿目录**：${bt}$draftName${bt}

${fence}text
项目根目录/
$folderBlock
${fence}

---

## 二、各类文件命名规则与示例

| 用途 / 软件 | 存放目录 | 文件名示例 |
|---|---|---|
$($rows.ToString().TrimEnd())
"@
}

function New-StandardProject {
    param(
        [string]$ProjectsRoot,
        [string]$ProjectId,
        [string]$StartDate,
        [string]$ClientName,
        [string]$ProjectName,
        [string]$FilePrefix,
        [string]$Author,
        [string]$Category = ""
    )
    $rules = Get-SpecRules
    $folderTpl = if ($rules.project.folderTemplate) { [string]$rules.project.folderTemplate } else { "{ID}_{DATE}_{CLIENT}_{PROJECT}" }
    if (-not $ProjectsRoot) { throw "ProjectsRoot 不能为空" }
    if (($folderTpl -match '\{ID\}') -and -not $ProjectId) { throw "项目编号不能为空" }
    if (($folderTpl -match '\{CLIENT\}') -and -not $ClientName) { throw "客户名称不能为空" }
    if (($folderTpl -match '\{PROJECT\}') -and -not $ProjectName) { throw "项目名称不能为空" }
    if (-not $StartDate) { $StartDate = Format-SpecDate -Formats $rules.formats }
    if (-not $FilePrefix) { $FilePrefix = Get-DefaultFilePrefix -ClientName $ClientName -ProjectName $ProjectName -PrefixMode $rules.formats.prefixMode }
    if (-not $ClientName -and -not $ProjectName) { throw "客户名称或项目类型至少填写一项" }

    $cleanSep = ($rules.formats.cleanEmptySeparators -ne $false)
    $folderName = Expand-SpecTemplate -Template $folderTpl -Vars @{ ID = $ProjectId; DATE = $StartDate; CLIENT = $ClientName; PROJECT = $ProjectName } -CleanEmptySeparators $cleanSep
    $baseRoot = if ($Category) { Join-Path $ProjectsRoot ($Category.Trim()) } else { $ProjectsRoot }
    $projectPath = Join-Path $baseRoot $folderName

    if (-not (Test-Path -LiteralPath $baseRoot)) {
        New-Item -ItemType Directory -Path $baseRoot -Force | Out-Null
    }
    if (Test-Path -LiteralPath $projectPath) {
        throw "项目目录已存在：$projectPath"
    }

    New-Item -ItemType Directory -Path $projectPath -Force | Out-Null
    foreach ($rel in (Get-ProjectFoldersSpec)) {
        $full = Join-Path $projectPath $rel
        New-Item -ItemType Directory -Path $full -Force | Out-Null
    }

    $readmePath = Join-Path $projectPath "README项目说明.txt"
    $readmeText = New-ReadmeContent -ProjectId $ProjectId -ClientName $ClientName -ProjectName $ProjectName -Author $Author -FilePrefix $FilePrefix
    Write-Utf8NoBom -Path $readmePath -Text $readmeText

    $meta = [PSCustomObject]@{
        projectId = $ProjectId
        startDate = $StartDate
        clientName = $ClientName
        projectName = $ProjectName
        filePrefix = $FilePrefix
        defaultAuthor = $Author
    }
    $metaPath = Join-Path $projectPath ".project_spec.json"
    Write-Utf8NoBom -Path $metaPath -Text ($meta | ConvertTo-Json -Depth 5)

    $cfg = Get-GlobalConfig
    $cfg.lastProjectPath = $projectPath
    if ($Author) { $cfg.defaultAuthor = $Author }
    Save-GlobalConfig -Config $cfg

    return $projectPath
}

function Link-ExistingProject {
    param(
        [string]$ProjectPath,
        [string]$FilePrefix,
        [string]$Author
    )
    if (-not (Test-Path -LiteralPath $ProjectPath)) {
        throw "目录不存在：$ProjectPath"
    }
    $dirName = Split-Path -Leaf $ProjectPath
    $projectId = ""
    $startDate = (Get-Date -Format "yyyyMMdd")
    $clientName = ""
    $projectName = $dirName

    if ($dirName -match '^(P\d+)_(\d{6,8})_([^_]+)_(.+)$') {
        $projectId = $Matches[1]
        $startDate = $Matches[2]
        $clientName = $Matches[3]
        $projectName = $Matches[4]
    } elseif ($dirName -match '^(\d{6,8})_([^_]+)_(.+)$') {
        $startDate = $Matches[1]
        $clientName = $Matches[2]
        $projectName = $Matches[3]
    } elseif ($dirName -match '^(\d{6,8})_(.+)$') {
        $startDate = $Matches[1]
        $projectName = $Matches[2]
    }
    if (-not $FilePrefix) {
        $FilePrefix = Get-DefaultFilePrefix -ClientName $clientName -ProjectName $projectName
    }

    $meta = [PSCustomObject]@{
        projectId = $projectId
        startDate = $startDate
        clientName = $clientName
        projectName = $projectName
        filePrefix = $FilePrefix
        defaultAuthor = $Author
    }
    $metaPath = Join-Path $ProjectPath ".project_spec.json"
    Write-Utf8NoBom -Path $metaPath -Text ($meta | ConvertTo-Json -Depth 5)

    $cfg = Get-GlobalConfig
    $cfg.lastProjectPath = $ProjectPath
    if ($Author) { $cfg.defaultAuthor = $Author }
    Save-GlobalConfig -Config $cfg

    return $metaPath
}

function Get-ManagedProjects {
    param([string]$ProjectsRoot)
    $result = @()
    if (-not (Test-Path -LiteralPath $ProjectsRoot)) { return $result }

    $rules = Get-SpecRules
    $idPrefix = if ($rules.project.idPrefix) { [regex]::Escape([string]$rules.project.idPrefix) } else { "P" }
    $idPat = "^(?:${idPrefix}|P)\d+[_-]"

    $dirs = Get-ChildItem -LiteralPath $ProjectsRoot -Directory -Depth 1 -ErrorAction SilentlyContinue | Sort-Object Name -Descending
    foreach ($d in $dirs) {
        $metaPath = Join-Path $d.FullName ".project_spec.json"
        if ((Test-Path -LiteralPath $metaPath) -or ($d.Name -match $idPat)) {
            $meta = Read-Utf8Json -Path $metaPath
            $prefix = if ($meta -and $meta.filePrefix) { $meta.filePrefix } else {
                if ($d.Name -match '^P\d+_\d+_([^_]+)_(.+)$') {
                    Get-DefaultFilePrefix -ClientName $Matches[1] -ProjectName $Matches[2]
                } else { $d.Name }
            }
            $result += [PSCustomObject]@{
                Name = $d.Name
                Path = $d.FullName
                FilePrefix = $prefix
                HasMeta = [bool](Test-Path -LiteralPath $metaPath)
                Meta = $meta
            }
        }
    }
    return $result
}

function Get-NextDateSeq {
    param(
        [string]$TargetDir,
        [string]$PrefixPattern,
        [string]$DateStr,
        [int]$SeqDigits = 2
    )
    if ($SeqDigits -lt 1) { $SeqDigits = 2 }
    $escDate = [regex]::Escape($DateStr)
    $maxSeq = 0
    if (Test-Path -LiteralPath $TargetDir) {
        $items = Get-ChildItem -LiteralPath $TargetDir -ErrorAction SilentlyContinue
        foreach ($it in $items) {
            $base = [System.IO.Path]::GetFileNameWithoutExtension($it.Name)
            if ($base -match "^${escDate}[_-].*[_-](\d{2,4})$") {
                $n = [int]$Matches[1]
                if ($n -gt $maxSeq) { $maxSeq = $n }
            } elseif ($base -match "${escDate}[_-](\d{2,4})(?:[_-]|$)") {
                $n = [int]$Matches[1]
                if ($n -gt $maxSeq) { $maxSeq = $n }
            } elseif ($base -match "(?:^|[_-])(\d{$SeqDigits,4})[_-]?$") {
                $n = [int]$Matches[1]
                if ($n -gt $maxSeq) { $maxSeq = $n }
            }
        }
    }
    return (($maxSeq + 1).ToString("D$SeqDigits"))
}

function Get-NextVersionTag {
    param(
        [string]$TargetDir,
        [string]$PrefixMatch,
        [string]$Mode,
        $Formats = $null
    )
    if (-not $Formats) { $Formats = (Get-SpecRules).formats }
    $vp = if ($Formats -and $Formats.versionPrefix) { [regex]::Escape([string]$Formats.versionPrefix) } else { "V" }
    $ms = if ($Formats -and $Formats.minorSeparator) { [regex]::Escape([string]$Formats.minorSeparator) } else { "_" }
    $pat = "(?:^|[_-])${vp}(\d{1,4})(?:${ms}(\d{1,3}))?(?:[_.-]|$)"
    $maxMajor = 0
    $maxMinor = 0
    if (Test-Path -LiteralPath $TargetDir) {
        $files = Get-ChildItem -LiteralPath $TargetDir -File -ErrorAction SilentlyContinue
        foreach ($f in $files) {
            if ($PrefixMatch -and -not $f.Name.StartsWith($PrefixMatch)) { continue }
            if ($f.Name -match $pat) {
                $maj = [int]$Matches[1]
                $min = if ($Matches[2]) { [int]$Matches[2] } else { 0 }
                if ($maj -gt $maxMajor) {
                    $maxMajor = $maj
                    $maxMinor = $min
                } elseif ($maj -eq $maxMajor -and $min -gt $maxMinor) {
                    $maxMinor = $min
                }
            }
        }
    }
    if ($maxMajor -eq 0) {
        return (Format-SpecVersion -Major 1 -Minor 1 -Mode $Mode -Formats $Formats)
    }
    if ($Mode -eq "minor") {
        return (Format-SpecVersion -Major $maxMajor -Minor ($maxMinor + 1) -Mode "minor" -Formats $Formats)
    }
    return (Format-SpecVersion -Major ($maxMajor + 1) -Minor 0 -Mode "major" -Formats $Formats)
}

function Build-StandardTarget {
    param(
        [string]$ProjectPath,
        [string]$RuleKey,
        [string]$FilePrefix,
        [string]$ContentName,
        [string]$VersionTag,
        [string]$Author,
        [string]$Resolution,
        [string]$OrigExt,
        $Rules = $null
    )
    if (-not $Rules) { $Rules = Get-SpecRules }
    $rule = Get-NamingRule -Rules $Rules -RuleKey $RuleKey
    if (-not $rule) { throw "未知规则类型: $RuleKey" }

    $fmt = $Rules.formats
    $dateStr = Format-SpecDate -Formats $fmt
    $seqDigits = if ($fmt -and $fmt.seqDigits) { [int]$fmt.seqDigits } else { 2 }
    $cleanSep = if ($fmt) { ($fmt.cleanEmptySeparators -ne $false) } else { $true }
    $safePrefix = if ($FilePrefix) { $FilePrefix.Trim() } else { "项目" }
    $safeName = ($ContentName -replace '[\\/:*?"<>|]', '_').Trim()
    if (-not $safeName -and $rule.defaultContent) { $safeName = [string]$rule.defaultContent }
    $safeAuthor = if ($Author) { ($Author -replace '[\\/:*?"<>|]', '_').Trim() } else { "未署名" }
    $safeRes = if ($Resolution) { $Resolution.Trim() } else { "1080p" }
    $defaultV = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $ver = if ($VersionTag) { $VersionTag.Trim() } else { $defaultV }
    if ($RuleKey -eq "EXPORT_FINAL" -and $ver -eq "VF" -and $fmt -and $fmt.finalTag) { $ver = [string]$fmt.finalTag }
    $ext = if ($OrigExt) { $OrigExt } elseif ($rule.defaultExt) { [string]$rule.defaultExt } else { "" }

    $vars = @{ P = $safePrefix; O = $safeName; V = $ver; D = $dateStr; A = $safeAuthor; R = $safeRes; SEQ = ((1).ToString("D$seqDigits")) }
    $dirTpl = ([string]$rule.dir).Replace('/', '\').TrimStart('\')
    $fileTpl = [string]$rule.template

    if ($dirTpl -match '\{SEQ\}') {
        $segs = $dirTpl -split '\\'
        $beforeSeq = @()
        foreach ($s in $segs) {
            if ($s -match '\{SEQ\}') { break }
            $beforeSeq += (Expand-SpecTemplate -Template $s -Vars $vars -CleanEmptySeparators $cleanSep)
        }
        $scanParent = if ($beforeSeq.Count -gt 0) { Join-Path $ProjectPath ($beforeSeq -join '\') } else { $ProjectPath }
        $vars["SEQ"] = Get-NextDateSeq -TargetDir $scanParent -DateStr $dateStr -SeqDigits $seqDigits
        $relDir = Expand-SpecTemplate -Template $dirTpl -Vars $vars -CleanEmptySeparators $cleanSep
        $dir = Join-Path $ProjectPath $relDir
    } else {
        $relDir = Expand-SpecTemplate -Template $dirTpl -Vars $vars -CleanEmptySeparators $cleanSep
        $dir = Join-Path $ProjectPath $relDir
        if ($fileTpl -match '\{SEQ\}') {
            $vars["SEQ"] = Get-NextDateSeq -TargetDir $dir -DateStr $dateStr -SeqDigits $seqDigits
        }
    }

    $fileBase = Expand-SpecTemplate -Template $fileTpl -Vars $vars -CleanEmptySeparators $cleanSep
    $file = "${fileBase}${ext}"

    return [PSCustomObject]@{
        TargetDir = $dir
        FileName = $file
        FullPath = (Join-Path $dir $file)
    }
}

function Get-RelativeProjectPath {
    param([string]$ProjectPath, [string]$FilePath)
    $root = [System.IO.Path]::GetFullPath($ProjectPath).TrimEnd('\', '/')
    $full = [System.IO.Path]::GetFullPath($FilePath)
    if ($full.StartsWith($root + "\", [System.StringComparison]::OrdinalIgnoreCase)) {
        return $full.Substring($root.Length + 1)
    }
    return $full
}

function Get-ProjectNotes {
    param([string]$ProjectPath)
    $notesPath = Join-Path $ProjectPath ".project_notes.json"
    $data = Read-Utf8Json -Path $notesPath
    $items = @()
    if ($data -and $data.items) {
        $items = @($data.items)
    }
    return [PSCustomObject]@{
        version = 1
        items = $items
    }
}

function Save-ProjectNotes {
    param([string]$ProjectPath, $NotesObj)
    $notesPath = Join-Path $ProjectPath ".project_notes.json"
    $itemsArr = @()
    if ($NotesObj -and $NotesObj.items) {
        $itemsArr = @($NotesObj.items)
    }
    $payload = [PSCustomObject]@{
        version = 1
        items = $itemsArr
    }
    # Force JSON array formatting even for 0 or 1 item in PowerShell 5.1
    if ($itemsArr.Count -eq 0) {
        $json = "{`n  `"version`": 1,`n  `"items`": []`n}"
    } elseif ($itemsArr.Count -eq 1) {
        $one = $itemsArr[0] | ConvertTo-Json -Depth 4
        $json = "{`n  `"version`": 1,`n  `"items`": [`n$one`n  ]`n}"
    } else {
        $json = $payload | ConvertTo-Json -Depth 5
    }
    Write-Utf8NoBom -Path $notesPath -Text $json

    # Sync human-readable memo file for colleagues
    $memoPath = Join-Path $ProjectPath "工程备忘.txt"
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine("项目重点工程与版本备忘（由《项目规范助手》自动同步）")
    [void]$sb.AppendLine("================================================")
    $ordered = $itemsArr | Sort-Object @{ Expression = { if ($_.star -eq "main") { 0 } elseif ($_.star -eq "key") { 1 } elseif ($_.star -eq "test") { 3 } else { 2 } } }, @{ Expression = { $_.updatedAt }; Descending = $true }
    foreach ($it in $ordered) {
        $tag = if ($it.star -eq "main") { "[★主工程]" } elseif ($it.star -eq "key") { "[☆重点]" } elseif ($it.star -eq "test") { "[测试]" } else { "[备注]" }
        $fileName = Split-Path -Leaf $it.relPath
        $rawNote = ([string]$it.note) -replace "`r`n", "`n" -replace "`r", "`n"
        $noteLines = @($rawNote -split "`n" | Where-Object { $_.Trim() -ne "" })
        if ($noteLines.Count -le 1) {
            $noteTxt = if ($noteLines.Count -eq 1) { " —— $($noteLines[0].TrimEnd())" } else { "" }
            [void]$sb.AppendLine("$tag [$($it.kind)] $fileName$noteTxt")
        } else {
            [void]$sb.AppendLine("$tag [$($it.kind)] $fileName")
            foreach ($ln in $noteLines) {
                [void]$sb.AppendLine("   $($ln.TrimEnd())")
            }
        }
        [void]$sb.AppendLine("   路径: $($it.relPath)  (更新: $($it.updatedAt))")
    }
    if ($itemsArr.Count -eq 0) {
        [void]$sb.AppendLine("（暂无重点工程标注或备注）")
    }
    Write-Utf8NoBom -Path $memoPath -Text $sb.ToString()
}

function Set-ProjectFileNote {
    param(
        [string]$ProjectPath,
        [string]$RelPath,
        [string]$Kind,
        [string]$Star,
        [string]$Note
    )
    $normRel = ($RelPath -replace '/', '\').TrimStart('\')
    $notes = Get-ProjectNotes -ProjectPath $ProjectPath
    $newItems = New-Object System.Collections.ArrayList
    foreach ($it in @($notes.items)) {
        $itRel = ($it.relPath -replace '/', '\').TrimStart('\')
        if (-not $itRel.Equals($normRel, [System.StringComparison]::OrdinalIgnoreCase)) {
            [void]$newItems.Add($it)
        }
    }
    $cleanStar = if ($Star -in @("main", "key", "test")) { $Star } else { "" }
    $cleanNote = if ($Note) { $Note.Trim() } else { "" }
    if ($cleanStar -or $cleanNote) {
        [void]$newItems.Add([PSCustomObject]@{
            relPath = $normRel
            kind = $Kind
            star = $cleanStar
            note = $cleanNote
            updatedAt = (Get-Date -Format "yyyy-MM-dd HH:mm")
        })
    }
    $notes.items = @($newItems.ToArray())
    Save-ProjectNotes -ProjectPath $ProjectPath -NotesObj $notes
}

function Get-FilteredFilesRecursive {
    param(
        [string]$BaseDir,
        [string[]]$ActiveExts,
        [string[]]$ExcludeDirNames
    )
    $out = New-Object System.Collections.Generic.List[System.IO.FileInfo]
    if (-not (Test-Path -LiteralPath $BaseDir)) { return $out }
    $exclSet = @{}
    foreach ($dn in @($ExcludeDirNames)) {
        if ($dn) { $exclSet[([string]$dn).Trim().ToLowerInvariant()] = $true }
    }
    $stack = New-Object System.Collections.Generic.Stack[string]
    $stack.Push($BaseDir)
    while ($stack.Count -gt 0) {
        $cur = $stack.Pop()
        $entries = Get-ChildItem -LiteralPath $cur -Force -ErrorAction SilentlyContinue
        foreach ($ent in $entries) {
            if ($ent.PSIsContainer) {
                $nameLow = $ent.Name.ToLowerInvariant()
                if ($exclSet.ContainsKey($nameLow)) { continue }
                if ($ent.FullName -match '\\xuanyun\\备份(\\|$)') { continue }
                $stack.Push($ent.FullName)
            } else {
                $ext = $ent.Extension
                if (($ActiveExts | Where-Object { $_.Equals($ext, [System.StringComparison]::OrdinalIgnoreCase) }).Count -gt 0) {
                    [void]$out.Add($ent)
                }
            }
        }
    }
    return $out
}

function Get-ProjectEngineeringFiles {
    param(
        [string]$ProjectPath,
        [string]$KindFilter = "ALL",
        [bool]$StarredOnly = $false
    )
    if (-not (Test-Path -LiteralPath $ProjectPath)) { return @() }
    $notes = Get-ProjectNotes -ProjectPath $ProjectPath
    $noteMap = @{}
    foreach ($it in @($notes.items)) {
        $k = (($it.relPath -replace '/', '\').TrimStart('\')).ToLowerInvariant()
        $noteMap[$k] = $it
    }

    $rules = Get-SpecRules
    $draftName = if ($rules.scanRoots.draftFolderName) { [string]$rules.scanRoots.draftFolderName } else { "00_测试草稿" }
    $globalExcludes = @(
        "Adobe Premiere Pro Auto-Save",
        "Adobe Premiere Pro Audio Previews",
        "Adobe After Effects 自动保存",
        "Adobe After Effects Auto-Save",
        "备份",
        "backup"
    )
    if ($rules.scanRoots.excludeDirs) {
        $globalExcludes += @($rules.scanRoots.excludeDirs | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ -ne "" })
    }

    $scanRoots = @()
    foreach ($sa in (Get-ScanAppsSpec -Rules $rules)) {
        $exts = if ($sa.exts -and @($sa.exts).Count -gt 0) {
            @($sa.exts | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ -ne "" })
        } elseif ($sa.ext) {
            @([string]$sa.ext)
        } else {
            @()
        }
        $appExcludes = @($globalExcludes)
        if ($sa.excludeDirs) {
            $appExcludes += @($sa.excludeDirs | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ -ne "" })
        }
        if ($sa.dir -and $exts.Count -gt 0) {
            $scanRoots += @{ Dir = (Join-Path $ProjectPath ([string]$sa.dir)); KindGroup = [string]$sa.kind; Exts = $exts; ExcludeDirs = $appExcludes }
        }
    }

    $rows = @()
    foreach ($sr in $scanRoots) {
        $isExtFilter = ($KindFilter -like "EXT:*")
        $matchGroup = ($KindFilter -eq "ALL") -or ($KindFilter -eq $sr.KindGroup) -or ($sr.KindGroup -eq "CG" -and $KindFilter -in @("C4D", "BLENDER")) -or $isExtFilter
        if (-not $matchGroup) { continue }
        if (-not (Test-Path -LiteralPath $sr.Dir)) { continue }

        $activeExts = $sr.Exts
        if ($sr.KindGroup -eq "CG") {
            if ($KindFilter -eq "C4D") { $activeExts = @(".c4d") }
            elseif ($KindFilter -eq "BLENDER") { $activeExts = @(".blend") }
        }
        if ($isExtFilter) {
            $wantExt = $KindFilter.Substring(4)
            $activeExts = @($sr.Exts | Where-Object { $_.Equals($wantExt, [System.StringComparison]::OrdinalIgnoreCase) })
            if ($activeExts.Count -eq 0) { continue }
        }
        $files = Get-FilteredFilesRecursive -BaseDir $sr.Dir -ActiveExts $activeExts -ExcludeDirNames $sr.ExcludeDirs
        foreach ($f in $files) {
            $rel = Get-RelativeProjectPath -ProjectPath $ProjectPath -FilePath $f.FullName
            $key = $rel.ToLowerInvariant()
            $meta = if ($noteMap.ContainsKey($key)) { $noteMap[$key] } else { $null }
            $star = if ($meta) { [string]$meta.star } else { "" }
            $note = if ($meta) { [string]$meta.note } else { "" }
            $isDraft = ($draftName -and $rel -match [regex]::Escape($draftName))
            if ($StarredOnly -and -not $star) { continue }
            $starLabel = if ($star -eq "main") { "★ 主工程" } elseif ($star -eq "key") { "☆ 重点" } elseif ($star -eq "test" -or $isDraft) { "测试" } else { "" }
            $sortRank = if ($star -eq "main") { 0 } elseif ($star -eq "key") { 1 } elseif ($star -eq "test" -or $isDraft) { 3 } else { 2 }
            $notePreview = (($note -replace '[\r\n]+', '  ').Trim())
            $rowKind = if ($sr.KindGroup -eq "CG") {
                if ($f.Extension.Equals(".blend", [System.StringComparison]::OrdinalIgnoreCase)) { "BL" } else { "C4D" }
            } elseif ($sr.KindGroup -eq "BLENDER") {
                "BL"
            } else { $sr.KindGroup }
            $rows += [PSCustomObject]@{
                Star = $star
                StarLabel = $starLabel
                SortRank = $sortRank
                Kind = $rowKind
                FileName = $f.Name
                Note = $note
                NotePreview = $notePreview
                Modified = $f.LastWriteTime.ToString("yyyy-MM-dd HH:mm")
                LastWriteTime = $f.LastWriteTime
                RelPath = $rel
                FullPath = $f.FullName
            }
        }
    }
    return @($rows | Sort-Object SortRank, @{ Expression = { $_.LastWriteTime }; Descending = $true })
}
