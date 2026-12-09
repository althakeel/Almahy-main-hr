import { doc, writeBatch } from 'firebase/firestore';
import type { User as AuthUser } from 'firebase/auth';
import { db } from './firebase';
import { nowISO } from './dates';
import { saveLocalRegister } from './localRegister';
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

async function persistToFirestore(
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
    batch.set(doc(db, 'employees', emp.code), { ...emp, updatedBy: user.uid }, { merge: true });
    ops += 1;
    if (ops >= 400) await flush();
  }
  for (const f of family) {
    batch.set(doc(db, 'family', f.id!), { ...f, updatedBy: user.uid }, { merge: true });
    ops += 1;
    if (ops >= 400) await flush();
  }
  for (const q of quotas) {
    batch.set(doc(db, 'quotas', q.id!), { ...q, updatedBy: user.uid }, { merge: true });
    ops += 1;
    if (ops >= 400) await flush();
  }
  await flush();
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
    await persistToFirestore(user, parsed.employees, parsed.family, parsed.quotas);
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
    await persistToFirestore(user, parsed.employees, parsed.family, parsed.quotas);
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
