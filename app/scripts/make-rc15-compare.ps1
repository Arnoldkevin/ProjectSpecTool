# make-rc15-compare.ps1 — 把参考截图与 rc15 实际截图拼成 16 张左右对照图。
# 左：design/prototype/shots/<n>-*.png（1440×900）
# 右：screenshots/v3.0-rc.15/<0n>-*.png（1440×900）
# 输出：screenshots/v3.0-rc.15/compare/<0n>-*.png（1440×450，每侧 720 宽）

Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$appDir = Split-Path -Parent $PSScriptRoot
$repoDir = Split-Path -Parent $appDir
$refDir = 'C:\Users\Administrator\AppData\Local\Temp\pst-proto2\design\prototype\shots'
$ourDir = Join-Path $repoDir 'screenshots\v3.0-rc.15'
$outDir = Join-Path $ourDir 'compare'

if (-not (Test-Path $refDir)) { throw "参考截图目录不存在：$refDir" }
if (-not (Test-Path $ourDir)) { throw "rc15 截图目录不存在：$ourDir" }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$pairs = @()
foreach ($f in Get-ChildItem -Path $ourDir -Filter '*.png' | Sort-Object Name) {
  if ($f.Name -notmatch '^(\d{2})-(.+)\.png$') { continue }
  $num = [int]$Matches[1]
  $rest = $Matches[2]
  $ref = Get-ChildItem -Path $refDir -Filter "$num-*.png" | Select-Object -First 1
  if (-not $ref) { Write-Warning "缺少参考截图：$num-*"; continue }
  $pairs += [pscustomobject]@{ Num = $num; Ref = $ref.FullName; Ours = $f.FullName; Name = $f.Name }
}

$made = 0
foreach ($p in $pairs) {
  $bmp = New-Object System.Drawing.Bitmap 1440, 450
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $refImg = [System.Drawing.Image]::FromFile($p.Ref)
  $ourImg = [System.Drawing.Image]::FromFile($p.Ours)
  try {
    $g.DrawImage($refImg, (New-Object System.Drawing.Rectangle 0, 0, 720, 450))
    $g.DrawImage($ourImg, (New-Object System.Drawing.Rectangle 720, 0, 720, 450))
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(227, 227, 221)), 1
    $g.DrawLine($pen, 720, 0, 720, 450)
    $pen.Dispose()
    $out = Join-Path $outDir $p.Name
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    $made++
  } finally {
    $refImg.Dispose(); $ourImg.Dispose(); $g.Dispose(); $bmp.Dispose()
  }
}

Write-Output "对照图：$made 张 -> $outDir"
