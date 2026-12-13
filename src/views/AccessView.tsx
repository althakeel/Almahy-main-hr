import { useEffect, useMemo, useRef, useState } from 'react';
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

function firstEmail(...parts: Array<string | undefined>): string {
  for (const part of parts) {
    const hit = (part || '')
      .split(/[/,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .find((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
    if (hit) return hit;
  }
  return '';
}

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
  const [pwPin, setPwPin] = useState('');
  const [pwStaff, setPwStaff] = useState('');
  const [pwName, setPwName] = useState('');
  const [staffQ, setStaffQ] = useState('');
  const [staffOpen, setStaffOpen] = useState(false);
  const staffRef = useRef<HTMLDivElement>(null);
  const [pwSend, setPwSend] = useState(true);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNote, setPwNote] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [pwLinks, setPwLinks] = useState<{ gmail?: string; mailto?: string } | null>(null);
  const [rowPw, setRowPw] = useState<Record<string, string>>({});
  const [rowPin, setRowPin] = useState<Record<string, string>>({});
  const [rowPinSaved, setRowPinSaved] = useState<Record<string, string>>({});

  const withoutAccess = employees.filter(
    (e) => !e.archived && (e.cat === 'Active' || e.cat === 'Remote Contract') && !e.uid,
  );

  const staffChoices = useMemo(
    () =>
      employees
        .filter((e) => !e.archived && e.name)
        .map((e) => ({
          code: e.code,
          name: e.name,
          email: firstEmail(e.mail_c, e.mail_p),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees],
  );

  const staffShown = useMemo(() => {
    const q = staffQ.trim().toLowerCase();
    if (!q) return staffChoices;
    return staffChoices.filter((e) => `${e.name} ${e.code} ${e.email}`.toLowerCase().includes(q));
  }, [staffChoices, staffQ]);

  const picked = staffChoices.find((e) => e.code === pwStaff);

  useEffect(() => {
    const missing = employees.filter((e) => !e.archived && e.name && !e.pinSet);
    if (!missing.length) {
      console.log('[staff codes] Every staff record has a 4-digit code.');
      return;
    }
    console.warn(
      `[staff codes] No 4-digit code is set for ${missing.length} staff:\n${missing
        .map((e) => `${e.code} · ${e.name}`)
        .join('\n')}`,
    );
  }, [employees]);

  useEffect(() => {
    if (!staffOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!staffRef.current?.contains(e.target as Node)) setStaffOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [staffOpen]);

  const pickStaff = (code: string) => {
    const row = staffChoices.find((x) => x.code === code);
    setPwStaff(code);
    setStaffQ('');
    setStaffOpen(false);
    if (!row) return;
    setPwName(row.name);
    if (row.email) setPwEmail(row.email);
    if (!pwPass) setPwPass(genPassword());
  };

  const setCodeFor = async () => {
    setPwErr(null);
    setPwNote(null);
    if (!pwStaff) {
      setPwErr('Pick the staff member first');
      return;
    }
    if (!/^\d{4}$/.test(pwPin)) {
      setPwErr('The code must be 4 digits');
      return;
    }
    setPwBusy(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/staff-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` },
        body: JSON.stringify({ code: pwStaff, pin: pwPin, email: pwSend }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; emailed?: boolean };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save the code');
      setPwNote(
        data.emailed
          ? `4-digit code saved for ${picked?.name || pwStaff} and emailed.`
          : data.error || `4-digit code saved for ${picked?.name || pwStaff}.`,
      );
      setPwPin('');
    } catch (e) {
      setPwErr(e instanceof Error ? e.message : 'Could not save the code');
    } finally {
      setPwBusy(false);
    }
  };

  const setRowCode = async (code: string, pin: string, name: string): Promise<boolean> => {
    setPwErr(null);
    setPwNote(null);
    if (!code) {
      setPwErr('Link the staff member before setting a 4-digit code');
      return false;
    }
    if (!/^\d{4}$/.test(pin)) {
      setPwErr('The code must be 4 digits');
      return false;
    }
    setPwBusy(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/staff-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` },
        body: JSON.stringify({ code, pin, email: true }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; emailed?: boolean };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save the code');
      setPwNote(data.emailed ? `4-digit code saved for ${name} and emailed.` : data.error || `4-digit code saved for ${name}.`);
      setRowPinSaved((m) => ({ ...m, [code]: data.emailed ? 'Saved and emailed' : 'Saved' }));
      return true;
    } catch (e) {
      setPwErr(e instanceof Error ? e.message : 'Could not save the code');
      return false;
    } finally {
      setPwBusy(false);
    }
  };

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
            Pick any staff member, then set a password or a 4-digit code. People with no email are listed too.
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
              Staff
              <div className={`field-select${staffOpen ? ' open' : ''}`} ref={staffRef}>
                <input
                  className="field-select-btn"
                  disabled={pwBusy}
                  placeholder="Search name, ID, or email"
                  value={staffOpen ? staffQ : picked ? `${picked.name} · ${picked.code}` : ''}
                  onFocus={() => {
                    setStaffQ('');
                    setStaffOpen(true);
                  }}
                  onChange={(e) => {
                    setStaffQ(e.target.value);
                    setStaffOpen(true);
                  }}
                />
                {staffOpen && (
                  <ul className="field-select-menu field-select-menu--tall" role="listbox">
                    {staffShown.length === 0 ? <li className="field-select-empty">No staff match</li> : null}
                    {staffShown.map((e) => (
                      <li key={e.code}>
                        <button
                          type="button"
                          className={`field-select-opt${e.code === pwStaff ? ' is-selected' : ''}`}
                          onClick={() => pickStaff(e.code)}
                        >
                          {e.name}
                          <span className="field-select-sub">
                            {e.code}
                            {e.email ? ` · ${e.email}` : ' · No email'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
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
              4-digit code
              <input
                inputMode="numeric"
                maxLength={4}
                value={pwPin}
                disabled={pwBusy}
                placeholder="4 digits"
                autoComplete="off"
                onChange={(e) => setPwPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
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
              <span>Email the new password or code</span>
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
            <button type="button" className="btn" disabled={pwBusy} onClick={() => void setCodeFor()}>
              Set code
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
              <th>Code</th>
              {canEditHr ? <th>Password</th> : null}
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const mail = u.email.trim().toLowerCase();
              const linked =
                employees.find((e) => e.uid === u.uid) ||
                employees.find((e) => firstEmail(e.mail_c, e.mail_p) === mail);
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
                  <td>
                    {canEditHr ? (
                      <div className="row" style={{ flexWrap: 'wrap', gap: '0.35rem' }}>
                        <input
                          style={{ width: 88 }}
                          inputMode="numeric"
                          maxLength={4}
                          placeholder={linked?.pinSet ? 'New code' : '4 digits'}
                          autoComplete="off"
                          value={rowPin[u.uid] || ''}
                          disabled={pwBusy || !linked}
                          onChange={(e) =>
                            setRowPin((m) => ({ ...m, [u.uid]: e.target.value.replace(/\D/g, '').slice(0, 4) }))
                          }
                        />
                        <button
                          type="button"
                          className="btn"
                          disabled={pwBusy || !linked || (rowPin[u.uid] || '').length !== 4}
                          onClick={() => {
                            const pin = rowPin[u.uid] || '';
                            void setRowCode(linked?.code || '', pin, linked?.name || u.email).then((ok) => {
                              if (ok) setRowPin((m) => ({ ...m, [u.uid]: '' }));
                            });
                          }}
                        >
                          {pwBusy ? 'Saving…' : 'Set code'}
                        </button>
                        <span className="muted" style={{ fontSize: '0.75rem' }}>
                          {rowPinSaved[linked?.code || ''] || (linked?.pinSet ? 'Code is set' : 'No code yet')}
                        </span>
                      </div>
                    ) : (
                      linked?.pinSet ? 'Set' : '—'
                    )}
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
            {employees
              .filter((e) => {
                if (e.archived || !e.pinSet) return false;
                const mail = firstEmail(e.mail_c, e.mail_p);
                return !users.some(
                  (u) => u.uid === e.uid || (mail && u.email.trim().toLowerCase() === mail),
                );
              })
              .map((e) => (
                <tr key={`code-${e.code}`}>
                  <td>
                    <strong>{e.name}</strong>
                    <div className="muted">{e.code}</div>
                  </td>
                  <td>{firstEmail(e.mail_c, e.mail_p) || '—'}</td>
                  <td>—</td>
                  <td>—</td>
                  <td>Employee</td>
                  <td>{e.code}</td>
                  <td>
                    <span className="pill pill-green">Code saved</span>
                  </td>
                  <td>Set</td>
                  {canEditHr ? <td className="muted">Set a password to open full desk access</td> : null}
                </tr>
              ))}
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
