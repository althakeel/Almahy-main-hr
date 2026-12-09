'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { createStaffInvite, listenInvites, revokeInvite } from '../lib/firestore';
import type { InviteRole, StaffInvite } from '../types';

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

export function InviteStaffPanel() {
  const { user, profile, isOwner, isHr } = useAuth();
  const { employees } = useData();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('employee');
  const [empCode, setEmpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [lastGmail, setLastGmail] = useState<string | null>(null);
  const [lastMailto, setLastMailto] = useState<string | null>(null);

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

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      let data: {
        ok?: boolean;
        sent?: boolean;
        error?: string;
        gmail?: string;
        mailto?: string;
      } = {};

      try {
        const res = await withTimeout(
          fetch('/api/invite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: clean,
              role,
              empName: emp?.name || '',
              invitedBy: profile?.displayName || profile?.email || 'Almahy HR',
              appUrl: origin,
            }),
          }),
          8000,
          'Invite email API',
        );
        data = (await res.json()) as typeof data;
        if (!res.ok) throw new Error(data.error || 'Invite email failed');
      } catch (apiErr) {
        // Invite is already in Firestore — still offer a manual email path
        const subject = encodeURIComponent('Invitation — Almahy Staff & Visa Desk');
        const body = encodeURIComponent(
          `You are invited to Almahy Staff & Visa Desk.\n\nOpen and sign in with Google using ${clean}:\n${origin}\n\n— Almahy HR`,
        );
        data = {
          ok: true,
          sent: false,
          gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(clean)}&su=${subject}&body=${body}`,
          mailto: `mailto:${encodeURIComponent(clean)}?subject=${subject}&body=${body}`,
          error: apiErr instanceof Error ? apiErr.message : undefined,
        };
      }

      if (data.sent) {
        setNote(`Invitation emailed to ${clean}. They must sign in with that Google account.`);
      } else {
        if (data.gmail) setLastGmail(data.gmail);
        if (data.mailto) setLastMailto(data.mailto);
        setNote(
          `Invite saved for ${clean} (pending). Open Gmail below and click Send so they receive it.`,
        );
        if (data.gmail) {
          // Prefer same-tab-safe open; ignore popup blockers
          const w = window.open(data.gmail, '_blank', 'noopener,noreferrer');
          if (!w) setNote(`Invite saved for ${clean}. Popup blocked — use “Open Gmail invite” below.`);
        }
      }
      setEmail('');
      setEmpCode('');
      setRole('employee');
    } catch (e) {
      setErr(firestoreHint(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel stack">
      <h3>Invite staff by email</h3>
      <p className="muted">
        They get an invitation, sign in with Google using that email, and only receive the role you choose.
        Employees never see the register or other people&apos;s data — only their own portal.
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
          <select
            value={role}
            disabled={busy || !isOwner}
            onChange={(e) => setRole(e.target.value as InviteRole)}
          >
            <option value="employee">Employee — own portal only</option>
            {isOwner && <option value="hr">HR (Editor) — register, no Settings/quotas/delete</option>}
          </select>
        </label>
        <label>
          Link employee (optional)
          <select value={empCode} disabled={busy} onChange={(e) => setEmpCode(e.target.value)}>
            <option value="">— Link later —</option>
            {unlinkable.map((e) => (
              <option key={e.code} value={e.code}>
                {e.code} · {e.name}
              </option>
            ))}
          </select>
        </label>
      </div>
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

      {invites.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Employee</th>
                <th>Status</th>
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
                        i.status === 'accepted' ? 'pill-green' : i.status === 'pending' ? 'pill-amber' : 'pill-grey'
                      }`}
                    >
                      {i.status}
                    </span>
                  </td>
                  <td className="muted">{i.createdAt?.slice(0, 16).replace('T', ' ')}</td>
                  <td>
                    {i.status === 'pending' && (
                      <div className="row">
                        <a
                          className="btn ghost"
                          href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(i.email)}&su=${encodeURIComponent('Invitation — Almahy Staff & Visa Desk')}&body=${encodeURIComponent(`You are invited to Almahy Staff & Visa Desk.\n\nOpen and sign in with Google using ${i.email}:\n${typeof window !== 'undefined' ? window.location.origin : ''}\n\n— Almahy HR`)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Email
                        </a>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => void revokeInvite(i.id, user.uid)}
                        >
                          Revoke
                        </button>
                      </div>
                    )}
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
