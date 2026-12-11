# Almahy Attendance (Windows)

Hidden background agent for staff PCs. **Install once**, enter desk email + password **once**, then it controls attendance until uninstall.

## Install (staff PC)

1. Put these files on the PC (same folder):
   - `AlmahyAttendance.exe` (or `AlmahyAttendance.ps1`)
   - `config.json` (or let Install create it)
   - `Install.bat` / `Install-Admin.bat`

2. Double-click **`Install.bat`** (this user)  
   or **`Install-Admin.bat`** (all users, needs Administrator)

3. Enter the staff **email + password** when asked (same as Staff & Visa Desk).

4. Done — the agent starts **in the background** and starts again at every Windows login. Credentials stay on the PC until uninstall.

### What it does quietly

| Event | Action |
|--------|--------|
| Windows login / install / laptop open | **Sign in** (check-in) |
| Unlock after lock | **Sign in** again if needed |
| Lock screen / sleep / lid close | **Sign out** (check-out) |
| Same day: already signed out, then open / unlock again | **Back from break** — clears out, keeps first in-time |
| 18:15 Dubai (configurable) | Auto **sign out** |
| Logoff / shutdown / uninstall stop | Auto **sign out** |

Punches show as **Computer** in the web Attendance tab.

### IT quiet install

```powershell
powershell -ExecutionPolicy Bypass -File .\Install.ps1 -Quiet -Email "staff@company.com" -Password "secret"
```

Admin / all users:

```powershell
powershell -ExecutionPolicy Bypass -File .\Install.ps1 -AllUsers -ScheduledTask -Quiet -Email "..." -Password "..."
```

### Uninstall

Run `Uninstall.ps1`, then delete `%LOCALAPPDATA%\AlmahyAttendance` (or `Program Files\AlmahyAttendance`).

### Build EXE (developers)

```powershell
powershell -ExecutionPolicy Bypass -File .\Build-Exe.ps1
```

### Logs

`%LOCALAPPDATA%\AlmahyAttendance\agent.log`
