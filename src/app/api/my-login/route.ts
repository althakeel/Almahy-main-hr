import { NextResponse } from 'next/server';
import { getAdminAuth, setEmployeePassword } from '../../../lib/adminAuth';
import { findStaffForCaller, saveStaffPin } from '../../../lib/staffLogin';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const header = req.headers.get('authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!idToken) {
      return NextResponse.json({ ok: false, error: 'Sign in again, then save your password or code.' }, { status: 401 });
    }
    const auth = await getAdminAuth();
    if (!auth) {
      return NextResponse.json(
        { ok: false, error: 'The desk cannot save a login yet.' },
        { status: 500 },
      );
    }
    const caller = await auth.verifyIdToken(idToken);
    const email = (caller.email || '').trim().toLowerCase();
    const body = (await req.json()) as { password?: string; pin?: string };
    const password = (body.password || '').trim();
    const pin = (body.pin || '').trim();
    if (!password && !pin) {
      return NextResponse.json({ ok: false, error: 'Enter a new password, a 4-digit code, or both.' }, { status: 400 });
    }
    if (password && password.length < 6) {
      return NextResponse.json({ ok: false, error: 'Password must be at least 6 characters.' }, { status: 400 });
    }
    if (pin && !/^\d{4}$/.test(pin)) {
      return NextResponse.json({ ok: false, error: 'The code must be 4 digits.' }, { status: 400 });
    }

    const done: string[] = [];
    if (password) {
      if (!email) {
        return NextResponse.json({ ok: false, error: 'This sign-in has no email, so the password cannot be changed.' }, { status: 400 });
      }
      const saved = await setEmployeePassword(email, password);
      if (!saved.ok) return NextResponse.json({ ok: false, error: saved.error }, { status: 400 });
      done.push('Password saved. Sign in next time with this email and the new password.');
    }
    if (pin) {
      const staff = await findStaffForCaller(caller.uid, email);
      if (!staff?.code) {
        return NextResponse.json(
          {
            ok: false,
            error: done.length
              ? `${done.join(' ')} The code was not saved because this login is not linked to a staff ID.`
              : 'This login is not linked to a staff ID, so the code cannot be saved.',
          },
          { status: 400 },
        );
      }
      const saved = await saveStaffPin(staff.code, pin);
      if (!saved.ok) return NextResponse.json({ ok: false, error: saved.error }, { status: 400 });
      done.push(`Code saved for ${staff.code}.`);
    }
    return NextResponse.json({ ok: true, message: done.join(' ') });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not save your login' },
      { status: 500 },
    );
  }
}
