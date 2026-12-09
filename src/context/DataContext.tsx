'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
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
  listenUsers,
  listAllStaffRequests,
  savePortalSum,
} from '../lib/firestore';
import { yearBalance } from '../lib/leave';
import { useAuth } from './AuthContext';
import { todayISO } from '../lib/dates';
import { hydrateRegisterFromPublicCache, loadLocalRegister } from '../lib/localRegister';
import { importStaffSheetFromGoogle, STAFF_SHEET_ID } from '../lib/sheetImport';

interface DataState {
  employees: Employee[];
  leaves: Leave[];
  family: FamilyMember[];
  quotas: Quota[];
  users: UserProfile[];
  audit: AuditEntry[];
  config: AppConfig;
  staffReqs: { uid: string; empName: string; empId?: string; req: StaffRequest }[];
  refreshStaffReqs: () => Promise<void>;
  ready: boolean;
  dataSource: 'firestore' | 'google-sheet-cache' | 'mixed' | 'empty';
  sheetSyncNote: string | null;
}

const DataContext = createContext<DataState | null>(null);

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
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [quotas, setQuotas] = useState<Quota[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [staffReqs, setStaffReqs] = useState<DataState['staffReqs']>([]);
  const [ready, setReady] = useState(false);
  const [dataSource, setDataSource] = useState<DataState['dataSource']>('empty');
  const [sheetSyncNote, setSheetSyncNote] = useState<string | null>(null);

  useEffect(() => {
    // Instant UI from last Google Sheet import in this browser
    const hadLocal = applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);

    const onImported = () => {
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

    const unsubs = [
      listenEmployees((rows) => {
        if (rows.length) {
          setEmployees(rows);
          setDataSource((prev) => (prev === 'google-sheet-cache' ? 'mixed' : 'firestore'));
        } else {
          applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);
        }
      }),
      listenLeaves(setLeaves),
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
      listenAudit(setAudit),
      listenConfig(setConfig),
    ];
    setReady(true);
    return () => unsubs.forEach((u) => u());
  }, [canEditHr]);

  // Auto-pull Google Sheet once for Owner when register is empty
  useEffect(() => {
    if (!isOwner || !user || !ready) return;
    if (employees.length > 0) return;
    if (sessionStorage.getItem('almahy-sheet-autoload') === '1') return;
    sessionStorage.setItem('almahy-sheet-autoload', '1');
    setSheetSyncNote('Pulling staff register from Google Sheet…');
    void importStaffSheetFromGoogle(user, STAFF_SHEET_ID, (p) => {
      setSheetSyncNote(`${p.phase} (${p.imported})`);
    })
      .then((r) => {
        applyLocalCache(setEmployees, setFamily, setQuotas, setDataSource);
        setSheetSyncNote(
          r.firestoreOk
            ? `Imported ${r.imported} rows from Google Sheet → Firebase`
            : `Imported ${r.imported} rows from Google Sheet (saved in this browser${r.firestoreError ? `; Firebase: ${r.firestoreError}` : ''})`,
        );
      })
      .catch((e) => {
        sessionStorage.removeItem('almahy-sheet-autoload');
        setSheetSyncNote(e instanceof Error ? e.message : 'Google Sheet import failed');
      });
  }, [isOwner, user, ready, employees.length]);

  const refreshStaffReqs = async () => {
    if (!canEditHr) return;
    try {
      const rows = await listAllStaffRequests();
      const mapped = rows.map((r) => {
        const emp = employees.find((e) => e.uid === r.uid);
        return { ...r, empId: emp?.code, empName: emp?.name || r.empName };
      });
      setStaffReqs(mapped);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (!canEditHr) return;
    void refreshStaffReqs();
    const t = setInterval(() => void refreshStaffReqs(), 60000);
    return () => clearInterval(t);
  }, [canEditHr, employees]);

  useEffect(() => {
    if (!canEditHr) return;
    const year = Number(todayISO().slice(0, 4));
    const t = setTimeout(() => {
      for (const emp of employees) {
        if (!emp.uid || emp.archived) continue;
        const bal = yearBalance(emp, leaves, config.leaveEnt, year);
        const recent = leaves
          .filter((l) => l.emp === emp.code && l.start?.startsWith(String(year)))
          .sort((a, b) => (a.start < b.start ? 1 : -1))
          .slice(0, 12);
        void savePortalSum(emp.uid, {
          emp: emp.code,
          name: emp.name,
          code: emp.code,
          title: emp.title,
          company: emp.work,
          countingMode: config.leaveCount,
          balance: bal,
          leaves: recent,
        }).catch(() => undefined);
      }
    }, 2500);
    return () => clearTimeout(t);
  }, [employees, leaves, config, canEditHr]);

  const value = useMemo(
    () => ({
      employees,
      leaves,
      family,
      quotas,
      users,
      audit,
      config,
      staffReqs,
      refreshStaffReqs,
      ready,
      dataSource,
      sheetSyncNote,
    }),
    [employees, leaves, family, quotas, users, audit, config, staffReqs, ready, dataSource, sheetSyncNote],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataState {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData outside provider');
  return ctx;
}
