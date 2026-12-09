import type { Employee, FamilyMember, Quota } from '../types';

const KEY = 'almahy-staff-register-cache-v1';

export type LocalRegister = {
  at: string;
  employees: Employee[];
  family: FamilyMember[];
  quotas: Quota[];
  source: 'google-sheet';
  sheetId: string;
};

export function saveLocalRegister(data: LocalRegister): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* ignore quota */
  }
}

export function loadLocalRegister(): LocalRegister | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LocalRegister;
  } catch {
    return null;
  }
}

/** Prefetch bundled Google Sheet snapshot (no Google login required for read). */
export async function hydrateRegisterFromPublicCache(): Promise<LocalRegister | null> {
  try {
    const res = await fetch(`/data/register-cache.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as LocalRegister;
    if (!data?.employees?.length) return null;
    saveLocalRegister(data);
    window.dispatchEvent(new CustomEvent('almahy-register-imported'));
    return data;
  } catch {
    return null;
  }
}

export function clearLocalRegister(): void {
  localStorage.removeItem(KEY);
}
