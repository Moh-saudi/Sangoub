import { authenticatedApi } from '../../lib/authenticatedApi';
import { usableDeliveryAddress, pendingDeliveryAddressKey } from '../../services/deliveryAddress';
import React, { createContext, useContext, useEffect, useState, useMemo, useRef, useCallback } from 'react';
import type { Product, Store, CartItem, Coupon, Profile } from '../../types';
import { BRAND } from '../../brand';
import { calculateCartSubtotal, calculateOrderTotal, applyCouponDiscount, calculateServiceFee, cleanDisplayAddress } from '../../utils/orderCalculations';
import { LAUNCH_CONFIG } from '../../config/launchConfig';
import { getSupabaseStores, getSupabaseProducts, KNOWN_STORE_ASSETS, subscribeToCatalog, supabase, isPasswordRecoveryPending } from '../../lib/supabase';
import { portalForRole } from '../../lib/portalForRole';
import { Capacitor } from '@capacitor/core';
import { observeAppForeground } from '../../lib/appForeground';
import { nextOfferBoundary, offerIsActive } from '../../utils/productOffers';
import { getStoreSlug, matchStoreId } from '../../utils/storeAssets';
import { loadDeliveryCoverage } from '../../lib/deliveryCoverage';
import { storeDeliveryEstimate } from '../../utils/deliveryPricing';
import { calculateOptionsExtraPrice } from '../../utils/productOptions';

import { StoreBanner, DEFAULT_SANGOUB_BANNERS } from '../types/banner';
import { playAirportChime } from '../../utils/audioAlerts';
import {
  SUPERMARKET_CATEGORY_TEMPLATES,
  STORE_TYPES,
  type StoreTypeDefinition
} from '../../constants/taxonomy';
import { defaultCustomerHome, type HomeSection } from '../../types/appContent';
import {
  findMatchingServiceZone,
  type ServiceZonesConfig,
} from '../../utils/serviceZones';

const welcomeRequestedFor = new Set<string>();

export interface ServiceArea {
  id: string;
  name: string;
  deliveryTime: string;
  active: boolean;
  latitude?: number;
  longitude?: number;
  city?: string;
  street?: string;
  details?: string;
  title?: string;
}

export interface SavedAddress {
  id: string;
  title: string;
  fullAddress: string;
  city?: string;
  details?: string;
  latitude?: number;
  longitude?: number;
  isDefault?: boolean;
}

function areaFromSavedAddress(address: SavedAddress, userId?: string): ServiceArea {
  return {
    id: userId ? `account_${userId}` : 'guest_location',
    name: address.fullAddress,
    deliveryTime: '',
    active: true,
    latitude: address.latitude,
    longitude: address.longitude,
    city: address.city,
    details: address.details,
    title: address.title,
  };
}

export interface MartBannerConfig {
  enabled: boolean;
  title: string;
  badge: string;
  areaText: string;
  btnText: string;
  targetCategory: string;
  bgGradient?: string;
}

export const DEFAULT_MART_BANNER: MartBannerConfig = {
  enabled: true,
  title: 'سنجوب ماركت وكل طلبات البيت لحد بابك',
  badge: 'سنجوب بقالة ⚡',
  areaText: 'العاصمة وكافة المناطق',
  btnText: 'تسوق الآن',
  targetCategory: 'سوبرماركت',
  bgGradient: 'from-[#FF5900] via-[#FF6A1A] to-[#FF4500]'
};

export interface PendingStoreSwitch {
  currentStoreName: string;
  newStoreName: string;
  product: Product;
  quantity?: number;
  selectedOptions?: Record<string, string>;
  extraPrice?: number;
}

export interface StoreContextType {
  // Navigation
  currentPath: string;
  navigate: (path: string, options?: { replace?: boolean }) => void;

  // Catalog
  products: Product[];
  stores: Store[];
  categories: string[];
  isLoadingCatalog: boolean;
  catalogError: string;
  searchQuery: string;
  setSearchQuery: (query: string) => void;

  // Dynamic Banners (App Content / Campaigns from Admin)
  banners: StoreBanner[];
  martBanner: MartBannerConfig;
  disabledStoreTypes: string[];
  disabledCategories: string[];
  categoryOverrides: Record<string, { name_ar?: string; name_en?: string; image?: string; sort_order?: number }>;
  supermarketCategories: Array<{
    code: string;
    name_ar: string;
    name_en?: string;
    image: string;
    sort_order: number;
    type_code?: string;
  }>;
  activeStoreTypes: StoreTypeDefinition[];
  sliderShowArrows: boolean;
  homeSections: { type: HomeSection; enabled: boolean }[];
  isLoadingBanners: boolean;
  refreshBanners: () => Promise<void>;
  handleBannerClick: (
    banner: StoreBanner,
    callbacks?: {
      onSelectProduct?: (product: Product) => void;
      onSelectCategory?: (category: string) => void;
      onSelectOffers?: () => void;
    }
  ) => void;

  // Service Area & Saved Addresses
  serviceArea: ServiceArea;
  setServiceArea: (area: ServiceArea) => void;
  saveDeliveryLocation: (area: ServiceArea, options?: { title?: string }) => Promise<void>;
  savedAddresses: SavedAddress[];
  selectSavedAddress: (addressId: string) => Promise<void>;
  deleteSavedAddress: (addressId: string) => Promise<void>;
  availableAreas: readonly ServiceArea[];
  serviceZonesConfig: ServiceZonesConfig | null;
  serviceCoverageError: string;
  refreshDeliveryCoverage: () => Promise<void>;

  // Cart
  cartItems: CartItem[];
  addToCart: (product: Product, quantity?: number, selectedOptions?: Record<string, string>, extraPrice?: number) => void;
  updateQuantity: (itemId: string, delta: number) => void;
  removeFromCart: (itemId: string) => void;
  clearCart: () => void;
  subtotal: number;
  deliveryFee: number;
  serviceFee: number;
  discount: number;
  total: number;
  cartStore: Store | null;
  appliedCoupon: Coupon | null;
  activeCoupons: Coupon[];
  applyCoupon: (code: string) => Promise<{ success: boolean; message: string }>;
  removeCoupon: () => void;

  // Multi-Store Switch Confirmation
  pendingStoreSwitch: PendingStoreSwitch | null;
  confirmStoreSwitch: () => void;
  cancelStoreSwitch: () => void;

  // Wishlist
  wishlistIds: string[];
  toggleWishlist: (productId: string) => void;
  isWishlisted: (productId: string) => boolean;

  // Previously Ordered Products Tracking
  orderedProductIds: string[];
  isProductOrderedBefore: (productId: string, productName?: string) => boolean;
  markProductAsOrdered: (productId: string, productName?: string) => void;

  // Customer Notifications
  unreadNotificationsCount: number;
  setUnreadNotificationsCount: React.Dispatch<React.SetStateAction<number>>;
  isNotificationsModalOpen: boolean;
  setIsNotificationsModalOpen: (open: boolean) => void;
  refreshNotifications: () => Promise<void>;

  // User & Profile
  user: Profile | null;
  setUser: (user: Profile | null) => void;
  loginAsGuest: (name: string, phone: string) => void;
  registerSangoubAccount: (name: string, phone: string, address?: string) => void;
  logout: () => void;
  showToast: (message: string, type?: 'info' | 'error' | 'warning') => void;
}

const StoreContext = createContext<StoreContextType | null>(null);

const STORAGE_KEYS = {
  CART: 'sangoub_cart_items_v2',
  WISHLIST: 'sangoub_wishlist_ids',
  ORDERED_PRODUCTS: 'sangoub_ordered_products',
  AREA: 'sangoub_selected_area',
  USER: 'sangoub_user_profile',
};

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Navigation SPA State
  const [currentPath, setCurrentPath] = useState<string>(() => window.location.pathname || '/');

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (path: string, options?: { replace?: boolean }) => {
    if (
      path.startsWith('/my-orders') ||
      path.startsWith('/track') ||
      path.startsWith('/checkout') ||
      path.startsWith('/admin') ||
      path.startsWith('/merchant') ||
      path.startsWith('/courier') ||
      path.startsWith('/kitchen')
    ) {
      window.location.assign(path);
      return;
    }
    if (options?.replace) {
      window.history.replaceState({}, '', path);
    } else {
      window.history.pushState({}, '', path);
    }
    window.dispatchEvent(new PopStateEvent('popstate'));
    setCurrentPath(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // 2. Dynamic Service Area (Selected via Map or User Input)
  const [serviceArea, setServiceAreaState] = useState<ServiceArea>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.AREA);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.name) {
          return {
            ...parsed,
            name: cleanDisplayAddress(parsed.name),
          };
        }
      }
    } catch {
      // ignore
    }
    return {
      id: 'default_map',
      name: LAUNCH_CONFIG.serviceAreaLabel,
      deliveryTime: LAUNCH_CONFIG.showEta ? '20-30 دقيقة' : '',
      active: true,
    };
  });

  const availableAreas: readonly ServiceArea[] = [];

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(() => {
    try {
      const raw = localStorage.getItem('sangoub_saved_addresses_guest');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const persistSavedAddressesLocal = useCallback((list: SavedAddress[], uid?: string) => {
    try {
      const key = uid ? `sangoub_saved_addresses:${uid}` : 'sangoub_saved_addresses_guest';
      localStorage.setItem(key, JSON.stringify(list));
    } catch {}
  }, []);

  const setServiceArea = (area: ServiceArea) => {
    setServiceAreaState(area);
    if (user?.id) { try { sessionStorage.removeItem(pendingDeliveryAddressKey); } catch { } }
    try { localStorage.setItem(user?.id ? `${STORAGE_KEYS.AREA}:${user.id}` : STORAGE_KEYS.AREA, JSON.stringify(area)); } catch { }
  };

  const saveDeliveryLocation = async (area: ServiceArea, options?: { title?: string }) => {
    if (!usableDeliveryAddress(area.name)) throw new Error('اكتب اسم الشارع والمنطقة وتفاصيل التوصيل.');
    if (!serviceZonesConfig) throw new Error('تعذر التحقق من تغطية التوصيل. حاول مجددًا.');
    if (serviceZonesConfig.strictMode && area.latitude !== undefined && area.longitude !== undefined) {
      const check = findMatchingServiceZone(area.latitude, area.longitude, serviceZonesConfig);
      if (!check.allowed) {
        throw new Error(serviceZonesConfig.outsideMessage);
      }
    }
    const addrTitle = (options?.title || area.title || 'عنواني').trim() || 'عنواني';
    const coordsObj = area.latitude !== undefined && area.longitude !== undefined
      ? { latitude: area.latitude, longitude: area.longitude }
      : undefined;

    let savedId = `addr-${Date.now()}`;

    if (user && !user.isGuest) {
      const address = {
        fullAddress: area.name, city: area.city || '', details: area.details || '',
        ...(coordsObj ? { coordinates: coordsObj } : {})
      };

      try {
        await supabase.from('profiles').update({
          ministry: area.name.slice(0, 120),
        }).eq('id', user.id);
      } catch (err) {
        console.warn('Supabase address update notice:', err);
      }

      try {
        const { data: rpcRow, error: rpcErr } = await supabase.rpc('save_customer_address', {
          p_address: {
            title: addrTitle,
            fullAddress: area.name,
            city: area.city || '',
            details: area.details || '',
            coordinates: coordsObj || null,
          },
          p_make_default: true,
        });
        if (!rpcErr && rpcRow?.id) {
          savedId = String(rpcRow.id);
        }
      } catch (err) {
        console.warn('save_customer_address notice:', err);
      }

      setUser(previous => previous ? {
        ...previous, ministry: area.name.slice(0, 120), defaultAddress: address,
        coordinates: address.coordinates
      } : previous);
    }

    setSavedAddresses((prev) => {
      const filtered = prev
        .filter((a) => a.fullAddress.trim() !== area.name.trim())
        .map((a) => ({ ...a, isDefault: false }));
      const next: SavedAddress[] = [
        {
          id: savedId,
          title: addrTitle,
          fullAddress: area.name,
          city: area.city || '',
          details: area.details || '',
          latitude: area.latitude,
          longitude: area.longitude,
          isDefault: true,
        },
        ...filtered,
      ];
      persistSavedAddressesLocal(next, user?.id);
      return next;
    });

    if (!user) { try { sessionStorage.setItem(pendingDeliveryAddressKey, JSON.stringify(area)); } catch { } }
    setServiceArea(area);
  };

  const selectSavedAddress = async (addressId: string) => {
    const target = savedAddresses.find((a) => a.id === addressId);
    if (!target) return;

    const updatedList = savedAddresses.map((a) => ({
      ...a,
      isDefault: a.id === addressId,
    }));
    setSavedAddresses(updatedList);
    persistSavedAddressesLocal(updatedList, user?.id);

    setServiceArea(areaFromSavedAddress(target, user?.id));

    if (user && !user.isGuest) {
      try {
        await supabase.from('profiles').update({ ministry: target.fullAddress.slice(0, 120) }).eq('id', user.id);
        await supabase.from('customer_addresses').update({ is_default: false }).eq('customer_id', user.id);
        await supabase.from('customer_addresses').update({ is_default: true }).eq('id', addressId).eq('customer_id', user.id);
      } catch {}
      setUser((prev) =>
        prev
          ? {
              ...prev,
              ministry: target.fullAddress.slice(0, 120),
              defaultAddress: {
                fullAddress: target.fullAddress,
                city: target.city,
                details: target.details,
                coordinates: target.latitude != null && target.longitude != null
                  ? { latitude: target.latitude, longitude: target.longitude }
                  : undefined,
              },
              coordinates: target.latitude != null && target.longitude != null
                ? { latitude: target.latitude, longitude: target.longitude }
                : undefined,
            }
          : prev
      );
    }
  };

  const deleteSavedAddress = async (addressId: string) => {
    const next = savedAddresses.filter((a) => a.id !== addressId);
    setSavedAddresses(next);
    persistSavedAddressesLocal(next, user?.id);
    if (user && !user.isGuest) {
      try {
        await supabase.from('customer_addresses').delete().eq('id', addressId).eq('customer_id', user.id);
      } catch {}
    }
  };

  // 3. Dynamic Admin App Content Controls (Synced with Admin App Content / CategoryManager)
  const [disabledStoreTypes, setDisabledStoreTypes] = useState<string[]>(['PHARM']);
  const [archivedStoreIds, setArchivedStoreIds] = useState<string[]>(() => {
    try {
      const cached = typeof window !== 'undefined' ? localStorage.getItem('sangoub_cached_app_content') : null;
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed?.archivedStoreIds)) return parsed.archivedStoreIds;
      }
    } catch { }
    return [];
  });
  const [disabledCategories, setDisabledCategories] = useState<string[]>([
    'CAT-PHARMACY',
    'pharmacy',
    'صيدلية',
    'أدوية وصيدلية',
    'أدوية',
    'ادوية',
    'مستلزمات طبية',
    'علاج'
  ]);
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, { name_ar?: string; name_en?: string; image?: string; sort_order?: number }>>({});
  const [banners, setBanners] = useState<StoreBanner[]>(() => {
    try {
      const cached = typeof window !== 'undefined' ? localStorage.getItem('sangoub_cached_banners_v2') : null;
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return DEFAULT_SANGOUB_BANNERS;
  });
  const [martBanner, setMartBanner] = useState<MartBannerConfig>(DEFAULT_MART_BANNER);
  const [sliderShowArrows, setSliderShowArrows] = useState(true);
  const [serviceZonesConfig, setServiceZonesConfig] = useState<ServiceZonesConfig | null>(null);
  const [serviceCoverageError, setServiceCoverageError] = useState('');
  const coverageRequest = useRef(0);
  const refreshDeliveryCoverage = useCallback(async () => {
    const request = ++coverageRequest.current;
    setServiceZonesConfig(null);
    setServiceCoverageError('');
    try {
      const { config } = await loadDeliveryCoverage();
      if (request === coverageRequest.current) setServiceZonesConfig(config);
    } catch {
      if (request === coverageRequest.current) setServiceCoverageError('تعذر تحميل تغطية التوصيل.');
    }
  }, []);
  const [homeSections, setHomeSections] = useState<{ type: HomeSection; enabled: boolean }[]>(() => {
    try {
      const cached = typeof window !== 'undefined' ? localStorage.getItem('sangoub_cached_app_content') : null;
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed?.config?.sections) && parsed.config.sections.length > 0) {
          return parsed.config.sections;
        }
      }
    } catch { }
    return defaultCustomerHome.sections;
  });
  const [isLoadingBanners, setIsLoadingBanners] = useState(false);
  const [toast, setToast] = useState<{ message: string; type?: 'info' | 'error' | 'warning' } | null>(null);

  const showToast = useCallback((message: string, type: 'info' | 'error' | 'warning' = 'info') => {
    setToast({ message, type });
    void playAirportChime();
    setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 3500);
  }, []);

  // 3.1 Raw Catalog Products & Stores from Database (Supabase) with Instant Stale-While-Revalidate Caching
  const [rawProducts, setRawProducts] = useState<Product[]>(() => {
    try {
      if (typeof window !== 'undefined') {
        const cached = localStorage.getItem('sangoub_cached_products_v4');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch { }
    return [];
  });
  const [rawStores, setRawStores] = useState<Store[]>(() => {
    try {
      if (typeof window !== 'undefined') {
        const cached = localStorage.getItem('sangoub_cached_stores_v4');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch { }
    return [];
  });
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const p = localStorage.getItem('sangoub_cached_products_v4');
        const s = localStorage.getItem('sangoub_cached_stores_v4');
        if (p && s) return false;
      }
    } catch { }
    return true;
  });
  const [catalogError, setCatalogError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // 3.2 Dynamic Active Stores (Filtered dynamically based on archived status and disabledStoreTypes)
  const stores = useMemo(() => {
    const archivedSet = new Set(archivedStoreIds);
    return rawStores.filter((store) => {
      if (store.archived || archivedSet.has(store.id)) return false;
      // Do NOT filter out closed or busy stores!
      // All stores with status open, busy, or closed must be visible on the platform
      // with their respective status labels (مفتوح الآن, مشغول مؤقتاً, مغلق حالياً).
      const sType = (store.type || '').toLowerCase();
      const sCat = (store.category || '').toLowerCase();
      const sName = (store.name || '').toLowerCase();

      // Check if store matches any disabled store type (e.g. postponed types like PHARM)
      const isStoreTypeDisabled = disabledStoreTypes.some((code) => {
        const c = code.toUpperCase();
        if (c === 'PHARM') {
          return sType.includes('صيدل') || sCat.includes('pharm') || sName.includes('صيدل');
        }
        return false;
      });

      return !isStoreTypeDisabled;
    });
  }, [rawStores, disabledStoreTypes, archivedStoreIds]);

  // 3.3 Dynamic Active Products (Filtered 100% dynamically based on disabledCategories & disabledStoreTypes & active stores)
  const products = useMemo(() => {
    const storeMap = new Map<string, Store>(rawStores.map(s => [s.id, s]));
    const storeNameMap = new Map<string, Store>(rawStores.map(s => [s.name, s]));
    const activeStoreIds = new Set(stores.map((s) => s.id));
    const activeStoreNames = new Set(stores.map((s) => s.name));

    return rawProducts.map((p) => {
      // Enrich product with storeName from rawStores if missing
      const storeObj = p.storeId ? storeMap.get(p.storeId) : (p.storeName ? storeNameMap.get(p.storeName) : undefined);
      const effectiveStoreName = storeObj?.name || p.storeName || (p.storeId === 'a0000000-0000-0000-0000-000000000001' ? 'سنجوب ماركت' : '');
      return {
        ...p,
        ...(offerIsActive(p) ? {} : { badge: undefined, offerTitle: undefined, originalPrice: undefined }),
        storeName: effectiveStoreName,
      };
    }).filter((p) => {
      if (p.archived || !p.inStock) return false;

      // 1. Must belong to an active, enabled store (or Sangoub)
      const isSangoub = p.storeId === 'a0000000-0000-0000-0000-000000000001' || !p.storeId || p.storeName?.includes('سنجوب');
      if (!isSangoub && rawStores.length > 0) {
        const storeMatch = (p.storeId && activeStoreIds.has(p.storeId)) || (p.storeName && activeStoreNames.has(p.storeName));
        if (!storeMatch) return false;
      }

      const pCat = (p.category || '').toLowerCase();
      const pCatId = (p.categoryId || '').toLowerCase();

      // 2. Filter out products from disabled categories (with full Arabic hamza normalization)
      const isCategoryDisabled = disabledCategories.some((term) => {
        const t = term.toLowerCase().replace(/[أإآ]/g, 'ا');
        const pCatNorm = pCat.replace(/[أإآ]/g, 'ا');
        const pCatIdNorm = pCatId.replace(/[أإآ]/g, 'ا');

        return (
          pCatNorm === t ||
          pCatNorm.includes(t) ||
          t.includes(pCatNorm) ||
          pCatIdNorm.includes(t)
        );
      });
      if (isCategoryDisabled) return false;

      // 3. Fallback: If PHARM is in disabledStoreTypes or pharmacy is in disabledCategories, block only real pharmacy items
      if (
        disabledStoreTypes.includes('PHARM') ||
        disabledCategories.some((c) => {
          const norm = c.toLowerCase().replace(/[أإآ]/g, 'ا');
          return norm.includes('صيدل') || norm.includes('pharm') || norm.includes('ادوي');
        })
      ) {
        const pharmTerms = ['صيدل', 'دواء', 'ادوي', 'أدوي', 'علاج', 'طبي', 'pharm'];
        const isPharm = pharmTerms.some((term) => {
          const termNorm = term.replace(/[أإآ]/g, 'ا');
          const catNorm = pCat.replace(/[أإآ]/g, 'ا');
          const pNameNorm = (p.name || '').toLowerCase().replace(/[أإآ]/g, 'ا');
          return catNorm.includes(termNorm) || pNameNorm.includes(termNorm);
        });
        if (isPharm) return false;
      }

      return true;
    });
  }, [rawProducts, rawStores, stores, disabledCategories, disabledStoreTypes]);

  useEffect(() => {
    const boundary = nextOfferBoundary(rawProducts);
    if (boundary === undefined) return;
    const timer = setTimeout(() => setRawProducts(current => [...current]),
      Math.min(Math.max(0, boundary - Date.now()), 2_147_483_647));
    return () => clearTimeout(timer);
  }, [rawProducts]);

  useEffect(() => {
    setIsLoadingCatalog(true);
    setCatalogError('');
    let disposed = false;
    let loading = false;
    let refreshQueued = false;
    let lastCatalogStart = 0;
    let debounce: ReturnType<typeof setTimeout> | undefined;

    // Load from Supabase (Sole Database Source of Truth)
    const loadRealCatalog = async () => {
      if (disposed || loading) return;
      lastCatalogStart = Date.now();
      loading = true;
      try {
        const [sbStores, sbProducts] = await Promise.all([
          getSupabaseStores().catch(() => [] as Store[]),
          getSupabaseProducts().catch(() => [] as Product[]),
        ]);
        if (disposed) return;

        if (sbProducts && sbProducts.length > 0) {
          setRawProducts(sbProducts);
          try {
            // All images are now professional lightweight CDN URLs / public assets (< 400KB total)
            localStorage.setItem('sangoub_cached_products_v4', JSON.stringify(sbProducts));
          } catch (e) {
            try {
              // Graceful fallback for any browser storage quota issues
              const safePayload = sbProducts.map((p) => ({
                ...p,
                imageUrl: p.imageUrl && p.imageUrl.startsWith('data:') ? '' : p.imageUrl
              }));
              localStorage.setItem('sangoub_cached_products_v4', JSON.stringify(safePayload));
            } catch {
              console.warn('[Cache] Storage save skipped:', e);
            }
          }
        }

        if (sbStores && sbStores.length > 0) {
          // Default baseline for platform central store if missing in database
          const sangoubDefault: Store = {
            id: 'a0000000-0000-0000-0000-000000000001',
            name: 'متجر سنجوب إكسبريس المركزي',
            nameEn: 'Sangoub Express Central',
            type: 'سوبرماركت ومستلزمات البيت اليومية',
            category: 'supermarket',
            logo: '/brand/sangoub-market-logo.jpg',
            logoUrl: '/brand/sangoub-market-logo.jpg',
            banner: '/brand/sangoub-market-logo.jpg',
            bannerUrl: '/brand/sangoub-market-logo.jpg',
            status: 'open',
            rating: 5,
            ratingCount: 1250,
            deliveryTime: '15-25 دقيقة',
            minOrder: 20,
            deliveryFee: 10,
            locationInDistrict: 'المركز الرئيسي - سنجوب',
          };

          const enrichedStores: Store[] = sbStores.map((store) => {
            const isSangoub = store.id === sangoubDefault.id;
            const known =
              KNOWN_STORE_ASSETS[store.id] ||
              Object.values(KNOWN_STORE_ASSETS).find(
                (k) =>
                  k.name &&
                  (store.name?.includes(k.name) || k.name.includes(store.name || ''))
              );

            // 1. Choose best logo URL (prioritize http/https uploaded URLs)
            const logoCandidates = [store.logoUrl, store.logo, known?.logoUrl, isSangoub ? sangoubDefault.logoUrl : undefined];
            let resolvedLogo = '';
            for (const c of logoCandidates) {
              if (c && typeof c === 'string' && (c.startsWith('http://') || c.startsWith('https://') || c.startsWith('data:') || c.startsWith('/api/catalog-images'))) {
                resolvedLogo = c;
                break;
              }
            }
            if (!resolvedLogo) {
              for (const c of logoCandidates) {
                if (c && typeof c === 'string' && c.trim().length > 0 && !c.includes('sangoub-market-logo.jpg')) {
                  resolvedLogo = c;
                  break;
                }
              }
            }
            if (!resolvedLogo) {
              resolvedLogo = (isSangoub ? sangoubDefault.logoUrl : known?.logoUrl) || '/brand/sangoub-mark-white-128.png';
            }

            // 2. Choose best banner URL (prioritize http/https uploaded URLs)
            const bannerCandidates = [store.bannerUrl, store.banner, store.imageUrl, known?.bannerUrl, isSangoub ? sangoubDefault.bannerUrl : undefined];
            let resolvedBanner = '';
            for (const c of bannerCandidates) {
              if (c && typeof c === 'string' && (c.startsWith('http://') || c.startsWith('https://') || c.startsWith('data:') || c.startsWith('/api/catalog-images'))) {
                resolvedBanner = c;
                break;
              }
            }
            if (!resolvedBanner) {
              for (const c of bannerCandidates) {
                if (c && typeof c === 'string' && c.trim().length > 0 && !c.includes('sangoub-market-logo.jpg')) {
                  resolvedBanner = c;
                  break;
                }
              }
            }
            if (!resolvedBanner) {
              resolvedBanner = (isSangoub ? sangoubDefault.bannerUrl : known?.bannerUrl) || resolvedLogo || '/brand/sangoub-mark-white-128.png';
            }

            return {
              ...(isSangoub ? sangoubDefault : {}),
              ...store,
              logo: resolvedLogo,
              logoUrl: resolvedLogo,
              banner: resolvedBanner,
              bannerUrl: resolvedBanner,
              imageUrl: resolvedBanner,
            } as Store;
          });

          // Order stores: Central Sangoub store first, followed by all other authentic stores
          // Only the real store with this id leads; no placeholder store is added,
          // and other stores whose names contain "سنجوب" keep their place.
          const sangoubIdx = enrichedStores.findIndex((s) => s.id === sangoubDefault.id);
          let orderedStores: Store[] = [...enrichedStores];
          if (sangoubIdx >= 0) {
            const [sangoubStore] = orderedStores.splice(sangoubIdx, 1);
            orderedStores = [sangoubStore, ...orderedStores];
          }

          setRawStores(orderedStores);
          try {
            localStorage.setItem('sangoub_cached_stores_v4', JSON.stringify(orderedStores));
          } catch { }
        }
      } catch (err) {
        console.warn('[Supabase Catalog] Fetch error:', err);
      } finally {
        loading = false;
        if (!disposed) {
          setIsLoadingCatalog(false);
          if (refreshQueued) {
            refreshQueued = false;
            void loadRealCatalog();
          }
        }
      }
    };

    const refresh = () => {
      if (disposed || debounce !== undefined) return;
      debounce = setTimeout(() => {
        debounce = undefined;
        if (loading) refreshQueued = true;
        else void loadRealCatalog();
      }, 200);
    };
    void loadRealCatalog();

    // Supabase Realtime Subscription (PostgreSQL live updates, zero Firebase)
    const unsubscribe = subscribeToCatalog(
      () => {
        refresh();
        void refreshBanners();
      },
      refresh,
      refresh
    );
    const unobserve = observeAppForeground(() => {
      if (!loading && Date.now() - lastCatalogStart >= 10_000) refresh();
    });

    return () => {
      disposed = true;
      clearTimeout(debounce);
      unobserve();
      unsubscribe();
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  // Dynamic Supermarket Categories (Driven 100% by Admin Dashboard / CategoryManager)
  const supermarketCategories = useMemo(() => {
    return SUPERMARKET_CATEGORY_TEMPLATES
      .filter((cat) => !disabledCategories.includes(cat.code) && !disabledCategories.includes(cat.name_ar))
      .map((cat) => {
        const override = categoryOverrides[cat.code];
        return {
          code: cat.code,
          name_ar: override?.name_ar || cat.name_ar,
          name_en: override?.name_en || cat.name_en,
          image: override?.image || cat.image,
          sort_order: override?.sort_order ?? cat.sort_order ?? 99,
          type_code: cat.type_code
        };
      })
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [categoryOverrides, disabledCategories]);

  // Dynamic Active Store Types (Driven by Admin toggles)
  const activeStoreTypes = useMemo(() => {
    return STORE_TYPES.filter((st) => !disabledStoreTypes.includes(st.code));
  }, [disabledStoreTypes]);

  const refreshBanners = async () => {
    setIsLoadingBanners(true);
    try {
      let data: any = null;
      // 1. Direct Supabase app_content fetch (primary & fastest)
      try {
        const { data: row } = await supabase.from('app_content').select('content').eq('id', true).maybeSingle();
        if (row?.content) {
          data = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
        }
      } catch { }

      // 2. Public server endpoint /api/app-content fallback
      if (!data) {
        try {
          const res = await fetch('/api/app-content', { cache: 'no-store' });
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            data = await res.json();
          }
        } catch { }
      }

      // 3. Local offline cache fallback
      if (!data) {
        try {
          const cached = localStorage.getItem('sangoub_cached_app_content');
          if (cached) data = JSON.parse(cached);
        } catch { }
      }

      if (data) {
        if (data.martBanner) {
          setMartBanner(data.martBanner);
        }
        if (Array.isArray(data.disabledStoreTypes)) {
          setDisabledStoreTypes(data.disabledStoreTypes);
        }
        if (Array.isArray(data.archivedStoreIds)) {
          setArchivedStoreIds(data.archivedStoreIds);
        }
        if (Array.isArray(data.disabledCategories)) {
          setDisabledCategories(data.disabledCategories);
        }
        if (data.categoryOverrides && typeof data.categoryOverrides === 'object') {
          setCategoryOverrides(data.categoryOverrides);
        }
        if (data.config && typeof data.config.showArrows === 'boolean') {
          setSliderShowArrows(data.config.showArrows);
        }
        if (data.config && Array.isArray(data.config.sections) && data.config.sections.length > 0) {
          setHomeSections(data.config.sections);
        }
        const rawSlides = Array.isArray(data.slides) && data.slides.length > 0
          ? data.slides
          : (Array.isArray(data.campaigns) && data.campaigns.length > 0 ? data.campaigns : []);

        const enabledSlides = rawSlides.filter((s: any) => s.enabled !== false);

        if (enabledSlides.length > 0) {
          const mapped: StoreBanner[] = enabledSlides.map((s: any, idx: number) => {
            const hasExplicitText = Boolean(s.title || s.subtitle);
            const isCleanBanner = s.hideOverlay ?? (!hasExplicitText);
            return {
              id: s.id || `campaign-${idx}`,
              title: s.title || '',
              subtitle: s.subtitle || '',
              desc: s.subtitle || '',
              imageUrl: s.imageUrl || s.image || '',
              image: s.imageUrl || s.image || '',
              hideOverlay: isCleanBanner,
              hideButton: s.hideButton ?? isCleanBanner,
              tag: isCleanBanner ? '' : (s.targetType === 'offers' ? 'أقوى العروض 🎁' : s.targetType === 'product' ? 'خصم وتوفير 🏷️' : s.targetType === 'store' ? 'متجر مميز 🏪' : 'عرض خاص'),
              btnText: isCleanBanner ? '' : (s.btnText !== undefined ? s.btnText : (s.targetType === 'offers' ? 'تصفح العروض' : s.targetType === 'product' ? 'اطلب الآن' : 'عرض المزيد')),
              targetType: s.targetType || 'offers',
              targetId: s.targetId || '',
              targetPath: s.targetType === 'offers'
                ? '/offers'
                : s.targetType === 'product'
                  ? `/product/${s.targetId}`
                  : s.targetType === 'store'
                    ? `/stores/${getStoreSlug(s.targetId)}`
                    : s.targetType === 'category'
                      ? `/categories`
                      : (s.targetPath || ''),
              badgeColor: idx % 3 === 0 ? '#FF5900' : idx % 3 === 1 ? '#059669' : '#2563EB',
              bgGradient: idx % 3 === 0
                ? 'linear-gradient(135deg, #131921 0%, #1F2937 100%)'
                : idx % 3 === 1
                  ? 'linear-gradient(135deg, #064E3B 0%, #065F46 100%)'
                  : 'linear-gradient(135deg, #1E1B4B 0%, #2E1065 100%)',
              mascotImg: idx % 2 === 0 ? '/brand/sangoub-logo-256x256.png' : '/brand/capital-talabat-mascot-logo-256x256.png'
            };
          });
          setBanners(mapped);
          try {
            localStorage.setItem('sangoub_cached_banners_v2', JSON.stringify(mapped));
            localStorage.setItem('sangoub_cached_app_content', JSON.stringify(data));
          } catch { }
          if (typeof window !== 'undefined' && 'Image' in window) {
            mapped.forEach((b) => {
              const url = b.imageUrl || b.image;
              if (url) {
                const img = new Image();
                img.src = url;
              }
            });
          }
          setIsLoadingBanners(false);
          return;
        }
      }
      // Fallback to default Sangoub banners if no custom slides
      setBanners(DEFAULT_SANGOUB_BANNERS);
      try {
        localStorage.removeItem('sangoub_cached_banners_v2');
      } catch { }
    } catch {
      setBanners(DEFAULT_SANGOUB_BANNERS);
    } finally {
      setIsLoadingBanners(false);
    }
  };

  useEffect(() => {
    refreshBanners();
    const onFocus = () => refreshBanners();
    const onBannerUpdate = () => refreshBanners();
    window.addEventListener('focus', onFocus);
    window.addEventListener('sangoub_banners_updated', onBannerUpdate);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('sangoub_banners_updated', onBannerUpdate);
    };
  }, []);

  const handleBannerClick = (
    banner: StoreBanner,
    callbacks?: {
      onSelectProduct?: (product: Product) => void;
      onSelectCategory?: (category: string) => void;
      onSelectOffers?: () => void;
    }
  ) => {
    // Pure display banner (no click navigation)
    if (banner.targetType === 'none') {
      return;
    }

    if (banner.targetType === 'offers') {
      if (callbacks?.onSelectOffers) {
        callbacks.onSelectOffers();
      } else {
        navigate('/offers');
      }
      const grid = document.getElementById('products-grid') || document.getElementById('mobile-products-grid');
      if (grid) grid.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    if (banner.targetType === 'product' && banner.targetId) {
      const product = products.find(p => p.id === banner.targetId);
      if (product && callbacks?.onSelectProduct) {
        callbacks.onSelectProduct(product);
        return;
      }
      navigate(`/?product=${encodeURIComponent(banner.targetId)}`);
      return;
    }

    if (banner.targetType === 'store') {
      navigate(banner.targetId ? `/stores/${getStoreSlug(banner.targetId)}` : '/stores');
      return;
    }

    if (banner.targetType === 'category' && banner.targetId && callbacks?.onSelectCategory) {
      callbacks.onSelectCategory(banner.targetId);
      const grid = document.getElementById('products-grid') || document.getElementById('mobile-products-grid');
      if (grid) grid.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    if (banner.targetPath) {
      navigate(banner.targetPath);
      return;
    }
  };

  // 4. Cart State
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CART);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(cartItems));
  }, [cartItems]);

  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [pendingStoreSwitch, setPendingStoreSwitch] = useState<PendingStoreSwitch | null>(null);

  const cartStore = useMemo(() => {
    if (cartItems.length === 0) return null;
    const storeId = cartItems[0]?.product?.storeId;
    return stores.find(s => matchStoreId(s.id, storeId) || s.id === storeId) || null;
  }, [cartItems, stores]);

  const subtotal = useMemo(() => calculateCartSubtotal(cartItems), [cartItems]);
  // Estimate with the zone price the server will charge for this address;
  // checkout still confirms the server's quote before saving the order.
  const deliveryFee = useMemo(() => {
    if (cartItems.length === 0 || !cartStore) return 0;
    const estimate = storeDeliveryEstimate(serviceZonesConfig, cartStore, serviceArea);
    if (estimate && estimate.kind !== 'needs-area') return estimate.fee;
    return typeof cartStore.deliveryFee === 'number' ? cartStore.deliveryFee : 0;
  }, [cartItems.length, cartStore, serviceZonesConfig, serviceArea]);

  const serviceFee = useMemo(() => calculateServiceFee(subtotal), [subtotal]);
  const couponResult = useMemo(() => applyCouponDiscount(subtotal, appliedCoupon), [subtotal, appliedCoupon]);
  const discount = couponResult.discount;
  const total = useMemo(
    () => calculateOrderTotal(subtotal, deliveryFee, discount, 0, serviceFee),
    [subtotal, deliveryFee, discount, serviceFee]
  );

  const addToCart = (
    product: Product,
    quantity = 1,
    selectedOptions: Record<string, string> = {},
    extraPrice = 0
  ) => {
    const computedExtra =
      extraPrice > 0
        ? extraPrice
        : calculateOptionsExtraPrice(product.optionGroups, selectedOptions);
    // 0. Prevent adding products from closed stores
    const productStore = stores.find(s => matchStoreId(s.id, product.storeId) || s.id === product.storeId);
    if (productStore && productStore.status === 'closed') {
      showToast(`عذراً، متجر (${productStore.name || 'المحدد'}) مغلق حالياً ولا يستقبل طلبات جديدة في الوقت الحالي.`, 'warning');
      return;
    }

    // Check if cart already has items from another store
    const currentStoreId = cartItems.length > 0 ? cartItems[0]?.product?.storeId : null;
    if (currentStoreId && !matchStoreId(currentStoreId, product.storeId)) {
      const currentStore = stores.find(s => matchStoreId(s.id, currentStoreId) || s.id === currentStoreId);
      const newStore = stores.find(s => matchStoreId(s.id, product.storeId) || s.id === product.storeId);
      const currentStoreName = currentStore?.name || (currentStoreId.includes('pharmacy') ? 'صيدلية العاصمة المركزية' : currentStoreId.includes('falafel') ? 'فول وفلافل العاصمة' : 'سنجوب ماركت');
      const newStoreName = newStore?.name || (product.storeId.includes('pharmacy') ? 'صيدلية العاصمة المركزية' : product.storeId.includes('falafel') ? 'فول وفلافل العاصمة' : 'سنجوب ماركت');

      setPendingStoreSwitch({
        currentStoreName,
        newStoreName,
        product,
        quantity,
        selectedOptions,
        extraPrice: computedExtra,
      });
      return;
    }

    setCartItems(prev => {
      const existingIndex = prev.findIndex(
        item => item.product.id === product.id && JSON.stringify(item.selectedOptions) === JSON.stringify(selectedOptions)
      );

      if (existingIndex > -1) {
        const next = [...prev];
        next[existingIndex] = {
          ...next[existingIndex],
          quantity: next[existingIndex].quantity + quantity,
          extraPrice: computedExtra,
        };
        return next;
      }

      const newItem: CartItem = {
        id: `cart-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        product,
        quantity,
        selectedOptions,
        extraPrice: computedExtra,
      };
      return [...prev, newItem];
    });
  };

  const confirmStoreSwitch = () => {
    if (!pendingStoreSwitch) return;
    const { product, quantity = 1, selectedOptions = {}, extraPrice = 0 } = pendingStoreSwitch;
    const newItem: CartItem = {
      id: `cart-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      product,
      quantity,
      selectedOptions,
      extraPrice,
    };
    setCartItems([newItem]);
    setPendingStoreSwitch(null);
  };

  const cancelStoreSwitch = () => {
    setPendingStoreSwitch(null);
  };

  const updateQuantity = (itemId: string, delta: number) => {
    setCartItems(prev => {
      return prev
        .map(item => {
          if (item.id === itemId) {
            const nextQty = item.quantity + delta;
            return nextQty > 0 ? { ...item, quantity: nextQty } : null;
          }
          return item;
        })
        .filter((item): item is CartItem => item !== null);
    });
  };

  const removeFromCart = (itemId: string) => {
    setCartItems(prev => prev.filter(item => item.id !== itemId));
  };

  // 4.1 Real-time Active Coupons from Database
  const [activeCoupons, setActiveCoupons] = useState<Coupon[]>([]);

  useEffect(() => {
    let isMounted = true;
    const fetchCoupons = async () => {
      // 1. Try app_content (Unified storage)
      try {
        const { data: row } = await supabase.from('app_content').select('content').eq('id', true).maybeSingle();
        let content: any = row?.content;
        if (typeof content === 'string') {
          try { content = JSON.parse(content); } catch { }
        }
        if (content && Array.isArray(content.coupons) && content.coupons.length > 0) {
          const now = Date.now();
          const valid = content.coupons
            .filter((c: any) => {
              if (c.active === false) return false;
              if (c.startsAt && new Date(c.startsAt).getTime() > now) return false;
              if (c.expiresAt && new Date(c.expiresAt).getTime() <= now) return false;
              if (c.maxUses != null && Number(c.usedCount) >= Number(c.maxUses)) return false;
              return true;
            })
            .map((c: any) => ({
              code: String(c.code).toUpperCase(),
              discountType: c.discountType || 'fixed',
              value: Number(c.value) || 0,
              minOrder: Number(c.minOrder) || 0,
              maxDiscount: c.maxDiscount ? Number(c.maxDiscount) : undefined,
              title: c.title || c.code,
              description: c.description || '',
              scope: c.scope || 'all',
              storeId: c.storeId,
            }));
          if (isMounted && valid.length > 0) {
            setActiveCoupons(valid);
            return;
          }
        }
      } catch { }

      // 2. Direct Supabase query fallback (Cloudflare SPA native)
      try {
        const { data, error } = await supabase
          .from('coupons')
          .select('code, discount_type, value, min_order, title, description, starts_at, expires_at, max_uses, used_count')
          .eq('active', true);

        if (!error && isMounted && data) {
          const now = Date.now();
          const valid = data.filter((c: any) => {
            if (c.starts_at && new Date(c.starts_at).getTime() > now) return false;
            if (c.expires_at && new Date(c.expires_at).getTime() <= now) return false;
            if (c.max_uses != null && Number(c.used_count) >= Number(c.max_uses)) return false;
            return true;
          }).map((c: any) => ({
            code: String(c.code).toUpperCase(),
            discountType: c.discount_type,
            value: Number(c.value),
            minOrder: Number(c.min_order) || 0,
            title: c.title || c.code,
            description: c.description || '',
          }));
          setActiveCoupons(valid);
        }
      } catch { }
    };
    fetchCoupons();
    return () => { isMounted = false; };
  }, []);

  const clearCart = () => {
    setCartItems([]);
    setAppliedCoupon(null);
  };

  const applyCoupon = async (code: string): Promise<{ success: boolean; message: string }> => {
    const clean = code.trim().toUpperCase();
    if (!clean) return { success: false, message: 'يرجى إدخال كود الخصم.' };

    // 1. Check in app_content coupons
    try {
      const { data: row } = await supabase.from('app_content').select('content').eq('id', true).maybeSingle();
      let content: any = row?.content;
      if (typeof content === 'string') {
        try { content = JSON.parse(content); } catch { }
      }
      if (content && Array.isArray(content.coupons)) {
        const found = content.coupons.find((c: any) => String(c.code).toUpperCase() === clean);
        if (found) {
          if (found.active === false) {
            return { success: false, message: 'كود الخصم غير مفعّل حالياً.' };
          }
          const now = Date.now();
          if (found.startsAt && new Date(found.startsAt).getTime() > now) {
            return { success: false, message: 'كود الخصم لم يبدأ بعد.' };
          }
          if (found.expiresAt && new Date(found.expiresAt).getTime() <= now) {
            return { success: false, message: 'عذراً، انتهت صلاحية كود الخصم.' };
          }
          if (found.maxUses != null && Number(found.usedCount || 0) >= Number(found.maxUses)) {
            return { success: false, message: 'تم استنفاد الحد الأقصى لاستخدام كود الخصم.' };
          }
          const minOrder = Number(found.minOrder) || 0;
          if (subtotal < minOrder) {
            return { success: false, message: `الحد الأدنى لتطبيق هذا الكوبون هو ${minOrder} ج.م` };
          }
          if (found.scope === 'store' && found.storeId) {
            const hasStoreItem = cartItems.some(i => i.product.storeId === found.storeId);
            if (!hasStoreItem) {
              return { success: false, message: 'هذا الكود مخصص لمتجر آخر فقط.' };
            }
          }

          let discountAmount = 0;
          if (found.discountType === 'percent') {
            discountAmount = Math.round((subtotal * Number(found.value)) / 100);
            if (found.maxDiscount && discountAmount > Number(found.maxDiscount)) {
              discountAmount = Number(found.maxDiscount);
            }
          } else {
            discountAmount = Math.min(Number(found.value), subtotal);
          }

          const couponObj = {
            code: found.code,
            discountType: found.discountType || 'fixed',
            value: Number(found.value),
            minOrder,
            discountAmount,
            title: found.title || found.code,
            description: found.description || '',
          };
          setAppliedCoupon(couponObj);
          return { success: true, message: `تم تفعيل خصم ${found.discountType === 'percent' ? found.value + '%' : discountAmount + ' ج.م'} بنجاح!` };
        }
      }
    } catch { }

    // 2. Direct Supabase verification fallback
    try {
      const { data, error } = await supabase
        .from('coupons')
        .select('*')
        .eq('code', clean)
        .maybeSingle();

      if (error || !data) {
        return { success: false, message: 'كود الخصم غير موجود أو غير صالح.' };
      }
      if (!data.active) {
        return { success: false, message: 'كود الخصم غير مفعّل حالياً.' };
      }
      const now = Date.now();
      if (data.starts_at && new Date(data.starts_at).getTime() > now) {
        return { success: false, message: 'كود الخصم لم يبدأ بعد.' };
      }
      if (data.expires_at && new Date(data.expires_at).getTime() <= now) {
        return { success: false, message: 'عذراً، انتهت صلاحية كود الخصم.' };
      }
      if (data.max_uses != null && Number(data.used_count) >= Number(data.max_uses)) {
        return { success: false, message: 'تم استنفاد الحد الأقصى لاستخدام كود الخصم.' };
      }
      const minOrder = Number(data.min_order) || 0;
      if (subtotal < minOrder) {
        return { success: false, message: `الحد الأدنى لتطبيق هذا الكوبون هو ${minOrder} ج.م` };
      }

      let discountAmount = 0;
      if (data.discount_type === 'percent') {
        discountAmount = Math.round((subtotal * Number(data.value)) / 100);
      } else {
        discountAmount = Math.min(Number(data.value), subtotal);
      }

      const couponObj = {
        code: data.code,
        discountType: data.discount_type,
        value: Number(data.value),
        minOrder,
        discountAmount,
        title: data.title || data.code,
        description: data.description || '',
      };
      setAppliedCoupon(couponObj);
      return { success: true, message: `تم تفعيل خصم ${data.discount_type === 'percent' ? data.value + '%' : discountAmount + ' ج.م'} بنجاح!` };
    } catch {
      return { success: false, message: 'تعذر التحقق من كود الخصم حالياً.' };
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
  };

  // 5. Wishlist
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.WISHLIST);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.WISHLIST, JSON.stringify(wishlistIds));
  }, [wishlistIds]);

  const toggleWishlist = (productId: string) => {
    setWishlistIds(prev => {
      if (prev.includes(productId)) {
        return prev.filter(id => id !== productId);
      }
      return [...prev, productId];
    });
  };

  const isWishlisted = (productId: string) => wishlistIds.includes(productId);

  // 5.5 Previously Ordered Products
  const [orderedProductIds, setOrderedProductIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ORDERED_PRODUCTS);
      if (saved) return JSON.parse(saved);

      const collected = new Set<string>();
      // Scan last placed order
      const last = localStorage.getItem('sangoub_last_order');
      if (last) {
        const parsed = JSON.parse(last);
        (parsed.items || []).forEach((it: any) => {
          if (it.id) collected.add(it.id);
          if (it.productId) collected.add(it.productId);
          if (it.name) collected.add(it.name.trim());
        });
      }
      // Scan orders history
      const historyStr = localStorage.getItem('sangoub_orders_history');
      if (historyStr) {
        const history = JSON.parse(historyStr);
        (history || []).forEach((ord: any) => {
          (ord.items || []).forEach((it: any) => {
            if (it.id) collected.add(it.id);
            if (it.productId) collected.add(it.productId);
            if (it.name) collected.add(it.name.trim());
          });
        });
      }
      return Array.from(collected);
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ORDERED_PRODUCTS, JSON.stringify(orderedProductIds));
    } catch { }
  }, [orderedProductIds]);

  const markProductAsOrdered = (productId: string, productName?: string) => {
    setOrderedProductIds(prev => {
      const next = new Set(prev);
      if (productId) next.add(productId);
      if (productName) next.add(productName.trim());
      return Array.from(next);
    });
  };

  const isProductOrderedBefore = (productId: string, productName?: string) => {
    if (!productId && !productName) return false;
    return orderedProductIds.some(
      id => (productId && id === productId) || (productName && id === productName.trim())
    );
  };

  // 6. User Profile via Supabase Authentication (Sole Source of Truth)
  const [user, setUser] = useState<Profile | null>(null);

  const savedAddressesStorageKey = user?.id ? `sangoub_saved_addresses:${user.id}` : 'sangoub_saved_addresses_guest';

  useEffect(() => {
    let active = true;
    const loadAddresses = async () => {
      try {
        const rawLocal = localStorage.getItem(savedAddressesStorageKey);
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal);
          if (Array.isArray(parsed) && parsed.length > 0 && active) {
            setSavedAddresses(parsed);
          }
        }
      } catch {}

      if (user?.id && !user.isGuest) {
        try {
          const { data, error } = await supabase
            .from('customer_addresses')
            .select('id, title, full_address, city, details, coordinates, is_default')
            .eq('customer_id', user.id)
            .order('created_at', { ascending: false });
          if (!error && Array.isArray(data) && active) {
            if (data.length > 0) {
              const mapped: SavedAddress[] = data.map((row: any) => ({
                id: String(row.id),
                title: String(row.title || 'عنواني'),
                fullAddress: String(row.full_address || ''),
                city: row.city || '',
                details: row.details || '',
                latitude: row.coordinates?.latitude,
                longitude: row.coordinates?.longitude,
                isDefault: Boolean(row.is_default),
              }));
              const defaultAddress = mapped.find(address => address.isDefault && usableDeliveryAddress(address.fullAddress));
              if (defaultAddress) {
                setServiceAreaState(current => {
                  if (current.title || (current.id !== 'default_map' && current.id !== `account_${user.id}`)) return current;
                  return areaFromSavedAddress(defaultAddress, user.id);
                });
              }
              setSavedAddresses(mapped);
              persistSavedAddressesLocal(mapped, user.id);
              return;
            }
          }
        } catch {}
      }

      if (active) {
        setSavedAddresses((prev) => {
          if (prev.length > 0) return prev;
          const initialAddr = user?.ministry || (serviceArea.id !== 'default_map' ? serviceArea.name : '');
          if (!initialAddr) return prev;
          const seed: SavedAddress[] = [{
            id: `addr-${Date.now()}`,
            title: 'العنوان المعتمد',
            fullAddress: initialAddr,
            city: serviceArea.city || '',
            details: serviceArea.details || '',
            latitude: serviceArea.latitude ?? user?.coordinates?.latitude,
            longitude: serviceArea.longitude ?? user?.coordinates?.longitude,
            isDefault: true,
          }];
          persistSavedAddressesLocal(seed, user?.id);
          return seed;
        });
      }
    };
    void loadAddresses();
    return () => { active = false; };
  }, [user?.id, user?.isGuest, savedAddressesStorageKey, persistSavedAddressesLocal]);

  useEffect(() => {
    let active = true;

    // The server sends the welcome email once per account; this only asks once per page.
    const requestWelcomeEmail = (userId: string) => {
      if (welcomeRequestedFor.has(userId)) return;
      welcomeRequestedFor.add(userId);
      authenticatedApi('/api/customer-emails', { action: 'welcome' }).catch(() => undefined);
    };

    const syncUser = async (sbUser: any) => {
      if (!sbUser) {
        if (active) setUser(null);
        return;
      }

      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', sbUser.id)
          .maybeSingle();

        // Merchant and courier accounts belong in their own portals, not the customer store.
        const portal = prof && (prof.role === 'restaurant' || prof.role === 'courier') ? portalForRole(prof.role) : null;
        if (portal && !Capacitor.isNativePlatform() && !isPasswordRecoveryPending()) {
          window.location.replace(portal.path);
          return;
        }

        if (prof) {
          if (!prof.welcome_email_sent_at && !portal && (prof.role || 'employee') === 'employee') requestWelcomeEmail(sbUser.id);
          if (active) {
            setUser({
              id: sbUser.id,
              fullName: prof.full_name || sbUser.user_metadata?.full_name || 'عميل سنجوب',
              email: prof.email || sbUser.email || '',
              phone: prof.phone || sbUser.phone || sbUser.user_metadata?.phone || '',
              ministry: prof.ministry || '',
              floorNumber: prof.floor_number || '',
              roomNumber: prof.room_number || '',
              walletBalance: Number(prof.wallet_balance) || 0,
              role: 'employee',
              avatarUrl: sbUser.user_metadata?.avatar_removed === true ? '' : prof.avatar_url || sbUser.user_metadata?.avatar_url || sbUser.user_metadata?.picture || '',
              isGuest: false,
            } as Profile);
          }
        } else {
          // If profile row doesn't exist yet, insert into public.profiles
          const newProfile = {
            id: sbUser.id,
            full_name: sbUser.user_metadata?.full_name || sbUser.email?.split('@')[0] || 'عميل سنجوب',
            email: sbUser.email || '',
            phone: sbUser.phone || sbUser.user_metadata?.phone || '',
            role: 'employee',
            wallet_balance: 0,
          };
          await supabase.from('profiles').upsert(newProfile);
          requestWelcomeEmail(sbUser.id);
          if (active) {
            setUser({
              id: sbUser.id,
              fullName: newProfile.full_name,
              email: newProfile.email,
              phone: newProfile.phone,
              ministry: '',
              floorNumber: '',
              roomNumber: '',
              walletBalance: 0,
              role: newProfile.role,
              avatarUrl: sbUser.user_metadata?.avatar_removed === true ? '' : sbUser.user_metadata?.avatar_url || sbUser.user_metadata?.picture || '',
              isGuest: false,
            } as Profile);
          }
        }
      } catch (err) {
        console.warn('Supabase auth sync error:', err);
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (active) syncUser(session?.user || null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (active) {
        if (event === 'SIGNED_OUT') {
          clearCart();
        }
        syncUser(session?.user || null);
      }
    });

    const handleLoggedOutEvent = () => {
      clearCart();
    };
    window.addEventListener('sangoub:logged_out', handleLoggedOutEvent);

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener('sangoub:logged_out', handleLoggedOutEvent);
    };
  }, []);

  const locationAccount = useRef<string | null>(null);
  useEffect(() => {
    if (!user && locationAccount.current === null) return;
    const previousAccount = locationAccount.current;
    locationAccount.current = user?.id || null;
    const address = user?.defaultAddress;
    setServiceAreaState(current => {
      const sameAccount = user && current.id === `account_${user.id}`;
      if (sameAccount && current.title && (address?.fullAddress || user.ministry) === current.name) return current;
      if (sameAccount && current.title && !address?.fullAddress &&
          (!user.ministry || current.name.slice(0, 120) === user.ministry)) return current;
      if (user && !previousAccount && current.id === 'guest_location' && !address?.fullAddress && !user.ministry) {
        return { ...current, id: `account_${user.id}` };
      }
      return user && (address?.fullAddress || user.ministry) ? {
        id: `account_${user.id}`, name: address?.fullAddress || user.ministry || '',
        active: true, deliveryTime: '', city: address?.city || '', details: address?.details || '',
        latitude: (address?.coordinates || user.coordinates)?.latitude,
        longitude: (address?.coordinates || user.coordinates)?.longitude,
      } : { id: 'default_map', name: LAUNCH_CONFIG.serviceAreaLabel, active: true, deliveryTime: '' };
    });
  }, [user?.id, user?.ministry, user?.defaultAddress, user?.coordinates]);

  const loginAsGuest = (name: string, phone: string) => {
    const profile: Profile = {
      id: `usr-${Date.now()}`,
      fullName: name,
      phone,
      email: '',
      walletBalance: 0,
      role: 'employee',
      isGuest: true,
    };
    setUser(profile);
  };

  const registerSangoubAccount = (_name: string, _phone: string, _address?: string) => {
    throw new Error('إنشاء الحساب يتطلب التسجيل بالبريد أو Google وتأكيد الهوية.');
  };

  // Customer In-App Notifications State
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);

  const refreshNotifications = useCallback(async () => {
    // Guests without an account do not have notifications
    if (!user || user.isGuest || !user.id) {
      setUnreadNotificationsCount(0);
      try {
        localStorage.removeItem('sangoub_guest_notifications');
      } catch { }
      return;
    }

    let unreadCount = 0;
    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('is_read', false);
      if (!error && typeof count === 'number') {
        unreadCount = count;
      }
    } catch {
      // silent
    }
    setUnreadNotificationsCount(unreadCount);
  }, [user]);

  useEffect(() => {
    void refreshNotifications();
  }, [refreshNotifications]);

  const logout = async () => {
    try {
      await supabase.auth.signOut({ scope: 'global' }).catch(() => { });
    } catch { }
    try {
      localStorage.removeItem('sangoub_last_phone');
      localStorage.removeItem('sangoub_last_order');
      sessionStorage.clear();
    } catch { }
    setUser(null);
  };

  return (
    <StoreContext.Provider
      value={{
        currentPath,
        navigate,
        products,
        stores,
        categories,
        isLoadingCatalog,
        catalogError,
        searchQuery,
        setSearchQuery,
        banners,
        martBanner,
        disabledStoreTypes,
        disabledCategories,
        categoryOverrides,
        supermarketCategories,
        activeStoreTypes,
        sliderShowArrows,
        homeSections,
        isLoadingBanners,
        refreshBanners,
        handleBannerClick,
        serviceArea,
        setServiceArea,
        saveDeliveryLocation,
        savedAddresses,
        selectSavedAddress,
        deleteSavedAddress,
        availableAreas,
        serviceZonesConfig,
        serviceCoverageError,
        refreshDeliveryCoverage,
        cartItems,
        addToCart,
        updateQuantity,
        removeFromCart,
        clearCart,
        subtotal,
        deliveryFee,
        serviceFee,
        discount,
        total,
        cartStore,
        appliedCoupon,
        activeCoupons,
        applyCoupon,
        removeCoupon,
        pendingStoreSwitch,
        confirmStoreSwitch,
        cancelStoreSwitch,
        wishlistIds,
        toggleWishlist,
        isWishlisted,
        orderedProductIds,
        isProductOrderedBefore,
        markProductAsOrdered,
        user,
        setUser,
        unreadNotificationsCount,
        setUnreadNotificationsCount,
        isNotificationsModalOpen,
        setIsNotificationsModalOpen,
        refreshNotifications,
        loginAsGuest,
        registerSangoubAccount,
        logout,
        showToast,
      }}
    >
      {children}
      {toast && (
        <div
          role="alert"
          aria-live="polite"
          className="fixed bottom-20 sm:bottom-8 left-1/2 -translate-x-1/2 z-[9999] max-w-[92vw] sm:max-w-md w-fit bg-slate-900/95 backdrop-blur-md text-white text-xs font-bold py-2.5 px-4 rounded-2xl shadow-2xl flex items-center gap-2.5 border border-white/10 animate-in fade-in slide-in-from-bottom-3 duration-200 pointer-events-auto"
          dir="rtl"
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${toast.type === 'error' ? 'bg-red-400' : toast.type === 'warning' ? 'bg-amber-400' : 'bg-emerald-400'} animate-pulse`} />
          <span className="leading-relaxed">{toast.message}</span>
        </div>
      )}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};
