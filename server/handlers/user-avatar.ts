import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { mobileCors } from '../mobileCors.ts';
import { r2Services } from '../r2.ts';
import { supabaseIdentity } from '../supabaseIdentity.ts';

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (mobileCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const token = req.headers?.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ error: 'يرجى تسجيل الدخول.' });

  let identity;
  try {
    identity = await supabaseIdentity(token);
  } catch {
    return res.status(503).json({ error: 'تعذر التحقق من جلسة الحساب.' });
  }
  if (!identity) return res.status(401).json({ error: 'جلسة الدخول غير صالحة.' });

  const { contentType, size } = req.body || {};
  if (!Object.hasOwn(extensions, contentType) ||
      !Number.isInteger(size) || size <= 0 || size > MAX_IMAGE_BYTES) {
    return res.status(400).json({ error: 'اختر صورة JPG أو PNG أو WebP حتى 5 ميجابايت.' });
  }

  try {
    const key = `avatars/${identity.actor.uid}/${randomUUID()}.${extensions[contentType]}`;
    const { client, bucket } = r2Services();
    const uploadUrl = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: size,
        CacheControl: 'public, max-age=3600',
      }),
      {
        expiresIn: 120,
        signableHeaders: new Set(['content-type', 'content-length', 'cache-control']),
      },
    );
    const publicUrl = `/api/catalog-images?key=${encodeURIComponent(key)}`;
    return res.status(200).json({ key, uploadUrl, publicUrl });
  } catch (error) {
    console.error('Avatar upload authorization failed:', error instanceof Error ? error.name : 'unknown-error');
    return res.status(503).json({ error: 'تعذر تجهيز رفع الصورة إلى Cloudflare.' });
  }
}
