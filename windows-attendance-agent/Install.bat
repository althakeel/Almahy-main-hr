@echo off
cd /d "%~dp0"
net session >nul 2>&1
if not %errorlevel%==0 (
  echo Almahy Attendance must run as administrator so it can track this laptop.
  echo Approve the Windows prompt. The install continues in the next window.
  echo.
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0Install.ps1\" -AllUsers -ScheduledTask' -Wait"
  echo.
  echo If you chose Yes, the install finished in the administrator window.
  echo.
  pause
  exit /b
)
echo Installing Almahy Attendance for this PC...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install.ps1" -AllUsers -ScheduledTask
echo.
if errorlevel 1 (
  echo Install did not finish. Read the message above.
) else (
  echo Install finished. You can close this window. The app stays hidden.
)
echo.
pause
