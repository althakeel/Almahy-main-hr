import { useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { buildAlerts } from '../lib/visa';
import { SheetImportPanel } from '../components/SheetImportPanel';

export function AlertsView({ onOpenEmployee }: { onOpenEmployee: (code: string) => void }) {
  const { isOwner } = useAuth();
  const { employees, family, leaves, staffReqs, config } = useData();
  const [filter, setFilter] = useState<'all' | 'overdue' | 'action' | 'urgent' | 'soon'>('all');

  const alerts = useMemo(
    () => buildAlerts(employees, family, leaves, staffReqs, config),
    [employees, family, leaves, staffReqs, config],
  );

  const expired = alerts.filter((a) => a.kind === 'overdue').length;
  const filtered = filter === 'all' ? alerts : alerts.filter((a) => a.kind === filter);
  const emptyRegister = employees.length === 0;

  return (
    <div className="stack">
      {isOwner && emptyRegister && <SheetImportPanel compact />}
      <div>
        <p className="page-kicker">Visa & compliance</p>
        <div className="hero-num">{expired}</div>
        <p className="muted">
          expired right now · {alerts.length} open alerts · visa alerts start {config.th.warn} days
          ahead, passports {config.th.pass}
        </p>
      </div>
      <div className="grid-cards">
        {(
          [
            ['overdue', 'Overdue'],
            ['action', 'Action needed'],
            ['urgent', `Within ${config.th.urg} days`],
            ['soon', 'Coming up'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className="stat-card"
            style={{ textAlign: 'left', cursor: 'pointer', borderColor: filter === k ? 'var(--accent)' : undefined }}
            onClick={() => setFilter(filter === k ? 'all' : k)}
          >
            <div className="muted">{label}</div>
            <div className="n">{alerts.filter((a) => a.kind === k).length}</div>
          </button>
        ))}
      </div>
      <div className="table-wrap collapse-mobile">
        <table className="data">
          <thead>
            <tr>
              <th>Priority</th>
              <th>Alert</th>
              <th>Person</th>
              <th>Status</th>
              <th>Working at</th>
              <th>Sponsor</th>
              <th>Days</th>
              <th>Mobile</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((a) => (
              <tr key={a.id}>
                <td>
                  <span className={`pill ${a.kind === 'overdue' ? 'pill-red' : a.kind === 'urgent' ? 'pill-orange' : a.kind === 'action' ? 'pill-amber' : 'pill-grey'}`}>
                    {a.kind}
                  </span>
                </td>
                <td>{a.text}</td>
                <td>
                  {a.empId ? (
                    <button type="button" className="linkish" onClick={() => onOpenEmployee(a.empId!)}>
                      {a.empName} <span className="muted">{a.code}</span>
                    </button>
                  ) : (
                    a.empName
                  )}
                </td>
                <td>{a.cat}</td>
                <td>{a.work}</td>
                <td>{a.spons}</td>
                <td>{a.days ?? ''}</td>
                <td>{a.mobile}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mobile-cards">
        {filtered.map((a) => (
          <div key={a.id} className="mobile-card stack">
            <span className={`pill ${a.kind === 'overdue' ? 'pill-red' : 'pill-orange'}`}>{a.kind}</span>
            <strong>{a.text}</strong>
            <div>{a.empName}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
