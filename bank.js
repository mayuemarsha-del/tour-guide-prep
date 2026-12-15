/* 笔试题库：历年真题和模拟卷。
   题库是加密文件 bank.enc（AES-GCM，密钥由同步口令经 PBKDF2-SHA256 派生），输入过口令的设备在本机解密后使用，明文只留在内存里。
   入口：window.bankEntry()（练习页方块：笔试题库 + 法规数字卡）、window.bankRoute(page, seg, q)（#/practice/bank/...）、window.numRoute(page, q)（#/practice/num，数字卡）。
   本机记录（localStorage）：bankLog 每题作答、bankExams 整卷成绩、bankRun 进行中的整卷、bankFilt 上次筛选。
   做错的题按科目进错题本（source=manual，card_id=bank:题号，同一题不重复加）。 */
'use strict';
(function () {
  const PTS = { 判断: 0.5, 单选: 0.5, 多选: 1 };
  const TYPES = ['判断', '单选', '多选'];
  const SUBS = ['政策与法律法规', '导游业务', '全国导游基础知识', '地方导游基础知识'];
  const SHORT = { 政策与法律法规: '法规', 导游业务: '业务', 全国导游基础知识: '全导', 地方导游基础知识: '地导' };
  const EXAM_MIN = 90;
  const pct = (c, n) => n ? Math.round(c * 100 / n) + '%' : '–';
  const r1 = x => Math.round(x * 10) / 10;

  /* ---------------------------------------------------------------- 解密 */
  let BANK = null, loading = null;
  async function loadBank() {
    if (BANK) return BANK;
    if (loading) return loading;
    loading = (async () => {
      const buf = new Uint8Array(await cachedBuf('bank.enc?v=' + VER)); // 下载过的存在手机里
      const magic = String.fromCharCode(...buf.slice(0, 4));
      if (magic !== 'GBK1') throw new Error('missing');
      const iters = new DataView(buf.buffer, 4, 4).getUint32(0);
      const salt = buf.slice(8, 24), iv = buf.slice(24, 36), body = buf.slice(36);
      if (!(window.crypto && crypto.subtle)) throw new Error('nocrypto');
      // 口令换算钥匙要 31 万次运算：算过一次存在本机（和口令存在同一处），同一版题库再开直接用
      const saltB = btoa(String.fromCharCode(...salt)), saved = store.get('bankKey', null);
      let raw;
      if (saved && saved.c === S.code && saved.s === saltB && saved.i === iters) raw = Uint8Array.from(atob(saved.k), c => c.charCodeAt(0));
      else {
        const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(S.code), 'PBKDF2', false, ['deriveBits']);
        raw = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters }, base, 256));
        store.set('bankKey', { c: S.code, s: saltB, i: iters, k: btoa(String.fromCharCode(...raw)) });
      }
      const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
      let plain;
      try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body); } catch (e) { throw new Error('badcode'); }
      const ds = new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'));
      const data = JSON.parse(await new Response(ds).text());
      data.byId = {};
      data.questions.forEach(q => { data.byId[q.id] = q; });
      data.paperById = {};
      data.papers.forEach(p => { data.paperById[p.id] = p; p.pos = {}; p.qids.forEach((id, i) => { p.pos[id] = i + 1; }); });
      BANK = data;
      return data;
    })();
    try { return await loading; } finally { loading = null; }
  }

  // 进网页后空闲时先把题库下载、解开，点「笔试题库」时不用等
  setTimeout(() => { if (S.code) loadBank().catch(() => { }); }, 7000);

  /* ---------------------------------------------------------------- 本机记录 */
  const log = () => store.get('bankLog', {});            // {题号: [作答次数, 答对次数, 最近一次对错 1/0]}
  function record(q, ok) {
    const L = log(); const e = L[q.id] || [0, 0, 0];
    e[0]++; if (ok) e[1]++; e[2] = ok ? 1 : 0; L[q.id] = e; store.set('bankLog', L);
  }
  const optText = (q, letters) => letters.split('').map(c => `${c}. ${q.options[c.charCodeAt(0) - 65] || ''}`).join('\n');
  const incomplete = q => q.type !== '判断' && q.options.length < 2;
  const paperName = q => (BANK.paperById[q.paper] || {}).name || q.paper;
  const qNo = q => (BANK.paperById[q.paper] || { pos: {} }).pos[q.id] || '';
  function addBankMistake(q) {
    const cid = 'bank:' + q.id;
    const ex = Object.values(S.mistakes).find(m => m.card_id === cid && !m.mastered);
    if (ex) { Object.assign(ex, { next_review: addDays(today(), 1), interval_step: 0, correct_streak: 0 }); saveMistake(ex); return; }
    const opts = q.type === '判断' ? '' : '\n' + q.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n');
    const ans = q.answer ? (q.type === '判断' ? (q.answer === 'A' ? '正确' : '错误') : optText(q, q.answer)) : '（资料没有答案，待核对）';
    saveMistake(newMistake({
      source: 'manual', subject: q.subject, card_id: cid,
      question: `【${q.type}】${q.stem}${opts}`.slice(0, 1900),
      answer: ('答案：' + ans + (q.explanation ? '\n\n解析：' + q.explanation : '')).slice(0, 1900),
      note: `笔试题库 · ${paperName(q)} 第 ${qNo(q)} 题` + (q.stale_note ? '\n' + q.stale_note : '')
    }));
  }

  /* ---------------------------------------------------------------- 入口方块 */
  window.bankEntry = function () {
    const L = log(), n = Object.keys(L).length;
    const nc = numAll(), kn = nc.filter(c => S.cards[c.id] === 'know').length;
    return h('div', { class: 'modes bank-modes two-entry' },
      h('a', { class: 'mode', href: '#/practice/bank' }, h('span', { class: 'ic', html: I.bank }), h('b', null, '笔试题库'),
        h('span', null, n ? `已做 ${n} 题` : '真题和模拟卷')),
      nc.length ? h('a', { class: 'mode', href: '#/practice/num' }, h('span', { class: 'ic', html: I.num }), h('b', null, '法规数字卡'), // 数字卡
        h('span', null, `已会 ${kn}/${nc.length}`)) : null);
  };
  I.bank = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/><path d="m14.5 16.5 1.5 1.5 3-3"/></svg>';

  /* ---------------------------------------------------------------- 路由 */
  let timer = null;
  window.bankRoute = function (page, seg, q) {
    clearInterval(timer);
    const view = seg[0] || 'home';
    if (!S.code) {
      add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('h1', { class: 'title' }, '笔试题库')),
        h('div', { class: 'card bank-lock' }, h('b', null, '这个账号还没有资料钥匙'),
          h('p', { class: 'sub' }, '请退出后重新登录；还不行就请管理员给你重置一次密码。'),
          h('button', { class: 'btn primary', onclick: () => logout(false) }, '退出登录')));
      return;
    }
    const hold = h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, '正在打开题库…')));
    add(page, hold);
    loadBank().then(() => {
      page.innerHTML = '';
      if (view === 'practice') practice(page, q);
      else if (view === 'papers') papers(page);
      else if (view === 'exam') exam(page, q);
      else if (view === 'result') result(page, q);
      else home(page);
    }).catch(e => {
      page.innerHTML = '';
      const msg = { missing: '题库还没有生成，等下次更新网页后再来。', badcode: '资料钥匙和题库对不上，请退出后重新登录；还不行请管理员重置一次密码。', offline: '连不上网络，题库第一次打开需要联网。', nocrypto: '这个浏览器不支持解密，请换手机自带浏览器或 Chrome、Safari 打开。' }[e.message] || '题库打开失败：' + e.message;
      add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('h1', { class: 'title' }, '笔试题库')),
        h('div', { class: 'card bank-lock' }, h('b', null, e.message === 'badcode' ? '钥匙不匹配' : '暂时打不开'), h('p', { class: 'sub' }, msg)));
    });
    return true;
  };

  /* ---------------------------------------------------------------- 首页：进度 + 两种模式 */
  function home(page) {
    const L = log(), all = BANK.questions;
    add(page, backLink('#/practice', '练习'), h('div', { class: 'head band bank-band' }, h('div', null, h('h1', { class: 'title' }, '笔试题库'),
      h('div', { class: 'sub' }, `${BANK.papers.length} 套卷 · ${all.length} 题`))));
    const grid = h('div', { class: 'bank-prog' });
    SUBS.forEach((s, i) => {
      const qs = all.filter(q => q.subject === s), done = qs.filter(q => L[q.id]);
      const right = done.filter(q => L[q.id][2]).length;
      grid.append(h('a', { class: 'bank-sub s' + i, href: '#/practice/bank/practice?s=' + encodeURIComponent(s) },
        h('span', { class: 'nm' }, s),
        h('b', null, pct(right, done.length)),
        h('span', { class: 'meta' }, `已做 ${done.length} / ${qs.length}`),
        h('i', { class: 'bar' }, h('i', { style: `width:${qs.length ? done.length * 100 / qs.length : 0}%` }))));
    });
    add(page, h('div', { class: 'bank-cap' }, '每科进度', h('span', null, '正确率按每题最近一次作答算')), grid);
    const hist = store.get('bankExams', []), last = hist[hist.length - 1];
    const run = store.get('bankRun', null);
    add(page, h('div', { class: 'modes bank-modes two' },
      h('a', { class: 'mode', href: '#/practice/bank/practice' }, h('span', { class: 'ic', html: I.cards }), h('b', null, '练习模式'), h('span', null, '按科目、年份、题型筛，一题一答看解析')),
      h('a', { class: 'mode', href: run ? '#/practice/bank/exam?p=' + run.paper : '#/practice/bank/papers' }, h('span', { class: 'ic', html: I.today }), h('b', null, '整卷模式'),
        h('span', null, run ? `有一张卷没交：${(BANK.paperById[run.paper] || {}).name || ''}` : last ? `上次 ${last.name} ${last.score} 分` : '选一张卷，90 分钟计时'))));
    if (hist.length) {
      add(page, h('div', { class: 'bank-cap' }, '整卷成绩'));
      const box = h('div', { class: 'card bank-hist' });
      hist.slice().reverse().slice(0, 8).forEach((x, k) => box.append(h('a', { class: 'hrow', href: '#/practice/bank/result?i=' + (hist.length - 1 - k) },
        h('span', { class: 'grow' }, h('b', null, x.name), h('div', { class: 'sub' }, `${x.date} · 用时 ${fmtDur(x.dur)}`)),
        h('span', { class: 'sc' }, h('b', null, x.score), ` / ${x.full}`))));
      add(page, box);
    }
  }

  /* ---------------------------------------------------------------- 练习模式 */
  function filtered(f) {
    return BANK.questions.filter(q => (!f.s || q.subject === f.s) && (!f.y || String(q.year) === f.y) && (!f.t || q.type === f.t) && (f.old || !q.stale));
  }
  function practice(page, q) {
    const saved = store.get('bankFilt', {});
    const f = { s: q.s != null ? q.s : (saved.s || ''), y: saved.y || '', t: saved.t || '', old: !!saved.old, order: saved.order || 'shuffle', only: saved.only || '' };
    const years = [...new Set(BANK.questions.map(x => x.year))].sort((a, b) => b - a);
    const wrap = h('div');
    add(page, backLink('#/practice/bank', '笔试题库'), h('div', { class: 'head' }, h('h1', { class: 'title' }, '练习模式')), wrap);
    const chipRow = (label, vals, key, nm) => h('div', { class: 'bank-f' }, h('span', { class: 'lb' }, label),
      h('div', { class: 'chips scroll' }, vals.map(v => h('button', { type: 'button', class: 'chip' + (f[key] === v ? ' on' : ''), onclick: () => { f[key] = v; draw(); } }, nm(v)))));
    function pool() {
      const L = log();
      let list = filtered(f);
      if (f.only === 'new') list = list.filter(x => !L[x.id]);
      if (f.only === 'wrong') list = list.filter(x => L[x.id] && !L[x.id][2]);
      return list;
    }
    function draw() {
      store.set('bankFilt', f);
      wrap.innerHTML = '';
      const list = pool(), hidden = filtered({ ...f, old: true }).length - filtered(f).length;
      add(wrap, h('div', { class: 'card bank-filter' },
        chipRow('科目', ['', ...SUBS], 's', v => v ? SHORT[v] : '全部'),
        chipRow('年份', ['', ...years.map(String)], 'y', v => !v ? '全部' : v === '0' ? '模拟卷' : v),
        chipRow('题型', ['', ...TYPES], 't', v => v || '全部'),
        chipRow('范围', ['', 'new', 'wrong'], 'only', v => ({ '': '全部', new: '没做过', wrong: '上次做错' })[v]),
        h('div', { class: 'bank-f' }, h('span', { class: 'lb' }, '其他'), h('div', { class: 'chips' },
          h('button', { type: 'button', class: 'chip' + (f.old ? ' on' : ''), 'aria-pressed': f.old ? 'true' : 'false', onclick: () => { f.old = !f.old; draw(); } }, f.old ? '含过时题' : '不含过时题'),
          h('button', { type: 'button', class: 'chip' + (f.order === 'seq' ? ' on' : ''), onclick: () => { f.order = f.order === 'seq' ? 'shuffle' : 'seq'; draw(); } }, f.order === 'seq' ? '按卷面顺序' : '随机顺序'))),
        h('p', { class: 'sub', style: 'margin:10px 2px 12px' }, `共 ${list.length} 题` + (!f.old && hidden ? `，另有 ${hidden} 道「已过时」「时效已过」的题没放进来` : '')),
        h('button', { class: 'btn primary block', disabled: !list.length, onclick: () => run(f.order === 'seq' ? list : shuffle(list)) }, '开始练习')));
    }
    function run(list) {
      let i = 0, right = 0, done = 0;
      const sess = h('div');
      wrap.innerHTML = ''; wrap.append(sess);
      function show() {
        sess.innerHTML = '';
        window.scrollTo(0, 0);
        if (i >= list.length) {
          add(sess, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', { style: 'color:var(--fg);font-weight:600;font-size:18px' }, '这一组做完了'),
            h('p', null, `做了 ${done} 题，答对 ${right} 题，正确率 ${pct(right, done)}。做错的已经放进错题。`)),
            h('div', { class: 'row', style: 'justify-content:center' }, h('button', { class: 'btn primary', onclick: draw }, '换一组'), h('a', { class: 'btn', href: '#/mistakes' }, '看错题'))));
          return;
        }
        const qq = list[i];
        add(sess, h('div', { class: 'bank-top' }, h('span', null, `${i + 1} / ${list.length}`), h('span', { class: 'grow' }), h('span', null, `答对 ${right}`),
          h('button', { class: 'btn ghost sm', onclick: draw }, '结束')),
          h('i', { class: 'bar bank-run' }, h('i', { style: `width:${i * 100 / list.length}%` })));
        add(sess, questionCard(qq, {
          instant: true,
          onAnswer: ok => { done++; if (ok) right++; record(qq, ok); if (!ok) { addBankMistake(qq); toast('已加入错题'); } },
          onNext: () => { i++; show(); }
        }));
      }
      show();
    }
    draw();
  }

  /* 一道题的卡片。instant：选完马上判对错；否则只记录选择（整卷） */
  function questionCard(q, o) {
    const card = h('div', { class: 'card bank-q' });
    const picked = new Set(o.picked ? o.picked.split('') : []);
    let answered = false;
    const meta = h('div', { class: 'row bank-meta' }, h('span', { class: 'tag t-' + q.type }, q.type), h('span', { class: 'tag' }, SHORT[q.subject]),
      h('span', { class: 'tag' }, `${paperName(q)} 第 ${qNo(q)} 题`),
      q.answer_status === '待核对' ? h('span', { class: 'flag tbd' }, '待核对') : null,
      q.stale ? h('span', { class: 'flag old' }, q.stale) : null);
    const stem = h('p', { class: 'stem' }, q.stem);
    add(card, meta, stem);
    const fb = h('div', { class: 'bank-fb' });
    if (incomplete(q)) {
      // 回忆版选项不全：看题回忆，再看答案自评
      add(card, h('p', { class: 'sub' }, '这道回忆题选项不全，先想答案，再点「看答案」。'), q.options.length ? h('p', { class: 'sub' }, '原文只记下：' + q.options.join('；')) : null);
      const btn = h('button', { class: 'btn primary block', onclick: () => {
        btn.remove();
        add(fb, h('div', { class: 'ans' }, h('b', null, '答案 '), q.answer ? `${q.answer}${q.options.length ? '：' + optText(q, q.answer).replace(/^[A-E]\. /gm, '') : ''}` : '资料没有答案'), notes(q),
          h('div', { class: 'row', style: 'margin-top:12px' },
            h('button', { class: 'btn grow', onclick: () => { o.onAnswer && o.onAnswer(true); o.onNext && o.onNext(); } }, '会'),
            h('button', { class: 'btn grow', onclick: () => { o.onAnswer && o.onAnswer(false); o.onNext && o.onNext(); } }, '不会')));
      } }, '看答案');
      add(card, fb, o.instant ? btn : h('p', { class: 'sub' }, '整卷不计分'));
      return card;
    }
    const opts = h('div', { class: 'bank-opts' });
    const letters = q.options.map((_, k) => String.fromCharCode(65 + k));
    const btns = q.options.map((t, k) => {
      const L = letters[k];
      const b = h('button', { type: 'button', class: 'opt' + (picked.has(L) ? ' on' : ''), onclick: () => {
        if (answered) return;
        if (q.type === '多选') { picked.has(L) ? picked.delete(L) : picked.add(L); b.classList.toggle('on', picked.has(L)); if (submit) submit.disabled = picked.size < 1; if (!o.instant) o.onPick([...picked].sort().join('')); }
        else { picked.clear(); picked.add(L); btns.forEach(x => x.classList.remove('on')); b.classList.add('on'); if (o.instant) judge(); else o.onPick(L); }
      } }, h('span', { class: 'lt' }, q.type === '判断' ? (k ? '错' : '对') : L), h('span', { class: 'tx' }, t));
      return b;
    });
    add(opts, btns);
    add(card, opts);
    let submit = null;
    if (q.type === '多选' && o.instant) { submit = h('button', { class: 'btn primary block', disabled: true, style: 'margin-top:12px', onclick: judge }, '提交'); add(card, submit); }
    add(card, fb);
    function judge() {
      answered = true;
      const mine = [...picked].sort().join('');
      const ok = !!q.answer && mine === q.answer;
      btns.forEach((b, k) => {
        const L = letters[k];
        if (q.answer.includes(L)) b.classList.add('right');
        else if (picked.has(L)) b.classList.add('wrong');
        b.disabled = true;
      });
      if (submit) submit.remove();
      add(fb, h('div', { class: 'verdict ' + (ok ? 'ok' : 'no') }, ok ? '答对了' : q.answer ? `答错了，正确答案 ${q.type === '判断' ? (q.answer === 'A' ? '对' : '错') : q.answer}` : '资料没有答案，按答错记'),
        notes(q), h('button', { class: 'btn primary block', style: 'margin-top:12px', onclick: o.onNext }, '下一题'));
      o.onAnswer && o.onAnswer(ok);
    }
    return card;
  }
  function notes(q) {
    return [
      q.explanation ? h('div', { class: 'expl' }, h('b', null, '解析 '), q.explanation) : null,
      q.stale_note ? h('div', { class: 'note old' }, h('b', null, q.stale === '已过时' ? '现行规定 ' : '提示 '), q.stale_note) : null,
      q.law_note ? h('div', { class: 'note' }, h('b', null, '提示 '), q.law_note) : null,
      q.answer_status === '待核对' ? h('div', { class: 'note' }, h('b', null, '待核对 '), (q.check_note || '') + '。答案以原卷为准：' + q.source.split('/').pop()) : null];
  }

  /* ---------------------------------------------------------------- 整卷模式 */
  const examQs = p => p.qids.map(id => BANK.byId[id]).filter(q => !incomplete(q));
  const fullScore = qs => r1(qs.reduce((s, q) => s + PTS[q.type], 0));
  function papers(page) {
    const hist = store.get('bankExams', []);
    add(page, backLink('#/practice/bank', '笔试题库'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '整卷模式'))));
    const groups = [['真题', BANK.papers.filter(p => p.year)], ['模拟卷', BANK.papers.filter(p => !p.year)]];
    groups.forEach(([nm, ps]) => {
      add(page, h('div', { class: 'bank-cap' }, nm));
      const box = h('div', { class: 'card bank-hist' });
      ps.slice().sort((a, b) => b.year - a.year || a.id.localeCompare(b.id)).forEach(p => {
        const qs = examQs(p), mine = hist.filter(x => x.paper === p.id), best = mine.length ? Math.max(...mine.map(x => x.score)) : null;
        box.append(h('a', { class: 'hrow', href: '#/practice/bank/exam?p=' + p.id },
          h('span', { class: 'grow' }, h('b', null, p.name), h('div', { class: 'sub' }, `${qs.length} 题 · 满分 ${fullScore(qs)}` + (p.kind !== '真题' && p.kind !== '模拟' ? ` · ${p.kind.replace('真题·', '')}` : ''))),
          h('span', { class: 'sc' }, best != null ? h('b', null, best) : '未做', best != null ? ' 最好' : null)));
      });
      add(page, box);
    });
  }
  function exam(page, q) {
    const p = BANK.paperById[q.p];
    if (!p) { location.hash = '#/practice/bank/papers'; return; }
    let runSt = store.get('bankRun', null);
    const qs = examQs(p);
    if (!runSt || runSt.paper !== p.id) {
      add(page, backLink('#/practice/bank/papers', '整卷模式'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, p.name), h('div', { class: 'sub' }, p.kind))),
        h('div', { class: 'card' },
          h('p', null, `${qs.length} 题，满分 ${fullScore(qs)}。判断题和单选题每题 0.5 分，多选题每题 1 分，多选题选错或少选不得分。`),
          p.qids.length > qs.length ? h('p', { class: 'sub' }, `另有 ${p.qids.length - qs.length} 道回忆题选项不全，不放进整卷。`) : null,
          h('p', { class: 'sub' }, `计时 ${EXAM_MIN} 分钟，到时间自动交卷。中途离开再回来，计时继续。`),
          runSt ? h('div', { class: 'info' }, `还有一张卷没交（${(BANK.paperById[runSt.paper] || {}).name}），开始这张会放弃那张。`) : null,
          h('button', { class: 'btn primary block', style: 'margin-top:14px', onclick: () => { store.set('bankRun', { paper: p.id, start: Date.now(), ans: {}, i: 0 }); route(); } }, '开始')));
      return;
    }
    const st = runSt;
    const end = st.start + EXAM_MIN * 60000;
    const save = () => store.set('bankRun', st);
    const top = h('div', { class: 'bank-exam-top' });
    const clock = h('b', { class: 'clock' });
    const cnt = h('span');
    const body = h('div');
    add(top, clock, cnt, h('span', { class: 'grow' }), h('button', { class: 'btn sm', onclick: openNav }, '题目'), h('button', { class: 'btn primary sm', onclick: confirmSubmit }, '交卷'));
    add(page, top, body);
    function tick() {
      const left = Math.max(0, end - Date.now());
      clock.textContent = fmtDur(left / 1000);
      clock.classList.toggle('low', left < 600000);
      if (!page.isConnected) { clearInterval(timer); return; }
      if (left <= 0) { clearInterval(timer); finish(true); }
    }
    function updCnt() { cnt.textContent = `已答 ${Object.keys(st.ans).filter(k => st.ans[k]).length} / ${qs.length}`; }
    function show() {
      body.innerHTML = '';
      const qq = qs[st.i];
      add(body, questionCard(qq, { instant: false, picked: st.ans[qq.id] || '', onPick: v => { st.ans[qq.id] = v; save(); updCnt(); } }),
        h('div', { class: 'row bank-pager' },
          h('button', { class: 'btn grow', disabled: st.i === 0, onclick: () => { st.i--; save(); show(); window.scrollTo(0, 0); } }, '上一题'),
          h('span', { class: 'sub' }, `${st.i + 1} / ${qs.length}`),
          h('button', { class: 'btn grow', disabled: st.i === qs.length - 1, onclick: () => { st.i++; save(); show(); window.scrollTo(0, 0); } }, '下一题')));
      updCnt();
    }
    function openNav() {
      const grid = h('div', { class: 'bank-nav' });
      qs.forEach((x, k) => grid.append(h('button', { class: (st.ans[x.id] ? 'done' : '') + (k === st.i ? ' cur' : ''), onclick: () => { st.i = k; save(); closeSheet(); show(); window.scrollTo(0, 0); } }, k + 1)));
      openSheet(h('div', null, h('h2', null, '题目'), h('p', { class: 'sub' }, '深色是已答，带框的是当前题。'), grid, h('button', { class: 'btn block', style: 'margin-top:14px', onclick: closeSheet }, '关闭')));
    }
    function confirmSubmit() {
      const left = qs.length - Object.keys(st.ans).filter(k => st.ans[k]).length;
      openSheet(h('div', null, h('h2', null, '交卷？'), h('p', { class: 'sub' }, left ? `还有 ${left} 题没答，没答的按 0 分算。` : '全部答完了。'),
        h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'btn primary grow', onclick: () => { closeSheet(); finish(false); } }, '交卷'), h('button', { class: 'btn grow', onclick: closeSheet }, '再看看'))));
    }
    function finish(auto) {
      clearInterval(timer);
      let score = 0; const bySub = {}, byType = {}, wrong = [];
      qs.forEach(x => {
        const ok = !!x.answer && st.ans[x.id] === x.answer;
        if (ok) score += PTS[x.type];
        else wrong.push(x.id);
        (bySub[x.subject] = bySub[x.subject] || [0, 0])[1]++; if (ok) bySub[x.subject][0]++;
        (byType[x.type] = byType[x.type] || [0, 0])[1]++; if (ok) byType[x.type][0]++;
        if (st.ans[x.id]) record(x, ok);
      });
      const hist = store.get('bankExams', []);
      hist.push({ paper: p.id, name: p.name, date: today(), score: r1(score), full: fullScore(qs), dur: Math.min(EXAM_MIN * 60, (Date.now() - st.start) / 1000), bySub, byType, wrong, ans: st.ans, auto });
      store.set('bankExams', hist.slice(-50));
      store.set('bankRun', null);
      location.hash = '#/practice/bank/result?i=' + (Math.min(hist.length, 50) - 1);
    }
    tick(); timer = setInterval(tick, 1000);
    show();
  }
  function result(page, q) {
    const hist = store.get('bankExams', []), x = hist[+q.i];
    if (!x) { location.hash = '#/practice/bank'; return; }
    const p = BANK.paperById[x.paper];
    const passLine = x.full * 0.6;
    add(page, backLink('#/practice/bank', '笔试题库'),
      h('div', { class: 'card bank-score' },
        h('div', { class: 'sub' }, `${x.name} · ${x.date}` + (x.auto ? ' · 到时自动交卷' : '')),
        h('div', { class: 'big' }, h('b', null, x.score), h('span', null, ` / ${x.full} 分`)),
        h('div', { class: 'sub' }, `用时 ${fmtDur(x.dur)} · 答错或没答 ${x.wrong.length} 题 · ${x.score >= passLine ? '达到 60% 及格线' : `离 60% 及格线还差 ${r1(passLine - x.score)} 分`}`)));
    const table = (title, rows) => h('div', { class: 'card bank-tbl' }, h('h2', null, title), rows.map(([nm, c, n]) =>
      h('div', { class: 'trow' }, h('span', { class: 'nm' }, nm), h('i', { class: 'bar' }, h('i', { style: `width:${n ? c * 100 / n : 0}%` })), h('span', { class: 'v' }, `${c}/${n}`), h('b', null, pct(c, n)))));
    add(page, table('按科目', SUBS.filter(s => x.bySub[s]).map(s => [SHORT[s], ...x.bySub[s]])),
      table('按题型', TYPES.filter(t => x.byType[t]).map(t => [`${t} ${PTS[t]} 分`, ...x.byType[t]])));
    if (x.wrong.length && p) {
      const listBox = h('div', { class: 'card bank-wrong' }, h('h2', null, '错题'));
      const addAll = h('button', { class: 'btn primary block', onclick: () => { x.wrong.forEach(id => BANK.byId[id] && addBankMistake(BANK.byId[id])); addAll.disabled = true; addAll.textContent = '已加入错题本'; toast(`已加入 ${x.wrong.length} 题`); } }, `全部加入错题本（${x.wrong.length} 题）`);
      add(listBox, addAll);
      x.wrong.slice(0, 200).forEach(id => {
        const qq = BANK.byId[id]; if (!qq) return;
        const mine = x.ans[id] || '';
        const d = h('details', { class: 'wq' }, h('summary', null, h('span', { class: 'no' }, (p.pos[id] || '') + '.'), h('span', { class: 'grow' }, qq.stem)),
          h('div', { class: 'wbody' },
            qq.type !== '判断' ? h('div', { class: 'sub', style: 'white-space:pre-wrap' }, qq.options.map((o, k) => `${String.fromCharCode(65 + k)}. ${o}`).join('\n')) : null,
            h('div', { class: 'verdict no' }, `你的答案 ${fmtAns(qq, mine) || '没答'}，正确答案 ${fmtAns(qq, qq.answer) || '资料没有'}`), notes(qq)));
        listBox.append(d);
      });
      add(page, listBox);
    }
    add(page, h('div', { class: 'row', style: 'margin-top:4px' }, h('a', { class: 'btn grow', href: '#/practice/bank/papers' }, '换一张卷'), h('a', { class: 'btn grow', href: '#/practice/bank' }, '回题库')));
  }
  const fmtAns = (q, a) => !a ? '' : q.type === '判断' ? (a === 'A' ? '对' : '错') : a;

  /* ================================================================ 法规数字卡（数据在 data.json 的 numcards，不加密）
     #/practice/num：选小节；?p=m3 / m4 3、4 月计划范围（可带 f、t 张号）；?p=dk 标了「不会」的；?p=小节号。
     会/不会用问答卡同一套卡片状态（card_id 前缀 num:）；「不会」进错题本，科目「政策与法律法规」。 */
  const NUM_SETS = { m3: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16], m4: [13, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35] };
  const NUM_NAMES = { m3: '3 月：第 1–12、14–16 节', m4: '4 月：第 13、17–35 节' };
  const numSecs = () => (typeof DATA !== 'undefined' && DATA && DATA.numcards) || [];
  const numAll = () => numSecs().flatMap(sec => sec.cards.map(c => ({ ...c, sec })));
  I.num = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h2v5M7 15h4M14 10h3l-3 5h3"/></svg>';
  function numMistake(c) {
    const ex = Object.values(S.mistakes).find(m => m.card_id === c.id && !m.mastered);
    if (ex) { Object.assign(ex, { next_review: addDays(today(), 1), interval_step: 0, correct_streak: 0 }); saveMistake(ex); return; }
    saveMistake(newMistake({
      source: 'card', subject: '政策与法律法规', card_id: c.id, question: `${c.sec.name}：${c.q}`,
      answer: c.a + (c.k ? `\n条款：${c.sec.name}${c.k}` : '') + (c.x ? `\n易混点：${c.x}` : ''), note: `法规数字卡 第 ${c.sec.n} 节 ${c.sec.name}`
    }));
  }
  window.numRoute = function (page, q) {
    const all = numAll();
    add(page, backLink(q.p != null ? '#/practice/num' : '#/practice', q.p != null ? '选小节' : '练习'));
    if (!all.length) { add(page, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, '数字卡还没有生成。')))); return; }
    if (q.p == null) {
      const kn = all.filter(c => S.cards[c.id] === 'know').length, dk = all.filter(c => S.cards[c.id] === 'dontknow');
      add(page, h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '法规数字卡'), h('div', { class: 'sub' }, `${all.length} 张 · 已会 ${kn} · 不会 ${dk.length}`))),
        window.srsDue && srsDue('num').ids.length ? h('a', { class: 'btn primary block', href: '#/practice/num?p=due', style: 'margin-bottom:10px' }, `今天要复习 ${srsDue('num').ids.length} 张`) : null,
        h('a', { class: 'btn soft block', href: '#/practice/num?p=m3', style: 'margin-bottom:10px' }, NUM_NAMES.m3),
        h('a', { class: 'btn soft block', href: '#/practice/num?p=m4', style: 'margin-bottom:10px' }, NUM_NAMES.m4),
        dk.length ? h('a', { class: 'btn block', href: '#/practice/num?p=dk', style: 'margin-bottom:14px' }, `只练标了「不会」的 ${dk.length} 张`) : null);
      const grid = h('div', { class: 'part-grid' });
      numSecs().forEach(sec => {
        const k = sec.cards.filter(c => S.cards[c.id] === 'know').length, d = sec.cards.filter(c => S.cards[c.id] === 'dontknow').length;
        grid.append(h('button', { onclick: () => { location.hash = '#/practice/num?p=' + sec.n; } }, `${sec.n}. ${sec.name}`, h('small', null, `${sec.cards.length} 张` + (k ? ` · 会 ${k}` : '') + (d ? ` · 不会 ${d}` : ''))));
      });
      add(page, grid);
      return;
    }
    let deck, title;
    if (q.p === 'due') { const ids = window.srsDue ? srsDue('num').ids : []; deck = ids.map(id => all.find(c => c.id === id)).filter(Boolean); title = '今天要复习的数字卡'; } // 记忆曲线到期
    else if (q.p === 'dk') { deck = all.filter(c => S.cards[c.id] === 'dontknow'); title = '标了「不会」的数字卡'; }
    else if (NUM_SETS[q.p]) { deck = all.filter(c => NUM_SETS[q.p].includes(c.sec.n)); title = NUM_NAMES[q.p]; }
    else { deck = all.filter(c => c.sec.n === +q.p); title = deck.length ? `${deck[0].sec.n}. ${deck[0].sec.name}` : '数字卡'; }
    const f = +q.f || 0, t = +q.t || 0;
    if (f) deck = deck.slice(f - 1, t || deck.length);
    add(page, h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title', style: 'font-size:22px' }, title), h('div', { class: 'sub' }, `${deck.length} 张` + (f ? `（第 ${f}${t && t !== f ? '–' + t : ''} 张）` : '')))));
    if (!deck.length) { add(page, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, q.p === 'dk' ? '没有标「不会」的卡。' : q.p === 'due' ? '今天要复习的数字卡都复习完了。' : '这里还没有卡片。')))); return; }
    let order = deck, i = 0;
    const holder = h('div');
    const setSeg = e => e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget));
    add(page, h('div', { class: 'row', style: 'margin:0 0 12px' }, h('div', { class: 'seg grow' },
      h('button', { class: 'on', onclick: e => { order = deck; i = 0; setSeg(e); show(); } }, '按顺序'),
      h('button', { onclick: e => { order = shuffle(deck); i = 0; setSeg(e); show(); } }, '随机'))), holder);
    function show() {
      holder.innerHTML = '';
      if (i >= order.length) {
        const kn = order.filter(c => S.cards[c.id] === 'know').length;
        add(holder, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', { style: 'color:var(--fg);font-weight:600;font-size:18px' }, '这一组练完了'), h('p', null, `其中标「会」的 ${kn} 张。标「不会」的已经放进错题。`)),
          h('div', { class: 'row', style: 'justify-content:center' }, h('button', { class: 'btn primary', onclick: () => { i = 0; show(); } }, '再练一遍'), h('a', { class: 'btn', href: '#/mistakes' }, '看错题'))));
        return;
      }
      const c = order[i], st = S.cards[c.id];
      const ans = h('div', { class: 'num-ans', hidden: true },
        h('div', { class: 'sub' }, '答案'), h('p', { class: 'num-a' }, c.a),
        c.k ? h('div', { class: 'num-k' }, h('b', null, '条款 '), `${c.sec.name}${c.k}`) : null,
        c.x ? h('div', { class: 'note' }, h('b', null, '易混点 '), c.x) : null);
      const judge = h('div', { class: 'judge', hidden: true },
        h('button', { class: 'btn rec', onclick: () => { setCardStatus(c.id, 'dontknow'); numMistake(c); toast('已加入错题'); i++; show(); } }, '不会'),
        h('button', { class: 'btn green', onclick: () => { setCardStatus(c.id, 'know'); i++; show(); } }, '会'));
      const showA = h('button', { class: 'btn primary block', style: 'margin-top:12px', onclick: () => { ans.hidden = false; judge.hidden = false; showA.remove(); } }, '看答案');
      add(holder, h('div', { class: 'qa-card num-card' },
        h('div', { class: 'row' }, h('span', { class: 'tag red' }, `${i + 1} / ${order.length}`), h('span', { class: 'tag' }, `${c.sec.n}. ${c.sec.name}`),
          st === 'dontknow' ? h('span', { class: 'tag gold' }, '上次不会') : st === 'know' ? h('span', { class: 'tag green' }, '上次会') : null),
        h('p', { class: 'q' }, c.q), showA, ans, judge,
        h('div', { class: 'row', style: 'justify-content:space-between;margin-top:12px' },
          h('button', { class: 'btn ghost sm', disabled: i === 0, onclick: () => { i--; show(); } }, '‹ 上一张'),
          h('button', { class: 'btn ghost sm', onclick: () => { i++; show(); } }, '跳过 ›'))));
    }
    show();
  };
})();
