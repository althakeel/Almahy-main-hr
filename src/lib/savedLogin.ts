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

export type LastLogin = {
  email: string;
  name: string;
  photo: string;
  method: 'google' | 'email' | 'id';
  staffCode?: string;
  staffKind?: 'password' | 'pin';
  secret?: string;
};

const LAST_KEY = 'almahy_last_login';

export function loadLastLogin(): LastLogin | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(LAST_KEY) || '') as LastLogin;
    if (!parsed?.email) return null;
    return {
      email: String(parsed.email),
      name: String(parsed.name || parsed.email),
      photo: String(parsed.photo || ''),
      method: parsed.method === 'id' || parsed.method === 'email' ? parsed.method : 'google',
      staffCode: parsed.staffCode ? String(parsed.staffCode).toUpperCase() : undefined,
      staffKind: parsed.staffKind === 'pin' ? 'pin' : parsed.staffKind === 'password' ? 'password' : undefined,
      secret: parsed.secret ? String(parsed.secret) : undefined,
    };
  } catch {
    return null;
  }
}

function writeLastLogin(next: LastLogin) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LAST_KEY, JSON.stringify(next));
}

/** Remember who just signed in, without dropping a saved password for that same person. */
export function rememberSignedInUser(input: {
  email: string;
  name: string;
  photo?: string | null;
  method: LastLogin['method'];
}) {
  const email = input.email.trim().toLowerCase();
  if (!email) return;
  const prev = loadLastLogin();
  const same = prev?.email === email;
  const keepId = same && prev?.method === 'id';
  writeLastLogin({
    email,
    name: input.name.trim() || prev?.name || email,
    photo: input.photo || (same ? prev?.photo : '') || '',
    method: keepId ? 'id' : input.method,
    staffCode: keepId ? prev?.staffCode : undefined,
    staffKind: keepId ? prev?.staffKind : undefined,
    secret: keepId || input.method !== 'google' ? (same ? prev?.secret : undefined) : undefined,
  });
}

/** Remember an email, staff ID, or Google login so the next visit is one click. */
export function rememberLastLogin(next: LastLogin) {
  const email = next.email.trim().toLowerCase();
  if (!email) return;
  writeLastLogin({ ...next, email, name: next.name.trim() || email, photo: next.photo || '' });
  if (next.method === 'email' && next.secret) saveLogin(email, next.secret);
}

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
