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

export function AttendWebView() {
  const {
    user,
    profile,
    role,
    loading,
    error,
    signInGoogle,
    signInEmail,
    logout,
  } = useAuth();
  const [portal, setPortal] = useState<PortalDoc>({});
  const [att, setAtt] = useState<AttMonth>({ days: {} });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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

  const doEmailSignIn = async () => {
    setAuthErr(null);
    setBusy(true);
    try {
      await signInEmail(email.trim(), password);
    } catch (e) {
      setAuthErr(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const doGoogle = async () => {
    setAuthErr(null);
    setBusy(true);
    try {
      await signInGoogle();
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
          <label className="stack" style={{ gap: 6 }}>
            <span className="muted">Email</span>
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void doEmailSignIn();
              }}
            />
          </label>
          <label className="stack" style={{ gap: 6 }}>
            <span className="muted">Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void doEmailSignIn();
              }}
            />
          </label>
          {authErr ? <p className="err">{authErr}</p> : null}
          <button type="button" className="btn primary" disabled={busy} onClick={() => void doEmailSignIn()}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <button type="button" className="btn btn-google" disabled={busy} onClick={() => void doGoogle()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/google-g.png" alt="" className="btn-google-icon" />
            Continue with Google
          </button>
          <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            Prefer auto punches on a Windows PC? Ask HR for the{' '}
            <a href="/#access">PC attendance app</a>.
          </p>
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
