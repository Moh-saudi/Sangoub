import { supabase, signInWithSupabaseGoogle, signOutFromSupabase, getSupabaseStores, getSupabaseProducts, resolveSupabaseStoreUuid, subscribeToCatalog } from './lib/supabase';
import { useActivePortalOrders } from './lib/useActivePortalOrders';
import { useAutoPrint } from './lib/useAutoPrint';
import { normalizeOrder } from './utils/orderIntegration';
import { withoutTip } from './utils/tipPrivacy';
import { matchStoreId } from './utils/storeAssets';
import { PreparationTasks } from './components/PreparationTasks';
import { LoadingState, ErrorState, EmptyState, ConnectionState } from './components/ui/DataStates';
import { MerchantModal } from './components/ui/MerchantModal';
import { operationsApi } from './lib/operationsApi';
import { uploadCatalogImage } from './lib/catalogImages';
import type { CreateMerchantProductInput } from './components/MerchantCatalogPicker';
import type { UpdateMerchantProductInput } from './components/MerchantProductEditModal';
import { sendOrderStageNotice } from './lib/orderStageNotice';
import { triggerPwaUpdate } from './lib/pwaAutoUpdate';
import { cleanCourierName, cleanCustomerName } from './utils/sanitizeName';
import { BRAND } from './brand';
import { MerchantLoginLayout } from './components/MerchantLoginLayout';
import React, { useEffect, useState, useRef } from "react";
import {
  Store as StoreIcon,
  ChefHat,
  Lock,
  Mail,
  AlertCircle,
  CheckCircle2,
  Phone,
  MessageSquare,
  HelpCircle,
  X,
  LogOut,
  Sparkles,
  ExternalLink,
  RefreshCw,
  Eye,
  EyeOff,
  Flame,
  ArrowRight,
  ChevronDown,
  Check,
  Search,
} from "lucide-react";
import type { Order, Product, Profile, Store } from "./types";
import { RestaurantPortal } from "./components/RestaurantPortal";
import { StaffNotificationBell } from "./components/StaffNotificationBell";
import { OrderSoundToggle } from "./components/OrderSoundToggle";
import { authenticatedApi } from "./lib/authenticatedApi";
import { merchantNotificationSection } from "./utils/merchantNotificationSection";
import { customerMessage } from "./utils/customerMessage";


const SANGOUB_MASCOT = "/assets/sangoub/mascot-cheerful.png";
const SANGOUB_LOGO = "/brand/sangoub-mark-white-128.png";
const SANGOUB_WINK = "/assets/sangoub/mascot-wink.png";

export default function MerchantApp() {
  const [identity, setIdentity] = useState<{ uid: string; email?: string } | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [access, setAccess] = useState<"checking" | "login" | "denied" | "merchant">("checking");
  // The auth effect below runs once per revision, so it reads the live access through a ref.
  const accessRef = useRef(access);
  accessRef.current = access;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Data for Restaurant Portal
  const [stores, setStores] = useState<Store[]>(() => {
    try {
      const cached = localStorage.getItem('sangoub_merchant_cached_stores_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return [];
  });
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const cached = localStorage.getItem('sangoub_merchant_cached_products_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return [];
  });
  const [productsNextCursor, setProductsNextCursor] = useState<string | null>(null);
  const catalogPages = useRef(1);
  const [couriers, setCouriers] = useState<any[]>([]);
  const [connected, setConnected] = useState(true);

  // Help & Support Modal State
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetSent, setResetSent] = useState(false);

  // Store Switcher Custom Dropdown State
  const [isStoreSwitcherOpen, setIsStoreSwitcherOpen] = useState(false);
  const [storeSearchQuery, setStoreSearchQuery] = useState("");
  const [authorityStores, setAuthorityStores] = useState<Store[]>([]);

  const feed = useActivePortalOrders(access === 'merchant' ? (identity?.uid || profile?.id) : undefined, profile?.storeId);
  const printing = useAutoPrint(feed.items, profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined, stores, access === 'merchant' && !feed.loading);
  const [catalogLoading, setCatalogLoading] = useState(() => {
    try {
      const cached = localStorage.getItem('sangoub_merchant_cached_products_v1');
      if (cached && JSON.parse(cached).length > 0) return false;
    } catch { }
    return true;
  });
  const [history, setHistory] = useState<Order[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const historyGeneration = useRef(0);
  const verifiedMerchantId = useRef("");
  useEffect(() => { historyGeneration.current++; setHistory([]); setHistoryCursor(null); setHistoryBusy(false); setHistoryLoaded(false) }, [identity?.uid, profile?.storeId, access]);
  async function loadHistory() {
    if (historyBusy) return;
    const generation = historyGeneration.current;
    setHistoryBusy(true);
    try {
      let loadedHistory: Order[] = [];
      let nextCursor: string | null = null;
      const targetStoreUuid = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
      try {
        const result = await operationsApi('operations', {
          action: 'portal-history',
          ...(targetStoreUuid ? { storeId: targetStoreUuid } : {}),
          ...(historyCursor ? { cursor: historyCursor } : {}),
        });
        if (Array.isArray(result?.items)) {
          loadedHistory = result.items.map((item: any) => normalizeOrder(withoutTip(item)));
        }
        nextCursor = result?.nextCursor ?? null;
      } catch {
        // Fallback to Supabase orders table for history
        const buildHistoryQuery = (withItems: boolean) => {
          let q = supabase
            .from('orders')
            .select(withItems ? '*, order_items(*)' : '*')
            .in('status', ['delivered', 'cancelled'])
            .order('created_at', { ascending: false })
            .limit(100);
          if (targetStoreUuid) {
            q = q.or(`store_id.eq.${targetStoreUuid},store_ids.cs.{${targetStoreUuid}}`);
          }
          return q;
        };
        let { data: sbRows, error: sbErr } = await buildHistoryQuery(true);
        if (sbErr) {
          const retry = await buildHistoryQuery(false);
          sbRows = retry.data;
          sbErr = retry.error;
        }
        if (sbErr) throw sbErr;
        if (Array.isArray(sbRows)) {
          loadedHistory = sbRows
            .map(withoutTip)
            .map((row: any) => normalizeOrder({
              ...row,
              orderNumber: row.order_number || row.orderNumber,
              storeId: row.store_id || row.storeId || '',
              storeIds: Array.isArray(row.store_ids) ? row.store_ids : row.store_id ? [row.store_id] : [],
              customerName: row.customer_name || row.customerName || 'عميل سنجوب',
              customerPhone: row.customer_phone || row.customerPhone || row.phone || '',
              total: Number(row.total_amount ?? row.total ?? 0),
              items: Array.isArray(row.items) && row.items.length > 0 ? row.items : (Array.isArray(row.order_items) ? row.order_items.map((it: any) => ({
                id: it.id || it.product_id || '',
                product: { id: it.product_id || '', name: it.product_name || it.name || 'منتج', price: Number(it.unit_price ?? it.price ?? 0), imageUrl: it.image_url || '', storeId: row.store_id || '', category: it.category || 'عام', inStock: true },
                quantity: Math.max(1, Number(it.quantity ?? it.qty ?? 1)),
              })) : []),
              orderStatus: row.order_status || row.status || 'delivered',
              paymentMethod: row.payment_method || row.paymentMethod || 'cash',
              paymentStatus: row.payment_status || row.paymentStatus || 'paid',
              createdAt: row.created_at || row.createdAt,
            }))
            .filter((o: Order) => {
              if (o.orderStatus !== 'delivered' && o.orderStatus !== 'cancelled') return false;
              if (!profile?.storeId) return true;
              const matchPrimary = o.storeId && (matchStoreId(o.storeId, profile.storeId) || (targetStoreUuid && matchStoreId(o.storeId, targetStoreUuid)));
              const matchMulti = Array.isArray(o.storeIds) && o.storeIds.some((sid: string) => matchStoreId(sid, profile.storeId!) || (targetStoreUuid && matchStoreId(sid, targetStoreUuid)));
              return Boolean(matchPrimary || matchMulti);
            });
        }
      }
      if (generation !== historyGeneration.current) return;
      setHistory((prev) => [...new Map([...prev, ...loadedHistory].map((o) => [o.id, o])).values()]);
      setHistoryCursor(nextCursor);
      setHistoryLoaded(true);
    } catch {
      if (generation === historyGeneration.current) setError('تعذر تحميل السجل؛ أعد المحاولة.');
    } finally {
      if (generation === historyGeneration.current) setHistoryBusy(false);
    }
  }
  useEffect(() => { if (access === 'merchant' && profile?.storeId && !historyLoaded && !historyBusy) { void loadHistory(); } }, [access, profile?.storeId]);
  const refreshMerchant = useRef<() => Promise<void>>(async () => { });
  useEffect(() => {
    let active = true;

    async function checkMerchant(user: any) {
      if (!user) {
        verifiedMerchantId.current = "";
        if (active) {
          setIdentity(null);
          setProfile(null);
          setStores([]);
          setOrders([]);
          setProducts([]);
          setAccess("login");
        }
        return;
      }

      const uid = user.id || user.uid;
      if (verifiedMerchantId.current === uid && accessRef.current === "merchant") {
        setIdentity({ uid, email: user.email } as any);
        return;
      }

      if (active) {
        setIdentity({ uid, email: user.email } as any);
        if (accessRef.current !== "merchant") {
          setAccess("checking");
        }
      }

      try {
        const authority = await operationsApi('operations', { action: 'profile' });
        if (authority.role === 'restaurant' || authority.role === 'admin') {
          const authStoreIds: string[] = Array.isArray(authority.storeIds) && authority.storeIds.length > 0
            ? Array.from(new Set(authority.storeIds.map((id: string) => resolveSupabaseStoreUuid(id)).filter(Boolean)))
            : (authority.storeId ? [resolveSupabaseStoreUuid(authority.storeId)] : []);
          const lastBranchKey = `sangoub_merchant_active_store_${uid}`;
          let savedBranch = '';
          try {
            savedBranch = localStorage.getItem(lastBranchKey) || '';
          } catch { }
          const storeId =
            (savedBranch && authStoreIds.includes(savedBranch) ? savedBranch : authStoreIds[0]) ||
            (authority.role === 'admin' ? 'a0000000-0000-0000-0000-000000000001' : '');

          if (authority.role === 'restaurant' && !storeId) {
            if (active) {
              verifiedMerchantId.current = "";
              setAccess("denied");
              setError("حساب الشريك التجاري قيد الاعتماد وتعيين المتجر من قِبل الإدارة المركزية. يرجى مراجعة إدارة المنظومة لربط متجرك.");
            }
            return;
          }

          if (active) {
            setAuthorityStores(Array.isArray(authority.stores) ? authority.stores : []);
          }

          const { data: prof } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
          if (active) {
            verifiedMerchantId.current = uid;
            setIdentity({ uid, email: user.email || '' } as any);
            setProfile({
              id: uid,
              fullName: prof?.full_name || authority.displayName || (authority.role === 'admin' ? 'مدير المنظومة (معاينة المتجر)' : 'مدير المتجر'),
              email: user.email || '',
              phone: prof?.phone || '',
              role: authority.role === 'admin' ? 'admin' : 'restaurant',
              storeId,
              storeIds: authStoreIds.length > 0 ? authStoreIds : (storeId ? [storeId] : []),
              duty: authority.duty || 'manager',
              walletBalance: 0,
            } as any);
            setAccess("merchant");
            setError("");
          }
          return;
        }

        if (active) {
          verifiedMerchantId.current = "";
          setAccess("denied");
          setError("هذا الحساب غير مسجل كشريك تجاري معتمد في المنظومة. تواصل مع الإدارة لاعتماده.");
        }
      } catch (e: any) {
        if (active) {
          if (verifiedMerchantId.current === uid && accessRef.current === "merchant") {
            // Retain active dashboard if temporary network blip
            return;
          }
          const isNetworkError = !navigator.onLine ||
            e?.message?.includes('Failed to fetch') ||
            e?.message?.includes('NetworkError') ||
            e?.message?.includes('ERR_INTERNET_DISCONNECTED') ||
            String(e).includes('fetch') ||
            String(e).includes('network');

          if (isNetworkError) {
            setError("انقطع الاتصال بالإنترنت. يرجى التحقق من اتصال الشبكة وإعادة المحاولة.");
          } else {
            setAccess("denied");
            setError(customerMessage(e, "تعذر التحقق من صلاحية المتجر."));
          }
        }
      }
    }

    const onOnline = () => {
      if (active) {
        setError("");
        setRevision(r => r + 1);
      }
    };
    window.addEventListener('online', onOnline);

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      if (session?.user) {
        checkMerchant(session.user);
      } else {
        setAccess("login");
      }
    }).catch(() => {
      if (active && accessRef.current !== "merchant") setError("انقطع الاتصال بالإنترنت. يرجى التحقق من اتصال الشبكة.");
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        verifiedMerchantId.current = "";
        setIdentity(null);
        setProfile(null);
        setAccess("login");
        return;
      }
      if ((event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && verifiedMerchantId.current && session?.user?.id === verifiedMerchantId.current) {
        setIdentity({ uid: session.user.id, email: session.user.email });
        return;
      }
      if (session?.user) {
        if (verifiedMerchantId.current === session.user.id && accessRef.current === "merchant") {
          setIdentity({ uid: session.user.id, email: session.user.email });
          return;
        }
        checkMerchant(session.user);
      } else {
        setAccess("login");
      }
    });

    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      subscription.unsubscribe();
    };
  }, [revision]);
  useEffect(() => {
    setOrders([]); setCouriers([]); setConnected(false); setProductsNextCursor(null); catalogPages.current = 1;
    if (!localStorage.getItem('sangoub_merchant_cached_products_v1')) {
      setStores([]);
      setProducts([]);
      setCatalogLoading(true);
    }
    if (access !== 'merchant' || !profile) return; let active = true, inflight = false, lastLoadAt = 0;
    const load = async () => {
      if (inflight) return;
      inflight = true;
      lastLoadAt = Date.now();
      try {
        const currentStoreId = resolveSupabaseStoreUuid(profile.storeId);
        const targetStoreUuid = resolveSupabaseStoreUuid(currentStoreId);

        const [sbStores, sbProducts, sbCouriers] = await Promise.all([
          getSupabaseStores().catch(err => {
            console.warn('Failed to fetch stores from Supabase:', err);
            return [] as Store[];
          }),
          getSupabaseProducts(targetStoreUuid, undefined, { all: true }).catch(err => {
            console.warn('Failed to fetch products from Supabase:', err);
            return [] as Product[];
          }),
          Promise.resolve(supabase.from('profiles').select('id, full_name, phone, avatar_url, vehicle_type, vehicle_plate, courier_status, store_id, off_duty')
            .eq('role', 'courier').eq('store_id', targetStoreUuid).then(r => r.data || [])).catch(() => [])
        ]);

        let catalog: Product[] = [];
        let cursor: string | null = null;
        let fallbackDashboard: any = null;
        if (Array.isArray(sbProducts) && sbProducts.length > 0) {
          catalog = sbProducts;
        } else {
          // Fallback to operationsApi if direct Supabase catalog was empty
          try {
            fallbackDashboard = await operationsApi('operations', { action: 'store-dashboard', storeId: currentStoreId, includeOrders: false });
            if (Array.isArray(fallbackDashboard?.products) && fallbackDashboard.products.length > 0) {
              catalog = fallbackDashboard.products;
              cursor = fallbackDashboard?.productsNextCursor;
            }
          } catch { }
        }
        for (let page = 1; page < catalogPages.current && cursor; page++) {
          try {
            const next = await operationsApi('operations', { action: 'store-products', storeId: currentStoreId, cursor });
            if (Array.isArray(next?.products)) catalog = [...catalog, ...next.products];
            cursor = next?.productsNextCursor;
          } catch { }
        }
        if (active) {
          if (Array.isArray(sbCouriers)) {
            // Direct assignment is scoped to the store's own fleet.
            const isolatedCouriers = sbCouriers.filter((c: any) => {
              const cStore = c.store_id || (c as any).storeId;
              return cStore === currentStoreId || cStore === targetStoreUuid;
            });

            setCouriers(isolatedCouriers.map((c: any) => ({
              id: c.id,
              name: cleanCourierName(c.full_name, c.phone),
              phone: c.phone || '',
              avatarUrl: c.avatar_url,
              vehicleType: c.vehicle_type,
              vehiclePlate: c.vehicle_plate,
              storeId: c.store_id || '',
              courierStatus: c.courier_status || 'active',
              offDuty: c.off_duty === true,
              status: c.off_duty ? 'offline' : c.courier_status === 'active' ? 'available' : 'busy'
            })));
          }
          const rawStores = (Array.isArray(sbStores) && sbStores.length > 0) ? sbStores : (Array.isArray(fallbackDashboard?.stores) && fallbackDashboard.stores.length > 0 ? fallbackDashboard.stores : []);
          const stoppageKey = 'sangoub_store_stoppage_' + currentStoreId;
          let activeStoppage = null;
          try {
            const raw = localStorage.getItem(stoppageKey);
            if (raw) activeStoppage = JSON.parse(raw);
          } catch { }

          const resolvedStores = rawStores.map((s: Store) => {
            const isTarget = s.id === currentStoreId || s.id === (resolveSupabaseStoreUuid(profile.storeId));
            if (isTarget) {
              if (s.status === 'open' && activeStoppage) {
                try { localStorage.removeItem(stoppageKey); } catch { }
              }
              const resolvedStatus = (s.status || (activeStoppage ? 'closed' : 'open')) as Store['status'];
              return {
                ...s,
                commissionRate: s.commissionRate ?? 10,
                status: resolvedStatus,
                ...(resolvedStatus === 'closed' && activeStoppage ? { stoppedAt: activeStoppage.stoppedAt } : {})
              };
            }
            return {
              ...s,
              commissionRate: s.commissionRate ?? 10
            };
          });

          const uniqueProducts = [...new Map(catalog.map((p: Product) => [p.id, p])).values()] as Product[];
          setStores(resolvedStores);
          setProducts(uniqueProducts);
          try {
            localStorage.setItem('sangoub_merchant_cached_stores_v1', JSON.stringify(resolvedStores));
            localStorage.setItem('sangoub_merchant_cached_products_v1', JSON.stringify(uniqueProducts));
          } catch { }
          setProductsNextCursor(cursor);
          setConnected(true);
          setError('');
        }
      } catch (e) {
        if (active) {
          setConnected(true);
          setError('');
        }
      } finally {
        inflight = false;
        if (active) setCatalogLoading(false);
      }
    };
    refreshMerchant.current = load; void load();
    const unsubCatalog = subscribeToCatalog(() => { if (active) void load(); }, () => { if (active) void load(); });
    const onFocusOrVisible = () => { if (active && !document.hidden && Date.now() - lastLoadAt >= 60_000) void load(); };
    const onStoreUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      if (!detail?.storeId && !detail?.targetUuid) return;
      setStores((prev) => {
        const next = prev.map((s) => {
          if (s.id === detail.storeId || s.id === detail.targetUuid) {
            return { ...s, ...(detail.patch || {}) };
          }
          return s;
        });
        try {
          localStorage.setItem('sangoub_merchant_cached_stores_v1', JSON.stringify(next));
        } catch { }
        return next;
      });
    };
    window.addEventListener('sangoub:store_updated', onStoreUpdated);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 180_000);
    return () => {
      active = false;
      clearInterval(timer);
      unsubCatalog();
      window.removeEventListener('sangoub:store_updated', onStoreUpdated);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      refreshMerchant.current = async () => { };
    };
  }, [access, profile?.id, profile?.storeId]);

  // Handle Logout
  async function handleLogout() {
    try {
      await signOutFromSupabase();
    } catch { }
    setIdentity(null);
    setProfile(null);
    setStores([]);
    setOrders([]);
    setProducts([]);
    setAccess("login");
  }

  // Handle Login
  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !password) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanPassword = password;

      const { data, error: sbErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanPassword,
      });
      if (!sbErr && data?.session) {
        setRevision(r => r + 1);
        return;
      }
      if (sbErr) {
        if (sbErr.message?.includes('Invalid login credentials')) {
          setError("البريد الإلكتروني أو كلمة المرور غير صحيحة.");
          return;
        }
        if (sbErr.message?.includes('Email not confirmed')) {
          setError("يرجى تأكيد البريد الإلكتروني أولاً.");
          return;
        }
      }
      setError("بيانات الدخول غير صحيحة. راجع البريد وكلمة المرور.");
    } catch (err: any) {
      setError("بيانات الدخول غير صحيحة. راجع البريد وكلمة المرور.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await signInWithSupabaseGoogle(window.location.origin + '/merchant');
    } catch (err) {
      setError(customerMessage(err, "تعذر الدخول باستخدام Google. حاول مجددًا."));
    } finally {
      setBusy(false);
    }
  }

  // Handle Password Reset
  async function handlePasswordReset(e: React.FormEvent) {
    e.preventDefault();
    if (!resetEmail) return;
    setBusy(true);
    setError("");
    try {
      const { error: sbErr } = await supabase.auth.resetPasswordForEmail(resetEmail.trim(), {
        redirectTo: window.location.origin + '/merchant',
      });
      if (!sbErr) {
        setResetSent(true);
        setNotice(`تم إرسال رابط استعادة كلمة المرور إلى ${resetEmail} بنجاح.`);
        return;
      }
      if (sbErr) throw sbErr;
      setResetSent(true);
      setNotice(`إذا كان البريد مسجلاً، ستصله تعليمات الاستعادة.`);
    } catch (err: any) {
      setError(customerMessage(err, "تعذر إرسال رابط الاستعادة. تأكد من صحة البريد."));
    } finally {
      setBusy(false);
    }
  }

  async function merchantMutation(input: Record<string, any>) {
    setError('');
    const activeStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
    try {
      await operationsApi('operations', { ...(activeStoreId && !input.storeId ? { storeId: activeStoreId } : {}), ...input });
      await Promise.all([refreshMerchant.current(), feed.refresh()]);
    } catch (e) {
      setError(customerMessage(e, 'تعذر حفظ التعديل.'));
      throw e;
    }
  }
  function knownOrder(id: string) {
    const feedItems = Array.isArray(feed?.items) ? feed.items : [];
    return [...feedItems, ...(orders || []), ...(history || [])].find((o) => o.id === id);
  }

  /** Orders split into store tickets move through the server, which keeps each ticket in step with the order. */
  async function advanceStoreStage(id: string, stage: 'preparing' | 'ready') {
    const activeStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
    try {
      await authenticatedApi('/api/operations', { action: 'store-stage', orderId: id, next: stage, ...(activeStoreId ? { storeId: activeStoreId } : {}) });
      sendOrderStageNotice(id);
    } catch (e) {
      // Let the board show the refusal instead of a success toast.
      throw new Error(customerMessage(e, 'تعذر تحديث تجهيز الطلب.'));
    } finally {
      await Promise.all([refreshMerchant.current(), feed.refresh()]);
    }
  }

  async function handleKitchenChange(id: string, _storeId: string, stage: 'preparing' | 'ready') {
    setError('');
    if (knownOrder(id)?.fulfillmentVersion === 2) {
      await advanceStoreStage(id, stage);
      return;
    }
    const { error: sbErr } = await supabase
      .from('orders')
      .update({ status: stage, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (sbErr) {
      // Fall back to operationsApi if direct Supabase update failed
      await merchantMutation({ action: 'legacy-prepare', id, next: stage });
      return;
    }
    // The status is already saved; send the customer (and courier) alert
    // for the new stage. The server sends each stage once.
    sendOrderStageNotice(id);
    const activeStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
    try { await operationsApi('operations', { action: 'legacy-prepare', id, next: stage, ...(activeStoreId ? { storeId: activeStoreId } : {}) }); } catch { }
    await Promise.all([refreshMerchant.current(), feed.refresh()]);
  }

  async function handleAssignCourier(orderId: string, courierId: string, courierName?: string, courierPhone?: string) {
    setError('');
    const courier = couriers.find((c) => c.id === courierId);
    const targetOrder = knownOrder(orderId);
    const splitTickets = targetOrder?.fulfillmentVersion === 2;
    const resolvedName = courierName || courier?.name || 'كابتن توصيل';
    const resolvedPhone = courierPhone || courier?.phone || '';
    const isPlatformFleet = courierId === '__platform__';

    const { error: sbErr } = await supabase
      .from('orders')
      .update({
        ...(isPlatformFleet ? {} : { courier_id: courierId }),
        courier_name: resolvedName,
        courier_phone: resolvedPhone,
        ...(splitTickets ? {} : { status: 'ready' }),
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);

    if (sbErr) {
      await merchantMutation({
        action: 'assign-courier',
        orderId,
        courierId,
        courierName: resolvedName,
        courierPhone: resolvedPhone,
        orderNumber: targetOrder?.orderNumber || '',
        nextStatus: 'ready',
      });
      return;
    }

    if (splitTickets) {
      await advanceStoreStage(orderId, 'ready');
      return;
    }
    sendOrderStageNotice(orderId);
    try {
      await operationsApi('operations', {
        action: 'assign-courier',
        orderId,
        courierId,
        courierName: resolvedName,
        courierPhone: resolvedPhone,
        orderNumber: targetOrder?.orderNumber || '',
        nextStatus: 'ready',
      });
    } catch { }
    await Promise.all([refreshMerchant.current(), feed.refresh()]);
  }
  async function handleUpdateOrderStatus(_id: string, _status: Order['orderStatus']) { setError('حالة التوصيل يحدّثها المندوب، وتجهيز الطلب يتم من أزرار إدارة وتجهيز الطلبات.'); }
  function updateProductsState(updater: (prev: Product[]) => Product[]) {
    setProducts((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem('sangoub_merchant_cached_products_v1', JSON.stringify(next));
      } catch { }
      return next;
    });
  }

  async function handleUpdateProductStock(id: string, inStock: boolean) {
    const previous = products.find((p) => p.id === id);
    updateProductsState((prev) => prev.map((p) => (p.id === id ? { ...p, inStock } : p)));
    try {
      const { error: sbErr } = await supabase.from('products').update({ is_available: inStock }).eq('id', id);
      if (sbErr) throw sbErr;
      const activeStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
      try { await operationsApi('operations', { action: 'set-product-stock', id, inStock, ...(activeStoreId ? { storeId: activeStoreId } : {}) }); } catch { }
    } catch (e) {
      if (previous) {
        updateProductsState((prev) => prev.map((p) => (p.id === id ? previous : p)));
      }
      setError(customerMessage(e, 'تعذر تحديث حالة التوفر.'));
      throw e;
    }
  }

  async function handleUpdateProductInventory(id: string, updates: { stockQuantity?: number; minStockAlert?: number; maxPerOrder?: number; inStock?: boolean }) {
    const previous = products.find((p) => p.id === id);
    updateProductsState((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)));
    try {
      const sbPatch: Record<string, any> = {};
      if (typeof updates.inStock === 'boolean') sbPatch.is_available = updates.inStock;
      if (Object.keys(sbPatch).length > 0) {
        const { error: sbErr } = await supabase.from('products').update(sbPatch).eq('id', id);
        if (sbErr) throw sbErr;
      }
      const activeStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
      try { await operationsApi('operations', { action: 'set-product-inventory', id, ...updates, ...(activeStoreId ? { storeId: activeStoreId } : {}) }); } catch { }
    } catch (e) {
      if (previous) {
        updateProductsState((prev) => prev.map((p) => (p.id === id ? previous : p)));
      }
      setError(customerMessage(e, 'تعذر تحديث بيانات المخزون.'));
      throw e;
    }
  }

  async function handleUpdateProductPrice(id: string, price: number) {
    const previous = products.find((p) => p.id === id);
    // The merchant edits their own price; the database adds the store's
    // percentage to make the app price, read back here.
    updateProductsState((prev) => prev.map((p) => (p.id === id ? { ...p, merchantPrice: price } : p)));
    try {
      const { data: saved, error: sbErr } = await supabase.from('products')
        .update({ merchant_price: price }).eq('id', id).select('price, merchant_price').maybeSingle();
      if (sbErr) throw sbErr;
      if (saved) {
        updateProductsState((prev) => prev.map((p) => (p.id === id
          ? { ...p, price: Number(saved.price), merchantPrice: Number(saved.merchant_price) } : p)));
      }
    } catch (e) {
      if (previous) {
        updateProductsState((prev) => prev.map((p) => (p.id === id ? previous : p)));
      }
      setError(customerMessage(e, 'تعذر تحديث السعر.'));
      throw e;
    }
  }

  async function handleLinkProduct(catalogProductId: string, price: number, existingProductId?: string) {
    await merchantMutation({ action: 'link-catalog-product', catalogProductId, price, ...(existingProductId ? { existingProductId } : {}) });
  }

  async function handleCreateProduct(
    input: CreateMerchantProductInput,
    imageFile?: File | null,
  ): Promise<Product | void> {
    setError('');
    const targetStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
    const result = await operationsApi('operations', {
      action: 'create-merchant-product',
      ...(targetStoreId ? { storeId: targetStoreId } : {}),
      ...input,
    });
    let created: Product | undefined = result?.product;
    if (imageFile && created?.id) {
      const uploaded = await uploadCatalogImage('products', created.id, imageFile);
      await operationsApi('operations', {
        action: 'set-product-image',
        ...(targetStoreId ? { storeId: targetStoreId } : {}),
        id: created.id,
        imageUrl: uploaded.url,
        imageKey: uploaded.key,
      });
      created = { ...created, imageUrl: uploaded.url };
    }
    if (created) {
      updateProductsState((prev) => [
        created!,
        ...prev.filter((p) => p.id !== created!.id),
      ]);
    }
    void refreshMerchant.current();
    return created;
  }

  async function handleUpdateMerchantProduct(
    id: string,
    input: UpdateMerchantProductInput,
  ): Promise<Product | void> {
    setError('');
    const targetStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
    const result = await operationsApi('operations', {
      action: 'update-merchant-product',
      ...(targetStoreId ? { storeId: targetStoreId } : {}),
      id,
      ...input,
    });
    const updated: Product | undefined = result?.product;
    if (!updated) {
      throw new Error('لم يتم تأكيد حفظ التعديلات من الخادم.');
    }
    updateProductsState((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    void refreshMerchant.current();
    return updated;
  }

  async function handleArchiveProduct(id: string, archived: boolean) {
    const previous = products.find((p) => p.id === id);
    updateProductsState((prev) => prev.map((p) => (p.id === id ? { ...p, archived, inStock: !archived } : p)));
    try {
      const { error: sbErr } = await supabase.from('products').update({ archived, is_available: !archived }).eq('id', id);
      if (sbErr) throw sbErr;
      const activeStoreId = profile?.storeId ? resolveSupabaseStoreUuid(profile.storeId) : undefined;
      try { await operationsApi('operations', { action: 'set-product-archived', id, archived, ...(activeStoreId ? { storeId: activeStoreId } : {}) }); } catch { }
    } catch (e) {
      if (previous) {
        updateProductsState((prev) => prev.map((p) => (p.id === id ? previous : p)));
      }
      setError(customerMessage(e, 'تعذر تحديث حالة الأرشفة.'));
      throw e;
    }
  }

  function handleProductUpdated(updated: Product) {
    updateProductsState((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  async function handleUpdateProductImage(id: string, imageUrl: string) {
    const targetProd = products.find((p) => p.id === id);
    updateProductsState((prev) => prev.map((p) => (p.id === id ? { ...p, imageUrl } : p)));
    try {
      await supabase.from('products').update({ image_url: imageUrl }).eq('id', id);
      await supabase.from('catalog_products').update({ image_url: imageUrl }).eq('id', id);
      if (targetProd?.catalogProductId) {
        await supabase.from('catalog_products').update({ image_url: imageUrl }).eq('id', targetProd.catalogProductId);
        await supabase.from('products').update({ image_url: imageUrl }).eq('catalog_product_id', targetProd.catalogProductId);
      }
      if (targetProd?.name) {
        try {
          await supabase.from('master_spu').update({ images: [imageUrl] }).ilike('name_ar', `%${targetProd.name.trim()}%`);
        } catch { }
      }
    } catch (err) {
      console.warn('Supabase product image update error:', err);
    }
  }
  async function handleToggleStoreStatus(storeIdToToggle?: string) {
    const targetStoreId = storeIdToToggle || profile?.storeId || (stores[0]?.id) || '27d12743-8106-4ef0-ba3c-84abefdb75d6';
    const store = stores.find(s => s.id === targetStoreId) || stores[0];
    if (!store) return;

    const nextStatus = store.status === 'open' ? 'closed' : 'open';
    const now = Date.now();
    const targetStoreUuid = resolveSupabaseStoreUuid(targetStoreId);

    // 1. Optimistic UI update in React state
    setStores(prev => prev.map(s => {
      if (s.id === targetStoreId || s.id === store.id) {
        return {
          ...s,
          status: nextStatus,
          stoppedAt: nextStatus === 'closed' ? now : undefined
        };
      }
      return s;
    }));

    // 2. Persist Stoppage in localStorage (active stoppage + history log)
    const stoppageKey = 'sangoub_store_stoppage_' + targetStoreId;
    const historyKey = 'sangoub_store_stoppages_history_' + targetStoreId;
    const globalLogKey = 'sangoub_all_stores_stoppages_log';

    if (nextStatus === 'closed') {
      const activeRecord = {
        storeId: targetStoreId,
        storeName: store.name || 'فول وفلافل العاصمة',
        stoppedAt: now,
        stoppedBy: profile?.fullName || profile?.email || 'مدير المتجر',
        status: 'closed'
      };
      try {
        localStorage.setItem(stoppageKey, JSON.stringify(activeRecord));
        const globalLogs = JSON.parse(localStorage.getItem(globalLogKey) || '[]');
        globalLogs.unshift({ ...activeRecord, id: 'stop_' + now });
        localStorage.setItem(globalLogKey, JSON.stringify(globalLogs.slice(0, 50)));
      } catch { }
    } else {
      // Re-opening: compute duration and record in history
      try {
        const rawActive = localStorage.getItem(stoppageKey);
        if (rawActive) {
          const parsed = JSON.parse(rawActive);
          const durationMs = now - (parsed.stoppedAt || now);
          const durationMinutes = Math.max(1, Math.round(durationMs / 60000));
          const completedRecord = {
            id: 'stop_' + (parsed.stoppedAt || now),
            storeId: targetStoreId,
            storeName: store.name || 'فول وفلافل العاصمة',
            stoppedAt: parsed.stoppedAt || now,
            resumedAt: now,
            durationMs,
            durationMinutes,
            durationLabel: durationMinutes < 60 ? `${durationMinutes} دقيقة` : `${Math.floor(durationMinutes / 60)} ساعة و ${durationMinutes % 60} دقيقة`,
            stoppedBy: parsed.stoppedBy || profile?.fullName || 'مدير المتجر'
          };

          const storeHistory = JSON.parse(localStorage.getItem(historyKey) || '[]');
          storeHistory.unshift(completedRecord);
          localStorage.setItem(historyKey, JSON.stringify(storeHistory.slice(0, 50)));

          // Update global admin log
          const globalLogs = JSON.parse(localStorage.getItem(globalLogKey) || '[]');
          const updatedGlobal = globalLogs.map((log: any) =>
            log.storeId === targetStoreId && log.status === 'closed'
              ? { ...log, ...completedRecord, status: 'completed' }
              : log
          );
          if (!updatedGlobal.some((log: any) => log.id === completedRecord.id)) {
            updatedGlobal.unshift({ ...completedRecord, status: 'completed' });
          }
          localStorage.setItem(globalLogKey, JSON.stringify(updatedGlobal.slice(0, 100)));
          localStorage.removeItem(stoppageKey);
        }
      } catch { }
    }

    // 3. Persist to Supabase stores table
    try {
      await supabase.from('stores').update({
        status: nextStatus,
        updated_at: new Date().toISOString()
      }).eq('id', targetStoreUuid);
    } catch (e) {
      console.warn('Could not update Supabase store status:', e);
    }

    // 4. Send backend mutation gracefully without breaking UI
    try {
      await operationsApi('operations', { action: 'set-store-status', storeId: targetStoreId, status: nextStatus });
    } catch (e) {
      console.warn('Backend set-store-status warning:', e);
    }
  }

  // RENDER: 1. Loading State
  if (access === "checking") {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 text-center font-cairo" dir="rtl">
        <div className="relative mb-4">
          <img src={SANGOUB_MASCOT} alt="سنجوب" className="w-24 h-24 object-contain" />
        </div>
        {error ? (
          <div className="max-w-md w-full p-5 bg-white border border-amber-200 shadow-md rounded-2xl text-slate-800 space-y-3">
            <div className="w-10 h-10 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <AlertCircle size={22} />
            </div>
            <p className="text-xs font-bold text-slate-700">{error}</p>
            <button
              type="button"
              onClick={() => { setError(''); setRevision(r => r + 1); }}
              className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs"
            >
              إعادة المحاولة الآن
            </button>
          </div>
        ) : (
          <>
            <h2 className="text-base font-bold text-slate-800">جارٍ التحقق من صلاحيات بوابة الشركاء…</h2>
            <p className="text-xs text-slate-500 mt-1">سنجوب يجهز لك لوحة المتجر وإدارة الطلبات والمنتجات</p>
          </>
        )}
      </div>
    );
  }

  // RENDER: 2. Denied Access State (Customer logged into merchant portal)
  if (access === "denied") {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4 text-center font-cairo" dir="rtl">
        <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
          <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle size={32} />
          </div>
          <h2 className="text-lg font-black text-slate-900">حساب غير مصرح له كتاجر</h2>
          {error && <p role="alert" className="text-rose-600 font-bold text-xs">{error}</p>}
          <p className="text-xs text-slate-600 leading-relaxed">
            الحساب الحالي ({identity?.email || 'المسجل'}) غير مرتبط بصلاحية متجر شريك.
            هذه البوابة مخصصة حصرياً للتجار والشركاء التجاريين المعتمدين في سنجوب.
          </p>
          <div className="pt-2 flex flex-col gap-2">
            <button
              onClick={handleLogout}
              className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              تسجيل الخروج والتبديل لحساب التاجر
            </button>
            <a
              href="/"
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors text-center"
            >
              العودة للمتجر الرئيسي
            </a>
          </div>
        </div>
      </div>
    );
  }

  // RENDER: 3. Logged-in Merchant Portal
  if (access === "merchant" && profile) {
    const safeStores = Array.isArray(stores) && stores.length > 0 ? stores : [];
    const allowedStoreIds = Array.isArray(profile.storeIds) && profile.storeIds.length > 0
      ? profile.storeIds
      : (profile.storeId ? [profile.storeId] : []);
    const accessibleStores: Store[] = profile.role === 'admin'
      ? safeStores
      : (() => {
          const matched = safeStores.filter((s) => allowedStoreIds.some((id) => matchStoreId(s.id, id) || s.id === id));
          if (matched.length > 0) return matched;
          return authorityStores.filter((s) => allowedStoreIds.some((id) => matchStoreId(s.id, id) || s.id === id));
        })();
    const fallbackStore = {
      id: profile.storeId || 'store_default',
      name: 'بوابة الشريك والتاجر',
      status: 'open',
      category: 'supermarket',
    } as unknown as Store;
    const userStore = accessibleStores.find((s) => matchStoreId(s.id, profile?.storeId) || s.id === profile?.storeId) || accessibleStores[0] || fallbackStore;
    const canSwitchStores = (profile.role === 'admin' && safeStores.length > 0) || accessibleStores.length > 1;
    const dutyDisplayLabel = (() => {
      switch (profile.duty) {
        case 'cashier': return 'كاشير';
        case 'accountant': return 'محاسب الفرع';
        case 'preparer':
        case 'kitchen': return 'مسؤول التحضير';
        default: return accessibleStores.length > 1 ? 'مدير الفروع' : 'مدير المتجر';
      }
    })();
    const activeItems = Array.isArray(feed?.items) ? feed.items : [];

    return (
      <div className="merchant-portal min-h-screen flex flex-col bg-[#F8FAFC] font-['Tajawal',sans-serif]" dir="rtl">
        {/* Top Operational Header (DESIGN.md Operate Mode) */}
        <header className="bg-slate-900 text-white sticky top-0 z-40 border-b border-slate-800">
          <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-6 h-14 flex items-center justify-between gap-3">
            {/* Store & Mascot Info */}
            <div className="flex items-center gap-2.5 min-w-0">
              {canSwitchStores ? (
                <div className="relative">
                  {/* Interactive Store Switcher Button */}
                  <button
                    type="button"
                    onClick={() => setIsStoreSwitcherOpen((prev) => !prev)}
                    className="h-9 flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 hover:border-orange-500/60 rounded-xl px-2.5 text-xs font-bold transition-colors cursor-pointer group"
                    title="تبديل الفرع لإدارة طلباته وقائمته"
                  >
                    <div className="w-6 h-6 rounded-lg bg-white border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center p-0.5">
                      {((userStore?.id && typeof localStorage !== 'undefined' && localStorage.getItem(`sangoub_custom_logo_${userStore.id}`)) || userStore?.logoUrl || userStore?.logo) ? (
                        <img
                          src={(userStore?.id && typeof localStorage !== 'undefined' && localStorage.getItem(`sangoub_custom_logo_${userStore.id}`)) || userStore?.logoUrl || userStore?.logo}
                          alt=""
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <StoreIcon size={14} className="text-[#FF5900]" />
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 min-w-0 text-right">
                      <span className="truncate max-w-[140px] sm:max-w-[210px] text-slate-100 text-xs">
                        {userStore?.name || 'اختر المتجر'}
                      </span>
                      <span className="text-[10px] text-amber-300 bg-amber-500/15 border border-amber-400/25 px-1.5 py-0.5 rounded-md font-bold hidden sm:inline">
                        {profile.role === 'admin' ? 'المدير' : `${accessibleStores.length} فروع`}
                      </span>
                    </div>

                    <span
                      className={`w-2 h-2 rounded-full shrink-0 transition-colors ${userStore?.status === 'open'
                        ? 'bg-emerald-400'
                        : userStore?.status === 'busy'
                    ? 'bg-amber-400'
                    : 'bg-rose-400'
                        }`}
                    />

                    <ChevronDown
                      size={14}
                      className={`text-slate-400 group-hover:text-white transition-transform duration-200 shrink-0 ${isStoreSwitcherOpen ? 'rotate-180 text-white' : ''
                        }`}
                    />
                  </button>

                  {/* Dropdown Floating Panel */}
                  {isStoreSwitcherOpen && (
                    <>
                      {/* Backdrop */}
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => {
                          setIsStoreSwitcherOpen(false);
                          setStoreSearchQuery('');
                        }}
                      />

                      <div className="absolute top-full right-0 mt-1.5 z-50 w-72 sm:w-80 bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 text-right">
                        {/* Dropdown Header & Search */}
                        <div className="p-2 border-b border-slate-800 bg-slate-950/70 space-y-1.5">
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[10px] font-bold text-slate-400">
                              {profile.role === 'admin' ? 'قائمة الشركاء والمتاجر' : 'فروعك ومتاجرك المعتمدة'}
                            </span>
                            <span className="text-[9px] text-amber-400 bg-amber-500/15 border border-amber-400/20 px-1.5 py-0.2 rounded font-mono font-bold">
                              {accessibleStores.length} {accessibleStores.length === 2 ? 'فرعان' : 'متجر'}
                            </span>
                          </div>

                          {accessibleStores.length > 3 && (
                            <div className="relative">
                              <Search size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                value={storeSearchQuery}
                                onChange={(e) => setStoreSearchQuery(e.target.value)}
                                placeholder="بحث سريع باسم المتجر..."
                                className="w-full h-7 pl-2 pr-7 text-[10px] sm:text-[11px] bg-slate-800 border border-slate-700 rounded-md text-white placeholder-slate-400 focus:outline-none focus:border-amber-500"
                                onClick={(e) => e.stopPropagation()}
                                autoFocus
                              />
                            </div>
                          )}
                        </div>

                        {/* Stores List */}
                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/60 p-1">
                          {accessibleStores
                            .filter((s) => {
                              if (!storeSearchQuery.trim()) return true;
                              const q = storeSearchQuery.toLowerCase();
                              return (
                                s.name?.toLowerCase().includes(q) ||
                                s.locationInDistrict?.toLowerCase().includes(q) ||
                                s.category?.toLowerCase().includes(q)
                              );
                            })
                            .map((s) => {
                              const isSelected = s.id === userStore.id;
                              const logo = (s.id && typeof localStorage !== 'undefined' && localStorage.getItem(`sangoub_custom_logo_${s.id}`)) || s.logoUrl || s.logo;
                              const isCentral = s.id === 'a0000000-0000-0000-0000-000000000001';

                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => {
                                    const nextStoreId = resolveSupabaseStoreUuid(s.id);
                                    try {
                                      localStorage.setItem(`sangoub_merchant_active_store_${profile.id}`, nextStoreId);
                                      localStorage.removeItem('sangoub_merchant_cached_products_v1');
                                    } catch { }
                                    setProducts([]);
                                    setCatalogLoading(true);
                                    setProfile(prev => prev ? { ...prev, storeId: nextStoreId } : null);
                                    setIsStoreSwitcherOpen(false);
                                    setStoreSearchQuery('');
                                  }}
                                  className={`w-full p-2 rounded-lg flex items-center justify-between gap-2.5 transition-colors cursor-pointer text-right ${isSelected
                                    ? 'bg-amber-500/15 border border-amber-500/40 text-amber-200'
                                    : 'hover:bg-slate-800 text-slate-200'
                                    }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-8 h-8 rounded-lg bg-white border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center p-0.5 shadow-2xs">
                                      {logo && (logo.startsWith('http') || logo.startsWith('data:') || logo.startsWith('/')) ? (
                                        <img src={logo} alt="" className="w-full h-full object-contain" />
                                      ) : (
                                        <span className="text-sm">🏪</span>
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-bold truncate">{s.name}</span>
                                        {isCentral && (
                                          <span className="text-[8px] bg-amber-500 text-slate-950 font-black px-1 rounded">
                                            المركزي
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                                        <span className="truncate">
                                          {s.locationInDistrict ? s.locationInDistrict.replace(/^الحي الحكومي - /g, '') : (s.category || 'متجر')}
                                        </span>
                                        <span className="flex items-center gap-1">
                                            <span className={`w-1.5 h-1.5 rounded-full ${s.status === 'open' ? 'bg-emerald-400' : s.status === 'busy' ? 'bg-amber-400' : 'bg-rose-400'}`} />
                                            <span className={s.status === 'open' ? 'text-emerald-400' : s.status === 'busy' ? 'text-amber-400' : 'text-rose-400'}>
                                              {s.status === 'open' ? 'مفتوح' : s.status === 'busy' ? 'مشغول' : 'مغلق'}
                                            </span>
                                          </span>
                                      </div>
                                    </div>
                                  </div>

                                  {isSelected && (
                                    <Check size={14} className="text-amber-400 shrink-0 font-bold" />
                                  )}
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-white border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center p-0.5 shadow-2xs">
                    {((userStore?.id && typeof localStorage !== 'undefined' && localStorage.getItem(`sangoub_custom_logo_${userStore.id}`)) || userStore?.logoUrl || userStore?.logo) ? (
                      <img
                        src={(userStore?.id && typeof localStorage !== 'undefined' && localStorage.getItem(`sangoub_custom_logo_${userStore.id}`)) || userStore?.logoUrl || userStore?.logo}
                        alt=""
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs">🏪</span>
                    )}
                  </div>
                  <h1 className="text-xs sm:text-sm font-black text-white truncate">{userStore?.name || "بوابة الشريك والتاجر"}</h1>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 transition-colors ${userStore?.status === 'open'
                      ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)] animate-pulse'
                      : userStore?.status === 'busy'
                  ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]'
                  : 'bg-rose-400'
                      }`}
                  />
                </div>
              )}

              <p className="text-xs text-slate-300 truncate hidden md:block">
                {profile.fullName || profile.email} {profile.duty ? `• ${dutyDisplayLabel}` : ""}
              </p>
            </div>

            {/* Actions: Live Sync / Update Badge + Support + Logout */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void triggerPwaUpdate()}
                className={`h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border transition-colors cursor-pointer ${!feed.online
                  ? "bg-rose-500/15 text-rose-200 border-rose-500/30 hover:bg-rose-500/25"
                  : feed.live
                    ? "bg-emerald-500/15 text-emerald-200 border-emerald-500/30 hover:bg-emerald-500/25"
                    : "bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700"
                  }`}
                title="تحديث المنظومة: اضغط للتحقق الفوري وتنزيل أحدث نسخة"
              >
                <RefreshCw size={13} className={feed.live ? "text-emerald-400" : !feed.online ? "text-rose-400" : "text-amber-400"} />
                <span className="text-xs font-bold hidden md:inline">
                  {feed.live ? "محدّث لحظياً" : "تحديث"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsHelpOpen(true)}
                className="h-9 inline-flex items-center gap-1.5 px-3 bg-[#FF5900] hover:bg-[#b83f00] text-white text-xs font-extrabold rounded-xl transition-colors cursor-pointer"
              >
                <img src={SANGOUB_WINK} alt="سنجوب" className="w-4 h-4 object-contain" />
                <span className="hidden sm:inline">دعم الشركاء</span>
              </button>

              <OrderSoundToggle kind="merchant" />

              <StaffNotificationBell
                userId={identity?.uid}
                onOpen={row => {
                  window.history.pushState({}, "", `/merchant/${merchantNotificationSection(row)}${location.search}`);
                  window.dispatchEvent(new PopStateEvent("popstate"));
                }}
              />

              <button
                type="button"
                onClick={handleLogout}
                title="تسجيل الخروج"
                aria-label="تسجيل الخروج"
                className="h-9 w-9 inline-flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>

        {/* Main Portal Body */}
        <main className="flex-1 w-full max-w-[1600px] mx-auto p-3 sm:p-5 lg:p-6">
          {(error || feed.error) && !userStore && (
            <ErrorState message={error || feed.error} retry={() => { void refreshMerchant.current(); void feed.refresh(); }} />
          )}
          {!userStore && (catalogLoading || feed.loading) && (
            <LoadingState message="جارٍ تحميل المتجر والطلبات…" />
          )}
          {!catalogLoading && !userStore && !error && (
            <EmptyState message="لم يُربط حسابك بمتجر تشغيل متاح؛ تواصل مع الإدارة." />
          )}
          {userStore && (
            <RestaurantPortal
              preparationContent={activeItems.some(o => o.fulfillmentVersion === 2) ? <PreparationTasks orders={activeItems.filter(o => o.fulfillmentVersion === 2)} storeId={profile.storeId!} online={feed.online && !feed.error} refresh={feed.refresh} /> : undefined}
              currentProfile={profile}
              stores={accessibleStores}
              products={Array.isArray(products) ? products : []}
              orders={[...new Map([...(history || []), ...activeItems.map(normalizeOrder)].map(o => [o.id, o])).values()]}
              couriers={couriers}
              connected={connected && feed.online && !feed.error}
              feedOnline={feed.online}
              feedLive={feed.live}
              feedUpdatedAt={feed.updatedAt}
              ordersReady={!feed.loading && !feed.error}
              historyBusy={historyBusy}
              historyLoaded={historyLoaded}
              historyCursor={Boolean(historyCursor)}
              historyCount={history.length}
              onLoadHistory={() => void loadHistory()}
              onKitchenChange={handleKitchenChange}
              onAssignCourier={handleAssignCourier}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onUpdateProductStock={handleUpdateProductStock}
              onUpdateProductInventory={handleUpdateProductInventory}
              onUpdateProductPrice={handleUpdateProductPrice}
              productsNextCursor={productsNextCursor}
              productsLoading={catalogLoading}
              onLoadMoreProducts={() => { if (catalogLoading) return; catalogPages.current++; setCatalogLoading(true); void refreshMerchant.current(); }}
              onLinkProduct={handleLinkProduct}
              onCreateProduct={handleCreateProduct}
              onUpdateProductDetails={handleUpdateMerchantProduct}
              onArchiveProduct={handleArchiveProduct}
              onUpdateProductImage={handleUpdateProductImage}
              onProductUpdate={handleProductUpdated}
              onToggleStoreStatus={handleToggleStoreStatus}
              onRefreshProducts={() => void refreshMerchant.current()}
            />
          )}
        </main>

        {/* Compact Operate Footer */}
        <footer className="bg-white border-t border-slate-200 mt-auto">
          <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="font-['Cairo'] font-extrabold text-slate-900">بوابة شركاء سنجوب</span>
              {userStore && (
                <>
                  <span className="text-slate-300">•</span>
                  <span className="font-bold text-slate-700">{userStore.name}</span>
                </>
              )}
              <span className="text-slate-300 hidden sm:inline">•</span>
              <span className="hidden sm:inline text-slate-500">
                {feed.online ? 'الاتصال بالخدمة نشط' : 'وضع عدم الاتصال'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsHelpOpen(true)}
                className="text-slate-700 hover:text-[#FF5900] font-bold transition-colors cursor-pointer"
              >
                مركز مساعدة الشركاء
              </button>
              <span className="text-slate-300">•</span>
              <span className="text-slate-500">© 2026 سنجوب</span>
            </div>
          </div>
        </footer>

        {/* Tickets that did not reach the printer */}
        {printing.problems.length > 0 && (
          <div role="alert" className="fixed bottom-4 inset-x-4 sm:start-auto sm:end-4 sm:w-96 z-50 bg-white border border-rose-300 rounded-2xl p-4 shadow-lg">
            <p className="text-sm font-extrabold text-rose-800">فيه ورق ما اتطبعش</p>
            <ul className="mt-1 space-y-1 text-xs font-bold text-slate-700">
              {printing.problems.map((problem) => <li key={problem.key}>{problem.text}</li>)}
            </ul>
            <button type="button" onClick={printing.retry}
              className="mt-3 h-10 px-4 bg-orange-600 hover:bg-orange-700 text-white text-sm font-extrabold rounded-xl cursor-pointer">
              اطبع تاني
            </button>
          </div>
        )}

        {/* Partner Support Modal */}
        {isHelpOpen && <SangoubHelpModal onClose={() => setIsHelpOpen(false)} />}
      </div>
    );
  }

  // RENDER: 4. Dedicated Merchant Login Screen
  return (
    <>
      <MerchantLoginLayout onSupport={() => setIsHelpOpen(true)}>
        <div className="merchant-entry-form space-y-4">
          {error && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-bold animate-fadeIn">
              <AlertCircle size={16} className="shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center gap-2 font-bold animate-fadeIn">
              <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          <div className="p-3 bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs leading-relaxed">
            <strong>بوابة مخصصة لطاقم المتجر المعتمد:</strong> يتم إنشاء حسابات التجار وتعيين الصلاحيات من خلال إدارة سنجوب أو مدير المتجر حصراً.
          </div>
          <form onSubmit={handleLogin} className="space-y-4" aria-label="دخول التاجر">
            <div>
              <label htmlFor="merchant-email" className="block text-slate-700 font-bold mb-1.5 flex items-center gap-1.5">
                <Mail size={14} className="text-slate-400" />
                <span>البريد الإلكتروني المعتمد للتاجر *</span>
              </label>
              <input
                id="merchant-email"
                autoComplete="username"
                type="email"
                required
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="partner@sangoub.com"
                className="w-full h-11 px-3.5 border border-slate-300 rounded-xl text-xs bg-slate-50/50 focus:bg-white focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition-all text-slate-800"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="merchant-password" className="text-slate-700 font-bold flex items-center gap-1.5">
                  <Lock size={14} className="text-slate-400" />
                  <span>كلمة المرور *</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    setIsResetOpen(true);
                  }}
                  className="text-[11px] text-orange-600 hover:text-orange-700 font-bold cursor-pointer hover:underline"
                >
                  نسيت كلمة المرور؟
                </button>
              </div>
              <div className="relative">
                <input
                  id="merchant-password"
                  autoComplete="current-password"
                  type={showPassword ? "text" : "password"}
                  required
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full h-11 pr-3.5 pl-11 border border-slate-300 rounded-xl text-xs bg-slate-50/50 focus:bg-white focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition-all text-slate-800"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-black text-xs rounded-xl shadow-md hover:shadow-orange-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {busy ? (
                <>
                  <RefreshCw size={15} className="animate-spin" />
                  <span>جارٍ التحقق والدخول…</span>
                </>
              ) : (
                <>
                  <span>دخول التاجر</span>
                  <ArrowRight size={15} className="rotate-180" />
                </>
              )}
            </button>
          </form>

          <p className="merchant-entry-join">ليس لديك حساب تاجر؟ <button type="button" onClick={() => setIsHelpOpen(true)}>انضم الآن</button></p>
        </div>
      </MerchantLoginLayout>

      {/* Cheerful Help Modal */}
      {isHelpOpen && <SangoubHelpModal onClose={() => setIsHelpOpen(false)} />}

      {/* Password Reset Modal */}
      {isResetOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-fadeIn text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <Lock size={15} className="text-orange-600" />
                <span>استعادة كلمة المرور</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsResetOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-slate-600 leading-relaxed">
              أدخل بريدك الإلكتروني المعتمد بالمتجر، وسنرسل لك رابطاً مباشراً لتعيين كلمة مرور جديدة:
            </p>

            <form onSubmit={handlePasswordReset} className="space-y-3">
              <input
                type="email"
                required
                dir="ltr"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="partner@sangoub.com"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-xs"
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsResetOpen(false)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {busy ? "جارٍ الإرسال…" : "إرسال رابط التعيين"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Cheerful Sangoub Mascot Partner Support Modal
 */
function SangoubHelpModal({ onClose }: { onClose: () => void }) {
  const whatsappUrl = `${BRAND.supportUrl}?text=${encodeURIComponent(
    "مرحباً فريق عمليات سنجوب، أنا تاجر شريك وأحتاج مساعدة فنية في بوابة المتجر والطلبات."
  )}`;

  return (
    <MerchantModal
      onClose={onClose}
      title="دعم شركاء سنجوب"
      subtitle="تواصل مباشر مع غرفة العمليات وإرشادات إدارة الطلبات"
      icon={<img src={SANGOUB_MASCOT} alt="سنجوب" className="w-6 h-6 object-contain" />}
      size="lg"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="h-9 px-5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer"
        >
          حسناً، فهمت
        </button>
      }
    >
      <div className="space-y-4">
        {/* Quick Direct Channels */}
        <div className="space-y-2">
          <h4 className="font-bold text-slate-800 text-xs">قنوات التواصل الفوري مع غرفة العمليات:</h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* WhatsApp Support Button */}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-950 font-bold transition-all group"
            >
              <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <MessageSquare size={17} />
              </div>
              <div>
                <span className="block text-xs font-black text-emerald-900">واتساب العمليات</span>
                <span className="block text-[10px] text-emerald-700" dir="ltr">{BRAND.supportPhonePrimary}</span>
              </div>
            </a>

            {/* Direct Hotline */}
            <a
              href={`tel:${BRAND.supportPhonePrimaryIntl}`}
              className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 font-bold transition-all group"
            >
              <div className="w-9 h-9 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Phone size={17} />
              </div>
              <div>
                <span className="block text-xs font-black text-amber-900">اتصال مباشر بالدعم</span>
                <span className="block text-[10px] text-amber-700" dir="ltr">{BRAND.supportPhonePrimary}</span>
              </div>
            </a>

            {/* Secondary Phone / WhatsApp */}
            <a
              href={BRAND.supportUrlSecondary}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/70 hover:bg-emerald-100 border border-emerald-200 text-emerald-950 font-bold transition-all group"
            >
              <div className="w-9 h-9 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <MessageSquare size={17} />
              </div>
              <div>
                <span className="block text-xs font-black text-emerald-900">واتساب وهاتف إضافي</span>
                <span className="block text-[10px] text-emerald-700" dir="ltr">{BRAND.supportPhoneSecondary}</span>
              </div>
            </a>

            {/* Official Email */}
            <a
              href={`mailto:${BRAND.supportEmail}`}
              className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 font-bold transition-all group"
            >
              <div className="w-9 h-9 rounded-lg bg-slate-800 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Mail size={17} />
              </div>
              <div>
                <span className="block text-xs font-black text-slate-900">البريد الرسمي</span>
                <span className="block text-[10px] text-slate-600 font-mono" dir="ltr">{BRAND.supportEmail}</span>
              </div>
            </a>
          </div>
        </div>

        {/* Quick FAQ Checklist */}
        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 space-y-2.5">
          <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
            <HelpCircle size={14} className="text-orange-600" />
            <span>إرشادات سريعة لإدارة وتجهيز الطلبات:</span>
          </h4>

          <div className="space-y-1.5 text-[11px] text-slate-600">
            <div className="flex items-start gap-2">
              <span className="w-4 h-4 rounded-full bg-orange-100 text-orange-800 flex items-center justify-center shrink-0 font-bold text-[10px] mt-0.5">
                1
              </span>
              <p><strong>استلام الطلبات:</strong> يظهر إشعار صوتي فوري في الشاشة عند طلب العميل، انقر "قبول وبدء التجهيز".</p>
            </div>

            <div className="flex items-start gap-2">
              <span className="w-4 h-4 rounded-full bg-orange-100 text-orange-800 flex items-center justify-center shrink-0 font-bold text-[10px] mt-0.5">
                2
              </span>
              <p><strong>جاهزية الوجبة:</strong> فور تغليف الطعام ووضعه في علب الحفظ الحراري، انقر "تم التجهيز" ليستلمها المندوب.</p>
            </div>

            <div className="flex items-start gap-2">
              <span className="w-4 h-4 rounded-full bg-orange-100 text-orange-800 flex items-center justify-center shrink-0 font-bold text-[10px] mt-0.5">
                3
              </span>
              <p><strong>نفاد صنف أو تعديل السعر:</strong> من تبويب "قائمة الطعام" يمكنك إيقاف أي صنف نفد بنقرة زر دون إغلاق المتجر.</p>
            </div>
          </div>
        </div>
      </div>
    </MerchantModal>
  );
}
