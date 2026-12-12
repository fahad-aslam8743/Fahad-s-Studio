<#
.SYNOPSIS
  Irfan's Studio - JARVIS Windows Local Launcher.
.DESCRIPTION
  Runs environment diagnostics via doctor.mjs (without leaking secrets) and starts
  the local Cloudflare Worker, Next.js HUD, and Electron desktop shell via pnpm.cmd.
#>
param(
  [switch]$SkipDoctor
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$pnpmCmd = Join-Path $env:APPDATA 'npm\pnpm.cmd'
if (-not (Test-Path -LiteralPath $pnpmCmd)) {
  $found = Get-Command pnpm.cmd -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { $pnpmCmd = $found.Source } else { $pnpmCmd = 'pnpm' }
}

if (-not $SkipDoctor) {
  Write-Host "Running Irfan's Studio - JARVIS preflight doctor..." -ForegroundColor Cyan
  node scripts/doctor.mjs
  if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host 'Startup blocked by missing or invalid mandatory configuration.' -ForegroundColor Red
    Write-Host 'Configure services/worker/.dev.vars (see .env.example and README.md) and re-run.' -ForegroundColor Yellow
    Write-Host 'To bypass preflight checks intentionally: .\start-jarvis.ps1 -SkipDoctor' -ForegroundColor Gray
    exit $LASTEXITCODE
  }
}

Write-Host "Launching Irfan's Studio - JARVIS (Worker + UI + Electron Desktop)..." -ForegroundColor Green
& $pnpmCmd dev
