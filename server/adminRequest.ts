import { attachAuditContext } from "./audit.ts";
import { supabaseIdentity, type SupabaseIdentity } from './supabaseIdentity.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';

export class AdminError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type AdminActor = SupabaseIdentity['actor'];
export async function requireAdmin(req: any): Promise<{ actor: AdminActor }> {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new AdminError(401, 'يرجى تسجيل الدخول.');
  let identity;
  try {
    identity = await supabaseIdentity(token);
  } catch {
    throw new AdminError(503, 'تعذر التحقق من صلاحية الإدارة حاليًا.');
  }
  if (!identity) throw new AdminError(401, 'جلسة الدخول غير صالحة. سجل الدخول من جديد.');
  if (identity.actor.role !== 'admin') throw new AdminError(403, 'لا تملك صلاحية الإدارة.');
  attachAuditContext(req, identity.actor);
  return { actor: identity.actor };
}

export async function requireAdminOrStoreManager(req: any): Promise<{ actor: AdminActor; isAdmin: boolean; managedStoreIds: string[] }> {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new AdminError(401, 'يرجى تسجيل الدخول.');
  let identity;
  try {
    identity = await supabaseIdentity(token);
  } catch {
    throw new AdminError(503, 'تعذر التحقق من صلاحية الإدارة حاليًا.');
  }
  if (!identity) throw new AdminError(401, 'جلسة الدخول غير صالحة. سجل الدخول من جديد.');
  if (identity.actor.role === 'admin') {
    attachAuditContext(req, identity.actor);
    return { actor: identity.actor, isAdmin: true, managedStoreIds: [] };
  }
  if (identity.actor.role === 'restaurant') {
    const profileDuty = String(identity.profile?.staff_duty || identity.profile?.staffDuty || '').trim().toLowerCase();
    const isDowngraded = ['cashier', 'accountant', 'preparer', 'kitchen'].includes(profileDuty);
    if (!isDowngraded) {
      const restaurantAssignments = identity.roleAssignments.filter(a => a.role === 'restaurant');
      const assignedManaged = Array.from(
        new Set(
          restaurantAssignments
            .filter(a => a.duty === 'manager' && a.storeId)
            .map(a => String(a.storeId).trim())
            .filter(Boolean),
        ),
      );
      const managedStoreIds =
        assignedManaged.length > 0
          ? assignedManaged
          : (restaurantAssignments.length === 0 && identity.actor.store_id ? [identity.actor.store_id] : []);
      if (managedStoreIds.length > 0) {
        attachAuditContext(req, identity.actor);
        return { actor: identity.actor, isAdmin: false, managedStoreIds };
      }
    }
  }
  throw new AdminError(403, 'لا تملك صلاحية إدارة الحسابات.');
}

/** Admins handle every catalog image. A store manager may only upload the
 * images of the store they manage and of its products. */
export async function requireCatalogImageActor(req: any, input: any): Promise<{ actor: AdminActor }> {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new AdminError(401, 'يرجى تسجيل الدخول.');
  let identity;
  try {
    identity = await supabaseIdentity(token);
  } catch {
    throw new AdminError(503, 'تعذر التحقق من الصلاحية حاليًا.');
  }
  if (!identity) throw new AdminError(401, 'جلسة الدخول غير صالحة. سجل الدخول من جديد.');
  const managed = identity.roleAssignments
    .filter(assignment => assignment.role === 'restaurant' && assignment.duty === 'manager' && assignment.storeId)
    .map(assignment => assignment.storeId as string);
  let allowed = identity.actor.role === 'admin';
  if (!allowed && managed.length && input?.action === 'upload' && typeof input?.id === 'string') {
    if (input.collection === 'stores') allowed = managed.includes(input.id);
    if (input.collection === 'products' && /^[\w-]{1,128}$/.test(input.id)) {
      const { data, error } = await supabaseAdminClient()
        .from('products').select('store_id').eq('id', input.id).maybeSingle();
      if (error) throw new AdminError(503, 'تعذر التحقق من المنتج حاليًا.');
      allowed = Boolean(data && managed.includes(String(data.store_id)));
    }
  }
  if (!allowed) {
    throw new AdminError(403, 'رفع الصور متاح للإدارة، ولمدير المتجر لصور متجره ومنتجاته فقط.');
  }
  attachAuditContext(req, identity.actor);
  return { actor: identity.actor };
}

export function adminError(res: any, error: any) {
  const code = String(error?.code || '');
  if (code === 'FIREBASE_ADMIN_NOT_CONFIGURED' || code.includes('invalid-credential')) {
    return res.status(503).json({ error: 'خدمة البيانات الإدارية غير متاحة حاليًا.' });
  }
  if (error instanceof AdminError) return res.status(error.status).json({ error: error.message, ...((error as any).fields ? { fields: (error as any).fields } : {}) });
  if (code.includes('email-already-exists')) return res.status(409).json({ error: 'البريد مستخدم في حساب آخر.' });
  if (code.includes('user-not-found')) return res.status(404).json({ error: 'الحساب غير موجود.' });
  if (code === '9' || code.includes('failed-precondition')) return res.status(503).json({ error: 'قاعدة البيانات غير جاهزة لهذه العملية.' });
  if (code.includes('invalid-')) return res.status(400).json({ error: 'راجع بيانات الحساب.' });
  return res.status(500).json({ error: 'تعذر تنفيذ العملية حاليًا.' });
}

export function validId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[\w-]{1,200}$/.test(value)) throw new AdminError(400, 'المعرّف غير صالح.');
}
