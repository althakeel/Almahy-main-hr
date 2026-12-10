import { useEffect, type ReactNode } from 'react';

export function SideSheet({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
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

  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <aside
        className={`sheet${wide ? ' sheet-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        aria-label={title}
        role="dialog"
        aria-modal="true"
      >
        <header className="sheet-head">
          <h2 className="sheet-title">{title || 'Details'}</h2>
          <button type="button" className="btn sheet-close" onClick={onClose} aria-label="Close">
            Close
          </button>
        </header>
        <div className="sheet-body" tabIndex={0}>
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
    </div>
  );
}
