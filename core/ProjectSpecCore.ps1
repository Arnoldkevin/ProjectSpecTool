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

function Get-DefaultProjectsRootPath {
    if (Test-Path -LiteralPath "D:\") {
        return "D:\Project\2026"
    }
    try {
        $otherDrive = [System.IO.DriveInfo]::GetDrives() | Where-Object {
            $_.DriveType -eq 'Fixed' -and $_.IsReady -and $_.Name -ne "C:\"
        } | Select-Object -First 1
        if ($otherDrive) {
            return (Join-Path $otherDrive.RootDirectory.FullName "Project\2026")
        }
    } catch {}
    $docs = [Environment]::GetFolderPath("MyDocuments")
    if ($docs) { return (Join-Path $docs "ProjectSpecProjects") }
    return "C:\Project\2026"
}

function Initialize-ToolConfig {
    param([string]$ToolRoot = $Script:ToolRoot)
    $cfgPath = Join-Path $ToolRoot "config.json"
    if (Test-Path -LiteralPath $cfgPath) {
        return "exists"
    }
    $fallbackRoot = Get-DefaultProjectsRootPath
    $examplePath = Join-Path $ToolRoot "config.example.json"
    if (Test-Path -LiteralPath $examplePath) {
        $cfgObj = Read-Utf8Json -Path $examplePath
        if ($cfgObj) {
            $rootDrive = if ($cfgObj.projectsRoot) { [System.IO.Path]::GetPathRoot([string]$cfgObj.projectsRoot) } else { "" }
            if (-not $cfgObj.projectsRoot -or ($rootDrive -and -not (Test-Path -LiteralPath $rootDrive))) {
                $cfgObj.projectsRoot = $fallbackRoot
            }
            Write-Utf8NoBom -Path $cfgPath -Text ($cfgObj | ConvertTo-Json -Depth 5)
            return "created"
        }
    }
    $defaultCfg = [PSCustomObject]@{
        projectsRoot = $fallbackRoot
        defaultAuthor = ""
        lastProjectPath = ""
        defaultResolution = "1080p"
    }
    Write-Utf8NoBom -Path $cfgPath -Text ($defaultCfg | ConvertTo-Json -Depth 5)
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
            projectsRoot = (Get-DefaultProjectsRootPath)
            defaultAuthor = ""
            lastProjectPath = ""
            defaultResolution = "1080p"
            enableAuthor = $true
            enableProjectId = $null
            customProjectTypes = @()
            customProjectTypesByCategory = [PSCustomObject]@{}
        }
        Save-GlobalConfig -Config $cfg
    }
    if ($null -eq $cfg.PSObject.Properties["enableAuthor"]) {
        $cfg | Add-Member -NotePropertyName enableAuthor -NotePropertyValue $true -Force
    }
    if ($null -eq $cfg.PSObject.Properties["enableProjectId"]) {
        $cfg | Add-Member -NotePropertyName enableProjectId -NotePropertyValue $null -Force
    }
    if ($null -eq $cfg.PSObject.Properties["customProjectTypes"]) {
        $cfg | Add-Member -NotePropertyName customProjectTypes -NotePropertyValue @() -Force
    }
    if ($null -eq $cfg.PSObject.Properties["customProjectTypesByCategory"]) {
        $cfg | Add-Member -NotePropertyName customProjectTypesByCategory -NotePropertyValue ([PSCustomObject]@{}) -Force
    }
    return $cfg
}

# 作品类型清单：分组（大类）各存一份，避免"商单合作"里出现"口播测评"这种串味。
# 存储放在 config.json 的 customProjectTypesByCategory，形如：
#   { "商单合作": ["TVC", "企业宣传片"], "自媒体日常": ["口播测评", "Vlog日常"] }
# 老版本只有一份全局 customProjectTypes，仍作为"所有分组共用的兜底"继续生效。
function Get-CustomCategoryTypes {
    param([string]$Category = "", $Config = $null)
    if (-not $Config) { $Config = Get-GlobalConfig }
    $cat = if ($null -ne $Category) { ([string]$Category).Trim() } else { "" }
    if (-not $cat) { return $null }
    if (-not $Config.PSObject.Properties["customProjectTypesByCategory"]) { return $null }
    $map = $Config.customProjectTypesByCategory
    if (-not $map) { return $null }
    $prop = $map.PSObject.Properties[$cat]
    if (-not $prop -or $null -eq $prop.Value) { return $null }
    $items = @($prop.Value | Where-Object { $_ -and ([string]$_).Trim() })
    if ($items.Count -eq 0) { return $null }
    return $items
}

function Set-CustomCategoryTypes {
    param([string]$Category = "", [array]$Items = @(), $Config = $null)
    if (-not $Config) { $Config = Get-GlobalConfig }
    $cat = if ($null -ne $Category) { ([string]$Category).Trim() } else { "" }
    if (-not $cat) { return $Config }
    if (-not $Config.PSObject.Properties["customProjectTypesByCategory"]) {
        $Config | Add-Member -NotePropertyName customProjectTypesByCategory -NotePropertyValue ([PSCustomObject]@{}) -Force
    }
    $clean = @($Items | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
    $Config.customProjectTypesByCategory | Add-Member -NotePropertyName $cat -NotePropertyValue $clean -Force
    return $Config
}

# 取值优先级：该分组的自定义 → 该分组在 rules.json 里的预设 → 全局自定义（旧版）→ 规范整体预设 → 内置兜底
function Get-EffectiveProjectTypes {
    param($Rules = $null, $Config = $null, [string]$Category = "")
    if (-not $Config) { $Config = Get-GlobalConfig }
    $cat = if ($null -ne $Category) { ([string]$Category).Trim() } else { "" }

    $perCat = Get-CustomCategoryTypes -Category $cat -Config $Config
    if ($perCat) { return $perCat }

    if (-not $Rules) { $Rules = Get-SpecRules }
    if ($cat -and $Rules.project -and $Rules.project.defaultProjectTypesByCategory) {
        $prop = $Rules.project.defaultProjectTypesByCategory.PSObject.Properties[$cat]
        if ($prop -and $prop.Value) {
            $items = @($prop.Value | Where-Object { $_ -and ([string]$_).Trim() })
            if ($items.Count -gt 0) { return $items }
        }
    }

    if ($Config.customProjectTypes -and @($Config.customProjectTypes).Count -gt 0) {
        return @($Config.customProjectTypes | Where-Object { $_ -and ([string]$_).Trim() })
    }
    if ($Rules.project -and $Rules.project.defaultProjectTypes) {
        return @($Rules.project.defaultProjectTypes | Where-Object { $_ -and ([string]$_).Trim() })
    }
    return @("企业宣传片", "产品宣传片", "口播测评", "短片", "三维动画")
}

function Get-EffectiveProjectFolderTemplate {
    param(
        [string]$BaseTemplate,
        [bool]$EnableId = $false,
        [bool]$AllowClient = $true
    )
    $tpl = if ($BaseTemplate) { $BaseTemplate } else { "{DATE}{_CLIENT}_{PROJECT}" }
    if (-not $AllowClient) {
        $tpl = $tpl -replace '\{_?CLIENT\}', ''
    }
    $hasId = ($tpl -match '\{_?ID\}')
    if ($EnableId -and -not $hasId) {
        $tpl = "{ID}_$tpl"
    } elseif (-not $EnableId -and $hasId) {
        $tpl = $tpl -replace '\{_?ID\}', ''
    }
    $tpl = $tpl -replace '_{2,}', '_'
    $tpl = $tpl.Trim('_').Trim('-')
    if (-not $tpl) { $tpl = "{PROJECT}" }
    return $tpl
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
        schemeName = "多软件三维与后期综合版（商业 / 个人）"
        formats = [PSCustomObject]@{
            dateFormat = "yyMMdd"
            seqDigits = 2
            versionPrefix = "V"
            versionDigits = 2
            minorSeparator = "_"
            minorDigits = 2
            finalTag = "VF"
            prefixMode = "project_only"
            cleanEmptySeparators = $true
        }
        project = [PSCustomObject]@{
            idPrefix = "P"
            idDigits = 3
            categories = @("商业项目", "个人项目")
            folderTemplate = "{DATE}{_CLIENT}_{PROJECT}"
            defaultProjectTypes = @("产品三维片", "宣传片", "视觉包装", "材质练习", "个人作品")
            defaultProjectTypesByCategory = [PSCustomObject]@{
                "商业项目" = @("产品三维片", "宣传片", "视觉包装", "品牌发布视频", "发布会主视觉")
                "个人项目" = @("材质练习", "个人作品", "概念短片", "技术测试")
            }
            defaultResolutions = @("1080p", "4K", "1080x1920", "2K")
        }
        scanApps = @(
            [PSCustomObject]@{ kind = "C4D"; label = "C4D 工程"; dir = "02_工程\01_C4D"; ext = ".c4d" },
            [PSCustomObject]@{ kind = "AE"; label = "AE 合成"; dir = "02_工程\02_AE"; ext = ".aep" },
            [PSCustomObject]@{ kind = "PR"; label = "PR 剪辑"; dir = "02_工程\03_PR"; ext = ".prproj" },
            [PSCustomObject]@{ kind = "BLENDER"; label = "Blender 工程"; dir = "02_工程\05_Blender与辅助"; ext = ".blend" }
        )
        scanRoots = [PSCustomObject]@{
            C4D = [PSCustomObject]@{ dir = "02_工程\01_C4D"; ext = ".c4d" }
            AE = [PSCustomObject]@{ dir = "02_工程\02_AE"; ext = ".aep" }
            PR = [PSCustomObject]@{ dir = "02_工程\03_PR"; ext = ".prproj" }
            BLENDER = [PSCustomObject]@{ dir = "02_工程\05_Blender与辅助"; ext = ".blend" }
            draftFolderName = "00_草稿"
            excludeDirs = @("01_参考", "03_素材", "04_渲染", "05_输出", "06_交付", "00_草稿", "backup", "Auto-Save", "Adobe Premiere Pro Auto-Save", "Adobe After Effects Auto-Save")
        }
        folders = @(
            "01_参考\01_图片",
            "01_参考\02_视频",
            "01_参考\03_文档",
            "02_工程\01_C4D",
            "02_工程\01_C4D\00_草稿",
            "02_工程\02_AE",
            "02_工程\02_AE\00_草稿",
            "02_工程\03_PR",
            "02_工程\04_PS",
            "02_工程\05_Blender与辅助",
            "02_工程\05_Blender与辅助\00_草稿",
            "03_素材\01_模型",
            "03_素材\02_贴图与HDR",
            "03_素材\03_AI生成",
            "03_素材\04_音频",
            "03_素材\05_平面与字体",
            "04_渲染\01_三维序列",
            "04_渲染\02_AE中间层",
            "05_输出\01_小样",
            "05_输出\02_审片",
            "05_输出\03_成片",
            "06_交付"
        )
        namingRules = @(
            [PSCustomObject]@{ key = "CG_PROJ"; label = "C4D 三维工程"; dir = "02_工程\01_C4D"; template = "{P}_{O}_{V}"; draftDir = "02_工程\01_C4D\00_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "主场景"; defaultExt = ".c4d"; showInDesktop = $true; targetApps = @("desktop", "c4d_save") },
            [PSCustomObject]@{ key = "BL_PROJ"; label = "Blender 三维工程"; dir = "02_工程\05_Blender与辅助"; template = "{P}_{O}_{V}"; draftDir = "02_工程\05_Blender与辅助\00_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "主场景"; defaultExt = ".blend"; showInDesktop = $true; targetApps = @("desktop", "blender_save") },
            [PSCustomObject]@{ key = "CG_RENDER_SEQ"; label = "三维序列输出 (C4D/BL)"; dir = "04_渲染\01_三维序列\{O}_{V}"; template = "{P}_{O}_{V}_"; defaultContent = "镜头01"; defaultExt = ""; showInDesktop = $false; targetApps = @("c4d_render", "blender_render") },
            [PSCustomObject]@{ key = "AE_PROJ"; label = "AE 合成工程"; dir = "02_工程\02_AE"; template = "{P}_{O}_{V}"; draftDir = "02_工程\02_AE\00_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "主合成"; defaultExt = ".aep"; showInDesktop = $true; targetApps = @("desktop", "ae_save") },
            [PSCustomObject]@{ key = "PR_PROJ"; label = "PR 剪辑工程"; dir = "02_工程\03_PR"; template = "{P}_{O}_{V}"; defaultContent = "剪辑"; defaultExt = ".prproj"; showInDesktop = $true; targetApps = @("desktop") },
            [PSCustomObject]@{ key = "AE_PASS"; label = "AE 给剪辑中间层"; dir = "04_渲染\02_AE中间层"; template = "{P}_{O}_{V}"; defaultContent = "合成层"; defaultExt = ".mov"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "OUT_PREVIEW"; label = "输出 · 过程小样"; dir = "05_输出\01_小样"; template = "{P}_{O}_{D}_{SEQ}"; defaultContent = "小样"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "OUT_REVIEW"; label = "输出 · 审片版"; dir = "05_输出\02_审片"; template = "{P}_审片_{V}_{R}"; conflictTemplate = "{P}_审片_{V}_{D}_{SEQ}_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "EXPORT_FINAL"; label = "输出 · 最终成片"; dir = "05_输出\03_成片"; template = "{P}_{O}_VF_{R}"; defaultContent = "16x9"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "DELIVERY_PKG"; label = "交付打包归档"; dir = "06_交付"; template = "{P}_{O}_{D}"; defaultContent = "交付成片"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop") }
        )
    }

    $p3 = [PSCustomObject]@{
        version = 2
        schemeName = "轻剪辑快节奏版（自媒体日常 / 商单）"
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
            categories = @("自媒体日常", "商单合作", "个人练习")
            folderTemplate = "{DATE}{_CLIENT}_{PROJECT}"
            defaultProjectTypes = @("口播测评", "产品种草", "Vlog日常", "科普讲解", "电商带货")
            defaultProjectTypesByCategory = [PSCustomObject]@{
                "自媒体日常" = @("口播测评", "产品种草", "Vlog日常", "科普讲解", "电商带货")
                "商单合作" = @("品牌宣传片", "产品TVC", "种草合作", "活动记录", "探店")
                "个人练习" = @("剪辑练习", "调色练习", "混剪", "仿拍", "概念短片")
            }
            defaultResolutions = @("4K", "1080x1920", "1080p")
        }
        scanApps = @(
            [PSCustomObject]@{ kind = "PR"; label = "PR 剪辑工程"; dir = "05_剪辑与包装工程\01_PR剪辑工程"; ext = ".prproj" },
            [PSCustomObject]@{ kind = "AE"; label = "AE 花字动效"; dir = "05_剪辑与包装工程\02_AE花字与局部动效"; ext = ".aep" }
        )
        scanRoots = [PSCustomObject]@{
            PR = [PSCustomObject]@{ dir = "05_剪辑与包装工程\01_PR剪辑工程"; ext = ".prproj" }
            AE = [PSCustomObject]@{ dir = "05_剪辑与包装工程\02_AE花字与局部动效"; ext = ".aep" }
            draftFolderName = "00_草稿"
            excludeDirs = @("02_原始视频素材", "07_导出与成片", "00_草稿", "备份", "backup")
        }
        folders = @(
            "01_文案与脚本",
            "02_原始视频素材\01_A机主机位",
            "02_原始视频素材\02_B机特写",
            "02_原始视频素材\03_手机与录屏",
            "03_音频素材",
            "04_图片与封面素材",
            "05_剪辑与包装工程\00_草稿",
            "05_剪辑与包装工程\01_PR剪辑工程",
            "05_剪辑与包装工程\02_AE花字与局部动效",
            "06_修改意见截图",
            "07_导出与成片\01_审片小样",
            "07_导出与成片\02_最终成片"
        )
        namingRules = @(
            [PSCustomObject]@{ key = "PR_PROJ"; label = "PR 剪辑工程"; dir = "05_剪辑与包装工程\01_PR剪辑工程"; template = "{P}_{O}_{V}_{A}"; defaultContent = "剪辑"; defaultExt = ".prproj"; showInDesktop = $true; targetApps = @("desktop") },
            [PSCustomObject]@{ key = "AE_PROJ"; label = "AE 花字与动效"; dir = "05_剪辑与包装工程\02_AE花字与局部动效"; template = "{P}_{O}_{V}"; draftDir = "05_剪辑与包装工程\00_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "包装"; defaultExt = ".aep"; showInDesktop = $true; targetApps = @("desktop", "ae_save") },
            [PSCustomObject]@{ key = "OUT_REVIEW"; label = "审片小样"; dir = "07_导出与成片\01_审片小样"; template = "{P}_{O}_{D}_{SEQ}"; defaultContent = "审片"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "OUT_LANDSCAPE"; label = "横屏成片(16:9)"; dir = "07_导出与成片\02_最终成片"; template = "{P}_横屏_{V}_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "OUT_VERTICAL"; label = "竖屏成片(9:16)"; dir = "07_导出与成片\02_最终成片"; template = "{P}_竖屏_{V}_{R}"; defaultContent = ""; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "COVER_ART"; label = "封面图归档"; dir = "04_图片与封面素材"; template = "{P}_{O}_{V}"; defaultContent = "封面"; defaultExt = ".png"; showInDesktop = $true; targetApps = @("desktop") }
        )
    }

    $p4 = [PSCustomObject]@{
        version = 2
        schemeName = "三维动效工作室版（强隔离贴图与缓存）"
        formats = [PSCustomObject]@{
            dateFormat = "yyMMdd"
            seqDigits = 2
            versionPrefix = "v"
            versionDigits = 2
            minorSeparator = "_"
            minorDigits = 2
            finalTag = "Master"
            prefixMode = "client_project"
            cleanEmptySeparators = $true
        }
        project = [PSCustomObject]@{
            idPrefix = "CG"
            idDigits = 3
            categories = @("商业项目", "个人项目")
            folderTemplate = "{DATE}{_CLIENT}_{PROJECT}"
            defaultProjectTypes = @("新品三维广告", "产品视觉", "裸眼3D", "技术测试")
            defaultProjectTypesByCategory = [PSCustomObject]@{
                "商业项目" = @("新品三维广告", "产品视觉", "裸眼3D", "品牌视觉包装")
                "个人项目" = @("技术测试", "材质研究", "概念短片", "个人作品")
            }
            defaultResolutions = @("4K", "2K", "1080p")
        }
        scanApps = @(
            [PSCustomObject]@{ kind = "CG"; label = "三维 (C4D+BL)"; dir = "03_三维与合成工程\01_三维工程"; ext = ".c4d"; exts = @(".c4d", ".blend") },
            [PSCustomObject]@{ kind = "AE"; label = "AE 合成"; dir = "03_三维与合成工程\02_AE合成工程"; ext = ".aep" },
            [PSCustomObject]@{ kind = "PR"; label = "PR 剪辑"; dir = "03_三维与合成工程\03_PR剪辑工程"; ext = ".prproj" }
        )
        scanRoots = [PSCustomObject]@{
            PR = [PSCustomObject]@{ dir = "03_三维与合成工程\03_PR剪辑工程"; ext = ".prproj" }
            AE = [PSCustomObject]@{ dir = "03_三维与合成工程\02_AE合成工程"; ext = ".aep" }
            CG = [PSCustomObject]@{ dir = "03_三维与合成工程\01_三维工程"; ext = ".c4d"; exts = @(".c4d", ".blend") }
            draftFolderName = "_草稿"
            excludeDirs = @("02_贴图库", "04_模拟与渲染缓存", "04_中间渲染输出", "05_最终交付", "_草稿", "backup")
        }
        folders = @(
            "00_需求与分镜\01_情绪板",
            "00_需求与分镜\02_分镜脚本",
            "00_需求与分镜\03_客户需求与修改记录",
            "01_外部素材\01_音频与配音",
            "01_外部素材\02_实拍与参考视频",
            "01_外部素材\03_平面Logo与矢量",
            "01_外部素材\04_CAD与外部模型",
            "02_贴图库",
            "03_三维与合成工程\01_三维工程",
            "03_三维与合成工程\01_三维工程\_草稿",
            "03_三维与合成工程\02_AE合成工程",
            "03_三维与合成工程\02_AE合成工程\_草稿",
            "03_三维与合成工程\03_PR剪辑工程",
            "03_三维与合成工程\04_模拟与渲染缓存",
            "04_中间渲染输出\01_三维预览与序列",
            "04_中间渲染输出\02_AE输出中间层",
            "05_最终交付\01_高清母版_ProRes",
            "05_最终交付\02_网络与审片压缩版_MP4"
        )
        namingRules = @(
            [PSCustomObject]@{ key = "CG_PROJ"; label = "三维场景工程"; dir = "03_三维与合成工程\01_三维工程"; template = "{P}_{O}_{V}"; draftDir = "03_三维与合成工程\01_三维工程\_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "镜头01_动画"; contentLabel = "镜头/工序"; defaultExt = ".c4d"; showInDesktop = $true; targetApps = @("desktop", "c4d_save") },
            [PSCustomObject]@{ key = "CG_RENDER_SEQ"; label = "三维序列输出"; dir = "04_中间渲染输出\01_三维预览与序列\{O}_{V}"; template = "{P}_{O}_{V}_"; defaultContent = "镜头01"; defaultExt = ""; showInDesktop = $false; targetApps = @("c4d_render") },
            [PSCustomObject]@{ key = "CG_RENDER_STILL"; label = "灯光测试静帧"; dir = "04_中间渲染输出\01_三维预览与序列\静帧_{D}"; template = "{P}_{O}_{SEQ}_"; defaultContent = "灯光测试"; defaultExt = ""; showInDesktop = $false; targetApps = @("c4d_render") },
            [PSCustomObject]@{ key = "AE_PROJ"; label = "AE 合成工程"; dir = "03_三维与合成工程\02_AE合成工程"; template = "{P}_{O}_合成_{V}_{A}"; draftDir = "03_三维与合成工程\02_AE合成工程\_草稿"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "总合成"; contentLabel = "镜头/合成"; defaultExt = ".aep"; showInDesktop = $true; targetApps = @("desktop", "ae_save") },
            [PSCustomObject]@{ key = "AE_INTERMEDIATE"; label = "AE 输出中间层"; dir = "04_中间渲染输出\02_AE输出中间层"; template = "{P}_{O}_{V}"; defaultContent = "镜头合成"; defaultExt = ".mov"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "DELIVERY_PRORES"; label = "最终母版 (ProRes)"; dir = "05_最终交付\01_高清母版_ProRes"; template = "{D}_{P}_母版_{V}"; defaultContent = ""; defaultExt = ".mov"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "DELIVERY_MP4"; label = "审片与网络压缩版"; dir = "05_最终交付\02_网络与审片压缩版_MP4"; template = "{D}_{P}_{O}_{V}_{R}"; defaultContent = "审片"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") }
        )
    }

    $p5 = [PSCustomObject]@{
        version = 2
        schemeName = "多镜头动画 / 特效管线版（镜头号驱动）"
        formats = [PSCustomObject]@{
            dateFormat = "yyyyMMdd"
            seqDigits = 3
            versionPrefix = "v"
            versionDigits = 3
            minorSeparator = "_"
            minorDigits = 2
            finalTag = "Master"
            prefixMode = "project_only"
            cleanEmptySeparators = $true
        }
        project = [PSCustomObject]@{
            idPrefix = "PRJ"
            idDigits = 3
            folderTemplate = "{ID}_{PROJECT}"
            defaultProjectTypes = @("动画短片", "特效剧集", "系列CG宣传", "电影预览")
            defaultResolutions = @("4K", "2K", "1080p")
        }
        scanApps = @(
            [PSCustomObject]@{ kind = "CG"; label = "三维镜头 (BL+C4D)"; dir = "03_镜头工程"; ext = ".blend"; exts = @(".blend", ".c4d") },
            [PSCustomObject]@{ kind = "AE"; label = "AE 镜头合成"; dir = "06_合成工程"; ext = ".aep" }
        )
        scanRoots = [PSCustomObject]@{
            CG = [PSCustomObject]@{ dir = "03_镜头工程"; ext = ".blend"; exts = @(".blend", ".c4d") }
            AE = [PSCustomObject]@{ dir = "06_合成工程"; ext = ".aep" }
            draftFolderName = "_草稿测试"
            excludeDirs = @("02_资产库", "04_缓存与交换数据", "05_渲染序列", "07_总剪与交付", "_草稿测试", "backup")
        }
        folders = @(
            "01_前期策划与剪辑参考\01_概念设计与分镜",
            "01_前期策划与剪辑参考\02_动态分镜与剪辑参考线",
            "02_资产库\01_角色",
            "02_资产库\02_道具",
            "02_资产库\03_场景环境",
            "03_镜头工程\_草稿测试",
            "03_镜头工程\SH010",
            "04_缓存与交换数据",
            "05_渲染序列",
            "06_合成工程",
            "06_合成工程\_草稿测试",
            "07_总剪与交付"
        )
        namingRules = @(
            [PSCustomObject]@{ key = "CG_PROJ"; label = "三维镜头工程 (BL/C4D)"; dir = "03_镜头工程\{O}"; template = "{P}_{O}_{V}_{A}"; draftDir = "03_镜头工程\_草稿测试"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "SH010"; contentLabel = "镜头号"; defaultExt = ".blend"; showInDesktop = $true; targetApps = @("desktop", "blender_save", "c4d_save") },
            [PSCustomObject]@{ key = "SHOT_RENDER"; label = "镜头三维序列渲染"; dir = "05_渲染序列\{O}_{V}"; template = "{P}_{O}_{V}_"; defaultContent = "SH010"; defaultExt = ""; showInDesktop = $false; targetApps = @("blender_render", "c4d_render") },
            [PSCustomObject]@{ key = "AE_PROJ"; label = "AE 镜头合成"; dir = "06_合成工程"; template = "{P}_{O}_合成_{V}_{A}"; draftDir = "06_合成工程\_草稿测试"; draftTemplate = "{O}_{D}_{SEQ}"; defaultContent = "SH010"; contentLabel = "镜头号"; defaultExt = ".aep"; showInDesktop = $true; targetApps = @("desktop", "ae_save") },
            [PSCustomObject]@{ key = "AE_WIP"; label = "镜头合成试看"; dir = "07_总剪与交付"; template = "{P}_{O}_WIP_{D}_{SEQ}"; defaultContent = "SH010"; defaultExt = ".mp4"; showInDesktop = $true; targetApps = @("desktop", "ae_output") },
            [PSCustomObject]@{ key = "DELIVERY_MASTER"; label = "镜头母版输出"; dir = "07_总剪与交付"; template = "{P}_{O}_{V}_{R}"; defaultContent = "SH010"; defaultExt = ".mov"; showInDesktop = $true; targetApps = @("desktop", "ae_output") }
        )
    }

    return @($p1, $p2, $p3, $p4, $p5)
}

function Get-AiRuleArchitectPrompt {
    param([string]$ToolRoot = $Script:ToolRoot)
    $skillPath = Join-Path $ToolRoot "skills\project-spec-architect\SKILL.md"
    $schemaPath = Join-Path $ToolRoot "skills\project-spec-architect\references\rules-schema.md"
    $presetsPath = Join-Path $ToolRoot "skills\project-spec-architect\references\industry-presets.md"
    $validatorPath = Join-Path $ToolRoot "skills\project-spec-architect\scripts\validate_rules.py"
    $rulesPath = Join-Path $ToolRoot "rules.json"
    $manualPath = Join-Path $ToolRoot "项目规范手册.md"

    return @"
请先读取并严格执行以下目录中的 ProjectSpecTool 规范架构师 Skill，再开始和我对话。

【Skill 与文档路径（请先读取再行动）】
- Skill 主指南：$skillPath
- 行业参考与 5 大命名流派库：$presetsPath
- rules.json 字段契约：$schemaPath
- 校验脚本：python "$validatorPath" "$rulesPath"

【当前工具目标路径】
- ToolRoot：$ToolRoot
- 规范配置文件：$rulesPath
- 团队规范手册：$manualPath

【执行要求（两段式）】
1. 第一阶段（只谈习惯、一起分析利弊，不讲工具配置术语）：
   - 先用简短的一句话确认我是想“梳理已有老项目/现有规范”，还是“从零琢磨一套新规范”。
   - 若我提供老项目路径或文件清单：仅只读扫描（跳过缓存与序列帧），分析现状与潜在摩擦，整理成完整多层目录树和真实示例与我一起探讨调整。
   - 若我从零开始：参考 $presetsPath（仅作积木启发，不强行套用），像同行搭档一样陪我分析文件边界、存放大类、使用软件与找文件习惯，反复微调直到我明确确认“就按这套来”。
2. 第二阶段（我明确确认后再写入工具）：
   - 仔细对照 $schemaPath，生成或更新 $rulesPath 与 $manualPath 。
   - 运行校验脚本确保返回 [OK]，再提醒我在桌面端【5. AI 规范中心与模板】点击「重新加载规范」。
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
        [string]$Category = "",
        [Nullable[bool]]$EnableId = $null,
        [bool]$AllowClient = $true
    )
    $rules = Get-SpecRules
    $rawTpl = if ($rules.project.folderTemplate) { [string]$rules.project.folderTemplate } else { "{ID}_{DATE}_{CLIENT}_{PROJECT}" }
    $cfgNow = Get-GlobalConfig
    $effectiveEnableId = if ($null -ne $EnableId) { [bool]$EnableId } elseif ($null -ne $cfgNow.enableProjectId) { [bool]$cfgNow.enableProjectId } else { ($rawTpl -match '\{_?ID\}') }
    $folderTpl = Get-EffectiveProjectFolderTemplate -BaseTemplate $rawTpl -EnableId $effectiveEnableId -AllowClient $AllowClient
    if (-not $ProjectsRoot) { throw "ProjectsRoot 不能为空" }
    $rootDrive = [System.IO.Path]::GetPathRoot($ProjectsRoot)
    if ($rootDrive -and -not (Test-Path -LiteralPath $rootDrive)) {
        throw "当前「项目总根目录」所在盘符不存在：$ProjectsRoot`n请先在左侧【4 插件与全局设置】中重新选择本机存在的硬盘路径。"
    }
    if (($folderTpl -match '\{ID\}') -and -not $ProjectId) { throw "项目编号不能为空" }
    if (($folderTpl -match '\{CLIENT\}') -and -not $ClientName) { throw "客户名称不能为空" }
    if (($folderTpl -match '\{PROJECT\}') -and -not $ProjectName) { throw "项目名称不能为空" }
    if (-not $StartDate) { $StartDate = Format-SpecDate -Formats $rules.formats }
    $effectiveClient = if ($AllowClient) { $ClientName } else { "" }
    if (-not $FilePrefix) { $FilePrefix = Get-DefaultFilePrefix -ClientName $effectiveClient -ProjectName $ProjectName -PrefixMode $rules.formats.prefixMode }
    if (-not $effectiveClient -and -not $ProjectName) { throw "作品名称不能为空" }

    $cleanSep = ($rules.formats.cleanEmptySeparators -ne $false)
    $folderName = Expand-SpecTemplate -Template $folderTpl -Vars @{ ID = $ProjectId; DATE = $StartDate; CLIENT = $effectiveClient; PROJECT = $ProjectName } -CleanEmptySeparators $cleanSep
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
    $cfgAuthorCheck = Get-GlobalConfig
    $authorEnabled = ($null -eq $cfgAuthorCheck) -or ($cfgAuthorCheck.enableAuthor -ne $false)
    $safeAuthor = if (-not $authorEnabled) { "" } elseif ($Author) { ($Author -replace '[\\/:*?"<>|]', '_').Trim() } else { "未署名" }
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
        $scanParent = if ($beforeSeq.Count -gt 0) { [System.IO.Path]::Combine($ProjectPath, ($beforeSeq -join '\')) } else { $ProjectPath }
        $vars["SEQ"] = Get-NextDateSeq -TargetDir $scanParent -DateStr $dateStr -SeqDigits $seqDigits
        $relDir = Expand-SpecTemplate -Template $dirTpl -Vars $vars -CleanEmptySeparators $cleanSep
        $dir = if ($relDir) { [System.IO.Path]::Combine($ProjectPath, $relDir) } else { $ProjectPath }
    } else {
        $relDir = Expand-SpecTemplate -Template $dirTpl -Vars $vars -CleanEmptySeparators $cleanSep
        $dir = if ($relDir) { [System.IO.Path]::Combine($ProjectPath, $relDir) } else { $ProjectPath }
        if ($fileTpl -match '\{SEQ\}') {
            $vars["SEQ"] = Get-NextDateSeq -TargetDir $dir -DateStr $dateStr -SeqDigits $seqDigits
        }
    }

    $fileBase = Expand-SpecTemplate -Template $fileTpl -Vars $vars -CleanEmptySeparators $cleanSep
    $file = "${fileBase}${ext}"

    return [PSCustomObject]@{
        TargetDir = $dir
        FileName = $file
        FullPath = ([System.IO.Path]::Combine($dir, $file))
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
