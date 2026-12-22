import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

function docKind(url: string): 'pdf' | 'image' | 'link' {
  const path = decodeURIComponent((url.split('?')[0] || '').toLowerCase());
  if (path.endsWith('.pdf')) return 'pdf';
  if (/\.(png|jpe?g|webp|gif)$/.test(path)) return 'image';
  return 'link';
}

/** Show the page itself, without the browser's dark PDF toolbar and side panel. */
function previewSrc(url: string, kind: 'pdf' | 'image' | 'link'): string {
  const drive = url.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
  if (drive) return `https://drive.google.com/file/d/${drive[1]}/preview`;
  if (kind === 'pdf' || docKind(url) === 'pdf') {
    const base = url.split('#')[0];
    return `${base}#toolbar=0&navpanes=0&view=FitH`;
  }
  return url;
}

function classifyDocFile(file: File): { contentType: string; kind: 'pdf' | 'image' } | null {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return { contentType: 'application/pdf', kind: 'pdf' };
  if (file.type === 'image/png' || name.endsWith('.png')) return { contentType: 'image/png', kind: 'image' };
  if (file.type === 'image/jpeg' || name.endsWith('.jpg') || name.endsWith('.jpeg')) return { contentType: 'image/jpeg', kind: 'image' };
  if (file.type === 'image/webp' || name.endsWith('.webp')) return { contentType: 'image/webp', kind: 'image' };
  if (file.type.startsWith('image/')) return { contentType: file.type, kind: 'image' };
  return null;
}

function isSheetLink(url: string): boolean {
  return /drive\.google\.com|docs\.google\.com/i.test(url);
}

function driveDownloadUrl(url: string): string {
  const id = url.match(/\/file\/d\/([^/?]+)/)?.[1] || url.match(/[?&]id=([^&]+)/)?.[1];
  if (id) return `https://drive.google.com/uc?export=download&id=${id}`;
  return url;
}

function pdfThumb(url: string): string | null {
  if (!url.includes('ik.imagekit.io') || !url.toLowerCase().includes('.pdf')) return null;
  return `${url.split('?')[0].split('#')[0]}/ik-thumbnail.jpg`;
}

function DocFileCard({
  title,
  url,
  kindHint,
  busy,
  onFile,
  onPreview,
  onRemove,
  children,
}: {
  title: ReactNode;
  url: string;
  kindHint?: 'pdf' | 'image' | 'link';
  busy: boolean;
  onFile: (file: File) => void;
  onPreview: () => void;
  onRemove?: () => void;
  children?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const [thumbBroken, setThumbBroken] = useState(false);
  useEffect(() => setThumbBroken(false), [url]);
  const ready = url.startsWith('https://') || url.startsWith('http://') || url.startsWith('blob:');
  const kind = kindHint || (ready ? docKind(url) : null);
  const thumb = kind === 'pdf' ? pdfThumb(url) : null;
  const pick = (file: File | undefined) => {
    if (file) onFile(file);
  };
  const fileInput = (
    <input
      ref={inputRef}
      className="doc-file-input"
      type="file"
      accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf"
      disabled={busy}
      onChange={(e) => {
        pick(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );
  return (
    <div className="doc-card">
      <div className="doc-card-head">
        <div className="doc-card-title">{title}</div>
        {kind === 'pdf' && <span className="doc-chip pdf">PDF</span>}
        {kind === 'image' && <span className="doc-chip png">Image</span>}
        {kind === 'link' && <span className="doc-chip">Sheet</span>}
      </div>
      {kind === 'image' ? (
        <button type="button" className="doc-thumb-btn" onClick={onPreview}>
          <img src={url} alt="" />
        </button>
      ) : kind === 'pdf' && url.startsWith('blob:') ? (
        <button type="button" className="doc-thumb-btn" onClick={onPreview}>
          <iframe className="doc-pdf-frame" title="PDF preview" src={`${url}#toolbar=0&navpanes=0&view=FitH`} />
        </button>
      ) : kind === 'pdf' && thumb && !thumbBroken ? (
        <button type="button" className="doc-thumb-btn" onClick={onPreview}>
          <img src={thumb} alt="" onError={() => setThumbBroken(true)} />
        </button>
      ) : kind === 'pdf' ? (
        <button type="button" className="doc-file" onClick={onPreview}>
          <span className="doc-file-mark pdf">PDF</span>
          <span>Preview this PDF</span>
        </button>
      ) : kind === 'link' ? (
        <a className="doc-file doc-sheet-link" href={url} target="_blank" rel="noreferrer">
          <span className="doc-file-mark">LINK</span>
          <span className="doc-sheet-url">{url}</span>
        </a>
      ) : (
        <button
          type="button"
          className={`doc-drop ${busy ? 'is-busy' : ''}`}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            pick(e.dataTransfer.files?.[0]);
          }}
        >
          <span>{busy ? 'Uploading…' : 'Choose a photo or PDF'}</span>
          <small>PNG, JPG, or PDF</small>
        </button>
      )}
      {fileInput}
      <div className="doc-card-actions">
        {kind && (
          <button type="button" className="doc-replace" disabled={busy} onClick={() => inputRef.current?.click()}>
            {busy ? 'Uploading…' : 'Replace'}
          </button>
        )}
        {ready && !url.startsWith('blob:') && (
          <button type="button" className="doc-replace" onClick={onPreview}>
            Preview
          </button>
        )}
        {ready && !url.startsWith('blob:') && (
          <button
            type="button"
            className="doc-replace"
            onClick={() => {
              void navigator.clipboard.writeText(url).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              });
            }}
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
        )}
        {ready && !url.startsWith('blob:') && kind !== 'link' && (
          <a
            className="doc-replace"
            href={url.includes('ik.imagekit.io') ? `${url}${url.includes('?') ? '&' : '?'}ik-attachment=true` : url}
            download
            target="_blank"
            rel="noreferrer"
          >
            Download
          </a>
        )}
        {ready && kind === 'link' && (
          <a className="doc-replace" href={url} target="_blank" rel="noreferrer">
            Open
          </a>
        )}
        {onRemove && (
          <button type="button" className="doc-replace danger" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      {children}
    </div>
  );
}
import { statusColor, visaStatus } from '../lib/visa';
import { archiveEmployee, deleteEmployee, saveEmployee, saveEmployeeFileUrl, setEmployeeVerified } from '../lib/firestore';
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
  const [docBusy, setDocBusy] = useState<string | null>(null);
  const [failedDoc, setFailedDoc] = useState<string | null>(null);
  const editingRef = useRef<Employee | null>(null);
  editingRef.current = editing;
  const vtypeInputRef = useRef<HTMLInputElement>(null);
  const [vtypeManual, setVtypeManual] = useState(false);
  const [preview, setPreview] = useState<{ title: string; url: string; kind: 'pdf' | 'image' | 'link' } | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  const uploadEmployeeFile = async (file: File, busyKey: string, label: string, apply: (url: string) => void) => {
    if (!user || !editing || docBusy || saving) return;
    if (failedDoc && failedDoc !== busyKey) {
      setToast({ message: 'Retry the failed document first or reopen the employee.', kind: 'error' });
      return;
    }
    const code = editing.code.trim();
    if (!code) {
      setToast({ message: 'Enter the employee code before uploading a document.', kind: 'error' });
      return;
    }
    const info = classifyDocFile(file);
    if (!info) {
      setToast({ message: 'Choose a photo (PNG or JPG) or a PDF.', kind: 'error' });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setToast({ message: 'The file must be under 8 MB.', kind: 'error' });
      return;
    }
    setDocBusy(busyKey);
    try {
      const token = await user.getIdToken();
      const form = new FormData();
      form.append('file', file);
      form.append('empCode', code);
      form.append('label', label);
      const res = await fetch('/api/employee-doc', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (res.status === 413) throw new Error('Upload too large for the server. Choose a smaller file.');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || typeof data.url !== 'string' || !data.url.startsWith('https://')) {
        throw new Error(data?.error || 'Document upload failed (HTTP ' + res.status + ').');
      }
      if (editingRef.current?.code.trim() !== code) return;
      apply(data.url);
      setFailedDoc(null);
      setErr(null);
      if (isNew) {
        setToast({ message: 'File uploaded. Save the new employee to attach it.', kind: 'ok' });
        return;
      }
      try {
        await saveEmployeeFileUrl(code, busyKey, data.url, user.uid, label);
        setToast({ message: 'Uploaded and saved on this employee.', kind: 'ok' });
      } catch {
        const message = 'File uploaded but Firestore could not save the link. Click Save to retry.';
        setErr(message);
        setToast({ message, kind: 'error' });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Document upload failed.';
      setFailedDoc(busyKey);
      setErr(message);
      setToast({ message, kind: 'error' });
    } finally {
      setDocBusy(null);
    }
  };

  const openEmployee = useCallback((e: Employee, asNew = false) => {
    const copy = { ...e };
    setFailedDoc(null);
    setEditing(copy);
    setDeskPin('');
    setPinChoice('keep');
    setIsNew(asNew);
    setBaseline(JSON.stringify(copy));
    setDirty(asNew);
    setErr(null);
    setVtypeManual(copy.spons === 'Outside Group');
  }, []);

  useEffect(() => {
    if (!editing) {
      setDirty(false);
      return;
    }
    setDirty(JSON.stringify(editing) !== baseline);
  }, [editing, baseline]);

  useEffect(() => {
    if (!user || !editing?.code || isNew) return;
    const code = editing.code;
    let cancel = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(`/api/employee-doc?empCode=${encodeURIComponent(code)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; files?: Record<string, string>; error?: string } | null;
        if (cancel) return;
        if (!res.ok || !data?.ok || !data.files) throw new Error(data?.error || 'Could not load documents (HTTP ' + res.status + ').');
        const found = Object.entries(data.files).filter(([, url]) => url.startsWith('https://'));
        if (!found.length) return;
        setEditing((current) => {
          if (!current || current.code !== code) return current;
          const next = { ...current };
          let changed = false;
          for (const [key, url] of found) {
            const field = key as 'f_pass' | 'f_visa' | 'f_eid' | 'f_lab' | 'f_con';
            if (!next[field]) {
              next[field] = url;
              changed = true;
            }
          }
          return changed ? next : current;
        });
      } catch (e) {
        if (!cancel) setToast({ message: e instanceof Error ? e.message : 'Could not load documents.', kind: 'error' });
      }
    })();
    return () => {
      cancel = true;
    };
  }, [editing?.code, isNew, user]);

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

  const markVerified = async (emp: Employee, verified: boolean) => {
    if (!user) return;
    try {
      await setEmployeeVerified(emp.code, verified, user.uid);
      if (editing?.code === emp.code) {
        setEditing({ ...editing, verified, verifiedAt: verified ? new Date().toISOString() : undefined });
      }
      setToast({ message: verified ? `${emp.name} verified` : `${emp.name} is not verified`, kind: 'ok' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not update verification', kind: 'error' });
    }
  };

  const onLeaveToday = (code: string) => {
    const t = todayISO();
    return leaves.some((l) => l.emp === code && l.status === 'Approved' && l.start <= t && l.end >= t);
  };

  const save = async () => {
    if (!editing || !user || saving || docBusy) return;
    if (failedDoc) {
      setErr('Retry the failed upload or reopen the employee to discard it before saving.');
      return;
    }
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
      setIsNew(false);
      setBaseline(JSON.stringify(cleaned));
      setEditing(cleaned);
      setToast({ message: isNew ? `Added ${name}` : 'Changes saved', kind: 'ok' });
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
      <Toast message={toast?.message || null} kind={toast?.kind || 'ok'} onDone={clearToast} ms={4000} />
      {preview && (
        <div className="doc-preview" role="dialog" aria-modal="true" aria-label={preview.title}>
          <div className="doc-preview-bar">
            <strong>{preview.title}</strong>
            <span className="row">
              <a className="btn" href={preview.url} target="_blank" rel="noreferrer">
                Open
              </a>
              <button type="button" className="btn" onClick={() => setPreview(null)}>
                Close
              </button>
            </span>
          </div>
          {preview.kind === 'image' || docKind(preview.url) === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="doc-preview-img" src={preview.url} alt="" />
          ) : preview.kind === 'pdf' || docKind(preview.url) === 'pdf' || /drive\.google\.com\/file\//.test(preview.url) ? (
            <iframe className="doc-preview-frame" title={preview.title} src={previewSrc(preview.url, preview.kind)} />
          ) : (
            <p className="doc-preview-note">
              This link is not a PDF or PNG stored here. Use Open to view it, or upload a PDF or PNG to preview it on this form.
            </p>
          )}
        </div>
      )}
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
                            <button
                              type="button"
                              className={`pill ${e.verified ? 'pill-green' : 'pill-grey'}`}
                              style={{ marginLeft: 6 }}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                void markVerified(e, !e.verified);
                              }}
                            >
                              {e.verified ? 'Verified' : 'Verify'}
                            </button>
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
                  {e.verified ? ' · Verified' : ''}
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
        onClose={() => { if (!docBusy) setEditing(null); }}
        footer={
          editing && (
            <div className="row">
              {dirty && <span className="save-hint">Unsaved changes</span>}
              {!isNew && (
                <button
                  type="button"
                  className={editing.verified ? 'btn' : 'btn primary'}
                  onClick={() => void markVerified(editing, !editing.verified)}
                >
                  {editing.verified ? 'Verified' : 'Verify'}
                </button>
              )}
              <button type="button" className="btn primary" disabled={!!docBusy || saving} onClick={() => void save()}>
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
                  disabled={!isNew || !!docBusy || !!editing.docs?.some(row => row.url) || !!(editing.f_pass || editing.f_visa || editing.f_eid || editing.f_lab || editing.f_con)}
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
                <select
                  value={editing.spons || ''}
                  onChange={(e) => {
                    const spons = e.target.value;
                    setEditing({ ...editing, spons });
                    setVtypeManual(spons === 'Outside Group');
                  }}
                >
                  <option value="">No information</option>
                  {withSelectOptions(config.lists?.companies || [], editing.spons).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <EmptyHint show={isBlank(editing.spons)} />
              </label>
              <label>
                Visa type
                {editing.spons === 'Outside Group' ? (
                  <div className="visa-type-edit">
                    <select
                      value={
                        (config.lists?.vtype || []).includes(editing.vtype || '')
                          ? editing.vtype || ''
                          : editing.vtype
                            ? '__custom__'
                            : ''
                      }
                      onChange={(e) => {
                        const next = e.target.value;
                        if (next === '__custom__') {
                          setVtypeManual(true);
                          queueMicrotask(() => vtypeInputRef.current?.focus());
                          return;
                        }
                        setEditing({ ...editing, vtype: next });
                        setVtypeManual(next === '');
                      }}
                    >
                      <option value="">No information</option>
                      {(config.lists?.vtype || []).map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                      <option value="__custom__">Type manually</option>
                    </select>
                    <div className="visa-type-row">
                      <input
                        ref={vtypeInputRef}
                        value={editing.vtype === '__custom__' ? '' : editing.vtype || ''}
                        placeholder="Type the visa type"
                        onChange={(e) => {
                          setVtypeManual(true);
                          setEditing({ ...editing, vtype: e.target.value });
                        }}
                      />
                      <button
                        type="button"
                        className="btn ghost visa-type-edit-btn"
                        onClick={(e) => {
                          e.preventDefault();
                          setVtypeManual(true);
                          queueMicrotask(() => {
                            vtypeInputRef.current?.focus();
                            vtypeInputRef.current?.select();
                          });
                        }}
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                ) : (
                  <select value={editing.vtype || ''} onChange={(e) => setEditing({ ...editing, vtype: e.target.value })}>
                    <option value="">No information</option>
                    {withSelectOptions(config.lists?.vtype || [], editing.vtype).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
                <EmptyHint show={isBlank(editing.vtype) && editing.spons !== 'Outside Group'} />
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
            <h3>Documents</h3>
            <div className="doc-board">
              {(
                [
                  ['f_pass', 'l_pass', 'Passport'],
                  ['f_visa', 'l_visa', 'Visa'],
                  ['f_eid', 'l_eid', 'Emirates ID'],
                  ['f_lab', 'l_lab', 'Labour'],
                  ['f_con', 'l_con', 'Contract'],
                ] as const
              ).map(([fileKey, linkKey, label]) => {
                const storedLink = (editing[linkKey] as string) || '';
                const storedFile =
                  (editing[fileKey] as string) ||
                  (storedLink.startsWith('http') && !isSheetLink(storedLink) ? storedLink : '');
                const shown = storedFile;
                return (
                  <DocFileCard
                    key={fileKey}
                    title={label}
                    url={shown}
                    busy={docBusy === fileKey}
                    onPreview={() => {
                      if (!shown) return;
                      setPreview({ title: label, url: shown, kind: docKind(shown) });
                    }}
                    onFile={(file) =>
                      void uploadEmployeeFile(file, fileKey, label, (url) =>
                        setEditing((current) => (current ? { ...current, [fileKey]: url } : current)),
                      )
                    }
                  />
                );
              })}
            </div>
            {(['l_pass', 'l_visa', 'l_eid', 'l_lab', 'l_con'] as const).some((key) => isSheetLink((editing[key] as string) || '')) && (
              <div className="doc-drive-list">
                <h3>Google Drive</h3>
                {(
                  [
                    ['l_pass', 'Passport'],
                    ['l_visa', 'Visa'],
                    ['l_eid', 'Emirates ID'],
                    ['l_lab', 'Labour'],
                    ['l_con', 'Contract'],
                  ] as const
                ).map(([key, label]) => {
                  const link = (editing[key] as string) || '';
                  if (!isSheetLink(link)) return null;
                  return (
                    <div key={key} className="doc-drive">
                      <a href={link} target="_blank" rel="noreferrer">
                        <span>{label}</span>
                        <small>{link.replace(/^https?:\/\//, '')}</small>
                      </a>
                      <a className="doc-replace" href={driveDownloadUrl(link)} target="_blank" rel="noreferrer">
                        Download
                      </a>
                    </div>
                  );
                })}
              </div>
            )}
            <h3>More documents</h3>
            <div className="doc-add-row">
              {EXTRA_DOC_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="doc-add"
                  onClick={() => {
                    const doc: EmployeeDoc = {
                      id: newDocId(),
                      label: preset === 'Other' ? 'Document' : preset,
                      url: '',
                    };
                    setEditing({ ...editing, docs: [...(editing.docs || []), doc] });
                  }}
                >
                  + {preset}
                </button>
              ))}
            </div>
            {(editing.docs || []).length > 0 && (
              <div className="doc-board">
                {(editing.docs || []).map((doc, i) => (
                  <DocFileCard
                    key={doc.id}
                    title={
                      <input
                        className="doc-name"
                        value={doc.label}
                        aria-label="Document name"
                        onChange={(e) => {
                          const docs = [...(editing.docs || [])];
                          docs[i] = { ...docs[i], label: e.target.value };
                          setEditing({ ...editing, docs });
                        }}
                      />
                    }
                    url={doc.url || ''}
                    busy={docBusy === doc.id}
                    onPreview={() => {
                      const shown = doc.url || '';
                      if (!shown) return;
                      setPreview({ title: doc.label || 'Document', url: shown, kind: docKind(shown) });
                    }}
                    onFile={(file) =>
                      void uploadEmployeeFile(file, doc.id, doc.label || 'Document', (url) => {
                        setEditing((current) => {
                          if (!current) return current;
                          const docs = [...(current.docs || [])];
                          const at = docs.findIndex((row) => row.id === doc.id);
                          if (at < 0) return current;
                          docs[at] = { ...docs[at], url };
                          return { ...current, docs };
                        });
                      })
                    }
                    onRemove={() => {
                      const docs = (editing.docs || []).filter((d) => d.id !== doc.id);
                      setEditing({ ...editing, docs: docs.length ? docs : undefined });
                    }}
                  >
                    <label className="doc-expiry">
                      Expiry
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
                  </DocFileCard>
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
              <button type="button" className="btn primary" disabled={!!docBusy || saving || !dirty} onClick={() => void save()}>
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
