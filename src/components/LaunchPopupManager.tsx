import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Product, Store } from '../types';
import { operationsApi } from '../lib/operationsApi';
import { appConfirm } from '../lib/appDialog';
import { uploadCatalogImage } from '../lib/catalogImages';
import { loadDeliveryCoverage } from '../lib/deliveryCoverage';
import { supabase } from '../lib/supabase';
import { cairoDateInput, cairoInputToIso } from '../utils/cairoTime';
import {
  EVERYONE,
  describeAudience,
  launchPopupStatus,
  type LaunchPopup,
  type LaunchPopupAudience,
  type LaunchPopupSegment,
  type LaunchPopupStatus,
} from '../lib/launchPopupRules';

export type { LaunchPopup } from '../lib/launchPopupRules';

type GalleryImage = { id: string; url: string; title: string };
type Zone = { id: string; name: string };
type AudienceSize = { matched: number | null; total: number | null; guests: boolean };
type PopupStats = Record<string, { views: number; taps: number; viewsToday: number; tapsToday: number }>;

const frequencies: { value: LaunchPopup['frequency']; label: string; hint: string }[] = [
  { value: 'once', label: 'مرة واحدة لكل عميل', hint: 'أنسب للعروض الطويلة' },
  { value: 'daily', label: 'مرة كل يوم', hint: 'لعرض اليوم أو الأسبوع' },
  { value: 'every_open', label: 'كل مرة يفتح التطبيق', hint: 'استخدمها لفترة قصيرة فقط' },
];

const targets: { value: LaunchPopup['targetType']; label: string }[] = [
  { value: 'offers', label: 'صفحة العروض' },
  { value: 'store', label: 'متجر محدد' },
  { value: 'product', label: 'منتج محدد' },
  { value: 'none', label: 'لا شيء، صورة فقط' },
];

const segments: { value: LaunchPopupSegment; label: string; hint: string }[] = [
  { value: 'all', label: 'كل العملاء', hint: 'المسجلون والزوار' },
  { value: 'new', label: 'عميل جديد', hint: 'سجّل ولم يطلب بعد' },
  { value: 'customers', label: 'طلب من قبل', hint: 'يمكن تحديد قيمة آخر طلب' },
  { value: 'guest', label: 'زائر', hint: 'لم يسجل الدخول' },
];

const statusLabels: Record<LaunchPopupStatus, { text: string; tone: string }> = {
  live: { text: 'تظهر الآن', tone: 'bg-emerald-100 text-emerald-800' },
  scheduled: { text: 'لم يبدأ موعدها', tone: 'bg-sky-100 text-sky-800' },
  ended: { text: 'انتهى موعدها', tone: 'bg-slate-100 text-slate-600' },
  off: { text: 'متوقفة', tone: 'bg-slate-100 text-slate-600' },
};

const numberOrNull = (value: string) => (value.trim() === '' ? null : Number(value));

/** Dashboard list and editor for the images the customer app shows on
 * opening, each aimed at an audience. The customer's phone asks the
 * database which popups match it, highest priority first. */
export function LaunchPopupManager({
  popups,
  stores,
  products,
  gallery,
  onSaved,
}: {
  popups: LaunchPopup[];
  stores: Store[];
  products: Product[];
  gallery: GalleryImage[];
  onSaved: (message: string) => void;
}) {
  const [editing, setEditing] = useState<LaunchPopup | 'new' | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [stats, setStats] = useState<PopupStats | null>(null);

  // Views and taps the customer app reported, refreshed with the list.
  useEffect(() => {
    let active = true;
    supabase.rpc('launch_popup_stats_summary').then(({ data, error: rpcError }) => {
      if (active) setStats(rpcError ? null : (data as PopupStats) || {});
    });
    return () => { active = false; };
  }, [popups]);

  useEffect(() => {
    let active = true;
    loadDeliveryCoverage()
      .then(({ config }) => { if (active) setZones(config.zones.filter(zone => zone.active).map(zone => ({ id: zone.id, name: zone.name }))); })
      .catch(() => { /* Zones stay empty; the editor says so. */ });
    return () => { active = false; };
  }, []);

  const zoneNames = useMemo(() => Object.fromEntries(zones.map(zone => [zone.id, zone.name])), [zones]);
  const sorted = useMemo(() => [...popups].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)), [popups]);

  async function remove(popup: LaunchPopup) {
    const ok = await appConfirm({
      tone: 'danger',
      icon: 'trash',
      eyebrow: 'حذف نافذة',
      title: 'حذف النافذة المنبثقة',
      entityName: popup.title,
      description: 'هل تريد حذف هذه النافذة المنبثقة؟ لن تظهر للعملاء عند فتح التطبيق بعد الآن.',
      confirmLabel: 'حذف النافذة',
    });
    if (!ok) return;
    setBusyId(popup.id);
    setError('');
    try {
      await operationsApi('app-content', { action: 'delete-launch-popup', id: popup.id });
      onSaved('تم حذف النافذة.');
    } catch (err: any) {
      setError(err.message || 'تعذر حذف النافذة.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5" aria-labelledby="launch-popup-title">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 id="launch-popup-title" className="text-base font-black text-slate-900">النوافذ المنبثقة عند فتح التطبيق</h2>
          <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
            كل نافذة صورة عرض لفئة من العملاء: عميل جديد، أو من كان آخر طلب له بين 300 و500 جنيه، أو من يطلب في منطقة معينة.
            إذا انطبقت أكثر من نافذة على العميل تظهر له الأعلى أولوية.
          </p>
        </div>
        {editing === null && (
          <button type="button" onClick={() => setEditing('new')} className="px-4 py-2 rounded-xl bg-orange-600 text-white text-sm font-black">
            نافذة جديدة
          </button>
        )}
      </div>

      {error && <p role="alert" className="mb-3 text-sm font-bold text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">{error}</p>}

      {editing !== null ? (
        <LaunchPopupEditor
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          stores={stores}
          products={products}
          gallery={gallery}
          zones={zones}
          onCancel={() => setEditing(null)}
          onSaved={message => { setEditing(null); onSaved(message); }}
        />
      ) : sorted.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center">
          <p className="text-sm font-bold text-slate-800">لا توجد نوافذ بعد.</p>
          <p className="text-xs text-slate-500 mt-1">أضف نافذة لترحب بالعملاء الجدد أو تعرض خصمًا لمن غاب عن الطلب.</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
          {sorted.map(popup => {
            const status = statusLabels[launchPopupStatus(popup)];
            return (
              <li key={popup.id} className="flex items-center gap-3 p-3">
                <img src={popup.imageUrl} alt="" className="w-12 h-15 rounded-lg object-cover bg-slate-100 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black text-slate-900">{popup.title}</span>
                    <span className={`text-[11px] font-black px-2 py-0.5 rounded-full ${status.tone}`}>{status.text}</span>
                    <span className="text-[11px] text-slate-500">الأولوية {popup.priority ?? 0}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{describeAudience(popup.audience, zoneNames)}</p>
                  {stats && <PopupNumbers numbers={stats[popup.id]} />}
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button type="button" onClick={() => setEditing(popup)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800">
                    تعديل
                  </button>
                  <button type="button" disabled={busyId === popup.id} onClick={() => void remove(popup)} className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-bold text-red-700 disabled:opacity-50">
                    {busyId === popup.id ? 'جارٍ الحذف…' : 'حذف'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Views, taps and tap rate, all time and today. */
function PopupNumbers({ numbers }: { numbers?: PopupStats[string] }) {
  const views = numbers?.views ?? 0;
  const taps = numbers?.taps ?? 0;
  if (!views) return <p className="text-[11px] text-slate-500 mt-1">لم يرها أحد بعد.</p>;
  const rate = Math.round((taps / views) * 100);
  return (
    <p className="text-[11px] text-slate-700 mt-1">
      <span className="font-black">{views.toLocaleString('ar-EG')}</span> مشاهدة،{' '}
      <span className="font-black">{taps.toLocaleString('ar-EG')}</span> ضغطة ({rate.toLocaleString('ar-EG')}٪)
      <span className="text-slate-500">، اليوم {numbers!.viewsToday.toLocaleString('ar-EG')} مشاهدة و{numbers!.tapsToday.toLocaleString('ar-EG')} ضغطة</span>
    </p>
  );
}

function LaunchPopupEditor({
  initial,
  stores,
  products,
  gallery,
  zones,
  onCancel,
  onSaved,
}: {
  initial: LaunchPopup | null;
  stores: Store[];
  products: Product[];
  gallery: GalleryImage[];
  zones: Zone[];
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const audience0 = initial?.audience ?? EVERYONE;
  const [title, setTitle] = useState(initial?.title ?? '');
  const [priority, setPriority] = useState(String(initial?.priority ?? 0));
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? '');
  const [targetType, setTargetType] = useState<LaunchPopup['targetType']>(initial?.targetType ?? 'offers');
  const [targetId, setTargetId] = useState(initial?.targetId ?? '');
  const [frequency, setFrequency] = useState<LaunchPopup['frequency']>(initial?.frequency ?? 'once');
  const [startsAt, setStartsAt] = useState(cairoDateInput(initial?.startsAt ?? Date.now()));
  const [endsAt, setEndsAt] = useState(cairoDateInput(initial?.endsAt ?? Date.now() + 7 * 86400000));
  const [segment, setSegment] = useState<LaunchPopupSegment>(audience0.segment);
  const [lastOrderMin, setLastOrderMin] = useState(audience0.lastOrderMin?.toString() ?? '');
  const [lastOrderMax, setLastOrderMax] = useState(audience0.lastOrderMax?.toString() ?? '');
  const [inactiveDays, setInactiveDays] = useState(audience0.inactiveDays?.toString() ?? '');
  const [zoneIds, setZoneIds] = useState<string[]>(audience0.zoneIds);
  const [locationText, setLocationText] = useState(audience0.locationText);
  const [productSearch, setProductSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [size, setSize] = useState<AudienceSize | null>(null);
  const [sizeError, setSizeError] = useState('');

  const audience: LaunchPopupAudience = useMemo(() => {
    const customers = segment === 'customers';
    return {
      segment,
      lastOrderMin: customers ? numberOrNull(lastOrderMin) : null,
      lastOrderMax: customers ? numberOrNull(lastOrderMax) : null,
      inactiveDays: customers ? numberOrNull(inactiveDays) : null,
      zoneIds,
      locationText: locationText.trim(),
    };
  }, [segment, lastOrderMin, lastOrderMax, inactiveDays, zoneIds, locationText]);

  // Counts matching customers once the admin stops typing.
  useEffect(() => {
    let active = true;
    setSizeError('');
    const timer = window.setTimeout(() => {
      supabase.rpc('launch_popup_audience_size', { p_audience: audience })
        .then(({ data, error: rpcError }) => {
          if (!active) return;
          if (rpcError) { setSize(null); setSizeError('تعذر حساب عدد العملاء.'); return; }
          setSize(data as AudienceSize);
        });
    }, 500);
    return () => { active = false; window.clearTimeout(timer); };
  }, [audience]);

  const foundProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    const list = query
      ? products.filter(product => product.name.toLowerCase().includes(query) || product.storeName?.toLowerCase().includes(query))
      : products;
    return list.slice(0, 30);
  }, [products, productSearch]);
  const chosenProduct = targetType === 'product' ? products.find(product => product.id === targetId) : undefined;

  async function upload(file: File) {
    setUploading(true);
    setError('');
    try {
      const result = await uploadCatalogImage('banners', 'launch-popup', file);
      setImageUrl(result.url);
    } catch (err: any) {
      setError(/fetch|network/i.test(err?.message || '')
        ? 'تعذر رفع الصورة الآن. اختر صورة من الصور الموجودة بجانب الزر، أو أعد المحاولة لاحقاً.'
        : err.message || 'تعذر رفع الصورة.');
    } finally {
      setUploading(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!imageUrl.trim()) return setError('اختر صورة للنافذة.');
    if ((targetType === 'store' || targetType === 'product') && !targetId) {
      return setError(targetType === 'store' ? 'اختر المتجر.' : 'اختر المنتج.');
    }
    let range: { startsAt: string; endsAt: string };
    try {
      range = { startsAt: cairoInputToIso(startsAt), endsAt: cairoInputToIso(endsAt) };
    } catch (err: any) {
      return setError(err.message);
    }
    setBusy(true);
    try {
      await operationsApi('app-content', {
        action: 'save-launch-popup',
        replaceId: initial?.id,
        launchPopup: {
          title: title.trim(),
          priority: numberOrNull(priority) ?? 0,
          enabled,
          imageUrl: imageUrl.trim(),
          targetType,
          targetId,
          frequency,
          audience,
          ...range,
        },
      });
      onSaved(enabled ? 'تم حفظ النافذة، وستظهر للعملاء المطابقين عند فتح التطبيق.' : 'تم حفظ النافذة وهي متوقفة الآن.');
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ النافذة.');
    } finally {
      setBusy(false);
    }
  }

  const field = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500';
  const label = 'block text-xs font-black text-slate-700 mb-1.5';

  return (
    <form onSubmit={save} className="grid gap-5 lg:grid-cols-[240px_1fr]">
      <div>
        <div className="aspect-[4/5] rounded-2xl bg-slate-900/90 p-4 flex items-center justify-center relative">
          {imageUrl ? (
            <img src={imageUrl} alt="معاينة النافذة" className="max-h-full max-w-full rounded-xl object-contain" />
          ) : (
            <span className="text-xs text-slate-300 text-center">اختر صورة لترى شكلها على الهاتف</span>
          )}
          <span aria-hidden className="absolute top-2 left-2 w-5 h-5 rounded-full bg-white/90 text-slate-700 text-[10px] flex items-center justify-center">✕</span>
        </div>
        <p className="text-[11px] text-slate-500 mt-2">
          أفضل مقاس: صورة طولية 4:5 مثل 1080×1350. التطبيق يضع زر الإغلاق فوق الصورة، فلا ترسم زر ✕ داخل التصميم.
        </p>
      </div>

      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
          <label className="block">
            <span className={label}>اسم النافذة (لك فقط، لا يراه العميل)</span>
            <input value={title} onChange={event => setTitle(event.target.value)} maxLength={60} placeholder="مثل: ترحيب بالعملاء الجدد" className={field} />
          </label>
          <label className="block">
            <span className={label}>الأولوية</span>
            <input type="number" min={0} max={100} step={1} value={priority} onChange={event => setPriority(event.target.value)} className={field} />
          </label>
        </div>

        <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} className="w-4 h-4 accent-orange-600" />
          تفعيل النافذة
        </label>

        <div>
          <span className={label}>الصورة</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="px-3 py-2 rounded-xl bg-orange-600 text-white text-xs font-black cursor-pointer">
              {uploading ? 'جارٍ الرفع…' : 'رفع صورة'}
              <input type="file" accept="image/*" className="hidden" disabled={uploading} onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = ''; }} />
            </label>
            {gallery.slice(0, 8).map(image => (
              <button key={image.id} type="button" onClick={() => setImageUrl(image.url)} title={image.title}
                className={`w-12 h-12 rounded-lg overflow-hidden border-2 ${imageUrl === image.url ? 'border-orange-600' : 'border-transparent'}`}>
                <img src={image.url} alt={image.title} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>

        <fieldset className="rounded-xl border border-slate-200 p-4 space-y-4">
          <legend className="px-1 text-sm font-black text-slate-900">لمن تظهر</legend>
          <div className="grid gap-2 sm:grid-cols-4">
            {segments.map(option => (
              <label key={option.value} className={`rounded-xl border p-2.5 cursor-pointer ${segment === option.value ? 'border-orange-600 bg-orange-50' : 'border-slate-200'}`}>
                <input type="radio" name="launch-popup-segment" value={option.value} checked={segment === option.value} onChange={() => setSegment(option.value)} className="sr-only" />
                <span className="block text-sm font-bold text-slate-900">{option.label}</span>
                <span className="block text-[11px] text-slate-500">{option.hint}</span>
              </label>
            ))}
          </div>

          {segment === 'customers' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className={label}>آخر طلب من (ج.م)</span>
                <input type="number" min={0} inputMode="decimal" value={lastOrderMin} onChange={event => setLastOrderMin(event.target.value)} placeholder="مثل 300" className={field} />
              </label>
              <label className="block">
                <span className={label}>إلى (ج.م)</span>
                <input type="number" min={0} inputMode="decimal" value={lastOrderMax} onChange={event => setLastOrderMax(event.target.value)} placeholder="مثل 500" className={field} />
              </label>
              <label className="block">
                <span className={label}>لم يطلب منذ (يوم)</span>
                <input type="number" min={1} max={365} step={1} value={inactiveDays} onChange={event => setInactiveDays(event.target.value)} placeholder="اتركه فارغًا" className={field} />
              </label>
            </div>
          )}

          <div>
            <span className={label}>منطقة التوصيل</span>
            {zones.length === 0 ? (
              <p className="text-[11px] text-slate-500">لم تُحمّل مناطق التغطية. يمكنك الحفظ بدون تحديد منطقة.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {zones.map(zone => {
                  const on = zoneIds.includes(zone.id);
                  return (
                    <button key={zone.id} type="button" aria-pressed={on}
                      onClick={() => setZoneIds(ids => (on ? ids.filter(id => id !== zone.id) : [...ids, zone.id]))}
                      className={`px-2.5 py-1 rounded-full border text-xs font-bold ${on ? 'border-orange-600 bg-orange-600 text-white' : 'border-slate-200 text-slate-700'}`}>
                      {zone.name}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-1.5">بدون اختيار تظهر في كل المناطق. الموقع هو عنوان التوصيل المختار في التطبيق، أو عنوان آخر طلب.</p>
          </div>

          <label className="block">
            <span className={label}>العنوان يحتوي على (اختياري)</span>
            <input value={locationText} onChange={event => setLocationText(event.target.value)} maxLength={80} placeholder="مثل: وزارة الصحة" className={field} />
          </label>

          <p className="text-xs font-bold text-slate-800 bg-slate-50 rounded-lg px-3 py-2" aria-live="polite">
            {describeAudience(audience, Object.fromEntries(zones.map(zone => [zone.id, zone.name])))}
            <span className="block font-normal text-slate-600 mt-0.5">
              {sizeError
                ? sizeError
                : !size
                  ? 'جارٍ حساب عدد العملاء…'
                  : size.guests
                    ? 'الزوار لا يُعدّون لأنهم بلا حساب.'
                    : `يطابقها الآن ${size.matched} من ${size.total} عميلًا مسجلًا${segment === 'all' ? '، إضافة إلى الزوار' : ''}.`}
            </span>
          </p>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={label}>عند الضغط على الصورة</span>
            <select value={targetType} onChange={event => { setTargetType(event.target.value as LaunchPopup['targetType']); setTargetId(''); }} className={field}>
              {targets.map(target => <option key={target.value} value={target.value}>{target.label}</option>)}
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
          {targetType === 'product' && (
            <div>
              <span className={label}>المنتج</span>
              <input value={productSearch} onChange={event => setProductSearch(event.target.value)} placeholder="ابحث باسم المنتج أو المتجر" className={field} />
              <select value={targetId} onChange={event => setTargetId(event.target.value)} className={field + ' mt-2'} size={4}>
                {chosenProduct && !foundProducts.includes(chosenProduct) && <option value={chosenProduct.id}>{chosenProduct.name}</option>}
                {foundProducts.map(product => <option key={product.id} value={product.id}>{product.name}{product.storeName ? ` (${product.storeName})` : ''}</option>)}
              </select>
            </div>
          )}
        </div>

        <fieldset>
          <legend className={label}>كم مرة تظهر للعميل</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {frequencies.map(option => (
              <label key={option.value} className={`rounded-xl border p-2.5 cursor-pointer ${frequency === option.value ? 'border-orange-600 bg-orange-50' : 'border-slate-200'}`}>
                <input type="radio" name="launch-popup-frequency" value={option.value} checked={frequency === option.value} onChange={() => setFrequency(option.value)} className="sr-only" />
                <span className="block text-sm font-bold text-slate-900">{option.label}</span>
                <span className="block text-[11px] text-slate-500">{option.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={label}>تبدأ (بتوقيت القاهرة)</span>
            <input type="datetime-local" value={startsAt} onChange={event => setStartsAt(event.target.value)} className={field} />
          </label>
          <label className="block">
            <span className={label}>تنتهي</span>
            <input type="datetime-local" value={endsAt} onChange={event => setEndsAt(event.target.value)} className={field} />
          </label>
        </div>

        {error && (
          <p role="alert" className="text-sm font-bold text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || uploading || !imageUrl.trim()} className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-black disabled:opacity-50 disabled:cursor-not-allowed">
            {busy ? 'جارٍ الحفظ…' : uploading ? 'انتظر رفع الصورة…' : !imageUrl.trim() ? 'اختر صورة أولًا' : 'حفظ النافذة'}
          </button>
          <button type="button" onClick={onCancel} disabled={busy} className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-700">
            إلغاء
          </button>
          <span className="text-[11px] text-slate-500">كل حفظ يعيد إظهار النافذة لعملائها، حتى لمن أغلقها من قبل.</span>
        </div>
      </div>
    </form>
  );
}
