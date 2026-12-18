/* 經期：記錄每次開始日，估算週期與下 3 次（只是估算，不是醫療判斷） */
import { PERIOD } from './config.js';

const DAY = 86400000;
const okDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const dn = d => Math.round(Date.parse(d + 'T00:00:00Z') / DAY);
const fromDn = n => new Date(n * DAY).toISOString().slice(0, 10);

/** 一筆：{id, date, days?}；id 以 pd 開頭、每次新增都不同（刪掉後同一天再記，不會被舊的刪除記錄吃掉）；days＝這次來幾天（沒填用平均） */
export const newPeriodId = date => 'pd' + date + '-' + Date.now().toString(36);
export function normalizePeriod(x) {
  if (!x || !okDate(x.date)) return null;
  const o = { id: typeof x.id === 'string' && x.id.startsWith('pd') ? x.id : 'pd' + x.date, date: x.date };
  const d = Math.round(+x.days);
  if (d >= 1 && d <= 15) o.days = d;
  if (x.ts) o.ts = +x.ts || 0;
  return o;
}

/** 平均週期、天數；不到 2 次用預設 */
export function periodStats(list) {
  const byDate = new Map();   // 同一天記兩次只算一次
  for (const p of list || []) if (p && okDate(p.date)) byDate.set(p.date, p);
  const ps = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const gaps = [];
  for (let i = 1; i < ps.length; i++) {
    const g = dn(ps[i].date) - dn(ps[i - 1].date);
    if (g >= PERIOD.minCycle && g <= PERIOD.maxCycle) gaps.push(g);   // 漏記一次（隔太久）或記錯的不算
  }
  const recent = gaps.slice(-PERIOD.useLast);
  const cycle = recent.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : PERIOD.defaultCycle;
  const lens = ps.filter(p => p.days).slice(-PERIOD.useLast).map(p => p.days);
  const days = lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : PERIOD.defaultDays;
  return { list: ps, cycle, days, fromRecords: recent.length > 0, count: ps.length };
}

/** 下 n 次預估開始日（從最後一次往後推；已經過去的跳過） */
export function predictNext(list, today, n = 3) {
  const st = periodStats(list);
  if (!st.list.length) return [];
  let d = dn(st.list[st.list.length - 1].date);
  const t = dn(today), out = [];
  while (out.length < n) { d += st.cycle; if (d + st.days > t) out.push({ date: fromDn(d), days: st.days }); }
  return out;
}

/**
 * 圖表背景用的日期區段：kind = 'period'（經期）、'pre'（經前一週）、'pred'（預估）
 * 只回傳跟 [from, to] 有重疊的
 */
export function periodBands(list, today, from, to) {
  const st = periodStats(list), out = [];
  const add = (a, b, kind) => { if (b >= from && a <= to) out.push({ from: a < from ? from : a, to: b > to ? to : b, kind }); };
  for (const p of st.list) {
    const s = dn(p.date);
    add(fromDn(s - PERIOD.preDays), fromDn(s - 1), 'pre');
    add(p.date, fromDn(s + (p.days || st.days) - 1), 'period');
  }
  for (const p of predictNext(list, today, 3)) {
    const s = dn(p.date);
    add(fromDn(s - PERIOD.preDays), fromDn(s + p.days - 1), 'pred');
  }
  return out;
}
