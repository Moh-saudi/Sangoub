import { AdminError } from './adminRequest.ts';

// The promotion image shown once when the customer app opens. Stored as
// app_content.content.launchPopup and read by the app from Supabase.
export type LaunchPopup = {
  id: string;
  enabled: boolean;
  imageUrl: string;
  targetType: 'none' | 'offers' | 'store' | 'product';
  targetId: string;
  startsAt: string;
  endsAt: string;
  frequency: 'once' | 'daily' | 'every_open';
};

const KEYS = ['enabled', 'imageUrl', 'targetType', 'targetId', 'startsAt', 'endsAt', 'frequency'];

function imageUrl(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > 2000) throw new AdminError(400, 'اختر صورة للنافذة.');
  if (raw.startsWith('/')) return raw;
  let url: URL;
  try { url = new URL(raw); } catch { throw new AdminError(400, 'رابط الصورة غير صالح.'); }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new AdminError(400, 'استخدم رابط صورة يبدأ بـ https.');
  }
  return raw;
}

/** Validates the dashboard form. A new id on every save shows the popup
 * again, even to customers who closed the previous one. */
export function validateLaunchPopup(input: any, now = Date.now()): LaunchPopup {
  if (!input || typeof input !== 'object' || Object.keys(input).some(key => !KEYS.includes(key))) {
    throw new AdminError(400, 'حقول النافذة غير صالحة.');
  }
  if (typeof input.enabled !== 'boolean') throw new AdminError(400, 'حدد إن كانت النافذة مفعّلة.');
  if (!['none', 'offers', 'store', 'product'].includes(input.targetType)) {
    throw new AdminError(400, 'اختر ما يفتح عند الضغط على النافذة.');
  }
  const targetId = typeof input.targetId === 'string' ? input.targetId.trim() : '';
  if ((input.targetType === 'store' || input.targetType === 'product') && !/^[\w.-]{1,128}$/.test(targetId)) {
    throw new AdminError(400, input.targetType === 'store' ? 'اختر المتجر.' : 'اختر المنتج.');
  }
  if (!['once', 'daily', 'every_open'].includes(input.frequency)) {
    throw new AdminError(400, 'اختر عدد مرات الظهور.');
  }
  const startsAt = typeof input.startsAt === 'string' && input.startsAt ? input.startsAt : new Date(now).toISOString();
  const endsAt = typeof input.endsAt === 'string' && input.endsAt ? input.endsAt : new Date(now + 7 * 86400000).toISOString();
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new AdminError(400, 'موعد انتهاء النافذة يجب أن يلي بدايتها.');
  }
  return {
    id: `popup-${now}`,
    enabled: input.enabled,
    imageUrl: imageUrl(input.imageUrl),
    targetType: input.targetType,
    targetId: input.targetType === 'store' || input.targetType === 'product' ? targetId : '',
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    frequency: input.frequency,
  };
}

/** The popup when it is switched on and inside its dates, else null. */
export function activeLaunchPopup(popup: any, now = Date.now()): LaunchPopup | null {
  if (!popup || popup.enabled !== true || typeof popup.imageUrl !== 'string' || !popup.imageUrl) return null;
  const start = Date.parse(popup.startsAt), end = Date.parse(popup.endsAt);
  return Number.isFinite(start) && Number.isFinite(end) && start <= now && now <= end ? popup : null;
}
