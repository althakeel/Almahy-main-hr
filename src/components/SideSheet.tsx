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
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <aside className="sheet stack" onClick={(e) => e.stopPropagation()} aria-label={title}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>{title}</h2>
          <button type="button" className="btn" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>
        {children}
        {footer}
      </aside>
    </div>
  );
}
