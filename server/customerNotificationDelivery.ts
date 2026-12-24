import type { AndroidConfig, ApnsConfig } from 'firebase-admin/messaging';

function isPromotional(type: string): boolean {
  return type === 'promo' || type === 'general';
}

export function canSendCustomerPush(type: string, platform: string): boolean {
  // Apple allows marketing pushes only after a separate opt-in in the app,
  // which does not exist yet: offers stay in the inbox on iPhone. General
  // announcements, such as a new app version, are service messages.
  return platform !== 'ios' || type !== 'promo';
}

/** Courier work (new, assigned or nearby orders) rings with its own call. */
export const COURIER_TARGET_SCREEN = 'courier-tasks';

/** The Android channel of a phone whose owner muted Sangoub in the app. */
export const SILENT_CHANNEL = 'sangoub_silent_v1';

export function customerNotificationDelivery(type: string, targetScreen?: string, muted = false): { android: AndroidConfig; apns: ApnsConfig } {
  const promotional = isPromotional(type);
  const courier = !promotional && targetScreen === COURIER_TARGET_SCREEN;
  return {
    android: {
      priority: promotional ? 'normal' : 'high',
      notification: {
        channelId: muted ? SILENT_CHANNEL : courier ? 'sangoub_courier_v1' : promotional ? 'sangoub_offers_v1' : 'sangoub_orders_v1',
        ...(muted ? {} : { sound: courier ? 'sangoub_courier_call' : 'sangoub_chime' }),
        icon: 'ic_stat_sangoub_notification',
        color: '#FF5900',
        visibility: 'private',
      },
    },
    apns: { payload: { aps: muted ? {} : { sound: courier ? 'sangoub_courier_call.wav' : 'sangoub_chime.wav' } } },
  };
}

export function recipientNotificationData(data: Record<string, string>, userId: string): Record<string, string> {
  return { ...data, userId };
}
