import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Package,
  PackagePlus,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { Product, ProductOption, ProductOptionGroup } from '../types';
import { MerchantModal } from './ui/MerchantModal';
import { MerchantProductImage } from './MerchantProductImage';
import { formatEGP } from '../utils/orderCalculations';
import { getOptionPriceValue, isMultiSelectGroup } from '../utils/productVariants';

export interface UpdateMerchantProductInput {
  name: string;
  nameEn?: string;
  category: string;
  description?: string;
  merchantPrice: number;
  optionGroups: Array<{
    id: string;
    title: string;
    required: boolean;
    multiple: boolean;
    options: ProductOption[];
  }>;
}

interface DraftOptionItem {
  id: string;
  /** The option as it was saved: how it is priced, its code, whether it is on sale. */
  saved?: ProductOption;
  name: string;
  price: string;
}

interface DraftOptionGroup {
  id: string;
  saved?: ProductOptionGroup;
  title: string;
  required: boolean;
  multiple: boolean;
  options: DraftOptionItem[];
}

export function MerchantProductEditModal({
  product,
  storeProducts = [],
  categories,
  storeCommissionRate = 0,
  initialTab = 'details',
  onSave,
  onClose,
}: {
  product: Product;
  storeProducts?: Product[];
  categories: string[];
  storeCommissionRate?: number;
  initialTab?: 'details' | 'options';
  onSave: (productId: string, input: UpdateMerchantProductInput) => Promise<Product | void>;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'details' | 'options'>(initialTab);
  const [name, setName] = useState(product.name || '');
  const [nameEn, setNameEn] = useState(product.nameEn || '');
  const [category, setCategory] = useState(product.category || '');
  const [merchantPrice, setMerchantPrice] = useState(
    String(product.merchantPrice ?? product.price ?? ''),
  );
  const [description, setDescription] = useState(product.description || '');
  const [optionGroups, setOptionGroups] = useState<DraftOptionGroup[]>(() =>
    (product.optionGroups || []).map((g, gIdx) => ({
      id: g.id || `grp-${Date.now()}-${gIdx}`,
      saved: g,
      title: g.title || 'إضافات',
      required: g.required === true,
      multiple: isMultiSelectGroup(g),
      options: (g.options || []).map((o, oIdx) => ({
        id: `opt-${Date.now()}-${gIdx}-${oIdx}`,
        saved: o,
        name: o.name || '',
        price: String(getOptionPriceValue(o)),
      })),
    })),
  );
  const [activeGroupId, setActiveGroupId] = useState<string | null>(
    () => (product.optionGroups || [])[0]?.id || null,
  );
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategory, setPickerCategory] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const sameStoreProducts = useMemo(
    () => storeProducts.filter((p) => !p.archived && p.id !== product.id),
    [storeProducts, product.id],
  );

  const pickerCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of sameStoreProducts) {
      const cat = String(p.category || '').trim() || 'عام';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([label, count]) => ({ label, count }));
  }, [sameStoreProducts]);

  const filteredPickerProducts = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return sameStoreProducts
      .filter((p) => {
        if (pickerCategory !== 'all' && (String(p.category || '').trim() || 'عام') !== pickerCategory) {
          return false;
        }
        if (!q) return true;
        return `${p.name} ${p.category || ''}`.toLowerCase().includes(q);
      })
      .slice(0, 80);
  }, [sameStoreProducts, pickerQuery, pickerCategory]);

  const resolvedActiveGroupId = useMemo(() => {
    if (activeGroupId && optionGroups.some((g) => g.id === activeGroupId)) {
      return activeGroupId;
    }
    return optionGroups[0]?.id || null;
  }, [activeGroupId, optionGroups]);

  const activeGroup = useMemo(
    () => optionGroups.find((g) => g.id === resolvedActiveGroupId) || null,
    [optionGroups, resolvedActiveGroupId],
  );

  const activeGroupOptionNames = useMemo(() => {
    if (!activeGroup) return new Set<string>();
    return new Set(
      activeGroup.options
        .map((o) => o.name.trim().toLowerCase())
        .filter(Boolean),
    );
  }, [activeGroup]);

  const totalOptionsCount = useMemo(
    () =>
      optionGroups.reduce(
        (sum, g) => sum + g.options.filter((o) => o.name.trim().length > 0).length,
        0,
      ),
    [optionGroups],
  );

  const parsedPrice = Number(merchantPrice);
  const hasValidPrice = merchantPrice !== '' && Number.isFinite(parsedPrice) && parsedPrice >= 0;
  const previewAppPrice =
    hasValidPrice && parsedPrice > 0 && storeCommissionRate > 0
      ? Math.round(parsedPrice * (1 + storeCommissionRate / 100) * 100) / 100
      : null;

  function addOptionGroup() {
    const id = `grp-${Date.now()}-${optionGroups.length}`;
    setOptionGroups((prev) => [
      ...prev,
      {
        id,
        title: prev.length === 0 ? 'إضافات' : `مجموعة خيارات ${prev.length + 1}`,
        required: false,
        multiple: true,
        options: [{ id: `opt-${Date.now()}-0`, name: '', price: '0' }],
      },
    ]);
    setActiveGroupId(id);
  }

  function removeOptionGroup(groupId: string) {
    setOptionGroups((prev) => {
      const next = prev.filter((g) => g.id !== groupId);
      if (activeGroupId === groupId) {
        setActiveGroupId(next[0]?.id || null);
      }
      return next;
    });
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
    optionId: string,
    patch: Partial<Pick<DraftOptionItem, 'name' | 'price'>>,
  ) {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: g.options.map((o) => (o.id === optionId ? { ...o, ...patch } : o)),
            }
          : g,
      ),
    );
  }

  function removeOptionItem(groupId: string, optionId: string) {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, options: g.options.filter((o) => o.id !== optionId) }
          : g,
      ),
    );
  }

  function handleToggleStoreProduct(item: Product) {
    const cleanName = item.name.trim();
    const rawPrice = Number(item.merchantPrice ?? item.price ?? 0);
    const safePrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
    const lowerName = cleanName.toLowerCase();

    if (!resolvedActiveGroupId) {
      const newGroupId = `grp-${Date.now()}-0`;
      setOptionGroups([
        {
          id: newGroupId,
          title: 'إضافات',
          required: false,
          multiple: true,
          options: [
            {
              id: `opt-${Date.now()}-0`,
              name: cleanName,
              price: String(safePrice),
            },
          ],
        },
      ]);
      setActiveGroupId(newGroupId);
      return;
    }

    setOptionGroups((prev) =>
      prev.map((g) => {
        if (g.id !== resolvedActiveGroupId) return g;
        const existingIdx = g.options.findIndex(
          (o) => o.name.trim().toLowerCase() === lowerName,
        );
        if (existingIdx >= 0) {
          const remaining = g.options.filter((_, idx) => idx !== existingIdx);
          return {
            ...g,
            options:
              remaining.length > 0
                ? remaining
                : [{ id: `opt-${Date.now()}-0`, name: '', price: '0' }],
          };
        }
        const onlyBlank = g.options.length === 1 && !g.options[0].name.trim();
        const newOpt: DraftOptionItem = {
          id: `opt-${Date.now()}-${g.options.length}`,
          name: cleanName,
          price: String(safePrice),
        };
        return {
          ...g,
          options: onlyBlank ? [newOpt] : [...g.options, newOpt],
        };
      }),
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanCategory = category.trim();
    const cleanPrice = Number(merchantPrice);

    if (cleanName.length < 2 || cleanName.length > 120) {
      setActiveTab('details');
      setError('اسم الصنف يجب أن يكون بين حرفين و120 حرفًا.');
      return;
    }
    if (!cleanCategory) {
      setActiveTab('details');
      setError('يرجى إدخال أو اختيار القسم / التصنيف.');
      return;
    }
    if (merchantPrice === '' || !Number.isFinite(cleanPrice) || cleanPrice < 0 || cleanPrice > 100000) {
      setActiveTab('details');
      setError('يرجى إدخال سعر بيع صحيح.');
      return;
    }

    const sanitizedGroups: UpdateMerchantProductInput['optionGroups'] = [];
    for (const g of optionGroups) {
      const validOpts = g.options
        .map((o) => {
          const price = Number(o.price === '' ? 0 : o.price);
          const unchanged = o.saved && price === getOptionPriceValue(o.saved);
          return {
            ...o.saved,
            name: o.name.trim(),
            price: unchanged ? Number(o.saved!.price) || 0 : price,
            ...(o.saved?.priceValue !== undefined ? { priceValue: price } : {}),
          };
        })
        .filter((o) => o.name.length > 0);
      const title = g.title.trim() || (validOpts.length > 0 ? 'إضافات' : '');
      if (!title && validOpts.length === 0) continue;
      if (validOpts.length === 0) {
        setActiveTab('options');
        setError(`أضف خيارًا واحدًا على الأقل داخل مجموعة «${title}».`);
        return;
      }
      if (validOpts.some((o) => !Number.isFinite(o.price) || o.price < 0 || o.price > 100000)) {
        setActiveTab('options');
        setError(`راجع أسعار الإضافات داخل مجموعة «${title}».`);
        return;
      }
      sanitizedGroups.push({
        ...g.saved,
        ...(g.saved && g.multiple !== isMultiSelectGroup(g.saved)
          ? { selectionType: g.multiple ? 'multiple' as const : 'single' as const, type: g.multiple ? 'checkbox' as const : 'radio' as const }
          : {}),
        id: g.id,
        title,
        required: g.required,
        multiple: g.multiple,
        options: validOpts,
      });
    }

    setBusy(true);
    setError('');
    try {
      await onSave(product.id, {
        name: cleanName,
        nameEn: nameEn.trim() || undefined,
        category: cleanCategory,
        description: description.trim() || undefined,
        merchantPrice: Math.round(cleanPrice * 100) / 100,
        optionGroups: sanitizedGroups,
      });
      onClose();
    } catch (err) {
      setError((err as Error)?.message || 'تعذر حفظ تعديلات الصنف.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <MerchantModal
      onClose={busy ? () => {} : onClose}
      busy={busy}
      title="تعديل الصنف والإضافات"
      subtitle={product.name}
      icon={<SlidersHorizontal size={18} className="text-white" />}
      size="4xl"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      headerExtra={
        hasValidPrice ? (
          <span className="hidden sm:inline-flex items-center px-3 py-1 rounded-xl bg-orange-50 border border-orange-200 text-[#FF5900] text-xs font-black font-mono">
            {formatEGP(parsedPrice)}
          </span>
        ) : null
      }
      footer={
        <div className="w-full flex flex-col gap-2.5" dir="rtl">
          {error && (
            <div
              role="alert"
              className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
            >
              <AlertCircle size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
              <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">
                سعر المتجر:{' '}
                <strong className="font-mono text-slate-900">
                  {hasValidPrice ? formatEGP(parsedPrice) : '—'}
                </strong>
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  optionGroups.length > 0 && totalOptionsCount > 0
                    ? 'bg-violet-50 border-violet-200 text-violet-800'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                {optionGroups.length > 0 && totalOptionsCount > 0
                  ? `${optionGroups.length} مجموعات · ${totalOptionsCount} إضافة`
                  : 'بدون إضافات'}
              </span>
            </div>

            <div className="flex items-center gap-2 mr-auto">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="h-9 px-4 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                إلغاء
              </button>
              <button
                type="submit"
                form="merchant-product-edit-form"
                disabled={busy}
                className="h-9 px-5 bg-[#FF5900] hover:bg-[#d94b00] text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs transition-colors"
              >
                <Check size={15} />
                <span>{busy ? 'جارٍ الحفظ…' : 'حفظ التعديلات'}</span>
              </button>
            </div>
          </div>
        </div>
      }
    >
      {/* Pinned 2-Tab Navigation */}
      <div className="px-4 sm:px-5 pt-2.5 bg-white border-b border-slate-200 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('details')}
          className={`px-4 py-2.5 text-xs font-extrabold border-b-2 transition-colors inline-flex items-center gap-2 cursor-pointer ${
            activeTab === 'details'
              ? 'border-[#FF5900] text-[#FF5900] bg-orange-50/50 rounded-t-xl'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Package size={15} />
          <span>بيانات الصنف والسعر</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('options')}
          className={`px-4 py-2.5 text-xs font-extrabold border-b-2 transition-colors inline-flex items-center gap-2 cursor-pointer ${
            activeTab === 'options'
              ? 'border-[#FF5900] text-[#FF5900] bg-orange-50/50 rounded-t-xl'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <SlidersHorizontal size={15} />
          <span>الإضافات والخيارات</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-black font-mono ${
              totalOptionsCount > 0
                ? 'bg-violet-100 text-violet-800'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {optionGroups.length > 0 ? `${optionGroups.length} · ${totalOptionsCount}` : '0'}
          </span>
        </button>
      </div>

      {/* Main Form */}
      <form
        id="merchant-product-edit-form"
        onSubmit={handleSubmit}
        noValidate
        className="flex-1 min-h-0 flex flex-col overflow-hidden"
        dir="rtl"
      >
        {activeTab === 'details' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Compact Product Preview Banner */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3.5">
              <div className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0">
                <MerchantProductImage
                  src={product.imageUrl}
                  name={name || product.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-black text-slate-900 truncate font-['Cairo']">
                  {name.trim() || product.name}
                </div>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    {category.trim() || 'عام'}
                  </span>
                  {previewAppPrice != null && (
                    <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                      سعر العميل في التطبيق: {formatEGP(previewAppPrice)}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('options')}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 text-xs font-bold cursor-pointer shrink-0 transition-colors"
              >
                <PackagePlus size={14} />
                <span>إدارة الإضافات</span>
              </button>
            </div>

            {/* Clean 2-Column Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 block">
                <span className="text-xs font-bold text-slate-700">اسم الصنف (عربي) *</span>
                <input
                  type="text"
                  required
                  maxLength={120}
                  disabled={busy}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:ring-2 focus:ring-orange-100"
                />
              </label>

              <label className="space-y-1.5 block">
                <span className="text-xs font-bold text-slate-700">الاسم الإنجليزي (اختياري)</span>
                <input
                  type="text"
                  maxLength={120}
                  disabled={busy}
                  dir="ltr"
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FF5900] focus:ring-2 focus:ring-orange-100"
                />
              </label>

              <div className="space-y-1.5">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-bold text-slate-700">القسم / التصنيف *</span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    list="merchant-product-categories"
                    disabled={busy}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="مثال: كشري، طواجن، مشروبات"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#FF5900] focus:ring-2 focus:ring-orange-100"
                  />
                  <datalist id="merchant-product-categories">
                    {categories.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </label>
                {categories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {categories.slice(0, 8).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        disabled={busy}
                        onClick={() => setCategory(cat)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                          category.trim() === cat
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-amber-50 hover:border-amber-200'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <label className="space-y-1.5 block">
                <span className="text-xs font-bold text-slate-700">سعر البيع (ج.م) *</span>
                <input
                  type="number"
                  required
                  min="0"
                  max="100000"
                  step="any"
                  disabled={busy}
                  value={merchantPrice}
                  onChange={(e) => setMerchantPrice(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-extrabold font-mono text-slate-900 focus:outline-none focus:border-[#FF5900] focus:ring-2 focus:ring-orange-100"
                />
                {previewAppPrice != null && (
                  <span className="text-[11px] text-slate-500 block">
                    سيظهر للعميل في التطبيق بسعر {formatEGP(previewAppPrice)}
                    {storeCommissionRate > 0 ? ` (يشمل ${storeCommissionRate}%)` : ''}
                  </span>
                )}
              </label>
            </div>

            <label className="space-y-1.5 block">
              <span className="text-xs font-bold text-slate-700">وصف الصنف والمكونات (اختياري)</span>
              <textarea
                rows={3}
                maxLength={1000}
                disabled={busy}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="وصف مختصر للمكونات أو الحجم يظهر للعميل قبل الطلب…"
                className="w-full p-3 rounded-xl border border-slate-300 bg-white text-xs leading-relaxed text-slate-900 focus:outline-none focus:border-[#FF5900] focus:ring-2 focus:ring-orange-100"
              />
            </label>
          </div>
        ) : (
          /* Split 2-Column Add-ons Workspace */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
            {/* Right Column: Configured Option Groups */}
            <div className="lg:col-span-7 p-4 sm:p-5 lg:overflow-y-auto space-y-3 lg:border-l lg:border-slate-200">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h4 className="text-xs font-black text-slate-900 font-['Cairo']">
                    مجموعات الإضافات والخيارات ({optionGroups.length})
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    فعّل «اختيار متعدد» ليجمع العميل أكثر من إضافة (مثل عدس + حمص + تقلية).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={addOptionGroup}
                  className="h-8 px-3 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#FF5900] border border-orange-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Plus size={14} />
                  <span>مجموعة جديدة</span>
                </button>
              </div>

              {optionGroups.length === 0 ? (
                <div className="p-8 text-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 space-y-2.5">
                  <div className="w-11 h-11 mx-auto rounded-2xl bg-violet-50 border border-violet-200 text-violet-700 flex items-center justify-center">
                    <PackagePlus size={20} />
                  </div>
                  <p className="text-xs font-bold text-slate-800">
                    لا توجد إضافات على هذا الصنف بعد
                  </p>
                  <p className="text-[11px] text-slate-500 max-w-xs mx-auto leading-relaxed">
                    اضغط على أي صنف من قائمة أصناف المتجر المقابلة لإنشاء مجموعة «إضافات» تلقائياً، أو أضف مجموعة يدوياً.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={addOptionGroup}
                    className="h-8 px-4 rounded-xl bg-[#FF5900] hover:bg-[#d94b00] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>إضافة مجموعة خيارات</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {optionGroups.map((group) => {
                    const isActive = group.id === resolvedActiveGroupId;
                    return (
                      <div
                        key={group.id}
                        onClick={() => setActiveGroupId(group.id)}
                        className={`p-3.5 rounded-2xl border transition-all space-y-3 ${
                          isActive
                            ? 'bg-orange-50/30 border-[#FF5900]/60 ring-1 ring-[#FF5900]/20'
                            : 'bg-slate-50/80 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            type="text"
                            maxLength={120}
                            disabled={busy}
                            value={group.title}
                            onChange={(e) =>
                              updateOptionGroup(group.id, { title: e.target.value })
                            }
                            placeholder="عنوان المجموعة (مثال: إضافات الكشري)"
                            className="flex-1 min-w-[150px] h-9 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-[#FF5900]"
                          />

                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={group.required}
                            onClick={() =>
                              updateOptionGroup(group.id, { required: !group.required })
                            }
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                              group.required
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            إجباري
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={group.multiple}
                            onClick={() =>
                              updateOptionGroup(group.id, { multiple: !group.multiple })
                            }
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                              group.multiple
                                ? 'bg-violet-600 text-white border-violet-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            اختيار متعدد
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeOptionGroup(group.id);
                            }}
                            aria-label="حذف المجموعة"
                            className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>

                        {optionGroups.length > 1 && isActive && (
                          <div className="text-[10px] font-bold text-[#FF5900]">
                            المجموعة النشطة — أي صنف تختاره من القائمة المقابلة سيُضاف هنا
                          </div>
                        )}

                        <div className="space-y-2 pr-2.5 border-r-2 border-orange-200">
                          {group.options.map((opt) => (
                            <div key={opt.id} className="flex items-center gap-2">
                              <input
                                type="text"
                                maxLength={120}
                                disabled={busy}
                                value={opt.name}
                                onChange={(e) =>
                                  updateOptionItem(group.id, opt.id, { name: e.target.value })
                                }
                                placeholder="اسم الإضافة (مثال: عدس إضافي)"
                                className="flex-1 h-9 px-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#FF5900]"
                              />
                              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 h-9 shrink-0 focus-within:border-[#FF5900]">
                                {opt.saved?.pricingMode !== 'override' && <span className="text-[11px] text-slate-400 font-bold">+</span>}
                                <input
                                  type="number"
                                  min="0"
                                  max="100000"
                                  step="any"
                                  disabled={busy}
                                  value={opt.price}
                                  onChange={(e) =>
                                    updateOptionItem(group.id, opt.id, { price: e.target.value })
                                  }
                                  className="w-16 h-full text-xs font-bold text-center font-mono text-slate-900 focus:outline-none bg-transparent"
                                />
                                <span className="text-[10px] text-slate-500">ج.م</span>
                              </div>
                              <button
                                type="button"
                                disabled={busy || group.options.length <= 1}
                                onClick={() => removeOptionItem(group.id, opt.id)}
                                aria-label="حذف الخيار"
                                className="w-8 h-8 rounded-lg text-slate-300 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => addOptionItem(group.id)}
                            className="text-[11px] font-bold text-[#FF5900] hover:underline inline-flex items-center gap-1 pt-0.5 cursor-pointer"
                          >
                            <Plus size={12} />
                            <span>إضافة خيار يدوي</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Left Column: Dedicated 1-Click Store Products Picker */}
            <aside className="lg:col-span-5 bg-slate-50/90 border-t lg:border-t-0 border-slate-200 flex flex-col min-h-[300px] lg:min-h-0 lg:overflow-hidden">
              <div className="p-3.5 sm:p-4 bg-white border-b border-slate-200 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-violet-900 inline-flex items-center gap-1.5 font-['Cairo']">
                    <PackagePlus size={15} className="text-violet-600" />
                    <span>أصناف المتجر (إضافة سريعة)</span>
                  </span>
                  {activeGroup && (
                    <span className="text-[10px] font-bold text-slate-500 truncate max-w-[140px]">
                      إلى: {activeGroup.title || 'إضافات'}
                    </span>
                  )}
                </div>

                <div className="relative">
                  <Search
                    size={14}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="ابحث باسم الصنف أو التصنيف…"
                    className="w-full h-9 pr-9 pl-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:border-violet-500 focus:bg-white"
                  />
                  {pickerQuery && (
                    <button
                      type="button"
                      onClick={() => setPickerQuery('')}
                      aria-label="مسح البحث"
                      className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {pickerCategories.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setPickerCategory('all')}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                        pickerCategory === 'all'
                          ? 'bg-violet-600 text-white border-violet-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      الكل ({sameStoreProducts.length})
                    </button>
                    {pickerCategories.map((cat) => (
                      <button
                        key={cat.label}
                        type="button"
                        onClick={() => setPickerCategory(cat.label)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                          pickerCategory === cat.label
                            ? 'bg-violet-600 text-white border-violet-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {cat.label} ({cat.count})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
                {filteredPickerProducts.length === 0 ? (
                  <p className="p-6 text-center text-[11px] text-slate-500">
                    {sameStoreProducts.length === 0
                      ? 'لا توجد أصناف أخرى نشطة في هذا المتجر حالياً.'
                      : 'لا توجد أصناف مطابقة للبحث.'}
                  </p>
                ) : (
                  filteredPickerProducts.map((item) => {
                    const added = activeGroupOptionNames.has(item.name.trim().toLowerCase());
                    const itemPrice = Number(item.merchantPrice ?? item.price ?? 0);
                    const safePrice =
                      Number.isFinite(itemPrice) && itemPrice >= 0 ? itemPrice : 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleStoreProduct(item)}
                        className={`w-full p-2 rounded-xl border flex items-center gap-2.5 text-right transition-all cursor-pointer ${
                          added
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                            : 'bg-white border-slate-200 hover:border-violet-300 hover:bg-violet-50/40 text-slate-900'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 shrink-0">
                          <MerchantProductImage
                            src={item.imageUrl}
                            name={item.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold truncate">{item.name}</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {item.category || 'عام'}
                          </div>
                        </div>
                        <div className="text-left shrink-0 space-y-0.5">
                          <div className="text-[11px] font-black font-mono text-orange-700">
                            +{formatEGP(safePrice)}
                          </div>
                          <span
                            className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                              added
                                ? 'bg-emerald-600 text-white'
                                : 'bg-violet-100 text-violet-800'
                            }`}
                          >
                            {added ? (
                              <>
                                <Check size={10} strokeWidth={3} />
                                مُضاف
                              </>
                            ) : (
                              <>
                                <Plus size={10} strokeWidth={3} />
                                إضافة
                              </>
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>
          </div>
        )}
      </form>
    </MerchantModal>
  );
}
