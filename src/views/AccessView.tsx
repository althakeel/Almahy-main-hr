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

      <div className="panel stack">
        <h3>Web attendance (phone / any browser)</h3>
        <p className="muted" style={{ margin: 0 }}>
          Light check-in / check-out page for staff who are not on a Windows PC. Same desk login. Punches show as
          Manual on Attendance.
        </p>
        <div className="row">
          <a className="btn primary" href="/attend" target="_blank" rel="noreferrer">
            Open web attendance
          </a>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: '0.9rem' }}>
          Share <code>/attend</code> with staff — they can also add it to their phone home screen.
        </p>
      </div>

      <div className="panel stack">
        <h3>PC attendance app (light)</h3>
        <p className="muted" style={{ margin: 0 }}>
          Small background app for staff Windows PCs. Install once as Administrator — it auto check-in / check-out
          with no heavy UI. Punches show as Computer on Attendance.
        </p>
        <div className="row">
          <a className="btn primary" href="/downloads/AlmahyAttendance-Setup.zip" download>
            Download PC attendance app
          </a>
        </div>
        <ol className="muted" style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li>Download and unzip on the staff PC</li>
          <li>Right-click <strong>Install-Admin.bat</strong> → Run as administrator</li>
          <li>Enter that staff member&apos;s desk email + password</li>
          <li>Done — it runs hidden at every Windows login</li>
        </ol>
      </div>

      <InviteStaffPanel />
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Staff name</th>
              <th>Login email</th>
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
                    {linked ? (
                      <>
                        <strong>{linked.name}</strong>
                        <div className="muted">{linked.code}</div>
                      </>
                    ) : (
                      <span className="muted">Not linked yet</span>
                    )}
                  </td>
                  <td>
                    <div>{u.email}</div>
                    {u.displayName ? <div className="muted">Google: {u.displayName}</div> : null}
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
