import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Bell,
  Clock,
  Package,
  CheckCircle2,
  Truck,
  Search,
  ChevronDown,
  Phone,
  Eye,
  Check,
  RotateCw,
  Printer,
  Copy,
  ShoppingBag,
  AlertCircle,
  X,
  Plus,
  Minus,
  Sparkles,
  ArrowRight,
  User,
  MapPin,
  Calendar,
  Layers,
  Archive,
  Send,
  SlidersHorizontal,
  ChevronRight,
  ExternalLink
} from 'lucide-react';
import type { Order, Store, Product } from '../types';
import { formatEGP } from '../utils/orderCalculations';
import { cleanCourierName, cleanCustomerName } from '../utils/sanitizeName';
import { CustomerPOSReceipt } from './CustomerPOSReceipt';
import { supabase } from '../lib/supabase';
import { operationsApi } from '../lib/operationsApi';
import { matchStoreId } from '../utils/storeAssets';
import { MerchantModal, MerchantDrawer } from './ui/MerchantModal';
import { MerchantAutoDispatch } from './NearbyCourierDispatch';

export interface MerchantOrdersKanbanProps {
  orders: Order[];
  stores: Store[];
  fixedStoreId?: string;
  products?: Product[];
  couriers?: any[];
  connected: boolean;
  userStore: Store;
  onToggleStoreStatus?: (storeId: string) => void;
  onAssignCourier?: (orderId: string, courierId: string, courierName?: string, courierPhone?: string) => Promise<void>;
  onChange: (id: string, storeId: string, stage: 'preparing' | 'ready') => Promise<void>;
  onNavigateRadar?: () => void;
  onNavigateHistory?: () => void;
  onUpdateOrderStatus?: (orderId: string, status: Order['orderStatus']) => Promise<void>;
  onRefreshOrders?: () => void;
}

/** Instapay and Vodafone Cash are collected by Sangoub, never by the store. */
const sangoubCollects = (order: Order) =>
  ['instapay', 'vodafone_cash'].includes(order.paymentMethod as string);

/** A card payment the customer has not finished yet: the store may not start it.
 *  Transfers are prepared at once; Sangoub settles them with the customer. */
const awaitingPayment = (order: Order) =>
  order.fulfillmentVersion === 2 && (order.paymentMethod as string) !== 'cash'
  && !sangoubCollects(order) && order.paymentStatus !== 'paid';

type KanbanColumnId = 'new' | 'review' | 'preparing' | 'ready';
type FilterTabId = 'all' | 'new' | 'review' | 'preparing' | 'ready' | 'with_courier' | 'archive';
type SortOption = 'newest' | 'oldest' | 'highest_value' | 'most_items';

export function MerchantOrdersKanban({
  orders,
  stores,
  fixedStoreId,
  products = [],
  couriers = [],
  connected,
  userStore,
  onToggleStoreStatus,
  onAssignCourier,
  onChange,
  onNavigateRadar,
  onNavigateHistory,
  onUpdateOrderStatus,
  onRefreshOrders,
}: MerchantOrdersKanbanProps) {
  // Store context
  const currentStoreId = fixedStoreId || userStore.id;

  // Filter & Search states
  const [activeFilter, setActiveFilter] = useState<FilterTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  // Selected Order for the 560px Drawer
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  // Printing Order
  const [printingOrder, setPrintingOrder] = useState<Order | null>(null);

  // Sound Notification state
  // The bell itself rings from RestaurantPortal on every page.

  // Operational states
  const [processingOrderIds, setProcessingOrderIds] = useState<Record<string, boolean>>({});
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<KanbanColumnId | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(new Date());
  const [elapsedMinutes, setElapsedMinutes] = useState(0);

  // Local courier assignment inside drawer
  const [selectedCourierId, setSelectedCourierId] = useState('');
  const [assigningCourier, setAssigningCourier] = useState(false);
  const [courierRequiredNotice, setCourierRequiredNotice] = useState('');

  // Edit item quantity state in drawer
  const [itemQuantities, setItemQuantities] = useState<Record<string, number>>({});

  // Auto-timer for elapsed update
  useEffect(() => {
    const timer = setInterval(() => {
      const diffMs = Date.now() - lastRefreshedAt.getTime();
      setElapsedMinutes(Math.floor(diffMs / 60000));
    }, 30000);
    return () => clearInterval(timer);
  }, [lastRefreshedAt]);

  // Product catalog lookup map for real images
  const productsCatalogMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      if (p.id) map.set(p.id, p);
    }
    return map;
  }, [products]);

  // Store-isolated couriers (match both slug & UUID)
  const storeFleet = useMemo(() => {
    return couriers.filter((c: any) => {
      const sId = c.storeId || c.store_id;
      if (!sId) return true; // platform or unassigned
      return matchStoreId(sId, currentStoreId) || sId === currentStoreId;
    });
  }, [couriers, currentStoreId]);

  // Relevant store orders (match both slug & UUID)
  const storeOrders = useMemo(() => {
    return orders.filter(order => {
      if (order.storeIds && order.storeIds.length > 0) {
        return order.storeIds.some(sid => matchStoreId(sid, currentStoreId) || sid === currentStoreId);
      }
      if (!order.storeId) return true;
      return matchStoreId(order.storeId, currentStoreId) || order.storeId === currentStoreId;
    });
  }, [orders, currentStoreId]);

  // Map order to Kanban Column
  function getOrderColumn(order: Order): KanbanColumnId | 'with_courier' | 'archive' {
    const status = order.orderStatus;
    if (status === 'delivered' || status === 'cancelled') return 'archive';
    if (status === 'with_courier' || status === 'picked_up' || status === 'assigned') return 'with_courier';
    if (status === 'ready') return 'ready';
    if (status === 'preparing') return 'preparing';

    // In 'received' / 'pending' status:
    // Determine if it requires review (e.g. has customer notes, items need substitution, or review flag)
    if (order.notes && order.notes.trim().length > 0) {
      return 'review';
    }
    if (order.restaurantStatus === 'pending' || order.orderStatus === 'received') {
      return 'new';
    }
    return 'new';
  }


  // Notification Toast Helper
  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  // 1-Click Copy Order Number
  const copyOrderNumber = (orderNumber: string) => {
    navigator.clipboard.writeText(orderNumber);
    setCopiedOrderId(orderNumber);
    showToast(`تم نسخ رقم الطلب #${orderNumber}`, 'success');
    setTimeout(() => setCopiedOrderId(null), 2000);
  };

  // Phones show one stage at a time, picked from the tab bar.
  const [isPhone, setIsPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)');
    const update = () => setIsPhone(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  // Grouped Orders by Column
  const groupedOrders = useMemo(() => {
    const groups: Record<KanbanColumnId | 'with_courier' | 'archive', Order[]> = {
      new: [],
      review: [],
      preparing: [],
      ready: [],
      with_courier: [],
      archive: [],
    };

    for (const order of storeOrders) {
      const col = getOrderColumn(order);
      groups[col].push(order);
    }

    return groups;
  }, [storeOrders]);

  // Orders the customer received today, for the delivery follow-up view.
  const deliveredToday = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    return groupedOrders.archive
      .filter(order => order.orderStatus === 'delivered')
      .filter(order => new Date(order.deliveredAt || order.updatedAt || order.createdAt || 0).getTime() >= start.getTime())
      .sort((a, b) => new Date(b.deliveredAt || b.updatedAt || 0).getTime() - new Date(a.deliveredAt || a.updatedAt || 0).getTime());
  }, [groupedOrders]);
  const historyRequested = useRef(false);
  useEffect(() => {
    // Delivered orders come with the history list; load its first page once.
    if (activeFilter !== 'with_courier' || historyRequested.current || groupedOrders.archive.length) return;
    historyRequested.current = true;
    onRefreshOrders?.();
  }, [activeFilter, groupedOrders.archive.length, onRefreshOrders]);

  useEffect(() => {
    if (!isPhone || activeFilter !== 'all') return;
    const stages: KanbanColumnId[] = ['new', 'review', 'preparing', 'ready'];
    setActiveFilter(stages.find(stage => groupedOrders[stage].length > 0) || 'new');
  }, [isPhone, activeFilter, groupedOrders]);

  // Counts for Metrics
  const metrics = useMemo(() => {
    return {
      newCount: groupedOrders.new.length,
      reviewCount: groupedOrders.review.length,
      preparingCount: groupedOrders.preparing.length,
      readyCount: groupedOrders.ready.length,
      completedCount: storeOrders.filter(o => o.orderStatus === 'delivered' || o.orderStatus === 'ready').length,
    };
  }, [groupedOrders, storeOrders]);

  // Filtered & Sorted orders for each column
  const filterAndSort = (items: Order[]) => {
    let result = [...items];

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(o => {
        const numMatch = (o.orderNumber || o.id).toLowerCase().includes(q);
        const nameMatch = (o.profileName || '').toLowerCase().includes(q);
        const phoneMatch = (o.phone || '').includes(q);
        return numMatch || nameMatch || phoneMatch;
      });
    }

    // Sorting
    result.sort((a, b) => {
      if (sortBy === 'newest') {
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      }
      if (sortBy === 'oldest') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (sortBy === 'highest_value') {
        return (b.total || 0) - (a.total || 0);
      }
      if (sortBy === 'most_items') {
        return (b.items?.length || 0) - (a.items?.length || 0);
      }
      return 0;
    });

    return result;
  };

  // Elapsed time formatter
  function formatElapsedTime(createdAt: string | undefined): string {
    if (!createdAt) return 'الآن';
    const created = new Date(createdAt).getTime();
    const now = Date.now();
    const diffMin = Math.max(0, Math.floor((now - created) / 60000));

    if (diffMin < 1) return 'منذ دقيقة';
    if (diffMin === 1) return 'منذ دقيقة واحدة';
    if (diffMin === 2) return 'منذ دقيقتين';
    if (diffMin < 11) return `منذ ${diffMin} دقائق`;
    if (diffMin < 60) return `منذ ${diffMin} دقيقة`;

    const diffHours = Math.floor(diffMin / 60);
    if (diffHours === 1) return 'منذ ساعة';
    if (diffHours === 2) return 'منذ ساعتين';
    if (diffHours < 11) return `منذ ${diffHours} ساعات`;
    if (diffHours < 24) return `منذ ${diffHours} ساعة`;

    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'منذ يوم';
    if (diffDays === 2) return 'منذ يومين';
    if (diffDays < 11) return `منذ ${diffDays} أيام`;
    return `منذ ${diffDays} يوم`;
  }

  // Handle Order Stage Progression
  async function handleAdvanceStage(order: Order, targetStage: 'review' | 'preparing' | 'ready', forNearbyDispatch = false) {
    if (targetStage === 'ready' && !order.courierId && !forNearbyDispatch) {
      setCourierRequiredNotice('يرجى اختيار المندوب (حقل مطلوب) قبل الانتقال إلى مرحلة جاهز للتوصيل.');
      setSelectedOrder(order);
      showToast('اختر المندوب أولاً لإتمام الانتقال لمرحلة جاهز للتوصيل', 'error');
      return;
    }

    setCourierRequiredNotice('');
    setProcessingOrderIds(prev => ({ ...prev, [order.id]: true }));
    try {
      if (targetStage === 'preparing') {
        await onChange(order.id, currentStoreId, 'preparing');
        showToast(`تم قبول الطلب #${order.orderNumber} وبدء التجهيز`, 'success');
      } else if (targetStage === 'ready') {
        await onChange(order.id, currentStoreId, 'ready');
        showToast(`تم تجهيز الطلب #${order.orderNumber} وهو جاهز للتوصيل`, 'success');
      } else if (targetStage === 'review') {
        // Move to review or mark note reviewed
        showToast(`تمت مراجعة أصناف الطلب #${order.orderNumber}`, 'success');
      }

      // Update selectedOrder if open
      if (selectedOrder && selectedOrder.id === order.id) {
        setSelectedOrder({
          ...selectedOrder,
          orderStatus: targetStage === 'ready' ? 'ready' : 'preparing',
        });
      }
    } catch (err: any) {
      console.error('Failed to advance order stage:', err);
      showToast(err?.message || 'تعذر تحديث حالة الطلب', 'error');
    } finally {
      setProcessingOrderIds(prev => ({ ...prev, [order.id]: false }));
    }
  }

  // Assign courier directly
  async function handleAssignCourierToOrder(order: Order, courierId: string) {
    if (!courierId) {
      setCourierRequiredNotice('يرجى اختيار المندوب (حقل مطلوب) أولاً.');
      return;
    }
    setCourierRequiredNotice('');
    setAssigningCourier(true);
    try {
      const courier = storeFleet.find(c => c.id === courierId);
      const resolvedName = courierId === '__platform__'
        ? 'مندوب منصة سنجوب'
        : (courier?.name || courier?.full_name || 'كابتن توصيل');
      const resolvedPhone = courierId === '__platform__' ? '' : (courier?.phone || '');
      if (onAssignCourier) {
        await onAssignCourier(order.id, courierId, resolvedName, resolvedPhone);
      } else {
        await operationsApi('operations', {
          action: 'assign-courier',
          orderId: order.id,
          courierId,
          courierName: resolvedName,
          courierPhone: resolvedPhone,
          orderNumber: order.orderNumber,
          nextStatus: 'ready'
        });
      }
      showToast(`تم إسناد الطلب #${order.orderNumber} إلى ${resolvedName} بنجاح`, 'success');
      if (selectedOrder && selectedOrder.id === order.id) {
        setSelectedOrder({
          ...selectedOrder,
          courierId,
          courierName: resolvedName,
          courierPhone: resolvedPhone,
          orderStatus: 'ready',
        });
      }
    } catch (err: any) {
      console.error('Assign courier error:', err);
      showToast(err?.message || 'تعذر إسناد المندوب', 'error');
    } finally {
      setAssigningCourier(false);
    }
  }

  // The open order follows the live list (its real status, and the courier
  // once one is really assigned, e.g. a nearby Sangoub courier accepting it).
  const liveSelectedOrder = useMemo(() => {
    if (!selectedOrder) return null;
    const live = orders.find(o => o.id === selectedOrder.id);
    if (!live) return selectedOrder;
    // Keep the courier choice made in this window until the list catches up.
    return live.courierId ? live : { ...live, courierId: selectedOrder.courierId, courierName: selectedOrder.courierName, courierPhone: selectedOrder.courierPhone };
  }, [orders, selectedOrder]);

  // Drag and drop handlers
  const handleDragStart = (e: React.DragEvent, orderId: string) => {
    e.dataTransfer.setData('text/plain', orderId);
    setDraggedOrderId(orderId);
  };

  const handleDragOver = (e: React.DragEvent, colId: KanbanColumnId) => {
    e.preventDefault();
    setDragOverCol(colId);
  };

  const handleDragLeave = () => {
    setDragOverCol(null);
  };

  const handleDrop = async (e: React.DragEvent, targetCol: KanbanColumnId) => {
    e.preventDefault();
    setDragOverCol(null);
    const orderId = e.dataTransfer.getData('text/plain') || draggedOrderId;
    if (!orderId) return;

    const order = storeOrders.find(o => o.id === orderId);
    if (!order) return;

    const currentCol = getOrderColumn(order);
    if (currentCol === targetCol) return;

    if (targetCol === 'preparing') {
      await handleAdvanceStage(order, 'preparing');
    } else if (targetCol === 'ready') {
      await handleAdvanceStage(order, 'ready');
    }
    setDraggedOrderId(null);
  };

  // Helper to open drawer and init item quantities
  const openOrderDrawer = (order: Order) => {
    setSelectedOrder(order);
    const qtys: Record<string, number> = {};
    for (const it of order.items || []) {
      qtys[it.id] = it.quantity || 1;
    }
    setItemQuantities(qtys);
  };

  // Adjust item quantity in drawer
  const adjustItemQuantity = (itemId: string, delta: number) => {
    setItemQuantities(prev => {
      const current = prev[itemId] || 1;
      const next = Math.max(1, current + delta);
      return { ...prev, [itemId]: next };
    });
  };

  return (
    <div dir="rtl" className="w-full space-y-4 font-['Tajawal'] text-slate-800 antialiased select-none">
      {/* Toast Notification Alert */}
      {toastMessage && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-bold flex items-center gap-2 transition-all transform animate-in fade-in slide-in-from-top-4 ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          {toastMessage.type === 'success' ? <Check size={16} /> : <AlertCircle size={16} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          1. TOP ROW: HEADER BANNER & STATISTIC METRIC CARDS
          ════════════════════════════════════════════════════════════════════════ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-stretch">
        {/* Main Title & Store Status Card (Spans on mobile, standard card on desktop) */}
        <div className="bg-white rounded-2xl p-3 sm:p-4 border border-slate-200/90 shadow-2xs flex flex-row sm:flex-col items-center sm:items-stretch justify-between gap-3 relative overflow-hidden group">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center shrink-0 shadow-2xs">
                  <ShoppingBag size={20} />
                </div>
                <div>
                  <h1 className="text-base sm:text-lg font-black text-slate-900 font-['Cairo'] tracking-tight">
                    استقبال وإدارة الطلبات
                  </h1>
                  <p className="hidden sm:block text-[11px] text-slate-500 font-medium">
                    تابع طلبات عملائك وقم بإدارتها بسهولة
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="sm:mt-3 sm:pt-3 sm:border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-bold text-slate-700">{userStore.isActive !== false ? 'يستقبل الطلبات' : 'متوقف مؤقتاً'}</span>
            {onToggleStoreStatus && (
              <button
                type="button"
                onClick={() => onToggleStoreStatus(userStore.id)}
                className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors duration-200 ease-in-out ${
                  userStore.isActive !== false ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
                title={userStore.isActive !== false ? 'المتجر يستقبل طلبات الآن' : 'المتجر متوقف مؤقتاً'}
              >
                <div
                  className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                    userStore.isActive !== false ? '-translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            )}
          </div>
        </div>

        {/* Metric 1: طلبات جديدة */}
        <div
          onClick={() => setActiveFilter('new')}
          className={`hidden sm:flex bg-white rounded-2xl p-4 border transition-all cursor-pointer shadow-2xs hover:shadow-xs flex-col justify-between ${
            activeFilter === 'new' ? 'border-red-400 ring-2 ring-red-100' : 'border-slate-200/90'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-red-50 text-red-500 flex items-center justify-center shadow-2xs">
              <Bell size={18} />
            </div>
            <span className="text-2xl sm:text-3xl font-black text-slate-900 font-['Cairo'] tabular-nums">
              {metrics.newCount}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-500" />
            <span className="text-xs font-bold text-slate-600 font-['Cairo']">طلبات جديدة</span>
          </div>
        </div>

        {/* Metric 2: طلبات قيد المراجعة */}
        <div
          onClick={() => setActiveFilter('review')}
          className={`hidden sm:flex bg-white rounded-2xl p-4 border transition-all cursor-pointer shadow-2xs hover:shadow-xs flex-col justify-between ${
            activeFilter === 'review' ? 'border-amber-400 ring-2 ring-amber-100' : 'border-slate-200/90'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-500 flex items-center justify-center shadow-2xs">
              <Clock size={18} />
            </div>
            <span className="text-2xl sm:text-3xl font-black text-slate-900 font-['Cairo'] tabular-nums">
              {metrics.reviewCount}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span className="text-xs font-bold text-slate-600 font-['Cairo']">طلبات قيد المراجعة</span>
          </div>
        </div>

        {/* Metric 3: طلبات قيد التجهيز */}
        <div
          onClick={() => setActiveFilter('preparing')}
          className={`hidden sm:flex bg-white rounded-2xl p-4 border transition-all cursor-pointer shadow-2xs hover:shadow-xs flex-col justify-between ${
            activeFilter === 'preparing' ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200/90'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-500 flex items-center justify-center shadow-2xs">
              <Package size={18} />
            </div>
            <span className="text-2xl sm:text-3xl font-black text-slate-900 font-['Cairo'] tabular-nums">
              {metrics.preparingCount}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            <span className="text-xs font-bold text-slate-600 font-['Cairo']">طلبات قيد التجهيز</span>
          </div>
        </div>

        {/* Metric 4: طلب مكتمل / جاهز */}
        <div
          onClick={() => setActiveFilter('ready')}
          className={`hidden sm:flex bg-white rounded-2xl p-4 border transition-all cursor-pointer shadow-2xs hover:shadow-xs flex-col justify-between ${
            activeFilter === 'ready' ? 'border-emerald-400 ring-2 ring-emerald-100' : 'border-slate-200/90'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-500 flex items-center justify-center shadow-2xs">
              <CheckCircle2 size={18} />
            </div>
            <span className="text-2xl sm:text-3xl font-black text-slate-900 font-['Cairo'] tabular-nums">
              {metrics.completedCount}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="text-xs font-bold text-slate-600 font-['Cairo']">طلب مكتمل / جاهز</span>
          </div>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════════
          2. TOOLBAR: FILTERS PILLS, SEARCH BAR, SORT & SOUND TOGGLE
          ════════════════════════════════════════════════════════════════════════ */}
      <div className="sticky top-[3.75rem] z-20 md:static bg-white rounded-2xl p-2.5 sm:p-3 border border-slate-200/90 shadow-2xs flex flex-col md:flex-row items-center justify-between gap-2.5 md:gap-3">
        {/* Right side: Filter Pills */}
        <div className="grid grid-cols-4 md:flex items-center gap-1.5 md:overflow-x-auto w-full md:w-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`hidden md:block px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shrink-0 ${
              activeFilter === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            الكل
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('new')}
            className={`px-1 md:px-3 py-2 md:py-1.5 rounded-xl text-xs font-bold flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
              activeFilter === 'new'
                ? 'bg-red-500 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <span className={`hidden md:block w-2 h-2 rounded-full ${activeFilter === 'new' ? 'bg-white' : 'bg-red-500'}`} />
            <span className="hidden md:inline">جديدة</span><span className="md:hidden">جديدة</span>
            <span className="text-[10px] opacity-80">({metrics.newCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('review')}
            className={`px-1 md:px-3 py-2 md:py-1.5 rounded-xl text-xs font-bold flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
              activeFilter === 'review'
                ? 'bg-amber-500 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <span className={`hidden md:block w-2 h-2 rounded-full ${activeFilter === 'review' ? 'bg-white' : 'bg-amber-500'}`} />
            <span className="hidden md:inline">قيد المراجعة</span><span className="md:hidden">مراجعة</span>
            <span className="text-[10px] opacity-80">({metrics.reviewCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('preparing')}
            className={`px-1 md:px-3 py-2 md:py-1.5 rounded-xl text-xs font-bold flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
              activeFilter === 'preparing'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <span className={`hidden md:block w-2 h-2 rounded-full ${activeFilter === 'preparing' ? 'bg-white' : 'bg-blue-500'}`} />
            <span className="hidden md:inline">قيد التجهيز</span><span className="md:hidden">تجهيز</span>
            <span className="text-[10px] opacity-80">({metrics.preparingCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('ready')}
            className={`px-1 md:px-3 py-2 md:py-1.5 rounded-xl text-xs font-bold flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
              activeFilter === 'ready'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <span className={`hidden md:block w-2 h-2 rounded-full ${activeFilter === 'ready' ? 'bg-white' : 'bg-emerald-500'}`} />
            <span className="hidden md:inline">جاهزة للتوصيل</span><span className="md:hidden">جاهزة</span>
            <span className="text-[10px] opacity-80">({metrics.readyCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('with_courier')}
            className={`col-span-2 !flex-row px-1 md:px-3 py-1 md:py-1.5 rounded-xl text-xs font-bold flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
              activeFilter === 'with_courier'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Truck size={13} />
            <span>التوصيل</span>
            <span className="text-[10px] opacity-80">({groupedOrders.with_courier.length + deliveredToday.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateHistory ? onNavigateHistory() : setActiveFilter('archive')}
            className={`col-span-2 !flex-row px-1 md:px-3 py-1 md:py-1.5 rounded-xl text-xs font-bold flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 transition-all whitespace-nowrap cursor-pointer shrink-0 ${
              activeFilter === 'archive'
                ? 'bg-slate-700 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Archive size={13} />
            <span>سجل الطلبات</span>
          </button>
        </div>

        {/* Left side: Search, Sort & Audio Toggle */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-end">
          {/* Search Box */}
          <div className="relative flex-1 md:w-64">
            <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="بحث برقم الطلب أو اسم العميل..."
              className="w-full h-10 sm:h-9 pr-9 pl-3 text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-orange-500 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Sort Dropdown */}
          <div className="relative shrink-0 hidden sm:block">
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              className="h-9 px-3 pr-7 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:border-orange-500 cursor-pointer appearance-none"
            >
              <option value="newest">الأحدث أولاً</option>
              <option value="oldest">الأقدم أولاً</option>
              <option value="highest_value">الأعلى قيمة</option>
              <option value="most_items">الأكثر أصنافاً</option>
            </select>
            <ChevronDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>

          {/* Manual Refresh Button */}
          <button
            type="button"
            onClick={() => {
              setLastRefreshedAt(new Date());
              setElapsedMinutes(0);
              onRefreshOrders?.();
              showToast('تم تحديث قائمة الطلبات لحظياً ✓', 'success');
            }}
            className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-all cursor-pointer"
            title="تحديث البيانات لحظياً"
          >
            <RotateCw size={14} />
          </button>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════════
          3. KANBAN BOARD COLUMNS OR ARCHIVE LIST VIEW
          ════════════════════════════════════════════════════════════════════════ */}
      {activeFilter === 'archive' ? (
        /* Historical Archive View */
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Archive size={18} className="text-slate-600" />
              <h2 className="text-sm font-black text-slate-900 font-['Cairo']">
                سجل الطلبات السابقة (المكتملة والملغاة)
              </h2>
            </div>
            <span className="text-xs text-slate-500 font-bold">
              إجمالي {groupedOrders.archive.length} طلب
            </span>
          </div>

          {filterAndSort(groupedOrders.archive).length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs font-medium">
              لا توجد طلبات سابقة في السجل حالياً.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filterAndSort(groupedOrders.archive).map(order => (
                <KanbanOrderCard
                  key={order.id}
                  order={order}
                  columnId="ready"
                  productsCatalogMap={productsCatalogMap}
                  elapsedText={formatElapsedTime(order.createdAt)}
                  onCopyNumber={copyOrderNumber}
                  isCopied={copiedOrderId === order.orderNumber}
                  onOpenDrawer={openOrderDrawer}
                  onAdvance={() => {}}
                  isProcessing={Boolean(processingOrderIds[order.id])}
                  onDragStart={handleDragStart}
                  readOnly={true}
                />
              ))}
            </div>
          )}
        </div>
      ) : activeFilter === 'with_courier' ? (
        /* Delivery follow-up: on the way, then received by the customer today */
        <div className="space-y-4">
          <DeliverySection
            title="في الطريق للعميل"
            tone="indigo"
            orders={filterAndSort(groupedOrders.with_courier)}
            empty="لا توجد طلبات مع المناديب الآن."
            onOpen={openOrderDrawer}
            action={onNavigateRadar && (
              <button type="button" onClick={onNavigateRadar}
                className="text-xs font-bold text-orange-600 hover:text-orange-700 flex items-center gap-1 cursor-pointer">
                <span>تتبع على الخريطة</span>
                <ChevronRight size={14} className="rotate-180" />
              </button>
            )}
          />
          <DeliverySection
            title="تم التسليم اليوم"
            tone="emerald"
            orders={deliveredToday}
            empty="لم يُسلَّم أي طلب اليوم بعد."
            onOpen={openOrderDrawer}
          />
        </div>
      ) : (
        /* The 4-Column Live Kanban Board */
        <>
        {activeFilter === 'all' && groupedOrders.new.length + groupedOrders.review.length + groupedOrders.preparing.length + groupedOrders.ready.length === 0 && (
          <div className="md:hidden bg-white rounded-2xl border border-slate-200 py-10 px-4 text-center text-slate-400">
            <Package size={28} className="mx-auto opacity-40 mb-2" />
            <p className="text-sm font-bold text-slate-600">لا توجد طلبات حالياً</p>
            <p className="text-xs mt-1">ستظهر الطلبات الجديدة هنا مع تنبيه صوتي.</p>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-start">
          {/* ════ Column 1: طلبات جديدة ════ */}
          {(activeFilter === 'all' || activeFilter === 'new') && (
            <KanbanColumn
              id="new"
              title="طلبات جديدة"
              count={filterAndSort(groupedOrders.new).length}
              icon={<Bell size={16} className="text-red-500" />}
              headerBg="bg-red-50/70 border-red-200/80 text-red-900"
              badgeBg="bg-red-100 text-red-700"
              orders={filterAndSort(groupedOrders.new)}
              productsCatalogMap={productsCatalogMap}
              formatElapsedTime={formatElapsedTime}
              onCopyNumber={copyOrderNumber}
              copiedOrderId={copiedOrderId}
              onOpenDrawer={openOrderDrawer}
              onAdvance={order => handleAdvanceStage(order, 'preparing')}
              processingOrderIds={processingOrderIds}
              onDragStart={handleDragStart}
              onDragOver={e => handleDragOver(e, 'new')}
              onDragLeave={handleDragLeave}
              onDrop={e => handleDrop(e, 'new')}
              isDragOver={dragOverCol === 'new'}
              emptyMessage="لا توجد طلبات جديدة بانتظار التأكيد حالياً."
              advanceLabel="قبول الطلب"
              advanceIcon={<Check size={14} />}
              hideEmptyOnPhone={activeFilter === 'all'}
              advanceBtnClass="bg-amber-500 hover:bg-amber-600 text-white"
            />
          )}

          {/* ════ Column 2: قيد المراجعة ════ */}
          {(activeFilter === 'all' || activeFilter === 'review') && (
            <KanbanColumn
              id="review"
              title="قيد المراجعة"
              count={filterAndSort(groupedOrders.review).length}
              icon={<Clock size={16} className="text-amber-500" />}
              headerBg="bg-amber-50/70 border-amber-200/80 text-amber-900"
              badgeBg="bg-amber-100 text-amber-800"
              orders={filterAndSort(groupedOrders.review)}
              productsCatalogMap={productsCatalogMap}
              formatElapsedTime={formatElapsedTime}
              onCopyNumber={copyOrderNumber}
              copiedOrderId={copiedOrderId}
              onOpenDrawer={openOrderDrawer}
              onAdvance={order => handleAdvanceStage(order, 'preparing')}
              processingOrderIds={processingOrderIds}
              onDragStart={handleDragStart}
              onDragOver={e => handleDragOver(e, 'review')}
              onDragLeave={handleDragLeave}
              onDrop={e => handleDrop(e, 'review')}
              isDragOver={dragOverCol === 'review'}
              emptyMessage="لا توجد طلبات معلقة للمراجعة."
              advanceLabel="بدء التجهيز"
              advanceIcon={<Package size={14} />}
              hideEmptyOnPhone={activeFilter === 'all'}
              advanceBtnClass="bg-slate-900 hover:bg-slate-800 text-white"
            />
          )}

          {/* ════ Column 3: قيد التجهيز ════ */}
          {(activeFilter === 'all' || activeFilter === 'preparing') && (
            <KanbanColumn
              id="preparing"
              title="قيد التجهيز"
              count={filterAndSort(groupedOrders.preparing).length}
              icon={<Package size={16} className="text-blue-500" />}
              headerBg="bg-blue-50/70 border-blue-200/80 text-blue-900"
              badgeBg="bg-blue-100 text-blue-800"
              orders={filterAndSort(groupedOrders.preparing)}
              productsCatalogMap={productsCatalogMap}
              formatElapsedTime={formatElapsedTime}
              onCopyNumber={copyOrderNumber}
              copiedOrderId={copiedOrderId}
              onOpenDrawer={openOrderDrawer}
              onAdvance={order => handleAdvanceStage(order, 'ready')}
              processingOrderIds={processingOrderIds}
              onDragStart={handleDragStart}
              onDragOver={e => handleDragOver(e, 'preparing')}
              onDragLeave={handleDragLeave}
              onDrop={e => handleDrop(e, 'preparing')}
              isDragOver={dragOverCol === 'preparing'}
              emptyMessage="لا توجد طلبات جاري تحضيرها الآن."
              advanceLabel="جاهز للتوصيل"
              advanceIcon={<CheckCircle2 size={14} />}
              hideEmptyOnPhone={activeFilter === 'all'}
              advanceBtnClass="bg-blue-600 hover:bg-blue-700 text-white"
            />
          )}

          {/* ════ Column 4: جاهزة للتوصيل ════ */}
          {(activeFilter === 'all' || activeFilter === 'ready') && (
            <KanbanColumn
              id="ready"
              title="جاهزة للتوصيل"
              count={filterAndSort(groupedOrders.ready).length}
              icon={<CheckCircle2 size={16} className="text-emerald-500" />}
              headerBg="bg-emerald-50/70 border-emerald-200/80 text-emerald-900"
              badgeBg="bg-emerald-100 text-emerald-800"
              orders={filterAndSort(groupedOrders.ready)}
              productsCatalogMap={productsCatalogMap}
              formatElapsedTime={formatElapsedTime}
              onCopyNumber={copyOrderNumber}
              copiedOrderId={copiedOrderId}
              onOpenDrawer={openOrderDrawer}
              onAdvance={order => openOrderDrawer(order)}
              processingOrderIds={processingOrderIds}
              onDragStart={handleDragStart}
              onDragOver={e => handleDragOver(e, 'ready')}
              onDragLeave={handleDragLeave}
              onDrop={e => handleDrop(e, 'ready')}
              isDragOver={dragOverCol === 'ready'}
              emptyMessage="لا توجد طلبات جاهزة للتسليم."
              advanceLabel="إرسال للتوصيل"
              advanceIcon={<Truck size={14} />}
              hideEmptyOnPhone={activeFilter === 'all'}
              advanceBtnClass="bg-emerald-600 hover:bg-emerald-700 text-white"
            />
          )}
        </div>
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          4. FOOTER STATUS BAR & HINT
          ════════════════════════════════════════════════════════════════════════ */}
      <div className="bg-white rounded-xl p-2.5 sm:p-3 border border-slate-200 flex flex-col md:flex-row items-center justify-between text-xs text-slate-500 gap-2">
        <div className="hidden md:flex items-center gap-2">
          <span className="text-[#FF5900] font-bold">ملاحظة:</span>
          <span>يمكنك سحب البطاقة لتغيير حالتها أو الضغط على «التفاصيل» للمعاينة وتعيين المندوب.</span>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
          <RotateCw size={12} className={connected ? 'text-emerald-500' : 'text-amber-500'} />
          <span>
            {elapsedMinutes === 0
              ? 'آخر تحديث: منذ ثوانٍ معدودة'
              : elapsedMinutes === 1
              ? 'آخر تحديث: منذ دقيقة واحدة'
              : `آخر تحديث: منذ ${elapsedMinutes} دقيقة`}
          </span>
          <span
            className={`w-2 h-2 rounded-full ${
              connected ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
          />
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════════
          5. THE 560px SIDE DRAWER (ORDER DETAILS & REVIEW)
          ════════════════════════════════════════════════════════════════════════ */}
      {liveSelectedOrder && (
        <OrderDetailsDrawer
          order={liveSelectedOrder}
          onRefresh={onRefreshOrders}
          productsCatalogMap={productsCatalogMap}
          storeFleet={storeFleet}
          itemQuantities={itemQuantities}
          onAdjustQuantity={adjustItemQuantity}
          onClose={() => { setSelectedOrder(null); setCourierRequiredNotice(''); }}
          onOpenMap={onNavigateRadar ? () => { setSelectedOrder(null); setCourierRequiredNotice(''); onNavigateRadar(); } : undefined}
          onPrint={() => setPrintingOrder(liveSelectedOrder)}
          onAdvance={stage => handleAdvanceStage(liveSelectedOrder, stage)}
          onReadyForNearby={() => handleAdvanceStage(liveSelectedOrder, 'ready', true)}
          onAssignCourier={courierId => handleAssignCourierToOrder(liveSelectedOrder, courierId)}
          courierRequiredNotice={courierRequiredNotice}
          onClearCourierNotice={() => setCourierRequiredNotice('')}
          isProcessing={Boolean(processingOrderIds[liveSelectedOrder.id])}
          isAssigningCourier={assigningCourier}
        />
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          6. POS THERMAL RECEIPT PRINT MODAL
          ════════════════════════════════════════════════════════════════════════ */}
      {printingOrder && (
        <MerchantModal
          onClose={() => setPrintingOrder(null)}
          title="معاينة وطباعة الفاتورة"
          subtitle={`طلب #${printingOrder.orderNumber || printingOrder.id.slice(0, 7)}`}
          icon={<Printer size={17} />}
          size="xl"
        >
          <CustomerPOSReceipt
            order={printingOrder}
            stores={stores}
            selectedStoreId={currentStoreId}
            onClose={() => setPrintingOrder(null)}
            showTabs={false}
            kitchenTicket
          />
        </MerchantModal>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DELIVERY FOLLOW-UP
// ─────────────────────────────────────────────────────────────────────────────
const clock = (value?: string) => value
  ? new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' }).format(new Date(value))
  : '';

function DeliverySection({ title, tone, orders, empty, onOpen, action }: {
  title: string;
  tone: 'indigo' | 'emerald';
  orders: Order[];
  empty: string;
  onOpen: (order: Order) => void;
  action?: React.ReactNode;
}) {
  const head = tone === 'indigo' ? 'text-indigo-900' : 'text-emerald-900';
  const badge = tone === 'indigo' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800';
  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-3 md:p-4" aria-label={title}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className={`flex items-center gap-2 text-sm font-black font-['Cairo'] ${head}`}>
          {tone === 'indigo' ? <Truck size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}
          {title}
          <span className={`px-2 py-0.5 rounded-full text-xs tabular-nums ${badge}`}>{orders.length}</span>
        </h2>
        {action}
      </div>
      {orders.length === 0 ? (
        <p className="py-6 text-center text-xs font-medium text-slate-400">{empty}</p>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {orders.map(order => <DeliveryRow key={order.id} order={order} onOpen={onOpen} />)}
        </ul>
      )}
    </section>
  );
}

function DeliveryRow({ order, onOpen }: { order: Order; onOpen: (order: Order) => void }) {
  const delivered = order.orderStatus === 'delivered';
  const pickedUp = order.orderStatus === 'picked_up' || order.orderStatus === 'with_courier';
  const courier = order.courierName ? (cleanCourierName(order.courierName) || order.courierName) : 'مندوب سنجوب';
  const state = delivered
    ? { text: `استلمه العميل ${clock(order.deliveredAt || order.updatedAt)}`, tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
    : pickedUp
    ? { text: 'المندوب في الطريق للعميل', tone: 'bg-indigo-50 text-indigo-800 border-indigo-200' }
    : { text: 'المندوب في طريقه لاستلام الطلب', tone: 'bg-amber-50 text-amber-900 border-amber-200' };
  return (
    <li>
      <div role="button" tabIndex={0} onClick={() => onOpen(order)} onKeyDown={e => { if (e.key === 'Enter') onOpen(order); }}
        className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 cursor-pointer hover:border-slate-300">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span dir="ltr" className="font-bold text-slate-800 tabular-nums">#{order.orderNumber || order.id.slice(0, 7)}</span>
          <span className="font-black text-slate-900 tabular-nums">{formatEGP(order.total)}</span>
        </div>
        <p className="text-sm font-bold text-slate-800 truncate">{cleanCustomerName(order.profileName || '') || 'عميل سنجوب'}</p>
        <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-bold ${state.tone}`}>
          {delivered ? <CheckCircle2 size={13} aria-hidden="true" /> : <Truck size={13} aria-hidden="true" />}
          {state.text}
        </span>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
          <span className="text-slate-600 truncate">المندوب: <span className="font-bold text-slate-800">{courier}</span></span>
          {order.courierPhone && !delivered && (
            <a href={`tel:${order.courierPhone}`} onClick={e => e.stopPropagation()} aria-label={`اتصال بـ ${courier}`}
              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 flex items-center justify-center">
              <Phone size={15} />
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// KANBAN COLUMN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
interface KanbanColumnProps {
  id: KanbanColumnId;
  title: string;
  count: number;
  icon: React.ReactNode;
  headerBg: string;
  badgeBg: string;
  orders: Order[];
  productsCatalogMap: Map<string, Product>;
  formatElapsedTime: (dateStr?: string) => string;
  onCopyNumber: (num: string) => void;
  copiedOrderId: string | null;
  onOpenDrawer: (order: Order) => void;
  onAdvance: (order: Order) => void;
  processingOrderIds: Record<string, boolean>;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
  isDragOver: boolean;
  emptyMessage: string;
  advanceLabel: string;
  advanceIcon: React.ReactNode;
  advanceBtnClass: string;
  hideEmptyOnPhone?: boolean;
}

function KanbanColumn({
  id,
  title,
  count,
  icon,
  headerBg,
  badgeBg,
  orders,
  productsCatalogMap,
  formatElapsedTime,
  onCopyNumber,
  copiedOrderId,
  onOpenDrawer,
  onAdvance,
  processingOrderIds,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  isDragOver,
  emptyMessage,
  advanceLabel,
  advanceIcon,
  advanceBtnClass,
  hideEmptyOnPhone = false,
}: KanbanColumnProps) {
  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`${hideEmptyOnPhone && orders.length === 0 ? 'hidden md:flex' : 'flex'} flex-col rounded-2xl md:bg-slate-50/70 md:border transition-all ${
        isDragOver ? 'border-orange-400 ring-2 ring-orange-200 bg-orange-50/40' : 'border-slate-200/80'
      }`}
    >
      {/* Column Header */}
      <div className={`hidden md:flex p-3 rounded-t-2xl border-b items-center justify-between ${headerBg}`}>
        <div className="flex items-center gap-2">
          {icon}
          <h2 className="text-xs sm:text-sm font-black font-['Cairo'] tracking-tight">
            {title}
          </h2>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-xs font-black font-['Cairo'] tabular-nums ${badgeBg}`}>
          {count}
        </span>
      </div>

      {/* Cards List */}
      <div className="p-0 md:p-2.5 space-y-2.5 md:min-h-[460px] md:max-h-[calc(100vh-280px)] md:overflow-y-auto scrollbar-thin">
        {orders.length === 0 ? (
          <div className="h-28 md:h-44 flex flex-col items-center justify-center text-center p-4 text-slate-400">
            <Package size={28} className="opacity-40 mb-1.5" />
            <p className="text-xs font-medium">{emptyMessage}</p>
          </div>
        ) : (
          orders.map(order => (
            <KanbanOrderCard
              key={order.id}
              order={order}
              columnId={id}
              productsCatalogMap={productsCatalogMap}
              elapsedText={formatElapsedTime(order.createdAt)}
              onCopyNumber={onCopyNumber}
              isCopied={copiedOrderId === order.orderNumber}
              onOpenDrawer={onOpenDrawer}
              onAdvance={onAdvance}
              isProcessing={Boolean(processingOrderIds[order.id])}
              onDragStart={onDragStart}
              advanceLabel={advanceLabel}
              advanceIcon={advanceIcon}
              advanceBtnClass={advanceBtnClass}
            />
          ))
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// KANBAN ORDER CARD COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
interface KanbanOrderCardProps {
  order: Order;
  columnId: KanbanColumnId;
  productsCatalogMap: Map<string, Product>;
  elapsedText: string;
  onCopyNumber: (num: string) => void;
  isCopied: boolean;
  onOpenDrawer: (order: Order) => void;
  onAdvance: (order: Order) => void;
  isProcessing: boolean;
  onDragStart: (e: React.DragEvent, id: string) => void;
  advanceLabel?: string;
  advanceIcon?: React.ReactNode;
  advanceBtnClass?: string;
  readOnly?: boolean;
}

function KanbanOrderCard({
  order,
  columnId,
  productsCatalogMap,
  elapsedText,
  onCopyNumber,
  isCopied,
  onOpenDrawer,
  onAdvance,
  isProcessing,
  onDragStart,
  advanceLabel,
  advanceIcon,
  advanceBtnClass,
  readOnly = false,
}: KanbanOrderCardProps) {
  // Counts: items = distinct products count, pieces = sum of quantity
  const distinctCount = order.items?.length || 0;
  const totalPieces = (order.items || []).reduce((sum, it) => sum + Math.max(1, Number(it.quantity ?? (it as any).qty ?? 1)), 0);

  // Extract up to 3 thumbnails
  const thumbnails = useMemo(() => {
    return (order.items || []).slice(0, 3).map(item => {
      const catProduct = productsCatalogMap.get(item.product?.id || '');
      const img = item.product?.imageUrl || catProduct?.imageUrl || '';
      return {
        id: item.id,
        name: item.product?.name || 'منتج',
        imageUrl: img,
      };
    });
  }, [order.items, productsCatalogMap]);

  const unpaid = awaitingPayment(order);

  // Operational message badge text based on column
  const operationalNotice = useMemo(() => {
    if (unpaid && (columnId === 'new' || columnId === 'review')) {
      return { text: 'بانتظار دفع العميل، لا تبدأ التجهيز بعد', color: 'text-sky-800 bg-sky-50 border-sky-100', dot: 'bg-sky-500' };
    }
    if (columnId === 'new') {
      return { text: 'مطلوب تأكيد الطلب', color: 'text-red-600 bg-red-50 border-red-100', dot: 'bg-red-500' };
    }
    if (columnId === 'review') {
      if (order.notes && order.notes.trim()) {
        return { text: `ملاحظة: ${order.notes.slice(0, 28)}...`, color: 'text-amber-700 bg-amber-50 border-amber-100', dot: 'bg-amber-500' };
      }
      return { text: 'انتظار تأكيد توفر المنتجات', color: 'text-amber-700 bg-amber-50 border-amber-100', dot: 'bg-amber-500' };
    }
    if (columnId === 'preparing') {
      return { text: 'جاري تجهيز المنتجات بالمحل', color: 'text-blue-700 bg-blue-50 border-blue-100', dot: 'bg-blue-500' };
    }
    if (columnId === 'ready') {
      return { text: 'تم تجهيز الطلب - جاهز للتوصيل', color: 'text-emerald-700 bg-emerald-50 border-emerald-100', dot: 'bg-emerald-500' };
    }
    return null;
  }, [columnId, order.notes, unpaid]);

  return (
    <div
      draggable={!readOnly}
      onDragStart={e => onDragStart(e, order.id)}
      onClick={() => onOpenDrawer(order)}
      className="bg-white rounded-xl p-3 border border-slate-200/90 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between gap-2.5 cursor-grab active:cursor-grabbing group"
    >
      {/* Top Header Row: Order Number + Elapsed Time */}
      <div className="flex items-center justify-between gap-2 text-xs pb-1.5 border-b border-slate-100">
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onCopyNumber(order.orderNumber || order.id); }}
          className="font-bold text-slate-800 hover:text-[#FF5900] flex items-center gap-1 cursor-pointer font-['Cairo'] tracking-tight min-w-0"
          title="اضغط لنسخ رقم الطلب"
        >
          <span dir="ltr" className="tabular-nums truncate max-w-[110px]">#{order.orderNumber || order.id.slice(0, 7)}</span>
          <Copy size={11} className={`shrink-0 ${isCopied ? 'text-emerald-500' : 'text-slate-400 group-hover:text-slate-600'}`} />
        </button>

        <span className="text-[11px] text-slate-500 flex items-center gap-1 font-medium shrink-0 whitespace-nowrap">
          <Clock size={11} />
          <span>{elapsedText}</span>
        </span>
      </div>

      {/* Customer Information Row */}
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5">
          <div className="w-5 h-5 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
            <User size={11} />
          </div>
          <span className="font-bold text-slate-800 line-clamp-1">
            {order.profileName || 'عميل سنجوب'}
          </span>
        </div>

        {order.phone && (
          <a
            href={`tel:${order.phone}`}
            onClick={e => e.stopPropagation()}
            className="text-[11px] text-slate-400 hover:text-orange-600 flex items-center gap-1 transition-colors"
            title="اتصال هاتفي"
          >
            <Phone size={10} />
            <span dir="ltr" className="tabular-nums font-mono">{order.phone.slice(-9)}</span>
          </a>
        )}
      </div>

      {/* Summary: Product Count & Financial Amount + Thumbnails */}
      <div className="flex items-center justify-between pt-1">
        <div>
          <div className="text-xs font-bold text-slate-700">
            {distinctCount > 0 ? (
              <>
                {distinctCount} منتج <span className="text-[11px] text-slate-500 font-normal">({totalPieces} قطعة)</span>
              </>
            ) : (
              <span className="text-slate-500 font-medium">طلب سريع</span>
            )}
          </div>
          <div className="text-sm font-black text-slate-900 font-['Tajawal'] tabular-nums tracking-tight">
            {formatEGP(order.total)}
          </div>
        </div>

        {/* Product Image Thumbnails */}
        <div className="hidden md:flex items-center -space-x-2 space-x-reverse">
          {thumbnails.map(thumb => (
            <div
              key={thumb.id}
              className="w-7 h-7 rounded-lg border border-white bg-slate-100 overflow-hidden shadow-2xs shrink-0 relative"
              title={thumb.name}
            >
              {thumb.imageUrl ? (
                <img
                  src={thumb.imageUrl}
                  alt={thumb.name}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  onError={e => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400 font-bold bg-slate-50">
                  {thumb.name.charAt(0)}
                </div>
              )}
            </div>
          ))}

          {distinctCount > 3 && (
            <div className="w-7 h-7 rounded-lg border border-white bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center justify-center shadow-2xs shrink-0">
              +{distinctCount - 3}
            </div>
          )}
        </div>
      </div>

      {/* Phones: every product by its full name, so the order reads without opening it */}
      {(order.items || []).length > 0 && (
        <ul className="md:hidden divide-y divide-slate-100 rounded-lg bg-slate-50 px-2.5">
          {(order.items || []).map(item => (
            <li key={item.id} className="flex items-start gap-2 py-1.5 text-[13px] leading-snug">
              <span className="shrink-0 min-w-7 rounded-md bg-white border border-slate-200 px-1 text-center font-black tabular-nums text-slate-900">{Math.max(1, Number(item.quantity ?? 1))}×</span>
              <span className="font-bold text-slate-800">{item.product?.name || 'منتج'}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Operational Notice / Banner */}
      {operationalNotice && (
        <div className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 ${operationalNotice.color}`}>
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${operationalNotice.dot}`} />
          <span className="line-clamp-1">{operationalNotice.text}</span>
        </div>
      )}

      {/* Card Action Buttons Footer */}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100" onClick={e => e.stopPropagation()}>
          {advanceLabel && (
            <button
              type="button"
              disabled={isProcessing || (unpaid && (columnId === 'new' || columnId === 'review'))}
              onClick={() => onAdvance(order)}
              className={`flex-1 min-w-[110px] min-h-[42px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg text-sm md:text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${unpaid && (columnId === 'new' || columnId === 'review') ? 'bg-slate-100 text-slate-500' : advanceBtnClass}`}
            >
              {isProcessing ? (
                <RotateCw size={13} className="animate-spin" />
              ) : (
                unpaid && (columnId === 'new' || columnId === 'review') ? <span>بانتظار الدفع</span> : (
                <>
                  {advanceIcon}
                  <span>{advanceLabel}</span>
                </>
                )
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenDrawer(order)}
            className="min-h-[42px] md:min-h-[34px] px-3 md:px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm md:text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title="عرض كامل التفاصيل والأصناف"
          >
            <Eye size={13} className="text-slate-500" />
            <span>التفاصيل</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 560px SIDE DRAWER (ORDER DETAILS & REVIEW)
// ─────────────────────────────────────────────────────────────────────────────
interface OrderDetailsDrawerProps {
  order: Order;
  productsCatalogMap: Map<string, Product>;
  storeFleet: any[];
  itemQuantities: Record<string, number>;
  onAdjustQuantity: (itemId: string, delta: number) => void;
  onClose: () => void;
  onOpenMap?: () => void;
  onPrint: () => void;
  onAdvance: (targetStage: 'review' | 'preparing' | 'ready') => Promise<void>;
  onAssignCourier: (courierId: string) => Promise<void>;
  onReadyForNearby: () => Promise<void>;
  courierRequiredNotice?: string;
  onClearCourierNotice?: () => void;
  isProcessing: boolean;
  isAssigningCourier: boolean;
  onRefresh?: () => void;
}

const paymentLabel = (order: Order) => {
  const method = order.paymentMethod as string;
  if (method === 'cash') return { text: 'كاش عند التسليم', tone: 'bg-amber-50 text-amber-900 border-amber-200' };
  if (order.paymentStatus === 'paid' || sangoubCollects(order)) return { text: 'مدفوع عبر سنجوب', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  return { text: 'بانتظار الدفع الإلكتروني', tone: 'bg-sky-50 text-sky-900 border-sky-200' };
};

/** The delivery address without placeholder parts such as "دور غير محدد". */
const cleanAddress = (order: Order) => {
  const raw = order.deliveryAddress
    || [order.ministry, order.floorNumber && `دور ${order.floorNumber}`, order.roomNumber && `مكتب ${order.roomNumber}`].filter(Boolean).join(' - ');
  return String(raw || '').split(/\s+-\s+/).map(part => part.trim()).filter(part => part && !part.includes('غير محدد')).join('، ');
};

const PLATFORM = '__platform__';

export function OrderDetailsDrawer({
  order,
  productsCatalogMap,
  storeFleet,
  itemQuantities,
  onAdjustQuantity,
  onClose,
  onOpenMap,
  onPrint,
  onAdvance,
  onAssignCourier,
  courierRequiredNotice,
  onClearCourierNotice,
  isProcessing,
  isAssigningCourier,
  onRefresh,
}: OrderDetailsDrawerProps) {
  const status = order.orderStatus;
  const isNew = status === 'received' || status === 'pending';
  const isPreparing = status === 'preparing';
  const isReady = status === 'ready';
  const editable = isNew || isPreparing;
  const awaitingPlatform = isReady && (!order.courierId || order.courierId === PLATFORM);
  const [courier, setCourier] = useState(order.courierId || '');
  const [localError, setLocalError] = useState('');
  const notice = courierRequiredNotice || localError;
  const busy = isProcessing || isAssigningCourier;

  const quantity = (item: any) => (itemQuantities[item.id] !== undefined ? itemQuantities[item.id] : item.quantity || 1);
  const pieces = (order.items || []).reduce((sum, item) => sum + quantity(item), 0);
  const payment = paymentLabel(order);
  const address = cleanAddress(order);
  const customer = cleanCustomerName(order.profileName || '') || 'عميل سنجوب';

  const badge = isNew ? { label: 'جديد', tone: 'bg-red-50 text-red-700' }
    : isPreparing ? { label: 'قيد التجهيز', tone: 'bg-blue-50 text-blue-700' }
    : isReady ? { label: 'جاهز', tone: 'bg-emerald-50 text-emerald-700' }
    : status === 'delivered' ? { label: 'تم التسليم', tone: 'bg-emerald-50 text-emerald-700' }
    : { label: 'مع المندوب', tone: 'bg-indigo-50 text-indigo-700' };

  const options = [
    ...storeFleet.map((c: any) => ({ id: String(c.id), name: cleanCourierName(c.name || c.full_name || '') || 'مندوب المتجر', hint: c.offDuty ? 'متوقف عن العمل الآن' : c.phone ? String(c.phone) : 'مندوب المتجر' })),
    { id: PLATFORM, name: 'مندوب سنجوب قريب', hint: 'نرسل الطلب لأقرب مندوب متاح' },
  ];
  const chosen = options.find(option => option.id === courier);

  async function confirmReady() {
    if (!courier) {
      setLocalError('اختر من سيوصّل الطلب.');
      return;
    }
    await onAssignCourier(courier);
  }

  let primary: React.ReactNode;
  const unpaid = awaitingPayment(order);
  if (isNew && unpaid) {
    primary = (
      <button type="button" disabled
        className="flex-1 h-12 rounded-2xl bg-slate-100 text-slate-500 text-sm font-black flex items-center justify-center gap-2">
        <Clock size={18} />
        <span>بانتظار دفع العميل</span>
      </button>
    );
  } else if (isNew) {
    primary = (
      <button type="button" disabled={busy} onClick={() => void onAdvance('preparing')}
        className="flex-1 h-12 rounded-2xl bg-[#FF5900] hover:bg-[#e04f00] text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer">
        {busy ? <RotateCw size={16} className="animate-spin" /> : <Check size={18} />}
        <span>قبول وبدء التجهيز</span>
      </button>
    );
  } else if (isPreparing) {
    primary = (
      <button type="button" disabled={busy} onClick={() => void confirmReady()}
        className="flex-1 h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer">
        {busy ? <RotateCw size={16} className="animate-spin" /> : <CheckCircle2 size={18} />}
        <span className="truncate">{chosen ? (chosen.id === PLATFORM ? 'جاهز، اطلب مندوب سنجوب' : `جاهز، سلّمه إلى ${chosen.name}`) : 'الطلب جاهز'}</span>
      </button>
    );
  } else if (isReady) {
    primary = (
      <button type="button" onClick={onPrint}
        className="flex-1 h-12 rounded-2xl bg-[#FF5900] hover:bg-[#e04f00] text-white text-sm font-black flex items-center justify-center gap-2 cursor-pointer">
        <Printer size={18} />
        <span>طباعة الإيصال</span>
      </button>
    );
  } else {
    primary = (
      <button type="button" onClick={onClose}
        className="flex-1 h-12 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold cursor-pointer">
        إغلاق
      </button>
    );
  }

  return (
    <MerchantDrawer
      mobileSheet
      maxWidthClass="max-w-lg"
      bodyClassName="p-4 space-y-4"
      onClose={onClose}
      busy={busy}
      title={<span dir="ltr" className="font-mono">#{order.orderNumber || order.id.slice(0, 7)}</span>}
      headerExtra={<span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${badge.tone}`}>{badge.label}</span>}
      footer={
        <>
          {!isReady && (
            <button type="button" onClick={onPrint} aria-label="طباعة الإيصال" title="طباعة الإيصال"
              className="h-12 w-12 shrink-0 rounded-2xl border border-slate-200 text-slate-600 hover:bg-slate-50 flex items-center justify-center cursor-pointer">
              <Printer size={18} />
            </button>
          )}
          {primary}
        </>
      }
    >
      {/* Customer: who, where, how they pay */}
      <section className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-base font-black text-slate-900 truncate">{customer}</p>
          {address && (
            <p className="mt-1 flex items-start gap-1 text-[13px] text-slate-600 leading-relaxed">
              <MapPin size={14} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{address}</span>
            </p>
          )}
        </div>
        {order.phone && (
          <a href={`tel:${order.phone}`} aria-label={`اتصال بـ ${customer}`}
            className="h-11 w-11 shrink-0 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center active:scale-95">
            <Phone size={18} />
          </a>
        )}
      </section>

      {order.notes && order.notes.trim() && (
        <p className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[13px] font-bold text-amber-950 leading-relaxed">
          ملاحظة العميل: {order.notes}
        </p>
      )}

      {/* What to prepare */}
      <section aria-label="الأصناف">
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="text-sm font-black text-slate-900">الأصناف</h3>
          <span className="text-xs font-bold text-slate-500 tabular-nums">{pieces} قطعة</span>
        </div>
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {(order.items || []).map(item => {
            const product = productsCatalogMap.get(item.product?.id || '');
            const image = item.product?.imageUrl || product?.imageUrl || '';
            const qty = quantity(item);
            return (
              <li key={item.id} className="flex items-center gap-3 p-2.5">
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-slate-100 flex items-center justify-center">
                  {image
                    ? <img src={image} alt="" className="h-full w-full object-cover" onError={e => { (e.target as HTMLElement).style.display = 'none'; }} />
                    : <Package size={18} className="text-slate-400" aria-hidden="true" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-slate-900 leading-snug">{item.product?.name}</p>
                  {item.notes && <p className="mt-0.5 text-xs font-bold text-amber-700">{item.notes}</p>}
                </div>
                {editable ? (
                  <div className="flex shrink-0 items-center rounded-xl border border-slate-200 bg-slate-50">
                    <button type="button" aria-label="إنقاص الكمية" onClick={() => onAdjustQuantity(item.id, -1)}
                      className="h-9 w-9 flex items-center justify-center text-slate-600 cursor-pointer"><Minus size={14} /></button>
                    <span className="w-7 text-center text-sm font-black tabular-nums">{qty}</span>
                    <button type="button" aria-label="زيادة الكمية" onClick={() => onAdjustQuantity(item.id, 1)}
                      className="h-9 w-9 flex items-center justify-center text-slate-600 cursor-pointer"><Plus size={14} /></button>
                  </div>
                ) : (
                  <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-sm font-black tabular-nums">× {qty}</span>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex items-center justify-between gap-2 px-1">
          <span className={`rounded-lg border px-2 py-1 text-xs font-bold ${payment.tone}`}>{payment.text}</span>
          <span className="text-sm font-black text-slate-900 tabular-nums">الإجمالي {formatEGP(order.total)}</span>
        </div>
      </section>

      {/* Who delivers it: chosen while preparing, shown once ready */}
      {isPreparing && (
        <section aria-label="التوصيل">
          <h3 className="mb-2 text-sm font-black text-slate-900">من سيوصّل الطلب؟</h3>
          {notice && <p role="alert" className="mb-2 text-xs font-bold text-rose-700">{notice}</p>}
          <div role="radiogroup" className="grid gap-2">
            {options.map(option => {
              const on = courier === option.id;
              return (
                <button key={option.id} type="button" role="radio" aria-checked={on}
                  onClick={() => { setCourier(option.id); setLocalError(''); onClearCourierNotice?.(); }}
                  className={`flex items-center gap-3 rounded-2xl border p-3 text-right cursor-pointer transition-colors ${
                    on ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500' : notice ? 'border-rose-300 bg-white' : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}>
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-emerald-600' : 'border-slate-300'}`}>
                    {on && <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-slate-900">{option.name}</span>
                    <span className="block text-xs text-slate-500" dir={option.id === PLATFORM ? undefined : 'ltr'}>{option.hint}</span>
                  </span>
                  {option.id === PLATFORM ? <MapPin size={16} className="ms-auto text-slate-400" aria-hidden="true" /> : <Truck size={16} className="ms-auto text-slate-400" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {!editable && !awaitingPlatform && status !== 'delivered' && order.courierName && (
        <section className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3" aria-label="المندوب">
          <Truck size={18} className="shrink-0 text-emerald-600" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="text-slate-500">{isReady ? 'يستلمه ' : 'مع '}</span>
            <span className="font-black text-slate-900">{cleanCourierName(order.courierName) || order.courierName}</span>
          </p>
          {onOpenMap && (
            <button
              type="button"
              onClick={onOpenMap}
              className="h-10 shrink-0 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 text-xs font-bold text-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin size={14} className="text-[#FF5900]" aria-hidden="true" />
              <span>الخريطة</span>
            </button>
          )}
          {order.courierPhone && (
            <a href={`tel:${order.courierPhone}`} aria-label="اتصال بالمندوب"
              className="h-10 w-10 shrink-0 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 flex items-center justify-center"><Phone size={16} /></a>
          )}
        </section>
      )}

      {awaitingPlatform && (
        <MerchantAutoDispatch key={order.id} orderId={order.id} onAssigned={onRefresh}>
          {onOpenMap && (
            <button
              type="button"
              onClick={onOpenMap}
              className="mt-3 w-full h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <MapPin size={14} className="text-[#FF5900]" aria-hidden="true" />
              <span>فتح خريطة التتبع والمناديب</span>
            </button>
          )}
          {storeFleet.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <p className="mb-2 text-xs font-bold text-slate-500">أو سلّمه لمندوب المتجر</p>
              <div className="flex flex-wrap gap-2">
                {options.filter(option => option.id !== PLATFORM).map(option => (
                  <button key={option.id} type="button" disabled={busy} onClick={() => void onAssignCourier(option.id)}
                    className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer flex items-center gap-1.5">
                    <Truck size={14} className="text-slate-400" aria-hidden="true" />
                    {option.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </MerchantAutoDispatch>
      )}
    </MerchantDrawer>
  );
}
