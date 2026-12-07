import { useState } from 'react';
import { Bike, MapPin } from 'lucide-react';
import { useVoltRequests, voltApi, voltMoney, voltStages, type VoltPoint, type VoltRequest } from '../lib/voltDelivery';

const card = 'space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900';
const primary = 'min-h-11 rounded-xl bg-[#a83800] px-4 text-sm font-bold text-white disabled:opacity-50';
const secondary = 'min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-bold text-slate-800 disabled:opacity-50';

function RoutePoint({ label, point }: { label: string; point: VoltPoint }) {
  return <div className="flex items-start gap-2">
    <MapPin size={16} className="mt-0.5 shrink-0 text-[#a83800]" aria-hidden="true" />
    <div className="min-w-0"><dt className="font-bold">{label}</dt><dd className="break-words">{point.address}</dd>
      {point.latitude != null && point.longitude != null && <a className="inline-flex min-h-11 items-center text-[#a83800] underline" target="_blank" rel="noopener noreferrer"
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${point.latitude},${point.longitude}`)}`}>افتح على الخريطة</a>}
    </div>
  </div>;
}

function VoltCourierCard({ request, refresh }: { request: VoltRequest; refresh: () => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function act(action: string) {
    setBusy(true);
    setError('');
    try {
      await voltApi(action, { requestId: request.id, ...(action === 'quote' ? { amount: Number(amount) } : {}) });
      await refresh();
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  return <article className="space-y-2 border-t border-slate-200 pt-3">
    <p className="font-bold">{voltStages[request.state]}{request.amount !== null && ` · ${voltMoney(request.amount)}`}</p>
    <dl className="grid gap-3 text-sm">
      <RoutePoint label="الاستلام" point={request.pickup} />
      <RoutePoint label="التسليم" point={request.destination} />
    </dl>
    <p className="break-words text-sm">{request.description}</p>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {request.state === 'requested' ? <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void act('quote'); }}>
      <label className="grid gap-1 text-sm">السعر بالجنيه
        <input className="min-h-11 w-28 rounded-xl border border-slate-300 px-2" required type="number" min={1} max={10000} step="0.01"
          value={amount} onChange={event => setAmount(event.target.value)} />
      </label>
      <button className={primary} disabled={busy} type="submit">أرسل عرض السعر</button>
      <button className={secondary} disabled={busy} type="button" onClick={() => void act('decline')}>اعتذر</button>
    </form> : request.state === 'ready' || request.state === 'with_courier' ? <button className={primary} disabled={busy} type="button"
      onClick={() => void act(request.state === 'ready' ? 'picked-up' : 'delivered')}>
      {request.state === 'ready' ? 'تم الاستلام' : 'تم التسليم'}
    </button> : null}
  </article>;
}

export function VoltCourierOperations({ courierId }: { courierId: string }) {
  const { requests, error, refresh } = useVoltRequests('courier', courierId);
  if (!requests.length && !error) return null;
  return <section className={card} aria-label="طلبات توصيل سنجوب فولت">
    <h2 className="flex items-center gap-2 font-bold"><Bike size={18} aria-hidden="true" /> طلبات توصيل سنجوب فولت</h2>
    <p role="status" className="sr-only">{requests.length} طلبات فولت نشطة</p>
    {error && <p role="alert" className="text-sm text-red-800">{error} <button type="button" className="underline" onClick={() => void refresh()}>إعادة المحاولة</button></p>}
    {requests.map(request => <VoltCourierCard key={request.id} request={request} refresh={refresh} />)}
  </section>;
}

export function VoltAdminOperations({ onCoverage }: { onCoverage: () => void }) {
  const { requests, error, refresh } = useVoltRequests('admin', 'admin-workspace');
  return <section className={card} aria-label="إدارة طلبات توصيل فولت">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">طلبات توصيل سنجوب فولت</h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary} onClick={() => void refresh()}>تحديث الطلبات</button>
        <button type="button" className={secondary} onClick={onCoverage}>مناطق التغطية والخريطة</button>
      </div>
    </div>
    {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : !requests.length ? <p className="text-sm text-slate-600">لا توجد طلبات توصيل فولت.</p> : (
      <ul className="divide-y divide-slate-200">
        {requests.map(request => <li key={request.id} className="space-y-1 py-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2 font-bold"><span>{voltStages[request.state] ?? request.state}{request.courierName && ` · ${request.courierName}`}</span>
            {request.amount !== null && <span>{voltMoney(request.amount)}</span>}</div>
          <dl className="grid gap-2 sm:grid-cols-2">
            <RoutePoint label="الاستلام" point={request.pickup} />
            <RoutePoint label="التسليم" point={request.destination} />
          </dl>
          <p className="break-words text-slate-600">{request.description}</p>
          {request.orderNumber && <bdi>{request.orderNumber}</bdi>}
        </li>)}
      </ul>
    )}
  </section>;
}
