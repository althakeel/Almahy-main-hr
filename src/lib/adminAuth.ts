import fs from 'node:fs';
import path from 'node:path';
import { isSuperAdminEmail } from './admins';

/** Password for a staff login that does not have one yet. Existing passwords are left as they are. */
export const NEW_STAFF_PASSWORD = '!A123456';

type AdminAuth = {
  getUserByEmail: (email: string) => Promise<{
    uid: string;
    displayName?: string;
    providerData?: { providerId?: string }[];
  }>;
  updateUser: (uid: string, props: { password: string }) => Promise<unknown>;
  createUser: (props: {
    email: string;
    password: string;
    emailVerified?: boolean;
    displayName?: string;
  }) => Promise<{ uid: string }>;
  createCustomToken: (uid: string) => Promise<string>;
  verifyIdToken: (token: string) => Promise<{ uid: string; email?: string; name?: string }>;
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

export async function getAdminAuth(): Promise<AdminAuth | null> {
  if (cachedAuth !== undefined) return cachedAuth;
  try {
    const sa = loadServiceAccount();
    if (!sa) {
      console.error('Firebase Admin: service account missing or unreadable');
      cachedAuth = null;
      return null;
    }
    if (typeof sa.private_key === 'string') sa.private_key = sa.private_key.replace(/\\n/g, '\n');
    if (sa.project_id && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && sa.project_id !== process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) {
      console.error('Firebase Admin: client and service account projects differ');
    }
    const { cert, getApps, initializeApp } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    if (!getApps().length) {
      initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]) });
    }
    cachedAuth = getAuth() as unknown as AdminAuth;
    return cachedAuth;
  } catch {
    console.error('Firebase Admin init failed');
    cachedAuth = null;
    return null;
  }
}

/** Write an invite's role now if this email already has a login. Otherwise sign-in applies it. */
export async function applyInvitedRole(input: {
  email: string;
  role: 'hr' | 'employee';
  empCode?: string;
  empName?: string;
}): Promise<{ ok: true; waiting: boolean; uid: string; message: string } | { ok: false; error: string }> {
  const auth = await getAdminAuth();
  if (!auth) return { ok: false, error: 'The desk cannot apply a role yet.' };
  const clean = input.email.trim().toLowerCase();
  if (!clean) return { ok: false, error: 'Invite has no email' };
  const role = input.role === 'hr' ? 'hr' : 'employee';
  try {
    const existing = await auth.getUserByEmail(clean);
    const { getFirestore } = await import('firebase-admin/firestore');
    const db = getFirestore();
    const now = new Date().toISOString();
    await db.collection('users').doc(existing.uid).set(
      {
        uid: existing.uid,
        email: clean,
        displayName: input.empName || existing.displayName || clean,
        role,
        updatedAt: now,
      },
      { merge: true },
    );
    if (input.empCode) {
      await db.collection('employees').doc(input.empCode).set(
        { uid: existing.uid, updatedAt: now, updatedBy: existing.uid },
        { merge: true },
      );
    }
    await db.collection('invites').doc(clean).set(
      { status: 'accepted', acceptedAt: now, acceptedUid: existing.uid },
      { merge: true },
    );
    return {
      ok: true,
      waiting: false,
      uid: existing.uid,
      message: `${clean} now has ${role} access. If their screen still says Access pending, they should refresh once.`,
    };
  } catch (e) {
    const code = (e as { code?: string }).code || '';
    if (code === 'auth/user-not-found') {
      return {
        ok: true,
        waiting: true,
        uid: '',
        message: `${clean} has not opened the desk yet. When they sign in with this email, ${role} access is applied automatically. You do not need to click Apply role again.`,
      };
    }
    return { ok: false, error: e instanceof Error ? e.message : 'Could not apply the role' };
  }
}

/** Grant a desk role only when this email is already an invite or a staff record. */
export async function grantStaffAccessByEmail(
  uid: string,
  email: string,
  name?: string,
): Promise<{ ok: true; role: 'owner' | 'hr' | 'employee'; name: string; code?: string } | { ok: false; error: string }> {
  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore();
  const now = new Date().toISOString();
  const clean = email.trim().toLowerCase();
  if (!clean) return { ok: false, error: 'No email on this sign-in' };

  const userRef = db.collection('users').doc(uid);
  const userSnap = await userRef.get();
  const prev = userSnap.exists ? String(userSnap.data()?.role || '') : '';
  if (prev === 'owner' || prev === 'hr') {
    const kept: 'owner' | 'hr' = prev === 'owner' ? 'owner' : 'hr';
    return { ok: true, role: kept, name: name || String(userSnap.data()?.displayName || clean) };
  }

  let role: 'hr' | 'employee' | null = null;
  let staffName = name || '';
  let code = '';

  const invite = await db.collection('invites').doc(clean).get();
  if (invite.exists) {
    const data = invite.data() || {};
    const status = String(data.status || '');
    const inviteRole = String(data.role || '');
    if ((status === 'pending' || status === 'accepted') && (inviteRole === 'hr' || inviteRole === 'employee')) {
      role = inviteRole;
      staffName = staffName || String(data.empName || '');
      code = String(data.empCode || '');
      if (status === 'pending') {
        await invite.ref.set(
          { status: 'accepted', acceptedAt: now, acceptedUid: uid },
          { merge: true },
        );
      }
    }
  }

  const emps = await db.collection('employees').get();
  let linked: ReturnType<ReturnType<typeof db.collection>['doc']> | null = null;
  for (const row of emps.docs) {
    const data = row.data();
    const emails = `${data.mail_c || ''} ${data.mail_p || ''}`.toLowerCase();
    if (!emails.includes(clean)) continue;
    staffName = staffName || String(data.name || '');
    code = code || row.id;
    if (!role) role = 'employee';
    if (data.uid && data.uid !== uid) break;
    linked = row.ref;
    break;
  }

  if (!linked) {
    try {
      const { readFileSync } = await import('fs');
      const { join } = await import('path');
      const raw = readFileSync(join(process.cwd(), 'public', 'data', 'register-cache.json'), 'utf8');
      const parsed = JSON.parse(raw) as { employees?: { code?: string; name?: string; mail_c?: string; mail_p?: string; uid?: string }[] };
      const hit = (parsed.employees || []).find((e) => {
        const a = (e.mail_c || '').trim().toLowerCase();
        const b = (e.mail_p || '').trim().toLowerCase();
        return a === clean || b === clean;
      });
      if (hit?.code) {
        const ref = db.collection('employees').doc(hit.code);
        const snap = await ref.get();
        const taken = snap.exists ? String(snap.data()?.uid || '') : '';
        if (!taken || taken === uid) {
          linked = ref;
          staffName = staffName || hit.name || '';
          code = code || hit.code;
          if (!role) role = 'employee';
        }
      }
    } catch {
      /* cache is optional */
    }
  }

  if (!role) return { ok: false, error: 'This email is not on the staff register.' };

  await userRef.set(
    {
      uid,
      email: clean,
      displayName: staffName || String(userSnap.data()?.displayName || '') || clean,
      role,
      updatedAt: now,
      ...(userSnap.exists ? {} : { createdAt: now }),
    },
    { merge: true },
  );
  if (linked) {
    await linked.set({ uid, updatedAt: now, updatedBy: uid }, { merge: true });
  }
  return { ok: true, role, name: staffName || clean, code: code || undefined };
}

/** Write the Access row and staff link so a new login shows in Staff access and can open the desk. */
export async function grantEmployeeAccess(uid: string, email: string, name?: string): Promise<void> {
  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore();
  const now = new Date().toISOString();
  const clean = email.trim().toLowerCase();
  const userRef = db.collection('users').doc(uid);
  const snap = await userRef.get();
  const prev = snap.exists ? String(snap.data()?.role || '') : '';
  const role = prev === 'hr' || prev === 'owner' ? prev : 'employee';
  await userRef.set(
    {
      uid,
      email: clean,
      displayName: name || String(snap.data()?.displayName || '') || clean,
      role,
      updatedAt: now,
      ...(snap.exists ? {} : { createdAt: now }),
    },
    { merge: true },
  );

  const want = clean;
  const emps = await db.collection('employees').get();
  for (const row of emps.docs) {
    const data = row.data();
    const blob = `${data.mail_c || ''} ${data.mail_p || ''}`.toLowerCase();
    if (!want || !blob.includes(want)) continue;
    if (data.uid && data.uid !== uid) continue;
    await row.ref.set({ uid, updatedAt: now }, { merge: true });
    break;
  }
}

async function rememberDeskPassword(email: string, password: string): Promise<void> {
  if (isSuperAdminEmail(email)) return;
  const { getFirestore } = await import('firebase-admin/firestore');
  const emps = await getFirestore().collection('employees').get();
  const want = email.trim().toLowerCase();
  for (const row of emps.docs) {
    const data = row.data();
    const blob = `${data.mail_c || ''} ${data.mail_p || ''}`.toLowerCase();
    if (!want || !blob.includes(want)) continue;
    await row.ref.set({ deskPassword: password }, { merge: true });
  }
}

/** Create or update Firebase Auth email/password for a staff mailbox.
 *  onlyIfMissing: keep a password that is already set. A Google-only login gets this password added and keeps Google.
 */
export async function setEmployeePassword(
  email: string,
  password: string,
  name?: string,
  opts?: { onlyIfMissing?: boolean },
): Promise<
  { ok: true; created: boolean; uid: string; passwordSet: boolean } | { ok: false; error: string }
> {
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
      const hasPassword = (existing.providerData || []).some((p) => p.providerId === 'password');
      if (opts?.onlyIfMissing && hasPassword) {
        await grantEmployeeAccess(existing.uid, clean, name);
        return { ok: true, created: false, uid: existing.uid, passwordSet: false };
      }
      await auth.updateUser(existing.uid, { password });
      await grantEmployeeAccess(existing.uid, clean, name);
      await rememberDeskPassword(clean, password);
      return { ok: true, created: false, uid: existing.uid, passwordSet: true };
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
      displayName: name || undefined,
    });
    await grantEmployeeAccess(created.uid, clean, name);
    await rememberDeskPassword(clean, password);
    return { ok: true, created: true, uid: created.uid, passwordSet: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not set password' };
  }
}
