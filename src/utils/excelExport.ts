import * as XLSX from 'xlsx';
import type { Product } from '../types';
import {
  getOptionPriceValue,
  getOptionPricingMode,
  isMultiSelectGroup,
  normalizeArabicKey,
} from './productVariants';

/**
 * تصدير قائمة المنتجات إلى ملف Excel متعدد الشيتات النظيف (بدون دمج خيارات الأسعار بـ |)
 * متوافق مباشرةً مع معالج الاستيراد:
 * 1. بيانات_الأصناف
 * 2. خيارات_الأصناف (صف لكل خيار وسعر)
 * 3. مجموعات_الإضافات (صف لكل إضافة)
 */
export function exportProductsToExcel(products: Product[], storeName: string) {
  const now = new Date();

  // 1. شيت بيانات_الأصناف (الأعمدة الـ 12 القياسية + مجموعات_الإضافات فقط بدون خيارات مدمجة)
  const productRows = products.map((p) => {
    const addonCodes = (p.optionGroups || [])
      .filter((g) => g.isAddonGroup || isMultiSelectGroup(g))
      .map((g) => g.addonGroupCode || g.title)
      .filter(Boolean);

    return {
      'اسم_المنتج_بالعربية': p.name || '',
      'اسم_المنتج_بالانجليزية': p.nameEn || '',
      'المتجر': storeName || p.storeName || '',
      'التصنيف': p.category || 'عام',
      'سعر_التاجر': p.merchantPrice ?? p.price ?? 0,
      'السعر_قبل_الخصم': p.originalPrice || '',
      'الباركود': p.barcode || '',
      'كود_POS': p.merchantPosSku || '',
      'الوصف': p.description || '',
      'الكمية_المتوفرة': p.stockQuantity ?? 50,
      'متاح_للطلب': p.inStock ? 'نعم' : 'لا',
      'صنف_مميز': p.isPopular ? 'نعم' : 'لا',
      'مجموعات_الإضافات': addonCodes.join('، '),
    };
  });

  const productsWs = XLSX.utils.json_to_sheet(productRows);
  productsWs['!cols'] = [
    { wch: 30 }, // اسم_المنتج_بالعربية
    { wch: 26 }, // اسم_المنتج_بالانجليزية
    { wch: 22 }, // المتجر
    { wch: 18 }, // التصنيف
    { wch: 12 }, // سعر_التاجر
    { wch: 15 }, // السعر_قبل_الخصم
    { wch: 18 }, // الباركود
    { wch: 16 }, // كود_POS
    { wch: 40 }, // الوصف
    { wch: 14 }, // الكمية_المتوفرة
    { wch: 12 }, // متاح_للطلب
    { wch: 12 }, // صنف_مميز
    { wch: 28 }, // مجموعات_الإضافات
  ];

  // 2. شيت خيارات_الأصناف (صف لكل خيار خبز/مقاس/أسلوب)
  const optionRows: Array<Record<string, string | number>> = [];
  products.forEach((p) => {
    const primaryGroups = (p.optionGroups || []).filter(
      (g) => !g.isAddonGroup && !isMultiSelectGroup(g)
    );
    primaryGroups.forEach((grp) => {
      (grp.options || []).forEach((opt) => {
        const mode = getOptionPricingMode(opt, grp);
        optionRows.push({
          'كود_POS': p.merchantPosSku || '',
          'اسم_المنتج_بالعربية': p.name || '',
          'نوع_الخيار': grp.groupType || 'size',
          'عنوان_المجموعة': grp.title || '',
          'اسم_الخيار': opt.name || '',
          'السعر': getOptionPriceValue(opt),
          'نمط_التسعير': mode === 'delta' ? 'إضافة' : 'سعر_كامل',
          'لاحقة_SKU': opt.skuSuffix || '',
          'افتراضي': opt.isDefault ? 'نعم' : 'لا',
          'متاح': opt.isAvailable === false ? 'لا' : 'نعم',
        });
      });
    });
  });

  const optionsWs = XLSX.utils.json_to_sheet(
    optionRows.length > 0
      ? optionRows
      : [
          {
            'كود_POS': '',
            'اسم_المنتج_بالعربية': '',
            'نوع_الخيار': 'bread',
            'عنوان_المجموعة': 'نوع الخبز',
            'اسم_الخيار': '',
            'السعر': '',
            'نمط_التسعير': 'سعر_كامل',
            'لاحقة_SKU': '',
            'افتراضي': 'نعم',
            'متاح': 'نعم',
          },
        ]
  );
  optionsWs['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 14 },
    { wch: 20 },
    { wch: 18 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
  ];

  // 3. شيت مجموعات_الإضافات (فريد لكل مجموعة وعنصر إضافة مرتبط بالمنتجات المصدّرة)
  const addonRows: Array<Record<string, string | number>> = [];
  const seenAddonKeys = new Set<string>();
  products.forEach((p) => {
    const addonGroups = (p.optionGroups || []).filter(
      (g) => g.isAddonGroup || isMultiSelectGroup(g)
    );
    addonGroups.forEach((grp) => {
      const code = grp.addonGroupCode || grp.title;
      (grp.options || []).forEach((opt) => {
        const dedupKey = `${normalizeArabicKey(code)}::${normalizeArabicKey(opt.name)}`;
        if (seenAddonKeys.has(dedupKey)) return;
        seenAddonKeys.add(dedupKey);
        addonRows.push({
          'كود_المجموعة': code,
          'اسم_المجموعة': grp.title,
          'نوع_الاختيار': grp.selectionType === 'single' ? 'واحد' : 'متعدد',
          'اسم_الإضافة': opt.name,
          'سعر_الإضافة': getOptionPriceValue(opt),
          'لاحقة_SKU': opt.skuSuffix || '',
          'التصنيفات_المسموحة': (grp.allowedCategories || []).join('، '),
          'التصنيفات_المحظورة': '',
        });
      });
    });
  });

  const addonsWs = XLSX.utils.json_to_sheet(
    addonRows.length > 0
      ? addonRows
      : [
          {
            'كود_المجموعة': '',
            'اسم_المجموعة': '',
            'نوع_الاختيار': 'متعدد',
            'اسم_الإضافة': '',
            'سعر_الإضافة': '',
            'لاحقة_SKU': '',
            'التصنيفات_المسموحة': '',
            'التصنيفات_المحظورة': '',
          },
        ]
  );
  addonsWs['!cols'] = [
    { wch: 24 },
    { wch: 26 },
    { wch: 12 },
    { wch: 22 },
    { wch: 14 },
    { wch: 12 },
    { wch: 36 },
    { wch: 28 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, productsWs, 'بيانات_الأصناف');
  XLSX.utils.book_append_sheet(wb, optionsWs, 'خيارات_الأصناف');
  XLSX.utils.book_append_sheet(wb, addonsWs, 'مجموعات_الإضافات');

  const safeStoreName = storeName.replace(/[\\/:*?"<>|]/g, '').trim() || 'المتجر';
  const fileDate = now.toISOString().slice(0, 10);
  const filename = `منتجات_${safeStoreName}_سنجوب_الذكي_${fileDate}.xlsx`;

  XLSX.writeFile(wb, filename);
}
