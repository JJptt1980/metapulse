/* 身體頁「手錶」卡：昨晚睡眠、今天步數、心跳（S.watch，只有收到手錶資料才出現） */
import { S } from '../state.js';
import { h, fold, tip } from './common.js';
import { localDate } from '../points.js';
import { md, wdOf } from '../records.js';
import { sleepText } from '../watch.js';

const n0 = x => x.toLocaleString('en-US');
const stat = (label, value, unit) => h('div', h('div.mu.tiny.one', label), h('div.num.one', h('b', value), unit ? h('span.mu.small', ' ' + unit) : null));
const hm = m => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
const line = (w, short) => [w.sleep != null ? '睡 ' + (short ? hm(w.sleep) : sleepText(w.sleep)) : '', w.steps != null ? n0(w.steps) + ' 步' : '', w.hrAvg != null ? '心跳 ' + w.hrAvg : ''].filter(Boolean).join('・') || '沒有資料';

export function watchCard() {
  const all = (S.watch || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const w = all[all.length - 1];
  if (!w) return null;
  const day = w.date === localDate(new Date()) ? '今天' : md(w.date);
  const more = [];
  if (w.sleep != null) more.push(stat(w.sleepFrom && w.sleepTo ? w.sleepFrom + '→' + w.sleepTo : '睡眠', (w.sleep / 60).toFixed(1), '小時'));
  if (w.hrMin != null && w.hrMax != null) more.push(stat('心跳最低～最高', w.hrMin + '～' + w.hrMax));
  if (w.kcal != null) more.push(stat('活動消耗', n0(w.kcal), '大卡'));
  const body = h('div', { style: { marginTop: '10px' } }, more.length ? h('div.grid3', { style: { rowGap: '12px' } }, ...more) : null,
    all.length > 1 ? h('div.list', { style: { marginTop: '8px' } }, ...all.slice(-7).map(x => h('div.it', { style: { cursor: 'default' } },
      h('span.mu.small.num', { style: { flex: '0 0 auto' } }, md(x.date) + '（' + wdOf(x.date) + '）'), h('span.small.num.one.grow', { style: { textAlign: 'right' } }, line(x, true))))) : null,
    tip('手錶量的是估算，只用來看變化，不是醫療數據。睡眠算在起床那一天。活動消耗會加回點數；你自己記的運動，有戴手錶的時間手錶已經算了，不會再加一次。'));
  return h('div.card', fold('watch-card', h('div.grow', h('h2', { style: { margin: 0 } }, '手錶'), h('div.small.num.one', { style: { marginTop: '2px' } }, day + '・' + line(w))), [body], { open: false }));
}
