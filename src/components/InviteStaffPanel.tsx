'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import {
  applyInviteAccess,
  createStaffInvite,
  deleteInvite,
  listenInvites,
  markInviteEmailResult,
  reopenInvite,
  revokeInvite,
} from '../lib/firestore';
import type { InviteRole, StaffInvite } from '../types';
import { FieldSelect } from './FieldSelect';

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function firestoreHint(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/permission|insufficient|PERMISSION/i.test(msg)) {
    return 'Firestore blocked the invite. Publish firestore.rules in Firebase Console → Firestore → Rules.';
  }
  if (/timed out|unavailable|network/i.test(msg)) {
    return 'Firestore is slow or unreachable. Check the almahy-hr-systems project and your network, then try again.';
  }
  return msg || 'Invite failed';
}

type MailApi = {
  ok?: boolean;
  sent?: boolean;
  error?: string;
  hint?: string;
  gmail?: string;
  mailto?: string;
};

async function postInviteEmail(input: {
  email: string;
  role: string;
  empName?: string;
  invitedBy: string;
  appUrl: string;
  password?: string;
  empCode?: string;
  pin?: string;
}): Promise<MailApi> {
  const res = await withTimeout(
    fetch('/api/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }),
    15000,
    'Invite email API',
  );
  const data = (await res.json()) as MailApi;
  if (!res.ok && !data.ok) throw new Error(data.error || 'Invite email failed');
  return data;
}

function gmailCompose(email: string, origin: string) {
  const subject = encodeURIComponent('Invitation — Almahy Staff & Visa Desk');
  const body = encodeURIComponent(
    `You are invited to Almahy Staff & Visa Desk.\n\nOpen and sign in with Google using ${email}:\n${origin}\n\n— Almahy HR`,
  );
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${subject}&body=${body}`;
}

export function InviteStaffPanel() {
  const { user, profile, isOwner, isHr } = useAuth();
  const { employees } = useData();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('employee');
  const [empCode, setEmpCode] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [lastGmail, setLastGmail] = useState<string | null>(null);
  const [lastMailto, setLastMailto] = useState<string | null>(null);
  const [mailingId, setMailingId] = useState<string | null>(null);
  const [applyId, setApplyId] = useState<string | null>(null);

  useEffect(() => {
    if (!isHr) return;
    return listenInvites(setInvites);
  }, [isHr]);

  const unlinkable = useMemo(
    () =>
      employees.filter(
        (e) => !e.archived && (e.cat === 'Active' || e.cat === 'Remote Contract') && !e.uid,
      ),
    [employees],
  );

  if (!isHr || !user) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const applyMailResult = async (clean: string, data: MailApi) => {
    void markInviteEmailResult(clean, {
      sent: !!data.sent,
      error: data.sent ? undefined : data.error || data.hint,
    }).catch(() => undefined);

    if (data.sent) {
      setLastGmail(null);
      setLastMailto(null);
      setNote(`Invitation emailed in the background to ${clean}. They sign in with that Google account.`);
      setErr(null);
      return;
    }

    // Keep email in the background only — never auto-open Gmail compose.
    if (data.gmail) setLastGmail(data.gmail);
    if (data.mailto) setLastMailto(data.mailto);
    setErr(data.error || 'Background email failed (Resend).');
    setNote(
      `Invite saved for ${clean}. Auto-send needs a verified Resend domain. Until then they can open the app and sign in with ${clean} (no email needed), or click Gmail below to send manually.`,
    );
  };

  const send = async () => {
    setErr(null);
    setNote(null);
    setLastGmail(null);
    setLastMailto(null);
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setErr('Enter a valid staff email.');
      return;
    }
    if (!isOwner && role !== 'employee') {
      setErr('HR can only invite Employee access.');
      return;
    }
    if (pin.trim() && !/^\d{4}$/.test(pin.trim())) {
      setErr('The code must be 4 digits.');
      return;
    }
    if (pin.trim() && !empCode) {
      setErr('Link the staff member so the 4-digit code is saved on their ID.');
      return;
    }
    setBusy(true);
    try {
      const emp = employees.find((e) => e.code === empCode);
      await withTimeout(
        createStaffInvite({
          email: clean,
          role,
          empCode: emp?.code,
          empName: emp?.name,
          by: user.uid,
          byEmail: profile?.email || user.email || '',
        }),
        10000,
        'Saving invite',
      );

      let data: MailApi = {};
      try {
        data = await postInviteEmail({
          email: clean,
          role,
          empName: emp?.name || '',
          invitedBy: profile?.displayName || profile?.email || 'Almahy HR',
          appUrl: origin,
          password: password.trim() || undefined,
          empCode: emp?.code,
          pin: pin.trim() || undefined,
        });
      } catch (apiErr) {
        data = {
          ok: true,
          sent: false,
          gmail: gmailCompose(clean, origin),
          mailto: `mailto:${encodeURIComponent(clean)}`,
          error: apiErr instanceof Error ? apiErr.message : 'Invite email API failed',
          hint: 'Invite is saved. Open Gmail invite and click Send.',
        };
      }

      await applyMailResult(clean, data);
      setEmail('');
      setEmpCode('');
      setPassword('');
      setPin('');
      setRole('employee');
    } catch (e) {
      setErr(firestoreHint(e));
    } finally {
      setBusy(false);
    }
  };

  const resendEmail = async (invite: StaffInvite) => {
    setErr(null);
    setNote(null);
    setMailingId(invite.id);
    try {
      const data = await postInviteEmail({
        email: invite.email,
        role: invite.role,
        empName: invite.empName || '',
        invitedBy: profile?.displayName || profile?.email || 'Almahy HR',
        appUrl: origin,
      });
      await applyMailResult(invite.email, data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Email send failed';
      setErr(msg);
      setLastGmail(gmailCompose(invite.email, origin));
      void markInviteEmailResult(invite.email, { sent: false, error: msg }).catch(() => undefined);
    } finally {
      setMailingId(null);
    }
  };

  return (
    <div className="panel stack">
      <h3>Admin invite</h3>
      <p className="muted">
        Send an admin invite by email. Saved in Firebase and emailed in the background from{' '}
        <strong>promotion@almahy.com</strong>. Staff create their login with that same email, then get
        the role from this invite.
      </p>
      <div className="form-grid">
        <label>
          Staff email
          <input
            type="email"
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          Access role
          <FieldSelect
            value={role}
            disabled={busy || !isOwner}
            onChange={(v) => setRole(v as InviteRole)}
            options={[
              { value: 'employee', label: 'Employee — own portal only' },
              ...(isOwner
                ? [{ value: 'hr', label: 'HR (Editor) — register, no Settings/quotas/delete' }]
                : []),
            ]}
          />
        </label>
        <label>
          Link employee (optional)
          <FieldSelect
            value={empCode}
            disabled={busy}
            placeholder="— Link later —"
            onChange={setEmpCode}
            options={[
              { value: '', label: '— Link later —' },
              ...unlinkable.map((e) => ({ value: e.code, label: `${e.code} · ${e.name}` })),
            ]}
          />
        </label>
        <label>
          Password (optional)
          <input
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Leave blank → they create their own"
            disabled={busy}
            autoComplete="off"
          />
        </label>
        <label>
          4-digit code (optional)
          <input
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Saved on the linked staff ID"
            disabled={busy}
            autoComplete="off"
          />
        </label>
      </div>
      <p className="muted" style={{ fontSize: '0.8rem', margin: 0 }}>
        Optional password creates an email login. Optional 4-digit code is saved on the linked staff ID.
        Both are included in the invite email. They can also use Google with the same address.
      </p>
      {err && (
        <div className="error-box" role="alert">
          {err}
        </div>
      )}
      {note && (
        <div className="status-banner" role="status">
          {note}
        </div>
      )}
      <div className="row">
        <button type="button" className="btn primary" disabled={busy} onClick={() => void send()}>
          {busy ? 'Sending…' : 'Send invitation'}
        </button>
        {lastGmail && (
          <a className="btn" href={lastGmail} target="_blank" rel="noreferrer">
            Open Gmail invite
          </a>
        )}
        {lastMailto && (
          <a className="btn ghost" href={lastMailto}>
            Open mail app
          </a>
        )}
      </div>

      <p className="muted" style={{ fontSize: '0.85rem', margin: 0 }}>
        Access is stored in Firebase (invites + users roles). Google Sheet is only an optional staff register
        import — it does not grant desk login by itself.
      </p>

      {invites.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Employee</th>
                <th>Status</th>
                <th>Mail</th>
                <th>Sent</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {invites.slice(0, 40).map((i) => (
                <tr key={i.id}>
                  <td>{i.email}</td>
                  <td>{i.role}</td>
                  <td>{i.empName || i.empCode || '—'}</td>
                  <td>
                    <span
                      className={`pill ${
                        i.status === 'accepted'
                          ? 'pill-green'
                          : i.status === 'pending'
                            ? 'pill-amber'
                            : 'pill-grey'
                      }`}
                    >
                      {i.status}
                    </span>
                  </td>
                  <td className="muted" style={{ maxWidth: 180 }}>
                    {i.emailSent
                      ? 'Emailed'
                      : i.emailError
                        ? 'Not emailed'
                        : '—'}
                  </td>
                  <td className="muted">{i.createdAt?.slice(0, 16).replace('T', ' ')}</td>
                  <td>
                    <div className="row">
                      {isOwner && (i.status === 'accepted' || i.status === 'pending') && (
                        <button
                          type="button"
                          className="btn primary"
                          disabled={applyId === i.id}
                          onClick={() => {
                            setErr(null);
                            setNote(null);
                            setApplyId(i.id);
                            void applyInviteAccess(i, user.uid)
                              .then(() => {
                                setNote(
                                  `Done — ${i.email} now has ${i.role} access. If their screen still says Access pending, they should refresh the page once.`,
                                );
                              })
                              .catch((e) => setErr(firestoreHint(e)))
                              .finally(() => setApplyId(null));
                          }}
                        >
                          {applyId === i.id
                            ? 'Applying…'
                            : i.status === 'accepted'
                              ? 'Re-apply role'
                              : 'Apply role'}
                        </button>
                      )}
                      {isOwner && i.status === 'accepted' && (
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => {
                            void reopenInvite(i.email || i.id, user.uid)
                              .then(() =>
                                setNote(
                                  `Invite for ${i.email} reopened as pending — they can claim it on next check.`,
                                ),
                              )
                              .catch((e) => setErr(firestoreHint(e)));
                          }}
                        >
                          Reopen
                        </button>
                      )}
                      {i.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            className="btn ghost"
                            disabled={mailingId === i.id}
                            onClick={() => void resendEmail(i)}
                          >
                            {mailingId === i.id ? 'Sending…' : 'Resend'}
                          </button>
                          <a
                            className="btn ghost"
                            href={gmailCompose(i.email, origin)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Gmail
                          </a>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => void revokeInvite(i.id, user.uid)}
                          >
                            Revoke
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => {
                          if (
                            !window.confirm(
                              `Delete invite for ${i.email}? They will need a new invite to sign in.`,
                            )
                          ) {
                            return;
                          }
                          void deleteInvite(i.id, user.uid).catch((e) =>
                            setErr(firestoreHint(e)),
                          );
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
