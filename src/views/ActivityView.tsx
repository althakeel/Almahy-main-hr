import { useData } from '../context/DataContext';

export function ActivityView() {
  const { audit, users } = useData();
  const nameOf = (uid: string) => users.find((u) => u.uid === uid)?.displayName || uid;

  return (
    <div className="stack">
      <h2>Activity</h2>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>Action</th>
              <th>Record</th>
              <th>Changes</th>
            </tr>
          </thead>
          <tbody>
            {audit.map((a) => (
              <tr key={a.id}>
                <td>{a.at}</td>
                <td>{nameOf(a.by)}</td>
                <td>{a.action}</td>
                <td>
                  {a.name || a.path}
                  <div className="muted">{a.path}</div>
                </td>
                <td>
                  {(a.changes || []).slice(0, 8).map((c, i) => (
                    <div key={i}>
                      {c.field}: {String(c.from ?? '—')} → {String(c.to ?? '—')}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
