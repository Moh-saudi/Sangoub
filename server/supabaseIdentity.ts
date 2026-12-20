import { supabaseAdminClient } from './supabaseAdmin.ts';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://tvnsqatkaqyubeznhnmu.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_9ORqYV9HK0AbacKtYSRZiA_K7hcJ4yI';

const roleDefinitions: Record<string, { role: string; duty?: string }> = {
  'super admin': { role: 'admin' },
  'مدير النظام': { role: 'admin' },
  'مدير المنظومة': { role: 'admin' },
  'store owner': { role: 'restaurant', duty: 'manager' },
  'store manager': { role: 'restaurant', duty: 'manager' },
  'store cashier': { role: 'restaurant', duty: 'cashier' },
  'كاشير المتجر': { role: 'restaurant', duty: 'cashier' },
  'كاشير': { role: 'restaurant', duty: 'cashier' },
  'store accountant': { role: 'restaurant', duty: 'accountant' },
  'kitchen & prep staff': { role: 'restaurant', duty: 'kitchen' },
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

/** How this session was opened: 'password', 'oauth', 'otp'... from the
 * token's own claims, which a refreshed token keeps from the first sign-in. */
function tokenAuthMethod(token: string): string {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    const methods = Array.isArray(claims.amr) ? claims.amr : [];
    const first = methods.find((entry: any) => typeof entry?.method === 'string');
    return first ? String(first.method) : '';
  } catch {
    return '';
  }
}

function tokenIssuedAt(token: string): number {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return Number.isFinite(claims.iat) ? claims.iat : 0;
  } catch {
    return 0;
  }
}

export interface SupabaseIdentity {
  actor: {
    uid: string;
    email: string;
    email_verified: boolean;
    phone_number: string;
    auth_time: number;
    auth_method: string;
    name: string;
    role: string;
    store_id?: string;
    store_ids?: string[];
  };
  profile: Record<string, any> | null;
  roleAssignments: Array<{ role: string; duty?: string; storeId?: string; name: string }>;
}

export async function supabaseIdentity(token: string): Promise<SupabaseIdentity | null> {
  const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
  });
  if (authResponse.status === 401 || authResponse.status === 403) return null;
  if (!authResponse.ok) throw new Error('تعذر التحقق من الحساب.');

  const user = await authResponse.json();
  if (typeof user?.id !== 'string') return null;

  const query = new URLSearchParams({ id: `eq.${user.id}`, select: '*' });
  const profileResponse = await fetch(`${SUPABASE_URL}/rest/v1/profiles?${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!profileResponse.ok) throw new Error('تعذر قراءة ملف الحساب.');
  const profiles = await profileResponse.json();
  const profile = Array.isArray(profiles) ? profiles[0] || null : null;
  const { data: assignments, error: assignmentError } = await supabaseAdminClient()
    .from('user_roles')
    .select('store_id,roles(name_en,name_ar)')
    .eq('user_id', user.id);
  if (assignmentError) throw new Error('تعذر قراءة صلاحيات الحساب.');

  const roleAssignments = (assignments || []).flatMap((assignment: any) => {
    const roleRow = Array.isArray(assignment.roles) ? assignment.roles[0] : assignment.roles;
    const name = String(roleRow?.name_en || roleRow?.name_ar || '').trim();
    const definition = roleDefinitions[name.toLowerCase()];
    return definition ? [{ ...definition, name, ...(assignment.store_id ? { storeId: assignment.store_id } : {}) }] : [];
  });
  const ranked = ['admin', 'restaurant', 'courier', 'employee'];
  const assignedRole = ranked.find(candidate => roleAssignments.some((assignment: any) => assignment.role === candidate)) || 'employee';
  const profileRole = typeof profile?.role === 'string' ? profile.role.trim().toLowerCase() : '';
  const profileStoreId = typeof profile?.store_id === 'string' && profile.store_id.trim() ? profile.store_id.trim() : undefined;
  // Accounts created from the admin page carry their role on the profile
  // (guarded against self-edits) and may hold only the default customer role row.
  const role =
    assignedRole !== 'employee' ? assignedRole
      : profileRole === 'courier' || profileRole === 'store_courier' ? 'courier'
      : profileRole === 'restaurant' && profileStoreId ? 'restaurant'
      : assignedRole;
  const matchingAssignments = roleAssignments.filter((assignment: any) => assignment.role === role);
  const assignedStoreIds = Array.from(
    new Set(
      matchingAssignments
        .map((assignment: any) => (typeof assignment.storeId === 'string' ? assignment.storeId.trim() : ''))
        .filter(Boolean),
    ),
  );
  const effectiveStoreIds =
    assignedStoreIds.length > 0
      ? assignedStoreIds
      : ((role === 'courier' || role === 'restaurant') && profileStoreId ? [profileStoreId] : []);
  const storeId = effectiveStoreIds[0];

  let courierVerification: Record<string, any> = {};
  if (role === 'courier') {
    const { data, error } = await supabaseAdminClient().from('courier_verification').select('*').eq('user_id', user.id).maybeSingle();
    if (error && error.code !== 'PGRST205') throw new Error('تعذر قراءة اعتماد المندوب.');
    if (data) courierVerification = {
      nationalId: data.national_id,
      emergencyPhone: data.emergency_phone,
      currentAddress: data.current_address,
      idCardAddress: data.id_card_address,
      drivingLicenseNumber: data.driving_license_number,
      licenseIssueDate: data.license_issue_date,
      licenseExpiryDate: data.license_expiry_date,
      vehicleYear: data.vehicle_year,
      drugTestStatus: data.drug_test_status,
      drugTestDate: data.drug_test_date,
      criminalRecordStatus: data.criminal_record_status,
      criminalRecordDate: data.criminal_record_date,
    };
  }

  return {
    actor: {
      uid: user.id,
      email: typeof user.email === 'string' ? user.email : '',
      email_verified: Boolean(user.email_confirmed_at),
      phone_number: typeof user.phone === 'string' && user.phone_confirmed_at ? user.phone : '',
      auth_time: tokenIssuedAt(token),
      auth_method: tokenAuthMethod(token),
      name: typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '',
      role,
      ...(storeId ? { store_id: storeId } : {}),
      ...(effectiveStoreIds.length > 0 ? { store_ids: effectiveStoreIds } : {}),
    },
    profile: profile
      ? {
          ...profile,
          ...courierVerification,
          fullName:
            profile.full_name ||
            (typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : ''),
          email: profile.email || (typeof user.email === 'string' ? user.email : ''),
          phone: profile.phone || (typeof user.phone === 'string' ? user.phone : ''),
          staffDuty: profile.staff_duty || user.user_metadata?.staff_duty || '',
          courierStatus: profile.courier_status ?? null,
          vehicleType: profile.vehicle_type ?? null,
          vehiclePlate: profile.vehicle_plate ?? null,
        }
      : profile,
    roleAssignments,
  };
}
