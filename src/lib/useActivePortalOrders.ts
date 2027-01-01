import { useCallback, useEffect, useRef, useState } from 'react';
import { operationsApi } from './operationsApi';
import { supabase, resolveSupabaseStoreUuid } from './supabase';
import { matchStoreId } from '../utils/storeAssets';
import { printAgent } from './printAgent';
import { withoutTip } from '../utils/tipPrivacy';

function mapSupabaseOrder(row: any) {
  const rawItems = Array.isArray(row.items) && row.items.length > 0
    ? row.items
    : Array.isArray(row.order_items)
      ? row.order_items.map((it: any) => ({
          id: it.id || it.product_id || String(Math.random()),
          product: {
            id: it.product_id || it.id || '',
            name: it.product_name || it.name || 'منتج',
            price: Number(it.unit_price ?? it.price ?? 0),
            imageUrl: it.image_url || it.product?.imageUrl || '',
            storeId: row.store_id || '',
            category: it.category || 'عام',
            inStock: true,
          },
          quantity: Math.max(1, Number(it.quantity ?? it.qty ?? 1)),
          price: Number(it.unit_price ?? it.price ?? 0),
        }))
      : typeof row.items === 'string'
        ? (() => { try { return JSON.parse(row.items); } catch { return []; } })()
        : [];
  const status = row.order_status || row.status || 'received';
  const totalVal = Number(row.total_amount ?? row.total ?? 0);
  return {
    id: row.id,
    orderNumber: row.order_number || row.orderNumber || String(row.id || '').slice(-6).toUpperCase(),
    storeId: row.store_id || row.storeId || '',
    storeIds: Array.isArray(row.store_ids) ? row.store_ids : row.store_id ? [row.store_id] : [],
    storeName: row.store_name || row.storeName || '',
    customerId: row.customer_id || row.user_id || '',
    customerName: row.customer_name || row.customerName || 'عميل سنجوب',
    profileName: row.customer_name || row.profile_name || row.customerName || 'عميل سنجوب',
    customerPhone: row.customer_phone || row.customerPhone || row.phone || '',
    phone: row.customer_phone || row.phone || '',
    address: row.address || row.delivery_address || '',
    deliveryAddress: row.delivery_address || row.address || '',
    notes: row.notes || '',
    items: rawItems,
    subtotal: Number(row.subtotal ?? totalVal),
    deliveryFee: Number(row.delivery_fee ?? row.deliveryFee ?? 0),
    serviceFee: Number(row.service_fee ?? row.serviceFee ?? 0),
    discount: Number(row.discount ?? 0),
    couponCode: row.coupon_code || row.couponCode || undefined,
    storeSnapshots: Array.isArray(row.store_snapshots) ? row.store_snapshots : undefined,
    total: totalVal,
    paymentMethod: row.payment_method || row.paymentMethod || 'cash',
    paymentStatus: row.payment_status || row.paymentStatus || 'pending',
    orderStatus: status,
    restaurantStatus: row.restaurant_status || (status === 'received' || status === 'pending' ? 'pending' : status),
    courierId: row.courier_id || row.courierId || undefined,
    courierName: row.courier_name || row.courierName || undefined,
    courierPhone: row.courier_phone || row.courierPhone || undefined,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || undefined,
  };
}

export function useActivePortalOrders(uid: string | undefined, storeId?: string) {
  const [items, setItems] = useState<any[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [live, setLive] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [updatedAt, setUpdatedAt] = useState(''),
    [truncated, setTruncated] = useState(false);
  const refresher = useRef<() => Promise<void>>(async () => {});
  const refresh = useCallback(() => refresher.current(), []);
  useEffect(() => {
    setItems([]);
    setUpdatedAt('');
    setError('');
    setLoading(!!uid);
    setLive(false);
    if (!uid) return;
    let active = true,
      inflight = false,
      again = false,
      liveConnected = false,
      lastLoadedAt = 0;
    let queued: ReturnType<typeof setTimeout> | undefined;
    const targetStoreUuid = storeId ? resolveSupabaseStoreUuid(storeId) : undefined;
    const load = async () => {
      if (!active || !uid) return;
      if (inflight) {
        again = true;
        return;
      }
      inflight = true;
      try {
        let loadedItems: any[] = [];
        let apiFailed = false;
        try {
          const result = await operationsApi('operations', {
            action: 'portal-active',
            ...(targetStoreUuid ? { storeId: targetStoreUuid } : storeId ? { storeId } : {}),
            ...(uid && !storeId ? { courierId: uid } : {})
          });
          if (Array.isArray(result?.items)) {
            loadedItems = storeId ? result.items.map(withoutTip) : result.items;
          }
          if (active) setTruncated(result?.truncated === true);
        } catch (apiErr: any) {
          apiFailed = true;
          if (apiErr?.status === 403) console.warn('[useActivePortalOrders] /api/operations returned 403, falling back to Supabase:', apiErr);
        }

        // Always supplement from Supabase `orders` table so orders without fulfillment tickets still show
        const runOrdersQuery = async (withItems: boolean) => {
          let q = supabase
            .from('orders')
            .select(withItems ? '*, order_items(*)' : '*')
            .not('status', 'in', '(delivered,cancelled)')
            .order('created_at', { ascending: false })
            .limit(200);
          if (uid && !storeId) {
            q = q.eq('courier_id', uid);
          } else if (targetStoreUuid) {
            q = q.or(`store_id.eq.${targetStoreUuid},store_ids.cs.{${targetStoreUuid}}`);
          }
          return q;
        };
        let { data: sbRows, error: sbErr } = await runOrdersQuery(true);
        if (sbErr) {
          const retry = await runOrdersQuery(false);
          sbRows = retry.data;
          sbErr = retry.error;
        }
        if (!sbErr && Array.isArray(sbRows)) {
          const mapped = sbRows.map((row: any) => mapSupabaseOrder(storeId ? withoutTip(row) : row)).filter((o) => {
            if (o.orderStatus === 'delivered' || o.orderStatus === 'cancelled') return false;
            if (!storeId) return true;
            const matchPrimary = o.storeId && (matchStoreId(o.storeId, storeId) || (targetStoreUuid && matchStoreId(o.storeId, targetStoreUuid)));
            const matchMulti = Array.isArray(o.storeIds) && o.storeIds.some((sid: string) => matchStoreId(sid, storeId) || (targetStoreUuid && matchStoreId(sid, targetStoreUuid)));
            return Boolean(matchPrimary || matchMulti);
          });
          const merged = new Map<string, any>();
          for (const item of mapped) merged.set(item.id, item);
          for (const item of loadedItems) {
            const existing = merged.get(item.id);
            merged.set(item.id, existing ? { ...existing, ...item, items: item.items?.length ? item.items : existing.items, total: item.total || existing.total } : item);
          }
          loadedItems = Array.from(merged.values());
        } else if (apiFailed && loadedItems.length === 0) {
          throw sbErr || new Error('supabase_orders_unavailable');
        }

        if (active) {
          setItems(loadedItems);
          setError('');
          setUpdatedAt(new Date().toISOString());
        }
      } catch (e) {
        if (active) {
          const status = (e as any).status;
          setItems([]);
          setError(status === 403 ? 'تغيرت صلاحياتك؛ أعد تسجيل الدخول.' : 'تعذر تحديث المهام. البيانات السابقة ليست مؤكدة؛ أعد المحاولة.');
        }
      } finally {
        inflight = false;
        lastLoadedAt = Date.now();
        if (active) {
          setLoading(false);
          if (again) {
            again = false;
            queued = setTimeout(() => void load(), 100);
          }
        }
      }
    };
    refresher.current = load;
    void load();
    const filter = targetStoreUuid ? `store_id=eq.${targetStoreUuid}` : (uid ? `courier_id=eq.${uid}` : undefined);
    const channelTopic = `portal-orders-${targetStoreUuid || storeId || uid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const channel = supabase.channel(channelTopic)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', ...(filter ? { filter } : {}) }, () => {
        if (!active) return;
        liveConnected = true;
        setLive(true);
        clearTimeout(queued);
        queued = setTimeout(() => void load(), 100);
      })
      .subscribe(status => {
        if (!active) return;
        liveConnected = status === 'SUBSCRIBED';
        setLive(liveConnected);
      });
    const reconnect = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) void load();else setLive(false);
    };
    const visible = () => {
      if (!document.hidden && Date.now() - lastLoadedAt >= 15_000) void load();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', reconnect);
    document.addEventListener('visibilitychange', visible);
    // Safety-net polling: light when Realtime is subscribed, faster only if Realtime is disconnected
    const timer = setInterval(() => {
      // Sangoub Printer works hidden in the tray: its orders must keep coming.
      if ((document.hidden && !printAgent()) || !navigator.onLine) return;
      const minAge = liveConnected ? 60_000 : 15_000;
      if (Date.now() - lastLoadedAt >= minAge) void load();
    }, 15_000);
    return () => {
      active = false;
      void supabase.removeChannel(channel);
      clearInterval(timer);
      clearTimeout(queued);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', reconnect);
      document.removeEventListener('visibilitychange', visible);
      refresher.current = async () => {};
    };
  }, [uid, storeId]);
  return {
    items: Array.isArray(items) ? items : [],
    loading,
    error,
    live,
    online,
    updatedAt,
    truncated,
    refresh
  };
}
