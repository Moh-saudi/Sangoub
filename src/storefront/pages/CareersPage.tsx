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
      email,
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
        if (
          apiErr?.message &&
          (apiErr.message.includes('رقم') || apiErr.message.includes('يرجى'))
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
        email,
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
      className="min-h-screen bg-[#F8FAFC] text-[#0F172A] font-['Tajawal'] pb-24 sm:pb-14"
      dir="rtl"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {/* Top Navigation Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:border-[#FF5900] hover:text-[#FF5900] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007d92]"
          >
            <ArrowRight size={15} />
            <span>العودة للمتجر</span>
          </button>

          <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-full bg-emerald-50 text-[#08766b] border border-emerald-200">
            <ShieldCheck size={14} className="text-[#08766b]" />
            <span>حفظ فوري بالإدارة والواتساب</span>
          </span>
        </div>

        {/* Centered Light Editorial Hero */}
        <header className="text-center max-w-3xl mx-auto space-y-2.5 pt-1">
          <h1 className="text-3xl sm:text-5xl font-black text-[#0F172A] font-['Cairo'] tracking-tight leading-[1.18] m-0">
            ابنِ مستقبلك المهني مع سنجوب
          </h1>
          <p className="text-sm sm:text-base text-[#64748B] leading-relaxed m-0">
            انضم في ثلاث خطوات واضحة إلى فريقنا في العاصمة الإدارية الجديدة والحي الحكومي
            وزهرة العاصمة وبدر وحدائق العاصمة.
          </p>
        </header>

        {/* Interactive 3-Step Progress Stepper */}
        <nav
          aria-label="خطوات التقديم"
          className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-2xl p-2 grid grid-cols-1 sm:grid-cols-3 gap-2"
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
                className={`flex items-center gap-3 px-4 py-3 rounded-xl text-right transition-colors ${
                  isCurrent
                    ? 'bg-[#fff0e7] border border-orange-200'
                    : isCompleted
                      ? 'bg-emerald-50/70 border border-emerald-200'
                      : 'bg-transparent border border-transparent hover:bg-slate-50'
                } ${canClick ? 'cursor-pointer' : 'cursor-default'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007d92]`}
              >
                <span
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 font-['Cairo'] text-sm font-black tabular-nums ${
                    isCurrent
                      ? 'bg-[#FF5900] text-white'
                      : isCompleted
                        ? 'bg-[#08766b] text-white'
                        : 'bg-slate-100 text-[#64748B]'
                  }`}
                >
                  {isCompleted ? <Check size={15} /> : step.number}
                </span>
                <span className="min-w-0">
                  <strong className="block font-['Cairo'] text-sm font-extrabold text-[#0F172A] leading-tight">
                    {step.title}
                  </strong>
                  <span className="block text-xs text-[#64748B] mt-0.5 truncate">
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
            className="max-w-2xl mx-auto bg-white rounded-3xl border border-emerald-200 p-6 sm:p-10 text-center space-y-5"
          >
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-[#08766b] flex items-center justify-center mx-auto border border-emerald-200">
              <CheckCircle2 size={32} />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-black text-[#0F172A] font-['Cairo'] m-0">
                تم إرسال طلبك إلى لوحة الإدارة بنجاح
              </h2>
              <p className="text-sm text-[#64748B] m-0">
                الوظيفة: <strong className="text-[#0F172A]">{submittedRecord.jobTitle}</strong>
                {' · '}
                <span>{submittedRecord.department}</span>
              </p>
              <p className="text-xs sm:text-sm text-[#64748B] m-0">
                مناطق العمل: <strong className="text-[#0F172A]">{submittedRecord.areasLabel}</strong>
              </p>
            </div>

            <div className="inline-flex items-center gap-2 rounded-xl bg-[#F8FAFC] border border-slate-200 px-3.5 py-2 text-xs">
              <span className="text-[#64748B] font-bold">رقم الطلب:</span>
              <span dir="ltr" className="font-mono font-bold text-[#0F172A] tabular-nums">
                {submittedRecord.id}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyJobId()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[#0F172A] font-bold cursor-pointer transition-colors"
              >
                {copiedId ? <Check size={12} className="text-[#08766b]" /> : <Copy size={12} />}
                <span>{copiedId ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <a
                href={submittedRecord.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto h-12 px-6 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2.5 transition-colors"
              >
                <WhatsAppBrandIcon size={20} />
                <span>إرسال نسخة الطلب على واتساب الآن</span>
              </a>

              <button
                type="button"
                onClick={handleReset}
                className="w-full sm:w-auto h-12 px-5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-[#0F172A] text-sm font-bold cursor-pointer transition-colors"
              >
                تقديم طلب جديد
              </button>
            </div>
          </section>
        ) : activeStep === 1 ? (
          /* STEP 1: Equal-Weight 7-Role Selection */
          <section
            aria-labelledby="step-1-heading"
            className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="step-1-heading"
                className="text-lg sm:text-xl font-black text-[#0F172A] font-['Cairo'] m-0"
              >
                الخطوة 1: اختر الوظيفة المناسبة لك
              </h2>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#08766b] bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full">
                <span>التقديم متاح الآن عبر الإدارة والواتساب</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {JOB_ROLES.map((role) => {
                const Icon = ROLE_ICONS[role.id];
                const isSelected = selectedRoleId === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedRoleId(role.id)}
                    className={`rounded-2xl border p-4 text-right transition-colors cursor-pointer flex flex-col justify-between gap-3 min-h-[156px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007d92] ${
                      isSelected
                        ? 'bg-[#fff0e7] border-[#FF5900]'
                        : 'bg-[#F8FAFC] border-slate-200 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                          isSelected
                            ? 'bg-[#FF5900] border-[#FF5900] text-white'
                            : 'bg-white border-slate-200 text-[#0F172A]'
                        }`}
                      >
                        <Icon size={18} />
                      </span>

                      <span className="inline-flex items-center gap-1.5">
                        <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[#64748B]">
                          {role.workType}
                        </span>
                        {isSelected && (
                          <span
                            className="w-5 h-5 rounded-full bg-[#FF5900] text-white flex items-center justify-center"
                            aria-hidden="true"
                          >
                            <Check size={12} />
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h3 className="text-base font-extrabold text-[#0F172A] font-['Cairo'] m-0 leading-snug">
                        {role.title}
                      </h3>
                      <p className="text-xs font-bold text-[#64748B] m-0">{role.department}</p>
                      <p className="text-xs text-[#475569] m-0 leading-relaxed pt-0.5">
                        {role.summary}
                      </p>
                    </div>
                  </button>
                );
              })}

              {/* Live Summary Tile (8th slot balancing the 4x2 grid) */}
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-4 flex flex-col justify-between gap-3 min-h-[156px]">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-slate-100 text-[#0F172A] flex items-center justify-center shrink-0">
                      <ActiveRoleIcon size={16} />
                    </span>
                    <div className="min-w-0">
                      <strong className="block text-sm font-black text-[#0F172A] font-['Cairo'] truncate">
                        اختيارك: {activeRole.title}
                      </strong>
                      <span className="block text-xs text-[#64748B] truncate">
                        {activeRole.department}
                      </span>
                    </div>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#475569] leading-relaxed m-0 pr-0 list-none">
                    {activeRole.responsibilities.map((item) => (
                      <li key={item} className="flex items-start gap-1.5">
                        <Check size={13} className="text-[#08766b] shrink-0 mt-1" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="text-xs font-bold text-[#08766b] m-0 pt-2 border-t border-slate-100">
                  تستغرق الاستمارة أقل من دقيقة
                </p>
              </div>
            </div>

            <div className="hidden sm:flex items-center justify-between gap-4 pt-5 border-t border-slate-100">
              <p className="text-sm text-[#64748B] m-0">
                الخطوة التالية:{' '}
                <strong className="text-[#0F172A]">
                  اختيار مناطق العمل (من أصل 9 مناطق) وإدخال بياناتك
                </strong>
              </p>

              <div className="flex items-center gap-2.5 shrink-0">
                <a
                  href={directWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 px-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-[#08766b] inline-flex items-center gap-2 transition-colors"
                >
                  <WhatsAppBrandIcon size={18} />
                  <span>تواصل واتساب</span>
                </a>
                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="h-11 px-6 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span>المتابعة للبيانات</span>
                  <ArrowLeft size={16} />
                </button>
              </div>
            </div>
          </section>
        ) : (
          /* STEP 2: Service Areas + Applicant Details + Submission */
          <form
            ref={formRef}
            onSubmit={(e) => void handleSubmit(e)}
            className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-8 space-y-6"
            noValidate
          >
            {/* Selected Role Summary Strip */}
            <div className="flex flex-wrap items-start justify-between gap-3 pb-5 border-b border-slate-100">
              <div className="flex items-start gap-3">
                <span className="w-11 h-11 rounded-xl bg-[#fff0e7] border border-orange-200 text-[#FF5900] flex items-center justify-center shrink-0">
                  <ActiveRoleIcon size={20} />
                </span>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg sm:text-xl font-black text-[#0F172A] font-['Cairo'] m-0">
                      التقديم على: {activeRole.title}
                    </h2>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-[#475569]">
                      {activeRole.department}
                    </span>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#fff0e7] text-[#b83f00]">
                      {activeRole.workType}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#64748B] m-0">{activeRole.summary}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => goToStep(1)}
                className="h-9 px-3.5 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ArrowRight size={14} />
                <span>تغيير الوظيفة</span>
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-bold flex items-center gap-2.5"
              >
                <AlertTriangle size={17} className="shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Multi-Select Service Areas */}
            <div ref={areasRef} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] font-['Cairo'] m-0">
                    مناطق العمل المناسبة لك (اختيار متعدد)
                  </h3>
                  <p className="text-xs text-[#64748B] m-0 mt-0.5">
                    اختر منطقة واحدة أو أكثر من مناطق التغطية الحالية.
                  </p>
                </div>

                <div className="flex items-center gap-2 text-xs font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-[#0F172A] tabular-nums">
                    تم اختيار {preferredAreas.length} من {SERVICE_AREAS.length}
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
                      ? 'إلغاء تحديد الكل'
                      : 'تحديد الكل'}
                  </button>
                </div>
              </div>

              <div
                className={`flex flex-wrap gap-2 rounded-2xl p-1 -m-1 ${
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
                      className={`h-10 px-3.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                        selected
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-[#F8FAFC] text-[#334155] border-slate-200 hover:border-slate-300 hover:bg-white'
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
            </div>

            {/* Courier-only inline options */}
            {activeRole.isCourier && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#fff0e7]/70 border border-orange-200 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[#0F172A]">
                    وسيلة التوصيل المتوفرة لديك
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {VEHICLE_OPTIONS.map((v) => {
                      const active = vehicleType === v.value;
                      return (
                        <button
                          key={v.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setVehicleType(v.value)}
                          className={`h-10 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#FF5900] text-white border-[#FF5900]'
                              : 'bg-white text-[#334155] border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {v.value === 'car' ? <Car size={14} /> : <Bike size={14} />}
                          <span>{v.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[#0F172A]">
                    هل يتوفر معك صندوق توصيل؟
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={hasThermalBox}
                      onClick={() => setHasThermalBox(true)}
                      className={`h-10 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        hasThermalBox
                          ? 'bg-[#08766b] text-white border-[#08766b]'
                          : 'bg-white text-[#334155] border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <ClipboardCheck size={14} />
                      <span>نعم، معي صندوق</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={!hasThermalBox}
                      onClick={() => setHasThermalBox(false)}
                      className={`h-10 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
            <div className="space-y-3 pt-1">
              <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] font-['Cairo'] m-0">
                بيانات المتقدم
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm">
                <div>
                  <label
                    htmlFor="careers-name"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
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
                    className={`w-full h-11 px-3.5 bg-[#F8FAFC] border rounded-xl font-medium text-[#0F172A] focus:outline-none focus:bg-white transition-colors ${
                      errorField === 'applicantName'
                        ? 'border-rose-400 focus:border-rose-500'
                        : 'border-slate-200 focus:border-[#FF5900]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-phone"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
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
                    className={`w-full h-11 px-3.5 bg-[#F8FAFC] border rounded-xl font-bold tabular-nums text-[#0F172A] text-left focus:outline-none focus:bg-white transition-colors ${
                      errorField === 'phone'
                        ? 'border-rose-400 focus:border-rose-500'
                        : 'border-slate-200 focus:border-[#FF5900]'
                    }`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-experience"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    سنوات الخبرة
                  </label>
                  <select
                    id="careers-experience"
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-[#0F172A] focus:outline-none focus:border-[#FF5900] focus:bg-white cursor-pointer"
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
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    عنوان السكن الحالي
                  </label>
                  <input
                    id="careers-residence"
                    type="text"
                    value={residenceArea}
                    onChange={(e) => setResidenceArea(e.target.value)}
                    placeholder="مثال: مدينة بدر - الحي الأول"
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-[#0F172A] focus:outline-none focus:border-[#FF5900] focus:bg-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-email"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    البريد الإلكتروني (اختياري)
                  </label>
                  <input
                    id="careers-email"
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-11 px-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-[#0F172A] text-left focus:outline-none focus:border-[#FF5900] focus:bg-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="careers-cv"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    السيرة الذاتية CV (اختياري)
                  </label>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="careers-cv"
                      className="flex-1 h-11 px-3.5 rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] hover:border-[#FF5900] text-[#334155] text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Upload size={15} className="text-[#FF5900] shrink-0" />
                        <span className="truncate">
                          {cvFileName ? cvFileName : 'رفع السيرة الذاتية (PDF أو صورة حتى 1.5 MB)'}
                        </span>
                      </span>
                      <Paperclip size={14} className="text-slate-400 shrink-0" />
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
                        className="h-11 w-11 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  {cvError && (
                    <p className="text-xs text-rose-700 font-bold mt-1 m-0">{cvError}</p>
                  )}
                  {cvFileName && !cvError && (
                    <p className="text-xs text-[#08766b] font-bold mt-1 m-0 flex items-center gap-1">
                      <FileText size={13} />
                      <span>تم إرفاق: {cvFileName}</span>
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="careers-summary"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    ملاحظات أو نبذة إضافية (اختياري)
                  </label>
                  <textarea
                    id="careers-summary"
                    rows={3}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="اكتب أي تفاصيل عن خبرتك السابقة أو المواعيد المناسبة لك..."
                    className="w-full p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl font-medium text-[#0F172A] focus:outline-none focus:border-[#FF5900] focus:bg-white resize-none"
                  />
                </div>
              </div>
            </div>

            {/* Desktop Submit Row */}
            <div className="hidden sm:flex pt-5 border-t border-slate-100 items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => goToStep(1)}
                  className="h-11 px-4 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ArrowRight size={14} />
                  <span>السابق</span>
                </button>
                <p className="text-xs text-[#64748B] m-0">
                  يصل الطلب مباشرةً إلى لوحة الإدارة مع رقم مرجعي وإمكانية الإرسال عبر واتساب.
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit(undefined, { openWhatsapp: true })}
                  className="h-11 px-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 inline-flex items-center gap-2 text-xs font-bold text-[#08766b] cursor-pointer transition-colors disabled:opacity-60"
                  title="إرسال البيانات إلى مسؤول التوظيف على واتساب (01029613338)"
                >
                  <WhatsAppBrandIcon size={18} />
                  <span>إرسال واتساب</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-11 px-7 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {submitting ? <RefreshCw size={15} className="animate-spin" /> : null}
                  <span>{submitting ? 'جارٍ الإرسال…' : 'التقديم الآن'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Sticky Mobile CTA Bar */}
      {!submittedRecord && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 px-4 py-2.5 flex items-center gap-2.5">
          {activeStep === 1 ? (
            <>
              <a
                href={directWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 text-xs font-bold text-[#08766b] inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <WhatsAppBrandIcon size={18} />
                <span>واتساب</span>
              </a>
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="flex-1 h-11 rounded-xl bg-[#FF5900] active:bg-[#b83f00] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>المتابعة للبيانات</span>
                <ArrowLeft size={16} />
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
                <WhatsAppBrandIcon size={18} />
                <span>واتساب</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="flex-1 h-11 rounded-xl bg-[#FF5900] active:bg-[#b83f00] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submitting ? <RefreshCw size={15} className="animate-spin" /> : null}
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
