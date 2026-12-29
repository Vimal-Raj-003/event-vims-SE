@echo off
title VIMS Events - Enable Auto-Start on Windows Boot
echo Installing VIMS Events 100%% Rust Auto-Start into Windows Startup folder...
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_PATH=%STARTUP_DIR%\VIMS_Events_Rust_AutoStart.vbs"
set "PS_SCRIPT=%~dp0start-vims-all.ps1"

(
echo Set WshShell = CreateObject("WScript.Shell"^)
echo WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""%PS_SCRIPT%""", 0, False
) > "%VBS_PATH%"

echo.
echo SUCCESS! VIMS Events (PostgreSQL + OCR + Rust Server) will now
echo start AUTOMATICALLY every time you turn on your laptop!
echo Startup entry: %VBS_PATH%
echo.
pause
