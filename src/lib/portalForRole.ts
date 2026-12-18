/** Where a non-customer account belongs. The storefront is for customers only. */
export const STAFF_PORTALS: Record<string, { path: string; label: string; account: string }> = {
  restaurant: { path: '/merchant', label: 'لوحة المتجر', account: 'متجر' },
  courier: { path: '/courier', label: 'بوابة المندوب', account: 'مندوب' },
  admin: { path: '/admin', label: 'لوحة الإدارة', account: 'إدارة' },
};

export function portalForRole(role: unknown) {
  return typeof role === 'string' ? STAFF_PORTALS[role] ?? null : null;
}
