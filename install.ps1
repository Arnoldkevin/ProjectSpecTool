# install.ps1 - One-click installer & plugin deployer for ProjectSpecTool
param(
    [switch]$NoPause,
    [switch]$SkipShortcut,
    [switch]$NoElevate,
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

Write-Host ""
Write-Host "部署完成！现在可以从桌面快捷方式或软件菜单中打开【项目规范助手】。" -ForegroundColor Cyan
if (-not $NoPause) {
    Read-Host "按回车键退出"
}
