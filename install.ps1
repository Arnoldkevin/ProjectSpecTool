# install.ps1 - One-click installer & plugin deployer for ProjectSpecTool
param(
    [switch]$NoPause,
    [switch]$SkipShortcut,
    [switch]$NoElevate,
    [switch]$SkipSkill,
    [string]$ToolRoot = $PSScriptRoot
)

$ErrorActionPreference = "Stop"

$corePath = Join-Path $ToolRoot "core\ProjectSpecCore.ps1"
if (-not (Test-Path -LiteralPath $corePath)) {
    Write-Host "[错误] 未找到核心脚本：$corePath" -ForegroundColor Red
    if (-not $NoPause) { Read-Host "按回车键退出" }
    exit 1
}

. $corePath

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  ProjectSpecTool 一键安装 / 同步部署" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "工具目录：$ToolRoot"

$aeTargets = Find-AfterEffectsTargets -ToolRoot $ToolRoot
$c4dTargets = Find-Cinema4DTargets -ToolRoot $ToolRoot
$blenderTargets = Find-BlenderTargets -ToolRoot $ToolRoot
$needAdmin = (@($aeTargets) + @($c4dTargets) + @($blenderTargets) | Where-Object { $_.NeedsAdmin }).Count -gt 0

if ($needAdmin -and -not (Test-IsAdministrator) -and -not $NoElevate) {
    Write-Host ""
    Write-Host "检测到部分软件目录（如 Program Files）需要管理员权限，正在请求提权..." -ForegroundColor Yellow
    $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"", "-ToolRoot", "`"$ToolRoot`"", "-NoElevate")
    if ($SkipShortcut) { $argList += "-SkipShortcut" }
    if ($SkipSkill) { $argList += "-SkipSkill" }
    if ($NoPause) { $argList += "-NoPause" }
    try {
        $proc = Start-Process -FilePath "powershell.exe" -ArgumentList $argList -Verb RunAs -Wait -PassThru
        exit $proc.ExitCode
    } catch {
        Write-Host "未授予管理员权限，将继续完成当前用户权限范围内的部署..." -ForegroundColor Yellow
    }
}

$res = Invoke-OneClickDeploy -ToolRoot $ToolRoot -SkipShortcut:$SkipShortcut -AeTargets $aeTargets -C4dTargets $c4dTargets -BlenderTargets $blenderTargets

Write-Host ""
Write-Host "[1] 工具路径登记：$($res.MarkerPath)" -ForegroundColor Green
if ($res.ConfigState -eq "created") {
    Write-Host "[2] 全局配置文件：已从 config.example.json 初始化 config.json" -ForegroundColor Green
} else {
    Write-Host "[2] 全局配置文件：已保留现有 config.json" -ForegroundColor Green
}

Write-Host "[3] 软件插件部署结果：" -ForegroundColor Green
if (@($res.Plugins).Count -eq 0) {
    Write-Host "    - 未检测到本机 After Effects、Cinema 4D (2023+) 或 Blender" -ForegroundColor Yellow
} else {
    foreach ($p in $res.Plugins) {
        $tag = switch ($p.Status) {
            "ok" { "[成功]" }
            "needs_admin" { "[需管理员]" }
            default { "[失败]" }
        }
        $color = if ($p.Status -eq "ok") { "White" } elseif ($p.Status -eq "needs_admin") { "Yellow" } else { "Red" }
        Write-Host ("    {0} {1} ({2}) -> {3} ({4})" -f $tag, $p.App, $p.Name, $p.TargetFile, $p.Message) -ForegroundColor $color
    }
}

if (-not $SkipShortcut) {
    Write-Host "[4] 桌面快捷方式：$($res.ShortcutPath)" -ForegroundColor Green
}

# [5] 把 AI 规范架构师 Skill 同步到 WorkBuddy 的技能目录。
# 不装这一步，skill 只躺在工具目录里，AI 端根本发现不了它——用户等于没拿到这个能力。
if (-not $SkipSkill) {
    $skillSrc = Join-Path $ToolRoot "skills\project-spec-architect"
    $wbRoot = Join-Path $env:USERPROFILE ".workbuddy"
    if (-not (Test-Path -LiteralPath (Join-Path $skillSrc "SKILL.md"))) {
        Write-Host "[5] AI 规范架构师 Skill：发布包里没有 skills\project-spec-architect，跳过" -ForegroundColor Yellow
    } elseif (-not (Test-Path -LiteralPath $wbRoot)) {
        Write-Host "[5] AI 规范架构师 Skill：未检测到 WorkBuddy（$wbRoot 不存在），跳过" -ForegroundColor Yellow
    } else {
        $skillDst = Join-Path $wbRoot "skills\project-spec-architect"
        New-Item -ItemType Directory -Path (Split-Path $skillDst -Parent) -Force | Out-Null
        # 用 robocopy 同步并排除 __pycache__：直接覆盖不清空，重装即为更新。
        # 若源里删过文件，旧文件会残留，属已知取舍。robocopy 退出码 0-7 均为成功。
        robocopy $skillSrc $skillDst /E /XD __pycache__ /NFL /NDL /NJH /NJS /NP | Out-Null
        $note = if (Test-Path -LiteralPath (Join-Path $skillDst "SKILL.md")) { "已同步（重开对话后生效）" } else { "复制失败" }
        Write-Host "[5] AI 规范架构师 Skill：$skillDst  $note" -ForegroundColor Green
    }
}


Write-Host ""
Write-Host "部署完成！现在可以从桌面快捷方式或软件菜单中打开【项目规范助手】。" -ForegroundColor Cyan
if (-not $NoPause) {
    Read-Host "按回车键退出"
}
