@echo off
title VIMS Events - Flutter UI Server (Port 3003)
echo Starting VIMS Events Flutter UI on http://localhost:3003 ...
echo (Connects directly to Rust Backend on http://localhost:3002/api/v1)
start http://localhost:3003
node "%~dp0serve-web.js"
pause
