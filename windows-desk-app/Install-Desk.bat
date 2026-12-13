@echo off
:: Double-click to install Almahy Staff Desk (Desktop + Start menu shortcuts). No admin needed.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Desk.ps1"
if errorlevel 1 pause
