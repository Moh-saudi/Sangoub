// Shared by the server handler and the dashboard's direct Supabase path.
// Launch popups are promotion images shown when the customer app opens.
// They are stored as app_content.content.launchPopups; the database function
// public.launch_popups_for_me picks the ones whose audience matches the
// signed-in customer, so order history never leaves the server.

export type LaunchPopupSegment = 'all' | 'guest' | 'new' | 'customers';

export type LaunchPopupAudience = {
  segment: LaunchPopupSegment;
  /** Last order value range in EGP; customers only. */
  lastOrderMin: number | null;
  lastOrderMax: number | null;
  /** No order for at least this many days; customers only. */
  inactiveDays: number | null;
  /** Delivery zone ids from delivery_service_coverage; any segment. */
  zoneIds: string[];
  /** Text the delivery location must contain, e.g. a ministry name. */
  locationText: string;
};

export type LaunchPopup = {
  id: string;
  title: string;
  priority: number;
  enabled: boolean;
  imageUrl: string;
  targetType: 'none' | 'offers' | 'store' | 'product';
  targetId: string;
  startsAt: string;
  endsAt: string;
  frequency: 'once' | 'daily' | 'every_open';
  audience: LaunchPopupAudience;
};

export const EVERYONE: LaunchPopupAudience = {
  segment: 'all',
  lastOrderMin: null,
  lastOrderMax: null,
  inactiveDays: null,
  zoneIds: [],
  locationText: '',
};

const MAX_POPUPS = 20;
const KEYS = ['title', 'priority', 'enabled', 'imageUrl', 'targetType', 'targetId', 'startsAt', 'endsAt', 'frequency', 'audience'];
const AUDIENCE_KEYS = ['segment', 'lastOrderMin', 'lastOrderMax', 'inactiveDays', 'zoneIds', 'locationText'];

function imageUrl(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > 2000) throw new Error('اختر صورة للنافذة.');
  if (raw.startsWith('/')) return raw;
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('رابط الصورة غير صالح.'); }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('استخدم رابط صورة يبدأ بـ https.');
  }
  return raw;
}

function optionalNumber(value: unknown, label: string, max: number, integer = false): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > max || (integer && !Number.isInteger(number))) {
    throw new Error(`${label} غير صالح.`);
  }
  return number;
}

function validateAudience(input: any): LaunchPopupAudience {
  if (input === undefined || input === null) return { ...EVERYONE };
  if (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !AUDIENCE_KEYS.includes(key))) {
    throw new Error('شروط الجمهور غير صالحة.');
  }
  const segment = input.segment ?? 'all';
  if (!['all', 'guest', 'new', 'customers'].includes(segment)) throw new Error('اختر فئة العملاء.');
  const lastOrderMin = optionalNumber(input.lastOrderMin, 'أقل قيمة لآخر طلب', 100000);
  const lastOrderMax = optionalNumber(input.lastOrderMax, 'أعلى قيمة لآخر طلب', 100000);
  const inactiveDays = optionalNumber(input.inactiveDays, 'عدد أيام الغياب', 365, true);
  if (segment !== 'customers' && (lastOrderMin !== null || lastOrderMax !== null || inactiveDays !== null)) {
    throw new Error('قيمة آخر طلب وأيام الغياب تخص العملاء الذين طلبوا من قبل فقط.');
  }
  if (lastOrderMin !== null && lastOrderMax !== null && lastOrderMin > lastOrderMax) {
    throw new Error('أقل قيمة لآخر طلب يجب ألا تزيد عن أعلاها.');
  }
  if (inactiveDays !== null && inactiveDays < 1) throw new Error('أيام الغياب تبدأ من يوم واحد.');
  const zoneIds = input.zoneIds ?? [];
  if (!Array.isArray(zoneIds) || zoneIds.length > 20 || zoneIds.some((id: unknown) => typeof id !== 'string' || !/^[\w.-]{1,64}$/.test(id))) {
    throw new Error('مناطق التوصيل المختارة غير صالحة.');
  }
  const locationText = typeof input.locationText === 'string' ? input.locationText.trim() : '';
  if (input.locationText !== undefined && typeof input.locationText !== 'string') throw new Error('نص الموقع غير صالح.');
  if (locationText.length > 80) throw new Error('نص الموقع طويل، اكتب 80 حرفًا على الأكثر.');
  return { segment, lastOrderMin, lastOrderMax, inactiveDays, zoneIds: [...new Set<string>(zoneIds)], locationText };
}

/** Validates the dashboard form. A new id on every save shows the popup
 * again, even to customers who closed the previous one. */
export function validateLaunchPopupInput(input: any, now = Date.now()): LaunchPopup {
  if (!input || typeof input !== 'object' || Object.keys(input).some(key => !KEYS.includes(key))) {
    throw new Error('حقول النافذة غير صالحة.');
  }
  if (typeof input.enabled !== 'boolean') throw new Error('حدد إن كانت النافذة مفعّلة.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length > 60) throw new Error('اسم النافذة طويل، اكتب 60 حرفًا على الأكثر.');
  const priority = optionalNumber(input.priority, 'الأولوية', 100, true) ?? 0;
  if (!['none', 'offers', 'store', 'product'].includes(input.targetType)) {
    throw new Error('اختر ما يفتح عند الضغط على النافذة.');
  }
  const targetId = typeof input.targetId === 'string' ? input.targetId.trim() : '';
  if ((input.targetType === 'store' || input.targetType === 'product') && !/^[\w.-]{1,128}$/.test(targetId)) {
    throw new Error(input.targetType === 'store' ? 'اختر المتجر.' : 'اختر المنتج.');
  }
  if (!['once', 'daily', 'every_open'].includes(input.frequency)) {
    throw new Error('اختر عدد مرات الظهور.');
  }
  const startsAt = typeof input.startsAt === 'string' && input.startsAt ? input.startsAt : new Date(now).toISOString();
  const endsAt = typeof input.endsAt === 'string' && input.endsAt ? input.endsAt : new Date(now + 7 * 86400000).toISOString();
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('موعد انتهاء النافذة يجب أن يلي بدايتها.');
  }
  return {
    id: `popup-${now}`,
    title: title || 'نافذة بدون اسم',
    priority,
    enabled: input.enabled,
    imageUrl: imageUrl(input.imageUrl),
    targetType: input.targetType,
    targetId: input.targetType === 'store' || input.targetType === 'product' ? targetId : '',
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    frequency: input.frequency,
    audience: validateAudience(input.audience),
  };
}

/** The saved popups, with the single popup of the first version moved into
 * the list as an "everyone" popup. */
export function launchPopupList(content: any): LaunchPopup[] {
  if (Array.isArray(content?.launchPopups)) return content.launchPopups;
  const legacy = content?.launchPopup;
  if (legacy && typeof legacy === 'object' && legacy.id) {
    return [{ title: 'نافذة الفتح', priority: 0, audience: { ...EVERYONE }, ...legacy }];
  }
  return [];
}

/** Adds a popup, or replaces the one with replaceId, in app content. Its
 * image joins the gallery. Mutates and returns the content. */
export function saveLaunchPopupInto(content: any, input: any, replaceId?: unknown, now = Date.now()) {
  const popup = validateLaunchPopupInput(input, now);
  const list = launchPopupList(content).filter(item => item.id !== replaceId);
  if (list.length >= MAX_POPUPS) throw new Error(`الحد الأقصى ${MAX_POPUPS} نافذة. احذف نافذة قديمة أولًا.`);
  content.launchPopups = [popup, ...list];
  delete content.launchPopup;
  content.gallery = Array.isArray(content.gallery) ? content.gallery : [];
  if (!content.gallery.some((g: any) => g.url === popup.imageUrl)) {
    content.gallery.unshift({ id: `gal-${now}`, title: popup.title, url: popup.imageUrl, addedAt: new Date(now).toISOString() });
  }
  return popup;
}

export function deleteLaunchPopupFrom(content: any, id: unknown) {
  const list = launchPopupList(content);
  if (!list.some(item => item.id === id)) throw new Error('النافذة غير موجودة.');
  content.launchPopups = list.filter(item => item.id !== id);
  delete content.launchPopup;
}

/** The popup when it is switched on and inside its dates, else null. */
export function activeLaunchPopup(popup: any, now = Date.now()): LaunchPopup | null {
  if (!popup || popup.enabled !== true || typeof popup.imageUrl !== 'string' || !popup.imageUrl) return null;
  const start = Date.parse(popup.startsAt), end = Date.parse(popup.endsAt);
  return Number.isFinite(start) && Number.isFinite(end) && start <= now && now <= end ? popup : null;
}

export type LaunchPopupStatus = 'live' | 'scheduled' | 'ended' | 'off';

export function launchPopupStatus(popup: LaunchPopup, now = Date.now()): LaunchPopupStatus {
  if (!popup.enabled) return 'off';
  if (Date.parse(popup.startsAt) > now) return 'scheduled';
  if (Date.parse(popup.endsAt) < now) return 'ended';
  return 'live';
}

/** The audience in plain words for the dashboard list. */
export function describeAudience(audience: LaunchPopupAudience | undefined, zoneNames: Record<string, string> = {}): string {
  const a = audience || EVERYONE;
  const parts: string[] = [];
  parts.push({ all: 'كل العملاء', guest: 'الزوار غير المسجلين', new: 'العملاء الجدد بدون طلبات', customers: 'العملاء الذين طلبوا من قبل' }[a.segment]);
  if (a.lastOrderMin !== null && a.lastOrderMax !== null) parts.push(`آخر طلب من ${a.lastOrderMin} إلى ${a.lastOrderMax} ج.م`);
  else if (a.lastOrderMin !== null) parts.push(`آخر طلب ${a.lastOrderMin} ج.م أو أكثر`);
  else if (a.lastOrderMax !== null) parts.push(`آخر طلب حتى ${a.lastOrderMax} ج.م`);
  if (a.inactiveDays !== null) parts.push(`لم يطلبوا منذ ${a.inactiveDays} يومًا أو أكثر`);
  if (a.zoneIds.length) parts.push(`في ${a.zoneIds.map(id => zoneNames[id] || id).join(' أو ')}`);
  if (a.locationText) parts.push(`موقعهم يحتوي «${a.locationText}»`);
  return parts.join('، ');
}
