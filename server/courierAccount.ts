import { AdminError } from './adminRequest.ts';
import type { OperationIdentity } from './operations.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value).trim());

/** What the administration recorded about a courier, with '' for what is missing. */
export function courierAccountView(profile: Record<string, any> | null, storeName: string) {
  return {
    storeName,
    offDuty: profile?.off_duty === true,
    nationalId: text(profile?.nationalId),
    emergencyPhone: text(profile?.emergencyPhone),
    currentAddress: text(profile?.currentAddress),
    idCardAddress: text(profile?.idCardAddress),
    drivingLicenseNumber: text(profile?.drivingLicenseNumber),
    licenseIssueDate: text(profile?.licenseIssueDate),
    licenseExpiryDate: text(profile?.licenseExpiryDate),
    vehicleYear: text(profile?.vehicleYear),
    drugTestStatus: text(profile?.drugTestStatus),
    drugTestDate: text(profile?.drugTestDate),
    criminalRecordStatus: text(profile?.criminalRecordStatus),
    criminalRecordDate: text(profile?.criminalRecordDate),
  };
}

/** Only the courier's own password sign-in, approved or still waiting for approval. */
export function requireCourierAccount(context: OperationIdentity) {
  if (context.role !== 'courier') throw new AdminError(403, 'هذه العملية متاحة لحساب المندوب فقط.');
  if (!context.verified || (context.actor.auth_method && context.actor.auth_method !== 'password'))
    throw new AdminError(403, 'حساب المندوب يدخل بالبريد وكلمة السر التي أنشأتها الإدارة فقط.');
}

export async function courierAccount(input: any, context: OperationIdentity) {
  requireCourierAccount(context);
  const client = supabaseAdminClient();
  if (input.action === 'courier-duty') {
    if (typeof input.working !== 'boolean') throw new AdminError(400, 'حدد حالة العمل.');
    const { error } = await client.from('profiles').update({ off_duty: !input.working }).eq('id', context.actor.uid);
    if (error) throw new AdminError(503, 'تعذر حفظ حالة العمل. أعد المحاولة.');
    return { ok: true, offDuty: !input.working };
  }
  const storeId = context.staff?.storeId;
  let storeName = '';
  if (storeId) {
    const { data } = await client.from('stores').select('name').eq('id', storeId).maybeSingle();
    storeName = text(data?.name);
  }
  return courierAccountView(context.profile, storeName);
}
