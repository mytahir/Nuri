import { User } from 'firebase/auth';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported as isMessagingSupported,
  MessagePayload,
  Messaging,
  onMessage,
} from 'firebase/messaging';
import {
  deleteUserFcmToken,
  firebaseApp,
  listMyFcmTokens,
  saveUserFcmToken,
} from './firebaseService';
import { AccountType, FcmNotificationType, ForegroundNotificationBanner } from '../types/spaceScan';

export const FCM_VAPID_KEY =
  import.meta.env.VITE_FIREBASE_VAPID_KEY ||
  'BCT_Du4DhZvcCGB154NkEE5TbwOY5mC0BgTOBIrXXsvGzQf8J6U20Dtsy6dKoy2ux9wfMPzoUD5-Am3LAcoNk58';

const FCM_SW_URL = '/firebase-messaging-sw.js';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const STORAGE_KEY_TOKEN = 'nuur_fcm_active_token';

let messagingPromise: Promise<Messaging | null> | null = null;

async function getMessagingInstance(): Promise<Messaging | null> {
  if (typeof window === 'undefined') return null;
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  if (!messagingPromise) {
    messagingPromise = isMessagingSupported()
      .then((supported) => (supported ? getMessaging(firebaseApp) : null))
      .catch(() => null);
  }
  return messagingPromise;
}

async function getOrRegisterFcmServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register(FCM_SW_URL, {
      scope: FCM_SW_SCOPE,
    });
    return registration;
  } catch (err) {
    console.warn('[FCM] Service worker registration failed:', err);
    return null;
  }
}

export async function checkFcmSupport(): Promise<boolean> {
  const inst = await getMessagingInstance();
  return inst !== null;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function getStoredLocalFcmToken(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY_TOKEN);
  } catch {
    return null;
  }
}

function setStoredLocalFcmToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(STORAGE_KEY_TOKEN, token);
    } else {
      window.localStorage.removeItem(STORAGE_KEY_TOKEN);
    }
  } catch {
    // ignore storage errors
  }
}

async function syncTokenWithServer(
  user: User,
  endpoint: '/api/notifications/register-token' | '/api/notifications/unregister-token',
  payload: Record<string, unknown>
): Promise<void> {
  try {
    const idToken = await user.getIdToken();
    await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.warn('[FCM] Server token sync warning:', err);
  }
}

export async function enableFcmNotifications(
  user: User,
  role: AccountType,
  options?: { promptUser?: boolean }
): Promise<{ ok: boolean; token?: string; permission: NotificationPermission | 'unsupported'; reason?: string }> {
  const messaging = await getMessagingInstance();
  if (!messaging) {
    return {
      ok: false,
      permission: getBrowserNotificationPermission(),
      reason: 'Push notifications are not supported in this browser context.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default' && options?.promptUser !== false) {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      reason:
        permission === 'denied'
          ? 'Notifications are blocked in your browser settings. Please allow notifications for this site and try again.'
          : 'Notification permission was dismissed.',
    };
  }

  const registration = await getOrRegisterFcmServiceWorker();
  if (!registration) {
    return {
      ok: false,
      permission,
      reason: 'Could not register background notification service worker.',
    };
  }

  try {
    const token = await getToken(messaging, {
      vapidKey: FCM_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return {
        ok: false,
        permission,
        reason: 'Firebase Cloud Messaging did not return a registration token.',
      };
    }

    setStoredLocalFcmToken(token);
    await saveUserFcmToken(user, token, role);
    await syncTokenWithServer(user, '/api/notifications/register-token', {
      token,
      role,
    });

    return { ok: true, token, permission };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      permission,
      reason: msg,
    };
  }
}

export async function syncExistingFcmTokenSilently(
  user: User,
  role: AccountType
): Promise<{ active: boolean; tokenCount: number }> {
  const permission = getBrowserNotificationPermission();
  if (permission !== 'granted') {
    try {
      const existing = await listMyFcmTokens(user.uid);
      return { active: false, tokenCount: existing.length };
    } catch {
      return { active: false, tokenCount: 0 };
    }
  }

  const res = await enableFcmNotifications(user, role, { promptUser: false });
  if (res.ok) {
    return { active: true, tokenCount: 1 };
  }
  return { active: false, tokenCount: 0 };
}

export async function disableFcmNotifications(user: User): Promise<void> {
  const stored = getStoredLocalFcmToken();
  const messaging = await getMessagingInstance();

  if (messaging) {
    try {
      await deleteToken(messaging);
    } catch {
      // ignore deleteToken failures
    }
  }

  if (stored) {
    try {
      await deleteUserFcmToken(user, stored);
    } catch {
      // ignore Firestore cleanup failure
    }
    await syncTokenWithServer(user, '/api/notifications/unregister-token', { token: stored });
    setStoredLocalFcmToken(null);
  }
}

export async function subscribeForegroundFcmMessages(
  onBanner: (banner: ForegroundNotificationBanner) => void
): Promise<() => void> {
  const messaging = await getMessagingInstance();
  if (!messaging) return () => {};

  const unsub = onMessage(messaging, (payload: MessagePayload) => {
    const title = payload.notification?.title || payload.data?.title || 'noor-smart Notification';
    const body = payload.notification?.body || payload.data?.body || 'You have a new update.';
    const notificationType = payload.data?.notificationType as FcmNotificationType | undefined;
    const requestId = payload.data?.requestId;
    const targetRole = payload.data?.targetRole as AccountType | undefined;

    onBanner({
      id: `fcm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      body,
      notificationType,
      requestId,
      targetRole,
    });

    if (requestId) {
      void showCoalescedBrowserNotification({
        title,
        body,
        tag: `nuur-req-${requestId}-${notificationType || 'update'}`,
        data: {
          notificationType: notificationType || '',
          requestId,
          targetRole: targetRole || '',
          url: '/',
        },
      });
    }
  });

  return unsub;
}

export async function showCoalescedBrowserNotification(params: {
  title: string;
  body: string;
  tag: string;
  data?: Record<string, string>;
}): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const reg = await getOrRegisterFcmServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(params.title, {
        body: params.body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: params.tag,
        data: params.data || { url: '/' },
      });
    }
  } catch {
    // ignore OS notification display failures
  }
}

export async function notifyBusinessOnNewRequest(params: {
  user: User;
  businessId: string;
  businessName: string;
  requestId: string;
  roomType: string;
  customerName: string;
}): Promise<void> {
  try {
    const idToken = await params.user.getIdToken();
    await fetch('/api/notifications/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        targetUid: params.businessId,
        targetRole: 'business',
        notificationType: 'new_store_request',
        requestId: params.requestId,
        title: `New ${params.roomType} Scan Request`,
        body: `${params.customerName} shared room photos & dimensions with ${params.businessName}.`,
      }),
    });
  } catch (err) {
    console.warn('[FCM] Failed to dispatch business request notification:', err);
  }
}

export function isNotificationAllowedByPreferences(
  notificationType: FcmNotificationType | undefined,
  prefs: {
    orderQuotes: boolean;
    orderStatus: boolean;
    promoOffers: boolean;
    promoRestocks: boolean;
  }
): boolean {
  switch (notificationType) {
    case 'quote_ready':
      return prefs.orderQuotes;
    case 'order_status':
      return prefs.orderStatus;
    case 'promo_offer':
      return prefs.promoOffers;
    case 'promo_restock':
      return prefs.promoRestocks;
    default:
      return true;
  }
}

export async function syncPreferencesWithServer(
  user: User,
  prefs: {
    orderQuotes: boolean;
    orderStatus: boolean;
    promoOffers: boolean;
    promoRestocks: boolean;
  }
): Promise<void> {
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/notifications/preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(prefs),
    });
  } catch {
    // non-fatal; Firestore remains source of truth
  }
}

export async function notifyCustomerOnQuoteSent(params: {
  user: User;
  clientUid: string;
  businessName: string;
  requestId: string;
  roomType: string;
  formattedPrice: string;
}): Promise<void> {
  try {
    const idToken = await params.user.getIdToken();
    await fetch('/api/notifications/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        targetUid: params.clientUid,
        targetRole: 'client',
        notificationType: 'quote_ready',
        requestId: params.requestId,
        title: `${params.businessName} sent your AI Design & Quote`,
        body: `Your ${params.roomType} quote (${params.formattedPrice}) and staged room preview are ready.`,
      }),
    });
  } catch (err) {
    console.warn('[FCM] Failed to dispatch customer quote notification:', err);
  }
}

export async function notifyCustomerOnOrderStatus(params: {
  user: User;
  clientUid: string;
  businessName: string;
  requestId: string;
  roomType: string;
  statusLabel: string;
}): Promise<void> {
  try {
    const idToken = await params.user.getIdToken();
    await fetch('/api/notifications/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        targetUid: params.clientUid,
        targetRole: 'client',
        notificationType: 'order_status',
        requestId: params.requestId,
        title: `${params.businessName} updated your ${params.roomType} request`,
        body: `Status changed to "${params.statusLabel}". Open noor-smart to check progress.`,
      }),
    });
  } catch (err) {
    console.warn('[FCM] Failed to dispatch customer order status notification:', err);
  }
}
