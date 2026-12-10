#Requires -Version 5.1
<#
  Almahy Staff Attendance — lightweight Windows tray agent
  - Auto check-in when the PC starts / agent opens
  - Tray icon shows today's in/out (Computer punch → Firebase)
  - Optional admin install registers Startup for all users
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Security

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath = Join-Path $ScriptDir 'config.json'
$TokenPath = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\session.json'
$StatePath = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\state.json'

New-Item -ItemType Directory -Force -Path (Split-Path $TokenPath) | Out-Null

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

function Read-Config {
  if (-not (Test-Path $ConfigPath)) {
    Copy-Item (Join-Path $ScriptDir 'config.example.json') $ConfigPath -Force
    [Windows.Forms.MessageBox]::Show(
      "Created config.json — enter your Almahy staff email & password, then restart the agent.",
      'Almahy Attendance',
      'OK',
      'Information'
    ) | Out-Null
    Start-Process notepad.exe $ConfigPath
    exit 1
  }
  $cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
  if (-not $cfg.apiKey -or $cfg.apiKey -like 'YOUR_*') {
    throw 'Set apiKey in config.json (Firebase web API key from the HR desk .env).'
  }
  if (-not $cfg.email -or -not $cfg.password -or $cfg.password -eq 'set-on-first-run-or-here') {
    throw 'Set email and password in config.json (same as Staff & Visa Desk login).'
  }
  if (-not $cfg.projectId) { $cfg | Add-Member projectId 'almahy-hr-systems' -Force }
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

function Invoke-FirebaseSignIn($Cfg) {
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
  if (-not $Session.refreshToken) { return Invoke-FirebaseSignIn $Cfg }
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
  $in = $null; $out = $null; $src = '—'
  if (-not $Doc -or -not $Doc.fields -or -not $Doc.fields.days) {
    return @{ In = $null; Out = $null; Source = $src }
  }
  $days = $Doc.fields.days.mapValue.fields
  if (-not $days -or -not $days.$Dd) { return @{ In = $null; Out = $null; Source = $src } }
  $day = $days.$Dd.mapValue.fields
  if ($day.fix -and ($day.fix.mapValue.fields.in -or $day.fix.mapValue.fields.out)) {
    $in = $day.fix.mapValue.fields.in.stringValue
    $out = $day.fix.mapValue.fields.out.stringValue
    $src = 'HR'
  } elseif ($day.pc -and ($day.pc.mapValue.fields.in -or $day.pc.mapValue.fields.out)) {
    $in = $day.pc.mapValue.fields.in.stringValue
    $out = $day.pc.mapValue.fields.out.stringValue
    $src = 'Computer'
  } elseif ($day.man -and ($day.man.mapValue.fields.in -or $day.man.mapValue.fields.out)) {
    $in = $day.man.mapValue.fields.in.stringValue
    $out = $day.man.mapValue.fields.out.stringValue
    $src = 'Manual'
  }
  return @{ In = $in; Out = $out; Source = $src }
}

function Set-PcPunch($Cfg, $Session, $Kind) {
  $t = Get-TodayParts
  $doc = Get-AttDoc $Cfg $Session $t.Ym
  $punch = Get-DayPunch $doc $t.Dd

  if ($Kind -eq 'in' -and $punch.In) {
    return @{ Ok = $true; Message = "Already checked in at $($punch.In)"; Punch = $punch }
  }
  if ($Kind -eq 'out') {
    if (-not $punch.In) { return @{ Ok = $false; Message = 'Check in first'; Punch = $punch } }
    if ($punch.Out) { return @{ Ok = $true; Message = "Already checked out at $($punch.Out)"; Punch = $punch } }
  }

  # Build merge patch for days.{dd}.pc.{in|out}
  $fields = @{
    days = @{
      mapValue = @{
        fields = @{
          "$($t.Dd)" = @{
            mapValue = @{
              fields = @{
                pc = @{
                  mapValue = @{
                    fields = @{}
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  if ($Kind -eq 'in') {
    $fields.days.mapValue.fields."$($t.Dd)".mapValue.fields.pc.mapValue.fields = @{
      in   = @{ stringValue = $t.Hm }
      inAt = @{ stringValue = $t.Iso }
      host = @{ stringValue = $env:COMPUTERNAME }
      user = @{ stringValue = $env:USERNAME }
    }
  } else {
    $fields.days.mapValue.fields."$($t.Dd)".mapValue.fields.pc.mapValue.fields = @{
      out   = @{ stringValue = $t.Hm }
      outAt = @{ stringValue = $t.Iso }
      host  = @{ stringValue = $env:COMPUTERNAME }
      user  = @{ stringValue = $env:USERNAME }
    }
    # keep existing in if known
    if ($punch.In) {
      $fields.days.mapValue.fields."$($t.Dd)".mapValue.fields.pc.mapValue.fields.in = @{ stringValue = $punch.In }
    }
  }

  $path = "projects/$($Cfg.projectId)/databases/(default)/documents/portal/$($Session.localId)/att/$($t.Ym)"
  $mask = if ($Kind -eq 'in') {
    "days.$($t.Dd).pc"
  } else {
    "days.$($t.Dd).pc"
  }
  $url = "https://firestore.googleapis.com/v1/${path}?updateMask.fieldPaths=$([uri]::EscapeDataString($mask))"
  $body = @{ fields = $fields } | ConvertTo-Json -Depth 12
  Invoke-RestMethod -Method Patch -Uri $url -Headers @{ Authorization = "Bearer $($Session.idToken)" } -ContentType 'application/json' -Body $body | Out-Null

  $doc2 = Get-AttDoc $Cfg $Session $t.Ym
  $punch2 = Get-DayPunch $doc2 $t.Dd
  $msg = if ($Kind -eq 'in') { "Checked in at $($punch2.In)" } else { "Checked out at $($punch2.Out)" }
  return @{ Ok = $true; Message = $msg; Punch = $punch2 }
}

function Show-Balloon($Icon, [string]$Title, [string]$Text) {
  $Icon.BalloonTipTitle = $Title
  $Icon.BalloonTipText = $Text
  $Icon.BalloonTipIcon = [Windows.Forms.ToolTipIcon]::Info
  $Icon.ShowBalloonTip(5000)
}

function Get-PortalSum($Cfg, $Session) {
  $path = "projects/$($Cfg.projectId)/databases/(default)/documents/portal/$($Session.localId)"
  $url = "https://firestore.googleapis.com/v1/$path"
  try {
    $doc = Invoke-RestMethod -Method Get -Uri $url -Headers @{ Authorization = "Bearer $($Session.idToken)" }
    $f = $doc.fields
    if (-not $f) { return $null }
    return @{
      Name  = if ($f.name) { $f.name.stringValue } elseif ($f.sum -and $f.sum.mapValue.fields.name) { $f.sum.mapValue.fields.name.stringValue } else { $null }
      Code  = if ($f.code) { $f.code.stringValue } elseif ($f.sum -and $f.sum.mapValue.fields.code) { $f.sum.mapValue.fields.code.stringValue } elseif ($f.sum -and $f.sum.mapValue.fields.emp) { $f.sum.mapValue.fields.emp.stringValue } else { $null }
      Title = if ($f.title) { $f.title.stringValue } elseif ($f.sum -and $f.sum.mapValue.fields.title) { $f.sum.mapValue.fields.title.stringValue } else { $null }
    }
  } catch {
    return $null
  }
}

function Get-UserRole($Cfg, $Session) {
  $path = "projects/$($Cfg.projectId)/databases/(default)/documents/users/$($Session.localId)"
  $url = "https://firestore.googleapis.com/v1/$path"
  try {
    $doc = Invoke-RestMethod -Method Get -Uri $url -Headers @{ Authorization = "Bearer $($Session.idToken)" }
    if ($doc.fields.role) { return $doc.fields.role.stringValue }
  } catch { }
  return 'none'
}

function Test-FirebaseLink($Cfg, $Session) {
  $role = Get-UserRole $Cfg $Session
  $sum = Get-PortalSum $Cfg $Session
  $t = Get-TodayParts
  $doc = Get-AttDoc $Cfg $Session $t.Ym
  $punch = Get-DayPunch $doc $t.Dd
  $staff = if ($sum -and $sum.Code) { "$($sum.Code) · $($sum.Name)" } else { 'Not linked yet (Owner: Copy sheet → Firebase, then link login)' }
  return @{
    Ok     = $true
    Email  = $Session.email
    Role   = $role
    Staff  = $staff
    Punch  = $punch
    Project = $Cfg.projectId
    Message = "Firebase OK · $staff · role=$role · today In=$(if($punch.In){$punch.In}else{'—'}) Out=$(if($punch.Out){$punch.Out}else{'—'})"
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
    $Icon.Text = "$who · In $inn · Out $out"
    $script:StaffLabel = if ($sum -and $sum.Name) { "$($sum.Code) $($sum.Name)" } else { $Session.email }
    return $punch
  } catch {
    $Icon.Text = 'Almahy Attendance · offline'
    return $null
  }
}

# ---- main ----
try {
  $Cfg = Read-Config
} catch {
  [Windows.Forms.MessageBox]::Show("$_", 'Almahy Attendance', 'OK', 'Error') | Out-Null
  exit 1
}

$Session = Load-Session
try {
  $Session = Refresh-Session $Cfg $Session
} catch {
  [Windows.Forms.MessageBox]::Show(
    "Sign-in failed for $($Cfg.email). Check email/password in config.json.`n`n$_",
    'Almahy Attendance',
    'OK',
    'Error'
  ) | Out-Null
  exit 1
}

# Simple gold square icon
$bmp = New-Object Drawing.Bitmap 16, 16
$g = [Drawing.Graphics]::FromImage($bmp)
$g.Clear([Drawing.Color]::FromArgb(179, 141, 66))
$g.Dispose()
$iconHandle = $bmp.GetHicon()
$notify = New-Object Windows.Forms.NotifyIcon
$notify.Icon = [Drawing.Icon]::FromHandle($iconHandle)
$notify.Visible = $true
$notify.Text = 'Almahy Attendance'

$script:StaffLabel = $Session.email

$menu = New-Object Windows.Forms.ContextMenuStrip
$miStaff = $menu.Items.Add('Staff: …')
$miStaff.Enabled = $false
$miStatus = $menu.Items.Add('Today: …')
$miStatus.Enabled = $false
[void]$menu.Items.Add('-')
$miIn = $menu.Items.Add('Check in now')
$miOut = $menu.Items.Add('Check out now')
$miRefresh = $menu.Items.Add('Refresh status')
$miTest = $menu.Items.Add('Test Firebase + sheet link…')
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
  } catch {
    Show-Balloon $notify 'Check-in failed' "$_"
  }
})

$miOut.Add_Click({
  try {
    $script:Session = Refresh-Session $Cfg $script:Session
    $r = Set-PcPunch $Cfg $script:Session 'out'
    Show-Balloon $notify 'Almahy Attendance' $r.Message
    Refresh-Ui
  } catch {
    Show-Balloon $notify 'Check-out failed' "$_"
  }
})

$miRefresh.Add_Click({ Refresh-Ui })
$miTest.Add_Click({
  try {
    $script:Session = Refresh-Session $Cfg $script:Session
    $info = Test-FirebaseLink $Cfg $script:Session
    [Windows.Forms.MessageBox]::Show(
      "$($info.Message)`n`nProject: $($info.Project)`nEmail: $($info.Email)`n`nSheet register must be copied into Firebase by Owner (Settings → Copy sheet → Firebase). This EXE reads/writes Firebase only.",
      'Firebase + sheet link',
      'OK',
      'Information'
    ) | Out-Null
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
$miExit.Add_Click({ $notify.Visible = $false; [Windows.Forms.Application]::Exit() })

Refresh-Ui

# Confirm Firebase on launch
try {
  $info = Test-FirebaseLink $Cfg $Session
  Show-Balloon $notify 'Almahy · Firebase connected' $info.Message
} catch {
  Show-Balloon $notify 'Firebase not connected' "$_"
}

# Auto check-in on start (once per day)
$auto = $true
if ($null -ne $Cfg.autoCheckInOnStart) { $auto = [bool]$Cfg.autoCheckInOnStart }
if ($auto) {
  try {
    $r = Set-PcPunch $Cfg $Session 'in'
    Show-Balloon $notify 'Almahy Attendance' $r.Message
    Refresh-Ui
    @{ lastAutoIn = (Get-TodayParts).Date } | ConvertTo-Json | Set-Content $StatePath -Encoding UTF8
  } catch {
    Show-Balloon $notify 'Auto check-in failed' "$_"
  }
}

# Refresh tray every 5 minutes
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 300000
$timer.Add_Tick({ Refresh-Ui })
$timer.Start()

[Windows.Forms.Application]::Run()
$notify.Dispose()
