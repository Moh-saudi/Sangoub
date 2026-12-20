import React, { useMemo, useState } from 'react';
import { Check, PackagePlus, Search, X } from 'lucide-react';
import type { Product } from '../types';
import { formatEGP } from '../utils/orderCalculations';

export function StoreProductOptionPicker({
  products,
  existingNames,
  priceMode = 'merchant',
  disabled = false,
  onPick,
}: {
  products: Product[];
  existingNames: string[];
  priceMode?: 'merchant' | 'app';
  disabled?: boolean;
  onPick: (item: { name: string; price: number }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const normalizedExisting = useMemo(
    () => new Set(existingNames.map((name) => name.trim().toLowerCase()).filter(Boolean)),
    [existingNames],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? products.filter((p) =>
          `${p.name} ${p.category || ''}`.toLowerCase().includes(q),
        )
      : products;
    return list.slice(0, 60);
  }, [products, query]);

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="text-[11px] font-bold text-violet-700 hover:text-violet-900 bg-violet-50 hover:bg-violet-100 border border-violet-200 px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-40"
      >
        <PackagePlus size={12} />
        <span>اختيار من أصناف المتجر</span>
      </button>
    );
  }

  return (
    <div
      dir="rtl"
      className="mt-2 p-2.5 rounded-xl bg-white border border-violet-200 shadow-xs space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold text-violet-900 inline-flex items-center gap-1">
          <PackagePlus size={13} />
          <span>اختر إضافات من أصناف نفس المتجر</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setQuery('');
          }}
          aria-label="إغلاق قائمة أصناف المتجر"
          className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
        >
          <X size={13} />
        </button>
      </div>

      <div className="relative">
        <Search
          size={13}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث باسم الصنف أو التصنيف…"
          className="w-full h-8 pr-8 pl-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-violet-500"
        />
      </div>

      <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-100">
        {filtered.length === 0 ? (
          <p className="p-3 text-center text-[11px] text-slate-500">
            {products.length === 0
              ? 'لا توجد أصناف أخرى نشطة في هذا المتجر حالياً.'
              : 'لا توجد أصناف مطابقة للبحث.'}
          </p>
        ) : (
          filtered.map((item) => {
            const added = normalizedExisting.has(item.name.trim().toLowerCase());
            const itemPrice =
              priceMode === 'merchant'
                ? Number(item.merchantPrice ?? item.price ?? 0)
                : Number(item.price ?? 0);
            const safePrice = Number.isFinite(itemPrice) && itemPrice >= 0 ? itemPrice : 0;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled || added}
                onClick={() => onPick({ name: item.name.trim(), price: safePrice })}
                className={`w-full px-2.5 py-2 flex items-center justify-between gap-2 text-right transition ${
                  added
                    ? 'bg-emerald-50/60 text-emerald-800 cursor-default'
                    : 'hover:bg-violet-50 text-slate-800 cursor-pointer'
                }`}
              >
                <div className="min-w-0">
                  <span className="text-xs font-bold block truncate">{item.name}</span>
                  {item.category && (
                    <span className="text-[10px] text-slate-500 block truncate">
                      {item.category}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-bold font-mono text-orange-700">
                    +{formatEGP(safePrice)}
                  </span>
                  {added ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700">
                      <Check size={12} />
                      مُضاف
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-violet-700">إضافة</span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
