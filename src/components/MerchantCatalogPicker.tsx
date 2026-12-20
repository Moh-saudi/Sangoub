import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  PlusCircle,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { operationsApi } from '../lib/operationsApi';
import { validateCatalogImage } from '../lib/catalogImages';
import type { Product, Store } from '../types';
import {
  getMerchantCategorySuggestions,
  normalizeStoreVertical,
} from '../utils/catalogFiltering';
import { customerMessage } from '../utils/customerMessage';
import { MerchantProductImage } from './MerchantProductImage';
import { StoreProductOptionPicker } from './StoreProductOptionPicker';
import './merchant-catalog.css';

type Definition = Pick<Product, 'id' | 'name' | 'description' | 'category' | 'imageUrl'>;

export interface CreateMerchantProductInput {
  name: string;
  nameEn?: string;
  category: string;
  description?: string;
  merchantPrice: number;
  barcode?: string;
  stockQuantity?: number;
  maxPerOrder?: number;
  inStock?: boolean;
  imageUrl?: string;
  optionGroups?: Array<{
    id?: string;
    title: string;
    required?: boolean;
    multiple?: boolean;
    options: Array<{ name: string; price: number }>;
  }>;
}

interface DraftOptionGroup {
  id: string;
  title: string;
  required: boolean;
  multiple: boolean;
  options: Array<{ id: string; name: string; price: string }>;
}

const verticalLabelMap: Record<ReturnType<typeof normalizeStoreVertical>, string> = {
  food: 'المطاعم والأغذية',
  pharmacy: 'الصيدلية والعناية الطبية',
  grocery: 'السوبرماركت والبقالة',
  general: 'متجرك',
};

export function MerchantCatalogPicker({
  products,
  store,
  onLink,
  onCreateProduct,
  onClose,
}: {
  products: Product[];
  store?: Store;
  onLink: (id: string, price: number, existingProductId?: string) => Promise<void>;
  onCreateProduct?: (
    input: CreateMerchantProductInput,
    imageFile?: File | null,
  ) => Promise<Product | void>;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'catalog' | 'custom'>('catalog');
  const [items, setItems] = useState<Definition[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [existingId, setExistingId] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Definition | null>(null);
  const [price, setPrice] = useState('');
  const [showAllVerticals, setShowAllVerticals] = useState(false);
  const [selectedCatFilter, setSelectedCatFilter] = useState('all');

  const storeVertical = normalizeStoreVertical(store?.type, store?.category);
  const commissionRate = Number(store?.commissionRate || 0);

  // Custom product creation state
  const existingStoreCategories = useMemo(
    () =>
      Array.from(
        new Set(products.map((p) => String(p.category || '').trim()).filter(Boolean)),
      ),
    [products],
  );
  const categorySuggestions = useMemo(
    () =>
      getMerchantCategorySuggestions(
        store?.type,
        store?.category,
        existingStoreCategories,
      ),
    [store?.type, store?.category, existingStoreCategories],
  );

  const [customName, setCustomName] = useState('');
  const [customNameEn, setCustomNameEn] = useState('');
  const [customCategoryChoice, setCustomCategoryChoice] = useState<string>(
    () => categorySuggestions[0] || 'أصناف متنوعة',
  );
  const [customCategoryOther, setCustomCategoryOther] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customBarcode, setCustomBarcode] = useState('');
  const [customStockQty, setCustomStockQty] = useState('50');
  const [customMaxPerOrder, setCustomMaxPerOrder] = useState('20');
  const [customInStock, setCustomInStock] = useState(true);
  const [customImageFile, setCustomImageFile] = useState<File | null>(null);
  const [customImagePreview, setCustomImagePreview] = useState('');
  const [optionGroups, setOptionGroups] = useState<DraftOptionGroup[]>([]);

  const generation = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const customNameInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  const linked = new Set(products.map((p) => p.catalogProductId).filter(Boolean));
  const existingProducts = products.filter((p) => !p.catalogProductId);

  useEffect(() => {
    if (
      customCategoryChoice !== '__custom__' &&
      !categorySuggestions.includes(customCategoryChoice)
    ) {
      setCustomCategoryChoice(categorySuggestions[0] || 'أصناف متنوعة');
    }
  }, [categorySuggestions, customCategoryChoice]);

  useEffect(() => {
    return () => {
      if (customImagePreview) {
        URL.revokeObjectURL(customImagePreview);
      }
    };
  }, [customImagePreview]);

  async function load(next?: string) {
    const current = generation.current;
    setLoading(true);
    setError('');
    try {
      const result = await operationsApi('operations', {
        action: 'shared-catalog',
        query: query.trim(),
        ...(store?.type ? { storeType: store.type } : {}),
        ...(store?.category ? { storeCategory: store.category } : {}),
        ...(showAllVerticals ? { includeAll: true } : {}),
        ...(next ? { cursor: next } : {}),
      });
      if (current !== generation.current) return;
      setItems((previous) => [
        ...new Map(
          [...(next ? previous : []), ...(result?.items || [])].map((p) => [p.id, p]),
        ).values(),
      ]);
      setCursor(result?.nextCursor || null);
    } catch (e) {
      if (current === generation.current) {
        setError(customerMessage(e, 'تعذر تحميل المنتجات.'));
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    search.current?.focus();
    return () => {
      element?.close();
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'catalog') return;
    setCursor(null);
    setItems([]);
    setSelectedCatFilter('all');
    setLoading(true);
    const timer = setTimeout(() => void load(), query.trim() ? 220 : 0);
    return () => {
      generation.current++;
      clearTimeout(timer);
    };
  }, [query, showAllVerticals, activeTab]);

  useEffect(() => {
    if (
      activeTab !== 'catalog' ||
      !cursor ||
      loading ||
      busy ||
      !more.current ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void load(cursor);
      },
      { root: results.current, rootMargin: '100px' },
    );
    observer.observe(more.current);
    return () => observer.disconnect();
  }, [activeTab, cursor, loading, busy, query, showAllVerticals]);

  const resultCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const cat = String(item.category || '').trim() || 'عام';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [items]);

  const visibleItems = useMemo(() => {
    if (selectedCatFilter === 'all') return items;
    return items.filter(
      (item) => (String(item.category || '').trim() || 'عام') === selectedCatFilter,
    );
  }, [items, selectedCatFilter]);

  function openCustomCreator(prefillName = '') {
    setError('');
    setNotice('');
    if (prefillName.trim()) {
      setCustomName(prefillName.trim());
    }
    setActiveTab('custom');
    setTimeout(() => customNameInput.current?.focus(), 60);
  }

  function handleCustomImageSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      validateCatalogImage(file);
      if (customImagePreview) URL.revokeObjectURL(customImagePreview);
      setCustomImageFile(file);
      setCustomImagePreview(URL.createObjectURL(file));
      setError('');
    } catch (err) {
      setError(customerMessage(err, 'صورة المنتج غير صالحة.'));
    } finally {
      if (e.target) e.target.value = '';
    }
  }

  function clearCustomImage() {
    if (customImagePreview) URL.revokeObjectURL(customImagePreview);
    setCustomImageFile(null);
    setCustomImagePreview('');
  }

  function addOptionGroup() {
    setOptionGroups((prev) => [
      ...prev,
      {
        id: `grp-${Date.now()}-${prev.length}`,
        title: 'إضافات',
        required: false,
        multiple: false,
        options: [{ id: `opt-${Date.now()}-0`, name: '', price: '0' }],
      },
    ]);
  }

  function removeOptionGroup(groupId: string) {
    setOptionGroups((prev) => prev.filter((g) => g.id !== groupId));
  }

  function updateOptionGroup(
    groupId: string,
    patch: Partial<Pick<DraftOptionGroup, 'title' | 'required' | 'multiple'>>,
  ) {
    setOptionGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
    );
  }

  function addOptionItem(groupId: string) {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: [
                ...g.options,
                { id: `opt-${Date.now()}-${g.options.length}`, name: '', price: '0' },
              ],
            }
          : g,
      ),
    );
  }

  function updateOptionItem(
    groupId: string,
    optId: string,
    patch: { name?: string; price?: string },
  ) {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: g.options.map((o) => (o.id === optId ? { ...o, ...patch } : o)),
            }
          : g,
      ),
    );
  }

  function removeOptionItem(groupId: string, optId: string) {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options:
                g.options.length > 1
                  ? g.options.filter((o) => o.id !== optId)
                  : g.options,
            }
          : g,
      ),
    );
  }

  async function submitCatalogSelection() {
    if (busy || !selected || price === '') return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onLink(selected.id, Number(price), existingId || undefined);
      setNotice('تمت إضافة المنتج إلى متجرك بنجاح.');
      setSelected(null);
      setPrice('');
      setExistingId('');
    } catch (e) {
      setError(customerMessage(e, 'تعذر حفظ المنتج.'));
    } finally {
      setBusy(false);
    }
  }

  async function submitCustomProduct(e: FormEvent) {
    e.preventDefault();
    if (busy || !onCreateProduct) return;

    const cleanName = customName.trim();
    const resolvedCategory =
      customCategoryChoice === '__custom__'
        ? customCategoryOther.trim()
        : customCategoryChoice.trim();
    const parsedPrice = Number(customPrice);

    if (cleanName.length < 2) {
      setError('يرجى إدخال اسم المنتج بالعربية (حرفان على الأقل).');
      return;
    }
    if (!resolvedCategory) {
      setError('يرجى اختيار القسم أو كتابة اسم قسم مناسب للمنتج.');
      return;
    }
    if (customPrice === '' || !Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 100000) {
      setError('يرجى إدخال سعر بيع صحيح للمنتج.');
      return;
    }

    const sanitizedGroups = optionGroups
      .map((g) => ({
        id: g.id,
        title: g.title.trim(),
        required: g.required,
        multiple: g.multiple,
        options: g.options
          .map((o) => ({
            name: o.name.trim(),
            price: Number(o.price || 0),
          }))
          .filter((o) => o.name.length > 0 && Number.isFinite(o.price) && o.price >= 0),
      }))
      .filter((g) => g.title.length > 0 && g.options.length > 0);

    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onCreateProduct(
        {
          name: cleanName,
          nameEn: customNameEn.trim() || undefined,
          category: resolvedCategory,
          description: customDesc.trim() || undefined,
          merchantPrice: parsedPrice,
          barcode: customBarcode.trim() || undefined,
          stockQuantity: Number(customStockQty || 50),
          maxPerOrder: Number(customMaxPerOrder || 20),
          inStock: customInStock,
          ...(sanitizedGroups.length > 0 ? { optionGroups: sanitizedGroups } : {}),
        },
        customImageFile,
      );

      setNotice(`تم إنشاء منتج «${cleanName}» وإضافته إلى قائمة متجرك بنجاح.`);
      setCustomName('');
      setCustomNameEn('');
      setCustomCategoryOther('');
      setCustomPrice('');
      setCustomDesc('');
      setCustomBarcode('');
      setCustomStockQty('50');
      setCustomMaxPerOrder('20');
      setCustomInStock(true);
      setOptionGroups([]);
      clearCustomImage();
    } catch (err) {
      setError(customerMessage(err, 'تعذر إضافة المنتج الجديد إلى متجرك.'));
    } finally {
      setBusy(false);
    }
  }

  const catalogAppPrice =
    price !== '' && Number.isFinite(Number(price)) && commissionRate > 0
      ? Math.round(Number(price) * (1 + commissionRate / 100) * 100) / 100
      : null;

  const customAppPrice =
    customPrice !== '' && Number.isFinite(Number(customPrice)) && commissionRate > 0
      ? Math.round(Number(customPrice) * (1 + commissionRate / 100) * 100) / 100
      : null;

  return (
    <dialog
      ref={dialog}
      className="merchant-catalog-dialog"
      aria-label="إضافة منتج إلى المتجر"
      dir="rtl"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="merchant-catalog-layout">
        <header className="merchant-catalog-heading">
          <div>
            <h2>أضف منتجًا إلى متجرك</h2>
            <p>
              {activeTab === 'catalog'
                ? 'اختر من الكتالوج الموحّد المناسب لنشاطك، أو أنشئ منتجك الخاص.'
                : 'أدخل بيانات الصنف الجديد وحدد سعر البيع والصور والخيارات لمتجرك.'}
            </p>
          </div>
          <button
            type="button"
            className="merchant-catalog-close"
            aria-label="إغلاق"
            disabled={busy}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>

        {onCreateProduct && (
          <nav className="merchant-catalog-tabs" aria-label="طريقة إضافة المنتج">
            <button
              type="button"
              disabled={busy}
              aria-pressed={activeTab === 'catalog'}
              onClick={() => {
                setError('');
                setNotice('');
                setActiveTab('catalog');
              }}
              className={`merchant-catalog-tab ${activeTab === 'catalog' ? 'is-active' : ''}`}
            >
              <Layers size={16} />
              <span>الكتالوج الموحد</span>
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={activeTab === 'custom'}
              onClick={() => openCustomCreator(query)}
              className={`merchant-catalog-tab ${activeTab === 'custom' ? 'is-active' : ''}`}
            >
              <PlusCircle size={16} />
              <span>إنشاء منتج جديد</span>
            </button>
          </nav>
        )}

        {error && (
          <div role="alert" className="merchant-catalog-banner is-error">
            <span>{error}</span>
            {activeTab === 'catalog' && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void load()}
                className="underline font-bold cursor-pointer"
              >
                إعادة المحاولة
              </button>
            )}
          </div>
        )}

        {notice && (
          <div role="status" className="merchant-catalog-banner is-success">
            <Check size={15} className="shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {activeTab === 'catalog' ? (
          <>
            <label className="merchant-catalog-search">
              <Search size={20} aria-hidden="true" />
              <input
                ref={search}
                aria-label="البحث في الكتالوج العام"
                placeholder="اكتب اسم المنتج أو أول حرف…"
                value={query}
                disabled={busy}
                maxLength={120}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected(null);
                  setPrice('');
                  setExistingId('');
                  setNotice('');
                }}
              />
              {query && !busy && (
                <button
                  type="button"
                  aria-label="مسح البحث"
                  className="merchant-catalog-search-clear"
                  onClick={() => setQuery('')}
                >
                  <X size={16} />
                </button>
              )}
            </label>

            <div className="merchant-catalog-filters">
              {storeVertical !== 'general' && (
                <div className="merchant-catalog-scope-row">
                  <span className="merchant-catalog-scope-badge">
                    <SlidersHorizontal size={13} />
                    <span>
                      {showAllVerticals
                        ? 'عرض جميع أنشطة المنصة'
                        : `مصفّى لنشاط ${verticalLabelMap[storeVertical]}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={loading || busy}
                    onClick={() => setShowAllVerticals((prev) => !prev)}
                    className="merchant-catalog-scope-toggle"
                  >
                    {showAllVerticals
                      ? `العودة لنشاط ${verticalLabelMap[storeVertical]}`
                      : 'عرض كل الأنشطة'}
                  </button>
                </div>
              )}

              {resultCategories.length > 1 && (
                <div className="merchant-catalog-cat-pills">
                  <button
                    type="button"
                    onClick={() => setSelectedCatFilter('all')}
                    className={`merchant-catalog-cat-pill ${selectedCatFilter === 'all' ? 'is-active' : ''}`}
                  >
                    الكل ({items.length})
                  </button>
                  {resultCategories.map(([cat, count]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCatFilter(cat)}
                      className={`merchant-catalog-cat-pill ${selectedCatFilter === cat ? 'is-active' : ''}`}
                    >
                      {cat} ({count})
                    </button>
                  ))}
                </div>
              )}
            </div>

            {loading && (
              <p role="status" className="merchant-catalog-status">
                جارٍ البحث في الكتالوج…
              </p>
            )}

            <div ref={results} className="merchant-catalog-results">
              {!loading && visibleItems.length === 0 && !error && (
                <div className="merchant-catalog-empty">
                  <p>
                    {query.trim()
                      ? `لا توجد نتائج مطابقة لـ «${query.trim()}» ضمن الكتالوج.`
                      : 'لا توجد أصناف مطابقة حالياً. جرّب كلمة بحث أخرى.'}
                  </p>
                  {onCreateProduct && (
                    <button
                      type="button"
                      onClick={() => openCustomCreator(query)}
                      className="merchant-catalog-create-cta"
                    >
                      <PlusCircle size={16} />
                      <span>
                        {query.trim()
                          ? `إنشاء «${query.trim()}» كمنتج جديد في متجرك`
                          : 'إنشاء منتج جديد غير موجود في الكتالوج'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              <div className="merchant-catalog-grid">
                {visibleItems.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    disabled={busy || linked.has(p.id)}
                    onClick={() => {
                      setSelected(p);
                      setPrice('');
                      setExistingId('');
                    }}
                    aria-pressed={selected?.id === p.id}
                    className="merchant-catalog-card"
                    title={p.name}
                  >
                    <span className="merchant-catalog-photo">
                      <MerchantProductImage
                        src={p.imageUrl || (p as any).image_url}
                        name={p.name}
                      />
                    </span>
                    {linked.has(p.id) && (
                      <span className="merchant-catalog-added">
                        <Check size={12} className="inline" /> موجود بمتجرك
                      </span>
                    )}
                    <span className="merchant-catalog-card-copy">
                      <strong>{p.name}</strong>
                      <small>{p.category}</small>
                    </span>
                  </button>
                ))}
              </div>

              {cursor && (
                <button
                  ref={more}
                  type="button"
                  className="merchant-catalog-more"
                  disabled={loading || busy}
                  onClick={() => void load(cursor)}
                >
                  تحميل المزيد من الكتالوج
                </button>
              )}

              {onCreateProduct && !loading && visibleItems.length > 0 && (
                <div className="merchant-catalog-inline-create">
                  <span>لم تجد الصنف المطلوب بالمواصفات الخاصة بمتجرك؟</span>
                  <button
                    type="button"
                    onClick={() => openCustomCreator(query)}
                    className="merchant-catalog-inline-create-btn"
                  >
                    <Plus size={14} />
                    <span>
                      {query.trim()
                        ? `أضف «${query.trim()}» كمنتج جديد`
                        : 'أنشئ منتجًا جديدًا'}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {selected && (
              <div className="merchant-catalog-selection">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitCatalogSelection();
                  }}
                >
                  <div className="merchant-catalog-selection-summary">
                    <h3>{selected.name}</h3>
                    <p>
                      {existingId
                        ? 'سيُحفظ المنتج بمعرّفه وسعره الحاليين.'
                        : catalogAppPrice !== null
                          ? `سعر التاجر يدخل لحسابك — السعر الظاهر للعميل بعد إضافة النسبة: ${catalogAppPrice} ج.م`
                          : 'حدد سعر البيع. يمكنك تفعيل توفره أو التعديل عليه بعد الإضافة.'}
                    </p>
                    {existingProducts.length > 0 && (
                      <details open={Boolean(existingId)}>
                        <summary>المنتج موجود عندي بالفعل</summary>
                        <label>
                          ربط بسجل قائم في متجري
                          <select
                            aria-label="ربط بسجل قائم في متجري"
                            value={existingId}
                            onChange={(e) => {
                              setExistingId(e.target.value);
                              setPrice(
                                e.target.value
                                  ? String(
                                      products.find((p) => p.id === e.target.value)
                                        ?.merchantPrice ??
                                        products.find((p) => p.id === e.target.value)
                                          ?.price ??
                                        '',
                                    )
                                  : '',
                              );
                            }}
                          >
                            <option value="">إضافة منتج إلى متجري</option>
                            {existingProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </details>
                    )}
                  </div>
                  <label>
                    سعر البيع — ج.م
                    <input
                      aria-label="سعر البيع في متجرك"
                      disabled={Boolean(existingId)}
                      type="number"
                      min="0"
                      max="100000"
                      step="0.01"
                      required
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="0.00"
                    />
                  </label>
                  <button
                    className="merchant-catalog-submit"
                    aria-label="ربط المنتج بمتجري"
                    disabled={busy || price === ''}
                    type="submit"
                  >
                    {busy ? 'جارٍ الحفظ…' : 'إضافة المنتج'}
                  </button>
                </form>
              </div>
            )}
          </>
        ) : (
          <form onSubmit={submitCustomProduct} className="merchant-catalog-custom">
            <div className="merchant-catalog-custom-grid">
              <div className="merchant-catalog-custom-main">
                <div className="merchant-catalog-field-row">
                  <label className="merchant-catalog-field">
                    <span>
                      اسم المنتج بالعربية <em className="text-rose-600 not-italic">*</em>
                    </span>
                    <input
                      ref={customNameInput}
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      disabled={busy}
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="مثال: ساندوتش شاورما سوري دبل"
                    />
                  </label>

                  <label className="merchant-catalog-field">
                    <span>الاسم بالإنجليزية (اختياري)</span>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={120}
                      disabled={busy}
                      value={customNameEn}
                      onChange={(e) => setCustomNameEn(e.target.value)}
                      placeholder="Double Syrian Shawarma"
                    />
                  </label>
                </div>

                <div className="merchant-catalog-field-row">
                  <label className="merchant-catalog-field">
                    <span>
                      القسم / التصنيف <em className="text-rose-600 not-italic">*</em>
                    </span>
                    <select
                      disabled={busy}
                      value={customCategoryChoice}
                      onChange={(e) => setCustomCategoryChoice(e.target.value)}
                    >
                      {categorySuggestions.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value="__custom__">+ إضافة تصنيف مخصص</option>
                    </select>
                  </label>

                  <label className="merchant-catalog-field">
                    <span>
                      سعر المتجر — ج.م <em className="text-rose-600 not-italic">*</em>
                    </span>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="0.01"
                      required
                      disabled={busy}
                      value={customPrice}
                      onChange={(e) => setCustomPrice(e.target.value)}
                      placeholder="0.00"
                    />
                    {customAppPrice !== null && (
                      <small className="merchant-catalog-hint">
                        السعر الظاهر للعميل على التطبيق: <strong>{customAppPrice} ج.م</strong>
                      </small>
                    )}
                  </label>
                </div>

                {customCategoryChoice === '__custom__' && (
                  <label className="merchant-catalog-field">
                    <span>
                      اسم التصنيف الجديد <em className="text-rose-600 not-italic">*</em>
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      disabled={busy}
                      value={customCategoryOther}
                      onChange={(e) => setCustomCategoryOther(e.target.value)}
                      placeholder="اكتب اسم القسم مثل: أطباق الشيف أو وجبات عائلية"
                    />
                  </label>
                )}

                <label className="merchant-catalog-field">
                  <span>وصف المنتج والمكونات (اختياري)</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    disabled={busy}
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    placeholder="اكتب وصفاً مختصراً للمكونات أو الحجم يظهر للعميل قبل الطلب…"
                  />
                </label>

                <details className="merchant-catalog-accordion">
                  <summary>
                    <Sparkles size={15} />
                    <span>
                      خيارات وإضافات المنتج (أحجام، صوصات، إضافات…)
                      {optionGroups.length > 0 ? ` (${optionGroups.length})` : ''}
                    </span>
                  </summary>
                  <div className="merchant-catalog-accordion-body">
                    <p className="merchant-catalog-hint">
                      تتيح للعميل اختيار الحجم أو الإضافات (مثلاً: صغير / وسط / كبير، أو إضافة جبنة) عند الطلب.
                    </p>
                    {optionGroups.map((group) => (
                      <div key={group.id} className="merchant-catalog-option-group">
                        <div className="merchant-catalog-option-group-head">
                          <input
                            type="text"
                            maxLength={120}
                            disabled={busy}
                            value={group.title}
                            onChange={(e) =>
                              updateOptionGroup(group.id, { title: e.target.value })
                            }
                            placeholder="اسم المجموعة (مثال: اختر الحجم)"
                          />
                          <label className="merchant-catalog-inline-check">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={group.required}
                              onChange={(e) =>
                                updateOptionGroup(group.id, { required: e.target.checked })
                              }
                            />
                            <span>إجباري</span>
                          </label>
                          <label className="merchant-catalog-inline-check">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={group.multiple}
                              onChange={(e) =>
                                updateOptionGroup(group.id, { multiple: e.target.checked })
                              }
                            />
                            <span>اختيار متعدد</span>
                          </label>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => removeOptionGroup(group.id)}
                            aria-label="حذف المجموعة"
                            className="merchant-catalog-icon-danger"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>

                        <div className="merchant-catalog-option-list">
                          {group.options.map((opt) => (
                            <div key={opt.id} className="merchant-catalog-option-row">
                              <input
                                type="text"
                                maxLength={120}
                                disabled={busy}
                                value={opt.name}
                                onChange={(e) =>
                                  updateOptionItem(group.id, opt.id, {
                                    name: e.target.value,
                                  })
                                }
                                placeholder="اسم الخيار (مثال: وسط)"
                              />
                              <input
                                type="number"
                                min="0"
                                max="100000"
                                step="any"
                                disabled={busy}
                                value={opt.price}
                                onChange={(e) =>
                                  updateOptionItem(group.id, opt.id, {
                                    price: e.target.value,
                                  })
                                }
                                placeholder="0"
                              />
                              <button
                                type="button"
                                disabled={busy || group.options.length <= 1}
                                onClick={() => removeOptionItem(group.id, opt.id)}
                                aria-label="حذف الخيار"
                                className="merchant-catalog-icon-danger"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => addOptionItem(group.id)}
                            className="merchant-catalog-add-subbtn"
                          >
                            <Plus size={13} />
                            <span>إضافة خيار</span>
                          </button>
                          <StoreProductOptionPicker
                            products={products.filter((p) => !p.archived)}
                            existingNames={group.options.map((o) => o.name)}
                            priceMode="merchant"
                            disabled={busy}
                            onPick={(item) => {
                              setOptionGroups((prev) =>
                                prev.map((g) => {
                                  if (g.id !== group.id) return g;
                                  if (
                                    g.options.some(
                                      (o) =>
                                        o.name.trim().toLowerCase() ===
                                        item.name.trim().toLowerCase(),
                                    )
                                  ) {
                                    return g;
                                  }
                                  const onlyBlank =
                                    g.options.length === 1 && !g.options[0].name.trim();
                                  const newOpt = {
                                    id: `opt-${Date.now()}-${g.options.length}`,
                                    name: item.name,
                                    price: String(item.price),
                                  };
                                  return {
                                    ...g,
                                    options: onlyBlank ? [newOpt] : [...g.options, newOpt],
                                  };
                                }),
                              );
                            }}
                          />
                        </div>
                      </div>
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={addOptionGroup}
                      className="merchant-catalog-add-group-btn"
                    >
                      <Plus size={15} />
                      <span>إضافة مجموعة خيارات (حجم / إضافات)</span>
                    </button>
                  </div>
                </details>

                <details className="merchant-catalog-accordion">
                  <summary>
                    <SlidersHorizontal size={15} />
                    <span>إعدادات المخزون والباركود</span>
                  </summary>
                  <div className="merchant-catalog-accordion-body">
                    <div className="merchant-catalog-field-row">
                      <label className="merchant-catalog-field">
                        <span>الكمية المبدئية المتوفرة</span>
                        <input
                          type="number"
                          min="0"
                          max="1000000"
                          disabled={busy}
                          value={customStockQty}
                          onChange={(e) => setCustomStockQty(e.target.value)}
                        />
                      </label>
                      <label className="merchant-catalog-field">
                        <span>الحد الأقصى للطلب الواحد</span>
                        <input
                          type="number"
                          min="1"
                          max="1000"
                          disabled={busy}
                          value={customMaxPerOrder}
                          onChange={(e) => setCustomMaxPerOrder(e.target.value)}
                        />
                      </label>
                    </div>
                    <label className="merchant-catalog-field">
                      <span>الباركود / كود الصنف (اختياري)</span>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={80}
                        disabled={busy}
                        value={customBarcode}
                        onChange={(e) => setCustomBarcode(e.target.value)}
                        placeholder="622..."
                      />
                    </label>
                  </div>
                </details>
              </div>

              <aside className="merchant-catalog-custom-side">
                <div className="merchant-catalog-image-box">
                  <span className="merchant-catalog-image-title">صورة المنتج (اختياري)</span>
                  <div className="merchant-catalog-image-preview">
                    {customImagePreview ? (
                      <>
                        <img src={customImagePreview} alt="معاينة صورة المنتج" />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={clearCustomImage}
                          aria-label="إزالة الصورة"
                          className="merchant-catalog-image-remove"
                        >
                          <X size={15} />
                        </button>
                      </>
                    ) : (
                      <div className="merchant-catalog-image-placeholder">
                        <ImagePlus size={28} />
                        <span>JPG أو PNG أو WebP</span>
                      </div>
                    )}
                  </div>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={busy}
                    onChange={handleCustomImageSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                    className="merchant-catalog-image-btn"
                  >
                    <ImagePlus size={15} />
                    <span>{customImagePreview ? 'تغيير الصورة' : 'رفع صورة المنتج'}</span>
                  </button>
                </div>

                <label className="merchant-catalog-stock-toggle">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={customInStock}
                    onChange={(e) => setCustomInStock(e.target.checked)}
                  />
                  <div>
                    <strong>متاح للطلب فور الإضافة</strong>
                    <small>يمكنك إيقافه أو تفعيله في أي وقت من قائمة المنتجات.</small>
                  </div>
                </label>
              </aside>
            </div>

            <div className="merchant-catalog-custom-footer">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="merchant-catalog-cancel-btn"
              >
                إغلاق
              </button>
              <button
                type="submit"
                disabled={busy || !customName.trim() || customPrice === ''}
                className="merchant-catalog-submit inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                <span>{busy ? 'جارٍ حفظ المنتج…' : 'حفظ وإضافة المنتج للمتجر'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
