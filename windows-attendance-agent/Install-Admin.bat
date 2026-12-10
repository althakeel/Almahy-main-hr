@echo off
:: Double-click to install with Administrator access (all users + logon task)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0Install.ps1\" -AllUsers -ScheduledTask'"
