'use client';

import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DataProvider, useData } from './context/DataContext';
import type { TabId } from './types';
import { AlertsView } from './views/AlertsView';
import { EmployeesView } from './views/EmployeesView';
import { LeavesView } from './views/LeavesView';
import { SeparationsView } from './views/SeparationsView';
import { AttendanceView } from './views/AttendanceView';
import { OverviewView } from './views/OverviewView';
import { QuotasView } from './views/QuotasView';
import { FamilyView } from './views/FamilyView';
import { ActivityView } from './views/ActivityView';
import { AccessView } from './views/AccessView';
import { SettingsView } from './views/SettingsView';
import { PortalView } from './views/PortalView';
import { NotifBell, type LeaveNotifFocus } from './components/NotifBell';
import { GateBg } from './components/GateBg';
import { FieldSelect } from './components/FieldSelect';
import { PinCode } from './components/PinCode';
import { BrandLogo } from './components/BrandLogo';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DownloadAppsMenu } from './components/DownloadAppsMenu';
import { buildAlerts } from './lib/visa';
import { todayISO } from './lib/dates';
import { claimInviteForEmail, getUserProfile } from './lib/firestore';
import { loadSavedLogin, rememberLastLogin, type LastLogin } from './lib/savedLogin';
import { LastLoginGate } from './components/LastLoginGate';

function roleLabel(role: string) {
  if (role === 'owner') return 'Owner';
  if (role === 'hr') return 'HR · Editor';
  if (role === 'employee') return 'Staff';
  return 'No access';
}

function hashToTab(): TabId {
  if (typeof window === 'undefined') return 'alerts';
  const h = (location.hash || '#alerts').replace('#', '') || 'alerts';
  if (h === 'settings') return 'setup';
  const allowed: TabId[] = [
    'alerts',
    'employees',
    'leaves',
    'separations',
    'attendance',
    'overview',
    'quotas',
    'family',
    'activity',
    'access',
    'setup',
    'portal',
    'profile',
  ];
  return (allowed.includes(h as TabId) ? h : 'alerts') as TabId;
}

function Shell() {
  const {
    user,
    profile,
    role,
    loading,
    connection,
    error,
    signInGoogle,
    signInEmail,
    signInStaffId,
    createEmailAccount,
    logout,
    refreshProfile,
    isHr,
    isOwner,
    canEditHr,
  } = useAuth();
  const [tab, setTab] = useState<TabId>('alerts');
  const [openEmp, setOpenEmp] = useState<string | null>(null);
  const [leaveEmp, setLeaveEmp] = useState<string | null>(null);
  const [leaveNotif, setLeaveNotif] = useState<LeaveNotifFocus | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [emailAuth, setEmailAuth] = useState('');
  const [passwordAuth, setPasswordAuth] = useState('');
  const [displayNameAuth, setDisplayNameAuth] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [rememberLogin, setRememberLogin] = useState(true);
  const [staffCode, setStaffCode] = useState('');
  const [staffSecret, setStaffSecret] = useState('');
  const [staffKind, setStaffKind] = useState<'password' | 'pin'>('password');
  const [signAs, setSignAs] = useState<'email' | 'id'>('email');
  const [forgotNote, setForgotNote] = useState<string | null>(null);

  useEffect(() => {
    setTab(hashToTab());
    const onHash = () => setTab(hashToTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const saved = loadSavedLogin();
    if (!saved) return;
    setEmailAuth(saved.email);
    setPasswordAuth(saved.password);
    setRememberLogin(true);
  }, []);

  useEffect(() => {
    if (role === 'employee' && tab !== 'portal' && tab !== 'profile') {
      location.hash = 'portal';
      setTab('portal');
    }
  }, [role, tab]);

  // HR cannot open Owner-only areas even via URL hash
  useEffect(() => {
    if (role === 'hr' && (tab === 'setup' || tab === 'quotas')) {
      location.hash = 'alerts';
      setTab('alerts');
    }
  }, [role, tab]);

  const go = (t: TabId) => {
    location.hash = t;
    setTab(t);
  };

  if (loading) {
    return (
      <div className="center-screen center-screen--aurora">
        <GateBg />
        <div className="gate-card gate-card--login gate-card--slim stack" style={{ textAlign: 'center' }}>
          <BrandLogo size="md" />
          <h1 className="display gate-title">Staff & Visa Desk</h1>
          <p className="lead">{error || 'Connecting…'}</p>
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    const sendReset = async (kind: 'password' | 'pin') => {
      const id = (signAs === 'id' ? staffCode : emailAuth).trim();
      setEmailBusy(true);
      setForgotNote(null);
      try {
        const res = await fetch('/api/staff-reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, kind }),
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
        setEmailBusy(false);
      }
    };

    const continueLast = async (last: LastLogin) => {
      setEmailBusy(true);
      try {
        if (last.method === 'id' && last.staffCode && last.secret && last.staffKind) {
          await signInStaffId(last.staffCode, last.secret, last.staffKind);
        } else if (last.method === 'email' && last.secret) {
          await signInEmail(last.email, last.secret);
        } else {
          await signInGoogle(false);
        }
      } catch {
        /* error shown via AuthContext */
      } finally {
        setEmailBusy(false);
      }
    };

    const submitEmailAuth = async () => {
      setEmailBusy(true);
      try {
        if (authMode === 'register') {
          await createEmailAccount(emailAuth, passwordAuth, displayNameAuth);
        } else {
          await signInEmail(emailAuth, passwordAuth);
        }
        if (rememberLogin) {
          rememberLastLogin({
            email: emailAuth,
            name: emailAuth,
            photo: '',
            method: 'email',
            secret: passwordAuth,
          });
        }
      } catch {
        /* error shown via AuthContext */
      } finally {
        setEmailBusy(false);
      }
    };

    return (
      <div className="center-screen center-screen--aurora">
        <GateBg />
        <div className="gate-card gate-card--login stack">
          <div className="brand-lockup brand-lockup--logo">
            <BrandLogo size="md" />
            <div>
              <p className="page-kicker page-kicker--on-light">Al Mahy Legal Service</p>
              <h1 key={authMode} className="gate-title gate-title--swap">
                {authMode === 'register' ? 'Create account' : 'Staff & Visa Desk'}
              </h1>
            </div>
          </div>
          <div className="gate-rule" aria-hidden />
          <p key={`lead-${authMode}`} className="lead gate-lead--swap">
            {authMode === 'register'
              ? 'Use the same email as your admin invite from Staff access.'
              : 'Sign in with email, or with a staff ID and a password or 4-digit code.'}
          </p>
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}

          <div
            key={authMode}
            className={`auth-panel stack ${authMode === 'register' ? 'auth-panel--register' : 'auth-panel--signin'}`}
          >
            {authMode === 'signin' ? (
              <LastLoginGate busy={emailBusy} onContinue={(last) => void continueLast(last)}>
                {(pickAccount) => (
              <>
                <button type="button" className="btn btn-google btn-block auth-stagger" onClick={() => void signInGoogle(pickAccount)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/google-g.png" alt="" className="btn-google-icon" />
                  Sign in with Google
                </button>
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (signAs === 'id') {
                      setEmailBusy(true);
                      void signInStaffId(staffCode, staffKind === 'pin' ? staffSecret : passwordAuth, staffKind)
                        .then(() => {
                          if (rememberLogin) {
                            rememberLastLogin({
                              email: emailAuth || staffCode,
                              name: staffCode,
                              photo: '',
                              method: 'id',
                              staffCode,
                              staffKind,
                              secret: staffKind === 'pin' ? staffSecret : passwordAuth,
                            });
                          }
                        })
                        .finally(() => setEmailBusy(false));
                      return;
                    }
                    void submitEmailAuth();
                  }}
                >
                  <div className={`auth-toggle auth-stagger${signAs === 'id' ? ' is-id' : ''}`} role="group" aria-label="Email or ID">
                    <button
                      type="button"
                      className={signAs === 'email' ? 'active' : ''}
                      disabled={emailBusy}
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
                      disabled={emailBusy}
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
                      <label>
                        Use
                        <FieldSelect
                          value={staffKind}
                          disabled={emailBusy}
                          onChange={(v) => setStaffKind(v as 'password' | 'pin')}
                          options={[
                            { value: 'password', label: 'Password' },
                            { value: 'pin', label: '4-digit code' },
                          ]}
                        />
                      </label>
                    ) : null}
                    <label>
                      {signAs === 'id' ? 'Staff ID' : 'Email'}
                      <input
                        type={signAs === 'id' ? 'text' : 'email'}
                        value={signAs === 'id' ? staffCode : emailAuth}
                        onChange={(e) =>
                          signAs === 'id'
                            ? setStaffCode(e.target.value.toUpperCase())
                            : setEmailAuth(e.target.value)
                        }
                        autoCapitalize={signAs === 'id' ? 'characters' : 'off'}
                        spellCheck={signAs === 'id' ? false : undefined}
                        style={signAs === 'id' ? { textTransform: 'uppercase' } : undefined}
                        placeholder={signAs === 'id' ? 'AL-015' : 'you@company.com'}
                        autoComplete="username"
                        required
                        disabled={emailBusy}
                      />
                    </label>
                    {staffKind === 'pin' ? (
                      <label className="pin-enter">
                        4-digit code
                        <PinCode
                          value={staffSecret}
                          disabled={emailBusy}
                          onChange={(next) => setStaffSecret(next)}
                        />
                      </label>
                    ) : (
                      <label className="pin-enter" key="password">
                        Password
                        <input
                          type="password"
                          value={passwordAuth}
                          onChange={(e) => setPasswordAuth(e.target.value)}
                          placeholder="Password"
                          autoComplete="current-password"
                          required
                          minLength={6}
                          disabled={emailBusy}
                        />
                      </label>
                    )}
                  </div>
                  {signAs === 'email' ? (
                    <label className="remember-row auth-stagger">
                      <input
                        type="checkbox"
                        checked={rememberLogin}
                        onChange={(e) => setRememberLogin(e.target.checked)}
                        disabled={emailBusy}
                      />
                      <span>Remember on this device</span>
                    </label>
                  ) : null}
                  <button type="submit" className="btn primary btn-block auth-stagger" disabled={emailBusy}>
                    {emailBusy ? 'Please wait…' : 'Sign in'}
                  </button>
                  <button
                    type="button"
                    className="forgot-link auth-stagger"
                    disabled={emailBusy || !(signAs === 'id' ? staffCode : emailAuth).trim()}
                    onClick={() => void sendReset(staffKind === 'pin' ? 'pin' : 'password')}
                  >
                    Forgot?
                  </button>
                  {forgotNote ? <p className="muted" style={{ margin: 0 }}>{forgotNote}</p> : null}
                </form>
                <button
                  type="button"
                  className="btn btn-block auth-stagger"
                  onClick={() => setAuthMode('register')}
                >
                  Create account
                </button>
              </>
                )}
              </LastLoginGate>
            ) : (
              <>
                <p className="page-kicker page-kicker--on-light auth-stagger" style={{ margin: 0 }}>
                  Admin invite
                </p>
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitEmailAuth();
                  }}
                >
                  <label className="auth-stagger">
                    Full name
                    <input
                      value={displayNameAuth}
                      onChange={(e) => setDisplayNameAuth(e.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                      disabled={emailBusy}
                    />
                  </label>
                  <label className="auth-stagger">
                    Email
                    <input
                      type="email"
                      value={emailAuth}
                      onChange={(e) => setEmailAuth(e.target.value)}
                      placeholder="you@company.com"
                      autoComplete="username"
                      required
                      disabled={emailBusy}
                    />
                  </label>
                  <label className="auth-stagger">
                    Password
                    <input
                      type="password"
                      value={passwordAuth}
                      onChange={(e) => setPasswordAuth(e.target.value)}
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      disabled={emailBusy}
                    />
                  </label>
                  <button type="submit" className="btn primary btn-block auth-stagger" disabled={emailBusy}>
                    {emailBusy ? 'Please wait…' : 'Create account'}
                  </button>
                </form>
                <button
                  type="button"
                  className="btn btn-block auth-stagger"
                  onClick={() => setAuthMode('signin')}
                >
                  Back to sign in
                </button>
              </>
            )}
          </div>

          <p className="gate-footnote">
            Use the same email as your admin invite. Owner manages access in Staff access.
          </p>
        </div>
      </div>
    );
  }

  if (role === 'none') {
    return (
      <NoAccessScreen
        email={profile?.email || user.email || ''}
        uid={user.uid}
        onClaimed={() => void refreshProfile()}
        logout={logout}
      />
    );
  }

  return (
    <DataProvider>
      <AppBody
        tab={tab}
        go={go}
        openEmp={openEmp}
        setOpenEmp={setOpenEmp}
        leaveEmp={leaveEmp}
        setLeaveEmp={setLeaveEmp}
        leaveNotif={leaveNotif}
        setLeaveNotif={setLeaveNotif}
        connection={connection}
        role={role}
        isHr={isHr}
        isOwner={isOwner}
        canEditHr={canEditHr}
        logout={logout}
        today={todayISO()}
      />
    </DataProvider>
  );
}

function AppBody({
  tab,
  go,
  openEmp,
  setOpenEmp,
  leaveEmp,
  setLeaveEmp,
  leaveNotif,
  setLeaveNotif,
  connection,
  role,
  isHr,
  isOwner,
  canEditHr,
  logout,
  today,
}: {
  tab: TabId;
  go: (t: TabId) => void;
  openEmp: string | null;
  setOpenEmp: (c: string | null) => void;
  leaveEmp: string | null;
  setLeaveEmp: (c: string | null) => void;
  leaveNotif: LeaveNotifFocus | null;
  setLeaveNotif: (f: LeaveNotifFocus | null) => void;
  connection: string;
  role: string;
  isHr: boolean;
  isOwner: boolean;
  canEditHr: boolean;
  logout: () => Promise<void>;
  today: string;
}) {
  const data = useData();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const alertCount = canEditHr
    ? buildAlerts(data.employees, data.family, data.leaves, data.staffReqs, data.config).length
    : 0;

  const hrTabs: { id: TabId; label: string; badge?: number }[] = [
    { id: 'alerts', label: 'Dashboard', badge: alertCount || undefined },
    { id: 'separations', label: 'Termination' },
    { id: 'employees', label: 'Employees' },
    { id: 'leaves', label: 'Leaves' },
    { id: 'attendance', label: 'Attendance' },
    { id: 'overview', label: 'Overview' },
    ...(isOwner ? [{ id: 'quotas' as TabId, label: 'Visa quotas' }] : []),
    { id: 'family', label: 'Family' },
    { id: 'activity', label: 'Activity' },
    { id: 'access', label: 'Staff access' },
    ...(isOwner ? [{ id: 'setup' as TabId, label: 'Settings' }] : []),
  ];

  const sheetOk =
    data.employees.length > 0 ||
    (data.sheetSyncNote != null && /Connected|Imported|Loaded/i.test(data.sheetSyncNote));

  return (
    <div className="app-shell">
      <ConfirmDialog
        open={confirmLogout}
        title="Sign out?"
        body="You will need to sign in again to open the desk."
        confirmLabel="Sign out"
        danger
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          void logout();
        }}
      />
      <header className="topbar">
        <div className="topbar-row">
          <BrandLogo size="sm" />
          <div className="brand">
            Staff & Visa Desk
            <span className="brand-sub">Al Mahy Legal</span>
          </div>
          <span className="muted">{today}</span>
          <span className={`chip ${role === 'owner' || role === 'hr' ? role : ''}`}>{roleLabel(role)}</span>
          <span className={`chip ${connection !== 'disconnected' ? 'live' : ''}`}>
            {connection === 'disconnected' ? 'Offline' : connection === 'waiting' ? 'Connecting…' : 'Live'}
          </span>
          {canEditHr && (
            <span className={`chip ${sheetOk ? 'live' : ''}`}>
              {sheetOk ? `Sheet · ${data.employees.length}` : 'Sheet…'}
            </span>
          )}
          <div style={{ flex: 1 }} />
          {canEditHr ? (
            <NotifBell
              onOpenLeave={(focus) => {
                setLeaveNotif(focus);
                go('leaves');
              }}
            />
          ) : null}
          {role === 'employee' ? (
            <button
              type="button"
              className={`btn ${tab === 'profile' ? 'primary' : ''}`}
              onClick={() => go('profile')}
            >
              Profile
            </button>
          ) : null}
          <DownloadAppsMenu />
          <button type="button" className="btn ghost" onClick={() => setConfirmLogout(true)}>
            Sign out
          </button>
        </div>
        {isHr ? (
          <nav className="tabs" aria-label="Main">
            {hrTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`tab ${tab === t.id ? 'active' : ''}`}
                onClick={() => go(t.id)}
              >
                {t.label}
                {t.badge ? <span className="badge">{t.badge}</span> : null}
              </button>
            ))}
          </nav>
        ) : (
          <nav className="tabs">
            <button type="button" className={`tab ${tab === 'portal' ? 'active' : ''}`} onClick={() => go('portal')}>
              My Staff Desk
            </button>
          </nav>
        )}
      </header>
      <main className={`main ${tab === 'alerts' || tab === 'overview' ? 'main--wide' : ''}`}>
        {data.sheetSyncNote && canEditHr && (
          <div
            className={/fail|error|No access|not enabled|not found|missing/i.test(data.sheetSyncNote) ? 'error-box' : 'status-banner'}
            role="status"
          >
            <strong>Connected</strong>
            <span>{data.sheetSyncNote}</span>
            {data.dataSource !== 'empty' && data.dataSource !== 'firestore' && (
              <span className="muted">· {data.dataSource}</span>
            )}
          </div>
        )}
        {!data.ready && canEditHr ? (
          <p className="muted">Loading register…</p>
        ) : role === 'employee' && tab === 'profile' ? (
          <PortalView screen="profile" />
        ) : role === 'employee' || tab === 'portal' ? (
          <PortalView />
        ) : tab === 'alerts' ? (
          <AlertsView
            onOpenEmployee={(code) => {
              setOpenEmp(code);
              go('employees');
            }}
          />
        ) : tab === 'employees' ? (
          <EmployeesView
            openCode={openEmp}
            onOpened={() => setOpenEmp(null)}
            onNewLeave={(code) => {
              setLeaveEmp(code);
              go('leaves');
            }}
          />
        ) : tab === 'leaves' ? (
          <LeavesView
            presetEmp={leaveEmp}
            focusNotif={leaveNotif}
            onFocusHandled={() => setLeaveNotif(null)}
          />
        ) : tab === 'separations' ? (
          <SeparationsView />
        ) : tab === 'attendance' ? (
          <AttendanceView />
        ) : tab === 'overview' ? (
          <OverviewView />
        ) : tab === 'quotas' ? (
          <QuotasView />
        ) : tab === 'family' ? (
          <FamilyView />
        ) : tab === 'activity' ? (
          <ActivityView />
        ) : tab === 'access' ? (
          <AccessView />
        ) : tab === 'setup' ? (
          <SettingsView />
        ) : (
          <AlertsView
            onOpenEmployee={(code) => {
              setOpenEmp(code);
              go('employees');
            }}
          />
        )}
      </main>
    </div>
  );
}

function NoAccessScreen({
  email,
  uid,
  onClaimed,
  logout,
}: {
  email: string;
  uid: string;
  onClaimed: () => void;
  logout: () => Promise<void>;
}) {
  const [msg, setMsg] = useState('Checking for an invitation…');
  const [busy, setBusy] = useState(true);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const tryClaim = async () => {
    setBusy(true);
    setMsg('Checking for an invitation…');
    try {
      const saved = await getUserProfile(uid);
      if (saved?.role && saved.role !== 'none') {
        onClaimed();
        setMsg(`Opening the desk as ${saved.role}…`);
        return;
      }
      const claimed = await claimInviteForEmail(email, uid);
      onClaimed();
      if (claimed && claimed.role !== 'none') {
        setMsg(`Access granted as ${claimed.role}. Opening desk…`);
        return;
      }
      setMsg(
        'This sign-in is not linked to a staff record yet. Use the email saved on the staff profile (company or personal), or ask the owner to apply that role in Staff access.',
      );
    } catch {
      setMsg('Could not check access. Ask Owner to Apply role in Access, or publish firestore.rules.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void tryClaim();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, uid]);

  return (
    <div className="center-screen center-screen--aurora">
      <GateBg />
      <div className="gate-card gate-card--login stack">
        <div className="brand-lockup brand-lockup--logo">
          <BrandLogo size="md" />
          <div>
            <p className="page-kicker page-kicker--on-light">Al Mahy Legal Service</p>
            <h1 className="gate-title">Access pending</h1>
          </div>
        </div>
        <div className="gate-rule" aria-hidden />
        <p className="lead">
          Signed in as <strong>{email}</strong>. {msg}
        </p>
        <div className="row">
          <button type="button" className="btn primary" disabled={busy} onClick={() => void tryClaim()}>
            {busy ? 'Checking…' : 'Check invite again'}
          </button>
          <button type="button" className="btn" onClick={() => setConfirmLogout(true)}>
            Sign out
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmLogout}
        title="Sign out?"
        body="You will need to sign in again to open the desk."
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

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
