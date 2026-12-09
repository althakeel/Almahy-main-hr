import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { linkEmployeeLogin, setUserRole, unlinkEmployeeLogin } from '../lib/firestore';
import { isSuperAdminEmail } from '../lib/admins';
import { InviteStaffPanel } from '../components/InviteStaffPanel';

export function AccessView() {
  const { user, isOwner } = useAuth();
  const { users, employees } = useData();
  const [busy, setBusy] = useState<string | null>(null);

  const withoutAccess = employees.filter(
    (e) => !e.archived && (e.cat === 'Active' || e.cat === 'Remote Contract') && !e.uid,
  );

  return (
    <div className="stack">
      <p className="page-kicker">Access</p>
      <h2>Staff access</h2>
      <InviteStaffPanel />
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Login</th>
              <th>First opened</th>
              <th>Last seen</th>
              <th>Role</th>
              <th>Link employee</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const linked = employees.find((e) => e.uid === u.uid);
              return (
                <tr key={u.uid}>
                  <td>
                    <div>{u.displayName}</div>
                    <div className="muted">{u.email}</div>
                  </td>
                  <td>{u.createdAt?.slice(0, 10)}</td>
                  <td>{(u as { seenAt?: string }).seenAt?.slice(0, 19) || '—'}</td>
                  <td>
                    {isOwner && !isSuperAdminEmail(u.email) ? (
                      <select
                        value={u.role}
                        onChange={(e) => {
                          if (!user) return;
                          void setUserRole(u.uid, e.target.value as typeof u.role, user.uid);
                        }}
                      >
                        <option value="none">No access</option>
                        <option value="employee">Employee</option>
                        <option value="hr">HR</option>
                        <option value="owner">Owner</option>
                      </select>
                    ) : (
                      <span>
                        {u.role}
                        {isSuperAdminEmail(u.email) ? ' · Super admin' : ''}
                      </span>
                    )}
                  </td>
                  <td>
                    <select
                      value={linked?.code || ''}
                      disabled={busy === u.uid}
                      onChange={(e) => {
                        if (!user) return;
                        const code = e.target.value;
                        setBusy(u.uid);
                        const run = async () => {
                          if (!code) {
                            if (linked) await unlinkEmployeeLogin(linked.code, user.uid, linked.name);
                          } else {
                            const emp = employees.find((x) => x.code === code);
                            if (emp) await linkEmployeeLogin(code, u.uid, user.uid, emp.name);
                          }
                          setBusy(null);
                        };
                        void run();
                      }}
                    >
                      <option value="">— Waiting —</option>
                      {employees
                        .filter((e) => !e.archived && (!e.uid || e.uid === u.uid))
                        .map((e) => (
                          <option key={e.code} value={e.code}>
                            {e.code} · {e.name}
                          </option>
                        ))}
                    </select>
                  </td>
                  <td>
                    <span className={`pill ${linked ? 'pill-green' : 'pill-amber'}`}>
                      {linked ? 'Linked' : 'Waiting'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="panel stack">
        <h3>{withoutAccess.length} current staff without access</h3>
        <p className="muted">
          Share the app URL and ask them to sign in with Google. Then link their login here. Employees cannot link
          themselves.
        </p>
        <ul>
          {withoutAccess.map((e) => (
            <li key={e.code}>
              {e.code} · {e.name}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
