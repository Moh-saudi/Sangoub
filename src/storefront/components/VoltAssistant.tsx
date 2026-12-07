import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { BRAND } from '../../brand';
import { ArrowRight, Bike, MessageCircle, ListChecks, MapPin, Search, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { findMatchingServiceZone, type ServiceZonesConfig } from '../../utils/serviceZones';
import { searchOsm } from '../../services/osmClient';
import { placeAddress, type OsmPlace } from '../../services/deliveryAddress';
import { OSM_CONFIG } from '../../services/osmRouting';
import { voltApi, voltMoney, voltStages, type VoltRequest } from '../../lib/voltDelivery';
import { openGeideaPayment } from '../../shop/geideaCheckout';
import { VoltShoppingList } from './VoltShoppingList';
import type { VoltCourierDraft, VoltDraft, VoltDraftPoint } from '../voltDraft';

export type VoltScreen = 'menu' | 'shopping' | 'courier';
type TripSide = 'pickup' | 'destination';
type AddressResult = { id: string; point: VoltDraftPoint };
const primary = 'min-h-11 rounded-xl bg-[#a83800] px-4 text-sm font-bold text-white disabled:opacity-50';
const secondary = 'min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-bold text-slate-800 disabled:opacity-50';

function TripMap({ pickup, destination, side, config, onPick }: {
  pickup?: VoltDraftPoint; destination?: VoltDraftPoint; side: TripSide;
  config: ServiceZonesConfig | null; onPick: (lat: number, lng: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const points = useRef<L.LayerGroup | null>(null);
  const coverage = useRef<L.LayerGroup | null>(null);
  const callback = useRef(onPick);
  callback.current = onPick;
  const center = useRef<[number, number]>(pickup ? [pickup.latitude, pickup.longitude] : config?.zones.find(zone => zone.active)?.center ?? [30.0175, 31.7375]);
  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, { scrollWheelZoom: false }).setView(center.current, 14);
    map.current = instance;
    L.tileLayer(OSM_CONFIG.tileUrl, { attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(instance);
    coverage.current = L.layerGroup().addTo(instance);
    points.current = L.layerGroup().addTo(instance);
    instance.on('click', event => callback.current(event.latlng.lat, event.latlng.lng));
    const resize = new ResizeObserver(() => instance.invalidateSize({ pan: false }));
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      instance.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const group = coverage.current;
    if (!group) return;
    group.clearLayers();
    for (const zone of config?.zones ?? []) {
      if (!zone.active) continue;
      const options = { color: '#a83800', weight: 1, opacity: 0.65, fillOpacity: 0.08, interactive: false };
      if (zone.type === 'polygon' && zone.polygon) L.polygon(zone.polygon, options).addTo(group);
      else L.circle(zone.center, { ...options, radius: zone.radiusMeters }).addTo(group);
    }
  }, [config]);
  useEffect(() => {
    const group = points.current;
    if (!group) return;
    group.clearLayers();
    for (const [point, color] of [[pickup, '#b43b00'], [destination, '#215c96']] as const) {
      if (point) L.circleMarker([point.latitude, point.longitude], { radius: 8, color: '#fff', weight: 3, fillOpacity: 1, fillColor: color, interactive: false }).addTo(group);
    }
    const target = (side === 'pickup' ? pickup : destination) ?? pickup ?? destination;
    if (target && map.current) map.current.setView([target.latitude, target.longitude], Math.max(16, map.current.getZoom()), { animate: false });
  }, [pickup, destination, side]);
  return <div ref={container} className="isolate h-44 w-full rounded-xl bg-slate-100 sm:h-52" aria-label="خريطة نقاط الاستلام والتسليم" />;
}

export function VoltAssistant({ screen, onNavigate, onClose, authOpen, onSignIn, onCart, request, refresh, loadError, draft, updateDraft }: {
  screen: VoltScreen | null; onNavigate: (screen: VoltScreen) => void; onClose: () => void;
  authOpen: boolean; onSignIn: () => void; onCart: () => void;
  request?: VoltRequest; refresh: () => Promise<void>; loadError: string;
  draft: VoltDraft; updateDraft: (update: (draft: VoltDraft) => VoltDraft) => void;
}) {
  const { user, serviceArea, serviceZonesConfig, serviceCoverageError, refreshDeliveryCoverage } = useStore();
  const { pickup, destination, description, requestId, dismissedRequestId } = draft.courier;
  const [side, setSide] = useState<TripSide>('pickup');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AddressResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const lookup = useRef<AbortController | null>(null);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const signedIn = Boolean(user && !user.isGuest);
  const active = signedIn && request && request.id !== dismissedRequestId ? request : undefined;
  const pointsInCoverage = [pickup, destination].every(point => point && serviceZonesConfig &&
    findMatchingServiceZone(point.latitude, point.longitude, serviceZonesConfig).matchedZone);

  useEffect(() => {
    if (screen && !authOpen) heading.current?.focus();
  }, [screen, authOpen]);

  useEffect(() => {
    if (screen !== 'courier') return;
    setSide(pickup?.address ? 'destination' : 'pickup');
    setQuery('');
    setResults([]);
    setError('');
    void refreshDeliveryCoverage();
    return () => { lookup.current?.abort(); setLocating(false); };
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
    updateDraft(current => ({ ...current, last: 'courier', courier: { ...current.courier, requestId: undefined, ...update } }));
  }

  function covered(latitude: number, longitude: number) {
    return serviceZonesConfig && Number.isFinite(latitude) && Number.isFinite(longitude) &&
      findMatchingServiceZone(latitude, longitude, serviceZonesConfig).matchedZone;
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
    selectPoint({ address: serviceArea.name.slice(0, 300), latitude: serviceArea.latitude, longitude: serviceArea.longitude }, 'pickup');
  }

  async function pickOnMap(latitude: number, longitude: number) {
    if (!covered(latitude, longitude)) {
      setError(serviceZonesConfig ? 'النقطة خارج التغطية. اختَر نقطة داخل المنطقة المحددة على الخريطة.' : 'جاري تحميل مناطق التغطية.');
      return;
    }
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    const target = side;
    editCourier({ [target]: { address: '', latitude, longitude } });
    setLocating(true);
    setError('');
    setResults([]);
    try {
      const response = await searchOsm({ coordinates: { latitude, longitude } }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const place = (response.results as OsmPlace[] | undefined)?.[0];
      const address = place && placeAddress(place).slice(0, 300);
      if (!address) throw new Error();
      selectPoint({ address, latitude, longitude }, target);
    } catch {
      if (!controller.signal.aborted) setError('تم تحديد النقطة. اكتب اسم الشارع أو أقرب علامة مميزة.');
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
      const hits = ((value.results ?? []) as OsmPlace[]).flatMap(place => {
        const latitude = Number(place.lat);
        const longitude = Number(place.lon);
        const address = placeAddress(place).slice(0, 300);
        return address && covered(latitude, longitude)
          ? [{ id: String(place.place_id ?? latitude + ',' + longitude), point: { address, latitude, longitude } }]
          : [];
      });
      setResults(hits.slice(0, 6));
      if (!hits.length) setError('مالقيناش عنوان مطابق داخل التغطية. ابحث عن الشارع أو اختَر النقطة مباشرة على الخريطة.');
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
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }

  if (!screen) return null;
  if (screen === 'menu') return (
    <dialog ref={menuDialog} className="volt-welcome" dir="rtl" aria-labelledby="volt-welcome-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="volt-welcome-layout">
        <header><strong>سنجوب فولت</strong><button autoFocus type="button" aria-label="إغلاق فولت" onClick={onClose}><X size={22} /></button></header>
        <main>
          <img src={BRAND.mascot.voltScooter} alt="" width="144" height="144" />
          <h2 id="volt-welcome-title">سنجوب يساعدك إزاي؟</h2>
          <div className="volt-welcome-options">
            <button onClick={() => onNavigate('shopping')}><ListChecks size={18} />طلب مجمّع</button>
            <button onClick={() => onNavigate('courier')}><Bike size={18} />اطلب مندوب سنجوب</button>
          </div>
        </main>
        <a href={BRAND.supportUrl} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} />كلّم سنجوب على واتساب</a>
      </div>
    </dialog>
  );

  return (
    <dialog ref={menuDialog} aria-labelledby="volt-title" dir="rtl" onCancel={event => { event.preventDefault(); onClose(); }}
      className="volt-welcome volt-flow">
      <div className="volt-flow-content">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-100 bg-white px-4 py-3">
        {<button type="button" className="volt-icon-button" aria-label="رجوع إلى اختيارات فولت" onClick={() => onNavigate('menu')}>
          <ArrowRight size={20} aria-hidden="true" />
        </button>}
        <h2 ref={heading} tabIndex={-1} id="volt-title" className="flex-1 text-lg font-extrabold focus:outline-none">
          {screen === 'shopping' ? 'طلب مجمّع' : 'اطلب مندوب سنجوب'}
        </h2>
        <button type="button" onClick={onClose} aria-label="إغلاق فولت" className="volt-icon-button"><X size={20} aria-hidden="true" /></button>
      </header>
      {screen === 'shopping' ? (
        <VoltShoppingList draft={draft.shopping}
          onDraft={update => updateDraft(current => ({ ...current, last: 'shopping', shopping: update(current.shopping) }))}
          onCart={onCart} />
      ) : <div className="space-y-3 p-4">
        {(error || loadError) && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error || loadError}</p>}
        {active ? <>
          <p role="status" className="font-bold" aria-live="polite">{voltStages[active.state] ?? active.state}</p>
          <dl className="space-y-1 text-sm">
            <dt className="font-bold">الاستلام</dt><dd>{active.pickup.address}</dd>
            <dt className="font-bold">التسليم</dt><dd>{active.destination.address}</dd>
            <dt className="font-bold">محتوى الطرد</dt><dd className="break-words">{active.description}</dd>
            {active.orderNumber && <><dt className="font-bold">رقم الطلب</dt><dd><bdi>{active.orderNumber}</bdi></dd></>}
            {active.courierName && <><dt className="font-bold">المندوب</dt><dd>{active.courierName}</dd></>}
            {active.amount !== null && <><dt className="font-bold">عرض التوصيل</dt><dd>{voltMoney(active.amount)}</dd></>}
          </dl>
          <div className="flex flex-wrap gap-2">
            {active.state === 'quoted' && <button type="button" className={primary} disabled={busy} onClick={() => void act('accept', { requestId: active.id })}>وافق وأضف للسلة</button>}
            {['cart','awaiting_payment'].includes(active.state) && <button type="button" className={primary} onClick={onCart}>راجع السلة</button>}
            {['declined','expired'].includes(active.state) && <button type="button" className={primary} disabled={busy} onClick={() => void act('retry', { requestId: active.id })}>اطلب عرضًا من مندوب آخر</button>}
            {['requested','quoted','cart','awaiting_payment'].includes(active.state) && <button type="button" className={secondary} disabled={busy} onClick={() => void act('cancel', { requestId: active.id })}>إلغاء الطلب</button>}
            {['declined','expired','delivered','cancelled'].includes(active.state) && <button type="button" className={secondary} disabled={busy} onClick={() => {
              editCourier({ pickup: undefined, destination: undefined, description: '', dismissedRequestId: active.id });
              setError('');
            }}>ابدأ رحلة جديدة</button>}
          </div>
        </> : <>
          {serviceCoverageError && <p role="alert" className="text-sm text-red-800">{serviceCoverageError} <button type="button" className="underline" onClick={() => void refreshDeliveryCoverage()}>إعادة المحاولة</button></p>}
          <div className="volt-trip-points grid grid-cols-2 gap-2">
            <button type="button" className={secondary} aria-pressed={side === 'pickup'} onClick={() => changeSide('pickup')}>نقطة الاستلام</button>
            <button type="button" className={secondary} aria-pressed={side === 'destination'} onClick={() => changeSide('destination')}>نقطة التسليم</button>
            {serviceArea.latitude != null && serviceArea.longitude != null && serviceArea.id !== 'default_map' && <button type="button" className={secondary + " col-span-2 justify-self-start"} onClick={selectSavedPickup}>استلم من عنواني</button>}
          </div>
          <form className="flex gap-2" onSubmit={search}>
            <input className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-sm" aria-label={side === 'pickup' ? 'ابحث عن عنوان الاستلام' : 'ابحث عن عنوان التسليم'}
              placeholder={side === 'pickup' ? 'عنوان الاستلام' : 'التسليم فين؟'} value={query} onChange={event => setQuery(event.target.value)} maxLength={120} />
            <button type="submit" className={secondary} aria-label="بحث عن العنوان" disabled={busy || locating || !serviceZonesConfig || query.trim().length < 3}><Search size={17} /></button>
          </form>
          {results.length > 0 && <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {results.map(hit => <li key={hit.id}><button className="block min-h-11 w-full px-3 py-2 text-right" type="button"
              onClick={() => selectPoint(hit.point)}>{hit.point.address}</button></li>)}
          </ul>}
          <p className="text-xs text-slate-600" role="status">{locating ? 'جارٍ البحث عن العنوان…' : side === 'pickup' ? 'اضغط على الخريطة لتحدد مكان الاستلام.' : 'اضغط على الخريطة لتحدد مكان التسليم.'}</p>
          <TripMap pickup={pickup} destination={destination} side={side} config={serviceZonesConfig}
            onPick={pickOnMap} />
          <div className="space-y-2 text-sm">
            {([['pickup', 'الاستلام', pickup], ['destination', 'التسليم', destination]] as const).map(([type, label, point]) => (
              <label key={type} className="flex items-center gap-2"><MapPin size={16} className="shrink-0 text-[#a83800]" />{label}
                <input className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-2" placeholder={point ? 'اكتب اسم الشارع أو علامة مميزة' : 'حدّد النقطة أولًا'} value={point?.address ?? ''} disabled={!point} maxLength={300}
                  onChange={event => {
                    if (!point) return;
                    lookup.current?.abort();
                    setLocating(false);
                    setError('');
                    editCourier({ [type]: { ...point, address: event.target.value } });
                  }} />
              </label>
            ))}
          </div>
          <label className="grid gap-1 text-sm font-bold">إيه اللي هيتوصّل؟
            <textarea className="rounded-xl border border-slate-300 p-2 font-normal" rows={2} value={description} maxLength={300} onChange={event => editCourier({ description: event.target.value })} />
          </label>
          <button type="button" className={`${primary} w-full`} disabled={busy || locating || (!pointsInCoverage || !pickup?.address.trim() || !destination?.address.trim() || description.trim().length < 3)}
            onClick={() => {
              if (pickup?.latitude === destination?.latitude && pickup?.longitude === destination?.longitude) {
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
            }}>{signedIn ? 'اطلب عرض سعر' : 'سجّل الدخول لإرسال طلب المندوب'}</button>
        </>}
      </div>}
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
      if (payment.alreadyPaid) { await refresh(); return; }
      if (!payment.redirectUrl && !payment.sessionId) throw new Error('تعذر فتح جلسة الدفع. حاول مجددًا.');
      await openGeideaPayment(payment.redirectUrl || payment.sessionId, {
        onSuccess: () => void refresh(), onCancel: () => void refresh(),
      });
      await refresh();
    } catch (cause) { setError((cause as Error).message); await refresh(); } finally { setBusy(false); }
  }
  return (
    <section className="space-y-2 rounded-2xl border border-slate-200 p-4 text-sm" aria-label="خدمة مندوب سنجوب في السلة">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">اطلب مندوب سنجوب</h3>
        {request.amount !== null && <strong>{voltMoney(request.amount)}</strong>}
      </div>
      <p><strong>الاستلام</strong> {request.pickup.address}</p>
      <p><strong>التسليم</strong> {request.destination.address}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button type="button" className={primary} disabled={busy} onClick={() => void pay()}>{busy ? 'جارٍ تجهيز الدفع…' : 'ادفع رسوم المندوب بالبطاقة'}</button>
    </section>
  );
}
