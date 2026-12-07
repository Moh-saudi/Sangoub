import { useCallback, useEffect, useRef, useState } from 'react';
import { authenticatedApi } from './authenticatedApi';
import { supabase } from './supabase';

export type VoltPoint = { address: string; latitude?: number; longitude?: number };
export type VoltRequest = {
  id: string; state: string; amount: number | null; description: string;
  pickup: VoltPoint; destination: VoltPoint; courierName: string | null;
  orderId: string | null; orderNumber: string | null; expiresAt: string;
};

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
  owner.current = identity;
  const refresh = useCallback(async () => {
    if (!identity) return;
    const revision = ++version.current;
    try {
      const result = await voltApi(role);
      if (revision === version.current && owner.current === identity) {
        setSnapshot({ identity, requests: result.requests, error: '' });
      }
    } catch (cause) {
      if (revision === version.current && owner.current === identity) {
        setSnapshot(current => ({ identity, requests: current?.identity === identity ? current.requests : [], error: (cause as Error).message }));
      }
    }
  }, [role, identity]);
  useEffect(() => {
    if (!identity) return;
    let busy = false;
    async function update() {
      if (busy || document.hidden) return;
      busy = true;
      try { await refresh(); } finally { busy = false; }
    }
    void update();
    const interval = window.setInterval(update, role === 'admin' ? 12000 : 4000);
    document.addEventListener('visibilitychange', update);
    const channel = role === 'admin' ? null : supabase.channel(`volt:${identity}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'volt_delivery_updates', filter: `recipient_id=eq.${identity}` }, () => { void update(); })
      .subscribe(status => { if (status === 'SUBSCRIBED') void update(); });
    return () => {
      version.current++;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [identity, role, refresh]);
  return { requests: snapshot?.identity === identity ? snapshot?.requests ?? [] : [], error: snapshot?.identity === identity ? snapshot?.error ?? '' : '', refresh };
}
