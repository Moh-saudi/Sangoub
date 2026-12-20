import React, { useState } from 'react';
import { Check, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type { Product } from '../types';
import { MerchantModal } from './ui/MerchantModal';
import { StoreProductOptionPicker } from './StoreProductOptionPicker';
import { formatEGP } from '../utils/orderCalculations';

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
    options: Array<{ name: string; price: number }>;
  }>;
}

interface DraftOptionItem {
  id: string;
  name: string;
  price: string;
}

interface DraftOptionGroup {
  id: string;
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
  onSave,
  onClose,
}: {
  product: Product;
  storeProducts?: Product[];
  categories: string[];
  storeCommissionRate?: number;
  onSave: (productId: string, input: UpdateMerchantProductInput) => Promise<Product | void>;
  onClose: () => void;
}) {
  const sameStoreProducts = React.useMemo(
    () => storeProducts.filter((p) => !p.archived && p.id !== product.id),
    [storeProducts, product.id],
  );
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
      title: g.title || '',
      required: g.required === true,
      multiple: g.multiple === true || g.type === 'checkbox',
      options: (g.options || []).map((o, oIdx) => ({
        id: `opt-${Date.now()}-${gIdx}-${oIdx}`,
        name: o.name || '',
        price: String(Number(o.price ?? o.priceModifier ?? 0)),
      })),
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const parsedPrice = Number(merchantPrice);
  const previewAppPrice =
    Number.isFinite(parsedPrice) && parsedPrice > 0 && storeCommissionRate > 0
      ? Math.round(parsedPrice * (1 + storeCommissionRate / 100) * 100) / 100
      : null;

  function addOptionGroup() {
    setOptionGroups((prev) => [
      ...prev,
      {
        id: `grp-${Date.now()}-${prev.length}`,
        title: 'إضافات',
        required: false,
        multiple: true,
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanCategory = category.trim();
    const cleanPrice = Number(merchantPrice);
    if (cleanName.length < 2 || cleanName.length > 120) {
      setError('اسم الصنف يجب أن يكون بين حرفين و120 حرفًا.');
      return;
    }
    if (!cleanCategory) {
      setError('يرجى إدخال أو اختيار القسم / التصنيف.');
      return;
    }
    if (merchantPrice === '' || !Number.isFinite(cleanPrice) || cleanPrice < 0 || cleanPrice > 100000) {
      setError('يرجى إدخال سعر بيع صحيح.');
      return;
    }

    const sanitizedGroups: UpdateMerchantProductInput['optionGroups'] = [];
    for (const g of optionGroups) {
      const validOpts = g.options
        .map((o) => ({
          name: o.name.trim(),
          price: Number(o.price === '' ? 0 : o.price),
        }))
        .filter((o) => o.name.length > 0);
      const title = g.title.trim() || (validOpts.length > 0 ? 'إضافات' : '');
      if (!title && validOpts.length === 0) continue;
      if (validOpts.length === 0) {
        setError(`أضف خيارًا واحدًا على الأقل داخل مجموعة «${title}».`);
        return;
      }
      if (validOpts.some((o) => !Number.isFinite(o.price) || o.price < 0 || o.price > 100000)) {
        setError(`راجع أسعار الإضافات داخل مجموعة «${title}».`);
        return;
      }
      sanitizedGroups.push({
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
      title="تعديل الصنف والإضافات"
      subtitle={product.name}
      icon={<SlidersHorizontal size={18} className="text-[#FF5900]" />}
      size="lg"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4" dir="rtl">
        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 block">
            <span className="text-xs font-bold text-slate-700">اسم الصنف (عربي) *</span>
            <input
              type="text"
              required
              maxLength={120}
              disabled={busy}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#FF5900]"
            />
          </label>

          <label className="space-y-1 block">
            <span className="text-xs font-bold text-slate-700">الاسم الإنجليزي (اختياري)</span>
            <input
              type="text"
              maxLength={120}
              disabled={busy}
              dir="ltr"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FF5900]"
            />
          </label>

          <label className="space-y-1 block">
            <span className="text-xs font-bold text-slate-700">القسم / التصنيف *</span>
            <input
              type="text"
              required
              maxLength={120}
              list="merchant-product-categories"
              disabled={busy}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="مثال: كشري، سندوتشات، مشروبات"
              className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#FF5900]"
            />
            <datalist id="merchant-product-categories">
              {categories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </label>

          <label className="space-y-1 block">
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
              className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-extrabold font-mono text-slate-900 focus:outline-none focus:border-[#FF5900]"
            />
            {previewAppPrice != null && (
              <span className="text-[11px] text-slate-500 block">
                سيظهر للعميل في التطبيق بسعر {formatEGP(previewAppPrice)}
              </span>
            )}
          </label>
        </div>

        <label className="space-y-1 block">
          <span className="text-xs font-bold text-slate-700">وصف الصنف والمكونات (اختياري)</span>
          <textarea
            rows={2}
            maxLength={1000}
            disabled={busy}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="وصف مختصر يظهر للعميل قبل الطلب…"
            className="w-full p-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#FF5900]"
          />
        </label>

        {/* Modifiers / Option Groups */}
        <div className="pt-3 border-t border-slate-200 space-y-3">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h4 className="text-xs font-black text-slate-900">
                الإضافات والخيارات ({optionGroups.length})
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                مثال: مجموعة «إضافات الكشري» مع تفعيل «اختيار متعدد» ليختار العميل عدس + حمص + تقلية معًا، أو «الحجم» مع تفعيل «إجباري».
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={addOptionGroup}
              className="h-8 px-3 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#FF5900] border border-orange-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Plus size={14} />
              <span>إضافة مجموعة خيارات</span>
            </button>
          </div>

          {optionGroups.map((group) => (
            <div
              key={group.id}
              className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="text"
                  maxLength={120}
                  disabled={busy}
                  value={group.title}
                  onChange={(e) => updateOptionGroup(group.id, { title: e.target.value })}
                  placeholder="عنوان المجموعة (مثال: إضافات الكشري)"
                  className="flex-1 min-w-[180px] h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-[#FF5900]"
                />
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={group.required}
                    onChange={(e) => updateOptionGroup(group.id, { required: e.target.checked })}
                    className="rounded text-[#FF5900]"
                  />
                  <span>إجباري</span>
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={group.multiple}
                    onChange={(e) => updateOptionGroup(group.id, { multiple: e.target.checked })}
                    className="rounded text-[#FF5900]"
                  />
                  <span>اختيار متعدد</span>
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeOptionGroup(group.id)}
                  aria-label="حذف المجموعة"
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <div className="space-y-2 pr-2 border-r-2 border-orange-200">
                {group.options.map((opt) => (
                  <div key={opt.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={120}
                      disabled={busy}
                      value={opt.name}
                      onChange={(e) => updateOptionItem(group.id, opt.id, { name: e.target.value })}
                      placeholder="اسم الخيار (مثال: عدس إضافي)"
                      className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#FF5900]"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[11px] text-slate-400 font-bold">+</span>
                      <input
                        type="number"
                        min="0"
                        max="100000"
                        step="any"
                        disabled={busy}
                        value={opt.price}
                        onChange={(e) => updateOptionItem(group.id, opt.id, { price: e.target.value })}
                        className="w-20 h-8 px-2 rounded-lg bg-white border border-slate-200 text-xs font-bold text-center font-mono text-slate-900 focus:outline-none focus:border-[#FF5900]"
                      />
                      <span className="text-[11px] text-slate-500">ج.م</span>
                    </div>
                    <button
                      type="button"
                      disabled={busy || group.options.length <= 1}
                      onClick={() => removeOptionItem(group.id, opt.id)}
                      aria-label="حذف الخيار"
                      className="p-1 text-slate-300 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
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
                  <span>إضافة خيار</span>
                </button>
                <StoreProductOptionPicker
                  products={sameStoreProducts}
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
                              o.name.trim().toLowerCase() === item.name.trim().toLowerCase(),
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

          {optionGroups.length === 0 && (
            <div className="p-4 text-center rounded-xl border border-dashed border-slate-300 text-[11px] text-slate-500">
              لا توجد إضافات على هذا الصنف حاليًا. اضغط «إضافة مجموعة خيارات» لإضافة أحجام أو إضافات مدفوعة.
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold"
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={busy}
            className="h-9 px-5 bg-[#FF5900] hover:bg-[#b83f00] text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Check size={14} />
            <span>{busy ? 'جارٍ الحفظ…' : 'حفظ التعديلات'}</span>
          </button>
        </div>
      </form>
    </MerchantModal>
  );
}
