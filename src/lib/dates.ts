import { addDays, differenceInCalendarDays, format, parseISO, getDay } from 'date-fns';
import type { CountMode } from '../types';

export const TZ = 'Asia/Dubai';

export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** HTML date inputs need YYYY-MM-DD. Day-first text such as 21/12/2026 is accepted. */
export function dateInputValue(v: unknown): string {
  return parseFlexibleDate(v) || '';
}

/** Show a stored date as day/month/year, the way it is read in the UAE. */
export function formatDMY(iso?: string): string {
  const v = dateInputValue(iso);
  if (!v) return '';
  const [y, m, d] = v.split('-');
  return `${d}/${m}/${y}`;
}

export function formatLeaveDate(iso?: string): string {
  const v = dateInputValue(iso);
  if (!v) return '';
  try {
    return format(parseISO(v), 'EEE dd/MM/yyyy');
  } catch {
    return formatDMY(v);
  }
}

/** Calendar date in Dubai for a saved timestamp. UTC dates can be the previous day before 4am. */
export function dubaiDate(iso?: string): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return dateInputValue(iso);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(t));
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function nowHM(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

export function daysLeft(expiry?: string, today = todayISO()): number | null {
  if (!expiry) return null;
  try {
    return differenceInCalendarDays(parseISO(expiry), parseISO(today));
  } catch {
    return null;
  }
}

function isWeekend(date: Date, mode: CountMode): boolean {
  const d = getDay(date); // 0 Sun .. 6 Sat
  if (mode === 'Working days (Mon–Fri)') return d === 0 || d === 6;
  if (mode === 'Working days (Sun–Thu)') return d === 5 || d === 6;
  if (mode === 'Working days (Sat–Thu)') return d === 5;
  return false;
}

export function workingWeekMode(week?: string): CountMode {
  if (week === 'Working days (Mon–Fri)' || week === 'Working days (Sun–Thu)' || week === 'Working days (Sat–Thu)') {
    return week;
  }
  return 'Working days (Sun–Thu)';
}

export function countLeaveDays(start: string, end: string, mode: CountMode): number {
  if (!start || !end) return 0;
  let cur = parseISO(start);
  const last = parseISO(end);
  if (last < cur) return 0;
  let n = 0;
  while (cur <= last) {
    if (mode === 'Calendar days' || !isWeekend(cur, mode)) n += 1;
    cur = addDays(cur, 1);
  }
  return n;
}

export function returnToWorkDate(end: string, mode: CountMode): string {
  let cur = addDays(parseISO(end), 1);
  while (mode !== 'Calendar days' && isWeekend(cur, mode)) {
    cur = addDays(cur, 1);
  }
  return format(cur, 'yyyy-MM-dd');
}

export function parseFlexibleDate(raw: unknown): string | undefined {
  if (raw == null || raw === '') return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial
    const epoch = new Date(Date.UTC(1899, 11, 30));
    const d = new Date(epoch.getTime() + raw * 86400000);
    return format(d, 'yyyy-MM-dd');
  }
  const s = String(raw).trim();
  if (!s || /^owner$/i.test(s)) return undefined;
  // already ISO
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // DD/MM/YYYY or DD-MM-YYYY
  const m1 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m1) {
    const dd = m1[1].padStart(2, '0');
    const mm = m1[2].padStart(2, '0');
    let yyyy = m1[3];
    if (yyyy.length === 2) yyyy = `20${yyyy}`;
    return `${yyyy}-${mm}-${dd}`;
  }
  // 26-Sept-2025
  const m2 = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})$/);
  if (m2) {
    const months: Record<string, string> = {
      jan: '01',
      january: '01',
      feb: '02',
      february: '02',
      mar: '03',
      march: '03',
      apr: '04',
      april: '04',
      may: '05',
      jun: '06',
      june: '06',
      jul: '07',
      july: '07',
      aug: '08',
      august: '08',
      sep: '09',
      sept: '09',
      september: '09',
      oct: '10',
      october: '10',
      nov: '11',
      november: '11',
      dec: '12',
      december: '12',
    };
    const mm = months[m2[2].toLowerCase()];
    if (mm) return `${m2[3]}-${mm}-${m2[1].padStart(2, '0')}`;
  }
  const t = Date.parse(s);
  if (!Number.isNaN(t)) return format(new Date(t), 'yyyy-MM-dd');
  return undefined;
}

export function minutesBetween(a: string, b: string): number {
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  return bh * 60 + bm - (ah * 60 + am);
}
