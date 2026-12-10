'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function SideSheet({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    const prevPadding = document.body.style.paddingRight;
    const sb = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (sb > 0) document.body.style.paddingRight = `${sb}px`;
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPadding;
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const el = bodyRef.current;
    if (el) {
      el.scrollTop = 0;
      el.focus({ preventScroll: true });
    }
  }, [open, title]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <aside
        className={`sheet${wide ? ' sheet-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
        aria-label={title}
        role="dialog"
        aria-modal="true"
      >
        <header className="sheet-head">
          <div className="sheet-head-text">
            <h2 className="sheet-title">{title || 'Details'}</h2>
            {subtitle ? <p className="sheet-sub">{subtitle}</p> : null}
          </div>
          <button type="button" className="btn sheet-close" onClick={onClose} aria-label="Close">
            Close
          </button>
        </header>
        <div className="sheet-body" ref={bodyRef} tabIndex={-1}>
          {children ?? (
            <div className="empty-state" role="status">
              <div className="empty-mark" aria-hidden>
                A
              </div>
              <h3>No details</h3>
              <p>Nothing to show for this record. Close and try another staff member.</p>
            </div>
          )}
        </div>
        {footer ? <footer className="sheet-foot">{footer}</footer> : null}
      </aside>
    </div>,
    document.body,
  );
}
