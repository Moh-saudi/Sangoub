/** Which store-dashboard page a notification opens (the path part after /merchant/). */
export function merchantNotificationSection(row: { type?: string | null; target_screen?: string | null; data?: Record<string, unknown> | null }): string {
  const text = `${row.type || ''} ${row.target_screen || ''}`.toLowerCase();
  if (text.includes('review') || text.includes('rating')) return 'reviews';
  if (text.includes('payment') || text.includes('settlement') || text.includes('payout')) return 'payments';
  if (text.includes('product') || text.includes('menu') || text.includes('stock')) return 'products';
  if (text.includes('support') || text.includes('ticket')) return 'support';
  return 'orders';
}
