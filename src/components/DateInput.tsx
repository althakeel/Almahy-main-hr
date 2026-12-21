'use client';

import { dateInputValue } from '../lib/dates';

export function DateInput({
  value,
  onChange,
  min,
  allowEmpty = false,
}: {
  value?: string;
  onChange: (value: string) => void;
  min?: string;
  allowEmpty?: boolean;
}) {
  return (
    <input
      type="date"
      lang="en-GB"
      min={min}
      value={dateInputValue(value)}
      onChange={(e) => {
        const next = e.target.value;
        if (!next && !allowEmpty) return;
        onChange(next);
      }}
    />
  );
}
