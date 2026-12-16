import type { AndroidConfig, ApnsConfig } from 'firebase-admin/messaging';

function isPromotional(type: string): boolean {
  return type === 'promo' || type === 'general';
}

export function canSendCustomerPush(type: string, platform: string): boolean {
  // iOS devices currently grant permission for service notifications only.
  return platform !== 'ios' || !isPromotional(type);
}

/** Courier work (new, assigned or nearby orders) rings with its own call. */
export const COURIER_TARGET_SCREEN = 'courier-tasks';

export function customerNotificationDelivery(type: string, targetScreen?: string): { android: AndroidConfig; apns: ApnsConfig } {
  const promotional = isPromotional(type);
  const courier = !promotional && targetScreen === COURIER_TARGET_SCREEN;
  return {
    android: {
      priority: promotional ? 'normal' : 'high',
      notification: {
        channelId: courier ? 'sangoub_courier_v1' : promotional ? 'sangoub_offers_v1' : 'sangoub_orders_v1',
        sound: courier ? 'sangoub_courier_call' : 'sangoub_chime',
        icon: 'ic_stat_sangoub_notification',
        color: '#FF5900',
        visibility: 'private',
      },
    },
    apns: { payload: { aps: { sound: 'sangoub_chime.wav' } } },
  };
}

export function recipientNotificationData(data: Record<string, string>, userId: string): Record<string, string> {
  return { ...data, userId };
}
