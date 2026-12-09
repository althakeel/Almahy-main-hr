# Staff & Visa Desk

Next.js + Firebase Auth + Firestore HR desk. Staff data stays connected from the Almahy Google Sheet (bundled snapshot + live XLSX export).

## Super admin

`office9.almahy@gmail.com` is Owner automatically.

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
- Share the sheet with **office9.almahy@gmail.com** (Viewer or higher)
- Dev startup runs `sync:sheet` so `/public/data/register-cache.json` is always fresh
- Runtime also serves `/api/google-sheet.xlsx` for live re-import

## Flow

1. Sign in with Google (Firebase Auth)
2. Register hydrates from the connected sheet snapshot (~108 staff)
3. Owner can re-import from Settings → Import from Google Sheet
