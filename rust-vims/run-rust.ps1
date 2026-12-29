$ErrorActionPreference = "Stop"
$mingwBin = "C:\Users\DEEKSH~1\AppData\Local\MICROS~1\WinGet\Packages\BRECHT~1.SOU\mingw64\bin"
$env:Path = "$env:USERPROFILE\.cargo\bin;$mingwBin;$env:Path"

# Ensure local PostgreSQL 17 (event_vims_se on 127.0.0.1:5434) is running
$startDb = Join-Path (Split-Path -Parent $PSScriptRoot) "start-db.ps1"
if (Test-Path $startDb) {
    & $startDb
}

Set-Location $PSScriptRoot
$exe = Join-Path $PSScriptRoot "target\debug\vims-api.exe"
if (Test-Path $exe) {
    Write-Host "Launching VIMS 100% Full-Stack Rust server (http://localhost:3002)..." -ForegroundColor Green
    & $exe
} else {
    cargo run --bin vims-api
}
