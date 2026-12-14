/* 北京英文导游备考：每日任务、练习、错题、计划。纯静态，数据来自 data.json / pages.json，同步走 Supabase RPC。 */
'use strict';
const VER = 'b19f0bf566';
const SB_URL = 'https://qyhvniifdojjmnasxfsc.supabase.co';
const SB_KEY = 'sb_publishable_0WUaDrPtL8upu9JTxLmEDg_J52NNtSD';
const SUBJECTS = ['政策与法律法规', '导游业务', '全国导游基础知识', '地方导游基础知识', '面试'];
const INTERVALS = [1, 3, 7];
const RATES = [['慢', 0.7], ['稍慢', 0.85], ['正常', 1]];

/* ================================================================ 小工具 */
const $ = s => document.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, ...kids) {
  for (const k of kids.flat(9)) {
    if (k == null || k === false) continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
/** 文本里的「待核对」高亮 */
function tx(s) {
  const f = document.createDocumentFragment();
  String(s || '').split(/(待核对)/).forEach(p => f.appendChild(p === '待核对' ? h('mark', { class: 'tbd' }, p) : document.createTextNode(p)));
  return f;
}
const hasTbd = (...ss) => ss.some(s => String(s || '').includes('待核对'));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
};
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('on'), 2200);
}
const pad = n => String(n).padStart(2, '0');
const ds = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
const diffDays = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const cn = s => { const d = pd(s); return `${d.getMonth() + 1} 月 ${d.getDate()} 日`; };
const fmtDur = sec => { sec = Math.round(sec); return `${Math.floor(sec / 60)}:${pad(sec % 60)}`; };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* 今天：可用 ?date=2027-01-04 模拟（调试用） */
const DEBUG_DATE = (() => { const m = /[?&]date=(\d{4}-\d{2}-\d{2})/.exec(location.search); return m ? m[1] : null; })();
const today = () => DEBUG_DATE || ds(new Date());

/* ================================================================ 图标（内联 SVG） */
const I = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="4"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="m9 15 2 2 4-4"/></svg>',
  practice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/></svg>',
  mistakes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h9.5L19 7v13.5H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M8 10h7M8 14h5M8 18h3"/></svg>',
  plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Z"/><path d="M9 4v14M15 6v14"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  speak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5H4Z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="13" height="15" rx="3"/><path d="M8 3h10a3 3 0 0 1 3 3v11"/><path d="M7.5 12.5a2 2 0 1 1 2.5 2v1M10 18.2v.1"/></svg>',
  words: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19 9 5l5 14M5.8 14h6.4"/><path d="M15 12.5c.6-1 1.6-1.5 2.8-1.5 1.8 0 2.7 1 2.7 2.8V19M20.5 15.5c-3.5 0-5.5.6-5.5 2s1 1.7 2 1.7c2 0 3.5-1.3 3.5-3.7"/></svg>',
  interp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M18 9h2a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-4-3h-3a2 2 0 0 1-2-2"/></svg>',
  tour: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 12 5l9 4.5"/><path d="M5 9.5V19h14V9.5M9 19v-5h6v5M2.5 19h19"/></svg>',
};
const icon = (name, cls) => { const s = h('span', { class: cls || 'i', html: I[name], 'aria-hidden': 'true' }); s.style.display = 'inline-flex'; return s; };

/* 小插画：屋檐 + 太阳 + 祥云，纯 SVG */
const ART_DONE = `<svg viewBox="0 0 120 100" aria-hidden="true"><circle cx="86" cy="26" r="13" fill="var(--gold)" opacity=".85"/><path d="M14 52h92l-10-11H24z" fill="var(--primary)"/><path d="M8 54c4 0 6-2 6-2h92s2 2 6 2" fill="none" stroke="var(--primary)" stroke-width="4" stroke-linecap="round"/><rect x="26" y="56" width="68" height="30" rx="4" fill="var(--primary)" opacity=".9"/><rect x="52" y="66" width="16" height="20" rx="8" fill="var(--surface)"/><rect x="32" y="62" width="10" height="10" rx="3" fill="var(--gold-soft)"/><rect x="78" y="62" width="10" height="10" rx="3" fill="var(--gold-soft)"/><path d="M18 90h84" stroke="var(--green)" stroke-width="4" stroke-linecap="round"/><path d="M22 24c0-5 7-6 9-2 2-4 9-3 9 2 3 0 4 5 0 5H22c-4 0-4-5 0-5z" fill="var(--surface)" opacity=".95"/></svg>`;
const ART_EMPTY = `<svg viewBox="0 0 120 90" aria-hidden="true"><path d="M26 58c-9 0-12-12-3-15 0-11 15-14 20-5 5-9 21-7 22 4 10-1 14 13 4 16z" fill="var(--primary-soft)"/><path d="M60 70c-7 0-9-9-2-11 0-8 11-10 15-4 4-7 16-5 16 3 8 0 10 12 3 12z" fill="var(--gold-soft)"/><circle cx="40" cy="48" r="2.4" fill="var(--primary)"/><circle cx="54" cy="48" r="2.4" fill="var(--primary)"/><path d="M43 54c2 2 6 2 8 0" stroke="var(--primary)" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
const ART_START = `<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="22" y="20" width="76" height="58" rx="12" fill="var(--surface2)"/><rect x="22" y="20" width="76" height="16" rx="8" fill="var(--primary)"/><path d="M40 14v12M80 14v12" stroke="var(--primary)" stroke-width="5" stroke-linecap="round"/><circle cx="60" cy="56" r="11" fill="var(--gold)"/><path d="M55 56l4 4 7-8" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHEERS = ['今天的份做完了，好好休息一下。', '一步一步来，今天又往前走了一点。', '做完了，比昨天的自己更熟一些。', '坚持本身就很了不起，明天见。', '今天完成，给自己一点掌声。'];

/* ================================================================ 状态 */
let DATA = null, PAGES = null;
const S = {
  code: store.get('code', null),
  localOnly: store.get('localOnly', false),
  checkins: store.get('checkins', {}),       // {day: {itemId: true/false}}
  mistakes: store.get('mistakes', {}),       // {id: 错题}
  cards: store.get('cards', {}),             // {cardId: 'know'|'dontknow'}
  queue: store.get('queue', []),             // 待同步操作
  flags: store.get('flags', {}),             // 跳过/补做标记 {"skip:day:id":1, "makeup:day:id":1}
  rate: store.get('rate', 0.85),
  offline: false, missingFns: {}, lastSync: store.get('lastSync', null),
};
const saveState = () => { store.set('checkins', S.checkins); store.set('mistakes', S.mistakes); store.set('cards', S.cards); store.set('queue', S.queue); store.set('flags', S.flags); };

/* ================================================================ 同步 */
class RpcError extends Error { constructor(kind, msg, status) { super(msg); this.kind = kind; this.status = status; } }
async function rpc(fn, args, code) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 10000);
  let res;
  try {
    res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST', signal: ctl.signal,
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: code || S.code, ...args })
    });
  } catch (e) { throw new RpcError('network', '网络不通'); } finally { clearTimeout(tm); }
  const text = await res.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { }
  if (res.ok) return body;
  const msg = (body && (body.message || body.hint)) || text || String(res.status);
  if (/bad code/.test(msg)) throw new RpcError('badcode', msg, res.status);
  if (res.status === 404 || (body && body.code === 'PGRST202')) throw new RpcError('missing', msg, res.status);
  if (res.status >= 500 || res.status === 429 || res.status === 0) throw new RpcError('network', msg, res.status);
  throw new RpcError('invalid', msg, res.status);
}
const canSync = () => !!S.code;
function enqueue(fn, args, key) {
  if (key) S.queue = S.queue.filter(op => op.key !== key);
  S.queue.push({ fn, args, key });
  saveState();
  flush();
}
let flushing = null;
function flush() {
  if (!canSync()) return Promise.resolve();
  if (flushing) return flushing;
  flushing = (async () => {
    const keep = [], snapshot = S.queue.slice();
    let stopped = false;
    for (const op of snapshot) {
      if (stopped || S.missingFns[op.fn]) { keep.push(op); continue; }
      try { await rpc(op.fn, op.args); }
      catch (e) {
        if (e.kind === 'badcode') { logout(true); return; }
        if (e.kind === 'missing') { S.missingFns[op.fn] = true; keep.push(op); continue; }
        if (e.kind === 'network') { stopped = true; S.offline = true; keep.push(op); continue; }
        console.warn('丢弃无效同步操作', op.fn, e.message);
      }
    }
    // 处理期间新加入的操作接在后面
    S.queue = keep.concat(S.queue.filter(op => !snapshot.includes(op)));
    if (!stopped) S.offline = false;
    saveState(); updatePill();
    return !stopped && S.queue.some(op => !keep.includes(op));
  })().then(again => { flushing = null; if (again) return flush(); }, () => { flushing = null; });
  return flushing;
}
async function pull() {
  if (!canSync()) return;
  await flush();
  if (!S.code) return;
  let changed = false;
  try {
    const rows = await rpc('exam_get_checkins', { p_from: '2026-12-01', p_to: '2027-12-31' });
    const map = {};
    for (const r of rows || []) (map[r.day] = map[r.day] || {})[r.item_id] = !!r.done;
    for (const op of S.queue) if (op.fn === 'exam_set_checkin') (map[op.args.p_day] = map[op.args.p_day] || {})[op.args.p_item] = op.args.p_done;
    S.checkins = map; changed = true; S.offline = false;
  } catch (e) {
    if (e.kind === 'badcode') { logout(true); return; }
    S.offline = true;
  }
  try {
    const rows = await rpc('exam_get_mistakes', {});
    const pending = new Set(S.queue.filter(o => o.fn === 'exam_upsert_mistake').map(o => o.args.p_id));
    const deleting = new Set(S.queue.filter(o => o.fn === 'exam_delete_mistake').map(o => o.args.p_id));
    const next = {};
    for (const r of rows || []) {
      if (deleting.has(r.id)) continue;
      const loc = S.mistakes[r.id];
      next[r.id] = loc && pending.has(r.id) && loc.updated_at > r.updated_at ? loc : r;
    }
    for (const id of pending) if (S.mistakes[id] && !next[id]) next[id] = S.mistakes[id];
    S.mistakes = next; changed = true; delete S.missingFns.exam_get_mistakes;
  } catch (e) { if (e.kind === 'missing') S.missingFns.exam_get_mistakes = true; else if (e.kind === 'network') S.offline = true; }
  try {
    const rows = await rpc('exam_get_card_status', {});
    const map = {};
    for (const r of rows || []) map[r.card_id] = r.status;
    for (const op of S.queue) if (op.fn === 'exam_set_card_status') map[op.args.p_card_id] = op.args.p_status;
    S.cards = map; changed = true;
  } catch (e) { if (e.kind === 'missing') S.missingFns.exam_get_card_status = true; else if (e.kind === 'network') S.offline = true; }
  if (!S.offline) { S.lastSync = new Date().toISOString(); store.set('lastSync', S.lastSync); }
  saveState(); updatePill();
  const busy = document.querySelector('.pulse') || (document.activeElement && document.activeElement.matches('input,textarea')) || misView !== 'list' || !$('#sheetWrap').hidden;
  if (changed && !busy) route(true);
}
function updatePill() {
  const p = $('#syncPill');
  const off = canSync() && (S.offline || !navigator.onLine);
  p.hidden = !off;
  p.textContent = '离线，稍后同步';
  p.onclick = () => { pull(); toast('正在重新同步'); };
}
function logout(bad) {
  S.code = null; store.set('code', null);
  S.localOnly = false; store.set('localOnly', false);
  closeSheet();
  if (bad) toast('口令已失效，请重新输入');
  route();
}
window.addEventListener('online', () => { S.offline = false; pull(); });
window.addEventListener('offline', updatePill);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });

/* ---------- 写操作 ---------- */
function setCheck(day, id, done) {
  (S.checkins[day] = S.checkins[day] || {})[id] = done;
  saveState();
  if (canSync()) enqueue('exam_set_checkin', { p_day: day, p_item: id, p_done: done }, `ck:${day}:${id}`);
}
const isDone = (day, id) => !!(S.checkins[day] && S.checkins[day][id]);
function saveMistake(m) {
  m.updated_at = new Date().toISOString();
  S.mistakes[m.id] = m; saveState();
  if (canSync()) enqueue('exam_upsert_mistake', {
    p_id: m.id, p_source: m.source, p_subject: m.subject, p_question: m.question, p_answer: m.answer, p_note: m.note,
    p_card_id: m.card_id || '', p_created_at: m.created_at, p_next_review: m.next_review, p_interval_step: m.interval_step,
    p_correct_streak: m.correct_streak, p_mastered: m.mastered, p_updated_at: m.updated_at
  }, `m:${m.id}`);
}
function deleteMistake(id) {
  delete S.mistakes[id]; saveState();
  if (canSync()) enqueue('exam_delete_mistake', { p_id: id }, `m:${id}`);
}
function setCardStatus(cid, status) {
  S.cards[cid] = status; saveState();
  if (canSync()) enqueue('exam_set_card_status', { p_card_id: cid, p_status: status }, `c:${cid}`);
}
function newMistake(o) {
  return { id: uuid(), source: 'manual', subject: '面试', question: '', answer: '', note: '', card_id: null, created_at: new Date().toISOString(),
    next_review: addDays(today(), 1), interval_step: 0, correct_streak: 0, mastered: false, ...o };
}
function addCardMistake(card, part) {
  const ex = Object.values(S.mistakes).find(m => m.card_id === card.id && !m.mastered);
  if (ex) { Object.assign(ex, { next_review: addDays(today(), 1), interval_step: 0, correct_streak: 0 }); saveMistake(ex); return; }
  saveMistake(newMistake({
    source: 'card', subject: '面试', card_id: card.id,
    question: `${card.q}\n${card.qen}`.trim(), answer: `${card.a}\n${card.aen}`.trim(), note: `问答卡 第 ${part.num} 部分 ${part.name}`
  }));
}
function reviewMistake(m, ok) {
  if (ok) {
    m.correct_streak = Math.min(3, (m.correct_streak || 0) + 1);
    if (m.correct_streak >= 3) { m.mastered = true; m.interval_step = 3; }
    else { m.interval_step = m.correct_streak; m.next_review = addDays(today(), INTERVALS[m.interval_step]); }
  } else {
    m.correct_streak = 0; m.interval_step = 0; m.next_review = addDays(today(), 1);
  }
  saveMistake(m);
}
const activeMistakes = () => Object.values(S.mistakes).filter(m => !m.mastered);
const dueMistakes = () => activeMistakes().filter(m => m.next_review <= today());

/* ================================================================ 语音：朗读 */
const TTS = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
let speakingBtn = null;
function pickVoice(lang) {
  const vs = speechSynthesis.getVoices();
  const want = lang.toLowerCase().replace('_', '-');
  return vs.find(v => v.lang.toLowerCase().replace('_', '-') === want && /samantha|ava|allison|alex|google us/i.test(v.name))
    || vs.find(v => v.lang.toLowerCase().replace('_', '-') === want) || vs.find(v => v.lang.toLowerCase().startsWith(want.slice(0, 2))) || null;
}
if (TTS) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }
function stopSpeak() {
  if (TTS) speechSynthesis.cancel();
  if (speakingBtn) { speakingBtn.classList.remove('on'); setBtnLabel(speakingBtn, speakingBtn.dataset.label); speakingBtn = null; }
}
function setBtnLabel(btn, text) { const l = btn.querySelector('.l'); if (l) l.textContent = text; else btn.textContent = text; }
function speak(text, btn, lang = 'en-US') {
  if (!TTS) { toast('这台设备不支持朗读'); return; }
  const same = speakingBtn && speakingBtn === btn;
  stopSpeak();
  if (same) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang; u.rate = S.rate; const v = pickVoice(lang); if (v) u.voice = v;
  if (btn) {
    btn.dataset.label = btn.dataset.label || (btn.querySelector('.l') || btn).textContent;
    speakingBtn = btn; btn.classList.add('on'); setBtnLabel(btn, '停止');
    u.onend = u.onerror = () => { if (speakingBtn === btn) { btn.classList.remove('on'); setBtnLabel(btn, btn.dataset.label); speakingBtn = null; } };
  }
  speechSynthesis.speak(u);
}
function speakBtn(label, getText, cls = 'btn soft sm', lang) {
  const b = h('button', { type: 'button', class: cls }, icon('speak'), h('span', { class: 'l' }, label));
  b.dataset.label = label;
  b.addEventListener('click', () => speak(getText(), b, lang));
  return b;
}
function speedSeg() {
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '朗读速度' });
  RATES.forEach(([lab, r]) => seg.appendChild(h('button', {
    type: 'button', class: Math.abs(S.rate - r) < .01 ? 'on' : '', onclick: e => {
      S.rate = r; store.set('rate', r); seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget));
    }
  }, lab)));
  return h('div', { class: 'speed' }, h('span', { class: 'sub' }, '朗读速度'), seg);
}

/* ================================================================ 语音：录音 + 识别 */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
const HAS_MEDIA = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const HAS_MR = typeof window.MediaRecorder !== 'undefined';
let activeRec = null;

class Recorder {
  constructor({ lang = 'en-US', recognize = true, onText, onTick } = {}) {
    this.lang = lang; this.recognize = recognize && !!SR; this.onText = onText || (() => { }); this.onTick = onTick || (() => { });
    this.finals = []; this.interim = ''; this.levels = []; this.chunks = []; this.active = false; this.srError = null;
  }
  async start() {
    if (activeRec && activeRec !== this) await activeRec.stop().catch(() => { });
    stopSpeak();
    activeRec = this;
    if (!window.isSecureContext) throw new Error('录音需要用 https 地址打开这个页面');
    if (!HAS_MEDIA) throw new Error('这台设备的浏览器不支持录音');
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) {
      activeRec = null;
      if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw new Error('没有麦克风权限。iPhone 上请到「设置 > Safari 浏览器 > 麦克风」改成「允许」，再回来重试');
      if (e && e.name === 'NotFoundError') throw new Error('没有找到麦克风');
      throw new Error('打不开麦克风：' + (e && e.message || e));
    }
    this.active = true; this.t0 = performance.now();
    // 录音
    if (HAS_MR) {
      const types = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
      const type = types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
      try {
        this.mr = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined);
        this.mr.ondataavailable = e => { if (e.data && e.data.size) this.chunks.push(e.data); };
        this.mr.start(1000);
      } catch (e) { this.mr = null; }
    }
    // 音量（找停顿）
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ac = new AC();
      if (this.ac.state === 'suspended') await this.ac.resume();
      const src = this.ac.createMediaStreamSource(this.stream);
      const an = this.ac.createAnalyser(); an.fftSize = 1024; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      this.timer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        this.levels.push(Math.sqrt(sum / buf.length));
        this.onTick((performance.now() - this.t0) / 1000);
      }, 50);
    } catch (e) { this.timer = setInterval(() => this.onTick((performance.now() - this.t0) / 1000), 250); }
    if (this.recognize) this.startSR();
  }
  startSR() {
    let r;
    try { r = new SR(); } catch (e) { this.srError = 'unsupported'; return; }
    r.lang = this.lang; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    this.sessionFinal = []; this.interim = '';
    r.onresult = ev => {
      const fin = [], inter = [];
      for (let i = 0; i < ev.results.length; i++) { const res = ev.results[i]; (res.isFinal ? fin : inter).push(res[0].transcript); }
      this.sessionFinal = fin; this.interim = inter.join(' ');
      this.onText(this.text());
    };
    r.onerror = ev => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') this.srError = 'denied';
      else if (ev.error === 'audio-capture') this.srError = 'capture';
      else if (ev.error === 'language-not-supported') this.srError = 'unsupported';
    };
    r.onend = () => {
      // 把这一轮的结果存起来（iOS 停止时常常只有中间结果）
      const part = this.sessionFinal.concat(this.interim ? [this.interim] : []).join(' ').trim();
      if (part) this.finals.push(part);
      this.sessionFinal = []; this.interim = '';
      if (this.active && !this.srError) setTimeout(() => { if (this.active) this.startSR(); }, 200);
      else if (this.srResolve) this.srResolve();
    };
    this.sr = r;
    try { r.start(); } catch (e) { this.srError = 'start'; }
  }
  text() { return this.finals.concat(this.sessionFinal || [], this.interim ? [this.interim] : []).join(' ').replace(/\s+/g, ' ').trim(); }
  async stop() {
    if (!this.active) return this.result;
    this.active = false;
    const duration = (performance.now() - this.t0) / 1000;
    clearInterval(this.timer);
    const srDone = new Promise(res => { this.srResolve = res; setTimeout(res, 1800); });
    if (this.sr) { try { this.sr.stop(); } catch (e) { } } else this.srResolve();
    const mrDone = new Promise(res => {
      if (this.mr && this.mr.state !== 'inactive') { this.mr.onstop = () => res(); try { this.mr.stop(); } catch (e) { res(); } } else res();
    });
    await Promise.all([srDone, mrDone]);
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    if (this.ac) this.ac.close().catch(() => { });
    let url = null;
    if (this.chunks.length) url = URL.createObjectURL(new Blob(this.chunks, { type: (this.mr && this.mr.mimeType) || 'audio/mp4' }));
    if (activeRec === this) activeRec = null;
    this.result = { url, duration, transcript: this.text(), recognized: this.recognize && !this.srError, srError: this.srError, pauses: findPauses(this.levels) };
    return this.result;
  }
}
/** 根据音量序列（每 50ms 一个值）统计超过 2 秒的停顿 */
function findPauses(levels) {
  if (levels.length < 20) return { count: 0, longest: 0 };
  const sorted = levels.slice().sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)], loud = sorted[Math.floor(sorted.length * 0.9)];
  if (loud - floor < 0.01) return { count: 0, longest: 0, quiet: true };
  const th = Math.max(floor * 1.6, floor + (loud - floor) * 0.18);
  const speech = levels.map(v => v > th);
  const first = speech.indexOf(true), last = speech.lastIndexOf(true);
  let count = 0, longest = 0, run = 0;
  for (let i = first; i <= last; i++) {
    if (!speech[i]) run++;
    else { if (run * 0.05 >= 2) count++; longest = Math.max(longest, run * 0.05); run = 0; }
  }
  return { count, longest };
}
function stopAllAudio() { stopSpeak(); if (activeRec) activeRec.stop().catch(() => { }); }

/* ================================================================ 逐词对比 */
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function numWords(n) {
  if (n < 20) return [ONES[n]];
  if (n < 100) return [TENS[Math.floor(n / 10)]].concat(n % 10 ? [ONES[n % 10]] : []);
  if (n < 1000) return [ONES[Math.floor(n / 100)], 'hundred'].concat(n % 100 ? numWords(n % 100) : []);
  for (const [v, w] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]) if (n >= v) return numWords(Math.floor(n / v)).concat([w], n % v ? numWords(n % v) : []);
  return [String(n)];
}
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
function ordWords(n) { const w = numWords(n); const l = w[w.length - 1]; w[w.length - 1] = ORD[l] || (l.endsWith('y') ? l.slice(0, -1) + 'ieth' : l + 'th'); return w; }
/** 一个显示词 → 规范化后的若干个词（小写、去标点、数字转英文单词） */
function normWord(w) {
  w = w.toLowerCase().replace(/[’‘`]/g, "'").replace(/(\d),(?=\d{3})/g, '$1');
  const out = [];
  for (let t of w.split(/[^a-z0-9'.]+/)) {
    t = t.replace(/^[.']+|[.']+$/g, '').replace(/'s$/, '').replace(/'/g, '');
    if (!t) continue;
    let m;
    if (/^\d+$/.test(t) && t.length <= 10) out.push(...numWords(parseInt(t, 10)));
    else if ((m = /^(\d+)(st|nd|rd|th)$/.exec(t))) out.push(...ordWords(parseInt(m[1], 10)));
    else if (/^\d+\.\d+$/.test(t)) { const [a, b] = t.split('.'); out.push(...numWords(parseInt(a, 10)), 'point', ...b.split('').map(d => ONES[+d])); }
    else out.push(...t.split('.').filter(Boolean));
  }
  return out;
}
function tokenize(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const toks = [], owner = [];
  words.forEach((w, i) => normWord(w).forEach(t => { toks.push(t); owner.push(i); }));
  return { words, toks, owner };
}
/** LCS 对齐，返回 ref 每个规范词是否说到，以及每个位置之后多出来的词 */
function align(refText, hypText) {
  const R = tokenize(refText), Hy = tokenize(hypText);
  const a = R.toks, b = Hy.toks, n = a.length, m = b.length;
  const W = m + 1, L = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i * W + j] = a[i] === b[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const hit = new Array(n).fill(false), extras = Array.from({ length: n + 1 }, () => []);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { hit[i] = true; i++; j++; }
    else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) i++;
    else { extras[i].push(b[j]); j++; }
  }
  while (j < m) { extras[n].push(b[j]); j++; }
  // 汇总到显示词：显示词里所有规范词都说到才算对
  const wordOk = R.words.map(() => true), wordHasTok = R.words.map(() => false);
  a.forEach((t, k) => { wordHasTok[R.owner[k]] = true; if (!hit[k]) wordOk[R.owner[k]] = false; });
  const extraAfterWord = R.words.map(() => []); const extraBefore = [];
  extras.forEach((ex, k) => {
    if (!ex.length) return;
    if (k === 0) extraBefore.push(...ex); else extraAfterWord[R.owner[k - 1]].push(...ex);
  });
  const counted = R.words.filter((w, k) => wordHasTok[k]).length;
  const correct = R.words.filter((w, k) => wordHasTok[k] && wordOk[k]).length;
  return { words: R.words, wordOk, wordHasTok, extraAfterWord, extraBefore, correct, total: counted, hypWords: Hy.words.length, extraCount: extras.flat().length };
}
function diffView(al) {
  const box = h('div', { class: 'diff' });
  const ex = list => list.length ? [h('span', { class: 'x' }, list.join(' ')), ' '] : [];
  add(box, ex(al.extraBefore));
  al.words.forEach((w, k) => {
    add(box, [al.wordHasTok[k] && !al.wordOk[k] ? h('span', { class: 'm' }, w) : w, ' ', ex(al.extraAfterWord[k])]);
  });
  return [box, h('div', { class: 'diff-legend' }, h('span', null, h('span', { class: 'm' }, '红色'), ' 漏说的词'), h('span', null, h('span', { class: 'x' }, '黄色'), ' 多说或说错的词'))];
}
const STOP = new Set('about above after again against because been before being below between could during every first following from further have having here into itself least might other ought ourselves over same should since some such than that their theirs them themselves then there these they this those through under until very were what when where which while whom whose with would your yours also many much more most only very just like each both still even well called there\'s it\'s'.split(' '));
/** 英文答案里的关键词：数字年份、专有名词、长度≥5 的实词 */
function keywords(text) {
  const out = [], seen = new Set();
  const sentences = String(text || '').replace(/([.!?])\s+/g, '$1\n').split('\n');
  for (const s of sentences) {
    const ws = s.split(/\s+/).filter(Boolean);
    ws.forEach((raw, idx) => {
      const w = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
      if (!w) return;
      const isNum = /\d/.test(w);
      const isProper = /^[A-Z]/.test(w) && (idx > 0 || !STOP.has(w.toLowerCase())) && !/^(The|A|An|It|He|She|They|We|You|I|In|On|At|This|That|There|These|Those|And|But|Or|So|Its|His|Her|Their)$/.test(w);
      const isLong = w.length >= 5 && !STOP.has(w.toLowerCase());
      if (!(isNum || isProper || isLong)) return;
      const key = normWord(w).join(' ');
      if (!key || seen.has(key)) return;
      seen.add(key); out.push({ word: w, toks: normWord(w) });
    });
  }
  return out;
}
function keywordView(answer, transcript) {
  const have = new Set(tokenize(transcript).toks);
  const ks = keywords(answer);
  const hit = ks.filter(k => k.toks.every(t => have.has(t)));
  return h('div', null,
    h('div', { class: 'sub' }, `关键词说到 ${hit.length} / ${ks.length}`),
    h('div', { class: 'kw' }, ks.map(k => h('span', { class: hit.includes(k) ? 'hit' : 'no' }, k.word))));
}

/* ---------- 录音面板（各练习共用） ---------- */
/**
 * recPanel：返回 {el, button}。button 是「录音」按钮，点了开始/停止；结果显示在 el 里。
 * opts: lang, ref（参考英文，可选）, onResult(result, el), label
 */
function recPanel(opts) {
  const el = h('div', { class: 'recbox', hidden: true });
  const btn = h('button', { type: 'button', class: 'btn rec sm' }, icon('mic'), h('span', { class: 'l' }, opts.label || '录音'));
  let rec = null;
  btn.addEventListener('click', async () => {
    if (rec && rec.active) {
      btn.disabled = true; setBtnLabel(btn, '处理中');
      const r = await rec.stop();
      btn.disabled = false; btn.classList.remove('on'); setBtnLabel(btn, '重新录音');
      showResult(r);
      return;
    }
    el.hidden = false; el.innerHTML = '';
    const timer = h('span', null, '0:00'), live = h('div', { class: 'live-text' });
    el.append(h('div', { class: 'rec-live' }, h('i', { class: 'pulse' }), h('span', null, '正在录音'), timer, h('span', { class: 'sub' }, '再点一次停止')), live);
    rec = new Recorder({ lang: opts.lang || 'en-US', onText: t => { live.textContent = t; }, onTick: s => { timer.textContent = fmtDur(s); } });
    try {
      await rec.start();
      btn.classList.add('on'); setBtnLabel(btn, '停止');
      if (!SR) live.textContent = '这台设备不支持自动评价，可以回放自己听';
    } catch (e) {
      el.innerHTML = ''; el.append(h('div', { class: 'err' }, e.message));
      rec = null;
    }
  });
  function showResult(r) {
    el.innerHTML = '';
    if (r.url) el.append(h('audio', { controls: true, src: r.url, preload: 'auto' }));
    else el.append(h('div', { class: 'info' }, '这台设备不能保存录音回放。'));
    if (!r.recognized) {
      const why = r.srError === 'denied' ? '语音识别没有权限（iPhone 需在「设置 > 隐私与安全性 > 语音识别」允许 Safari）。' : r.srError === 'capture' ? '识别时麦克风被占用，只保留了录音。' : '';
      el.append(h('div', { class: 'info' }, why + '这台设备不支持自动评价，可以回放自己听。', ` 时长 ${fmtDur(r.duration)}`));
    }
    if (opts.onResult) opts.onResult(r, el);
  }
  return { el, button: btn };
}
/** 段落/全文的标准评价：说对词数、语速、时长、停顿、逐词对比 */
function speechReport(r, ref, el, { target } = {}) {
  const box = h('div', { class: 'result' });
  const tags = [h('span', { class: 'tag' }, `时长 ${fmtDur(r.duration)}`)];
  if (target) {
    const min = r.duration / 60;
    tags.push(h('span', { class: 'tag ' + (min >= 7 && min <= 8.5 ? 'green' : 'gold') }, min < 7 ? '比 7–8 分钟目标短' : min > 8.5 ? '比 7–8 分钟目标长' : '在 7–8 分钟目标内'));
  }
  if (r.pauses) tags.push(h('span', { class: 'tag ' + (r.pauses.count ? 'gold' : 'green') }, `超过 2 秒的停顿 ${r.pauses.count} 次`));
  if (r.recognized && r.transcript) {
    const al = align(ref, r.transcript);
    const wpm = r.duration > 3 ? Math.round(al.hypWords / (r.duration / 60)) : 0;
    tags.unshift(h('span', { class: 'tag red' }, `说对 ${al.correct} / 共 ${al.total} 个词`), h('span', { class: 'tag' }, `语速 ${wpm} 词/分钟`));
    add(box, h('div', { class: 'score' }, tags), diffView(al));
  } else if (r.recognized) {
    add(box, h('div', { class: 'score' }, tags), h('div', { class: 'info' }, '没有识别到英文。可以离手机近一点、说大声一点再试。'));
  } else add(box, h('div', { class: 'score' }, tags));
  el.append(box);
}

/* ================================================================ 外框和路由 */
const TABS = [['today', '今天'], ['practice', '练习'], ['mistakes', '错题'], ['plan', '计划']];
function renderTabs(cur) {
  const nav = $('#tabs'); nav.innerHTML = '';
  const due = dueMistakes().length;
  for (const [id, name] of TABS) {
    nav.appendChild(h('a', { href: '#/' + id, class: cur === id ? 'on' : '', 'aria-current': cur === id ? 'page' : null },
      icon(id), h('span', null, name), id === 'mistakes' && due ? h('span', { class: 'dot', 'aria-label': `${due} 道到期` }, due > 99 ? '99+' : due) : null));
  }
}
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  return { seg, q };
}
function linkHash(l) {
  if (!l) return '#/today';
  if (l.tab === 'plan') return '#/plan/' + (l.page || '');
  if (l.tab === 'mistakes') return '#/mistakes';
  const p = new URLSearchParams();
  if (l.sight) p.set('s', l.sight);
  if (l.part != null) p.set('p', l.part);
  if (l.from) p.set('f', l.from);
  if (l.to) p.set('t', l.to);
  if (l.full) p.set('full', '1');
  if (l.show) p.set('show', l.show);
  return `#/practice/${l.mode}?${p}`;
}
let lastRouteKey = '';
function route(soft) {
  const key = location.hash;
  if (!soft) stopAllAudio();
  const { seg, q } = parseHash();
  const tab = TABS.some(t => t[0] === seg[0]) ? seg[0] : 'today';
  renderTabs(tab);
  const view = $('#view');
  if (!S.code && !S.localOnly) { view.innerHTML = ''; view.appendChild(renderGate()); return; }
  if (soft && tab === 'practice' && seg.length > 1) return; // 练习进行中不重绘
  if (!soft && tab === 'mistakes') misView = 'list';
  const keepScroll = soft && key === lastRouteKey ? window.scrollY : 0;
  view.innerHTML = '';
  const page = h('div', { class: 'page' });
  view.appendChild(page);
  if (tab === 'today') renderToday(page, q);
  else if (tab === 'practice') renderPractice(page, seg.slice(1), q);
  else if (tab === 'mistakes') renderMistakes(page, q);
  else renderPlan(page, seg[1]);
  window.scrollTo(0, keepScroll);
  lastRouteKey = key;
}
window.addEventListener('hashchange', () => route());
document.addEventListener('focusin', e => { if (e.target.matches('input[type=text],input[type=password],textarea')) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement || !document.activeElement.matches('input[type=text],input[type=password],textarea')) document.body.classList.remove('kb'); }, 50));

/* ---------- 口令 ---------- */
function renderGate() {
  const input = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '口令', 'aria-label': '口令', enterkeyhint: 'go' });
  const err = h('div', { class: 'err', role: 'alert' });
  const go = h('button', { type: 'submit', class: 'btn primary block', style: 'margin-top:14px' }, '进入');
  const form = h('form', {
    onsubmit: async e => {
      e.preventDefault();
      const code = input.value.trim();
      if (!code) { err.textContent = '请输入口令'; return; }
      go.disabled = true; go.textContent = '正在验证'; err.textContent = '';
      try {
        await rpc('exam_get_checkins', { p_from: '2027-01-01', p_to: '2027-01-01' }, code);
        S.code = code; store.set('code', code); S.localOnly = false; store.set('localOnly', false);
        input.blur();
        // 本机已有的记录补传上去
        for (const [day, items] of Object.entries(S.checkins)) for (const [id, done] of Object.entries(items)) if (done) S.queue.push({ fn: 'exam_set_checkin', args: { p_day: day, p_item: id, p_done: true }, key: `ck:${day}:${id}` });
        for (const m of Object.values(S.mistakes)) saveMistake(m);
        saveState();
        route(); pull();
      } catch (ex) {
        err.textContent = ex.kind === 'badcode' ? '口令不对，再试一次' : ex.kind === 'network' ? '连不上网络，请稍后再试' : '验证失败：' + ex.message;
      } finally { go.disabled = false; go.textContent = '进入'; }
    }
  }, h('label', { class: 'f' }, '口令'), input, err, go);
  return h('div', { class: 'gate' },
    h('div', { class: 'logo', html: '<svg viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="var(--primary)"/><path d="M19 19h26l6 5H13z" fill="#f6c878"/><text x="32" y="50" font-size="28" text-anchor="middle" fill="#fff" font-weight="600">导</text></svg>' }),
    h('h1', null, '北京英文导游备考'),
    h('p', { class: 'sub' }, '输入口令后，打卡和错题会在你的 iPhone 和 iPad 之间同步。每台设备只需输入一次。'),
    form,
    h('button', { type: 'button', class: 'btn ghost block', style: 'margin-top:8px', onclick: () => { S.localOnly = true; store.set('localOnly', true); route(); } }, '先不同步，只存在这台设备'));
}

/* ---------- 设置 ---------- */
function openSheet(content) {
  const w = $('#sheetWrap'); w.innerHTML = ''; w.hidden = false;
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'grab' }), content);
  w.appendChild(sheet);
  w.onclick = e => { if (e.target === w) closeSheet(); };
}
function closeSheet() { const w = $('#sheetWrap'); w.hidden = true; w.innerHTML = ''; }
function openSettings() {
  const body = h('div');
  const status = !S.code ? '只存在这台设备' : (S.offline || !navigator.onLine) ? '离线，稍后同步' : '已同步';
  const pending = S.queue.length;
  const missing = Object.keys(S.missingFns).length;
  const logoutRow = h('div', { class: 'set-row' });
  const fillLogout = () => {
    logoutRow.innerHTML = '';
    if (S.code) logoutRow.append(h('span', null, '退出口令'), h('button', { class: 'btn sm', onclick: () => {
      logoutRow.innerHTML = '';
      logoutRow.append(h('div', { class: 'confirm', style: 'width:100%' }, h('span', { class: 'grow' }, '退出后这台设备不再同步，本机记录保留。'),
        h('button', { class: 'btn danger sm', onclick: () => logout(false) }, '确认退出'), h('button', { class: 'btn sm', onclick: fillLogout }, '取消')));
    } }, '退出'));
    else logoutRow.append(h('span', null, '开启同步'), h('button', { class: 'btn primary sm', onclick: () => { S.localOnly = false; store.set('localOnly', false); closeSheet(); route(); } }, '输入口令'));
  };
  fillLogout();
  add(body,
    h('h2', { style: 'font-size:20px;margin:0 0 8px' }, '设置'),
    h('div', { class: 'set-row' }, h('span', null, '同步'), h('span', { class: 'muted' }, status + (pending ? `，待上传 ${pending} 条` : ''))),
    missing ? h('div', { class: 'info' }, '错题和卡片状态的云端功能还没开通，先存在这台设备，开通后会自动上传。') : null,
    S.code ? h('div', { class: 'set-row' }, h('span', null, '立即同步'), h('button', { class: 'btn sm', onclick: async e => { e.currentTarget.disabled = true; await pull(); closeSheet(); toast(S.offline ? '还是连不上，稍后会自动再试' : '已同步'); } }, '同步')) : null,
    h('div', { class: 'set-row' }, h('span', null, '朗读速度'), speedSeg().lastChild),
    logoutRow,
    h('div', { class: 'set-row' }, h('span', null, '数据版本'), h('span', { class: 'muted' }, `${DATA.built} · ${VER}`)),
    DEBUG_DATE ? h('div', { class: 'info' }, `调试日期：${DEBUG_DATE}`) : null,
    h('button', { class: 'btn block', style: 'margin-top:16px', onclick: closeSheet }, '关闭'));
  openSheet(body);
}

/* ================================================================ 今天 */
let previewDay = null;
function renderToday(page) {
  const realToday = today();
  const T = DATA.tasks;
  const before = realToday < DATA.start, after = realToday > DATA.end;
  const day = previewDay || (before ? null : realToday);
  const year = realToday <= DATA.exams['2026'].interview ? '2026' : '2027';
  const ex = DATA.exams[year];
  const dw = Math.max(0, diffDays(realToday, ex.written)), di = Math.max(0, diffDays(realToday, ex.interview));

  add(page, h('div', { class: 'head' },
    h('div', null, h('div', { class: 'today-date' }, `${cn(realToday)} 星期${WD[pd(realToday).getDay()]}`), h('h1', { class: 'title' }, '今天')),
    h('button', { class: 'icon-btn', 'aria-label': '设置', onclick: openSettings, html: I.gear })));
  add(page, h('div', { class: 'count-row' },
    h('div', { class: 'count' }, h('b', null, dw, h('small', null, '天')), h('span', null, '距笔试 ' + cn(ex.written).replace(/ /g, ''))),
    h('div', { class: 'count' }, h('b', null, di, h('small', null, '天')), h('span', null, '距面试 ' + cn(ex.interview).replace(/ /g, '')))));
  add(page, h('p', { class: 'note' }, year === '2027' ? '2027 年日期是预计，以官方通知为准' : '2026 年实际考试日期'));

  if (before && !previewDay) {
    add(page, h('div', { class: 'card soft', style: 'text-align:center' }, h('div', { class: 'empty', style: 'padding:10px 0 4px' }, h('span', { html: ART_START }),
      h('p', { style: 'font-size:18px;color:var(--fg);font-weight:600' }, '计划从 2027 年 1 月 1 日开始'),
      h('p', null, `还有 ${diffDays(realToday, DATA.start)} 天。可以先看看第一天要做什么。`)),
      h('button', { class: 'btn primary', onclick: () => { previewDay = DATA.start; route(true); } }, '预览 1 月 1 日')));
    renderMistakeHint(page);
    return;
  }
  if (previewDay) add(page, h('div', { class: 'preview-bar' }, h('span', null, `正在预览 ${cn(previewDay)}，只能看不能打勾`), h('button', { class: 'btn sm', onclick: () => { previewDay = null; route(true); } }, '返回')));
  if (after && !previewDay) {
    add(page, h('div', { class: 'card soft' }, h('div', { class: 'empty' }, h('span', { html: ART_DONE }), h('p', { style: 'font-size:18px;color:var(--fg);font-weight:600' }, '计划已经全部走完'), h('p', null, '辛苦了。错题和练习还可以继续用。'))));
    renderMistakeHint(page);
    return;
  }
  const readOnly = !!previewDay;
  const items = T[day] || [];

  // 昨天没完成
  const yday = addDays(day, -1);
  if (!readOnly && T[yday]) {
    const left = T[yday].filter(it => !isDone(yday, it.id) && !S.flags[`skip:${yday}:${it.id}`] && !S.flags[`makeup:${yday}:${it.id}`]);
    if (left.length) {
      const ul = h('ul');
      left.forEach(it => ul.appendChild(h('li', null, h('span', { class: 't' }, it.t.split(' —— ')[0]),
        h('span', { class: 'btns' },
          h('button', { class: 'btn soft sm', onclick: () => { S.flags[`makeup:${yday}:${it.id}`] = 1; saveState(); route(true); } }, '补做'),
          h('button', { class: 'btn ghost sm', onclick: () => { S.flags[`skip:${yday}:${it.id}`] = 1; saveState(); route(true); } }, '跳过')))));
      add(page, h('div', { class: 'card gold carry' }, h('h2', null, `昨天还有 ${left.length} 项没完成`), ul));
    }
  }
  renderMistakeHint(page);

  // 今日任务
  const doneN = items.filter(it => isDone(day, it.id)).length;
  const mins = items.reduce((s, it) => s + it.m, 0);
  if (items.length && doneN === items.length && !readOnly) {
    add(page, h('div', { class: 'done-card' }, h('span', { html: ART_DONE }), h('div', null, h('b', null, '今天完成'), h('span', null, CHEERS[pd(day).getDate() % CHEERS.length]))));
  }
  add(page, h('div', { class: 'sec-title' }, h('span', null, previewDay ? `${cn(day)} 的任务` : '今天的任务'), h('span', null, items.length ? `${doneN}/${items.length} · 约 ${mins} 分钟` : '')));
  if (items.length) add(page, h('div', { class: 'progress', style: 'margin:0 4px 6px' }, h('i', { style: `width:${items.length ? doneN / items.length * 100 : 0}%` })));
  if (!items.length) add(page, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { html: ART_EMPTY }), h('p', null, '今天没有安排任务，休息一下。'))));
  const makeups = readOnly ? [] : (T[yday] || []).filter(it => S.flags[`makeup:${yday}:${it.id}`]);
  const groups = ['笔试', '面试', '英语'];
  for (const g of groups) {
    const list = items.filter(it => it.g === g);
    if (!list.length) continue;
    const gm = list.reduce((s, it) => s + it.m, 0);
    add(page, h('div', { class: 'group' }, h('div', { class: 'group-h ' + g }, h('i', { class: 'bar' }), `${g} · ${gm} 分钟`), list.map(it => taskRow(day, it, readOnly))));
  }
  if (makeups.length) add(page, h('div', { class: 'group' }, h('div', { class: 'group-h 补做' }, h('i', { class: 'bar' }), '补做昨天'), makeups.map(it => taskRow(yday, it, false))));

  renderMonth(page, day);
}
function renderMistakeHint(page) {
  const due = dueMistakes().length;
  if (due) add(page, h('a', { class: 'card soft row', href: '#/mistakes?review=1', style: 'text-decoration:none;color:var(--fg)' },
    h('span', { class: 'grow' }, h('b', null, `今天有 ${due} 道错题到期`), h('div', { class: 'sub' }, '复习一下，答对 3 次就算掌握')), h('span', { class: 'btn primary sm' }, '去复习')));
}
function taskRow(day, it, readOnly) {
  const done = isDone(day, it.id);
  const chk = h('button', { type: 'button', class: 'check' + (done ? ' on' : ''), 'aria-pressed': done ? 'true' : 'false', 'aria-label': (done ? '取消完成：' : '完成：') + it.t, disabled: readOnly,
    html: '<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="13"/><path d="M9.5 15.5l4 4 7-8"/></svg>' });
  const row = h('div', { class: 'task' + (done ? ' done' : '') }, chk,
    h('button', { type: 'button', class: 'txt', onclick: () => { location.hash = linkHash(it.l); } }, it.t.split(' —— ')[0], it.l ? h('span', { class: 'go' }, '  ' + (it.l.tab === 'practice' ? '去练' : '去看') + ' ›') : null,
      it.t.includes(' —— ') ? h('span', { class: 'detail' }, it.t.split(' —— ')[1]) : null),
    h('span', { class: 'min' }, `${it.m} 分`));
  chk.addEventListener('click', () => {
    const now = !isDone(day, it.id);
    setCheck(day, it.id, now);
    chk.classList.toggle('on', now); chk.setAttribute('aria-pressed', now); row.classList.toggle('done', now);
    if (now) { chk.classList.remove('pop'); void chk.offsetWidth; chk.classList.add('pop'); }
    setTimeout(() => route(true), now ? 420 : 0);
  });
  return row;
}
let calMonth = null;
function dayStatus(d) {
  const items = DATA.tasks[d]; if (!items || !items.length) return 'none';
  const n = items.filter(it => isDone(d, it.id)).length;
  return n === 0 ? 'zero' : n === items.length ? 'full' : 'part';
}
function renderMonth(page, day) {
  const [y, m] = (calMonth || day).split('-').map(Number);
  const first = new Date(y, m - 1, 1), daysIn = new Date(y, m, 0).getDate();
  const keys = []; for (let i = 1; i <= daysIn; i++) keys.push(`${y}-${pad(m)}-${pad(i)}`);
  const realToday = today();
  const clockedDays = keys.filter(k => k <= realToday && (DATA.tasks[k] || []).some(it => isDone(k, it.id))).length;
  let tot = 0, dn = 0; keys.forEach(k => (DATA.tasks[k] || []).forEach(it => { tot++; if (isDone(k, it.id)) dn++; }));
  const cp = DATA.checkpoints.find(c => c.date >= day);
  const cpLeft = cp ? diffDays(day, cp.date) : null;

  add(page, h('div', { class: 'sec-title' }, h('span', null, '本月')));
  const card = h('div', { class: 'card' });
  add(card, h('div', { class: 'stat-row' },
    h('div', { class: 'stat' }, h('b', null, clockedDays), h('span', null, '打卡天数')),
    h('div', { class: 'stat' }, h('b', null, tot ? Math.round(dn / tot * 100) + '%' : '–'), h('span', null, '任务完成')),
    h('div', { class: 'stat' }, h('b', null, cp ? cpLeft : '–'), h('span', null, cp ? (cpLeft === 0 ? '今天检查' : '天到检查点') : '无检查点'))));
  if (cp) add(card, h('a', { href: '#/plan/' + cp.page, class: 'sub', style: 'display:block;margin:-4px 0 12px;text-decoration:none' }, `下一个检查点：${cn(cp.date)} ${cp.name} ›`));
  const prevM = new Date(y, m - 2, 1), nextM = new Date(y, m, 1);
  const inRange = d => ds(d).slice(0, 7) >= DATA.start.slice(0, 7) && ds(d).slice(0, 7) <= DATA.end.slice(0, 7);
  add(card, h('div', { class: 'cal-h' },
    h('button', { class: 'icon-btn', 'aria-label': '上个月', disabled: !inRange(prevM), onclick: () => { calMonth = ds(prevM); route(true); } }, '‹'),
    h('b', null, `${y} 年 ${m} 月`),
    h('button', { class: 'icon-btn', 'aria-label': '下个月', disabled: !inRange(nextM), onclick: () => { calMonth = ds(nextM); route(true); } }, '›')));
  const cal = h('div', { class: 'cal' });
  ['一', '二', '三', '四', '五', '六', '日'].forEach(w => cal.appendChild(h('div', { class: 'wd' }, w)));
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) cal.appendChild(h('div'));
  keys.forEach((k, i) => {
    const st = dayStatus(k);
    const cls = ['d', st === 'full' ? 'full' : st === 'part' ? 'part' : st === 'none' ? 'off' : '', k === realToday ? 'today' : '', k === day && k !== realToday ? 'sel' : ''].join(' ');
    cal.appendChild(h('div', { class: cls, 'aria-label': `${m} 月 ${i + 1} 日 ${st === 'full' ? '全部完成' : st === 'part' ? '部分完成' : ''}` }, i + 1));
  });
  add(card, cal, h('div', { class: 'legend' },
    h('span', null, h('i', { style: 'background:var(--primary)' }), '全部完成'), h('span', null, h('i', { style: 'background:var(--primary-soft)' }), '部分完成'), h('span', null, h('i', { style: 'background:var(--surface2)' }), '未打卡')));
  page.appendChild(card);
}

/* ================================================================ 练习 */
const sightById = id => DATA.sights.find(s => s.id === id);
const partByNum = n => DATA.parts.find(p => p.num === +n);
function renderPractice(page, seg, q) {
  const mode = seg[0];
  if (mode === 'tour') return practiceTour(page, q);
  if (mode === 'qa') return practiceQa(page, q);
  if (mode === 'words') return practiceWords(page, q);
  if (mode === 'interp') return practiceInterp(page, q);
  add(page, h('div', { class: 'head' }, h('h1', { class: 'title' }, '练习')));
  const total = DATA.parts.reduce((s, p) => s + p.sections.reduce((a, x) => a + x.cards.length, 0), 0);
  const M = (href, ic, title, desc) => h('a', { class: 'mode', href }, h('span', { class: 'ic', html: I[ic] }), h('b', null, title), h('span', null, desc));
  add(page, h('div', { class: 'modes' },
    M('#/practice/tour', 'tour', '导游词', '看中文说英文，逐段录音对照'),
    M('#/practice/qa', 'cards', '问答卡', `听英文问题直接答，共 ${total} 张`),
    M('#/practice/words', 'words', '单词', '主题词表，点一下听发音'),
    M('#/practice/interp', 'interp', '口译', '中译英、英译中')));
  add(page, speedSeg());
  if (!SR) add(page, h('div', { class: 'info', style: 'margin-top:16px' }, '这台设备不支持自动评价，可以录音后回放自己听。'));
}
function backLink(href, text) { return h('a', { class: 'back', href }, '‹ ', text); }
function sightChips(cur, hrefFn) {
  return h('div', { class: 'chips scroll', role: 'tablist' }, DATA.sights.map(s => h('a', { class: 'chip' + (s.id === cur ? ' on' : ''), href: hrefFn(s), role: 'tab', 'aria-selected': s.id === cur ? 'true' : 'false', style: 'text-decoration:none;color:inherit' }, s.name)));
}

/* ---------- 导游词 ---------- */
function practiceTour(page, q) {
  const s = sightById(q.s) || sightById(store.get('lastSight', 'gugong')) || DATA.sights[0];
  store.set('lastSight', s.id);
  const full = q.full === '1';
  const showEn = q.show === 'en';
  const from = +q.f || 0, to = +q.t || from;
  add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '导游词'), h('div', { class: 'sub' }, `${s.name} · ${s.paras.length} 段 · 约 ${s.wordCount} 词`))));
  add(page, sightChips(s.id, x => `#/practice/tour?s=${x.id}${full ? '&full=1' : ''}`));
  const seg = h('div', { class: 'seg', style: 'margin:14px 0 6px' },
    h('button', { class: full ? '' : 'on', onclick: () => { location.hash = `#/practice/tour?s=${s.id}`; } }, '逐段练'),
    h('button', { class: full ? 'on' : '', onclick: () => { location.hash = `#/practice/tour?s=${s.id}&full=1`; } }, '整篇录音'));
  add(page, seg, speedSeg());
  if (full) return tourFull(page, s);
  let paras = s.paras;
  if (from) {
    paras = s.paras.filter(p => p.n >= from && p.n <= to);
    add(page, h('div', { class: 'row', style: 'margin:14px 0 4px' }, h('span', { class: 'grow sub' }, `今天的任务：第 ${from === to ? from : from + '–' + to} 段`),
      h('a', { class: 'btn ghost sm', href: `#/practice/tour?s=${s.id}` }, '显示全部')));
  }
  add(page, h('p', { class: 'sub', style: 'margin:14px 4px 10px' }, showEn ? '跟读：听一句，跟一句，先慢速再正常。' : '先看中文自己说英文，再点「看英文」对照。'));
  let lastSec = null;
  paras.forEach(p => {
    if (p.section !== lastSec) { lastSec = p.section; add(page, h('div', { class: 'sec-title' }, h('span', null, p.section))); }
    page.appendChild(paraCard(s, p, showEn));
  });
  if (!from) add(page, h('div', { class: 'sub', style: 'text-align:center;margin:18px 0' }, `共 ${s.paras.length} 段`));
}
function paraCard(s, p, showEn) {
  const en = h('div', { class: 'en', lang: 'en', hidden: !showEn }, tx(p.en));
  const enBtn = h('button', { type: 'button', class: 'btn sm' }, icon('eye'), h('span', { class: 'l' }, showEn ? '收起英文' : '看英文'));
  enBtn.addEventListener('click', () => { en.hidden = !en.hidden; setBtnLabel(enBtn, en.hidden ? '看英文' : '收起英文'); });
  const rp = recPanel({ onResult: (r, el) => speechReport(r, p.en, el) });
  return h('div', { class: 'para', id: p.id },
    h('div', { class: 'meta' }, h('span', { class: 'tag red' }, `第 ${p.n} 段`), hasTbd(p.en, p.zh) ? h('span', { class: 'tag gold' }, '这段还在核对') : null),
    h('p', { class: 'zh' }, tx(p.zh || '（这段没有中文对照）')), en,
    h('div', { class: 'acts' }, enBtn, speakBtn('朗读', () => p.en), rp.button), rp.el);
}
function tourFull(page, s) {
  const ref = s.paras.map(p => p.en).join(' ');
  const card = h('div', { class: 'card', style: 'margin-top:14px;text-align:center' });
  const timer = h('div', { class: 'big-timer' }, '0:00');
  const live = h('div', { class: 'live-text', style: 'text-align:left' });
  const result = h('div', { style: 'text-align:left' });
  const btn = h('button', { class: 'btn rec', style: 'min-width:180px;min-height:56px;font-size:18px' }, icon('mic'), h('span', { class: 'l' }, '开始整篇录音'));
  let rec = null;
  btn.addEventListener('click', async () => {
    if (rec && rec.active) {
      btn.disabled = true; setBtnLabel(btn, '处理中');
      const r = await rec.stop();
      btn.disabled = false; btn.classList.remove('on'); setBtnLabel(btn, '重新录一遍');
      live.textContent = '';
      result.innerHTML = '';
      if (r.url) result.append(h('audio', { controls: true, src: r.url }));
      if (!r.recognized) result.append(h('div', { class: 'info' }, '这台设备不支持自动评价，可以回放自己听。'));
      speechReport(r, ref, result, { target: true });
      return;
    }
    result.innerHTML = '';
    rec = new Recorder({ onText: t => { live.textContent = t.split(' ').slice(-24).join(' '); }, onTick: sec => { timer.textContent = fmtDur(sec); timer.style.color = sec > 480 ? 'var(--gold)' : ''; } });
    try { await rec.start(); btn.classList.add('on'); setBtnLabel(btn, '讲完了，停止'); }
    catch (e) { result.append(h('div', { class: 'err' }, e.message)); rec = null; }
  });
  add(card, h('div', { class: 'sub' }, `从开场白讲到结束语，目标 7–8 分钟`), timer, h('div', { class: 'target' }, '超过 8 分钟时间会变成黄色'), h('div', { style: 'margin:14px 0 4px' }, btn), live);
  add(page, card, result);
  const det = h('details', { class: 'card' }, h('summary', { style: 'min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:600' }, '看全文英文'), s.paras.map(p => h('p', { class: 'en-text', lang: 'en' }, tx(p.en))));
  add(page, det);
}

/* ---------- 问答卡 ---------- */
function partCards(p) { return p.sections.flatMap(sec => sec.cards.map(c => ({ ...c, section: sec.title }))); }
function practiceQa(page, q) {
  add(page, backLink(q.p != null ? '#/practice/qa' : '#/practice', q.p != null ? '选部分' : '练习'));
  if (q.p == null) {
    add(page, h('div', { class: 'head' }, h('h1', { class: 'title' }, '问答卡')));
    add(page, h('p', { class: 'sub', style: 'margin:0 4px 12px' }, '选一个部分。先听英文问题，不看文字，直接用英语回答。'));
    add(page, h('a', { class: 'btn soft block', href: '#/practice/qa?p=0', style: 'margin-bottom:10px' }, '从全部问答卡随机抽 10 张'));
    const dk = Object.values(S.cards).filter(v => v === 'dontknow').length;
    if (dk) add(page, h('a', { class: 'btn block', href: '#/practice/qa?p=dk', style: 'margin-bottom:14px' }, `只练标了「不会」的 ${dk} 张`));
    const grid = h('div', { class: 'part-grid' });
    DATA.parts.forEach(p => {
      const cs = partCards(p), dkn = cs.filter(c => S.cards[c.id] === 'dontknow').length, kn = cs.filter(c => S.cards[c.id] === 'know').length;
      grid.appendChild(h('button', { onclick: () => { location.hash = `#/practice/qa?p=${p.num}`; } }, `${p.num}. ${p.name}`, h('small', null, `${cs.length} 张` + (kn ? ` · 会 ${kn}` : '') + (dkn ? ` · 不会 ${dkn}` : ''))));
    });
    add(page, grid);
    return;
  }
  let deck, part, title;
  if (q.p === '0') { deck = shuffle(DATA.parts.flatMap(p => partCards(p).map(c => ({ ...c, part: p })))).slice(0, 10); title = '随机 10 张'; }
  else if (q.p === 'dk') { deck = DATA.parts.flatMap(p => partCards(p).filter(c => S.cards[c.id] === 'dontknow').map(c => ({ ...c, part: p }))); title = '标了「不会」的卡'; }
  else {
    part = partByNum(q.p); if (!part) { location.hash = '#/practice/qa'; return; }
    deck = partCards(part).map((c, i) => ({ ...c, part, idx: i + 1 }));
    title = `第 ${part.num} 部分 ${part.name}`;
    const f = +q.f || 0, t = +q.t || 0;
    if (f) deck = deck.slice(f - 1, t || deck.length);
  }
  add(page, h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title', style: 'font-size:22px' }, title), h('div', { class: 'sub' }, `${deck.length} 张` + (q.f ? `（第 ${q.f}${q.t && q.t !== q.f ? '–' + q.t : ''} 张）` : '')))));
  if (!deck.length) { add(page, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { html: ART_EMPTY }), h('p', null, '这里还没有卡片。')))); return; }
  let order = deck, i = 0;
  const holder = h('div');
  const ctrl = h('div', { class: 'row', style: 'margin:0 0 12px' },
    h('div', { class: 'seg grow' },
      h('button', { class: 'on', onclick: e => { order = deck; i = 0; setSeg(e); show(); } }, '按顺序'),
      h('button', { onclick: e => { order = shuffle(deck); i = 0; setSeg(e); show(); } }, '随机')));
  const setSeg = e => e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget));
  add(page, ctrl, holder, speedSeg());
  function show() {
    stopAllAudio();
    holder.innerHTML = '';
    if (i >= order.length) {
      const kn = order.filter(c => S.cards[c.id] === 'know').length;
      add(holder, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { html: ART_DONE }), h('p', { style: 'color:var(--fg);font-weight:600;font-size:18px' }, '这一组练完了'), h('p', null, `其中标「会」的 ${kn} 张。标「不会」的已经放进错题。`)),
        h('div', { class: 'row', style: 'justify-content:center' }, h('button', { class: 'btn primary', onclick: () => { i = 0; show(); } }, '再练一遍'), h('a', { class: 'btn', href: '#/mistakes' }, '看错题'))));
      return;
    }
    const c = order[i];
    const st = S.cards[c.id];
    const qText = h('div', { hidden: true }, h('div', { class: 'qen', lang: 'en' }, tx(c.qen)), h('div', { class: 'q' }, tx(c.q)));
    const placeholder = h('div', { class: 'hidden-q' }, '问题文字先藏起来，听完直接回答');
    const showQ = h('button', { class: 'btn sm' }, icon('eye'), h('span', { class: 'l' }, '显示问题'));
    showQ.addEventListener('click', () => { qText.hidden = !qText.hidden; placeholder.hidden = !qText.hidden; setBtnLabel(showQ, qText.hidden ? '显示问题' : '藏起问题'); });
    let lastRec = null;
    const kwBox = h('div');
    const ans = h('div', { class: 'ans', hidden: true },
      h('div', { class: 'sub' }, '中文答案'), h('p', { class: 'zh' }, tx(c.a)),
      h('div', { class: 'sub' }, '英文答案'), h('p', { class: 'en-text', lang: 'en' }, tx(c.aen)),
      h('div', { class: 'acts' }, speakBtn('朗读英文答案', () => c.aen)), kwBox);
    const renderKw = () => { kwBox.innerHTML = ''; if (lastRec && lastRec.recognized && lastRec.transcript) add(kwBox, h('div', { class: 'info' }, h('div', null, '你说的：', h('span', { lang: 'en' }, lastRec.transcript)), keywordView(c.aen, lastRec.transcript))); };
    const rp = recPanel({ label: '录音回答', onResult: (r, el) => { lastRec = r; if (!ans.hidden) renderKw(); else if (r.recognized) el.append(h('div', { class: 'info' }, '录好了。点「看答案」对照关键词。')); } });
    const showA = h('button', { class: 'btn primary sm' }, '看答案');
    showA.addEventListener('click', () => { ans.hidden = false; showA.hidden = true; qText.hidden = false; placeholder.hidden = true; setBtnLabel(showQ, '藏起问题'); renderKw(); judge.hidden = false; });
    const judge = h('div', { class: 'judge', hidden: true },
      h('button', { class: 'btn rec', onclick: () => { setCardStatus(c.id, 'dontknow'); addCardMistake(c, c.part); toast('已加入错题'); i++; show(); } }, '不会'),
      h('button', { class: 'btn green', onclick: () => { setCardStatus(c.id, 'know'); i++; show(); } }, '会'));
    add(holder, h('div', { class: 'qa-card' },
      h('div', { class: 'row' }, h('span', { class: 'tag red' }, `${i + 1} / ${order.length}`), h('span', { class: 'tag' }, c.part ? `第 ${c.part.num} 部分 · ${c.section}` : c.section),
        st === 'dontknow' ? h('span', { class: 'tag gold' }, '上次不会') : st === 'know' ? h('span', { class: 'tag green' }, '上次会') : null),
      hasTbd(c.q, c.a, c.aen) ? h('div', { class: 'tbd-note', style: 'margin-top:10px' }, h('mark', { class: 'tbd' }, '待核对'), '这条还在核对，答案以教材为准') : null,
      placeholder, qText,
      h('div', { class: 'acts', style: 'margin-top:8px' }, speakBtn('朗读英文问题', () => c.qen, 'btn primary sm'), showQ, rp.button, showA), rp.el, ans, judge,
      h('div', { class: 'row', style: 'justify-content:space-between;margin-top:12px' },
        h('button', { class: 'btn ghost sm', disabled: i === 0, onclick: () => { i--; show(); } }, '‹ 上一张'),
        h('button', { class: 'btn ghost sm', onclick: () => { i++; show(); } }, '跳过 ›'))));
  }
  show();
}

/* ---------- 单词 ---------- */
function practiceWords(page, q) {
  const s = sightById(q.s) || sightById(store.get('lastSight', 'gugong')) || DATA.sights[0];
  store.set('lastSight', s.id);
  add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '单词'), h('div', { class: 'sub' }, `${s.name}主题词表 · ${s.words.length} 个`))));
  add(page, sightChips(s.id, x => `#/practice/words?s=${x.id}`), speedSeg());
  const card = h('div', { class: 'card', style: 'margin-top:14px;padding:6px 16px' });
  s.words.forEach(w => {
    const res = h('div', { class: 'res', hidden: true });
    const btn = h('button', { class: 'btn rec sm', 'aria-label': '跟读 ' + w.en }, icon('mic'), h('span', { class: 'l' }, '跟读'));
    let rec = null;
    btn.addEventListener('click', async () => {
      if (rec && rec.active) { btn.disabled = true; const r = await rec.stop(); btn.disabled = false; btn.classList.remove('on'); setBtnLabel(btn, '跟读'); showRes(r); return; }
      res.hidden = false; res.textContent = '正在听，说完再点一次';
      rec = new Recorder({ onText: t => { res.textContent = '听到：' + t; } });
      try { await rec.start(); btn.classList.add('on'); setBtnLabel(btn, '停止'); }
      catch (e) { res.textContent = e.message; res.className = 'res bad'; rec = null; }
    });
    function showRes(r) {
      res.innerHTML = '';
      if (r.url) res.append(h('audio', { controls: true, src: r.url }));
      if (!r.recognized) { res.append(h('span', { class: 'muted' }, '这台设备不支持自动评价，可以回放自己听')); return; }
      const target = normWord(w.en.split('/')[0]).join(' '), got = normWord(r.transcript).join(' ');
      const ok = got && (got === target || got.includes(target));
      res.append(h('span', { class: ok ? 'ok' : 'bad' }, ok ? '一致' : '不一致', '，识别为：', h('span', { lang: 'en' }, r.transcript || '（没听清）')));
    }
    const wb = h('button', { class: 'w', 'aria-label': '朗读 ' + w.en }, h('b', { lang: 'en' }, w.en), h('span', null, w.zh, w.hint ? ` · ${w.hint}` : ''));
    wb.addEventListener('click', () => speak(w.en, null));
    card.appendChild(h('div', { class: 'word' }, wb, speakBtn('朗读', () => w.en), btn, res));
  });
  add(page, card);
}

/* ---------- 口译 ---------- */
function practiceInterp(page, q) {
  const s = sightById(q.s) || sightById(store.get('lastSight', 'gugong')) || DATA.sights[0];
  store.set('lastSight', s.id);
  const dir = q.d === 'en2zh' ? 'en2zh' : 'zh2en';
  add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '口译'), h('div', { class: 'sub' }, `${s.name} · 中译英 ${s.interp.zh2en.length} 句 · 英译中 ${s.interp.en2zh.length} 句`))));
  add(page, sightChips(s.id, x => `#/practice/interp?s=${x.id}&d=${dir}`));
  add(page, h('div', { class: 'seg', style: 'margin:14px 0 6px' },
    h('button', { class: dir === 'zh2en' ? 'on' : '', onclick: () => { location.hash = `#/practice/interp?s=${s.id}&d=zh2en`; } }, '中译英'),
    h('button', { class: dir === 'en2zh' ? 'on' : '', onclick: () => { location.hash = `#/practice/interp?s=${s.id}&d=en2zh`; } }, '英译中')), speedSeg());
  add(page, h('p', { class: 'sub', style: 'margin:14px 4px 10px' }, dir === 'zh2en' ? '看中文，用英语说出来，录音后看参考英文。' : '先听英文，用中文说出来，录音后看参考中文。'));
  s.interp[dir].forEach((it, k) => {
    const refBox = h('div', { hidden: true });
    if (dir === 'zh2en') {
      refBox.append(h('div', { class: 'sub', style: 'margin-top:10px' }, '参考英文'), h('p', { class: 'en-text', lang: 'en' }, tx(it.en)), h('div', { class: 'acts' }, speakBtn('朗读参考英文', () => it.en)));
      const rp = recPanel({ onResult: (r, el) => { refBox.hidden = false; if (r.recognized && r.transcript) el.append(h('div', { class: 'result' }, h('div', { class: 'score' }, h('span', { class: 'tag red' }, `说对 ${align(it.en, r.transcript).correct} / 共 ${align(it.en, r.transcript).total} 个词`)), diffView(align(it.en, r.transcript)))); } });
      add(page, h('div', { class: 'para' }, h('div', { class: 'meta' }, h('span', { class: 'tag red' }, `第 ${k + 1} 句`)), h('p', { class: 'zh' }, tx(it.zh)),
        h('div', { class: 'acts' }, rp.button, h('button', { class: 'btn sm', onclick: () => { refBox.hidden = !refBox.hidden; } }, '看参考英文')), rp.el, refBox));
    } else {
      const enBox = h('p', { class: 'en-text', lang: 'en', hidden: true }, tx(it.en));
      refBox.append(h('div', { class: 'sub', style: 'margin-top:10px' }, '参考中文'), h('p', { class: 'zh' }, tx(it.zh)));
      const rp = recPanel({ lang: 'zh-CN', onResult: (r, el) => { refBox.hidden = false; enBox.hidden = false; if (r.recognized && r.transcript) el.append(h('div', { class: 'info' }, '你说的：' + r.transcript)); } });
      add(page, h('div', { class: 'para' }, h('div', { class: 'meta' }, h('span', { class: 'tag red' }, `第 ${k + 1} 句`)), enBox,
        h('div', { class: 'acts' }, speakBtn('朗读英文', () => it.en, 'btn primary sm'), rp.button,
          h('button', { class: 'btn sm', onclick: () => { enBox.hidden = !enBox.hidden; } }, '显示英文'),
          h('button', { class: 'btn sm', onclick: () => { refBox.hidden = !refBox.hidden; } }, '看参考中文')), rp.el, refBox));
    }
  });
}

/* ================================================================ 错题 */
let misFilter = '全部', misView = 'list';
function renderMistakes(page, q) {
  if (q.review === '1' && misView === 'list') { misView = 'review'; history.replaceState(null, '', location.pathname + location.search + '#/mistakes'); }
  const act = activeMistakes(), due = dueMistakes(), mastered = Object.values(S.mistakes).filter(m => m.mastered);
  add(page, h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '错题'), h('div', { class: 'sub' }, `今天到期 ${due.length} · 正在复习 ${act.length} · 已掌握 ${mastered.length}`)),
    h('button', { class: 'btn primary sm', onclick: () => { misView = 'add'; route(true); } }, '+ 添加')));
  if (misView === 'add') return mistakeForm(page);
  const filt = list => misFilter === '全部' ? list : list.filter(m => m.subject === misFilter);
  add(page, h('div', { class: 'chips scroll', style: 'margin-bottom:12px' }, ['全部', ...SUBJECTS].map(sub => h('button', { class: 'chip' + (misFilter === sub ? ' on' : ''), onclick: () => { misFilter = sub; route(true); } }, sub))));
  if (misView === 'review') return mistakeReview(page, filt(due));
  const tabs = h('div', { class: 'seg', style: 'margin-bottom:14px' },
    h('button', { class: misView === 'list' ? 'on' : '', onclick: () => { misView = 'list'; route(true); } }, '正在复习'),
    h('button', { class: misView === 'mastered' ? 'on' : '', onclick: () => { misView = 'mastered'; route(true); } }, `已掌握 ${mastered.length}`));
  add(page, tabs);
  if (misView === 'mastered') {
    const list = filt(mastered);
    if (!list.length) add(page, emptyCard('还没有掌握的错题。连续答对 3 次就会出现在这里。'));
    list.forEach(m => page.appendChild(mistakeItem(m, true)));
    return;
  }
  const fd = filt(due);
  if (fd.length) add(page, h('button', { class: 'btn primary block', style: 'margin-bottom:14px;min-height:52px', onclick: () => { misView = 'review'; route(true); } }, `开始复习今天到期的 ${fd.length} 道`));
  const list = filt(act).sort((a, b) => a.next_review.localeCompare(b.next_review));
  if (!list.length) add(page, emptyCard(act.length ? '这个科目没有错题。' : '还没有错题。问答卡点「不会」会自动加进来，也可以点右上角手动添加。'));
  else if (!fd.length) add(page, h('p', { class: 'sub', style: 'margin:0 4px 12px' }, '今天没有到期的错题，休息一下。'));
  list.forEach(m => page.appendChild(mistakeItem(m, false)));
}
function emptyCard(text) { return h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { html: ART_EMPTY }), h('p', null, text))); }
function dueLabel(m) {
  const d = diffDays(today(), m.next_review);
  return d < 0 ? ['tag red', `过期 ${-d} 天`] : d === 0 ? ['tag red', '今天到期'] : ['tag', `${d} 天后复习`];
}
function mistakeItem(m, isMastered) {
  const acts = h('div', { class: 'acts', style: 'margin-top:6px' });
  const fill = () => {
    acts.innerHTML = '';
    if (isMastered) acts.append(h('button', { class: 'btn ghost sm', onclick: () => { Object.assign(m, { mastered: false, correct_streak: 0, interval_step: 0, next_review: addDays(today(), 1) }); saveMistake(m); route(true); } }, '重新复习'));
    acts.append(h('button', { class: 'btn ghost sm', onclick: () => {
      acts.innerHTML = '';
      acts.append(h('div', { class: 'confirm', style: 'width:100%' }, h('span', { class: 'grow' }, '删除这道错题？'),
        h('button', { class: 'btn danger sm', onclick: () => { deleteMistake(m.id); toast('已删除'); route(true); } }, '删除'),
        h('button', { class: 'btn sm', onclick: fill }, '取消')));
    } }, '删除'));
  };
  fill();
  const [dc, dl] = dueLabel(m);
  return h('div', { class: 'mis' },
    h('div', { class: 'row' }, h('span', { class: 'tag gold' }, m.subject), isMastered ? h('span', { class: 'tag green' }, '已掌握') : h('span', { class: dc }, dl),
      h('span', { class: 'grow' }), h('span', { class: 'dots', 'aria-label': `连续答对 ${m.correct_streak} 次` }, [0, 1, 2].map(k => h('i', { class: k < m.correct_streak ? 'on' : '' })))),
    h('div', { class: 'q' }, tx(m.question)), acts);
}
function mistakeForm(page) {
  let subject = misFilter !== '全部' ? misFilter : '全国导游基础知识';
  const chips = h('div', { class: 'chips' });
  const drawChips = () => { chips.innerHTML = ''; SUBJECTS.forEach(sub => chips.appendChild(h('button', { type: 'button', class: 'chip' + (sub === subject ? ' on' : ''), onclick: () => { subject = sub; drawChips(); } }, sub))); };
  drawChips();
  const qI = h('textarea', { maxlength: 4000, placeholder: '把题目抄在这里', 'aria-label': '题目' });
  const aI = h('textarea', { maxlength: 4000, placeholder: '正确答案', 'aria-label': '正确答案', style: 'min-height:72px' });
  const nI = h('textarea', { maxlength: 4000, placeholder: '比如：把 30 日记成了 15 日', 'aria-label': '为什么错', style: 'min-height:72px' });
  const err = h('div', { class: 'err' });
  add(page, h('form', { class: 'card', onsubmit: e => {
    e.preventDefault();
    if (!qI.value.trim()) { err.textContent = '题目不能为空'; qI.focus(); return; }
    saveMistake(newMistake({ source: 'manual', subject, question: qI.value.trim(), answer: aI.value.trim(), note: nI.value.trim() }));
    misView = 'list'; document.activeElement && document.activeElement.blur(); toast('已加入错题，明天复习'); route(true);
  } },
  h('h2', null, '添加错题'),
  h('label', { class: 'f' }, '科目'), chips,
  h('label', { class: 'f' }, '题目'), qI,
  h('label', { class: 'f' }, '正确答案'), aI,
  h('label', { class: 'f' }, '为什么错'), nI, err,
  h('div', { class: 'row', style: 'margin-top:16px;justify-content:flex-end' }, h('button', { type: 'button', class: 'btn', onclick: () => { misView = 'list'; route(true); } }, '取消'), h('button', { type: 'submit', class: 'btn primary' }, '保存'))));
  setTimeout(() => qI.focus({ preventScroll: true }), 50);
}
function mistakeReview(page, list) {
  const done = { n: 0, ok: 0 };
  const holder = h('div');
  add(page, holder);
  let queue = list.slice();
  const next = () => {
    holder.innerHTML = '';
    if (!queue.length) {
      add(holder, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { html: done.n ? ART_DONE : ART_EMPTY }),
        h('p', { style: 'color:var(--fg);font-weight:600;font-size:18px' }, done.n ? '今天的错题复习完了' : '今天没有到期的错题'),
        done.n ? h('p', null, `复习 ${done.n} 道，答对 ${done.ok} 道。`) : h('p', null, '休息一下，明天再来。')),
        h('button', { class: 'btn block', onclick: () => { misView = 'list'; route(true); } }, '返回错题列表')));
      return;
    }
    const m = queue[0];
    const ans = h('div', { hidden: true },
      m.answer ? h('div', { class: 'a' }, h('div', { class: 'sub' }, '正确答案'), tx(m.answer)) : null,
      m.note ? h('div', { class: 'a' }, h('div', { class: 'sub' }, m.source === 'card' ? '来源' : '为什么错'), tx(m.note)) : null);
    const judge = h('div', { class: 'judge', hidden: true },
      h('button', { class: 'btn rec', onclick: () => { reviewMistake(m, false); done.n++; queue.shift(); next(); } }, '答错'),
      h('button', { class: 'btn green', onclick: () => { reviewMistake(m, true); done.n++; done.ok++; queue.shift(); if (m.mastered) toast('连续答对 3 次，已掌握'); next(); } }, '答对'));
    const show = h('button', { class: 'btn primary block', style: 'margin-top:12px' }, '看答案');
    show.addEventListener('click', () => { ans.hidden = false; judge.hidden = false; show.hidden = true; });
    const card = m.card_id ? DATA.parts.flatMap(p => partCards(p)).find(c => c.id === m.card_id) : null;
    add(holder, h('div', { class: 'qa-card review' },
      h('div', { class: 'row' }, h('span', { class: 'tag red' }, `还剩 ${queue.length} 道`), h('span', { class: 'tag gold' }, m.subject), h('span', { class: 'grow' }),
        h('span', { class: 'dots' }, [0, 1, 2].map(k => h('i', { class: k < m.correct_streak ? 'on' : '' })))),
      h('div', { class: 'q' }, tx(m.question)),
      card ? h('div', { class: 'acts' }, speakBtn('朗读英文问题', () => card.qen)) : null,
      show, ans, judge));
  };
  next();
  add(page, h('button', { class: 'btn ghost block', style: 'margin-top:6px', onclick: () => { misView = 'list'; route(true); } }, '结束复习'));
}

/* ================================================================ 计划 */
async function loadPages() {
  if (PAGES) return PAGES;
  const res = await fetch('pages.json?v=' + VER);
  PAGES = await res.json();
  return PAGES;
}
function renderPlan(page, id) {
  if (!PAGES) {
    add(page, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, '正在加载计划…'))));
    loadPages().then(() => route(true)).catch(() => { page.innerHTML = ''; add(page, emptyCard('计划没有加载出来，联网后再打开。')); });
    return;
  }
  const byId = Object.fromEntries(PAGES.map(p => [p.id, p]));
  const p = id && byId[id];
  if (!p) {
    add(page, h('div', { class: 'head' }, h('h1', { class: 'title' }, '计划'), h('button', { class: 'icon-btn', 'aria-label': '设置', onclick: openSettings, html: I.gear })));
    const m = today().slice(0, 7);
    const cur = PAGES.find(x => x.id === 'm' + m.slice(5) && m.startsWith('2027'));
    if (cur) add(page, h('a', { class: 'card soft row', href: '#/plan/' + cur.id, style: 'text-decoration:none;color:var(--fg)' }, h('span', { class: 'grow' }, h('b', null, '本月：' + cur.title), h('div', { class: 'sub' }, '这个月的资料和产出')), h('span', { class: 'btn primary sm' }, '打开')));
    let grp = null, box = null;
    PAGES.filter(x => !x.hidden).forEach(x => {
      if (x.group !== grp) { grp = x.group; add(page, h('div', { class: 'sec-title' }, h('span', null, grp))); box = h('div', { class: 'card plan-list', style: 'padding:4px 16px' }); page.appendChild(box); }
      box.appendChild(h('a', { href: '#/plan/' + x.id }, x.title));
    });
    add(page, h('p', { class: 'sub', style: 'margin:16px 4px' }, '这里的勾选只记在这台设备上。'));
    return;
  }
  const parent = p.parent ? byId[p.parent] : null;
  add(page, backLink(parent ? '#/plan/' + parent.id : '#/plan', parent ? parent.title : '计划'));
  const doc = h('article', { class: 'doc' });
  if (p.txt !== undefined) add(doc, h('h1', null, p.title), h('div', { class: 'raw' }, tx(p.txt)));
  else doc.innerHTML = window.marked ? marked.parse(p.md, { gfm: true }) : '<pre></pre>';
  if (!window.marked && p.txt === undefined) doc.querySelector('pre').textContent = p.md;
  doc.querySelectorAll('table').forEach(t => { const w = h('div', { class: 'tbl' }); t.parentNode.insertBefore(w, t); w.appendChild(t); });
  const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT); const hits = [];
  while (walker.nextNode()) if (walker.currentNode.nodeValue.includes('待核对') && !walker.currentNode.parentNode.closest('mark')) hits.push(walker.currentNode);
  hits.forEach(n => n.replaceWith(tx(n.nodeValue)));
  doc.querySelectorAll('a[href^="http"]').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  doc.querySelectorAll('a[href^="files/"]').forEach(a => { a.target = '_blank'; });
  doc.querySelectorAll('a[href^="#plan/"]').forEach(a => { a.setAttribute('href', '#/' + a.getAttribute('href').slice(1)); });
  doc.querySelectorAll('input[type=checkbox]').forEach((cb, i) => {
    const key = `ck:${p.id}:${i}`, ck = store.get('planChecks', {});
    cb.disabled = false; cb.checked = !!ck[key];
    const li = cb.closest('li'); if (li) li.classList.toggle('done', cb.checked);
    cb.setAttribute('aria-label', '标记完成');
    cb.addEventListener('change', () => { const c = store.get('planChecks', {}); if (cb.checked) c[key] = 1; else delete c[key]; store.set('planChecks', c); if (li) li.classList.toggle('done', cb.checked); });
  });
  add(page, doc);
  const list = p.hidden ? PAGES.filter(x => x.hidden && x.parent === p.parent) : PAGES.filter(x => !x.hidden);
  const k = list.indexOf(p), prev = list[k - 1], next = list[k + 1];
  add(page, h('div', { class: 'pager' },
    prev ? h('a', { href: '#/plan/' + prev.id }, h('span', null, '上一页'), prev.title) : h('span'),
    next ? h('a', { class: 'next', href: '#/plan/' + next.id }, h('span', null, '下一页'), next.title) : null));
}

/* ================================================================ 启动 */
async function boot() {
  try {
    const res = await fetch('data.json?v=' + VER);
    DATA = await res.json();
  } catch (e) {
    $('#view').innerHTML = '<div class="page"><div class="card"><div class="empty"><p>数据没有加载出来，联网后刷新一下。</p></div></div></div>';
    return;
  }
  route();
  updatePill();
  if (S.code) pull();
  setInterval(() => { if (S.queue.length && canSync()) flush(); }, 30000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
}
boot();
