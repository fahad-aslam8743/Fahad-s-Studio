<#
.SYNOPSIS
  Irfan's Studio - JARVIS Windows FFmpeg & FFprobe Setup / Verification Script.
.DESCRIPTION
  Checks FFmpeg and FFprobe availability, inspects codecs and Windows hardware encoders
  (NVENC / QSV / AMF), optionally installs Gyan.FFmpeg via winget (-Install), and
  optionally executes a synthetic 2-second test render (-TestRender) without requiring input media.
#>
param(
  [switch]$Install,
  [switch]$TestRender
)

$ErrorActionPreference = 'Stop'

function Find-Bin([string]$name, [string]$envVar) {
  $override = [Environment]::GetEnvironmentVariable($envVar)
  if ($override -and (Test-Path -LiteralPath $override)) { return $override }
  $cmd = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  return $null
}

$ffmpeg = Find-Bin 'ffmpeg' 'JARVIS_FFMPEG_PATH'
$ffprobe = Find-Bin 'ffprobe' 'JARVIS_FFPROBE_PATH'

if ((-not $ffmpeg -or -not $ffprobe) -and $Install) {
  Write-Host '[JARVIS FFmpeg Setup] Installing Gyan.FFmpeg via winget...' -ForegroundColor Cyan
  winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
  $env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')
  $ffmpeg = Find-Bin 'ffmpeg' 'JARVIS_FFMPEG_PATH'
  $ffprobe = Find-Bin 'ffprobe' 'JARVIS_FFPROBE_PATH'
}

if (-not $ffmpeg -or -not $ffprobe) {
  Write-Host '[MISSING] FFmpeg or FFprobe was not found in PATH.' -ForegroundColor Yellow
  Write-Host 'Install automatically with:'
  Write-Host '  winget install Gyan.FFmpeg'
  Write-Host 'Or re-run this script with -Install:'
  Write-Host '  powershell -ExecutionPolicy Bypass -File .\scripts\setup-ffmpeg.ps1 -Install'
  exit 1
}

$ffVer = (& $ffmpeg -version 2>&1 | Select-Object -First 1)
$fpVer = (& $ffprobe -version 2>&1 | Select-Object -First 1)
Write-Host "[OK] $ffVer" -ForegroundColor Green
Write-Host "[OK] $fpVer" -ForegroundColor Green

$encoders = (& $ffmpeg -hide_banner -encoders 2>&1) -join "`n"
$hw = @()
if ($encoders -match 'h264_nvenc') { $hw += 'NVIDIA NVENC (h264_nvenc)' }
if ($encoders -match 'h264_qsv')   { $hw += 'Intel QuickSync (h264_qsv)' }
if ($encoders -match 'h264_amf')   { $hw += 'AMD AMF (h264_amf)' }
if ($hw.Count -gt 0) {
  Write-Host ("[INFO] Hardware encoders available: " + ($hw -join ', ')) -ForegroundColor Cyan
} else {
  Write-Host '[INFO] No GPU encoder detected; software libx264 will be used.' -ForegroundColor Cyan
}

if ($TestRender) {
  $outFile = Join-Path $env:TEMP 'jarvis-ffmpeg-smoke-test.mp4'
  if (Test-Path -LiteralPath $outFile) { Remove-Item -LiteralPath $outFile -Force }
  Write-Host "[JARVIS FFmpeg Test] Rendering 2s synthetic 720p test clip to $outFile..." -ForegroundColor Cyan
  & $ffmpeg -y -f lavfi -i testsrc=duration=2:size=1280x720:rate=30 -f lavfi -i sine=frequency=440:duration=2 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest $outFile 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $outFile)) {
    Write-Host '[FAIL] Synthetic FFmpeg render failed.' -ForegroundColor Red
    exit 1
  }
  $probeJson = & $ffprobe -v quiet -print_format json -show_format -show_streams $outFile
  $sizeBytes = (Get-Item -LiteralPath $outFile).Length
  Remove-Item -LiteralPath $outFile -Force -ErrorAction SilentlyContinue
  if ($sizeBytes -le 0 -or -not $probeJson) {
    Write-Host '[FAIL] Rendered output verification failed.' -ForegroundColor Red
    exit 1
  }
  Write-Host "[PASS] Verified local FFmpeg render & FFprobe inspection ($sizeBytes bytes, cleaned up)." -ForegroundColor Green
}

exit 0
