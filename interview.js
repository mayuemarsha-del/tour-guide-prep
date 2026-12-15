/* 模拟面试、口译听说、检查点记分、我的录音。
   用到 app.js 里的全局：DATA、S、h、add、icon、tx、hasTbd、store、toast、today、addDays、diffDays、cn、pd、ds、fmtDur、shuffle、uuid、
   Recorder、SR、TTS、HAS_MEDIA、pickVoice、stopSpeak、align、diffView、keywords、keywordView、speechReport、tokenize、normWord、
   setCheck、isDone、openSheet、closeSheet、route、backLink、speakBtn、partCards、sightById、activeRec。
   对外入口（app.js / mindmap.js 里各一行接入）：
     window.ivRoute(page, mode, q)      练习页路由：mock 模拟面试、recs 我的录音、interp?listen=1 口译听说
     window.ivPracticeEntries()          练习页入口
     window.ivInterpEntry(s, dir)        口译页「听说模式」入口
     window.ivToday(page, day, readOnly) 今天页：填写检查结果、补课提示
     window.recSaveBtn(r, meta)          录音结果下面的「保存到存档」
     window.mmFlag(node)                 知识地图节点的「未达标」标记
   同步：检查结果、模拟成绩、听说打卡都存成打卡表里的特殊 item_id（ck:日期:项=值、mock:编号=总分、interp-listen），不新建表。
   录音存档只存本机 IndexedDB，不上传。 */
'use strict';
(function () {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const pct = x => x == null ? '–' : Math.round(x * 100) + '%';
  const r1 = x => Math.round(x * 10) / 10;

  /* ================================================================ 朗读题目（等读完再返回） */
  function say(text, lang) {
    return new Promise(res => {
      if (useClips()) { speak(text, null, lang, null, () => res(true)); return; }
      if (!TTS) { toast('这台设备不支持朗读'); res(false); return; }
      stopSpeak();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang; u.rate = lang.startsWith('zh') ? 1 : S.rate;
      const v = pickVoice(lang); if (v) u.voice = v;
      let done = false; const fin = () => { if (!done) { done = true; res(true); } };
      u.onend = fin; u.onerror = fin;
      speechSynthesis.speak(u);
      setTimeout(fin, 6000 + text.length * 140); // iOS 偶尔不触发 onend
    });
  }

  /* ================================================================ 要点比对：参考译文去掉虚词后的实词、数字、专名 */
  const FN = new Set(("a an the this that these those it its is are was were be been being am do does did done have has had will would shall should can could may might must " +
    "to of in on at by for from with as into onto over under about after before during through than then and or nor but so if because while when where which who whom whose what how why " +
    "there here they them their theirs he him she his her hers we our ours us you your yours i me my mine not no also very just only too more most many much some any each every all both " +
    "such other own same up down out off again further once let lets please").split(' '));
  const stem = t => t.length > 4 ? t.replace(/ies$/, 'y').replace(/(ing|ed|es|s)$/, '') : t;
  const enToks = text => tokenize(text).toks.map(stem);
  /** 英文要点：连续大写词合成一个专名，数字单独一个，其余实词（3 个字母以上）各一个 */
  function enPoints(text) {
    const out = [], seen = new Set(); let cap = null;
    String(text || '').split(/\s+/).filter(Boolean).forEach((raw, i, arr) => {
      const w = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9']+$/g, '');
      const brk = /[.,;:!?)"”]$/.test(raw);
      if (!w) { cap = null; return; }
      const lw = w.toLowerCase().replace(/'s$/, '');
      const sentStart = i === 0 || /[.!?]["”]?$/.test(arr[i - 1]);
      const isCap = /^[A-Z]/.test(w) && !FN.has(lw) && !(sentStart && FN.has(lw));
      const toks = normWord(w).map(stem).filter(t => !FN.has(t));
      if (!toks.length || (FN.has(lw) && !/\d/.test(w))) { cap = null; return; }
      if (isCap && cap) { cap.word += ' ' + w; cap.toks.push(...toks); }
      else if (/\d/.test(w) || isCap || w.length >= 3) { const p = { word: w, toks }; out.push(p); cap = isCap ? p : null; }
      else cap = null;
      if (brk) cap = null;
    });
    return out.filter(p => { const k = p.toks.join(' '); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  const ZFN = new Set('的 了 是 在 和 与 及 也 都 就 这 那 这个 那个 这里 那里 我们 大家 你们 他们 它们 其 之 而 并 被 把 让 给 对 从 到 向 为 以 于 等 着 过 吧 呢 吗 啊 一个 有 很 还 又 再 将 要 会 可以 能 请 中 上 下 里 个 时 所 就是 已经 非常 一些 一下'.split(' '));
  const CN_D = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }, CN_U = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  /** 中文数字转阿拉伯数字：一四二零 → 1420，三百六十 → 360 */
  function cnNum(s) {
    return s.replace(/[零〇一二两三四五六七八九十百千万]{2,}|[零〇一二三四五六七八九十]/g, m => {
      if (!/[十百千万]/.test(m)) return m.split('').map(c => CN_D[c]).join('');
      let total = 0, sec = 0, num = 0;
      for (const c of m) {
        if (c in CN_D) num = CN_D[c];
        else if (c === '万') { total += (sec + num) * 10000; sec = 0; num = 0; }
        else { sec += (num || 1) * CN_U[c]; num = 0; }
      }
      return String(total + sec + num);
    });
  }
  const zhNorm = s => cnNum(String(s || '')).replace(/[\s，。、；：！？“”「」《》（）,.;:!?()'"·—-]/g, '');
  function zhPoints(text) {
    const t = String(text || '');
    let segs;
    try { segs = [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(t)].filter(x => x.isWordLike).map(x => x.segment); }
    catch (e) { segs = t.split(/[\s，。、；：！？“”「」《》（）,.;:!?()]+/).filter(Boolean); }
    const seen = new Set(), out = [];
    segs.forEach(w => {
      if (!(/\d|[零〇一二两三四五六七八九十百千万]{2,}/.test(w) || (w.length >= 2 && !ZFN.has(w)))) return;
      const k = zhNorm(w); if (!k || seen.has(k)) return;
      seen.add(k); out.push({ word: w, key: k });
    });
    return out;
  }
  /** 每个要点是否说到 */
  function hitPoints(points, transcript, zh) {
    if (zh) { const t = zhNorm(transcript); return points.map(p => t.includes(p.key)); }
    const have = new Set(enToks(transcript));
    return points.map(p => p.toks.every(t => have.has(t)));
  }
  function pointsView(points, hits) {
    const miss = points.filter((p, k) => !hits[k]);
    return h('div', { class: 'iv-pts' },
      h('div', { class: 'sub' }, `要点说到 ${hits.filter(Boolean).length} / ${points.length}`),
      h('div', { class: 'kw' }, points.map((p, k) => h('span', { class: hits[k] ? 'hit' : 'iv-miss' }, p.word))),
      miss.length ? h('div', { class: 'iv-missline' }, h('b', null, '漏掉的要点：'), miss.map(p => p.word).join('、')) : h('div', { class: 'iv-missline ok' }, '要点都说到了'));
  }

  /* ================================================================ 录音存档：IndexedDB，meta 和音频分开存，列表只读 meta */
  const DB = 'guide-recs';
  let dbp = null;
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('这台设备的浏览器不能存录音')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('audio', { keyPath: 'id' }); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error || new Error('打不开本机存储'));
    });
    dbp.catch(() => { dbp = null; });
    return dbp;
  }
  async function idbDo(stores, mode, fn) {
    const d = await idb();
    return new Promise((res, rej) => {
      const t = d.transaction(stores, mode); let out;
      Promise.resolve(fn(t)).then(v => { out = v; });
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('存储空间不够'));
    });
  }
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const recList = () => idbDo(['meta'], 'readonly', t => reqP(t.objectStore('meta').getAll())).then(list => list.sort((a, b) => b.at.localeCompare(a.at)));
  const recAudio = id => idbDo(['audio'], 'readonly', t => reqP(t.objectStore('audio').get(id)));
  const recDel = ids => idbDo(['meta', 'audio'], 'readwrite', t => { [].concat(ids).forEach(id => { t.objectStore('meta').delete(id); t.objectStore('audio').delete(id); }); });
  /** 评价指标：语速、停顿、匹配率（逐词或要点） */
  function metricsOf(r, ref, how) {
    const m = { how, wpm: null, pauses: r.pauses ? r.pauses.count : null, longest: r.pauses ? r1(r.pauses.longest || 0) : null, match: null };
    const t = r.recognized ? r.transcript : '';
    if (t && how !== 'zh' && r.duration > 3) m.wpm = Math.round(tokenize(t).words.length / (r.duration / 60));
    if (t && ref) {
      if (how === 'en') { const al = align(ref, t); m.match = al.total ? al.correct / al.total : null; }
      else { const pts = how === 'zh' ? zhPoints(ref) : enPoints(ref); const hit = hitPoints(pts, t, how === 'zh'); m.match = pts.length ? hit.filter(Boolean).length / pts.length : null; }
    }
    return m;
  }
  async function archive(r, meta) {
    if (!r || !r.blob) throw new Error('这台设备没有录到可以保存的音频');
    const buf = await r.blob.arrayBuffer();
    const id = uuid();
    const m = { id, at: new Date().toISOString(), day: today(), dur: r.duration, transcript: r.transcript || '', type: r.blob.type || 'audio/mp4', size: buf.byteLength, ...meta };
    await idbDo(['meta', 'audio'], 'readwrite', t => { t.objectStore('meta').put(m); t.objectStore('audio').put({ id, buf }); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
    return m;
  }
  /** 录音结果下面的「保存到存档」。meta：{kind:'para'|'full', sight, para, ref} */
  window.recSaveBtn = function (r, meta) {
    if (!r || !r.blob) return null;
    const s = sightById(meta.sight);
    const b = h('button', { type: 'button', class: 'btn soft sm iv-save' }, '保存到存档');
    b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = '正在保存';
      try {
        await archive(r, {
          kind: meta.kind, sight: meta.sight, para: meta.para || null,
          group: `tour:${meta.sight}:${meta.kind === 'full' ? 'full' : 'p' + meta.para}`,
          title: `${s ? s.name : ''} · ${meta.kind === 'full' ? '整篇' : '第 ' + meta.para + ' 段'}`,
          metrics: metricsOf(r, meta.ref, 'en')
        });
        b.textContent = '已保存到我的录音';
      } catch (e) { b.disabled = false; b.textContent = '保存到存档'; toast('没有保存成功：' + e.message); }
    });
    return h('div', { class: 'acts', style: 'margin-top:10px' }, b, h('a', { class: 'btn ghost sm', href: '#/practice/recs' }, '我的录音 ›'));
  };

  /* ================================================================ 模拟面试 */
  const WEIGHTS = [['etq', '礼貌礼仪', 5], ['lang', '语言表达', 25], ['tour', '景点讲解', 30], ['std', '导游服务规范', 10], ['resp', '应变能力', 5], ['know', '综合知识', 5], ['interp', '口译', 20]];
  const TOTAL = 37 * 60;
  const SUGG = { tour: 480, zh2en: 120, en2zh: 120, qa: 180 };
  const CAT = { know: '综合知识', std: '导游服务规范', resp: '应变能力' };
  const qName = q => q.type === 'tour' ? '景点讲解' : q.type === 'zh2en' ? '口译 · 中译英' : q.type === 'en2zh' ? '口译 · 英译中' : '知识问答 · ' + CAT[q.cat];
  const qSugg = q => q.type === 'tour' ? '建议 7–8 分钟' : `建议 ${q.sugg / 60} 分钟内`;
  let M = null, mTimer = null;

  function newMock() {
    const pool = dir => DATA.sights.flatMap(x => x.interp[dir].filter(it => !hasTbd(it.zh, it.en)).map(it => ({ ...it, sight: x })));
    const cards = f => DATA.parts.filter(p => f(p.num)).flatMap(p => partCards(p).filter(c => c.qen && c.aen && !hasTbd(c.q, c.a, c.aen)).map(c => ({ ...c, part: p })));
    // 7 道问答按评分比例：综合知识 5%、规范 10%、应变 5% → 2 : 3 : 2
    const qa = shuffle([
      ...shuffle(cards(n => n <= 22)).slice(0, 2).map(c => ({ c, cat: 'know' })),
      ...shuffle(cards(n => n === 23)).slice(0, 3).map(c => ({ c, cat: 'std' })),
      ...shuffle(cards(n => n === 24)).slice(0, 2).map(c => ({ c, cat: 'resp' }))]);
    const qs = [{ type: 'tour', sight: pick(DATA.sights) }, { type: 'zh2en', it: pick(pool('zh2en')) }, { type: 'en2zh', it: pick(pool('en2zh')) },
      ...qa.map(x => ({ type: 'qa', card: x.c, cat: x.cat }))];
    qs.forEach((q, i) => { q.n = i + 1; q.sugg = SUGG[q.type]; q.plays = 0; });
    return { id: uuid(), day: today(), qs, i: 0, phase: 'intro', startAt: null, endAt: null, scores: null, saved: false };
  }
  const elapsed = () => M.startAt ? Math.min(TOTAL, ((M.endAt || Date.now()) - M.startAt) / 1000) : 0;
  function startTimer() {
    clearInterval(mTimer);
    mTimer = setInterval(() => {
      if (!M || M.phase !== 'run') { clearInterval(mTimer); return; }
      const left = TOTAL - elapsed();
      const box = M.holder;
      const L = box && box.querySelector('.iv-left'), Q = box && box.querySelector('.iv-qtime');
      if (L) { L.textContent = '剩 ' + fmtDur(Math.max(0, left)); L.classList.toggle('warn', left < 300); }
      const q = M.qs[M.i];
      if (Q && q) { const t = (Date.now() - q.start) / 1000; Q.textContent = `本题 ${fmtDur(t)} · ${qSugg(q)}`; Q.classList.toggle('warn', t > (q.type === 'tour' ? 510 : q.sugg)); }
      if (left <= 0) finishMock(true);
    }, 500);
  }
  async function finishMock(timeUp) {
    if (!M || M.phase !== 'run') return;
    M.timeUp = !!timeUp;
    if (M.rec && M.rec.active) await stopQ(M.qs[M.i]);
    M.endAt = Date.now(); M.phase = 'result'; clearInterval(mTimer);
    stopSpeak();
    if (timeUp) toast('37 分钟到，自动交卷');
    if (M.redraw) M.redraw();
  }
  /** 题目里要念的文字和语言 */
  function qAudio(q) {
    if (q.type === 'zh2en') return [q.it.zh, 'zh-CN'];
    if (q.type === 'en2zh') return [q.it.en, 'en-US'];
    if (q.type === 'qa') return [q.card.qen, 'en-US'];
    return null;
  }
  const qRef = q => q.type === 'tour' ? q.sight.paras.map(p => p.en).join(' ') : q.type === 'zh2en' ? q.it.en : q.type === 'en2zh' ? q.it.zh : q.card.aen;
  const qHow = q => q.type === 'tour' ? 'en' : q.type === 'en2zh' ? 'zh' : 'pts';
  async function stopQ(q) {
    const r = await M.rec.stop();
    M.rec = null; q.rec = r;
    // 模拟面试默认保存到存档
    if (r.blob) {
      const g = q.type === 'tour' ? `tour:${q.sight.id}:full` : q.type === 'qa' ? `qa:${q.card.id}` : `interp:${q.it.id}`;
      const title = q.type === 'tour' ? `${q.sight.name} · 整篇` : q.type === 'qa' ? `问答 · ${q.card.q}` : `${q.type === 'zh2en' ? '中译英' : '英译中'} · ${q.it.zh.slice(0, 24)}`;
      archive(r, { kind: 'mock', mock: M.id, qn: q.n, sight: q.type === 'tour' ? q.sight.id : q.type === 'qa' ? null : q.it.sight.id, group: g, title, metrics: metricsOf(r, qRef(q), qHow(q)) })
        .then(m => { q.saved = m.id; }).catch(() => { q.saveFail = true; });
    }
    return r;
  }

  function renderMock(page) {
    if (!M) M = newMock();
    const holder = h('div', { class: 'iv' });
    add(page, holder);
    M.holder = holder;
    const draw = M.redraw = () => {
      if (M.holder !== holder) return;
      holder.innerHTML = '';
      if (M.phase === 'intro') mockIntro(holder);
      else if (M.phase === 'run') mockQuestion(holder);
      else mockResult(holder);
      window.scrollTo(0, 0);
    };
    draw();
    if (M.phase === 'run') startTimer();
  }

  function mockIntro(box) {
    add(box, backLink('#/practice', '练习'),
      h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '模拟面试'), h('div', { class: 'sub' }, '37 分钟 · 10 道题 · 按顺序作答，不能回到上一题'))));
    add(box, h('div', { class: 'card iv-flow' },
      h('h2', null, '流程'),
      h('ol', null,
        h('li', null, h('b', null, '景点讲解 1 道'), h('span', null, '6 个景点随机抽 1 个，只显示题签要求，建议 7–8 分钟')),
        h('li', null, h('b', null, '口译 2 道'), h('span', null, '和考场一致：中译英显示中文题干，英译中只播英文声音，可以重听 1 次，开始录音后不能再听')),
        h('li', null, h('b', null, '知识问答 7 道'), h('span', null, '综合知识 2、导游服务规范 3、应变 2，英文播报，每道约 3 分钟'))),
      h('div', { class: 'iv-weights' }, WEIGHTS.map(([, n, w]) => h('span', null, n, h('b', null, w + '%'))))));
    add(box, h('div', { class: 'card iv-etq' },
      h('h2', null, '礼仪提醒'),
      h('p', null, h('b', null, '开头：'), '先问好再开讲，比如 ', h('i', { lang: 'en' }, 'Good morning, ladies and gentlemen. Welcome to Beijing.')),
      h('p', null, h('b', null, '结尾：'), '讲完致谢道别，比如 ', h('i', { lang: 'en' }, 'Thank you for listening. Have a nice day!')),
      h('p', { class: 'sub' }, '考场是人机对话、全程录像，头部放在画面中央，语速平稳。')));
    if (!SR || !HAS_MEDIA) add(box, h('div', { class: 'info' }, !HAS_MEDIA ? '这台设备不能录音，只能计时练习。' : '这台设备不支持语音识别，结束后可以回放录音，但没有自动对照。'));
    const hist = store.get('mockHist', []);
    if (hist.length) add(box, trendCard(hist));
    add(box, h('button', { class: 'btn primary block iv-start', onclick: () => {
      M.phase = 'run'; M.startAt = Date.now(); M.i = 0; M.qs[0].start = Date.now(); startTimer(); M.redraw();
    } }, '开始模拟，计时 37 分钟'));
    add(box, h('button', { class: 'btn ghost block', onclick: () => { M = newMock(); renderAgain(); } }, '重新抽题'));
  }
  function renderAgain() { const v = $('#view .page'); if (v) { v.innerHTML = ''; renderMock(v); } }

  function mockQuestion(box) {
    const q = M.qs[M.i];
    if (!q.start) q.start = Date.now();
    const left = TOTAL - elapsed();
    add(box, h('div', { class: 'iv-bar' },
      h('div', { class: 'iv-bar-top' }, h('b', null, `第 ${q.n} / 10 题`), h('span', { class: 'iv-left' + (left < 300 ? ' warn' : '') }, '剩 ' + fmtDur(Math.max(0, left)))),
      h('div', { class: 'iv-steps', 'aria-hidden': 'true' }, M.qs.map((x, k) => h('i', { class: k < M.i ? 'done' : k === M.i ? 'on' : '' })))));
    add(box, h('div', { class: 'iv-qhead' }, h('span', { class: 'iv-cat iv-c-' + q.type }, qName(q)), h('span', { class: 'iv-qtime sub' }, `本题 0:00 · ${qSugg(q)}`)));

    const card = h('div', { class: 'qa-card iv-q' });
    if (q.n === 1) add(card, h('div', { class: 'iv-tip' }, h('b', null, '开头礼仪'), '先问好、简单欢迎，再进入讲解。'));
    let playBtn = null;
    if (q.type === 'tour') {
      add(card, h('div', { class: 'sub' }, '景点讲解题签'), h('h2', { class: 'iv-sight' }, q.sight.name), h('p', { class: 'iv-ticket' }, q.sight.ticket || '题签要求没有读到，按导游词讲。'),
        h('p', { class: 'sub' }, '不显示导游词。准备好就开始录音，讲完点停止。'));
    } else {
      const [text, lang] = qAudio(q);
      // 和 2026 考生须知一致：中译外题干中文显示，外译中和知识问答只播报
      if (q.type === 'zh2en') add(card, h('div', { class: 'sub' }, '中译英题干，看文字译成英文'), h('p', { class: 'iv-ticket iv-zhq' }, tx(q.it.zh)));
      else add(card, h('div', { class: 'hidden-q' }, q.type === 'qa' ? '题目只播英文声音，听完用英语回答' : '题目只播英文声音，听完译成中文'));
      playBtn = h('button', { type: 'button', class: 'btn primary' }, icon('speak'), h('span', { class: 'l' }, '播放题目'));
      const setPlay = () => {
        const n = q.plays;
        setBtnLabel(playBtn, n === 0 ? '播放题目' : n === 1 ? '再听一次，最后 1 次' : '已播放 2 次');
        playBtn.disabled = n >= 2 || q.locked;
        if (q.locked && n < 2) setBtnLabel(playBtn, '开始录音后不能再听');
      };
      playBtn.addEventListener('click', async () => {
        if (q.plays >= 2 || q.locked) return;
        q.plays++; playBtn.disabled = true; setBtnLabel(playBtn, '正在播放');
        await say(text, lang);
        setPlay();
      });
      setPlay();
      add(card, h('div', { class: 'acts' }, playBtn));
    }
    if (q.n === 10) add(card, h('div', { class: 'iv-tip' }, h('b', null, '结尾礼仪'), '答完最后一题，说一句致谢再停止录音，比如 Thank you very much.'));

    const live = h('div', { class: 'live-text' });
    const out = h('div');
    const recBtn = h('button', { type: 'button', class: 'btn rec iv-recbtn' }, icon('mic'), h('span', { class: 'l' }, q.rec ? '重新录音' : '开始录音'));
    const nextBtn = h('button', { type: 'button', class: 'btn primary block iv-next', hidden: !q.rec }, M.i === 9 ? '交卷，看结果' : '下一题 ›');
    const skipBtn = h('button', { type: 'button', class: 'btn ghost block', hidden: true }, '不录音，直接下一题');
    const showRec = r => {
      out.innerHTML = '';
      if (r.url) out.append(h('audio', { controls: true, src: r.url, preload: 'auto' }));
      out.append(h('div', { class: 'sub', style: 'margin-top:6px' }, `录了 ${fmtDur(r.duration)}` + (r.recognized ? '' : '，这台设备没有语音识别，结果页只能回放')));
    };
    if (q.rec) showRec(q.rec);
    recBtn.addEventListener('click', async () => {
      if (M.rec && M.rec.active) {
        recBtn.disabled = true; setBtnLabel(recBtn, '处理中');
        const r = await stopQ(q);
        recBtn.disabled = false; recBtn.classList.remove('on'); setBtnLabel(recBtn, '重新录音');
        live.textContent = ''; showRec(r); nextBtn.hidden = false;
        return;
      }
      out.innerHTML = ''; nextBtn.hidden = true;
      q.locked = true; if (playBtn) { playBtn.disabled = true; if (q.plays < 2) setBtnLabel(playBtn, '开始录音后不能再听'); }
      stopSpeak();
      M.rec = new Recorder({ lang: q.type === 'en2zh' ? 'zh-CN' : 'en-US', onText: t => { live.textContent = t.split(' ').slice(-24).join(' '); } });
      try { await M.rec.start(); recBtn.classList.add('on'); setBtnLabel(recBtn, '答完了，停止'); }
      catch (e) { M.rec = null; out.append(h('div', { class: 'err' }, e.message)); skipBtn.hidden = false; }
    });
    const goNext = async () => {
      if (M.rec && M.rec.active) await stopQ(q);
      stopSpeak();
      q.end = Date.now();
      if (M.i >= 9) { finishMock(false); return; }
      M.i++; M.qs[M.i].start = Date.now(); M.redraw();
    };
    nextBtn.addEventListener('click', goNext); skipBtn.addEventListener('click', goNext);
    add(card, h('div', { class: 'iv-recrow' }, recBtn), live, out);
    add(box, card, nextBtn, skipBtn);
    const endRow = h('div', { class: 'iv-end' });
    const fillEnd = () => {
      endRow.innerHTML = '';
      endRow.append(h('button', { class: 'btn ghost sm', onclick: () => {
        endRow.innerHTML = '';
        endRow.append(h('div', { class: 'confirm' }, h('span', { class: 'grow' }, '提前结束？已答的题会出结果。'),
          h('button', { class: 'btn primary sm', onclick: () => finishMock(false) }, '结束'), h('button', { class: 'btn sm', onclick: fillEnd }, '继续答')));
      } }, '提前结束'));
    };
    fillEnd();
    add(box, endRow);
  }

  /** 导游词按小节列要点，看讲解覆盖了哪些 */
  function tourPoints(sight, transcript) {
    const secs = [];
    sight.paras.forEach(p => { const last = secs[secs.length - 1]; if (last && last.name === p.section) last.text += ' ' + p.en; else secs.push({ name: p.section, text: p.en }); });
    const have = new Set(tokenize(transcript || '').toks);
    return h('div', { class: 'iv-secs' }, secs.map(sec => {
      const ks = keywords(sec.text), hit = ks.filter(k => k.toks.every(t => have.has(t)));
      return h('div', { class: 'iv-sec' }, h('div', { class: 'iv-sec-h' }, h('b', null, sec.name), transcript ? h('span', { class: 'sub' }, `要点 ${hit.length}/${ks.length}`) : null),
        h('div', { class: 'kw' }, ks.map(k => h('span', { class: !transcript ? 'iv-plain' : hit.includes(k) ? 'hit' : 'iv-miss' }, k.word))));
    }));
  }
  /** 每项自评的参考建议（0–10） */
  function suggest() {
    const qs = M.qs, m = q => q.rec && q.rec.recognized && q.rec.transcript ? metricsOf(q.rec, qRef(q), qHow(q)) : null;
    const avg = list => { const v = list.map(m).filter(x => x && x.match != null).map(x => x.match); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const t = qs[0], tm = m(t);
    const out = {};
    const durOk = t.rec ? (t.rec.duration >= 420 && t.rec.duration <= 510) : false;
    out.tour = tm ? [Math.round(Math.min(10, tm.match * 10 + (durOk ? 1 : -1))), `导游词说到 ${pct(tm.match)}，时长 ${fmtDur(t.rec.duration)}`] : null;
    const it = avg(qs.filter(q => q.type !== 'tour' && q.type !== 'qa'));
    out.interp = it != null ? [Math.round(it * 10), `口译要点平均 ${pct(it)}`] : null;
    for (const c of ['know', 'std', 'resp']) { const a = avg(qs.filter(q => q.cat === c)); out[c] = a != null ? [Math.round(Math.min(10, a * 10 + 2)), `关键词平均 ${pct(a)}`] : null; }
    const pauses = qs.filter(q => q.rec && q.rec.pauses).reduce((s, q) => s + q.rec.pauses.count, 0);
    out.lang = tm ? [Math.max(3, 8 - Math.min(5, pauses)), `超过 2 秒的停顿共 ${pauses} 次，回放听发音和语法`] : null;
    out.etq = [null, '开头问好、结尾致谢都说了吗'];
    return out;
  }
  const totalOf = sc => Math.round(WEIGHTS.reduce((s, [k, , w]) => s + w * (sc[k] || 0) / 10, 0));

  function mockResult(box) {
    const used = elapsed();
    const recs = M.qs.filter(q => q.rec).length;
    add(box, backLink('#/practice', '练习'),
      h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '模拟结果'), h('div', { class: 'sub' }, `${cn(M.day)} · ${M.timeUp ? '时间到自动交卷' : '已交卷'}`))));
    add(box, h('div', { class: 'card' }, h('div', { class: 'stat-row', style: 'margin:0' },
      h('div', { class: 'stat' }, h('b', null, fmtDur(used)), h('span', null, '用时 / 37:00')),
      h('div', { class: 'stat' }, h('b', null, `${recs}/10`), h('span', null, '已录音')),
      h('div', { class: 'stat' }, h('b', null, M.qs[0].rec ? fmtDur(M.qs[0].rec.duration) : '–'), h('span', null, '讲解时长')))));

    add(box, h('div', { class: 'sec-title' }, h('span', null, '逐题回放和参考答案')));
    M.qs.forEach(q => {
      const r = q.rec;
      const body = h('div', { class: 'iv-rbody' });
      const det = h('details', { class: 'card iv-rq', open: q.n <= 2 }, h('summary', null,
        h('span', { class: 'iv-rn' }, q.n), h('span', { class: 'grow' }, h('b', null, qName(q)), h('span', { class: 'sub' }, q.type === 'tour' ? q.sight.name : q.type === 'qa' ? q.card.q : q.it.zh)),
        h('span', { class: 'iv-rd ' + (r ? '' : 'no') }, r ? fmtDur(r.duration) : '没录')), body);
      if (r && r.url) add(body, h('audio', { controls: true, src: r.url, preload: 'none' }));
      const said = r && r.recognized && r.transcript;
      if (r && !r.recognized) add(body, h('div', { class: 'info' }, '这台设备没有语音识别，只能回放自己听。'));
      if (q.type === 'tour') {
        if (r) { const tmp = h('div'); speechReport(r, qRef(q), tmp, { target: true }); const sc = tmp.querySelector('.score'); if (sc) add(body, sc); }
        add(body, h('div', { class: 'sub iv-lab' }, '题签要求'), h('p', { class: 'iv-ticket' }, q.sight.ticket));
        add(body, h('div', { class: 'sub iv-lab' }, '导游词要点', said ? '：灰底划线是没讲到的' : ''), tourPoints(q.sight, said ? r.transcript : ''));
        if (said) { const al = align(qRef(q), r.transcript); add(body, h('details', { class: 'iv-more' }, h('summary', null, '看逐词对照'), diffView(al))); }
      } else if (q.type === 'qa') {
        add(body, h('div', { class: 'sub iv-lab' }, '问题'), h('p', { class: 'en-text', lang: 'en' }, tx(q.card.qen)), h('p', { class: 'zh' }, tx(q.card.q)));
        if (said) add(body, h('div', { class: 'info' }, h('div', null, '你说的：', h('span', { lang: 'en' }, r.transcript)), keywordView(q.card.aen, r.transcript)));
        add(body, h('div', { class: 'sub iv-lab' }, '参考答案'), h('p', { class: 'en-text', lang: 'en' }, tx(q.card.aen)), h('p', { class: 'zh' }, tx(q.card.a)));
      } else {
        const zh = q.type === 'en2zh', ref = zh ? q.it.zh : q.it.en, src = zh ? q.it.en : q.it.zh;
        if (said) { const pts = zh ? zhPoints(ref) : enPoints(ref); add(body, h('div', { class: 'info' }, h('div', null, '你说的：', r.transcript), pointsView(pts, hitPoints(pts, r.transcript, zh)))); }
        add(body, h('div', { class: 'sub iv-lab' }, '原文'), h('p', { class: zh ? 'en-text' : 'zh', lang: zh ? 'en' : 'zh' }, tx(src)),
          h('div', { class: 'sub iv-lab' }, '参考译文'), h('p', { class: zh ? 'zh' : 'en-text', lang: zh ? 'zh' : 'en' }, tx(ref)));
      }
      add(box, det);
    });

    // 自评
    const sug = suggest();
    if (!M.scores) { M.scores = {}; WEIGHTS.forEach(([k]) => { M.scores[k] = sug[k] && sug[k][0] != null ? Math.max(0, Math.min(10, sug[k][0])) : 6; }); }
    const totalEl = h('b', null, totalOf(M.scores));
    const sc = h('div', { class: 'card iv-score' },
      h('div', { class: 'iv-score-h' }, h('h2', null, '按 7 个评分项自评'), h('div', { class: 'iv-total' }, totalEl, h('small', null, ' / 100'))),
      h('p', { class: 'sub', style: 'margin:0 0 6px' }, '每项 0–10 分，按权重折成总分。参考值来自语音识别，以你回听的感觉为准。'));
    WEIGHTS.forEach(([k, name, w]) => {
      const val = h('b', { class: 'iv-val' }, M.scores[k]);
      const input = h('input', { type: 'range', min: 0, max: 10, step: 1, value: M.scores[k], 'aria-label': name, disabled: M.saved });
      input.addEventListener('input', () => { M.scores[k] = +input.value; val.textContent = input.value; totalEl.textContent = totalOf(M.scores); });
      add(sc, h('div', { class: 'iv-sl' }, h('div', { class: 'iv-sl-h' }, h('span', null, name, h('small', null, ` ${w}%`)), val), input,
        sug[k] ? h('div', { class: 'iv-sl-hint' }, sug[k][1]) : null));
    });
    const saveBtn = h('button', { class: 'btn primary block', disabled: M.saved }, M.saved ? '成绩已保存' : '保存成绩');
    saveBtn.addEventListener('click', () => {
      if (M.saved) return;
      const total = totalOf(M.scores);
      const hist = store.get('mockHist', []);
      hist.push({ id: M.id, day: M.day, at: new Date().toISOString(), total, items: { ...M.scores }, used: Math.round(used), recs, sight: M.qs[0].sight.id });
      store.set('mockHist', hist.slice(-200));
      setCheck(M.day, `mock:${M.id.slice(0, 8)}=${total}`, true); // 同步：打卡表里记一次模拟和总分
      M.saved = true; toast('成绩已保存'); M.redraw();
    });
    add(sc, saveBtn);
    add(box, sc);
    const hist = store.get('mockHist', []);
    if (hist.length) add(box, trendCard(hist));
    add(box, h('div', { class: 'row', style: 'margin-top:12px' },
      h('button', { class: 'btn primary grow', onclick: () => { M = newMock(); renderAgain(); } }, '再模拟一次'),
      h('a', { class: 'btn grow', href: '#/practice/recs' }, '我的录音')));
  }

  /** 成绩趋势：总分折线 + 最近两次各项对比 */
  function trendCard(hist) {
    const list = hist.slice(-12);
    const W = 320, H = 132, padL = 28, padR = 10, top = 12, bot = 24;
    const x = i => padL + (list.length === 1 ? (W - padL - padR) / 2 : i * (W - padL - padR) / (list.length - 1));
    const y = v => top + (100 - v) / 100 * (H - top - bot);
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="iv-chart" role="img" aria-label="模拟总分趋势">`;
    [0, 60, 100].forEach(v => { svg += `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" class="${v === 60 ? 'g60' : 'g'}"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; });
    svg += `<polyline points="${list.map((p, i) => `${x(i)},${y(p.total)}`).join(' ')}" class="ln"/>`;
    list.forEach((p, i) => { svg += `<circle cx="${x(i)}" cy="${y(p.total)}" r="${i === list.length - 1 ? 5 : 3.5}" class="${i === list.length - 1 ? 'last' : 'pt'}"/>`; });
    const lp = list[list.length - 1];
    svg += `<text x="${x(list.length - 1)}" y="${y(lp.total) - 10}" text-anchor="middle" class="lbl">${lp.total}</text>`;
    svg += `<text x="${x(0)}" y="${H - 6}" text-anchor="start">${cn(list[0].day).replace(/ /g, '')}</text>`;
    if (list.length > 1) svg += `<text x="${x(list.length - 1)}" y="${H - 6}" text-anchor="end">${cn(lp.day).replace(/ /g, '')}</text>`;
    svg += '</svg>';
    const prev = list[list.length - 2];
    const rows = WEIGHTS.map(([k, n]) => {
      const a = prev ? prev.items[k] : null, b = lp.items[k];
      const d = a == null ? null : b - a;
      return h('div', { class: 'iv-tr' }, h('span', null, n), h('span', { class: 'iv-tbar' }, h('i', { style: `width:${b * 10}%` })), h('b', null, b),
        h('span', { class: 'iv-delta ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') }, d == null ? '' : d > 0 ? `↑${d}` : d < 0 ? `↓${-d}` : '持平'));
    });
    return h('div', { class: 'card iv-trend' }, h('h2', null, `成绩趋势 · 共 ${hist.length} 次`), h('div', { html: svg }),
      h('div', { class: 'sub', style: 'margin:2px 0 8px' }, '虚线是 60 分。下面是最近一次各项得分' + (prev ? '，箭头对比上一次' : '')), rows);
  }

  /* ================================================================ 口译听说模式 */
  function weekListenCount() {
    const t = today(), back = (pd(t).getDay() + 6) % 7;
    let n = 0; for (let k = 0; k <= back; k++) if (isDone(addDays(t, -k), 'interp-listen')) n++;
    return n;
  }
  function renderListen(page, q) {
    const s = sightById(q.s) || sightById(store.get('lastSight', 'gugong')) || DATA.sights[0];
    const dir = q.d === 'en2zh' ? 'en2zh' : 'zh2en';
    const plan = q.plan === '1';
    let list;
    if (plan) {
      const t = today(), m = t.startsWith('2027') ? +t.slice(5, 7) : 12;
      let sights = DATA.sights.filter(x => x.month <= m); if (!sights.length) sights = DATA.sights;
      list = shuffle(sights.flatMap(x => ['zh2en', 'en2zh'].flatMap(d => x.interp[d].map(it => ({ it, dir: d, sight: x }))))).slice(0, 5);
    } else list = s.interp[dir].map(it => ({ it, dir, sight: s }));
    add(page, backLink(`#/practice/interp?s=${s.id}&d=${dir}`, '口译'),
      h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '口译听说'), h('div', { class: 'sub' }, plan ? `随机 5 句 · 本周已练 ${weekListenCount()} / 2 次` : `${s.name} · ${dir === 'zh2en' ? '中译英' : '英译中'} · ${list.length} 句`))));
    add(page, h('div', { class: 'seg', style: 'margin:0 0 6px' },
      h('button', { class: plan ? '' : 'on', onclick: () => { location.hash = `#/practice/interp?listen=1&s=${s.id}&d=${dir}`; } }, `${s.name}${dir === 'zh2en' ? '中译英' : '英译中'}`),
      h('button', { class: plan ? 'on' : '', onclick: () => { location.hash = `#/practice/interp?listen=1&plan=1&s=${s.id}&d=${dir}&r=${Date.now() % 1e5}`; } }, '随机抽 5 句')));
    add(page, h('p', { class: 'sub', style: 'margin:10px 4px' }, '和考场一致：中译英看文字，英译中听声音。说完看漏了哪些要点，再看参考译文。' + (plan ? '计划是 3–8 月每周 2 次。' : '')));
    const holder = h('div'); add(page, holder);
    const res = [];
    let i = 0;
    const show = () => {
      stopAllAudio();
      holder.innerHTML = '';
      if (i >= list.length) {
        setCheck(today(), 'interp-listen', true);
        const tot = res.filter(Boolean);
        add(holder, h('div', { class: 'card' }, h('h2', null, '这一组练完了'),
          h('p', { class: 'sub' }, `本周已练 ${weekListenCount()} / 2 次`),
          list.map((x, k) => h('div', { class: 'iv-sum' }, h('span', { class: 'grow' }, `${k + 1}. ${x.dir === 'zh2en' ? '中译英' : '英译中'} · ${x.it.zh.slice(0, 18)}…`), h('b', null, res[k] ? `${res[k][0]}/${res[k][1]}` : '没录'))),
          tot.length ? h('p', { class: 'sub' }, `要点合计说到 ${tot.reduce((a, b) => a + b[0], 0)} / ${tot.reduce((a, b) => a + b[1], 0)}`) : null,
          h('div', { class: 'row', style: 'margin-top:12px' },
            h('button', { class: 'btn primary', onclick: () => { i = 0; res.length = 0; if (plan) location.hash = `#/practice/interp?listen=1&plan=1&s=${s.id}&d=${dir}&r=${Date.now() % 1e5}`; else show(); } }, plan ? '再抽 5 句' : '再练一遍'),
            h('a', { class: 'btn', href: `#/practice/interp?s=${s.id}&d=${dir}` }, '回到口译'))));
        return;
      }
      const x = list[i], zh = x.dir === 'en2zh';
      const src = zh ? x.it.en : x.it.zh, ref = zh ? x.it.zh : x.it.en;
      let plays = 0;
      const play = h('button', { type: 'button', class: 'btn primary sm' }, icon('speak'), h('span', { class: 'l' }, zh ? '播放英文' : '播放中文'));
      play.addEventListener('click', async () => { play.disabled = true; await say(src, zh ? 'en-US' : 'zh-CN'); plays++; play.disabled = false; setBtnLabel(play, `再听一次 · 已听 ${plays} 次`); });
      const reveal = h('div', { hidden: true },
        h('div', { class: 'sub iv-lab' }, '原文'), h('p', { class: zh ? 'en-text' : 'zh', lang: zh ? 'en' : 'zh' }, tx(src)),
        h('div', { class: 'sub iv-lab' }, '参考译文'), h('p', { class: zh ? 'zh' : 'en-text', lang: zh ? 'zh' : 'en' }, tx(ref)),
        zh ? null : h('div', { class: 'acts' }, speakBtn('朗读参考英文', () => ref)));
      const rp = recPanel({ label: '开始口译', lang: zh ? 'zh-CN' : 'en-US', onResult: (r, el) => {
        if (r.recognized && r.transcript) {
          const pts = zh ? zhPoints(ref) : enPoints(ref), hits = hitPoints(pts, r.transcript, zh);
          res[i] = [hits.filter(Boolean).length, pts.length];
          el.append(h('div', { class: 'info' }, h('div', null, '你说的：', r.transcript), pointsView(pts, hits)));
        } else if (r.recognized) el.append(h('div', { class: 'info' }, '没有识别到内容，可以离手机近一点再试。'));
        reveal.hidden = false;
      } });
      add(holder, h('div', { class: 'qa-card' },
        h('div', { class: 'row' }, h('span', { class: 'tag red' }, `${i + 1} / ${list.length}`), h('span', { class: 'tag' }, `${zh ? '英译中' : '中译英'} · ${x.sight.name}`)),
        zh ? h('div', { class: 'hidden-q' }, '英译中只放英文声音，听完译成中文') : h('p', { class: 'iv-ticket iv-zhq' }, tx(src)),
        h('div', { class: 'acts' }, play, rp.button, h('button', { class: 'btn ghost sm', onclick: () => { reveal.hidden = !reveal.hidden; } }, '看原文')),
        rp.el, reveal,
        h('div', { class: 'row', style: 'justify-content:space-between;margin-top:12px' },
          h('button', { class: 'btn ghost sm', disabled: i === 0, onclick: () => { i--; show(); } }, '‹ 上一句'),
          h('button', { class: 'btn sm', onclick: () => { i++; show(); } }, i === list.length - 1 ? '完成 ›' : '下一句 ›'))));
    };
    show();
  }

  /* ================================================================ 我的录音 */
  const SIZE_WARN = 300 * 1024 * 1024;
  const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  const when = iso => { const d = new Date(iso); return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const pad2 = n => String(n).padStart(2, '0');
  function metricTags(m, dur) {
    m = m || {};
    return [h('span', { class: 'tag' }, fmtDur(dur || 0)),
      m.wpm != null ? h('span', { class: 'tag' }, `语速 ${m.wpm}`) : null,
      m.pauses != null ? h('span', { class: 'tag' }, `停顿 ${m.pauses} 次`) : null,
      m.match != null ? h('span', { class: 'tag red' }, `${m.how === 'en' ? '匹配' : '要点'} ${pct(m.match)}`) : null];
  }
  function groupSort(a, b) {
    const si = id => { const k = DATA.sights.findIndex(s => s.id === id); return k < 0 ? 99 : k; };
    const ga = a.items[0], gb = b.items[0];
    const ka = a.key.startsWith('tour:') ? 0 : 1, kb = b.key.startsWith('tour:') ? 0 : 1;
    if (ka !== kb) return ka - kb;
    if (ka === 0) { if (si(ga.sight) !== si(gb.sight)) return si(ga.sight) - si(gb.sight); return (ga.para || 0) - (gb.para || 0); }
    return gb.at.localeCompare(ga.at);
  }
  async function playBlob(id, audio) {
    if (audio.src) return;
    const a = await recAudio(id), m = (await recList()).find(x => x.id === id);
    if (!a) { toast('这条录音的音频找不到了'); return; }
    audio.src = URL.createObjectURL(new Blob([a.buf], { type: (m && m.type) || 'audio/mp4' }));
  }
  function audioFor(meta) {
    const au = h('audio', { controls: true, preload: 'none' });
    const btn = h('button', { type: 'button', class: 'btn soft sm' }, icon('speak'), h('span', { class: 'l' }, '加载回放'));
    btn.addEventListener('click', async () => { await playBlob(meta.id, au); btn.remove(); au.hidden = false; au.play().catch(() => { }); });
    au.hidden = true;
    return h('div', { class: 'iv-au' }, btn, au);
  }
  async function renderRecs(page, q) {
    const cmp = q.a && q.b;
    if (!cmp) add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '我的录音'), h('div', { class: 'sub' }, '录音只存在这台设备，不上传；iPhone 空间紧张时系统可能清掉'))));
    const holder = h('div', null, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, '正在读取…'))));
    add(page, holder);
    let list;
    try { list = await recList(); } catch (e) { holder.innerHTML = ''; add(holder, h('div', { class: 'info' }, '读不到本机存储：' + e.message)); return; }
    holder.innerHTML = '';
    if (cmp) return compareView(holder, list, q.a, q.b);
    const used = list.reduce((s, m) => s + (m.size || 0), 0);
    const store1 = h('div', { class: 'card iv-store' },
      h('div', { class: 'iv-store-h' }, h('b', null, `已用 ${mb(used)}`), h('span', { class: 'sub' }, `${list.length} 条 · 建议 300 MB 以内`)),
      h('div', { class: 'iv-meter' }, h('i', { class: used > SIZE_WARN ? 'over' : '', style: `width:${Math.min(100, used / SIZE_WARN * 100)}%` })));
    if (used > SIZE_WARN) {
      const old = list.filter(m => diffDays(m.day, today()) > 30);
      add(store1, h('div', { class: 'iv-warn' }, '录音超过 300 MB，建议删掉旧的。'),
        old.length ? h('button', { class: 'btn sm', onclick: async () => { await recDel(old.map(m => m.id)); toast(`删了 ${old.length} 条`); route(true); renderAgainRecs(); } }, `删除 30 天前的 ${old.length} 条`) : null);
    }
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => { if (e && e.quota) add(store1, h('div', { class: 'sub', style: 'margin-top:6px' }, `浏览器给这个网站的空间约 ${mb(e.quota)}`)); }).catch(() => { });
    add(holder, store1);
    if (!list.length) { add(holder, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, '还没有存档的录音。'), h('p', null, '导游词逐段、整篇录完点「保存到存档」，模拟面试的录音会自动存进来。')))); return; }
    const sightF = store.get('recSight', 'all');
    add(holder, h('div', { class: 'chips scroll', style: 'margin:4px 0 10px' },
      [['all', '全部'], ...DATA.sights.map(s => [s.id, s.name]), ['other', '问答和口译']].map(([id, n]) => h('button', { class: 'chip' + (sightF === id ? ' on' : ''), onclick: () => { store.set('recSight', id); renderAgainRecs(); } }, n))));
    const groups = {};
    list.forEach(m => { (groups[m.group] = groups[m.group] || { key: m.group, title: m.title, items: [] }).items.push(m); });
    const gl = Object.values(groups).filter(g => sightF === 'all' || (sightF === 'other' ? !g.key.startsWith('tour:') : g.key.startsWith(`tour:${sightF}:`))).sort(groupSort);
    if (!gl.length) add(holder, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, '这一类还没有录音。'))));
    gl.forEach(g => {
      const sel = [];
      const cmp = h('a', { class: 'btn primary sm', hidden: true }, '对比这两次 ›');
      const upd = () => { cmp.hidden = sel.length !== 2; if (sel.length === 2) cmp.href = `#/practice/recs?a=${sel[0]}&b=${sel[1]}`; };
      const card = h('div', { class: 'card iv-group' }, h('div', { class: 'iv-group-h' }, h('b', null, g.title), h('span', { class: 'sub' }, `${g.items.length} 次`), h('span', { class: 'grow' }), cmp));
      if (g.items.length > 1) add(card, h('div', { class: 'sub', style: 'margin:-2px 0 6px' }, '勾两次录音可以并排对比'));
      g.items.forEach(m => {
        const ck = h('button', { type: 'button', class: 'iv-ck', 'aria-pressed': 'false', 'aria-label': '选这条对比', hidden: g.items.length < 2,
          html: '<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="12"/><path d="M9.5 15.5l4 4 7-8"/></svg>' });
        ck.addEventListener('click', () => {
          const k = sel.indexOf(m.id);
          if (k >= 0) sel.splice(k, 1); else { sel.push(m.id); if (sel.length > 2) { const drop = sel.shift(); const o = card.querySelector(`[data-id="${drop}"] .iv-ck`); if (o) { o.classList.remove('on'); o.setAttribute('aria-pressed', 'false'); } } }
          ck.classList.toggle('on', sel.includes(m.id)); ck.setAttribute('aria-pressed', String(sel.includes(m.id))); upd();
        });
        const acts = h('div', { class: 'iv-ra' });
        const fill = () => {
          acts.innerHTML = '';
          acts.append(audioFor(m), h('button', { class: 'btn ghost sm', onclick: () => {
            acts.innerHTML = '';
            acts.append(h('div', { class: 'confirm', style: 'width:100%' }, h('span', { class: 'grow' }, '删除这条录音？'),
              h('button', { class: 'btn danger sm', onclick: async () => { await recDel(m.id); toast('已删除'); renderAgainRecs(); } }, '删除'), h('button', { class: 'btn sm', onclick: fill }, '取消')));
          } }, '删除'));
        };
        fill();
        add(card, h('div', { class: 'iv-rec', 'data-id': m.id }, ck, h('div', { class: 'grow' },
          h('div', { class: 'iv-rec-h' }, h('b', null, when(m.at)), m.kind === 'mock' ? h('span', { class: 'iv-chip' }, '模拟面试') : null),
          h('div', { class: 'score' }, metricTags(m.metrics, m.dur)), acts)));
      });
      add(holder, card);
    });
  }
  function renderAgainRecs() { const v = $('#view .page'); if (v) { v.innerHTML = ''; renderRecs(v, {}); } }
  function compareView(box, list, ida, idb) {
    let A = list.find(m => m.id === ida), B = list.find(m => m.id === idb);
    if (!A || !B) { add(box, h('div', { class: 'info' }, '找不到这两条录音，可能已经删掉了。'), h('a', { class: 'btn', href: '#/practice/recs' }, '回到我的录音')); return; }
    if (A.at > B.at) [A, B] = [B, A];
    const ma = A.metrics || {}, mbb = B.metrics || {};
    const auA = h('audio', { controls: true, preload: 'none' }), auB = h('audio', { controls: true, preload: 'none' });
    Promise.all([playBlob(A.id, auA), playBlob(B.id, auB)]).catch(() => { });
    const col = (m, met, au, label) => h('div', { class: 'iv-col' }, h('div', { class: 'sub' }, label), h('b', null, when(m.at)), au,
      h('dl', null,
        h('dt', null, '时长'), h('dd', null, fmtDur(m.dur)),
        h('dt', null, '语速'), h('dd', null, met.wpm != null ? `${met.wpm} 词/分` : '–'),
        h('dt', null, '停顿'), h('dd', null, met.pauses != null ? `${met.pauses} 次` : '–'),
        h('dt', null, '最长停顿'), h('dd', null, met.longest != null ? `${met.longest} 秒` : '–'),
        h('dt', null, met.how === 'en' ? '匹配率' : '要点'), h('dd', null, pct(met.match))));
    const delta = (name, a, b, unit, better, fmt) => {
      if (a == null || b == null) return h('div', { class: 'iv-dl' }, h('span', null, name), h('span', { class: 'sub' }, '缺少数据'));
      const d = b - a, good = d === 0 ? null : better === 'up' ? d > 0 : better === 'down' ? d < 0 : null;
      const f = fmt || (v => v);
      return h('div', { class: 'iv-dl' }, h('span', null, name), h('span', null, `${f(a)} → ${f(b)}${unit}`),
        h('b', { class: 'iv-delta ' + (good === true ? 'up' : good === false ? 'down' : '') }, d === 0 ? '持平' : (d > 0 ? '↑ ' : '↓ ') + f(Math.abs(d)) + unit));
    };
    const seq = h('button', { class: 'btn primary block' }, icon('speak'), h('span', { class: 'l' }, '依次播放：先旧后新'));
    seq.addEventListener('click', async () => {
      await Promise.all([playBlob(A.id, auA), playBlob(B.id, auB)]);
      auB.pause(); auA.currentTime = 0;
      auA.onended = () => { auA.onended = null; auB.currentTime = 0; auB.play().catch(() => toast('请点右边的播放键继续')); };
      auA.play().catch(() => toast('请点左边的播放键'));
    });
    add(box, backLink('#/practice/recs', '我的录音'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '录音对比'), h('div', { class: 'sub' }, '录音只存在这台设备'))),
      h('div', { class: 'card' }, h('h2', null, A.title), seq,
        h('div', { class: 'iv-cols' }, col(A, ma, auA, '较早'), col(B, mbb, auB, '较新'))),
      h('div', { class: 'card iv-deltas' }, h('h2', null, '变化'),
        delta('语速', ma.wpm, mbb.wpm, ' 词/分', null),
        delta('停顿次数', ma.pauses, mbb.pauses, ' 次', 'down'),
        delta('最长停顿', ma.longest, mbb.longest, ' 秒', 'down', v => r1(v)),
        delta(ma.how === 'en' ? '匹配率' : '要点覆盖', ma.match, mbb.match, '', 'up', v => Math.round(v * 100) + '%'),
        delta('时长', A.dur, B.dur, '', null, v => fmtDur(v)),
        h('p', { class: 'sub', style: 'margin:8px 0 0' }, '语速 110–140 词/分钟比较适合讲解。停顿只数超过 2 秒的。')),
      h('details', { class: 'card' }, h('summary', { style: 'font-weight:600;cursor:pointer;min-height:44px;display:flex;align-items:center' }, '看两次的识别文字'),
        h('div', { class: 'sub iv-lab' }, '较早'), h('p', { class: 'en-text' }, A.transcript || '（没有识别结果）'),
        h('div', { class: 'sub iv-lab' }, '较新'), h('p', { class: 'en-text' }, B.transcript || '（没有识别结果）')));
  }

  /* ================================================================ 检查点记分 */
  const CP_DAYS_OPEN = 31;   // 检查点过后多少天内今天页还提醒填写
  const FIX_DAYS = 14;       // 未达标后补课提示天数
  let mmIndex = null;
  function mmNodes() {
    if (mmIndex) return mmIndex;
    const byId = {}, parent = {};
    (function walk(n, p) { byId[n.id] = n; parent[n.id] = p; (n.c || []).forEach(c => walk(c, n)); })(DATA.mindmap, null);
    return (mmIndex = { byId, parent });
  }
  /** 这个月学的笔试章节：笔试分支下日期跟本月重叠、上一级没有日期的节点 */
  function chapNodes(m) {
    const { byId, parent } = mmNodes();
    const a = `2027-${pad2(m)}-01`, b = `2027-${pad2(m)}-31`;
    const out = [];
    Object.values(byId).forEach(n => {
      if (!n.id.startsWith('w-') || !n.a || n.on || n.a > b || n.b < a) return;
      const p = parent[n.id]; if (p && p.a) return;
      if (/exam/.test(n.id)) return;
      out.push(n);
    });
    return out;
  }
  function chapLabel(m) {
    const { parent } = mmNodes();
    const names = [...new Set(chapNodes(m).map(n => { let x = n; while (parent[x.id] && parent[x.id].id !== 'w') x = parent[x.id]; return x.t; }))];
    if (m >= 8) return '当月模拟卷或真题正确率';
    return names.length ? `当月章节题正确率：${names.join('、')}` : '当月章节题正确率';
  }
  function cpDef(cp) {
    const m = +cp.date.slice(5, 7);
    if (/真题/.test(cp.name)) return {
      cp, fields: [
        { k: 'p1', label: '卷一分数', unit: '分', max: 100, target: '75 分以上', ok: v => v >= 75, nodes: ['w-法规', 'w-业务', 'w-综合-9-4'], fix: '卷一：政策与法律法规、导游业务' },
        { k: 'p2', label: '卷二分数', unit: '分', max: 100, target: '75 分以上', ok: v => v >= 75, nodes: ['w-全导', 'w-地导', 'w-综合-9-4'], fix: '卷二：全国导游基础知识、地方导游基础知识' }],
      fail: ['10 月集中补最弱的一科']
    };
    const sight = DATA.sights.find(s => s.month === m);
    const tn = sight ? ['i-tour-' + sight.id] : ['i-tour'];
    const tname = sight ? sight.name : '本月轮讲的';
    const f = [
      { k: 'tour', label: `${tname}导游词脱稿讲完用时`, unit: '分钟', max: 30, step: 0.1, target: '7–8 分钟', ok: v => v >= 7 && v <= 8.5, nodes: tn, fix: `${tname}导游词脱稿，讲到 7–8 分钟`, sight: sight && sight.id },
      { k: 'pause', label: '讲解中间最长卡顿', unit: '秒', max: 120, step: 0.5, target: '不超过 5 秒', ok: v => v <= 5, nodes: tn, fix: `${tname}导游词卡顿的段落，卡顿压到 5 秒内`, sight: sight && sight.id },
      { k: 'chap', label: chapLabel(m), unit: '%', max: 100, target: '80% 以上', ok: v => v >= 80, nodes: m >= 8 ? ['w-综合'] : chapNodes(m).map(n => n.id), fix: `${m} 月${m >= 8 ? '模拟卷和真题错题' : '章节题'}，正确率到 80%` },
      { k: 'news', label: '当月时政练习正确率', unit: '%', max: 100, target: '80% 以上', ok: v => v >= 80, nodes: ['w-法规-2'], fix: `${m} 月时政练习，正确率到 80%` }];
    const fail = ['下月前两周先补完再往下学'];
    if (m === 6) {
      f.push({ k: 'six', label: '能脱稿讲完的导游词篇数', unit: '篇', max: 6, target: '6 篇都能', ok: v => v >= 6, nodes: ['i-tour'], fix: '还不能脱稿的导游词' },
        { k: 'qa10', label: '随机 10 道英文问答，听懂并答出', unit: '道', max: 10, target: '8 道以上', ok: v => v >= 8, nodes: ['i-know'], fix: '英文问答卡，随机 10 道答出 8 道' });
      fail.push('6 月底两项都做到继续报英语类；有一项明显做不到，按计划要考虑 8 月改报中文类、2028 年再考英语加试，这一条你来定');
    }
    if (m === 10) {
      f.push({ k: 'mock', label: '本月按 37 分钟流程完整模拟次数', unit: '次', max: 99, target: '10 次以上', ok: v => v >= 10, nodes: ['i'], fix: '37 分钟完整模拟，11 月笔试后每天一次', auto: 'mock' });
      fail.push('11 月笔试后每天再模拟一次');
    }
    return { cp, fields: f, fail };
  }
  const cpList = () => DATA.checkpoints.filter(c => !/（预计）/.test(c.name));
  /** 读检查结果：打卡表里 ck:日期:项=值 */
  function cpResult(cp) {
    const items = S.checkins[cp.date] || {}, pre = `ck:${cp.date}:`, vals = {};
    let at = null;
    for (const [id, done] of Object.entries(items)) {
      if (!done || !id.startsWith(pre)) continue;
      const [k, v] = id.slice(pre.length).split('=');
      if (k === 'at') at = v; else if (v !== '' && !isNaN(+v)) vals[k] = +v;
    }
    if (!at && !Object.keys(vals).length) return null;
    const def = cpDef(cp);
    const judged = def.fields.filter(f => vals[f.k] != null).map(f => ({ f, v: vals[f.k], ok: f.ok(vals[f.k]) }));
    return { at: at || cp.date, vals, judged, pass: judged.length > 0 && judged.every(j => j.ok), fails: judged.filter(j => !j.ok), def };
  }
  function cpSave(cp, vals) {
    const day = cp.date, old = S.checkins[day] || {};
    for (const [id, done] of Object.entries(old)) if (done && id.startsWith(`ck:${day}:`)) setCheck(day, id, false);
    for (const [k, v] of Object.entries(vals)) setCheck(day, `ck:${day}:${k}=${v}`, true);
    setCheck(day, `ck:${day}:at=${today()}`, true);
  }
  function mockCountIn(month) { // 已同步的模拟记录：打卡表里 mock:编号=总分
    let n = 0;
    for (const [day, items] of Object.entries(S.checkins)) if (day.startsWith(month)) for (const [id, d] of Object.entries(items)) if (d && id.startsWith('mock:')) n++;
    return n;
  }
  async function latestTourRec(sightId, before) {
    try { return (await recList()).find(m => m.group === `tour:${sightId}:full` && m.day <= before) || null; } catch (e) { return null; }
  }
  function openCpForm(cp) {
    const def = cpDef(cp), prev = cpResult(cp);
    const vals = prev ? { ...prev.vals } : {};
    const body = h('form', { class: 'iv-cpf', onsubmit: e => { e.preventDefault(); submit(); } });
    add(body, h('h2', null, '填写检查结果'), h('div', { class: 'sub' }, `${cn(cp.date)} · ${cp.name}`));
    const rows = def.fields.map(f => {
      const inp = h('input', { type: 'number', inputmode: 'decimal', min: 0, max: f.max, step: f.step || 1, value: vals[f.k] != null ? vals[f.k] : '', placeholder: '留空', 'aria-label': f.label });
      const chip = h('span', { class: 'iv-chip' });
      const upd = () => {
        const v = inp.value === '' ? null : +inp.value;
        chip.className = 'iv-chip ' + (v == null ? '' : f.ok(v) ? 'ok' : 'bad');
        chip.textContent = v == null ? '不算' : f.ok(v) ? '达标' : '未达标';
      };
      inp.addEventListener('input', upd); upd();
      const extra = h('div', { class: 'iv-cpx' });
      if (f.auto === 'mock') {
        const n = mockCountIn(cp.date.slice(0, 7));
        add(extra, h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { inp.value = n; upd(); } }, `按本月保存的模拟成绩带入：${n} 次`));
      }
      if ((f.k === 'tour' || f.k === 'pause') && f.sight) latestTourRec(f.sight, cp.date).then(m => {
        if (!m) return;
        const v = f.k === 'tour' ? r1(m.dur / 60) : (m.metrics && m.metrics.longest != null ? m.metrics.longest : null);
        if (v == null) return;
        add(extra, h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { inp.value = v; upd(); } }, `用 ${when(m.at)} 的整篇录音带入：${f.k === 'tour' ? fmtDur(m.dur) : v + ' 秒'}`));
      });
      return { f, inp, el: h('label', { class: 'iv-cprow' }, h('div', { class: 'iv-cpl' }, h('b', null, f.label), h('span', { class: 'sub' }, `标准：${f.target}`)),
        h('div', { class: 'iv-cpi' }, inp, h('span', { class: 'iv-unit' }, f.unit), chip), extra) };
    });
    add(body, rows.map(r => r.el), h('p', { class: 'sub' }, '留空表示这项本次不适用，不算达标也不算未达标。结果存在本机，开了同步会一起同步。'));
    const err = h('div', { class: 'err' });
    add(body, err, h('div', { class: 'row', style: 'margin-top:14px;justify-content:flex-end' }, h('button', { type: 'button', class: 'btn', onclick: closeSheet }, '取消'), h('button', { type: 'submit', class: 'btn primary' }, '保存并判定')));
    function submit() {
      const out = {};
      for (const r of rows) {
        if (r.inp.value === '') continue;
        const v = +r.inp.value;
        if (isNaN(v) || v < 0 || v > r.f.max) { err.textContent = `「${r.f.label}」请填 0 到 ${r.f.max}`; r.inp.focus(); return; }
        out[r.f.k] = r1(v);
      }
      if (!Object.keys(out).length) { err.textContent = '至少填一项'; return; }
      document.activeElement && document.activeElement.blur();
      cpSave(cp, out);
      mmCache = null;
      showVerdict(cp);
    }
    openSheet(body);
  }
  function showVerdict(cp) {
    const res = cpResult(cp);
    const body = h('div', { class: 'iv-cpf' }, h('h2', null, res.pass ? '达标' : `未达标 ${res.fails.length} 项`), h('div', { class: 'sub' }, cp.name),
      h('div', { class: 'iv-verdict ' + (res.pass ? 'ok' : 'bad') },
        res.judged.map(j => h('div', { class: 'iv-vrow' }, h('span', { class: 'grow' }, j.f.label), h('b', null, `${j.v} ${j.f.unit}`), h('span', { class: 'iv-chip ' + (j.ok ? 'ok' : 'bad') }, j.ok ? '达标' : '未达标')))),
      res.pass ? h('p', null, '这一阶段过关，按计划往下学。') :
        h('div', null, h('p', null, h('b', null, '没达标怎么办：')), h('ul', { class: 'iv-ul' }, res.def.fail.map(t => h('li', null, t))),
          h('p', { class: 'sub' }, `接下来 ${FIX_DAYS} 天，今天页顶部会提示「先补」，知识地图对应节点标「未达标」。`)),
      h('button', { class: 'btn primary block', style: 'margin-top:14px', onclick: () => { closeSheet(); route(true); } }, '好的'));
    openSheet(body);
  }
  /** 正在补课期内的未达标项 */
  function activeFixes(day) {
    const out = [];
    cpList().forEach(cp => {
      if (cp.date > day) return;
      const r = cpResult(cp);
      if (!r || r.pass) return;
      if (day < r.at || diffDays(r.at, day) >= FIX_DAYS) return;
      r.fails.forEach(j => out.push({ cp, j, until: addDays(r.at, FIX_DAYS - 1) }));
    });
    return out;
  }
  window.ivToday = function (page, day, readOnly) {
    if (readOnly || !DATA.checkpoints) return;
    const fixes = activeFixes(day);
    if (fixes.length) add(page, h('div', { class: 'iv-fix' },
      h('div', { class: 'iv-fix-h' }, h('span', { class: 'iv-chip bad' }, '未达标'), h('b', null, '补课'), h('span', { class: 'sub grow' }, `到 ${cn(fixes[0].until)}`)),
      fixes.map(({ cp, j }) => h('button', { type: 'button', class: 'iv-fix-row', onclick: () => openCpForm(cp) },
        h('b', null, '先补：' + j.f.fix), h('span', { class: 'sub' }, `${cp.name.split('：')[0]}填的是 ${j.v} ${j.f.unit}，标准 ${j.f.target}`)))));
    cpList().forEach(cp => {
      if (cp.date > day || diffDays(cp.date, day) > CP_DAYS_OPEN) return;
      const r = cpResult(cp);
      if (!r) add(page, h('button', { type: 'button', class: 'hint-row iv-cprow-hint', onclick: () => openCpForm(cp) },
        h('span', { class: 'grow' }, h('b', null, '填写检查结果'), h('div', { class: 'sub' }, `${cn(cp.date)} ${cp.name}`)), h('span', { class: 'go' }, '去填 ›')));
      else if (diffDays(r.at, day) <= 3) add(page, h('button', { type: 'button', class: 'hint-row iv-cprow-hint', onclick: () => openCpForm(cp) },
        h('span', { class: 'grow' }, h('b', null, cp.name.split('：')[0], ' ', h('span', { class: 'iv-chip ' + (r.pass ? 'ok' : 'bad') }, r.pass ? '达标' : `未达标 ${r.fails.length} 项`)), h('div', { class: 'sub' }, `${cn(r.at)} 填写`)),
        h('span', { class: 'go' }, '修改 ›')));
    });
  };
  /* 知识地图：最近一次检查里这项没达标的节点，标「未达标」（节点本身和它往上到第 2 层） */
  let mmCache = null;
  function failNodes() {
    if (mmCache && Date.now() - mmCache.t < 1500) return mmCache.set;
    const state = {};
    const d = today();
    cpList().filter(cp => cp.date <= d).forEach(cp => {
      const r = cpResult(cp); if (!r) return;
      r.judged.forEach(j => j.f.nodes.forEach(id => { state[id] = j.ok ? 'ok' : 'bad'; }));
    });
    const set = new Set(), { parent } = mmNodes();
    Object.entries(state).forEach(([id, s]) => {
      if (s !== 'bad') return;
      for (let x = mmNodes().byId[id]; x && x.id !== 'root' && x.id !== 'w' && x.id !== 'i'; x = parent[x.id]) set.add(x.id);
      if (id === 'i') set.add('i');
    });
    mmCache = { t: Date.now(), set };
    return set;
  }
  window.mmFlag = function (n) {
    if (!DATA || !DATA.checkpoints || !failNodes().has(n.id)) return null;
    return h('span', { class: 'mm-flag' }, '未达标');
  };

  /* ================================================================ 入口和路由 */
  window.ivPracticeEntries = function () {
    const hist = store.get('mockHist', []), last = hist[hist.length - 1];
    return h('div', { class: 'iv-entries' },
      h('a', { class: 'hint-row iv-entry iv-e1', href: '#/practice/mock' }, h('span', { class: 'ic', html: I.today }),
        h('span', { class: 'grow' }, h('b', null, '模拟面试'), h('div', { class: 'sub' }, last ? `37 分钟 10 道题 · 上次 ${last.total} 分` : '37 分钟 10 道题，按考场顺序')), h('span', { class: 'go' }, '开始 ›')),
      h('a', { class: 'hint-row iv-entry iv-e2', href: '#/practice/recs' }, h('span', { class: 'ic', html: I.mic }),
        h('span', { class: 'grow' }, h('b', null, '我的录音'), h('div', { class: 'sub' }, '存档的录音，两次并排对比')), h('span', { class: 'go' }, '打开 ›')));
  };
  window.ivInterpEntry = function (s, dir) {
    return h('div', { class: 'iv-entries', style: 'margin-top:12px' },
      h('a', { class: 'hint-row iv-entry iv-e3', href: `#/practice/interp?listen=1&s=${s.id}&d=${dir}` }, h('span', { class: 'ic', html: I.speak }),
        h('span', { class: 'grow' }, h('b', null, '听说模式'), h('div', { class: 'sub' }, `中译英看文字、英译中听声音，说完对照漏掉的要点 · 本周 ${weekListenCount()} / 2 次`)), h('span', { class: 'go' }, '开始 ›')));
  };
  window.ivRoute = function (page, mode, q) {
    if (mode === 'mock') { renderMock(page); return true; }
    if (mode === 'recs') { renderRecs(page, q); return true; }
    if (mode === 'interp' && q.listen === '1') { renderListen(page, q); return true; }
    return false;
  };
  // 调试和截图用
  window.IV = { enPoints, zhPoints, hitPoints, cnNum, get mock() { return M; }, set mock(v) { M = v; }, newMock, archive, recList, cpResult, cpDef };
})();
