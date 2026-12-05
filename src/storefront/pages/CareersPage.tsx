import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bike,
  Briefcase,
  Calculator,
  Car,
  CheckCircle2,
  ClipboardCheck,
  Handshake,
  MapPin,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  Send,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  AlertTriangle,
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
    department: 'التشغيل الميداني والتوصيل',
    desc: 'توصيل الطلبات للعملاء بالموتوسيكل أو السيارة أو العجلة داخل نطاق الخدمة.',
    icon: Bike,
    isCourier: true,
  },
  {
    id: 'accountant',
    title: 'محاسب',
    department: 'المالية والحسابات',
    desc: 'مراجعة التسويات المالية اليومية مع التجار والمناديب وإقفال الحسابات.',
    icon: Calculator,
  },
  {
    id: 'sales',
    title: 'مبيعات',
    department: 'المبيعات والنمو',
    desc: 'التوسع في قاعدة العملاء والشركات والتعاقدات الجديدة بالمنطقة.',
    icon: TrendingUp,
  },
  {
    id: 'merchant_relations',
    title: 'علاقات تجار',
    department: 'الشراكات وعلاقات التجار',
    desc: 'ضم المتاجر والمطاعم والصيدليات ومتابعة جودة التشغيل والتسويق معهم.',
    icon: Handshake,
  },
  {
    id: 'courier_supervisor',
    title: 'مشرف مناديب',
    department: 'إدارة الأسطول والتشغيل',
    desc: 'توزيع الورديات ومتابعة التزام المناديب وسرعة التوصيل الميداني.',
    icon: UserCheck,
  },
  {
    id: 'area_supervisor',
    title: 'مشرف منطقة',
    department: 'إدارة المناطق والعمليات',
    desc: 'الإشراف الكامل على أداء التشغيل والمناديب والمتاجر داخل المنطقة.',
    icon: MapPin,
  },
  {
    id: 'product_prep',
    title: 'تحضير منتجات',
    department: 'التجهيز والمخازن',
    desc: 'تجهيز وتغليف طلبات السوبرماركت والمتاجر ومراجعة الأصناف بدقة.',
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

function generateJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `job-${crypto.randomUUID()}`;
  }
  return `job-${Date.now()}`;
}

export const CareersPage: React.FC<CareersPageProps> = ({ onBackToHome }) => {
  const [selectedRoleId, setSelectedRoleId] = useState<string>('courier');
  const [preferredArea, setPreferredArea] = useState<string>(SERVICE_AREAS[0]);
  const [vehicleType, setVehicleType] = useState<'motorcycle' | 'car' | 'bicycle'>('motorcycle');
  const [hasThermalBox, setHasThermalBox] = useState<boolean>(true);

  const [applicantName, setApplicantName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [experienceYears, setExperienceYears] = useState(EXPERIENCE_OPTIONS[1]);
  const [residenceArea, setResidenceArea] = useState('');
  const [summary, setSummary] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRecord, setSubmittedRecord] = useState<{
    id: string;
    whatsappUrl: string;
    jobTitle: string;
    area: string;
  } | null>(null);

  const activeRole = useMemo(
    () => JOB_ROLES.find((r) => r.id === selectedRoleId) || JOB_ROLES[0],
    [selectedRoleId]
  );

  const buildWhatsappUrl = (jobId: string, normalizedPhone: string) => {
    const vehicleLabel =
      vehicleType === 'motorcycle' ? 'موتوسيكل' : vehicleType === 'car' ? 'سيارة' : 'عجلة (دراجة)';
    const lines = [
      `مرحباً إدارة سنجوب، أرغب في التقديم على وظيفة جديدة:`,
      `• رقم الطلب: ${jobId}`,
      `• الوظيفة: ${activeRole.title} (${activeRole.department})`,
      `• منطقة العمل المطلوبة: ${preferredArea}`,
      ...(activeRole.isCourier
        ? [
            `• وسيلة التوصيل: ${vehicleLabel}`,
            `• صندوق توصيل: ${hasThermalBox ? 'نعم، متوفر معي صندوق' : 'لا، بدون صندوق'}`,
          ]
        : []),
      `• الاسم: ${applicantName.trim()}`,
      `• رقم الهاتف: ${normalizedPhone}`,
      `• الخبرة: ${experienceYears}`,
      ...(residenceArea.trim() ? [`• السكن الحالي: ${residenceArea.trim()}`] : []),
      ...(summary.trim() ? [`• ملاحظات: ${summary.trim()}`] : []),
    ];
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedName = applicantName.trim();
    const rawPhone = phone.trim();
    if (!trimmedName) {
      setError('يرجى كتابة الاسم بالكامل.');
      return;
    }

    const phoneMatch = /^(?:\+20|0)?(1[0125][0-9]{8})$/.exec(rawPhone);
    if (!phoneMatch) {
      setError('يرجى إدخال رقم موبايل مصري صحيح (يبدأ بـ 010 أو 011 أو 012 أو 015).');
      return;
    }
    const normalizedPhone = '0' + phoneMatch[1];

    if (!preferredArea) {
      setError('يرجى اختيار منطقة العمل المطلوبة.');
      return;
    }

    const jobId = generateJobId();
    const requestBody: Record<string, any> = {
      id: jobId,
      jobTitle: activeRole.title,
      department: activeRole.department,
      applicantName: trimmedName,
      phone: normalizedPhone,
      email: email.trim(),
      experienceYears,
      residenceArea: residenceArea.trim() || preferredArea,
      preferredArea,
      summary: summary.trim(),
      ...(activeRole.isCourier ? { vehicleType, hasThermalBox } : {}),
    };

    setSubmitting(true);
    try {
      let savedViaApi = false;
      try {
        const res = await fetch(apiUrl('/api/job-application'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.ok) {
          savedViaApi = true;
        } else if (res.status >= 400 && res.status < 500 && json?.error) {
          throw new Error(json.error);
        }
      } catch (apiErr: any) {
        if (apiErr?.message && !String(apiErr.message).includes('fetch')) {
          // If it's a validation error from API, rethrow
          if (apiErr.message.includes('رقم') || apiErr.message.includes('يرجى')) {
            throw apiErr;
          }
        }
      }

      if (!savedViaApi) {
        const nowIso = new Date().toISOString();
        const { error: sbErr } = await supabase.from('job_applications').insert({
          id: jobId,
          payload: requestBody,
          status: 'pending',
          created_at: nowIso,
          updated_at: nowIso,
        });
        if (sbErr) {
          throw new Error(sbErr.message || 'تعذر تسجيل الطلب في قاعدة البيانات حالياً.');
        }
      }

      const whatsappUrl = buildWhatsappUrl(jobId, normalizedPhone);
      setSubmittedRecord({
        id: jobId,
        whatsappUrl,
        jobTitle: activeRole.title,
        area: preferredArea,
      });
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء إرسال الطلب، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:py-10 space-y-6" dir="rtl">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          type="button"
          onClick={onBackToHome}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs font-bold text-[#374151] hover:border-[#FF5900] hover:text-[#FF5900] transition cursor-pointer"
        >
          <ArrowRight size={15} />
          <span>العودة للمتجر</span>
        </button>

        <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
          <ShieldCheck size={14} />
          <span>تقديم مباشر للوحة الإدارة والواتساب</span>
        </span>
      </div>

      {/* Hero Header */}
      <div className="bg-gradient-to-l from-slate-900 via-slate-900 to-orange-950 rounded-3xl p-6 sm:p-8 text-white shadow-sm relative overflow-hidden">
        <div className="max-w-2xl space-y-2 relative z-10">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-400 bg-white/10 px-3 py-1 rounded-full">
            <Briefcase size={14} />
            <span>بوابة التوظيف الرسمية — سنجوب</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">انضم إلى فريق عمل سنجوب</h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            اختر الوظيفة المناسبة والمنطقة التي ترغب في العمل بها، وسيصل طلبك فوراً إلى لوحة إدارة التوظيف
            وإلى فريق الموارد البشرية عبر الواتساب.
          </p>
        </div>
      </div>

      {submittedRecord ? (
        /* Success State with Direct WhatsApp Escalation */
        <div className="bg-white rounded-3xl border border-emerald-200 p-6 sm:p-10 text-center space-y-5 shadow-xs">
          <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 size={34} />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-black text-slate-900">تم تسجيل طلب التوظيف بنجاح ✓</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              تم حفظ طلبك لوظيفة <span className="font-bold text-slate-900">{submittedRecord.jobTitle}</span> في منطقة{' '}
              <span className="font-bold text-slate-900">{submittedRecord.area}</span> داخل لوحة الإدارة.
            </p>
            <p className="text-xs font-mono text-slate-500">رقم الطلب: {submittedRecord.id}</p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <a
              href={submittedRecord.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto h-11 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 shadow-sm transition"
            >
              <MessageCircle size={17} />
              <span>إرسال بيانات الطلب فوراً عبر واتساب</span>
            </a>

            <button
              type="button"
              onClick={() => {
                setSubmittedRecord(null);
                setApplicantName('');
                setPhone('');
                setEmail('');
                setSummary('');
              }}
              className="w-full sm:w-auto h-11 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition"
            >
              تقديم طلب آخر
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Step 1: Select Job Role */}
          <div className="bg-white rounded-3xl border border-[#E5E7EB] p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm sm:text-base font-black text-slate-900">1. اختر الوظيفة المطلوبة</h2>
                <p className="text-xs text-slate-500 mt-0.5">اضغط على الوظيفة المناسبة لك لعرض متطلباتها</p>
              </div>
              <span className="text-[11px] font-bold text-[#FF5900] bg-orange-50 px-2.5 py-1 rounded-xl">
                {JOB_ROLES.length} وظائف متاحة
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {JOB_ROLES.map((role) => {
                const Icon = role.icon;
                const isSelected = selectedRoleId === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRoleId(role.id)}
                    className={`p-4 rounded-2xl border text-right transition cursor-pointer flex flex-col gap-2 ${
                      isSelected
                        ? 'bg-orange-50/70 border-[#FF5900] ring-2 ring-orange-500/20'
                        : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          isSelected ? 'bg-[#FF5900] text-white' : 'bg-white text-slate-600 border border-slate-200'
                        }`}
                      >
                        <Icon size={18} />
                      </div>
                      <span className="text-[10px] font-bold text-slate-500">{role.department}</span>
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">{role.title}</h3>
                      <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{role.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Courier-specific options: Vehicle Type + Thermal Box */}
            {activeRole.isCourier && (
              <div className="mt-4 p-4 sm:p-5 rounded-2xl bg-orange-50/60 border border-orange-200 space-y-4 animate-in fade-in">
                <div className="flex items-center gap-2 text-xs font-black text-orange-900">
                  <Bike size={16} className="text-[#FF5900]" />
                  <span>تفاصيل وسيلة التوصيل لمندوب التوصيل *</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Vehicle Type */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-800">نوع وسيلة التوصيل:</label>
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
                            className={`h-11 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                              active
                                ? 'bg-[#FF5900] text-white border-[#FF5900] shadow-xs'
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

                  {/* Thermal Box */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-800">هل معك صندوق توصيل حراري؟</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setHasThermalBox(true)}
                        className={`h-11 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                          hasThermalBox
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <ClipboardCheck size={14} />
                        <span>نعم، معي صندوق</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setHasThermalBox(false)}
                        className={`h-11 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                          !hasThermalBox
                            ? 'bg-slate-800 text-white border-slate-800 shadow-xs'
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
          </div>

          {/* Step 2: Select Work Area */}
          <div className="bg-white rounded-3xl border border-[#E5E7EB] p-5 sm:p-6 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm sm:text-base font-black text-slate-900">2. اختر المنطقة المطلوبة للعمل *</h2>
              <p className="text-xs text-slate-500 mt-0.5">حدد النطاق الجغرافي الذي يناسبك في العمل</p>
            </div>

            <div className="flex flex-wrap gap-2">
              {SERVICE_AREAS.map((area) => {
                const selected = preferredArea === area;
                return (
                  <button
                    key={area}
                    type="button"
                    onClick={() => setPreferredArea(area)}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition flex items-center gap-1.5 ${
                      selected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <MapPin size={13} className={selected ? 'text-orange-400' : 'text-slate-400'} />
                    <span>{area}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Applicant Contact & Details */}
          <div className="bg-white rounded-3xl border border-[#E5E7EB] p-5 sm:p-6 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm sm:text-base font-black text-slate-900">3. بيانات التواصل والخبرة</h2>
              <p className="text-xs text-slate-500 mt-0.5">أدخل بياناتك بدقة للتواصل معك وتحديد موعد المقابلة</p>
            </div>

            {error && (
              <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                <AlertTriangle size={16} className="shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">الاسم بالكامل *</label>
                <input
                  type="text"
                  required
                  value={applicantName}
                  onChange={(e) => setApplicantName(e.target.value)}
                  placeholder="مثال: أحمد محمد محمود"
                  className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">رقم الموبايل (واتساب) *</label>
                <input
                  type="tel"
                  required
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01012345678"
                  className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white text-left"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">سنوات الخبرة</label>
                <select
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                  className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white cursor-pointer"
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
                  className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">البريد الإلكتروني (اختياري)</label>
                <input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white text-left"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">نبذة عن خبرتك أو ملاحظات إضافية</label>
                <textarea
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="اكتب أي تفاصيل إضافية عن خبرتك السابقة أو المواعيد المناسبة لك..."
                  className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 focus:outline-none focus:border-[#FF5900] focus:bg-white resize-none"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500">
                سيتم تسجيل الطلب مباشرة في قاعدة البيانات وإتاحة إرساله عبر واتساب الإدارة فوراً.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto h-11 px-7 rounded-xl bg-[#FF5900] hover:bg-[#d94b00] text-white text-xs sm:text-sm font-black shadow-sm flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60"
              >
                {submitting ? <RefreshCw size={15} className="animate-spin" /> : <Send size={15} />}
                <span>{submitting ? 'جارٍ تسجيل الطلب…' : 'إرسال طلب التوظيف'}</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};

export default CareersPage;
