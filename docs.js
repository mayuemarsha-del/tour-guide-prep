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
    // 口令换算成钥匙要 31 万次运算，手机上要一两秒：算过一次就存在本机（和口令本身存在同一处），下次直接用
    const saved = store.get('docKey', null);
    let raw;
    if (saved && saved.c === S.code && saved.s === k.salt && saved.i === k.iters) raw = Uint8Array.from(atob(saved.k), c => c.charCodeAt(0));
    else {
      const salt = Uint8Array.from(atob(k.salt), c => c.charCodeAt(0));
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(S.code), 'PBKDF2', false, ['deriveBits']);
      raw = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: k.iters }, base, 256));
      store.set('docKey', { c: S.code, s: k.salt, i: k.iters, k: btoa(String.fromCharCode(...raw)) });
    }
    KEY = { key: await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']), v: k.v };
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
    // 有文字版时默认看文字版（带页码时跳到那一页）；q.v=page 或上次选了原版时看原版
    const mode = d.th && q.v !== 'page' && (q.v === 'text' || store.get('docMode', {})[id] !== 'page') ? 'text' : 'page';
    const head = h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title dv-title' }, d.title),
      h('div', { class: 'sub' }, d.th ? (mode === 'text' ? (d.ocr ? `文字版 · ${d.pages} 页 · 由原版识别，个别字和表格位置可能有误，可点「原版」对照` : 'Word 文字版') : `原版 · ${d.pages} 页`) : `${d.pages} 页`)));
    add(page, head);
    const bar = h('div', { class: 'dv-bar' });
    if (d.th) {
      const setMode = m => { const M = store.get('docMode', {}); M[id] = m; store.set('docMode', M); location.hash = '#/doc/' + id + '?v=' + m + (q.p ? '&p=' + q.p : ''); };
      bar.appendChild(h('div', { class: 'seg' },
        h('button', { class: mode === 'text' ? 'on' : '', onclick: () => setMode('text') }, '文字版'),
        h('button', { class: mode === 'page' ? 'on' : '', onclick: () => setMode('page') }, '原版页面')));
    }
    if (d.toc && d.toc.length && (mode === 'page' || d.ocr)) bar.appendChild(h('button', { class: 'btn soft sm', onclick: () => tocSheet(d, id, mode) }, '目录'));
    if (mode === 'text' && d.ocr) bar.appendChild(h('button', { class: 'btn soft sm', onclick: () => notesSheet(d, id) }, '笔记'));
    if (bar.children.length) add(page, bar);
    if (mode === 'text') return textView(page, d, id, q);
    pageView(page, d, id, q);
  }

  async function textView(page, d, id, q) {
    const box = h('div', { class: 'dv-text' + (d.ocr ? ' ocr' : '') }, h('div', { class: 'sub' }, '正在打开…'));
    add(page, box);
    let html;
    try { html = await gunzipText(await fetchDec(`docs/${id}/t.enc?h=${d.th}`)); }
    catch (e) { box.remove(); lockedCard(page, e.message); return; }
    box.innerHTML = html; // 构建时已清理成只有段落、列表、表格的片段，来源是本机转好的资料
    box.querySelectorAll('table').forEach(t => { const w = h('div', { class: 'dv-tw' }); t.replaceWith(w); w.appendChild(t); });
    if (!d.ocr) return;
    // PDF 识别出的文字版：每页一节，节头有页码、「原版」和「记一笔」，记过的笔记显示在这一页下面
    const secs = [...box.querySelectorAll('section.pg')];
    secs.forEach(sec => {
      const n = +sec.dataset.p;
      sec.id = 'pg' + n;
      const noteBox = h('div', { class: 'dv-note-wrap' });
      sec.prepend(h('div', { class: 'dv-pgh' }, h('span', { class: 'grow' }, `第 ${n} 页`),
        h('a', { href: `#/doc/${id}?v=page&p=${n}` }, '原版'),
        h('button', { type: 'button', onclick: () => editNote(id, n, noteBox) }, '记一笔')));
      sec.appendChild(noteBox);
      drawNote(id, n, noteBox);
    });
    const start = Math.min(Math.max(+q.p || 0, 0), d.pages);
    const last = pos()[id];
    if (!start && last > 1) box.before(h('a', { class: 'hint-row', href: `#/doc/${id}?p=${last}` }, h('span', { class: 'grow' }, h('b', null, `上次看到第 ${last} 页`)), h('span', { class: 'go' }, '接着看 ›')));
    if (start > 1) requestAnimationFrame(() => { const t = document.getElementById('pg' + start); if (t) window.scrollTo({ top: window.scrollY + t.getBoundingClientRect().top - 8 }); });
    let saveT = 0;
    const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { clearTimeout(saveT); const n = +e.target.dataset.p; saveT = setTimeout(() => savePos(id, n), 400); } }), { rootMargin: '-40% 0px -55% 0px' });
    secs.forEach(sec => seen.observe(sec));
    const stop = new MutationObserver(() => { if (!document.body.contains(box)) { seen.disconnect(); stop.disconnect(); } });
    stop.observe(document.getElementById('view'), { childList: true });
  }

  /* 笔记：本机 localStorage docNotes = {资料编号: {页码: 文字}} */
  const notes = () => store.get('docNotes', {});
  function drawNote(id, n, wrap) {
    wrap.innerHTML = '';
    const t = (notes()[id] || {})[n];
    if (t) wrap.appendChild(h('div', { class: 'dv-note', onclick: () => editNote(id, n, wrap) }, h('div', { class: 'sub' }, '我的笔记'), t));
  }
  function editNote(id, n, wrap) {
    wrap.innerHTML = '';
    const ta = h('textarea', { maxlength: 4000, placeholder: '记下要背的点、口诀、容易错的地方', 'aria-label': `第 ${n} 页的笔记` });
    ta.value = (notes()[id] || {})[n] || '';
    const save = () => {
      const N = notes(), v = ta.value.trim();
      N[id] = N[id] || {};
      if (v) N[id][n] = v; else delete N[id][n];
      store.set('docNotes', N); drawNote(id, n, wrap); toast(v ? '已保存在这台手机上' : '已删除这条笔记');
    };
    wrap.appendChild(h('div', { class: 'dv-note edit' }, ta, h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:8px' },
      h('button', { type: 'button', class: 'btn sm', onclick: () => drawNote(id, n, wrap) }, '取消'),
      h('button', { type: 'button', class: 'btn primary sm', onclick: save }, '保存'))));
    ta.focus();
  }
  function notesSheet(d, id) {
    const N = notes()[id] || {}, ks = Object.keys(N).map(Number).sort((a, b) => a - b);
    openSheet(h('div', null, h('h2', { class: 'sheet-title' }, '我的笔记'),
      ks.length ? h('div', { class: 'dv-list' }, ks.map(n => h('a', { href: `#/doc/${id}?p=${n}`, onclick: () => closeSheet() },
        h('span', { class: 'grow' }, h('span', { class: 'dv-note-t' }, N[n])), h('span', { class: 'go' }, `第 ${n} 页`))))
        : h('p', { class: 'sub', style: 'padding:8px 16px 16px' }, '还没有笔记。每页右上角点「记一笔」就能写，存在这台手机上。')));
  }

  function tocSheet(d, id, mode) {
    openSheet(h('div', null, h('h2', { class: 'sheet-title' }, '目录'),
      h('div', { class: 'dv-list' }, d.toc.map(c => h('a', { href: `#/doc/${id}?${mode === 'page' ? 'v=page&' : ''}p=${c.p}`, onclick: () => closeSheet() },
        h('span', { class: 'grow' }, c.t), h('span', { class: 'go' }, `第 ${c.p} 页`))))));
  }

  /* 进网页后空闲时，把考点和笔记的文字版先下载到手机里（离线缓存），打开时不用等 */
  const PREFETCH = ['a904fb81d495', '8a6afe511354', '3a957864d6cc', '556050c3e923', 'f341bff50e12', '69d26bd1381a', 'e7adfa56ad2f', '4c95dea51f66'];
  setTimeout(async () => {
    if (!S.code || !('serviceWorker' in navigator)) return;
    try {
      const idx = await loadIndex();
      for (const id of PREFETCH) { const d = idx.docs[id]; if (d && d.th) await fetch(`docs/${id}/t.enc?h=${d.th}`).catch(() => {}); }
    } catch (e) { }
  }, 5000);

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
