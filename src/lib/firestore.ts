import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  orderBy,
  limit,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  AppConfig,
  AttMonth,
  AuditEntry,
  Employee,
  FamilyMember,
  InviteRole,
  Role,
  Leave,
  PortalDoc,
  Quota,
  Separation,
  StaffInvite,
  StaffResignation,
  StaffRequest,
  UserProfile,
} from '../types';
import { DEFAULT_CONFIG } from '../types';
import { nowISO } from './dates';
import { diffFields, writeAudit } from './audit';
import { isSuperAdminEmail } from './admins';

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? (snap.data() as UserProfile) : null;
}

function raceMs<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
    );
  });
}

export async function ensureUserSkeleton(
  uid: string,
  email: string,
  displayName: string,
  photoURL?: string,
): Promise<UserProfile> {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const asOwner = isSuperAdminEmail(email);

  if (snap.exists()) {
    const data = snap.data() as UserProfile;
    const patch: Record<string, unknown> = {
      uid,
      seenAt: nowISO(),
      displayName,
      photoURL: photoURL || data.photoURL || '',
      email,
    };
    if (asOwner && data.role !== 'owner') {
      patch.role = 'owner';
      patch.updatedAt = nowISO();
    }
    // A failed touch must not throw away a role that is already saved.
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await updateDoc(ref, patch as any);
    } catch (e) {
      console.warn('profile touch', e);
    }
    let role: UserProfile['role'] = asOwner ? 'owner' : data.role;
    if (!asOwner && (role === 'none' || !role)) {
      const claimed = await claimInviteForEmail(email, uid);
      if (claimed?.role && claimed.role !== 'none') return claimed;
    }
    return {
      ...data,
      ...patch,
      role,
      displayName,
      photoURL: photoURL || data.photoURL,
      email,
    } as UserProfile;
  }

  const peekedRole = asOwner ? null : await raceMs(peekPendingInviteRole(email), 4000);
  let roleForNewUser: Role = asOwner ? 'owner' : peekedRole || 'none';
  if (!asOwner && roleForNewUser === 'none') {
    const granted = await claimDeskOnServer();
    const grantedRole = granted?.role;
    if (grantedRole === 'owner' || grantedRole === 'hr' || grantedRole === 'employee') {
      roleForNewUser = grantedRole;
    }
  }
  const profile: UserProfile = {
    uid,
    email,
    displayName,
    photoURL,
    role: roleForNewUser,
    createdAt: nowISO(),
    updatedAt: nowISO(),
  };
  await setDoc(ref, profile, { merge: true });
  void setDoc(
    doc(db, 'portal', uid),
    { joinedAt: nowISO(), seenAt: nowISO() } satisfies PortalDoc,
    { merge: true },
  ).catch(() => undefined);
  if (roleForNewUser !== 'none') {
    void linkInviteEmployee(email, uid).then(() => markInviteAccepted(email, uid)).catch(() => undefined);
  }
  return profile;
}

export function mergeConfig(raw?: Partial<AppConfig> | null): AppConfig {
  const data = raw || {};
  return {
    ...DEFAULT_CONFIG,
    ...data,
    th: { ...DEFAULT_CONFIG.th, ...(data.th || {}) },
    lists: {
      companies: data.lists?.companies?.length ? data.lists.companies : DEFAULT_CONFIG.lists.companies,
      exch: data.lists?.exch?.length ? data.lists.exch : DEFAULT_CONFIG.lists.exch,
      vtype: data.lists?.vtype?.length ? data.lists.vtype : DEFAULT_CONFIG.lists.vtype,
      method: data.lists?.method?.length ? data.lists.method : DEFAULT_CONFIG.lists.method,
      reason: data.lists?.reason?.length ? data.lists.reason : DEFAULT_CONFIG.lists.reason,
      cur: data.lists?.cur?.length ? data.lists.cur : DEFAULT_CONFIG.lists.cur,
    },
    office: { ...DEFAULT_CONFIG.office, ...(data.office || {}) },
  };
}

export async function getConfig(): Promise<AppConfig> {
  const snap = await getDoc(doc(db, 'config', 'main'));
  if (!snap.exists()) return DEFAULT_CONFIG;
  return mergeConfig(snap.data() as AppConfig);
}

export async function saveConfig(cfg: AppConfig, by: string): Promise<void> {
  const before = await getConfig();
  await setDoc(doc(db, 'config', 'main'), { ...cfg, updatedAt: nowISO(), updatedBy: by }, { merge: true });
  await writeAudit({
    by,
    action: 'update',
    path: 'config/main',
    name: 'Settings',
    changes: diffFields(before as unknown as Record<string, unknown>, cfg as unknown as Record<string, unknown>).slice(0, 20),
  });
}

export async function seedConfigIfMissing(): Promise<void> {
  const snap = await getDoc(doc(db, 'config', 'main'));
  if (!snap.exists()) {
    await setDoc(doc(db, 'config', 'main'), { ...DEFAULT_CONFIG, updatedAt: nowISO(), updatedBy: 'system' });
  }
}

function ignoreListenError(err: Error) {
  console.warn('Firestore listen:', err.message);
}

export function listenEmployees(cb: (rows: Employee[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'employees'),
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as Employee), code: d.id })));
    },
    ignoreListenError,
  );
}

export function listenLeaves(cb: (rows: Leave[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'leaves'),
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as Leave), id: d.id })));
    },
    ignoreListenError,
  );
}

export function listenFamily(cb: (rows: FamilyMember[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'family'),
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as FamilyMember), id: d.id })));
    },
    ignoreListenError,
  );
}

export function listenQuotas(cb: (rows: Quota[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'quotas'),
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as Quota), id: d.id })));
    },
    ignoreListenError,
  );
}

export function listenUsers(cb: (rows: UserProfile[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'users'),
    (snap) => {
      cb(snap.docs.map((d) => d.data() as UserProfile));
    },
    ignoreListenError,
  );
}

export function listenAudit(cb: (rows: AuditEntry[]) => void): Unsubscribe {
  const q = query(collection(db, 'audit'), orderBy('at', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as AuditEntry), id: d.id })));
    },
    ignoreListenError,
  );
}

export function listenConfig(cb: (cfg: AppConfig) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'config', 'main'),
    (snap) => {
      if (!snap.exists()) cb(DEFAULT_CONFIG);
      else cb(mergeConfig(snap.data() as AppConfig));
    },
    () => cb(DEFAULT_CONFIG),
  );
}

/** Firestore rejects `undefined` — omit those keys (and blank optionals). */
function cleanDoc<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) continue;
    out[k] = v;
  }
  return out as T;
}

function firestoreWriteError(err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : 'Save failed';
  if (code === 'permission-denied' || /permission/i.test(msg)) {
    return new Error(
      'Firebase blocked the save. Publish firestore.rules (Firestore → Rules), then sign out/in as Owner.',
    );
  }
  if (/unsupported field value|undefined/i.test(msg)) {
    return new Error('Save failed: invalid empty field. Try again.');
  }
  return err instanceof Error ? err : new Error(msg);
}

const EMPLOYEE_FILE_KEYS = ['f_pass', 'f_visa', 'f_eid', 'f_lab', 'f_con', 'l_pass', 'l_visa', 'l_eid', 'l_lab', 'l_con'] as const;

/** Keep an uploaded document on the employee even if the form is not saved yet. */
export async function saveEmployeeFileUrl(
  code: string,
  key: string,
  url: string,
  by: string,
  label?: string,
): Promise<void> {
  if (!url.startsWith('https://')) throw new Error('A permanent document URL is required.');
  const ref = doc(db, 'employees', code);
  const now = nowISO();
  if ((EMPLOYEE_FILE_KEYS as readonly string[]).includes(key)) {
    await updateDoc(ref, { [key]: url, updatedAt: now, updatedBy: by });
    return;
  }
  const snap = await getDoc(ref);
  const docs = Array.isArray(snap.data()?.docs) ? [...(snap.data()?.docs as { id?: string; label?: string; url?: string }[])] : [];
  const at = docs.findIndex((row) => row.id === key);
  if (at < 0) docs.push({ id: key, label: label || 'Document', url });
  else docs[at] = { ...docs[at], url };
  await updateDoc(ref, { docs, updatedAt: now, updatedBy: by });
}

export async function saveEmployee(
  emp: Employee,
  by: string,
  prev?: Employee | null,
): Promise<void> {
  if ([...EMPLOYEE_FILE_KEYS.map(key => emp[key]), ...(emp.docs || []).map(row => row.url)]
    .some(url => typeof url === 'string' && /^blob:/i.test(url.trim()))) {
    throw new Error('Temporary document links cannot be saved. Upload the file again.');
  }
  const ref = doc(db, 'employees', emp.code);
  const payload = cleanDoc({
    ...emp,
    code: emp.code.trim(),
    name: emp.name.trim(),
    updatedAt: nowISO(),
    updatedBy: by,
  } as Record<string, unknown>);
  try {
    await setDoc(ref, payload, { merge: true });
  } catch (e) {
    throw firestoreWriteError(e);
  }
  try {
    await writeAudit({
      by,
      action: prev ? 'update' : 'create',
      path: `employees/${emp.code}`,
      name: emp.name,
      changes: diffFields(
        prev as unknown as Record<string, unknown>,
        emp as unknown as Record<string, unknown>,
      ).slice(0, 20),
    });
  } catch (e) {
    console.warn('audit after saveEmployee', e);
  }
}

export async function setEmployeeVerified(code: string, verified: boolean, by: string): Promise<void> {
  await updateDoc(doc(db, 'employees', code), {
    verified,
    verifiedAt: verified ? nowISO() : deleteField(),
    updatedAt: nowISO(),
    updatedBy: by,
  });
}

export async function archiveEmployee(code: string, archived: boolean, by: string, name: string): Promise<void> {
  await updateDoc(doc(db, 'employees', code), { archived, updatedAt: nowISO(), updatedBy: by });
  await writeAudit({
    by,
    action: archived ? 'archive' : 'restore',
    path: `employees/${code}`,
    name,
    changes: [{ field: 'archived', from: !archived, to: archived }],
  });
}

export async function deleteEmployee(emp: Employee, by: string): Promise<void> {
  await deleteDoc(doc(db, 'employees', emp.code));
  await writeAudit({
    by,
    action: 'delete',
    path: `employees/${emp.code}`,
    name: emp.name,
    from: emp,
    changes: [],
  });
}

export async function saveLeave(leave: Leave, by: string, prev?: Leave | null): Promise<string> {
  const id = leave.id || leave.ref;
  const payload = { ...leave, id, updatedAt: nowISO(), updatedBy: by };
  await setDoc(doc(db, 'leaves', id), payload, { merge: true });
  await writeAudit({
    by,
    action: prev ? 'update' : 'create',
    path: `leaves/${id}`,
    name: leave.ref,
    changes: diffFields(
      prev as unknown as Record<string, unknown>,
      leave as unknown as Record<string, unknown>,
    ).slice(0, 20),
  });
  return id;
}

export async function deleteLeave(leave: Leave, by: string): Promise<void> {
  const id = leave.id || leave.ref;
  await deleteDoc(doc(db, 'leaves', id));
  await writeAudit({ by, action: 'delete', path: `leaves/${id}`, name: leave.ref, from: leave });
}

export function listenSeparations(cb: (rows: Separation[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'separations'),
    (snap) => {
      cb(snap.docs.map((d) => ({ ...(d.data() as Separation), id: d.id })));
    },
    ignoreListenError,
  );
}

export async function saveSeparation(
  sep: Separation,
  by: string,
  prev?: Separation | null,
): Promise<string> {
  const id = sep.id || sep.ref;
  const payload = cleanDoc({
    ...sep,
    id,
    updatedAt: nowISO(),
    updatedBy: by,
  } as Record<string, unknown>);
  await setDoc(doc(db, 'separations', id), payload, { merge: true });
  await writeAudit({
    by,
    action: prev ? 'update' : 'create',
    path: `separations/${id}`,
    name: sep.ref,
    changes: diffFields(
      prev as unknown as Record<string, unknown>,
      sep as unknown as Record<string, unknown>,
    ).slice(0, 20),
  });
  return id;
}

export async function deleteSeparation(sep: Separation, by: string): Promise<void> {
  const id = sep.id || sep.ref;
  await deleteDoc(doc(db, 'separations', id));
  await writeAudit({ by, action: 'delete', path: `separations/${id}`, name: sep.ref, from: sep });
}

export function listenStaffResignations(uid: string, cb: (rows: StaffResignation[]) => void): Unsubscribe {
  return onSnapshot(collection(db, 'portal', uid, 'sep'), (snap) => {
    cb(snap.docs.map((d) => ({ ...(d.data() as StaffResignation), id: d.id })));
  });
}

export async function submitStaffResignation(uid: string, req: StaffResignation): Promise<string> {
  const id = doc(collection(db, 'portal', uid, 'sep')).id;
  await setDoc(doc(db, 'portal', uid, 'sep', id), { ...req, id, createdAt: nowISO() });
  return id;
}

export async function updateStaffResignation(
  uid: string,
  id: string,
  patch: Partial<StaffResignation>,
): Promise<void> {
  await updateDoc(doc(db, 'portal', uid, 'sep', id), patch);
}

export async function listAllStaffResignations(): Promise<
  { uid: string; empName: string; empId?: string; email?: string; req: StaffResignation }[]
> {
  const users = await getDocs(collection(db, 'users'));
  const candidates = users.docs.filter((u) => {
    const role = (u.data() as UserProfile).role;
    return role === 'employee' || role === 'hr';
  });
  const out: { uid: string; empName: string; empId?: string; email?: string; req: StaffResignation }[] = [];
  const chunk = 8;
  for (let i = 0; i < candidates.length; i += chunk) {
    const slice = candidates.slice(i, i + chunk);
    const parts = await Promise.all(
      slice.map(async (u) => {
        const uid = u.id;
        const profile = u.data() as UserProfile;
        const reqs = await getDocs(collection(db, 'portal', uid, 'sep'));
        const rows: { uid: string; empName: string; empId?: string; email?: string; req: StaffResignation }[] = [];
        for (const r of reqs.docs) {
          const req = { id: r.id, ...(r.data() as StaffResignation) };
          if (req.status === 'Submitted' || req.status === 'In review') {
            rows.push({
              uid,
              empName:
                (req.empName && !req.empName.includes('@') ? req.empName : '') ||
                (profile.displayName && !profile.displayName.includes('@') ? profile.displayName : '') ||
                'Staff',
              email: profile.email,
              empId: req.empCode,
              req,
            });
          }
        }
        return rows;
      }),
    );
    for (const rows of parts) out.push(...rows);
  }
  return out;
}

export async function saveFamily(row: FamilyMember, by: string): Promise<string> {
  const id = row.id || doc(collection(db, 'family')).id;
  await setDoc(doc(db, 'family', id), { ...row, id, updatedAt: nowISO(), updatedBy: by }, { merge: true });
  return id;
}

export async function deleteFamily(id: string, by: string, name: string): Promise<void> {
  await deleteDoc(doc(db, 'family', id));
  await writeAudit({ by, action: 'delete', path: `family/${id}`, name });
}

export async function saveQuota(row: Quota, by: string): Promise<string> {
  const id = row.id || doc(collection(db, 'quotas')).id;
  await setDoc(doc(db, 'quotas', id), { ...row, id, updatedAt: nowISO(), updatedBy: by }, { merge: true });
  return id;
}

export async function deleteQuota(id: string, by: string, name: string): Promise<void> {
  await deleteDoc(doc(db, 'quotas', id));
  await writeAudit({ by, action: 'delete', path: `quotas/${id}`, name });
}

export async function setUserRole(uid: string, role: UserProfile['role'], by: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { role, updatedAt: nowISO() });
  await writeAudit({
    by,
    action: 'update',
    path: `users/${uid}`,
    name: 'role',
    changes: [{ field: 'role', from: null, to: role }],
  });
}

/** Owner/HR: write invite.role onto the login for this email. Sign-in applies it if they have no account yet. */
export async function applyInviteAccess(
  invite: StaffInvite,
  _by: string,
): Promise<{ uid: string; waiting: boolean; message: string }> {
  const email = (invite.email || invite.id || '').trim().toLowerCase();
  if (!email) throw new Error('Invite has no email');
  const { auth } = await import('./firebase');
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Sign in again, then apply the role.');
  const res = await fetch('/api/apply-invite', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      role: invite.role === 'hr' ? 'hr' : 'employee',
      empCode: invite.empCode || '',
      empName: invite.empName || '',
    }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string; uid?: string; waiting?: boolean; message?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || 'Could not apply the role');
  return {
    uid: data.uid || '',
    waiting: !!data.waiting,
    message: data.message || `${email} now has ${invite.role} access.`,
  };
}

/** Reset invite to pending so the person can claim again from Firebase. */
export async function reopenInvite(email: string, by: string): Promise<void> {
  const id = email.trim().toLowerCase();
  await updateDoc(doc(db, 'invites', id), {
    status: 'pending',
    acceptedAt: '',
    acceptedUid: '',
    updatedAt: nowISO(),
  });
  void writeAudit({ by, action: 'update', path: `invites/${id}`, name: 'reopen' }).catch(() => undefined);
}

export async function linkEmployeeLogin(empCode: string, uid: string, by: string, empName: string): Promise<void> {
  // unlink previous holder of this uid
  const q = query(collection(db, 'employees'), where('uid', '==', uid));
  const snaps = await getDocs(q);
  for (const s of snaps.docs) {
    if (s.id !== empCode) {
      await updateDoc(s.ref, { uid: '', updatedAt: nowISO(), updatedBy: by });
    }
  }
  await updateDoc(doc(db, 'employees', empCode), { uid, updatedAt: nowISO(), updatedBy: by });

  // Keep staff portal name in sync with the linked employee (fixes wrong name after re-link)
  try {
    const empSnap = await getDoc(doc(db, 'employees', empCode));
    const emp = empSnap.exists() ? (empSnap.data() as Employee) : null;
    await setDoc(
      doc(db, 'portal', uid),
      {
        sum: {
          emp: empCode,
          code: empCode,
          name: emp?.name || empName,
          title: emp?.title || '',
          company: emp?.work || '',
        },
        updatedAt: nowISO(),
      },
      { merge: true },
    );
  } catch (e) {
    console.warn('portal sum after link', e);
  }

  await writeAudit({
    by,
    action: 'link login',
    path: `employees/${empCode}`,
    name: empName,
    changes: [{ field: 'uid', from: null, to: uid }],
  });
}

export async function unlinkEmployeeLogin(empCode: string, by: string, empName: string): Promise<void> {
  await updateDoc(doc(db, 'employees', empCode), { uid: '', updatedAt: nowISO(), updatedBy: by });
  await writeAudit({
    by,
    action: 'unlink login',
    path: `employees/${empCode}`,
    name: empName,
    changes: [{ field: 'uid', from: 'linked', to: '' }],
  });
}

export async function savePortalSum(uid: string, sum: PortalDoc['sum']): Promise<void> {
  await setDoc(doc(db, 'portal', uid), { sum }, { merge: true });
}

export async function touchPortalSeen(uid: string): Promise<void> {
  await setDoc(doc(db, 'portal', uid), { seenAt: nowISO() }, { merge: true });
}

export function listenPortal(uid: string, cb: (p: PortalDoc) => void): Unsubscribe {
  return onSnapshot(doc(db, 'portal', uid), (snap) => {
    cb((snap.data() as PortalDoc) || {});
  });
}

export function listenStaffRequests(uid: string, cb: (rows: StaffRequest[]) => void): Unsubscribe {
  return onSnapshot(collection(db, 'portal', uid, 'req'), (snap) => {
    cb(snap.docs.map((d) => ({ ...(d.data() as StaffRequest), id: d.id })));
  });
}

export async function submitStaffRequest(uid: string, req: StaffRequest): Promise<string> {
  const id = doc(collection(db, 'portal', uid, 'req')).id;
  await setDoc(doc(db, 'portal', uid, 'req', id), { ...req, id, createdAt: nowISO() });
  return id;
}

export async function updateStaffRequest(uid: string, id: string, patch: Partial<StaffRequest>): Promise<void> {
  await updateDoc(doc(db, 'portal', uid, 'req', id), patch);
}

export async function getAttMonth(uid: string, ym: string): Promise<AttMonth> {
  const snap = await getDoc(doc(db, 'portal', uid, 'att', ym));
  return snap.exists() ? (snap.data() as AttMonth) : { days: {} };
}

export function listenAttMonth(uid: string, ym: string, cb: (m: AttMonth) => void): Unsubscribe {
  return onSnapshot(doc(db, 'portal', uid, 'att', ym), (snap) => {
    cb(snap.exists() ? (snap.data() as AttMonth) : { days: {} });
  });
}

export async function punchAttendance(
  uid: string,
  ym: string,
  dd: string,
  kind: 'in' | 'out',
  time: string,
  at: string,
): Promise<void> {
  const ref = doc(db, 'portal', uid, 'att', ym);
  const cur = await getAttMonth(uid, ym);
  const day = cur.days[dd] || {};
  const man = { ...(day.man || {}) };
  if (kind === 'in') {
    man.in = time;
    man.inAt = at;
  } else {
    man.out = time;
    man.outAt = at;
  }
  await setDoc(ref, { days: { ...cur.days, [dd]: { ...day, man } } }, { merge: true });
}

export async function correctAttendance(
  uid: string,
  ym: string,
  dd: string,
  fix: { in?: string; out?: string; note: string },
  by: string,
): Promise<void> {
  const ref = doc(db, 'portal', uid, 'att', ym);
  const cur = await getAttMonth(uid, ym);
  const day = cur.days[dd] || {};
  await setDoc(
    ref,
    {
      days: {
        ...cur.days,
        [dd]: {
          ...day,
          fix: { ...fix, by, at: nowISO() },
        },
      },
    },
    { merge: true },
  );
  await writeAudit({
    by,
    action: 'attendance correction',
    path: `portal/${uid}/att/${ym}`,
    name: dd,
    changes: [
      { field: 'in', from: day.fix?.in || day.man?.in, to: fix.in },
      { field: 'out', from: day.fix?.out || day.man?.out, to: fix.out },
      { field: 'note', from: day.fix?.note, to: fix.note },
    ],
  });
}

/** Remove one day's punches so the person shows as not in yet. */
export async function resetAttendanceDay(uid: string, ym: string, dd: string, by: string): Promise<void> {
  const ref = doc(db, 'portal', uid, 'att', ym);
  const cur = await getDoc(ref);
  if (!cur.exists()) return;
  await updateDoc(ref, { [`days.${dd}`]: deleteField() });
  await writeAudit({
    by,
    action: 'attendance correction',
    path: `portal/${uid}/att/${ym}`,
    name: dd,
    changes: [{ field: 'day', from: dd, to: 'reset' }],
  });
}

export async function listAllStaffRequests(): Promise<
  { uid: string; empName: string; empId?: string; email?: string; req: StaffRequest }[]
> {
  const users = await getDocs(collection(db, 'users'));
  const candidates = users.docs.filter((u) => {
    const role = (u.data() as UserProfile).role;
    return role === 'employee' || role === 'hr';
  });
  const out: { uid: string; empName: string; empId?: string; email?: string; req: StaffRequest }[] = [];
  // Parallel reads (bounded) — much faster than sequential per-user queries
  const chunk = 8;
  for (let i = 0; i < candidates.length; i += chunk) {
    const slice = candidates.slice(i, i + chunk);
    const parts = await Promise.all(
      slice.map(async (u) => {
        const uid = u.id;
        const profile = u.data() as UserProfile;
        const reqs = await getDocs(collection(db, 'portal', uid, 'req'));
        const rows: { uid: string; empName: string; empId?: string; email?: string; req: StaffRequest }[] = [];
        for (const r of reqs.docs) {
          const req = { id: r.id, ...(r.data() as StaffRequest) };
          const staffCancelled = req.status === 'Cancelled' && (req.hrNote || '').includes('Employee cancelled');
          if (
            req.status === 'Submitted' ||
            req.status === 'In review' ||
            req.status === 'Rejected' ||
            staffCancelled
          ) {
            const named = req.empName && !req.empName.includes('@') ? req.empName : '';
            const profileName = profile.displayName && !profile.displayName.includes('@') ? profile.displayName : '';
            rows.push({
              uid,
              empName: named || profileName || 'Staff',
              empId: undefined,
              email: profile.email,
              req,
            });
          }
        }
        return rows;
      }),
    );
    for (const rows of parts) out.push(...rows);
  }
  return out;
}

function inviteToken(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID().replace(/-/g, '');
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export async function createStaffInvite(input: {
  email: string;
  role: InviteRole;
  empCode?: string;
  empName?: string;
  by: string;
  byEmail?: string;
}): Promise<StaffInvite> {
  const email = input.email.trim().toLowerCase();
  // Doc id = email so security rules can match invite → role on first Google sign-in
  const id = email;
  const invite: StaffInvite = {
    id,
    email,
    role: input.role,
    empCode: input.empCode || '',
    empName: input.empName || '',
    token: inviteToken(),
    status: 'pending',
    invitedBy: input.by,
    invitedByEmail: input.byEmail || '',
    createdAt: nowISO(),
  };
  await setDoc(doc(db, 'invites', id), invite, { merge: true });
  // Never block invite UX on slow audit writes
  void writeAudit({
    by: input.by,
    action: 'create',
    path: `invites/${id}`,
    name: email,
    changes: [
      { field: 'role', from: null, to: input.role },
      { field: 'empCode', from: null, to: input.empCode || '' },
    ],
  }).catch(() => undefined);
  return invite;
}

export function listenInvites(cb: (rows: StaffInvite[]) => void): Unsubscribe {
  return onSnapshot(
    collection(db, 'invites'),
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ ...(d.data() as StaffInvite), id: d.id }))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      cb(rows);
    },
    () => cb([]),
  );
}

export async function revokeInvite(id: string, by: string): Promise<void> {
  await updateDoc(doc(db, 'invites', id), { status: 'revoked', updatedAt: nowISO() });
  await writeAudit({ by, action: 'update', path: `invites/${id}`, name: id });
}

export async function deleteInvite(id: string, by: string): Promise<void> {
  await deleteDoc(doc(db, 'invites', id));
  void writeAudit({ by, action: 'delete', path: `invites/${id}`, name: id }).catch(() => undefined);
}

export async function markInviteEmailResult(
  email: string,
  result: { sent: boolean; error?: string },
): Promise<void> {
  const id = email.trim().toLowerCase();
  if (!id) return;
  const payload: Record<string, unknown> = {
    emailSent: result.sent,
    emailSentAt: nowISO(),
  };
  if (result.error) payload.emailError = result.error.slice(0, 500);
  else payload.emailError = '';
  await setDoc(doc(db, 'invites', id), payload, { merge: true });
}

async function peekClaimableInviteRole(email: string): Promise<InviteRole | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const snap = await getDoc(doc(db, 'invites', normalized));
    if (!snap.exists()) return null;
    const invite = snap.data() as StaffInvite;
    // Allow reclaim when invite is accepted but users/{uid}.role stayed "none"
    if (invite.status !== 'pending' && invite.status !== 'accepted') return null;
    if (invite.role !== 'hr' && invite.role !== 'employee') return null;
    return invite.role;
  } catch {
    return null;
  }
}

/** @deprecated name kept for call sites — now includes accepted invites */
async function peekPendingInviteRole(email: string): Promise<InviteRole | null> {
  return peekClaimableInviteRole(email);
}

async function markInviteAccepted(email: string, uid: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  try {
    await updateDoc(doc(db, 'invites', normalized), {
      status: 'accepted',
      acceptedAt: nowISO(),
      acceptedUid: uid,
    });
  } catch (e) {
    console.warn('markInviteAccepted', e);
  }
}

async function linkInviteEmployee(email: string, uid: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  try {
    const snap = await getDoc(doc(db, 'invites', normalized));
    if (!snap.exists()) return;
    const invite = snap.data() as StaffInvite;
    if (!invite.empCode) return;
    // Direct attach only (invitee cannot query/unlink other employee docs)
    await updateDoc(doc(db, 'employees', invite.empCode), {
      uid,
      updatedAt: nowISO(),
      updatedBy: uid,
    });
  } catch (e) {
    console.warn('linkInviteEmployee', e);
  }
}

async function claimDeskOnServer(): Promise<UserProfile | null> {
  if (typeof window === 'undefined') return null;
  const { auth } = await import('./firebase');
  const user = auth.currentUser;
  if (!user) return null;
  const token = await user.getIdToken();
  const res = await fetch('/api/claim-desk', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    ok?: boolean;
    role?: UserProfile['role'];
    name?: string;
    email?: string;
  };
  if (!res.ok || !data.ok || !data.role || data.role === 'none') return null;
  return {
    uid: user.uid,
    email: data.email || user.email || '',
    displayName: data.name || user.displayName || user.email || '',
    role: data.role,
    createdAt: nowISO(),
    updatedAt: nowISO(),
  };
}

/** Apply invite matching this email (pending or stuck-accepted) + optional employee link. */
export async function claimInviteForEmail(email: string, uid: string): Promise<UserProfile | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const granted = await claimDeskOnServer();
    if (granted?.role && granted.role !== 'none') return granted;
    const inviteSnap = await getDoc(doc(db, 'invites', normalized));
    if (inviteSnap.exists()) {
      const invite = inviteSnap.data() as StaffInvite;
      const role =
        invite.status === 'pending' || invite.status === 'accepted'
          ? invite.role === 'hr'
            ? 'hr'
            : invite.role === 'employee'
              ? 'employee'
              : null
          : null;
      if (role) {
        try {
          await updateDoc(doc(db, 'users', uid), { uid, role, updatedAt: nowISO(), email: normalized });
        } catch (e) {
          // Create path if user doc is missing fields / race
          console.warn('claim role update', e);
          await setDoc(
            doc(db, 'users', uid),
            { uid, email: normalized, role, updatedAt: nowISO() },
            { merge: true },
          );
        }
        // Don't block the UI on employee link / invite patch
        void linkInviteEmployee(normalized, uid);
        if (invite.status === 'pending') {
          void markInviteAccepted(normalized, uid);
        }
        const profile = await getUserProfile(uid);
        if (profile?.role && profile.role !== 'none') return profile;
        return {
          uid,
          email: normalized,
          displayName: normalized,
          role,
          createdAt: nowISO(),
          updatedAt: nowISO(),
        };
      }
    }
    return claimAccessByStaffEmail(normalized, uid, { skipSheet: true });
  } catch (e) {
    console.warn('claimInviteForEmail', e);
    return null;
  }
}

/**
 * Fallback only: match Firebase employees by mail_c / mail_p and grant Employee.
 * Google Sheet cache is last-resort — Firebase invites + users are the main access path.
 */
export async function claimAccessByStaffEmail(
  email: string,
  uid: string,
  opts?: { skipSheet?: boolean },
): Promise<UserProfile | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  let match: Employee | null = null;

  // Firebase register first (fast path)
  try {
    const byCompany = await getDocs(query(collection(db, 'employees'), where('mail_c', '==', normalized)));
    if (!byCompany.empty) {
      match = { ...(byCompany.docs[0].data() as Employee), code: byCompany.docs[0].id };
    } else {
      const byPersonal = await getDocs(query(collection(db, 'employees'), where('mail_p', '==', normalized)));
      if (!byPersonal.empty) {
        match = { ...(byPersonal.docs[0].data() as Employee), code: byPersonal.docs[0].id };
      }
    }
  } catch {
    /* ignore */
  }

  // Optional sheet cache — can be large/slow; skip on Access pending
  if (!match && !opts?.skipSheet) {
    try {
      const res = await fetch(`/data/register-cache.json?ts=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { employees?: Employee[] };
        const hit = (data.employees || []).find((e) => {
          const a = (e.mail_c || '').trim().toLowerCase();
          const b = (e.mail_p || '').trim().toLowerCase();
          return a === normalized || b === normalized;
        });
        if (hit) match = hit;
      }
    } catch {
      /* ignore */
    }
  }

  if (!match) return null;

  await updateDoc(doc(db, 'users', uid), {
    role: 'employee',
    email: normalized,
    updatedAt: nowISO(),
  });
  try {
    const payload: Record<string, unknown> = {
      ...match,
      code: match.code,
      uid,
      updatedAt: nowISO(),
      updatedBy: uid,
    };
    for (const k of Object.keys(payload)) {
      if (payload[k] === undefined) delete payload[k];
    }
    await setDoc(doc(db, 'employees', match.code), payload, { merge: true });
  } catch (e) {
    console.warn('link by staff email', e);
  }
  return getUserProfile(uid);
}
