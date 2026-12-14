import { getApp, getApps, initializeApp } from 'firebase/app';
import { deleteInstallations, getInstallations } from 'firebase/installations';
import { deleteToken, getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { FCM } from '@capacitor-community/fcm';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { authenticatedApi } from './authenticatedApi';

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCTgSsfVgXrd4d79-wpRtCBY-biXnVTeM8',
  authDomain: 'capital-talabat.firebaseapp.com',
  projectId: 'capital-talabat',
  storageBucket: 'capital-talabat.firebasestorage.app',
  messagingSenderId: '462331103510',
  appId: '1:462331103510:web:b48e42c27667fcdee9e837',
};

// The project has no Web Push key pair of its own in Firebase: FCM refuses
// any other key ("missing required authentication credential"), so web
// tokens use Firebase's built-in key. Passing it equals passing none.
const vapidKey = 'BDOU99-h67HcA6JeFXHbSNMu7e2yNNu3RzoMj8TM4W88jITfq7ZmPvIM1Iv-4_l2LxQcYwhqby2xGpWwzjfAnG4';

/**
 * Browsers that subscribed with the old, refused key keep that subscription
 * and Firebase would reuse it; drop it (and Firebase's cached token) so the
 * next token request subscribes with the working key.
 */
async function dropSubscriptionWithOldKey(registration: ServiceWorkerRegistration) {
  const subscription = await registration.pushManager.getSubscription().catch(() => null);
  const key = subscription?.options?.applicationServerKey;
  if (!subscription || !key) return;
  const current = btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (current === vapidKey) return;
  await subscription.unsubscribe().catch(() => false);
  await clearIndexedDbStore('firebase-messaging-database', 'firebase-messaging-store');
}

let foregroundListenerInstalled = false;
let nativeListenersInstalled = false;
let nativeRegistrationPromise: Promise<void> | null = null;
let nativeToken: string | null = null;
let registeredNativeToken: string | null = null;
let resolveNativeToken: ((token: string) => void) | null = null;
const nativeTokenReady = new Promise<string>((resolve) => {
  resolveNativeToken = resolve;
});

const NATIVE_TOKEN_KEY = 'sangoub_native_fcm_token';

async function registerNativeToken(token: string, platform: 'android' | 'ios') {
  if (!token) return;
  resolveNativeToken?.(token);
  nativeToken = token;
  try {
    localStorage.setItem(NATIVE_TOKEN_KEY, token);
  } catch {}
  if (token === registeredNativeToken) return;
  try {
    await authenticatedApi('/api/notifications', {
      action: 'register-token',
      token,
      platform,
    });
    registeredNativeToken = token;
  } catch (error) {
    console.debug('Native push token registration deferred until an authenticated session:', error);
  }
}

function openNotificationTarget(data: Record<string, unknown> = {}) {
  const normalized = Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, String(value ?? '')]),
  );
  window.location.assign(notificationPath(normalized));
}

async function enableNativePushNotifications(): Promise<string> {
  const platform = Capacitor.getPlatform();
  if (platform !== 'android' && platform !== 'ios') {
    throw new Error('منصة الإشعارات الأصلية غير مدعومة.');
  }

  const permission = await PushNotifications.checkPermissions();
  const result = permission.receive === 'granted'
    ? permission
    : await PushNotifications.requestPermissions();
  if (result.receive !== 'granted') {
    throw new Error('لم يتم السماح بإشعارات سنجوب. يمكنك تفعيلها من إعدادات الجهاز.');
  }

  if (!nativeListenersInstalled) {
    nativeListenersInstalled = true;
    await PushNotifications.addListener('registration', ({ value }) => {
      if (platform === 'android') void registerNativeToken(value, 'android');
    });
    await PushNotifications.addListener('registrationError', (error) => {
      console.warn('Native push registration failed:', error);
    });
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      openNotificationTarget(notification.data);
    });
    await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      window.dispatchEvent(new CustomEvent('sangoub:native_push_received', { detail: notification }));
    });
    if (platform === 'ios') {
      await FCM.addListener('tokenReceived', ({ token }) => {
        void registerNativeToken(token, 'ios');
      });
    }
  }

  if (platform === 'android') {
    try {
      await PushNotifications.createChannel({
        id: 'capital_orders_channel',
        name: 'إشعارات سنجوب',
        description: 'تحديثات الطلبات والعروض في سنجوب',
        importance: 4,
        visibility: 1,
        vibration: true,
      });
      // The server sends order updates and offers on these two channels.
      await PushNotifications.createChannel({
        id: 'sangoub_orders_v1',
        name: 'تحديثات الطلبات',
        description: 'حالة طلبك من التجهيز حتى التسليم',
        importance: 4,
        visibility: 1,
        vibration: true,
      });
      await PushNotifications.createChannel({
        id: 'sangoub_offers_v1',
        name: 'العروض',
        description: 'عروض وخصومات سنجوب',
        importance: 3,
        visibility: 1,
      });
    } catch (error) {
      // Android versions before API 26 use the system's pre-channel behavior.
      console.debug('Notification channel setup skipped:', error);
    }
  }

  if (!nativeRegistrationPromise) {
    nativeRegistrationPromise = PushNotifications.register().catch((error) => {
      nativeRegistrationPromise = null;
      throw error;
    });
  }
  await nativeRegistrationPromise;

  // Android reports FCM tokens through the registration event. On iOS, wait
  // for the APNs-to-FCM exchange before reading its token.
  if (!nativeToken && platform === 'ios') {
    await Promise.race([
      nativeTokenReady,
      new Promise<void>((resolve) => window.setTimeout(resolve, 10000)),
    ]);
    if (!nativeToken) {
      const { token } = await FCM.getToken();
      await registerNativeToken(token, 'ios');
    }
  }
  if (!nativeToken && platform === 'android') {
    const savedToken = localStorage.getItem(NATIVE_TOKEN_KEY);
    if (savedToken) nativeToken = savedToken;
  }
  if (nativeToken) await registerNativeToken(nativeToken, platform);
  return nativeToken || 'native-registration-pending';
}

function isFcmSupportedForHost(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (
      localStorage.getItem('sangoub_fcm_unauthorized_v2') === 'true' ||
      sessionStorage.getItem('sangoub_fcm_unauthorized_v2') === 'true'
    ) {
      return false;
    }
  } catch {}

  const host = window.location.hostname;
  // The Firebase web key accepts these hosts (checked against Firebase Installations).
  return host === 'localhost' || host === '127.0.0.1' || host.includes('capital-talabat') ||
    host === 'el7lm.com' || host.endsWith('.el7lm.com');
}

function markFcmUnauthorized() {
  try {
    localStorage.setItem('sangoub_fcm_unauthorized_v2', 'true');
    sessionStorage.setItem('sangoub_fcm_unauthorized_v2', 'true');
  } catch {}
}

function firebaseMessaging() {
  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || DEFAULT_FIREBASE_CONFIG.apiKey,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || DEFAULT_FIREBASE_CONFIG.authDomain,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_CONFIG.projectId,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || DEFAULT_FIREBASE_CONFIG.storageBucket,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || DEFAULT_FIREBASE_CONFIG.messagingSenderId,
    appId: import.meta.env.VITE_FIREBASE_APP_ID || DEFAULT_FIREBASE_CONFIG.appId,
  };
  const app = getApps().length ? getApp() : initializeApp(config);
  return getMessaging(app);
}

function notificationPath(data: Record<string, string>) {
  switch (data.screen) {
    case 'offers':
      return '/offers';
    case 'merchant-orders':
      return '/merchant/orders';
    case 'courier-tasks':
      return '/courier';
    case 'orders':
      return '/my-orders';
    case 'store':
      return data.targetId ? `/stores/${encodeURIComponent(data.targetId)}` : '/stores';
    default:
      return '/';
  }
}

export async function enableWebPushNotifications(): Promise<string> {
  if (Capacitor.isNativePlatform()) return enableNativePushNotifications();
  if (!('Notification' in window)) {
    throw new Error('هذا المتصفح لا يدعم نظام إشعارات الويب.');
  }

  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('لم يتم السماح بإشعارات المتصفح. يمكنك تفعيلها من إعدادات المتصفح.');
  }

  if (!('serviceWorker' in navigator)) {
    return 'browser-permission-only';
  }

  try {
    if (!isFcmSupportedForHost()) {
      return 'browser-permission-only';
    }

    const supported = await isSupported().catch(() => false);
    if (!supported) {
      return 'browser-permission-only';
    }

    const registration = await navigator.serviceWorker.ready;
    await dropSubscriptionWithOldKey(registration);
    const messaging = firebaseMessaging();
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    }).catch((err) => {
      if (
        err?.code === 'messaging/token-subscribe-failed' ||
        String(err?.message || err).includes('401') ||
        String(err?.message || err).includes('authentication credential')
      ) {
        markFcmUnauthorized();
      }
      console.debug('FCM token registration skipped on current host:', err?.message || err);
      return null;
    });

    if (token) {
      try {
        await authenticatedApi('/api/notifications', {
          action: 'register-token',
          token,
          platform: 'web',
        });
      } catch (err) {
        console.debug('Push token registration skipped:', err);
      }

      if (!foregroundListenerInstalled) {
        foregroundListenerInstalled = true;
        onMessage(messaging, (payload) => {
          const title = payload.notification?.title || 'سنجوب';
          const body = payload.notification?.body || '';
          const data = (payload.data || {}) as Record<string, string>;
          try {
            const notification = new Notification(title, {
              body,
              icon: '/brand/sangoub-mark-white-256.png',
              badge: '/brand/sangoub-mark-white-64.png',
              tag: data.campaignId || `sangoub-${Date.now()}`,
              data,
            });
            notification.onclick = () => {
              window.focus();
              window.location.assign(notificationPath(data));
              notification.close();
            };
          } catch {
            // Some browsers only allow service-worker notifications in the foreground.
          }
        });
      }

      return token;
    }
  } catch (err) {
    console.warn('Firebase Messaging registration error, fallback to browser notifications:', err);
  }

  return 'browser-permission-only';
}

export async function disableWebPushNotifications(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const token = nativeToken || localStorage.getItem(NATIVE_TOKEN_KEY);
    if (token) {
      try {
        await authenticatedApi('/api/notifications', { action: 'unregister-token', token });
      } catch (error) {
        console.debug('Native push token removal deferred:', error);
      }
    }
    try {
      await PushNotifications.unregister();
      await FCM.deleteInstance();
    } catch (error) {
      console.debug('Native push disable skipped:', error);
    }
    nativeToken = null;
    registeredNativeToken = null;
    nativeRegistrationPromise = null;
    try {
      localStorage.removeItem(NATIVE_TOKEN_KEY);
    } catch {}
    return;
  }
  try {
    if (!('serviceWorker' in navigator) || !('Notification' in window)) return;
    if (!isFcmSupportedForHost()) return;
    const supported = await isSupported().catch(() => false);
    if (!supported) return;

    const registration = await navigator.serviceWorker.ready;
    const messaging = firebaseMessaging();
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    }).catch(() => null);

    if (token) {
      try {
        await authenticatedApi('/api/notifications', { action: 'unregister-token', token });
      } catch {}
      await deleteToken(messaging).catch(() => false);
    }
  } catch (err) {
    console.debug('disableWebPushNotifications silent fallback:', err);
  }
}

/**
 * Order alerts for store and courier screens. Unlike the customer
 * storefront, this must end with the device registered on the server, so
 * every failure is reported in plain Arabic instead of being skipped.
 */
export async function enableStaffPushNotifications(): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    throw new Error(/iPhone|iPad/i.test(navigator.userAgent)
      ? 'على آيفون: أضف لوحة التحكم إلى الشاشة الرئيسية من زر المشاركة ثم افتحها من هناك وفعّل التنبيهات.'
      : 'هذا المتصفح لا يدعم التنبيهات. استخدم Chrome أو Edge.');
  }
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('لم يُسمح بالتنبيهات. اسمح بها من إعدادات الموقع في المتصفح (رمز القفل بجوار العنوان) ثم أعد المحاولة.');
  }
  if (!(await isSupported().catch(() => false))) {
    throw new Error('هذا المتصفح لا يدعم تنبيهات الطلبات. استخدم Chrome أو Edge.');
  }
  try {
    localStorage.removeItem('sangoub_fcm_unauthorized_v2');
    sessionStorage.removeItem('sangoub_fcm_unauthorized_v2');
  } catch {}
  const registration = await navigator.serviceWorker.ready;
  await dropSubscriptionWithOldKey(registration);
  let token = '';
  let lastError: unknown = null;
  // A subscription left by an older version (another key or a dead push
  // endpoint) makes the token request fail; drop it once and ask again.
  for (let attempt = 0; attempt < 2 && !token; attempt++) {
    try {
      token = await getToken(firebaseMessaging(), { vapidKey, serviceWorkerRegistration: registration });
    } catch (error) {
      lastError = error;
      console.warn('Staff push token failed:', error);
      if (attempt === 0) await resetBrowserPushState(registration);
    }
  }
  if (!token) throw new Error(staffPushFailureMessage(lastError));
  await authenticatedApi('/api/notifications', { action: 'register-token', token, platform: 'web' });
}

/**
 * Forgets this browser's Firebase registration: the stored installation (a
 * stale one is refused by FCM as "missing required authentication
 * credential"), its messaging token and the push subscription. The next
 * token request then starts from a fresh, valid installation.
 */
async function resetBrowserPushState(registration: ServiceWorkerRegistration) {
  const messaging = firebaseMessaging();
  await deleteToken(messaging).catch(() => false);
  const old = await registration.pushManager.getSubscription().catch(() => null);
  await old?.unsubscribe().catch(() => false);
  // Firebase's own delete calls the server with the stale credential and
  // fails, keeping the entry; empty its stores directly instead.
  await deleteInstallations(getInstallations(messaging.app)).catch(() => undefined);
  await clearIndexedDbStore('firebase-installations-database', 'firebase-installations-store');
  await clearIndexedDbStore('firebase-messaging-database', 'firebase-messaging-store');
}

function clearIndexedDbStore(database: string, store: string): Promise<void> {
  return new Promise(resolve => {
    try {
      const open = indexedDB.open(database);
      open.onerror = () => resolve();
      open.onupgradeneeded = () => { open.transaction?.abort(); resolve(); };
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains(store)) { db.close(); resolve(); return; }
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).clear();
        tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); resolve(); };
      };
    } catch { resolve(); }
  });
}

/** Plain-Arabic reason for a failed alerts registration, with the browser's own words for support. */
export function staffPushFailureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  const text = raw.toLowerCase();
  let reason = 'تعذر تفعيل التنبيهات على هذا الجهاز الآن. أعد المحاولة بعد قليل.';
  if (text.includes('push service') || text.includes('aborterror') || text.includes('registration failed')) {
    reason = /brave/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : '') || ('brave' in (typeof navigator !== 'undefined' ? navigator : {}))
      ? 'متصفح Brave يوقف خدمة التنبيهات. فعّل «Use Google services for push messaging» من إعدادات الخصوصية فيه، أو استخدم Chrome.'
      : 'خدمة التنبيهات في المتصفح غير متاحة الآن. جرّب Chrome أو Edge بآخر تحديث، وتأكد أن الاتصال لا يحجب خدمات Google.';
  } else if (text.includes('permission') || text.includes('denied')) {
    reason = 'لم يُسمح بالتنبيهات. اسمح بها من رمز القفل بجوار عنوان الموقع ثم أعد المحاولة.';
  } else if (text.includes('network') || text.includes('failed to fetch')) {
    reason = 'انقطع الاتصال أثناء التفعيل. تأكد من الإنترنت ثم أعد المحاولة.';
  }
  if (raw) console.warn('Staff alerts registration failed:', raw);
  return reason;
}
