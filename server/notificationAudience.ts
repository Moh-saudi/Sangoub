// Who belongs to each notification audience. One place, so the counts shown
// to the admin and the people who receive a message always agree.

export type AudienceProfile = { id: string; role?: string | null; store_id?: string | null };
export type AudienceAssignment = { user_id: string; role_id?: string | null; store_id?: string | null };
export type RoleAudience = 'clients' | 'couriers' | 'stores';

const COURIER_ROLES = ['courier', 'store_courier'];
const STORE_ROLES = ['store_owner', 'store_manager', 'kitchen_staff', 'store_accountant'];

/**
 * Splits accounts into customers, couriers and store staff. Accounts made by
 * the administration may also hold the default customer role: someone who works
 * as a courier or in a store is never counted as a customer.
 */
export function splitAudiences(profiles: AudienceProfile[], assignments: AudienceAssignment[]): Record<RoleAudience, Set<string>> {
  const couriers = new Set<string>();
  const stores = new Set<string>();
  const customers = new Set<string>();
  const staff = new Set<string>();
  for (const { id, role } of profiles) {
    if (!id) continue;
    if (COURIER_ROLES.includes(role || '')) couriers.add(id);
    else if (role === 'restaurant') stores.add(id);
    else if (role === 'employee') customers.add(id);
    else if (role === 'admin') staff.add(id);
  }
  for (const { user_id, role_id } of assignments) {
    if (!user_id) continue;
    if (COURIER_ROLES.includes(role_id || '')) couriers.add(user_id);
    else if (STORE_ROLES.includes(role_id || '')) stores.add(user_id);
    else if (role_id === 'customer') customers.add(user_id);
  }
  const clients = new Set([...customers].filter(id => !couriers.has(id) && !stores.has(id) && !staff.has(id)));
  return { clients, couriers, stores };
}

/**
 * Couriers to tell about a ready order: those of its stores, and Sangoub's own
 * couriers, who belong to no store. Another store's couriers are left out
 * unless [includeStoreCouriers] is enabled by the admin.
 */
export function readyOrderCouriers(
  storeIds: string[],
  couriers: AudienceProfile[],
  assignments: AudienceAssignment[],
  includeStoreCouriers = false,
): string[] {
  if (includeStoreCouriers) {
    return couriers.map(({ id }) => id).filter(Boolean);
  }
  const storesOf = new Map<string, Set<string>>(
    couriers.map(({ id, store_id }) => [id, new Set(store_id ? [store_id] : [])]),
  );
  for (const { user_id, role_id, store_id } of assignments)
    if (store_id && COURIER_ROLES.includes(role_id || '')) storesOf.get(user_id)?.add(store_id);
  return [...storesOf].filter(([, own]) => own.size === 0 || storeIds.some(id => own.has(id))).map(([id]) => id);
}

const latinDigits = (value: string) => value
  .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
  .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6f0));

/**
 * LIKE patterns for finding a person by name or phone. Letters people write in
 * different ways (أ/ا, ة/ه, ى/ي) match each other, and a phone matches with or
 * without the country code. Null when the text is too short to search.
 */
export function personSearch(input: unknown): { name: string | null; phone: string | null } | null {
  const text = latinDigits(typeof input === 'string' ? input : '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (/^[+\d\s()-]+$/.test(text)) {
    const digits = text.replace(/\D/g, '').replace(/^(00)?20(?=1)/, '').replace(/^0+/, '');
    return digits.length >= 3 ? { name: null, phone: `%${digits}%` } : null;
  }
  if (text.length < 2) return null;
  return { name: `%${text.replace(/[\\%_]/g, '\\$&').replace(/[اأإآةهىي]/g, '_')}%`, phone: null };
}
