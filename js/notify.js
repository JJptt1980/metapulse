/* 手機通知（只在 MetaPulse app 裡有；網頁版只顯示卡片）
 * - 服藥：每天固定時間（S.prefs.meds）；滑不掉（ongoing），按「已服用」才收掉；沒按每 30 分鐘再提醒，最多 3 次（7300 起）
 * - 注射：下次注射日早上（L.notify.doseRemindAt，預設 09:00）
 * - 斷食：階段轉換與達標（或每小時），勿擾時段不發（L.notify.freq／quietStart／quietEnd）
 * 每次資料變動後重新排程（先取消自己的，再排）。 */
import { S, L } from './state.js';
import { capPlugin } from './health.js';
import { nextDose } from './records.js';
import { localDate } from './points.js';
import { fastNotes, hourlyMessage } from './fasting.js';
import { FASTING } from './config.js';
import { HOURLY_MESSAGES } from './messages.js';
import { fastInfo } from './ui/fasting.js';

const MED_BASE = 7000, DOSE_ID = 7100, FAST_BASE = 7200, FAST_MAX = 40;
const AGAIN_BASE = 7300, AGAIN_N = 3, AGAIN_MIN = 30;   // 服藥再提醒：每顆藥 3 個 id（7300～7449）
const STAY = { ongoing: true, autoCancel: false };   // 服藥通知：滑不掉、點了也不消失
const plugin = () => capPlugin('LocalNotifications');
export const canNotify = () => !!plugin();

let asked = false;
async function allowed(P) {
  try {
    let p = await P.checkPermissions();
    if (p.display !== 'granted' && !asked) { asked = true; p = await P.requestPermissions(); }
    return p.display === 'granted';
  } catch (e) { return false; }
}

/** 要求通知權限（常駐提醒卡開啟時用） */
export async function askNotify() { const P = plugin(); return P ? allowed(P) : false; }

/** 通知狀態（設定頁顯示用）：web＝網頁版；display＝是否允許通知；exact＝是否允許準時鬧鐘（Android 12 以上） */
export async function notifyStatus() {
  const P = plugin(); if (!P) return { web: true };
  let display = 'prompt', exact = 'granted', pending = 0;
  try { display = (await P.checkPermissions()).display; } catch (e) { /* 舊版外掛 */ }
  try { if (P.checkExactNotificationSetting) exact = (await P.checkExactNotificationSetting()).exact_alarm; } catch (e) { /* Android 11 以下沒有這項 */ }
  try { pending = ((await P.getPending()).notifications || []).length; } catch (e) { /* 略過 */ }
  return { web: false, display, exact, pending };
}
/** 打開手機的「準時鬧鐘」權限設定 */
export async function openExactSetting() { const P = plugin(); if (P && P.changeExactNotificationSetting) await P.changeExactNotificationSetting(); }
/** 10 秒後跳一則測試通知 */
export async function testNotify() {
  const P = plugin(); if (!P) throw new Error('網頁版不會發通知，請在 MetaPulse app 裡試');
  if (!(await allowed(P))) throw new Error('手機沒有允許 MetaPulse 發通知');
  await P.schedule({ notifications: [{ id: 7199, title: 'MetaPulse 測試通知', body: '看到這則就代表通知正常。', schedule: { at: new Date(Date.now() + 10000), allowWhileIdle: true } }] });
}

let timer = null, scheduled = true;   // scheduled：上次有排通知（沒有東西要排時也要先取消舊的）
/** 資料變動後呼叫（會延後一點再排，避免連續修改時重複排程） */
export function scheduleSoon() { clearTimeout(timer); timer = setTimeout(() => { schedule().catch(() => {}); }, 1500); }

export async function schedule() {
  const P = plugin(); if (!P) return { ok: false, reason: 'web' };
  const meds = (S.prefs.meds || []).filter(m => m && m.name && /^\d{2}:\d{2}$/.test(m.time));
  const nd = nextDose(S.entries, localDate(new Date()));
  const N = L.notify || {};
  const fi = fastInfo(), fn = fastNotes(fi, Date.now(), N.freq || 'phase', N.quietStart || '23:00', N.quietEnd || '07:00').slice(0, FAST_MAX);
  if (!meds.length && !nd && !fn.length && !scheduled) return { ok: true, count: 0 };
  if (!(await allowed(P))) return { ok: false, reason: 'denied' };
  const ids = [];
  for (let i = 0; i < 50; i++) ids.push({ id: MED_BASE + i });
  for (let i = 0; i < 50 * AGAIN_N; i++) ids.push({ id: AGAIN_BASE + i });
  for (let i = 0; i < FAST_MAX; i++) ids.push({ id: FAST_BASE + i });
  ids.push({ id: DOSE_ID });
  try { await P.cancel({ notifications: ids }); } catch (e) { /* 第一次沒有可取消的 */ }
  const list = meds.slice(0, 50).map((m, i) => {
    const [hh, mm] = m.time.split(':').map(Number);
    return { id: MED_BASE + i, title: '該吃藥了：' + m.name, body: m.time + ' 的藥，吃完到 MetaPulse 按「已服用」。', ...STAY, schedule: { on: { hour: hh, minute: mm }, allowWhileIdle: true } };
  });
  /* 再提醒：今天還沒按「已服用」的排今天的，否則排明天的（每次開 App、改資料都會重排） */
  const now = new Date(), today0 = localDate(now);
  meds.slice(0, 50).forEach((m, i) => {
    const [hh, mm] = m.time.split(':').map(Number);
    const taken = (S.medLog || []).some(x => x.med === m.id && x.date === today0);
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (taken ? 1 : 0), hh, mm);
    for (let k = 1; k <= AGAIN_N; k++) {
      const at = new Date(day.getTime() + k * AGAIN_MIN * 60000);
      if (at > now) list.push({ id: AGAIN_BASE + i * AGAIN_N + k - 1, title: '還沒吃藥：' + m.name, body: m.time + ' 的藥還沒按「已服用」。吃完到 MetaPulse 按一下，提醒就會停。', ...STAY, schedule: { at, allowWhileIdle: true } });
    }
  });
  if (nd && nd.left >= 0) {
    const [hh, mm] = (L.notify && L.notify.doseRemindAt || '09:00').split(':').map(Number);
    const [y, mo, d] = nd.due.split('-').map(Number);
    const at = new Date(y, mo - 1, d, hh, mm);
    if (at > new Date()) list.push({ id: DOSE_ID, title: '今天要注射', body: '建議部位：' + nd.site + '。打完到 MetaPulse 記錄。', schedule: { at, allowWhileIdle: true } });
  }
  fn.forEach((x, i) => {
    const h0 = Math.round(x.hours);
    const n = x.kind === 'done' ? { title: '斷食達標：' + h0 + ' 小時', body: '可以準備吃東西了。累了就休息，斷食不需要逞強。' }
      : x.kind === 'stage' ? { title: '斷食 ' + h0 + ' 小時・' + FASTING.stages[x.index].short, body: '身體現在：' + FASTING.stages[x.index].text }
      : { title: '斷食 ' + h0 + ' 小時', body: hourlyMessage(x.hours + 0.01, fi.start, HOURLY_MESSAGES) };
    list.push({ id: FAST_BASE + i, ...n, schedule: { at: new Date(x.at), allowWhileIdle: true } });
  });
  if (list.length) await P.schedule({ notifications: list });
  // 今天已經按「已服用」的藥：把已經跳出來的「該吃藥了」通知收掉（排程不動，明天照常提醒）
  const today = localDate(new Date());
  const done = [];
  meds.slice(0, 50).forEach((m, i) => { if ((S.medLog || []).some(x => x.med === m.id && x.date === today)) { done.push({ id: MED_BASE + i }); for (let k = 0; k < AGAIN_N; k++) done.push({ id: AGAIN_BASE + i * AGAIN_N + k }); } });
  for (let i = Math.min(meds.length, 50); i < 50; i++) { done.push({ id: MED_BASE + i }); for (let k = 0; k < AGAIN_N; k++) done.push({ id: AGAIN_BASE + i * AGAIN_N + k }); }   // 刪掉的藥：滑不掉的通知也要收
  if (P.removeDeliveredNotifications) { try { await P.removeDeliveredNotifications({ notifications: done }); } catch (e) { /* 舊版外掛 */ } }
  scheduled = list.length > 0;
  return { ok: true, count: list.length };
}
