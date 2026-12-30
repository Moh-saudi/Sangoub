import { useEffect, useMemo, useState } from 'react';
import {
  Share2,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Globe,
  Smartphone,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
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

const UTM_CHANNELS = [
  { key: 'qr', label: 'مطبوعات وQR' },
  { key: 'facebook', label: 'فيسبوك' },
  { key: 'whatsapp', label: 'واتساب' },
  { key: 'instagram', label: 'إنستغرام' },
  { key: 'tiktok', label: 'تيك توك' },
  { key: 'telegram', label: 'تليجرام' },
  { key: 'youtube', label: 'يوتيوب' },
  { key: 'search', label: 'جوجل / بحث' },
] as const;

const intFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const decFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

function fmtInt(value: number): string {
  return intFormatter.format(Math.round(Number.isFinite(value) ? value : 0));
}

function fmtDecimal(value: number): string {
  return decFormatter.format(Number.isFinite(value) ? value : 0);
}

function fmtCurrency(value: number): string {
  return `${fmtInt(value)} ج.م`;
}

function fmtPct(part: number, whole: number): string {
  if (!whole || whole <= 0) return '—';
  return `${fmtDecimal((part / whole) * 100)}%`;
}

function fmtCairoDate(
  isoOrDate: string | Date,
  options: Intl.DateTimeFormatOptions,
): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    ...options,
  }).format(date);
}

function fmtDayShort(dayStr: string): string {
  const [, month, day] = dayStr.split('-');
  if (!month || !day) return dayStr;
  return `${Number(day)}/${Number(month)}`;
}

function cairoVisitorDay(now = new Date()): string {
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

function topDaySourceLabel(sources: Record<string, number | undefined> | undefined): string {
  if (!sources) return '';
  let bestKey = '';
  let bestVal = 0;
  for (const [k, v] of Object.entries(sources)) {
    const n = Number(v) || 0;
    if (n > bestVal) {
      bestVal = n;
      bestKey = k;
    }
  }
  if (!bestKey || bestVal <= 0) return '';
  const label = (extendedSourceLabels as Record<string, string>)[bestKey] || bestKey;
  return `${label} (${fmtInt(bestVal)})`;
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="جارٍ تحميل إحصائيات المنصة">
      <div className="bg-white rounded-2xl border border-slate-200 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="p-5 space-y-2.5">
            <div className="h-3 w-24 bg-slate-200 rounded" />
            <div className="h-8 w-28 bg-slate-200 rounded" />
            <div className="h-2.5 w-36 bg-slate-100 rounded" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 h-[340px] flex flex-col justify-between">
          <div className="h-4 w-48 bg-slate-200 rounded" />
          <div className="flex items-end gap-2 h-48">
            {[40, 65, 35, 80, 55, 90, 60].map((h, i) => (
              <div key={i} className="flex-1 bg-slate-100 rounded-t" style={{ height: `${h}%` }} />
            ))}
          </div>
          <div className="h-8 w-full bg-slate-50 rounded" />
        </div>
        <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 h-[340px] space-y-4">
          <div className="h-4 w-36 bg-slate-200 rounded" />
          <div className="h-2.5 w-full bg-slate-100 rounded-full" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-5 w-full bg-slate-100 rounded" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function VisitorStats() {
  const [rangeDays, setRangeDays] = useState<RangeDays>(7);
  const [stats, setStats] = useState<VisitorStatsData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [showCampaigns, setShowCampaigns] = useState(false);
  const [selectedUtm, setSelectedUtm] = useState<string>('facebook');
  const [copied, setCopied] = useState(false);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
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
    setSelectedDayIndex(null);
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

  const days = stats?.days || [];
  const periodVisits = days.reduce((sum, day) => sum + day.visitors, 0);
  const avgDailyVisits = days.length > 0 ? periodVisits / days.length : 0;
  const maxDayVisits = Math.max(0, ...days.map((day) => day.visitors));
  const chartCeiling = Math.max(4, Math.ceil((maxDayVisits || 1) / 2) * 2);
  const platform = stats?.platform;

  const sortedSources = useMemo(() => {
    const counts: Record<ExtendedCampaignSource, number> = {
      facebook: 0,
      whatsapp: 0,
      instagram: 0,
      tiktok: 0,
      telegram: 0,
      youtube: 0,
      qr: 0,
      search: 0,
      direct: 0,
      other: 0,
    };

    if (platform?.extendedSources) {
      for (const key of extendedCampaignSources) {
        counts[key] = Number(platform.extendedSources[key]) || 0;
      }
    } else {
      let granularTotal = 0;
      for (const dayRow of days) {
        for (const key of visitorSources) {
          counts[key] += Number(dayRow.sources[key]) || 0;
        }
        const ev = (dayRow.events || {}) as Record<string, number>;
        const t = Number(ev.source_tiktok) || 0;
        const tg = Number(ev.source_telegram) || 0;
        const yt = Number(ev.source_youtube) || 0;
        const qr = Number(ev.source_qr) || 0;
        counts.tiktok += t;
        counts.telegram += tg;
        counts.youtube += yt;
        counts.qr += qr;
        granularTotal += t + tg + yt + qr;
      }
      counts.other = Math.max(0, counts.other - granularTotal);
    }

    return extendedCampaignSources
      .map((source) => ({ source, count: counts[source] }))
      .sort((a, b) => b.count - a.count);
  }, [days, platform]);

  const totalSourceCount = sortedSources.reduce((sum, row) => sum + row.count, 0);
  const topSource = sortedSources[0]?.count > 0 ? sortedSources[0] : null;
  const activeDay = selectedDayIndex !== null && days[selectedDayIndex] ? days[selectedDayIndex] : null;

  const nonCancelledOrders = platform ? Math.max(0, platform.ordersInRange - platform.cancelledOrdersInRange) : 0;
  const avgOrderValue = platform && nonCancelledOrders > 0 ? platform.revenueInRange / nonCancelledOrders : 0;
  const conversionRate =
    platform && periodVisits > 0
      ? fmtPct(platform.uniqueOrderingCustomers || platform.ordersInRange, periodVisits)
      : '—';
  const totalStoreOrders = platform?.topStores.reduce((sum, s) => sum + s.orders, 0) || 0;
  const deviceTotal = platform?.devices.totalEnabled || 0;
  const visitPlatTotal =
    (platform?.visitsByPlatform.web || 0) +
    (platform?.visitsByPlatform.android || 0) +
    (platform?.visitsByPlatform.ios || 0);

  const legacyEventRows = visitorEvents
    .map((event) => ({
      event,
      count: days.reduce((sum, day) => sum + (Number(day.events[event]) || 0), 0),
    }))
    .filter((row) => row.count > 0);
  const legacyEventsTotal = legacyEventRows.reduce((sum, row) => sum + row.count, 0);

  const utmUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sangoub.el7lm.com';
    if (selectedUtm === 'qr') return new URL('/qr', origin).href;
    const url = new URL('/', origin);
    url.searchParams.set('utm_source', selectedUtm);
    return url.href;
  }, [selectedUtm]);

  async function handleCopyUtm() {
    try {
      await navigator.clipboard.writeText(utmUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  // SVG bar chart geometry (fixed coordinate space, scales responsively via viewBox)
  const svgW = 680;
  const svgH = 220;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 30;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const stepX = days.length > 0 ? plotW / days.length : plotW;
  const barW = Math.max(6, Math.min(34, stepX * (days.length <= 7 ? 0.52 : days.length <= 14 ? 0.6 : 0.68)));
  const tickEvery = days.length <= 7 ? 1 : days.length <= 14 ? 2 : 5;
  const gridValues = [0, Math.round(chartCeiling / 2), chartCeiling];

  const todayDisplay = fmtCairoDate(new Date(), { day: 'numeric', month: 'long', year: 'numeric' });
  const startedDisplay = stats?.startedAt
    ? fmtCairoDate(stats.startedAt, { day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  return (
    <section
      className="space-y-4 font-['Tajawal']"
      aria-labelledby="visitor-stats-title"
      dir="rtl"
    >
      {/* 1. Borderless Command Header */}
      <header className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div className="space-y-1">
          <h1
            id="visitor-stats-title"
            className="text-xl font-black text-slate-900 font-['Cairo'] leading-tight tracking-tight"
          >
            الزوار والتحليلات
          </h1>
          <p className="text-xs text-slate-500">
            توقيت القاهرة: {todayDisplay}
            {startedDisplay ? ` · الرصد منذ ${startedDisplay}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 gap-0.5"
            role="group"
            aria-label="الفترة الزمنية"
          >
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setRangeDays(option)}
                className={`h-7 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer tabular-nums ${
                  rangeDays === option
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {fmtInt(option)} يوم
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-expanded={showCampaigns}
            onClick={() => setShowCampaigns((v) => !v)}
            className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              showCampaigns
                ? 'bg-[#fff0e7] border-[#FF5900]/40 text-[#b83f00]'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Share2 size={14} />
            <span>روابط الحملات</span>
            {showCampaigns ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          <button
            type="button"
            onClick={() => setRevision((v) => v + 1)}
            disabled={loading}
            className="h-9 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>تحديث</span>
          </button>
        </div>
      </header>

      {/* 2. On-Demand Inline Campaign & Platform Links Drawer */}
      {showCampaigns && (
        <section
          aria-label="روابط المنصة وقياس الحملات"
          className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <span className="text-xs font-bold text-slate-700">روابط المنصة الرسمية</span>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href="https://sangoub.el7lm.com"
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1.5"
              >
                <Globe size={13} className="text-[#FF5900]" />
                <span>المتجر الإلكتروني</span>
                <ExternalLink size={11} className="text-slate-400" />
              </a>
              <a
                href={PLAY_STORE_TESTER_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1.5 tabular-nums"
              >
                <Smartphone size={13} className="text-[#08766b]" />
                <span>Google Play{androidBuild ? ` · b${fmtInt(androidBuild)}` : ''}</span>
                <ExternalLink size={11} className="text-slate-400" />
              </a>
              {iosStoreUrl ? (
                <a
                  href={iosStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-lg border border-slate-200 bg-slate-900 hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1.5"
                >
                  <Smartphone size={13} />
                  <span>App Store</span>
                  <ExternalLink size={11} />
                </a>
              ) : (
                <span className="h-8 px-3 rounded-lg border border-dashed border-slate-300 text-slate-500 font-bold inline-flex items-center gap-1.5">
                  <Smartphone size={13} />
                  <span>App Store · قريباً</span>
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700 ml-2">إنشاء رابط حملة (UTM):</span>
              {UTM_CHANNELS.map((channel) => (
                <button
                  key={channel.key}
                  type="button"
                  onClick={() => {
                    setSelectedUtm(channel.key);
                    setCopied(false);
                  }}
                  className={`h-7 px-2.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    selectedUtm === channel.key
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {channel.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={utmUrl}
                aria-label="رابط قياس الحملة المختارة"
                className="flex-1 h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 focus:outline-none focus:border-[#007d92]"
              />
              <button
                type="button"
                onClick={() => void handleCopyUtm()}
                className={`h-9 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  copied
                    ? 'bg-[#08766b] text-white'
                    : 'bg-[#FF5900] hover:bg-[#b83f00] text-white'
                }`}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? 'تم النسخ' : 'نسخ الرابط'}</span>
              </button>
            </div>
            {selectedUtm === 'qr' && (
              <p className="text-[11px] text-slate-500">
                رابط قصير مثالي للطباعة كـ QR Code — يحوّل تلقائياً للصفحة الرئيسية ويُحسب في سطر «مطبوعات وQR».
              </p>
            )}
          </div>
        </section>
      )}

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                {error === 'TABLES_NOT_FOUND_ANALYTICS'
                  ? 'جداول إحصائيات الزوار غير مهيأة في قاعدة البيانات.'
                  : error === 'PERMISSION_DENIED_ANALYTICS'
                    ? 'صلاحية قراءة جداول إحصائيات الزوار غير مفعّلة لهذا الحساب.'
                    : error}
              </p>
              <p className="text-amber-800 mt-0.5">تحقق من اتصال الخادم أو صلاحية المدير ثم أعد المحاولة.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRevision((v) => v + 1)}
            className="h-8 px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !stats && !error && <AnalyticsSkeleton />}

      {/* Main Content */}
      {stats && !error && (
        <div className={`space-y-4 transition-opacity duration-150 ${loading ? 'opacity-65' : 'opacity-100'}`}>
          {/* 3. Unified Executive KPI Ledger Band */}
          <section
            aria-label="المؤشرات الرئيسية"
            aria-live="polite"
            className="bg-white rounded-2xl border border-slate-200 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200 overflow-hidden"
          >
            <div className="p-4 sm:p-5">
              <p className="text-xs font-bold text-slate-500">زوار الفترة ({fmtInt(rangeDays)} يوم)</p>
              <p className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums mt-1.5 font-['Cairo']">
                {fmtInt(periodVisits)}
              </p>
              <p className="text-[11px] text-slate-600 mt-1.5 tabular-nums">
                اليوم: <strong className="text-[#FF5900]">{fmtInt(stats.today)}</strong>
                <span className="mx-1.5 text-slate-300">·</span>
                الإجمالي: <strong className="text-slate-800">{fmtInt(stats.total)}</strong>
              </p>
            </div>

            <div className="p-4 sm:p-5">
              <p className="text-xs font-bold text-slate-500">الطلبات ومعدل التحويل</p>
              <p className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums mt-1.5 font-['Cairo']">
                {platform ? fmtInt(platform.ordersInRange) : '—'}
              </p>
              <p className="text-[11px] text-slate-600 mt-1.5 tabular-nums">
                {platform ? (
                  <>
                    اليوم: <strong className="text-slate-800">{fmtInt(platform.ordersToday)}</strong>
                    <span className="mx-1.5 text-slate-300">·</span>
                    التحويل: <strong className="text-[#08766b]">{conversionRate}</strong>
                  </>
                ) : (
                  'بانتظار بيانات الخادم'
                )}
              </p>
            </div>

            <div className="p-4 sm:p-5">
              <p className="text-xs font-bold text-slate-500">إيراد الفترة</p>
              <p className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums mt-1.5 font-['Cairo']">
                {platform ? fmtCurrency(platform.revenueInRange) : '—'}
              </p>
              <p className="text-[11px] text-slate-600 mt-1.5 tabular-nums">
                {platform ? (
                  <>
                    متوسط الطلب: <strong className="text-slate-800">{fmtCurrency(avgOrderValue)}</strong>
                    <span className="mx-1.5 text-slate-300">·</span>
                    مسلّم: <strong className="text-[#08766b]">{fmtInt(platform.deliveredOrdersInRange)}</strong>
                  </>
                ) : (
                  'بدون الطلبات الملغاة'
                )}
              </p>
            </div>

            <div className="p-4 sm:p-5">
              <p className="text-xs font-bold text-slate-500">أجهزة التطبيق والويب</p>
              <p className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums mt-1.5 font-['Cairo']">
                {platform ? fmtInt(platform.devices.totalEnabled) : '—'}
              </p>
              <p className="text-[11px] text-slate-600 mt-1.5 tabular-nums">
                {platform ? (
                  <>
                    نشط 7 أيام: <strong className="text-[#08766b]">{fmtInt(platform.devices.activeLast7Days)}</strong>
                    <span className="mx-1.5 text-slate-300">·</span>
                    جدد: <strong className="text-slate-800">{fmtInt(platform.newCustomersInRange)}</strong>
                  </>
                ) : (
                  'أجهزة مفعّلة للإشعارات'
                )}
              </p>
            </div>
          </section>

          {/* 4. Main Analytical Stage: Trend Chart + Operational Rail */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Primary Interactive SVG Chart */}
            <section
              aria-label="حركة الزيارات اليومية"
              className="xl:col-span-8 bg-white rounded-2xl border border-slate-200 flex flex-col justify-between overflow-hidden"
            >
              <div className="p-4 sm:p-5 pb-2 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-slate-900 font-['Cairo']">
                    حركة الزيارات اليومية
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {activeDay ? (
                      <>
                        {fmtCairoDate(activeDay.day + 'T12:00:00Z', {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'long',
                        })}
                        {' · '}
                        <strong className="text-[#FF5900]">{fmtInt(activeDay.visitors)} زيارة</strong>
                        {topDaySourceLabel(activeDay.sources)
                          ? ` · الأعلى: ${topDaySourceLabel(activeDay.sources)}`
                          : ''}
                      </>
                    ) : (
                      'مرّر المؤشر أو انقر على أي يوم لعرض التفاصيل'
                    )}
                  </p>
                </div>

                {activeDay && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayIndex(null)}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    إلغاء التحديد
                  </button>
                )}
              </div>

              <div className="px-2 sm:px-4 pb-2" dir="ltr">
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="w-full h-auto max-h-[240px] select-none overflow-visible"
                  role="img"
                  aria-label={`رسم بياني للزيارات اليومية خلال آخر ${fmtInt(rangeDays)} يوم`}
                >
                  {/* Horizontal Grid Lines & Y-Axis Labels */}
                  {gridValues.map((val) => {
                    const y = padTop + plotH - (val / chartCeiling) * plotH;
                    return (
                      <g key={val}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={svgW - padRight}
                          y2={y}
                          stroke={val === 0 ? '#CBD5E1' : '#E2E8F0'}
                          strokeWidth={1}
                          strokeDasharray={val === 0 ? undefined : '4 4'}
                        />
                        <text
                          x={padLeft - 8}
                          y={y + 4}
                          textAnchor="end"
                          fontSize="11"
                          fill="#64748B"
                          className="tabular-nums font-medium"
                        >
                          {fmtInt(val)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Bars */}
                  {days.map((day, idx) => {
                    const cx = padLeft + idx * stepX + stepX / 2;
                    const x = cx - barW / 2;
                    const rawH = (day.visitors / chartCeiling) * plotH;
                    const h = day.visitors > 0 ? Math.max(4, rawH) : 2;
                    const y = padTop + plotH - h;
                    const isToday = idx === days.length - 1;
                    const isActive = selectedDayIndex === idx;
                    const fill =
                      day.visitors === 0
                        ? '#E2E8F0'
                        : isActive || (selectedDayIndex === null && isToday)
                          ? '#FF5900'
                          : selectedDayIndex !== null
                            ? '#CBD5E1'
                            : '#1E293B';
                    const showTick = idx % tickEvery === 0 || isToday;

                    return (
                      <g
                        key={day.day}
                        className="cursor-pointer outline-none"
                        tabIndex={0}
                        role="button"
                        aria-label={`${day.day}: ${fmtInt(day.visitors)} زيارة`}
                        onMouseEnter={() => setSelectedDayIndex(idx)}
                        onMouseLeave={() => setSelectedDayIndex(null)}
                        onFocus={() => setSelectedDayIndex(idx)}
                        onBlur={() => setSelectedDayIndex(null)}
                        onClick={() => setSelectedDayIndex((cur) => (cur === idx ? null : idx))}
                      >
                        <rect
                          x={padLeft + idx * stepX}
                          y={padTop}
                          width={stepX}
                          height={plotH}
                          fill="transparent"
                        />
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx={Math.min(5, barW / 2)}
                          fill={fill}
                          style={{ transition: 'fill 150ms ease, height 200ms ease, y 200ms ease' }}
                        />
                        {showTick && (
                          <text
                            x={cx}
                            y={svgH - 8}
                            textAnchor="middle"
                            fontSize="10.5"
                            fill={isActive || isToday ? '#0F172A' : '#64748B'}
                            fontWeight={isActive || isToday ? '700' : '500'}
                            className="tabular-nums"
                          >
                            {fmtDayShort(day.day)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Integrated Footer Summary Strip */}
              <div className="border-t border-slate-100 bg-slate-50/70 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200/70 text-xs">
                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-500 block">المتوسط اليومي</span>
                  <strong className="font-black text-slate-900 tabular-nums mt-0.5 block">
                    {fmtDecimal(avgDailyVisits)}
                  </strong>
                </div>
                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-500 block">أعلى يوم</span>
                  <strong className="font-black text-slate-900 tabular-nums mt-0.5 block">
                    {fmtInt(maxDayVisits)}
                  </strong>
                </div>
                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-500 block">العملاء الطالبون</span>
                  <strong className="font-black text-slate-900 tabular-nums mt-0.5 block">
                    {platform ? fmtInt(platform.uniqueOrderingCustomers) : '—'}
                  </strong>
                </div>
                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-500 block">إجمالي العملاء</span>
                  <strong className="font-black text-slate-900 tabular-nums mt-0.5 block">
                    {platform ? fmtInt(platform.totalCustomers) : '—'}
                  </strong>
                </div>
              </div>
            </section>

            {/* Right Operational Rail */}
            <aside className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 divide-y divide-slate-200 flex flex-col">
              {/* Block A: Platforms & Devices */}
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-black text-slate-900 font-['Cairo']">
                    المنصات والأجهزة
                  </h2>
                  <span className="text-[11px] text-slate-500 font-bold tabular-nums">
                    {fmtInt(deviceTotal)} جهاز
                  </span>
                </div>

                {/* Single Proportional Segmented Bar */}
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5">
                  {deviceTotal > 0 && (
                    <>
                      {(platform?.devices.android || 0) > 0 && (
                        <div
                          className="h-full bg-[#08766b]"
                          style={{ width: `${((platform?.devices.android || 0) / deviceTotal) * 100}%` }}
                          title="Android"
                        />
                      )}
                      {(platform?.devices.ios || 0) > 0 && (
                        <div
                          className="h-full bg-slate-900"
                          style={{ width: `${((platform?.devices.ios || 0) / deviceTotal) * 100}%` }}
                          title="iOS"
                        />
                      )}
                      {(platform?.devices.web || 0) > 0 && (
                        <div
                          className="h-full bg-[#FF5900]"
                          style={{ width: `${((platform?.devices.web || 0) / deviceTotal) * 100}%` }}
                          title="Web"
                        />
                      )}
                    </>
                  )}
                </div>

                <ul className="divide-y divide-slate-100 text-xs">
                  {[
                    {
                      label: 'أندرويد (Android)',
                      dot: 'bg-[#08766b]',
                      devices: platform?.devices.android || 0,
                      visits: platform?.visitsByPlatform.android || 0,
                    },
                    {
                      label: 'آيفون (iOS)',
                      dot: 'bg-slate-900',
                      devices: platform?.devices.ios || 0,
                      visits: platform?.visitsByPlatform.ios || 0,
                    },
                    {
                      label: 'الويب (Web)',
                      dot: 'bg-[#FF5900]',
                      devices: platform?.devices.web || 0,
                      visits: platform?.visitsByPlatform.web || 0,
                    },
                  ].map((row) => (
                    <li key={row.label} className="py-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-bold text-slate-700">
                        <span className={`w-2.5 h-2.5 rounded-full ${row.dot} shrink-0`} />
                        {row.label}
                      </span>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="text-[11px] text-slate-400">
                          {visitPlatTotal > 0 ? `${fmtInt(row.visits)} زيارة` : fmtPct(row.devices, deviceTotal)}
                        </span>
                        <strong className="w-10 text-left font-black text-slate-900">
                          {fmtInt(row.devices)}
                        </strong>
                      </div>
                    </li>
                  ))}
                </ul>

                {visitPlatTotal === 0 && (
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    تفصيل الزيارات حسب المنصة يبدأ تلقائياً مع الزيارات الجديدة من الويب وأندرويد وآيفون.
                  </p>
                )}
              </div>

              {/* Block B: Operations & Engagement */}
              <div className="p-4 sm:p-5 space-y-2.5 flex-1">
                <h2 className="text-sm font-black text-slate-900 font-['Cairo']">
                  التفاعل والعمليات
                </h2>
                <ul className="divide-y divide-slate-100 text-xs">
                  <li className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-bold">نسبة إتمام الطلبات</span>
                    <strong className="text-[#08766b] font-black tabular-nums">
                      {platform ? fmtPct(platform.deliveredOrdersInRange, platform.ordersInRange) : '—'}
                    </strong>
                  </li>
                  <li className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-bold">الطلبات الملغاة</span>
                    <strong className="text-rose-700 font-black tabular-nums">
                      {platform ? fmtInt(platform.cancelledOrdersInRange) : '—'}
                    </strong>
                  </li>
                  <li className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-bold">طلبات فولت (التوصيل المجمّع)</span>
                    <strong className="text-slate-900 font-black tabular-nums">
                      {platform ? fmtInt(platform.voltRequestsInRange) : '—'}
                    </strong>
                  </li>
                  <li className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="text-slate-600 font-bold block">النوافذ الترحيبية (Popups)</span>
                      {platform && (
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {fmtInt(platform.popupStats.views)} مشاهدة · {fmtInt(platform.popupStats.taps)} نقرة
                        </span>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-black text-[11px] tabular-nums">
                      CTR {platform ? fmtPct(platform.popupStats.taps, platform.popupStats.views) : '—'}
                    </span>
                  </li>
                </ul>
              </div>
            </aside>
          </div>

          {/* 5. Comparative Tables: Top Stores + Traffic Sources */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Top Stores Table */}
            <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-sm font-black text-slate-900 font-['Cairo']">
                  أكثر المتاجر نشاطاً
                </h2>
                <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                  آخر {fmtInt(rangeDays)} يوم
                </span>
              </div>

              {!platform || platform.topStores.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-slate-500">
                  لا توجد طلبات مسجلة في هذه الفترة الزمنية.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-100 text-[11px]">
                      <tr>
                        <th className="py-2.5 px-4 font-bold w-8">#</th>
                        <th className="py-2.5 px-3 font-bold">المتجر</th>
                        <th className="py-2.5 px-3 font-bold w-20">الطلبات</th>
                        <th className="py-2.5 px-3 font-bold w-32">الحصة</th>
                        <th className="py-2.5 px-4 font-bold text-left">الإيراد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {platform.topStores.map((store, idx) => {
                        const share = totalStoreOrders > 0 ? (store.orders / totalStoreOrders) * 100 : 0;
                        return (
                          <tr key={store.storeId} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-4 font-bold text-slate-400 tabular-nums">
                              {fmtInt(idx + 1)}
                            </td>
                            <td className="py-3 px-3 font-bold text-slate-900">{store.storeName}</td>
                            <td className="py-3 px-3 font-black text-slate-900 tabular-nums">
                              {fmtInt(store.orders)}
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[#08766b] rounded-full"
                                    style={{ width: `${share}%` }}
                                  />
                                </div>
                                <span className="text-[11px] text-slate-500 tabular-nums w-10 text-left">
                                  {fmtDecimal(share)}%
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-bold text-slate-800 text-left tabular-nums">
                              {fmtCurrency(store.revenue)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Traffic Sources Table */}
            <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-slate-900 font-['Cairo']">
                  مصادر الزيارات
                </h2>
                {topSource && (
                  <span className="text-[11px] font-bold text-[#b83f00] bg-[#fff0e7] px-2 py-0.5 rounded-md tabular-nums">
                    الأعلى: {extendedSourceLabels[topSource.source]}
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-100 text-[11px]">
                    <tr>
                      <th className="py-2.5 px-4 font-bold">المصدر</th>
                      <th className="py-2.5 px-3 font-bold w-28">النسبة</th>
                      <th className="py-2.5 px-4 font-bold text-left w-20">الزيارات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedSources.map((row) => {
                      const share = totalSourceCount > 0 ? (row.count / totalSourceCount) * 100 : 0;
                      const muted = row.count === 0;
                      return (
                        <tr
                          key={row.source}
                          className={`transition-colors ${muted ? 'text-slate-400' : 'hover:bg-slate-50/70 text-slate-800'}`}
                        >
                          <td className={`py-2.5 px-4 ${muted ? 'font-medium' : 'font-bold text-slate-900'}`}>
                            {extendedSourceLabels[row.source]}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                {row.count > 0 && (
                                  <div
                                    className="h-full bg-[#FF5900] rounded-full"
                                    style={{ width: `${share}%` }}
                                  />
                                )}
                              </div>
                              <span className="text-[11px] tabular-nums w-10 text-left">
                                {row.count > 0 ? `${fmtDecimal(share)}%` : '0%'}
                              </span>
                            </div>
                          </td>
                          <td className={`py-2.5 px-4 text-left tabular-nums ${muted ? 'font-medium' : 'font-black text-slate-900'}`}>
                            {fmtInt(row.count)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {legacyEventsTotal > 0 && (
            <details className="bg-white border border-slate-200 rounded-2xl px-4 py-2.5 text-xs text-slate-600">
              <summary className="cursor-pointer font-bold tabular-nums">
                أحداث سابقة مسجّلة ({fmtInt(legacyEventsTotal)})
              </summary>
              <ul className="mt-2 divide-y divide-slate-100">
                {legacyEventRows.map((row) => (
                  <li key={row.event} className="py-1.5 flex items-center justify-between">
                    <span>{eventLabels[row.event]}</span>
                    <strong className="font-bold tabular-nums text-slate-900">{fmtInt(row.count)}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        تُحسب الزيارات يومياً بتوقيت القاهرة لكل جهاز أو متصفح بشكل مجهول دون تخزين أسماء أو أرقام هواتف.
      </p>
    </section>
  );
}
