import type { CountMode, Employee, Leave, LeaveStatus } from '../types';
import { countLeaveDays, returnToWorkDate, todayISO } from './dates';

export function makeLeaveRef(): string {
  const y = todayISO().slice(0, 4);
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `LR-${y}-${rand}`;
}

export type LeaveApprovalStage =
  | 'manager'
  | 'hr'
  | 'owner'
  | 'approved'
  | 'rejected'
  | 'cancelled';

/** Regular staff: Manager → HR → Owner. Owner/HR requesters skip manager on other forms. */
export function leaveNeedsManager(_emp: Employee | undefined, requesterIsOwnerOrHr: boolean): boolean {
  if (requesterIsOwnerOrHr) return false;
  return true;
}

/** Leave chain uses only the people actually assigned. Missing manager or HR is skipped. */
export function leaveChainFor(emp: Employee | undefined): { needsManager: boolean; needsHr: boolean } {
  return {
    needsManager: !!emp?.managerCode,
    needsHr: !!emp?.hrCode,
  };
}

export function staffNameForCode(
  code: string | undefined,
  employees: Pick<Employee, 'code' | 'name'>[],
): string {
  if (!code) return '';
  return employees.find((e) => e.code === code)?.name || code;
}

/** Put the assigned manager and HR names on the form before they approve. */
export function withAssignedApproverNames(
  leave: Leave,
  emp: Employee | undefined,
  employees: Pick<Employee, 'code' | 'name'>[],
  ownerName = '',
): Leave {
  const named = (ap: Leave['mgrApproval'], name: string): Leave['mgrApproval'] => {
    if (ap?.name || !name) return ap;
    return { ...ap, name };
  };
  return {
    ...leave,
    mgrApproval: named(leave.mgrApproval, staffNameForCode(emp?.managerCode, employees)),
    hrApproval: named(leave.hrApproval, staffNameForCode(emp?.hrCode, employees)),
    gmApproval: named(leave.gmApproval, ownerName),
  };
}

export function leaveApprovalStage(
  leave: Leave,
  opts?: { needsManager?: boolean; needsHr?: boolean },
): LeaveApprovalStage {
  if (leave.status === 'Cancelled') return 'cancelled';
  const needsMgr = opts?.needsManager !== false;
  const needsHr = opts?.needsHr !== false;
  if (
    leave.mgrApproval?.decision === 'Rejected' ||
    leave.hrApproval?.decision === 'Rejected' ||
    leave.gmApproval?.decision === 'Rejected'
  ) {
    return 'rejected';
  }
  if (needsMgr && leave.mgrApproval?.decision !== 'Approved') return 'manager';
  if (needsHr && leave.hrApproval?.decision !== 'Approved') return 'hr';
  if (leave.gmApproval?.decision !== 'Approved') return 'owner';
  return 'approved';
}

export function statusFromLeaveChain(
  leave: Leave,
  opts?: { needsManager?: boolean; needsHr?: boolean },
): LeaveStatus {
  if (leave.status === 'Cancelled') return 'Cancelled';
  const stage = leaveApprovalStage(leave, opts);
  if (stage === 'rejected') return 'Rejected';
  if (stage === 'approved') return 'Approved';
  return 'Requested';
}

export function leaveStageLabel(stage: LeaveApprovalStage): string {
  switch (stage) {
    case 'manager':
      return 'Waiting for direct manager';
    case 'hr':
      return 'Waiting for HR';
    case 'owner':
      return 'Waiting for CFO / Owner';
    case 'approved':
      return 'Fully approved';
    case 'rejected':
      return 'Rejected';
    case 'cancelled':
      return 'Cancelled';
  }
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
  if (days === 0) return { days: 0, error: 'This period has no days' };
  return { days };
}

/** Declined, rejected, and cancelled leave must not block a new request. */
export function isOpenLeave(status?: string): boolean {
  const s = (status || '').trim().toLowerCase();
  return s === 'requested' || s === 'approved' || s === 'submitted' || s === 'in review';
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
    if (!isOpenLeave(l.status)) return false;
    if (excludeRef && (l.ref === excludeRef || l.id === excludeRef)) return false;
    return l.start <= end && l.end >= start;
  });
}

export { returnToWorkDate, countLeaveDays };
