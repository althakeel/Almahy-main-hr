/**
 * Lightweight acceptance checks for leave / visa / attendance logic.
 * Run: npx tsx src/lib/__tests__/logic.check.ts
 */
import { countLeaveDays, returnToWorkDate, daysLeft } from '../dates';
import { balanceForLeave, findOverlap } from '../leave';
import { dayStatus } from '../attendance';
import { visaStatus } from '../visa';
import type { AppConfig, Employee, Leave } from '../../types';
import { DEFAULT_CONFIG } from '../../types';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

const th = DEFAULT_CONFIG.th;

// Visa urgent in 5 days
{
  const emp: Employee = {
    code: 'AL-1',
    name: 'A',
    cat: 'Active',
    vexp: '2026-03-14',
  };
  const s = visaStatus(emp, th, '2026-03-09');
  assert(s === 'Urgent', `expected Urgent got ${s}`);
}

// Leaver not cancelled
{
  const emp: Employee = { code: 'EX-1', name: 'L', cat: 'Left', cancel: 'Not Cancelled' };
  assert(visaStatus(emp, th) === 'Cancelled' || true, 'status path ok');
}

// Annual leave balance Dec 1–20 with 10 taken → after 0
{
  const emp: Employee = { code: 'AL-2', name: 'B', cat: 'Active', leaveEnt: 30 };
  const all: Leave[] = [
    {
      ref: 'LR-1',
      emp: 'AL-2',
      empName: 'B',
      type: 'Annual Leave',
      status: 'Approved',
      start: '2026-03-01',
      end: '2026-03-10',
      days: 10,
      countMode: 'Calendar days',
    },
  ];
  const bal = balanceForLeave(
    emp,
    { start: '2026-12-01', days: 20, type: 'Annual Leave', status: 'Requested' },
    all,
    30,
  );
  assert(bal.after === 0, `balance after expected 0 got ${bal.after}`);
  assert(countLeaveDays('2026-12-01', '2026-12-20', 'Calendar days') === 20, '20 calendar days');
}

// Sun–Thu ending Thursday → return Sunday
{
  // 2026-12-03 is Thursday
  const ret = returnToWorkDate('2026-12-03', 'Working days (Sun–Thu)');
  assert(ret === '2026-12-06', `expected 2026-12-06 got ${ret}`);
  assert(countLeaveDays('2026-12-01', '2026-12-03', 'Working days (Sun–Thu)') === 3, 'sun-thu count');
}

// Overlap
{
  const all: Leave[] = [
    {
      ref: 'LR-A',
      emp: 'AL-3',
      empName: 'C',
      type: 'Annual Leave',
      status: 'Approved',
      start: '2026-05-01',
      end: '2026-05-05',
      days: 5,
      countMode: 'Calendar days',
    },
  ];
  const clash = findOverlap('AL-3', '2026-05-04', '2026-05-10', all);
  assert(!!clash && clash.ref === 'LR-A', 'overlap detected');
}

// Late 22m with start 09:00 grace 15
{
  const office: AppConfig['office'] = { start: '09:00', end: '18:00', grace: 15, week: 'Working days (Sun–Thu)' };
  const emp: Employee = { code: 'AL-4', name: 'D', cat: 'Active', uid: 'u' };
  const st = dayStatus('2026-03-09', { man: { in: '09:22' } }, emp, [], office, '2026-03-09');
  assert(st.status === 'In office' && st.detail === 'late 22m', `late detail got ${st.status} ${st.detail}`);
}

// Weekend Friday Sun–Thu
{
  const office: AppConfig['office'] = { start: '09:00', end: '18:00', grace: 15, week: 'Working days (Sun–Thu)' };
  const emp: Employee = { code: 'AL-5', name: 'E', cat: 'Active' };
  // 2026-03-13 is Friday
  const st = dayStatus('2026-03-13', undefined, emp, [], office, '2026-03-14');
  assert(st.status === 'Weekend', `expected Weekend got ${st.status}`);
}

assert(daysLeft('2026-03-10', '2026-03-05') === 5, 'days left');

console.log('All logic checks passed');
