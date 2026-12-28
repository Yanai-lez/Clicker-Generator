// Clicker Generator does not use a service worker.
// If an old registration ever points at this file, this worker takes
// over, clears every cache, unregisters itself and reloads clients
// once so they get the current site straight from the network.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (event) {
  event.waitUntil((async function () {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map(function (k) { return caches.delete(k); }));
    } catch (e) {}
    try { await self.registration.unregister(); } catch (e) {}
    try {
      const clients = await self.clients.matchAll({ type: "window" });
      clients.forEach(function (c) { c.navigate(c.url); });
    } catch (e) {}
  })());
});
self.addEventListener("fetch", function () { /* network default */ });
