import { jsPDF } from 'jspdf';
import { format, parseISO } from 'date-fns';
import { todayISO } from './dates';
import type { CountMode, Employee, Leave } from '../types';
import { returnToWorkDate } from './leave';

const ORANGE: [number, number, number] = [230, 87, 71]; /* coral */
const GREY: [number, number, number] = [247, 250, 248];
const INK: [number, number, number] = [28, 36, 34];
const MUTED: [number, number, number] = [107, 120, 116];
const LINE: [number, number, number] = [144, 220, 202];

const TYPE_LABELS: { full: string; short: string }[] = [
  { full: 'Annual Leave', short: 'Annual' },
  { full: 'Sick Leave', short: 'Sick' },
  { full: 'Immediate Emergency Leave', short: 'Immediate' },
  { full: 'Emergency Leave', short: 'Emergency' },
  { full: 'Unpaid Leave', short: 'Unpaid' },
  { full: 'Maternity Leave', short: 'Maternity' },
  { full: 'Paternity Leave', short: 'Paternity' },
  { full: 'Hajj Leave', short: 'Hajj' },
  { full: 'Compassionate Leave', short: 'Compassionate' },
  { full: 'Study Leave', short: 'Study' },
  { full: 'Other', short: 'Other' },
];

function safe(s?: string): string {
  if (!s) return '';
  return String(s)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '');
}

function dmy(iso?: string): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso.slice(0, 10)), 'dd/MM/yyyy');
  } catch {
    return iso;
  }
}

function val(s?: string): string {
  const t = safe(s).trim();
  return t;
}

export function downloadLeavePdf(
  leave: Leave,
  emp: Employee,
  balance: {
    year: number;
    ent: number;
    carry: number;
    takenBefore: number;
    thisReq: number;
    after: number;
  },
  coverName?: string,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const left = 14;
  const right = 196;
  const mid = 108;
  const width = right - left;
  const company = emp.work || emp.spons || 'Group of Companies';
  const mode = (leave.countMode as CountMode) || 'Calendar days';
  const ret = returnToWorkDate(leave.end, mode);
  const formDate = dmy(leave.createdAt?.slice(0, 10) || leave.start);
  let y = 14;

  // Header: company left, title + meta right
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(safe(company).toUpperCase(), left, y);
  const approvedForm = leave.status === 'Approved';
  doc.setFontSize(14);
  doc.text(approvedForm ? 'LEAVE APPROVAL FORM' : 'LEAVE REQUEST FORM', right, y, { align: 'right' });
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text('Human Resources Department', left, y);
  doc.setTextColor(...INK);
  doc.text(`Ref: ${leave.ref}    Date: ${formDate}`, right, y, { align: 'right' });
  y += 4;
  if (approvedForm) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(22, 120, 78);
    const who = [
      leave.mgrApproval?.name ? `Manager: ${safe(leave.mgrApproval.name)}` : '',
      leave.hrApproval?.name ? `HR: ${safe(leave.hrApproval.name)}` : '',
      leave.gmApproval?.name ? `Owner: ${safe(leave.gmApproval.name)}` : '',
    ].filter(Boolean);
    const line = who.length ? `Approved by  ${who.join('    ')}` : 'Verified - this leave is approved';
    const lines = doc.splitTextToSize(line, width);
    doc.text(lines, left, y);
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'normal');
    y += lines.length * 4 + 1;
  }

  // Accent rule
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.7);
  doc.line(left, y, left + 55, y);
  doc.setDrawColor(56, 189, 248);
  doc.setLineWidth(0.5);
  doc.line(left + 55, y, right, y);
  y += 7;

  const section = (title: string) => {
    if (y > 265) {
      doc.addPage();
      y = 16;
    }
    doc.setFillColor(...GREY);
    doc.rect(left, y - 4, width, 6.5, 'F');
    doc.setFillColor(...ORANGE);
    doc.rect(left, y - 4, 1.5, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(title, left + 3.5, y + 0.5);
    y += 8;
    doc.setFont('helvetica', 'normal');
  };

  const underline = (x1: number, x2: number, yy: number) => {
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.25);
    doc.line(x1, yy, x2, yy);
  };

  const fieldPair = (l1: string, v1: string, l2: string, v2: string) => {
    doc.setTextColor(...MUTED);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(l1, left + 1, y);
    doc.text(l2, mid, y);
    y += 4.2;
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(val(v1), left + 1, y);
    doc.text(val(v2), mid, y);
    underline(left + 1, mid - 6, y + 1.4);
    underline(mid, right - 1, y + 1.4);
    y += 6.5;
    doc.setFont('helvetica', 'normal');
  };

  const fieldFull = (label: string, value: string, blankLines = 1) => {
    doc.setTextColor(...MUTED);
    doc.setFontSize(7.5);
    doc.text(label, left + 1, y);
    y += 4;
    doc.setTextColor(...INK);
    doc.setFontSize(9.5);
    const text = val(value);
    if (text) {
      const lines = doc.splitTextToSize(text, width - 4);
      doc.text(lines, left + 1, y);
      y += Math.max(blankLines * 5, lines.length * 4.2);
    } else {
      for (let i = 0; i < blankLines; i++) {
        underline(left + 1, right - 1, y + 1);
        y += 5;
      }
    }
    y += 1.5;
  };

  // 1. Employee
  section('1. Employee information');
  fieldPair('Employee name', emp.name, 'Employee code', emp.code);
  fieldPair('Job title', emp.title || '', 'Company', emp.work || emp.spons || '');
  fieldPair('Nationality', emp.nat || '', 'Date of joining', dmy(emp.hire));
  fieldPair('Mobile', emp.mob_p || emp.mob_c || '', 'Email', emp.mail_c || emp.mail_p || '');
  y += 1;

  // 2. Leave details
  section('2. Leave details');
  doc.setTextColor(...MUTED);
  doc.setFontSize(7.5);
  doc.text('Type of leave', left + 1, y);
  y += 5;

  const drawTypeRow = (items: typeof TYPE_LABELS, gap: number) => {
    let x = left + 1;
    doc.setFontSize(8.5);
    for (const t of items) {
      const on = leave.type === t.full || leave.type === t.short;
      doc.setDrawColor(...INK);
      doc.setLineWidth(0.35);
      doc.setFillColor(255, 255, 255);
      doc.rect(x, y - 3, 3.2, 3.2, 'S');
      if (on) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...INK);
        doc.text('X', x + 0.65, y - 0.35);
        doc.setFont('helvetica', 'normal');
      }
      doc.setTextColor(...INK);
      doc.text(t.short, x + 4.2, y);
      x += gap;
    }
  };
  drawTypeRow(TYPE_LABELS.slice(0, 4), 45);
  y += 6;
  drawTypeRow(TYPE_LABELS.slice(4, 8), 45);
  y += 6;
  drawTypeRow(TYPE_LABELS.slice(8), 45);
  y += 8;

  const countLabel =
    mode === 'Calendar days'
      ? 'calendar days'
      : mode.includes('Sun')
        ? 'working days (Sun-Thu)'
        : mode.includes('Mon')
          ? 'working days (Mon-Fri)'
          : 'working days';

  fieldPair('First day of leave', dmy(leave.start), 'Last day of leave', dmy(leave.end));
  fieldPair(`Total (${countLabel})`, String(leave.days ?? ''), 'Return to work on', dmy(ret));
  fieldFull('Reason for leave', leave.reason || '', 2);
  fieldPair(
    'Destination / address during leave',
    leave.dest || '',
    'Contact number during leave',
    leave.contact || emp.mob_p || emp.mob_c || '',
  );
  y += 1;

  // 3. Balance
  section(`3. Annual leave balance (${balance.year})`);
  const isAnnual = leave.type === 'Annual Leave' || leave.type === 'Annual';
  if (isAnnual) {
    const cells: [string, string][] = [
      ['Annual entitlement', String(balance.ent)],
      ['Carried over', String(balance.carry)],
      ['Taken before this request', String(balance.takenBefore)],
      ['This request', String(balance.thisReq)],
      ['Balance after this leave', String(balance.after)],
    ];
    const cellW = width / cells.length;
    const boxH = 15;
    doc.setFillColor(250, 250, 250);
    doc.rect(left, y - 2.5, width, boxH, 'F');
    doc.setDrawColor(200);
    doc.setLineWidth(0.3);
    doc.rect(left, y - 2.5, width, boxH);
    cells.forEach(([lab, num], i) => {
      const x = left + i * cellW;
      if (i > 0) doc.line(x, y - 2.5, x, y - 2.5 + boxH);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...MUTED);
      const labLines = doc.splitTextToSize(lab, cellW - 3);
      doc.text(labLines, x + 1.5, y + 0.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...INK);
      doc.text(num, x + cellW / 2, y + 10, { align: 'center' });
    });
    y += boxH + 4;
  } else {
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    const note = `${safe(String(leave.type))} is not deducted from the annual leave balance. Current annual balance: ${
      balance.ent + balance.carry - balance.takenBefore
    } days.`;
    const lines = doc.splitTextToSize(note, width - 4);
    doc.text(lines, left + 1, y);
    y += lines.length * 4 + 4;
  }

  // 4. Handover
  section('4. Work handover');
  const cover = coverName || leave.coverName || '';
  const coverCodes = (leave.coverCodes?.length ? leave.coverCodes : leave.cover ? [leave.cover] : []).join(', ');
  const coverLabel = coverCodes.includes(',') || cover.includes(',') ? 'Covering employees' : 'Covering employee';
  fieldPair(coverLabel, cover, 'Code', coverCodes);
  doc.setTextColor(...MUTED);
  doc.setFontSize(7.5);
  doc.text(coverLabel === 'Covering employees' ? 'Signatures of covering employees' : 'Signature of covering employee', left + 1, y);
  y += 4;
  underline(left + 1, 95, y + 1);
  y += 7;
  fieldFull('Handover notes (pending tasks, files, contacts)', leave.handover || '', 2);

  // 5. Declaration
  section('5. Employee declaration');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...INK);
  const decl = `I request the leave described above and confirm that the information given is correct. I have handed over my duties to the covering employees named above and will resume work on ${dmy(
    ret,
  )}. Any extension must be approved in writing before the leave ends; I understand that failing to resume work on the return date without approval may be treated as unauthorised absence under company policy and the UAE Labour Law.`;
  const declLines = doc.splitTextToSize(decl, width - 3);
  doc.text(declLines, left + 1, y);
  y += declLines.length * 3.5 + 7;
  doc.setFontSize(9);
  doc.text('Employee signature: ____________________________', left + 1, y);
  doc.text('Date: ______________', 128, y);
  y += 9;

  // 6. Approvals
  section('6. Approvals');
  const roles: { label: string; ap?: Leave['mgrApproval'] }[] = [
    { label: 'Direct manager', ap: leave.mgrApproval },
    { label: 'Human Resources', ap: leave.hrApproval },
    { label: 'CFO / Owner', ap: leave.gmApproval },
  ];
  const gap = 2;
  const boxW = (width - gap * 2) / 3;
  const boxH = 32;
  if (y + boxH > 280) {
    doc.addPage();
    y = 16;
  }
  roles.forEach((role, i) => {
    const x = left + i * (boxW + gap);
    const approved = role.ap?.decision === 'Approved' || (approvedForm && role.ap?.decision !== 'Rejected');
    const rejected = role.ap?.decision === 'Rejected';
    const signedName = role.ap?.name || '';
    const signedAt = role.ap?.at || (approved ? leave.decidedAt || leave.createdAt : '');
    doc.setDrawColor(175);
    doc.setLineWidth(0.35);
    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, boxW, boxH, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(role.label, x + 2, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.rect(x + 2, y + 7.5, 2.8, 2.8);
    if (approved) doc.text('X', x + 2.55, y + 9.8);
    doc.text('Approved', x + 6.2, y + 9.8);
    doc.rect(x + 28, y + 7.5, 2.8, 2.8);
    if (rejected) doc.text('X', x + 28.55, y + 9.8);
    doc.text('Rejected', x + 32.2, y + 9.8);
    doc.setTextColor(...MUTED);
    doc.setFontSize(6.5);
    doc.text('Name', x + 2, y + 15.5);
    doc.setTextColor(...INK);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text(safe(signedName), x + 2, y + 18.2);
    doc.setFont('helvetica', 'normal');
    underline(x + 2, x + boxW - 2, y + 19);
    doc.setTextColor(...MUTED);
    doc.setFontSize(6.5);
    doc.text('Date', x + 2, y + 23.5);
    doc.setTextColor(...INK);
    doc.setFontSize(7.5);
    doc.text(dmy(signedAt) || '', x + 2, y + 26.5);
    underline(x + 2, x + boxW - 2, y + 27.5);
  });
  y += boxH + 6;

  doc.setFontSize(6.5);
  doc.setTextColor(...MUTED);
  doc.text(
    approvedForm
      ? `${leave.ref}  ·  APPROVED  ·  Generated ${dmy(todayISO())}  ·  This is the approved leave form. HR keeps the original in the employee file.`
      : `${leave.ref}  ·  Generated ${dmy(todayISO())}  ·  Valid only when signed by the employee and approved by all parties above. HR keeps the original in the employee file.`,
    left,
    Math.min(y, 288),
    { maxWidth: width },
  );

  const safeName = (emp.name || 'Employee').replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_');
  doc.save(`${approvedForm ? 'Leave_Approval' : 'Leave_Request'}_${leave.ref}_${safeName || 'Employee'}.pdf`);
}
