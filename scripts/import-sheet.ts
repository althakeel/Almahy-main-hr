/**
 * Import the Almahy staff register Excel into Firestore.
 *
 * Usage:
 *   1. Download the Google Sheet as .xlsx into data/staff-register.xlsx
 *   2. Place a Firebase service account JSON at serviceAccount.json (project root)
 *   3. npm run import:sheet
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx') as typeof import('xlsx');

const ROOT = path.resolve(import.meta.dirname, '..');
const XLSX_PATH = process.env.SHEET_PATH || path.join(ROOT, 'data', 'staff-register.xlsx');
const SA_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(ROOT, 'serviceAccount.json');

type Review = { sheet: string; row: number; issue: string; raw?: string };

function parseFlexibleDate(raw: unknown): string | undefined {
  if (raw == null || raw === '') return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const epoch = Date.UTC(1899, 11, 30);
    const d = new Date(epoch + raw * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (!s || /^owner$/i.test(s)) return undefined;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m1 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m1) {
    const dd = m1[1].padStart(2, '0');
    const mm = m1[2].padStart(2, '0');
    let yyyy = m1[3];
    if (yyyy.length === 2) yyyy = `20${yyyy}`;
    return `${yyyy}-${mm}-${dd}`;
  }
  const t = Date.parse(s);
  if (!Number.isNaN(t)) return new Date(t).toISOString().slice(0, 10);
  return undefined;
}

function normCompany(s?: string): string | undefined {
  if (!s) return undefined;
  const u = s.toUpperCase().replace(/\s+/g, ' ').trim();
  const map: Record<string, string> = {
    'ALMAHY LEGAL': 'ALMAHY LEGAL',
    'ALMAHY LEGAL (IFZA)': 'ALMAHY LEGAL (IFZA)',
    'ALMAHY LEGAL (SPC)': 'ALMAHY LEGAL (SPC)',
    'ALMAHY INVESTMENT': 'ALMAHY INVESTMENT',
    'ALMAHY REAL ESTATE': 'ALMAHY REAL ESTATE',
    'CASA BAIT REAL ESTATE': 'CASA BAIT REAL ESTATE',
    'ALWAGIZ FEASIBILITY': 'ALWAGIZ FEASIBILITY',
    'AL THAKEEL GENERAL TRADING': 'AL THAKEEL GENERAL TRADING',
    'AL FATEH FEASIBILITY': 'AL FATEH FEASIBILITY',
    'SANAD INVESTMENT': 'SANAD INVESTMENT',
  };
  for (const [k, v] of Object.entries(map)) {
    if (u.includes(k.replace(/[()]/g, ''))) return v;
  }
  return s.trim();
}

function normNat(s?: string): string | undefined {
  if (!s) return undefined;
  const u = s.trim().toLowerCase();
  if (u.startsWith('egypt') || u === 'eqyptian') return 'Egyptian';
  if (u.startsWith('pakistan')) return 'Pakistani';
  if (u.startsWith('india')) return 'Indian';
  if (u.startsWith('filip') || u === 'philippines') return 'Filipino';
  return s.trim();
}

function parseSalary(raw: unknown): { sal?: number; cur?: string } {
  if (raw == null || raw === '') return {};
  if (typeof raw === 'number') return { sal: raw, cur: 'AED' };
  let s = String(raw).trim();
  let cur = 'AED';
  if (/EGP/i.test(s)) cur = 'EGP';
  s = s.replace(/AED|EGP|USD|,/gi, '').trim();
  if (s.startsWith('=')) {
    // crude eval of =3696+280
    const expr = s.slice(1).replace(/[^0-9+\-*/().]/g, '');
    try {
      // eslint-disable-next-line no-new-func
      const n = Function(`"use strict"; return (${expr})`)();
      if (typeof n === 'number' && Number.isFinite(n)) return { sal: n, cur };
    } catch {
      /* ignore */
    }
  }
  const n = Number(s);
  if (Number.isFinite(n)) return { sal: n, cur };
  return {};
}

function rowObj(headers: string[], row: unknown[]): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  headers.forEach((h, i) => {
    o[h] = row[i];
  });
  return o;
}

function pick(o: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    const found = Object.keys(o).find((h) => h.toLowerCase().replace(/\s+/g, '') === k.toLowerCase().replace(/\s+/g, ''));
    if (found && o[found] != null && o[found] !== '') return o[found];
  }
  return undefined;
}

async function main() {
  if (!fs.existsSync(XLSX_PATH)) {
    console.error(`Missing spreadsheet at ${XLSX_PATH}`);
    console.error('Download the Google Sheet as Excel and save it there.');
    process.exit(1);
  }
  if (!fs.existsSync(SA_PATH)) {
    console.error(`Missing service account at ${SA_PATH}`);
    process.exit(1);
  }

  if (!getApps().length) {
    initializeApp({ credential: cert(JSON.parse(fs.readFileSync(SA_PATH, 'utf8'))) });
  }
  const db = getFirestore();
  const wb = XLSX.readFile(XLSX_PATH);
  const review: Review[] = [];
  const usedCodes = new Set<string>();

  const writeEmp = async (code: string, data: Record<string, unknown>) => {
    let c = code;
    if (usedCodes.has(c)) c = `${c}b`;
    usedCodes.add(c);
    await db.collection('employees').doc(c).set({ ...data, code: c, updatedAt: new Date().toISOString(), updatedBy: 'import' }, { merge: true });
  };

  const sheetMap: { name: string; cat: string; codeFn: (row: Record<string, unknown>, i: number) => string }[] = [
    {
      name: 'EMPLOYEE LIST (DATA AND INFO)',
      cat: 'Active',
      codeFn: (r) => String(pick(r, ['code', 'emp code', 'employee code', 'id']) || '').trim() || `AL-${Math.random().toString(36).slice(2, 5)}`,
    },
    {
      name: 'UNDER CONTRACT ONLY',
      cat: 'Remote Contract',
      codeFn: (_r, i) => `C-${String(i + 1).padStart(2, '0')}`,
    },
    {
      name: 'ONLY UNDER THE VISA',
      cat: 'Visa Only (not working)',
      codeFn: (_r, i) => `V-${String(i + 1).padStart(2, '0')}`,
    },
    {
      name: 'CANCELLED ONLY UNDER THE VISA',
      cat: 'Visa Cancelled',
      codeFn: (_r, i) => `X-${String(i + 1).padStart(2, '0')}`,
    },
    {
      name: 'Resigned and Quit Data',
      cat: 'Left',
      codeFn: (r) => {
        const orig = String(pick(r, ['code', 'emp code', 'employee code', 'id']) || 'UNK').trim();
        return `EX-${orig}`;
      },
    },
  ];

  for (const sm of sheetMap) {
    const sheetName = wb.SheetNames.find((n) => n.toUpperCase().includes(sm.name.slice(0, 12).toUpperCase()) || n === sm.name) || sm.name;
    const sheet = wb.Sheets[sheetName];
    if (!sheet) {
      review.push({ sheet: sm.name, row: 0, issue: `Sheet not found (looked for ${sm.name})` });
      continue;
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' }) as unknown[][];
    if (rows.length < 2) continue;
    const headers = (rows[0] as unknown[]).map((h) => String(h || '').trim());
    let i = 0;
    for (let r = 1; r < rows.length; r++) {
      const raw = rowObj(headers, rows[r] as unknown[]);
      const name = String(pick(raw, ['name', 'employee name', 'full name']) || '').trim();
      if (!name) continue;
      i += 1;
      let code = sm.codeFn(raw, i - 1);
      if (sm.cat === 'Active' && !/^AL-/i.test(code) && /^\d+$/.test(code)) code = `AL-${code.padStart(3, '0')}`;

      let viss = parseFlexibleDate(pick(raw, ['visa issue', 'visa issue date', 'viss']));
      let vexp = parseFlexibleDate(pick(raw, ['visa expiry', 'visa expiry date', 'vexp', 'visa expire']));
      if (viss && vexp && viss > vexp) {
        review.push({ sheet: sheetName, row: r + 1, issue: 'Swapped visa issue/expiry', raw: name });
        [viss, vexp] = [vexp, viss];
      }

      const { sal, cur } = parseSalary(pick(raw, ['salary', 'sal', 'basic salary', 'monthly salary']));
      let vtype = String(pick(raw, ['visa type', 'vtype', 'visa']) || '').trim();
      const remarks = String(pick(raw, ['remarks', 'notes', 'remark']) || '');
      if (/own visa/i.test(remarks)) vtype = 'Own Visa';
      if (/spouse visa/i.test(remarks)) vtype = 'Spouse Visa';
      if (/family visa/i.test(remarks)) vtype = 'Family Visa';
      if (/freezone|free zone/i.test(remarks)) vtype = vtype || 'Employment Visa (Free Zone)';
      if (sm.cat === 'Remote Contract' && !vexp && !viss) vtype = vtype || 'Remote – No Visa';

      let spons = normCompany(String(pick(raw, ['sponsor', 'spons', 'visa sponsor', 'sponsored by']) || ''));
      let work = normCompany(String(pick(raw, ['company', 'work', 'working at', 'employer']) || ''));
      if (/own visa|spouse visa|family visa/i.test(vtype)) spons = spons || 'Outside Group';
      if (sm.cat === 'Visa Only (not working)') work = work || 'Outside Group';

      const paid = String(pick(raw, ['payroll', 'paid', 'paid/unpaid']) || '');
      const payroll = /unpaid|no/i.test(paid) ? 'No' : /paid|yes/i.test(paid) ? 'Yes' : undefined;

      let cancel: string | undefined;
      let reason: string | undefined;
      if (sm.cat === 'Visa Cancelled') cancel = 'Cancelled';
      if (sm.cat === 'Left') {
        const vs = String(pick(raw, ['visa status', 'cancel', 'cancellation']) || '');
        if (/cancel/i.test(vs)) cancel = 'Cancelled';
        else if (/active/i.test(vs)) cancel = 'Not Cancelled';
        else cancel = 'Unknown';
        reason = String(pick(raw, ['reason', 'leaving reason']) || '') || undefined;
        if (!reason && !parseFlexibleDate(pick(raw, ['leave date', 'left', 'date left']))) {
          reason = 'Not Recorded';
          review.push({ sheet: sheetName, row: r + 1, issue: 'Leaver missing reason/date — please confirm', raw: name });
        }
        if (/terminat/i.test(reason || '')) reason = 'Terminated';
        else if (/resign/i.test(reason || '')) reason = 'Resigned';
        else if (reason && reason !== 'Not Recorded') reason = reason;
      }

      const trailingNotes: string[] = [];
      let mail_p: string | undefined;
      let mail_c: string | undefined;
      let mob_p: string | undefined;
      let mob_c: string | undefined;
      for (const [, val] of Object.entries(raw)) {
        const s = String(val || '').trim();
        if (!s) continue;
        if (s.includes('@')) {
          if (!mail_c) mail_c = s;
          else mail_p = s;
        } else if (/^\+?\d[\d\s-]{6,}$/.test(s)) {
          if (!mob_c) mob_c = s;
          else mob_p = s;
        }
      }
      if (remarks) trailingNotes.push(remarks);

      if (!work) review.push({ sheet: sheetName, row: r + 1, issue: 'Missing company', raw: name });
      if (!vexp && sm.cat !== 'Remote Contract') review.push({ sheet: sheetName, row: r + 1, issue: 'Missing visa expiry', raw: name });
      const birth = parseFlexibleDate(pick(raw, ['birth', 'dob', 'date of birth']));
      if (birth && birth > '2015-01-01') review.push({ sheet: sheetName, row: r + 1, issue: 'Implausible birth date', raw: birth });
      if (sal && sal > 100000) review.push({ sheet: sheetName, row: r + 1, issue: 'Unusually high salary', raw: String(sal) });

      const hireRaw = pick(raw, ['hire', 'doj', 'date of joining', 'joining']);
      let hire = parseFlexibleDate(hireRaw);
      if (String(hireRaw || '').toLowerCase() === 'owner') {
        hire = undefined;
        trailingNotes.push('Owner');
      }

      await writeEmp(code, {
        name,
        cat: sm.cat,
        title: String(pick(raw, ['title', 'job title', 'position']) || '') || undefined,
        work,
        spons,
        vtype: vtype || undefined,
        nat: normNat(String(pick(raw, ['nationality', 'nat']) || '')),
        sex: String(pick(raw, ['sex', 'gender']) || '') || undefined,
        birth,
        hire,
        leave: parseFlexibleDate(pick(raw, ['leave date', 'left', 'date left'])),
        reason,
        cancel,
        sal,
        cur,
        payroll,
        method: String(pick(raw, ['method', 'payment method']) || '') || undefined,
        exch: String(pick(raw, ['exchange', 'exch', 'bank']) || '') || undefined,
        pexp: parseFlexibleDate(pick(raw, ['passport expiry', 'pexp', 'passport'])),
        viss,
        vexp,
        visit: parseFlexibleDate(pick(raw, ['visit', 'visit visa', 'visit expiry'])),
        eid: parseFlexibleDate(pick(raw, ['eid', 'emirates id', 'emirates'])),
        lab: parseFlexibleDate(pick(raw, ['labour', 'labor', 'labour card'])),
        mob_p,
        mob_c,
        mail_p,
        mail_c,
        notes: trailingNotes.join(' | ') || undefined,
        archived: false,
      });
    }
    console.log(`Imported sheet ${sheetName}`);
  }

  // FAMILY
  const famSheet = wb.SheetNames.find((n) => /family/i.test(n));
  if (famSheet) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[famSheet], { header: 1, defval: '' }) as unknown[][];
    const headers = (rows[0] as unknown[]).map((h) => String(h || '').trim());
    for (let r = 1; r < rows.length; r++) {
      const raw = rowObj(headers, rows[r] as unknown[]);
      const name = String(pick(raw, ['name']) || '').trim();
      if (!name) continue;
      await db.collection('family').add({
        name,
        principal: String(pick(raw, ['principal', 'sponsor', 'employee']) || ''),
        rel: String(pick(raw, ['relation', 'rel', 'relationship']) || 'Other'),
        sex: String(pick(raw, ['sex', 'gender']) || '') || undefined,
        birth: parseFlexibleDate(pick(raw, ['birth', 'dob'])),
        nat: normNat(String(pick(raw, ['nationality', 'nat']) || '')),
        emirate: String(pick(raw, ['emirate']) || '') || undefined,
        vexp: parseFlexibleDate(pick(raw, ['visa expiry', 'vexp'])),
        notes: String(pick(raw, ['notes']) || '') || undefined,
        order: r,
        updatedAt: new Date().toISOString(),
        updatedBy: 'import',
      });
    }
    console.log(`Imported family from ${famSheet}`);
  }

  // VISA ALLOCATION
  const quotaSheet = wb.SheetNames.find((n) => /visa alloc|allocation|quota/i.test(n));
  if (quotaSheet) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[quotaSheet], { header: 1, defval: '' }) as unknown[][];
    const headers = (rows[0] as unknown[]).map((h) => String(h || '').trim());
    for (let r = 1; r < rows.length; r++) {
      const raw = rowObj(headers, rows[r] as unknown[]);
      const licence = String(pick(raw, ['licence', 'license', 'company licence', 'company']) || '').trim();
      if (!licence) continue;
      const total = Number(pick(raw, ['total', 'quota', 'allocation']) || 0);
      await db.collection('quotas').add({
        licence,
        company: normCompany(String(pick(raw, ['register', 'register name', 'short name']) || licence)) || licence,
        total: Number.isFinite(total) ? total : 0,
        cost: String(pick(raw, ['cost']) || '') || undefined,
        notes: String(pick(raw, ['notes']) || '') || undefined,
        order: r,
        updatedAt: new Date().toISOString(),
        updatedBy: 'import',
      });
    }
    console.log(`Imported quotas from ${quotaSheet}`);
  }

  const reportPath = path.join(ROOT, 'data', 'data-review.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(review, null, 2));
  console.log(`Done. Data review: ${reportPath} (${review.length} issues)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
