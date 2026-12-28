import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { FileSpreadsheet, RefreshCw, Users } from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';
import { formatEGP } from '../utils/orderCalculations';
import { customerMessage } from '../utils/customerMessage';

type Step = { id: string; name: string; at: string } | null;
export type StaffOrderRow = {
  orderId: string; orderNumber: string; createdAt: string; amount: number;
  acceptedBy: Step; readyBy: Step; handedOverBy: Step; requestedBy?: Step;
  courierRequests: number; courierName: string; prepMinutes: number | null;
};
export type StaffRow = {
  actorId: string; name: string; accepted: number; ready: number; handedOver: number;
  courierRequests: number; orders: number; amount: number; avgPrepMinutes: number | null;
};
type Report = { orders: StaffOrderRow[]; staff: StaffRow[]; totals: { orders: number; amount: number } };
type Period = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

const periods: [Period, string][] = [
  ['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['custom', 'فترة محددة'],
];

/** Local day boundaries of a period; the custom one runs from the start of `from` to the end of `to`. */
export function staffReportRange(period: Period, now = new Date(), from = '', to = '') {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = day(now);
  const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  switch (period) {
    case 'yesterday': return { from: addDays(today, -1), to: today };
    case 'week': return { from: addDays(today, -6), to: addDays(today, 1) };
    case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: addDays(today, 1) };
    case 'custom': {
      const start = from ? new Date(from + 'T00:00:00') : today;
      const end = to ? addDays(new Date(to + 'T00:00:00'), 1) : addDays(start, 1);
      return { from: start, to: end };
    }
    default: return { from: today, to: addDays(today, 1) };
  }
}

const time = (at?: string) => at ? new Date(at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }) : '';
const date = (at?: string) => at ? new Date(at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric' }) : '';
const who = (step: Step) => step ? `${step.name} - ${time(step.at)}` : '-';

/** Exports the people and the orders of the report to one Excel file. */
export function exportStaffReport(report: Report, storeName: string, label: string) {
  const people = report.staff.map(p => ({
    'الموظف': p.name, 'طلبات': p.orders, 'استلم': p.accepted, 'جهّز': p.ready,
    'طلب مندوب': p.courierRequests, 'سلّم للمندوب': p.handedOver, 'قيمة الطلبات': p.amount,
    'متوسط التجهيز بالدقائق': p.avgPrepMinutes ?? '',
  }));
  const orders = report.orders.map(o => ({
    'رقم الطلب': o.orderNumber, 'التاريخ': new Date(o.createdAt).toLocaleString('ar-EG'), 'القيمة': o.amount,
    'استلمه': o.acceptedBy?.name || '', 'وقت الاستلام': time(o.acceptedBy?.at),
    'جهّزه': o.readyBy?.name || '', 'وقت الجاهزية': time(o.readyBy?.at),
    'سلّمه للمندوب': o.handedOverBy?.name || '', 'وقت التسليم': time(o.handedOverBy?.at),
    'المندوب': o.courierName, 'التجهيز بالدقائق': o.prepMinutes ?? '',
  }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(people), 'الموظفين');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(orders), 'الطلبات');
  XLSX.writeFile(book, `اداء-الموظفين-${storeName}-${label}.xlsx`.replace(/[\\/:*?"<>|\s]+/g, '-'));
}

/** "أداء الموظفين": who accepted, prepared and handed over each order, per person and per order. */
export function MerchantStaffReport({ storeId, storeName }: { storeId: string; storeName: string }) {
  const [period, setPeriod] = useState<Period>('today');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [actorId, setActorId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  const range = useMemo(() => staffReportRange(period, new Date(), customFrom, customTo), [period, customFrom, customTo]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    authenticatedApi('/api/operations', {
      action: 'staff-report', storeId, from: range.from.toISOString(), to: range.to.toISOString(),
    })
      .then((data: any) => { if (active) setReport(data as Report); })
      .catch((e: unknown) => { if (active) setError(customerMessage(e, 'تعذر تحميل تقرير الموظفين.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [storeId, range, revision]);

  const orders = useMemo(() => (report?.orders || []).filter(o => !actorId
    || [o.acceptedBy, o.readyBy, o.handedOverBy, o.requestedBy].some(s => s?.id === actorId)), [report, actorId]);
  const label = periods.find(([key]) => key === period)?.[1] || '';

  return (
    <section className="space-y-4" aria-label="أداء الموظفين" dir="rtl">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center"><Users size={18} /></div>
          <div>
            <h2 className="text-sm font-black text-slate-900">أداء الموظفين</h2>
            <p className="text-[11px] text-slate-500 font-bold">مين استلم وجهّز وسلّم كل طلب، وقيمة شغل كل موظف.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setRevision(r => r + 1)} className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> تحديث
          </button>
          <button type="button" disabled={!report?.orders.length} onClick={() => report && exportStaffReport(report, storeName, label)}
            className="h-9 px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40">
            <FileSpreadsheet size={14} /> تصدير Excel
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {periods.map(([key, text]) => (
          <button key={key} type="button" onClick={() => setPeriod(key)} aria-pressed={period === key}
            className={`h-8 px-3 rounded-full text-xs font-bold border ${period === key ? 'bg-orange-600 text-white border-orange-600' : 'bg-white text-slate-700 border-slate-200'}`}>
            {text}
          </button>
        ))}
        {period === 'custom' && (
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
            من <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} className="h-8 rounded-lg border border-slate-200 px-2" />
            إلى <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} className="h-8 rounded-lg border border-slate-200 px-2" />
          </span>
        )}
      </div>

      {error && <p role="alert" className="p-3 rounded-xl bg-rose-50 text-rose-800 text-xs font-bold">{error}</p>}
      {loading && !report && <p className="p-6 text-center text-xs font-bold text-slate-500">جارٍ التحميل…</p>}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-[11px] font-bold text-slate-500">عدد الطلبات</p>
              <p className="text-2xl font-black text-slate-900 tabular-nums">{report.totals.orders}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-[11px] font-bold text-slate-500">قيمة الطلبات</p>
              <p className="text-2xl font-black text-slate-900 tabular-nums">{formatEGP(report.totals.amount)}</p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold text-[11px]">
                <tr>
                  <th className="py-2.5 px-3">الموظف</th><th className="py-2.5 px-3">طلبات</th><th className="py-2.5 px-3">استلم</th>
                  <th className="py-2.5 px-3">جهّز</th><th className="py-2.5 px-3">طلب مندوب</th><th className="py-2.5 px-3">سلّم</th>
                  <th className="py-2.5 px-3">القيمة</th><th className="py-2.5 px-3">متوسط التجهيز</th>
                </tr>
              </thead>
              <tbody>
                {report.staff.length === 0 && (
                  <tr><td colSpan={8} className="py-6 text-center text-slate-500 font-bold">لا يوجد شغل مسجل في {label}.</td></tr>
                )}
                {report.staff.map(p => (
                  <tr key={p.actorId} onClick={() => setActorId(actorId === p.actorId ? '' : p.actorId)}
                    className={`border-t border-slate-100 cursor-pointer ${actorId === p.actorId ? 'bg-orange-50' : 'hover:bg-slate-50'}`}>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{p.name}</td>
                    <td className="py-2.5 px-3 tabular-nums font-black">{p.orders}</td>
                    <td className="py-2.5 px-3 tabular-nums">{p.accepted}</td>
                    <td className="py-2.5 px-3 tabular-nums">{p.ready}</td>
                    <td className="py-2.5 px-3 tabular-nums">{p.courierRequests}</td>
                    <td className="py-2.5 px-3 tabular-nums">{p.handedOver}</td>
                    <td className="py-2.5 px-3 tabular-nums font-bold text-emerald-700">{formatEGP(p.amount)}</td>
                    <td className="py-2.5 px-3 tabular-nums">{p.avgPrepMinutes == null ? '-' : `${Math.round(p.avgPrepMinutes)} د`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <div className="px-4 py-3 flex items-center justify-between">
              <h3 className="text-xs font-black text-slate-900">
                الطلبات ({orders.length}){actorId && ` - ${report.staff.find(p => p.actorId === actorId)?.name || ''}`}
              </h3>
              {actorId && <button type="button" onClick={() => setActorId('')} className="text-[11px] font-bold text-orange-600">كل الموظفين</button>}
            </div>
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold text-[11px]">
                <tr>
                  <th className="py-2.5 px-3">الطلب</th><th className="py-2.5 px-3">القيمة</th><th className="py-2.5 px-3">استلمه</th>
                  <th className="py-2.5 px-3">جهّزه</th><th className="py-2.5 px-3">سلّمه للمندوب</th><th className="py-2.5 px-3">المندوب</th>
                  <th className="py-2.5 px-3">التجهيز</th>
                </tr>
              </thead>
              <tbody>
                {orders.map(o => (
                  <tr key={o.orderId} className="border-t border-slate-100">
                    <td className="py-2.5 px-3 whitespace-nowrap"><span className="font-mono font-black" dir="ltr">#{o.orderNumber}</span> <span className="text-slate-500">{date(o.createdAt)} {time(o.createdAt)}</span></td>
                    <td className="py-2.5 px-3 tabular-nums font-bold whitespace-nowrap">{formatEGP(o.amount)}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{who(o.acceptedBy)}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{who(o.readyBy)}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{who(o.handedOverBy)}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{o.courierName || '-'}</td>
                    <td className="py-2.5 px-3 tabular-nums">{o.prepMinutes == null ? '-' : `${Math.round(o.prepMinutes)} د`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
