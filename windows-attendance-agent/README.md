# Almahy Windows Attendance Agent

Lightweight **hidden** PC agent for staff. Runs in the background, auto check-in / check-out — employees do not need to open anything.

## What it does

| Action | When |
|--------|------|
| **Auto check-in** | When Windows starts / user logs in |
| **Auto check-out** | At `autoCheckOutAt` (default 18:15 Dubai) and on logoff / shutdown / Exit |
| **Hidden** | No popups in employee mode; tiny tray icon (or fully hidden) |
| **Firebase** | Writes **Computer** punches (`pc.in` / `pc.out`) for HR Attendance |

Staff never need the web desk for daily attendance on this PC.

## Employee PC setup (IT)

1. Build EXE (once on your machine):

```powershell
cd windows-attendance-agent
powershell -ExecutionPolicy Bypass -File .\Build-Exe.ps1
```

2. Copy to the staff PC:
   - `AlmahyAttendance.exe`
   - `config.json` (from example)

3. Edit `config.json` for that person:

```json
{
  "apiKey": "AIzaSyDRBo7bLNf0tY8p8OcOwpAwAmKuAUgHUL8",
  "projectId": "almahy-hr-systems",
  "email": "staff@company.com",
  "password": "their-desk-password",
  "mode": "employee",
  "silent": true,
  "hideTray": false,
  "autoCheckInOnStart": true,
  "autoCheckOutOnExit": true,
  "autoCheckOutAt": "18:15"
}
```

| Setting | Meaning |
|---------|---------|
| `mode` | `employee` = silent/hidden · `admin` = full tray menu for IT |
| `silent` | No balloons / popups |
| `hideTray` | `true` = completely hidden (no tray icon) |
| `autoCheckOutAt` | Dubai time for end-of-day check-out |

4. Install so it starts at login (admin recommended):

```text
Install-Admin.bat
```

or:

```powershell
powershell -ExecutionPolicy Bypass -File .\Install.ps1 -AllUsers -ScheduledTask
```

5. Log is written quietly to:  
   `%LOCALAPPDATA%\AlmahyAttendance\agent.log`

## Owner checklist (web desk)

1. Publish Firestore rules  
2. Settings → **Copy sheet → Firebase**  
3. Invite each staff (email + password)  
4. Link their login to the employee record  

Then the EXE can punch; HR sees **Computer** on Attendance.

## IT testing

Set `"mode": "admin"` and `"silent": false` temporarily for full tray menu (manual in/out, Test Firebase, Edit config).
