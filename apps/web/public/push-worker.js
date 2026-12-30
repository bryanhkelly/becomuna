/* global self, URL */
// Web push for Becomuna notifications (0141-notification-web-push).
// A push carries only a title, a generic body and a link into the app; the
// details stay behind sign-in. Opening the notification focuses an open
// Becomuna tab or opens the link.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function sameOriginPath(value) {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//')
  )
    return '/notifications';
  return value;
}

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  const title =
    typeof message.title === 'string' && message.title
      ? message.title
      : 'New notification';
  event.waitUntil(
    Promise.all([
      // Open Becomuna tabs show it in the bell at once.
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((windows) => {
          for (const client of windows)
            client.postMessage({ type: 'becomuna.notification' });
        }),
      self.registration.showNotification(title, {
        body: typeof message.body === 'string' ? message.body : '',
        tag: typeof message.tag === 'string' ? message.tag : undefined,
        data: { url: sameOriginPath(message.url) },
      }),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(
    sameOriginPath(event.notification.data && event.notification.data.url),
    self.location.origin,
  ).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windows) => {
        for (const client of windows) {
          if (
            new URL(client.url).origin === self.location.origin &&
            'navigate' in client
          )
            return client.focus().then(() => client.navigate(url));
        }
        return self.clients.openWindow(url);
      }),
  );
});
