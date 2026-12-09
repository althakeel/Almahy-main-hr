import type { CountMode, Employee, Leave } from '../types';
import { countLeaveDays, returnToWorkDate, todayISO } from './dates';

export function makeLeaveRef(): string {
  const y = todayISO().slice(0, 4);
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `LR-${y}-${rand}`;
}

export function entitlement(emp: Employee, defaultEnt: number): number {
  return emp.leaveEnt ?? defaultEnt;
}

export function balanceForLeave(
  emp: Employee,
  leave: Pick<Leave, 'start' | 'days' | 'type' | 'status'>,
  all: Leave[],
  defaultEnt: number,
): { ent: number; carry: number; takenBefore: number; pending: number; after: number; year: number } {
  const year = Number(leave.start.slice(0, 4));
  const ent = entitlement(emp, defaultEnt);
  const carry = emp.leaveCarry ?? 0;
  const annual = all.filter(
    (l) =>
      l.emp === emp.code &&
      l.type === 'Annual Leave' &&
      l.start?.startsWith(String(year)) &&
      l.status !== 'Rejected' &&
      l.status !== 'Cancelled',
  );
  const takenBefore = annual
    .filter((l) => l.status === 'Approved' && l.start < leave.start)
    .reduce((s, l) => s + (l.days || 0), 0);
  const pending = annual
    .filter((l) => l.status === 'Requested')
    .reduce((s, l) => s + (l.days || 0), 0);
  const thisDays = leave.type === 'Annual Leave' ? leave.days : 0;
  const after = ent + carry - takenBefore - thisDays;
  return { ent, carry, takenBefore, pending, after, year };
}

export function yearBalance(emp: Employee, all: Leave[], defaultEnt: number, year: number) {
  const ent = entitlement(emp, defaultEnt);
  const carry = emp.leaveCarry ?? 0;
  const annual = all.filter(
    (l) =>
      l.emp === emp.code &&
      l.type === 'Annual Leave' &&
      l.start?.startsWith(String(year)) &&
      (l.status === 'Approved' || l.status === 'Requested'),
  );
  const taken = annual.filter((l) => l.status === 'Approved').reduce((s, l) => s + (l.days || 0), 0);
  const pend = annual.filter((l) => l.status === 'Requested').reduce((s, l) => s + (l.days || 0), 0);
  return { year, ent, carry, taken, pend, left: ent + carry - taken - pend };
}

export function computeDays(start: string, end: string, mode: CountMode): { days: number; error?: string } {
  const days = countLeaveDays(start, end, mode);
  if (days === 0) return { days: 0, error: 'This period has no working days' };
  return { days };
}

export function findOverlap(
  empCode: string,
  start: string,
  end: string,
  all: Leave[],
  excludeRef?: string,
): Leave | undefined {
  return all.find((l) => {
    if (l.emp !== empCode) return false;
    if (l.status === 'Rejected' || l.status === 'Cancelled') return false;
    if (excludeRef && l.ref === excludeRef) return false;
    return l.start <= end && l.end >= start;
  });
}

export { returnToWorkDate, countLeaveDays };
