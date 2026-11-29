<#
.SYNOPSIS
    把仓库里的 ae\项目规范助手.jsx 同步到本机所有 After Effects 安装目录。

.DESCRIPTION
    AE 只加载 "Support Files\Scripts\ScriptUI Panels\项目规范助手.jsx" 这一份副本，
    仓库里的文件改了不会自动生效。忘记同步时，AE 会继续跑旧代码（例如报
    「在行 533 无法执行脚本。应为: )」那种早就修掉的错误），排查成本很高。

    改完 ae\项目规范助手.jsx 后跑一次这个脚本，或者用 -WhatIf 先看差在哪里。

.EXAMPLE
    powershell -File build\sync_panel.ps1
    powershell -File build\sync_panel.ps1 -WhatIf
#>
param([switch]$WhatIf)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$src = Join-Path $repoRoot "ae\项目规范助手.jsx"
if (-not (Test-Path -LiteralPath $src)) {
    throw "找不到面板源文件：$src"
}
$srcHash = (Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash
Write-Host "源文件  $src" -ForegroundColor Cyan
Write-Host "        $($srcHash.Substring(0,16))  $((Get-Item -LiteralPath $src).LastWriteTime)" -ForegroundColor DarkGray
Write-Host ""

$found = 0
$changed = 0
$failed = 0

foreach ($drv in (Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root -match '^[A-Za-z]:\\$' })) {
    foreach ($sub in @("Program Files\Adobe", "Program Files (x86)\Adobe", "Adobe")) {
        $base = Join-Path $drv.Root $sub
        if (-not (Test-Path -LiteralPath $base)) { continue }

        Get-ChildItem -LiteralPath $base -Directory -Filter "Adobe After Effects*" -ErrorAction SilentlyContinue | ForEach-Object {
            $panelDir = Join-Path $_.FullName "Support Files\Scripts\ScriptUI Panels"
            if (-not (Test-Path -LiteralPath $panelDir)) { return }

            $script:found++
            $dst = Join-Path $panelDir "项目规范助手.jsx"

            if ((Test-Path -LiteralPath $dst) -and ((Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash -eq $srcHash)) {
                Write-Host "[最新]   $dst" -ForegroundColor DarkGray
                return
            }

            if ($WhatIf) {
                $state = if (Test-Path -LiteralPath $dst) { "已安装·需更新" } else { "未安装" }
                Write-Host "[$state] $dst" -ForegroundColor Yellow
                return
            }

            try {
                if (Test-Path -LiteralPath $dst) {
                    Copy-Item -LiteralPath $dst -Destination "$dst.bak" -Force
                }
                Copy-Item -LiteralPath $src -Destination $dst -Force
                $script:changed++
                Write-Host "[已同步] $dst" -ForegroundColor Green
            } catch {
                $script:failed++
                Write-Host "[失败]   $dst" -ForegroundColor Red
                Write-Host "         $($_.Exception.Message)" -ForegroundColor Red
                Write-Host "         Program Files 需要管理员权限，请用管理员身份重开 PowerShell 再执行。" -ForegroundColor Yellow
            }
        }
    }
}

Write-Host ""
if ($found -eq 0) {
    Write-Host "没找到带 ScriptUI Panels 的 AE 安装目录。若 AE 装在非标准位置，手动把" -ForegroundColor Yellow
    Write-Host "  $src" -ForegroundColor Yellow
    Write-Host "复制到 <AE 安装目录>\Support Files\Scripts\ScriptUI Panels\ 即可。" -ForegroundColor Yellow
} elseif ($WhatIf) {
    Write-Host "共 $found 个 AE 安装目录（-WhatIf 模式，未写入任何文件）" -ForegroundColor Cyan
} else {
    Write-Host "共 $found 个 AE 安装目录，同步 $changed 个，失败 $failed 个。" -ForegroundColor Cyan
}

if ($failed -gt 0) { exit 1 }
