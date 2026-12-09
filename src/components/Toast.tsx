'use client';

import { useEffect } from 'react';

export function Toast({
  message,
  kind = 'ok',
  onDone,
  ms = 2800,
}: {
  message: string | null;
  kind?: 'ok' | 'error';
  onDone: () => void;
  ms?: number;
}) {
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(t);
  }, [message, ms, onDone]);

  if (!message) return null;

  return (
    <div className={`toast toast-${kind}`} role="status" aria-live="polite">
      {message}
    </div>
  );
}
