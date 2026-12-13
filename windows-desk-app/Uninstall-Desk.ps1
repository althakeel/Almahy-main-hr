#Requires -Version 5.1
$AppName = 'Almahy Staff Desk'
Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk") -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) "$AppName.lnk") -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:LOCALAPPDATA 'AlmahyDesk') -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Almahy Staff Desk removed.'
