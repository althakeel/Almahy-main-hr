import type { Employee, Separation, SeparationStatus } from '../types';
import {
  leaveApprovalStage,
  leaveNeedsManager,
  leaveStageLabel,
  statusFromLeaveChain,
  type LeaveApprovalStage,
} from './leave';
import { todayISO } from './dates';

export function makeSeparationRef(kind: 'Resignation' | 'Termination'): string {
  const y = todayISO().slice(0, 4);
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return kind === 'Termination' ? `TM-${y}-${rand}` : `RS-${y}-${rand}`;
}

export function separationNeedsManager(
  emp: Employee | undefined,
  requesterIsOwnerOrHr: boolean,
): boolean {
  return leaveNeedsManager(emp, requesterIsOwnerOrHr);
}

export function separationApprovalStage(
  sep: Separation,
  opts?: { needsManager?: boolean },
): LeaveApprovalStage {
  return leaveApprovalStage(sep as unknown as Parameters<typeof leaveApprovalStage>[0], opts);
}

export function statusFromSeparationChain(
  sep: Separation,
  opts?: { needsManager?: boolean },
): SeparationStatus {
  return statusFromLeaveChain(sep as unknown as Parameters<typeof statusFromLeaveChain>[0], opts);
}

export function separationStageLabel(stage: LeaveApprovalStage): string {
  return leaveStageLabel(stage);
}

/** Apply approved exit onto the employee register row. */
export function applyExitToEmployee(
  emp: Employee,
  sep: Pick<Separation, 'kind' | 'lastDay' | 'reason'>,
): Employee {
  return {
    ...emp,
    cat: 'Left',
    leave: sep.lastDay,
    reason: sep.kind === 'Termination' ? 'Terminated' : 'Resigned',
    notes: [emp.notes, sep.reason ? `${sep.kind}: ${sep.reason}` : sep.kind]
      .filter(Boolean)
      .join(' · '),
  };
}
