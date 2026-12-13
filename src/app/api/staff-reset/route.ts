import { NextResponse } from 'next/server';
import { randomInt } from 'node:crypto';
import { findStaffForReset, saveStaffPin } from '../../../lib/staffLogin';
import { setEmployeePassword } from '../../../lib/adminAuth';
import { sendDeskMail } from '../../../lib/sendDeskMail';

export const runtime = 'nodejs';

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function sendMail(to: string, subject: string, text: string, html: string) {
  const sent = await sendDeskMail({ to, subject, text, html });
  if (sent.ok) return { ok: true as const };
  return { ok: false as const, error: sent.error };
}

async function sendFirebaseResetLink(email: string) {
  const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '';
  if (!key) return { ok: false as const, error: 'Sign-in is not configured.' };
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${key}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
    },
  );
  const data = (await res.json()) as { error?: { message?: string } };
  if (!res.ok) {
    const msg = data.error?.message || 'Could not send the reset email';
    if (/EMAIL_NOT_FOUND/i.test(msg)) {
      return { ok: false as const, error: 'No password login exists for this email yet.' };
    }
    return { ok: false as const, error: msg };
  }
  return { ok: true as const };
}

function newPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { id?: string; kind?: string };
    const kind = body.kind === 'pin' ? 'pin' : 'password';
    const staff = await findStaffForReset(body.id || '');
    if (!staff) {
      return NextResponse.json(
        { ok: false, error: 'No staff record matches that ID or email.' },
        { status: 404 },
      );
    }

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://office.almahy.com').replace(/\/$/, '');
    let secret = '';
    let subject = '';
    let label = '';

    if (kind === 'pin') {
      secret = String(randomInt(1000, 10000));
      const saved = await saveStaffPin(staff.code, secret);
      if (!saved.ok) return NextResponse.json(saved, { status: 400 });
      subject = 'Your Almahy 4-digit login code';
      label = '4-digit code';
    } else {
      secret = newPassword();
      const saved = await setEmployeePassword(staff.email, secret);
      if (!saved.ok) {
        const link = await sendFirebaseResetLink(staff.email);
        if (!link.ok) return NextResponse.json({ ok: false, error: link.error }, { status: 400 });
        return NextResponse.json({ ok: true, email: staff.email, kind, via: 'link' });
      }
      subject = 'Your Almahy desk password';
      label = 'Password';
    }

    const text = [
      staff.name ? `Dear ${staff.name},` : 'Hello,',
      '',
      `Your desk ${label.toLowerCase()} was reset.`,
      '',
      `Staff ID: ${staff.code}`,
      `Email: ${staff.email}`,
      `${label}: ${secret}`,
      '',
      `Sign in at ${appUrl}`,
      'On the login page choose Staff ID, then password or 4-digit code.',
    ].join('\n');

    const html = `<p>${staff.name ? `Dear ${escapeHtml(staff.name)},` : 'Hello,'}</p>
<p>Your desk ${escapeHtml(label.toLowerCase())} was reset.</p>
<p><strong>Staff ID</strong> ${escapeHtml(staff.code)}<br/>
<strong>Email</strong> ${escapeHtml(staff.email)}<br/>
<strong>${escapeHtml(label)}</strong> ${escapeHtml(secret)}</p>
<p><a href="${escapeHtml(appUrl)}">Open the desk</a></p>`;

    const mailed = await sendMail(staff.email, subject, text, html);
    if (!mailed.ok && kind === 'password') {
      const link = await sendFirebaseResetLink(staff.email);
      if (link.ok) return NextResponse.json({ ok: true, email: staff.email, kind, via: 'link' });
    }
    if (!mailed.ok) return NextResponse.json({ ok: false, error: mailed.error }, { status: 500 });
    return NextResponse.json({ ok: true, email: staff.email, kind, via: 'password' });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not send the reset email' },
      { status: 500 },
    );
  }
}
