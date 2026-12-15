import { NextResponse } from 'next/server';
import { applyInvitedRole, getAdminAuth } from '../../../lib/adminAuth';
import { isSuperAdminEmail } from '../../../lib/admins';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const header = req.headers.get('authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    const auth = await getAdminAuth();
    if (!auth || !idToken) {
      return NextResponse.json({ ok: false, error: 'Sign in again, then apply the role.' }, { status: 401 });
    }
    const caller = await auth.verifyIdToken(idToken);
    const { getFirestore } = await import('firebase-admin/firestore');
    const profile = await getFirestore().collection('users').doc(caller.uid).get();
    const callerRole = String(profile.data()?.role || '');
    if (callerRole !== 'owner' && callerRole !== 'hr' && !isSuperAdminEmail(caller.email)) {
      return NextResponse.json({ ok: false, error: 'Only an owner can apply a role.' }, { status: 403 });
    }
    const body = (await req.json()) as { email?: string; role?: string; empCode?: string; empName?: string };
    const result = await applyInvitedRole({
      email: body.email || '',
      role: body.role === 'hr' ? 'hr' : 'employee',
      empCode: body.empCode || '',
      empName: body.empName || '',
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not apply the role' },
      { status: 500 },
    );
  }
}
