import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Headset,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Phone,
  PhoneCall,
  PhoneMissed,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Store as StoreIcon,
  Trash2,
  Truck,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { Order } from '../types';
import {
  CALL_TEMPLATE_PLACEHOLDERS,
  buildTelUrl,
  formatCleanOrderAddress,
  type CallCenterAgent,
  type CallChannel,
  type CallConfirmStatus,
  type CallFollowupStatus,
  type CallInteraction,
  type CallOutcome,
  type CallStage,
  type CallTargetType,
  type CallTemplate,
  type OrderCallTask,
  type computeCallCenterKpis,
} from '../utils/callCenter';

type CallCenterTab = 'confirmation' | 'followup' | 'logs' | 'templates';
type ConfirmFilter = 'all' | 'mine' | 'unassigned' | 'transfers' | 'no_answer' | 'confirmed';
type FollowupFilter = 'pending' | 'mine' | 'escalation' | 'completed' | 'no_answer' | 'all';
type ReportPeriod = 'today' | '7d' | '30d' | 'all';

const CONFIRM_STATUS_META: Record<
  CallConfirmStatus,
  { label: string; badgeClass: string; textClass: string }
> = {
  pending: {
    label: 'بانتظار التأكيد',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    textClass: 'text-amber-700',
  },
  in_progress: {
    label: 'جاري المتابعة',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    textClass: 'text-sky-700',
  },
  confirmed: {
    label: 'تم التأكيد',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    textClass: 'text-emerald-700',
  },
  no_answer: {
    label: 'لم يرد',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    textClass: 'text-rose-700',
  },
  cancelled_by_customer: {
    label: 'طلب إلغاء',
    badgeClass: 'bg-slate-200 text-slate-700 border-slate-300',
    textClass: 'text-slate-600',
  },
};

const FOLLOWUP_STATUS_META: Record<
  CallFollowupStatus,
  { label: string; badgeClass: string; textClass: string }
> = {
  pending: {
    label: 'بانتظار الفلواب',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    textClass: 'text-amber-700',
  },
  completed: {
    label: 'تم التقييم',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    textClass: 'text-emerald-700',
  },
  no_answer: {
    label: 'لم يرد',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    textClass: 'text-rose-700',
  },
  skipped: {
    label: 'تم التجاوز',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    textClass: 'text-slate-500',
  },
};

const ORDER_STATUS_AR: Record<string, string> = {
  pending: 'جديد',
  accepted: 'مقبول',
  preparing: 'جاري التحضير',
  ready: 'جاهز للاستلام',
  on_the_way: 'مع المندوب',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
};

const ISSUE_CATEGORIES = [
  { id: 'none', label: 'لا توجد مشكلة — ممتاز' },
  { id: 'delay', label: 'تأخير في التحضير أو التوصيل' },
  { id: 'missing_item', label: 'نقص أو خطأ في الأصناف' },
  { id: 'quality', label: 'ملاحظة على جودة أو حرارة الطلب' },
  { id: 'courier_attitude', label: 'ملاحظة على المندوب أو التعامل' },
  { id: 'payment_diff', label: 'اختلاف في الحساب أو التحويل' },
];

const TARGET_LABEL: Record<CallTargetType, string> = {
  customer: 'العميل',
  merchant: 'التاجر',
  courier: 'المندوب',
};

const STAGE_LABEL: Record<CallStage, string> = {
  confirmation: 'المكالمة الأولى',
  operations: 'متابعة التشغيل',
  followup: 'المكالمة الثانية',
};

const CHANNEL_LABEL: Record<CallChannel, string> = {
  phone_call: 'مكالمة',
  whatsapp: 'واتساب',
};

const OUTCOME_LABEL: Record<CallOutcome, string> = {
  answered: 'رد / تم التواصل',
  no_answer: 'لم يرد',
  busy: 'مشغول',
  whatsapp_sent: 'أُرسل واتساب',
  issue_reported: 'تم التصعيد',
};

function formatEGP(value: number): string {
  const num = Number(value || 0);
  if (Number.isNaN(num)) return '0 ج.م';
  return `${Number.isInteger(num) ? num : num.toFixed(2)} ج.م`;
}

function paymentMethodName(method?: string): string {
  switch (method) {
    case 'instapay':
      return 'إنستاباي';
    case 'vodafone_cash':
      return 'فودافون كاش';
    case 'geidea':
    case 'card':
      return 'بطاقة بنكية';
    case 'wallet':
      return 'محفظة سنجوب';
    default:
      return 'كاش عند الاستلام';
  }
}

function elapsedLabel(iso?: string): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'الآن';
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  return `منذ ${Math.floor(diffHr / 24)} ي`;
}


const TAB_TITLE: Record<CallCenterTab, string> = {
  confirmation: 'مكالمات التأكيد',
  followup: 'مكالمات ما بعد التسليم',
  logs: 'السجل وأداء الفريق',
  templates: 'قوالب واتساب',
};

const CONFIRM_FILTERS: ReadonlyArray<{ id: ConfirmFilter; label: string }> = [
  { id: 'all', label: 'النشطة' },
  { id: 'mine', label: 'مهامي' },
  { id: 'unassigned', label: 'غير مسندة' },
  { id: 'transfers', label: 'تحويلات' },
  { id: 'no_answer', label: 'لم يرد' },
  { id: 'confirmed', label: 'المؤكدة' },
];

const FOLLOWUP_FILTERS: ReadonlyArray<{ id: FollowupFilter; label: string }> = [
  { id: 'pending', label: 'بانتظار الاتصال' },
  { id: 'mine', label: 'مهامي' },
  { id: 'escalation', label: 'تصعيد' },
  { id: 'no_answer', label: 'لم يرد' },
  { id: 'completed', label: 'تم التقييم' },
  { id: 'all', label: 'كل المسلّمة' },
];

// Confirmation target: first contact within 5 minutes of the order.
const WAIT_TARGET_MIN = 5;
const WAIT_LATE_MIN = 15;

function minutesSince(iso?: string): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((Date.now() - ts) / 60000));
}

function waitInfo(
  iso: string | undefined,
  waiting: boolean
): { value: string; unit: string; chip: string; title: string } {
  const min = minutesSince(iso);
  if (min === null) return { value: '—', unit: '', chip: 'bg-slate-100 text-slate-500', title: '' };
  const hours = Math.floor(min / 60);
  const value = min < 60 ? String(min) : hours < 24 ? String(hours) : String(Math.floor(hours / 24));
  const unit = min < 60 ? 'دقيقة' : hours < 24 ? 'ساعة' : 'يوم';
  if (!waiting) {
    return { value, unit, chip: 'bg-slate-100 text-slate-500', title: 'عمر الطلب' };
  }
  if (min < WAIT_TARGET_MIN) {
    return { value, unit, chip: 'bg-emerald-50 text-emerald-700', title: 'ضمن وقت الاستجابة' };
  }
  if (min < WAIT_LATE_MIN) {
    return { value, unit, chip: 'bg-amber-50 text-amber-800', title: 'تجاوز 5 دقائق' };
  }
  return { value, unit, chip: 'bg-rose-600 text-white', title: 'متأخر أكثر من 15 دقيقة' };
}

function TouchStarRating({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
}) {
  return (
    <fieldset className="m-0 p-0 border-0 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <legend className="float-none w-auto m-0 p-0 text-sm font-bold text-slate-800">{label}</legend>
        <span className={`text-xs font-bold tabular-nums ${value ? 'text-slate-900' : 'text-slate-400'}`}>
          {value ? `${value} من 5` : 'بدون تقييم'}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((star) => {
          const active = typeof value === 'number' && star <= value;
          return (
            <button
              key={star}
              type="button"
              onClick={() => onChange(value === star ? null : star)}
              aria-label={`${label}: ${star} من 5`}
              aria-pressed={value === star}
              className={`h-11 rounded-xl border flex items-center justify-center ${
                active ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'
              }`}
            >
              <Star size={20} className={active ? 'fill-amber-400 text-amber-500' : 'text-slate-300'} />
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export interface CallCenterMobileViewProps {
  activeTab: CallCenterTab;
  setActiveTab: (tab: CallCenterTab) => void;
  loading: boolean;
  busyAction: boolean;
  schemaReady: boolean;
  canManageTeam: boolean;
  callPortalUrl: string;
  copiedPortalLink: boolean;
  onCopyPortalLink: () => void;
  onOpenQuickAgent: () => void;
  onOpenDistribute: () => void;
  onRefresh: () => void;
  kpis: ReturnType<typeof computeCallCenterKpis>;
  reportPeriod: ReportPeriod;
  setReportPeriod: (period: ReportPeriod) => void;
  reportKpis: ReturnType<typeof computeCallCenterKpis>;
  confirmFilter: ConfirmFilter;
  setConfirmFilter: (filter: ConfirmFilter) => void;
  followupFilter: FollowupFilter;
  setFollowupFilter: (filter: FollowupFilter) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  visibleQueue: Order[];
  confirmQueueCount: number;
  followupQueueCount: number;
  tasksByOrderId: Map<string, OrderCallTask>;
  selectedOrder: Order | null;
  setSelectedOrderId: (id: string) => void;
  agents: CallCenterAgent[];
  actor: { id: string; name: string };
  getStoreInfoForOrder: (order: Order) => { name: string; phone: string; slug?: string };
  getCourierInfoForOrder: (order: Order) => { name: string; phone: string };
  onQuickOrderContact: (order: Order, channel: 'phone_call' | 'whatsapp') => Promise<void> | void;
  onClaimOrder: (orderId: string, agentId: string | null, force?: boolean) => Promise<void> | void;
  activeContactTarget: CallTargetType;
  setActiveContactTarget: (target: CallTargetType) => void;
  currentTargetPhone: string;
  currentTargetName: string;
  stageTemplates: CallTemplate[];
  selectedTemplateKey: string;
  setSelectedTemplateKey: (key: string) => void;
  customWaMessage: string;
  setCustomWaMessage: (msg: string) => void;
  interactionNote: string;
  setInteractionNote: (note: string) => void;
  onLogInteraction: (
    targetType: CallTargetType,
    channel: CallChannel,
    outcome: CallOutcome,
    extra?: { templateKey?: string; messagePreview?: string; notes?: string }
  ) => Promise<void> | void;
  draftConfirmStatus: CallConfirmStatus;
  draftAddressVerified: boolean;
  setDraftAddressVerified: (next: boolean) => void;
  draftItemsVerified: boolean;
  setDraftItemsVerified: (next: boolean) => void;
  draftAmountVerified: boolean;
  setDraftAmountVerified: (next: boolean) => void;
  draftPaymentVerified: boolean;
  setDraftPaymentVerified: (next: boolean) => void;
  draftConfirmNotes: string;
  setDraftConfirmNotes: (notes: string) => void;
  onSaveConfirmation: (overrideStatus?: CallConfirmStatus) => Promise<void> | void;
  draftFollowupStatus: CallFollowupStatus;
  draftServiceRating: number | null;
  setDraftServiceRating: (next: number | null) => void;
  draftCourierRating: number | null;
  setDraftCourierRating: (next: number | null) => void;
  draftOrderRating: number | null;
  setDraftOrderRating: (next: number | null) => void;
  draftIssueCategory: string;
  setDraftIssueCategory: (cat: string) => void;
  draftNeedsEscalation: boolean;
  setDraftNeedsEscalation: (next: boolean) => void;
  draftEscalationResolved: boolean;
  setDraftEscalationResolved: (next: boolean) => void;
  draftFollowupNotes: string;
  setDraftFollowupNotes: (notes: string) => void;
  onSaveFollowup: (overrideStatus?: CallFollowupStatus) => Promise<void> | void;
  loadingReceipt: boolean;
  receiptUrlPreview: string | null;
  setReceiptUrlPreview: (url: string | null) => void;
  transferReferenceInput: string;
  setTransferReferenceInput: (ref: string) => void;
  reviewingTransfer: boolean;
  onViewReceipt: (orderId: string) => Promise<void> | void;
  onApproveTransfer: (orderId: string) => Promise<void> | void;
  orderInteractions: CallInteraction[];
  filteredLogs: CallInteraction[];
  interactionsCount: number;
  logAgentFilter: string;
  setLogAgentFilter: (id: string) => void;
  logTargetFilter: string;
  setLogTargetFilter: (target: string) => void;
  logChannelFilter: string;
  setLogChannelFilter: (channel: string) => void;
  onExportPerformanceCsv: () => void;
  templates: CallTemplate[];
  editingTemplate: Partial<CallTemplate> | null;
  setEditingTemplate: (tpl: Partial<CallTemplate> | null) => void;
  onSaveTemplate: () => Promise<void> | void;
  onDeleteTemplate: (tpl: CallTemplate) => Promise<void> | void;
  onResetDefaultTemplates: () => Promise<void> | void;
}

export function CallCenterMobileView(props: CallCenterMobileViewProps) {
  const {
    activeTab,
    setActiveTab,
    loading,
    busyAction,
    schemaReady,
    canManageTeam,
    callPortalUrl,
    copiedPortalLink,
    onCopyPortalLink,
    onOpenQuickAgent,
    onOpenDistribute,
    onRefresh,
    kpis,
    reportPeriod,
    setReportPeriod,
    reportKpis,
    confirmFilter,
    setConfirmFilter,
    followupFilter,
    setFollowupFilter,
    searchTerm,
    setSearchTerm,
    visibleQueue,
    confirmQueueCount,
    followupQueueCount,
    tasksByOrderId,
    selectedOrder,
    setSelectedOrderId,
    agents,
    actor,
    getStoreInfoForOrder,
    getCourierInfoForOrder,
    onQuickOrderContact,
    onClaimOrder,
    activeContactTarget,
    setActiveContactTarget,
    currentTargetPhone,
    currentTargetName,
    stageTemplates,
    selectedTemplateKey,
    setSelectedTemplateKey,
    customWaMessage,
    setCustomWaMessage,
    interactionNote,
    setInteractionNote,
    onLogInteraction,
    draftAddressVerified,
    setDraftAddressVerified,
    draftItemsVerified,
    setDraftItemsVerified,
    draftAmountVerified,
    setDraftAmountVerified,
    draftPaymentVerified,
    setDraftPaymentVerified,
    draftConfirmNotes,
    setDraftConfirmNotes,
    onSaveConfirmation,
    draftServiceRating,
    setDraftServiceRating,
    draftCourierRating,
    setDraftCourierRating,
    draftOrderRating,
    setDraftOrderRating,
    draftIssueCategory,
    setDraftIssueCategory,
    draftNeedsEscalation,
    setDraftNeedsEscalation,
    draftEscalationResolved,
    setDraftEscalationResolved,
    draftFollowupNotes,
    setDraftFollowupNotes,
    onSaveFollowup,
    loadingReceipt,
    receiptUrlPreview,
    setReceiptUrlPreview,
    transferReferenceInput,
    setTransferReferenceInput,
    reviewingTransfer,
    onViewReceipt,
    onApproveTransfer,
    orderInteractions,
    filteredLogs,
    interactionsCount,
    logAgentFilter,
    setLogAgentFilter,
    logTargetFilter,
    setLogTargetFilter,
    logChannelFilter,
    setLogChannelFilter,
    onExportPerformanceCsv,
    templates,
    editingTemplate,
    setEditingTemplate,
    onSaveTemplate,
    onDeleteTemplate,
    onResetDefaultTemplates,
  } = props;

  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [waEditorExpanded, setWaEditorExpanded] = useState(false);
  const [itemsExpanded, setItemsExpanded] = useState(false);
  const [contactPendingId, setContactPendingId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedOrder && mobileDetailOpen) {
      setMobileDetailOpen(false);
    }
  }, [selectedOrder, mobileDetailOpen]);

  useEffect(() => {
    setWaEditorExpanded(false);
    setItemsExpanded(false);
  }, [selectedOrder?.id]);

  const handleOpenOrderSheet = (order: Order) => {
    setSelectedOrderId(order.id);
    setMobileDetailOpen(true);
  };

  const handleTabSwitch = (nextTab: CallCenterTab) => {
    setMobileDetailOpen(false);
    setActiveTab(nextTab);
  };

  const currentOrderIndex = selectedOrder
    ? visibleQueue.findIndex((o) => o.id === selectedOrder.id)
    : -1;
  const hasNextOrder =
    visibleQueue.length > 1 && currentOrderIndex >= 0 && currentOrderIndex < visibleQueue.length - 1;
  const handleNextOrder = () => {
    if (!visibleQueue.length) return;
    const nextIdx =
      currentOrderIndex >= 0 && currentOrderIndex + 1 < visibleQueue.length
        ? currentOrderIndex + 1
        : 0;
    const next = visibleQueue[nextIdx];
    if (next) setSelectedOrderId(next.id);
  };

  const selectedTask = selectedOrder
    ? tasksByOrderId.get(selectedOrder.id) || null
    : null;
  const activeStore = selectedOrder ? getStoreInfoForOrder(selectedOrder) : null;
  const activeCourier = selectedOrder ? getCourierInfoForOrder(selectedOrder) : null;
  const isTransferOrder =
    selectedOrder &&
    (selectedOrder.paymentMethod === 'instapay' ||
      selectedOrder.paymentMethod === 'vodafone_cash');
  const isOrderPaymentVerified =
    !!selectedOrder &&
    (selectedOrder.paymentStatus === 'paid' ||
      selectedTask?.paymentVerified ||
      draftPaymentVerified);
  const selectedCleanAddress = selectedOrder
    ? formatCleanOrderAddress({
        address:
          selectedOrder.deliveryAddress || selectedOrder.address || selectedOrder.ministry,
        building: selectedOrder.buildingNumber,
        floor: selectedOrder.floorNumber,
        room: selectedOrder.roomNumber,
      })
    : '';
  const selectedMapsUrl = selectedOrder
    ? selectedOrder.coordinates?.latitude && selectedOrder.coordinates?.longitude
      ? `https://www.google.com/maps/search/?api=1&query=${selectedOrder.coordinates.latitude},${selectedOrder.coordinates.longitude}`
      : selectedCleanAddress
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedCleanAddress)}`
      : ''
    : '';

  const myStats = kpis.agentStats.find((row) => row.agentId === actor.id);
  const oldestWaitMin = visibleQueue.reduce<number | null>((max, order) => {
    const task = tasksByOrderId.get(order.id);
    const waiting =
      activeTab === 'confirmation'
        ? !task || ['pending', 'in_progress', 'no_answer'].includes(task.confirmStatus)
        : !task || ['pending', 'no_answer'].includes(task.followupStatus);
    if (!waiting) return max;
    const min = minutesSince(order.createdAt);
    return min === null ? max : max === null ? min : Math.max(max, min);
  }, null);
  const oldestTone =
    oldestWaitMin === null
      ? 'text-slate-400'
      : oldestWaitMin < WAIT_TARGET_MIN
      ? 'text-emerald-700'
      : oldestWaitMin < WAIT_LATE_MIN
      ? 'text-amber-700'
      : 'text-rose-600';
  const oldestLabel =
    oldestWaitMin === null
      ? '—'
      : oldestWaitMin < 60
      ? `${oldestWaitMin} د`
      : `${Math.floor(oldestWaitMin / 60)} س`;
  const checklistDone = [
    draftAddressVerified,
    draftItemsVerified,
    draftAmountVerified,
    draftPaymentVerified,
  ].filter(Boolean).length;
  const shiftStats =
    activeTab === 'followup'
      ? [
          { label: 'بانتظار الاتصال', value: String(followupQueueCount), tone: 'text-[#15323E]' },
          {
            label: 'تصعيد مفتوح',
            value: String(kpis.openEscalations),
            tone: kpis.openEscalations > 0 ? 'text-rose-600' : 'text-slate-400',
          },
          { label: 'أنهيتَ', value: String(myStats?.followupsCompleted ?? 0), tone: 'text-emerald-700' },
        ]
      : [
          { label: 'في الطابور', value: String(confirmQueueCount), tone: 'text-[#15323E]' },
          { label: 'أقدم انتظار', value: oldestLabel, tone: oldestTone },
          { label: 'أكّدتَ', value: String(myStats?.confirmedCount ?? 0), tone: 'text-emerald-700' },
        ];

  return (
    <div className="min-h-[calc(100vh-56px)] pb-28 text-slate-900" dir="rtl">
      {/* Header: what this screen is and who is working it */}
      <header className="flex items-center justify-between gap-3 px-1 pt-1">
        <div className="min-w-0">
          <h1 className="m-0 text-[17px] leading-tight font-black text-[#15323E] truncate">
            {TAB_TITLE[activeTab]}
          </h1>
          <p className="m-0 mt-0.5 text-xs text-slate-500 truncate">
            {actor.name ? `مناوبة ${actor.name}` : 'بوابة الكول سنتر'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="تحديث القائمة"
          className="w-11 h-11 rounded-xl border border-slate-200 bg-white text-slate-700 inline-flex items-center justify-center shrink-0 disabled:opacity-50 active:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[#FF5900]"
        >
          <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
        </button>
      </header>

      {canManageTeam && (
        <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar px-1">
          <button
            type="button"
            onClick={onOpenDistribute}
            className="h-9 px-3 rounded-lg bg-[#15323E] text-white inline-flex items-center gap-1.5 shrink-0"
          >
            <Sparkles size={14} />
            <span className="text-xs font-bold">توزيع تلقائي</span>
          </button>
          <button
            type="button"
            onClick={onOpenQuickAgent}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 inline-flex items-center gap-1.5 shrink-0"
          >
            <UserPlus size={14} />
            <span className="text-xs font-bold">إضافة موظف</span>
          </button>
          <button
            type="button"
            onClick={onCopyPortalLink}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 inline-flex items-center gap-1.5 shrink-0"
          >
            {copiedPortalLink ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
            <span className="text-xs font-bold">{copiedPortalLink ? 'تم النسخ' : 'نسخ رابط البوابة'}</span>
          </button>
          <span className="sr-only">{callPortalUrl}</span>
        </div>
      )}

      {!schemaReady && (
        <div role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle size={16} className="shrink-0 text-amber-600 mt-0.5" />
          <span>سجل المكالمات غير مفعّل بعد. تقدر تتصل وترسل واتساب، لكن لن يُحفظ ما تسجله.</span>
        </div>
      )}

      {/* Shift numbers: three figures the agent acts on, in one quiet row */}
      {(activeTab === 'confirmation' || activeTab === 'followup') && (
        <dl className="mt-3 grid grid-cols-3 rounded-2xl bg-white border border-slate-200 divide-x divide-x-reverse divide-slate-200 m-0">
          {shiftStats.map((stat) => (
            <div key={stat.label} className="px-3 py-2.5 min-w-0">
              <dt className="text-[11px] font-bold text-slate-500 truncate">{stat.label}</dt>
              <dd className={`m-0 mt-0.5 text-xl font-black tabular-nums leading-none ${stat.tone}`}>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* Queue */}
      {(activeTab === 'confirmation' || activeTab === 'followup') && (
        <section className="mt-3" aria-label="طابور الطلبات">
          <div className="sticky top-0 z-10 -mx-2 px-2 pt-1 pb-2 bg-slate-50/95 backdrop-blur space-y-2">
            <label className="relative block">
              <span className="sr-only">بحث في الطابور</span>
              <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="رقم الطلب، الاسم، الهاتف أو المتجر"
                style={{ paddingInlineStart: 38, paddingInlineEnd: 12, minHeight: 44, fontSize: 14 }}
                className="w-full h-11 rounded-xl border border-slate-200 bg-white focus:border-[#FF5900] outline-none"
              />
            </label>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="تصفية الطابور">
              {(activeTab === 'confirmation' ? CONFIRM_FILTERS : FOLLOWUP_FILTERS).map((pill) => {
                const active =
                  activeTab === 'confirmation' ? confirmFilter === pill.id : followupFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() =>
                      activeTab === 'confirmation'
                        ? setConfirmFilter(pill.id as ConfirmFilter)
                        : setFollowupFilter(pill.id as FollowupFilter)
                    }
                    className={`h-9 px-3.5 rounded-full border whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#15323E] border-[#15323E] text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="text-xs font-bold">{pill.label}</span>
                    {pill.id === 'transfers' && kpis.pendingTransferReviews > 0 && (
                      <span className={`ms-1.5 text-[11px] font-black tabular-nums ${active ? 'text-orange-200' : 'text-rose-600'}`}>
                        {kpis.pendingTransferReviews}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {loading && visibleQueue.length === 0 ? (
            <ul className="m-0 p-0 list-none rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex items-center gap-3 p-3">
                  <div className="w-12 h-12 rounded-xl bg-slate-100 animate-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-2/3 rounded bg-slate-100 animate-pulse" />
                    <div className="h-3 w-1/2 rounded bg-slate-100 animate-pulse" />
                  </div>
                </li>
              ))}
            </ul>
          ) : visibleQueue.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 px-5 py-8 text-center">
              <CheckCircle2 size={28} className="mx-auto text-emerald-500" />
              <p className="m-0 mt-2 text-sm font-black text-slate-800">
                {searchTerm ? 'لا يوجد طلب بهذا البحث' : 'لا توجد طلبات في هذا الفلتر'}
              </p>
              <p className="m-0 mt-1 text-xs text-slate-500">
                {searchTerm
                  ? 'تأكد من رقم الطلب أو الهاتف، أو امسح البحث.'
                  : 'اختر فلتراً آخر، أو اسحب للتحديث عند وصول طلبات جديدة.'}
              </p>
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="mt-3 h-10 px-4 rounded-xl border border-slate-200 bg-white text-slate-700"
                >
                  <span className="text-xs font-bold">مسح البحث</span>
                </button>
              )}
            </div>
          ) : (
            <ul className="m-0 p-0 list-none rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {visibleQueue.map((order) => {
                const task = tasksByOrderId.get(order.id);
                const storeInfo = getStoreInfoForOrder(order);
                const isTransfer =
                  order.paymentMethod === 'instapay' || order.paymentMethod === 'vodafone_cash';
                const isPaid = order.paymentStatus === 'paid' || task?.paymentVerified;
                const statusMeta =
                  activeTab === 'confirmation'
                    ? CONFIRM_STATUS_META[task?.confirmStatus || 'pending']
                    : FOLLOWUP_STATUS_META[task?.followupStatus || 'pending'];
                const waiting =
                  activeTab === 'confirmation'
                    ? !task || ['pending', 'in_progress', 'no_answer'].includes(task.confirmStatus)
                    : !task || ['pending', 'no_answer'].includes(task.followupStatus);
                const wait = waitInfo(order.createdAt, waiting);
                const isMine = !!task?.assignedAgentId && task.assignedAgentId === actor.id;
                const isSendingHere = contactPendingId === order.id;
                const contact = async (channel: 'phone_call' | 'whatsapp') => {
                  setContactPendingId(order.id);
                  try {
                    await onQuickOrderContact(order, channel);
                  } finally {
                    setContactPendingId(null);
                  }
                };

                return (
                  <li key={order.id} className="flex items-stretch">
                    <button
                      type="button"
                      onClick={() => handleOpenOrderSheet(order)}
                      aria-label={`فتح طلب ${order.profileName || 'عميل'} رقم ${order.orderNumber}`}
                      className="flex-1 min-w-0 flex items-start gap-3 p-3 text-right bg-transparent border-0 active:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#FF5900]"
                    >
                      <span
                        className={`w-12 shrink-0 rounded-xl py-1.5 flex flex-col items-center justify-center ${wait.chip}`}
                        title={wait.title}
                      >
                        <span className="text-base font-black tabular-nums leading-none">{wait.value}</span>
                        <span className="text-[10px] font-bold leading-none mt-1">{wait.unit}</span>
                      </span>

                      <span className="flex-1 min-w-0 block">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-black text-slate-900 truncate">
                            {order.profileName || 'عميل'}
                          </span>
                          <span className="text-sm font-black text-slate-900 tabular-nums shrink-0">
                            {formatEGP(order.total)}
                          </span>
                        </span>
                        <span className="mt-0.5 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500 truncate">
                            <bdi>{storeInfo.name}</bdi>
                            <span className="text-slate-400">
                              {' · '}
                              <bdi dir="ltr">#{order.orderNumber}</bdi>
                            </span>
                          </span>
                          <span className={`font-bold shrink-0 ${statusMeta.textClass}`}>{statusMeta.label}</span>
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {isTransfer && (
                            <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-md ${isPaid ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                              {paymentMethodName(order.paymentMethod)} · {isPaid ? 'مدفوع' : 'التحويل لم يُراجع'}
                            </span>
                          )}
                          {task?.needsEscalation && !task.escalationResolved && (
                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700">
                              تصعيد مفتوح
                            </span>
                          )}
                          <span className={`text-[11px] font-bold ${isMine ? 'text-[#15323E]' : task?.assignedAgentName ? 'text-slate-500' : 'text-amber-700'}`}>
                            {isMine ? 'مهمتك' : task?.assignedAgentName ? `مع ${task.assignedAgentName}` : 'غير مسند'}
                          </span>
                          {!order.phone && (
                            <span className="text-[11px] font-bold text-rose-700">لا يوجد رقم هاتف</span>
                          )}
                        </span>
                      </span>
                    </button>

                    <span className="flex flex-col justify-center gap-1.5 py-2 ps-0 pe-3 shrink-0">
                      <button
                        type="button"
                        disabled={!order.phone || isSendingHere}
                        onClick={() => void contact('phone_call')}
                        aria-label={`اتصال بـ ${order.profileName || 'العميل'}`}
                        className="w-11 h-11 rounded-xl bg-[#15323E] text-white inline-flex items-center justify-center disabled:bg-slate-200 disabled:text-slate-400 active:bg-[#0e222b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5900]"
                      >
                        <PhoneCall size={18} />
                      </button>
                      <button
                        type="button"
                        disabled={!order.phone || isSendingHere}
                        onClick={() => void contact('whatsapp')}
                        aria-label={`واتساب إلى ${order.profileName || 'العميل'}`}
                        className="w-11 h-11 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 inline-flex items-center justify-center disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-300 active:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5900]"
                      >
                        <MessageCircle size={18} />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {/* LOGS & TEAM PERFORMANCE */}
      {activeTab === 'logs' && (
        <div className="mt-3 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="الفترة">
              {(
                [
                  { id: 'today', label: 'اليوم' },
                  { id: '7d', label: '7 أيام' },
                  { id: '30d', label: '30 يوماً' },
                  { id: 'all', label: 'الكل' },
                ] as const
              ).map((period) => {
                const active = reportPeriod === period.id;
                return (
                  <button
                    key={period.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setReportPeriod(period.id)}
                    className={`h-9 px-3.5 rounded-full border shrink-0 ${
                      active ? 'bg-[#15323E] border-[#15323E] text-white' : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="text-xs font-bold">{period.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onExportPerformanceCsv}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 inline-flex items-center gap-1.5 shrink-0"
            >
              <Download size={14} />
              <span className="text-xs font-bold">تصدير CSV</span>
            </button>
          </div>

          <section aria-label="ملخص الفترة">
            <dl className="m-0 grid grid-cols-3 rounded-2xl bg-white border border-slate-200 divide-x divide-x-reverse divide-slate-200">
              {[
                { label: 'تأكيدات', value: String(reportKpis.confirmedCount) },
                { label: 'لم يرد', value: String(reportKpis.noAnswerConfirmations) },
                { label: 'تواصل', value: String(reportKpis.totalInteractions) },
              ].map((stat) => (
                <div key={stat.label} className="px-3 py-2.5">
                  <dt className="text-[11px] font-bold text-slate-500">{stat.label}</dt>
                  <dd className="m-0 mt-0.5 text-xl font-black tabular-nums leading-none text-[#15323E]">{stat.value}</dd>
                </div>
              ))}
            </dl>
            <p className="m-0 mt-2 px-1 text-xs text-slate-600">
              متوسط تقييم العملاء: الخدمة{' '}
              <b className="tabular-nums">{reportKpis.avgServiceRating ?? '—'}</b>، المندوب{' '}
              <b className="tabular-nums">{reportKpis.avgCourierRating ?? '—'}</b>، الطلب{' '}
              <b className="tabular-nums">{reportKpis.avgOrderRating ?? '—'}</b> من 5
            </p>
          </section>

          <section aria-label="أداء الفريق">
            <h2 className="m-0 mb-2 px-1 text-sm font-black text-slate-900">أداء الفريق</h2>
            {reportKpis.agentStats.length === 0 ? (
              <p className="m-0 rounded-2xl bg-white border border-slate-200 p-5 text-center text-xs text-slate-500">
                لا توجد مهام مسندة في هذه الفترة. استخدم التوزيع التلقائي لتقسيم الطابور.
              </p>
            ) : (
              <ul className="m-0 p-0 list-none rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
                {reportKpis.agentStats.map((st) => {
                  const rate =
                    st.assignedCount > 0 ? Math.round((st.confirmedCount / st.assignedCount) * 100) : null;
                  return (
                    <li key={st.agentId} className="p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-black text-slate-900 truncate">
                          {st.agentName}
                          {st.agentId === actor.id && <span className="font-normal text-slate-500"> (أنت)</span>}
                        </span>
                        <span className="text-xs text-slate-600 shrink-0">
                          نسبة التأكيد{' '}
                          <b className={`tabular-nums ${rate === null ? 'text-slate-400' : rate >= 70 ? 'text-emerald-700' : rate >= 40 ? 'text-amber-700' : 'text-rose-700'}`}>
                            {rate === null ? '—' : <bdi dir="ltr">{rate}%</bdi>}
                          </b>
                        </span>
                      </div>
                      <dl className="m-0 mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <div className="flex gap-1"><dt>مسندة</dt><dd className="m-0 font-bold text-slate-900 tabular-nums">{st.assignedCount}</dd></div>
                        <div className="flex gap-1"><dt>أكّد</dt><dd className="m-0 font-bold text-slate-900 tabular-nums">{st.confirmedCount}</dd></div>
                        <div className="flex gap-1"><dt>متابعات</dt><dd className="m-0 font-bold text-slate-900 tabular-nums">{st.followupsCompleted}</dd></div>
                        <div className="flex gap-1"><dt>تواصل</dt><dd className="m-0 font-bold text-slate-900 tabular-nums">{st.interactionsCount}</dd></div>
                      </dl>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-label="سجل المكالمات والواتساب">
            <h2 className="m-0 mb-2 px-1 text-sm font-black text-slate-900">
              السجل <span className="font-normal text-slate-500 tabular-nums">({filteredLogs.length})</span>
            </h2>
            <div className="grid grid-cols-3 gap-1.5 mb-2">
              <select
                value={logAgentFilter}
                onChange={(e) => setLogAgentFilter(e.target.value)}
                aria-label="الموظف"
                className="h-10 min-w-0 px-2 rounded-xl border border-slate-200 bg-white text-xs"
              >
                <option value="">كل الموظفين</option>
                {agents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name}
                  </option>
                ))}
              </select>
              <select
                value={logTargetFilter}
                onChange={(e) => setLogTargetFilter(e.target.value)}
                aria-label="الطرف"
                className="h-10 min-w-0 px-2 rounded-xl border border-slate-200 bg-white text-xs"
              >
                <option value="">كل الأطراف</option>
                <option value="customer">العميل</option>
                <option value="merchant">المتجر</option>
                <option value="courier">المندوب</option>
              </select>
              <select
                value={logChannelFilter}
                onChange={(e) => setLogChannelFilter(e.target.value)}
                aria-label="القناة"
                className="h-10 min-w-0 px-2 rounded-xl border border-slate-200 bg-white text-xs"
              >
                <option value="">كل القنوات</option>
                <option value="phone_call">مكالمة</option>
                <option value="whatsapp">واتساب</option>
              </select>
            </div>

            {filteredLogs.length === 0 ? (
              <p className="m-0 rounded-2xl bg-white border border-slate-200 p-5 text-center text-xs text-slate-500">
                لا يوجد تواصل بهذه الفلاتر. غيّر الموظف أو القناة.
              </p>
            ) : (
              <ol className="m-0 p-0 list-none rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
                {filteredLogs.slice(0, 80).map((log) => (
                  <li key={log.id} className="px-3 py-2.5 flex items-start gap-3">
                    <span
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        log.channel === 'whatsapp' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-[#15323E]'
                      }`}
                      aria-label={CHANNEL_LABEL[log.channel]}
                    >
                      {log.channel === 'whatsapp' ? <MessageCircle size={16} /> : <PhoneCall size={16} />}
                    </span>
                    <div className="flex-1 min-w-0 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 truncate">
                          {log.targetName || TARGET_LABEL[log.targetType]}
                        </span>
                        <span className="text-slate-400 shrink-0">{elapsedLabel(log.createdAt)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-slate-500">
                        <span className="truncate">
                          {TARGET_LABEL[log.targetType]} · {log.agentName || 'موظف'}
                        </span>
                        <span
                          className={`font-bold shrink-0 ${
                            log.outcome === 'no_answer' || log.outcome === 'busy' || log.outcome === 'issue_reported'
                              ? 'text-rose-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {OUTCOME_LABEL[log.outcome] || log.outcome}
                        </span>
                      </div>
                      {log.notes && <p className="m-0 mt-1 text-slate-700">{log.notes}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
      {/* TAB 4: SHORT WHATSAPP TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="mt-2.5 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                setEditingTemplate({
                  title: '',
                  targetType: 'customer',
                  stage: 'confirmation',
                  body: '',
                  isActive: true,
                })
              }
              className="h-11 rounded-xl bg-[#FF5900] border-0 text-white inline-flex items-center justify-center gap-1.5 active:bg-[#E04E00]"
            >
              <Plus size={16} />
              <span className="text-sm font-bold">قالب جديد</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void onResetDefaultTemplates()}
              className="h-11 rounded-xl border border-slate-200 bg-white text-slate-700 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <RotateCcw size={15} />
              <span className="text-sm font-bold">استعادة القوالب الأصلية</span>
            </button>
          </div>

          {editingTemplate && (
            <div className="rounded-2xl bg-white border border-[#FF5900] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-slate-900">
                  {editingTemplate.key ? 'تعديل قالب الواتساب' : 'إنشاء قالب واتساب جديد'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <input
                type="text"
                value={editingTemplate.title || ''}
                onChange={(e) => setEditingTemplate({ ...editingTemplate, title: e.target.value })}
                placeholder="عنوان القالب..."
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={editingTemplate.targetType || 'customer'}
                  onChange={(e) =>
                    setEditingTemplate({
                      ...editingTemplate,
                      targetType: e.target.value as CallTargetType,
                    })
                  }
                  className="h-10 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="customer">للعميل</option>
                  <option value="merchant">للتاجر</option>
                  <option value="courier">للمندوب</option>
                </select>
                <select
                  value={editingTemplate.stage || 'confirmation'}
                  onChange={(e) =>
                    setEditingTemplate({
                      ...editingTemplate,
                      stage: e.target.value as CallStage,
                    })
                  }
                  className="h-10 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="confirmation">المكالمة الأولى</option>
                  <option value="operations">متابعة التشغيل</option>
                  <option value="followup">المكالمة الثانية</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CALL_TEMPLATE_PLACEHOLDERS.map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() =>
                      setEditingTemplate({
                        ...editingTemplate,
                        body: `${editingTemplate.body || ''}${editingTemplate.body ? ' ' : ''}${token}`,
                      })
                    }
                    className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-slate-700"
                  >
                    <span className="text-xs font-bold">{token}</span>
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                value={editingTemplate.body || ''}
                onChange={(e) => setEditingTemplate({ ...editingTemplate, body: e.target.value })}
                placeholder="اكتب نص الرسالة القصيرة..."
                className="w-full rounded-xl border border-slate-200 p-3 text-xs leading-relaxed"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="h-11 rounded-xl border border-slate-200 bg-white text-slate-700"
                >
                  <span className="text-sm font-bold">إلغاء</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveTemplate()}
                  className="h-11 rounded-xl bg-[#FF5900] border-0 text-white disabled:opacity-60"
                >
                  <span className="text-sm font-bold">حفظ القالب</span>
                </button>
              </div>
            </div>
          )}

          <ul className="m-0 p-0 list-none rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
            {templates.map((tpl) => (
              <li key={tpl.key} className="p-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="m-0 text-sm font-black text-slate-900">{tpl.title}</h3>
                    <p className="m-0 mt-0.5 text-xs text-slate-500">
                      إلى {TARGET_LABEL[tpl.targetType]} · {STAGE_LABEL[tpl.stage]}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingTemplate(tpl)}
                      className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-700"
                    >
                      <span className="text-xs font-bold">تعديل</span>
                    </button>
                    {!tpl.id.startsWith('default-') && (
                      <button
                        type="button"
                        onClick={() => void onDeleteTemplate(tpl)}
                        className="w-10 h-10 rounded-lg border border-slate-200 bg-white text-rose-600 inline-flex items-center justify-center"
                        aria-label={`حذف ${tpl.title}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="m-0 text-xs text-slate-600 leading-relaxed">{tpl.body}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ORDER CALL SHEET: full screen while the agent is on a call */}
      {mobileDetailOpen && selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-50 flex flex-col"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label={`طلب ${selectedOrder.profileName || 'عميل'} رقم ${selectedOrder.orderNumber}`}
        >
          <div className="h-14 px-2 bg-[#15323E] text-white flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              aria-label="رجوع إلى الطابور"
              className="w-11 h-11 rounded-xl bg-transparent border-0 text-white inline-flex items-center justify-center active:bg-white/10 shrink-0"
            >
              <ArrowRight size={20} />
            </button>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-black truncate">{selectedOrder.profileName || 'عميل'}</div>
              <div className="text-xs text-slate-300 truncate">
                <bdi>{formatEGP(selectedOrder.total)}</bdi> · <bdi dir="ltr">#{selectedOrder.orderNumber}</bdi>
              </div>
            </div>
            {visibleQueue.length > 1 && (
              <button
                type="button"
                onClick={handleNextOrder}
                className="h-10 px-3 rounded-xl bg-white/10 border-0 text-white inline-flex items-center gap-1 active:bg-white/20 shrink-0"
              >
                <span className="text-xs font-bold">{hasNextOrder ? 'الطلب التالي' : 'أول الطابور'}</span>
                <ChevronLeft size={16} />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 pb-32">
            {/* Ownership */}
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs text-slate-600 min-w-0 truncate">
                {selectedTask?.assignedAgentId === actor.id
                  ? 'هذا الطلب مسند لك'
                  : selectedTask?.assignedAgentName
                  ? `مسند إلى ${selectedTask.assignedAgentName}`
                  : 'لم يستلمه أحد بعد'}
              </span>
              <button
                type="button"
                disabled={busyAction}
                onClick={() =>
                  void onClaimOrder(
                    selectedOrder.id,
                    selectedTask?.assignedAgentId === actor.id ? null : actor.id
                  )
                }
                className={`h-10 px-3 rounded-xl inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 ${
                  selectedTask?.assignedAgentId === actor.id
                    ? 'border border-slate-200 bg-white text-slate-700'
                    : 'border border-[#15323E] bg-[#15323E] text-white'
                }`}
              >
                <UserCheck size={15} />
                <span className="text-xs font-bold">
                  {selectedTask?.assignedAgentId === actor.id ? 'إلغاء الاستلام' : 'استلم الطلب'}
                </span>
              </button>
            </div>

            {/* Contact */}
            <section className="rounded-2xl bg-white border border-slate-200 p-3 space-y-3" aria-label="التواصل">
              <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl" role="tablist" aria-label="من تتصل به">
                {(
                  [
                    { id: 'customer', label: 'العميل', Icon: User },
                    { id: 'merchant', label: 'المتجر', Icon: StoreIcon },
                    { id: 'courier', label: 'المندوب', Icon: Truck },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = activeContactTarget === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveContactTarget(id)}
                      className={`h-10 rounded-lg border-0 inline-flex items-center justify-center gap-1.5 ${
                        active ? 'bg-white text-[#15323E] shadow-[0_1px_2px_rgba(15,23,42,0.12)]' : 'bg-transparent text-slate-600'
                      }`}
                    >
                      <Icon size={15} />
                      <span className="text-xs font-bold">{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-black text-slate-900 truncate">
                  {currentTargetName || `${TARGET_LABEL[activeContactTarget]} غير محدد`}
                </span>
                <span dir="ltr" className="text-base font-black text-[#15323E] tabular-nums shrink-0">
                  {currentTargetPhone || 'لا يوجد رقم'}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!currentTargetPhone || !buildTelUrl(currentTargetPhone)}
                  onClick={() => void onLogInteraction(activeContactTarget, 'phone_call', 'answered')}
                  className="flex-1 h-12 rounded-xl bg-[#15323E] border-0 text-white inline-flex items-center justify-center gap-2 disabled:bg-slate-200 disabled:text-slate-400 active:bg-[#0e222b]"
                >
                  <PhoneCall size={18} />
                  <span className="text-sm font-black">اتصال</span>
                </button>
                <button
                  type="button"
                  disabled={!currentTargetPhone}
                  onClick={() =>
                    void onLogInteraction(activeContactTarget, 'phone_call', 'no_answer', {
                      notes: 'لم يرد على المكالمة الهاتفية',
                    })
                  }
                  className="h-12 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 inline-flex items-center justify-center gap-1.5 disabled:text-slate-300 active:bg-slate-50"
                >
                  <PhoneMissed size={16} />
                  <span className="text-xs font-bold">سجّل: لم يرد</span>
                </button>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 text-xs font-black text-slate-700">رسالة واتساب</h2>
                  <button
                    type="button"
                    onClick={() => setWaEditorExpanded((prev) => !prev)}
                    aria-expanded={waEditorExpanded}
                    className="h-9 px-2 rounded-lg border-0 bg-transparent text-[#c2410c] inline-flex items-center gap-1"
                  >
                    <span className="text-xs font-bold">{waEditorExpanded ? 'إغلاق التعديل' : 'تعديل النص'}</span>
                    {waEditorExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </div>
                {stageTemplates.length > 0 ? (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {stageTemplates.map((tpl) => {
                      const active = selectedTemplateKey === tpl.key;
                      return (
                        <button
                          key={tpl.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedTemplateKey(tpl.key)}
                          className={`h-9 px-3 rounded-full border whitespace-nowrap shrink-0 ${
                            active
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <span className="text-xs font-bold">{tpl.title}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="m-0 text-xs text-slate-500">
                    لا توجد قوالب لـ{TARGET_LABEL[activeContactTarget]} في هذه المرحلة. اكتب الرسالة بنفسك.
                  </p>
                )}
                {waEditorExpanded || !customWaMessage ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={customWaMessage}
                      onChange={(e) => setCustomWaMessage(e.target.value)}
                      placeholder="اكتب الرسالة أو اختر قالباً"
                      aria-label="نص رسالة واتساب"
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-sm leading-relaxed"
                    />
                    <input
                      type="text"
                      value={interactionNote}
                      onChange={(e) => setInteractionNote(e.target.value)}
                      placeholder="ملاحظة للسجل (اختياري)"
                      aria-label="ملاحظة للسجل"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                ) : (
                  <p className="m-0 text-xs leading-relaxed text-slate-600 line-clamp-3">{customWaMessage}</p>
                )}
                <button
                  type="button"
                  disabled={!currentTargetPhone || !customWaMessage.trim()}
                  onClick={() =>
                    void onLogInteraction(activeContactTarget, 'whatsapp', 'whatsapp_sent', {
                      templateKey: selectedTemplateKey,
                      messagePreview: customWaMessage,
                    })
                  }
                  className="w-full h-11 rounded-xl border border-emerald-600 bg-white text-emerald-700 inline-flex items-center justify-center gap-2 disabled:border-slate-200 disabled:text-slate-300 active:bg-emerald-50"
                >
                  <Send size={16} />
                  <span className="text-sm font-bold">إرسال على واتساب</span>
                </button>
              </div>
            </section>

            {/* Order facts */}
            <section className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100" aria-label="بيانات الطلب">
              <div className="p-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="m-0 text-xs font-bold text-slate-500 inline-flex items-center gap-1">
                    <MapPin size={13} className="text-[#FF5900]" />
                    عنوان التوصيل
                  </h2>
                  <p className="m-0 mt-1 text-sm font-bold text-slate-900 leading-relaxed">
                    {selectedCleanAddress || 'العنوان ناقص: اسأل العميل عن المبنى والدور'}
                  </p>
                </div>
                {selectedMapsUrl && (
                  <a
                    href={selectedMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-slate-700 no-underline inline-flex items-center gap-1 shrink-0"
                  >
                    <ExternalLink size={14} />
                    <span className="text-xs font-bold">الخريطة</span>
                  </a>
                )}
              </div>

              {selectedOrder.notes && (
                <p className="m-0 p-3 text-sm text-amber-900 bg-amber-50">
                  <span className="font-black">ملاحظة العميل: </span>
                  {selectedOrder.notes}
                </p>
              )}

              <dl className="m-0 p-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div className="min-w-0">
                  <dt className="text-slate-500">المتجر</dt>
                  <dd className="m-0 font-bold text-slate-900 truncate">{activeStore?.name || 'غير محدد'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">حالة الطلب</dt>
                  <dd className="m-0 font-bold text-slate-900 truncate">
                    {ORDER_STATUS_AR[selectedOrder.orderStatus] || selectedOrder.orderStatus}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">الدفع</dt>
                  <dd className="m-0 font-bold text-slate-900 truncate">{paymentMethodName(selectedOrder.paymentMethod)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-slate-500">المندوب</dt>
                  <dd className="m-0 font-bold text-slate-900 truncate">{activeCourier?.name || 'لم يُعيّن'}</dd>
                </div>
              </dl>

              <div>
                <button
                  type="button"
                  onClick={() => setItemsExpanded((prev) => !prev)}
                  aria-expanded={itemsExpanded}
                  className="w-full min-h-12 px-3 flex items-center justify-between gap-2 bg-transparent border-0 text-right"
                >
                  <span className="text-xs font-bold text-slate-800">
                    الأصناف ({selectedOrder.items?.length || 0})
                    <span className="font-normal text-slate-500">
                      {' '}· فرعي {formatEGP(selectedOrder.subtotal)} + توصيل {formatEGP(selectedOrder.deliveryFee)}
                    </span>
                  </span>
                  {itemsExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {itemsExpanded && (
                  <ul className="m-0 px-3 pb-3 list-none space-y-1.5 text-sm text-slate-700">
                    {(selectedOrder.items || []).length === 0 && (
                      <li className="text-xs text-slate-500">لا توجد أصناف مسجلة لهذا الطلب.</li>
                    )}
                    {(selectedOrder.items || []).map((item, idx) => (
                      <li key={`${item.product?.id || idx}-${idx}`} className="flex items-center justify-between gap-2">
                        <span>
                          {item.quantity}× {item.product?.name || 'صنف'}
                        </span>
                        <span className="font-bold tabular-nums shrink-0">
                          {formatEGP((item.product?.price || 0) * item.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {agents.length > 0 && (
                <label className="p-3 flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-slate-600 shrink-0">إسناد إلى</span>
                  <select
                    value={selectedTask?.assignedAgentId || ''}
                    disabled={busyAction}
                    onChange={(e) => void onClaimOrder(selectedOrder.id, e.target.value || null, true)}
                    className="h-10 flex-1 min-w-0 px-2.5 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    <option value="">غير مسند، متاح للفريق</option>
                    {agents.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </section>

            {/* Transfer review */}
            {isTransferOrder && (
              <section
                aria-label="مراجعة التحويل"
                className={`rounded-2xl border p-3 space-y-2.5 ${
                  isOrderPaymentVerified ? 'bg-white border-emerald-300' : 'bg-white border-rose-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 text-sm font-black text-slate-900 inline-flex items-center gap-1.5">
                    <Receipt size={16} className={isOrderPaymentVerified ? 'text-emerald-600' : 'text-rose-600'} />
                    تحويل {paymentMethodName(selectedOrder.paymentMethod)}
                  </h2>
                  <span className={`text-xs font-black ${isOrderPaymentVerified ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {isOrderPaymentVerified ? 'تمت المراجعة' : 'لم يُراجع بعد'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={loadingReceipt}
                  onClick={() => void onViewReceipt(selectedOrder.id)}
                  className="w-full h-11 rounded-xl border border-slate-200 bg-white text-slate-800 inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Eye size={16} />
                  <span className="text-sm font-bold">{loadingReceipt ? 'جارٍ تحميل الإيصال...' : 'عرض صورة الإيصال'}</span>
                </button>

                {receiptUrlPreview && (
                  <div className="space-y-1.5">
                    <img
                      src={receiptUrlPreview}
                      alt="إيصال التحويل"
                      className="w-full max-h-72 object-contain rounded-xl border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setReceiptUrlPreview(null)}
                      className="h-9 px-2 border-0 bg-transparent text-slate-600 underline"
                    >
                      <span className="text-xs font-bold">إخفاء الإيصال</span>
                    </button>
                  </div>
                )}

                {!isOrderPaymentVerified && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      value={transferReferenceInput}
                      onChange={(e) => setTransferReferenceInput(e.target.value)}
                      placeholder="الرقم المرجعي (اختياري)"
                      aria-label="الرقم المرجعي للتحويل"
                      className="h-11 flex-1 min-w-0 px-3 rounded-xl border border-slate-200 bg-white text-sm tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={reviewingTransfer}
                      onClick={() => void onApproveTransfer(selectedOrder.id)}
                      className="h-11 px-4 rounded-xl bg-emerald-600 border-0 text-white shrink-0 disabled:opacity-60"
                    >
                      <span className="text-sm font-bold">{reviewingTransfer ? 'جارٍ...' : 'اعتماد التحويل'}</span>
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Call 1 checklist, or call 2 ratings */}
            {activeTab !== 'followup' ? (
              <section className="rounded-2xl bg-white border border-slate-200" aria-label="بنود التأكيد">
                <div className="px-3 pt-3 pb-2 flex items-center justify-between gap-2">
                  <h2 className="m-0 text-sm font-black text-slate-900">راجع مع العميل</h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {checklistDone} من 4 · محاولة {selectedTask?.confirmAttempts || 0}
                  </span>
                </div>
                <ul className="m-0 p-0 list-none divide-y divide-slate-100 border-t border-slate-100">
                  {(
                    [
                      { checked: draftAddressVerified, set: setDraftAddressVerified, label: 'العنوان والمبنى والدور' },
                      { checked: draftItemsVerified, set: setDraftItemsVerified, label: 'الأصناف والملاحظات' },
                      {
                        checked: draftAmountVerified,
                        set: setDraftAmountVerified,
                        label: `الإجمالي ${formatEGP(selectedOrder.total)}`,
                      },
                      {
                        checked: draftPaymentVerified,
                        set: setDraftPaymentVerified,
                        label: `طريقة الدفع: ${paymentMethodName(selectedOrder.paymentMethod)}`,
                      },
                    ] as const
                  ).map((item) => (
                    <li key={item.label}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={item.checked}
                        onClick={() => item.set(!item.checked)}
                        className="w-full min-h-12 px-3 flex items-center gap-3 bg-transparent border-0 text-right active:bg-slate-50"
                      >
                        <span
                          className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 border ${
                            item.checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-300 text-transparent'
                          }`}
                        >
                          <Check size={15} />
                        </span>
                        <span className={`text-sm ${item.checked ? 'text-slate-900 font-bold' : 'text-slate-700'}`}>
                          {item.label}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="p-3 border-t border-slate-100 space-y-2">
                  <textarea
                    rows={2}
                    value={draftConfirmNotes}
                    onChange={(e) => setDraftConfirmNotes(e.target.value)}
                    placeholder="ملاحظات للمندوب أو المتجر: بوابة الدخول، وقت مناسب..."
                    aria-label="ملاحظات مكالمة التأكيد"
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-sm"
                  />
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void onSaveConfirmation('cancelled_by_customer')}
                    className="h-10 px-2 border-0 bg-transparent text-rose-700 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <X size={15} />
                    <span className="text-xs font-bold">العميل يريد إلغاء الطلب</span>
                  </button>
                </div>
              </section>
            ) : (
              <section className="rounded-2xl bg-white border border-slate-200 p-3 space-y-3" aria-label="تقييم العميل">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 text-sm font-black text-slate-900">اسأل العميل عن تجربته</h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    محاولة {selectedTask?.followupAttempts || 0}
                  </span>
                </div>

                <TouchStarRating label="الخدمة والتوصيل" value={draftServiceRating} onChange={setDraftServiceRating} />
                <TouchStarRating label="المندوب" value={draftCourierRating} onChange={setDraftCourierRating} />
                <TouchStarRating label="جودة الطلب والتغليف" value={draftOrderRating} onChange={setDraftOrderRating} />

                <label className="block">
                  <span className="block text-xs font-bold text-slate-600 mb-1">هل توجد مشكلة؟</span>
                  <select
                    value={draftIssueCategory}
                    onChange={(e) => setDraftIssueCategory(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    {ISSUE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  role="checkbox"
                  aria-checked={draftNeedsEscalation}
                  onClick={() => setDraftNeedsEscalation(!draftNeedsEscalation)}
                  className={`w-full min-h-12 px-3 rounded-xl border flex items-center gap-3 text-right ${
                    draftNeedsEscalation ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 border ${
                      draftNeedsEscalation ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-300 text-transparent'
                    }`}
                  >
                    <Check size={15} />
                  </span>
                  <ShieldAlert size={16} className="shrink-0" />
                  <span className="text-sm font-bold">تحتاج تصعيداً للإدارة</span>
                </button>

                {draftNeedsEscalation && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={draftEscalationResolved}
                    onClick={() => setDraftEscalationResolved(!draftEscalationResolved)}
                    className={`w-full min-h-12 px-3 rounded-xl border flex items-center gap-3 text-right ${
                      draftEscalationResolved ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 border ${
                        draftEscalationResolved ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-transparent'
                      }`}
                    >
                      <Check size={15} />
                    </span>
                    <span className="text-sm font-bold">حُلّت المشكلة مع العميل</span>
                  </button>
                )}

                <textarea
                  rows={2}
                  value={draftFollowupNotes}
                  onChange={(e) => setDraftFollowupNotes(e.target.value)}
                  placeholder="رأي العميل في الطلب وسرعة التوصيل والمندوب"
                  aria-label="ملاحظات المتابعة"
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-sm"
                />

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveFollowup('skipped')}
                  className="h-10 px-2 border-0 bg-transparent text-slate-600 disabled:opacity-50"
                >
                  <span className="text-xs font-bold">تخطي هذا الطلب</span>
                </button>
              </section>
            )}

            {/* Contact history for this order */}
            <section className="rounded-2xl bg-white border border-slate-200" aria-label="سجل التواصل">
              <h2 className="m-0 px-3 pt-3 pb-2 text-sm font-black text-slate-900 flex items-center gap-1.5">
                <Clock size={15} className="text-slate-400" />
                سجل التواصل ({orderInteractions.length})
              </h2>
              {orderInteractions.length === 0 ? (
                <p className="m-0 px-3 pb-3 text-xs text-slate-500">
                  لا يوجد تواصل مسجل بعد. أول اتصال أو رسالة يظهر هنا.
                </p>
              ) : (
                <ol className="m-0 p-0 list-none divide-y divide-slate-100 border-t border-slate-100">
                  {orderInteractions.map((item) => (
                    <li key={item.id} className="px-3 py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">
                          {CHANNEL_LABEL[item.channel]} مع {TARGET_LABEL[item.targetType]}:{' '}
                          <span className={item.outcome === 'no_answer' || item.outcome === 'busy' ? 'text-rose-700' : 'text-slate-800'}>
                            {OUTCOME_LABEL[item.outcome]}
                          </span>
                        </span>
                        <span className="text-slate-400 shrink-0">{elapsedLabel(item.createdAt)}</span>
                      </div>
                      <div className="text-slate-500">{item.agentName || 'موظف'}</div>
                      {item.notes && <p className="m-0 text-slate-700">{item.notes}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          {/* Outcome bar */}
          <div className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] flex items-center gap-2">
            {activeTab !== 'followup' ? (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveConfirmation('no_answer')}
                  className="h-12 px-3 rounded-xl border border-rose-200 bg-white text-rose-700 shrink-0 disabled:opacity-50 active:bg-rose-50"
                >
                  <span className="text-xs font-bold">لم يرد</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveConfirmation('in_progress')}
                  className="h-12 px-3 rounded-xl border border-slate-200 bg-white text-slate-700 shrink-0 disabled:opacity-50 active:bg-slate-50"
                >
                  <span className="text-xs font-bold">أكمل لاحقاً</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveConfirmation('confirmed')}
                  className="h-12 flex-1 rounded-xl bg-emerald-600 border-0 text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60 active:bg-emerald-700"
                >
                  <CheckCircle2 size={18} />
                  <span className="text-sm font-black">تأكيد الطلب</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveFollowup('no_answer')}
                  className="h-12 px-4 rounded-xl border border-rose-200 bg-white text-rose-700 shrink-0 disabled:opacity-50 active:bg-rose-50"
                >
                  <span className="text-xs font-bold">لم يرد</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveFollowup('completed')}
                  className="h-12 flex-1 rounded-xl bg-[#FF5900] border-0 text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60 active:bg-[#E04E00]"
                >
                  <CheckCircle2 size={18} />
                  <span className="text-sm font-black">حفظ التقييم</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {/* FIXED NATIVE-STYLE BOTTOM NAVIGATION BAR (HIDDEN WHILE ORDER SHEET OPEN) */}
      {!mobileDetailOpen && (
        <nav
          aria-label="تنقل الكول سنتر"
          className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,23,42,0.08)]"
        >
          <div className="grid grid-cols-4 gap-1 max-w-xl mx-auto">
            {(
              [
                {
                  id: 'confirmation',
                  label: 'التأكيد',
                  count: confirmQueueCount,
                  Icon: PhoneCall,
                },
                {
                  id: 'followup',
                  label: 'الفلواب',
                  count: followupQueueCount,
                  Icon: Star,
                },
                {
                  id: 'logs',
                  label: 'السجل',
                  count: interactionsCount,
                  Icon: ClipboardList,
                },
                {
                  id: 'templates',
                  label: 'القوالب',
                  count: templates.length,
                  Icon: MessageSquareText,
                },
              ] as const
            ).map(({ id, label, count, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleTabSwitch(id)}
                  className={`relative h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    active ? 'text-[#FF5900] bg-orange-50/80' : 'text-slate-500'
                  }`}
                >
                  <Icon size={17} />
                  <span className="text-[11px] font-black leading-none">{label}</span>
                  {count > 0 && (
                    <span
                      className={`absolute top-1 left-2 min-w-4 h-4 px-1 rounded-full text-[9px] font-black inline-flex items-center justify-center tabular-nums ${
                        active ? 'bg-[#FF5900] text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
