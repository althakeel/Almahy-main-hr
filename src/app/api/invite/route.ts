import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { randomInt } from 'node:crypto';
import { setEmployeePassword } from '../../../lib/adminAuth';
import { saveStaffPin } from '../../../lib/staffLogin';

export const runtime = 'nodejs';

type Body = {
  email?: string;
  role?: string;
  empName?: string;
  invitedBy?: string;
  appUrl?: string;
  token?: string;
  password?: string;
  empCode?: string;
  pin?: string;
};

function buildMessage(body: Body & { password?: string; pin?: string; empCode?: string }) {
  const appUrl = (body.appUrl || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(
    /\/$/,
    '',
  );
  const roleLabel = body.role === 'hr' ? 'HR (Editor)' : 'Employee';
  const subject = 'Invitation — Almahy Staff & Visa Desk';
  const lines = [
    `You are invited to Almahy Staff & Visa Desk.`,
    ``,
    `Invited by: ${body.invitedBy || 'Almahy HR'}`,
    `Access: ${roleLabel}`,
    body.empName ? `Linked employee: ${body.empName}` : '',
    ``,
    `Open the desk:`,
    appUrl,
    ``,
    `Sign in with either:`,
    `• Google — use this email (${body.email})`,
    body.password
      ? `• Email & password — Email: ${body.email}  Password: ${body.password}`
      : `• Email & password — create an account on the login page with this same email`,
    body.pin && body.empCode
      ? `• Staff ID & 4-digit code — ID: ${body.empCode}  Code: ${body.pin}`
      : '',
    ``,
    body.role === 'employee'
      ? `As Employee you only see your own portal (leave, balance, check-in/out). You cannot see other staff data.`
      : `As HR you can manage the register, leave and attendance. Settings, visa quotas and permanent delete stay Owner-only.`,
    ``,
    `— Almahy HR`,
  ].filter(Boolean);
  const text = lines.join('\n');
  return { subject, text, appUrl };
}

async function createFirebaseEmailUser(
  email: string,
  password: string,
): Promise<{ ok: true; uid: string } | { ok: false; error: string }> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) return { ok: false, error: 'Firebase API key missing' };
  const r = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const data = (await r.json()) as { localId?: string; error?: { message?: string } };
  if (!r.ok) {
    const msg = data.error?.message || 'Could not create account';
    if (/EMAIL_EXISTS/i.test(msg)) {
      return { ok: true, uid: 'existing' };
    }
    return { ok: false, error: msg };
  }
  return { ok: true, uid: data.localId || '' };
}

function fallbackLinks(email: string, subject: string, text: string) {
  return {
    mailto: `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`,
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`,
  };
}

async function sendViaSmtp(opts: {
  to: string;
  subject: string;
  text: string;
  html: string;
  from: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS;
  if (!user || !pass) return { ok: false, error: 'SMTP_USER / SMTP_PASS not set' };

  const host = process.env.SMTP_HOST?.trim() || 'mail.almahy.com';
  const configuredPort = Number(process.env.SMTP_PORT || 465);
  // Almahy mailbox is hosted on mail.almahy.com (cPanel). Try SSL 465 then STARTTLS 587.
  const attempts: { port: number; secure: boolean }[] = [
    {
      port: configuredPort,
      secure: process.env.SMTP_SECURE === 'true' || configuredPort === 465,
    },
    { port: 465, secure: true },
    { port: 587, secure: false },
  ].filter(
    (a, i, arr) => arr.findIndex((b) => b.port === a.port && b.secure === a.secure) === i,
  );

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const transporter = nodemailer.createTransport({
        host,
        port: attempt.port,
        secure: attempt.secure,
        auth: { user, pass },
        tls: { rejectUnauthorized: false },
      });
      await transporter.sendMail({
        from: opts.from,
        to: opts.to,
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
      });
      return { ok: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'SMTP send failed';
      errors.push(`${host}:${attempt.port} → ${msg}`);
    }
  }

  const joined = errors.join(' | ').slice(0, 400);
  if (/Invalid login|Username and Password not accepted|EAUTH|535/i.test(joined)) {
    return {
      ok: false,
      error: `SMTP login failed for ${user} on ${host}. Check SMTP_USER / SMTP_PASS on Vercel (cPanel mailbox password).`,
    };
  }
  return { ok: false, error: `SMTP failed (${host}): ${joined}` };
}

async function sendViaResend(opts: {
  to: string;
  subject: string;
  text: string;
  html: string;
  from: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) return { ok: false, error: 'RESEND_API_KEY not set' };

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: opts.from,
      to: [opts.to],
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    }),
  });
  if (!r.ok) {
    const detail = await r.text();
    return { ok: false, error: `Resend (${r.status}): ${detail.slice(0, 220)}` };
  }
  return { ok: true };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    const email = (body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ ok: false, error: 'Invalid email' }, { status: 400 });
    }

    const password = (body.password || '').trim();
    const pin = (body.pin || '').trim();
    const empCode = (body.empCode || '').trim();
    if (pin && !/^\d{4}$/.test(pin)) {
      return NextResponse.json({ ok: false, error: 'The code must be 4 digits' }, { status: 400 });
    }
    if (pin && !empCode) {
      return NextResponse.json(
        { ok: false, error: 'Link a staff member before saving a 4-digit code' },
        { status: 400 },
      );
    }
    let accountNote: string | undefined;
    if (password) {
      if (password.length < 6) {
        return NextResponse.json(
          { ok: false, error: 'Password must be at least 6 characters' },
          { status: 400 },
        );
      }
      const adminSet = await setEmployeePassword(email, password, body.empName);
      if (adminSet.ok) {
        accountNote = adminSet.created
          ? 'Email/password account created.'
          : 'Existing account password was reset.';
      } else {
        const created = await createFirebaseEmailUser(email, password);
        if (!created.ok) {
          return NextResponse.json(
            { ok: false, error: `Could not create login: ${created.error}` },
            { status: 400 },
          );
        }
        accountNote =
          created.uid === 'existing'
            ? `Account already existed — password not changed (${adminSet.error}). Use Staff access → Reset password, or add FIREBASE_SERVICE_ACCOUNT_JSON.`
            : 'Email/password account created.';
      }
    }

    if (pin && !password) {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
      const hidden = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('');
      await setEmployeePassword(email, hidden, body.empName);
    }

    if (pin) {
      const saved = await saveStaffPin(empCode, pin);
      if (!saved.ok) {
        return NextResponse.json({ ok: false, error: saved.error }, { status: 400 });
      }
      accountNote = accountNote ? `${accountNote} 4-digit code saved.` : '4-digit code saved.';
    }

    const { subject, text, appUrl } = buildMessage({
      ...body,
      email,
      password: password || undefined,
      pin: pin || undefined,
      empCode: empCode || undefined,
    });
    const roleLabel = body.role === 'hr' ? 'HR (Editor)' : 'Employee';
    const roleHint =
      body.role === 'employee'
        ? 'You will only see your own portal — leave, balance, and check-in/out.'
        : 'You can manage the register, leave and attendance. Settings stay Owner-only.';
    const credBlock = password
      ? `<tr><td style="padding:0 36px 24px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ea;border:1px solid #e2d6c4;border-radius:10px">
            <tr><td style="padding:16px 18px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:14px;color:#160a0a;line-height:1.6">
              <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#9a7635;font-weight:700;margin-bottom:8px">Your login</div>
              <strong>Email</strong> &nbsp; ${escapeHtml(email)}<br/>
              <strong>Password</strong> &nbsp; ${escapeHtml(password)}
              ${pin && empCode ? `<br/><strong>Staff ID</strong> &nbsp; ${escapeHtml(empCode)}<br/><strong>4-digit code</strong> &nbsp; ${escapeHtml(pin)}` : ''}
            </td></tr>
          </table>
        </td></tr>`
      : `<tr><td style="padding:0 36px 20px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:13px;color:#6b5e55;line-height:1.55">
          ${
            pin && empCode
              ? `<strong>Staff ID</strong> ${escapeHtml(empCode)}<br/><strong>4-digit code</strong> ${escapeHtml(pin)}<br/>On the login page choose <strong>ID</strong>, then the 4-digit code.`
              : `No password set yet — on the login page choose <strong>Create account</strong> with <strong>${escapeHtml(email)}</strong>.`
          }
        </td></tr>`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width"/><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#efe6d8">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efe6d8;padding:28px 12px">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fffcf7;border-radius:16px;overflow:hidden;border:1px solid #e2d6c4;box-shadow:0 18px 40px rgba(22,10,10,0.08)">
        <tr><td style="background:linear-gradient(165deg,#1a0e0c 0%,#160a0a 100%);padding:28px 36px 24px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td width="44" valign="middle">
                <div style="width:40px;height:40px;border-radius:10px;background:linear-gradient(145deg,#e8d5a8,#b38d42,#9a7635);color:#160a0a;font-family:Georgia,serif;font-size:20px;font-weight:700;text-align:center;line-height:40px">A</div>
              </td>
              <td valign="middle" style="padding-left:12px">
                <div style="font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#e8d5a8;font-weight:600">Almahy Legal Services</div>
                <div style="font-family:Georgia,Times New Roman,serif;font-size:22px;color:#f1eff0;margin-top:2px">Staff &amp; Visa Desk</div>
              </td>
            </tr>
          </table>
        </td></tr>
        <tr><td style="height:3px;background:linear-gradient(90deg,#e8d5a8,#b38d42,#9a7635);font-size:0;line-height:0">&nbsp;</td></tr>
        <tr><td style="padding:32px 36px 8px;font-family:Georgia,Times New Roman,serif;font-size:26px;line-height:1.25;color:#160a0a">
          You&rsquo;re invited
        </td></tr>
        <tr><td style="padding:0 36px 20px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:15px;color:#6b5e55;line-height:1.55">
          Join the Almahy internal HR desk for staff register, visas, leave and attendance.
        </td></tr>
        <tr><td style="padding:0 36px 24px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf6f0;border-radius:12px;border:1px solid #e2d6c4">
            <tr><td style="padding:16px 18px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:14px;color:#160a0a;line-height:1.7">
              <span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Invited by</span><br/>
              ${escapeHtml(body.invitedBy || 'Almahy HR')}<br/><br/>
              <span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Access</span><br/>
              ${escapeHtml(roleLabel)}
              ${body.empName ? `<br/><br/><span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Linked staff</span><br/>${escapeHtml(body.empName)}` : ''}
            </td></tr>
          </table>
        </td></tr>
        <tr><td align="center" style="padding:4px 36px 28px">
          <a href="${escapeHtml(appUrl)}" style="display:inline-block;background:linear-gradient(165deg,#c9a353,#b38d42,#9a7635);color:#ffffff;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;padding:14px 28px;border-radius:8px">Open Staff &amp; Visa Desk</a>
        </td></tr>
        <tr><td style="padding:0 36px 12px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:14px;color:#160a0a;line-height:1.55">
          Sign in with <strong>Google</strong> using <strong>${escapeHtml(email)}</strong>, or with <strong>email &amp; password</strong> on the login page.
        </td></tr>
        ${credBlock}
        <tr><td style="padding:0 36px 28px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:13px;color:#6b5e55;line-height:1.55">
          ${escapeHtml(roleHint)}
        </td></tr>
        <tr><td style="background:#f7f2ea;border-top:1px solid #e2d6c4;padding:18px 36px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:11px;letter-spacing:0.06em;color:#9a7635;text-align:center">
          ALMAHY LEGAL SERVICES · DUBAI
        </td></tr>
      </table>
      <div style="font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:11px;color:#9a8f84;margin-top:16px;text-align:center">
        If the button does not work, open:<br/>
        <a href="${escapeHtml(appUrl)}" style="color:#9a7635">${escapeHtml(appUrl)}</a>
      </div>
    </td></tr>
  </table>
</body>
</html>`;

    const from =
      process.env.INVITE_FROM_EMAIL ||
      `Almahy HR <${process.env.SMTP_USER || 'promotion@almahy.com'}>`;
    const links = fallbackLinks(email, subject, text);

    // Almahy mailbox SMTP only — do not fall back to Resend test mode (403 for other recipients)
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      const smtp = await sendViaSmtp({ to: email, subject, text, html, from });
      if (smtp.ok) {
        return NextResponse.json({ ok: true, sent: true, via: 'smtp', from, accountNote });
      }
      return NextResponse.json({
        ok: true,
        sent: false,
        ...links,
        error: smtp.error,
        hint: 'Invite is saved. Fix SMTP on Vercel (mail.almahy.com, port 465 SSL), then Resend again.',
      });
    }

    // Resend only if SMTP is not configured at all
    if (process.env.RESEND_API_KEY) {
      const resendFrom =
        process.env.INVITE_FROM_EMAIL && !/resend\.dev/i.test(process.env.INVITE_FROM_EMAIL)
          ? process.env.INVITE_FROM_EMAIL
          : from;
      const resend = await sendViaResend({
        to: email,
        subject,
        text,
        html,
        from: resendFrom,
      });
      if (resend.ok) {
        return NextResponse.json({ ok: true, sent: true, via: 'resend', from: resendFrom, accountNote });
      }
      return NextResponse.json({
        ok: true,
        sent: false,
        ...links,
        error: resend.error,
        hint: 'Configure SMTP_USER/SMTP_PASS for promotion@almahy.com on Vercel — Resend test mode cannot email other people.',
      });
    }

    return NextResponse.json({
      ok: true,
      sent: false,
      ...links,
      error: 'No mail transport configured (set SMTP_USER + SMTP_PASS).',
      hint: 'Invite is saved. Configure Almahy SMTP on Vercel for background send.',
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Invite API failed' },
      { status: 500 },
    );
  }
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
