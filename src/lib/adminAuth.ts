import fs from 'node:fs';
import path from 'node:path';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

let app: App | null = null;

function loadServiceAccount(): Record<string, unknown> | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (raw) {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  const file =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    path.join(process.cwd(), 'serviceAccount.json');
  if (fs.existsSync(file)) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return null;
}

export function getAdminAuth(): Auth | null {
  if (app) return getAuth(app);
  const sa = loadServiceAccount();
  if (!sa) return null;
  if (!getApps().length) {
    app = initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]) });
  } else {
    app = getApps()[0]!;
  }
  return getAuth(app);
}

/** Create or update Firebase Auth email/password for a staff mailbox. */
export async function setEmployeePassword(
  email: string,
  password: string,
): Promise<{ ok: true; created: boolean; uid: string } | { ok: false; error: string }> {
  const auth = getAdminAuth();
  if (!auth) {
    return {
      ok: false,
      error:
        'Password reset needs Firebase Admin. Add FIREBASE_SERVICE_ACCOUNT_JSON on Vercel (or serviceAccount.json locally).',
    };
  }
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return { ok: false, error: 'Invalid email' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters' };
  }

  try {
    try {
      const existing = await auth.getUserByEmail(clean);
      await auth.updateUser(existing.uid, { password });
      return { ok: true, created: false, uid: existing.uid };
    } catch (e) {
      const code = typeof e === 'object' && e && 'code' in e ? String((e as { code: string }).code) : '';
      if (code !== 'auth/user-not-found') {
        throw e;
      }
    }
    const created = await auth.createUser({
      email: clean,
      password,
      emailVerified: false,
    });
    return { ok: true, created: true, uid: created.uid };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not set password' };
  }
}
