// Service worker for Web Push "going live" notifications.
self.addEventListener("install", (e) => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: "Pull Bid Live", body: event.data?.text?.() || "" }; }
  if (data.callId && (!data.expiresAt || !Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt) <= Date.now())) return;
  const title = data.title || "Going live now 🔴";
  const opts = {
    body: data.body || "Tap to join the stream",
    icon: data.icon || "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: data.url || "/live", callId: data.callId, expiresAt: data.expiresAt },
    tag: data.tag || "going-live",
    renotify: !data.callId,
  };
  event.waitUntil(self.registration.showNotification(title, opts));
});

// The open app re-reads the current member's invitations; remove notifications no longer present.
self.addEventListener('message', event => {
  if (event.data?.type !== 'private-call-notifications' || !Array.isArray(event.data.callIds)) return;
  const current = new Set(event.data.callIds);
  event.waitUntil((async () => {
    const notifications = await self.registration.getNotifications();
    for (const notification of notifications) {
      const id = notification.data?.callId;
      if (id && (!current.has(id) || Date.parse(notification.data.expiresAt) <= Date.now())) notification.close();
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.notification.data?.callId && Date.parse(event.notification.data.expiresAt) <= Date.now()) return;
  const url = event.notification.data?.url || "/";
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if ("focus" in c) { c.navigate?.(url); return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
