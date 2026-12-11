// HW Signing v2 service worker: tombstone (2.7.0).
//
// The page no longer uses Web Push or any service-worker feature.
// This worker exists only so a browser that still holds the old
// push worker replaces it: on activation it deletes the caches
// the old worker kept and unregisters itself. It has no fetch
// handler and intercepts nothing.
//
// The deletion is restricted to this app's own legacy caches
// (2.9.13): cache names on an origin are visible to every app
// served from it, and this page shares chetools.github.io with
// sibling apps whose caches are theirs, not this worker's to
// delete. The old push worker kept exactly one cache,
// 'hw-signing-v2-config' (the page URL stored at subscribe time);
// the filter below takes every name under the app's own
// 'hw-signing-v2' prefix and nothing else.

const LEGACY_CACHE_PREFIX = 'hw-signing-v2';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith(LEGACY_CACHE_PREFIX))
      .map((k) => caches.delete(k)));
    await self.registration.unregister();
  })());
});
