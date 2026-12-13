'use client';

import { useEffect, useRef, useState } from 'react';

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function DownloadAppsMenu() {
  const [open, setOpen] = useState(false);
  const [installEvt, setInstallEvt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [installHint, setInstallHint] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('sw register', e));
    }
    if (window.matchMedia('(display-mode: standalone)').matches) setInstalled(true);
    const onPrompt = (e: Event) => {
      // Keep the browser's own install icon in the address bar.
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

  const installWebApp = async () => {
    if (installed) return;
    if (!installEvt) {
      setInstallHint(
        'In Chrome or Edge, open the browser menu and choose Install Almahy Desk, or use the install icon in the address bar.',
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
      <button
        type="button"
        className="btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Download apps
      </button>
      {open && (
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
              <span>
                Look for the install icon in the address bar. HR and staff can then sign in with Google or with email
                and password.
              </span>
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

          <div className="dl-menu-head">Staff laptops</div>
          <a
            role="menuitem"
            className="dl-menu-item"
            href="/downloads/AlmahyAttendance-Setup.zip"
            download
            onClick={() => setOpen(false)}
          >
            <strong>PC attendance app (EXE)</strong>
            <span>Runs hidden in the background. Unzip, right-click Install-Admin.bat → Run as administrator.</span>
          </a>
        </div>
      )}
    </div>
  );
}
