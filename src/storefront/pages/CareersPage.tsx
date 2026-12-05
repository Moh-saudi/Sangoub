import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bike,
  Calculator,
  Car,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Handshake,
  MapPin,
  PackageCheck,
  Paperclip,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { apiUrl } from '../../lib/apiUrl';
import { supabase } from '../../lib/supabase';

interface CareersPageProps {
  onBackToHome: () => void;
}

interface JobRoleOption {
  id: string;
  title: string;
  department: string;
  desc: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  isCourier?: boolean;
}

const JOB_ROLES: JobRoleOption[] = [
  {
    id: 'courier',
    title: 'مندوب توصيل',
    department: 'التشغيل والتوصيل',
    desc: 'توصيل الطلبات بالموتوسيكل أو السيارة أو العجلة.',
    icon: Bike,
    isCourier: true,
  },
  {
    id: 'accountant',
    title: 'محاسب',
    department: 'المالية والحسابات',
    desc: 'مراجعة التسويات اليومية وإقفال الحسابات.',
    icon: Calculator,
  },
  {
    id: 'sales',
    title: 'مبيعات',
    department: 'المبيعات والنمو',
    desc: 'التوسع في قاعدة العملاء والتعاقدات الجديدة.',
    icon: TrendingUp,
  },
  {
    id: 'merchant_relations',
    title: 'علاقات تجار',
    department: 'الشراكات والتجار',
    desc: 'ضم المتاجر والمطاعم ومتابعة جودة التشغيل.',
    icon: Handshake,
  },
  {
    id: 'courier_supervisor',
    title: 'مشرف مناديب',
    department: 'إدارة الأسطول',
    desc: 'متابعة التزام المناديب وتوزيع الورديات.',
    icon: UserCheck,
  },
  {
    id: 'area_supervisor',
    title: 'مشرف منطقة',
    department: 'إدارة المناطق',
    desc: 'الإشراف الميداني الكامل على تشغيل المنطقة.',
    icon: MapPin,
  },
  {
    id: 'product_prep',
    title: 'تحضير منتجات',
    department: 'التجهيز والمخازن',
    desc: 'تجهيز وتغليف الطلبات ومراجعة الأصناف.',
    icon: PackageCheck,
  },
];

const SERVICE_AREAS: string[] = [
  'زهرة العاصمة',
  'بدر',
  'حدائق العاصمة',
  'كمبوند نور',
  'كمبوند مدينة مصر',
  'العاصمة الإدارية - R3',
  'العاصمة الإدارية - R5',
  'الأحياء السكنية',
  'الحي الحكومي',
];

const EXPERIENCE_OPTIONS: string[] = [
  'بدون خبرة / مبتدئ',
  'أقل من سنة',
  '1 - 3 سنوات',
  '3 - 5 سنوات',
  'أكثر من 5 سنوات',
];

const WHATSAPP_NUMBER = '201017799580';

function WhatsAppBrandIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="16" cy="16" r="15" fill="#25D366" />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M16 7.5c-4.69 0-8.5 3.74-8.5 8.35 0 1.68.51 3.25 1.38 4.56L7.9 24.1l3.82-.98a8.58 8.58 0 0 0 4.28 1.13c4.69 0 8.5-3.74 8.5-8.35S20.69 7.5 16 7.5Zm0 15.13c-1.35 0-2.61-.39-3.68-1.06l-.26-.16-2.27.58.6-2.19-.17-.27a6.68 6.68 0 0 1-1.06-3.68c0-3.71 3.07-6.73 6.84-6.73s6.84 3.02 6.84 6.73-3.07 6.78-6.84 6.78Z"
        fill="#FFFFFF"
      />
      <path
        d="M19.72 17.56c-.2-.1-1.18-.58-1.36-.65-.18-.07-.32-.1-.45.1-.14.2-.52.65-.64.78-.12.14-.23.15-.43.05-.2-.1-.84-.31-1.6-1-.59-.53-1-1.18-1.11-1.38-.12-.2-.01-.3.09-.4.09-.09.2-.23.3-.35.1-.12.14-.2.2-.34.07-.14.03-.25-.02-.35-.05-.1-.45-1.09-.62-1.49-.16-.39-.33-.34-.45-.34h-.39c-.14 0-.35.05-.54.25-.18.2-.7.69-.7 1.67s.72 1.94.82 2.07c.1.14 1.41 2.15 3.42 3.02.48.21.85.33 1.14.42.48.15.92.13 1.26.08.39-.06 1.18-.48 1.35-.95.17-.47.17-.87.12-.95-.05-.08-.19-.13-.39-.23Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function generateJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `job-${crypto.randomUUID()}`;
  }
  return `job-${Date.now()}`;
}

export const CareersPage: React.FC<CareersPageProps> = ({ onBackToHome }) => {
  const formRef = useRef<HTMLFormElement>(null);

  const [selectedRoleId, setSelectedRoleId] = useState<string>('courier');
  const [preferredAreas, setPreferredAreas] = useState<string[]>([SERVICE_AREAS[0]]);
  const [vehicleType, setVehicleType] = useState<'motorcycle' | 'car' | 'bicycle'>('motorcycle');
  const [hasThermalBox, setHasThermalBox] = useState<boolean>(true);

  const [applicantName, setApplicantName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [experienceYears, setExperienceYears] = useState(EXPERIENCE_OPTIONS[1]);
  const [residenceArea, setResidenceArea] = useState('');
  const [summary, setSummary] = useState('');

  const [cvFileName, setCvFileName] = useState('');
  const [cvUrl, setCvUrl] = useState('');
  const [cvError, setCvError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRecord, setSubmittedRecord] = useState<{
    id: string;
    whatsappUrl: string;
    jobTitle: string;
    areasLabel: string;
  } | null>(null);

  const activeRole = useMemo(
    () => JOB_ROLES.find((r) => r.id === selectedRoleId) || JOB_ROLES[0],
    [selectedRoleId]
  );

  const toggleArea = (area: string) => {
    setPreferredAreas((prev) =>
      prev.includes(area) ? prev.filter((item) => item !== area) : [...prev, area]
    );
  };

  const handleCvSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCvError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      setCvError('الحد الأقصى لحجم السيرة الذاتية هو 1.5 ميجابايت.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCvFileName(file.name);
      setCvUrl(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => {
      setCvError('تعذر قراءة الملف المختار.');
    };
    reader.readAsDataURL(file);
  };

  const buildWhatsappUrl = (jobId: string, normalizedPhone: string, areasLabel: string) => {
    const vehicleLabel =
      vehicleType === 'motorcycle' ? 'موتوسيكل' : vehicleType === 'car' ? 'سيارة' : 'عجلة (دراجة)';
    const lines = [
      `مرحباً إدارة سنجوب، تم إرسال طلب توظيف جديد:`,
      `رقم الطلب: ${jobId}`,
      `الوظيفة: ${activeRole.title} (${activeRole.department})`,
      `مناطق العمل المختارة: ${areasLabel}`,
      ...(activeRole.isCourier
        ? [
            `وسيلة التوصيل: ${vehicleLabel}`,
            `صندوق التوصيل: ${hasThermalBox ? 'نعم، متوفر معي صندوق' : 'لا، بدون صندوق'}`,
          ]
        : []),
      `الاسم: ${applicantName.trim()}`,
      `رقم الهاتف: ${normalizedPhone}`,
      `الخبرة: ${experienceYears}`,
      ...(residenceArea.trim() ? [`السكن الحالي: ${residenceArea.trim()}`] : []),
      ...(cvFileName ? [`السيرة الذاتية: مرفقة (${cvFileName})`] : []),
      ...(summary.trim() ? [`ملاحظات: ${summary.trim()}`] : []),
    ];
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const handleSubmit = async (e?: React.FormEvent, options?: { openWhatsapp?: boolean }) => {
    if (e) e.preventDefault();
    setError('');

    const trimmedName = applicantName.trim();
    const rawPhone = phone.trim();
    if (!trimmedName) {
      setError('يرجى كتابة الاسم بالكامل.');
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const phoneMatch = /^(?:\+20|0)?(1[0125][0-9]{8})$/.exec(rawPhone);
    if (!phoneMatch || rawPhone.length !== 11) {
      setError('يرجى إدخال رقم موبايل مصري صحيح مكون من 11 رقماً (يبدأ بـ 010 أو 011 أو 012 أو 015).');
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const normalizedPhone = '0' + phoneMatch[1];

    if (preferredAreas.length === 0) {
      setError('يرجى اختيار منطقة عمل واحدة على الأقل.');
      return;
    }

    const areasLabel = preferredAreas.join('، ');
    const jobId = generateJobId();
    const requestBody: Record<string, any> = {
      id: jobId,
      jobTitle: activeRole.title,
      department: activeRole.department,
      applicantName: trimmedName,
      phone: normalizedPhone,
      email: email.trim(),
      experienceYears,
      residenceArea: residenceArea.trim() || areasLabel,
      preferredArea: areasLabel,
      preferredAreas,
      summary: summary.trim(),
      ...(cvFileName ? { cvFileName, cvUrl } : {}),
      ...(activeRole.isCourier ? { vehicleType, hasThermalBox } : {}),
    };

    setSubmitting(true);
    try {
      let savedViaApi = false;
      let apiErrorMsg = '';
      try {
        const res = await fetch(apiUrl('/api/job-application'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.ok) {
          savedViaApi = true;
        } else {
          apiErrorMsg = json?.error || '';
          if (res.status >= 400 && res.status < 500 && apiErrorMsg) {
            throw new Error(apiErrorMsg);
          }
        }
      } catch (apiErr: any) {
        if (apiErr?.message && (apiErr.message.includes('رقم') || apiErr.message.includes('يرجى'))) {
          throw apiErr;
        }
      }

      if (!savedViaApi) {
        const nowIso = new Date().toISOString();
        const { error: sbErr } = await supabase.from('job_applications').insert({
          id: jobId,
          payload: requestBody,
          status: 'pending',
          created_at: nowIso,
        });
        if (sbErr) {
          throw new Error(apiErrorMsg || sbErr.message || 'تعذر تسجيل الطلب في قاعدة البيانات حالياً.');
        }
      }

      const whatsappUrl = buildWhatsappUrl(jobId, normalizedPhone, areasLabel);
      setSubmittedRecord({
        id: jobId,
        whatsappUrl,
        jobTitle: activeRole.title,
        areasLabel,
      });
      if (options?.openWhatsapp) {
        window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء إرسال الطلب، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] pb-24 sm:pb-12" dir="rtl">
      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 pt-4 sm:pt-8 space-y-5">
        {/* Top Navigation Row */}
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:border-[#FF5900] hover:text-[#FF5900] transition cursor-pointer"
          >
            <ArrowRight size={15} />
            <span>العودة للمتجر</span>
          </button>

          <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold px-3 py-1.5 rounded-xl bg-white text-emerald-700 border border-emerald-200">
            <ShieldCheck size={14} className="text-emerald-600" />
            <span>ربط مباشر مع الإدارة والواتساب</span>
          </span>
        </div>

        {/* Focused Hero Header */}
        <header className="bg-[#0F172A] rounded-2xl p-5 sm:p-7 text-white border border-slate-800">
          <h1 className="text-xl sm:text-3xl font-black tracking-tight text-white">
            انضم إلى فريق سنجوب
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-1.5 max-w-2xl leading-relaxed">
            اختر الوظيفة ومناطق العمل المناسبة لك وأكمل بياناتك ليصل طلبك فوراً إلى لوحة الإدارة وفريق التوظيف عبر واتساب.
          </p>
        </header>

        {submittedRecord ? (
          <div className="bg-white rounded-2xl border border-emerald-200 p-6 sm:p-10 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200">
              <CheckCircle2 size={30} />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg sm:text-xl font-black text-slate-900">تم إرسال طلبك إلى لوحة الإدارة بنجاح</h2>
              <p className="text-xs sm:text-sm text-slate-600">
                الوظيفة: <strong className="text-slate-900">{submittedRecord.jobTitle}</strong> · المناطق:{' '}
                <strong className="text-slate-900">{submittedRecord.areasLabel}</strong>
              </p>
              <p className="text-xs font-mono text-slate-500">رقم الطلب: {submittedRecord.id}</p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <a
                href={submittedRecord.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto h-11 px-6 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2.5 transition"
              >
                <WhatsAppBrandIcon size={20} />
                <span>إرسال نسخة الطلب على واتساب الآن</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  setSubmittedRecord(null);
                  setApplicantName('');
                  setPhone('');
                  setEmail('');
                  setSummary('');
                  setCvFileName('');
                  setCvUrl('');
                }}
                className="w-full sm:w-auto h-11 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition"
              >
                تقديم طلب جديد
              </button>
            </div>
          </div>
        ) : (
          <form ref={formRef} onSubmit={handleSubmit} className="space-y-5">
            {/* Compact Side-by-Side Job Role Cards */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-black text-slate-900">اختر الوظيفة</h2>
                <span className="text-[11px] font-bold text-[#FF5900] bg-[#fff0e7] px-2.5 py-1 rounded-lg">
                  {activeRole.title}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {JOB_ROLES.map((role) => {
                  const Icon = role.icon;
                  const isSelected = selectedRoleId === role.id;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => setSelectedRoleId(role.id)}
                      className={`p-3 rounded-xl border text-right transition cursor-pointer flex flex-col gap-1.5 min-h-[92px] ${
                        isSelected
                          ? 'bg-[#fff0e7] border-[#FF5900] ring-1 ring-[#FF5900]'
                          : 'bg-[#F8FAFC] border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-[#FF5900] text-white' : 'bg-white text-slate-700 border border-slate-200'
                          }`}
                        >
                          <Icon size={16} />
                        </div>
                        {isSelected && (
                          <span className="w-5 h-5 rounded-full bg-[#FF5900] text-white flex items-center justify-center">
                            <Check size={12} />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-black text-slate-900 truncate">{role.title}</h3>
                        <p className="text-[10px] sm:text-[11px] text-slate-500 truncate">{role.department}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Courier-only inline options */}
              {activeRole.isCourier && (
                <div className="mt-2 p-3.5 sm:p-4 rounded-xl bg-[#fff0e7]/60 border border-orange-200 space-y-3.5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-800">وسيلة التوصيل المتوفرة لديك</label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { value: 'motorcycle', label: 'موتوسيكل', icon: Bike },
                          { value: 'car', label: 'سيارة', icon: Car },
                          { value: 'bicycle', label: 'عجلة', icon: Bike },
                        ].map((v) => {
                          const VIcon = v.icon;
                          const active = vehicleType === v.value;
                          return (
                            <button
                              key={v.value}
                              type="button"
                              onClick={() => setVehicleType(v.value as any)}
                              className={`h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                                active
                                  ? 'bg-[#FF5900] text-white border-[#FF5900]'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <VIcon size={14} />
                              <span>{v.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-800">هل معك صندوق توصيل؟</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setHasThermalBox(true)}
                          className={`h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                            hasThermalBox
                              ? 'bg-[#08766b] text-white border-[#08766b]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <ClipboardCheck size={14} />
                          <span>نعم، معي صندوق</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setHasThermalBox(false)}
                          className={`h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                            !hasThermalBox
                              ? 'bg-[#0F172A] text-white border-[#0F172A]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <span>لا، بدون صندوق</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Multi-Select Areas */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-black text-slate-900">مناطق العمل المناسبة لك (اختيار متعدد)</h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">يمكنك اختيار منطقة واحدة أو أكثر للعمل بها</p>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
                    تم اختيار {preferredAreas.length}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPreferredAreas(
                        preferredAreas.length === SERVICE_AREAS.length ? [SERVICE_AREAS[0]] : [...SERVICE_AREAS]
                      )
                    }
                    className="text-[#FF5900] hover:underline cursor-pointer"
                  >
                    {preferredAreas.length === SERVICE_AREAS.length ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {SERVICE_AREAS.map((area) => {
                  const selected = preferredAreas.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleArea(area)}
                      aria-pressed={selected}
                      className={`h-9 px-3 rounded-xl border text-xs font-bold cursor-pointer transition flex items-center gap-1.5 ${
                        selected
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {selected ? (
                        <Check size={13} className="text-[#FF5900]" />
                      ) : (
                        <MapPin size={13} className="text-slate-400" />
                      )}
                      <span>{area}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Applicant Details + Optional CV Upload */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4">
              <h2 className="text-sm sm:text-base font-black text-slate-900">بيانات المتقدم</h2>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
                >
                  <AlertTriangle size={16} className="shrink-0 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">الاسم بالكامل *</label>
                  <input
                    type="text"
                    required
                    value={applicantName}
                    onChange={(e) => setApplicantName(e.target.value)}
                    placeholder="مثال: أحمد محمد محمود"
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">رقم الموبايل (واتساب — 11 رقم) *</label>
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={11}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    placeholder="01012345678"
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white text-left"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">سنوات الخبرة</label>
                  <select
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white cursor-pointer"
                  >
                    {EXPERIENCE_OPTIONS.map((exp) => (
                      <option key={exp} value={exp}>
                        {exp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">عنوان السكن الحالي</label>
                  <input
                    type="text"
                    value={residenceArea}
                    onChange={(e) => setResidenceArea(e.target.value)}
                    placeholder="مثال: مدينة بدر - الحي الأول"
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">البريد الإلكتروني (اختياري)</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white text-left"
                  />
                </div>

                {/* Optional CV Upload */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    السيرة الذاتية CV (اختياري)
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 h-11 px-3.5 rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] hover:border-[#FF5900] text-slate-700 font-bold flex items-center justify-between gap-2 cursor-pointer transition">
                      <span className="flex items-center gap-2 truncate">
                        <Upload size={15} className="text-[#FF5900] shrink-0" />
                        <span className="truncate">
                          {cvFileName ? cvFileName : 'رفع السيرة الذاتية (PDF / صورة)'}
                        </span>
                      </span>
                      <Paperclip size={14} className="text-slate-400 shrink-0" />
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,image/jpeg,image/png,image/webp"
                        onChange={handleCvSelect}
                        className="hidden"
                      />
                    </label>
                    {cvFileName && (
                      <button
                        type="button"
                        onClick={() => {
                          setCvFileName('');
                          setCvUrl('');
                        }}
                        aria-label="إزالة الملف"
                        className="h-11 w-11 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  {cvError && <p className="text-[11px] text-rose-600 font-bold mt-1">{cvError}</p>}
                  {cvFileName && !cvError && (
                    <p className="text-[11px] text-emerald-700 font-bold mt-1 flex items-center gap-1">
                      <FileText size={12} />
                      <span>تم إرفاق: {cvFileName}</span>
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">ملاحظات أو نبذة إضافية (اختياري)</label>
                  <textarea
                    rows={3}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="اكتب أي تفاصيل عن خبرتك السابقة أو المواعيد المناسبة لك..."
                    className="w-full p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white resize-none"
                  />
                </div>
              </div>

              {/* Desktop Submit Row with WhatsApp Icon Next to "التقديم الآن" */}
              <div className="hidden sm:flex pt-3 border-t border-slate-100 items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  يصل الطلب مباشرة إلى لوحة الإدارة مع إمكانية الإرسال الفوري عبر واتساب.
                </p>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmit(undefined, { openWhatsapp: true })}
                    className="h-11 px-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 flex items-center gap-1.5 text-xs font-black text-emerald-800 cursor-pointer transition disabled:opacity-60"
                    title="إرسال البيانات إلى مسؤول التوظيف على واتساب (01017799580)"
                  >
                    <WhatsAppBrandIcon size={20} />
                    <span>إرسال واتساب</span>
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-11 px-7 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] text-white text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60"
                  >
                    {submitting ? <RefreshCw size={15} className="animate-spin" /> : null}
                    <span>{submitting ? 'جارٍ الإرسال…' : 'التقديم الآن'}</span>
                  </button>
                </div>
              </div>
            </section>
          </form>
        )}
      </div>

      {/* Sticky Mobile CTA Bar (Replaces storefront mobile bar on /careers) */}
      {!submittedRecord && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3.5 py-2.5 flex items-center gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit(undefined, { openWhatsapp: true })}
            className="h-11 px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 active:bg-emerald-100 flex items-center justify-center gap-1.5 text-xs font-black text-emerald-800 shrink-0 cursor-pointer disabled:opacity-60"
            title="إرسال البيانات مباشرة إلى مسؤول التوظيف على واتساب 01017799580"
          >
            <WhatsAppBrandIcon size={20} />
            <span>واتساب</span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="flex-1 h-11 rounded-xl bg-[#FF5900] active:bg-[#b83f00] text-white text-sm font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {submitting ? <RefreshCw size={15} className="animate-spin" /> : null}
            <span>{submitting ? 'جارٍ الإرسال…' : 'التقديم الآن'}</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default CareersPage;
