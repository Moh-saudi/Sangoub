import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowRight,
  Bell,
  BellOff,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Store as StoreIcon,
  User,
  VolumeX,
  X,
} from 'lucide-react';
import type { Coordinates, Order, Store } from '../types';
import { authenticatedApi } from '../lib/authenticatedApi';
import { courierPin } from '../lib/courierPin';
import { OSM_CONFIG } from '../services/osmRouting';
import { useOrderTracking } from '../services/useOrderTracking';
import { useOsmRoute } from '../services/useOsmRoute';
import { cleanCourierName, cleanCustomerName } from '../utils/sanitizeName';
import { formatEGP } from '../utils/orderCalculations';
import { MerchantAutoDispatch } from './NearbyCourierDispatch';
import { resolveDistrictCoordinates } from './OrderMap';
import { TrackingMap } from './TrackingMap';

type TrackingStage = 'awaiting_courier' | 'coming_to_store' | 'in_transit' | 'delivered';
type StageFilter = 'all' | TrackingStage;
type WorkspaceMode = 'workbench' | 'overview_map';

type OverviewCourier = {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string | null;
  vehicleType: string;
  vehiclePlate: string;
  isStoreCourier: boolean;
  activeOrderId: string | null;
  activeOrderNumber: string | null;
  activeOrderStatus: string | null;
  latitude: number | null;
  longitude: number | null;
  locationUpdatedAt: string | null;
  presence: string;
  isLive: boolean;
  distanceToStoreMeters: number | null;
  pushReachability?: 'ready' | 'muted' | 'no_device';
  dispatchStats?: {
    total: number;
    reached: number;
    notReached: number;
    accepted: number;
    declined: number;
    takenByOther: number;
    expired: number;
    pending: number;
  };
};

type OverviewResponse = {
  store: {
    id: string;
    name: string;
    latitude: number | null;
    longitude: number | null;
  } | null;
  couriers: OverviewCourier[];
  updatedAt: string;
};

export interface MerchantLiveTrackingWorkspaceProps {
  orders: Order[];
  userStore: Store;
  availableCouriers: any[];
  connected: boolean;
  initialOrderId?: string;
  onSelectOrderId?: (orderId: string) => void;
  onAssignCourier?: (
    orderId: string,
    courierId: string,
    courierName?: string,
    courierPhone?: string,
  ) => Promise<void>;
  onRefreshOrders?: () => void;
  onNavigateKitchen: () => void;
}

const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const decFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const timeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});
const dateTimeFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  timeZone: 'Africa/Cairo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const STAGE_PRIORITY: Record<TrackingStage, number> = {
  awaiting_courier: 0,
  coming_to_store: 1,
  in_transit: 2,
  delivered: 3,
};

const STAGE_META: Record<TrackingStage, { label: string; shortLabel: string; pill: string; dot: string }> = {
  awaiting_courier: {
    label: 'بانتظار مندوب',
    shortLabel: 'بانتظار مندوب',
    pill: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500',
  },
  coming_to_store: {
    label: 'في طريق المتجر',
    shortLabel: 'قادم للمتجر',
    pill: 'bg-orange-50 text-orange-800 border-orange-200',
    dot: 'bg-orange-500',
  },
  in_transit: {
    label: 'في الطريق للعميل',
    shortLabel: 'في الطريق',
    pill: 'bg-sky-50 text-sky-800 border-sky-200',
    dot: 'bg-sky-500',
  },
  delivered: {
    label: 'تم التسليم',
    shortLabel: 'تم التسليم',
    pill: 'bg-teal-50 text-teal-800 border-teal-200',
    dot: 'bg-teal-600',
  },
};

function orderStage(order: Order): TrackingStage | null {
  if (order.orderStatus === 'ready' && !order.courierId) return 'awaiting_courier';
  if (order.orderStatus === 'ready' && Boolean(order.courierId)) return 'coming_to_store';
  if (order.orderStatus === 'with_courier' || order.orderStatus === 'picked_up') return 'in_transit';
  if (order.orderStatus === 'delivered') return 'delivered';
  return null;
}

function validCoord(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    lat !== null &&
    lat !== undefined &&
    lng !== null &&
    lng !== undefined &&
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180 &&
    (nLat !== 0 || nLng !== 0)
  );
}

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${decFmt.format(meters / 1000)} كم`;
  return `${intFmt.format(Math.max(1, Math.round(meters)))} متر`;
}

function cleanPhoneForWa(phone: string): string {
  let clean = phone.replace(/\D/g, '');
  if (clean.startsWith('01')) clean = `2${clean}`;
  return clean;
}

function paymentLabel(method?: string): { label: string; className: string } {
  switch (method) {
    case 'cash':
      return { label: 'كاش عند الاستلام', className: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'instapay':
      return { label: 'إنستا باي', className: 'bg-slate-100 text-slate-800 border-slate-200' };
    case 'vodafone_cash':
      return { label: 'فودافون كاش', className: 'bg-rose-50 text-rose-800 border-rose-200' };
    case 'geidea':
    case 'card':
      return { label: 'بطاقة بنكية', className: 'bg-teal-50 text-teal-800 border-teal-200' };
    default:
      return { label: 'غير محدد', className: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
}

function readOrderRating(order: Order): number | undefined {
  let rating: number | undefined = (order as any).customerRating;
  if (!rating && order.notes?.includes('[RATING:')) {
    const match = order.notes.match(/\[RATING:(\d+)\]/);
    if (match?.[1]) rating = Number(match[1]);
  }
  if (!rating) {
    try {
      const saved = localStorage.getItem('sangoub_order_ratings');
      if (saved) {
        const parsed = JSON.parse(saved);
        rating = parsed[order.id]?.rating || parsed[order.orderNumber]?.rating;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return rating;
}

function orderTimestamp(order: Order): number {
  const raw = order.updatedAt || order.createdAt || '';
  const ts = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(ts) ? ts : 0;
}

function overviewPin(kind: 'store' | 'courier_active' | 'courier_store' | 'courier_stale' | 'customer', title: string, photo?: string | null) {
  const color =
    kind === 'store'
      ? '#0F172A'
      : kind === 'courier_active'
      ? '#FF5900'
      : kind === 'courier_store'
      ? '#08766B'
      : kind === 'customer'
      ? '#0284C7'
      : '#64748B';
  const size = kind === 'customer' ? 26 : 32;
  const svg =
    kind === 'store'
      ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M2 7h20"/></svg>'
      : kind === 'customer'
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>'
      : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>';

  const pin = courierPin(`<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;border:2.5px solid #fff;background:${color};box-shadow:0 3px 10px rgba(15,23,42,0.25);">${svg}</span>`, photo, color);
  // Set as a property: names are typed by people and never go into HTML.
  pin.setAttribute('role', 'img');
  pin.setAttribute('aria-label', title);

  return L.divIcon({
    className: 'merchant-overview-pin',
    html: pin,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function SelectedOrderDetailPane({
  order,
  stage,
  storeId,
  storeCoords,
  overviewCourier,
  availableCouriers,
  onBackMobile,
  onAssignCourier,
  onRefreshAll,
}: {
  order: Order;
  stage: TrackingStage;
  storeId: string;
  storeCoords: Coordinates | null;
  overviewCourier: OverviewCourier | null;
  availableCouriers: any[];
  onBackMobile: () => void;
  onAssignCourier?: MerchantLiveTrackingWorkspaceProps['onAssignCourier'];
  onRefreshAll: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [isReassigning, setIsReassigning] = useState(false);
  const [selectedCourierId, setSelectedCourierId] = useState(order.courierId || '');
  const [assignBusy, setAssignBusy] = useState(false);
  const [handoverCode, setHandoverCode] = useState('');
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [handoverMsg, setHandoverMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [itemsExpanded, setItemsExpanded] = useState(true);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setSelectedCourierId(order.courierId || '');
    setIsReassigning(false);
    setHandoverCode('');
    setHandoverMsg(null);
    setAvatarFailed(false);
  }, [order.id, order.courierId]);

  const customerName = cleanCustomerName(order.profileName, order.phone);
  const customerPhone = order.phone || '';
  const courierName = order.courierId ? cleanCourierName(order.courierName || overviewCourier?.name, order.courierPhone || overviewCourier?.phone) : '';
  const courierPhone = order.courierPhone || overviewCourier?.phone || '';
  const matchedCourier = availableCouriers.find(
    (c: any) => (order.courierId && c.id === order.courierId) || (courierPhone && c.phone === courierPhone),
  );
  const courierAvatar =
    overviewCourier?.avatarUrl ||
    matchedCourier?.avatarUrl ||
    matchedCourier?.avatar_url ||
    matchedCourier?.photoUrl ||
    (order as any).courierAvatar ||
    '';

  const destCoords: Coordinates =
    order.coordinates && validCoord(order.coordinates.latitude, order.coordinates.longitude)
      ? order.coordinates
      : resolveDistrictCoordinates(order.deliveryAddress || order.ministry);

  const liveTracking = useOrderTracking(
    order.id,
    stage === 'in_transit' ? 'with_courier' : order.orderStatus,
    stage === 'in_transit',
    true,
    order.courierId,
  );

  const overviewPoint: Coordinates | null =
    overviewCourier && validCoord(overviewCourier.latitude, overviewCourier.longitude)
      ? { latitude: overviewCourier.latitude!, longitude: overviewCourier.longitude! }
      : null;

  const courierPoint: Coordinates | null = liveTracking.point || overviewPoint;
  const isCourierLive = Boolean(liveTracking.status === 'tracking' || overviewCourier?.isLive);
  const routeTarget: Coordinates | null =
    stage === 'coming_to_store' && storeCoords ? storeCoords : destCoords;
  const { route, remaining } = useOsmRoute(
    courierPoint && (stage === 'in_transit' || stage === 'coming_to_store') ? courierPoint : null,
    routeTarget,
    `${order.id}-${stage}`,
  );

  const deliveryAddress =
    [order.deliveryAddress, order.ministry, order.floorNumber && `دور ${order.floorNumber}`, order.roomNumber && `وحدة ${order.roomNumber}`]
      .filter(Boolean)
      .join(' · ') || 'العنوان غير محدد';

  const payment = paymentLabel(order.paymentMethod);
  const stageMeta = STAGE_META[stage];
  const rating = stage === 'delivered' ? readOrderRating(order) : undefined;
  const customerWa = customerPhone
    ? `https://wa.me/${cleanPhoneForWa(customerPhone)}?text=${encodeURIComponent(`السلام عليكم ${customerName}، معكم متجر سنجوب بخصوص طلبكم #${order.orderNumber}`)}`
    : '';
  const courierWa = courierPhone
    ? `https://wa.me/${cleanPhoneForWa(courierPhone)}?text=${encodeURIComponent(`السلام عليكم كابتن ${courierName}، بخصوص طلب #${order.orderNumber}`)}`
    : '';

  const copyOrderNo = () => {
    try {
      navigator.clipboard?.writeText(order.orderNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleAssign = async (courierId: string) => {
    if (!courierId || !onAssignCourier || courierId === order.courierId) return;
    const target = availableCouriers.find((c: any) => c.id === courierId);
    setAssignBusy(true);
    try {
      await onAssignCourier(order.id, courierId, target?.name || target?.full_name, target?.phone);
      setIsReassigning(false);
      onRefreshAll();
    } finally {
      setAssignBusy(false);
    }
  };

  const handleHandover = async () => {
    if (!storeId || handoverCode.length !== 4 || handoverBusy) return;
    setHandoverBusy(true);
    setHandoverMsg(null);
    try {
      await authenticatedApi('/api/operations', {
        action: 'store-handover',
        orderId: order.id,
        storeId,
        code: handoverCode,
      });
      setHandoverCode('');
      setHandoverMsg({ kind: 'ok', text: 'تم تأكيد تسليم الطلب للمندوب بنجاح.' });
      onRefreshAll();
    } catch (err) {
      setHandoverMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذر تأكيد كود التسليم.',
      });
    } finally {
      setHandoverBusy(false);
    }
  };

  const lastUpdateAt = liveTracking.lastArrivalAt
    ? timeFmt.format(new Date(liveTracking.lastArrivalAt))
    : overviewCourier?.locationUpdatedAt
    ? timeFmt.format(new Date(overviewCourier.locationUpdatedAt))
    : null;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col divide-y divide-slate-100">
      {/* 1. Order Identity & Quick Contact Bar */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackMobile}
              className="lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowRight size={14} />
              <span>القائمة</span>
            </button>
            <button
              type="button"
              onClick={copyOrderNo}
              className="inline-flex items-center gap-1.5 font-mono text-sm font-black text-slate-900 hover:text-orange-700 cursor-pointer tabular-nums"
              title="نسخ رقم الطلب"
            >
              <span dir="ltr">#{order.orderNumber}</span>
              {copied ? <Check size={13} className="text-teal-600" /> : <Copy size={13} className="text-slate-400" />}
            </button>
            <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border ${stageMeta.pill}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${stageMeta.dot}`} />
              <span>{stageMeta.label}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${payment.className}`}>
              {payment.label}
            </span>
            <span className="font-mono text-sm font-black text-slate-900 tabular-nums">
              {formatEGP(order.total)}
            </span>
          </div>
        </div>

        {/* Compact Contact Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs min-w-0">
            <User size={14} className="text-slate-500 shrink-0" />
            <span className="font-bold text-slate-900 truncate max-w-[140px]">{customerName}</span>
            {customerPhone && (
              <div className="flex items-center gap-1 border-r border-slate-200 pr-2 mr-0.5">
                <a
                  href={`tel:${customerPhone}`}
                  className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-700 hover:bg-slate-200 transition-colors"
                  title="اتصال بالعميل"
                  aria-label="اتصال بالعميل"
                >
                  <Phone size={13} />
                </a>
                {customerWa && (
                  <a
                    href={customerWa}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center w-6 h-6 rounded-md text-teal-700 hover:bg-teal-100 transition-colors"
                    title="واتساب العميل"
                    aria-label="واتساب العميل"
                  >
                    <MessageCircle size={13} />
                  </a>
                )}
              </div>
            )}
          </div>

          {order.courierId ? (
            <div className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs min-w-0">
              <div className="relative shrink-0">
                {courierAvatar && !avatarFailed ? (
                  <img
                    src={courierAvatar}
                    alt={courierName}
                    onError={() => setAvatarFailed(true)}
                    className="w-5 h-5 rounded-full object-cover border border-slate-200"
                  />
                ) : (
                  <Bike size={14} className="text-orange-600" />
                )}
                {overviewCourier?.pushReachability && (
                  <span
                    title={
                      overviewCourier.pushReachability === 'no_device'
                        ? 'لا تصله إشعارات (بدون جهاز مفعّل)'
                        : overviewCourier.pushReachability === 'muted'
                        ? 'الإشعارات صامتة على جهاز المندوب'
                        : 'الإشعارات مفعّلة وتصله'
                    }
                    className={`absolute -top-1 -right-1 flex h-3 w-3 items-center justify-center rounded-full border border-white text-white ${
                      overviewCourier.pushReachability === 'no_device'
                        ? 'bg-rose-600'
                        : overviewCourier.pushReachability === 'muted'
                        ? 'bg-amber-500'
                        : 'bg-teal-700'
                    }`}
                  >
                    {overviewCourier.pushReachability === 'no_device' ? (
                      <BellOff size={7} />
                    ) : overviewCourier.pushReachability === 'muted' ? (
                      <VolumeX size={7} />
                    ) : (
                      <Bell size={7} />
                    )}
                  </span>
                )}
              </div>
              <span className="font-bold text-slate-900 truncate max-w-[140px]">{courierName}</span>
              {overviewCourier?.pushReachability === 'no_device' && (
                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 leading-none">
                  بدون إشعارات
                </span>
              )}
              {overviewCourier?.dispatchStats && overviewCourier.dispatchStats.total > 0 && (
                <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                  وصل {intFmt.format(overviewCourier.dispatchStats.reached)} · قبل {intFmt.format(overviewCourier.dispatchStats.accepted)}
                  {overviewCourier.dispatchStats.declined > 0
                    ? ` · رفض ${intFmt.format(overviewCourier.dispatchStats.declined)}`
                    : ''}
                </span>
              )}
              {courierPhone && (
                <div className="flex items-center gap-1 border-r border-slate-200 pr-2 mr-0.5">
                  <a
                    href={`tel:${courierPhone}`}
                    className="inline-flex items-center justify-center w-6 h-6 rounded-md text-orange-700 hover:bg-orange-50 transition-colors"
                    title="اتصال بالكابتن"
                    aria-label="اتصال بالكابتن"
                  >
                    <Phone size={13} />
                  </a>
                  {courierWa && (
                    <a
                      href={courierWa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center w-6 h-6 rounded-md text-teal-700 hover:bg-teal-50 transition-colors"
                      title="واتساب الكابتن"
                      aria-label="واتساب الكابتن"
                    >
                      <MessageCircle size={13} />
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs font-bold">
              <Clock size={13} />
              <span>لم يُسند إلى مندوب بعد</span>
            </span>
          )}
        </div>
      </div>

      {/* 2. Contextual Primary Action Bar */}
      <div className="p-4 bg-slate-50/70 space-y-3">
        {stage === 'awaiting_courier' && (
          <div className="space-y-3">
            <MerchantAutoDispatch orderId={order.id} onAssigned={onRefreshAll} />
            {onAssignCourier && availableCouriers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70">
                <label className="text-xs font-bold text-slate-700 shrink-0">
                  أو إسناد مباشر لمندوب:
                </label>
                <select
                  value={selectedCourierId}
                  onChange={(e) => setSelectedCourierId(e.target.value)}
                  className="flex-1 min-w-[180px] h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-orange-500"
                >
                  <option value="">اختر كابتن توصيل...</option>
                  {availableCouriers.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {cleanCourierName(c.name || c.full_name, c.phone)}
                      {c.offDuty ? ' (غير متاح)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={assignBusy || !selectedCourierId}
                  onClick={() => void handleAssign(selectedCourierId)}
                  className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  {assignBusy ? 'جارٍ الإسناد...' : 'تكليف الآن'}
                </button>
              </div>
            )}
          </div>
        )}

        {stage === 'coming_to_store' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <KeyRound size={16} className="text-orange-600 shrink-0" />
                <div>
                  <p className="font-bold text-slate-900 m-0">كود التسليم للمندوب (4 أرقام)</p>
                  {overviewCourier?.distanceToStoreMeters !== null && overviewCourier?.distanceToStoreMeters !== undefined ? (
                    <p className="text-[11px] text-slate-600 m-0 tabular-nums">
                      الكابتن على بُعد {formatDistance(overviewCourier.distanceToStoreMeters)} من المتجر
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 m-0">
                      اطلب الكود من شاشة تطبيق الكابتن عند الوصول
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  dir="ltr"
                  value={handoverCode}
                  onChange={(e) => {
                    setHandoverCode(e.target.value.replace(/\D/g, '').slice(0, 4));
                    if (handoverMsg) setHandoverMsg(null);
                  }}
                  placeholder="0000"
                  aria-label="كود التسليم المكون من 4 أرقام"
                  className="w-24 h-9 px-2 text-center font-mono text-sm font-black tracking-widest rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-orange-500 tabular-nums"
                />
                <button
                  type="button"
                  disabled={handoverBusy || handoverCode.length !== 4}
                  onClick={() => void handleHandover()}
                  className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  {handoverBusy ? 'جارٍ التأكيد...' : 'تأكيد التسليم للكابتن'}
                </button>
                {onAssignCourier && availableCouriers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsReassigning((v) => !v)}
                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                  >
                    <RotateCcw size={12} />
                    <span>{isReassigning ? 'إلغاء' : 'تغيير الكابتن'}</span>
                  </button>
                )}
              </div>
            </div>

            {handoverMsg && (
              <p
                role="alert"
                className={`text-xs font-bold m-0 ${handoverMsg.kind === 'ok' ? 'text-teal-700' : 'text-rose-700'}`}
              >
                {handoverMsg.text}
              </p>
            )}
          </div>
        )}

        {stage === 'in_transit' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                <Navigation size={14} className={isCourierLive ? 'text-orange-600' : 'text-slate-400'} />
                <span>{isCourierLive ? 'بث مباشر من الكابتن' : 'بانتظار تحديث GPS من الكابتن'}</span>
              </span>
              {remaining && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white border border-slate-200 font-bold text-slate-700 tabular-nums">
                  <span>المتبقي: {intFmt.format(Math.max(1, Math.ceil(remaining.durationSeconds / 60)))} دقيقة</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-orange-700">{formatDistance(remaining.distanceMeters)}</span>
                </span>
              )}
              {lastUpdateAt && (
                <span className="text-[11px] text-slate-500 tabular-nums">آخر نقطة: {lastUpdateAt}</span>
              )}
            </div>
            {onAssignCourier && availableCouriers.length > 0 && (
              <button
                type="button"
                onClick={() => setIsReassigning((v) => !v)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
              >
                <RotateCcw size={12} />
                <span>{isReassigning ? 'إلغاء' : 'تغيير الكابتن'}</span>
              </button>
            )}
          </div>
        )}

        {stage === 'delivered' && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-teal-800 font-bold">
              <CheckCircle2 size={16} className="text-teal-600 shrink-0" />
              <span>
                تم تسليم الطلب للعميل
                {order.deliveredAt || order.updatedAt
                  ? ` · ${dateTimeFmt.format(new Date(order.deliveredAt || order.updatedAt || order.createdAt))}`
                  : ''}
              </span>
            </div>
            {rating && (
              <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-800 font-bold tabular-nums">
                <Star size={13} className="text-amber-500 fill-amber-400" />
                <span>{intFmt.format(rating)}/5</span>
              </div>
            )}
          </div>
        )}

        {/* Inline Reassign Panel */}
        {isReassigning && onAssignCourier && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
            <select
              value={selectedCourierId}
              onChange={(e) => setSelectedCourierId(e.target.value)}
              className="flex-1 min-w-[180px] h-9 px-2.5 rounded-lg border border-orange-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-orange-500"
            >
              <option value="">اختر كابتن بديل...</option>
              {availableCouriers.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {cleanCourierName(c.name || c.full_name, c.phone)}
                  {c.offDuty ? ' (غير متاح)' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={assignBusy || !selectedCourierId || selectedCourierId === order.courierId}
              onClick={() => void handleAssign(selectedCourierId)}
              className="h-9 px-3.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              {assignBusy ? 'جارٍ التحديث...' : 'تأكيد التغيير'}
            </button>
          </div>
        )}
      </div>

      {/* 3. Live Interactive Map */}
      <div className="p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600">
          <div className="flex items-center gap-3 flex-wrap">
            {storeCoords && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-900" />
                <span>المتجر</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-600" />
              <span>الكابتن</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-700" />
              <span>موقع العميل</span>
            </span>
          </div>
          {stage === 'coming_to_store' && storeCoords && (
            <span className="text-orange-700">المسار معروض نحو المتجر</span>
          )}
        </div>

        <TrackingMap
          mapKey={`${order.id}-${stage}`}
          height={340}
          point={courierPoint}
          destination={destCoords}
          store={storeCoords}
          route={route}
          live={isCourierLive}
          courierPhoto={courierAvatar}
        />
      </div>

      {/* 4. Address, Notes & Items Breakdown */}
      <div className="p-4 space-y-3 text-xs">
        <div className="flex items-start gap-2 text-slate-700">
          <MapPin size={15} className="text-teal-700 shrink-0 mt-0.5" />
          <span className="font-bold leading-relaxed">{deliveryAddress}</span>
        </div>

        {order.notes && (
          <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
            <span className="font-bold">ملاحظة العميل: </span>
            <span>{order.notes}</span>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setItemsExpanded((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer py-1"
          >
            <span className="inline-flex items-center gap-1.5">
              <Package size={14} className="text-slate-500" />
              <span>الأصناف ({intFmt.format(order.items?.length || 0)})</span>
            </span>
            <span className="text-[11px] text-slate-500">{itemsExpanded ? 'إخفاء' : 'عرض'}</span>
          </button>

          {itemsExpanded && (
            <div className="mt-2 divide-y divide-slate-100">
              {(order.items || []).map((item, idx) => (
                <div key={item.id || idx} className="py-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-black flex items-center justify-center font-mono tabular-nums shrink-0">
                      {intFmt.format(item.quantity)}
                    </span>
                    <span className="font-bold text-slate-900 truncate">{item.product?.name || 'صنف'}</span>
                    {item.notes && <span className="text-[10px] text-amber-700 truncate">({item.notes})</span>}
                  </div>
                  <span className="font-mono text-slate-700 font-bold tabular-nums shrink-0">
                    {formatEGP((item.product?.price || 0) * item.quantity)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-slate-600">
            <div className="flex items-center gap-3 tabular-nums">
              <span>
                الأصناف: <strong className="text-slate-900 font-mono">{formatEGP(order.subtotal || order.total - (order.deliveryFee || 0))}</strong>
              </span>
              {typeof order.deliveryFee === 'number' && (
                <span>
                  التوصيل: <strong className="text-slate-900 font-mono">{formatEGP(order.deliveryFee)}</strong>
                </span>
              )}
            </div>
            <span className="font-black text-slate-900 font-mono tabular-nums">
              الإجمالي: <span className="text-orange-700">{formatEGP(order.total)}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function MerchantOverviewMap({
  storeCoords,
  storeName,
  couriers,
  activeOrders,
  onSelectOrder,
}: {
  storeCoords: Coordinates | null;
  storeName: string;
  couriers: OverviewCourier[];
  activeOrders: Order[];
  onSelectOrder: (orderId: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef(false);

  const mappedCouriers = useMemo(
    () => couriers.filter((c) => validCoord(c.latitude, c.longitude)),
    [couriers],
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const center: L.LatLngExpression = storeCoords
      ? [storeCoords.latitude, storeCoords.longitude]
      : [30.0131, 31.7381];
    const map = L.map(containerRef.current, { attributionControl: true }).setView(center, 13);
    L.tileLayer(OSM_CONFIG.tileUrl, { attribution: OSM_CONFIG.attribution, maxZoom: 19 }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.invalidateSize()) : null;
    observer?.observe(containerRef.current);

    return () => {
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      fittedRef.current = false;
    };
  }, [storeCoords?.latitude, storeCoords?.longitude]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    const boundsPts: L.LatLngExpression[] = [];

    if (storeCoords) {
      const pt: L.LatLngExpression = [storeCoords.latitude, storeCoords.longitude];
      boundsPts.push(pt);
      const label = document.createElement('span');
      label.textContent = storeName || 'المتجر';
      L.marker(pt, { icon: overviewPin('store', storeName || 'المتجر'), zIndexOffset: 200 })
        .bindTooltip(label, { direction: 'top', offset: [0, -16] })
        .addTo(group);
    }

    for (const o of activeOrders) {
      const dest =
        o.coordinates && validCoord(o.coordinates.latitude, o.coordinates.longitude)
          ? o.coordinates
          : null;
      if (!dest) continue;
      const pt: L.LatLngExpression = [dest.latitude, dest.longitude];
      boundsPts.push(pt);
      const label = document.createElement('span');
      label.textContent = `طلب #${o.orderNumber} · ${cleanCustomerName(o.profileName, o.phone)}`;
      L.marker(pt, { icon: overviewPin('customer', `طلب #${o.orderNumber}`), zIndexOffset: 100 })
        .bindTooltip(label, { direction: 'top', offset: [0, -12] })
        .on('click', () => onSelectOrder(o.id))
        .addTo(group);
    }

    for (const c of mappedCouriers) {
      const pt: L.LatLngExpression = [c.latitude!, c.longitude!];
      boundsPts.push(pt);
      const kind = c.activeOrderId
        ? 'courier_active'
        : c.isLive
        ? 'courier_store'
        : 'courier_stale';
      const label = document.createElement('span');
      label.textContent = c.activeOrderNumber
        ? `${c.name} · طلب #${c.activeOrderNumber}`
        : `${c.name} · ${c.isLive ? 'متاح الآن' : 'غير متصل'}`;
      const marker = L.marker(pt, { icon: overviewPin(kind, c.name, c.avatarUrl), zIndexOffset: 300 })
        .bindTooltip(label, { direction: 'top', offset: [0, -16] })
        .addTo(group);
      if (c.activeOrderId) {
        marker.on('click', () => onSelectOrder(c.activeOrderId!));
      }
    }

    if (!fittedRef.current && boundsPts.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPts), { padding: [44, 44], maxZoom: 15 });
      fittedRef.current = true;
    }
  }, [storeCoords, storeName, mappedCouriers, activeOrders, onSelectOrder]);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div
        ref={containerRef}
        role="img"
        aria-label="خريطة شاملة للمتجر والمناديب والطلبات الجارية"
        className="w-full h-[460px] sm:h-[540px] relative z-0"
      />
      <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4 font-bold">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-900" />
            <span>المتجر</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-600" />
            <span>مندوب في توصيلة</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-700" />
            <span>مندوب المتجر</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-600" />
            <span>موقع العميل</span>
          </span>
        </div>
        <div className="font-bold text-slate-700 tabular-nums">
          {intFmt.format(mappedCouriers.length)} مندوب على الخريطة · {intFmt.format(activeOrders.length)} طلب جارٍ
        </div>
      </div>
    </div>
  );
}

export function MerchantLiveTrackingWorkspace({
  orders,
  userStore,
  availableCouriers,
  connected,
  initialOrderId = '',
  onSelectOrderId,
  onAssignCourier,
  onRefreshOrders,
  onNavigateKitchen,
}: MerchantLiveTrackingWorkspaceProps) {
  const [mode, setMode] = useState<WorkspaceMode>('workbench');
  const [filter, setFilter] = useState<StageFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(initialOrderId);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(initialOrderId));
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchOverview = useCallback(
    async (manual = false) => {
      if (!userStore?.id) return;
      if (manual) setRefreshing(true);
      try {
        const res = await authenticatedApi('/api/operations', {
          action: 'merchant-tracking-overview',
          storeId: userStore.id,
        });
        if (res && Array.isArray(res.couriers)) {
          setOverview(res as OverviewResponse);
        }
      } catch {
        // Keep last good overview state silently without breaking the queue
      } finally {
        if (manual) setRefreshing(false);
      }
    },
    [userStore?.id],
  );

  useEffect(() => {
    void fetchOverview(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchOverview(false);
    }, 10000);
    const onVis = () => {
      if (!document.hidden) void fetchOverview(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fetchOverview]);

  useEffect(() => {
    if (initialOrderId) {
      setSelectedId(initialOrderId);
      setMobileDetailOpen(true);
      setMode('workbench');
    }
  }, [initialOrderId]);

  const storeOrders = useMemo(() => {
    const isStoreOrder = (o: Order) =>
      o.storeId === userStore?.id ||
      o.storeIds?.includes(userStore?.id) ||
      o.items?.some((it: any) => it.product?.storeId === userStore?.id);

    return orders
      .filter(isStoreOrder)
      .map((order) => ({ order, stage: orderStage(order) }))
      .filter((entry): entry is { order: Order; stage: TrackingStage } => entry.stage !== null)
      .sort((a, b) => {
        if (STAGE_PRIORITY[a.stage] !== STAGE_PRIORITY[b.stage]) {
          return STAGE_PRIORITY[a.stage] - STAGE_PRIORITY[b.stage];
        }
        return orderTimestamp(b.order) - orderTimestamp(a.order);
      });
  }, [orders, userStore?.id]);

  const counts = useMemo(() => {
    const c: Record<StageFilter, number> = {
      all: storeOrders.length,
      awaiting_courier: 0,
      coming_to_store: 0,
      in_transit: 0,
      delivered: 0,
    };
    for (const entry of storeOrders) c[entry.stage] += 1;
    return c;
  }, [storeOrders]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return storeOrders.filter(({ order, stage }) => {
      if (filter !== 'all' && stage !== filter) return false;
      if (!q) return true;
      const hay = [
        order.orderNumber,
        cleanCustomerName(order.profileName, order.phone),
        cleanCourierName(order.courierName, order.courierPhone),
        order.deliveryAddress,
        order.ministry,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [storeOrders, filter, search]);

  useEffect(() => {
    if (filteredEntries.length === 0) return;
    if (!selectedId || !filteredEntries.some((e) => e.order.id === selectedId)) {
      setSelectedId(filteredEntries[0].order.id);
    }
  }, [filteredEntries, selectedId]);

  const selectedEntry = useMemo(
    () =>
      filteredEntries.find((e) => e.order.id === selectedId) ||
      storeOrders.find((e) => e.order.id === selectedId) ||
      filteredEntries[0] ||
      null,
    [filteredEntries, storeOrders, selectedId],
  );

  const overviewCourierById = useMemo(
    () => new Map((overview?.couriers || []).map((c) => [c.id, c])),
    [overview?.couriers],
  );

  const storeCoords: Coordinates | null = useMemo(() => {
    if (overview?.store && validCoord(overview.store.latitude, overview.store.longitude)) {
      return { latitude: overview.store.latitude!, longitude: overview.store.longitude! };
    }
    const lat = userStore?.coordinates?.latitude ?? (userStore as any)?.latitude;
    const lng = userStore?.coordinates?.longitude ?? (userStore as any)?.longitude;
    if (validCoord(lat, lng)) return { latitude: Number(lat), longitude: Number(lng) };
    return null;
  }, [overview?.store, userStore]);

  const activeNonDeliveredOrders = useMemo(
    () => storeOrders.filter((e) => e.stage !== 'delivered').map((e) => e.order),
    [storeOrders],
  );

  const handleSelectOrder = useCallback(
    (orderId: string) => {
      setSelectedId(orderId);
      setMobileDetailOpen(true);
      setMode('workbench');
      onSelectOrderId?.(orderId);
    },
    [onSelectOrderId],
  );

  const handleManualRefresh = () => {
    onRefreshOrders?.();
    void fetchOverview(true);
  };

  const filterTabs: Array<{ id: StageFilter; label: string }> = [
    { id: 'all', label: 'الكل' },
    { id: 'awaiting_courier', label: 'بانتظار مندوب' },
    { id: 'coming_to_store', label: 'في طريق المتجر' },
    { id: 'in_transit', label: 'في الطريق للعميل' },
    { id: 'delivered', label: 'تم التسليم' },
  ];

  return (
    <div className="space-y-4 font-['Tajawal']" dir="rtl">
      {/* Top Command Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 border border-orange-100 flex items-center justify-center shrink-0">
              <Navigation size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-slate-900 font-['Cairo'] m-0 leading-tight truncate">
                تتبع التوصيل والمناديب
              </h2>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 tabular-nums">
                <span className="inline-flex items-center gap-1 font-bold">
                  <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-teal-600' : 'bg-slate-400'}`} />
                  <span>{connected ? 'متصل' : 'غير متصل'}</span>
                </span>
                {overview?.updatedAt && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span>آخر تحديث {timeFmt.format(new Date(overview.updatedAt))}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setMode('workbench')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  mode === 'workbench'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Package size={14} />
                <span>لوحة التتبع</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('overview_map')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  mode === 'overview_map'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <StoreIcon size={14} />
                <span>الخريطة الشاملة</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="تحديث البيانات"
            >
              <RefreshCw size={13} className={refreshing ? 'animate-spin text-orange-600' : ''} />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        {/* Unified Segmented Pipeline Filter + Search */}
        {mode === 'workbench' && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {filterTabs.map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 border ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        active ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {intFmt.format(counts[tab.id])}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative flex-1 sm:flex-initial sm:w-64 min-w-[200px]">
              <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث برقم الطلب، العميل، الكابتن..."
                className="w-full h-9 pr-9 pl-8 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-orange-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mode 2: Overview Map */}
      {mode === 'overview_map' ? (
        <MerchantOverviewMap
          storeCoords={storeCoords}
          storeName={userStore.name}
          couriers={overview?.couriers || []}
          activeOrders={activeNonDeliveredOrders}
          onSelectOrder={handleSelectOrder}
        />
      ) : storeOrders.length === 0 ? (
        /* Teaching Empty State */
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 mx-auto flex items-center justify-center border border-orange-100">
            <Bike size={24} />
          </div>
          <h3 className="text-sm font-black text-slate-900 font-['Cairo'] m-0">
            لا توجد طلبات جاهزة أو جارية للتتبع حالياً
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed m-0">
            بمجرد تجهيز الطلب في شاشة استقبال وإدارة الطلبات، سيظهر هنا لمتابعة قبول المندوب، تأكيد كود التسليم، وتتبع المسار المباشر.
          </p>
          <button
            type="button"
            onClick={onNavigateKitchen}
            className="mt-2 h-10 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Package size={14} />
            <span>الانتقال إلى تجهيز الطلبات</span>
          </button>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2.5">
          <p className="text-xs font-bold text-slate-700 m-0">
            لا توجد طلبات مطابقة للتصفية الحالية.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setSearch('');
            }}
            className="text-xs font-bold text-orange-700 hover:underline cursor-pointer"
          >
            إعادة ضبط التصفية
          </button>
        </div>
      ) : (
        /* Mode 1: Master–Detail Live Workbench */
        <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-4 items-start">
          {/* Order Queue Rail */}
          <div
            className={`bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col ${
              mobileDetailOpen ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs font-bold text-slate-600">
              <span>قائمة الطلبات</span>
              <span className="font-mono tabular-nums text-slate-900">
                {intFmt.format(filteredEntries.length)}
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filteredEntries.map(({ order, stage }) => {
                const selected = selectedEntry?.order.id === order.id;
                const meta = STAGE_META[stage];
                const courierLabel = order.courierId
                  ? cleanCourierName(order.courierName, order.courierPhone)
                  : 'بانتظار قبول مندوب';
                const customerLabel = cleanCustomerName(order.profileName, order.phone);
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => handleSelectOrder(order.id)}
                    className={`w-full text-right px-4 py-3 transition-colors cursor-pointer space-y-1.5 ${
                      selected ? 'bg-orange-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            selected ? 'bg-orange-600' : meta.dot
                          }`}
                        />
                        <span dir="ltr" className="font-mono text-xs font-black text-slate-900 tabular-nums">
                          #{order.orderNumber}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.pill}`}>
                          {meta.shortLabel}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
                        {order.createdAt ? timeFmt.format(new Date(order.createdAt)) : ''}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`truncate ${
                          order.courierId ? 'text-slate-700 font-bold' : 'text-amber-700 font-bold'
                        }`}
                      >
                        {courierLabel} · <span className="font-normal text-slate-600">{customerLabel}</span>
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                        {formatEGP(order.total)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Order Command Stage */}
          <div className={mobileDetailOpen ? 'block' : 'hidden lg:block'}>
            {selectedEntry && (
              <SelectedOrderDetailPane
                order={selectedEntry.order}
                stage={selectedEntry.stage}
                storeId={userStore?.id || selectedEntry.order.storeId || ''}
                storeCoords={storeCoords}
                overviewCourier={
                  selectedEntry.order.courierId
                    ? overviewCourierById.get(selectedEntry.order.courierId) || null
                    : null
                }
                availableCouriers={availableCouriers}
                onBackMobile={() => setMobileDetailOpen(false)}
                onAssignCourier={onAssignCourier}
                onRefreshAll={handleManualRefresh}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
