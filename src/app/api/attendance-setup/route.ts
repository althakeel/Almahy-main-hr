import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { getAdminAuth } from '../../../lib/adminAuth';
import { replaceZipText } from '../../../lib/zipReplace';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const header = req.headers.get('authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!idToken) {
      return NextResponse.json(
        { ok: false, error: 'Sign in first so the app can be set up as you.' },
        { status: 401 },
      );
    }
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '';
    const lookup = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    const looked = (await lookup.json()) as { users?: { email?: string; localId?: string }[]; error?: { message?: string } };
    const account = looked.users?.[0];
    if (!lookup.ok || !account?.email) {
      return NextResponse.json(
        { ok: false, error: 'Your sign-in expired. Sign out, sign in again, then download.' },
        { status: 401 },
      );
    }
    const email = account.email.trim().toLowerCase();
    const body = (await req.json().catch(() => ({}))) as { refreshToken?: string; dutyEnd?: string };
    const refreshToken = (body.refreshToken || '').trim();
    const dutyEnd = (body.dutyEnd || '').trim();
    let setupToken = '';
    if (!refreshToken) {
      const auth = await getAdminAuth();
      if (auth && account.localId) setupToken = await auth.createCustomToken(account.localId);
    }
    if (!refreshToken && !setupToken) {
      return NextResponse.json(
        { ok: false, error: 'Could not read this sign-in. Sign out, sign in again, then download.' },
        { status: 400 },
      );
    }
    const config = {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '',
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'almahy-hr-systems',
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'almahy-hr-systems.firebaseapp.com',
      email,
      password: '',
      setupToken,
      refreshToken,
      appUrl: 'https://office.almahy.com',
      mode: 'employee',
      silent: true,
      hideTray: true,
      autoCheckInOnStart: true,
      autoCheckOutOnExit: true,
      sessionFollowLaptop: true,
      resumeAfterBreak: true,
      autoCheckOutAt: dutyEnd,
      timezone: 'Asia/Dubai',
    };
    const zipPath = path.join(process.cwd(), 'public', 'downloads', 'AlmahyAttendance-Setup.zip');
    if (!fs.existsSync(zipPath)) {
      return NextResponse.json({ ok: false, error: 'The attendance installer is not on this site yet.' }, { status: 500 });
    }
    const packed = replaceZipText(fs.readFileSync(zipPath), 'config.json', `${JSON.stringify(config, null, 2)}\n`);
    return new NextResponse(new Uint8Array(packed), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="AlmahyAttendance-Setup.zip"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not prepare the app' },
      { status: 500 },
    );
  }
}
