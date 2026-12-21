'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Employee } from '../types';

export function EmployeeMultiPicker({
  employees,
  values,
  onChange,
  excludeCode,
  disabled,
  placeholder = 'Search name or code to add',
}: {
  employees: Employee[];
  values: string[];
  onChange: (codes: string[]) => void;
  excludeCode?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = values
    .map((code) => employees.find((e) => e.code === code) || { code, name: code })
    .filter((e) => e.code);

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
      .filter((e) => !e.archived && e.cat !== 'Left' && e.code !== excludeCode && !values.includes(e.code))
      .filter((e) => {
        if (!query) return true;
        return `${e.name} ${e.code} ${e.title || ''}`.toLowerCase().includes(query);
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 12);
  }, [employees, q, excludeCode, values]);

  const add = (code: string) => {
    if (!code || values.includes(code)) return;
    onChange([...values, code]);
    setQ('');
    setOpen(true);
  };

  return (
    <div className="cover-multi" ref={rootRef}>
      {selected.length > 0 && (
        <ul className="cover-multi-list">
          {selected.map((e) => (
            <li key={e.code}>
              <span>
                {e.code} · {e.name}
              </span>
              <button
                type="button"
                className="cover-multi-remove"
                disabled={disabled}
                aria-label={`Remove ${e.name}`}
                onClick={() => onChange(values.filter((code) => code !== e.code))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={`field-select${open ? ' open' : ''}`}>
        <input
          className="field-select-btn"
          value={q}
          disabled={disabled}
          placeholder={selected.length ? 'Add another covering employee' : placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
        />
        {open && (
          <ul className="field-select-menu" role="listbox">
            {values.length > 0 && (
              <li>
                <button
                  type="button"
                  className="field-select-opt"
                  onClick={() => {
                    onChange([]);
                    setQ('');
                    setOpen(false);
                  }}
                >
                  Clear covering employees
                </button>
              </li>
            )}
            {matches.length === 0 && <li className="field-select-empty">No staff match</li>}
            {matches.map((e) => (
              <li key={e.code}>
                <button type="button" role="option" className="field-select-opt" onClick={() => add(e.code)}>
                  {e.code} · {e.name}
                  {e.title ? <span className="field-select-sub">{e.title}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
