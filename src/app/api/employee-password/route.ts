import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

export const runtime = 'nodejs';

type Body = {
  email?: string;
  password?: string;
  empName?: string;
  sendEmail?: boolean;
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

function jsonError(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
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
      await transporter.sendMail(opts);
      return { ok: true };
    } catch (e) {
      errors.push(`${host}:${attempt.port} → ${e instanceof Error ? e.message : 'fail'}`);
    }
  }
  return { ok: false, error: errors.join(' | ').slice(0, 400) };
}

export async function POST(req: Request) {
  try {
    let body: Body;
    try {
      body = (await req.json()) as Body;
    } catch {
      return jsonError('Invalid JSON body');
    }

    const email = (body.email || '').trim().toLowerCase();
    const password = (body.password || '').trim();

    const { setEmployeePassword } = await import('../../../lib/adminAuth');
    const result = await setEmployeePassword(email, password, body.empName);
    if (!result.ok) {
      return jsonError(result.error, 400);
    }

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
    const subject = 'Your Almahy Staff & Visa Desk password';
    const text = [
      body.empName ? `Dear ${body.empName},` : `Hello,`,
      ``,
      `Your desk login password has been ${result.created ? 'created' : 'reset'}.`,
      ``,
      `Email: ${email}`,
      `Password: ${password}`,
      ``,
      `Sign in at: ${appUrl}`,
      `You can also use Google with the same email.`,
      ``,
      body.sentBy ? `Set by: ${body.sentBy}` : '',
      `— Almahy HR`,
    ]
      .filter(Boolean)
      .join('\n');

    const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#efe6d8;font-family:Segoe UI,Arial,sans-serif">
  <table width="560" style="max-width:100%;margin:0 auto;background:#fffcf7;border-radius:14px;border:1px solid #e2d6c4">
    <tr><td style="padding:24px 28px;background:#1a0e0c;color:#f1eff0">
      <div style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:#e8d5a8">Almahy Legal Services</div>
      <div style="font-size:22px;margin-top:4px">Desk password ${result.created ? 'created' : 'reset'}</div>
    </td></tr>
    <tr><td style="padding:24px 28px;color:#160a0a;line-height:1.6">
      ${body.empName ? `<p>Dear ${escapeHtml(body.empName)},</p>` : '<p>Hello,</p>'}
      <p>Use these details to sign in to Staff &amp; Visa Desk:</p>
      <div style="background:#f7f2ea;border:1px solid #e2d6c4;border-radius:10px;padding:14px 16px">
        <strong>Email</strong> ${escapeHtml(email)}<br/>
        <strong>Password</strong> ${escapeHtml(password)}
      </div>
      <p style="margin-top:18px"><a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#b38d42;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px">Open desk</a></p>
      <p style="color:#6b5e55;font-size:13px">You can also sign in with Google using the same email.</p>
    </td></tr>
  </table>
</body></html>`;

    const links = fallbackLinks(email, subject, text);
    let emailed = false;
    let mailError: string | undefined;

    if (body.sendEmail !== false) {
      const from =
        process.env.INVITE_FROM_EMAIL ||
        `Almahy HR <${process.env.SMTP_USER || 'promotion@almahy.com'}>`;
      if (process.env.SMTP_USER && process.env.SMTP_PASS) {
        const smtp = await sendViaSmtp({ to: email, subject, text, html, from });
        if (smtp.ok) emailed = true;
        else mailError = smtp.error;
      } else {
        mailError = 'SMTP not configured — use Gmail link to send the password.';
      }
    }

    return NextResponse.json({
      ok: true,
      created: result.created,
      uid: result.uid,
      emailed,
      error: mailError,
      ...(!emailed && body.sendEmail !== false ? links : {}),
    });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : 'Password API failed', 500);
  }
}
