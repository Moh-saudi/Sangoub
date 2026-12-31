export type JobRoleId =
  | 'courier'
  | 'accountant'
  | 'sales'
  | 'merchant_relations'
  | 'courier_supervisor'
  | 'area_supervisor'
  | 'product_prep';

export type CourierVehicleType = 'motorcycle' | 'car' | 'bicycle';

export interface JobRoleOption {
  id: JobRoleId;
  title: string;
  department: string;
  summary: string;
  responsibilities: readonly [string, string];
  workType: string;
  isCourier?: boolean;
}

export interface HiringStep {
  number: 1 | 2 | 3;
  title: string;
  subtitle: string;
}

export interface VehicleOption {
  value: CourierVehicleType;
  label: string;
}

export const WHATSAPP_NUMBER = '201029613338';

export const JOB_ROLES: readonly JobRoleOption[] = [
  {
    id: 'courier',
    title: 'مندوب توصيل',
    department: 'التشغيل والتوصيل',
    summary: 'توصيل الطلبات بالموتوسيكل أو السيارة أو العجلة.',
    responsibilities: [
      'استلام الطلبات من المتاجر وتسليمها للعملاء في الموعد المحدد.',
      'متابعة حالة الطلب والموقع عبر تطبيق المندوب والتواصل الواضح.',
    ],
    workType: 'ميداني',
    isCourier: true,
  },
  {
    id: 'accountant',
    title: 'محاسب',
    department: 'المالية والحسابات',
    summary: 'مراجعة التسويات اليومية وإقفال الحسابات.',
    responsibilities: [
      'تدقيق تسويات المتاجر والمناديب ومطابقة المبالغ اليومية.',
      'إعداد تقارير الإقفال والمتابعة المالية الدقيقة مع الإدارة.',
    ],
    workType: 'مكتبي / إداري',
  },
  {
    id: 'sales',
    title: 'مبيعات',
    department: 'المبيعات والنمو',
    summary: 'التوسع في قاعدة العملاء والتعاقدات الجديدة.',
    responsibilities: [
      'التواصل مع العملاء والشركات الجديدة للتعريف بخدمات سنجوب.',
      'متابعة فرص النمو وإغلاق التعاقدات ضمن مناطق التغطية.',
    ],
    workType: 'ميداني / مبيعات',
  },
  {
    id: 'merchant_relations',
    title: 'علاقات تجار',
    department: 'الشراكات والتجار',
    summary: 'ضم المتاجر والمطاعم ومتابعة جودة التشغيل.',
    responsibilities: [
      'ضم المطاعم والمتاجر وتنسيق تجهيز القوائم والأسعار.',
      'متابعة جودة التنفيذ والرد على استفسارات الشركاء.',
    ],
    workType: 'ميداني / شراكات',
  },
  {
    id: 'courier_supervisor',
    title: 'مشرف مناديب',
    department: 'إدارة الأسطول',
    summary: 'متابعة التزام المناديب وتوزيع الورديات.',
    responsibilities: [
      'توزيع الورديات ومتابعة حضور والتزام المناديب يوميًا.',
      'التدخل السريع لحل أي معوقات أثناء تنفيذ الطلبات.',
    ],
    workType: 'تشغيلي / إشراف',
  },
  {
    id: 'area_supervisor',
    title: 'مشرف منطقة',
    department: 'إدارة المناطق',
    summary: 'الإشراف الميداني الكامل على تشغيل المنطقة.',
    responsibilities: [
      'متابعة جودة الخدمة وسرعة التوصيل داخل نطاق المنطقة.',
      'التنسيق اليومي بين المتاجر والمناديب والإدارة المركزية.',
    ],
    workType: 'ميداني / إشراف',
  },
  {
    id: 'product_prep',
    title: 'تحضير منتجات',
    department: 'التجهيز والمخازن',
    summary: 'تجهيز وتغليف الطلبات ومراجعة الأصناف.',
    responsibilities: [
      'تجميع الأصناف والتأكد من دقتها وجودة التغليف قبل التسليم.',
      'مراجعة جاهزية الطلب لتسريع الاستلام دون أخطاء.',
    ],
    workType: 'تشغيلي / تجهيز',
  },
] as const;

export const SERVICE_AREAS: readonly string[] = [
  'زهرة العاصمة',
  'بدر',
  'حدائق العاصمة',
  'كمبوند نور',
  'كمبوند مدينة مصر',
  'العاصمة الإدارية - R3',
  'العاصمة الإدارية - R5',
  'الأحياء السكنية',
  'الحي الحكومي',
] as const;

export const EXPERIENCE_OPTIONS: readonly string[] = [
  'بدون خبرة / مبتدئ',
  'أقل من سنة',
  '1 - 3 سنوات',
  '3 - 5 سنوات',
  'أكثر من 5 سنوات',
] as const;

export const VEHICLE_OPTIONS: readonly VehicleOption[] = [
  { value: 'motorcycle', label: 'موتوسيكل' },
  { value: 'car', label: 'سيارة' },
  { value: 'bicycle', label: 'عجلة' },
] as const;

export const HIRING_STEPS: readonly HiringStep[] = [
  {
    number: 1,
    title: 'اختيار الوظيفة',
    subtitle: '7 وظائف متاحة بالتساوي',
  },
  {
    number: 2,
    title: 'مناطق العمل والبيانات',
    subtitle: 'الاسم والهاتف والسيرة الاختيارية',
  },
  {
    number: 3,
    title: 'تأكيد الإدارة والواتساب',
    subtitle: 'حفظ فوري وتواصل مباشر',
  },
] as const;

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BLOCKED_EMAIL_DOMAINS = ['.local', '.invalid', '.example'];

export function generateJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const num = 100000 + (arr[0] % 900000);
    return `JOB-${num}`;
  }
  const num = 100000 + Math.floor(Math.random() * 900000);
  return `JOB-${num}`;
}

export function normalizeOfficialEmail(raw: string): string | null {
  const email = String(raw || '').trim().toLowerCase();
  if (!email || email.length > 254 || !VALID_EMAIL_RE.test(email)) return null;
  const domain = email.slice(email.lastIndexOf('@') + 1);
  if (BLOCKED_EMAIL_DOMAINS.some((suffix) => domain.endsWith(suffix))) return null;
  return email;
}

export function normalizeEgyptianMobile(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  const match = /^(?:\+20|0)?(1[0125][0-9]{8})$/.exec(trimmed);
  if (!match) return null;
  if (trimmed.startsWith('+20') || trimmed.length === 11 || trimmed.length === 10) {
    return `0${match[1]}`;
  }
  return null;
}

export type JobApplicationValidationField =
  | 'applicantName'
  | 'phone'
  | 'email'
  | 'preferredAreas';

export interface JobApplicationValidationInput {
  applicantName: string;
  phone: string;
  email: string;
  preferredAreas: readonly string[];
}

export type JobApplicationValidationResult =
  | { ok: true; normalizedPhone: string; normalizedEmail: string; areasLabel: string }
  | { ok: false; error: string; field: JobApplicationValidationField };

export function validateJobApplicationInput(
  input: JobApplicationValidationInput
): JobApplicationValidationResult {
  const trimmedName = input.applicantName.trim();
  if (!trimmedName) {
    return {
      ok: false,
      field: 'applicantName',
      error: 'يرجى كتابة الاسم بالكامل.',
    };
  }

  const rawPhone = input.phone.trim();
  const normalizedPhone = normalizeEgyptianMobile(rawPhone);
  if (!normalizedPhone || rawPhone.replace(/\D/g, '').length < 10) {
    return {
      ok: false,
      field: 'phone',
      error:
        'يرجى إدخال رقم موبايل مصري صحيح مكون من 11 رقمًا (يبدأ بـ 010 أو 011 أو 012 أو 015).',
    };
  }

  const normalizedEmail = normalizeOfficialEmail(input.email);
  if (!normalizedEmail) {
    return {
      ok: false,
      field: 'email',
      error: 'يرجى إدخال بريد إلكتروني صحيح للتواصل الرسمي (مثال: name@gmail.com).',
    };
  }

  const cleanAreas = input.preferredAreas.map((a) => a.trim()).filter(Boolean);
  if (cleanAreas.length === 0) {
    return {
      ok: false,
      field: 'preferredAreas',
      error: 'يرجى اختيار منطقة عمل واحدة على الأقل.',
    };
  }

  return {
    ok: true,
    normalizedPhone,
    normalizedEmail,
    areasLabel: cleanAreas.join('، '),
  };
}

export interface JobApplicationBuildInput {
  id: string;
  role: JobRoleOption;
  applicantName: string;
  normalizedPhone: string;
  email: string;
  experienceYears: string;
  residenceArea: string;
  preferredAreas: readonly string[];
  areasLabel: string;
  summary: string;
  cvFileName?: string;
  cvUrl?: string;
  vehicleType?: CourierVehicleType;
  hasThermalBox?: boolean;
}

export function buildJobApplicationPayload(
  input: JobApplicationBuildInput
): Record<string, string | boolean | string[]> {
  const trimmedResidence = input.residenceArea.trim();
  const cleanAreas = input.preferredAreas.map((a) => a.trim()).filter(Boolean);
  const payload: Record<string, string | boolean | string[]> = {
    id: input.id,
    jobTitle: input.role.title,
    department: input.role.department,
    applicantName: input.applicantName.trim(),
    phone: input.normalizedPhone,
    email: input.email.trim().toLowerCase(),
    experienceYears: input.experienceYears,
    residenceArea: trimmedResidence || input.areasLabel,
    preferredArea: input.areasLabel,
    preferredAreas: cleanAreas,
    summary: input.summary.trim(),
  };

  if (input.cvFileName) {
    payload.cvFileName = input.cvFileName;
    if (input.cvUrl) {
      payload.cvUrl = input.cvUrl;
    }
  }

  if (input.role.isCourier) {
    payload.vehicleType = input.vehicleType || 'motorcycle';
    payload.hasThermalBox = Boolean(input.hasThermalBox);
  }

  return payload;
}

export function vehicleDisplayLabel(vehicleType: CourierVehicleType): string {
  if (vehicleType === 'car') return 'سيارة';
  if (vehicleType === 'bicycle') return 'عجلة (دراجة)';
  return 'موتوسيكل';
}

export function buildCareersWhatsappUrl(
  input: Omit<JobApplicationBuildInput, 'cvUrl'>
): string {
  const lines = [
    'مرحبًا إدارة سنجوب، تم إرسال طلب توظيف جديد:',
    `رقم الطلب: ${input.id}`,
    `الوظيفة: ${input.role.title} (${input.role.department})`,
    `مناطق العمل المختارة: ${input.areasLabel}`,
    ...(input.role.isCourier
      ? [
          `وسيلة التوصيل: ${vehicleDisplayLabel(input.vehicleType || 'motorcycle')}`,
          `صندوق التوصيل: ${input.hasThermalBox ? 'نعم، متوفر معي صندوق' : 'لا، بدون صندوق'}`,
        ]
      : []),
    `الاسم: ${input.applicantName.trim()}`,
    `رقم الهاتف: ${input.normalizedPhone}`,
    ...(input.email.trim() ? [`البريد الإلكتروني: ${input.email.trim().toLowerCase()}`] : []),
    `الخبرة: ${input.experienceYears}`,
    ...(input.residenceArea.trim() ? [`السكن الحالي: ${input.residenceArea.trim()}`] : []),
    ...(input.cvFileName ? [`السيرة الذاتية: مرفقة (${input.cvFileName})`] : []),
    ...(input.summary.trim() ? [`ملاحظات: ${input.summary.trim()}`] : []),
  ];

  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
}
