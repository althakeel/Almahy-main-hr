import { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { linkEmployeeLogin, setUserRole, unlinkEmployeeLogin } from '../lib/firestore';
import { isSuperAdminEmail } from '../lib/admins';
import { InviteStaffPanel } from '../components/InviteStaffPanel';

type PwApi = {
  ok?: boolean;
  created?: boolean;
  emailed?: boolean;
  error?: string;
  gmail?: string;
  mailto?: string;
};

function genPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 10; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function AccessView() {
  const { user, profile, isOwner, canEditHr } = useAuth();
  const { users, employees } = useData();
  const [busy, setBusy] = useState<string | null>(null);
  const [pwEmail, setPwEmail] = useState('');
  const [pwPass, setPwPass] = useState('');
  const [pwName, setPwName] = useState('');
  const [pwSend, setPwSend] = useState(true);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNote, setPwNote] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [pwLinks, setPwLinks] = useState<{ gmail?: string; mailto?: string } | null>(null);
  const [rowPw, setRowPw] = useState<Record<string, string>>({});

  const withoutAccess = employees.filter(
    (e) => !e.archived && (e.cat === 'Active' || e.cat === 'Remote Contract') && !e.uid,
  );

  const staffChoices = useMemo(
    () =>
      employees
        .filter((e) => !e.archived)
        .map((e) => ({
          code: e.code,
          name: e.name,
          email: (e.mail_c || e.mail_p || '').trim().toLowerCase(),
        }))
        .filter((e) => e.email)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees],
  );

  const setPasswordFor = async (input: {
    email: string;
    password: string;
    empName?: string;
    sendEmail: boolean;
  }) => {
    setPwErr(null);
    setPwNote(null);
    setPwLinks(null);
    const email = input.email.trim().toLowerCase();
    const password = input.password.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setPwErr('Enter a valid login email');
      return;
    }
    if (password.length < 6) {
      setPwErr('Password must be at least 6 characters');
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch('/api/employee-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          empName: input.empName,
          sendEmail: input.sendEmail,
          sentBy: profile?.displayName || profile?.email || user?.email || 'HR',
        }),
      });
      const raw = await res.text();
      let data: PwApi = {};
      try {
        data = JSON.parse(raw) as PwApi;
      } catch {
        setPwErr(
          res.status === 404
            ? 'Password API not on this deploy yet — wait for Vercel, or add FIREBASE_SERVICE_ACCOUNT_JSON.'
            : `Password API returned HTML (${res.status}). Add FIREBASE_SERVICE_ACCOUNT_JSON on Vercel and redeploy.`,
        );
        return;
      }
      if (!res.ok || !data.ok) {
        setPwErr(data.error || 'Could not set password');
        return;
      }
      const action = data.created ? 'created' : 'reset';
      if (data.emailed) {
        setPwNote(`Password ${action} for ${email} and emailed.`);
      } else {
        setPwNote(
          `Password ${action} for ${email}.${data.error ? ` Email not sent: ${data.error}` : ''}`,
        );
        setPwLinks({ gmail: data.gmail, mailto: data.mailto });
      }
    } catch (e) {
      setPwErr(e instanceof Error ? e.message : 'Could not set password');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="stack">
      <p className="page-kicker">Access</p>
      <h2>Staff access</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Desk login is controlled in Firebase (invitations + role on each user). The Google Sheet is only for
        importing the staff register — it is not what opens the app.
      </p>

      {canEditHr && (
        <div className="panel stack" id="reset-password">
          <h3>Reset / give password</h3>
          <p className="muted" style={{ margin: 0 }}>
            Create or reset an employee email/password login, then email them the new password.
          </p>
          {pwErr ? (
            <div className="error-box" role="alert">
              {pwErr}
            </div>
          ) : null}
          {pwNote ? (
            <div className="status-banner" role="status">
              {pwNote}
              {pwLinks?.gmail || pwLinks?.mailto ? (
                <span className="row" style={{ marginTop: '0.5rem', gap: '0.5rem' }}>
                  {pwLinks.gmail ? (
                    <a className="btn" href={pwLinks.gmail} target="_blank" rel="noreferrer">
                      Open in Gmail
                    </a>
                  ) : null}
                  {pwLinks.mailto ? (
                    <a className="btn" href={pwLinks.mailto}>
                      Open mail app
                    </a>
                  ) : null}
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="form-grid">
            <label>
              Staff (optional)
              <select
                value=""
                disabled={pwBusy}
                onChange={(e) => {
                  const code = e.target.value;
                  const row = staffChoices.find((x) => x.code === code);
                  if (!row) return;
                  setPwEmail(row.email);
                  setPwName(row.name);
                  if (!pwPass) setPwPass(genPassword());
                }}
              >
                <option value="">Pick from register…</option>
                {staffChoices.map((e) => (
                  <option key={e.code} value={e.code}>
                    {e.name} · {e.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Login email
              <input
                type="email"
                value={pwEmail}
                disabled={pwBusy}
                placeholder="staff@email.com"
                onChange={(e) => setPwEmail(e.target.value)}
              />
            </label>
            <label>
              New password
              <input
                type="text"
                value={pwPass}
                disabled={pwBusy}
                placeholder="At least 6 characters"
                autoComplete="off"
                onChange={(e) => setPwPass(e.target.value)}
              />
            </label>
            <label>
              Staff name (for email)
              <input
                value={pwName}
                disabled={pwBusy}
                placeholder="Optional"
                onChange={(e) => setPwName(e.target.value)}
              />
            </label>
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <label className="remember-row">
              <input
                type="checkbox"
                checked={pwSend}
                disabled={pwBusy}
                onChange={(e) => setPwSend(e.target.checked)}
              />
              <span>Email the new password</span>
            </label>
            <button
              type="button"
              className="btn"
              disabled={pwBusy}
              onClick={() => setPwPass(genPassword())}
            >
              Generate password
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={pwBusy}
              onClick={() =>
                void setPasswordFor({
                  email: pwEmail,
                  password: pwPass,
                  empName: pwName || undefined,
                  sendEmail: pwSend,
                })
              }
            >
              {pwBusy ? 'Saving…' : 'Set password'}
            </button>
          </div>
        </div>
      )}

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
          Install once on the staff laptop. The EXE stays hidden in the background and starts again at every
          Windows login. Enter email + password once — open / unlock = sign in, lock / sleep / close = sign out.
          Same day return after sign-out counts as back from break. Punches show as Computer on Attendance.
        </p>
        <div className="row">
          <a className="btn primary" href="/downloads/AlmahyAttendance-Setup.zip" download>
            Download PC attendance app
          </a>
        </div>
        <ol className="muted" style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li>Download and unzip on the staff PC</li>
          <li>Right-click <strong>Install-Admin.bat</strong> → Run as administrator (installs the EXE for the whole PC)</li>
          <li>Enter that staff member&apos;s desk email + password once (saved until uninstall)</li>
          <li>Done — EXE runs hidden at every login and controls open / lock / sleep / close</li>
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
              {canEditHr ? <th>Password</th> : null}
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
                  {canEditHr ? (
                    <td>
                      <div className="row" style={{ flexWrap: 'wrap', gap: '0.35rem' }}>
                        <input
                          style={{ minWidth: 110, maxWidth: 140 }}
                          type="text"
                          placeholder="New password"
                          autoComplete="off"
                          value={rowPw[u.uid] || ''}
                          disabled={pwBusy}
                          onChange={(e) => setRowPw((m) => ({ ...m, [u.uid]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn"
                          disabled={pwBusy || !u.email}
                          onClick={() => {
                            const pass = rowPw[u.uid]?.trim() || genPassword();
                            setRowPw((m) => ({ ...m, [u.uid]: pass }));
                            void setPasswordFor({
                              email: u.email,
                              password: pass,
                              empName: linked?.name || u.displayName,
                              sendEmail: true,
                            }).then(() => setRowPw((m) => ({ ...m, [u.uid]: '' })));
                          }}
                        >
                          Reset &amp; email
                        </button>
                      </div>
                    </td>
                  ) : null}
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
