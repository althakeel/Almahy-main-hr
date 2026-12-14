'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  listenAttMonth,
  listenPortal,
  punchAttendance,
  touchPortalSeen,
} from '../lib/firestore';
import type { AttMonth, PortalDoc } from '../types';
import { effectivePunch, hoursWorked } from '../lib/attendance';
import { nowHM, nowISO, todayISO } from '../lib/dates';
import { BrandLogo } from '../components/BrandLogo';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { InstallAttendanceApp } from '../components/InstallAttendanceApp';
import { FieldSelect } from '../components/FieldSelect';
import { PinCode } from '../components/PinCode';
import { LastLoginGate } from '../components/LastLoginGate';
import type { LastLogin } from '../lib/savedLogin';

export function AttendWebView() {
  const {
    user,
    profile,
    role,
    loading,
    error,
    signInGoogle,
    signInEmail,
    signInStaffId,
    logout,
  } = useAuth();
  const [portal, setPortal] = useState<PortalDoc>({});
  const [att, setAtt] = useState<AttMonth>({ days: {} });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [staffCode, setStaffCode] = useState('');
  const [staffSecret, setStaffSecret] = useState('');
  const [staffKind, setStaffKind] = useState<'password' | 'pin'>('password');
  const [signAs, setSignAs] = useState<'email' | 'id'>('email');
  const [forgotNote, setForgotNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [authErr, setAuthErr] = useState<string | null>(null);
  const [punchMsg, setPunchMsg] = useState<string | null>(null);
  const [punchErr, setPunchErr] = useState<string | null>(null);
  const [clock, setClock] = useState(nowHM());
  const [confirmLogout, setConfirmLogout] = useState(false);

  const today = todayISO();
  const ym = today.slice(0, 7);
  const dd = today.slice(8, 10);
  const sum = portal.sum;
  const day = att.days[dd];
  const punch = effectivePunch(day);
  const hrs = hoursWorked(punch.inn, punch.out);
  const firstName = (sum?.name || profile?.displayName || 'there').split(' ')[0];
  const linked = !!(sum?.code || sum?.emp);

  useEffect(() => {
    const t = window.setInterval(() => setClock(nowHM()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!user) return;
    void touchPortalSeen(user.uid);
    const u1 = listenPortal(user.uid, setPortal);
    const u2 = listenAttMonth(user.uid, ym, setAtt);
    return () => {
      u1();
      u2();
    };
  }, [user, ym]);

  const resetByEmail = async (kind: 'password' | 'pin') => {
    setBusy(true);
    setForgotNote(null);
    setAuthErr(null);
    try {
      const res = await fetch('/api/staff-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: (signAs === 'id' ? staffCode : email).trim(), kind }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; email?: string; via?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not send the email');
      setForgotNote(
        kind === 'pin'
          ? `A new 4-digit code was emailed to ${data.email}.`
          : data.via === 'link'
            ? `A password reset link was emailed to ${data.email}. Open it and choose a new password.`
            : `A new password was emailed to ${data.email}.`,
      );
    } catch (e) {
      setForgotNote(e instanceof Error ? e.message : 'Could not send the email');
    } finally {
      setBusy(false);
    }
  };

  const submitAttend = async () => {
    setAuthErr(null);
    setBusy(true);
    try {
      if (signAs === 'id') await signInStaffId(staffCode, staffKind === 'pin' ? staffSecret : password, staffKind);
      else await signInEmail(email.trim(), password);
    } catch (e) {
      setAuthErr(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const continueLast = async (last: LastLogin) => {
    setAuthErr(null);
    setBusy(true);
    try {
      if (last.method === 'id' && last.staffCode && last.secret && last.staffKind) {
        await signInStaffId(last.staffCode, last.secret, last.staffKind);
      } else if (last.method === 'email' && last.secret) {
        await signInEmail(last.email, last.secret);
      } else {
        await signInGoogle(false);
      }
    } catch (e) {
      setAuthErr(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const doGoogle = async (pickAccount = false) => {
    setAuthErr(null);
    setBusy(true);
    try {
      await signInGoogle(pickAccount);
    } catch (e) {
      setAuthErr(e instanceof Error ? e.message : 'Google sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const checkIn = async () => {
    if (!user || punch.inn) return;
    setPunchErr(null);
    setPunchMsg(null);
    setBusy(true);
    try {
      await punchAttendance(user.uid, ym, dd, 'in', nowHM(), nowISO());
      setPunchMsg(`Checked in at ${nowHM()}`);
    } catch (e) {
      setPunchErr(e instanceof Error ? e.message : 'Check-in failed');
    } finally {
      setBusy(false);
    }
  };

  const checkOut = async () => {
    if (!user || !punch.inn || punch.out) return;
    setPunchErr(null);
    setPunchMsg(null);
    setBusy(true);
    try {
      await punchAttendance(user.uid, ym, dd, 'out', nowHM(), nowISO());
      setPunchMsg(`Checked out at ${nowHM()}`);
    } catch (e) {
      setPunchErr(e instanceof Error ? e.message : 'Check-out failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="attend-web">
        <div className="attend-web-card stack" style={{ textAlign: 'center' }}>
          <BrandLogo size="md" />
          <p className="page-kicker page-kicker--on-light">Almahy Attendance</p>
          <p className="muted">{error || 'Connecting…'}</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="attend-web">
        <div className="attend-web-card stack">
          <div className="brand-lockup brand-lockup--logo">
            <BrandLogo size="md" />
            <div>
              <p className="page-kicker page-kicker--on-light">Al Mahy Legal Service</p>
              <h1 className="gate-title" style={{ fontSize: '1.75rem' }}>
                Web attendance
              </h1>
            </div>
          </div>
          <p className="lead" style={{ margin: 0 }}>
            Check in and out from any phone or browser — same desk login as the PC app.
          </p>
          <div className="gate-rule" aria-hidden />
          <LastLoginGate busy={busy} onContinue={(last) => void continueLast(last)}>
            {(pickAccount) => (
          <>
          <div className={`auth-toggle${signAs === 'id' ? ' is-id' : ''}`} role="group" aria-label="Email or ID">
            <button
              type="button"
              className={signAs === 'email' ? 'active' : ''}
              disabled={busy}
              onClick={() => {
                setSignAs('email');
                setStaffKind('password');
              }}
            >
              Email
            </button>
            <button
              type="button"
              className={signAs === 'id' ? 'active' : ''}
              disabled={busy}
              onClick={() => {
                setSignAs('id');
                setStaffKind('pin');
              }}
            >
              ID
            </button>
          </div>
          <div key={signAs} className={`auth-swap auth-swap--${signAs} stack`}>
            {signAs === 'id' ? (
              <label className="stack" style={{ gap: 6 }}>
                <span className="muted">Use</span>
                <FieldSelect
                  value={staffKind}
                  disabled={busy}
                  onChange={(v) => setStaffKind(v as 'password' | 'pin')}
                  options={[
                    { value: 'password', label: 'Password' },
                    { value: 'pin', label: '4-digit code' },
                  ]}
                />
              </label>
            ) : null}
            <label className="stack" style={{ gap: 6 }}>
              <span className="muted">{signAs === 'id' ? 'Staff ID' : 'Email'}</span>
              <input
                value={signAs === 'id' ? staffCode : email}
                placeholder={signAs === 'id' ? 'AL-015' : 'you@company.com'}
                onChange={(e) =>
                  signAs === 'id' ? setStaffCode(e.target.value.toUpperCase()) : setEmail(e.target.value)
                }
                autoCapitalize={signAs === 'id' ? 'characters' : 'off'}
                spellCheck={signAs === 'id' ? false : undefined}
                style={signAs === 'id' ? { textTransform: 'uppercase' } : undefined}
              />
            </label>
            {staffKind === 'pin' ? (
              <label className="pin-enter stack" style={{ gap: 6 }}>
                <span className="muted">4-digit code</span>
                <PinCode value={staffSecret} disabled={busy} onChange={setStaffSecret} />
              </label>
            ) : (
              <label className="pin-enter stack" style={{ gap: 6 }}>
                <span className="muted">Password</span>
                <input
                  type="password"
                  value={password}
                  placeholder="Password"
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void submitAttend();
                  }}
                />
              </label>
            )}
          </div>
          {authErr ? <p className="err">{authErr}</p> : null}
          <button type="button" className="btn primary" disabled={busy} onClick={() => void submitAttend()}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <button
            type="button"
            className="forgot-link"
            disabled={busy || !(signAs === 'id' ? staffCode : email).trim()}
            onClick={() => void resetByEmail(staffKind === 'pin' ? 'pin' : 'password')}
          >
            Forgot?
          </button>
          {forgotNote ? <p className="muted" style={{ margin: 0 }}>{forgotNote}</p> : null}
          <button type="button" className="btn btn-google" disabled={busy} onClick={() => void doGoogle(pickAccount)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/google-g.png" alt="" className="btn-google-icon" />
            Continue with Google
          </button>
          </>
            )}
          </LastLoginGate>
          <InstallAttendanceApp manifest="attend" button="Install web app" />
        </div>
      </div>
    );
  }

  if (role === 'none') {
    return (
      <div className="attend-web">
        <div className="attend-web-card stack">
          <p className="page-kicker page-kicker--on-light">Almahy Attendance</p>
          <h1 className="gate-title" style={{ fontSize: '1.6rem' }}>
            Access pending
          </h1>
          <p className="lead">
            Signed in as <strong>{user.email}</strong>. Ask HR to grant staff access and link your employee record.
          </p>
          <button type="button" className="btn" onClick={() => setConfirmLogout(true)}>
            Sign out
          </button>
        </div>
        <ConfirmDialog
          open={confirmLogout}
          title="Sign out?"
          body="You will need to sign in again to use web attendance."
          confirmLabel="Sign out"
          danger
          onCancel={() => setConfirmLogout(false)}
          onConfirm={() => {
            setConfirmLogout(false);
            void logout();
          }}
        />
      </div>
    );
  }

  const statusLabel = !punch.inn
    ? 'Not in yet'
    : punch.inn && !punch.out
      ? 'In office'
      : 'Done for today';

  return (
    <div className="attend-web">
      <div className="attend-web-card stack">
        <div className="attend-web-top">
          <div>
            <p className="page-kicker page-kicker--on-light">Almahy Attendance</p>
            <h1 className="attend-web-hello">Hello, {firstName}</h1>
            {linked ? (
              <p className="muted" style={{ margin: 0 }}>
                {sum?.code || sum?.emp}
                {sum?.title ? ` · ${sum.title}` : ''}
              </p>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                Not linked to a staff record yet — punches still save to your login.
              </p>
            )}
          </div>
          <div className="attend-web-clock" aria-live="polite">
            <div className="attend-web-clock-time">{clock}</div>
            <div className="muted">{today}</div>
          </div>
        </div>

        <div className={`attend-web-status attend-web-status--${punch.out ? 'done' : punch.inn ? 'in' : 'out'}`}>
          {statusLabel}
          {punch.source !== '—' ? <span className="muted"> · {punch.source}</span> : null}
        </div>

        <div className="attend-web-stats">
          <div>
            <div className="muted">Arrived</div>
            <div className="attend-web-n">{punch.inn || '—'}</div>
          </div>
          <div>
            <div className="muted">Left</div>
            <div className="attend-web-n">{punch.out || '—'}</div>
          </div>
          <div>
            <div className="muted">Hours</div>
            <div className="attend-web-n">{hrs != null ? hrs.toFixed(1) : '—'}</div>
          </div>
        </div>

        <div className="attend-web-actions">
          <button
            type="button"
            className="btn primary attend-web-punch"
            disabled={busy || !!punch.inn}
            onClick={() => void checkIn()}
          >
            Check in
          </button>
          <button
            type="button"
            className="btn attend-web-punch"
            disabled={busy || !punch.inn || !!punch.out}
            onClick={() => void checkOut()}
          >
            Check out
          </button>
        </div>

        {punchMsg ? <p className="ok">{punchMsg}</p> : null}
        {punchErr ? <p className="err">{punchErr}</p> : null}

        <InstallAttendanceApp manifest="attend" button="Install web app" />

        <div className="attend-web-foot row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <a className="btn" href="/#portal">
            Open staff desk
          </a>
          <button type="button" className="btn" onClick={() => setConfirmLogout(true)}>
            Sign out
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmLogout}
        title="Sign out?"
        body="You will need to sign in again to use web attendance."
        confirmLabel="Sign out"
        danger
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          void logout();
        }}
      />
    </div>
  );
}
