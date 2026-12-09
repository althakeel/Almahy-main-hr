import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  listenAttMonth,
  listenPortal,
  listenStaffRequests,
  punchAttendance,
  submitStaffRequest,
  touchPortalSeen,
  updateStaffRequest,
} from '../lib/firestore';
import type { AttMonth, LeaveType, PortalDoc, StaffRequest } from '../types';
import { LEAVE_TYPES } from '../types';
import { computeDays, findOverlap, returnToWorkDate } from '../lib/leave';
import { DEFAULT_CONFIG } from '../types';
import { effectivePunch, hoursWorked } from '../lib/attendance';
import { nowHM, nowISO, todayISO } from '../lib/dates';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { Leave } from '../types';

export function PortalView() {
  const { user, profile } = useAuth();
  const [portal, setPortal] = useState<PortalDoc>({});
  const [reqs, setReqs] = useState<StaffRequest[]>([]);
  const [att, setAtt] = useState<AttMonth>({ days: {} });
  const [type, setType] = useState<LeaveType>('Annual Leave');
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(todayISO());
  const [cover, setCover] = useState('');
  const [dest, setDest] = useState('');
  const [contact, setContact] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ownLeaves, setOwnLeaves] = useState<Leave[]>([]);

  const today = todayISO();
  const ym = today.slice(0, 7);
  const dd = today.slice(8, 10);
  const mode = (portal.sum?.countingMode as typeof DEFAULT_CONFIG.leaveCount) || DEFAULT_CONFIG.leaveCount;

  useEffect(() => {
    if (!user) return;
    void touchPortalSeen(user.uid);
    const u1 = listenPortal(user.uid, setPortal);
    const u2 = listenStaffRequests(user.uid, setReqs);
    const u3 = listenAttMonth(user.uid, ym, setAtt);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [user, ym]);

  useEffect(() => {
    if (!portal.sum?.emp) return;
    void getDocs(query(collection(db, 'leaves'), where('emp', '==', portal.sum.emp))).then((snap) => {
      setOwnLeaves(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Leave) })));
    });
  }, [portal.sum?.emp]);

  const daysInfo = useMemo(() => computeDays(start, end, mode), [start, end, mode]);
  const balAfter = useMemo(() => {
    const b = portal.sum?.balance;
    if (!b) return null;
    if (type !== 'Annual Leave') return b.left;
    return b.left - daysInfo.days;
  }, [portal.sum, type, daysInfo.days]);

  const day = att.days[dd];
  const punch = effectivePunch(day);

  const checkIn = async () => {
    if (!user || punch.inn) return;
    await punchAttendance(user.uid, ym, dd, 'in', nowHM(), nowISO());
  };
  const checkOut = async () => {
    if (!user || !punch.inn || punch.out) return;
    await punchAttendance(user.uid, ym, dd, 'out', nowHM(), nowISO());
  };

  const submit = async () => {
    setErr(null);
    setMsg(null);
    if (!user) return;
    if (end < start) {
      setErr('Last day must be ≥ first day');
      return;
    }
    if (start < today) {
      setErr('First day cannot be in the past');
      return;
    }
    if (daysInfo.error) {
      setErr(daysInfo.error);
      return;
    }
    if (type !== 'Annual Leave' && !reason.trim()) {
      setErr('Reason is required for this leave type');
      return;
    }
    const asLeaves: Leave[] = reqs
      .filter((r) => r.status === 'Submitted' || r.status === 'Approved')
      .map((r) => ({
        ref: r.id || 'tmp',
        emp: portal.sum?.emp || '',
        empName: portal.sum?.name || '',
        type: r.type,
        status: r.status === 'Approved' ? 'Approved' : 'Requested',
        start: r.start,
        end: r.end,
        days: r.days,
        countMode: mode,
      }));
    const clash = findOverlap(portal.sum?.emp || 'self', start, end, [...ownLeaves, ...asLeaves]);
    if (clash) {
      setErr(`Overlaps existing request/leave ${clash.ref}`);
      return;
    }
    await submitStaffRequest(user.uid, {
      type,
      start,
      end,
      days: daysInfo.days,
      cover,
      dest,
      contact,
      reason,
      status: 'Submitted',
    });
    setMsg('Your request was sent to HR.');
    setReason('');
  };

  const firstName = (portal.sum?.name || profile?.displayName || 'there').split(' ')[0];

  return (
    <div className="stack" style={{ maxWidth: 720, margin: '0 auto' }}>
      <div>
        <h1 className="display" style={{ fontSize: '2.4rem' }}>
          Hello, {firstName}
        </h1>
        {portal.sum?.emp ? (
          <p className="muted">
            {portal.sum.title} · {portal.sum.company} · {portal.sum.code}
          </p>
        ) : (
          <p className="muted">HR has not linked this login to your employee record yet. You can already request leave.</p>
        )}
      </div>

      <div className="panel stack">
        <h3>Today</h3>
        <div className="grid-cards">
          <div className="stat-card">
            <div className="muted">Arrived</div>
            <div className="n">{punch.inn || '—'}</div>
          </div>
          <div className="stat-card">
            <div className="muted">Left</div>
            <div className="n">{punch.out || '—'}</div>
          </div>
        </div>
        <div className="row">
          <button type="button" className="btn primary" disabled={!!punch.inn} onClick={() => void checkIn()}>
            Check in
          </button>
          <button type="button" className="btn" disabled={!punch.inn || !!punch.out} onClick={() => void checkOut()}>
            Check out
          </button>
        </div>
      </div>

      <div className="grid-cards">
        <div className="stat-card">
          <div className="muted">Days left</div>
          <div className={`n ${(portal.sum?.balance?.left ?? 0) < 0 ? 'warn' : ''}`}>
            {portal.sum?.balance?.left ?? '—'}
          </div>
        </div>
        <div className="stat-card">
          <div className="muted">Entitlement {portal.sum?.balance?.year}</div>
          <div className="n">
            {(portal.sum?.balance?.ent ?? 0) + (portal.sum?.balance?.carry ?? 0)}
          </div>
        </div>
        <div className="stat-card">
          <div className="muted">Taken</div>
          <div className="n">{portal.sum?.balance?.taken ?? '—'}</div>
        </div>
        <div className="stat-card">
          <div className="muted">Pending</div>
          <div className="n">{portal.sum?.balance?.pend ?? '—'}</div>
        </div>
      </div>

      <div className="panel stack">
        <h3>Request leave</h3>
        {err && (
          <div className="error-box" role="alert">
            {err}
          </div>
        )}
        {msg && <p>{msg}</p>}
        <div className="form-grid">
          <label>
            Type
            <select value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
              {LEAVE_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            First day
            <input type="date" min={today} value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            Last day
            <input type="date" min={today} value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
          <label>
            Suggested cover
            <input value={cover} onChange={(e) => setCover(e.target.value)} />
          </label>
          <label>
            Destination
            <input value={dest} onChange={(e) => setDest(e.target.value)} />
          </label>
          <label>
            Contact during leave
            <input value={contact} onChange={(e) => setContact(e.target.value)} />
          </label>
        </div>
        <label>
          Reason {type === 'Annual Leave' ? '(optional)' : '(required)'}
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <p className="muted">
          {daysInfo.days} days · back at work {returnToWorkDate(end, mode)}
          {balAfter != null ? ` · balance after ${balAfter}` : ''}
        </p>
        <button type="button" className="btn primary" onClick={() => void submit()}>
          Submit request
        </button>
      </div>

      <div className="panel stack">
        <h3>My requests</h3>
        {reqs.length === 0 && <p className="muted">No requests yet</p>}
        {reqs
          .slice()
          .sort((a, b) => (a.createdAt || '') < (b.createdAt || '') ? 1 : -1)
          .map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div>
                  {r.createdAt?.slice(0, 10)} · {r.type} · {r.start}–{r.end} ({r.days}d)
                </div>
                <span className="pill pill-grey">{r.status}</span>
                {r.leaveRef && <span className="muted"> · {r.leaveRef}</span>}
                {r.hrNote && <div className="muted">{r.hrNote}</div>}
              </div>
              {r.status === 'Submitted' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void updateStaffRequest(user!.uid, r.id!, { status: 'Cancelled' })}
                >
                  Cancel
                </button>
              )}
            </div>
          ))}
      </div>

      <div className="panel stack">
        <h3>My leave record {portal.sum?.balance?.year}</h3>
        {(portal.sum?.leaves || []).map((l) => (
          <div key={l.ref}>
            {l.ref} · {l.type} · {l.start}–{l.end} · {l.status}
          </div>
        ))}
      </div>

      <div className="panel stack">
        <h3>My attendance this month</h3>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Day</th>
                <th>Arrived</th>
                <th>Left</th>
                <th>Hours</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(att.days)
                .sort()
                .map((d) => {
                  const p = effectivePunch(att.days[d]);
                  return (
                    <tr key={d}>
                      <td>{d}</td>
                      <td>{p.inn}</td>
                      <td>{p.out}</td>
                      <td>{hoursWorked(p.inn, p.out) ?? ''}</td>
                      <td>{p.source}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="muted">Only you and HR can see this page's data. Your colleagues cannot.</p>
    </div>
  );
}
