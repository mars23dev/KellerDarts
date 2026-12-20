@echo off
chcp 65001 >nul
title KellerDarts Server

where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js was not found!
    echo Please install Node.js LTS from https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo Starting KellerDarts Server...
echo If your device cannot reach the page:
echo   - Make sure PC and your device are on the same Wi-Fi network.
echo   - Allow Node.js / TCP port 8080 in Windows Firewall (Private networks).
echo.

node "%~dp0windows-server\server.js" 8080
pause
