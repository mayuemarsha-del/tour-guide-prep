/* 知识地图：整体要学什么、现在学到哪。
   数据是 data.json 里的 mindmap（build.py 生成）；状态按今天的日期算，问答卡掌握度读 S.cards（练习里点的「会 / 不会」）。
   用到 app.js 里的全局：DATA、S、h、add、today、linkHash、cn、route。
   入口：window.renderMindmap（计划标签 #/plan/map）、window.mindmapEntry（今天页顶部那一行）。 */
'use strict';
(function () {
  const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const GAP_X = 36, GAP_Y = 10, GAP_GROUP = 18;

  /* ---------------- 数据整理：父指针、日期状态、问答卡掌握度 */
  let prepared = null;
  function prep() {
    if (prepared && prepared.src === DATA.mindmap) return prepared;
    const byId = {}, root = DATA.mindmap;
    (function walk(n, parent, depth, side) {
      n.parent = parent; n.depth = depth; n.side = side; byId[n.id] = n;
      (n.c || []).forEach((c, i) => walk(c, n, depth + 1, depth === 0 ? (i === 0 ? -1 : 1) : side));
    })(root, null, 0, 0);
    prepared = { src: DATA.mindmap, root, byId };
    return prepared;
  }
  /* 节点自己的状态：done 已学过、now 正在学、ongoing 持续进行、todo 待学；没有日期的节点跟父节点或子节点走 */
  function own(n, d) {
    if (!n.a) return null;
    if (d < n.a) return 'todo';
    if (d > n.b) return 'done';
    return n.on ? 'ongoing' : 'now';
  }
  function status(n, d) {
    const s = own(n, d);
    if (s) return s;
    if (n.parent && own(n.parent, d)) { const p = own(n.parent, d); return p === 'now' ? 'nowsub' : p === 'done' ? 'done' : 'todo'; } // 考点、问答卡小节跟着上一级
    const kids = (n.c || []).map(c => status(c, d));
    if (!kids.length) return 'todo';
    if (kids.every(k => k === 'done')) return 'done';
    if (kids.some(k => k === 'now' || k === 'path')) return 'path';
    return 'todo';
  }
  function cardIds(n) {
    const p = DATA.parts.find(x => x.num === n.qa);
    if (!p) return [];
    const secs = n.s != null ? [p.sections[n.s]].filter(Boolean) : p.sections;
    return secs.flatMap(sec => sec.cards.map(c => c.id));
  }
  /* 数字卡：政策与法律法规节点下显示法规数字卡已会多少张 */
  function numBar() {
    const ids = DATA.numcards.flatMap(s => s.cards.map(c => c.id)), know = ids.filter(id => S.cards[id] === 'know').length;
    return h('span', { class: 'mm-bar' }, h('span', { class: 'mm-bar-t' }, `数字卡已会 ${know}/${ids.length}`), h('i', null, h('b', { style: `width:${know / ids.length * 100}%` })));
  }
  /* 问答卡掌握度：本节点或子孙里所有问答卡，已会 / 总数 */
  function mastery(n) {
    if (n.qa != null) { const ids = cardIds(n); return { know: ids.filter(id => S.cards[id] === 'know').length, total: ids.length }; }
    if (!n.c) return null;
    let know = 0, total = 0, any = false;
    n.c.forEach(c => { const m = mastery(c); if (m) { know += m.know; total += m.total; any = true; } });
    return any ? { know, total } : null;
  }
  /* 当前节点：今天落在自己日期里、又不是持续进行的节点 */
  function currents(d) {
    const { byId } = prep();
    return Object.values(byId).filter(n => own(n, d) === 'now');
  }
  function pathOf(n) { const out = []; for (let x = n; x && x.depth > 0; x = x.parent) out.unshift(x); return out; }
  const partLabel = n => n.num ? `第 ${n.num} 部分` : n.t;

  /* 「你在这里」一行文字：笔试一行、面试一行 */
  function hereLines(d) {
    const cur = currents(d), lines = [];
    for (const side of [-1, 1]) {
      const list = cur.filter(n => n.side === side);
      if (!list.length) continue;
      const p = pathOf(list[0]);
      const sameParent = list.every(n => n.parent === list[0].parent);
      let text;
      if (sameParent && list.length > 1) {
        const names = list[0].num ? `第 ${list.map(n => n.num).join('、')} 部分` : `${list[0].t}等 ${list.length} 个`;
        text = [...p.slice(0, -1).map(x => x.t), names].join(' · ');
      } else {
        text = [...p.slice(0, -1).map(x => x.t), partLabel(list[0])].join(' · ') + (list.length > 1 ? `，另有 ${list.length - 1} 项` : '');
      }
      lines.push({ text, id: list[0].id, side });
    }
    return lines;
  }

  /* 顶部汇总：笔试已学过的部分占比、面试问答卡已会占比 */
  function summary(d) {
    const { root } = prep();
    const written = root.c[0], interview = root.c[1];
    const units = [];
    (function walk(n) { if (n.a) { units.push(n); return; } (n.c || []).forEach(walk); })(written);
    const counted = units.filter(n => n.id.indexOf('w-综合') !== 0);
    const done = counted.filter(n => own(n, d) === 'done').length;
    const m = mastery(interview) || { know: 0, total: 0 };
    return { wDone: done, wTotal: counted.length, know: m.know, cards: m.total };
  }
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

  /* ---------------- 今天页入口 */
  window.mindmapEntry = function () {
    if (!DATA || !DATA.mindmap) return null;
    const d = today(), lines = hereLines(d);
    if (!lines.length) {
      return h('a', { class: 'hint-row mm-entry', href: '#/plan/map' },
        h('span', { class: 'grow' }, h('b', null, '知识地图'), h('div', { class: 'sub' }, '整体要学什么、现在学到哪')), h('span', { class: 'go' }, '打开 ›'));
    }
    return h('a', { class: 'hint-row mm-entry', href: '#/plan/map', 'aria-label': '打开知识地图，你在这里：' + lines.map(l => l.text).join('；') },
      h('span', { class: 'grow' }, h('div', { class: 'sub' }, '你在这里'),
        lines.map(l => h('div', { class: 'mm-entry-line' }, l.text))),
      h('span', { class: 'go' }, '地图 ›'));
  };

  /* ---------------- 地图页 */
  const MM = { open: null, k: 1, tx: 0, ty: 0, sel: null, day: null, detail: false }; // detail：底部说明是否展开全文

  window.renderMindmap = function (page, q, soft) {
    const { root, byId } = prep();
    const d = today();
    const keep = soft && MM.open && MM.day === d;
    if (!keep) {
      MM.day = d; MM.k = 1; MM.sel = null;
      MM.open = new Set([root.id, ...root.c.map(c => c.id)]);
      const cur = currents(d);
      cur.forEach(n => { pathOf(n).forEach(x => { if (x !== n) MM.open.add(x.id); }); });
      if (cur[0] && cur[0].c && cur.length === 1) MM.open.add(cur[0].id); // 只有一个当前节点时，连考点一起展开
      MM.sel = q && q.n && byId[q.n] ? q.n : null; // 打开时不弹底部说明，点节点才弹
    }
    page.classList.add('mm-page');
    add(page, h('a', { class: 'back', href: '#/plan' }, '‹ ', '计划'));
    const sm = summary(d);
    add(page, h('div', { class: 'mm-head' }, h('h1', { class: 'title' }, '知识地图'),
      h('div', { class: 'mm-sum' },
        h('div', null, h('span', null, '笔试已学过'), h('b', null, pct(sm.wDone, sm.wTotal) + '%'), h('em', null, `${sm.wDone}/${sm.wTotal} 个部分`)),
        h('div', null, h('span', null, '问答卡已会'), h('b', null, pct(sm.know, sm.cards) + '%'), h('em', null, `${sm.know}/${sm.cards} 张`)))));

    const stage = h('div', { class: 'mm-stage' });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'mm-lines'); svg.setAttribute('aria-hidden', 'true');
    stage.appendChild(svg);
    const panel = h('div', { class: 'mm-panel', role: 'region', 'aria-live': 'polite' });
    const here = hereLines(d);
    const tools = h('div', { class: 'mm-bar-top' },
      h('div', { class: 'mm-here-line' },
        h('span', { class: 'mm-here-k' }, here.length ? '你在这里' : '现在'),
        here.length ? here.map(l => h('button', { type: 'button', class: 'mm-here-v', onclick: () => locate(true, l.side), 'aria-label': '定位到' + l.text }, l.text))
          : h('span', { class: 'mm-here-v' }, '还没开始，看看整体要学什么')),
      h('div', { class: 'mm-tools' },
        h('button', { type: 'button', class: 'mm-tool', 'aria-label': '放大', onclick: () => zoomBy(1.25) }, '+'),
        h('button', { type: 'button', class: 'mm-tool', 'aria-label': '缩小', onclick: () => zoomBy(0.8) }, '−'),
        h('button', { type: 'button', class: 'mm-tool wide', onclick: () => locate(true) }, '定位')));
    const view = h('div', { class: 'mm-view', tabindex: '0', 'aria-label': '知识地图，可拖动和缩放' }, stage, panel);
    add(page, h('div', { class: 'mm-wrap' }, tools, view));
    add(page, h('div', { class: 'mm-legend' },
      h('span', null, h('i', { class: 'lg done', html: CHECK }), '已学过'),
      h('span', null, h('i', { class: 'lg now' }), '正在学'),
      h('span', null, h('i', { class: 'lg todo' }), '待学'),
      h('span', null, h('i', { class: 'lg bar' }), '已会')));

    /* 视口高度：占满到底部标签栏 */
    function fit() {
      const top = view.getBoundingClientRect().top + window.scrollY;
      const tabs = document.getElementById('tabs');
      const tabH = tabs && getComputedStyle(tabs).position === 'fixed' && tabs.getBoundingClientRect().top > 100 ? tabs.getBoundingClientRect().height : 0;
      const legend = page.querySelector('.mm-legend');
      const hgt = Math.max(320, window.innerHeight - top - tabH - (legend ? legend.offsetHeight + 16 : 0) - 8);
      view.style.height = hgt + 'px';
    }

    /* ---------------- 布局 */
    let els = {};
    function nodeEl(n) {
      const st = status(n, d);
      const m = (n.qa != null || n.depth >= 1) ? mastery(n) : null;
      const kids = n.c ? n.c.length : 0, isOpen = MM.open.has(n.id);
      const el = h('div', {
        class: `mm-node d${Math.min(n.depth, 3)} st-${st}` + (n.side < 0 ? ' left' : n.side > 0 ? ' right' : '') + (n.depth === 1 ? (n.side < 0 ? ' br-w' : ' br-i') : '') + (MM.sel === n.id ? ' sel' : ''),
        'data-id': n.id, role: 'button', tabindex: '-1',
        'aria-expanded': kids ? String(isOpen) : null,
      },
        h('span', { class: 'mm-t' }, st === 'done' ? h('span', { class: 'mm-ck', html: CHECK }) : null, n.t),
        n.sc ? h('span', { class: 'mm-sc' }, n.sc) : null,
        st === 'now' ? h('span', { class: 'mm-here' }, '在这里') : null,
        st === 'ongoing' ? h('span', { class: 'mm-on' }, '进行中') : null,
        window.mmFlag ? window.mmFlag(n) : null, // 检查点未达标标记，见 interview.js
        m && m.total ? h('span', { class: 'mm-bar' }, h('span', { class: 'mm-bar-t' }, `已会 ${m.know}/${m.total}`), h('i', null, h('b', { style: `width:${m.total ? m.know / m.total * 100 : 0}%` }))) : null,
        n.id === 'w-法规' && DATA.numcards && DATA.numcards.length ? numBar() : null, // 数字卡
        kids && !isOpen ? h('span', { class: 'mm-more', 'aria-label': `还有 ${kids} 项` }, '+' + kids) : null);
      return el;
    }
    function layout() {
      [...stage.querySelectorAll('.mm-node')].forEach(e => e.remove());
      els = {};
      const vis = [];
      (function walk(n) { vis.push(n); if (n.c && MM.open.has(n.id)) n.c.forEach(walk); })(root);
      vis.forEach(n => { const e = nodeEl(n); els[n.id] = e; stage.appendChild(e); n.w = e.offsetWidth; n.h = e.offsetHeight; });
      // 每一侧单独排：子节点竖着叠起来，父节点放在子节点中间
      const pos = {};
      function size(n) {
        const kids = n.c && MM.open.has(n.id) ? n.c : [];
        if (!kids.length) return (n._H = n.h);
        let tot = 0;
        kids.forEach((c, i) => { tot += size(c) + (i ? (c.c && MM.open.has(c.id) ? GAP_GROUP : GAP_Y) : 0); });
        return (n._H = Math.max(n.h, tot));
      }
      function place(n, x, top) {
        const kids = n.c && MM.open.has(n.id) ? n.c : [];
        if (!kids.length) { pos[n.id] = { x, y: top + n._H / 2 }; return; }
        let tot = 0; kids.forEach((c, i) => { tot += c._H + (i ? (c.c && MM.open.has(c.id) ? GAP_GROUP : GAP_Y) : 0); });
        let y = top + (n._H - tot) / 2;
        const cx = x + n.w + GAP_X;
        kids.forEach((c, i) => { if (i) y += (c.c && MM.open.has(c.id) ? GAP_GROUP : GAP_Y); place(c, cx, y); y += c._H; });
        const first = pos[kids[0].id].y, last = pos[kids[kids.length - 1].id].y;
        pos[n.id] = { x, y: (first + last) / 2 };
      }
      pos[root.id] = { x: -root.w / 2, y: 0 };
      root.c.forEach(side => {
        if (!MM.open.has(root.id)) return;
        size(side);
        place(side, root.w / 2 + GAP_X + 8, -side._H / 2);
      });
      // 左侧（笔试）镜像
      vis.forEach(n => {
        const p = pos[n.id];
        if (n.side < 0) p.x = -p.x - n.w;
        p.top = p.y - n.h / 2;
        const e = els[n.id];
        e.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.top)}px)`;
        n._x = p.x; n._y = p.y;
      });
      // 连线
      let minX = 0, minY = 0, maxX = 0, maxY = 0;
      vis.forEach(n => { minX = Math.min(minX, n._x); maxX = Math.max(maxX, n._x + n.w); minY = Math.min(minY, n._y - n.h / 2); maxY = Math.max(maxY, n._y + n.h / 2); });
      const pad = 40;
      svg.setAttribute('width', maxX - minX + pad * 2); svg.setAttribute('height', maxY - minY + pad * 2);
      svg.style.transform = `translate(${minX - pad}px,${minY - pad}px)`;
      const ox = -(minX - pad), oy = -(minY - pad);
      let paths = '';
      vis.forEach(n => {
        if (!n.parent) return;
        const p = n.parent;
        const left = n.side < 0;
        const x1 = (left ? p._x : p._x + p.w) + ox, y1 = p._y + oy;
        const x2 = (left ? n._x + n.w : n._x) + ox, y2 = n._y + oy;
        const mx = (x1 + x2) / 2;
        const st = status(n, d);
        const cls = st === 'now' || st === 'path' ? 'hot' : st === 'done' ? 'done' : n.side < 0 ? 'w' : 'i';
        paths += `<path class="${cls}" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}"/>`;
      });
      svg.innerHTML = paths;
    }

    /* ---------------- 平移缩放 */
    function apply() { stage.style.transform = `translate(${MM.tx}px,${MM.ty}px) scale(${MM.k})`; }
    function centerOn(n, smooth) {
      const vw = view.clientWidth, vh = view.clientHeight;
      const panelH = panel.hidden ? 0 : (panel.offsetHeight || 0);
      const cx = n._x + n.w / 2, cy = n._y;
      MM.tx = vw / 2 - cx * MM.k;
      MM.ty = (vh - panelH) / 2 - cy * MM.k;
      if (smooth) { stage.classList.add('anim'); setTimeout(() => stage.classList.remove('anim'), 320); }
      apply();
    }
    /* 定位：缩放在 0.85–1 倍之间，尽量把当前节点和上一级（科目名）都放进视口；
       放不下时当前节点必须完整，科目名往视口里靠，可以只露出一部分。side：-1 笔试、1 面试，不传时取第一个当前节点那一侧 */
    function frame(smooth, side) {
      const cur = currents(d);
      if (!cur.length) { MM.k = 1; centerOn(root, smooth); return []; }
      if (side == null) side = cur[0].side;
      let same = cur.filter(n => n.side === side);
      if (!same.length) same = cur.filter(n => n.side === cur[0].side);
      same = same.filter(n => n.parent === same[0].parent); // 和「你在这里」那行写的第一项同一组（如景点讲解·故宫）
      const bbox = list => {
        list = list.filter(n => n && n._x != null);
        return { x1: Math.min(...list.map(n => n._x)), x2: Math.max(...list.map(n => n._x + n.w)),
                 y1: Math.min(...list.map(n => n._y - n.h / 2)), y2: Math.max(...list.map(n => n._y + n.h / 2)) };
      };
      const cb = bbox(same), fb = bbox([...same, ...same.map(n => n.parent)]);
      const vw = view.clientWidth, vh = view.clientHeight, m = 16;
      MM.k = Math.max(0.85, Math.min(1, (vw - m * 2) / (fb.x2 - fb.x1), (vh - m * 2) / (fb.y2 - fb.y1)));
      const k = MM.k;
      // 先按整体（含科目名）居中，再收紧到当前节点完整可见
      let tx = vw / 2 - (fb.x1 + fb.x2) / 2 * k, ty = vh / 2 - (fb.y1 + fb.y2) / 2 * k;
      const clamp = (t, a, b, size) => {
        const lo = size - m - b * k, hi = m - a * k; // 让 [a,b] 落在 [m, size-m] 里
        return lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, t));
      };
      MM.tx = clamp(tx, cb.x1, cb.x2, vw); MM.ty = clamp(ty, cb.y1, cb.y2, vh);
      if (smooth) { stage.classList.add('anim'); setTimeout(() => stage.classList.remove('anim'), 320); }
      apply();
      return same;
    }
    function locate(smooth, side) {
      currents(d).forEach(c => pathOf(c).forEach(x => { if (x !== c) MM.open.add(x.id); }));
      MM.sel = null;
      layout(); showPanel();
      const hit = frame(smooth, side);
      if (side != null) hit.forEach(n => { const e = els[n.id]; if (!e) return; e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash'); setTimeout(() => e.classList.remove('flash'), 1300); });
    }
    function zoomBy(f, cx, cy) {
      const vw = view.clientWidth, vh = view.clientHeight;
      if (cx == null) { cx = vw / 2; cy = vh / 2; }
      const k = Math.min(2.5, Math.max(0.3, MM.k * f));
      const px = (cx - MM.tx) / MM.k, py = (cy - MM.ty) / MM.k;
      MM.k = k; MM.tx = cx - px * k; MM.ty = cy - py * k;
      apply();
    }
    const pts = new Map();
    let start = null, moved = false, tapTarget = null;
    function local(e) { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function snapshot() {
      const arr = [...pts.values()];
      if (arr.length >= 2) {
        const [a, b] = arr;
        start = { k: MM.k, tx: MM.tx, ty: MM.ty, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      } else if (arr.length === 1) {
        start = { tx: MM.tx, ty: MM.ty, x: arr[0].x, y: arr[0].y };
      }
    }
    view.addEventListener('pointerdown', e => {
      if (e.target.closest('.mm-panel')) return;
      pts.set(e.pointerId, local(e));
      if (pts.size === 1) { moved = false; tapTarget = e.target.closest('.mm-node'); }
      else tapTarget = null;
      try { view.setPointerCapture(e.pointerId); } catch (_) { }
      snapshot();
    });
    view.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, local(e));
      const arr = [...pts.values()];
      if (arr.length >= 2 && start && start.dist) {
        const [a, b] = arr;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dist = Math.hypot(a.x - b.x, a.y - b.y);
        const k = Math.min(2.5, Math.max(0.3, start.k * dist / start.dist));
        const px = (start.mx - start.tx) / start.k, py = (start.my - start.ty) / start.k;
        MM.k = k; MM.tx = mx - px * k; MM.ty = my - py * k; moved = true;
        apply();
      } else if (arr.length === 1 && start && start.x != null) {
        const dx = arr[0].x - start.x, dy = arr[0].y - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
        if (moved) { MM.tx = start.tx + dx; MM.ty = start.ty + dy; apply(); }
      }
    });
    function up(e) {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (!pts.size && !moved && tapTarget && e.type === 'pointerup') tap(tapTarget.getAttribute('data-id'));
      if (pts.size) moved = true; // 双指松开一只后不算点按
      snapshot();
    }
    view.addEventListener('pointerup', up);
    view.addEventListener('pointercancel', up);
    view.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { const p = local(e); zoomBy(Math.exp(-e.deltaY / 200), p.x, p.y); }
      else { MM.tx -= e.deltaX; MM.ty -= e.deltaY; apply(); }
    }, { passive: false });
    ['gesturestart', 'gesturechange'].forEach(t => view.addEventListener(t, e => e.preventDefault()));
    view.addEventListener('keydown', e => {
      const step = 60;
      if (e.key === 'ArrowLeft') MM.tx += step; else if (e.key === 'ArrowRight') MM.tx -= step;
      else if (e.key === 'ArrowUp') MM.ty += step; else if (e.key === 'ArrowDown') MM.ty -= step;
      else if (e.key === '+' || e.key === '=') return zoomBy(1.2); else if (e.key === '-') return zoomBy(0.8);
      else return;
      e.preventDefault(); apply();
    });

    /* 点节点：选中、展开或收起；被点的节点在屏幕上的位置不动 */
    function tap(id) {
      const n = byId[id]; if (!n) return;
      const before = { x: n._x, y: n._y };
      if (n.c && n.depth > 0) { if (MM.open.has(id)) closeAll(n); else MM.open.add(id); }
      MM.sel = id;
      layout();
      MM.tx += (before.x - n._x) * MM.k; MM.ty += (before.y - n._y) * MM.k;
      apply(); showPanel();
    }
    function closeAll(n) { MM.open.delete(n.id); (n.c || []).forEach(closeAll); }

    /* ---------------- 底部说明 */
    const ST_TEXT = { done: '已学过', now: '正在学', ongoing: '进行中', todo: '待学', nowsub: '正在学', path: '正在学其中一部分' };
    function span(n) {
      if (!n.a) return '';
      return n.a === n.b ? cn(n.a) : `${cn(n.a)}到${cn(n.b)}`;
    }
    function showPanel() {
      panel.innerHTML = '';
      const n = MM.sel && byId[MM.sel];
      if (!n || (n.c && n.c.length)) { panel.hidden = true; return; } // 只有最细一级的知识点弹说明卡，上一级点了只展开收起
      panel.hidden = false;
      const st = status(n, d), m = mastery(n);
      const crumbs = pathOf(n).slice(0, -1).map(x => x.t).join(' · ');
      // 最细一级的知识点自己没有说明时，用上一级的安排（什么时候学、看哪一章）
      let src = n; while (src && !src.d && !src.l && src.parent && src.parent.depth > 0) src = src.parent;
      const own = src === n;
      const link = src.l ? h('a', { class: 'btn primary sm', href: linkHash(src.l) }, src.l.tab === 'practice' ? '去练 ›' : '看计划 ›') : null;
      const docs = n.docs && n.docs.length ? h('div', { class: 'mm-p-docs' }, h('span', { class: 'mm-p-dl' }, '看资料'), n.docs.map(([label, href]) => h('a', { href }, label))) : null;
      const showD = src.d && (MM.detail || !own);
      // 直接显示要学的内容：从考点/笔记文字版里取出这个知识点那一段（docs.js 的 docExcerpt），笔记优先
      let exBox = null;
      const refs = (n.docs || []).map(([label, href]) => { const mm = /#\/doc\/(\w+)\?(?:.*&)?p=(\d+)/.exec(href); return mm ? { label, id: mm[1], p: +mm[2] } : null; }).filter(Boolean);
      if (refs.length && window.docExcerpt && S.code && !(n.c && n.c.length)) { // 只给最细一级的知识点取（上一级的看下面各个知识点）
        exBox = h('div', { class: 'mm-p-ex' }, h('div', { class: 'sub' }, '正在取要学的内容…'));
        const sel = MM.sel;
        (async () => {
          for (const r of refs.sort((a, b) => (b.label.includes('笔记') ? 1 : 0) - (a.label.includes('笔记') ? 1 : 0))) {
            let el = null; try { el = await window.docExcerpt(r.id, r.p, n.t); } catch (e) { }
            if (MM.sel !== sel || !document.body.contains(exBox)) return;
            if (el) {
              exBox.innerHTML = '';
              exBox.append(h('div', { class: 'mm-p-exh' }, h('span', null, `要学的内容 · ${r.label}`), h('a', { href: `#/doc/${r.id}?p=${r.p}` }, '看全文 ›')), el);
              return;
            }
          }
          exBox.remove(); // 没找到正好对应的一段就不显示，用上面的资料按钮看
        })();
      }
      add(panel,
        h('div', { class: 'mm-p-top' },
          h('div', { class: 'grow' }, crumbs ? h('div', { class: 'mm-p-crumb' }, crumbs) : null, h('b', { class: 'mm-p-t' }, n.t)),
          h('button', { type: 'button', class: 'icon-btn mm-p-x', 'aria-label': '关闭说明', onclick: () => { MM.sel = null; layout(); showPanel(); } }, '✕')),
        h('div', { class: 'mm-p-meta' }, h('span', { class: 'mm-p-st st-' + st }, ST_TEXT[st] || ''), span(src) ? h('span', null, span(src)) : null, n.sc ? h('span', null, `占 ${n.sc}`) : null),
        m && m.total ? h('div', { class: 'mm-p-bar' }, h('span', null, `问答卡已会 ${m.know}/${m.total}`), h('i', null, h('b', { style: `width:${m.know / m.total * 100}%` }))) : null,
        docs, exBox,
        showD ? h('div', { class: 'mm-p-d' + (own ? '' : ' clamp') }, own ? src.d : '什么时候学：' + src.d) : null,
        src.d || link ? h('div', { class: 'mm-p-act' },
          src.d && own ? h('button', { type: 'button', class: 'btn soft sm', 'aria-expanded': String(!!MM.detail), onclick: () => { MM.detail = !MM.detail; showPanel(); } }, MM.detail ? '收起说明 ▴' : '看说明 ▾') : null, link) : null);
    }

    // 先放进页面再量尺寸
    requestAnimationFrame(() => {
      fit();
      layout(); showPanel();
      if (keep) { apply(); return; }
      if (MM.sel && byId[MM.sel] && byId[MM.sel]._x != null) centerOn(byId[MM.sel], false);
      else frame(false);
    });
    window.addEventListener('resize', onResize);
    function onResize() { if (!document.body.contains(view)) { window.removeEventListener('resize', onResize); return; } fit(); }
  };
})();
