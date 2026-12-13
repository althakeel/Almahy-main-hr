'use client';

import { useRef } from 'react';

export function PinCode({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 4 }, (_, i) => value[i] || '');
  const nextEmpty = digits.findIndex((d) => !d);

  const write = (chars: string[]) => {
    onChange(chars.join('').replace(/\D/g, '').slice(0, 4));
  };

  return (
    <div className="pin-row" role="group" aria-label="4-digit code">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className={`pin-box${digit ? ' is-filled' : ''}${i === nextEmpty ? ' is-next' : ''}`}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          value={digit}
          disabled={disabled}
          aria-label={`Digit ${i + 1}`}
          onChange={(e) => {
            const raw = e.target.value.replace(/\D/g, '');
            if (!raw) {
              const chars = [...digits];
              chars[i] = '';
              write(chars);
              return;
            }
            if (raw.length > 1) {
              const chars = [...digits];
              raw.slice(0, 4 - i).split('').forEach((ch, offset) => {
                chars[i + offset] = ch;
              });
              write(chars);
              refs.current[Math.min(i + raw.length, 3)]?.focus();
              return;
            }
            const chars = [...digits];
            chars[i] = raw;
            write(chars);
            if (i < 3) refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digits[i] && i > 0) {
              const chars = [...digits];
              chars[i - 1] = '';
              write(chars);
              refs.current[i - 1]?.focus();
            }
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
            if (e.key === 'ArrowRight' && i < 3) refs.current[i + 1]?.focus();
          }}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}
