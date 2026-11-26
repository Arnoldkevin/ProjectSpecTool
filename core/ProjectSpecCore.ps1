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
    param([string]$ToolRoot = $Script:ToolRoot)
    $desktop = [Environment]::GetFolderPath("Desktop")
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

function Get-DefaultFilePrefix {
    param([string]$ClientName, [string]$ProjectName)
    $c = ($ClientName -replace '\s+', '').Trim()
    $p = ($ProjectName -replace '\s+', '').Trim()
    if (-not $c -and -not $p) { return "" }
    $cShort = if ($c.Length -ge 4) { $c.Substring(0, 2) } else { $c }
    $pShort = $p
    if ($pShort.StartsWith("企业") -and $pShort.Length -gt 2) {
        $pShort = $pShort.Substring(2)
    }
    return "$cShort$pShort"
}

function Get-NextProjectNumber {
    param([string]$ProjectsRoot)
    $maxNum = 0
    if (Test-Path -LiteralPath $ProjectsRoot) {
        $dirs = Get-ChildItem -LiteralPath $ProjectsRoot -Directory -Depth 1 -ErrorAction SilentlyContinue
        foreach ($d in $dirs) {
            if ($d.Name -match '^P(\d+)[_-]') {
                $num = [int]$Matches[1]
                if ($num -gt $maxNum) { $maxNum = $num }
            }
        }
    }
    $next = $maxNum + 1
    return ("P{0:D3}" -f $next)
}

function Get-ProjectFoldersSpec {
    return @(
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
}

function New-ReadmeContent {
    param(
        [string]$ProjectId,
        [string]$ClientName,
        [string]$ProjectName,
        [string]$Author,
        [string]$FilePrefix
    )
    $examplePrefix = if ($FilePrefix) { $FilePrefix } else { "久设宣传片" }
    $authorName = if ($Author) { $Author } else { "制作人" }
    return @"
视频后期项目归档说明（README）
================================
项目编号：$ProjectId
客户：$ClientName
项目名称：$ProjectName
文件名前缀：$examplePrefix
负责人：$Author
交付日期：
版本记录：V01粗剪｜V02一稿｜V03二稿｜VF最终版

【CG三维说明】
三维软件：C4D / Blender / Maya / 其他：____
场景数量：____
渲染信息：渲染器 / 分辨率 / 帧率：____

【AE合成说明】
AE工程位置：03_AE合成工程\01_主工程文件
AE模版：03_AE合成工程\03_AE模版
AE过程输出：03_AE合成工程\06_AE渲染输出
使用到的包装/动效：____（片头片尾 / 字幕 / 转场 / 特效合成）

【AI生成说明】
AI工具：____
用到的镜头：____
提示词存放位置：05_AI生成内容\03_AI提示词文档_PROMPT

【归档自检清单】（交付归档前逐项打勾）
□ 源素材齐全
□ PR/AE最终工程已保存
□ CG三维源工程完整（含模型、贴图）
□ AI素材 + 提示词文档已存档
□ 交付成片完整
□ 客户修改记录已留存
□ 已在归档台账登记

【归档红线】
必须保留：原始拍摄素材、CG源工程、模型贴图、AI素材+提示词、最终剪辑工程、交付成片、修改记录
可删除：00_测试草稿、渲染缓存、无用临时小样、重复废弃版本

【命名规范速查】
项目根文件夹：P编号_启动日期_客户简称_项目名
  例：P042_20261008_久设装饰_企业宣传片
剪辑/AE工程：项目名_V版本号_日期_制作人
  例：${examplePrefix}_V01_20261008_${authorName}.prproj
AE合成工程：项目名_AE_合成名_V版本_制作人
  例：${examplePrefix}_AE_片头_V02_${authorName}.aep
AE模版：模版名_V版本.aep（存于 03_AE合成工程\03_AE模版）
三维CG工程：项目名_CG_场景名_V版本_制作人
  例：${examplePrefix}_CG_生产线场景_V02_${authorName}.c4d
AI图片：项目名_AI_IMG_用途_V版本.png
AI视频：项目名_AI_CLIP_镜头号_V版本.mp4
AI提示词：项目名_AI_PROMPT_镜头号.docx
成片：项目名_版本_分辨率.mp4
文档：项目名_文档类型_日期.docx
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
        [string]$Author
    )
    if (-not $ProjectsRoot) { throw "ProjectsRoot 不能为空" }
    if (-not $ProjectId) { throw "项目编号不能为空" }
    if (-not $ClientName) { throw "客户名称不能为空" }
    if (-not $ProjectName) { throw "项目名称不能为空" }
    if (-not $StartDate) { $StartDate = (Get-Date -Format "yyyyMMdd") }
    if (-not $FilePrefix) { $FilePrefix = Get-DefaultFilePrefix -ClientName $ClientName -ProjectName $ProjectName }

    $folderName = "${ProjectId}_${StartDate}_${ClientName}_${ProjectName}"
    $projectPath = Join-Path $ProjectsRoot $folderName

    if (-not (Test-Path -LiteralPath $ProjectsRoot)) {
        New-Item -ItemType Directory -Path $ProjectsRoot -Force | Out-Null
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

    if ($dirName -match '^(P\d+)_(\d{8})_([^_]+)_(.+)$') {
        $projectId = $Matches[1]
        $startDate = $Matches[2]
        $clientName = $Matches[3]
        $projectName = $Matches[4]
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

    $dirs = Get-ChildItem -LiteralPath $ProjectsRoot -Directory -Depth 1 -ErrorAction SilentlyContinue | Sort-Object Name -Descending
    foreach ($d in $dirs) {
        $metaPath = Join-Path $d.FullName ".project_spec.json"
        if ((Test-Path -LiteralPath $metaPath) -or ($d.Name -match '^P\d+_')) {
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
        [string]$DateStr
    )
    $maxSeq = 0
    if (Test-Path -LiteralPath $TargetDir) {
        $items = Get-ChildItem -LiteralPath $TargetDir -ErrorAction SilentlyContinue
        foreach ($it in $items) {
            $base = [System.IO.Path]::GetFileNameWithoutExtension($it.Name)
            if ($base -match "^${DateStr}_.*_(\d{2,3})$") {
                $n = [int]$Matches[1]
                if ($n -gt $maxSeq) { $maxSeq = $n }
            } elseif ($base -match "${DateStr}_(\d{2,3})(?:_|$)") {
                $n = [int]$Matches[1]
                if ($n -gt $maxSeq) { $maxSeq = $n }
            }
        }
    }
    return ("{0:D2}" -f ($maxSeq + 1))
}

function Get-NextVersionTag {
    param(
        [string]$TargetDir,
        [string]$PrefixMatch,
        [string]$Mode # "minor" or "major"
    )
    $maxMajor = 0
    $maxMinor = 0
    if (Test-Path -LiteralPath $TargetDir) {
        $files = Get-ChildItem -LiteralPath $TargetDir -File -ErrorAction SilentlyContinue
        foreach ($f in $files) {
            if ($PrefixMatch -and -not $f.Name.StartsWith($PrefixMatch)) { continue }
            if ($f.Name -match '_V(\d{2})(?:_(\d{2}))?(?:_|\.)') {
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
        if ($Mode -eq "minor") { return "V01_01" }
        return "V01"
    }
    if ($Mode -eq "minor") {
        return ("V{0:D2}_{1:D2}" -f $maxMajor, ($maxMinor + 1))
    }
    return ("V{0:D2}" -f ($maxMajor + 1))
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
        [string]$OrigExt
    )
    $dateStr = Get-Date -Format "yyyyMMdd"
    $safePrefix = if ($FilePrefix) { $FilePrefix.Trim() } else { "项目" }
    $safeName = ($ContentName -replace '[\\/:*?"<>|]', '_').Trim()
    $safeAuthor = if ($Author) { ($Author -replace '[\\/:*?"<>|]', '_').Trim() } else { "未署名" }
    $safeRes = if ($Resolution) { $Resolution.Trim() } else { "1080p" }
    $ver = if ($VersionTag) { $VersionTag.Trim() } else { "V01" }

    switch ($RuleKey) {
        "PR_PROJ" {
            $dir = Join-Path $ProjectPath "02_PRO剪辑工程\01_主工程文件"
            $ext = if ($OrigExt) { $OrigExt } else { ".prproj" }
            $namePart = if ($safeName) { "_$safeName" } else { "" }
            $file = "${safePrefix}${namePart}_${ver}_${dateStr}_${safeAuthor}${ext}"
        }
        "AE_PROJ" {
            $dir = Join-Path $ProjectPath "03_AE合成工程\01_主工程文件"
            $ext = if ($OrigExt) { $OrigExt } else { ".aep" }
            $mod = if ($safeName) { $safeName } else { "主合成" }
            $file = "${safePrefix}_AE_${mod}_${ver}_${safeAuthor}${ext}"
        }
        "AE_DRAFT" {
            $dir = Join-Path $ProjectPath "03_AE合成工程\06_AE渲染输出\01_测试小样"
            $ext = if ($OrigExt) { $OrigExt } else { ".mp4" }
            $mod = if ($safeName) { $safeName } else { "小样" }
            $seq = Get-NextDateSeq -TargetDir $dir -DateStr $dateStr
            $file = "${safePrefix}_${mod}_${dateStr}_${seq}_${safeRes}${ext}"
        }
        "AE_HANDOFF" {
            $dir = Join-Path $ProjectPath "03_AE合成工程\06_AE渲染输出\02_交付合成与剪辑"
            $ext = if ($OrigExt) { $OrigExt } else { ".mov" }
            $mod = if ($safeName) { $safeName } else { "合成片段" }
            $seq = Get-NextDateSeq -TargetDir $dir -DateStr $dateStr
            $file = "${safePrefix}_${mod}_${dateStr}_${seq}_${safeAuthor}${ext}"
        }
        "CG_PROJ" {
            $dir = Join-Path $ProjectPath "04_CG三维工程\01_三维源工程"
            $ext = if ($OrigExt) { $OrigExt } else { ".c4d" }
            $mod = if ($safeName) { $safeName } else { "主场景" }
            $file = "${safePrefix}_CG_${mod}_${ver}_${safeAuthor}${ext}"
        }
        "CG_RENDER_DIR" {
            $parentDir = Join-Path $ProjectPath "04_CG三维工程\04_渲染序列_RENDER"
            $mod = if ($safeName) { $safeName } else { "场景渲染" }
            $seq = Get-NextDateSeq -TargetDir $parentDir -DateStr $dateStr
            $dir = Join-Path $parentDir "${dateStr}_${mod}_${seq}"
            $file = "${mod}_${seq}_"
        }
        "EXPORT_DRAFT" {
            $dir = Join-Path $ProjectPath "06_EXPORT输出成片\01_DRAFT草稿版"
            $ext = if ($OrigExt) { $OrigExt } else { ".mp4" }
            $seq = Get-NextDateSeq -TargetDir $dir -DateStr $dateStr
            $modPart = if ($safeName) { "_$safeName" } else { "" }
            $file = "${safePrefix}${modPart}_${dateStr}_${seq}_${safeRes}${ext}"
        }
        "EXPORT_REVIEW" {
            $dir = Join-Path $ProjectPath "06_EXPORT输出成片\02_REVIEW审片版"
            $ext = if ($OrigExt) { $OrigExt } else { ".mp4" }
            $file = "${safePrefix}_${ver}_${safeRes}${ext}"
        }
        "EXPORT_FINAL" {
            $dir = Join-Path $ProjectPath "06_EXPORT输出成片\03_FINAL最终交付版"
            $ext = if ($OrigExt) { $OrigExt } else { ".mp4" }
            $file = "${safePrefix}_VF_${safeRes}${ext}"
        }
        "AI_IMG" {
            $dir = Join-Path $ProjectPath "05_AI生成内容\01_AI图片_IMG"
            $ext = if ($OrigExt) { $OrigExt } else { ".png" }
            $mod = if ($safeName) { $safeName } else { "参考图" }
            $file = "${safePrefix}_AI_IMG_${mod}_${ver}${ext}"
        }
        "AI_CLIP" {
            $dir = Join-Path $ProjectPath "05_AI生成内容\02_AI视频_CLIP"
            $ext = if ($OrigExt) { $OrigExt } else { ".mp4" }
            $mod = if ($safeName) { $safeName } else { "S01" }
            $file = "${safePrefix}_AI_CLIP_${mod}_${ver}${ext}"
        }
        "AI_PROMPT" {
            $dir = Join-Path $ProjectPath "05_AI生成内容\03_AI提示词文档_PROMPT"
            $ext = if ($OrigExt) { $OrigExt } else { ".docx" }
            $mod = if ($safeName) { $safeName } else { "S01" }
            $file = "${safePrefix}_AI_PROMPT_${mod}${ext}"
        }
        "DOC_GENERAL" {
            $dir = Join-Path $ProjectPath "08_DOC资料文档\02_客户修改记录"
            $ext = if ($OrigExt) { $OrigExt } else { ".docx" }
            $mod = if ($safeName) { $safeName } else { "修改记录" }
            $file = "${safePrefix}_${mod}_${dateStr}${ext}"
        }
        default {
            throw "未知规则类型: $RuleKey"
        }
    }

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

    $scanRoots = @(
        @{ Dir = (Join-Path $ProjectPath "02_PRO剪辑工程"); Kind = "PR";  Ext = ".prproj" },
        @{ Dir = (Join-Path $ProjectPath "03_AE合成工程");  Kind = "AE";  Ext = ".aep" },
        @{ Dir = (Join-Path $ProjectPath "04_CG三维工程");  Kind = "CG";  Ext = ".c4d" }
    )
    $excludePattern = '\\(Adobe Premiere Pro Auto-Save|Adobe Premiere Pro Audio Previews|Adobe After Effects 自动保存|Adobe After Effects Auto-Save|02_工程缓存|03_工程备份|04_工程缓存|05_工程备份|备份|xuanyun\\备份)(\\|$)'

    $rows = @()
    foreach ($sr in $scanRoots) {
        if ($KindFilter -ne "ALL" -and $KindFilter -ne $sr.Kind) { continue }
        if (-not (Test-Path -LiteralPath $sr.Dir)) { continue }
        $files = Get-ChildItem -LiteralPath $sr.Dir -Recurse -File -ErrorAction SilentlyContinue | Where-Object {
            $_.Extension.Equals($sr.Ext, [System.StringComparison]::OrdinalIgnoreCase) -and
            ($_.FullName -notmatch $excludePattern)
        }
        foreach ($f in $files) {
            $rel = Get-RelativeProjectPath -ProjectPath $ProjectPath -FilePath $f.FullName
            $key = $rel.ToLowerInvariant()
            $meta = if ($noteMap.ContainsKey($key)) { $noteMap[$key] } else { $null }
            $star = if ($meta) { [string]$meta.star } else { "" }
            $note = if ($meta) { [string]$meta.note } else { "" }
            $isDraft = ($rel -match '00_测试草稿')
            if ($StarredOnly -and -not $star) { continue }
            $starLabel = if ($star -eq "main") { "★ 主工程" } elseif ($star -eq "key") { "☆ 重点" } elseif ($star -eq "test" -or $isDraft) { "测试" } else { "" }
            $sortRank = if ($star -eq "main") { 0 } elseif ($star -eq "key") { 1 } elseif ($star -eq "test" -or $isDraft) { 3 } else { 2 }
            $notePreview = (($note -replace '[\r\n]+', '  ').Trim())
            $rows += [PSCustomObject]@{
                Star = $star
                StarLabel = $starLabel
                SortRank = $sortRank
                Kind = $sr.Kind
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
