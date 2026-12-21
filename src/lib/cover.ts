import type { Employee } from '../types';

type CoverRow = {
  cover?: string;
  coverName?: string;
  coverCodes?: string[];
};

function codesFromText(text: string, employees: Pick<Employee, 'code' | 'name'>[]): string[] {
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return [];
  const codes: string[] = [];
  for (const part of parts) {
    const labelled = part.match(/^([A-Za-z0-9]+-\d+)\s*·/);
    const code = labelled?.[1] || (/^[A-Za-z0-9]+-\d+$/.test(part) ? part : '');
    if (code) {
      codes.push(code);
      continue;
    }
    const hit = employees.find((e) => e.name === part || e.code === part);
    if (hit) codes.push(hit.code);
  }
  return [...new Set(codes)];
}

export function coverCodesOf(row: CoverRow, employees: Pick<Employee, 'code' | 'name'>[] = []): string[] {
  if (row.coverCodes?.length) return [...new Set(row.coverCodes.map((code) => code.trim()).filter(Boolean))];
  const cover = (row.cover || '').trim();
  if (cover && /^[A-Za-z0-9]+-\d+$/.test(cover)) return [cover];
  const text = (row.coverName || row.cover || '').trim();
  return text ? codesFromText(text, employees) : [];
}

export function coverNamesOf(row: CoverRow, employees: Pick<Employee, 'code' | 'name'>[] = []): string {
  const codes = coverCodesOf(row, employees);
  if (codes.length) {
    return codes
      .map((code) => employees.find((e) => e.code === code)?.name || code)
      .join(', ');
  }
  return (row.coverName || row.cover || '').trim();
}

export function withCoverCodes<T extends CoverRow>(
  row: T,
  codes: string[],
  employees: Pick<Employee, 'code' | 'name'>[] = [],
): T {
  const clean = [...new Set(codes.map((code) => code.trim()).filter(Boolean))];
  const names = clean.map((code) => employees.find((e) => e.code === code)?.name || code);
  return {
    ...row,
    coverCodes: clean.length ? clean : undefined,
    cover: clean[0] || undefined,
    coverName: names.length ? names.join(', ') : undefined,
  };
}
