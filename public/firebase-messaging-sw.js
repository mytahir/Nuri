/* eslint-disable no-restricted-globals */
/* noor-smart Firebase Cloud Messaging Background & Foreground Push Worker */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json() || {};
  } catch {
    payload = { notification: { title: 'noor-smart', body: event.data.text() } };
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || 'noor-smart Notification';
  const body = notif.body || data.body || 'You have a new update in noor-smart.';
  const notificationType = data.notificationType || '';
  const requestId = data.requestId || '';
  const targetRole = data.targetRole || '';
  const tag = requestId
    ? `nuur-req-${requestId}-${notificationType || 'update'}`
    : notif.tag || `nuur-push-${Date.now()}`;

  const clientPayload = {
    title,
    body,
    notificationType,
    requestId,
    targetRole,
    url: data.url || '/',
  };

  const options = {
    body,
    icon: notif.icon || '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    data: clientPayload,
  };

  event.waitUntil(
    (async () => {
      try {
        const clientList = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of clientList) {
          client.postMessage({
            type: 'NUUR_FCM_PUSH',
            payload: clientPayload,
          });
        }
      } catch {
        // Ignore client postMessage errors
      }
      await self.registration.showNotification(title, options);
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'NUUR_NOTIFICATION_CLICK',
            data,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
