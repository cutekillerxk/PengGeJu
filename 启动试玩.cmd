@echo off
cd /d "%~dp0"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
 echo Install Node.js LTS from https://nodejs.org/ first.
 pause
 exit /b 1
)
if not exist "node_modules\node-sqlite3-wasm\package.json" (
 call npm.cmd ci
 if errorlevel 1 goto failed
)
if not exist "web\app.js" (
 node scripts\build.js
 if errorlevel 1 goto failed
)
node server\index.js
if not errorlevel 1 exit /b 0
:failed
echo Check the messages above. If port 8788 is in use, try http://127.0.0.1:8788
pause
exit /b 1
