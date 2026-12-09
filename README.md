# Staff & Visa Desk

Next.js + Firebase Auth + Firestore HR desk. Staff data stays connected from the Almahy Google Sheet (bundled snapshot + live XLSX export).

## Super admin / Owner

`althakeel.com@gmail.com` and `office9.almahy@gmail.com` are Owner automatically (Firebase is under althakeel.com).

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000/

## Firebase Console (required)

1. [Enable Google sign-in](https://console.firebase.google.com/project/almahy-hr-systems/authentication/providers)
2. Authorized domains must include `localhost`
3. [Create Firestore](https://console.firebase.google.com/project/almahy-hr-systems/firestore) database
4. Deploy rules from `firestore.rules` (Firebase Console → Firestore → Rules, paste file, Publish)

## Google Sheet

- Spreadsheet ID: `1nZ90eHbxaOPVUWI1S1giuUFHICLgo2SG`
- Share the sheet with **althakeel.com@gmail.com** (Viewer or higher)
- Dev startup runs `sync:sheet` so `/public/data/register-cache.json` is always fresh
- Runtime also serves `/api/google-sheet.xlsx` for live re-import

## Roles

- **Owner** — everything, including Settings, visa quotas, permanent delete, invite HR/Employee
- **HR (Editor)** — register, leave, attendance corrections, link logins, invite Employees; no Settings/quotas/permanent delete
- **Employee** — own portal only (leave, balance, check-in/out); cannot see other staff data

## Invite staff

Settings (Owner) or Staff access → **Invite staff by email**. They sign in with that Google email and inherit the role.

Optional automatic email: set `RESEND_API_KEY` in `.env`. Without it, Gmail compose opens so you can Send the invitation yourself.

Publish updated `firestore.rules` after pulling this change.

## Flow

1. Sign in with Google (Firebase Auth)
2. Register hydrates from the connected sheet snapshot (~108 staff)
3. Owner can re-import from Settings → Import from Google Sheet
4. Invite staff by email from Settings / Staff access
