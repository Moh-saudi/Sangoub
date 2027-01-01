import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, HandCoins, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';

/**
 * The account between Sangoub and each independent courier: what the
 * courier holds for Sangoub (cash orders) against what Sangoub owes the
 * courier (online orders), and the settlements that bring it back to zero.
 */

interface Account {
  courierId: string;
  name: string;
  phone: string;
  status: string;
  balance: number;
  trips: number;
  cashHeld: number;
  lastSettlementAt: string | null;
  blocked: boolean;
  /** Null when the courier follows the general percentage. */
  ownCommissionPercent: number | null;
}

interface Entry {
  id: string;
  kind: 'trip' | 'settlement';
  orderNumber: string | null;
  deliveryFee: number;
  commission: number;
  commissionRate: number;
  tip: number;
  cashCollected: number;
  amount: number;
  method: string | null;
  note: string | null;
  createdAt: string;
}

const METHODS: Record<string, string> = {
  cash: 'نقدًا',
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستاباي',
  bank_transfer: 'تحويل بنكي',
};

const egp = (value: number) =>
  `${value.toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج`;

const when = (iso: string) =>
  new Date(iso).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The balance in words: who owes whom. */
function BalanceLabel({ balance }: { balance: number }) {
  if (Math.abs(balance) < 0.01) return <span className="text-slate-500">متسوّي</span>;
  return balance < 0 ? (
    <span className="text-[#b83f00] font-black tabular-nums">عليه {egp(-balance)}</span>
  ) : (
    <span className="text-[#08766b] font-black tabular-nums">له {egp(balance)}</span>
  );
}

export const AdminCourierAccounts: React.FC = () => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [terms, setTerms] = useState({ commissionPercent: 0, cashLimit: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await authenticatedApi('/api/admin-data', { action: 'courier-accounts' });
      setAccounts(data.accounts || []);
      setTerms({ commissionPercent: data.commissionPercent || 0, cashLimit: data.cashLimit || 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل حسابات المناديب.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => {
    const term = query.trim();
    return term ? accounts.filter((a) => a.name.includes(term) || a.phone.includes(term)) : accounts;
  }, [accounts, query]);

  const owedToSangoub = accounts.reduce((sum, a) => sum + Math.max(-a.balance, 0), 0);
  const owedToCouriers = accounts.reduce((sum, a) => sum + Math.max(a.balance, 0), 0);
  const selected = accounts.find((a) => a.courierId === selectedId) || null;

  return (
    <div className="space-y-4" dir="rtl">
      <header className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-black text-slate-900">حسابات المناديب</h2>
          <p className="text-sm text-slate-600 leading-6 max-w-[62ch]">
            كل توصيلة تُسجل تلقائيًا عند التسليم: طلبات الكاش يحتفظ فيها المندوب بفلوس سنجوب، والطلبات المدفوعة أونلاين يكون له فيها صافي التوصيل والإكرامية.
            النسبة العامة لسنجوب {terms.commissionPercent}%، وتقدر تحدد نسبة خاصة لأي مندوب{terms.cashLimit > 0 ? `، وأقصى كاش مع المندوب ${egp(terms.cashLimit)}` : '، بدون حد للكاش'}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="px-3 py-2 rounded-xl text-sm font-bold border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#007d92]"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          <span>تحديث</span>
        </button>
      </header>

      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
        <div className="bg-white px-5 py-4">
          <dt className="text-xs font-bold text-slate-500">مع المناديب لسنجوب</dt>
          <dd className="text-lg font-black text-[#b83f00] tabular-nums mt-1">{egp(owedToSangoub)}</dd>
        </div>
        <div className="bg-white px-5 py-4">
          <dt className="text-xs font-bold text-slate-500">على سنجوب للمناديب</dt>
          <dd className="text-lg font-black text-[#08766b] tabular-nums mt-1">{egp(owedToCouriers)}</dd>
        </div>
        <div className="bg-white px-5 py-4">
          <dt className="text-xs font-bold text-slate-500">موقوف عنهم الطلبات</dt>
          <dd className="text-lg font-black text-slate-900 tabular-nums mt-1">{accounts.filter((a) => a.blocked).length} مندوب</dd>
        </div>
      </dl>

      {error && <p className="bg-red-50 border border-red-200 text-red-800 rounded-2xl px-4 py-3 text-sm font-bold">{error}</p>}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl" aria-label="المناديب">
          <div className="p-3 border-b border-slate-100">
            <label className="relative block">
              <Search size={15} className="absolute top-1/2 -translate-y-1/2 right-3 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث باسم المندوب أو رقمه"
                className="w-full border border-slate-200 rounded-xl pr-9 pl-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#007d92]"
              />
            </label>
          </div>
          {loading && !accounts.length ? (
            <p className="p-6 text-sm text-slate-500 flex items-center gap-2"><Loader2 size={15} className="animate-spin" /> جارٍ التحميل...</p>
          ) : shown.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">{query ? 'لا يوجد مندوب بهذا الاسم أو الرقم.' : 'لا يوجد مناديب مستقلون بعد.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500">
                    <th scope="col" className="px-4 py-2 text-start font-bold">المندوب</th>
                    <th scope="col" className="px-2 py-2 text-start font-bold">التوصيلات</th>
                    <th scope="col" className="px-2 py-2 text-start font-bold">نسبة سنجوب</th>
                    <th scope="col" className="px-2 py-2 text-start font-bold">الرصيد</th>
                    <th scope="col" className="px-4 py-2 text-start font-bold">آخر تسوية</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => (
                    <tr
                      key={a.courierId}
                      className={`border-t border-slate-100 ${a.courierId === selectedId ? 'bg-[#fff0e7]' : 'hover:bg-slate-50'}`}
                    >
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedId(a.courierId)}
                          className="text-start cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-[#007d92]"
                        >
                          <span className="block font-black text-slate-900">{a.name || 'بدون اسم'}</span>
                          <span className="block text-xs text-slate-500 tabular-nums" dir="ltr">{a.phone}</span>
                        </button>
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-slate-700">{a.trips}</td>
                      <td className="px-2 py-2.5 tabular-nums">
                        <span className="block font-bold text-slate-900">{a.ownCommissionPercent ?? terms.commissionPercent}%</span>
                        <span className="block text-xs text-slate-500">{a.ownCommissionPercent == null ? 'عامة' : 'خاصة'}</span>
                      </td>
                      <td className="px-2 py-2.5">
                        <BalanceLabel balance={a.balance} />
                        {a.blocked && (
                          <span className="mt-1 flex items-center gap-1 text-xs font-bold text-red-700"><Ban size={12} /> الطلبات موقوفة</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">{a.lastSettlementAt ? when(a.lastSettlementAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="xl:col-span-5">
          {selected ? (
            <CourierAccountPanel
              key={selected.courierId}
              account={selected}
              generalPercent={terms.commissionPercent}
              onCommission={(percent) =>
                setAccounts((prev) => prev.map((a) => (a.courierId === selected.courierId ? { ...a, ownCommissionPercent: percent } : a)))
              }
              onClose={() => setSelectedId(null)}
              onSettled={(next) =>
                setAccounts((prev) => prev.map((a) => (a.courierId === next.courierId ? { ...a, ...next, blocked: terms.cashLimit > 0 && next.cashHeld > terms.cashLimit } : a)))
              }
            />
          ) : (
            <p className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-sm text-slate-500 leading-6">
              اختر مندوبًا من القائمة لعرض حركات حسابه وتسجيل تسوية.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

/** Sangoub's percentage for one courier. Trips already recorded keep theirs. */
const CommissionForm: React.FC<{
  account: Account;
  generalPercent: number;
  onSaved: (percent: number | null) => void;
}> = ({ account, generalPercent, onSaved }) => {
  const own = account.ownCommissionPercent;
  const [value, setValue] = useState(String(own ?? generalPercent));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const percent = Number(value);
  const valid = value.trim() !== '' && percent >= 0 && percent <= 50;
  const example = 25;
  const cut = Math.round(example * percent) / 100;

  const save = async (next: number | null) => {
    if (saving) return;
    setSaving(true);
    setError('');
    setSaved('');
    try {
      const data = await authenticatedApi('/api/admin-data', { action: 'set-courier-commission', courierId: account.courierId, percent: next });
      onSaved(data.ownCommissionPercent);
      setValue(String(data.ownCommissionPercent ?? generalPercent));
      setSaved(data.ownCommissionPercent == null
        ? `رجع للنسبة العامة ${generalPercent}%.`
        : `نسبة سنجوب من المندوب ده بقت ${data.ownCommissionPercent}%.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر حفظ نسبة المندوب.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => { event.preventDefault(); if (valid) void save(percent); }}
      className="p-4 space-y-2 border-b border-slate-100"
    >
      <label htmlFor="courier-commission" className="block text-xs font-black text-slate-900">
        نسبة سنجوب من التوصيل (%)
      </label>
      <div className="flex gap-2">
        <input
          id="courier-commission"
          type="number" min={0} max={50} step={0.5} dir="ltr" required
          value={value}
          onChange={(e) => { setValue(e.target.value); setSaved(''); }}
          className="w-24 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007d92]"
        />
        <button
          type="submit"
          disabled={saving || !valid || percent === own}
          className="px-4 py-2 rounded-xl text-sm font-black bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007d92]"
        >
          احفظ النسبة
        </button>
        {own != null && (
          <button
            type="button"
            onClick={() => void save(null)}
            disabled={saving}
            className="px-3 py-2 rounded-xl text-sm font-bold border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#007d92]"
          >
            ارجع للعامة ({generalPercent}%)
          </button>
        )}
      </div>
      <p className="text-xs text-slate-600 leading-5 tabular-nums">
        {valid
          ? `توصيلة بـ ${example} ج: سنجوب ${cut} ج، والمندوب ${Math.round((example - cut) * 100) / 100} ج. التغيير يسري على التوصيلات الجاية بس.`
          : 'النسبة بين 0 و50%.'}
      </p>
      {error && <p className="text-sm font-bold text-red-700">{error}</p>}
      {saved && <p className="text-sm font-bold text-[#08766b]">{saved}</p>}
    </form>
  );
};

const CourierAccountPanel: React.FC<{
  account: Account;
  generalPercent: number;
  onCommission: (percent: number | null) => void;
  onClose: () => void;
  onSettled: (balance: Pick<Account, 'courierId' | 'balance' | 'trips' | 'cashHeld' | 'lastSettlementAt'>) => void;
}> = ({ account, generalPercent, onCommission, onClose, onSettled }) => {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const owesSangoub = account.balance < 0;
  const [direction, setDirection] = useState<'from-courier' | 'to-courier'>(owesSangoub ? 'from-courier' : 'to-courier');
  const [amount, setAmount] = useState(account.balance ? String(Math.abs(account.balance)) : '');
  const [method, setMethod] = useState('vodafone_cash');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');

  const loadEntries = useCallback(async (before?: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await authenticatedApi('/api/admin-data', { action: 'courier-ledger', courierId: account.courierId, ...(before ? { before } : {}) });
      setEntries((prev) => (before ? [...prev, ...(data.entries || [])] : data.entries || []));
      setNextBefore(data.nextBefore || null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل الحركات.');
    } finally {
      setLoading(false);
    }
  }, [account.courierId]);

  useEffect(() => { void loadEntries(); }, [loadEntries]);

  const settle = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setSaved('');
    try {
      const balance = await authenticatedApi('/api/admin-data', {
        action: 'record-courier-settlement', courierId: account.courierId,
        amount: Number(amount), direction, method, note,
      });
      onSettled(balance);
      setSaved(direction === 'from-courier' ? `تم تسجيل استلام ${egp(Number(amount))} من المندوب.` : `تم تسجيل دفع ${egp(Number(amount))} للمندوب.`);
      setNote('');
      await loadEntries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تسجيل التسوية.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl" aria-labelledby="courier-account-title">
      <header className="flex items-start justify-between gap-3 p-4 border-b border-slate-100">
        <div>
          <h3 id="courier-account-title" className="text-base font-black text-slate-900">{account.name || 'بدون اسم'}</h3>
          <p className="text-sm mt-0.5"><BalanceLabel balance={account.balance} /></p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#007d92]"
          aria-label="إغلاق"
        >
          <X size={16} />
        </button>
      </header>

      <CommissionForm account={account} generalPercent={generalPercent} onSaved={onCommission} />

      <form onSubmit={settle} className="p-4 space-y-3 border-b border-slate-100">
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="text-xs font-black text-slate-900 mb-2 flex items-center gap-1.5"><HandCoins size={14} /> تسجيل تسوية</legend>
          {([
            ['from-courier', 'استلمنا من المندوب'],
            ['to-courier', 'دفعنا للمندوب'],
          ] as const).map(([value, label]) => (
            <label
              key={value}
              className={`px-3 py-2 rounded-xl border text-sm font-bold text-center cursor-pointer ${direction === value ? 'border-[#FF5900] bg-[#fff0e7] text-[#b83f00]' : 'border-slate-200 text-slate-700'}`}
            >
              <input type="radio" name="direction" value={value} checked={direction === value} onChange={() => setDirection(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-xs font-bold text-slate-500 mb-1">المبلغ (جنيه)</span>
            <input
              type="number" min={0.01} max={100000} step={0.01} dir="ltr" required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007d92]"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-bold text-slate-500 mb-1">طريقة الدفع</span>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#007d92]"
            >
              {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="block text-xs font-bold text-slate-500 mb-1">ملاحظة أو رقم العملية (اختياري)</span>
          <input
            type="text" maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#007d92]"
          />
        </label>
        {error && <p className="text-sm font-bold text-red-700">{error}</p>}
        {saved && <p className="text-sm font-bold text-[#08766b]">{saved}</p>}
        <button
          type="submit"
          disabled={saving || !(Number(amount) > 0)}
          className="w-full py-2.5 rounded-xl text-sm font-black bg-[#FF5900] text-[#2D3142] hover:bg-[#b83f00] hover:text-white disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007d92]"
        >
          {saving && <Loader2 size={15} className="animate-spin" />}
          <span>{direction === 'from-courier' ? 'سجّل الاستلام' : 'سجّل الدفع'}</span>
        </button>
      </form>

      <div className="p-4">
        <h4 className="text-xs font-black text-slate-900 mb-2">الحركات</h4>
        {loading && !entries.length ? (
          <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 size={15} className="animate-spin" /> جارٍ التحميل...</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-slate-500">لا توجد حركات بعد. أول توصيلة يسلّمها المندوب تظهر هنا.</p>
        ) : (
          <ol className="divide-y divide-slate-100">
            {entries.map((e) => (
              <li key={e.id} className="py-2.5 flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    {e.kind === 'trip' ? `توصيل طلب #${e.orderNumber || '—'}` : `تسوية ${METHODS[e.method || ''] || ''}`}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums leading-5">
                    {e.kind === 'trip'
                      ? [
                        `توصيل ${egp(e.deliveryFee)}`,
                        e.commission ? `عمولة ${egp(e.commission)} (${e.commissionRate}%)` : '',
                        e.tip ? `إكرامية ${egp(e.tip)}` : '',
                        e.cashCollected ? `حصّل كاش ${egp(e.cashCollected)}` : 'مدفوع أونلاين',
                      ].filter(Boolean).join('، ')
                      : e.note || ''}
                  </p>
                  <p className="text-xs text-slate-400">{when(e.createdAt)}</p>
                </div>
                <span className={`shrink-0 font-black tabular-nums ${e.amount < 0 ? 'text-[#b83f00]' : 'text-[#08766b]'}`} dir="ltr">
                  {e.amount > 0 ? '+' : ''}{e.amount.toLocaleString('ar-EG', { maximumFractionDigits: 2 })}
                </span>
              </li>
            ))}
          </ol>
        )}
        {nextBefore && (
          <button
            type="button"
            onClick={() => void loadEntries(nextBefore)}
            disabled={loading}
            className="mt-2 w-full py-2 rounded-xl text-sm font-bold border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            حركات أقدم
          </button>
        )}
      </div>
    </section>
  );
};
