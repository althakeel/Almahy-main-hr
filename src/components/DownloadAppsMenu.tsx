'use client';

import { useEffect, useRef, useState } from 'react';
import { ensureWebAppManifest } from './InstallAttendanceApp';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function DownloadAppsMenu() {
  const { user, role } = useAuth();
  const { employees } = useData();
  const staffOnly = role === 'employee';
  const [open, setOpen] = useState(false);
  const [mineBusy, setMineBusy] = useState(false);
  const [mineErr, setMineErr] = useState<string | null>(null);
  const [installEvt, setInstallEvt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [installHint, setInstallHint] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('sw register', e));
    }
    if (window.matchMedia('(display-mode: standalone)').matches) setInstalled(true);
    const queued = (window as Window & { __almahyInstall?: InstallPrompt }).__almahyInstall;
    if (queued) setInstallEvt(queued);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as InstallPrompt);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const [staffQ, setStaffQ] = useState('');

  const downloadConfigured = async (empCode?: string) => {
    if (!user) return;
    setMineBusy(true);
    setMineErr(null);
    try {
      const idToken = await user.getIdToken(true);
      const withToken = user as typeof user & { stsTokenManager?: { refreshToken?: string } };
      const refreshToken = empCode ? '' : user.refreshToken || withToken.stsTokenManager?.refreshToken || '';
      if (!empCode && !refreshToken) {
        throw new Error('Could not read this sign-in. Sign out, sign in again, then download.');
      }
      const mail = (user.email || '').toLowerCase();
      const mine = empCode
        ? employees.find((e) => e.code === empCode)
        : employees.find((e) => `${e.mail_c || ''} ${e.mail_p || ''}`.toLowerCase().includes(mail));
      const res = await fetch('/api/attendance-setup', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken, dutyEnd: mine?.dutyEnd || '', empCode: empCode || '' }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not prepare the app');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const named = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
      a.href = url;
      a.download = named?.[1] || 'AlmahyAttendance.exe';
      a.click();
      URL.revokeObjectURL(url);
      setOpen(false);
    } catch (e) {
      setMineErr(e instanceof Error ? e.message : 'Could not prepare the app');
    } finally {
      setMineBusy(false);
    }
  };

  const installWebApp = async () => {
    if (installed) return;
    if (staffOnly && !ensureWebAppManifest('portal')) return;
    if (!installEvt) {
      setInstallHint(
        'This tab is the website. If Chrome does not ask to install, Almahy Desk is already installed — open it from the Start menu. If that old one still opens as a normal tab, remove Almahy Desk from Chrome’s apps and click Install web app again.',
      );
      return;
    }
    await installEvt.prompt();
    const choice = await installEvt.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setInstallEvt(null);
    setOpen(false);
  };

  return (
    <div className="dl-menu" ref={wrapRef}>
      {!installed ? (
        <button type="button" className="btn primary" onClick={() => void installWebApp()}>
          Install web app
        </button>
      ) : null}
      {installHint ? <p className="dl-menu-hint dl-menu-hint--bar">{installHint}</p> : null}
      <button
        type="button"
        className="btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {staffOnly ? 'My attendance app' : 'Download apps'}
      </button>
      {open && staffOnly && (
        <div className="dl-menu-pop" role="menu">
          <div className="dl-menu-head">Web app</div>
          {installed ? (
            <div className="dl-menu-item dl-menu-item--static">
              <strong>Web app installed</strong>
              <span>Open it from your home screen, Start menu, or desktop.</span>
            </div>
          ) : (
            <button type="button" role="menuitem" className="dl-menu-item" onClick={() => void installWebApp()}>
              <strong>Install web app</strong>
              <span>Adds this desk as its own app. Sign in with your email and password.</span>
            </button>
          )}
          {installHint ? <p className="dl-menu-hint">{installHint}</p> : null}
          <button
            type="button"
            role="menuitem"
            className="dl-menu-item"
            disabled={mineBusy}
            onClick={() => void downloadConfigured()}
          >
            <strong>{mineBusy ? 'Preparing your app…' : 'Download my laptop app'}</strong>
            <span>One file, already set up for you. Double-click it and choose Yes.</span>
          </button>
          {mineErr ? <p className="dl-menu-hint">{mineErr}</p> : null}
        </div>
      )}
      {open && !staffOnly && (
        <div className="dl-menu-pop" role="menu">
          <div className="dl-menu-head">Web app</div>
          {installed ? (
            <div className="dl-menu-item dl-menu-item--static">
              <strong>Web app installed</strong>
              <span>Open Almahy Desk from the Start menu or desktop.</span>
            </div>
          ) : (
            <button type="button" role="menuitem" className="dl-menu-item" onClick={() => void installWebApp()}>
              <strong>Install web app</strong>
              <span>Adds the desk as its own app. HR and staff sign in with Google or with email and password.</span>
            </button>
          )}
          {installHint ? <p className="dl-menu-hint">{installHint}</p> : null}
          <a
            role="menuitem"
            className="dl-menu-item"
            href="/downloads/AlmahyDesk-Setup.zip"
            download
            onClick={() => setOpen(false)}
          >
            <strong>Desk app for Windows (EXE)</strong>
            <span>Unzip, double-click Install-Desk.bat. Adds a Desktop and Start menu shortcut.</span>
          </a>

          <div className="dl-menu-head">Staff laptop</div>
          <label className="dl-menu-search">
            Download app for
            <input
              type="search"
              placeholder="Name, ID, or email"
              value={staffQ}
              onChange={(e) => setStaffQ(e.target.value)}
            />
          </label>
          <div className="dl-menu-list">
            {employees
              .filter((e) => !e.archived && (e.mail_c || e.mail_p))
              .filter((e) => {
                const q = staffQ.trim().toLowerCase();
                if (!q) return false;
                return [e.name, e.code, e.mail_c, e.mail_p].join(' ').toLowerCase().includes(q);
              })
              .slice(0, 8)
              .map((e) => (
                <button
                  key={e.code}
                  type="button"
                  className="dl-menu-item"
                  disabled={mineBusy}
                  onClick={() => void downloadConfigured(e.code)}
                >
                  <strong>
                    {mineBusy ? 'Preparing…' : e.name} · {e.code}
                  </strong>
                  <span>One EXE for {e.name}. Double-click it and choose Yes.</span>
                </button>
              ))}
          </div>
          {mineErr && !staffOnly ? <p className="dl-menu-hint">{mineErr}</p> : null}
        </div>
      )}
    </div>
  );
}
