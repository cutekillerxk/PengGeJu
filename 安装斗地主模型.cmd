@echo off
cd /d "%~dp0"
where.exe npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Install Node.js LTS first.
  pause
  exit /b 1
)
call npm.cmd run bots:ddz
if errorlevel 1 (
  echo Model setup failed. Offline rule bots remain available.
  pause
  exit /b 1
)
echo All three DouZero WP models are ready. Restart the server to enable them.
pause
