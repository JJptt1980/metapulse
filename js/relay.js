/* 備案同步：Google Drive 送不到（或沒連 Drive）時，把「有改到的記錄」加密後送到轉信站（ntfy），
 * 另一支手機設同一個同步密碼就收得到。做法同酷澎腳本：
 * - 待送清單（每塊一個編號），所有轉信站同時送；哪台失敗就每 2 分鐘補送那台，最多 12 小時
 * - 收的時候每台都收、用編號去重複，切塊的湊齊了才解密合併
 * - 不送診斷；伺服器只看得到亂碼，頻道名也是從密碼推出來的
 * - 收發站在自己的 Tailscale 裡時：新的體重、血壓、體脂一存進來就送，不等 Google Drive
 * 只動 metapulse-local（L.relay*），不碰別的 localStorage key */
import { S, L, commitLocal, replaceState, onChange } from './state.js';
import { normalizeState } from './storage.js';
import { mergeStates, sameData, COLS } from './sync.js';
import { onDrive, linked } from './drive.js';
import { deriveKeys, seal, open, chunk, collect, pruneParts, snapOf, diffState, snapAdd, bodyDiff, allPrivate } from './relaycore.js';
import { isMine, sendEats } from './eats.js';

export const DEFAULT_HOSTS = ['https://ntfy.envs.net', 'https://ntfy.adminforge.de'];
const KEEP = 12 * 3600000, EVERY = 2 * 60000;
const R = () => (L.relay = L.relay || {});
export const relayOn = () => !!(R().on && R().key && R().topic);
export const relayHosts = () => (Array.isArray(R().hosts) && R().hosts.length ? R().hosts : DEFAULT_HOSTS).map(x => String(x).trim().replace(/\/+$/, '')).filter(x => /^https:\/\//.test(x));
export const pendingCount = () => (R().out || []).filter(x => Date.now() - x.t < KEEP).length;
const dev = () => R().dev || (R().dev = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).slice(0, 12));

const subs = new Set();
export const onRelay = fn => subs.add(fn);
const emit = () => subs.forEach(f => { try { f(); } catch (e) { console.error(e); } });

/** 開啟：從密碼推金鑰和頻道（密碼不存），快照從現在開始算 */
export async function relayEnable(pass, hosts) {
  const k = await deriveKeys(pass);
  if (R().eatsTopic !== k.topic) R().eatsSent = {};      // 換了密碼＝換了頻道，用餐時間重新送
  R().eatsTopic = k.topic;
  Object.assign(R(), { on: true, key: k.keyB64, topic: k.topic, hosts: hosts && hosts.length ? hosts : R().hosts, out: R().out || [], since: {}, body: {} });
  dev();
  if (!R().snap) R().snap = snapOf(S);
  commitLocal(); emit(); relayPoll();
}
export function relayDisable() {
  Object.assign(R(), { on: false, key: '', topic: '', out: [], parts: {}, since: {}, seen: [] });
  commitLocal(); emit();
}
export function relaySetHosts(list) { R().hosts = list; commitLocal(); emit(); }

/** 加密、切塊，放進待送清單 */
async function putOut(d) {
  const id = dev() + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const parts = chunk(id, dev(), await seal(d, R().key)), now = Date.now();
  R().out = (R().out || []).filter(x => now - x.t < KEEP).concat(parts.map((body, i) => ({ k: id + '.' + i, t: now, body, ok: {} }))).slice(-500);
}

/** 新的體重、血壓、體脂：馬上送，不管 Drive 成不成功（沒連 Drive 時本來就每次修改都送，不用這條） */
let bodyBusy = false;
export async function relayBody() {
  if (!relayOn() || !linked() || bodyBusy || !allPrivate(relayHosts())) return;
  const b = bodyDiff(S, R().body);
  if (!b.entries.length) return;
  bodyBusy = true;
  try { await putOut({ ts: +S.ts || 0, entries: b.entries }); R().body = b.sent; R().bodyAt = Date.now(); commitLocal(); emit(); }
  catch (e) { console.error('relay body', e); }
  finally { bodyBusy = false; }
  relayFlush();
  bodySoon();   // 加密時又存了新的：再看一次，沒有就停
}

/** 設定畫面用：體重、血壓、體脂現在會不會自動傳、上次什麼時候送出 */
export const bodyInfo = () => ({ on: relayOn() && allPrivate(relayHosts()), at: R().bodyAt || 0 });

/** 把上次同步後改到的記錄放進待送清單 */
let busy = false;
export async function relayQueue() {
  if (!relayOn() || busy) return;
  busy = true;
  try {
    const d = diffState(S, R().snap);
    if (!d) return;
    const snap = snapOf(S);
    await putOut(d);
    R().snap = snap;
    commitLocal(); emit();
  } catch (e) { console.error('relay queue', e); }
  finally { busy = false; }
  relayFlush();
}

let flushing = false, flushAgain = false;
export async function relayFlush() {
  if (!relayOn()) return;
  if (flushing) { flushAgain = true; return; }   // 正在送：送完馬上再送一輪，不用等 2 分鐘
  const hosts = relayHosts(), now = Date.now();
  const box = (R().out || []).filter(x => now - x.t < KEEP);
  if (!box.length) { if ((R().out || []).length) { R().out = []; commitLocal(); emit(); } return; }
  flushing = true;
  try {
    await Promise.all(box.flatMap(x => hosts.filter(h => !(x.ok && x.ok[h])).map(async h => {
      try {
        const r = await fetch(h + '/' + R().topic, { method: 'POST', body: x.body });
        if (r.ok) { const it = (R().out || []).find(y => y.k === x.k); if (it) it.ok = { ...(it.ok || {}), [h]: 1 }; }
      } catch (e) { /* 這台送不到：下次再補 */ }
    })));
    R().out = (R().out || []).filter(y => Date.now() - y.t < KEEP && !hosts.every(h => y.ok && y.ok[h]));
    commitLocal(); emit();
  } finally { flushing = false; if (flushAgain) { flushAgain = false; relayFlush(); } }
}

/* 用餐時間傳給自己的 Mac（eats.js）：跟 Drive 有沒有連無關；使用者在設定打開才送 */
export const eatsHosts = () => relayHosts().filter(isMine);
export const eatsOn = () => !!(relayOn() && R().eats && eatsHosts().length);
/** 打開時全部重送一次：Mac 那邊的資料不見了，關掉再打開就會補齊 */
export function setEats(on) {
  R().eats = !!on;
  if (on) for (const m of Object.values(R().eatsSent || {})) for (const id of Object.keys(m)) m[id] = '';
  commitLocal(); emit();
  return on ? relayEats() : Promise.resolve();
}
export const eatsInfo = () => ({ on: !!R().eats, at: R().eatsAt || 0 });
let eating = false;
export async function relayEats() {
  if (!eatsOn() || eating) return;
  eating = true;
  const { topic, key } = R();
  try {
    const done = await sendEats({ meals: S.meals, sent: R().eatsSent, hosts: eatsHosts(), key, dev: dev(),
      post: async (h, body) => {
        const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
        try { return (await fetch(h + '/' + topic, { method: 'POST', body, signal: c.signal })).ok; } catch (e) { return false; }   // Mac 沒開：下次再送
        finally { clearTimeout(t); }
      } });
    if (Object.keys(done).length && R().topic === topic) { R().eatsSent = { ...R().eatsSent, ...done }; R().eatsAt = Date.now(); commitLocal(); emit(); }
  } catch (e) { console.error('relay eats', e); }
  finally { eating = false; }
}

/** 收：每台都收、用編號去重複；湊齊就解密合併 */
let polling = false;
export async function relayPoll() {
  if (!relayOn() || polling) return;
  polling = true;
  try {
    relayFlush();
    const r = R(); r.since = r.since || {}; r.parts = pruneParts(r.parts || {}); r.seen = r.seen || [];
    const seen = new Set(r.seen), full = [];
    for (const h of relayHosts()) {
      try {
        const res = await fetch(h + '/' + r.topic + '/json?poll=1&since=' + encodeURIComponent(r.since[h] || '12h'));
        if (!res.ok) continue;
        for (const line of (await res.text()).split('\n')) {
          if (!line) continue;
          let m; try { m = JSON.parse(line); } catch (e) { continue; }
          if (m.event !== 'message') continue;
          r.since[h] = m.id;
          let p; try { p = JSON.parse(m.message); } catch (e) { continue; }
          if (!p || p.d === dev()) continue;
          const k = p.id + '.' + p.i;
          if (seen.has(k)) continue;
          seen.add(k);
          const s = collect(r.parts, p);
          if (s) full.push(s);
        }
      } catch (e) { /* 這台連不上：用別台的 */ }
    }
    r.seen = [...seen].slice(-1500);
    for (const s of full) {
      try {
        const d = await open(s, r.key);
        if (d.eats) continue;      // 另一支手機送給 Mac 的用餐時間，手機不用收
        const merged = normalizeState(mergeStates(JSON.parse(JSON.stringify(S)), { meals: [], deleted: {}, ...d }));
        merged.ts = Math.max(+S.ts || 0, +d.ts || 0);
        if (!sameData(merged, S)) replaceState(merged, true);
        // 記進快照時用「存進手機後」的版本（normalizeState 會整理欄位），否則下次會把收到的又送回去
        const got = { ...d };
        for (const c of COLS) if (d[c]) { const ids = new Set(d[c].map(x => String(x.id))); got[c] = (S[c] || []).filter(x => ids.has(String(x.id))); }
        if (d.activity) { const ds = new Set(d.activity.map(x => x.date)); got.activity = (S.activity || []).filter(x => ds.has(x.date)); }
        if (d.profile) got.profile = S.profile;
        if (d.prefs) got.prefs = S.prefs;
        r.snap = snapAdd(r.snap || {}, got);
        if (got.entries) r.body = { ...(r.body || {}), ...bodyDiff({ entries: got.entries }, {}).sent };   // 收到的不再送回去
      } catch (e) { console.error('relay open', e); }   // 密碼不同或內容壞掉：略過
    }
    commitLocal(); emit();
  } finally { polling = false; }
}

/* ---------- 什麼時候送 ---------- */
let qt = null;
const queueSoon = (ms = 2000) => { clearTimeout(qt); qt = setTimeout(relayQueue, ms); };
let bt = null;
const bodySoon = (ms = 200) => { clearTimeout(bt); bt = setTimeout(relayBody, ms); };
export function initRelay() {
  onChange(() => bodySoon());
  // 沒連 Drive：每次修改都走轉信站；有連 Drive：Drive 存成功就更新快照，存失敗才走轉信站
  onChange(ev => { if (relayOn() && (!ev || !ev.remote) && !linked()) queueSoon(); });
  onDrive((t, ev) => {
    if (!relayOn()) return;
    if (ev === 'pushed' || ev === 'synced') { R().snap = snapOf(S); commitLocal(); }
    if (ev === 'push-failed' || ev === 'need-auth') queueSoon(500);
  });
  let et = null;
  onChange(() => { if (eatsOn()) { clearTimeout(et); et = setTimeout(relayEats, 3000); } });
  setTimeout(relayEats, 5000);
  setInterval(relayEats, EVERY);
  setInterval(relayPoll, EVERY);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { relayPoll(); relayEats(); } });
  setTimeout(relayPoll, 3000);
  bodySoon(3000);   // 上次還沒送就被關掉的，打開時補送
}
