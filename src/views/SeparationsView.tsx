import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { LeaveApproval, LeaveDecision, Separation, SeparationStatus } from '../types';
import {
  applyExitToEmployee,
  makeSeparationRef,
  separationApprovalStage,
  separationNeedsManager,
  separationStageLabel,
  statusFromSeparationChain,
} from '../lib/separation';
import {
  deleteSeparation,
  saveEmployee,
  saveSeparation,
  updateStaffResignation,
} from '../lib/firestore';
import { todayISO, nowISO } from '../lib/dates';
import { downloadSeparationPdf } from '../lib/pdfSeparation';
import { uploadTerminationPdf } from '../lib/photoUpload';
import { EmployeePicker } from '../components/EmployeePicker';

const blankResignation = (empCode = '', empName = ''): Separation => ({
  ref: makeSeparationRef('Resignation'),
  kind: 'Resignation',
  emp: empCode,
  empName,
  status: 'Requested',
  lastDay: todayISO(),
  noticeDays: 30,
  createdAt: nowISO(),
});

const blankTermination = (empCode = '', empName = ''): Separation => ({
  ref: makeSeparationRef('Termination'),
  kind: 'Termination',
  emp: empCode,
  empName,
  status: 'Approved',
  lastDay: todayISO(),
  createdAt: nowISO(),
});

type ApprovalKey = 'mgrApproval' | 'hrApproval' | 'gmApproval';

async function sendTerminationEmail(payload: {
  to: string;
  empName: string;
  empCode?: string;
  company?: string;
  title?: string;
  lastDay: string;
  reason?: string;
  ref?: string;
  sentBy?: string;
}): Promise<{ sent: boolean; error?: string; gmail?: string; mailto?: string }> {
  const r = await fetch('/api/termination-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await r.json()) as {
    ok?: boolean;
    sent?: boolean;
    error?: string;
    gmail?: string;
    mailto?: string;
  };
  if (!r.ok || data.ok === false) {
    return { sent: false, error: data.error || 'Could not send email', gmail: data.gmail, mailto: data.mailto };
  }
  return {
    sent: !!data.sent,
    error: data.sent ? undefined : data.error,
    gmail: data.gmail,
    mailto: data.mailto,
  };
}

export function SeparationsView() {
  const { user, profile, isOwner, canEditHr } = useAuth();
  const { employees, separations, resignReqs, refreshResignReqs } = useData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<Separation | null>(null);
  const [prev, setPrev] = useState<Separation | null>(null);
  const [mode, setMode] = useState<'review' | 'terminate'>('review');
  const [err, setErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [createForm, setCreateForm] = useState(blankTermination());
  const [createEmail, setCreateEmail] = useState('');
  const [sendEmailOnCreate, setSendEmailOnCreate] = useState(true);
  const [createBusy, setCreateBusy] = useState(false);
  const [createMsg, setCreateMsg] = useState<string | null>(null);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [mailLinks, setMailLinks] = useState<{ gmail?: string; mailto?: string } | null>(null);
  const [createPdf, setCreatePdf] = useState<File | null>(null);
  const [sheetEmail, setSheetEmail] = useState('');
  const [sheetSendEmail, setSheetSendEmail] = useState(true);

  const pendingInbox = resignReqs.filter((s) => s.req.status === 'Submitted');
  const createEmp = employees.find((e) => e.code === createForm.emp);

  const rows = useMemo(() => {
    const qq = q.toLowerCase();
    return separations
      .filter((s) => !status || s.status === status)
      .filter((s) => {
        if (!qq) return true;
        return [s.empName, s.ref, s.kind, s.reason].join(' ').toLowerCase().includes(qq);
      })
      .sort((a, b) => ((a.lastDay || '') < (b.lastDay || '') ? 1 : -1));
  }, [separations, q, status]);

  const openTerminate = () => {
    setMode('terminate');
    const row = blankTermination();
    setEditing(row);
    setPrev(null);
    setErr(null);
    setSheetEmail('');
    setSheetSendEmail(true);
  };

  const canTerminate = isOwner || canEditHr;

  const submitCreateTermination = async () => {
    if (!user || !canTerminate) return;
    if (!createForm.emp || !createForm.lastDay) {
      setCreateErr('Employee and last working day are required');
      return;
    }
    const reasonParts = [createForm.reason, ...(createForm.extraReasons || [])]
      .map((s) => (s || '').trim())
      .filter(Boolean);
    if (!reasonParts.length) {
      setCreateErr('Add at least one termination reason');
      return;
    }
    if (createPdf && createPdf.size > 8 * 1024 * 1024) {
      setCreateErr('PDF must be under 8 MB');
      return;
    }
    const empRow = employees.find((e) => e.code === createForm.emp);
    if (!empRow) {
      setCreateErr('Choose a current employee');
      return;
    }
    const personal = createEmail.trim().toLowerCase();
    if (sendEmailOnCreate) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal)) {
        setCreateErr('Enter a valid personal email to send the termination notice');
        return;
      }
    }

    setCreateBusy(true);
    setCreateErr(null);
    setCreateMsg(null);
    setMailLinks(null);
    try {
      const name = profile?.displayName || profile?.email || user.email || 'HR';
      const stamp: LeaveApproval = {
        decision: 'Approved',
        name,
        at: todayISO(),
        by: user.uid,
      };
      let docURL: string | undefined;
      let docName: string | undefined;
      if (createPdf) {
        docURL = await uploadTerminationPdf({
          uid: user.uid,
          ref: createForm.ref,
          file: createPdf,
        });
        docName = createPdf.name;
      }
      const sep: Separation = {
        ...createForm,
        reason: reasonParts[0],
        extraReasons: reasonParts.slice(1),
        docURL,
        docName,
        empName: empRow.name,
        status: 'Approved',
        mgrApproval: stamp,
        hrApproval: stamp,
        gmApproval: stamp,
        decidedAt: nowISO(),
        decidedBy: user.uid,
        createdAt: createForm.createdAt || nowISO(),
        createdBy: user.uid,
        contact: createForm.contact || empRow.mob_p || empRow.mob_c,
      };
      await saveSeparation(sep, user.uid, null);
      await applyExitIfNeeded(sep);

      let msg = 'Termination saved.';
      let links: { gmail?: string; mailto?: string } | null = null;
      if (sendEmailOnCreate && personal) {
        const mail = await sendTerminationEmail({
          to: personal,
          empName: empRow.name,
          empCode: empRow.code,
          company: empRow.work || empRow.spons,
          title: empRow.title,
          lastDay: sep.lastDay,
          reason: [sep.reason, ...(sep.extraReasons || [])].filter(Boolean).join('\n'),
          ref: sep.ref,
          sentBy: name,
        });
        if (mail.sent) {
          msg = `Termination saved. Notice sent to ${personal}.`;
        } else {
          msg = `Termination saved. Email not sent automatically${mail.error ? `: ${mail.error}` : ''}.`;
          links = { gmail: mail.gmail, mailto: mail.mailto };
        }
      }

      setCreateForm(blankTermination());
      setCreatePdf(null);
      setCreateEmail('');
      setSendEmailOnCreate(true);
      setCreateMsg(msg);
      setMailLinks(links);
    } catch (e) {
      setCreateErr(e instanceof Error ? e.message : 'Could not save termination');
    } finally {
      setCreateBusy(false);
    }
  };

  const openReview = (s: Separation, p: Separation | null = null) => {
    setMode('review');
    setEditing(s);
    setPrev(p);
    setErr(null);
    const emp = employees.find((e) => e.code === s.emp);
    setSheetEmail(emp?.mail_p || emp?.mail_c || '');
    setSheetSendEmail(s.kind === 'Termination');
  };

  const sepEmp = editing ? employees.find((e) => e.code === editing.emp) : undefined;
  const myEmp = employees.find((e) => e.uid && user && e.uid === user.uid);
  const needsManager =
    editing?.kind === 'Resignation' ? separationNeedsManager(sepEmp, false) : false;
  const stage = editing
    ? separationApprovalStage(editing, { needsManager })
    : 'manager';

  const isAssignedManager = !!(sepEmp?.managerCode && myEmp?.code === sepEmp.managerCode);
  const isAssignedHr = !!(sepEmp?.hrCode && myEmp?.code === sepEmp.hrCode);

  const canTickManager = (() => {
    if (!user || !editing || editing.kind !== 'Resignation') return false;
    if (isOwner) return true;
    if (!sepEmp?.managerCode) return false;
    return isAssignedManager;
  })();

  const canActAsHr = isOwner || canEditHr || isAssignedHr;
  const canTickHr =
    editing?.kind === 'Resignation' &&
    canActAsHr &&
    (!needsManager || editing?.mgrApproval?.decision === 'Approved');
  const canTickOwner =
    isOwner &&
    editing?.kind === 'Resignation' &&
    editing?.hrApproval?.decision === 'Approved' &&
    (!needsManager || editing?.mgrApproval?.decision === 'Approved');

  const setApproval = (key: ApprovalKey, decision: LeaveDecision | undefined) => {
    if (!editing || !user || editing.kind !== 'Resignation') return;
    if (decision === 'Approved') {
      if (key === 'hrApproval' && needsManager && editing.mgrApproval?.decision !== 'Approved') {
        setErr('Manager must approve before HR');
        return;
      }
      if (key === 'gmApproval') {
        if (needsManager && editing.mgrApproval?.decision !== 'Approved') {
          setErr('Manager must approve before CFO / Owner');
          return;
        }
        if (editing.hrApproval?.decision !== 'Approved') {
          setErr('HR must approve before CFO / Owner');
          return;
        }
      }
    }
    if (key === 'mgrApproval' && !canTickManager) {
      setErr('Only the assigned manager (or Owner) can decide at this step');
      return;
    }
    if (key === 'hrApproval' && !canActAsHr) {
      setErr('Only HR / Owner can decide at this step');
      return;
    }
    if (key === 'gmApproval' && !isOwner) {
      setErr('Only the Owner / CFO can decide at this step');
      return;
    }
    setErr(null);
    const name = profile?.displayName || profile?.email || user.email || 'Approver';
    const nextApproval: LeaveApproval | undefined = decision
      ? { decision, name, at: todayISO(), by: user.uid }
      : undefined;
    const next: Separation = { ...editing, [key]: nextApproval };
    next.status = statusFromSeparationChain(next, { needsManager });
    if (next.status === 'Approved' || next.status === 'Rejected') {
      next.decidedAt = nowISO();
      next.decidedBy = user.uid;
    }
    setEditing(next);
  };

  const applyExitIfNeeded = async (sep: Separation) => {
    if (sep.status !== 'Approved' || !user) return;
    const emp = employees.find((e) => e.code === sep.emp);
    if (!emp) return;
    if (emp.cat === 'Left' && emp.leave === sep.lastDay) return;
    const updated = applyExitToEmployee(emp, sep);
    await saveEmployee(updated, user.uid, emp);
  };

  const persist = async (statusOverride?: SeparationStatus) => {
    if (!editing || !user) return;
    let s: Separation = { ...editing };

    if (!s.emp || !s.lastDay) {
      setErr('Employee and last working day are required');
      return;
    }
    if (!s.reason?.trim()) {
      setErr(s.kind === 'Termination' ? 'Termination reason is required' : 'Resignation reason is required');
      return;
    }

    const empRow = employees.find((e) => e.code === s.emp);
    if (empRow) s.empName = empRow.name;
    if (s.cover) {
      const c = employees.find((e) => e.code === s.cover);
      s.coverName = c?.name;
    }

    if (s.kind === 'Termination') {
      if (!canTerminate) {
        setErr('HR or Owner can terminate employment');
        return;
      }
      const name = profile?.displayName || profile?.email || user.email || 'HR';
      const stamp: LeaveApproval = {
        decision: 'Approved',
        name,
        at: todayISO(),
        by: user.uid,
      };
      s = {
        ...s,
        status: 'Approved',
        mgrApproval: stamp,
        hrApproval: stamp,
        gmApproval: stamp,
        decidedAt: nowISO(),
        decidedBy: user.uid,
      };
    } else {
      const chainOpts = { needsManager: separationNeedsManager(empRow, false) };
      if (statusOverride === 'Cancelled') {
        s = { ...s, status: 'Cancelled', decidedAt: nowISO(), decidedBy: user.uid };
      } else if (statusOverride === 'Approved' || statusOverride === 'Rejected') {
        const name = profile?.displayName || profile?.email || user.email || 'Approver';
        const stamp: LeaveApproval = {
          decision: statusOverride === 'Rejected' ? 'Rejected' : 'Approved',
          name,
          at: todayISO(),
          by: user.uid,
        };
        const currentStage = separationApprovalStage(s, chainOpts);
        if (statusOverride === 'Rejected') {
          if (currentStage === 'manager' && canTickManager) s.mgrApproval = stamp;
          else if (currentStage === 'hr' && canTickHr) s.hrApproval = stamp;
          else if (currentStage === 'owner' && canTickOwner) s.gmApproval = stamp;
          else if (isOwner) s.gmApproval = stamp;
          else {
            setErr('You cannot reject at the current approval step');
            return;
          }
        } else {
          if (currentStage === 'manager') {
            if (!canTickManager) {
              setErr('Waiting for the direct manager to approve first');
              return;
            }
            s.mgrApproval = stamp;
          } else if (currentStage === 'hr') {
            if (!canTickHr) {
              setErr('Waiting for HR to approve');
              return;
            }
            s.hrApproval = stamp;
          } else if (currentStage === 'owner') {
            if (!canTickOwner) {
              setErr('Waiting for CFO / Owner to approve');
              return;
            }
            s.gmApproval = stamp;
          }
        }
        s.status = statusFromSeparationChain(s, chainOpts);
        s.decidedAt = nowISO();
        s.decidedBy = user.uid;
      } else {
        s.status = statusFromSeparationChain(s, chainOpts);
      }
    }

    if (!s.createdAt) s.createdAt = nowISO();
    if (!s.createdBy) s.createdBy = user.uid;

    if (s.kind === 'Termination' && sheetSendEmail) {
      const personal = sheetEmail.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal)) {
        setErr('Enter a valid personal email to send the termination notice');
        return;
      }
    }

    setErr(null);
    await saveSeparation(s, user.uid, prev);
    await applyExitIfNeeded(s);

    if (s.kind === 'Termination' && sheetSendEmail) {
      const empRow = employees.find((e) => e.code === s.emp);
      const personal = sheetEmail.trim().toLowerCase();
      const mail = await sendTerminationEmail({
        to: personal,
        empName: s.empName || empRow?.name || '',
        empCode: empRow?.code,
        company: empRow?.work || empRow?.spons,
        title: empRow?.title,
        lastDay: s.lastDay,
        reason: s.reason,
        ref: s.ref,
        sentBy: profile?.displayName || profile?.email || user.email || 'Owner',
      });
      if (!mail.sent) {
        setCreateMsg(
          `Termination saved. Email not sent automatically${mail.error ? `: ${mail.error}` : ''}.`,
        );
        setMailLinks({ gmail: mail.gmail, mailto: mail.mailto });
      } else {
        setCreateMsg(`Termination saved. Notice sent to ${personal}.`);
      }
    }

    if (s.fromReq) {
      const [uid, reqId] = s.fromReq.replace('portal/', '').split('/sep/');
      if (uid && reqId) {
        await updateStaffResignation(uid, reqId, {
          status:
            s.status === 'Approved' ? 'Approved' : s.status === 'Rejected' ? 'Rejected' : 'In review',
          sepRef: s.ref,
          decidedAt: nowISO(),
        });
        await refreshResignReqs();
      }
    }
    setEditing(null);
  };

  const tickBox = (
    key: ApprovalKey,
    label: string,
    canTick: boolean,
    approval?: LeaveApproval,
  ) => (
    <div className="leave-approval-box">
      <strong>{label}</strong>
      <div className="leave-approval-checks">
        <button
          type="button"
          className={`leave-tick ${approval?.decision === 'Approved' ? 'on' : ''}`}
          disabled={!canTick && approval?.decision !== 'Approved'}
          onClick={() =>
            setApproval(key, approval?.decision === 'Approved' ? undefined : 'Approved')
          }
        >
          {approval?.decision === 'Approved' ? '☑' : '☐'} Approved
        </button>
        <button
          type="button"
          className={`leave-tick ${approval?.decision === 'Rejected' ? 'on reject' : ''}`}
          disabled={!canTick && approval?.decision !== 'Rejected'}
          onClick={() =>
            setApproval(key, approval?.decision === 'Rejected' ? undefined : 'Rejected')
          }
        >
          {approval?.decision === 'Rejected' ? '☑' : '☐'} Rejected
        </button>
      </div>
      <div className="muted">{approval?.name || 'Name —'}</div>
      <div className="muted">{approval?.at || 'Date —'}</div>
    </div>
  );

  useEffect(() => {
    void refreshResignReqs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <h1 className="display" style={{ fontSize: '1.8rem', margin: 0 }}>
            Resignations &amp; terminations
          </h1>
          <p className="muted" style={{ margin: '0.35rem 0 0' }}>
            Create terminations below. Resignations follow Manager → HR → Owner. Delete stays Owner-only.
          </p>
        </div>
        {canTerminate && (
          <button type="button" className="btn" onClick={openTerminate}>
            Open full form
          </button>
        )}
      </div>

      {canTerminate && (
        <div className="panel stack" id="create-termination">
          <h3 style={{ margin: 0 }}>Create termination</h3>
          <p className="muted" style={{ margin: 0 }}>
            Marks the employee as Left / Terminated and can email the notice to their personal address.
          </p>
          {createErr ? (
            <div className="error-box" role="alert">
              {createErr}
            </div>
          ) : null}
          {createMsg ? (
            <div className="ok" role="status">
              {createMsg}
              {mailLinks?.gmail || mailLinks?.mailto ? (
                <span className="row" style={{ marginTop: '0.5rem', gap: '0.5rem' }}>
                  {mailLinks.gmail ? (
                    <a className="btn" href={mailLinks.gmail} target="_blank" rel="noreferrer">
                      Open in Gmail
                    </a>
                  ) : null}
                  {mailLinks.mailto ? (
                    <a className="btn" href={mailLinks.mailto}>
                      Open mail app
                    </a>
                  ) : null}
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="form-grid">
            <label>
              Employee
              <select
                value={createForm.emp}
                disabled={createBusy}
                onChange={(e) => {
                  const emp = employees.find((x) => x.code === e.target.value);
                  setCreateForm({
                    ...createForm,
                    emp: e.target.value,
                    empName: emp?.name || '',
                    contact: emp?.mob_p || emp?.mob_c || createForm.contact,
                  });
                  setCreateEmail(emp?.mail_p || '');
                }}
              >
                <option value="">Select…</option>
                {employees
                  .filter((e) => !e.archived && e.cat !== 'Left')
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((e) => (
                    <option key={e.code} value={e.code}>
                      {e.name} ({e.code})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Last working day
              <input
                type="date"
                value={createForm.lastDay}
                disabled={createBusy}
                onChange={(e) => setCreateForm({ ...createForm, lastDay: e.target.value })}
              />
            </label>
            <label>
              Personal email
              <input
                type="email"
                value={createEmail}
                disabled={createBusy}
                placeholder={createEmp ? 'Personal email for notice' : 'Select employee first'}
                onChange={(e) => setCreateEmail(e.target.value)}
              />
            </label>
            <label>
              Contact number
              <input
                value={createForm.contact || ''}
                disabled={createBusy}
                onChange={(e) => setCreateForm({ ...createForm, contact: e.target.value })}
              />
            </label>
          </div>
          {createEmp ? (
            <p className="muted" style={{ margin: 0 }}>
              {createEmp.title || '—'} · {createEmp.work || createEmp.spons || '—'}
              {createEmp.mail_p ? ` · record personal: ${createEmp.mail_p}` : ' · no personal email on file'}
            </p>
          ) : null}
          <label>
            Reason (required)
            <textarea
              value={createForm.reason || ''}
              disabled={createBusy}
              rows={3}
              onChange={(e) => setCreateForm({ ...createForm, reason: e.target.value })}
            />
          </label>
          {(createForm.extraReasons || []).map((reason, i) => (
            <label key={i}>
              Reason {i + 2}
              <textarea
                value={reason}
                disabled={createBusy}
                rows={2}
                onChange={(e) => {
                  const extraReasons = [...(createForm.extraReasons || [])];
                  extraReasons[i] = e.target.value;
                  setCreateForm({ ...createForm, extraReasons });
                }}
              />
              <button
                type="button"
                className="btn"
                disabled={createBusy}
                onClick={() => {
                  const extraReasons = (createForm.extraReasons || []).filter((_, n) => n !== i);
                  setCreateForm({ ...createForm, extraReasons });
                }}
              >
                Remove reason
              </button>
            </label>
          ))}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              disabled={createBusy}
              onClick={() =>
                setCreateForm({
                  ...createForm,
                  extraReasons: [...(createForm.extraReasons || []), ''],
                })
              }
            >
              Add another reason
            </button>
            <label className="btn" style={{ cursor: 'pointer' }}>
              {createPdf ? createPdf.name : 'Upload PDF'}
              <input
                type="file"
                accept="application/pdf,.pdf"
                hidden
                disabled={createBusy}
                onChange={(e) => setCreatePdf(e.target.files?.[0] || null)}
              />
            </label>
            {createPdf ? (
              <button type="button" className="btn" disabled={createBusy} onClick={() => setCreatePdf(null)}>
                Remove PDF
              </button>
            ) : null}
          </div>
          <label className="remember-row">
            <input
              type="checkbox"
              checked={sendEmailOnCreate}
              disabled={createBusy}
              onChange={(e) => setSendEmailOnCreate(e.target.checked)}
            />
            <span>Send termination notice to personal email</span>
          </label>
          <div className="row">
            <button
              type="button"
              className="btn danger"
              disabled={createBusy}
              onClick={() => void submitCreateTermination()}
            >
              {createBusy ? 'Saving…' : 'Confirm termination'}
            </button>
          </div>
        </div>
      )}

      {pendingInbox.length > 0 && (
        <div className="panel stack">
          <h3>Resignation requests from staff ({pendingInbox.length})</h3>
          {pendingInbox.map((s) => (
            <div key={s.req.id} className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong>{s.empName}</strong> · last day {s.req.lastDay}
                {s.req.noticeDays != null ? ` · ${s.req.noticeDays}d notice` : ''}
                <div className="muted">{s.req.reason}</div>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    const emp = employees.find((e) => e.uid === s.uid || e.code === s.empId);
                    const row = blankResignation(emp?.code || s.empId || '', emp?.name || s.empName);
                    row.lastDay = s.req.lastDay;
                    row.noticeDays = s.req.noticeDays;
                    row.reason = s.req.reason;
                    row.handover = s.req.handover;
                    row.contact = s.req.contact;
                    row.coverName = s.req.cover;
                    row.fromReq = `portal/${s.uid}/sep/${s.req.id}`;
                    openReview(row, null);
                  }}
                >
                  Review
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    void updateStaffResignation(s.uid, s.req.id!, {
                      status: 'Rejected',
                      decidedAt: nowISO(),
                      hrNote: 'Rejected without opening form',
                    }).then(() => refreshResignReqs());
                  }}
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="row">
        <input
          placeholder="Search name, ref, reason…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1 }}
        />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="Requested">Requested</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Kind</th>
              <th>Employee</th>
              <th>Last day</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No resignations or terminations yet
                </td>
              </tr>
            )}
            {rows.map((s) => (
              <tr key={s.ref}>
                <td>{s.ref}</td>
                <td>{s.kind}</td>
                <td>{s.empName}</td>
                <td>{s.lastDay}</td>
                <td>
                  <span className="pill pill-grey">{s.status}</span>
                </td>
                <td>
                  <button type="button" className="btn" onClick={() => openReview(s, s)}>
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <SideSheet
          open={!!editing}
          wide
          title={
            mode === 'terminate' || editing.kind === 'Termination'
              ? 'Terminate employment'
              : 'Resignation request'
          }
          onClose={() => setEditing(null)}
          footer={
            <div className="row leave-form-actions" style={{ justifyContent: 'space-between' }}>
              <div className="row">
                {prev && isOwner && (
                  <button type="button" className="btn danger" onClick={() => setConfirmDel(true)}>
                    Delete
                  </button>
                )}
                {editing.kind === 'Resignation' && editing.status === 'Requested' && (
                  <button type="button" className="btn" onClick={() => void persist('Cancelled')}>
                    Cancel request
                  </button>
                )}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const emp = employees.find((e) => e.code === editing.emp);
                    if (!emp) {
                      setErr('Choose an employee first');
                      return;
                    }
                    downloadSeparationPdf(editing, emp);
                  }}
                >
                  Download PDF
                </button>
                {editing.kind === 'Resignation' && (
                  <>
                    <button type="button" className="btn" onClick={() => void persist()}>
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => void persist('Rejected')}
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => void persist('Approved')}
                    >
                      Approve step
                    </button>
                  </>
                )}
                {editing.kind === 'Termination' && canTerminate && (
                  <button type="button" className="btn danger" onClick={() => void persist()}>
                    Confirm termination
                  </button>
                )}
              </div>
            </div>
          }
        >
          <div className="stack leave-form-wrap">
            {err && (
              <div className="error-box" role="alert">
                {err}
              </div>
            )}

            <div className="leave-doc">
              <div className="leave-doc-accent" />
              <header className="leave-doc-head">
                <div>
                  <div className="leave-doc-company">
                    {(sepEmp?.work || sepEmp?.spons || 'Group of Companies').toUpperCase()}
                  </div>
                  <div className="leave-doc-sub">Human Resources Department</div>
                  <h2 className="leave-doc-title">
                    {editing.kind === 'Termination'
                      ? 'EMPLOYMENT TERMINATION FORM'
                      : 'RESIGNATION REQUEST FORM'}
                  </h2>
                </div>
                <div className="leave-doc-meta">
                  <div>
                    <span>Ref</span> {editing.ref}
                  </div>
                  <div>
                    <span>Status</span> {editing.status}
                  </div>
                </div>
              </header>

              <section className="leave-sec">
                <h3>1. Employee</h3>
                <label>
                  Employee
                  <select
                    value={editing.emp}
                    disabled={!!prev}
                    onChange={(e) => {
                      const emp = employees.find((x) => x.code === e.target.value);
                      setEditing({
                        ...editing,
                        emp: e.target.value,
                        empName: emp?.name || '',
                        contact: editing.contact || emp?.mob_p || emp?.mob_c || '',
                      });
                      if (editing.kind === 'Termination') {
                        setSheetEmail(emp?.mail_p || '');
                      }
                    }}
                  >
                    <option value="">Select…</option>
                    {employees
                      .filter((e) => !e.archived && e.cat !== 'Left')
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((e) => (
                        <option key={e.code} value={e.code}>
                          {e.name} ({e.code})
                        </option>
                      ))}
                  </select>
                </label>
                {sepEmp && (
                  <div className="leave-fields" style={{ marginTop: '0.75rem' }}>
                    <div>
                      <span>Title</span>
                      <strong>{sepEmp.title || '—'}</strong>
                    </div>
                    <div>
                      <span>Company</span>
                      <strong>{sepEmp.work || sepEmp.spons || '—'}</strong>
                    </div>
                    <div>
                      <span>Joined</span>
                      <strong>{sepEmp.hire || '—'}</strong>
                    </div>
                    <div>
                      <span>Status</span>
                      <strong>{sepEmp.cat}</strong>
                    </div>
                    <div>
                      <span>Personal email</span>
                      <strong>{sepEmp.mail_p || '—'}</strong>
                    </div>
                  </div>
                )}
              </section>

              <section className="leave-sec">
                <h3>2. {editing.kind} details</h3>
                <div className="form-grid">
                  <label>
                    Last working day
                    <input
                      type="date"
                      value={editing.lastDay}
                      onChange={(e) => setEditing({ ...editing, lastDay: e.target.value })}
                    />
                  </label>
                  {editing.kind === 'Resignation' && (
                    <label>
                      Notice period (days)
                      <input
                        type="number"
                        min={0}
                        value={editing.noticeDays ?? ''}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            noticeDays: e.target.value === '' ? undefined : Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  )}
                  <label>
                    Contact number
                    <input
                      value={editing.contact || ''}
                      onChange={(e) => setEditing({ ...editing, contact: e.target.value })}
                    />
                  </label>
                  <label>
                    Handover to
                    <EmployeePicker
                      employees={employees}
                      value={editing.cover || ''}
                      excludeCode={editing.emp}
                      onChange={(code, name) =>
                        setEditing({ ...editing, cover: code, coverName: name })
                      }
                    />
                  </label>
                </div>
                <label>
                  Reason {editing.kind === 'Termination' ? '(required)' : ''}
                  <textarea
                    value={editing.reason || ''}
                    onChange={(e) => setEditing({ ...editing, reason: e.target.value })}
                  />
                </label>
                <label>
                  Handover notes
                  <textarea
                    value={editing.handover || ''}
                    onChange={(e) => setEditing({ ...editing, handover: e.target.value })}
                  />
                </label>
              </section>

              {editing.kind === 'Resignation' && (
                <section className="leave-sec">
                  <h3>3. Approvals</h3>
                  <p className="muted">{separationStageLabel(stage)}</p>
                  <div className="leave-approvals">
                    {needsManager &&
                      tickBox('mgrApproval', 'Direct manager', canTickManager, editing.mgrApproval)}
                    {tickBox('hrApproval', 'Human Resources', !!canTickHr, editing.hrApproval)}
                    {tickBox('gmApproval', 'CFO / Owner', !!canTickOwner, editing.gmApproval)}
                  </div>
                  <p className="muted" style={{ marginTop: '0.65rem' }}>
                    When fully approved, the employee is marked Left with reason Resigned.
                  </p>
                </section>
              )}

              {editing.kind === 'Termination' && (
                <section className="leave-sec">
                  <h3>3. Personal email notice</h3>
                  <label>
                    Send to personal email
                    <input
                      type="email"
                      value={sheetEmail}
                      onChange={(e) => setSheetEmail(e.target.value)}
                      placeholder="name@example.com"
                    />
                  </label>
                  <label className="remember-row" style={{ marginTop: '0.75rem' }}>
                    <input
                      type="checkbox"
                      checked={sheetSendEmail}
                      onChange={(e) => setSheetSendEmail(e.target.checked)}
                    />
                    <span>Email termination notice to this address</span>
                  </label>
                  <p className="leave-decl" style={{ marginTop: '1rem' }}>
                    Confirming termination marks this employee as <strong>Left</strong> with reason{' '}
                    <strong>Terminated</strong> on the last working day above. This action is Owner-only
                    and does not wait for manager or HR approval.
                  </p>
                </section>
              )}
            </div>
          </div>
        </SideSheet>
      )}

      <ConfirmDialog
        open={confirmDel}
        title="Delete this record?"
        body="This removes the resignation/termination document. The employee status is not automatically restored."
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDel(false)}
        onConfirm={() => {
          if (!editing || !user || !isOwner) return;
          void deleteSeparation(editing, user.uid).then(() => {
            setConfirmDel(false);
            setEditing(null);
          });
        }}
      />
    </div>
  );
}
