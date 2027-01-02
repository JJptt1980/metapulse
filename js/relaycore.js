/* 備案同步的純函數（沒有畫面、沒有網路；tests/relay.test.js 測）
 * - 金鑰與頻道名都從使用者設的「同步密碼」用 PBKDF2 推出來（兩支手機設同一個密碼就對得上）
 * - 內容先 gzip 再 AES-GCM 加密，伺服器只看得到亂碼
 * - 只送「上次同步後有改到的」記錄（差異），太長就切成幾塊 */
import { COLS } from './sync.js';

const SALT = 'metapulse-relay-v1', ITER = 310000;
export const CHUNK = 3000;   // 實測 ntfy.envs.net、ntfy.adminforge.de：4096 字以上會變成附件，所以一塊 3000 字

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = u8 => [...u8].map(x => x.toString(16).padStart(2, '0')).join('');

/** 密碼 → { keyB64（AES 金鑰）, topic（頻道名） }；密碼不會存下來 */
export async function deriveKeys(pass) {
  const base = await crypto.subtle.importKey('raw', enc.encode(String(pass)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(SALT), iterations: ITER, hash: 'SHA-256' }, base, 384));
  return { keyB64: b64(bits.slice(0, 32)), topic: 'mp' + hex(bits.slice(32, 48)) };
}
const aesKey = keyB64 => crypto.subtle.importKey('raw', unb64(keyB64), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function gz(u8, mode) {
  const cs = mode === 'c' ? new CompressionStream('gzip') : new DecompressionStream('gzip');
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(cs)).arrayBuffer());
}

/** 物件 → 加密字串（base64：12 bytes iv ＋ 密文） */
export async function seal(obj, keyB64) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyB64), await gz(enc.encode(JSON.stringify(obj)), 'c')));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return b64(out);
}
/** 加密字串 → 物件；密碼不對或被改過會丟錯 */
export async function open(str, keyB64) {
  const u = unb64(str);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, await aesKey(keyB64), u.subarray(12));
  return JSON.parse(dec.decode(await gz(new Uint8Array(pt), 'd')));
}

/** 加密字串切塊：每塊是一則訊息的內容（JSON 字串） */
export function chunk(id, dev, str, size = CHUNK) {
  const n = Math.max(1, Math.ceil(str.length / size)), out = [];
  for (let i = 0; i < n; i++) out.push(JSON.stringify({ v: 1, id, d: dev, n, i, p: str.slice(i * size, (i + 1) * size) }));
  return out;
}
/** 收到一塊：放進 parts（{id:{n,t,p:{}}}），湊齊了回傳完整字串，否則回傳 null */
export function collect(parts, m, now = Date.now()) {
  if (!m || m.v !== 1 || !m.id || !(m.n >= 1) || !(m.i >= 0) || m.i >= m.n || typeof m.p !== 'string') return null;
  const e = parts[m.id] = parts[m.id] || { n: m.n, t: now, p: {} };
  e.p[m.i] = m.p;
  if (Object.keys(e.p).length < e.n) return null;
  let s = ''; for (let i = 0; i < e.n; i++) { if (e.p[i] == null) return null; s += e.p[i]; }
  delete parts[m.id];
  return s;
}
/** 超過 maxAge 還湊不齊的塊丟掉 */
export function pruneParts(parts, now = Date.now(), maxAge = 12 * 3600000) {
  for (const k of Object.keys(parts)) if (now - parts[k].t > maxAge) delete parts[k];
  return parts;
}

/* ---------- 差異：跟「上次同步時」的快照比 ---------- */
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
/** 整份資料的快照：每筆記錄一個短雜湊 */
export function snapOf(S) {
  const o = {};
  for (const c of COLS) for (const x of S[c] || []) if (x && x.id != null) o[c + ':' + x.id] = hash(JSON.stringify(x));
  for (const x of S.activity || []) if (x && x.date) o['act:' + x.date] = hash(JSON.stringify(x));
  for (const k of Object.keys(S.deleted || {})) o['del:' + k] = 1;
  o.profile = hash(JSON.stringify(S.profile || {})); o.prefs = hash(JSON.stringify(S.prefs || {}));
  return o;
}
/** 跟快照比，有改到的才放進來；沒改到回傳 null */
export function diffState(S, snap) {
  snap = snap || {};
  const d = { ts: +S.ts || 0 }; let any = false;
  for (const c of COLS) {
    const l = (S[c] || []).filter(x => x && x.id != null && snap[c + ':' + x.id] !== hash(JSON.stringify(x)));
    if (l.length) { d[c] = l; any = true; }
  }
  const act = (S.activity || []).filter(x => x && x.date && snap['act:' + x.date] !== hash(JSON.stringify(x)));
  if (act.length) { d.activity = act; any = true; }
  const del = {}; for (const [k, t] of Object.entries(S.deleted || {})) if (!snap['del:' + k]) del[k] = t;
  if (Object.keys(del).length) { d.deleted = del; any = true; }
  if (snap.profile !== hash(JSON.stringify(S.profile || {}))) { d.profile = S.profile; any = true; }
  if (snap.prefs !== hash(JSON.stringify(S.prefs || {}))) { d.prefs = S.prefs; any = true; }
  return any ? d : null;
}
/* 只比量測的數字和時間：欄位順序、備註變了不算改過 */
const BODY = ['date', 'time', 'wt', 'sys', 'dia', 'pul', 'fat', 'mus', 'vis', 'bage', 'bmr'];
/** 還沒送過的量測（體重、血壓、體脂）：只看最近 7 天，已送過的記在 sent { id: 雜湊 }。
 * 回傳 { entries: 要送的, sent: 送完後的新記號 }（純函數，不改傳進來的東西） */
export function bodyDiff(S, sent, now = Date.now()) {
  const t = new Date(now - 7 * 864e5), cut = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
  const old = sent || {}, out = { entries: [], sent: {} };
  for (const e of S.entries || []) {
    if (!e || e.id == null || !(e.date >= cut) || !(e.wt > 0 || e.sys > 0 || e.fat > 0)) continue;
    const k = String(e.id), v = hash(BODY.map(f => e[f] || 0).join('|'));
    if (old[k] !== v) out.entries.push(e);
    out.sent[k] = v;
  }
  return out;
}
/** 收發站是不是全都在自己的 Tailscale 裡（公開的轉信站不算） */
export const allPrivate = hosts => hosts.length > 0 && hosts.every(h => { try { return new URL(h).hostname.endsWith('.ts.net'); } catch (e) { return false; } });

/** 收到別台的差異後，把那些記錄記進快照（下次就不會再送回去） */
export function snapAdd(snap, d) {
  const s = snapOf({ ...d, profile: d.profile || {}, prefs: d.prefs || {} });
  for (const k of Object.keys(s)) if ((k !== 'profile' || d.profile) && (k !== 'prefs' || d.prefs)) snap[k] = s[k];
  return snap;
}
