import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

export const runtime = 'nodejs';

type Body = {
  email?: string;
  role?: string;
  empName?: string;
  invitedBy?: string;
  appUrl?: string;
  token?: string;
  password?: string;
};

function buildMessage(body: Body & { password?: string }) {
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
    let accountNote: string | undefined;
    if (password) {
      if (password.length < 6) {
        return NextResponse.json(
          { ok: false, error: 'Password must be at least 6 characters' },
          { status: 400 },
        );
      }
      const created = await createFirebaseEmailUser(email, password);
      if (!created.ok) {
        return NextResponse.json(
          { ok: false, error: `Could not create login: ${created.error}` },
          { status: 400 },
        );
      }
      accountNote =
        created.uid === 'existing'
          ? 'Account already existed — password was not changed. They can sign in with the existing password or Google.'
          : 'Email/password account created.';
    }

    const { subject, text, appUrl } = buildMessage({
      ...body,
      email,
      password: password || undefined,
    });
    const html = `<div style="font-family:Montserrat,Segoe UI,Arial,sans-serif;line-height:1.5;color:#160a0a">
      <h2 style="font-family:Georgia,serif;color:#b38d42;margin:0 0 12px">Almahy Staff & Visa Desk</h2>
      <p>You are invited to the desk.</p>
      <p><strong>Invited by:</strong> ${escapeHtml(body.invitedBy || 'Almahy HR')}<br/>
      <strong>Access:</strong> ${body.role === 'hr' ? 'HR (Editor)' : 'Employee'}
      ${body.empName ? `<br/><strong>Linked employee:</strong> ${escapeHtml(body.empName)}` : ''}</p>
      <p><a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#b38d42;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">Open Staff & Visa Desk</a></p>
      <p style="color:#6b5e55;font-size:14px">
        Sign in with <strong>Google</strong> using <strong>${escapeHtml(email)}</strong>,
        or with <strong>email &amp; password</strong> on the login page.
      </p>
      ${
        password
          ? `<p style="background:#f7f2ea;border:1px solid #e2d6c4;padding:12px 14px;border-radius:8px;font-size:14px">
              <strong>Email:</strong> ${escapeHtml(email)}<br/>
              <strong>Password:</strong> ${escapeHtml(password)}
            </p>`
          : `<p style="color:#6b5e55;font-size:13px">If you do not have a password yet, choose <strong>Create account</strong> and use this same email.</p>`
      }
      <p style="color:#6b5e55;font-size:13px">${
        body.role === 'employee'
          ? 'Employees only see their own portal — not other staff data.'
          : 'HR can manage the register; Settings, quotas and permanent delete stay Owner-only.'
      }</p>
      <p style="color:#9a7635;font-size:12px;margin-top:18px">Almahy Legal Services</p>
    </div>`;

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
