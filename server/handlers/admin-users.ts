import { requireAdminOrStoreManager, AdminError, adminError } from '../adminRequest.ts';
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
  'store cashier': { role: 'restaurant', duty: 'cashier' },
  'كاشير المتجر': { role: 'restaurant', duty: 'cashier' },
  'كاشير': { role: 'restaurant', duty: 'cashier' },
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

/** An uploaded photo's address. An inline image is refused: cut to fit, it would be saved broken. */
function accountPhoto(value: unknown): string | null {
  const photo = typeof value === 'string' ? value.trim() : '';
  if (!photo) return null;
  if (photo.length > 2000 || !(photo.startsWith('https://') || photo.startsWith('/api/catalog-images?key='))) {
    throw new AdminError(400, 'تعذر حفظ الصورة. حدّث الصفحة وارفعها مرة أخرى.');
  }
  return photo;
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

function normalizeRestaurantDuty(value: unknown): 'manager' | 'cashier' | 'accountant' | 'preparer' {
  const clean = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (clean === 'cashier' || clean === 'كاشير') return 'cashier';
  if (clean === 'accountant' || clean === 'محاسب') return 'accountant';
  if (clean === 'kitchen' || clean === 'preparer' || clean === 'تحضير') return 'preparer';
  return 'manager';
}

function resolveRestaurantDutyFromAssignments(
  userAssignments: Array<{ role: string; duty?: string; storeId?: string }>,
  profileDutyRaw: unknown,
): string {
  const profileDuty = typeof profileDutyRaw === 'string' ? profileDutyRaw.trim().toLowerCase() : '';
  const restaurantAssignments = userAssignments.filter((item) => item.role === 'restaurant');
  if (restaurantAssignments.some((item) => item.duty === 'manager')) {
    return ['cashier', 'accountant', 'preparer'].includes(profileDuty) ? profileDuty : 'manager';
  }
  if (restaurantAssignments.some((item) => item.duty === 'cashier')) return 'cashier';
  if (restaurantAssignments.some((item) => item.duty === 'accountant')) return 'accountant';
  if (restaurantAssignments.some((item) => item.duty === 'kitchen' || item.duty === 'preparer')) {
    return profileDuty === 'cashier' ? 'cashier' : 'preparer';
  }
  if (['manager', 'cashier', 'accountant', 'preparer'].includes(profileDuty)) return profileDuty;
  if (profileDuty === 'kitchen') return 'preparer';
  return 'manager';
}

function normalizeStoreIds(input: any): string[] {
  const list: string[] = [];
  if (Array.isArray(input.storeIds)) {
    for (const raw of input.storeIds) {
      if (typeof raw === 'string' && UUID_RE.test(raw.trim())) list.push(raw.trim());
    }
  }
  if (typeof input.storeId === 'string' && UUID_RE.test(input.storeId.trim())) {
    const first = input.storeId.trim();
    if (!list.includes(first)) list.unshift(first);
  }
  return Array.from(new Set(list));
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
  if (duty === 'cashier') return normalized === 'store cashier';
  if (duty === 'kitchen' || duty === 'preparer') return normalized === 'kitchen & prep staff';
  return normalized === 'store owner' || normalized === 'store manager';
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (mobileCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { actor, isAdmin, managedStoreIds } = await requireAdminOrStoreManager(req);
    const input = req.body || {};
    const client = supabaseAdminClient();

    const assertStoreManagerCanManageTarget = async (targetUid: string) => {
      if (targetUid === actor.uid) {
        throw new AdminError(403, 'لا يمكنك تعديل أو إيقاف حسابك الحالي من هنا.');
      }
      const [{ data: targetProfile }, { data: targetRoles }] = await Promise.all([
        client.from('profiles').select('id,role,store_id,staff_duty').eq('id', targetUid).maybeSingle(),
        client.from('user_roles').select('store_id,roles(name_en,name_ar)').eq('user_id', targetUid),
      ]);
      const parsedAssignments = (targetRoles || []).flatMap((item: any) => {
        const rel = Array.isArray(item.roles) ? item.roles[0] : item.roles;
        const def = roleDefinitions[String(rel?.name_en || rel?.name_ar || '').trim().toLowerCase()];
        return def ? [{ ...def, ...(item.store_id ? { storeId: String(item.store_id) } : {}) }] : [];
      });
      if (
        parsedAssignments.some((a) => a.role === 'admin') ||
        normalizeProfileRole(targetProfile?.role) === 'admin'
      ) {
        throw new AdminError(403, 'لا تملك صلاحية تعديل حسابات الإدارة.');
      }
      const targetRole =
        ['restaurant', 'courier'].find((r) => parsedAssignments.some((a) => a.role === r)) ||
        normalizeProfileRole(targetProfile?.role);
      if (targetRole !== 'restaurant' && targetRole !== 'courier') {
        throw new AdminError(403, 'يمكن لمدير الفروع إدارة طاقم ومناديب فروعه فقط.');
      }
      if (targetRole === 'restaurant') {
        const targetDuty = resolveRestaurantDutyFromAssignments(parsedAssignments, targetProfile?.staff_duty);
        if (targetDuty === 'manager') {
          throw new AdminError(403, 'تعديل أو إيقاف حساب مدير فرع يتم من لوحة الإدارة فقط.');
        }
      }
      const assignedStores = Array.from(
        new Set(
          parsedAssignments
            .filter((a) => a.role === targetRole && a.storeId)
            .map((a) => a.storeId as string),
        ),
      );
      const effectiveTargetStores =
        assignedStores.length > 0
          ? assignedStores
          : (targetProfile?.store_id ? [String(targetProfile.store_id)] : []);
      if (
        effectiveTargetStores.length === 0 ||
        !effectiveTargetStores.every((sid) => managedStoreIds.includes(sid))
      ) {
        throw new AdminError(403, 'هذا الحساب خارج نطاق الفروع التي تديرها.');
      }
    };

    if (input.action === 'set-password') {
      if (typeof input.uid !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.uid)) {
        throw new AdminError(400, 'معرّف الحساب غير صالح.');
      }
      if (!isAdmin) await assertStoreManagerCanManageTarget(input.uid);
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
      const duty = role === 'restaurant' ? normalizeRestaurantDuty(input.duty) : (typeof input.duty === 'string' ? input.duty : 'manager');
      const rawPassword = typeof input.password === 'string' ? input.password : '';
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new AdminError(400, 'البريد الإلكتروني غير صالح.');
      if (!fullName) throw new AdminError(400, 'اسم المستخدم مطلوب.');
      if (!role) throw new AdminError(400, 'الدور المحدد غير صالح.');
      if (rawPassword.length > 0 && (rawPassword.length < 6 || rawPassword.length > 128)) {
        throw new AdminError(400, 'كلمة المرور يجب أن تكون بين 6 و128 حرفًا.');
      }
      const normalizedIds = normalizeStoreIds(input);
      const safeStoreIds =
        role === 'restaurant'
          ? normalizedIds
          : role === 'courier'
          ? (normalizedIds.length > 0 ? [normalizedIds[0]] : [])
          : [];
      const safeStoreId = safeStoreIds[0] || null;
      const validation = validateAccount({ ...input, email, fullName, storeId: safeStoreId || '' }, role);
      if (Object.keys(validation.errors).length) {
        const first = Object.values(validation.errors)[0];
        throw Object.assign(new AdminError(400, first), { fields: validation.errors });
      }
      if (!isAdmin) {
        if (role !== 'restaurant' && role !== 'courier') {
          throw new AdminError(403, 'يمكن لمدير الفروع إنشاء وإدارة حسابات طاقم ومناديب فروعه فقط.');
        }
        if (role === 'restaurant' && !['cashier', 'accountant', 'preparer'].includes(duty)) {
          throw new AdminError(403, 'إنشاء حساب مدير فرع يتم من لوحة الإدارة فقط.');
        }
        if (role === 'courier' && safeStoreIds.length !== 1) {
          throw new AdminError(403, 'مندوب الفرع يجب ربطه بفرع واحد من فروعك.');
        }
        if (!safeStoreIds.length || !safeStoreIds.every((sid) => managedStoreIds.includes(sid))) {
          throw new AdminError(403, 'يمكنك تعيين الموظفين لفروعك فقط.');
        }
        if (!isCreate && typeof input.uid === 'string' && UUID_RE.test(input.uid)) {
          await assertStoreManagerCanManageTarget(input.uid);
        }
      }
      if (role === 'admin' && actor.uid !== input.uid && input.allowAdmin !== true) {
        throw new AdminError(403, 'لا يمكن إنشاء مدير آخر من هذا النموذج.');
      }
      if (role === 'restaurant' && safeStoreIds.length === 0) throw new AdminError(400, 'حدد متجراً واحداً على الأقل للحساب.');
      if (!isCreate && (typeof input.uid !== 'string' || !UUID_RE.test(input.uid) || (input.uid === actor.uid && role !== 'admin'))) throw new AdminError(400, 'معرّف الحساب غير صالح.');

      const { data: roleRows, error: roleError } = await client.from('roles').select('id,name_en,name_ar');
      if (roleError) {
        console.error('[admin-users] roles query failed:', roleError);
        throw new AdminError(503, `تعذر قراءة الأدوار (${roleError.code || 'ROLE_ERR'}).`);
      }
      const roleRow =
        (roleRows || []).find((row: any) =>
          matchesRequestedRole(String(row.name_en || row.name_ar || ''), role, duty, safeStoreId || '')
        ) ||
        (role === 'restaurant' && duty === 'cashier'
          ? (roleRows || []).find((row: any) =>
              matchesRequestedRole(String(row.name_en || row.name_ar || ''), role, 'preparer', safeStoreId || '')
            )
          : undefined) ||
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
      const safeStaffDuty = safeAdminDuty || (role === 'restaurant' ? duty : null);
      const profile: Record<string, any> = {
        full_name: fullName,
        email,
        role,
        store_id: safeStoreId,
        phone: validation.data.phone,
        avatar_url: accountPhoto(input.avatarUrl),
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
        ...(safeStaffDuty ? { staff_duty: safeStaffDuty } : {}),
        updated_at: new Date().toISOString(),
      };

      const metadataPayload = {
        full_name: fullName,
        ...(safeStaffDuty ? { staff_duty: safeStaffDuty } : {}),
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

      const updateUserRoleRow = async (rowId: string, fields: { role_id?: string | number; store_id: string | null }) => {
        let result = await client.from('user_roles').update({ ...fields, assigned_by: actor.uid }).eq('id', rowId);
        if (result.error && isMissingColumnError(result.error, 'assigned_by')) {
          result = await client.from('user_roles').update(fields).eq('id', rowId);
        }
        return result;
      };

      const insertUserRoleRow = async (targetStoreId: string | null) => {
        let result = await client
          .from('user_roles')
          .insert({ user_id: uid, role_id: roleRow.id, store_id: targetStoreId, assigned_by: actor.uid })
          .select('id')
          .single();
        if (result.error && isMissingColumnError(result.error, 'assigned_by')) {
          result = await client
            .from('user_roles')
            .insert({ user_id: uid, role_id: roleRow.id, store_id: targetStoreId })
            .select('id')
            .single();
        }
        return result;
      };

      const { data: oldAssignments, error: oldAssignmentError } = await client.from('user_roles').select('id,role_id,store_id').eq('user_id', uid!);
      if (oldAssignmentError) {
        console.error('[admin-users] user_roles read failed:', oldAssignmentError);
        throw new AdminError(503, `تعذر قراءة صلاحيات الحساب الحالية (${oldAssignmentError.code || 'ROLE_READ'}).`);
      }

      const targetStores: Array<string | null> = safeStoreIds.length > 0 ? safeStoreIds : [null];
      const existingRows: Array<{ id: string; role_id: any; store_id: string | null }> = Array.isArray(oldAssignments) ? oldAssignments : [];
      const keptIds = new Set<string>();
      const insertedIds: string[] = [];

      // Keep rows that already match (roleRow.id, targetStoreId)
      const missingStores: Array<string | null> = [];
      for (const targetStoreId of targetStores) {
        const match = existingRows.find(
          (item) =>
            !keptIds.has(item.id) &&
            item.role_id === roleRow.id &&
            (item.store_id || null) === targetStoreId,
        );
        if (match) {
          keptIds.add(match.id);
        } else {
          missingStores.push(targetStoreId);
        }
      }

      // If single-store and there is a reusable same-role row, update it directly
      if (targetStores.length === 1 && missingStores.length === 1 && keptIds.size === 0) {
        const reusableSameRole = existingRows.find((item) => item.role_id === roleRow.id);
        if (reusableSameRole) {
          const { error } = await updateUserRoleRow(reusableSameRole.id, { store_id: missingStores[0] });
          if (error) {
            console.error('[admin-users] user_roles update failed:', error);
            throw new AdminError(503, `تعذر تحديث ارتباط الدور بالمتجر (${error.code || 'ROLE_UPD'}).`);
          }
          keptIds.add(reusableSameRole.id);
          missingStores.length = 0;
        }
      }

      for (const targetStoreId of missingStores) {
        const { data: inserted, error: assignmentError } = await insertUserRoleRow(targetStoreId);
        if (assignmentError) {
          if (assignmentError.code === '23505') {
            if (targetStores.length > 1) {
              if (insertedIds.length) {
                await client.from('user_roles').delete().in('id', insertedIds).then(() => undefined, () => undefined);
              }
              throw new AdminError(409, 'قاعدة البيانات تحتاج تشغيل تحديث تعدد الفروع (20261220210000_multi_store_manager_and_cashier.sql) قبل ربط أكثر من متجر بنفس الحساب.');
            }
            if (existingRows.length > 0 && keptIds.size === 0) {
              const firstId = existingRows[0].id;
              const { error: fallbackUpdateErr } = await updateUserRoleRow(firstId, { role_id: roleRow.id, store_id: targetStoreId });
              if (fallbackUpdateErr) {
                console.error('[admin-users] user_roles fallback update failed:', fallbackUpdateErr);
                throw new AdminError(503, `تعذر تحديث صلاحيات الحساب (${fallbackUpdateErr.code || 'ROLE_UNIQ'}).`);
              }
              keptIds.add(firstId);
              continue;
            }
          }
          console.error('[admin-users] user_roles insert failed:', assignmentError);
          if (insertedIds.length) {
            await client.from('user_roles').delete().in('id', insertedIds).then(() => undefined, () => undefined);
          }
          if (isCreate && uid) await client.auth.admin.deleteUser(uid).catch(() => undefined);
          throw new AdminError(503, `تعذر ربط الدور بالحساب (${assignmentError.code || 'ROLE_INS'}).`);
        }
        if (inserted?.id) {
          insertedIds.push(inserted.id);
          keptIds.add(inserted.id);
        }
      }

      const obsoleteIds = existingRows.map((item) => item.id).filter((id) => id && !keptIds.has(id));
      if (obsoleteIds.length) {
        const { error: cleanupError } = await client.from('user_roles').delete().in('id', obsoleteIds);
        if (cleanupError) {
          console.error('[admin-users] user_roles replace delete failed:', cleanupError);
          if (insertedIds.length) {
            await client.from('user_roles').delete().in('id', insertedIds).then(() => undefined, () => undefined);
          }
          if (isCreate && uid) await client.auth.admin.deleteUser(uid).catch(() => undefined);
          throw new AdminError(503, 'لم تكتمل عملية استبدال صلاحيات الحساب؛ أُبقيت الصلاحيات السابقة.');
        }
      }
      return res.status(200).json({ ok: true, uid, storeIds: safeStoreIds });
    }

    if (['disable', 'enable'].includes(input.action)) {
      if (typeof input.uid !== 'string' || !UUID_RE.test(input.uid) || input.uid === actor.uid) throw new AdminError(400, 'لا يمكن إيقاف حساب المدير الحالي.');
      if (!isAdmin) await assertStoreManagerCanManageTarget(input.uid);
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
      if (!isAdmin) throw new AdminError(403, 'هذه العملية متاحة لمدير المنظومة فقط.');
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
      if (!isAdmin) throw new AdminError(403, 'هذه العملية متاحة لمدير المنظومة فقط.');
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
    const storeOwnerMap = new Map<string, string[]>();
    for (const store of !storesResult.error ? storesResult.data || [] : []) {
      if (store?.owner_id && store?.id) {
        const owned = storeOwnerMap.get(store.owner_id) || [];
        if (!owned.includes(store.id)) owned.push(store.id);
        storeOwnerMap.set(store.owner_id, owned);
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
      const roleStoreIds = Array.from(
        new Set(
          userAssignments
            .filter((item) => item.role === role && item.storeId)
            .map((item) => String(item.storeId)),
        ),
      );
      const ownedStoreIds = role === 'restaurant' ? (storeOwnerMap.get(uid) || []) : [];
      const userStoreIds = Array.from(
        new Set([
          ...roleStoreIds,
          ...ownedStoreIds,
          ...(roleStoreIds.length === 0 && ownedStoreIds.length === 0 && profile.store_id ? [String(profile.store_id)] : []),
        ]),
      );
      const assignment = userAssignments.find((item) => item.role === role);
      const duty =
        role === 'restaurant'
          ? resolveRestaurantDutyFromAssignments(userAssignments, profile.staff_duty || authUser?.user_metadata?.staff_duty)
          : (assignment?.duty || profile.staff_duty || authUser?.user_metadata?.staff_duty || '');
      const email = String(authUser?.email || profile.email || '');
      return {
        uid,
        id: uid,
        email,
        fullName: profile.full_name || authUser?.user_metadata?.full_name || email.split('@')[0] || '',
        avatarUrl: profile.avatar_url || authUser?.user_metadata?.avatar_url || '',
        phone: profile.phone || authUser?.phone || '',
        role,
        storeId: userStoreIds[0] || '',
        storeIds: userStoreIds,
        duty,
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

    const scopedUsers = isAdmin
      ? rawUsers
      : rawUsers.filter(
          (user: any) =>
            (user.role === 'restaurant' || user.role === 'courier') &&
            Array.isArray(user.storeIds) &&
            user.storeIds.some((sid: string) => managedStoreIds.includes(sid)),
        );

    const users = scopedUsers.filter(
      (user: any) =>
        !search ||
        [user.fullName, user.email, user.phone, user.vehiclePlate].some((value) =>
          String(value || '').toLowerCase().includes(search)
        )
    );

    if (isAdmin && !users.some((user: any) => user.uid === actor.uid)) {
      users.unshift({ uid: actor.uid, id: actor.uid, email: actor.email, fullName: actor.name, avatarUrl: '', phone: actor.phone_number, role: 'admin', storeId: '', storeIds: [], duty: '', disabled: false, emailVerified: actor.email_verified, providers: [], createdAt: '', lastSignInAt: '', ministry: '', floorNumber: '', roomNumber: '', walletBalance: 0, vehicleType: '', vehicleMake: '', vehicleModel: '', vehiclePlate: '', hasThermalBox: false, hasThermalBackpack: false, courierStatus: '', nationalId: '', emergencyPhone: '', currentAddress: '', idCardAddress: '', drivingLicenseNumber: '', licenseExpiryDate: '', licenseIssueDate: '', vehicleYear: '', drugTestStatus: 'pending', drugTestDate: '', criminalRecordStatus: 'pending', criminalRecordDate: '' });
    }

    return res.status(200).json({ users, nextPageToken: null });
  } catch (error) {
    return adminError(res, error);
  }
}

