@echo off
title VIMS Events - iPhone HTTPS Tunnel (Keep Open While Using Phone)
echo ============================================================
echo   Starting VIMS Services + Live iPhone HTTPS Tunnel...
echo   Keep this window OPEN while scanning on your iPhone!
echo ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-vims-all.ps1"
echo.
echo Generating HTTPS link for iPhone (works on ANY Wi-Fi or 5G)...
echo Copy the https://....trycloudflare.com link below and add:
echo   Attendee Event QR : /e/techsummit-2026-demo
echo   Organiser Login   : /auth/organiser/login
echo   Super Admin Login : /auth/super-admin/login
echo.
npx --yes cloudflared tunnel --url http://127.0.0.1:3002
pause
