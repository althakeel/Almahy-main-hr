import { doc, writeBatch } from 'firebase/firestore';
import type { User as AuthUser } from 'firebase/auth';
import { db } from './firebase';
import { nowISO } from './dates';
import { loadLocalRegister, saveLocalRegister } from './localRegister';
import { parseStaffWorkbook, type ParseIssue } from './sheetParse';

/** Almahy staff register spreadsheet */
export const STAFF_SHEET_ID = '1nZ90eHbxaOPVUWI1S1giuUFHICLgo2SG';

export type ImportProgress = {
  phase: string;
  imported: number;
  issues: ParseIssue[];
  firestoreOk?: boolean;
  firestoreError?: string;
  usedLocalCache?: boolean;
};

async function fetchWorkbookBytes(): Promise<ArrayBuffer> {
  // 1) Dev/prod same-origin copy (refreshed by npm run sync:sheet)
  const local = await fetch(`/data/staff-register.xlsx?ts=${Date.now()}`, { cache: 'no-store' });
  if (local.ok) return local.arrayBuffer();

  // 2) Vite proxy to Google export (avoids browser CORS)
  const proxied = await fetch(`/api/google-sheet.xlsx?ts=${Date.now()}`, { cache: 'no-store' });
  if (proxied.ok) return proxied.arrayBuffer();

  throw new Error(
    'Could not download the Google Sheet. Run `npm run sync:sheet` then refresh, or upload the .xlsx in Settings.',
  );
}

/** Firestore rejects `undefined` fields — strip them before write. */
function stripUndefined<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export async function persistRegisterToFirestore(
  user: AuthUser,
  employees: ReturnType<typeof parseStaffWorkbook>['employees'],
  family: ReturnType<typeof parseStaffWorkbook>['family'],
  quotas: ReturnType<typeof parseStaffWorkbook>['quotas'],
): Promise<void> {
  let batch = writeBatch(db);
  let ops = 0;
  const flush = async () => {
    if (!ops) return;
    await batch.commit();
    batch = writeBatch(db);
    ops = 0;
  };
  for (const emp of employees) {
    batch.set(
      doc(db, 'employees', emp.code),
      stripUndefined({ ...emp, updatedBy: user.uid, updatedAt: nowISO() }),
      { merge: true },
    );
    ops += 1;
    if (ops >= 400) await flush();
  }
  for (const f of family) {
    const id = f.id || `fam-${ops}`;
    batch.set(
      doc(db, 'family', id),
      stripUndefined({ ...f, id, updatedBy: user.uid, updatedAt: nowISO() }),
      { merge: true },
    );
    ops += 1;
    if (ops >= 400) await flush();
  }
  for (const q of quotas) {
    const id = q.id || `quota-${ops}`;
    batch.set(
      doc(db, 'quotas', id),
      stripUndefined({ ...q, id, updatedBy: user.uid, updatedAt: nowISO() }),
      { merge: true },
    );
    ops += 1;
    if (ops >= 400) await flush();
  }
  await flush();
}

/** Push the bundled/local Google Sheet snapshot into Firestore (Owner). */
export async function pushCachedRegisterToFirestore(
  user: AuthUser,
  onProgress?: (p: ImportProgress) => void,
): Promise<ImportProgress> {
  const progress: ImportProgress = { phase: 'Loading sheet snapshot…', imported: 0, issues: [] };
  onProgress?.({ ...progress });

  let employees = loadLocalRegister()?.employees || [];
  let family = loadLocalRegister()?.family || [];
  let quotas = loadLocalRegister()?.quotas || [];

  if (!employees.length) {
    const res = await fetch(`/data/register-cache.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('register-cache.json missing — run npm run sync:sheet');
    const data = (await res.json()) as {
      employees?: typeof employees;
      family?: typeof family;
      quotas?: typeof quotas;
    };
    employees = data.employees || [];
    family = data.family || [];
    quotas = data.quotas || [];
    if (employees.length) {
      saveLocalRegister({
        at: nowISO(),
        employees,
        family,
        quotas,
        source: 'google-sheet',
        sheetId: STAFF_SHEET_ID,
      });
    }
  }

  if (!employees.length) throw new Error('No staff in sheet snapshot to copy into Firebase.');

  progress.imported = employees.length + family.length + quotas.length;
  progress.phase = `Saving ${employees.length} staff to Firebase…`;
  onProgress?.({ ...progress });

  try {
    await persistRegisterToFirestore(user, employees, family, quotas);
    progress.firestoreOk = true;
    progress.phase = `Done — ${employees.length} staff + ${family.length} family + ${quotas.length} quotas → Firebase (sheet copy kept)`;
  } catch (e) {
    progress.firestoreOk = false;
    progress.firestoreError = e instanceof Error ? e.message : 'Firestore write failed';
    progress.phase = `Firebase copy failed: ${progress.firestoreError}`;
  }
  onProgress?.({ ...progress });
  return progress;
}

export async function importStaffSheetFromGoogle(
  user: AuthUser,
  _spreadsheetId = STAFF_SHEET_ID,
  onProgress?: (p: ImportProgress) => void,
): Promise<ImportProgress> {
  const progress: ImportProgress = { phase: 'Downloading Google Sheet…', imported: 0, issues: [] };
  onProgress?.({ ...progress });

  const buf = await fetchWorkbookBytes();
  progress.phase = 'Parsing workbook…';
  onProgress?.({ ...progress });

  const parsed = parseStaffWorkbook(buf);
  progress.issues = parsed.issues;
  progress.imported = parsed.employees.length + parsed.family.length + parsed.quotas.length;

  if (!parsed.employees.length) {
    throw new Error(
      `No employees found. Tabs: ${parsed.sheetNames.join(', ')}. Expected an EMPLOYEE LIST tab.`,
    );
  }

  saveLocalRegister({
    at: nowISO(),
    employees: parsed.employees,
    family: parsed.family,
    quotas: parsed.quotas,
    source: 'google-sheet',
    sheetId: STAFF_SHEET_ID,
  });
  progress.usedLocalCache = true;
  window.dispatchEvent(new CustomEvent('almahy-register-imported'));

  progress.phase = 'Saving to Firebase…';
  onProgress?.({ ...progress });
  try {
    await persistRegisterToFirestore(user, parsed.employees, parsed.family, parsed.quotas);
    progress.firestoreOk = true;
    progress.phase = `Done — ${parsed.employees.length} staff from Google Sheet → Firebase`;
  } catch (e) {
    progress.firestoreOk = false;
    progress.firestoreError = e instanceof Error ? e.message : 'Firestore write failed';
    progress.phase = `Done — ${parsed.employees.length} staff loaded from Google Sheet (browser). Firebase: ${progress.firestoreError}`;
  }
  onProgress?.({ ...progress });
  return progress;
}

export async function importStaffSheetFromFile(
  user: AuthUser,
  file: File,
  onProgress?: (p: ImportProgress) => void,
): Promise<ImportProgress> {
  const progress: ImportProgress = { phase: 'Reading Excel file…', imported: 0, issues: [] };
  onProgress?.({ ...progress });
  const buf = await file.arrayBuffer();
  const parsed = parseStaffWorkbook(buf);
  progress.issues = parsed.issues;
  progress.imported = parsed.employees.length + parsed.family.length + parsed.quotas.length;
  if (!parsed.employees.length) throw new Error('No employees found in this Excel file.');

  saveLocalRegister({
    at: nowISO(),
    employees: parsed.employees,
    family: parsed.family,
    quotas: parsed.quotas,
    source: 'google-sheet',
    sheetId: file.name,
  });
  progress.usedLocalCache = true;
  window.dispatchEvent(new CustomEvent('almahy-register-imported'));

  progress.phase = 'Saving to Firebase…';
  onProgress?.({ ...progress });
  try {
    await persistRegisterToFirestore(user, parsed.employees, parsed.family, parsed.quotas);
    progress.firestoreOk = true;
    progress.phase = `Done — ${parsed.employees.length} staff imported`;
  } catch (e) {
    progress.firestoreOk = false;
    progress.firestoreError = e instanceof Error ? e.message : 'Firestore write failed';
    progress.phase = `Done — ${parsed.employees.length} staff loaded in browser. Firebase: ${progress.firestoreError}`;
  }
  onProgress?.({ ...progress });
  return progress;
}
