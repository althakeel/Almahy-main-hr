import * as XLSX from 'xlsx';
import type { Employee, FamilyMember, Quota } from '../types';
import { parseFlexibleDate, nowISO } from './dates';

export type ParseIssue = { sheet: string; row: number; issue: string; raw?: string };

function excelDate(v: unknown): string | undefined {
  if (v == null || v === '') return undefined;
  if (typeof v === 'string' && /^owner$/i.test(v.trim())) return undefined;
  return parseFlexibleDate(v);
}

function normCompany(s?: string): string | undefined {
  if (!s) return undefined;
  const t = s.replace(/\s+/g, ' ').trim();
  if (!t) return undefined;
  const u = t.toUpperCase();
  if (u.includes('ALMAHY') && u.includes('LEGAL') && u.includes('IFZA')) return 'ALMAHY LEGAL (IFZA)';
  if (u.includes('ALMAHY') && u.includes('LEGAL') && u.includes('SPC')) return 'ALMAHY LEGAL (SPC)';
  if (u.includes('ALMAHY') && u.includes('LEGAL')) return 'ALMAHY LEGAL';
  if (u.includes('ALMAHY') && u.includes('INVEST')) return 'ALMAHY INVESTMENT';
  if (u.includes('ALMAHY') && u.includes('REAL')) return 'ALMAHY REAL ESTATE';
  if (u.includes('CASA BAIT')) return 'CASA BAIT REAL ESTATE';
  if (u.includes('ALWAGIZ')) return 'ALWAGIZ FEASIBILITY';
  if (u.includes('THAKEEL')) return 'AL THAKEEL GENERAL TRADING';
  if (u.includes('FATEH')) return 'AL FATEH FEASIBILITY';
  if (u.includes('SANAD')) return 'SANAD INVESTMENT';
  return t;
}

function normNat(s?: string): string | undefined {
  if (!s) return undefined;
  const u = s.trim().toLowerCase();
  if (u.startsWith('egypt') || u === 'eqyptian') return 'Egyptian';
  if (u.startsWith('pakistan')) return 'Pakistani';
  if (u.startsWith('india')) return 'Indian';
  if (u.startsWith('filip')) return 'Filipino';
  return s.trim();
}

function cell(row: unknown[], idx: number): unknown {
  return row[idx];
}

function str(row: unknown[], idx: number): string {
  return String(cell(row, idx) ?? '').trim();
}

function findHeaderRow(rows: unknown[][], nameHints: string[]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const joined = (rows[i] || []).map((c) => String(c || '').toLowerCase()).join('|');
    if (nameHints.some((h) => joined.includes(h.toLowerCase()))) return i;
  }
  return 0;
}

function headerIndex(headers: string[], ...aliases: string[]): number {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  for (const a of aliases) {
    const target = norm(a);
    const exact = headers.findIndex((h) => norm(h) === target);
    if (exact >= 0) return exact;
  }
  for (const a of aliases) {
    const target = norm(a);
    // Prefer shorter header equals-ish matches; avoid "VISA" matching "VISA EMIRATES"
    const i = headers.findIndex((h) => {
      const n = norm(h);
      if (!n) return false;
      if (n === target) return true;
      if (target.length <= 4) return false; // short tokens must be exact
      return n.includes(target) || target.includes(n);
    });
    if (i >= 0) return i;
  }
  return -1;
}

function mapEmployeeRow(
  headers: string[],
  row: unknown[],
  cat: Employee['cat'],
  fallbackCode: string,
  sheet: string,
  rowNum: number,
  issues: ParseIssue[],
): Employee | null {
  const iCode = headerIndex(headers, 'EMPLOYEE NO.', 'EMPLOYEE NO', 'code');
  const iName = headerIndex(headers, 'Employee Name', "EMPLOYEE'S NAME", 'name');
  const iCo = headerIndex(headers, 'UNDER THE COMPANY OF', 'UNDER THE COMPANY OF:');
  const iHire = headerIndex(headers, 'DATE OF EMPLOYMENT');
  const iPass = headerIndex(headers, 'Passport Expiry Date');
  const iBirth = headerIndex(headers, 'BIRTH DATE');
  const iSex = headerIndex(headers, 'SEX');
  const iIns = headerIndex(headers, 'HEALTH INSURANCE');
  const iStatus = headerIndex(headers, 'STATUS');
  const iVisaEm = headerIndex(headers, 'VISA EMIRATES');
  const iSal = headerIndex(headers, 'SALARY');
  const iNat = headerIndex(headers, 'NATIONALITY');
  const iPassLink = headerIndex(headers, 'PASSPORT');
  const iVisaLink = headerIndex(headers, 'VISA');
  const iLab = headerIndex(headers, 'Labour Card Copy');
  const iRem = headerIndex(headers, 'Remarks', 'Requirements');
  const iMailC = headerIndex(headers, 'Company Email');
  const iMailP = headerIndex(headers, 'Personal Email');
  const iMobC = headerIndex(headers, 'Company Number');
  const iMobP = headerIndex(headers, 'Personal Number');
  const iEndR = headerIndex(headers, 'END of');
  // resigned sheet has two end columns
  const iEid = headerIndex(headers, 'EMIRATES ID');

  const name = iName >= 0 ? str(row, iName) : '';
  if (!name) return null;

  let code = iCode >= 0 ? str(row, iCode) : '';
  if (!code || code === String(Number(code)) && !code.includes('-')) {
    // Sl.No only — use fallback
    if (!/^AL-|^C-|^V-|^X-|^EX-/i.test(code)) code = fallbackCode;
  }

  const company = iCo >= 0 ? normCompany(str(row, iCo)) : undefined;
  const hireRaw = iHire >= 0 ? cell(row, iHire) : undefined;
  const hire = excelDate(hireRaw);
  const notes: string[] = [];
  if (String(hireRaw || '').toLowerCase() === 'owner') notes.push('Owner');

  // Unlabeled columns after VISA link are common in this workbook:
  // payroll (often col after salary), visa issue/expiry/status after visa link
  const iPayroll = iSal >= 0 ? iSal + 1 : -1;
  let payroll: 'Yes' | 'No' | undefined;
  if (iPayroll >= 0) {
    const p = str(row, iPayroll);
    if (/unpaid|no/i.test(p)) payroll = 'No';
    else if (/paid|yes/i.test(p)) payroll = 'Yes';
  }

  // After PASSPORT link column, next cells often: pass copy date, visa link, visa issue, visa expiry, status
  let viss: string | undefined;
  let vexp: string | undefined;
  let visit: string | undefined;
  let cancel: string | undefined;
  let vtype: string | undefined;

  if (iVisaLink >= 0) {
    // typical: [visaLink, issue, expiry, ACTIVE]
    viss = excelDate(cell(row, iVisaLink + 1));
    vexp = excelDate(cell(row, iVisaLink + 2));
    const st = str(row, iVisaLink + 3);
    if (/cancel/i.test(st)) cancel = 'Cancelled';
    if (/active/i.test(st) && cat === 'Left') cancel = 'Not Cancelled';
  }

  // Contract sheet: passport expiry may sit in unlabeled col after passport link
  let pexp = iPass >= 0 ? excelDate(cell(row, iPass)) : undefined;
  if (!pexp && iPassLink >= 0) pexp = excelDate(cell(row, iPassLink + 1));

  if (cat === 'Remote Contract' || cat === 'Freelance') vtype = 'Remote – No Visa';
  if (cat === 'Visa Cancelled') cancel = 'Cancelled';

  const remarks = iRem >= 0 ? str(row, iRem) : '';
  if (remarks) notes.push(remarks);
  if (/own visa/i.test(remarks)) {
    vtype = 'Own Visa';
  }

  const salRaw = iSal >= 0 ? cell(row, iSal) : undefined;
  const sal = typeof salRaw === 'number' ? salRaw : salRaw ? Number(String(salRaw).replace(/[^\d.]/g, '')) : undefined;

  let leaveDate: string | undefined;
  let reason: string | undefined;
  if (cat === 'Left') {
    // try end columns near employment
    for (let c = 0; c < row.length; c++) {
      const h = String(headers[c] || '');
      if (/resign/i.test(h) && cell(row, c)) {
        leaveDate = excelDate(cell(row, c)) || leaveDate;
        reason = reason || 'Resigned';
      }
      if (/terminat/i.test(h) && cell(row, c)) {
        leaveDate = excelDate(cell(row, c)) || leaveDate;
        reason = 'Terminated';
      }
    }
    if (!reason) {
      reason = 'Not Recorded';
      issues.push({ sheet, row: rowNum, issue: 'Leaver missing reason/date — please confirm', raw: name });
    }
    if (!cancel) cancel = 'Unknown';
  }

  if (!company) issues.push({ sheet, row: rowNum, issue: 'Missing company', raw: name });
  if (!vexp && cat !== 'Remote Contract' && cat !== 'Freelance' && cat !== 'Left') {
    issues.push({ sheet, row: rowNum, issue: 'Missing visa expiry', raw: name });
  }

  const https = (u: string) => (u.startsWith('http') ? u.replace(/^http:\/\//, 'https://') : undefined);

  return {
    code,
    name,
    title: iStatus >= 0 ? str(row, iStatus) || undefined : undefined,
    cat,
    work: company,
    spons: company,
    vtype,
    nat: iNat >= 0 ? normNat(str(row, iNat)) : undefined,
    sex: iSex >= 0 ? str(row, iSex) || undefined : undefined,
    birth: iBirth >= 0 ? excelDate(cell(row, iBirth)) : undefined,
    hire,
    leave: leaveDate,
    reason,
    cancel,
    sal: Number.isFinite(sal) ? sal : undefined,
    cur: 'AED',
    payroll,
    ins: iIns >= 0 ? str(row, iIns) || undefined : undefined,
    pexp,
    viss,
    vexp,
    visit,
    eid: iEid >= 0 ? excelDate(cell(row, iEid + 1)) : undefined,
    mob_p: iMobP >= 0 ? str(row, iMobP) || undefined : undefined,
    mob_c: iMobC >= 0 ? str(row, iMobC) || undefined : undefined,
    mail_c: iMailC >= 0 ? str(row, iMailC) || undefined : undefined,
    mail_p: iMailP >= 0 ? str(row, iMailP) || undefined : undefined,
    l_pass: iPassLink >= 0 ? https(str(row, iPassLink)) : undefined,
    l_visa: iVisaLink >= 0 ? https(str(row, iVisaLink)) : undefined,
    l_lab: iLab >= 0 ? https(str(row, iLab)) : undefined,
    notes: notes.join(' | ') || (iVisaEm >= 0 ? `Emirate: ${str(row, iVisaEm)}` : undefined),
    archived: false,
    updatedAt: nowISO(),
    updatedBy: 'sheet-import',
  };
}

export function parseStaffWorkbook(buf: ArrayBuffer): {
  employees: Employee[];
  family: FamilyMember[];
  quotas: Quota[];
  issues: ParseIssue[];
  sheetNames: string[];
} {
  const wb = XLSX.read(buf, { type: 'array' });
  const issues: ParseIssue[] = [];
  const employees: Employee[] = [];
  const used = new Set<string>();

  const specs: { hints: string[]; cat: Employee['cat']; prefix: string }[] = [
    { hints: ['EMPLOYEE LIST'], cat: 'Active', prefix: 'AL-' },
    { hints: ['UNDER CONTRACT'], cat: 'Remote Contract', prefix: 'C-' },
    { hints: ['ONLY UNDER THE VISA'], cat: 'Visa Only (not working)', prefix: 'V-' },
    { hints: ['CANCELLED'], cat: 'Visa Cancelled', prefix: 'X-' },
    { hints: ['Resigned', 'Quit'], cat: 'Left', prefix: 'EX-' },
  ];

  for (const spec of specs) {
    const sheetName = wb.SheetNames.find((n) =>
      spec.hints.some((h) => n.toUpperCase().includes(h.toUpperCase())),
    );
    if (!sheetName) {
      issues.push({ sheet: spec.hints[0], row: 0, issue: 'Sheet tab not found' });
      continue;
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, defval: '' });
    const headerRow = findHeaderRow(rows, ['employee name', "employee's name", 'employee no']);
    const headers = (rows[headerRow] || []).map((h) => String(h || ''));
    let n = 0;
    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      n += 1;
      const fallback = `${spec.prefix}${String(n).padStart(2, '0')}`;
      const emp = mapEmployeeRow(headers, row, spec.cat, fallback, sheetName, r + 1, issues);
      if (!emp) continue;
      let code = emp.code;
      if (used.has(code)) code = `${code}b`;
      used.add(code);
      emp.code = code;
      if (spec.cat === 'Visa Only (not working)' && !emp.work) emp.work = 'Outside Group';
      employees.push(emp);
    }
  }

  // FAMILY
  const family: FamilyMember[] = [];
  const famName = wb.SheetNames.find((n) => /family/i.test(n));
  if (famName) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[famName], { header: 1, defval: '' });
    const headerRow = findHeaderRow(rows, ['principal name', 'dependancy', 'relation']);
    const headers = (rows[headerRow] || []).map((h) => String(h || ''));
    const iName = headerIndex(headers, 'Principal Name', 'name');
    const iDep = headerIndex(headers, 'Dependancy', 'Dependency');
    const iRel = headerIndex(headers, 'Relation');
    const iSex = headerIndex(headers, 'Sex');
    const iBirth = headerIndex(headers, 'DD/MM/YY', 'Birth');
    const iNat = headerIndex(headers, 'Nationality');
    const iVisa = headerIndex(headers, 'Visa/Emirate', 'Visa');
    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const name = iName >= 0 ? str(row, iName) : '';
      if (!name) continue;
      family.push({
        id: `fam-${r}`,
        name,
        principal: iDep >= 0 ? str(row, iDep) : name,
        rel: iRel >= 0 ? str(row, iRel) || 'Other' : 'Other',
        sex: iSex >= 0 ? str(row, iSex) || undefined : undefined,
        birth: iBirth >= 0 ? excelDate(cell(row, iBirth)) : undefined,
        nat: iNat >= 0 ? normNat(str(row, iNat)) : undefined,
        emirate: iVisa >= 0 ? str(row, iVisa) || undefined : undefined,
        order: r,
        updatedAt: nowISO(),
        updatedBy: 'sheet-import',
      });
    }
  }

  // QUOTAS
  const quotas: Quota[] = [];
  const quotaName = wb.SheetNames.find((n) => /visa alloc|allocation|quota/i.test(n));
  if (quotaName) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[quotaName], { header: 1, defval: '' });
    const headerRow = findHeaderRow(rows, ['company', 'visa allocation', 'quotas']);
    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const licence = str(row, 0);
      if (!licence || /company/i.test(licence)) continue;
      const totalRaw = cell(row, 2);
      const total = typeof totalRaw === 'number' ? totalRaw : Number(String(totalRaw || '').replace(/[^\d]/g, '')) || 0;
      quotas.push({
        id: `quota-${r}`,
        licence,
        company: normCompany(licence) || licence,
        total,
        cost: str(row, 4) || undefined,
        notes: str(row, 5) || undefined,
        order: r,
        updatedAt: nowISO(),
        updatedBy: 'sheet-import',
      });
    }
  }

  return { employees, family, quotas, issues, sheetNames: wb.SheetNames };
}
