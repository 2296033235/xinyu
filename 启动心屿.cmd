@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "XY_MODE=demo"
set "XY_DATA=%~dp0.local"
if not defined PORT set "PORT=4277"
if exist "runtime\node.exe" (
  "runtime\node.exe" "server\main.mjs"
) else (
  node "server\main.mjs"
)
if errorlevel 1 pause
