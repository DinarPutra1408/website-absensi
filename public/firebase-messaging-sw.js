// public/firebase-messaging-sw.js
// Menampilkan pengingat kegiatan walau aplikasi/browser sedang ditutup.
// Server mengirim pesan "data saja" (judul, isi, url, tag, penting) supaya notifikasi tidak muncul dobel.
importScripts('https://www.gstatic.com/firebasejs/12.14.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.14.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyDTo3YBgEJ92PHn4cfEdAbGMi63P2LxUZk',
  authDomain: 'mm-tandes-notif-2afcd.firebaseapp.com',
  projectId: 'mm-tandes-notif-2afcd',
  storageBucket: 'mm-tandes-notif-2afcd.firebasestorage.app',
  messagingSenderId: '1020142878181',
  appId: '1:1020142878181:web:6f4855cd5b7090ed6a830c'
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const d = payload.data || {};
  const n = payload.notification || {};
  const opsi = {
    body: d.isi || n.body || 'Ada kegiatan mendatang.',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    vibrate: [200, 100, 200],
    data: { url: d.url || '/' }
  };
  // Pengingat kegiatan yang sama saling menggantikan (tidak menumpuk), tapi tetap berbunyi
  if (d.tag) {
    opsi.tag = d.tag;
    opsi.renotify = true;
  }
  if (d.penting) opsi.requireInteraction = true;
  return self.registration.showNotification(d.judul || n.title || '🔔 Pengingat Kegiatan', opsi);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const tujuan = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((jendela) => {
      // Aplikasi sudah terbuka: cukup tampilkan ke depan
      for (const c of jendela) {
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) return c.focus();
      }
      if (clients.openWindow) return clients.openWindow(tujuan);
    })
  );
});
