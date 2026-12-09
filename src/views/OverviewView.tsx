import { useMemo } from 'react';
import { useData } from '../context/DataContext';
import { TRACKED_STATUSES } from '../types';
import { visaStatus } from '../lib/visa';

export function OverviewView() {
  const { employees, config } = useData();
  const active = employees.filter((e) => !e.archived);

  const working = active.filter((e) => e.cat === 'Active' || e.cat === 'Remote Contract');
  const payrollTotal = working
    .filter((e) => e.payroll === 'Yes' && (e.cur || 'AED') === 'AED')
    .reduce((s, e) => s + (Number(e.sal) || 0), 0);

  const byStatus = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of active) m[e.cat] = (m[e.cat] || 0) + 1;
    return m;
  }, [active]);

  const byCompany = useMemo(() => {
    const names = new Set<string>();
    for (const e of active) {
      if (e.work) names.add(e.work);
      if (e.spons) names.add(e.spons);
    }
    return [...names].sort().map((company) => {
      const workingHere = active.filter((e) => e.work === company && (e.cat === 'Active' || e.cat === 'Remote Contract')).length;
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
      const leaversNc = active.filter((e) => e.spons === company && e.cat === 'Left' && e.cancel === 'Not Cancelled').length;
      const payroll = active
        .filter((e) => e.work === company && e.payroll === 'Yes' && (e.cur || 'AED') === 'AED' && (e.cat === 'Active' || e.cat === 'Remote Contract'))
        .reduce((s, e) => s + (Number(e.sal) || 0), 0);
      return { company, workingHere, valid, expired, leaversNc, payroll };
    });
  }, [active, config.th]);

  const byExch = useMemo(() => {
    const m = new Map<string, { n: number; aed: number }>();
    for (const e of working.filter((x) => x.payroll === 'Yes' && (x.cur || 'AED') === 'AED')) {
      const k = e.exch || 'Not set yet';
      const cur = m.get(k) || { n: 0, aed: 0 };
      cur.n += 1;
      cur.aed += Number(e.sal) || 0;
      m.set(k, cur);
    }
    return [...m.entries()].sort((a, b) => b[1].aed - a[1].aed);
  }, [working]);

  const byNat = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of working) {
      const k = e.nat || 'Unknown';
      m.set(k, (m.get(k) || 0) + 1);
    }
    const max = Math.max(1, ...m.values());
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([nat, n]) => ({ nat, n, pct: (n / max) * 100 }));
  }, [working]);

  return (
    <div className="stack">
      <div>
        <h2 className="display" style={{ fontSize: '1.8rem' }}>
          {working.length} people working across the group · AED {payrollTotal.toLocaleString()} monthly payroll
        </h2>
        <p className="muted">{Object.entries(byStatus).map(([k, v]) => `${v} ${k}`).join(' · ')}</p>
      </div>

      <div className="panel stack">
        <h3>By company</h3>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Company</th>
                <th>Working here</th>
                <th>Valid visas on it</th>
                <th>Expired visas</th>
                <th>Leavers not cancelled</th>
                <th>Monthly payroll AED</th>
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
      </div>

      <div className="panel stack">
        <h3>Payroll by exchange house / bank</h3>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Channel</th>
                <th>Employees</th>
                <th>Monthly AED</th>
              </tr>
            </thead>
            <tbody>
              {byExch.map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v.n}</td>
                  <td>{v.aed.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel stack">
        <h3>Working staff by nationality</h3>
        {byNat.map((r) => (
          <div key={r.nat} className="stack" style={{ gap: '0.25rem' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>{r.nat}</span>
              <span className="muted">{r.n}</span>
            </div>
            <div className="bar">
              <span style={{ width: `${r.pct}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
