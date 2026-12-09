import { NextResponse } from 'next/server';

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
  const appUrl = (body.appUrl || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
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

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    const email = (body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ ok: false, error: 'Invalid email' }, { status: 400 });
    }

    const { subject, text, appUrl } = buildMessage({ ...body, email });
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.5;color:#1a2332">
      <h2 style="color:#ff4a1c;margin:0 0 12px">Almahy Staff & Visa Desk</h2>
      <p>You are invited to the desk.</p>
      <p><strong>Invited by:</strong> ${escapeHtml(body.invitedBy || 'Almahy HR')}<br/>
      <strong>Access:</strong> ${body.role === 'hr' ? 'HR (Editor)' : 'Employee'}
      ${body.empName ? `<br/><strong>Linked employee:</strong> ${escapeHtml(body.empName)}` : ''}</p>
      <p><a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#ff4a1c;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">Open Staff & Visa Desk</a></p>
      <p style="color:#5c6b7e;font-size:14px">Sign in with Google using <strong>${escapeHtml(email)}</strong>.</p>
      <p style="color:#5c6b7e;font-size:13px">${
        body.role === 'employee'
          ? 'Employees only see their own portal — not other staff data.'
          : 'HR can manage the register; Settings, quotas and permanent delete stay Owner-only.'
      }</p>
    </div>`;

    const resendKey = process.env.RESEND_API_KEY;
    const from = process.env.INVITE_FROM_EMAIL || 'Almahy HR <onboarding@resend.dev>';

    const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
    const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

    if (resendKey) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject,
          text,
          html,
        }),
      });
      if (!r.ok) {
        const detail = await r.text();
        // Still return Gmail fallback so invite UX doesn't die on domain/from limits
        return NextResponse.json({
          ok: true,
          sent: false,
          mailto,
          gmail,
          error: `Resend: ${detail}`,
          hint: 'Verify a domain in Resend and set INVITE_FROM_EMAIL to an address on that domain.',
        });
      }
      return NextResponse.json({ ok: true, sent: true });
    }

    return NextResponse.json({
      ok: true,
      sent: false,
      mailto,
      gmail,
      hint: 'Add RESEND_API_KEY to .env for automatic email delivery.',
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Invite API failed' },
      { status: 500 },
    );
  }
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
