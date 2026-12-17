#Requires -Version 5.1
<#
  Almahy Staff Attendance — lightweight hidden Windows agent
  Install once → enter desk email/password once → runs until uninstall.
  Employee mode (default):
    - No windows / no balloons
    - Tiny tray icon (or fully hidden)
    - Laptop / Windows unlock or open  → check-in (sign in)
    - Laptop lock / sleep / close / logoff → check-out (sign out)
    - Same day return after check-out → clear out (back from break), keep first in
    - Optional office end-time check-out
  Admin mode: full tray menu for IT testing
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Security

# Works for .ps1 and PS2EXE .exe (StrictMode: MyCommand.Path may not exist)
if ($PSScriptRoot) {
  $ScriptDir = $PSScriptRoot
} elseif (
  $null -ne $MyInvocation.MyCommand -and
  $null -ne $MyInvocation.MyCommand.PSObject.Properties['Path'] -and
  $MyInvocation.MyCommand.Path
) {
  $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
} else {
  try {
    $ScriptDir = [System.IO.Path]::GetDirectoryName(
      [System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
    )
  } catch {
    $ScriptDir = (Get-Location).Path
  }
}
$ConfigPath = Join-Path $ScriptDir 'config.json'
$TokenPath = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\session.json'
$StatePath = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\state.json'
$LogPath = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\agent.log'

New-Item -ItemType Directory -Force -Path (Split-Path $TokenPath) | Out-Null

function Write-Log([string]$Msg) {
  try {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $Msg"
    Add-Content -Path $LogPath -Value $line -Encoding UTF8 -ErrorAction SilentlyContinue
  } catch { }
}

function Get-OwnExePath {
  try {
    $path = [System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
    if ($path -and $path -like '*.exe') { return $path }
  } catch { }
  return $null
}

function Read-PersonalExe([string]$ExePath) {
  $marker = [Text.Encoding]::ASCII.GetBytes('<<<ALMAHYCFG1>>>')
  $fs = $null
  try {
    $fs = New-Object System.IO.FileStream(
      $ExePath,
      [System.IO.FileMode]::Open,
      [System.IO.FileAccess]::Read,
      [System.IO.FileShare]::ReadWrite
    )
    $len = $fs.Length
    if ($len -lt ($marker.Length + 2)) { return $null }
    $window = [int64]262144
    if ($window -gt $len) { $window = $len }
    $buf = New-Object byte[] $window
    [void]$fs.Seek(-$window, [System.IO.SeekOrigin]::End)
    [void]$fs.Read($buf, 0, [int]$window)
    $at = -1
    for ($i = $buf.Length - $marker.Length; $i -ge 0; $i--) {
      $ok = $true
      for ($j = 0; $j -lt $marker.Length; $j++) {
        if ($buf[$i + $j] -ne $marker[$j]) { $ok = $false; break }
      }
      if ($ok) { $at = $i; break }
    }
    if ($at -lt 0) { return $null }
    $jsonBytes = New-Object byte[] ($buf.Length - $at - $marker.Length)
    [Array]::Copy($buf, $at + $marker.Length, $jsonBytes, 0, $jsonBytes.Length)
    $json = [Text.Encoding]::UTF8.GetString($jsonBytes).Trim()
    if (-not $json.StartsWith('{')) { return $null }
    return @{ Json = $json; Cut = ($len - $window + $at) }
  } catch {
    return $null
  } finally {
    if ($fs) { $fs.Dispose() }
  }
}

function Install-PersonalExe([string]$ExePath, [int64]$Cut, [string]$Json) {
  $cfg = $Json | ConvertFrom-Json
  function Read-Cfg([string]$Name) {
    $prop = $cfg.PSObject.Properties[$Name]
    if ($null -eq $prop -or $null -eq $prop.Value) { return '' }
    return [string]$prop.Value
  }
  $who = Read-Cfg 'staffName'
  $email = Read-Cfg 'email'
  $code = Read-Cfg 'staffCode'
  if (-not $who) { $who = $email }
  $label = if ($code) { "$who ($code)" } else { $who }
  if (-not $email -or $email -match 'example\.com|company\.com|staff@company') {
    [Windows.Forms.MessageBox]::Show(
      'This file is not set up for a staff member. On the desk, download the app for that person.',
      'Almahy Attendance',
      'OK',
      'Error'
    ) | Out-Null
    exit 1
  }
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($id)
  $isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdmin) {
    try {
      Start-Process -FilePath $ExePath -Verb RunAs -Wait | Out-Null
    } catch {
      [Windows.Forms.MessageBox]::Show(
        "Choose Yes on the Windows prompt so this laptop can be set up for $label.",
        'Almahy Attendance',
        'OK',
        'Information'
      ) | Out-Null
      exit 1
    }
    exit 0
  }
  $dest = Join-Path $env:ProgramFiles 'AlmahyAttendance'
  try {
    $me = $PID
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
      $_.ProcessId -ne $me -and (
        $_.Name -eq 'AlmahyAttendance.exe' -or ($_.CommandLine -and $_.CommandLine -like '*AlmahyAttendance.ps1*')
      )
    } | ForEach-Object {
      Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 400
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    $outExe = Join-Path $dest 'AlmahyAttendance.exe'
    $inputStream = $null
    $outputStream = $null
    try {
      $inputStream = New-Object System.IO.FileStream(
        $ExePath,
        [System.IO.FileMode]::Open,
        [System.IO.FileAccess]::Read,
        [System.IO.FileShare]::ReadWrite
      )
      $outputStream = New-Object System.IO.FileStream(
        $outExe,
        [System.IO.FileMode]::Create,
        [System.IO.FileAccess]::Write,
        [System.IO.FileShare]::Read
      )
      $left = $Cut
      $chunk = New-Object byte[] 65536
      while ($left -gt 0) {
        $take = 65536
        if ($take -gt $left) { $take = [int]$left }
        $n = $inputStream.Read($chunk, 0, $take)
        if ($n -le 0) { break }
        $outputStream.Write($chunk, 0, $n)
        $left -= $n
      }
    } finally {
      if ($outputStream) { $outputStream.Dispose() }
      if ($inputStream) { $inputStream.Dispose() }
    }
    [System.IO.File]::WriteAllText((Join-Path $dest 'config.json'), $Json)
    $vbs = @(
      'Set sh = CreateObject("WScript.Shell")',
      'Set fso = CreateObject("Scripting.FileSystemObject")',
      'dir = fso.GetParentFolderName(WScript.ScriptFullName)',
      'exe = dir & "\AlmahyAttendance.exe"',
      'sh.Run """" & exe & """", 0, False'
    ) -join "`r`n"
    [System.IO.File]::WriteAllText((Join-Path $dest 'Start-Hidden.vbs'), $vbs)
    $vbsPath = Join-Path $dest 'Start-Hidden.vbs'
    $cmd = "wscript.exe //B //Nologo `"$vbsPath`""
    foreach ($runKey in @(
      'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run',
      'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    )) {
      New-Item -Path $runKey -Force | Out-Null
      Set-ItemProperty -Path $runKey -Name 'AlmahyAttendance' -Value $cmd
    }
    try {
      Unregister-ScheduledTask -TaskName 'AlmahyAttendance' -Confirm:$false -ErrorAction SilentlyContinue
      $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "//B //Nologo `"$vbsPath`"" -WorkingDirectory $dest
      $atLogon = New-ScheduledTaskTrigger -AtLogOn
      $watch = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration ([TimeSpan]::MaxValue)
      $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -Hidden
      $taskPrincipal = New-ScheduledTaskPrincipal -GroupId 'S-1-5-32-545' -RunLevel Limited
      Register-ScheduledTask -TaskName 'AlmahyAttendance' -Action $action -Trigger @($atLogon, $watch) -Principal $taskPrincipal -Settings $settings -Force | Out-Null
    } catch {
      Write-Log "Scheduled task was not created: $_"
    }
    Start-Process -FilePath 'wscript.exe' -ArgumentList "//B //Nologo `"$vbsPath`"" -WorkingDirectory $dest -WindowStyle Hidden
    [Windows.Forms.MessageBox]::Show(
      "This laptop is set up for $label.`n`nIt stays hidden. Opening the laptop signs $who in. Locking or closing it signs them out.",
      'Almahy Attendance',
      'OK',
      'Information'
    ) | Out-Null
    exit 0
  } catch {
    [Windows.Forms.MessageBox]::Show(
      "The app for $label did not install.`n`n$_",
      'Almahy Attendance',
      'OK',
      'Error'
    ) | Out-Null
    exit 1
  }
}

$ownExe = Get-OwnExePath
if ($ownExe) {
  $personal = Read-PersonalExe $ownExe
  if ($personal) {
    Install-PersonalExe $ownExe ([int64]$personal.Cut) ([string]$personal.Json)
  }
}

# Firestore JSON often omits a field. StrictMode throws if that property is read directly.
function Get-Prop($Obj, [string]$Name) {
  if ($null -eq $Obj -or [string]::IsNullOrEmpty($Name)) { return $null }
  if ($Obj -is [System.Collections.IDictionary]) {
    if ($Obj.Contains($Name)) { return $Obj[$Name] }
    return $null
  }
  $prop = $Obj.PSObject.Properties[$Name]
  if ($null -eq $prop) { return $null }
  return $prop.Value
}

function Get-MapFields($Node) {
  return Get-Prop (Get-Prop $Node 'mapValue') 'fields'
}

function Get-StringField($Node, [string]$Name) {
  $value = Get-Prop (Get-Prop $Node $Name) 'stringValue'
  if ($null -eq $value -or $value -eq '') { return $null }
  return [string]$value
}

function Find-DownloadedZip([string]$Dir) {
  $name = $null
  if ($Dir -match '\\Temp\\[^\\]*_(.+\.zip)(?:\.[^\\]+)?$') { $name = $Matches[1] }
  if (-not $name) { return $null }
  $roots = @(
    (Join-Path $env:USERPROFILE 'Downloads'),
    [Environment]::GetFolderPath('Desktop'),
    [Environment]::GetFolderPath('MyDocuments')
  )
  foreach ($root in $roots) {
    if (-not $root -or -not (Test-Path $root)) { continue }
    $hit = Get-ChildItem -Path $root -Filter $name -Recurse -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}

# Double-clicking the app inside the zip only unpacks this file. Pull the whole zip out, then install.
if ($ScriptDir -match '\\Temp\\' -and $ScriptDir -match '\.zip') {
  $zipFile = Find-DownloadedZip $ScriptDir
  if (-not $zipFile) {
    [Windows.Forms.MessageBox]::Show(
      "This was opened from inside the zip, so the setup files were left behind.`n`nClick Extract all, open the new folder, then double-click Install.bat.",
      'Almahy Attendance',
      'OK',
      'Error'
    ) | Out-Null
    exit 1
  }
  $package = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\package'
  if (Test-Path $package) { Remove-Item $package -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $package | Out-Null
  Expand-Archive -Path $zipFile -DestinationPath $package -Force
  $bat = Join-Path $package 'Install.bat'
  if (Test-Path $bat) {
    Start-Process -FilePath $bat -WorkingDirectory $package
  } else {
    Start-Process -FilePath (Join-Path $package 'AlmahyAttendance.exe') -WorkingDirectory $package
  }
  exit 0
}

# Only one background instance
$script:SingleInstance = $null
try {
  $created = $false
  $script:SingleInstance = New-Object System.Threading.Mutex($true, 'Global\AlmahyAttendanceAgent', [ref]$created)
  if (-not $created) {
    Write-Log 'Another Almahy Attendance instance is already running — exiting.'
    if ($ScriptDir -match '\\Temp\\' -and $ScriptDir -match '\.zip') {
      [Windows.Forms.MessageBox]::Show(
        "Unzip the download first. Click Extract all, open that folder, then double-click Install.bat. Do not open the app from inside the zip.",
        'Almahy Attendance',
        'OK',
        'Information'
      ) | Out-Null
    }
    exit 0
  }
} catch { }

function Get-DubaiNow {
  try {
    return [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId((Get-Date).ToUniversalTime(), 'Arabian Standard Time')
  } catch {
    return (Get-Date).ToUniversalTime().AddHours(4)
  }
}

function Get-TodayParts {
  $d = Get-DubaiNow
  return @{
    Date = $d.ToString('yyyy-MM-dd')
    Ym   = $d.ToString('yyyy-MM')
    Dd   = $d.ToString('dd')
    Hm   = $d.ToString('HH:mm')
    Iso  = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
  }
}

function Protect-String([string]$Plain) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($Plain)
  $prot = [Security.Cryptography.ProtectedData]::Protect(
    $bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser
  )
  return [Convert]::ToBase64String($prot)
}

function Unprotect-String([string]$B64) {
  if ([string]::IsNullOrWhiteSpace($B64)) { return $null }
  $bytes = [Convert]::FromBase64String($B64)
  $plain = [Security.Cryptography.ProtectedData]::Unprotect(
    $bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser
  )
  return [Text.Encoding]::UTF8.GetString($plain)
}

function Test-OpenedInsideZip([string]$Dir) {
  return ($Dir -match '\\Temp\\' -and $Dir -match '\.zip')
}

function Write-DefaultConfig([string]$Path) {
  @'
{
  "apiKey": "AIzaSyDRBo7bLNf0tY8p8OcOwpAwAmKuAUgHUL8",
  "projectId": "almahy-hr-systems",
  "authDomain": "almahy-hr-systems.firebaseapp.com",
  "email": "staff@company.com",
  "password": "their-desk-password",
  "appUrl": "https://office.almahy.com",
  "mode": "employee",
  "silent": true,
  "hideTray": true,
  "autoCheckInOnStart": true,
  "autoCheckOutOnExit": true,
  "sessionFollowLaptop": true,
  "resumeAfterBreak": true,
  "breakHours": 5,
  "autoCheckOutAt": "",
  "timezone": "Asia/Dubai"
}
'@ | Set-Content -Path $Path -Encoding UTF8
}

function Read-Config {
  if (-not (Test-Path $ConfigPath)) {
    if (Test-OpenedInsideZip $ScriptDir) {
      throw "Unzip the download first. In the zip window click Extract all, open that folder, then double-click Install.bat. Do not open AlmahyAttendance from inside the zip."
    }
    $example = Join-Path $ScriptDir 'config.example.json'
    if (Test-Path $example) {
      Copy-Item $example $ConfigPath -Force
    } else {
      Write-DefaultConfig $ConfigPath
    }
    Write-Log 'No personal config — ask for a desk download'
    [Windows.Forms.MessageBox]::Show(
      "This copy is not set up for anyone.`n`nOn the staff desk, choose Download my laptop app. That file already has this person's email and password.",
      'Almahy Attendance',
      'OK',
      'Information'
    ) | Out-Null
    exit 1
  }
  $cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
  if (-not $cfg.apiKey -or $cfg.apiKey -like 'YOUR_*') {
    throw 'Set apiKey in config.json'
  }
  $hasSetup = ($cfg.PSObject.Properties['setupToken'] -and $cfg.setupToken) -or ($cfg.PSObject.Properties['refreshToken'] -and $cfg.refreshToken)
  $hasSession = Test-Path $TokenPath
  $placeholderPass = (-not $cfg.password -or $cfg.password -eq 'set-on-first-run-or-here' -or $cfg.password -eq 'CHANGE_ME' -or $cfg.password -eq 'their-desk-password')
  if (-not $hasSetup -and -not $hasSession -and (-not $cfg.email -or $placeholderPass)) {
    throw "This copy is not set up for anyone. On the staff desk, choose Download my laptop app. That file already has this person's email and password."
  }
  if (-not $cfg.projectId) { $cfg | Add-Member projectId 'almahy-hr-systems' -Force }
  if (-not $cfg.PSObject.Properties['mode']) { $cfg | Add-Member mode 'employee' -Force }
  if (-not $cfg.PSObject.Properties['autoCheckInOnStart']) { $cfg | Add-Member autoCheckInOnStart $true -Force }
  if (-not $cfg.PSObject.Properties['autoCheckOutOnExit']) { $cfg | Add-Member autoCheckOutOnExit $true -Force }
  if (-not $cfg.PSObject.Properties['autoCheckOutAt']) { $cfg | Add-Member autoCheckOutAt '' -Force }
  if (-not $cfg.PSObject.Properties['sessionFollowLaptop']) { $cfg | Add-Member sessionFollowLaptop $true -Force }
  if (-not $cfg.PSObject.Properties['resumeAfterBreak']) { $cfg | Add-Member resumeAfterBreak $true -Force }
  if (-not $cfg.PSObject.Properties['breakHours']) { $cfg | Add-Member breakHours 5 -Force }
  # Employee installs run fully behind the scenes by default
  if (-not $cfg.PSObject.Properties['hideTray']) {
    $cfg | Add-Member hideTray ($cfg.mode -ne 'admin') -Force
  }
  if (-not $cfg.PSObject.Properties['silent']) { $cfg | Add-Member silent $true -Force }
  return $cfg
}

function Save-Session($Session) {
  $payload = @{
    idToken      = Protect-String $Session.idToken
    refreshToken = Protect-String $Session.refreshToken
    localId      = $Session.localId
    email        = $Session.email
    expiresAt    = $Session.expiresAt
  } | ConvertTo-Json
  Set-Content -Path $TokenPath -Value $payload -Encoding UTF8
}

function Load-Session {
  if (-not (Test-Path $TokenPath)) { return $null }
  try {
    $raw = Get-Content $TokenPath -Raw | ConvertFrom-Json
    return @{
      idToken      = Unprotect-String $raw.idToken
      refreshToken = Unprotect-String $raw.refreshToken
      localId      = $raw.localId
      email        = $raw.email
      expiresAt    = [datetime]$raw.expiresAt
    }
  } catch { return $null }
}

function Clear-SetupToken($Cfg) {
  $changed = $false
  if ($Cfg.PSObject.Properties['setupToken'] -and $Cfg.setupToken) {
    $Cfg.setupToken = ''
    $changed = $true
  }
  if ($Cfg.PSObject.Properties['refreshToken'] -and $Cfg.refreshToken) {
    $Cfg.refreshToken = ''
    $changed = $true
  }
  if ($changed) {
    ($Cfg | ConvertTo-Json -Depth 6) | Set-Content -Path $ConfigPath -Encoding UTF8
  }
}

function Invoke-FirebaseSignIn($Cfg) {
  if ($Cfg.PSObject.Properties['setupToken'] -and $Cfg.setupToken) {
    $url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=$($Cfg.apiKey)"
    $body = @{ token = $Cfg.setupToken; returnSecureToken = $true } | ConvertTo-Json
    $r = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $body
    $lookupUrl = "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=$($Cfg.apiKey)"
    $who = Invoke-RestMethod -Method Post -Uri $lookupUrl -ContentType 'application/json' -Body (@{ idToken = $r.idToken } | ConvertTo-Json)
    $user = $who.users[0]
    $session = @{
      idToken      = $r.idToken
      refreshToken = $r.refreshToken
      localId      = $user.localId
      email        = if ($user.email) { $user.email } else { $Cfg.email }
      expiresAt    = (Get-Date).AddSeconds([int]$r.expiresIn - 60)
    }
    Save-Session $session
    Clear-SetupToken $Cfg
    return $session
  }
  if ($Cfg.PSObject.Properties['refreshToken'] -and $Cfg.refreshToken) {
    $url = "https://securetoken.googleapis.com/v1/token?key=$($Cfg.apiKey)"
    $body = "grant_type=refresh_token&refresh_token=$([uri]::EscapeDataString($Cfg.refreshToken))"
    $r = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/x-www-form-urlencoded' -Body $body
    $session = @{
      idToken      = $r.id_token
      refreshToken = $r.refresh_token
      localId      = $r.user_id
      email        = $Cfg.email
      expiresAt    = (Get-Date).AddSeconds([int]$r.expires_in - 60)
    }
    Save-Session $session
    Clear-SetupToken $Cfg
    return $session
  }
  $url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=$($Cfg.apiKey)"
  $body = @{ email = $Cfg.email; password = $Cfg.password; returnSecureToken = $true } | ConvertTo-Json
  $r = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $body
  $session = @{
    idToken      = $r.idToken
    refreshToken = $r.refreshToken
    localId      = $r.localId
    email        = $r.email
    expiresAt    = (Get-Date).AddSeconds([int]$r.expiresIn - 60)
  }
  Save-Session $session
  return $session
}

function Refresh-Session($Cfg, $Session) {
  if ($Session -and $Session.expiresAt -gt (Get-Date).AddMinutes(2)) { return $Session }
  if (-not $Session -or -not $Session.refreshToken) { return Invoke-FirebaseSignIn $Cfg }
  $url = "https://securetoken.googleapis.com/v1/token?key=$($Cfg.apiKey)"
  $body = "grant_type=refresh_token&refresh_token=$([uri]::EscapeDataString($Session.refreshToken))"
  try {
    $r = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/x-www-form-urlencoded' -Body $body
    $Session.idToken = $r.id_token
    $Session.refreshToken = $r.refresh_token
    $Session.localId = $r.user_id
    $Session.expiresAt = (Get-Date).AddSeconds([int]$r.expires_in - 60)
    Save-Session $Session
    return $Session
  } catch {
    return Invoke-FirebaseSignIn $Cfg
  }
}

function Get-AttDoc($Cfg, $Session, $Ym) {
  $path = "projects/$($Cfg.projectId)/databases/(default)/documents/portal/$($Session.localId)/att/$Ym"
  $url = "https://firestore.googleapis.com/v1/$path"
  try {
    return Invoke-RestMethod -Method Get -Uri $url -Headers @{ Authorization = "Bearer $($Session.idToken)" }
  } catch {
    if ($_.Exception.Response.StatusCode.value__ -eq 404) { return $null }
    throw
  }
}

function Get-DayPunch($Doc, $Dd) {
  $days = Get-MapFields (Get-Prop (Get-Prop $Doc 'fields') 'days')
  $day = Get-MapFields (Get-Prop $days $Dd)
  if (-not $day) { return @{ In = $null; Out = $null; Source = '—' } }
  foreach ($pair in @(
    @{ Key = 'fix'; Source = 'HR' },
    @{ Key = 'pc'; Source = 'Computer' },
    @{ Key = 'man'; Source = 'Manual' }
  )) {
    $block = Get-MapFields (Get-Prop $day $pair.Key)
    if (-not $block) { continue }
    $bin = Get-StringField $block 'in'
    $bout = Get-StringField $block 'out'
    if ($bin -or $bout) {
      return @{ In = $bin; Out = $bout; Source = $pair.Source }
    }
  }
  return @{ In = $null; Out = $null; Source = '—' }
}

function Get-PcRawFields($Doc, [string]$Dd) {
  $days = Get-MapFields (Get-Prop (Get-Prop $Doc 'fields') 'days')
  $day = Get-MapFields (Get-Prop $days $Dd)
  return Get-MapFields (Get-Prop $day 'pc')
}

function Set-PcPunch($Cfg, $Session, $Kind) {
  $t = Get-TodayParts
  $doc = Get-AttDoc $Cfg $Session $t.Ym
  $punch = Get-DayPunch $doc $t.Dd
  $raw = Get-PcRawFields $doc $t.Dd
  $prevIn = Get-StringField $raw 'in'
  if (-not $prevIn) { $prevIn = $punch.In }
  $prevInAt = Get-StringField $raw 'inAt'

  if ($Kind -eq 'in') {
    $breakHours = 5
    if ($Cfg.PSObject.Properties['breakHours'] -and $Cfg.breakHours) { $breakHours = [double]$Cfg.breakHours }
    if ($prevIn -and $punch.Out -and [bool]$Cfg.resumeAfterBreak) {
      if (Test-WithinBreakHours $raw $breakHours) { $Kind = 'resume' }
      else {
        return @{ Ok = $true; Message = "Signed out at $($punch.Out). Away more than $breakHours hours, so this stays a sign-out."; Punch = $punch; Skipped = $true }
      }
    } elseif ($prevIn -and -not $punch.Out) {
      return @{ Ok = $true; Message = "Already signed in at $prevIn"; Punch = $punch; Skipped = $true }
    } elseif ($prevIn -and $punch.Out -and -not [bool]$Cfg.resumeAfterBreak) {
      return @{ Ok = $true; Message = "Already checked out at $($punch.Out) (break resume off)"; Punch = $punch; Skipped = $true }
    }
  }
  if ($Kind -eq 'out') {
    if (-not $prevIn) { return @{ Ok = $false; Message = 'No check-in today'; Punch = $punch; Skipped = $true } }
    if ($punch.Out) { return @{ Ok = $true; Message = "Already signed out at $($punch.Out)"; Punch = $punch; Skipped = $true } }
  }
  if ($Kind -eq 'resume') {
    if (-not $prevIn) { return @{ Ok = $false; Message = 'No check-in today'; Punch = $punch; Skipped = $true } }
    if (-not $punch.Out) { return @{ Ok = $true; Message = "Already signed in at $prevIn"; Punch = $punch; Skipped = $true } }
  }

  $pcFields = @{
    host = @{ stringValue = $env:COMPUTERNAME }
    user = @{ stringValue = $env:USERNAME }
  }

  if ($Kind -eq 'in') {
    $pcFields.in = @{ stringValue = $t.Hm }
    $pcFields.inAt = @{ stringValue = $t.Iso }
  } elseif ($Kind -eq 'out') {
    $pcFields.in = @{ stringValue = $prevIn }
    if ($prevInAt) { $pcFields.inAt = @{ stringValue = $prevInAt } }
    $pcFields.out = @{ stringValue = $t.Hm }
    $pcFields.outAt = @{ stringValue = $t.Iso }
    $closed = Read-State
    $closed | Add-Member closedAt $t.Iso -Force
    Write-State $closed
  } else {
    # resume from break — keep first in, clear out
    $pcFields.in = @{ stringValue = $prevIn }
    if ($prevInAt) { $pcFields.inAt = @{ stringValue = $prevInAt } }
    $pcFields.breakReturn = @{ stringValue = $t.Hm }
    $pcFields.breakReturnAt = @{ stringValue = $t.Iso }
    $st = Read-State
    $breaks = @()
    $existingBreaks = Get-Prop (Get-Prop $st 'breaks') $t.Date
    if ($existingBreaks) { $breaks = @($existingBreaks) }
    $breaks += "out $($punch.Out) → back $($t.Hm)"
    if (-not (Get-Prop $st 'breaks')) { $st | Add-Member breaks (@{}) -Force }
    (Get-Prop $st 'breaks') | Add-Member -NotePropertyName $t.Date -NotePropertyValue $breaks -Force
    Write-State $st
  }

  $fields = @{
    days = @{
      mapValue = @{
        fields = @{
          "$($t.Dd)" = @{
            mapValue = @{
              fields = @{
                pc = @{
                  mapValue = @{
                    fields = $pcFields
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  $path = "projects/$($Cfg.projectId)/databases/(default)/documents/portal/$($Session.localId)/att/$($t.Ym)"
  $mask = "days.$($t.Dd).pc"
  $url = "https://firestore.googleapis.com/v1/${path}?updateMask.fieldPaths=$([uri]::EscapeDataString($mask))"
  $body = @{ fields = $fields } | ConvertTo-Json -Depth 12
  Invoke-RestMethod -Method Patch -Uri $url -Headers @{ Authorization = "Bearer $($Session.idToken)" } -ContentType 'application/json' -Body $body | Out-Null

  $doc2 = Get-AttDoc $Cfg $Session $t.Ym
  $punch2 = Get-DayPunch $doc2 $t.Dd
  $msg = if ($Kind -eq 'in') {
    "Signed in at $($punch2.In)"
  } elseif ($Kind -eq 'resume') {
    "Back from break · signed in again (first in $($punch2.In))"
  } else {
    "Signed out at $($punch2.Out)"
  }
  Write-Log $msg
  return @{ Ok = $true; Message = $msg; Punch = $punch2; Skipped = $false; Kind = $Kind }
}

function Show-Balloon($Icon, [string]$Title, [string]$Text) {
  if ($script:Silent) { Write-Log "$Title — $Text"; return }
  if (-not $Icon -or -not $Icon.Visible) { Write-Log "$Title — $Text"; return }
  $Icon.BalloonTipTitle = $Title
  $Icon.BalloonTipText = $Text
  $Icon.BalloonTipIcon = [Windows.Forms.ToolTipIcon]::Info
  $Icon.ShowBalloonTip(4000)
}

function Get-PortalSum($Cfg, $Session) {
  $path = "projects/$($Cfg.projectId)/databases/(default)/documents/portal/$($Session.localId)"
  $url = "https://firestore.googleapis.com/v1/$path"
  try {
    $doc = Invoke-RestMethod -Method Get -Uri $url -Headers @{ Authorization = "Bearer $($Session.idToken)" }
    $f = Get-Prop $doc 'fields'
    if (-not $f) { return $null }
    $sum = Get-MapFields (Get-Prop $f 'sum')
    $name = Get-StringField $f 'name'
    if (-not $name) { $name = Get-StringField $sum 'name' }
    $code = Get-StringField $f 'code'
    if (-not $code) { $code = Get-StringField $sum 'code' }
    if (-not $code) { $code = Get-StringField $sum 'emp' }
    $title = Get-StringField $f 'title'
    if (-not $title) { $title = Get-StringField $sum 'title' }
    return @{ Name = $name; Code = $code; Title = $title }
  } catch {
    return $null
  }
}

function Get-UserRole($Cfg, $Session) {
  $path = "projects/$($Cfg.projectId)/databases/(default)/documents/users/$($Session.localId)"
  $url = "https://firestore.googleapis.com/v1/$path"
  try {
    $doc = Invoke-RestMethod -Method Get -Uri $url -Headers @{ Authorization = "Bearer $($Session.idToken)" }
    $role = Get-StringField (Get-Prop $doc 'fields') 'role'
    if ($role) { return $role }
  } catch { }
  return 'none'
}

function Test-FirebaseLink($Cfg, $Session) {
  $role = Get-UserRole $Cfg $Session
  $sum = Get-PortalSum $Cfg $Session
  $t = Get-TodayParts
  $doc = Get-AttDoc $Cfg $Session $t.Ym
  $punch = Get-DayPunch $doc $t.Dd
  $staff = if ($sum -and $sum.Code) { "$($sum.Code) · $($sum.Name)" } else { 'Not linked yet' }
  return @{
    Ok      = $true
    Email   = $Session.email
    Role    = $role
    Staff   = $staff
    Punch   = $punch
    Project = $Cfg.projectId
    Message = "Firebase OK · $staff · role=$role · In=$(if($punch.In){$punch.In}else{'—'}) Out=$(if($punch.Out){$punch.Out}else{'—'})"
  }
}

function Update-TrayText($Icon, $Cfg, $Session) {
  try {
    $Session = Refresh-Session $Cfg $Session
    $script:Session = $Session
    $t = Get-TodayParts
    $doc = Get-AttDoc $Cfg $Session $t.Ym
    $punch = Get-DayPunch $doc $t.Dd
    $sum = Get-PortalSum $Cfg $Session
    $inn = if ($punch.In) { $punch.In } else { '—' }
    $out = if ($punch.Out) { $punch.Out } else { '—' }
    $who = if ($sum -and $sum.Code) { $sum.Code } else { 'Almahy' }
    if ($Icon -and $Icon.Visible) { $Icon.Text = "$who · In $inn · Out $out" }
    $script:StaffLabel = if ($sum -and $sum.Name) { "$($sum.Code) $($sum.Name)" } else { $Session.email }
    return $punch
  } catch {
    if ($Icon -and $Icon.Visible) { $Icon.Text = 'Almahy · offline' }
    Write-Log "Status refresh failed: $_"
    return $null
  }
}

function Invoke-AutoCheckOut {
  try {
    $script:Session = Refresh-Session $script:Cfg $script:Session
    $r = Set-PcPunch $script:Cfg $script:Session 'out'
    Write-Log "Auto check-out: $($r.Message)"
    return $r
  } catch {
    Write-Log "Auto check-out failed: $_"
    return $null
  }
}

function Test-WithinBreakHours($Raw, [double]$Hours) {
  $outAt = Get-StringField $Raw 'outAt'
  if (-not $outAt) {
    $st = Read-State
    $saved = Get-Prop $st 'closedAt'
    if ($saved) { $outAt = [string]$saved }
  }
  if (-not $outAt) { return $false }
  try {
    $then = [datetime]::Parse($outAt).ToUniversalTime()
    $gone = ((Get-Date).ToUniversalTime() - $then).TotalHours
    return $gone -ge 0 -and $gone -le $Hours
  } catch {
    return $false
  }
}

function Invoke-PresenceOnOpen([string]$Reason) {
  try {
    $script:Session = Refresh-Session $script:Cfg $script:Session
    $r = Set-PcPunch $script:Cfg $script:Session 'in'
    Write-Log "Open/unlock ($Reason): $($r.Message)"
    return $r
  } catch {
    Write-Log "Open/unlock failed ($Reason): $_"
    return $null
  }
}

function Invoke-PresenceOnClose([string]$Reason) {
  if (-not [bool]$script:Cfg.autoCheckOutOnExit) { return $null }
  try {
    $script:Session = Refresh-Session $script:Cfg $script:Session
    $r = Set-PcPunch $script:Cfg $script:Session 'out'
    Write-Log "Close/lock ($Reason): $($r.Message)"
    return $r
  } catch {
    Write-Log "Close/lock failed ($Reason): $_"
    return $null
  }
}

function Test-PastCheckOutTime([string]$At) {
  if ([string]::IsNullOrWhiteSpace($At)) { return $false }
  $now = Get-DubaiNow
  try {
    $parts = $At.Split(':')
    $target = Get-Date -Year $now.Year -Month $now.Month -Day $now.Day -Hour ([int]$parts[0]) -Minute ([int]$parts[1]) -Second 0
    return $now -ge $target
  } catch {
    return $false
  }
}

function Read-State {
  if (-not (Test-Path $StatePath)) { return @{} }
  try { return Get-Content $StatePath -Raw | ConvertFrom-Json } catch { return @{} }
}

function Write-State($Obj) {
  ($Obj | ConvertTo-Json) | Set-Content $StatePath -Encoding UTF8
}

# ---- main ----
try {
  $Cfg = Read-Config
} catch {
  Write-Log "Config error: $_"
  [Windows.Forms.MessageBox]::Show("$_", 'Almahy Attendance', 'OK', 'Error') | Out-Null
  exit 1
}

$script:Cfg = $Cfg
$script:Silent = [bool]$Cfg.silent
$IsEmployee = ($Cfg.mode -ne 'admin')
if ($IsEmployee) { $script:Silent = $true }

Write-Log "Agent start · mode=$($Cfg.mode) · email=$($Cfg.email) · host=$env:COMPUTERNAME"

$Session = Load-Session
$signedIn = $false
while (-not $signedIn) {
  try {
    $Session = Refresh-Session $Cfg $Session
    $script:Session = $Session
    $signedIn = $true
    Write-Log "Signed in as $($Cfg.email)"
  } catch {
    Write-Log "Sign-in failed: $_"
    if (-not $IsEmployee) {
      [Windows.Forms.MessageBox]::Show(
        "Sign-in failed for $($Cfg.email). Check config.json.`n`n$_",
        'Almahy Attendance',
        'OK',
        'Error'
      ) | Out-Null
      exit 1
    }
    # Stay in the background and try again — do not quit if the network is down
    Start-Sleep -Seconds 25
    $Session = Load-Session
  }
}

# Tiny gold icon (barely noticeable in tray)
$bmp = New-Object Drawing.Bitmap 16, 16
$g = [Drawing.Graphics]::FromImage($bmp)
$g.Clear([Drawing.Color]::FromArgb(179, 141, 66))
$g.Dispose()
$iconHandle = $bmp.GetHicon()
$notify = New-Object Windows.Forms.NotifyIcon
$notify.Icon = [Drawing.Icon]::FromHandle($iconHandle)
$notify.Text = 'Almahy'
$hideTray = [bool]$Cfg.hideTray
$notify.Visible = -not $hideTray

$script:StaffLabel = $Session.email
$menu = New-Object Windows.Forms.ContextMenuStrip

if ($IsEmployee) {
  # Minimal menu — employees should not need to touch this
  $miStatus = $menu.Items.Add('Today: …')
  $miStatus.Enabled = $false
  [void]$menu.Items.Add('-')
  $miExit = $menu.Items.Add('Exit')
  $notify.ContextMenuStrip = $menu

  function Refresh-Ui {
    $punch = Update-TrayText $notify $Cfg $Session
    $inn = if ($punch -and $punch.In) { $punch.In } else { '—' }
    $out = if ($punch -and $punch.Out) { $punch.Out } else { '—' }
    $miStatus.Text = "Today In $inn · Out $out"
  }

  $miExit.Add_Click({
    if ([bool]$Cfg.autoCheckOutOnExit) { Invoke-AutoCheckOut | Out-Null }
    $notify.Visible = $false
    [Windows.Forms.Application]::Exit()
  })
} else {
  $miStaff = $menu.Items.Add('Staff: …')
  $miStaff.Enabled = $false
  $miStatus = $menu.Items.Add('Today: …')
  $miStatus.Enabled = $false
  [void]$menu.Items.Add('-')
  $miIn = $menu.Items.Add('Check in now')
  $miOut = $menu.Items.Add('Check out now')
  $miRefresh = $menu.Items.Add('Refresh status')
  $miTest = $menu.Items.Add('Test Firebase…')
  [void]$menu.Items.Add('-')
  $miOpen = $menu.Items.Add('Open Staff Desk')
  $miConfig = $menu.Items.Add('Edit config…')
  [void]$menu.Items.Add('-')
  $miExit = $menu.Items.Add('Exit')
  $notify.ContextMenuStrip = $menu

  function Refresh-Ui {
    $punch = Update-TrayText $notify $Cfg $Session
    $inn = if ($punch -and $punch.In) { $punch.In } else { '—' }
    $out = if ($punch -and $punch.Out) { $punch.Out } else { '—' }
    $src = if ($punch) { $punch.Source } else { '—' }
    $miStaff.Text = "Staff: $script:StaffLabel"
    $miStatus.Text = "Today In $inn · Out $out ($src)"
    $miIn.Enabled = -not ($punch -and $punch.In)
    $miOut.Enabled = ($punch -and $punch.In -and -not $punch.Out)
  }

  $miIn.Add_Click({
    try {
      $script:Session = Refresh-Session $Cfg $script:Session
      $r = Set-PcPunch $Cfg $script:Session 'in'
      Show-Balloon $notify 'Almahy Attendance' $r.Message
      Refresh-Ui
    } catch { Show-Balloon $notify 'Check-in failed' "$_" }
  })
  $miOut.Add_Click({
    try {
      $script:Session = Refresh-Session $Cfg $script:Session
      $r = Set-PcPunch $Cfg $script:Session 'out'
      Show-Balloon $notify 'Almahy Attendance' $r.Message
      Refresh-Ui
    } catch { Show-Balloon $notify 'Check-out failed' "$_" }
  })
  $miRefresh.Add_Click({ Refresh-Ui })
  $miTest.Add_Click({
    try {
      $script:Session = Refresh-Session $Cfg $script:Session
      $info = Test-FirebaseLink $Cfg $script:Session
      [Windows.Forms.MessageBox]::Show($info.Message, 'Firebase', 'OK', 'Information') | Out-Null
      Refresh-Ui
    } catch {
      [Windows.Forms.MessageBox]::Show("$_", 'Connection failed', 'OK', 'Error') | Out-Null
    }
  })
  $miOpen.Add_Click({
    $url = if ($Cfg.appUrl) { $Cfg.appUrl } else { 'https://almahy-main-hr.vercel.app' }
    Start-Process $url
  })
  $miConfig.Add_Click({ Start-Process notepad.exe $ConfigPath })
  $miExit.Add_Click({
    if ([bool]$Cfg.autoCheckOutOnExit) { Invoke-AutoCheckOut | Out-Null }
    $notify.Visible = $false
    [Windows.Forms.Application]::Exit()
  })
}

Refresh-Ui

# Quiet Firebase confirm
try {
  $info = Test-FirebaseLink $Cfg $Session
  Write-Log $info.Message
  if (-not $IsEmployee) { Show-Balloon $notify 'Almahy connected' $info.Message }
} catch {
  Write-Log "Firebase not connected: $_"
  if (-not $IsEmployee) { Show-Balloon $notify 'Firebase not connected' "$_" }
}

# Sign in when agent starts (Windows login / laptop open after reboot)
$autoIn = $true
if ($null -ne $Cfg.autoCheckInOnStart) { $autoIn = [bool]$Cfg.autoCheckInOnStart }
if ($autoIn) {
  try {
    $r = Invoke-PresenceOnOpen 'start'
    if (-not $IsEmployee -and $r) { Show-Balloon $notify 'Almahy Attendance' $r.Message }
    $st = Read-State
    $st | Add-Member lastAutoIn (Get-TodayParts).Date -Force
    Write-State $st
    Refresh-Ui
  } catch {
    Write-Log "Auto check-in failed: $_"
    if (-not $IsEmployee) { Show-Balloon $notify 'Auto check-in failed' "$_" }
  }
}

# Hidden owner form so logoff/shutdown can fire check-out reliably
$hidden = New-Object Windows.Forms.Form
$hidden.Text = 'AlmahyAttendance'
$hidden.ShowInTaskbar = $false
$hidden.WindowState = [Windows.Forms.FormWindowState]::Minimized
$hidden.Opacity = 0
$hidden.FormBorderStyle = [Windows.Forms.FormBorderStyle]::FixedToolWindow
$hidden.Size = New-Object Drawing.Size 0, 0
$hidden.Add_FormClosing({
  try { Invoke-PresenceOnClose 'exit' | Out-Null } catch { Write-Log "FormClosing check-out: $_" }
  $notify.Visible = $false
})

$script:OnEnding = $null
$script:OnSessionSwitch = $null
$script:OnPower = $null

try {
  $script:OnEnding = [Microsoft.Win32.SessionEndingEventHandler] {
    param($sender, $e)
    try { Invoke-PresenceOnClose 'session-ending' | Out-Null } catch { }
  }
  [Microsoft.Win32.SystemEvents]::add_SessionEnding($script:OnEnding)
} catch {
  Write-Log "SessionEnding hook unavailable: $_"
}

# Laptop lid / lock / unlock / sleep / wake
if ([bool]$Cfg.sessionFollowLaptop) {
  try {
    $script:OnSessionSwitch = [Microsoft.Win32.SessionSwitchEventHandler] {
      param($sender, $e)
      try {
        switch ($e.Reason) {
          ([Microsoft.Win32.SessionSwitchReason]::SessionUnlock) {
            Invoke-PresenceOnOpen 'unlock' | Out-Null
            try { Refresh-Ui } catch { }
          }
          ([Microsoft.Win32.SessionSwitchReason]::SessionLock) {
            Invoke-PresenceOnClose 'lock' | Out-Null
            try { Refresh-Ui } catch { }
          }
          ([Microsoft.Win32.SessionSwitchReason]::ConsoleConnect) {
            Invoke-PresenceOnOpen 'console-connect' | Out-Null
            try { Refresh-Ui } catch { }
          }
          ([Microsoft.Win32.SessionSwitchReason]::ConsoleDisconnect) {
            Invoke-PresenceOnClose 'console-disconnect' | Out-Null
            try { Refresh-Ui } catch { }
          }
        }
      } catch {
        Write-Log "SessionSwitch: $_"
      }
    }
    [Microsoft.Win32.SystemEvents]::add_SessionSwitch($script:OnSessionSwitch)
    Write-Log 'SessionSwitch hook ready (lock/unlock)'
  } catch {
    Write-Log "SessionSwitch hook unavailable: $_"
  }

  try {
    $script:OnPower = [Microsoft.Win32.PowerModeChangedEventHandler] {
      param($sender, $e)
      try {
        if ($e.Mode -eq [Microsoft.Win32.PowerModes]::Resume) {
          Invoke-PresenceOnOpen 'wake' | Out-Null
          try { Refresh-Ui } catch { }
        } elseif ($e.Mode -eq [Microsoft.Win32.PowerModes]::Suspend) {
          Invoke-PresenceOnClose 'sleep' | Out-Null
          try { Refresh-Ui } catch { }
        }
      } catch {
        Write-Log "PowerMode: $_"
      }
    }
    [Microsoft.Win32.SystemEvents]::add_PowerModeChanged($script:OnPower)
    Write-Log 'PowerMode hook ready (sleep/wake)'
  } catch {
    Write-Log "PowerMode hook unavailable: $_"
  }
}

# Timer: refresh + office-hours auto check-out
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 60000  # every minute (light)
$timer.Add_Tick({
  try {
    Refresh-Ui
    if ([bool]$script:Cfg.autoCheckOutOnExit -and $script:Cfg.autoCheckOutAt) {
      $st = Read-State
      $today = (Get-TodayParts).Date
      $already = ((Get-Prop $st 'lastAutoOut') -eq $today)
      if (-not $already -and (Test-PastCheckOutTime $script:Cfg.autoCheckOutAt)) {
        $r = Invoke-AutoCheckOut
        if ($r -and $r.Ok) {
          $st | Add-Member lastAutoOut $today -Force
          Write-State $st
          Refresh-Ui
        }
      }
    }
  } catch {
    Write-Log "Timer tick: $_"
  }
})
$timer.Start()

[Windows.Forms.Application]::Run($hidden)
try { if ($script:OnEnding) { [Microsoft.Win32.SystemEvents]::remove_SessionEnding($script:OnEnding) } } catch { }
try { if ($script:OnSessionSwitch) { [Microsoft.Win32.SystemEvents]::remove_SessionSwitch($script:OnSessionSwitch) } } catch { }
try { if ($script:OnPower) { [Microsoft.Win32.SystemEvents]::remove_PowerModeChanged($script:OnPower) } } catch { }
$notify.Dispose()
Write-Log 'Agent stopped'
