import { courierApprovalError } from '../src/validation/accounts.ts';
import { AdminError, validId } from './adminRequest.ts';
import { attachAuditContext } from './audit.ts';
import { supabaseIdentity } from './supabaseIdentity.ts';
import type { SupabaseIdentity } from './supabaseIdentity.ts';
import { isTransferPayment } from './transferPayments.ts';

export const rolloutReady = () => process.env.OPERATIONS_V2_READY === 'true';
export const terminal = (status: string) => ['delivered', 'cancelled'].includes(status);

export type OperationBase = {
 actor: SupabaseIdentity['actor']; role: string; staff: Record<string, any> | null;
 profile: Record<string, any> | null; verified: boolean;
};
export async function operationIdentity(req: any): Promise<OperationBase> {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new AdminError(401, 'يرجى تسجيل الدخول.');
  let identity;
  try {
    identity = await supabaseIdentity(token);
  } catch {
    throw new AdminError(503, 'تعذر التحقق من الحساب حاليًا.');
  }
  if (!identity) throw new AdminError(401, 'جلسة الدخول غير صالحة. سجل الدخول من جديد.');
  const profile = identity.profile;
  const role = identity.actor.role;
  const restaurantAssignments = identity.roleAssignments.filter(item => item.role === 'restaurant');
  const assignment = identity.roleAssignments.find(item => item.role === role);
  const rawStoreIds = Array.isArray(identity.actor.store_ids) && identity.actor.store_ids.length > 0
    ? identity.actor.store_ids
    : (identity.actor.store_id || assignment?.storeId ? [String(identity.actor.store_id || assignment?.storeId)] : []);
  const storeIds = Array.from(new Set(rawStoreIds.map(s => String(s || '').trim()).filter(Boolean)));
  const storeId = storeIds[0];
  if (role === 'restaurant' && !storeId) throw new AdminError(403, 'حساب المتجر غير مرتبط بفرع بعد.');
  attachAuditContext(req, identity.actor);
  let duty: string | undefined = assignment?.duty;
  if (role === 'restaurant') {
    const profileDuty = String(profile?.staff_duty || profile?.staffDuty || '').trim().toLowerCase();
    if (restaurantAssignments.some(item => item.duty === 'manager')) {
      duty = ['cashier', 'accountant', 'preparer'].includes(profileDuty) ? profileDuty : 'manager';
    } else if (restaurantAssignments.some(item => item.duty === 'cashier')) {
      duty = 'cashier';
    } else if (restaurantAssignments.some(item => item.duty === 'accountant')) {
      duty = 'accountant';
    } else if (restaurantAssignments.some(item => item.duty === 'kitchen' || item.duty === 'preparer')) {
      duty = profileDuty === 'cashier' ? 'cashier' : 'preparer';
    } else {
      duty = ['manager', 'cashier', 'accountant', 'preparer'].includes(profileDuty) ? profileDuty : 'manager';
    }
  }
  const staff = profile ? {
    role,
    storeId,
    storeIds,
    duty,
    courierStatus: profile.courier_status,
    vehicleType: profile.vehicle_type,
    vehiclePlate: profile.vehicle_plate,
  } : null;
  return {
    actor: identity.actor,
    role,
    staff,
    profile,
    verified: Boolean(identity.actor.email_verified || identity.actor.phone_number),
  };
}

export function resolveAuthorizedStoreId(context: OperationIdentity, requestedStoreId?: unknown): string {
  const requested = typeof requestedStoreId === 'string' && requestedStoreId.trim() ? requestedStoreId.trim() : '';
  if (context.role === 'admin') {
    const target = requested || (typeof context.staff?.storeId === 'string' ? context.staff.storeId : '');
    if (!target) throw new AdminError(403, 'حدد المتجر المطلوب.');
    return target;
  }
  if (context.role === 'restaurant') {
    const allowed: string[] = Array.isArray(context.staff?.storeIds) && context.staff.storeIds.length > 0
      ? context.staff.storeIds
      : (context.staff?.storeId ? [context.staff.storeId] : []);
    if (allowed.length === 0) throw new AdminError(403, 'حساب المتجر غير مرتبط بفرع بعد.');
    if (requested) {
      if (!allowed.includes(requested)) throw new AdminError(403, 'المتجر غير مرتبط بحسابك.');
      return requested;
    }
    return allowed[0];
  }
  throw new AdminError(403, 'المتجر غير مرتبط بحسابك.');
}
export type OperationIdentity = OperationBase;
export function requireOperationalAccess(context: OperationIdentity) {
 if (!context.verified) throw new AdminError(403, 'أكد بريدك الإلكتروني أو هاتفك أولًا ثم سجل الدخول.');
 if(context.role==='courier'){const error=courierApprovalError(context.staff,context.profile);if(error)throw new AdminError(403,error);}
 // Courier accounts are made by the administration with an email and a
 // password; a Google or Apple sign-in to the same address stays a customer.
 if (context.role === 'courier' && context.actor.auth_method && context.actor.auth_method !== 'password')
  throw new AdminError(403, 'حساب المندوب يدخل بالبريد وكلمة السر التي أنشأتها الإدارة فقط.');
 if (!['admin', 'restaurant', 'courier'].includes(context.role)) throw new AdminError(403, 'الحساب غير مخصص للتحضير أو التوصيل.');
}
export function canPrepareOrder(order: any) {
 return order.paymentMethod === 'cash' ||
  (isTransferPayment(order.paymentMethod) && ['pending', 'failed'].includes(order.paymentStatus)) ||
  (order.paymentStatus === 'paid' && Boolean(order.paymentConfirmedAt));
}
export function orderId(input: unknown): asserts input is string { validId(input); }
