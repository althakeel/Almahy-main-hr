#Requires -Version 5.1
<# Installs Almahy Desk for this Windows user: Desktop + Start menu shortcuts. No admin needed. #>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms | Out-Null

$Source = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Dest = Join-Path $env:LOCALAPPDATA 'AlmahyDesk'
$AppName = 'Almahy Staff Desk'

try {
  $exeSrc = Join-Path $Source 'AlmahyDesk.exe'
  if (-not (Test-Path $exeSrc)) { throw 'AlmahyDesk.exe is missing. Unzip the whole AlmahyDesk-Setup.zip first.' }

  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  foreach ($f in 'AlmahyDesk.exe', 'almahy.ico', 'Uninstall-Desk.ps1') {
    $p = Join-Path $Source $f
    if (Test-Path $p) { Copy-Item $p (Join-Path $Dest $f) -Force }
  }

  $exe = Join-Path $Dest 'AlmahyDesk.exe'
  $ico = Join-Path $Dest 'almahy.ico'
  $shell = New-Object -ComObject WScript.Shell
  $targets = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"),
    (Join-Path ([Environment]::GetFolderPath('Programs')) "$AppName.lnk")
  )
  foreach ($lnkPath in $targets) {
    $lnk = $shell.CreateShortcut($lnkPath)
    $lnk.TargetPath = $exe
    $lnk.WorkingDirectory = $Dest
    $lnk.Description = 'Almahy Staff & Visa Desk (admin dashboard)'
    if (Test-Path $ico) { $lnk.IconLocation = "$ico,0" }
    $lnk.Save()
  }

  Start-Process -FilePath $exe -WorkingDirectory $Dest
  [Windows.Forms.MessageBox]::Show(
    "Almahy Staff Desk is installed.`n`nOpen it any time from the Desktop or Start menu shortcut '$AppName'.",
    'Almahy Desk', 'OK', 'Information') | Out-Null
} catch {
  [Windows.Forms.MessageBox]::Show("$_", 'Almahy Desk', 'OK', 'Error') | Out-Null
  exit 1
}
