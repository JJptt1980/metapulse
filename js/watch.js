/* 手錶每天的摘要（純函數）：S.watch 每天一筆，id＝'w'＋日期，每筆自己有 ts（比較新的贏，見 sync.js）
 * 手錶、Health Connect（S.activity）、手動記的運動（S.exercise）各存各的，誰也不蓋誰；
 * 算點數時才用 moves() 比對，避免同一段活動算兩次：
 * - 那天手錶有 kcal：自動的部分只用手錶，不再加 Health Connect
 * - 手動記的運動：有戴手錶的時間手錶已經算了，只補「沒戴」或「手錶還沒讀到」的那幾分鐘 */
const DATE = /^\d{4}-\d{2}-\d{2}$/, HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = 1440;
const LIM = { kcal: [0, 10000], steps: [0, 200000], hrMin: [25, 250], hrAvg: [25, 250], hrMax: [25, 250], sleep: [1, DAY] };

export function normalizeWatch(x) {
  if (!x || !DATE.test(x.date)) return null;
  const o = { id: 'w' + x.date, date: x.date, ts: Math.max(0, +x.ts || 0), src: x.src ? String(x.src).slice(0, 40) : '手錶' };
  for (const k in LIM) if (typeof x[k] === 'number' && x[k] >= LIM[k][0] && x[k] <= LIM[k][1]) o[k] = Math.round(x[k]);   // 沒有或不合理就不放，不補 0
  for (const k of ['sleepFrom', 'sleepTo']) if (HM.test(x[k] || '')) o[k] = x[k];
  o.upto = Number.isFinite(x.upto) ? Math.max(0, Math.min(DAY, Math.round(x.upto))) : 0;
  o.off = (Array.isArray(x.off) ? x.off : []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([a, b]) => [Math.max(0, Math.round(a)), Math.min(DAY, Math.round(b))]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  return o;
}

const next = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10); };
const counts = w => !!w && w.kcal != null;

/** 一筆手動運動有幾成時間手錶沒算到（0＝手錶全算了，1＝手錶完全沒算）；by＝{日期: 手錶那天} */
export function missed(x, by) {
  const t = x.at ? new Date(x.at) : null;
  if (!t || isNaN(t) || !(x.minutes > 0)) return counts(by[x.date]) ? 0 : 1;   // 沒記時間：那天手錶有算就不再加
  let d = x.date, m = t.getHours() * 60 + t.getMinutes(), n = 0;
  for (let i = 0; i < x.minutes; i++, m++) {
    if (m >= DAY) { m = 0; d = next(d); }
    const w = by[d];
    if (!counts(w) || m >= w.upto || w.off.some(([a, b]) => m >= a && m < b)) n++;
  }
  return n / x.minutes;
}

/** 比對後每天真的要算的活動：auto＝手錶或 Health Connect（同一天只用一種），manual＝手動運動（kcal 已扣掉手錶算過的，full＝原本的） */
export function moves(S) {
  const by = {}; for (const w of S.watch || []) by[w.date] = w;
  const auto = (S.activity || []).filter(a => !counts(by[a.date]));
  for (const w of S.watch || []) if (counts(w)) auto.push({ date: w.date, kcal: w.kcal, src: w.src, watch: true });
  const manual = (S.exercise || []).map(x => { const k = missed(x, by); return { ...x, full: x.kcal, kcal: k === 1 ? x.kcal : Math.round((+x.kcal || 0) * k), seen: k < 1 }; });
  return { auto, manual };
}

/** 睡眠分鐘 → 「6 小時 50 分」 */
export const sleepText = m => Math.floor(m / 60) + ' 小時' + (m % 60 ? ' ' + (m % 60) + ' 分' : '');

const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
/** from～to（含）各項平均；沒資料的項目是 null */
export function watchStats(list, from, to) {
  const r = (list || []).filter(w => w.date >= from && w.date <= to), o = { days: r.length };
  for (const k of ['sleep', 'steps', 'hrMin', 'hrAvg', 'hrMax', 'kcal']) { const v = avg(r.filter(w => w[k] != null).map(w => w[k])); o[k] = v == null ? null : Math.round(v); }
  return o;
}
