#Requires -Version 5.1
<#
  Build AlmahyAttendance.exe (no console) next to this script.
  Requires: PowerShell 5.1+, internet once for PS2EXE module.
#>
$ErrorActionPreference = 'Stop'
$here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }

Write-Host 'Installing / updating PS2EXE (CurrentUser)…'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Install-PackageProvider -Name NuGet -Force -Scope CurrentUser -ErrorAction SilentlyContinue | Out-Null
Set-PSRepository -Name PSGallery -InstallationPolicy Trusted -ErrorAction SilentlyContinue
Install-Module -Name ps2exe -Force -Scope CurrentUser -AllowClobber -ErrorAction Stop
Import-Module ps2exe -Force

$out = Join-Path $here 'AlmahyAttendance.exe'
if (Test-Path $out) { Remove-Item $out -Force }

Write-Host 'Compiling EXE…'
$icon = Join-Path (Split-Path -Parent $here) 'windows-desk-app\almahy.ico'
Invoke-ps2exe `
  -inputFile (Join-Path $here 'AlmahyAttendance.ps1') `
  -outputFile $out `
  -iconFile $icon `
  -noConsole `
  -title 'Almahy Attendance' `
  -description 'Almahy Staff PC attendance — Firebase connected' `
  -company 'Almahy Legal Services' `
  -product 'Almahy Attendance' `
  -version '1.5.0.0' `
  -STA `
  -requireAdmin:$false

if (-not (Test-Path (Join-Path $here 'config.json'))) {
  Copy-Item (Join-Path $here 'config.example.json') (Join-Path $here 'config.json') -Force
  Write-Host 'Created config.json from example — set staff email/password before running.'
}

Write-Host ''
Write-Host "Built: $out"
Write-Host 'Keep config.json beside the EXE. Double-click AlmahyAttendance.exe to run.'
Write-Host 'Tray menu → Test Firebase + sheet link to verify connection.'
