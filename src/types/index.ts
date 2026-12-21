export type Role = 'owner' | 'hr' | 'employee' | 'none';

export type EmployeeStatus =
  | 'Active'
  | 'Remote Contract'
  | 'Freelance'
  | 'Visa Only (not working)'
  | 'Visa Cancelled'
  | 'Left';

export type VisaType =
  | 'Employment Visa (Group)'
  | 'Employment Visa (Free Zone)'
  | 'Visit Visa'
  | 'Own Visa'
  | 'Spouse Visa'
  | 'Family Visa'
  | 'Golden Visa'
  | 'Remote – No Visa'
  | 'Not Specified';

export type CancelStatus = 'Cancelled' | 'Not Cancelled' | 'Unknown' | 'N/A';

export type LeaveType =
  | 'Annual Leave'
  | 'Sick Leave'
  | 'Immediate Emergency Leave'
  | 'Emergency Leave'
  | 'Unpaid Leave'
  | 'Maternity Leave'
  | 'Paternity Leave'
  | 'Hajj Leave'
  | 'Compassionate Leave'
  | 'Study Leave'
  | 'Other';

export type LeaveStatus = 'Requested' | 'Approved' | 'Rejected' | 'Cancelled';
export type StaffReqStatus = 'Submitted' | 'In review' | 'Approved' | 'Rejected' | 'Cancelled';
export type CountMode =
  | 'Calendar days'
  | 'Working days (Mon–Fri)'
  | 'Working days (Sun–Thu)'
  | 'Working days (Sat–Thu)';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: Role;
  photoURL?: string;
  createdAt: string;
  updatedAt: string;
}

export type InviteRole = 'hr' | 'employee';
export type InviteStatus = 'pending' | 'accepted' | 'revoked';

export interface StaffInvite {
  id: string;
  email: string;
  role: InviteRole;
  empCode?: string;
  empName?: string;
  token: string;
  status: InviteStatus;
  invitedBy: string;
  invitedByEmail?: string;
  createdAt: string;
  acceptedAt?: string;
  acceptedUid?: string;
  emailSent?: boolean;
  emailSentAt?: string;
  emailError?: string;
}

export interface EmployeeDoc {
  id: string;
  label: string;
  url?: string;
  expiry?: string;
  notes?: string;
}

export interface Employee {
  code: string;
  name: string;
  title?: string;
  cat: EmployeeStatus;
  work?: string;
  spons?: string;
  vtype?: VisaType | string;
  nat?: string;
  sex?: string;
  birth?: string;
  hire?: string;
  leave?: string;
  reason?: string;
  cancel?: CancelStatus | string;
  sal?: number;
  cur?: string;
  payroll?: 'Yes' | 'No';
  method?: string;
  exch?: string;
  ins?: string;
  pexp?: string;
  viss?: string;
  vexp?: string;
  visit?: string;
  eid?: string;
  lab?: string;
  mob_p?: string;
  mob_c?: string;
  mail_c?: string;
  mail_p?: string;
  l_pass?: string;
  l_visa?: string;
  l_eid?: string;
  l_lab?: string;
  l_con?: string;
  /** Uploaded PDF or photo. The l_* fields stay as the original Google Drive links. */
  f_pass?: string;
  f_visa?: string;
  f_eid?: string;
  f_lab?: string;
  f_con?: string;
  /** Extra documents beyond the fixed passport/visa/EID/labour/contract links */
  docs?: EmployeeDoc[];
  leaveEnt?: number;
  leaveCarry?: number;
  /** This person's own duty start, HH:mm. Blank uses the office start in Settings. */
  dutyStart?: string;
  /** This person's own duty end, HH:mm. Blank uses the office end in Settings. */
  dutyEnd?: string;
  /** Freelance staff, not a company employee. */
  freelance?: boolean;
  /** Works remotely rather than from the office. */
  remote?: boolean;
  /** Direct manager employee code for leave approvals */
  managerCode?: string;
  /** HR approver employee code for leave approvals */
  hrCode?: string;
  uid?: string;
  /** A 4-digit desk login code is set for this staff member. The code itself is not stored here. */
  pinSet?: boolean;
  /** Last desk password set for this person's email. Owner can view it on Access. */
  deskPassword?: string;
  /** Staff profile photo (Firebase Storage download URL) */
  photoURL?: string;
  /** HR has cross-checked this employee record. */
  verified?: boolean;
  verifiedAt?: string;
  notes?: string;
  archived?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export type LeaveDecision = 'Approved' | 'Rejected';

export interface LeaveApproval {
  decision?: LeaveDecision;
  name?: string;
  at?: string;
  by?: string;
}

export interface Leave {
  id?: string;
  ref: string;
  emp: string;
  empName: string;
  type: LeaveType | string;
  status: LeaveStatus;
  start: string;
  end: string;
  days: number;
  countMode: CountMode | string;
  cover?: string;
  coverName?: string;
  /** All covering employees. cover stays the first code for older records. */
  coverCodes?: string[];
  reason?: string;
  dest?: string;
  contact?: string;
  handover?: string;
  returned?: string;
  fromReq?: string;
  /** Direct manager sign-off */
  mgrApproval?: LeaveApproval;
  /** Human Resources sign-off */
  hrApproval?: LeaveApproval;
  /** General manager / Owner sign-off */
  gmApproval?: LeaveApproval;
  createdAt?: string;
  createdBy?: string;
  decidedAt?: string;
  decidedBy?: string;
  /** Why this leave was cancelled, and who asked for the cancellation */
  cancelReason?: string;
  cancelRequestedBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface FamilyMember {
  id?: string;
  name: string;
  principal: string;
  rel: 'Principal' | 'Spouse' | 'Child' | 'Parent' | 'Other' | string;
  sex?: string;
  birth?: string;
  nat?: string;
  emirate?: string;
  vexp?: string;
  notes?: string;
  order?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Quota {
  id?: string;
  licence: string;
  company: string;
  total: number;
  cost?: string;
  notes?: string;
  order?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface AppConfig {
  th: { urg: number; warn: number; visit: number; pass: number; eid: number; lab: number };
  lists: {
    companies: string[];
    exch: string[];
    vtype: string[];
    method: string[];
    reason: string[];
    cur: string[];
  };
  leaveEnt: number;
  leaveCount: CountMode;
  leaveSoon: number;
  office: { start: string; end: string; grace: number; week: CountMode };
}

export interface PortalSum {
  emp?: string;
  name?: string;
  code?: string;
  title?: string;
  company?: string;
  nat?: string;
  hire?: string;
  mobile?: string;
  email?: string;
  photoURL?: string;
  countingMode?: string;
  balance?: {
    year: number;
    ent: number;
    carry: number;
    taken: number;
    pend: number;
    left: number;
  };
  leaves?: Leave[];
}

export interface PortalDoc {
  joinedAt?: string;
  seenAt?: string;
  sum?: PortalSum;
}

export interface StaffRequest {
  id?: string;
  empName?: string;
  type: LeaveType | string;
  start: string;
  end: string;
  days: number;
  cover?: string;
  coverCodes?: string[];
  dest?: string;
  contact?: string;
  reason?: string;
  handover?: string;
  status: StaffReqStatus;
  leaveRef?: string;
  mgrApproval?: LeaveApproval;
  hrApproval?: LeaveApproval;
  gmApproval?: LeaveApproval;
  hrNote?: string;
  createdAt?: string;
  decidedAt?: string;
}

export type SeparationKind = 'Resignation' | 'Termination';
export type SeparationStatus = LeaveStatus;

export interface StaffResignation {
  id?: string;
  empCode?: string;
  empName?: string;
  lastDay: string;
  noticeDays?: number;
  reason: string;
  handover?: string;
  contact?: string;
  cover?: string;
  status: StaffReqStatus;
  sepRef?: string;
  hrNote?: string;
  createdAt?: string;
  decidedAt?: string;
}

export interface Separation {
  id?: string;
  ref: string;
  kind: SeparationKind;
  emp: string;
  empName: string;
  status: SeparationStatus;
  lastDay: string;
  noticeDays?: number;
  /** Finished, Not finished, or In progress */
  handoverStatus?: string;
  /** Staff member responsible for the work after this person leaves */
  responsible?: string;
  responsibleName?: string;
  reason?: string;
  extraReasons?: string[];
  docURL?: string;
  docName?: string;
  handover?: string;
  contact?: string;
  cover?: string;
  coverName?: string;
  mgrApproval?: LeaveApproval;
  hrApproval?: LeaveApproval;
  gmApproval?: LeaveApproval;
  fromReq?: string;
  createdAt?: string;
  createdBy?: string;
  decidedAt?: string;
  decidedBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface DayPunch {
  in?: string;
  out?: string;
  inAt?: string;
  outAt?: string;
  /** Set when the PC app signs the person back in after a lock or sleep. */
  breakReturn?: string;
}

export interface DayFix {
  in?: string;
  out?: string;
  note?: string;
  by?: string;
  at?: string;
}

export interface AttDay {
  man?: DayPunch;
  pc?: DayPunch;
  fix?: DayFix;
}

export interface AttMonth {
  days: Record<string, AttDay>;
}

export interface AuditEntry {
  id?: string;
  at: string;
  by: string;
  action:
    | 'create'
    | 'update'
    | 'archive'
    | 'restore'
    | 'delete'
    | 'link login'
    | 'unlink login'
    | 'attendance correction';
  path: string;
  name?: string;
  changes?: { field: string; from: unknown; to: unknown }[];
  from?: unknown;
}

export type VisaStatusLabel =
  | 'Cancelled'
  | 'External'
  | 'N/A'
  | 'Not recorded'
  | 'Expired'
  | 'Urgent'
  | 'Expiring soon'
  | 'Valid';

export type TabId =
  | 'alerts'
  | 'employees'
  | 'leaves'
  | 'separations'
  | 'attendance'
  | 'overview'
  | 'quotas'
  | 'family'
  | 'activity'
  | 'access'
  | 'setup'
  | 'portal'
  | 'profile';

export const DEFAULT_CONFIG: AppConfig = {
  th: { urg: 30, warn: 60, visit: 7, pass: 180, eid: 30, lab: 30 },
  lists: {
    companies: [
      'ALMAHY LEGAL',
      'ALMAHY LEGAL (IFZA)',
      'ALMAHY LEGAL (SPC)',
      'ALMAHY INVESTMENT',
      'ALMAHY REAL ESTATE',
      'CASA BAIT REAL ESTATE',
      'ALWAGIZ FEASIBILITY',
      'AL THAKEEL GENERAL TRADING',
      'AL FATEH FEASIBILITY',
      'SANAD INVESTMENT',
      'Outside Group',
    ],
    exch: [
      'Al Ansari',
      'Al Fardan',
      'LuLu',
      'Wall Street',
      'GCC',
      'Orient',
      'Al Rostamani',
      'Emirates NBD',
      'ADCB',
      'Mashreq',
      'RAKBANK',
      'Cash',
    ],
    vtype: [
      'Employment Visa (Group)',
      'Employment Visa (Free Zone)',
      'Visit Visa',
      'Own Visa',
      'Spouse Visa',
      'Family Visa',
      'Golden Visa',
      'Remote – No Visa',
      'Not Specified',
    ],
    method: [
      'WPS via Exchange House',
      'WPS via Bank',
      'Bank Transfer',
      'Cash',
      'International Transfer',
    ],
    reason: ['Resigned', 'Terminated', 'Contract Ended', 'Not Recorded'],
    cur: ['AED', 'EGP', 'USD', 'INR', 'PKR', 'PHP'],
  },
  leaveEnt: 30,
  leaveCount: 'Calendar days',
  leaveSoon: 7,
  office: { start: '09:00', end: '18:00', grace: 15, week: 'Working days (Sun–Thu)' },
};

export const EMPLOYEE_STATUSES: EmployeeStatus[] = [
  'Active',
  'Remote Contract',
  'Freelance',
  'Visa Only (not working)',
  'Visa Cancelled',
  'Left',
];

export const TRACKED_STATUSES: EmployeeStatus[] = [
  'Active',
  'Remote Contract',
  'Freelance',
  'Visa Only (not working)',
];

/** People who are working now, including freelance staff. */
export const WORKING_STATUSES: EmployeeStatus[] = ['Active', 'Remote Contract', 'Freelance'];

export const LEAVE_TYPES: LeaveType[] = [
  'Annual Leave',
  'Sick Leave',
  'Immediate Emergency Leave',
  'Emergency Leave',
  'Unpaid Leave',
  'Maternity Leave',
  'Paternity Leave',
  'Hajj Leave',
  'Compassionate Leave',
  'Study Leave',
  'Other',
];
