import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Bell,
  BellOff,
  BellRing,
  Bike,
  Building2,
  Car,
  ChevronDown,
  ChevronLeft,
  Compass,
  Eye,
  EyeOff,
  Loader2,
  MapPinOff,
  Navigation,
  PanelRightClose,
  PanelRightOpen,
  Phone,
  Radar,
  Radio,
  RefreshCw,
  Route,
  Search,
  Smartphone,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';
import { supabase } from '../lib/supabase';
import { OSM_CONFIG, type Coordinates } from '../services/osmRouting';
import { subscribeCourierLocation } from '../services/subscribeCourierLocation';
import { useOsmRoute } from '../services/useOsmRoute';
import type { Order, Store } from '../types';
import {
  clusterMapMarkers,
  groupCouriersForRoster,
  matchesCourierScope,
  shouldPlotCourierOnMap,
  type CourierScopeFilter,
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
type FleetFilter = 'all' | 'available' | 'attention' | FleetStatus;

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

const STATUS_META: Record<FleetStatus, { label: string; color: string; chip: string }> = {
  in_trip: {
    label: 'في توصيلة',
    color: '#FF5900',
    chip: 'bg-[#fff0e7] text-[#b83f00] border-orange-200',
  },
  moving: {
    label: 'متاح ويتحرك',
    color: '#08766b',
    chip: 'bg-emerald-50 text-[#08766b] border-emerald-200',
  },
  stopped: {
    label: 'متاح وواقف',
    color: '#B45309',
    chip: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  gps_off: {
    label: 'اللوكيشن مقفول',
    color: '#DC2626',
    chip: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  lost: {
    label: 'انقطع الاتصال',
    color: '#BE123C',
    chip: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  off: {
    label: 'قافل الاستقبال',
    color: '#475569',
    chip: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  offline: {
    label: 'التطبيق مقفول',
    color: '#94A3B8',
    chip: 'bg-slate-50 text-slate-600 border-slate-200',
  },
};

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

function diagnosticBadge(c: LiveCourierEntry, status: FleetStatus): {
  label: string;
  tone: string;
  icon: 'gps_off' | 'offline' | 'lost' | 'ok';
} {
  if (status === 'gps_off') {
    return {
      label: c.locationStatus === 'permission_denied' ? 'إذن الموقع مرفوض' : 'زر اللوكيشن مقفول',
      tone: 'bg-rose-50 text-rose-800 border-rose-200',
      icon: 'gps_off',
    };
  }
  if (status === 'offline') {
    return {
      label: c.lastSeenAt ? 'التطبيق مقفول' : 'لم يفتح التطبيق',
      tone: 'bg-slate-100 text-slate-700 border-slate-200',
      icon: 'offline',
    };
  }
  if (status === 'lost') {
    return {
      label: 'انقطاع الإشارة',
      tone: 'bg-rose-50 text-rose-700 border-rose-200',
      icon: 'lost',
    };
  }
  if (status === 'off') {
    return {
      label: c.offDuty ? 'متوقف عن العمل' : 'التطبيق شغال · غير متاح',
      tone: 'bg-slate-100 text-slate-700 border-slate-300',
      icon: 'offline',
    };
  }
  return {
    label: c.accuracyMeters ? `GPS نشط ±${fmtInt(c.accuracyMeters)} م` : 'GPS نشط',
    tone: 'bg-emerald-50 text-[#08766b] border-emerald-200',
    icon: 'ok',
  };
}

const validPoint = (lat: unknown, lng: unknown): lat is number =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

function makeCourierMarkerIcon(status: FleetStatus, vehicleType: string, selected: boolean) {
  const bg = STATUS_META[status].color;
  const ring = `${bg}33`;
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
    html: `<div style="width:36px;height:36px;border-radius:9999px;background:${bg};color:#FFFFFF;border:${border};box-shadow:0 0 0 5px ${ring},0 4px 12px rgba(15,23,42,0.2);${faded}display:flex;align-items:center;justify-content:center;transform:${scale};transition:transform .15s ease;">${svg}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function makeClusterMarkerIcon(count: number, color: string, hasSelected: boolean) {
  const ring = `${color}33`;
  const border = hasSelected ? '3px solid #0F172A' : '2.5px solid #FFFFFF';
  const scale = hasSelected ? 'scale(1.12)' : 'scale(1)';
  return L.divIcon({
    className: 'sangoub-fleet-cluster',
    html: `<div style="width:38px;height:38px;border-radius:9999px;background:${color};color:#FFFFFF;border:${border};box-shadow:0 0 0 6px ${ring},0 4px 12px rgba(15,23,42,0.24);display:flex;align-items:center;justify-content:center;font-family:Tajawal,sans-serif;font-weight:900;font-size:13px;font-variant-numeric:tabular-nums;transform:${scale};transition:transform .15s ease;">${fmtInt(count)}</div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
}

function makeStoreMarkerIcon(open: boolean) {
  const bg = open ? '#0F172A' : '#94A3B8';
  return L.divIcon({
    className: 'sangoub-store-marker',
    html: `<div style="width:24px;height:24px;border-radius:7px;background:${bg};color:#FFFFFF;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.22);display:flex;align-items:center;justify-content:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.4-4.4A2 2 0 0 1 7.8 2h8.4a2 2 0 0 1 1.4.6L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M2 7h20v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-2-1 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-2 1 2 2 0 0 1-2-2z"/></svg></div>`,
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
}: {
  orders: Order[];
  stores: Store[];
  couriers: OperationsCourier[];
  connected: boolean;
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
  const [showDispatchRadius, setShowDispatchRadius] = useState(true);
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
      attention: byStatus.gps_off + byStatus.lost + byStatus.offline,
      byStatus,
      mapped: scopedCouriers.filter((c) => validPoint(c.latitude, c.longitude)).length,
    };
  }, [scopedCouriers, statusOf]);

  const filteredCouriers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedCouriers.filter((c) => {
      const st = statusOf(c);
      if (filter === 'available' && st !== 'moving' && st !== 'stopped') return false;
      if (filter === 'attention' && st !== 'gps_off' && st !== 'lost' && st !== 'offline') return false;
      if (
        filter !== 'all' &&
        filter !== 'available' &&
        filter !== 'attention' &&
        st !== filter
      ) {
        return false;
      }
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
    search.trim().length > 0 || filter === 'off' || filter === 'offline';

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
    if (!showStores) return;
    for (const store of stores) {
      const lat = store.coordinates?.latitude ?? store.latitude;
      const lng = store.coordinates?.longitude ?? store.longitude;
      if (!validPoint(lat, lng)) continue;
      const label = document.createElement('div');
      label.className = 'text-right font-bold text-xs';
      label.textContent = `${store.name} · ${
        store.status === 'closed' ? 'مغلق' : store.status === 'busy' ? 'مشغول' : 'مفتوح'
      }`;
      L.marker([lat, Number(lng)], {
        zIndexOffset: 50,
        icon: makeStoreMarkerIcon(store.status !== 'closed'),
      })
        .bindTooltip(label, { direction: 'top', offset: [0, -12] })
        .addTo(group);
    }
  }, [stores, showStores]);

  // Service coverage zones
  useEffect(() => {
    const group = zonesLayerRef.current;
    if (!group) return;
    group.clearLayers();
    for (const z of zonesConfig.zones) {
      if (!z.active) continue;
      const opts: L.PathOptions = {
        color: '#FF5900',
        weight: 1.5,
        opacity: 0.35,
        fillColor: '#FF5900',
        fillOpacity: 0.035,
        interactive: false,
      };
      if (z.type === 'polygon' && z.polygon) {
        L.polygon(z.polygon, opts).addTo(group);
      } else {
        L.circle(z.center, { ...opts, radius: z.radiusMeters }).addTo(group);
      }
    }
  }, [zonesConfig]);

  // Dispatch radius overlay (5 km default from server nearby_dispatch_settings)
  useEffect(() => {
    const group = dispatchRadiusLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showDispatchRadius || dispatchRadiusMeters <= 0) return;

    if (selectedCourier && validPoint(selectedCourier.latitude, selectedCourier.longitude) && selectedCourier.longitude != null) {
      L.circle([selectedCourier.latitude, selectedCourier.longitude], {
        radius: dispatchRadiusMeters,
        color: '#08766b',
        weight: 2,
        opacity: 0.72,
        dashArray: '6 6',
        fillColor: '#08766b',
        fillOpacity: 0.05,
        interactive: false,
      }).addTo(group);
      return;
    }

    for (const store of stores) {
      if (store.status === 'closed') continue;
      const lat = store.coordinates?.latitude ?? store.latitude;
      const lng = store.coordinates?.longitude ?? store.longitude;
      if (!validPoint(lat, lng)) continue;
      L.circle([lat, Number(lng)], {
        radius: dispatchRadiusMeters,
        color: '#08766b',
        weight: 1.2,
        opacity: 0.32,
        dashArray: '6 6',
        fillColor: '#08766b',
        fillOpacity: 0.02,
        interactive: false,
      }).addTo(group);
    }
  }, [showDispatchRadius, dispatchRadiusMeters, selectedCourier, stores]);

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
          icon: makeCourierMarkerIcon(status, c.vehicleType, c.id === selectedCourierId),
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

  const handleSelectCourier = (courier: LiveCourierEntry) => {
    setSelectedCourierId(courier.id);
    if (mapRef.current && validPoint(courier.latitude, courier.longitude) && courier.longitude != null) {
      mapRef.current.flyTo([courier.latitude, courier.longitude], showDispatchRadius ? 13 : 15, {
        animate: true,
        duration: 0.55,
      });
    }
  };

  const radiusKmLabel = fmtKm(dispatchRadiusMeters);

  return (
    <section
      aria-label="خريطة المناديب والرحلات الحية"
      className="space-y-3 text-[#0F172A] font-['Tajawal']"
      dir="rtl"
    >
      {/* Compact Borderless Command Header */}
      <header className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fff0e7] text-[#FF5900] border border-orange-200">
            <Compass size={18} />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-black text-[#0F172A] font-['Cairo'] m-0 leading-tight truncate">
              خريطة المناديب والأسطول الحية
            </h1>
            <p className="text-xs text-[#64748B] m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Radio size={12} className={connected ? 'text-[#08766b]' : 'text-amber-600'} />
                <span>{connected ? 'متصل' : 'جارٍ الاتصال'}</span>
              </span>
              {lastUpdatedAt && (
                <span>· تحديث {formatRelativeTime(lastUpdatedAt)}</span>
              )}
              <span>· نطاق الإسناد: {radiusKmLabel} كم</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRosterOpen((v) => !v)}
            aria-pressed={rosterOpen}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
          >
            {rosterOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            <span>{rosterOpen ? 'توسيع الخريطة' : `القائمة (${fmtInt(counts.total)})`}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDispatchRadius((v) => !v)}
            aria-pressed={showDispatchRadius}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold cursor-pointer transition-colors ${
              showDispatchRadius
                ? 'border-[#08766b] bg-emerald-50 text-[#08766b]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Radar size={14} />
            <span className="tabular-nums">نطاق {radiusKmLabel} كم</span>
          </button>

          <button
            type="button"
            onClick={() => setShowStores((v) => !v)}
            aria-pressed={showStores}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold cursor-pointer transition-colors ${
              showStores
                ? 'border-[#0F172A] bg-[#0F172A] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Building2 size={14} />
            <span>المتاجر</span>
          </button>

          <button
            type="button"
            onClick={() => setShowOfflineOnMap((v) => !v)}
            aria-pressed={showOfflineOnMap}
            title="إظهار أو إخفاء المناديب المقفولين على الخريطة"
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold cursor-pointer transition-colors ${
              showOfflineOnMap
                ? 'border-slate-700 bg-slate-700 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showOfflineOnMap ? <Eye size={14} /> : <EyeOff size={14} />}
            <span className="tabular-nums">
              المقفولون ({fmtInt(counts.byStatus.offline + counts.byStatus.off)})
            </span>
          </button>

          <button
            type="button"
            onClick={handleFitAll}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
          >
            <Navigation size={14} className="text-[#FF5900]" />
            <span>إظهار الكل</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchLiveFleet(true)}
            disabled={refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] px-3.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            <span>تحديث</span>
          </button>
        </div>
      </header>

      {loadError && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 m-0"
        >
          {loadError}
        </p>
      )}

      {/* Full-Viewport Split Map Workspace */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col lg:flex-row lg:h-[calc(100vh-165px)] min-h-[600px]">
        {/* Collapsible RTL Side Roster */}
        {rosterOpen && (
          <aside className="w-full lg:w-[360px] shrink-0 border-b lg:border-b-0 lg:border-l border-slate-200 bg-white flex flex-col max-h-[380px] lg:max-h-none">
            {/* Compact 4-Column Ledger KPI Strip */}
            <div className="grid grid-cols-4 divide-x divide-x-reverse divide-slate-200 border-b border-slate-200 bg-[#F8FAFC]/70">
              {(
                [
                  ['all', 'الكل', counts.total, '#0F172A'],
                  ['in_trip', 'توصيلة', counts.byStatus.in_trip, '#FF5900'],
                  ['available', 'متاح', counts.available, '#08766b'],
                  ['attention', 'GPS/مقفول', counts.attention, '#DC2626'],
                ] as const
              ).map(([key, label, value, color]) => {
                const active = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    aria-pressed={active}
                    className={`px-2 py-2.5 text-center transition-colors cursor-pointer ${
                      active ? 'bg-white shadow-[inset_0_-2px_0_#0F172A]' : 'hover:bg-white/70'
                    }`}
                  >
                    <span className="block text-[10px] font-bold text-[#64748B] truncate">
                      {label}
                    </span>
                    <strong className="block text-base font-black tabular-nums leading-snug" style={{ color }}>
                      {fmtInt(value)}
                    </strong>
                  </button>
                );
              })}
            </div>

            {/* Search & Horizontal Status Strip */}
            <div className="p-3 space-y-2 border-b border-slate-200 bg-white">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث بالاسم، الهاتف، المتجر، أو الطلب"
                  className="w-full h-9 pr-8 pl-8 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-[#0F172A] focus:border-[#007d92] focus:bg-white focus:outline-none"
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

              <div
                role="group"
                aria-label="تصفية حسب نوع المندوب"
                className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-0.5"
              >
                {(
                  [
                    ['all', 'الكل', scopeCounts.all],
                    ['fleet', 'أسطول سنجوب', scopeCounts.fleet],
                    ['store', 'مناديب المتاجر', scopeCounts.store],
                  ] as const
                ).map(([key, label, count]) => {
                  const active = scopeFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setScopeFilter(key)}
                      aria-pressed={active}
                      className={`h-7 rounded-lg px-1.5 text-[11px] font-bold transition-colors cursor-pointer flex items-center justify-center gap-1 tabular-nums ${
                        active
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      <span className="truncate">{label}</span>
                      <span className="text-[10px] opacity-75">{fmtInt(count)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(['all', ...STATUS_ORDER] as FleetFilter[]).map((key) => {
                  const active = filter === key;
                  const count = key === 'all' ? counts.total : counts.byStatus[key as FleetStatus];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer tabular-nums ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {key !== 'all' && !active && (
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: STATUS_META[key as FleetStatus].color }}
                        />
                      )}
                      <span>{key === 'all' ? 'الكل' : STATUS_META[key as FleetStatus].label}</span>
                      <span className="opacity-80">{fmtInt(count)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Grouped Roster List */}
            <div className="flex-1 overflow-y-auto">
              {loading && mergedCouriers.length === 0 ? (
                <div className="p-4 space-y-3 animate-pulse">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="space-y-1.5">
                      <div className="h-3.5 w-36 bg-slate-200 rounded" />
                      <div className="h-3 w-52 bg-slate-100 rounded" />
                    </div>
                  ))}
                </div>
              ) : filteredCouriers.length === 0 ? (
                <div className="px-4 py-10 text-center space-y-2">
                  <p className="text-xs font-bold text-[#64748B] m-0">
                    لا يوجد مناديب مطابقون للتصفية الحالية.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('all');
                      setScopeFilter('all');
                      setSearch('');
                    }}
                    className="text-[11px] font-bold text-[#FF5900] hover:underline cursor-pointer"
                  >
                    عرض كل المناديب
                  </button>
                </div>
              ) : (
                rosterSections.map((section) => {
                  const isOpen =
                    section.key === 'inactive' && forceInactiveOpen
                      ? true
                      : openSections[section.key];

                  return (
                    <div key={section.key} className="border-b border-slate-100 last:border-b-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setOpenSections((prev) => ({
                            ...prev,
                            [section.key]: !prev[section.key],
                          }))
                        }
                        className="w-full px-3 py-1.5 bg-[#F8FAFC] hover:bg-slate-100/80 border-b border-slate-100 flex items-center justify-between gap-2 text-right cursor-pointer transition-colors"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ background: section.color }}
                          />
                          <span className="text-[11px] font-black text-[#0F172A] truncate">
                            {section.label}
                          </span>
                          <span className="rounded-full bg-white border border-slate-200 px-1.5 py-0 text-[10px] font-bold text-[#64748B] tabular-nums">
                            {fmtInt(section.items.length)}
                          </span>
                        </span>
                        {isOpen ? (
                          <ChevronDown size={14} className="text-[#64748B] shrink-0" />
                        ) : (
                          <ChevronLeft size={14} className="text-[#64748B] shrink-0" />
                        )}
                      </button>

                      {isOpen && (
                        <div className="divide-y divide-slate-100">
                          {section.items.map((c) => {
                            const cName = cleanCourierName(c.name, c.phone);
                            const ord = activeOrderByCourier.get(c.id);
                            const dedicatedStore = c.storeId
                              ? storeNameById.get(c.storeId)
                              : undefined;
                            const status = statusOf(c);
                            const line = diagnosisLine(
                              c,
                              status,
                              ord,
                              lastDeliveredAtByCourier.get(c.id)
                            );
                            const isSelected = selectedCourierId === c.id;
                            const scopeLabel = dedicatedStore
                              ? dedicatedStore
                              : c.vehiclePlate || 'أسطول سنجوب';

                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => handleSelectCourier(c)}
                                className={`w-full px-3 py-2 text-right transition-colors cursor-pointer flex items-center gap-2 ${
                                  isSelected ? 'bg-[#fff0e7]/70' : 'bg-white hover:bg-slate-50/90'
                                }`}
                              >
                                <div className="relative shrink-0">
                                  {c.avatarUrl ? (
                                    <img
                                      src={c.avatarUrl}
                                      alt={cName}
                                      className="h-8 w-8 rounded-full object-cover border border-slate-200"
                                    />
                                  ) : (
                                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 border border-slate-200 text-xs font-black text-[#0F172A]">
                                      {cName.charAt(0)}
                                    </span>
                                  )}
                                  <span
                                    className="absolute -bottom-0.5 -left-0.5 h-2.5 w-2.5 rounded-full border-2 border-white"
                                    style={{ background: STATUS_META[status].color }}
                                  />
                                  {c.pushReachability && (
                                    <span
                                      title={
                                        c.pushReachability === 'no_device'
                                          ? 'لا تصله إشعارات (بدون جهاز مفعّل)'
                                          : c.pushReachability === 'muted'
                                          ? 'الإشعارات صامتة على جهاز المندوب'
                                          : 'الإشعارات مفعّلة وتصله'
                                      }
                                      className={`absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white text-white ${
                                        c.pushReachability === 'no_device'
                                          ? 'bg-rose-600'
                                          : c.pushReachability === 'muted'
                                          ? 'bg-amber-500'
                                          : 'bg-[#08766b]'
                                      }`}
                                    >
                                      {c.pushReachability === 'no_device' ? (
                                        <BellOff size={8} />
                                      ) : c.pushReachability === 'muted' ? (
                                        <VolumeX size={8} />
                                      ) : (
                                        <Bell size={8} />
                                      )}
                                    </span>
                                  )}
                                </div>

                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <strong className="truncate text-xs font-black text-[#0F172A]">
                                        {cName}
                                      </strong>
                                      <span className="truncate text-[10px] font-medium text-[#64748B] shrink">
                                        {scopeLabel}
                                      </span>
                                    </div>
                                    <span
                                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold border leading-none ${STATUS_META[status].chip}`}
                                    >
                                      {STATUS_META[status].label}
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-between gap-2">
                                    <p
                                      className="m-0 text-[11px] font-bold flex items-center gap-1 min-w-0 flex-1"
                                      style={{ color: STATUS_META[status].color }}
                                    >
                                      {status === 'gps_off' && (
                                        <MapPinOff size={11} className="shrink-0" />
                                      )}
                                      {status === 'lost' && (
                                        <WifiOff size={11} className="shrink-0" />
                                      )}
                                      {status === 'offline' && (
                                        <Smartphone size={11} className="shrink-0" />
                                      )}
                                      <span className="truncate">{line}</span>
                                    </p>
                                    <span className="shrink-0 text-[10px] text-[#64748B] tabular-nums">
                                      {formatRelativeTime(c.locationUpdatedAt)}
                                    </span>
                                  </div>

                                  {(c.pushReachability === 'no_device' ||
                                    c.pushReachability === 'muted' ||
                                    (c.dispatchStats && c.dispatchStats.total > 0)) && (
                                    <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px] font-bold tabular-nums">
                                      {c.pushReachability === 'no_device' && (
                                        <span className="inline-flex items-center gap-0.5 rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 border border-rose-200 leading-none">
                                          <BellOff size={9} />
                                          <span>بدون إشعارات</span>
                                        </span>
                                      )}
                                      {c.pushReachability === 'muted' && (
                                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 border border-amber-200 leading-none">
                                          <VolumeX size={9} />
                                          <span>صامت</span>
                                        </span>
                                      )}
                                      {c.dispatchStats && c.dispatchStats.total > 0 && (
                                        <>
                                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700 leading-none">
                                            وصل {fmtInt(c.dispatchStats.reached)}
                                          </span>
                                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[#08766b] leading-none">
                                            قبل {fmtInt(c.dispatchStats.accepted)}
                                          </span>
                                          {c.dispatchStats.declined > 0 && (
                                            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 leading-none">
                                              رفض {fmtInt(c.dispatchStats.declined)}
                                            </span>
                                          )}
                                          {c.dispatchStats.notReached > 0 && (
                                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 leading-none">
                                              لم يصل {fmtInt(c.dispatchStats.notReached)}
                                            </span>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Full-Bleed Map Canvas */}
        <div className="flex-1 relative bg-slate-100 min-h-[420px]">
          <div
            ref={mapContainerRef}
            className="h-full w-full isolate"
            aria-label="خريطة انتشار المناديب ومواقعهم الحية"
          />

          {/* Minimal Floating Corner Controls */}
          <div className="pointer-events-none absolute top-3 right-3 z-[500] flex flex-wrap items-center gap-2">
            {!rosterOpen && (
              <button
                type="button"
                onClick={() => setRosterOpen(true)}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-bold text-[#0F172A] shadow-sm hover:bg-white cursor-pointer tabular-nums"
              >
                <PanelRightOpen size={14} className="text-[#FF5900]" />
                <span>القائمة ({fmtInt(counts.total)})</span>
              </button>
            )}
            {showDispatchRadius && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#08766b] shadow-sm tabular-nums">
                <Radar size={12} />
                <span>
                  {selectedCourier && validPoint(selectedCourier.latitude, selectedCourier.longitude)
                    ? `نطاق المندوب ${radiusKmLabel} كم`
                    : `نطاق المتاجر ${radiusKmLabel} كم`}
                </span>
              </span>
            )}
          </div>

          {!selectedCourier && counts.mapped === 0 && !loading && (
            <div className="pointer-events-none absolute bottom-4 right-4 z-[500] rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-bold text-[#64748B] shadow-sm">
              لا توجد مواقع نشطة حالياً — تظهر مواقع المناديب فور تفعيل الاستقبال أو بدء توصيلة.
            </div>
          )}

          {/* Floating Selected Courier Telemetry Dock */}
          {selectedCourier && (() => {
            const st = statusOf(selectedCourier);
            const diag = diagnosticBadge(selectedCourier, st);
            const hasCoords = validPoint(selectedCourier.latitude, selectedCourier.longitude);
            const cName = cleanCourierName(selectedCourier.name, selectedCourier.phone);
            const dedicatedStore = selectedCourier.storeId
              ? storeNameById.get(selectedCourier.storeId)
              : undefined;

            return (
              <div className="absolute bottom-3 right-3 left-3 sm:left-auto sm:w-[440px] z-[500] rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-xs p-3.5 shadow-lg space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
                        style={{ background: STATUS_META[st].color }}
                      >
                        {selectedCourier.vehicleType === 'car' ? <Car size={18} /> : <Bike size={18} />}
                      </span>
                      {selectedCourier.pushReachability && (
                        <span
                          title={
                            selectedCourier.pushReachability === 'no_device'
                              ? 'لا تصله إشعارات (بدون جهاز مفعّل)'
                              : selectedCourier.pushReachability === 'muted'
                              ? 'الإشعارات صامتة على جهاز المندوب'
                              : 'الإشعارات مفعّلة وتصله'
                          }
                          className={`absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white text-white ${
                            selectedCourier.pushReachability === 'no_device'
                              ? 'bg-rose-600'
                              : selectedCourier.pushReachability === 'muted'
                              ? 'bg-amber-500'
                              : 'bg-[#08766b]'
                          }`}
                        >
                          {selectedCourier.pushReachability === 'no_device' ? (
                            <BellOff size={8} />
                          ) : selectedCourier.pushReachability === 'muted' ? (
                            <VolumeX size={8} />
                          ) : (
                            <Bell size={8} />
                          )}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <strong className="block truncate text-sm font-black text-[#0F172A] font-['Cairo']">
                        {cName}
                      </strong>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B] tabular-nums">
                        <span>{dedicatedStore ? `متجر: ${dedicatedStore}` : 'أسطول سنجوب'}</span>
                        {selectedCourier.vehiclePlate && <span>· {selectedCourier.vehiclePlate}</span>}
                        {selectedCourier.appVersion && <span>· v{selectedCourier.appVersion}</span>}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCourierId('')}
                    aria-label="إغلاق تفاصيل المندوب"
                    className="h-7 w-7 shrink-0 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold border ${diag.tone}`}>
                    {diag.icon === 'gps_off' && <MapPinOff size={12} />}
                    {diag.icon === 'lost' && <WifiOff size={12} />}
                    {diag.icon === 'offline' && <Smartphone size={12} />}
                    <span>{diag.label}</span>
                  </span>

                  {selectedCourier.phone && (
                    <a
                      href={`tel:${selectedCourier.phone}`}
                      dir="ltr"
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-0.5 font-bold text-[#0F172A] tabular-nums"
                    >
                      <Phone size={11} />
                      <span>{selectedCourier.phone}</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleTestCourierPush(selectedCourier.id)}
                    disabled={testingPush}
                    className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-[#fff0e7] hover:bg-orange-100 px-2.5 py-0.5 font-bold text-[#b83f00] cursor-pointer disabled:opacity-60"
                  >
                    {testingPush ? <Loader2 size={11} className="animate-spin" /> : <BellRing size={11} />}
                    <span>تجربة إشعار</span>
                  </button>

                  {selectedCourier.lastSeenAt && (
                    <span className="text-[#64748B] tabular-nums">
                      آخر فتح: {formatRelativeTime(selectedCourier.lastSeenAt)}
                    </span>
                  )}
                </div>

                {pushTestResult && pushTestResult.courierId === selectedCourier.id && (
                  <p
                    role="status"
                    className={`m-0 rounded-xl border px-3 py-2 text-[11px] font-bold ${
                      pushTestResult.ok
                        ? 'border-emerald-200 bg-emerald-50 text-[#08766b]'
                        : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {pushTestResult.message}
                  </p>
                )}

                <p className="m-0 text-xs font-bold text-slate-700">
                  {diagnosisLine(
                    selectedCourier,
                    st,
                    selectedActiveOrder,
                    lastDeliveredAtByCourier.get(selectedCourier.id)
                  )}
                </p>

                {selectedActiveOrder && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-[#08766b]">
                    <span className="truncate">
                      طلب #{selectedActiveOrder.orderNumber} · {selectedActiveOrder.deliveryAddress || 'وجهة العميل'}
                    </span>
                    {remaining && (
                      <span className="inline-flex items-center gap-1 shrink-0 tabular-nums">
                        <Route size={13} />
                        <span>{fmtInt(Math.ceil(remaining.durationSeconds / 60))} د</span>
                      </span>
                    )}
                  </div>
                )}

                {!hasCoords && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
                    لا يوجد موقع جغرافي مسجّل لهذا المندوب حالياً. تأكد أنه فاتح التطبيق ومفعّل زر اللوكيشن (GPS).
                  </div>
                )}

                {selectedCourier.pushReachability && (
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-black text-[#0F172A]">إشعارات الطلبات</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold border ${
                          selectedCourier.pushReachability === 'no_device'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : selectedCourier.pushReachability === 'muted'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-[#08766b] border-emerald-200'
                        }`}
                      >
                        {selectedCourier.pushReachability === 'no_device' ? (
                          <>
                            <BellOff size={10} />
                            <span>لا تصله إشعارات</span>
                          </>
                        ) : selectedCourier.pushReachability === 'muted' ? (
                          <>
                            <VolumeX size={10} />
                            <span>الإشعارات صامتة</span>
                          </>
                        ) : (
                          <>
                            <Bell size={10} />
                            <span>الإشعارات مفعّلة</span>
                          </>
                        )}
                      </span>
                    </div>

                    {selectedCourier.dispatchStats && (
                      <div className="grid grid-cols-5 gap-1.5 text-center tabular-nums">
                        <div className="rounded-lg border border-slate-200 bg-white py-1">
                          <div className="text-xs font-black text-[#0F172A]">{fmtInt(selectedCourier.dispatchStats.reached)}</div>
                          <div className="text-[9px] font-bold text-[#64748B]">وصل له</div>
                        </div>
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 py-1">
                          <div className="text-xs font-black text-[#08766b]">{fmtInt(selectedCourier.dispatchStats.accepted)}</div>
                          <div className="text-[9px] font-bold text-[#08766b]">قَبِل</div>
                        </div>
                        <div className="rounded-lg border border-rose-200 bg-rose-50/70 py-1">
                          <div className="text-xs font-black text-rose-700">{fmtInt(selectedCourier.dispatchStats.declined)}</div>
                          <div className="text-[9px] font-bold text-rose-700">رفض</div>
                        </div>
                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 py-1">
                          <div className="text-xs font-black text-amber-800">{fmtInt(selectedCourier.dispatchStats.notReached)}</div>
                          <div className="text-[9px] font-bold text-amber-800">لم يصل</div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white py-1">
                          <div className="text-xs font-black text-slate-700">{fmtInt(selectedCourier.dispatchStats.expired)}</div>
                          <div className="text-[9px] font-bold text-[#64748B]">بدون رد</div>
                        </div>
                      </div>
                    )}

                    {selectedCourier.dispatchStats && selectedCourier.dispatchStats.takenByOther > 0 && (
                      <p className="m-0 text-[10px] font-bold text-[#64748B] tabular-nums">
                        سبقه مندوب آخر على {fmtInt(selectedCourier.dispatchStats.takenByOther)} طلب (لا يُحسب رفضاً).
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </section>
  );
}
