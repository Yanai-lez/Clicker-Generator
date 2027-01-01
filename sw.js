// Clicker Generator service worker (v13).
// - Navigations, index, version.json, manifest: NETWORK-FIRST so a
//   new deploy is picked up immediately; cache is offline fallback
//   only. Keeps the in-page version auto-update working.
// - Versioned assets (?v=38): CACHE-FIRST; the query changes every
//   release so a cached copy can never be stale for its URL.
// - Other same-origin GETs: stale-while-revalidate.
// Bump CACHE every release; old caches deleted on activate.
"use strict";
var CACHE = "clicker-generator-v38";
var CORE = ["./", "./index.html", "./style.css?v=38", "./mesh.js?v=38",
  "./preview3d.js?v=38", "./app.js?v=38", "./manifest.webmanifest?v=38",
  "./icons/icon-192.svg?v=38", "./icons/icon-512.svg?v=38"];
self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE)
    .then(function (c) { return c.addAll(CORE); })
    .then(function () { return self.skipWaiting(); })
    .catch(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
function isNetworkFirst(url, request) {
  if (request.mode === "navigate") return true;
  var p = url.pathname;
  return p.endsWith("/") || p.endsWith("/index.html") ||
    p.endsWith("/version.json") || p.endsWith("/manifest.webmanifest");
}
function isVersionedAsset(url) { return /[?&]v=\d+/.test(url.search); }
function putInCache(request, response) {
  var copy = response.clone();
  caches.open(CACHE).then(function (c) { c.put(request, copy); });
  return response;
}
self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (isNetworkFirst(url, request)) {
    event.respondWith(fetch(request)
      .then(function (r) { return putInCache(request, r); })
      .catch(function () {
        return caches.match(request, { ignoreSearch: true })
          .then(function (hit) { return hit || caches.match("./index.html"); });
      }));
    return;
  }
  if (isVersionedAsset(url)) {
    event.respondWith(caches.match(request).then(function (hit) {
      return hit || fetch(request).then(function (r) { return putInCache(request, r); });
    }));
    return;
  }
  event.respondWith(caches.match(request).then(function (hit) {
    var network = fetch(request)
      .then(function (r) { return putInCache(request, r); })
      .catch(function () { return hit; });
    return hit || network;
  }));
});
