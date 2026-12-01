import type { SupabaseClient } from '@supabase/supabase-js';
type RatingOrder = { id: string; status: string; notes: string | null };
type SavedRating = Pick<RatingOrder, 'id' | 'notes'>;
type RatingResult<T> = { data: T | null; error: unknown };

export function customerOrderRating(notes: unknown): number | null {
  if (typeof notes !== 'string') return null;
  const value = Number(notes.match(/\[RATING:([1-5])\]/)?.[1]);
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

export class CustomerRatingError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function saveCustomerOrderRating(
  client: Pick<SupabaseClient, 'from'>,
  customerId: string,
  orderId: unknown,
  rating: unknown,
): Promise<{ orderId: string; rating: number }> {
  if (typeof orderId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)
      || !Number.isInteger(rating) || (rating as number) < 1 || (rating as number) > 5) {
    throw new CustomerRatingError(400, 'اختر تقييمًا من نجمة إلى خمس نجوم لطلب صالح.');
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data: order, error }: RatingResult<RatingOrder> = await client.from('orders').select('id,status,notes')
      .eq('id', orderId).eq('customer_id', customerId).maybeSingle<RatingOrder>();
    if (error) throw new CustomerRatingError(503, 'تعذر قراءة الطلب لحفظ التقييم.');
    if (!order) throw new CustomerRatingError(404, 'الطلب غير متاح لهذا الحساب.');
    if (order.status !== 'delivered' && order.status !== 'completed') {
      throw new CustomerRatingError(409, 'يمكن تقييم التجربة بعد تسليم الطلب.');
    }
    const previousNotes: string | null = typeof order.notes === 'string' ? order.notes : null;
    const cleanNotes: string = (previousNotes || '').replace(/\[RATING:\d+\]/g, '').trim();
    const notes: string = [cleanNotes, `[RATING:${rating}]`].filter(Boolean).join(' ');
    // Keep concurrent changes to delivery instructions instead of overwriting them.
    const savedResponse: RatingResult<SavedRating> = await client.from('orders').update({ notes })
      .eq('id', orderId).eq('customer_id', customerId).eq('status', order.status)
      .filter('notes', previousNotes === null ? 'is' : 'eq', previousNotes)
      .select('id,notes').maybeSingle<SavedRating>();
    if (savedResponse.error) throw new CustomerRatingError(503, 'تعذر حفظ تقييمك. حاول مرة أخرى.');
    const saved: SavedRating | null = savedResponse.data;
    if (saved?.id === orderId && customerOrderRating(saved.notes) === rating) {
      return { orderId: saved.id, rating: rating as number };
    }
  }
  throw new CustomerRatingError(409, 'تعذر تأكيد حفظ التقييم. حدّث الطلب وأعد المحاولة.');
}
