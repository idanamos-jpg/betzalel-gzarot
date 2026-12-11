const C="betzalel-v25";const SHELL=["./","index.html","app.js?v=25","export.js?v=1","firebase-config.js","manifest.webmanifest","icon-192.png","icon-512.png"];
// התראות בוקר (Firebase Cloud Messaging) – הודעות עם notification מוצגות אוטומטית
try {
  importScripts("https://www.gstatic.com/firebasejs/12.6.0/firebase-app-compat.js", "https://www.gstatic.com/firebasejs/12.6.0/firebase-messaging-compat.js");
  firebase.initializeApp({ apiKey: "AIzaSyBPhgqkq7bMC7Gb6O7oJRl77Q0Wb5oeSF0", authDomain: "status-dirot.firebaseapp.com", projectId: "status-dirot", storageBucket: "status-dirot.firebasestorage.app", messagingSenderId: "789051480366", appId: "1:789051480366:web:9615fc87a22d7fc53102bf" });
  firebase.messaging();
} catch (e) {}
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("betzalel-")&&x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener("notificationclick",e=>{e.notification.close();e.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(ws=>{for(const w of ws)if(w.url.includes("/betzalel-gzarot/"))return w.focus();return clients.openWindow("./#today");}));});
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(e.request.method!=="GET"||u.origin!==location.origin||!u.pathname.includes("/betzalel-gzarot/"))return;
  e.respondWith(fetch(e.request,{cache:"no-cache"}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)))});
