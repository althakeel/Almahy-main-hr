import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { Leave, LeaveStatus } from '../types';
import { LEAVE_TYPES } from '../types';
import {
  balanceForLeave,
  computeDays,
  findOverlap,
  makeLeaveRef,
  returnToWorkDate,
} from '../lib/leave';
import { deleteLeave, saveLeave, updateStaffRequest } from '../lib/firestore';
import { todayISO, nowISO } from '../lib/dates';
import { downloadLeavePdf } from '../lib/pdfLeave';

const blank = (empCode = '', empName = ''): Leave => ({
  ref: makeLeaveRef(),
  emp: empCode,
  empName,
  type: 'Annual Leave',
  status: 'Requested',
  start: todayISO(),
  end: todayISO(),
  days: 1,
  countMode: 'Working days (Sun–Thu)',
  createdAt: nowISO(),
});

export function LeavesView({ presetEmp }: { presetEmp?: string | null }) {
  const { user, isOwner } = useAuth();
  const { employees, leaves, config, staffReqs, refreshStaffReqs } = useData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [year, setYear] = useState(String(todayISO().slice(0, 4)));
  const [editing, setEditing] = useState<Leave | null>(null);
  const [prev, setPrev] = useState<Leave | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => {
    if (presetEmp) {
      const emp = employees.find((e) => e.code === presetEmp);
      if (emp) {
        const l = blank(emp.code, emp.name);
        l.countMode = config.leaveCount;
        const c = computeDays(l.start, l.end, config.leaveCount);
        l.days = c.days;
        setEditing(l);
        setPrev(null);
      }
    }
  }, [presetEmp, employees, config.leaveCount]);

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
    return leaves
      .filter((l) => !status || l.status === status)
      .filter((l) => !year || l.start?.startsWith(year))
      .filter((l) => {
        if (!qq) return true;
        return [l.empName, l.cover, l.coverName, l.ref].join(' ').toLowerCase().includes(qq);
      })
      .sort((a, b) => (a.start < b.start ? 1 : -1));
  }, [leaves, q, status, year]);

  const recalc = (l: Leave): Leave => {
    const mode = (l.countMode as typeof config.leaveCount) || config.leaveCount;
    const c = computeDays(l.start, l.end, mode);
    return { ...l, days: c.days, countMode: mode };
  };

  const validate = (l: Leave): string | null => {
    if (!l.emp || !l.start || !l.end) return 'Employee, first day and last day required';
    if (l.end < l.start) return 'Last day must be ≥ first day';
    const c = computeDays(l.start, l.end, (l.countMode as typeof config.leaveCount) || config.leaveCount);
    if (c.error) return c.error;
    if (l.cover && l.cover === l.emp) return 'Covering employee cannot be the same person';
    const clash = findOverlap(l.emp, l.start, l.end, leaves, l.ref);
    if (clash) return `Overlaps ${clash.ref} (${clash.start}–${clash.end})`;
    if (l.returned && l.returned < l.start) return 'Actual return date must be ≥ start';
    return null;
  };

  const persist = async (statusOverride?: LeaveStatus) => {
    if (!editing || !user) return;
    let l = recalc(editing);
    if (statusOverride) {
      l = {
        ...l,
        status: statusOverride,
        decidedAt: nowISO(),
        decidedBy: user.uid,
      };
    }
    const v = validate(l);
    if (v) {
      setErr(v);
      return;
    }
    setErr(null);
    const coverOnLeave = l.cover
      ? leaves.find(
          (x) =>
            x.emp === l.cover &&
            x.status === 'Approved' &&
            x.start <= l.end &&
            x.end >= l.start &&
            x.ref !== l.ref,
        )
      : null;
    setWarn(coverOnLeave ? `Cover person is on leave (${coverOnLeave.ref})` : null);

    const emp = employees.find((e) => e.code === l.emp);
    if (emp) l.empName = emp.name;
    if (l.cover) {
      const c = employees.find((e) => e.code === l.cover);
      l.coverName = c?.name;
    }
    if (!l.createdAt) l.createdAt = nowISO();
    if (!l.createdBy) l.createdBy = user.uid;

    await saveLeave(l, user.uid, prev);
    if (l.fromReq) {
      const [uid, reqId] = l.fromReq.replace('portal/', '').split('/req/');
      if (uid && reqId) {
        await updateStaffRequest(uid, reqId, {
          status: l.status === 'Approved' ? 'Approved' : l.status === 'Rejected' ? 'Rejected' : 'In review',
          leaveRef: l.ref,
          decidedAt: nowISO(),
        });
        await refreshStaffReqs();
      }
    }
    setEditing(null);
  };

  const bal = editing
    ? (() => {
        const emp = employees.find((e) => e.code === editing.emp);
        if (!emp) return null;
        return balanceForLeave(emp, editing, leaves, config.leaveEnt);
      })()
    : null;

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
                  <td>{returnToWorkDate(l.end, (l.countMode as typeof config.leaveCount) || config.leaveCount)}</td>
                  <td className={!l.cover ? 'warn' : ''}>{l.coverName || l.cover || 'No cover'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {staffReqs.filter((s) => s.req.status === 'Submitted').length > 0 && (
        <div className="panel stack">
          <h3>Requests from staff ({staffReqs.filter((s) => s.req.status === 'Submitted').length})</h3>
          {staffReqs
            .filter((s) => s.req.status === 'Submitted')
            .map((s) => (
              <div key={s.req.id} className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>{s.empName}</strong> · {s.req.type} · {s.req.start}–{s.req.end} ({s.req.days}d)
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
                      l.coverName = s.req.cover;
                      l.fromReq = `portal/${s.uid}/req/${s.req.id}`;
                      l.countMode = config.leaveCount;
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
                      void updateStaffRequest(s.uid, s.req.id!, {
                        status: 'Rejected',
                        decidedAt: nowISO(),
                      }).then(refreshStaffReqs);
                    }}
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      <div className="toolbar">
        <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 220 }} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['Requested', 'Approved', 'Rejected', 'Cancelled'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input style={{ maxWidth: 100 }} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year" />
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            const l = blank();
            l.countMode = config.leaveCount;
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
                <td>{l.start}</td>
                <td>{l.end}</td>
                <td>{l.days}</td>
                <td>{l.coverName || l.cover}</td>
                <td>
                  <span className="pill pill-grey">{l.status}</span>
                  {l.returned && <span className="pill pill-green" style={{ marginLeft: 4 }}>Back</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SideSheet open={!!editing} title={editing?.ref || 'Leave'} onClose={() => setEditing(null)}>
        {editing && (
          <div className="stack">
            {err && (
              <div className="error-box" role="alert">
                {err}
              </div>
            )}
            {warn && <p className="warn">{warn}</p>}
            <div className="form-grid">
              <label>
                Employee
                <select
                  value={editing.emp}
                  onChange={(e) => {
                    const emp = employees.find((x) => x.code === e.target.value);
                    setEditing(recalc({ ...editing, emp: e.target.value, empName: emp?.name || '' }));
                  }}
                >
                  <option value="">—</option>
                  {employees.filter((e) => !e.archived).map((e) => (
                    <option key={e.code} value={e.code}>
                      {e.code} · {e.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Type
                <select
                  value={editing.type}
                  onChange={(e) => setEditing({ ...editing, type: e.target.value })}
                >
                  {LEAVE_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                First day
                <input
                  type="date"
                  value={editing.start}
                  onChange={(e) => setEditing(recalc({ ...editing, start: e.target.value }))}
                />
              </label>
              <label>
                Last day
                <input
                  type="date"
                  value={editing.end}
                  onChange={(e) => setEditing(recalc({ ...editing, end: e.target.value }))}
                />
              </label>
              <label>
                Counting mode
                <select
                  value={editing.countMode}
                  onChange={(e) => setEditing(recalc({ ...editing, countMode: e.target.value }))}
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
                Cover
                <select
                  value={editing.cover || ''}
                  onChange={(e) => setEditing({ ...editing, cover: e.target.value })}
                >
                  <option value="">—</option>
                  {employees.filter((e) => !e.archived && e.code !== editing.emp).map((e) => (
                    <option key={e.code} value={e.code}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  value={editing.status}
                  onChange={(e) => setEditing({ ...editing, status: e.target.value as LeaveStatus })}
                >
                  {['Requested', 'Approved', 'Rejected', 'Cancelled'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Actual return
                <input
                  type="date"
                  value={editing.returned || ''}
                  onChange={(e) => setEditing({ ...editing, returned: e.target.value })}
                />
              </label>
            </div>
            <label>
              Reason
              <textarea value={editing.reason || ''} onChange={(e) => setEditing({ ...editing, reason: e.target.value })} />
            </label>
            <div className="form-grid">
              <label>
                Destination
                <input value={editing.dest || ''} onChange={(e) => setEditing({ ...editing, dest: e.target.value })} />
              </label>
              <label>
                Contact
                <input value={editing.contact || ''} onChange={(e) => setEditing({ ...editing, contact: e.target.value })} />
              </label>
            </div>
            <label>
              Handover
              <textarea value={editing.handover || ''} onChange={(e) => setEditing({ ...editing, handover: e.target.value })} />
            </label>

            <div className="grid-cards">
              <div className="stat-card">
                <div className="muted">Days</div>
                <div className="n">{editing.days}</div>
              </div>
              {bal && (
                <>
                  <div className="stat-card">
                    <div className="muted">Entitlement</div>
                    <div className="n">{bal.ent + bal.carry}</div>
                  </div>
                  <div className="stat-card">
                    <div className="muted">Taken before</div>
                    <div className="n">{bal.takenBefore}</div>
                  </div>
                  <div className="stat-card">
                    <div className="muted">Balance after</div>
                    <div className={`n ${bal.after < 0 ? 'warn' : ''}`}>{bal.after}</div>
                  </div>
                </>
              )}
            </div>
            {bal && bal.after < 0 && editing.type === 'Annual Leave' && (
              <p className="warn">
                This exceeds the balance by {Math.abs(bal.after)} days — consider splitting part as Unpaid Leave
              </p>
            )}
            <p className="muted">
              Back at work{' '}
              {returnToWorkDate(editing.end, (editing.countMode as typeof config.leaveCount) || config.leaveCount)}
            </p>

            <div className="row">
              <button type="button" className="btn primary" onClick={() => void persist()}>
                Save
              </button>
              <button type="button" className="btn" onClick={() => void persist('Approved')}>
                Approve
              </button>
              <button type="button" className="btn danger" onClick={() => void persist('Rejected')}>
                Reject
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const emp = employees.find((e) => e.code === editing.emp);
                  if (!emp || !bal) return;
                  downloadLeavePdf(
                    editing,
                    emp,
                    {
                      year: bal.year,
                      ent: bal.ent,
                      carry: bal.carry,
                      takenBefore: bal.takenBefore,
                      thisReq: editing.days,
                      after: bal.after,
                    },
                    editing.coverName,
                  );
                }}
              >
                Leave request form (PDF)
              </button>
              {isOwner && (
                <button type="button" className="btn danger" onClick={() => setConfirmDel(true)}>
                  Delete
                </button>
              )}
            </div>
          </div>
        )}
      </SideSheet>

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
