#Requires -Version 5.1
$ErrorActionPreference = 'Stop'

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

$paths = @(
  (Join-Path $env:LOCALAPPDATA 'AlmahyAttendance'),
  (Join-Path $env:ProgramFiles 'AlmahyAttendance')
)

Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'AlmahyAttendance' -ErrorAction SilentlyContinue
if (Test-IsAdmin) {
  Remove-ItemProperty -Path 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'AlmahyAttendance' -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName 'AlmahyAttendance' -Confirm:$false -ErrorAction SilentlyContinue
}

Get-Process | Where-Object { $_.ProcessName -eq 'powershell' -and $_.MainWindowTitle -eq '' } | Out-Null
# Stop tray by killing our script hosts is risky — ask user to Exit from tray menu.

foreach ($p in $paths) {
  if (Test-Path $p) {
    Write-Host "Remove folder $p manually after Exit from tray (config may contain password)."
  }
}

Write-Host 'Startup registration removed. Exit the tray icon (right-click → Exit), then delete the install folder if you want.'
