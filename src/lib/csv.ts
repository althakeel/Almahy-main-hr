import type { Employee, VisaStatusLabel } from '../types';
import type { AppConfig } from '../types';
import { visaStatus } from './visa';

function safeCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  const escaped = s.replace(/"/g, '""');
  const guarded = /^[=+\-@]/.test(escaped) ? `'${escaped}` : escaped;
  return `"${guarded}"`;
}

export function employeesToCsv(employees: Employee[], config: AppConfig): string {
  const cols = [
    'code',
    'name',
    'title',
    'cat',
    'work',
    'spons',
    'vtype',
    'nat',
    'sex',
    'birth',
    'hire',
    'leave',
    'reason',
    'cancel',
    'sal',
    'cur',
    'payroll',
    'method',
    'exch',
    'ins',
    'pexp',
    'viss',
    'vexp',
    'visit',
    'eid',
    'lab',
    'mob_p',
    'mob_c',
    'mail_c',
    'mail_p',
    'leaveEnt',
    'leaveCarry',
    'managerCode',
    'hrCode',
    'uid',
    'notes',
    'archived',
    'visaStatus',
  ];
  const lines = ['\uFEFF' + cols.join(',')];
  for (const e of employees) {
    const vs: VisaStatusLabel = visaStatus(e, config.th);
    const row = cols.map((c) => {
      if (c === 'visaStatus') return safeCell(vs);
      return safeCell((e as unknown as Record<string, unknown>)[c]);
    });
    lines.push(row.join(','));
  }
  return lines.join('\n');
}

export function downloadText(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
