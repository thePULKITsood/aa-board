/* Newest version first; the last copy when there is no signal. data.json is stored encrypted, as downloaded. */
var C = "aa-v1";
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  var key = u.origin + u.pathname;
  e.respondWith(fetch(e.request, { cache: "no-store" }).then(function (r) {
    if (r.ok) { var copy = r.clone(); e.waitUntil(caches.open(C).then(function (c) { return c.put(key, copy); })); }
    return r;
  }).catch(function () { return caches.match(key).then(function (r) { return r || Response.error(); }); }));
});
