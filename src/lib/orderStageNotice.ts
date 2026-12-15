import { authenticatedApi } from './authenticatedApi';

/**
 * Asks the server to send the customer's phone notification for the
 * order's current stage, after a screen changed the status directly in
 * Supabase. The server sends each stage once, so a repeat is harmless,
 * and a failure never blocks the status change itself.
 */
export function sendOrderStageNotice(orderId: unknown): void {
  if (typeof orderId !== 'string' || !/^[0-9a-f-]{36}$/i.test(orderId)) return;
  void authenticatedApi('/api/operations', { action: 'notify-order-stage', orderId }).catch(error => {
    console.warn('[orderStageNotice] notification not sent:', error);
  });
}
