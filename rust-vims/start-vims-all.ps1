$ErrorActionPreference = "Continue"
$rustRoot = $PSScriptRoot
$repoRoot = Split-Path -Parent $rustRoot
$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$pgData = Join-Path $repoRoot ".pgdata"
$pgLog = Join-Path $repoRoot "pg.log"

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  VIMS EVENTS - 100% FULL-STACK RUST AUTO-LAUNCHER   " -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan

# 1. Start PostgreSQL 17 on 127.0.0.1:5434 (clean stale PID if laptop restarted)
$pgOpen = Get-NetTCPConnection -LocalPort 5434 -State Listen -ErrorAction SilentlyContinue
if (-not $pgOpen) {
    Write-Host "[1/3] Starting PostgreSQL 17 (port 5434)..." -ForegroundColor Yellow
    $pidFile = Join-Path $pgData "postmaster.pid"
    if (Test-Path $pidFile) {
        $oldPid = (Get-Content $pidFile -First 1).Trim()
        if ($oldPid -and -not (Get-Process -Id $oldPid -ErrorAction SilentlyContinue)) {
            Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        }
    }
    Start-Process -FilePath "$pgBin\postgres.exe" -ArgumentList "-D `"$pgData`" -p 5434 -h 127.0.0.1" -WindowStyle Hidden
    Start-Sleep -Seconds 3
} else {
    Write-Host "[1/3] PostgreSQL 17 (port 5434) is already running." -ForegroundColor Green
}

# 2. Start FastAPI RapidOCR sidecar on 127.0.0.1:8001
$ocrOpen = Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue
if (-not $ocrOpen) {
    $ocrDir = Join-Path $repoRoot "services\ocr"
    $uvicorn = Join-Path $ocrDir ".venv\Scripts\uvicorn.exe"
    if (Test-Path $uvicorn) {
        Write-Host "[2/3] Starting Offline OCR Sidecar (port 8001)..." -ForegroundColor Yellow
        Start-Process -FilePath $uvicorn -ArgumentList "app.main:app --host 127.0.0.1 --port 8001" -WorkingDirectory $ocrDir -WindowStyle Hidden
        Start-Sleep -Seconds 2
    } else {
        Write-Host "[2/3] OCR sidecar venv not found (skipping)." -ForegroundColor DarkYellow
    }
} else {
    Write-Host "[2/3] Offline OCR Sidecar (port 8001) is already running." -ForegroundColor Green
}

# 3. Start VIMS Rust Full-Stack Server on 0.0.0.0:3002
$rustOpen = Get-NetTCPConnection -LocalPort 3002 -State Listen -ErrorAction SilentlyContinue
if (-not $rustOpen) {
    $exe = Join-Path $rustRoot "target\debug\vims-api.exe"
    if (Test-Path $exe) {
        Write-Host "[3/3] Starting VIMS Full-Stack Rust App (port 3002)..." -ForegroundColor Yellow
        Start-Process -FilePath $exe -WorkingDirectory $rustRoot -WindowStyle Hidden
        Start-Sleep -Seconds 2
    } else {
        Write-Host "[3/3] Building & starting VIMS Rust App (first run)..." -ForegroundColor Yellow
        $mingwBin = "C:\Users\DEEKSH~1\AppData\Local\MICROS~1\WinGet\Packages\BRECHT~1.SOU\mingw64\bin"
        $env:Path = "$env:USERPROFILE\.cargo\bin;$mingwBin;$env:Path"
        Start-Process -FilePath "cargo" -ArgumentList "run --bin vims-api" -WorkingDirectory $rustRoot
        Start-Sleep -Seconds 5
    }
} else {
    Write-Host "[3/3] VIMS Full-Stack Rust App (port 3002) is already running." -ForegroundColor Green
}

# Detect current Wi-Fi IP
$wifiIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -like "*Wi-Fi*" -and $_.IPAddress -notlike "169.254.*" } | Select-Object -First 1 -ExpandProperty IPAddress)
if (-not $wifiIp) { $wifiIp = "127.0.0.1" }

Write-Host ""
Write-Host "ALL SERVICES ARE LIVE!" -ForegroundColor Green
Write-Host "  Laptop Portal Launcher : http://localhost:3002" -ForegroundColor White
Write-Host "  Attendee Event QR      : http://localhost:3002/e/techsummit-2026-demo" -ForegroundColor White
Write-Host "  Organiser Login        : http://localhost:3002/auth/organiser/login" -ForegroundColor White
Write-Host "  Super Admin Login      : http://localhost:3002/auth/super-admin/login" -ForegroundColor White
Write-Host ""
Write-Host "  Same Wi-Fi Phone URL   : http://$wifiIp`:3002" -ForegroundColor Cyan
Write-Host "  (For iPhone 5G/Camera HTTPS, run START_IPHONE_HTTPS.bat)" -ForegroundColor DarkGray
Write-Host ""

Start-Process "http://localhost:3002"
