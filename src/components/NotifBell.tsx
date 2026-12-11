'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../context/DataContext';
import { todayISO } from '../lib/dates';

export type LeaveNotifFocus = {
  empName?: string;
};

type NotifItem = {
  id: string;
  kind: 'request' | 'onleave' | 'upcoming';
  label: string;
  empName: string;
};

export function NotifBell({
  onOpenLeave,
}: {
  onOpenLeave: (focus: LeaveNotifFocus) => void;
}) {
  const { staffReqs, leaves } = useData();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [seen, setSeen] = useState<Record<string, true>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const today = todayISO();

  useEffect(() => {
    try {
      const raw = localStorage.getItem('almahy-leave-notifs-seen');
      if (raw) setSeen(JSON.parse(raw) as Record<string, true>);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const items = useMemo(() => {
    const out: NotifItem[] = [];

    for (const s of staffReqs) {
      if (s.req.status !== 'Submitted' && s.req.status !== 'In review') continue;
      const name = s.empName || s.empId || 'Staff';
      out.push({
        id: `req:${s.uid}:${s.req.id}`,
        kind: 'request',
        label: `${name} · ${s.req.type}`,
        empName: name,
      });
    }

    for (const l of leaves) {
      if (l.status !== 'Approved') continue;
      const name = l.empName || l.emp;
      if (l.start <= today && l.end >= today) {
        out.push({
          id: `on:${l.ref}`,
          kind: 'onleave',
          label: `${name} · on leave`,
          empName: name,
        });
      } else {
        const days = (Date.parse(l.start) - Date.parse(today)) / 86400000;
        if (days > 0 && days <= 7) {
          out.push({
            id: `up:${l.ref}`,
            kind: 'upcoming',
            label: `${name} · starts ${l.start}`,
            empName: name,
          });
        }
      }
    }

    const rank = { request: 0, onleave: 1, upcoming: 2 };
    return out.sort((a, b) => rank[a.kind] - rank[b.kind]);
  }, [staffReqs, leaves, today]);

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return items;
    return items.filter((n) => n.label.toLowerCase().includes(qq) || n.empName.toLowerCase().includes(qq));
  }, [items, q]);

  const unseen = items.filter((n) => !seen[n.id]).length;

  const markAllSeen = () => {
    const next = { ...seen };
    for (const n of items) next[n.id] = true;
    setSeen(next);
    try {
      localStorage.setItem('almahy-leave-notifs-seen', JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="notif-bell" ref={rootRef}>
      <button
        type="button"
        className={`notif-bell-btn ${unseen ? 'has-new' : ''}`}
        aria-label={unseen ? `${unseen} leave notifications` : 'Leave notifications'}
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => {
            const next = !v;
            if (next) {
              markAllSeen();
              setQ('');
            }
            return next;
          });
        }}
      >
        <BellIcon />
        {unseen > 0 ? <span className="notif-bell-badge">{unseen > 9 ? '9+' : unseen}</span> : null}
      </button>

      {open ? (
        <div className="notif-panel notif-panel--compact" role="dialog" aria-label="Leave notifications">
          <input
            ref={searchRef}
            className="notif-search"
            type="search"
            placeholder="Search who…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search leave notifications"
          />
          {filtered.length === 0 ? (
            <p className="notif-empty muted">No matches</p>
          ) : (
            <ul className="notif-list">
              {filtered.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={`notif-item notif-item--short notif-item--${n.kind}`}
                    onClick={() => {
                      setOpen(false);
                      onOpenLeave({ empName: n.empName });
                    }}
                  >
                    {n.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M6 9a6 6 0 1 1 12 0c0 3.2 1.2 4.8 2 6H4c.8-1.2 2-2.8 2-6Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M10 18a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
