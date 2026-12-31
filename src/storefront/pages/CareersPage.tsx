import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bike,
  Calculator,
  Car,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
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
import {
  EXPERIENCE_OPTIONS,
  HIRING_STEPS,
  JOB_ROLES,
  SERVICE_AREAS,
  VEHICLE_OPTIONS,
  WHATSAPP_NUMBER,
  buildCareersWhatsappUrl,
  buildJobApplicationPayload,
  generateJobId,
  validateJobApplicationInput,
  type CourierVehicleType,
  type JobApplicationValidationField,
  type JobRoleId,
} from '../../utils/careersApplication';

interface CareersPageProps {
  onBackToHome: () => void;
}

const ROLE_ICONS: Record<
  JobRoleId,
  React.ComponentType<{ size?: number; className?: string }>
> = {
  courier: Bike,
  accountant: Calculator,
  sales: TrendingUp,
  merchant_relations: Handshake,
  courier_supervisor: UserCheck,
  area_supervisor: MapPin,
  product_prep: PackageCheck,
};

function WhatsAppBrandIcon({ size = 18 }: { size?: number }) {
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

export const CareersPage: React.FC<CareersPageProps> = ({ onBackToHome }) => {
  const formRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const areasRef = useRef<HTMLDivElement>(null);

  const [activeStep, setActiveStep] = useState<1 | 2>(1);
  const [selectedRoleId, setSelectedRoleId] = useState<JobRoleId>('courier');
  const [preferredAreas, setPreferredAreas] = useState<string[]>([SERVICE_AREAS[0]]);
  const [vehicleType, setVehicleType] = useState<CourierVehicleType>('motorcycle');
  const [hasThermalBox, setHasThermalBox] = useState<boolean>(true);

  const [applicantName, setApplicantName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [experienceYears, setExperienceYears] = useState<string>(EXPERIENCE_OPTIONS[1]);
  const [residenceArea, setResidenceArea] = useState('');
  const [summary, setSummary] = useState('');

  const [cvFileName, setCvFileName] = useState('');
  const [cvUrl, setCvUrl] = useState('');
  const [cvError, setCvError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<JobApplicationValidationField | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState<{
    id: string;
    whatsappUrl: string;
    jobTitle: string;
    department: string;
    areasLabel: string;
    email: string;
    emailSent: boolean;
  } | null>(null);

  const activeRole = useMemo(
    () => JOB_ROLES.find((r) => r.id === selectedRoleId) || JOB_ROLES[0],
    [selectedRoleId]
  );

  const displayStep: 1 | 2 | 3 = submittedRecord ? 3 : activeStep;

  const toggleArea = (area: string) => {
    setErrorField((prev) => (prev === 'preferredAreas' ? null : prev));
    if (errorField === 'preferredAreas') setError('');
    setPreferredAreas((prev) =>
      prev.includes(area) ? prev.filter((item) => item !== area) : [...prev, area]
    );
  };

  const goToStep = (step: 1 | 2) => {
    if (submittedRecord) return;
    setActiveStep(step);
    setError('');
    setErrorField(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const focusErrorField = (field: JobApplicationValidationField) => {
    if (field === 'applicantName') {
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (field === 'phone') {
      phoneInputRef.current?.focus();
      phoneInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (field === 'email') {
      emailInputRef.current?.focus();
      emailInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (field === 'preferredAreas') {
      areasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSubmit = async (e?: React.FormEvent, options?: { openWhatsapp?: boolean }) => {
    if (e) e.preventDefault();
    setError('');
    setErrorField(null);

    const validation = validateJobApplicationInput({
      applicantName,
      phone,
      email,
      preferredAreas,
    });

    if (!validation.ok) {
      setError(validation.error);
      setErrorField(validation.field);
      if (activeStep !== 2) {
        setActiveStep(2);
      }
      requestAnimationFrame(() => focusErrorField(validation.field));
      return;
    }

    const jobId = generateJobId();
    const requestBody = buildJobApplicationPayload({
      id: jobId,
      role: activeRole,
      applicantName,
      normalizedPhone: validation.normalizedPhone,
      email: validation.normalizedEmail,
      experienceYears,
      residenceArea,
      preferredAreas,
      areasLabel: validation.areasLabel,
      summary,
      cvFileName: cvFileName || undefined,
      cvUrl: cvUrl || undefined,
      vehicleType,
      hasThermalBox,
    });

    setSubmitting(true);
    try {
      let savedViaApi = false;
      let emailSent = false;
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
          emailSent = Boolean(json?.emailSent);
        } else {
          apiErrorMsg = json?.error || '';
          if (res.status >= 400 && res.status < 500 && apiErrorMsg) {
            throw new Error(apiErrorMsg);
          }
        }
      } catch (apiErr: any) {
        if (
          apiErr?.message &&
          (apiErr.message.includes('رقم') ||
            apiErr.message.includes('بريد') ||
            apiErr.message.includes('يرجى'))
        ) {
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
          throw new Error('تعذر إرسال طلبك الآن. أعد المحاولة بعد قليل.');
        }
      }

      const whatsappUrl = buildCareersWhatsappUrl({
        id: jobId,
        role: activeRole,
        applicantName,
        normalizedPhone: validation.normalizedPhone,
        email: validation.normalizedEmail,
        experienceYears,
        residenceArea,
        preferredAreas,
        areasLabel: validation.areasLabel,
        summary,
        cvFileName: cvFileName || undefined,
        vehicleType,
        hasThermalBox,
      });

      setSubmittedRecord({
        id: jobId,
        whatsappUrl,
        jobTitle: activeRole.title,
        department: activeRole.department,
        areasLabel: validation.areasLabel,
        email: validation.normalizedEmail,
        emailSent,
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

  const handleCopyJobId = async () => {
    if (!submittedRecord) return;
    try {
      await navigator.clipboard.writeText(submittedRecord.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  const handleReset = () => {
    setSubmittedRecord(null);
    setActiveStep(1);
    setApplicantName('');
    setPhone('');
    setEmail('');
    setSummary('');
    setCvFileName('');
    setCvUrl('');
    setCvError('');
    setError('');
    setErrorField(null);
    setCopiedId(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const directWhatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
    `مرحبًا فريق سنجوب، أود الاستفسار عن وظيفة ${activeRole.title} (${activeRole.department}).`
  )}`;

  const ActiveRoleIcon = ROLE_ICONS[activeRole.id];

  return (
    <div
      className="bg-[#F8FAFC] text-[#0F172A] font-['Tajawal'] pb-20 sm:pb-8"
      dir="rtl"
    >
      <div className="max-w-5xl mx-auto px-3 sm:px-5 pt-3 sm:pt-5 space-y-3 sm:space-y-4">
        {/* Compact Top Navigation Row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:border-[#FF5900] hover:text-[#FF5900] transition-colors cursor-pointer focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-[#FF5900]/35"
          >
            <ArrowRight size={14} />
            <span>العودة للمتجر</span>
          </button>

          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-[#08766b] border border-emerald-200">
            <ShieldCheck size={13} className="text-[#08766b] shrink-0" />
            <span>حفظ فوري بالإدارة والواتساب</span>
          </span>
        </div>

        {/* Compact Right-Sized Header */}
        <header className="text-right sm:text-center max-w-2xl sm:mx-auto space-y-1">
          <h1 className="text-lg sm:text-2xl font-extrabold text-[#0F172A] font-['Cairo'] tracking-tight leading-snug m-0">
            انضم إلى أسرة سنجوب لتكنولوجيا التوصيل الذكي
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed m-0">
            فرص عمل متكافئة في العاصمة الإدارية والحي الحكومي وزهرة العاصمة وبدر وحدائق العاصمة.
          </p>
        </header>

        {/* Compact Horizontal 3-Step Progress Bar (even on mobile) */}
        <nav
          aria-label="خطوات التقديم"
          className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-3 gap-1.5 sm:gap-2"
        >
          {HIRING_STEPS.map((step) => {
            const isCurrent = displayStep === step.number;
            const isCompleted = displayStep > step.number;
            const canClick = !submittedRecord && step.number < 3;

            return (
              <button
                key={step.number}
                type="button"
                disabled={!canClick}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => {
                  if (step.number === 1 || step.number === 2) {
                    goToStep(step.number);
                  }
                }}
                className={`flex items-center gap-1.5 sm:gap-2.5 px-2 py-2 sm:px-3 sm:py-2.5 rounded-lg text-right transition-colors min-w-0 ${
                  isCurrent
                    ? 'bg-[#fff0e7] border border-orange-200'
                    : isCompleted
                      ? 'bg-emerald-50/70 border border-emerald-200'
                      : 'bg-transparent border border-transparent hover:bg-slate-50'
                } ${canClick ? 'cursor-pointer' : 'cursor-default'} focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-[#FF5900]/35`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 font-['Cairo'] text-xs font-black tabular-nums ${
                    isCurrent
                      ? 'bg-[#FF5900] text-white'
                      : isCompleted
                        ? 'bg-[#08766b] text-white'
                        : 'bg-slate-100 text-[#64748B]'
                  }`}
                >
                  {isCompleted ? <Check size={12} /> : step.number}
                </span>
                <span className="min-w-0">
                  <strong className="block font-['Cairo'] text-xs font-extrabold text-[#0F172A] leading-tight truncate">
                    {step.title}
                  </strong>
                  <span className="hidden sm:block text-xs text-[#64748B] mt-0.5 truncate">
                    {step.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        {/* STEP 3: Confirmation */}
        {submittedRecord ? (
          <section
            aria-live="polite"
            className="max-w-xl mx-auto bg-white rounded-2xl border border-emerald-200 p-5 sm:p-7 text-center space-y-4"
          >
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-[#08766b] flex items-center justify-center mx-auto border border-emerald-200">
              <CheckCircle2 size={26} />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] font-['Cairo'] m-0">
                تم إرسال طلبك إلى لوحة الإدارة بنجاح
              </h2>
              <p className="text-xs sm:text-sm text-[#64748B] m-0">
                الوظيفة: <strong className="text-[#0F172A]">{submittedRecord.jobTitle}</strong>
                {' · '}
                <span>{submittedRecord.department}</span>
              </p>
              <p className="text-xs text-[#64748B] m-0">
                مناطق العمل: <strong className="text-[#0F172A]">{submittedRecord.areasLabel}</strong>
              </p>
            </div>

            <div className="inline-flex items-center gap-2 rounded-lg bg-[#F8FAFC] border border-slate-200 px-3 py-1.5 text-xs">
              <span className="text-[#64748B] font-bold">رقم الطلب:</span>
              <span dir="ltr" className="font-mono font-bold text-[#0F172A] tabular-nums tracking-wide">
                {submittedRecord.id}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyJobId()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-[#0F172A] font-bold cursor-pointer transition-colors"
              >
                {copiedId ? <Check size={12} className="text-[#08766b]" /> : <Copy size={12} />}
                <span>{copiedId ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            {submittedRecord.emailSent ? (
              <p className="text-xs text-[#08766b] bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 m-0 leading-relaxed font-bold">
                تم إرسال رسالة تأكيد رسمية إلى بريدك الإلكتروني{' '}
                <bdi dir="ltr" className="text-[#0F172A]">
                  {submittedRecord.email}
                </bdi>{' '}
                (يرجى مراجعة البريد الوارد أو الرسائل غير المرغوب فيها).
              </p>
            ) : (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 m-0 leading-relaxed font-bold">
                تم حفظ طلبك في لوحة الإدارة بنجاح. إذا لم تصلك رسالة التأكيد على{' '}
                <bdi dir="ltr" className="text-[#0F172A]">
                  {submittedRecord.email}
                </bdi>
                ، يمكنك إرسال نسخة الطلب مباشرةً عبر زر واتساب أدناه.
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              <a
                href={submittedRecord.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto h-10 px-5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <WhatsAppBrandIcon size={18} />
                <span>إرسال نسخة الطلب على واتساب الآن</span>
              </a>

              <button
                type="button"
                onClick={handleReset}
                className="w-full sm:w-auto h-10 px-4 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-[#0F172A] text-xs sm:text-sm font-bold cursor-pointer transition-colors"
              >
                تقديم طلب جديد
              </button>
            </div>
          </section>
        ) : activeStep === 1 ? (
          /* STEP 1: Compact Equal-Weight 7-Role Selection */
          <section
            aria-labelledby="step-1-heading"
            className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="step-1-heading"
                className="text-sm sm:text-base font-extrabold text-[#0F172A] font-['Cairo'] m-0"
              >
                الخطوة 1: اختر الوظيفة المناسبة لك
              </h2>
              <span className="hidden sm:inline-flex items-center text-xs font-bold text-[#08766b] bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                التقديم متاح الآن عبر الإدارة والواتساب
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5">
              {JOB_ROLES.map((role) => {
                const Icon = ROLE_ICONS[role.id];
                const isSelected = selectedRoleId === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedRoleId(role.id)}
                    className={`rounded-xl border p-2.5 sm:p-3 text-right transition-colors cursor-pointer flex flex-col gap-2 focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-[#FF5900]/35 ${
                      isSelected
                        ? 'bg-[#fff0e7] border-[#FF5900]'
                        : 'bg-[#F8FAFC] border-slate-200 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
                          isSelected
                            ? 'bg-[#FF5900] border-[#FF5900] text-white'
                            : 'bg-white border-slate-200 text-[#0F172A]'
                        }`}
                      >
                        <Icon size={16} />
                      </span>

                      {isSelected ? (
                        <span
                          className="w-5 h-5 rounded-full bg-[#FF5900] text-white flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <Check size={12} />
                        </span>
                      ) : (
                        <span className="hidden sm:inline-block text-xs font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[#64748B] truncate max-w-[100px]">
                          {role.workType}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <h3 className="text-xs sm:text-sm font-extrabold text-[#0F172A] font-['Cairo'] m-0 leading-snug truncate">
                        {role.title}
                      </h3>
                      <p className="text-xs text-[#64748B] m-0 truncate">{role.department}</p>
                      <p className="hidden sm:block text-xs text-[#475569] m-0 leading-normal line-clamp-2 pt-0.5">
                        {role.summary}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Compact Inline Selected-Role Brief */}
            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 px-3 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-[#FF5900] flex items-center justify-center shrink-0">
                    <ActiveRoleIcon size={15} />
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <strong className="text-xs sm:text-sm font-extrabold text-[#0F172A] font-['Cairo']">
                      اختيارك: {activeRole.title}
                    </strong>
                    <span className="text-xs text-[#64748B]">· {activeRole.workType}</span>
                  </div>
                </div>
                <span className="text-xs font-bold text-[#08766b]">
                  أقل من دقيقة للتقديم
                </span>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-3 text-xs text-[#475569] leading-relaxed m-0 pr-0 list-none">
                {activeRole.responsibilities.map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <Check size={13} className="text-[#08766b] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="hidden sm:flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <p className="text-xs text-[#64748B] m-0">
                التالي:{' '}
                <strong className="text-[#0F172A]">
                  مناطق العمل (9 مناطق) وإدخال بياناتك
                </strong>
              </p>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={directWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-[#08766b] inline-flex items-center gap-1.5 transition-colors"
                >
                  <WhatsAppBrandIcon size={16} />
                  <span>تواصل واتساب</span>
                </a>
                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="h-10 px-5 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>المتابعة للبيانات</span>
                  <ArrowLeft size={15} />
                </button>
              </div>
            </div>
          </section>
        ) : (
          /* STEP 2: Compact Service Areas + Applicant Details + Submission */
          <form
            ref={formRef}
            onSubmit={(e) => void handleSubmit(e)}
            className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 space-y-4"
            noValidate
          >
            {/* Compact Selected Role Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-lg bg-[#fff0e7] border border-orange-200 text-[#FF5900] flex items-center justify-center shrink-0">
                  <ActiveRoleIcon size={18} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] font-['Cairo'] m-0">
                      التقديم على: {activeRole.title}
                    </h2>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-[#475569]">
                      {activeRole.department}
                    </span>
                  </div>
                  <p className="hidden sm:block text-xs text-[#64748B] m-0 truncate">
                    {activeRole.summary}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => goToStep(1)}
                className="h-8 px-3 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0"
              >
                <ArrowRight size={13} />
                <span>تغيير</span>
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
              >
                <AlertTriangle size={15} className="shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Multi-Select Service Areas */}
            <div ref={areasRef} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-extrabold text-[#0F172A] font-['Cairo'] m-0">
                  مناطق العمل المناسبة (اختيار متعدد)
                </h3>

                <div className="flex items-center gap-2 text-xs font-bold">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[#0F172A] tabular-nums">
                    {preferredAreas.length} من {SERVICE_AREAS.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorField((prev) => (prev === 'preferredAreas' ? null : prev));
                      if (errorField === 'preferredAreas') setError('');
                      setPreferredAreas(
                        preferredAreas.length === SERVICE_AREAS.length
                          ? [SERVICE_AREAS[0]]
                          : [...SERVICE_AREAS]
                      );
                    }}
                    className="text-[#b83f00] hover:underline cursor-pointer"
                  >
                    {preferredAreas.length === SERVICE_AREAS.length
                      ? 'إلغاء الكل'
                      : 'تحديد الكل'}
                  </button>
                </div>
              </div>

              <div
                className={`flex flex-wrap gap-1.5 rounded-xl p-1 -m-1 ${
                  errorField === 'preferredAreas' ? 'ring-2 ring-rose-300 bg-rose-50/40' : ''
                }`}
              >
                {SERVICE_AREAS.map((area) => {
                  const selected = preferredAreas.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleArea(area)}
                      aria-pressed={selected}
                      className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-bold cursor-pointer transition-colors inline-flex items-center gap-1 ${
                        selected
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-[#F8FAFC] text-[#334155] border-slate-200 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      {selected ? (
                        <Check size={12} className="text-[#FF5900]" />
                      ) : (
                        <MapPin size={12} className="text-slate-400" />
                      )}
                      <span>{area}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Courier-only inline options */}
            {activeRole.isCourier && (
              <div className="p-3 sm:p-3.5 rounded-xl bg-[#fff0e7]/70 border border-orange-200 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="block text-xs font-bold text-[#0F172A]">
                    وسيلة التوصيل المتوفرة
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {VEHICLE_OPTIONS.map((v) => {
                      const active = vehicleType === v.value;
                      return (
                        <button
                          key={v.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setVehicleType(v.value)}
                          className={`h-9 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#FF5900] text-white border-[#FF5900]'
                              : 'bg-white text-[#334155] border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {v.value === 'car' ? <Car size={13} /> : <Bike size={13} />}
                          <span>{v.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-bold text-[#0F172A]">
                    هل يتوفر معك صندوق توصيل؟
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      aria-pressed={hasThermalBox}
                      onClick={() => setHasThermalBox(true)}
                      className={`h-9 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        hasThermalBox
                          ? 'bg-[#08766b] text-white border-[#08766b]'
                          : 'bg-white text-[#334155] border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <ClipboardCheck size={13} />
                      <span>نعم، معي صندوق</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={!hasThermalBox}
                      onClick={() => setHasThermalBox(false)}
                      className={`h-9 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        !hasThermalBox
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-white text-[#334155] border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span>لا، بدون صندوق</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Applicant Form Fields */}
            <div className="space-y-2.5">
              <h3 className="text-xs sm:text-sm font-extrabold text-[#0F172A] font-['Cairo'] m-0">
                بيانات المتقدم
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-xs sm:text-sm">
                <div>
                  <label
                    htmlFor="careers-name"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    الاسم بالكامل *
                  </label>
                  <input
                    id="careers-name"
                    ref={nameInputRef}
                    type="text"
                    required
                    value={applicantName}
                    onChange={(e) => {
                      setApplicantName(e.target.value);
                      if (errorField === 'applicantName') {
                        setErrorField(null);
                        setError('');
                      }
                    }}
                    placeholder="مثال: أحمد محمد محمود"
                    className={`w-full h-10 px-3 bg-[#F8FAFC] border rounded-xl font-medium text-[#0F172A] !outline-none focus-visible:!outline-none focus:ring-2 focus:ring-[#FF5900]/20 focus:bg-white transition-colors ${
                      errorField === 'applicantName'
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-slate-200 focus:border-[#FF5900]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-phone"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    رقم الموبايل (واتساب — 11 رقمًا) *
                  </label>
                  <input
                    id="careers-phone"
                    ref={phoneInputRef}
                    type="tel"
                    required
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={11}
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value.replace(/\D/g, '').slice(0, 11));
                      if (errorField === 'phone') {
                        setErrorField(null);
                        setError('');
                      }
                    }}
                    placeholder="01012345678"
                    className={`w-full h-10 px-3 bg-[#F8FAFC] border rounded-xl font-bold tabular-nums text-[#0F172A] text-left !outline-none focus-visible:!outline-none focus:ring-2 focus:ring-[#FF5900]/20 focus:bg-white transition-colors ${
                      errorField === 'phone'
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-slate-200 focus:border-[#FF5900]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-experience"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    سنوات الخبرة
                  </label>
                  <select
                    id="careers-experience"
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                    className="w-full h-10 px-3 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-[#0F172A] !outline-none focus-visible:!outline-none focus:ring-2 focus:ring-[#FF5900]/20 focus:border-[#FF5900] focus:bg-white cursor-pointer"
                  >
                    {EXPERIENCE_OPTIONS.map((exp) => (
                      <option key={exp} value={exp}>
                        {exp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="careers-residence"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    عنوان السكن الحالي
                  </label>
                  <input
                    id="careers-residence"
                    type="text"
                    value={residenceArea}
                    onChange={(e) => setResidenceArea(e.target.value)}
                    placeholder="مثال: مدينة بدر - الحي الأول"
                    className="w-full h-10 px-3 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-[#0F172A] !outline-none focus-visible:!outline-none focus:ring-2 focus:ring-[#FF5900]/20 focus:border-[#FF5900] focus:bg-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-email"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    البريد الإلكتروني (للتواصل الرسمي) *
                  </label>
                  <input
                    id="careers-email"
                    ref={emailInputRef}
                    type="email"
                    required
                    dir="ltr"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorField === 'email') {
                        setErrorField(null);
                        setError('');
                      }
                    }}
                    placeholder="name@gmail.com"
                    className={`w-full h-10 px-3 bg-[#F8FAFC] border rounded-xl font-medium text-[#0F172A] text-left !outline-none focus-visible:!outline-none focus:ring-2 focus:ring-[#FF5900]/20 focus:bg-white transition-colors ${
                      errorField === 'email'
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                        : 'border-slate-200 focus:border-[#FF5900]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-cv"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    السيرة الذاتية CV (اختياري)
                  </label>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="careers-cv"
                      className="flex-1 h-10 px-3 rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] hover:border-[#FF5900] text-[#334155] text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Upload size={14} className="text-[#FF5900] shrink-0" />
                        <span className="truncate">
                          {cvFileName ? cvFileName : 'رفع PDF أو صورة (حتى 1.5 MB)'}
                        </span>
                      </span>
                      <Paperclip size={13} className="text-slate-400 shrink-0" />
                      <input
                        id="careers-cv"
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
                        className="h-10 w-10 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  {cvError && (
                    <p className="text-xs text-rose-700 font-bold mt-1 m-0">{cvError}</p>
                  )}
                  {cvFileName && !cvError && (
                    <p className="text-xs text-[#08766b] font-bold mt-1 m-0 flex items-center gap-1">
                      <FileText size={12} />
                      <span>تم إرفاق: {cvFileName}</span>
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="careers-summary"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    ملاحظات إضافية (اختياري)
                  </label>
                  <textarea
                    id="careers-summary"
                    rows={2}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="اكتب أي تفاصيل عن خبرتك السابقة أو المواعيد المناسبة لك..."
                    className="w-full p-2.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-[#0F172A] !outline-none focus-visible:!outline-none focus:ring-2 focus:ring-[#FF5900]/20 focus:border-[#FF5900] focus:bg-white resize-none"
                  />
                </div>
              </div>
            </div>

            {/* Desktop Submit Row */}
            <div className="hidden sm:flex pt-3.5 border-t border-slate-100 items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => goToStep(1)}
                  className="h-10 px-4 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ArrowRight size={14} />
                  <span>السابق</span>
                </button>
                <p className="text-xs text-[#64748B] m-0">
                  يصل الطلب مباشرةً إلى لوحة الإدارة مع رقم مرجعي.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit(undefined, { openWhatsapp: true })}
                  className="h-10 px-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 inline-flex items-center gap-1.5 text-xs font-bold text-[#08766b] cursor-pointer transition-colors disabled:opacity-60"
                  title="إرسال البيانات إلى مسؤول التوظيف على واتساب (01029613338)"
                >
                  <WhatsAppBrandIcon size={16} />
                  <span>إرسال واتساب</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-6 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {submitting ? <RefreshCw size={14} className="animate-spin" /> : null}
                  <span>{submitting ? 'جارٍ الإرسال…' : 'التقديم الآن'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Sticky Mobile CTA Bar */}
      {!submittedRecord && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 px-3 py-2 flex items-center gap-2">
          {activeStep === 1 ? (
            <>
              <a
                href={directWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 text-xs font-bold text-[#08766b] inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <WhatsAppBrandIcon size={17} />
                <span>واتساب</span>
              </a>
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="flex-1 h-11 rounded-xl bg-[#FF5900] active:bg-[#b83f00] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>المتابعة للبيانات</span>
                <ArrowLeft size={15} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit(undefined, { openWhatsapp: true })}
                className="h-11 px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 active:bg-emerald-100 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#08766b] shrink-0 cursor-pointer disabled:opacity-60"
              >
                <WhatsAppBrandIcon size={17} />
                <span>واتساب</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="flex-1 h-11 rounded-xl bg-[#FF5900] active:bg-[#b83f00] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {submitting ? <RefreshCw size={14} className="animate-spin" /> : null}
                <span>{submitting ? 'جارٍ الإرسال…' : 'التقديم الآن'}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default CareersPage;
