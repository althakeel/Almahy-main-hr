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
import type { AttMonth, Employee, Leave, LeaveType, PortalDoc, StaffRequest } from '../types';
import { DEFAULT_CONFIG, LEAVE_TYPES } from '../types';
import { computeDays, findOverlap, makeLeaveRef, returnToWorkDate } from '../lib/leave';
import { effectivePunch, hoursWorked } from '../lib/attendance';
import { nowHM, nowISO, todayISO } from '../lib/dates';
import { downloadLeavePdf } from '../lib/pdfLeave';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';

export function PortalView() {
  const { user, profile } = useAuth();
  const [portal, setPortal] = useState<PortalDoc>({});
  const [reqs, setReqs] = useState<StaffRequest[]>([]);
  const [att, setAtt] = useState<AttMonth>({ days: {} });
  const [type, setType] = useState<LeaveType>('Annual Leave');
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(todayISO());
  const [cover, setCover] = useState('');
  const [coverCode, setCoverCode] = useState('');
  const [dest, setDest] = useState('');
  const [contact, setContact] = useState('');
  const [reason, setReason] = useState('');
  const [handover, setHandover] = useState('');
  const [pdfRef, setPdfRef] = useState(() => makeLeaveRef());
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ownLeaves, setOwnLeaves] = useState<Leave[]>([]);

  const today = todayISO();
  const ym = today.slice(0, 7);
  const dd = today.slice(8, 10);
  const mode = (portal.sum?.countingMode as typeof DEFAULT_CONFIG.leaveCount) || DEFAULT_CONFIG.leaveCount;
  const sum = portal.sum;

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
    if (!sum?.emp) return;
    void getDocs(query(collection(db, 'leaves'), where('emp', '==', sum.emp))).then((snap) => {
      setOwnLeaves(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Leave) })));
    });
  }, [sum?.emp]);

  useEffect(() => {
    if (!contact && sum?.mobile) setContact(sum.mobile);
  }, [sum?.mobile, contact]);

  const daysInfo = useMemo(() => computeDays(start, end, mode), [start, end, mode]);
  const ret = returnToWorkDate(end, mode);
  const bal = sum?.balance;
  const thisReq = type === 'Annual Leave' ? daysInfo.days : 0;
  const takenBefore = (bal?.taken ?? 0) + (bal?.pend ?? 0);
  const after = bal ? bal.ent + bal.carry - takenBefore - thisReq : null;

  const day = att.days[dd];
  const punch = effectivePunch(day);

  const asEmployee = (): Employee => ({
    code: sum?.code || sum?.emp || '—',
    name: sum?.name || profile?.displayName || 'Employee',
    title: sum?.title,
    work: sum?.company,
    spons: sum?.company,
    nat: sum?.nat,
    hire: sum?.hire,
    mob_p: sum?.mobile,
    mail_c: sum?.email,
    cat: 'Active',
  });

  const asLeave = (): Leave => ({
    ref: pdfRef,
    emp: sum?.code || sum?.emp || '',
    empName: sum?.name || '',
    type,
    status: 'Requested',
    start,
    end,
    days: daysInfo.days,
    countMode: mode,
    cover: coverCode || undefined,
    coverName: cover || undefined,
    reason,
    dest,
    contact,
    handover,
    createdAt: nowISO(),
  });

  const downloadForm = () => {
    setErr(null);
    if (!sum?.code && !sum?.emp) {
      setErr('Your login is not linked to a staff record yet — ask HR to link you first.');
      return;
    }
    if (end < start) {
      setErr('Last day must be ≥ first day');
      return;
    }
    const emp = asEmployee();
    const leave = asLeave();
    downloadLeavePdf(
      leave,
      emp,
      {
        year: bal?.year || Number(start.slice(0, 4)),
        ent: bal?.ent ?? 30,
        carry: bal?.carry ?? 0,
        takenBefore: bal?.taken ?? 0,
        thisReq: type === 'Annual Leave' ? daysInfo.days : 0,
        after: after ?? (bal?.left ?? 0) - (type === 'Annual Leave' ? daysInfo.days : 0),
      },
      cover,
    );
  };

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
        emp: sum?.emp || '',
        empName: sum?.name || '',
        type: r.type,
        status: r.status === 'Approved' ? 'Approved' : 'Requested',
        start: r.start,
        end: r.end,
        days: r.days,
        countMode: mode,
      }));
    const clash = findOverlap(sum?.emp || 'self', start, end, [...ownLeaves, ...asLeaves]);
    if (clash) {
      setErr(`Overlaps existing request/leave ${clash.ref}`);
      return;
    }
    await submitStaffRequest(user.uid, {
      type,
      start,
      end,
      days: daysInfo.days,
      cover: cover || coverCode,
      dest,
      contact,
      reason,
      handover,
      status: 'Submitted',
    });
    setMsg('Your request was sent to HR. You can also download the PDF to print and sign.');
    setReason('');
    setHandover('');
    setDest('');
    setPdfRef(makeLeaveRef());
  };

  const firstName = (sum?.name || profile?.displayName || 'there').split(' ')[0];

  return (
    <div className="stack" style={{ maxWidth: 820, margin: '0 auto' }}>
      <div>
        <h1 className="display" style={{ fontSize: '2.4rem' }}>
          Hello, {firstName}
        </h1>
        {sum?.emp ? (
          <p className="muted">
            {sum.title} · {sum.company} · {sum.code}
          </p>
        ) : (
          <p className="muted">
            HR has not linked this login to your employee record yet. You can already request leave.
          </p>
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
          <button
            type="button"
            className="btn"
            disabled={!punch.inn || !!punch.out}
            onClick={() => void checkOut()}
          >
            Check out
          </button>
        </div>
      </div>

      <div className="grid-cards">
        <div className="stat-card">
          <div className="muted">Days left</div>
          <div className={`n ${(bal?.left ?? 0) < 0 ? 'warn' : ''}`}>{bal?.left ?? '—'}</div>
        </div>
        <div className="stat-card">
          <div className="muted">Entitlement {bal?.year}</div>
          <div className="n">{(bal?.ent ?? 0) + (bal?.carry ?? 0)}</div>
        </div>
        <div className="stat-card">
          <div className="muted">Taken</div>
          <div className="n">{bal?.taken ?? '—'}</div>
        </div>
        <div className="stat-card">
          <div className="muted">Pending</div>
          <div className="n">{bal?.pend ?? '—'}</div>
        </div>
      </div>

      <div className="panel stack leave-form-wrap">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Request leave</h3>
          <div className="row">
            <button type="button" className="btn" onClick={downloadForm}>
              Download PDF
            </button>
            <button type="button" className="btn primary" onClick={() => void submit()}>
              Submit request
            </button>
          </div>
        </div>
        {err && (
          <div className="error-box" role="alert">
            {err}
          </div>
        )}
        {msg && <p>{msg}</p>}

        <div className="leave-doc">
          <div className="leave-doc-accent" />
          <header className="leave-doc-head">
            <div>
              <div className="leave-doc-company">
                {(sum?.company || 'Group of Companies').toUpperCase()}
              </div>
              <div className="leave-doc-sub">Human Resources Department</div>
              <h2 className="leave-doc-title">LEAVE REQUEST FORM</h2>
            </div>
            <div className="leave-doc-meta">
              <div>
                <span>Ref</span> {pdfRef}
              </div>
              <div>
                <span>Date</span> {today}
              </div>
            </div>
          </header>

          <section className="leave-sec">
            <h3>1. Employee information</h3>
            <div className="leave-fields">
              <div>
                <span>Employee name</span>
                <strong>{sum?.name || '—'}</strong>
              </div>
              <div>
                <span>Employee code</span>
                <strong>{sum?.code || '—'}</strong>
              </div>
              <div>
                <span>Job title</span>
                <strong>{sum?.title || '—'}</strong>
              </div>
              <div>
                <span>Company</span>
                <strong>{sum?.company || '—'}</strong>
              </div>
              <div>
                <span>Nationality</span>
                <strong>{sum?.nat || '—'}</strong>
              </div>
              <div>
                <span>Date of joining</span>
                <strong>{sum?.hire || '—'}</strong>
              </div>
              <div>
                <span>Mobile</span>
                <strong>{sum?.mobile || '—'}</strong>
              </div>
              <div>
                <span>Email</span>
                <strong>{sum?.email || '—'}</strong>
              </div>
            </div>
          </section>

          <section className="leave-sec">
            <h3>2. Leave details</h3>
            <div className="leave-types">
              <span className="leave-types-label">Type of leave</span>
              <div className="leave-type-grid">
                {LEAVE_TYPES.map((t) => {
                  const short = t.replace(/ Leave$/, '');
                  const on = type === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      className={`leave-type ${on ? 'on' : ''}`}
                      onClick={() => setType(t)}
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
                <input type="date" min={today} value={start} onChange={(e) => setStart(e.target.value)} />
              </label>
              <label>
                Last day of leave
                <input type="date" min={today} value={end} onChange={(e) => setEnd(e.target.value)} />
              </label>
              <label>
                Total days
                <input value={daysInfo.days} readOnly />
              </label>
              <label>
                Return to work on
                <input value={ret} readOnly />
              </label>
            </div>
            <label>
              Reason for leave {type === 'Annual Leave' ? '(optional)' : '(required)'}
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="form-grid">
              <label>
                Destination / address during leave
                <input value={dest} onChange={(e) => setDest(e.target.value)} />
              </label>
              <label>
                Contact number during leave
                <input value={contact} onChange={(e) => setContact(e.target.value)} />
              </label>
            </div>
          </section>

          <section className="leave-sec">
            <h3>3. Annual leave balance ({bal?.year || start.slice(0, 4)})</h3>
            <div className="leave-balance">
              <div>
                <span>Annual entitlement</span>
                <strong>{bal?.ent ?? '—'}</strong>
              </div>
              <div>
                <span>Carried over</span>
                <strong>{bal?.carry ?? '—'}</strong>
              </div>
              <div>
                <span>Taken before this request</span>
                <strong>{bal?.taken ?? '—'}</strong>
              </div>
              <div>
                <span>This request</span>
                <strong>{thisReq}</strong>
              </div>
              <div>
                <span>Balance after this leave</span>
                <strong className={after != null && after < 0 ? 'warn' : ''}>
                  {after ?? '—'}
                </strong>
              </div>
            </div>
          </section>

          <section className="leave-sec">
            <h3>4. Work handover</h3>
            <div className="form-grid">
              <label>
                Covering employee
                <input
                  value={cover}
                  onChange={(e) => setCover(e.target.value)}
                  placeholder="Full name of covering staff"
                />
              </label>
              <label>
                Code
                <input
                  value={coverCode}
                  onChange={(e) => setCoverCode(e.target.value)}
                  placeholder="e.g. AL-002"
                />
              </label>
            </div>
            <label>
              Handover notes (pending tasks, files, contacts)
              <textarea value={handover} onChange={(e) => setHandover(e.target.value)} />
            </label>
          </section>

          <section className="leave-sec">
            <h3>5. Employee declaration</h3>
            <p className="leave-decl">
              I request the leave described above and confirm that the information given is correct. I
              have handed over my duties to the covering employee named above and will resume work on{' '}
              <strong>{ret}</strong>. Any extension must be approved in writing before the leave ends; I
              understand that failing to resume work on the return date without approval may be treated as
              unauthorised absence under company policy and the UAE Labour Law.
            </p>
            <div className="leave-sign-row">
              <span>Employee signature: ________________________</span>
              <span>Date: ______________</span>
            </div>
          </section>

          <section className="leave-sec">
            <h3>6. Approvals</h3>
            <div className="leave-approvals">
              {['Direct manager', 'Human Resources', 'General manager'].map((role) => (
                <div key={role} className="leave-approval-box">
                  <strong>{role}</strong>
                  <div className="leave-approval-checks">
                    <span>☐ Approved</span>
                    <span>☐ Rejected</span>
                  </div>
                  <div className="muted">Name ________</div>
                  <div className="muted">Signature ____ · Date ____</div>
                </div>
              ))}
            </div>
          </section>

          <p className="leave-doc-foot">
            {pdfRef} · Fill the form, download PDF to print and sign, then submit for HR. Valid only when
            signed by the employee and approved by all parties.
          </p>
        </div>

        <div className="row leave-form-actions">
          <button type="button" className="btn" onClick={downloadForm}>
            Download PDF
          </button>
          <button type="button" className="btn primary" onClick={() => void submit()}>
            Submit request
          </button>
        </div>
      </div>

      <div className="panel stack">
        <h3>My requests</h3>
        {reqs.length === 0 && <p className="muted">No requests yet</p>}
        {reqs
          .slice()
          .sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1))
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
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const emp = asEmployee();
                    const leave: Leave = {
                      ref: r.leaveRef || r.id || makeLeaveRef(),
                      emp: sum?.code || sum?.emp || '',
                      empName: sum?.name || '',
                      type: r.type,
                      status: 'Requested',
                      start: r.start,
                      end: r.end,
                      days: r.days,
                      countMode: mode,
                      coverName: r.cover,
                      reason: r.reason,
                      dest: r.dest,
                      contact: r.contact,
                      handover: r.handover,
                      createdAt: r.createdAt,
                    };
                    downloadLeavePdf(
                      leave,
                      emp,
                      {
                        year: bal?.year || Number(r.start.slice(0, 4)),
                        ent: bal?.ent ?? 30,
                        carry: bal?.carry ?? 0,
                        takenBefore: bal?.taken ?? 0,
                        thisReq: r.type === 'Annual Leave' ? r.days : 0,
                        after: (bal?.left ?? 0) - (r.type === 'Annual Leave' ? r.days : 0),
                      },
                      r.cover,
                    );
                  }}
                >
                  PDF
                </button>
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
            </div>
          ))}
      </div>

      <div className="panel stack">
        <h3>My leave record {bal?.year}</h3>
        {(sum?.leaves || []).map((l) => (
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

      <p className="muted">Only you and HR can see this page&apos;s data. Your colleagues cannot.</p>
    </div>
  );
}
