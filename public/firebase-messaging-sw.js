/* eslint-disable no-restricted-globals */
/* noor-smart Firebase Cloud Messaging Background Push Worker */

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
  const tag =
    data.requestId
      ? `nuur-req-${data.requestId}-${data.notificationType || 'update'}`
      : notif.tag || 'nuur-push';

  const options = {
    body,
    icon: notif.icon || '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    data: {
      url: data.url || '/',
      notificationType: data.notificationType || '',
      requestId: data.requestId || '',
      targetRole: data.targetRole || '',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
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
