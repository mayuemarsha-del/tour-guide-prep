// 离线缓存：同源文件先走网络，失败时用缓存；Supabase 请求不缓存
const CACHE = 'guide-4346df2dd4';
const CORE = ['./', 'index.html', 'app.js?v=4346df2dd4', 'app.css?v=4346df2dd4', 'mindmap.js?v=4346df2dd4', 'mindmap.css?v=4346df2dd4', 'interview.js?v=4346df2dd4', 'interview.css?v=4346df2dd4', 'bank.js?v=4346df2dd4', 'bank.css?v=4346df2dd4', 'docs.js?v=4346df2dd4', 'docs.css?v=4346df2dd4', 'asr.js?v=4346df2dd4', 'marked.min.js?v=4346df2dd4', 'data.json?v=4346df2dd4', 'dict.json?v=4346df2dd4', 'manifest.webmanifest', 'icon.svg', 'apple-touch-icon.png'];
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE).then(() => Promise.all([c.add('bank.enc?v=4346df2dd4').catch(() => {}), c.add('pages.json?v=4346df2dd4').catch(() => {})]))).then(() => self.skipWaiting()));
});
const DOCS = 'guide-docs', ASR = 'guide-asr'; // 资料页：地址带内容校验值，内容变了地址就变，所以先用缓存，换版本也不清
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== DOCS && k !== ASR).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
  if (same && url.pathname.includes('/asr/')) { // 识别模型和运行库：很大且不会变，先用手机里存的，换版本也不清
    e.respondWith(caches.open(ASR).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok && res.status === 200) c.put(req, res.clone()); return res; }))));
    return;
  }
  if (same && /\/tts\/[0-9a-z]+\.mp3$/.test(url.pathname)) return; // 朗读音频交给浏览器自己的缓存（播放器会分段请求，不适合放进离线缓存）
  // 带版本号（?v=）的文件内容不会变：先用手机里存的，没有才下载。国内访问 GitHub 时快时慢，先等网络会让页面空白很久
  if (same && url.searchParams.has('v')) {
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }))));
    return;
  }
  // 其余（网页入口等）：先上网取新的，3 秒没回来就用手机里存的，网络回来后再更新存的那份
  e.respondWith(new Promise(resolve => {
    let done = false;
    const fromCache = () => caches.match(req, { ignoreSearch: false }).then(r => r || caches.match(req, { ignoreSearch: true }));
    const net = fetch(req).then(res => {
      if (res.ok && (same || req.url === CDN)) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    });
    const timer = setTimeout(() => fromCache().then(r => { if (r && !done) { done = true; resolve(r); } }), 3000);
    net.then(res => { if (!done) { done = true; clearTimeout(timer); resolve(res); } })
      .catch(() => fromCache().then(r => { if (!done) { done = true; clearTimeout(timer); resolve(r || Response.error()); } }));
  }));
});
