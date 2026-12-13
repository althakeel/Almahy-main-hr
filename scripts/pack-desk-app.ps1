#Requires -Version 5.1
<# Build AlmahyDesk.exe and pack public/downloads/AlmahyDesk-Setup.zip for the admin dashboard. #>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'windows-desk-app'
$outDir = Join-Path $root 'public\downloads'
$zip = Join-Path $outDir 'AlmahyDesk-Setup.zip'
$exe = Join-Path $app 'AlmahyDesk.exe'
$stage = Join-Path $env:TEMP ("AlmahyDesk-Setup-" + [guid]::NewGuid().ToString('n'))

if (-not (Get-Module -ListAvailable -Name ps2exe)) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Install-Module -Name ps2exe -Force -Scope CurrentUser -AllowClobber
}
Import-Module ps2exe -Force

if (Test-Path $exe) { Remove-Item $exe -Force }
Invoke-ps2exe `
  -inputFile (Join-Path $app 'AlmahyDesk.ps1') `
  -outputFile $exe `
  -iconFile (Join-Path $app 'almahy.ico') `
  -noConsole `
  -title 'Almahy Staff Desk' `
  -description 'Almahy Staff & Visa Desk admin dashboard' `
  -company 'Almahy Legal Services' `
  -product 'Almahy Staff Desk' `
  -version '1.0.0.0'

New-Item -ItemType Directory -Force -Path $outDir | Out-Null
New-Item -ItemType Directory -Force -Path $stage | Out-Null
foreach ($f in 'AlmahyDesk.exe', 'almahy.ico', 'Install-Desk.bat', 'Install-Desk.ps1', 'Uninstall-Desk.ps1') {
  Copy-Item (Join-Path $app $f) (Join-Path $stage $f) -Force
}

if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
Remove-Item $stage -Recurse -Force

$size = [math]::Round((Get-Item $zip).Length / 1KB)
Write-Host "Packed: $zip ($size KB)"
