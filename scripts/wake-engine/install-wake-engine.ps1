# Installs the local "Hey Jarvis" wake engine into %LOCALAPPDATA%\JARVIS\wake-engine.
# Steps: find Python 3.10-3.12 (auto-install 3.11 if missing) -> create venv -> pip install -> download models -> self-test.
# Never treat native command stderr warnings (e.g. Python launcher probes) as terminating PowerShell errors.
$ErrorActionPreference = 'Continue'
$Root = Join-Path $env:LOCALAPPDATA 'JARVIS\wake-engine'
$Venv = Join-Path $Root '.venv'
New-Item -ItemType Directory -Force -Path $Root | Out-Null

function Get-PythonVersionString {
    param([string]$Exe, [string[]]$Args = @())
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'SilentlyContinue'
    try {
        $ver = (& $Exe @Args -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null | Select-Object -First 1)
        if ($LASTEXITCODE -eq 0 -and $ver) { return "$ver".Trim() }
    } catch {} finally {
        $ErrorActionPreference = $prev
    }
    return ''
}

function Find-Python {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'SilentlyContinue'
    try {
        $launcher = Get-Command py -ErrorAction SilentlyContinue
        if ($launcher) {
            foreach ($v in '3.11', '3.12', '3.10') {
                & py "-$v" -c "import sys" 2>&1 | Out-Null
                if ($LASTEXITCODE -eq 0) { return @('py', "-$v") }
            }
        }
    } finally {
        $ErrorActionPreference = $prev
    }

    $directPaths = @(
        (Join-Path $env:LOCALAPPDATA 'Python\pythoncore-3.11-64\python.exe'),
        (Join-Path $env:LOCALAPPDATA 'Python\pythoncore-3.12-64\python.exe'),
        (Join-Path $env:LOCALAPPDATA 'Python\pythoncore-3.10-64\python.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python311\python.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python310\python.exe'),
        'C:\Python311\python.exe',
        'C:\Python312\python.exe',
        'C:\Python310\python.exe',
        (Join-Path $env:ProgramFiles 'Python311\python.exe'),
        (Join-Path $env:ProgramFiles 'Python312\python.exe'),
        (Join-Path $env:ProgramFiles 'Python310\python.exe')
    )
    foreach ($candidate in $directPaths) {
        if ($candidate -and (Test-Path $candidate)) {
            $ver = Get-PythonVersionString -Exe $candidate
            if ($ver -in @('3.10', '3.11', '3.12')) { return @($candidate) }
        }
    }

    $python = Get-Command python -ErrorAction SilentlyContinue
    if ($python) {
        $ver = Get-PythonVersionString -Exe $python.Source
        if ($ver -in @('3.10', '3.11', '3.12')) { return @($python.Source) }
    }
    return $null
}

$found = Find-Python
if (-not $found) {
    $launcher = Get-Command py -ErrorAction SilentlyContinue
    if ($launcher) {
        Write-Host 'Python 3.10-3.12 not found. Attempting py install 3.11...'
        $prev = $ErrorActionPreference
        $ErrorActionPreference = 'SilentlyContinue'
        try { & py install 3.11 -y 2>&1 | Out-Host } catch {} finally { $ErrorActionPreference = $prev }
        $found = Find-Python
    }
}
if (-not $found) {
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        Write-Host 'Python 3.10-3.12 not found. Installing Python 3.11 via winget...'
        $prev = $ErrorActionPreference
        $ErrorActionPreference = 'SilentlyContinue'
        try {
            & winget install -e --id Python.Python.3.11 --silent --accept-package-agreements --accept-source-agreements --disable-interactivity 2>&1 | Out-Host
        } catch {} finally {
            $ErrorActionPreference = $prev
        }
        $found = Find-Python
    }
}
if (-not $found) {
    Write-Host 'Python 3.10-3.12 (64-bit) was not found or could not be downloaded automatically.' -ForegroundColor Yellow
    Write-Host 'The local wake engine is not installed, so Hey Jarvis is not listening yet. Push-to-Talk (Alt+M) remains available. Install Python 3.11 from python.org (ensure "Add to PATH" is ticked), then retry Install Local Wake.' -ForegroundColor Cyan
    exit 1
}

$exe = $found[0]
$extra = @()
if ($found.Count -gt 1) { $extra = $found[1..($found.Count - 1)] }

$Py = Join-Path $Venv 'Scripts\python.exe'
$venvHealthy = $false
if (Test-Path $Py) {
    $venvVer = Get-PythonVersionString -Exe $Py
    if ($venvVer -in @('3.10', '3.11', '3.12')) {
        $venvHealthy = $true
    }
}
if ((Test-Path $Venv) -and (-not $venvHealthy)) {
    Write-Host 'Removing incomplete wake-engine virtual environment...'
    Remove-Item -Recurse -Force $Venv -ErrorAction SilentlyContinue
}
if (-not $venvHealthy) {
    Write-Host "Creating isolated environment with: $($found -join ' ')"
    & $exe @extra -m venv $Venv
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $Py)) {
        Write-Error 'Could not create the isolated JARVIS wake-engine virtual environment.'
        exit 1
    }
}

& $Py -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) {
    Write-Error 'Could not upgrade pip inside wake-engine environment (check internet connection).'
    exit 1
}

$Requirements = Join-Path $PSScriptRoot 'requirements.txt'
& $Py -m pip install -r $Requirements
if ($LASTEXITCODE -ne 0) {
    Write-Error 'Could not install the local wake-engine dependencies (openwakeword, numpy, onnxruntime, sounddevice).'
    exit 1
}

# REQUIRED: the pip package contains no model files. Download them once (needs internet).
Write-Host 'Downloading wake-word model files (one-time, needs internet)...'
& $Py -c "import openwakeword.utils as u; u.download_models()"
if ($LASTEXITCODE -ne 0) {
    Write-Error 'Could not download the openWakeWord model files. Check internet/firewall and retry.'
    exit 1
}

# Verify end to end: load the Hey Jarvis model and push audio through it (no microphone needed).
$Service = Join-Path $PSScriptRoot 'openwakeword_service.py'
& $Py $Service --self-test
if ($LASTEXITCODE -ne 0) {
    Write-Error "Wake engine self-test failed (exit code $LASTEXITCODE)."
    exit 1
}

Write-Host "JARVIS local wake model installed and self-tested at $Root. Microphone access is checked when JARVIS starts." -ForegroundColor Green
exit 0
