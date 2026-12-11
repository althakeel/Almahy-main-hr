import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

export const runtime = 'nodejs';

type Body = {
  to?: string;
  empName?: string;
  empCode?: string;
  company?: string;
  title?: string;
  lastDay?: string;
  reason?: string;
  ref?: string;
  sentBy?: string;
};

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
  const attempts: { port: number; secure: boolean }[] = [
    {
      port: configuredPort,
      secure: process.env.SMTP_SECURE === 'true' || configuredPort === 465,
    },
    { port: 465, secure: true },
    { port: 587, secure: false },
  ].filter((a, i, arr) => arr.findIndex((b) => b.port === a.port && b.secure === a.secure) === i);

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
  return { ok: false, error: `SMTP failed (${host}): ${errors.join(' | ').slice(0, 400)}` };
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
    const to = (body.to || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return NextResponse.json({ ok: false, error: 'Valid personal email is required' }, { status: 400 });
    }
    if (!body.empName?.trim() || !body.lastDay?.trim()) {
      return NextResponse.json(
        { ok: false, error: 'Employee name and last working day are required' },
        { status: 400 },
      );
    }

    const company = body.company || 'Almahy Legal Services';
    const subject = `Employment termination notice — ${body.empName}`;
    const text = [
      `Dear ${body.empName},`,
      ``,
      `This notice confirms that your employment with ${company} has been terminated.`,
      ``,
      body.empCode ? `Staff code: ${body.empCode}` : '',
      body.title ? `Position: ${body.title}` : '',
      `Last working day: ${body.lastDay}`,
      body.ref ? `Reference: ${body.ref}` : '',
      body.reason ? `Reason: ${body.reason}` : '',
      ``,
      `Please contact HR for final settlement, documents, and visa cancellation steps if applicable.`,
      ``,
      body.sentBy ? `Issued by: ${body.sentBy}` : '',
      `— Almahy Human Resources`,
    ]
      .filter(Boolean)
      .join('\n');

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width"/><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#efe6d8">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efe6d8;padding:28px 12px">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fffcf7;border-radius:16px;overflow:hidden;border:1px solid #e2d6c4">
        <tr><td style="background:#1a0e0c;padding:24px 36px">
          <div style="font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#e8d5a8;font-weight:600">Almahy Legal Services</div>
          <div style="font-family:Georgia,Times New Roman,serif;font-size:22px;color:#f1eff0;margin-top:4px">Employment termination</div>
        </td></tr>
        <tr><td style="height:3px;background:linear-gradient(90deg,#e65747,#e8d5a8);font-size:0;line-height:0">&nbsp;</td></tr>
        <tr><td style="padding:28px 36px 8px;font-family:Georgia,Times New Roman,serif;font-size:22px;color:#160a0a">
          Dear ${escapeHtml(body.empName)},
        </td></tr>
        <tr><td style="padding:0 36px 20px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:15px;color:#6b5e55;line-height:1.55">
          This notice confirms that your employment with <strong>${escapeHtml(company)}</strong> has been terminated.
        </td></tr>
        <tr><td style="padding:0 36px 24px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf6f0;border-radius:12px;border:1px solid #e2d6c4">
            <tr><td style="padding:16px 18px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:14px;color:#160a0a;line-height:1.75">
              ${body.empCode ? `<div><span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Staff code</span><br/>${escapeHtml(body.empCode)}</div><br/>` : ''}
              ${body.title ? `<div><span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Position</span><br/>${escapeHtml(body.title)}</div><br/>` : ''}
              <div><span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Last working day</span><br/>${escapeHtml(body.lastDay)}</div>
              ${body.ref ? `<br/><div><span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Reference</span><br/>${escapeHtml(body.ref)}</div>` : ''}
              ${body.reason ? `<br/><div><span style="color:#9a7635;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;font-weight:700">Reason</span><br/>${escapeHtml(body.reason)}</div>` : ''}
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:0 36px 28px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:13px;color:#6b5e55;line-height:1.55">
          Please contact HR for final settlement, documents, and visa cancellation steps if applicable.
          ${body.sentBy ? `<br/><br/>Issued by: ${escapeHtml(body.sentBy)}` : ''}
        </td></tr>
        <tr><td style="background:#f7f2ea;border-top:1px solid #e2d6c4;padding:18px 36px;font-family:Montserrat,Segoe UI,Arial,sans-serif;font-size:11px;letter-spacing:0.06em;color:#9a7635;text-align:center">
          ALMAHY LEGAL SERVICES · HUMAN RESOURCES
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    const from =
      process.env.INVITE_FROM_EMAIL ||
      `Almahy HR <${process.env.SMTP_USER || 'promotion@almahy.com'}>`;
    const links = fallbackLinks(to, subject, text);

    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      const smtp = await sendViaSmtp({ to, subject, text, html, from });
      if (smtp.ok) {
        return NextResponse.json({ ok: true, sent: true, via: 'smtp', from });
      }
      return NextResponse.json({
        ok: true,
        sent: false,
        ...links,
        error: smtp.error,
        hint: 'Termination is saved. Open Gmail/mailto to send the notice, or fix SMTP on Vercel.',
      });
    }

    if (process.env.RESEND_API_KEY) {
      const resend = await sendViaResend({ to, subject, text, html, from });
      if (resend.ok) {
        return NextResponse.json({ ok: true, sent: true, via: 'resend', from });
      }
      return NextResponse.json({
        ok: true,
        sent: false,
        ...links,
        error: resend.error,
        hint: 'Termination is saved. Configure SMTP_USER/SMTP_PASS for Almahy mail.',
      });
    }

    return NextResponse.json({
      ok: true,
      sent: false,
      ...links,
      error: 'No mail transport configured (set SMTP_USER + SMTP_PASS).',
      hint: 'Termination is saved. Use the Gmail link to send the notice manually.',
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Termination email API failed' },
      { status: 500 },
    );
  }
}
