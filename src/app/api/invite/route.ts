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
};

function buildMessage(body: Body) {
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
    `Open the desk and sign in with Google using this email (${body.email}):`,
    appUrl,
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

  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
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
    if (/Invalid login|Username and Password not accepted|EAUTH/i.test(msg)) {
      return {
        ok: false,
        error:
          'SMTP login failed for promotion@almahy.com. If this is Google Workspace, create an App Password and set SMTP_PASS to that (not the normal mailbox password).',
      };
    }
    return { ok: false, error: `SMTP: ${msg.slice(0, 280)}` };
  }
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

    const { subject, text, appUrl } = buildMessage({ ...body, email });
    const html = `<div style="font-family:Montserrat,Segoe UI,Arial,sans-serif;line-height:1.5;color:#160a0a">
      <h2 style="font-family:Georgia,serif;color:#b38d42;margin:0 0 12px">Almahy Staff & Visa Desk</h2>
      <p>You are invited to the desk.</p>
      <p><strong>Invited by:</strong> ${escapeHtml(body.invitedBy || 'Almahy HR')}<br/>
      <strong>Access:</strong> ${body.role === 'hr' ? 'HR (Editor)' : 'Employee'}
      ${body.empName ? `<br/><strong>Linked employee:</strong> ${escapeHtml(body.empName)}` : ''}</p>
      <p><a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#b38d42;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">Open Staff & Visa Desk</a></p>
      <p style="color:#6b5e55;font-size:14px">Sign in with Google using <strong>${escapeHtml(email)}</strong>.</p>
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

    // Prefer Almahy mailbox SMTP (background send)
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      const smtp = await sendViaSmtp({ to: email, subject, text, html, from });
      if (smtp.ok) {
        return NextResponse.json({ ok: true, sent: true, via: 'smtp', from });
      }
      // Fall through to Resend if configured
      if (process.env.RESEND_API_KEY) {
        const resend = await sendViaResend({ to: email, subject, text, html, from });
        if (resend.ok) {
          return NextResponse.json({ ok: true, sent: true, via: 'resend', from });
        }
        return NextResponse.json({
          ok: true,
          sent: false,
          ...links,
          error: `${smtp.error} | ${resend.error}`,
          hint: 'Invite is saved. Add working SMTP on Vercel, or use Gmail manually.',
        });
      }
      return NextResponse.json({
        ok: true,
        sent: false,
        ...links,
        error: smtp.error,
        hint: 'Invite is saved. Fix SMTP credentials on the server, or use Gmail manually.',
      });
    }

    if (process.env.RESEND_API_KEY) {
      const resend = await sendViaResend({ to: email, subject, text, html, from });
      if (resend.ok) return NextResponse.json({ ok: true, sent: true, via: 'resend', from });
      return NextResponse.json({
        ok: true,
        sent: false,
        ...links,
        error: resend.error,
        hint: 'Invite is saved. Configure SMTP_USER/SMTP_PASS for promotion@almahy.com.',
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
