import { useEffect, useRef, useState } from 'react';
import { Bike, MapPin } from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';

const actionButton = 'min-h-11 rounded-xl bg-[#a83800] px-4 text-sm font-bold text-white disabled:opacity-50';
const secondaryButton = 'min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-800 disabled:opacity-50';
const panel = 'space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900';

function dispatch(body: Record<string, unknown>) {
  return authenticatedApi('/api/operations', body);
}

type Candidate = { id: string; name: string; distanceMeters: number };
type NearbyList = { enabled: boolean; pending?: boolean; assigned?: boolean; radiusMeters?: number; couriers: Candidate[] };

export function MerchantNearbyDispatch({ orderId }: { orderId: string }) {
  const [result, setResult] = useState<NearbyList>();
  const [sending, setSending] = useState<string>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    let loading = false;
    async function load() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const next = await dispatch({ action: 'nearby-couriers', orderId });
        if (active) { setResult(next); setError(''); }
      } catch (cause) {
        if (active) setError((cause as Error).message);
      } finally { loading = false; }
    }
    void load();
    const interval = window.setInterval(load, 8000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', load);
    };
  }, [orderId, refresh]);

  async function request(courierId: string) {
    setSending(courierId);
    setError('');
    try {
      await dispatch({ action: 'request-nearby-courier', orderId, courierId });
      setResult(previous => previous && { ...previous, pending: true, couriers: [] });
      setRefresh(value => value + 1);
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setSending(undefined); }
  }

  if (result?.enabled === false) return null;
  const number = new Intl.NumberFormat('ar-EG');
  return (
    <section className={panel} aria-label="مناديب سنجوب القريبون">
      <h4 className="flex items-center gap-2 text-sm font-bold"><Bike size={18} aria-hidden="true" /> مناديب سنجوب القريبون</h4>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div aria-live="polite" className="text-sm text-slate-700">
        {!result && !error && 'جارٍ البحث عن مناديب متاحين…'}
        {result?.assigned && 'تم إسناد الطلب.'}
        {result?.pending && 'في انتظار قبول المندوب. تنتهي مهلة الرد بعد دقيقة.'}
        {result && !result.assigned && !result.pending && result.couriers.length === 0 &&
          `لا يوجد مندوب متاح ضمن ${number.format(result.radiusMeters ?? 500)} متر.`}
      </div>
      {result?.couriers.map(courier => (
        <div key={courier.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="text-sm">
            <p className="font-bold">{courier.name || 'مندوب سنجوب'}</p>
            <p className="flex items-center gap-1 text-slate-600"><MapPin size={14} aria-hidden="true" /> نحو {number.format(courier.distanceMeters)} متر</p>
          </div>
          <button type="button" className={actionButton} disabled={!!sending || !!error} onClick={() => void request(courier.id)}>
            {sending === courier.id ? 'جارٍ الإرسال…' : 'اطلب المندوب'}
          </button>
        </div>
      ))}
    </section>
  );
}

type Invitation = { id: string; storeName: string; orderNumber: string; expiresAt: string };

const MAX_ACCURACY_METERS = 150;

/**
 * Watches the position for a few seconds and keeps the most precise reading,
 * because the first fix indoors is often too coarse to match nearby stores.
 */
function readPosition(): Promise<GeolocationCoordinates> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('خدمة الموقع غير متاحة في المتصفح.')); return; }
    let best: GeolocationCoordinates | undefined;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(watch);
      window.clearTimeout(timer);
      if (!best) { reject(new Error('تعذر تحديد موقعك. اسمح للمتصفح بالوصول إلى الموقع وحاول مرة أخرى.')); return; }
      if (best.accuracy > MAX_ACCURACY_METERS) {
        reject(new Error(`موقعك غير دقيق الآن (نحو ${Math.round(best.accuracy)} متر). فعّل GPS أو اقترب من نافذة ثم حاول مرة أخرى.`));
        return;
      }
      resolve(best);
    };
    const watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (!best || coords.accuracy < best.accuracy) best = coords;
      if (coords.accuracy <= 50) finish();
    }, () => finish(), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    const timer = window.setTimeout(finish, 12000);
  });
}

type SharedPosition = { latitude: number; longitude: number; accuracy: number; at: number };

async function sharePosition(): Promise<SharedPosition> {
  const { latitude, longitude, accuracy } = await readPosition();
  await dispatch({ action: 'courier-availability', available: true, coordinates: { latitude, longitude, accuracy } });
  return { latitude, longitude, accuracy, at: Date.now() };
}

const clockTime = (value: number) =>
  new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' }).format(new Date(value));

export function CourierNearbyDispatch({ hasActiveOrder, onAccepted }: { hasActiveOrder: boolean; onAccepted: () => Promise<void> }) {
  const [enabled, setEnabled] = useState(false);
  const [available, setAvailable] = useState(false);
  const [pending, setPending] = useState(false);
  const [requests, setRequests] = useState<Invitation[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [position, setPosition] = useState<SharedPosition | null>(null);
  const availabilityWrite = useRef<Promise<unknown> | undefined>(undefined);
  const sharingEnabled = useRef(false);

  async function stopSharing() {
    sharingEnabled.current = false;
    setAvailable(false);
    await availabilityWrite.current?.catch(() => {});
    await dispatch({ action: 'courier-availability', available: false });
  }

  useEffect(() => {
    let active = true;
    let loading = false;
    let authBlocked = false;
    let interval = 0;
    async function load() {
      if (!active || authBlocked || loading || document.hidden) return;
      loading = true;
      try {
        const result = await dispatch({ action: 'courier-dispatch-inbox' });
        if (active) {
          setEnabled(result.enabled);
          setRequests(result.requests);
          setError('');
        }
      } catch (cause) {
        if (!active) return;
        const status = (cause as { status?: number })?.status;
        if (status === 401 || status === 403) {
          authBlocked = true;
          if (interval) window.clearInterval(interval);
          setError((cause as Error).message || 'حسابك غير مصرح له بهذه العملية.');
        }
        setRequests([]);
      } finally { loading = false; }
    }
    void load();
    interval = window.setInterval(load, 8000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  useEffect(() => {
    if (!available) return;
    if (hasActiveOrder || !enabled) {
      void stopSharing().catch(() => {});
      return;
    }
    let active = true;
    let sharing = false;
    async function renew() {
      if (sharing || document.hidden || !sharingEnabled.current) return;
      sharing = true;
      try {
        const { latitude, longitude, accuracy } = await readPosition();
        if (!active || document.hidden || !sharingEnabled.current) return;
        availabilityWrite.current = dispatch({ action: 'courier-availability', available: true, coordinates: { latitude, longitude, accuracy } });
        await availabilityWrite.current;
        if (active) setPosition({ latitude, longitude, accuracy, at: Date.now() });
      } catch (cause) {
        if (active && sharingEnabled.current) { setAvailable(false); setError((cause as Error).message); }
      } finally {
        availabilityWrite.current = undefined;
        sharing = false;
      }
    }
    const interval = window.setInterval(renew, 30000);
    document.addEventListener('visibilitychange', renew);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', renew);
    };
  }, [available, hasActiveOrder, enabled]);

  async function toggle() {
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (available) await stopSharing();
      else {
        setPosition(await sharePosition());
        sharingEnabled.current = true;
        setAvailable(true);
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setPending(false); }
  }

  async function respond(request: Invitation, accept: boolean) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await dispatch({ action: 'respond-to-dispatch', requestId: request.id, accept });
      setRequests(current => current.filter(item => item.id !== request.id));
      if (accept) {
        sharingEnabled.current = false;
        setAvailable(false);
        setNotice('تم قبول الطلب وإضافته إلى مهامك.');
        await onAccepted();
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setPending(false); }
  }

  if (!enabled && !error) return null;
  if (!enabled && error) {
    return (
      <section className={panel} aria-label="حالة العمل">
        <p role="alert" className="text-sm font-bold text-red-700">{error}</p>
      </section>
    );
  }
  return (
    <section className="space-y-3" aria-label="حالة العمل">
      <div className={`rounded-3xl border p-4 transition-colors ${available ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="relative flex h-3 w-3 shrink-0" aria-hidden="true">
              {available && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />}
              <span className={`relative inline-flex h-3 w-3 rounded-full ${available ? 'bg-emerald-500' : 'bg-slate-300'}`} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-black text-slate-900">{available ? 'أنت متاح للعمل' : 'أنت غير متاح الآن'}</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {hasActiveOrder ? 'أنهِ مهمتك الحالية لتستقبل طلبات جديدة.' : available
                  ? 'المتاجر القريبة تراك ويمكنها إرسال طلبات لك.'
                  : 'فعّل التوفر لتظهر للمتاجر القريبة منك.'}
              </p>
            </div>
          </div>
          <button type="button" className={`${available ? secondaryButton : actionButton} shrink-0`} disabled={pending || hasActiveOrder}
            aria-pressed={available} onClick={() => void toggle()}>
            {pending ? 'لحظة…' : available ? 'استراحة' : 'ابدأ العمل'}
          </button>
        </div>
        {available && position && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-white/80 px-3 py-2.5 text-xs">
            <div className="min-w-0">
              <p className="font-bold text-slate-900">موقعك الحالي مُرسل للمتاجر القريبة</p>
              <p className="mt-0.5 text-slate-600">
                دقة نحو <bdi>{Math.round(position.accuracy)}</bdi> متر، آخر تحديث <bdi>{clockTime(position.at)}</bdi>
              </p>
            </div>
            <a className="shrink-0 font-bold text-emerald-800 underline underline-offset-2" target="_blank" rel="noreferrer"
              href={`https://www.google.com/maps?q=${position.latitude},${position.longitude}`}>عرض على الخريطة</a>
          </div>
        )}
        {notice && <p role="status" className="mt-3 text-sm font-bold text-emerald-800">{notice}</p>}
        {error && <p role="alert" className="mt-3 text-sm font-bold text-red-700">{error}</p>}
      </div>
      {requests.map(request => (
        <div key={request.id} role="alert" className="rounded-3xl border-2 border-orange-300 bg-orange-50 p-4 space-y-3">
          <div>
            <p className="text-xs font-bold text-orange-800">طلب توصيل جديد</p>
            <p className="mt-1 text-base font-black text-slate-900">{request.storeName}</p>
            <p className="text-sm text-slate-600">الطلب <bdi>#{String(request.orderNumber).slice(-6)}</bdi> جاهز للاستلام، ولديك دقيقة للرد</p>
          </div>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <button type="button" className={actionButton} disabled={pending || hasActiveOrder} onClick={() => void respond(request, true)}>قبول الطلب</button>
            <button type="button" className={`${secondaryButton} bg-white`} disabled={pending} onClick={() => void respond(request, false)}>رفض</button>
          </div>
        </div>
      ))}
    </section>
  );
}

export function AdminNearbyDispatchSettings() {
  const [settings, setSettings] = useState<{ enabled: boolean; radiusMeters: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    dispatch({ action: 'nearby-dispatch-settings' }).then(value => { if (active) setSettings(value); })
      .catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    setSaved(false);
    setError('');
    try {
      setSettings(await dispatch({ action: 'save-nearby-dispatch-settings', ...settings }));
      setSaved(true);
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }

  return (
    <form className={panel} onSubmit={save}>
      <h2 className="font-bold">الإسناد للمناديب القريبين</h2>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {settings ? <fieldset disabled={busy} className="flex flex-wrap items-end gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.enabled} onChange={event => { setSettings({ ...settings, enabled: event.target.checked }); setSaved(false); }} /> تفعيل الإسناد القريب
        </label>
        <label className="grid gap-1 text-sm">نطاق البحث بالمتر
          <input type="number" className="min-h-11 w-32 rounded-xl border border-slate-300 px-3" min={200} max={500} required value={settings.radiusMeters || ''} onChange={event => { setSettings({ ...settings, radiusMeters: Number(event.target.value) }); setSaved(false); }} />
        </label>
        <button className={actionButton} type="submit">{busy ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'}</button>
      </fieldset> : !error && <p role="status">جارٍ تحميل الإعدادات…</p>}
      {saved && <p role="status" className="text-sm text-emerald-800">تم حفظ إعدادات الإسناد.</p>}
    </form>
  );
}
