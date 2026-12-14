'use client';

import { useEffect, useState } from 'react';

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function InstallAttendanceApp({
  button = 'Install attendance app',
  installedText = 'Attendance app is installed. Open it from Chrome or your desktop.',
  guide = 'Chrome also shows an install icon in the address bar for this page.',
  missing = 'In Chrome, use the install icon in the address bar, or open the menu and choose Install page as app.',
}: {
  button?: string;
  installedText?: string;
  guide?: string;
  missing?: string;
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

    const onPrompt = (e: Event) => {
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
