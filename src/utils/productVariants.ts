import type {
  AddonGroup,
  OptionPricingMode,
  ProductOption,
  ProductOptionGroup,
  ProductOptionGroupType,
} from '../types';

export interface OptionPresetValue {
  label: string;
  skuSuffix: string;
  suggestedPricingMode: OptionPricingMode;
}

export const OPTION_GROUP_TYPE_LABELS: Record<ProductOptionGroupType, string> = {
  bread: 'نوع الخبز',
  size: 'المقاس / الحجم',
  style: 'الأسلوب / النوع',
  custom: 'خيار مخصص',
};

export const OPTION_PRESETS: Record<ProductOptionGroupType, OptionPresetValue[]> = {
  bread: [
    { label: 'بلدي', skuSuffix: 'BLD', suggestedPricingMode: 'override' },
    { label: 'شامي', skuSuffix: 'SHM', suggestedPricingMode: 'override' },
    { label: 'سوري', skuSuffix: 'SYR', suggestedPricingMode: 'override' },
    { label: 'رول', skuSuffix: 'ROL', suggestedPricingMode: 'override' },
    { label: 'فينو', skuSuffix: 'FIN', suggestedPricingMode: 'override' },
  ],
  size: [
    { label: 'صغير', skuSuffix: 'SM', suggestedPricingMode: 'override' },
    { label: 'وسط', skuSuffix: 'MD', suggestedPricingMode: 'override' },
    { label: 'كبير', skuSuffix: 'LG', suggestedPricingMode: 'override' },
    { label: 'جامبو', skuSuffix: 'JMB', suggestedPricingMode: 'override' },
    { label: 'M', skuSuffix: 'M', suggestedPricingMode: 'override' },
    { label: 'L', skuSuffix: 'L', suggestedPricingMode: 'override' },
    { label: 'كمالة', skuSuffix: 'KML', suggestedPricingMode: 'override' },
  ],
  style: [
    { label: 'عادي', skuSuffix: 'REG', suggestedPricingMode: 'delta' },
    { label: 'موزاريلا', skuSuffix: 'MOZ', suggestedPricingMode: 'delta' },
    { label: 'سبايسي', skuSuffix: 'SPC', suggestedPricingMode: 'delta' },
    { label: 'ميكس جبن', skuSuffix: 'MIX', suggestedPricingMode: 'delta' },
  ],
  custom: [
    { label: 'عادي', skuSuffix: 'STD', suggestedPricingMode: 'delta' },
    { label: 'دبل', skuSuffix: 'DBL', suggestedPricingMode: 'delta' },
  ],
};

export function normalizeArabicKey(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\s+/g, ' ');
}

export function normalizeGroupType(raw?: string | null): ProductOptionGroupType {
  const key = normalizeArabicKey(raw);
  if (!key) return 'custom';
  if (key === 'bread' || key.includes('خبز') || key.includes('عيش')) return 'bread';
  if (key === 'size' || key.includes('مقاس') || key.includes('حجم')) return 'size';
  if (
    key === 'style' ||
    key === 'variant' ||
    key.includes('اسلوب') ||
    key.includes('طريقه') ||
    key.includes('نوع') ||
    key.includes('تنوع') ||
    key.includes('خيار') ||
    key.includes('اختيار')
  ) {
    return 'style';
  }
  return 'custom';
}

export function sanitizeSkuSuffix(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

const ARABIC_TO_SUFFIX_MAP: Record<string, string> = {
  بلدي: 'BLD',
  شامي: 'SHM',
  سوري: 'SYR',
  باجيت: 'BGT',
  رول: 'ROL',
  فينو: 'FIN',
  صغير: 'SM',
  وسط: 'MD',
  كبير: 'LG',
  جامبو: 'JMB',
  كمالة: 'KML',
  كماله: 'KML',
  عادي: 'REG',
  موزاريلا: 'MOZ',
  موتزاريلا: 'MOZ',
  رومي: 'RMY',
  شيدر: 'CHD',
  ماك: 'MAC',
  فرنساوي: 'FRN',
  سبايسي: 'SPC',
  دبل: 'DBL',
  m: 'M',
  l: 'L',
  xl: 'XL',
  s: 'S',
};

export function suggestSkuSuffix(label: string, fallbackIndex = 0): string {
  const norm = normalizeArabicKey(label);
  if (ARABIC_TO_SUFFIX_MAP[norm]) return ARABIC_TO_SUFFIX_MAP[norm];
  const ascii = sanitizeSkuSuffix(label);
  if (ascii.length >= 1 && ascii.length <= 8) return ascii;
  return `V${fallbackIndex + 1}`;
}

/**
 * Default category-scoped addon groups separating sweet, savory, koshary, and fries sauces.
 */
export const DEFAULT_ADDON_GROUPS: AddonGroup[] = [
  {
    id: 'addon-ful-falafel',
    code: 'إضافات الفول والفلافل',
    nameAr: 'إضافات الفول والفلافل',
    nameEn: 'Ful & Falafel Addons',
    selectionType: 'multiple',
    isRequired: false,
    minSelect: 0,
    maxSelect: 5,
    sortOrder: 1,
    isActive: true,
    allowedCategories: ['فطور', 'الفطار', 'سندوتشات', 'ساندوتشات', 'فول وطعمية', 'شعبي', 'مطاعم'],
    blockedCategories: ['حلويات', 'حلو', 'كشري', 'مشروبات', 'عصائر', 'صيدلية', 'منظفات'],
    items: [
      { id: 'ai-egg', groupId: 'addon-ful-falafel', nameAr: 'بيضة مسلوقة', price: 10, skuSuffix: 'EGG', isAvailable: true, sortOrder: 1 },
      { id: 'ai-cheese', groupId: 'addon-ful-falafel', nameAr: 'جبنة رومي / شيدر', price: 10, skuSuffix: 'CHS', isAvailable: true, sortOrder: 2 },
      { id: 'ai-tahini', groupId: 'addon-ful-falafel', nameAr: 'طحينة إضافية', price: 5, skuSuffix: 'THN', isAvailable: true, sortOrder: 3 },
      { id: 'ai-pickles', groupId: 'addon-ful-falafel', nameAr: 'مخلل مشكل', price: 5, skuSuffix: 'PKL', isAvailable: true, sortOrder: 4 },
    ],
  },
  {
    id: 'addon-fries-sauces',
    code: 'كاتشب ومايونيز',
    nameAr: 'كاتشب ومايونيز وصوصات البطاطس',
    nameEn: 'Ketchup, Mayo & Fries Sauces',
    selectionType: 'multiple',
    isRequired: false,
    minSelect: 0,
    maxSelect: 4,
    sortOrder: 2,
    isActive: true,
    allowedCategories: ['بطاطس', 'مقليات', 'سندوتشات', 'ساندوتشات', 'وجبات سريعة', 'برجر', 'شاورما', 'فطور', 'الفطار', 'مقبلات', 'حادق'],
    blockedCategories: ['حلويات', 'حلو', 'كشري', 'مشروبات', 'عصائر', 'صيدلية', 'منظفات'],
    items: [
      { id: 'ai-ketchup', groupId: 'addon-fries-sauces', nameAr: 'كاتشب', price: 3, skuSuffix: 'KTC', isAvailable: true, sortOrder: 1 },
      { id: 'ai-mayo', groupId: 'addon-fries-sauces', nameAr: 'مايونيز', price: 4, skuSuffix: 'MYO', isAvailable: true, sortOrder: 2 },
      { id: 'ai-cheddar', groupId: 'addon-fries-sauces', nameAr: 'صوص جبنة شيدر', price: 10, skuSuffix: 'CHDR', isAvailable: true, sortOrder: 3 },
      { id: 'ai-ranch', groupId: 'addon-fries-sauces', nameAr: 'صوص رانش', price: 8, skuSuffix: 'RNC', isAvailable: true, sortOrder: 4 },
    ],
  },
  {
    id: 'addon-savory-cheese',
    code: 'إضافات الحادق',
    nameAr: 'إضافات الحادق والأجبان',
    nameEn: 'Savory & Cheese Addons',
    selectionType: 'multiple',
    isRequired: false,
    minSelect: 0,
    maxSelect: 5,
    sortOrder: 3,
    isActive: true,
    allowedCategories: ['حادق', 'كريب حادق', 'فطائر', 'فطير', 'بيتزا', 'سندوتشات', 'ساندوتشات', 'مأكولات', 'وجبات', 'برجر', 'شاورما', 'باستا'],
    blockedCategories: ['حلويات', 'حلو', 'كريب حلو', 'كشري', 'مشروبات', 'عصائر'],
    items: [
      { id: 'ai-mozzarella', groupId: 'addon-savory-cheese', nameAr: 'إضافة موزاريلا', price: 15, skuSuffix: 'XMOZ', isAvailable: true, sortOrder: 1 },
      { id: 'ai-jalapeno', groupId: 'addon-savory-cheese', nameAr: 'هالبينو', price: 7, skuSuffix: 'JLP', isAvailable: true, sortOrder: 2 },
      { id: 'ai-olives', groupId: 'addon-savory-cheese', nameAr: 'زيتون شرائح', price: 6, skuSuffix: 'OLV', isAvailable: true, sortOrder: 3 },
      { id: 'ai-pastrami', groupId: 'addon-savory-cheese', nameAr: 'إضافة بسطرمة', price: 20, skuSuffix: 'BST', isAvailable: true, sortOrder: 4 },
    ],
  },
  {
    id: 'addon-sweet',
    code: 'إضافات الحلو',
    nameAr: 'إضافات الحلو والحلويات',
    nameEn: 'Sweet & Dessert Addons',
    selectionType: 'multiple',
    isRequired: false,
    minSelect: 0,
    maxSelect: 5,
    sortOrder: 4,
    isActive: true,
    allowedCategories: ['حلويات', 'حلو', 'كريب حلو', 'فطير حلو', 'وافل', 'بان كيك', 'ديسرت', 'آيس كريم'],
    blockedCategories: ['حادق', 'كشري', 'فول', 'فطور', 'الفطار', 'بطاطس', 'سندوتشات', 'ساندوتشات', 'برجر', 'شاورما', 'بيتزا', 'مشويات'],
    items: [
      { id: 'ai-nutella', groupId: 'addon-sweet', nameAr: 'صوص نوتيلا', price: 15, skuSuffix: 'NTL', isAvailable: true, sortOrder: 1 },
      { id: 'ai-lotus', groupId: 'addon-sweet', nameAr: 'صوص لوتس', price: 15, skuSuffix: 'LTS', isAvailable: true, sortOrder: 2 },
      { id: 'ai-nuts', groupId: 'addon-sweet', nameAr: 'مكسرات مشكلة', price: 12, skuSuffix: 'NUT', isAvailable: true, sortOrder: 3 },
      { id: 'ai-cream', groupId: 'addon-sweet', nameAr: 'كريمة / قشطة', price: 10, skuSuffix: 'CRM', isAvailable: true, sortOrder: 4 },
    ],
  },
  {
    id: 'addon-koshary',
    code: 'إضافات الكشري',
    nameAr: 'إضافات الكشري',
    nameEn: 'Koshary Addons',
    selectionType: 'multiple',
    isRequired: false,
    minSelect: 0,
    maxSelect: 6,
    sortOrder: 5,
    isActive: true,
    allowedCategories: ['كشري', 'أطباق كشري', 'طواجن'],
    blockedCategories: ['حلويات', 'حلو', 'كريب حلو', 'وافل', 'فطور', 'الفطار', 'مشروبات', 'عصائر', 'بطاطس'],
    items: [
      { id: 'ai-daqa', groupId: 'addon-koshary', nameAr: 'دقة زيادة', price: 5, skuSuffix: 'DQA', isAvailable: true, sortOrder: 1 },
      { id: 'ai-shatta', groupId: 'addon-koshary', nameAr: 'شطة زيت', price: 5, skuSuffix: 'SHT', isAvailable: true, sortOrder: 2 },
      { id: 'ai-taqleya', groupId: 'addon-koshary', nameAr: 'تقلية / بصل مقرمش', price: 7, skuSuffix: 'TQL', isAvailable: true, sortOrder: 3 },
      { id: 'ai-hummus', groupId: 'addon-koshary', nameAr: 'حمص زيادة', price: 8, skuSuffix: 'HMS', isAvailable: true, sortOrder: 4 },
      { id: 'ai-salsa', groupId: 'addon-koshary', nameAr: 'صلصة زيادة', price: 6, skuSuffix: 'SLS', isAvailable: true, sortOrder: 5 },
    ],
  },
];

export type AddonCompatibilityResult = {
  allowed: boolean;
  reason?: string;
};

/**
 * Checks whether an addon group is valid for a given product category.
 * Prevents mixing sweet toppings with savory/koshary items and ensures
 * category-specific groups (like ketchup & mayo) stay on matching categories.
 */
export function isAddonGroupAllowedForCategory(
  group: Pick<AddonGroup, 'nameAr' | 'code' | 'allowedCategories' | 'blockedCategories'>,
  categoryName?: string | null
): AddonCompatibilityResult {
  const catKey = normalizeArabicKey(categoryName);
  if (!catKey) return { allowed: true };

  const groupKey = normalizeArabicKey(`${group.code} ${group.nameAr}`);

  // Explicit blocked categories check
  if (Array.isArray(group.blockedCategories)) {
    for (const blocked of group.blockedCategories) {
      const bKey = normalizeArabicKey(blocked);
      if (bKey && (catKey === bKey || catKey.includes(bKey))) {
        return {
          allowed: false,
          reason: `مجموعة الإضافات «${group.nameAr}» غير مسموح بها مع تصنيف «${categoryName}».`,
        };
      }
    }
  }

  // Hard semantic guards (sweet vs savory vs koshary)
  const isSweetGroup = /حلو|نوتيلا|لوتس|شوكولات|مكسرات|كريم|ايس كريم|sweet|dessert/.test(groupKey);
  const isSavoryGroup = /حادق|جبن|بسطرمه|موزاريلا|هالبينو|كاتشب|مايونيز|طحين|فول|فلافل|مخلل|savory/.test(groupKey);
  const isKosharyGroup = /كشري|دقه|تقليه|حمص|شطه زيت|koshary/.test(groupKey);

  const isSweetCat = /حلويات|حلو|كريب حلو|وافل|بان كيك|ديسرت|ايس كريم|sweet|dessert/.test(catKey);
  const isKosharyCat = /كشري|koshary/.test(catKey);
  const isSavoryCat = /حادق|فول|طعميه|فلافل|بطاطس|برجر|شاورما|بيتزا|مشويات|سندوتش|ساندوتش|فطور|فطار/.test(catKey);

  if (isSweetGroup && (isSavoryCat || isKosharyCat) && !isSweetCat) {
    return {
      allowed: false,
      reason: `لا يمكن ربط إضافات الحلو «${group.nameAr}» مع صنف في تصنيف «${categoryName}».`,
    };
  }
  if (isSavoryGroup && isSweetCat && !isSavoryCat) {
    return {
      allowed: false,
      reason: `لا يمكن ربط إضافات الحادق/الصوصات «${group.nameAr}» مع صنف حلو في تصنيف «${categoryName}».`,
    };
  }
  if (isKosharyGroup && !isKosharyCat && !catKey.includes('طاجن') && !catKey.includes('طواجن')) {
    return {
      allowed: false,
      reason: `لا يمكن ربط إضافات الكشري «${group.nameAr}» مع تصنيف «${categoryName}».`,
    };
  }

  // Allowed categories list check (when provided)
  if (Array.isArray(group.allowedCategories) && group.allowedCategories.length > 0) {
    const matchesAllowed = group.allowedCategories.some((allowed) => {
      const aKey = normalizeArabicKey(allowed);
      return aKey && (aKey === 'الكل' || aKey === '*' || aKey === catKey || catKey.includes(aKey) || aKey.includes(catKey));
    });
    if (!matchesAllowed) {
      return {
        allowed: false,
        reason: `مجموعة الإضافات «${group.nameAr}» مخصصة لتصنيفات (${group.allowedCategories.join('، ')}) فقط وليست «${categoryName}».`,
      };
    }
  }

  return { allowed: true };
}

export function addonGroupToProductOptionGroup(group: AddonGroup): ProductOptionGroup {
  return {
    id: group.id,
    title: group.nameAr,
    groupType: 'custom',
    selectionType: group.selectionType || 'multiple',
    type: group.selectionType === 'single' ? 'radio' : 'checkbox',
    required: Boolean(group.isRequired),
    sortOrder: group.sortOrder ?? 10,
    isAddonGroup: true,
    addonGroupCode: group.code,
    allowedCategories: group.allowedCategories,
    options: group.items
      .filter((item) => item.isAvailable !== false)
      .map((item, idx) => ({
        id: item.id,
        name: item.nameAr,
        price: Number(item.price) || 0,
        priceValue: Number(item.price) || 0,
        pricingMode: 'delta' as const,
        skuSuffix: item.skuSuffix || suggestSkuSuffix(item.nameAr, idx),
        isAvailable: item.isAvailable,
        sortOrder: item.sortOrder ?? idx,
      })),
  };
}

export function isPrimaryOptionGroup(group: ProductOptionGroup): boolean {
  if (group.isAddonGroup) return false;
  if (group.groupType && ['bread', 'size', 'style'].includes(group.groupType)) return true;
  if (group.required) return true;
  if (group.selectionType === 'single' || group.type === 'radio') return true;
  const titleKey = normalizeArabicKey(group.title);
  if (/خبز|عيش|مقاس|حجم|size|bread|style/.test(titleKey)) return true;
  return false;
}

export function isMultiSelectGroup(group: ProductOptionGroup): boolean {
  if (group.selectionType === 'multiple' || group.type === 'checkbox') return true;
  if (group.selectionType === 'single' || group.type === 'radio') return false;
  // Add-on groups, and older products saved with the legacy `multiple` flag.
  return group.isAddonGroup === true || group.multiple === true;
}

export function getOptionPriceValue(option: ProductOption): number {
  if (typeof option.priceValue === 'number' && Number.isFinite(option.priceValue)) {
    return option.priceValue;
  }
  if (typeof option.price === 'number' && Number.isFinite(option.price)) {
    return option.price;
  }
  if (typeof option.priceModifier === 'number' && Number.isFinite(option.priceModifier)) {
    return option.priceModifier;
  }
  return 0;
}

export function getOptionPricingMode(option: ProductOption, group?: ProductOptionGroup): OptionPricingMode {
  if (option.pricingMode === 'override' || option.pricingMode === 'delta') {
    return option.pricingMode;
  }
  if (group?.isAddonGroup || group?.selectionType === 'multiple' || group?.type === 'checkbox') {
    return 'delta';
  }
  return 'delta';
}

export interface VariantPriceBreakdown {
  baseMerchantPrice: number;
  selectedPrimaryAdjustment: number;
  effectiveMerchantBase: number;
  addonsTotal: number;
  merchantTotal: number;
  commissionRate: number;
  customerTotal: number;
  /** Extra delta relative to base merchant price, suitable for legacy CartItem.extraPrice */
  extraPriceDelta: number;
  compositeSku: string;
}

/**
 * Calculates final merchant and customer prices for a combination of
 * base price + selected primary option (override or delta) + optional multi-select addons.
 */
export function calculateVariantCombinationPrice(params: {
  basePrice: number;
  commissionRate?: number;
  baseSku?: string;
  optionGroups: ProductOptionGroup[];
  selectedSingle: Record<string, string>;
  selectedMultiple: Record<string, string[]>;
}): VariantPriceBreakdown {
  const basePrice = Number.isFinite(params.basePrice) ? Math.max(0, params.basePrice) : 0;
  const commissionRate = Number.isFinite(params.commissionRate) ? Math.max(0, params.commissionRate || 0) : 0;

  let effectiveBase = basePrice;
  let addonsTotal = 0;
  const skuParts: string[] = [];
  if (params.baseSku && params.baseSku.trim()) {
    skuParts.push(params.baseSku.trim().toUpperCase());
  }

  for (const group of params.optionGroups) {
    if (isMultiSelectGroup(group)) {
      const chosenNames = params.selectedMultiple[group.title] || [];
      for (const name of chosenNames) {
        const opt = group.options.find((o) => o.name === name);
        if (!opt) continue;
        const val = getOptionPriceValue(opt);
        addonsTotal += val;
        if (opt.skuSuffix) skuParts.push(sanitizeSkuSuffix(opt.skuSuffix));
      }
    } else {
      const chosenName = params.selectedSingle[group.title];
      if (!chosenName) continue;
      const opt = group.options.find((o) => o.name === chosenName);
      if (!opt) continue;
      const val = getOptionPriceValue(opt);
      const mode = getOptionPricingMode(opt, group);
      if (mode === 'override' && val > 0) {
        effectiveBase = val;
      } else {
        effectiveBase += val;
      }
      if (opt.skuSuffix) skuParts.push(sanitizeSkuSuffix(opt.skuSuffix));
    }
  }

  const merchantTotal = Math.round((effectiveBase + addonsTotal) * 100) / 100;
  const customerTotal = Math.round(merchantTotal * (1 + commissionRate / 100) * 100) / 100;
  const extraPriceDelta = Math.round((merchantTotal - basePrice) * 100) / 100;

  return {
    baseMerchantPrice: basePrice,
    selectedPrimaryAdjustment: Math.round((effectiveBase - basePrice) * 100) / 100,
    effectiveMerchantBase: Math.round(effectiveBase * 100) / 100,
    addonsTotal: Math.round(addonsTotal * 100) / 100,
    merchantTotal,
    commissionRate,
    customerTotal,
    extraPriceDelta,
    compositeSku: skuParts.filter(Boolean).join('-'),
  };
}

export interface SkuConflict {
  sku: string;
  locations: string[];
  message: string;
}

/**
 * Detects duplicate or conflicting POS/SKU suffixes within a product's option groups
 * and against optional existing store SKUs.
 */
export function detectSkuConflicts(
  baseSku: string | undefined,
  optionGroups: ProductOptionGroup[],
  existingStoreSkus: string[] = []
): SkuConflict[] {
  const conflicts: SkuConflict[] = [];
  const normalizedBase = sanitizeSkuSuffix(baseSku);
  const existingSet = new Set(
    existingStoreSkus.map((s) => sanitizeSkuSuffix(s)).filter(Boolean)
  );

  if (normalizedBase && existingSet.has(normalizedBase)) {
    conflicts.push({
      sku: normalizedBase,
      locations: ['كود POS الأساسي'],
      message: `كود POS الأساسي «${normalizedBase}» مستخدم بالفعل لصنف آخر في نفس المتجر.`,
    });
  }

  for (const group of optionGroups) {
    const suffixMap = new Map<string, string[]>();
    for (const opt of group.options) {
      const suffix = sanitizeSkuSuffix(opt.skuSuffix);
      if (!suffix) continue;
      const list = suffixMap.get(suffix) || [];
      list.push(opt.name || 'خيار بدون اسم');
      suffixMap.set(suffix, list);

      if (normalizedBase) {
        const composite = `${normalizedBase}-${suffix}`;
        if (existingSet.has(composite)) {
          conflicts.push({
            sku: composite,
            locations: [`${group.title} → ${opt.name}`],
            message: `الكود الفرعي «${composite}» يتعارض مع كود مسجل لصنف آخر في المتجر.`,
          });
        }
      }
    }

    for (const [suffix, labels] of suffixMap.entries()) {
      if (labels.length > 1) {
        const fullSku = normalizedBase ? `${normalizedBase}-${suffix}` : suffix;
        conflicts.push({
          sku: fullSku,
          locations: labels.map((l) => `${group.title} → ${l}`),
          message: `تكرار لاحقة SKU «${suffix}» داخل مجموعة «${group.title}» بين: ${labels.join('، ')}.`,
        });
      }
    }
  }

  return conflicts;
}

/**
 * Parses Excel `خيارات_الأسعار` format: `خيار:سعر|خيار:سعر`
 * Example: `بلدي:12|شامي:14|سوري:20` or `وسط:0|كبير:+15`
 */
export function parsePriceOptionsString(
  raw: string | null | undefined,
  options?: { basePrice?: number; forceMode?: OptionPricingMode }
): { values: ProductOption[]; errors: string[] } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { values: [], errors: [] };

  const segments = trimmed
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  const values: ProductOption[] = [];
  const errors: string[] = [];
  const seenLabels = new Set<string>();

  segments.forEach((segment, idx) => {
    const colonIdx = segment.indexOf(':');
    if (colonIdx === -1) {
      errors.push(`صيغة خيار السعر غير صحيحة: «${segment}» (المتوقع: خيار:سعر).`);
      return;
    }

    const label = segment.slice(0, colonIdx).trim();
    const rawPricePart = segment.slice(colonIdx + 1).trim();

    if (!label) {
      errors.push(`اسم الخيار مفقود في «${segment}».`);
      return;
    }

    const labelKey = normalizeArabicKey(label);
    if (seenLabels.has(labelKey)) {
      errors.push(`تكرار الخيار «${label}» في خيارات الأسعار.`);
      return;
    }
    seenLabels.add(labelKey);

    const isExplicitDelta = rawPricePart.startsWith('+');
    const numericStr = rawPricePart.replace(/^[+]/, '').trim();
    const parsedPrice = Number(numericStr);

    if (!numericStr || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      errors.push(`سعر الخيار «${label}» غير صالح: «${rawPricePart}».`);
      return;
    }

    const pricingMode: OptionPricingMode =
      options?.forceMode || (isExplicitDelta ? 'delta' : parsedPrice === 0 ? 'delta' : 'override');

    const deltaForLegacy =
      pricingMode === 'override' && typeof options?.basePrice === 'number'
        ? Math.max(0, Math.round((parsedPrice - options.basePrice) * 100) / 100)
        : parsedPrice;

    values.push({
      id: `opt-${idx + 1}-${suggestSkuSuffix(label, idx)}`,
      name: label,
      price: deltaForLegacy,
      priceValue: parsedPrice,
      pricingMode,
      skuSuffix: suggestSkuSuffix(label, idx),
      isDefault: idx === 0,
      isAvailable: true,
      sortOrder: idx,
    });
  });

  return { values, errors };
}

export function formatPriceOptionsString(group?: ProductOptionGroup | null): string {
  if (!group || !Array.isArray(group.options) || group.options.length === 0) return '';
  return group.options
    .map((opt) => {
      const val = getOptionPriceValue(opt);
      const mode = getOptionPricingMode(opt, group);
      return `${opt.name}:${mode === 'delta' && val >= 0 ? `+${val}` : val}`;
    })
    .join('|');
}

export function splitAddonGroupCodes(raw?: string | null): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      String(raw)
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

/**
 * Serializes customer selection of single-select and multi-select option groups
 * into the backward-compatible Record<string, string> used by CartItem.
 */
export function flattenSelectedOptions(
  selectedSingle: Record<string, string>,
  selectedMultiple: Record<string, string[]>
): Record<string, string> {
  const result: Record<string, string> = { ...selectedSingle };
  for (const [groupTitle, names] of Object.entries(selectedMultiple)) {
    if (names.length > 0) {
      result[groupTitle] = names.join('، ');
    }
  }
  return result;
}
