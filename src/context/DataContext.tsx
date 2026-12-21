'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AppConfig,
  AuditEntry,
  Employee,
  FamilyMember,
  Leave,
  Quota,
  Separation,
  StaffResignation,
  StaffRequest,
  UserProfile,
} from '../types';
import { DEFAULT_CONFIG } from '../types';
import {
  listenAudit,
  listenConfig,
  listenEmployees,
  listenFamily,
  listenLeaves,
  listenQuotas,
  listenSeparations,
  listenUsers,
  listAllStaffResignations,
  listAllStaffRequests,
  savePortalSum,
} from '../lib/firestore';
import { yearBalance } from '../lib/leave';
import { useAuth } from './AuthContext';
import { todayISO } from '../lib/dates';
import { hydrateRegisterFromPublicCache, loadLocalRegister } from '../lib/localRegister';
import { pushCachedRegisterToFirestore } from '../lib/sheetImport';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../lib/firebase';

interface DataState {
  employees: Employee[];
  leaves: Leave[];
  separations: Separation[];
  family: FamilyMember[];
  quotas: Quota[];
  users: UserProfile[];
  audit: AuditEntry[];
  config: AppConfig;
  staffReqs: { uid: string; empName: string; empId?: string; req: StaffRequest }[];
  resignReqs: { uid: string; empName: string; empId?: string; req: StaffResignation }[];
  refreshStaffReqs: () => Promise<void>;
  refreshResignReqs: () => Promise<void>;
  ready: boolean;
  dataSource: 'firestore' | 'google-sheet-cache' | 'mixed' | 'empty';
  sheetSyncNote: string | null;
}

const DataContext = createContext<DataState | null>(null);

function nameFromRegister<T extends { uid: string; empName: string; empId?: string; email?: string }>(
  emps: Employee[],
  row: T,
): T {
  const mail = (row.email || '').trim().toLowerCase();
  const emp =
    emps.find((e) => e.uid === row.uid) ||
    (row.empId ? emps.find((e) => e.code === row.empId) : undefined) ||
    (mail
      ? emps.find((e) => {
          const work = (e.mail_c || '').trim().toLowerCase();
          const personal = (e.mail_p || '').trim().toLowerCase();
          return work === mail || personal === mail;
        })
      : undefined);
  const given = row.empName && !row.empName.includes('@') ? row.empName : '';
  return {
    ...row,
    empId: emp?.code || row.empId,
    empName: emp?.name || given || 'Staff',
  };
}

function applyLocalCache(
  setEmployees: (e: Employee[]) => void,
  setFamily: (f: FamilyMember[]) => void,
  setQuotas: (q: Quota[]) => void,
  setDataSource: (s: DataState['dataSource']) => void,
) {
  const local = loadLocalRegister();
  if (!local?.employees?.length) return false;
  setEmployees(local.employees);
  setFamily(local.family || []);
  setQuotas(local.quotas || []);
  setDataSource('google-sheet-cache');
  return true;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { canEditHr, isOwner, user } = useAuth();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [separations, setSeparations] = useState<Separation[]>([]);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [quotas, setQuotas] = useState<Quota[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [staffReqs, setStaffReqs] = useState<DataState['staffReqs']>([]);
  const [resignReqs, setResignReqs] = useState<DataState['resignReqs']>([]);
  const [ready, setReady] = useState(false);
  const [dataSource, setDataSource] = useState<DataState['dataSource']>('empty');
  const [sheetSyncNote, setSheetSyncNote] = useState<string | null>(null);
  const employeesRef = useRef(employees);
  employeesRef.current = employees;
  const firestoreStaff = useRef(false);

  useEffect(() => {
    // Instant UI from last Google Sheet import in this browser
    const hadLocal = applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);

    const onImported = () => {
      // The sheet snapshot must not replace staff records already saved in Firebase.
      if (firestoreStaff.current) return;
      applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);
      setSheetSyncNote('Loaded from Google Sheet');
    };
    window.addEventListener('almahy-register-imported', onImported);

    // Always hydrate from bundled sheet snapshot (connected Google Sheet export)
    void hydrateRegisterFromPublicCache().then((data) => {
      if (!data) {
        if (!hadLocal) setSheetSyncNote('Google Sheet snapshot missing — click Import or run npm run sync:sheet');
        return;
      }
      if (firestoreStaff.current) return;
      applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);
      setSheetSyncNote(`Connected Google Sheet · ${data.employees.length} staff loaded`);
    });

    return () => window.removeEventListener('almahy-register-imported', onImported);
  }, []);

  useEffect(() => {
    if (!canEditHr) {
      setReady(true);
      return;
    }

    // Show UI immediately — listeners fill in behind
    setReady(true);

    const unsubs = [
      listenEmployees((rows) => {
        if (rows.length) {
          firestoreStaff.current = true;
          setEmployees(rows);
          setDataSource((prev) => (prev === 'google-sheet-cache' ? 'mixed' : 'firestore'));
        } else {
          applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);
        }
      }),
      listenLeaves(setLeaves),
      listenSeparations(setSeparations),
      listenFamily((rows) => {
        if (rows.length) setFamily(rows);
        else {
          const local = loadLocalRegister();
          if (local?.family?.length) setFamily(local.family);
        }
      }),
      listenQuotas((rows) => {
        if (rows.length) setQuotas(rows);
        else {
          const local = loadLocalRegister();
          if (local?.quotas?.length) setQuotas(local.quotas);
        }
      }),
      listenUsers(setUsers),
      listenConfig(setConfig),
    ];

    // Audit is heavy and only needed on Activity — delay attach
    let unsubAudit: (() => void) | undefined;
    const auditTimer = window.setTimeout(() => {
      unsubAudit = listenAudit(setAudit);
    }, 4000);

    return () => {
      window.clearTimeout(auditTimer);
      unsubs.forEach((u) => u());
      unsubAudit?.();
    };
  }, [canEditHr]);

  // Owner: keep a full copy in Firebase (sheet stays source of truth for refresh)
  useEffect(() => {
    if (!isOwner || !user || !ready) return;
    if (sessionStorage.getItem('almahy-firestore-sync') === '1') return;
    sessionStorage.setItem('almahy-firestore-sync', '1');

    void (async () => {
      try {
        const snap = await getDocs(collection(db, 'employees'));
        if (!snap.empty) {
          setSheetSyncNote((prev) => prev || `Firebase · ${snap.size} staff`);
          return;
        }

        // Firestore empty — copy light JSON snapshot only (never auto-download the heavy .xlsx on login)
        if (!loadLocalRegister()?.employees?.length) {
          await hydrateRegisterFromPublicCache();
        }
        if (!loadLocalRegister()?.employees?.length) {
          setSheetSyncNote(
            'No staff cache yet — open Settings → Import sheet (or run npm run sync:sheet). Skipping heavy Excel download on sign-in.',
          );
          sessionStorage.removeItem('almahy-firestore-sync');
          return;
        }

        setSheetSyncNote('Copying sheet staff into Firebase…');
        const r = await pushCachedRegisterToFirestore(user, (p) => setSheetSyncNote(p.phase));
        applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);
        setSheetSyncNote(r.phase);
        if (!r.firestoreOk) sessionStorage.removeItem('almahy-firestore-sync');
      } catch (e) {
        sessionStorage.removeItem('almahy-firestore-sync');
        setSheetSyncNote(e instanceof Error ? e.message : 'Firebase staff copy failed');
      }
    })();
  }, [isOwner, user, ready]);

  const refreshStaffReqs = async () => {
    if (!canEditHr) return;
    try {
      const rows = await listAllStaffRequests();
      const emps = employeesRef.current;
      setStaffReqs(rows.map((r) => nameFromRegister(emps, r)));
    } catch {
      /* ignore */
    }
  };

  const refreshResignReqs = async () => {
    if (!canEditHr) return;
    try {
      const rows = await listAllStaffResignations();
      const emps = employeesRef.current;
      setResignReqs(rows.map((r) => nameFromRegister(emps, r)));
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (!canEditHr) return;
    const start = window.setTimeout(() => {
      void refreshStaffReqs();
      void refreshResignReqs();
    }, 1500);
    const t = window.setInterval(() => {
      void refreshStaffReqs();
      void refreshResignReqs();
    }, 120000);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(t);
    };
    // intentionally not depending on employees — avoids request storms
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEditHr]);

  // Portal sums for linked staff — throttled + skip unchanged (was flooding Firestore)
  useEffect(() => {
    if (!canEditHr) return;
    const year = Number(todayISO().slice(0, 4));
    const linked = employees.filter((e) => e.uid && !e.archived);
    if (!linked.length) return;

    const t = window.setTimeout(() => {
      void (async () => {
        const key = 'almahy-portal-fp';
        let prev: Record<string, string> = {};
        try {
          prev = JSON.parse(sessionStorage.getItem(key) || '{}') as Record<string, string>;
        } catch {
          prev = {};
        }
        const next = { ...prev };
        const jobs: (() => Promise<void>)[] = [];

        for (const emp of linked) {
          if (!emp.uid) continue;
          const bal = yearBalance(emp, leaves, config.leaveEnt, year);
          const recent = leaves
            .filter((l) => l.emp === emp.code && l.start?.startsWith(String(year)))
            .sort((a, b) => (a.start < b.start ? 1 : -1))
            .slice(0, 8);
          const fp = `${emp.name}|${emp.title}|${emp.work}|${emp.nat}|${emp.hire}|${emp.mob_p}|${emp.mob_c}|${emp.mail_c}|${emp.mail_p}|${bal.left}|${bal.taken}|${bal.pend}|${recent.map((l) => l.ref).join(',')}`;
          if (prev[emp.uid] === fp) continue;
          const uid = emp.uid;
          jobs.push(async () => {
            await savePortalSum(uid, {
              emp: emp.code,
              name: emp.name,
              code: emp.code,
              title: emp.title,
              company: emp.work,
              nat: emp.nat,
              hire: emp.hire,
              mobile: emp.mob_p || emp.mob_c,
              email: emp.mail_c || emp.mail_p,
              countingMode: config.leaveCount,
              balance: bal,
              leaves: recent,
            });
            next[uid] = fp;
          });
        }

        // Max 4 concurrent writes
        let i = 0;
        const workers = Array.from({ length: Math.min(4, jobs.length) }, async () => {
          while (i < jobs.length) {
            const job = jobs[i++];
            try {
              await job();
            } catch {
              /* ignore */
            }
          }
        });
        await Promise.all(workers);
        try {
          sessionStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore */
        }
      })();
    }, 8000);

    return () => window.clearTimeout(t);
  }, [employees, leaves, config.leaveEnt, config.leaveCount, canEditHr]);

  const value = useMemo(
    () => ({
      employees,
      leaves,
      separations,
      family,
      quotas,
      users,
      audit,
      config,
      staffReqs,
      resignReqs,
      refreshStaffReqs,
      refreshResignReqs,
      ready,
      dataSource,
      sheetSyncNote,
    }),
    [
      employees,
      leaves,
      separations,
      family,
      quotas,
      users,
      audit,
      config,
      staffReqs,
      resignReqs,
      ready,
      dataSource,
      sheetSyncNote,
    ],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataState {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData outside provider');
  return ctx;
}
