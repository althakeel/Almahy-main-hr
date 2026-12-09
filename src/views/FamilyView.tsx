import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { deleteFamily, saveFamily } from '../lib/firestore';
import type { FamilyMember } from '../types';
import { daysLeft } from '../lib/dates';

export function FamilyView() {
  const { user, isOwner } = useAuth();
  const { family, config } = useData();
  const [editing, setEditing] = useState<FamilyMember | null>(null);

  return (
    <div className="stack">
      <div className="toolbar">
        <button
          type="button"
          className="btn primary"
          onClick={() => setEditing({ name: '', principal: '', rel: 'Spouse' })}
        >
          + Add family member
        </button>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Principal</th>
              <th>Relation</th>
              <th>Nationality</th>
              <th>Birth</th>
              <th>Visa expiry</th>
              <th>Days</th>
            </tr>
          </thead>
          <tbody>
            {family
              .slice()
              .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
              .map((f) => (
                <tr key={f.id}>
                  <td>
                    <button type="button" className="linkish" onClick={() => setEditing({ ...f })}>
                      {f.name}
                    </button>
                  </td>
                  <td>{f.principal}</td>
                  <td>{f.rel}</td>
                  <td>{f.nat}</td>
                  <td>{f.birth}</td>
                  <td>{f.vexp}</td>
                  <td>{daysLeft(f.vexp) ?? ''}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <SideSheet open={!!editing} title="Family member" onClose={() => setEditing(null)}>
        {editing && (
          <div className="stack">
            <div className="form-grid">
              <label>
                Name
                <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </label>
              <label>
                Principal
                <input value={editing.principal} onChange={(e) => setEditing({ ...editing, principal: e.target.value })} />
              </label>
              <label>
                Relation
                <select value={editing.rel} onChange={(e) => setEditing({ ...editing, rel: e.target.value })}>
                  {['Principal', 'Spouse', 'Child', 'Parent', 'Other'].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label>
                Sex
                <input value={editing.sex || ''} onChange={(e) => setEditing({ ...editing, sex: e.target.value })} />
              </label>
              <label>
                Birth
                <input type="date" value={editing.birth || ''} onChange={(e) => setEditing({ ...editing, birth: e.target.value })} />
              </label>
              <label>
                Nationality
                <input value={editing.nat || ''} onChange={(e) => setEditing({ ...editing, nat: e.target.value })} />
              </label>
              <label>
                Emirate
                <input value={editing.emirate || ''} onChange={(e) => setEditing({ ...editing, emirate: e.target.value })} />
              </label>
              <label>
                Visa expiry
                <input type="date" value={editing.vexp || ''} onChange={(e) => setEditing({ ...editing, vexp: e.target.value })} />
              </label>
            </div>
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
                  void saveFamily(editing, user.uid).then(() => setEditing(null));
                }}
              >
                Save
              </button>
              {isOwner && editing.id && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    if (!user || !editing.id) return;
                    void deleteFamily(editing.id, user.uid, editing.name).then(() => setEditing(null));
                  }}
                >
                  Delete
                </button>
              )}
            </div>
            <p className="muted">Visa alerts use the early window of {config.th.warn} days.</p>
          </div>
        )}
      </SideSheet>
    </div>
  );
}
