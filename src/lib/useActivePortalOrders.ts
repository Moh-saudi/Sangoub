import { useCallback, useEffect, useRef, useState } from 'react';
import { operationsApi } from './operationsApi';
import { supabase, resolveSupabaseStoreUuid } from './supabase';
import { playAirportChime } from '../utils/audioAlerts';
import { matchStoreId } from '../utils/storeAssets';

function mapSupabaseOrder(row: any) {
  const items = Array.isArray(row.items)
    ? row.items
    : typeof row.items === 'string'
      ? (() => { try { return JSON.parse(row.items); } catch { return []; } })()
      : [];
  const status = row.order_status || row.status || 'received';
  return {
    id: row.id,
    orderNumber: row.order_number || row.orderNumber || String(row.id || '').slice(-6).toUpperCase(),
    storeId: row.store_id || row.storeId || '',
    storeIds: Array.isArray(row.store_ids) ? row.store_ids : row.store_id ? [row.store_id] : [],
    storeName: row.store_name || row.storeName || '',
    customerId: row.customer_id || row.user_id || '',
    customerName: row.customer_name || row.customerName || 'عميل سنجوب',
    customerPhone: row.customer_phone || row.customerPhone || row.phone || '',
    address: row.address || row.delivery_address || '',
    notes: row.notes || '',
    items,
    subtotal: Number(row.subtotal ?? row.total ?? 0),
    deliveryFee: Number(row.delivery_fee ?? row.deliveryFee ?? 0),
    serviceFee: Number(row.service_fee ?? row.serviceFee ?? 0),
    total: Number(row.total ?? 0),
    paymentMethod: row.payment_method || row.paymentMethod || 'cash',
    paymentStatus: row.payment_status || row.paymentStatus || 'pending',
    orderStatus: status,
    restaurantStatus: row.restaurant_status || (status === 'received' || status === 'pending' ? 'pending' : status),
    courierId: row.courier_id || row.courierId || undefined,
    courierName: row.courier_name || row.courierName || undefined,
    courierPhone: row.courier_phone || row.courierPhone || undefined,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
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
      liveConnected = false;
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
            loadedItems = result.items;
          }
          if (active) setTruncated(result?.truncated === true);
        } catch (apiErr: any) {
          apiFailed = true;
          if (apiErr?.status === 403) throw apiErr;
        }

        // Fallback / Supplement from Supabase `orders` table when operationsApi returns empty or fails
        if (loadedItems.length === 0) {
          let sbQuery = supabase
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(80);
          if (uid && !storeId) {
            sbQuery = sbQuery.eq('courier_id', uid);
          }
          const { data: sbRows, error: sbErr } = await sbQuery;
          if (!sbErr && Array.isArray(sbRows)) {
            const mapped = sbRows.map(mapSupabaseOrder).filter((o) => {
              if (o.orderStatus === 'delivered' || o.orderStatus === 'cancelled') return false;
              if (!storeId) return true;
              const matchPrimary = o.storeId && (matchStoreId(o.storeId, storeId) || (targetStoreUuid && matchStoreId(o.storeId, targetStoreUuid)));
              const matchMulti = Array.isArray(o.storeIds) && o.storeIds.some((sid: string) => matchStoreId(sid, storeId) || (targetStoreUuid && matchStoreId(sid, targetStoreUuid)));
              return Boolean(matchPrimary || matchMulti);
            });
            loadedItems = mapped;
          } else if (apiFailed) {
            throw sbErr || new Error('supabase_orders_unavailable');
          }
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
        void playAirportChime();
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
      if (!document.hidden) void load();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', reconnect);
    document.addEventListener('visibilitychange', visible);
    // Auto-refresh active portal orders every 8 seconds for responsive merchant dispatch
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine) void load();
    }, 8000);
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
