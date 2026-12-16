/* 北京英文导游备考：每日任务、练习、错题、计划。纯静态，数据来自 data.json 和 p/<编号>.json，同步走 Supabase RPC。 */
'use strict';
const VER = '78edf65158';
const SB_URL = 'https://qyhvniifdojjmnasxfsc.supabase.co';
const SB_KEY = 'sb_publishable_0WUaDrPtL8upu9JTxLmEDg_J52NNtSD';
const SUBJECTS = ['政策与法律法规', '导游业务', '全国导游基础知识', '地方导游基础知识', '面试'];
const INTERVALS = [1, 3, 7, 15, 30, 60]; // 记忆曲线：错题和卡片答对后隔这么多天再复习，答错从头开始
const SRS_CAP = { qa: 20, num: 15 };      // 每天最多复习的卡片数，超出的顺延到第二天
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
const LINE = 'fill="none" stroke="var(--fg)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
const SPARK = (x, y, r) => `<path d="M${x} ${y - r}l${r * .3} ${r * .7} ${r * .7} ${r * .3}-${r * .7} ${r * .3}-${r * .3} ${r * .7}-${r * .3}-${r * .7}-${r * .7}-${r * .3} ${r * .7}-${r * .3}z" fill="var(--accent)"/>`;
/* 天坛线条 + 黄太阳 */
const ART_DONE = `<svg viewBox="0 0 120 100" aria-hidden="true"><circle cx="94" cy="22" r="10" fill="var(--accent)"/>${SPARK(20, 26, 7)}${SPARK(104, 56, 5)}<g ${LINE}><path d="M60 12v6"/><path d="M42 30Q60 17 78 30Z"/><path d="M47 30v8h26v-8"/><path d="M35 46Q60 31 85 46Z"/><path d="M41 46v8h38v-8"/><path d="M29 62Q60 45 91 62Z"/><path d="M35 62v16h50V62"/><path d="M55 78v-9h10v9"/><path d="M18 84h84"/></g></svg>`;
/* 小云朵 */
const ART_EMPTY = `<svg viewBox="0 0 120 90" aria-hidden="true">${SPARK(92, 20, 6)}<g ${LINE}><path d="M32 64c-10 0-13-13-3-16 0-12 16-15 22-5 6-10 23-8 24 4 11-1 15 14 4 17z"/><path d="M48.5 57c2 1.8 6 1.8 8 0"/></g><circle cx="45" cy="51" r="2.4" fill="var(--fg)"/><circle cx="60" cy="51" r="2.4" fill="var(--fg)"/><circle cx="40" cy="57" r="3.2" fill="var(--accent)"/><circle cx="65" cy="57" r="3.2" fill="var(--accent)"/></svg>`;
/* 日历 + 黄勾 */
const ART_START = `<svg viewBox="0 0 120 90" aria-hidden="true"><circle cx="60" cy="54" r="13" fill="var(--accent)"/><g ${LINE}><rect x="26" y="18" width="68" height="60" rx="12"/><path d="M26 34h68M44 12v12M76 12v12"/><path d="M54 54l4.5 4.5 8-8.5"/></g>${SPARK(100, 18, 6)}</svg>`;
/* 今天主卡右下角：举小旗的导游小人 */
const ART_GUIDE = `<svg viewBox="0 0 110 110" aria-hidden="true"><path d="M74 16l24 8-24 8z" fill="var(--surface)" stroke="var(--hero-ink)" stroke-width="2.4" stroke-linejoin="round"/><g fill="none" stroke="var(--hero-ink)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M74 14v74"/><circle cx="48" cy="42" r="12"/><path d="M35 35c2-10 24-12 26 0M33 35h30"/><path d="M44 47c2.4 2 5.6 2 8 0"/><path d="M48 54v24M48 78l-9 16M48 78l9 16M48 61l-13 9M48 61l24-6"/><path d="M28 98h58"/></g><circle cx="44" cy="41" r="1.8" fill="var(--hero-ink)"/><circle cx="52.5" cy="41" r="1.8" fill="var(--hero-ink)"/></svg>`;
const CHEERS = ['今天的份做完了，好好休息一下。', '一步一步来，今天又往前走了一点。', '做完了，比昨天的自己更熟一些。', '坚持本身就很了不起，明天见。', '今天完成，给自己一点掌声。'];

/* ================================================================ 状态 */
let DATA = null, PAGES = null;
const S = {
  code: store.get('code', null),            // 资料钥匙：登录时用自己的密码解开，用来解密题库和资料
  tok: store.get('tok', null),              // 登录令牌：同步数据时带上，云端按它认出是哪个账号
  user: store.get('user', null),            // 当前账号的用户名
  admin: store.get('admin', false),         // 是否管理员（能开账号）
  checkins: store.get('checkins', {}),       // {day: {itemId: true/false}}
  mistakes: store.get('mistakes', {}),       // {id: 错题}
  cards: store.get('cards', {}),             // {cardId: 'know'|'dontknow'}
  srs: store.get('srs', {}),                 // 卡片复习进度 {cardId: {s: 连续答对档数 0–6, d: 下次复习日, l: 上次复习日}}
  queue: store.get('queue', []),             // 待同步操作
  flags: store.get('flags', {}),             // 跳过/补做标记 {"skip:day:id":1, "makeup:day:id":1}
  rate: store.get('rate', 0.85),
  offline: false, missingFns: {}, lastSync: store.get('lastSync', null),
};
const saveState = () => { store.set('checkins', S.checkins); store.set('mistakes', S.mistakes); store.set('cards', S.cards); store.set('srs', S.srs); store.set('queue', S.queue); store.set('flags', S.flags); };

/* ================================================================ 本机文件缓存
 * 内容不会变的文件（地址带版本号 ?v= 或校验值 ?h=）下载一次就存进 IndexedDB，之后直接从手机里读。
 * 不依赖离线缓存（有的手机浏览器不支持或会清掉），国内访问 GitHub 慢时也不用每次等网络。
 * 换版本后旧版本的 data/pages/dict 在启动时删掉，资料文件按校验值存，内容不变就一直复用。 */
const IDBC = (() => {
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('guide-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('f');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  // 有的浏览器（无痕模式、套壳浏览器）打开数据库既不成功也不报错：最多等 1.5 秒，当作没有缓存
  const timeout = p => Promise.race([p, new Promise(res => setTimeout(() => res(undefined), 1500))]);
  const req = (mode, fn) => timeout(db().then(d => new Promise(res => { try { const q = fn(d.transaction('f', mode).objectStore('f')); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch (e) { res(undefined); } })).catch(() => undefined));
  return {
    get: k => req('readonly', s => s.get(k)),
    put: (k, v) => req('readwrite', s => s.put(v, k)),
    keys: () => req('readonly', s => s.getAllKeys()),
    del: k => req('readwrite', s => s.delete(k))
  };
})();
/** 取一个内容不变的文件：手机里有就直接用，没有就下载并存起来。返回 ArrayBuffer；网络错误抛 offline，文件不存在抛 missing */
async function cachedBuf(url, tmo) { // tmo：最多等多少毫秒，网络卡住时不一直挂着
  const hit = window.indexedDB ? await IDBC.get(url) : undefined;
  if (hit) return hit;
  const ctl = tmo && window.AbortController ? new AbortController() : null;
  const tm = ctl ? setTimeout(() => ctl.abort(), tmo) : 0;
  let res, buf;
  try {
    try { res = await fetch(url, ctl ? { signal: ctl.signal } : undefined); } catch (e) { throw new Error(ctl && ctl.signal.aborted ? 'slow' : 'offline'); }
    if (!res.ok) throw new Error('missing');
    try { buf = await res.arrayBuffer(); } catch (e) { throw new Error(ctl && ctl.signal.aborted ? 'slow' : 'offline'); }
  } finally { clearTimeout(tm); }
  if (window.indexedDB) IDBC.put(url, buf);
  return buf;
}
const cachedJson = async url => JSON.parse(new TextDecoder().decode(await cachedBuf(url)));
function cleanOldCache() {
  if (!window.indexedDB) return;
  IDBC.keys().then(ks => (ks || []).forEach(k => { if (/^((data|pages|dict)\.json|bank\.enc|docs\/k\.json|p\/[^?]+\.json)\?v=/.test(k) && !k.endsWith('v=' + VER)) IDBC.del(k); }));
}

/* ================================================================ 同步 */
class RpcError extends Error { constructor(kind, msg, status) { super(msg); this.kind = kind; this.status = status; } }
async function rpc(fn, args, code) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 10000);
  let res;
  try {
    res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST', signal: ctl.signal,
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: code === false ? undefined : (code || S.tok), ...args }) // 登录时不带令牌
    });
  } catch (e) { throw new RpcError('network', '网络不通'); } finally { clearTimeout(tm); }
  const text = await res.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { }
  if (res.ok) return body;
  const msg = (body && (body.message || body.hint)) || text || String(res.status);
  if (/bad code/.test(msg)) throw new RpcError('badcode', msg, res.status);
  if (/bad login|locked|bad old password|password length|bad username|user exists|no user|not admin|cannot delete self/.test(msg)) throw new RpcError(msg.match(/bad login|locked|bad old password|password length|bad username|user exists|no user|not admin|cannot delete self/)[0], msg, res.status);
  if (res.status === 404 || (body && body.code === 'PGRST202')) throw new RpcError('missing', msg, res.status);
  if (res.status >= 500 || res.status === 429 || res.status === 0) throw new RpcError('network', msg, res.status);
  throw new RpcError('invalid', msg, res.status);
}
const canSync = () => !!S.tok;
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
/** 旧的整表同步：云端还没有 exam_sync 函数时用 */
async function pullFull() {
  let changed = false;
  try {
    const rows = await rpc('exam_get_checkins', { p_from: '2026-12-01', p_to: '2027-12-31' });
    const map = {};
    for (const r of rows || []) (map[r.day] = map[r.day] || {})[r.item_id] = !!r.done;
    for (const op of S.queue) if (op.fn === 'exam_set_checkin') (map[op.args.p_day] = map[op.args.p_day] || {})[op.args.p_item] = op.args.p_done;
    S.checkins = map; changed = true; S.offline = false;
  } catch (e) {
    if (e.kind === 'badcode') { logout(true); return false; }
    S.offline = true;
  }
  try {
    const rows = await rpc('exam_get_card_status', {});
    const map = {};
    for (const r of rows || []) map[r.card_id] = r.status;
    for (const op of S.queue) if (op.fn === 'exam_set_card_status') map[op.args.p_card_id] = op.args.p_status;
    S.cards = map; changed = true;
  } catch (e) { if (e.kind === 'missing') S.missingFns.exam_get_card_status = true; else if (e.kind === 'network') S.offline = true; }
  try {
    const rows = await rpc('exam_get_srs', {});
    const map = {};
    for (const r of rows || []) map[r.card_id] = { s: r.step, d: r.due, l: r.last_day };
    for (const op of S.queue) if (op.fn === 'exam_set_srs') map[op.args.p_card_id] = { s: op.args.p_step, d: op.args.p_due, l: op.args.p_last };
    for (const [cid, o] of Object.entries(S.srs)) if (map[cid] && o.s0 != null && o.l === map[cid].l) map[cid].s0 = o.s0;
    S.srs = map; changed = true; delete S.missingFns.exam_get_srs;
    srsMigrate();
  } catch (e) { if (e.kind === 'missing') S.missingFns.exam_get_srs = true; else if (e.kind === 'network') S.offline = true; }
  return changed;
}
async function pull() {
  if (!canSync()) return;
  await flush();
  let changed = false;
  // 只取上次同步之后变了的打卡、卡片状态、复习进度；第一次（或换了账号）取全部
  try {
    const since = store.get('syncAt', null);
    const r = await rpc('exam_sync', { p_since: since });
    if (!since) { S.checkins = {}; S.cards = {}; S.srs = {}; }
    for (const x of r.checkins) (S.checkins[x.d] = S.checkins[x.d] || {})[x.i] = !!x.v;
    for (const x of r.cards) S.cards[x.c] = x.v;
    for (const x of r.srs) { const o = S.srs[x.c]; S.srs[x.c] = { s: x.s, d: x.d, l: x.l }; if (o && o.s0 != null && o.l === x.l) S.srs[x.c].s0 = o.s0; }
    for (const op of S.queue) { // 还没传上去的改动以本机为准
      if (op.fn === 'exam_set_checkin') (S.checkins[op.args.p_day] = S.checkins[op.args.p_day] || {})[op.args.p_item] = op.args.p_done;
      else if (op.fn === 'exam_set_card_status') S.cards[op.args.p_card_id] = op.args.p_status;
      else if (op.fn === 'exam_set_srs') S.srs[op.args.p_card_id] = { s: op.args.p_step, d: op.args.p_due, l: op.args.p_last };
    }
    store.set('syncAt', new Date(new Date(r.now).getTime() - 10000).toISOString()); // 往前留 10 秒，避免漏掉同一时刻写入的记录
    if (!since || r.checkins.length || r.cards.length || r.srs.length) changed = true;
    S.offline = false; delete S.missingFns.exam_sync;
    srsMigrate();
  } catch (e) {
    if (e.kind === 'badcode') { logout(true); return; }
    if (e.kind === 'missing') { S.missingFns.exam_sync = true; const c = await pullFull(); if (c === false) return; changed = changed || c; }
    else S.offline = true;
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
  if (!bad && S.tok) rpc('exam_logout', {}).catch(() => { });
  S.code = null; S.tok = null; S.admin = false;
  ['code', 'tok', 'admin', 'docKey', 'bankKey', 'syncAt'].forEach(k => store.set(k, null));
  closeSheet();
  if (bad) toast('登录已失效，请重新登录');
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
  S.cards[cid] = status;
  srsSet(cid, status === 'know'); // 标「会」进入下一档，标「不会」从头开始
  saveState();
  if (canSync()) enqueue('exam_set_card_status', { p_card_id: cid, p_status: status }, `c:${cid}`);
}
/* ---------- 卡片记忆曲线 ----------
 * 问答卡、数字卡每标一次「会」，下次复习往后推一档（1、3、7、15、30、60 天），标「不会」明天再来。
 * 同一天里重复标只算一次升档，避免一天里连点几次就跳到很久以后。 */
function srsSet(cid, ok) {
  const t = today(), o = S.srs[cid] || { s: 0 };
  const base = o.l === t ? (o.s0 != null ? o.s0 : o.s) : o.s; // 今天已经标过：按今天之前的档位重新算
  const s = ok ? Math.min(6, base + 1) : 0;
  S.srs[cid] = { s, d: addDays(t, ok ? INTERVALS[s - 1] : 1), l: t, s0: base };
  if (canSync()) enqueue('exam_set_srs', { p_card_id: cid, p_step: s, p_due: S.srs[cid].d, p_last: t }, `s:${cid}`);
}
/** 以前只标过「会/不会」、还没有复习进度的卡：补上进度（不会的今天复习，会的 3 天后） */
function srsMigrate() {
  const t = today(); let n = 0;
  for (const [cid, st] of Object.entries(S.cards)) {
    if (S.srs[cid]) continue;
    S.srs[cid] = st === 'know' ? { s: 1, d: addDays(t, 3), l: null } : { s: 0, d: t, l: null };
    if (canSync()) enqueue('exam_set_srs', { p_card_id: cid, p_step: S.srs[cid].s, p_due: S.srs[cid].d, p_last: null }, `s:${cid}`);
    n++;
  }
  if (n) saveState();
}
/** 今天该复习的卡片编号：到期最早的排前面，每天最多 SRS_CAP 张；今天已经复习过的不算 */
function srsDue(kind) {
  const t = today();
  const ids = Object.entries(S.srs).filter(([cid, o]) => (kind === 'num') === cid.startsWith('num:') && o.d <= t && o.l !== t)
    .sort((a, b) => a[1].d < b[1].d ? -1 : a[1].d > b[1].d ? 1 : 0).map(([cid]) => cid);
  return { ids: ids.slice(0, SRS_CAP[kind]), total: ids.length };
}
window.srsDue = srsDue;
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
    m.correct_streak = Math.min(6, (m.correct_streak || 0) + 1);
    if (m.correct_streak >= 6) { m.mastered = true; m.interval_step = 6; } // 60 天后还答对才算掌握
    else { m.interval_step = m.correct_streak; m.next_review = addDays(today(), INTERVALS[m.interval_step]); }
  } else {
    m.correct_streak = 0; m.interval_step = 0; m.next_review = addDays(today(), 1);
  }
  saveMistake(m);
}
const activeMistakes = () => Object.values(S.mistakes).filter(m => !m.mastered);
const dueMistakes = () => activeMistakes().filter(m => m.next_review <= today());

/* ================================================================ 语音：朗读 */
const TTS = !!window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined';
let speakingBtn = null;
function pickVoice(lang) {
  const vs = speechSynthesis.getVoices();
  const want = lang.toLowerCase().replace('_', '-');
  return vs.find(v => v.lang.toLowerCase().replace('_', '-') === want && /samantha|ava|allison|alex|google us/i.test(v.name))
    || vs.find(v => v.lang.toLowerCase().replace('_', '-') === want) || vs.find(v => v.lang.toLowerCase().startsWith(want.slice(0, 2))) || null;
}
if (TTS) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }
/* ---------- 录好的朗读音频：手机没有系统朗读（小米自带浏览器等，或有接口但没装语音）时用 ----------
 * 音频由 build_tts.py 用微软神经语音 Ava / 晓晓按句生成，放在 tts/<哈希>.mp3；哈希算法和 build_tts.py 的 cyrb53/key 一致。
 * 单个词（没有空格）先转小写再算，所以点词朗读不分大小写。朗读速度用播放速度实现。 */
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
function ttsKey(lang, t) {
  t = t.trim().replace(/\s+/g, ' ');
  if (lang.startsWith('en') && t.indexOf(' ') < 0) t = t.toLowerCase();
  return cyrb53(lang + '|' + t).toString(36);
}
const AUD = typeof Audio !== 'undefined' ? new Audio() : null;
/** 用录好的音频还是系统朗读：没有朗读接口，或者有接口但一个声音都没有 */
const useClips = () => !!AUD && (!TTS || speechSynthesis.getVoices().length === 0);
/* ---------- 跟读高亮：朗读时高亮正在读的词，并让它停在屏幕中间偏上 ----------
 * 有显示英文的元素时，按句拆成多个 utterance 依次读（每句开始时读取当前语速，改速后下一句生效）；
 * 每句里用 onboundary 的 charIndex 定位单词。开读 1.5 秒内一次 boundary 都没有（iOS 部分声音），改为整句高亮。 */
let rd = null;            // 当前朗读会话
let userScrollAt = 0;     // 最近一次手动滚动时间，3 秒内不抢滚动
['touchmove', 'wheel', 'keydown'].forEach(ev => window.addEventListener(ev, () => { userScrollAt = Date.now(); }, { passive: true }));
/** 把元素里的英文按单词包成 span，记下每个 span 在元素文字里的起止位置（只包一次） */
function wrapWords(el) {
  if (el._rw) return el._rw;
  const spans = [], nodes = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let off = 0;
  for (const n of nodes) {
    const t = n.nodeValue, frag = document.createDocumentFragment();
    let last = 0, m; const re = /\S+/g;
    while ((m = re.exec(t))) {
      if (m.index > last) frag.appendChild(document.createTextNode(t.slice(last, m.index)));
      const sp = h('span', { class: 'rw' }, m[0]); sp._s = off + m.index; sp._e = off + m.index + m[0].length;
      spans.push(sp); frag.appendChild(sp); last = m.index + m[0].length;
    }
    if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
    off += t.length;
    n.replaceWith(frag);
  }
  return (el._rw = { spans, text: el.textContent });
}
/** 朗读文本里每个单词对应到页面上的哪些 span */
function mapWords(text, els) {
  const words = []; let m; const re = /\S+/g;
  while ((m = re.exec(text))) words.push({ s: m.index, e: m.index + m[0].length });
  const wraps = els.map(wrapWords);
  // 按字符位置对应：单个元素时在元素文字里找这段文本；多个元素（整篇跨段落）时依次在文本里找每个元素的文字
  const placed = []; let ok = true;
  if (els.length === 1 && wraps[0].text.indexOf(text) >= 0) {
    const base = wraps[0].text.indexOf(text);
    wraps[0].spans.forEach(sp => placed.push([sp, sp._s - base, sp._e - base]));
  } else {
    let cur = 0;
    for (const w of wraps) {
      const at = text.indexOf(w.text.trim(), cur), lead = w.text.length - w.text.trimStart().length;
      if (at < 0) { ok = false; break; }
      w.spans.forEach(sp => placed.push([sp, sp._s - lead + at, sp._e - lead + at]));
      cur = at + w.text.trim().length;
    }
  }
  if (!ok || !placed.length) return null;
  return words.map(w => placed.filter(([, s0, e0]) => s0 < w.e && e0 > w.s).map(x => x[0]));
}
function splitSentences(text) {
  const out = []; let m; const re = /[^.!?;]+(?:[.!?;]+["'’”)\]]*|$)\s*/g;
  while ((m = re.exec(text))) { if (!m[0].trim()) { if (re.lastIndex === m.index) re.lastIndex++; continue; } out.push({ s: m.index, t: m[0] }); }
  return out.length ? out : [{ s: 0, t: text }];
}
function clearReadHl() { document.querySelectorAll('.rw.on,.rw.sen').forEach(sp => sp.classList.remove('on', 'sen')); }
function followSpan(sp) {
  if (!sp || !sp.offsetParent || Date.now() - userScrollAt < 3000) return;
  const r = sp.getBoundingClientRect(), vh = window.innerHeight;
  // 只有离开屏幕中部（上 18% 到 62%）才滚，避免每个词都抖
  if (r.top >= vh * 0.18 && r.bottom <= vh * 0.62) return;
  window.scrollTo({ top: window.scrollY + r.top - vh * 0.38, behavior: 'smooth' });
}
function stopSpeak() {
  if (rd) { rd.dead = true; clearTimeout(rd.tm); rd = null; }
  if (TTS) speechSynthesis.cancel();
  if (AUD) AUD.pause();
  clearReadHl();
  if (speakingBtn) { speakingBtn.classList.remove('on'); setBtnLabel(speakingBtn, speakingBtn.dataset.label); speakingBtn = null; }
}
function setBtnLabel(btn, text) { const l = btn.querySelector('.l'); if (l) l.textContent = text; else btn.textContent = text; }
/**
 * speak(text, btn, lang, els)：els 是页面上显示这段英文的元素（一个或一组），给了就跟读高亮。
 */
function speak(text, btn, lang = 'en-US', els, done) {
  if (!TTS && !AUD) { toast('这台设备不支持朗读'); if (done) done(); return; }
  const same = speakingBtn && speakingBtn === btn;
  stopSpeak();
  if (same) return;
  if (btn) {
    btn.dataset.label = btn.dataset.label || (btn.querySelector('.l') || btn).textContent;
    speakingBtn = btn; btn.classList.add('on'); setBtnLabel(btn, '停止');
  }
  const finish = () => { if (speakingBtn === btn && btn) { btn.classList.remove('on'); setBtnLabel(btn, btn.dataset.label); speakingBtn = null; } clearReadHl(); rd = null; if (done) done(); };
  els = (els ? [].concat(els) : []).filter(Boolean);
  const map = els.length ? mapWords(text, els) : null;
  if (useClips()) { playClips(text, lang, map, finish); return; }
  const voice = pickVoice(lang);
  const mk = t => { const u = new SpeechSynthesisUtterance(t); u.lang = lang; u.rate = S.rate; if (voice) u.voice = voice; return u; };
  if (!map) {                                   // 页面上没有对应文字：整段读，不高亮
    const u = mk(text);
    u.onend = u.onerror = finish;
    speechSynthesis.speak(u);
    return;
  }
  const sess = rd = { dead: false, mode: 'word', gotBoundary: false, i: 0, sents: splitSentences(text) };
  const words = []; { let m; const re = /\S+/g; while ((m = re.exec(text))) words.push({ s: m.index, e: m.index + m[0].length }); }
  const light = (from, to, cls) => {
    clearReadHl();
    let first = null;
    words.forEach((w, k) => { if (w.e > from && w.s < to) (map[k] || []).forEach(sp => { sp.classList.add(cls); first = first || sp; }); });
    followSpan(first);
  };
  const next = () => {
    if (sess.dead) return;
    if (sess.i >= sess.sents.length) { finish(); return; }
    const sen = sess.sents[sess.i++];
    const u = mk(sen.t);
    u.onstart = () => {
      if (sess.dead) return;
      if (sess.mode === 'sentence') light(sen.s, sen.s + sen.t.length, 'sen');
      if (!sess.tm && !sess.gotBoundary) sess.tm = setTimeout(() => {
        if (!sess.dead && !sess.gotBoundary) { sess.mode = 'sentence'; const cur = sess.sents[sess.i - 1]; light(cur.s, cur.s + cur.t.length, 'sen'); }
      }, 1500);
    };
    u.onboundary = e => {
      if (sess.dead || (e.name && e.name !== 'word')) return;
      sess.gotBoundary = true; sess.mode = 'word';
      const at = sen.s + e.charIndex;
      light(at, at + Math.max(1, e.charLength || 1), 'on');
    };
    u.onend = () => { if (!sess.dead) next(); };
    u.onerror = e => { if (!sess.dead && e.error !== 'interrupted' && e.error !== 'canceled') finish(); };
    speechSynthesis.speak(u);
  };
  next();
}
/** 录好的音频按句依次播放；有页面文字时整句高亮。没录到的句子跳过，一句都没有时提示。 */
function playClips(text, lang, map, finish) {
  const sents = splitSentences(text).filter(x => x.t.trim());
  const words = []; { let m; const re = /\S+/g; while ((m = re.exec(text))) words.push({ s: m.index, e: m.index + m[0].length }); }
  const sess = rd = { dead: false, i: 0, miss: 0 };
  const light = (from, to) => {
    clearReadHl(); if (!map) return;
    let first = null;
    words.forEach((w, k) => { if (w.e > from && w.s < to) (map[k] || []).forEach(sp => { sp.classList.add('sen'); first = first || sp; }); });
    followSpan(first);
  };
  const next = () => {
    if (sess.dead) return;
    if (sess.i >= sents.length) { if (sess.miss === sents.length) toast('这段还没有录好的声音'); finish(); return; }
    const sen = sents[sess.i++];
    let moved = false;
    const go = miss => { if (moved || sess.dead) return; moved = true; if (miss) sess.miss++; next(); };
    AUD.onended = () => go(false);
    AUD.onerror = () => go(true);
    AUD.src = 'tts/' + ttsKey(lang, sen.t) + '.mp3';
    AUD.playbackRate = AUD.defaultPlaybackRate = lang.startsWith('zh') ? 1 : S.rate;
    light(sen.s, sen.s + sen.t.length);
    const p = AUD.play();
    if (p && p.catch) p.catch(e => { if (e && e.name === 'AbortError') return; go(true); });
  };
  next();
}
function speakBtn(label, getText, cls = 'btn soft sm', lang, getEls) {
  const b = h('button', { type: 'button', class: cls }, icon('speak'), h('span', { class: 'l' }, label));
  b.dataset.label = label;
  b.addEventListener('click', () => speak(getText(), b, lang, getEls && getEls()));
  return b;
}
/** 各练习页标题右侧的语速按钮：点一下换一档（慢 → 稍慢 → 正常），放进页面标题区，不单独占一行 */
function speedSeg() {
  const lab = () => (RATES.find(([, r]) => Math.abs(S.rate - r) < .01) || RATES[RATES.length - 1])[0];
  const b = h('button', { type: 'button', class: 'speed-pill', 'aria-label': '朗读速度，点一下换一档' }, icon('speak'), h('span', null, '语速 ' + lab()));
  b.addEventListener('click', () => {
    const k = RATES.findIndex(([, r]) => Math.abs(S.rate - r) < .01), r = RATES[(k + 1) % RATES.length][1];
    S.rate = r; store.set('rate', r); if (AUD && !AUD.paused) AUD.playbackRate = r;
    b.lastChild.textContent = '语速 ' + lab(); toast('朗读速度：' + lab());
  });
  requestAnimationFrame(() => { const pg = b.closest('.page'), hd = pg && pg.querySelector('.head'); if (hd) hd.appendChild(b); });
  return b;
}
/** 外观：跟随系统 / 亮色 / 暗色，存在本机 theme */
function themeSeg() {
  const cur = store.get('theme', 'auto');
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '外观' });
  [['auto', '跟随系统'], ['light', '亮色'], ['dark', '暗色']].forEach(([v, lab]) => seg.appendChild(h('button', {
    type: 'button', class: cur === v ? 'on' : '', onclick: e => {
      store.set('theme', v === 'auto' ? null : v);
      if (v === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
      seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget));
    }
  }, lab)));
  return seg;
}
function speedSegFull() {
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '朗读速度' });
  RATES.forEach(([lab, r]) => seg.appendChild(h('button', {
    type: 'button', class: Math.abs(S.rate - r) < .01 ? 'on' : '', onclick: e => {
      S.rate = r; store.set('rate', r); if (AUD && !AUD.paused) AUD.playbackRate = r; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget));
    }
  }, lab)));
  return h('div', { class: 'speed' }, h('span', { class: 'sub' }, '朗读速度'), seg);
}

/* ================================================================ 点词：读单词 + 气泡（音标、含义、例句、加入生词）
 * 显示英文的地方点任意一个单词：先停掉正在进行的朗读，再用当前语速读这个词，旁边弹出气泡。
 * 词典 dict.json 第一次点词时才下载：w = {小写词: [音标, 中文含义, [例句出处 id], 变形说明]}（音标 "~" 表示拼音专名），
 * g = [[英文, 中文, 出处]] 是资料里的主题词表和官方译名表，专名和词组按上下文整体匹配。
 * 用 click 触发：滚动和长按选字都不会产生 click，所以不影响。 */
const EN_SEL = '[lang="en"], .mis .q, .review .q, .review .a';
let DICT = null, dictLoading = null, ITEMS = null, GIDX = null;
function loadDict() {
  if (DICT) return Promise.resolve(DICT);
  if (!dictLoading) dictLoading = cachedJson('dict.json?v=' + VER)
    .then(d => {
      DICT = d;
      // 资料译名按词建索引：每个实词 → 含这个词的条目
      GIDX = {};
      d.g.forEach((g, k) => { new Set(g[0].toLowerCase().replace(/[’]/g, "'").match(/[a-z]+(?:'[a-z]+)*/g) || []).forEach(t => { if (!/^(the|of|and|a|an|to|in|on|for|with)$/.test(t)) (GIDX[t] = GIDX[t] || []).push(k); }); });
      return d;
    })
    .catch(e => { dictLoading = null; throw e; });
  return dictLoading;
}
/** 例句出处 id → {en, zh, src, speakable} */
function itemById(id) {
  if (!ITEMS) {
    ITEMS = {};
    DATA.sights.forEach(s => {
      s.paras.forEach(p => { ITEMS[p.id] = { texts: [p.en], zh: p.zh, src: `${s.name}·第 ${p.n} 段`, one: false }; });
      ['zh2en', 'en2zh'].forEach(k => s.interp[k].forEach(it => { ITEMS[it.id] = { texts: [it.en], zh: it.zh, src: `${s.name}·口译`, one: true }; }));
    });
    DATA.parts.forEach(p => p.sections.forEach(sec => sec.cards.forEach(c => { ITEMS[c.id] = { texts: [c.qen, c.aen], zhs: [c.q, c.a], src: `问答卡·第 ${p.num} 部分 ${p.name}`, one: true }; })));
  }
  return ITEMS[id];
}
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 在出处文字里找含这个词的那一句 */
function exampleFor(id, word) {
  const it = itemById(id); if (!it) return null;
  const re = new RegExp(`(^|[^A-Za-z'’])(${escRe(word).replace(/'/g, "['’]")})(?![A-Za-z])`, 'i');
  for (let k = 0; k < it.texts.length; k++) {
    const t = it.texts[k] || '';
    if (!re.test(t)) continue;
    const sen = splitSentences(t).map(x => x.t.trim()).find(x => re.test(x)) || t;
    const single = splitSentences(t).length === 1;
    const zh = it.zhs ? (single ? it.zhs[k] : '') : (it.one || single ? it.zh : '');
    return { en: sen, zh: zh && zh.length <= 90 ? zh : '', src: it.src, re };
  }
  return null;
}
/** 点击位置 → 文字节点和偏移 */
function caretAt(x, y) {
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r ? { node: r.startContainer, off: r.startOffset } : null; }
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p ? { node: p.offsetNode, off: p.offset } : null; }
  return null;
}
const isL = c => /[A-Za-z]/.test(c || '');
/** 取点中的英文单词：返回 {word, range, node, s, e}；点在数字上或空白处返回 null */
function wordAtPoint(x, y, box) {
  const c = caretAt(x, y);
  if (!c || c.node.nodeType !== 3 || !box.contains(c.node)) return null;
  const t = c.node.nodeValue;
  // 光标可能落在词的前后边界上：两侧都看一下
  let i = c.off;
  if (!isL(t[i]) && isL(t[i - 1])) i--;
  if (!isL(t[i])) return null;
  let s = i, e = i + 1;
  const inner = k => t[k] === "'" || t[k] === '’';
  while (s > 0 && (isL(t[s - 1]) || (inner(s - 1) && isL(t[s - 2])))) s--;
  while (e < t.length && (isL(t[e]) || (inner(e) && isL(t[e + 1])))) e++;
  if (/\d/.test(t[s - 1] || '') || /\d/.test(t[e] || '')) return null;   // 2nd、1420s 这类和数字连着的不弹
  const range = document.createRange(); range.setStart(c.node, s); range.setEnd(c.node, e);
  const r = range.getBoundingClientRect();
  if (x < r.left - 6 || x > r.right + 6 || y < r.top - 6 || y > r.bottom + 6) return null;   // 点在行尾空白处
  return { word: t.slice(s, e).replace(/’/g, "'"), range, node: c.node, s, e };
}
/** 点中的词在容器文字里的位置（用来判断它是不是某个专名/词组的一部分） */
function offsetIn(box, node, off) {
  const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let n = 0;
  while (w.nextNode()) { if (w.currentNode === node) return n + off; n += w.currentNode.nodeValue.length; }
  return -1;
}
function lookup(word) {
  const lw = word.toLowerCase();
  const e = DICT.w[lw] || (/'s$/.test(lw) && DICT.w[lw.slice(0, -2)]) || null;
  return e ? { ipa: e[0] || '', mean: e[1] || '', refs: e[2] || [], note: e[3] || '' } : null;
}
/** 资料里的语境释义：先找包含点中位置的最长专名/词组，没有再看单词本身有没有词表条目 */
function glossFor(word, ctx, at, base) {
  const lw = word.toLowerCase(), keys = [lw, lw.replace(/'s$/, ''), base].filter(Boolean);
  const cand = [...new Set(keys.flatMap(k => GIDX[k] || []))].map(k => DICT.g[k]);
  const text = ctx.toLowerCase().replace(/’/g, "'");
  let best = null;
  for (const g of cand) {
    const p = g[0].toLowerCase().replace(/’/g, "'").replace(/^the\s+/, '');
    if (!p.includes(' ') && !p.includes('-')) continue;
    for (let i = text.indexOf(p); i >= 0; i = text.indexOf(p, i + 1)) {
      if (isL(text[i - 1]) || isL(text[i + p.length])) continue;
      if (at >= i && at < i + p.length && (!best || p.length > best.len)) best = { g, len: p.length };
    }
  }
  if (best) return best.g;
  return cand.find(g => keys.includes(g[0].toLowerCase().replace(/^the\s+/, ''))) || null;
}
/* ---------- 我的生词：只存在这台设备 ---------- */
const myWords = () => store.get('myWords', []);
const hasMyWord = w => myWords().some(x => x.w === w.toLowerCase());
function toggleMyWord(w) {
  const lw = w.toLowerCase(); let list = myWords();
  if (list.some(x => x.w === lw)) list = list.filter(x => x.w !== lw);
  else list.unshift({ w: lw, d: today() });
  store.set('myWords', list);
  return list.some(x => x.w === lw);
}
/* ---------- 读单词 ---------- */
function sayWord(word) { speak(word, null, 'en-US'); }
/* ---------- 气泡 ---------- */
let wpop = null;
function closeWordPop() {
  if (wpop) { wpop.el.remove(); wpop = null; }
  if (window.CSS && CSS.highlights) CSS.highlights.delete('tapword');
}
function markRange(range) {
  try { if (window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set('tapword', new Highlight(range)); } catch (e) { }
}
function placePop(el, rect) {
  const vw = document.documentElement.clientWidth, gap = 8, margin = 12;
  el.style.maxWidth = Math.min(360, vw - margin * 2) + 'px';
  el.style.left = '0px'; el.style.top = '0px'; el.style.maxHeight = '';
  const w = el.offsetWidth;
  let left = rect.left + rect.width / 2 - w / 2;
  left = Math.max(margin, Math.min(left, vw - margin - w));
  // 底部标签栏挡住的部分不算可用空间；上下都放不下时放空间大的一边，气泡内部滚动
  const tabs = document.querySelector('.tabs'), tr = tabs && tabs.getBoundingClientRect();
  const floor = tr && tr.top > window.innerHeight / 2 ? tr.top : window.innerHeight;
  const spaceBelow = floor - rect.bottom - gap - 8, spaceAbove = rect.top - gap - 8;
  let ht = el.offsetHeight;
  const useBelow = ht <= spaceBelow || (ht > spaceAbove && spaceBelow >= spaceAbove);
  const room = useBelow ? spaceBelow : spaceAbove;
  if (ht > room) { el.style.maxHeight = Math.max(160, room) + 'px'; ht = el.offsetHeight; }
  const below = rect.bottom + gap, above = rect.top - gap - ht;
  const top = useBelow ? below : above;
  el.style.left = left + window.scrollX + 'px';
  el.style.top = top + window.scrollY + 'px';
  const ax = Math.max(16, Math.min(rect.left + rect.width / 2 - left, w - 16));
  el.style.setProperty('--ax', ax + 'px');
  el.classList.toggle('up', top !== below);
}
function wordPopBody(word, ctx, at) {
  const box = h('div', { class: 'wp-body' });
  const e = lookup(word);
  const base = e && e.note ? (e.note.match(/^([a-z']+) 的/) || [])[1] : null;
  const head = h('div', { class: 'wp-head' }, h('b', { class: 'wp-word', lang: 'en' }, word));
  if (!e) head.append(h('span', { class: 'wp-ipa none' }, '词典里没有这个词'));
  else if (e.ipa === '~') head.append(h('span', { class: 'wp-py' }, '拼音名，按拼音读'));
  else if (e.ipa) head.append(h('span', { class: 'wp-ipa' }, `/${e.ipa}/`));
  else head.append(h('span', { class: 'wp-ipa none' }, '暂无音标'));
  const again = h('button', { type: 'button', class: 'wp-say', 'aria-label': '再读一次 ' + word }, icon('speak'), h('span', null, '再读'));
  again.addEventListener('click', () => sayWord(word));
  add(box, h('div', { class: 'wp-top' }, head, again));
  const g = ctx != null ? glossFor(word, ctx, at, base) : null;
  if (g) add(box, h('div', { class: 'wp-ctx' }, h('span', { class: 'wp-chip' }, '资料'), h('span', { lang: 'en', class: 'wp-ctx-en' }, g[0]), ' ', h('b', null, g[1])));
  if (e && (e.mean || e.note)) add(box, h('div', { class: 'wp-mean' }, e.mean || '', e.note ? h('span', { class: 'wp-note' }, (e.mean ? ' · ' : '') + e.note) : null));
  if (e && e.refs.length) {
    const exs = h('div', { class: 'wp-exs' });
    e.refs.forEach(id => {
      const x = exampleFor(id, word) || (/'s$/i.test(word) ? exampleFor(id, word.slice(0, -2)) : null);
      if (!x) return;
      const sen = h('button', { type: 'button', class: 'wp-ex', lang: 'en', 'aria-label': '朗读例句' });
      const m = x.re.exec(x.en);
      if (m) { const k = m.index + m[1].length; add(sen, x.en.slice(0, k), h('mark', null, m[2]), x.en.slice(k + m[2].length)); }
      else add(sen, x.en);
      sen.addEventListener('click', ev => { ev.stopPropagation(); speak(x.en, null, 'en-US'); });
      add(exs, h('div', { class: 'wp-exrow' }, sen, x.zh ? h('div', { class: 'wp-exzh' }, x.zh) : null, h('div', { class: 'wp-src' }, x.src)));
    });
    if (exs.childNodes.length) add(box, h('div', { class: 'wp-label' }, '资料里的例句 · 点句子朗读'), exs);
  }
  const lw = word.toLowerCase().replace(/'s$/, '');
  const mine = h('button', { type: 'button', class: 'wp-add' + (hasMyWord(lw) ? ' on' : '') }, hasMyWord(lw) ? '已在我的生词' : '+ 加入生词');
  mine.addEventListener('click', () => { const on = toggleMyWord(lw); mine.classList.toggle('on', on); mine.textContent = on ? '已在我的生词' : '+ 加入生词'; toast(on ? '已加入「单词 > 我的生词」' : '已从我的生词移除'); });
  add(box, h('div', { class: 'wp-foot' }, mine));
  return box;
}
function openWordPop(word, rect, ctx, at) {
  closeWordPop();
  const el = h('div', { class: 'wpop', role: 'dialog', 'aria-label': '单词 ' + word });
  document.body.appendChild(el);
  wpop = { el, word };
  const fill = () => { if (!wpop || wpop.el !== el) return; el.innerHTML = ''; el.appendChild(wordPopBody(word, ctx, at)); placePop(el, rect); };
  if (DICT) fill();
  else {
    add(el, h('div', { class: 'wp-body' }, h('div', { class: 'wp-top' }, h('div', { class: 'wp-head' }, h('b', { class: 'wp-word', lang: 'en' }, word), h('span', { class: 'wp-ipa none' }, '正在加载词典…')))));
    placePop(el, rect);
    loadDict().then(fill, () => { if (wpop && wpop.el === el) { el.querySelector('.wp-ipa').textContent = '词典没加载出来，联网后再点'; placePop(el, rect); } });
  }
}
document.addEventListener('click', e => {
  if (e.target.closest('.wpop')) return;
  closeWordPop();
  const sel = window.getSelection && window.getSelection();
  if (sel && !sel.isCollapsed && String(sel).trim()) return;          // 正在选字
  const box = e.target.closest(EN_SEL);
  if (!box || box.closest('.wpop')) return;
  if (e.target.closest('a, input, textarea, select, summary, button:not(.w)')) return;
  const hit = wordAtPoint(e.clientX, e.clientY, box);
  if (!hit) return;
  e.preventDefault(); e.stopPropagation();                             // 单词表里不再整条读，只读点中的词
  sayWord(hit.word);
  const ctxBox = box.closest('.word .w') || box;
  openWordPop(hit.word, hit.range.getBoundingClientRect(), ctxBox.textContent, offsetIn(ctxBox, hit.node, hit.s));
  markRange(hit.range);                                                // 点中的词标黄（openWordPop 会先清掉旧的）
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeWordPop(); });
window.addEventListener('resize', closeWordPop);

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
    let url = null, blob = null; // 模拟面试：存档要用 blob
    if (this.chunks.length) { blob = new Blob(this.chunks, { type: (this.mr && this.mr.mimeType) || 'audio/mp4' }); url = URL.createObjectURL(blob); }
    if (activeRec === this) activeRec = null;
    this.result = { url, blob, duration, transcript: this.text(), recognized: this.recognize && !this.srError, srError: this.srError, pauses: findPauses(this.levels) };
    // 浏览器自带识别用不了（安卓连不上谷歌）：用手机本地的 Whisper 识别录音（asr.js），识别出来就当作正常结果
    if (!this.result.recognized && blob && window.asrTranscribe) {
      const t = await window.asrTranscribe(blob, this.lang);
      if (t != null) Object.assign(this.result, { transcript: t, recognized: true, srError: null, asr: true });
    }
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
      if (!SR) live.textContent = window.asrTranscribe ? '停止后在手机上识别，再给出评价' : '这台设备不支持自动评价，可以回放自己听';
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
      const why = r.srError === 'denied' ? (/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? '语音识别没有权限（iPhone 需在「设置 > 隐私与安全性 > 语音识别」允许 Safari）。' : '这个浏览器的语音识别用不了（安卓手机的识别要连谷歌服务器，国内连不上）。') : r.srError === 'capture' ? '识别时麦克风被占用，只保留了录音。' : '';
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
  closeWordPop();
  if (!soft) stopAllAudio();
  const { seg, q } = parseHash();
  const isDoc = seg[0] === 'doc'; // 资料阅读器，属于「计划」
  const tab = isDoc ? 'plan' : TABS.some(t => t[0] === seg[0]) ? seg[0] : 'today';
  renderTabs(tab);
  const view = $('#view');
  if (!S.tok) { view.innerHTML = ''; view.appendChild(renderGate()); return; }
  if (soft && tab === 'practice' && seg.length > 1) return; // 练习进行中不重绘
  if (!soft && tab === 'mistakes') misView = 'list';
  const keepScroll = soft && key === lastRouteKey ? window.scrollY : 0;
  view.innerHTML = '';
  const page = h('div', { class: 'page' });
  view.appendChild(page);
  if (isDoc && window.docRoute) docRoute(page, seg[1], q);
  else if (tab === 'today') renderToday(page, q);
  else if (tab === 'practice') renderPractice(page, seg.slice(1), q);
  else if (tab === 'mistakes') renderMistakes(page, q);
  else if (seg[1] === 'map' && window.renderMindmap) renderMindmap(page, q, soft); // 知识地图
  else renderPlan(page, seg[1]);
  window.scrollTo(0, keepScroll);
  lastRouteKey = key;
}
window.addEventListener('hashchange', () => route());
document.addEventListener('focusin', e => { if (e.target.matches('input[type=text],input[type=password],textarea')) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement || !document.activeElement.matches('input[type=text],input[type=password],textarea')) document.body.classList.remove('kb'); }, 50));

/* ---------- 登录 ----------
 * 账号由管理员在「设置 > 管理账号」里开。资料钥匙（解密题库和资料用）用每个人自己的密码加密后存在云端，
 * 登录时在手机上解开；云端只存加密后的钥匙。 */
const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function wrapKeyOf(user, pass) { // 由用户名和密码算出加密钥匙用的密钥
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('tgp-wrap:' + user), iterations: 200000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function wrapSecret(secret, user, pass) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKeyOf(user, pass), new TextEncoder().encode(secret)));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return b64(out);
}
async function unwrapSecret(wrap, user, pass) {
  const u8 = unb64(wrap);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12) }, await wrapKeyOf(user, pass), u8.slice(12)));
}
const LOGIN_ERR = { 'bad login': '用户名或密码不对', locked: '输错次数太多，15 分钟后再试', network: '连不上网络，请稍后再试' };
function renderGate() {
  const name = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', placeholder: '用户名', 'aria-label': '用户名', enterkeyhint: 'next' });
  const input = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '密码', 'aria-label': '密码', enterkeyhint: 'go', style: 'margin-top:10px' });
  if (S.user) name.value = S.user;
  const err = h('div', { class: 'err', role: 'alert' });
  const go = h('button', { type: 'submit', class: 'btn primary block', style: 'margin-top:14px' }, '登录');
  const form = h('form', {
    onsubmit: async e => {
      e.preventDefault();
      const user = name.value.trim().toLowerCase(), pass = input.value;
      if (!user || !pass) { err.textContent = '请输入用户名和密码'; return; }
      go.disabled = true; go.textContent = '正在登录'; err.textContent = '';
      try {
        const r = await rpc('exam_login', { p_username: user, p_password: pass }, false);
        let secret = null;
        if (r.key_wrap) { try { secret = await unwrapSecret(r.key_wrap, r.username, pass); } catch (x) { secret = null; } }
        else if (r.admin) { // 管理员第一次登录：原来的口令就是资料钥匙，用密码加密后存上去
          secret = pass;
          try { await rpc('exam_set_key_wrap', { p_key_wrap: await wrapSecret(pass, r.username, pass) }, r.token); } catch (x) { }
        }
        if (S.user && S.user !== r.username) { // 这台设备换了人：上一个人的打卡、错题不留给下一个人
          S.checkins = {}; S.mistakes = {}; S.cards = {}; S.srs = {}; S.queue = []; S.flags = {}; store.set('syncAt', null);
        }
        const fresh = !S.user; // 这台设备第一次登录：本机已有的记录补传上去
        S.tok = r.token; S.user = r.username; S.admin = !!r.admin; S.code = secret;
        store.set('tok', S.tok); store.set('user', S.user); store.set('admin', S.admin); store.set('code', S.code);
        ['localOnly', 'docKey', 'bankKey'].forEach(k => store.set(k, null));
        input.blur();
        if (fresh) {
          for (const [day, items] of Object.entries(S.checkins)) for (const [id, done] of Object.entries(items)) if (done) S.queue.push({ fn: 'exam_set_checkin', args: { p_day: day, p_item: id, p_done: true }, key: `ck:${day}:${id}` });
          for (const m of Object.values(S.mistakes)) saveMistake(m);
        }
        saveState();
        route(); pull();
      } catch (ex) {
        err.textContent = LOGIN_ERR[ex.kind] || '登录失败：' + ex.message;
      } finally { go.disabled = false; go.textContent = '登录'; }
    }
  }, name, input, err, go);
  return h('div', { class: 'gate' },
    h('div', { class: 'logo', html: '<svg viewBox="0 0 64 64"><rect width="64" height="64" fill="#111"/><path d="M19 19h26l6 5H13z" fill="#fff" opacity=".9"/><text x="32" y="50" font-size="28" text-anchor="middle" fill="#fff" font-weight="600">导</text></svg>' }),
    h('h1', null, '北京英文导游备考'),
    form,
    h('p', { class: 'sub', style: 'margin-top:14px;text-align:center' }, '没有账号请找管理员开通'));
}

/* 改密码：资料钥匙用新密码重新加密一起保存；其他设备要重新登录 */
function openPassword() {
  const old = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '原密码', 'aria-label': '原密码' });
  const nw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '新密码，至少 6 位', 'aria-label': '新密码', style: 'margin-top:10px' });
  const err = h('div', { class: 'err', role: 'alert' });
  const go = h('button', { type: 'submit', class: 'btn primary block', style: 'margin-top:14px' }, '保存');
  openSheet(h('form', {
    onsubmit: async e => {
      e.preventDefault();
      if (nw.value.length < 6) { err.textContent = '新密码至少 6 位'; return; }
      go.disabled = true; err.textContent = '';
      try {
        const wrap = S.code ? await wrapSecret(S.code, S.user, nw.value) : null;
        await rpc('exam_change_password', { p_old: old.value, p_new: nw.value, p_key_wrap: wrap });
        closeSheet(); toast('密码已修改');
      } catch (ex) {
        err.textContent = ex.kind === 'bad old password' ? '原密码不对' : ex.kind === 'badcode' ? '登录已失效，请重新登录' : ex.kind === 'network' ? LOGIN_ERR.network : '没有改成：' + ex.message;
      } finally { go.disabled = false; }
    }
  }, h('h2', null, '修改密码'), old, nw, err, go, h('button', { type: 'button', class: 'btn block', style: 'margin-top:8px', onclick: closeSheet }, '取消')));
}

/* 管理账号：只有管理员看得到。新建账号、重置密码时，在这台手机上用对方的密码加密资料钥匙再上传 */
const randPass = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
async function openAdmin() {
  const list = h('div', { class: 'set-group' }, h('div', { class: 'set-row' }, h('span', { class: 'muted' }, '正在读取…')));
  const msg = h('div', { class: 'adm-msg', role: 'status' });
  const name = h('input', { type: 'text', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', placeholder: '用户名：小写字母、数字', 'aria-label': '新用户名' });
  const pass = h('input', { type: 'text', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', 'aria-label': '初始密码', style: 'margin-top:10px' });
  pass.value = randPass();
  const showPass = (u, p) => { msg.innerHTML = ''; add(msg, h('div', { class: 'info' }, '账号 ', h('b', null, u), '，密码 ', h('b', null, p), '。发给对方，登录后可在设置里改密码。')); };
  const save = async (user, p, create) => {
    if (!S.code) throw new Error('这台设备没有资料钥匙，请退出后重新登录再开账号');
    await rpc('exam_admin_save_user', { p_username: user, p_password: p, p_key_wrap: await wrapSecret(S.code, user, p), p_create: create });
  };
  const ERR = { 'bad username': '用户名只能用 2–20 位小写字母、数字或下划线', 'password length': '密码要 6–64 位', 'user exists': '这个用户名已经有了', 'not admin': '只有管理员能管理账号', badcode: '登录已失效，请重新登录', network: LOGIN_ERR.network };
  const fail = ex => { msg.innerHTML = ''; add(msg, h('div', { class: 'err' }, ERR[ex.kind] || ex.message)); };
  const load = async () => {
    let rows;
    try { rows = await rpc('exam_admin_users', {}); } catch (ex) { list.innerHTML = ''; add(list, h('div', { class: 'set-row' }, h('span', { class: 'err' }, ERR[ex.kind] || ex.message))); return; }
    list.innerHTML = '';
    rows.forEach(u => {
      const row = h('div', { class: 'set-row adm-row' });
      const fill = () => {
        row.innerHTML = '';
        add(row, h('span', { class: 'grow' }, h('b', null, u.username), u.is_admin ? h('span', { class: 'muted' }, ' 管理员') : null,
          h('div', { class: 'sub' }, u.last_login ? '上次登录 ' + u.last_login.slice(0, 10) : '还没登录过')));
        add(row, h('button', { class: 'btn sm', onclick: async e => {
          const p = randPass(); e.currentTarget.disabled = true;
          try { await save(u.username, p, false); showPass(u.username, p); } catch (ex) { fail(ex); }
          e.currentTarget.disabled = false;
        } }, '重置密码'));
        if (u.username !== S.user) add(row, h('button', { class: 'btn sm', onclick: () => {
          row.innerHTML = '';
          add(row, h('div', { class: 'confirm', style: 'width:100%' }, h('span', { class: 'grow' }, `删除 ${u.username} 和他的全部记录？`),
            h('button', { class: 'btn danger sm', onclick: async () => { try { await rpc('exam_admin_delete_user', { p_username: u.username }); load(); } catch (ex) { fail(ex); fill(); } } }, '删除'),
            h('button', { class: 'btn sm', onclick: fill }, '取消')));
        } }, '删除'));
      };
      fill(); list.appendChild(row);
    });
  };
  const go = h('button', { type: 'submit', class: 'btn primary block', style: 'margin-top:12px' }, '新建账号');
  openSheet(h('div', null, h('h2', null, '管理账号'), list,
    h('form', { class: 'adm-new', onsubmit: async e => {
      e.preventDefault(); go.disabled = true;
      const u = name.value.trim().toLowerCase(), p = pass.value.trim();
      try { await save(u, p, true); showPass(u, p); name.value = ''; pass.value = randPass(); load(); } catch (ex) { fail(ex); }
      go.disabled = false;
    } }, h('h3', null, '新建账号'), name, pass, go),
    msg,
    h('button', { type: 'button', class: 'btn block', style: 'margin-top:16px', onclick: closeSheet }, '关闭')));
  load();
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
  const status = (S.offline || !navigator.onLine) ? '离线，稍后同步' : '已同步';
  const pending = S.queue.length;
  const missing = Object.keys(S.missingFns).length;
  const logoutRow = h('div', { class: 'set-row' });
  const fillLogout = () => {
    logoutRow.innerHTML = '';
    logoutRow.append(h('span', null, '退出登录'), h('button', { class: 'btn sm', onclick: () => {
      logoutRow.innerHTML = '';
      logoutRow.append(h('div', { class: 'confirm', style: 'width:100%' }, h('span', { class: 'grow' }, '退出后要重新登录才能用。'),
        h('button', { class: 'btn danger sm', onclick: () => logout(false) }, '确认退出'), h('button', { class: 'btn sm', onclick: fillLogout }, '取消')));
    } }, '退出'));
  };
  fillLogout();
  add(body,
    h('h2', null, '设置'),
    h('div', { class: 'set-group' },
      h('div', { class: 'set-row' }, h('span', null, '账号'), h('span', { class: 'muted' }, (S.user || '') + (S.admin ? ' · 管理员' : ''))),
      h('div', { class: 'set-row' }, h('span', null, '密码'), h('button', { class: 'btn soft sm', onclick: openPassword }, '修改')),
      S.admin ? h('div', { class: 'set-row' }, h('span', null, '账号管理'), h('button', { class: 'btn soft sm', onclick: openAdmin }, '管理账号')) : null,
      logoutRow),
    h('div', { class: 'set-group' },
      h('div', { class: 'set-row' }, h('span', null, '同步'), h('span', { class: 'muted' }, status + (pending ? `，待上传 ${pending} 条` : ''))),
      h('div', { class: 'set-row' }, h('span', null, '立即同步'), h('button', { class: 'btn soft sm', onclick: async e => { e.currentTarget.disabled = true; await pull(); closeSheet(); toast(S.offline ? '还是连不上，稍后会自动再试' : '已同步'); } }, '同步'))),
    missing ? h('div', { class: 'info' }, '错题和卡片状态的云端功能还没开通，先存在这台设备，开通后会自动上传。') : null,
    h('div', { class: 'set-group' },
      h('div', { class: 'set-row' }, h('span', null, '外观'), themeSeg()),
      h('div', { class: 'set-row' }, h('span', null, '朗读速度'), speedSegFull().lastChild),
      h('div', { class: 'set-row' }, h('span', null, '数据版本'), h('span', { class: 'muted' }, `${DATA.built} · ${VER}`)),
      h('div', { class: 'set-row' }, h('span', null, '浏览器内核'), h('span', { class: 'muted' }, ((navigator.userAgent.match(/(Chrome|Version)\/(\d+)/) || [])[0] || '未知').replace('Version', 'Safari')))),
    DEBUG_DATE ? h('div', { class: 'info' }, `调试日期：${DEBUG_DATE}`) : null,
    h('button', { class: 'btn block', style: 'margin-top:16px', onclick: closeSheet }, '关闭'));
  openSheet(body);
}

/* ================================================================ 今天 */
let previewDay = null, carryOpen = false;
function renderToday(page) {
  const realToday = today();
  const T = DATA.tasks;
  const before = realToday < DATA.start, after = realToday > DATA.end;
  const day = previewDay || (before ? null : realToday);
  const year = realToday <= DATA.exams['2026'].interview ? '2026' : '2027';
  const ex = DATA.exams[year];
  const dw = Math.max(0, diffDays(realToday, ex.written)), di = Math.max(0, diffDays(realToday, ex.interview));

  const topItems = day ? (T[day] || []) : [];
  const topDone = topItems.filter(it => isDone(day, it.id)).length;
  const C = 2 * Math.PI * 32.5, frac = topItems.length ? topDone / topItems.length : 0;
  const ring = h('div', { class: 'ring', role: 'img', 'aria-label': `今天完成 ${topDone} / ${topItems.length}`,
    html: `<svg viewBox="0 0 76 76"><circle class="trk" cx="38" cy="38" r="32.5"/><circle class="val" cx="38" cy="38" r="32.5" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/></svg>` },
    h('b', null, `${topDone}/${topItems.length}`));
  const st = streakDays(realToday);
  add(page, h('section', { class: 'hero' },
    h('div', { class: 'hero-top' },
      h('div', null, h('div', { class: 'today-date' }, `${cn(realToday)} 星期${WD[pd(realToday).getDay()]}`), h('h1', { class: 'title' }, '今天')),
      h('button', { class: 'icon-btn', 'aria-label': '设置', onclick: openSettings, html: I.gear })),
    h('div', { class: 'hero-mid' }, topItems.length && !(before && !previewDay) ? ring : null,
      h('div', { class: 'streak' }, h('span', null, '连续打卡'), h('b', null, st, h('small', null, '天')), h('em', null, topItems.length && topDone === topItems.length ? '今天全部完成' : topDone ? '今天已打卡，继续' : st ? '别断，今天也来一点' : '今天打个卡，开个头'))),
    h('div', { class: 'hero-count' },
      h('div', null, h('span', null, '距笔试'), h('b', null, dw, h('small', null, '天')), h('em', null, cn(ex.written))),
      h('div', null, h('span', null, '距面试'), h('b', null, di, h('small', null, '天')), h('em', null, cn(ex.interview)))),
    h('span', { class: 'hero-art', html: ART_GUIDE })));
  add(page, h('p', { class: 'note' }, year === '2027' ? '2027 年日期是预计，以官方通知为准' : '2026 年实际考试日期'));
  if (window.mindmapEntry) add(page, mindmapEntry()); // 知识地图：今天页入口「你在这里」

  if (before && !previewDay) {
    add(page, h('div', { class: 'card soft', style: 'text-align:center' }, h('div', { class: 'empty', style: 'padding:10px 0 4px' }, h('span', { html: ART_START }),
      h('p', { style: 'font-size:18px;color:var(--fg);font-weight:600' }, '计划从 2027 年 1 月 1 日开始'),
      h('p', null, `还有 ${diffDays(realToday, DATA.start)} 天。可以先看看第一天要做什么。`)),
      h('button', { class: 'btn primary', onclick: () => { previewDay = DATA.start; route(true); } }, '预览 1 月 1 日')));
    const hb = h('div'); if (renderSrsHints(hb)) add(page, h('div', { class: 'sec-title' }, h('span', null, '复习')), hb);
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
          h('button', { class: 'btn primary sm', onclick: () => { S.flags[`makeup:${yday}:${it.id}`] = 1; saveState(); route(true); } }, '补做'),
          h('button', { class: 'btn ghost sm', onclick: () => { S.flags[`skip:${yday}:${it.id}`] = 1; saveState(); route(true); } }, '跳过')))));
      const det = h('details', { class: 'carry', open: carryOpen, ontoggle: () => { carryOpen = det.open; } },
        h('summary', null, h('i', { class: 'pip' }), h('span', null, `昨天有 ${left.length} 项没做`), h('span', { class: 'cnt' }, '补做或跳过'), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')), ul);
      add(page, det);
    }
  }
  if (window.ivToday) ivToday(page, day, readOnly); // 模拟面试：检查结果填写、补课提示

  // 今日任务
  const doneN = items.filter(it => isDone(day, it.id)).length;
  const mins = items.reduce((s, it) => s + it.m, 0);
  if (items.length && doneN === items.length && !readOnly) {
    add(page, h('div', { class: 'done-card' }, h('span', { html: ART_DONE }), h('div', null, h('b', null, '今天完成'), h('span', null, CHEERS[pd(day).getDate() % CHEERS.length]))));
  }
  add(page, h('div', { class: 'sec-title' }, h('span', null, previewDay ? `${cn(day)} 的任务` : '今天的任务'), h('span', null, items.length ? `${doneN}/${items.length} · 约 ${mins} 分钟` : '')));
  if (!items.length) add(page, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { html: ART_EMPTY }), h('p', null, '今天没有安排任务，休息一下。'))));
  const makeups = readOnly ? [] : (T[yday] || []).filter(it => S.flags[`makeup:${yday}:${it.id}`]);
  const groups = ['笔试', '面试', '英语'];
  for (const g of groups) {
    const list = items.filter(it => it.g === g);
    if (!list.length) continue;
    const gm = list.reduce((s, it) => s + it.m, 0);
    add(page, h('div', { class: 'group ' + g }, h('div', { class: 'group-h ' + g }, h('span', { class: 'pill' }, g), h('span', null, `${gm} 分钟`)), h('div', { class: 'list' }, list.map(it => taskRow(day, it, readOnly)))));
  }
  // 复习：按记忆曲线到期的卡片、错题和学过的内容
  if (!readOnly) {
    const rv = planReviews(day), hb = h('div', { class: 'rv-hints' }), nh = renderSrsHints(hb);
    if (rv.length || nh) {
      const rvDone = rv.filter(it => isDone(day, it.id)).length;
      add(page, h('div', { class: 'group 复习' }, h('div', { class: 'group-h 复习' }, h('span', { class: 'pill' }, '复习'), h('span', null, rv.length ? `${rvDone}/${rv.length} · 约 ${rv.reduce((a, it) => a + it.m, 0)} 分钟` : '按记忆曲线')),
        nh ? hb : null, rv.length ? h('div', { class: 'list' }, rv.map(it => taskRow(day, it, false))) : null,
        rv.later ? h('p', { class: 'note', style: 'margin:8px 4px 0' }, `还有 ${rv.later} 条复习顺延到之后几天`) : null));
    }
  }
  if (makeups.length) add(page, h('div', { class: 'group 补做' }, h('div', { class: 'group-h 补做' }, h('span', { class: 'pill' }, '补做昨天')), h('div', { class: 'list' }, makeups.map(it => taskRow(yday, it, false)))));

  renderMonth(page, day);
}
/* ---------- 按记忆曲线安排的复习任务 ----------
 * 不改计划文档，由打卡记录算出来：
 * 1. 导游词：哪天打勾了导游词任务，那几段在第 2、7、30 天各「脱稿讲一遍并录音」；一个景点全部学完后，每 30 天整篇讲一遍，直到面试。
 * 2. 笔试：一周的章节学完（这周最后一天过去、且打过勾），第 7、30 天各做一次这几章的题，直到笔试。
 * 3. 考前 6 周：每周一次笔试整卷、一次模拟面试（计划里那周已经有的不重复加）。
 * 过期没做的复习不会越堆越多：同一段内容只显示最近该做的那一次。复习任务也存在打卡表里，编号 rv: 开头。 */
const RV_TOUR = [1, 7, 30], RV_WRITTEN = [7, 30];
const RV_CAP = { t: 4, w: 2 }; // 每天最多几条：导游词分段 4 条、笔试 2 条；攒多了先做刚学的，其余顺延
function planReviews(day) {
  const T = DATA.tasks, days = Object.keys(T).sort(), out = [];
  const doneBefore = key => Object.keys(S.checkins).some(d => d < day && S.checkins[d][key]);
  const doneIn = (key, a, b) => Object.keys(S.checkins).some(d => d >= a && d <= b && S.checkins[d][key]);
  const ex = DATA.exams['2027'];
  const push = (key, t, m, l, docs, pri) => { if (!doneBefore(key)) out.push({ id: key, g: '复习', t, m, l, docs, pri }); };
  const latest = (from, offs) => { let n = -1; offs.forEach((o, k) => { if (addDays(from, o) <= day) n = k; }); return n; };
  // 1. 导游词分段复习
  for (const d of days) {
    if (d >= day) break;
    const it = (T[d] || []).find(x => x.id === 'tour');
    if (!it || !isDone(d, 'tour') || day > ex.interview) continue;
    const n = latest(d, RV_TOUR); if (n < 0) continue;
    if (RV_TOUR.slice(n).some((_, k) => doneBefore(`rv:t:${d}:${n + k}`))) continue;
    const sg = sightById(it.l.sight), seg = it.l.from === it.l.to ? `第 ${it.l.from} 段` : `第 ${it.l.from}–${it.l.to} 段`;
    push(`rv:t:${d}:${n}`, `复习${sg ? sg.name : ''}${seg}：不看稿讲一遍并录音 —— ${diffDays(d, day)} 天前学的`, 5,
      { tab: 'practice', mode: 'tour', sight: it.l.sight, from: it.l.from, to: it.l.to }, null, [n, -diffDays(d, day)]);
  }
  // 1b. 学完的景点每 30 天整篇讲一遍
  for (const sg of DATA.sights || []) {
    const ds = days.filter(d => (T[d] || []).some(x => x.id === 'tour' && x.l && x.l.sight === sg.id));
    if (!ds.length) continue;
    const last = ds[ds.length - 1];
    if (last >= day || !ds.some(d => isDone(d, 'tour')) || day > ex.interview) continue;
    const k = Math.floor(diffDays(last, day) / 30); if (k < 1) continue;
    push(`rv:s:${sg.id}:${k}`, `整篇复习${sg.name}：脱稿讲完整篇并录音 —— 每月讲一遍，保持熟练`, 10, { tab: 'practice', mode: 'tour', sight: sg.id, full: 1 });
  }
  // 2. 笔试章节复习
  const units = {};
  for (const d of days) { const it = (T[d] || []).find(x => x.id === 'written'); if (!it) continue; const k = it.t.split('：')[0]; (units[k] = units[k] || { days: [], it }).days.push(d); }
  for (const [name, u] of Object.entries(units)) {
    const first = u.days[0], last = u.days[u.days.length - 1];
    if (last >= day || !u.days.some(d => isDone(d, 'written')) || day > ex.written) continue;
    const n = latest(last, RV_WRITTEN); if (n < 0) continue;
    if (RV_WRITTEN.slice(n).some((_, k) => doneBefore(`rv:w:${first}:${n + k}`))) continue;
    push(`rv:w:${first}:${n}`, `复习${name.replace(/^第 \d+ 周 ?/, '')}：做 20 道这几章的题，错题进错题本 —— ${diffDays(last, day)} 天前学完，想不起来的再翻考点`, 20,
      { tab: 'practice', mode: 'bank' }, u.it.docs, [n, -diffDays(last, day)]);
  }
  // 3. 考前 6 周每周一次整卷、一次模拟面试
  for (const [kind, date, re, t, m, l] of [
    ['w', ex.written, /整卷/, '整卷模拟：做一套笔试整卷，限时 90 分钟', 90, { tab: 'practice', mode: 'bank' }],
    ['i', ex.interview, /模拟面试/, '模拟面试一次：37 分钟 10 道题，按考场顺序', 40, { tab: 'practice', mode: 'mock' }]]) {
    for (let w = 6; w >= 1; w--) {
      const a = addDays(date, -7 * w), b = addDays(a, 6);
      if (day < a || day > b) continue;
      const planned = days.some(d => d >= a && d <= b && (T[d] || []).some(x => re.test(x.t)));
      const key = `rv:m:${kind}:${a}`;
      if (!planned && !Object.keys(S.checkins).some(d => d >= a && d < day && S.checkins[d][key])) out.push({ id: key, g: '复习', t: t + ' —— 考前 6 周每周一次', m, l });
    }
  }
  // 每类限量：今天已经打勾的保留；没做的按「间隔短的、学得近的」优先
  const cap = (pre, n) => {
    const all = out.filter(it => it.id.startsWith(pre)), keep = all.filter(it => isDone(day, it.id));
    const rest = all.filter(it => !isDone(day, it.id)).sort((a, b) => a.pri[0] - b.pri[0] || b.pri[1] - a.pri[1]);
    const ok = new Set(keep.concat(rest.slice(0, Math.max(0, n - keep.length))));
    out.later = (out.later || 0) + all.length - ok.size;
    return it => !it.id.startsWith(pre) || ok.has(it);
  };
  const ft = cap('rv:t:', RV_CAP.t), fw = cap('rv:w:', RV_CAP.w), later = out.later;
  const res = out.filter(ft).filter(fw); res.later = later;
  return res;
}
/** 卡片和错题的复习入口：今天到期多少张 */
function renderSrsHints(box) {
  const q = srsDue('qa'), nm = srsDue('num'), mis = dueMistakes().length;
  const row = (href, title, sub) => h('a', { class: 'hint-row', href }, h('span', { class: 'grow' }, h('b', null, title), sub ? h('div', { class: 'sub' }, sub) : null), h('span', { class: 'go' }, '去复习 ›'));
  if (mis) add(box, row('#/mistakes?review=1', `错题 ${mis} 道到期`));
  if (q.ids.length) add(box, row('#/practice/qa?p=due', `问答卡 ${q.ids.length} 张到期`, q.total > q.ids.length ? `另有 ${q.total - q.ids.length} 张明天再复习` : '先听问题开口答，再看答案'));
  if (nm.ids.length) add(box, row('#/practice/num?p=due', `数字卡 ${nm.ids.length} 张到期`, nm.total > nm.ids.length ? `另有 ${nm.total - nm.ids.length} 张明天再复习` : ''));
  return mis + q.ids.length + nm.ids.length;
}
/** 连续打卡天数：今天有勾就从今天往前数，否则从昨天往前数 */
function streakDays(day) {
  const any = d => (DATA.tasks[d] || []).some(it => isDone(d, it.id));
  let d = any(day) ? day : addDays(day, -1), n = 0;
  while (DATA.tasks[d] && any(d)) { n++; d = addDays(d, -1); }
  return n;
}
/** 全部完成时的彩纸和星星（系统开了「减弱动态效果」就不放） */
function confetti() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  const cols = ['var(--accent)', 'var(--accent)', 'var(--c-written-ink)', 'var(--c-interview-ink)', 'var(--c-english-ink)', 'var(--fg)', 'var(--c-peach-ink)'];
  for (let k = 0; k < 42; k++) {
    const i = h('i', { class: k % 4 === 0 ? 'star' : '' });
    i.style.cssText = `left:${Math.random() * 100}%;background:${cols[k % cols.length]};--x:${Math.round(Math.random() * 140 - 70)}px;--r:${Math.round(Math.random() * 720 - 360)}deg;--d:${(1.4 + Math.random() * .9).toFixed(2)}s;animation-delay:${(Math.random() * .35).toFixed(2)}s`;
    box.appendChild(i);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3000);
}
function renderMistakeHint(page) {
  const due = dueMistakes().length;
  if (due) add(page, h('a', { class: 'hint-row', href: '#/mistakes?review=1' },
    h('span', { class: 'grow' }, h('b', null, `今天有 ${due} 道错题到期`)), h('span', { class: 'go' }, '去复习 ›')));
}
function taskRow(day, it, readOnly) {
  const done = isDone(day, it.id);
  const chk = h('button', { type: 'button', class: 'check' + (done ? ' on' : ''), 'aria-pressed': done ? 'true' : 'false', 'aria-label': (done ? '取消完成：' : '完成：') + it.t, disabled: readOnly,
    html: '<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="13"/><path d="M9.5 15.5l4 4 7-8"/></svg>' });
  const txt = h('button', { type: 'button', class: 'txt', onclick: () => { location.hash = linkHash(it.l); } }, it.t.split(' —— ')[0], it.l ? h('span', { class: 'go' }, '  ' + (it.l.tab === 'practice' ? '去练' : '去看') + ' ›') : null,
      it.t.includes(' —— ') ? h('span', { class: 'detail' }, it.t.split(' —— ')[1]) : null);
  const docChips = it.docs && it.docs.length ? h('div', { class: 'task-docs' }, it.docs.map(([label, href]) => h('a', { href }, '打开' + label))) : null;
  const row = h('div', { class: 'task' + (done ? ' done' : '') }, chk,
    docChips ? h('div', { class: 'task-main' }, txt, docChips) : txt,
    h('span', { class: 'min' }, `${it.m} 分`));
  chk.addEventListener('click', () => {
    const now = !isDone(day, it.id);
    setCheck(day, it.id, now);
    chk.classList.toggle('on', now); chk.setAttribute('aria-pressed', now); row.classList.toggle('done', now);
    if (now) { chk.classList.remove('pop'); void chk.offsetWidth; chk.classList.add('pop'); if ((DATA.tasks[day] || []).every(x => isDone(day, x.id))) setTimeout(confetti, 250); }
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
  if (cp) add(card, h('a', { href: '#/plan/' + cp.page, class: 'cp-link' }, `下一个检查点：${cn(cp.date)} ${cp.name}`));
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
    h('span', null, h('i', { class: 'full' }), '全部完成'), h('span', null, h('i', { class: 'part' }), '部分完成'), h('span', null, h('i', { class: 'today' }), '今天')));
  page.appendChild(card);
}

/* ================================================================ 练习 */
const sightById = id => DATA.sights.find(s => s.id === id);
const partByNum = n => DATA.parts.find(p => p.num === +n);
function renderPractice(page, seg, q) {
  const mode = seg[0];
  if (window.ivRoute && ivRoute(page, mode, q)) return; // 模拟面试：模拟面试、我的录音、口译听说
  if (mode === 'tour') return practiceTour(page, q);
  if (mode === 'qa') return practiceQa(page, q);
  if (mode === 'words') return practiceWords(page, q);
  if (mode === 'interp') return practiceInterp(page, q);
  if (mode === 'bank' && window.bankRoute) return bankRoute(page, seg.slice(1), q); // 题库
  if (mode === 'num' && window.numRoute) return numRoute(page, q); // 数字卡
  add(page, h('div', { class: 'head' }, h('h1', { class: 'title' }, '练习')));
  const total = DATA.parts.reduce((s, p) => s + p.sections.reduce((a, x) => a + x.cards.length, 0), 0);
  const M = (href, ic, title, desc) => h('a', { class: 'mode', href }, h('span', { class: 'ic', html: I[ic] }), h('b', null, title), h('span', null, desc));
  // 一屏放下全部入口（她用手机，不往下滑也要看到有笔试）：方块做矮，图标在左。分两组：面试（五个方块：导游词、问答卡、单词、口译、模拟面试）；笔试（考点和笔记、题库、数字卡）。
  // 整篇录音是导游词页里的一种练法，我的录音在导游词页和模拟面试页右上角，练习首页不单独放。朗读速度在各练习页和设置里调
  const hist = store.get('mockHist', []), last = hist[hist.length - 1];
  add(page, h('div', { class: 'sec-title prac-first' }, h('span', null, '面试')), h('div', { class: 'modes compact' },
    M('#/practice/tour', 'tour', '导游词', '逐段练、整篇录音'),
    M('#/practice/qa', 'cards', '问答卡', `共 ${total} 张`),
    M('#/practice/words', 'words', '单词', '主题词表和生词'),
    M('#/practice/interp', 'interp', '口译', '中译英、英译中'),
    M('#/practice/mock', 'today', '模拟面试', last ? `37 分钟 10 道题 · 上次 ${last.total} 分` : '37 分钟 10 道题，按考场顺序')));
  if (window.bankEntry) { // 笔试：题库、数字卡、考点和笔记，三个方块
    const g = bankEntry(); g.classList.add('compact');
    g.appendChild(M('#/doc/written', 'book', '考点和笔记', '四科必备考点、重点笔记'));
    add(page, h('div', { class: 'sec-title' }, h('span', null, '笔试')), g);
  }
}
I.book = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M8 7.5h8M8 11h6"/></svg>'; // 考点和笔记
function recsLink() { return h('a', { class: 'speed-pill', href: '#/practice/recs' }, icon('mic'), h('span', null, '我的录音')); } // 存档录音的入口，放在页头右边
function backLink(href, text) { return h('a', { class: 'back', href }, '‹ ', text); }
function sightChips(cur, hrefFn) {
  return h('div', { class: 'chips scroll', role: 'tablist' }, DATA.sights.map(s => h('a', { class: 'chip' + (s.id === cur ? ' on' : ''), href: hrefFn(s), role: 'tab', 'aria-selected': s.id === cur ? 'true' : 'false', style: 'text-decoration:none' }, s.name)));
}

/* ---------- 导游词 ---------- */
function practiceTour(page, q) {
  const s = sightById(q.s) || sightById(store.get('lastSight', 'gugong')) || DATA.sights[0];
  store.set('lastSight', s.id);
  const full = q.full === '1';
  const showEn = q.show === 'en';
  const from = +q.f || 0, to = +q.t || from;
  add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '导游词')), recsLink()));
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
  const rp = recPanel({ onResult: (r, el) => { speechReport(r, p.en, el); if (window.recSaveBtn) add(el, recSaveBtn(r, { kind: 'para', sight: s.id, para: p.n, ref: p.en })); } }); // 模拟面试：保存到存档
  return h('div', { class: 'para', id: p.id },
    h('div', { class: 'meta' }, h('span', { class: 'tag red' }, `第 ${p.n} 段`), hasTbd(p.en, p.zh) ? h('span', { class: 'tag gold' }, '这段还在核对') : null),
    h('p', { class: 'zh' }, tx(p.zh || '（这段没有中文对照）')), en,
    h('div', { class: 'acts' }, enBtn, speakBtn('朗读', () => p.en, undefined, undefined, () => en), rp.button), rp.el);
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
      if (window.recSaveBtn) add(result, recSaveBtn(r, { kind: 'full', sight: s.id, ref })); // 模拟面试：保存到存档
      return;
    }
    result.innerHTML = '';
    rec = new Recorder({ onText: t => { live.textContent = t.split(' ').slice(-24).join(' '); }, onTick: sec => { timer.textContent = fmtDur(sec); timer.style.color = sec > 480 ? 'var(--warn)' : ''; } });
    try { await rec.start(); btn.classList.add('on'); setBtnLabel(btn, '讲完了，停止'); }
    catch (e) { result.append(h('div', { class: 'err' }, e.message)); rec = null; }
  });
  add(card, h('div', { class: 'sub' }, `从开场白讲到结束语，目标 7–8 分钟`), timer, h('div', { style: 'margin:14px 0 4px' }, btn), live);
  add(page, card, result);
  const fullEls = s.paras.map(p => h('p', { class: 'en-text', lang: 'en' }, tx(p.en)));
  const det = h('details', { class: 'card' }, h('summary', { style: 'min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:600' }, '看全文英文'),
    h('div', { class: 'acts', style: 'margin:4px 0 12px' }, speakBtn('朗读全文', () => s.paras.map(p => p.en).join(' '), undefined, undefined, () => fullEls)), fullEls);
  add(page, det);
}

/* ---------- 问答卡 ---------- */
function partCards(p) { return p.sections.flatMap(sec => sec.cards.map(c => ({ ...c, section: sec.title }))); }
function practiceQa(page, q) {
  add(page, backLink(q.p != null ? '#/practice/qa' : '#/practice', q.p != null ? '选部分' : '练习'));
  if (q.p == null) {
    add(page, h('div', { class: 'head' }, h('h1', { class: 'title' }, '问答卡')));
    const due = srsDue('qa').ids.length;
    if (due) add(page, h('a', { class: 'btn primary block', href: '#/practice/qa?p=due', style: 'margin-bottom:10px' }, `今天要复习 ${due} 张`));
    add(page, h('a', { class: 'btn soft block', href: '#/practice/qa?p=0', style: 'margin-bottom:10px' }, '从全部问答卡随机抽 10 张'));
    const dk = Object.entries(S.cards).filter(([k, v]) => v === 'dontknow' && !k.startsWith('num:')).length; // 数字卡：num: 开头的不算问答卡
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
  if (q.p === 'due') { // 今天按记忆曲线到期的卡
    const byId = {}; DATA.parts.forEach(p => partCards(p).forEach(c => { byId[c.id] = { ...c, part: p }; }));
    deck = srsDue('qa').ids.map(id => byId[id]).filter(Boolean); title = '今天要复习的问答卡';
  }
  else if (q.p === '0') { deck = shuffle(DATA.parts.flatMap(p => partCards(p).map(c => ({ ...c, part: p })))).slice(0, 10); title = '随机 10 张'; }
  else if (q.p === 'dk') { deck = DATA.parts.flatMap(p => partCards(p).filter(c => S.cards[c.id] === 'dontknow').map(c => ({ ...c, part: p }))); title = '标了「不会」的卡'; }
  else {
    part = partByNum(q.p); if (!part) { location.hash = '#/practice/qa'; return; }
    deck = partCards(part).map((c, i) => ({ ...c, part, idx: i + 1 }));
    title = `第 ${part.num} 部分 ${part.name}`;
    const f = +q.f || 0, t = +q.t || 0;
    if (f) deck = deck.slice(f - 1, t || deck.length);
  }
  add(page, h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title', style: 'font-size:22px' }, title), h('div', { class: 'sub' }, `${deck.length} 张` + (q.f ? `（第 ${q.f}${q.t && q.t !== q.f ? '–' + q.t : ''} 张）` : '')))));
  if (!deck.length) { add(page, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { html: ART_EMPTY }), h('p', null, q.p === 'due' ? '今天要复习的问答卡都复习完了。' : '这里还没有卡片。')))); return; }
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
    const aenEl = h('p', { class: 'en-text', lang: 'en' }, tx(c.aen));
    const ans = h('div', { class: 'ans', hidden: true },
      h('div', { class: 'sub' }, '中文答案'), h('p', { class: 'zh' }, tx(c.a)),
      h('div', { class: 'sub' }, '英文答案'), aenEl,
      h('div', { class: 'acts' }, speakBtn('朗读英文答案', () => c.aen, undefined, undefined, () => aenEl)), kwBox);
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
      h('div', { class: 'acts', style: 'margin-top:8px' }, speakBtn('朗读英文问题', () => c.qen, 'btn primary sm', undefined, () => qText.querySelector('.qen')), showQ, rp.button, showA), rp.el, ans, judge,
      h('div', { class: 'row', style: 'justify-content:space-between;margin-top:12px' },
        h('button', { class: 'btn ghost sm', disabled: i === 0, onclick: () => { i--; show(); } }, '‹ 上一张'),
        h('button', { class: 'btn ghost sm', onclick: () => { i++; show(); } }, '跳过 ›'))));
  }
  show();
}

/* ---------- 单词 ---------- */
function wordChips(cur) {
  const chips = sightChips(cur, x => `#/practice/words?s=${x.id}`);
  chips.appendChild(h('a', { class: 'chip' + (cur === 'mine' ? ' on' : ''), href: '#/practice/words?s=mine', role: 'tab', 'aria-selected': cur === 'mine' ? 'true' : 'false', style: 'text-decoration:none' }, `我的生词 ${myWords().length || ''}`.trim()));
  return chips;
}
/* 我的生词：在英文里点词、气泡里「加入生词」攒下来的，只存在这台设备 */
function practiceMyWords(page) {
  const list = myWords();
  add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '单词'))));
  add(page, wordChips('mine'), speedSeg());
  if (!list.length) { add(page, h('div', { style: 'margin-top:14px' }, emptyCard('还没有生词。在导游词、问答卡等英文里点任意单词，气泡里点「加入生词」就会出现在这里。'))); return; }
  const card = h('div', { class: 'card', style: 'margin-top:14px;padding:6px 16px' });
  add(page, card);
  const draw = () => {
    card.innerHTML = '';
    myWords().forEach(x => {
      const e = DICT && lookup(x.w);
      const ipa = !e ? '' : e.ipa === '~' ? '拼音名，按拼音读' : e.ipa ? `/${e.ipa}/` : '';
      const wb = h('button', { class: 'w', 'aria-label': '朗读 ' + x.w }, h('b', { lang: 'en' }, x.w), h('span', null, [ipa, e && e.mean].filter(Boolean).join(' · ') || ' '));
      wb.addEventListener('click', () => speak(x.w, null, 'en-US'));
      const del = h('button', { type: 'button', class: 'btn ghost sm', 'aria-label': '移除 ' + x.w }, '移除');
      del.addEventListener('click', () => { toggleMyWord(x.w); if (myWords().length) draw(); else route(); });
      card.appendChild(h('div', { class: 'word' }, wb, speakBtn('朗读', () => x.w), del));
    });
  };
  draw();
  if (!DICT) loadDict().then(draw, () => { });
}
function practiceWords(page, q) {
  if (q.s === 'mine') return practiceMyWords(page);
  const s = sightById(q.s) || sightById(store.get('lastSight', 'gugong')) || DATA.sights[0];
  store.set('lastSight', s.id);
  add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '单词'))));
  add(page, wordChips(s.id), speedSeg());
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
    wb.addEventListener('click', () => speak(w.en, null, 'en-US', wb.querySelector('b')));
    card.appendChild(h('div', { class: 'word' }, wb, speakBtn('朗读', () => w.en, undefined, undefined, () => wb.querySelector('b')), btn, res));
  });
  add(page, card);
}

/* ---------- 口译 ---------- */
function practiceInterp(page, q) {
  const s = sightById(q.s) || sightById(store.get('lastSight', 'gugong')) || DATA.sights[0];
  store.set('lastSight', s.id);
  const dir = q.d === 'en2zh' ? 'en2zh' : 'zh2en';
  add(page, backLink('#/practice', '练习'), h('div', { class: 'head' }, h('div', null, h('h1', { class: 'title' }, '口译'))));
  add(page, sightChips(s.id, x => `#/practice/interp?s=${x.id}&d=${dir}`));
  add(page, h('div', { class: 'seg', style: 'margin:12px 0 0' },
    h('button', { class: dir === 'zh2en' ? 'on' : '', onclick: () => { location.hash = `#/practice/interp?s=${s.id}&d=zh2en`; } }, '中译英'),
    h('button', { class: dir === 'en2zh' ? 'on' : '', onclick: () => { location.hash = `#/practice/interp?s=${s.id}&d=en2zh`; } }, '英译中')), speedSeg());
  if (window.ivInterpEntry) add(page, ivInterpEntry(s, dir)); // 模拟面试：听说模式入口
  add(page, h('div', { style: 'height:12px' }));
  s.interp[dir].forEach((it, k) => {
    const refBox = h('div', { hidden: true });
    if (dir === 'zh2en') {
      const refEn = h('p', { class: 'en-text', lang: 'en' }, tx(it.en));
      refBox.append(h('div', { class: 'sub', style: 'margin-top:10px' }, '参考英文'), refEn, h('div', { class: 'acts' }, speakBtn('朗读参考英文', () => it.en, undefined, undefined, () => refEn)));
      const rp = recPanel({ onResult: (r, el) => { refBox.hidden = false; if (r.recognized && r.transcript) el.append(h('div', { class: 'result' }, h('div', { class: 'score' }, h('span', { class: 'tag red' }, `说对 ${align(it.en, r.transcript).correct} / 共 ${align(it.en, r.transcript).total} 个词`)), diffView(align(it.en, r.transcript)))); } });
      add(page, h('div', { class: 'para' }, h('div', { class: 'meta' }, h('span', { class: 'tag red' }, `第 ${k + 1} 句`)), h('p', { class: 'zh' }, tx(it.zh)),
        h('div', { class: 'acts grid2' }, rp.button, h('button', { class: 'btn soft sm', onclick: () => { refBox.hidden = !refBox.hidden; } }, '看参考英文')), rp.el, refBox));
    } else {
      const enBox = h('p', { class: 'en-text', lang: 'en', hidden: true }, tx(it.en));
      refBox.append(h('div', { class: 'sub', style: 'margin-top:10px' }, '参考中文'), h('p', { class: 'zh' }, tx(it.zh)));
      const rp = recPanel({ lang: 'zh-CN', onResult: (r, el) => { refBox.hidden = false; enBox.hidden = false; if (r.recognized && r.transcript) el.append(h('div', { class: 'info' }, '你说的：' + r.transcript)); } });
      add(page, h('div', { class: 'para' }, h('div', { class: 'meta' }, h('span', { class: 'tag red' }, `第 ${k + 1} 句`)), enBox,
        h('div', { class: 'acts grid2' }, speakBtn('朗读英文', () => it.en, 'btn primary sm', undefined, () => enBox), rp.button,
          h('button', { class: 'btn soft sm', onclick: () => { enBox.hidden = !enBox.hidden; } }, '显示英文'),
          h('button', { class: 'btn soft sm', onclick: () => { refBox.hidden = !refBox.hidden; } }, '看参考中文')), rp.el, refBox));
    }
  });
}

/* ================================================================ 错题 */
let misFilter = '全部', misView = 'list', misOpenClose = null; // misOpenClose：收起当前展开的那道错题
function renderMistakes(page, q) {
  misOpenClose = null;
  if (q.review === '1' && misView === 'list') { misView = 'review'; history.replaceState(null, '', location.pathname + location.search + '#/mistakes'); }
  const act = activeMistakes(), due = dueMistakes(), mastered = Object.values(S.mistakes).filter(m => m.mastered);
  add(page, h('div', { class: 'head band band-mis' }, h('div', null, h('h1', { class: 'title' }, '错题'), h('div', { class: 'sub' }, `今天到期 ${due.length} · 正在复习 ${act.length} · 已掌握 ${mastered.length}`)),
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
    if (!list.length) add(page, emptyCard('还没有掌握的错题。隔 1、3、7、15、30、60 天各答对一次，就会出现在这里。'));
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
  // 详情：正确答案、为什么错；问答卡来的错题再给英文答案和朗读。点题目或「看详情」展开
  const card = m.card_id && !String(m.card_id).startsWith('bank:') ? DATA.parts.flatMap(p => partCards(p)).find(c => c.id === m.card_id) : null;
  const aenIn = card && card.aen && (m.answer || '').includes(card.aen.slice(0, 40)); // 答案里已经带英文：只给朗读按钮
  const aenEl = card && card.aen && !aenIn ? h('p', { class: 'en-text', lang: 'en' }, tx(card.aen)) : null;
  const detail = h('div', { class: 'mis-detail', hidden: true },
    m.answer ? h('div', { class: 'a' }, h('div', { class: 'sub' }, '正确答案'), tx(m.answer), aenIn ? h('div', { class: 'acts' }, speakBtn('朗读英文答案', () => card.aen)) : null) : null,
    m.note ? h('div', { class: 'a' }, h('div', { class: 'sub' }, m.source === 'card' ? '来源' : '为什么错'), tx(m.note)) : null,
    aenEl ? h('div', { class: 'a' }, h('div', { class: 'sub' }, '英文答案'), aenEl, h('div', { class: 'acts' }, speakBtn('朗读英文答案', () => card.aen, undefined, undefined, () => aenEl))) : null,
    !m.answer && !m.note && !aenEl && !aenIn ? h('div', { class: 'a sub' }, '添加时没有填答案。') : null);
  let open = false;
  // 同时只展开一道：展开这道时先收起上一道
  const setOpen = v => { open = v; detail.hidden = !open; detail.parentNode && detail.parentNode.classList.toggle('open', open); fill(); };
  const close = () => setOpen(false);
  const toggle = () => {
    if (!open && misOpenClose && misOpenClose !== close) misOpenClose();
    setOpen(!open); misOpenClose = open ? close : null;
    // 展开后把这道题的顶部挪到屏幕上方（上一道收起会让位置跳动）
    if (open) requestAnimationFrame(() => { const el = detail.parentNode; if (!el) return; const t = el.getBoundingClientRect().top; if (t < 8 || t > window.innerHeight * 0.3) window.scrollTo({ top: window.scrollY + t - 12, behavior: 'smooth' }); });
  };
  const fill = () => {
    acts.innerHTML = '';
    acts.append(h('button', { class: 'btn soft sm', onclick: toggle }, open ? '收起' : '看详情'), h('span', { class: 'grow' }));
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
      h('span', { class: 'grow' }), h('span', { class: 'dots', 'aria-label': `连续答对 ${m.correct_streak} 次` }, [0, 1, 2, 3, 4, 5].map(k => h('i', { class: k < m.correct_streak ? 'on' : '' })))),
    h('div', { class: 'q', style: 'cursor:pointer', onclick: e => { if (!e.target.closest('.rw,button')) toggle(); } }, tx(m.question)), detail, acts);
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
      h('button', { class: 'btn green', onclick: () => { reviewMistake(m, true); done.n++; done.ok++; queue.shift(); if (m.mastered) toast('60 天后还记得，已掌握'); next(); } }, '答对'));
    const show = h('button', { class: 'btn primary block', style: 'margin-top:12px' }, '看答案');
    show.addEventListener('click', () => { ans.hidden = false; judge.hidden = false; show.hidden = true; });
    const card = m.card_id ? DATA.parts.flatMap(p => partCards(p)).find(c => c.id === m.card_id) : null;
    const qEl = h('div', { class: 'q' }, tx(m.question));
    add(holder, h('div', { class: 'qa-card review' },
      h('div', { class: 'row' }, h('span', { class: 'tag red' }, `还剩 ${queue.length} 道`), h('span', { class: 'tag gold' }, m.subject), h('span', { class: 'grow' }),
        h('span', { class: 'dots' }, [0, 1, 2, 3, 4, 5].map(k => h('i', { class: k < m.correct_streak ? 'on' : '' })))),
      qEl,
      card ? h('div', { class: 'acts' }, speakBtn('朗读英文问题', () => card.qen, undefined, undefined, () => qEl)) : null,
      show, ans, judge));
  };
  next();
  add(page, h('button', { class: 'btn ghost block', style: 'margin-top:6px', onclick: () => { misView = 'list'; route(true); } }, '结束复习'));
}

/* ================================================================ 计划 */
function renderPlan(page, id) {
  if (!PAGES) PAGES = DATA.pages || [];
  const byId = Object.fromEntries(PAGES.map(p => [p.id, p]));
  const p = id && byId[id];
  const GRP = { overview: '总览', sights: '讲解景点', cards: '问答卡', raw: '原始资料' };
  const grpSlug = g => Object.keys(GRP).find(k => GRP[k] === g);
  const shown = PAGES.filter(x => !x.hidden);
  const gm = /^g-(\w+)$/.exec(id || '');
  if (gm && GRP[gm[1]]) { // 分组列表：景点、问答卡、总览、原始资料
    add(page, backLink('#/plan', '计划'), h('div', { class: 'head' }, h('h1', { class: 'title' }, GRP[gm[1]])));
    const box = h('div', { class: 'card plan-list', style: 'padding:4px 16px' });
    shown.filter(x => x.group === GRP[gm[1]]).forEach(x => box.appendChild(h('a', { href: '#/plan/' + x.id }, x.title)));
    add(page, box);
    return;
  }
  if (!p) {
    // 计划首页：一屏内看完。现在该看的月份在最上面，月份横向滑动，其余资料收成四个入口
    add(page, h('div', { class: 'head band band-plan' }, h('div', null, h('h1', { class: 'title' }, '计划')), h('button', { class: 'icon-btn', 'aria-label': '设置', onclick: openSettings, html: I.gear })));
    const months = shown.filter(x => x.group === '按月计划');
    const t = today(), mNum = x => { const mm = /^m(\d+)$/.exec(x.id); return mm ? +mm[1] : 0; };
    let cur = null, lab = '本月';
    if (t < DATA.start) { cur = months.find(x => mNum(x) === 1); lab = `${cn(DATA.start)}开始`; }
    else if (t > DATA.end) cur = months[months.length - 1];
    else cur = months.find(x => mNum(x) === +t.slice(5, 7) && t.startsWith('2027'));
    if (cur) add(page, h('a', { class: 'hint-row plan-now mc' + (mNum(cur) % 5), href: '#/plan/' + cur.id }, h('span', { class: 'grow' }, h('div', { class: 'sub' }, lab), h('b', null, cur.title)), h('span', { class: 'go' }, '打开 ›')));
    add(page, h('a', { class: 'hint-row', href: '#/plan/map' }, h('span', { class: 'grow' }, h('b', null, '知识地图')), h('span', { class: 'go' }, '打开 ›'))); // 知识地图：计划页入口
    add(page, h('div', { class: 'sec-title' }, h('span', null, '按月计划'), h('span', null, '左右滑动')));
    const strip = h('div', { class: 'month-strip' });
    months.forEach(x => { const n = mNum(x); strip.appendChild(h('a', { class: 'month mc' + (n ? n % 5 : 'x') + (x === cur ? ' cur' : ''), href: '#/plan/' + x.id }, n ? h('b', null, n, h('small', null, ' 月')) : h('b', { class: 'w' }, '全年'), h('span', null, n ? '任务和产出' : x.title))); });
    add(page, strip);
    requestAnimationFrame(() => { const c = strip.querySelector('.cur'); if (c) strip.scrollLeft += c.getBoundingClientRect().left - strip.getBoundingClientRect().left - 16; });
    add(page, h('div', { class: 'sec-title' }, h('span', null, '素材和资料')));
    const DESC = { overview: '总体计划、考试要求、素材方案、购买资料', sights: '6 个景点的导游词素材和译名表', cards: '第 7–24 部分问答参考资料', raw: '官方文件、法规和英文素材' };
    add(page, h('div', { class: 'plan-groups' }, Object.keys(GRP).map(k => {
      const n = shown.filter(x => x.group === GRP[k]).length;
      return h('a', { class: 'plan-grp pg-' + k, href: '#/plan/g-' + k }, h('b', null, GRP[k]), h('span', null, DESC[k]), h('em', null, n + ' 项'));
    })));
    return;
  }
  if (p.md === undefined && p.txt === undefined) { // 正文按需取：下载过的存在手机里
    add(page, backLink('#/plan', '计划'), h('div', { class: 'card' }, h('div', { class: 'empty' }, h('p', null, '正在打开…'))));
    cachedJson(`p/${p.id}.json?v=${VER}`).then(x => { Object.assign(p, x); route(true); }).catch(() => {
      page.innerHTML = '';
      add(page, backLink('#/plan', '计划'), emptyCard('这一页没有打开，可能是网络慢。'), h('button', { class: 'btn primary block', style: 'margin-top:10px', onclick: () => route() }, '重新加载'));
    });
    return;
  }
  const parent = p.parent ? byId[p.parent] : null;
  const gs = !parent && p.group !== '按月计划' ? grpSlug(p.group) : null;
  add(page, backLink(parent ? '#/plan/' + parent.id : gs ? '#/plan/g-' + gs : '#/plan', parent ? parent.title : gs ? GRP[gs] : '计划'));
  const doc = h('article', { class: 'doc' });
  if (p.txt !== undefined) add(doc, h('h1', null, p.title), h('div', { class: 'raw' }, tx(p.txt)));
  else doc.innerHTML = window.marked ? marked.parse(p.md, { gfm: true }) : '<pre></pre>';
  if (!window.marked && p.txt === undefined) doc.querySelector('pre').textContent = p.md;
  // 手机上表格改成一行一张小卡片：第一列做标题，其余各列前面带上表头，比左右挤着的表格好读
  const narrow = window.matchMedia('(max-width: 700px)').matches;
  doc.querySelectorAll('table').forEach(t => {
    const heads = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim());
    const rows = [...t.querySelectorAll('tbody tr')];
    if (narrow && rows.length && heads.length >= 2) {
      const list = h('div', { class: 'tcards' });
      rows.forEach(tr => {
        const cells = [...tr.children];
        const card = h('div', { class: 'tcard' });
        const first = h('div', { class: 'tc-t' }); first.innerHTML = cells[0] ? cells[0].innerHTML : '';
        card.appendChild(first);
        cells.slice(1).forEach((td, i) => {
          if (!td.textContent.trim()) return;
          const row = h('div', { class: 'tc-r' });
          if (heads.length > 2) row.appendChild(h('span', { class: 'tc-k' }, heads[i + 1] || ''));
          const v = h('div', { class: 'tc-v' }); v.innerHTML = td.innerHTML; row.appendChild(v);
          card.appendChild(row);
        });
        list.appendChild(card);
      });
      t.replaceWith(list);
      return;
    }
    const w = h('div', { class: 'tbl' }); t.parentNode.insertBefore(w, t); w.appendChild(t);
  });
  const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT); const hits = [];
  while (walker.nextNode()) if (walker.currentNode.nodeValue.includes('待核对') && !walker.currentNode.parentNode.closest('mark')) hits.push(walker.currentNode);
  hits.forEach(n => n.replaceWith(tx(n.nodeValue)));
  doc.querySelectorAll('a[href^="http"]').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  doc.querySelectorAll('a[href^="files/"]').forEach(a => { a.target = '_blank'; });
  doc.querySelectorAll('a[href^="#plan/"]').forEach(a => { a.setAttribute('href', '#/' + a.getAttribute('href').slice(1)); });
  doc.querySelectorAll('li > input[type=checkbox]').forEach(cb => {
    // 勾选框之外的文字、链接和缩进子列表收进一个容器，子列表才会排在文字下面
    const li = cb.parentNode, body = h('div', { class: 'task-body' });
    while (cb.nextSibling) body.appendChild(cb.nextSibling);
    li.appendChild(body);
  });
  doc.querySelectorAll('input[type=checkbox]').forEach((cb, i) => {
    const key = `ck:${p.id}:${i}`, ck = store.get('planChecks', {});
    cb.disabled = false; cb.checked = !!ck[key];
    const li = cb.closest('li'); if (li) li.classList.toggle('done', cb.checked);
    cb.setAttribute('aria-label', '标记完成');
    cb.addEventListener('change', () => { const c = store.get('planChecks', {}); if (cb.checked) c[key] = 1; else delete c[key]; store.set('planChecks', c); if (li) li.classList.toggle('done', cb.checked); });
  });
  const tabs = sectionize(doc, p.id);
  add(page, doc);
  if (tabs) tabs();
  const list = p.hidden ? PAGES.filter(x => x.hidden && x.parent === p.parent) : shown.filter(x => x.group === p.group);
  const k = list.indexOf(p), prev = list[k - 1], next = list[k + 1];
  add(page, h('div', { class: 'pager' },
    prev ? h('a', { href: '#/plan/' + prev.id }, h('span', null, '上一页'), prev.title) : h('span'),
    next ? h('a', { class: 'next', href: '#/plan/' + next.id }, h('span', null, '下一页'), next.title) : null));
}

/** 长文档按章节分成标签：一次只显示一章，标签条吸顶。
 *  二级标题有 3 个以上才分；某章下面几乎只有三级标题时（如「要看的资料」下的笔试、面试），三级标题各自成一个标签。
 *  上次选的标签记在本机 planTab。返回一个函数，文档放进页面后调用，用来滚到上次的位置。 */
function sectionize(doc, pid) {
  const kids = [...doc.children];
  if (kids.filter(e => e.tagName === 'H2').length < 3) return null;
  const head = [], secs = []; let cur = null;
  kids.forEach(e => { if (e.tagName === 'H2') secs.push(cur = { hd: e, els: [] }); else if (cur) cur.els.push(e); else head.push(e); });
  const out = [];
  secs.forEach(sc => {
    const h3 = sc.els.map((e, i) => e.tagName === 'H3' ? i : -1).filter(i => i >= 0);
    if (h3.length >= 2 && h3[0] <= 1) {
      const intro = sc.els.slice(0, h3[0]);
      h3.forEach((st, k) => out.push({ hd: sc.els[st], els: (k === 0 ? intro : []).concat(sc.els.slice(st + 1, h3[k + 1] !== undefined ? h3[k + 1] : sc.els.length)) }));
    } else out.push(sc);
  });
  const label = t => t.trim().replace(/^[一二三四五六七八九十]+、\s*/, '').replace(/^\d+\.\s*/, '').replace(/^先读一遍/, '');
  const saved = store.get('planTab', {})[pid];
  let on = Math.min(Math.max(saved || 0, 0), out.length - 1);
  const strip = h('div', { class: 'chips scroll doc-tabs', role: 'tablist' });
  const panels = out.map(sc => { const d = h('div', { class: 'doc-panel', role: 'tabpanel' }); sc.els.forEach(e => d.appendChild(e)); sc.hd.remove(); return d; });
  const btns = out.map((sc, i) => h('button', { type: 'button', role: 'tab', class: 'chip', onclick: () => pick(i, true) }, label(sc.hd.textContent)));
  btns.forEach(b => strip.appendChild(b));
  function pick(i, user) {
    on = i;
    btns.forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
    panels.forEach((d, k) => { d.hidden = k !== i; });
    const T = store.get('planTab', {}); T[pid] = i; store.set('planTab', T);
    if (user) {
      btns[i].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      const top = strip.getBoundingClientRect().top;
      if (top < 0 || strip.classList.contains('stuck')) window.scrollTo({ top: window.scrollY + doc.querySelector('.doc-tabs-anchor').getBoundingClientRect().top - 4 });
    }
  }
  doc.innerHTML = '';
  head.forEach(e => doc.appendChild(e));
  doc.appendChild(h('div', { class: 'doc-tabs-anchor' }));
  doc.appendChild(strip);
  panels.forEach(d => doc.appendChild(d));
  pick(on, false);
  return () => { if (on) requestAnimationFrame(() => btns[on].scrollIntoView({ inline: 'center', block: 'nearest' })); };
}

/* ================================================================ 启动 */
async function boot() {
  try {
    DATA = await cachedJson('data.json?v=' + VER);
    // 数据从手机里读很快，可能比后面几个脚本（题库、资料、面试）还先好：等页面脚本都加载完再画页面
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  } catch (e) {
    $('#view').innerHTML = '<div class="page"><div class="card"><div class="empty"><p>数据没有加载出来，联网后刷新一下。</p></div></div></div>';
    return;
  }
  srsMigrate();
  route();
  updatePill();
  setTimeout(cleanOldCache, 8000);
  // 空闲时预先下载：点词词典、本月和下个月的计划页、六个景点素材页，存进手机，第一次点开也不用等
  setTimeout(() => {
    loadDict().catch(() => { });
    const m = +today().slice(5, 7), ids = [m, m % 12 + 1].map(x => 'm' + String(x).padStart(2, '0')).concat((DATA.sights || []).map(x => x.id), ['months', 'prep']);
    ids.forEach((id, i) => { if ((DATA.pages || []).some(p => p.id === id)) setTimeout(() => cachedBuf(`p/${id}.json?v=${VER}`).catch(() => { }), i * 300); });
  }, 6000);
  if (S.tok) pull();
  setInterval(() => { if (S.queue.length && canSync()) flush(); }, 30000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
}
boot();
