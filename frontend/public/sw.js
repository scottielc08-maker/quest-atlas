// Network-only service worker: makes the app installable and shows phone notifications (no offline cache, so never stale).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = {}; }
  // iOS revokes permission if a push doesn't show a visible notification, so always show one.
  event.waitUntil(self.registration.showNotification(data.title || "ViceQuest", {
    body: data.body || "You've got something coming up.",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: data.tag || "vicequest",
    renotify: true,
    data: { url: data.url || "/" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find((c) => c.url.startsWith(self.location.origin));
    // App already open: focus it and tell it where to go (e.g. straight to a shared mission's Accept/Deny).
    if (open) { await open.focus(); open.postMessage({ type: "vq-open", url: target }); return; }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
