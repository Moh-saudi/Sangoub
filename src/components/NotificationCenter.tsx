import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { authenticatedApi } from '../lib/authenticatedApi';
import { supabase } from '../lib/supabase';
import { apiUrl } from '../lib/apiUrl';
import type { Store } from '../types';
import { uploadCatalogImage } from '../lib/catalogImages';
import { appAlert } from '../lib/appDialog';
import {
  AlertCircle,
  Bell,
  Bike,
  CheckCircle2,
  Download,
  ExternalLink,
  HelpCircle,
  History,
  Image as ImageIcon,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  Send,
  ShoppingBag,
  Smartphone,
  Store as StoreIcon,
  Upload,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { NotificationPersonPicker, type NotificationPerson } from './NotificationPersonPicker';

interface NotificationCenterProps {
  stores?: Store[];
}

type AudienceKey = 'all' | 'clients' | 'couriers' | 'stores' | 'single';
type NotificationType = 'promo' | 'operational' | 'alert' | 'general';

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  audience: AudienceKey;
  type: NotificationType;
  targetScreen?: string;
  targetId?: string;
  imageUrl?: string;
  senderEmail?: string;
  recipientCount?: number;
  successCount?: number;
  failureCount?: number;
  fcmDeliveryStatus?: string;
  channels?: string[];
  emailRecipientCount?: number;
  emailSentCount?: number;
  emailFailedCount?: number;
  emailDeliveryStatus?: string;
  emailError?: string | null;
  createdAt?: any;
}

interface AudienceStatsBucket {
  users: number;
  pushDevices: number;
  emails: number;
}

interface ChannelStatsResponse {
  pushProviderConfigured: boolean;
  emailProviderConfigured: boolean;
  resendFromEmail: string;
  audiences: Record<AudienceKey, AudienceStatsBucket>;
}

// The official colored logo on a 2:1 canvas, so Android's expanded
// notification shows it whole instead of cropping a square image.
const UPDATE_IMAGE = '/brand/sangoub-update-banner.png';
const UPDATE_BODY = 'نسخة أحدث من سنجوب متاحة الآن. اضغط هنا للتحديث\nنسعد بخدمتكم';

const TEMPLATES: Array<{
  label: string;
  type: NotificationType;
  audience: AudienceKey;
  targetScreen: string;
  title: string;
  body: string;
  imageUrl?: string;
}> = [
  {
    label: 'تحديث التطبيق (يفتح المتجر عند الضغط)',
    type: 'general',
    audience: 'all',
    targetScreen: 'app_update',
    title: 'تحديث جديد لتطبيق سنجوب',
    body: UPDATE_BODY,
    imageUrl: UPDATE_IMAGE,
  },
  {
    label: 'إفطار الحي الحكومي',
    type: 'promo',
    audience: 'clients',
    targetScreen: 'offers',
    title: 'وجبات الإفطار الساخنة في الحي الحكومي',
    body: 'الفول، الفلافل، والمخبوزات الطازجة تصلك إلى مكتبك في الوزارات بالعاصمة الإدارية خلال 25 دقيقة فقط.',
  },
  {
    label: 'توصيل سريع للشروق',
    type: 'promo',
    audience: 'clients',
    targetScreen: 'home',
    title: 'أشهى وجبات الغداء في الشروق جاهزة الآن',
    body: 'مندوبنا بالقرب منك! اطلب وجبتك المفضلة واستمتع بتوصيل قياسي لباب منزلك.',
  },
  {
    label: 'كوبون خصم حصري',
    type: 'promo',
    audience: 'all',
    targetScreen: 'offers',
    title: 'خصم 15% على جميع طلبات اليوم',
    body: 'استخدم كود [CAPITAL] عند الدفع واحصل على خصم فوري على وجباتك المفضلة لفترة محدودة.',
  },
  {
    label: 'تنبيه للمناديب والأسطول',
    type: 'operational',
    audience: 'couriers',
    targetScreen: 'courier-tasks',
    title: 'تنبيه تشغيلي: أوقات الذروة الحالية',
    body: 'يرجى التواجد بالقرب من المطابخ المركزية بالحي الحكومي لسرعة استلام وتوصيل الطلبات للعملاء.',
  },
  {
    label: 'شركاء المتاجر والمطابخ',
    type: 'operational',
    audience: 'stores',
    targetScreen: 'kitchen',
    title: 'متابعة وتأكيد جاهزية الطلبات',
    body: 'يرجى من مسؤولي المطابخ التحقق من شاشة التحضير وتسليم الوجبات للمناديب في الوقت المحدد.',
  },
];

const AUDIENCE_OPTIONS: Array<{ id: AudienceKey; label: string; Icon: any }> = [
  { id: 'all', label: 'الجميع', Icon: Users },
  { id: 'clients', label: 'العملاء', Icon: ShoppingBag },
  { id: 'couriers', label: 'المناديب', Icon: Bike },
  { id: 'stores', label: 'المتاجر', Icon: StoreIcon },
  { id: 'single', label: 'شخص محدد', Icon: UserRound },
];

export function NotificationCenter({ stores = [] }: NotificationCenterProps) {
  const [activeTab, setActiveTab] = useState<'compose' | 'history'>('compose');
  const [previewMode, setPreviewMode] = useState<'phone' | 'email'>('phone');

  // Form State
  const [title, setTitle] = useState('تحديث جديد لتطبيق سنجوب');
  const [body, setBody] = useState(UPDATE_BODY);
  const [audience, setAudience] = useState<AudienceKey>('all');
  const [person, setPerson] = useState<NotificationPerson | null>(null);
  const [type, setType] = useState<NotificationType>('general');
  const [targetScreen, setTargetScreen] = useState('app_update');
  const [targetId, setTargetId] = useState('');
  const [imageUrl, setImageUrl] = useState(UPDATE_IMAGE);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);

  // Delivery Channels
  const [sendPush, setSendPush] = useState(true);
  const [sendEmail, setSendEmail] = useState(false);
  const [emailSubject, setEmailSubject] = useState('');
  const [extraEmails, setExtraEmails] = useState('');
  const [showResendGuide, setShowResendGuide] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  // Stats & Submission State
  const [stats, setStats] = useState<ChannelStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ success: boolean; message: string; count?: number } | null>(null);

  // History State
  const [history, setHistory] = useState<NotificationItem[]>([]);
  const [filterAudience, setFilterAudience] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');

  const loadCenterData = useCallback(async () => {
    setLoadingStats(true);
    try {
      const [listData, statsData] = await Promise.all([
        authenticatedApi('/api/notifications', { action: 'list' }),
        authenticatedApi('/api/notifications', { action: 'stats' }).catch(() => null),
      ]);
      if (Array.isArray(listData?.notifications)) {
        setHistory(listData.notifications);
      }
      if (statsData?.ok && statsData?.audiences) {
        setStats({
          pushProviderConfigured: Boolean(statsData.pushProviderConfigured),
          emailProviderConfigured: Boolean(statsData.emailProviderConfigured),
          resendFromEmail: String(statsData.resendFromEmail || 'notifications@sangoub.el7lm.com'),
          audiences: statsData.audiences,
        });
      }
    } catch (e) {
      setFeedback({
        success: false,
        message: e instanceof Error ? e.message : 'تعذر تحميل بيانات مركز الإشعارات.',
      });
    } finally {
      setLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadCenterData();
    };
    void run();
    const timer = setInterval(() => {
      if (!document.hidden) void loadCenterData();
    }, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loadCenterData]);

  const handleBannerImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingBanner(true);
    try {
      const res = await uploadCatalogImage('banners', 'notif-' + Date.now(), file);
      if (res?.url) {
        setImageUrl(res.url);
      }
    } catch (err: any) {
      void appAlert({
        tone: 'danger',
        icon: 'alert',
        eyebrow: 'خطأ في الرفع',
        title: 'تعذر رفع صورة الإشعار',
        description: err?.message || 'تعذر رفع صورة الإشعار، تأكد من حجم الملف ونوعه ثم أعد المحاولة.',
      });
    } finally {
      setIsUploadingBanner(false);
      if (e.target) e.target.value = '';
    }
  };

  const pickSelf = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      setFeedback({ success: false, message: 'يرجى تسجيل الدخول بحساب الإدارة.' });
      return;
    }
    setFeedback(null);
    setPerson({
      id: session.user.id, name: 'حسابي', phone: '', role: 'admin',
      devices: stats?.audiences?.single?.pushDevices ?? 0,
    });
  };

  const handleApplyTemplate = (tmpl: (typeof TEMPLATES)[number]) => {
    setTitle(tmpl.title);
    setBody(tmpl.body);
    setAudience(tmpl.audience);
    setType(tmpl.type);
    setTargetScreen(tmpl.targetScreen);
    setImageUrl(tmpl.imageUrl ?? '');
    setFeedback(null);
  };

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    setFeedback(null);
    try {
      const data = await authenticatedApi('/api/notifications', {
        action: 'test-email',
        title: emailSubject.trim() || title,
        body,
        targetScreen,
        targetId: targetId || undefined,
        imageUrl: imageUrl || undefined,
      });
      setFeedback({
        success: true,
        message: data?.message || 'تم إرسال الرسالة التجريبية عبر Resend بنجاح.',
      });
    } catch (err: any) {
      setFeedback({
        success: false,
        message: err?.message || 'تعذر إرسال البريد التجريبي عبر Resend.',
      });
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendPush && !sendEmail) {
      setFeedback({
        success: false,
        message: 'اختر قناة إرسال واحدة على الأقل (إشعار التطبيق أو البريد الإلكتروني).',
      });
      return;
    }
    if (!title.trim() || !body.trim()) {
      setFeedback({ success: false, message: 'يرجى كتابة عنوان الإشعار ونصه.' });
      return;
    }

    if (audience === 'single' && !person) {
      setFeedback({ success: false, message: 'اختر الشخص الذي سيصله الإشعار.' });
      return;
    }

    setSending(true);
    setFeedback(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('يرجى تسجيل الدخول بحساب الإدارة.');

      const token = session.access_token;
      const targetUid = audience === 'single' ? person?.id : undefined;
      const response = await fetch(apiUrl('/api/notifications'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title,
          body,
          audience,
          type,
          targetScreen,
          targetId: targetId || undefined,
          targetUid: targetUid || undefined,
          imageUrl: imageUrl || undefined,
          sendPush,
          sendEmail,
          emailSubject: emailSubject.trim() || undefined,
          extraEmails: extraEmails.trim() || undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'تعذر إرسال الإشعار.');
      }

      const emailBlockedOnly =
        sendEmail && data.emailDeliveryStatus === 'unconfigured' && !sendPush;
      // Saved in the inbox but reached no signed-in phone: say so, not "sent".
      const reachedNoPhone = sendPush && !sendEmail && !(Number(data.successCount) > 0);
      setFeedback({
        success: !emailBlockedOnly && !reachedNoPhone,
        message: data.message || 'تم تنفيذ حملة الإشعارات.',
        count: data.recipientCount,
      });
      void loadCenterData();
    } catch (err: any) {
      setFeedback({
        success: false,
        message: err.message || 'حدث خطأ أثناء إرسال الإشعار.',
      });
    } finally {
      setSending(false);
    }
  };

  const filteredHistory = history.filter((item) => {
    if (filterAudience !== 'all' && item.audience !== filterAudience) return false;
    if (filterType !== 'all' && item.type !== filterType) return false;
    return true;
  });

  const formatTimestamp = (ts: any) => {
    if (!ts) return 'الآن';
    const date = ts.toDate ? ts.toDate() : new Date(ts);
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: 'Africa/Cairo',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  };

  const selectedAudienceStats = stats?.audiences?.[audience];
  const audienceLabel = AUDIENCE_OPTIONS.find((item) => item.id === audience)?.label ?? '';
  const ctaPreviewLabel =
    targetScreen === 'app_update'
      ? 'تحديث تطبيق سنجوب'
      : targetScreen === 'offers'
      ? 'شاشة العروض والخصومات'
      : targetScreen === 'orders'
      ? 'متابعة الطلبات'
      : targetScreen === 'courier-tasks'
      ? 'فتح بوابة المندوب'
      : targetScreen === 'store'
      ? 'فتح المتجر المحدد'
      : 'الصفحة الرئيسية لسنجوب';

  const reachLine = (() => {
    if (audience === 'single') return person ? `سيصل إلى ${person.name} فقط` : 'اختر الشخص أولًا';
    if (!selectedAudienceStats) return 'جارٍ حساب عدد المستلمين...';
    const parts: string[] = [];
    if (sendPush) parts.push(`${selectedAudienceStats.pushDevices} جهاز`);
    if (sendEmail) parts.push(`${selectedAudienceStats.emails} بريد`);
    if (parts.length === 0) return 'اختر قناة إرسال واحدة على الأقل';
    return `سيصل إلى ${parts.join(' و ')} من ${audienceLabel}`;
  })();

  const sendLabel =
    sendPush && sendEmail ? 'إرسال الإشعار والبريد' : sendEmail ? 'إرسال البريد' : 'إرسال الإشعار';

  const previewTime = new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-3 text-slate-900 sm:p-5" dir="rtl">
      {/* Page header: plain title, segmented control, quiet refresh */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h2 className="text-[26px] font-black leading-tight tracking-[-0.01em] text-slate-950">الإشعارات</h2>
          <p className="text-sm leading-relaxed text-slate-500">
            أرسل إشعارًا لهواتف العملاء والمناديب والمتاجر، ومعه بريد إلكتروني عند الحاجة.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div role="tablist" aria-label="أقسام الإشعارات" className="inline-flex rounded-xl bg-slate-200/60 p-1">
            {(
              [
                { id: 'compose', label: 'رسالة جديدة', Icon: Send },
                { id: 'history', label: `السجل (${history.length})`, Icon: History },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[13px] font-bold transition-[background-color,color,box-shadow] duration-150 ${focusRing} ${
                    active
                      ? 'bg-white text-slate-950 shadow-[0_1px_3px_rgba(15,23,42,0.12)]'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon size={15} aria-hidden />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={loadingStats}
            onClick={() => void loadCenterData()}
            aria-label="تحديث الأعداد"
            title="تحديث الأعداد"
            className={`inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900 disabled:opacity-60 ${pressable} ${focusRing}`}
          >
            <RefreshCw size={17} className={loadingStats ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden />
          </button>
        </div>
      </header>

      {/* Channel readiness: one quiet line, details only when something needs fixing */}
      <div className="rounded-2xl bg-white ring-1 ring-slate-200/80">
        <div className="flex flex-col divide-y divide-slate-100 sm:flex-row sm:divide-x sm:divide-y-0 sm:divide-x-reverse">
          <ChannelStatus
            Icon={Smartphone}
            title="إشعارات التطبيق"
            ready={Boolean(stats?.pushProviderConfigured)}
            loading={!stats}
            readyLabel="متصل"
            pendingLabel="يحتاج مفاتيح Firebase"
            detail={stats ? `${stats.audiences.all.pushDevices} جهاز مسجّل، والزوار عبر قناة sangoub_guests` : 'جارٍ الفحص...'}
          />
          <ChannelStatus
            Icon={Mail}
            title="البريد الإلكتروني"
            ready={Boolean(stats?.emailProviderConfigured)}
            loading={!stats}
            readyLabel="متصل"
            pendingLabel="بانتظار المفتاح"
            detail={
              stats?.emailProviderConfigured
                ? `يُرسل من ${stats.resendFromEmail}`
                : 'أضف RESEND_API_KEY في Cloudflare لتفعيله'
            }
            action={
              stats && !stats.emailProviderConfigured ? (
                <button
                  type="button"
                  aria-expanded={showResendGuide}
                  onClick={() => setShowResendGuide((prev) => !prev)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[12px] font-bold text-[#C24400] hover:bg-orange-50 ${focusRing}`}
                >
                  <HelpCircle size={14} aria-hidden />
                  <span>طريقة الربط</span>
                </button>
              ) : null
            }
          />
        </div>

        {showResendGuide && (
          <ol className="space-y-1.5 border-t border-slate-100 px-4 py-3.5 text-[13px] leading-relaxed text-slate-600">
            <li>
              1. من لوحة Resend أضف النطاق <code dir="ltr" className="font-mono font-bold text-slate-800">sangoub.el7lm.com</code> وأنشئ مفتاح API.
            </li>
            <li>
              2. في Cloudflare Workers (<code dir="ltr" className="font-mono">sangoub</code>) أضف السر{' '}
              <code dir="ltr" className="font-mono font-bold text-slate-800">RESEND_API_KEY</code>، واختياريًا{' '}
              <code dir="ltr" className="font-mono font-bold text-slate-800">RESEND_FROM_EMAIL</code>.
            </li>
            <li>3. اضغط زر التحديث أعلى الصفحة، ثم جرّب «إرسال بريد تجريبي لحسابي».</li>
          </ol>
        )}
      </div>

      {activeTab === 'compose' ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Compose */}
          <form onSubmit={handleSend} className="space-y-6 lg:col-span-7">
            {/* Templates */}
            <Section title="ابدأ من قالب" hint="يملأ الحقول ويمكنك تعديلها">
              <div className="flex flex-wrap gap-2 p-3">
                {TEMPLATES.map((tmpl, idx) => {
                  const active = title === tmpl.title;
                  return (
                    <button
                      key={idx}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleApplyTemplate(tmpl)}
                      className={`rounded-full px-3.5 py-2 text-[13px] font-bold ring-1 ${pressable} ${focusRing} ${
                        active
                          ? 'bg-[#FF5900] text-white ring-[#FF5900]'
                          : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-white hover:ring-slate-300'
                      }`}
                    >
                      {tmpl.label}
                    </button>
                  );
                })}
              </div>
            </Section>

            {/* Audience */}
            <Section title="إلى من؟">
              <div role="radiogroup" aria-label="الجمهور" className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
                {AUDIENCE_OPTIONS.map(({ id, label, Icon }) => {
                  const active = audience === id;
                  const bucket = stats?.audiences?.[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setAudience(id)}
                      className={`flex min-h-[84px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center ring-1 ${pressable} ${focusRing} ${
                        active
                          ? 'bg-orange-50 text-slate-950 ring-2 ring-[#FF5900]'
                          : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Icon size={19} className={active ? 'text-[#FF5900]' : 'text-slate-400'} aria-hidden />
                      <span className="text-[13px] font-bold">{label}</span>
                      {bucket && id !== 'single' && (
                        <span className="text-[11px] tabular-nums text-slate-500">
                          {bucket.pushDevices} جهاز
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {audience === 'single' && (
                <NotificationPersonPicker person={person} onChange={(next) => { setPerson(next); setFeedback(null); }} onPickSelf={pickSelf} />
              )}
              {selectedAudienceStats && audience !== 'single' && (
                <p className="border-t border-slate-100 px-4 py-2.5 text-[12px] leading-relaxed text-slate-500">
                  <strong className="tabular-nums text-slate-800">{selectedAudienceStats.users}</strong> حساب،{' '}
                  <strong className="tabular-nums text-slate-800">{selectedAudienceStats.pushDevices}</strong> جهاز مسجّل،{' '}
                  <strong className="tabular-nums text-slate-800">{selectedAudienceStats.emails}</strong> بريد صالح
                  {(audience === 'all' || audience === 'clients') && '، ويصل أيضًا للزوار غير المسجّلين'}
                </p>
              )}
            </Section>

            {/* Message */}
            <Section title="الرسالة">
              <div className="space-y-4 p-4">
                <Field label="العنوان" htmlFor="nc-title" counter={`${title.length} / 120`}>
                  <input
                    id="nc-title"
                    type="text"
                    value={title}
                    maxLength={120}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="مثال: تحديث جديد لتطبيق سنجوب"
                    className={`${fieldClass} h-11 font-bold`}
                    required
                  />
                </Field>

                <Field label="النص" htmlFor="nc-body" counter={`${body.length} / 500`}>
                  <textarea
                    id="nc-body"
                    rows={4}
                    value={body}
                    maxLength={500}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="اكتب ما تريد أن يقرأه المستخدم..."
                    className={`${fieldClass} py-2.5 leading-relaxed`}
                    required
                  />
                </Field>

                <div>
                  <span className="mb-1.5 block text-[13px] font-bold text-slate-700">الصورة (اختياري)</span>
                  <input
                    type="file"
                    ref={bannerFileInputRef}
                    accept="image/*"
                    onChange={handleBannerImageUpload}
                    className="hidden"
                  />
                  <div className="flex items-center gap-3">
                    <div className="relative flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-50 ring-1 ring-slate-200">
                      {imageUrl ? (
                        <img src={imageUrl} alt="صورة الإشعار" className="h-full w-full object-cover" />
                      ) : (
                        <ImageIcon size={20} className="text-slate-300" aria-hidden />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => bannerFileInputRef.current?.click()}
                        disabled={isUploadingBanner}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[13px] font-bold text-white hover:bg-slate-800 disabled:opacity-60 ${pressable} ${focusRing}`}
                      >
                        {isUploadingBanner ? (
                          <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />
                        ) : (
                          <Upload size={14} aria-hidden />
                        )}
                        <span>{isUploadingBanner ? 'جارٍ الرفع...' : imageUrl ? 'تغيير الصورة' : 'رفع صورة'}</span>
                      </button>
                      {imageUrl && (
                        <button
                          type="button"
                          onClick={() => setImageUrl('')}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-bold text-rose-700 hover:bg-rose-50 ${pressable} ${focusRing}`}
                        >
                          <X size={14} aria-hidden />
                          <span>إزالة</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </Section>

            {/* On tap */}
            <Section title="عند الضغط على الإشعار">
              <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
                <Field label="يفتح" htmlFor="nc-target">
                  <select
                    id="nc-target"
                    value={targetScreen}
                    onChange={(e) => setTargetScreen(e.target.value)}
                    className={`${fieldClass} h-11 font-bold`}
                  >
                    <option value="app_update">تحديث التطبيق (يفتح المتجر)</option>
                    <option value="offers">شاشة العروض والخصومات</option>
                    <option value="home">الصفحة الرئيسية</option>
                    <option value="orders">شاشة تتبع الطلبات</option>
                    <option value="courier-tasks">بوابة المندوب (صوت تنبيه الكابتن)</option>
                    <option value="store">متجر محدد</option>
                  </select>
                </Field>

                <Field label="نوع الإشعار" htmlFor="nc-type">
                  <select
                    id="nc-type"
                    value={type}
                    onChange={(e) => setType(e.target.value as NotificationType)}
                    className={`${fieldClass} h-11 font-bold`}
                  >
                    <option value="general">إعلان وتحديث عام</option>
                    <option value="promo">عرض وتخفيض (تسويق)</option>
                    <option value="operational">تنبيه تشغيلي</option>
                    <option value="alert">إشعار عاجل</option>
                  </select>
                </Field>

                {targetScreen === 'store' && (
                  <div className="sm:col-span-2">
                    <Field label="المتجر" htmlFor="nc-store">
                      <select
                        id="nc-store"
                        value={targetId}
                        onChange={(e) => setTargetId(e.target.value)}
                        className={`${fieldClass} h-11 font-bold`}
                      >
                        <option value="">اختر المتجر</option>
                        {stores.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                )}
              </div>
            </Section>

            {/* Channels */}
            <Section title="طريقة الإرسال">
              <div className="divide-y divide-slate-100">
                <ChannelToggle
                  Icon={Smartphone}
                  title="إشعار على الهاتف"
                  description="يظهر فورًا ويُحفظ في صندوق الإشعارات داخل التطبيق"
                  checked={sendPush}
                  onToggle={() => setSendPush((prev) => !prev)}
                />
                <ChannelToggle
                  Icon={Mail}
                  title="بريد إلكتروني"
                  description="رسالة بتصميم سنجوب تصل لبريد المستخدمين"
                  checked={sendEmail}
                  onToggle={() => {
                    const next = !sendEmail;
                    setSendEmail(next);
                    if (next) setPreviewMode('email');
                  }}
                />
              </div>

              {sendEmail && (
                <div className="space-y-4 border-t border-slate-100 bg-slate-50/60 p-4">
                  <Field label="عنوان البريد (اختياري)" htmlFor="nc-subject" hint="إن تركته فارغًا يُستخدم عنوان الإشعار">
                    <input
                      id="nc-subject"
                      type="text"
                      value={emailSubject}
                      maxLength={140}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder={title || 'عنوان البريد'}
                      className={`${fieldClass} h-11`}
                    />
                  </Field>
                  <Field
                    label="عناوين إضافية (اختياري)"
                    htmlFor="nc-extra"
                    hint="مثل مختبرين غير مسجّلين، افصل بينها بفاصلة أو سطر جديد"
                  >
                    <textarea
                      id="nc-extra"
                      rows={2}
                      dir="ltr"
                      value={extraEmails}
                      onChange={(e) => setExtraEmails(e.target.value)}
                      placeholder="tester1@gmail.com, tester2@gmail.com"
                      className={`${fieldClass} py-2.5 font-mono text-[13px]`}
                    />
                  </Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] text-slate-500">
                      المستلمون: <span className="tabular-nums">{selectedAudienceStats?.emails ?? 0}</span> بريد، والعناوين الإضافية
                    </span>
                    <button
                      type="button"
                      disabled={sendingTestEmail}
                      onClick={() => void handleSendTestEmail()}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-60 ${pressable} ${focusRing}`}
                    >
                      {sendingTestEmail ? (
                        <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />
                      ) : (
                        <Mail size={14} aria-hidden />
                      )}
                      <span>{sendingTestEmail ? 'جارٍ الإرسال...' : 'إرسال بريد تجريبي لحسابي'}</span>
                    </button>
                  </div>
                </div>
              )}
            </Section>

            {/* Send bar: floating material so the action stays in reach while scrolling */}
            <div className="sticky bottom-3 z-10 space-y-2">
              {feedback && (
                <div
                  role={feedback.success ? 'status' : 'alert'}
                  className={`flex items-start gap-2.5 rounded-2xl p-3.5 text-[13px] font-bold ring-1 ${
                    feedback.success
                      ? 'bg-emerald-50 text-emerald-900 ring-emerald-200'
                      : 'bg-rose-50 text-rose-900 ring-rose-200'
                  }`}
                >
                  {feedback.success ? (
                    <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden />
                  ) : (
                    <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-600" aria-hidden />
                  )}
                  <span className="flex-1 leading-relaxed">{feedback.message}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    aria-label="إخفاء الرسالة"
                    className={`-m-1 rounded-lg p-1 opacity-60 hover:opacity-100 ${focusRing}`}
                  >
                    <X size={15} aria-hidden />
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-3 rounded-2xl bg-white/80 p-3 shadow-[0_8px_30px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/80 backdrop-blur-xl backdrop-saturate-150 sm:flex-row sm:items-center sm:justify-between supports-[not(backdrop-filter:blur(1px))]:bg-white">
                <p className="px-1 text-[13px] leading-snug text-slate-600" aria-live="polite">
                  {reachLine}
                </p>
                <button
                  type="submit"
                  disabled={sending || (!sendPush && !sendEmail)}
                  className={`inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#FF5900] px-6 text-[15px] font-black text-white shadow-[0_2px_8px_rgba(255,89,0,0.35)] hover:bg-[#E85100] disabled:bg-slate-300 disabled:shadow-none ${pressable} ${focusRing}`}
                >
                  {sending ? (
                    <>
                      <Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden />
                      <span>جارٍ الإرسال...</span>
                    </>
                  ) : (
                    <>
                      <Send size={17} aria-hidden />
                      <span>{sendLabel}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>

          {/* Live preview */}
          <aside className="lg:col-span-5 lg:sticky lg:top-5" aria-label="معاينة">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <h3 className="text-[13px] font-bold text-slate-500">المعاينة</h3>
                <div role="tablist" aria-label="نوع المعاينة" className="inline-flex rounded-lg bg-slate-200/60 p-0.5">
                  {(
                    [
                      { id: 'phone', label: 'الهاتف', Icon: Smartphone },
                      { id: 'email', label: 'البريد', Icon: Mail },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = previewMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setPreviewMode(id)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-bold transition-[background-color,color,box-shadow] duration-150 ${focusRing} ${
                          active ? 'bg-white text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.12)]' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Icon size={13} aria-hidden />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {previewMode === 'phone' ? (
                <div className="mx-auto w-full max-w-[360px] rounded-[2.6rem] bg-slate-900 p-2.5 shadow-[0_20px_50px_rgba(15,23,42,0.25)]">
                  <div className="relative overflow-hidden rounded-[2.1rem] bg-[radial-gradient(120%_80%_at_80%_0%,#2B5566_0%,#15323E_45%,#0B1D25_100%)] px-3 pb-10 pt-4">
                    <div className="mx-auto mb-6 h-6 w-24 rounded-full bg-black" aria-hidden />
                    <div className="mb-8 text-center text-white">
                      <div className="text-[56px] font-light leading-none tabular-nums tracking-[-0.03em]">{previewTime}</div>
                      <div className="mt-1 text-[13px] text-white/70">شاشة القفل</div>
                    </div>

                    <div className="rounded-[1.3rem] bg-white/75 p-3 text-slate-900 shadow-[0_4px_16px_rgba(0,0,0,0.18)] backdrop-blur-2xl backdrop-saturate-150">
                      <div className="flex items-start gap-2.5">
                        <img
                          src="/brand/sangoub-logo-64x64.png"
                          alt=""
                          className="h-9 w-9 shrink-0 rounded-[0.6rem] bg-white object-contain"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-[14px] font-bold leading-tight">
                              {title || 'عنوان الإشعار'}
                            </span>
                            <span className="shrink-0 text-[11px] text-slate-500">الآن</span>
                          </div>
                          <p className="mt-0.5 line-clamp-4 whitespace-pre-line text-[13px] leading-snug text-slate-700">
                            {body || 'نص الإشعار كما سيظهر للمستخدم.'}
                          </p>
                        </div>
                      </div>
                      {imageUrl && (
                        <div className="mt-2.5 overflow-hidden rounded-xl">
                          <img src={imageUrl} alt="" className="max-h-40 w-full object-cover" />
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-white/75">
                      {targetScreen === 'app_update' ? <Download size={13} aria-hidden /> : <ExternalLink size={13} aria-hidden />}
                      <span>عند الضغط: {ctaPreviewLabel}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl bg-white shadow-[0_12px_40px_rgba(15,23,42,0.12)] ring-1 ring-slate-200">
                  <div className="space-y-1 border-b border-slate-100 bg-slate-50 px-4 py-3 text-[12px] text-slate-500">
                    <div className="flex gap-2">
                      <span className="w-10 shrink-0">من</span>
                      <span className="truncate font-bold text-slate-800" dir="ltr">
                        {stats?.resendFromEmail || 'notifications@sangoub.el7lm.com'}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <span className="w-10 shrink-0">الموضوع</span>
                      <span className="truncate font-bold text-slate-800">{emailSubject.trim() || title || 'بدون عنوان'}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 bg-[#15323E] px-4 py-3 text-white">
                    <img src="/brand/sangoub-mark-white-64.png" alt="" className="h-7 w-7 object-contain" />
                    <span className="text-[13px] font-bold">سنجوب</span>
                  </div>
                  {imageUrl && <img src={imageUrl} alt="" className="max-h-40 w-full object-cover" />}
                  <div className="space-y-3 p-5">
                    <h4 className="text-[17px] font-black leading-snug tracking-[-0.01em] text-slate-950">
                      {title || 'عنوان الرسالة'}
                    </h4>
                    <p className="whitespace-pre-line text-[14px] leading-relaxed text-slate-700">{body}</p>
                    <span className="inline-flex items-center rounded-xl bg-[#FF5900] px-4 py-2.5 text-[13px] font-black text-white">
                      {ctaPreviewLabel}
                    </span>
                  </div>
                  <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-[11px] text-slate-500">
                    سنجوب لتكنولوجيا التوصيل. متاح على Google Play وApp Store
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      ) : (
        /* History */
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <h3 className="text-[13px] font-bold text-slate-500">
              {filteredHistory.length} من {history.length} رسالة
            </h3>
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="تصفية حسب الجمهور"
                value={filterAudience}
                onChange={(e) => setFilterAudience(e.target.value)}
                className={`${fieldClass.replace('w-full ', '')} h-10 w-auto font-bold`}
              >
                <option value="all">كل الجماهير</option>
                <option value="clients">العملاء</option>
                <option value="couriers">المناديب</option>
                <option value="stores">المتاجر</option>
                <option value="single">شخص محدد</option>
              </select>
              <select
                aria-label="تصفية حسب النوع"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className={`${fieldClass.replace('w-full ', '')} h-10 w-auto font-bold`}
              >
                <option value="all">كل الأنواع</option>
                <option value="general">إعلان وتحديث عام</option>
                <option value="promo">عروض وترويج</option>
                <option value="operational">تنبيه تشغيلي</option>
                <option value="alert">إشعار عاجل</option>
              </select>
            </div>
          </div>

          <div className="rounded-2xl bg-white ring-1 ring-slate-200/80">
            {filteredHistory.length === 0 ? (
              <div className="space-y-3 px-6 py-14 text-center">
                <Bell size={28} className="mx-auto text-slate-300" aria-hidden />
                <p className="text-sm font-bold text-slate-700">
                  {history.length === 0 ? 'لم تُرسل أي رسالة بعد' : 'لا توجد رسائل بهذه التصفية'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (history.length === 0) {
                      setActiveTab('compose');
                    } else {
                      setFilterAudience('all');
                      setFilterType('all');
                    }
                  }}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-bold text-[#C24400] hover:bg-orange-50 ${pressable} ${focusRing}`}
                >
                  {history.length === 0 ? 'اكتب أول رسالة' : 'إظهار الكل'}
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {filteredHistory.map((item) => {
                  const emailSent = item.emailSentCount || 0;
                  const emailAttempted = item.emailRecipientCount || 0;
                  const meta = TYPE_META[item.type] ?? TYPE_META.general;
                  const showEmail =
                    item.channels?.includes('email') || emailAttempted > 0 || item.emailDeliveryStatus === 'unconfigured';
                  return (
                    <li key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
                          <span className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                            <span className={`h-2 w-2 rounded-full ${meta.dot}`} aria-hidden />
                            {meta.label}
                          </span>
                          <span>إلى {AUDIENCE_OPTIONS.find((a) => a.id === item.audience)?.label || item.audience}</span>
                          <span className="tabular-nums">{formatTimestamp(item.createdAt)}</span>
                        </div>
                        <h4 className="text-[15px] font-black leading-snug text-slate-950">{item.title}</h4>
                        <p className="line-clamp-2 whitespace-pre-line text-[13px] leading-relaxed text-slate-600">
                          {item.body}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[12px] text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <Smartphone size={13} className="text-slate-400" aria-hidden />
                            <span>
                              وصل إلى <strong className="tabular-nums text-slate-900">{item.successCount || 0}</strong> هاتف من{' '}
                              <span className="tabular-nums">{item.recipientCount || 0}</span>
                            </span>
                          </span>
                          {showEmail && (
                            <span className="inline-flex items-center gap-1">
                              <Mail size={13} className="text-slate-400" aria-hidden />
                              <span>
                                البريد <strong className="tabular-nums text-slate-900">{emailSent}</strong> من{' '}
                                <span className="tabular-nums">{emailAttempted}</span>
                                {item.emailDeliveryStatus === 'unconfigured' ? ' (غير مفعّل)' : ''}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setTitle(item.title);
                          setBody(item.body);
                          setAudience(item.audience || 'all');
                          setPerson(null);
                          setType(item.type || 'general');
                          if (item.targetScreen) setTargetScreen(item.targetScreen);
                          setActiveTab('compose');
                        }}
                        className={`inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-lg px-3 text-[13px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 ${pressable} ${focusRing}`}
                      >
                        <RotateCcw size={14} aria-hidden />
                        <span>إعادة استخدام</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

const TYPE_META: Record<NotificationType, { label: string; dot: string }> = {
  general: { label: 'عام', dot: 'bg-slate-400' },
  promo: { label: 'عروض', dot: 'bg-amber-500' },
  operational: { label: 'تشغيلي', dot: 'bg-sky-500' },
  alert: { label: 'عاجل', dot: 'bg-rose-500' },
};

// Press feedback lands on pointer-down and is skipped under reduced motion.
const pressable =
  'transition-transform duration-100 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100';
const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5900]/60 focus-visible:ring-offset-2';
const fieldClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-[border-color,box-shadow] duration-150 focus:border-[#FF5900] focus:outline-none focus:ring-4 focus:ring-[#FF5900]/10';

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h3 className="text-[13px] font-bold text-slate-500">{title}</h3>
        {hint && <span className="text-[12px] text-slate-400">{hint}</span>}
      </div>
      <div className="rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ring-1 ring-slate-200/80">{children}</div>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  counter,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  counter?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-[13px] font-bold text-slate-700">
          {label}
        </label>
        {counter && <span className="text-[12px] tabular-nums text-slate-400">{counter}</span>}
      </div>
      {children}
      {hint && <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">{hint}</p>}
    </div>
  );
}

function ChannelStatus({
  Icon,
  title,
  ready,
  loading,
  readyLabel,
  pendingLabel,
  detail,
  action,
}: {
  Icon: LucideIcon;
  title: string;
  ready: boolean;
  loading: boolean;
  readyLabel: string;
  pendingLabel: string;
  detail: string;
  action?: ReactNode;
}) {
  const dot = loading ? 'bg-slate-300' : ready ? 'bg-emerald-500' : 'bg-amber-500';
  const label = loading ? 'جارٍ الفحص' : ready ? readyLabel : pendingLabel;
  return (
    <div className="flex flex-1 items-center gap-3 px-4 py-3">
      <Icon size={18} className="shrink-0 text-slate-400" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
          <span className="font-bold text-slate-900">{title}</span>
          <span className={`inline-flex items-center gap-1.5 font-bold ${ready ? 'text-emerald-700' : loading ? 'text-slate-500' : 'text-amber-700'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />
            {label}
          </span>
        </div>
        <p className="mt-0.5 truncate text-[12px] text-slate-500">{detail}</p>
      </div>
      {action}
    </div>
  );
}

function ChannelToggle({
  Icon,
  title,
  description,
  checked,
  onToggle,
}: {
  Icon: LucideIcon;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`flex w-full items-center gap-3 px-4 py-3.5 text-right first:rounded-t-2xl last:rounded-b-2xl hover:bg-slate-50/70 ${focusRing}`}
    >
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-150 ${
          checked ? 'bg-[#FF5900] text-white' : 'bg-slate-100 text-slate-400'
        }`}
      >
        <Icon size={18} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-bold text-slate-900">{title}</span>
        <span className="block text-[12px] leading-snug text-slate-500">{description}</span>
      </span>
      <span
        aria-hidden
        className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-[#FF5900]' : 'bg-slate-200'}`}
      >
        <span
          className={`absolute top-[2px] h-[26px] w-[26px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.18)] transition-[inset-inline-start] duration-200 ease-out motion-reduce:transition-none ${
            checked ? 'start-[22px]' : 'start-[2px]'
          }`}
        />
      </span>
    </button>
  );
}
