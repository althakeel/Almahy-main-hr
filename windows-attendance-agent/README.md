# Almahy Windows Attendance Agent (EXE + Firebase + Sheet)

Lightweight Windows tray app / **EXE** for staff PCs. Auto check-in on login; punches go to **Firebase** and show as **Computer** in the Almahy Staff & Visa Desk.

## How Firebase + Google Sheet connect

| Data | Where it lives | How this agent uses it |
|------|----------------|------------------------|
| Staff register (names, visas, emails) | Google Sheet **and** Firebase `employees` | Owner must **Copy sheet → Firebase** in the web desk once (and after sheet updates) |
| Staff login / role | Firebase Auth + `users` | Staff email/password (or Google) in `config.json` |
| Daily attendance | Firebase `portal/{uid}/att/{yyyy-MM}` | EXE writes **`pc.in` / `pc.out`** (Computer) |

The EXE does **not** talk to Google Sheets directly. Sheet → Firebase sync is done in the web app; the EXE only needs Firebase.

## Build the EXE

```powershell
cd windows-attendance-agent
powershell -ExecutionPolicy Bypass -File .\Build-Exe.ps1
```

Creates `AlmahyAttendance.exe` in this folder. Put `config.json` beside it.

## Staff PC setup

1. Copy folder (or just `AlmahyAttendance.exe` + `config.json`) to the PC  
2. Edit `config.json`:

```json
{
  "apiKey": "AIzaSyDRBo7bLNf0tY8p8OcOwpAwAmKuAUgHUL8",
  "projectId": "almahy-hr-systems",
  "email": "staff@company.com",
  "password": "their-desk-password",
  "appUrl": "https://almahy-main-hr.vercel.app",
  "autoCheckInOnStart": true
}
```

3. Double-click **`AlmahyAttendance.exe`**  
   Tray → **Test Firebase + sheet link…** to confirm connection  
4. Optional admin install (startup for all users):

```text
Install-Admin.bat
```

or:

```powershell
powershell -ExecutionPolicy Bypass -File .\Install.ps1 -AllUsers -ScheduledTask
```

## Owner checklist (web desk)

1. Publish `firestore.rules`  
2. Settings → **Copy sheet → Firebase** (full staff register)  
3. Invite staff / set email+password  
4. Link employee record to their login if needed  

Then the EXE can check in and HR sees Computer punches on Attendance.

## Without EXE

`Start-Hidden.vbs` runs the same PowerShell agent if you have not built the EXE yet.
