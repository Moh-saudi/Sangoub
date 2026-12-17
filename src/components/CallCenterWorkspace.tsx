import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Bike,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Headset,
  Loader2,
  MapPin,
  MessageCircle,
  PhoneCall,
  PhoneMissed,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Store as StoreIcon,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Order, Store } from '../types';
import type { AdminStaff } from '../types/admin';
import type { OperationsCourier } from './OperationsDashboard';
import { authenticatedApi } from '../lib/authenticatedApi';
import { adminApi } from '../lib/adminApi';
import { AccountAccessDialog } from './AccountAccessDialog';
import { formatEGP } from '../utils/orderCalculations';
import { adminOrderStatus } from '../utils/adminPresentation';
import { getStoreSlug, matchStoreId } from '../utils/storeAssets';
import { appAlert, appConfirm } from '../lib/appDialog';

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

function showAlert(description: string, title = 'تنبيه الكول سنتر') {
  return appAlert({ title, description, confirmLabel: 'حسناً' });
}

function confirmAction(description: string, title: string, confirmLabel = 'تأكيد') {
  return appConfirm({ title, description, confirmLabel, cancelLabel: 'إلغاء' });
}
import { CallCenterMobileView } from './CallCenterMobileView';
import {
  CALL_TEMPLATE_PLACEHOLDERS,
  DEFAULT_CALL_CENTER_TEMPLATES,
  buildTelUrl,
  buildWhatsAppUrl,
  computeCallCenterKpis,
  formatCleanOrderAddress,
  isMeaningfulAddressPart,
  renderCallTemplate,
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
} from '../utils/callCenter';

type CallCenterTab = 'confirmation' | 'followup' | 'logs' | 'templates';
type ConfirmFilter = 'all' | 'mine' | 'unassigned' | 'transfers' | 'no_answer' | 'confirmed';
type FollowupFilter = 'pending' | 'mine' | 'escalation' | 'completed' | 'no_answer' | 'all';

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

const CHANNEL_LABEL: Record<CallChannel, string> = {
  phone_call: 'مكالمة هاتفية',
  whatsapp: 'واتساب',
};

const OUTCOME_LABEL: Record<CallOutcome, string> = {
  answered: 'تم الرد والتواصل',
  no_answer: 'لم يرد',
  busy: 'الخط مشغول',
  whatsapp_sent: 'أُرسلت رسالة واتساب',
  issue_reported: 'تم تسجيل ملاحظة/شكوى',
};

const STAGE_LABEL: Record<CallStage, string> = {
  confirmation: 'المكالمة الأولى',
  operations: 'متابعة التشغيل',
  followup: 'مكالمة الفلواب',
};

function elapsedLabel(iso?: string): string {
  if (!iso) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  if (diffMin < 1) return 'الآن';
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const hours = Math.floor(diffMin / 60);
  if (hours < 24) return `منذ ${hours} س`;
  return new Intl.DateTimeFormat('ar-EG', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function emptyTask(orderId: string): OrderCallTask {
  return {
    orderId,
    confirmStatus: 'pending',
    addressVerified: false,
    itemsVerified: false,
    amountVerified: false,
    paymentVerified: false,
    confirmAttempts: 0,
    confirmNotes: '',
    followupStatus: 'pending',
    serviceRating: null,
    courierRating: null,
    orderRating: null,
    issueCategory: 'none',
    needsEscalation: false,
    escalationResolved: false,
    followupAttempts: 0,
    followupNotes: '',
  };
}

function StarRatingInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null | undefined;
  onChange: (next: number | null) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-bold text-slate-800">{label}</span>
        <span className="text-xs font-black text-orange-600 tabular-nums">
          {value ? `${value} / 5` : 'غير مقيم'}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        {[1, 2, 3, 4, 5].map((star) => {
          const active = typeof value === 'number' && star <= value;
          return (
            <button
              key={star}
              type="button"
              onClick={() => onChange(value === star ? null : star)}
              aria-label={`${label}: ${star} نجوم`}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                active
                  ? 'bg-amber-50 border-amber-300 text-amber-500'
                  : 'bg-white border-slate-200 text-slate-300 hover:text-amber-400'
              }`}
            >
              <Star size={17} className={active ? 'fill-amber-400' : ''} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CallCenterWorkspace({
  orders,
  stores,
  couriers,
  staff,
  currentUser,
  standalone = false,
  canManageTeam = true,
  onOrderRefresh,
}: {
  orders: Order[];
  stores: Store[];
  couriers: OperationsCourier[];
  staff: AdminStaff[];
  currentUser?: { id: string; name: string; role: string; staffDuty?: string };
  standalone?: boolean;
  canManageTeam?: boolean;
  onOrderRefresh?: () => void;
}) {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const syncViewport = () => setIsMobileViewport(mq.matches);
    syncViewport();
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);
  const [activeTab, setActiveTab] = useState<CallCenterTab>('confirmation');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [tasksByOrderId, setTasksByOrderId] = useState<Map<string, OrderCallTask>>(new Map());
  const [interactions, setInteractions] = useState<CallInteraction[]>([]);
  const [templates, setTemplates] = useState<CallTemplate[]>(DEFAULT_CALL_CENTER_TEMPLATES);
  const [agents, setAgents] = useState<CallCenterAgent[]>([]);
  const [actor, setActor] = useState<{ id: string; name: string }>({
    id: currentUser?.id || '',
    name: currentUser?.name || 'موظف الكول سنتر',
  });

  // Filters & Selection
  const [confirmFilter, setConfirmFilter] = useState<ConfirmFilter>('all');
  const [followupFilter, setFollowupFilter] = useState<FollowupFilter>('pending');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [activeContactTarget, setActiveContactTarget] = useState<CallTargetType>('customer');
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>('');
  const [customWaMessage, setCustomWaMessage] = useState<string>('');
  const [interactionNote, setInteractionNote] = useState<string>('');

  // Call #1 editable draft
  const [draftConfirmStatus, setDraftConfirmStatus] = useState<CallConfirmStatus>('pending');
  const [draftAddressVerified, setDraftAddressVerified] = useState(false);
  const [draftItemsVerified, setDraftItemsVerified] = useState(false);
  const [draftAmountVerified, setDraftAmountVerified] = useState(false);
  const [draftPaymentVerified, setDraftPaymentVerified] = useState(false);
  const [draftConfirmNotes, setDraftConfirmNotes] = useState('');

  // Call #2 editable draft
  const [draftFollowupStatus, setDraftFollowupStatus] = useState<CallFollowupStatus>('pending');
  const [draftServiceRating, setDraftServiceRating] = useState<number | null>(null);
  const [draftCourierRating, setDraftCourierRating] = useState<number | null>(null);
  const [draftOrderRating, setDraftOrderRating] = useState<number | null>(null);
  const [draftIssueCategory, setDraftIssueCategory] = useState<string>('none');
  const [draftNeedsEscalation, setDraftNeedsEscalation] = useState(false);
  const [draftEscalationResolved, setDraftEscalationResolved] = useState(false);
  const [draftFollowupNotes, setDraftFollowupNotes] = useState('');

  // Financial transfer review modal/state
  const [receiptUrlPreview, setReceiptUrlPreview] = useState<string | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [transferReferenceInput, setTransferReferenceInput] = useState('');
  const [reviewingTransfer, setReviewingTransfer] = useState(false);

  // Auto-distribute modal state
  const [distributeOpen, setDistributeOpen] = useState(false);
  const [selectedAgentIdsForDistribute, setSelectedAgentIdsForDistribute] = useState<string[]>([]);

  // Logs filter & report period
  const [logAgentFilter, setLogAgentFilter] = useState('');
  const [logTargetFilter, setLogTargetFilter] = useState('');
  const [logChannelFilter, setLogChannelFilter] = useState('');
  const [reportPeriod, setReportPeriod] = useState<'today' | '7d' | '30d' | 'all'>('all');

  // Quick 1-click Call Center agent modal
  const [quickAgentOpen, setQuickAgentOpen] = useState(false);
  const [quickAgentName, setQuickAgentName] = useState('');
  const [quickAgentEmail, setQuickAgentEmail] = useState('');
  const [quickAgentPhone, setQuickAgentPhone] = useState('');
  const [quickAgentPassword, setQuickAgentPassword] = useState('');
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [copiedPortalLink, setCopiedPortalLink] = useState(false);
  const [createdAgentAccess, setCreatedAgentAccess] = useState<{
    uid?: string;
    email: string;
    fullName: string;
    phone: string;
    password: string;
  } | null>(null);

  // Template editor state
  const [editingTemplate, setEditingTemplate] = useState<Partial<CallTemplate> | null>(null);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authenticatedApi('/api/call-center', { action: 'bootstrap' });
      setSchemaReady(res?.schemaReady !== false);
      const nextMap = new Map<string, OrderCallTask>();
      for (const t of Array.isArray(res?.tasks) ? res.tasks : []) {
        if (t?.orderId) nextMap.set(t.orderId, t);
      }
      setTasksByOrderId(nextMap);
      setInteractions(Array.isArray(res?.interactions) ? res.interactions : []);
      setTemplates(
        Array.isArray(res?.templates) && res.templates.length
          ? res.templates
          : DEFAULT_CALL_CENTER_TEMPLATES
      );
      const fetchedAgents: CallCenterAgent[] = Array.isArray(res?.agents) ? res.agents : [];
      setAgents(fetchedAgents);
      const defaultSelected = fetchedAgents.filter((a) => a.isCallCenter).map((a) => a.id);
      setSelectedAgentIdsForDistribute(
        defaultSelected.length ? defaultSelected : fetchedAgents.map((a) => a.id)
      );
      if (res?.actor?.id) setActor(res.actor);
    } catch (error) {
      console.error('[CallCenter] bootstrap error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const kpis = useMemo(
    () => computeCallCenterKpis(orders, tasksByOrderId, interactions),
    [orders, tasksByOrderId, interactions]
  );

  const reportKpis = useMemo(() => {
    if (reportPeriod === 'all') return kpis;
    const now = new Date();
    const cairoTodayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now);
    const cutoffMs =
      reportPeriod === 'today'
        ? Date.parse(`${cairoTodayStr}T00:00:00+02:00`)
        : Date.now() - (reportPeriod === '7d' ? 7 : 30) * 86400000;

    const periodOrders = orders.filter((o) => {
      const ts = Date.parse(o.createdAt || '');
      return !Number.isNaN(ts) && ts >= cutoffMs;
    });
    const periodInteractions = interactions.filter((item) => {
      const ts = Date.parse(item.createdAt || '');
      return !Number.isNaN(ts) && ts >= cutoffMs;
    });
    return computeCallCenterKpis(periodOrders, tasksByOrderId, periodInteractions);
  }, [orders, tasksByOrderId, interactions, kpis, reportPeriod]);

  const callPortalUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/call` : 'https://sangoub.el7lm.com/call';

  function generateQuickAgentPassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(6);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    let suffix = '';
    for (let i = 0; i < bytes.length; i += 1) suffix += chars[bytes[i] % chars.length];
    setQuickAgentPassword(`San@${suffix}`);
  }

  async function handleQuickCreateAgent(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = quickAgentName.trim();
    const cleanEmail = quickAgentEmail.trim().toLowerCase();
    const cleanPhone = quickAgentPhone.trim();
    const cleanPassword = quickAgentPassword.trim();
    if (!cleanName || !cleanEmail || !cleanPhone) {
      await showAlert('أدخل الاسم والبريد الإلكتروني ورقم الهاتف.');
      return;
    }
    if (cleanPassword.length < 6) {
      await showAlert('كلمة المرور يجب أن لا تقل عن 6 خانات.');
      return;
    }
    setCreatingAgent(true);
    try {
      const res = await adminApi('users', {
        action: 'create',
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: cleanPassword,
        role: 'admin',
        duty: 'call_center',
        adminDuty: 'call_center',
        allowAdmin: true,
        reason: 'إنشاء حساب موظف كول سنتر مباشر من بوابة الكول سنتر',
      });
      await loadBootstrap();
      setQuickAgentOpen(false);
      setQuickAgentName('');
      setQuickAgentEmail('');
      setQuickAgentPhone('');
      setQuickAgentPassword('');
      setCreatedAgentAccess({
        uid: res?.uid || res?.id,
        email: cleanEmail,
        fullName: cleanName,
        phone: cleanPhone,
        password: cleanPassword,
      });
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر إنشاء حساب موظف الكول سنتر.');
    } finally {
      setCreatingAgent(false);
    }
  }

  function handleExportPerformanceCsv() {
    const header = ['الموظف', 'الطلبات المسندة', 'تأكيدات المكالمة الأولى', 'فلواب المكالمة الثانية', 'المكالمات والواتساب المسجلة'];
    const rows = reportKpis.agentStats.map((st) => [
      st.agentName,
      String(st.assignedCount),
      String(st.confirmedCount),
      String(st.followupsCompleted),
      String(st.interactionsCount),
    ]);
    const csvContent =
      '\uFEFF' +
      [header, ...rows]
        .map((cols) => cols.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
        .join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sangoub-call-center-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const getStoreInfoForOrder = useCallback(
    (order: Order) => {
      const storeId = order.storeId || order.storeIds?.[0] || '';
      const store = stores.find(
        (s) =>
          (storeId && (s.id === storeId || matchStoreId(s.id, storeId))) ||
          (order.storeName && s.name === order.storeName) ||
          (order.restaurantName && s.name === order.restaurantName)
      );
      const staffMember = staff.find(
        (m) =>
          m.role === 'restaurant' &&
          m.phone &&
          ((store && (m.storeId === store.id || matchStoreId(m.storeId || '', store.id))) ||
            (storeId && m.storeId === storeId))
      );
      return {
        name: store?.name || order.storeName || order.restaurantName || 'المتجر',
        phone: staffMember?.phone || (store as any)?.phone || '',
        slug: store ? getStoreSlug(store) : '',
      };
    },
    [stores, staff]
  );

  const getCourierInfoForOrder = useCallback(
    (order: Order) => {
      const matched = order.courierId
        ? couriers.find((c) => c.id === order.courierId) ||
          staff.find((s) => s.id === order.courierId)
        : undefined;
      return {
        name: order.courierName || matched?.name || 'لم يُعيّن بعد',
        phone: order.courierPhone || matched?.phone || '',
      };
    },
    [couriers, staff]
  );

  const confirmationQueue = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders
      .filter((order) => {
        if (order.orderStatus === 'cancelled') return false;
        const task = tasksByOrderId.get(order.id) || emptyTask(order.id);
        const isPendingTransfer =
          (order.paymentMethod === 'instapay' || order.paymentMethod === 'vodafone_cash') &&
          order.paymentStatus !== 'paid';

        if (confirmFilter === 'mine' && task.assignedAgentId !== actor.id) return false;
        if (confirmFilter === 'unassigned' && task.assignedAgentId) return false;
        if (confirmFilter === 'transfers' && !isPendingTransfer) return false;
        if (confirmFilter === 'no_answer' && task.confirmStatus !== 'no_answer') return false;
        if (confirmFilter === 'confirmed' && task.confirmStatus !== 'confirmed') return false;
        if (confirmFilter === 'all' && order.orderStatus === 'delivered' && task.confirmStatus === 'confirmed') {
          return false;
        }

        if (!q) return true;
        return [
          order.orderNumber,
          order.profileName,
          order.phone,
          order.deliveryAddress,
          order.address,
          order.ministry,
          order.storeName,
          order.restaurantName,
          order.courierName,
        ].some((val) => String(val || '').toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const ta = tasksByOrderId.get(a.id)?.confirmStatus || 'pending';
        const tb = tasksByOrderId.get(b.id)?.confirmStatus || 'pending';
        const rank = (st: CallConfirmStatus) =>
          st === 'pending' ? 0 : st === 'in_progress' ? 1 : st === 'no_answer' ? 2 : 3;
        return rank(ta) - rank(tb) || b.createdAt.localeCompare(a.createdAt);
      });
  }, [orders, tasksByOrderId, confirmFilter, searchTerm, actor.id]);

  const followupQueue = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders
      .filter((order) => {
        if (order.orderStatus !== 'delivered') return false;
        const task = tasksByOrderId.get(order.id) || emptyTask(order.id);
        if (followupFilter === 'pending' && task.followupStatus !== 'pending' && task.followupStatus !== 'no_answer') {
          return false;
        }
        if (followupFilter === 'mine' && task.assignedAgentId !== actor.id) return false;
        if (followupFilter === 'escalation' && (!task.needsEscalation || task.escalationResolved)) return false;
        if (followupFilter === 'completed' && task.followupStatus !== 'completed') return false;
        if (followupFilter === 'no_answer' && task.followupStatus !== 'no_answer') return false;

        if (!q) return true;
        return [
          order.orderNumber,
          order.profileName,
          order.phone,
          order.storeName,
          order.restaurantName,
          order.courierName,
        ].some((val) => String(val || '').toLowerCase().includes(q));
      })
      .sort((a, b) => (b.deliveredAt || b.createdAt).localeCompare(a.deliveredAt || a.createdAt));
  }, [orders, tasksByOrderId, followupFilter, searchTerm, actor.id]);

  const visibleQueue = activeTab === 'followup' ? followupQueue : confirmationQueue;

  const selectedOrder = useMemo(() => {
    if (!visibleQueue.length) return orders.find((o) => o.id === selectedOrderId) || null;
    return visibleQueue.find((o) => o.id === selectedOrderId) || visibleQueue[0];
  }, [visibleQueue, orders, selectedOrderId]);

  const selectedTask = useMemo(() => {
    if (!selectedOrder) return null;
    return tasksByOrderId.get(selectedOrder.id) || emptyTask(selectedOrder.id);
  }, [selectedOrder, tasksByOrderId]);

  useEffect(() => {
    if (!selectedOrder) return;
    if (selectedOrder.id !== selectedOrderId) {
      setSelectedOrderId(selectedOrder.id);
    }
    const task = tasksByOrderId.get(selectedOrder.id) || emptyTask(selectedOrder.id);
    setDraftConfirmStatus(task.confirmStatus);
    setDraftAddressVerified(task.addressVerified);
    setDraftItemsVerified(task.itemsVerified);
    setDraftAmountVerified(task.amountVerified);
    setDraftPaymentVerified(
      task.paymentVerified || selectedOrder.paymentStatus === 'paid'
    );
    setDraftConfirmNotes(task.confirmNotes || '');
    setDraftFollowupStatus(task.followupStatus);
    setDraftServiceRating(task.serviceRating ?? null);
    setDraftCourierRating(task.courierRating ?? null);
    setDraftOrderRating(task.orderRating ?? null);
    setDraftIssueCategory(task.issueCategory || 'none');
    setDraftNeedsEscalation(task.needsEscalation);
    setDraftEscalationResolved(task.escalationResolved);
    setDraftFollowupNotes(task.followupNotes || '');
    setReceiptUrlPreview(null);
    setTransferReferenceInput(selectedOrder.paymentReference || '');
  }, [selectedOrder?.id, tasksByOrderId]);

  const orderInteractions = useMemo(
    () =>
      selectedOrder
        ? interactions.filter((item) => item.orderId === selectedOrder.id)
        : [],
    [selectedOrder, interactions]
  );

  const stageTemplates = useMemo(() => {
    const preferredStage: CallStage = activeTab === 'followup' ? 'followup' : 'confirmation';
    return templates
      .filter((t) => t.isActive && t.targetType === activeContactTarget)
      .sort((a, b) => {
        const aMatch = a.stage === preferredStage ? 0 : 1;
        const bMatch = b.stage === preferredStage ? 0 : 1;
        return aMatch - bMatch || a.sortOrder - b.sortOrder;
      });
  }, [templates, activeContactTarget, activeTab]);

  useEffect(() => {
    if (!selectedOrder) {
      setCustomWaMessage('');
      return;
    }
    const matching =
      stageTemplates.find((t) => t.key === selectedTemplateKey) || stageTemplates[0];
    if (matching) {
      setSelectedTemplateKey(matching.key);
      const storeInfo = getStoreInfoForOrder(selectedOrder);
      const courierInfo = getCourierInfoForOrder(selectedOrder);
      const addr = formatCleanOrderAddress({
        address: selectedOrder.deliveryAddress || selectedOrder.address || selectedOrder.ministry,
        building: selectedOrder.buildingNumber,
        floor: selectedOrder.floorNumber,
        room: selectedOrder.roomNumber,
      });
      setCustomWaMessage(
        renderCallTemplate(matching.body, {
          customerName: selectedOrder.profileName,
          orderNumber: selectedOrder.orderNumber,
          amount: formatEGP(selectedOrder.total),
          address: addr,
          storeName: storeInfo.name,
          courierName: courierInfo.name,
          paymentMethod: paymentMethodName(selectedOrder.paymentMethod),
        })
      );
    } else {
      setCustomWaMessage('');
    }
  }, [
    selectedOrder?.id,
    activeContactTarget,
    selectedTemplateKey,
    stageTemplates,
    getStoreInfoForOrder,
    getCourierInfoForOrder,
  ]);

  const upsertLocalTask = (task: OrderCallTask) => {
    setTasksByOrderId((prev) => {
      const next = new Map(prev);
      next.set(task.orderId, task);
      return next;
    });
  };

  async function handleClaimOrder(orderId: string, agentId: string | null, force = false) {
    if (!schemaReady) {
      await showAlert('شغّل ملف SQL الخاص بالكول سنتر في Supabase أولاً لتفعيل حفظ التوزيع والمتابعة.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await authenticatedApi('/api/call-center', {
        action: 'claim',
        orderId,
        agentId,
        force,
      });
      if (res?.task) upsertLocalTask(res.task);
    } catch (error: any) {
      if (error?.status === 409) {
        const takeOver = await confirmAction(
          `${error.message}\nهل تريد نقل المهمة إليك الآن؟`,
          'سحب مهمة المتابعة',
          'نقل إليّ'
        );
        if (takeOver) {
          await handleClaimOrder(orderId, actor.id, true);
        }
      } else {
        await showAlert(error?.message || 'تعذر تحديث إسناد الطلب.');
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAutoDistribute() {
    if (!schemaReady) {
      await showAlert('شغّل ملف SQL الخاص بالكول سنتر في Supabase أولاً لتفعيل التوزيع التلقائي.');
      return;
    }
    const targetOrderIds = visibleQueue
      .filter((o) => !tasksByOrderId.get(o.id)?.assignedAgentId)
      .map((o) => o.id);
    if (!targetOrderIds.length) {
      await showAlert('كل الطلبات الظاهرة في هذا الطابور مسندة بالفعل لموظفين.');
      return;
    }
    if (!selectedAgentIdsForDistribute.length) {
      await showAlert('اختر موظفاً واحداً على الأقل لتوزيع الطلبات عليه.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await authenticatedApi('/api/call-center', {
        action: 'auto-assign',
        stage: activeTab === 'followup' ? 'followup' : 'confirmation',
        orderIds: targetOrderIds,
        agentIds: selectedAgentIdsForDistribute,
      });
      for (const task of Array.isArray(res?.tasks) ? res.tasks : []) {
        if (task?.orderId) upsertLocalTask(task);
      }
      setDistributeOpen(false);
      await showAlert(`تم توزيع ${res?.assignedCount || 0} طلب بالتساوي على الفريق.`);
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر تنفيذ التوزيع التلقائي.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleLogInteraction(
    targetType: CallTargetType,
    channel: CallChannel,
    outcome: CallOutcome,
    extra: { templateKey?: string; messagePreview?: string; notes?: string } = {}
  ) {
    if (!selectedOrder) return;
    const storeInfo = getStoreInfoForOrder(selectedOrder);
    const courierInfo = getCourierInfoForOrder(selectedOrder);
    const targetName =
      targetType === 'customer'
        ? selectedOrder.profileName
        : targetType === 'merchant'
        ? storeInfo.name
        : courierInfo.name;
    const targetPhone =
      targetType === 'customer'
        ? selectedOrder.phone
        : targetType === 'merchant'
        ? storeInfo.phone
        : courierInfo.phone;

    const stage: CallStage =
      activeTab === 'followup'
        ? 'followup'
        : targetType === 'customer'
        ? 'confirmation'
        : 'operations';

    if (channel === 'whatsapp') {
      const waUrl = buildWhatsAppUrl(targetPhone, extra.messagePreview || customWaMessage);
      if (!waUrl) {
        await showAlert('رقم الهاتف غير متوفر أو غير صالح لإرسال رسالة واتساب.');
        return;
      }
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    } else if (channel === 'phone_call' && outcome === 'answered' && !extra.notes) {
      const tel = buildTelUrl(targetPhone);
      if (tel) window.location.href = tel;
    }

    if (!schemaReady) return;
    try {
      const res = await authenticatedApi('/api/call-center', {
        action: 'log-interaction',
        orderId: selectedOrder.id,
        targetType,
        targetName,
        targetPhone,
        channel,
        stage,
        outcome,
        templateKey: extra.templateKey || selectedTemplateKey || undefined,
        messagePreview: extra.messagePreview || undefined,
        notes: extra.notes || interactionNote || '',
      });
      if (res?.interaction) {
        setInteractions((prev) => [res.interaction, ...prev]);
      }
      if (res?.task) upsertLocalTask(res.task);
      setInteractionNote('');
    } catch (error: any) {
      console.warn('[CallCenter] log-interaction notice:', error);
    }
  }

  async function handleSaveConfirmation(overrideStatus?: CallConfirmStatus) {
    if (!selectedOrder) return;
    if (!schemaReady) {
      await showAlert('شغّل ملف SQL الخاص بالكول سنتر في Supabase أولاً لتفعيل الحفظ.');
      return;
    }
    const statusToSave = overrideStatus || draftConfirmStatus;
    setBusyAction(true);
    try {
      const res = await authenticatedApi('/api/call-center', {
        action: 'save-confirmation',
        orderId: selectedOrder.id,
        confirmStatus: statusToSave,
        addressVerified: draftAddressVerified,
        itemsVerified: draftItemsVerified,
        amountVerified: draftAmountVerified,
        paymentVerified: draftPaymentVerified,
        confirmNotes: draftConfirmNotes,
        incrementAttempt: statusToSave === 'no_answer' || statusToSave === 'confirmed',
      });
      if (res?.task) upsertLocalTask(res.task);
      setDraftConfirmStatus(statusToSave);
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر حفظ بيانات المكالمة الأولى.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveFollowup(overrideStatus?: CallFollowupStatus) {
    if (!selectedOrder) return;
    if (!schemaReady) {
      await showAlert('شغّل ملف SQL الخاص بالكول سنتر في Supabase أولاً لتفعيل الحفظ.');
      return;
    }
    const statusToSave = overrideStatus || draftFollowupStatus;
    setBusyAction(true);
    try {
      const res = await authenticatedApi('/api/call-center', {
        action: 'save-followup',
        orderId: selectedOrder.id,
        followupStatus: statusToSave,
        serviceRating: draftServiceRating,
        courierRating: draftCourierRating,
        orderRating: draftOrderRating,
        issueCategory: draftIssueCategory,
        needsEscalation: draftNeedsEscalation,
        escalationResolved: draftEscalationResolved,
        followupNotes: draftFollowupNotes,
        incrementAttempt: statusToSave === 'no_answer' || statusToSave === 'completed',
      });
      if (res?.task) upsertLocalTask(res.task);
      setDraftFollowupStatus(statusToSave);
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر حفظ مكالمة الفلواب والتقييم.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleViewReceipt(orderId: string) {
    setLoadingReceipt(true);
    try {
      const res = await authenticatedApi('/api/admin-data', {
        action: 'view-transfer-receipt',
        orderId,
      });
      if (res?.receipt) {
        setReceiptUrlPreview(res.receipt);
      } else {
        await showAlert('لا يوجد إيصال مرفق لهذا الطلب.');
      }
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر تحميل إيصال التحويل.');
    } finally {
      setLoadingReceipt(false);
    }
  }

  async function handleApproveTransfer(orderId: string) {
    const ref = transferReferenceInput.trim();
    if (!ref) {
      await showAlert('أدخل الرقم المرجعي للتحويل المالي قبل الاعتماد.');
      return;
    }
    setReviewingTransfer(true);
    try {
      await authenticatedApi('/api/admin-data', {
        action: 'review-transfer-receipt',
        orderId,
        reference: ref,
      });
      setDraftPaymentVerified(true);
      onOrderRefresh?.();
      await showAlert('تم اعتماد استلام التحويل المالي بنجاح.');
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر اعتماد التحويل المالي.');
    } finally {
      setReviewingTransfer(false);
    }
  }

  async function handleSaveTemplate() {
    if (!editingTemplate?.title?.trim() || !editingTemplate?.body?.trim()) {
      await showAlert('اكتب عنوان القالب ونص الرسالة أولاً.');
      return;
    }
    if (!schemaReady) {
      await showAlert('شغّل ملف SQL الخاص بالكول سنتر في Supabase أولاً لحفظ القوالب.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await authenticatedApi('/api/call-center', {
        action: 'save-template',
        key: editingTemplate.key,
        title: editingTemplate.title,
        targetType: editingTemplate.targetType || 'customer',
        stage: editingTemplate.stage || 'confirmation',
        body: editingTemplate.body,
        sortOrder: editingTemplate.sortOrder || 90,
        isActive: editingTemplate.isActive !== false,
      });
      if (res?.template) {
        setTemplates((prev) => {
          const exists = prev.some((t) => t.key === res.template.key);
          return exists
            ? prev.map((t) => (t.key === res.template.key ? res.template : t))
            : [...prev, res.template];
        });
      }
      setEditingTemplate(null);
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر حفظ القالب.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteTemplate(tpl: CallTemplate) {
    if (!schemaReady || tpl.id.startsWith('default-')) return;
    const confirmed = await confirmAction(
      `حذف قالب "${tpl.title}"؟`,
      'حذف قالب واتساب',
      'حذف'
    );
    if (!confirmed) return;
    setBusyAction(true);
    try {
      await authenticatedApi('/api/call-center', { action: 'delete-template', id: tpl.id });
      setTemplates((prev) => prev.filter((item) => item.id !== tpl.id));
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر حذف القالب.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleResetDefaultTemplates() {
    if (!schemaReady) {
      await showAlert('شغّل ملف SQL الخاص بالكول سنتر في Supabase أولاً لتحديث القوالب.');
      return;
    }
    const confirmed = await confirmAction(
      'تحديث القوالب الثمانية الافتراضية في قاعدة البيانات لاستخدام صيغة «سنجوب لتكنولوجيا التوصيل»؟',
      'تحديث القوالب بصيغة سنجوب',
      'تحديث الآن'
    );
    if (!confirmed) return;
    setBusyAction(true);
    try {
      const res = await authenticatedApi('/api/call-center', { action: 'reset-default-templates' });
      if (Array.isArray(res?.templates) && res.templates.length > 0) {
        setTemplates((prev) => {
          const custom = prev.filter((t) => !res.templates.some((r: CallTemplate) => r.key === t.key));
          return [...res.templates, ...custom];
        });
      }
      await showAlert('تم تحديث القوالب الافتراضية بصيغة «سنجوب لتكنولوجيا التوصيل».');
    } catch (error: any) {
      await showAlert(error?.message || 'تعذر تحديث القوالب الافتراضية.');
    } finally {
      setBusyAction(false);
    }
  }

  const filteredLogs = useMemo(() => {
    return interactions.filter((item) => {
      if (logAgentFilter && item.agentId !== logAgentFilter) return false;
      if (logTargetFilter && item.targetType !== logTargetFilter) return false;
      if (logChannelFilter && item.channel !== logChannelFilter) return false;
      return true;
    });
  }, [interactions, logAgentFilter, logTargetFilter, logChannelFilter]);

  const activeOrderStore = selectedOrder ? getStoreInfoForOrder(selectedOrder) : null;
  const activeOrderCourier = selectedOrder ? getCourierInfoForOrder(selectedOrder) : null;
  const currentTargetPhone = !selectedOrder
    ? ''
    : activeContactTarget === 'customer'
    ? selectedOrder.phone
    : activeContactTarget === 'merchant'
    ? activeOrderStore?.phone || ''
    : activeOrderCourier?.phone || '';
  const currentTargetName = !selectedOrder
    ? ''
    : activeContactTarget === 'customer'
    ? selectedOrder.profileName
    : activeContactTarget === 'merchant'
    ? activeOrderStore?.name || 'المتجر'
    : activeOrderCourier?.name || 'المندوب';

  async function handleQuickOrderContact(
    order: Order,
    channel: 'phone_call' | 'whatsapp'
  ) {
    const storeInfo = getStoreInfoForOrder(order);
    const courierInfo = getCourierInfoForOrder(order);
    const targetPhone = order.phone || '';
    const stage: CallStage = activeTab === 'followup' ? 'followup' : 'confirmation';

    if (channel === 'whatsapp') {
      const preferredKey =
        stage === 'followup'
          ? 'cust_followup_rating'
          : (order.paymentMethod === 'instapay' || order.paymentMethod === 'vodafone_cash') &&
            order.paymentStatus !== 'paid'
          ? 'cust_transfer_review'
          : 'cust_confirm_order';
      const tpl =
        templates.find((t) => t.isActive && t.key === preferredKey) ||
        templates.find((t) => t.isActive && t.targetType === 'customer' && t.stage === stage) ||
        templates.find((t) => t.isActive && t.targetType === 'customer');
      const cleanAddr = formatCleanOrderAddress({
        address: order.deliveryAddress || order.address || order.ministry,
        building: order.buildingNumber,
        floor: order.floorNumber,
        room: order.roomNumber,
      });
      const messageText = tpl
        ? renderCallTemplate(tpl.body, {
            customerName: order.profileName,
            orderNumber: order.orderNumber,
            amount: formatEGP(order.total),
            address: cleanAddr,
            storeName: storeInfo.name,
            courierName: courierInfo.name,
            paymentMethod: paymentMethodName(order.paymentMethod),
          })
        : `أهلاً بك يا ${order.profileName || 'عميلنا العزيز'}، معاك فريق كول سنتر سنجوب بخصوص طلب رقم ${order.orderNumber}.`;
      const waUrl = buildWhatsAppUrl(targetPhone, messageText);
      if (!waUrl) {
        await showAlert('رقم هاتف العميل غير متوفر أو غير صالح لإرسال رسالة واتساب.');
        return;
      }
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      if (schemaReady) {
        try {
          const res = await authenticatedApi('/api/call-center', {
            action: 'log-interaction',
            orderId: order.id,
            targetType: 'customer',
            targetName: order.profileName,
            targetPhone,
            channel: 'whatsapp',
            stage,
            outcome: 'whatsapp_sent',
            templateKey: tpl?.key || undefined,
            messagePreview: messageText,
            notes: 'إرسال واتساب سريع من قائمة الموبايل',
          });
          if (res?.interaction) {
            setInteractions((prev) => [res.interaction, ...prev]);
          }
          if (res?.task) upsertLocalTask(res.task);
        } catch (error) {
          console.warn('[CallCenterMobile] quick whatsapp log error:', error);
        }
      }
      return;
    }

    const telUrl = buildTelUrl(targetPhone);
    if (!telUrl) {
      await showAlert('رقم هاتف العميل غير متوفر لإجراء المكالمة.');
      return;
    }
    window.location.href = telUrl;
    if (schemaReady) {
      try {
        const res = await authenticatedApi('/api/call-center', {
          action: 'log-interaction',
          orderId: order.id,
          targetType: 'customer',
          targetName: order.profileName,
          targetPhone,
          channel: 'phone_call',
          stage,
          outcome: 'answered',
          notes: 'اتصال سريع من قائمة الموبايل',
        });
        if (res?.interaction) {
          setInteractions((prev) => [res.interaction, ...prev]);
        }
        if (res?.task) upsertLocalTask(res.task);
      } catch (error) {
        console.warn('[CallCenterMobile] quick phone log error:', error);
      }
    }
  }

  return (
    <div className="space-y-5 text-slate-900" dir="rtl">
      {isMobileViewport ? (
        <CallCenterMobileView
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          loading={loading}
          busyAction={busyAction}
          schemaReady={schemaReady}
          canManageTeam={canManageTeam}
          callPortalUrl={callPortalUrl}
          copiedPortalLink={copiedPortalLink}
          onCopyPortalLink={() => {
            navigator.clipboard?.writeText(callPortalUrl);
            setCopiedPortalLink(true);
            setTimeout(() => setCopiedPortalLink(false), 1800);
          }}
          onOpenQuickAgent={() => {
            generateQuickAgentPassword();
            setQuickAgentOpen(true);
          }}
          onOpenDistribute={() => setDistributeOpen(true)}
          onRefresh={() => void loadBootstrap()}
          kpis={kpis}
          reportPeriod={reportPeriod}
          setReportPeriod={setReportPeriod}
          reportKpis={reportKpis}
          confirmFilter={confirmFilter}
          setConfirmFilter={setConfirmFilter}
          followupFilter={followupFilter}
          setFollowupFilter={setFollowupFilter}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          visibleQueue={visibleQueue}
          confirmQueueCount={kpis.pendingConfirmations}
          followupQueueCount={kpis.pendingFollowups}
          tasksByOrderId={tasksByOrderId}
          selectedOrder={selectedOrder}
          setSelectedOrderId={setSelectedOrderId}
          agents={agents}
          actor={actor}
          getStoreInfoForOrder={getStoreInfoForOrder}
          getCourierInfoForOrder={getCourierInfoForOrder}
          onQuickOrderContact={handleQuickOrderContact}
          onClaimOrder={handleClaimOrder}
          activeContactTarget={activeContactTarget}
          setActiveContactTarget={setActiveContactTarget}
          currentTargetPhone={currentTargetPhone}
          currentTargetName={currentTargetName}
          stageTemplates={stageTemplates}
          selectedTemplateKey={selectedTemplateKey}
          setSelectedTemplateKey={setSelectedTemplateKey}
          customWaMessage={customWaMessage}
          setCustomWaMessage={setCustomWaMessage}
          interactionNote={interactionNote}
          setInteractionNote={setInteractionNote}
          onLogInteraction={handleLogInteraction}
          draftConfirmStatus={draftConfirmStatus}
          draftAddressVerified={draftAddressVerified}
          setDraftAddressVerified={setDraftAddressVerified}
          draftItemsVerified={draftItemsVerified}
          setDraftItemsVerified={setDraftItemsVerified}
          draftAmountVerified={draftAmountVerified}
          setDraftAmountVerified={setDraftAmountVerified}
          draftPaymentVerified={draftPaymentVerified}
          setDraftPaymentVerified={setDraftPaymentVerified}
          draftConfirmNotes={draftConfirmNotes}
          setDraftConfirmNotes={setDraftConfirmNotes}
          onSaveConfirmation={handleSaveConfirmation}
          draftFollowupStatus={draftFollowupStatus}
          draftServiceRating={draftServiceRating}
          setDraftServiceRating={setDraftServiceRating}
          draftCourierRating={draftCourierRating}
          setDraftCourierRating={setDraftCourierRating}
          draftOrderRating={draftOrderRating}
          setDraftOrderRating={setDraftOrderRating}
          draftIssueCategory={draftIssueCategory}
          setDraftIssueCategory={setDraftIssueCategory}
          draftNeedsEscalation={draftNeedsEscalation}
          setDraftNeedsEscalation={setDraftNeedsEscalation}
          draftEscalationResolved={draftEscalationResolved}
          setDraftEscalationResolved={setDraftEscalationResolved}
          draftFollowupNotes={draftFollowupNotes}
          setDraftFollowupNotes={setDraftFollowupNotes}
          onSaveFollowup={handleSaveFollowup}
          loadingReceipt={loadingReceipt}
          receiptUrlPreview={receiptUrlPreview}
          setReceiptUrlPreview={setReceiptUrlPreview}
          transferReferenceInput={transferReferenceInput}
          setTransferReferenceInput={setTransferReferenceInput}
          reviewingTransfer={reviewingTransfer}
          onViewReceipt={handleViewReceipt}
          onApproveTransfer={handleApproveTransfer}
          orderInteractions={orderInteractions}
          filteredLogs={filteredLogs}
          interactionsCount={interactions.length}
          logAgentFilter={logAgentFilter}
          setLogAgentFilter={setLogAgentFilter}
          logTargetFilter={logTargetFilter}
          setLogTargetFilter={setLogTargetFilter}
          logChannelFilter={logChannelFilter}
          setLogChannelFilter={setLogChannelFilter}
          onExportPerformanceCsv={handleExportPerformanceCsv}
          templates={templates}
          editingTemplate={editingTemplate}
          setEditingTemplate={setEditingTemplate}
          onSaveTemplate={handleSaveTemplate}
          onDeleteTemplate={handleDeleteTemplate}
          onResetDefaultTemplates={handleResetDefaultTemplates}
        />
      ) : (
        <>
      {/* Header */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#15323E] text-white flex items-center justify-center shrink-0">
            <Headset size={22} />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-950">
              مركز الكول سنتر ومتابعة الطلبات والتقييم
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              تأكيد الموقع والقيمة والتحويل المالي قبل التسليم · تواصل واتساب واتصال مع العميل والتاجر والمندوب · مكالمة الفلواب والتقييم بعد التسليم
            </p>
            {canManageTeam && (
              <div className="mt-2 inline-flex items-center gap-2 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1 text-[11px]">
                <span className="text-slate-500 font-bold">رابط دخول الموظفين:</span>
                <code dir="ltr" className="font-mono font-bold text-[#15323E]">{callPortalUrl}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(callPortalUrl);
                    setCopiedPortalLink(true);
                    setTimeout(() => setCopiedPortalLink(false), 1800);
                  }}
                  className="text-orange-600 hover:text-orange-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedPortalLink ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copiedPortalLink ? 'تم النسخ' : 'نسخ'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageTeam && (
            <>
              <button
                type="button"
                onClick={() => {
                  generateQuickAgentPassword();
                  setQuickAgentOpen(true);
                }}
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <UserPlus size={15} />
                <span>إضافة موظف كول سنتر</span>
              </button>
              <button
                type="button"
                onClick={() => setDistributeOpen(true)}
                className="h-9 px-3.5 rounded-xl bg-[#FF5900] hover:bg-[#E04E00] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Users size={15} />
                <span>توزيع تلقائي بالتساوي</span>
              </button>
            </>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadBootstrap()}
            data-standalone={standalone ? 'true' : 'false'}
            className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>تحديث البيانات</span>
          </button>
        </div>
      </div>

      {/* Schema notice if migration hasn't been executed yet */}
      {!schemaReady && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-amber-950"
        >
          <AlertTriangle size={19} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <strong className="block font-black text-sm mb-1">
              جداول الكول سنتر غير مفعّلة بعد في Supabase
            </strong>
            يمكنك استعراض الطلبات والاتصال وفتح الواتساب الآن، ولحفظ التأكيدات والتقييمات وسجل المكالمات شغّل ملف الترحيل{' '}
            <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono text-[11px]" dir="ltr">
              supabase/migrations/20261217100000_call_center_system.sql
            </code>{' '}
            في SQL Editor.
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">بانتظار المكالمة الأولى</p>
          <p className="text-xl font-black text-amber-600 mt-1 tabular-nums">
            {kpis.pendingConfirmations}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">تحويلات مالية معلّقة</p>
          <p className="text-xl font-black text-rose-600 mt-1 tabular-nums">
            {kpis.pendingTransferReviews}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">طلبات مؤكدة</p>
          <p className="text-xl font-black text-emerald-700 mt-1 tabular-nums">
            {kpis.confirmedCount}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">بانتظار الفلواب (الثانية)</p>
          <p className="text-xl font-black text-[#15323E] mt-1 tabular-nums">
            {kpis.pendingFollowups}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">شكاوى تحتاج تصعيد</p>
          <p className="text-xl font-black text-rose-700 mt-1 tabular-nums">
            {kpis.openEscalations}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <p className="text-[11px] font-bold text-slate-500">متوسط تقييم الخدمة</p>
          <p className="text-xl font-black text-amber-600 mt-1 tabular-nums flex items-center gap-1">
            <Star size={16} className="fill-amber-400 text-amber-500" />
            <span>{kpis.avgServiceRating ?? '—'}</span>
          </p>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-2 flex-wrap bg-white p-2 rounded-2xl border border-slate-200">
        {(
          [
            {
              id: 'confirmation',
              label: `المكالمة الأولى: التأكيد (${confirmationQueue.length})`,
              icon: ClipboardCheck,
            },
            {
              id: 'followup',
              label: `المكالمة الثانية: الفلواب والتقييم (${kpis.pendingFollowups})`,
              icon: Star,
            },
            {
              id: 'logs',
              label: `سجل المكالمات وأداء الفريق (${interactions.length})`,
              icon: FileText,
            },
            {
              id: 'templates',
              label: `قوالب الواتساب القصيرة (${templates.length})`,
              icon: MessageCircle,
            },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`h-9 px-3.5 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition-colors ${
              activeTab === id
                ? 'bg-[#15323E] text-white'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700'
            }`}
          >
            <Icon size={15} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1 & TAB 2: QUEUE + WORKSTATION */}
      {(activeTab === 'confirmation' || activeTab === 'followup') && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left Queue Panel */}
          <div className="xl:col-span-5 rounded-2xl bg-white border border-slate-200 p-3.5 space-y-3">
            <div className="relative">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="بحث برقم الطلب، اسم العميل، الهاتف، التاجر، أو المندوب..."
                className="w-full h-9 pr-9 pl-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-orange-500"
              />
            </div>

            {activeTab === 'confirmation' ? (
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'النشطة' },
                    { id: 'mine', label: 'مهامي' },
                    { id: 'unassigned', label: 'غير مسندة' },
                    { id: 'transfers', label: 'تحويل مالي' },
                    { id: 'no_answer', label: 'لم يرد' },
                    { id: 'confirmed', label: 'المؤكدة' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setConfirmFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      confirmFilter === f.id
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'pending', label: 'بانتظار المتابعة' },
                    { id: 'mine', label: 'مهامي' },
                    { id: 'escalation', label: 'تصعيد/شكاوى' },
                    { id: 'no_answer', label: 'لم يرد' },
                    { id: 'completed', label: 'تم التقييم' },
                    { id: 'all', label: 'كل المكتملة' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFollowupFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      followupFilter === f.id
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2 max-h-[68vh] overflow-y-auto pr-0.5">
              {visibleQueue.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  لا توجد طلبات مطابقة للتصفية الحالية.
                </div>
              ) : (
                visibleQueue.map((order) => {
                  const task = tasksByOrderId.get(order.id) || emptyTask(order.id);
                  const isSelected = selectedOrder?.id === order.id;
                  const statusBadge =
                    activeTab === 'followup'
                      ? FOLLOWUP_STATUS_META[task.followupStatus]
                      : CONFIRM_STATUS_META[task.confirmStatus];
                  const isPendingTransfer =
                    (order.paymentMethod === 'instapay' || order.paymentMethod === 'vodafone_cash') &&
                    order.paymentStatus !== 'paid';

                  return (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => setSelectedOrderId(order.id)}
                      className={`w-full text-right rounded-xl border p-3 transition-all cursor-pointer space-y-1.5 ${
                        isSelected
                          ? 'border-orange-600 bg-orange-50/50 ring-2 ring-orange-600/15'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-950">
                          #{order.orderNumber} · {order.profileName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusBadge.badgeClass}`}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                        <span>{order.storeName || order.restaurantName || 'متجر'}</span>
                        <span className="font-black text-slate-900">{formatEGP(order.total)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} />
                          {elapsedLabel(order.createdAt)} · {adminOrderStatus[order.orderStatus] || order.orderStatus}
                        </span>
                        <div className="flex items-center gap-1">
                          {isPendingTransfer && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold">
                              مراجعة تحويل
                            </span>
                          )}
                          {task.assignedAgentName ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                              {task.assignedAgentName}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-bold">
                              غير مسند
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Workstation */}
          <div className="xl:col-span-7 space-y-4">
            {!selectedOrder || !selectedTask ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
                اختر طلباً من القائمة لبدء المكالمة أو مراجعة التفاصيل.
              </div>
            ) : (
              <>
                {/* Assignment & Order Summary Card */}
                <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-black text-slate-950">
                          طلب #{selectedOrder.orderNumber} — {selectedOrder.profileName}
                        </h2>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                          {adminOrderStatus[selectedOrder.orderStatus] || selectedOrder.orderStatus}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        الهاتف: <span dir="ltr" className="font-bold text-slate-800">{selectedOrder.phone || 'غير متوفر'}</span>
                        {' · '}
                        الإجمالي: <strong className="text-orange-600">{formatEGP(selectedOrder.total)}</strong>
                        {' · '}
                        الدفع: <strong>{paymentMethodName(selectedOrder.paymentMethod)}</strong>
                      </p>
                    </div>

                    {/* Claim / Reassign */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {selectedTask.assignedAgentId !== actor.id ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleClaimOrder(selectedOrder.id, actor.id)}
                          className="h-8 px-3 rounded-xl bg-[#15323E] hover:bg-[#0F2630] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <UserCheck size={14} />
                          <span>استلام المهمة</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleClaimOrder(selectedOrder.id, null, true)}
                          className="h-8 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          فك الاستلام ({selectedTask.assignedAgentName})
                        </button>
                      )}
                      {agents.length > 0 && (
                        <select
                          aria-label="إسناد إلى موظف كول سنتر"
                          value={selectedTask.assignedAgentId || ''}
                          onChange={(e) =>
                            void handleClaimOrder(
                              selectedOrder.id,
                              e.target.value ? e.target.value : null,
                              true
                            )
                          }
                          className="h-8 px-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                        >
                          <option value="">تحويل لموظف...</option>
                          {agents.map((ag) => (
                            <option key={ag.id} value={ag.id}>
                              {ag.name} {ag.isCallCenter ? '(كول سنتر)' : ''}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  {/* Location + Store + Courier grid */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                      <div className="flex items-center gap-1.5 font-black text-slate-800">
                        <MapPin size={14} className="text-orange-600" />
                        <span>عنوان التوصيل</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">
                        {selectedOrder.deliveryAddress || selectedOrder.address || selectedOrder.ministry || 'غير محدد'}
                      </p>
                      {(isMeaningfulAddressPart(selectedOrder.buildingNumber) ||
                        isMeaningfulAddressPart(selectedOrder.floorNumber) ||
                        isMeaningfulAddressPart(selectedOrder.roomNumber)) && (
                        <p className="text-[11px] text-slate-500">
                          {[
                            isMeaningfulAddressPart(selectedOrder.buildingNumber)
                              ? `مبنى ${selectedOrder.buildingNumber}`
                              : '',
                            isMeaningfulAddressPart(selectedOrder.floorNumber)
                              ? `دور ${selectedOrder.floorNumber}`
                              : '',
                            isMeaningfulAddressPart(selectedOrder.roomNumber)
                              ? `شقة/مكتب ${selectedOrder.roomNumber}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {selectedOrder.coordinates?.latitude && selectedOrder.coordinates?.longitude && (
                        <a
                          href={`https://www.google.com/maps?q=${selectedOrder.coordinates.latitude},${selectedOrder.coordinates.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-600 hover:underline pt-1"
                        >
                          <ExternalLink size={12} />
                          <span>فتح اللوكيشن على الخريطة</span>
                        </a>
                      )}
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                      <div className="flex items-center gap-1.5 font-black text-slate-800">
                        <StoreIcon size={14} className="text-teal-700" />
                        <span>التاجر / المتجر</span>
                      </div>
                      <p className="font-bold text-slate-900">{activeOrderStore?.name}</p>
                      <p className="text-[11px] text-slate-500" dir="ltr" style={{ textAlign: 'right' }}>
                        {activeOrderStore?.phone || 'لا يوجد رقم مسجل بالمتجر'}
                      </p>
                      {activeOrderStore?.slug && (
                        <a
                          href={`/stores/${encodeURIComponent(activeOrderStore.slug)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 hover:underline pt-1"
                        >
                          <ExternalLink size={12} />
                          <span>صفحة المتجر</span>
                        </a>
                      )}
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                      <div className="flex items-center gap-1.5 font-black text-slate-800">
                        <Bike size={14} className="text-indigo-700" />
                        <span>مندوب التوصيل</span>
                      </div>
                      <p className="font-bold text-slate-900">{activeOrderCourier?.name}</p>
                      <p className="text-[11px] text-slate-500" dir="ltr" style={{ textAlign: 'right' }}>
                        {activeOrderCourier?.phone || 'لم يُسند لمندوب بعد'}
                      </p>
                    </div>
                  </div>

                  {/* Order Items Summary */}
                  <div className="rounded-xl border border-slate-200 p-3 bg-white">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-black text-slate-800">
                        الأصناف ({selectedOrder.items?.length || 0})
                      </span>
                      <span className="text-[11px] text-slate-500">
                        الفرعي: {formatEGP(selectedOrder.subtotal)} · توصيل: {formatEGP(selectedOrder.deliveryFee)}
                        {selectedOrder.discount > 0 ? ` · خصم: -${formatEGP(selectedOrder.discount)}` : ''}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs text-slate-700 max-h-36 overflow-y-auto">
                      {(selectedOrder.items || []).length > 0 ? (
                        selectedOrder.items.map((item, idx) => (
                          <div key={item.id || idx} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0">
                            <span>
                              <strong className="text-slate-900">{item.quantity}x</strong> {item.product?.name}
                            </span>
                            <span className="font-bold tabular-nums">
                              {formatEGP(((item.product?.price || 0) + (item.extraPrice || 0)) * (item.quantity || 1))}
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="text-slate-500">{selectedOrder.itemsSummary || 'راجع تفاصيل الطلب'}</p>
                      )}
                    </div>
                    {selectedOrder.notes && (
                      <p className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded-lg">
                        ملاحظة العميل: {selectedOrder.notes}
                      </p>
                    )}
                  </div>

                  {/* Financial Transfer Review Box */}
                  {(selectedOrder.paymentMethod === 'instapay' ||
                    selectedOrder.paymentMethod === 'vodafone_cash') && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 text-xs font-black text-rose-900">
                          <Banknote size={16} />
                          <span>
                            مراجعة التحويل المالي ({paymentMethodName(selectedOrder.paymentMethod)})
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                            selectedOrder.paymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-white text-rose-700 border-rose-200'
                          }`}
                        >
                          {selectedOrder.paymentStatus === 'paid' ? 'تم تأكيد السداد' : 'بانتظار مراجعة التحويل'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingReceipt}
                          onClick={() => void handleViewReceipt(selectedOrder.id)}
                          className="h-8 px-3 rounded-lg bg-white border border-rose-200 text-rose-800 text-xs font-bold hover:bg-rose-100 cursor-pointer flex items-center gap-1.5"
                        >
                          {loadingReceipt && <Loader2 size={13} className="animate-spin" />}
                          <span>عرض صورة الإيصال</span>
                        </button>

                        {selectedOrder.paymentStatus !== 'paid' && (
                          <>
                            <input
                              type="text"
                              value={transferReferenceInput}
                              onChange={(e) => setTransferReferenceInput(e.target.value)}
                              placeholder="أدخل الرقم المرجعي للتحويل..."
                              className="h-8 px-2.5 rounded-lg border border-rose-200 bg-white text-xs flex-1 min-w-[160px]"
                            />
                            <button
                              type="button"
                              disabled={reviewingTransfer}
                              onClick={() => void handleApproveTransfer(selectedOrder.id)}
                              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer flex items-center gap-1.5"
                            >
                              {reviewingTransfer && <Loader2 size={13} className="animate-spin" />}
                              <span>اعتماد استلام التحويل</span>
                            </button>
                          </>
                        )}
                      </div>

                      {receiptUrlPreview && (
                        <div className="pt-2">
                          <img
                            src={receiptUrlPreview}
                            alt="إيصال التحويل"
                            className="max-h-64 rounded-xl border border-slate-200 object-contain bg-white"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 3-Party Contact Hub (Phone + Free WhatsApp Templates) */}
                <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="text-sm font-black text-slate-950 flex items-center gap-2">
                      <PhoneCall size={16} className="text-orange-600" />
                      <span>التواصل المباشر (اتصال شخصي + واتساب بقوالب جاهزة)</span>
                    </h3>
                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                      {(['customer', 'merchant', 'courier'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setActiveContactTarget(t);
                            setSelectedTemplateKey('');
                          }}
                          className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                            activeContactTarget === t
                              ? 'bg-white text-slate-950 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {TARGET_LABEL[t]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-xs">
                      <span className="text-slate-500">الطرف المختار: </span>
                      <strong className="text-slate-900">{currentTargetName}</strong>
                      {' · '}
                      <span dir="ltr" className="font-mono font-bold text-slate-700">
                        {currentTargetPhone || 'لا يوجد رقم هاتف'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={!currentTargetPhone}
                        onClick={() => void handleLogInteraction(activeContactTarget, 'phone_call', 'answered')}
                        className="h-8 px-3 rounded-lg bg-[#15323E] hover:bg-[#0F2630] disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <PhoneCall size={13} />
                        <span>اتصال الآن وتسجيل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleLogInteraction(activeContactTarget, 'phone_call', 'no_answer', {
                            notes: interactionNote || 'محاولة اتصال — لم يرد',
                          })
                        }
                        className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <PhoneMissed size={13} />
                        <span>لم يرد</span>
                      </button>
                    </div>
                  </div>

                  {/* WhatsApp Short Templates */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-bold text-slate-500">قوالب سريعة:</span>
                      {stageTemplates.map((tpl) => (
                        <button
                          key={tpl.key}
                          type="button"
                          onClick={() => setSelectedTemplateKey(tpl.key)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                            selectedTemplateKey === tpl.key
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
                          }`}
                        >
                          {tpl.title}
                        </button>
                      ))}
                    </div>

                    <textarea
                      rows={3}
                      value={customWaMessage}
                      onChange={(e) => setCustomWaMessage(e.target.value)}
                      placeholder="نص رسالة الواتساب..."
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-xs leading-relaxed focus:outline-none focus:border-emerald-600"
                    />

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={interactionNote}
                        onChange={(e) => setInteractionNote(e.target.value)}
                        placeholder="ملاحظة سريعة للسجل (اختياري)..."
                        className="h-9 px-3 rounded-xl border border-slate-200 text-xs flex-1"
                      />
                      <button
                        type="button"
                        disabled={!currentTargetPhone || !customWaMessage.trim()}
                        onClick={() =>
                          void handleLogInteraction(activeContactTarget, 'whatsapp', 'whatsapp_sent', {
                            templateKey: selectedTemplateKey,
                            messagePreview: customWaMessage,
                          })
                        }
                        className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Send size={14} />
                        <span>إرسال عبر واتساب وتسجيل</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Call #1 Checklist OR Call #2 Follow-up Card */}
                {activeTab === 'confirmation' ? (
                  <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-950 flex items-center gap-2">
                        <ClipboardCheck size={16} className="text-orange-600" />
                        <span>المكالمة الأولى: تأكيد المكان والقيمة والتحويل والأصناف</span>
                      </h3>
                      <span className="text-[11px] font-bold text-slate-500">
                        المحاولات: {selectedTask.confirmAttempts}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      {[
                        {
                          key: 'address',
                          label: 'تأكيد العنوان والمبنى/الدور',
                          checked: draftAddressVerified,
                          toggle: setDraftAddressVerified,
                        },
                        {
                          key: 'items',
                          label: 'مراجعة الأصناف والملاحظات مع العميل',
                          checked: draftItemsVerified,
                          toggle: setDraftItemsVerified,
                        },
                        {
                          key: 'amount',
                          label: `تأكيد القيمة الإجمالية (${formatEGP(selectedOrder.total)})`,
                          checked: draftAmountVerified,
                          toggle: setDraftAmountVerified,
                        },
                        {
                          key: 'payment',
                          label: `تأكيد طريقة الدفع / التحويل (${paymentMethodName(selectedOrder.paymentMethod)})`,
                          checked: draftPaymentVerified,
                          toggle: setDraftPaymentVerified,
                        },
                      ].map((item) => (
                        <label
                          key={item.key}
                          className={`flex items-center gap-2.5 rounded-xl border p-2.5 cursor-pointer ${
                            item.checked
                              ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950 font-bold'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={item.checked}
                            onChange={(e) => item.toggle(e.target.checked)}
                            className="rounded accent-emerald-600"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>

                    <textarea
                      rows={2}
                      value={draftConfirmNotes}
                      onChange={(e) => setDraftConfirmNotes(e.target.value)}
                      placeholder="ملاحظات مكالمة التأكيد (مثلاً: العميل أكد أن الاستلام من بوابة 2 أو أرسل إيصال إنستاباي)..."
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-xs"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveConfirmation('confirmed')}
                        className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 size={15} />
                        <span>اعتماد وتأكيد المكالمة الأولى</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveConfirmation('in_progress')}
                        className="h-9 px-3 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-bold cursor-pointer"
                      >
                        حفظ كجاري المتابعة
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveConfirmation('no_answer')}
                        className="h-9 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                      >
                        لم يرد (+1 محاولة)
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveConfirmation('cancelled_by_customer')}
                        className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        العميل طلب الإلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-950 flex items-center gap-2">
                        <Star size={16} className="text-amber-500 fill-amber-400" />
                        <span>المكالمة الثانية: فلواب الخدمة وتقييم المندوب والأوردر</span>
                      </h3>
                      <span className="text-[11px] font-bold text-slate-500">
                        المحاولات: {selectedTask.followupAttempts}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <StarRatingInput
                        label="تقييم الخدمة (سنجوب)"
                        value={draftServiceRating}
                        onChange={setDraftServiceRating}
                      />
                      <StarRatingInput
                        label="تقييم المندوب"
                        value={draftCourierRating}
                        onChange={setDraftCourierRating}
                      />
                      <StarRatingInput
                        label="تقييم الأوردر والمتجر"
                        value={draftOrderRating}
                        onChange={setDraftOrderRating}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          تصنيف الملاحظة / الشكوى
                        </label>
                        <select
                          value={draftIssueCategory}
                          onChange={(e) => setDraftIssueCategory(e.target.value)}
                          className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                        >
                          {ISSUE_CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-3 pt-4 sm:pt-5">
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-rose-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftNeedsEscalation}
                            onChange={(e) => setDraftNeedsEscalation(e.target.checked)}
                            className="accent-rose-600"
                          />
                          <ShieldAlert size={15} />
                          <span>يحتاج تصعيد للإدارة</span>
                        </label>
                        {draftNeedsEscalation && (
                          <label className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draftEscalationResolved}
                              onChange={(e) => setDraftEscalationResolved(e.target.checked)}
                              className="accent-emerald-600"
                            />
                            <span>تم الحل</span>
                          </label>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={draftFollowupNotes}
                      onChange={(e) => setDraftFollowupNotes(e.target.value)}
                      placeholder="رأى العميل وملاحظاته بعد استلام الأوردر..."
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-xs"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveFollowup('completed')}
                        className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 size={15} />
                        <span>حفظ وإغلاق مكالمة الفلواب</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveFollowup('no_answer')}
                        className="h-9 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                      >
                        العميل لم يرد
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveFollowup('skipped')}
                        className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        تجاوز المتابعة
                      </button>
                    </div>
                  </div>
                )}

                {/* Per-Order Timeline */}
                <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
                  <h3 className="text-xs font-black text-slate-800">
                    سجل الاتصالات والواتساب لهذا الطلب ({orderInteractions.length})
                  </h3>
                  {orderInteractions.length === 0 ? (
                    <p className="text-xs text-slate-400">لم تُسجّل مكالمات أو رسائل واتساب لهذا الطلب بعد.</p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {orderInteractions.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-black text-slate-800">
                              {item.agentName} · {CHANNEL_LABEL[item.channel]} مع {TARGET_LABEL[item.targetType]} ({item.targetName || '-'})
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {STAGE_LABEL[item.stage]} · {elapsedLabel(item.createdAt)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            النتيجة: <strong>{OUTCOME_LABEL[item.outcome]}</strong>
                            {item.notes ? ` — ${item.notes}` : ''}
                          </div>
                          {item.messagePreview && (
                            <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-100 rounded-lg px-2 py-1">
                              {item.messagePreview}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: LOGS & TEAM PERFORMANCE */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-600 ml-1">فترة القياس:</span>
              {(
                [
                  { id: 'today', label: 'اليوم' },
                  { id: '7d', label: 'آخر 7 أيام' },
                  { id: '30d', label: 'آخر 30 يوماً' },
                  { id: 'all', label: 'كل الفترات' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setReportPeriod(p.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                    reportPeriod === p.id
                      ? 'bg-[#15323E] text-white border-[#15323E]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportPerformanceCsv}
              className="h-8 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={14} />
              <span>تصدير تقرير الأداء (Excel)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <p className="text-xs text-slate-500 font-bold">متوسط تقييم الخدمة</p>
              <p className="text-2xl font-black text-slate-900 mt-1">{reportKpis.avgServiceRating ?? '—'} / 5</p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <p className="text-xs text-slate-500 font-bold">متوسط تقييم المناديب</p>
              <p className="text-2xl font-black text-slate-900 mt-1">{reportKpis.avgCourierRating ?? '—'} / 5</p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <p className="text-xs text-slate-500 font-bold">متوسط تقييم الطلبات</p>
              <p className="text-2xl font-black text-slate-900 mt-1">{reportKpis.avgOrderRating ?? '—'} / 5</p>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <h2 className="text-sm font-black text-slate-900">أداء فريق الكول سنتر والتوزيع الحالي</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 font-bold">الموظف</th>
                    <th className="p-2.5 font-bold">الطلبات المسندة</th>
                    <th className="p-2.5 font-bold">تأكيدات (مكالمة 1)</th>
                    <th className="p-2.5 font-bold">فلواب مكتمل (مكالمة 2)</th>
                    <th className="p-2.5 font-bold">مكالمات وواتساب مسجلة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportKpis.agentStats.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-400">
                        لا توجد حركات مسجلة لأعضاء الفريق في هذه الفترة.
                      </td>
                    </tr>
                  ) : (
                    reportKpis.agentStats.map((st) => (
                      <tr key={st.agentId}>
                        <td className="p-2.5 font-bold text-slate-900">{st.agentName}</td>
                        <td className="p-2.5 tabular-nums">{st.assignedCount}</td>
                        <td className="p-2.5 tabular-nums text-emerald-700 font-bold">{st.confirmedCount}</td>
                        <td className="p-2.5 tabular-nums text-indigo-700 font-bold">{st.followupsCompleted}</td>
                        <td className="p-2.5 tabular-nums">{st.interactionsCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-black text-slate-900">سجل جميع المكالمات ورسائل الواتساب</h2>
              <div className="flex flex-wrap gap-2 text-xs">
                <select
                  value={logAgentFilter}
                  onChange={(e) => setLogAgentFilter(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white"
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
                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="">كل الأطراف</option>
                  <option value="customer">العميل</option>
                  <option value="merchant">التاجر</option>
                  <option value="courier">المندوب</option>
                </select>
                <select
                  value={logChannelFilter}
                  onChange={(e) => setLogChannelFilter(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="">كل القنوات</option>
                  <option value="phone_call">مكالمة هاتفية</option>
                  <option value="whatsapp">واتساب</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 font-bold">الوقت</th>
                    <th className="p-2.5 font-bold">الموظف</th>
                    <th className="p-2.5 font-bold">الطرف</th>
                    <th className="p-2.5 font-bold">القناة</th>
                    <th className="p-2.5 font-bold">المرحلة</th>
                    <th className="p-2.5 font-bold">النتيجة والملاحظة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">
                        لا توجد مكالمات أو رسائل مطابقة.
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="p-2.5 whitespace-nowrap text-slate-500">{elapsedLabel(log.createdAt)}</td>
                        <td className="p-2.5 font-bold text-slate-900">{log.agentName}</td>
                        <td className="p-2.5">
                          {TARGET_LABEL[log.targetType]} ({log.targetName || log.targetPhone || '-'})
                        </td>
                        <td className="p-2.5">{CHANNEL_LABEL[log.channel]}</td>
                        <td className="p-2.5">{STAGE_LABEL[log.stage]}</td>
                        <td className="p-2.5 max-w-md">
                          <span className="font-bold">{OUTCOME_LABEL[log.outcome]}</span>
                          {log.notes ? <span className="text-slate-600"> · {log.notes}</span> : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SHORT WHATSAPP TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-sm font-black text-slate-900">قوالب رسائل الواتساب القصيرة الجاهزة</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                عدّل أو أضف قوالب قصيرة للعميل والتاجر والمندوب؛ تُملأ بيانات الطلب تلقائياً عند الإرسال.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleResetDefaultTemplates()}
                className="h-9 px-3.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={14} />
                <span>تحديث القوالب بصيغة سنجوب</span>
              </button>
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
                className="h-9 px-3.5 rounded-xl bg-[#15323E] hover:bg-[#0F2630] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={15} />
                <span>إضافة قالب جديد</span>
              </button>
            </div>
          </div>

          {editingTemplate && (
            <div className="rounded-2xl bg-white border-2 border-orange-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900">
                  {editingTemplate.key ? 'تعديل القالب' : 'إنشاء قالب واتساب قصير'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <input
                  type="text"
                  value={editingTemplate.title || ''}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, title: e.target.value })}
                  placeholder="اسم القالب (مثلاً: تأكيد تحويل إنستاباي)"
                  className="h-9 px-3 rounded-xl border border-slate-200"
                />
                <select
                  value={editingTemplate.targetType || 'customer'}
                  onChange={(e) =>
                    setEditingTemplate({
                      ...editingTemplate,
                      targetType: e.target.value as CallTargetType,
                    })
                  }
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white"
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
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="confirmation">المكالمة الأولى (تأكيد)</option>
                  <option value="operations">متابعة التشغيل</option>
                  <option value="followup">المكالمة الثانية (فلواب)</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500">إدراج تلقائي:</span>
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
                    className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-orange-100 text-slate-800 text-[11px] font-bold cursor-pointer"
                  >
                    {token}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                value={editingTemplate.body || ''}
                onChange={(e) => setEditingTemplate({ ...editingTemplate, body: e.target.value })}
                placeholder="اكتب نص الرسالة القصيرة..."
                className="w-full rounded-xl border border-slate-200 p-3 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleSaveTemplate()}
                  className="h-9 px-4 rounded-xl bg-[#FF5900] hover:bg-[#E04E00] text-white text-xs font-black cursor-pointer"
                >
                  حفظ القالب
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {templates.map((tpl) => (
              <div key={tpl.key} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-black text-slate-900">{tpl.title}</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {TARGET_LABEL[tpl.targetType]} · {STAGE_LABEL[tpl.stage]}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingTemplate(tpl)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                    >
                      تعديل
                    </button>
                    {!tpl.id.startsWith('default-') && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteTemplate(tpl)}
                        className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        aria-label={`حذف ${tpl.title}`}
                      >
                        <Trash2 size={13} />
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
        </>
      )}

      {/* Auto-Distribute Round-Robin Modal */}
      {distributeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          dir="rtl"
        >
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-orange-600" />
                <h3 className="text-sm font-black text-slate-950">توزيع الطلبات غير المسندة بالتساوي</h3>
              </div>
              <button
                type="button"
                onClick={() => setDistributeOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              يوزّع النظام الطلبات غير المسندة في الطابور الحالي بنظام الأقل حملاً (Round-Robin) على الموظفين المختارين لضمان عدم تكرار الاتصال بنفس العميل.
            </p>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {agents.map((ag) => {
                const checked = selectedAgentIdsForDistribute.includes(ag.id);
                return (
                  <label
                    key={ag.id}
                    className={`flex items-center justify-between rounded-xl border p-2.5 cursor-pointer text-xs ${
                      checked ? 'border-orange-500 bg-orange-50/50 font-bold' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedAgentIdsForDistribute((prev) =>
                            e.target.checked
                              ? [...prev, ag.id]
                              : prev.filter((id) => id !== ag.id)
                          );
                        }}
                        className="accent-orange-600"
                      />
                      <span>{ag.name}</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {ag.staffDuty === 'call_center'
                        ? 'موظف كول سنتر'
                        : ag.staffDuty === 'accountant'
                        ? 'محاسب'
                        : 'مدير'}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDistributeOpen(false)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleAutoDistribute()}
                className="h-9 px-4 rounded-xl bg-[#FF5900] hover:bg-[#E04E00] text-white text-xs font-black cursor-pointer"
              >
                {busyAction ? 'جارٍ التوزيع...' : 'تنفيذ التوزيع الآن'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick 1-click Add Call Center Agent Modal */}
      {quickAgentOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          dir="rtl"
        >
          <form
            onSubmit={handleQuickCreateAgent}
            className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus size={18} className="text-emerald-600" />
                <h3 className="text-sm font-black text-slate-950">إضافة موظف كول سنتر في ثوانٍ</h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickAgentOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              يدخل الموظف مباشرة عبر الرابط المختصر{' '}
              <span dir="ltr" className="font-mono font-bold text-[#15323E]">/call</span>{' '}
              بصلاحيات اطلاع كاملة وتوزيع تلقائي للطلبات.
            </p>
            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">اسم الموظف *</label>
                <input
                  type="text"
                  required
                  value={quickAgentName}
                  onChange={(e) => setQuickAgentName(e.target.value)}
                  placeholder="مثال: سارة محمود"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">البريد الإلكتروني للدخول *</label>
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={quickAgentEmail}
                  onChange={(e) => setQuickAgentEmail(e.target.value)}
                  placeholder="sara@sangoub.com"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">رقم الهاتف (واتساب) *</label>
                <input
                  type="tel"
                  dir="ltr"
                  required
                  value={quickAgentPhone}
                  onChange={(e) => setQuickAgentPhone(e.target.value)}
                  placeholder="01012345678"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">كلمة المرور *</label>
                  <button
                    type="button"
                    onClick={generateQuickAgentPassword}
                    className="text-[11px] font-bold text-orange-600 hover:underline cursor-pointer"
                  >
                    توليد كلمة مرور جديدة
                  </button>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  required
                  minLength={6}
                  value={quickAgentPassword}
                  onChange={(e) => setQuickAgentPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setQuickAgentOpen(false)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creatingAgent}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
              >
                {creatingAgent ? 'جارٍ الإنشاء...' : 'حفظ وإظهار بيانات الدخول'}
              </button>
            </div>
          </form>
        </div>
      )}

      {createdAgentAccess && (
        <AccountAccessDialog
          uid={createdAgentAccess.uid}
          email={createdAgentAccess.email}
          role="admin"
          duty="call_center"
          fullName={createdAgentAccess.fullName}
          phone={createdAgentAccess.phone}
          password={createdAgentAccess.password}
          onClose={() => setCreatedAgentAccess(null)}
        />
      )}
    </div>
  );
}
