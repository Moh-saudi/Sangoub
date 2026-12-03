import React, { useState, useMemo } from 'react';
import {
  Tag,
  Search,
  Plus,
  Edit2,
  Trash2,
  Percent,
  Sparkles,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  X,
  ExternalLink,
  Flame,
  Check,
  TrendingUp,
  Package,
  Layers,
  ShoppingBag,
  SlidersHorizontal,
  ChevronDown,
  Info,
  CheckCircle,
  XCircle,
  ShieldCheck,
  Clock3,
  LayoutGrid,
  Table2,
  Pin,
  CopyCheck,
} from 'lucide-react';
import type { Product, Store, Order } from '../types';
import { formatEGP } from '../utils/orderCalculations';
import { matchStoreId } from '../utils/storeAssets';
import { getStoreSlug } from '../utils/storeAssets';
import { saveRecord } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import { adminApi } from '../lib/adminApi';
import { authenticatedApi } from '../lib/authenticatedApi';
import { MerchantProductImage } from './MerchantProductImage';
import { MerchantModal } from './ui/MerchantModal';
import { encodeOfferTitle, type OfferPlacement } from '../utils/offerMetadata';

export interface OffersManagerProps {
  products: Product[];
  stores: Store[];
  orders?: Order[];
  fixedStoreId?: string; // Merchant scope: If passed, only products belonging to this store are managed
  onProductUpdate?: (updatedProduct: Product) => void;
}

const OCCASION_PRESETS = [
  { label: 'شهر رمضان المبارك' },
  { label: 'عروض الصيف والانتعاش' },
  { label: 'الجمعة البيضاء والتوفير' },
  { label: 'عروض العودة للدراسة' },
  { label: 'ساعة الغداء التوفيرية' },
  { label: 'عروض الصباح والقهوة' },
  { label: 'افتتاح وتدشين الفرع' },
];

const BADGE_PRESETS = [
  'عرض خاص',
  'صفقة سريعة',
  'الأكثر طلباً',
  'وفر أكثر',
  'حصري لسنجوب',
  'خصم نصف السعر',
];

export function OffersManager({
  products,
  stores,
  orders = [],
  fixedStoreId,
  onProductUpdate,
}: OffersManagerProps) {

  // Store status filter: open_only by default in Admin view; in Merchant view (fixedStoreId), always show store products
  const [storeStatusFilter, setStoreStatusFilter] = useState<'open_only' | 'all'>(() =>
    fixedStoreId ? 'all' : 'open_only'
  );

  // Helper to check if a product is in stock and available
  const isProductAvailable = (p: Product) => {
    return p.inStock !== false && (p as any).is_available !== false && (p as any).isAvailable !== false;
  };

  // Helper to find store for product
  const getProductStore = (p: Product) => {
    return stores.find((s) => matchStoreId(s.id, p.storeId) || s.id === p.storeId || (s.name && p.storeName === s.name));
  };

  // Filter products scoped strictly to store if fixedStoreId is provided (Merchant Store Isolation)
  // Strips all fake, test, and duplicate items
  // When storeStatusFilter === 'open_only' (default), strictly excludes products from closed stores
  const scopedProducts = useMemo(() => {
    let list = products.filter((p) => {
      if (p.archived) return false;
      if (p.id?.startsWith('00000000-')) return false;
      const n = (p.name || '').trim().toLowerCase();
      if (n.includes('تجريب') || n.includes('اختبار') || n.includes('test') || n.includes('dummy')) return false;

      // Closed store exclusion only applies in Admin multi-store view when storeStatusFilter is 'open_only'
      if (!fixedStoreId && storeStatusFilter === 'open_only') {
        const store = stores.find((s) => matchStoreId(s.id, p.storeId) || s.id === p.storeId || (s.name && p.storeName === s.name));
        if (store) {
          if (store.status === 'closed' || (store as any).stopped_at || (store as any).is_archived) return false;
        } else if (!p.storeId) {
          const central = stores.find((st) => st.id === 'a0000000-0000-0000-0000-000000000001' || st.name?.includes('سنجوب'));
          if (central?.status === 'closed') return false;
        }
      }

      return true;
    });

    // Deduplicate identical items in same store to avoid mock/duplicate clutter
    const seen = new Set<string>();
    list = list.filter((p) => {
      const key = `${p.storeId || ''}::${(p.name || '').trim().toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (!fixedStoreId) return list;
    return list.filter((p) => matchStoreId(p.storeId, fixedStoreId) || p.storeId === fixedStoreId);
  }, [products, stores, fixedStoreId, storeStatusFilter]);

  // Current store object (if fixedStoreId)
  const currentStore = useMemo(() => {
    if (!fixedStoreId) return undefined;
    return stores.find((s) => matchStoreId(s.id, fixedStoreId) || s.id === fixedStoreId);
  }, [stores, fixedStoreId]);

  // View Mode: Cards vs Table
  const [viewMode, setViewMode] = useState<'cards' | 'table'>(() => {
    try {
      return (localStorage.getItem('admin_offers_view_mode') as 'cards' | 'table') || 'cards';
    } catch {
      return 'cards';
    }
  });

  const handleSetViewMode = (mode: 'cards' | 'table') => {
    setViewMode(mode);
    try {
      localStorage.setItem('admin_offers_view_mode', mode);
    } catch { }
  };

  // Offer Scope Filter: All Discounted Catalog vs Featured Promotional Deals
  const [offerScope, setOfferScope] = useState<'all' | 'promotional'>('all');

  // All offers: items with valid originalPrice > price OR with offer status (pending approval, approved, rejected)
  const allOffers = useMemo(() => {
    return scopedProducts.filter((p) => {
      const hasClassicOffer = typeof p.originalPrice === 'number' && p.originalPrice > p.price;
      const hasOfferStatus = Boolean(p.offerStatus) || Boolean(p.offerProposedPrice) || Boolean(p.offerTitle);
      if (!hasClassicOffer && !hasOfferStatus) return false;

      if (offerScope === 'promotional') {
        const orig = p.originalPrice || p.price;
        const sale = p.offerProposedPrice || p.price;
        const disc = orig > 0 ? Math.round((1 - sale / orig) * 100) : 0;
        const hasPromoBadge = Boolean(p.badge && (p.badge.includes('عرض') || p.badge.includes('توفير') || p.badge.includes('خصم')));
        return disc >= 12 || hasPromoBadge || Boolean(p.offerTitle) || Boolean(p.isOccasion) || Boolean(p.offerStatus);
      }

      return true;
    });
  }, [scopedProducts, offerScope]);

  // ── Filters & Search State ──
  const [searchQuery, setSearchQuery] = useState('');
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_stock' | 'occasion' | 'hot' | 'out_of_stock'>('all');
  const [discountTier, setDiscountTier] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [storeFilter, setStoreFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<'discount_desc' | 'price_asc' | 'price_desc' | 'savings_desc' | 'store' | 'name' | 'priority'>('discount_desc');
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);
  const [placementFilter, setPlacementFilter] = useState<'all' | 'global_top20' | 'store_top'>('all');
  const [expandedDuplicateKey, setExpandedDuplicateKey] = useState<string | null>(null);
  const [placementBusyId, setPlacementBusyId] = useState<string | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  // Filtered stores list for the store dropdown
  const filteredStoresList = useMemo(() => {
    if (storeStatusFilter === 'open_only') {
      return stores.filter((s) => s.status === 'open' && !s.name?.includes('اختبار') && !s.name?.includes('تجريب'));
    }
    return stores.filter((s) => !s.name?.includes('اختبار') && !s.name?.includes('تجريب'));
  }, [stores, storeStatusFilter]);

  // ── Modal State for Launching / Editing Offer ──
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  // Form Fields
  const [formOriginalPrice, setFormOriginalPrice] = useState<number>(0);
  const [formSalePrice, setFormSalePrice] = useState<number>(0);
  const [formDiscountPercent, setFormDiscountPercent] = useState<number>(20);
  const [formOfferTitle, setFormOfferTitle] = useState('');
  const [formIsOccasion, setFormIsOccasion] = useState(false);
  const [formOccasionName, setFormOccasionName] = useState('');
  const [formBadge, setFormBadge] = useState('🔥 عرض خاص');
  const [formMaxPerOrder, setFormMaxPerOrder] = useState<number>(3);
  const [formStartDate, setFormStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [formEndDate, setFormEndDate] = useState('');
  const [formPlacement, setFormPlacement] = useState<OfferPlacement>('default');
  const [formPriority, setFormPriority] = useState<number>(1);

  // Execution states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const updateProductOfferSafe = async (productId: string, fields: Record<string, any>, storeIdHint?: string) => {
    const remaining: Record<string, any> = { ...fields };
    let rlsOrEmpty = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const { data, error } = await supabase
        .from('products')
        .update(remaining)
        .eq('id', productId)
        .select('id');
      if (!error) {
        if (Array.isArray(data) && data.length > 0) return;
        rlsOrEmpty = true;
        break;
      }
      const missingCol = String(error.message || '').match(/Could not find the '([^']+)' column/)?.[1];
      if (missingCol && Object.prototype.hasOwnProperty.call(remaining, missingCol)) {
        delete remaining[missingCol];
        continue;
      }
      rlsOrEmpty = true;
      break;
    }
    if (rlsOrEmpty) {
      await authenticatedApi('/api/operations', {
        action: 'set-product-offer',
        id: productId,
        ...(storeIdHint || fixedStoreId ? { storeId: storeIdHint || fixedStoreId } : {}),
        fields: remaining,
      });
    }
  };

  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedbackMsg({ text, type });
    setTimeout(() => setFeedbackMsg(null), 5000);
  };

  // ── Metrics Calculation ──
  const metrics = useMemo(() => {
    const totalOffers = allOffers.length;
    const pendingOffers = allOffers.filter((o) => o.offerStatus === 'pending_approval').length;
    const approvedOffers = allOffers.filter(
      (o) => o.offerStatus === 'approved' || (!o.offerStatus && typeof o.originalPrice === 'number' && o.originalPrice > o.price)
    ).length;
    const rejectedOffers = allOffers.filter((o) => o.offerStatus === 'rejected').length;
    const inStockOffers = allOffers.filter((o) => o.inStock !== false).length;
    const occasionOffers = allOffers.filter((o) => Boolean(o.isOccasion)).length;
    const hotDeals = allOffers.filter((o) => {
      const orig = o.originalPrice || o.price;
      const sale = o.offerProposedPrice || o.price;
      const disc = orig > 0 ? Math.round((1 - sale / orig) * 100) : 0;
      return disc >= 30;
    }).length;

    const validSavingsItems = allOffers.filter((o) => o.offerStatus !== 'rejected');
    const avgDiscount = validSavingsItems.length > 0
      ? Math.round(
        validSavingsItems.reduce((acc, o) => {
          const orig = o.originalPrice || o.price;
          const sale = o.offerProposedPrice || o.price;
          return acc + (orig > 0 ? (1 - sale / orig) : 0);
        }, 0) / validSavingsItems.length * 100
      )
      : 0;

    const totalSavings = validSavingsItems.reduce((acc, o) => {
      const orig = o.originalPrice || o.price;
      const sale = o.offerProposedPrice || o.price;
      return acc + Math.max(0, orig - sale);
    }, 0);

    return { totalOffers, pendingOffers, approvedOffers, rejectedOffers, inStockOffers, occasionOffers, hotDeals, avgDiscount, totalSavings };
  }, [allOffers]);

  // Unique categories in scoped products
  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    allOffers.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [allOffers]);

  const normalizeOfferKey = (p: Product) => {
    const bc = (p.barcode || '').trim().toLowerCase();
    if (bc) return `bc:${bc}`;
    return `nm:${(p.name || '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
  };

  const duplicateGroups = useMemo(() => {
    const byKey = new Map<string, Product[]>();
    for (const p of allOffers) {
      const k = normalizeOfferKey(p);
      const list = byKey.get(k) || [];
      list.push(p);
      byKey.set(k, list);
    }
    const competing = new Map<string, Product[]>();
    for (const [k, list] of byKey.entries()) {
      const distinctStores = new Set(list.map((item) => item.storeId || item.storeName || item.id));
      if (distinctStores.size >= 2) {
        competing.set(
          k,
          [...list].sort((a, b) => {
            const pA = a.offerProposedPrice && a.offerProposedPrice > 0 ? a.offerProposedPrice : a.price;
            const pB = b.offerProposedPrice && b.offerProposedPrice > 0 ? b.offerProposedPrice : b.price;
            return pA - pB;
          })
        );
      }
    }
    return competing;
  }, [allOffers]);

  const duplicateItemsCount = useMemo(() => {
    let total = 0;
    for (const list of duplicateGroups.values()) total += list.length;
    return total;
  }, [duplicateGroups]);

  const globalTop20Count = useMemo(
    () =>
      allOffers.filter(
        (p) => (p as any).offerPlacement === 'global_top20' || (p as any).offerPlacement === 'both_top'
      ).length,
    [allOffers]
  );

  const storeTopCount = useMemo(
    () =>
      allOffers.filter(
        (p) => (p as any).offerPlacement === 'store_top' || (p as any).offerPlacement === 'both_top'
      ).length,
    [allOffers]
  );

  const formatOfferDuration = (startDate?: string, endDate?: string) => {
    if (!startDate && !endDate) {
      return { label: 'مستمر', subLabel: 'بدون تاريخ انتهاء', tone: 'continuous' as const };
    }
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    let daysLeft: number | null = null;
    if (endDate) {
      const endMs = new Date(`${endDate}T23:59:59`).getTime();
      if (Number.isFinite(endMs)) {
        daysLeft = Math.ceil((endMs - todayStart.getTime()) / 86400000) - 1;
      }
    }
    const rangeText = `${startDate ? `من ${startDate}` : ''}${startDate && endDate ? ' · ' : ''}${endDate ? `حتى ${endDate}` : 'مستمر'}`;
    if (daysLeft !== null && daysLeft < 0) {
      return { label: 'منتهي', subLabel: rangeText, tone: 'expired' as const };
    }
    if (daysLeft !== null && daysLeft <= 2) {
      return {
        label: daysLeft === 0 ? 'ينتهي اليوم' : `متبقي ${daysLeft} يوم`,
        subLabel: rangeText,
        tone: 'ending_soon' as const,
      };
    }
    return {
      label: daysLeft !== null ? `متبقي ${daysLeft} يوم` : 'ساري',
      subLabel: rangeText,
      tone: 'active' as const,
    };
  };

  const handleTogglePlacement = async (
    product: Product,
    target: 'global_top20' | 'store_top',
    overridePriority?: number
  ) => {
    const currentPlacement: OfferPlacement = ((product as any).offerPlacement as OfferPlacement) || 'default';
    const hasGlobal = currentPlacement === 'global_top20' || currentPlacement === 'both_top';
    const hasStore = currentPlacement === 'store_top' || currentPlacement === 'both_top';

    let nextGlobal = hasGlobal;
    let nextStore = hasStore;
    if (overridePriority === undefined) {
      if (target === 'global_top20') nextGlobal = !hasGlobal;
      if (target === 'store_top') nextStore = !hasStore;
    } else {
      if (target === 'global_top20') nextGlobal = true;
      if (target === 'store_top') nextStore = true;
    }

    if (nextGlobal && !hasGlobal && globalTop20Count >= 20) {
      showFeedback('وصلت قائمة «أول 20 عرضاً عاماً» للحد الأقصى (20/20). أزل عرضاً أولاً للاستبدال.', 'error');
      return;
    }

    const nextPlacement: OfferPlacement =
      nextGlobal && nextStore
        ? 'both_top'
        : nextGlobal
        ? 'global_top20'
        : nextStore
        ? 'store_top'
        : 'default';

    const nextPriority =
      nextPlacement === 'default'
        ? undefined
        : overridePriority ??
          (product as any).offerPriority ??
          (nextGlobal ? Math.min(20, globalTop20Count + 1) : Math.max(1, storeTopCount + 1));

    try {
      setPlacementBusyId(product.id);
      await updateProductOfferSafe(product.id, {
        offer_title: encodeOfferTitle(product.offerTitle || product.name, {
          status: product.offerStatus,
          proposed: product.offerProposedPrice,
          reason: product.offerRejectionReason,
          start: product.offerStartDate,
          end: product.offerEndDate,
          max: product.maxPerOrder,
          occasion: product.isOccasion,
          occasionName: product.occasionName,
          placement: nextPlacement,
          priority: nextPriority,
          submittedAt: (product as any).offerSubmittedAt,
          approvedAt: (product as any).offerApprovedAt,
          rejectedAt: (product as any).offerRejectedAt,
        }),
        updated_at: new Date().toISOString(),
      });
      onProductUpdate?.({
        ...product,
        ...( { offerPlacement: nextPlacement, offerPriority: nextPriority } as any ),
      });
      showFeedback(
        nextPlacement === 'default'
          ? `تمت إزالة "${product.name}" من قوائم التثبيت.`
          : `تم تحديث أولوية ظهور "${product.name}" (${nextGlobal ? 'أول 20 عامة' : ''}${nextGlobal && nextStore ? ' + ' : ''}${nextStore ? 'عروض التاجر' : ''}).`
      );
    } catch (err: any) {
      showFeedback(err?.message || 'تعذر تحديث أولوية العرض.', 'error');
    } finally {
      setPlacementBusyId(null);
    }
  };

  const productPullStats = useMemo(() => {
    const stats = new Map<string, { units: number; ordersCount: number; revenue: number; firstAt?: number; lastAt?: number }>();
    for (const order of orders) {
      if (order.orderStatus === 'cancelled') continue;
      const orderTs = order.createdAt ? new Date(order.createdAt).getTime() : NaN;
      const seenInOrder = new Set<string>();
      for (const item of (order.items || [])) {
        const pid = item.product?.id || (item as any).product_id;
        if (!pid) continue;
        const qty = Math.max(1, Number(item.quantity) || 1);
        const unitPrice = Number(item.product?.price ?? (item as any).price ?? 0);
        const cur = stats.get(pid) || { units: 0, ordersCount: 0, revenue: 0 };
        cur.units += qty;
        if (!seenInOrder.has(pid)) {
          cur.ordersCount += 1;
          seenInOrder.add(pid);
        }
        cur.revenue += qty * unitPrice;
        if (Number.isFinite(orderTs)) {
          cur.firstAt = cur.firstAt ? Math.min(cur.firstAt, orderTs) : orderTs;
          cur.lastAt = cur.lastAt ? Math.max(cur.lastAt, orderTs) : orderTs;
        }
        stats.set(pid, cur);
      }
    }
    return stats;
  }, [orders]);

  const formatDateTimeAr = (iso?: string) => {
    if (!iso) return null;
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return d.toLocaleString('ar-EG', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  // Filtered & Sorted Offers List
  const filteredOffers = useMemo(() => {
    return allOffers.filter((product) => {
      // 0. Approval Workflow Filter
      if (approvalFilter === 'pending' && product.offerStatus !== 'pending_approval') return false;
      if (approvalFilter === 'approved' && product.offerStatus !== 'approved' && (product.offerStatus === 'pending_approval' || product.offerStatus === 'rejected')) return false;
      if (approvalFilter === 'rejected' && product.offerStatus !== 'rejected') return false;

      if (showDuplicatesOnly && !duplicateGroups.has(normalizeOfferKey(product))) return false;
      const placement = ((product as any).offerPlacement as OfferPlacement) || 'default';
      if (placementFilter === 'global_top20' && placement !== 'global_top20' && placement !== 'both_top') return false;
      if (placementFilter === 'store_top' && placement !== 'store_top' && placement !== 'both_top') return false;

      // 1. Text Search
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchName = product.name.toLowerCase().includes(q);
        const matchTitle = (product.offerTitle || '').toLowerCase().includes(q);
        const matchOccasion = (product.occasionName || '').toLowerCase().includes(q);
        const matchCat = (product.category || '').toLowerCase().includes(q);
        const matchStore = (product.storeName || '').toLowerCase().includes(q);
        if (!matchName && !matchTitle && !matchOccasion && !matchCat && !matchStore) {
          return false;
        }
      }

      // 2. Status Filter
      if (statusFilter === 'in_stock' && product.inStock === false) return false;
      if (statusFilter === 'out_of_stock' && product.inStock !== false) return false;
      if (statusFilter === 'occasion' && !product.isOccasion) return false;
      if (statusFilter === 'hot') {
        const orig = product.originalPrice || product.price;
        const sale = product.offerProposedPrice || product.price;
        const disc = orig > 0 ? Math.round((1 - sale / orig) * 100) : 0;
        if (disc < 30) return false;
      }

      // 3. Discount Tier
      if (discountTier !== 'all') {
        const orig = product.originalPrice || product.price;
        const sale = product.offerProposedPrice || product.price;
        const disc = orig > 0 ? Math.round((1 - sale / orig) * 100) : 0;
        if (discountTier === '10-20' && (disc < 10 || disc > 20)) return false;
        if (discountTier === '20-35' && (disc <= 20 || disc > 35)) return false;
        if (discountTier === '35-50' && (disc <= 35 || disc > 50)) return false;
        if (discountTier === '50plus' && disc <= 50) return false;
      }

      // 4. Category Filter
      if (categoryFilter !== 'all' && product.category !== categoryFilter) {
        return false;
      }

      // 5. Store Filter (Admin only)
      if (!fixedStoreId && storeFilter && product.storeId !== storeFilter) {
        return false;
      }

      // 6. Store Status Filter: Open only by default
      if (storeStatusFilter === 'open_only') {
        const store = stores.find((s) => s.id === product.storeId || matchStoreId(s.id, product.storeId) || (s.name && product.storeName === s.name));
        if (store) {
          if (store.status === 'closed' || (store as any).stopped_at || (store as any).is_archived) return false;
        } else if (!product.storeId) {
          const central = stores.find((st) => st.id === 'a0000000-0000-0000-0000-000000000001' || st.name?.includes('سنجوب'));
          if (central?.status === 'closed') return false;
        }
      }

      return true;
    }).sort((a, b) => {
      const availA = isProductAvailable(a) ? 1 : 0;
      const availB = isProductAvailable(b) ? 1 : 0;

      // In-stock / available products always prioritized over paused/out-of-stock items
      if (availA !== availB) {
        return availB - availA;
      }

      const origA = a.originalPrice || a.price;
      const saleA = a.offerProposedPrice && a.offerProposedPrice > 0 ? a.offerProposedPrice : a.price;
      const origB = b.originalPrice || b.price;
      const saleB = b.offerProposedPrice && b.offerProposedPrice > 0 ? b.offerProposedPrice : b.price;

      const discA = origA > 0 ? Math.round((1 - saleA / origA) * 100) : 0;
      const discB = origB > 0 ? Math.round((1 - saleB / origB) * 100) : 0;
      const savingsA = Math.max(0, origA - saleA);
      const savingsB = Math.max(0, origB - saleB);

      if (sortBy === 'discount_desc') {
        if (discB !== discA) return discB - discA;
        if (savingsB !== savingsA) return savingsB - savingsA;
        if (saleA !== saleB) return saleA - saleB;
        return a.name.localeCompare(b.name, 'ar');
      }

      if (sortBy === 'savings_desc') {
        if (savingsB !== savingsA) return savingsB - savingsA;
        if (discB !== discA) return discB - discA;
        if (saleA !== saleB) return saleA - saleB;
        return a.name.localeCompare(b.name, 'ar');
      }

      if (sortBy === 'price_asc') {
        if (saleA !== saleB) return saleA - saleB;
        if (discB !== discA) return discB - discA;
        return a.name.localeCompare(b.name, 'ar');
      }

      if (sortBy === 'price_desc') {
        if (saleB !== saleA) return saleB - saleA;
        if (discB !== discA) return discB - discA;
        return a.name.localeCompare(b.name, 'ar');
      }

      if (sortBy === 'store') {
        const storeA = a.storeName || '';
        const storeB = b.storeName || '';
        const cmp = storeA.localeCompare(storeB, 'ar');
        if (cmp !== 0) return cmp;
        if (discB !== discA) return discB - discA;
        return savingsB - savingsA;
      }

      if (sortBy === 'priority') {
        const rankA = (a as any).offerPlacement && (a as any).offerPlacement !== 'default' ? (Number((a as any).offerPriority) || 99) : 999;
        const rankB = (b as any).offerPlacement && (b as any).offerPlacement !== 'default' ? (Number((b as any).offerPriority) || 99) : 999;
        if (rankA !== rankB) return rankA - rankB;
        if (discB !== discA) return discB - discA;
        return savingsB - savingsA;
      }

      if (sortBy === 'name') return a.name.localeCompare(b.name, 'ar');
      return 0;
    });
  }, [allOffers, approvalFilter, showDuplicatesOnly, placementFilter, duplicateGroups, searchQuery, statusFilter, discountTier, categoryFilter, storeFilter, storeStatusFilter, sortBy, stores, fixedStoreId]);

  // Open modal for editing an existing offer
  const handleEditOffer = (product: Product) => {
    setSelectedProduct(product);
    const orig = product.originalPrice || product.price;
    const sale = product.offerProposedPrice && product.offerProposedPrice > 0 ? product.offerProposedPrice : product.price;
    const disc = orig > sale ? Math.round((1 - sale / orig) * 100) : 20;

    setFormOriginalPrice(orig);
    setFormSalePrice(sale);
    setFormDiscountPercent(disc);
    setFormOfferTitle(product.offerTitle || `${product.name} - عرض ترويجي`);
    setFormIsOccasion(Boolean(product.isOccasion));
    setFormOccasionName(product.occasionName || '');
    setFormBadge(product.badge || '🔥 عرض خاص');
    setFormMaxPerOrder(product.maxPerOrder || 3);
    setFormStartDate(product.offerStartDate || new Date().toISOString().split('T')[0]);
    setFormEndDate(product.offerEndDate || '');
    setFormPlacement(((product as any).offerPlacement as OfferPlacement) || 'default');
    setFormPriority(Number((product as any).offerPriority) || Math.min(20, globalTop20Count + 1));
    setIsModalOpen(true);
  };

  // Admin Approval: Approve & activate merchant's offer on public storefront
  const handleApproveOffer = async (product: Product) => {
    try {
      setIsSubmitting(true);
      const targetSalePrice = product.offerProposedPrice && product.offerProposedPrice > 0
        ? product.offerProposedPrice
        : product.price;
      const targetOrigPrice = product.originalPrice || product.price;

      const approvedAtIso = new Date().toISOString();
      const submittedAtIso = (product as any).offerSubmittedAt || approvedAtIso;
      await updateProductOfferSafe(product.id, {
        price: Number(targetSalePrice),
        original_price: Number(targetOrigPrice),
        offer_title: encodeOfferTitle(product.offerTitle || product.name, {
          status: 'approved',
          start: product.offerStartDate,
          end: product.offerEndDate,
          max: product.maxPerOrder,
          occasion: product.isOccasion,
          occasionName: product.occasionName,
          placement: (product as any).offerPlacement,
          priority: (product as any).offerPriority,
          submittedAt: submittedAtIso,
          approvedAt: approvedAtIso,
        }),
        offer_status: 'approved',
        offer_proposed_price: null,
        offer_rejection_reason: null,
        badge: product.badge || 'عرض خاص',
        is_available: true,
        updated_at: approvedAtIso,
      });

      const payload = {
        storeId: product.storeId,
        name: product.name,
        price: Number(targetSalePrice),
        originalPrice: Number(targetOrigPrice),
        offerStatus: 'approved' as const,
        offerProposedPrice: null,
        offerRejectionReason: null,
        badge: product.badge || 'عرض خاص',
        inStock: true,
      };
      try { await saveRecord('products', product.id, payload); } catch { }
      try {
        await adminApi('data', {
          action: 'save',
          collection: 'products',
          id: product.id,
          data: payload,
        });
      } catch { }

      const updated: Product = {
        ...product,
        price: Number(targetSalePrice),
        originalPrice: Number(targetOrigPrice),
        offerStatus: 'approved',
        offerProposedPrice: undefined,
        offerRejectionReason: undefined,
        inStock: true,
        ...( { offerSubmittedAt: submittedAtIso, offerApprovedAt: approvedAtIso } as any ),
      };
      onProductUpdate?.(updated);
      setDetailProduct((cur) => (cur?.id === updated.id ? updated : cur));

      showFeedback(`تم اعتماد وتفعيل العرض الترويجي بنجاح على "${product.name}".`);
    } catch (err: any) {
      showFeedback(err?.message || 'تعذر اعتماد العرض. يرجى المحاولة مجدداً.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Admin Rejection: Reject merchant's offer with reason
  const handleRejectOffer = async (product: Product) => {
    const reason = window.prompt(
      `أدخل سبب رفض العرض لـ "${product.name}" ليظهر للتاجر في لوحة التحكم الخاصة به:`,
      'نسبة الخصم أو السعر المقترح غير متوافق مع معايير التسعير المعتمدة'
    );
    if (!reason || !reason.trim()) return;

    try {
      setIsSubmitting(true);
      const restorePrice = product.originalPrice || product.price;

      const rejectedAtIso = new Date().toISOString();
      await updateProductOfferSafe(product.id, {
        price: Number(restorePrice),
        original_price: null,
        offer_title: encodeOfferTitle(product.offerTitle || product.name, {
          status: 'rejected',
          reason: reason.trim(),
          submittedAt: (product as any).offerSubmittedAt,
          rejectedAt: rejectedAtIso,
        }),
        offer_status: 'rejected',
        offer_proposed_price: null,
        offer_rejection_reason: reason.trim(),
        updated_at: new Date().toISOString(),
      });

      const payload = {
        storeId: product.storeId,
        name: product.name,
        price: Number(restorePrice),
        originalPrice: null,
        offerStatus: 'rejected' as const,
        offerProposedPrice: null,
        offerRejectionReason: reason.trim(),
      };
      try { await saveRecord('products', product.id, payload); } catch { }
      try {
        await adminApi('data', {
          action: 'save',
          collection: 'products',
          id: product.id,
          data: payload,
        });
      } catch { }

      const updated: Product = {
        ...product,
        price: Number(restorePrice),
        originalPrice: undefined,
        offerStatus: 'rejected',
        offerProposedPrice: undefined,
        offerRejectionReason: reason.trim(),
      };
      onProductUpdate?.(updated);

      showFeedback(`تم رفض العرض لـ "${product.name}" وتوضيح السبب للتاجر.`);
    } catch (err: any) {
      showFeedback(err?.message || 'تعذر تسجيل الرفض. يرجى المحاولة مجدداً.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Open modal for a new offer on a picked product
  const handlePickProduct = (product: Product) => {
    if (!fixedStoreId) {
      const productStore = stores.find(s => matchStoreId(s.id, product.storeId) || s.id === product.storeId);
      if (productStore && productStore.status === 'closed') {
        showFeedback(`المتجر (${productStore.name}) مغلق حالياً. يمكنك فتحه أولاً لتفعيل عروضه للعملاء.`, 'error');
        return;
      }
    }

    setSelectedProduct(product);
    setIsPickerOpen(false);
    const orig = product.originalPrice && product.originalPrice > product.price
      ? product.originalPrice
      : product.price;
    const initialDisc = 20;
    const calculatedSale = Math.max(1, Math.round(orig * (1 - initialDisc / 100)));

    setFormOriginalPrice(orig);
    setFormSalePrice(calculatedSale);
    setFormDiscountPercent(initialDisc);
    setFormOfferTitle(product.offerTitle || `${product.name} - عرض ترويجي`);
    setFormIsOccasion(Boolean(product.isOccasion));
    setFormOccasionName(product.occasionName || '');
    setFormBadge(product.badge || '🔥 عرض خاص');
    setFormMaxPerOrder(product.maxPerOrder || 3);
    setFormStartDate(product.offerStartDate || new Date().toISOString().split('T')[0]);
    setFormEndDate(product.offerEndDate || '');
    setFormPlacement(((product as any).offerPlacement as OfferPlacement) || 'default');
    setFormPriority(Number((product as any).offerPriority) || Math.min(20, globalTop20Count + 1));
    setIsModalOpen(true);
  };

  // Live calculator helpers
  const handleOriginalPriceChange = (newOrig: number) => {
    setFormOriginalPrice(newOrig);
    if (newOrig > 0 && formDiscountPercent > 0) {
      const newSale = Math.max(1, Math.round(newOrig * (1 - formDiscountPercent / 100)));
      setFormSalePrice(newSale);
    }
  };

  const handleDiscountPercentChange = (newPercent: number) => {
    setFormDiscountPercent(newPercent);
    if (formOriginalPrice > 0) {
      const newSale = Math.max(1, Math.round(formOriginalPrice * (1 - newPercent / 100)));
      setFormSalePrice(newSale);
    }
  };

  const handleSalePriceChange = (newSale: number) => {
    setFormSalePrice(newSale);
    if (formOriginalPrice > 0 && formOriginalPrice > newSale) {
      const calculatedPercent = Math.round((1 - newSale / formOriginalPrice) * 100);
      setFormDiscountPercent(calculatedPercent);
    }
  };

  // Toggle Offer In-Stock status
  const handleToggleAvailability = async (product: Product) => {
    try {
      const newStatus = !product.inStock;
      const { error: sbErr } = await supabase
        .from('products')
        .update({
          is_available: newStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', product.id);
      if (sbErr) throw sbErr;

      try {
        await saveRecord('products', product.id, {
          storeId: product.storeId,
          name: product.name,
          price: product.price,
          inStock: newStatus,
        });
      } catch { }

      onProductUpdate?.({ ...product, inStock: newStatus });
      showFeedback(`تم تحديث حالة الصنف إلى ${newStatus ? 'متوفر بالمخزن' : 'غير متوفر مؤقتاً'}.`);
    } catch (err: any) {
      showFeedback(err?.message || 'تعذر تحديث حالة التوفر.', 'error');
    }
  };

  // Cancel / Delete Offer or withdraw pending approval
  const handleCancelOffer = async (product: Product) => {
    const isPending = product.offerStatus === 'pending_approval';
    const orig = product.originalPrice || product.price;
    const confirmPrompt = isPending
      ? `هل أنت متأكد من سحب وإلغاء طلب العرض الترويجي المعلق لـ "${product.name}"؟`
      : `هل أنت متأكد من إلغاء العرض عن "${product.name}" واستعادة السعر الأصلي الطبيعي (${formatEGP(orig)})؟`;

    if (!window.confirm(confirmPrompt)) {
      return;
    }

    try {
      setIsSubmitting(true);
      await updateProductOfferSafe(product.id, {
        price: Number(orig),
        original_price: null,
        badge: null,
        offer_title: null,
        offer_status: null,
        offer_proposed_price: null,
        offer_rejection_reason: null,
        updated_at: new Date().toISOString(),
      });

      const payload = {
        storeId: product.storeId,
        name: product.name,
        price: Number(orig),
        originalPrice: null,
        offerTitle: null,
        isOccasion: false,
        occasionName: null,
        badge: null,
        offerStatus: null,
        offerProposedPrice: null,
        offerRejectionReason: null,
        inStock: product.inStock !== false,
      };
      try { await saveRecord('products', product.id, payload); } catch { }
      try {
        await adminApi('data', {
          action: 'save',
          collection: 'products',
          id: product.id,
          data: payload,
        });
      } catch { }

      onProductUpdate?.({
        ...product,
        price: Number(orig),
        originalPrice: undefined,
        offerTitle: undefined,
        isOccasion: false,
        occasionName: undefined,
        badge: undefined,
        offerStatus: undefined,
        offerProposedPrice: undefined,
        offerRejectionReason: undefined,
      });

      showFeedback(
        isPending
          ? `تم سحب طلب العرض بنجاح للصنف "${product.name}".`
          : `تم إلغاء العرض واستعادة السعر الأساسي لـ "${product.name}".`
      );
    } catch (err: any) {
      showFeedback(err?.message || 'تعذر إلغاء العرض. يرجى المحاولة مجدداً.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Save new / updated offer (Supports Central Admin Approval Workflow)
  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;

    if (!fixedStoreId) {
      const productStore = stores.find(s => matchStoreId(s.id, selectedProduct.storeId) || s.id === selectedProduct.storeId);
      if (productStore && productStore.status === 'closed') {
        showFeedback(`المتجر (${productStore.name}) مغلق حالياً. يرجى فتحه أولاً لتفعيل عروضه.`, 'error');
        return;
      }
    }

    if (formSalePrice <= 0 || formOriginalPrice <= formSalePrice) {
      showFeedback('السعر قبل الخصم يجب أن يكون أكبر من سعر البيع المخفض.', 'error');
      return;
    }

    const isMerchantMode = Boolean(fixedStoreId);
    const targetStatus = isMerchantMode ? 'pending_approval' : 'approved';
    const activePrice = isMerchantMode ? Number(formOriginalPrice) : Number(formSalePrice);

    try {
      setIsSubmitting(true);
      const payload = {
        storeId: selectedProduct.storeId,
        name: selectedProduct.name,
        description: selectedProduct.description || '',
        category: selectedProduct.category || 'عام',
        price: activePrice,
        originalPrice: Number(formOriginalPrice),
        offerTitle: formOfferTitle.trim() || `${selectedProduct.name} - عرض خاص`,
        isOccasion: Boolean(formIsOccasion),
        occasionName: formIsOccasion && formOccasionName.trim() ? formOccasionName.trim() : undefined,
        badge: formBadge.trim() || (formIsOccasion ? formOccasionName.trim() : 'عرض خاص'),
        offerStartDate: formStartDate || undefined,
        offerEndDate: formEndDate || undefined,
        maxPerOrder: Number(formMaxPerOrder) > 0 ? Number(formMaxPerOrder) : undefined,
        offerStatus: targetStatus as any,
        offerProposedPrice: isMerchantMode ? Number(formSalePrice) : undefined,
        offerRejectionReason: undefined,
        inStock: true,
      };

      const nowIso = new Date().toISOString();
      const submittedAtIso = (selectedProduct as any).offerSubmittedAt || nowIso;
      const approvedAtIso = !isMerchantMode ? nowIso : (selectedProduct as any).offerApprovedAt;

      await updateProductOfferSafe(selectedProduct.id, {
        price: activePrice,
        original_price: Number(formOriginalPrice),
        is_available: true,
        badge: payload.badge,
        offer_title: encodeOfferTitle(payload.offerTitle, {
          status: targetStatus as 'pending_approval' | 'approved',
          proposed: isMerchantMode ? Number(formSalePrice) : undefined,
          start: payload.offerStartDate,
          end: payload.offerEndDate,
          max: payload.maxPerOrder,
          occasion: payload.isOccasion,
          occasionName: payload.occasionName,
          placement: formPlacement,
          priority: formPlacement !== 'default' ? formPriority : undefined,
          submittedAt: submittedAtIso,
          approvedAt: isMerchantMode ? undefined : approvedAtIso,
        }),
        offer_status: targetStatus,
        offer_proposed_price: isMerchantMode ? Number(formSalePrice) : null,
        offer_rejection_reason: null,
        offer_start_date: payload.offerStartDate || null,
        offer_end_date: payload.offerEndDate || null,
        updated_at: nowIso,
      });

      try { await saveRecord('products', selectedProduct.id, payload); } catch { }
      try {
        await adminApi('data', {
          action: 'save',
          collection: 'products',
          id: selectedProduct.id,
          data: payload,
        });
      } catch { }

      onProductUpdate?.({
        ...selectedProduct,
        ...payload,
        ...( {
          offerPlacement: formPlacement,
          offerPriority: formPlacement !== 'default' ? formPriority : undefined,
          offerSubmittedAt: submittedAtIso,
          offerApprovedAt: isMerchantMode ? undefined : approvedAtIso,
        } as any ),
      });
      setIsModalOpen(false);

      if (isMerchantMode) {
        showFeedback(`تم إرسال طلب العرض للإدارة المركزية بنجاح، وسيتم تفعيله فور الاعتماد.`);
      } else {
        showFeedback(`تم تفعيل واعتماد العرض الترويجي بنجاح على "${selectedProduct.name}".`);
      }
    } catch (err: any) {
      showFeedback(err?.message || 'تعذر حفظ بيانات العرض. يرجى التأكد من الاتصال والمحاولة مجدداً.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-3.5" dir="rtl">
      {/* ── Feedback Toast Alert (above modals) ── */}
      {feedbackMsg && (
        <div
          role="alert"
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-2rem)] max-w-xl p-3.5 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold shadow-2xl border border-white/20 transition-all animate-in fade-in ${feedbackMsg.type === 'success'
            ? 'bg-emerald-600 text-white'
            : 'bg-rose-600 text-white'
            }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{feedbackMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════
          1. COMPACT HEADER & APPROVAL STATUS CHIPS
          ════════════════════════════════════════════════════════════ */}
      <div className="bg-white rounded-2xl p-3.5 border border-slate-200 flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              عروض وتخفيضات {currentStore ? currentStore.name : 'المنتجات'}
            </h2>
            {metrics.avgDiscount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-800 border border-orange-200/80 text-[11px] font-bold">
                متوسط الخصم {metrics.avgDiscount}%
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={currentStore ? `/stores/${getStoreSlug(currentStore)}` : '/offers'}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="معاينة ظهور العروض في واجهة المتجر للعملاء"
            >
              <ExternalLink size={13} />
              <span>معاينة</span>
            </a>

            <button
              type="button"
              onClick={() => {
                setPickerSearch('');
                setIsPickerOpen(true);
              }}
              className="h-9 px-3.5 rounded-xl bg-[#FF5900] hover:bg-[#e55000] text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus size={14} />
              <span>إضافة عرض</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100 text-xs">
          <button
            type="button"
            onClick={() => { setApprovalFilter('all'); setStatusFilter('all'); }}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${approvalFilter === 'all' && statusFilter === 'all'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
          >
            <span>الكل</span>
            <span className="font-mono text-[11px] opacity-80">{metrics.totalOffers}</span>
          </button>

          <button
            type="button"
            onClick={() => { setApprovalFilter('pending'); setStatusFilter('all'); }}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${approvalFilter === 'pending'
              ? 'bg-amber-600 text-white'
              : 'bg-amber-50/80 text-amber-900 hover:bg-amber-100 border border-amber-200/80'
              }`}
          >
            <Clock3 size={12} />
            <span>بانتظار الاعتماد</span>
            <span className="font-mono text-[11px] opacity-85">{metrics.pendingOffers}</span>
          </button>

          <button
            type="button"
            onClick={() => { setApprovalFilter('approved'); setStatusFilter('all'); }}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${approvalFilter === 'approved'
              ? 'bg-emerald-700 text-white'
              : 'bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100 border border-emerald-200/80'
              }`}
          >
            <CheckCircle size={12} />
            <span>معتمدة ونشطة</span>
            <span className="font-mono text-[11px] opacity-85">{metrics.approvedOffers}</span>
          </button>

          <button
            type="button"
            onClick={() => { setApprovalFilter('rejected'); setStatusFilter('all'); }}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${approvalFilter === 'rejected'
              ? 'bg-rose-700 text-white'
              : 'bg-rose-50/80 text-rose-800 hover:bg-rose-100 border border-rose-200/80'
              }`}
          >
            <XCircle size={12} />
            <span>مرفوضة</span>
            <span className="font-mono text-[11px] opacity-85">{metrics.rejectedOffers}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDuplicatesOnly((v) => !v)}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${showDuplicatesOnly
              ? 'bg-indigo-700 text-white'
              : 'bg-indigo-50/80 text-indigo-800 hover:bg-indigo-100 border border-indigo-200/80'
              }`}
            title="عرض المنتجات المتكررة لدى أكثر من تاجر لمقارنة الأسعار"
          >
            <CopyCheck size={12} />
            <span>عروض مكررة</span>
            <span className="font-mono text-[11px] opacity-85">{duplicateItemsCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setPlacementFilter(placementFilter === 'global_top20' ? 'all' : 'global_top20')}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${placementFilter === 'global_top20'
              ? 'bg-[#FF5900] text-white'
              : 'bg-orange-50/80 text-orange-900 hover:bg-orange-100 border border-orange-200/80'
              }`}
            title="عرض العروض المثبتة في أول 20 بصفحة العروض العامة"
          >
            <Pin size={12} />
            <span>أول 20 عامة</span>
            <span className="font-mono text-[11px] opacity-85">{globalTop20Count}/20</span>
          </button>

          <button
            type="button"
            onClick={() => setPlacementFilter(placementFilter === 'store_top' ? 'all' : 'store_top')}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${placementFilter === 'store_top'
              ? 'bg-slate-800 text-white'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            title="عرض العروض المثبتة في مقدمة صفحة التاجر"
          >
            <ShoppingBag size={12} />
            <span>عروض التاجر</span>
            <span className="font-mono text-[11px] opacity-85">{storeTopCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setOfferScope(offerScope === 'all' ? 'promotional' : 'all')}
            className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1 mr-auto ${offerScope === 'promotional'
              ? 'bg-orange-600 text-white'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
          >
            <Sparkles size={12} />
            <span>صفقات كبرى</span>
          </button>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════
          2. UNIFIED SEARCH, FILTER & VIEW BAR
          ════════════════════════════════════════════════════════════ */}
      <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-col lg:flex-row gap-2.5 lg:items-center justify-between">
        <div className="relative w-full lg:w-72 shrink-0">
          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            aria-label="ابحث في العروض"
            placeholder="ابحث بالاسم أو اسم العرض…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-8 pr-9 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#FF5900]/20 focus:border-[#FF5900] font-bold text-slate-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="تصفية حسب حالة التوفر"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="all">كل الحالات</option>
            <option value="in_stock">متاح للطلب</option>
            <option value="occasion">مناسبات ومواسم</option>
            <option value="hot">خصم 30%+</option>
            <option value="out_of_stock">موقوف مؤقتاً</option>
          </select>

          <select
            aria-label="تصفية حسب نسبة الخصم"
            value={discountTier}
            onChange={(e) => setDiscountTier(e.target.value)}
            className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="all">كل نسب الخصم</option>
            <option value="10-20">10% - 20%</option>
            <option value="20-35">20% - 35%</option>
            <option value="35-50">35% - 50%</option>
            <option value="50plus">50%+</option>
          </select>

          {availableCategories.length > 0 && (
            <select
              aria-label="تصفية حسب التصنيف"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">كل التصنيفات ({availableCategories.length})</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          )}

          {!fixedStoreId && (
            <select
              aria-label="تصفية حسب المتجر"
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="">كل المتاجر ({filteredStoresList.length})</option>
              {filteredStoresList.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}

          <select
            aria-label="ترتيب العروض"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="priority">الأولوية والمثبتة أولاً</option>
            <option value="discount_desc">الأعلى خصماً %</option>
            <option value="savings_desc">الأكبر توفيراً</option>
            <option value="price_asc">الأقل سعراً</option>
            <option value="price_desc">الأعلى سعراً</option>
            <option value="name">الاسم أبجدياً</option>
          </select>

          {(searchQuery || statusFilter !== 'all' || discountTier !== 'all' || categoryFilter !== 'all' || storeFilter || offerScope !== 'all' || showDuplicatesOnly || placementFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setDiscountTier('all');
                setCategoryFilter('all');
                setStoreFilter('');
                setOfferScope('all');
                setShowDuplicatesOnly(false);
                setPlacementFilter('all');
                setStoreStatusFilter(fixedStoreId ? 'all' : 'open_only');
              }}
              className="h-9 px-2.5 text-xs text-rose-600 hover:bg-rose-50 rounded-xl font-bold cursor-pointer"
            >
              مسح
            </button>
          )}

          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200 h-9 items-center mr-auto lg:mr-0">
            <button
              type="button"
              onClick={() => handleSetViewMode('cards')}
              className={`h-8 px-2.5 rounded-lg transition-colors flex items-center gap-1 cursor-pointer font-bold ${viewMode === 'cards' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              title="عرض البطاقات"
            >
              <LayoutGrid size={14} className={viewMode === 'cards' ? 'text-orange-500' : ''} />
              <span className="hidden sm:inline text-[11px]">بطاقات</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('table')}
              className={`h-8 px-2.5 rounded-lg transition-colors flex items-center gap-1 cursor-pointer font-bold ${viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              title="عرض الجدول"
            >
              <Table2 size={14} className={viewMode === 'table' ? 'text-orange-500' : ''} />
              <span className="hidden sm:inline text-[11px]">جدول</span>
            </button>
          </div>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════
          4. OFFERS VIEW (CARDS OR INTERACTIVE TABLE)
          ════════════════════════════════════════════════════════════ */}
      {filteredOffers.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-slate-200/90 shadow-2xs space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto text-2xl shadow-inner">
            <Tag size={28} />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-black text-slate-900">
              {allOffers.length === 0 ? 'لا توجد عروض ترويجية نشطة حالياً' : 'لا توجد عروض تطابق نتائج البحث والتصفية'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {allOffers.length === 0
                ? 'ابدأ بتنشيط المبيعات الآن عبر إضافة خصم على أصنافك المميزة وتحديد نسبة التوفير ليراها عملاء الحي فوراً.'
                : 'جرب تغيير خيارات التصفية أو البحث لإظهار بقية العروض المسجلة.'}
            </p>
          </div>
          {allOffers.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                setPickerSearch('');
                setIsPickerOpen(true);
              }}
              className="px-5 py-2.5 bg-orange-600 hover:bg-orange-700 text-white rounded-2xl text-xs font-bold inline-flex items-center gap-2 shadow-xs transition active:scale-95 cursor-pointer"
            >
              <Plus size={15} />
              <span>إضافة وتفعيل أول عرض</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setDiscountTier('all');
                setCategoryFilter('all');
                setStoreFilter('');
              }}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
            >
              إعادة تعيين الفلاتر
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-2xs overflow-hidden animate-in fade-in duration-200">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold select-none">
                <tr>
                  <th
                    onClick={() => setSortBy('name')}
                    className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors"
                    title="ترتيب أبجدي حسب اسم الصنف"
                  >
                    <span className="flex items-center gap-1">
                      <span>الصنف</span>
                      {sortBy === 'name' && <span className="text-orange-600 text-[10px]">▼</span>}
                    </span>
                  </th>
                  {!fixedStoreId && (
                    <th
                      onClick={() => setSortBy('store')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors"
                      title="ترتيب وتجميع حسب المتجر"
                    >
                      <span className="flex items-center gap-1">
                        <span>المتجر</span>
                        {sortBy === 'store' && <span className="text-orange-600 text-[10px]">▼</span>}
                      </span>
                    </th>
                  )}
                  <th className="p-3.5">القسم</th>
                  <th
                    onClick={() => setSortBy(sortBy === 'price_asc' ? 'price_desc' : 'price_asc')}
                    className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors"
                    title="ترتيب حسب السعر المخفض"
                  >
                    <span className="flex items-center gap-1">
                      <span>السعر المخفض</span>
                      {sortBy === 'price_asc' ? (
                        <span className="text-orange-600 text-[10px]">▲</span>
                      ) : sortBy === 'price_desc' ? (
                        <span className="text-orange-600 text-[10px]">▼</span>
                      ) : null}
                    </span>
                  </th>
                  <th
                    onClick={() => setSortBy(sortBy === 'price_desc' ? 'price_asc' : 'price_desc')}
                    className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors"
                    title="ترتيب حسب السعر الأصلي"
                  >
                    <span>السعر الأصلي</span>
                  </th>
                  <th
                    onClick={() => setSortBy(sortBy === 'discount_desc' ? 'savings_desc' : 'discount_desc')}
                    className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors"
                    title="ترتيب حسب أعلى نسبة خصم أو أكبر توفير"
                  >
                    <span className="flex items-center gap-1">
                      <span>نسبة الخصم والتوفير</span>
                      {sortBy === 'discount_desc' ? (
                        <span className="text-rose-600 text-[10px]">▼ %</span>
                      ) : sortBy === 'savings_desc' ? (
                        <span className="text-emerald-600 text-[10px]">▼ ج.م</span>
                      ) : null}
                    </span>
                  </th>
                  <th className="p-3.5">الشارة / المناسبة</th>
                  <th className="p-3.5">مدة العرض</th>
                  <th className="p-3.5">الظهور والأولوية</th>
                  <th
                    onClick={() => setStatusFilter(statusFilter === 'in_stock' ? 'all' : 'in_stock')}
                    className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition-colors"
                    title="تصفية الأصناف المتاحة للطلب فقط"
                  >
                    <span className="flex items-center gap-1">
                      <span>التوفر</span>
                      {statusFilter === 'in_stock' && <span className="text-emerald-600 text-[10px]">🟢</span>}
                    </span>
                  </th>
                  <th className="p-3.5">الاعتماد</th>
                  <th className="p-3.5 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOffers.map((product) => {
                  const orig = product.originalPrice || product.price;
                  const sale = product.offerProposedPrice && product.offerProposedPrice > 0 ? product.offerProposedPrice : product.price;
                  const discountPercent = orig > 0 ? Math.round((1 - sale / orig) * 100) : 0;
                  const savingsAmount = Math.max(0, orig - sale);
                  const store = stores.find((s) => s.id === product.storeId || matchStoreId(s.id, product.storeId));
                  const isPending = product.offerStatus === 'pending_approval';
                  const isRejected = product.offerStatus === 'rejected';
                  const isApproved = product.offerStatus === 'approved' || (!product.offerStatus && typeof product.originalPrice === 'number' && product.originalPrice > product.price);
                  const dupKey = normalizeOfferKey(product);
                  const competingOffers = duplicateGroups.get(dupKey) || [];
                  const isDupExpanded = expandedDuplicateKey === `${product.id}:${dupKey}`;
                  const durationInfo = formatOfferDuration(product.offerStartDate, product.offerEndDate);
                  const placement = ((product as any).offerPlacement as OfferPlacement) || 'default';
                  const priority = (product as any).offerPriority as number | undefined;
                  const isGlobalTop = placement === 'global_top20' || placement === 'both_top';
                  const isStoreTop = placement === 'store_top' || placement === 'both_top';

                  return (
                    <React.Fragment key={product.id}>
                    <tr className="hover:bg-slate-50/70 transition-colors">
                      {/* Product Name & Image */}
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setDetailProduct(product)}
                            className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden shrink-0 cursor-pointer hover:border-[#FF5900] transition"
                            title="عرض تفاصيل الصنف وسجل الاعتماد ومعدل السحب"
                          >
                            <MerchantProductImage
                              src={product.imageUrl}
                              name={product.name}
                              className="w-full h-full object-contain p-1"
                            />
                          </button>
                          <div className="min-w-0 max-w-xs space-y-0.5">
                            <button
                              type="button"
                              onClick={() => setDetailProduct(product)}
                              className="block font-black text-slate-900 hover:text-[#FF5900] truncate text-right cursor-pointer transition-colors"
                              title="اضغط لعرض سجل الاعتماد ومعدل السحب"
                            >
                              {product.name}
                            </button>
                            {product.offerTitle && (
                              <span className="text-[10px] text-orange-600 font-bold block truncate">
                                {product.offerTitle}
                              </span>
                            )}
                            {competingOffers.length >= 2 && (
                              <button
                                type="button"
                                onClick={() => setExpandedDuplicateKey(isDupExpanded ? null : `${product.id}:${dupKey}`)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold transition-colors cursor-pointer"
                                title="مقارنة أسعار هذا العرض لدى المتاجر المتنافسة"
                              >
                                <CopyCheck size={11} />
                                <span>مكرر لدى {new Set(competingOffers.map(c => c.storeId)).size} متاجر · مقارنة</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Store Name (Admin only) */}
                      {!fixedStoreId && (
                        <td className="p-3.5 font-bold text-slate-700">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${store?.status === 'open' ? 'bg-emerald-500' : 'bg-rose-500'
                                }`}
                              title={store?.status === 'open' ? 'متجر مفتوح ونشط' : 'متجر مغلق'}
                            />
                            <span className="truncate max-w-[150px]">{store?.name || product.storeName || 'متجر سنجوب إكسبريس'}</span>
                          </div>
                        </td>
                      )}

                      {/* Category */}
                      <td className="p-3.5 text-slate-600 font-medium">
                        <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md text-[11px] font-bold">
                          {product.category || 'عام'}
                        </span>
                      </td>

                      {/* Sale Price */}
                      <td className="p-3.5">
                        <span className="font-mono font-black text-orange-600 text-sm">
                          {formatEGP(sale)}
                        </span>
                      </td>

                      {/* Original Price */}
                      <td className="p-3.5">
                        <del className="font-mono font-bold text-slate-400 text-xs">
                          {formatEGP(orig)}
                        </del>
                      </td>

                      {/* Discount % & Savings */}
                      <td className="p-3.5">
                        <div className="flex flex-col gap-0.5">
                          <span className="inline-flex items-center gap-1 font-mono font-black text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md text-[11px] w-fit">
                            <span>خصم {discountPercent}%</span>
                          </span>
                          <span className="text-[10px] text-emerald-700 font-bold">
                            وفر {formatEGP(savingsAmount)}
                          </span>
                        </div>
                      </td>

                      {/* Badge or Occasion */}
                      <td className="p-3.5">
                        {product.isOccasion ? (
                          <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1">
                            <span>🌙</span>
                            <span>{product.occasionName || 'مناسبة'}</span>
                          </span>
                        ) : product.badge ? (
                          <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-md text-[10.5px] font-bold">
                            {product.badge}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">—</span>
                        )}
                      </td>

                      {/* Offer Duration */}
                      <td className="p-3.5">
                        <div className="flex flex-col gap-0.5 min-w-[115px]">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border w-fit ${
                            durationInfo.tone === 'expired'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : durationInfo.tone === 'ending_soon'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : durationInfo.tone === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            <Calendar size={10} />
                            <span>{durationInfo.label}</span>
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono truncate max-w-[155px]" title={durationInfo.subLabel}>
                            {durationInfo.subLabel}
                          </span>
                        </div>
                      </td>

                      {/* Placement & Top-20 Priority */}
                      <td className="p-3.5">
                        <div className="flex flex-col gap-1 min-w-[130px]">
                          <div className="flex items-center gap-1 flex-wrap">
                            {!fixedStoreId && (
                              <button
                                type="button"
                                disabled={placementBusyId === product.id}
                                onClick={() => void handleTogglePlacement(product, 'global_top20')}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer inline-flex items-center gap-1 ${
                                  isGlobalTop
                                    ? 'bg-[#FF5900] text-white border-[#FF5900]'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-orange-50 hover:text-orange-700'
                                }`}
                                title="تثبيت في أول 20 عرض بصفحة العروض العامة"
                              >
                                <Pin size={10} />
                                <span>أول 20</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={placementBusyId === product.id}
                              onClick={() => void handleTogglePlacement(product, 'store_top')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                                isStoreTop
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                              title="تثبيت في مقدمة عروض صفحة التاجر"
                            >
                              عروض التاجر
                            </button>
                          </div>
                          {(isGlobalTop || isStoreTop) && (
                            <div className="flex items-center gap-1 text-[10px] text-slate-600">
                              <span>الترتيب:</span>
                              <select
                                aria-label="ترتيب الظهور"
                                value={priority || 1}
                                disabled={placementBusyId === product.id}
                                onChange={(e) =>
                                  void handleTogglePlacement(
                                    product,
                                    isGlobalTop ? 'global_top20' : 'store_top',
                                    Number(e.target.value)
                                  )
                                }
                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-white font-mono text-[10px] font-bold text-slate-800 cursor-pointer"
                              >
                                {Array.from({ length: 20 }, (_, idx) => idx + 1).map((n) => (
                                  <option key={n} value={n}>#{n}</option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* In-Stock Status Toggle */}
                      <td className="p-3.5">
                        <button
                          type="button"
                          onClick={() => handleToggleAvailability(product)}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer ${product.inStock !== false
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                            }`}
                        >
                          {product.inStock !== false ? '🟢 متاح' : '⏸️ موقوف'}
                        </button>
                      </td>

                      {/* Approval Status */}
                      <td className="p-3.5">
                        {isPending ? (
                          <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md text-[10px] font-black border border-amber-300 inline-flex items-center gap-1">
                            <Clock3 size={11} />
                            <span>قيد الاعتماد</span>
                          </span>
                        ) : isRejected ? (
                          <span className="bg-rose-100 text-rose-800 px-2 py-0.5 rounded-md text-[10px] font-black border border-rose-300 inline-flex items-center gap-1">
                            <XCircle size={11} />
                            <span>مرفوض</span>
                          </span>
                        ) : (
                          <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md text-[10px] font-black border border-emerald-300 inline-flex items-center gap-1">
                            <CheckCircle size={11} />
                            <span>معتمد ونشط</span>
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="p-3.5">
                        <div className="flex items-center justify-center gap-1.5">
                          {!fixedStoreId && isPending && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApproveOffer(product)}
                                className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition cursor-pointer"
                                title="اعتماد وتفعيل العرض"
                              >
                                <Check size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectOffer(product)}
                                className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition cursor-pointer"
                                title="رفض العرض"
                              >
                                <X size={14} />
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => handleEditOffer(product)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                            title="تعديل بيانات العرض"
                          >
                            <Edit2 size={13} />
                          </button>

                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleCancelOffer(product)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 transition cursor-pointer"
                            title="إلغاء الخصم واستعادة السعر الأصلي"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isDupExpanded && competingOffers.length >= 2 && (
                      <tr className="bg-indigo-50/40 border-b border-indigo-200/70">
                        <td colSpan={fixedStoreId ? 10 : 11} className="p-3">
                          <div className="bg-white rounded-xl border border-indigo-200 p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                                <CopyCheck size={14} className="text-indigo-600" />
                                <span>مقارنة العروض المكررة لنفس الصنف ({competingOffers.length} عروض من متاجر مختلفة)</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => setExpandedDuplicateKey(null)}
                                className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                إغلاق المقارنة ✕
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {competingOffers.map((comp, idx) => {
                                const cOrig = comp.originalPrice || comp.price;
                                const cSale = comp.offerProposedPrice && comp.offerProposedPrice > 0 ? comp.offerProposedPrice : comp.price;
                                const cDisc = cOrig > 0 ? Math.round((1 - cSale / cOrig) * 100) : 0;
                                const cStore = stores.find((s) => s.id === comp.storeId || matchStoreId(s.id, comp.storeId));
                                const cDur = formatOfferDuration(comp.offerStartDate, comp.offerEndDate);
                                const cIsTop = (comp as any).offerPlacement === 'global_top20' || (comp as any).offerPlacement === 'both_top';
                                return (
                                  <div
                                    key={comp.id}
                                    className={`p-2.5 rounded-xl border flex flex-col justify-between gap-2 ${
                                      idx === 0 ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/60'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <strong className="text-xs font-black text-slate-900 truncate">
                                        {cStore?.name || comp.storeName || 'متجر'}
                                      </strong>
                                      {idx === 0 && (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9.5px] font-black shrink-0">
                                          أقل سعر
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-baseline justify-between gap-2 text-xs">
                                      <div className="flex items-baseline gap-1.5">
                                        <strong className="font-mono font-black text-orange-600">{formatEGP(cSale)}</strong>
                                        <del className="font-mono text-[10.5px] text-slate-400">{formatEGP(cOrig)}</del>
                                      </div>
                                      <span className="font-mono font-bold text-rose-600 text-[10.5px]">خصم {cDisc}%</span>
                                    </div>
                                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                                      <span>المدة: {cDur.label}</span>
                                      {!fixedStoreId && (
                                        <button
                                          type="button"
                                          disabled={placementBusyId === comp.id}
                                          onClick={() => void handleTogglePlacement(comp, 'global_top20')}
                                          className={`px-2 py-0.5 rounded font-bold border cursor-pointer ${
                                            cIsTop
                                              ? 'bg-[#FF5900] text-white border-[#FF5900]'
                                              : 'bg-white text-slate-700 border-slate-300 hover:border-orange-400'
                                          }`}
                                        >
                                          {cIsTop ? 'مثبت بأول 20 ✓' : 'تثبيت بأول 20'}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-in fade-in duration-200">
          {filteredOffers.map((product) => {
            const orig = product.originalPrice || product.price;
            const sale = product.offerProposedPrice && product.offerProposedPrice > 0 ? product.offerProposedPrice : product.price;
            const discountPercent = orig > 0 ? Math.round((1 - sale / orig) * 100) : 0;
            const savingsAmount = Math.max(0, orig - sale);
            const store = stores.find((s) => s.id === product.storeId);
            const isPending = product.offerStatus === 'pending_approval';
            const isRejected = product.offerStatus === 'rejected';
            const isApproved = product.offerStatus === 'approved' || (!product.offerStatus && typeof product.originalPrice === 'number' && product.originalPrice > product.price);

            return (
              <div
                key={product.id}
                className={`bg-white rounded-3xl border overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col justify-between group ${isPending
                  ? 'border-amber-300 ring-2 ring-amber-400/20'
                  : isRejected
                    ? 'border-rose-300 ring-2 ring-rose-400/20'
                    : 'border-slate-200/90'
                  }`}
              >
                <div>
                  {/* Image & Clean Badges */}
                  <div className="h-36 w-full bg-slate-50 border-b border-slate-100 relative overflow-hidden">
                    <MerchantProductImage
                      src={product.imageUrl}
                      name={product.name}
                      className="w-full h-full object-contain p-2.5 group-hover:scale-105 transition-transform duration-300"
                    />

                    {/* Top Right: Discount Percentage Badge */}
                    <div className="absolute top-2.5 right-2.5 bg-rose-600 text-white px-2.5 py-0.5 rounded-md text-[11px] font-black">
                      خصم {discountPercent}%
                    </div>

                    {/* Top Left: Approval Status */}
                    <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 items-start">
                      {isPending && (
                        <span className="bg-amber-500 text-white px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1">
                          <Clock3 size={11} />
                          <span>بانتظار الاعتماد</span>
                        </span>
                      )}

                      {isRejected && (
                        <span className="bg-rose-600 text-white px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1">
                          <XCircle size={11} />
                          <span>مرفوض</span>
                        </span>
                      )}

                      {isApproved && (
                        <span className="bg-emerald-600 text-white px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1">
                          <CheckCircle size={11} />
                          <span>معتمد ونشط</span>
                        </span>
                      )}
                    </div>

                    {/* Bottom overlay: Store name if in Admin mode */}
                    {!fixedStoreId && store && (
                      <div className="absolute bottom-2 right-2.5 bg-white/95 border border-slate-200 px-2 py-0.5 rounded-md text-slate-800 text-[10px] font-bold flex items-center gap-1">
                        <ShoppingBag size={11} className="text-orange-600" />
                        <span>{store.name}</span>
                      </div>
                    )}
                  </div>

                  {/* Card Body */}
                  <div className="p-4 space-y-3">
                    {/* Category & Offer Title */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 font-bold">{product.category}</span>
                        {product.maxPerOrder && (
                          <span className="text-slate-500 font-mono text-[10px] bg-slate-100 px-1.5 py-0.2 rounded">
                            أقصى حد: {product.maxPerOrder} قطع
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailProduct(product)}
                        className="text-right w-full cursor-pointer"
                        title="اضغط لعرض سجل الاعتماد ومعدل السحب"
                      >
                        <h3 className="text-sm font-black text-slate-900 hover:text-[#FF5900] truncate transition-colors" title={product.name}>
                          {product.name}
                        </h3>
                      </button>

                      {product.offerTitle && (
                        <p className="text-[11px] font-bold text-orange-600 flex items-center gap-1 truncate">
                          <Sparkles size={11} className="shrink-0" />
                          <span>{product.offerTitle}</span>
                        </p>
                      )}
                    </div>

                    {/* Approval Notice Box */}
                    {isPending && (
                      <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-200 text-[11px] text-amber-900 space-y-1">
                        <div className="flex items-center gap-1 font-bold">
                          <Clock3 size={13} className="text-amber-700 shrink-0" />
                          <span>طلب عرض ترويجي قيد المراجعة المركزية:</span>
                        </div>
                        <p className="text-[10px] text-amber-800 leading-relaxed">
                          السعر الأساسي الحالي: <strong>{formatEGP(orig)}</strong> · السعر المخفض المطلوب اعتماده: <strong>{formatEGP(sale)}</strong>
                        </p>
                      </div>
                    )}

                    {isRejected && (
                      <div className="p-2.5 bg-rose-50 rounded-xl border border-rose-200 text-[11px] text-rose-900 space-y-1">
                        <div className="flex items-center gap-1 font-bold">
                          <XCircle size={13} className="text-rose-700 shrink-0" />
                          <span>سبب رفض العرض من الإدارة:</span>
                        </div>
                        <p className="text-[10px] text-rose-800 leading-relaxed">
                          {product.offerRejectionReason || 'لم يستوفِ الشروط والضوابط التسعيرية المعتمدة.'}
                        </p>
                      </div>
                    )}

                    {/* Pricing & Real Savings Box */}
                    <div className="p-3 bg-gradient-to-r from-orange-50/70 to-amber-50/60 rounded-2xl border border-orange-200/80 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 block">
                          {isPending ? 'السعر المقترح للتخفيض:' : 'السعر بعد الخصم:'}
                        </span>
                        <div className="flex items-baseline gap-2 mt-0.5">
                          <strong className="text-base font-black text-slate-900 font-mono">
                            {formatEGP(sale)}
                          </strong>
                          <del className="text-xs text-slate-400 font-mono">
                            {formatEGP(orig)}
                          </del>
                        </div>
                      </div>

                      <div className="text-left">
                        <span className="px-2 py-1 rounded-xl bg-emerald-100 text-emerald-800 text-[10px] font-black border border-emerald-200 block text-center">
                          وفرت {formatEGP(savingsAmount)}
                        </span>
                      </div>
                    </div>

                    {/* Schedule / Validity Date if present */}
                    {(product.offerStartDate || product.offerEndDate) && (
                      <div className="text-[10px] text-slate-500 font-bold flex items-center gap-1.5 pt-0.5">
                        <Calendar size={12} className="text-slate-400" />
                        <span>
                          ساري
                          {product.offerStartDate && ` من ${product.offerStartDate}`}
                          {product.offerEndDate ? ` حتى ${product.offerEndDate}` : ' (مستمر)'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Actions Footer */}
                <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                  {/* Admin Direct Approval / Rejection Controls for Pending Offers */}
                  {!fixedStoreId && isPending ? (
                    <div className="flex items-center gap-2 w-full">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => handleApproveOffer(product)}
                        className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 shadow-2xs cursor-pointer disabled:opacity-50"
                      >
                        <Check size={14} />
                        <span>اعتماد وتفعيل</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => handleRejectOffer(product)}
                        className="py-1.5 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <X size={14} />
                        <span>رفض مع سبب</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleAvailability(product)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${product.inStock !== false
                          ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                          : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                          }`}
                        title="تغيير حالة التوافر الفوري للطلب"
                      >
                        {product.inStock !== false ? 'إيقاف مؤقت' : 'تفعيل للطلب'}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEditOffer(product)}
                          className="px-3 py-1.5 rounded-xl bg-white hover:bg-orange-50 text-orange-700 border border-slate-200 hover:border-orange-200 text-xs font-bold transition flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95"
                        >
                          <Edit2 size={12} />
                          <span>{isRejected ? 'إعادة تقديم' : 'تعديل'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleCancelOffer(product)}
                          className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                          title={isPending ? 'سحب طلب العرض' : 'إلغاء الخصم واستعادة السعر الأصلي'}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════
          5. MODAL: STEP 1 - PRODUCT PICKER (STRICT STORE ISOLATION)
          ════════════════════════════════════════════════════════════ */}
      {isPickerOpen && (
        <MerchantModal
          onClose={() => setIsPickerOpen(false)}
          title="اختر الصنف المراد تطبيق العرض عليه"
          subtitle={currentStore ? `أصناف منيو متجر ${currentStore.name}` : 'جميع أصناف الكتالوج'}
          icon={<Tag size={17} />}
          size="lg"
          bodyClassName="p-0 flex flex-col"
        >
            {/* Picker Search */}
            <div className="p-3 border-b border-slate-100 bg-white shrink-0">
              <div className="relative">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                <input
                  type="text"
                  placeholder="ابحث بالاسم أو التصنيف أو السعر…"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  className="w-full h-10 pr-9 pl-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#FF5900]"
                  autoFocus
                />
              </div>
            </div>

            {/* Products List (Scoped strictly to store) */}
            <div className="flex-1 overflow-y-auto p-2 divide-y divide-slate-100">
              {scopedProducts.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                    <Package size={24} />
                  </div>
                  <h4 className="text-xs font-bold text-slate-800">
                    لم يتم العثور على أي أصناف مسجلة لهذا المتجر
                  </h4>
                  <p className="text-[11px] text-slate-500 max-w-sm mx-auto leading-relaxed">
                    {currentStore ? `أصناف منيو متجر "${currentStore.name}" لم تُضف بعد.` : 'لا توجد منتجات مسجلة.'}
                    <br />
                    يرجى أولاً إدراج منتجات المنيو من تبويب "المنيو والأصناف" ثم العودة لتفعيل العروض والتخفيضات عليها.
                  </p>
                </div>
              ) : (
                scopedProducts
                  .filter((p) => {
                    if (!pickerSearch.trim()) return true;
                    const q = pickerSearch.trim().toLowerCase();
                    return (
                      p.name.toLowerCase().includes(q) ||
                      (p.category || '').toLowerCase().includes(q) ||
                      (p.storeName || '').toLowerCase().includes(q)
                    );
                  })
                  .map((p) => {
                    const productStore = stores.find((s) => matchStoreId(s.id, p.storeId) || s.id === p.storeId);
                    const isStoreClosed = !fixedStoreId && productStore?.status === 'closed';
                    const hasOffer = typeof p.originalPrice === 'number' && p.originalPrice > p.price;

                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePickProduct(p)}
                        className={`w-full py-2 px-2.5 rounded-xl flex items-center justify-between gap-2.5 text-right transition ${isStoreClosed ? 'opacity-60 bg-slate-50 cursor-not-allowed' : 'hover:bg-orange-50/70 cursor-pointer'
                          }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-50 overflow-hidden shrink-0 border border-slate-200">
                            <MerchantProductImage src={p.imageUrl} name={p.name} className="w-full h-full object-contain p-1" />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-slate-900 truncate">{p.name}</h4>
                            <span className="text-[11px] text-slate-500 block truncate">
                              {p.category} {productStore?.name ? `· ${productStore.name}` : p.storeName ? `· ${p.storeName}` : ''}
                            </span>
                          </div>
                        </div>

                        <div className="text-left shrink-0">
                          <strong className="text-xs font-black font-mono text-slate-900 block">
                            {formatEGP(p.price)}
                          </strong>
                          {isStoreClosed ? (
                            <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded inline-block mt-0.5">
                              متجر مغلق
                            </span>
                          ) : hasOffer ? (
                            <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded inline-block mt-0.5">
                              عرض نشط
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })
              )}
            </div>
        </MerchantModal>
      )}

      {/* ════════════════════════════════════════════════════════════
          6. MODAL: STEP 2 - LAUNCH / EDIT OFFER DETAILS
          ════════════════════════════════════════════════════════════ */}
      {isModalOpen && selectedProduct && (
        <MerchantModal
          onClose={() => setIsModalOpen(false)}
          title="إدارة وتفعيل العرض"
          subtitle="تحديد نسبة الخصم وسعر البيع وشروط ظهور العرض"
          icon={<Tag size={17} />}
          size="2xl"
          busy={isSubmitting}
          bodyClassName="p-0"
        >
            <form onSubmit={handleSaveOffer} className="flex flex-col">
              <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                {/* ── العمود الأيمن: بيانات التسعير والخصم والشروط ── */}
                <div className="space-y-2.5">
                  {/* ملخص الصنف مع إمكانية التغيير */}
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 overflow-hidden shrink-0">
                        <MerchantProductImage src={selectedProduct.imageUrl} name={selectedProduct.name} className="w-full h-full object-contain p-0.5" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs font-black text-slate-900 truncate">{selectedProduct.name}</h4>
                        <span className="text-[11px] text-slate-500 block truncate">{selectedProduct.category}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsModalOpen(false);
                        setIsPickerOpen(true);
                      }}
                      className="px-2 py-0.5 text-[10px] font-bold text-orange-600 hover:bg-orange-50 rounded-md cursor-pointer shrink-0 transition"
                    >
                      تغيير
                    </button>
                  </div>

                  {/* صندوق الأسعار والخصومات */}
                  <div className="p-2.5 bg-orange-50/50 rounded-xl border border-orange-200 space-y-2">
                    <div className="flex items-center justify-between text-xs font-black text-orange-950">
                      <span className="flex items-center gap-1">
                        <Percent size={13} className="text-orange-600" />
                        <span className="text-[11px]">التسعير والخصم</span>
                      </span>
                      <span className="text-[10px] text-emerald-800 font-bold bg-white px-1.5 py-0.5 rounded border border-orange-200">
                        توفير {formatEGP(Math.max(0, formOriginalPrice - formSalePrice))} ({formDiscountPercent}%)
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                          السعر الأصلي *
                        </label>
                        <input
                          type="number"
                          required
                          min="1"
                          step="1"
                          value={formOriginalPrice || ''}
                          onChange={(e) => handleOriginalPriceChange(Number(e.target.value))}
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded-lg font-mono font-bold text-xs text-slate-900 focus:outline-none focus:border-orange-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                          نسبة الخصم *
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            required
                            min="1"
                            max="90"
                            step="1"
                            value={formDiscountPercent || ''}
                            onChange={(e) => handleDiscountPercentChange(Number(e.target.value))}
                            className="w-full pl-5 pr-2 py-1 bg-white border border-slate-300 rounded-lg font-mono font-bold text-xs text-orange-700 focus:outline-none focus:border-orange-500"
                          />
                          <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-slate-400 text-[9px] font-bold">%</span>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                          سعر العرض *
                        </label>
                        <input
                          type="number"
                          required
                          min="1"
                          step="1"
                          value={formSalePrice || ''}
                          onChange={(e) => handleSalePriceChange(Number(e.target.value))}
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded-lg font-mono font-black text-xs text-emerald-700 focus:outline-none focus:border-orange-500"
                        />
                      </div>
                    </div>

                    {/* خيارات سريعة للخصم */}
                    <div className="flex items-center gap-1 flex-wrap pt-0.5">
                      <span className="text-[9px] text-slate-500 font-bold ml-1">نسب سريعة:</span>
                      {[15, 20, 25, 30, 40, 50].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handleDiscountPercentChange(pct)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition ${formDiscountPercent === pct
                            ? 'bg-orange-600 text-white shadow-2xs'
                            : 'bg-white hover:bg-orange-100 text-slate-700 border border-slate-200'
                            }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* الشروط والتواريخ في صف متناسق */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                        أقصى حد/عميل
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={formMaxPerOrder}
                        onChange={(e) => setFormMaxPerOrder(Number(e.target.value))}
                        className="w-full px-1.5 py-1 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                        تاريخ البدء
                      </label>
                      <input
                        type="date"
                        value={formStartDate}
                        onChange={(e) => setFormStartDate(e.target.value)}
                        className="w-full px-1 py-1 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[10px] text-slate-900 focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                        تاريخ الانتهاء
                      </label>
                      <input
                        type="date"
                        value={formEndDate}
                        onChange={(e) => setFormEndDate(e.target.value)}
                        className="w-full px-1 py-1 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[10px] text-slate-900 focus:outline-none focus:border-orange-500"
                      />
                    </div>
                  </div>
                </div>

                {/* ── العمود الأيسر: هوية العرض والشارة والمعاينة ── */}
                <div className="space-y-2.5">
                  {/* عنوان العرض الترويجي */}
                  <div>
                    <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                      عنوان العرض الترويجي *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="مثال: وجبة التوفير العائلية"
                      value={formOfferTitle}
                      onChange={(e) => setFormOfferTitle(e.target.value)}
                      className="w-full px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg font-bold text-xs text-slate-900 focus:outline-none focus:border-orange-500"
                    />
                  </div>

                  {/* شارة العرض */}
                  <div>
                    <label className="block text-[9px] font-bold text-slate-600 mb-0.5">شارة العرض (Badge)</label>
                    <input
                      type="text"
                      value={formBadge}
                      onChange={(e) => setFormBadge(e.target.value)}
                      placeholder="مثال: 🔥 عرض خاص"
                      className="w-full px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg font-bold text-xs text-slate-900 focus:outline-none focus:border-orange-500 mb-1"
                    />

                    {/* خيارات الشارات السريعة المباشرة */}
                    <div className="flex items-center gap-1 flex-wrap">
                      {['🔥 عرض خاص', '⚡ صفقة سريعة', '🌟 الأكثر طلباً', '💥 خصم خاص'].map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setFormBadge(b)}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold cursor-pointer transition ${formBadge === b
                            ? 'bg-orange-600 text-white shadow-2xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* الظهور والأولوية بالتطبيق */}
                  <div className="grid grid-cols-3 gap-2 items-end">
                    <div className="col-span-2">
                      <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                        الظهور والأولوية بالتطبيق
                      </label>
                      <select
                        value={formPlacement}
                        onChange={(e) => setFormPlacement(e.target.value as OfferPlacement)}
                        className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg font-bold text-[11px] text-slate-900 focus:outline-none focus:border-orange-500"
                      >
                        <option value="default">ظهور عادي حسب نسبة الخصم</option>
                        <option value="global_top20">تثبيت ضمن أول 20 عرضاً عاماً</option>
                        <option value="store_top">تثبيت في أول عروض صفحة التاجر</option>
                        <option value="both_top">تثبيت في أول 20 العامة + عروض التاجر</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-slate-600 mb-0.5">
                        الترتيب (#1 - #20)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        disabled={formPlacement === 'default'}
                        value={formPriority}
                        onChange={(e) => setFormPriority(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                        className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:border-orange-500 disabled:opacity-50"
                      />
                    </div>
                  </div>

                  {/* معاينة مباشرة ومضغوطة لشكل العرض */}
                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                    <span className="text-[9px] font-bold text-slate-400 block">
                      معاينة شكل العرض بالمتجر:
                    </span>
                    <div className="p-2 bg-white rounded-lg border border-slate-200 shadow-2xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-slate-100 overflow-hidden shrink-0 relative border border-slate-200">
                          {selectedProduct.imageUrl ? (
                            <img src={selectedProduct.imageUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300 text-xs">🍽️</div>
                          )}
                          <span className="absolute top-0 right-0 bg-rose-600 text-white text-[7px] font-black px-1 rounded-bl">
                            -{formDiscountPercent}%
                          </span>
                        </div>
                        <div className="min-w-0">
                          <h5 className="text-[11px] font-bold text-slate-900 truncate">{selectedProduct.name}</h5>
                          <span className="text-[9px] text-orange-600 font-bold block truncate">
                            {formBadge || formOfferTitle || '🔥 عرض خاص'}
                          </span>
                        </div>
                      </div>

                      <div className="text-left shrink-0">
                        <strong className="text-xs font-black text-emerald-700 font-mono block">
                          {formatEGP(formSalePrice)}
                        </strong>
                        <del className="text-[9px] text-slate-400 font-mono block">
                          {formatEGP(formOriginalPrice)}
                        </del>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── شريط الإجراءات السفلي ── */}
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
                <span className="text-[11px] font-bold text-slate-500 truncate">
                  {fixedStoreId ? 'يخضع العرض لمراجعة الإدارة قبل ظهوره' : 'تفعيل فوري ومباشر على المتجر'}
                </span>

                <div className="flex items-center gap-2 mr-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="h-9 px-3.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="h-9 px-4 bg-[#FF5900] hover:bg-[#b83f00] text-white rounded-xl text-xs font-extrabold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Check size={14} />
                    <span>
                      {isSubmitting
                        ? 'جارٍ الحفظ…'
                        : (fixedStoreId ? 'إرسال للاعتماد' : 'تفعيل العرض')}
                    </span>
                  </button>
                </div>
              </div>
            </form>
        </MerchantModal>
      )}

      {/* ════════════════════════════════════════════════════════════
          7. MODAL: OFFER DETAILS, APPROVAL TIMELINE & PULL RATE
          ════════════════════════════════════════════════════════════ */}
      {detailProduct && (() => {
        const dpOrig = detailProduct.originalPrice || detailProduct.price;
        const dpSale = detailProduct.offerProposedPrice && detailProduct.offerProposedPrice > 0 ? detailProduct.offerProposedPrice : detailProduct.price;
        const dpDisc = dpOrig > 0 ? Math.round((1 - dpSale / dpOrig) * 100) : 0;
        const dpSavings = Math.max(0, dpOrig - dpSale);
        const dpStore = stores.find((s) => s.id === detailProduct.storeId || matchStoreId(s.id, detailProduct.storeId));
        const dpIsPending = detailProduct.offerStatus === 'pending_approval';
        const dpIsRejected = detailProduct.offerStatus === 'rejected';
        const dpDuration = formatOfferDuration(detailProduct.offerStartDate, detailProduct.offerEndDate);
        const submittedIso = (detailProduct as any).offerSubmittedAt as string | undefined;
        const approvedIso = (detailProduct as any).offerApprovedAt as string | undefined;
        const rejectedIso = (detailProduct as any).offerRejectedAt as string | undefined;
        const pull = productPullStats.get(detailProduct.id) || { units: 0, ordersCount: 0, revenue: 0 };
        const refStartMs = submittedIso
          ? new Date(submittedIso).getTime()
          : detailProduct.offerStartDate
          ? new Date(`${detailProduct.offerStartDate}T00:00:00`).getTime()
          : pull.firstAt || Date.now();
        const activeDays = Math.max(1, Math.ceil((Date.now() - refStartMs) / 86400000));
        const dailyRate = (pull.units / activeDays).toFixed(1);
        const dpPlacement = ((detailProduct as any).offerPlacement as OfferPlacement) || 'default';
        const dpIsGlobalTop = dpPlacement === 'global_top20' || dpPlacement === 'both_top';

        return (
          <MerchantModal
            onClose={() => setDetailProduct(null)}
            title={detailProduct.name}
            subtitle={`${dpStore?.name || detailProduct.storeName || 'متجر سنجوب'} · ${detailProduct.category || 'عام'}`}
            icon={<TrendingUp size={17} />}
            size="xl"
            footer={
              <div className="flex items-center justify-between gap-2 w-full flex-wrap">
                <div className="flex items-center gap-2">
                  {!fixedStoreId && dpIsPending && (
                    <>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void handleApproveOffer(detailProduct)}
                        className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check size={14} />
                        <span>اعتماد وتفعيل</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void handleRejectOffer(detailProduct)}
                        className="h-9 px-3.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <X size={14} />
                        <span>رفض</span>
                      </button>
                    </>
                  )}
                  {!fixedStoreId && (
                    <button
                      type="button"
                      disabled={placementBusyId === detailProduct.id}
                      onClick={() => void handleTogglePlacement(detailProduct, 'global_top20')}
                      className={`h-9 px-3 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${
                        dpIsGlobalTop
                          ? 'bg-[#FF5900] text-white border-[#FF5900]'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-orange-400'
                      }`}
                    >
                      <Pin size={13} />
                      <span>{dpIsGlobalTop ? 'مثبت بأول 20 ✓' : 'تثبيت بأول 20 العامة'}</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 mr-auto">
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailProduct;
                      setDetailProduct(null);
                      handleEditOffer(target);
                    }}
                    className="h-9 px-3.5 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit2 size={13} />
                    <span>تعديل العرض</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailProduct(null)}
                    className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              </div>
            }
          >
            <div className="space-y-4">
              {/* Top Product Summary */}
              <div className="p-3 bg-white rounded-2xl border border-slate-200 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden shrink-0">
                    <MerchantProductImage src={detailProduct.imageUrl} name={detailProduct.name} className="w-full h-full object-contain p-1" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <strong className="text-sm font-black text-slate-900">{detailProduct.name}</strong>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                        dpIsPending
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : dpIsRejected
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}>
                        {dpIsPending ? 'قيد الاعتماد' : dpIsRejected ? 'مرفوض' : 'معتمد ونشط'}
                      </span>
                    </div>
                    {detailProduct.offerTitle && (
                      <p className="text-[11px] font-bold text-orange-600 mt-0.5">{detailProduct.offerTitle}</p>
                    )}
                  </div>
                </div>
                <div className="text-left">
                  <div className="flex items-baseline gap-2">
                    <strong className="text-base font-black font-mono text-[#FF5900]">{formatEGP(dpSale)}</strong>
                    <del className="text-xs font-mono text-slate-400">{formatEGP(dpOrig)}</del>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-700">
                    خصم {dpDisc}% · توفير {formatEGP(dpSavings)}
                  </span>
                </div>
              </div>

              {/* Approval Timeline with Sangoub Central */}
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
                <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <Clock3 size={14} className="text-[#FF5900]" />
                  <span>السجل الزمني للعرض مع إدارة سنجوب المركزية</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10.5px] font-bold text-slate-500 block">تاريخ العرض على الإدارة المركزية</span>
                    <strong className="text-xs font-black text-slate-900 block font-mono">
                      {formatDateTimeAr(submittedIso) || (detailProduct.offerStartDate ? detailProduct.offerStartDate : 'مسجّل مسبقاً بالكتالوج')}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10.5px] font-bold text-slate-500 block">
                      {dpIsRejected ? 'تاريخ الرفض من سنجوب' : 'تاريخ الموافقة من سنجوب'}
                    </span>
                    <strong className={`text-xs font-black block font-mono ${
                      dpIsPending ? 'text-amber-700' : dpIsRejected ? 'text-rose-700' : 'text-emerald-700'
                    }`}>
                      {dpIsPending
                        ? 'بانتظار موافقة الإدارة'
                        : dpIsRejected
                        ? (formatDateTimeAr(rejectedIso) || 'تم الرفض')
                        : (formatDateTimeAr(approvedIso) || 'معتمد ونشط')}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10.5px] font-bold text-slate-500 block">مدة سريان العرض</span>
                    <strong className="text-xs font-black text-slate-900 block">
                      {dpDuration.label}
                    </strong>
                    <span className="text-[10px] text-slate-500 font-mono block">{dpDuration.subLabel}</span>
                  </div>
                </div>
              </div>

              {/* Item Pull Rate & Sales Velocity */}
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
                <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <TrendingUp size={14} className="text-emerald-600" />
                  <span>معدل سحب الصنف وأداء الطلبات</span>
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-orange-50/60 border border-orange-200/70">
                    <span className="text-[10px] font-bold text-slate-500 block">إجمالي القطع المسحوبة</span>
                    <strong className="text-base font-black font-mono text-slate-900 mt-0.5 block">{pull.units} قطعة</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-500 block">عدد الطلبات</span>
                    <strong className="text-base font-black font-mono text-slate-900 mt-0.5 block">{pull.ordersCount} طلب</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200/70">
                    <span className="text-[10px] font-bold text-slate-500 block">معدل السحب اليومي</span>
                    <strong className="text-base font-black font-mono text-emerald-700 mt-0.5 block">{dailyRate} / يوم</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-500 block">إجمالي مبيعات الصنف</span>
                    <strong className="text-base font-black font-mono text-slate-900 mt-0.5 block">{formatEGP(pull.revenue)}</strong>
                  </div>
                </div>
              </div>
            </div>
          </MerchantModal>
        );
      })()}
    </div>
  );
}
export default OffersManager;
