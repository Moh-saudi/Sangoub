import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  DEFAULT_ADDON_GROUPS,
  addonGroupToProductOptionGroup,
  calculateVariantCombinationPrice,
  detectSkuConflicts,
  isAddonGroupAllowedForCategory,
  normalizeGroupType,
  parsePriceOptionsString,
} from './productVariants.ts';
import { parseAddonGroupsSheet, parseProductsWorkbook } from './productExcel.ts';
import type { ProductOptionGroup, Store } from '../types/index.ts';

const testStore: Store = {
  id: 'store-1',
  name: 'مطعم البركة',
  nameEn: 'Al Baraka',
  type: 'مطعم فطور',
  category: 'breakfast',
  logo: '',
  banner: '',
  status: 'open',
  rating: 4.8,
  ratingCount: 100,
  deliveryTime: '20 دقيقة',
  minOrder: 20,
  deliveryFee: 10,
  locationInDistrict: 'الحي الحكومي',
  commissionRate: 10,
};

describe('productVariants calculator and validation', () => {
  it('calculates override bread + delta addon + commission markup correctly', () => {
    const breadGroup: ProductOptionGroup = {
      id: 'grp-bread',
      title: 'نوع الخبز',
      groupType: 'bread',
      selectionType: 'single',
      required: true,
      options: [
        { name: 'بلدي', price: 0, priceValue: 12, pricingMode: 'override', skuSuffix: 'BLD', isDefault: true },
        { name: 'شامي', price: 2, priceValue: 14, pricingMode: 'override', skuSuffix: 'SHM' },
        { name: 'سوري', price: 8, priceValue: 20, pricingMode: 'override', skuSuffix: 'SYR' },
      ],
    };
    const fulAddons = addonGroupToProductOptionGroup(
      DEFAULT_ADDON_GROUPS.find((g) => g.code === 'إضافات الفول والفلافل')!
    );

    const result = calculateVariantCombinationPrice({
      basePrice: 12,
      commissionRate: 10,
      baseSku: 'FUL-01',
      optionGroups: [breadGroup, fulAddons],
      selectedSingle: { 'نوع الخبز': 'شامي' },
      selectedMultiple: { [fulAddons.title]: ['بيضة مسلوقة'] },
    });

    assert.equal(result.effectiveMerchantBase, 14);
    assert.equal(result.addonsTotal, 10);
    assert.equal(result.merchantTotal, 24);
    assert.equal(result.customerTotal, 26.4);
    assert.equal(result.compositeSku, 'FUL-01-SHM-EGG');
  });

  it('detects duplicate SKU suffixes inside a group', () => {
    const group: ProductOptionGroup = {
      id: 'grp-size',
      title: 'المقاس',
      groupType: 'size',
      options: [
        { name: 'وسط', price: 0, priceValue: 20, pricingMode: 'override', skuSuffix: 'MD' },
        { name: 'كبير', price: 10, priceValue: 30, pricingMode: 'override', skuSuffix: 'md' },
      ],
    };
    const conflicts = detectSkuConflicts('FRS-01', [group]);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].sku, 'FRS-01-MD');
  });

  it('blocks sweet addons on savory/koshary categories and allows ketchup/mayo on fries', () => {
    const sweetGroup = DEFAULT_ADDON_GROUPS.find((g) => g.code === 'إضافات الحلو')!;
    const kosharyGroup = DEFAULT_ADDON_GROUPS.find((g) => g.code === 'إضافات الكشري')!;
    const friesSauces = DEFAULT_ADDON_GROUPS.find((g) => g.code === 'كاتشب ومايونيز')!;

    assert.equal(isAddonGroupAllowedForCategory(sweetGroup, 'سندوتشات').allowed, false);
    assert.equal(isAddonGroupAllowedForCategory(sweetGroup, 'كشري').allowed, false);
    assert.equal(isAddonGroupAllowedForCategory(sweetGroup, 'حلويات').allowed, true);
    assert.equal(isAddonGroupAllowedForCategory(kosharyGroup, 'حلويات').allowed, false);
    assert.equal(isAddonGroupAllowedForCategory(kosharyGroup, 'كشري').allowed, true);
    assert.equal(isAddonGroupAllowedForCategory(friesSauces, 'بطاطس').allowed, true);
    assert.equal(isAddonGroupAllowedForCategory(friesSauces, 'حلويات').allowed, false);
  });

  it('parses خيارات_الأسعار format correctly and reports malformed segments', () => {
    const ok = parsePriceOptionsString('بلدي:12|شامي:14|سوري:20', { basePrice: 12 });
    assert.equal(ok.errors.length, 0);
    assert.equal(ok.values.length, 3);
    assert.equal(ok.values[1].name, 'شامي');
    assert.equal(ok.values[1].priceValue, 14);
    assert.equal(ok.values[1].pricingMode, 'override');

    const bad = parsePriceOptionsString('بلدي12|شامي:abc');
    assert.equal(bad.errors.length, 2);
  });
});

describe('parseProductsWorkbook', () => {
  it('supports extended sheets (`بيانات_الأصناف` + `مجموعات_الإضافات`) and strict validation', () => {
    const wb = XLSX.utils.book_new();
    const productsSheet = XLSX.utils.json_to_sheet([
      {
        'اسم_المنتج_بالعربية': 'ساندوتش فول',
        'اسم_المنتج_بالانجليزية': 'Ful Sandwich',
        'المتجر': 'مطعم البركة',
        'التصنيف': 'سندوتشات',
        'سعر_التاجر': 12,
        'نوع_الخيار_الأساسي': 'bread',
        'خيارات_الأسعار': 'بلدي:12|شامي:14|سوري:20',
        'مجموعات_الإضافات': 'إضافات الفول والفلافل',
      },
      {
        'اسم_المنتج_بالعربية': 'صنف بسعر صفر',
        'المتجر': 'مطعم البركة',
        'التصنيف': 'سندوتشات',
        'سعر_التاجر': 0,
      },
      {
        'اسم_المنتج_بالعربية': 'صنف بسعر فارغ',
        'المتجر': 'مطعم البركة',
        'التصنيف': 'بطاطس',
        'سعر_التاجر': '',
      },
      {
        'اسم_المنتج_بالعربية': 'كشري بصوص حلو خطأ',
        'المتجر': 'مطعم البركة',
        'التصنيف': 'كشري',
        'سعر_التاجر': 35,
        'مجموعات_الإضافات': 'إضافات الحلو',
      },
    ]);
    const addonsSheet = XLSX.utils.json_to_sheet([
      {
        'كود_المجموعة': 'إضافات الفول والفلافل',
        'اسم_المجموعة': 'إضافات الفول والفلافل',
        'اسم_الإضافة': 'بيضة مسلوقة',
        'سعر_الإضافة': 10,
        'التصنيفات_المسموحة': 'سندوتشات، فطور',
      },
    ]);

    XLSX.utils.book_append_sheet(wb, productsSheet, 'بيانات_الأصناف');
    XLSX.utils.book_append_sheet(wb, addonsSheet, 'مجموعات_الإضافات');

    const result = parseProductsWorkbook(wb, { stores: [testStore] });
    assert.equal(result.hasExtendedColumns, true);
    assert.equal(result.hasAddonGroupsSheet, true);
    assert.equal(result.summary.validRows, 1);
    assert.equal(result.summary.invalidRows, 3);
    assert.equal(result.rows[0].optionGroups?.length, 2);
    assert.equal(result.rows[1].excelRowNumber, 3);
    assert.match(result.rows[1].error || '', /أكبر من صفر/);
    assert.match(result.rows[2].error || '', /فارغ/);
    assert.match(result.rows[3].error || '', /الحلو/);
  });

  it('remains backward compatible with legacy 12-column templates', () => {
    const wb = XLSX.utils.book_new();
    const legacySheet = XLSX.utils.json_to_sheet([
      {
        'اسم_المنتج_بالعربية': 'شاي ليبتون 250 جم',
        'اسم_المنتج_بالانجليزية': 'Lipton Tea 250g',
        'المتجر': 'مطعم البركة',
        'التصنيف': 'المشروبات',
        'سعر_التاجر': 75,
        'السعر_قبل_الخصم': 85,
        'الباركود': '6221155010012',
        'كود_POS': 'TEA-250',
        'الوصف': 'شاي أحمر ناعم',
        'الكمية_المتوفرة': 50,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
      },
    ]);
    XLSX.utils.book_append_sheet(wb, legacySheet, 'المنتجات');

    const result = parseProductsWorkbook(wb, { stores: [testStore] });
    assert.equal(result.hasExtendedColumns, false);
    assert.equal(result.summary.validRows, 1);
    assert.equal(result.rows[0].isValid, true);
    assert.equal(result.rows[0].price, 75);
  });

  it('preserves restaurant category "بطاطس" and allows "كاتشب ومايونيز" (screenshot bug regression)', () => {
    const shabrawyStore: Store = {
      ...testStore,
      id: 'store-shabrawy',
      name: 'الشبراوي',
      type: 'مطعم فطور شعبي',
      category: 'restaurant',
    };
    const wb = XLSX.utils.book_new();
    const productsSheet = XLSX.utils.json_to_sheet([
      {
        'اسم_المنتج_بالعربية': 'ساندوتش بطاطس سوري',
        'اسم_المنتج_بالانجليزية': 'Syrian Fries Sandwich',
        'المتجر': 'الشبراوي',
        'التصنيف': 'بطاطس',
        'سعر_التاجر': 25,
        'كود_POS': 'SHB-POT-SYR',
        'نوع_الخيار_الأساسي': 'bread',
        'خيارات_الأسعار': 'سوري:25',
        'مجموعات_الإضافات': 'كاتشب ومايونيز',
      },
      {
        'اسم_المنتج_بالعربية': 'ساندوتش فول سادة',
        'المتجر': 'الشبراوي',
        'التصنيف': 'سندوتشات',
        'سعر_التاجر': 14,
        'كود_POS': 'SHB-FUL-PLN',
        'نوع_الخيار_الأساسي': 'bread',
        'خيارات_الأسعار': 'بلدي:14|شامي:16|سوري:19|باجيت:17',
        'مجموعات_الإضافات': 'إضافات الفول والفلافل',
      },
      {
        'اسم_المنتج_بالعربية': 'ساندوتش صوابع أجبان فرنساوي',
        'المتجر': 'الشبراوي',
        'التصنيف': 'سندوتشات',
        'سعر_التاجر': 20,
        'كود_POS': 'SHB-FNG-FRN',
        'نوع_الخيار_الأساسي': 'variant',
        'خيارات_الأسعار': 'ماك:20|رومي:35|شيدر:35|موتزاريلا:35',
        'مجموعات_الإضافات': 'كاتشب ومايونيز',
      },
    ]);
    XLSX.utils.book_append_sheet(wb, productsSheet, 'بيانات_الأصناف');

    const result = parseProductsWorkbook(wb, { stores: [shabrawyStore] });
    assert.equal(result.summary.invalidRows, 0);
    assert.equal(result.rows[0].category, 'بطاطس');
    assert.equal(result.rows[0].isValid, true);
    assert.equal(result.rows[1].isValid, true);
    assert.equal(result.rows[1].optionGroups?.[0].options.length, 4);
    assert.equal(result.rows[1].optionGroups?.[0].options[3].skuSuffix, 'BGT');
    assert.equal(result.rows[2].isValid, true);
    assert.equal(result.rows[2].primaryOptionType, 'style');
    assert.equal(normalizeGroupType('variant'), 'style');
  });

  it('parses clean multi-sheet `خيارات_الأصناف` linked by POS SKU and name, and flags orphan rows', () => {
    const wb = XLSX.utils.book_new();
    const productsSheet = XLSX.utils.json_to_sheet([
      {
        'اسم_المنتج_بالعربية': 'ساندوتش فول سادة',
        'المتجر': 'مطعم البركة',
        'التصنيف': 'سندوتشات',
        'سعر_التاجر': 14,
        'كود_POS': 'FUL-01',
        'مجموعات_الإضافات': 'إضافات الفول والفلافل',
      },
      {
        'اسم_المنتج_بالعربية': 'بطاطس مقلية',
        'المتجر': 'مطعم البركة',
        'التصنيف': 'بطاطس',
        'سعر_التاجر': 20,
        'مجموعات_الإضافات': 'كاتشب ومايونيز',
      },
    ]);
    const optionsSheet = XLSX.utils.json_to_sheet([
      { 'كود_POS': 'FUL-01', 'اسم_المنتج_بالعربية': 'ساندوتش فول سادة', 'نوع_الخيار': 'bread', 'عنوان_المجموعة': 'نوع الخبز', 'اسم_الخيار': 'بلدي', 'السعر': 14, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'BLD', 'افتراضي': 'نعم', 'متاح': 'نعم' },
      { 'كود_POS': 'FUL-01', 'اسم_المنتج_بالعربية': 'ساندوتش فول سادة', 'نوع_الخيار': 'bread', 'عنوان_المجموعة': 'نوع الخبز', 'اسم_الخيار': 'شامي', 'السعر': 16, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'SHM', 'افتراضي': 'لا', 'متاح': 'نعم' },
      { 'كود_POS': '', 'اسم_المنتج_بالعربية': 'بطاطس مقلية', 'نوع_الخيار': 'size', 'عنوان_المجموعة': 'المقاس / الحجم', 'اسم_الخيار': 'وسط', 'السعر': 20, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'MD', 'افتراضي': 'نعم', 'متاح': 'نعم' },
      { 'كود_POS': '', 'اسم_المنتج_بالعربية': 'بطاطس مقلية', 'نوع_الخيار': 'size', 'عنوان_المجموعة': 'المقاس / الحجم', 'اسم_الخيار': 'كبير', 'السعر': 10, 'نمط_التسعير': 'إضافة', 'لاحقة_SKU': 'LG', 'افتراضي': 'لا', 'متاح': 'نعم' },
      { 'كود_POS': 'ORPHAN-99', 'اسم_المنتج_بالعربية': 'صنف غير موجود', 'نوع_الخيار': 'size', 'عنوان_المجموعة': 'المقاس', 'اسم_الخيار': 'وسط', 'السعر': 30, 'نمط_التسعير': 'سعر_كامل' },
    ]);
    const addonsSheet = XLSX.utils.json_to_sheet([
      { 'كود_المجموعة': 'إضافات الفول والفلافل', 'اسم_المجموعة': 'إضافات الفول والفلافل', 'اسم_الإضافة': 'بيضة مسلوقة', 'سعر_الإضافة': 10, 'التصنيفات_المسموحة': 'سندوتشات' },
      { 'كود_المجموعة': 'إضافات الفول والفلافل', 'اسم_المجموعة': 'إضافات الفول والفلافل', 'اسم_الإضافة': 'بيضة مسلوقة', 'سعر_الإضافة': 10, 'التصنيفات_المسموحة': 'فطور' },
    ]);

    XLSX.utils.book_append_sheet(wb, productsSheet, 'بيانات_الأصناف');
    XLSX.utils.book_append_sheet(wb, optionsSheet, 'خيارات_الأصناف');
    XLSX.utils.book_append_sheet(wb, addonsSheet, 'مجموعات_الإضافات');

    const result = parseProductsWorkbook(wb, { stores: [testStore] });
    assert.equal(result.hasOptionsSheet, true);
    assert.equal(result.parsedOptionsCount, 5);
    assert.equal(result.summary.validRows, 2);
    assert.equal(result.rows[0].optionGroups?.length, 2);
    assert.equal(result.rows[0].optionGroups?.[0].options[1].priceValue, 16);
    assert.equal(result.rows[0].optionGroups?.[0].options[1].price, 2);
    assert.equal(result.rows[1].optionGroups?.[0].options[1].pricingMode, 'delta');
    assert.equal(result.rows[1].optionGroups?.[0].options[1].price, 10);
    assert.equal(result.variantSheetErrors.length, 1);
    assert.match(result.variantSheetErrors[0].errorReason, /ORPHAN-99/);

    // Verify repeated addon group rows merged categories and deduplicated items
    const parsedAddons = parseAddonGroupsSheet(wb);
    assert.equal(parsedAddons.length, 1);
    assert.equal(parsedAddons[0].items.length, 1);
    assert.deepEqual(parsedAddons[0].allowedCategories, ['سندوتشات', 'فطور']);
  });
});
