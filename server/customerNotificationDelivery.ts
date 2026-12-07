import type { AndroidConfig, ApnsConfig } from 'firebase-admin/messaging';

function isPromotional(type: string): boolean {
  return type === 'promo' || type === 'general';
}

export function canSendCustomerPush(type: string, platform: string): boolean {
  // iOS devices currently grant permission for service notifications only.
  return platform !== 'ios' || !isPromotional(type);
}

export function customerNotificationDelivery(type: string): { android: AndroidConfig; apns: ApnsConfig } {
  const promotional = isPromotional(type);
  return {
    android: {
      priority: promotional ? 'normal' : 'high',
      notification: {
        channelId: promotional ? 'sangoub_offers_v1' : 'sangoub_orders_v1',
        sound: 'sangoub_chime',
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
