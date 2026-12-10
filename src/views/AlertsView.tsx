import { useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { buildAlerts, visaStatus } from '../lib/visa';
import { SheetImportPanel } from '../components/SheetImportPanel';
import { RankChart, DonutChart, HBarChart, type ChartSlice } from '../components/Charts';
import { TRACKED_STATUSES } from '../types';
import { todayISO } from '../lib/dates';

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

export function AlertsView({ onOpenEmployee }: { onOpenEmployee: (code: string) => void }) {
  const { isOwner } = useAuth();
  const { employees, family, leaves, staffReqs, separations, resignReqs, config } = useData();
  const [filter, setFilter] = useState<'all' | 'overdue' | 'action' | 'urgent' | 'soon'>('all');

  const today = todayISO();
  const active = useMemo(() => employees.filter((e) => !e.archived), [employees]);
  const working = useMemo(
    () => active.filter((e) => e.cat === 'Active' || e.cat === 'Remote Contract'),
    [active],
  );
  const leftCount = active.filter((e) => e.cat === 'Left').length;

  const alerts = useMemo(
    () => buildAlerts(employees, family, leaves, staffReqs, config),
    [employees, family, leaves, staffReqs, config],
  );

  const expired = alerts.filter((a) => a.kind === 'overdue').length;
  const filtered = filter === 'all' ? alerts : alerts.filter((a) => a.kind === filter);
  const emptyRegister = employees.length === 0;

  const payrollTotal = working
    .filter((e) => e.payroll === 'Yes' && (e.cur || 'AED') === 'AED')
    .reduce((s, e) => s + (Number(e.sal) || 0), 0);

  const onLeaveToday = leaves.filter(
    (l) => l.status === 'Approved' && l.start <= today && l.end >= today,
  ).length;
  const leavePending = leaves.filter((l) => l.status === 'Requested').length;
  const leaveApproved = leaves.filter((l) => l.status === 'Approved').length;
  const leaveRejected = leaves.filter((l) => l.status === 'Rejected').length;
  const resignPending =
    resignReqs.filter((r) => r.req.status === 'Submitted').length +
    separations.filter((s) => s.status === 'Requested').length;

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
      {isOwner && emptyRegister && <SheetImportPanel compact />}

      <div className="board-top">
        <section className="board-hero">
          <svg className="board-hero-wave" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden>
            <path d="M0 80 C80 40 140 110 220 70 C300 30 360 95 440 55 C500 30 560 70 600 50 L600 120 L0 120 Z" fill="rgba(255,255,255,0.22)" />
            <path d="M0 95 C100 55 160 115 250 85 C340 55 400 110 490 80 C540 65 580 85 600 75 L600 120 L0 120 Z" fill="rgba(255,248,232,0.28)" />
          </svg>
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
            className="board-mini board-mini--coral"
            onClick={() => setFilter(filter === 'overdue' ? 'all' : 'overdue')}
          >
            <span className="board-mini-icon">
              <CalIcon />
            </span>
            <div>
              <strong>{expired}</strong>
              <b>Expired</b>
              <em>Visas / docs</em>
            </div>
          </button>
          <div className="board-mini board-mini--mint">
            <span className="board-mini-icon">
              <PlaneIcon />
            </span>
            <div>
              <strong>{onLeaveToday}</strong>
              <b>On leave</b>
              <em>Today</em>
            </div>
          </div>
          <div className="board-mini board-mini--gold">
            <span className="board-mini-icon">
              <DocIcon />
            </span>
            <div>
              <strong>{leavePending}</strong>
              <b>Pending leave</b>
              <em>Requests</em>
            </div>
          </div>
          <div className="board-mini board-mini--soft">
            <span className="board-mini-icon">
              <DoorIcon />
            </span>
            <div>
              <strong>{resignPending}</strong>
              <b>Exit queue</b>
              <em>Resign / terminate</em>
            </div>
          </div>
        </div>
      </div>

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
    </div>
  );
}
