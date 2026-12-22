import * as XLSX from 'xlsx';
import type {
  AddonGroup,
  AddonItem,
  Category,
  OptionPricingMode,
  ProductOption,
  ProductOptionGroup,
  ProductOptionGroupType,
  Store,
} from '../types';
import { detectCategoryFromName } from './aiProductGenerator';
import { findMatchingCategoryCode } from './categoryMatching';
import { SUPERMARKET_CATEGORY_TEMPLATES } from '../constants/taxonomy';
import {
  DEFAULT_ADDON_GROUPS,
  OPTION_GROUP_TYPE_LABELS,
  addonGroupToProductOptionGroup,
  detectSkuConflicts,
  isAddonGroupAllowedForCategory,
  normalizeArabicKey,
  normalizeGroupType,
  parsePriceOptionsString,
  splitAddonGroupCodes,
  suggestSkuSuffix,
} from './productVariants';

export interface ParsedExcelRow {
  /** 1-based Excel row number (including header offset when known) */
  excelRowNumber: number;
  index: number;
  name: string;
  nameEn?: string;
  storeId?: string;
  storeName?: string;
  category?: string;
  categoryId?: string;
  price: number;
  originalPrice?: number;
  barcode?: string;
  merchantPosSku?: string;
  description?: string;
  stockQuantity?: number;
  minStockAlert?: number;
  maxPerOrder?: number;
  inStock: boolean;
  isPopular: boolean;
  imageUrl?: string;
  primaryOptionType?: ProductOptionGroupType;
  priceOptionsRaw?: string;
  addonGroupCodes?: string[];
  optionGroups?: ProductOptionGroup[];
  isValid: boolean;
  error?: string;
  validationErrors: string[];
  suggestedFix?: string;
}

export interface VariantSheetErrorItem {
  sheetName: string;
  excelRowNumber: number;
  productRef: string;
  errorReason: string;
  suggestedFix: string;
}

export interface ParsedProductOptionsSheetResult {
  sheetName?: string;
  optionsBySku: Map<string, ProductOptionGroup[]>;
  optionsByName: Map<string, ProductOptionGroup[]>;
  totalOptionRows: number;
  sheetErrors: VariantSheetErrorItem[];
}

export interface ParsedExcelWorkbookResult {
  sheetName: string;
  hasExtendedColumns: boolean;
  hasOptionsSheet: boolean;
  optionsSheetName?: string;
  parsedOptionsCount: number;
  hasAddonGroupsSheet: boolean;
  addonGroups: AddonGroup[];
  variantSheetErrors: VariantSheetErrorItem[];
  rows: ParsedExcelRow[];
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    importedAddonGroups: number;
    importedOptionsCount: number;
  };
}

function getFirstNonEmpty(row: Record<string, any>, keys: string[]): string {
  for (const key of keys) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function getRawValue(row: Record<string, any>, keys: string[]): any {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(row, key) && row[key] !== '') {
      return row[key];
    }
  }
  return undefined;
}

function mergeUniqueCategoryList(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map((c) => normalizeArabicKey(c)).filter(Boolean));
  const merged = [...existing];
  for (const cat of incoming) {
    const trimmed = cat.trim();
    const key = normalizeArabicKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(trimmed);
  }
  return merged;
}

function isSupermarketStore(store?: Store | null): boolean {
  if (!store) return false;
  if (store.category === 'supermarket') return true;
  return /سوبر|بقال|ماركت|هايبر|supermarket|grocery|groc/i.test(store.type || '');
}

function parsePricingModeCell(raw: string): OptionPricingMode {
  const key = normalizeArabicKey(raw);
  if (!key) return 'override';
  if (key === 'delta' || key.includes('اضاف') || key.includes('فرق') || key === '+') {
    return 'delta';
  }
  return 'override';
}

function normalizeSheetNameKey(name: string): string {
  return normalizeArabicKey(name).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Parses the clean normalized `خيارات_الأصناف` sheet (1 row per bread/size/style option).
 * Avoids cramming multiple options and prices into one pipe-delimited cell.
 */
export function parseProductOptionsSheet(workbook: XLSX.WorkBook): ParsedProductOptionsSheetResult {
  const sheetName = workbook.SheetNames.find((name) => {
    const key = normalizeSheetNameKey(name);
    return (
      key.includes('خيارات الاصناف') ||
      key.includes('خيارات المنتجات') ||
      key === 'product options' ||
      key === 'variants'
    );
  });

  const optionsBySku = new Map<string, ProductOptionGroup[]>();
  const optionsByName = new Map<string, ProductOptionGroup[]>();
  const sheetErrors: VariantSheetErrorItem[] = [];

  if (!sheetName) {
    return { optionsBySku, optionsByName, totalOptionRows: 0, sheetErrors };
  }

  const worksheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' });
  if (!rawRows.length) {
    return { sheetName, optionsBySku, optionsByName, totalOptionRows: 0, sheetErrors };
  }

  const appendOption = (
    targetMap: Map<string, ProductOptionGroup[]>,
    targetKey: string,
    groupType: ProductOptionGroupType,
    groupTitle: string,
    option: ProductOption,
    excelRowNumber: number,
    productRef: string
  ): boolean => {
    let groups = targetMap.get(targetKey);
    if (!groups) {
      groups = [];
      targetMap.set(targetKey, groups);
    }
    const titleKey = normalizeArabicKey(groupTitle);
    let grp = groups.find((g) => normalizeArabicKey(g.title) === titleKey);
    if (!grp) {
      grp = {
        id: `sheet-grp-${groupType}-${groups.length + 1}-${targetKey.slice(0, 12)}`,
        title: groupTitle,
        groupType,
        selectionType: 'single',
        type: 'radio',
        required: true,
        sortOrder: groups.length,
        isAddonGroup: false,
        options: [],
      };
      groups.push(grp);
    }
    const labelKey = normalizeArabicKey(option.name);
    if (grp.options.some((o) => normalizeArabicKey(o.name) === labelKey)) {
      sheetErrors.push({
        sheetName,
        excelRowNumber,
        productRef,
        errorReason: `تكرار الخيار «${option.name}» داخل مجموعة «${groupTitle}».`,
        suggestedFix: 'احذف الصف المكرر أو غيّر اسم الخيار.',
      });
      return false;
    }
    grp.options.push({
      ...option,
      sortOrder: grp.options.length,
    });
    return true;
  };

  let totalOptionRows = 0;

  rawRows.forEach((row, idx) => {
    const excelRowNumber = idx + 2;
    const skuRef = getFirstNonEmpty(row, ['كود_POS', 'SKU', 'pos_sku', 'كود_الصنف']);
    const nameRef = getFirstNonEmpty(row, [
      'اسم_المنتج_بالعربية',
      'اسم_المنتج',
      'اسم_الصنف',
      'product_name',
      'name',
    ]);
    const productRef = skuRef || nameRef;

    const rawGroupType = getFirstNonEmpty(row, [
      'نوع_الخيار',
      'نوع_الخيار_الأساسي',
      'group_type',
    ]);
    const rawGroupTitle = getFirstNonEmpty(row, [
      'عنوان_المجموعة',
      'اسم_المجموعة',
      'group_title',
    ]);
    const optionLabel = getFirstNonEmpty(row, [
      'اسم_الخيار',
      'القيمة',
      'option_name',
      'label',
    ]);
    const rawPrice = getRawValue(row, [
      'السعر',
      'سعر_التاجر',
      'سعر_الخيار',
      'price',
      'price_value',
    ]);
    const rawPricingMode = getFirstNonEmpty(row, ['نمط_التسعير', 'pricing_mode']);
    const skuSuffix = getFirstNonEmpty(row, ['لاحقة_SKU', 'sku_suffix', 'كود_فرعي']);
    const defaultText = getFirstNonEmpty(row, ['افتراضي', 'is_default']).toLowerCase();
    const availableText = (getFirstNonEmpty(row, ['متاح', 'is_available']) || 'نعم').toLowerCase();

    // Skip completely empty trailing rows
    if (!productRef && !optionLabel && (rawPrice === undefined || String(rawPrice).trim() === '')) {
      return;
    }

    if (!productRef) {
      sheetErrors.push({
        sheetName,
        excelRowNumber,
        productRef: '—',
        errorReason: 'كود_POS واسم_المنتج مفقودان في صف الخيار.',
        suggestedFix: 'اكتب كود_POS أو اسم المنتج المطابق لشيت بيانات_الأصناف.',
      });
      return;
    }

    if (!optionLabel) {
      sheetErrors.push({
        sheetName,
        excelRowNumber,
        productRef,
        errorReason: 'اسم_الخيار مفقود.',
        suggestedFix: 'أدخل قيمة الخيار مثل: بلدي، شامي، وسط، كبير.',
      });
      return;
    }

    const pricingMode = parsePricingModeCell(rawPricingMode);
    const priceStr = rawPrice === undefined || rawPrice === null ? '' : String(rawPrice).trim();
    const priceValue = priceStr === '' ? NaN : Number(priceStr);

    if (
      !priceStr ||
      !Number.isFinite(priceValue) ||
      priceValue < 0 ||
      (pricingMode === 'override' && priceValue <= 0)
    ) {
      sheetErrors.push({
        sheetName,
        excelRowNumber,
        productRef,
        errorReason:
          pricingMode === 'override'
            ? `سعر الخيار «${optionLabel}» في نمط سعر كامل يجب أن يكون أكبر من صفر (القيمة: ${priceStr || 'فارغ'}).`
            : `سعر الخيار «${optionLabel}» غير صالح (${priceStr || 'فارغ'}).`,
        suggestedFix: 'أدخل رقماً صحيحاً موجباً في عمود السعر.',
      });
      return;
    }

    const groupType = normalizeGroupType(rawGroupType || 'size');
    const groupTitle = rawGroupTitle || OPTION_GROUP_TYPE_LABELS[groupType] || 'اختر الخيار الأساسي';
    const isDefault = defaultText === 'نعم' || defaultText === 'true' || defaultText === '1';
    const isAvailable = availableText !== 'لا' && availableText !== 'false' && availableText !== '0';

    const option: ProductOption = {
      id: `opt-${suggestSkuSuffix(optionLabel, idx)}-${idx + 1}`,
      name: optionLabel,
      price: pricingMode === 'delta' ? priceValue : 0,
      priceValue,
      pricingMode,
      skuSuffix: skuSuffix || suggestSkuSuffix(optionLabel, idx),
      isDefault,
      isAvailable,
      sortOrder: idx,
    };

    let inserted = false;
    if (skuRef) {
      inserted = appendOption(
        optionsBySku,
        skuRef.trim().toLowerCase(),
        groupType,
        groupTitle,
        option,
        excelRowNumber,
        productRef
      );
    }
    if (!skuRef && nameRef) {
      inserted = appendOption(
        optionsByName,
        normalizeArabicKey(nameRef),
        groupType,
        groupTitle,
        option,
        excelRowNumber,
        productRef
      );
    } else if (skuRef && nameRef) {
      // Also allow lookup by name only if SKU isn't matched (without duplicating errors)
      const nameKey = normalizeArabicKey(nameRef);
      if (!optionsByName.has(nameKey)) {
        optionsByName.set(nameKey, optionsBySku.get(skuRef.trim().toLowerCase()) || []);
      }
    }

    if (inserted) totalOptionRows++;
  });

  return { sheetName, optionsBySku, optionsByName, totalOptionRows, sheetErrors };
}

/**
 * Parses the optional `مجموعات_الإضافات` sheet if present in the workbook.
 * Merges category lists across repeated rows of the same group and deduplicates items.
 */
export function parseAddonGroupsSheet(workbook: XLSX.WorkBook): AddonGroup[] {
  const sheetName = workbook.SheetNames.find((name) => {
    const key = normalizeSheetNameKey(name);
    return key.includes('مجموعات الاضافات') || key.includes('اضافات') || key === 'addon groups';
  });
  if (!sheetName) return [];

  const worksheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' });
  if (!rawRows.length) return [];

  const groupMap = new Map<string, AddonGroup>();

  rawRows.forEach((row, idx) => {
    const groupName = getFirstNonEmpty(row, [
      'اسم_المجموعة',
      'المجموعة',
      'مجموعة_الإضافات',
      'مجموعة الاضافات',
      'group_name',
      'addon_group',
    ]);
    if (!groupName) return;

    const groupCode =
      getFirstNonEmpty(row, ['كود_المجموعة', 'كود', 'group_code', 'code']) || groupName;
    const itemName = getFirstNonEmpty(row, [
      'اسم_الإضافة',
      'الإضافة',
      'الاضافة',
      'العنصر',
      'item_name',
      'name',
    ]);
    const rawItemPrice = getRawValue(row, [
      'سعر_الإضافة',
      'السعر',
      'سعر',
      'price',
      'extra_price',
    ]);
    const itemPrice = rawItemPrice !== undefined ? Number(rawItemPrice) : 0;
    const allowedRaw = getFirstNonEmpty(row, [
      'التصنيفات_المسموحة',
      'التصنيف_المسموح',
      'التصنيفات',
      'التصنيف',
      'allowed_categories',
      'category',
    ]);
    const blockedRaw = getFirstNonEmpty(row, [
      'التصنيفات_المحظورة',
      'blocked_categories',
    ]);
    const selectionRaw = getFirstNonEmpty(row, [
      'نوع_الاختيار',
      'selection_type',
    ]);
    const inlineItemsRaw = getFirstNonEmpty(row, [
      'الإضافات',
      'عناصر_المجموعة',
      'items',
    ]);
    const skuSuffix = getFirstNonEmpty(row, ['لاحقة_SKU', 'sku_suffix', 'كود_فرعي']);

    const allowedCategories = splitAddonGroupCodes(allowedRaw);
    const blockedCategories = splitAddonGroupCodes(blockedRaw);

    const key = normalizeArabicKey(groupCode);
    let group = groupMap.get(key);
    if (!group) {
      const selectionType =
        normalizeArabicKey(selectionRaw).includes('واحد') ||
        selectionRaw.toLowerCase() === 'single'
          ? 'single'
          : 'multiple';

      group = {
        id: `excel-addon-${groupMap.size + 1}-${suggestSkuSuffix(groupCode, groupMap.size)}`,
        code: groupCode,
        nameAr: groupName,
        selectionType,
        isRequired: false,
        sortOrder: groupMap.size + 1,
        isActive: true,
        allowedCategories,
        blockedCategories,
        items: [],
      };
      groupMap.set(key, group);
    } else {
      // Merge allowed/blocked categories from subsequent rows of the same group
      group.allowedCategories = mergeUniqueCategoryList(group.allowedCategories, allowedCategories);
      group.blockedCategories = mergeUniqueCategoryList(group.blockedCategories || [], blockedCategories);
    }

    // Single row per addon item (deduplicated by normalized Arabic name)
    if (itemName) {
      const itemKey = normalizeArabicKey(itemName);
      if (!group.items.some((existing) => normalizeArabicKey(existing.nameAr) === itemKey)) {
        const item: AddonItem = {
          id: `${group.id}-item-${group.items.length + 1}`,
          groupId: group.id,
          nameAr: itemName,
          price: Number.isFinite(itemPrice) && itemPrice >= 0 ? itemPrice : 0,
          skuSuffix: skuSuffix || suggestSkuSuffix(itemName, idx),
          isAvailable: true,
          sortOrder: group.items.length + 1,
        };
        group.items.push(item);
      }
    } else if (inlineItemsRaw) {
      // Compact format: `بيضة مسلوقة:10|طحينة:5`
      const parsed = parsePriceOptionsString(inlineItemsRaw, { forceMode: 'delta' });
      parsed.values.forEach((opt, i) => {
        const itemKey = normalizeArabicKey(opt.name);
        if (!group!.items.some((existing) => normalizeArabicKey(existing.nameAr) === itemKey)) {
          group!.items.push({
            id: `${group!.id}-item-${group!.items.length + 1}`,
            groupId: group!.id,
            nameAr: opt.name,
            price: opt.priceValue ?? opt.price ?? 0,
            skuSuffix: opt.skuSuffix || suggestSkuSuffix(opt.name, i),
            isAvailable: true,
            sortOrder: group!.items.length + 1,
          });
        }
      });
    }
  });

  return Array.from(groupMap.values());
}

/**
 * Finds the best sheet for products: prefers `بيانات_الأصناف` when available,
 * otherwise falls back to the first sheet for full backward compatibility.
 */
export function findProductsSheetName(workbook: XLSX.WorkBook): string {
  const preferred = workbook.SheetNames.find((name) => {
    const key = normalizeSheetNameKey(name);
    return key === 'بيانات الاصناف' || key.includes('بيانات الاصناف') || key === 'products';
  });
  return preferred || workbook.SheetNames[0];
}

/**
 * Parses and strictly validates an Excel workbook supporting both:
 * - New format (`بيانات_الأصناف` 12+3 columns + optional `مجموعات_الإضافات` sheet)
 * - Legacy 12-column templates without breaking them
 */
export function parseProductsWorkbook(
  workbook: XLSX.WorkBook,
  context: {
    stores: Store[];
    categories?: Category[];
    selectedStoreId?: string;
    defaultStoreId?: string;
    existingAddonGroups?: AddonGroup[];
  }
): ParsedExcelWorkbookResult {
  const sheetName = findProductsSheetName(workbook);
  const worksheet = workbook.Sheets[sheetName];
  const rawData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' });

  if (!rawData || rawData.length === 0) {
    throw new Error('الملف فارغ أو لا يحتوي على صفوف بيانات.');
  }

  const parsedAddonGroups = parseAddonGroupsSheet(workbook);
  const parsedOptionsSheet = parseProductOptionsSheet(workbook);
  const combinedAddonGroups = [
    ...parsedAddonGroups,
    ...(context.existingAddonGroups || []),
    ...DEFAULT_ADDON_GROUPS,
  ];
  const addonByKey = new Map<string, AddonGroup>();
  for (const grp of combinedAddonGroups) {
    const codeKey = normalizeArabicKey(grp.code);
    const nameKey = normalizeArabicKey(grp.nameAr);
    if (codeKey && !addonByKey.has(codeKey)) addonByKey.set(codeKey, grp);
    if (nameKey && !addonByKey.has(nameKey)) addonByKey.set(nameKey, grp);
  }

  const sampleHeaders = Object.keys(rawData[0] || {});
  const hasExtendedColumns =
    Boolean(parsedOptionsSheet.sheetName) ||
    sampleHeaders.some((h) =>
      ['نوع_الخيار_الأساسي', 'خيارات_الأسعار', 'مجموعات_الإضافات'].includes(h.trim())
    );

  // Track SKUs & product names found in `بيانات_الأصناف` to detect orphan rows in `خيارات_الأصناف`
  const knownProductSkus = new Set<string>();
  const knownProductNames = new Set<string>();
  rawData.forEach((row) => {
    const sku = getFirstNonEmpty(row, ['كود_POS', 'SKU', 'كود']);
    const pName = getFirstNonEmpty(row, [
      'اسم_المنتج_بالعربية',
      'اسم_المنتج',
      'اسم المنتج',
      'اسم_الصنف',
      'الاسم',
      'Name',
      'name',
    ]);
    if (sku) knownProductSkus.add(sku.trim().toLowerCase());
    if (pName) knownProductNames.add(normalizeArabicKey(pName));
  });

  const variantSheetErrors: VariantSheetErrorItem[] = [...parsedOptionsSheet.sheetErrors];
  if (parsedOptionsSheet.sheetName) {
    for (const [skuKey, groups] of parsedOptionsSheet.optionsBySku.entries()) {
      if (!knownProductSkus.has(skuKey)) {
        variantSheetErrors.push({
          sheetName: parsedOptionsSheet.sheetName,
          excelRowNumber: 0,
          productRef: skuKey.toUpperCase(),
          errorReason: `توجد خيارات في شيت «${parsedOptionsSheet.sheetName}» لكود POS (${skuKey.toUpperCase()}) غير موجود في شيت «${sheetName}».`,
          suggestedFix: 'تأكد من تطابق عمود كود_POS بين شيت بيانات_الأصناف وشيت خيارات_الأصناف.',
        });
      }
      void groups;
    }
    for (const [nameKey, nameGroups] of parsedOptionsSheet.optionsByName.entries()) {
      // Only flag name-keyed entries if they weren't registered as an alias for any SKU entry
      const isMappedByAnySku = Array.from(parsedOptionsSheet.optionsBySku.values()).some(
        (skuGroups) => skuGroups === nameGroups
      );
      if (!isMappedByAnySku && !knownProductNames.has(nameKey)) {
        variantSheetErrors.push({
          sheetName: parsedOptionsSheet.sheetName,
          excelRowNumber: 0,
          productRef: nameKey,
          errorReason: `توجد خيارات في شيت «${parsedOptionsSheet.sheetName}» للمنتج «${nameKey}» غير موجود في شيت «${sheetName}».`,
          suggestedFix: 'تأكد من تطابق اسم المنتج بين شيت بيانات_الأصناف وشيت خيارات_الأصناف.',
        });
      }
    }
  }

  const rows: ParsedExcelRow[] = rawData.map((row, idx) => {
    const excelRowNumber = idx + 2; // Row 1 is header
    const validationErrors: string[] = [];
    const suggestedFixes: string[] = [];

    const name = getFirstNonEmpty(row, [
      'اسم_المنتج_بالعربية',
      'اسم_المنتج',
      'اسم المنتج',
      'اسم_الصنف',
      'الاسم',
      'Name',
      'name',
    ]);

    const nameEn = getFirstNonEmpty(row, [
      'اسم_المنتج_بالانجليزية',
      'الاسم_بالانجليزية',
      'Name_En',
      'name_en',
    ]);

    const rawStore = getFirstNonEmpty(row, [
      'المتجر',
      'اسم_المتجر',
      'متجر',
      'Store',
      'store',
    ]);

    const matchedStore = context.stores.find(
      (s) => s.id === rawStore || s.name.toLowerCase() === rawStore.toLowerCase()
    );
    const fallbackStoreId = context.selectedStoreId || context.defaultStoreId || '';
    const resolvedStoreId = context.selectedStoreId || matchedStore?.id || fallbackStoreId;
    const resolvedStore = context.stores.find((s) => s.id === resolvedStoreId) || matchedStore;
    const resolvedStoreName = resolvedStore?.name || '';

    // Strict `سعر_التاجر` check: reject empty, non-numeric, zero, or negative
    const rawPrice = getRawValue(row, [
      'سعر_التاجر',
      'سعر_البيع',
      'السعر',
      'Price',
      'price',
    ]);
    const priceStr = rawPrice === undefined || rawPrice === null ? '' : String(rawPrice).trim();
    const price = priceStr === '' ? NaN : Number(priceStr);

    if (!priceStr || !Number.isFinite(price) || price <= 0) {
      validationErrors.push(
        priceStr === ''
          ? 'سعر_التاجر فارغ.'
          : !Number.isFinite(price)
            ? `سعر_التاجر غير رقمي (${priceStr}).`
            : `سعر_التاجر يجب أن يكون أكبر من صفر (القيمة الحالية: ${priceStr}).`
      );
      suggestedFixes.push('أدخل رقماً موجباً أكبر من صفر في عمود سعر_التاجر.');
    }

    const rawOrigPrice = getRawValue(row, [
      'السعر_قبل_الخصم',
      'سعر_قبل_الخصم',
      'Original_Price',
    ]);
    const originalPrice =
      rawOrigPrice !== undefined && String(rawOrigPrice).trim() !== ''
        ? Number(rawOrigPrice)
        : undefined;

    const barcode = getFirstNonEmpty(row, ['الباركود', 'باركود', 'Barcode']);
    const merchantPosSku = getFirstNonEmpty(row, ['كود_POS', 'SKU', 'كود']);
    const description = getFirstNonEmpty(row, ['الوصف', 'وصف', 'Description']);
    const imageUrl = getFirstNonEmpty(row, ['رابط_الصورة', 'صورة', 'Image']);

    const inStockText = (getFirstNonEmpty(row, ['متاح_للطلب', 'متاح', 'In_Stock']) || 'نعم').toLowerCase();
    const inStock = inStockText !== 'لا' && inStockText !== 'false' && inStockText !== '0';

    const popularText = (getFirstNonEmpty(row, ['صنف_مميز', 'مميز', 'Popular']) || 'لا').toLowerCase();
    const isPopular = popularText === 'نعم' || popularText === 'true' || popularText === '1';

    const rawStockQty = getRawValue(row, ['الكمية_المتوفرة', 'الكمية', 'Stock', 'stock_qty']);
    const stockQuantity =
      rawStockQty !== undefined && !isNaN(parseInt(String(rawStockQty)))
        ? Math.max(0, parseInt(String(rawStockQty)))
        : 50;

    const rawMinAlert = getRawValue(row, ['حد_التنبيه_الأدنى', 'حد_التنبيه', 'Min_Alert']);
    const minStockAlert =
      rawMinAlert !== undefined && !isNaN(parseInt(String(rawMinAlert)))
        ? Math.max(0, parseInt(String(rawMinAlert)))
        : 5;

    const rawMaxOrder = getRawValue(row, ['أقصى_كمية_للطلب', 'حد_الطلب_الأقصى', 'Max_Per_Order']);
    const maxPerOrder =
      rawMaxOrder !== undefined && !isNaN(parseInt(String(rawMaxOrder)))
        ? Math.max(1, parseInt(String(rawMaxOrder)))
        : 6;

    // Category matching — preserve explicit merchant/restaurant categories verbatim!
    const categories = context.categories || [];
    let rawCategory = getFirstNonEmpty(row, ['التصنيف', 'القسم', 'Category']);
    let categoryId: string | undefined;
    const isGroceryStore = isSupermarketStore(resolvedStore);

    if (rawCategory) {
      const cat = categories.find(
        (c) =>
          c.name_ar.toLowerCase() === rawCategory.toLowerCase() ||
          (c.name_en && c.name_en.toLowerCase() === rawCategory.toLowerCase())
      );
      if (cat) {
        categoryId = cat.id;
        rawCategory = cat.name_ar;
      } else if (isGroceryStore) {
        // Only normalize exact template codes/names for supermarket/grocery stores.
        // Never use fuzzy findMatchingCategoryCode(rawCategory) to hijack explicit categories like "بطاطس".
        const rawKey = normalizeArabicKey(rawCategory);
        const exactTmpl = SUPERMARKET_CATEGORY_TEMPLATES.find(
          (t) =>
            normalizeArabicKey(t.name_ar) === rawKey ||
            t.name_en.toLowerCase() === rawCategory.toLowerCase() ||
            t.code.toLowerCase() === rawCategory.toLowerCase()
        );
        if (exactTmpl) {
          rawCategory = exactTmpl.name_ar;
        }
      }
    }

    if (!rawCategory && name && categories.length > 0) {
      const detected = detectCategoryFromName(name, categories);
      if (detected) {
        categoryId = detected.category.id;
        rawCategory = detected.category.name_ar;
      }
    } else if (!categoryId && !rawCategory && name && isGroceryStore) {
      const matchedCode = findMatchingCategoryCode(name);
      const matchedTmpl = matchedCode
        ? SUPERMARKET_CATEGORY_TEMPLATES.find((t) => t.code === matchedCode)
        : null;
      if (matchedTmpl) {
        rawCategory = matchedTmpl.name_ar;
      }
    }

    // Extended columns (optional for backward compatibility with 12-column templates)
    const rawOptionType = getFirstNonEmpty(row, [
      'نوع_الخيار_الأساسي',
      'نوع الخيار الأساسي',
      'primary_option_type',
    ]);
    const priceOptionsRaw = getFirstNonEmpty(row, [
      'خيارات_الأسعار',
      'خيارات الأسعار',
      'price_options',
    ]);
    const addonCodesRaw = getFirstNonEmpty(row, [
      'مجموعات_الإضافات',
      'مجموعات الإضافات',
      'addon_groups',
    ]);

    const optionGroups: ProductOptionGroup[] = [];
    let primaryOptionType: ProductOptionGroupType | undefined;

    // 1. Preferred clean source: normalized `خيارات_الأصناف` sheet
    const skuKey = merchantPosSku ? merchantPosSku.trim().toLowerCase() : '';
    const nameKey = name ? normalizeArabicKey(name) : '';
    const sheetGroups =
      (skuKey ? parsedOptionsSheet.optionsBySku.get(skuKey) : undefined) ||
      (nameKey ? parsedOptionsSheet.optionsByName.get(nameKey) : undefined);

    if (sheetGroups && sheetGroups.length > 0) {
      const baseNum = Number.isFinite(price) && price > 0 ? price : 0;
      sheetGroups.forEach((sg, sgIdx) => {
        const clonedOptions = sg.options.map((opt, oIdx) => {
          const mode = opt.pricingMode || 'override';
          const pVal = opt.priceValue ?? opt.price ?? 0;
          const legacyDelta =
            mode === 'override' && baseNum > 0
              ? Math.max(0, Math.round((pVal - baseNum) * 100) / 100)
              : mode === 'delta'
                ? pVal
                : 0;
          return {
            ...opt,
            id: opt.id || `opt-${idx + 1}-${sgIdx + 1}-${oIdx + 1}`,
            price: legacyDelta,
            priceValue: pVal,
            pricingMode: mode,
            isDefault: sg.options.some((o) => o.isDefault) ? Boolean(opt.isDefault) : oIdx === 0,
          };
        });
        if (!primaryOptionType) primaryOptionType = sg.groupType;
        optionGroups.push({
          ...sg,
          id: `grp-${sg.groupType || 'custom'}-${idx + 1}-${sgIdx + 1}`,
          options: clonedOptions,
        });
      });
    }

    // 2. Backward-compatible fallback: inline `خيارات_الأسعار` (`بلدي:14|شامي:16`)
    if (priceOptionsRaw) {
      const inlineType = normalizeGroupType(rawOptionType || 'size');
      if (!primaryOptionType) primaryOptionType = inlineType;
      const inlineTitle = OPTION_GROUP_TYPE_LABELS[inlineType] || 'اختر الخيار الأساسي';
      const parsedOpts = parsePriceOptionsString(priceOptionsRaw, {
        basePrice: Number.isFinite(price) && price > 0 ? price : undefined,
      });

      if (parsedOpts.errors.length > 0) {
        validationErrors.push(...parsedOpts.errors);
        suggestedFixes.push('يفضّل استخدام شيت خيارات_الأصناف (صف لكل خيار) أو صيغة خيار:سعر|خيار:سعر مثل: بلدي:12|شامي:14|سوري:20');
      }

      const alreadyHasGroup = optionGroups.some(
        (g) => normalizeArabicKey(g.title) === normalizeArabicKey(inlineTitle)
      );
      if (parsedOpts.values.length > 0 && !alreadyHasGroup) {
        optionGroups.push({
          id: `grp-${inlineType}-${idx + 1}`,
          title: inlineTitle,
          groupType: inlineType,
          selectionType: 'single',
          type: 'radio',
          required: true,
          sortOrder: optionGroups.length,
          isAddonGroup: false,
          options: parsedOpts.values,
        });
      }
    }

    const addonGroupCodes = splitAddonGroupCodes(addonCodesRaw);
    for (const code of addonGroupCodes) {
      const matchedAddon = addonByKey.get(normalizeArabicKey(code));
      if (!matchedAddon) {
        validationErrors.push(`مجموعة الإضافات «${code}» غير موجودة في شيت مجموعات_الإضافات أو النظام.`);
        suggestedFixes.push(`أضف المجموعة «${code}» في شيت مجموعات_الإضافات أو صحّح الاسم في عمود مجموعات_الإضافات.`);
        continue;
      }

      const compat = isAddonGroupAllowedForCategory(matchedAddon, rawCategory);
      if (!compat.allowed) {
        validationErrors.push(compat.reason || `مجموعة الإضافات «${code}» غير متوافقة مع التصنيف «${rawCategory}».`);
        suggestedFixes.push(`استبدل المجموعة «${code}» بمجموعة مناسبة لتصنيف «${rawCategory}».`);
        continue;
      }

      optionGroups.push(addonGroupToProductOptionGroup(matchedAddon));
    }

    // SKU suffix conflict check within this row
    if (optionGroups.length > 0) {
      const skuConflicts = detectSkuConflicts(merchantPosSku, optionGroups);
      for (const conflict of skuConflicts) {
        validationErrors.push(conflict.message);
        suggestedFixes.push('تأكد من أن لكل خيار لاحقة SKU فريدة.');
      }
    }

    if (!name) {
      validationErrors.unshift('اسم المنتج مفقود.');
      suggestedFixes.unshift('أدخل اسم الصنف في عمود اسم_المنتج_بالعربية.');
    }

    if (!resolvedStoreId) {
      validationErrors.push('المتجر غير محدد.');
      suggestedFixes.push('اختر المتجر المستهدف أو اكتب اسمه الصحيح في عمود المتجر.');
    }

    const isValid = validationErrors.length === 0;

    return {
      excelRowNumber,
      index: idx + 1,
      name,
      nameEn,
      storeId: resolvedStoreId,
      storeName: resolvedStoreName,
      category: rawCategory,
      categoryId,
      price: Number.isFinite(price) ? price : 0,
      originalPrice: originalPrice && Number.isFinite(originalPrice) && originalPrice > price ? originalPrice : undefined,
      barcode,
      merchantPosSku,
      description,
      stockQuantity,
      minStockAlert,
      maxPerOrder,
      inStock,
      isPopular,
      imageUrl,
      primaryOptionType,
      priceOptionsRaw,
      addonGroupCodes,
      optionGroups: optionGroups.length > 0 ? optionGroups : undefined,
      isValid,
      error: validationErrors.join(' | '),
      validationErrors,
      suggestedFix: Array.from(new Set(suggestedFixes)).join(' '),
    };
  });

  const validRows = rows.filter((r) => r.isValid).length;

  return {
    sheetName,
    hasExtendedColumns,
    hasOptionsSheet: Boolean(parsedOptionsSheet.sheetName),
    optionsSheetName: parsedOptionsSheet.sheetName,
    parsedOptionsCount: parsedOptionsSheet.totalOptionRows,
    hasAddonGroupsSheet: parsedAddonGroups.length > 0,
    addonGroups: parsedAddonGroups,
    variantSheetErrors,
    rows,
    summary: {
      totalRows: rows.length,
      validRows,
      invalidRows: rows.length - validRows,
      importedAddonGroups: parsedAddonGroups.length,
      importedOptionsCount: parsedOptionsSheet.totalOptionRows,
    },
  };
}
