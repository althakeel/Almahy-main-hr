import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { getAdminAuth, NEW_STAFF_PASSWORD, setEmployeePassword } from '../../../lib/adminAuth';
import { sendDeskMail } from '../../../lib/sendDeskMail';
const CONFIG_MARKER = Buffer.from('<<<ALMAHYCFG1>>>');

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
    const signedInEmail = account.email.trim().toLowerCase();
    const body = (await req.json().catch(() => ({}))) as {
      refreshToken?: string;
      dutyEnd?: string;
      empCode?: string;
    };
    const empCode = (body.empCode || '').trim();
    let email = signedInEmail;
    let staffName = '';
    let staffCode = '';
    let dutyEnd = (body.dutyEnd || '').trim();
    let refreshToken = (body.refreshToken || '').trim();
    if (empCode) {
      const auth = await getAdminAuth();
      if (!auth) {
        return NextResponse.json(
          { ok: false, error: 'The desk cannot set up a personal app yet.' },
          { status: 500 },
        );
      }
      const caller = await auth.verifyIdToken(idToken);
      const { getFirestore } = await import('firebase-admin/firestore');
      const db = getFirestore();
      const profile = await db.collection('users').doc(caller.uid).get();
      const callerRole = String(profile.data()?.role || '');
      if (callerRole !== 'hr' && callerRole !== 'owner') {
        return NextResponse.json({ ok: false, error: 'Only HR can download an app for someone else.' }, { status: 403 });
      }
      const emp = await db.collection('employees').doc(empCode).get();
      if (!emp.exists) {
        return NextResponse.json({ ok: false, error: 'That staff record was not found.' }, { status: 404 });
      }
      const data = emp.data() || {};
      email = String(data.mail_p || data.mail_c || '').trim().toLowerCase();
      staffName = String(data.name || '');
      staffCode = String(data.code || emp.id);
      dutyEnd = dutyEnd || String(data.dutyEnd || '');
      refreshToken = '';
      if (!email) {
        return NextResponse.json(
          { ok: false, error: `${staffName || staffCode} has no email on the staff record.` },
          { status: 400 },
        );
      }
    }
    if (!staffCode) {
      const authLookup = await getAdminAuth();
      if (authLookup) {
        const { getFirestore } = await import('firebase-admin/firestore');
        const emps = await getFirestore().collection('employees').get();
        for (const row of emps.docs) {
          const data = row.data();
          const blob = `${data.mail_c || ''} ${data.mail_p || ''}`.toLowerCase();
          if (!blob.includes(email)) continue;
          staffCode = String(data.code || row.id);
          staffName = staffName || String(data.name || '');
          if (!dutyEnd) dutyEnd = String(data.dutyEnd || '');
          break;
        }
      }
    }
    let password = '';
    const authForPassword = await getAdminAuth();
    if (authForPassword) {
      const { getFirestore } = await import('firebase-admin/firestore');
      const emps = await getFirestore().collection('employees').get();
      for (const row of emps.docs) {
        const data = row.data();
        const blob = `${data.mail_c || ''} ${data.mail_p || ''}`.toLowerCase();
        if (!blob.includes(email)) continue;
        const known = String(data.deskPassword || '').trim();
        if (known.length >= 6) password = known;
        break;
      }
    }
    const saved = await setEmployeePassword(email, NEW_STAFF_PASSWORD, staffName || undefined, {
      onlyIfMissing: true,
    });
    if (saved.ok && saved.passwordSet) {
      password = NEW_STAFF_PASSWORD;
      await sendDeskMail({
        to: email,
        subject: 'Your Almahy attendance app password',
        text: [
          `This attendance app is for ${staffName || email}${staffCode ? ` (${staffCode})` : ''}.`,
          'The same password is inside the downloaded app.',
          '',
          staffCode ? `Staff ID: ${staffCode}` : '',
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
    if (empCode && !saved.ok) {
      return NextResponse.json(
        { ok: false, error: `Could not create ${staffName || email}'s app password.` },
        { status: 500 },
      );
    }
    let setupToken = '';
    const authForToken = await getAdminAuth();
    if (empCode && saved.ok && authForToken) {
      setupToken = await authForToken.createCustomToken(saved.uid);
    } else if (!refreshToken && authForToken && account.localId) {
      setupToken = await authForToken.createCustomToken(account.localId);
    }
    if (!refreshToken && !setupToken && !password) {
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
      password,
      staffCode,
      staffName,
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
    const exePath = path.join(process.cwd(), 'public', 'downloads', 'AlmahyAttendance.exe');
    if (!fs.existsSync(exePath)) {
      return NextResponse.json({ ok: false, error: 'The attendance app is not on this site yet.' }, { status: 500 });
    }
    const packed = Buffer.concat([
      fs.readFileSync(exePath),
      CONFIG_MARKER,
      Buffer.from(JSON.stringify(config), 'utf8'),
    ]);
    const fileName = `AlmahyAttendance-${staffCode || 'Setup'}.exe`;
    return new NextResponse(new Uint8Array(packed), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${fileName}"`,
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
