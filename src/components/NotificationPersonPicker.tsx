import { useEffect, useRef, useState } from 'react';
import { Loader2, Search, Smartphone, X } from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';

export interface NotificationPerson {
  id: string;
  name: string;
  phone: string;
  role: string;
  devices: number;
}

const ROLE_LABELS: Record<string, string> = {
  employee: 'عميل',
  courier: 'مندوب',
  store_courier: 'مندوب متجر',
  restaurant: 'متجر',
  admin: 'إدارة',
};

const deviceText = (count: number) => (count ? `${count} جهاز` : 'لا يوجد جهاز مسجّل');

interface Props {
  person: NotificationPerson | null;
  onChange: (person: NotificationPerson | null) => void;
  onPickSelf: () => void;
}

/** Finds one account by name or phone to send a notification to it alone. */
export function NotificationPersonPicker({ person, onChange, onPickSelf }: Props) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<NotificationPerson[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);

  useEffect(() => {
    const request = ++latest.current;
    setError('');
    if (query.trim().length < 2) {
      setPeople(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const data = await authenticatedApi('/api/notifications', { action: 'find-person', query });
        if (request === latest.current) setPeople(Array.isArray(data?.people) ? data.people : []);
      } catch (cause) {
        if (request !== latest.current) return;
        setPeople(null);
        setError(cause instanceof Error ? cause.message : 'تعذر البحث. أعد المحاولة.');
      } finally {
        if (request === latest.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  if (person) {
    return (
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <p className="m-0 truncate text-[13px] font-bold text-slate-900">{person.name}</p>
          <p className="m-0 text-[12px] text-slate-500">
            {[ROLE_LABELS[person.role] || person.role, person.phone, deviceText(person.devices)].filter(Boolean).join('، ')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
        >
          <X size={14} aria-hidden />
          <span>تغيير</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 border-t border-slate-100 p-4">
      <label htmlFor="nc-person" className="block text-[13px] font-bold text-slate-700">ابحث بالاسم أو الهاتف</label>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          id="nc-person"
          type="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
          placeholder="مثال: أحمد أو 010"
          className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-[14px] focus:border-[#FF5900] focus:outline-none"
        />
        {searching && <Loader2 size={16} className="absolute left-3 top-1/2 -mt-2 animate-spin text-slate-400" aria-hidden />}
      </div>
      <div aria-live="polite">
        {error && <p className="m-0 text-[12px] font-bold text-rose-700">{error}</p>}
        {!error && !searching && people?.length === 0 && (
          <p className="m-0 text-[12px] text-slate-500">لا يوجد حساب بهذا الاسم أو الهاتف.</p>
        )}
      </div>
      {people && people.length > 0 && (
        <ul className="m-0 max-h-64 list-none divide-y divide-slate-100 overflow-y-auto rounded-xl p-0 ring-1 ring-slate-200">
          {people.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onChange(item)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-right hover:bg-orange-50"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-bold text-slate-900">{item.name}</span>
                  <span className="block text-[12px] text-slate-500">
                    {[ROLE_LABELS[item.role] || item.role, item.phone].filter(Boolean).join('، ')}
                  </span>
                </span>
                <span className={`shrink-0 text-[11px] font-bold ${item.devices ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {deviceText(item.devices)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={onPickSelf}
        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
      >
        <Smartphone size={14} aria-hidden />
        <span>حسابي للاختبار</span>
      </button>
    </div>
  );
}
