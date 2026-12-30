import { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Smartphone,
  Globe,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  Share2,
  BarChart3,
  ShoppingBag,
  TrendingUp,
  Store as StoreIcon,
  Zap,
  Sparkles,
  UserPlus,
  AlertTriangle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { apiUrl } from '../lib/apiUrl';
import {
  eventLabels,
  extendedCampaignSources,
  extendedSourceLabels,
  visitorEvents,
  visitorSources,
  type ExtendedCampaignSource,
  type VisitorStatsData,
} from '../types/siteAnalytics';
import { PLAY_STORE_TESTER_URL } from '../utils/siteAnalytics';

type RangeDays = 7 | 14 | 30;
const RANGE_OPTIONS: RangeDays[] = [7, 14, 30];

function cairoVisitorDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

async function fetchFromSupabaseDirect(rangeDays: RangeDays): Promise<VisitorStatsData> {
  const day = cairoVisitorDay();
  const keys = Array.from({ length: rangeDays }, (_, index) =>
    cairoVisitorDay(new Date(Date.parse(`${day}T12:00:00Z`) - (rangeDays - 1 - index) * 86400000)),
  );
  const [{ data: totals, error: totalsErr }, { data: records, error: recordsErr }] = await Promise.all([
    supabase
      .from('site_visitor_totals')
      .select('visitors,started_at,analytics_started_at')
      .eq('id', true)
      .maybeSingle(),
    supabase.from('site_visitor_days').select('day,visitors,sources,events').in('day', keys),
  ]);

  if (totalsErr || recordsErr) {
    const err = totalsErr || recordsErr;
    if (err?.code === '42501' || (err as any)?.status === 403 || err?.message?.includes('permission')) {
      throw new Error('PERMISSION_DENIED_ANALYTICS');
    }
    if (err?.code === '42P01' || err?.message?.includes('does not exist') || err?.message?.includes('not found')) {
      throw new Error('TABLES_NOT_FOUND_ANALYTICS');
    }
    throw new Error('LOAD_FAILED');
  }

  const byDay = new Map((records || []).map((record: any) => [String(record.day).slice(0, 10), record]));
  const days = keys.map((key) => {
    const record: any = byDay.get(key);
    return {
      day: key,
      visitors: Number(record?.visitors) || 0,
      sources: record?.sources || {},
      events: record?.events || {},
    };
  });
  const lastDay = days[days.length - 1];
  return {
    total: Number(totals?.visitors) || 0,
    today: lastDay?.visitors || 0,
    day: lastDay?.day || day,
    days,
    startedAt: totals?.started_at || null,
    analyticsStartedAt: totals?.analytics_started_at || null,
  };
}

export function VisitorStats() {
  const [rangeDays, setRangeDays] = useState<RangeDays>(7);
  const [stats, setStats] = useState<VisitorStatsData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [copied, setCopied] = useState('');
  const [iosStoreUrl, setIosStoreUrl] = useState('');
  const [androidBuild, setAndroidBuild] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/app/android-version.json', { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: any) => {
        if (!data || controller.signal.aborted) return;
        if (typeof data.iosStoreUrl === 'string' && data.iosStoreUrl.startsWith('https://')) {
          setIosStoreUrl(data.iosStoreUrl);
        }
        if (typeof data.latestBuild === 'number') {
          setAndroidBuild(data.latestBuild);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        let data: VisitorStatsData | null = null;
        try {
          if (session?.access_token) {
            const response = await fetch(apiUrl(`/api/visitors?days=${rangeDays}`), {
              headers: { Authorization: 'Bearer ' + session.access_token },
              signal: controller.signal,
            });
            const text = await response.text();
            if (response.ok && text.trim().startsWith('{')) {
              data = JSON.parse(text);
            }
          }
        } catch {
          // Fall back to direct Supabase reads if API route is unavailable.
        }

        if (!data) {
          data = await fetchFromSupabaseDirect(rangeDays);
        }

        if (!controller.signal.aborted && data) setStats(data);
      } catch (e: any) {
        if (!controller.signal.aborted) {
          if (e?.message === 'PERMISSION_DENIED_ANALYTICS' || e?.message === 'TABLES_NOT_FOUND_ANALYTICS') {
            setError(e.message);
          } else {
            setError('تعذر قراءة إحصائيات الزوار والمنصة حالياً.');
          }
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [rangeDays, revision]);

  const fmtNum = (value: number) => Math.round(value).toLocaleString('ar-EG');
  const fmtCurrency = (value: number) =>
    `${value.toLocaleString('ar-EG', { maximumFractionDigits: 0 })} ج.م`;
  const fmtPct = (part: number, whole: number) =>
    whole > 0
      ? `${((part / whole) * 100).toLocaleString('ar-EG', { maximumFractionDigits: 1 })}%`
      : '—';
  const fmtShortDate = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('ar-EG', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const days = stats?.days || [];
  const periodVisits = days.reduce((sum, day) => sum + day.visitors, 0);
  const maxDayVisits = Math.max(1, ...days.map((day) => day.visitors));
  const platform = stats?.platform;

  const sortedSources = useMemo(() => {
    const counts: Record<ExtendedCampaignSource, number> = {
      facebook: 0,
      whatsapp: 0,
      instagram: 0,
      tiktok: 0,
      telegram: 0,
      youtube: 0,
      search: 0,
      direct: 0,
      other: 0,
    };

    if (platform?.extendedSources) {
      for (const key of extendedCampaignSources) {
        counts[key] = Number(platform.extendedSources[key]) || 0;
      }
    } else {
      for (const dayRow of days) {
        for (const key of visitorSources) {
          counts[key] += Number(dayRow.sources[key]) || 0;
        }
        const ev = (dayRow.events || {}) as Record<string, number>;
        const t = Number(ev.source_tiktok) || 0;
        const tg = Number(ev.source_telegram) || 0;
        const yt = Number(ev.source_youtube) || 0;
        counts.tiktok += t;
        counts.telegram += tg;
        counts.youtube += yt;
        counts.other = Math.max(0, counts.other - (t + tg + yt));
      }
    }

    return extendedCampaignSources
      .map((source) => ({ source, count: counts[source] }))
      .sort((a, b) => b.count - a.count);
  }, [days, platform]);

  const totalSourceCount = sortedSources.reduce((sum, row) => sum + row.count, 0);
  const topSource = sortedSources[0]?.count > 0 ? sortedSources[0] : null;
  const legacyEventRows = visitorEvents
    .map((event) => ({
      event,
      count: days.reduce((sum, day) => sum + (Number(day.events[event]) || 0), 0),
    }))
    .filter((row) => row.count > 0);
  const legacyEventsTotal = legacyEventRows.reduce((sum, row) => sum + row.count, 0);

  const avgOrderValue =
    platform && platform.ordersInRange - platform.cancelledOrdersInRange > 0
      ? platform.revenueInRange / (platform.ordersInRange - platform.cancelledOrdersInRange)
      : 0;
  const conversionRate =
    platform && periodVisits > 0
      ? fmtPct(platform.uniqueOrderingCustomers || platform.ordersInRange, periodVisits)
      : '—';

  const makeUtmLink = (source: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sangoub.el7lm.com';
    const url = new URL('/', origin);
    url.searchParams.set('utm_source', source);
    return url.href;
  };

  const campaignChannels = [
    { key: 'facebook', label: 'فيسبوك', url: makeUtmLink('facebook') },
    { key: 'whatsapp', label: 'واتساب', url: makeUtmLink('whatsapp') },
    { key: 'instagram', label: 'إنستغرام', url: makeUtmLink('instagram') },
    { key: 'tiktok', label: 'تيك توك', url: makeUtmLink('tiktok') },
    { key: 'telegram', label: 'تليجرام', url: makeUtmLink('telegram') },
    { key: 'youtube', label: 'يوتيوب', url: makeUtmLink('youtube') },
    { key: 'search', label: 'جوجل / بحث', url: makeUtmLink('search') },
  ];

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((cur) => (cur === key ? '' : cur)), 2500);
    } catch {
      setCopied('error');
    }
  }

  const deviceTotal = platform?.devices.totalEnabled || 0;
  const visitPlatTotal =
    (platform?.visitsByPlatform.web || 0) +
    (platform?.visitsByPlatform.android || 0) +
    (platform?.visitsByPlatform.ios || 0);
  const maxStoreOrders = Math.max(1, ...(platform?.topStores.map((s) => s.orders) || [1]));

  return (
    <section
      className="space-y-4 animate-in fade-in duration-200"
      aria-labelledby="visitor-stats-title"
      dir="rtl"
    >
      {/* Header */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FF5900] text-white flex items-center justify-center shrink-0">
            <Users size={19} />
          </div>
          <div>
            <h1 id="visitor-stats-title" className="text-base font-black text-slate-900 font-['Cairo']">
              زوار وتحليلات المنصة
            </h1>
            <p className="text-xs text-slate-500">
              متابعة الزيارات اليومية، أجهزة الويب وأندرويد وآيفون، الطلبات والتحويل، ومصادر الحملات.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-100 rounded-xl p-1 gap-1" role="group" aria-label="الفترة الزمنية">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setRangeDays(option)}
                className={`h-7 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                  rangeDays === option
                    ? 'bg-white text-[#FF5900] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {option} يوم
              </button>
            ))}
          </div>
          <button
            type="button"
            className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex items-start gap-2.5"
        >
          <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-black">
              {error === 'TABLES_NOT_FOUND_ANALYTICS'
                ? 'جداول إحصائيات الزوار غير مهيأة في قاعدة البيانات.'
                : error === 'PERMISSION_DENIED_ANALYTICS'
                  ? 'صلاحية قراءة جداول إحصائيات الزوار غير مفعّلة لهذا الحساب.'
                  : error}
            </p>
            <p className="text-amber-800">
              يعتمد المسار على <code>/api/visitors</code> بصلاحية المدير مع احتياط القراءة المباشرة من Supabase.
            </p>
          </div>
        </div>
      )}

      {loading && !stats && (
        <p role="status" className="text-xs font-bold text-slate-600 px-1">
          جارٍ تحميل إحصائيات المنصة…
        </p>
      )}

      {stats && !error && (
        <>
          {/* KPI Summary Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-live="polite">
            <div className="bg-white rounded-2xl p-4 border border-slate-200">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>إجمالي الزوار الفريدين</span>
                <Users size={14} className="text-slate-400" />
              </div>
              <strong className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5 block">
                {fmtNum(stats.total)}
              </strong>
              <span className="text-[10px] text-slate-400 font-bold mt-1 block">
                {stats.startedAt ? `منذ ${fmtShortDate(stats.startedAt)}` : 'عدّاد تراكمي'}
              </span>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>زوار اليوم</span>
                <BarChart3 size={14} className="text-[#FF5900]" />
              </div>
              <strong className="text-2xl font-black font-mono tabular-nums text-[#FF5900] mt-1.5 block">
                {fmtNum(stats.today)}
              </strong>
              <span className="text-[10px] text-slate-500 font-bold mt-1 block">
                آخر {rangeDays} يوم: {fmtNum(periodVisits)} زيارة
              </span>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>طلبات آخر {rangeDays} يوم</span>
                <ShoppingBag size={14} className="text-emerald-600" />
              </div>
              <strong className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5 block">
                {platform ? fmtNum(platform.ordersInRange) : '—'}
              </strong>
              <span className="text-[10px] text-emerald-700 font-bold mt-1 block">
                {platform
                  ? `اليوم: ${fmtNum(platform.ordersToday)} · معدل التحويل: ${conversionRate}`
                  : 'تُعرض عند الاتصال بـ /api/visitors'}
              </span>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>العملاء والأجهزة</span>
                <UserPlus size={14} className="text-indigo-600" />
              </div>
              <strong className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5 block">
                {platform ? fmtNum(platform.devices.totalEnabled) : '—'}
              </strong>
              <span className="text-[10px] text-slate-500 font-bold mt-1 block">
                {platform
                  ? `عملاء جدد: ${fmtNum(platform.newCustomersInRange)} · إجمالي العملاء: ${fmtNum(platform.totalCustomers)}`
                  : 'جهاز مسجّل للإشعارات'}
              </span>
            </div>
          </div>

          {/* Row 2: Daily Chart + Platforms & Devices */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <section className="lg:col-span-2 bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <BarChart3 size={15} className="text-[#FF5900]" />
                  <span>الزيارات اليومية · آخر {rangeDays} يوم</span>
                </h2>
                <span className="text-[11px] text-slate-500 font-bold">
                  الإجمالي: {fmtNum(periodVisits)} · أعلى يوم: {fmtNum(maxDayVisits === 1 && periodVisits === 0 ? 0 : maxDayVisits)}
                </span>
              </div>
              <ul className={`space-y-2 text-xs ${days.length > 10 ? 'max-h-72 overflow-y-auto pl-1' : ''}`}>
                {days.map((day) => (
                  <li key={day.day} className="flex items-center gap-2.5">
                    <time dateTime={day.day} className="w-24 shrink-0 text-slate-600 font-bold">
                      {new Date(day.day + 'T12:00:00Z').toLocaleDateString('ar-EG', {
                        timeZone: 'Africa/Cairo',
                        weekday: 'short',
                        day: 'numeric',
                        month: 'numeric',
                      })}
                    </time>
                    <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#FF5900] rounded-full transition-all duration-300"
                        style={{ width: `${(day.visitors / maxDayVisits) * 100}%` }}
                      />
                    </div>
                    <strong className="w-10 text-left font-mono font-black text-slate-900 tabular-nums">
                      {fmtNum(day.visitors)}
                    </strong>
                  </li>
                ))}
              </ul>
            </section>

            <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
              <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                <Smartphone size={15} className="text-indigo-600" />
                <span>المنصات والأجهزة</span>
              </h2>

              <div className="space-y-2.5 text-xs">
                <p className="text-[11px] font-bold text-slate-500">الأجهزة المفعّلة للإشعارات</p>
                {[
                  {
                    label: 'أندرويد (Android)',
                    count: platform?.devices.android || 0,
                    color: 'bg-emerald-500',
                  },
                  {
                    label: 'آيفون (iOS)',
                    count: platform?.devices.ios || 0,
                    color: 'bg-slate-900',
                  },
                  {
                    label: 'الويب (Web)',
                    count: platform?.devices.web || 0,
                    color: 'bg-[#FF5900]',
                  },
                ].map((item) => (
                  <div key={item.label} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700">{item.label}</span>
                      <span className="font-mono font-black text-slate-900 tabular-nums">
                        {fmtNum(item.count)}{' '}
                        <span className="text-[10px] text-slate-400">
                          ({fmtPct(item.count, deviceTotal)})
                        </span>
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${item.color} rounded-full`}
                        style={{ width: `${deviceTotal > 0 ? (item.count / deviceTotal) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                ))}
                {platform && (
                  <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 font-bold">
                    نشط خلال آخر 7 أيام: {fmtNum(platform.devices.activeLast7Days)} جهاز
                  </p>
                )}
              </div>

              <div className="border-t border-slate-100 pt-2.5 space-y-1.5 text-xs">
                <p className="text-[11px] font-bold text-slate-500">
                  زيارات الفترة حسب المنصة
                </p>
                {visitPlatTotal > 0 ? (
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="bg-slate-50 rounded-lg p-2">
                      <span className="block text-[10px] text-slate-500 font-bold">ويب</span>
                      <strong className="font-mono text-slate-900">{fmtNum(platform?.visitsByPlatform.web || 0)}</strong>
                    </div>
                    <div className="bg-slate-50 rounded-lg p-2">
                      <span className="block text-[10px] text-slate-500 font-bold">أندرويد</span>
                      <strong className="font-mono text-slate-900">{fmtNum(platform?.visitsByPlatform.android || 0)}</strong>
                    </div>
                    <div className="bg-slate-50 rounded-lg p-2">
                      <span className="block text-[10px] text-slate-500 font-bold">آيفون</span>
                      <strong className="font-mono text-slate-900">{fmtNum(platform?.visitsByPlatform.ios || 0)}</strong>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    سيبدأ تفصيل الزيارات حسب المنصة تلقائياً مع الزيارات القادمة بعد نشر التحديث.
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* Row 3: Conversion Funnel + Top Stores */}
          {platform && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <TrendingUp size={15} className="text-emerald-600" />
                  <span>الأداء والتحويل · آخر {rangeDays} يوم</span>
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                    <span className="text-[10px] font-bold text-slate-500 block">إجمالي الإيراد</span>
                    <strong className="text-sm font-black text-slate-900 font-mono mt-0.5 block">
                      {fmtCurrency(platform.revenueInRange)}
                    </strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                    <span className="text-[10px] font-bold text-slate-500 block">متوسط قيمة الطلب</span>
                    <strong className="text-sm font-black text-slate-900 font-mono mt-0.5 block">
                      {fmtCurrency(avgOrderValue)}
                    </strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                    <span className="text-[10px] font-bold text-slate-500 block">العملاء الطالبون</span>
                    <strong className="text-sm font-black text-slate-900 font-mono mt-0.5 block">
                      {fmtNum(platform.uniqueOrderingCustomers)}
                    </strong>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3">
                    <span className="text-[10px] font-bold text-emerald-700 block">طلبات مسلّمة</span>
                    <strong className="text-sm font-black text-emerald-900 font-mono mt-0.5 block">
                      {fmtNum(platform.deliveredOrdersInRange)}
                    </strong>
                  </div>
                  <div className="bg-rose-50 border border-rose-100 rounded-xl p-3">
                    <span className="text-[10px] font-bold text-rose-700 block">طلبات ملغاة</span>
                    <strong className="text-sm font-black text-rose-900 font-mono mt-0.5 block">
                      {fmtNum(platform.cancelledOrdersInRange)}
                    </strong>
                  </div>
                  <div className="bg-amber-50 border border-amber-100 rounded-xl p-3">
                    <span className="text-[10px] font-bold text-amber-800 flex items-center gap-1">
                      <Zap size={11} />
                      طلبات فولت
                    </span>
                    <strong className="text-sm font-black text-amber-950 font-mono mt-0.5 block">
                      {fmtNum(platform.voltRequestsInRange)}
                    </strong>
                  </div>
                </div>
                <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-indigo-950 flex items-center gap-1.5">
                    <Sparkles size={14} className="text-indigo-600" />
                    تفاعل النوافذ الترحيبية (Popups)
                  </span>
                  <div className="flex items-center gap-3 font-mono font-bold text-indigo-900">
                    <span>مشاهدات: {fmtNum(platform.popupStats.views)}</span>
                    <span>نقرات: {fmtNum(platform.popupStats.taps)}</span>
                    <span className="bg-white border border-indigo-200 px-2 py-0.5 rounded-lg text-[11px]">
                      CTR: {fmtPct(platform.popupStats.taps, platform.popupStats.views)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <StoreIcon size={15} className="text-[#FF5900]" />
                  <span>أكثر المتاجر نشاطاً · آخر {rangeDays} يوم</span>
                </h2>
                {platform.topStores.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">لا توجد طلبات مسجلة خلال هذه الفترة.</p>
                ) : (
                  <ul className="space-y-2.5 text-xs">
                    {platform.topStores.map((store) => (
                      <li key={store.storeId} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 truncate">{store.storeName}</span>
                          <span className="font-mono text-slate-700 shrink-0 tabular-nums">
                            <strong>{fmtNum(store.orders)}</strong> طلب · {fmtCurrency(store.revenue)}
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full"
                            style={{ width: `${(store.orders / maxStoreOrders) * 100}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* Row 4: Traffic Sources + Platform & UTM Links */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-slate-900">
                  مصادر الزيارات والحملات · آخر {rangeDays} يوم
                </h2>
                {topSource && (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                    الأعلى: {extendedSourceLabels[topSource.source]}
                  </span>
                )}
              </div>
              <ul className="divide-y divide-slate-100 text-xs">
                {sortedSources.map((row) => (
                  <li key={row.source} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-700">{extendedSourceLabels[row.source]}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {fmtPct(row.count, totalSourceCount)}
                      </span>
                      <strong className="w-10 text-left font-mono font-black text-slate-900 tabular-nums">
                        {fmtNum(row.count)}
                      </strong>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <Share2 size={15} className="text-[#FF5900]" />
                  <span>روابط المنصة وقياس الحملات</span>
                </h2>
                <span role="status" className="text-[11px] font-bold text-emerald-700">
                  {copied === 'error' ? 'تعذر النسخ؛ انسخ يدوياً' : copied ? 'تم النسخ' : ''}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <a
                  href="https://sangoub.el7lm.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold text-slate-800"
                >
                  <span className="flex items-center gap-1.5"><Globe size={13} className="text-[#FF5900]" />الويب</span>
                  <ExternalLink size={12} className="text-slate-400" />
                </a>
                <a
                  href={PLAY_STORE_TESTER_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 font-bold text-emerald-900"
                >
                  <span className="flex items-center gap-1.5">
                    <Smartphone size={13} />
                    أندرويد {androidBuild ? `(b${androidBuild})` : ''}
                  </span>
                  <ExternalLink size={12} />
                </a>
                {iosStoreUrl ? (
                  <a
                    href={iosStoreUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-slate-900 text-white hover:bg-slate-800 font-bold"
                  >
                    <span className="flex items-center gap-1.5"><Smartphone size={13} />آيفون</span>
                    <ExternalLink size={12} />
                  </a>
                ) : (
                  <div className="flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 font-bold text-slate-500">
                    <span className="flex items-center gap-1.5"><Smartphone size={13} />آيفون</span>
                    <span className="text-[10px]">قريباً</span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 max-h-60 overflow-y-auto pl-0.5 pt-1">
                {campaignChannels.map((ch) => (
                  <div key={ch.key} className="flex items-center gap-2 text-xs">
                    <span className="w-24 shrink-0 font-bold text-slate-700 truncate" title={ch.label}>
                      {ch.label}
                    </span>
                    <input
                      aria-label={`رابط قياس ${ch.label}`}
                      dir="ltr"
                      readOnly
                      value={ch.url}
                      className="flex-1 h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => void copyText(ch.key, ch.url)}
                      className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copied === ch.key ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      <span>{copied === ch.key ? 'نُسخ' : 'نسخ'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {legacyEventsTotal > 0 && (
            <details className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs text-slate-600">
              <summary className="cursor-pointer font-bold">
                أحداث سابقة مسجّلة ({fmtNum(legacyEventsTotal)})
              </summary>
              <ul className="mt-2 divide-y divide-slate-200/70">
                {legacyEventRows.map((row) => (
                  <li key={row.event} className="py-1.5 flex items-center justify-between">
                    <span>{eventLabels[row.event]}</span>
                    <strong className="font-mono tabular-nums">{fmtNum(row.count)}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      <p className="text-[11px] text-slate-500">
        تُحسب الزيارات يومياً بتوقيت القاهرة لكل جهاز أو متصفح بشكل مجهول بدون تخزين أسماء أو أرقام هواتف.
      </p>
    </section>
  );
}
