import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { SideSheet } from '../components/SideSheet';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Toast } from '../components/Toast';
import type { Employee, EmployeeDoc, EmployeeStatus } from '../types';
import { EMPLOYEE_STATUSES, TRACKED_STATUSES } from '../types';
import { FieldSelect } from '../components/FieldSelect';

const EXTRA_DOC_PRESETS = [
  'Offer letter',
  'Insurance card',
  'Medical fitness',
  'Degree / certificate',
  'MoHRE / labour contract',
  'Bank letter',
  'NOC',
  'Other',
];

function newDocId(): string {
  return `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
import { statusColor, visaStatus } from '../lib/visa';
import { archiveEmployee, deleteEmployee, saveEmployee } from '../lib/firestore';
import { employeesToCsv, downloadText } from '../lib/csv';
import { yearBalance } from '../lib/leave';
import { todayISO } from '../lib/dates';

const emptyEmp = (): Employee => ({
  code: '',
  name: '',
  cat: 'Active',
  cur: 'AED',
  payroll: 'Yes',
  archived: false,
});

/** HTML date inputs require YYYY-MM-DD; sheet/Firestore sometimes store other shapes. */
function dateInputValue(v: unknown): string {
  if (v == null || v === '') return '';
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    return `${m[3]}-${mm}-${dd}`;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  return '';
}

function withSelectOptions(options: string[], value?: string): string[] {
  if (value && !options.includes(value)) return [...options, value];
  return options;
}

function isBlank(v: unknown): boolean {
  return v == null || v === '';
}

function EmptyHint({ show }: { show: boolean }) {
  if (!show) return null;
  return <span className="sheet-field-empty">No information — add below</span>;
}

function missingFields(emp: Employee): string[] {
  const gaps: string[] = [];
  if (isBlank(emp.title)) gaps.push('Title');
  if (isBlank(emp.nat)) gaps.push('Nationality');
  if (isBlank(emp.sex)) gaps.push('Sex');
  if (isBlank(emp.birth)) gaps.push('Birth date');
  if (isBlank(emp.work)) gaps.push('Works for');
  if (isBlank(emp.spons)) gaps.push('Visa sponsor');
  if (isBlank(emp.vtype)) gaps.push('Visa type');
  if (isBlank(emp.hire)) gaps.push('Hire date');
  if (isBlank(emp.vexp) && emp.cat !== 'Remote Contract' && emp.cat !== 'Freelance') gaps.push('Visa expiry');
  if (emp.sal == null) gaps.push('Salary');
  if (isBlank(emp.method)) gaps.push('Pay method');
  if (isBlank(emp.exch)) gaps.push('Exchange / bank');
  if (isBlank(emp.ins)) gaps.push('Insurance');
  if (isBlank(emp.managerCode)) gaps.push('Manager');
  if (isBlank(emp.hrCode)) gaps.push('HR approver');
  if (isBlank(emp.mob_c) && isBlank(emp.mob_p)) gaps.push('Mobile');
  if (isBlank(emp.mail_c) && isBlank(emp.mail_p)) gaps.push('Email');
  return gaps;
}

function validateEmp(emp: Employee, all: Employee[], editingCode?: string): string | null {
  if (!emp.name.trim()) return 'Name is required';
  if (!emp.code.trim()) return 'Code is required';
  if (!/^[A-Za-z0-9._-]+$/.test(emp.code)) return 'Code may only use letters, digits, - . _';
  const clash = all.find((e) => e.code === emp.code && e.code !== editingCode);
  if (clash) return `Code ${emp.code} is already used by ${clash.name}`;
  if (emp.sal != null && emp.sal < 0) return 'Salary must be ≥ 0';
  for (const k of ['l_pass', 'l_visa', 'l_eid', 'l_lab', 'l_con'] as const) {
    const v = emp[k];
    if (v && !v.startsWith('https://')) return `${k} must start with https://`;
  }
  for (const k of ['mail_c', 'mail_p'] as const) {
    const v = emp[k];
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `Invalid email: ${v}`;
  }
  if (emp.viss && emp.vexp && emp.viss > emp.vexp) return 'Visa issue date must be ≤ expiry';
  if (emp.cat === 'Left' && !emp.cancel) return 'Leavers must have visa-cancellation status';
  return null;
}

export function EmployeesView({
  openCode,
  onOpened,
  onNewLeave,
}: {
  openCode?: string | null;
  onOpened?: () => void;
  onNewLeave?: (code: string) => void;
}) {
  const { user, isOwner } = useAuth();
  const { employees, leaves, staffReqs, config } = useData();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'Current' | 'All' | EmployeeStatus>('Current');
  const [company, setCompany] = useState('');
  const [visaFilter, setVisaFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [confirmArch, setConfirmArch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deskPin, setDeskPin] = useState('');
  const [pinChoice, setPinChoice] = useState<'keep' | 'password' | 'pin' | 'email'>('keep');
  const [dirty, setDirty] = useState(false);
  const [baseline, setBaseline] = useState<string>('');
  const [toast, setToast] = useState<{ message: string; kind: 'ok' | 'error' } | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  const openEmployee = useCallback((e: Employee, asNew = false) => {
    const copy = { ...e };
    setEditing(copy);
    setDeskPin('');
    setPinChoice('keep');
    setIsNew(asNew);
    setBaseline(JSON.stringify(copy));
    setDirty(asNew);
    setErr(null);
  }, []);

  useEffect(() => {
    if (!editing) {
      setDirty(false);
      return;
    }
    setDirty(JSON.stringify(editing) !== baseline);
  }, [editing, baseline]);

  useEffect(() => {
    if (openCode) {
      const e = employees.find((x) => x.code === openCode);
      if (e) {
        openEmployee(e, false);
        onOpened?.();
      }
    }
  }, [openCode, employees, onOpened, openEmployee]);

  const rows = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return employees
      .filter((e) => (showArchived ? true : !e.archived))
      .filter((e) => {
        if (status === 'All') return true;
        if (status === 'Current') return TRACKED_STATUSES.includes(e.cat as (typeof TRACKED_STATUSES)[number]);
        return e.cat === status;
      })
      .filter((e) => !company || e.work === company || e.spons === company)
      .filter((e) => !visaFilter || visaStatus(e, config.th) === visaFilter)
      .filter((e) => {
        if (!qq) return true;
        const blob = [e.name, e.code, e.nat, e.mob_p, e.mob_c, e.mail_c, e.mail_p, e.notes]
          .join(' ')
          .toLowerCase();
        return blob.includes(qq);
      })
      .sort((a, b) => {
        const order = EMPLOYEE_STATUSES;
        const d = order.indexOf(a.cat) - order.indexOf(b.cat);
        return d !== 0 ? d : a.code.localeCompare(b.code);
      });
  }, [employees, q, status, company, visaFilter, showArchived, config.th]);

  const onLeaveToday = (code: string) => {
    const t = todayISO();
    return leaves.some((l) => l.emp === code && l.status === 'Approved' && l.start <= t && l.end >= t);
  };

  const save = async () => {
    if (!editing || !user || saving) return;
    const cleaned: Employee = {
      ...editing,
      code: editing.code.trim(),
      name: editing.name.trim(),
      mail_c: editing.mail_c?.trim() || undefined,
      mail_p: editing.mail_p?.trim() || undefined,
      mob_c: editing.mob_c?.trim() || undefined,
      mob_p: editing.mob_p?.trim() || undefined,
    };
    if (pinChoice === 'pin' && !/^\d{4}$/.test(deskPin)) {
      setErr('Enter a 4-digit code, or choose Email or Off.');
      setToast({ message: 'Enter a 4-digit code, or choose Email or Off.', kind: 'error' });
      return;
    }
    const v = validateEmp(cleaned, employees, isNew ? undefined : cleaned.code);
    if (v) {
      setErr(v);
      setToast({ message: v, kind: 'error' });
      return;
    }
    setErr(null);
    setSaving(true);
    const name = cleaned.name;
    const prev = isNew ? null : employees.find((e) => e.code === cleaned.code) || null;
    try {
      await saveEmployee(cleaned, user.uid, prev);
      if (pinChoice === 'pin' || pinChoice === 'password') {
        const token = await user.getIdToken();
        const res = await fetch('/api/staff-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(
            pinChoice === 'password' ? { code: cleaned.code, clear: true } : { code: cleaned.code, pin: deskPin },
          ),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save the 4-digit code');
        setDeskPin('');
        setPinChoice('keep');
      } else if (pinChoice === 'email') {
        const res = await fetch('/api/staff-reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: cleaned.code, kind: 'pin' }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) throw new Error(data.error || 'Could not email the 4-digit code');
        setPinChoice('keep');
      }
      setDirty(false);
      setBaseline(JSON.stringify(cleaned));
      setEditing(null);
      setToast({ message: isNew ? `Added ${name}` : `Saved ${name}`, kind: 'ok' });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Save failed';
      setErr(msg);
      setToast({ message: msg, kind: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const year = Number(todayISO().slice(0, 4));

  return (
    <div className="stack">
      <Toast message={toast?.message || null} kind={toast?.kind || 'ok'} onDone={clearToast} />
      <div className="toolbar">
        <input
          style={{ maxWidth: 280 }}
          placeholder="Search name, code, phone…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search employees"
        />
        <FieldSelect
          value={status}
          onChange={(v) => setStatus(v as typeof status)}
          options={[
            { value: 'Current', label: 'Current' },
            {
              value: 'Left',
              label: `All exits (${employees.filter((e) => !e.archived && e.cat === 'Left').length})`,
            },
            { value: 'All', label: 'All' },
            ...TRACKED_STATUSES.concat(['Visa Cancelled']).map((s) => ({ value: s, label: s })),
          ]}
        />
        <select value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Company filter">
          <option value="">All companies</option>
          {config.lists.companies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={visaFilter} onChange={(e) => setVisaFilter(e.target.value)} aria-label="Visa status filter">
          <option value="">All visa statuses</option>
          {['Expired', 'Urgent', 'Expiring soon', 'Valid', 'Cancelled', 'Not recorded', 'External', 'N/A'].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <label className="row" style={{ color: 'var(--ink)' }}>
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Archived
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => downloadText('employees.csv', employeesToCsv(employees, config))}
        >
          Export CSV
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            openEmployee(emptyEmp(), true);
          }}
        >
          + Add employee
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state" role="status">
          <div className="empty-mark" aria-hidden>
            A
          </div>
          <h3>No staff to show</h3>
          <p>
            {employees.length === 0
              ? 'The register is empty. Import the Google Sheet in Settings, or add an employee.'
              : 'Nothing matches this search or filter. Clear filters to see everyone again.'}
          </p>
          <div className="row">
            {(q || company || visaFilter || status !== 'Current' || showArchived) && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setQ('');
                  setCompany('');
                  setVisaFilter('');
                  setStatus('Current');
                  setShowArchived(false);
                }}
              >
                Clear filters
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              onClick={() => openEmployee(emptyEmp(), true)}
            >
              + Add employee
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="table-wrap collapse-mobile">
            <table className="data">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Status</th>
                  {status === 'Left' ? (
                    <>
                      <th>Last day</th>
                      <th>Exit reason</th>
                    </>
                  ) : null}
                  <th>Working at</th>
                  <th>Manager</th>
                  <th>HR</th>
                  <th>Visa on</th>
                  <th>Visa expiry</th>
                  <th>Days</th>
                  <th>Visa</th>
                  <th>Passport</th>
                  <th>Salary</th>
                  <th>Paid via</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const vs = visaStatus(e, config.th);
                  const mgr = e.managerCode
                    ? employees.find((x) => x.code === e.managerCode)
                    : undefined;
                  const hr = e.hrCode ? employees.find((x) => x.code === e.hrCode) : undefined;
                  return (
                    <tr
                      key={e.code}
                      className="row-click"
                      onClick={() => openEmployee(e, false)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>{e.code}</td>
                      <td>
                        <div className="emp-photo-cell">
                          {e.photoURL ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={e.photoURL} alt="" className="emp-photo-thumb" />
                          ) : (
                            <span className="emp-photo-thumb emp-photo-thumb--empty" aria-hidden>
                              {(e.name || '?').slice(0, 1).toUpperCase()}
                            </span>
                          )}
                          <div>
                            <button
                              type="button"
                              className="linkish"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                openEmployee(e, false);
                              }}
                            >
                              {e.name}
                            </button>
                            {onLeaveToday(e.code) && (
                              <span className="pill pill-blue" style={{ marginLeft: 6 }}>
                                On leave
                              </span>
                            )}
                            {e.freelance ? (
                              <span className="pill pill-amber" style={{ marginLeft: 6 }}>
                                Freelance
                              </span>
                            ) : null}
                            {e.remote ? (
                              <span className="pill pill-grey" style={{ marginLeft: 6 }}>
                                Remote
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td>{e.cat === 'Left' ? 'Exit' : e.cat}</td>
                      {status === 'Left' ? (
                        <>
                          <td>{e.leave || '—'}</td>
                          <td>{e.reason || '—'}</td>
                        </>
                      ) : null}
                      <td>{e.work || <span className="muted">No info</span>}</td>
                      <td>{mgr ? mgr.name.split(' ')[0] : <span className="muted">No info</span>}</td>
                      <td>{hr ? hr.name.split(' ')[0] : <span className="muted">No info</span>}</td>
                      <td>{e.spons || <span className="muted">No info</span>}</td>
                      <td>
                        {e.vtype === 'Visit Visa'
                          ? e.visit || <span className="muted">No info</span>
                          : e.vexp || <span className="muted">No info</span>}
                      </td>
                      <td>{/* days filled visually via pill */}</td>
                      <td>
                        <span className={`pill ${statusColor(vs)}`}>{vs}</span>
                      </td>
                      <td className={e.pexp && e.pexp <= todayISO() ? 'warn' : ''}>
                        {e.pexp || <span className="muted">No info</span>}
                      </td>
                      <td>
                        {e.sal != null ? `${e.sal} ${e.cur || 'AED'}` : <span className="muted">No info</span>}
                      </td>
                      <td>{e.exch || e.method || <span className="muted">No info</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mobile-cards">
            {rows.map((e) => (
              <button
                key={e.code}
                type="button"
                className="mobile-card"
                style={{ textAlign: 'left' }}
                onClick={() => openEmployee(e, false)}
              >
                <strong>{e.name}</strong>
                <div className="muted">
                  {e.code} · {e.cat}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      <SideSheet
        open={!!editing}
        wide
        title={
          isNew
            ? 'Add employee'
            : editing
              ? editing.name || 'Employee'
              : 'Employee'
        }
        subtitle={
          editing && !isNew
            ? `${editing.code || 'No code'} · ${editing.cat}${editing.work ? ` · ${editing.work}` : ''}`
            : isNew
              ? 'Create a new staff record'
              : undefined
        }
        onClose={() => setEditing(null)}
        footer={
          editing && (
            <div className="row">
              {dirty && <span className="save-hint">Unsaved changes</span>}
              <button type="button" className="btn primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : dirty ? 'Save changes' : 'Save'}
              </button>
              {!isNew && (
                <button type="button" className="btn" onClick={() => setConfirmArch(true)}>
                  {editing.archived ? 'Restore' : 'Archive'}
                </button>
              )}
              {isOwner && !isNew && (
                <button type="button" className="btn danger" onClick={() => setConfirmDel(true)}>
                  Delete permanently
                </button>
              )}
            </div>
          )
        }
      >
        {editing && (
          <div className="stack">
            <nav className="sheet-sec-nav" aria-label="Sections">
              {(
                [
                  ['emp-basics', 'Basics'],
                  ['emp-employment', 'Employment'],
                  ['emp-salary', 'Salary'],
                  ['emp-documents', 'Documents'],
                  ['emp-leave', 'Leave'],
                  ['emp-access', 'Access'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className="sheet-sec-btn"
                  onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  {label}
                </button>
              ))}
            </nav>
            <div className="row">
              <span className={`pill ${statusColor(visaStatus(editing, config.th))}`}>
                {visaStatus(editing, config.th)}
              </span>
              {editing.archived && <span className="pill pill-grey">Archived</span>}
            </div>
            {!isNew && (
              <div className="panel">
                <div className="muted">Leave {year}</div>
                {(() => {
                  const b = yearBalance(editing, leaves, config.leaveEnt, year);
                  return (
                    <div>
                      Balance {b.left} · ent {b.ent}
                      {b.carry ? ` +${b.carry} carry` : ''} · taken {b.taken} · pending {b.pend}
                    </div>
                  );
                })()}
                {onNewLeave && (
                  <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => onNewLeave(editing.code)}>
                    + New leave for {editing.name.split(' ')[0]}
                  </button>
                )}
                <div className="stack" style={{ marginTop: 12 }}>
                  <div className="muted">Leave requests, including declined</div>
                  {(() => {
                    const fromDesk = leaves
                      .filter((l) => l.emp === editing.code)
                      .map((l) => ({
                        key: l.ref || l.id || `${l.start}-${l.end}`,
                        when: l.createdAt || l.start,
                        label: `${l.type} · ${l.start}–${l.end} (${l.days}d)`,
                        status: l.status === 'Rejected' ? 'Declined' : l.status,
                      }));
                    const fromStaff = staffReqs
                      .filter((s) => s.empId === editing.code || s.uid === editing.uid)
                      .filter((s) => !fromDesk.some((d) => d.key === s.req.leaveRef || d.key === s.req.id))
                      .map((s) => ({
                        key: s.req.id || `${s.req.start}-${s.req.end}`,
                        when: s.req.createdAt || s.req.start,
                        label: `${s.req.type} · ${s.req.start}–${s.req.end} (${s.req.days}d)`,
                        status: s.req.status === 'Rejected' ? 'Declined' : s.req.status,
                      }));
                    const all = [...fromDesk, ...fromStaff].sort((a, b) =>
                      (a.when || '') < (b.when || '') ? 1 : -1,
                    );
                    if (!all.length) return <div>No leave requests yet.</div>;
                    return all.map((row) => (
                      <div key={row.key} className="row" style={{ justifyContent: 'space-between' }}>
                        <span>{row.label}</span>
                        <span
                          className={`pill ${
                            row.status === 'Declined' || row.status === 'Cancelled'
                              ? 'pill-grey'
                              : row.status === 'Approved'
                                ? 'pill-green'
                                : 'pill-amber'
                          }`}
                        >
                          {row.status}
                        </span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            )}
            {err && (
              <div className="error-box" role="alert">
                {err}
              </div>
            )}
            {!isNew && missingFields(editing).length > 0 && (
              <div className="sheet-missing" role="status">
                <strong>Missing information ({missingFields(editing).length})</strong>
                Fill the empty fields below, then Save. Gaps:{' '}
                {missingFields(editing).slice(0, 8).join(', ')}
                {missingFields(editing).length > 8 ? '…' : ''}
              </div>
            )}
            <h3 id="emp-basics">Basics</h3>
            <div className="form-grid">
              <label>
                Code
                <input
                  value={editing.code}
                  disabled={!isNew}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value.trim() })}
                />
              </label>
              <label>
                Sign in
                <FieldSelect
                  value={pinChoice}
                  onChange={(v) => setPinChoice(v as 'keep' | 'password' | 'pin' | 'email')}
                  options={[
                    { value: 'keep', label: editing.pinSet ? 'Leave as it is' : 'No code yet' },
                    { value: 'password', label: 'Password' },
                    { value: 'pin', label: 'Code' },
                    { value: 'email', label: 'Email / ID' },
                  ]}
                />
              </label>
              {pinChoice === 'pin' ? (
                <label>
                  New 4-digit code
                  <input
                    inputMode="numeric"
                    maxLength={4}
                    value={deskPin}
                    placeholder="4 digits"
                    onChange={(e) => setDeskPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  />
                </label>
              ) : null}
              <label>
                Name
                <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </label>
              <label>
                Title
                <input
                  value={editing.title || ''}
                  placeholder="No information"
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                />
                <EmptyHint show={isBlank(editing.title)} />
              </label>
              <label>
                Status
                <select
                  value={editing.cat}
                  onChange={(e) => {
                    const cat = e.target.value as EmployeeStatus;
                    setEditing({
                      ...editing,
                      cat,
                      freelance: cat === 'Freelance' ? true : editing.cat === 'Freelance' ? false : editing.freelance,
                    });
                  }}
                >
                  {EMPLOYEE_STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Nationality
                <input
                  value={editing.nat || ''}
                  placeholder="No information"
                  onChange={(e) => setEditing({ ...editing, nat: e.target.value })}
                />
                <EmptyHint show={isBlank(editing.nat)} />
              </label>
              <label>
                Sex
                <input
                  value={editing.sex || ''}
                  placeholder="No information"
                  onChange={(e) => setEditing({ ...editing, sex: e.target.value })}
                />
                <EmptyHint show={isBlank(editing.sex)} />
              </label>
              <label>
                Birth
                <input
                  type="date"
                  value={dateInputValue(editing.birth)}
                  onChange={(e) => setEditing({ ...editing, birth: e.target.value })}
                />
                <EmptyHint show={isBlank(editing.birth)} />
              </label>
            </div>
            <h3 id="emp-employment">Employment</h3>
            <div className="form-grid">
              <label>
                Freelance
                <select
                  value={editing.freelance ? 'yes' : 'no'}
                  onChange={(e) => {
                    const yes = e.target.value === 'yes';
                    setEditing({
                      ...editing,
                      freelance: yes,
                      cat: yes ? 'Freelance' : editing.cat === 'Freelance' ? 'Active' : editing.cat,
                    });
                  }}
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </label>
              <label>
                Works remotely
                <select
                  value={editing.remote ? 'yes' : 'no'}
                  onChange={(e) => setEditing({ ...editing, remote: e.target.value === 'yes' })}
                >
                  <option value="no">No, from the office</option>
                  <option value="yes">Yes, remotely</option>
                </select>
              </label>
              <label>
                Works for
                <select value={editing.work || ''} onChange={(e) => setEditing({ ...editing, work: e.target.value })}>
                  <option value="">No information</option>
                  {withSelectOptions(config.lists?.companies || [], editing.work).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <EmptyHint show={isBlank(editing.work)} />
              </label>
              <label>
                Visa sponsor
                <select value={editing.spons || ''} onChange={(e) => setEditing({ ...editing, spons: e.target.value })}>
                  <option value="">No information</option>
                  {withSelectOptions(config.lists?.companies || [], editing.spons).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <EmptyHint show={isBlank(editing.spons)} />
              </label>
              <label>
                Visa type
                <select value={editing.vtype || ''} onChange={(e) => setEditing({ ...editing, vtype: e.target.value })}>
                  <option value="">No information</option>
                  {withSelectOptions(config.lists?.vtype || [], editing.vtype).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <EmptyHint show={isBlank(editing.vtype)} />
              </label>
              <label>
                Duty start
                <input
                  type="time"
                  value={editing.dutyStart || ''}
                  onChange={(e) => setEditing({ ...editing, dutyStart: e.target.value })}
                />
                <span className="muted">Blank uses the office start in Settings.</span>
              </label>
              <label>
                Duty end
                <input
                  type="time"
                  value={editing.dutyEnd || ''}
                  onChange={(e) => setEditing({ ...editing, dutyEnd: e.target.value })}
                />
                <span className="muted">Blank uses the office end in Settings.</span>
              </label>
              <label>
                Hire date
                <input
                  type="date"
                  value={dateInputValue(editing.hire)}
                  onChange={(e) => setEditing({ ...editing, hire: e.target.value })}
                />
                <EmptyHint show={isBlank(editing.hire)} />
              </label>
              <label>
                Left date
                <input
                  type="date"
                  value={dateInputValue(editing.leave)}
                  onChange={(e) => setEditing({ ...editing, leave: e.target.value })}
                />
              </label>
              <label>
                Leave reason
                <select value={editing.reason || ''} onChange={(e) => setEditing({ ...editing, reason: e.target.value })}>
                  <option value="">—</option>
                  {withSelectOptions(config.lists?.reason || [], editing.reason).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Visa cancellation
                <select value={editing.cancel || ''} onChange={(e) => setEditing({ ...editing, cancel: e.target.value })}>
                  <option value="">—</option>
                  {['Cancelled', 'Not Cancelled', 'Unknown', 'N/A'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <h3 id="emp-salary">Salary</h3>
            <div className="form-grid">
              <label>
                Salary
                <input
                  type="number"
                  value={editing.sal ?? ''}
                  onChange={(e) => setEditing({ ...editing, sal: e.target.value === '' ? undefined : Number(e.target.value) })}
                />
              </label>
              <label>
                Currency
                <select value={editing.cur || 'AED'} onChange={(e) => setEditing({ ...editing, cur: e.target.value })}>
                  {withSelectOptions(config.lists?.cur || ['AED'], editing.cur || 'AED').map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Payroll
                <select
                  value={editing.payroll || 'Yes'}
                  onChange={(e) => setEditing({ ...editing, payroll: e.target.value as 'Yes' | 'No' })}
                >
                  <option>Yes</option>
                  <option>No</option>
                </select>
              </label>
              <label>
                Method
                <select value={editing.method || ''} onChange={(e) => setEditing({ ...editing, method: e.target.value })}>
                  <option value="">No information</option>
                  {withSelectOptions(config.lists?.method || [], editing.method).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <EmptyHint show={isBlank(editing.method)} />
              </label>
              <label>
                Exchange / bank
                <select value={editing.exch || ''} onChange={(e) => setEditing({ ...editing, exch: e.target.value })}>
                  <option value="">No information</option>
                  {withSelectOptions(config.lists?.exch || [], editing.exch).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <EmptyHint show={isBlank(editing.exch)} />
              </label>
              <label>
                Insurance
                <select value={editing.ins || ''} onChange={(e) => setEditing({ ...editing, ins: e.target.value })}>
                  <option value="">No information</option>
                  <option>COVERED</option>
                  <option>NOT APPLICABLE</option>
                </select>
                <EmptyHint show={isBlank(editing.ins)} />
              </label>
            </div>
            <h3 id="emp-documents">Documents</h3>
            <div className="form-grid">
              {(
                [
                  ['pexp', 'Passport expiry'],
                  ['viss', 'Visa issue'],
                  ['vexp', 'Visa expiry'],
                  ['visit', 'Visit visa expiry'],
                  ['eid', 'Emirates ID'],
                  ['lab', 'Labour card'],
                ] as const
              ).map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    type="date"
                    value={dateInputValue(editing[k])}
                    onChange={(e) => setEditing({ ...editing, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <h3>Contact</h3>
            <div className="form-grid">
              {(
                [
                  ['mob_p', 'Personal mobile'],
                  ['mob_c', 'Company mobile'],
                  ['mail_p', 'Personal email'],
                  ['mail_c', 'Company email'],
                ] as const
              ).map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input value={(editing[k] as string) || ''} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
                </label>
              ))}
            </div>
            <h3>Document links</h3>
            <div className="form-grid">
              {(
                [
                  ['l_pass', 'Passport'],
                  ['l_visa', 'Visa'],
                  ['l_eid', 'Emirates ID'],
                  ['l_lab', 'Labour'],
                  ['l_con', 'Contract'],
                ] as const
              ).map(([k, label]) => (
                <label key={k}>
                  {label} URL
                  <input value={(editing[k] as string) || ''} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
                  {typeof editing[k] === 'string' && editing[k].startsWith('https://') && (
                    <a href={editing[k]} target="_blank" rel="noreferrer">
                      Open
                    </a>
                  )}
                </label>
              ))}
            </div>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem' }}>
              <h3 style={{ margin: 0 }}>More documents</h3>
              <div className="row">
                <select
                  id="extra-doc-preset"
                  defaultValue=""
                  aria-label="Document type to add"
                  onChange={(e) => {
                    const label = e.target.value;
                    if (!label) return;
                    const doc: EmployeeDoc = {
                      id: newDocId(),
                      label: label === 'Other' ? 'Document' : label,
                      url: '',
                    };
                    setEditing({ ...editing, docs: [...(editing.docs || []), doc] });
                    e.target.value = '';
                  }}
                >
                  <option value="">Add document…</option>
                  {EXTRA_DOC_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const doc: EmployeeDoc = { id: newDocId(), label: 'Document', url: '' };
                    setEditing({ ...editing, docs: [...(editing.docs || []), doc] });
                  }}
                >
                  + Add
                </button>
              </div>
            </div>
            {(editing.docs || []).length === 0 ? (
              <p className="muted">No extra documents yet. Use Add document to attach more links.</p>
            ) : (
              <div className="stack" style={{ gap: '0.65rem' }}>
                {(editing.docs || []).map((doc, i) => (
                  <div key={doc.id} className="form-grid" style={{ alignItems: 'end' }}>
                    <label>
                      Label
                      <input
                        value={doc.label}
                        onChange={(e) => {
                          const docs = [...(editing.docs || [])];
                          docs[i] = { ...docs[i], label: e.target.value };
                          setEditing({ ...editing, docs });
                        }}
                      />
                    </label>
                    <label>
                      URL
                      <input
                        value={doc.url || ''}
                        placeholder="https://…"
                        onChange={(e) => {
                          const docs = [...(editing.docs || [])];
                          docs[i] = { ...docs[i], url: e.target.value };
                          setEditing({ ...editing, docs });
                        }}
                      />
                      {doc.url?.startsWith('https://') && (
                        <a href={doc.url} target="_blank" rel="noreferrer">
                          Open
                        </a>
                      )}
                    </label>
                    <label>
                      Expiry (optional)
                      <input
                        type="date"
                        value={dateInputValue(doc.expiry)}
                        onChange={(e) => {
                          const docs = [...(editing.docs || [])];
                          docs[i] = { ...docs[i], expiry: e.target.value || undefined };
                          setEditing({ ...editing, docs });
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => {
                        const docs = (editing.docs || []).filter((d) => d.id !== doc.id);
                        setEditing({ ...editing, docs: docs.length ? docs : undefined });
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <h3 id="emp-leave">Leave entitlement</h3>
            <div className="form-grid">
              <label>
                Annual days (blank = default {config.leaveEnt})
                <input
                  type="number"
                  value={editing.leaveEnt ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      leaveEnt: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                />
              </label>
              <label>
                Carry over
                <input
                  type="number"
                  value={editing.leaveCarry ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      leaveCarry: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                />
              </label>
            </div>
            <h3 id="emp-access">Leave approvers</h3>
            <p className="muted" style={{ marginTop: 0 }}>
              For each staff member, pick who must approve their leave: Manager first, then HR, then
              CFO / Owner.
            </p>
            <div className="form-grid">
              <label>
                Direct manager
                <select
                  value={editing.managerCode || ''}
                  onChange={(e) =>
                    setEditing({ ...editing, managerCode: e.target.value || undefined })
                  }
                >
                  <option value="">— Choose manager —</option>
                  {employees
                    .filter((e) => !e.archived && e.code !== editing.code)
                    .map((e) => (
                      <option key={e.code} value={e.code}>
                        {e.code} · {e.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                HR approver
                <select
                  value={editing.hrCode || ''}
                  onChange={(e) =>
                    setEditing({ ...editing, hrCode: e.target.value || undefined })
                  }
                >
                  <option value="">— Choose HR —</option>
                  {employees
                    .filter((e) => !e.archived && e.code !== editing.code)
                    .map((e) => (
                      <option key={e.code} value={e.code}>
                        {e.code} · {e.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div className="row" style={{ marginTop: '0.35rem' }}>
              <button type="button" className="btn primary" disabled={saving || !dirty} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              {dirty && <span className="muted">Save after choosing manager / HR</span>}
            </div>
            <h3>Notes</h3>
            <label>
              Notes
              <textarea value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </label>
            {editing.updatedAt && (
              <p className="muted">
                Last changed {editing.updatedAt} by {editing.updatedBy}
              </p>
            )}
          </div>
        )}
      </SideSheet>

      <ConfirmDialog
        open={confirmDel}
        title="Delete permanently?"
        body="This cannot be undone in the UI. A full copy is kept in the activity log."
        danger
        confirmLabel="Delete"
        onCancel={() => setConfirmDel(false)}
        onConfirm={() => {
          if (editing && user) {
            void deleteEmployee(editing, user.uid).then(() => {
              setConfirmDel(false);
              setEditing(null);
            });
          }
        }}
      />
      <ConfirmDialog
        open={confirmArch}
        title={editing?.archived ? 'Restore employee?' : 'Archive employee?'}
        body={editing?.archived ? 'They will reappear in lists and alerts.' : 'Archived people disappear from lists and alerts but stay restorable.'}
        confirmLabel={editing?.archived ? 'Restore' : 'Archive'}
        onCancel={() => setConfirmArch(false)}
        onConfirm={() => {
          if (editing && user) {
            void archiveEmployee(editing.code, !editing.archived, user.uid, editing.name).then(() => {
              setConfirmArch(false);
              setEditing({ ...editing, archived: !editing.archived });
            });
          }
        }}
      />
    </div>
  );
}
