@echo off
rem Starts S3aled on this computer. Close this window to stop it.
title S3aled
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
"%NODE%" --version >nul 2>&1
if errorlevel 1 (
  echo.
  echo   S3aled needs Node.js 22.13 or newer: https://nodejs.org
  echo   Install it, then open this file again.
  echo.
  pause
  exit /b 1
)
"%NODE%" start.mjs
echo.
echo   S3aled has stopped.
pause
