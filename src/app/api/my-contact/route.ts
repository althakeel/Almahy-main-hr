import { NextResponse } from 'next/server';
import { getAdminAuth } from '../../../lib/adminAuth';
import { saveStaffContact } from '../../../lib/staffLogin';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const header = req.headers.get('authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!idToken) {
      return NextResponse.json({ ok: false, error: 'Sign in again, then save your details.' }, { status: 401 });
    }
    const auth = await getAdminAuth();
    if (!auth) {
      return NextResponse.json({ ok: false, error: 'The desk cannot save contact details yet.' }, { status: 500 });
    }
    const caller = await auth.verifyIdToken(idToken);
    const body = (await req.json()) as { mobile?: string; email?: string };
    const saved = await saveStaffContact(caller.uid, caller.email, body.mobile || '', body.email || '');
    if (!saved.ok) return NextResponse.json({ ok: false, error: saved.error }, { status: 400 });
    return NextResponse.json({ ok: true, message: 'Personal number and email saved.' });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not save your details' },
      { status: 500 },
    );
  }
}
