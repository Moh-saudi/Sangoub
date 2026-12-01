import type { SupabaseClient } from '@supabase/supabase-js';

export interface CustomerProfileValues {
  fullName: string; email: string; phone: string; avatarUrl: string | null;
  birthDate: string; gender: string; hasWhatsApp: boolean;
  receiveOffers: boolean; subscribeNewsletter: boolean;
}
export function customerProfileError(input: CustomerProfileValues, now = new Date()): string | null {
  if (!input.fullName.trim()) return 'يرجى إدخال الاسم.';
  if (!input.phone.trim()) return 'رقم الهاتف إجباري.';
  if (!/^(\+20|0)?1[0125][0-9]{8}$/.test(input.phone.trim())) return 'يرجى إدخال رقم هاتف مصري صحيح (11 رقماً).';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) return 'يرجى إدخال بريد إلكتروني صحيح.';
  if (input.birthDate) {
    const date = new Date(input.birthDate + 'T00:00:00Z');
    const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0,10) !== input.birthDate || input.birthDate < '1900-01-01' || input.birthDate > today)
      return 'يرجى إدخال تاريخ ميلاد صحيح.';
  }
  if (input.gender && !['male','female'].includes(input.gender)) return 'راجع اختيار النوع.';
  return null;
}

export async function saveCustomerProfile(client: SupabaseClient, input: CustomerProfileValues, redirectTo?: string) {
  const invalid = customerProfileError(input);
  if (invalid) throw new Error(invalid);
  const { data: { session } } = await client.auth.getSession();
  if (!session?.user) throw new Error('يرجى تسجيل الدخول أولاً لحفظ التعديلات.');
  const owner = session.user.id;
  async function checkOwner() {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== owner) throw new Error('تغيّر الحساب. أعد فتح الصفحة.');
  }
  const { data: row, error: readError } = await client.from('profiles').select('id')
    .eq('id', owner).maybeSingle();
  if (readError || !row) throw new Error('تعذر العثور على ملف الحساب.');
  await checkOwner();
  const { data: changed, error: changeError } = await client.from('profiles').update({
    full_name: input.fullName.trim(), phone: input.phone.trim(), avatar_url: input.avatarUrl || null,
    updated_at: new Date().toISOString(),
  }).eq('id', row.id).select('id');
  if (changeError || changed?.length !== 1) throw new Error('لم يُؤكد حفظ ملف الحساب.');
  await checkOwner();
  const changedEmail = input.email.trim().toLowerCase() !== (session.user.email || '').toLowerCase();
  const { data: authResult, error: authError } = await client.auth.updateUser({
    ...(changedEmail ? { email: input.email.trim() } : {}),
    data: { full_name: input.fullName.trim(), phone: input.phone.trim(), avatar_url: input.avatarUrl || null,
      avatar_removed: !input.avatarUrl, birth_date: input.birthDate, gender: input.gender,
      has_whatsapp: input.hasWhatsApp, receive_offers: input.receiveOffers,
      subscribe_newsletter: input.subscribeNewsletter },
  }, redirectTo ? { emailRedirectTo: redirectTo } : undefined);
  if (authError || !authResult.user) throw new Error(authError?.message || 'لم يُؤكد حفظ تفضيلات الحساب.');
  await checkOwner();
  if (authResult.user.id !== owner) throw new Error('تغيّر الحساب. أعد فتح الصفحة.');
  const confirmedEmail = authResult.user.email || session.user.email || '';
  const { data: emailRows, error: emailError } = await client.from('profiles').update({
    email: confirmedEmail, updated_at: new Date().toISOString(),
  }).eq('id', row.id).select('id');
  if (emailError || emailRows?.length !== 1) throw new Error('لم يُؤكد حفظ ملف الحساب.');
  await checkOwner();
  return { confirmedEmail, pendingEmail: changedEmail && confirmedEmail.toLowerCase() !== input.email.trim().toLowerCase()
    ? input.email.trim() : null };
}
