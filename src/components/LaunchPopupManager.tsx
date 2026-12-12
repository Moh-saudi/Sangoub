import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Product, Store } from '../types';
import { operationsApi } from '../lib/operationsApi';
import { uploadCatalogImage } from '../lib/catalogImages';
import { cairoDateInput, cairoInputToIso } from '../utils/cairoTime';

export type LaunchPopup = {
  id: string;
  enabled: boolean;
  imageUrl: string;
  targetType: 'none' | 'offers' | 'store' | 'product';
  targetId: string;
  startsAt: string;
  endsAt: string;
  frequency: 'once' | 'daily' | 'every_open';
};

type GalleryImage = { id: string; url: string; title: string };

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

/** Dashboard form for the image the customer app shows once on opening. */
export function LaunchPopupManager({
  initial,
  stores,
  products,
  gallery,
  onSaved,
}: {
  initial: LaunchPopup | null;
  stores: Store[];
  products: Product[];
  gallery: GalleryImage[];
  onSaved: (message: string) => void;
}) {
  const [enabled, setEnabled] = useState(initial?.enabled ?? false);
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? '');
  const [targetType, setTargetType] = useState<LaunchPopup['targetType']>(initial?.targetType ?? 'offers');
  const [targetId, setTargetId] = useState(initial?.targetId ?? '');
  const [frequency, setFrequency] = useState<LaunchPopup['frequency']>(initial?.frequency ?? 'once');
  const [startsAt, setStartsAt] = useState(cairoDateInput(initial?.startsAt ?? Date.now()));
  const [endsAt, setEndsAt] = useState(cairoDateInput(initial?.endsAt ?? Date.now() + 7 * 86400000));
  const [productSearch, setProductSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!initial) return;
    setEnabled(initial.enabled);
    setImageUrl(initial.imageUrl);
    setTargetType(initial.targetType);
    setTargetId(initial.targetId);
    setFrequency(initial.frequency);
    setStartsAt(cairoDateInput(initial.startsAt));
    setEndsAt(cairoDateInput(initial.endsAt));
  }, [initial?.id]);

  const foundProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    const list = query
      ? products.filter(product => product.name.toLowerCase().includes(query) || product.storeName?.toLowerCase().includes(query))
      : products;
    return list.slice(0, 30);
  }, [products, productSearch]);
  const chosenProduct = targetType === 'product' ? products.find(product => product.id === targetId) : undefined;

  const live = Boolean(initial?.enabled && Date.parse(initial.startsAt) <= Date.now() && Date.now() <= Date.parse(initial.endsAt));

  async function upload(file: File) {
    setUploading(true);
    setError('');
    try {
      const result = await uploadCatalogImage('banners', 'launch-popup', file);
      setImageUrl(result.url);
    } catch (err: any) {
      setError(/fetch|network/i.test(err?.message || '')
        ? 'تعذر رفع الصورة: حاوية الصور على Cloudflare لا تسمح بالرفع من هذا الموقع (إعداد CORS). اختر صورة من الصور الموجودة بجانب الزر إلى أن يُضبط الإعداد.'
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
        launchPopup: { enabled, imageUrl: imageUrl.trim(), targetType, targetId, frequency, ...range },
      });
      onSaved(enabled ? 'تم حفظ النافذة، وستظهر للعملاء عند فتح التطبيق.' : 'تم حفظ النافذة وهي متوقفة الآن.');
    } catch (err: any) {
      setError(err.message || 'تعذر حفظ النافذة.');
    } finally {
      setBusy(false);
    }
  }

  const field = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500';

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5" aria-labelledby="launch-popup-title">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 id="launch-popup-title" className="text-base font-black text-slate-900">النافذة المنبثقة عند فتح التطبيق</h2>
          <p className="text-xs text-slate-500 mt-0.5">صورة عرض تظهر للعميل فوق الصفحة الرئيسية، ويغلقها بزر ✕ أو يضغط عليها فتفتح الوجهة التي تختارها.</p>
        </div>
        <span className={`text-xs font-black px-2.5 py-1 rounded-full ${live ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
          {live ? 'تظهر الآن' : initial?.enabled ? 'خارج موعدها' : 'متوقفة'}
        </span>
      </div>

      <form onSubmit={save} className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <div>
          <div className="aspect-[4/5] rounded-2xl bg-slate-900/90 p-4 flex items-center justify-center relative">
            {imageUrl ? (
              <img src={imageUrl} alt="معاينة النافذة" className="max-h-full max-w-full rounded-xl object-contain" />
            ) : (
              <span className="text-xs text-slate-300 text-center">اختر صورة لترى شكلها على الهاتف</span>
            )}
            <span aria-hidden className="absolute top-2 left-2 w-7 h-7 rounded-full bg-white/90 text-slate-700 text-sm flex items-center justify-center">✕</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">أفضل مقاس: صورة طولية 4:5 مثل 1080×1350، والنص داخل الصورة واضح وكبير.</p>
        </div>

        <div className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} className="w-4 h-4 accent-orange-600" />
            تفعيل النافذة
          </label>

          <div>
            <span className="block text-xs font-black text-slate-700 mb-1.5">الصورة</span>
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

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="block text-xs font-black text-slate-700 mb-1.5">عند الضغط على الصورة</span>
              <select value={targetType} onChange={event => { setTargetType(event.target.value as LaunchPopup['targetType']); setTargetId(''); }} className={field}>
                {targets.map(target => <option key={target.value} value={target.value}>{target.label}</option>)}
              </select>
            </label>
            {targetType === 'store' && (
              <label className="block">
                <span className="block text-xs font-black text-slate-700 mb-1.5">المتجر</span>
                <select value={targetId} onChange={event => setTargetId(event.target.value)} className={field}>
                  <option value="">اختر المتجر</option>
                  {stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
                </select>
              </label>
            )}
            {targetType === 'product' && (
              <div>
                <span className="block text-xs font-black text-slate-700 mb-1.5">المنتج</span>
                <input value={productSearch} onChange={event => setProductSearch(event.target.value)} placeholder="ابحث باسم المنتج أو المتجر" className={field} />
                <select value={targetId} onChange={event => setTargetId(event.target.value)} className={field + ' mt-2'} size={4}>
                  {chosenProduct && !foundProducts.includes(chosenProduct) && <option value={chosenProduct.id}>{chosenProduct.name}</option>}
                  {foundProducts.map(product => <option key={product.id} value={product.id}>{product.name}{product.storeName ? ` (${product.storeName})` : ''}</option>)}
                </select>
              </div>
            )}
          </div>

          <fieldset>
            <legend className="block text-xs font-black text-slate-700 mb-1.5">كم مرة تظهر للعميل</legend>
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
              <span className="block text-xs font-black text-slate-700 mb-1.5">تبدأ (بتوقيت القاهرة)</span>
              <input type="datetime-local" value={startsAt} onChange={event => setStartsAt(event.target.value)} className={field} />
            </label>
            <label className="block">
              <span className="block text-xs font-black text-slate-700 mb-1.5">تنتهي</span>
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
            <span className="text-[11px] text-slate-500">كل حفظ يعيد إظهار النافذة لكل العملاء، حتى لمن أغلقها من قبل.</span>
          </div>
        </div>
      </form>
    </section>
  );
}
