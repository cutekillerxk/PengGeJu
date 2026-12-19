@echo off
cd /d "%~dp0"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js LTS first.
  pause
  exit /b 1
)
node scripts\install-model.js
if errorlevel 1 (
  echo Model download failed. Local rule bots remain available.
  pause
  exit /b 1
)
echo Model ready. It will be used on the next server start.
pause
