/* ORBIT — shows the new-order alerts on phones (Android needs a service worker for notifications).
   It does not cache or change any page or request. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close(); const view = (e.notification.data && e.notification.data.view) || 'shop';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => /\/(index|mobile)\.html|\/$/.test(new URL(c.url).pathname)) || list[0];
    if (w) { w.postMessage({ orbit: 'open', view }); return w.focus(); }
    return self.clients.openWindow('./mobile.html');
  }));
});
