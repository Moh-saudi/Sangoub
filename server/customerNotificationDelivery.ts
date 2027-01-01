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
    apns: {
      headers: {
        'apns-priority': promotional ? '5' : '10',
        'apns-push-type': 'alert',
      },
      payload: {
        aps: muted
          ? {}
          : { sound: courier ? 'sangoub_courier_call.wav' : 'sangoub_chime.wav' },
      },
    },
  };
}

export function recipientNotificationData(data: Record<string, string>, userId: string): Record<string, string> {
  return { ...data, userId };
}

/**
 * A request a courier must answer within a minute goes to an Android phone as data only: the app then shows it with a sound that
 * repeats until the courier opens it or the minute is over. A notification
 * payload would be shown by the system, which plays the sound once. A muted
 * phone, an iPhone and a browser keep the normal notification.
 */
export function ringsUntilAnswered(options: { ring?: boolean; targetScreen?: string; platform: string; muted: boolean }): boolean {
  return options.ring === true && options.targetScreen === COURIER_TARGET_SCREEN
    && options.platform === 'android' && !options.muted;
}

/** How long the courier's phone rings: the time they have to answer. */
export const RING_SECONDS = 60;

export function ringingMessage(title: string, body: string, data: Record<string, string>): { data: Record<string, string>; android: AndroidConfig } {
  return {
    data: { ...data, ring: '1', ringSeconds: String(RING_SECONDS), title, body },
    android: { priority: 'high', ttl: RING_SECONDS * 1000 },
  };
}

/** The first app build that shows a ringing data message. */
export const FIRST_RINGING_BUILD = 47;

/** The first app build that stops ringing when the order is taken. */
export const FIRST_CLOSING_BUILD = 48;

function buildAtLeast(appVersion: unknown, first: number): boolean {
  const build = typeof appVersion === 'string' ? /\+(\d+)\s*$/.exec(appVersion)?.[1] : undefined;
  return build !== undefined && Number(build) >= first;
}

/** Whether the app version a courier last reported ("1.0.14+46") can ring. */
export const appRingsUntilAnswered = (appVersion: unknown) => buildAtLeast(appVersion, FIRST_RINGING_BUILD);

/** Whether that app understands that an offer is over. */
export const appClosesOffers = (appVersion: unknown) => buildAtLeast(appVersion, FIRST_CLOSING_BUILD);

/** On an iPhone, a later message about the same offer takes the place of the earlier one. */
export const offerCollapseId = (orderId: string) => `offer-${orderId}`;

export function withCollapseId<T extends { apns: ApnsConfig }>(delivery: T, collapseId?: string): T {
  if (!collapseId) return delivery;
  return { ...delivery, apns: { ...delivery.apns, headers: { ...delivery.apns.headers, 'apns-collapse-id': collapseId } } };
}
