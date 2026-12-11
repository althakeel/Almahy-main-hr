const COOKIE = 'almahy_desk_login';
const DAYS = 120;

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const hit = document.cookie.split('; ').find((row) => row.startsWith(`${name}=`));
  if (!hit) return null;
  try {
    return decodeURIComponent(hit.slice(name.length + 1));
  } catch {
    return null;
  }
}

function writeCookie(name: string, value: string, days: number) {
  if (typeof document === 'undefined') return;
  const maxAge = days * 24 * 60 * 60;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

function clearCookie(name: string) {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
}

export type SavedLogin = { email: string; password: string };

/** Load remembered email/password for one-click sign-in. */
export function loadSavedLogin(): SavedLogin | null {
  const raw = readCookie(COOKIE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SavedLogin;
    if (!parsed?.email || !parsed?.password) return null;
    return { email: String(parsed.email), password: String(parsed.password) };
  } catch {
    return null;
  }
}

/** Remember credentials after a successful email sign-in / create. */
export function saveLogin(email: string, password: string): void {
  const clean = email.trim().toLowerCase();
  if (!clean || !password) return;
  writeCookie(COOKIE, JSON.stringify({ email: clean, password }), DAYS);
}

export function clearSavedLogin(): void {
  clearCookie(COOKIE);
}
