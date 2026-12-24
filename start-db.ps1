$ErrorActionPreference = "Stop"
$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$pgData = Join-Path $root ".pgdata"
$pgLog = Join-Path $root "pg.log"

$portOpen = Get-NetTCPConnection -LocalPort 5434 -State Listen -ErrorAction SilentlyContinue
if (-not $portOpen) {
    Write-Host "Starting local PostgreSQL 17 (event_vims_se) on 127.0.0.1:5434..." -ForegroundColor Cyan
    & "$pgBin\pg_ctl.exe" -D $pgData -l $pgLog -o "-p 5434 -h 127.0.0.1" start
    Start-Sleep -Seconds 2
} else {
    Write-Host "PostgreSQL 17 (event_vims_se) is already running on 127.0.0.1:5434." -ForegroundColor Green
}
