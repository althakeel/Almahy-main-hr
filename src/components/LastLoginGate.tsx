'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { loadLastLogin, type LastLogin } from '../lib/savedLogin';

export function LastLoginGate({
  busy,
  onContinue,
  children,
}: {
  busy: boolean;
  onContinue: (last: LastLogin) => void;
  children: (pickAccount: boolean) => ReactNode;
}) {
  const [last, setLast] = useState<LastLogin | null>(null);
  const [other, setOther] = useState(false);

  useEffect(() => {
    setLast(loadLastLogin());
  }, []);

  if (!last || other) {
    return (
      <>
        {last ? (
          <button type="button" className="forgot-link" disabled={busy} onClick={() => setOther(false)}>
            Back to {last.name}
          </button>
        ) : null}
        {children(true)}
      </>
    );
  }

  const how =
    last.method === 'google' ? 'Google' : last.method === 'id' ? `Staff ID ${last.staffCode || ''}`.trim() : 'Email';

  return (
    <div className="last-login stack">
      <p className="muted" style={{ margin: 0 }}>
        Last login on this device
      </p>
      <div className="last-login-person">
        {last.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={last.photo} alt="" className="last-login-photo" />
        ) : (
          <span className="last-login-photo last-login-photo--letter">{(last.name || last.email).slice(0, 1)}</span>
        )}
        <div>
          <strong>{last.name}</strong>
          <span>{last.email}</span>
          <span>{how}</span>
        </div>
      </div>
      <button type="button" className="btn primary btn-block" disabled={busy} onClick={() => onContinue(last)}>
        {busy ? 'Signing in…' : 'Continue'}
      </button>
      <button type="button" className="btn btn-block" disabled={busy} onClick={() => setOther(true)}>
        Use a different account
      </button>
    </div>
  );
}
