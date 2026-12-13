import nodemailer from 'nodemailer';

function smtpPass(): string {
  let pass = (process.env.SMTP_PASS || '').trim();
  if (
    (pass.startsWith('"') && pass.endsWith('"')) ||
    (pass.startsWith("'") && pass.endsWith("'"))
  ) {
    pass = pass.slice(1, -1);
  }
  return pass;
}

/** Send a desk email. Resend first, then the Almahy mailbox. */
export async function sendDeskMail(opts: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: true; via: 'resend' | 'smtp' } | { ok: false; error: string }> {
  const from =
    process.env.INVITE_FROM_EMAIL ||
    `Almahy HR <${process.env.SMTP_USER || 'promotion@almahy.com'}>`;
  const errors: string[] = [];
  const key = process.env.RESEND_API_KEY?.trim();
  if (key) {
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [opts.to],
          subject: opts.subject,
          text: opts.text,
          html: opts.html,
        }),
      });
      if (r.ok) return { ok: true, via: 'resend' };
      const detail = await r.text();
      errors.push(`Resend (${r.status}): ${detail.slice(0, 180)}`);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Resend failed');
    }
  }

  const user = process.env.SMTP_USER?.trim();
  const pass = smtpPass();
  if (user && pass) {
    const host = process.env.SMTP_HOST?.trim() || 'mail.almahy.com';
    const configuredPort = Number(process.env.SMTP_PORT || 465);
    const attempts = [
      {
        port: configuredPort,
        secure: process.env.SMTP_SECURE === 'true' || configuredPort === 465,
      },
      { port: 465, secure: true },
      { port: 587, secure: false },
    ].filter((a, i, arr) => arr.findIndex((b) => b.port === a.port && b.secure === a.secure) === i);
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
          from,
          to: opts.to,
          subject: opts.subject,
          text: opts.text,
          html: opts.html,
        });
        return { ok: true, via: 'smtp' };
      } catch (e) {
        errors.push(`${host}:${attempt.port} → ${e instanceof Error ? e.message : 'fail'}`);
      }
    }
  } else if (!key) {
    return { ok: false, error: 'Email is not set up on the desk yet.' };
  }

  return { ok: false, error: errors.join(' | ').slice(0, 400) || 'Could not send the email' };
}
