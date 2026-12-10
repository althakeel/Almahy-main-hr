#Requires -Version 5.1
<#
  Install Almahy Attendance agent for Windows
  - Copies files to Program Files (or LocalAppData if not admin)
  - Registers Startup (current user, or all users when elevated)
  - Optionally creates a scheduled task at logon with highest privileges
#>
param(
  [switch]$AllUsers,
  [switch]$ScheduledTask
)

$ErrorActionPreference = 'Stop'
$Source = Split-Path -Parent $MyInvocation.MyCommand.Path

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Ensure-Admin {
  if (Test-IsAdmin) { return }
  Write-Host 'Requesting Administrator access…'
  $args = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  if ($AllUsers) { $args += ' -AllUsers' }
  if ($ScheduledTask) { $args += ' -ScheduledTask' }
  Start-Process powershell.exe -Verb RunAs -ArgumentList $args | Out-Null
  exit
}

if ($AllUsers -or $ScheduledTask) { Ensure-Admin }

$IsAdmin = Test-IsAdmin
if ($AllUsers -and -not $IsAdmin) { Ensure-Admin }

if ($AllUsers -and $IsAdmin) {
  $Dest = Join-Path $env:ProgramFiles 'AlmahyAttendance'
  $RunKey = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run'
  $RunName = 'AlmahyAttendance'
} else {
  $Dest = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance'
  $RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  $RunName = 'AlmahyAttendance'
  $AllUsers = $false
}

Write-Host "Installing to $Dest"
New-Item -ItemType Directory -Force -Path $Dest | Out-Null

$files = @(
  'AlmahyAttendance.ps1',
  'AlmahyAttendance.exe',
  'Start-Hidden.vbs',
  'config.example.json',
  'Install.ps1',
  'Uninstall.ps1',
  'README.md',
  'Build-Exe.ps1'
)
foreach ($f in $files) {
  $src = Join-Path $Source $f
  if (Test-Path $src) { Copy-Item $src (Join-Path $Dest $f) -Force }
}

$cfgDest = Join-Path $Dest 'config.json'
if (-not (Test-Path $cfgDest)) {
  Copy-Item (Join-Path $Dest 'config.example.json') $cfgDest -Force
}

$exe = Join-Path $Dest 'AlmahyAttendance.exe'
$vbs = Join-Path $Dest 'Start-Hidden.vbs'
if (Test-Path $exe) {
  $launchExe = $exe
  $launchArgs = ''
  $cmd = "`"$exe`""
  Write-Host 'Using AlmahyAttendance.exe for startup.'
} else {
  $launchExe = 'wscript.exe'
  $launchArgs = "`"$vbs`""
  $cmd = "wscript.exe `"$vbs`""
  Write-Host 'EXE not found — using Start-Hidden.vbs. Run Build-Exe.ps1 to create AlmahyAttendance.exe.'
}

if ($ScheduledTask -and $IsAdmin) {
  $taskName = 'AlmahyAttendance'
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  if ($launchArgs) {
    $action = New-ScheduledTaskAction -Execute $launchExe -Argument $launchArgs
  } else {
    $action = New-ScheduledTaskAction -Execute $launchExe
  }
  $trigger = New-ScheduledTaskTrigger -AtLogOn
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
  Write-Host "Scheduled task '$taskName' registered (runs at logon, highest privileges)."
} else {
  New-Item -Path $RunKey -Force | Out-Null
  Set-ItemProperty -Path $RunKey -Name $RunName -Value $cmd
  Write-Host "Startup entry set: $RunKey\$RunName"
}

Write-Host ''
Write-Host 'Next steps:'
Write-Host "1. Edit $cfgDest — set Firebase apiKey, staff email, password"
Write-Host '2. Agent will start at next sign-in (or run Start-Hidden.vbs now)'
Write-Host ''

$edit = Read-Host 'Open config.json now? (Y/n)'
if ($edit -ne 'n' -and $edit -ne 'N') {
  Start-Process notepad.exe $cfgDest
}

$runNow = Read-Host 'Start attendance agent now? (Y/n)'
if ($runNow -ne 'n' -and $runNow -ne 'N') {
  if (Test-Path $exe) { Start-Process $exe }
  else { Start-Process wscript.exe -ArgumentList "`"$vbs`"" }
}

Write-Host 'Done.'
if ($AllUsers) {
  Write-Host 'Installed for all users (Administrator).'
} else {
  Write-Host 'Installed for current user. Re-run with -AllUsers for machine-wide admin install:'
  Write-Host '  powershell -ExecutionPolicy Bypass -File Install.ps1 -AllUsers -ScheduledTask'
}
