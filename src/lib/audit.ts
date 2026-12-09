import { addDoc, collection } from 'firebase/firestore';
import { db } from './firebase';
import { nowISO } from './dates';
import type { AuditEntry } from '../types';

export async function writeAudit(
  entry: Omit<AuditEntry, 'at'> & { at?: string },
): Promise<void> {
  const payload: Record<string, unknown> = {
    by: entry.by,
    action: entry.action,
    path: entry.path,
    at: entry.at || nowISO(),
  };
  if (entry.name !== undefined) payload.name = entry.name;
  if (entry.changes !== undefined) payload.changes = entry.changes;
  if (entry.from !== undefined) payload.from = entry.from;
  await addDoc(collection(db, 'audit'), payload);
}

export function diffFields(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown>,
): { field: string; from: unknown; to: unknown }[] {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after)]);
  const changes: { field: string; from: unknown; to: unknown }[] = [];
  for (const k of keys) {
    if (k === 'updatedAt' || k === 'updatedBy') continue;
    const from = before?.[k];
    const to = after[k];
    if (JSON.stringify(from) !== JSON.stringify(to)) changes.push({ field: k, from: from ?? null, to: to ?? null });
  }
  return changes;
}
