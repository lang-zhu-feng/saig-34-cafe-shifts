@echo off
setlocal
cd /d "%~dp0"
set "NODE=node.exe"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
"%NODE%" acceptance.cjs
set "STATUS=%errorlevel%"
if not defined SAIG_HEADLESS pause
exit /b %STATUS%
