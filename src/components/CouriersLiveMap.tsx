import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Bike,
  Building2,
  Car,
  Compass,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  Route,
  Search,
} from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';
import { supabase } from '../lib/supabase';
import { OSM_CONFIG, type Coordinates } from '../services/osmRouting';
import { subscribeCourierLocation } from '../services/subscribeCourierLocation';
import { useOsmRoute } from '../services/useOsmRoute';
import type { Order, Store } from '../types';
import { cleanCourierName, cleanCustomerName } from '../utils/sanitizeName';
import {
  DEFAULT_SERVICE_ZONES,
  readServiceZonesConfig,
  type ServiceZonesConfig,
} from '../utils/serviceZones';
import type { OperationsCourier } from './OperationsDashboard';

type LiveCourierEntry = {
  id: string;
  name: string;
  phone: string;
  avatarUrl?: string | null;
  storeId: string;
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
  receiving?: boolean | null;
  receivingChangedAt?: string | null;
  stoppedSince?: string | null;
  lastSeenAt?: string | null;
  speedKmh?: number | null;
  accuracyMeters?: number | null;
  appVersion?: string | null;
};

type PresenceState = 'moving' | 'stopped' | 'off' | 'lost' | 'offline';
type FleetStatus = 'in_trip' | PresenceState;
type FleetFilter = 'all' | FleetStatus;

/** Colors and words for each courier status, used by markers, chips and counts. */
const STATUS_META: Record<FleetStatus, { label: string; color: string; chip: string }> = {
  in_trip: { label: 'في توصيلة', color: '#FF5900', chip: 'bg-[#fff0e7] text-[#b83f00] border-orange-200' },
  moving: { label: 'متاح ويتحرك', color: '#059669', chip: 'bg-emerald-50 text-[#047857] border-emerald-200' },
  stopped: { label: 'متاح وواقف', color: '#CA8A04', chip: 'bg-amber-50 text-amber-800 border-amber-200' },
  off: { label: 'قافل الاستقبال', color: '#475569', chip: 'bg-slate-100 text-slate-700 border-slate-300' },
  lost: { label: 'انقطع الاتصال', color: '#DC2626', chip: 'bg-rose-50 text-rose-700 border-rose-200' },
  offline: { label: 'التطبيق مقفول', color: '#94A3B8', chip: 'bg-slate-50 text-slate-500 border-slate-200' },
};

const STATUS_ORDER: FleetStatus[] = ['in_trip', 'moving', 'stopped', 'lost', 'off', 'offline'];

function courierFleetStatus(c: LiveCourierEntry, inTrip: boolean): FleetStatus {
  if (inTrip) return 'in_trip';
  if (c.presence && c.presence !== 'offline') return c.presence;
  // Before the courier updates the app there is no presence record yet.
  if (c.isOnline) return 'stopped';
  return 'offline';
}

function formatSince(iso: string | null | undefined): string {
  if (!iso) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'أقل من دقيقة';
  if (minutes < 60) return `${minutes} د`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} س ${minutes % 60 ? `${minutes % 60} د` : ''}`.trim();
  return `${Math.floor(hours / 24)} يوم`;
}

/** One line under the courier's name that explains the status. */
function statusDetail(c: LiveCourierEntry, status: FleetStatus): string {
  switch (status) {
    case 'moving':
      return c.speedKmh ? `يتحرك بسرعة ${c.speedKmh} كم/س` : 'يتحرك الآن';
    case 'stopped':
      return c.stoppedSince ? `واقف منذ ${formatSince(c.stoppedSince)}` : 'يستقبل الطلبات';
    case 'off':
      return c.receivingChangedAt
        ? `قفل الاستقبال منذ ${formatSince(c.receivingChangedAt)} · التطبيق شغال`
        : 'التطبيق شغال والاستقبال مقفول';
    case 'lost':
      return `آخر إشارة منذ ${formatSince(c.lastSeenAt)} وهو مفعّل الاستقبال`;
    case 'offline':
      return c.lastSeenAt ? `آخر ظهور منذ ${formatSince(c.lastSeenAt)}` : 'لم يفتح تطبيق المندوب بعد';
    default:
      return '';
  }
}

const validPoint = (lat: unknown, lng: unknown): lat is number =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'لم يشارك الموقع بعد';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return 'الآن';
  if (diffSec < 3600) return `منذ ${Math.max(1, Math.floor(diffSec / 60))} د`;
  if (diffSec < 86400) return `منذ ${Math.floor(diffSec / 3600)} س`;
  return `منذ ${Math.floor(diffSec / 86400)} ي`;
}

function makeCourierMarkerIcon(
  status: FleetStatus,
  vehicleType: string,
  selected: boolean
) {
  const bg = STATUS_META[status].color;
  const ring = `${bg}40`;
  const faded = status === 'offline' ? 'opacity:0.75;' : '';
  const carSvg =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>';
  const bikeSvg =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>';
  const svg = vehicleType === 'car' ? carSvg : bikeSvg;
  const scale = selected ? 'scale(1.18)' : 'scale(1)';
  const border = selected ? '3px solid #0F172A' : '2.5px solid #FFFFFF';
  return L.divIcon({
    className: 'sangoub-fleet-marker',
    html: `<div style="width:36px;height:36px;border-radius:9999px;background:${bg};color:#FFFFFF;border:${border};box-shadow:0 0 0 5px ${ring},0 4px 12px rgba(15,23,42,0.22);${faded}display:flex;align-items:center;justify-content:center;transform:${scale};transition:transform .15s ease;">${svg}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function makeStoreMarkerIcon(open: boolean) {
  const bg = open ? '#0F172A' : '#94A3B8';
  return L.divIcon({
    className: 'sangoub-store-marker',
    html: `<div style="width:26px;height:26px;border-radius:8px;background:${bg};color:#FFFFFF;border:2px solid #FFFFFF;box-shadow:0 3px 8px rgba(15,23,42,0.25);display:flex;align-items:center;justify-content:center;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.4-4.4A2 2 0 0 1 7.8 2h8.4a2 2 0 0 1 1.4.6L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M2 7h20v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-2-1 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-2 1 2 2 0 0 1-2-2z"/></svg></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function makeDestinationMarkerIcon() {
  return L.divIcon({
    className: 'sangoub-dest-marker',
    html: '<div style="width:28px;height:28px;border-radius:9999px;background:#0F172A;color:#FFFFFF;border:2.5px solid #FFFFFF;box-shadow:0 3px 10px rgba(15,23,42,0.3);display:flex;align-items:center;justify-content:center;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg></div>',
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
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [filter, setFilter] = useState<FleetFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedCourierId, setSelectedCourierId] = useState<string>('');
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

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const zonesLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const couriersLayerRef = useRef<L.LayerGroup | null>(null);
  const storesLayerRef = useRef<L.LayerGroup | null>(null);
  const [showStores, setShowStores] = useState(true);
  const initialFitDoneRef = useRef(false);

  const fetchLiveFleet = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await authenticatedApi('/api/operations', { action: 'admin-couriers-live' });
      if (Array.isArray(res?.couriers)) {
        setLiveCouriers(res.couriers);
        setLastUpdatedAt(res.updatedAt || new Date().toISOString());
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

  const activeOrderByCourier = useMemo(() => {
    const map = new Map<string, Order>();
    for (const o of orders) {
      if (o.courierId && o.orderStatus === 'with_courier' && !map.has(o.courierId)) {
        map.set(o.courierId, o);
      }
    }
    return map;
  }, [orders]);

  const statusById = useMemo(() => {
    const map = new Map<string, FleetStatus>();
    for (const c of liveCouriers ?? []) map.set(c.id, courierFleetStatus(c, activeOrderByCourier.has(c.id)));
    return map;
  }, [liveCouriers, activeOrderByCourier]);

  const storeNameById = useMemo(
    () => new Map(stores.map((s) => [s.id, s.name])),
    [stores]
  );

  // Merge API live roster with fallback roster prop if API hasn't returned yet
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

    return base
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

  // Real-time subscription when selecting a courier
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
    (c: LiveCourierEntry) => statusById.get(c.id) ?? courierFleetStatus(c, activeOrderByCourier.has(c.id)),
    [statusById, activeOrderByCourier]
  );

  const counts = useMemo(() => {
    const byStatus: Record<FleetStatus, number> = {
      in_trip: 0, moving: 0, stopped: 0, off: 0, lost: 0, offline: 0,
    };
    for (const c of mergedCouriers) byStatus[statusOf(c)] += 1;
    return {
      total: mergedCouriers.length,
      receiving: byStatus.moving + byStatus.stopped,
      byStatus,
      mapped: mergedCouriers.filter((c) => validPoint(c.latitude, c.longitude)).length,
    };
  }, [mergedCouriers, statusOf]);

  const filteredCouriers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedCouriers.filter((c) => {
      if (filter !== 'all' && statusOf(c) !== filter) return false;
      if (!q) return true;
      const ord = activeOrderByCourier.get(c.id);
      const stName = c.storeId ? storeNameById.get(c.storeId) || '' : '';
      return [c.name, c.phone, c.vehiclePlate, stName, ord?.orderNumber, ord?.deliveryAddress]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [mergedCouriers, filter, search, activeOrderByCourier, storeNameById, statusOf]);

  const selectedCourier = useMemo(
    () => mergedCouriers.find((c) => c.id === selectedCourierId) || null,
    [mergedCouriers, selectedCourierId]
  );

  const selectedActiveOrder = selectedCourier ? activeOrderByCourier.get(selectedCourier.id) : undefined;

  const selectedPoint = useMemo<Coordinates | null>(() => {
    if (!selectedCourier || !validPoint(selectedCourier.latitude, selectedCourier.longitude)) return null;
    return { latitude: selectedCourier.latitude, longitude: Number(selectedCourier.longitude) };
  }, [selectedCourier?.latitude, selectedCourier?.longitude, selectedCourier?.id]);

  const { route: activeRoute, remaining } = useOsmRoute(
    selectedPoint,
    selectedActiveOrder?.coordinates || null,
    selectedActiveOrder?.id
  );

  // Initialize Leaflet map once (always visible)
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
    storesLayerRef.current = L.layerGroup().addTo(instance);
    routeLayerRef.current = L.layerGroup().addTo(instance);
    couriersLayerRef.current = L.layerGroup().addTo(instance);
    mapRef.current = instance;

    const resize =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => instance.invalidateSize({ pan: false }))
        : null;
    resize?.observe(mapContainerRef.current);

    return () => {
      resize?.disconnect();
      instance.remove();
      mapRef.current = null;
      zonesLayerRef.current = null;
      routeLayerRef.current = null;
      couriersLayerRef.current = null;
      storesLayerRef.current = null;
    };
  }, []);

  // Store locations, so couriers can be seen against the stores they serve.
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
      label.textContent = `${store.name} · ${store.status === 'closed' ? 'مغلق' : store.status === 'busy' ? 'مشغول' : 'مفتوح'}`;
      L.marker([lat, Number(lng)], {
        zIndexOffset: 50,
        icon: makeStoreMarkerIcon(store.status !== 'closed'),
      })
        .bindTooltip(label, { direction: 'top', offset: [0, -12] })
        .addTo(group);
    }
  }, [stores, showStores]);

  // Render Coverage Zones
  useEffect(() => {
    const group = zonesLayerRef.current;
    if (!group) return;
    group.clearLayers();
    for (const z of zonesConfig.zones) {
      if (!z.active) continue;
      const opts: L.PathOptions = {
        color: '#FF5900',
        weight: 1.5,
        opacity: 0.38,
        fillColor: '#FF5900',
        fillOpacity: 0.04,
        interactive: false,
      };
      if (z.type === 'polygon' && z.polygon) {
        L.polygon(z.polygon, opts).addTo(group);
      } else {
        L.circle(z.center, { ...opts, radius: z.radiusMeters }).addTo(group);
      }
    }
  }, [zonesConfig]);

  // Render Courier Markers + Auto-fit first time
  useEffect(() => {
    const group = couriersLayerRef.current;
    const instance = mapRef.current;
    if (!group || !instance) return;
    group.clearLayers();

    const mappedCoords: L.LatLngExpression[] = [];

    for (const c of mergedCouriers) {
      if (!validPoint(c.latitude, c.longitude) || c.longitude == null) continue;
      const lat = c.latitude;
      const lng = c.longitude;
      const pos: L.LatLngExpression = [lat, lng];
      mappedCoords.push(pos);
      const status = statusOf(c);
      const marker = L.marker(pos, {
        zIndexOffset: c.id === selectedCourierId ? 500 : 400 - STATUS_ORDER.indexOf(status) * 50,
        icon: makeCourierMarkerIcon(status, c.vehicleType, c.id === selectedCourierId),
      });

      const tooltipEl = document.createElement('div');
      tooltipEl.className = 'text-right font-bold text-xs';
      const detail = statusDetail(c, status);
      tooltipEl.textContent = `${cleanCourierName(c.name, c.phone)} · ${STATUS_META[status].label}${detail ? ` · ${detail}` : ''}`;
      marker.bindTooltip(tooltipEl, { direction: 'top', offset: [0, -14] });
      marker.on('click', () => {
        setSelectedCourierId(c.id);
        instance.flyTo([lat, lng], Math.max(15, instance.getZoom()), {
          animate: true,
          duration: 0.65,
        });
      });
      marker.addTo(group);
    }

    if (!initialFitDoneRef.current && mappedCoords.length > 0) {
      initialFitDoneRef.current = true;
      if (mappedCoords.length === 1) {
        instance.setView(mappedCoords[0], 15, { animate: true });
      } else {
        instance.fitBounds(L.latLngBounds(mappedCoords), { padding: [48, 48], maxZoom: 15 });
      }
    }
  }, [mergedCouriers, statusOf, selectedCourierId]);

  // Render Selected Active Trip Route & Destination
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
        color: '#16A34A',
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
    const pts: L.LatLngExpression[] = mergedCouriers
      .filter((c) => validPoint(c.latitude, c.longitude))
      .map((c) => [c.latitude!, c.longitude!]);
    if (pts.length >= 2) {
      instance.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 15, animate: true });
    } else if (pts.length === 1) {
      instance.flyTo(pts[0], 15, { animate: true, duration: 0.65 });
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
      mapRef.current.flyTo([courier.latitude, courier.longitude], 16, {
        animate: true,
        duration: 0.65,
      });
    }
  };

  return (
    <section
      aria-label="خريطة المناديب والرحلات الحية"
      className="space-y-4 text-[#0F172A]"
      dir="rtl"
    >
      {/* Top Header & KPI Strip */}
      <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#fff0e7] text-[#FF5900] border border-orange-200">
              <Compass size={22} />
            </span>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-[#0F172A] m-0">
                خريطة المناديب والأسطول الحية
              </h1>
              <p className="text-xs text-[#64748B] m-0 mt-0.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  <Radio
                    size={12}
                    className={connected ? 'text-[#08766b]' : 'text-amber-600'}
                  />
                  <span>{connected ? 'اتصال الإدارة نشط' : 'جارٍ مزامنة الاتصال'}</span>
                </span>
                {lastUpdatedAt && (
                  <span className="text-slate-400">
                    · آخر تحديث: {formatRelativeTime(lastUpdatedAt)}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFitAll}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
            >
              <Navigation size={14} className="text-[#FF5900]" />
              <span>إظهار الكل</span>
            </button>
            <button
              type="button"
              onClick={() => void fetchLiveFleet(true)}
              disabled={refreshing}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] px-3.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              <span>تحديث المواقع</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {(
            [
              ['all', 'إجمالي المناديب', counts.total, '#0F172A'],
              ...STATUS_ORDER.map((key) => [key, STATUS_META[key].label, counts.byStatus[key], STATUS_META[key].color] as const),
            ] as const
          )
            .filter(([key]) => key !== 'offline')
            .map(([key, label, count, color]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key as FleetFilter)}
                aria-pressed={filter === key}
                className={`rounded-xl border p-3 text-right cursor-pointer transition-colors ${
                  filter === key ? 'border-[#0F172A] bg-white ring-2 ring-slate-200' : 'border-slate-200 bg-[#F8FAFC] hover:bg-white'
                }`}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#64748B]">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                  {label}
                </span>
                <strong className="block text-xl font-black tabular-nums mt-0.5" style={{ color }}>
                  {count}
                </strong>
              </button>
            ))}
        </div>

        {loadError && (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800"
          >
            {loadError}
          </p>
        )}
      </header>

      {/* Main Split Workspace: Roster Sidebar + Live Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Roster Sidebar */}
        <aside className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-col gap-3">
          <div className="relative">
            <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم، الهاتف، المتجر، أو الطلب…"
              className="w-full h-10 pr-9 pl-3 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-[#0F172A] focus:border-[#FF5900] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['all', ...STATUS_ORDER] as FleetFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer ${
                  filter === key
                    ? 'border-[#FF5900] bg-[#fff0e7] text-[#b83f00]'
                    : 'border-slate-200 bg-white text-[#64748B] hover:bg-slate-50'
                }`}
              >
                {key !== 'all' && (
                  <span className="h-2 w-2 rounded-full" style={{ background: STATUS_META[key].color }} />
                )}
                {key === 'all' ? 'الكل' : STATUS_META[key].label}{' '}
                <span className="tabular-nums">({key === 'all' ? counts.total : counts.byStatus[key]})</span>
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-2 max-h-[480px] lg:max-h-[540px] overflow-y-auto pr-0.5">
            {loading && mergedCouriers.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-[#64748B]">
                جارٍ تحميل بيانات المناديب ومواقعهم…
              </p>
            ) : filteredCouriers.length === 0 ? (
              <p className="py-10 text-center text-xs font-bold text-[#64748B]">
                لا يوجد مناديب مطابقون للتصفية الحالية.
              </p>
            ) : (
              filteredCouriers.map((c) => {
                const cName = cleanCourierName(c.name, c.phone);
                const ord = activeOrderByCourier.get(c.id);
                const dedicatedStore = c.storeId ? storeNameById.get(c.storeId) : undefined;
                const status = statusOf(c);
                const detail = statusDetail(c, status);
                const isSelected = selectedCourierId === c.id;

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectCourier(c)}
                    className={`w-full rounded-xl border p-3 text-right transition-colors cursor-pointer space-y-2 ${
                      isSelected
                        ? 'border-[#FF5900] bg-[#fff0e7]/50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {c.avatarUrl ? (
                        <img
                          src={c.avatarUrl}
                          alt={cName}
                          className="h-10 w-10 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 border border-slate-200 text-xs font-black text-[#0F172A]">
                          {cName.charAt(0)}
                        </span>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <strong className="truncate text-xs font-black text-[#0F172A]">
                            {cName}
                          </strong>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold border ${STATUS_META[status].chip}`}
                          >
                            {STATUS_META[status].label}
                          </span>
                        </div>
                        {detail && (
                          <p className="m-0 mt-0.5 text-[11px] font-bold" style={{ color: STATUS_META[status].color }}>
                            {detail}
                          </p>
                        )}

                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                          {c.phone && (
                            <span className="inline-flex items-center gap-1 tabular-nums" dir="ltr">
                              <Phone size={11} />
                              {c.phone}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            {c.vehicleType === 'car' ? <Car size={11} /> : <Bike size={11} />}
                            <span>{c.vehiclePlate || (c.vehicleType === 'car' ? 'سيارة' : c.vehicleType === 'bicycle' ? 'دراجة' : 'موتوسيكل')}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100 text-[10px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-bold border ${
                          dedicatedStore
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-emerald-50 text-[#08766b] border-emerald-200'
                        }`}
                      >
                        {dedicatedStore ? <Building2 size={10} /> : <Bike size={10} />}
                        <span>{dedicatedStore ? `مخصص: ${dedicatedStore}` : 'أسطول سنجوب الحر'}</span>
                      </span>

                      <span className="text-[#64748B] font-medium">
                        {ord
                          ? `طلب #${ord.orderNumber}`
                          : c.locationUpdatedAt
                            ? `الموقع: ${formatRelativeTime(c.locationUpdatedAt)}`
                            : 'لا يوجد موقع'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Map Canvas */}
        <div className="lg:col-span-8 flex flex-col gap-3">
          <div className="relative h-[500px] lg:h-[620px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            <div
              ref={mapContainerRef}
              className="h-full w-full isolate"
              aria-label="خريطة انتشار المناديب ومواقعهم الحية"
            />

            {/* Map key */}
            <div className="pointer-events-none absolute top-3 right-3 left-3 z-[500] flex flex-wrap gap-1.5">
              {STATUS_ORDER.map((key) => (
                <span
                  key={key}
                  className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0F172A] shadow-xs"
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_META[key].color }} />
                  {STATUS_META[key].label} ({counts.byStatus[key]})
                </span>
              ))}
              <button
                type="button"
                onClick={() => setShowStores((v) => !v)}
                aria-pressed={showStores}
                className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold shadow-xs cursor-pointer ${
                  showStores ? 'border-[#0F172A] bg-[#0F172A] text-white' : 'border-slate-200 bg-white/95 text-[#0F172A]'
                }`}
              >
                <Building2 size={12} />
                المتاجر
              </button>
            </div>

            {/* Selected Courier Status Overlay */}
            {selectedCourier && !validPoint(selectedCourier.latitude, selectedCourier.longitude) && (
              <div className="absolute bottom-3 right-3 left-3 sm:left-auto z-[500] rounded-xl border border-amber-200 bg-amber-50/95 px-3.5 py-2.5 text-xs font-bold text-amber-900 shadow-sm">
                لا يوجد موقع معروف للمندوب <strong>{cleanCourierName(selectedCourier.name, selectedCourier.phone)}</strong>. يظهر موقعه أول ما يفعّل استقبال الطلبات.
              </div>
            )}

            {!selectedCourier && counts.mapped === 0 && !loading && (
              <div className="pointer-events-none absolute bottom-3 right-3 z-[500] rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-bold text-[#64748B] shadow-xs">
                تظهر مواقع المناديب على الخريطة أول ما يفعّلون استقبال الطلبات أو يبدأون توصيلة.
              </div>
            )}
          </div>

          {/* Selected Active Trip Telemetry Strip */}
          {selectedCourier && (
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#fff0e7] text-[#FF5900]">
                  <Bike size={18} />
                </span>
                <div>
                  <strong className="block text-sm font-black text-[#0F172A]">
                    {cleanCourierName(selectedCourier.name, selectedCourier.phone)}
                  </strong>
                  <span className="text-[11px] text-[#64748B]">
                    {selectedActiveOrder
                      ? `طلب #${selectedActiveOrder.orderNumber} · ${selectedActiveOrder.deliveryAddress || 'وجهة العميل'}`
                      : [
                          STATUS_META[statusOf(selectedCourier)].label,
                          statusDetail(selectedCourier, statusOf(selectedCourier)),
                          selectedCourier.accuracyMeters ? `دقة الموقع ${selectedCourier.accuracyMeters} م` : '',
                          selectedCourier.appVersion ? `إصدار التطبيق ${selectedCourier.appVersion}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                  </span>
                </div>
              </div>

              {selectedActiveOrder && remaining && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-bold text-[#08766b]">
                  <Route size={14} />
                  <span>
                    {activeRoute?.isFallback ? 'مسافة تقديرية' : 'المسار المتبقي'}:{' '}
                    {Math.ceil(remaining.durationSeconds / 60)} دقيقة
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
