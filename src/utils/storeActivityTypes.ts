import type { StoreCategory } from "../types";

/**
 * Suggested activity types per main category. The chosen label is stored as the
 * store's free-text `type`, so existing values keep working and merchants can
 * still type a custom activity when none of the suggestions fit.
 */
export const storeActivityPresets: Record<StoreCategory, string[]> = {
  restaurant: [
    "مطعم",
    "كشري مصري",
    "مطعم بيتزا وفطائر",
    "مطعم مشويات وكباب",
    "مطعم أكلات شعبية وفطار",
    "مطعم فراخ ووجبات سريعة",
    "مطعم أكل بيتي",
  ],
  seafood: [
    "مطعم أسماك ومأكولات بحرية",
    "محل أسماك طازجة",
    "سمك مشوي وجمبري",
  ],
  supermarket: [
    "سوبرماركت ومستلزمات البيت اليومية",
    "سوبر ماركت بالقطعة",
    "مخزن وسوبرماركت مركزي",
    "بقالة وتموين",
    "خضار وفاكهة",
    "منظفات وأدوات منزلية",
    "منتجات ألبان وأجبان",
  ],
  breakfast: [
    "فطار",
    "مطعم فطور شعبي",
    "فول وطعمية",
    "مخبز وعيش بلدي",
    "فطائر ومعجنات",
  ],
  sandwiches: [
    "سندوتشات",
    "شاورما",
    "برجر",
    "كبدة وسجق",
  ],
  cafe: [
    "كافيه ومشروبات",
    "عصائر طبيعية",
    "قهوة ومشروبات ساخنة",
  ],
  desserts: [
    "حلويات شرقية",
    "حلويات غربية وتورت",
    "آيس كريم",
    "مخبوزات وكيك",
  ],
  pharmacy: [
    "صيدلية وعناية طبية",
    "مستحضرات تجميل وعناية شخصية",
    "مستلزمات أطفال",
  ],
};

function normalizeArabic(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

/**
 * Activity suggestions for a category, filtered by a search query. Without a
 * query it returns the category's own presets; with a query it searches every
 * category so a merchant can still find "صيدلية" while "مطاعم" is selected.
 * Matches from the selected category come first.
 */
export function filterActivityTypes(category: StoreCategory, query: string): string[] {
  const needle = normalizeArabic(query);
  const own = storeActivityPresets[category] || [];
  if (!needle) return [...own];
  const others = (Object.keys(storeActivityPresets) as StoreCategory[])
    .filter(key => key !== category)
    .flatMap(key => storeActivityPresets[key]);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const label of [...own, ...others]) {
    if (seen.has(label)) continue;
    if (normalizeArabic(label).includes(needle)) {
      seen.add(label);
      result.push(label);
    }
  }
  return result;
}
