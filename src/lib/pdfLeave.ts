import { jsPDF } from 'jspdf';
import type { Employee, Leave } from '../types';
import { returnToWorkDate } from './leave';
import type { CountMode } from '../types';

function safe(s?: string): string {
  if (!s) return '';
  // Replace characters that may not render in Helvetica
  return s.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');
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
  const company = emp.work || emp.spons || 'Group of Companies';
  let y = 14;

  doc.setDrawColor(255, 74, 28);
  doc.setLineWidth(1.2);
  doc.line(14, 10, 196, 10);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(safe(company), 14, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Human Resources Department', 14, y);
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('LEAVE REQUEST FORM', 14, y);
  y += 6;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Ref: ${leave.ref}`, 14, y);
  doc.text(`Date: ${leave.createdAt?.slice(0, 10) || leave.start}`, 140, y);
  y += 8;

  const section = (title: string) => {
    doc.setFillColor(235, 235, 235);
    doc.rect(14, y - 4, 182, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(title, 16, y);
    y += 8;
    doc.setFont('helvetica', 'normal');
  };

  section('1. Employee information');
  const lines1 = [
    `Name: ${safe(emp.name)}    Code: ${emp.code}`,
    `Job title: ${safe(emp.title)}    Company: ${safe(emp.work)}`,
    `Nationality: ${safe(emp.nat)}    Date of joining: ${emp.hire || ''}`,
    `Mobile: ${safe(emp.mob_c || emp.mob_p)}    Email: ${safe(emp.mail_c || emp.mail_p)}`,
  ];
  for (const L of lines1) {
    doc.text(L, 16, y);
    y += 5;
  }
  y += 2;

  section('2. Leave details');
  const types = [
    'Annual Leave',
    'Sick Leave',
    'Emergency Leave',
    'Unpaid Leave',
    'Maternity Leave',
    'Paternity Leave',
    'Hajj Leave',
    'Compassionate Leave',
    'Study Leave',
    'Other',
  ];
  doc.text(
    types.map((t) => `${leave.type === t ? '[X]' : '[ ]'} ${t}`).join('   '),
    16,
    y,
    { maxWidth: 178 },
  );
  y += 10;
  const ret = returnToWorkDate(leave.end, (leave.countMode as CountMode) || 'Calendar days');
  doc.text(
    `First day: ${leave.start}    Last day: ${leave.end}    Total: ${leave.days} (${leave.countMode})`,
    16,
    y,
  );
  y += 5;
  doc.text(`Return to work on: ${ret}`, 16, y);
  y += 5;
  doc.text(`Reason: ${safe(leave.reason)}`, 16, y, { maxWidth: 178 });
  y += 5;
  doc.text(`Destination: ${safe(leave.dest)}    Contact: ${safe(leave.contact)}`, 16, y);
  y += 8;

  section(`3. Annual leave balance (${balance.year})`);
  if (leave.type === 'Annual Leave') {
    doc.text(
      `Entitlement: ${balance.ent}   Carried: ${balance.carry}   Taken before: ${balance.takenBefore}   This request: ${balance.thisReq}   Balance after: ${balance.after}`,
      16,
      y,
      { maxWidth: 178 },
    );
  } else {
    doc.text(
      `${leave.type} is not deducted from the annual leave balance. Current annual balance: ${balance.ent + balance.carry - balance.takenBefore} days.`,
      16,
      y,
      { maxWidth: 178 },
    );
  }
  y += 10;

  section('4. Work handover');
  doc.text(`Covering employee: ${safe(coverName || leave.coverName || leave.cover)}`, 16, y);
  y += 5;
  doc.text('Signature of covering employee: ____________________', 16, y);
  y += 5;
  doc.text(`Handover notes: ${safe(leave.handover)}`, 16, y, { maxWidth: 178 });
  y += 10;

  section('5. Employee declaration');
  doc.text(
    safe(
      `I request the leave described above and confirm that the information given is correct. I have handed over my duties to the covering employee named above and will resume work on ${ret}. Any extension must be approved in writing before the leave ends; I understand that failing to resume work on the return date without approval may be treated as unauthorised absence under company policy and the UAE Labour Law.`,
    ),
    16,
    y,
    { maxWidth: 178 },
  );
  y += 16;
  doc.text('Employee signature: ____________________    Date: ________', 16, y);
  y += 10;

  section('6. Approvals');
  for (const role of ['Direct manager', 'Human Resources', 'General manager']) {
    doc.text(`${role}:  [ ] Approved  [ ] Rejected    Name: ________  Signature: ________  Date: ________`, 16, y);
    y += 6;
  }

  doc.setFontSize(7);
  doc.setTextColor(100);
  doc.text(
    `${leave.ref} · generated ${new Date().toISOString().slice(0, 10)} · Valid only when signed by the employee and approved by all parties above. HR keeps the original in the employee file.`,
    14,
    287,
    { maxWidth: 182 },
  );

  const fname = `Leave_Request_${leave.ref}_${(emp.name || 'Employee').replace(/\s+/g, '_')}.pdf`;
  doc.save(fname);
}
