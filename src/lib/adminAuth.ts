import fs from 'node:fs';
import path from 'node:path';

type AdminAuth = {
  getUserByEmail: (email: string) => Promise<{ uid: string }>;
  updateUser: (uid: string, props: { password: string }) => Promise<unknown>;
  createUser: (props: {
    email: string;
    password: string;
    emailVerified?: boolean;
  }) => Promise<{ uid: string }>;
};

let cachedAuth: AdminAuth | null | undefined;

function loadServiceAccount(): Record<string, unknown> | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (raw) {
    try {
      // Support raw JSON or base64 (easier on Vercel)
      if (raw.startsWith('{')) return JSON.parse(raw) as Record<string, unknown>;
      const decoded = Buffer.from(raw, 'base64').toString('utf8');
      return JSON.parse(decoded) as Record<string, unknown>;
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

async function getAdminAuth(): Promise<AdminAuth | null> {
  if (cachedAuth !== undefined) return cachedAuth;
  try {
    const sa = loadServiceAccount();
    if (!sa) {
      cachedAuth = null;
      return null;
    }
    const { cert, getApps, initializeApp } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    if (!getApps().length) {
      initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]) });
    }
    cachedAuth = getAuth() as unknown as AdminAuth;
    return cachedAuth;
  } catch (e) {
    console.error('Firebase Admin init failed', e);
    cachedAuth = null;
    return null;
  }
}

/** Create or update Firebase Auth email/password for a staff mailbox. */
export async function setEmployeePassword(
  email: string,
  password: string,
): Promise<{ ok: true; created: boolean; uid: string } | { ok: false; error: string }> {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return { ok: false, error: 'Invalid email' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters' };
  }

  let auth: AdminAuth | null;
  try {
    auth = await getAdminAuth();
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Firebase Admin failed to load',
    };
  }

  if (!auth) {
    return {
      ok: false,
      error:
        'Missing FIREBASE_SERVICE_ACCOUNT_JSON. In Firebase Console → Project settings → Service accounts → Generate new private key. Paste the JSON (one line) into Vercel env FIREBASE_SERVICE_ACCOUNT_JSON, then Redeploy.',
    };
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
