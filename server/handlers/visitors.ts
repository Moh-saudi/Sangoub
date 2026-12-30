import { createHash } from 'node:crypto';
import { requireSameOriginJson } from '../publicRequest.ts';
import {
  extendedCampaignSources,
  visitorEvents,
  visitorPlatforms,
  visitorSources,
  type ExtendedCampaignSource,
  type PlatformAnalyticsSummary,
} from '../../src/types/siteAnalytics.ts';
import { requireAdmin, adminError, AdminError } from '../adminRequest.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';

const GRANULAR_SOURCES = new Set<string>(['tiktok', 'telegram', 'youtube', 'qr']);
const ALLOWED_RANGE_DAYS = new Set([7, 14, 30]);
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BOT_UA_RE = /bot\b|crawler|spider|facebookexternalhit|WhatsApp|HeadlessChrome/i;
const ALLOWED_PAYLOAD_KEYS = new Set(['visitorId', 'source', 'event', 'platform']);

export function cairoVisitorDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function parseRangeDays(req: any): number {
  const raw =
    req?.query?.days ??
    (typeof req?.url === 'string'
      ? new URL(req.url, 'https://sangoub.el7lm.com').searchParams.get('days')
      : undefined);
  const parsed = Number(raw);
  return ALLOWED_RANGE_DAYS.has(parsed) ? parsed : 7;
}

function isNativeAppVisitRequest(req: any): boolean {
  const headers = req?.headers || {};
  const origin = headers.origin;
  const secFetchSite = headers['sec-fetch-site'];
  const appHeader = String(headers['x-sangoub-app'] || '').trim().toLowerCase();
  const contentType = String(headers['content-type'] || '');
  return (
    !origin &&
    !secFetchSite &&
    (appHeader === 'android' || appHeader === 'ios') &&
    /^application\/json(?:;|$)/i.test(contentType)
  );
}

function safeOptionalQuery<T>(promise: PromiseLike<T>): Promise<T | { data: null; count: null; error: null }> {
  return Promise.resolve(promise).then(
    (result) => result,
    () => ({ data: null, count: null, error: null }),
  );
}

function cairoDayStartIso(dayStr: string): string {
  // Africa/Cairo is UTC+2 standard, UTC+3 during DST; subtracting 3h buffer
  // guarantees we never miss the earliest Cairo-day records, and we filter
  // exact Cairo day boundaries in memory when needed.
  return new Date(Date.parse(`${dayStr}T00:00:00Z`) - 3 * 3600 * 1000).toISOString();
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const client = supabaseAdminClient();
    if (req.method === 'GET') {
      await requireAdmin(req);
      const rangeDays = parseRangeDays(req);
      const today = cairoVisitorDay();
      const keys = Array.from({ length: rangeDays }, (_, index) =>
        cairoVisitorDay(new Date(Date.parse(`${today}T12:00:00Z`) - (rangeDays - 1 - index) * 86400000)),
      );
      const rangeStartIso = cairoDayStartIso(keys[0]);
      const keySet = new Set(keys);
      const last7DaysMs = Date.now() - 7 * 86400000;

      const [
        totalsRes,
        daysRes,
        ordersRes,
        newCustomersRes,
        totalCustomersRes,
        devicesRes,
        popupStatsRes,
        voltRes,
        storesRes,
      ] = await Promise.all([
        client
          .from('site_visitor_totals')
          .select('visitors,started_at,analytics_started_at')
          .eq('id', true)
          .maybeSingle(),
        client.from('site_visitor_days').select('day,visitors,sources,events').in('day', keys),
        safeOptionalQuery(
          client
            .from('orders')
            .select('id,created_at,status,total,customer_id,store_id,store_ids')
            .gte('created_at', rangeStartIso)
            .limit(5000),
        ),
        safeOptionalQuery(
          client
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('role', 'employee')
            .gte('created_at', rangeStartIso),
        ),
        safeOptionalQuery(
          client.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'employee'),
        ),
        safeOptionalQuery(
          client
            .from('notification_devices')
            .select('platform,enabled,last_seen_at')
            .eq('enabled', true)
            .limit(10000),
        ),
        safeOptionalQuery(client.from('launch_popup_stats').select('views,taps').in('day', keys)),
        safeOptionalQuery(
          client
            .from('volt_delivery_requests')
            .select('id', { count: 'exact', head: true })
            .gte('created_at', rangeStartIso),
        ),
        safeOptionalQuery(client.from('stores').select('id,name').limit(2000)),
      ]);

      if (totalsRes.error || daysRes.error) {
        throw new AdminError(503, 'تعذر تحميل إحصائيات الزوار.');
      }

      const totals: any = totalsRes.data;
      const records: any[] = Array.isArray(daysRes.data) ? daysRes.data : [];
      const byDay = new Map(records.map((record: any) => [String(record.day).slice(0, 10), record]));
      const days = keys.map((key) => {
        const record: any = byDay.get(key);
        return {
          day: key,
          visitors: Number(record?.visitors) || 0,
          sources: record?.sources || {},
          events: record?.events || {},
        };
      });

      const storeNameMap = new Map<string, string>();
      if (Array.isArray(storesRes.data)) {
        for (const st of storesRes.data as any[]) {
          if (st?.id && st?.name) storeNameMap.set(String(st.id), String(st.name));
        }
      }

      let ordersInRange = 0;
      let ordersToday = 0;
      let deliveredOrdersInRange = 0;
      let cancelledOrdersInRange = 0;
      let revenueInRange = 0;
      const orderingCustomerIds = new Set<string>();
      const storeStats = new Map<string, { storeId: string; orders: number; revenue: number }>();

      if (!ordersRes.error && Array.isArray(ordersRes.data)) {
        for (const order of ordersRes.data as any[]) {
          const createdDay = order?.created_at ? cairoVisitorDay(new Date(order.created_at)) : '';
          if (createdDay && !keySet.has(createdDay)) continue;

          ordersInRange++;
          if (createdDay === today) ordersToday++;
          const status = String(order?.status || '').toLowerCase();
          const totalAmount = Number(order?.total) || 0;
          if (status === 'delivered') deliveredOrdersInRange++;
          if (status === 'cancelled') cancelledOrdersInRange++;
          else revenueInRange += totalAmount;

          if (order?.customer_id) orderingCustomerIds.add(String(order.customer_id));

          const primaryStoreId =
            (order?.store_id && String(order.store_id)) ||
            (Array.isArray(order?.store_ids) && order.store_ids[0] ? String(order.store_ids[0]) : '');
          if (primaryStoreId) {
            const current = storeStats.get(primaryStoreId) || {
              storeId: primaryStoreId,
              orders: 0,
              revenue: 0,
            };
            current.orders++;
            if (status !== 'cancelled') current.revenue += totalAmount;
            storeStats.set(primaryStoreId, current);
          }
        }
      }

      const topStores = Array.from(storeStats.values())
        .sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)
        .slice(0, 6)
        .map((entry) => ({
          storeId: entry.storeId,
          storeName: storeNameMap.get(entry.storeId) || 'متجر غير محدد',
          orders: entry.orders,
          revenue: Math.round(entry.revenue * 100) / 100,
        }));

      const devices = { android: 0, ios: 0, web: 0, totalEnabled: 0, activeLast7Days: 0 };
      if (!devicesRes.error && Array.isArray(devicesRes.data)) {
        for (const device of devicesRes.data as any[]) {
          if (device?.enabled === false) continue;
          const plat = String(device?.platform || '').toLowerCase();
          if (plat === 'android') devices.android++;
          else if (plat === 'ios') devices.ios++;
          else if (plat === 'web') devices.web++;
          devices.totalEnabled++;
          const lastSeen = device?.last_seen_at ? Date.parse(String(device.last_seen_at)) : 0;
          if (Number.isFinite(lastSeen) && lastSeen >= last7DaysMs) devices.activeLast7Days++;
        }
      }

      const popupStats = { views: 0, taps: 0 };
      if (!popupStatsRes.error && Array.isArray(popupStatsRes.data)) {
        for (const row of popupStatsRes.data as any[]) {
          popupStats.views += Number(row?.views) || 0;
          popupStats.taps += Number(row?.taps) || 0;
        }
      }

      const visitsByPlatform = { web: 0, android: 0, ios: 0 };
      const coreSources: Record<string, number> = {};
      const granularCounts: Record<string, number> = { tiktok: 0, telegram: 0, youtube: 0, qr: 0 };

      for (const dayRow of days) {
        const events = (dayRow.events || {}) as Record<string, any>;
        visitsByPlatform.web += Number(events.platform_web) || 0;
        visitsByPlatform.android += Number(events.platform_android) || 0;
        visitsByPlatform.ios += Number(events.platform_ios) || 0;
        granularCounts.tiktok += Number(events.source_tiktok) || 0;
        granularCounts.telegram += Number(events.source_telegram) || 0;
        granularCounts.youtube += Number(events.source_youtube) || 0;
        granularCounts.qr += Number(events.source_qr) || 0;

        for (const src of visitorSources) {
          coreSources[src] = (coreSources[src] || 0) + (Number((dayRow.sources as any)?.[src]) || 0);
        }
      }

      const granularTotal =
        granularCounts.tiktok + granularCounts.telegram + granularCounts.youtube + granularCounts.qr;
      const extendedSources: Partial<Record<ExtendedCampaignSource, number>> = {
        facebook: coreSources.facebook || 0,
        whatsapp: coreSources.whatsapp || 0,
        instagram: coreSources.instagram || 0,
        tiktok: granularCounts.tiktok || 0,
        telegram: granularCounts.telegram || 0,
        youtube: granularCounts.youtube || 0,
        qr: granularCounts.qr || 0,
        search: coreSources.search || 0,
        direct: coreSources.direct || 0,
        other: Math.max(0, (coreSources.other || 0) - granularTotal),
      };

      const platform: PlatformAnalyticsSummary = {
        rangeDays,
        ordersInRange,
        ordersToday,
        deliveredOrdersInRange,
        cancelledOrdersInRange,
        revenueInRange: Math.round(revenueInRange * 100) / 100,
        uniqueOrderingCustomers: orderingCustomerIds.size,
        newCustomersInRange: !newCustomersRes.error ? Number(newCustomersRes.count) || 0 : 0,
        totalCustomers: !totalCustomersRes.error ? Number(totalCustomersRes.count) || 0 : 0,
        voltRequestsInRange: !voltRes.error ? Number(voltRes.count) || 0 : 0,
        devices,
        visitsByPlatform,
        popupStats,
        topStores,
        extendedSources,
      };

      const lastDay = days[days.length - 1];
      return res.status(200).json({
        total: Number(totals?.visitors) || 0,
        today: lastDay.visitors,
        day: lastDay.day,
        days,
        startedAt: totals?.started_at || null,
        analyticsStartedAt: totals?.analytics_started_at || null,
        platform,
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    if (!isNativeAppVisitRequest(req)) {
      requireSameOriginJson(req);
    }

    const input = req.body;
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => !ALLOWED_PAYLOAD_KEYS.has(key)) ||
      typeof input.visitorId !== 'string' ||
      !UUID_V4_RE.test(input.visitorId)
    ) {
      throw new AdminError(400, 'معرّف الزيارة غير صالح.');
    }
    if (input.source !== undefined && !extendedCampaignSources.includes(input.source)) {
      throw new AdminError(400, 'نوع الإحصائية غير صالح.');
    }
    if (input.event !== undefined && !visitorEvents.includes(input.event)) {
      throw new AdminError(400, 'نوع الإحصائية غير صالح.');
    }
    if (input.platform !== undefined && !visitorPlatforms.includes(input.platform)) {
      throw new AdminError(400, 'نوع المنصة غير صالح.');
    }

    if (BOT_UA_RE.test(req.headers['user-agent'] || '')) {
      return res.status(200).json({ ok: true });
    }

    const requestedSource: ExtendedCampaignSource = input.source || 'direct';
    const isGranular = GRANULAR_SOURCES.has(requestedSource);
    const rpcSource = isGranular ? 'other' : requestedSource;
    const day = cairoVisitorDay();
    const visitorHash = createHash('sha256').update(input.visitorId.toLowerCase()).digest('hex');

    const { error } = await client.rpc('record_sangoub_site_visit', {
      p_hash: visitorHash,
      p_day: day,
      p_source: rpcSource,
      p_event: input.event || null,
    });
    if (error) throw new AdminError(503, 'تعذر تسجيل الزيارة.');

    const extraKeys: string[] = [];
    if (input.platform && visitorPlatforms.includes(input.platform)) {
      extraKeys.push(`platform_${input.platform}`);
    }
    if (isGranular) {
      extraKeys.push(`source_${requestedSource}`);
    }

    if (extraKeys.length > 0) {
      try {
        const [{ data: visitorRow }, { data: dayRow }] = await Promise.all([
          client.from('site_visitors').select('last_day,events').eq('visitor_hash', visitorHash).maybeSingle(),
          client.from('site_visitor_days').select('events').eq('day', day).maybeSingle(),
        ]);
        const currentEvents: string[] = Array.isArray(visitorRow?.events)
          ? visitorRow.events.map((item: any) => String(item))
          : [];
        const newKeys = extraKeys.filter((key) => !currentEvents.includes(key));
        if (newKeys.length > 0) {
          const updatedVisitorEvents = [...currentEvents, ...newKeys];
          const dayEvents: Record<string, number> =
            dayRow?.events && typeof dayRow.events === 'object' ? { ...(dayRow.events as Record<string, number>) } : {};
          for (const key of newKeys) {
            dayEvents[key] = (Number(dayEvents[key]) || 0) + 1;
          }
          await Promise.all([
            client.from('site_visitors').update({ events: updatedVisitorEvents }).eq('visitor_hash', visitorHash),
            client.from('site_visitor_days').update({ events: dayEvents }).eq('day', day),
          ]);
        }
      } catch {
        // Optional granular metadata must never break recording the visit itself.
      }
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    return adminError(res, error);
  }
}
