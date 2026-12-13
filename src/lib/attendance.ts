import type { AppConfig, AttDay, Employee, Leave } from '../types';
import { minutesBetween, todayISO } from './dates';
import { getDay, parseISO } from 'date-fns';

export type DayStatus =
  | 'On leave'
  | 'Weekend'
  | 'Not in yet'
  | 'Absent'
  | 'In office'
  | 'No check-out'
  | 'Late'
  | 'Left early'
  | 'Present'
  | '';

export function effectivePunch(day?: AttDay): {
  inn?: string;
  out?: string;
  source: 'Corrected by HR' | 'Computer' | 'Manual' | '—';
  note?: string;
} {
  if (!day) return { source: '—' };
  if (day.fix?.in || day.fix?.out) {
    return { inn: day.fix.in, out: day.fix.out, source: 'Corrected by HR', note: day.fix.note };
  }
  if (day.pc?.in || day.pc?.out) return { inn: day.pc.in, out: day.pc.out, source: 'Computer' };
  if (day.man?.in || day.man?.out) return { inn: day.man.in, out: day.man.out, source: 'Manual' };
  return { source: '—' };
}

function isWeekendDate(date: string, week: AppConfig['office']['week']): boolean {
  const d = getDay(parseISO(date));
  if (week === 'Working days (Mon–Fri)') return d === 0 || d === 6;
  if (week === 'Working days (Sun–Thu)') return d === 5 || d === 6;
  if (week === 'Working days (Sat–Thu)') return d === 5;
  return false;
}

export function dayStatus(
  date: string,
  day: AttDay | undefined,
  emp: Employee,
  leaves: Leave[],
  office: AppConfig['office'],
  today = todayISO(),
): { status: DayStatus; detail?: string } {
  const onLeave = leaves.some(
    (l) =>
      l.emp === emp.code &&
      l.status === 'Approved' &&
      l.start <= date &&
      l.end >= date,
  );
  const punch = effectivePunch(day);
  const dutyStart = emp.dutyStart || office.start;
  const dutyEnd = emp.dutyEnd || office.end;
  if (onLeave && !punch.inn) return { status: 'On leave' };
  if (!punch.inn && !punch.out) {
    if (isWeekendDate(date, office.week)) return { status: 'Weekend' };
    if (date > today) return { status: '' };
    if (date === today) return { status: 'Not in yet' };
    return { status: 'Absent' };
  }
  if (date === today && punch.inn && !punch.out) {
    const lateMins = minutesBetween(dutyStart, punch.inn) - office.grace;
    if (lateMins > 0) return { status: 'In office', detail: `late ${lateMins}m` };
    return { status: 'In office' };
  }
  if (punch.inn && !punch.out && date < today) return { status: 'No check-out' };
  const lateMins = punch.inn ? minutesBetween(dutyStart, punch.inn) - office.grace : 0;
  if (lateMins > 0) return { status: 'Late', detail: `${lateMins}m` };
  if (punch.out && minutesBetween(punch.out, dutyEnd) > 0) return { status: 'Left early' };
  return { status: 'Present' };
}

export function hoursWorked(inn?: string, out?: string): number | null {
  if (!inn || !out) return null;
  const m = minutesBetween(inn, out);
  return Math.round((m / 60) * 100) / 100;
}
