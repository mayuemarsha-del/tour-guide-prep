/* 资料阅读器：计划里链接的付费资料（真题、必备考点、重点笔记、导游词等）。
   资料是加密文件 docs/（AES-GCM，密钥由同步口令经 PBKDF2-SHA256 派生，和题库一样），输入过口令的设备在本机解密后显示。
   PDF 按原页显示（每页一张图，滑到附近才下载解密）；Word 另有文字版，可切换「文字版 / 原版页面」。
   入口：window.docRoute(page, id, q)（#/doc/<编号>?p=页码）。
   本机记录（localStorage）：docPos 每份资料上次看到第几页、docMode 每份 Word 上次选的是文字版还是原版。 */
'use strict';
(function () {
  let KEY = null, INDEX = null, loading = null;
  const blobs = new Map(); // 已解密的页：地址 → blob URL
  const textMem = new Map(); // 已解密的文字版：编号 → HTML（这次打开网页期间再看不用重新解密）

  async function getKey() {
    if (KEY) return KEY;
    const k = await cachedJson('docs/k.json?v=' + VER);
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
  async function fetchDec(url, tmo) {
    const k = await getKey();
    const buf = new Uint8Array(await cachedBuf(url, tmo)); // 下载过的存在手机里（IndexedDB），再开不用等网络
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

  /* 原版页图片：排队下载，同时最多 2 张（网慢时一次下几十张谁都出不来）；失败自动重试一次，再失败显示「点一下重试」 */
  const imgQ = []; let imgBusy = 0;
  function pageImg(id, d, n, ph) {
    if (ph.dataset.state === 'ok' || ph.dataset.state === 'queued' || ph.dataset.state === 'loading') return;
    ph.dataset.state = 'queued';
    imgQ.push({ id, d, n, ph });
    pumpImg();
  }
  function pumpImg() {
    while (imgBusy < 2 && imgQ.length) {
      // 先下离屏幕最近的
      imgQ.sort((a, b) => Math.abs(a.ph.getBoundingClientRect().top) - Math.abs(b.ph.getBoundingClientRect().top));
      const job = imgQ.shift();
      if (!document.body.contains(job.ph) || job.ph.dataset.state !== 'queued') continue;
      imgBusy++;
      job.ph.dataset.state = 'loading';
      const url = `docs/${job.id}/${job.n}.enc?h=${job.d.h[job.n - 1]}`;
      const get = () => fetchDec(url, 40000); // 一页最多等 40 秒，卡住就重试，不让后面的页一直排队
      const pn = job.ph.querySelector('.dv-pn'); if (pn) pn.textContent = `第 ${job.n} 页 · 加载中`;
      (async () => {
        try {
          let u = blobs.get(url);
          if (!u) { let ab; try { ab = await get(); } catch (e) { if (e.message === 'badcode') throw e; await new Promise(r => setTimeout(r, 1200)); ab = await get(); } u = URL.createObjectURL(new Blob([ab], { type: 'image/jpeg' })); blobs.set(url, u); }
          const old = job.ph.querySelector('.dv-err'); if (old) old.remove();
          job.ph.appendChild(h('img', { src: u, alt: `第 ${job.n} 页`, decoding: 'async' }));
          job.ph.dataset.state = 'ok'; if (pn) pn.textContent = job.n;
        } catch (e) {
          job.ph.dataset.state = ''; if (pn) pn.textContent = job.n;
          const old = job.ph.querySelector('.dv-err'); if (old) old.remove();
          job.ph.appendChild(h('button', { type: 'button', class: 'dv-err', onclick: ev => { ev.stopPropagation(); pageImg(job.id, job.d, job.n, job.ph); } }, e.message === 'offline' ? '没联网，这页还没下载过 · 点一下重试' : e.message === 'slow' ? '网络太慢，这页没下完 · 点一下重试' : '这页没加载出来 · 点一下重试'));
        } finally { imgBusy--; pumpImg(); }
      })();
    }
  }
  function imgHolder(d, n) { return h('div', { class: 'dv-page', 'data-n': n, style: `padding-top:${((d.ratios[n - 1] || 1.414) * 100).toFixed(2)}%` }, h('span', { class: 'dv-pn' }, n)); }

  const pos = () => store.get('docPos', {});
  function savePos(id, p) { const P = pos(); P[id] = p; store.set('docPos', P); }

  function lockedCard(page, err) {
    const msg = {
      missing: '资料还没有生成，等下次更新网页后再来。',
      badcode: '资料钥匙和资料对不上，请退出后重新登录；还不行请管理员重置一次密码。',
      offline: '连不上网络。看过的页会存在手机里，没看过的页要联网才能打开。',
      nocrypto: '这个浏览器不支持解密，请换手机自带浏览器或 Chrome、Safari 打开。'
    }[err] || '资料打开失败：' + err;
    add(page, h('div', { class: 'card bank-lock' }, h('b', null, err === 'badcode' ? '钥匙不匹配' : '暂时打不开'), h('p', { class: 'sub' }, msg)));
  }

  function back() { if (history.length > 1) history.back(); else location.hash = '#/plan'; }

  window.docRoute = async function (page, id, q) {
    add(page, h('a', { class: 'back', href: 'javascript:void 0', onclick: e => { e.preventDefault(); back(); } }, '‹ ', '返回'));
    if (!S.code) {
      add(page, h('div', { class: 'card bank-lock' }, h('b', null, '这个账号还没有资料钥匙'),
        h('p', { class: 'sub' }, '请退出后重新登录；还不行就请管理员给你重置一次密码。'),
        h('button', { class: 'btn primary', onclick: () => logout(false) }, '退出登录')));
      return;
    }
    const wait = h('div', { class: 'sub', style: 'padding:24px 0' }, '正在打开…');
    add(page, wait);
    let idx;
    try { idx = await loadIndex(); } catch (e) { wait.remove(); lockedCard(page, e.message); return; }
    wait.remove();
    if (!document.body.contains(page)) return;
    if (id === 'written') return writtenView(page, idx);
    if (idx.folders[id]) return folderView(page, idx, id);
    const d = idx.docs[id];
    if (!d) { add(page, h('div', { class: 'card' }, '这份资料没有找到，可能已经改名。')); return; }
    docView(page, d, id, q);
  };

  /* 笔试资料入口：四科的必备考点和重点笔记（文字版），每本可展开章节直接跳 */
  const WRITTEN = [['政策与法律法规', '3a957864d6cc', '556050c3e923'], ['导游业务', 'f341bff50e12', '69d26bd1381a'],
    ['全国导游基础知识', 'a904fb81d495', '8a6afe511354'], ['地方导游基础知识', 'e7adfa56ad2f', '4c95dea51f66']];
  function writtenView(page, idx) {
    add(page, h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '考点和笔记'))));
    const P = pos();
    WRITTEN.forEach(([subj, kid, nid]) => {
      add(page, h('div', { class: 'sec-title' }, h('span', null, subj)));
      const card = h('div', { class: 'card dv-list wr-list' });
      [['必备考点', kid], ['重点笔记', nid]].forEach(([name, id]) => {
        const d = idx.docs[id]; if (!d) return;
        const last = P[id];
        const toc = h('div', { class: 'wr-toc', hidden: true }, (d.toc || []).map(c => h('a', { href: `#/doc/${id}?p=${c.p}` }, h('span', { class: 'grow' }, c.t), h('span', { class: 'go' }, `第 ${c.p} 页`))));
        const tg = (d.toc || []).length ? h('button', { type: 'button', class: 'wr-tg', 'aria-expanded': 'false', onclick: e => { e.preventDefault(); toc.hidden = !toc.hidden; tg.textContent = toc.hidden ? '章节 ▾' : '收起 ▴'; tg.setAttribute('aria-expanded', String(!toc.hidden)); } }, '章节 ▾') : null;
        card.append(h('div', { class: 'wr-row' },
          h('a', { class: 'grow', href: `#/doc/${id}` + (last > 1 ? `?p=${last}` : '') }, h('b', null, name), h('small', null, last > 1 ? `上次看到第 ${last} 页 · 共 ${d.pages} 页` : `共 ${d.pages} 页`)),
          tg), toc);
      });
      add(page, card);
    });
  }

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
      h('div', { class: 'sub' }, d.th ? (mode === 'text' ? (d.ocr ? `文字版 · ${d.pages} 页` : 'Word 文字版') : `原版 · ${d.pages} 页`) : `${d.pages} 页`)));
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
    let html = textMem.get(id);
    try { if (!html) { html = await gunzipText(await fetchDec(`docs/${id}/t.enc?h=${d.th}`)); textMem.set(id, html); } }
    catch (e) { box.remove(); lockedCard(page, e.message); return; }
    box.innerHTML = html; // 构建时已清理成只有段落、列表、表格的片段，来源是本机转好的资料
    box.querySelectorAll('table').forEach(t => { const w = h('div', { class: 'dv-tw' }); t.replaceWith(w); w.appendChild(t); });
    if (!d.ocr) return;
    // PDF 识别出的文字版：每页一节，节头有页码、「原版」和「记一笔」，记过的笔记显示在这一页下面
    const secs = [...box.querySelectorAll('section.pg')];
    const imgNear = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) pageImg(id, d, +e.target.dataset.n, e.target); }), { rootMargin: '600px 0px' });
    secs.forEach(sec => {
      const n = +sec.dataset.p;
      sec.id = 'pg' + n;
      const noteBox = h('div', { class: 'dv-note-wrap' });
      const isImg = sec.classList.contains('img'), warn = sec.classList.contains('warn');
      let inline = null;
      const showOrig = () => { // 当场展开这一页的原图，不用跳走
        if (inline) { inline.remove(); inline = null; return; }
        inline = imgHolder(d, n); inline.classList.add('dv-inline');
        sec.querySelector('.dv-pgh').after(inline); pageImg(id, d, n, inline);
      };
      sec.prepend(h('div', { class: 'dv-pgh' }, h('span', { class: 'grow' }, `第 ${n} 页`, isImg ? h('em', { class: 'dv-flag' }, '原图') : warn ? h('em', { class: 'dv-flag warn' }, '表格可能错位') : null),
        isImg ? null : h('button', { type: 'button', onclick: showOrig }, '原图'),
        h('button', { type: 'button', onclick: () => editNote(id, n, noteBox) }, '记一笔')));
      if (isImg) { const ph = imgHolder(d, n); ph.classList.add('dv-inline'); sec.appendChild(ph); imgNear.observe(ph); }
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
    const stop = new MutationObserver(() => { if (!document.body.contains(box)) { seen.disconnect(); imgNear.disconnect(); stop.disconnect(); } });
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

  /* 知识地图用：从文字版里取出某个知识点那一段正文。
     先在指定页（和下一页）里找标签或标题含这个知识点名字的一段；找不到时用名字里的关键词再找；还找不到就给这一页开头。
     返回一个元素（来自构建时清理过的文字版），没有文字版时返回 null。 */
  const parsed = new Map();
  async function docDom(id) {
    if (parsed.has(id)) return parsed.get(id);
    const idx = await loadIndex(), d = idx.docs[id];
    if (!d || !d.th || !d.ocr) return null;
    const html = await gunzipText(await fetchDec(`docs/${id}/t.enc?h=${d.th}`));
    const box = document.createElement('div'); box.innerHTML = html;
    parsed.set(id, box);
    return box;
  }
  const norm = t => String(t || '').replace(/[\s·、，。：:（）()“”"'‘’《》\-—]/g, '');
  window.docExcerpt = async function (id, page, title) {
    const box = await docDom(id);
    if (!box) return null;
    const secs = [page, page + 1, page + 2, page + 3, page - 1].map(p => box.querySelector(`section[data-p="${p}"]`)).filter(Boolean);
    if (!secs.length) return null;
    const full = norm(title);
    const keys = [full].concat(String(title).replace(/^\d+\.\s*/, '').split(/[、和与及（）()，,\s]+/).map(norm).filter(k => k.length >= 3 && k !== full));
    const level = t => /^第.{1,4}章/.test(t) ? 1 : /^第.{1,4}节/.test(t) ? 2 : 3;
    const out = h('div', { class: 'dv-text ocr mm-ex' });
    // 标题：带上后面的内容，跨页也接着取，遇到同级或更高一级的标题为止
    const fromHeading = hd => {
      const lv = level(hd.textContent.trim());
      out.appendChild(hd.cloneNode(true));
      let n = hd, count = 0, chars = 0;
      const next = el => el.nextElementSibling || (el.parentElement && el.parentElement.matches('section') && el.parentElement.nextElementSibling ? el.parentElement.nextElementSibling.firstElementChild : null);
      while ((n = next(n)) && count < 24 && chars < 1800) {
        if (n.matches('.dv-pgh')) continue;
        if (n.matches('h3') && level(n.textContent.trim()) <= lv) break;
        out.appendChild(n.cloneNode(true)); count++; chars += n.textContent.length;
      }
    };
    // 第一轮：表格类别或标题里含知识点名字（先全名，再名字里的词）
    for (const key of keys) {
      for (const sec of secs) {
        const rows = [...sec.querySelectorAll('.tr')].filter(r => norm((r.querySelector('.th') || {}).textContent).includes(key));
        if (rows.length) { rows.slice(0, 3).forEach(r => out.appendChild(r.cloneNode(true))); return out; }
        const hd = [...sec.querySelectorAll('h3')].find(x => norm(x.textContent).includes(key));
        if (hd) { fromHeading(hd); return out; }
      }
    }
    // 第二轮：正文段落以全名开头
    for (const sec of secs) {
      const p = [...sec.querySelectorAll('p')].find(x => norm(x.textContent).startsWith(full));
      if (p) { const r = p.closest('.tr'); out.appendChild((r || p).cloneNode(true)); let n = (r || p).nextElementSibling, k = 0; while (n && k < 3 && !n.matches('h3')) { out.appendChild(n.cloneNode(true)); n = n.nextElementSibling; k++; } return out; }
    }
    return null; // 找不到就不猜，免得显示错的内容
  };

  /* 进网页后空闲时，把考点和笔记的文字版先下载到手机里（离线缓存），打开时不用等 */
  const PREFETCH = ['a904fb81d495', '8a6afe511354', '3a957864d6cc', '556050c3e923', 'f341bff50e12', '69d26bd1381a', 'e7adfa56ad2f', '4c95dea51f66'];
  setTimeout(async () => {
    if (!S.code) return;
    try {
      const idx = await loadIndex();
      for (const id of PREFETCH) { const d = idx.docs[id]; if (d && d.th) await cachedBuf(`docs/${id}/t.enc?h=${d.th}`).catch(() => {}); }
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
      const ph = imgHolder(d, n);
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
    const load = ph => pageImg(id, d, +ph.dataset.n, ph);
    function unload(ph) { // 离得远的页释放内存；还在排队的取消
      if (ph.dataset.state === 'queued') { ph.dataset.state = ''; return; }
      if (ph.dataset.state !== 'ok') return;
      const img = ph.querySelector('img'); if (img) img.remove();
      const n = +ph.dataset.n, url = `docs/${id}/${n}.enc?h=${d.h[n - 1]}`;
      const u = blobs.get(url); if (u) { URL.revokeObjectURL(u); blobs.delete(url); }
      ph.dataset.state = '';
    }
    const near = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) load(e.target); else unload(e.target); }), { rootMargin: '1200px 0px' });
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
