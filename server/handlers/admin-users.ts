import { requireAdmin, AdminError, adminError } from '../adminRequest.ts';
import { mobileCors } from '../mobileCors.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { validateAccount } from '../../src/validation/accounts.ts';

const roleDefinitions: Record<string, { role: string; duty?: string }> = {
  'super admin': { role: 'admin' },
  'مدير النظام': { role: 'admin' },
  'مدير المنظومة': { role: 'admin' },
  'store owner': { role: 'restaurant', duty: 'manager' },
  'مالك المتجر': { role: 'restaurant', duty: 'manager' },
  'store manager': { role: 'restaurant', duty: 'manager' },
  'مدير المتجر': { role: 'restaurant', duty: 'manager' },
  'store accountant': { role: 'restaurant', duty: 'accountant' },
  'محاسب المتجر': { role: 'restaurant', duty: 'accountant' },
  'kitchen & prep staff': { role: 'restaurant', duty: 'kitchen' },
  'طاقم المطبخ والتحضير': { role: 'restaurant', duty: 'kitchen' },
  'fleet courier': { role: 'courier' },
  'store in-house courier': { role: 'courier' },
  courier: { role: 'courier' },
  store_courier: { role: 'courier' },
  'مندوب توصيل': { role: 'courier' },
  'مندوب أسطول': { role: 'courier' },
  'مندوب سنجوب': { role: 'courier' },
  'مندوب متجر': { role: 'courier' },
  customer: { role: 'employee' },
};

function normalizeProfileRole(value: unknown): 'admin' | 'restaurant' | 'courier' | undefined {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (['admin', 'super_admin', 'super admin'].includes(normalized)) return 'admin';
  if (['restaurant', 'merchant', 'store_owner', 'store_manager', 'store_accountant', 'kitchen'].includes(normalized)) {
    return 'restaurant';
  }
  if (['courier', 'store_courier', 'driver', 'delivery'].includes(normalized)) return 'courier';
  return undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function authAdminError(error: any, fallback: string): AdminError {
  console.error('[admin-users] auth error:', error);
  const message = String(error?.message || '').toLowerCase();
  if (message.includes('already been registered') || message.includes('already exists') || error?.code === 'email_exists') {
    return new AdminError(409, 'البريد الإلكتروني مستخدم بالفعل في حساب آخر.');
  }
  const status = typeof error?.status === 'number' ? error.status : 0;
  if (status >= 400 && status < 500) {
    return new AdminError(status, String(error?.message || fallback));
  }
  return new AdminError(503, fallback);
}

function isMissingColumnError(error: any, column: string): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return code === 'PGRST204' || code === '42703' || msg.includes(column.toLowerCase());
}

function accountRole(value: unknown): string | undefined {
  return typeof value === 'string' && ['admin', 'restaurant', 'courier', 'employee'].includes(value)
    ? value
    : undefined;
}

function normalizeAdminDuty(value: unknown): 'super_admin' | 'call_center' | 'accountant' {
  const clean = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (clean === 'call_center' || clean === 'كول سنتر') return 'call_center';
  if (clean === 'accountant' || clean === 'محاسب') return 'accountant';
  return 'super_admin';
}

function matchesRequestedRole(name: string, role: string, duty: string, storeId = ''): boolean {
  const normalized = name.trim().toLowerCase();
  if (role === 'admin') return normalized === 'super admin';
  if (role === 'courier') {
    return storeId ? normalized === 'store in-house courier' : normalized === 'fleet courier';
  }
  if (role === 'employee') return normalized === 'customer';
  if (role !== 'restaurant') return false;
  if (duty === 'accountant') return normalized === 'store accountant';
  if (duty === 'kitchen' || duty === 'preparer') return normalized === 'kitchen & prep staff';
  return normalized === 'store owner' || normalized === 'store manager';
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (mobileCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { actor } = await requireAdmin(req);
    const input = req.body || {};
    const client = supabaseAdminClient();

    if (input.action === 'set-password') {
      if (typeof input.uid !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.uid)) {
        throw new AdminError(400, 'معرّف الحساب غير صالح.');
      }
      const password = typeof input.password === 'string' ? input.password : '';
      if (password.length < 6 || password.length > 128) {
        throw new AdminError(400, 'كلمة المرور يجب أن تكون بين 6 و128 حرفًا.');
      }
      const { error } = await client.auth.admin.updateUserById(input.uid, {
        password,
        email_confirm: true,
      });
      if (error) throw authAdminError(error, 'تعذر تحديث كلمة مرور الحساب.');
      return res.status(200).json({ ok: true, uid: input.uid });
    }

    if (input.action === 'create' || input.action === 'update') {
      const isCreate = input.action === 'create';
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      const fullName = typeof input.fullName === 'string' ? input.fullName.trim().slice(0, 120) : '';
      const role = accountRole(input.role);
      const duty = typeof input.duty === 'string' ? input.duty : 'manager';
      const storeId = typeof input.storeId === 'string' ? input.storeId.trim() : '';
      const rawPassword = typeof input.password === 'string' ? input.password : '';
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new AdminError(400, 'البريد الإلكتروني غير صالح.');
      if (!fullName) throw new AdminError(400, 'اسم المستخدم مطلوب.');
      if (!role) throw new AdminError(400, 'الدور المحدد غير صالح.');
      if (rawPassword.length > 0 && (rawPassword.length < 6 || rawPassword.length > 128)) {
        throw new AdminError(400, 'كلمة المرور يجب أن تكون بين 6 و128 حرفًا.');
      }
      const validation = validateAccount({ ...input, email, fullName }, role);
      if (Object.keys(validation.errors).length) {
        const first = Object.values(validation.errors)[0];
        throw Object.assign(new AdminError(400, first), { fields: validation.errors });
      }
      if (role === 'admin' && actor.uid !== input.uid && input.allowAdmin !== true) {
        throw new AdminError(403, 'لا يمكن إنشاء مدير آخر من هذا النموذج.');
      }
      const safeStoreId = (role === 'restaurant' || role === 'courier') && UUID_RE.test(storeId) ? storeId : null;
      if (role === 'restaurant' && !safeStoreId) throw new AdminError(400, 'حدد المتجر المرتبط بالحساب.');
      if (!isCreate && (typeof input.uid !== 'string' || !UUID_RE.test(input.uid) || input.uid === actor.uid && role !== 'admin')) throw new AdminError(400, 'معرّف الحساب غير صالح.');

      const { data: roleRows, error: roleError } = await client.from('roles').select('id,name_en,name_ar');
      if (roleError) {
        console.error('[admin-users] roles query failed:', roleError);
        throw new AdminError(503, `تعذر قراءة الأدوار (${roleError.code || 'ROLE_ERR'}).`);
      }
      const roleRow =
        (roleRows || []).find((row: any) =>
          matchesRequestedRole(String(row.name_en || row.name_ar || ''), role, duty, safeStoreId || '')
        ) ||
        (role === 'courier' && safeStoreId
          ? (roleRows || []).find((row: any) =>
              matchesRequestedRole(String(row.name_en || row.name_ar || ''), role, duty, '')
            )
          : undefined);
      if (!roleRow) throw new AdminError(400, 'الدور غير مهيأ في جدول roles.');

      const rawVehicleType = typeof input.vehicleType === 'string' ? input.vehicleType.trim().toLowerCase() : '';
      const safeVehicleType = role === 'courier' && ['motorcycle', 'bicycle', 'car', 'auto'].includes(rawVehicleType)
        ? rawVehicleType
        : null;
      const rawCourierStatus = String(validation.data.courierStatus || '').trim();
      const safeCourierStatus = role === 'courier'
        ? (['active', 'pending', 'suspended'].includes(rawCourierStatus) ? rawCourierStatus : 'active')
        : null;

      const safeAdminDuty = role === 'admin' ? normalizeAdminDuty(input.adminDuty || input.duty) : null;
      const profile: Record<string, any> = {
        full_name: fullName,
        email,
        role,
        store_id: safeStoreId,
        phone: validation.data.phone,
        avatar_url: typeof input.avatarUrl === 'string' ? input.avatarUrl.slice(0, 2000) : null,
        ministry: typeof input.ministry === 'string' ? input.ministry.trim().slice(0, 120) : null,
        floor_number: typeof input.floorNumber === 'string' ? input.floorNumber.trim().slice(0, 30) : null,
        room_number: typeof input.roomNumber === 'string' ? input.roomNumber.trim().slice(0, 30) : null,
        vehicle_type: safeVehicleType,
        vehicle_make: role === 'courier' && typeof input.vehicleMake === 'string' ? input.vehicleMake.slice(0, 80) : null,
        vehicle_model: role === 'courier' && typeof input.vehicleModel === 'string' ? input.vehicleModel.slice(0, 80) : null,
        vehicle_plate: role === 'courier' && typeof input.vehiclePlate === 'string' ? input.vehiclePlate.slice(0, 40) : null,
        has_thermal_box: role === 'courier' && input.hasThermalBox === true,
        has_thermal_backpack: role === 'courier' && input.hasThermalBackpack === true,
        courier_status: safeCourierStatus,
        ...(safeAdminDuty ? { staff_duty: safeAdminDuty } : {}),
        updated_at: new Date().toISOString(),
      };

      const metadataPayload = {
        full_name: fullName,
        ...(safeAdminDuty ? { staff_duty: safeAdminDuty } : {}),
      };

      let uid = input.uid as string | undefined;
      if (isCreate) {
        if (rawPassword.length >= 6) {
          const { data, error } = await client.auth.admin.createUser({
            email,
            password: rawPassword,
            email_confirm: true,
            user_metadata: metadataPayload,
          });
          if (error) throw authAdminError(error, 'تعذر إنشاء الحساب.');
          if (!data.user) throw new AdminError(503, 'تعذر إنشاء الحساب.');
          uid = data.user.id;
        } else {
          const { data, error } = await client.auth.admin.inviteUserByEmail(email, { data: metadataPayload });
          if (error) throw authAdminError(error, 'تعذر إرسال دعوة إنشاء الحساب.');
          if (!data.user) throw new AdminError(503, 'تعذر إنشاء الحساب.');
          uid = data.user.id;
        }
      } else {
        const { error } = await client.auth.admin.updateUserById(uid!, {
          email,
          email_confirm: true,
          user_metadata: metadataPayload,
          ...(rawPassword.length >= 6 ? { password: rawPassword } : {}),
        });
        if (error) throw authAdminError(error, 'تعذر تحديث بيانات الدخول.');
      }
      profile.id = uid;
      let { error: profileError } = await client.from('profiles').upsert(profile, { onConflict: 'id' });
      if (profileError && isMissingColumnError(profileError, 'staff_duty')) {
        const { staff_duty: _omitted, ...fallbackProfile } = profile;
        ({ error: profileError } = await client.from('profiles').upsert(fallbackProfile, { onConflict: 'id' }));
      }
      if (profileError) {
        console.error('[admin-users] profile upsert failed:', profileError);
        if (isCreate && uid) await client.auth.admin.deleteUser(uid).catch(() => undefined);
        throw new AdminError(503, `تعذر حفظ ملف الحساب (${profileError.code || 'PROFILE_ERR'}).`);
      }
      if (role === 'courier') {
        const drugTestStatus = ['passed', 'failed', 'pending'].includes(String(validation.data.drugTestStatus || ''))
          ? validation.data.drugTestStatus
          : 'pending';
        const criminalRecordStatus = ['passed', 'failed', 'pending'].includes(String(validation.data.criminalRecordStatus || ''))
          ? validation.data.criminalRecordStatus
          : 'pending';
        const courierVerification = {
          user_id: uid,
          national_id: String(validation.data.nationalId || '').trim(),
          emergency_phone: String(validation.data.emergencyPhone || '').trim(),
          current_address: String(validation.data.currentAddress || '').trim(),
          id_card_address: String(validation.data.idCardAddress || '').trim(),
          driving_license_number: validation.data.drivingLicenseNumber || null,
          license_issue_date: validation.data.licenseIssueDate || null,
          license_expiry_date: validation.data.licenseExpiryDate || null,
          vehicle_year: validation.data.vehicleYear || null,
          drug_test_status: drugTestStatus,
          drug_test_date: validation.data.drugTestDate || null,
          criminal_record_status: criminalRecordStatus,
          criminal_record_date: validation.data.criminalRecordDate || null,
          updated_at: new Date().toISOString(),
        };
        const hasVerificationInput = Boolean(
          courierVerification.national_id ||
            courierVerification.emergency_phone ||
            courierVerification.driving_license_number ||
            courierVerification.license_issue_date ||
            courierVerification.license_expiry_date,
        );
        const { error } = await client.from('courier_verification').upsert(courierVerification, { onConflict: 'user_id' });
        if (error && error.code !== 'PGRST205') {
          console.error('[admin-users] courier_verification upsert failed:', error);
          if (hasVerificationInput) {
            throw new AdminError(503, `تعذر حفظ ملف التحقق الخاص بالمندوب (${error.code || 'VERIFY_ERR'}).`);
          }
        }
      } else if (!isCreate) {
        const { error } = await client.from('courier_verification').delete().eq('user_id', uid!);
        if (error && error.code !== 'PGRST205') {
          console.warn('[admin-users] courier_verification delete notice:', error);
        }
      }

      const updateUserRoleRow = async (rowId: string, fields: { role_id?: number; store_id: string | null }) => {
        let result = await client.from('user_roles').update({ ...fields, assigned_by: actor.uid }).eq('id', rowId);
        if (result.error && isMissingColumnError(result.error, 'assigned_by')) {
          result = await client.from('user_roles').update(fields).eq('id', rowId);
        }
        return result;
      };

      const insertUserRoleRow = async () => {
        let result = await client
          .from('user_roles')
          .insert({ user_id: uid, role_id: roleRow.id, store_id: safeStoreId, assigned_by: actor.uid })
          .select('id')
          .single();
        if (result.error && isMissingColumnError(result.error, 'assigned_by')) {
          result = await client
            .from('user_roles')
            .insert({ user_id: uid, role_id: roleRow.id, store_id: safeStoreId })
            .select('id')
            .single();
        }
        return result;
      };

      const { data: oldAssignments, error: oldAssignmentError } = await client.from('user_roles').select('id,role_id').eq('user_id', uid!);
      if (oldAssignmentError) {
        console.error('[admin-users] user_roles read failed:', oldAssignmentError);
        throw new AdminError(503, `تعذر قراءة صلاحيات الحساب الحالية (${oldAssignmentError.code || 'ROLE_READ'}).`);
      }
      const sameRole = (oldAssignments || []).find((item: any) => item.role_id === roleRow.id);
      if (sameRole) {
        const { error } = await updateUserRoleRow(sameRole.id, { store_id: safeStoreId });
        if (error) {
          console.error('[admin-users] user_roles update failed:', error);
          throw new AdminError(503, `تعذر تحديث ارتباط الدور بالمتجر (${error.code || 'ROLE_UPD'}).`);
        }
        const obsoleteIds = (oldAssignments || []).map((item: any) => item.id).filter((id: string) => id && id !== sameRole.id);
        if (obsoleteIds.length) {
          const { error: cleanupError } = await client.from('user_roles').delete().in('id', obsoleteIds);
          if (cleanupError) {
            console.error('[admin-users] user_roles cleanup failed:', cleanupError);
            throw new AdminError(503, 'تم تحديث الدور مع تعذر حذف التعيينات القديمة؛ راجع صلاحيات الحساب.');
          }
        }
      } else {
        const { data: inserted, error: assignmentError } = await insertUserRoleRow();
        if (assignmentError) {
          if (assignmentError.code === '23505' && (oldAssignments || []).length > 0) {
            const firstId = oldAssignments![0].id;
            const { error: fallbackUpdateErr } = await updateUserRoleRow(firstId, { role_id: roleRow.id, store_id: safeStoreId });
            if (fallbackUpdateErr) {
              console.error('[admin-users] user_roles fallback update failed:', fallbackUpdateErr);
              throw new AdminError(503, `تعذر تحديث صلاحيات الحساب (${fallbackUpdateErr.code || 'ROLE_UNIQ'}).`);
            }
            const restIds = (oldAssignments || []).slice(1).map((item: any) => item.id).filter(Boolean);
            if (restIds.length) {
              await client.from('user_roles').delete().in('id', restIds).then(() => undefined, () => undefined);
            }
          } else {
            console.error('[admin-users] user_roles insert failed:', assignmentError);
            if (isCreate && uid) await client.auth.admin.deleteUser(uid).catch(() => undefined);
            throw new AdminError(503, `تعذر ربط الدور بالحساب (${assignmentError.code || 'ROLE_INS'}).`);
          }
        } else {
          const oldIds = (oldAssignments || []).map((item: any) => item.id).filter(Boolean);
          if (oldIds.length) {
            const { error } = await client.from('user_roles').delete().in('id', oldIds);
            if (error) {
              console.error('[admin-users] user_roles replace delete failed:', error);
              await client.from('user_roles').delete().eq('id', inserted.id);
              if (isCreate && uid) await client.auth.admin.deleteUser(uid).catch(() => undefined);
              throw new AdminError(503, 'لم تكتمل عملية استبدال صلاحيات الحساب؛ أُبقيت الصلاحيات السابقة.');
            }
          }
        }
      }
      return res.status(200).json({ ok: true, uid });
    }

    if (['disable', 'enable'].includes(input.action)) {
      if (typeof input.uid !== 'string' || !UUID_RE.test(input.uid) || input.uid === actor.uid) throw new AdminError(400, 'لا يمكن إيقاف حساب المدير الحالي.');
      const { error } = await client.auth.admin.updateUserById(input.uid, {
        ban_duration: input.action === 'disable' ? '876000h' : 'none',
      });
      if (error) throw authAdminError(error, 'تعذر تغيير حالة الحساب.');
      // Keep a courier's approval status in step with the account switch.
      const { error: statusError } = await client
        .from('profiles')
        .update({ courier_status: input.action === 'disable' ? 'suspended' : 'active' })
        .eq('id', input.uid)
        .eq('role', 'courier');
      if (statusError) console.warn('[admin-users] courier status sync failed:', statusError.message);
      return res.status(200).json({ ok: true });
    }

    if (input.action === 'courier-status') {
      if (typeof input.uid !== 'string' || !UUID_RE.test(input.uid)) throw new AdminError(400, 'معرّف الحساب غير صالح.');
      const status = String(input.status || '');
      if (!['active', 'pending', 'suspended'].includes(status)) throw new AdminError(400, 'حالة الاعتماد غير صالحة.');
      const { data, error } = await client
        .from('profiles')
        .update({ courier_status: status })
        .eq('id', input.uid)
        .eq('role', 'courier')
        .select('id');
      if (error) throw new AdminError(503, 'تعذر تحديث حالة اعتماد المندوب.');
      if (!data?.length) throw new AdminError(404, 'لم يتم العثور على حساب المندوب.');
      return res.status(200).json({ ok: true });
    }

    if (input.action === 'delete') {
      if (typeof input.uid !== 'string' || !UUID_RE.test(input.uid) || input.uid !== input.confirmation || input.uid === actor.uid) throw new AdminError(400, 'تأكيد حذف الحساب غير صالح.');
      const { count, error: ordersError } = await client.from('orders').select('id', { count: 'exact', head: true }).or(`customer_id.eq.${input.uid},courier_id.eq.${input.uid}`);
      if (ordersError) throw new AdminError(503, 'تعذر التحقق من ارتباطات الحساب.');
      if ((count || 0) > 0) throw new AdminError(409, 'لا يمكن حذف حساب مرتبط بطلبات؛ عطّله بدلًا من ذلك.');
      const { error } = await client.auth.admin.deleteUser(input.uid);
      if (error) throw authAdminError(error, 'تعذر حذف الحساب.');
      return res.status(200).json({ ok: true });
    }

    if (input.action !== 'list') throw new AdminError(400, 'عملية إدارة الحساب غير معروفة.');
    if (input.pageToken !== undefined && (typeof input.pageToken !== 'string' || input.pageToken.length > 4096)) {
      throw new AdminError(400, 'مؤشر الصفحة غير صالح.');
    }
    const search = typeof input.search === 'string' ? input.search.trim().toLowerCase() : '';
    if (search.length > 160) throw new AdminError(400, 'نص البحث طويل.');

    const [authResult, profileResult, assignmentResult, verificationResult, storesResult, unsubscribeResult, deviceResult] = await Promise.all([
      client.auth.admin.listUsers({ page: 1, perPage: 1000 }).catch((error: any) => ({ data: { users: [] }, error })),
      client.from('profiles').select('*'),
      client.from('user_roles').select('user_id,store_id,roles(name_en,name_ar)').then(
        (res) => res,
        (error: any) => ({ data: [], error })
      ),
      client.from('courier_verification').select('*').then(
        (res) => res,
        (error: any) => ({ data: [], error })
      ),
      client.from('stores').select('id,owner_id').then(
        (res) => res,
        (error: any) => ({ data: [], error })
      ),
      client.from('email_unsubscribes').select('email').then(
        (res) => res,
        (error: any) => ({ data: [], error })
      ),
      client.from('notification_devices').select('user_id').eq('enabled', true).then(
        (res) => res,
        (error: any) => ({ data: [], error })
      ),
    ]);
    const unsubscribed = new Set((!unsubscribeResult.error ? unsubscribeResult.data || [] : []).map((row: any) => String(row.email || '').toLowerCase()));
    const pushUsers = new Set((!deviceResult.error ? deviceResult.data || [] : []).map((row: any) => row.user_id));
    const preferencesKnown = !unsubscribeResult.error && !deviceResult.error;
    if (profileResult.error) {
      console.error('[admin-users] profiles query failed:', profileResult.error);
      throw new AdminError(503, `تعذر تحميل الحسابات (${profileResult.error.code || 'PROFILES_ERR'}).`);
    }
    if (assignmentResult.error) {
      console.warn('[admin-users] user_roles fallback to profiles:', assignmentResult.error?.message || assignmentResult.error);
    }
    if (authResult.error) {
      console.warn('[admin-users] listUsers fallback to profiles:', authResult.error?.message || authResult.error);
    }
    if (verificationResult.error) {
      console.warn('[admin-users] courier_verification fallback:', verificationResult.error?.message || verificationResult.error);
    }

    const profiles = new Map((profileResult.data || []).map((profile: any) => [profile.id, profile]));
    const storeOwnerMap = new Map<string, string>();
    for (const store of !storesResult.error ? storesResult.data || [] : []) {
      if (store?.owner_id && store?.id && !storeOwnerMap.has(store.owner_id)) {
        storeOwnerMap.set(store.owner_id, store.id);
      }
    }
    const verifications = new Map(
      (!verificationResult.error ? verificationResult.data || [] : []).map((item: any) => [item.user_id, item])
    );
    const assignments = new Map<string, Array<{ role: string; duty?: string; storeId?: string }>>();
    for (const item of assignmentResult.data || []) {
      const relation = Array.isArray(item.roles) ? item.roles[0] : item.roles;
      const definition = roleDefinitions[String(relation?.name_en || relation?.name_ar || '').trim().toLowerCase()];
      if (!definition) continue;
      const rows = assignments.get(item.user_id) || [];
      rows.push({ ...definition, ...(item.store_id ? { storeId: item.store_id } : {}) });
      assignments.set(item.user_id, rows);
    }

    const buildUserRow = (uid: string, authUser?: any) => {
      const profile: any = profiles.get(uid) || {};
      const verification: any = verifications.get(uid) || {};
      const userAssignments = assignments.get(uid) || [];
      const elevatedRole = ['admin', 'restaurant', 'courier'].find((candidate) =>
        userAssignments.some((item) => item.role === candidate)
      );
      const role = elevatedRole || normalizeProfileRole(profile.role) || (storeOwnerMap.has(uid) ? 'restaurant' : 'employee');
      const assignment = userAssignments.find((item) => item.role === role);
      const email = String(authUser?.email || profile.email || '');
      return {
        uid,
        id: uid,
        email,
        fullName: profile.full_name || authUser?.user_metadata?.full_name || email.split('@')[0] || '',
        avatarUrl: profile.avatar_url || authUser?.user_metadata?.avatar_url || '',
        phone: profile.phone || authUser?.phone || '',
        role,
        storeId: assignment?.storeId || profile.store_id || storeOwnerMap.get(uid) || '',
        duty: assignment?.duty || profile.staff_duty || authUser?.user_metadata?.staff_duty || '',
        disabled: authUser
          ? Boolean(authUser.banned_until && new Date(authUser.banned_until).getTime() > Date.now())
          : profile.courier_status === 'suspended',
        emailVerified: authUser
          ? Boolean(authUser.email_confirmed_at || authUser.phone_confirmed_at)
          : true,
        providers: Array.isArray(authUser?.app_metadata?.providers) ? authUser.app_metadata.providers : [],
        createdAt: authUser?.created_at || profile.created_at || '',
        lastSignInAt: authUser?.last_sign_in_at || '',
        ministry: profile.ministry || '',
        floorNumber: profile.floor_number || '',
        roomNumber: profile.room_number || '',
        walletBalance: Number(profile.wallet_balance) || 0,
        contactPreferences: preferencesKnown
          ? {
            push: pushUsers.has(uid),
            invoiceEmails: profile.email_invoices !== false,
            offerEmails: Boolean(email) && !unsubscribed.has(email.toLowerCase()),
          }
          : null,
        vehicleType: profile.vehicle_type || '',
        vehicleMake: profile.vehicle_make || '',
        vehicleModel: profile.vehicle_model || '',
        vehiclePlate: profile.vehicle_plate || '',
        hasThermalBox: Boolean(profile.has_thermal_box),
        hasThermalBackpack: Boolean(profile.has_thermal_backpack),
        courierStatus: profile.courier_status || '',
        nationalId: verification.national_id || '',
        emergencyPhone: verification.emergency_phone || '',
        currentAddress: verification.current_address || '',
        idCardAddress: verification.id_card_address || '',
        drivingLicenseNumber: verification.driving_license_number || '',
        licenseExpiryDate: verification.license_expiry_date || '',
        licenseIssueDate: verification.license_issue_date || '',
        vehicleYear: verification.vehicle_year || '',
        drugTestStatus: verification.drug_test_status || 'pending',
        drugTestDate: verification.drug_test_date || '',
        criminalRecordStatus: verification.criminal_record_status || 'pending',
        criminalRecordDate: verification.criminal_record_date || '',
      };
    };

    const seenIds = new Set<string>();
    const rawUsers: any[] = [];
    const authUsers = !authResult.error && Array.isArray(authResult.data?.users) ? authResult.data.users : [];
    for (const authUser of authUsers) {
      if (!authUser?.id || seenIds.has(authUser.id)) continue;
      seenIds.add(authUser.id);
      rawUsers.push(buildUserRow(authUser.id, authUser));
    }
    for (const profile of profileResult.data || []) {
      if (!profile?.id || seenIds.has(profile.id)) continue;
      seenIds.add(profile.id);
      rawUsers.push(buildUserRow(profile.id));
    }

    const users = rawUsers.filter(
      (user: any) =>
        !search ||
        [user.fullName, user.email, user.phone, user.vehiclePlate].some((value) =>
          String(value || '').toLowerCase().includes(search)
        )
    );

    if (!users.some((user: any) => user.uid === actor.uid)) {
      users.unshift({ uid: actor.uid, id: actor.uid, email: actor.email, fullName: actor.name, avatarUrl: '', phone: actor.phone_number, role: 'admin', storeId: '', duty: '', disabled: false, emailVerified: actor.email_verified, providers: [], createdAt: '', lastSignInAt: '', ministry: '', floorNumber: '', roomNumber: '', walletBalance: 0, vehicleType: '', vehicleMake: '', vehicleModel: '', vehiclePlate: '', hasThermalBox: false, hasThermalBackpack: false, courierStatus: '', nationalId: '', emergencyPhone: '', currentAddress: '', idCardAddress: '', drivingLicenseNumber: '', licenseExpiryDate: '', licenseIssueDate: '', vehicleYear: '', drugTestStatus: 'pending', drugTestDate: '', criminalRecordStatus: 'pending', criminalRecordDate: '' });
    }

    return res.status(200).json({ users, nextPageToken: null });
  } catch (error) {
    return adminError(res, error);
  }
}

