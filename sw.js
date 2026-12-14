// 离线缓存：同源文件先走网络，失败时用缓存；Supabase 请求不缓存
const CACHE = 'guide-b19f0bf566';
const CORE = ['./', 'index.html', 'app.js?v=b19f0bf566', 'app.css?v=b19f0bf566', 'data.json?v=b19f0bf566', 'manifest.webmanifest', 'icon.svg', 'apple-touch-icon.png'];
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE).then(() => c.add(CDN).catch(() => {}))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (!same && req.url !== CDN) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && (same || req.url === CDN)) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: false }).then(r => r || caches.match(req, { ignoreSearch: true })))
  );
});
