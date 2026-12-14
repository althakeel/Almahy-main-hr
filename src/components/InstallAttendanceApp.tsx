'use client';

import { useEffect, useState } from 'react';

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const MANIFESTS = {
  attend: '/manifest-attend.webmanifest',
  portal: '/manifest-portal.webmanifest',
} as const;

/** Point this page at the attendance or portal web app, then reload once so the browser can install it. */
export function ensureWebAppManifest(which: keyof typeof MANIFESTS): boolean {
  const href = MANIFESTS[which];
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="manifest"]');
  const current = links[0]?.getAttribute('href') || '';
  if (current.includes(href)) return true;
  if (links.length) {
    links.forEach((link) => link.setAttribute('href', href));
  } else {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = href;
    document.head.appendChild(link);
  }
  const key = 'almahy-webapp-manifest';
  if (sessionStorage.getItem(key) !== href) {
    sessionStorage.setItem(key, href);
    if (which === 'portal' && location.hash !== '#portal') location.hash = 'portal';
    location.reload();
    return false;
  }
  return true;
}

export function InstallAttendanceApp({
  button = 'Install attendance app',
  installedText = 'Installed. It opens in the browser, the same as this page.',
  guide = 'Opens in the browser like the normal website. Chrome also shows an install icon in the address bar.',
  missing = 'In Chrome or Edge, use the install icon in the address bar. On iPhone, tap Share, then Add to Home Screen.',
  manifest,
}: {
  button?: string;
  installedText?: string;
  guide?: string;
  missing?: string;
  manifest?: 'attend' | 'portal';
} = {}) {
  const [installEvt, setInstallEvt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('sw register', e));
    }
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) setInstalled(true);

    const queued = (window as Window & { __almahyInstall?: InstallPrompt }).__almahyInstall;
    if (queued) setInstallEvt(queued);
    const onPrompt = (e: Event) => {
      (window as Window & { __almahyInstall?: InstallPrompt }).__almahyInstall = e as InstallPrompt;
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

  const install = async () => {
    if (installed) return;
    if (manifest && !ensureWebAppManifest(manifest)) return;
    if (!installEvt) {
      setHint(missing);
      return;
    }
    await installEvt.prompt();
    const choice = await installEvt.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setInstallEvt(null);
  };

  if (installed) {
    return <p className="muted" style={{ margin: 0 }}>{installedText}</p>;
  }

  return (
    <div className="stack" style={{ gap: 6 }}>
      <button type="button" className="btn" onClick={() => void install()}>
        {button}
      </button>
      <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
        {guide}
      </p>
      {hint ? <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>{hint}</p> : null}
    </div>
  );
}
