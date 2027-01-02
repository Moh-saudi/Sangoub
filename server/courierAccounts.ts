import { AdminError } from './adminRequest.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { readServiceZonesConfig } from '../src/utils/serviceZones.ts';

/**
 * The account between Sangoub and each independent courier. Every delivered
 * trip is recorded once by the database (courier_ledger, kind 'trip'):
 * positive amounts are owed to the courier, negative ones are cash the
 * courier holds for Sangoub. Admins record settlements that move the
 * balance back toward zero.
 */

type Client = ReturnType<typeof supabaseAdminClient>;

const money = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100;

export interface CourierAccountSettings {
  commissionPercent: number;
  cashLimit: number;
}

export async function courierAccountSettings(client: Client): Promise<CourierAccountSettings> {
  const { data } = await client.from('delivery_service_coverage').select('config').eq('id', true).maybeSingle();
  const pricing = readServiceZonesConfig(data?.config)?.pricing;
  return {
    commissionPercent: pricing?.courierCommissionPercent ?? 0,
    cashLimit: pricing?.courierCashLimit ?? 0,
  };
}

/** The couriers who have a percentage of their own; the others follow the general one. */
async function ownCommissions(client: Client): Promise<Map<string, number>> {
  const { data, error } = await client.from('courier_commissions').select('courier_id,percent');
  if (error) throw new AdminError(503, 'تعذر تحميل نسب المناديب.');
  return new Map((data || []).map((row: any) => [row.courier_id as string, Number(row.percent)]));
}

/** One courier's own percentage, or null when they follow the general one. */
async function ownCommission(client: Client, courierId: string): Promise<number | null> {
  const { data, error } = await client.from('courier_commissions').select('percent').eq('courier_id', courierId).maybeSingle();
  if (error) throw new AdminError(503, 'تعذر تحميل نسبة المندوب.');
  return data ? Number(data.percent) : null;
}

/** An empty value returns the courier to the general percentage. */
export function readCommissionPercent(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 50) {
    throw new AdminError(400, 'نسبة سنجوب لازم تكون بين 0 و50%.');
  }
  return money(value);
}

export async function setCourierCommission(client: Client, actor: { uid: string; email?: string | null }, input: any) {
  if (typeof input?.courierId !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.courierId)) throw new AdminError(400, 'المندوب غير صالح.');
  const percent = readCommissionPercent(input.percent);
  const { data: courier, error: courierError } = await client.from('profiles').select('id,role').eq('id', input.courierId).maybeSingle();
  if (courierError) throw new AdminError(503, 'تعذر قراءة بيانات المندوب.');
  if (!courier || !['courier', 'store_courier'].includes(courier.role)) throw new AdminError(404, 'حساب المندوب غير موجود.');
  const before = await ownCommission(client, courier.id);
  const { error } = percent === null
    ? await client.from('courier_commissions').delete().eq('courier_id', courier.id)
    : await client.from('courier_commissions').upsert({
      courier_id: courier.id, percent, updated_at: new Date().toISOString(), updated_by: actor.uid,
    });
  if (error) throw new AdminError(503, 'تعذر حفظ نسبة المندوب.');
  const { error: auditError } = await client.from('audit_logs').insert({
    actor_id: actor.uid, actor_email: actor.email || '', action: 'courier.commission', entity_type: 'profiles', entity_id: courier.id,
    before_state: { percent: before }, after_state: { percent }, source: 'admin-data-api',
  });
  if (auditError) console.warn('Commission change not audited:', auditError.message);
  return { courierId: courier.id, ownCommissionPercent: percent };
}

export interface TripPay {
  net: number;
  fee: number;
  commission: number;
  tip: number;
}

/**
 * What the courier earns from a trip, by the same rule the database uses when
 * it records the delivered trip. Null for a store's own courier on that
 * store's order: they settle with the store.
 */
export function tripPay(
  order: { delivery_fee: unknown; tip: unknown; store_id: string | null; store_ids?: string[] | null },
  commissionPercent: number, courierStoreId?: string | null,
): TripPay | null {
  if (courierStoreId && (!order.store_id || order.store_id === courierStoreId || order.store_ids?.includes(courierStoreId))) return null;
  const fee = Math.max(0, money(order.delivery_fee));
  const tip = Math.max(0, money(order.tip));
  const commission = money(fee * commissionPercent / 100);
  return { net: money(fee - commission + tip), fee, commission, tip };
}

/**
 * Adds what the courier earns to each waiting request. Without it the request
 * is still shown. Sangoub's share belongs to the settlement only, so it is
 * already taken off the fee here and never sent: 'commission' stays, as 0, for
 * the installed apps that print it.
 */
export async function withTripPay<T extends { id: string }>(
  client: Client, requests: T[], courierId: string, courierStoreId?: string | null,
): Promise<Array<T & { pay?: TripPay }>> {
  if (!requests.length) return requests;
  let data: any[] | null;
  let percent: number;
  try {
    const [orders, settings, own] = await Promise.all([
      client.from('nearby_dispatch_requests').select('id,orders(delivery_fee,tip,store_id,store_ids)').in('id', requests.map(request => request.id)),
      courierAccountSettings(client),
      ownCommission(client, courierId),
    ]);
    if (orders.error) throw orders.error;
    data = orders.data;
    percent = own ?? settings.commissionPercent;
  } catch (cause) {
    console.warn('Offer pay not loaded:', (cause as Error)?.message);
    return requests;
  }
  const orders = new Map((data || []).map((row: any) => [row.id as string, row.orders]));
  return requests.map(request => {
    const order = orders.get(request.id);
    const pay = order ? tripPay(order, percent, courierStoreId) : null;
    return pay ? { ...request, pay: { net: pay.net, fee: money(pay.net - pay.tip), commission: 0, tip: pay.tip } } : request;
  });
}

export interface CourierBalance {
  courierId: string;
  balance: number;
  trips: number;
  cashHeld: number;
  lastSettlementAt: string | null;
}

const readBalance = (row: any): CourierBalance => ({
  courierId: row.courier_id,
  balance: money(row.balance),
  trips: Number(row.trips) || 0,
  cashHeld: money(row.cash_held),
  lastSettlementAt: row.last_settlement_at ?? null,
});

export async function courierBalances(client: Client, courierId?: string): Promise<CourierBalance[]> {
  const { data, error } = await client.rpc('sangoub_courier_balances', { p_courier_id: courierId ?? null });
  if (error) throw new AdminError(503, 'تعذر تحميل حسابات المناديب.');
  return (data || []).map(readBalance);
}

/** True when the courier holds more of Sangoub's cash than the limit allows. */
export function overCashLimit(balance: CourierBalance | undefined, settings: CourierAccountSettings): boolean {
  return settings.cashLimit > 0 && !!balance && balance.cashHeld > settings.cashLimit;
}

export const CASH_LIMIT_MESSAGE =
  'لديك نقد مستحق لسنجوب يتجاوز الحد المسموح. سدّد المبلغ لتصلك طلبات جديدة.';

/** Stops new requests to an independent courier who is over the cash limit. */
export async function assertUnderCashLimit(client: Client, courierId: string, message = CASH_LIMIT_MESSAGE) {
  const settings = await courierAccountSettings(client);
  if (settings.cashLimit <= 0) return;
  const [balance] = await courierBalances(client, courierId);
  if (overCashLimit(balance, settings)) throw new AdminError(409, message);
}

const readEntry = (row: any) => ({
  id: row.id,
  kind: row.kind as 'trip' | 'settlement',
  orderId: row.order_id ?? null,
  orderNumber: row.orders?.order_number ?? null,
  deliveryFee: money(row.delivery_fee),
  commission: money(row.commission),
  commissionRate: Number(row.commission_rate) || 0,
  tip: money(row.tip),
  cashCollected: money(row.cash_collected),
  amount: money(row.amount),
  method: row.method ?? null,
  note: row.note ?? null,
  createdAt: row.created_at,
});

export async function courierLedger(client: Client, courierId: string, before?: unknown) {
  if (before !== undefined && (typeof before !== 'string' || !Number.isFinite(Date.parse(before)))) {
    throw new AdminError(400, 'مؤشر الصفحة غير صالح.');
  }
  let query = client.from('courier_ledger')
    .select('id,kind,order_id,delivery_fee,commission,commission_rate,tip,cash_collected,amount,method,note,created_at,orders(order_number)')
    .eq('courier_id', courierId);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(51);
  if (error) throw new AdminError(503, 'تعذر تحميل حركات الحساب.');
  const rows = (data || []).map(readEntry);
  return { entries: rows.slice(0, 50), nextBefore: rows.length > 50 ? rows[49].createdAt : null };
}

/** The courier's own screen: balance, limit and latest entries. */
export async function courierAccount(client: Client, courierId: string) {
  const [settings, balances, ledger, own] = await Promise.all([
    courierAccountSettings(client), courierBalances(client, courierId), courierLedger(client, courierId), ownCommission(client, courierId),
  ]);
  const balance = balances[0] ?? { courierId, balance: 0, trips: 0, cashHeld: 0, lastSettlementAt: null };
  return { ...balance, ...settings, commissionPercent: own ?? settings.commissionPercent, blocked: overCashLimit(balance, settings), ...ledger };
}

export const SETTLEMENT_METHODS = ['cash', 'vodafone_cash', 'instapay', 'bank_transfer'] as const;

/**
 * Records money moving between Sangoub and the courier. "from-courier" is the
 * courier paying in cash they collected; "to-courier" is Sangoub paying the
 * courier what it owes.
 */
export function settlementAmount(input: any): { amount: number; method: string; note: string } {
  const value = Number(input?.amount);
  if (!Number.isFinite(value) || value <= 0 || value > 100000) throw new AdminError(400, 'أدخل مبلغًا صحيحًا أكبر من صفر.');
  if (input?.direction !== 'from-courier' && input?.direction !== 'to-courier') throw new AdminError(400, 'حدّد اتجاه التسوية.');
  if (!SETTLEMENT_METHODS.includes(input?.method)) throw new AdminError(400, 'اختر طريقة الدفع.');
  const note = typeof input?.note === 'string' ? input.note.trim().slice(0, 300) : '';
  const amount = money(value);
  return { amount: input.direction === 'from-courier' ? amount : -amount, method: input.method, note };
}

export async function recordCourierSettlement(client: Client, actorId: string, input: any) {
  if (typeof input?.courierId !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.courierId)) throw new AdminError(400, 'المندوب غير صالح.');
  const { amount, method, note } = settlementAmount(input);
  const { data: courier, error: courierError } = await client.from('profiles').select('id,role').eq('id', input.courierId).maybeSingle();
  if (courierError) throw new AdminError(503, 'تعذر قراءة بيانات المندوب.');
  if (!courier || !['courier', 'store_courier'].includes(courier.role)) throw new AdminError(404, 'حساب المندوب غير موجود.');
  const { error } = await client.from('courier_ledger').insert({
    courier_id: courier.id, kind: 'settlement', amount, method, note: note || null, actor_id: actorId,
  });
  if (error) throw new AdminError(503, 'تعذر تسجيل التسوية.');
  const [balance] = await courierBalances(client, courier.id);
  return balance ?? { courierId: courier.id, balance: 0, trips: 0, cashHeld: 0, lastSettlementAt: null };
}

/**
 * The admin's list: every independent courier, and the store couriers who have
 * delivered for other stores, with their balances.
 */
export async function courierAccountsList(client: Client) {
  const [settings, balances, couriers, own] = await Promise.all([
    courierAccountSettings(client),
    courierBalances(client),
    client.from('profiles').select('id,full_name,phone,courier_status,store_id').in('role', ['courier', 'store_courier']),
    ownCommissions(client),
  ]);
  if (couriers.error) throw new AdminError(503, 'تعذر تحميل المناديب.');
  const byId = new Map(balances.map((b) => [b.courierId, b]));
  const accounts = (couriers.data || []).filter((c: any) => !c.store_id || byId.has(c.id)).map((c: any) => {
    const balance = byId.get(c.id) ?? { courierId: c.id, balance: 0, trips: 0, cashHeld: 0, lastSettlementAt: null };
    return { ...balance, name: c.full_name || '', phone: c.phone || '', status: c.courier_status || '', ownCommissionPercent: own.get(c.id) ?? null, blocked: overCashLimit(balance, settings) };
  }).sort((a, b) => a.balance - b.balance);
  return { ...settings, accounts };
}
