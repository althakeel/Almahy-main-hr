#Requires -Version 5.1
<#
  Almahy Attendance — proper Windows install
  - Copies EXE + config to a stable folder
  - Registers startup (and optional scheduled task)
  - Starts the agent in the background (hidden)
#>
param(
  [switch]$AllUsers,
  [switch]$ScheduledTask,
  [switch]$Quiet,
  [string]$Email = '',
  [string]$Password = '',
  [switch]$NoStart
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms | Out-Null
Add-Type -AssemblyName Microsoft.VisualBasic | Out-Null

if ($PSScriptRoot) {
  $Source = $PSScriptRoot
} elseif ($PSCommandPath) {
  $Source = Split-Path -Parent $PSCommandPath
} elseif (
  $null -ne $MyInvocation.MyCommand -and
  $null -ne $MyInvocation.MyCommand.PSObject.Properties['Path'] -and
  $MyInvocation.MyCommand.Path
) {
  $Source = Split-Path -Parent $MyInvocation.MyCommand.Path
} else {
  $Source = (Get-Location).Path
}

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Show-Info([string]$Text, [string]$Title = 'Almahy Attendance') {
  if ($Quiet) { Write-Host $Text; return }
  [Windows.Forms.MessageBox]::Show($Text, $Title, 'OK', 'Information') | Out-Null
}

function Show-Err([string]$Text) {
  if ($Quiet) { Write-Error $Text; return }
  [Windows.Forms.MessageBox]::Show($Text, 'Almahy Attendance', 'OK', 'Error') | Out-Null
}

function Ensure-Admin {
  if (Test-IsAdmin) { return }
  $script = if ($PSCommandPath) { $PSCommandPath } else { Join-Path $Source 'Install.ps1' }
  $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
  if ($AllUsers) { $argList += ' -AllUsers' }
  if ($ScheduledTask) { $argList += ' -ScheduledTask' }
  if ($Quiet) { $argList += ' -Quiet' }
  if ($NoStart) { $argList += ' -NoStart' }
  if ($Email) { $argList += " -Email `"$Email`"" }
  if ($Password) { $argList += " -Password `"$Password`"" }
  Start-Process powershell.exe -Verb RunAs -ArgumentList $argList -Wait | Out-Null
  exit 0
}

if ($AllUsers -or $ScheduledTask) { Ensure-Admin }

$IsAdmin = Test-IsAdmin
if ($AllUsers -and -not $IsAdmin) { Ensure-Admin }

if ($AllUsers -and $IsAdmin) {
  $Dest = Join-Path $env:ProgramFiles 'AlmahyAttendance'
  $RunKey = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run'
} else {
  $Dest = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance'
  $RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  $AllUsers = $false
}
$RunName = 'AlmahyAttendance'

try {
  if ($Source -match '\\Temp\\' -and $Source -match '\.zip') {
    $zipName = $null
    if ($Source -match '\\Temp\\[^\\]*_(.+\.zip)(?:\.[^\\]+)?$') { $zipName = $Matches[1] }
    $zipFile = $null
    if ($zipName) {
      foreach ($root in @(
        (Join-Path $env:USERPROFILE 'Downloads'),
        [Environment]::GetFolderPath('Desktop'),
        [Environment]::GetFolderPath('MyDocuments')
      )) {
        if (-not $root -or -not (Test-Path $root)) { continue }
        $hit = Get-ChildItem -Path $root -Filter $zipName -Recurse -ErrorAction SilentlyContinue |
          Sort-Object LastWriteTime -Descending |
          Select-Object -First 1
        if ($hit) { $zipFile = $hit.FullName; break }
      }
    }
    if (-not $zipFile) {
      throw "This was opened from inside the zip. Click Extract all, open the new folder, then double-click Install.bat."
    }
    $package = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\package'
    if (Test-Path $package) { Remove-Item $package -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $package | Out-Null
    Expand-Archive -Path $zipFile -DestinationPath $package -Force
    $Source = $package
  }
  Write-Host "Installing Almahy Attendance → $Dest"
  New-Item -ItemType Directory -Force -Path $Dest | Out-Null

  $exeSrc = Join-Path $Source 'AlmahyAttendance.exe'
  if (-not (Test-Path $exeSrc)) {
    throw 'AlmahyAttendance.exe is missing from the installer folder. Use AlmahyAttendance-Setup.zip (includes the EXE).'
  }

  $files = @(
    'AlmahyAttendance.exe',
    'AlmahyAttendance.ps1',
    'Start-Hidden.vbs',
    'config.example.json',
    'Install.ps1',
    'Uninstall.ps1',
    'README.md'
  )
  foreach ($f in $files) {
    $src = Join-Path $Source $f
    if (Test-Path $src) {
      Copy-Item $src (Join-Path $Dest $f) -Force
    }
  }

  $exe = Join-Path $Dest 'AlmahyAttendance.exe'
  $vbs = Join-Path $Dest 'Start-Hidden.vbs'
  $cfgDest = Join-Path $Dest 'config.json'
  $cfgExample = Join-Path $Dest 'config.example.json'
  $srcCfg = Join-Path $Source 'config.json'

  # Prefer existing source config if already filled for this staff PC
  if (-not (Test-Path $cfgDest)) {
    if (Test-Path $srcCfg) {
      Copy-Item $srcCfg $cfgDest -Force
    } elseif (Test-Path $cfgExample) {
      Copy-Item $cfgExample $cfgDest -Force
    }
  }

  if (-not (Test-Path $exe)) {
    throw 'AlmahyAttendance.exe failed to copy. Re-download the setup zip and run Install-Admin.bat again.'
  }

  # Load / update config credentials
  $cfg = Get-Content $cfgDest -Raw | ConvertFrom-Json
  $hasSetup = ($cfg.PSObject.Properties['setupToken'] -and $cfg.setupToken) -or ($cfg.PSObject.Properties['refreshToken'] -and $cfg.refreshToken)
  $needCreds = (
    -not $hasSetup -and (
      -not $cfg.email -or
      -not $cfg.password -or
      $cfg.email -match 'example\.com|company\.com' -or
      $cfg.password -match 'CHANGE_ME|their-desk-password|set-on-first-run'
    )
  )

  if ($Email) { $cfg.email = $Email.Trim().ToLower() }
  if ($Password) { $cfg.password = $Password }

  $placeholderEmail = -not $cfg.email -or $cfg.email -match 'example\.com|company\.com|staff@company'
  if ($placeholderEmail -and -not $Email) {
    throw "This installer is not set up for a staff member. On the desk, download the app for that person (for example Rohith), extract the zip, then run Install.bat."
  }

  if ($needCreds -and -not $Quiet) {
    $promptEmail = if ($cfg.email) { $cfg.email } else { '' }
    $inputEmail = [Microsoft.VisualBasic.Interaction]::InputBox(
      'Staff login email (same as Staff & Visa Desk):',
      'Almahy Attendance setup',
      $promptEmail
    )
    if (-not $inputEmail) { throw 'Install cancelled — email is required.' }
    $inputPass = [Microsoft.VisualBasic.Interaction]::InputBox(
      'Staff password:',
      'Almahy Attendance setup',
      ''
    )
    if (-not $inputPass) { throw 'Install cancelled — password is required.' }
    $cfg.email = $inputEmail.Trim().ToLower()
    $cfg.password = $inputPass
  } elseif ($needCreds -and $Quiet -and (-not $Email -or -not $Password)) {
    throw 'Quiet install needs -Email and -Password when config is not ready.'
  }

  # Force background employee defaults — EXE controls this laptop until uninstall
  $cfg | Add-Member mode 'employee' -Force
  $cfg | Add-Member silent $true -Force
  $cfg | Add-Member hideTray $true -Force
  $cfg | Add-Member autoCheckInOnStart $true -Force
  $cfg | Add-Member autoCheckOutOnExit $true -Force
  $cfg | Add-Member sessionFollowLaptop $true -Force
  $cfg | Add-Member resumeAfterBreak $true -Force
  if (-not $cfg.PSObject.Properties['breakHours']) {
    $cfg | Add-Member breakHours 5 -Force
  }
  if (-not $cfg.PSObject.Properties['autoCheckOutAt']) {
    $cfg | Add-Member autoCheckOutAt '' -Force
  }
  if (-not $cfg.projectId) { $cfg | Add-Member projectId 'almahy-hr-systems' -Force }

  ($cfg | ConvertTo-Json -Depth 6) | Set-Content -Path $cfgDest -Encoding UTF8

  # Hidden launch — no window. A second start exits immediately if one is already running.
  $cmd = "wscript.exe //B //Nologo `"$vbs`""

  New-Item -Path $RunKey -Force | Out-Null
  Set-ItemProperty -Path $RunKey -Name $RunName -Value $cmd
  # Also this user's startup, so it runs in their session even if install was elevated
  New-Item -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Force | Out-Null
  Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name $RunName -Value $cmd

  if ($ScheduledTask -and $IsAdmin) {
    $taskName = 'AlmahyAttendance'
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "//B //Nologo `"$vbs`"" -WorkingDirectory $Dest
    $atLogon = New-ScheduledTaskTrigger -AtLogOn
    $watch = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration ([TimeSpan]::MaxValue)
    $settings = New-ScheduledTaskSettingsSet `
      -AllowStartIfOnBatteries `
      -DontStopIfGoingOnBatteries `
      -StartWhenAvailable `
      -MultipleInstances IgnoreNew `
      -RestartCount 99 `
      -RestartInterval (New-TimeSpan -Minutes 1) `
      -ExecutionTimeLimit ([TimeSpan]::Zero) `
      -Hidden
    $principal = New-ScheduledTaskPrincipal -GroupId 'S-1-5-32-545' -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($atLogon, $watch) -Principal $principal -Settings $settings -Force | Out-Null
    Write-Host "Scheduled task '$taskName' registered (hidden at logon, and every 15 min if it stopped)."
  }

  Write-Host "Startup set: $RunKey\$RunName → hidden $vbs"

  # Stop any old instance (the exe, or an older script still holding the lock)
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.Name -eq 'AlmahyAttendance.exe' -or ($_.CommandLine -and $_.CommandLine -like '*AlmahyAttendance.ps1*')
  } | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Milliseconds 400

  if (-not $NoStart) {
    Start-Process -FilePath 'wscript.exe' -ArgumentList "//B //Nologo `"$vbs`"" -WorkingDirectory $Dest -WindowStyle Hidden
    Start-Sleep -Seconds 3
    $running = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
      $_.Name -eq 'AlmahyAttendance.exe' -or ($_.CommandLine -and $_.CommandLine -like '*AlmahyAttendance.ps1*')
    }
    if (-not $running) {
      $log = Join-Path $env:LOCALAPPDATA 'AlmahyAttendance\agent.log'
      $tail = if (Test-Path $log) { (Get-Content $log -Tail 8) -join "`n" } else { 'No log yet.' }
      throw "The app did not stay running in the background.`n$tail"
    }
    Write-Host 'Attendance is running hidden in the background.'
  }

  $scope = if ($AllUsers) { 'All users on this PC (Program Files)' } else { 'This Windows user' }
  $who = if ($cfg.PSObject.Properties['staffName'] -and $cfg.staffName) { $cfg.staffName } else { $cfg.email }
  $code = if ($cfg.PSObject.Properties['staffCode'] -and $cfg.staffCode) { $cfg.staffCode } else { '' }
  $msg = @"
This laptop is set up for $who$(if ($code) { " ($code)" } else { '' }).

Folder: $Dest
Scope: $scope
Login saved: $($cfg.email)
Open / unlock laptop → sign in
Lock / sleep / close → sign out
Same-day return → back from break
Also signs out at $($cfg.autoCheckOutAt) Dubai

Runs hidden until you uninstall. Staff do not open anything.
"@
  Show-Info $msg
  Write-Host 'Done.'
  exit 0
} catch {
  Show-Err "$_"
  exit 1
}
