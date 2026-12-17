export type AdminStaffDuty = 'super_admin' | 'call_center' | 'accountant';
export type CallConfirmStatus =
  | 'pending'
  | 'in_progress'
  | 'confirmed'
  | 'no_answer'
  | 'cancelled_by_customer';
export type CallFollowupStatus = 'pending' | 'completed' | 'no_answer' | 'skipped';
export type CallTargetType = 'customer' | 'merchant' | 'courier';
export type CallChannel = 'phone_call' | 'whatsapp';
export type CallStage = 'confirmation' | 'operations' | 'followup';
export type CallOutcome = 'answered' | 'no_answer' | 'busy' | 'whatsapp_sent' | 'issue_reported';

export interface OrderCallTask {
  orderId: string;
  assignedAgentId?: string | null;
  assignedAgentName?: string | null;
  assignedAt?: string | null;
  confirmStatus: CallConfirmStatus;
  addressVerified: boolean;
  itemsVerified: boolean;
  amountVerified: boolean;
  paymentVerified: boolean;
  confirmAttempts: number;
  confirmedBy?: string | null;
  confirmedByName?: string | null;
  confirmedAt?: string | null;
  confirmNotes?: string | null;
  followupStatus: CallFollowupStatus;
  serviceRating?: number | null;
  courierRating?: number | null;
  orderRating?: number | null;
  issueCategory?: string | null;
  needsEscalation: boolean;
  escalationResolved: boolean;
  followupAttempts: number;
  followupBy?: string | null;
  followupByName?: string | null;
  followupAt?: string | null;
  followupNotes?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CallInteraction {
  id: string;
  orderId: string;
  agentId?: string | null;
  agentName: string;
  targetType: CallTargetType;
  targetName?: string | null;
  targetPhone?: string | null;
  channel: CallChannel;
  stage: CallStage;
  outcome: CallOutcome;
  templateKey?: string | null;
  messagePreview?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface CallTemplate {
  id: string;
  key: string;
  title: string;
  targetType: CallTargetType;
  stage: CallStage;
  body: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt?: string | null;
}

export interface CallCenterAgent {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  staffDuty: AdminStaffDuty;
  isCallCenter: boolean;
}

export interface CallTemplateVars {
  customerName?: string;
  orderNumber?: string;
  amount?: string;
  address?: string;
  storeName?: string;
  courierName?: string;
  paymentMethod?: string;
}

export const CALL_TEMPLATE_PLACEHOLDERS = [
  '{العميل}',
  '{رقم_الطلب}',
  '{المبلغ}',
  '{العنوان}',
  '{المتجر}',
  '{المندوب}',
  '{طريقة_الدفع}',
] as const;

export const DEFAULT_CALL_CENTER_TEMPLATES: CallTemplate[] = [
  {
    id: 'default-cust-confirm',
    key: 'cust_confirm_order',
    title: 'تأكيد الطلب والعنوان',
    targetType: 'customer',
    stage: 'confirmation',
    body: 'أهلاً بحضرتك يا {العميل}، معاك فريق سنجوب لتكنولوجيا التوصيل بخصوص طلب رقم {رقم_الطلب} من {المتجر} بقيمة {المبلغ} ({طريقة_الدفع}). نرجو تأكيد العنوان: {العنوان}.',
    sortOrder: 10,
    isActive: true,
  },
  {
    id: 'default-cust-transfer',
    key: 'cust_transfer_review',
    title: 'مراجعة التحويل المالي / إنستاباي',
    targetType: 'customer',
    stage: 'confirmation',
    body: 'أهلاً {العميل}، معاك فريق سنجوب لتكنولوجيا التوصيل بخصوص طلبك رقم {رقم_الطلب} بقيمة {المبلغ} ({طريقة_الدفع}). يرجى إرسال صورة إيصال التحويل أو الرقم المرجعي لتأكيد السداد واستمرار التحضير.',
    sortOrder: 20,
    isActive: true,
  },
  {
    id: 'default-cust-way',
    key: 'cust_on_the_way',
    title: 'الطلب في الطريق مع المندوب',
    targetType: 'customer',
    stage: 'operations',
    body: 'سنجوب لتكنولوجيا التوصيل: طلبك رقم {رقم_الطلب} خرج الآن من {المتجر} مع الكابتن {المندوب} وفي طريقه إليك على {العنوان}. الإجمالي: {المبلغ}.',
    sortOrder: 30,
    isActive: true,
  },
  {
    id: 'default-cust-followup',
    key: 'cust_followup_rating',
    title: 'متابعة ما بعد التسليم والتقييم',
    targetType: 'customer',
    stage: 'followup',
    body: 'أهلاً {العميل}، معاك فريق سنجوب لتكنولوجيا التوصيل. نتمنى يكون طلبك رقم {رقم_الطلب} من {المتجر} وصل على أكمل وجه، ويسعدنا تقييمك للخدمة والمندوب {المندوب} وجودة الطلب.',
    sortOrder: 40,
    isActive: true,
  },
  {
    id: 'default-merchant-confirm',
    key: 'merchant_confirm_prep',
    title: 'تأكيد استلام وتجهيز الطلب',
    targetType: 'merchant',
    stage: 'confirmation',
    body: 'أهلاً فريق {المتجر}، معكم فريق سنجوب لتكنولوجيا التوصيل. يرجى تأكيد استلام وبدء تجهيز طلب رقم {رقم_الطلب} للعميل {العميل} بقيمة {المبلغ}.',
    sortOrder: 50,
    isActive: true,
  },
  {
    id: 'default-merchant-delay',
    key: 'merchant_prep_delay',
    title: 'استعجال وتأكيد الجاهزية',
    targetType: 'merchant',
    stage: 'operations',
    body: 'متابعة من سنجوب لتكنولوجيا التوصيل بخصوص طلب رقم {رقم_الطلب} من {المتجر}: هل الطلب جاهز للاستلام لأن الكابتن في طريقه إليكم؟',
    sortOrder: 60,
    isActive: true,
  },
  {
    id: 'default-courier-pickup',
    key: 'courier_pickup_details',
    title: 'بيانات الاستلام وعنوان العميل',
    targetType: 'courier',
    stage: 'operations',
    body: 'سنجوب لتكنولوجيا التوصيل — كابتن {المندوب}، بخصوص طلب رقم {رقم_الطلب} من {المتجر} إلى {العميل} ({العنوان}) — المطلوب تحصيله: {المبلغ} ({طريقة_الدفع}).',
    sortOrder: 70,
    isActive: true,
  },
  {
    id: 'default-courier-delivery',
    key: 'courier_delivery_check',
    title: 'متابعة التسليم والتحصيل',
    targetType: 'courier',
    stage: 'operations',
    body: 'سنجوب لتكنولوجيا التوصيل — كابتن {المندوب}، نتابع معك تسليم طلب رقم {رقم_الطلب} للعميل {العميل} وتأكيد التحصيل ({المبلغ}). طمّنّا عند الوصول.',
    sortOrder: 80,
    isActive: true,
  },
];

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeAsciiDigits(input: string): string {
  return String(input || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
}

export function normalizeEgyptPhoneForWhatsApp(phone?: string | null): string {
  const digits = normalizeAsciiDigits(String(phone || '')).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0020')) return digits.slice(2);
  if (digits.startsWith('20') && digits.length >= 12) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `2${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `20${digits}`;
  if (digits.startsWith('0')) return `20${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppUrl(phone?: string | null, text = ''): string {
  const normalized = normalizeEgyptPhoneForWhatsApp(phone);
  if (!normalized) return '';
  const query = text.trim() ? `?text=${encodeURIComponent(text.trim())}` : '';
  return `https://wa.me/${normalized}${query}`;
}

export function isMeaningfulAddressPart(value?: string | null): boolean {
  const clean = String(value || '').trim();
  if (!clean) return false;
  return !['غير محدد', '-', '—', 'none', 'null', 'undefined', 'n/a'].includes(clean.toLowerCase());
}

export function formatCleanOrderAddress(parts: {
  address?: string | null;
  building?: string | null;
  floor?: string | null;
  room?: string | null;
}): string {
  const segments: string[] = [];
  if (isMeaningfulAddressPart(parts.address)) segments.push(String(parts.address).trim());
  if (isMeaningfulAddressPart(parts.building)) segments.push(`مبنى ${String(parts.building).trim()}`);
  if (isMeaningfulAddressPart(parts.floor)) segments.push(`دور ${String(parts.floor).trim()}`);
  if (isMeaningfulAddressPart(parts.room)) segments.push(`غرفة/شقة ${String(parts.room).trim()}`);
  return segments.join(' - ') || 'العنوان المسجل';
}

export function buildTelUrl(phone?: string | null): string {
  const cleaned = normalizeAsciiDigits(String(phone || '')).replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  return `tel:${cleaned}`;
}

export function renderCallTemplate(body: string, vars: CallTemplateVars): string {
  const replacements: Record<string, string> = {
    '{العميل}': vars.customerName?.trim() || 'العميل',
    '{رقم_الطلب}': vars.orderNumber?.trim() || '-',
    '{المبلغ}': vars.amount?.trim() || '-',
    '{العنوان}': vars.address?.trim() || 'العنوان المسجل',
    '{المتجر}': vars.storeName?.trim() || 'المتجر',
    '{المندوب}': vars.courierName?.trim() || 'المندوب',
    '{طريقة_الدفع}': vars.paymentMethod?.trim() || 'الدفع المحدد',
  };
  return String(body || '').replace(
    /\{(العميل|رقم_الطلب|المبلغ|العنوان|المتجر|المندوب|طريقة_الدفع)\}/g,
    (token) => replacements[token] ?? token
  );
}

export function distributeOrdersRoundRobin(
  orderIds: string[],
  agents: Array<{ id: string; name: string; currentLoad: number }>
): Array<{ orderId: string; agentId: string; agentName: string }> {
  const cleanAgents = agents
    .filter((a) => a && a.id)
    .map((a, index) => ({
      id: a.id,
      name: a.name || 'موظف كول سنتر',
      load: Number.isFinite(a.currentLoad) && a.currentLoad >= 0 ? a.currentLoad : 0,
      index,
    }));
  if (cleanAgents.length === 0 || orderIds.length === 0) return [];

  const assignments: Array<{ orderId: string; agentId: string; agentName: string }> = [];
  const seenOrders = new Set<string>();

  for (const orderId of orderIds) {
    if (!orderId || seenOrders.has(orderId)) continue;
    seenOrders.add(orderId);
    cleanAgents.sort((a, b) => a.load - b.load || a.index - b.index);
    const chosen = cleanAgents[0];
    chosen.load += 1;
    assignments.push({
      orderId,
      agentId: chosen.id,
      agentName: chosen.name,
    });
  }
  return assignments;
}

export interface MinimalOrderForKpi {
  id: string;
  orderStatus: string;
  paymentMethod?: string;
  paymentStatus?: string;
}

export interface CallCenterKpiSummary {
  pendingConfirmations: number;
  pendingTransferReviews: number;
  confirmedCount: number;
  noAnswerConfirmations: number;
  pendingFollowups: number;
  completedFollowups: number;
  openEscalations: number;
  avgServiceRating: number | null;
  avgCourierRating: number | null;
  avgOrderRating: number | null;
  totalInteractions: number;
  agentStats: Array<{
    agentId: string;
    agentName: string;
    assignedCount: number;
    confirmedCount: number;
    followupsCompleted: number;
    interactionsCount: number;
  }>;
}

function avgOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return Number((sum / values.length).toFixed(2));
}

export function computeCallCenterKpis(
  orders: MinimalOrderForKpi[],
  tasksByOrderId: Map<string, OrderCallTask>,
  interactions: CallInteraction[]
): CallCenterKpiSummary {
  let pendingConfirmations = 0;
  let pendingTransferReviews = 0;
  let confirmedCount = 0;
  let noAnswerConfirmations = 0;
  let pendingFollowups = 0;
  let completedFollowups = 0;
  let openEscalations = 0;

  const serviceRatings: number[] = [];
  const courierRatings: number[] = [];
  const orderRatings: number[] = [];

  const agentMap = new Map<
    string,
    {
      agentId: string;
      agentName: string;
      assignedCount: number;
      confirmedCount: number;
      followupsCompleted: number;
      interactionsCount: number;
    }
  >();

  const ensureAgent = (id?: string | null, name?: string | null) => {
    if (!id) return null;
    const existing = agentMap.get(id);
    if (existing) return existing;
    const created = {
      agentId: id,
      agentName: name || 'موظف كول سنتر',
      assignedCount: 0,
      confirmedCount: 0,
      followupsCompleted: 0,
      interactionsCount: 0,
    };
    agentMap.set(id, created);
    return created;
  };

  for (const order of orders) {
    const task = tasksByOrderId.get(order.id);
    const confirmStatus = task?.confirmStatus || 'pending';
    const isCancelled = order.orderStatus === 'cancelled';

    if (!isCancelled && order.orderStatus !== 'delivered') {
      if (confirmStatus === 'pending' || confirmStatus === 'in_progress') {
        pendingConfirmations += 1;
      } else if (confirmStatus === 'no_answer') {
        noAnswerConfirmations += 1;
      }
      if (
        (order.paymentMethod === 'instapay' || order.paymentMethod === 'vodafone_cash') &&
        order.paymentStatus !== 'paid'
      ) {
        pendingTransferReviews += 1;
      }
    }

    if (confirmStatus === 'confirmed') {
      confirmedCount += 1;
    }

    if (order.orderStatus === 'delivered') {
      const followupStatus = task?.followupStatus || 'pending';
      if (followupStatus === 'completed') {
        completedFollowups += 1;
      } else if (followupStatus === 'pending' || followupStatus === 'no_answer') {
        pendingFollowups += 1;
      }
    }

    if (task?.needsEscalation && !task.escalationResolved) {
      openEscalations += 1;
    }

    if (typeof task?.serviceRating === 'number' && task.serviceRating >= 1) {
      serviceRatings.push(task.serviceRating);
    }
    if (typeof task?.courierRating === 'number' && task.courierRating >= 1) {
      courierRatings.push(task.courierRating);
    }
    if (typeof task?.orderRating === 'number' && task.orderRating >= 1) {
      orderRatings.push(task.orderRating);
    }

    if (task?.assignedAgentId) {
      const row = ensureAgent(task.assignedAgentId, task.assignedAgentName);
      if (row) row.assignedCount += 1;
    }
    if (task?.confirmedBy && task.confirmStatus === 'confirmed') {
      const row = ensureAgent(task.confirmedBy, task.confirmedByName);
      if (row) row.confirmedCount += 1;
    }
    if (task?.followupBy && task.followupStatus === 'completed') {
      const row = ensureAgent(task.followupBy, task.followupByName);
      if (row) row.followupsCompleted += 1;
    }
  }

  for (const interaction of interactions) {
    if (interaction.agentId) {
      const row = ensureAgent(interaction.agentId, interaction.agentName);
      if (row) row.interactionsCount += 1;
    }
  }

  return {
    pendingConfirmations,
    pendingTransferReviews,
    confirmedCount,
    noAnswerConfirmations,
    pendingFollowups,
    completedFollowups,
    openEscalations,
    avgServiceRating: avgOrNull(serviceRatings),
    avgCourierRating: avgOrNull(courierRatings),
    avgOrderRating: avgOrNull(orderRatings),
    totalInteractions: interactions.length,
    agentStats: Array.from(agentMap.values()).sort(
      (a, b) =>
        b.confirmedCount + b.followupsCompleted - (a.confirmedCount + a.followupsCompleted) ||
        b.interactionsCount - a.interactionsCount
    ),
  };
}
