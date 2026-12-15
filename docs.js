/* 资料阅读器：计划里链接的付费资料（真题、必备考点、重点笔记、导游词等）。
   资料是加密文件 docs/（AES-GCM，密钥由同步口令经 PBKDF2-SHA256 派生，和题库一样），输入过口令的设备在本机解密后显示。
   PDF 按原页显示（每页一张图，滑到附近才下载解密）；Word 另有文字版，可切换「文字版 / 原版页面」。
   入口：window.docRoute(page, id, q)（#/doc/<编号>?p=页码）。
   本机记录（localStorage）：docPos 每份资料上次看到第几页、docMode 每份 Word 上次选的是文字版还是原版。 */
'use strict';
(function () {
  let KEY = null, INDEX = null, loading = null;
  const blobs = new Map(); // 已解密的页：地址 → blob URL

  async function getKey() {
    if (KEY) return KEY;
    const res = await fetch('docs/k.json?v=' + VER).catch(() => { throw new Error('offline'); });
    if (!res.ok) throw new Error('missing');
    const k = await res.json();
    if (!(window.crypto && crypto.subtle)) throw new Error('nocrypto');
    const salt = Uint8Array.from(atob(k.salt), c => c.charCodeAt(0));
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(S.code), 'PBKDF2', false, ['deriveKey']);
    KEY = { key: await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: k.iters }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']), v: k.v };
    return KEY;
  }
  async function fetchDec(url) {
    const k = await getKey();
    let res;
    try { res = await fetch(url); } catch (e) { throw new Error('offline'); }
    if (!res.ok) throw new Error('missing');
    const buf = new Uint8Array(await res.arrayBuffer());
    try { return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, k.key, buf.slice(12)); } catch (e) { throw new Error('badcode'); }
  }
  async function gunzipText(ab) {
    const ds = new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(ds).text();
  }
  async function loadIndex() {
    if (INDEX) return INDEX;
    if (loading) return loading;
    loading = (async () => {
      const k = await getKey();
      INDEX = JSON.parse(await gunzipText(await fetchDec('docs/index.enc?h=' + k.v)));
      return INDEX;
    })();
    try { return await loading; } finally { loading = null; }
  }
  window.docsIndex = loadIndex;

  const pos = () => store.get('docPos', {});
  function savePos(id, p) { const P = pos(); P[id] = p; store.set('docPos', P); }

  function lockedCard(page, err) {
    const msg = {
      missing: '资料还没有生成，等下次更新网页后再来。',
      badcode: '口令和资料对不上：资料是用另一个口令加密的，换成正确的同步口令再试。',
      offline: '连不上网络。看过的页会存在手机里，没看过的页要联网才能打开。',
      nocrypto: '这个浏览器不支持解密，请用 iPhone 或 iPad 的 Safari 打开。'
    }[err] || '资料打开失败：' + err;
    add(page, h('div', { class: 'card bank-lock' }, h('b', null, err === 'badcode' ? '口令不匹配' : '暂时打不开'), h('p', { class: 'sub' }, msg)));
  }

  function back() { if (history.length > 1) history.back(); else location.hash = '#/plan'; }

  window.docRoute = async function (page, id, q) {
    add(page, h('a', { class: 'back', href: 'javascript:void 0', onclick: e => { e.preventDefault(); back(); } }, '‹ ', '返回'));
    if (!S.code) {
      add(page, h('div', { class: 'card bank-lock' }, h('b', null, '输入口令后可看'),
        h('p', { class: 'sub' }, '资料是加密的，要在这台设备上输入同步口令才能打开。'),
        h('button', { class: 'btn primary', onclick: () => { S.localOnly = false; store.set('localOnly', false); route(); } }, '输入口令')));
      return;
    }
    const wait = h('div', { class: 'sub', style: 'padding:24px 0' }, '正在打开…');
    add(page, wait);
    let idx;
    try { idx = await loadIndex(); } catch (e) { wait.remove(); lockedCard(page, e.message); return; }
    wait.remove();
    if (!document.body.contains(page)) return;
    if (idx.folders[id]) return folderView(page, idx, id);
    const d = idx.docs[id];
    if (!d) { add(page, h('div', { class: 'card' }, '这份资料没有找到，可能已经改名。')); return; }
    docView(page, d, id, q);
  };

  function folderView(page, idx, id) {
    const f = idx.folders[id];
    add(page, h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, f.title), h('div', { class: 'sub' }, `${f.items.length} 份资料`))));
    const list = h('div', { class: 'card dv-list' });
    f.items.forEach(it => {
      const d = idx.docs[it.id];
      const parts = it.rel.split('/');
      list.appendChild(h('a', { href: '#/doc/' + it.id },
        h('span', { class: 'grow' }, parts[parts.length - 1].replace(/\.(pdf|docx?|jpe?g|png)$/i, ''),
          parts.length > 1 ? h('small', null, parts.slice(0, -1).join(' / ')) : null),
        h('span', { class: 'go' }, d.pages + ' 页 ›')));
    });
    add(page, list);
  }

  function docView(page, d, id, q) {
    const mode = d.th && store.get('docMode', {})[id] !== 'page' && !q.p ? 'text' : 'page';
    const head = h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title dv-title' }, d.title),
      h('div', { class: 'sub' }, d.th ? (mode === 'text' ? 'Word 文字版' : `原版 · ${d.pages} 页`) : `${d.pages} 页`)));
    add(page, head);
    const bar = h('div', { class: 'dv-bar' });
    if (d.th) {
      const setMode = m => { const M = store.get('docMode', {}); M[id] = m; store.set('docMode', M); location.hash = '#/doc/' + id + (m === 'page' ? '?p=1' : ''); };
      bar.appendChild(h('div', { class: 'seg' },
        h('button', { class: mode === 'text' ? 'on' : '', onclick: () => setMode('text') }, '文字版'),
        h('button', { class: mode === 'page' ? 'on' : '', onclick: () => setMode('page') }, '原版页面')));
    }
    if (mode === 'page' && d.toc && d.toc.length) bar.appendChild(h('button', { class: 'btn soft sm', onclick: () => tocSheet(d, id) }, '目录'));
    if (bar.children.length) add(page, bar);
    if (mode === 'text') return textView(page, d, id);
    pageView(page, d, id, q);
  }

  async function textView(page, d, id) {
    const box = h('div', { class: 'dv-text' }, h('div', { class: 'sub' }, '正在打开…'));
    add(page, box);
    try {
      const html = await gunzipText(await fetchDec(`docs/${id}/t.enc?h=${d.th}`));
      box.innerHTML = html; // 构建时已清理成只有段落、列表、表格和颜色的片段，来源是本机转好的资料
      box.querySelectorAll('table').forEach(t => { const w = h('div', { class: 'dv-tw' }); t.replaceWith(w); w.appendChild(t); });
    } catch (e) { box.innerHTML = ''; lockedCard(page, e.message); }
  }

  function tocSheet(d, id) {
    openSheet(h('div', null, h('h2', { class: 'sheet-title' }, '目录'),
      h('div', { class: 'dv-list' }, d.toc.map(c => h('a', { href: `#/doc/${id}?p=${c.p}`, onclick: () => closeSheet() },
        h('span', { class: 'grow' }, c.t), h('span', { class: 'go' }, `第 ${c.p} 页`))))));
  }

  function pageView(page, d, id, q) {
    const start = Math.min(Math.max(+q.p || 0, 0), d.pages);
    const last = pos()[id];
    if (!start && last > 1) {
      add(page, h('a', { class: 'hint-row', href: `#/doc/${id}?p=${last}` }, h('span', { class: 'grow' }, h('b', null, `上次看到第 ${last} 页`)), h('span', { class: 'go' }, '接着看 ›')));
    }
    const wrap = h('div', { class: 'dv-pages' });
    const imgs = [];
    for (let n = 1; n <= d.pages; n++) {
      const ph = h('div', { class: 'dv-page', 'data-n': n, style: `aspect-ratio:1/${d.ratios[n - 1] || 1.414}` }, h('span', { class: 'dv-pn' }, n));
      wrap.appendChild(ph); imgs.push(ph);
    }
    add(page, wrap);
    const counter = h('button', { type: 'button', class: 'dv-counter', onclick: jump }, `${start || 1} / ${d.pages}`);
    add(page, counter);
    function jump() {
      const v = prompt(`跳到第几页？（1–${d.pages}）`, '');
      const n = parseInt(v, 10);
      if (n >= 1 && n <= d.pages) imgs[n - 1].scrollIntoView();
    }
    async function load(ph) {
      if (ph.dataset.state) return;
      ph.dataset.state = 'loading';
      const n = +ph.dataset.n, url = `docs/${id}/${n}.enc?h=${d.h[n - 1]}`;
      try {
        let u = blobs.get(url);
        if (!u) { u = URL.createObjectURL(new Blob([await fetchDec(url)], { type: 'image/jpeg' })); blobs.set(url, u); }
        const img = h('img', { src: u, alt: `第 ${n} 页`, decoding: 'async' });
        ph.appendChild(img);
        ph.dataset.state = 'ok';
      } catch (e) {
        ph.dataset.state = '';
        ph.appendChild(h('span', { class: 'dv-err' }, e.message === 'offline' ? '没联网，这页还没下载过' : '这页打不开'));
      }
    }
    function unload(ph) { // 离得远的页释放内存
      if (ph.dataset.state !== 'ok') return;
      const img = ph.querySelector('img'); if (img) img.remove();
      const n = +ph.dataset.n, url = `docs/${id}/${n}.enc?h=${d.h[n - 1]}`;
      const u = blobs.get(url); if (u) { URL.revokeObjectURL(u); blobs.delete(url); }
      ph.dataset.state = '';
    }
    const near = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) load(e.target); else unload(e.target); }), { rootMargin: '2500px 0px' });
    let cur = start || 1, saveT = 0;
    const seen = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) cur = +e.target.dataset.n; });
      counter.textContent = `${cur} / ${d.pages}`;
      clearTimeout(saveT); saveT = setTimeout(() => savePos(id, cur), 400);
    }, { rootMargin: '-45% 0px -45% 0px' });
    imgs.forEach(ph => { near.observe(ph); seen.observe(ph); });
    const stop = new MutationObserver(() => { if (!document.body.contains(wrap)) { near.disconnect(); seen.disconnect(); stop.disconnect(); imgs.forEach(unload); } });
    stop.observe(document.getElementById('view'), { childList: true });
    if (start > 1) requestAnimationFrame(() => imgs[start - 1].scrollIntoView());
  }
})();
