import { AdminError, validId } from './adminRequest.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { resolveAuthorizedStoreId, type OperationIdentity } from './operations.ts';

/**
 * Printing asked for away from the store computer. The cashier's phone asks
 * (print-request), the computer running Sangoub Printer takes what waits
 * (print-queue) and says how each ticket ended (print-result).
 */
export const storePrintActions = ['print-request', 'print-queue', 'print-result'];

/** A request nobody took by then is dropped: a ticket hours late confuses a kitchen. */
export const PRINT_REQUEST_MINUTES = 15;

type PrintJob = {
  id: string; order_id: string; ticket: 'kitchen' | 'customer'; created_at: string;
  claimed_at?: string | null; printed_at?: string | null; error?: string | null;
};
export type PrintState = { ticket: 'kitchen' | 'customer'; state: 'waiting' | 'printed' | 'failed' | 'missed'; at: string; error?: string };

const ticketOf = (value: unknown) => {
  if (value !== 'kitchen' && value !== 'customer') throw new AdminError(400, 'نوع الورقة غير صالح.');
  return value;
};

export function printState(job: PrintJob, now = Date.now()): PrintState {
  const base = { ticket: job.ticket, at: job.printed_at || job.created_at };
  if (job.printed_at) return { ...base, state: 'printed' };
  if (job.error) return { ...base, state: 'failed', error: job.error };
  return { ...base, state: now - Date.parse(job.created_at) > 60_000 ? 'missed' : 'waiting' };
}

/** The last state of each ticket of each order; null when it cannot be read. */
export async function printStates(client: any, storeId: string, orderIds: string[]): Promise<Map<string, PrintState[]> | null> {
  if (!orderIds.length) return new Map();
  const { data, error } = await client.from('store_print_jobs')
    .select('id,order_id,ticket,created_at,claimed_at,printed_at,error')
    .eq('store_id', storeId).in('order_id', orderIds).order('created_at', { ascending: false }).limit(500);
  if (error) return null;
  const states = new Map<string, PrintState[]>();
  for (const job of (data || []) as PrintJob[]) {
    const known = states.get(job.order_id) || [];
    if (!known.some((state) => state.ticket === job.ticket)) states.set(job.order_id, [...known, printState(job)]);
  }
  return states;
}

export async function storePrint(input: any, context: OperationIdentity, client: any = supabaseAdminClient()) {
  if (context.role !== 'restaurant' && context.role !== 'admin') throw new AdminError(403, 'الطباعة لفريق المتجر فقط.');
  const storeId = resolveAuthorizedStoreId(context, input.storeId);
  const jobs = () => client.from('store_print_jobs');
  const now = new Date();

  const ownOrder = async () => {
    validId(input.orderId);
    const { data: order, error } = await client.from('orders').select('id,status,store_id,store_ids').eq('id', input.orderId).maybeSingle();
    if (error) throw new AdminError(503, 'تعذر قراءة الطلب.');
    if (!order || (order.store_id !== storeId && !(order.store_ids || []).includes(storeId))) throw new AdminError(404, 'الطلب غير موجود.');
    return order;
  };

  if (input.action === 'print-request') {
    const ticket = ticketOf(input.ticket);
    const order = await ownOrder();
    if (['delivered', 'cancelled'].includes(order.status)) throw new AdminError(409, 'الطلب خلص. اطبعه من سجل الطلبات في لوحة المتجر.');
    // A second tap while the first request still waits prints nothing twice.
    const { data: waiting } = await jobs().select('id').eq('store_id', storeId).eq('order_id', order.id).eq('ticket', ticket)
      .is('claimed_at', null).gte('created_at', new Date(now.getTime() - 60_000).toISOString()).limit(1);
    if (waiting?.length) return { ok: true, id: waiting[0].id };
    const { data, error } = await jobs().insert({ store_id: storeId, order_id: order.id, ticket, requested_by: context.actor.uid }).select('id').single();
    if (error) throw new AdminError(503, 'تعذر إرسال الطباعة. جرّب تاني.');
    return { ok: true, id: data.id };
  }

  if (input.action === 'print-queue') {
    // One computer takes each request, even with two open.
    const { data, error } = await jobs().update({ claimed_at: now.toISOString() }).eq('store_id', storeId).is('claimed_at', null)
      .gte('created_at', new Date(now.getTime() - PRINT_REQUEST_MINUTES * 60_000).toISOString()).select('id,order_id,ticket');
    if (error) throw new AdminError(503, 'تعذر قراءة طلبات الطباعة.');
    return { jobs: (data || []).map((job: PrintJob) => ({ id: job.id, orderId: job.order_id, ticket: job.ticket })) };
  }

  // print-result: of a request, or of a ticket the computer printed by itself.
  const result = input.ok === true
    ? { printed_at: now.toISOString(), error: null }
    : { error: String(input.error || 'تعذرت الطباعة.').slice(0, 300) };
  if (input.id) {
    validId(input.id);
    const { error } = await jobs().update(result).eq('id', input.id).eq('store_id', storeId);
    if (error) throw new AdminError(503, 'تعذر حفظ نتيجة الطباعة.');
    return { ok: true };
  }
  const ticket = ticketOf(input.ticket);
  const order = await ownOrder();
  const { error } = await jobs().insert({ store_id: storeId, order_id: order.id, ticket, requested_by: context.actor.uid, claimed_at: now.toISOString(), ...result });
  if (error) throw new AdminError(503, 'تعذر حفظ نتيجة الطباعة.');
  return { ok: true };
}
