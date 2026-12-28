import React, { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  RefreshCw,
  Download,
  Printer,
  Search,
  CheckCircle2,
  CreditCard,
  Banknote,
  Smartphone,
  FileSpreadsheet,
  Calendar,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import type { Order, Store } from '../types';
import { operationsApi } from '../lib/operationsApi';
import { authenticatedApi } from '../lib/authenticatedApi';
import { adminApi } from '../lib/adminApi';
import { formatEGP } from '../utils/orderCalculations';
import { matchStoreId } from '../utils/storeAssets';
import { customerMessage } from '../utils/customerMessage';
import { cleanCustomerName } from '../utils/sanitizeName';

export interface MerchantPaymentsStatementProps {
  store: Store;
  orders: Order[];
  commissionRatePercent: number;
}

type PeriodFilter = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'date';
type PaymentFilter = 'all' | 'cash' | 'instapay' | 'card' | 'vodafone_cash';
type StatementTab = 'ledger' | 'settlements';

export function MerchantPaymentsStatement({
  store,
  orders,
  commissionRatePercent,
}: MerchantPaymentsStatementProps) {
  const [settlements, setSettlements] = useState<any[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [customDate, setCustomDate] = useState<string>('');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<StatementTab>('ledger');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [batchReference, setBatchReference] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);
  const [settleNotice, setSettleNotice] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [pendingRequests, setPendingRequests] = useState<any[]>(() => {
    try {
      const raw = localStorage.getItem(`sangoub_pending_settlements_${store.id}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    operationsApi('operations', { action: 'store-payments', storeId: store.id })
      .then((r) => {
        if (!active) return;
        setSettlements(Array.isArray(r?.items) ? r.items : []);
        setCursor(r?.nextCursor || null);
      })
      .catch((e) => {
        if (active) setError(customerMessage(e, 'تعذر تحميل سجل التسويات.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [store.id, revision]);

  const loadMoreSettlements = async () => {
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const r = await operationsApi('operations', { action: 'store-payments', storeId: store.id, cursor });
      setSettlements((prev) => [...new Map([...prev, ...(r?.items || [])].map((v) => [v.id, v])).values()]);
      setCursor(r?.nextCursor || null);
    } catch (e) {
      setError(customerMessage(e, 'تعذر تحميل المزيد من التسويات.'));
    } finally {
      setLoading(false);
    }
  };

  const rate = Math.max(0, Math.min(100, Number(commissionRatePercent) || 0)) / 100;

  // Scope to delivered orders for this store
  const storeDeliveredOrders = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86400000;
    const sevenDaysAgo = startOfToday - 6 * 86400000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    return orders
      .filter((o) => {
        if (o.orderStatus !== 'delivered') return false;
        const belongsToStore =
          matchStoreId(o.storeId, store.id) ||
          (Array.isArray(o.storeIds) && o.storeIds.some((sid) => matchStoreId(sid, store.id)));
        if (!belongsToStore) return false;

        const d = new Date(o.deliveredAt || o.updatedAt || o.createdAt);
        const ts = d.getTime();
        if (period === 'today' && ts < startOfToday) return false;
        if (period === 'yesterday' && (ts < startOfYesterday || ts >= startOfToday)) return false;
        if (period === 'week' && ts < sevenDaysAgo) return false;
        if (period === 'month' && ts < startOfMonth) return false;
        if (period === 'date' && customDate) {
          const isoDay = new Date(ts - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
          if (isoDay !== customDate) return false;
        }
        return true;
      })
      .sort((a, b) =>
        String(b.deliveredAt || b.createdAt).localeCompare(String(a.deliveredAt || a.createdAt))
      );
  }, [orders, store.id, period, customDate]);

  const settledOrderIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of settlements) {
      for (const oid of (s.orderIds || s.order_ids || [])) set.add(oid);
    }
    return set;
  }, [settlements]);

  const pendingRequestedOrderIds = useMemo(() => {
    const set = new Set<string>();
    for (const req of pendingRequests) {
      for (const oid of (req.orderIds || [])) set.add(oid);
    }
    return set;
  }, [pendingRequests]);

  // Who prepared and handed over each order, from the store's work log.
  const [staffByOrder, setStaffByOrder] = useState<Record<string, any>>({});
  const staffOrderKey = storeDeliveredOrders.slice(0, 500).map((o) => o.id).join(',');
  useEffect(() => {
    if (!staffOrderKey) return;
    let active = true;
    authenticatedApi('/api/operations', { action: 'staff-orders', storeId: store.id, orderIds: staffOrderKey.split(',') })
      .then((r: any) => { if (active) setStaffByOrder(r?.orders || {}); })
      .catch(() => { /* the statement stays usable without the staff column */ });
    return () => { active = false; };
  }, [store.id, staffOrderKey]);
  const staffText = (orderId: string) => {
    const row = staffByOrder[orderId];
    if (!row) return '';
    return [
      row.readyBy ? `جهّزه ${row.readyBy.name}` : row.acceptedBy ? `استلمه ${row.acceptedBy.name}` : '',
      row.handedOverBy ? `سلّمه ${row.handedOverBy.name}` : '',
    ].filter(Boolean).join(' - ');
  };

  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return storeDeliveredOrders.filter((o) => {
      if (paymentFilter !== 'all') {
        const pm = (o.paymentMethod || 'cash').toLowerCase();
        if (paymentFilter === 'card') {
          if (!['card', 'geidea', 'wallet'].includes(pm)) return false;
        } else if (pm !== paymentFilter) {
          return false;
        }
      }
      if (q) {
        const orderNum = String(o.orderNumber || o.id).toLowerCase();
        const cust = cleanCustomerName(o.profileName, o.phone).toLowerCase();
        if (!orderNum.includes(q) && !cust.includes(q)) return false;
      }
      return true;
    });
  }, [storeDeliveredOrders, paymentFilter, searchQuery]);

  const financials = useMemo(() => {
    let gross = 0;
    let cashTotal = 0;
    let cashCount = 0;
    let instapayTotal = 0;
    let instapayCount = 0;
    let cardTotal = 0;
    let cardCount = 0;

    for (const o of filteredLedger) {
      const amt = Number(o.subtotal || o.total || 0);
      gross += amt;
      const pm = (o.paymentMethod || 'cash').toLowerCase();
      if (pm === 'cash') {
        cashTotal += amt;
        cashCount += 1;
      } else if (pm === 'instapay') {
        instapayTotal += amt;
        instapayCount += 1;
      } else {
        cardTotal += amt;
        cardCount += 1;
      }
    }

    const commission = Math.round(gross * rate * 100) / 100;
    const net = Math.round((gross - commission) * 100) / 100;
    const settledNet = settlements.reduce((s, item) => s + (Number(item.net) || 0), 0);
    const remainingDue = Math.max(0, Math.round((net - settledNet) * 100) / 100);

    return {
      gross,
      commission,
      net,
      settledNet,
      remainingDue,
      cashTotal,
      cashCount,
      instapayTotal,
      instapayCount,
      cardTotal,
      cardCount,
    };
  }, [filteredLedger, rate, settlements]);

  const paymentLabel = (pm?: string) => {
    switch ((pm || 'cash').toLowerCase()) {
      case 'cash':
        return { text: 'كاش', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'instapay':
        return { text: 'إنستا باي', cls: 'bg-purple-50 text-purple-800 border-purple-200' };
      case 'vodafone_cash':
        return { text: 'فودافون كاش', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
      default:
        return { text: 'بطاقة بنكية', cls: 'bg-blue-50 text-blue-800 border-blue-200' };
    }
  };

  const handleExportCsv = () => {
    const header = ['رقم الطلب', 'التاريخ', 'العميل', 'الموظف', 'وسيلة الدفع', 'الإجمالي', 'عمولة المنصة', 'الصافي للمتجر'];
    const rows = filteredLedger.map((o) => {
      const amt = Number(o.subtotal || o.total || 0);
      const comm = Math.round(amt * rate * 100) / 100;
      const net = Math.round((amt - comm) * 100) / 100;
      const dateStr = new Date(o.deliveredAt || o.createdAt).toLocaleString('ar-EG');
      return [
        `#${o.orderNumber || o.id}`,
        dateStr,
        cleanCustomerName(o.profileName, o.phone),
        staffText(o.id),
        paymentLabel(o.paymentMethod).text,
        amt.toFixed(2),
        comm.toFixed(2),
        net.toFixed(2),
      ];
    });
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statement-${store.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const unsettledInView = useMemo(
    () =>
      filteredLedger.filter(
        (o) => !settledOrderIds.has(o.id) && !pendingRequestedOrderIds.has(o.id)
      ),
    [filteredLedger, settledOrderIds, pendingRequestedOrderIds]
  );

  const selectedSummary = useMemo(() => {
    const selectedSet = new Set(selectedOrderIds);
    const chosen = filteredLedger.filter((o) => selectedSet.has(o.id));
    const gross = chosen.reduce((s, o) => s + Number(o.subtotal || o.total || 0), 0);
    const commission = Math.round(gross * rate * 100) / 100;
    const net = Math.round((gross - commission) * 100) / 100;
    return { count: chosen.length, gross, commission, net };
  }, [filteredLedger, selectedOrderIds, rate]);

  const toggleSelectOrder = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const toggleSelectAllUnsettled = () => {
    const viewIds = unsettledInView.map((o) => o.id);
    const allSelected = viewIds.length > 0 && viewIds.every((id) => selectedOrderIds.includes(id));
    if (allSelected) {
      const viewSet = new Set(viewIds);
      setSelectedOrderIds((prev) => prev.filter((id) => !viewSet.has(id)));
    } else {
      setSelectedOrderIds(Array.from(new Set([...selectedOrderIds, ...viewIds])).slice(0, 100));
    }
  };

  const handleBatchSettlement = async () => {
    if (settleBusy || selectedOrderIds.length === 0) return;
    const targetIds = selectedOrderIds.slice(0, 100);
    const dateTag = customDate || new Date().toISOString().slice(0, 10);
    const refText = batchReference.trim() || `DAILY-${dateTag}`;
    setSettleBusy(true);
    setSettleNotice(null);
    try {
      const preview = await adminApi('data', {
        action: 'settlement-preview',
        storeId: store.id,
        orderIds: targetIds,
      });
      await adminApi('data', {
        action: 'settlement-save',
        id: crypto.randomUUID(),
        storeId: store.id,
        orderIds: targetIds,
        quoteHash: preview.quoteHash,
        reference: refText,
      });
      setSelectedOrderIds([]);
      setBatchReference('');
      setRevision((v) => v + 1);
      setSettleNotice({
        text: `تمت تسوية واعتماد ${targetIds.length} فاتورة بنجاح (المرجع: ${refText}).`,
        type: 'success',
      });
    } catch (err: any) {
      if (err?.status === 403) {
        const req = {
          id: `REQ-${Date.now()}`,
          storeId: store.id,
          orderIds: targetIds,
          orderCount: targetIds.length,
          gross: selectedSummary.gross,
          commission: selectedSummary.commission,
          net: selectedSummary.net,
          reference: refText,
          dateLabel: dateTag,
          createdAt: new Date().toISOString(),
        };
        const nextReqs = [req, ...pendingRequests];
        setPendingRequests(nextReqs);
        try {
          localStorage.setItem(`sangoub_pending_settlements_${store.id}`, JSON.stringify(nextReqs));
        } catch {}
        setSelectedOrderIds([]);
        setBatchReference('');
        setSettleNotice({
          text: `تم تسجيل طلب تسوية لـ ${targetIds.length} فاتورة (${formatEGP(req.net)}) بانتظار موافقة الإدارة المركزية.`,
          type: 'success',
        });
      } else {
        setSettleNotice({
          text: err?.message || 'تعذر تنفيذ التسوية للمجموعة المحددة.',
          type: 'error',
        });
      }
    } finally {
      setSettleBusy(false);
    }
  };

  return (
    <section className="space-y-3.5 animate-in fade-in duration-200" aria-label="كشف الحساب والتسويات" dir="rtl">
      {/* ── 1. Compact Header & Controls ── */}
      <div className="bg-white rounded-2xl p-3.5 border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#FF5900] text-white flex items-center justify-center shrink-0">
              <Wallet size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-slate-900 font-['Cairo']">
                  كشف الحساب والتسويات
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold tabular-nums">
                  عمولة المنصة: {commissionRatePercent}%
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">{store.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap print:hidden">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLedger.length === 0}
              className="h-8 px-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Download size={13} />
              <span>تصدير CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={13} />
              <span>طباعة</span>
            </button>
            <button
              type="button"
              onClick={() => setRevision((v) => v + 1)}
              disabled={loading}
              className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        {/* ── 2. Financial Summary KPI Strip ── */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 block">إجمالي المبيعات</span>
            <strong className="text-sm sm:text-base font-black font-mono tabular-nums text-slate-900 mt-0.5 block">
              {formatEGP(financials.gross)}
            </strong>
          </div>
          <div className="p-2.5 rounded-xl bg-rose-50/60 border border-rose-200/70">
            <span className="text-[10px] font-bold text-rose-700 block">عمولة المنصة ({commissionRatePercent}%)</span>
            <strong className="text-sm sm:text-base font-black font-mono tabular-nums text-rose-700 mt-0.5 block">
              -{formatEGP(financials.commission)}
            </strong>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
            <span className="text-[10px] font-bold text-emerald-800 block">صافي مستحقات المتجر</span>
            <strong className="text-sm sm:text-base font-black font-mono tabular-nums text-emerald-700 mt-0.5 block">
              {formatEGP(financials.net)}
            </strong>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 block">تسويات معتمدة ({settlements.length})</span>
            <strong className="text-sm sm:text-base font-black font-mono tabular-nums text-slate-900 mt-0.5 block">
              {formatEGP(financials.settledNet)}
            </strong>
          </div>
          <div className="p-2.5 rounded-xl bg-orange-50/70 border border-orange-200/80 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-bold text-orange-800 block">متبقي للتسوية</span>
            <strong className="text-sm sm:text-base font-black font-mono tabular-nums text-[#FF5900] mt-0.5 block">
              {formatEGP(financials.remainingDue)}
            </strong>
          </div>
        </div>

        {/* ── 3. Payment Channels Breakdown ── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="px-3 py-2 rounded-xl bg-amber-50/50 border border-amber-200/70 flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold text-amber-900">
              <Banknote size={14} className="text-amber-700" />
              <span>كاش ({financials.cashCount})</span>
            </span>
            <strong className="font-mono font-black text-slate-900 tabular-nums">{formatEGP(financials.cashTotal)}</strong>
          </div>
          <div className="px-3 py-2 rounded-xl bg-purple-50/50 border border-purple-200/70 flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold text-purple-900">
              <Smartphone size={14} className="text-purple-700" />
              <span>إنستا باي ({financials.instapayCount})</span>
            </span>
            <strong className="font-mono font-black text-slate-900 tabular-nums">{formatEGP(financials.instapayTotal)}</strong>
          </div>
          <div className="px-3 py-2 rounded-xl bg-blue-50/50 border border-blue-200/70 flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold text-blue-900">
              <CreditCard size={14} className="text-blue-700" />
              <span>بطاقة / إلكتروني ({financials.cardCount})</span>
            </span>
            <strong className="font-mono font-black text-slate-900 tabular-nums">{formatEGP(financials.cardTotal)}</strong>
          </div>
        </div>
      </div>

      {/* ── 4. Sub-tabs & Filter Strip ── */}
      <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
          <button
            type="button"
            onClick={() => setActiveSubTab('ledger')}
            className={`h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
              activeSubTab === 'ledger' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet size={13} className={activeSubTab === 'ledger' ? 'text-[#FF5900]' : ''} />
            <span>حركات الطلبات ({filteredLedger.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('settlements')}
            className={`h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
              activeSubTab === 'settlements' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CheckCircle2 size={13} className={activeSubTab === 'settlements' ? 'text-emerald-600' : ''} />
            <span>التسويات المعتمدة ({settlements.length})</span>
          </button>
        </div>

        {activeSubTab === 'ledger' && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <div className="relative w-44">
              <Search size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="رقم الطلب أو العميل…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-8 pr-8 pl-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#FF5900]"
              />
            </div>

            <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-0.5 flex-wrap">
              {([
                ['all', 'الكل'],
                ['today', 'اليوم'],
                ['yesterday', 'أمس'],
                ['week', '7 أيام'],
                ['month', 'الشهر'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { setPeriod(key); setCustomDate(''); }}
                  className={`h-7 px-2 rounded-md text-[11px] font-bold cursor-pointer transition ${
                    period === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="date"
              aria-label="تاريخ يوم محدد"
              value={customDate}
              onChange={(e) => {
                const val = e.target.value;
                setCustomDate(val);
                setPeriod(val ? 'date' : 'all');
              }}
              className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono font-bold text-slate-700 focus:outline-none focus:border-[#FF5900]"
              title="اختيار يوم محدد للتسوية"
            />

            {unsettledInView.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllUnsettled}
                className="h-8 px-2.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 text-[11px] font-bold cursor-pointer"
              >
                تحديد غير المسوّاة ({unsettledInView.length})
              </button>
            )}

            <select
              aria-label="وسيلة الدفع"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as PaymentFilter)}
              className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">كل وسائل الدفع</option>
              <option value="cash">كاش</option>
              <option value="instapay">إنستا باي</option>
              <option value="card">بطاقة / إلكتروني</option>
            </select>
          </div>
        )}
      </div>

      {/* ── Batch Settlement Notice / Action Bar ── */}
      {settleNotice && (
        <div
          role="alert"
          className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            settleNotice.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{settleNotice.text}</span>
          <button type="button" onClick={() => setSettleNotice(null)} className="text-[11px] underline cursor-pointer">
            إغلاق
          </button>
        </div>
      )}

      {selectedOrderIds.length > 0 && activeSubTab === 'ledger' && (
        <div className="bg-slate-900 text-white rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <span className="px-2 py-0.5 rounded-md bg-[#FF5900] text-white font-black font-mono">
              {selectedSummary.count} فاتورة محددة
            </span>
            <span>الإجمالي: <strong className="font-mono">{formatEGP(selectedSummary.gross)}</strong></span>
            <span>العمولة: <strong className="font-mono text-rose-300">-{formatEGP(selectedSummary.commission)}</strong></span>
            <span>الصافي: <strong className="font-mono text-emerald-300">{formatEGP(selectedSummary.net)}</strong></span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={batchReference}
              onChange={(e) => setBatchReference(e.target.value)}
              placeholder={`مرجع الدفعة (مثال: DAILY-${customDate || new Date().toISOString().slice(0, 10)})`}
              className="h-8 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#FF5900] w-56"
            />
            <button
              type="button"
              disabled={settleBusy}
              onClick={() => void handleBatchSettlement()}
              className="h-8 px-3 rounded-lg bg-[#FF5900] hover:bg-[#e55000] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {settleBusy ? 'جارٍ التنفيذ…' : 'تسوية واعتماد المجموعة'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedOrderIds([])}
              className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* ── 5. Content Area ── */}
      {activeSubTab === 'ledger' ? (
        filteredLedger.length === 0 ? (
          <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 space-y-2">
            <Calendar size={26} className="mx-auto text-slate-400" />
            <h3 className="text-sm font-black text-slate-800">لا توجد حركات مبيعات مسلّمة في هذه الفترة</h3>
            <p className="text-xs text-slate-500">تظهر هنا تفاصيل كل طلب مكتمل التسليم مع عمولة المنصة وصافي المتجر.</p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 w-8 print:hidden">
                      <input
                        type="checkbox"
                        aria-label="تحديد كل الفواتير غير المسواة"
                        checked={unsettledInView.length > 0 && unsettledInView.every((o) => selectedOrderIds.includes(o.id))}
                        onChange={toggleSelectAllUnsettled}
                        className="rounded border-slate-300 text-[#FF5900] cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">رقم الطلب</th>
                    <th className="py-2.5 px-3">التاريخ</th>
                    <th className="py-2.5 px-3">العميل</th>
                    <th className="py-2.5 px-3">الموظف</th>
                    <th className="py-2.5 px-3">الدفع</th>
                    <th className="py-2.5 px-3">الإجمالي</th>
                    <th className="py-2.5 px-3">العمولة</th>
                    <th className="py-2.5 px-3">الصافي</th>
                    <th className="py-2.5 px-3">التسوية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLedger.map((o) => {
                    const amt = Number(o.subtotal || o.total || 0);
                    const comm = Math.round(amt * rate * 100) / 100;
                    const net = Math.round((amt - comm) * 100) / 100;
                    const pm = paymentLabel(o.paymentMethod);
                    const isSettled = settledOrderIds.has(o.id);
                    const isRequested = pendingRequestedOrderIds.has(o.id);
                    const isChecked = selectedOrderIds.includes(o.id);
                    return (
                      <tr key={o.id} className={`${isChecked ? 'bg-orange-50/50' : isSettled ? 'bg-emerald-50/30' : 'hover:bg-slate-50/80'} transition-colors`}>
                        <td className="py-2.5 px-3 print:hidden">
                          <input
                            type="checkbox"
                            disabled={isSettled || isRequested}
                            checked={isChecked}
                            onChange={() => toggleSelectOrder(o.id)}
                            className="rounded border-slate-300 text-[#FF5900] cursor-pointer disabled:opacity-40"
                          />
                        </td>
                        <td className="py-2.5 px-3 font-mono font-black text-slate-900" dir="ltr">
                          #{o.orderNumber || o.id.slice(-6)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                          {new Date(o.deliveredAt || o.createdAt).toLocaleDateString('ar-EG', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800 truncate max-w-[160px]">
                          {cleanCustomerName(o.profileName, o.phone)}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] font-bold text-slate-600 whitespace-nowrap">
                          {staffText(o.id) || '-'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${pm.cls}`}>
                            {pm.text}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatEGP(amt)}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-rose-600 tabular-nums whitespace-nowrap">
                          -{formatEGP(comm)}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-black text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatEGP(net)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {isSettled ? (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                              مسوّاة ✓
                            </span>
                          ) : isRequested ? (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
                              بانتظار الاعتماد
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              غير مسوّاة
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 font-black text-xs">
                  <tr>
                    <td className="print:hidden" />
                    <td colSpan={5} className="py-2.5 px-3 text-slate-700">
                      الإجمالي ({filteredLedger.length} طلب مكتمل)
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-900 tabular-nums">{formatEGP(financials.gross)}</td>
                    <td className="py-2.5 px-3 font-mono text-rose-700 tabular-nums">-{formatEGP(financials.commission)}</td>
                    <td className="py-2.5 px-3 font-mono text-emerald-700 tabular-nums">{formatEGP(financials.net)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {error && (
            <div className="p-4 bg-rose-50 text-rose-800 rounded-2xl border border-rose-200 flex items-center justify-between text-xs font-bold">
              <span className="flex items-center gap-2"><AlertCircle size={16} />{error}</span>
              <button type="button" onClick={() => setRevision((v) => v + 1)} className="px-3 py-1 bg-white rounded-lg border border-rose-300 cursor-pointer">
                إعادة المحاولة
              </button>
            </div>
          )}
          {loading ? (
            <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
              <RefreshCw size={22} className="animate-spin text-[#FF5900] mx-auto" />
              <p className="text-xs font-bold text-slate-600">جارٍ تحميل التسويات المعتمدة…</p>
            </div>
          ) : settlements.length === 0 ? (
            <div className="p-10 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
              <ShieldCheck size={28} className="mx-auto text-slate-400" />
              <h3 className="text-sm font-black text-slate-800">لا توجد تسويات معتمدة مسجلة بعد</h3>
              <p className="text-xs text-slate-500">تُضاف سجلات التسوية هنا فور اعتماد الدفعات المالية من الإدارة المركزية.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {settlements.map((item) => (
                <article key={item.id} className="p-4 bg-white rounded-2xl border border-slate-200 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black text-slate-900 font-mono">#{String(item.id).slice(-8)}</h4>
                      <span className="text-[10.5px] text-slate-500 block">{item.reference || 'تسوية مبيعات معتمدة'}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                      معتمدة ✓
                    </span>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 space-y-1 text-[11px]">
                    <div className="flex justify-between"><span className="text-slate-500 font-bold">الإجمالي:</span><strong className="font-mono font-black">{formatEGP(item.gross)}</strong></div>
                    <div className="flex justify-between"><span className="text-slate-500 font-bold">العمولة:</span><strong className="font-mono font-black text-rose-600">-{formatEGP(item.commission)}</strong></div>
                    <div className="flex justify-between pt-1 border-t border-slate-200"><span className="text-emerald-800 font-black">الصافي:</span><strong className="font-mono font-black text-emerald-700">{formatEGP(item.net)}</strong></div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>{item.orderCount || 0} طلب</span>
                    {item.createdAt && <span>{new Date(item.createdAt).toLocaleDateString('ar-EG')}</span>}
                  </div>
                </article>
              ))}
            </div>
          )}
          {cursor && (
            <div className="text-center">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadMoreSettlements()}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                تحميل المزيد
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
export default MerchantPaymentsStatement;
