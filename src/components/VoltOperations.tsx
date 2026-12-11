import { useEffect, useState } from 'react';
import { Bike, Clock, MapPin, Route } from 'lucide-react';
import {
  useVoltRequests,
  useVoltRoute,
  voltApi,
  voltMoney,
  voltStages,
  type VoltPoint,
  type VoltRequest,
} from '../lib/voltDelivery';
import { loadDeliveryCoverage } from '../lib/deliveryCoverage';
import { quoteZoneDelivery, type ZoneDeliveryQuote } from '../utils/deliveryPricing';
import type { ServiceZonesConfig } from '../utils/serviceZones';

let coverageRequest: Promise<ServiceZonesConfig | null> | null = null;
const sharedCoverage = () =>
  (coverageRequest ??= loadDeliveryCoverage().then(({ config }) => config, () => {
    coverageRequest = null;
    return null;
  }));

/** The zone price for this trip, as a guide for the courier's quote. */
function useSuggestedFare(pickup: VoltPoint, destination: VoltPoint) {
  const [fare, setFare] = useState<ZoneDeliveryQuote | null>(null);
  useEffect(() => {
    let live = true;
    const point = (p: VoltPoint) =>
      p.latitude != null && p.longitude != null ? { latitude: p.latitude, longitude: p.longitude } : null;
    void sharedCoverage().then((config) => {
      if (live) setFare(quoteZoneDelivery(config, [point(pickup)], point(destination)));
    });
    return () => {
      live = false;
    };
  }, [pickup.latitude, pickup.longitude, destination.latitude, destination.longitude]);
  return fare;
}

const card = 'space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-[#0F172A]';
const primary =
  'min-h-11 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] px-4 text-sm font-bold text-white transition-colors disabled:opacity-50 cursor-pointer';
const secondary =
  'min-h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 text-sm font-bold text-[#0F172A] transition-colors disabled:opacity-50 cursor-pointer';

function RouteMetricsBadges({ pickup, destination }: { pickup: VoltPoint; destination: VoltPoint }) {
  const { metrics } = useVoltRoute(pickup, destination);
  if (!metrics) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="inline-flex items-center gap-1 rounded-lg bg-[#fff0e7] px-2.5 py-1 font-bold tabular-nums text-[#883500]">
        <Route size={13} className="text-[#FF5900]" aria-hidden="true" />
        <span>{metrics.distanceLabel}</span>
      </span>
      <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-bold tabular-nums text-[#0F172A]">
        <Clock size={13} className="text-[#64748B]" aria-hidden="true" />
        <span>{metrics.durationLabel}</span>
      </span>
    </div>
  );
}

function RoutePoint({ label, point }: { label: string; point: VoltPoint }) {
  return (
    <div className="flex items-start gap-2">
      <MapPin size={16} className="mt-0.5 shrink-0 text-[#FF5900]" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-xs font-bold text-[#64748B]">{label}</dt>
        <dd className="break-words text-xs sm:text-sm font-medium text-[#0F172A]">{point.address}</dd>
        {point.latitude != null && point.longitude != null && (
          <a
            className="inline-flex min-h-9 items-center text-xs font-bold text-[#FF5900] hover:underline"
            target="_blank"
            rel="noopener noreferrer"
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${point.latitude},${point.longitude}`
            )}`}
          >
            افتح على الخريطة
          </a>
        )}
      </div>
    </div>
  );
}

function VoltCourierCard({ request, refresh }: { request: VoltRequest; refresh: () => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fare = useSuggestedFare(request.pickup, request.destination);

  async function act(action: string) {
    setBusy(true);
    setError('');
    try {
      await voltApi(action, {
        requestId: request.id,
        ...(action === 'quote' ? { amount: Number(amount) } : {}),
      });
      await refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-3 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-black text-[#0F172A]">
          {voltStages[request.state]}
          {request.amount !== null && ` · ${voltMoney(request.amount)}`}
        </p>
        <RouteMetricsBadges pickup={request.pickup} destination={request.destination} />
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <RoutePoint label="الاستلام" point={request.pickup} />
        <RoutePoint label="التسليم" point={request.destination} />
      </dl>

      <p className="break-words rounded-xl bg-[#F8FAFC] px-3 py-2 text-xs sm:text-sm text-[#0F172A]">
        {request.description}
      </p>

      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
          {error}
        </p>
      )}

      {request.state === 'requested' ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void act('quote');
          }}
        >
          <label className="grid gap-1 text-xs font-bold text-[#64748B]">
            <span>السعر بالجنيه</span>
            <input
              className="min-h-11 w-28 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 font-bold tabular-nums text-[#0F172A] focus:border-[#FF5900] focus:bg-white focus:outline-none"
              required
              type="number"
              min={1}
              max={10000}
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <button className={primary} disabled={busy} type="submit">
            أرسل عرض السعر
          </button>
          <button className={secondary} disabled={busy} type="button" onClick={() => void act('decline')}>
            اعتذر
          </button>
          {fare && (
            <div
              data-testid="volt-suggested-fare"
              className="flex w-full flex-wrap items-center gap-2 rounded-xl bg-[#e6f4f2] px-3 py-2 text-xs text-[#08766b]"
            >
              <span className="font-bold">
                السعر المقترح لهذه المسافة: <span className="font-black tabular-nums">{voltMoney(fare.fee)}</span>
                <span className="font-medium"> · المعتاد في {fare.zoneName}: {fare.min}–{fare.max} ج</span>
              </span>
              {amount !== String(fare.fee) && (
                <button
                  type="button"
                  className="min-h-9 rounded-lg border border-[#08766b]/30 bg-white px-2.5 font-black text-[#08766b] hover:bg-[#f2faf9] cursor-pointer"
                  onClick={() => setAmount(String(fare.fee))}
                >
                  استخدم المقترح
                </button>
              )}
            </div>
          )}
        </form>
      ) : request.state === 'ready' || request.state === 'with_courier' ? (
        <button
          className={primary}
          disabled={busy}
          type="button"
          onClick={() => void act(request.state === 'ready' ? 'picked-up' : 'delivered')}
        >
          {request.state === 'ready' ? 'تم الاستلام' : 'تم التسليم'}
        </button>
      ) : null}
    </article>
  );
}

export function VoltCourierOperations({ courierId }: { courierId: string }) {
  const { requests, error, refresh } = useVoltRequests('courier', courierId);
  if (!requests.length && !error) return null;
  return (
    <section className={card} aria-label="طلبات توصيل سنجوب فولت">
      <h2 className="flex items-center gap-2 text-base font-black text-[#0F172A]">
        <Bike size={18} className="text-[#FF5900]" aria-hidden="true" />
        <span>طلبات توصيل سنجوب فولت</span>
      </h2>
      <p role="status" className="sr-only">
        {requests.length} طلبات فولت نشطة
      </p>
      {error && (
        <p role="alert" className="text-sm font-bold text-rose-800">
          {error}{' '}
          <button type="button" className="underline cursor-pointer" onClick={() => void refresh()}>
            إعادة المحاولة
          </button>
        </p>
      )}
      {requests.map((request) => (
        <VoltCourierCard key={request.id} request={request} refresh={refresh} />
      ))}
    </section>
  );
}

export function VoltAdminOperations({ onCoverage }: { onCoverage: () => void }) {
  const { requests, error, refresh } = useVoltRequests('admin', 'admin-workspace');
  return (
    <section className={card} aria-label="إدارة طلبات توصيل فولت">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-black text-[#0F172A]">طلبات توصيل سنجوب فولت</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} onClick={() => void refresh()}>
            تحديث الطلبات
          </button>
          <button type="button" className={secondary} onClick={onCoverage}>
            مناطق التغطية والخريطة
          </button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-bold text-rose-700">
          {error}
        </p>
      ) : !requests.length ? (
        <p className="text-sm text-[#64748B]">لا توجد طلبات توصيل فولت.</p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {requests.map((request) => (
            <li key={request.id} className="space-y-2 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-[#0F172A]">
                  {voltStages[request.state] ?? request.state}
                  {request.courierName && ` · ${request.courierName}`}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <RouteMetricsBadges pickup={request.pickup} destination={request.destination} />
                  {request.amount !== null && (
                    <span className="font-black tabular-nums text-[#08766b]">{voltMoney(request.amount)}</span>
                  )}
                </div>
              </div>
              <dl className="grid gap-2 sm:grid-cols-2">
                <RoutePoint label="الاستلام" point={request.pickup} />
                <RoutePoint label="التسليم" point={request.destination} />
              </dl>
              <p className="break-words text-xs text-[#64748B]">{request.description}</p>
              {request.orderNumber && <bdi className="text-xs font-bold">{request.orderNumber}</bdi>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
