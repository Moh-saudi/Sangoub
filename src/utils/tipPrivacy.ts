const money = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100;

/**
 * An order as its store sees it. The tip is between the customer and the
 * courier, so it leaves the order and every total that holds it. Takes a
 * database row or an app order.
 */
export function withoutTip<T extends Record<string, any>>(order: T): T {
  const tip = money(order?.tip);
  if (tip <= 0) return order;
  const copy: Record<string, any> = { ...order, tip: 0 };
  for (const key of ['total', 'total_amount', 'amountToCollect']) {
    if (Number(copy[key]) > 0) copy[key] = Math.max(0, money(Number(copy[key]) - tip));
  }
  return copy as T;
}
