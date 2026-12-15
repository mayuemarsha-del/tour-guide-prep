// 离线缓存：同源文件先走网络，失败时用缓存；Supabase 请求不缓存
const CACHE = 'guide-754067ab22';
const CORE = ['./', 'index.html', 'app.js?v=754067ab22', 'app.css?v=754067ab22', 'mindmap.js?v=754067ab22', 'mindmap.css?v=754067ab22', 'interview.js?v=754067ab22', 'interview.css?v=754067ab22', 'bank.js?v=754067ab22', 'bank.css?v=754067ab22', 'docs.js?v=754067ab22', 'docs.css?v=754067ab22', 'data.json?v=754067ab22', 'dict.json?v=754067ab22', 'manifest.webmanifest', 'icon.svg', 'apple-touch-icon.png'];
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE).then(() => Promise.all([c.add(CDN).catch(() => {}), c.add('bank.enc?v=754067ab22').catch(() => {})]))).then(() => self.skipWaiting()));
});
const DOCS = 'guide-docs'; // 资料页：地址带内容校验值，内容变了地址就变，所以先用缓存，换版本也不清
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== DOCS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (!same && req.url !== CDN) return;
  if (same && /\/docs\/.+\.enc$/.test(url.pathname) && url.searchParams.has('h')) {
    e.respondWith(caches.open(DOCS).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }))));
    return;
  }
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && (same || req.url === CDN)) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: false }).then(r => r || caches.match(req, { ignoreSearch: true })))
  );
});
