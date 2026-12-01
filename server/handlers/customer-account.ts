import type { SupabaseClient } from '@supabase/supabase-js';
import { mobileCors } from '../mobileCors.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { CustomerAccountError, deleteOwnCustomerAccount } from '../customerAccountDeletion.ts';

export function createCustomerAccountHandler(clientProvider: () => SupabaseClient = supabaseAdminClient) {
return async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (mobileCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const result = await deleteOwnCustomerAccount({
      async authenticate(token) {
        const { data, error } = await clientProvider().auth.getUser(token);
        return error || !data.user ? null : { id: data.user.id };
      },
      async assertDeletable(owner) {
        const client = clientProvider();
        const { data: profile, error: profileError } = await client.from('profiles').select('*')
          .eq('id', owner).maybeSingle();
        const { data: roles, error: roleError } = await client.from('user_roles')
          .select('roles(name_en)').eq('user_id', owner);
        if (profileError || roleError) throw new CustomerAccountError(503, 'تعذر التحقق من بيانات الحساب. أعد المحاولة.');
        const staff = (roles || []).some((row: any) => {
          const linked = Array.isArray(row.roles) ? row.roles : [row.roles];
          return linked.some((role: any) => role?.name_en && role.name_en.toLowerCase() !== 'customer');
        });
        if (staff || profile?.store_id || (profile?.role && !['employee','customer','client','user'].includes(profile.role.toLowerCase())))
          throw new CustomerAccountError(409, 'هذا الحساب مرتبط بإدارة أو نشاط تجاري. تواصل مع الدعم لمعالجة إغلاقه.');
        const { count: ownedStores, error: storesError } = await client.from('stores')
          .select('id', { count: 'exact', head: true }).eq('owner_id', profile?.id || owner);
        if (storesError || ownedStores == null)
          throw new CustomerAccountError(503, 'تعذر التحقق من ارتباطات الحساب. أعد المحاولة.');
        if (ownedStores > 0)
          throw new CustomerAccountError(409, 'هذا الحساب مرتبط بملكية متجر. تواصل مع الدعم لمعالجة إغلاقه.');
        if (Number(profile?.wallet_balance || 0) > 0)
          throw new CustomerAccountError(409, 'لديك رصيد في الحساب. تواصل مع الدعم لتسويته قبل حذف الحساب.');
        const { count, error } = await client.from('orders').select('id', { count: 'exact', head: true })
          .eq('customer_id', owner).not('status', 'in', '(delivered,completed,cancelled,canceled)');
        if (error || count == null) throw new CustomerAccountError(503, 'تعذر التحقق من طلبات الحساب. أعد المحاولة.');
        if (count > 0) throw new CustomerAccountError(409, 'لديك طلبات نشطة. انتظر إكمالها قبل حذف الحساب.');
      },
      async revokeSessions(token) {
        const { error } = await clientProvider().auth.admin.signOut(token, 'global');
        if (error) throw new CustomerAccountError(503, 'تعذر إغلاق جلسات الحساب. أعد المحاولة.');
      },
      async deleteAccount(owner) {
        const { error } = await clientProvider().auth.admin.deleteUser(owner);
        if (error) throw new CustomerAccountError(503, 'لم يكتمل حذف الحساب. قد تحتاج إلى تسجيل الدخول مجدداً ثم إعادة المحاولة.');
      },
    }, req.headers?.authorization?.match(/^Bearer (.+)$/)?.[1], req.body);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(error instanceof CustomerAccountError ? error.status : 503).json({
      error: error instanceof CustomerAccountError ? error.message : 'تعذر حذف الحساب. أعد المحاولة.',
    });
  }
}
}
export default createCustomerAccountHandler();
