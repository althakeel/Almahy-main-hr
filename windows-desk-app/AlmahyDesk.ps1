#Requires -Version 5.1
<#
  Almahy Staff & Visa Desk — opens the admin dashboard in its own app window
  (Edge or Chrome app mode, normal browser profile so the login is remembered).
#>
$Url = 'https://office.almahy.com/?desk=1'

function Get-DefaultBrowserExe {
  $prog = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice' -ErrorAction SilentlyContinue).ProgId
  if (-not $prog) { return $null }
  foreach ($root in @('HKCU:\Software\Classes', 'HKLM:\Software\Classes')) {
    $key = Join-Path $root "$prog\shell\open\command"
    if (-not (Test-Path $key)) { continue }
    $cmd = (Get-ItemProperty $key -ErrorAction SilentlyContinue).'(default)'
    if ($cmd -match '"([^"]+\.exe)"') { return $Matches[1] }
    if ($cmd -match '^([^\s]+\.exe)') { return $Matches[1] }
  }
  return $null
}

$browser = Get-DefaultBrowserExe
$isChromium = $browser -and ($browser -match 'chrome\.exe|msedge\.exe') -and (Test-Path $browser)

if ($isChromium) {
  # Same browser profile that is already signed in to Google. No separate app profile.
  Start-Process -FilePath $browser -ArgumentList "--app=$Url", '--start-maximized'
} else {
  Start-Process $Url
}
