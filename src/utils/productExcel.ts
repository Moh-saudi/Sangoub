import * as XLSX from 'xlsx';
import type { AddonGroup, AddonItem, Category, ProductOptionGroup, ProductOptionGroupType, Store } from '../types';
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

export interface ParsedExcelWorkbookResult {
  sheetName: string;
  hasExtendedColumns: boolean;
  hasAddonGroupsSheet: boolean;
  addonGroups: AddonGroup[];
  rows: ParsedExcelRow[];
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    importedAddonGroups: number;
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

/**
 * Parses the optional `مجموعات_الإضافات` sheet if present in the workbook.
 * Supports flexible Arabic/English headers.
 */
export function parseAddonGroupsSheet(workbook: XLSX.WorkBook): AddonGroup[] {
  const sheetName = workbook.SheetNames.find((name) => {
    const key = normalizeArabicKey(name);
    return key.includes('مجموعات الاضافات') || key.includes('اضافات') || key === 'addon_groups';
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

    const key = normalizeArabicKey(groupCode);
    let group = groupMap.get(key);
    if (!group) {
      const allowedCategories = splitAddonGroupCodes(allowedRaw);
      const blockedCategories = splitAddonGroupCodes(blockedRaw);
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
    }

    // Single row per addon item
    if (itemName) {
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
    } else if (inlineItemsRaw) {
      // Compact format: `بيضة مسلوقة:10|طحينة:5`
      const parsed = parsePriceOptionsString(inlineItemsRaw, { forceMode: 'delta' });
      parsed.values.forEach((opt, i) => {
        group!.items.push({
          id: `${group!.id}-item-${group!.items.length + 1}`,
          groupId: group!.id,
          nameAr: opt.name,
          price: opt.priceValue ?? opt.price ?? 0,
          skuSuffix: opt.skuSuffix || suggestSkuSuffix(opt.name, i),
          isAvailable: true,
          sortOrder: group!.items.length + 1,
        });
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
    const key = normalizeArabicKey(name);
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
  const hasExtendedColumns = sampleHeaders.some((h) =>
    ['نوع_الخيار_الأساسي', 'خيارات_الأسعار', 'مجموعات_الإضافات'].includes(h.trim())
  );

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
    const resolvedStoreName =
      (context.selectedStoreId && context.stores.find((s) => s.id === context.selectedStoreId)?.name) ||
      matchedStore?.name ||
      context.stores.find((s) => s.id === fallbackStoreId)?.name ||
      '';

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

    // Category matching
    const categories = context.categories || [];
    let rawCategory = getFirstNonEmpty(row, ['التصنيف', 'القسم', 'Category']);
    let categoryId: string | undefined;

    if (rawCategory) {
      const cat = categories.find(
        (c) =>
          c.name_ar.toLowerCase() === rawCategory.toLowerCase() ||
          (c.name_en && c.name_en.toLowerCase() === rawCategory.toLowerCase())
      );
      if (cat) {
        categoryId = cat.id;
        rawCategory = cat.name_ar;
      } else {
        const matchedCode = findMatchingCategoryCode(rawCategory);
        const matchedTmpl = matchedCode
          ? SUPERMARKET_CATEGORY_TEMPLATES.find((t) => t.code === matchedCode)
          : null;
        if (matchedTmpl) {
          rawCategory = matchedTmpl.name_ar;
        }
      }
    }

    if (!categoryId && name && categories.length > 0) {
      const detected = detectCategoryFromName(name, categories);
      if (detected) {
        categoryId = detected.category.id;
        if (!rawCategory) rawCategory = detected.category.name_ar;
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

    if (priceOptionsRaw) {
      primaryOptionType = normalizeGroupType(rawOptionType || 'size');
      const parsedOpts = parsePriceOptionsString(priceOptionsRaw, {
        basePrice: Number.isFinite(price) && price > 0 ? price : undefined,
      });

      if (parsedOpts.errors.length > 0) {
        validationErrors.push(...parsedOpts.errors);
        suggestedFixes.push('استخدم صيغة خيار:سعر|خيار:سعر مثل: بلدي:12|شامي:14|سوري:20');
      }

      if (parsedOpts.values.length > 0) {
        optionGroups.push({
          id: `grp-${primaryOptionType}-${idx + 1}`,
          title: OPTION_GROUP_TYPE_LABELS[primaryOptionType] || 'اختر الخيار الأساسي',
          groupType: primaryOptionType,
          selectionType: 'single',
          type: 'radio',
          required: true,
          sortOrder: 0,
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
    hasAddonGroupsSheet: parsedAddonGroups.length > 0,
    addonGroups: parsedAddonGroups,
    rows,
    summary: {
      totalRows: rows.length,
      validRows,
      invalidRows: rows.length - validRows,
      importedAddonGroups: parsedAddonGroups.length,
    },
  };
}
