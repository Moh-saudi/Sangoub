import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, CircleAlert, Megaphone, Tag, X } from 'lucide-react';
import type { Store } from '../types';
import { operationsApi } from '../lib/operationsApi';
import { cairoDateInput, cairoInputToIso } from '../utils/cairoTime';
import {
  ANNOUNCEMENT_MAX,
  STORE_LIST_MAX,
  STORE_LIST_TITLE_MAX,
  announcementStatus,
  type AnnouncementStatus,
  type AnnouncementTone,
  type HomeAnnouncement,
  type HomeStoreList,
} from '../lib/homeExtrasRules';

const tones: { value: AnnouncementTone; label: string; hint: string; icon: typeof Tag; look: string; iconLook: string }[] = [
  { value: 'info', label: 'خبر', hint: 'متجر جديد أو منطقة جديدة', icon: Megaphone, look: 'bg-slate-100', iconLook: 'text-slate-900' },
  { value: 'offer', label: 'عرض', hint: 'خصم أو توصيل مجاني', icon: Tag, look: 'bg-orange-50', iconLook: 'text-orange-800' },
  { value: 'warning', label: 'تنبيه', hint: 'تأخير أو توقف خدمة', icon: CircleAlert, look: 'bg-amber-50', iconLook: 'text-amber-700' },
];

const statuses: Record<AnnouncementStatus, { text: string; look: string }> = {
  live: { text: 'يظهر الآن', look: 'bg-emerald-100 text-emerald-800' },
  scheduled: { text: 'لم يبدأ موعده', look: 'bg-sky-100 text-sky-800' },
  ended: { text: 'انتهى موعده', look: 'bg-slate-100 text-slate-700' },
  off: { text: 'متوقف', look: 'bg-slate-100 text-slate-700' },
};

const field = 'w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-500';
const label = 'block text-xs font-bold text-slate-700 mb-1.5';
const saveButton = 'px-4 py-2.5 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-sm font-bold disabled:opacity-50';

/** The dated notice and the chosen stores of the customer's home page. */
export function HomeExtrasManager({ announcement, storeList, stores, onSaved }: {
  announcement: HomeAnnouncement | null;
  storeList: HomeStoreList | null;
  stores: Store[];
  onSaved: (message: string) => void;
}) {
  return (
    <>
      <AnnouncementForm saved={announcement} stores={stores} onSaved={onSaved} />
      <StoreListForm saved={storeList} stores={stores} onSaved={onSaved} />
    </>
  );
}

function Problem({ text }: { text: string }) {
  return text ? <p role="alert" className="text-sm font-bold text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">{text}</p> : null;
}

function AnnouncementForm({ saved, stores, onSaved }: { saved: HomeAnnouncement | null; stores: Store[]; onSaved: (message: string) => void }) {
  const [enabled, setEnabled] = useState(true);
  const [text, setText] = useState('');
  const [tone, setTone] = useState<AnnouncementTone>('info');
  const [targetType, setTargetType] = useState<HomeAnnouncement['targetType']>('none');
  const [targetId, setTargetId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setEnabled(saved?.enabled ?? true);
    setText(saved?.text ?? '');
    setTone(saved?.tone ?? 'info');
    setTargetType(saved?.targetType ?? 'none');
    setTargetId(saved?.targetId ?? '');
    setStartsAt(cairoDateInput(saved?.startsAt ?? Date.now()));
    setEndsAt(cairoDateInput(saved?.endsAt ?? Date.now() + 86400000));
  }, [saved?.id]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await operationsApi('app-content', {
        action: 'save-announcement',
        announcement: {
          enabled, text, tone, targetType,
          targetId: targetType === 'store' ? targetId : '',
          startsAt: cairoInputToIso(startsAt), endsAt: cairoInputToIso(endsAt),
        },
      });
      onSaved({
        live: 'تم حفظ الإعلان، وهو ظاهر للعملاء الآن.',
        scheduled: 'تم حفظ الإعلان، وسيظهر للعملاء في موعده.',
        ended: 'تم حفظ الإعلان، لكن موعد انتهائه مضى فلن يظهر للعملاء.',
        off: 'تم حفظ الإعلان وهو متوقف.',
      }[announcementStatus(result.announcement)]);
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ الإعلان.');
    } finally {
      setBusy(false);
    }
  }

  const look = tones.find(item => item.value === tone)!;
  const status = saved ? statuses[announcementStatus(saved)] : null;
  const action = targetType === 'offers' ? 'شاهد العروض' : targetType === 'store' ? 'افتح المتجر' : '';

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-5" aria-labelledby="home-announcement-title">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <h2 id="home-announcement-title" className="text-base font-bold text-slate-900">شريط الإعلان أعلى الصفحة الرئيسية</h2>
        {status && <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${status.look}`}>{status.text}</span>}
      </div>
      <p className="text-sm text-slate-600 mb-4 max-w-prose">سطر قصير يراه كل العملاء، ويختفي وحده عند انتهاء موعده. المواعيد بتوقيت القاهرة.</p>

      <form onSubmit={save} className="space-y-4">
        <div aria-hidden className={`flex items-start gap-2 rounded-xl p-3 max-w-md ${look.look}`}>
          <look.icon size={20} className={`shrink-0 ${look.iconLook}`} />
          <div className="min-w-0 flex-1 text-sm font-bold text-slate-900">
            <p className="break-words">{text.trim() || 'هنا يظهر نص الإعلان كما يراه العميل'}</p>
            {action && <p className="text-orange-800">{action}</p>}
          </div>
          <X size={18} className="shrink-0 text-slate-600" />
        </div>

        <label className="block">
          <span className={label}>نص الإعلان ({text.length} من {ANNOUNCEMENT_MAX})</span>
          <input value={text} onChange={event => setText(event.target.value)} maxLength={ANNOUNCEMENT_MAX} placeholder="مثل: الدفع نقدًا فقط يوم الجمعة" className={field} />
        </label>

        <fieldset>
          <legend className={label}>نوع الإعلان</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {tones.map(item => (
              <label key={item.value} className={`rounded-xl border p-3 cursor-pointer focus-within:ring-2 focus-within:ring-orange-500 ${tone === item.value ? 'border-orange-700 bg-orange-50' : 'border-slate-300'}`}>
                <input type="radio" name="announcement-tone" checked={tone === item.value} onChange={() => setTone(item.value)} className="sr-only" />
                <span className="block text-sm font-bold text-slate-900">{item.label}</span>
                <span className="block text-xs text-slate-600">{item.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={label}>يبدأ</span>
            <input type="datetime-local" required value={startsAt} onChange={event => setStartsAt(event.target.value)} className={field} />
          </label>
          <label className="block">
            <span className={label}>ينتهي</span>
            <input type="datetime-local" required value={endsAt} onChange={event => setEndsAt(event.target.value)} className={field} />
          </label>
          <label className="block">
            <span className={label}>عند الضغط عليه</span>
            <select value={targetType} onChange={event => setTargetType(event.target.value as HomeAnnouncement['targetType'])} className={field}>
              <option value="none">لا يفتح شيئًا</option>
              <option value="offers">يفتح صفحة العروض</option>
              <option value="store">يفتح متجرًا</option>
            </select>
          </label>
          {targetType === 'store' && (
            <label className="block">
              <span className={label}>المتجر</span>
              <select value={targetId} onChange={event => setTargetId(event.target.value)} className={field}>
                <option value="">اختر المتجر</option>
                {stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
              </select>
            </label>
          )}
        </div>

        <Problem text={error} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} className="w-4 h-4 accent-orange-700" />
            إظهار الإعلان للعملاء
          </label>
          <button type="submit" disabled={busy} className={saveButton}>{busy ? 'جارٍ الحفظ…' : 'حفظ الإعلان'}</button>
        </div>
      </form>
    </section>
  );
}

function StoreListForm({ saved, stores, onSaved }: { saved: HomeStoreList | null; stores: Store[]; onSaved: (message: string) => void }) {
  const [enabled, setEnabled] = useState(true);
  const [title, setTitle] = useState('');
  const [storeIds, setStoreIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const savedKey = JSON.stringify(saved);

  useEffect(() => {
    setEnabled(saved?.enabled ?? true);
    setTitle(saved?.title ?? 'متاجر مختارة');
    setStoreIds(saved?.storeIds ?? []);
  }, [savedKey]);

  const names = new Map(stores.map(store => [store.id, store.name]));
  const left = stores.filter(store => !storeIds.includes(store.id));

  function move(index: number, by: number) {
    setStoreIds(list => {
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await operationsApi('app-content', { action: 'save-store-list', storeList: { enabled, title, storeIds } });
      onSaved(enabled ? 'تم حفظ قائمة المتاجر، وهي ظاهرة للعملاء الآن.' : 'تم حفظ قائمة المتاجر وهي متوقفة.');
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ قائمة المتاجر.');
    } finally {
      setBusy(false);
    }
  }

  const iconButton = 'w-10 h-10 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 disabled:opacity-30';

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-5" aria-labelledby="home-store-list-title">
      <h2 id="home-store-list-title" className="text-base font-bold text-slate-900 mb-1">قائمة متاجر مختارة</h2>
      <p className="text-sm text-slate-600 mb-4 max-w-prose">تظهر في الصفحة الرئيسية فوق قسم «المتاجر» بالترتيب الذي تحدده. المتجر المغلق ينتقل إلى آخرها، والمخفي لا يظهر.</p>

      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={label}>عنوان القائمة</span>
            <input value={title} onChange={event => setTitle(event.target.value)} maxLength={STORE_LIST_TITLE_MAX} placeholder="مثل: فطار اليوم" className={field} />
          </label>
          <label className="block">
            <span className={label}>إضافة متجر</span>
            <select
              value=""
              disabled={!left.length || storeIds.length >= STORE_LIST_MAX}
              onChange={event => { const id = event.target.value; if (id) setStoreIds(list => [...list, id]); }}
              className={field}
            >
              <option value="">{left.length ? 'اختر متجرًا لإضافته' : 'أضفت كل المتاجر'}</option>
              {left.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
            </select>
          </label>
        </div>

        {storeIds.length === 0 ? (
          <p className="text-sm text-slate-600 rounded-xl border border-dashed border-slate-300 p-4">لم تختر أي متجر بعد.</p>
        ) : (
          <ol className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {storeIds.map((id, index) => {
              const name = names.get(id) || 'متجر لم يعد موجودًا';
              return (
                <li key={id} className="flex items-center gap-2 px-3 py-1">
                  <span className="w-5 text-sm text-slate-600">{(index + 1).toLocaleString('ar-EG')}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{name}</span>
                  <button type="button" className={iconButton} disabled={index === 0} onClick={() => move(index, -1)} aria-label={`تقديم ${name}`}><ArrowUp size={17} /></button>
                  <button type="button" className={iconButton} disabled={index === storeIds.length - 1} onClick={() => move(index, 1)} aria-label={`تأخير ${name}`}><ArrowDown size={17} /></button>
                  <button type="button" className={iconButton} onClick={() => setStoreIds(list => list.filter(item => item !== id))} aria-label={`إزالة ${name}`}><X size={17} /></button>
                </li>
              );
            })}
          </ol>
        )}

        <Problem text={error} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} className="w-4 h-4 accent-orange-700" />
            إظهار القائمة للعملاء
          </label>
          <button type="submit" disabled={busy} className={saveButton}>{busy ? 'جارٍ الحفظ…' : 'حفظ القائمة'}</button>
        </div>
      </form>
    </section>
  );
}
