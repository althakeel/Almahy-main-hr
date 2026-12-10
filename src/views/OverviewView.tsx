import { useMemo } from 'react';
import { useData } from '../context/DataContext';
import { TRACKED_STATUSES } from '../types';
import { visaStatus } from '../lib/visa';
import { RankChart, DonutChart, HBarChart, type ChartSlice } from '../components/Charts';

const SERIES = ['#e65747', '#90dcca', '#f5c46b', '#7c5c9c', '#4fb5a3', '#ff8a7a', '#5b8def', '#e0a83f', '#2bbbad', '#ff6b9d'];

export function OverviewView() {
  const { employees, config } = useData();
  const active = employees.filter((e) => !e.archived);
  const working = active.filter((e) => e.cat === 'Active' || e.cat === 'Remote Contract');
  const payrollTotal = working
    .filter((e) => e.payroll === 'Yes' && (e.cur || 'AED') === 'AED')
    .reduce((s, e) => s + (Number(e.sal) || 0), 0);

  const byStatus: ChartSlice[] = useMemo(() => {
    const order = ['Active', 'Remote Contract', 'Visa Only (not working)', 'Visa Cancelled', 'Left'];
    const colors: Record<string, string> = {
      Active: '#90dcca',
      'Remote Contract': '#4fb5a3',
      'Visa Only (not working)': '#f5c46b',
      'Visa Cancelled': '#e65747',
      Left: '#c5bbb4',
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

  const byCompany = useMemo(() => {
    const names = new Set<string>();
    for (const e of active) {
      if (e.work) names.add(e.work);
      if (e.spons) names.add(e.spons);
    }
    return [...names].sort().map((company) => {
      const workingHere = active.filter(
        (e) => e.work === company && (e.cat === 'Active' || e.cat === 'Remote Contract'),
      ).length;
      const sponsored = active.filter(
        (e) =>
          e.spons === company &&
          TRACKED_STATUSES.includes(e.cat as (typeof TRACKED_STATUSES)[number]),
      );
      const valid = sponsored.filter((e) => {
        const s = visaStatus(e, config.th);
        return s === 'Valid' || s === 'Urgent' || s === 'Expiring soon';
      }).length;
      const expired = sponsored.filter((e) => visaStatus(e, config.th) === 'Expired').length;
      const leaversNc = active.filter(
        (e) => e.spons === company && e.cat === 'Left' && e.cancel === 'Not Cancelled',
      ).length;
      const payroll = active
        .filter(
          (e) =>
            e.work === company &&
            e.payroll === 'Yes' &&
            (e.cur || 'AED') === 'AED' &&
            (e.cat === 'Active' || e.cat === 'Remote Contract'),
        )
        .reduce((s, e) => s + (Number(e.sal) || 0), 0);
      return { company, workingHere, valid, expired, leaversNc, payroll };
    });
  }, [active, config.th]);

  const companyBars: ChartSlice[] = byCompany
    .filter((r) => r.workingHere > 0)
    .sort((a, b) => b.workingHere - a.workingHere)
    .slice(0, 8)
    .map((r, i) => ({
      label: r.company.length > 16 ? `${r.company.slice(0, 14)}…` : r.company,
      value: r.workingHere,
      color: SERIES[i % SERIES.length],
    }));

  const byNat: ChartSlice[] = useMemo(() => {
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

  return (
    <div className="board">
      <section className="board-hero" style={{ minHeight: 140 }}>
        <div className="board-hero-metrics">
          <div className="board-hero-metric">
            <strong>{working.length}</strong>
            <em>Working</em>
          </div>
          <div className="board-hero-metric">
            <strong>{payrollTotal >= 1000 ? `${Math.round(payrollTotal / 1000)}k` : payrollTotal}</strong>
            <em>Payroll (AED)</em>
          </div>
          <div className="board-hero-metric">
            <strong>{active.length}</strong>
            <em>In register</em>
          </div>
        </div>
      </section>

      <div className="board-row board-row--2">
        <section className="board-card board-card--grow">
          <h3>Headcount by company</h3>
          <RankChart items={companyBars} />
        </section>
        <section className="board-card">
          <h3>Status</h3>
          <DonutChart slices={byStatus} size={200} thickness={36} centerLabel={String(active.length)} centerSub="staff" />
        </section>
      </div>

      <section className="board-card">
        <h3>Nationality</h3>
        <HBarChart items={byNat} />
      </section>

      <section className="board-card">
        <h3>Company detail</h3>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Company</th>
                <th>Working</th>
                <th>Valid visas</th>
                <th>Expired</th>
                <th>Leavers NC</th>
                <th>Payroll AED</th>
              </tr>
            </thead>
            <tbody>
              {byCompany.map((r) => (
                <tr key={r.company}>
                  <td>{r.company}</td>
                  <td>{r.workingHere}</td>
                  <td>{r.valid}</td>
                  <td className={r.expired ? 'warn' : ''}>{r.expired}</td>
                  <td>{r.leaversNc}</td>
                  <td>{r.payroll.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
