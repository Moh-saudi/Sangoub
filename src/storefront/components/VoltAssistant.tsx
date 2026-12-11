import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { BRAND } from '../../brand';
import {
  ArrowRight,
  Bike,
  CheckCircle2,
  Clock,
  Crosshair,
  ListChecks,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { findMatchingServiceZone, type ServiceZonesConfig } from '../../utils/serviceZones';
import { searchOsm } from '../../services/osmClient';
import { placeAddress, type OsmPlace } from '../../services/deliveryAddress';
import { OSM_CONFIG } from '../../services/osmRouting';
import { subscribeCourierLocation } from '../../services/subscribeCourierLocation';
import {
  useVoltNearbyCouriers,
  useVoltNearbySummary,
  useVoltRoute,
  voltApi,
  voltMoney,
  voltStages,
  type VoltNearbyCourier,
  type VoltRequest,
  type VoltRouteMetrics,
} from '../../lib/voltDelivery';
import { openGeideaPayment } from '../../shop/geideaCheckout';
import { getAccurateCurrentPosition } from '../../lib/browserGeolocation';
import { VoltShoppingList } from './VoltShoppingList';
import type { VoltCourierDraft, VoltDraft, VoltDraftPoint } from '../voltDraft';

export type VoltScreen = 'menu' | 'shopping' | 'courier';
type TripSide = 'pickup' | 'destination';
type AddressResult = { id: string; point: VoltDraftPoint };
type GeoPoint = { latitude: number; longitude: number; accuracy?: number };

const primaryBtn =
  'min-h-11 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] px-4 text-sm font-bold text-white transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2';
const secondaryBtn =
  'min-h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 text-sm font-bold text-[#0F172A] transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5';

function makePinIcon(label: string, color: string, ring: string) {
  return L.divIcon({
    className: 'volt-pin-wrapper',
    html: `<div class="volt-pin" style="--pin-color:${color};--pin-ring:${ring}"><span>${label}</span><i></i></div>`,
    iconSize: [74, 42],
    iconAnchor: [37, 40],
  });
}

function makeCourierIcon(vehicleType: VoltNearbyCourier['vehicleType'], isAssigned = false) {
  const carSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>`;
  const bikeSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>`;
  return L.divIcon({
    className: 'volt-courier-pin-wrapper',
    html: `<div class="volt-courier-pin ${isAssigned ? 'is-assigned' : ''}">${vehicleType === 'car' ? carSvg : bikeSvg}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

function TripMap({
  pickup,
  destination,
  side,
  config,
  customerLocation,
  locateRequest,
  nearbyCouriers,
  assignedCourierPoint,
  routeMetrics,
  editable,
  locatingGps,
  onLocateCustomer,
  onPickForSide,
}: {
  pickup?: VoltDraftPoint;
  destination?: VoltDraftPoint;
  side: TripSide;
  config: ServiceZonesConfig | null;
  customerLocation: GeoPoint | null;
  locateRequest: { nonce: number; latitude: number; longitude: number; zoom: number } | null;
  nearbyCouriers: VoltNearbyCourier[];
  assignedCourierPoint: GeoPoint | null;
  routeMetrics: VoltRouteMetrics | null;
  editable: boolean;
  locatingGps: boolean;
  onLocateCustomer: () => void;
  onPickForSide: (targetSide: TripSide, lat: number, lng: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const coverageLayer = useRef<L.LayerGroup | null>(null);
  const routeLayer = useRef<L.LayerGroup | null>(null);
  const couriersLayer = useRef<L.LayerGroup | null>(null);
  const customerLayer = useRef<L.LayerGroup | null>(null);
  const pinsLayer = useRef<L.LayerGroup | null>(null);
  const lastViewportKeyRef = useRef('');

  const pickCallback = useRef(onPickForSide);
  pickCallback.current = onPickForSide;
  const activeSideRef = useRef(side);
  activeSideRef.current = side;
  const editableRef = useRef(editable);
  editableRef.current = editable;

  const initialCenter = useRef<[number, number]>(
    pickup
      ? [pickup.latitude, pickup.longitude]
      : customerLocation
        ? [customerLocation.latitude, customerLocation.longitude]
        : config?.zones.find((zone) => zone.active)?.center ?? [30.0175, 31.7375]
  );

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, {
      scrollWheelZoom: false,
      zoomControl: false,
    }).setView(initialCenter.current, 14);

    L.control.zoom({ position: 'bottomleft' }).addTo(instance);
    map.current = instance;

    L.tileLayer(OSM_CONFIG.tileUrl, {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(instance);

    coverageLayer.current = L.layerGroup().addTo(instance);
    routeLayer.current = L.layerGroup().addTo(instance);
    couriersLayer.current = L.layerGroup().addTo(instance);
    customerLayer.current = L.layerGroup().addTo(instance);
    pinsLayer.current = L.layerGroup().addTo(instance);

    instance.on('click', (event) => {
      if (!editableRef.current) return;
      pickCallback.current(activeSideRef.current, event.latlng.lat, event.latlng.lng);
    });

    const resize = new ResizeObserver(() => instance.invalidateSize({ pan: false }));
    resize.observe(container.current);

    return () => {
      resize.disconnect();
      instance.remove();
      map.current = null;
    };
  }, []);

  // Coverage zones overlay
  useEffect(() => {
    const group = coverageLayer.current;
    if (!group) return;
    group.clearLayers();
    for (const zone of config?.zones ?? []) {
      if (!zone.active) continue;
      const options: L.PathOptions = {
        color: '#FF5900',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#FF5900',
        fillOpacity: 0.05,
        interactive: false,
      };
      if (zone.type === 'polygon' && zone.polygon) {
        L.polygon(zone.polygon, options).addTo(group);
      } else {
        L.circle(zone.center, { ...options, radius: zone.radiusMeters }).addTo(group);
      }
    }
  }, [config]);

  // Customer GPS dot
  useEffect(() => {
    const group = customerLayer.current;
    if (!group) return;
    group.clearLayers();
    if (!customerLocation) return;

    const accuracy = Math.min(1200, Math.max(20, customerLocation.accuracy || 45));
    L.circle([customerLocation.latitude, customerLocation.longitude], {
      radius: accuracy,
      color: '#2563EB',
      weight: 1,
      opacity: 0.25,
      fillColor: '#2563EB',
      fillOpacity: 0.1,
      interactive: false,
    }).addTo(group);

    L.marker([customerLocation.latitude, customerLocation.longitude], {
      interactive: false,
      zIndexOffset: 250,
      icon: L.divIcon({
        className: 'volt-gps-dot-wrapper',
        html: '<div class="volt-gps-dot" title="موقعك الحالي"><span></span></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
    }).addTo(group);
  }, [customerLocation?.latitude, customerLocation?.longitude, customerLocation?.accuracy]);

  // Nearby available couriers & assigned active courier
  useEffect(() => {
    const group = couriersLayer.current;
    if (!group) return;
    group.clearLayers();

    if (assignedCourierPoint) {
      L.marker([assignedCourierPoint.latitude, assignedCourierPoint.longitude], {
        zIndexOffset: 450,
        icon: makeCourierIcon('motorcycle', true),
      })
        .bindTooltip('مندوب سنجوب في الطريق', { direction: 'top', offset: [0, -14] })
        .addTo(group);
      return;
    }

    for (const c of nearbyCouriers) {
      const marker = L.marker([c.latitude, c.longitude], {
        zIndexOffset: 200,
        icon: makeCourierIcon(c.vehicleType, false),
      });
      marker.bindTooltip(`مندوب متاح · ${c.etaMinutes} د`, {
        direction: 'top',
        offset: [0, -14],
      });
      marker.addTo(group);
    }
  }, [nearbyCouriers, assignedCourierPoint?.latitude, assignedCourierPoint?.longitude]);

  // Route polyline
  useEffect(() => {
    const group = routeLayer.current;
    if (!group) return;
    group.clearLayers();
    if (!routeMetrics?.polyline || routeMetrics.polyline.length < 2) return;

    L.polyline(routeMetrics.polyline, {
      color: '#065F46',
      weight: 6,
      opacity: 0.22,
      lineJoin: 'round',
      interactive: false,
    }).addTo(group);

    L.polyline(routeMetrics.polyline, {
      color: '#16A34A',
      weight: 4.5,
      opacity: 0.95,
      lineJoin: 'round',
      dashArray: routeMetrics.isFallback ? '7 7' : undefined,
      interactive: false,
    }).addTo(group);
  }, [routeMetrics]);

  // Pickup & Destination markers + smart viewport fit
  useEffect(() => {
    const group = pinsLayer.current;
    if (!group) return;
    group.clearLayers();

    const boundsPoints: L.LatLngExpression[] = [];

    if (pickup && Number.isFinite(pickup.latitude) && Number.isFinite(pickup.longitude)) {
      boundsPoints.push([pickup.latitude, pickup.longitude]);
      const pickupMarker = L.marker([pickup.latitude, pickup.longitude], {
        draggable: editable,
        zIndexOffset: 360,
        icon: makePinIcon('استلام', '#FF5900', 'rgba(255, 89, 0, 0.28)'),
      }).addTo(group);
      if (editable) {
        pickupMarker.on('dragend', () => {
          const pos = pickupMarker.getLatLng();
          pickCallback.current('pickup', pos.lat, pos.lng);
        });
      }
    }

    if (destination && Number.isFinite(destination.latitude) && Number.isFinite(destination.longitude)) {
      boundsPoints.push([destination.latitude, destination.longitude]);
      const destMarker = L.marker([destination.latitude, destination.longitude], {
        draggable: editable,
        zIndexOffset: 360,
        icon: makePinIcon('تسليم', '#0F172A', 'rgba(15, 23, 42, 0.22)'),
      }).addTo(group);
      if (editable) {
        destMarker.on('dragend', () => {
          const pos = destMarker.getLatLng();
          pickCallback.current('destination', pos.lat, pos.lng);
        });
      }
    }

    if (assignedCourierPoint) {
      boundsPoints.push([assignedCourierPoint.latitude, assignedCourierPoint.longitude]);
    }

    const instance = map.current;
    if (!instance) return;

    const viewportKey = [
      pickup?.latitude ?? '',
      pickup?.longitude ?? '',
      destination?.latitude ?? '',
      destination?.longitude ?? '',
      assignedCourierPoint?.latitude ?? '',
      assignedCourierPoint?.longitude ?? '',
    ].join('|');

    if (viewportKey !== lastViewportKeyRef.current) {
      lastViewportKeyRef.current = viewportKey;
      if (boundsPoints.length >= 2) {
        const bounds = L.latLngBounds(boundsPoints);
        instance.fitBounds(bounds, { padding: [46, 46], maxZoom: 16, animate: true });
      } else {
        const target =
          (side === 'pickup' ? pickup : destination) ??
          pickup ??
          destination;
        if (target) {
          instance.setView([target.latitude, target.longitude], Math.max(15, instance.getZoom()), {
            animate: true,
          });
        }
      }
    }
  }, [
    pickup?.latitude,
    pickup?.longitude,
    destination?.latitude,
    destination?.longitude,
    assignedCourierPoint?.latitude,
    assignedCourierPoint?.longitude,
    side,
    editable,
  ]);

  useEffect(() => {
    const instance = map.current;
    if (!locateRequest || !instance) return;
    const { latitude, longitude, zoom } = locateRequest;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    // Leaflet's animated flyTo computes NaN while the panel is still opening
    // and the map has no size yet; jump without animation in that case.
    instance.invalidateSize({ pan: false });
    const size = instance.getSize();
    if (size.x > 0 && size.y > 0) {
      instance.flyTo([latitude, longitude], zoom, { animate: true, duration: 0.75 });
    } else {
      instance.setView([latitude, longitude], zoom, { animate: false });
    }
  }, [locateRequest?.nonce]);

  return (
    <div className="relative h-[40dvh] min-h-[250px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 lg:h-full lg:min-h-[470px]">
      <div
        ref={container}
        className="isolate h-full w-full"
        aria-label="خريطة نقاط الاستلام والتسليم ومواقع المناديب"
      />
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onLocateCustomer();
        }}
        disabled={locatingGps}
        className="absolute right-3 bottom-3 z-[800] flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 text-xs font-bold text-[#0F172A] shadow-md backdrop-blur-xs hover:bg-white cursor-pointer disabled:opacity-60"
        title="تحديد موقعي الحالي على الخريطة"
      >
        {locatingGps ? (
          <RefreshCw size={14} className="animate-spin text-[#FF5900]" />
        ) : (
          <Crosshair size={14} className="text-[#2563EB]" />
        )}
        <span>{locatingGps ? 'جارٍ التحديد…' : 'موقعي الحالي'}</span>
      </button>
    </div>
  );
}

const ACTIVE_STEP_ORDER = ['requested', 'quoted', 'cart', 'with_courier', 'delivered'] as const;

function getProgressIndex(state: string): number {
  if (state === 'requested') return 0;
  if (state === 'quoted') return 1;
  if (state === 'cart' || state === 'awaiting_payment') return 2;
  if (state === 'ready' || state === 'with_courier') return 3;
  if (state === 'delivered') return 4;
  return -1;
}

export function VoltAssistant({
  screen,
  onNavigate,
  onClose,
  authOpen,
  onSignIn,
  onCart,
  request,
  refresh,
  loadError,
  draft,
  updateDraft,
}: {
  screen: VoltScreen | null;
  onNavigate: (screen: VoltScreen) => void;
  onClose: () => void;
  authOpen: boolean;
  onSignIn: () => void;
  onCart: () => void;
  request?: VoltRequest;
  refresh: () => Promise<void>;
  loadError: string;
  draft: VoltDraft;
  updateDraft: (update: (draft: VoltDraft) => VoltDraft) => void;
}) {
  const { user, serviceArea, serviceZonesConfig, serviceCoverageError, refreshDeliveryCoverage } = useStore();
  const { pickup, destination, description, requestId, dismissedRequestId } = draft.courier;
  const [side, setSide] = useState<TripSide>('pickup');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AddressResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [customerLocation, setCustomerLocation] = useState<GeoPoint | null>(null);
  const [gpsNotice, setGpsNotice] = useState('');
  const [locateRequest, setLocateRequest] = useState<{
    nonce: number;
    latitude: number;
    longitude: number;
    zoom: number;
  } | null>(null);
  const gpsAbortRef = useRef<AbortController | null>(null);
  const [assignedCourierPoint, setAssignedCourierPoint] = useState<GeoPoint | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  const signedIn = Boolean(user && !user.isGuest);
  // Volt customer actions are for customer accounts; the server refuses
  // admin, merchant and courier accounts, so they only get an explanation.
  const staffAccount = signedIn && user?.role !== 'employee';
  const active = signedIn && request && request.id !== dismissedRequestId ? request : undefined;

  const activePickup = active ? active.pickup : pickup;
  const activeDestination = active ? active.destination : destination;

  const { metrics: routeMetrics, loading: routeLoading } = useVoltRoute(activePickup, activeDestination);

  const radarCenter = useMemo(() => {
    if (pickup?.latitude != null && pickup?.longitude != null) {
      return { latitude: pickup.latitude, longitude: pickup.longitude };
    }
    if (customerLocation) {
      return { latitude: customerLocation.latitude, longitude: customerLocation.longitude };
    }
    const firstActiveZone = serviceZonesConfig?.zones.find((z) => z.active);
    if (firstActiveZone?.center) {
      return { latitude: firstActiveZone.center[0], longitude: firstActiveZone.center[1] };
    }
    return { latitude: 30.0175, longitude: 31.7375 };
  }, [pickup?.latitude, pickup?.longitude, customerLocation?.latitude, customerLocation?.longitude, serviceZonesConfig]);

  const { couriers: nearbyCouriers, dispatchEnabled } = useVoltNearbyCouriers(
    radarCenter,
    screen === 'courier' && signedIn && !staffAccount && !active
  );
  const guestSummary = useVoltNearbySummary(radarCenter, screen === 'courier' && !signedIn);
  const guestCouriersLabel = !guestSummary
    ? 'سجّل الدخول'
    : !guestSummary.dispatchEnabled
      ? 'متوقف'
      : guestSummary.count > 0
        ? `${guestSummary.count} (${guestSummary.nearestEtaMinutes} د)`
        : 'لا يوجد قريب';

  // Subscribe to assigned courier live GPS when in transit
  useEffect(() => {
    const cid = active?.courierId;
    if (!cid || !['ready', 'with_courier'].includes(active?.state || '')) {
      setAssignedCourierPoint(null);
      return;
    }
    const stop = subscribeCourierLocation(
      cid,
      (val) => {
        if (val?.coordinates && Number.isFinite(val.coordinates.latitude) && Number.isFinite(val.coordinates.longitude)) {
          setAssignedCourierPoint({
            latitude: val.coordinates.latitude,
            longitude: val.coordinates.longitude,
          });
        }
      },
      () => {}
    );
    return () => {
      stop();
      setAssignedCourierPoint(null);
    };
  }, [active?.courierId, active?.state]);

  const pointsInCoverage = [pickup, destination].every(
    (point) =>
      point &&
      serviceZonesConfig &&
      findMatchingServiceZone(point.latitude, point.longitude, serviceZonesConfig).matchedZone
  );

  useEffect(() => {
    if (screen && !authOpen) heading.current?.focus();
  }, [screen, authOpen]);

  const detectCustomerLocation = async (targetSide?: TripSide) => {
    gpsAbortRef.current?.abort();
    const controller = new AbortController();
    gpsAbortRef.current = controller;
    setLocatingGps(true);
    setError('');
    setGpsNotice('');
    try {
      const fix = await getAccurateCurrentPosition({ signal: controller.signal });
      if (controller.signal.aborted) return;
      setCustomerLocation({
        latitude: fix.latitude,
        longitude: fix.longitude,
        accuracy: fix.accuracy,
      });
      setLocateRequest((prev) => ({
        nonce: (prev?.nonce ?? 0) + 1,
        latitude: fix.latitude,
        longitude: fix.longitude,
        zoom: fix.isVeryApproximate ? 14 : 16,
      }));

      if (!active && targetSide) {
        if (fix.isVeryApproximate) {
          setGpsNotice(
            `المتصفح يحدد موقعًا تقريبيًا فقط (${fix.accuracyLabel}) لعدم توفر GPS دقيق على هذا الجهاز — اضغط على موقعك الصحيح على الخريطة أو اسحب الدبوس أو ابحث باسم المكان.`
          );
        } else if (!covered(fix.latitude, fix.longitude)) {
          setError(
            serviceZonesConfig
              ? `موقعك الحالي (${fix.accuracyLabel}) خارج نطاق تغطية سنجوب حاليًا؛ اختر نقطة داخل المنطقة المحددة أو اسحب الدبوس.`
              : 'جارٍ تحميل مناطق التغطية؛ حاول مجددًا بعد لحظة.'
          );
        } else {
          await pickOnMap(targetSide, fix.latitude, fix.longitude, { preserveGpsNotice: true });
          if (!controller.signal.aborted && fix.isApproximate) {
            setGpsNotice(
              `تم تحديد موقعك بدقة تقريبية (${fix.accuracyLabel}) — يمكنك سحب الدبوس لتعديل النقطة بدقة.`
            );
          }
        }
      }
    } catch (err) {
      if (!controller.signal.aborted && (err as { name?: string })?.name !== 'AbortError') {
        setError((err as Error).message || 'تعذر الوصول إلى موقعك الحالي.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLocatingGps(false);
      }
    }
  };

  useEffect(() => {
    if (screen !== 'courier') return;
    setSide(pickup?.address ? 'destination' : 'pickup');
    setQuery('');
    setResults([]);
    setError('');
    setGpsNotice('');
    void refreshDeliveryCoverage();

    // Auto-capture customer GPS silently on opening courier screen
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (pos.coords.accuracy <= 1500) {
            setCustomerLocation({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
            });
          }
        },
        () => {},
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
      );
    }

    return () => {
      lookup.current?.abort();
      gpsAbortRef.current?.abort();
      setLocating(false);
      setLocatingGps(false);
    };
  }, [screen]);

  const menuDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!screen || authOpen) return;
    const dialog = menuDialog.current;
    dialog?.showModal();
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = oldOverflow;
    };
  }, [screen, authOpen]);

  function editCourier(update: Partial<VoltCourierDraft>) {
    updateDraft((current) => ({
      ...current,
      last: 'courier',
      courier: { ...current.courier, requestId: undefined, ...update },
    }));
  }

  function covered(latitude: number, longitude: number) {
    return (
      serviceZonesConfig &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      findMatchingServiceZone(latitude, longitude, serviceZonesConfig).matchedZone
    );
  }

  function changeSide(next: TripSide) {
    lookup.current?.abort();
    setLocating(false);
    setSide(next);
    setResults([]);
    setError('');
    setQuery('');
  }

  function selectPoint(point: VoltDraftPoint, target: TripSide = side) {
    if (!covered(point.latitude, point.longitude)) {
      setError('اختر نقطة داخل مناطق تغطية سنجوب.');
      return;
    }
    editCourier({ [target]: point });
    changeSide(target === 'pickup' && !destination ? 'destination' : target);
  }

  function selectSavedPickup() {
    if (serviceArea.latitude == null || serviceArea.longitude == null) return;
    setGpsNotice('');
    selectPoint(
      {
        address: serviceArea.name.slice(0, 300),
        latitude: serviceArea.latitude,
        longitude: serviceArea.longitude,
      },
      'pickup'
    );
  }

  async function pickOnMap(
    targetSide: TripSide,
    latitude: number,
    longitude: number,
    options?: { preserveGpsNotice?: boolean }
  ) {
    if (!options?.preserveGpsNotice) {
      setGpsNotice('');
    }
    if (!covered(latitude, longitude)) {
      setError(
        serviceZonesConfig
          ? 'النقطة خارج التغطية. اختَر نقطة داخل المنطقة المحددة على الخريطة.'
          : 'جارٍ تحميل مناطق التغطية.'
      );
      return;
    }
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    editCourier({ [targetSide]: { address: '', latitude, longitude } });
    setSide(targetSide);
    setLocating(true);
    setError('');
    setResults([]);
    try {
      const response = await searchOsm({ coordinates: { latitude, longitude } }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const place = (response.results as OsmPlace[] | undefined)?.[0];
      const address = place && placeAddress(place).slice(0, 300);
      if (!address) throw new Error();
      selectPoint({ address, latitude, longitude }, targetSide);
    } catch {
      if (!controller.signal.aborted) {
        setError('تم تحديد النقطة. اكتب اسم الشارع أو أقرب علامة مميزة.');
      }
    } finally {
      if (!controller.signal.aborted) setLocating(false);
    }
  }

  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (query.trim().length < 3 || !serviceZonesConfig) return;
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    setLocating(true);
    setError('');
    setResults([]);
    try {
      const value = await searchOsm({ query: query.trim() }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const hits = ((value.results ?? []) as OsmPlace[]).flatMap((place) => {
        const latitude = Number(place.lat);
        const longitude = Number(place.lon);
        const address = placeAddress(place).slice(0, 300);
        return address && covered(latitude, longitude)
          ? [{ id: String(place.place_id ?? latitude + ',' + longitude), point: { address, latitude, longitude } }]
          : [];
      });
      setResults(hits.slice(0, 6));
      if (!hits.length) {
        setError('مالقيناش عنوان مطابق داخل التغطية. ابحث عن الشارع أو اختَر النقطة مباشرة على الخريطة.');
      }
    } catch {
      if (!controller.signal.aborted) setError('تعذر البحث مؤقتًا. اختَر النقطة من الخريطة.');
    } finally {
      if (!controller.signal.aborted) setLocating(false);
    }
  }

  async function act(action: string, fields: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await voltApi(action, fields);
      await refresh();
      if (action === 'accept') onCart();
      if (action === 'cancel') editCourier({ pickup: undefined, destination: undefined, description: '' });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!screen) return null;

  if (screen === 'menu') {
    return (
      <dialog
        ref={menuDialog}
        className="volt-welcome"
        dir="rtl"
        aria-labelledby="volt-welcome-title"
        onCancel={(event) => {
          event.preventDefault();
          onClose();
        }}
      >
        <div className="volt-welcome-layout">
          <header className="flex items-center justify-between">
            <strong className="text-base font-black tracking-tight text-white">سنجوب فولت</strong>
            <button
              autoFocus
              type="button"
              aria-label="إغلاق فولت"
              onClick={onClose}
              className="volt-icon-button rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
            >
              <X size={20} />
            </button>
          </header>

          <main className="my-auto flex flex-col items-center text-center">
            <img src={BRAND.mascot.voltScooter} alt="" width="136" height="136" className="mb-3" />
            <h2 id="volt-welcome-title" className="text-2xl font-black text-white">
              سنجوب يساعدك إزاي؟
            </h2>
            <p className="mt-1.5 max-w-sm text-xs text-slate-300">
              أرسل قائمة مشتريات مجمّعة أو اطلب أقرب مندوب سنجوب توصيل فوري على الخريطة.
            </p>

            <div className="mt-6 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onNavigate('shopping')}
                className="flex flex-col items-start gap-2 rounded-2xl border border-white/15 bg-white/10 p-4 text-right text-white transition hover:border-[#FF5900] hover:bg-white/15 cursor-pointer"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff0e7] text-[#FF5900]">
                  <ListChecks size={20} />
                </span>
                <div>
                  <strong className="block text-sm font-black">طلب مجمّع</strong>
                  <span className="mt-0.5 block text-[11px] text-slate-300">
                    اكتب قائمتك أو صوّرها أو سجّلها صوتياً
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('courier')}
                className="flex flex-col items-start gap-2 rounded-2xl border border-[#FF5900]/60 bg-[#FF5900]/15 p-4 text-right text-white transition hover:bg-[#FF5900]/25 cursor-pointer"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF5900] text-white">
                  <Bike size={20} />
                </span>
                <div>
                  <strong className="block text-sm font-black">اطلب مندوب سنجوب</strong>
                  <span className="mt-0.5 block text-[11px] text-slate-200">
                    حدد الاستلام والتسليم وشاهد المناديب والمسافة
                  </span>
                </div>
              </button>
            </div>
          </main>

          <a
            href={BRAND.supportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 text-sm font-bold text-white transition hover:bg-white/20"
          >
            <MessageCircle size={18} className="text-[#25D366]" />
            <span>كلّم سنجوب على واتساب</span>
          </a>
        </div>
      </dialog>
    );
  }

  const progressIdx = active ? getProgressIndex(active.state) : -1;

  return (
    <dialog
      ref={menuDialog}
      aria-labelledby="volt-title"
      dir="rtl"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="volt-welcome volt-flow"
    >
      <div className={`volt-flow-content ${screen === 'courier' ? 'volt-flow-wide' : ''}`}>
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-800 bg-[#0F172A] px-4 py-3 text-white">
          <button
            type="button"
            className="volt-icon-button rounded-xl hover:bg-white/10"
            aria-label="رجوع إلى اختيارات فولت"
            onClick={() => onNavigate('menu')}
          >
            <ArrowRight size={20} aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <h2
              ref={heading}
              tabIndex={-1}
              id="volt-title"
              className="truncate text-base sm:text-lg font-black text-white focus:outline-none"
            >
              {screen === 'shopping' ? 'طلب مجمّع' : 'اطلب مندوب سنجوب'}
            </h2>
          </div>
          {screen === 'courier' && (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-slate-200">
              <Bike size={13} className="text-[#FF5900]" />
              {active
                ? voltStages[active.state] ?? active.state
                : !signedIn
                  ? guestSummary && guestSummary.count > 0
                    ? `${guestSummary.count} مندوب قريب`
                    : 'خريطة حية'
                  : nearbyCouriers.length > 0
                    ? `${nearbyCouriers.length} مندوب قريب`
                    : 'رادار المناديب'}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق فولت"
            className="volt-icon-button rounded-xl hover:bg-white/10"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {screen === 'shopping' ? (
          <VoltShoppingList
            draft={draft.shopping}
            onDraft={(update) =>
              updateDraft((current) => ({ ...current, last: 'shopping', shopping: update(current.shopping) }))
            }
            onCart={onCart}
          />
        ) : (
          <div className="bg-[#F8FAFC] p-3.5 sm:p-5 text-[#0F172A]">
            {(error || loadError) && (
              <p
                role="alert"
                className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-rose-800"
              >
                {error || loadError}
              </p>
            )}
            {gpsNotice && (
              <p
                role="status"
                className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-amber-900"
              >
                {gpsNotice}
              </p>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
              {/* Map Column */}
              <div className="flex flex-col gap-2.5 lg:col-span-7">
                <TripMap
                  pickup={activePickup as VoltDraftPoint | undefined}
                  destination={activeDestination as VoltDraftPoint | undefined}
                  side={side}
                  config={serviceZonesConfig}
                  customerLocation={customerLocation}
                  locateRequest={locateRequest}
                  nearbyCouriers={active ? [] : nearbyCouriers}
                  assignedCourierPoint={assignedCourierPoint}
                  routeMetrics={routeMetrics}
                  editable={!active}
                  locatingGps={locatingGps}
                  onLocateCustomer={() => void detectCustomerLocation(active ? undefined : side)}
                  onPickForSide={(targetSide, lat, lng) => void pickOnMap(targetSide, lat, lng)}
                />

                {/* Live Distance, Duration & Available Couriers Strip */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#fff0e7] text-[#FF5900]">
                      <Route size={15} />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold text-[#64748B]">المسافة</span>
                      <strong className="block truncate text-xs sm:text-sm font-black tabular-nums text-[#0F172A]">
                        {routeLoading ? '…' : routeMetrics ? routeMetrics.distanceLabel : '—'}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border-r border-slate-100 pr-2">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#0F172A]">
                      <Clock size={15} />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold text-[#64748B]">المدة المقدرة</span>
                      <strong className="block truncate text-xs sm:text-sm font-black tabular-nums text-[#0F172A]">
                        {routeLoading ? '…' : routeMetrics ? routeMetrics.durationLabel : '—'}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border-r border-slate-100 pr-2">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#08766b]">
                      <Bike size={15} />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold text-[#64748B]">
                        {active ? 'الحالة' : 'مناديب متاحون'}
                      </span>
                      <strong className="block truncate text-xs sm:text-sm font-black tabular-nums text-[#0F172A]">
                        {active
                          ? active.courierName || 'معيّن'
                          : !signedIn
                            ? guestCouriersLabel
                            : !dispatchEnabled
                              ? 'متوقف'
                              : nearbyCouriers.length > 0
                                ? `${nearbyCouriers.length} (${nearbyCouriers[0].etaMinutes} د)`
                                : 'لا يوجد قريب'}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Control / Status Column */}
              <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-5">
                {active ? (
                  <div className="flex h-full flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#fff0e7] text-[#FF5900]">
                            <Navigation size={17} />
                          </span>
                          <div>
                            <p role="status" aria-live="polite" className="text-sm font-black text-[#0F172A]">
                              {voltStages[active.state] ?? active.state}
                            </p>
                            {active.orderNumber && (
                              <span className="text-[11px] font-bold text-[#64748B]">
                                طلب #<bdi>{active.orderNumber}</bdi>
                              </span>
                            )}
                          </div>
                        </div>
                        {active.amount !== null && (
                          <strong className="rounded-xl bg-emerald-50 px-3 py-1.5 text-sm font-black tabular-nums text-[#08766b] border border-emerald-200">
                            {voltMoney(active.amount)}
                          </strong>
                        )}
                      </div>

                      {/* 5-Stage Progress Bar */}
                      {progressIdx >= 0 && (
                        <div className="grid grid-cols-5 gap-1 pt-1" aria-label="تقدم الطلب">
                          {ACTIVE_STEP_ORDER.map((stepKey, idx) => (
                            <div key={stepKey} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full transition-colors ${
                                  idx <= progressIdx ? 'bg-[#FF5900]' : 'bg-slate-200'
                                }`}
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      <dl className="space-y-2.5 rounded-xl border border-slate-100 bg-[#F8FAFC] p-3 text-xs">
                        <div className="flex items-start gap-2">
                          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-[#FF5900]" />
                          <div className="min-w-0">
                            <dt className="font-bold text-[#64748B]">نقطة الاستلام</dt>
                            <dd className="font-bold text-[#0F172A] break-words">{active.pickup.address}</dd>
                          </div>
                        </div>
                        <div className="flex items-start gap-2 border-t border-slate-200/70 pt-2">
                          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm bg-[#0F172A]" />
                          <div className="min-w-0">
                            <dt className="font-bold text-[#64748B]">نقطة التسليم</dt>
                            <dd className="font-bold text-[#0F172A] break-words">{active.destination.address}</dd>
                          </div>
                        </div>
                        <div className="flex items-start gap-2 border-t border-slate-200/70 pt-2">
                          <Package size={14} className="mt-0.5 shrink-0 text-[#64748B]" />
                          <div className="min-w-0">
                            <dt className="font-bold text-[#64748B]">محتوى الطرد</dt>
                            <dd className="text-[#0F172A] break-words">{active.description}</dd>
                          </div>
                        </div>
                        {active.courierName && (
                          <div className="flex items-center justify-between border-t border-slate-200/70 pt-2">
                            <dt className="font-bold text-[#64748B]">المندوب المسؤول</dt>
                            <dd className="font-black text-[#0F172A]">{active.courierName}</dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    <div className="flex flex-col gap-2 pt-2">
                      {active.state === 'quoted' && (
                        <button
                          type="button"
                          className={primaryBtn}
                          disabled={busy}
                          onClick={() => void act('accept', { requestId: active.id })}
                        >
                          <CheckCircle2 size={16} />
                          <span>وافق وأضف للسلة</span>
                        </button>
                      )}
                      {['cart', 'awaiting_payment'].includes(active.state) && (
                        <button type="button" className={primaryBtn} onClick={onCart}>
                          <span>راجع السلة وأتمم الدفع</span>
                        </button>
                      )}
                      {['declined', 'expired'].includes(active.state) && (
                        <button
                          type="button"
                          className={primaryBtn}
                          disabled={busy}
                          onClick={() => void act('retry', { requestId: active.id })}
                        >
                          <span>اطلب عرضًا من مندوب آخر</span>
                        </button>
                      )}
                      {['requested', 'quoted', 'cart', 'awaiting_payment'].includes(active.state) && (
                        <button
                          type="button"
                          className={secondaryBtn}
                          disabled={busy}
                          onClick={() => void act('cancel', { requestId: active.id })}
                        >
                          <span>إلغاء الطلب</span>
                        </button>
                      )}
                      {['declined', 'expired', 'delivered', 'cancelled'].includes(active.state) && (
                        <button
                          type="button"
                          className={secondaryBtn}
                          disabled={busy}
                          onClick={() => {
                            editCourier({
                              pickup: undefined,
                              destination: undefined,
                              description: '',
                              dismissedRequestId: active.id,
                            });
                            setError('');
                          }}
                        >
                          <span>ابدأ رحلة جديدة</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {serviceCoverageError && (
                      <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
                        {serviceCoverageError}{' '}
                        <button type="button" className="underline cursor-pointer" onClick={() => void refreshDeliveryCoverage()}>
                          إعادة المحاولة
                        </button>
                      </p>
                    )}

                    {/* Trip Side Switcher */}
                    <div className="volt-trip-points grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        className={secondaryBtn}
                        aria-pressed={side === 'pickup'}
                        onClick={() => changeSide('pickup')}
                      >
                        <span className="h-2.5 w-2.5 rounded-full bg-[#FF5900]" />
                        <span>نقطة الاستلام</span>
                      </button>
                      <button
                        type="button"
                        className={secondaryBtn}
                        aria-pressed={side === 'destination'}
                        onClick={() => changeSide('destination')}
                      >
                        <span className="h-2.5 w-2.5 rounded-sm bg-[#0F172A]" />
                        <span>نقطة التسليم</span>
                      </button>
                    </div>

                    {/* Quick Location Helpers */}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={locatingGps}
                        onClick={() => void detectCustomerLocation('pickup')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-800 hover:bg-blue-100 cursor-pointer disabled:opacity-60"
                      >
                        {locatingGps ? <RefreshCw size={13} className="animate-spin" /> : <Crosshair size={13} />}
                        <span>{locatingGps ? 'جارٍ تحديد موقعك…' : 'استلم من موقعي (GPS)'}</span>
                      </button>
                      {serviceArea.latitude != null && serviceArea.longitude != null && serviceArea.id !== 'default_map' && (
                        <button
                          type="button"
                          onClick={selectSavedPickup}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <MapPin size={13} className="text-[#FF5900]" />
                          <span>استلم من عنواني</span>
                        </button>
                      )}
                    </div>

                    {/* Search Address Form */}
                    <form className="flex gap-2" onSubmit={search}>
                      <input
                        className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-xs sm:text-sm focus:border-[#FF5900] focus:bg-white focus:outline-none"
                        aria-label={side === 'pickup' ? 'ابحث عن عنوان الاستلام' : 'ابحث عن عنوان التسليم'}
                        placeholder={side === 'pickup' ? 'ابحث عن عنوان الاستلام…' : 'التسليم فين؟'}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        maxLength={120}
                      />
                      <button
                        type="submit"
                        className={secondaryBtn}
                        aria-label="بحث عن العنوان"
                        disabled={busy || locating || !serviceZonesConfig || query.trim().length < 3}
                      >
                        <Search size={17} />
                      </button>
                    </form>

                    {results.length > 0 && (
                      <ul className="max-h-36 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white text-xs">
                        {results.map((hit) => (
                          <li key={hit.id}>
                            <button
                              className="block min-h-10 w-full px-3 py-2 text-right font-medium text-[#0F172A] hover:bg-[#fff0e7] cursor-pointer"
                              type="button"
                              onClick={() => {
                                setGpsNotice('');
                                selectPoint(hit.point);
                              }}
                            >
                              {hit.point.address}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    <p className="text-[11px] font-medium text-[#64748B]" role="status">
                      {locating
                        ? 'جارٍ تحديد العنوان…'
                        : side === 'pickup'
                          ? 'اضغط أو اسحب الدبوس على الخريطة لتحديد مكان الاستلام.'
                          : 'اضغط أو اسحب الدبوس على الخريطة لتحديد مكان التسليم.'}
                    </p>

                    {/* Connected Pickup -> Destination Address Inputs */}
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-2.5 text-xs">
                      {([
                        ['pickup', 'الاستلام', pickup, 'bg-[#FF5900] rounded-full'],
                        ['destination', 'التسليم', destination, 'bg-[#0F172A] rounded-sm'],
                      ] as const).map(([type, label, point, dotClass]) => (
                        <label key={type} className="flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 shrink-0 ${dotClass}`} />
                          <span className="w-12 shrink-0 font-bold text-[#64748B]">{label}</span>
                          <input
                            className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-[#0F172A] focus:border-[#FF5900] focus:outline-none disabled:bg-slate-100"
                            placeholder={point ? 'اكتب اسم الشارع أو علامة مميزة' : 'حدّد النقطة على الخريطة أولًا'}
                            value={point?.address ?? ''}
                            disabled={!point}
                            maxLength={300}
                            onChange={(event) => {
                              if (!point) return;
                              lookup.current?.abort();
                              setLocating(false);
                              setError('');
                              editCourier({ [type]: { ...point, address: event.target.value } });
                            }}
                          />
                        </label>
                      ))}
                    </div>

                    {/* Package Description */}
                    <label className="grid gap-1 text-xs font-bold text-[#0F172A]">
                      <span>إيه اللي هيتوصّل؟</span>
                      <textarea
                        className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-2.5 text-xs sm:text-sm font-normal focus:border-slate-300 focus:bg-white focus:outline-none focus-visible:outline-none"
                        rows={2}
                        placeholder="مثال: أوراق، طرد صغير، مفاتيح، جهاز..."
                        value={description}
                        maxLength={300}
                        onChange={(event) => editCourier({ description: event.target.value })}
                      />
                    </label>

                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
                      <ShieldCheck size={13} className="text-[#08766b] shrink-0" />
                      <span>يصلك عرض السعر مباشرة من أقرب مندوب متاح والدفع بالبطاقة.</span>
                    </div>

                    {staffAccount && (
                      <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold leading-relaxed text-amber-900">
                        أنت مسجّل بحساب إدارة أو تاجر أو مندوب. لطلب مندوب سجّل الدخول بحساب عميل.
                      </p>
                    )}
                    <button
                      type="button"
                      className={`${primaryBtn} w-full`}
                      disabled={
                        staffAccount ||
                        busy ||
                        locating ||
                        !pointsInCoverage ||
                        !pickup?.address.trim() ||
                        !destination?.address.trim() ||
                        description.trim().length < 3
                      }
                      onClick={() => {
                        if (
                          pickup?.latitude === destination?.latitude &&
                          pickup?.longitude === destination?.longitude
                        ) {
                          setError('اختَر نقطتين مختلفتين للاستلام والتسليم.');
                          return;
                        }
                        if (!signedIn) {
                          onSignIn();
                          return;
                        }
                        const id = requestId ?? crypto.randomUUID();
                        editCourier({ requestId: id });
                        void act('request', { requestId: id, pickup, destination, description });
                      }}
                    >
                      {busy ? <RefreshCw size={15} className="animate-spin" /> : <Bike size={16} />}
                      <span>{signedIn ? 'اطلب عرض سعر' : 'سجّل الدخول لإرسال طلب المندوب'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

export function VoltCartLine({ request, refresh }: { request: VoltRequest; refresh: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function pay() {
    setBusy(true);
    setError('');
    try {
      const payment = await voltApi('pay', { requestId: request.id });
      if (payment.error) throw new Error(payment.error);
      if (payment.alreadyPaid) {
        await refresh();
        return;
      }
      if (!payment.redirectUrl && !payment.sessionId) throw new Error('تعذر فتح جلسة الدفع. حاول مجددًا.');
      await openGeideaPayment(payment.redirectUrl || payment.sessionId, {
        onSuccess: () => void refresh(),
        onCancel: () => void refresh(),
      });
      await refresh();
    } catch (cause) {
      setError((cause as Error).message);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-[#0F172A]"
      aria-label="خدمة مندوب سنجوب في السلة"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-black">
          <Bike size={16} className="text-[#FF5900]" />
          <span>اطلب مندوب سنجوب</span>
        </h3>
        {request.amount !== null && <strong className="font-black text-[#08766b]">{voltMoney(request.amount)}</strong>}
      </div>
      <p className="text-xs">
        <strong className="text-[#64748B]">الاستلام:</strong> {request.pickup.address}
      </p>
      <p className="text-xs">
        <strong className="text-[#64748B]">التسليم:</strong> {request.destination.address}
      </p>
      {error && (
        <p role="alert" className="text-xs font-bold text-rose-700">
          {error}
        </p>
      )}
      <button type="button" className={`${primaryBtn} w-full`} disabled={busy} onClick={() => void pay()}>
        {busy ? 'جارٍ تجهيز الدفع…' : 'ادفع رسوم المندوب بالبطاقة'}
      </button>
    </section>
  );
}
