#Requires -Version 5.1
<# Pack light Almahy Attendance installer zip into public/downloads for the web desk. #>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$agent = Join-Path $root 'windows-attendance-agent'
$outDir = Join-Path $root 'public\downloads'
$zip = Join-Path $outDir 'AlmahyAttendance-Setup.zip'
$stage = Join-Path $env:TEMP ("AlmahyAttendance-Setup-" + [guid]::NewGuid().ToString('n'))

if (-not (Test-Path (Join-Path $agent 'AlmahyAttendance.exe'))) {
  Write-Host 'Building EXE first…'
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $agent 'Build-Exe.ps1')
}

New-Item -ItemType Directory -Force -Path $outDir | Out-Null
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$files = @(
  'AlmahyAttendance.exe',
  'AlmahyAttendance.ps1',
  'Install.bat',
  'Install-Admin.bat',
  'Install.ps1',
  'Uninstall.ps1',
  'Start-Hidden.vbs',
  'config.example.json',
  'README.md'
)
foreach ($f in $files) {
  $src = Join-Path $agent $f
  if (-not (Test-Path $src)) { throw "Missing $f — cannot pack installer." }
  Copy-Item $src (Join-Path $stage $f) -Force
}

# Starter config for install prompts (no real password)
Copy-Item (Join-Path $agent 'config.example.json') (Join-Path $stage 'config.json') -Force

if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
Remove-Item $stage -Recurse -Force

Copy-Item (Join-Path $agent 'AlmahyAttendance.exe') (Join-Path $outDir 'AlmahyAttendance.exe') -Force
$size = [math]::Round((Get-Item $zip).Length / 1KB)
$exeSize = [math]::Round((Get-Item (Join-Path $outDir 'AlmahyAttendance.exe')).Length / 1KB)
Write-Host "Packed: $zip ($size KB)"
Write-Host "Base app: $(Join-Path $outDir 'AlmahyAttendance.exe') ($exeSize KB)"
