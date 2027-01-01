import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bike, Check, MapPin, RotateCw } from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';

const actionButton = 'min-h-11 rounded-xl bg-[#a83800] px-4 text-sm font-bold text-white disabled:opacity-50';
const secondaryButton = 'min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-800 disabled:opacity-50';
const panel = 'space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900';

function dispatch(body: Record<string, unknown>) {
  return authenticatedApi('/api/operations', body);
}

type Candidate = { id: string; name: string; distanceMeters: number; avatarUrl?: string | null };
type NearbyList = {
  enabled: boolean;
  pending?: boolean;
  pendingCount?: number;
  assigned?: boolean;
  radiusMeters?: number;
  broadcastAll?: boolean;
  includeStoreCouriers?: boolean;
  /** The server's own search for this order; it goes on with no screen open. */
  search?: { status: 'searching' | 'finished' | 'exhausted'; round: number; startedAt: string } | null;
  couriers: Candidate[];
};

function CandidatePhoto({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-orange-50 text-[#a83800]">
      {url && !failed
        ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <Bike size={20} aria-hidden="true" />}
    </span>
  );
}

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
    const interval = window.setInterval(load, 20_000);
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
  const number = new Intl.NumberFormat('en-US');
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
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <CandidatePhoto key={courier.avatarUrl || ''} url={courier.avatarUrl} />
            <div className="min-w-0">
              <p className="font-bold">{courier.name || 'مندوب سنجوب'}</p>
              <p className="flex items-center gap-1 text-slate-600"><MapPin size={14} aria-hidden="true" /> نحو {number.format(courier.distanceMeters)} متر</p>
            </div>
          </div>
          <button type="button" className={actionButton} disabled={!!sending || !!error} onClick={() => void request(courier.id)}>
            {sending === courier.id ? 'جارٍ الإرسال…' : 'اطلب المندوب'}
          </button>
        </div>
      ))}
    </section>
  );
}

const ASK_SECONDS = 60;

/**
 * Sends a ready order to the nearest available Sangoub courier without the
 * merchant picking anyone: the nearest is asked first, and when a courier
 * declines or lets the minute run out the next nearest is asked. The merchant
 * only sees where the search stands.
 */
export function MerchantAutoDispatch({ orderId, onAssigned, children }: {
  orderId: string;
  onAssigned?: () => void;
  /** Shown while nobody is being asked, e.g. a way to use the store's own courier. */
  children?: ReactNode;
}) {
  const [result, setResult] = useState<NearbyList>();
  const [asking, setAsking] = useState<{ id: string; name: string; distance: number; since: number }>();
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [attempt, setAttempt] = useState(0);
  const tried = useRef(new Set<string>());
  const busy = useRef(false);
  const assignedOnce = useRef(false);
  const restartRef = useRef(false);
  const askingRef = useRef(asking);
  askingRef.current = asking;

  useEffect(() => {
    let active = true;
    async function step() {
      if (!active || busy.current || document.hidden) return;
      busy.current = true;
      try {
        const next: NearbyList = await dispatch({ action: 'nearby-couriers', orderId });
        if (!active) return;
        setResult(next);
        setError('');
        if (next.assigned) {
          if (!assignedOnce.current) { assignedOnce.current = true; onAssigned?.(); }
          return;
        }
        if (next.pending) return;
        if (next.broadcastAll) {
          // The server asks again by itself; once it has given up, only the
          // merchant starts a new search.
          const restart = restartRef.current;
          if (!next.enabled || next.search?.status === 'searching' || (next.search?.status === 'exhausted' && !restart)) return;
          restartRef.current = false;
          try {
            const broadcast = await dispatch({ action: 'broadcast-nearby-order', orderId });
            if (active && broadcast?.pending) {
              setResult(previous => previous && {
                ...previous,
                pending: true,
                pendingCount: Number(broadcast.count) || previous.couriers.length,
              });
            }
          } catch {
            // Will retry on next poll
          }
          return;
        }
        // Nobody is being asked: the last one declined or the minute ran out.
        if (askingRef.current) { tried.current.add(askingRef.current.id); setAsking(undefined); }
        const candidates = [...next.couriers].sort((a, b) => a.distanceMeters - b.distanceMeters);
        if (candidates.length && candidates.every(c => tried.current.has(c.id))) tried.current.clear();
        const nearest = candidates.find(c => !tried.current.has(c.id));
        if (!nearest || !next.enabled) return;
        try {
          await dispatch({ action: 'request-nearby-courier', orderId, courierId: nearest.id });
          if (active) {
            setAsking({ id: nearest.id, name: nearest.name || 'مندوب سنجوب', distance: nearest.distanceMeters, since: Date.now() });
            setResult(previous => previous && { ...previous, pending: true });
          }
        } catch {
          tried.current.add(nearest.id);
        }
      } catch (cause) {
        // A refusal (order not ready, not found, ...) will not fix itself:
        // stop asking until the merchant retries.
        if (active) { setError((cause as Error).message || 'تعذر البحث عن مندوب.'); stop(); }
      } finally { busy.current = false; }
    }
    function stop() {
      active = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', step);
    }
    void step();
    const poll = window.setInterval(step, 5000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    document.addEventListener('visibilitychange', step);
    return stop;
  }, [orderId, attempt]);

  if (result?.enabled === false) return null;
  const number = new Intl.NumberFormat('en-US');
  const assigned = result?.assigned;
  const waiting = !assigned && result?.pending;
  const left = asking ? Math.max(0, ASK_SECONDS - Math.floor((now - asking.since) / 1000)) : 0;
  const exhausted = !assigned && !waiting && result?.search?.status === 'exhausted';
  const searching = !assigned && !waiting && result?.search?.status === 'searching';
  const none = result && !assigned && !waiting && result.couriers.length === 0;

  const tone = assigned ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white';
  return (
    <section className={`rounded-2xl border p-3.5 ${tone}`} aria-label="توصيل سنجوب" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${assigned ? 'bg-emerald-600 text-white' : 'bg-orange-50 text-[#FF5900]'}`}>
          {assigned ? <Check size={20} aria-hidden="true" /> : <Bike size={20} aria-hidden="true" />}
          {!assigned && !error && !exhausted && <span className="absolute inset-0 rounded-full border-2 border-[#FF5900]/40 motion-safe:animate-ping" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-slate-900">
            {assigned ? `${asking?.name || 'مندوب سنجوب'} في الطريق إليك`
              : waiting ? (result?.broadcastAll
                ? `أرسلنا الطلب لجميع المناديب المتاحين (${number.format(result.pendingCount || result.couriers.length)})`
                : (asking ? `أرسلنا الطلب إلى ${asking.name}` : 'بانتظار قبول المندوب'))
              : exhausted ? 'لم يقبل أي مندوب الطلب'
              : searching ? 'لم يقبل أحد بعد، نواصل البحث'
              : none ? 'لا يوجد مندوب قريب الآن'
              : 'نبحث عن أقرب مندوب'}
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            {assigned ? 'قبل المندوب الطلب، جهّزه للتسليم.'
              : waiting ? (result?.broadcastAll
                ? `أرسلنا إشعاراً لجميع المناديب المتاحين (${number.format(result.radiusMeters ?? 5000)} متر، حتى لو التطبيق مقفول) — أول مندوب يقبل يستلم الطلب.`
                : (asking ? `على بعد ${number.format(asking.distance)} متر، ننتظر رده ${left ? `(${number.format(left)} ث)` : ''}` : 'إن لم يقبل خلال دقيقة نرسله للذي يليه.'))
              : exhausted ? 'توقف البحث التلقائي. ابحث مرة أخرى أو اختر مندوبًا بنفسك.'
              : searching ? 'نسأل المناديب من جديد كل دقيقة، حتى لو أغلقت هذه الشاشة.'
              : none ? `نواصل البحث تلقائياً ضمن ${number.format(result?.radiusMeters ?? 5000)} متر.`
              : 'نرسل الطلب تلقائياً، لا تحتاج لاختيار أحد.'}
          </p>
        </div>
        {!assigned && !error && !exhausted && <RotateCw size={14} className="shrink-0 text-slate-400 motion-safe:animate-spin" aria-hidden="true" />}
      </div>
      {waiting && asking && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          <div className="h-full bg-[#FF5900] transition-[width] duration-1000 ease-linear" style={{ width: `${(left / ASK_SECONDS) * 100}%` }} />
        </div>
      )}
      {error && (
        <div role="alert" className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-red-50 px-3 py-2">
          <p className="text-xs font-bold text-red-700">{error}</p>
          <button type="button" onClick={() => { setError(''); setAttempt(value => value + 1); }}
            className="min-h-9 shrink-0 rounded-lg border border-red-200 bg-white px-3 text-xs font-bold text-red-700 cursor-pointer">حاول مرة أخرى</button>
        </div>
      )}
      {exhausted && !error && (
        <button type="button" onClick={() => { restartRef.current = true; setAttempt(value => value + 1); }}
          className={`${actionButton} mt-3 w-full cursor-pointer`}>ابحث مرة أخرى</button>
      )}
      {!assigned && !waiting && children}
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
    interval = window.setInterval(load, 20_000);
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
  const [settings, setSettings] = useState<{
    enabled: boolean;
    radiusMeters: number;
    includeStoreCouriers: boolean;
    broadcastAll: boolean;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    dispatch({ action: 'nearby-dispatch-settings' }).then(value => {
      if (active) setSettings({
        enabled: Boolean(value?.enabled),
        radiusMeters: Number(value?.radiusMeters) || 5000,
        includeStoreCouriers: Boolean(value?.includeStoreCouriers),
        broadcastAll: Boolean(value?.broadcastAll),
      });
    })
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
      const value = await dispatch({ action: 'save-nearby-dispatch-settings', ...settings });
      setSettings({
        enabled: Boolean(value?.enabled),
        radiusMeters: Number(value?.radiusMeters) || 5000,
        includeStoreCouriers: Boolean(value?.includeStoreCouriers),
        broadcastAll: Boolean(value?.broadcastAll),
      });
      setSaved(true);
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }

  return (
    <form className={panel} onSubmit={save}>
      <h2 className="font-bold">الإسناد للمناديب القريبين</h2>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {settings ? <fieldset disabled={busy} className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.enabled} onChange={event => { setSettings({ ...settings, enabled: event.target.checked }); setSaved(false); }} /> تفعيل الإسناد القريب
          </label>
          <label className="grid gap-1 text-sm">نطاق البحث بالمتر
            <input type="number" className="min-h-11 w-32 rounded-xl border border-slate-300 px-3" min={200} max={5000} required value={settings.radiusMeters || ''} onChange={event => { setSettings({ ...settings, radiusMeters: Number(event.target.value) }); setSaved(false); }} />
          </label>
        </div>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.includeStoreCouriers} onChange={event => { setSettings({ ...settings, includeStoreCouriers: event.target.checked }); setSaved(false); }} /> إشراك مناديب المتاجر في الطلبات العامة والإشعارات
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.broadcastAll} onChange={event => { setSettings({ ...settings, broadcastAll: event.target.checked }); setSaved(false); }} /> إرسال الطلب لجميع المناديب في النطاق معاً (الأسبق قبولاً يستلم الطلب)
        </label>
        <button className={actionButton} type="submit">{busy ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'}</button>
      </fieldset> : !error && <p role="status">جارٍ تحميل الإعدادات…</p>}
      {saved && <p role="status" className="text-sm text-emerald-800">تم حفظ إعدادات الإسناد.</p>}
    </form>
  );
}
