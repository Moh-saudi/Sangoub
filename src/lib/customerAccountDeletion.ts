import { supabase } from './supabase';
import { authenticatedApi } from './authenticatedApi';

export async function deleteOwnCustomerAccount(expectedOwner: string) {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user.id !== expectedOwner) throw new Error('تغيّر الحساب. أعد فتح صفحة بيانات الحساب.');
  const result = await authenticatedApi('/api/customer-account', {
    action: 'delete-account', userId: expectedOwner, confirmation: 'DELETE_MY_ACCOUNT',
  });
  if (result.ok !== true || result.userId !== expectedOwner) throw new Error('لم يؤكد الخادم حذف الحساب.');
  return result;
}
