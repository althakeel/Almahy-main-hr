import { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { deleteQuota, saveQuota } from '../lib/firestore';
import type { Quota } from '../types';
import { TRACKED_STATUSES } from '../types';
import { visaStatus } from '../lib/visa';

export function QuotasView() {
  const { user, isOwner } = useAuth();
  const { quotas, employees, config } = useData();
  const [editing, setEditing] = useState<Quota | null>(null);

  const rows = useMemo(() => {
    return quotas
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((q) => {
        const used = employees.filter((e) => {
          if (e.archived) return false;
          if (e.spons !== q.company) return false;
          if (TRACKED_STATUSES.includes(e.cat as (typeof TRACKED_STATUSES)[number])) {
            const s = visaStatus(e, config.th);
            return s === 'Valid' || s === 'Urgent' || s === 'Expiring soon' || s === 'Expired';
          }
          if (e.cat === 'Left' && e.cancel === 'Not Cancelled') return true;
          return false;
        }).length;
        const remaining = q.total - used;
        return { q, used, remaining };
      });
  }, [quotas, employees, config.th]);

  return (
    <div className="stack">
      <div className="toolbar">
        {isOwner && (
          <button
            type="button"
            className="btn primary"
            onClick={() => setEditing({ licence: '', company: '', total: 0 })}
          >
            + Add quota
          </button>
        )}
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Licence</th>
              <th>Register name</th>
              <th>Total</th>
              <th>Used</th>
              <th>Remaining</th>
              <th>Cost / notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ q, used, remaining }) => (
              <tr key={q.id}>
                <td>
                  {isOwner ? (
                    <button type="button" className="linkish" onClick={() => setEditing({ ...q })}>
                      {q.licence}
                    </button>
                  ) : (
                    q.licence
                  )}
                </td>
                <td>{q.company}</td>
                <td>{q.total}</td>
                <td>{used}</td>
                <td className={remaining < 0 ? 'warn' : ''}>{remaining}</td>
                <td style={{ whiteSpace: 'pre-wrap' }}>{[q.cost, q.notes].filter(Boolean).join('\n')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SideSheet open={!!editing && isOwner} title="Visa quota" onClose={() => setEditing(null)}>
        {editing && (
          <div className="stack">
            <label>
              Licence name
              <input value={editing.licence} onChange={(e) => setEditing({ ...editing, licence: e.target.value })} />
            </label>
            <label>
              Register company name
              <select value={editing.company} onChange={(e) => setEditing({ ...editing, company: e.target.value })}>
                <option value="">—</option>
                {config.lists.companies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Total quota
              <input
                type="number"
                value={editing.total}
                onChange={(e) => setEditing({ ...editing, total: Number(e.target.value) })}
              />
            </label>
            <label>
              Cost
              <textarea value={editing.cost || ''} onChange={(e) => setEditing({ ...editing, cost: e.target.value })} />
            </label>
            <label>
              Notes
              <textarea value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </label>
            <div className="row">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  if (!user) return;
                  void saveQuota(editing, user.uid).then(() => setEditing(null));
                }}
              >
                Save
              </button>
              {editing.id && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    if (!user || !editing.id) return;
                    void deleteQuota(editing.id, user.uid, editing.licence).then(() => setEditing(null));
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        )}
      </SideSheet>
    </div>
  );
}
