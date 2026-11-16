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
  (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim() ||
  'BCT_Du4DhZvcCGB154NkEE5TbwOY5mC0BgTOBIrXXsvGzQf8J6U20Dtsy6dKoy2ux9wfMPzoUD5-Am3LAcoNk58';

const FCM_SW_URL = '/firebase-messaging-sw.js';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const STORAGE_KEY_TOKEN = 'nuur_fcm_active_token';

let messagingPromise: Promise<Messaging | null> | null = null;

export function isEmbeddedIframeContext(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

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

async function waitForServiceWorkerActive(
  registration: ServiceWorkerRegistration
): Promise<ServiceWorkerRegistration> {
  if (registration.active && registration.active.state === 'activated') {
    return registration;
  }

  const worker = registration.installing || registration.waiting || registration.active;
  if (!worker || worker.state === 'activated') {
    return registration;
  }

  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 6000);
    const onStateChange = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        window.clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve();
      }
    };
    worker.addEventListener('statechange', onStateChange);
  });

  return registration;
}

async function getOrRegisterFcmServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register(FCM_SW_URL, {
      scope: FCM_SW_SCOPE,
    });
    await waitForServiceWorkerActive(registration);
    if (!registration.active) {
      try {
        await registration.update();
        await waitForServiceWorkerActive(registration);
      } catch {
        // ignore update error
      }
    }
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
): Promise<{ ok: boolean; error?: string }> {
  try {
    const idToken = await user.getIdToken();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: data.error || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[FCM] Server token sync warning:', msg);
    return { ok: false, error: msg };
  }
}

export async function enableFcmNotifications(
  user: User,
  role: AccountType,
  options?: { promptUser?: boolean }
): Promise<{ ok: boolean; token?: string; permission: NotificationPermission | 'unsupported'; reason?: string }> {
  const messaging = await getMessagingInstance();
  if (!messaging) {
    const isIosSafari =
      typeof navigator !== 'undefined' && /iP(hone|ad|od)/.test(navigator.userAgent);
    return {
      ok: false,
      permission: getBrowserNotificationPermission(),
      reason: isIosSafari
        ? 'On iOS, tap Share -> Add to Home Screen and open noor-smart from your Home Screen to enable push alerts.'
        : 'Push notifications are not supported in this browser context.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default' && options?.promptUser !== false) {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = Notification.permission;
    }
  }

  if (permission !== 'granted') {
    const inIframe = isEmbeddedIframeContext();
    return {
      ok: false,
      permission,
      reason:
        permission === 'denied'
          ? inIframe
            ? 'Embedded preview frames block notification permissions. Open the app in a full browser tab to enable push alerts.'
            : 'Notifications are blocked in your browser settings. Please allow notifications for this site and try again.'
          : inIframe
            ? 'Notification prompt was blocked inside the preview frame. Open the app in a new tab to grant push permission.'
            : 'Notification permission was dismissed.',
    };
  }

  const registration = await getOrRegisterFcmServiceWorker();
  if (!registration || !registration.active) {
    return {
      ok: false,
      permission,
      reason: 'Background notification service worker failed to activate. Reload the page and try again.',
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

    // Save in both client Firestore and server Admin Firestore for maximum reliability
    const [clientSaveResult, serverSaveResult] = await Promise.allSettled([
      saveUserFcmToken(user, token, role),
      syncTokenWithServer(user, '/api/notifications/register-token', {
        token,
        role,
        platform: typeof navigator !== 'undefined' ? (navigator.platform || 'web').slice(0, 64) : 'web',
        userAgent: typeof navigator !== 'undefined' ? (navigator.userAgent || '').slice(0, 300) : '',
      }),
    ]);

    if (
      clientSaveResult.status === 'rejected' &&
      (serverSaveResult.status === 'rejected' || !serverSaveResult.value.ok)
    ) {
      return {
        ok: false,
        permission,
        reason: 'Obtained push token, but failed to store it for delivery. Please try again.',
      };
    }

    return { ok: true, token, permission };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[FCM] getToken/register failed:', msg);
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
): Promise<{ active: boolean; tokenCount: number; reason?: string }> {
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
  return { active: false, tokenCount: 0, reason: res.reason };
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
  const seenKeys = new Map<string, number>();

  const emitBannerOnce = (raw: {
    title: string;
    body: string;
    notificationType?: FcmNotificationType;
    requestId?: string;
    targetRole?: AccountType;
    fromSw?: boolean;
  }) => {
    const key = `${raw.requestId || raw.title}:${raw.notificationType || 'msg'}`;
    const now = Date.now();
    const prevTs = seenKeys.get(key);
    if (prevTs && now - prevTs < 4000) return;
    seenKeys.set(key, now);

    onBanner({
      id: `fcm_${now}_${Math.random().toString(36).slice(2, 6)}`,
      title: raw.title,
      body: raw.body,
      notificationType: raw.notificationType,
      requestId: raw.requestId,
      targetRole: raw.targetRole,
    });

    // Only call showCoalescedBrowserNotification if triggered by onMessage directly (not from SW push, which already showed it)
    if (!raw.fromSw && raw.requestId) {
      void showCoalescedBrowserNotification({
        title: raw.title,
        body: raw.body,
        tag: `nuur-req-${raw.requestId}-${raw.notificationType || 'update'}`,
        data: {
          notificationType: raw.notificationType || '',
          requestId: raw.requestId,
          targetRole: raw.targetRole || '',
          url: '/',
        },
      });
    }
  };

  let unsubSdk: (() => void) | null = null;
  if (messaging) {
    unsubSdk = onMessage(messaging, (payload: MessagePayload) => {
      const title = payload.notification?.title || payload.data?.title || 'noor-smart Notification';
      const body = payload.notification?.body || payload.data?.body || 'You have a new update.';
      const notificationType = payload.data?.notificationType as FcmNotificationType | undefined;
      const requestId = payload.data?.requestId;
      const targetRole = payload.data?.targetRole as AccountType | undefined;

      emitBannerOnce({ title, body, notificationType, requestId, targetRole, fromSw: false });
    });
  }

  const onSwMessage = (event: MessageEvent) => {
    const msg = event.data as
      | {
          type?: string;
          payload?: {
            title?: string;
            body?: string;
            notificationType?: FcmNotificationType;
            requestId?: string;
            targetRole?: AccountType;
          };
        }
      | undefined;
    if (msg?.type === 'NUUR_FCM_PUSH' && msg.payload) {
      emitBannerOnce({
        title: msg.payload.title || 'noor-smart Notification',
        body: msg.payload.body || 'You have a new update.',
        notificationType: msg.payload.notificationType,
        requestId: msg.payload.requestId,
        targetRole: msg.payload.targetRole,
        fromSw: true,
      });
    }
  };

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onSwMessage);
  }

  return () => {
    if (unsubSdk) unsubSdk();
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
  };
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
    if (reg && reg.active && typeof reg.showNotification === 'function') {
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

export interface DispatchPushResult {
  ok: boolean;
  sent: number;
  failed: number;
  reason?: string;
  skippedByPreference?: boolean;
}

async function postNotificationDispatch(
  user: User,
  endpoint: '/api/notifications/send' | '/api/notifications/test',
  body: Record<string, unknown>
): Promise<DispatchPushResult> {
  try {
    const idToken = await user.getIdToken();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      sent?: number;
      failed?: number;
      reason?: string;
      error?: string;
      skippedByPreference?: boolean;
      errors?: Array<{ code?: string; message?: string }>;
    };

    if (!res.ok) {
      const reason = data.error || data.reason || `HTTP ${res.status}`;
      console.warn(`[FCM] ${endpoint} failed:`, reason);
      return { ok: false, sent: 0, failed: 0, reason };
    }

    if ((data.failed || 0) > 0 && Array.isArray(data.errors) && data.errors.length > 0) {
      console.warn(`[FCM] ${endpoint} delivery failure:`, data.errors);
    }

    return {
      ok: true,
      sent: data.sent || 0,
      failed: data.failed || 0,
      skippedByPreference: data.skippedByPreference,
      reason:
        data.reason ||
        (Array.isArray(data.errors) && data.errors[0]?.message ? data.errors[0].message : undefined),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[FCM] ${endpoint} network error:`, msg);
    return { ok: false, sent: 0, failed: 0, reason: msg };
  }
}

export async function sendTestPushNotification(
  user: User,
  role: AccountType
): Promise<DispatchPushResult> {
  return postNotificationDispatch(user, '/api/notifications/test', { role });
}

export async function notifyBusinessOnNewRequest(params: {
  user: User;
  businessId: string;
  businessName: string;
  requestId: string;
  roomType: string;
  customerName: string;
}): Promise<DispatchPushResult> {
  return postNotificationDispatch(params.user, '/api/notifications/send', {
    targetUid: params.businessId,
    targetRole: 'business',
    notificationType: 'new_store_request',
    requestId: params.requestId,
    title: `New ${params.roomType} Scan Request`,
    body: `${params.customerName} shared room photos & dimensions with ${params.businessName}.`,
  });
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
}): Promise<DispatchPushResult> {
  return postNotificationDispatch(params.user, '/api/notifications/send', {
    targetUid: params.clientUid,
    targetRole: 'client',
    notificationType: 'quote_ready',
    requestId: params.requestId,
    title: `${params.businessName} sent your Design & Quote`,
    body: `Your ${params.roomType} quote (${params.formattedPrice}) and staged room preview are ready.`,
  });
}

export async function notifyCustomerOnOrderStatus(params: {
  user: User;
  clientUid: string;
  businessName: string;
  requestId: string;
  roomType: string;
  statusLabel: string;
}): Promise<DispatchPushResult> {
  return postNotificationDispatch(params.user, '/api/notifications/send', {
    targetUid: params.clientUid,
    targetRole: 'client',
    notificationType: 'order_status',
    requestId: params.requestId,
    title: `${params.businessName} updated your ${params.roomType} request`,
    body: `Status changed to "${params.statusLabel}". Open noor-smart to check progress.`,
  });
}

export async function notifyBusinessOnCustomerResponse(params: {
  user: User;
  businessId: string;
  customerName: string;
  requestId: string;
  roomType: string;
  title: string;
  body: string;
}): Promise<DispatchPushResult> {
  return postNotificationDispatch(params.user, '/api/notifications/send', {
    targetUid: params.businessId,
    targetRole: 'business',
    notificationType: 'order_status',
    requestId: params.requestId,
    title: params.title,
    body: params.body,
  });
}
