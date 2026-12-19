@echo off
cd /d "%~dp0"
chcp 65001 >nul
node scripts\player-viewer.js
if errorlevel 1 pause
