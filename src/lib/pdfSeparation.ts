import { jsPDF } from 'jspdf';
import { format, parseISO } from 'date-fns';
import type { Employee, Separation } from '../types';

const INK: [number, number, number] = [26, 36, 33];
const MUTED: [number, number, number] = [107, 116, 104];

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

export function downloadSeparationPdf(sep: Separation, emp: Employee) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const left = 14;
  const right = 196;
  const company = emp.work || emp.spons || 'Group of Companies';
  const title =
    sep.kind === 'Termination' ? 'EMPLOYMENT TERMINATION FORM' : 'RESIGNATION REQUEST FORM';
  let y = 14;

  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(safe(company).toUpperCase(), left, y);
  doc.setFontSize(13);
  doc.text(title, right, y, { align: 'right' });
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Human Resources Department', left, y);
  doc.text(`Ref ${safe(sep.ref)}  ·  ${dmy(sep.createdAt?.slice(0, 10) || sep.lastDay)}`, right, y, {
    align: 'right',
  });
  y += 10;

  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('1. Employee information', left, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const empLines = [
    `Name: ${safe(emp.name)}`,
    `Code: ${safe(emp.code)}`,
    `Title: ${safe(emp.title)}`,
    `Company: ${safe(emp.work || emp.spons)}`,
    `Nationality: ${safe(emp.nat)}`,
    `Joined: ${dmy(emp.hire)}`,
    `Mobile: ${safe(emp.mob_p || emp.mob_c)}`,
    `Email: ${safe(emp.mail_c || emp.mail_p)}`,
  ];
  for (const line of empLines) {
    doc.text(line, left, y);
    y += 5;
  }
  y += 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`2. ${sep.kind} details`, left, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Type: ${sep.kind}`, left, y);
  y += 5;
  doc.text(`Last working day: ${dmy(sep.lastDay)}`, left, y);
  y += 5;
  if (sep.noticeDays != null) {
    doc.text(`Notice period (days): ${sep.noticeDays}`, left, y);
    y += 5;
  }
  doc.text(`Reason: ${safe(sep.reason) || '-'}`, left, y);
  y += 5;
  doc.text(`Contact: ${safe(sep.contact) || '-'}`, left, y);
  y += 5;
  doc.text(`Handover to: ${safe(sep.coverName || sep.cover) || '-'}`, left, y);
  y += 5;
  doc.text(`Handover finished: ${safe(sep.handoverStatus) || '-'}`, left, y);
  y += 5;
  doc.text(`Responsible after exit: ${safe(sep.responsibleName || sep.responsible) || '-'}`, left, y);
  y += 5;
  const handover = safe(sep.handover) || '-';
  const wrapped = doc.splitTextToSize(`Handover notes: ${handover}`, right - left);
  doc.text(wrapped, left, y);
  y += wrapped.length * 5 + 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. Declaration', left, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const decl =
    sep.kind === 'Termination'
      ? 'This form records the termination of employment by the company. The last working day and reason above apply. Clearance and visa actions follow company policy and UAE Labour Law.'
      : 'I hereby resign from my position with the company. I confirm the last working day and handover details above are correct, and I will complete clearance as required under company policy and UAE Labour Law.';
  const declLines = doc.splitTextToSize(decl, right - left);
  doc.text(declLines, left, y);
  y += declLines.length * 4 + 8;

  doc.setFontSize(9);
  doc.text('Employee / authorised signature: ____________________', left, y);
  doc.text('Date: ____________', right, y, { align: 'right' });
  y += 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('4. Approvals', left, y);
  y += 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const boxes = [
    { label: 'Direct manager', a: sep.mgrApproval },
    { label: 'Human Resources', a: sep.hrApproval },
    { label: 'CFO / Owner', a: sep.gmApproval },
  ];
  const boxW = 58;
  boxes.forEach((b, i) => {
    const x = left + i * (boxW + 4);
    doc.setDrawColor(180);
    doc.rect(x, y, boxW, 28);
    doc.setFont('helvetica', 'bold');
    doc.text(b.label, x + 2, y + 5);
    doc.setFont('helvetica', 'normal');
    const d = b.a?.decision || '';
    doc.text(d === 'Approved' ? '[x] Approved  [ ] Rejected' : d === 'Rejected' ? '[ ] Approved  [x] Rejected' : '[ ] Approved  [ ] Rejected', x + 2, y + 12);
    doc.text(`Name: ${safe(b.a?.name) || '________'}`, x + 2, y + 18);
    doc.text(`Date: ${dmy(b.a?.at) || '________'}`, x + 2, y + 24);
  });
  y += 36;

  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  doc.text(
    `${safe(sep.ref)} · Status: ${sep.status} · Valid when signed and approved as required.`,
    left,
    y,
  );

  doc.save(`${sep.ref}.pdf`);
}
