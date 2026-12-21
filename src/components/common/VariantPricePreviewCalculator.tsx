import React, { useMemo, useState } from 'react';
import type { AddonGroup, ProductOptionGroup } from '../../types';
import {
  Calculator,
  Check,
  AlertTriangle,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  calculateVariantCombinationPrice,
  detectSkuConflicts,
  getOptionPriceValue,
  getOptionPricingMode,
  isMultiSelectGroup,
} from '../../utils/productVariants';

interface VariantPricePreviewCalculatorProps {
  productName: string;
  baseMerchantPrice: number;
  commissionRate: number;
  baseSku?: string;
  optionGroups: ProductOptionGroup[];
  existingStoreSkus?: string[];
  attachedAddonGroups?: AddonGroup[];
}

export function VariantPricePreviewCalculator({
  productName,
  baseMerchantPrice,
  commissionRate,
  baseSku,
  optionGroups,
  existingStoreSkus = [],
}: VariantPricePreviewCalculatorProps) {
  const [selectedSingle, setSelectedSingle] = useState<Record<string, string>>({});
  const [selectedMultiple, setSelectedMultiple] = useState<Record<string, string[]>>({});

  // Auto-select defaults for single-select groups when groups change
  const effectiveSingle = useMemo(() => {
    const map: Record<string, string> = {};
    for (const grp of optionGroups) {
      if (isMultiSelectGroup(grp)) continue;
      const chosen = selectedSingle[grp.title];
      if (chosen && grp.options.some((o) => o.name === chosen)) {
        map[grp.title] = chosen;
      } else {
        const defaultOpt = grp.options.find((o) => o.isDefault) || grp.options[0];
        if (defaultOpt?.name) map[grp.title] = defaultOpt.name;
      }
    }
    return map;
  }, [optionGroups, selectedSingle]);

  const breakdown = useMemo(
    () =>
      calculateVariantCombinationPrice({
        basePrice: baseMerchantPrice,
        commissionRate,
        baseSku,
        optionGroups,
        selectedSingle: effectiveSingle,
        selectedMultiple,
      }),
    [baseMerchantPrice, commissionRate, baseSku, optionGroups, effectiveSingle, selectedMultiple]
  );

  const skuConflicts = useMemo(
    () => detectSkuConflicts(baseSku, optionGroups, existingStoreSkus),
    [baseSku, optionGroups, existingStoreSkus]
  );

  const combinationSummary = useMemo(() => {
    const parts: string[] = [productName.trim() || 'الصنف'];
    for (const grp of optionGroups) {
      if (isMultiSelectGroup(grp)) {
        const list = selectedMultiple[grp.title] || [];
        if (list.length > 0) parts.push(...list);
      } else if (effectiveSingle[grp.title]) {
        parts.push(effectiveSingle[grp.title]);
      }
    }
    return parts.join(' + ');
  }, [productName, optionGroups, effectiveSingle, selectedMultiple]);

  function toggleMulti(groupTitle: string, optionName: string) {
    setSelectedMultiple((prev) => {
      const current = prev[groupTitle] || [];
      const exists = current.includes(optionName);
      return {
        ...prev,
        [groupTitle]: exists ? current.filter((n) => n !== optionName) : [...current, optionName],
      };
    });
  }

  return (
    <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-orange-50/40 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
            <Calculator size={16} />
          </div>
          <div>
            <h4 className="text-xs font-black text-slate-900">حاسبة المعاينة الفورية للسعر النهائي للعميل</h4>
            <p className="text-[11px] text-slate-500">جرّب أي توليفة (مثال: ساندوتش فول + شامي + بيضة مسلوقة) وتحقق من كود POS الفرعي</p>
          </div>
        </div>
        {breakdown.compositeSku && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-mono">
            <Tag size={11} />
            {breakdown.compositeSku}
          </span>
        )}
      </div>

      {skuConflicts.length > 0 && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-black">
            <AlertTriangle size={14} className="shrink-0" />
            <span>تعارض في أكواد POS / SKU الفرعية ({skuConflicts.length})</span>
          </div>
          <ul className="list-disc pr-5 text-[11px] font-bold space-y-0.5">
            {skuConflicts.map((conflict, idx) => (
              <li key={idx}>{conflict.message}</li>
            ))}
          </ul>
        </div>
      )}

      {optionGroups.length > 0 ? (
        <div className="space-y-2.5">
          {optionGroups.map((grp) => {
            const multi = isMultiSelectGroup(grp);
            return (
              <div key={grp.id} className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-black text-slate-700 ml-1">
                  {grp.title}
                  <span className="text-[10px] font-bold text-slate-400 mr-1">
                    ({multi ? 'اختياري متعدد' : 'أساسي واحد'}):
                  </span>
                </span>
                {grp.options.map((opt) => {
                  const val = getOptionPriceValue(opt);
                  const mode = getOptionPricingMode(opt, grp);
                  const selected = multi
                    ? (selectedMultiple[grp.title] || []).includes(opt.name)
                    : effectiveSingle[grp.title] === opt.name;

                  return (
                    <button
                      key={opt.id || opt.name}
                      type="button"
                      onClick={() =>
                        multi
                          ? toggleMulti(grp.title, opt.name)
                          : setSelectedSingle((prev) => ({ ...prev, [grp.title]: opt.name }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                        selected
                          ? multi
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                            : 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {selected && <Check size={11} />}
                      <span>{opt.name}</span>
                      <span className={`font-mono text-[10px] ${selected ? 'text-white/90' : 'text-slate-400'}`}>
                        {mode === 'override' && val > 0 ? `${val} ج.م` : val > 0 ? `+${val}` : 'مجاني'}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Sparkles size={13} className="text-indigo-500" />
          أضف خياراً أساسياً أو مجموعة إضافات لمعاينة توليفات السعر هنا مباشرة.
        </p>
      )}

      <div className="pt-3 border-t border-indigo-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="col-span-2 sm:col-span-4 text-[11px] font-bold text-slate-700 bg-white/90 border border-slate-200/80 rounded-xl px-3 py-2">
          التوليفة المختارة: <span className="text-slate-950 font-black">{combinationSummary}</span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/80 p-2.5">
          <span className="block text-[10px] text-slate-400 font-bold">سعر الأساس (تاجر)</span>
          <span className="font-black text-slate-900 tabular-nums">{breakdown.effectiveMerchantBase.toFixed(2)} ج.م</span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/80 p-2.5">
          <span className="block text-[10px] text-slate-400 font-bold">إجمالي الإضافات</span>
          <span className="font-black text-emerald-700 tabular-nums">+{breakdown.addonsTotal.toFixed(2)} ج.م</span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/80 p-2.5">
          <span className="block text-[10px] text-slate-400 font-bold">إجمالي التاجر</span>
          <span className="font-black text-slate-900 tabular-nums">{breakdown.merchantTotal.toFixed(2)} ج.م</span>
        </div>
        <div className="bg-orange-600 text-white rounded-xl p-2.5 shadow-xs">
          <span className="block text-[10px] text-orange-100 font-bold">
            السعر النهائي للعميل {commissionRate > 0 ? `(+${commissionRate}%)` : ''}
          </span>
          <span className="font-black text-sm tabular-nums">{breakdown.customerTotal.toFixed(2)} ج.م</span>
        </div>
      </div>
    </div>
  );
}
