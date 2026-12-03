import { useEffect, useMemo, useState } from 'react';
import type { Order } from '../types';
import { operationsApi } from '../lib/operationsApi';
import { formatEGP } from '../utils/orderCalculations';
import { customerMessage } from '../utils/customerMessage';
import { matchStoreId } from '../utils/storeAssets';
import { cleanCustomerName } from '../utils/sanitizeName';
import { Users, ShoppingBag, RefreshCw, AlertCircle, Search, X, Phone } from 'lucide-react';

export function MerchantRecords({
  kind,
  storeId,
  orders = [],
}: {
  kind: 'customers' | 'payments';
  storeId: string;
  orders?: Order[];
}) {
  const [items, setItems] = useState<any[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [loyaltyFilter, setLoyaltyFilter] = useState<'all' | 'loyal' | 'new'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setItems([]);
    setCursor(null);

    operationsApi('operations', { action: 'store-' + kind, storeId })
      .then((r) => {
        if (active) {
          setItems(Array.isArray(r.items) ? r.items : []);
          setCursor(r.nextCursor || null);
        }
      })
      .catch((e) => {
        if (active) setError(customerMessage(e, 'تعذر تحميل السجلات.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [kind, storeId, revision]);

  async function more() {
    if (!cursor || loading) return;
    setLoading(true);
    setError('');
    try {
      const r = await operationsApi('operations', { action: 'store-' + kind, storeId, cursor });
      setItems((previous) => [...new Map([...previous, ...(r.items || [])].map((v) => [v.id, v])).values()]);
      setCursor(r.nextCursor || null);
    } catch (e) {
      setError(customerMessage(e, 'تعذر تحميل المزيد.'));
    } finally {
      setLoading(false);
    }
  }

  const fallbackCustomers = useMemo(() => {
    const map = new Map<string, any>();
    for (const o of orders) {
      const belongs =
        matchStoreId(o.storeId, storeId) ||
        (Array.isArray(o.storeIds) && o.storeIds.some((sid) => matchStoreId(sid, storeId)));
      if (!belongs) continue;
      const name = cleanCustomerName(o.profileName, o.phone);
      const phone = o.phone || '';
      const key = o.profileId || phone || name || o.id;
      const ordItem = {
        id: o.id,
        orderNumber: o.orderNumber || o.id.slice(-6),
        amount: Number(o.total || o.subtotal || 0),
        createdAt: o.createdAt || '',
        status: o.orderStatus || 'received',
        courierName: o.courierName || '',
      };
      const cur = map.get(key);
      if (!cur) {
        map.set(key, {
          id: key,
          name,
          phone,
          area: o.ministry || o.deliveryAddress || '',
          orderIds: [ordItem.orderNumber],
          orderCount: 1,
          totalSpent: ordItem.amount,
          lastOrderAt: ordItem.createdAt,
          orders: [ordItem],
        });
      } else {
        if (!cur.phone && phone) cur.phone = phone;
        cur.orderIds.push(ordItem.orderNumber);
        cur.orderCount += 1;
        cur.totalSpent += ordItem.amount;
        cur.orders.push(ordItem);
        if (ordItem.createdAt && (!cur.lastOrderAt || ordItem.createdAt > cur.lastOrderAt)) {
          cur.lastOrderAt = ordItem.createdAt;
        }
      }
    }
    return Array.from(map.values());
  }, [orders, storeId]);

  const effectiveItems = items.length > 0 ? items : fallbackCustomers;

  const totalCustomers = effectiveItems.length;
  const loyalCustomers = effectiveItems.filter((c) => (c.orderCount || c.orderIds?.length || 0) >= 2).length;
  const totalOrdersCount = effectiveItems.reduce((sum, c) => sum + (c.orderCount || c.orderIds?.length || 1), 0);
  const totalSpend = effectiveItems.reduce((sum, c) => sum + (Number(c.totalSpent) || 0), 0);
  const avgOrderValue = totalOrdersCount > 0 ? totalSpend / totalOrdersCount : 0;

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return effectiveItems.filter((item) => {
      const count = item.orderCount || item.orderIds?.length || 1;
      if (loyaltyFilter === 'loyal' && count < 2) return false;
      if (loyaltyFilter === 'new' && count >= 2) return false;
      if (q) {
        const nameMatch = String(item.name || '').toLowerCase().includes(q);
        const phoneMatch = String(item.phone || '').toLowerCase().includes(q);
        const orderMatch = Array.isArray(item.orders)
          ? item.orders.some((o: any) => String(o.orderNumber || o.id).toLowerCase().includes(q))
          : Array.isArray(item.orderIds) && item.orderIds.some((oid: string) => String(oid).toLowerCase().includes(q));
        if (!nameMatch && !phoneMatch && !orderMatch) return false;
      }
      return true;
    });
  }, [effectiveItems, loyaltyFilter, searchQuery]);

  return (
    <section className="space-y-3.5 animate-in fade-in duration-200" aria-label="عملاء المتجر" dir="rtl">
      {/* ── Header & KPI Strip ── */}
      <div className="bg-white rounded-2xl p-3.5 border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FF5900] text-white flex items-center justify-center shrink-0">
              <Users size={17} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 font-['Cairo']">
                سجل عملاء المتجر
              </h2>
              <p className="text-[11px] text-slate-500">
                سجل العملاء المرتبطين بطلبات المتجر مع أرقام التواصل ومؤشرات الولاء والفواتير
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRevision((v) => v + 1)}
            disabled={loading}
            className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>تحديث</span>
          </button>
        </div>

        {!loading && effectiveItems.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-500 block">إجمالي العملاء</span>
              <strong className="text-base font-black text-slate-900 font-mono tabular-nums mt-0.5 block">{totalCustomers}</strong>
            </div>
            <div className="p-2.5 bg-amber-50/70 rounded-xl border border-amber-200/80">
              <span className="text-[10px] font-bold text-amber-800 block">عملاء دائمون (2+)</span>
              <strong className="text-base font-black text-amber-900 font-mono tabular-nums mt-0.5 block">{loyalCustomers}</strong>
            </div>
            <div className="p-2.5 bg-emerald-50/60 rounded-xl border border-emerald-200/80">
              <span className="text-[10px] font-bold text-emerald-800 block">إجمالي المشتريات</span>
              <strong className="text-base font-black text-emerald-700 font-mono tabular-nums mt-0.5 block">{formatEGP(totalSpend)}</strong>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/80">
              <span className="text-[10px] font-bold text-slate-500 block">متوسط الفاتورة</span>
              <strong className="text-base font-black text-slate-900 font-mono tabular-nums mt-0.5 block">{formatEGP(avgOrderValue)}</strong>
            </div>
          </div>
        )}
      </div>

      {/* ── Search & Loyalty Filter Bar ── */}
      {!loading && !error && effectiveItems.length > 0 && (
        <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="relative w-full sm:w-64">
            <Search size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="بحث باسم العميل أو رقم الفاتورة…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-8 pr-8 pl-7 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#FF5900]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setLoyaltyFilter('all')}
              className={`h-8 px-2.5 rounded-lg font-bold cursor-pointer ${
                loyaltyFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              الكل ({totalCustomers})
            </button>
            <button
              type="button"
              onClick={() => setLoyaltyFilter('loyal')}
              className={`h-8 px-2.5 rounded-lg font-bold cursor-pointer ${
                loyaltyFilter === 'loyal' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
              }`}
            >
              دائمون ({loyalCustomers})
            </button>
            <button
              type="button"
              onClick={() => setLoyaltyFilter('new')}
              className={`h-8 px-2.5 rounded-lg font-bold cursor-pointer ${
                loyaltyFilter === 'new' ? 'bg-slate-700 text-white' : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              جدد ({Math.max(0, totalCustomers - loyalCustomers)})
            </button>
          </div>
        </div>
      )}

      {/* ── States ── */}
      {loading && (
        <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
          <RefreshCw size={22} className="animate-spin text-[#FF5900] mx-auto" />
          <p className="text-xs font-bold text-slate-600">جارٍ تحميل بيانات العملاء…</p>
        </div>
      )}

      {error && !loading && (
        <div className="p-4 bg-rose-50 text-rose-800 rounded-2xl border border-rose-200 flex items-center justify-between gap-3 text-xs font-bold">
          <span className="flex items-center gap-2"><AlertCircle size={16} />{error}</span>
          <button type="button" onClick={() => setRevision((v) => v + 1)} className="px-3 py-1 bg-white rounded-lg border border-rose-300 cursor-pointer">
            إعادة المحاولة
          </button>
        </div>
      )}

      {!loading && !error && filteredCustomers.length === 0 && (
        <div className="p-10 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
          <Users size={28} className="mx-auto text-slate-400" />
          <h3 className="text-sm font-black text-slate-800">
            {effectiveItems.length === 0 ? 'لا توجد طلبات عملاء مسجلة لهذا المتجر بعد' : 'لا توجد نتائج مطابقة'}
          </h3>
          <p className="text-xs text-slate-500">يظهر العملاء تلقائياً بمجرد تسجيل طلبات على متجرك.</p>
        </div>
      )}

      {/* ── Clean Scannable Customers Table ── */}
      {!loading && !error && filteredCustomers.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
                <tr>
                  <th className="py-2.5 px-3">العميل</th>
                  <th className="py-2.5 px-3">الهاتف</th>
                  <th className="py-2.5 px-3">التصنيف</th>
                  <th className="py-2.5 px-3">الطلبات</th>
                  <th className="py-2.5 px-3">إجمالي المشتريات</th>
                  <th className="py-2.5 px-3">متوسط الفاتورة</th>
                  <th className="py-2.5 px-3">آخر طلب</th>
                  <th className="py-2.5 px-3 text-center">الفواتير</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((item) => {
                  const count = item.orderCount || item.orderIds?.length || 1;
                  const isLoyal = count >= 2;
                  const spent = Number(item.totalSpent) || 0;
                  const aov = count > 0 ? spent / count : 0;
                  const isExpanded = expandedId === item.id;
                  const ordersList = Array.isArray(item.orders) ? item.orders : [];
                  return (
                    <>
                      <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="w-8 h-8 rounded-lg bg-orange-100 text-orange-800 flex items-center justify-center text-xs font-black shrink-0">
                              {item.name ? item.name.trim().slice(0, 2) : 'ع'}
                            </span>
                            <div className="min-w-0">
                              <span className="font-bold text-slate-900 truncate max-w-[180px] block">{item.name || 'عميل سنجوب'}</span>
                              {item.area && <span className="text-[10px] text-slate-400 truncate max-w-[180px] block">{item.area}</span>}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {item.phone ? (
                            <a href={`tel:${item.phone}`} dir="ltr" className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-slate-700 hover:text-[#FF5900]">
                              <Phone size={11} className="text-emerald-600" />
                              <span>{item.phone}</span>
                            </a>
                          ) : (
                            <span className="text-slate-400 text-[11px]">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                            isLoyal
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}>
                            {isLoyal ? 'عميل دائم' : 'طلب أول'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {count} طلب
                        </td>
                        <td className="py-2.5 px-3 font-mono font-black text-emerald-700 tabular-nums whitespace-nowrap">
                          {spent > 0 ? formatEGP(spent) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-700 tabular-nums whitespace-nowrap">
                          {aov > 0 ? formatEGP(aov) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {item.lastOrderAt ? new Date(item.lastOrderAt).toLocaleDateString('ar-EG') : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : item.id)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShoppingBag size={12} className="text-[#FF5900]" />
                            <span>{ordersList.length || (item.orderIds?.length ?? count)} فاتورة</span>
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={8} className="p-3">
                            {ordersList.length > 0 ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {ordersList.map((ord: any) => (
                                  <div key={ord.id} className="p-2 bg-white rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                                    <div>
                                      <strong className="font-mono text-slate-900" dir="ltr">#{ord.orderNumber}</strong>
                                      <span className="block text-[10px] text-slate-500">
                                        {ord.createdAt ? new Date(ord.createdAt).toLocaleDateString('ar-EG') : ''}
                                        {ord.courierName ? ` · الكابتن: ${ord.courierName}` : ''}
                                      </span>
                                    </div>
                                    <strong className="font-mono font-black text-emerald-700">{formatEGP(ord.amount)}</strong>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {(item.orderIds || []).map((oid: string) => (
                                  <span key={oid} className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-[10.5px] font-mono font-bold text-slate-700">
                                    #{String(oid).slice(-6)}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {cursor && (
        <div className="text-center pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void more()}
            className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            تحميل المزيد من السجلات
          </button>
        </div>
      )}
    </section>
  );
}
export default MerchantRecords;
