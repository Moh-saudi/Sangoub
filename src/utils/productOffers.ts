import type { Product, Store } from "../types";
import { matchStoreId } from "./storeAssets.ts";
import { decodeOfferTitle, resolveOfferStatus } from './offerMetadata.ts';
import { cairoInputToIso } from './cairoTime.ts';

const cairoDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const dateOnly = /^\d{4}-\d{2}-\d{2}$/;

export function offerIsActive(product: Product, now = Date.now()): boolean {
  if (product.archived || product.inStock === false) return false;
  const status = resolveOfferStatus(product.offerTitle, product.price, product.originalPrice, product.offerStatus);
  if (status === 'pending_approval' || status === 'rejected') return false;
  const { offerStartDate: start, offerEndDate: end } = product;
  const day = (start && dateOnly.test(start)) || (end && dateOnly.test(end)) ? cairoDay.format(now) : '';
  if (start && (dateOnly.test(start) ? day < start : now < Date.parse(start))) return false;
  if (end && (dateOnly.test(end) ? day > end : now >= Date.parse(end))) return false;
  return true;
}

export function hasProductOffer(product: Product, now = Date.now()): product is Product & { originalPrice: number } {
  return Number.isFinite(product.price) && product.price >= 0 &&
    Number.isFinite(product.originalPrice) && product.originalPrice! > product.price &&
    offerIsActive(product, now);
}

export function hasOfferLabel(product: Product, now = Date.now()): boolean {
  return offerIsActive(product, now) && (
    hasProductOffer(product, now) || !!product.offerTitle ||
    !!product.badge?.includes('عرض') || !!product.badge?.includes('خصم')
  );
}

export function nextOfferBoundary(products: Product[], now = Date.now()): number | undefined {
  let next = Infinity;
  for (const product of products) {
    for (const [date, isEnd] of [[product.offerStartDate, false], [product.offerEndDate, true]] as const) {
      if (!date) continue;
      let boundary = Date.parse(date);
      if (Number.isFinite(boundary) && dateOnly.test(date)) {
        const day = new Date(boundary + (isEnd ? 86_400_000 : 0)).toISOString().slice(0, 10);
        try {
          boundary = Date.parse(cairoInputToIso(`${day}T00:00`));
        } catch {
          // Cairo's spring clock change skips midnight.
          boundary = Date.parse(cairoInputToIso(`${day}T01:00`));
        }
      }
      if (boundary > now && boundary < next) next = boundary;
    }
  }
  return Number.isFinite(next) ? next : undefined;
}

export function compareOfferPlacement(a: Product, b: Product, forStore = false, now = Date.now()): number {
  const rank = (product: Product) => {
    if (product.offerPlacement !== 'both_top' && product.offerPlacement !== (forStore ? 'store_top' : 'global_top20')) return 22;
    if (!hasOfferLabel(product, now)) return 22;
    const priority = product.offerPriority;
    return Number.isInteger(priority) && priority! >= 1 && priority! <= 20 ? priority! : 21;
  };
  return rank(a) - rank(b);
}

export function compareOfferDiscount(a: Product, b: Product): number {
  const saving = (product: Product) => Math.max(0, (product.originalPrice ?? product.price) - product.price);
  const ratio = (product: Product) => product.originalPrice && product.originalPrice > 0 ? saving(product) / product.originalPrice : 0;
  return ratio(b) - ratio(a) || saving(b) - saving(a);
}

export function readProductOffer(row: {
  offer_title?: string | null;
  offer_status?: string | null;
  offer_start_date?: string | null;
  offer_end_date?: string | null;
}, price: number, originalPrice?: number) {
  const { offerTitle, meta } = decodeOfferTitle(row.offer_title);
  return {
    offerTitle,
    offerStatus: resolveOfferStatus(offerTitle, price, originalPrice, meta?.status ?? row.offer_status ?? undefined),
    offerStartDate: meta?.start ?? row.offer_start_date ?? undefined,
    offerEndDate: meta?.end ?? row.offer_end_date ?? undefined,
    offerPlacement: meta?.placement ?? 'default',
    offerPriority: meta?.priority,
    offerSubmittedAt: meta?.submittedAt,
    offerApprovedAt: meta?.approvedAt,
    offerRejectedAt: meta?.rejectedAt,
    meta,
  } satisfies Partial<Product> & { meta: unknown };
}

export function productDiscountPercent(product: Product): number {
  return hasProductOffer(product) ? Math.round((1 - product.price / product.originalPrice!) * 100) : 0;
}

export function availableOffers(products: Product[], stores: Store[]): Product[] {
  const openStores = stores.filter(store => store.status === "open");
  const closedStores = stores.filter(store => store.status === "closed");

  return products.filter(product => {
    if (!hasProductOffer(product) || product.archived || !product.inStock || !product.name) {
      return false;
    }

    // 1. Strictly exclude offers of closed stores
    const isClosed = closedStores.some(s => matchStoreId(s.id, product.storeId) || s.id === product.storeId || (s.name && product.storeName === s.name));
    if (isClosed) return false;

    // 2. Must belong to an open store
    const isOpen = openStores.some(s => matchStoreId(s.id, product.storeId) || s.id === product.storeId || (s.name && product.storeName === s.name));
    if (isOpen) return true;

    // 3. Fallback: If product has no storeId and central Sangoub store is open, include it
    const sangoubStore = stores.find(s => s.id === 'a0000000-0000-0000-0000-000000000001' || s.name?.includes('سنجوب'));
    if (!product.storeId && sangoubStore?.status === 'open') return true;

    return false;
  });
}
