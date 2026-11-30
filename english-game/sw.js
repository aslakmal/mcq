// 1. Force the new Service Worker to take over immediately
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

// 2. Delete all caches and unregister this Service Worker
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => caches.delete(cacheName))
      );
    }).then(() => {
      return self.registration.unregister();
    }).then(() => {
      return self.clients.matchAll();
    }).then((clients) => {
      // Force all open tabs/windows of the PWA to reload cleanly
      clients.forEach((client) => client.navigate(client.url));
    })
  );
});
