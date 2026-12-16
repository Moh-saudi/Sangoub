import { useCallback, useEffect, useState } from 'react';
import { Clock, PackageCheck, RotateCw, Wallet } from 'lucide-react';
import { authenticatedApi } from '../../lib/authenticatedApi';

type Bucket = { count: number; cash: number; fees: number; averageMinutes: number | null };
type Trip = {
  id: string;
  orderNumber: string;
  storeName: string;
  deliveredAt: string;
  day: string;
  total: number;
  cash: number;
  fee: number;
  paymentMethod: string;
  minutes: number | null;
};
export type CourierEarningsData = {
  today: Bucket;
  yesterday: Bucket;
  week: Bucket;
  month?: Bucket;
  days: { today: string; yesterday: string; weekStart: string; monthStart?: string };
  trips: Trip[];
};

const money = (value: number) =>
  `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(value)} ج.م`;
const count = (value: number) => new Intl.NumberFormat('ar-EG').format(value);
const time = (value: string) =>
  new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
const dayLabel = (value: string, days: CourierEarningsData['days']) =>
  value === days.today
    ? 'اليوم'
    : value === days.yesterday
    ? 'أمس'
    : new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${value}T12:00:00Z`));

const paymentLabel: Record<string, string> = { cash: 'كاش', instapay: 'إنستاباي', card: 'بطاقة', wallet: 'محفظة' };

/** Delivered-order totals for the signed-in courier, read from the server. */
export function useCourierEarnings(enabled = true) {
  const [data, setData] = useState<CourierEarningsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setData(await authenticatedApi('/api/operations', { action: 'courier-earnings' }));
      setError('');
    } catch (cause) {
      setError((cause as Error).message || 'تعذر تحميل الأرباح.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);
  return { data, loading, error, refresh };
}

type Period = 'today' | 'yesterday' | 'week' | 'month';
const periods: [Period, string][] = [['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'آخر ٧ أيام'], ['month', 'آخر ٣٠ يوم']];

export function CourierEarnings({ earnings }: { earnings: ReturnType<typeof useCourierEarnings> }) {
  const [period, setPeriod] = useState<Period>('today');
  const { data, loading, error, refresh } = earnings;
  const bucket = data?.[period];
  const trips = data
    ? data.trips.filter((trip) =>
        period === 'today' ? trip.day === data.days.today : period === 'yesterday' ? trip.day === data.days.yesterday : period === 'week' ? trip.day >= data.days.weekStart : true,
      )
    : [];
  const groups = trips.reduce<Record<string, Trip[]>>((acc, trip) => {
    (acc[trip.day] ||= []).push(trip);
    return acc;
  }, {});

  return (
    <section className="space-y-4" aria-label="أرباحي">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-lg font-black text-slate-900">أرباحي</h2>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
        >
          <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-2xl" role="group" aria-label="الفترة">
        {periods.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={period === value}
            onClick={() => setPeriod(value)}
            className={`h-10 rounded-xl text-sm font-bold transition-colors cursor-pointer ${
              period === value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">
          {error}
        </p>
      )}

      {!data && loading && <p className="text-center text-sm text-slate-500 py-8">جارٍ تحميل الأرباح…</p>}

      {bucket && (
        <>
          <div className="rounded-3xl bg-[#10213f] text-white p-5">
            <p className="text-sm text-white/70">كاش مطلوب توريده</p>
            <p className="mt-1 text-3xl font-black tabular-nums">{money(bucket.cash)}</p>
            <p className="mt-1 text-xs text-white/60">قيمة الطلبات النقدية التي حصّلتها من العملاء</p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Stat icon={<PackageCheck className="w-4 h-4" />} label="توصيلات" value={count(bucket.count)} />
            <Stat icon={<Wallet className="w-4 h-4" />} label="رسوم التوصيل" value={money(bucket.fees)} />
            <Stat
              icon={<Clock className="w-4 h-4" />}
              label="متوسط التوصيل"
              value={bucket.averageMinutes === null ? '—' : `${count(bucket.averageMinutes)} د`}
            />
          </div>

          <div className="space-y-3">
            <h3 className="px-1 text-sm font-black text-slate-900">التوصيلات</h3>
            {!trips.length ? (
              <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
                لا توجد توصيلات مكتملة في هذه الفترة.
              </p>
            ) : (
              Object.entries(groups).map(([day, rows]) => (
                <div key={day} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  {(period === 'week' || period === 'month') && (
                    <p className="px-4 py-2 bg-slate-50 border-b border-slate-100 text-xs font-bold text-slate-600">
                      {dayLabel(day, data!.days)}، {count(rows.length)} توصيلات
                    </p>
                  )}
                  <ul className="divide-y divide-slate-100">
                    {rows.map((trip) => (
                      <li key={trip.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">{trip.storeName || 'طلب توصيل'}</p>
                          <p className="flex flex-wrap gap-x-3 text-xs text-slate-500">
                            <bdi>#{String(trip.orderNumber).slice(-6)}</bdi>
                            <span>{time(trip.deliveredAt)}</span>
                            {trip.minutes !== null && <span>استغرق {count(trip.minutes)} دقيقة</span>}
                          </p>
                        </div>
                        <div className="text-left shrink-0">
                          <p className="text-sm font-black tabular-nums text-slate-900">{money(trip.total)}</p>
                          <p className={`text-xs font-bold ${trip.cash ? 'text-amber-700' : 'text-slate-500'}`}>
                            {trip.cash ? 'كاش محصّل' : paymentLabel[trip.paymentMethod] || 'مدفوع'}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3">
      <div className="flex items-center gap-1.5 text-slate-500">
        {icon}
        <span className="text-[11px] font-bold">{label}</span>
      </div>
      <p className="mt-1.5 text-base font-black tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

