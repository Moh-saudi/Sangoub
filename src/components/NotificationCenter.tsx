import { useState, useEffect, useRef, useCallback } from 'react';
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
  Check,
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
  Sparkles,
  Store as StoreIcon,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';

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
    targetScreen: 'orders',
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
  { id: 'single', label: 'حسابي للاختبار', Icon: Smartphone },
];

export function NotificationCenter({ stores = [] }: NotificationCenterProps) {
  const [activeTab, setActiveTab] = useState<'compose' | 'history'>('compose');
  const [previewMode, setPreviewMode] = useState<'phone' | 'email'>('phone');

  // Form State
  const [title, setTitle] = useState('تحديث جديد لتطبيق سنجوب');
  const [body, setBody] = useState(UPDATE_BODY);
  const [audience, setAudience] = useState<AudienceKey>('all');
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

    setSending(true);
    setFeedback(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('يرجى تسجيل الدخول بحساب الإدارة.');

      const token = session.access_token;
      const targetUid = audience === 'single' ? session.user.id : undefined;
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
  const ctaPreviewLabel =
    targetScreen === 'app_update'
      ? 'تحديث تطبيق سنجوب'
      : targetScreen === 'offers'
      ? 'شاشة العروض والخصومات'
      : targetScreen === 'orders'
      ? 'متابعة الطلبات'
      : targetScreen === 'store'
      ? 'فتح المتجر المحدد'
      : 'الصفحة الرئيسية لسنجوب';

  return (
    <div className="max-w-7xl mx-auto p-3 sm:p-5 space-y-5 text-slate-900" dir="rtl">
      {/* Header Bar */}
      <div className="rounded-2xl bg-gradient-to-br from-[#15323E] to-slate-900 p-4 sm:p-6 text-white shadow-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FF5900] text-white flex items-center justify-center shrink-0">
            <Bell size={22} />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black">مركز الإشعارات الموحد (Push + Resend)</h2>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
              بث إشعارات التطبيق الفورية للعملاء والمناديب والمتاجر والزوار، مع إمكانية الإرسال المتزامن عبر البريد الإلكتروني Resend.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 bg-white/10 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('compose')}
              className={`h-9 px-4 rounded-lg text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'compose' ? 'bg-[#FF5900] text-white' : 'text-slate-200 hover:text-white'
              }`}
            >
              <Send size={14} />
              <span>إرسال إشعار وحملة بريد</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`h-9 px-4 rounded-lg text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'history' ? 'bg-[#FF5900] text-white' : 'text-slate-200 hover:text-white'
              }`}
            >
              <History size={14} />
              <span>سجل الحملات ({history.length})</span>
            </button>
          </div>

          <button
            type="button"
            disabled={loadingStats}
            onClick={() => void loadCenterData()}
            className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} className={loadingStats ? 'animate-spin' : ''} />
            <span>تحديث الأعداد</span>
          </button>
        </div>
      </div>

      {/* Live Channel Readiness Bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                stats?.pushProviderConfigured
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              <Smartphone size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black text-slate-900">
                قناة التطبيق (FCM Push + سجل التطبيق)
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {stats
                  ? `الأجهزة المسجلة: ${stats.audiences.all.pushDevices} جهاز · يشمل فئة الزوار sangoub_guests`
                  : 'جارٍ فحص جاهزية الأجهزة...'}
              </div>
            </div>
          </div>
          <span
            className={`text-[11px] font-black px-2.5 py-1 rounded-full border shrink-0 ${
              stats?.pushProviderConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {stats?.pushProviderConfigured ? 'FCM متصل' : 'يحتاج مفاتيح Firebase'}
          </span>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  stats?.emailProviderConfigured
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-orange-50 text-orange-700'
                }`}
              >
                <Mail size={18} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900">
                  قناة البريد الإلكتروني (Resend)
                </div>
                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                  {stats?.emailProviderConfigured
                    ? `مربوط · الإرسال من: ${stats.resendFromEmail}`
                    : 'جاهز برمجياً — أضف RESEND_API_KEY في Cloudflare Workers لتفعيل البث'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!stats?.emailProviderConfigured && (
                <button
                  type="button"
                  onClick={() => setShowResendGuide((prev) => !prev)}
                  className="h-7 px-2.5 rounded-lg border border-orange-200 bg-orange-50 text-orange-800 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                >
                  <HelpCircle size={12} />
                  <span>طريقة الربط</span>
                </button>
              )}
              <span
                className={`text-[11px] font-black px-2.5 py-1 rounded-full border ${
                  stats?.emailProviderConfigured
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-orange-50 text-orange-800 border-orange-200'
                }`}
              >
                {stats?.emailProviderConfigured ? 'Resend جاهز' : 'بانتظار المفتاح'}
              </span>
            </div>
          </div>

          {showResendGuide && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-700 space-y-1">
              <div className="font-black text-slate-900">خطوات ربط Resend (دقيقة واحدة):</div>
              <div>1. من لوحة Resend أضف النطاق <code dir="ltr" className="font-mono font-bold">sangoub.el7lm.com</code> أو النطاق الموثّق لديك وأنشئ مفتاح API Key.</div>
              <div>2. في Cloudflare Workers (<code dir="ltr" className="font-mono">sangoub</code>) أضف السر <code dir="ltr" className="font-mono font-bold">RESEND_API_KEY</code> واختيارياً <code dir="ltr" className="font-mono font-bold">RESEND_FROM_EMAIL</code> (مثل <code dir="ltr" className="font-mono">Sangoub &lt;notifications@sangoub.el7lm.com&gt;</code>).</div>
              <div>3. اضغط «تحديث الأعداد» ثم جرّب زر «إرسال بريد تجريبي لحسابي».</div>
            </div>
          )}
        </div>
      </div>

      {activeTab === 'compose' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Compose Form */}
          <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-5">
            {/* Quick Templates */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-black text-slate-700">
                <Sparkles size={15} className="text-[#FF5900]" />
                <span>قوالب جاهزة سريعة:</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map((tmpl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleApplyTemplate(tmpl)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                      title === tmpl.title
                        ? 'border-[#FF5900] bg-orange-50 text-orange-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-orange-300'
                    }`}
                  >
                    {tmpl.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSend} className="space-y-4">
              {/* Audience Selector with Live Counts */}
              <div className="space-y-2">
                <label className="block text-xs font-black text-slate-800">الجمهور المستهدف:</label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {AUDIENCE_OPTIONS.map(({ id, label, Icon }) => {
                    const active = audience === id;
                    const bucket = stats?.audiences?.[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setAudience(id)}
                        className={`rounded-xl border p-2.5 flex flex-col items-center justify-center gap-1 text-center transition-colors cursor-pointer ${
                          active
                            ? 'border-[#FF5900] bg-orange-50/70 text-orange-900 shadow-2xs'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                        }`}
                      >
                        <Icon size={17} className={active ? 'text-[#FF5900]' : 'text-slate-500'} />
                        <span className="text-xs font-black">{label}</span>
                        {bucket && (
                          <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                            {bucket.pushDevices} جهاز · {bucket.emails} بريد
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {selectedAudienceStats && (
                  <p className="text-[11px] text-slate-500">
                    النطاق المختار يحتوي على{' '}
                    <strong className="text-slate-800 tabular-nums">{selectedAudienceStats.users}</strong> حساب
                    {' · '}
                    <strong className="text-slate-800 tabular-nums">{selectedAudienceStats.pushDevices}</strong> جهاز Push مسجل
                    {' · '}
                    <strong className="text-slate-800 tabular-nums">{selectedAudienceStats.emails}</strong> بريد إلكتروني صالح
                    {(audience === 'all' || audience === 'clients') && ' (يشمل أيضاً الأجهزة غير المسجّلة عبر قناة الزوار sangoub_guests)'}
                  </p>
                )}
              </div>

              {/* Delivery Channels Selection */}
              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                <label className="block text-xs font-black text-slate-800">قنوات الإرسال:</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSendPush((prev) => !prev)}
                    className={`min-h-12 px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-right cursor-pointer transition-colors ${
                      sendPush
                        ? 'border-[#15323E] bg-[#15323E]/5 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Smartphone size={16} className={sendPush ? 'text-[#15323E]' : 'text-slate-400'} />
                      <div>
                        <div className="text-xs font-black">إشعار التطبيق (Push + السجل)</div>
                        <div className="text-[10px] text-slate-500">إشعار فوري + صندوق الإشعارات داخل التطبيق</div>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                        sendPush ? 'bg-[#15323E] text-white' : 'border border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check size={13} />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !sendEmail;
                      setSendEmail(next);
                      if (next) setPreviewMode('email');
                    }}
                    className={`min-h-12 px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-right cursor-pointer transition-colors ${
                      sendEmail
                        ? 'border-orange-500 bg-orange-50 text-orange-950'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Mail size={16} className={sendEmail ? 'text-[#FF5900]' : 'text-slate-400'} />
                      <div>
                        <div className="text-xs font-black">البريد الإلكتروني (Resend)</div>
                        <div className="text-[10px] text-slate-500">رسالة HTML رسمية لبريد المستخدمين والمختبرين</div>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                        sendEmail ? 'bg-[#FF5900] text-white' : 'border border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check size={13} />
                    </span>
                  </button>
                </div>

                {sendEmail && (
                  <div className="pt-2.5 mt-2 border-t border-slate-200 space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        عنوان رسالة البريد (Subject - اختياري، يستخدم عنوان الإشعار افتراضياً):
                      </label>
                      <input
                        type="text"
                        value={emailSubject}
                        maxLength={140}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        placeholder={title || 'عنوان البريد الإلكتروني...'}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        إيميلات إضافية (اختياري — مثلاً إيميلات مختبرين غير مسجلين بعد، مفصولة بفاصلة أو سطر جديد):
                      </label>
                      <textarea
                        rows={2}
                        dir="ltr"
                        value={extraEmails}
                        onChange={(e) => setExtraEmails(e.target.value)}
                        placeholder="tester1@gmail.com, tester2@gmail.com"
                        className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-mono"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        المستلمون الصالحون: {selectedAudienceStats?.emails ?? 0} + إضافي
                      </span>
                      <button
                        type="button"
                        disabled={sendingTestEmail}
                        onClick={() => void handleSendTestEmail()}
                        className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Mail size={13} />
                        <span>{sendingTestEmail ? 'جارٍ الإرسال التجريبي...' : 'إرسال بريد تجريبي لحسابي'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Notification Type & Deep Link */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-800 mb-1">نوع الإشعار:</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as NotificationType)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                  >
                    <option value="general">إعلان وتحديث عام</option>
                    <option value="promo">عرض وتخفيض (تسويق)</option>
                    <option value="operational">تنبيه تشغيلي</option>
                    <option value="alert">إشعار عاجل</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-black text-slate-800 mb-1">
                    الإجراء عند النقر (Deep link / زر البريد):
                  </label>
                  <select
                    value={targetScreen}
                    onChange={(e) => setTargetScreen(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                  >
                    <option value="app_update">تحديث التطبيق (يفتح المتجر)</option>
                    <option value="offers">شاشة العروض والخصومات</option>
                    <option value="home">الصفحة الرئيسية</option>
                    <option value="orders">شاشة تتبع الطلبات</option>
                    <option value="store">متجر محدد</option>
                  </select>
                </div>
              </div>

              {targetScreen === 'store' && (
                <div>
                  <label className="block text-xs font-black text-slate-800 mb-1">اختر المتجر المستهدف:</label>
                  <select
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                  >
                    <option value="">-- اختر المتجر --</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Title Input */}
              <div>
                <div className="flex justify-between mb-1">
                  <label className="text-xs font-black text-slate-800">عنوان الإشعار:</label>
                  <span className="text-[11px] text-slate-400 tabular-nums">{title.length} / 120 حرف</span>
                </div>
                <input
                  type="text"
                  value={title}
                  maxLength={120}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: تحديث جديد لتطبيق سنجوب 1.0.9"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                  required
                />
              </div>

              {/* Body Input */}
              <div>
                <div className="flex justify-between mb-1">
                  <label className="text-xs font-black text-slate-800">نص وتفاصيل الإشعار:</label>
                  <span className="text-[11px] text-slate-400 tabular-nums">{body.length} / 500 حرف</span>
                </div>
                <textarea
                  rows={3}
                  value={body}
                  maxLength={500}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="اكتب رسالة الإشعار بالتفصيل..."
                  className="w-full rounded-xl border border-slate-200 p-3 text-xs leading-relaxed"
                  required
                />
              </div>

              {/* Banner Image Upload */}
              <div>
                <label className="block text-xs font-black text-slate-800 mb-1">صورة الإشعار أو البانر (اختياري):</label>
                <input
                  type="file"
                  ref={bannerFileInputRef}
                  accept="image/*"
                  onChange={handleBannerImageUpload}
                  className="hidden"
                />
                <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 relative">
                    {imageUrl ? (
                      <>
                        <img src={imageUrl} alt="preview" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setImageUrl('')}
                          className="absolute top-0.5 right-0.5 bg-black/70 text-white rounded-full w-4 h-4 flex items-center justify-center cursor-pointer"
                          title="حذف الصورة"
                        >
                          <X size={10} />
                        </button>
                      </>
                    ) : (
                      <ImageIcon size={20} className="text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-800 mb-1">
                      {imageUrl ? 'تم تعيين صورة للإشعار والرسالة البريدية' : 'لا توجد صورة مرفقة'}
                    </p>
                    <button
                      type="button"
                      onClick={() => bannerFileInputRef.current?.click()}
                      disabled={isUploadingBanner}
                      className="h-8 px-3 rounded-lg bg-[#FF5900] text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {isUploadingBanner ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                      <span>{isUploadingBanner ? 'جارٍ الرفع...' : imageUrl ? 'تغيير الصورة' : 'رفع صورة من جهازك'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {feedback && (
                <div
                  className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs font-bold ${
                    feedback.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {feedback.success ? (
                    <CheckCircle2 size={17} className="shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertCircle size={17} className="shrink-0 mt-0.5 text-rose-600" />
                  )}
                  <span className="leading-relaxed">{feedback.message}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={sending}
                className="w-full h-12 rounded-xl bg-gradient-to-l from-[#FF5900] to-orange-600 hover:from-[#E04E00] hover:to-orange-700 disabled:opacity-60 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                {sending ? (
                  <>
                    <Zap size={17} className="animate-spin" />
                    <span>جارٍ البث...</span>
                  </>
                ) : (
                  <>
                    <Send size={17} />
                    <span>
                      {sendPush && sendEmail
                        ? 'بث الإشعار وإرسال البريد الإلكتروني الآن'
                        : sendEmail
                        ? 'إرسال عبر البريد الإلكتروني (Resend) الآن'
                        : 'بث إشعار التطبيق الآن'}
                    </span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Live Preview Panel (Phone + Resend Email Toggle) */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-gradient-to-br from-slate-900 to-[#15323E] p-5 text-white border border-slate-700 shadow-xl sticky top-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 bg-white/10 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('phone')}
                    className={`h-8 px-3 rounded-lg text-xs font-black inline-flex items-center gap-1.5 cursor-pointer ${
                      previewMode === 'phone' ? 'bg-[#FF5900] text-white' : 'text-slate-300'
                    }`}
                  >
                    <Smartphone size={14} />
                    <span>إشعار الهاتف</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('email')}
                    className={`h-8 px-3 rounded-lg text-xs font-black inline-flex items-center gap-1.5 cursor-pointer ${
                      previewMode === 'email' ? 'bg-[#FF5900] text-white' : 'text-slate-300'
                    }`}
                  >
                    <Mail size={14} />
                    <span>معاينة الإيميل</span>
                  </button>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-orange-500/20 text-orange-300 text-[11px] font-bold">
                  {previewMode === 'phone' ? 'Android & iOS' : 'Resend HTML'}
                </span>
              </div>

              {previewMode === 'phone' ? (
                <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-[#FF5900] flex items-center justify-center font-black text-xs text-white">
                        S
                      </div>
                      <span className="text-xs font-black text-slate-100">سنجوب</span>
                      <span className="text-[11px] text-slate-400">· الآن</span>
                    </div>
                    <Bell size={14} className="text-[#FF5900]" />
                  </div>
                  <h4 className="text-sm font-black text-white leading-snug">
                    {title || 'عنوان الإشعار يظهر هنا...'}
                  </h4>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {body || 'تفاصيل الإشعار تظهر هنا كما ستصل لهواتف المستخدمين...'}
                  </p>
                  {imageUrl && (
                    <div className="rounded-xl overflow-hidden max-h-36">
                      <img src={imageUrl} alt="Banner" className="w-full h-full object-cover" />
                    </div>
                  )}
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-orange-300 font-bold">
                    <span>اضغط للفتح: {ctaPreviewLabel}</span>
                    {targetScreen === 'app_update' ? <Download size={12} /> : <ExternalLink size={12} />}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-white text-slate-900 overflow-hidden shadow-lg border border-slate-200">
                  <div className="bg-[#15323E] px-4 py-3 border-b-4 border-[#FF5900] flex items-center justify-between gap-2 text-white">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-[#FF5900] flex items-center justify-center font-black text-sm">
                        S
                      </div>
                      <div>
                        <div className="text-xs font-black">سنجوب لتكنولوجيا التوصيل</div>
                        <div className="text-[10px] text-slate-300 truncate max-w-44" dir="ltr">
                          {stats?.resendFromEmail || 'notifications@sangoub.el7lm.com'}
                        </div>
                      </div>
                    </div>
                  </div>
                  {imageUrl && (
                    <img src={imageUrl} alt="Email Banner" className="w-full max-h-32 object-cover" />
                  )}
                  <div className="p-4 space-y-3">
                    <div className="text-[11px] text-slate-500">
                      الموضوع: <strong className="text-slate-800">{emailSubject.trim() || title || '—'}</strong>
                    </div>
                    <h4 className="text-sm font-black text-slate-950 leading-snug">{title || 'عنوان الرسالة'}</h4>
                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">{body}</p>
                    <div className="pt-1">
                      <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF5900] text-white text-xs font-black">
                        {ctaPreviewLabel}
                      </span>
                    </div>
                  </div>
                  <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-[10px] text-slate-500">
                    © سنجوب لتكنولوجيا التوصيل · متاح على Google Play وApp Store
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-black/25 p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">الجمهور الموجه له:</span>
                  <strong className="text-orange-300">
                    {AUDIENCE_OPTIONS.find((item) => item.id === audience)?.label}
                  </strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">القنوات المفعلة:</span>
                  <span className="text-sky-300 font-bold">
                    {[sendPush && 'Push + السجل', sendEmail && 'بريد Resend'].filter(Boolean).join(' + ') || 'غير محدد'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* History Tab */
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-black text-slate-900">سجل الحملات المرسلة مؤخراً</h3>
            <div className="flex flex-wrap gap-2">
              <select
                value={filterAudience}
                onChange={(e) => setFilterAudience(e.target.value)}
                className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
              >
                <option value="all">كافة الجماهير</option>
                <option value="clients">العملاء</option>
                <option value="couriers">المناديب</option>
                <option value="stores">المتاجر</option>
              </select>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
              >
                <option value="all">كافة الأنواع</option>
                <option value="general">إعلان وتحديث عام</option>
                <option value="promo">عروض وترويج</option>
                <option value="operational">تنبيه تشغيلي</option>
                <option value="alert">إشعار عاجل</option>
              </select>
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="text-center py-10 text-slate-400 space-y-2">
              <Bell size={34} className="mx-auto opacity-30" />
              <p className="text-xs font-bold">لا توجد إشعارات سابقة مسجلة بهذه المعايير.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredHistory.map((item) => {
                const emailSent = item.emailSentCount || 0;
                const emailAttempted = item.emailRecipientCount || 0;
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded-full font-black ${
                            item.type === 'promo'
                              ? 'bg-amber-100 text-amber-800'
                              : item.type === 'operational'
                              ? 'bg-sky-100 text-sky-800'
                              : item.type === 'alert'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          {item.type === 'promo'
                            ? 'عروض وترويج'
                            : item.type === 'operational'
                            ? 'تشغيلي'
                            : item.type === 'alert'
                            ? 'عاجل'
                            : 'عام'}
                        </span>
                        <span className="text-slate-600 font-bold">
                          موجه إلى:{' '}
                          {AUDIENCE_OPTIONS.find((a) => a.id === item.audience)?.label || item.audience}
                        </span>
                        <span className="text-slate-400">· {formatTimestamp(item.createdAt)}</span>
                      </div>

                      <h4 className="text-xs sm:text-sm font-black text-slate-900">{item.title}</h4>
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{item.body}</p>

                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-bold">
                        <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700">
                          وصل إلى {item.successCount || 0} هاتف · المستلمون: {item.recipientCount || 0}
                        </span>
                        {(item.channels?.includes('email') || emailAttempted > 0 || item.emailDeliveryStatus === 'unconfigured') && (
                          <span className="px-2 py-0.5 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 inline-flex items-center gap-1">
                            <Mail size={11} />
                            <span>
                              البريد: {emailSent} / {emailAttempted}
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
                        setType(item.type || 'general');
                        if (item.targetScreen) setTargetScreen(item.targetScreen);
                        setActiveTab('compose');
                      }}
                      className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>إعادة استخدام</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
