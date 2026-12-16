import { useCallback, useEffect, useRef, useState } from 'react';
import { authenticatedApi } from './authenticatedApi';
import { apiUrl } from './apiUrl';
import { supabase } from './supabase';
import { calculateOsmRoute, type RouteResult } from '../services/osmRouting';

export type VoltPoint = { address: string; latitude?: number; longitude?: number };
export type VoltRequest = {
  id: string; state: string; amount: number | null; description: string;
  pickup: VoltPoint; destination: VoltPoint; courierName: string | null;
  courierId?: string | null;
  orderId: string | null; orderNumber: string | null; expiresAt: string;
};

export type VoltNearbyCourier = {
  id: string;
  latitude: number;
  longitude: number;
  vehicleType: 'motorcycle' | 'car' | 'bicycle';
  distanceMeters: number;
  etaMinutes: number;
};

export type VoltRouteMetrics = {
  distanceMeters: number;
  distanceLabel: string;
  durationSeconds: number;
  durationMinutes: number;
  durationLabel: string;
  polyline: [number, number][];
  isFallback: boolean;
};

export function formatVoltRouteMetrics(route: RouteResult): VoltRouteMetrics {
  const distanceMeters = Math.max(0, Math.round(route.distanceMeters));
  const distanceLabel =
    distanceMeters < 1000
      ? `${distanceMeters} م`
      : `${(distanceMeters / 1000).toFixed(1)} كم`;
  const durationSeconds = Math.max(60, Math.round(route.durationSeconds));
  const durationMinutes = Math.max(2, Math.ceil(durationSeconds / 60));
  const durationLabel =
    durationMinutes >= 3 && durationMinutes <= 10
      ? `${durationMinutes} دقائق`
      : `${durationMinutes} دقيقة`;
  return {
    distanceMeters,
    distanceLabel,
    durationSeconds,
    durationMinutes,
    durationLabel,
    polyline: route.polyline,
    isFallback: route.isFallback,
  };
}

export const voltStages: Record<string, string> = {
  requested: 'بانتظار عرض المندوب', declined: 'اعتذر المندوب', quoted: 'وصل عرض السعر',
  expired: 'انتهت المهلة', cart: 'في السلة', awaiting_payment: 'بانتظار إتمام الدفع',
  ready: 'جاهز للاستلام', with_courier: 'مع المندوب', delivered: 'تم التسليم', cancelled: 'ملغى',
};

export const voltMoney = (amount: number) => new Intl.NumberFormat('ar-EG', {
  style: 'currency', currency: 'EGP', maximumFractionDigits: 2,
}).format(amount);

export function voltApi(action: string, fields: Record<string, unknown> = {}) {
  return authenticatedApi('/api/operations', { ...fields, action: `volt-${action}` });
}

export function useVoltRequests(role: 'customer' | 'courier' | 'admin', identity: string | undefined) {
  const [snapshot, setSnapshot] = useState<{ identity: string; requests: VoltRequest[]; error: string }>();
  const version = useRef(0);
  const owner = useRef(identity);
  const authBlocked = useRef(false);
  owner.current = identity;
  const refresh = useCallback(async () => {
    if (!identity) return;
    authBlocked.current = false;
    const revision = ++version.current;
    try {
      const result = await voltApi(role);
      if (revision === version.current && owner.current === identity) {
        setSnapshot({ identity, requests: result.requests, error: '' });
      }
    } catch (cause) {
      const status = (cause as { status?: number })?.status;
      if (status === 401 || status === 403) {
        authBlocked.current = true;
      }
      if (revision === version.current && owner.current === identity) {
        setSnapshot(current => ({ identity, requests: current?.identity === identity ? current.requests : [], error: (cause as Error).message }));
      }
    }
  }, [role, identity]);
  useEffect(() => {
    if (!identity) return;
    authBlocked.current = false;
    let busy = false;
    let interval = 0;
    let liveConnected = false;
    let lastLoadedAt = 0;
    async function update() {
      if (authBlocked.current || busy || document.hidden) return;
      busy = true;
      try {
        await refresh();
      } finally {
        busy = false;
        lastLoadedAt = Date.now();
        if (authBlocked.current && interval) {
          window.clearInterval(interval);
          interval = 0;
        }
      }
    }
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastLoadedAt >= 10_000) void update();
    };
    void update();
    const pollStep = role === 'admin' ? 30_000 : 12_000;
    interval = window.setInterval(() => {
      if (authBlocked.current || busy || document.hidden) return;
      const minAge = role !== 'admin' && liveConnected ? 30_000 : pollStep;
      if (Date.now() - lastLoadedAt >= minAge) void update();
    }, pollStep);
    document.addEventListener('visibilitychange', onVisible);
    const channel = role === 'admin' ? null : supabase.channel(`volt:${identity}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'volt_delivery_updates', filter: `recipient_id=eq.${identity}` }, () => { void update(); })
      .subscribe(status => {
        liveConnected = status === 'SUBSCRIBED';
        if (liveConnected) void update();
      });
    return () => {
      version.current++;
      if (interval) window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [identity, role, refresh]);
  return { requests: snapshot?.identity === identity ? snapshot?.requests ?? [] : [], error: snapshot?.identity === identity ? snapshot?.error ?? '' : '', refresh };
}

export function useVoltRoute(pickup?: VoltPoint | null, destination?: VoltPoint | null) {
  const [metrics, setMetrics] = useState<VoltRouteMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const pLat = pickup?.latitude;
  const pLng = pickup?.longitude;
  const dLat = destination?.latitude;
  const dLng = destination?.longitude;

  useEffect(() => {
    if (
      !Number.isFinite(pLat) ||
      !Number.isFinite(pLng) ||
      !Number.isFinite(dLat) ||
      !Number.isFinite(dLng) ||
      (pLat === dLat && pLng === dLng)
    ) {
      setMetrics(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    calculateOsmRoute(
      { latitude: pLat!, longitude: pLng! },
      { latitude: dLat!, longitude: dLng! },
      { signal: controller.signal }
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setMetrics(formatVoltRouteMetrics(res));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMetrics(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [pLat, pLng, dLat, dLng]);

  return { metrics, loading };
}

export function useVoltNearbyCouriers(
  center: { latitude: number; longitude: number } | null,
  enabled: boolean
) {
  const [couriers, setCouriers] = useState<VoltNearbyCourier[]>([]);
  const [dispatchEnabled, setDispatchEnabled] = useState(true);
  const [loading, setLoading] = useState(false);

  const cLat = center?.latitude;
  const cLng = center?.longitude;

  useEffect(() => {
    if (!enabled || !Number.isFinite(cLat) || !Number.isFinite(cLng)) {
      setCouriers([]);
      setLoading(false);
      return;
    }

    let active = true;
    let inFlight = false;
    let loadedOnce = false;

    const load = async () => {
      if (!active || inFlight || document.hidden) return;
      inFlight = true;
      if (!loadedOnce) setLoading(true);
      try {
        const res = await voltApi('nearby-preview', {
          latitude: cLat,
          longitude: cLng,
        });
        if (!active) return;
        setCouriers(Array.isArray(res?.couriers) ? res.couriers : []);
        setDispatchEnabled(res?.dispatchEnabled !== false);
        loadedOnce = true;
      } catch {
        if (!active) return;
        setCouriers([]);
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    };

    void load();
    const timer = window.setInterval(load, 30_000);
    const onVisibility = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, cLat, cLng]);

  return { couriers, dispatchEnabled, loading };
}

export interface VoltNearbySummary {
  count: number;
  nearestEtaMinutes: number | null;
  dispatchEnabled: boolean;
}

/**
 * For signed-out visitors: how many couriers are near a point and roughly how
 * soon the nearest arrives, without their positions.
 */
export function useVoltNearbySummary(
  center: { latitude: number; longitude: number } | null,
  enabled: boolean
) {
  const [summary, setSummary] = useState<VoltNearbySummary | null>(null);
  const cLat = center?.latitude;
  const cLng = center?.longitude;

  useEffect(() => {
    if (!enabled || !Number.isFinite(cLat) || !Number.isFinite(cLng)) {
      setSummary(null);
      return;
    }
    let active = true;
    const load = async () => {
      if (!active || document.hidden) return;
      try {
        const response = await fetch(apiUrl('/api/operations'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'volt-nearby-summary', latitude: cLat, longitude: cLng }),
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) return;
        const result = await response.json();
        if (active && typeof result?.count === 'number') {
          setSummary({
            count: result.count,
            nearestEtaMinutes: typeof result.nearestEtaMinutes === 'number' ? result.nearestEtaMinutes : null,
            dispatchEnabled: result.dispatchEnabled !== false,
          });
        }
      } catch {
        // Keep the last summary; the next tick retries.
      }
    };
    void load();
    const timer = window.setInterval(load, 45_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [enabled, cLat, cLng]);

  return summary;
}
