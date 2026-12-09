import { readFileSync } from 'node:fs';
import { parseStaffWorkbook } from '../src/lib/sheetParse.ts';

const buf = readFileSync('public/data/staff-register.xlsx');
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const r = parseStaffWorkbook(ab);
console.log('employees', r.employees.length);
console.log('family', r.family.length);
console.log('quotas', r.quotas.length);
console.log(
  'sample',
  r.employees.slice(0, 5).map((e) => ({ code: e.code, name: e.name, work: e.work, cat: e.cat, sal: e.sal })),
);
console.log('issues', r.issues.slice(0, 5));
