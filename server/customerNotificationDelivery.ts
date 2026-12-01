import type { AndroidConfig, ApnsConfig } from 'firebase-admin/messaging';

export function customerNotificationDelivery(type: string): { android: AndroidConfig; apns: ApnsConfig } {
  const promotional = type === 'promo' || type === 'general';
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
