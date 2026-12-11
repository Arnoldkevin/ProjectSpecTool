# deploy-helper.ps1 - ProjectSpecTool plugin deploy helper (elevation capable)
#
# Invoked by the Electron main process:
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy-helper.ps1 -JobPath <job.json>
#
# The script self-elevates through Start-Process -Verb RunAs when the job needs
# administrator rights. It always writes a JSON result file for the main process.
# Keep this file ASCII-only: Windows PowerShell 5.1 may read BOM-less scripts as
# ANSI, and all Chinese status text is composed by the main process from codes.
param(
    [string]$JobPath,
    [switch]$Elevated
)

$ErrorActionPreference = 'Stop'

function Test-IsAdmin {
    $id = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    $p = New-Object System.Security.Principal.WindowsPrincipal($id)
    return $p.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not $JobPath -or -not (Test-Path -LiteralPath $JobPath)) { exit 5 }

$job = $null
try {
    $raw = [System.IO.File]::ReadAllText($JobPath, [System.Text.Encoding]::UTF8)
    $job = $raw | ConvertFrom-Json
} catch {
    exit 5
}

$resultPath = [string]$job.resultPath
if (-not $resultPath) { exit 5 }

function Write-Result {
    param(
        [string]$Status,
        [string]$Code,
        [string]$Message,
        [array]$Results
    )
    $obj = [PSCustomObject]@{
        status  = $Status
        code    = $Code
        message = $Message
        results = @($Results)
    }
    $json = $obj | ConvertTo-Json -Depth 8
    $dir = Split-Path -Parent $resultPath
    if ($dir -and -not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    [System.IO.File]::WriteAllText($resultPath, $json, (New-Object System.Text.UTF8Encoding($false)))
}

# --- Elevation ------------------------------------------------------------
# -Elevated is only passed by the self-elevation relaunch. When it is present we
# run directly (useful for non-UAC test harnesses); otherwise try to elevate.
if (-not (Test-IsAdmin) -and -not $Elevated) {
    $argString = '-NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '" -JobPath "' + $JobPath + '" -Elevated'
    try {
        $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList $argString -Verb RunAs -Wait -PassThru
        exit $proc.ExitCode
    } catch {
        # User declined the UAC prompt: nothing was copied.
        Write-Result -Status 'cancelled' -Code 'uac_cancelled' -Message 'UAC cancelled' -Results @()
        exit 4
    }
}

# --- Path whitelist -------------------------------------------------------
# Returns '' when the target is safe, otherwise "<code>:<detail>".
function Test-SafeTarget {
    param([string]$App, [string]$TargetFile, [string]$TargetDir)
    if (-not $TargetFile -or -not $TargetDir) { return 'invalid_target:empty' }
    if (-not [System.IO.Path]::IsPathRooted($TargetFile)) { return 'invalid_target:not_absolute' }
    if ([System.IO.Path]::IsPathRooted($TargetDir) -eq $false) { return 'invalid_target:dir_not_absolute' }
    if ($TargetFile -match '(^|[\\/])\.\.([\\/]|$)') { return 'invalid_target:dotdot' }
    if ($TargetDir -match '(^|[\\/])\.\.([\\/]|$)') { return 'invalid_target:dotdot' }

    $normTarget = [System.IO.Path]::GetFullPath($TargetFile)
    $normDir = [System.IO.Path]::GetFullPath($TargetDir)
    $parentDir = Split-Path -Parent $normTarget
    if ($parentDir -ne $normDir) { return 'invalid_target:not_in_dir' }

    $leaf = Split-Path -Leaf $normTarget
    $parent = Split-Path -Leaf $parentDir
    $grand = Split-Path -Leaf (Split-Path -Parent $parentDir)
    $great = Split-Path -Leaf (Split-Path -Parent (Split-Path -Parent $parentDir))

    switch ($App) {
        'AE' {
            if ([System.IO.Path]::GetExtension($leaf) -ne '.jsx') { return 'invalid_target:name' }
            if ($parent -ne 'ScriptUI Panels' -or $grand -ne 'Scripts' -or $great -ne 'Support Files') {
                return 'invalid_target:dir'
            }
            return ''
        }
        'C4D' {
            if ($leaf -ne 'ProjectSpecHelper.pyp') { return 'invalid_target:name' }
            if ($parent -ne 'ProjectSpecHelper' -or $grand -ne 'plugins') { return 'invalid_target:dir' }
            return ''
        }
        'Blender' {
            if ($leaf -ne 'project_spec_helper.py') { return 'invalid_target:name' }
            if ($parent -ne 'addons' -or $grand -ne 'scripts') { return 'invalid_target:dir' }
            return ''
        }
        default { return 'invalid_target:unknown_app' }
    }
}

function Get-Sha256 {
    param([string]$Path)
    try {
        return (Get-FileHash -LiteralPath $Path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
    } catch {
        return $null
    }
}

function New-BackupPath {
    param([string]$TargetFile)
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $backup = $TargetFile + '.bak-' + $stamp
    $i = 1
    while (Test-Path -LiteralPath $backup) {
        $backup = $TargetFile + '.bak-' + $stamp + '-' + $i
        $i++
    }
    return $backup
}

function Deploy-One {
    param($Target)
    $app = [string]$Target.app
    $targetFile = [string]$Target.targetFile
    $targetDir = [string]$Target.targetDir
    $source = [string]$Target.source

    $r = [ordered]@{
        id         = [string]$Target.id
        status     = 'error'
        code       = ''
        message    = ''
        backupPath = ''
        verified   = $false
    }

    $safe = Test-SafeTarget -App $app -TargetFile $targetFile -TargetDir $targetDir
    if ($safe) {
        $r.code = ($safe -split ':')[0]
        $r.message = $safe
        return [PSCustomObject]$r
    }

    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
        $r.code = 'source_missing'
        $r.message = 'source_not_found'
        return [PSCustomObject]$r
    }
    $srcHash = Get-Sha256 -Path $source
    if (-not $srcHash) {
        $r.code = 'source_missing'
        $r.message = 'source_unreadable'
        return [PSCustomObject]$r
    }

    $exists = Test-Path -LiteralPath $targetFile -PathType Leaf
    if ($exists) {
        $curHash = Get-Sha256 -Path $targetFile
        if (-not $curHash) {
            $r.code = 'busy'
            $r.message = 'target_unreadable'
            return [PSCustomObject]$r
        }
        if ($curHash -eq $srcHash) {
            $r.status = 'skipped'
            $r.verified = $true
            $r.message = 'up_to_date'
            return [PSCustomObject]$r
        }
        try {
            $backup = New-BackupPath -TargetFile $targetFile
            Copy-Item -LiteralPath $targetFile -Destination $backup -Force -ErrorAction Stop
            $r.backupPath = $backup
        } catch {
            $r.code = 'backup_failed'
            $r.message = 'backup_failed: ' + $_.Exception.Message
            return [PSCustomObject]$r
        }
    }

    $tmp = $null
    try {
        if (-not (Test-Path -LiteralPath $targetDir)) {
            New-Item -ItemType Directory -Path $targetDir -Force -ErrorAction Stop | Out-Null
        }
        $tmp = Join-Path $targetDir ('.pst-deploy-' + [guid]::NewGuid().ToString('N') + '.tmp')
        Copy-Item -LiteralPath $source -Destination $tmp -Force -ErrorAction Stop
        $tmpHash = Get-Sha256 -Path $tmp
        if ($tmpHash -ne $srcHash) {
            throw 'hash_mismatch_tmp'
        }
        if ($exists) {
            # File.Replace keeps the old content as the backup file (same path we
            # already copied) and replaces the destination in one step. Passing
            # $null for the backup argument is unreliable on Windows PowerShell 5.1.
            $replaceBackup = $r.backupPath
            if (-not $replaceBackup) { $replaceBackup = New-BackupPath -TargetFile $targetFile }
            [System.IO.File]::Replace($tmp, $targetFile, $replaceBackup, $true)
            $r.backupPath = $replaceBackup
        } else {
            [System.IO.File]::Move($tmp, $targetFile)
        }
        $tmp = $null
        $finalHash = Get-Sha256 -Path $targetFile
        if ($finalHash -ne $srcHash) {
            if ($r.backupPath -and (Test-Path -LiteralPath $r.backupPath)) {
                try { Copy-Item -LiteralPath $r.backupPath -Destination $targetFile -Force -ErrorAction Stop } catch {}
            }
            throw 'hash_mismatch_final'
        }
        $r.status = 'ok'
        $r.verified = $true
        if ($exists) { $r.message = 'updated' } else { $r.message = 'installed' }
        return [PSCustomObject]$r
    } catch {
        if ($tmp -and (Test-Path -LiteralPath $tmp)) {
            try { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue } catch {}
        }
        $msg = [string]$_.Exception.Message
        $r.status = 'error'
        $r.verified = $false
        $r.message = $msg
        if ($msg -eq 'hash_mismatch_tmp' -or $msg -eq 'hash_mismatch_final') {
            $r.code = 'hash_mismatch'
        } elseif ($msg -match 'being used|Access is denied|拒绝访问|另一个程序|0x20|EBUSY|EPERM') {
            $r.code = 'busy'
        } elseif ($msg -match 'denied|not permitted') {
            $r.code = 'copy_failed'
        } else {
            $r.code = 'copy_failed'
        }
        return [PSCustomObject]$r
    }
}

$results = @()
$hadError = $false
foreach ($t in @($job.targets)) {
    try {
        $one = Deploy-One -Target $t
    } catch {
        $one = [PSCustomObject]@{
            id         = [string]$t.id
            status     = 'error'
            code       = 'copy_failed'
            message    = [string]$_.Exception.Message
            backupPath = ''
            verified   = $false
        }
    }
    if ($one.status -eq 'error') { $hadError = $true }
    $results += $one
}

if ($hadError) {
    Write-Result -Status 'partial' -Code 'partial' -Message 'some targets failed' -Results $results
    exit 3
}
Write-Result -Status 'ok' -Code 'ok' -Message 'deployed' -Results $results
exit 0
