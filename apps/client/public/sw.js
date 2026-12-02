/* SaAnMi APP – Service Worker für Web-Push (kostenlos, auch iPhone als Home-Bildschirm-App).
 * Bewusst ohne Offline-Zwischenspeicher: Die App lädt immer die aktuelle Version. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** Ziel beim Antippen – entspricht der Weiterleitung auf der Benachrichtigungsseite. */
function targetUrl(data) {
  const d = data || {};
  const q = (v) => encodeURIComponent(String(v));
  if (d.kind === 'event' && d.event_id) return '/calendar/edit?id=' + q(d.event_id);
  if (d.kind === 'message' && d.conversation_id) return '/messages/' + q(d.conversation_id);
  if (d.kind === 'locator') return '/locator';
  if (d.kind === 'trip' && d.trip_id) return '/trips/' + q(d.trip_id);
  if (d.kind === 'document' && d.document_id) return '/documents/' + q(d.document_id);
  if (d.kind === 'gallery' && d.photo_id) return '/gallery/photo?id=' + q(d.photo_id);
  if (d.kind === 'gallery' && d.album_id) return '/gallery/' + q(d.album_id);
  if (d.kind === 'board' && d.post_id) return '/board/' + q(d.post_id);
  if (d.kind === 'budget') return '/budget';
  if (d.kind === 'task' && d.task_id) return '/tasks/edit?id=' + q(d.task_id);
  return '/notifications';
}

self.addEventListener('push', (event) => {
  let msg = { title: 'SaAnMi APP', body: '', data: {} };
  try {
    if (event.data) msg = Object.assign(msg, event.data.json());
  } catch {
    if (event.data) msg.body = event.data.text();
  }
  const data = Object.assign({}, msg.data, { url: targetUrl(msg.data) });
  event.waitUntil(
    self.registration.showNotification(msg.title, {
      body: msg.body,
      data: data,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.notification_id || undefined,
      lang: 'de',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/notifications';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if ('navigate' in client) client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
