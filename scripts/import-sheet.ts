/**
 * Import the Almahy staff register into Firestore (full copy of sheet data).
 *
 * Usage:
 *   1. npm run sync:sheet
 *   2. Place Firebase service account JSON at serviceAccount.json (project root)
 *   3. npm run import:sheet
 *
 * Writes employees / family / quotas with stable document IDs (merge).
 */
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { parseStaffWorkbook } from '../src/lib/sheetParse.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const XLSX_PATH = process.env.SHEET_PATH || path.join(ROOT, 'data', 'staff-register.xlsx');
const CACHE_PATH = path.join(ROOT, 'public', 'data', 'register-cache.json');
const SA_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(ROOT, 'serviceAccount.json');

function stripUndefined<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

async function main() {
  if (!fs.existsSync(SA_PATH)) {
    console.error(`Missing service account at ${SA_PATH}`);
    console.error('Firebase Console → Project settings → Service accounts → Generate new private key');
    console.error('Save as serviceAccount.json in the project root, then re-run.');
    process.exit(1);
  }

  let employees: ReturnType<typeof parseStaffWorkbook>['employees'] = [];
  let family: ReturnType<typeof parseStaffWorkbook>['family'] = [];
  let quotas: ReturnType<typeof parseStaffWorkbook>['quotas'] = [];
  let issues: ReturnType<typeof parseStaffWorkbook>['issues'] = [];

  if (fs.existsSync(XLSX_PATH)) {
    const buf = fs.readFileSync(XLSX_PATH);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const parsed = parseStaffWorkbook(ab);
    employees = parsed.employees;
    family = parsed.family;
    quotas = parsed.quotas;
    issues = parsed.issues;
    console.log(`Parsed xlsx: ${employees.length} staff, ${family.length} family, ${quotas.length} quotas`);
  } else if (fs.existsSync(CACHE_PATH)) {
    const cache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8')) as {
      employees?: typeof employees;
      family?: typeof family;
      quotas?: typeof quotas;
    };
    employees = cache.employees || [];
    family = cache.family || [];
    quotas = cache.quotas || [];
    console.log(`Loaded register-cache.json: ${employees.length} staff`);
  } else {
    console.error('Missing spreadsheet and register-cache.json. Run: npm run sync:sheet');
    process.exit(1);
  }

  if (!employees.length) {
    console.error('No employees found to import.');
    process.exit(1);
  }

  if (!getApps().length) {
    initializeApp({ credential: cert(JSON.parse(fs.readFileSync(SA_PATH, 'utf8'))) });
  }
  const db = getFirestore();
  const now = new Date().toISOString();

  let batch = db.batch();
  let ops = 0;
  const flush = async () => {
    if (!ops) return;
    await batch.commit();
    batch = db.batch();
    ops = 0;
  };

  for (const emp of employees) {
    batch.set(
      db.collection('employees').doc(emp.code),
      stripUndefined({ ...emp, updatedAt: now, updatedBy: 'import-sheet' }),
      { merge: true },
    );
    ops += 1;
    if (ops >= 400) await flush();
  }
  for (const f of family) {
    const id = f.id || `fam-${ops}`;
    batch.set(
      db.collection('family').doc(id),
      stripUndefined({ ...f, id, updatedAt: now, updatedBy: 'import-sheet' }),
      { merge: true },
    );
    ops += 1;
    if (ops >= 400) await flush();
  }
  for (const q of quotas) {
    const id = q.id || `quota-${ops}`;
    batch.set(
      db.collection('quotas').doc(id),
      stripUndefined({ ...q, id, updatedAt: now, updatedBy: 'import-sheet' }),
      { merge: true },
    );
    ops += 1;
    if (ops >= 400) await flush();
  }
  await flush();

  const reportPath = path.join(ROOT, 'data', 'data-review.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(issues, null, 2));
  console.log(
    `Done → Firebase: ${employees.length} employees, ${family.length} family, ${quotas.length} quotas`,
  );
  console.log(`Data review: ${reportPath} (${issues.length} issues)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
