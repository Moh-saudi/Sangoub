import { useEffect, useState } from 'react';
import {
  Users,
  Smartphone,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  Share2,
  Activity,
  BarChart3,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { apiUrl } from '../lib/apiUrl';
import { eventLabels, sourceLabels, visitorEvents, visitorSources, type VisitorStatsData } from '../types/siteAnalytics';
import {
  PLAY_STORE_TESTER_URL,
  getSavedClarityProjectId,
  saveClarityProjectId,
  initMicrosoftClarity,
} from '../utils/siteAnalytics';

function cairoVisitorDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

async function fetchFromSupabaseDirect(): Promise<VisitorStatsData> {
  const day = cairoVisitorDay();
  const keys = Array.from({ length: 7 }, (_, index) => cairoVisitorDay(new Date(Date.parse(day + 'T12:00:00Z') - (6 - index) * 86400000)));
  const [{ data: totals, error: totalsErr }, { data: records, error: recordsErr }] = await Promise.all([
    supabase.from('site_visitor_totals').select('visitors,started_at,analytics_started_at').eq('id', true).maybeSingle(),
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
    console.warn('Visitor stats direct query notice:', err);
  }

  const byDay = new Map((records || []).map((record: any) => [String(record.day).slice(0, 10), record]));
  const days = keys.map(key => {
    const record: any = byDay.get(key);
    return { day: key, visitors: Number(record?.visitors) || 0, sources: record?.sources || {}, events: record?.events || {} };
  });
  return {
    total: Number(totals?.visitors) || 0,
    today: days[6]?.visitors || 0,
    day: days[6]?.day || day,
    days,
    startedAt: totals?.started_at || null,
    analyticsStartedAt: totals?.analytics_started_at || null
  };
}

const FIX_SQL = `-- 1. إنشاء جداول إحصائيات زوار سنجوب
CREATE TABLE IF NOT EXISTS public.site_visitors (
  visitor_hash text PRIMARY KEY CHECK (visitor_hash ~ '^[a-f0-9]{64}$'),
  last_day date NOT NULL,
  source text NOT NULL DEFAULT 'direct',
  events jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.site_visitor_days (
  day date PRIMARY KEY,
  visitors bigint NOT NULL DEFAULT 0,
  sources jsonb NOT NULL DEFAULT '{}'::jsonb,
  events jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.site_visitor_totals (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  visitors bigint NOT NULL DEFAULT 0,
  started_at timestamptz,
  analytics_started_at timestamptz
);

-- 2. تفعيل نظام الأمان وصلاحيات القراءة للوحة التحكم
ALTER TABLE public.site_visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_visitor_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_visitor_totals ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.site_visitor_totals TO anon, authenticated;
GRANT SELECT ON public.site_visitor_days TO anon, authenticated;

DROP POLICY IF EXISTS "Allow select visitor totals" ON public.site_visitor_totals;
DROP POLICY IF EXISTS "Allow select visitor days" ON public.site_visitor_days;

CREATE POLICY "Allow select visitor totals" ON public.site_visitor_totals FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Allow select visitor days" ON public.site_visitor_days FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.site_visitor_totals (id, visitors, started_at, analytics_started_at)
VALUES (true, 0, now(), now()) ON CONFLICT (id) DO NOTHING;

-- 3. دالة تسجيل الزيارة المشفرة
CREATE OR REPLACE FUNCTION public.record_sangoub_site_visit(p_hash text, p_day date, p_source text, p_event text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_old public.site_visitors%ROWTYPE; v_exists boolean; v_same boolean; v_new_source boolean; v_new_event boolean; v_new_visitor boolean;
BEGIN
  IF p_hash !~ '^[a-f0-9]{64}$' OR p_source NOT IN ('facebook','whatsapp','instagram','search','other','direct')
    OR (p_event IS NOT NULL AND p_event NOT IN ('mascot_open','breakfast','supermarket','review_breakfast','review_supermarket','whatsapp_breakfast','whatsapp_supermarket','whatsapp_support')) THEN
    RAISE EXCEPTION 'INVALID_SITE_VISIT' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.site_visitor_totals(id,visitors,started_at,analytics_started_at)
  VALUES(true,0,now(),now()) ON CONFLICT(id) DO NOTHING;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_hash,0));
  SELECT * INTO v_old FROM public.site_visitors WHERE visitor_hash=p_hash FOR UPDATE;
  v_exists := FOUND;
  v_new_visitor := NOT v_exists;
  v_same := v_exists AND v_old.last_day=p_day;
  v_new_source := NOT v_same OR NULLIF(v_old.source,'') IS NULL;
  v_new_event := p_event IS NOT NULL AND (NOT v_same OR NOT (v_old.events ? p_event));
  IF NOT v_same OR v_new_source OR v_new_event THEN
    INSERT INTO public.site_visitors(visitor_hash,last_day,source,events)
    VALUES(p_hash,p_day,p_source,CASE WHEN p_event IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(p_event) END)
    ON CONFLICT(visitor_hash) DO UPDATE SET last_day=EXCLUDED.last_day,
      source=CASE WHEN v_new_source THEN p_source ELSE public.site_visitors.source END,
      events=CASE WHEN v_same AND p_event IS NOT NULL AND v_new_event THEN public.site_visitors.events || jsonb_build_array(p_event)
        WHEN NOT v_same AND p_event IS NOT NULL THEN jsonb_build_array(p_event)
        WHEN NOT v_same THEN '[]'::jsonb ELSE public.site_visitors.events END;
    INSERT INTO public.site_visitor_days(day,visitors,sources,events)
    VALUES(p_day,CASE WHEN v_same THEN 0 ELSE 1 END,
      CASE WHEN v_new_source THEN jsonb_build_object(p_source,1) ELSE '{}'::jsonb END,
      CASE WHEN v_new_event THEN jsonb_build_object(p_event,1) ELSE '{}'::jsonb END)
    ON CONFLICT(day) DO UPDATE SET
      visitors=public.site_visitor_days.visitors+EXCLUDED.visitors,
      sources=CASE WHEN v_new_source THEN jsonb_set(public.site_visitor_days.sources,ARRAY[p_source],to_jsonb(COALESCE((public.site_visitor_days.sources->>p_source)::bigint,0)+1),true) ELSE public.site_visitor_days.sources END,
      events=CASE WHEN v_new_event THEN jsonb_set(public.site_visitor_days.events,ARRAY[p_event],to_jsonb(COALESCE((public.site_visitor_days.events->>p_event)::bigint,0)+1),true) ELSE public.site_visitor_days.events END;
  END IF;
  IF v_new_visitor THEN UPDATE public.site_visitor_totals SET visitors=visitors+1 WHERE id=true; END IF;
  UPDATE public.site_visitor_totals SET analytics_started_at=COALESCE(analytics_started_at,now()),started_at=COALESCE(started_at,now()) WHERE id=true;
END $$;

GRANT EXECUTE ON FUNCTION public.record_sangoub_site_visit(text, date, text, text) TO anon, authenticated;`;

export function VisitorStats() {
 const [stats, setStats] = useState<VisitorStatsData | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false), [revision, setRevision] = useState(0), [copied, setCopied] = useState(''), [sqlCopied, setSqlCopied] = useState(false);
 const [clarityId, setClarityId] = useState(() => getSavedClarityProjectId());
 const [claritySaved, setClaritySaved] = useState(false);
 useEffect(() => {
  const controller = new AbortController();setLoading(true);setError('');
  (async () => {
   try {
    const { data: { session } } = await supabase.auth.getSession();
    let data: VisitorStatsData | null = null;
    try {
      if (session?.access_token) {
        const response = await fetch(apiUrl('/api/visitors'), { headers: { Authorization: 'Bearer ' + session.access_token }, signal: controller.signal });
        const text = await response.text();
        if (response.ok && text.trim().startsWith('{')) {
          data = JSON.parse(text);
        }
      }
    } catch {}

    if (!data) {
      data = await fetchFromSupabaseDirect();
    }

    if (!controller.signal.aborted && data) setStats(data);
   } catch (e: any) {
     if (!controller.signal.aborted) {
       if (e?.message === 'PERMISSION_DENIED_ANALYTICS' || e?.message === 'TABLES_NOT_FOUND_ANALYTICS') {
         setError(e.message);
       } else {
         try {
           const direct = await fetchFromSupabaseDirect();
           setStats(direct);
         } catch (directErr: any) {
           if (directErr?.message === 'PERMISSION_DENIED_ANALYTICS' || directErr?.message === 'TABLES_NOT_FOUND_ANALYTICS') {
             setError(directErr.message);
           } else {
             setError('تعذر قراءة إحصائيات الزوار حالياً.');
           }
         }
       }
     }
   }
   finally { if (!controller.signal.aborted) setLoading(false); }
  })();
  return () => controller.abort();
 }, [revision]);
 const number = (value: number) => value.toLocaleString('ar-EG');
 const days = stats?.days || [], weekVisits = days.reduce((sum, day) => sum + day.visitors, 0);
 const eventCount = (event: typeof visitorEvents[number]) => days.reduce((sum, day) => sum + (day.events[event] || 0), 0);
 const rate = (count: number) => weekVisits ? (count / weekVisits * 100).toLocaleString('ar-EG', { maximumFractionDigits: 1 }) + '٪' : '—';
 const sourceRows = visitorSources.map(source => ({source, count: days.reduce((sum, day) => sum + (day.sources[source] || 0), 0)}));
 const unknown = Math.max(0, weekVisits - sourceRows.reduce((sum, row) => sum + row.count, 0));
 const max = Math.max(1, ...days.map(day => day.visitors));
 const link = (source: string) => { const url = new URL('/', window.location.origin);url.searchParams.set('utm_source', source);return url.href; };
 const campaignChannels = [
   { key: 'facebook', label: 'فيسبوك', url: link('facebook') },
   { key: 'whatsapp', label: 'واتساب', url: link('whatsapp') },
   { key: 'instagram', label: 'إنستغرام', url: link('instagram') },
   { key: 'tiktok', label: 'تيك توك', url: link('tiktok') },
   { key: 'telegram', label: 'تليجرام', url: link('telegram') },
   { key: 'youtube', label: 'يوتيوب', url: link('youtube') },
   { key: 'search', label: 'جوجل / بحث', url: link('search') },
   { key: 'mobile_app', label: 'حملة تطبيق الموبايل (ويب)', url: link('mobile_app') },
   { key: 'play_testers', label: 'تطبيق الأندرويد (رابط المختبرين Play Store)', url: PLAY_STORE_TESTER_URL },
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
 const handleSaveClarity = () => {
   saveClarityProjectId(clarityId);
   initMicrosoftClarity(clarityId);
   setClaritySaved(true);
   setTimeout(() => setClaritySaved(false), 2500);
 };
 return <section className="space-y-4 animate-in fade-in duration-200" aria-labelledby="visitor-stats-title" dir="rtl">
  <div className="bg-white rounded-2xl p-4 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
    <div className="flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-[#FF5900] text-white flex items-center justify-center shrink-0">
        <Users size={19} />
      </div>
      <div>
        <h1 id="visitor-stats-title" className="text-base font-black text-slate-900 font-['Cairo']">
          زوار الموقع وتطبيق الموبايل
        </h1>
        <p className="text-xs text-slate-500">
          متابعة الزيارات ومصادر الحملات وتفاعل المستخدمين على الويب وتطبيق الأندرويد وMicrosoft Clarity.
        </p>
      </div>
    </div>
    <button
      type="button"
      className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
      disabled={loading}
      onClick={() => setRevision(value => value + 1)}
    >
      <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
      <span>تحديث الإحصائيات</span>
    </button>
  </div>

  {/* Direct Mobile App Tester & Microsoft Clarity Bar */}
  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
    <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
          <Smartphone size={15} className="text-[#FF5900]" />
          <span>الربط المباشر بتطبيق الموبايل (رابط المختبرين Google Play)</span>
        </span>
        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black">
          com.el7lm.sangoub
        </span>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          readOnly
          dir="ltr"
          value={PLAY_STORE_TESTER_URL}
          aria-label="رابط المختبرين على Google Play"
          className="flex-1 h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs text-slate-800"
        />
        <button
          type="button"
          onClick={() => void copyText('play_store_top', PLAY_STORE_TESTER_URL)}
          className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
        >
          {copied === 'play_store_top' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
          <span>{copied === 'play_store_top' ? 'تم النسخ' : 'نسخ'}</span>
        </button>
        <a
          href={PLAY_STORE_TESTER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="h-9 px-3 rounded-xl bg-[#FF5900] hover:bg-[#e55000] text-white text-xs font-bold flex items-center gap-1 shrink-0"
        >
          <ExternalLink size={13} />
          <span>فتح</span>
        </a>
      </div>
      <p className="text-[11px] text-slate-500">
        يُسجّل التطبيق زياراته وتفاعلاته تلقائياً عبر <code>recordSiteAnalytics</code> مع وسم المنصة في Microsoft Clarity.
      </p>
    </div>

    <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
          <Activity size={15} className="text-indigo-600" />
          <span>تحليلات Microsoft Clarity (تسجيلات الجلسات والخرائط الحرارية)</span>
        </span>
        <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
          clarityId ? 'bg-indigo-50 text-indigo-800 border-indigo-200' : 'bg-amber-50 text-amber-800 border-amber-200'
        }`}>
          {clarityId ? `مفعل (${clarityId})` : 'غير مربوط'}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          dir="ltr"
          placeholder="Clarity Project ID (مثال: abcd1234ef)"
          value={clarityId}
          onChange={(e) => setClarityId(e.target.value)}
          aria-label="معرف مشروع Microsoft Clarity"
          className="flex-1 h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
        />
        <button
          type="button"
          onClick={handleSaveClarity}
          className="h-9 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0"
        >
          {claritySaved ? 'تم التفعيل ✓' : 'حفظ وتفعيل'}
        </button>
        <a
          href="https://clarity.microsoft.com/projects"
          target="_blank"
          rel="noopener noreferrer"
          className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 shrink-0"
        >
          <ExternalLink size={13} />
          <span>Clarity</span>
        </a>
      </div>
      <p className="text-[11px] text-slate-500">
        اربط معرف مشروع Clarity هنا أو عبر <code>VITE_CLARITY_PROJECT_ID</code> لتتبع الويب والموبايل في نفس لوحة Clarity.
      </p>
    </div>
  </div>
  {error === 'PERMISSION_DENIED_ANALYTICS' || error === 'TABLES_NOT_FOUND_ANALYTICS' ? (
    <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs space-y-3 font-bold text-amber-950 mb-4" dir="rtl">
      <div className="flex items-center gap-2 text-amber-800">
        <span className="text-base">🔒</span>
        <span className="font-black text-sm">
          {error === 'TABLES_NOT_FOUND_ANALYTICS'
            ? 'تنبيه: جداول إحصائيات الزوار غير منشأة في Supabase بعد'
            : 'يتطلب عرض إحصائيات الزوار تفعيل صلاحية القراءة في Supabase'}
        </span>
      </div>
      <p className="font-normal text-amber-900 leading-relaxed">
        {error === 'TABLES_NOT_FOUND_ANALYTICS'
          ? 'لبدء جمع إحصائيات الزوار وعرضها في لوحة التحكم، يرجى تشغيل سكريبت الإحصائيات أدناه لمرة واحدة في محرر SQL بـ Supabase.'
          : 'جداول إحصائيات الزوار (site_visitor_totals و site_visitor_days) مفعل عليها نظام الأمان، ولتمكين لوحة التحكم من قراءتها يرجى تشغيل سكريبت الصلاحيات لمرة واحدة في محرر SQL بـ Supabase.'}
      </p>
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(FIX_SQL);
              setSqlCopied(true);
              setTimeout(() => setSqlCopied(false), 3000);
            } catch {}
          }}
          className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-black text-xs transition cursor-pointer shadow-xs flex items-center gap-1.5"
        >
          <span>{sqlCopied ? 'تم نسخ كود SQL بنجاح ✓' : 'نسخ كود إنشاء الجداول وتفعيل الصلاحيات (SQL) 📋'}</span>
        </button>
        <span className="text-[11px] text-amber-700 font-normal">الملف متوفر أيضاً في: <code>scripts/supabase_analytics_v1.sql</code></span>
      </div>
    </div>
  ) : error ? (
    <p role="alert" className="ops-warning">{error}</p>
  ) : null}
  {loading && <p role="status" className="text-xs font-bold text-slate-600">جارٍ تحميل العدد…</p>}
  {stats && !loading && !error && <>
   {stats.total === 0 && (
     <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 font-medium">
       تم تفعيل عداد الزوار في واجهة المتجر وتطبيق الموبايل بنجاح. سيبدأ رصد الإحصائيات فور التصفح.
     </div>
   )}
   <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" aria-live="polite">
     <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
       <span className="text-[11px] font-bold text-slate-500 block">إجمالي الزوار</span>
       <strong className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1 block">{number(stats.total)}</strong>
     </div>
     <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
       <span className="text-[11px] font-bold text-slate-500 block">زوار اليوم ({stats.day})</span>
       <strong className="text-xl font-black font-mono tabular-nums text-[#FF5900] mt-1 block">{number(stats.today)}</strong>
     </div>
     <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
       <span className="text-[11px] font-bold text-slate-500 block">زيارات آخر 7 أيام</span>
       <strong className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1 block">{number(weekVisits)}</strong>
     </div>
     <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
       <span className="text-[11px] font-bold text-slate-500 block">أعلى مصدر هذا الأسبوع</span>
       <strong className="text-sm font-black text-emerald-700 mt-1.5 block truncate">
         {sourceRows.sort((a, b) => b.count - a.count)[0]?.count
           ? `${sourceLabels[sourceRows.sort((a, b) => b.count - a.count)[0].source]} (${number(sourceRows.sort((a, b) => b.count - a.count)[0].count)})`
           : 'بانتظار الزيارات'}
       </strong>
     </div>
   </div>

   <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
    <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5"><BarChart3 size={15} className="text-[#FF5900]" />آخر 7 أيام</h2>
        <span className="text-[11px] text-slate-500 font-bold">مجموع الفترة: {number(weekVisits)}</span>
      </div>
      <ul className="space-y-2 text-xs">
        {days.map(day => (
          <li key={day.day} className="flex items-center gap-2.5">
            <time dateTime={day.day} className="w-24 shrink-0 text-slate-600 font-bold">
              {new Date(day.day + 'T12:00:00Z').toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'short', day: 'numeric', month: 'numeric' })}
            </time>
            <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-[#FF5900] rounded-full" style={{ width: `${(day.visitors / max) * 100}%` }} />
            </div>
            <strong className="w-10 text-left font-mono font-black text-slate-900 tabular-nums">{number(day.visitors)}</strong>
          </li>
        ))}
      </ul>
    </section>

    <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
      <h2 className="text-sm font-black text-slate-900">مصادر الزيارات · آخر 7 أيام</h2>
      <ul className="divide-y divide-slate-100 text-xs">
        {sourceRows.sort((a, b) => b.count - a.count).map(row => (
          <li key={row.source} className="py-2 flex items-center justify-between">
            <span className="font-bold text-slate-700">{sourceLabels[row.source]}</span>
            <strong className="font-mono font-black text-slate-900 tabular-nums">{number(row.count)}</strong>
          </li>
        ))}
        {unknown > 0 && (
          <li className="py-2 flex items-center justify-between">
            <span className="font-bold text-slate-500">زيارات قبل تصنيف المصادر</span>
            <strong className="font-mono font-black text-slate-700 tabular-nums">{number(unknown)}</strong>
          </li>
        )}
      </ul>
    </section>

    <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
      <h2 className="text-sm font-black text-slate-900">التفاعل مع سنجوب · آخر 7 أيام</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
            <tr><th className="py-2 px-3">الإجراء</th><th className="py-2 px-3">العدد</th><th className="py-2 px-3">النسبة</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visitorEvents.map(event => (
              <tr key={event}>
                <td className="py-2 px-3 font-bold text-slate-800">{eventLabels[event]}</td>
                <td className="py-2 px-3 font-mono font-black text-slate-900 tabular-nums">{number(eventCount(event))}</td>
                <td className="py-2 px-3 font-mono text-slate-600 tabular-nums">{rate(eventCount(event))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>

    <section className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
          <Share2 size={15} className="text-[#FF5900]" />
          <span>روابط قياس القنوات والحملات</span>
        </h2>
        <span role="status" className="text-[11px] font-bold text-emerald-700">
          {copied === 'error' ? 'تعذر النسخ؛ انسخ الرابط يدوياً' : copied ? 'تم نسخ الرابط ✓' : ''}
        </span>
      </div>
      <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
        {campaignChannels.map((ch) => (
          <div key={ch.key} className="flex items-center gap-2 text-xs">
            <span className="w-36 shrink-0 font-bold text-slate-700 truncate" title={ch.label}>{ch.label}</span>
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
  </>}
  <p className="text-[11px] text-slate-500">
    تشمل هذه الإحصائيات زوار الويب وتطبيق الموبايل (<code>com.el7lm.sangoub</code>)؛ وتُحسب الزيارات بصورة تقريبية دون تخزين أسماء أو أرقام هواتف.
  </p>
 </section>;
}
