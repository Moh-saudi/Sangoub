// Turns one row of the HyperOne catalogue sheet into a Sangoub product.
// Prices stay exactly as printed on the site, in Egyptian pounds.

export interface HyperOneRow {
  'Product name'?: unknown;
  SKU?: unknown;
  Brand?: unknown;
  'Main category'?: unknown;
  'Category path (deepest)'?: unknown;
  'Price (EGP) as shown'?: unknown;
  'Old price (EGP) as shown'?: unknown;
  'Discount % (badge as shown)'?: unknown;
  'Availability (as shown)'?: unknown;
  'Units left'?: unknown;
  'Image file'?: unknown;
  Notes?: unknown;
}

export interface MappedProduct {
  sku: string;
  imageFile: string;
  name: string;
  name_en: string;
  description: string;
  price: number;
  original_price: number | null;
  badge: string | null;
  category: string;
  category_path: string[];
  is_available: boolean;
  stock_quantity: number;
  is_popular: boolean;
  merchant_pos_sku: string;
  barcode: string | null;
}

const text = (value: unknown) => (value == null ? '' : String(value).trim());
const money = (value: unknown) => {
  const number = typeof value === 'number' ? value : Number(text(value));
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : null;
};

/** The category path in Arabic, main category first. */
export function arabicPath(row: HyperOneRow, arabic: Record<string, string>): string[] {
  const english = text(row['Category path (deepest)']) || text(row['Main category']);
  const path: string[] = [];
  for (const part of english.split('>')) {
    const name = part.trim();
    if (!name) continue;
    const translated = arabic[name];
    if (!translated) throw new Error(`No Arabic name for category "${name}"`);
    // Two English names can share one Arabic name (an internal copy of a
    // category); a level that repeats its parent is dropped.
    if (path[path.length - 1] !== translated) path.push(translated);
  }
  if (path.length === 0) throw new Error(`Row ${text(row.SKU)} has no category`);
  return path;
}

export function mapHyperOneRow(row: HyperOneRow, arabic: Record<string, string>): MappedProduct {
  const sku = text(row.SKU);
  const name = text(row['Product name']);
  const price = money(row['Price (EGP) as shown']);
  if (!sku || !name) throw new Error(`Row without SKU or name: ${JSON.stringify(row).slice(0, 120)}`);
  if (price == null || price < 0) throw new Error(`Row ${sku} has no price`);

  const old = money(row['Old price (EGP) as shown']);
  const notes = text(row.Notes);
  const soldOut = text(row['Availability (as shown)']).toLowerCase() !== 'in stock';
  const units = Number(row['Units left']);
  const discount = Number(row['Discount % (badge as shown)']);
  const range = /Price varies by variant:\s*([\d.]+)\s*-\s*([\d.]+)/i.exec(notes);
  const path = arabicPath(row, arabic);
  const brand = text(row.Brand);

  const description = [
    path.join(' › '),
    brand ? `الماركة: ${brand}` : '',
    // The sheet holds the lowest price of a product sold in several sizes.
    range ? `السعر حسب النوع: من ${range[1]} إلى ${range[2]} ج.م` : '',
  ].filter(Boolean).join(' · ');

  return {
    sku,
    imageFile: text(row['Image file']),
    name,
    name_en: name,
    description,
    price,
    original_price: old != null && old > price ? old : null,
    badge: Number.isFinite(discount) && discount !== 0
      ? `خصم ${Math.abs(Math.round(discount))}%`
      : /site flag: new/i.test(notes) ? 'جديد' : null,
    category: path[0],
    category_path: path,
    is_available: !soldOut,
    stock_quantity: soldOut ? 0 : Number.isFinite(units) && units > 0 ? Math.max(1, Math.floor(units)) : 0,
    is_popular: /site flag: best seller/i.test(notes),
    merchant_pos_sku: sku,
    barcode: /^\d{8,14}$/.test(sku) ? sku : null,
  };
}
