'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { createStaffInvite, listenInvites, revokeInvite } from '../lib/firestore';
import type { InviteRole, StaffInvite } from '../types';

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
      const invite = await createStaffInvite({
        email: clean,
        role,
        empCode: emp?.code,
        empName: emp?.name,
        by: user.uid,
        byEmail: profile?.email || user.email || '',
      });

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: clean,
          role,
          empName: emp?.name || '',
          invitedBy: profile?.displayName || profile?.email || 'Almahy HR',
          appUrl: origin,
          token: invite.token,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sent?: boolean;
        error?: string;
        gmail?: string;
        mailto?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Invite email failed');

      if (data.sent) {
        setNote(`Invitation emailed to ${clean}`);
      } else if (data.gmail) {
        window.open(data.gmail, '_blank', 'noopener,noreferrer');
        setNote(`Invite saved. Gmail compose opened — click Send so ${clean} receives it.`);
      } else if (data.mailto) {
        window.location.href = data.mailto;
        setNote(`Invite saved. Your email app should open for ${clean}.`);
      } else {
        setNote(`Invite saved for ${clean}. Ask them to sign in with Google using that email.`);
      }
      setEmail('');
      setEmpCode('');
      setRole('employee');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Invite failed');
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
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => void revokeInvite(i.id, user.uid)}
                      >
                        Revoke
                      </button>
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
