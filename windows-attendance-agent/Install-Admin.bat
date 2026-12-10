@echo off
:: Double-click: install for all users (Administrator) + logon task + start hidden
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0Install.ps1\" -AllUsers -ScheduledTask' -Wait"
if errorlevel 1 pause
