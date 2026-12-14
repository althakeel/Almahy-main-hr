import { NextResponse } from 'next/server';
import { getAdminAuth, grantEmployeeAccess } from '../../../lib/adminAuth';
import { clearStaffPin, findStaff, saveStaffPin, staffEmailMatches } from '../../../lib/staffLogin';
import { isSuperAdminEmail } from '../../../lib/admins';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const header = req.headers.get('authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    const auth = await getAdminAuth();
    if (!idToken) {
      return NextResponse.json({ ok: false, error: 'Sign in again, then save your code.' }, { status: 401 });
    }
    if (!auth) {
      return NextResponse.json({ ok: false, error: 'The desk cannot save a login code yet.' }, { status: 500 });
    }
    const caller = await auth.verifyIdToken(idToken);
    const { getFirestore } = await import('firebase-admin/firestore');
    const profile = await getFirestore().collection('users').doc(caller.uid).get();
    const role = String(profile.data()?.role || '');
    const body = (await req.json()) as { code?: string; pin?: string; clear?: boolean; email?: boolean };
    const own = await staffEmailMatches(body.code || '', caller.email);
    const allowed = own || role === 'hr' || role === 'owner' || isSuperAdminEmail(caller.email);
    if (!allowed) {
      return NextResponse.json({ ok: false, error: 'You can only change your own login code' }, { status: 403 });
    }
    const pin = (body.pin || '').trim();
    const result = body.clear ? await clearStaffPin(body.code || '') : await saveStaffPin(body.code || '', pin);
    if (result.ok && !body.clear) {
      const staff = await findStaff(body.code || '');
      if (staff?.email && auth) {
        try {
          const existing = await auth.getUserByEmail(staff.email);
          await grantEmployeeAccess(existing.uid, staff.email, staff.name);
        } catch {
          /* Code is saved. The Access row appears once a password login exists for this email. */
        }
      }
    }
    if (!result.ok || body.clear || !body.email) {
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    const staff = await findStaff(body.code || '');
    if (!staff?.email) {
      return NextResponse.json({ ...result, emailed: false, error: 'Code saved. This staff member has no email.' });
    }
    const userName = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS;
    if (!userName || !pass) {
      return NextResponse.json({ ...result, emailed: false, error: 'Code saved. Email is not set up on the desk yet.' });
    }
    const nodemailer = (await import('nodemailer')).default;
    const host = process.env.SMTP_HOST?.trim() || 'mail.almahy.com';
    const port = Number(process.env.SMTP_PORT || 465);
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      auth: { user: userName, pass },
      tls: { rejectUnauthorized: false },
    });
    await transporter.sendMail({
      from: process.env.INVITE_FROM_EMAIL || `Almahy HR <${userName}>`,
      to: staff.email,
      subject: 'Your Almahy 4-digit login code',
      text: `${staff.name ? `Dear ${staff.name},\n\n` : ''}Staff ID: ${staff.code}\n4-digit code: ${pin}\n\nSign in with ID, then the 4-digit code.`,
    });
    return NextResponse.json({ ...result, emailed: true });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not save the code' },
      { status: 500 },
    );
  }
}
