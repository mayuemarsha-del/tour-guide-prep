// 离线缓存：同源文件先走网络，失败时用缓存；Supabase 请求不缓存
const CACHE = 'guide-1fdb02870c';
const CORE = ['./', 'index.html', 'app.js?v=1fdb02870c', 'app.css?v=1fdb02870c', 'mindmap.js?v=1fdb02870c', 'mindmap.css?v=1fdb02870c', 'interview.js?v=1fdb02870c', 'interview.css?v=1fdb02870c', 'bank.js?v=1fdb02870c', 'bank.css?v=1fdb02870c', 'data.json?v=1fdb02870c', 'dict.json?v=1fdb02870c', 'manifest.webmanifest', 'icon.svg', 'apple-touch-icon.png'];
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE).then(() => Promise.all([c.add(CDN).catch(() => {}), c.add('bank.enc?v=1fdb02870c').catch(() => {})]))).then(() => self.skipWaiting()));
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
