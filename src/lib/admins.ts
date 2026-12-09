/** Hard-coded super admin (Owner). Always promoted on sign-in. */
export const SUPER_ADMIN_EMAIL = 'office9.almahy@gmail.com';

export function isSuperAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
}
