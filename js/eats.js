/* 用餐時間傳給使用者自己的 Mac（純函數，tests/eats.test.js 測；什麼時候送在 relay.js）
 * - 只送 .ts.net 結尾的主機（使用者自己的私人網路），不送公開轉信站
 * - 用獨立欄位 eats：{ eats: [{ id, group, at, name } 或 { id, del: 1 }] }，不含熱量、照片、體重；
 *   不可以放進 meals，否則另一支手機會把少了欄位的餐合併進去
 * - 已送的記在 sent[主機]＝{ 餐點 id: 雜湊 }，整批送成功才更新，沒成功下次整批再送（收的那邊用 id 去重複） */
import { seal, chunk } from './relaycore.js';

export const EATS_DAYS = 60;

export const isMine = url => { try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.endsWith('.ts.net'); } catch (e) { return false; } };

const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

/** 跟上次送出的比：list＝這次要送的，sent＝送成功後要記下的 */
export function eatsDiff(meals, sent, now = Date.now()) {
  sent = sent || {};
  const list = [], next = {}, alive = new Set(), from = now - EATS_DAYS * 86400000;
  for (const m of meals || []) {
    if (!m || m.id == null || m.pending) continue;      // 先存、還沒吃的不送；送過又改回還沒吃＝刪掉
    const id = String(m.id), x = { id, group: m.group || '', at: m.at, name: m.name || '' }, k = hash(JSON.stringify(x));
    alive.add(id);
    const recent = new Date(m.at).getTime() >= from;
    if (!recent && !(id in sent)) continue;             // 太久以前、也沒送過：不送
    if (sent[id] !== k) list.push(x);
    if (recent) next[id] = k;                           // 送過但已經太久：不用再記，也不算刪掉
  }
  for (const id of Object.keys(sent)) if (!alive.has(id)) list.push({ id, del: 1 });
  return { list, sent: next };
}

/** 送給每台自己的 Mac；post(主機, 內容) 回傳有沒有成功。回傳 { 主機: 新的已送記錄 }，只列有成功的 */
export async function sendEats({ meals, sent, hosts, key, dev, post, now = Date.now() }) {
  const done = {};
  for (const h of (hosts || []).filter(isMine)) {
    const d = eatsDiff(meals, (sent || {})[h], now);
    if (!d.list.length) continue;
    const id = dev + '-e' + now.toString(36) + Math.random().toString(36).slice(2, 5);
    let ok = true;
    for (const body of chunk(id, dev, await seal({ eats: d.list }, key))) if (!await post(h, body)) { ok = false; break; }
    if (ok) done[h] = d.sent;
  }
  return done;
}
