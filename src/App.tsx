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
import { buildAlerts } from './lib/visa';
import { todayISO } from './lib/dates';
import { claimInviteForEmail } from './lib/firestore';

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
    signInGoogleRedirect,
    signInEmail,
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
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [emailAuth, setEmailAuth] = useState('');
  const [passwordAuth, setPasswordAuth] = useState('');
  const [displayNameAuth, setDisplayNameAuth] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  useEffect(() => {
    setTab(hashToTab());
    const onHash = () => setTab(hashToTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (role === 'employee' && tab !== 'portal') {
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
      <div className="center-screen">
        <div className="gate-card gate-card--slim stack" style={{ textAlign: 'center' }}>
          <div className="connecting-pulse" aria-hidden>
            A
          </div>
          <p className="page-kicker page-kicker--on-light">Almahy Legal</p>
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
    const submitEmailAuth = async () => {
      setEmailBusy(true);
      try {
        if (authMode === 'register') {
          await createEmailAccount(emailAuth, passwordAuth, displayNameAuth);
        } else {
          await signInEmail(emailAuth, passwordAuth);
        }
      } catch {
        /* error shown via AuthContext */
      } finally {
        setEmailBusy(false);
      }
    };

    return (
      <div className="center-screen">
        <div className="gate-card stack">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden>
              A
            </div>
            <div>
              <p className="page-kicker page-kicker--on-light">Almahy Legal Services</p>
              <h1 className="gate-title">Staff & Visa Desk</h1>
            </div>
          </div>
          <div className="gate-rule" aria-hidden />
          <p className="lead">
            Sign in with Google, or use the email &amp; password from your Almahy invite.
          </p>
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <button type="button" className="btn primary btn-block" onClick={() => void signInGoogle()}>
            Sign in with Google
          </button>
          <button type="button" className="btn btn-block" onClick={() => void signInGoogleRedirect()}>
            Google redirect
          </button>

          <div className="auth-divider" aria-hidden>
            <span>email & password</span>
          </div>

          <div className="auth-toggle" role="tablist" aria-label="Auth mode">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signin'}
              className={authMode === 'signin' ? 'active' : ''}
              onClick={() => setAuthMode('signin')}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'register'}
              className={authMode === 'register' ? 'active' : ''}
              onClick={() => setAuthMode('register')}
            >
              Create account
            </button>
          </div>

          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void submitEmailAuth();
            }}
          >
            {authMode === 'register' && (
              <label>
                Full name
                <input
                  value={displayNameAuth}
                  onChange={(e) => setDisplayNameAuth(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  disabled={emailBusy}
                />
              </label>
            )}
            <label>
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
            <label>
              Password
              <input
                type="password"
                value={passwordAuth}
                onChange={(e) => setPasswordAuth(e.target.value)}
                placeholder={authMode === 'register' ? 'At least 6 characters' : 'Password'}
                autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                required
                minLength={6}
                disabled={emailBusy}
              />
            </label>
            <button type="submit" className="btn primary btn-block" disabled={emailBusy}>
              {emailBusy
                ? 'Please wait…'
                : authMode === 'register'
                  ? 'Create account'
                  : 'Sign in with email'}
            </button>
          </form>

          <p className="gate-footnote">
            Use the same email as your invite. Owner manages access in Staff access.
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
  connection: string;
  role: string;
  isHr: boolean;
  isOwner: boolean;
  canEditHr: boolean;
  logout: () => Promise<void>;
  today: string;
}) {
  const data = useData();
  const alertCount = canEditHr
    ? buildAlerts(data.employees, data.family, data.leaves, data.staffReqs, data.config).length
    : 0;

  const hrTabs: { id: TabId; label: string; badge?: number }[] = [
    { id: 'alerts', label: 'Dashboard', badge: alertCount || undefined },
    { id: 'employees', label: 'Employees' },
    { id: 'leaves', label: 'Leaves' },
    { id: 'separations', label: 'Exit' },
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
      <header className="topbar">
        <div className="topbar-row">
          <div className="brand-mark" aria-hidden>
            A
          </div>
          <div className="brand">
            Staff & Visa Desk
            <span className="brand-sub">Almahy Legal</span>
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
          <button type="button" className="btn ghost" onClick={() => void logout()}>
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
          <LeavesView presetEmp={leaveEmp} />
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

  const tryClaim = async () => {
    setBusy(true);
    setMsg('Checking for an invitation…');
    try {
      const claimed = await Promise.race([
        claimInviteForEmail(email, uid),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6000)),
      ]);
      if (claimed && claimed.role !== 'none') {
        setMsg(`Access granted as ${claimed.role}. Opening desk…`);
        onClaimed();
        return;
      }
      setMsg(
        'No matching invite or staff email yet. Ask Owner to import the sheet into Firebase (Settings), or send you an invite, then click Check again.',
      );
    } catch {
      setMsg('Could not check access (Firestore). Publish firestore.rules, then try again.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void tryClaim();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, uid]);

  return (
    <div className="center-screen">
      <div className="gate-card stack">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden>
            A
          </div>
          <div>
            <p className="page-kicker page-kicker--on-light">Almahy Legal</p>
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
          <button type="button" className="btn" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </div>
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
