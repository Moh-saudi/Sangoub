import { sendOrderInvoiceEmail } from '../orderInvoiceEmail.ts';
import { operationIdentity } from '../operations.ts';
import { requireAdmin, AdminError, adminError } from '../adminRequest.ts';
import { personSearch, splitAudiences, type RoleAudience } from '../notificationAudience.ts';
import { describePushFailures, pushFailureRecord, type PushFailure } from '../pushFailures.ts';
import { mobileCors } from '../mobileCors.ts';
import { firebaseMessagingService } from '../firebaseAdmin.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { appRingsUntilAnswered, canSendCustomerPush, customerNotificationDelivery, recipientNotificationData, ringingMessage, phonesByLastUse, ringsUntilAnswered, withCollapseId } from '../customerNotificationDelivery.ts';
import { unsubscribeHeaders, unsubscribeSecret, unsubscribeUrl, withoutUnsubscribed } from '../emailUnsubscribe.ts';
import {
  buildSangoubNotificationEmailHtml,
  buildSangoubEmailText,
  getResendFromAddress,
  isResendConfigured,
  normalizeValidEmail,
  sendResendEmails,
  type SendResendEmailsResult,
} from '../resendEmail.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const audiences = ['all', 'clients', 'couriers', 'stores', 'single'] as const;
const types = ['promo', 'operational', 'alert', 'general'] as const;
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.el7lm.sangoub';
const appOrigin = process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://sangoub.el7lm.com');
const AUDIENCE_LABELS: Record<(typeof audiences)[number], string> = {
  all: 'الجميع',
  clients: 'العملاء',
  couriers: 'المناديب',
  stores: 'المتاجر',
  single: 'مستخدم محدد',
};
const TYPE_LABELS: Record<(typeof types)[number], string> = {
  promo: 'عروض وتخفيضات',
  operational: 'تنبيه تشغيلي',
  alert: 'إشعار عاجل',
  general: 'إعلان عام',
};
function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

function notificationWebLink(screen: string, targetId?: string) {
  if (screen === 'app_update') return PLAY_STORE_URL;
  const path = screen === 'offers'
    ? '/offers'
    : screen === 'merchant-orders'
      ? '/merchant/orders'
      : screen === 'courier-tasks'
        ? '/courier'
    : screen === 'orders'
      ? '/my-orders'
      : screen === 'store' && targetId
        ? `/stores/${encodeURIComponent(targetId)}`
        : '/';
  return new URL(path, appOrigin).href;
}

function notificationCtaLabel(screen: string): string {
  switch (screen) {
    case 'app_update':
      return 'تحديث تطبيق سنجوب';
    case 'offers':
      return 'تصفح العروض والخصومات';
    case 'orders':
      return 'متابعة طلباتك على سنجوب';
    case 'store':
      return 'زيارة المتجر الآن';
    case 'courier-tasks':
      return 'فتح بوابة المندوب';
    case 'merchant-orders':
      return 'فتح لوحة التاجر';
    default:
      return 'فتح منصة سنجوب';
  }
}

function parseExtraEmails(raw: unknown): string[] {
  const items: string[] = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ''))
    : typeof raw === 'string'
      ? raw.split(/[\s,;،]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of items) {
    const valid = normalizeValidEmail(candidate);
    if (valid && !seen.has(valid)) {
      seen.add(valid);
      out.push(valid);
      if (out.length >= 50) break;
    }
  }
  return out;
}

async function fetchAllRows(queryForRange: (from: number, to: number) => any): Promise<any[]> {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await queryForRange(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

async function audienceUserIds(admin: any, audience: string, targetUid?: string): Promise<string[]> {
  if (audience === 'single') {
    if (!targetUid || !UUID.test(targetUid)) throw new AdminError(400, 'معرّف المستخدم المستهدف غير صالح.');
    const { data, error } = await admin.from('profiles').select('id').eq('id', targetUid).maybeSingle();
    if (error) throw error;
    if (!data) throw new AdminError(404, 'حساب المستخدم المستهدف غير موجود.');
    return [data.id];
  }

  const profiles = await fetchAllRows((from, to) => admin.from('profiles').select('id,role').order('id').range(from, to));
  if (audience === 'all') return [...new Set<string>(profiles.map(profile => profile.id))];
  const assignments = await fetchAllRows((from, to) => admin
    .from('user_roles').select('user_id,role_id').order('id').range(from, to));
  return [...splitAudiences(profiles, assignments)[audience as RoleAudience]];
}

/** Up to 20 accounts matching a name or a phone, with their active phones. */
async function findPeople(input: any, res: any) {
  const search = personSearch(input.query);
  if (!search) return res.status(200).json({ ok: true, people: [] });
  const admin = supabaseAdminClient();
  const query = admin.from('profiles').select('id,full_name,phone,role');
  const { data, error } = await (search.phone ? query.ilike('phone', search.phone) : query.ilike('full_name', search.name!))
    .order('full_name').limit(20);
  if (error) throw new AdminError(503, 'تعذر البحث عن الحسابات. أعد المحاولة.');
  const ids = (data || []).map(row => row.id);
  const devices = new Map<string, number>();
  if (ids.length) {
    const { data: rows, error: deviceError } = await admin.from('notification_devices')
      .select('user_id').eq('enabled', true).in('user_id', ids);
    if (deviceError) throw new AdminError(503, 'تعذر قراءة أجهزة الحسابات. أعد المحاولة.');
    for (const row of rows || []) devices.set(row.user_id, (devices.get(row.user_id) || 0) + 1);
  }
  return res.status(200).json({
    ok: true,
    people: (data || []).map(row => ({
      id: row.id, name: row.full_name || 'بدون اسم', phone: row.phone || '', role: row.role || '', devices: devices.get(row.id) || 0,
    })),
  });
}

interface AudienceBucket {
  userIds: string[];
  users: number;
  pushDevices: number;
  emails: number;
  emailList: string[];
}

async function fetchAudienceDirectory(admin: any, actorUid: string): Promise<Record<(typeof audiences)[number], AudienceBucket>> {
  const [profiles, assignments, devices, authUsersResult] = await Promise.all([
    fetchAllRows((from, to) => admin.from('profiles').select('id,role,email').range(from, to)),
    fetchAllRows((from, to) => admin.from('user_roles').select('user_id,role_id').range(from, to)),
    fetchAllRows((from, to) =>
      admin.from('notification_devices').select('id,user_id').eq('enabled', true).range(from, to)
    ).catch(() => [] as any[]),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }).catch(() => ({ data: { users: [] } })),
  ]);

  const emailByUserId = new Map<string, string>();
  for (const authUser of authUsersResult?.data?.users || []) {
    const email = normalizeValidEmail(authUser?.email);
    if (authUser?.id && email) emailByUserId.set(authUser.id, email);
  }
  for (const profile of profiles || []) {
    if (profile?.id && !emailByUserId.has(profile.id)) {
      const email = normalizeValidEmail(profile.email);
      if (email) emailByUserId.set(profile.id, email);
    }
  }

  const deviceCountByUserId = new Map<string, number>();
  for (const device of devices || []) {
    if (device?.user_id) {
      deviceCountByUserId.set(device.user_id, (deviceCountByUserId.get(device.user_id) || 0) + 1);
    }
  }

  const sets: Record<(typeof audiences)[number], Set<string>> = {
    ...splitAudiences(profiles, assignments),
    all: new Set<string>(profiles.map((profile: any) => profile.id).filter(Boolean)),
    single: new Set<string>(actorUid ? [actorUid] : []),
  };

  const summarize = (userSet: Set<string>): AudienceBucket => {
    const userIds = [...userSet];
    let pushDevices = 0;
    const seenEmails = new Set<string>();
    const emailList: string[] = [];
    for (const uid of userIds) {
      pushDevices += deviceCountByUserId.get(uid) || 0;
      const email = emailByUserId.get(uid);
      if (email && !seenEmails.has(email)) {
        seenEmails.add(email);
        emailList.push(email);
      }
    }
    return {
      userIds,
      users: userIds.length,
      pushDevices,
      emails: emailList.length,
      emailList,
    };
  };

  return {
    all: summarize(sets.all),
    clients: summarize(sets.clients),
    couriers: summarize(sets.couriers),
    stores: summarize(sets.stores),
    single: summarize(sets.single),
  };
}

async function registerDevice(req: any, res: any) {
  const { actor, verified } = await operationIdentity(req);
  if (!verified) throw new AdminError(403, 'أكد بريدك أو هاتفك قبل تفعيل إشعارات الجهاز.');
  const { token, platform, muted } = req.body || {};
  if (typeof token !== 'string' || token.length < 20 || token.length > 2048 || !['android', 'ios', 'web'].includes(platform))
    throw new AdminError(400, 'بيانات جهاز الإشعارات غير صالحة.');

  const admin = supabaseAdminClient();
  const { data: profile, error: profileError } = await admin.from('profiles').select('id').eq('id', actor.uid).maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new AdminError(409, 'أكمل ملف الحساب أولًا.');

  const now = new Date().toISOString();
  const { error } = await admin.from('notification_devices').upsert({
    user_id: actor.uid,
    token,
    platform,
    enabled: true,
    ...(typeof muted === 'boolean' ? { muted } : {}),
    last_seen_at: now,
    updated_at: now,
  }, { onConflict: 'token' });
  if (error) throw error;
  return res.status(200).json({ ok: true });
}

async function unregisterDevice(req: any, res: any) {
  const { actor, verified } = await operationIdentity(req);
  if (!verified) throw new AdminError(403, 'أكد بريدك أو هاتفك قبل تعديل أجهزة الإشعارات.');
  const { token } = req.body || {};
  if (typeof token !== 'string' || token.length < 20 || token.length > 2048)
    throw new AdminError(400, 'رمز جهاز الإشعارات غير صالح.');
  const { error } = await supabaseAdminClient()
    .from('notification_devices')
    .update({ enabled: false, updated_at: new Date().toISOString() })
    .eq('user_id', actor.uid)
    .eq('token', token);
  if (error) throw error;
  return res.status(200).json({ ok: true });
}

async function userInbox(req: any, res: any) {
  const { actor, verified } = await operationIdentity(req);
  if (!verified) throw new AdminError(403, 'أكد بريدك أو هاتفك لعرض إشعارات الحساب.');
  const action = req.body?.action;
  const admin = supabaseAdminClient();

  if (action === 'inbox') {
    const [{ data, error }, { count, error: countError }] = await Promise.all([
      admin.from('notifications')
        .select('id,title,body,type,data,is_read,created_at,target_screen,image_url')
        .eq('user_id', actor.uid)
        .order('created_at', { ascending: false })
        .limit(100),
      admin.from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', actor.uid)
        .eq('is_read', false),
    ]);
    if (error || countError) throw error || countError;
    return res.status(200).json({
      ok: true,
      unreadCount: count || 0,
      notifications: (data || []).map((row: any) => ({
        ...row,
        targetScreen: row.target_screen,
        imageUrl: row.image_url,
        createdAt: row.created_at,
      })),
    });
  }

  if (action === 'mark-read') {
    const id = req.body?.id;
    if (typeof id !== 'string' || !UUID.test(id)) throw new AdminError(400, 'معرّف الإشعار غير صالح.');
    const { error } = await admin.from('notifications')
      .update({ is_read: true })
      .eq('id', id)
      .eq('user_id', actor.uid);
    if (error) throw error;
    return res.status(200).json({ ok: true });
  }

  if (action === 'mark-all-read') {
    const { error } = await admin.from('notifications')
      .update({ is_read: true })
      .eq('user_id', actor.uid)
      .eq('is_read', false);
    if (error) throw error;
    return res.status(200).json({ ok: true });
  }

  throw new AdminError(400, 'عملية الإشعارات غير معروفة.');
}

async function listCampaigns(res: any) {
  const { data, error } = await supabaseAdminClient()
    .from('notification_campaigns')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  const notifications = (data || []).map((row: any) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    audience: row.audience,
    type: row.type,
    targetScreen: row.target_screen,
    targetId: row.target_id,
    targetUid: row.target_uid,
    imageUrl: row.image_url,
    senderEmail: row.sender_email,
    recipientCount: row.recipient_count,
    fcmDeliveryStatus: row.fcm_delivery_status,
    status: row.status,
    createdAt: row.created_at,
    successCount: row.success_count,
    failureCount: row.failure_count,
    fcmError: row.fcm_error,
    channels: Array.isArray(row.channels) ? row.channels : ['push'],
    emailRecipientCount: row.email_recipient_count ?? 0,
    emailSentCount: row.email_sent_count ?? 0,
    emailFailedCount: row.email_failed_count ?? 0,
    emailDeliveryStatus: row.email_delivery_status ?? 'not_requested',
    emailError: row.email_error ?? null,
  }));
  return res.status(200).json({ ok: true, notifications });
}

export interface PushOptions {
  title: string;
  body: string;
  type?: string;
  targetScreen?: string;
  targetId?: string;
  imageUrl?: string | null;
  campaignId?: string;
  data?: Record<string, string>;
  /** Stays on the screen, vibrates and replaces itself, for requests the
   * recipient must answer within a minute (in the browser). */
  urgent?: boolean;
  /** Rings an Android phone until answered; only for apps that can show it. */
  ring?: boolean;
  /** A later message with the same id takes this one's place on an iPhone. */
  collapseId?: string;
}

export async function sendCustomerOrderStage(
  orderId: string,
  stage: 'received' | 'preparing' | 'ready' | 'with_courier' | 'delivered' | 'cancelled',
) {
  const { data, error } = await supabaseAdminClient()
    .rpc('claim_sangoub_customer_order_push', { p_order_id: orderId, p_stage: stage })
    .maybeSingle<{ recipient_id: string; message_title: string; message_body: string }>();
  if (error) throw error;
  if (!data) return;
  // The claim succeeds once per order and stage, so the invoice goes once.
  const invoice = stage === 'delivered'
    ? sendOrderInvoiceEmail(orderId).catch((invoiceError) => {
      console.warn('Invoice email failed:', invoiceError?.message || invoiceError);
      return 'failed' as const;
    })
    : null;
  const push = await sendPushToUsers([data.recipient_id], {
    title: data.message_title,
    body: data.message_body,
    type: 'operational',
    targetScreen: 'track',
    targetId: orderId,
    data: { orderId, customerOrderStage: stage },
  }, { inboxAlreadyRecorded: true });
  if (invoice) await invoice;
  return push;
}

export async function sendPushToUsers(
  userIds: string[],
  options: PushOptions,
  {
    inboxAlreadyRecorded = false,
    /** Only the phone each person used last; an older one when that one is gone. */
    lastPhoneOnly = false,
    /** Leaves out the phones that are still ringing from the first message. */
    skipRinging = false,
  } = {},
) {
  if (!userIds.length) return { successCount: 0, failureCount: 0, recipientCount: 0, deviceCount: 0, fcmDeliveryStatus: 'recorded_only' };
  const admin = supabaseAdminClient();
  const cleanTitle = options.title.trim().slice(0, 120);
  const cleanBody = options.body.trim().slice(0, 500);
  const type = options.type || 'operational';
  const targetScreen = options.targetScreen || 'home';
  const targetId = options.targetId;
  const cleanImageUrl = options.imageUrl || null;

  const dataPayload: Record<string, string> = {
    type,
    screen: targetScreen,
    ...(targetId ? { targetId } : {}),
    ...(options.campaignId ? { campaignId: options.campaignId } : {}),
    ...(options.data || {}),
  };

  // 1. Store one in-app inbox row per recipient in Supabase
  for (const userChunk of inboxAlreadyRecorded ? [] : chunk(userIds, 500)) {
    const rows = userChunk.map((userId) => ({
      user_id: userId,
      ...(options.campaignId ? { campaign_id: options.campaignId } : {}),
      title: cleanTitle,
      body: cleanBody,
      type,
      data: recipientNotificationData(dataPayload, userId),
      target_screen: targetScreen,
      image_url: cleanImageUrl,
      is_read: false,
    }));
    const { error } = await admin.from('notifications').insert(rows);
    if (error) throw error;
  }

  // 2. Fetch device FCM tokens
  let devices: Array<{ id: string; user_id: string; token: string; platform: string; muted: boolean; last_seen_at: string | null }> = [];
  try {
    for (const userChunk of chunk(userIds, 500)) {
      devices.push(...await fetchAllRows((from, to) => admin
        .from('notification_devices')
        .select('id,user_id,token,platform,muted,last_seen_at')
        .eq('enabled', true)
        .in('user_id', userChunk)
        .range(from, to)));
    }
  } catch {
    console.warn('Could not fetch notification devices.');
    return {
      successCount: 0, failureCount: 0, recipientCount: userIds.length,
      deviceCount: 0, fcmDeliveryStatus: 'failed', fcmError: 'تعذر استرجاع أجهزة الإشعارات.',
    };
  }

  const rings = (device: typeof devices[number]) => ringsUntilAnswered({
    ring: options.ring, targetScreen, platform: device.platform, muted: device.muted === true,
  });
  devices = devices.filter((device) => canSendCustomerPush(type, device.platform));
  // With lastPhoneOnly the older phones wait here, in case the newest is gone.
  const spare = new Map<string, typeof devices>();
  if (lastPhoneOnly) {
    devices = phonesByLastUse(devices).map(([first, ...others]) => {
      spare.set(first.user_id, others);
      return first;
    });
  }
  if (skipRinging) devices = devices.filter((device) => !rings(device));
  if (!devices.length) {
    return { successCount: 0, failureCount: 0, recipientCount: userIds.length, deviceCount: 0, fcmDeliveryStatus: 'recorded_only' };
  }

  // 3. Send via FCM Multicast
  let successCount = 0;
  let failureCount = 0;
  let fcmError: string | null = null;
  const reachedUserIds = new Set<string>();
  const invalidDeviceIds: string[] = [];
  const failures: PushFailure[] = [];

  try {
    const messaging = firebaseMessagingService();
    const waves = chunk(devices, 500);
    for (let batch = waves.shift(); batch; batch = waves.shift()) {
      const sent = batch;
      const response = await messaging.sendEach(sent.map((device) => (rings(device) ? {
        token: device.token,
        ...ringingMessage(cleanTitle, cleanBody, recipientNotificationData(dataPayload, device.user_id)),
      } : {
        token: device.token,
        notification: {
          title: cleanTitle,
          body: cleanBody,
          ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
        },
        data: recipientNotificationData(dataPayload, device.user_id),
        ...withCollapseId(customerNotificationDelivery(type, targetScreen, device.muted === true), options.collapseId),
        webpush: {
          headers: { Urgency: 'high' },
          notification: {
            icon: `${appOrigin}/brand/sangoub-mark-white-256.png`,
            badge: `${appOrigin}/brand/sangoub-mark-white-64.png`,
            tag: options.campaignId ? `sangoub-${options.campaignId}` : options.urgent && targetId ? `sangoub-urgent-${targetId}` : `sangoub-${Date.now()}`,
            ...(options.urgent ? { requireInteraction: true, renotify: true, vibrate: [400, 150, 400, 150, 400] } : {}),
            ...(cleanImageUrl ? { image: cleanImageUrl } : {}),
          },
          fcmOptions: { link: notificationWebLink(targetScreen, targetId) },
        },
      })));
      successCount += response.successCount;
      failureCount += response.failureCount;
      response.responses.forEach((result, index) => {
        const code = result.error?.code || '';
        if (result.success) reachedUserIds.add(sent[index].user_id);
        if (!result.success) failures.push({ platform: sent[index].platform, code, detail: result.error?.message });
        if (!result.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(code))
          invalidDeviceIds.push(sent[index].id);
      });
      const next = response.responses.flatMap((result, index) => {
        const gone = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(result.error?.code || '');
        const older = gone ? spare.get(sent[index].user_id)?.shift() : undefined;
        return older ? [older] : [];
      });
      if (next.length) {
        devices = [...devices, ...next];
        waves.push(next);
      }
    }
  } catch (error: any) {
    fcmError = error?.message || 'تعذر الاتصال بخدمة التنبيهات.';
    failureCount = devices.length - successCount;
  }

  fcmError ??= pushFailureRecord(failures);
  if (failures.length) console.warn('Push failures:', fcmError);

  // 4. Disable invalid tokens
  if (invalidDeviceIds.length) {
    try {
      await admin.from('notification_devices')
        .update({ enabled: false, updated_at: new Date().toISOString() })
        .in('id', invalidDeviceIds);
    } catch {}
  }

  const fcmDeliveryStatus = devices.length === 0
    ? 'recorded_only'
    : successCount === devices.length
      ? 'delivered'
      : successCount > 0
        ? 'partial'
        : 'failed';

  return { successCount, failureCount, recipientCount: userIds.length, deviceCount: devices.length, fcmDeliveryStatus, fcmError, failureText: describePushFailures(failures),
    // Who has a phone registered, and whose phone the message reached.
    deviceUserIds: [...new Set(devices.map(device => device.user_id))], reachedUserIds: [...reachedUserIds] };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (mobileCors(req, res)) return;

  try {
    if (req.method === 'POST' && req.body?.action === 'register-token') return await registerDevice(req, res);
    if (req.method === 'POST' && req.body?.action === 'unregister-token') return await unregisterDevice(req, res);
    if (req.method === 'POST' && ['inbox', 'mark-read', 'mark-all-read'].includes(req.body?.action)) return await userInbox(req, res);

    const { actor } = await requireAdmin(req);
    const resendApiKey = String(req.env?.RESEND_API_KEY || process.env.RESEND_API_KEY || '').trim();
    const resendFromEmail = getResendFromAddress(
      typeof req.env?.RESEND_FROM_EMAIL === 'string'
        ? req.env.RESEND_FROM_EMAIL
        : process.env.RESEND_FROM_EMAIL
    );
    if (req.method === 'GET' || (req.method === 'POST' && req.body?.action === 'list'))
      return await listCampaigns(res);

    if (req.method === 'POST' && req.body?.action === 'find-person') return await findPeople(req.body, res);

    if (req.method === 'POST' && req.body?.action === 'stats') {
      const admin = supabaseAdminClient();
      const directory = await fetchAudienceDirectory(admin, actor.uid);
      return res.status(200).json({
        ok: true,
        pushProviderConfigured: Boolean(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY),
        emailProviderConfigured: isResendConfigured(resendApiKey),
        resendFromEmail,
        audiences: {
          all: { users: directory.all.users, pushDevices: directory.all.pushDevices, emails: directory.all.emails },
          clients: { users: directory.clients.users, pushDevices: directory.clients.pushDevices, emails: directory.clients.emails },
          couriers: { users: directory.couriers.users, pushDevices: directory.couriers.pushDevices, emails: directory.couriers.emails },
          stores: { users: directory.stores.users, pushDevices: directory.stores.pushDevices, emails: directory.stores.emails },
          single: { users: directory.single.users, pushDevices: directory.single.pushDevices, emails: directory.single.emails },
        },
      });
    }

    if (req.method === 'POST' && req.body?.action === 'test-email') {
      const input = req.body || {};
      const targetEmail = normalizeValidEmail(input.toEmail) || normalizeValidEmail(actor.email);
      if (!targetEmail) {
        throw new AdminError(400, 'لا يوجد بريد إلكتروني صالح لإرسال الرسالة التجريبية إليه.');
      }
      if (!isResendConfigured(resendApiKey)) {
        throw new AdminError(400, 'مفتاح Resend (RESEND_API_KEY) غير مضاف بعد في أسرار Cloudflare Workers.');
      }
      const cleanTitle = (typeof input.title === 'string' && input.title.trim()
        ? input.title.trim()
        : 'تجربة إشعارات سنجوب عبر البريد الإلكتروني'
      ).slice(0, 120);
      const cleanBody = (typeof input.body === 'string' && input.body.trim()
        ? input.body.trim()
        : 'تم ربط مركز الإشعارات الموحد بنجاح مع حساب Resend لإرسال الرسائل والتحديثات مباشرة إلى البريد الإلكتروني.'
      ).slice(0, 500);
      const targetScreen = typeof input.targetScreen === 'string' ? input.targetScreen : 'home';
      const ctaUrl = notificationWebLink(targetScreen, typeof input.targetId === 'string' ? input.targetId : undefined);
      const ctaLabel = notificationCtaLabel(targetScreen);
      const html = buildSangoubNotificationEmailHtml({
        title: cleanTitle,
        body: cleanBody,
        ctaLabel,
        ctaUrl,
        imageUrl: typeof input.imageUrl === 'string' ? input.imageUrl : null,
        typeLabel: 'رسالة تجريبية',
        appOrigin,
      });
      const text = buildSangoubEmailText(cleanTitle, cleanBody, ctaLabel, ctaUrl);
      const result = await sendResendEmails({
        recipients: [targetEmail],
        subject: `[تجربة سنجوب] ${cleanTitle}`,
        html,
        text,
        from: resendFromEmail,
        apiKey: resendApiKey,
        replyTo: actor.email,
      });
      if (result.failed > 0 || !result.sent) {
        throw new AdminError(502, `تعذر إرسال البريد التجريبي عبر Resend: ${result.error || 'خطأ غير معروف'}`);
      }
      return res.status(200).json({
        ok: true,
        targetEmail,
        ...result,
        message: `تم إرسال رسالة تجريبية بنجاح إلى ${targetEmail} عبر Resend.`,
      });
    }

    if (req.method === 'POST' && req.body?.action === 'test-courier-push') {
      const input = req.body || {};
      const courierId = typeof input.courierId === 'string' ? input.courierId.trim() : '';
      if (!UUID.test(courierId)) {
        throw new AdminError(400, 'معرّف المندوب غير صالح.');
      }
      const admin = supabaseAdminClient();
      const [{ data: profile, error: profileError }, { data: deviceRows, error: deviceError }, { data: presence }, { data: activeOrder }] = await Promise.all([
        admin.from('profiles').select('id,full_name').eq('id', courierId).maybeSingle(),
        admin.from('notification_devices').select('platform,muted').eq('user_id', courierId).eq('enabled', true),
        admin.from('courier_presence').select('app_version').eq('courier_id', courierId).maybeSingle(),
        admin.from('orders')
          .select('id,order_number')
          .eq('courier_id', courierId)
          .in('status', ['accepted', 'preparing', 'ready', 'assigned', 'picked_up', 'with_courier'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (profileError) throw new AdminError(503, 'تعذر قراءة بيانات المندوب.');
      if (!profile) throw new AdminError(404, 'حساب المندوب غير موجود.');
      if (deviceError) throw new AdminError(503, 'تعذر قراءة أجهزة المندوب.');

      const activeDevices = Array.isArray(deviceRows) ? deviceRows : [];
      const summary = {
        total: activeDevices.length,
        android: activeDevices.filter((d: any) => d.platform === 'android').length,
        ios: activeDevices.filter((d: any) => d.platform === 'ios').length,
        web: activeDevices.filter((d: any) => d.platform === 'web').length,
        muted: activeDevices.filter((d: any) => d.muted === true).length,
      };

      if (summary.total === 0) {
        return res.status(200).json({
          ok: false,
          courierName: profile.full_name || 'مندوب سنجوب',
          devices: summary,
          appVersion: presence?.app_version || null,
          ringMode: false,
          successCount: 0,
          failureCount: 0,
          fcmDeliveryStatus: 'recorded_only',
          message: 'لا يوجد جهاز مفعّل للإشعارات لهذا المندوب. افتح التطبيق على هاتفه وفعّل «إشعارات هذا الهاتف».',
        });
      }

      const ringMode = Boolean(input.ring) && appRingsUntilAnswered(presence?.app_version);
      const pushResult = await sendPushToUsers([courierId], {
        title: 'اختبار وصول إشعارات سنجوب',
        body: 'إذا وصلك هذا التنبيه والتطبيق مقفول، فنظام الإشعارات والرنين يعمل بنجاح على هذا الهاتف.',
        type: 'operational',
        targetScreen: 'courier-tasks',
        targetId: activeOrder?.id || undefined,
        urgent: true,
        ring: ringMode,
        data: { testPush: 'true', ...(activeOrder?.id ? { orderId: activeOrder.id } : {}) },
      });

      const platformParts: string[] = [];
      if (summary.ios > 0) platformParts.push(`iOS: ${summary.ios}`);
      if (summary.android > 0) platformParts.push(`Android: ${summary.android}`);
      if (summary.web > 0) platformParts.push(`Web: ${summary.web}`);
      const mutedNote = summary.muted > 0 ? ' (تنبيه: الصوت مكتوم داخل إعدادات التطبيق على أحد الأجهزة)' : '';
      const ok = pushResult.successCount > 0;
      const message = ok
        ? `تم إرسال إشعار تجريبي بنجاح إلى ${pushResult.successCount} من ${pushResult.deviceCount} جهاز (${platformParts.join(' · ')})${mutedNote}.`
        : (pushResult.failureText
          ? `لم يصل الإشعار التجريبي إلى ${pushResult.failureText}`
          : pushResult.fcmError || 'تعذر إيصال الإشعار التجريبي للأجهزة المسجّلة.');

      return res.status(200).json({
        ok,
        courierName: profile.full_name || 'مندوب سنجوب',
        devices: summary,
        appVersion: presence?.app_version || null,
        ringMode,
        successCount: pushResult.successCount,
        failureCount: pushResult.failureCount,
        fcmDeliveryStatus: pushResult.fcmDeliveryStatus,
        fcmError: pushResult.fcmError || null,
        targetOrderId: activeOrder?.id || null,
        message,
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const input = req.body || {};
    const {
      title,
      body,
      audience = 'all',
      type = 'general',
      targetScreen = 'home',
      targetId,
      targetUid,
      imageUrl,
      sendPush = true,
      sendEmail = false,
      emailSubject,
      extraEmails,
    } = input;
    const enablePush = Boolean(sendPush);
    const enableEmail = Boolean(sendEmail);
    if (!enablePush && !enableEmail) {
      throw new AdminError(400, 'اختر قناة إرسال واحدة على الأقل (إشعار التطبيق أو البريد الإلكتروني).');
    }
    if (typeof title !== 'string' || !title.trim()) throw new AdminError(400, 'عنوان الإشعار مطلوب.');
    if (typeof body !== 'string' || !body.trim()) throw new AdminError(400, 'نص الإشعار مطلوب.');
    if (!audiences.includes(audience)) throw new AdminError(400, 'الفئة المستهدفة غير صالحة.');
    if (!types.includes(type)) throw new AdminError(400, 'نوع الإشعار غير صالح.');
    if (typeof targetScreen !== 'string' || targetScreen.length > 60) throw new AdminError(400, 'وجهة الإشعار غير صالحة.');
    if (targetId !== undefined && (typeof targetId !== 'string' || targetId.length > 128)) throw new AdminError(400, 'معرّف الوجهة غير صالح.');
    let cleanImageUrl: string | null = null;
    if (imageUrl !== undefined) {
      if (typeof imageUrl !== 'string' || imageUrl.length > 500) throw new AdminError(400, 'رابط صورة الإشعار غير صالح.');
      try {
        const parsed = new URL(imageUrl, appOrigin);
        if (parsed.protocol !== 'https:') throw new Error('insecure-url');
        cleanImageUrl = parsed.href;
      } catch {
        throw new AdminError(400, 'رابط صورة الإشعار يجب أن يكون HTTPS.');
      }
    }

    const cleanTitle = title.trim().slice(0, 120);
    const cleanBody = body.trim().slice(0, 500);
    const cleanEmailSubject = (typeof emailSubject === 'string' && emailSubject.trim() ? emailSubject.trim() : cleanTitle).slice(0, 140);
    const extraEmailList = parseExtraEmails(extraEmails);
    const targetUidValue = audience === 'single' ? targetUid : undefined;
    if (audience === 'single' && (typeof targetUidValue !== 'string' || !UUID.test(targetUidValue)))
      throw new AdminError(400, 'اختر مستخدمًا مستهدفًا صالحًا.');

    const admin = supabaseAdminClient();
    const userIds = await audienceUserIds(admin, audience, targetUidValue);
    const { data: campaign, error: campaignError } = await admin.from('notification_campaigns').insert({
      title: cleanTitle,
      body: cleanBody,
      audience,
      type,
      target_screen: targetScreen || 'home',
      target_id: targetId || null,
      target_uid: targetUidValue || null,
      image_url: cleanImageUrl,
      sender_user_id: actor.uid,
      sender_email: actor.email || '',
      status: 'sending',
      fcm_delivery_status: enablePush ? 'pending' : 'recorded_only',
      recipient_count: userIds.length,
    }).select('id').single();
    if (campaignError || !campaign) throw campaignError || new Error('Campaign insert was not confirmed.');

    let pushResult: Awaited<ReturnType<typeof sendPushToUsers>> = {
      successCount: 0,
      failureCount: 0,
      recipientCount: userIds.length,
      deviceCount: 0,
      fcmDeliveryStatus: 'recorded_only',
      fcmError: undefined,
    };

    if (enablePush) {
      try {
        pushResult = await sendPushToUsers(userIds, {
          title: cleanTitle,
          body: cleanBody,
          type,
          targetScreen,
          targetId,
          imageUrl: cleanImageUrl,
          campaignId: campaign.id,
        });
      } catch (error: any) {
        if (!enableEmail) {
          await admin.from('notification_campaigns').update({
            status: 'failed',
            fcm_delivery_status: 'failed',
            fcm_error: 'تعذر حفظ الإشعار في صندوق المستخدمين.',
          }).eq('id', campaign.id);
          throw error;
        }
        pushResult = {
          successCount: 0,
          failureCount: 0,
          recipientCount: userIds.length,
          deviceCount: 0,
          fcmDeliveryStatus: 'failed',
          fcmError: error?.message || 'تعذر إرسال إشعار Push.',
        };
      }

      // Phones that use the app without signing in follow one topic (included for both `all` and `clients`).
      if (audience === 'all' || audience === 'clients') {
        try {
          await firebaseMessagingService().send({
            topic: 'sangoub_guests',
            notification: {
              title: cleanTitle,
              body: cleanBody,
              ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
            },
            data: {
              type,
              screen: targetScreen || 'home',
              ...(targetId ? { targetId } : {}),
              campaignId: campaign.id,
              audience: 'guests',
            },
            ...customerNotificationDelivery(type, targetScreen || 'home'),
          });
          if (pushResult.fcmDeliveryStatus === 'recorded_only') pushResult = { ...pushResult, fcmDeliveryStatus: 'delivered' };
        } catch (error: any) {
          console.warn('Guest topic send failed:', error?.code || error?.message);
        }
      }
    }

    let emailResult: SendResendEmailsResult = {
      configured: isResendConfigured(resendApiKey),
      attempted: 0,
      sent: 0,
      failed: 0,
      error: null,
      ids: [],
    };
    let emailDeliveryStatus: 'not_requested' | 'delivered' | 'partial' | 'failed' | 'unconfigured' | 'no_recipients' = 'not_requested';

    if (enableEmail) {
      const directory = await fetchAudienceDirectory(admin, actor.uid);
      const bucketEmails =
        audience === 'single' && targetUidValue && targetUidValue !== actor.uid
          ? (await Promise.all([
              admin.auth.admin.getUserById(targetUidValue).catch(() => ({ data: { user: null } })),
              admin.from('profiles').select('email').eq('id', targetUidValue).maybeSingle(),
            ]))
              .map((res: any) => normalizeValidEmail(res?.data?.user?.email || res?.data?.email))
              .filter((v): v is string => Boolean(v))
          : directory[audience as (typeof audiences)[number]].emailList;

      const mergedRecipients = await withoutUnsubscribed(
        [...new Set([...bucketEmails, ...extraEmailList])],
        async (chunk) => {
          const { data, error } = await admin.from('email_unsubscribes').select('email').in('email', chunk);
          if (error) throw new AdminError(503, 'تعذر التحقق من قائمة إلغاء الاشتراك. أعد المحاولة.');
          return (data || []).map((row: any) => String(row.email));
        },
      );
      const optOutSecret = unsubscribeSecret();
      const ctaUrl = notificationWebLink(targetScreen || 'home', targetId);
      const ctaLabel = notificationCtaLabel(targetScreen || 'home');
      const html = buildSangoubNotificationEmailHtml({
        title: cleanTitle,
        body: cleanBody,
        ctaLabel,
        ctaUrl,
        imageUrl: cleanImageUrl,
        audienceLabel: AUDIENCE_LABELS[audience as (typeof audiences)[number]],
        typeLabel: TYPE_LABELS[type as (typeof types)[number]],
        kind: type as (typeof types)[number],
        appOrigin,
      });
      const text = buildSangoubEmailText(cleanTitle, cleanBody, ctaLabel, ctaUrl);

      emailResult = await sendResendEmails({
        recipients: mergedRecipients,
        subject: cleanEmailSubject,
        html,
        text,
        from: resendFromEmail,
        apiKey: resendApiKey,
        replyTo: actor.email,
        personalize(email) {
          const link = unsubscribeUrl(appOrigin, email, optOutSecret);
          if (!link) return {};
          return {
            html: buildSangoubNotificationEmailHtml({
              title: cleanTitle,
              body: cleanBody,
              ctaLabel,
              ctaUrl,
              imageUrl: cleanImageUrl,
              typeLabel: TYPE_LABELS[type as (typeof types)[number]],
              kind: type as (typeof types)[number],
              appOrigin,
              unsubscribeUrl: link,
            }),
            text: `${text}\n\nإلغاء الاشتراك في رسائل العروض: ${link}`,
            headers: unsubscribeHeaders(link),
          };
        },
      });

      if (!emailResult.configured) emailDeliveryStatus = 'unconfigured';
      else if (emailResult.attempted === 0) emailDeliveryStatus = 'no_recipients';
      else if (emailResult.sent === emailResult.attempted) emailDeliveryStatus = 'delivered';
      else if (emailResult.sent > 0) emailDeliveryStatus = 'partial';
      else emailDeliveryStatus = 'failed';
    }

    const pushSucceeded = enablePush && (pushResult.successCount > 0 || pushResult.fcmDeliveryStatus === 'delivered');
    const emailSucceeded = enableEmail && emailResult.sent > 0;
    const status =
      pushSucceeded || emailSucceeded
        ? (enablePush && pushResult.fcmDeliveryStatus === 'failed') || (enableEmail && emailResult.failed > 0)
          ? 'partial'
          : 'sent'
        : enablePush && pushResult.fcmDeliveryStatus === 'recorded_only' && !enableEmail
          ? 'recorded_only'
          : 'failed';

    const { error: updateError } = await admin.from('notification_campaigns').update({
      status,
      fcm_delivery_status: pushResult.fcmDeliveryStatus,
      recipient_count: userIds.length,
      success_count: pushResult.successCount,
      failure_count: pushResult.failureCount,
      fcm_error: pushResult.fcmError,
      sent_at: new Date().toISOString(),
    }).eq('id', campaign.id);
    if (updateError) throw updateError;

    const channelsUsed = [
      ...(enablePush ? ['push'] : []),
      ...(enableEmail ? ['email'] : []),
    ];

    try {
      const { error: emailMetaError } = await admin.from('notification_campaigns').update({
        channels: channelsUsed,
        email_recipient_count: emailResult.attempted,
        email_sent_count: emailResult.sent,
        email_failed_count: emailResult.failed,
        email_delivery_status: emailDeliveryStatus,
        email_error: emailResult.error,
      }).eq('id', campaign.id);
      if (emailMetaError && emailMetaError.code !== '42703') {
        console.warn('Email campaign metadata update notice:', emailMetaError.code || emailMetaError.message);
      }
    } catch {}

    const { error: auditError } = await admin.from('audit_logs').insert({
      actor_id: actor.uid,
      actor_email: actor.email || '',
      action: 'admin.notification.broadcast',
      entity_type: 'notification_campaigns',
      entity_id: campaign.id,
      after_state: {
        title: cleanTitle,
        audience,
        type,
        channels: channelsUsed,
        recipientCount: userIds.length,
        deviceCount: pushResult.deviceCount,
        successCount: pushResult.successCount,
        failureCount: pushResult.failureCount,
        emailRecipientCount: emailResult.attempted,
        emailSentCount: emailResult.sent,
        emailFailedCount: emailResult.failed,
      },
      source: 'notifications-api',
      status: pushSucceeded || emailSucceeded ? 'success' : 'partial',
    });
    if (auditError) console.warn('Notification campaign audit write failed:', auditError.code || 'database-error');

    const summaryParts: string[] = [];
    if (enablePush) {
      if (pushResult.successCount > 0) {
        summaryParts.push(`وصل إشعار Push إلى ${pushResult.successCount} من أصل ${pushResult.deviceCount} جهاز`);
        if (pushResult.failureText) summaryParts.push(`لم يصل إلى ${pushResult.failureText}`);
      } else if (pushResult.fcmDeliveryStatus === 'delivered') {
        summaryParts.push(`لم يصل الإشعار لأي هاتف مسجّل الدخول: لا يوجد جهاز مسجّل للإشعارات عند ${userIds.length} مستخدم في هذه الفئة. أُرسل فقط للهواتف التي تستخدم التطبيق كزائر، ويظهر للباقين في صندوق التنبيهات عند فتح التطبيق`);
      } else if (pushResult.fcmDeliveryStatus === 'recorded_only') {
        summaryParts.push('لم يصل الإشعار لأي هاتف: لا يوجد جهاز مسجّل للإشعارات في هذه الفئة. حُفظ في صندوق التنبيهات ويظهر عند فتح التطبيق');
      } else {
        summaryParts.push(pushResult.failureText ? `لم يصل الإشعار إلى ${pushResult.failureText}` : pushResult.fcmError || 'تعذر إرسال إشعار Push للأجهزة');
      }
    }
    if (enableEmail) {
      if (!emailResult.configured) {
        summaryParts.push('البريد الإلكتروني: أضف RESEND_API_KEY في Cloudflare Workers لتفعيل الإرسال');
      } else if (emailResult.sent > 0) {
        summaryParts.push(`تم إرسال ${emailResult.sent} رسالة بريد إلكتروني عبر Resend${emailResult.failed > 0 ? ` (فشل ${emailResult.failed})` : ''}`);
      } else if (emailResult.attempted === 0) {
        summaryParts.push('البريد الإلكتروني: لا توجد عناوين بريد صالحة في هذه الفئة');
      } else {
        summaryParts.push(`تعذر إرسال البريد الإلكتروني (${emailResult.error || 'خطأ في Resend'})`);
      }
    }

    return res.status(200).json({
      ok: true,
      id: campaign.id,
      title: cleanTitle,
      audience,
      channels: channelsUsed,
      fcmSuccess: pushResult.successCount > 0,
      recipientCount: userIds.length,
      deviceCount: pushResult.deviceCount,
      successCount: pushResult.successCount,
      failureCount: pushResult.failureCount,
      emailRecipientCount: emailResult.attempted,
      emailSentCount: emailResult.sent,
      emailFailedCount: emailResult.failed,
      emailDeliveryStatus,
      emailError: emailResult.error,
      message: summaryParts.join(' · '),
    });
  } catch (error: any) {
    return adminError(res, error);
  }
}
