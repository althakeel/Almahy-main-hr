import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseStaffWorkbook } from '../src/lib/sheetParse.ts';

const xlsx = readFileSync('public/data/staff-register.xlsx');
const ab = xlsx.buffer.slice(xlsx.byteOffset, xlsx.byteOffset + xlsx.byteLength);
const r = parseStaffWorkbook(ab);
const payload = {
  at: new Date().toISOString(),
  employees: r.employees,
  family: r.family,
  quotas: r.quotas,
  source: 'google-sheet',
  sheetId: '1nZ90eHbxaOPVUWI1S1giuUFHICLgo2SG',
};
mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/register-cache.json', JSON.stringify(payload));
console.log(`Wrote register-cache.json with ${r.employees.length} employees, ${r.family.length} family, ${r.quotas.length} quotas`);
