#Requires -Version 5.1
<#
  Optional: wrap the agent as a .exe using PS2EXE (small WinForms host).
  Run:  powershell -ExecutionPolicy Bypass -File Build-Exe.ps1
#>
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host 'Installing PS2EXE module (CurrentUser)…'
Install-PackageProvider -Name NuGet -Force -Scope CurrentUser | Out-Null
Install-Module -Name ps2exe -Force -Scope CurrentUser -AllowClobber

Import-Module ps2exe
$out = Join-Path $here 'AlmahyAttendance.exe'
Invoke-ps2exe `
  -inputFile (Join-Path $here 'AlmahyAttendance.ps1') `
  -outputFile $out `
  -noConsole `
  -title 'Almahy Attendance' `
  -description 'Almahy Staff PC attendance agent' `
  -company 'Almahy Legal Services' `
  -product 'Almahy Attendance' `
  -version '1.0.0.0'

Write-Host "Built: $out"
Write-Host 'Keep config.json next to the EXE (copy from config.example.json).'
