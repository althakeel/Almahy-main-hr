import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { addDays, format, parseISO } from 'date-fns';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { Leave, LeaveApproval, LeaveDecision, LeaveStatus } from '../types';
import { LEAVE_TYPES } from '../types';
import {
  balanceForLeave,
  computeDays,
  countLeaveDays,
  findOverlap,
  leaveApprovalStage,
  leaveChainFor,
  leaveStageLabel,
  makeLeaveRef,
  returnToWorkDate,
  statusFromLeaveChain,
} from '../lib/leave';
import { deleteLeave, saveLeave, updateStaffRequest } from '../lib/firestore';
import { todayISO, nowISO, dateInputValue, dubaiDate, formatDMY, formatLeaveDate, workingWeekMode } from '../lib/dates';
import { DateInput } from '../components/DateInput';
import { downloadLeavePdf } from '../lib/pdfLeave';
import { EmployeeMultiPicker } from '../components/EmployeeMultiPicker';
import { coverCodesOf, coverNamesOf, withCoverCodes } from '../lib/cover';

function leaveFormStamp(l: Leave): string {
  return [
    l.ref,
    l.emp,
    l.type,
    l.start,
    l.end,
    l.days,
    l.countMode,
    l.cover || '',
    l.reason || '',
    l.dest || '',
    l.contact || '',
    l.handover || '',
    l.returned || '',
  ].join('|');
}

const blank = (empCode = '', empName = ''): Leave => ({
  ref: makeLeaveRef(),
  emp: empCode,
  empName,
  type: 'Annual Leave',
  status: 'Requested',
  start: todayISO(),
  end: todayISO(),
  days: 1,
  countMode: 'Calendar days',
  createdAt: nowISO(),
});

type ApprovalKey = 'mgrApproval' | 'hrApproval' | 'gmApproval';

export function LeavesView({
  presetEmp,
  focusNotif,
  onFocusHandled,
}: {
  presetEmp?: string | null;
  focusNotif?: { empCode?: string; empName?: string; reqId?: string } | null;
  onFocusHandled?: () => void;
}) {
  const { user, profile, isOwner, canEditHr } = useAuth();
  const { employees, leaves, config, staffReqs, users, refreshStaffReqs } = useData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [year, setYear] = useState(String(todayISO().slice(0, 4)));
  const [editing, setEditing] = useState<Leave | null>(null);
  const [prev, setPrev] = useState<Leave | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Leave | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelWho, setCancelWho] = useState('');
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const [savedStamp, setSavedStamp] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [listNote, setListNote] = useState<string | null>(null);
  const [highlightReqId, setHighlightReqId] = useState<string | null>(null);

  useEffect(() => {
    if (presetEmp) {
      const emp = employees.find((e) => e.code === presetEmp);
      if (emp) {
        const l = blank(emp.code, emp.name);
        l.countMode = 'Calendar days';
        const c = computeDays(l.start, l.end, 'Calendar days');
        l.days = c.days;
        setEditing(l);
        setPrev(null);
      }
    }
  }, [presetEmp, employees, config.leaveCount]);

  useEffect(() => {
    if (!focusNotif) return;
    // Notification click → only fill Leaves search
    if (focusNotif.empName) setQ(focusNotif.empName);
    else if (focusNotif.empCode) setQ(focusNotif.empCode);
    setHighlightReqId(focusNotif.reqId || null);
    onFocusHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNotif]);

  const today = todayISO();
  const onLeaveToday = leaves.filter(
    (l) => l.status === 'Approved' && l.start <= today && l.end >= today,
  );
  const upcoming = leaves.filter((l) => {
    if (l.status === 'Rejected' || l.status === 'Cancelled') return false;
    const d = (Date.parse(l.start) - Date.parse(today)) / 86400000;
    return d > 0 && d <= 30;
  }).length;

  const rows = useMemo(() => {
    const qq = q.toLowerCase();
    const declinedOnly: Leave[] = [];
    for (const s of staffReqs) {
      if (s.req.status !== 'Rejected' || !s.req.id) continue;
      const fromReq = `portal/${s.uid}/req/${s.req.id}`;
      const already = leaves.some(
        (l) =>
          l.fromReq === fromReq ||
          (!!s.req.leaveRef && (l.ref === s.req.leaveRef || l.id === s.req.leaveRef)) ||
          (l.status === 'Rejected' &&
            l.empName === s.empName &&
            l.start === s.req.start &&
            l.end === s.req.end),
      );
      if (already) continue;
      declinedOnly.push({
        ref: s.req.leaveRef || `REQ-${s.req.id.slice(0, 6).toUpperCase()}`,
        emp: s.empId || '',
        empName: s.empName,
        type: (s.req.type || 'Annual Leave') as Leave['type'],
        status: 'Rejected',
        start: s.req.start,
        end: s.req.end,
        days: s.req.days,
        reason: s.req.reason,
        fromReq,
        countMode: config.leaveCount,
      });
    }
    return [...leaves, ...declinedOnly]
      .filter((l) => !status || l.status === status)
      .filter((l) => !year || l.start?.startsWith(year))
      .filter((l) => {
        if (!qq) return true;
        return [l.empName, l.cover, l.coverName, ...(l.coverCodes || []), l.ref].join(' ').toLowerCase().includes(qq);
      })
      .sort((a, b) => (a.start < b.start ? 1 : -1));
  }, [leaves, staffReqs, config.leaveCount, q, status, year]);

  const declinedOutsideYear = useMemo(() => {
    const counts = new Map<string, number>();
    const seen = new Set<string>();
    const add = (start?: string, end?: string, name?: string) => {
      if (!start || (year && start.startsWith(year))) return;
      const y = start.slice(0, 4);
      const key = `${y}|${name || ''}|${start}|${end || ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      counts.set(y, (counts.get(y) || 0) + 1);
    };
    for (const l of leaves) {
      if (l.status === 'Rejected') add(l.start, l.end, l.empName);
    }
    for (const s of staffReqs) {
      if (s.req.status === 'Rejected') add(s.req.start, s.req.end, s.empName);
    }
    return counts;
  }, [leaves, staffReqs, year]);

  const recalc = (l: Leave): Leave => {
    const mode = (l.countMode as typeof config.leaveCount) || config.leaveCount;
    const start = dateInputValue(l.start) || l.start;
    const end = dateInputValue(l.end) || l.end;
    const c = computeDays(start, end, mode);
    return { ...l, start, end, days: c.days, countMode: mode };
  };

  const validate = (l: Leave): string | null => {
    if (!l.emp || !l.start || !l.end) return 'Employee, first day and last day required';
    if (l.end < l.start) return 'Last day must be ≥ first day';
    const c = computeDays(l.start, l.end, (l.countMode as typeof config.leaveCount) || config.leaveCount);
    if (c.error) return c.error;
    if (coverCodesOf(l, employees).includes(l.emp)) return 'Covering employee cannot be the same person';
    const clash = findOverlap(l.emp, l.start, l.end, leaves, l.ref);
    if (clash) return `Overlaps ${clash.ref} (${clash.start}–${clash.end})`;
    if (l.returned && l.returned < l.start) return 'Actual return date must be ≥ start';
    return null;
  };

  const leaveEmp = editing ? employees.find((e) => e.code === editing.emp) : undefined;
  const myEmp = employees.find((e) => e.uid && user && e.uid === user.uid);
  const managerEmp = leaveEmp?.managerCode
    ? employees.find((e) => e.code === leaveEmp.managerCode)
    : undefined;
  const hrEmp = leaveEmp?.hrCode
    ? employees.find((e) => e.code === leaveEmp.hrCode)
    : undefined;
  /** Assigned people only. A missing manager or HR is skipped, and the owner approves last. */
  const chainOpts = leaveChainFor(leaveEmp);
  const needsManager = chainOpts.needsManager;
  const needsHr = chainOpts.needsHr;
  const stage = editing ? leaveApprovalStage(editing, chainOpts) : 'owner';

  const isAssignedManager = !!(leaveEmp?.managerCode && myEmp?.code === leaveEmp.managerCode);
  const isAssignedHr = !!(leaveEmp?.hrCode && myEmp?.code === leaveEmp.hrCode);

  const canTickManager = !!editing && stage === 'manager' && isAssignedManager;
  const canTickHr = !!editing && stage === 'hr' && (isAssignedHr || (canEditHr && !isOwner));
  const canTickOwner = !!editing && stage === 'owner' && isOwner;
  const canActThisStep =
    (stage === 'manager' && canTickManager) ||
    (stage === 'hr' && canTickHr) ||
    (stage === 'owner' && canTickOwner);
  const stepReady = !!editing && savedStamp != null && leaveFormStamp(editing) === savedStamp;

  useEffect(() => {
    setSavedStamp(null);
    setNote(null);
  }, [editing?.ref]);

  const setApproval = (key: ApprovalKey, decision: LeaveDecision | undefined) => {
    if (!editing || !user) return;
    // Enforce order: Manager → HR → CFO/Owner
    if (decision === 'Approved') {
      if (key === 'hrApproval' && needsManager && editing.mgrApproval?.decision !== 'Approved') {
        setErr('The direct manager must approve before HR');
        return;
      }
      if (key === 'gmApproval') {
        if (needsManager && editing.mgrApproval?.decision !== 'Approved') {
          setErr('The direct manager must approve before the owner');
          return;
        }
        if (needsHr && editing.hrApproval?.decision !== 'Approved') {
          setErr('HR must approve before the owner');
          return;
        }
      }
    }
    if (key === 'mgrApproval' && !canTickManager) {
      setErr('Only the assigned direct manager can approve this step');
      return;
    }
    if (key === 'hrApproval' && !canTickHr) {
      setErr('Only HR can approve this step');
      return;
    }
    if (key === 'gmApproval' && !canTickOwner) {
      setErr('Only the owner can give the last approval');
      return;
    }

    setErr(null);
    const name = profile?.displayName || profile?.email || user.email || 'Approver';
    const nextApproval: LeaveApproval | undefined = decision
      ? { decision, name, at: todayISO(), by: user.uid }
      : undefined;
    const next: Leave = { ...editing, [key]: nextApproval };
    next.status = statusFromLeaveChain(next, chainOpts);
    if (next.status === 'Approved' || next.status === 'Rejected') {
      next.decidedAt = nowISO();
      next.decidedBy = user.uid;
    }
    setEditing(next);
  };

  const persist = async (statusOverride?: LeaveStatus) => {
    if (!editing || !user) return;
    let l = recalc(editing);
    const empRow = employees.find((e) => e.code === l.emp);
    const chainOpts = leaveChainFor(empRow);

    if (statusOverride === 'Cancelled') {
      l = { ...l, status: 'Cancelled', decidedAt: nowISO(), decidedBy: user.uid };
    } else if (statusOverride === 'Approved' || statusOverride === 'Rejected') {
      const name = profile?.displayName || profile?.email || user.email || 'Approver';
      const stamp: LeaveApproval = {
        decision: statusOverride === 'Rejected' ? 'Rejected' : 'Approved',
        name,
        at: todayISO(),
        by: user.uid,
      };
      const currentStage = leaveApprovalStage(l, chainOpts);

      if (statusOverride === 'Rejected') {
        // Reject at the step this user is allowed to act on
        if (currentStage === 'manager' && canTickManager) l.mgrApproval = stamp;
        else if (currentStage === 'hr' && canTickHr) l.hrApproval = stamp;
        else if (currentStage === 'owner' && canTickOwner) l.gmApproval = stamp;
        else {
          setErr('You cannot reject at the current approval step');
          return;
        }
      } else {
        // Approve only the current step (do not skip the chain)
        if (currentStage === 'manager') {
          if (!canTickManager) {
            setErr('Waiting for the direct manager to approve first');
            return;
          }
          l.mgrApproval = stamp;
        } else if (currentStage === 'hr') {
          if (!canTickHr) {
            setErr('Waiting for HR to approve');
            return;
          }
          l.hrApproval = stamp;
        } else if (currentStage === 'owner') {
          if (!canTickOwner) {
            setErr('Waiting for CFO / Owner to approve');
            return;
          }
          l.gmApproval = stamp;
        } else if (currentStage === 'approved') {
          /* already done */
        } else {
          setErr('This leave cannot be approved in its current state');
          return;
        }
      }
      l.status = statusFromLeaveChain(l, chainOpts);
      l.decidedAt = nowISO();
      l.decidedBy = user.uid;
    } else {
      l = { ...l, status: statusFromLeaveChain(l, chainOpts) };
      if (l.status === 'Approved' || l.status === 'Rejected') {
        l.decidedAt = l.decidedAt || nowISO();
        l.decidedBy = l.decidedBy || user.uid;
      }
    }
    if (statusOverride !== 'Cancelled') {
      const v = validate(l);
      if (v) {
        setErr(v);
        return;
      }
    }
    setErr(null);
    const coverCodes = coverCodesOf(l, employees);
    const coverOnLeave = coverCodes.length
      ? leaves.find(
          (x) =>
            coverCodes.includes(x.emp) &&
            x.status === 'Approved' &&
            x.start <= l.end &&
            x.end >= l.start &&
            x.ref !== l.ref,
        )
      : null;
    setWarn(coverOnLeave ? `Cover person is on leave (${coverOnLeave.ref})` : null);

    const emp = employees.find((e) => e.code === l.emp);
    if (emp) l.empName = emp.name;
    Object.assign(l, withCoverCodes(l, coverCodes, employees));
    if (!l.createdAt) l.createdAt = nowISO();
    if (!l.createdBy) l.createdBy = user.uid;

    await saveLeave(l, user.uid, prev);
    if (l.fromReq) {
      const [uid, reqId] = l.fromReq.replace('portal/', '').split('/req/');
      if (uid && reqId) {
        await updateStaffRequest(uid, reqId, {
          status:
            l.status === 'Approved'
              ? 'Approved'
              : l.status === 'Rejected'
                ? 'Rejected'
                : l.status === 'Cancelled'
                  ? 'Cancelled'
                  : 'In review',
          leaveRef: l.ref,
          decidedAt: nowISO(),
          mgrApproval: l.mgrApproval,
          hrApproval: l.hrApproval,
          gmApproval: l.gmApproval,
        });
        await refreshStaffReqs();
      }
    }
    setPrev(l);
    setEditing(l);
    setSavedStamp(leaveFormStamp(l));
    const nextStage = leaveApprovalStage(l, chainOpts);
    setNote(
      statusOverride === 'Approved'
        ? nextStage === 'approved'
          ? 'Approved. This was the last step.'
          : `Saved. ${leaveStageLabel(nextStage)}.`
        : statusOverride === 'Rejected'
          ? 'Declined.'
          : `Saved. ${leaveStageLabel(nextStage)}.`
    );
    if (statusOverride === 'Cancelled' || statusOverride === 'Rejected') {
      const startYear = l.start?.slice(0, 4);
      if (startYear) setYear(startYear);
      setStatus('');
      setListNote(
        statusOverride === 'Rejected'
          ? `Declined. ${l.empName || 'This leave'} is in the ${startYear || 'leave'} list.`
          : null,
      );
      setEditing(null);
    }
  };

  const declineStaffRequest = async (s: (typeof staffReqs)[number]) => {
    if (!user || !s.req.id) return;
    setErr(null);
    setListNote(null);
    const emp = employees.find((e) => e.uid === s.uid || e.code === s.empId);
    const fromReq = `portal/${s.uid}/req/${s.req.id}`;
    const existing = leaves.find(
      (l) =>
        l.fromReq === fromReq ||
        (!!s.req.leaveRef && (l.ref === s.req.leaveRef || l.id === s.req.leaveRef)),
    );
    const l: Leave = {
      ref: existing?.ref || makeLeaveRef(),
      emp: emp?.code || s.empId || existing?.emp || '',
      empName: emp?.name || s.empName,
      type: (s.req.type || 'Annual Leave') as Leave['type'],
      status: 'Rejected',
      start: s.req.start,
      end: s.req.end,
      days: s.req.days || existing?.days || 0,
      countMode: existing?.countMode || config.leaveCount,
      reason: s.req.reason || existing?.reason || '',
      fromReq,
      createdAt: existing?.createdAt || s.req.createdAt || nowISO(),
      createdBy: existing?.createdBy || user.uid,
      decidedAt: nowISO(),
      decidedBy: user.uid,
    };
    if (existing?.id) l.id = existing.id;
    if (s.req.dest) l.dest = s.req.dest;
    if (s.req.contact) l.contact = s.req.contact;
    if (s.req.handover) l.handover = s.req.handover;
    Object.assign(l, withCoverCodes(l, coverCodesOf(s.req, employees), employees));
    if (!l.coverCodes?.length && s.req.cover) l.coverName = s.req.cover;
    try {
      await saveLeave(l, user.uid, existing || null);
      await updateStaffRequest(s.uid, s.req.id, {
        status: 'Rejected',
        decidedAt: nowISO(),
        leaveRef: l.ref,
      });
      await refreshStaffReqs();
      const startYear = (l.start || '').slice(0, 4);
      if (startYear) setYear(startYear);
      setStatus('');
      setQ('');
      setListNote(`Declined. ${l.empName} is in the ${startYear || 'leave'} list.`);
    } catch (e) {
      setListNote(null);
      setErr(e instanceof Error ? e.message : 'Could not decline this request');
    }
  };

  const bal = editing
    ? (() => {
        const emp = employees.find((e) => e.code === editing.emp);
        if (!emp) return null;
        return balanceForLeave(emp, editing, leaves, config.leaveEnt);
      })()
    : null;

  const personName = (name?: string, email?: string) => {
    if (name && !name.includes('@')) return name;
    return email || name || '';
  };

  const withApprovers = (src: Leave): Leave => {
    const emp = employees.find((e) => e.code === src.emp);
    const manager = emp?.managerCode ? employees.find((e) => e.code === emp.managerCode) : undefined;
    const hr = emp?.hrCode ? employees.find((e) => e.code === emp.hrCode) : undefined;
    const owner = users.find((u) => u.role === 'owner');
    const approved = src.status === 'Approved';
    const fill = (
      ap: Leave['mgrApproval'],
      fallback: string,
    ): Leave['mgrApproval'] => {
      const name = personName(ap?.name, undefined) || fallback;
      if (ap?.decision === 'Rejected') return { ...ap, name: name || ap?.name };
      if (!approved && ap?.decision !== 'Approved') return name ? { ...ap, name } : ap;
      return {
        decision: 'Approved',
        name,
        at: ap?.at || src.decidedAt || src.updatedAt,
        by: ap?.by || src.decidedBy,
      };
    };
    return {
      ...src,
      mgrApproval: fill(src.mgrApproval, manager?.name || ''),
      hrApproval: fill(src.hrApproval, hr?.name || ''),
      gmApproval: fill(src.gmApproval, personName(owner?.displayName, owner?.email)),
    };
  };

  const downloadLeaveForm = (src: Leave) => {
    const emp = employees.find((e) => e.code === src.emp);
    if (!emp) return;
    const stamped = withApprovers({ ...src, ...withCoverCodes(src, coverCodesOf(src, employees), employees) });
    const b = balanceForLeave(emp, stamped, leaves, config.leaveEnt);
    downloadLeavePdf(
      stamped,
      emp,
      {
        year: b.year,
        ent: b.ent,
        carry: b.carry,
        takenBefore: b.takenBefore,
        thisReq: stamped.type === 'Annual Leave' ? stamped.days : 0,
        after: b.after,
      },
      coverNamesOf(stamped, employees),
    );
  };

  const openCancel = (src: Leave, who = '') => {
    const actor = personName(profile?.displayName, profile?.email || user?.email || '');
    setCancelTarget(src);
    setCancelReason('');
    setCancelWho(who || actor);
    setCancelErr(null);
  };

  const confirmCancel = async () => {
    if (!user || !cancelTarget) return;
    const reason = cancelReason.trim();
    const who = cancelWho.trim();
    if (!who) {
      setCancelErr('Enter who requested this cancellation');
      return;
    }
    if (!reason) {
      setCancelErr('Enter the reason for cancelling this leave');
      return;
    }
    const src = cancelTarget;
    const next: Leave = {
      ...src,
      status: 'Cancelled',
      decidedAt: nowISO(),
      decidedBy: user.uid,
      cancelReason: reason,
      cancelRequestedBy: who,
    };
    await saveLeave(next, user.uid, src);
    if (src.fromReq) {
      const [uid, reqId] = src.fromReq.replace('portal/', '').split('/req/');
      if (uid && reqId) {
        await updateStaffRequest(uid, reqId, {
          status: 'Cancelled',
          decidedAt: nowISO(),
          hrNote: `Cancelled. Requested by ${who}. Reason: ${reason}`,
        });
        await refreshStaffReqs();
      }
    }
    if (editing?.ref === src.ref) setEditing(null);
    setCancelTarget(null);
  };

  const extendLeave = (src: Leave) => {
    const nextStart = format(addDays(parseISO(src.end), 1), 'yyyy-MM-dd');
    const l = blank(src.emp, src.empName);
    l.type = src.type;
    l.start = nextStart;
    l.end = nextStart;
    l.cover = src.cover;
    l.coverName = src.coverName;
    l.coverCodes = src.coverCodes;
    l.reason = `Extension of ${src.ref}`;
    l.dest = src.dest;
    l.contact = src.contact;
    l.handover = src.handover;
    l.countMode = src.countMode || config.leaveCount;
    setErr(null);
    setEditing(recalc(l));
    setPrev(null);
  };

  const exportPdf = () => {
    if (!editing) return;
    const emp = employees.find((e) => e.code === editing.emp);
    if (!emp) {
      setErr('Choose an employee before downloading the PDF');
      return;
    }
    setErr(null);
    const stamped = withCoverCodes(editing, coverCodesOf(editing, employees), employees);
    const b =
      bal ||
      balanceForLeave(emp, editing, leaves, config.leaveEnt);
    downloadLeavePdf(
      withApprovers({
        ...stamped,
        days: editing.days || 1,
      }),
      emp,
      {
        year: b.year,
        ent: b.ent,
        carry: b.carry,
        takenBefore: b.takenBefore,
        thisReq: editing.type === 'Annual Leave' ? editing.days : 0,
        after: b.after,
      },
      coverNamesOf(stamped, employees),
    );
  };

  return (
    <div className="stack">
      <div>
        <div className="hero-num">{onLeaveToday.length}</div>
        <p className="muted">on leave today · {upcoming} more leave(s) start in the next 30 days</p>
      </div>

      {onLeaveToday.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Type</th>
                <th>Back on</th>
                <th>Covered by</th>
              </tr>
            </thead>
            <tbody>
              {onLeaveToday.map((l) => (
                <tr key={l.ref}>
                  <td>{l.empName}</td>
                  <td>{l.type}</td>
                  <td>{formatDMY(returnToWorkDate(l.end, (l.countMode as typeof config.leaveCount) || config.leaveCount))}</td>
                  <td className={!coverNamesOf(l, employees) ? 'warn' : ''}>{coverNamesOf(l, employees) || 'No cover'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {staffReqs.filter((s) => s.req.status === 'Cancelled' && (s.req.hrNote || '').includes('Employee cancelled')).length > 0 && (
        <div className="panel stack">
          <h3>Staff cancelled a leave</h3>
          {staffReqs
            .filter((s) => s.req.status === 'Cancelled' && (s.req.hrNote || '').includes('Employee cancelled'))
            .map((s) => {
              const official = leaves.find((l) => l.ref === s.req.leaveRef || l.id === s.req.leaveRef);
              const stillOpen = official && official.status !== 'Cancelled';
              return (
                <div key={s.req.id} className="row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <strong>{s.empName}</strong> · {s.req.type} · {formatDMY(s.req.start)}–{formatDMY(s.req.end)}
                    <div className="muted">{s.req.leaveRef || 'No desk record yet'}</div>
                  </div>
                  {stillOpen && user && (
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => openCancel(official, s.empName)}
                    >
                      Cancel the leave record
                    </button>
                  )}
                </div>
              );
            })}
        </div>
      )}

      {staffReqs.filter((s) => s.req.status === 'Submitted' || s.req.status === 'In review').length > 0 && (
        <div className="panel stack">
          <h3>
            Requests from staff (
            {staffReqs.filter((s) => s.req.status === 'Submitted' || s.req.status === 'In review').length})
          </h3>
          {staffReqs
            .filter((s) => s.req.status === 'Submitted' || s.req.status === 'In review')
            .map((s) => (
              <div
                key={s.req.id}
                className={`row leave-req-row ${highlightReqId === s.req.id ? 'leave-req-row--focus' : ''}`}
                style={{ justifyContent: 'space-between' }}
              >
                <div>
                  <strong>{s.empName}</strong> · {s.req.type} · {formatDMY(s.req.start)}–{formatDMY(s.req.end)} ({s.req.days}d)
                  <div className="muted">{s.req.reason}</div>
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      const emp = employees.find((e) => e.uid === s.uid || e.code === s.empId);
                      const l = blank(emp?.code || s.empId || '', emp?.name || s.empName);
                      l.type = s.req.type as Leave['type'];
                      l.start = s.req.start;
                      l.end = s.req.end;
                      l.days = s.req.days;
                      l.reason = s.req.reason;
                      l.dest = s.req.dest;
                      l.contact = s.req.contact;
                      l.handover = s.req.handover;
                      Object.assign(l, withCoverCodes(l, coverCodesOf(s.req, employees), employees));
                      if (!l.coverCodes?.length && s.req.cover) l.coverName = s.req.cover;
                      l.fromReq = `portal/${s.uid}/req/${s.req.id}`;
                      l.countMode = 'Calendar days';
                      setEditing(recalc(l));
                      setPrev(null);
                    }}
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => {
                      void declineStaffRequest(s);
                    }}
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {listNote && <p className="ok">{listNote}</p>}
      {!listNote && err && !editing && <p className="err">{err}</p>}
      {[...declinedOutsideYear.entries()].map(([y, count]) => (
        <p key={y} className="muted">
          {count} declined leave{count === 1 ? '' : 's'} {count === 1 ? 'is' : 'are'} in {y}.{' '}
          <button
            type="button"
            className="linkish"
            onClick={() => {
              setYear(y);
              setStatus('');
            }}
          >
            Show {y}
          </button>
        </p>
      ))}

      <div className="toolbar">
        <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 220 }} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['Requested', 'Approved', 'Rejected', 'Cancelled'].map((s) => (
            <option key={s} value={s}>
              {s === 'Rejected' ? 'Declined' : s}
            </option>
          ))}
        </select>
        <input style={{ maxWidth: 100 }} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year" />
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            const l = blank();
            l.countMode = 'Calendar days';
            setEditing(recalc(l));
            setPrev(null);
          }}
        >
          + New leave
        </button>
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Employee</th>
              <th>Type</th>
              <th>From</th>
              <th>To</th>
              <th>Days</th>
              <th>Cover</th>
              <th>Status</th>
              {(isOwner || canEditHr) && <th></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.ref}>
                <td>
                  <button
                    type="button"
                    className="linkish"
                    onClick={() => {
                      setEditing({ ...l });
                      setPrev(l);
                    }}
                  >
                    {l.ref}
                  </button>
                </td>
                <td>{l.empName}</td>
                <td>{l.type}</td>
                <td>{formatDMY(l.start)}</td>
                <td>{formatDMY(l.end)}</td>
                <td>{l.days}</td>
                <td>{coverNamesOf(l, employees) || l.coverName || l.cover}</td>
                <td>
                  <span className="pill pill-grey">{l.status === 'Rejected' ? 'Declined' : l.status}</span>
                  {l.returned && <span className="pill pill-green" style={{ marginLeft: 4 }}>Back</span>}
                </td>
                {(isOwner || canEditHr) && (
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <button type="button" className="btn" onClick={() => downloadLeaveForm(l)}>
                        PDF
                      </button>
                      {l.status !== 'Cancelled' && l.status !== 'Rejected' && (
                        <>
                          <button type="button" className="btn" onClick={() => extendLeave(l)}>
                            Extend
                          </button>
                          <button type="button" className="btn danger" onClick={() => openCancel(l)}>
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SideSheet
        open={!!editing}
        title={editing?.ref || 'Leave request'}
        onClose={() => setEditing(null)}
        wide
        footer={
          editing ? (
            <div className="row leave-form-actions">
              <button
                type="button"
                className="btn primary"
                disabled={stepReady}
                onClick={() => void persist()}
              >
                Save changes
              </button>
              {stage !== 'approved' && stage !== 'rejected' && stage !== 'cancelled' && (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={!stepReady || !canActThisStep}
                    onClick={() => void persist('Approved')}
                  >
                    {stage === 'manager' ? 'Approve manager step' : stage === 'hr' ? 'Approve HR step' : 'Approve owner step'}
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    disabled={!stepReady || !canActThisStep}
                    onClick={() => void persist('Rejected')}
                  >
                    Reject
                  </button>
                </>
              )}
              <button type="button" className="btn primary" onClick={exportPdf}>
                Download PDF
              </button>
              {editing.status !== 'Cancelled' && editing.status !== 'Rejected' && (
                <>
                  <button type="button" className="btn" onClick={() => extendLeave(editing)}>
                    Extend leave
                  </button>
                  <button type="button" className="btn danger" onClick={() => openCancel(editing)}>
                    Cancel leave
                  </button>
                </>
              )}
              {isOwner && (
                <button type="button" className="btn danger" onClick={() => setConfirmDel(true)}>
                  Delete
                </button>
              )}
            </div>
          ) : null
        }
      >
        {editing && (
          <div className="stack leave-form-wrap">
            {note && !err && <p className="ok">{note}</p>}
            {err && (
              <div className="error-box" role="alert">
                {err}
              </div>
            )}
            {stage !== 'approved' && stage !== 'rejected' && stage !== 'cancelled' && canActThisStep && !stepReady && (
              <p className="muted">Save the leave first. The approval button for this step turns on after it is saved.</p>
            )}
            {warn && <p className="warn">{warn}</p>}

            {(() => {
              const emp = employees.find((e) => e.code === editing.emp);
              const mode = (editing.countMode as typeof config.leaveCount) || config.leaveCount;
              const workDays = countLeaveDays(editing.start, editing.end, workingWeekMode(config.office?.week));
              const ret = returnToWorkDate(editing.end, mode);
              return (
                <div className="leave-doc">
                  <div className="leave-doc-accent" />
                  <header className="leave-doc-head">
                    <div>
                      <div className="leave-doc-company">
                        {(emp?.work || emp?.spons || 'Group of Companies').toUpperCase()}
                      </div>
                      <div className="leave-doc-sub">Human Resources Department</div>
                      <h2 className="leave-doc-title">LEAVE REQUEST FORM</h2>
                    </div>
                    <div className="leave-doc-meta">
                      <div>
                        <span>Ref</span> {editing.ref}
                      </div>
                      <div>
                        <span>Date</span> {formatDMY(dubaiDate(editing.createdAt) || editing.start)}
                      </div>
                      <label className="leave-doc-status">
                        Status
                        <select
                          value={editing.status}
                          onChange={(e) =>
                            setEditing({ ...editing, status: e.target.value as LeaveStatus })
                          }
                        >
                          {['Requested', 'Approved', 'Rejected', 'Cancelled'].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </header>

                  <section className="leave-sec">
                    <h3>1. Employee information</h3>
                    <label>
                      Employee
                      <select
                        value={editing.emp}
                        onChange={(e) => {
                          const next = employees.find((x) => x.code === e.target.value);
                          setEditing(
                            recalc({
                              ...editing,
                              emp: e.target.value,
                              empName: next?.name || '',
                              contact: editing.contact || next?.mob_p || next?.mob_c || '',
                            }),
                          );
                        }}
                      >
                        <option value="">Choose staff…</option>
                        {employees
                          .filter((e) => !e.archived)
                          .map((e) => (
                            <option key={e.code} value={e.code}>
                              {e.code} · {e.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    {emp && (
                      <div className="leave-fields">
                        <div>
                          <span>Employee name</span>
                          <strong>{emp.name}</strong>
                        </div>
                        <div>
                          <span>Employee code</span>
                          <strong>{emp.code}</strong>
                        </div>
                        <div>
                          <span>Job title</span>
                          <strong>{emp.title || '—'}</strong>
                        </div>
                        <div>
                          <span>Company</span>
                          <strong>{emp.work || emp.spons || '—'}</strong>
                        </div>
                        <div>
                          <span>Nationality</span>
                          <strong>{emp.nat || '—'}</strong>
                        </div>
                        <div>
                          <span>Date of joining</span>
                          <strong>{emp.hire || '—'}</strong>
                        </div>
                        <div>
                          <span>Mobile</span>
                          <strong>{emp.mob_p || emp.mob_c || '—'}</strong>
                        </div>
                        <div>
                          <span>Email</span>
                          <strong>{emp.mail_c || emp.mail_p || '—'}</strong>
                        </div>
                      </div>
                    )}
                  </section>

                  <section className="leave-sec">
                    <h3>2. Leave details</h3>
                    <div className="leave-types">
                      <span className="leave-types-label">Type of leave</span>
                      <div className="leave-type-grid">
                        {LEAVE_TYPES.map((t) => {
                          const short = t.replace(/ Leave$/, '');
                          const on = editing.type === t;
                          return (
                            <button
                              key={t}
                              type="button"
                              className={`leave-type ${on ? 'on' : ''}`}
                              onClick={() => setEditing({ ...editing, type: t })}
                            >
                              <span className="leave-check">{on ? '☑' : '☐'}</span>
                              {short}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="form-grid">
                      <label>
                        First day of leave
                        <DateInput
                          value={editing.start}
                          onChange={(start) => setEditing(recalc({ ...editing, start }))}
                        />
                        <span className="date-picked">{formatLeaveDate(editing.start)}</span>
                      </label>
                      <label>
                        Last day of leave
                        <DateInput
                          value={editing.end}
                          onChange={(end) => setEditing(recalc({ ...editing, end }))}
                        />
                        <span className="date-picked">{formatLeaveDate(editing.end)}</span>
                      </label>
                      <label>
                        Counting mode
                        <select
                          value={editing.countMode}
                          onChange={(e) =>
                            setEditing(recalc({ ...editing, countMode: e.target.value }))
                          }
                        >
                          {[
                            'Calendar days',
                            'Working days (Mon–Fri)',
                            'Working days (Sun–Thu)',
                            'Working days (Sat–Thu)',
                          ].map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Total days
                        <input value={editing.days} readOnly />
                        <span className="date-picked">
                          Total days {editing.days}. Working days {workDays}.
                        </span>
                      </label>
                      <label>
                        Working days
                        <input value={workDays} readOnly />
                        <span className="date-picked">Working days in this leave: {workDays}</span>
                      </label>
                      <label>
                        Return to work on
                        <input value={formatDMY(ret)} readOnly />
                      </label>
                      <label>
                        Actual return
                        <DateInput
                          value={editing.returned || ''}
                          allowEmpty
                          onChange={(returned) => setEditing({ ...editing, returned })}
                        />
                      </label>
                    </div>
                    <label>
                      Reason for leave
                      <textarea
                        value={editing.reason || ''}
                        onChange={(e) => setEditing({ ...editing, reason: e.target.value })}
                      />
                    </label>
                    <div className="form-grid">
                      <label>
                        Destination / address during leave
                        <input
                          value={editing.dest || ''}
                          onChange={(e) => setEditing({ ...editing, dest: e.target.value })}
                        />
                      </label>
                      <label>
                        Contact number during leave
                        <input
                          value={editing.contact || ''}
                          onChange={(e) => setEditing({ ...editing, contact: e.target.value })}
                        />
                      </label>
                    </div>
                  </section>

                  <section className="leave-sec">
                    <h3>3. Annual leave balance ({bal?.year || editing.start.slice(0, 4)})</h3>
                    {bal ? (
                      <div className="leave-balance">
                        <div>
                          <span>Annual entitlement</span>
                          <strong>{bal.ent}</strong>
                        </div>
                        <div>
                          <span>Carried over</span>
                          <strong>{bal.carry}</strong>
                        </div>
                        <div>
                          <span>Taken before this request</span>
                          <strong>{bal.takenBefore}</strong>
                        </div>
                        <div>
                          <span>This request</span>
                          <strong>{editing.type === 'Annual Leave' ? editing.days : 0}</strong>
                        </div>
                        <div>
                          <span>Balance after this leave</span>
                          <strong className={bal.after < 0 ? 'warn' : ''}>{bal.after}</strong>
                        </div>
                      </div>
                    ) : (
                      <p className="muted">Choose an employee to see balance.</p>
                    )}
                    {bal && bal.after < 0 && editing.type === 'Annual Leave' && (
                      <p className="warn">
                        This exceeds the balance by {Math.abs(bal.after)} days — consider splitting
                        part as Unpaid Leave
                      </p>
                    )}
                  </section>

                  <section className="leave-sec">
                    <h3>4. Work handover</h3>
                    <div className="form-grid">
                      <label>
                        Covering employees
                        <EmployeeMultiPicker
                          employees={employees}
                          values={coverCodesOf(editing, employees)}
                          excludeCode={editing.emp}
                          onChange={(codes) => setEditing(withCoverCodes(editing, codes, employees))}
                        />
                      </label>
                    </div>
                    <label>
                      Handover notes (pending tasks, files, contacts)
                      <textarea
                        value={editing.handover || ''}
                        onChange={(e) => setEditing({ ...editing, handover: e.target.value })}
                      />
                    </label>
                  </section>

                  <section className="leave-sec">
                    <h3>5. Employee declaration</h3>
                    <p className="leave-decl">
                      I request the leave described above and confirm that the information given is
                      correct. I have handed over my duties to the covering employees named above and
                      will resume work on <strong>{formatDMY(ret)}</strong>. Any extension must be approved in
                      writing before the leave ends; I understand that failing to resume work on the
                      return date without approval may be treated as unauthorised absence under
                      company policy and the UAE Labour Law.
                    </p>
                    <div className="leave-sign-row">
                      <span>Employee signature: ________________________</span>
                      <span>Date: ______________</span>
                    </div>
                  </section>

                  <section className="leave-sec">
                    <h3>6. Approvals</h3>
                    <div className="status-banner" style={{ marginBottom: '0.75rem' }}>
                      <strong>{leaveStageLabel(stage)}</strong>
                      <span className="muted">
                        {!needsManager && !needsHr
                          ? 'No direct manager or HR is assigned, so the owner approves this leave directly.'
                          : `Order: ${needsManager ? 'Direct manager → ' : ''}${needsHr ? 'HR → ' : ''}Owner`}
                        {managerEmp ? ` · Manager: ${managerEmp.name}` : ''}
                        {hrEmp ? ` · HR: ${hrEmp.name}` : ''}
                      </span>
                    </div>
                    <div className="leave-approvals">
                      {(
                        [
                          {
                            key: 'mgrApproval' as const,
                            label: 'Direct manager',
                            canEdit: stepReady && canTickManager,
                            lockedHint: !needsManager
                              ? 'No manager assigned — skipped'
                              : stage === 'manager' && !stepReady
                                ? 'Save the leave first'
                                : stage !== 'manager' && !editing.mgrApproval?.decision
                                  ? 'Not this step yet'
                                  : undefined,
                          },
                          {
                            key: 'hrApproval' as const,
                            label: 'Human Resources',
                            canEdit: stepReady && canTickHr,
                            lockedHint: !needsHr
                              ? 'No HR assigned — skipped'
                              : stage === 'hr' && !stepReady
                                ? 'Save the leave first'
                                : needsManager && editing.mgrApproval?.decision !== 'Approved'
                                  ? 'After the direct manager'
                                  : undefined,
                          },
                          {
                            key: 'gmApproval' as const,
                            label: 'CFO / Owner',
                            canEdit: stepReady && canTickOwner,
                            lockedHint:
                              stage === 'owner' && !stepReady
                                ? 'Save the leave first'
                                : needsManager && editing.mgrApproval?.decision !== 'Approved'
                                  ? 'After the direct manager'
                                  : needsHr && editing.hrApproval?.decision !== 'Approved'
                                    ? 'After HR'
                                    : !isOwner
                                      ? 'Only the owner can approve this step'
                                      : undefined,
                          },
                        ] as const
                      ).map(({ key, label, canEdit, lockedHint }) => {
                        const ap = editing[key];
                        const approved = ap?.decision === 'Approved';
                        const rejected = ap?.decision === 'Rejected';
                        return (
                          <div key={key} className="leave-approval-box">
                            <strong>{label}</strong>
                            <div className="leave-approval-checks">
                              <button
                                type="button"
                                className={`leave-tick ${approved ? 'on ok' : ''}`}
                                disabled={!canEdit}
                                onClick={() =>
                                  setApproval(key, approved ? undefined : 'Approved')
                                }
                              >
                                {approved ? '☑' : '☐'} Approved
                              </button>
                              <button
                                type="button"
                                className={`leave-tick ${rejected ? 'on no' : ''}`}
                                disabled={!canEdit}
                                onClick={() =>
                                  setApproval(key, rejected ? undefined : 'Rejected')
                                }
                              >
                                {rejected ? '☑' : '☐'} Rejected
                              </button>
                            </div>
                            <div className="muted">
                              Name{' '}
                              {ap?.name ||
                                (key === 'mgrApproval'
                                  ? managerEmp?.name
                                  : key === 'hrApproval'
                                    ? hrEmp?.name
                                    : personName(
                                        users.find((u) => u.role === 'owner')?.displayName,
                                        users.find((u) => u.role === 'owner')?.email,
                                      )) ||
                                (canEdit ? '— tap to decide —' : '________')}
                            </div>
                            <div className="muted">Signature ________</div>
                            <div className="muted">Date {ap?.at || '____'}</div>
                            {lockedHint && !ap?.decision && (
                              <div className="muted">{lockedHint}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <p className="leave-doc-foot">
                    {editing.ref} · Fill details above, then Download PDF for signing. Valid only when
                    signed by the employee and approved by all parties.
                  </p>
                </div>
              );
            })()}
          </div>
        )}
      </SideSheet>

      {cancelTarget &&
        createPortal(
        <div className="dialog" role="dialog" aria-modal="true" onClick={() => setCancelTarget(null)}>
          <div className="dialog-card stack" onClick={(e) => e.stopPropagation()}>
            <h3>Cancel this leave?</h3>
            <p className="muted" style={{ margin: 0 }}>
              {cancelTarget.ref} · {cancelTarget.empName} · {cancelTarget.type}
              <br />
              {cancelTarget.start} to {cancelTarget.end} ({cancelTarget.days} days) · {cancelTarget.status}
            </p>
            <label>
              Who requested the cancellation
              <input value={cancelWho} onChange={(e) => setCancelWho(e.target.value)} />
            </label>
            <label>
              Reason
              <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </label>
            {cancelErr ? <p className="err">{cancelErr}</p> : null}
            <div className="row">
              <button type="button" className="btn" onClick={() => setCancelTarget(null)}>
                Keep leave
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={!cancelWho.trim() || !cancelReason.trim()}
                onClick={() => void confirmCancel()}
              >
                Cancel leave
              </button>
            </div>
          </div>
        </div>,
        document.body,
        )}

      <ConfirmDialog
        open={confirmDel}
        title="Delete leave?"
        body="Owner-only permanent delete."
        danger
        onCancel={() => setConfirmDel(false)}
        onConfirm={() => {
          if (editing && user) {
            void deleteLeave(editing, user.uid).then(() => {
              setConfirmDel(false);
              setEditing(null);
            });
          }
        }}
      />
    </div>
  );
}
