// Shared by the server handler and the dashboard's direct Supabase path.
// Two things an admin may put on the customer's home page, both kept in
// app_content.content: a one-line announcement with dates, and a list of
// chosen stores in the admin's own order.

export type AnnouncementTone = 'info' | 'warning' | 'offer';

export type HomeAnnouncement = {
  id: string;
  enabled: boolean;
  text: string;
  tone: AnnouncementTone;
  targetType: 'none' | 'offers' | 'store';
  targetId: string;
  startsAt: string;
  endsAt: string;
};

export type HomeStoreList = {
  enabled: boolean;
  title: string;
  storeIds: string[];
};

export const ANNOUNCEMENT_MAX = 100;
export const STORE_LIST_TITLE_MAX = 30;
export const STORE_LIST_MAX = 20;

const ANNOUNCEMENT_KEYS = ['enabled', 'text', 'tone', 'targetType', 'targetId', 'startsAt', 'endsAt'];
const STORE_LIST_KEYS = ['enabled', 'title', 'storeIds'];
const ID = /^[\w.-]{1,128}$/;

function onlyKeys(input: any, keys: string[]) {
  return Boolean(input) && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every(key => keys.includes(key));
}

const oneLine = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** Saves the announcement in the content. A new id on every save shows it
 * again to customers who closed the previous one. Mutates the content. */
export function saveAnnouncementInto(content: any, input: any, now = Date.now()): HomeAnnouncement {
  if (!onlyKeys(input, ANNOUNCEMENT_KEYS)) throw new Error('حقول الإعلان غير صالحة.');
  if (typeof input.enabled !== 'boolean') throw new Error('حدد إن كان الإعلان مفعّلًا.');
  const text = oneLine(input.text);
  if (!text) throw new Error('اكتب نص الإعلان.');
  if (text.length > ANNOUNCEMENT_MAX) throw new Error(`نص الإعلان طويل، اكتب ${ANNOUNCEMENT_MAX} حرف على الأكثر.`);
  if (!['info', 'warning', 'offer'].includes(input.tone)) throw new Error('اختر نوع الإعلان.');
  if (!['none', 'offers', 'store'].includes(input.targetType)) throw new Error('اختر ما يفتح عند الضغط على الإعلان.');
  const targetId = input.targetType === 'store' ? oneLine(input.targetId) : '';
  if (input.targetType === 'store' && !ID.test(targetId)) throw new Error('اختر المتجر.');
  const start = Date.parse(input.startsAt), end = Date.parse(input.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('حدد موعد بداية الإعلان ونهايته.');
  if (end <= start) throw new Error('موعد انتهاء الإعلان يجب أن يلي بدايته.');
  content.announcement = {
    id: `announcement-${now}`,
    enabled: input.enabled,
    text,
    tone: input.tone,
    targetType: input.targetType,
    targetId,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
  } satisfies HomeAnnouncement;
  return content.announcement;
}

/** Saves the chosen stores in the content, in the order given. Mutates it. */
export function saveStoreListInto(content: any, input: any): HomeStoreList {
  if (!onlyKeys(input, STORE_LIST_KEYS)) throw new Error('حقول قائمة المتاجر غير صالحة.');
  if (typeof input.enabled !== 'boolean') throw new Error('حدد إن كانت القائمة مفعّلة.');
  const title = oneLine(input.title);
  if (title.length > STORE_LIST_TITLE_MAX) throw new Error(`عنوان القائمة طويل، اكتب ${STORE_LIST_TITLE_MAX} حرف على الأكثر.`);
  if (!Array.isArray(input.storeIds) || input.storeIds.some((id: unknown) => typeof id !== 'string' || !ID.test(id))) {
    throw new Error('المتاجر المختارة غير صالحة.');
  }
  const storeIds = [...new Set<string>(input.storeIds)];
  if (storeIds.length > STORE_LIST_MAX) throw new Error(`الحد الأقصى ${STORE_LIST_MAX} متجر في القائمة.`);
  if (input.enabled && !title) throw new Error('اكتب عنوان القائمة.');
  if (input.enabled && !storeIds.length) throw new Error('اختر متجرًا واحدًا على الأقل.');
  content.storeList = { enabled: input.enabled, title, storeIds } satisfies HomeStoreList;
  return content.storeList;
}

export type AnnouncementStatus = 'live' | 'scheduled' | 'ended' | 'off';

export function announcementStatus(item: HomeAnnouncement, now = Date.now()): AnnouncementStatus {
  if (!item.enabled) return 'off';
  if (Date.parse(item.startsAt) > now) return 'scheduled';
  return Date.parse(item.endsAt) <= now ? 'ended' : 'live';
}
