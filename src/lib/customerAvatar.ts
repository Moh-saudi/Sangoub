import type { SupabaseClient } from '@supabase/supabase-js';

/** Stage the uploaded URL; the profile is changed only by the separate Save action. */
export async function uploadCustomerAvatar(client: SupabaseClient, file: Blob,
  authorize: (path: string, body: object) => Promise<any>, send: typeof fetch = fetch) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size <= 0 || file.size > 5 * 1024 * 1024)
    throw new Error('اختر صورة JPG أو PNG أو WebP حتى 5 ميجابايت.');
  const {data:{session}} = await client.auth.getSession();
  const owner = session?.user.id;
  if (!owner) throw new Error('يرجى تسجيل الدخول.');
  async function checkOwner() {
    const {data} = await client.auth.getSession();
    if (data.session?.user.id !== owner) throw new Error('تغيّر الحساب. أعد فتح الصفحة.');
  }
  const signed = await authorize('/api/user-avatar', {contentType:file.type,size:file.size});
  await checkOwner();
  const url = new URL(signed.uploadUrl);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.r2.cloudflarestorage.com') || url.username || url.password)
    throw new Error('رابط رفع الصورة غير صالح.');
  if (typeof signed.publicUrl !== 'string' || !signed.publicUrl.startsWith('/api/catalog-images?key='))
    throw new Error('لم يؤكد الخادم رابط الصورة.');
  const response = await send(url.toString(), {method:'PUT',body:file,
    headers:{'Content-Type':file.type,'Cache-Control':'public, max-age=3600'},signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('تعذر رفع الصورة إلى Cloudflare.');
  await checkOwner();
  return signed.publicUrl as string;
}
