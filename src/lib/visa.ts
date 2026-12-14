import type { AppConfig, Employee, FamilyMember, Leave, StaffRequest, VisaStatusLabel } from '../types';
import { TRACKED_STATUSES } from '../types';
import { daysLeft, todayISO } from './dates';

export function effectiveVisaExpiry(emp: Employee): string | undefined {
  if (emp.vtype === 'Visit Visa') return emp.visit || emp.vexp;
  return emp.vexp;
}

export function visaStatus(emp: Employee, th: AppConfig['th'], today = todayISO()): VisaStatusLabel {
  if (emp.cat === 'Visa Cancelled') return 'Cancelled';
  if (emp.cat === 'Left' && emp.cancel === 'Cancelled') return 'Cancelled';
  const expiry = effectiveVisaExpiry(emp);
  if (!expiry) {
    if (emp.cat === 'Freelance') return 'N/A';
    if (emp.vtype === 'Own Visa' || emp.vtype === 'Spouse Visa' || emp.vtype === 'Family Visa') return 'External';
    if (emp.vtype === 'Remote – No Visa') return 'N/A';
    return 'Not recorded';
  }
  const d = daysLeft(expiry, today);
  if (d == null) return 'Not recorded';
  if (d < 0) return 'Expired';
  if (d <= th.urg) return 'Urgent';
  if (d <= th.warn) return 'Expiring soon';
  return 'Valid';
}

export function statusColor(status: VisaStatusLabel): string {
  switch (status) {
    case 'Expired':
      return 'pill-red';
    case 'Urgent':
      return 'pill-orange';
    case 'Expiring soon':
      return 'pill-amber';
    case 'Valid':
      return 'pill-green';
    case 'Not recorded':
      return 'pill-blue';
    default:
      return 'pill-grey';
  }
}

export interface AlertItem {
  id: string;
  priority: number;
  kind: 'overdue' | 'action' | 'urgent' | 'soon';
  text: string;
  empId?: string;
  empName?: string;
  code?: string;
  cat?: string;
  work?: string;
  spons?: string;
  days?: number | null;
  mobile?: string;
}

export function buildAlerts(
  employees: Employee[],
  family: FamilyMember[],
  leaves: Leave[],
  staffReqs: { empName: string; empId?: string; req: StaffRequest }[],
  config: AppConfig,
  today = todayISO(),
): AlertItem[] {
  const out: AlertItem[] = [];
  const th = config.th;

  for (const emp of employees) {
    if (emp.archived) continue;
    const tracked = TRACKED_STATUSES.includes(emp.cat as (typeof TRACKED_STATUSES)[number]);

    if (emp.cat === 'Left') {
      if (emp.cancel === 'Not Cancelled') {
        out.push({
          id: `leave-nc-${emp.code}`,
          priority: 1,
          kind: 'action',
          text: 'Left the company — visa NOT cancelled',
          empId: emp.code,
          empName: emp.name,
          code: emp.code,
          cat: emp.cat,
          work: emp.work,
          spons: emp.spons,
          mobile: emp.mob_c || emp.mob_p,
        });
      } else if (emp.cancel === 'Unknown') {
        out.push({
          id: `leave-uk-${emp.code}`,
          priority: 1,
          kind: 'action',
          text: 'Left the company — confirm visa cancellation',
          empId: emp.code,
          empName: emp.name,
          code: emp.code,
          cat: emp.cat,
          work: emp.work,
          spons: emp.spons,
          mobile: emp.mob_c || emp.mob_p,
        });
      }
    }

    if (!tracked) continue;

    const pushDoc = (key: string, label: string, expiry: string | undefined, window: number, skip = false) => {
      if (skip || !expiry) return;
      const d = daysLeft(expiry, today);
      if (d == null || d > window) return;
      const text =
        d < 0 ? `${label} expired ${Math.abs(d)} days ago` : `${label} expires in ${d} days`;
      const kind = d < 0 ? 'overdue' : d <= th.urg ? 'urgent' : 'soon';
      out.push({
        id: `${key}-${emp.code}`,
        priority: d < 0 ? 0 : d <= th.urg ? 2 : 3,
        kind,
        text,
        empId: emp.code,
        empName: emp.name,
        code: emp.code,
        cat: emp.cat,
        work: emp.work,
        spons: emp.spons,
        days: d,
        mobile: emp.mob_c || emp.mob_p,
      });
    };

    const isVisit = emp.vtype === 'Visit Visa';
    pushDoc('visa', 'Visa', emp.vexp, th.warn, isVisit);
    pushDoc('visit', 'Visit visa', emp.visit, th.visit);
    pushDoc('pass', 'Passport', emp.pexp, th.pass);
    pushDoc('eid', 'Emirates ID', emp.eid, th.eid);
    pushDoc('lab', 'Labour card', emp.lab, th.lab);
  }

  for (const f of family) {
    if (!f.vexp) continue;
    const d = daysLeft(f.vexp, today);
    if (d == null || d > th.warn) continue;
    const text = d < 0 ? `Family visa expired ${Math.abs(d)} days ago` : `Family visa expires in ${d} days`;
    out.push({
      id: `fam-${f.id || f.name}`,
      priority: d < 0 ? 0 : d <= th.urg ? 2 : 3,
      kind: d < 0 ? 'overdue' : d <= th.urg ? 'urgent' : 'soon',
      text: `${text} (${f.name} · ${f.principal})`,
      empName: f.name,
      days: d,
    });
  }

  for (const lv of leaves) {
    if (lv.status === 'Requested') {
      const d = daysLeft(lv.start, today);
      if (d != null && d <= config.leaveSoon) {
        out.push({
          id: `lv-req-${lv.ref}`,
          priority: 1,
          kind: 'action',
          text: `Leave request pending approval: ${lv.empName} (${lv.ref})`,
          empId: lv.emp,
          empName: lv.empName,
          days: d,
        });
      }
    }
    if (lv.status === 'Approved') {
      const dStart = daysLeft(lv.start, today);
      if (dStart != null && dStart <= config.leaveSoon && !lv.cover) {
        out.push({
          id: `lv-cover-${lv.ref}`,
          priority: 1,
          kind: 'action',
          text: `Approved leave with no cover: ${lv.empName} (${lv.ref})`,
          empId: lv.emp,
          empName: lv.empName,
        });
      }
      const dEnd = daysLeft(lv.end, today);
      if (dEnd != null && dEnd < 0 && !lv.returned) {
        out.push({
          id: `lv-ret-${lv.ref}`,
          priority: 1,
          kind: 'action',
          text: `Return not confirmed: ${lv.empName} (${lv.ref})`,
          empId: lv.emp,
          empName: lv.empName,
        });
      }
    }
  }

  for (const sr of staffReqs) {
    if (sr.req.status !== 'Submitted') continue;
    out.push({
      id: `sr-${sr.req.id}`,
      priority: 1,
      kind: 'action',
      text: `Leave request from staff: ${sr.empName}`,
      empId: sr.empId,
      empName: sr.empName,
    });
  }

  return out.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const ad = a.days ?? 9999;
    const bd = b.days ?? 9999;
    return ad - bd;
  });
}
