import { NextResponse } from 'next/server';
import { getAdminAuth, grantStaffAccessByEmail } from '../../../lib/adminAuth';

export const runtime = 'nodejs';

/** Signed-in staff whose email is already on the register get their desk role without an extra invite. */
export async function POST(req: Request) {
  try {
    const header = req.headers.get('authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    const auth = await getAdminAuth();
    if (!auth || !idToken) {
      return NextResponse.json({ ok: false, error: 'Sign in again, then check access.' }, { status: 401 });
    }
    const caller = await auth.verifyIdToken(idToken);
    const email = (caller.email || '').trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ ok: false, error: 'This sign-in has no email.' }, { status: 400 });
    }
    const result = await grantStaffAccessByEmail(caller.uid, email, caller.name);
    return NextResponse.json(result, { status: result.ok ? 200 : 404 });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not check access' },
      { status: 500 },
    );
  }
}
