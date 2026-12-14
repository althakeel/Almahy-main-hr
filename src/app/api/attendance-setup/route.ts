import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAdminAuth, setEmployeePassword } from '../../../lib/adminAuth';
import { sendDeskMail } from '../../../lib/sendDeskMail';
import { replaceZipText } from '../../../lib/zipReplace';

function appPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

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
    let password = '';
    const made = appPassword();
    const saved = await setEmployeePassword(email, made);
    if (saved.ok) {
      password = made;
      await sendDeskMail({
        to: email,
        subject: 'Your Almahy attendance app password',
        text: [
          'Your attendance app login is below. The same password is inside the downloaded config.',
          '',
          `Email: ${email}`,
          `Password: ${password}`,
          '',
          'Sign in at https://office.almahy.com',
        ].join('\n'),
        html: `<p>Your attendance app login is below. The same password is inside the downloaded config.</p>
<p><strong>Email</strong> ${escapeHtml(email)}<br/><strong>Password</strong> ${escapeHtml(password)}</p>
<p><a href="https://office.almahy.com">Open the desk</a></p>`,
      });
    }
    const config = {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '',
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'almahy-hr-systems',
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'almahy-hr-systems.firebaseapp.com',
      email,
      password,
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
      breakHours: 5,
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
