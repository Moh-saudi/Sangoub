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
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'بانتظار التأكيد',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  in_progress: {
    label: 'جاري المتابعة',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  confirmed: {
    label: 'تم التأكيد',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  no_answer: {
    label: 'لم يرد',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  cancelled_by_customer: {
    label: 'طلب إلغاء',
    badgeClass: 'bg-slate-200 text-slate-700 border-slate-300',
  },
};

const FOLLOWUP_STATUS_META: Record<
  CallFollowupStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'بانتظار الفلواب',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  completed: {
    label: 'تم التقييم',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  no_answer: {
    label: 'لم يرد',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  skipped: {
    label: 'تم التجاوز',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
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
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-black text-slate-800">{label}</span>
        <span className="text-xs font-black text-orange-600 tabular-nums">
          {value ? `${value} / 5` : 'لم يُقيّم'}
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
              className={`h-11 rounded-xl border flex flex-col items-center justify-center transition-colors cursor-pointer ${
                active
                  ? 'border-amber-400 bg-amber-50 text-amber-500 shadow-2xs'
                  : 'border-slate-200 bg-white text-slate-300'
              }`}
            >
              <Star size={18} className={active ? 'fill-amber-400 text-amber-500' : 'text-slate-300'} />
            </button>
          );
        })}
      </div>
    </div>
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

  return (
    <div className="min-h-[calc(100vh-56px)] pb-24 text-slate-900" dir="rtl">
      {/* Compact Top Mobile Toolbar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#15323E] text-white flex items-center justify-center shrink-0">
              <Headset size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-black text-slate-950 truncate">
                {activeTab === 'confirmation'
                  ? 'طابور المكالمة الأولى (التأكيد)'
                  : activeTab === 'followup'
                  ? 'طابور المكالمة الثانية (الفلواب)'
                  : activeTab === 'logs'
                  ? 'سجل المكالمات وأداء الفريق'
                  : 'قوالب الواتساب القصيرة'}
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                {actor.name ? `الموظف: ${actor.name}` : 'بوابة الكول سنتر للموبايل'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="تحديث البيانات"
            className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>تحديث</span>
          </button>
        </div>

        {/* Team Management Quick Actions for Admins only */}
        {canManageTeam && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onOpenQuickAgent}
              className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <UserPlus size={13} />
              <span>إضافة موظف</span>
            </button>
            <button
              type="button"
              onClick={onOpenDistribute}
              className="h-8 px-2.5 rounded-lg bg-[#FF5900] text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <Sparkles size={13} />
              <span>توزيع تلقائي</span>
            </button>
            <button
              type="button"
              onClick={onCopyPortalLink}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy size={12} />
              <span>{copiedPortalLink ? 'تم نسخ /call' : 'نسخ رابط /call'}</span>
            </button>
            <span className="sr-only">{callPortalUrl}</span>
          </div>
        )}

        {!schemaReady && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 text-amber-600 mt-0.5" />
            <span>جداول الكول سنتر غير مفعلة بعد؛ الاتصالات والواتساب يعملان مؤقتاً دون حفظ السجل.</span>
          </div>
        )}
      </div>

      {/* Horizontal KPI Summary Strip */}
      <div className="mt-2.5 flex items-stretch gap-2 overflow-x-auto pb-1 no-scrollbar">
        <div className="min-w-[116px] shrink-0 rounded-2xl bg-white border border-slate-200 px-3 py-2">
          <div className="text-[10px] font-bold text-slate-500">بانتظار التأكيد</div>
          <div className="text-lg font-black text-orange-600 tabular-nums mt-0.5">
            {kpis.pendingConfirmations}
          </div>
        </div>
        <div className="min-w-[116px] shrink-0 rounded-2xl bg-white border border-slate-200 px-3 py-2">
          <div className="text-[10px] font-bold text-slate-500">تحويلات معلقة</div>
          <div className="text-lg font-black text-rose-600 tabular-nums mt-0.5">
            {kpis.pendingTransferReviews}
          </div>
        </div>
        <div className="min-w-[116px] shrink-0 rounded-2xl bg-white border border-slate-200 px-3 py-2">
          <div className="text-[10px] font-bold text-slate-500">بانتظار الفلواب</div>
          <div className="text-lg font-black text-[#15323E] tabular-nums mt-0.5">
            {kpis.pendingFollowups}
          </div>
        </div>
        <div className="min-w-[116px] shrink-0 rounded-2xl bg-white border border-slate-200 px-3 py-2">
          <div className="text-[10px] font-bold text-slate-500">شكاوى وتصعيد</div>
          <div className="text-lg font-black text-rose-700 tabular-nums mt-0.5">
            {kpis.openEscalations}
          </div>
        </div>
        <div className="min-w-[116px] shrink-0 rounded-2xl bg-white border border-slate-200 px-3 py-2">
          <div className="text-[10px] font-bold text-slate-500">متوسط التقييم</div>
          <div className="text-lg font-black text-amber-500 tabular-nums mt-0.5 inline-flex items-center gap-1">
            <Star size={14} className="fill-amber-400 text-amber-400" />
            <span>{kpis.avgServiceRating ?? '—'}</span>
          </div>
        </div>
      </div>

      {/* TAB 1 & TAB 2: MOBILE MASTER QUEUE FEED */}
      {(activeTab === 'confirmation' || activeTab === 'followup') && (
        <div className="mt-2.5 space-y-2.5">
          {/* Search + Scrollable Filter Pills */}
          <div className="rounded-2xl bg-white border border-slate-200 p-2.5 space-y-2 shadow-2xs">
            <div className="relative">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ابحث برقم الطلب، اسم العميل، الهاتف، أو المتجر..."
                className="w-full h-10 pr-9 pl-3 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:bg-white focus:border-orange-400 outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {activeTab === 'confirmation'
                ? (
                    [
                      { id: 'all', label: 'النشطة' },
                      { id: 'mine', label: 'مهامي' },
                      { id: 'unassigned', label: 'غير مسندة' },
                      { id: 'transfers', label: 'تحويل مالي' },
                      { id: 'no_answer', label: 'لم يرد' },
                      { id: 'confirmed', label: 'المؤكدة' },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setConfirmFilter(pill.id)}
                      className={`h-8 px-3 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                        confirmFilter === pill.id
                          ? 'bg-[#FF5900] text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))
                : (
                    [
                      { id: 'pending', label: 'بانتظار الفلواب' },
                      { id: 'mine', label: 'مهامي' },
                      { id: 'escalation', label: 'تحتاج تصعيد' },
                      { id: 'no_answer', label: 'لم يرد' },
                      { id: 'completed', label: 'تم التقييم' },
                      { id: 'all', label: 'كل المسلمة' },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setFollowupFilter(pill.id)}
                      className={`h-8 px-3 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                        followupFilter === pill.id
                          ? 'bg-[#FF5900] text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
            </div>
          </div>

          {/* Queue List Cards */}
          {loading ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-400">
              جارٍ تحميل الطلبات...
            </div>
          ) : visibleQueue.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-1.5">
              <p className="text-sm font-black text-slate-700">لا توجد طلبات مطابقة حالياً</p>
              <p className="text-xs text-slate-400">جرّب تغيير الفلتر أو البحث أو تحديث القائمة.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleQueue.map((order) => {
                const task = tasksByOrderId.get(order.id);
                const storeInfo = getStoreInfoForOrder(order);
                const isTransfer =
                  order.paymentMethod === 'instapay' ||
                  order.paymentMethod === 'vodafone_cash';
                const isPaid = order.paymentStatus === 'paid' || task?.paymentVerified;
                const statusMeta =
                  activeTab === 'confirmation'
                    ? CONFIRM_STATUS_META[task?.confirmStatus || 'pending']
                    : FOLLOWUP_STATUS_META[task?.followupStatus || 'pending'];
                const cleanAddress = formatCleanOrderAddress({
                  address: order.deliveryAddress || order.address || order.ministry,
                  building: order.buildingNumber,
                  floor: order.floorNumber,
                  room: order.roomNumber,
                });
                const isSendingHere = contactPendingId === order.id;

                return (
                  <div
                    key={order.id}
                    className="rounded-2xl bg-white border border-slate-200 p-3.5 shadow-2xs space-y-3"
                  >
                    {/* Top Row: Order Number + Age + Call Status */}
                    <div
                      onClick={() => handleOpenOrderSheet(order)}
                      className="cursor-pointer space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span dir="ltr" className="text-xs font-black text-slate-950 font-mono">
                              #{order.orderNumber}
                            </span>
                            <span className="text-[10px] font-bold text-slate-400">
                              · {elapsedLabel(order.createdAt)}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                              {ORDER_STATUS_AR[order.orderStatus] || order.orderStatus}
                            </span>
                          </div>
                          <div className="text-sm font-black text-slate-900 mt-0.5 truncate">
                            {order.profileName || 'عميل'}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          <span className="text-sm font-black text-[#FF5900] tabular-nums">
                            {formatEGP(order.total)}
                          </span>
                        </div>
                      </div>

                      {/* Middle Info Grid: Store + Phone + Payment + Address */}
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600 bg-slate-50 rounded-xl p-2 border border-slate-100">
                        <div className="flex items-center gap-1 min-w-0">
                          <StoreIcon size={12} className="text-slate-400 shrink-0" />
                          <span className="truncate font-bold">{storeInfo.name}</span>
                        </div>
                        <div className="flex items-center justify-end gap-1 min-w-0">
                          <Phone size={12} className="text-slate-400 shrink-0" />
                          <span dir="ltr" className="font-mono font-bold truncate">
                            {order.phone || '—'}
                          </span>
                        </div>
                        <div className="col-span-2 flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                          <div className="flex items-center gap-1 min-w-0 text-slate-500">
                            <MapPin size={12} className="text-orange-500 shrink-0" />
                            <span className="truncate">
                              {cleanAddress || 'العنوان يحتاج تأكيداً'}
                            </span>
                          </div>
                          {isTransfer ? (
                            <span
                              className={`text-[10px] font-black px-1.5 py-0.5 rounded shrink-0 ${
                                isPaid
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {paymentMethodName(order.paymentMethod)} ·{' '}
                              {isPaid ? 'مؤكد' : 'معلق'}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-500 shrink-0">
                              {paymentMethodName(order.paymentMethod)}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Assignment Strip */}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <UserCheck size={13} className="text-slate-400 shrink-0" />
                          <span
                            className={`truncate font-bold ${
                              task?.assignedAgentName ? 'text-sky-700' : 'text-amber-700'
                            }`}
                          >
                            {task?.assignedAgentName
                              ? `مسند إلى: ${task.assignedAgentName}`
                              : 'غير مسند لأي موظف'}
                          </span>
                        </div>
                        {task?.needsEscalation && !task.escalationResolved && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                            تصعيد مفتوح
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Direct 1-Thumb Mobile Action Row */}
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={!order.phone || isSendingHere}
                        onClick={async () => {
                          setContactPendingId(order.id);
                          try {
                            await onQuickOrderContact(order, 'phone_call');
                          } finally {
                            setContactPendingId(null);
                          }
                        }}
                        className="h-11 rounded-xl bg-[#15323E] hover:bg-[#0f252e] disabled:opacity-40 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                      >
                        <PhoneCall size={14} />
                        <span>اتصال</span>
                      </button>

                      <button
                        type="button"
                        disabled={!order.phone || isSendingHere}
                        onClick={async () => {
                          setContactPendingId(order.id);
                          try {
                            await onQuickOrderContact(order, 'whatsapp');
                          } finally {
                            setContactPendingId(null);
                          }
                        }}
                        className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                      >
                        <MessageCircle size={14} />
                        <span>واتساب</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenOrderSheet(order)}
                        className="h-11 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                      >
                        <span>فتح الطلب</span>
                        <ChevronLeft size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MOBILE LOGS & TEAM PERFORMANCE (STACKED CARDS) */}
      {activeTab === 'logs' && (
        <div className="mt-2.5 space-y-3">
          {/* Period Filter & Export */}
          <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2.5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'today', label: 'اليوم' },
                    { id: '7d', label: '7 أيام' },
                    { id: '30d', label: '30 يوماً' },
                    { id: 'all', label: 'الكل' },
                  ] as const
                ).map((period) => (
                  <button
                    key={period.id}
                    type="button"
                    onClick={() => setReportPeriod(period.id)}
                    className={`h-8 px-3 rounded-full text-[11px] font-bold shrink-0 cursor-pointer ${
                      reportPeriod === period.id
                        ? 'bg-[#15323E] text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {period.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onExportPerformanceCsv}
                className="h-8 px-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-[11px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Download size={13} />
                <span>تصدير</span>
              </button>
            </div>

            {/* 3 Average Ratings */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-center">
                <div className="text-[10px] font-bold text-slate-500">الخدمة</div>
                <div className="text-base font-black text-amber-500 tabular-nums mt-0.5">
                  {reportKpis.avgServiceRating ?? '—'} ★
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-center">
                <div className="text-[10px] font-bold text-slate-500">المندوب</div>
                <div className="text-base font-black text-emerald-600 tabular-nums mt-0.5">
                  {reportKpis.avgCourierRating ?? '—'} ★
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-center">
                <div className="text-[10px] font-bold text-slate-500">الطلب</div>
                <div className="text-base font-black text-orange-600 tabular-nums mt-0.5">
                  {reportKpis.avgOrderRating ?? '—'} ★
                </div>
              </div>
            </div>
          </div>

          {/* Agent Performance Cards */}
          <div className="space-y-2">
            <h2 className="text-xs font-black text-slate-700 px-1">معدل أداء موظفي الكول سنتر</h2>
            {reportKpis.agentStats.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-400">
                لا توجد مهام مسندة في هذه الفترة.
              </div>
            ) : (
              reportKpis.agentStats.map((st) => {
                const rate =
                  st.assignedCount > 0
                    ? Math.round((st.confirmedCount / st.assignedCount) * 100)
                    : 0;
                return (
                  <div
                    key={st.agentId}
                    className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-2.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-slate-900">{st.agentName}</span>
                      <span className="text-xs font-black text-orange-600 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-full tabular-nums">
                        إنجاز {rate}%
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      <div className="rounded-xl bg-slate-50 p-2">
                        <div className="text-[10px] text-slate-500">مسندة</div>
                        <div className="text-xs font-black text-slate-900 tabular-nums mt-0.5">
                          {st.assignedCount}
                        </div>
                      </div>
                      <div className="rounded-xl bg-emerald-50/70 p-2">
                        <div className="text-[10px] text-emerald-700">تأكيد</div>
                        <div className="text-xs font-black text-emerald-800 tabular-nums mt-0.5">
                          {st.confirmedCount}
                        </div>
                      </div>
                      <div className="rounded-xl bg-sky-50/70 p-2">
                        <div className="text-[10px] text-sky-700">فلواب</div>
                        <div className="text-xs font-black text-sky-800 tabular-nums mt-0.5">
                          {st.followupsCompleted}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <div className="text-[10px] text-slate-500">تواصل</div>
                        <div className="text-xs font-black text-slate-800 tabular-nums mt-0.5">
                          {st.interactionsCount}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Interactions Log Filter & Cards */}
          <div className="space-y-2">
            <h2 className="text-xs font-black text-slate-700 px-1">
              سجل المكالمات والواتساب ({filteredLogs.length})
            </h2>
            <div className="grid grid-cols-3 gap-1.5">
              <select
                value={logAgentFilter}
                onChange={(e) => setLogAgentFilter(e.target.value)}
                className="h-9 px-2 rounded-xl border border-slate-200 bg-white text-[11px] font-bold"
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
                className="h-9 px-2 rounded-xl border border-slate-200 bg-white text-[11px] font-bold"
              >
                <option value="">كل الأطراف</option>
                <option value="customer">العميل</option>
                <option value="merchant">التاجر</option>
                <option value="courier">المندوب</option>
              </select>
              <select
                value={logChannelFilter}
                onChange={(e) => setLogChannelFilter(e.target.value)}
                className="h-9 px-2 rounded-xl border border-slate-200 bg-white text-[11px] font-bold"
              >
                <option value="">كل القنوات</option>
                <option value="phone_call">مكالمة</option>
                <option value="whatsapp">واتساب</option>
              </select>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-400">
                لا توجد مكالمات أو رسائل مطابقة.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredLogs.slice(0, 80).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-2xl bg-white border border-slate-200 p-3 space-y-1.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 font-black text-slate-900">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] ${
                            log.channel === 'whatsapp'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {log.channel === 'whatsapp' ? (
                            <MessageCircle size={11} />
                          ) : (
                            <PhoneCall size={11} />
                          )}
                          <span>{CHANNEL_LABEL[log.channel]}</span>
                        </span>
                        <span>{TARGET_LABEL[log.targetType]}</span>
                      </div>
                      <span className="text-slate-400">{elapsedLabel(log.createdAt)}</span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-800 truncate">
                        {log.targetName || '—'}
                      </span>
                      <span dir="ltr" className="font-mono text-[11px] text-slate-500 shrink-0">
                        {log.targetPhone || ''}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>الموظف: {log.agentName || '—'}</span>
                      <span className="font-bold text-slate-700">
                        {OUTCOME_LABEL[log.outcome] || log.outcome}
                      </span>
                    </div>

                    {log.notes && (
                      <p className="text-[11px] text-slate-700 bg-slate-50 rounded-xl p-2 border border-slate-100">
                        {log.notes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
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
              className="h-11 rounded-xl bg-[#FF5900] hover:bg-[#E04E00] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus size={15} />
              <span>إضافة قالب جديد</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void onResetDefaultTemplates()}
              className="h-11 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={14} />
              <span>تحديث صيغة سنجوب</span>
            </button>
          </div>

          {editingTemplate && (
            <div className="rounded-2xl bg-white border-2 border-orange-300 p-3.5 space-y-3 shadow-sm">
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
                    className="px-2 py-1 rounded-lg bg-slate-100 text-slate-800 text-[11px] font-bold cursor-pointer"
                  >
                    {token}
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
                  className="h-10 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveTemplate()}
                  className="h-10 rounded-xl bg-[#FF5900] text-white text-xs font-black cursor-pointer"
                >
                  حفظ القالب
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {templates.map((tpl) => (
              <div
                key={tpl.key}
                className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-2 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-black text-slate-900">{tpl.title}</h3>
                    <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      {TARGET_LABEL[tpl.targetType]} · {STAGE_LABEL[tpl.stage]}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingTemplate(tpl)}
                      className="h-8 px-3 rounded-lg border border-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      تعديل
                    </button>
                    {!tpl.id.startsWith('default-') && (
                      <button
                        type="button"
                        onClick={() => void onDeleteTemplate(tpl)}
                        className="h-8 w-8 rounded-lg border border-rose-200 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                        aria-label={`حذف ${tpl.title}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                  {tpl.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FULL-SCREEN ORDER CALL SHEET (MOBILE WORKSPACE FOR LIVE CALLS) */}
      {mobileDetailOpen && selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-50 flex flex-col"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label={`تفاصيل الطلب ${selectedOrder.orderNumber}`}
        >
          {/* Sticky Top Call Sheet Header */}
          <div className="h-14 px-3 bg-[#15323E] text-white flex items-center justify-between gap-2 shrink-0 shadow-sm">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="h-9 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowRight size={15} />
              <span>القائمة</span>
            </button>

            <div className="text-center min-w-0">
              <div dir="ltr" className="text-xs font-black font-mono truncate">
                #{selectedOrder.orderNumber}
              </div>
              <div className="text-[10px] text-slate-200 truncate">
                {selectedOrder.profileName || 'عميل'} · {formatEGP(selectedOrder.total)}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={busyAction}
                onClick={() =>
                  void onClaimOrder(
                    selectedOrder.id,
                    selectedTask?.assignedAgentId === actor.id ? null : actor.id
                  )
                }
                className={`h-9 px-2.5 rounded-xl text-[11px] font-black inline-flex items-center gap-1 cursor-pointer ${
                  selectedTask?.assignedAgentId === actor.id
                    ? 'bg-emerald-500 text-white'
                    : 'bg-white/15 text-white'
                }`}
              >
                <UserCheck size={13} />
                <span>{selectedTask?.assignedAgentId === actor.id ? 'مستلم' : 'استلام'}</span>
              </button>

              {visibleQueue.length > 1 && (
                <button
                  type="button"
                  onClick={handleNextOrder}
                  className="h-9 px-2.5 rounded-xl bg-[#FF5900] text-white text-[11px] font-black inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <span>{hasNextOrder ? 'التالي' : 'الأول'}</span>
                  <ChevronLeft size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 pb-28">
            {/* Assignment & Order Meta */}
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2 shadow-2xs">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-black text-slate-900">
                  {activeStore?.name || 'متجر سنجوب'}
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {ORDER_STATUS_AR[selectedOrder.orderStatus] || selectedOrder.orderStatus}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>الدفع: {paymentMethodName(selectedOrder.paymentMethod)}</span>
                <span>المندوب: {activeCourier?.name || 'غير معيّن'}</span>
              </div>
              {agents.length > 0 && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600">تعيين الموظف:</span>
                  <select
                    value={selectedTask?.assignedAgentId || ''}
                    disabled={busyAction}
                    onChange={(e) =>
                      void onClaimOrder(selectedOrder.id, e.target.value || null, true)
                    }
                    className="h-9 flex-1 px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                  >
                    <option value="">غير مسند — متاح للفريق</option>
                    {agents.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* 3-Party Mobile Dialer & Quick WhatsApp */}
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-3 shadow-2xs">
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(
                  [
                    { id: 'customer', label: 'العميل', Icon: User },
                    { id: 'merchant', label: 'التاجر', Icon: StoreIcon },
                    { id: 'courier', label: 'المندوب', Icon: Truck },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = activeContactTarget === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveContactTarget(id)}
                      className={`h-10 rounded-lg text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-white text-[#15323E] shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      <Icon size={14} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-slate-500">
                    {TARGET_LABEL[activeContactTarget]}
                  </div>
                  <div className="text-xs font-black text-slate-900 truncate">
                    {currentTargetName || 'غير متوفر'}
                  </div>
                </div>
                <div dir="ltr" className="font-mono text-sm font-black text-[#15323E] shrink-0">
                  {currentTargetPhone || 'لا يوجد رقم'}
                </div>
              </div>

              {/* Big Phone Call & No Answer Buttons */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!currentTargetPhone || !buildTelUrl(currentTargetPhone)}
                  onClick={() =>
                    void onLogInteraction(activeContactTarget, 'phone_call', 'answered')
                  }
                  className="col-span-2 h-12 rounded-xl bg-[#15323E] hover:bg-[#0e222b] disabled:opacity-40 text-white text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                >
                  <PhoneCall size={17} />
                  <span>اتصال الآن وتسجيل</span>
                </button>
                <button
                  type="button"
                  disabled={!currentTargetPhone}
                  onClick={() =>
                    void onLogInteraction(activeContactTarget, 'phone_call', 'no_answer', {
                      notes: 'لم يرد على المكالمة الهاتفية',
                    })
                  }
                  className="h-12 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 disabled:opacity-40 text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                >
                  <PhoneMissed size={15} />
                  <span>لم يرد</span>
                </button>
              </div>

              {/* Horizontal Scrollable Quick WhatsApp Templates */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-600">قوالب واتساب سريعة:</span>
                  <button
                    type="button"
                    onClick={() => setWaEditorExpanded((prev) => !prev)}
                    className="text-[11px] font-bold text-orange-600 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{waEditorExpanded ? 'إخفاء التعديل' : 'تعديل النص'}</span>
                    {waEditorExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {stageTemplates.map((tpl) => {
                    const active = selectedTemplateKey === tpl.key;
                    return (
                      <button
                        key={tpl.key}
                        type="button"
                        onClick={() => setSelectedTemplateKey(tpl.key)}
                        className={`h-8 px-3 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {tpl.title}
                      </button>
                    );
                  })}
                </div>

                {!waEditorExpanded && customWaMessage && (
                  <p className="text-[11px] text-slate-600 bg-slate-50 rounded-xl px-2.5 py-2 border border-slate-100 line-clamp-2">
                    {customWaMessage}
                  </p>
                )}

                {waEditorExpanded && (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={customWaMessage}
                      onChange={(e) => setCustomWaMessage(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-xs leading-relaxed"
                    />
                    <input
                      type="text"
                      value={interactionNote}
                      onChange={(e) => setInteractionNote(e.target.value)}
                      placeholder="ملاحظة مختصرة لسجل التواصل (اختياري)..."
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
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
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                >
                  <Send size={15} />
                  <span>إرسال عبر واتساب وتسجيل</span>
                </button>
              </div>
            </div>

            {/* Clean Address + Maps Link + Collapsible Items */}
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-black text-slate-500 flex items-center gap-1">
                    <MapPin size={12} className="text-orange-500" />
                    <span>عنوان التوصيل</span>
                  </div>
                  <p className="text-xs font-bold text-slate-800 mt-1 leading-relaxed">
                    {selectedCleanAddress || 'العنوان غير مكتمل — راجعه مع العميل'}
                  </p>
                </div>
                {selectedMapsUrl && (
                  <a
                    href={selectedMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-black inline-flex items-center gap-1 shrink-0"
                  >
                    <ExternalLink size={12} />
                    <span>الخريطة</span>
                  </a>
                )}
              </div>

              {selectedOrder.notes && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                  <span className="font-black">ملاحظة العميل: </span>
                  {selectedOrder.notes}
                </div>
              )}

              {/* Collapsible Items */}
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setItemsExpanded((prev) => !prev)}
                  className="w-full flex items-center justify-between text-xs font-black text-slate-800 py-1 cursor-pointer"
                >
                  <span>
                    الأصناف ({selectedOrder.items?.length || 0}) · فرعي{' '}
                    {formatEGP(selectedOrder.subtotal)} + توصيل {formatEGP(selectedOrder.deliveryFee)}
                  </span>
                  {itemsExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {itemsExpanded && (
                  <div className="mt-2 space-y-1.5 text-xs text-slate-700 bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                    {(selectedOrder.items || []).map((item, idx) => (
                      <div key={`${item.product?.id || idx}-${idx}`} className="flex items-center justify-between gap-2">
                        <span>
                          {item.quantity}× {item.product?.name || 'صنف'}
                        </span>
                        <span className="font-bold tabular-nums shrink-0">
                          {formatEGP((item.product?.price || 0) * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Transfer Receipt Review Box */}
            {isTransferOrder && (
              <div
                className={`rounded-2xl border p-3 space-y-2.5 ${
                  isOrderPaymentVerified
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-rose-50/70 border-rose-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-black">
                    <Receipt size={15} className={isOrderPaymentVerified ? 'text-emerald-600' : 'text-rose-600'} />
                    <span>مراجعة التحويل ({paymentMethodName(selectedOrder.paymentMethod)})</span>
                  </div>
                  <span
                    className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                      isOrderPaymentVerified
                        ? 'bg-emerald-600 text-white'
                        : 'bg-rose-600 text-white'
                    }`}
                  >
                    {isOrderPaymentVerified ? 'معتمد' : 'بانتظار التأكيد'}
                  </span>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={loadingReceipt}
                    onClick={() => void onViewReceipt(selectedOrder.id)}
                    className="h-10 rounded-xl bg-white border border-slate-200 text-xs font-black text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye size={14} />
                    <span>{loadingReceipt ? 'جارٍ التحميل...' : 'عرض صورة الإيصال'}</span>
                  </button>

                  {!isOrderPaymentVerified && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={transferReferenceInput}
                        onChange={(e) => setTransferReferenceInput(e.target.value)}
                        placeholder="الرقم المرجعي للتحويل..."
                        className="h-10 flex-1 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                      />
                      <button
                        type="button"
                        disabled={reviewingTransfer}
                        onClick={() => void onApproveTransfer(selectedOrder.id)}
                        className="h-10 px-3 rounded-xl bg-emerald-600 text-white text-xs font-black shrink-0 cursor-pointer"
                      >
                        {reviewingTransfer ? 'جارٍ...' : 'اعتماد'}
                      </button>
                    </div>
                  )}
                </div>

                {receiptUrlPreview && (
                  <div className="pt-2 space-y-1.5">
                    <img
                      src={receiptUrlPreview}
                      alt="إيصال التحويل المالي"
                      className="w-full max-h-64 object-contain rounded-xl border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setReceiptUrlPreview(null)}
                      className="text-[11px] font-bold text-slate-500 underline cursor-pointer"
                    >
                      إخفاء الإيصال
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* CALL #1 CHECKLIST OR CALL #2 FOLLOWUP RATINGS */}
            {activeTab !== 'followup' ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-black text-slate-900">
                    المكالمة الأولى: تأكيد الطلب والموقع
                  </h2>
                  <span className="text-[11px] font-bold text-slate-500">
                    المحاولات: {selectedTask?.confirmAttempts || 0}
                  </span>
                </div>

                {(
                  [
                    {
                      checked: draftAddressVerified,
                      set: setDraftAddressVerified,
                      label: 'تأكيد العنوان والمبنى/الدور',
                    },
                    {
                      checked: draftItemsVerified,
                      set: setDraftItemsVerified,
                      label: 'مراجعة الأصناف والملاحظات',
                    },
                    {
                      checked: draftAmountVerified,
                      set: setDraftAmountVerified,
                      label: `تأكيد القيمة الإجمالية (${formatEGP(selectedOrder.total)})`,
                    },
                    {
                      checked: draftPaymentVerified,
                      set: setDraftPaymentVerified,
                      label: `تأكيد الدفع / التحويل (${paymentMethodName(selectedOrder.paymentMethod)})`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => item.set(!item.checked)}
                    className={`w-full min-h-12 px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-right text-xs font-bold cursor-pointer transition-colors ${
                      item.checked
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        item.checked
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white border border-slate-300 text-transparent'
                      }`}
                    >
                      <Check size={14} />
                    </span>
                  </button>
                ))}

                <textarea
                  rows={2}
                  value={draftConfirmNotes}
                  onChange={(e) => setDraftConfirmNotes(e.target.value)}
                  placeholder="ملاحظات مكالمة التأكيد (بوابة الاستلام، إيصال التحويل، تعليمات للمندوب)..."
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-xs"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void onSaveConfirmation('cancelled_by_customer')}
                    className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-[11px] font-bold cursor-pointer"
                  >
                    العميل طلب إلغاء الطلب
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-black text-slate-900">
                    المكالمة الثانية: تقييم الخدمة والمندوب
                  </h2>
                  <span className="text-[11px] font-bold text-slate-500">
                    المحاولات: {selectedTask?.followupAttempts || 0}
                  </span>
                </div>

                <TouchStarRating
                  label="تقييم خدمة سنجوب والتوصيل"
                  value={draftServiceRating}
                  onChange={setDraftServiceRating}
                />
                <TouchStarRating
                  label="تقييم أداء المندوب"
                  value={draftCourierRating}
                  onChange={setDraftCourierRating}
                />
                <TouchStarRating
                  label="تقييم جودة الطلب والتغليف"
                  value={draftOrderRating}
                  onChange={setDraftOrderRating}
                />

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    تصنيف المشكلة (إن وجدت)
                  </label>
                  <select
                    value={draftIssueCategory}
                    onChange={(e) => setDraftIssueCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                  >
                    {ISSUE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setDraftNeedsEscalation(!draftNeedsEscalation)}
                  className={`w-full min-h-12 px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs font-black cursor-pointer ${
                    draftNeedsEscalation
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldAlert size={15} />
                    <span>تحتاج تصعيداً للإدارة / الجودة</span>
                  </span>
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                      draftNeedsEscalation
                        ? 'bg-rose-600 text-white'
                        : 'bg-white border border-slate-300 text-transparent'
                    }`}
                  >
                    <Check size={14} />
                  </span>
                </button>

                {draftNeedsEscalation && (
                  <button
                    type="button"
                    onClick={() => setDraftEscalationResolved(!draftEscalationResolved)}
                    className={`w-full min-h-11 px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs font-bold cursor-pointer ${
                      draftEscalationResolved
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <span>تمت معالجة المشكلة مع العميل</span>
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                        draftEscalationResolved
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white border border-slate-300 text-transparent'
                      }`}
                    >
                      <Check size={14} />
                    </span>
                  </button>
                )}

                <textarea
                  rows={2}
                  value={draftFollowupNotes}
                  onChange={(e) => setDraftFollowupNotes(e.target.value)}
                  placeholder="رأى العميل في الطلب وسرعة التوصيل والمندوب..."
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-xs"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void onSaveFollowup('skipped')}
                    className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-[11px] font-bold cursor-pointer"
                  >
                    تجاوز الفلواب
                  </button>
                </div>
              </div>
            )}

            {/* Order Interaction Timeline */}
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2 shadow-2xs">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-slate-900">
                  سجل التواصل لهذا الطلب ({orderInteractions.length})
                </h3>
                <Clock size={14} className="text-slate-400" />
              </div>
              {orderInteractions.length === 0 ? (
                <p className="text-[11px] text-slate-400 py-2 text-center">
                  لم تُسجّل مكالمات أو رسائل واتساب لهذا الطلب بعد.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {orderInteractions.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl bg-slate-50 border border-slate-100 px-2.5 py-2 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-slate-800">
                          {CHANNEL_LABEL[item.channel]} · {TARGET_LABEL[item.targetType]}
                        </span>
                        <span className="text-slate-400">{elapsedLabel(item.createdAt)}</span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>{item.agentName || 'موظف'}</span>
                        <span className="font-bold">{OUTCOME_LABEL[item.outcome]}</span>
                      </div>
                      {item.notes && <p className="text-slate-700">{item.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sticky Bottom Call Sheet Save Bar */}
          <div className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 px-3 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] flex items-center gap-2 shadow-lg">
            {activeTab !== 'followup' ? (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveConfirmation('no_answer')}
                  className="h-12 px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-black shrink-0 cursor-pointer active:scale-95"
                >
                  لم يرد
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveConfirmation('in_progress')}
                  className="h-12 px-3 rounded-xl border border-sky-200 bg-sky-50 text-sky-700 text-xs font-black shrink-0 cursor-pointer active:scale-95"
                >
                  جاري
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveConfirmation('confirmed')}
                  className="h-12 flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <CheckCircle2 size={16} />
                  <span>اعتماد وتأكيد المكالمة</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveFollowup('no_answer')}
                  className="h-12 px-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-black shrink-0 cursor-pointer active:scale-95"
                >
                  لم يرد
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void onSaveFollowup('completed')}
                  className="h-12 flex-1 rounded-xl bg-[#FF5900] hover:bg-[#E04E00] text-white text-xs sm:text-sm font-black inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <CheckCircle2 size={16} />
                  <span>اعتماد التقييم وإنهاء الفلواب</span>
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
