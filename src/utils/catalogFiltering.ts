export type StoreVerticalKind = 'pharmacy' | 'food' | 'grocery' | 'general';

function normalizeArabicText(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '');
}

export function normalizeStoreVertical(
  storeType?: string | null,
  storeCategory?: string | null,
): StoreVerticalKind {
  const combined = `${normalizeArabicText(storeType)} ${normalizeArabicText(storeCategory)}`.trim();
  if (!combined) return 'general';

  if (/(pharm|صيدل|طبي|ادوي|دواء|علاج)/.test(combined)) {
    return 'pharmacy';
  }
  if (
    /(restaurant|seafood|breakfast|cafe|desserts|bakery|beverage|\brest\b|مطعم|مطاعم|كشري|فطور|فطار|كافيه|حلويات|مخبز|مخبوز|اسماك|عصائر|مشويات|شاورما|بيتزا|برجر|اكل)/.test(
      combined,
    )
  ) {
    return 'food';
  }
  if (
    /(supermarket|grocery|\bgroc\b|produce|سوبر|بقال|هايبر|ميني ماركت|خضروات|فواكه)/.test(
      combined,
    )
  ) {
    return 'grocery';
  }
  return 'general';
}

export function isCategoryAllowedForStore(
  category?: string | null,
  storeType?: string | null,
  storeCategory?: string | null,
): boolean {
  const vertical = normalizeStoreVertical(storeType, storeCategory);
  if (vertical === 'general') return true;

  const cat = normalizeArabicText(category);
  if (!cat || cat === 'عام' || cat === 'غير مصنف' || cat === 'اصناف متنوعه') {
    return vertical !== 'pharmacy';
  }

  const isPharmacyCat = /(ادوي|صيدل|مستلزمات طب)/.test(cat);
  const isMedicalCareCat = /(عنايه شخص|عنايه|اطفال|تجميل|عطور|صحه|مكملات)/.test(cat);
  const isFoodCat =
    /(فطور|فطار|سندوتش|مشوي|بيتزا|برجر|كشري|طواجن|اسماك|بحري|وجبات|مخبوز|معجنات|حلويات|مطعم|فطائر|مقبلات|سلطات|مشروبات|عصائر)/.test(
      cat,
    );
  const isNonFoodHouseholdCat =
    /(منظف|عنايه بالمنزل|مكتب|مدرس|سيارات|حيوانات|الكتروني|ادوات منزل|ورقيات)/.test(
      cat,
    );

  if (vertical === 'pharmacy') {
    if (isFoodCat) return false;
    return isPharmacyCat || isMedicalCareCat;
  }

  if (vertical === 'food') {
    if (isPharmacyCat || isNonFoodHouseholdCat) return false;
    return true;
  }

  if (vertical === 'grocery') {
    if (isPharmacyCat) return false;
    return true;
  }

  return true;
}

export function getMerchantCategorySuggestions(
  storeType?: string | null,
  storeCategory?: string | null,
  existingCategories: string[] = [],
): string[] {
  const vertical = normalizeStoreVertical(storeType, storeCategory);

  const presetsByVertical: Record<StoreVerticalKind, string[]> = {
    food: [
      'فطور',
      'سندوتشات',
      'مشويات',
      'وجبات رئيسية',
      'كشري وطواجن',
      'بيتزا وفطائر',
      'مقبلات وسلطات',
      'مشروبات',
      'حلويات',
      'وجبات خفيفة',
      'أصناف متنوعة',
    ],
    pharmacy: [
      'أدوية وصيدلية',
      'مستلزمات طبية',
      'العناية الشخصية',
      'مستلزمات الأطفال',
      'التجميل والعطور',
      'فيتامينات ومكملات',
      'أصناف متنوعة',
    ],
    grocery: [
      'الفطار والألبان',
      'المشروبات والعصائر',
      'سوبر ماركت بالقطعة',
      'وجبات خفيفة وشيبسي',
      'خضروات وفواكه',
      'المخبوزات',
      'المعلبات والبقوليات',
      'اللحوم والدواجن',
      'المنظفات والعناية بالمنزل',
      'العناية الشخصية',
      'مستلزمات المكتب والمدرسة',
      'أصناف متنوعة',
    ],
    general: [
      'فطور',
      'سندوتشات',
      'وجبات خفيفة',
      'مشروبات',
      'حلويات',
      'سوبر ماركت بالقطعة',
      'منظفات وعناية بالمنزل',
      'العناية الشخصية',
      'أصناف متنوعة',
    ],
  };

  const merged = new Set<string>();
  for (const cat of existingCategories) {
    const trimmed = String(cat || '').trim();
    if (trimmed) merged.add(trimmed);
  }
  for (const preset of presetsByVertical[vertical]) {
    merged.add(preset);
  }

  return Array.from(merged);
}
