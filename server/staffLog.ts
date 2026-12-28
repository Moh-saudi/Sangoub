import { AdminError, validId } from './adminRequest.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { resolveAuthorizedStoreId, type OperationIdentity } from './operations.ts';

/**
 * The work log of a store's staff. Every step a cashier, preparer or manager
 * takes on an order is written to store_staff_events by the server; the
 * cashier reads their own work, the manager and accountant read everyone's,
 * and the settlement statement shows who prepared and handed over each order.
 */
export type StaffAction = 'accepted' | 'ready' | 'courier_requested' | 'handed_over';
export const staffLogActions = ['staff-report', 'staff-orders'];

type StaffEvent = {
  order_id: string; store_id?: string; actor_id: string; action: StaffAction;
  courier_id?: string | null; created_at: string;
};
type Ticket = {
  order_id: string; prepared_by?: string | null; ready_at?: string | null;
  picked_up_by?: string | null; picked_up_at?: string | null; created_at?: string | null;
};
type OrderRow = {
  id: string; order_number?: string | number | null; created_at: string; status?: string | null;
  courier_id?: string | null; courier_name?: string | null; payment_method?: string | null;
};
type ItemRow = { order_id: string; price?: number | string | null; extra_price?: number | string | null; quantity?: number | string | null };
type Step = { id: string; name: string; at: string } | null;

const round = (n: number) => Math.round(n * 100) / 100;
const minutesBetween = (from: string, to: string) => {
  const span = (Date.parse(to) - Date.parse(from)) / 60000;
  return Number.isFinite(span) && span >= 0 && span < 24 * 60 ? round(span) : null;
};

/** Writes one step. A step that cannot be written never fails the order. */
export async function recordStaffEvent(event: {
  storeId: string; orderId: string; actorId: string; action: StaffAction; courierId?: string | null;
}) {
  try {
    const { error } = await supabaseAdminClient().from('store_staff_events').insert({
      store_id: event.storeId, order_id: event.orderId, actor_id: event.actorId,
      action: event.action, courier_id: event.courierId || null,
    });
    // 23505: this step of the order is already recorded for whoever took it first.
    if (error && error.code !== '23505') console.warn('Staff event not recorded:', error.message);
  } catch (error) {
    console.warn('Staff event not recorded:', error);
  }
}

/** Builds the per-order rows and the per-person totals from what was read. */
export function buildStaffReport(input: {
  events: StaffEvent[]; tickets: Ticket[]; orders: OrderRow[]; items: ItemRow[];
  names: Record<string, string>; onlyActor?: string;
}) {
  const name = (id?: string | null) => (id && input.names[id]) || 'موظف';
  const amounts = new Map<string, number>();
  for (const item of input.items) {
    const line = ((Number(item.price) || 0) + (Number(item.extra_price) || 0)) * (Number(item.quantity) || 0);
    amounts.set(item.order_id, (amounts.get(item.order_id) || 0) + line);
  }
  const tickets = new Map(input.tickets.map(ticket => [ticket.order_id, ticket]));
  const byOrder = new Map<string, StaffEvent[]>();
  for (const event of input.events) {
    byOrder.set(event.order_id, [...(byOrder.get(event.order_id) || []), event]);
  }
  const step = (events: StaffEvent[], action: StaffAction): Step => {
    const found = events.filter(e => e.action === action).sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
    return found ? { id: found.actor_id, name: name(found.actor_id), at: found.created_at } : null;
  };

  const orders = input.orders.map(order => {
    const events = byOrder.get(order.id) || [];
    const ticket = tickets.get(order.id);
    const acceptedBy = step(events, 'accepted');
    // Orders from before the log keep the preparer the ticket remembers.
    const readyBy = step(events, 'ready')
      || (ticket?.prepared_by && ticket.ready_at ? { id: ticket.prepared_by, name: name(ticket.prepared_by), at: ticket.ready_at } : null);
    const handedOverBy = step(events, 'handed_over');
    const requests = events.filter(e => e.action === 'courier_requested');
    const prepMinutes = readyBy ? minutesBetween(acceptedBy?.at || ticket?.created_at || order.created_at, readyBy.at) : null;
    return {
      orderId: order.id,
      orderNumber: String(order.order_number ?? order.id.slice(0, 8)),
      createdAt: order.created_at,
      status: order.status || '',
      paymentMethod: order.payment_method || '',
      amount: round(amounts.get(order.id) || 0),
      acceptedBy, readyBy, handedOverBy,
      courierRequests: requests.length,
      requestedBy: requests.length ? { id: requests[0].actor_id, name: name(requests[0].actor_id), at: requests[0].created_at } : null,
      courierName: order.courier_name || (order.courier_id ? name(order.courier_id) : ''),
      pickedUpAt: ticket?.picked_up_at || null,
      prepMinutes,
    };
  }).filter(row => !input.onlyActor || [row.acceptedBy, row.readyBy, row.handedOverBy, row.requestedBy]
    .some(s => s?.id === input.onlyActor)
    || (byOrder.get(row.orderId) || []).some(e => e.actor_id === input.onlyActor))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const people = new Map<string, {
    actorId: string; name: string; accepted: number; ready: number; handedOver: number;
    courierRequests: number; orders: Set<string>; amount: number; prepTotal: number; prepCount: number;
  }>();
  const person = (id: string) => {
    let row = people.get(id);
    if (!row) {
      row = { actorId: id, name: name(id), accepted: 0, ready: 0, handedOver: 0, courierRequests: 0, orders: new Set(), amount: 0, prepTotal: 0, prepCount: 0 };
      people.set(id, row);
    }
    return row;
  };
  for (const row of orders) {
    const touch = (id: string) => {
      const p = person(id);
      if (!p.orders.has(row.orderId)) { p.orders.add(row.orderId); p.amount += row.amount; }
      return p;
    };
    if (row.acceptedBy) touch(row.acceptedBy.id).accepted++;
    if (row.readyBy) {
      const p = touch(row.readyBy.id);
      p.ready++;
      if (row.prepMinutes != null) { p.prepTotal += row.prepMinutes; p.prepCount++; }
    }
    if (row.handedOverBy) touch(row.handedOverBy.id).handedOver++;
    for (const event of byOrder.get(row.orderId) || []) {
      if (event.action === 'courier_requested') touch(event.actor_id).courierRequests++;
    }
  }
  const staff = [...people.values()]
    .filter(p => !input.onlyActor || p.actorId === input.onlyActor)
    .map(p => ({
      actorId: p.actorId, name: p.name, accepted: p.accepted, ready: p.ready, handedOver: p.handedOver,
      courierRequests: p.courierRequests, orders: p.orders.size, amount: round(p.amount),
      avgPrepMinutes: p.prepCount ? round(p.prepTotal / p.prepCount) : null,
    }))
    .sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name));

  return {
    orders,
    staff,
    totals: { orders: orders.length, amount: round(orders.reduce((sum, row) => sum + row.amount, 0)) },
  };
}

function reportRange(input: any) {
  const from = typeof input.from === 'string' ? Date.parse(input.from) : NaN;
  const to = typeof input.to === 'string' ? Date.parse(input.to) : NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw new AdminError(400, 'حدد فترة التقرير.');
  if (to - from > 62 * 24 * 3600 * 1000) throw new AdminError(400, 'أقصى فترة للتقرير شهرين.');
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
}

const seesEveryone = (context: OperationIdentity) =>
  context.role === 'admin' || ['manager', 'accountant'].includes(context.staff?.duty || 'manager');

async function readReport(storeId: string, orderIds: string[], onlyActor?: string) {
  const client = supabaseAdminClient();
  if (!orderIds.length) return buildStaffReport({ events: [], tickets: [], orders: [], items: [], names: {}, onlyActor });
  const [events, tickets, orders, items] = await Promise.all([
    client.from('store_staff_events').select('order_id,actor_id,action,courier_id,created_at').eq('store_id', storeId).in('order_id', orderIds),
    client.from('order_fulfillments').select('order_id,prepared_by,ready_at,picked_up_by,picked_up_at,created_at').eq('store_id', storeId).in('order_id', orderIds),
    client.from('orders').select('id,order_number,created_at,status,courier_id,courier_name,payment_method').in('id', orderIds),
    client.from('order_items').select('order_id,price,extra_price,quantity').eq('store_id', storeId).in('order_id', orderIds),
  ]);
  if (events.error || tickets.error || orders.error || items.error) throw new AdminError(503, 'تعذر قراءة سجل العمل.');
  const people = new Set<string>();
  for (const e of events.data || []) people.add(e.actor_id);
  for (const t of tickets.data || []) if (t.prepared_by) people.add(t.prepared_by);
  for (const o of orders.data || []) if (o.courier_id && !o.courier_name) people.add(o.courier_id);
  const names: Record<string, string> = {};
  if (people.size) {
    const { data, error } = await client.from('profiles').select('id,full_name,email').in('id', [...people]);
    if (error) throw new AdminError(503, 'تعذر قراءة أسماء الموظفين.');
    for (const row of data || []) names[row.id] = String(row.full_name || '').trim() || String(row.email || '').split('@')[0] || 'موظف';
  }
  return buildStaffReport({
    events: (events.data || []) as StaffEvent[], tickets: (tickets.data || []) as Ticket[],
    orders: (orders.data || []) as OrderRow[], items: (items.data || []) as ItemRow[], names, onlyActor,
  });
}

export async function staffLog(input: any, context: OperationIdentity) {
  if (!['restaurant', 'admin'].includes(context.role)) throw new AdminError(403, 'سجل العمل متاح لفريق المتجر.');
  const storeId = resolveAuthorizedStoreId(context, input.storeId);
  validId(storeId);
  const client = supabaseAdminClient();

  if (input.action === 'staff-orders') {
    // Who prepared and handed over each order of a statement or settlement.
    if (!seesEveryone(context)) throw new AdminError(403, 'متاح لمدير المتجر والمحاسب.');
    if (!Array.isArray(input.orderIds) || input.orderIds.length > 500) throw new AdminError(400, 'حدد حتى 500 طلب.');
    input.orderIds.forEach(validId);
    const ids = [...new Set<string>(input.orderIds)];
    const rows: any[] = [];
    for (let i = 0; i < ids.length; i += 100) rows.push(...(await readReport(storeId, ids.slice(i, i + 100))).orders);
    return {
      orders: Object.fromEntries(rows.map(row => [row.orderId, {
        acceptedBy: row.acceptedBy, readyBy: row.readyBy, handedOverBy: row.handedOverBy,
        courierName: row.courierName, prepMinutes: row.prepMinutes,
      }])),
    };
  }

  const { from, to } = reportRange(input);
  let onlyActor: string | undefined;
  // Staff see their own work; the manager and the accountant see everyone's
  // unless they ask for their own (the app's "شغلي").
  if (!seesEveryone(context) || input.mine === true) onlyActor = context.actor.uid;
  else if (typeof input.actorId === 'string' && input.actorId) { validId(input.actorId); onlyActor = input.actorId; }

  let events = client.from('store_staff_events').select('order_id').eq('store_id', storeId)
    .gte('created_at', from).lt('created_at', to).limit(2000);
  let tickets = client.from('order_fulfillments').select('order_id').eq('store_id', storeId)
    .gte('ready_at', from).lt('ready_at', to).limit(2000);
  if (onlyActor) {
    events = events.eq('actor_id', onlyActor);
    tickets = tickets.eq('prepared_by', onlyActor);
  }
  const [eventRows, ticketRows] = await Promise.all([events, tickets]);
  if (eventRows.error || ticketRows.error) throw new AdminError(503, 'تعذر قراءة سجل العمل.');
  const ids = [...new Set([...(eventRows.data || []), ...(ticketRows.data || [])].map((row: any) => String(row.order_id)))];
  const parts = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(await readReport(storeId, ids.slice(i, i + 100), onlyActor));
  if (parts.length <= 1) return { from, to, ...(parts[0] || buildStaffReport({ events: [], tickets: [], orders: [], items: [], names: {} })) };
  // More than 100 orders: read in parts and add the totals together.
  const orders = parts.flatMap(p => p.orders).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const merged = new Map<string, any>();
  for (const p of parts) for (const s of p.staff) {
    const row = merged.get(s.actorId);
    if (!row) { merged.set(s.actorId, { ...s, prepWeighted: (s.avgPrepMinutes || 0) * s.ready }); continue; }
    for (const key of ['accepted', 'ready', 'handedOver', 'courierRequests', 'orders', 'amount'] as const) row[key] += s[key];
    row.prepWeighted += (s.avgPrepMinutes || 0) * s.ready;
  }
  const staff = [...merged.values()].map(({ prepWeighted, ...s }) => ({
    ...s, amount: round(s.amount), avgPrepMinutes: s.ready ? round(prepWeighted / s.ready) : null,
  })).sort((a, b) => b.orders - a.orders);
  return { from, to, orders, staff, totals: { orders: orders.length, amount: round(orders.reduce((sum, row) => sum + row.amount, 0)) } };
}
