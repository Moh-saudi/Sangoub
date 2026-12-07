export type OfferPlacement = 'default' | 'global_top20' | 'store_top' | 'both_top';

export interface OfferWorkflowMeta {
  status?: 'pending_approval' | 'approved' | 'rejected';
  proposed?: number;
  reason?: string;
  start?: string;
  end?: string;
  max?: number;
  occasion?: boolean;
  occasionName?: string;
  placement?: OfferPlacement;
  priority?: number;
  submittedAt?: string;
  approvedAt?: string;
  rejectedAt?: string;
}

const OFFER_META_PREFIX = '[[SNG_OFFER:';
const OFFER_META_SUFFIX = ']]';

/** Encodes workflow metadata into `products.offer_title` when optional Supabase columns are absent. */
export function encodeOfferTitle(
  title: string | null | undefined,
  meta?: OfferWorkflowMeta | null
): string | null {
  const cleanTitle = decodeOfferTitle(title).offerTitle || '';
  if (!meta || Object.keys(meta).length === 0) {
    return cleanTitle || null;
  }
  const compact: Record<string, unknown> = {};
  if (meta.status) compact.status = meta.status;
  if (typeof meta.proposed === 'number' && Number.isFinite(meta.proposed) && meta.proposed > 0) {
    compact.proposed = meta.proposed;
  }
  if (meta.reason) compact.reason = meta.reason;
  if (meta.start) compact.start = meta.start;
  if (meta.end) compact.end = meta.end;
  if (typeof meta.max === 'number' && Number.isFinite(meta.max) && meta.max > 0) {
    compact.max = meta.max;
  }
  if (meta.occasion) compact.occasion = true;
  if (meta.occasionName) compact.occasionName = meta.occasionName;
  if (meta.placement && meta.placement !== 'default') compact.placement = meta.placement;
  if (typeof meta.priority === 'number' && Number.isFinite(meta.priority) && meta.priority > 0) {
    compact.priority = Math.floor(meta.priority);
  }
  if (meta.submittedAt) compact.submittedAt = meta.submittedAt;
  if (meta.approvedAt) compact.approvedAt = meta.approvedAt;
  if (meta.rejectedAt) compact.rejectedAt = meta.rejectedAt;

  if (Object.keys(compact).length === 0) {
    return cleanTitle || null;
  }
  return `${cleanTitle}${OFFER_META_PREFIX}${JSON.stringify(compact)}${OFFER_META_SUFFIX}`;
}

/** Extracts clean display title and embedded workflow metadata from `products.offer_title`. */
export function decodeOfferTitle(
  raw: string | null | undefined
): { offerTitle?: string; meta?: OfferWorkflowMeta } {
  if (!raw || typeof raw !== 'string') return {};
  const startIdx = raw.indexOf(OFFER_META_PREFIX);
  if (startIdx === -1) {
    const trimmed = raw.trim();
    return trimmed ? { offerTitle: trimmed } : {};
  }
  const cleanTitle = raw.slice(0, startIdx).trim();
  const endIdx = raw.lastIndexOf(OFFER_META_SUFFIX);
  if (endIdx < startIdx + OFFER_META_PREFIX.length) {
    return cleanTitle ? { offerTitle: cleanTitle } : {};
  }
  const jsonText = raw.slice(startIdx + OFFER_META_PREFIX.length, endIdx);
  try {
    const parsed = JSON.parse(jsonText) as OfferWorkflowMeta;
    return {
      ...(cleanTitle ? { offerTitle: cleanTitle } : {}),
      meta: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined,
    };
  } catch {
    return cleanTitle ? { offerTitle: cleanTitle } : {};
  }
}

export function resolveOfferStatus(
  title: string | undefined,
  price: number,
  originalPrice: number | undefined,
  status?: string
): OfferWorkflowMeta['status'] {
  if (status === 'pending_approval' || status === 'approved' || status === 'rejected') return status;
  if (originalPrice !== undefined && Number.isFinite(originalPrice)) {
    if (originalPrice > price) return 'approved';
    if (title && originalPrice <= price) return 'pending_approval';
  }
  return undefined;
}
