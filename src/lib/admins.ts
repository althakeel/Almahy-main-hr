/** Hard-coded Owners — always promoted on sign-in. */
export const SUPER_ADMIN_EMAILS = [
  'althakeel.com@gmail.com',
  'office9.almahy@gmail.com',
] as const;

/** Primary Owner (Firebase account / project owner). */
export const SUPER_ADMIN_EMAIL = SUPER_ADMIN_EMAILS[0];

export function isSuperAdminEmail(email?: string | null): boolean {
  const n = (email || '').trim().toLowerCase();
  return SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === n);
}
