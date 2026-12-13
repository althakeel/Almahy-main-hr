@echo off
cd /d "%~dp0"
echo Installing Almahy Attendance for this Windows user...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install.ps1"
echo.
if errorlevel 1 (
  echo Install did not finish. Read the message above.
) else (
  echo Install finished. You can close this window. The app stays hidden.
)
echo.
pause
