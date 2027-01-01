import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowRight,
  BellOff,
  BellRing,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  Maximize,
  PanelRightClose,
  PanelRightOpen,
  Phone,
  RefreshCw,
  Search,
  Store as StoreIcon,
  VolumeX,
} from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';
import { courierPin } from '../lib/courierPin';
import { supabase } from '../lib/supabase';
import { OSM_CONFIG, type Coordinates } from '../services/osmRouting';
import { subscribeCourierLocation } from '../services/subscribeCourierLocation';
import { useOsmRoute } from '../services/useOsmRoute';
import type { Order, Store } from '../types';
import {
  clusterMapMarkers,
  courierStatusGroup,
  groupCouriersForRoster,
  matchesCourierScope,
  metersBetween,
  ordersWaitingForCourier,
  shouldPlotCourierOnMap,
  type CourierScopeFilter,
  type CourierStatusGroup,
  type DispatchSearch,
  type RosterSectionKey,
} from '../utils/couriersMapHelpers';
import { cleanCourierName, cleanCustomerName } from '../utils/sanitizeName';
import {
  DEFAULT_SERVICE_ZONES,
  readServiceZonesConfig,
  type ServiceZonesConfig,
} from '../utils/serviceZones';
import type { OperationsCourier } from './OperationsDashboard';

type CourierLocationStatus = 'ok' | 'gps_off' | 'permission_denied' | 'unknown';
type PresenceState = 'moving' | 'stopped' | 'gps_off' | 'off' | 'lost' | 'offline';
type FleetStatus = 'in_trip' | PresenceState;
type FleetFilter = 'all' | CourierStatusGroup;
type PanelTab = 'orders' | 'couriers';

type LiveCourierEntry = {
  id: string;
  name: string;
  phone: string;
  avatarUrl?: string | null;
  storeId: string;
  offDuty?: boolean;
  courierStatus: string;
  vehicleType: string;
  vehiclePlate: string;
  latitude: number | null;
  longitude: number | null;
  locationSource: 'available' | 'live' | 'last_known' | null;
  locationUpdatedAt: string | null;
  isAvailableNearby: boolean;
  isTrackingLive: boolean;
  isOnline: boolean;
  presence?: PresenceState;
  locationStatus?: CourierLocationStatus | null;
  receiving?: boolean | null;
  receivingChangedAt?: string | null;
  stoppedSince?: string | null;
  lastSeenAt?: string | null;
  speedKmh?: number | null;
  accuracyMeters?: number | null;
  appVersion?: string | null;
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

/** `color` fills map markers; `text` is its readable shade on white. */
const STATUS_META: Record<FleetStatus, { label: string; color: string; text: string }> = {
  in_trip: { label: 'في توصيلة', color: '#FF5900', text: '#b83f00' },
  moving: { label: 'متاح ويتحرك', color: '#08766b', text: '#08766b' },
  stopped: { label: 'متاح وواقف', color: '#08766b', text: '#08766b' },
  gps_off: { label: 'الموقع مقفول', color: '#DC2626', text: '#B91C1C' },
  lost: { label: 'انقطع الاتصال', color: '#DC2626', text: '#B91C1C' },
  off: { label: 'لا يستقبل', color: '#475569', text: '#475569' },
  offline: { label: 'التطبيق مقفول', color: '#94A3B8', text: '#64748B' },
};

const FILTERS: Array<[FleetFilter, string]> = [
  ['all', 'الكل'],
  ['in_trip', 'في توصيلة'],
  ['available', 'متاح'],
  ['attention', 'يحتاج متابعة'],
  ['off', 'مقفول'],
];

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007d92]';
const quietButton = `inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-bold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-default disabled:opacity-60 ${focusRing}`;

const STATUS_ORDER: FleetStatus[] = [
  'in_trip',
  'moving',
  'stopped',
  'gps_off',
  'lost',
  'off',
  'offline',
];

const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const decFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

function fmtInt(value: number): string {
  return intFmt.format(Math.round(Number.isFinite(value) ? value : 0));
}

function fmtKm(meters: number): string {
  const km = meters / 1000;
  return Number.isInteger(km) ? fmtInt(km) : decFmt.format(km);
}

function courierFleetStatus(c: LiveCourierEntry, inTrip: boolean): FleetStatus {
  if (inTrip) return 'in_trip';
  if (c.presence && c.presence !== 'offline') return c.presence;
  if (c.isOnline) return 'stopped';
  return 'offline';
}

function formatSince(iso: string | null | undefined): string {
  if (!iso) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'أقل من دقيقة';
  if (minutes < 60) return `${fmtInt(minutes)} د`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rem = minutes % 60;
    return rem ? `${fmtInt(hours)} س ${fmtInt(rem)} د` : `${fmtInt(hours)} س`;
  }
  return `${fmtInt(Math.floor(hours / 24))} يوم`;
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'لا يوجد موقع';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return 'الآن';
  if (diffSec < 3600) return `منذ ${fmtInt(Math.max(1, Math.floor(diffSec / 60)))} د`;
  if (diffSec < 86400) return `منذ ${fmtInt(Math.floor(diffSec / 3600))} س`;
  return `منذ ${fmtInt(Math.floor(diffSec / 86400))} ي`;
}

function isLocationStale(iso: string | null, maxMinutes = 30): boolean {
  if (!iso) return true;
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts > maxMinutes * 60_000;
}

function isRecentDelivery(iso: string | null | undefined, maxMinutes = 60): boolean {
  if (!iso) return false;
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return false;
  const diff = Date.now() - ts;
  return diff >= 0 && diff <= maxMinutes * 60_000;
}

function diagnosisLine(
  c: LiveCourierEntry,
  status: FleetStatus,
  activeOrder?: Order,
  lastDeliveredAt?: string | null
): string {
  switch (status) {
    case 'in_trip':
      return activeOrder
        ? `في توصيلة #${activeOrder.orderNumber}`
        : 'في توصيلة حالية';
    case 'moving':
      return c.speedKmh
        ? `يتحرك بسرعة ${fmtInt(c.speedKmh)} كم/س`
        : 'متاح ويتحرك الآن';
    case 'stopped': {
      const deliveredRecently = isRecentDelivery(lastDeliveredAt, 60);
      if (c.storeId && !c.offDuty) {
        if (deliveredRecently) {
          return `مندوب متجر · أنهى توصيلة منذ ${formatSince(lastDeliveredAt)}`;
        }
        if (!c.locationUpdatedAt || isLocationStale(c.locationUpdatedAt, 30)) {
          return 'مندوب متجر · متاح الآن (التطبيق شغال)';
        }
        return c.stoppedSince && !isLocationStale(c.stoppedSince, 30)
          ? `مندوب متجر · متاح (واقف منذ ${formatSince(c.stoppedSince)})`
          : 'مندوب متجر · متاح الآن';
      }
      if (deliveredRecently) {
        return `متاح · أنهى توصيلة منذ ${formatSince(lastDeliveredAt)}`;
      }
      return c.stoppedSince
        ? `متاح وواقف منذ ${formatSince(c.stoppedSince)}`
        : 'متاح ويستقبل الطلبات';
    }
    case 'gps_off':
      return c.locationStatus === 'permission_denied'
        ? 'رافض إذن الموقع · التطبيق شغال'
        : 'قافل زر اللوكيشن (GPS) · التطبيق شغال';
    case 'lost':
      return c.lastSeenAt
        ? `انقطع الاتصال / GPS توقف منذ ${formatSince(c.lastSeenAt)}`
        : 'انقطع الاتصال وهو متاح';
    case 'off':
      if (c.offDuty) {
        return 'متوقف عن العمل (أوقف زر «أنت تعمل الآن»)';
      }
      if (!c.locationUpdatedAt || isLocationStale(c.locationUpdatedAt, 30)) {
        return 'التطبيق شغال · الاستقبال مقفول (بدون موقع حالي)';
      }
      return c.receivingChangedAt
        ? `التطبيق شغال · قفل الاستقبال منذ ${formatSince(c.receivingChangedAt)}`
        : 'التطبيق شغال والاستقبال مقفول';
    case 'offline':
      return c.lastSeenAt
        ? `التطبيق مقفول · آخر فتح منذ ${formatSince(c.lastSeenAt)}`
        : 'لم يشغّل التطبيق من الأساس';
  }
}

const validPoint = (lat: unknown, lng: unknown): lat is number =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

function makeCourierMarkerIcon(status: FleetStatus, vehicleType: string, selected: boolean, photo?: string | null) {
  const bg = STATUS_META[status].color;
  const faded = status === 'offline' ? 'opacity:0.78;' : '';
  const carSvg =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>';
  const bikeSvg =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>';
  const svg = vehicleType === 'car' ? carSvg : bikeSvg;
  const scale = selected ? 'scale(1.18)' : 'scale(1)';
  const border = selected ? '3px solid #0F172A' : '2.5px solid #FFFFFF';
  return L.divIcon({
    className: 'sangoub-fleet-marker',
    html: courierPin(`<div style="width:36px;height:36px;border-radius:9999px;background:${bg};color:#FFFFFF;border:${border};box-shadow:0 3px 8px rgba(15,23,42,0.28);${faded}display:flex;align-items:center;justify-content:center;transform:${scale};transition:transform .15s ease;">${svg}</div>`, photo, bg, selected),
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function makeClusterMarkerIcon(count: number, color: string, hasSelected: boolean) {
  const border = hasSelected ? '3px solid #0F172A' : '2.5px solid #FFFFFF';
  const scale = hasSelected ? 'scale(1.12)' : 'scale(1)';
  return L.divIcon({
    className: 'sangoub-fleet-cluster',
    html: `<div style="width:38px;height:38px;border-radius:9999px;background:${color};color:#FFFFFF;border:${border};box-shadow:0 3px 8px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;font-family:Tajawal,sans-serif;font-weight:900;font-size:13px;font-variant-numeric:tabular-nums;transform:${scale};transition:transform .15s ease;">${fmtInt(count)}</div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
}

function makeStoreMarkerIcon(open: boolean, waiting: number, selected: boolean) {
  const bg = open || waiting ? '#0F172A' : '#94A3B8';
  const scale = selected ? 'transform:scale(1.25);' : '';
  const badge = waiting
    ? `<span style="position:absolute;top:-10px;inset-inline-start:13px;min-width:20px;height:20px;padding:0 5px;border-radius:9999px;background:#b83f00;color:#FFFFFF;border:2px solid #FFFFFF;display:flex;align-items:center;justify-content:center;font-family:Tajawal,sans-serif;font-weight:800;font-size:12px;line-height:1;">${fmtInt(waiting)}</span>`
    : '';
  return L.divIcon({
    className: 'sangoub-store-marker',
    html: `<div style="position:relative;${scale}width:24px;height:24px;border-radius:7px;background:${bg};color:#FFFFFF;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.22);display:flex;align-items:center;justify-content:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.4-4.4A2 2 0 0 1 7.8 2h8.4a2 2 0 0 1 1.4.6L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M2 7h20v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-2-1 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-2 1 2 2 0 0 1-2-2z"/></svg>${badge}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function makeDestinationMarkerIcon() {
  return L.divIcon({
    className: 'sangoub-dest-marker',
    html: '<div style="width:28px;height:28px;border-radius:9999px;background:#0F172A;color:#FFFFFF;border:2.5px solid #FFFFFF;box-shadow:0 3px 10px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg></div>',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function CouriersLiveMap({
  orders,
  stores,
  couriers: rosterFallback,
  connected,
  onNavigate,
}: {
  orders: Order[];
  stores: Store[];
  couriers: OperationsCourier[];
  connected: boolean;
  onNavigate: (section: string) => void;
}) {
  const [liveCouriers, setLiveCouriers] = useState<LiveCourierEntry[] | null>(null);
  const [dispatchRadiusMeters, setDispatchRadiusMeters] = useState<number>(5000);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [filter, setFilter] = useState<FleetFilter>('all');
  const [scopeFilter, setScopeFilter] = useState<CourierScopeFilter>('all');
  const [openSections, setOpenSections] = useState<Record<RosterSectionKey, boolean>>({
    active: true,
    attention: true,
    inactive: false,
  });
  const [mapZoom, setMapZoom] = useState<number>(13);
  const [search, setSearch] = useState('');
  const [selectedCourierId, setSelectedCourierId] = useState<string>('');
  const [rosterOpen, setRosterOpen] = useState(true);
  const [showStores, setShowStores] = useState(true);
  const [showOfflineOnMap, setShowOfflineOnMap] = useState(false);
  const [dispatchSearches, setDispatchSearches] = useState<DispatchSearch[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  // Until the admin picks a tab, the orders open whenever one is waiting.
  const [pickedTab, setPickedTab] = useState<PanelTab | null>(null);
  const [zonesConfig, setZonesConfig] = useState<ServiceZonesConfig>({
    strictMode: true,
    outsideMessage: 'خارج النطاق',
    zones: DEFAULT_SERVICE_ZONES,
  });
  const [realtimePoint, setRealtimePoint] = useState<{
    courierId: string;
    latitude: number;
    longitude: number;
    updatedAt?: string;
  } | null>(null);
  const [testingPush, setTestingPush] = useState(false);
  const [pushTestResult, setPushTestResult] = useState<{
    courierId: string;
    ok: boolean;
    message: string;
  } | null>(null);

  const handleTestCourierPush = useCallback(async (courierId: string) => {
    setTestingPush(true);
    setPushTestResult(null);
    try {
      const res = await authenticatedApi('/api/notifications', {
        action: 'test-courier-push',
        courierId,
        ring: true,
      });
      setPushTestResult({
        courierId,
        ok: Boolean(res?.ok),
        message: String(res?.message || (res?.ok ? 'تم إرسال الإشعار التجريبي.' : 'تعذر إرسال الإشعار التجريبي.')),
      });
    } catch (err) {
      setPushTestResult({
        courierId,
        ok: false,
        message: err instanceof Error ? err.message : 'تعذر إرسال الإشعار التجريبي.',
      });
    } finally {
      setTestingPush(false);
    }
  }, []);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const zonesLayerRef = useRef<L.LayerGroup | null>(null);
  const dispatchRadiusLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const couriersLayerRef = useRef<L.LayerGroup | null>(null);
  const storesLayerRef = useRef<L.LayerGroup | null>(null);
  const initialFitDoneRef = useRef(false);

  const fetchLiveFleet = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await authenticatedApi('/api/operations', { action: 'admin-couriers-live' });
      if (Array.isArray(res?.couriers)) {
        setLiveCouriers(res.couriers);
        setLastUpdatedAt(res.updatedAt || new Date().toISOString());
        if (typeof res?.dispatchRadiusMeters === 'number' && res.dispatchRadiusMeters > 0) {
          setDispatchRadiusMeters(res.dispatchRadiusMeters);
        }
        setDispatchSearches(Array.isArray(res.dispatchSearches) ? res.dispatchSearches : []);
        setLoadError('');
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'تعذر تحديث مواقع المناديب الحية.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveFleet(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchLiveFleet(false);
    }, 10000);
    const onVis = () => {
      if (!document.hidden) void fetchLiveFleet(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fetchLiveFleet]);

  useEffect(() => {
    let active = true;
    void supabase
      .from('delivery_service_coverage')
      .select('config')
      .eq('id', true)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data?.config) return;
        const parsed = readServiceZonesConfig(data.config);
        if (parsed) setZonesConfig(parsed);
      });
    return () => {
      active = false;
    };
  }, []);

  // Reflow Leaflet whenever the collapsible roster rail toggles
  useEffect(() => {
    const id = window.setTimeout(() => mapRef.current?.invalidateSize({ pan: false }), 160);
    return () => window.clearTimeout(id);
  }, [rosterOpen]);

  const activeOrderByCourier = useMemo(() => {
    const map = new Map<string, Order>();
    for (const o of orders) {
      if (o.courierId && o.orderStatus === 'with_courier' && !map.has(o.courierId)) {
        map.set(o.courierId, o);
      }
    }
    return map;
  }, [orders]);

  const lastDeliveredAtByCourier = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of orders) {
      if (!o.courierId || o.orderStatus !== 'delivered') continue;
      const raw = o.deliveredAt || o.updatedAt || o.createdAt;
      if (!raw) continue;
      const ts = new Date(raw).getTime();
      if (!Number.isFinite(ts)) continue;
      const prev = map.get(o.courierId);
      if (!prev || ts > new Date(prev).getTime()) {
        map.set(o.courierId, raw);
      }
    }
    return map;
  }, [orders]);

  const storeNameById = useMemo(() => new Map(stores.map((s) => [s.id, s.name])), [stores]);

  const mergedCouriers = useMemo<LiveCourierEntry[]>(() => {
    const base: LiveCourierEntry[] =
      liveCouriers !== null
        ? liveCouriers
        : rosterFallback.map((c) => ({
            id: c.id,
            name: c.name,
            phone: c.phone,
            avatarUrl: c.avatarUrl || null,
            storeId: c.storeId || '',
            courierStatus: c.courierStatus || 'active',
            vehicleType: c.vehicleType || 'motorcycle',
            vehiclePlate: '',
            latitude: null,
            longitude: null,
            locationSource: null,
            locationUpdatedAt: null,
            isAvailableNearby: false,
            isTrackingLive: false,
            isOnline: false,
          }));

    const isActiveCourier = (c: LiveCourierEntry) => {
      if (activeOrderByCourier.has(c.id)) return true;
      const st = String(c.courierStatus || '').trim().toLowerCase();
      return st === '' || st === 'active' || st === 'approved';
    };

    return base
      .filter(isActiveCourier)
      .map((entry) => {
        if (realtimePoint && realtimePoint.courierId === entry.id) {
          return {
            ...entry,
            latitude: realtimePoint.latitude,
            longitude: realtimePoint.longitude,
            locationSource: 'live' as const,
            locationUpdatedAt: realtimePoint.updatedAt || entry.locationUpdatedAt,
            isTrackingLive: true,
            isOnline: true,
            locationStatus: 'ok' as const,
          };
        }
        return entry;
      })
      .sort((a, b) => {
        const rank = (c: LiveCourierEntry) =>
          STATUS_ORDER.indexOf(courierFleetStatus(c, activeOrderByCourier.has(c.id)));
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        return a.name.localeCompare(b.name, 'ar');
      });
  }, [liveCouriers, rosterFallback, realtimePoint, activeOrderByCourier]);

  useEffect(() => {
    if (!selectedCourierId) {
      setRealtimePoint(null);
      return;
    }
    const stop = subscribeCourierLocation(
      selectedCourierId,
      (val) => {
        if (val?.coordinates && validPoint(val.coordinates.latitude, val.coordinates.longitude)) {
          setRealtimePoint({
            courierId: selectedCourierId,
            latitude: val.coordinates.latitude,
            longitude: val.coordinates.longitude,
            updatedAt: new Date(val.updatedAt || Date.now()).toISOString(),
          });
        }
      },
      () => {}
    );
    return () => {
      stop();
    };
  }, [selectedCourierId]);

  const statusOf = useCallback(
    (c: LiveCourierEntry) => courierFleetStatus(c, activeOrderByCourier.has(c.id)),
    [activeOrderByCourier]
  );

  const scopeCounts = useMemo(() => {
    let fleet = 0;
    let store = 0;
    for (const c of mergedCouriers) {
      if (matchesCourierScope(c.storeId, 'store')) store += 1;
      else fleet += 1;
    }
    return { all: mergedCouriers.length, fleet, store };
  }, [mergedCouriers]);

  const scopedCouriers = useMemo(
    () => mergedCouriers.filter((c) => matchesCourierScope(c.storeId, scopeFilter)),
    [mergedCouriers, scopeFilter]
  );

  const counts = useMemo(() => {
    const byStatus: Record<FleetStatus, number> = {
      in_trip: 0,
      moving: 0,
      stopped: 0,
      gps_off: 0,
      lost: 0,
      off: 0,
      offline: 0,
    };
    for (const c of scopedCouriers) byStatus[statusOf(c)] += 1;
    return {
      total: scopedCouriers.length,
      available: byStatus.moving + byStatus.stopped,
      in_trip: byStatus.in_trip,
      attention: byStatus.gps_off + byStatus.lost,
      off: byStatus.off + byStatus.offline,
      mapped: scopedCouriers.filter((c) => validPoint(c.latitude, c.longitude)).length,
    };
  }, [scopedCouriers, statusOf]);

  const filteredCouriers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedCouriers.filter((c) => {
      const st = statusOf(c);
      if (filter !== 'all' && courierStatusGroup(st) !== filter) return false;
      if (!q) return true;
      const ord = activeOrderByCourier.get(c.id);
      const stName = c.storeId ? storeNameById.get(c.storeId) || '' : '';
      return [c.name, c.phone, c.vehiclePlate, stName, ord?.orderNumber, ord?.deliveryAddress].some(
        (v) => String(v || '').toLowerCase().includes(q)
      );
    });
  }, [scopedCouriers, filter, search, activeOrderByCourier, storeNameById, statusOf]);

  const rosterSections = useMemo(
    () => groupCouriersForRoster(filteredCouriers, statusOf).filter((s) => s.items.length > 0),
    [filteredCouriers, statusOf]
  );

  const forceInactiveOpen =
    search.trim().length > 0 || filter === 'off';

  const waitingOrders = useMemo(
    () => ordersWaitingForCourier(orders, dispatchSearches),
    [orders, dispatchSearches]
  );

  const storePointById = useMemo(() => {
    const map = new Map<string, Coordinates>();
    for (const store of stores) {
      const latitude = store.coordinates?.latitude ?? store.latitude;
      const longitude = store.coordinates?.longitude ?? store.longitude;
      if (validPoint(latitude, longitude)) map.set(store.id, { latitude, longitude: Number(longitude) });
    }
    return map;
  }, [stores]);

  const waitingByStore = useMemo(() => {
    const map = new Map<string, number>();
    for (const { order } of waitingOrders) {
      if (order.storeId) map.set(order.storeId, (map.get(order.storeId) ?? 0) + 1);
    }
    return map;
  }, [waitingOrders]);

  const selectedWaiting = waitingOrders.find(({ order }) => order.id === selectedOrderId);
  const selectedStoreId = selectedWaiting?.order.storeId ?? '';
  const selectedStorePoint = storePointById.get(selectedStoreId);

  const nearestToOrder = useMemo(() => {
    if (!selectedStorePoint) return [];
    return mergedCouriers
      .filter((c) => courierStatusGroup(statusOf(c)) === 'available' && validPoint(c.latitude, c.longitude))
      .map((courier) => ({
        courier,
        meters: metersBetween(selectedStorePoint, {
          latitude: courier.latitude!,
          longitude: courier.longitude!,
        }),
      }))
      .filter(({ meters }) => meters <= dispatchRadiusMeters)
      .sort((a, b) => a.meters - b.meters);
  }, [selectedStorePoint, mergedCouriers, statusOf, dispatchRadiusMeters]);

  const tab: PanelTab = pickedTab ?? (waitingOrders.length ? 'orders' : 'couriers');

  const selectedCourier = useMemo(
    () => mergedCouriers.find((c) => c.id === selectedCourierId) || null,
    [mergedCouriers, selectedCourierId]
  );

  const selectedActiveOrder = selectedCourier ? activeOrderByCourier.get(selectedCourier.id) : undefined;

  const selectedPoint = useMemo<Coordinates | null>(() => {
    if (!selectedCourier || !validPoint(selectedCourier.latitude, selectedCourier.longitude)) {
      return null;
    }
    return { latitude: selectedCourier.latitude, longitude: Number(selectedCourier.longitude) };
  }, [selectedCourier?.latitude, selectedCourier?.longitude, selectedCourier?.id]);

  const { route: activeRoute, remaining } = useOsmRoute(
    selectedPoint,
    selectedActiveOrder?.coordinates || null,
    selectedActiveOrder?.id
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current) return;
    const fallbackZone = zonesConfig.zones.find((z) => z.active);
    const center: [number, number] = fallbackZone?.center ?? [30.0175, 31.7375];

    const instance = L.map(mapContainerRef.current, {
      scrollWheelZoom: true,
      zoomControl: false,
    }).setView(center, 13);

    L.control.zoom({ position: 'bottomleft' }).addTo(instance);
    L.tileLayer(OSM_CONFIG.tileUrl, {
      attribution: OSM_CONFIG.attribution,
      maxZoom: 19,
    }).addTo(instance);

    zonesLayerRef.current = L.layerGroup().addTo(instance);
    dispatchRadiusLayerRef.current = L.layerGroup().addTo(instance);
    storesLayerRef.current = L.layerGroup().addTo(instance);
    routeLayerRef.current = L.layerGroup().addTo(instance);
    couriersLayerRef.current = L.layerGroup().addTo(instance);
    mapRef.current = instance;
    const onZoomEnd = () => setMapZoom(instance.getZoom());
    instance.on('zoomend', onZoomEnd);

    const resize =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => instance.invalidateSize({ pan: false }))
        : null;
    resize?.observe(mapContainerRef.current);

    return () => {
      instance.off('zoomend', onZoomEnd);
      resize?.disconnect();
      instance.remove();
      mapRef.current = null;
      zonesLayerRef.current = null;
      dispatchRadiusLayerRef.current = null;
      routeLayerRef.current = null;
      couriersLayerRef.current = null;
      storesLayerRef.current = null;
    };
  }, []);

  // Store markers
  useEffect(() => {
    const group = storesLayerRef.current;
    if (!group) return;
    group.clearLayers();
    for (const store of stores) {
      const waiting = waitingByStore.get(store.id) ?? 0;
      // A store with a waiting order is never hidden.
      if (!showStores && !waiting) continue;
      const lat = store.coordinates?.latitude ?? store.latitude;
      const lng = store.coordinates?.longitude ?? store.longitude;
      if (!validPoint(lat, lng)) continue;
      const label = document.createElement('div');
      label.className = 'text-right font-bold text-xs';
      label.textContent = `${store.name} · ${
        store.status === 'closed' ? 'مغلق' : store.status === 'busy' ? 'مشغول' : 'مفتوح'
      }${waiting ? ` · ${fmtInt(waiting)} ينتظر مندوبًا` : ''}`;
      L.marker([lat, Number(lng)], {
        zIndexOffset: waiting ? 450 : 50,
        icon: makeStoreMarkerIcon(store.status !== 'closed', waiting, store.id === selectedStoreId),
      })
        .bindTooltip(label, { direction: 'top', offset: [0, -12] })
        .on('click', () => {
          const first = waitingOrders.find(({ order }) => order.storeId === store.id);
          if (first) handleSelectOrder(first.order);
        })
        .addTo(group);
    }
  }, [stores, showStores, waitingOrders, waitingByStore, selectedStoreId]);

  // Service coverage zones
  useEffect(() => {
    const group = zonesLayerRef.current;
    if (!group) return;
    group.clearLayers();
    for (const z of zonesConfig.zones) {
      if (!z.active) continue;
      const opts: L.PathOptions = {
        color: '#64748B',
        weight: 1,
        opacity: 0.45,
        fill: false,
        interactive: false,
      };
      if (z.type === 'polygon' && z.polygon) {
        L.polygon(z.polygon, opts).addTo(group);
      } else {
        L.circle(z.center, { ...opts, radius: z.radiusMeters }).addTo(group);
      }
    }
  }, [zonesConfig]);

  // How far couriers are asked, around the selected order's store or courier
  useEffect(() => {
    const group = dispatchRadiusLayerRef.current;
    if (!group) return;
    group.clearLayers();
    const center = selectedStorePoint ?? selectedPoint;
    if (!center || dispatchRadiusMeters <= 0) return;
    L.circle([center.latitude, center.longitude], {
      radius: dispatchRadiusMeters,
      color: '#08766b',
      weight: 2,
      opacity: 0.7,
      dashArray: '6 6',
      fillColor: '#08766b',
      fillOpacity: 0.05,
      interactive: false,
    }).addTo(group);
  }, [dispatchRadiusMeters, selectedStorePoint, selectedPoint]);

  // Courier markers (clustered by screen proximity) + auto-fit on first data load
  useEffect(() => {
    const group = couriersLayerRef.current;
    const instance = mapRef.current;
    if (!group || !instance) return;
    group.clearLayers();

    const validPoints = scopedCouriers
      .filter((c): c is LiveCourierEntry & { latitude: number; longitude: number } =>
        validPoint(c.latitude, c.longitude) &&
        c.longitude != null &&
        shouldPlotCourierOnMap({
          status: statusOf(c),
          showOfflineOnMap,
          activeFilter: filter,
          isSelected: c.id === selectedCourierId,
        })
      )
      .map((c) => ({
        id: c.id,
        lat: c.latitude,
        lng: c.longitude,
        item: c,
      }));

    const clusters = clusterMapMarkers(
      validPoints,
      (lat, lng) => instance.project([lat, lng], mapZoom),
      { radiusPx: 44, maxClusterZoom: 16, zoom: mapZoom }
    );

    const mappedCoords: L.LatLngExpression[] = validPoints.map((p) => [p.lat, p.lng]);

    for (const cluster of clusters) {
      if (cluster.items.length === 1) {
        const c = cluster.items[0];
        const status = statusOf(c);
        const marker = L.marker([cluster.lat, cluster.lng], {
          zIndexOffset: c.id === selectedCourierId ? 500 : 400 - STATUS_ORDER.indexOf(status) * 40,
          icon: makeCourierMarkerIcon(status, c.vehicleType, c.id === selectedCourierId, c.avatarUrl),
        });

        const tooltipEl = document.createElement('div');
        tooltipEl.className = 'text-right font-bold text-xs';
        const detail = diagnosisLine(
          c,
          status,
          activeOrderByCourier.get(c.id),
          lastDeliveredAtByCourier.get(c.id)
        );
        tooltipEl.textContent = `${cleanCourierName(c.name, c.phone)} · ${STATUS_META[status].label}${
          detail ? ` · ${detail}` : ''
        }`;
        marker.bindTooltip(tooltipEl, { direction: 'top', offset: [0, -14] });
        marker.on('click', () => {
          setSelectedCourierId(c.id);
          setSelectedOrderId('');
          setRosterOpen(true);
          instance.flyTo([cluster.lat, cluster.lng], Math.max(15, instance.getZoom()), {
            animate: true,
            duration: 0.55,
          });
        });
        marker.addTo(group);
      } else {
        let dominantStatus: FleetStatus = 'offline';
        let dominantRank = STATUS_ORDER.length;
        let hasSelected = false;
        const memberCoords: L.LatLngExpression[] = [];

        for (const c of cluster.items) {
          const st = statusOf(c);
          const rank = STATUS_ORDER.indexOf(st);
          if (rank < dominantRank) {
            dominantRank = rank;
            dominantStatus = st;
          }
          if (c.id === selectedCourierId) hasSelected = true;
          if (validPoint(c.latitude, c.longitude) && c.longitude != null) {
            memberCoords.push([c.latitude, c.longitude]);
          }
        }

        const clusterMarker = L.marker([cluster.lat, cluster.lng], {
          zIndexOffset: hasSelected ? 520 : 420 - dominantRank * 35,
          icon: makeClusterMarkerIcon(
            cluster.items.length,
            STATUS_META[dominantStatus].color,
            hasSelected
          ),
        });

        const names = cluster.items
          .slice(0, 3)
          .map((c) => cleanCourierName(c.name, c.phone))
          .join('، ');
        const extra = cluster.items.length > 3 ? ' وآخرون' : '';
        const tooltipEl = document.createElement('div');
        tooltipEl.className = 'text-right font-bold text-xs';
        tooltipEl.textContent = `${fmtInt(cluster.items.length)} مناديب: ${names}${extra}`;
        clusterMarker.bindTooltip(tooltipEl, { direction: 'top', offset: [0, -16] });

        clusterMarker.on('click', () => {
          if (memberCoords.length >= 2) {
            const bounds = L.latLngBounds(memberCoords);
            if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
              instance.flyTo([cluster.lat, cluster.lng], Math.max(17, mapZoom + 2), {
                animate: true,
                duration: 0.5,
              });
            } else {
              instance.fitBounds(bounds, { padding: [64, 64], maxZoom: 17, animate: true });
            }
          } else {
            instance.flyTo([cluster.lat, cluster.lng], Math.max(17, mapZoom + 2), {
              animate: true,
              duration: 0.5,
            });
          }
        });

        clusterMarker.addTo(group);
      }
    }

    if (!initialFitDoneRef.current && mappedCoords.length > 0) {
      initialFitDoneRef.current = true;
      if (mappedCoords.length === 1) {
        instance.setView(mappedCoords[0], 14, { animate: true });
      } else {
        instance.fitBounds(L.latLngBounds(mappedCoords), { padding: [52, 52], maxZoom: 15 });
      }
    }
  }, [scopedCouriers, statusOf, selectedCourierId, activeOrderByCourier, lastDeliveredAtByCourier, showOfflineOnMap, filter, mapZoom]);

  // Selected trip route & customer destination
  useEffect(() => {
    const group = routeLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!selectedActiveOrder?.coordinates) return;

    const dest = selectedActiveOrder.coordinates;
    if (validPoint(dest.latitude, dest.longitude)) {
      const destEl = document.createElement('span');
      destEl.textContent = cleanCustomerName(
        selectedActiveOrder.profileName,
        selectedActiveOrder.phone
      );
      L.marker([dest.latitude, dest.longitude], {
        zIndexOffset: 300,
        icon: makeDestinationMarkerIcon(),
      })
        .bindTooltip(destEl, { direction: 'top', offset: [0, -12] })
        .addTo(group);
    }

    if (activeRoute?.polyline && activeRoute.polyline.length >= 2) {
      L.polyline(activeRoute.polyline, {
        color: '#065F46',
        weight: 6,
        opacity: 0.22,
        lineJoin: 'round',
        interactive: false,
      }).addTo(group);

      L.polyline(activeRoute.polyline, {
        color: '#08766b',
        weight: 4.5,
        opacity: 0.95,
        lineJoin: 'round',
        dashArray: activeRoute.isFallback ? '7 7' : undefined,
        interactive: false,
      }).addTo(group);
    }
  }, [selectedActiveOrder, activeRoute]);

  const handleFitAll = () => {
    const instance = mapRef.current;
    if (!instance) return;
    const scopedPts: L.LatLngExpression[] = scopedCouriers
      .filter(
        (c) =>
          validPoint(c.latitude, c.longitude) &&
          shouldPlotCourierOnMap({
            status: statusOf(c),
            showOfflineOnMap,
            activeFilter: filter,
            isSelected: c.id === selectedCourierId,
          })
      )
      .map((c) => [c.latitude!, c.longitude!]);
    const pts: L.LatLngExpression[] =
      scopedPts.length > 0
        ? scopedPts
        : mergedCouriers
            .filter((c) => validPoint(c.latitude, c.longitude))
            .map((c) => [c.latitude!, c.longitude!]);
    if (pts.length >= 2) {
      instance.fitBounds(L.latLngBounds(pts), { padding: [52, 52], maxZoom: 15, animate: true });
    } else if (pts.length === 1) {
      instance.flyTo(pts[0], 14, { animate: true, duration: 0.55 });
    } else {
      const zonePts: L.LatLngExpression[] = zonesConfig.zones
        .filter((z) => z.active)
        .map((z) => z.center);
      if (zonePts.length >= 2) {
        instance.fitBounds(L.latLngBounds(zonePts), { padding: [36, 36], maxZoom: 13, animate: true });
      }
    }
  };

  const showRange = (point: Coordinates) => {
    mapRef.current?.flyToBounds(
      L.latLng(point.latitude, point.longitude).toBounds(dispatchRadiusMeters * 2),
      { padding: [12, 12], duration: 0.25 }
    );
  };

  const handleSelectCourier = (courier: LiveCourierEntry) => {
    setSelectedCourierId(courier.id);
    setSelectedOrderId('');
    if (mapRef.current && validPoint(courier.latitude, courier.longitude) && courier.longitude != null) {
      showRange({ latitude: courier.latitude, longitude: courier.longitude });
    }
  };

  const handleSelectOrder = (order: Order) => {
    setPickedTab('orders');
    setRosterOpen(true);
    setSelectedCourierId('');
    setSelectedOrderId(order.id);
    const point = order.storeId ? storePointById.get(order.storeId) : undefined;
    if (point) showRange(point);
  };

  const openTab = (next: PanelTab) => {
    setPickedTab(next);
    setSelectedCourierId('');
    setSelectedOrderId('');
  };

  const tabButton = (key: PanelTab, label: string, count: number, urgent: boolean) => (
    <button
      type="button"
      role="tab"
      id={`fleet-tab-${key}`}
      aria-selected={tab === key}
      aria-controls="fleet-panel"
      onClick={() => openTab(key)}
      className={`flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 border-b-2 text-sm font-bold transition-colors ${focusRing} ${
        tab === key
          ? 'border-[#0F172A] text-[#0F172A]'
          : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
      }`}
    >
      {label}
      <span
        className={`min-w-6 rounded-full px-1.5 py-0.5 text-xs tabular-nums ${
          urgent ? 'bg-[#b83f00] text-white' : 'bg-[#edf2f3] text-[#475569]'
        }`}
      >
        {fmtInt(count)}
      </span>
    </button>
  );

  const ordersList = waitingOrders.length === 0 ? (
    <div className="px-6 py-12 text-center">
      <p className="m-0 text-sm font-bold text-[#0F172A]">لا توجد طلبات تنتظر مندوبًا</p>
      <p className="m-0 mt-1 text-xs leading-relaxed text-[#64748B]">
        أي طلب يجهز ولم يأخذه مندوب يظهر هنا، مع عدد المناديب الذين وصلهم.
      </p>
    </div>
  ) : (
    <ul className="m-0 list-none divide-y divide-[#E2E8F0] p-0">
      {waitingOrders.map(({ order, search: dispatch, since }) => {
        const isSelected = order.id === selectedOrderId;
        const stuck = dispatch?.status === 'exhausted';
        return (
          <li key={order.id} className={isSelected ? 'bg-[#F8FAFC]' : ''}>
            <button
              type="button"
              aria-expanded={isSelected}
              onClick={() => (isSelected ? setSelectedOrderId('') : handleSelectOrder(order))}
              className={`block w-full cursor-pointer px-4 py-3 text-right transition-colors hover:bg-[#F8FAFC] ${focusRing}`}
            >
              <span className="flex items-baseline justify-between gap-3">
                <strong className="truncate text-sm font-bold text-[#0F172A]">
                  {(order.storeId && storeNameById.get(order.storeId)) || order.storeName || 'متجر'}
                </strong>
                <span className="shrink-0 text-xs font-bold text-[#0F172A] tabular-nums">
                  {formatSince(since)}
                </span>
              </span>
              <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs">
                <span className={`font-bold ${stuck ? 'text-[#B91C1C]' : 'text-[#475569]'}`}>
                  {stuck
                    ? 'لم يقبل أحد، عيّن مندوبًا'
                    : dispatch?.status === 'searching'
                    ? `البحث جارٍ، الجولة ${fmtInt(dispatch.round)} من 3`
                    : dispatch
                    ? 'أُرسل للمناديب'
                    : 'لم يبدأ البحث'}
                </span>
                <span className="shrink-0 text-[#64748B] tabular-nums" dir="ltr">
                  #{order.orderNumber}
                </span>
              </span>
            </button>

            {isSelected && (
              <div className="px-4 pb-4">
                <p className="m-0 text-xs text-[#64748B] tabular-nums">
                  {dispatch?.asked
                    ? `وصل إلى ${fmtInt(dispatch.asked)} من المناديب ولم يردوا بعد.`
                    : 'لا يوجد عرض مفتوح عند أي مندوب الآن.'}
                </p>
                <h3 className="m-0 mt-3 text-xs font-bold text-[#0F172A]">
                  المتاحون في نطاق {fmtKm(dispatchRadiusMeters)} كم
                </h3>
                {nearestToOrder.length ? (
                  <ul className="m-0 mt-1 list-none p-0">
                    {nearestToOrder.slice(0, 4).map(({ courier, meters }) => (
                      <li key={courier.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectCourier(courier)}
                          className={`flex h-9 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2 text-xs text-[#0F172A] hover:bg-[#edf2f3] ${focusRing}`}
                        >
                          <span className="truncate font-bold">
                            {cleanCourierName(courier.name, courier.phone)}
                          </span>
                          <span className="shrink-0 text-[#64748B] tabular-nums">
                            {decFmt.format(meters / 1000)} كم
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="m-0 mt-1 text-xs text-[#64748B]">
                    {selectedStorePoint
                      ? 'لا يوجد مندوب متاح قريب من المتجر الآن.'
                      : 'موقع المتجر غير مسجّل، فلا يمكن حساب القرب.'}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className={`mt-3 h-10 w-full cursor-pointer rounded-xl bg-[#b83f00] px-4 text-sm font-bold text-white transition-colors hover:bg-[#983400] ${focusRing}`}
                >
                  عيّن مندوبًا من صفحة الطلبات
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  const courierRow = (c: LiveCourierEntry) => {
    const cName = cleanCourierName(c.name, c.phone);
    const status = statusOf(c);
    const storeName = c.storeId ? storeNameById.get(c.storeId) : undefined;
    return (
      <li key={c.id}>
        <button
          type="button"
          onClick={() => handleSelectCourier(c)}
          className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-right transition-colors hover:bg-[#F8FAFC] ${focusRing}`}
        >
          {c.avatarUrl ? (
            <img src={c.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
          ) : (
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#edf2f3] text-sm font-bold text-[#0F172A]"
            >
              {cName.charAt(0)}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-3">
              <strong className="truncate text-sm font-bold text-[#0F172A]">{cName}</strong>
              <span className="max-w-[45%] shrink-0 truncate text-xs text-[#64748B]">
                {storeName || 'أسطول سنجوب'}
              </span>
            </span>
            <span className="mt-0.5 flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-medium" style={{ color: STATUS_META[status].text }}>
                {diagnosisLine(c, status, activeOrderByCourier.get(c.id), lastDeliveredAtByCourier.get(c.id))}
              </span>
              {c.pushReachability === 'no_device' && (
                <span className="inline-flex shrink-0 items-center gap-1 font-bold text-[#B91C1C]">
                  <BellOff size={12} aria-hidden="true" />
                  لا تصله إشعارات
                </span>
              )}
              {c.pushReachability === 'muted' && (
                <span className="inline-flex shrink-0 items-center gap-1 font-bold text-[#92400E]">
                  <VolumeX size={12} aria-hidden="true" />
                  صامت
                </span>
              )}
            </span>
          </span>
        </button>
      </li>
    );
  };

  const couriersList = (
    <>
      <div className="space-y-3 border-b border-[#E2E8F0] p-4">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B]"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="ابحث عن مندوب"
              placeholder="اسم أو هاتف أو طلب"
              className={`h-10 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] pl-3 pr-9 text-sm text-[#0F172A] placeholder:text-[#64748B] ${focusRing}`}
            />
          </div>
          <select
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as CourierScopeFilter)}
            aria-label="نوع المندوب"
            className={`h-10 w-32 shrink-0 cursor-pointer rounded-xl border border-[#E2E8F0] bg-white px-2 text-xs font-bold text-[#0F172A] ${focusRing}`}
          >
            <option value="all">كل الأنواع ({fmtInt(scopeCounts.all)})</option>
            <option value="fleet">سنجوب ({fmtInt(scopeCounts.fleet)})</option>
            <option value="store">المتاجر ({fmtInt(scopeCounts.store)})</option>
          </select>
        </div>
        <div role="group" aria-label="حالة المندوب" className="flex flex-wrap gap-1">
          {FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`h-9 cursor-pointer rounded-lg px-2 text-xs font-bold tabular-nums transition-colors ${focusRing} ${
                filter === key
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-[#edf2f3] text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {label} {fmtInt(key === 'all' ? counts.total : counts[key])}
            </button>
          ))}
        </div>
      </div>

      {loading && mergedCouriers.length === 0 ? (
        <div className="space-y-4 p-4" aria-label="جارٍ تحميل المناديب">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex animate-pulse items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-[#edf2f3]" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-32 rounded bg-[#edf2f3]" />
                <div className="h-3 w-48 rounded bg-[#edf2f3]" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredCouriers.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="m-0 text-sm font-bold text-[#0F172A]">
            {mergedCouriers.length
              ? 'لا يوجد مندوب بهذه التصفية'
              : loadError
              ? 'لم تصل بيانات المناديب'
              : 'لا يوجد مناديب مفعّلون بعد'}
          </p>
          {mergedCouriers.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilter('all');
                setScopeFilter('all');
                setSearch('');
              }}
              className={`${quietButton} mt-3`}
            >
              عرض كل المناديب
            </button>
          )}
        </div>
      ) : (
        rosterSections.map((section) => {
          const isOpen = (section.key === 'inactive' && forceInactiveOpen) || openSections[section.key];
          return (
            <section key={section.key} className="border-b border-[#E2E8F0] last:border-b-0">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() =>
                  setOpenSections((prev) => ({ ...prev, [section.key]: !prev[section.key] }))
                }
                className={`flex h-10 w-full cursor-pointer items-center justify-between px-4 text-xs font-bold text-[#475569] hover:text-[#0F172A] ${focusRing}`}
              >
                <span className="tabular-nums">
                  {section.label} ({fmtInt(section.items.length)})
                </span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className={`transition-transform ${isOpen ? '' : 'rotate-90'}`}
                />
              </button>
              {isOpen && (
                <ul className="m-0 list-none divide-y divide-[#edf2f3] p-0">
                  {section.items.map(courierRow)}
                </ul>
              )}
            </section>
          );
        })
      )}
    </>
  );

  const courierDetail = (c: LiveCourierEntry) => {
    const status = statusOf(c);
    const stats = c.dispatchStats;
    const storeName = c.storeId ? storeNameById.get(c.storeId) : undefined;
    const facts: Array<[string, string]> = [
      ['تابع لـ', storeName || 'أسطول سنجوب'],
      ['آخر موقع', formatRelativeTime(c.locationUpdatedAt)],
      ...(c.lastSeenAt ? [['آخر فتح للتطبيق', formatRelativeTime(c.lastSeenAt)] as [string, string]] : []),
      ...(c.accuracyMeters ? [['دقة الموقع', `${fmtInt(c.accuracyMeters)} متر`] as [string, string]] : []),
      ...(c.vehiclePlate ? [['اللوحة', c.vehiclePlate] as [string, string]] : []),
      ...(c.appVersion ? [['إصدار التطبيق', c.appVersion] as [string, string]] : []),
    ];
    const offers: Array<[string, number]> = stats
      ? [
          ['وصلته', stats.reached],
          ['قبلها', stats.accepted],
          ['رفضها', stats.declined],
          ['لم يرد', stats.expired],
          ['سبقه مندوب آخر', stats.takenByOther],
          ['لم تصله', stats.notReached],
        ]
      : [];
    const rows = (items: Array<[string, string | number]>) => (
      <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
        {items.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-medium text-[#64748B]">{label}</dt>
            <dd className="m-0 text-left font-bold text-[#0F172A] tabular-nums">
              <bdi>{typeof value === 'number' ? fmtInt(value) : value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    );

    return (
      <div className="p-4">
        <button
          type="button"
          onClick={() => setSelectedCourierId('')}
          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg text-xs font-bold text-[#475569] hover:text-[#0F172A] ${focusRing}`}
        >
          <ArrowRight size={16} aria-hidden="true" />
          رجوع للقائمة
        </button>
        <h2 className="m-0 mt-2 font-['Cairo'] text-lg font-extrabold text-[#0F172A]">
          {cleanCourierName(c.name, c.phone)}
        </h2>
        <p className="m-0 mt-0.5 text-sm font-bold" style={{ color: STATUS_META[status].text }}>
          {diagnosisLine(c, status, selectedActiveOrder, lastDeliveredAtByCourier.get(c.id))}
        </p>

        {selectedActiveOrder && (
          <p className="m-0 mt-3 rounded-xl bg-[#fff0e7] px-3 py-2.5 text-xs font-bold leading-relaxed text-[#8a2f00]">
            طلب <bdi>#{selectedActiveOrder.orderNumber}</bdi> إلى{' '}
            {selectedActiveOrder.deliveryAddress || 'العميل'}
            {remaining && `، باقي ${fmtInt(Math.ceil(remaining.durationSeconds / 60))} دقيقة تقريبًا`}
          </p>
        )}
        {!validPoint(c.latitude, c.longitude) && (
          <p className="m-0 mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-bold leading-relaxed text-amber-900">
            لا يوجد موقع مسجّل له. اطلب منه فتح التطبيق وتشغيل الموقع (GPS).
          </p>
        )}

        <div className="mt-4 flex gap-2">
          {c.phone && (
            <a href={`tel:${c.phone}`} className={`${quietButton} flex-1 no-underline`}>
              <Phone size={16} aria-hidden="true" />
              <bdi className="tabular-nums">{c.phone}</bdi>
            </a>
          )}
          <button
            type="button"
            onClick={() => void handleTestCourierPush(c.id)}
            disabled={testingPush}
            className={`${quietButton} flex-1`}
          >
            {testingPush ? (
              <Loader2 size={16} aria-hidden="true" className="animate-spin" />
            ) : (
              <BellRing size={16} aria-hidden="true" />
            )}
            جرّب إشعارًا
          </button>
        </div>
        {pushTestResult?.courierId === c.id && (
          <p
            role="status"
            className={`m-0 mt-2 text-xs font-bold leading-relaxed ${
              pushTestResult.ok ? 'text-[#08766b]' : 'text-[#B91C1C]'
            }`}
          >
            {pushTestResult.message}
          </p>
        )}

        <div className="mt-5">{rows(facts)}</div>

        <h3 className="m-0 mt-6 text-sm font-bold text-[#0F172A]">الطلبات المعروضة عليه</h3>
        {c.pushReachability === 'no_device' && (
          <p className="m-0 mt-1 text-xs font-bold leading-relaxed text-[#B91C1C]">
            لا تصله إشعارات. اطلب منه فتح التطبيق والسماح بالإشعارات.
          </p>
        )}
        {c.pushReachability === 'muted' && (
          <p className="m-0 mt-1 text-xs font-bold leading-relaxed text-[#92400E]">
            الإشعارات صامتة على هاتفه.
          </p>
        )}
        {stats && stats.total > 0 ? (
          rows(offers.filter(([, value]) => value > 0))
        ) : (
          <p className="m-0 mt-1 text-xs text-[#64748B]">لم يُعرض عليه أي طلب بعد.</p>
        )}
      </div>
    );
  };

  const layerButton = (on: boolean, toggle: () => void, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={toggle}
      className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-xs font-bold shadow-[0_2px_6px_rgba(15,23,42,0.18)] transition-colors ${focusRing} ${
        on ? 'bg-[#0F172A] text-white' : 'bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <section aria-label="خريطة المناديب" className="flex flex-col gap-3 font-['Tajawal'] text-[#0F172A]" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 font-['Cairo'] text-xl font-extrabold leading-snug">خريطة المناديب</h1>
          <p className="m-0 mt-0.5 text-xs text-[#64748B] tabular-nums" role="status">
            {!connected
              ? 'جارٍ الاتصال بالطلبات الحية'
              : lastUpdatedAt
              ? `آخر تحديث ${formatRelativeTime(lastUpdatedAt)}`
              : loadError
              ? 'لم تصل المواقع'
              : 'جارٍ تحميل المواقع'}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setRosterOpen((v) => !v)}
            aria-expanded={rosterOpen}
            className={quietButton}
          >
            {rosterOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            {rosterOpen ? 'إخفاء القائمة' : 'إظهار القائمة'}
          </button>
          <button
            type="button"
            onClick={() => void fetchLiveFleet(true)}
            disabled={refreshing}
            className={quietButton}
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            تحديث
          </button>
        </div>
      </header>

      {loadError && (
        <p role="alert" className="m-0 rounded-xl bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {loadError} {liveCouriers && 'المعروض الآن هو آخر بيانات وصلت. '}اضغط «تحديث» للمحاولة مرة أخرى.
        </p>
      )}

      <div className="flex flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white lg:h-[calc(100dvh-170px)] lg:min-h-[560px] lg:flex-row">
        {rosterOpen && (
          <aside className="order-2 flex min-h-0 w-full shrink-0 flex-col border-[#E2E8F0] lg:order-1 lg:w-[380px] lg:border-l">
            <div role="tablist" aria-label="محتوى القائمة" className="flex shrink-0 border-b border-[#E2E8F0]">
              {tabButton('orders', 'تنتظر مندوبًا', waitingOrders.length, waitingOrders.length > 0)}
              {tabButton('couriers', 'المناديب', mergedCouriers.length, false)}
            </div>
            <div
              id="fleet-panel"
              role="tabpanel"
              aria-labelledby={`fleet-tab-${tab}`}
              className="min-h-0 flex-1 lg:overflow-y-auto"
            >
              {selectedCourier ? courierDetail(selectedCourier) : tab === 'orders' ? ordersList : couriersList}
            </div>
          </aside>
        )}

        <div className="relative order-1 h-[46dvh] min-h-[320px] bg-[#edf2f3] lg:order-2 lg:h-auto lg:flex-1">
          <div ref={mapContainerRef} className="isolate h-full w-full" aria-label="مواقع المناديب والمتاجر" />
          <div className="absolute right-3 top-3 z-[500] flex flex-wrap gap-2">
            {layerButton(showStores, () => setShowStores((v) => !v), 'المتاجر', <StoreIcon size={16} />)}
            {layerButton(
              showOfflineOnMap,
              () => setShowOfflineOnMap((v) => !v),
              'المقفولون',
              showOfflineOnMap ? <Eye size={16} /> : <EyeOff size={16} />
            )}
            <button
              type="button"
              onClick={handleFitAll}
              className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-white px-3 text-xs font-bold text-[#0F172A] shadow-[0_2px_6px_rgba(15,23,42,0.18)] transition-colors hover:bg-[#F8FAFC] ${focusRing}`}
            >
              <Maximize size={16} />
              كل المناديب
            </button>
          </div>
          {counts.mapped === 0 && !loading && !loadError && (
            <p className="pointer-events-none absolute bottom-4 right-4 z-[500] m-0 max-w-[260px] rounded-xl bg-white px-3 py-2 text-xs font-bold leading-relaxed text-[#475569] shadow-[0_2px_6px_rgba(15,23,42,0.18)]">
              لا توجد مواقع الآن. يظهر المندوب عندما يفتح التطبيق ويبدأ الاستقبال.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
