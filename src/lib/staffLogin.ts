import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getAdminAuth } from './adminAuth';

type StaffRow = {
  code?: string;
  name?: string;
  mail_c?: string;
  mail_p?: string;
  pinHash?: string;
  archived?: boolean;
};

function pinDigest(code: string, pin: string): string {
  const salt = process.env.STAFF_PIN_SALT || 'almahy-staff-pin-v1';
  return createHash('sha256').update(`${salt}|${code.toUpperCase()}|${pin}`).digest('hex');
}

export function pinMatches(code: string, pin: string, hash: string): boolean {
  const next = Buffer.from(pinDigest(code, pin));
  const prev = Buffer.from(hash);
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

function emailOf(row: StaffRow): string {
  const raw = (row.mail_c || row.mail_p || '').split(/[/,]/)[0]?.trim().toLowerCase() || '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : '';
}

function cachedStaff(): StaffRow[] {
  const file = path.join(process.cwd(), 'public', 'data', 'register-cache.json');
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { employees?: StaffRow[] };
  return (data.employees || []).filter((e) => !e.archived);
}

async function staffFromCache(code: string): Promise<StaffRow | null> {
  const want = code.toUpperCase();
  return cachedStaff().find((e) => (e.code || '').toUpperCase() === want) || null;
}

export async function findStaffForReset(
  idOrEmail: string,
): Promise<{ code: string; name: string; email: string } | null> {
  const raw = idOrEmail.trim();
  if (!raw) return null;
  const byCode = await findStaff(raw);
  if (byCode?.email) return { code: byCode.code, name: byCode.name, email: byCode.email };
  const want = raw.toLowerCase();
  const auth = await getAdminAuth();
  if (auth && want.includes('@')) {
    const { getFirestore } = await import('firebase-admin/firestore');
    const emps = await getFirestore().collection('employees').get();
    for (const row of emps.docs) {
      const data = row.data() as StaffRow;
      if (data.archived) continue;
      const emails = `${data.mail_c || ''} ${data.mail_p || ''}`.toLowerCase();
      if (!emails.includes(want)) continue;
      const email = emailOf(data);
      if (!email) continue;
      return { code: data.code || row.id, name: data.name || '', email };
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(want)) return { code: '', name: '', email: want };
  }
  const hit = cachedStaff().find((e) => {
    const emails = `${e.mail_c || ''} ${e.mail_p || ''}`.toLowerCase();
    return emails.includes(want);
  });
  if (hit) {
    const email = emailOf(hit);
    if (email) return { code: hit.code || '', name: hit.name || '', email };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(want)) return { code: '', name: '', email: want };
  return null;
}

/** The staff row for the person who is signed in, matched by linked login or email. */
export async function findStaffForCaller(
  uid: string,
  email: string | undefined,
): Promise<{ code: string; name: string; email: string } | null> {
  const want = (email || '').trim().toLowerCase();
  const auth = await getAdminAuth();
  if (!auth) return null;
  const { getFirestore } = await import('firebase-admin/firestore');
  const emps = await getFirestore().collection('employees').get();
  for (const row of emps.docs) {
    const data = row.data() as StaffRow & { uid?: string };
    if (data.archived) continue;
    const linked = data.uid && data.uid === uid;
    const emails = `${data.mail_c || ''} ${data.mail_p || ''}`.toLowerCase();
    if (!linked && (!want || !emails.includes(want))) continue;
    return { code: data.code || row.id, name: data.name || '', email: emailOf(data) || want };
  }
  return null;
}

export async function findStaff(code: string): Promise<{ code: string; name: string; email: string; pinHash: string } | null> {
  const want = code.trim().toUpperCase();
  if (!want) return null;
  const auth = await getAdminAuth();
  if (auth) {
    const { getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    if (getApps().length) {
      const snap = await getFirestore().collection('employees').doc(want).get();
      const row = snap.exists ? (snap.data() as StaffRow) : null;
      const found =
        row ||
        (
          await getFirestore().collection('employees').where('code', '==', want).limit(1).get()
        ).docs[0]?.data() as StaffRow | undefined;
      if (found && !found.archived) {
        return {
          code: found.code || want,
          name: found.name || '',
          email: emailOf(found),
          pinHash: found.pinHash || '',
        };
      }
    }
  }
  const cached = await staffFromCache(want);
  if (!cached) return null;
  return { code: cached.code || want, name: cached.name || '', email: emailOf(cached), pinHash: '' };
}

export async function clearStaffPin(code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getAdminAuth();
  if (!auth) {
    return { ok: false, error: 'The desk cannot change a login code until the Firebase service account is set.' };
  }
  const staff = await findStaff(code);
  if (!staff) return { ok: false, error: 'No staff member with that ID' };
  const { getFirestore } = await import('firebase-admin/firestore');
  await getFirestore().collection('employees').doc(staff.code).set({ pinHash: '', pinSet: false }, { merge: true });
  return { ok: true };
}

export async function staffEmailMatches(code: string, email: string | undefined): Promise<boolean> {
  const want = (email || '').trim().toLowerCase();
  if (!want) return false;
  const staff = await findStaff(code);
  return !!staff && staff.email === want;
}

export async function saveStaffPin(code: string, pin: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'The code must be 4 digits' };
  const auth = await getAdminAuth();
  if (!auth) {
    return { ok: false, error: 'The desk cannot save a login code until the Firebase service account is set.' };
  }
  const staff = await findStaff(code);
  if (!staff) return { ok: false, error: 'No staff member with that ID' };
  const { getFirestore } = await import('firebase-admin/firestore');
  await getFirestore().collection('employees').doc(staff.code).set(
    { pinHash: pinDigest(staff.code, pin), pinSet: true },
    { merge: true },
  );
  return { ok: true };
}

async function tokenForEmail(email: string): Promise<{ ok: true; customToken: string } | { ok: false; error: string }> {
  const auth = await getAdminAuth();
  if (!auth) return { ok: false, error: 'Sign-in service is not configured.' };
  try {
    const user = await auth.getUserByEmail(email);
    const customToken = await auth.createCustomToken(user.uid);
    return { ok: true, customToken };
  } catch {
    return { ok: false, error: 'This staff ID has no login yet. Set a password in Staff access first.' };
  }
}

export async function saveStaffContact(
  uid: string,
  loginEmail: string | undefined,
  mobile: string,
  personalEmail: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const phone = mobile.trim();
  const mail = personalEmail.trim().toLowerCase();
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
    return { ok: false, error: 'Enter a valid personal email, or leave it blank.' };
  }
  const digits = phone.replace(/\D/g, '');
  if (phone && digits.length < 7) {
    return { ok: false, error: 'Enter a valid personal number, or leave it blank.' };
  }
  const staff = await findStaffForCaller(uid, loginEmail);
  if (!staff?.code) {
    return { ok: false, error: 'This login is not linked to a staff record, so the number and email cannot be saved.' };
  }
  const auth = await getAdminAuth();
  if (!auth) {
    return { ok: false, error: 'The desk cannot save contact details yet.' };
  }
  const { getFirestore } = await import('firebase-admin/firestore');
  await getFirestore().collection('employees').doc(staff.code).set(
    {
      mob_p: phone,
      mail_p: mail,
      updatedAt: new Date().toISOString(),
      updatedBy: uid,
    },
    { merge: true },
  );
  return { ok: true };
}

export async function loginWithStaffPassword(
  code: string,
  password: string,
): Promise<{ ok: true; customToken?: string; email?: string } | { ok: false; error: string }> {
  if (password.length < 6) return { ok: false, error: 'Password must be at least 6 characters' };
  const staff = await findStaff(code);
  if (!staff?.email) return { ok: false, error: 'No staff member with that ID, or they have no email' };
  const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!key) return { ok: false, error: 'Sign-in is not configured' };
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: staff.email, password, returnSecureToken: true }),
  });
  const data = (await res.json()) as { localId?: string; error?: { message?: string } };
  if (!res.ok || !data.localId) return { ok: false, error: 'Wrong staff ID or password' };
  const auth = await getAdminAuth();
  if (auth) {
    const customToken = await auth.createCustomToken(data.localId);
    return { ok: true, customToken };
  }
  return { ok: true, email: staff.email };
}

export async function loginWithStaffPin(
  code: string,
  pin: string,
): Promise<{ ok: true; customToken: string } | { ok: false; error: string }> {
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'Enter the 4-digit code' };
  const staff = await findStaff(code);
  if (!staff) return { ok: false, error: 'No staff member with that ID' };
  if (!staff.pinHash) {
    console.warn(`[staff-login] No 4-digit code is set for ${staff.code}`);
    return { ok: false, error: 'No 4-digit code is set for this staff ID' };
  }
  if (!pinMatches(staff.code, pin, staff.pinHash)) return { ok: false, error: 'Wrong staff ID or code' };
  if (!staff.email) return { ok: false, error: 'This staff ID has no email, so the code cannot sign in' };
  return tokenForEmail(staff.email);
}
