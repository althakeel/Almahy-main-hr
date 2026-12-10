# Almahy Windows Attendance Agent

Small Windows tray app for staff PCs/laptops. When they open or sign in to Windows, it can **auto check-in** to Almahy Staff & Visa Desk (Firebase) as a **Computer** punch.

## What it does

- Runs in the system tray (gold icon)
- **Auto check-in** when the agent starts (login / PC open)
- Tray tooltip: today’s In / Out
- Menu: Check in, Check out, Refresh, Open Staff Desk
- Optional **Administrator** install for all users + logon task

## Setup (staff PC)

1. Copy the whole `windows-attendance-agent` folder to the PC  
   **or** run `Install.ps1`
2. Edit `config.json`:

```json
{
  "apiKey": "<NEXT_PUBLIC_FIREBASE_API_KEY from HR desk .env>",
  "projectId": "almahy-hr-systems",
  "email": "staff@company.com",
  "password": "their desk password",
  "appUrl": "https://almahy-main-hr.vercel.app",
  "autoCheckInOnStart": true
}
```

3. Start: double-click `Start-Hidden.vbs`  
   (or right-click `Install.ps1` → Run with PowerShell)

### Machine-wide / admin install

In an elevated PowerShell:

```powershell
cd path\to\windows-attendance-agent
powershell -ExecutionPolicy Bypass -File .\Install.ps1 -AllUsers -ScheduledTask
```

This:
- Installs under `C:\Program Files\AlmahyAttendance`
- Registers a logon scheduled task with **highest privileges**
- Requests UAC / Administrator once during install

## Optional EXE

```powershell
powershell -ExecutionPolicy Bypass -File .\Build-Exe.ps1
```

Creates `AlmahyAttendance.exe` (needs internet once for the PS2EXE module). Put `config.json` beside the EXE.

## Firebase

- Staff must already have Email/Password (or Google) access to the desk  
- Agent writes punches to `portal/{uid}/att/{yyyy-MM}` under **`pc`** (shown as Computer in HR)
- Enable **Email/Password** in Firebase Authentication if staff use password login

## Uninstall

1. Tray → Exit  
2. `Uninstall.ps1`  
3. Delete the install folder
