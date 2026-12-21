import React, { useState } from 'react';
import { X, Plus, Minus, ShoppingBag, Check } from 'lucide-react';
import type { Product } from '../types/index.ts';
import { SmartImage } from './SmartImage.tsx';
import { formatEGP } from '../utils/orderCalculations.ts';
import {
  calculateVariantCombinationPrice,
  flattenSelectedOptions,
  getOptionPriceValue,
  getOptionPricingMode,
  isMultiSelectGroup,
  isPrimaryOptionGroup,
} from '../utils/productVariants.ts';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCartWithOptions: (
    product: Product,
    quantity: number,
    selectedOptions: Record<string, string>,
    extraPrice: number,
    notes: string
  ) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onAddToCartWithOptions,
}) => {
  const [quantity, setQuantity] = useState(1);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (product?.optionGroups) {
      product.optionGroups.forEach((grp) => {
        const available = grp.options.filter((o) => o.isAvailable !== false);
        if (!isMultiSelectGroup(grp) && isPrimaryOptionGroup(grp) && available.length > 0) {
          const def = available.find((o) => o.isDefault) || available[0];
          initial[grp.title] = def.name;
        }
      });
    }
    return initial;
  });
  const [selectedMultiOptions, setSelectedMultiOptions] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState('');

  // Reset modal state whenever the active product changes
  React.useEffect(() => {
    if (product) {
      setQuantity(1);
      const initial: Record<string, string> = {};
      if (product.optionGroups) {
        product.optionGroups.forEach((grp) => {
          const available = grp.options.filter((o) => o.isAvailable !== false);
          if (!isMultiSelectGroup(grp) && isPrimaryOptionGroup(grp) && available.length > 0) {
            const def = available.find((o) => o.isDefault) || available[0];
            initial[grp.title] = def.name;
          }
        });
      }
      setSelectedOptions(initial);
      setSelectedMultiOptions({});
      setNotes('');
    }
  }, [product?.id]);

  if (!product) return null;

  const optionGroups = product.optionGroups || [];
  const priceBreakdown = calculateVariantCombinationPrice({
    basePrice: product.price,
    optionGroups,
    selectedSingle: selectedOptions,
    selectedMultiple: selectedMultiOptions,
  });

  const totalExtraPrice = priceBreakdown.extraPriceDelta;
  const finalUnitPrice = priceBreakdown.merchantTotal;
  const totalPrice = finalUnitPrice * quantity;

  const missingRequiredGroup = optionGroups.find(
    (grp) => isPrimaryOptionGroup(grp) && !isMultiSelectGroup(grp) && !selectedOptions[grp.title]
  );

  const handleOptionSelect = (groupTitle: string, optionName: string) => {
    setSelectedOptions((prev) => ({
      ...prev,
      [groupTitle]: optionName,
    }));
  };

  const handleMultiOptionToggle = (groupTitle: string, optionName: string) => {
    setSelectedMultiOptions((prev) => {
      const current = prev[groupTitle] || [];
      return {
        ...prev,
        [groupTitle]: current.includes(optionName)
          ? current.filter((n) => n !== optionName)
          : [...current, optionName],
      };
    });
  };

  const handleConfirm = () => {
    if (missingRequiredGroup) return;
    const flattened = flattenSelectedOptions(selectedOptions, selectedMultiOptions);
    onAddToCartWithOptions(product, quantity, flattened, totalExtraPrice, notes);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs transition-opacity animate-in fade-in">
      <div
        className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with real photo */}
        <div className="relative w-full h-48 sm:h-56 bg-slate-100 overflow-hidden shrink-0">
          <SmartImage
            src={product.imageUrl}
            alt={product.name}
            fallbackType={product.imageType}
            className="w-full h-full object-cover"
            aspectRatio="h-full"
          />
          <button
            onClick={onClose}
            className="absolute top-4 left-4 w-9 h-9 rounded-full bg-slate-900/60 hover:bg-slate-900/80 text-white flex items-center justify-center backdrop-blur-xs transition-colors"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="absolute bottom-3 right-4 bg-orange-600 text-white text-xs font-bold px-3 py-1 rounded-full shadow-md">
            {product.storeName}
          </div>
        </div>

        {/* Content body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-slate-900">{product.name}</h3>
              <span className="text-lg font-extrabold text-orange-600 tabular-nums">
                {formatEGP(finalUnitPrice)}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              {product.description}
            </p>
          </div>

          {/* Option groups */}
          {product.optionGroups && product.optionGroups.length > 0 && (
            <div className="space-y-4 pt-2 border-t border-slate-100">
              {product.optionGroups.map((group) => {
                const multi = isMultiSelectGroup(group);
                const required = !multi && isPrimaryOptionGroup(group);
                return (
                  <div key={group.id} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-900">{group.title}</label>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${required ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-500'}`}>
                        {required ? 'إجباري · اختر واحداً' : multi ? 'اختياري · متعدد' : 'اختياري'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {group.options.filter((opt) => opt.isAvailable !== false).map((opt) => {
                        const isSelected = multi
                          ? (selectedMultiOptions[group.title] || []).includes(opt.name)
                          : selectedOptions[group.title] === opt.name;
                        const val = getOptionPriceValue(opt);
                        const mode = getOptionPricingMode(opt, group);
                        return (
                          <button
                            key={opt.id || opt.name}
                            type="button"
                            onClick={() =>
                              multi
                                ? handleMultiOptionToggle(group.title, opt.name)
                                : handleOptionSelect(group.title, opt.name)
                            }
                            className={`flex items-center justify-between p-2.5 rounded-xl border text-right transition-all ${
                              isSelected
                                ? multi
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold'
                                  : 'bg-orange-50 border-orange-500 text-orange-950 font-semibold'
                                : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <div
                                className={`w-4 h-4 ${multi ? 'rounded-md' : 'rounded-full'} border flex items-center justify-center ${
                                  isSelected
                                    ? multi
                                      ? 'border-emerald-600 bg-emerald-600 text-white'
                                      : 'border-orange-600 bg-orange-600 text-white'
                                    : 'border-slate-300'
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </div>
                              <span className="text-xs">{opt.name}</span>
                            </div>
                            {val > 0 && (
                              <span className="text-xs text-orange-800 font-bold tabular-nums">
                                {mode === 'override' ? formatEGP(val) : `+${formatEGP(val)}`}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Notes for restaurant */}
          <div className="pt-2 border-t border-slate-100">
            <label className="text-xs font-bold text-slate-900 block mb-1.5">
              ملاحظات خاصة للطلب (اختياري)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="اكتب ملاحظاتك هنا..."
              className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-600"
            />
          </div>
        </div>

        {/* Footer with quantity and add to cart */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          {/* Quantity stepper */}
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-1 shadow-2xs">
            <button
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center font-bold text-sm"
              aria-label="تقليل الكمية"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="text-sm font-bold text-slate-900 min-w-[24px] text-center tabular-nums">
              {quantity}
            </span>
            <button
              onClick={() => setQuantity((q) => q + 1)}
              className="w-8 h-8 rounded-lg bg-orange-600 hover:bg-orange-700 text-white flex items-center justify-center font-bold text-sm"
              aria-label="زيادة الكمية"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Submit button */}
          <button
            onClick={handleConfirm}
            disabled={Boolean(missingRequiredGroup)}
            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 disabled:cursor-not-allowed active:scale-98 text-white font-bold text-xs sm:text-sm shadow-md transition-all"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>{missingRequiredGroup ? `اختر ${missingRequiredGroup.title}` : `إضافة للسلة (${formatEGP(totalPrice)})`}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
