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
  Leave,
  PortalDoc,
  Quota,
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
      seenAt: nowISO(),
      displayName,
      photoURL: photoURL || data.photoURL || '',
      email,
    };
    if (asOwner && data.role !== 'owner') {
      patch.role = 'owner';
      patch.updatedAt = nowISO();
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await updateDoc(ref, patch as any);
    return {
      ...data,
      ...patch,
      role: asOwner ? 'owner' : data.role,
      displayName,
      photoURL: photoURL || data.photoURL,
      email,
    } as UserProfile;
  }

  const profile: UserProfile = {
    uid,
    email,
    displayName,
    photoURL,
    role: asOwner ? 'owner' : 'none',
    createdAt: nowISO(),
    updatedAt: nowISO(),
  };
  await setDoc(ref, profile);
  await setDoc(
    doc(db, 'portal', uid),
    { joinedAt: nowISO(), seenAt: nowISO() } satisfies PortalDoc,
    { merge: true },
  );
  return profile;
}

export async function getConfig(): Promise<AppConfig> {
  const snap = await getDoc(doc(db, 'config', 'main'));
  if (!snap.exists()) return DEFAULT_CONFIG;
  return { ...DEFAULT_CONFIG, ...(snap.data() as AppConfig) };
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
  const q = query(collection(db, 'audit'), orderBy('at', 'desc'), limit(300));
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
      else cb({ ...DEFAULT_CONFIG, ...(snap.data() as AppConfig) });
    },
    () => cb(DEFAULT_CONFIG),
  );
}

export async function saveEmployee(
  emp: Employee,
  by: string,
  prev?: Employee | null,
): Promise<void> {
  const ref = doc(db, 'employees', emp.code);
  const payload = { ...emp, updatedAt: nowISO(), updatedBy: by };
  await setDoc(ref, payload, { merge: true });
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

export async function listAllStaffRequests(): Promise<{ uid: string; empName: string; empId?: string; req: StaffRequest }[]> {
  const users = await getDocs(collection(db, 'users'));
  const out: { uid: string; empName: string; empId?: string; req: StaffRequest }[] = [];
  for (const u of users.docs) {
    const uid = u.id;
    const reqs = await getDocs(collection(db, 'portal', uid, 'req'));
    const profile = u.data() as UserProfile;
    for (const r of reqs.docs) {
      const req = { id: r.id, ...(r.data() as StaffRequest) };
      if (req.status === 'Submitted' || req.status === 'In review') {
        out.push({ uid, empName: profile.displayName || profile.email, empId: undefined, req });
      }
    }
  }
  return out;
}
