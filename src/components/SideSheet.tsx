import { useEffect, type ReactNode } from 'react';

export function SideSheet({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <aside
        className="sheet"
        onClick={(e) => e.stopPropagation()}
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
        <div className="sheet-body">{children}</div>
        {footer ? <footer className="sheet-foot">{footer}</footer> : null}
      </aside>
    </div>
  );
}
