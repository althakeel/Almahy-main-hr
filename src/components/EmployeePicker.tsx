'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Employee } from '../types';

export function EmployeePicker({
  employees,
  value,
  onChange,
  excludeCode,
  disabled,
  placeholder = 'Search name or code',
}: {
  employees: Employee[];
  value?: string;
  onChange: (code: string, name: string) => void;
  excludeCode?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const selected = employees.find((e) => e.code === value);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const matches = useMemo(() => {
    const query = q.trim().toLowerCase();
    return employees
      .filter((e) => !e.archived && e.cat !== 'Left' && e.code !== excludeCode)
      .filter((e) => {
        if (!query) return true;
        return `${e.name} ${e.code} ${e.title || ''}`.toLowerCase().includes(query);
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 12);
  }, [employees, q, excludeCode]);

  return (
    <div className={`field-select${open ? ' open' : ''}`} ref={rootRef}>
      <input
        className="field-select-btn"
        value={open ? q : selected ? `${selected.code} · ${selected.name}` : ''}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={() => {
          setQ('');
          setOpen(true);
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
      />
      {open && (
        <ul className="field-select-menu" role="listbox">
          <li>
            <button
              type="button"
              className="field-select-opt"
              onClick={() => {
                onChange('', '');
                setQ('');
                setOpen(false);
              }}
            >
              No covering employee
            </button>
          </li>
          {matches.length === 0 && <li className="field-select-empty">No staff match</li>}
          {matches.map((e) => (
            <li key={e.code}>
              <button
                type="button"
                role="option"
                aria-selected={e.code === value}
                className={`field-select-opt${e.code === value ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(e.code, e.name);
                  setQ('');
                  setOpen(false);
                }}
              >
                {e.code} · {e.name}
                {e.title ? <span className="field-select-sub">{e.title}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
