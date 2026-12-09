import XLSX from 'xlsx';
import path from 'node:path';

const file = path.resolve('data/staff-register.xlsx');
const wb = XLSX.readFile(file);
console.log('sheets', wb.SheetNames);

const n = 'EMPLOYEE LIST (DATA AND INFO)';
const rows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[n], { header: 1, defval: '' });
console.log('employee rows', rows.length);
for (let i = 0; i < 12; i++) console.log(i, JSON.stringify((rows[i] || []).slice(0, 10)));

let named = 0;
let first = -1;
for (let i = 1; i < rows.length; i++) {
  const name = String(rows[i]?.[1] ?? '').trim();
  if (name) {
    named += 1;
    if (first < 0) {
      first = i;
      console.log('first data', i, JSON.stringify(rows[i].slice(0, 20)));
    }
  }
}
console.log('named', named);

const fam = wb.Sheets['FAMILY'];
const frows = XLSX.utils.sheet_to_json<(string | number)[]>(fam, { header: 1, defval: '' });
for (let i = 0; i < 30; i++) {
  const r = frows[i] || [];
  if (r.some((c) => String(c).trim())) console.log('fam', i, JSON.stringify(r.slice(0, 10)));
}

const q = wb.Sheets['VISA ALLOCATION'];
const qrows = XLSX.utils.sheet_to_json<(string | number)[]>(q, { header: 1, defval: '' });
for (let i = 0; i < 40; i++) {
  const r = qrows[i] || [];
  if (r.some((c) => String(c).trim())) console.log('quota', i, JSON.stringify(r.slice(0, 10)));
}
