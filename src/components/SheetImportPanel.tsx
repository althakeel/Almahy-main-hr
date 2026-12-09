import { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  importStaffSheetFromFile,
  importStaffSheetFromGoogle,
  pushCachedRegisterToFirestore,
  STAFF_SHEET_ID,
  type ImportProgress,
} from '../lib/sheetImport';

export function SheetImportPanel({ compact = false }: { compact?: boolean }) {
  const { user, isOwner } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<ImportProgress | null>(null);

  if (!isOwner || !user) return null;

  const runRemote = async () => {
    setImporting(true);
    setResult(null);
    setStatus('Downloading Google Sheet…');
    try {
      sessionStorage.removeItem('almahy-sheet-autoload');
      const r = await importStaffSheetFromGoogle(user, STAFF_SHEET_ID, (p) => {
        setStatus(`${p.phase} (${p.imported})`);
      });
      setResult(r);
      setStatus(r.phase);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const runFile = async (file: File) => {
    setImporting(true);
    setResult(null);
    setStatus(`Reading ${file.name}…`);
    try {
      const r = await importStaffSheetFromFile(user, file, (p) => setStatus(`${p.phase} (${p.imported})`));
      setResult(r);
      setStatus(r.phase);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="panel stack">
      <h3>{compact ? 'Load Google Sheet' : 'Import from Google Sheet'}</h3>
      <p className="muted">
        Keeps one copy in the Google Sheet and one copy in Firebase. Import refreshes both the app
        snapshot and Firestore staff / family / quotas.
      </p>
      <div className="row">
        <button type="button" className="btn primary" disabled={importing} onClick={() => void runRemote()}>
          {importing ? 'Importing…' : 'Import from Google Sheet now'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={importing}
          onClick={() => {
            setImporting(true);
            setResult(null);
            setStatus('Copying sheet snapshot → Firebase…');
            void pushCachedRegisterToFirestore(user, (p) => setStatus(p.phase))
              .then((r) => {
                setResult(r);
                setStatus(r.phase);
                sessionStorage.removeItem('almahy-firestore-sync');
              })
              .catch((e) => setStatus(e instanceof Error ? e.message : 'Copy failed'))
              .finally(() => setImporting(false));
          }}
        >
          Copy sheet → Firebase
        </button>
        <button type="button" className="btn" disabled={importing} onClick={() => fileRef.current?.click()}>
          Upload Excel (.xlsx)
        </button>
        <a
          className="btn"
          href={`https://docs.google.com/spreadsheets/d/${STAFF_SHEET_ID}/edit`}
          target="_blank"
          rel="noreferrer"
        >
          Open sheet
        </a>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void runFile(f);
            e.target.value = '';
          }}
        />
      </div>
      {status && (
        <div className={/fail|error|Could not|No employees/i.test(status) ? 'error-box' : 'muted'} role="status">
          {status}
        </div>
      )}
      {result && result.issues.length > 0 && (
        <details>
          <summary>Data review ({result.issues.length})</summary>
          <ul>
            {result.issues.slice(0, 40).map((iss, i) => (
              <li key={i}>
                {iss.sheet} row {iss.row}: {iss.issue}
                {iss.raw ? ` · ${iss.raw}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
