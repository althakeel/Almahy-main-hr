import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { buildAlerts, effectiveVisaExpiry, visaStatus } from '../lib/visa';
import { SheetImportPanel } from '../components/SheetImportPanel';
import { RankChart, DonutChart, HBarChart, type ChartSlice } from '../components/Charts';
import type { LeaveApproval, Separation } from '../types';
import { TRACKED_STATUSES } from '../types';
import { daysLeft, todayISO, nowISO } from '../lib/dates';
import { applyExitToEmployee, makeSeparationRef } from '../lib/separation';
import { getAttMonth, saveEmployee, saveSeparation } from '../lib/firestore';
import type { AttMonth } from '../types';
import { downloadSeparationPdf } from '../lib/pdfSeparation';
import { EmployeePicker } from '../components/EmployeePicker';
import { FieldSelect } from '../components/FieldSelect';

const P = {
  coral: '#e65747',
  coralDeep: '#c44538',
  coralSoft: '#ff8a7a',
  gold: '#f5c46b',
  goldDeep: '#e0a83f',
  mint: '#90dcca',
  mintDeep: '#4fb5a3',
  ink: '#1c1614',
  grey: '#c5bbb4',
};

const SERIES = [
  '#e65747',
  '#90dcca',
  '#f5c46b',
  '#7c5c9c',
  '#4fb5a3',
  '#ff8a7a',
  '#5b8def',
  '#e0a83f',
  '#2bbbad',
  '#ff6b9d',
];

function PeopleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="9" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="17" cy="9" r="2.4" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M14 14.2c1.5-.7 3.2-.5 4.6.6.9.7 1.5 1.7 1.9 2.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function CoinIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <ellipse cx="12" cy="6.5" rx="7" ry="2.8" stroke="currentColor" strokeWidth="1.7" />
      <path d="M5 6.5v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4" stroke="currentColor" strokeWidth="1.7" />
      <path d="M5 10.5v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function ExitIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M10 7V5.8A1.8 1.8 0 0 1 11.8 4h6.4A1.8 1.8 0 0 1 20 5.8v12.4a1.8 1.8 0 0 1-1.8 1.8h-6.4A1.8 1.8 0 0 1 10 18.2V17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M13 12H4m0 0 2.5-2.5M4 12l2.5 2.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CalIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8 3.5V7M16 3.5V7M3.5 10h17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function PlaneIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M21 12 3.5 19.5l2.2-6.3L3.5 4.5 21 12Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M5.7 13.2H12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 20V5A1.5 1.5 0 0 1 7 3.5Z" stroke="currentColor" strokeWidth="1.7" />
      <path d="M14 3.5V8h4.5M8.5 12h7M8.5 15.5h7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function DoorIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M6 21V5.5A1.5 1.5 0 0 1 7.5 4H16a1.5 1.5 0 0 1 1.5 1.5V21" stroke="currentColor" strokeWidth="1.7" />
      <path d="M4.5 21h15M14.2 12.2h.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function blankTermination(empCode = '', empName = ''): Separation {
  return {
    ref: makeSeparationRef('Termination'),
    kind: 'Termination',
    emp: empCode,
    empName,
    status: 'Approved',
    lastDay: todayISO(),
    createdAt: nowISO(),
  };
}

export function AlertsView({ onOpenEmployee }: { onOpenEmployee: (code: string) => void }) {
  const { user, profile, isOwner } = useAuth();
  const { employees, family, leaves, staffReqs, separations, config } = useData();
  const [filter, setFilter] = useState<'all' | 'overdue' | 'action' | 'urgent' | 'soon'>('all');
  const [boardPick, setBoardPick] = useState<
    | 'expired'
    | 'onleave'
    | 'pending'
    | 'resigned'
    | 'track-on'
    | 'track-off'
    | 'track-none'
    | 'overdue'
    | 'leavers'
    | 'soon30'
    | 'coming'
    | null
  >(null);
  const [terminate, setTerminate] = useState<Separation | null>(null);
  const [termErr, setTermErr] = useState<string | null>(null);
  const [termSaving, setTermSaving] = useState(false);
  const [trackMonths, setTrackMonths] = useState<Record<string, AttMonth>>({});

  const today = todayISO();
  const termEmp = terminate ? employees.find((e) => e.code === terminate.emp) : undefined;

  const openTerminate = () => {
    if (!isOwner) return;
    setTerminate(blankTermination());
    setTermErr(null);
  };

  const confirmTermination = async () => {
    if (!terminate || !user || !isOwner) return;
    if (!terminate.emp || !terminate.lastDay) {
      setTermErr('Employee and last working day are required');
      return;
    }
    if (terminate.noticeDays == null || terminate.noticeDays < 0) {
      setTermErr('Enter how many days they still have to work');
      return;
    }
    if (!terminate.handoverStatus) {
      setTermErr('Say whether the handover is finished');
      return;
    }
    if (!terminate.responsible) {
      setTermErr('Choose who is responsible for the work after they leave');
      return;
    }
    if (!terminate.reason?.trim()) {
      setTermErr('Termination reason is required');
      return;
    }
    const emp = employees.find((e) => e.code === terminate.emp);
    if (!emp) {
      setTermErr('Choose a current employee');
      return;
    }
    setTermSaving(true);
    setTermErr(null);
    try {
      const name = profile?.displayName || profile?.email || user.email || 'Owner';
      const stamp: LeaveApproval = {
        decision: 'Approved',
        name,
        at: todayISO(),
        by: user.uid,
      };
      const sep: Separation = {
        ...terminate,
        empName: emp.name,
        status: 'Approved',
        mgrApproval: stamp,
        hrApproval: stamp,
        gmApproval: stamp,
        createdAt: terminate.createdAt || nowISO(),
        createdBy: user.uid,
        decidedAt: nowISO(),
        decidedBy: user.uid,
      };
      await saveSeparation(sep, user.uid, null);
      const updated = applyExitToEmployee(emp, sep);
      await saveEmployee(updated, user.uid, emp);
      setTerminate(null);
    } catch (e) {
      setTermErr(e instanceof Error ? e.message : 'Could not save termination');
    } finally {
      setTermSaving(false);
    }
  };
  const active = useMemo(() => employees.filter((e) => !e.archived), [employees]);
  const working = useMemo(
    () => active.filter((e) => e.cat === 'Active' || e.cat === 'Remote Contract'),
    [active],
  );
  const leftCount = active.filter((e) => e.cat === 'Left').length;
  const trackIds = working
    .map((e) => e.uid)
    .filter((id): id is string => !!id)
    .sort()
    .join(',');

  useEffect(() => {
    const ids = trackIds ? trackIds.split(',') : [];
    if (!ids.length) {
      setTrackMonths({});
      return;
    }
    let stop = false;
    const ym = todayISO().slice(0, 7);
    const load = async () => {
      const next: Record<string, AttMonth> = {};
      for (let i = 0; i < ids.length; i += 8) {
        const slice = ids.slice(i, i + 8);
        await Promise.all(
          slice.map(async (uid) => {
            next[uid] = await getAttMonth(uid, ym);
          }),
        );
      }
      if (!stop) setTrackMonths(next);
    };
    void load();
    const timer = setInterval(() => void load(), 120000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [trackIds]);

  const trackRows = useMemo(() => {
    const dd = todayISO().slice(8, 10);
    return working
      .map((e) => {
        const pc = e.uid ? trackMonths[e.uid]?.days?.[dd]?.pc : undefined;
        const state: 'on' | 'off' | 'none' =
          pc?.in && !pc.out ? 'on' : pc?.in && pc.out ? 'off' : 'none';
        return { e, state, inn: pc?.in || '', out: pc?.out || '', back: pc?.breakReturn || '' };
      })
      .sort((a, b) => a.e.name.localeCompare(b.e.name));
  }, [working, trackMonths]);

  const alerts = useMemo(
    () => buildAlerts(employees, family, leaves, staffReqs, config),
    [employees, family, leaves, staffReqs, config],
  );

  const visaWatch = useMemo(() => {
    const buckets: Record<'overdue' | 'leavers' | 'soon30' | 'coming', typeof employees> = {
      overdue: [],
      leavers: [],
      soon30: [],
      coming: [],
    };
    for (const e of employees) {
      if (e.archived) continue;
      if (e.cat === 'Left' && e.cancel === 'Not Cancelled') {
        buckets.leavers.push(e);
        continue;
      }
      if (!TRACKED_STATUSES.includes(e.cat as (typeof TRACKED_STATUSES)[number])) continue;
      const d = daysLeft(effectiveVisaExpiry(e));
      if (d == null) continue;
      if (d < 0) buckets.overdue.push(e);
      else if (d <= 30) buckets.soon30.push(e);
      else if (d <= 90) buckets.coming.push(e);
    }
    const byDays = (a: (typeof employees)[number], b: (typeof employees)[number]) =>
      (daysLeft(effectiveVisaExpiry(a)) ?? 9999) - (daysLeft(effectiveVisaExpiry(b)) ?? 9999);
    buckets.overdue.sort(byDays);
    buckets.soon30.sort(byDays);
    buckets.coming.sort(byDays);
    buckets.leavers.sort((a, b) => a.name.localeCompare(b.name));
    return buckets;
  }, [employees]);
  const filtered = filter === 'all' ? alerts : alerts.filter((a) => a.kind === filter);
  const emptyRegister = employees.length === 0;

  const payrollTotal = working
    .filter((e) => e.payroll === 'Yes' && (e.cur || 'AED') === 'AED')
    .reduce((s, e) => s + (Number(e.sal) || 0), 0);

  const onLeaveRows = useMemo(
    () => leaves.filter((l) => l.status === 'Approved' && l.start <= today && l.end >= today),
    [leaves, today],
  );
  const pendingLeaveRows = useMemo(
    () => leaves.filter((l) => l.status === 'Requested'),
    [leaves],
  );
  const expiredRows = useMemo(() => alerts.filter((a) => a.kind === 'overdue'), [alerts]);
  const onLeaveToday = onLeaveRows.length;
  const leavePending = pendingLeaveRows.length;
  const leaveApproved = leaves.filter((l) => l.status === 'Approved').length;
  const leaveRejected = leaves.filter((l) => l.status === 'Rejected').length;
  const resignedRows = useMemo(() => {
    const left = active.filter((e) => e.cat === 'Left').sort((a, b) => a.name.localeCompare(b.name));
    const seen = new Set(left.map((e) => e.code));
    const waiting = separations.filter(
      (s) => s.kind === 'Resignation' && s.status !== 'Rejected' && s.emp && !seen.has(s.emp),
    );
    return { left, waiting };
  }, [active, separations]);

  const statusSlices: ChartSlice[] = useMemo(() => {
    const order = ['Active', 'Remote Contract', 'Visa Only (not working)', 'Visa Cancelled', 'Left'];
    const colors: Record<string, string> = {
      Active: P.mint,
      'Remote Contract': P.mintDeep,
      'Visa Only (not working)': P.gold,
      'Visa Cancelled': P.coral,
      Left: P.grey,
    };
    const m: Record<string, number> = {};
    for (const e of active) m[e.cat] = (m[e.cat] || 0) + 1;
    return order
      .filter((k) => m[k])
      .map((k) => ({
        label: k.replace(' (not working)', ''),
        value: m[k],
        color: colors[k],
      }));
  }, [active]);

  const visaSlices: ChartSlice[] = useMemo(() => {
    const tracked = active.filter((e) =>
      TRACKED_STATUSES.includes(e.cat as (typeof TRACKED_STATUSES)[number]),
    );
    const m = { Valid: 0, Soon: 0, Urgent: 0, Expired: 0, Other: 0 };
    for (const e of tracked) {
      const s = visaStatus(e, config.th);
      if (s === 'Valid') m.Valid += 1;
      else if (s === 'Expiring soon') m.Soon += 1;
      else if (s === 'Urgent') m.Urgent += 1;
      else if (s === 'Expired') m.Expired += 1;
      else m.Other += 1;
    }
    return [
      { label: 'Valid', value: m.Valid, color: P.mintDeep },
      { label: 'Soon', value: m.Soon, color: P.gold },
      { label: 'Urgent', value: m.Urgent, color: P.goldDeep },
      { label: 'Expired', value: m.Expired, color: P.coralDeep },
      { label: 'Other', value: m.Other, color: P.grey },
    ].filter((x) => x.value > 0);
  }, [active, config.th]);

  const companyBars: ChartSlice[] = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of working) {
      const k = e.work || e.spons || 'Unassigned';
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([label, value], i) => ({
        label: label.length > 16 ? `${label.slice(0, 14)}…` : label,
        value,
        color: SERIES[i % SERIES.length],
      }));
  }, [working]);

  const natBars: ChartSlice[] = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of working) {
      const k = e.nat || 'Unknown';
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([label, value], i) => ({
        label,
        value,
        color: SERIES[i % SERIES.length],
      }));
  }, [working]);

  const leaveSlices: ChartSlice[] = useMemo(() => {
    if (!leaves.length) return [{ label: 'None', value: 1, color: '#ece4df' }];
    const m = { Requested: 0, Approved: 0, Rejected: 0, Cancelled: 0 };
    for (const l of leaves) {
      if (l.status in m) m[l.status as keyof typeof m] += 1;
    }
    return [
      { label: 'Requested', value: m.Requested, color: P.gold },
      { label: 'Approved', value: m.Approved, color: P.mintDeep },
      { label: 'Rejected', value: m.Rejected, color: P.coralDeep },
      { label: 'Cancelled', value: m.Cancelled, color: P.grey },
    ].filter((x) => x.value > 0);
  }, [leaves]);

  return (
    <div className="board">
      <div className="board-river" aria-hidden>
        <svg className="board-river-a" viewBox="0 0 2400 240" preserveAspectRatio="none">
          <path
            d="M0 140 C120 90 220 180 360 130 C500 80 620 170 760 120 C900 70 1040 150 1200 100 C1320 70 1420 160 1560 120 C1700 80 1820 160 1960 115 C2100 70 2240 145 2400 105 L2400 240 L0 240 Z"
            fill="rgba(144,220,202,0.22)"
          />
          <path
            d="M0 170 C150 130 280 200 420 160 C560 120 700 190 840 150 C980 110 1100 175 1200 145 C1350 115 1480 190 1620 155 C1760 120 1900 185 2040 155 C2180 125 2300 175 2400 150 L2400 240 L0 240 Z"
            fill="rgba(245,196,107,0.18)"
          />
        </svg>
        <svg className="board-river-b" viewBox="0 0 2400 240" preserveAspectRatio="none">
          <path
            d="M0 160 C180 110 320 190 480 140 C640 90 800 185 960 135 C1080 100 1160 155 1200 140 C1380 100 1520 185 1680 145 C1840 105 2000 180 2160 140 C2280 110 2360 155 2400 145 L2400 240 L0 240 Z"
            fill="rgba(230,87,71,0.1)"
          />
        </svg>
      </div>
      {isOwner && emptyRegister && <SheetImportPanel compact />}

      <div className="board-top">
        <section className="board-hero">
          <div className="board-hero-wave" aria-hidden>
            <svg className="board-hero-wave-layer board-hero-wave-layer--a" viewBox="0 0 1200 140" preserveAspectRatio="none">
              <path d="M0 70 C70 30 130 100 200 60 C280 20 340 95 420 55 C490 25 550 70 600 45 C670 20 730 90 800 55 C880 20 940 90 1020 55 C1090 30 1150 70 1200 50 L1200 140 L0 140 Z" fill="rgba(255,255,255,0.2)" />
            </svg>
            <svg className="board-hero-wave-layer board-hero-wave-layer--b" viewBox="0 0 1200 140" preserveAspectRatio="none">
              <path d="M0 90 C90 50 150 115 230 75 C310 40 380 110 470 80 C530 60 570 90 600 75 C690 45 760 110 850 80 C930 55 1000 105 1080 85 C1140 70 1180 95 1200 85 L1200 140 L0 140 Z" fill="rgba(255,248,232,0.32)" />
            </svg>
            <svg className="board-hero-wave-layer board-hero-wave-layer--c" viewBox="0 0 1200 140" preserveAspectRatio="none">
              <path d="M0 110 C100 85 170 125 260 105 C350 85 420 125 510 108 C555 100 580 112 600 105 C690 85 760 125 850 108 C930 92 1000 122 1080 110 C1140 100 1180 115 1200 110 L1200 140 L0 140 Z" fill="rgba(144,220,202,0.28)" />
            </svg>
          </div>
          <div className="board-hero-metrics">
            <div className="board-hero-metric">
              <span className="board-hero-icon">
                <PeopleIcon />
              </span>
              <strong>{working.length}</strong>
              <em>Working</em>
            </div>
            <div className="board-hero-metric">
              <span className="board-hero-icon">
                <CoinIcon />
              </span>
              <strong>{payrollTotal >= 1000 ? `${Math.round(payrollTotal / 1000)}k` : payrollTotal}</strong>
              <em>Payroll (AED)</em>
            </div>
            <div className="board-hero-metric">
              <span className="board-hero-icon">
                <ExitIcon />
              </span>
              <strong>{leftCount}</strong>
              <em>All exits</em>
            </div>
          </div>
        </section>

        <div className="board-mini-grid">
          <button
            type="button"
            className={`board-mini board-mini--coral${boardPick === 'expired' ? ' on' : ''}`}
            aria-pressed={boardPick === 'expired'}
            onClick={() => setBoardPick((cur) => (cur === 'expired' ? null : 'expired'))}
          >
            <span className="board-mini-icon">
              <CalIcon />
            </span>
            <div>
              <strong>{expiredRows.length}</strong>
              <b>Expired</b>
              <em>Visas / docs</em>
            </div>
          </button>
          <button
            type="button"
            className={`board-mini board-mini--mint${boardPick === 'onleave' ? ' on' : ''}`}
            aria-pressed={boardPick === 'onleave'}
            onClick={() => setBoardPick((cur) => (cur === 'onleave' ? null : 'onleave'))}
          >
            <span className="board-mini-icon">
              <PlaneIcon />
            </span>
            <div>
              <strong>{onLeaveToday}</strong>
              <b>On leave</b>
              <em>Today</em>
            </div>
          </button>
          <button
            type="button"
            className={`board-mini board-mini--gold${boardPick === 'pending' ? ' on' : ''}`}
            aria-pressed={boardPick === 'pending'}
            onClick={() => setBoardPick((cur) => (cur === 'pending' ? null : 'pending'))}
          >
            <span className="board-mini-icon">
              <DocIcon />
            </span>
            <div>
              <strong>{leavePending}</strong>
              <b>Pending leave</b>
              <em>Requests</em>
            </div>
          </button>
          <button
            type="button"
            className={`board-mini board-mini--soft${boardPick === 'resigned' ? ' on' : ''}`}
            aria-pressed={boardPick === 'resigned'}
            onClick={() => setBoardPick((cur) => (cur === 'resigned' ? null : 'resigned'))}
          >
            <span className="board-mini-icon">
              <DoorIcon />
            </span>
            <div>
              <strong>{resignedRows.left.length}</strong>
              <b>Exit queue</b>
              <em>Resignations</em>
            </div>
          </button>
        </div>
      </div>

      <section className="track-board">
        <div className="track-board-head">
          <h3>PC tracking</h3>
          <span className="muted">Green means the laptop app is on and recording. Stopped means it signed out.</span>
        </div>
        <div className="track-board-pills">
          <button
            type="button"
            className={`track-pill track-pill--on${boardPick === 'track-on' ? ' on' : ''}`}
            aria-pressed={boardPick === 'track-on'}
            onClick={() => setBoardPick((cur) => (cur === 'track-on' ? null : 'track-on'))}
          >
            <strong>{trackRows.filter((r) => r.state === 'on').length}</strong>
            <span>Tracking</span>
          </button>
          <button
            type="button"
            className={`track-pill track-pill--off${boardPick === 'track-off' ? ' on' : ''}`}
            aria-pressed={boardPick === 'track-off'}
            onClick={() => setBoardPick((cur) => (cur === 'track-off' ? null : 'track-off'))}
          >
            <strong>{trackRows.filter((r) => r.state === 'off').length}</strong>
            <span>Stopped</span>
          </button>
          <button
            type="button"
            className={`track-pill track-pill--none${boardPick === 'track-none' ? ' on' : ''}`}
            aria-pressed={boardPick === 'track-none'}
            onClick={() => setBoardPick((cur) => (cur === 'track-none' ? null : 'track-none'))}
          >
            <strong>{trackRows.filter((r) => r.state === 'none').length}</strong>
            <span>Not set up</span>
          </button>
        </div>
      </section>

      <div className="visa-watch">
        {(
          [
            ['overdue', 'Overdue', visaWatch.overdue.length, 'visa-watch-card--over'],
            ['leavers', 'Leavers — visa not cancelled', visaWatch.leavers.length, 'visa-watch-card--leave'],
            ['soon30', 'Within 30 days', visaWatch.soon30.length, 'visa-watch-card--soon'],
            ['coming', 'Coming up', visaWatch.coming.length, 'visa-watch-card--up'],
          ] as const
        ).map(([key, label, count, tone]) => (
          <button
            key={key}
            type="button"
            className={`visa-watch-card ${tone}${boardPick === key ? ' on' : ''}`}
            aria-pressed={boardPick === key}
            onClick={() => setBoardPick((cur) => (cur === key ? null : key))}
          >
            <strong>{count}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
      {boardPick && (
        <section className="board-card visa-watch-list">
          <h3>
            {boardPick === 'expired'
              ? 'Expired'
              : boardPick === 'onleave'
                ? 'On leave today'
                : boardPick === 'pending'
                  ? 'Pending leave'
                  : boardPick === 'resigned'
                    ? 'Resignations'
                    : boardPick === 'track-on'
                      ? 'Tracking'
                      : boardPick === 'track-off'
                        ? 'Stopped'
                        : boardPick === 'track-none'
                          ? 'Not set up'
                  : boardPick === 'overdue'
                    ? 'Overdue'
                    : boardPick === 'leavers'
                      ? 'Leavers — visa not cancelled'
                      : boardPick === 'soon30'
                        ? 'Within 30 days'
                        : 'Coming up'}
          </h3>
          {boardPick === 'expired' ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>What expired</th>
                    <th>Working at</th>
                    <th>Days</th>
                    <th>Mobile</th>
                  </tr>
                </thead>
                <tbody>
                  {expiredRows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="muted">
                        Nobody in this list
                      </td>
                    </tr>
                  )}
                  {expiredRows.map((a) => (
                    <tr key={a.id}>
                      <td>
                        {a.empId ? (
                          <button type="button" className="linkish" onClick={() => onOpenEmployee(a.empId!)}>
                            {a.empName}
                          </button>
                        ) : (
                          a.empName
                        )}
                        <div className="muted">{a.code || a.empId}</div>
                      </td>
                      <td>{a.text}</td>
                      <td>{a.work || '—'}</td>
                      <td>{a.days ?? '—'}</td>
                      <td>{a.mobile || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : boardPick === 'track-on' || boardPick === 'track-off' || boardPick === 'track-none' ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>Tracking</th>
                    <th>In</th>
                    <th>Out</th>
                    <th>Back from break</th>
                    <th>Working at</th>
                  </tr>
                </thead>
                <tbody>
                  {trackRows.filter((r) =>
                    boardPick === 'track-on' ? r.state === 'on' : boardPick === 'track-off' ? r.state === 'off' : r.state === 'none',
                  ).length === 0 && (
                    <tr>
                      <td colSpan={6} className="muted">
                        Nobody in this list
                      </td>
                    </tr>
                  )}
                  {trackRows
                    .filter((r) =>
                      boardPick === 'track-on'
                        ? r.state === 'on'
                        : boardPick === 'track-off'
                          ? r.state === 'off'
                          : r.state === 'none',
                    )
                    .map((r) => (
                      <tr key={r.e.code}>
                        <td>
                          <button type="button" className="linkish" onClick={() => onOpenEmployee(r.e.code)}>
                            {r.e.name}
                          </button>
                          <div className="muted">{r.e.code}</div>
                        </td>
                        <td>
                          <span className={`track-dot track-dot--${r.state}`}>
                            {r.state === 'on' ? 'Tracking' : r.state === 'off' ? 'Stopped' : 'Not set up'}
                          </span>
                        </td>
                        <td>{r.inn || '—'}</td>
                        <td>{r.out || '—'}</td>
                        <td>{r.back || '—'}</td>
                        <td>{r.e.work || '—'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : boardPick === 'resigned' ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>Status</th>
                    <th>Working at</th>
                    <th>Visa sponsor</th>
                    <th>Visa</th>
                    <th>Left</th>
                    <th>Mobile</th>
                  </tr>
                </thead>
                <tbody>
                  {resignedRows.left.length === 0 && resignedRows.waiting.length === 0 && (
                    <tr>
                      <td colSpan={7} className="muted">
                        Nobody in this list
                      </td>
                    </tr>
                  )}
                  {resignedRows.waiting.map((s) => (
                    <tr key={s.ref}>
                      <td>
                        <button type="button" className="linkish" onClick={() => onOpenEmployee(s.emp)}>
                          {s.empName}
                        </button>
                        <div className="muted">{s.emp}</div>
                      </td>
                      <td>{s.status}</td>
                      <td>{s.kind}</td>
                      <td>{s.reason || '—'}</td>
                      <td>—</td>
                      <td>{s.lastDay || '—'}</td>
                      <td>{s.contact || '—'}</td>
                    </tr>
                  ))}
                  {resignedRows.left.map((e) => (
                    <tr key={e.code}>
                      <td>
                        <button type="button" className="linkish" onClick={() => onOpenEmployee(e.code)}>
                          {e.name}
                        </button>
                        <div className="muted">{e.code}</div>
                      </td>
                      <td>Left</td>
                      <td>{e.work || '—'}</td>
                      <td>{e.spons || '—'}</td>
                      <td>{e.cancel || '—'}</td>
                      <td>{e.leave || '—'}</td>
                      <td>{e.mob_c || e.mob_p || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : boardPick === 'onleave' || boardPick === 'pending' ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>Type</th>
                    <th>From</th>
                    <th>To</th>
                    <th>Days</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(boardPick === 'onleave' ? onLeaveRows : pendingLeaveRows).length === 0 && (
                    <tr>
                      <td colSpan={6} className="muted">
                        Nobody in this list
                      </td>
                    </tr>
                  )}
                  {(boardPick === 'onleave' ? onLeaveRows : pendingLeaveRows).map((l) => (
                    <tr key={l.ref}>
                      <td>
                        <button type="button" className="linkish" onClick={() => onOpenEmployee(l.emp)}>
                          {l.empName}
                        </button>
                        <div className="muted">{l.emp}</div>
                      </td>
                      <td>{l.type}</td>
                      <td>{l.start}</td>
                      <td>{l.end}</td>
                      <td>{l.days}</td>
                      <td>{l.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>Status</th>
                    <th>Working at</th>
                    <th>Visa sponsor</th>
                    <th>Days</th>
                    <th>Mobile</th>
                  </tr>
                </thead>
                <tbody>
                  {visaWatch[boardPick].length === 0 && (
                    <tr>
                      <td colSpan={6} className="muted">
                        Nobody in this list
                      </td>
                    </tr>
                  )}
                  {visaWatch[boardPick].map((e) => (
                    <tr key={e.code}>
                      <td>
                        <button type="button" className="linkish" onClick={() => onOpenEmployee(e.code)}>
                          {e.name}
                        </button>
                        <div className="muted">{e.code}</div>
                      </td>
                      <td>{e.cat}</td>
                      <td>{e.work || '—'}</td>
                      <td>{e.spons || '—'}</td>
                      <td>{daysLeft(effectiveVisaExpiry(e)) ?? '—'}</td>
                      <td>{e.mob_c || e.mob_p || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!boardPick && (
      <>
      <div className="board-row board-row--2">
        <section className="board-card board-card--grow">
          <h3>Headcount by company</h3>
          <RankChart items={companyBars} />
        </section>
        <section className="board-card">
          <h3>Status</h3>
          <DonutChart
            slices={statusSlices}
            size={200}
            thickness={36}
            centerLabel={String(active.length)}
            centerSub="staff"
          />
        </section>
      </div>

      <div className="board-row board-row--2">
        <section className="board-card">
          <h3>Visa health</h3>
          <DonutChart
            slices={visaSlices}
            size={190}
            thickness={34}
            centerLabel={String(visaSlices.reduce((s, x) => s + x.value, 0))}
            centerSub="tracked"
          />
        </section>
        <section className="board-card board-leave">
          <h3>Leave</h3>
          <div className="board-leave-body">
            <DonutChart
              slices={leaveSlices}
              size={170}
              thickness={32}
              centerLabel={String(leaves.length)}
              centerSub="records"
            />
            <ul className="board-leave-list">
              <li>
                <span>Total requests</span>
                <strong>{leaves.length}</strong>
              </li>
              <li className="ok">
                <span>Approved</span>
                <strong>{leaveApproved}</strong>
              </li>
              <li className="pend">
                <span>Pending</span>
                <strong>{leavePending}</strong>
              </li>
              <li className="bad">
                <span>Rejected</span>
                <strong>{leaveRejected}</strong>
              </li>
            </ul>
          </div>
        </section>
      </div>

      <section className="board-card">
        <h3>Nationality</h3>
        <HBarChart items={natBars} />
      </section>

      <section className="board-card">
        <div className="board-alerts-head">
          <h3>Open alerts</h3>
          <div className="board-chips">
            {(
              [
                ['all', 'All'],
                ['overdue', 'Overdue'],
                ['action', 'Action'],
                ['urgent', 'Urgent'],
                ['soon', 'Soon'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`board-chip ${filter === k ? 'on' : ''}`}
                onClick={() => setFilter(k)}
              >
                {label}
                {k !== 'all' && <i>{alerts.filter((a) => a.kind === k).length}</i>}
              </button>
            ))}
          </div>
        </div>
        <div className="table-wrap collapse-mobile">
          <table className="data">
            <thead>
              <tr>
                <th>Priority</th>
                <th>Alert</th>
                <th>Person</th>
                <th>Working at</th>
                <th>Days</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted">
                    No alerts in this filter
                  </td>
                </tr>
              )}
              {filtered.slice(0, 50).map((a) => (
                <tr key={a.id}>
                  <td>
                    <span
                      className={`pill ${
                        a.kind === 'overdue'
                          ? 'pill-red'
                          : a.kind === 'urgent'
                            ? 'pill-orange'
                            : a.kind === 'action'
                              ? 'pill-amber'
                              : 'pill-grey'
                      }`}
                    >
                      {a.kind}
                    </span>
                  </td>
                  <td>{a.text}</td>
                  <td>
                    {a.empId ? (
                      <button type="button" className="linkish" onClick={() => onOpenEmployee(a.empId!)}>
                        {a.empName}
                      </button>
                    ) : (
                      a.empName
                    )}
                  </td>
                  <td>{a.work}</td>
                  <td>{a.days ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </>
      )}

      {isOwner && terminate &&
        createPortal(
          <div className="dialog" role="dialog" aria-modal="true" onClick={() => setTerminate(null)}>
            <div className="dialog-card dialog-card--form term-popup" onClick={(e) => e.stopPropagation()}>
              <div className="dialog-form-head">
                <div>
                  <h3 style={{ margin: 0 }}>Terminate employment</h3>
                  <p className="muted" style={{ margin: '0.2rem 0 0' }}>Owner-only · marks staff as Left</p>
                </div>
                <button type="button" className="btn" onClick={() => setTerminate(null)}>
                  Close
                </button>
              </div>
              <div className="dialog-form-body">
            <div className="stack leave-form-wrap">
              {termErr && (
                <div className="error-box" role="alert">
                  {termErr}
                </div>
              )}
              <div className="leave-doc">
                <div className="leave-doc-accent" />
                <header className="leave-doc-head">
                  <div>
                    <div className="leave-doc-company">
                      {(termEmp?.work || termEmp?.spons || 'Group of Companies').toUpperCase()}
                    </div>
                    <div className="leave-doc-sub">Human Resources Department</div>
                    <h2 className="leave-doc-title">EMPLOYMENT TERMINATION FORM</h2>
                  </div>
                  <div className="leave-doc-meta">
                    <div>
                      <span>Ref</span> {terminate.ref}
                    </div>
                    <div>
                      <span>Date</span> {today}
                    </div>
                  </div>
                </header>

                <section className="leave-sec">
                  <h3>1. Employee</h3>
                  <label>
                    Employee
                    <select
                      value={terminate.emp}
                      onChange={(e) => {
                        const emp = employees.find((x) => x.code === e.target.value);
                        setTerminate({
                          ...terminate,
                          emp: e.target.value,
                          empName: emp?.name || '',
                        });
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
                  {termEmp && (
                    <div className="leave-fields" style={{ marginTop: '0.75rem' }}>
                      <div>
                        <span>Title</span>
                        <strong>{termEmp.title || '—'}</strong>
                      </div>
                      <div>
                        <span>Company</span>
                        <strong>{termEmp.work || termEmp.spons || '—'}</strong>
                      </div>
                      <div>
                        <span>Joined</span>
                        <strong>{termEmp.hire || '—'}</strong>
                      </div>
                      <div>
                        <span>Status</span>
                        <strong>{termEmp.cat}</strong>
                      </div>
                    </div>
                  )}
                </section>

                <section className="leave-sec">
                  <h3>2. Termination details</h3>
                  <div className="form-grid">
                    <label>
                      Last working day
                      <input
                        type="date"
                        value={terminate.lastDay}
                        onChange={(e) => {
                          const lastDay = e.target.value;
                          const start = new Date(`${today}T12:00:00`);
                          const end = new Date(`${lastDay}T12:00:00`);
                          const noticeDays = Number.isNaN(end.getTime())
                            ? terminate.noticeDays
                            : Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000));
                          setTerminate({ ...terminate, lastDay, noticeDays });
                        }}
                      />
                    </label>
                    <label>
                      Days still to work
                      <input
                        type="number"
                        min={0}
                        value={terminate.noticeDays ?? ''}
                        onChange={(e) =>
                          setTerminate({
                            ...terminate,
                            noticeDays: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                          })
                        }
                      />
                    </label>
                    <label>
                      Contact number
                      <input
                        value={terminate.contact || ''}
                        onChange={(e) => setTerminate({ ...terminate, contact: e.target.value })}
                      />
                    </label>
                    <label>
                      Handover finished
                      <FieldSelect
                        value={terminate.handoverStatus || ''}
                        placeholder="Select…"
                        options={[
                          { value: 'Finished', label: 'Finished' },
                          { value: 'In progress', label: 'In progress' },
                          { value: 'Not finished', label: 'Not finished' },
                        ]}
                        onChange={(handoverStatus) => setTerminate({ ...terminate, handoverStatus })}
                      />
                    </label>
                    <label>
                      Handover to
                      <EmployeePicker
                        employees={employees}
                        value={terminate.cover || ''}
                        excludeCode={terminate.emp}
                        onChange={(code, name) =>
                          setTerminate({ ...terminate, cover: code, coverName: name })
                        }
                      />
                    </label>
                    <label>
                      Responsible after they leave
                      <EmployeePicker
                        employees={employees}
                        value={terminate.responsible || ''}
                        excludeCode={terminate.emp}
                        onChange={(code, name) =>
                          setTerminate({ ...terminate, responsible: code, responsibleName: name })
                        }
                      />
                    </label>
                  </div>
                  <div className="form-grid">
                    <label>
                      Reason (required)
                      <textarea
                        rows={2}
                        value={terminate.reason || ''}
                        onChange={(e) => setTerminate({ ...terminate, reason: e.target.value })}
                        placeholder="Why is employment ending?"
                      />
                    </label>
                    <label>
                      Handover notes
                      <textarea
                        rows={2}
                        value={terminate.handover || ''}
                        onChange={(e) => setTerminate({ ...terminate, handover: e.target.value })}
                      />
                    </label>
                  </div>
                </section>

                <section className="leave-sec">
                  <h3>3. Effect</h3>
                  <p className="leave-decl">
                    Confirming marks this employee as <strong>Left</strong> with reason{' '}
                    <strong>Terminated</strong>. They work{' '}
                    <strong>{terminate.noticeDays ?? '—'} days</strong> until {terminate.lastDay}. Handover is{' '}
                    <strong>{terminate.handoverStatus || 'not set'}</strong>
                    {terminate.responsibleName ? (
                      <>
                        . <strong>{terminate.responsibleName}</strong> is responsible for the work after they leave.
                      </>
                    ) : (
                      '.'
                    )}{' '}
                    Owner-only — no manager or HR approval needed.
                  </p>
                </section>
              </div>
            </div>
              </div>
              <div className="dialog-form-foot row">
                <button type="button" className="btn" onClick={() => setTerminate(null)}>
                  Cancel
                </button>
                <div className="row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      if (!termEmp) {
                        setTermErr('Choose an employee first');
                        return;
                      }
                      downloadSeparationPdf(terminate, termEmp);
                    }}
                  >
                    Download PDF
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    disabled={termSaving}
                    onClick={() => void confirmTermination()}
                  >
                    {termSaving ? 'Saving…' : 'Confirm termination'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
