'use client';

import { useEffect, useId, useRef, useState } from 'react';

export type FieldOption = { value: string; label: string };

export function FieldSelect({
  value,
  onChange,
  options,
  disabled,
  placeholder = 'Select…',
}: {
  value: string;
  onChange: (value: string) => void;
  options: FieldOption[];
  disabled?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef(options);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  optionsRef.current = options;
  valueRef.current = value;
  onChangeRef.current = onChange;
  const listId = useId();
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const opts = optionsRef.current;
    setActive(Math.max(0, opts.findIndex((o) => o.value === valueRef.current)));
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      const list = optionsRef.current;
      if (e.key === 'Escape') setOpen(false);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((i) => Math.min(list.length - 1, i + 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        setActive((i) => {
          const opt = list[i];
          if (opt) onChangeRef.current(opt.value);
          return i;
        });
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={`field-select${open ? ' open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="field-select-btn"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
      >
        <span className={current ? '' : 'field-select-placeholder'}>{current?.label || placeholder}</span>
      </button>
      {open && (
        <ul className="field-select-menu" id={listId} role="listbox">
          {options.map((opt, i) => (
            <li key={opt.value || `empty-${i}`} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={opt.value === value}
                className={`field-select-opt${opt.value === value ? ' is-selected' : ''}${i === active ? ' is-active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                {opt.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
