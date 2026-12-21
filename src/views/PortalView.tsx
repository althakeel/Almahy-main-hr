import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { EmployeePicker } from '../components/EmployeePicker';
import { EmployeeMultiPicker } from '../components/EmployeeMultiPicker';
import {
  listenAttMonth,
  listenPortal,
  listenStaffResignations,
  listenStaffRequests,
  punchAttendance,
  submitStaffResignation,
  submitStaffRequest,
  touchPortalSeen,
  updateStaffResignation,
  updateStaffRequest,
} from '../lib/firestore';
import type {
  AttMonth,
  Employee,
  Leave,
  LeaveType,
  PortalDoc,
  Separation,
  StaffResignation,
  StaffRequest,
} from '../types';
import { LEAVE_TYPES } from '../types';
import {
  computeDays,
  countLeaveDays,
  findOverlap,
  makeLeaveRef,
  returnToWorkDate,
  staffNameForCode,
  withAssignedApproverNames,
} from '../lib/leave';
import { makeSeparationRef } from '../lib/separation';
import { effectivePunch, hoursWorked } from '../lib/attendance';
import { nowHM, nowISO, todayISO, dubaiDate, formatDMY, formatLeaveDate, workingWeekMode } from '../lib/dates';
import { DateInput } from '../components/DateInput';
import { coverCodesOf, coverNamesOf, withCoverCodes } from '../lib/cover';
import { downloadLeavePdf } from '../lib/pdfLeave';
import { downloadSeparationPdf } from '../lib/pdfSeparation';
import { uploadStaffPhoto } from '../lib/photoUpload';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';

function nextDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + 1);
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

function stepText(label: string, ap: Leave['mgrApproval'], verified: boolean): string {
  if (ap?.decision === 'Approved') return `${label} approved · ${ap.name || 'Verified'}`;
  if (ap?.decision === 'Rejected') return `${label} declined`;
  if (verified) return `${label} verified`;
  return `${label} not approved`;
}

function approvalLine(r: StaffRequest): string {
  const verified = r.status === 'Approved';
  return [
    stepText('Manager', r.mgrApproval, verified),
    stepText('HR', r.hrApproval, verified),
    stepText('Owner', r.gmApproval, verified),
  ].join(' · ');
}

export function PortalView({ screen = 'desk' }: { screen?: 'desk' | 'profile' } = {}) {
  const { user, profile } = useAuth();
  const { employees, config } = useData();
  const [portal, setPortal] = useState<PortalDoc>({});
  const [reqs, setReqs] = useState<StaffRequest[]>([]);
  const [resignReqs, setResignReqs] = useState<StaffResignation[]>([]);
  const [att, setAtt] = useState<AttMonth>({ days: {} });
  const [type, setType] = useState<LeaveType>('Annual Leave');
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(todayISO());
  const [coverCodes, setCoverCodes] = useState<string[]>([]);
  const [dest, setDest] = useState('');
  const [contact, setContact] = useState('');
  const [reason, setReason] = useState('');
  const [handover, setHandover] = useState('');
  const [pdfRef, setPdfRef] = useState(() => makeLeaveRef());
  const [resignLastDay, setResignLastDay] = useState(todayISO());
  const [resignNotice, setResignNotice] = useState(30);
  const [resignReason, setResignReason] = useState('');
  const [resignHandover, setResignHandover] = useState('');
  const [resignCover, setResignCover] = useState('');
  const [resignContact, setResignContact] = useState('');
  const [resignRef, setResignRef] = useState(() => makeSeparationRef('Resignation'));
  const [resignMsg, setResignMsg] = useState<string | null>(null);
  const [resignErr, setResignErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cancelAsk, setCancelAsk] = useState<StaffRequest | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [ownLeaves, setOwnLeaves] = useState<Leave[]>([]);
  const [desk, setDesk] = useState<'home' | 'leave' | 'resign'>('home');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [photoOk, setPhotoOk] = useState<string | null>(null);
  const [myPassword, setMyPassword] = useState('');
  const [myPasswordAgain, setMyPasswordAgain] = useState('');
  const [myPin, setMyPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinNote, setPinNote] = useState<string | null>(null);
  const [personalMobile, setPersonalMobile] = useState('');
  const [personalEmail, setPersonalEmail] = useState('');
  const [deskPassword, setDeskPassword] = useState('');
  const [pinSet, setPinSet] = useState(false);
  const [contactReady, setContactReady] = useState(false);
  const [staffEmp, setStaffEmp] = useState<Employee | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const saveLoginCode = async () => {
    if (!user) return;
    const password = myPassword.trim();
    const pin = myPin.trim();
    const saveContact = contactReady || !!personalMobile.trim() || !!personalEmail.trim();
    if (!password && pin.length !== 4 && !saveContact) {
      setPinNote('Enter a password, a 4-digit code, or your personal number or email.');
      return;
    }
    if (password && password.length < 6) {
      setPinNote('Password must be at least 6 characters.');
      return;
    }
    if (password && password !== myPasswordAgain.trim()) {
      setPinNote('Type the same password in both boxes.');
      return;
    }
    if (pin && pin.length !== 4) {
      setPinNote('The code must be 4 digits.');
      return;
    }
    setPinBusy(true);
    setPinNote(null);
    try {
      const token = await user.getIdToken();
      const notes: string[] = [];
      if (saveContact) {
        const res = await fetch('/api/my-contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ mobile: personalMobile, email: personalEmail }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string; message?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save your number and email');
        if (personalMobile.trim()) setContact(personalMobile.trim());
        notes.push(data.message || 'Personal number and email saved.');
      }
      if (password || pin) {
        const res = await fetch('/api/my-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ password, pin }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string; message?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save your login');
        if (password) setDeskPassword(password);
        if (pin) setPinSet(true);
        setMyPassword('');
        setMyPasswordAgain('');
        setMyPin('');
        notes.push(data.message || 'Login saved.');
      }
      setPinNote(notes.join(' '));
    } catch (e) {
      setPinNote(e instanceof Error ? e.message : 'Could not save your details');
    } finally {
      setPinBusy(false);
    }
  };

  const today = todayISO();
  const ym = today.slice(0, 7);
  const dd = today.slice(8, 10);
  const mode = 'Calendar days' as const;
  const sum = portal.sum;

  useEffect(() => {
    if (!user) return;
    void touchPortalSeen(user.uid);
    const u1 = listenPortal(user.uid, setPortal);
    const u2 = listenStaffRequests(user.uid, setReqs);
    const u3 = listenAttMonth(user.uid, ym, setAtt);
    const u4 = listenStaffResignations(user.uid, setResignReqs);
    return () => {
      u1();
      u2();
      u3();
      u4();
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

  useEffect(() => {
    const code = (sum?.code || sum?.emp || '').trim();
    if (!user || !code || contactReady) return;
    let cancel = false;
    void getDoc(doc(db, 'employees', code))
      .then((snap) => {
        if (cancel) return;
        const row = snap.data() as Employee | undefined;
        setStaffEmp(row ? { ...row, code } : null);
        setPersonalMobile(row?.mob_p || '');
        setPersonalEmail(row?.mail_p || '');
        setDeskPassword(row?.deskPassword || '');
        setPinSet(!!row?.pinSet);
        setContactReady(true);
      })
      .catch(() => {
        if (!cancel) setContactReady(false);
      });
    return () => {
      cancel = true;
    };
  }, [user, sum?.code, sum?.emp, contactReady]);

  useEffect(() => {
    if (!resignContact && sum?.mobile) setResignContact(sum.mobile);
  }, [sum?.mobile, resignContact]);

  const daysInfo = useMemo(() => computeDays(start, end, mode), [start, end, mode]);
  const workDays = countLeaveDays(start, end, workingWeekMode(config.office?.week));
  const ret = returnToWorkDate(end, mode);
  const bal = sum?.balance;
  const thisReq = type === 'Annual Leave' ? daysInfo.days : 0;
  const takenBefore = (bal?.taken ?? 0) + (bal?.pend ?? 0);
  const after = bal ? bal.ent + bal.carry - takenBefore - thisReq : null;

  const day = att.days[dd];
  const punch = effectivePunch(day);

  const staffCode = (sum?.code || sum?.emp || '').trim();
  const cachedEmp = employees.find((e) => e.code === staffCode);
  const leaveEmp: Employee | undefined = staffEmp
    ? { ...cachedEmp, ...staffEmp, code: staffCode || staffEmp.code }
    : cachedEmp;
  const managerName = staffNameForCode(leaveEmp?.managerCode, employees);
  const hrName = staffNameForCode(leaveEmp?.hrCode, employees);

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
    managerCode: leaveEmp?.managerCode,
    hrCode: leaveEmp?.hrCode,
    cat: 'Active',
  });

  const leaveForPdf = (leave: Leave): Leave =>
    withAssignedApproverNames(leave, leaveEmp || asEmployee(), employees);

  const asLeave = (): Leave =>
    withCoverCodes<Leave>(
      {
        ref: pdfRef,
        emp: sum?.code || sum?.emp || '',
        empName: sum?.name || '',
        type,
        status: 'Requested',
        start,
        end,
        days: daysInfo.days,
        countMode: mode,
        reason,
        dest,
        contact,
        handover,
        createdAt: nowISO(),
      },
      coverCodes,
      employees,
    );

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
    const leave = leaveForPdf(asLeave());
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
      coverNamesOf({ coverCodes }, employees),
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
      .filter((r) => {
        const s = (r.status || '').toLowerCase();
        if (s === 'rejected' || s === 'cancelled' || s.includes('declin')) return false;
        return s === 'submitted' || s === 'in review' || s === 'approved';
      })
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
      empName: sum?.name || (profile?.displayName && !profile.displayName.includes('@') ? profile.displayName : ''),
      type,
      start,
      end,
      days: daysInfo.days,
      cover: coverNamesOf({ coverCodes }, employees) || undefined,
      coverCodes: coverCodes.length ? coverCodes : undefined,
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

  const asResignation = (): Separation => ({
    ref: resignRef,
    kind: 'Resignation',
    emp: sum?.code || sum?.emp || '',
    empName: sum?.name || '',
    status: 'Requested',
    lastDay: resignLastDay,
    noticeDays: resignNotice,
    reason: resignReason,
    handover: resignHandover,
    contact: resignContact,
    coverName: resignCover,
    createdAt: nowISO(),
  });

  const downloadResignForm = () => {
    setResignErr(null);
    if (!sum?.code && !sum?.emp) {
      setResignErr('Your login is not linked to a staff record yet — ask HR to link you first.');
      return;
    }
    if (!resignReason.trim()) {
      setResignErr('Please enter a reason for resignation');
      return;
    }
    downloadSeparationPdf(asResignation(), asEmployee());
  };

  const submitResignation = async () => {
    setResignErr(null);
    setResignMsg(null);
    if (!user) return;
    if (!sum?.code && !sum?.emp) {
      setResignErr('Your login is not linked to a staff record yet — ask HR to link you first.');
      return;
    }
    if (resignLastDay < today) {
      setResignErr('Last working day cannot be in the past');
      return;
    }
    if (!resignReason.trim()) {
      setResignErr('Please enter a reason for resignation');
      return;
    }
    const open = resignReqs.some((r) => r.status === 'Submitted' || r.status === 'In review');
    if (open) {
      setResignErr('You already have a resignation request in progress');
      return;
    }
    await submitStaffResignation(user.uid, {
      empCode: sum?.code || sum?.emp,
      empName: sum?.name || (profile?.displayName && !profile.displayName.includes('@') ? profile.displayName : ''),
      lastDay: resignLastDay,
      noticeDays: resignNotice,
      reason: resignReason.trim(),
      handover: resignHandover,
      contact: resignContact,
      cover: resignCover,
      status: 'Submitted',
      sepRef: resignRef,
    });
    setResignMsg('Your resignation was sent to HR. Manager → HR → Owner will review it.');
    setResignReason('');
    setResignHandover('');
    setResignRef(makeSeparationRef('Resignation'));
  };

  const confirmCancelRequest = async () => {
    if (!user || !cancelAsk?.id) return;
    const reason = cancelReason.trim();
    if (!reason) return;
    const who = sum?.name || 'Employee';
    setErr(null);
    await updateStaffRequest(user.uid, cancelAsk.id, {
      status: 'Cancelled',
      decidedAt: nowISO(),
      hrNote: `Employee cancelled this leave. Requested by ${who}. Reason: ${reason}`,
    });
    setMsg('This leave was cancelled.');
    setCancelAsk(null);
    setCancelReason('');
  };

  const extendFromRequest = (r: StaffRequest) => {
    const from = nextDay(r.end);
    setType((LEAVE_TYPES.includes(r.type as LeaveType) ? r.type : 'Annual Leave') as LeaveType);
    setStart(from);
    setEnd(from);
    setCoverCodes(coverCodesOf(r, employees));
    setDest(r.dest || '');
    setContact(r.contact || contact);
    setReason(`Extension of ${r.leaveRef || r.id || 'existing leave'}`);
    setHandover(r.handover || '');
    setPdfRef(makeLeaveRef());
    setErr(null);
    setMsg(`Extending ${r.leaveRef || 'this leave'}. Set the new last day, then submit.`);
    setDesk('leave');
  };

  const firstName = (sum?.name || profile?.displayName || 'there').split(' ')[0];
  const photoURL = sum?.photoURL || profile?.photoURL || '';

  const onPickPhoto = async (file: File | null) => {
    if (!user || !file) return;
    setPhotoErr(null);
    setPhotoOk(null);
    setPhotoBusy(true);
    try {
      const url = await uploadStaffPhoto({
        uid: user.uid,
        empCode: sum?.code || sum?.emp,
        file,
      });
      setPortal((p) => ({ ...p, sum: { ...(p.sum || {}), photoURL: url } }));
      setPhotoOk('Photo updated.');
    } catch (e) {
      setPhotoErr(e instanceof Error ? e.message : 'Photo upload failed');
    } finally {
      setPhotoBusy(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const profileCard = (
    <div className="panel stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0 }}>Profile</h3>
        <a className="btn" href="#portal">
          Back to desk
        </a>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Your sign-in, personal contact, desk password, and 4-digit code. Leave a new password or code blank if you
        only want to change your number or email.
      </p>
      <div className="form-grid">
        <label>
          Sign-in email
          <input value={user?.email || ''} readOnly />
        </label>
        <label>
          Personal email
          <input
            type="email"
            value={personalEmail}
            autoComplete="email"
            placeholder="you@email.com"
            onChange={(e) => setPersonalEmail(e.target.value)}
          />
        </label>
        <label>
          Personal number
          <input
            type="tel"
            value={personalMobile}
            autoComplete="tel"
            placeholder="05x xxx xxxx"
            onChange={(e) => setPersonalMobile(e.target.value)}
          />
        </label>
        <label>
          Current password
          <input value={deskPassword || 'Not saved on your record yet'} readOnly />
        </label>
        <label>
          4-digit code
          <input value={pinSet ? 'A code is set' : 'No code yet'} readOnly />
        </label>
        <label>
          New password
          <input
            type="password"
            value={myPassword}
            autoComplete="new-password"
            onChange={(e) => setMyPassword(e.target.value)}
          />
        </label>
        <label>
          Repeat password
          <input
            type="password"
            value={myPasswordAgain}
            autoComplete="new-password"
            onChange={(e) => setMyPasswordAgain(e.target.value)}
          />
        </label>
        <label>
          New 4-digit code
          <input
            inputMode="numeric"
            maxLength={4}
            value={myPin}
            placeholder="4 digits"
            onChange={(e) => setMyPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        </label>
      </div>
      <div className="row">
        <button type="button" className="btn primary" disabled={pinBusy} onClick={() => void saveLoginCode()}>
          {pinBusy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {pinNote ? <p className="muted" style={{ margin: 0 }}>{pinNote}</p> : null}
    </div>
  );

  if (screen === 'profile') {
    return (
      <div className="stack" style={{ maxWidth: 820, margin: '0 auto' }}>
        {profileCard}
      </div>
    );
  }

  return (
    <div className="stack" style={{ maxWidth: 820, margin: '0 auto' }}>
      {desk === 'home' && <div className="portal-profile">
        <div className="portal-photo">
          {photoURL ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoURL} alt="" className="portal-photo-img" />
          ) : (
            <span className="portal-photo-fallback" aria-hidden>
              {(firstName || 'A').slice(0, 1).toUpperCase()}
            </span>
          )}
        </div>
        <div>
          <h1 className="display" style={{ fontSize: '2.4rem', margin: 0 }}>
            Hello, {firstName}
          </h1>
          {sum?.emp || sum?.code ? (
            <p className="muted">
              {sum.title} · {sum.company} · {sum.code || sum.emp}
            </p>
          ) : (
            <p className="muted">
              HR has not linked this login to your employee record yet. Ask HR to link you before submitting leave or
              resignation.
            </p>
          )}
        </div>
      </div>}

      <div className="portal-desk-tabs" role="tablist" aria-label="Staff requests">
        <button
          type="button"
          role="tab"
          aria-selected={desk === 'home'}
          className={`portal-desk-tab ${desk === 'home' ? 'on' : ''}`}
          onClick={() => setDesk('home')}
        >
          My desk
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={desk === 'leave'}
          className={`portal-desk-tab ${desk === 'leave' ? 'on' : ''}`}
          onClick={() => setDesk('leave')}
        >
          Request leave
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={desk === 'resign'}
          className={`portal-desk-tab ${desk === 'resign' ? 'on' : ''}`}
          onClick={() => setDesk('resign')}
        >
          Request resignation
          {resignReqs.some((r) => r.status === 'Submitted' || r.status === 'In review') ? (
            <span className="badge">Open</span>
          ) : null}
        </button>
      </div>

      {desk === 'home' && <>
      <div className="panel stack">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Today</h3>
          <a className="btn" href="/attend" style={{ fontSize: '0.85rem' }}>
            Open web attendance
          </a>
        </div>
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
      </>}

      {desk === 'leave' && <div className="panel stack leave-form-wrap">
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
                      onClick={() => {
                        setType(t);
                        if (t === 'Immediate Emergency Leave') {
                          setStart(today);
                          setEnd((current) => (current < today ? today : current));
                        }
                      }}
                    >
                      <span className="leave-check">{on ? '☑' : '☐'}</span>
                      {short}
                    </button>
                  );
                })}
              </div>
              {type === 'Immediate Emergency Leave' ? (
                <p className="muted" style={{ margin: '0.15rem 0 0.75rem' }}>
                  Starts today. HR is told this leave is immediate.
                </p>
              ) : null}
            </div>
            <div className="form-grid">
              <label>
                First day of leave
                <DateInput min={today} value={start} onChange={setStart} />
                <span className="date-picked">{formatLeaveDate(start)}</span>
              </label>
              <label>
                Last day of leave
                <DateInput min={today} value={end} onChange={setEnd} />
                <span className="date-picked">{formatLeaveDate(end)}</span>
              </label>
              <label>
                Total days
                <input value={daysInfo.days} readOnly />
                <span className="date-picked">
                  Total days {daysInfo.days}. Working days {workDays}.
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
                Covering employees
                <EmployeeMultiPicker
                  employees={employees}
                  values={coverCodes}
                  excludeCode={sum?.code || sum?.emp}
                  onChange={setCoverCodes}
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
              have handed over my duties to the covering employees named above and will resume work on{' '}
              <strong>{formatDMY(ret)}</strong>. Any extension must be approved in writing before the leave ends; I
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
              {[
                { role: 'Direct manager', name: managerName },
                { role: 'Human Resources', name: hrName },
                { role: 'CFO / Owner', name: '' },
              ].map(({ role, name }) => (
                <div key={role} className="leave-approval-box">
                  <strong>{role}</strong>
                  <div className="leave-approval-checks">
                    <span>☐ Approved</span>
                    <span>☐ Rejected</span>
                  </div>
                  <div className="muted">Name {name || '________'}</div>
                  <div className="muted">Signature ________</div>
                  <div className="muted">Date ____</div>
                </div>
              ))}
            </div>
            <p className="muted" style={{ marginTop: '0.65rem' }}>
              After you submit, your request goes to your manager first, then HR, then the CFO /
              Owner.
            </p>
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
      </div>}

      {desk === 'resign' && <div className="panel stack leave-form-wrap">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Request resignation</h3>
          <div className="row">
            <button type="button" className="btn" onClick={downloadResignForm}>
              Download PDF
            </button>
            <button type="button" className="btn primary" onClick={() => void submitResignation()}>
              Submit resignation
            </button>
          </div>
        </div>
        {resignErr && (
          <div className="error-box" role="alert">
            {resignErr}
          </div>
        )}
        {resignMsg && <p>{resignMsg}</p>}

        <div className="leave-doc">
          <div className="leave-doc-accent" />
          <header className="leave-doc-head">
            <div>
              <div className="leave-doc-company">
                {(sum?.company || 'Group of Companies').toUpperCase()}
              </div>
              <div className="leave-doc-sub">Human Resources Department</div>
              <h2 className="leave-doc-title">RESIGNATION REQUEST FORM</h2>
            </div>
            <div className="leave-doc-meta">
              <div>
                <span>Ref</span> {resignRef}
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
                <span>Date of joining</span>
                <strong>{sum?.hire || '—'}</strong>
              </div>
              <div>
                <span>Mobile</span>
                <strong>{sum?.mobile || '—'}</strong>
              </div>
            </div>
          </section>

          <section className="leave-sec">
            <h3>2. Resignation details</h3>
            <div className="form-grid">
              <label>
                Last working day
                <input
                  type="date"
                  min={today}
                  value={resignLastDay}
                  onChange={(e) => setResignLastDay(e.target.value)}
                />
              </label>
              <label>
                Notice period (days)
                <input
                  type="number"
                  min={0}
                  value={resignNotice}
                  onChange={(e) => setResignNotice(Number(e.target.value) || 0)}
                />
              </label>
              <label>
                Contact number
                <input
                  value={resignContact}
                  onChange={(e) => setResignContact(e.target.value)}
                />
              </label>
              <label>
                Handover to
                <EmployeePicker
                  employees={employees}
                  value={employees.find((e) => e.name === resignCover || e.code === resignCover)?.code || ''}
                  excludeCode={sum?.code || sum?.emp}
                  onChange={(_code, name) => setResignCover(name)}
                />
              </label>
            </div>
            <label>
              Reason for resignation (required)
              <textarea
                value={resignReason}
                onChange={(e) => setResignReason(e.target.value)}
              />
            </label>
            <label>
              Handover notes (pending tasks, files, contacts)
              <textarea
                value={resignHandover}
                onChange={(e) => setResignHandover(e.target.value)}
              />
            </label>
          </section>

          <section className="leave-sec">
            <h3>3. Employee declaration</h3>
            <p className="leave-decl">
              I hereby resign from my position with the company. I confirm that my last working day will
              be <strong>{resignLastDay}</strong> and that the information above is correct. I will complete
              handover and clearance as required under company policy and the UAE Labour Law.
            </p>
            <div className="leave-sign-row">
              <span>Employee signature: ________________________</span>
              <span>Date: ______________</span>
            </div>
          </section>

          <section className="leave-sec">
            <h3>4. Approvals</h3>
            <div className="leave-approvals">
              {['Direct manager', 'Human Resources', 'CFO / Owner'].map((role) => (
                <div key={role} className="leave-approval-box">
                  <strong>{role}</strong>
                  <div className="leave-approval-checks">
                    <span>☐ Approved</span>
                    <span>☐ Rejected</span>
                  </div>
                  <div className="muted">Name ________</div>
                  <div className="muted">Signature ________</div>
                  <div className="muted">Date ____</div>
                </div>
              ))}
            </div>
            <p className="muted" style={{ marginTop: '0.65rem' }}>
              After you submit, your resignation goes to your manager first, then HR, then the CFO /
              Owner.
            </p>
          </section>

          <p className="leave-doc-foot">
            {resignRef} · Fill the form, download PDF to print and sign, then submit for review.
          </p>
        </div>

        <div className="row leave-form-actions">
          <button type="button" className="btn" onClick={downloadResignForm}>
            Download PDF
          </button>
          <button type="button" className="btn primary" onClick={() => void submitResignation()}>
            Submit resignation
          </button>
        </div>
      </div>}

      {desk === 'leave' && <div className="panel stack">
        <h3>My leave requests</h3>
        {reqs.length === 0 && <p className="muted">No leave requests yet</p>}
        {reqs
          .slice()
          .sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1))
          .map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div>
                  {formatDMY(dubaiDate(r.createdAt))} · {r.type} · {formatDMY(r.start)}–{formatDMY(r.end)} ({r.days}d)
                </div>
                <span
                  className={`pill ${
                    r.status === 'Rejected' || r.status === 'Cancelled'
                      ? 'pill-grey'
                      : r.status === 'Approved'
                        ? 'pill-green'
                        : 'pill-amber'
                  }`}
                >
                  {r.status === 'Rejected' ? 'Declined' : r.status}
                </span>
                {r.leaveRef && <span className="muted"> · {r.leaveRef}</span>}
                <div className="muted">{approvalLine(r)}</div>
                {r.hrNote && <div className="muted">{r.hrNote}</div>}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const emp = asEmployee();
                    const official = ownLeaves.find(
                      (l) => l.ref === r.leaveRef || l.id === r.leaveRef || l.ref === r.id,
                    );
                    const leave: Leave = {
                      ref: r.leaveRef || official?.ref || r.id || makeLeaveRef(),
                      emp: sum?.code || sum?.emp || '',
                      empName: sum?.name || '',
                      type: r.type,
                      status:
                        r.status === 'Approved' || official?.status === 'Approved'
                          ? 'Approved'
                          : r.status === 'Rejected' || official?.status === 'Rejected'
                            ? 'Rejected'
                            : 'Requested',
                      start: r.start,
                      end: r.end,
                      days: r.days,
                      countMode: mode,
                      cover: coverCodesOf(r, employees)[0],
                      coverCodes: coverCodesOf(r, employees),
                      coverName: coverNamesOf(r, employees) || r.cover,
                      reason: r.reason,
                      dest: r.dest,
                      contact: r.contact,
                      handover: r.handover,
                      createdAt: r.createdAt,
                      decidedAt: r.decidedAt || official?.decidedAt,
                      mgrApproval: r.mgrApproval || official?.mgrApproval,
                      hrApproval: r.hrApproval || official?.hrApproval,
                      gmApproval: r.gmApproval || official?.gmApproval,
                    };
                    downloadLeavePdf(
                      leaveForPdf(leave),
                      emp,
                      {
                        year: bal?.year || Number(r.start.slice(0, 4)),
                        ent: bal?.ent ?? 30,
                        carry: bal?.carry ?? 0,
                        takenBefore: bal?.taken ?? 0,
                        thisReq: r.type === 'Annual Leave' ? r.days : 0,
                        after: (bal?.left ?? 0) - (r.type === 'Annual Leave' ? r.days : 0),
                      },
                      coverNamesOf(r, employees) || r.cover,
                    );
                  }}
                >
                  {r.status === 'Approved' ? 'Approval form' : 'PDF'}
                </button>
                {r.status !== 'Rejected' && r.status !== 'Cancelled' && (
                  <>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => extendFromRequest(r)}
                    >
                      Extend
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setCancelAsk(r);
                        setCancelReason('');
                      }}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
      </div>}

      {desk === 'resign' && <div className="panel stack">
        <h3>My resignation requests</h3>
        {resignReqs.length === 0 && <p className="muted">No resignation requests yet</p>}
        {resignReqs
          .slice()
          .sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1))
          .map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div>
                  {r.createdAt?.slice(0, 10)} · Last day {r.lastDay}
                  {r.noticeDays != null ? ` · ${r.noticeDays}d notice` : ''}
                </div>
                <span className="pill pill-grey">{r.status}</span>
                {r.sepRef && <span className="muted"> · {r.sepRef}</span>}
                {r.hrNote && <div className="muted">{r.hrNote}</div>}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    downloadSeparationPdf(
                      {
                        ref: r.sepRef || r.id || resignRef,
                        kind: 'Resignation',
                        emp: sum?.code || sum?.emp || '',
                        empName: sum?.name || '',
                        status: 'Requested',
                        lastDay: r.lastDay,
                        noticeDays: r.noticeDays,
                        reason: r.reason,
                        handover: r.handover,
                        contact: r.contact,
                        coverName: r.cover,
                        createdAt: r.createdAt,
                      },
                      asEmployee(),
                    );
                  }}
                >
                  PDF
                </button>
                {r.status === 'Submitted' && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void updateStaffResignation(user!.uid, r.id!, { status: 'Cancelled' })
                    }
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          ))}
      </div>}

      {desk === 'home' && <div className="panel stack">
        <h3>My leave record {bal?.year}</h3>
        {(sum?.leaves || []).map((l) => (
          <div key={l.ref}>
            {l.ref} · {l.type} · {formatDMY(l.start)}–{formatDMY(l.end)} · {l.status}
          </div>
        ))}
      </div>}

      {desk === 'home' && <div className="panel stack">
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
      </div>}

      <p className="muted">Only you and HR can see this page&apos;s data. Your colleagues cannot.</p>
      {cancelAsk &&
        createPortal(
          <div className="dialog" role="dialog" aria-modal="true" onClick={() => setCancelAsk(null)}>
            <div className="dialog-card stack" onClick={(e) => e.stopPropagation()}>
              <h3>Cancel this leave?</h3>
              <p className="muted" style={{ margin: 0 }}>
                {cancelAsk.leaveRef || 'Leave request'} · {sum?.name || 'You'} · {cancelAsk.type}
                <br />
                {formatDMY(cancelAsk.start)} to {formatDMY(cancelAsk.end)} ({cancelAsk.days} days) · {cancelAsk.status}
                <br />
                Requested by {sum?.name || 'you'}
              </p>
              <label>
                Reason
                <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
              </label>
              <div className="row">
                <button type="button" className="btn" onClick={() => setCancelAsk(null)}>
                  Keep leave
                </button>
                <button
                  type="button"
                  className="btn danger"
                  disabled={!cancelReason.trim()}
                  onClick={() => void confirmCancelRequest()}
                >
                  Cancel leave
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
